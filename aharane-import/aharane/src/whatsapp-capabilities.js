import { randomUUID } from 'node:crypto'

/**
 * Aharane WhatsApp provider: the stable, versioned capability surface that built-in capability nodes,
 * recipe nodes and sandboxed custom nodes all use. Nothing outside this module needs to know the shape
 * of a Baileys socket or protobuf message: raw objects stay in a per-run table on the host and only
 * JSON-safe references and descriptions cross into workflows and the sandbox.
 *
 * Provider contract version. Bump PROVIDER_VERSION when a capability's meaning changes incompatibly;
 * nodes declare `minProvider` so the server can tell a node update from a provider update.
 */
export const PROVIDER_VERSION = 1
export const SDK_VERSION = '1.0.0'

const MEDIA_LIMIT = 16 * 1024 * 1024
const RUN_MEDIA_BUDGET = 48 * 1024 * 1024
const MAX_HANDLES = 64
const MAX_CALLS_PER_RUN = 200
const MAX_ARG_BYTES = 64 * 1024
const MAX_RESULT_BYTES = 512 * 1024
const INLINE_BASE64_LIMIT = 384 * 1024
const WRAPPERS = ['ephemeralMessage', 'viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension',
  'documentWithCaptionMessage', 'editedMessage']
const MEDIA_KEYS = [
  ['imageMessage', 'image'], ['videoMessage', 'video'], ['audioMessage', 'audio'],
  ['documentMessage', 'document'], ['stickerMessage', 'sticker'],
]

/** Declarative capability catalogue. `permission` is what a node manifest must request. */
export const CAPABILITY_CATALOG = Object.freeze([
  { id: 'event.get', permission: 'message.read', summary: 'Read the sanitised event that started this workflow.' },
  { id: 'message.describe', permission: 'message.read', summary: 'Describe a message reference (type, text, sender, media info).' },
  { id: 'message.getQuoted', permission: 'message.read', summary: 'Get the message that a message replies to, as a distinct reference.' },
  { id: 'media.download', permission: 'media.read', summary: 'Download the media of a message into a media reference (View Once is refused).' },
  { id: 'media.send', permission: 'message.send', summary: 'Send a media reference, saved media or small inline media to the current chat.' },
  { id: 'message.send', permission: 'message.send', summary: 'Send text to the current chat, optionally quoting a message.' },
  { id: 'message.react', permission: 'message.react', summary: 'React to a message reference with an emoji.' },
  { id: 'message.edit', permission: 'message.edit', summary: 'Edit a message sent by this account.' },
  { id: 'message.delete', permission: 'message.edit', summary: 'Delete a message sent by this account.' },
  { id: 'content.save', permission: 'content.write', summary: 'Save text, JSON, media or a message\'s media to account-isolated storage.' },
  { id: 'content.get', permission: 'content.read', summary: 'Retrieve saved content by id or collection and key.' },
  { id: 'content.list', permission: 'content.read', summary: 'List saved content in a collection.' },
  { id: 'content.delete', permission: 'content.write', summary: 'Delete saved content.' },
  { id: 'group.info', permission: 'group.read', summary: 'Read metadata for the group that triggered this workflow.' },
  { id: 'group.update', permission: 'group.manage', summary: 'Change the group name or description (account owner only).' },
  { id: 'contact.get', permission: 'contact.read', summary: 'Resolve a contact\'s display name and phone number.' },
  { id: 'workflow.call', permission: 'workflow.call', summary: 'Run another workflow of the same account and receive its returned data.' },
])
const CATALOG = new Map(CAPABILITY_CATALOG.map(item => [item.id, item]))

export class CapabilityError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'CapabilityError'
    this.code = code
  }
}
const denied = message => new CapabilityError('policy_denied', message)
const text = (value, max = 4000) => String(value == null ? '' : value).slice(0, max)

export function unwrapMessage(content) {
  let current = content || {}
  let viewOnce = false
  for (let depth = 0; depth < 8 && current && typeof current === 'object'; depth++) {
    const wrapper = WRAPPERS.find(key => current[key]?.message)
    if (!wrapper) break
    if (wrapper.startsWith('viewOnce')) viewOnce = true
    current = current[wrapper].message
  }
  return { content: current || {}, viewOnce }
}

