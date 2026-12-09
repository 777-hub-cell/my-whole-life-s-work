const DIGITS = /\D/g
// Legacy groups are <creator>-<timestamp>@g.us; current WhatsApp groups use a
// single numeric id (for example 120363...@g.us).
export const GROUP_JID = /^\d{5,25}(?:-\d{5,25})?@g\.us$/

export function normalizePhone(value) {
  const number = String(value ?? '').replace(DIGITS, '')
  return /^\d{7,15}$/.test(number) ? number : ''
}

export function parseAllowedSenders(value) {
  // Retained only as a compatibility utility for old data readers. Public
  // access no longer uses or persists a sender allow-list.
  const result = new Set()
  for (const entry of String(value ?? '').split(',')) {
    const number = normalizePhone(entry)
    if (number) result.add(number)
  }
  return result
}

function parseJid(value) {
  const jid = String(value ?? '').trim()
  const at = jid.lastIndexOf('@')
  if (at <= 0 || at === jid.length - 1) return null
  // Baileys may include a device suffix on a WhatsApp user JID. Strip only
  // that transport suffix; do not transform the identity or domain.
  const user = jid.slice(0, at).split(':', 1)[0]
  return { user, server: jid.slice(at + 1).toLowerCase() }
}

export function senderNumberFromJid(jid) {
  const parsed = parseJid(jid)
  return parsed?.server === 's.whatsapp.net' ? normalizePhone(parsed.user) : ''
}

function isNumericLid(value) {
  const parsed = parseJid(value)
  return parsed?.server === 'lid' && /^\d{5,25}$/.test(parsed.user)
}

function isPublicSenderIdentity(value) {
  return Boolean(senderNumberFromJid(value) || isNumericLid(value))
}

export function isPrivateVisibleChatJid(value) {
  const parsed = parseJid(value)
  if (!parsed) return false
  if (parsed.server === 's.whatsapp.net') return /^\d{7,15}$/.test(parsed.user)
  if (parsed.server === 'lid') return /^\d{5,25}$/.test(parsed.user)
  return parsed.server === 'g.us' && GROUP_JID.test(String(value ?? '').trim())
}

/**
 * Public access is intentionally open to ordinary WhatsApp senders. The
 * primary and Baileys-paired alternate JIDs are both trusted message metadata;
 * LIDs are accepted as opaque identities and are never converted to guessed
 * phone numbers. Groups are eligible only when the caller explicitly enables
 * them for the workflow being evaluated.
 */
export function isAllowedInbound({
  remoteJid,
  remoteJidAlt,
  participantJid,
  participantAltJid,
  allowGroups = false,
  fromMe = false,
} = {}) {
  if (fromMe === true) return false
  const jid = String(remoteJid ?? '').trim()
  if (!jid || jid === 'status@broadcast' || jid.endsWith('@broadcast') ||
      jid.endsWith('@newsletter')) return false

  if (jid.endsWith('@g.us')) {
    if (!allowGroups || !GROUP_JID.test(jid)) return false
    const participant = String(participantJid ?? '').trim()
    const alternate = String(participantAltJid ?? '').trim()
    return isPublicSenderIdentity(participant) || isPublicSenderIdentity(alternate)
  }

  if (isPublicSenderIdentity(jid)) return true
  return isPublicSenderIdentity(remoteJidAlt)
}

export function commandResponse(rawText) {
  const text = String(rawText ?? '').trim()
  if (!text.startsWith('!')) return null
  const [command] = text.slice(1).trim().toLowerCase().split(/\s+/, 1)
  if (command === 'ping') return 'Aharane is online.'
  if (command === 'help') return 'Aharane commands:\n!ping — check whether I am online\n!help — show this message'
  return null
}

export function isSafeMessageUpsert(event) {
  if (!event || event.type !== 'notify' || !Array.isArray(event.messages)) return false
  if (!event.requestId) return true
  return event.messages.length > 0 && event.messages.every(message => message?.key?.isViewOnce === true)
}
