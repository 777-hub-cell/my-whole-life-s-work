import { WAMessageStubType } from '@itsliaaa/baileys'

/**
 * Human-readable text for group membership service events.
 *
 * For a LEAVE event the sender (pushName) is the person who left. For REMOVE, ADD,
 * PROMOTE and DEMOTE the sender is the actor who made the change, and the person
 * affected is in messageStubParameters. Using the sender's name for those would
 * misattribute the event, so only the affected participant's own name is shown and
 * a neutral label is used when it is only available as a number or JID.
 */
const ACTIONS = new Map([
  [WAMessageStubType.GROUP_PARTICIPANT_LEAVE, { text: 'left the group', senderIsSubject: true }],
  [WAMessageStubType.GROUP_PARTICIPANT_REMOVE, { text: 'was removed from the group', senderIsSubject: false }],
  [WAMessageStubType.GROUP_PARTICIPANT_ADD, { text: 'was added to the group', senderIsSubject: false }],
  [WAMessageStubType.GROUP_PARTICIPANT_PROMOTE, { text: 'was made a group admin', senderIsSubject: false }],
  [WAMessageStubType.GROUP_PARTICIPANT_DEMOTE, { text: 'is no longer a group admin', senderIsSubject: false }],
].filter(([stubType]) => stubType != null))

export function groupSystemNotificationText(message) {
  if (!String(message?.key?.remoteJid || '').endsWith('@g.us')) return ''
  const action = ACTIONS.get(message?.messageStubType)
  if (!action) return ''
  const parameter = String(message?.messageStubParameters?.[0] || '').trim()
  const parameterName = parameter && !parameter.includes('@') && !/^\+?\d{7,}$/.test(parameter) ? parameter : ''
  const senderName = String(message?.pushName || '').trim()
  const name = action.senderIsSubject
    ? (senderName || parameterName)
    : parameterName
  return (name || 'A participant').slice(0, 80) + ' ' + action.text + '.'
}
