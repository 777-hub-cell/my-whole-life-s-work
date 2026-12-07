import { contextInfo, commandText } from '../whatsapp/messages.js'

const userPart = jid => String(jid || '').split('@')[0].split(':')[0]
const escapeRegExp = value => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function parseNames(value, fallback = 'tilly') {
  const names = String(value ?? '').split(/[\s,;]+/).map(item => item.trim().toLowerCase()).filter(Boolean)
  const unique = [...new Set(names)]
  return unique.length ? unique : [fallback]
}

// Whole-word, case-insensitive. "Tilly," and "hey tilly!" match; "Tillyard" does not.
export function createNameMatcher(names) {
  const list = parseNames(names.join(' '))
  const pattern = new RegExp(
    '(?<![\\p{L}\\p{N}_])(?:' + list.map(escapeRegExp).join('|') + ')(?![\\p{L}\\p{N}_])',
    'iu',
  )
  return text => pattern.test(String(text || ''))
}

/**
 * Decides whether an inbound message is addressed to the bot. Only verified message metadata is
 * used for replies and mentions (WhatsApp's own contextInfo), never text typed by the sender.
 * Order matters: a reply to the bot is the strongest signal, then a real @mention, then the name.
 */
export function detectTrigger({ message, text, botIds = [], matchesName, directChatAlways = false, isGroup = false }) {
  const info = contextInfo(message?.message) || {}
  const bot = new Set(botIds.map(userPart).filter(Boolean))
  const quotedText = info.quotedMessage ? commandText(info.quotedMessage) : ''

  if (info.stanzaId && info.quotedMessage && bot.has(userPart(info.participant))) {
    return { reason: 'reply', quotedText, quotedFromBot: true }
  }
  const mentions = Array.isArray(info.mentionedJid) ? info.mentionedJid : []
  if (mentions.some(jid => bot.has(userPart(jid)))) {
    return { reason: 'mention', quotedText, quotedFromBot: false }
  }
  if (matchesName?.(text)) return { reason: 'name', quotedText, quotedFromBot: false }
  if (directChatAlways && !isGroup) return { reason: 'direct', quotedText, quotedFromBot: false }
  return null
}

// "@2348012345678" (or a LID) means nothing to the model. Show the person's display name when we
// know it; an unknown person becomes "Member ·123" (last digits only), never a full phone number. `names` maps the id digits to a display name.
const cleanName = name => String(name || '').replace(/[\r\n"]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40)
export function replaceMentionNames(text, names) {
  const known = names && typeof names === 'object' ? names : {}
  return String(text || '').replace(/@(\d{5,})(?![0-9])/g, (match, id) => {
    const name = cleanName(known[id])
    return '@' + (name || 'Member ·' + id.slice(-3))
  })
}
export { cleanName }

// "@15551234567" is meaningless to the model and costs tokens; turn the bot's own tag into its name.
export function replaceBotMentions(text, botIds, displayName) {
  let result = String(text || '')
  for (const id of new Set(botIds.map(userPart).filter(Boolean))) {
    result = result.replace(new RegExp('@' + escapeRegExp(id) + '(?![0-9])', 'g'), displayName)
  }
  return result
}