function contextInfoOf(content) {
  for (const value of Object.values(content || {})) {
    if (value && typeof value === 'object' && value.contextInfo) return value.contextInfo
  }
  return null
}

export function classifyMessage(raw) {
  const { content, viewOnce } = unwrapMessage(raw?.message)
  let type = 'other', body = '', mimeType = '', fileName = '', size = 0, hasMedia = false, mediaType = ''
  if (content.reactionMessage) { type = 'reaction'; body = text(content.reactionMessage.text, 24) }
  else if (typeof content.conversation === 'string') { type = 'text'; body = content.conversation }
  else if (content.extendedTextMessage) { type = 'text'; body = text(content.extendedTextMessage.text) }
  else {
    const media = MEDIA_KEYS.find(([key]) => content[key])
    if (media) {
      const part = content[media[0]]
      type = media[1]; mediaType = media[1]; hasMedia = true
      body = text(part.caption); mimeType = text(part.mimetype, 100); fileName = text(part.fileName, 120)
      size = Number(part.fileLength?.low ?? part.fileLength) || 0
      if (part.viewOnce === true) return { type, text: body, mimeType, fileName, size, hasMedia, mediaType, viewOnce: true, content }
    } else if (content.locationMessage || content.liveLocationMessage) type = 'location'
    else if (content.contactMessage || content.contactsArrayMessage) type = 'contact'
    else if (content.pollCreationMessage || content.pollCreationMessageV2 || content.pollCreationMessageV3) type = 'poll'
    else if (content.buttonsResponseMessage || content.listResponseMessage) type = 'response'
  }
  return { type, text: body, mimeType, fileName, size, hasMedia, mediaType, viewOnce, content }
}

const sameUser = (a, b) => {
  const base = value => String(value || '').replace(/:\d+(?=@)/, '').toLowerCase()
  return Boolean(a) && Boolean(b) && base(a) === base(b)
}

/** Build the raw pseudo-message for a message quoted by `raw`, or null. */
export function quotedMessageOf(raw, ownJids = []) {
  const { content } = unwrapMessage(raw?.message)
  const info = contextInfoOf(content)
  if (!info?.quotedMessage || !info.stanzaId) return null
  const participant = text(info.participant, 100)
  const chat = text(info.remoteJid || raw?.key?.remoteJid, 100)
  return {
    key: {
      remoteJid: chat, id: text(info.stanzaId, 100),
      ...(participant ? { participant } : {}),
      fromMe: ownJids.some(jid => sameUser(jid, participant)),
    },
    message: info.quotedMessage,
    messageTimestamp: undefined,
  }
}

/** JSON-safe description of a raw message. Never includes media bytes, keys or raw protobuf objects. */
export function describeRawMessage(raw, { ref = null, ownJids = [], includeQuoted = true } = {}) {
  const info = classifyMessage(raw)
  const key = raw?.key || {}
  const chat = text(key.remoteJid, 100)
  const participant = text(key.participant || (chat.endsWith('@g.us') ? '' : chat), 100)
  const quotedRaw = includeQuoted ? quotedMessageOf(raw, ownJids) : null
  const timestamp = Number(raw?.messageTimestamp?.low ?? raw?.messageTimestamp) || 0
  const description = {
    kind: 'message', ref,
    id: text(key.id, 100), chat, fromMe: key.fromMe === true,
    sender: participant, isGroup: chat.endsWith('@g.us'),
    timestamp, type: info.type, text: text(info.text),
    hasMedia: info.hasMedia, mediaType: info.mediaType || null,
    mimeType: info.mimeType || null, fileName: info.fileName || null, fileSize: info.size || 0,
    isViewOnce: info.viewOnce === true, isReply: Boolean(quotedRaw),
  }
  if (info.type === 'reaction') {
    const reaction = info.content.reactionMessage
    description.reaction = { emoji: text(reaction.text, 24), targetId: text(reaction.key?.id, 100), targetFromMe: reaction.key?.fromMe === true }
  }
  if (quotedRaw) description.quotedId = quotedRaw.key.id
  return description
}

