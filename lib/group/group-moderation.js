import { contextInfo } from '../whatsapp/messages.js'
import { normalizeJid } from '../whatsapp/jid.js'

const URL_RE = /(?:https?:\/\/|www\.|\b[a-z0-9][a-z0-9-]{1,62}\.(?:com|net|org|io|co|me|app|dev|gg|tv|ly|ng|xyz|info|site|link|online)\b)/i
const GROUP_MENTION_RE = /(^|\s)@(?:all|everyone|group)(?=\s|$|[.!?,:;])/i
const spamWindows = new Map()
const SPAM_WINDOW_MS = 20_000
const MAX_TRACKED_SENDERS = 4096
let spamChecks = 0

function senderKey(value) {
  return String(value || '').split('@')[0].split(':')[0].trim()
}

function pruneSpamWindows(now) {
  for (const [identity, rows] of spamWindows) {
    const lastSeen = rows.at(-1)?.at
    if (!Number.isFinite(lastSeen) || lastSeen > now || now - lastSeen > SPAM_WINDOW_MS) {
      spamWindows.delete(identity)
    }
  }
  while (spamWindows.size >= MAX_TRACKED_SENDERS) {
    spamWindows.delete(spamWindows.keys().next().value)
  }
}

function mentionedJids(message) {
  const info = contextInfo(message?.message)
  return Array.isArray(info?.mentionedJid) ? info.mentionedJid : []
}

function hasGroupMention(message, text) {
  const info = contextInfo(message?.message)
  return Boolean(
    (Array.isArray(info?.groupMentions) && info.groupMentions.length) ||
    (Array.isArray(info?.groupMention) && info.groupMention.length) ||
    GROUP_MENTION_RE.test(String(text || ''))
  )
}

function spamViolation(group, sender, text, now) {
  const body = String(text || '').replace(/\s+/g, ' ').trim().toLowerCase()
  if (!body) return ''
  const identity = String(group || '') + '|' + senderKey(sender)
  if (!senderKey(sender)) return ''

  if (++spamChecks % 128 === 0 || spamWindows.size >= MAX_TRACKED_SENDERS) {
    pruneSpamWindows(now)
  }

  const prior = spamWindows.get(identity) || []
  const rows = [...prior, { at: now, text: body }]
    .filter(row => now >= Number(row.at) && now - Number(row.at) <= SPAM_WINDOW_MS)
    .slice(-12)
  spamWindows.delete(identity)
  spamWindows.set(identity, rows)

  if (rows.filter(row => now - row.at <= 10_000).length >= 8) return 'rapid-message-spam'
  if (rows.filter(row => row.text === body && now - row.at <= SPAM_WINDOW_MS).length >= 3) {
    return 'repeated-message-spam'
  }
  return ''
}

/** Fast-path check: ordinary group messages do not trigger a metadata lookup. */
export function groupMessageNeedsModeration(policy = {}, message = {}, text = '') {
  if (policy.antiSpam && String(text || '').trim()) return true
  if (policy.antiLink && URL_RE.test(String(text || ''))) return true
  if (policy.antiTag && mentionedJids(message).length) return true
  if (policy.antiGroupMention && hasGroupMention(message, text)) return true
  return false
}

/**
 * Applies the configured group policy only to non-admin participants.
 * Deletion is fail-closed: the caller must prove both sender and bot admin status.
 */
export async function enforceGroupMessage({
  message,
  text = '',
  policy = {},
  senderIdentity = '',
  senderIsAdmin = false,
  botIsAdmin = false,
  deleteMessage,
  record = async () => {},
  now = Date.now(),
} = {}) {
  const group = normalizeJid(message?.key?.remoteJid)
  if (!group.endsWith('@g.us') || message?.key?.fromMe === true || !senderKey(senderIdentity)) {
    return { handled: false }
  }
  if (senderIsAdmin) return { handled: false }

  let reason = ''
  if (policy.antiSpam) reason = spamViolation(group, senderIdentity, text, now)
  if (!reason && policy.antiGroupMention && hasGroupMention(message, text)) reason = 'group-mention'
  if (!reason && policy.antiTag && mentionedJids(message).length) reason = 'tag'
  if (!reason && policy.antiLink && URL_RE.test(String(text || ''))) reason = 'link'
  if (!reason) return { handled: false }

  if (!botIsAdmin || typeof deleteMessage !== 'function') {
    return { handled: false, reason, requiresBotAdmin: true }
  }

  await deleteMessage(message)
  // Keep operational logs free of group JIDs and participant phone numbers.
  await Promise.resolve(record('group.moderation.delete', { reason })).catch(() => {})
  return { handled: true, reason, deleted: true }
}

export const _test = {
  URL_RE,
  GROUP_MENTION_RE,
  spamWindowSize: () => spamWindows.size,
}
