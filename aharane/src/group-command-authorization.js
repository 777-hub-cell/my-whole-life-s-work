import { AUTHORIZATION_POLICY_VERSION } from './authorization.js'
import { GROUP_JID, isAllowedInbound } from './policy.js'

const normalized = value => String(value || '').replace(/:\d+(?=@)/, '')
const identity = value => /^(?:\d{7,15}@s\.whatsapp\.net|\d{5,25}@lid)$/.test(normalized(value)) ? normalized(value) : ''
const identities = row => [row?.id, row?.lid, row?.phoneNumber].map(identity).filter(Boolean)
const matches = (row, ids) => identities(row).some(id => ids.has(id))
const denied = reason => ({allow:false,reason,policyVersion:AUTHORIZATION_POLICY_VERSION})

/** Server dispatch fetches live metadata per operation; no caller isAdmin/role flags are accepted. */
export async function authorizeGroupCommand(auth = {}, command = {}, socket) {
  if (auth.source !== 'direct' || auth.sessionId !== 'public') return denied('wrong-group-source')
  const key = auth.message?.key
  const jid = auth.remoteJid || key?.remoteJid
  if (!key?.id || !auth.message?.message || key.fromMe === true || jid !== key.remoteJid ||
      !GROUP_JID.test(String(jid))) return denied('invalid-group-message')
  const rawParticipant = identity(key.participant)
  const participant = identity(auth.participantJid)
  if (!rawParticipant || rawParticipant !== participant || !isAllowedInbound({
    remoteJid:jid,participantJid:participant,fromMe:false,allowGroups:true,
  })) return denied('unverified-group-participant')
  if (command.allowGroups !== true || typeof socket?.groupMetadata !== 'function') return denied('group-capability-unavailable')
  let metadata
  try { metadata = await socket.groupMetadata(jid) } catch { return denied('group-metadata-unavailable') }
  if (!metadata || metadata.id !== jid || !Array.isArray(metadata.participants)) return denied('invalid-group-metadata')
  const senderIds = new Set([participant, identity(auth.participantAltJid)].filter(Boolean))
  const ownIds = new Set([identity(auth.ownJid), identity(auth.ownLid)].filter(Boolean))
  const sender = metadata.participants.find(row => matches(row, senderIds))
  const bot = metadata.participants.find(row => matches(row, ownIds))
  if (!sender || !bot) return denied('group-membership-unverified')
  const admin = row => row.admin === 'admin' || row.admin === 'superadmin'
  if (command.adminOnly === true && !admin(sender)) return denied('group-admin-required')
  if (command.botAdminRequired === true && !admin(bot)) return denied('bot-admin-required')
  if (command.capability && typeof socket[command.capability] !== 'function') return denied('group-capability-unavailable')
  return {allow:true,reason:'ok',policyVersion:AUTHORIZATION_POLICY_VERSION,metadata,senderAdmin:admin(sender),botAdmin:admin(bot)}
}