function jsonSafe(value, max = MAX_RESULT_BYTES) {
  const encoded = JSON.stringify(value === undefined ? null : value)
  if (Buffer.byteLength(encoded, 'utf8') > max) throw new CapabilityError('resource_exhausted', 'The capability result is too large.')
  return JSON.parse(encoded)
}

/**
 * One broker is created per workflow run (and per sandbox invocation inside it). It owns the run's message
 * and media handle tables, enforces permissions on every call and counts calls. It never exposes a socket.
 *
 * deps:
 *   event            workflow event context (message, remoteJid, sessionId, ...)
 *   dryRun           when true, no WhatsApp or storage side effect is performed
 *   sendMessage      (jid, content, options) -> sent message; supplied by the executor so per-run send limits apply
 *   downloadMedia    (rawMessage) -> Buffer
 *   saved            saved-content store
 *   isOwner          boolean: authenticated account owner
 *   socket           wrapped socket exposing groupMetadata/groupUpdateSubject/... (optional)
 *   resolveNames     (account, jids) -> { [jid]: { name } }
 *   callWorkflow     (workflowId, input) -> { returned } (optional)
 */
export function createCapabilityBroker(deps = {}) {
  const { event = {}, dryRun = false, sendMessage, downloadMedia, saved, isOwner = false, socket, resolveNames, callWorkflow } = deps
  const account = event.sessionId
  const ownJids = [event.ownJid, event.ownLid].filter(Boolean)
  const messages = new Map()
  const media = new Map()
  let mediaBytes = 0
  let calls = 0
  const log = []

  function registerMessage(raw, { source = 'event' } = {}) {
    if (!raw?.key?.id) throw new CapabilityError('invalid_argument', 'That message has no usable identity.')
    for (const [ref, entry] of messages) if (entry.raw === raw) return ref
    if (messages.size >= MAX_HANDLES) throw new CapabilityError('resource_exhausted', 'Too many message references in one run.')
    const ref = 'msg_' + randomUUID().slice(0, 8)
    messages.set(ref, { raw, source })
    return ref
  }
  const describe = (raw, includeQuoted = true) => describeRawMessage(raw, { ref: registerMessage(raw), ownJids, includeQuoted })
  function resolveMessage(value) {
    if (value == null) return event.message || null
    const ref = typeof value === 'string' ? value : value?.ref
    const entry = ref && messages.get(String(ref))
    if (!entry) throw new CapabilityError('invalid_argument', 'Unknown message reference. Use a reference produced during this run.')
    return entry.raw
  }
  function registerMedia(bytes, meta) {
    if (media.size >= MAX_HANDLES) throw new CapabilityError('resource_exhausted', 'Too many media references in one run.')
    if (mediaBytes + bytes.length > RUN_MEDIA_BUDGET) throw new CapabilityError('resource_exhausted', 'This run has used its media memory budget.')
    mediaBytes += bytes.length
    const ref = 'med_' + randomUUID().slice(0, 8)
    media.set(ref, { bytes, ...meta })
    return { kind: 'media', ref, mimeType: meta.mimeType, size: bytes.length, fileName: meta.fileName || null, mediaType: meta.mediaType || null }
  }
  function resolveMedia(value) {
    const ref = typeof value === 'string' ? value : value?.ref
    const entry = ref && media.get(String(ref))
    if (!entry) throw new CapabilityError('invalid_argument', 'Unknown media reference. Download or load the media during this run first.')
    return entry
  }
  const requireChat = () => {
    if (!event.remoteJid) throw new CapabilityError('unavailable', 'This run has no chat to act on.')
    return event.remoteJid
  }
  const requireSend = () => {
    if (typeof sendMessage !== 'function') throw new CapabilityError('unavailable', 'WhatsApp sending is unavailable for this run.')
    return sendMessage
  }
  const keyFor = raw => {
    const key = raw?.key
    if (!key?.id || !key?.remoteJid) throw new CapabilityError('invalid_argument', 'The message has no usable key.')
    return { remoteJid: key.remoteJid, id: key.id, fromMe: key.fromMe === true, ...(key.participant ? { participant: key.participant } : {}) }
  }
  const requireScope = raw => {
    // A node may only act on messages from the chat that triggered the run.
    if (raw?.key?.remoteJid && event.remoteJid && raw.key.remoteJid !== event.remoteJid) {
      throw denied('A node can only act on messages in the chat that triggered the workflow.')
    }
  }
  function requireGroup() {
    if (!String(event.remoteJid || '').endsWith('@g.us')) throw new CapabilityError('unavailable', 'This operation requires a group chat.')
  }

  const handlers = {
    async 'event.get'() {
      return {
        account, chat: event.remoteJid || '', isGroup: String(event.remoteJid || '').endsWith('@g.us'),
        sender: event.sender || '', isOwner: Boolean(isOwner), messageText: text(event.messageText),
        command: text(event.commandName, 64), arguments: text(event.rawArgs), kind: event.eventKind || 'message',
        message: event.message?.key?.id ? describe(event.message) : null,
        triggerData: event.triggerData && typeof event.triggerData === 'object' ? structuredClone(event.triggerData) : null,
      }
    },
    async 'message.describe'({ message } = {}) {
      const raw = resolveMessage(message)
      if (!raw) return null
      return describe(raw)
    },
    async 'message.getQuoted'({ message } = {}) {
      const raw = resolveMessage(message)
      const quoted = raw ? quotedMessageOf(raw, ownJids) : null
      if (!quoted) return { found: false, message: null }
      return { found: true, message: describe(quoted) }
    },
    async 'media.download'({ message, includeBase64 = false } = {}) {
      const raw = resolveMessage(message)
      if (!raw) throw new CapabilityError('invalid_argument', 'There is no message to download media from.')
      requireScope(raw)
      const info = classifyMessage(raw)
      if (!info.hasMedia) throw new CapabilityError('unsupported', 'That message does not contain downloadable media.')
      if (info.viewOnce) throw denied('View Once media cannot be downloaded by a workflow. Open it through its normal one-time flow.')
      if (info.size && info.size > MEDIA_LIMIT) throw new CapabilityError('resource_exhausted', 'That media exceeds the 16 MiB workflow limit.')
      if (dryRun) {
        return { kind: 'media', ref: 'med_simulated', mimeType: info.mimeType || 'application/octet-stream', size: info.size || 0, fileName: info.fileName || null, mediaType: info.mediaType, simulated: true }
      }
      if (typeof downloadMedia !== 'function') throw new CapabilityError('unavailable', 'Media download is unavailable on this server.')
      const bytes = await downloadMedia(raw)
      if (!Buffer.isBuffer(bytes) || !bytes.length) throw new CapabilityError('unavailable', 'WhatsApp returned no media data.')
      if (bytes.length > MEDIA_LIMIT) throw new CapabilityError('resource_exhausted', 'That media exceeds the 16 MiB workflow limit.')
      const handle = registerMedia(bytes, { mimeType: info.mimeType || 'application/octet-stream', fileName: info.fileName, mediaType: info.mediaType, source: { chat: raw.key.remoteJid, messageId: raw.key.id } })
      if (includeBase64 && bytes.length <= INLINE_BASE64_LIMIT) handle.base64 = bytes.toString('base64')
      return handle
    },
    async 'message.send'({ text: body, quote = false } = {}) {
      const value = text(body, 4000)
      if (!value.trim()) throw new CapabilityError('invalid_argument', 'Message text is empty.')
      const chat = requireChat()
      if (dryRun) return { simulated: true, text: value }
      const send = requireSend()
      const quoted = quote === true ? event.message : (quote && typeof quote === 'object' ? resolveMessage(quote) : null)
      const sent = await send(chat, { text: value }, quoted ? { quoted } : undefined)
      if (!sent?.key?.id) throw new CapabilityError('unavailable', 'WhatsApp did not confirm the message.')
      return { sent: true, message: describe(sent, false) }
    },
    async 'media.send'({ media: item, caption = '', kind, fileName, voiceNote = false, quote = false } = {}) {
      const chat = requireChat()
      let bytes, mimeType, name = fileName
      if (item?.kind === 'saved') {
        if (dryRun) return { simulated: true }
        const loadedItem = await saved.getMedia(account, { id: item.id })
        if (!loadedItem) throw new CapabilityError('not_found', 'That saved media no longer exists.')
        bytes = loadedItem.bytes; mimeType = loadedItem.meta.mimeType; name = name || loadedItem.meta.fileName
      } else if (item?.kind === 'media' || typeof item === 'string') {
        if (dryRun && String(item?.ref || item) === 'med_simulated') return { simulated: true }
        const entry = resolveMedia(item)
        bytes = entry.bytes; mimeType = entry.mimeType; name = name || entry.fileName
      } else if (item && typeof item.base64 === 'string' && typeof item.mimeType === 'string') {
        if (!/^[A-Za-z0-9+/]+={0,2}$/.test(item.base64) || item.base64.length > 700000) throw new CapabilityError('invalid_argument', 'Inline media must be bounded base64.')
        bytes = Buffer.from(item.base64, 'base64'); mimeType = text(item.mimeType, 100)
      } else throw new CapabilityError('invalid_argument', 'media must be a media reference, saved reference or inline base64 media.')
      const resolvedKind = kind || (/^image\//.test(mimeType) ? 'image' : /^video\//.test(mimeType) ? 'video' : /^audio\//.test(mimeType) ? 'audio' : 'document')
      if (!['image', 'video', 'audio', 'document', 'sticker'].includes(resolvedKind)) throw new CapabilityError('invalid_argument', 'Unsupported media kind.')
      if (dryRun) return { simulated: true, kind: resolvedKind }
      const label = text(caption, 1000)
      const safeName = text(name || 'attachment', 120).replace(/[\\/\r\n\0]/g, '_')
      const body = resolvedKind === 'image' ? { image: bytes, caption: label }
        : resolvedKind === 'video' ? { video: bytes, mimetype: mimeType, caption: label }
          : resolvedKind === 'audio' ? { audio: bytes, mimetype: mimeType, ptt: voiceNote === true }
            : resolvedKind === 'sticker' ? { sticker: bytes }
              : { document: bytes, mimetype: mimeType, fileName: safeName, caption: label }
      const quoted = quote === true ? event.message : (quote && typeof quote === 'object' ? resolveMessage(quote) : null)
      const sent = await requireSend()(chat, body, quoted ? { quoted } : undefined)
      if (!sent?.key?.id) throw new CapabilityError('unavailable', 'WhatsApp did not confirm the media message.')
      return { sent: true, message: describe(sent, false) }
    },
    async 'message.react'({ message, emoji = '' } = {}) {
      const raw = resolveMessage(message)
      if (!raw) throw new CapabilityError('invalid_argument', 'There is no message to react to.')
      requireScope(raw)
      const value = text(emoji, 24).trim()
      if (dryRun) return { simulated: true, emoji: value }
      const sent = await requireSend()(requireChat(), { react: { text: value, key: keyFor(raw) } })
      if (!sent?.key?.id) throw new CapabilityError('unavailable', 'WhatsApp did not confirm the reaction.')
      return { sent: true }
    },
    async 'message.edit'({ message, text: replacement } = {}) {
      const raw = resolveMessage(message)
      const value = text(replacement, 4000)
      if (!raw?.key?.id || raw.key.fromMe !== true || !value.trim()) throw denied('Only a non-empty edit to a message sent by this WhatsApp account is allowed.')
      requireScope(raw)
      if (dryRun) return { simulated: true }
      const sent = await requireSend()(requireChat(), { text: value, edit: keyFor(raw) })
      if (!sent?.key?.id) throw new CapabilityError('unavailable', 'WhatsApp did not confirm the edit.')
      return { sent: true }
    },
    async 'message.delete'({ message } = {}) {
      const raw = resolveMessage(message)
      if (!raw?.key?.id || raw.key.fromMe !== true) throw denied('Only a message sent by this WhatsApp account can be deleted.')
      requireScope(raw)
      if (dryRun) return { simulated: true }
      const sent = await requireSend()(requireChat(), { delete: keyFor(raw) })
      if (!sent?.key?.id) throw new CapabilityError('unavailable', 'WhatsApp did not confirm the delete.')
      return { sent: true }
    },
    async 'content.save'({ collection, key, value, media: mediaRef, message, tags } = {}) {
      requireStore()
      let payload = { collection, key, tags }
      let source = null
      if (message != null && value === undefined && !mediaRef) {
        // Save a message's media (or text when it has none) without moving bytes through the sandbox.
        const raw = resolveMessage(message)
        requireScope(raw)
        const info = classifyMessage(raw)
        source = { chat: raw.key.remoteJid, messageId: raw.key.id }
        if (info.hasMedia) {
          if (info.viewOnce) throw denied('View Once media cannot be saved by a workflow.')
          if (dryRun) return { simulated: true, type: 'media' }
          const handle = await handlers['media.download']({ message })
          const entry = resolveMedia(handle)
          payload.media = { bytes: entry.bytes, mimeType: entry.mimeType, fileName: entry.fileName }
        } else payload.value = info.text
      } else if (mediaRef != null) {
        if (dryRun) return { simulated: true, type: 'media' }
        const entry = resolveMedia(mediaRef)
        payload.media = { bytes: entry.bytes, mimeType: entry.mimeType, fileName: entry.fileName }
        source = entry.source || null
      } else payload.value = value
      if (dryRun) return { simulated: true, type: payload.media ? 'media' : 'value' }
      payload.source = source
      const item = await saved.save(account, payload)
      return jsonSafe(item)
    },
    async 'content.get'({ id, collection, key, loadMedia = false } = {}) {
      requireStore()
      if (dryRun) return { found: false, simulated: true }
      const item = await saved.get(account, { id, collection, key })
      if (!item) return { found: false }
      const result = { found: true, item }
      if (loadMedia && item.type === 'media') {
        const stored = await saved.getMedia(account, { id: item.id })
        if (stored) result.media = registerMedia(stored.bytes, { mimeType: stored.meta.mimeType, fileName: stored.meta.fileName, mediaType: null })
      }
      return jsonSafe(result)
    },
    async 'content.list'({ collection, tag, limit, offset } = {}) {
      requireStore()
      if (dryRun) return { total: 0, items: [], simulated: true }
      return jsonSafe(await saved.list(account, { collection, tag, limit, offset }))
    },
    async 'content.delete'({ id, collection, key } = {}) {
      requireStore()
      if (dryRun) return { deleted: false, simulated: true }
      return { deleted: await saved.remove(account, { id, collection, key }) }
    },
    async 'group.info'() {
      requireGroup()
      if (dryRun) return { subject: 'Preview group', participantCount: 2, participants: [], simulated: true }
      if (typeof socket?.groupMetadata !== 'function') throw new CapabilityError('unavailable', 'Group information is unavailable.')
      const meta = await socket.groupMetadata(event.remoteJid)
      const participants = Array.isArray(meta?.participants) ? meta.participants : []
      return jsonSafe({
        id: event.remoteJid, subject: text(meta?.subject, 100), description: text(meta?.desc, 512),
        participantCount: participants.length || Number(meta?.size || 0),
        participants: participants.slice(0, 256).map(item => ({ id: text(item.id || item.jid, 100), admin: Boolean(item.admin || item.isAdmin || item.isSuperAdmin) })),
      })
    },
    async 'group.update'({ subject, description } = {}) {
      requireGroup()
      if (!isOwner) throw denied('This operation is restricted to the authenticated account owner.')
      if (dryRun) return { simulated: true }
      if (subject != null) {
        const value = text(subject, 100).trim()
        if (!value || typeof socket?.groupUpdateSubject !== 'function') throw new CapabilityError('invalid_argument', 'A group name is required.')
        await socket.groupUpdateSubject(event.remoteJid, value)
      }
      if (description != null) {
        const value = text(description, 512).trim()
        if (!value || typeof socket?.groupUpdateDescription !== 'function') throw new CapabilityError('invalid_argument', 'A group description is required.')
        await socket.groupUpdateDescription(event.remoteJid, value)
      }
      return { updated: true }
    },
    async 'contact.get'({ jid } = {}) {
      const target = text(jid || event.sender, 100)
      if (!/^[0-9A-Za-z._:-]+@(?:s\.whatsapp\.net|lid)$/.test(target)) throw new CapabilityError('invalid_argument', 'A direct-chat JID is required.')
      let name = ''
      if (!dryRun && typeof resolveNames === 'function') {
        const resolved = await resolveNames(account, [target]).catch(() => ({}))
        name = text(resolved?.[target]?.name, 120)
      }
      const phone = /@s\.whatsapp\.net$/.test(target) ? target.replace(/@.*$/, '') : ''
      return { jid: target, phone, name, isSelf: ownJids.some(own => sameUser(own, target)) }
    },
    async 'workflow.call'({ workflowId, input } = {}) {
      if (typeof callWorkflow !== 'function') throw new CapabilityError('unavailable', 'Workflow calls are unavailable in this context.')
      return jsonSafe(await callWorkflow(text(workflowId, 80), input === undefined ? null : input))
    },
  }
  function requireStore() {
    if (!saved) throw new CapabilityError('unavailable', 'Saved content is unavailable on this server.')
  }

  /**
   * Run one capability. `grant` is either { builtin: true } (a built-in node whose definition fixes the
   * capability) or { permissions: [...] } from a sandboxed node's manifest. The permission test happens
   * here, on every call, so a sandbox can never reach a capability its manifest did not request.
   */
  async function call(grant, id, args = {}) {
    const capability = CATALOG.get(String(id))
    const handler = capability && handlers[capability.id]
    if (!handler) throw new CapabilityError('unsupported', 'Unsupported capability: ' + text(id, 60) + '.')
    if (!grant?.builtin && !grant?.permissions?.includes(capability.permission)) {
      throw denied('This node has not been granted the ' + capability.permission + ' permission required by ' + capability.id + '.')
    }
    if (++calls > MAX_CALLS_PER_RUN) throw new CapabilityError('resource_exhausted', 'This run exceeded its capability-call limit.')
    if (args === null || typeof args !== 'object' || Array.isArray(args)) args = {}
    if (Buffer.byteLength(JSON.stringify(args), 'utf8') > MAX_ARG_BYTES) throw new CapabilityError('resource_exhausted', 'Capability arguments are too large.')
    const result = await handler(args)
    return jsonSafe(result)
  }

  return {
    call, registerMessage, resolveMessage, registerMedia, resolveMedia, describe,
    describeEvent: () => handlers['event.get'](),
    pushLog: line => { if (log.length < 50) log.push(text(line, 500)) },
    get logs() { return [...log] },
    get callCount() { return calls },
    account,
  }
}

/** Which capability ids a permission list unlocks (for the editor and compatibility reports). */
export function capabilitiesForPermissions(permissions = []) {
  return CAPABILITY_CATALOG.filter(item => permissions.includes(item.permission)).map(item => item.id)
}

/** Probe the live socket/provider so the UI can say which capability group needs attention. */
export function probeProvider({ socket, downloadMediaAvailable, baileysVersion = '' } = {}) {
  const has = name => typeof socket?.[name] === 'function'
  return {
    providerVersion: PROVIDER_VERSION, sdkVersion: SDK_VERSION, baileysVersion,
    capabilities: CAPABILITY_CATALOG.map(item => {
      let available = true
      let requires = []
      if (item.id === 'media.download') { available = Boolean(downloadMediaAvailable); requires = ['downloadMediaMessage'] }
      else if (['message.send', 'media.send', 'message.react', 'message.edit', 'message.delete'].includes(item.id)) { requires = ['sendMessage']; available = socket ? has('sendMessage') : true }
      else if (item.id === 'group.info') { requires = ['groupMetadata']; available = socket ? has('groupMetadata') : true }
      else if (item.id === 'group.update') { requires = ['groupUpdateSubject', 'groupUpdateDescription']; available = socket ? has('groupUpdateSubject') && has('groupUpdateDescription') : true }
      return { id: item.id, permission: item.permission, summary: item.summary, available, requires }
    }),
  }
}
