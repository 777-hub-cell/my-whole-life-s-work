import { WAMessageStubType } from '@itsliaaa/baileys'

/**
 * Human-readable text for group membership service events.
 *
 * For a LEAVE event the sender (pushName) is the person who left. For REMOVE, ADD,
 * PROMOTE and DEMOTE the sender is the actor who made the change, and the people
 * affected are in messageStubParameters. Using the sender's name for those would
 * misattribute the event, so only the affected participants are named.
 *
 * A parameter may be a display name, a plain JID, or (with LID addressing) a JSON string
 * such as {"id":"123@lid","phoneNumber":"2348012345678@s.whatsapp.net"}. A phone number is
 * shown as +number. A bare LID carries no usable identity, so it is counted, not shown.
 */
const ACTIONS = new Map([
  [WAMessageStubType.GROUP_PARTICIPANT_LEAVE, { one: 'left the group', many: 'left the group', senderIsSubject: true }],
  [WAMessageStubType.GROUP_PARTICIPANT_REMOVE, { one: 'was removed from the group', many: 'were removed from the group' }],
  [WAMessageStubType.GROUP_PARTICIPANT_ADD, { one: 'was added to the group', many: 'were added to the group' }],
  [WAMessageStubType.GROUP_PARTICIPANT_PROMOTE, { one: 'was made a group admin', many: 'were made group admins' }],
  [WAMessageStubType.GROUP_PARTICIPANT_DEMOTE, { one: 'is no longer a group admin', many: 'are no longer group admins' }],
].filter(([stubType]) => stubType != null))

const MAX_SHOWN = 3

function participantLabel(raw) {
  let value = String(raw || '').trim()
  if (!value) return ''
  if (value.startsWith('{')) {
    try {
      const parsed = JSON.parse(value)
      value = String(parsed?.phoneNumber || parsed?.id || '').trim()
    } catch {
      return ''
    }
  }
  const jid = value.match(/^(\d{7,15})(?::\d+)?@s\.whatsapp\.net$/)
  if (jid) return '+' + jid[1]
  if (/^\+?\d{7,15}$/.test(value)) return value.startsWith('+') ? value : '+' + value
  if (!value || value.includes('@') || /^\+?\d+$/.test(value)) return ''
  return value.slice(0, 80)
}

export function groupSystemNotificationText(message) {
  if (!String(message?.key?.remoteJid || '').endsWith('@g.us')) return ''
  const action = ACTIONS.get(message?.messageStubType)
  if (!action) return ''
  const parameters = [...new Set((Array.isArray(message?.messageStubParameters) ? message.messageStubParameters : []).slice(0, 50).map(String))]
  const labels = [...new Set(parameters.map(participantLabel).filter(Boolean))]
  const senderName = String(message?.pushName || '').trim()
  if (action.senderIsSubject) return (senderName || labels[0] || 'A participant').slice(0, 80) + ' ' + action.one + '.'
  const total = Math.max(parameters.length, labels.length, 1)
  const shown = labels.slice(0, MAX_SHOWN)
  const others = total - shown.length
  let subject
  if (!shown.length) subject = total === 1 ? 'A participant' : total + ' participants'
  else subject = shown.join(', ') + (others > 0 ? ' and ' + others + ' other' + (others === 1 ? '' : 's') : '')
  return subject + ' ' + (total === 1 ? action.one : action.many) + '.'
}
