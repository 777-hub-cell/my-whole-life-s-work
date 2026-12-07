import { contextInfo } from '../whatsapp/messages.js'

const userPart = jid => String(jid || '').split('@')[0].split(':')[0]
const identities = value => new Set([].concat(value).map(userPart).filter(Boolean))
const intersects = (a, b) => { for (const value of a) if (b.has(value)) return true; return false }

function participantIdentities(participant) {
  return identities([participant?.id, participant?.lid, participant?.phoneNumber, participant?.jid])
}

/**
 * Group helpers for one inbound message. Everything here is derived from verified message
 * metadata and WhatsApp's own group metadata; nothing trusts text typed by the sender except
 * the target they name, which must resolve to a current member of this group.
 */
export function createGroupContext({ sock, message, remoteJid, senderIds = [], send, onReplied = () => {}, store, resolveName = null } = {}) {
  const isGroup = String(remoteJid || '').endsWith('@g.us')
  const groupKey = isGroup ? remoteJid : ''
  const sender = identities(senderIds)

  // Fetched fresh for every message and reused only within it, so a member who was just demoted
  // (or a bot that lost admin) is never treated as an admin from stale data.
  let metadataPromise = null
  const metadata = () => (metadataPromise ||= sock.groupMetadata(groupKey))
  const forget = () => { metadataPromise = null }

  const isAdmin = participant => participant?.admin === 'admin' || participant?.admin === 'superadmin'
  const findByIdentities = (meta, ids) => (meta.participants || []).find(p => intersects(participantIdentities(p), ids))
  const botIds = () => identities([sock.user?.id, sock.user?.lid])

  async function senderIsGroupAdmin() {
    if (!isGroup) return false
    return isAdmin(findByIdentities(await metadata(), sender))
  }

  async function botIsGroupAdmin() {
    if (!isGroup) return false
    return isAdmin(findByIdentities(await metadata(), botIds()))
  }

  async function requireBotAdmin() {
    const bot = findByIdentities(await metadata(), botIds())
    if (!isAdmin(bot)) throw new Error('I need to be a group admin to do that.')
  }

  async function resolveTarget(argument = '') {
    const info = contextInfo(message?.message) || {}
    const mentioned = Array.isArray(info.mentionedJid) ? info.mentionedJid : []
    let wanted = mentioned.length ? identities(mentioned[0]) : null
    if (!wanted && info.participant) wanted = identities(info.participant)
    if (!wanted) {
      const digits = String(argument || '').replace(/\D/g, '')
      if (digits.length >= 7 && digits.length <= 15) wanted = identities(digits)
    }
    if (!wanted?.size) throw new Error('Mention a member, reply to their message, or give their number.')
    const member = findByIdentities(await metadata(), wanted)
    if (!member) throw new Error('That person is not in this group.')
    const phone = userPart(member.phoneNumber || (String(member.id).endsWith('@s.whatsapp.net') ? member.id : ''))
    // The @text must carry the same id as the tagged jid (a LID in LID groups), or WhatsApp cannot turn
    // it into the person's name. displayName is for plain text: a name when known, else the number.
    const ids = [...participantIdentities(member)]
    let displayName = String(member.name || member.notify || '').trim()
    if (!displayName && typeof resolveName === 'function') {
      try {
        const found = await resolveName(ids)
        displayName = ids.map(id => found.get(id)).find(Boolean) || ''
      } catch { /* fall through to the number */ }
    }
    return {
      jid: member.id, participant: member, key: phone || userPart(member.id),
      mentionText: '@' + userPart(member.id),
      displayName: displayName || phone || userPart(member.id),
    }
  }

  async function replyWithMentions(text, mentions = []) {
    const sent = await send({ text: String(text), mentions }, { quoted: message })
    onReplied()
    return sent
  }

  async function groupParticipantAction(argument, action) {
    if (!isGroup) throw new Error('This one is for groups.')
    await requireBotAdmin()
    const target = await resolveTarget(argument)
    if (intersects(participantIdentities(target.participant), botIds())) throw new Error('I will not do that to myself.')
    if (target.participant.admin === 'superadmin' && action !== 'promote') throw new Error('I cannot do that to the group creator.')
    await sock.groupParticipantsUpdate(groupKey, [target.jid], action)
    forget()
    return target
  }

  return {
    isGroup,
    groupKey,
    senderIsGroupAdmin,
    replyWithMentions,
    groupParticipantAction,

    botIsGroupAdmin,
    async deleteIncomingMessage() {
      if (!isGroup) throw new Error('This one is for groups.')
      await requireBotAdmin()
      const key = message?.key || {}
      if (!key.id) throw new Error('The message to remove is unavailable.')
      await sock.sendMessage(groupKey, { delete: {
        remoteJid: groupKey,
        fromMe: key.fromMe === true,
        id: String(key.id),
        ...(key.participant ? { participant: key.participant } : {}),
      } })
      return true
    },
    async groupSetAnnouncement(closed) {
      await requireBotAdmin()
      await sock.groupSettingUpdate(groupKey, closed ? 'announcement' : 'not_announcement')
    },
    async groupInviteLink() {
      await requireBotAdmin()
      const code = await sock.groupInviteCode(groupKey)
      if (!code) throw new Error('WhatsApp did not give me an invite link.')
      return 'https://chat.whatsapp.com/' + code
    },
    async groupHiddenTag(text) {
      const meta = await metadata()
      const mentions = (meta.participants || []).map(p => p.id).filter(Boolean)
      const sent = await send({ text: String(text || '').trim() || '📢', mentions })
      onReplied()
      return sent
    },
    async deleteRepliedMessage() {
      const info = contextInfo(message?.message) || {}
      if (!info.stanzaId) return { deleted: 0, error: 'Reply to the message you want deleted.' }
      await requireBotAdmin()
      // Deletes are protocol messages, not chat content, so they bypass the tracked sender.
      await sock.sendMessage(groupKey, { delete: { remoteJid: groupKey, fromMe: false, id: info.stanzaId, participant: info.participant } })
      // Then remove the command message itself so nothing is left behind. This is best effort:
      // the replied message is already gone, so a failure here must not look like a failure.
      if (message?.key?.id) {
        await sock.sendMessage(groupKey, {
          delete: { remoteJid: groupKey, fromMe: false, id: message.key.id, participant: message.key.participant },
        }).catch(() => {})
      }
      return { deleted: 1 }
    },
    groupPolicyGet: () => store.getSettings(groupKey),
    groupPolicySet: patch => store.patchSettings(groupKey, patch),
    async groupWarn(argument, reason) {
      const target = await resolveTarget(argument)
      return { target, state: await store.addWarning(groupKey, target.key, reason) }
    },
    async groupWarnClear(argument) {
      const target = await resolveTarget(argument)
      await store.clearWarnings(groupKey, target.key)
      return { target }
    },
    async groupWarningState(argument) {
      const target = await resolveTarget(argument)
      return { target, state: { count: store.warningCount(groupKey, target.key) } }
    },
  }
}
