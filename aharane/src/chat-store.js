import { aggregateMessageActivity } from './message-analytics.js'
import { appendFile, chmod, mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { createHash, randomUUID } from 'node:crypto'
import { basename, extname, join } from 'node:path'

const ACCOUNTS = new Set(['private', 'public'])
const MAX_TEXT = 12000
const MAX_MEDIA_BYTES = 24 * 1024 * 1024
const MEDIA_TYPES = new Set(['image', 'video', 'audio', 'sticker', 'document'])
const VIEW_ONCE_TYPES = new Set(['image', 'video'])
const EXTENSIONS = new Map([
  ['image/jpeg', '.jpg'], ['image/png', '.png'], ['image/webp', '.webp'], ['image/gif', '.gif'],
  ['video/mp4', '.mp4'], ['video/3gpp', '.3gp'],
  ['audio/ogg', '.ogg'], ['audio/mpeg', '.mp3'], ['audio/mp4', '.m4a'], ['audio/aac', '.aac'],
  ['application/pdf', '.pdf'], ['text/plain', '.txt'],
])

function accountId(value) {
  const id = String(value || '').trim().toLowerCase()
  if (!ACCOUNTS.has(id)) throw Object.assign(new Error('Unknown WhatsApp account.'), { status: 404 })
  return id
}
function safeJid(value) {
  const jid = String(value || '').trim()
  if (/^\d{7,15}@s\.whatsapp\.net$/.test(jid)) return jid
  if (/^\d{5,25}(?:-\d{5,25})?@g\.us$/.test(jid)) return jid
  if (/^\d{5,25}@lid$/.test(jid)) return jid
  return ''
}
function unwrap(content) {
  let current = content || {}
  let viewOnce = false
  for (let i = 0; i < 5; i += 1) {
    const onceWrapper = current.viewOnceMessage
      || current.viewOnceMessageV2
      || current.viewOnceMessageV2Extension
    if (onceWrapper) viewOnce = true
    const next = current.ephemeralMessage?.message
      || onceWrapper?.message
      || current.documentWithCaptionMessage?.message
      || current.editedMessage?.message
      || current.associatedChildMessage?.message
    if (!next) break
    current = next
  }
  return { body: current, viewOnce }
}
function quotedMessageId(message) {
  const { body } = unwrap(message?.message)
  for (const value of Object.values(body || {})) {
    const context = value?.contextInfo
    const id = String(context?.stanzaId || context?.quotedMessage?.key?.id || '').trim()
    if (id) return id.slice(0, 256)
  }
  return ''
}
function quotedMessageIdFromSource(serialized) {
  if (!serialized) return ''
  try { return quotedMessageId(JSON.parse(serialized)) } catch { return '' }
}
function quotedMessageText(message) {
  const { body } = unwrap(message?.message)
  for (const value of Object.values(body || {})) {
    const quoted = value?.contextInfo?.quotedMessage
    if (!quoted) continue
    const content = messageContent({ message: quoted })
    if (content.text) return content.text.slice(0, MAX_TEXT)
  }
  return ''
}
function quotedMessageTextFromSource(serialized) {
  if (!serialized) return ''
  try { return quotedMessageText(JSON.parse(serialized)) } catch { return '' }
}
function messageContent(message) {
  const { body, viewOnce } = unwrap(message?.message)
  const isViewOnce = viewOnce || message?.key?.isViewOnce === true
  const pairs = [
    ['conversation', 'conversation'], ['extendedTextMessage', 'extendedTextMessage'],
    ['imageMessage', 'image'], ['videoMessage', 'video'], ['audioMessage', 'audio'],
    ['stickerMessage', 'sticker'], ['documentMessage', 'document'],
    ['contactMessage', 'contact'], ['contactsArrayMessage', 'contact'],
    ['locationMessage', 'location'], ['liveLocationMessage', 'location'],
    ['pollCreationMessage', 'poll'], ['pollCreationMessageV2', 'poll'],
    ['pollCreationMessageV3', 'poll'], ['pollCreationMessageV5', 'poll'],
    ['pollCreationMessageV6', 'poll'],
    ['reactionMessage', 'reaction'], ['buttonsResponseMessage', 'response'],
    ['listResponseMessage', 'response'], ['templateButtonReplyMessage', 'response'],
  ]
  for (const [key, type] of pairs) {
    if (!body[key]) continue
    const value = body[key]
    let text = ''
    if (typeof value === 'string') {
      text = value
    } else if (type === 'contact') {
      const contacts = Array.isArray(value.contacts) ? value.contacts : [value]
      text = contacts.map(contact => [
        String(contact.displayName || contact.name || '').trim(),
        String(contact.vcard || '').trim(),
      ].filter(Boolean).join('\n')).filter(Boolean).join('\n\n')
    } else if (type === 'location') {
      const hasLatitude = value.degreesLatitude !== null &&
        value.degreesLatitude !== undefined && String(value.degreesLatitude).trim() !== ''
      const hasLongitude = value.degreesLongitude !== null &&
        value.degreesLongitude !== undefined && String(value.degreesLongitude).trim() !== ''
      const latitude = hasLatitude ? Number(value.degreesLatitude) : NaN
      const longitude = hasLongitude ? Number(value.degreesLongitude) : NaN
      const hasCoordinates = hasLatitude && hasLongitude &&
        Number.isFinite(latitude) && Number.isFinite(longitude) &&
        Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180
      text = [
        String(value.name || '').trim(),
        String(value.address || '').trim(),
        hasCoordinates ? 'Coordinates: ' + latitude + ', ' + longitude : '',
        String(value.comment || value.caption || '').trim(),
      ].filter(Boolean).join('\n')
    } else if (type === 'poll') {
      const options = Array.isArray(value.options) ? value.options : []
      text = [
        String(value.name || value.question || value.title || value.text || '').trim(),
        ...options.map(option => String(option?.optionName || option?.name || '').trim()).filter(Boolean).map(option => '• ' + option),
      ].filter(Boolean).join('\n')
      const pollOptions = options.map(option => String(option?.optionName || option?.name || '').trim()).filter(Boolean)
      return {
        type,
        text: text.slice(0, MAX_TEXT),
        mimeType: '',
        fileName: '',
        size: 0,
        duration: 0,
        ptt: false,
        media: false,
        viewOnce: false,
        pollOptions: [...new Set(pollOptions)].slice(0, 20),
        pollSelectableCount: Math.max(1, Math.min(pollOptions.length || 1, Number(value.selectableOptionsCount || value.selectableCount || 1) || 1)),
      }
    } else {
      text = String(value.text || value.caption || value.name || value.selectedDisplayText || value.comment || '')
    }
    const mimeType = String(value.mimetype || (type === 'sticker' ? 'image/webp' : '')).trim().toLowerCase()
    const fileName = String(value.fileName || '')
    const size = Number(value.fileLength?.toString?.() || value.fileLength || 0) || 0
    return {
      type,
      text: text.slice(0, MAX_TEXT),
      mimeType,
      fileName,
      size,
      duration: Math.max(0, Number(value.seconds || value.duration || 0) || 0),
      ptt: type === 'audio' && value.ptt === true,
      media: MEDIA_TYPES.has(type),
      viewOnce: isViewOnce && VIEW_ONCE_TYPES.has(type),
    }
  }
  return { type: 'unsupported', text: '', mimeType: '', fileName: '', size: 0, duration: 0, ptt: false, media: false, viewOnce: false }
}
function timestamp(value) {
  const n = Number(value?.toString?.() || value || 0)
  if (!Number.isFinite(n) || n <= 0) return Date.now()
  return n < 10_000_000_000 ? n * 1000 : n
}
function safeName(value) {
  const base = basename(String(value || 'attachment')).replace(/[\u0000-\u001f<>:"\\/\\\\|?*]/g, '_').slice(0, 100)
  return base || 'attachment'
}
function mediaExtension(mimeType, fileName) {
  const known = EXTENSIONS.get(String(mimeType || '').split(';')[0].trim().toLowerCase())
  if (known) return known
  const extension = extname(safeName(fileName)).toLowerCase()
  return /^\.[a-z0-9]{1,8}$/.test(extension) ? extension : '.bin'
}
function mediaUrl(account, id) {
  return '/aharane/api/chats/' + account + '/media/' + encodeURIComponent(id)
}

export function createChatStore({ dataDir, logger = console, onChange = () => {} } = {}) {
  if (!dataDir) throw new TypeError('Chat store requires a persistent data directory.')
  const root = join(dataDir, 'chats')
  const mediaRoot = join(dataDir, 'chat-media')
  const files = Object.fromEntries(['private', 'public'].map(id => [id, join(root, id + '.jsonl')]))
  const readMarkers = Object.fromEntries(['private', 'public'].map(id => [id, join(root, id + '.read.json')]))
  const deletedFiles = Object.fromEntries(['private', 'public'].map(id => [id, join(root, id + '.deleted.jsonl')]))
  const sendKeyFiles = Object.fromEntries(['private', 'public'].map(id => [id, join(root, id + '.send-keys.json')]))
  const queues = new Map()
  const mediaDownloads = new Map()
  const metadata = new Map()
  const metadataFile = join(root, 'group-subjects.json')
  let metadataReady, metadataVersion
  let metadataTail = Promise.resolve()
  const changed = data => { try { onChange({ ...data, publishedAt: Date.now() }) } catch {} }
  async function loadMetadata() {
    const info=await stat(metadataFile).catch(error=>{if(error.code==='ENOENT')return null;throw error})
    const version=info?info.mtimeMs+':'+info.size:'missing'
    if(version!==metadataVersion){metadataVersion=version;metadataReady=null}
    if (!metadataReady) metadataReady = readFile(metadataFile, 'utf8').then(JSON.parse).then(rows => {
      metadata.clear()
      for (const [key, value] of Object.entries(rows)) if (value && typeof value.subject === 'string') metadata.set(key, value)
    }).catch(error => { if (error.code !== 'ENOENT') throw error })
    return metadataReady
  }
  async function updateGroupMetadata(id, updates) {
    const account = accountId(id)
    await ensureReady(account); await loadMetadata()
    const changedJids=[]
    for (const value of updates || []) {
      const jid = safeJid(value.id || value.jid)
      if (!jid.endsWith('@g.us') || typeof value.subject !== 'string' || !value.subject.trim()) continue
      const key = account + '|' + jid, subject = value.subject.trim().slice(0, 256)
      if (metadata.get(key)?.subject === subject) continue
      metadata.set(key, { subject, updatedAt: Date.now() })
      changedJids.push(jid)
    }
    metadataTail = metadataTail.catch(() => {}).then(async () => {
      const temp = metadataFile + '.' + randomUUID() + '.tmp'
      await writeFile(temp, JSON.stringify(Object.fromEntries(metadata)), { mode: 0o600 })
      await rename(temp, metadataFile)
    })
    await metadataTail
    for(const jid of changedJids)changed({accountId:account,jid,metadata:true})
  }

  const ready = new Set()
  const initializing = new Map()
  const knownMessageKeys = new Map([...ACCOUNTS].map(id => [id, new Set()]))
  const MAX_KNOWN_MESSAGE_KEYS = 10000

  async function init() {
    await mkdir(root, { recursive: true, mode: 0o700 })
    await mkdir(mediaRoot, { recursive: true, mode: 0o700 })
    for (const id of ACCOUNTS) {
      await mkdir(join(mediaRoot, id), { recursive: true, mode: 0o700 })
      await chmod(join(mediaRoot, id), 0o700)
    }
  }

  async function ensureReady(id) {
    const account = accountId(id)
    if (ready.has(account)) return
    if (!initializing.has(account)) {
      const task = (async () => {
        await init()
        const text = await readFile(files[account], 'utf8').catch(error => {
          if (error?.code === 'ENOENT') return ''
          throw error
        })
        const keys = knownMessageKeys.get(account)
        const lines = text.split(String.fromCharCode(10)).filter(Boolean).slice(-MAX_KNOWN_MESSAGE_KEYS)
        for (const line of lines) {
          try {
            const row = JSON.parse(line)
            if (row && safeJid(row.jid) && typeof row.id === 'string') keys.add(row.jid + '|' + row.id)
          } catch {}
        }
        ready.add(account)
      })()
      initializing.set(account, task)
    }
    const pending = initializing.get(account)
    try {
      await pending
    } finally {
      if (initializing.get(account) === pending) initializing.delete(account)
    }
  }

  function enqueue(id, task) {
    const account = accountId(id)
    const previous = queues.get(account) || Promise.resolve()
    const next = previous.catch(() => {}).then(task)
    // Keep the internal queue tail fulfilled even when an operation rejects.
    // The caller still receives the original rejected promise, but a handled
    // failure must not leave an unobserved rejected queue-tail promise.
    const tracked = next.catch(() => {}).finally(() => {
      if (queues.get(account) === tracked) queues.delete(account)
    })
    queues.set(account, tracked)
    return next
  }

  async function readRows(id) {
    const account = accountId(id)
    await ensureReady(account)
    const text = await readFile(files[account], 'utf8').catch(error => {
      if (error?.code === 'ENOENT') return ''
      throw error
    })
    const rows = []
    for (const line of text.split('\n')) {
      if (!line) continue
      try {
        const row = JSON.parse(line)
        if (row && safeJid(row.jid) && typeof row.id === 'string') rows.push(row)
      } catch {
        logger.warn?.({ event: 'chat-store.invalid-row', accountId: account })
      }
    }
    return rows
  }

  async function readSendKeys(account) {
    return readFile(sendKeyFiles[account], 'utf8')
      .then(JSON.parse)
      .catch(error => {
        if (error?.code === 'ENOENT') return {}
        throw error
      })
  }

  async function writeSendKeys(account, value) {
    const temporary = sendKeyFiles[account] + '.' + randomUUID() + '.tmp'
    try {
      await writeFile(temporary, JSON.stringify(value), { encoding: 'utf8', mode: 0o600, flag: 'wx' })
      await rename(temporary, sendKeyFiles[account])
      await chmod(sendKeyFiles[account], 0o600)
    } finally {
      await unlink(temporary).catch(() => {})
    }
  }

  async function beginIdempotentSend(id, { clientMessageId, jid: jidValue, text, quotedMessageId = '' } = {}) {
    const account = accountId(id)
    const jid = safeJid(jidValue)
    const key = String(clientMessageId || '')
    if (!jid || !/^[A-Za-z0-9_-]{8,128}$/.test(key)) {
      throw Object.assign(new Error('A valid client message id and conversation are required.'), { status: 400 })
    }
    const content = String(text || '')
    const quote = String(quotedMessageId || '')
    const payloadHash = createHash('sha256').update(JSON.stringify({ jid, text: content, quotedMessageId: quote })).digest('hex')
    await ensureReady(account)
    return enqueue(account, async () => {
      const entries = await readSendKeys(account)
      const existing = entries[key]
      if (existing) {
        if (existing.payloadHash !== payloadHash || existing.jid !== jid) {
          throw Object.assign(new Error('This client message id was already used for different message content.'), { status: 409 })
        }
        if (existing.state === 'sent') return { state: 'sent', messageId: existing.messageId || '' }
        return { state: 'uncertain', messageId: existing.messageId || '' }
      }
      entries[key] = {
        clientMessageId: key,
        jid,
        payloadHash,
        state: 'sending',
        messageId: '',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      }
      await writeSendKeys(account, entries)
      return { state: 'sending', messageId: '' }
    })
  }

  async function beginIdempotentMediaSend(id, {
    clientMessageId, jid: jidValue, mimeType, fileName, caption = '',
    sha256, sizeBytes, isVoiceNote = false, durationSeconds = 0,
  } = {}) {
    const account = accountId(id)
    const jid = safeJid(jidValue)
    const key = String(clientMessageId || '')
    if (!jid || !/^[A-Za-z0-9_-]{8,128}$/.test(key)) {
      throw Object.assign(new Error('A valid client message id and conversation are required.'), { status: 400 })
    }
    const digest = String(sha256 || '')
    if (!/^[a-f0-9]{64}$/.test(digest) || !Number.isSafeInteger(Number(sizeBytes)) || Number(sizeBytes) <= 0) {
      throw Object.assign(new Error('A valid attachment digest and size are required.'), { status: 400 })
    }
    const payloadHash = createHash('sha256').update(JSON.stringify({
      jid, mimeType: String(mimeType || ''), fileName: String(fileName || ''),
      caption: String(caption || ''), sha256: digest, sizeBytes: Number(sizeBytes),
      isVoiceNote: isVoiceNote === true, durationSeconds: Math.max(0, Number(durationSeconds) || 0),
    })).digest('hex')
    await ensureReady(account)
    return enqueue(account, async () => {
      const entries = await readSendKeys(account)
      const existing = entries[key]
      if (existing) {
        if (existing.payloadHash !== payloadHash || existing.jid !== jid) {
          throw Object.assign(new Error('This client media id was already used for different attachment content.'), { status: 409 })
        }
        if (existing.state === 'sent') return { state: 'sent', messageId: existing.messageId || '' }
        return { state: 'uncertain', messageId: existing.messageId || '' }
      }
      entries[key] = {
        clientMessageId: key, jid, payloadHash, state: 'sending', messageId: '',
        createdAt: Date.now(), updatedAt: Date.now(), kind: 'media',
      }
      await writeSendKeys(account, entries)
      return { state: 'sending', messageId: '' }
    })
  }

  async function completeIdempotentSend(id, clientMessageId, messageId) {
    const account = accountId(id), key = String(clientMessageId || '')
    if (!/^[A-Za-z0-9_-]{8,128}$/.test(key)) throw Object.assign(new Error('Invalid client message id.'), { status: 400 })
    return enqueue(account, async () => {
      const entries = await readSendKeys(account)
      const existing = entries[key]
      if (!existing) throw Object.assign(new Error('The send intent was not found.'), { status: 404 })
      if (existing.state === 'sent' && existing.messageId && existing.messageId !== String(messageId || '')) {
        throw Object.assign(new Error('The client message id resolved to a different WhatsApp message.'), { status: 409 })
      }
      existing.state = 'sent'
      existing.messageId = String(messageId || '').slice(0, 256)
      existing.updatedAt = Date.now()
      await writeSendKeys(account, entries)
      return { state: 'sent', messageId: existing.messageId }
    })
  }

  async function getIdempotentSend(id, clientMessageId) {
    const account = accountId(id), key = String(clientMessageId || '')
    if (!/^[A-Za-z0-9_-]{8,128}$/.test(key)) return null
    const entries = await readSendKeys(account)
    const row = entries[key]
    return row ? { state: row.state, messageId: row.messageId || '' } : null
  }

  async function recordDeleted(id, jid, messageId) {
    const account = accountId(id)
    const key = String(messageId || '')
    if (!jid || !/^[A-Za-z0-9_-]{1,256}$/.test(key)) return
    const rows = await readFile(deletedFiles[account], 'utf8').catch(error => {
      if (error?.code === 'ENOENT') return ''
      throw error
    })
    const existing = rows.split('\n').filter(Boolean).slice(-1000).some(line => {
      try { const row = JSON.parse(line); return row.jid === jid && row.id === key } catch { return false }
    })
    if (!existing) {
      await appendFile(deletedFiles[account], JSON.stringify({ jid, id: key, deletedAt: Date.now() }) + '\n', { encoding: 'utf8', mode: 0o600 })
      await chmod(deletedFiles[account], 0o600)
    }
  }

  async function listDeletedMessageIds(id, jidValue, limit = 1000) {
    const account = accountId(id), jid = safeJid(jidValue)
    if (!jid) throw Object.assign(new Error('Invalid WhatsApp conversation.'), { status: 400 })
    await ensureReady(account)
    const content = await readFile(deletedFiles[account], 'utf8').catch(error => {
      if (error?.code === 'ENOENT') return ''
      throw error
    })
    return content.split('\n').filter(Boolean).slice(-Math.max(1, Math.min(2000, Number(limit) || 1000)))
      .flatMap(line => {
        try {
          const row = JSON.parse(line)
          return row.jid === jid && typeof row.id === 'string' ? [row.id] : []
        } catch { return [] }
      })
  }

  async function listRemoteDeletedMessages(id, jidValue, limit = 1000) {
    const account = accountId(id), jid = safeJid(jidValue)
    if (!jid) throw Object.assign(new Error('Invalid WhatsApp conversation.'), { status: 400 })
    await ensureReady(account)
    const rows = await readRows(account)
    return rows
      .filter(row => row.jid === jid && row.deletedByRemote === true && row.viewOnce !== true)
      .sort((a, b) => (Number(a.deletedAt) || 0) - (Number(b.deletedAt) || 0))
      .slice(-Math.max(1, Math.min(2000, Number(limit) || 1000)))
      .map(row => ({ id: row.id, deletedAt: Number(row.deletedAt) || 0 }))
  }

  async function writeReadMarkers(id, markers) {
    const account = accountId(id)
    const file = readMarkers[account]
    const tmp = file + '.' + randomUUID() + '.tmp'
    await writeFile(tmp, JSON.stringify(markers), { mode: 0o600, flag: 'wx' })
    await rename(tmp, file)
    await chmod(file, 0o600)
  }

  async function persist(id, record) {
    const account = accountId(id), persistStartedAt=Date.now()
    await ensureReady(account)
    return enqueue(account, async () => {
      const key = record.jid + '|' + record.id
      const known = knownMessageKeys.get(account)
      if (known.has(key)) {
        const rows = await readRows(account)
        const index = rows.findIndex(row => row.jid === record.jid && row.id === record.id)
        if (index >= 0) {
          const previous = rows[index]
          const sameMedia = previous.type === record.type &&
            previous.mimeType === record.mimeType &&
            previous.fileName === record.fileName &&
            previous.size === record.size
          const updated = {
            ...previous,
            ...record,
            status: record.status || previous.status || '',
            origin: record.origin || previous.origin || '',
            receivedAt: previous.receivedAt || record.receivedAt,
            commandInvocation: previous.commandInvocation || record.commandInvocation,
            commandOutcome: previous.commandOutcome || '',
            reactions: Array.isArray(previous.reactions) ? previous.reactions : [],
            pollOptions: Array.isArray(record.pollOptions) && record.pollOptions.length
              ? record.pollOptions : (Array.isArray(previous.pollOptions) ? previous.pollOptions : []),
            pollSelectableCount: Number(record.pollOptions?.length)
              ? record.pollSelectableCount : (previous.pollSelectableCount || 1),
            pollVoteCounts: previous.pollVoteCounts || {},
            pollVotesByActor: previous.pollVotesByActor || {},
            starred: previous.starred === true,
            viewOnceViewed: previous.viewOnceViewed === true,
            mediaFile: sameMedia ? (previous.mediaFile || '') : '',
            mediaUrl: sameMedia ? (previous.mediaUrl || '') : '',
            mediaUnavailable: sameMedia ? (previous.mediaUnavailable || record.mediaUnavailable || '') : (record.mediaUnavailable || ''),
            sourceMessage: sameMedia && previous.mediaFile ? '' : record.sourceMessage,
          }
          if (JSON.stringify(updated) !== JSON.stringify(previous)) {
            if (!sameMedia && previous.mediaFile && /^[a-f0-9]{64}\.[a-z0-9]{1,8}$/.test(previous.mediaFile)) {
              await unlink(join(mediaRoot, account, previous.mediaFile)).catch(() => {})
            }
            rows[index] = updated
            await rewriteRows(account, rows)
          }
          return updated
        }
        // The bounded in-memory de-duplication set may have outlived an old
        // row index. Do not append a duplicate without checking disk state.
        return record
      }
      await appendFile(files[account], JSON.stringify(record) + String.fromCharCode(10), { encoding: 'utf8', mode: 0o600 })
      await chmod(files[account], 0o600)
      changed({ accountId: account, jid: record.jid, messageId: record.id, receivedAt: record.receivedAt, processingStartedAt: record.processingStartedAt, persistStartedAt, persistedAt: Date.now(), persistDurationMs: Date.now()-persistStartedAt })
      known.add(key)
      if (known.size > MAX_KNOWN_MESSAGE_KEYS) known.delete(known.values().next().value)
      return record
    })
  }

  async function recordMessage({ sessionId, message, socket, systemText = '', origin = '', receivedAt = Date.now() } = {}) {
    const account = accountId(sessionId)
    const key = message?.key || {}
    const jid = safeJid(key.remoteJid)
    const id = String(key.id || '').slice(0, 256)
    const normalizedSystemText = String(systemText || '').trim().slice(0, 1200)
    const isSystem = normalizedSystemText.length > 0
    if (!jid || !id || (!message?.message && !isSystem)) return null
    const extracted = isSystem
      ? { type: 'text', text: normalizedSystemText, mimeType: '', fileName: '', size: 0, duration: 0, ptt: false, media: false, viewOnce: false }
      : messageContent(message)
    const ts = timestamp(message.messageTimestamp)
    const fromMe = key.fromMe === true
    const directionKnown = typeof key.fromMe === 'boolean'
    if (extracted.type === 'reaction') {
      const { body } = unwrap(message.message)
      const reaction = body.reactionMessage || {}
      return applyReaction(account, jid, String(reaction.key?.id || ''), String(reaction.text || ''),
        fromMe ? 'You' : (String(message.pushName || key.participant || 'Contact').slice(0, 120)))
    }

    let sourceMessage = ''
    try {
        const serialized = JSON.stringify(message)
        if (serialized && Buffer.byteLength(serialized, 'utf8') <= 512 * 1024) sourceMessage = serialized
    } catch {}
    const record = {
      id, jid, fromMe, directionKnown, participant: String(key.participant || ''),
      pushName: String(message.pushName || '').slice(0, 120),
      commandInvocation: false,
      system: isSystem, receivedAt, processingStartedAt: Date.now(), origin: ['owner','bot'].includes(origin) ? origin : '',
      timestamp: ts, type: extracted.type, text: extracted.text,
      mimeType: extracted.mimeType, fileName: extracted.fileName ? safeName(extracted.fileName) : '',
      size: extracted.size, duration: extracted.duration || 0, ptt: extracted.ptt === true,
      mediaFile: '', mediaUrl: '', sourceMessage,
      quotedMessageId: quotedMessageId(message),
      quotedMessageText: quotedMessageText(message),
      viewOnce: extracted.viewOnce, viewOnceViewed: false, status: '',
      pollOptions: extracted.pollOptions || [],
      pollSelectableCount: extracted.pollSelectableCount || 1,
      pollVoteCounts: {},
      pollVotesByActor: {},
      reactions: [], starred: false,
    }
    if (extracted.media && extracted.size > MAX_MEDIA_BYTES) {
      record.mediaUnavailable = 'Media is larger than the Local Studio download limit.'
    } else if (extracted.media && !sourceMessage) {
      record.mediaUnavailable = 'This older or unsupported media message cannot be downloaded on demand.'
    }

    return persist(account, record)
  }

  async function recordHistoryMessages({sessionId,messages,receivedAt=Date.now()}={}) {
    const account=accountId(sessionId)
    // Snapshot the complete persisted identity set once per historical batch.
    // Old history must neither duplicate nor downgrade a newer live record.
    const known=new Set((await readRows(account)).map(row=>row.jid+'|'+row.id))
    let added=0
    for(const message of Array.isArray(messages)?messages:[]){
      const jid=safeJid(message?.key?.remoteJid),id=String(message?.key?.id||''),key=jid+'|'+id
      if(!jid||!id||!message.message||known.has(key))continue
      const row=await recordMessage({sessionId:account,message,receivedAt})
      if(row){known.add(key);added++}
    }
    return {added}
  }

  async function listChats(id, { limit = 200, query = '' } = {}) {
    const account = accountId(id)
    const [rows, markersRaw] = await Promise.all([
      readRows(account),
      readFile(readMarkers[account], 'utf8').then(JSON.parse).catch(() => ({})),
    ])
    await loadMetadata()
    const lastByJid = new Map()
    const nameByJid = new Map()
    const unread = new Map()
    for (const row of rows) {
      const old = lastByJid.get(row.jid)
      if (!old || row.timestamp >= old.timestamp) lastByJid.set(row.jid, row)
      if (!row.jid.endsWith('@g.us') && !row.fromMe && row.pushName && (!nameByJid.has(row.jid) || row.timestamp >= nameByJid.get(row.jid).timestamp)) nameByJid.set(row.jid, { name: row.pushName, timestamp: row.timestamp })
      if (!row.fromMe && row.timestamp > Number(markersRaw[row.jid] || 0)) {
        unread.set(row.jid, (unread.get(row.jid) || 0) + 1)
      }
    }
    const term = String(query || '').trim().toLowerCase()
    return [...lastByJid.values()]
      .filter(row => !term || row.jid.toLowerCase().includes(term) ||
        (metadata.get(account + '|' + row.jid)?.subject || '').toLowerCase().includes(term) || row.pushName.toLowerCase().includes(term) || row.text.toLowerCase().includes(term))
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, Math.max(1, Math.min(500, Number(limit) || 200)))
      .map(row => ({
        jid: row.jid,
        name: row.jid.endsWith('@g.us') ? metadata.get(account + '|' + row.jid)?.subject || 'WhatsApp group' : nameByJid.get(row.jid)?.name || row.jid.replace(/@.*$/, ''),
        subjectKnown: !row.jid.endsWith('@g.us') || metadata.has(account + '|' + row.jid),
        lastParticipant: row.jid.endsWith('@g.us') && !row.fromMe ? row.pushName || row.participant : '',
        group: row.jid.endsWith('@g.us'),
        lastMessage: row.viewOnce ? 'View once · ' + (row.type === 'video' ? 'Video' : 'Photo') : row.text || (row.type === 'unsupported' ? 'Message' : 'Attachment · ' + row.type),
        lastMessageType: row.type, timestamp: row.timestamp,
        fromMe: row.fromMe, unreadCount: unread.get(row.jid) || 0,
      }))
  }

  async function getMessages(id, jidValue, { limit = 200, before = 0, after = 0, beforeId = '', afterId = '', pollActorKey = '' } = {}) {
    const account = accountId(id)
    const jid = safeJid(jidValue)
    if (!jid) throw Object.assign(new Error('Invalid WhatsApp conversation.'), { status: 400 })
    const rows = await readRows(account)
    const maxBefore = Number(before) || Infinity
    const minAfter = Number(after) || 0
    const olderThanCursor = row => {
      if (!Number.isFinite(maxBefore)) return true
      if (row.timestamp < maxBefore) return true
      if (row.timestamp > maxBefore) return false
      return beforeId ? String(row.id).localeCompare(String(beforeId)) < 0 : false
    }
    const newerThanCursor = row => {
      if (!minAfter || row.timestamp > minAfter) return true
      if (row.timestamp < minAfter) return false
      // Older clients without a message-id cursor receive the inclusive
      // timestamp boundary; the composite primary key makes that safe.
      return afterId ? String(row.id).localeCompare(String(afterId)) > 0 : true
    }
    const pageLimit = Math.max(1, Math.min(500, Number(limit) || 200))
    const matching = rows.filter(row =>
      row.jid === jid && olderThanCursor(row) && newerThanCursor(row)
    ).sort((a, b) => a.timestamp - b.timestamp || String(a.id).localeCompare(String(b.id)))
    const isOlderPage = Number(before) > 0
    const isDeltaPage = Number(after) > 0
    const page = isOlderPage ? matching.slice(-pageLimit) : isDeltaPage ? matching.slice(0, pageLimit) : matching.slice(-pageLimit)
    return page.map(row => {
      const pollOptions = Array.isArray(row.pollOptions) ? row.pollOptions : []
      const optionHash = option => createHash('sha256').update(Buffer.from(String(option), 'utf8')).digest('hex')
      const counts = row.pollVoteCounts || {}
      const mine = /^[a-f0-9]{64}$/.test(String(pollActorKey || ''))
        ? (row.pollVotesByActor?.[pollActorKey] || []) : []
      return {
        id: row.id, jid: row.jid, fromMe: row.fromMe, participant: row.participant,
        pushName: row.pushName, timestamp: row.timestamp, type: row.type, text: row.text,
        system: row.system === true,
        pollOptions,
        pollSelectableCount: Math.max(1, Number(row.pollSelectableCount) || 1),
        pollVoteCounts: Object.fromEntries(pollOptions.map(option => [option, Number(counts[optionHash(option)]) || 0])),
        pollMyVotes: pollOptions.filter(option => mine.includes(optionHash(option))),
        mimeType: row.mimeType, fileName: row.fileName, size: row.size, duration: row.duration || 0,
        mediaUrl: row.viewOnce ? '' : row.mediaFile ? row.mediaUrl || mediaUrl(account, row.id) : '',
        viewOnce: row.viewOnce === true, viewOnceViewed: row.viewOnceViewed === true,
        mediaUnavailable: row.mediaUnavailable || '', mediaAvailable: Boolean(row.sourceMessage && MEDIA_TYPES.has(row.type) && !row.mediaUnavailable),
        quotedMessageId: row.quotedMessageId || quotedMessageIdFromSource(row.sourceMessage),
        quotedMessageText: row.quotedMessageText || quotedMessageTextFromSource(row.sourceMessage),
        reactions: Array.isArray(row.reactions) ? row.reactions : [], starred: row.starred === true, ptt: row.ptt === true, status: row.status || '',
        deletedByRemote: row.deletedByRemote === true, deletedAt: Number(row.deletedAt) || 0,
      }
    })
  }

  async function searchMessages(id, { query = '', limit = 60, jid: jidValue = '' } = {}) {
    const account = accountId(id)
    const term = String(query || '').trim().toLocaleLowerCase()
    if (term.length < 2) return []
    const rows = await readRows(account)
    const wantedJid = jidValue ? safeJid(jidValue) : ''
    if (jidValue && !wantedJid) throw Object.assign(new Error('Invalid WhatsApp conversation.'), { status: 400 })
    return rows
      .filter(row => (!wantedJid || row.jid === wantedJid) && [row.text, row.pushName, row.fileName, row.jid].some(value =>
        String(value || '').toLocaleLowerCase().includes(term)
      ))
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, Math.max(1, Math.min(100, Number(limit) || 60)))
      .map(row => ({
        id: row.id, jid: row.jid, fromMe: row.fromMe, pushName: row.pushName,
        timestamp: row.timestamp, type: row.type, text: row.text,
        fileName: row.fileName,
        deletedByRemote: row.deletedByRemote === true,
        deletedAt: Number(row.deletedAt) || 0,
        quotedMessageText: row.quotedMessageText || quotedMessageTextFromSource(row.sourceMessage),
      }))
  }

  async function getMessage(id, jidValue, messageId) {
    const account = accountId(id), jid = safeJid(jidValue), key = String(messageId || '')
    if (!jid || !/^[A-Za-z0-9_-]{1,256}$/.test(key)) throw Object.assign(new Error('Invalid message reference.'), { status: 400 })
    const rows = await readRows(account), row = rows.find(item => item.jid === jid && item.id === key)
    if (!row) return null
    let sourceMessage = null
    if (row.sourceMessage) {
      try { sourceMessage = reviveMessage(JSON.parse(row.sourceMessage)) } catch {}
    }
    if (!sourceMessage && ['conversation', 'extendedTextMessage'].includes(row.type) && row.text) {
      sourceMessage = { key: { remoteJid: row.jid, id: row.id, fromMe: row.fromMe === true, ...(row.participant ? { participant: row.participant } : {}) },
        message: { conversation: row.text }, messageTimestamp: Math.floor(row.timestamp / 1000), pushName: row.pushName || '' }
    }
    return { id: row.id, jid: row.jid, fromMe: row.fromMe, participant: row.participant,
      pushName: row.pushName, timestamp: row.timestamp, type: row.type, text: row.text,
      pollOptions: Array.isArray(row.pollOptions) ? row.pollOptions : [],
      pollSelectableCount: Math.max(1, Number(row.pollSelectableCount) || 1),
      pollVoteCounts: row.pollVoteCounts || {},
      mimeType: row.mimeType, fileName: row.fileName, size: row.size, viewOnce: row.viewOnce === true,
      key: { remoteJid: row.jid, id: row.id, fromMe: row.fromMe === true, ...(row.participant ? { participant: row.participant } : {}) },
      starred: row.starred === true,
      quotedMessageText: row.quotedMessageText || quotedMessageTextFromSource(row.sourceMessage),
      sourceMessage }
  }

  function reviveMessage(value) {
    if (Array.isArray(value)) return value.map(reviveMessage)
    if (!value || typeof value !== 'object') return value
    if (value.type === 'Buffer' && Array.isArray(value.data)) return Buffer.from(value.data)
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, reviveMessage(child)]))
  }

  async function downloadMessageMedia(id, jidValue, messageId, downloadMedia, socket) {
    const account = accountId(id), jid = safeJid(jidValue), key = String(messageId || '')
    if (!jid || !/^[A-Za-z0-9_-]{1,256}$/.test(key) || typeof downloadMedia !== 'function') {
      throw Object.assign(new Error('Invalid media request.'), { status: 400 })
    }
    const identity = account + '|' + jid + '|' + key
    if (mediaDownloads.has(identity)) return mediaDownloads.get(identity)
    const task = (async () => {
      const row = (await readRows(account)).find(item => item.jid === jid && item.id === key)
      if (!row || !MEDIA_TYPES.has(row.type) || row.viewOnceViewed) return null
      if (row.mediaFile && /^[a-f0-9]{64}\.[a-z0-9]{1,8}$/.test(row.mediaFile)) {
        const info = await stat(join(mediaRoot, account, row.mediaFile)).catch(() => null)
        if (info?.isFile() && info.size <= MAX_MEDIA_BYTES) return { id: key, mediaUrl: row.mediaUrl || mediaUrl(account, key), viewOnce: row.viewOnce === true }
      }
      if (!row.sourceMessage || row.size > MAX_MEDIA_BYTES) return null
      let source
      try { source = reviveMessage(JSON.parse(row.sourceMessage)) } catch { return null }
      let buffer, lastDownloadError
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          const data = await downloadMedia(source, socket)
          buffer = Buffer.isBuffer(data) ? data : Buffer.from(data || [])
          lastDownloadError = null
          break
        } catch (error) {
          lastDownloadError = error
          if (attempt === 0) await new Promise(resolve => setTimeout(resolve, 200))
        }
      }
      if (lastDownloadError) {
        // Keep the encrypted source so the user can retry later. Log only a
        // bounded error class/code; Baileys errors can contain private media URLs.
        logger.warn?.({
          event: 'chat-media.download-failed',
          accountId: account,
          messageId: key,
          attempts: 2,
          failure: String(lastDownloadError?.code || lastDownloadError?.name || 'unknown').slice(0, 80),
        })
        throw Object.assign(new Error('Attachment could not be retrieved. Check this account’s connection and retry.'), { status: 502 })
      }
      if (!buffer.length || buffer.length > MAX_MEDIA_BYTES) throw Object.assign(new Error('Attachment is empty or exceeds the 24 MB limit.'), { status: 413 })
      return enqueue(account, async () => {
        const rows = await readRows(account), latest = rows.find(item => item.jid === jid && item.id === key)
        if (!latest || latest.viewOnceViewed) return null
        const extension = mediaExtension(latest.mimeType, latest.fileName)
        const storedName = createHash('sha256').update(account + ':' + key).digest('hex') + extension
        const full = join(mediaRoot, account, storedName), temp = full + '.' + randomUUID() + '.tmp'
        await writeFile(temp, buffer, { flag: 'wx', mode: 0o600 }); await rename(temp, full)
        latest.mediaFile = storedName; latest.size = buffer.length
        latest.mediaUrl = latest.viewOnce ? '' : mediaUrl(account, key)
        latest.mediaUnavailable = ''; latest.sourceMessage = ''
        if (!latest.fileName) latest.fileName = 'WhatsApp ' + latest.type + extension
        await rewriteRows(account, rows)
        return { id: key, mediaUrl: latest.mediaUrl, viewOnce: latest.viewOnce === true }
      })
    })().finally(() => mediaDownloads.delete(identity))
    mediaDownloads.set(identity, task)
    return task
  }

  async function applyPollVote(id, jidValue, pollMessageId, actorKey, selectedOptionHashes) {
    const account = accountId(id), jid = safeJid(jidValue), key = String(pollMessageId || '')
    const actor = String(actorKey || '')
    if (!jid || !/^[A-Za-z0-9_-]{1,256}$/.test(key) || !/^[a-f0-9]{64}$/.test(actor)) {
      throw Object.assign(new Error('Invalid poll vote reference.'), { status: 400 })
    }
    if (!Array.isArray(selectedOptionHashes) || selectedOptionHashes.length < 1 || selectedOptionHashes.length > 20 ||
        selectedOptionHashes.some(value => !/^[a-f0-9]{64}$/.test(String(value || ''))) ||
        new Set(selectedOptionHashes).size !== selectedOptionHashes.length) {
      throw Object.assign(new Error('The poll vote contains invalid option hashes.'), { status: 400 })
    }
    return enqueue(account, async () => {
      const rows = await readRows(account)
      const row = rows.find(item => item.jid === jid && item.id === key && item.type === 'poll')
      if (!row) return null
      const optionHashes = new Set((row.pollOptions || []).map(option =>
        createHash('sha256').update(Buffer.from(String(option), 'utf8')).digest('hex')
      ))
      if (selectedOptionHashes.some(value => !optionHashes.has(value))) {
        throw Object.assign(new Error('This vote contains an option that is not part of the poll.'), { status: 400 })
      }
      if (selectedOptionHashes.length > Math.max(1, Number(row.pollSelectableCount) || 1)) {
        throw Object.assign(new Error('This poll allows fewer selections.'), { status: 400 })
      }

      const voters = { ...(row.pollVotesByActor || {}) }
      voters[actor] = [...selectedOptionHashes]
      const actorKeys = Object.keys(voters)
      while (actorKeys.length > 5000) delete voters[actorKeys.shift()]
      const counts = {}
      for (const hashes of Object.values(voters)) {
        for (const hash of Array.isArray(hashes) ? hashes : []) {
          counts[hash] = (counts[hash] || 0) + 1
        }
      }
      row.pollVotesByActor = voters
      row.pollVoteCounts = counts
      await rewriteRows(account, rows)
      return {
        pollOptions: row.pollOptions || [],
        pollVoteCounts: Object.fromEntries((row.pollOptions || []).map(option => {
          const hash = createHash('sha256').update(Buffer.from(String(option), 'utf8')).digest('hex')
          return [option, Number(counts[hash]) || 0]
        })),
        totalVoters: Object.keys(voters).length,
      }
    })
  }

  async function applyReaction(id, jidValue, messageId, emoji, actor = 'You') {
    const account = accountId(id), jid = safeJid(jidValue), key = String(messageId || '')
    if (!jid || !/^[A-Za-z0-9_-]{1,256}$/.test(key)) throw Object.assign(new Error('Invalid message reference.'), { status: 400 })
    return enqueue(account, async () => {
      const rows = await readRows(account), row = rows.find(item => item.jid === jid && item.id === key)
      if (!row) return null
      const reactions = Array.isArray(row.reactions) ? row.reactions.filter(item => item.actor !== actor) : []
      if (emoji) reactions.push({ actor: String(actor).slice(0, 120), emoji: String(emoji).slice(0, 16) })
      row.reactions = reactions
      await rewriteRows(account, rows)
      return reactions
    })
  }

  async function deleteMessage(id, jidValue, messageId) {
    const account = accountId(id), jid = safeJid(jidValue), key = String(messageId || '')
    if (!jid || !/^[A-Za-z0-9_-]{1,256}$/.test(key)) throw Object.assign(new Error('Invalid message reference.'), { status: 400 })
    return enqueue(account, async () => {
      const rows = await readRows(account), index = rows.findIndex(item => item.jid === jid && item.id === key)
      if (index < 0) return false
      const [removed] = rows.splice(index, 1)
      await recordDeleted(account, jid, key)
      if (removed.mediaFile && /^[a-f0-9]{64}\.[a-z0-9]{1,8}$/.test(removed.mediaFile)) {
        await unlink(join(mediaRoot, account, removed.mediaFile)).catch(() => {})
      }
      await rewriteRows(account, rows)
      return true
    })
  }

  async function markMessageDeletedRemotely(id, jidValue, messageId, explicitFromMe = null) {
    const account = accountId(id), jid = safeJid(jidValue), key = String(messageId || '')
    if (!jid || !/^[A-Za-z0-9_-]{1,256}$/.test(key)) throw Object.assign(new Error('Invalid message reference.'), { status: 400 })
    return enqueue(account, async () => {
      const rows = await readRows(account)
      const row = rows.find(item => item.jid === jid && item.id === key)
      if (!row || explicitFromMe === true || row.fromMe === true || row.viewOnce === true || row.deletedByRemote === true) return Boolean(row?.deletedByRemote)
      const directionVerified = explicitFromMe === false || (row.directionKnown === true && row.fromMe === false)
      if (!directionVerified) return false
      row.fromMe = false
      row.directionKnown = true
      row.deletedByRemote = true
      row.deletedAt = Date.now()
      // Keep the original message body and its server-side media reference.
      // This is an informational marker, not a local delete/tombstone.
      await rewriteRows(account, rows)
      return true
    })
  }

  async function markMessageDeletedByOther(id, jidValue, messageId) {
    const account = accountId(id), jid = safeJid(jidValue), key = String(messageId || '')
    if (!jid || !/^[A-Za-z0-9_-]{1,256}$/.test(key)) throw Object.assign(new Error('Invalid message reference.'), { status: 400 })
    return enqueue(account, async () => {
      const rows = await readRows(account)
      const row = rows.find(item => item.jid === jid && item.id === key)
      if (!row || row.viewOnce === true || row.deletedByRemote === true) return Boolean(row?.deletedByRemote)
      row.deletedByRemote = true
      row.deletedAt = Date.now()
      // The caller only invokes this for a REVOKE event explicitly sent by
      // the other WhatsApp participant. The deleted message itself may be
      // incoming or outgoing; retain the original in either case.
      await rewriteRows(account, rows)
      return true
    })
  }

  async function markConversationIncomingMessagesDeletedRemotely(id, jidValue) {
    const account = accountId(id), jid = safeJid(jidValue)
    if (!jid) throw Object.assign(new Error('Invalid WhatsApp conversation.'), { status: 400 })
    return enqueue(account, async () => {
      const rows = await readRows(account)
      let marked = 0
      const deletedAt = Date.now()
      for (const row of rows) {
        // Only mark messages whose sender is explicitly the other participant.
        // Unknown direction and our own messages are preserved without guessing.
        if (row.jid !== jid || row.directionKnown === false || row.fromMe !== false || row.deletedByRemote === true || row.viewOnce === true) continue
        row.deletedByRemote = true
        row.deletedAt = deletedAt
        marked += 1
      }
      if (marked > 0) await rewriteRows(account, rows)
      return marked
    })
  }

  async function updateMessageStatus(id, jidValue, messageId, status) {
    const account = accountId(id), jid = safeJid(jidValue), key = String(messageId || '')
    if (!jid || !/^[A-Za-z0-9_-]{1,256}$/.test(key)) throw Object.assign(new Error('Invalid message reference.'), { status: 400 })
    const value = String(status || '').toLowerCase()
    if (!['pending', 'sent', 'delivered', 'read', 'failed'].includes(value)) return null
    return enqueue(account, async () => {
      const rows = await readRows(account), row = rows.find(item => item.jid === jid && item.id === key)
      if (!row || row.viewOnceViewed === true || row.status === value) return row || null
      // Receipt events can arrive out of order after reconnects. A stale
      // delivered event must never turn actual blue read ticks grey.
      const receiptOrder = { pending: 0, sent: 1, delivered: 2, read: 3 }
      if (row.status in receiptOrder && value in receiptOrder &&
          receiptOrder[value] <= receiptOrder[row.status]) return row
      // A late failure cannot undo a confirmed delivery or read receipt.
      if (value === 'failed' && ['delivered', 'read'].includes(row.status)) return row
      row.status = value
      await rewriteRows(account, rows)
      return { id: row.id, jid: row.jid, status: row.status }
    })
  }

  async function deleteConversationMessages(id, jidValue) {
    const account = accountId(id), jid = safeJid(jidValue)
    if (!jid) throw Object.assign(new Error('Invalid WhatsApp conversation.'), { status: 400 })
    return enqueue(account, async () => {
      const rows = await readRows(account)
      const removed = rows.filter(row => row.jid === jid)
      if (!removed.length) return 0
      for (const row of removed) {
        await recordDeleted(account, jid, row.id)
        if (row.mediaFile && /^[a-f0-9]{64}\.[a-z0-9]{1,8}$/.test(row.mediaFile)) {
          await unlink(join(mediaRoot, account, row.mediaFile)).catch(() => {})
        }
      }
      await rewriteRows(account, rows.filter(row => row.jid !== jid))
      for (const row of removed) knownMessageKeys.get(account)?.delete(jid + '|' + row.id)
      return removed.length
    })
  }

  async function setStarred(id, jidValue, messageId, starred) {
    const account = accountId(id), jid = safeJid(jidValue), key = String(messageId || '')
    if (!jid || !/^[A-Za-z0-9_-]{1,256}$/.test(key)) throw Object.assign(new Error('Invalid message reference.'), { status: 400 })
    return enqueue(account, async () => {
      const rows = await readRows(account), row = rows.find(item => item.jid === jid && item.id === key)
      if (!row) return null
      row.starred = starred === true
      await rewriteRows(account, rows)
      return { id: row.id, starred: row.starred }
    })
  }

  async function listStarredMessages(id, { limit = 200 } = {}) {
    const account = accountId(id), rows = await readRows(account)
    return rows.filter(row => row.starred === true)
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, Math.max(1, Math.min(500, Number(limit) || 200)))
      .map(row => ({
        id: row.id, jid: row.jid, fromMe: row.fromMe, pushName: row.pushName,
        timestamp: row.timestamp, type: row.type, text: row.text, fileName: row.fileName,
        mediaUrl: row.viewOnce ? '' : row.mediaFile ? row.mediaUrl || mediaUrl(account, row.id) : '',
      }))
  }

  async function getMediaGallery(id, jidValue, { limit = 300 } = {}) {
    const account = accountId(id), jid = safeJid(jidValue)
    if (!jid) throw Object.assign(new Error('Invalid WhatsApp conversation.'), { status: 400 })
    const rows = await readRows(account)
    return rows.filter(row => row.jid === jid && MEDIA_TYPES.has(row.type) && row.viewOnce !== true)
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, Math.max(1, Math.min(500, Number(limit) || 300)))
      .map(row => ({
        id: row.id, type: row.type, text: row.text, fileName: row.fileName,
        mimeType: row.mimeType, size: row.size, timestamp: row.timestamp,
        mediaUrl: row.mediaFile ? row.mediaUrl || mediaUrl(account, row.id) : '',
        mediaAvailable: Boolean(row.sourceMessage && !row.mediaUnavailable), mediaUnavailable: row.mediaUnavailable || '',
      }))
  }

  async function exportConversation(id, jidValue, { limit = 500 } = {}) {
    const account = accountId(id), jid = safeJid(jidValue)
    if (!jid) throw Object.assign(new Error('Invalid WhatsApp conversation.'), { status: 400 })
    const rows = await readRows(account)
    return rows.filter(row => row.jid === jid)
      .sort((a, b) => a.timestamp - b.timestamp)
      .slice(-Math.max(1, Math.min(5000, Number(limit) || 500)))
      .map(row => ({
        id: row.id, jid: row.jid, fromMe: row.fromMe, participant: row.participant,
        pushName: row.pushName, timestamp: row.timestamp, type: row.type, text: row.text,
        mimeType: row.mimeType, fileName: row.fileName, size: row.size, duration: row.duration || 0,
        starred: row.starred === true, reactions: Array.isArray(row.reactions) ? row.reactions : [],
        mediaUrl: row.viewOnce ? '' : row.mediaFile ? row.mediaUrl || mediaUrl(account, row.id) : '',
        mediaAvailable: Boolean(row.sourceMessage && MEDIA_TYPES.has(row.type) && !row.mediaUnavailable),
        mediaUnavailable: row.mediaUnavailable || '',
      }))
  }

  async function markUnread(id, jidValue) {
    const account = accountId(id), jid = safeJid(jidValue)
    if (!jid) throw Object.assign(new Error('Invalid WhatsApp conversation.'), { status: 400 })
    const rows = await readRows(account)
    const latestIncoming = rows.filter(row => row.jid === jid && !row.fromMe)
      .reduce((max, row) => Math.max(max, Number(row.timestamp) || 0), 0)
    const markers = await readFile(readMarkers[account], 'utf8').then(JSON.parse).catch(() => ({}))
    markers[jid] = Math.max(0, latestIncoming - 1)
    await writeReadMarkers(account, markers)
    return { jid, unreadCount: rows.filter(row => row.jid === jid && !row.fromMe && row.timestamp > markers[jid]).length }
  }

  async function hasConversation(id, jidValue) {
    const account = accountId(id), jid = safeJid(jidValue)
    if (!jid) return false
    const rows = await readRows(account)
    return rows.some(row => row.jid === jid)
  }

  async function getMedia(id, messageId) {
    const account = accountId(id)
    const key = String(messageId || '')
    if (!/^[A-Za-z0-9_-]{1,256}$/.test(key)) throw Object.assign(new Error('Invalid media identifier.'), { status: 400 })
    const rows = await readRows(account)
    const row = rows.find(item => item.id === key && item.mediaFile && item.viewOnce !== true)
    if (!row || !/^[a-f0-9]{64}\.[a-z0-9]{1,8}$/.test(row.mediaFile)) return null
    const full = join(mediaRoot, account, row.mediaFile)
    const info = await stat(full).catch(() => null)
    if (!info?.isFile() || info.size > MAX_MEDIA_BYTES) return null
    return { path: full, jid: row.jid, mimeType: row.mimeType || 'application/octet-stream', fileName: row.fileName || 'attachment', size: info.size }
  }

  async function getViewOnceInfo(id, messageId) {
    const account = accountId(id)
    const key = String(messageId || '')
    if (!/^[A-Za-z0-9_-]{1,256}$/.test(key)) throw Object.assign(new Error('Invalid media identifier.'), { status: 400 })
    const rows = await readRows(account)
    const row = rows.find(item => item.id === key && item.viewOnce === true)
    if (!row) return null
    return { jid: row.jid, viewed: row.viewOnceViewed === true, mimeType: row.mimeType || '' }
  }

  async function rewriteRows(account, rows) {
    const temporary = files[account] + '.' + randomUUID() + '.tmp'
    try {
      const content = rows.length ? rows.map(row => JSON.stringify(row)).join('\n') + '\n' : ''
      await writeFile(temporary, content, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
      await rename(temporary, files[account])
      await chmod(files[account], 0o600)
      changed({ accountId: account, invalidated: true })
    } finally {
      await unlink(temporary).catch(() => {})
    }
  }

  async function consumeViewOnceMedia(id, messageId) {
    const account = accountId(id)
    const key = String(messageId || '')
    if (!/^[A-Za-z0-9_-]{1,256}$/.test(key)) throw Object.assign(new Error('Invalid media identifier.'), { status: 400 })
    return enqueue(account, async () => {
      const rows = await readRows(account)
      const row = rows.find(item => item.id === key && item.viewOnce === true)
      if (!row || row.viewOnceViewed === true || !/^[a-f0-9]{64}\.[a-z0-9]{1,8}$/.test(String(row.mediaFile || ''))) return null
      const full = join(mediaRoot, account, row.mediaFile)
      const info = await stat(full).catch(() => null)
      if (!info?.isFile() || info.size <= 0 || info.size > MAX_MEDIA_BYTES) return null
      const buffer = await readFile(full).catch(() => null)
      if (!buffer?.length || buffer.length > MAX_MEDIA_BYTES) return null

      // Persist the consumed state before responding. All consumers are serialized
      // per account, and the ordinary media endpoint refuses view-once records.
      row.viewOnceViewed = true
      row.mediaFile = ''
      row.mediaUrl = ''
      row.mediaUnavailable = 'This view-once media has already been opened.'
      await rewriteRows(account, rows)
      await unlink(full).catch(error => {
        logger.warn?.({ event: 'chat-media.view-once-cleanup-failed', accountId: account, messageId: key, error: String(error?.message || error).slice(0, 160) })
      })
      return {
        buffer, jid: row.jid, mimeType: row.mimeType || 'application/octet-stream',
        fileName: row.fileName || 'view-once-media', size: buffer.length,
      }
    })
  }

  async function markRead(id, jidValue) {
    const account = accountId(id), jid = safeJid(jidValue)
    if (!jid) throw Object.assign(new Error('Invalid WhatsApp conversation.'), { status: 400 })
    const rows = await readRows(account)
    const latest = rows.filter(row => row.jid === jid).reduce((max, row) => Math.max(max, row.timestamp), 0)
    const markers = await readFile(readMarkers[account], 'utf8').then(JSON.parse).catch(() => ({}))
    markers[jid] = latest || Date.now()
    await writeReadMarkers(account, markers)
    return { jid, readThrough: markers[jid] }
  }


  async function recordOutgoingMedia({ sessionId, jid: jidValue, buffer, mimeType, fileName, sendResult, text = '', ptt = false, duration = 0 } = {}) {
    const account = accountId(sessionId), jid = safeJid(jidValue)
    const id = String(sendResult?.key?.id || '')
    if (!jid || !id || !Buffer.isBuffer(buffer) || !buffer.length || buffer.length > MAX_MEDIA_BYTES) {
      throw Object.assign(new Error('Invalid outgoing media record.'), { status: 400 })
    }
    await ensureReady(account)
    const digest = createHash('sha256').update(account + ':' + id).digest('hex')
    const extension = mediaExtension(mimeType, fileName)
    const storedName = digest + extension
    const full = join(mediaRoot, account, storedName)
    const temp = full + '.' + randomUUID() + '.tmp'
    await writeFile(temp, buffer, { flag: 'wx', mode: 0o600 })
    await rename(temp, full)
    const type = String(mimeType || '').startsWith('image/') ? (mimeType === 'image/webp' ? 'sticker' : 'image')
      : String(mimeType || '').startsWith('video/') ? 'video'
      : String(mimeType || '').startsWith('audio/') ? 'audio' : 'document'
    const record = {
      id, jid, fromMe: true, origin: 'owner', participant: '', pushName: 'You', timestamp: Date.now(),
      type, text: String(text || '').slice(0, MAX_TEXT), mimeType: String(mimeType || ''),
      fileName: safeName(fileName), size: buffer.length, duration: Math.max(0, Number(duration) || 0), mediaFile: storedName,
      mediaUrl: mediaUrl(account, id), status: 'sent', ptt: ptt === true, reactions: [],
    }
    return persist(account, record)
  }

  async function metrics() {
    const now = Date.now(), hourlyMessages = Array(24).fill(0)
    let messagesLast24h = 0, totalMessages = 0
    for (const id of ACCOUNTS) {
      const rows = await readRows(id)
      totalMessages += rows.length
      for (const row of rows) {
        const age = now - Number(row.timestamp || 0)
        if (age < 0 || age >= 24 * 60 * 60 * 1000) continue
        messagesLast24h += 1
        const bucket = 23 - Math.min(23, Math.floor(age / (60 * 60 * 1000)))
        hourlyMessages[bucket] += 1
      }
    }
    // All counts are based only on persisted chat messages. Historical gaps
    // cannot be inferred from a newly paired WhatsApp session.
    const monthStart = new Date(Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), 1))
    const dayCount = new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 0)).getUTCDate()
    const dailySent = Array(dayCount).fill(0)
    const dailyReceived = Array(dayCount).fill(0)
    const unique = new Set()
    let availableSince = null
    for (const id of ACCOUNTS) {
      for (const row of await readRows(id)) {
        const ts = Number(row.timestamp)
        const key = id + '|' + String(row.jid || '') + '|' + String(row.id || '')
        if (!row.id || !Number.isFinite(ts) || ts <= 0 || ts > now || unique.has(key)) continue
        unique.add(key)
        if (availableSince === null || ts < availableSince) availableSince = ts
        if (ts < monthStart.getTime()) continue
        const day = new Date(ts).getUTCDate() - 1
        if (row.fromMe === true) dailySent[day] += 1
        else dailyReceived[day] += 1
      }
    }
    return {
      messagesLast24h, totalMessages, hourlyMessages,
      thisMonth: {
        timeZone: 'UTC',
        month: monthStart.toISOString().slice(0, 7),
        availableSince: availableSince == null ? null : new Date(availableSince).toISOString(),
        dailySent, dailyReceived,
        sent: dailySent.reduce((a, n) => a + n, 0),
        received: dailyReceived.reduce((a, n) => a + n, 0),
      },
    }
  }

  async function analytics(options) {
    const records = []
    for (const id of ACCOUNTS) for (const row of await readRows(id)) records.push({ ...row, accountId: id })
    return aggregateMessageActivity(records, options)
  }
  async function setCommandOutcome(id, jid, messageId, outcome) {
    const account = accountId(id)
    if (!['pending','succeeded','failed'].includes(outcome)) throw new TypeError('Invalid command outcome.')
    return enqueue(account, async () => {
      const rows = await readRows(account), row = rows.find(item => item.jid === jid && item.id === messageId)
      if (!row) return false
      row.commandInvocation = true; row.commandOutcome = outcome
      await rewriteRows(account, rows)
      return true
    })
  }

  async function mediaUsage() {
    await init()
    let total = 0, count = 0
    async function visit(directory) {
      const { readdir } = await import('node:fs/promises')
      const entries = await readdir(directory, { withFileTypes: true }).catch(() => [])
      for (const entry of entries) {
        const full = join(directory, entry.name)
        if (entry.isSymbolicLink()) continue
        if (entry.isDirectory()) await visit(full)
        else if (entry.isFile()) {
          const info = await stat(full).catch(() => null)
          if (info) { total += info.size; count += 1 }
        }
      }
    }
    await visit(mediaRoot)
    return { bytes: total, files: count }
  }

  return { init, recordHistoryMessages, analytics, setCommandOutcome, updateGroupMetadata, recordMessage, recordOutgoingMedia, listChats, getMessages, searchMessages, getMessage, downloadMessageMedia, applyReaction, applyPollVote, updateMessageStatus, markMessageDeletedRemotely, markMessageDeletedByOther, markConversationIncomingMessagesDeletedRemotely, listRemoteDeletedMessages, setStarred, listStarredMessages, getMediaGallery, exportConversation, markUnread, deleteMessage, deleteConversationMessages, listDeletedMessageIds, beginIdempotentSend, beginIdempotentMediaSend, completeIdempotentSend, getIdempotentSend, hasConversation, getMedia, getViewOnceInfo, consumeViewOnceMedia, markRead, mediaUsage, metrics }
}
