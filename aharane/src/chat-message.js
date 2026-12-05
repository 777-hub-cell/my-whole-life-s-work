import { basename, extname } from 'node:path'

// Pure helpers for turning WhatsApp message objects into stored chat rows.
// No state and no file access: everything here is safe to call from anywhere.
export const ACCOUNTS = new Set(['private', 'public'])
export const MAX_TEXT = 12000
export const MEDIA_TYPES = new Set(['image', 'video', 'audio', 'sticker', 'document'])
export const VIEW_ONCE_TYPES = new Set(['image', 'video'])
export const EXTENSIONS = new Map([
  ['image/jpeg', '.jpg'], ['image/png', '.png'], ['image/webp', '.webp'], ['image/gif', '.gif'],
  ['video/mp4', '.mp4'], ['video/3gpp', '.3gp'],
  ['audio/ogg', '.ogg'], ['audio/mpeg', '.mp3'], ['audio/mp4', '.m4a'], ['audio/aac', '.aac'],
  ['application/pdf', '.pdf'], ['text/plain', '.txt'],
])

export function accountId(value) {
  const id = String(value || '').trim().toLowerCase()
  if (!ACCOUNTS.has(id)) throw Object.assign(new Error('Unknown WhatsApp account.'), { status: 404 })
  return id
}
export function safeJid(value) {
  const jid = String(value || '').trim()
  if (/^\d{7,15}@s\.whatsapp\.net$/.test(jid)) return jid
  if (/^\d{5,25}(?:-\d{5,25})?@g\.us$/.test(jid)) return jid
  if (/^\d{5,25}@lid$/.test(jid)) return jid
  return ''
}
export function bareId(value) {
  const text = String(value || '').trim()
  const at = text.lastIndexOf('@')
  if (at < 1) return ''
  return text.slice(0, at).replace(/:\d+$/, '') + text.slice(at)
}
// Builds a jid/lid -> display-name directory from stored rows. LID and
// phone-number identities of the same person are linked through the
// alternate ids Baileys supplies, so a name learned under one resolves
// under the other.
export function buildNameIndex(rows, contacts = new Map()) {
  const names = new Map(), alias = new Map(), saved = new Map()
  const link = (a, b) => { a = bareId(a); b = bareId(b); if (a && b && a !== b) { alias.set(a, b); alias.set(b, a) } }
  for (const row of rows) {
    link(row.jid, row.remoteJidAlt); link(row.participant, row.participantAlt)
    if (row.fromMe || row.system) continue
    const name = String(row.pushName || '').trim()
    const id = bareId(row.jid.endsWith('@g.us') ? row.participant : row.jid)
    if (!id || !name) continue
    const old = names.get(id)
    if (!old || row.timestamp >= old.ts) names.set(id, { name, ts: row.timestamp })
  }
  for (const [id, entry] of contacts) {
    link(id, entry.alt)
    if (entry.name) saved.set(id, entry.name)
  }
  const lookup = value => {
    const id = bareId(value), other = alias.get(id)
    // Address-book / verified names win over push names.
    return saved.get(id) || saved.get(other) || names.get(id)?.name || names.get(other)?.name || ''
  }
  // Last resort: show a phone number (from the paired identity) rather than a raw LID.
  const label = value => {
    const id = bareId(value)
    const phone = id.endsWith('@s.whatsapp.net') ? id : (alias.get(id) || '')
    const pick = phone.endsWith('@s.whatsapp.net') ? phone : id
    return lookup(value) || pick.replace(/@.*$/, '')
  }
  return { lookup, label }
}
export function unwrap(content) {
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
export function quotedMessageId(message) {
  const { body } = unwrap(message?.message)
  for (const value of Object.values(body || {})) {
    const context = value?.contextInfo
    const id = String(context?.stanzaId || context?.quotedMessage?.key?.id || '').trim()
    if (id) return id.slice(0, 256)
  }
  return ''
}
export function quotedMessageIdFromSource(serialized) {
  if (!serialized) return ''
  try { return quotedMessageId(JSON.parse(serialized)) } catch { return '' }
}
export function quotedMessageText(message) {
  const { body } = unwrap(message?.message)
  for (const value of Object.values(body || {})) {
    const quoted = value?.contextInfo?.quotedMessage
    if (!quoted) continue
    const content = messageContent({ message: quoted })
    if (content.text) return content.text.slice(0, MAX_TEXT)
  }
  return ''
}
export function quotedMessageTextFromSource(serialized) {
  if (!serialized) return ''
  try { return quotedMessageText(JSON.parse(serialized)) } catch { return '' }
}
export function messageContent(message) {
  const { body, viewOnce } = unwrap(message?.message)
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
    ['interactiveMessage', 'interactive'], ['interactiveResponseMessage', 'interactive'],
    ['buttonsMessage', 'buttons'], ['listMessage', 'list'],
    ['templateMessage', 'template'], ['groupInviteMessage', 'invite'],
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
    } else if (type === 'interactive') {
      text = String(value.body?.text || value.header?.title || value.footer?.text || '').trim()
    } else if (type === 'buttons') {
      text = String(value.contentText || value.text || value.footerText || '').trim()
    } else if (type === 'list') {
      text = String(value.description || value.title || value.buttonText || '').trim()
    } else if (type === 'template') {
      const hydrated = value.hydratedTemplate || value.hydratedFourRowTemplate || {}
      text = String(hydrated.hydratedContentText || hydrated.hydratedTitleText || value.contentText || '').trim()
    } else if (type === 'invite') {
      text = String(value.caption || value.groupName || 'Group invite').trim()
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
      viewOnce: viewOnce && VIEW_ONCE_TYPES.has(type),
    }
  }
  return { type: 'unsupported', text: '', mimeType: '', fileName: '', size: 0, duration: 0, ptt: false, media: false, viewOnce: false }
}
export function timestamp(value) {
  const n = Number(value?.toString?.() || value || 0)
  if (!Number.isFinite(n) || n <= 0) return Date.now()
  return n < 10_000_000_000 ? n * 1000 : n
}
export function safeName(value) {
  const base = basename(String(value || 'attachment')).replace(/[\u0000-\u001f<>:"\\/\\\\|?*]/g, '_').slice(0, 100)
  return base || 'attachment'
}
export function mediaExtension(mimeType, fileName) {
  const known = EXTENSIONS.get(String(mimeType || '').split(';')[0].trim().toLowerCase())
  if (known) return known
  const extension = extname(safeName(fileName)).toLowerCase()
  return /^\.[a-z0-9]{1,8}$/.test(extension) ? extension : '.bin'
}
export function mediaUrl(account, id, jid) {
  return '/aharane/api/chats/' + account + '/media/' + encodeURIComponent(id) + '?jid=' + encodeURIComponent(jid)
}
