import { WHATSAPP_LIBRARY, WHATSAPP_TRANSPORT_CONTRACT_VERSION, inspectWhatsAppCapabilities } from '../../lib/whatsapp/whatsapp-contract.js'
import { isChatVisible } from '../studio-settings.js'
import { downloadMediaMessage } from '@itsliaaa/baileys'

export function registerChatDetailRoutes(app, ctx) {
  const { authorizedChat, chatAccount, chatStore, publishStudioEvent, requireAdmin, whatsappDiscovery } = ctx

  // Account-scoped, real WhatsApp profile pictures. A missing/private picture is
  // never substituted with a fabricated image. Short-lived caching prevents
  // repeated profile lookups while scrolling a long conversation list.
  const whatsappAvatarCache = new Map()
  app.get('/api/whatsapp/:accountId/capabilities', requireAdmin, (req, res) => {
    try {
      const accountId = chatAccount(req.params.accountId)
      const session = ctx.accountRuntime.get(accountId)
      res.json({
        ok: true,
        accountId,
        contractVersion: WHATSAPP_TRANSPORT_CONTRACT_VERSION,
        library: WHATSAPP_LIBRARY,
        connected: session.state === 'connected',
        capabilities: inspectWhatsAppCapabilities(session.socket, {
          mediaDownloadAvailable: typeof downloadMediaMessage === 'function',
        }),
      })
    } catch (error) {
      res.status(400).json({ ok: false, error: String(error?.message || error) })
    }
  })
  app.get('/api/whatsapp/:accountId/channels', requireAdmin, async (req, res) => {
    try {
      const accountId = chatAccount(req.params.accountId)
      const session = ctx.accountRuntime.get(accountId)
      if (session.state !== 'connected') return res.status(503).json({ ok: false, error: 'Connect this WhatsApp session before loading Channels.' })
      const result = await whatsappDiscovery.listChannels(accountId, session.socket)
      res.json({ ok: true, accountId, ...result })
    } catch (error) {
      res.status(400).json({ ok: false, error: String(error?.message || error) })
    }
  })
  app.get('/api/whatsapp/:accountId/channels/:jid/updates', requireAdmin, async (req, res) => {
    try {
      const accountId = chatAccount(req.params.accountId)
      const session = ctx.accountRuntime.get(accountId)
      if (session.state !== 'connected') return res.status(503).json({ ok: false, error: 'Connect this WhatsApp session before reading Channel updates.' })
      const result = await whatsappDiscovery.channelUpdates(accountId, session.socket, decodeURIComponent(String(req.params.jid || '')), req.query.limit)
      res.json({ ok: true, accountId, ...result })
    } catch (error) {
      res.status(400).json({ ok: false, error: String(error?.message || error) })
    }
  })

  app.get('/api/chats/:accountId/:jid/avatar', requireAdmin, async (req, res) => {
    try {
      const accountId = chatAccount(req.params.accountId)
      const jid = decodeURIComponent(String(req.params.jid || ''))
      if (!authorizedChat(accountId, jid) ||
          !isChatVisible(ctx.studioSettings[accountId], jid) ||
          !await chatStore.hasConversation(accountId, jid)) {
        return res.status(404).json({ ok: false, error: 'Conversation not found.' })
      }
      const session = ctx.accountRuntime.get(accountId), socket = session.socket
      if (!socket || session.state !== 'connected') {
        return res.status(503).json({ ok: false, error: 'Connect this WhatsApp account to load its profile pictures.' })
      }
      if (typeof socket.profilePictureUrl !== 'function') {
        return res.status(501).json({ ok: false, error: 'Profile-picture lookup is unavailable in this WhatsApp session.' })
      }
      const ownJid = String(socket.user?.id || session.auth?.state?.creds?.me?.id || '')
      const key = accountId + ':' + ownJid + ':' + jid
      const now = Date.now()
      const cached = whatsappAvatarCache.get(key)
      if (cached && cached.expiresAt > now && req.query.refresh !== '1') {
        res.set('Cache-Control', 'private, max-age=300')
        return res.json({ ok: true, jid, sourceSession: ownJid, pictureUrl: cached.url, available: Boolean(cached.url) })
      }
      let pictureUrl = ''
      try {
        pictureUrl = String(await socket.profilePictureUrl(jid, 'preview') || '')
      } catch {
        // Privacy, no picture, or inaccessible picture are legitimate states.
      }
      whatsappAvatarCache.set(key, { url: pictureUrl, expiresAt: now + (pictureUrl ? 600_000 : 60_000) })
      if (whatsappAvatarCache.size > 600) {
        for (const [key, item] of whatsappAvatarCache) {
          if (item.expiresAt <= now || whatsappAvatarCache.size > 500) whatsappAvatarCache.delete(key)
        }
      }
      res.set('Cache-Control', 'private, max-age=300')
      res.json({ ok: true, jid, sourceSession: ownJid, pictureUrl, available: Boolean(pictureUrl) })
    } catch (error) {
      res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not read WhatsApp profile picture.') })
    }
  })

  app.get('/api/chats/:accountId/:jid/info', requireAdmin, async (req, res) => {
    try {
      const accountId = chatAccount(req.params.accountId), jid = decodeURIComponent(String(req.params.jid || ''))
      if (!authorizedChat(accountId, jid) || !isChatVisible(ctx.studioSettings[accountId], jid) || !await chatStore.hasConversation(accountId, jid)) return res.status(404).json({ ok: false, error: 'Conversation not found.' })
      const session = ctx.accountRuntime.get(accountId), socket = session.socket
      if (!socket || session.state !== 'connected') return res.status(503).json({ ok: false, error: 'Connect this WhatsApp account to load contact or group details.' })
      const group = jid.endsWith('@g.us')
      let metadata = null, pictureUrl = ''
      if (group) metadata = await socket.groupMetadata(jid).catch(() => null)
      try { pictureUrl = await socket.profilePictureUrl(jid, 'preview') || '' } catch {}
      const recent = await chatStore.getMessages(accountId, jid, { limit: 500 })
      const latest = recent[recent.length - 1] || {}
      const participantIds = Array.isArray(metadata?.participants)
        ? metadata.participants.slice(0, 300).flatMap(item => [item.id, item.phoneNumber, item.lid].filter(Boolean)) : []
      const resolved = await chatStore.resolveNames(accountId, [jid, metadata?.owner, ...participantIds].filter(Boolean))
      const nameOf = value => resolved[String(value)] || { name: '', label: String(value || '').replace(/@.*$/, '') }
      res.json({ ok: true, info: {
        jid, group, name: group ? String(metadata?.subject || '') : String(nameOf(jid).label || latest.pushName || jid.replace(/@.*$/, '')),
        pictureUrl, description: String(metadata?.desc || ''),
        createdAt: metadata?.creation ? Number(metadata.creation) * 1000 : 0,
        owner: String(metadata?.owner || ''), ownerName: nameOf(metadata?.owner).label, participantCount: Number(metadata?.participants?.length || 0),
        participants: Array.isArray(metadata?.participants) ? metadata.participants.slice(0, 300).map(item => ({
          id: String(item.id || ''),
          name: [item.id, item.phoneNumber, item.lid].map(v => nameOf(v).name).find(Boolean) || nameOf(item.phoneNumber || item.id).label,
          admin: Boolean(item.admin || item.isAdmin || item.isSuperAdmin),
          superAdmin: Boolean(item.isSuperAdmin),
        })) : [],
      } })
    } catch (error) {
      res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not load chat information.') })
    }
  })
  app.get('/api/chats/:accountId/:jid/gallery', requireAdmin, async (req, res) => {
    try {
      const accountId = chatAccount(req.params.accountId), jid = decodeURIComponent(String(req.params.jid || ''))
      if (!authorizedChat(accountId, jid) || !isChatVisible(ctx.studioSettings[accountId], jid) || !await chatStore.hasConversation(accountId, jid)) return res.status(404).json({ ok: false, error: 'Conversation not found.' })
      const items = await chatStore.getMediaGallery(accountId, jid, { limit: req.query.limit || 300 })
      res.json({ ok: true, items })
    } catch (error) {
      res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not load shared media.') })
    }
  })
  app.get('/api/chats/:accountId/:jid/export', requireAdmin, async (req, res) => {
    try {
      const accountId = chatAccount(req.params.accountId), jid = decodeURIComponent(String(req.params.jid || ''))
      if (!authorizedChat(accountId, jid) || !isChatVisible(ctx.studioSettings[accountId], jid) || !await chatStore.hasConversation(accountId, jid)) return res.status(404).json({ ok: false, error: 'Conversation not found.' })
      const messages = await chatStore.exportConversation(accountId, jid, { limit: req.query.limit || 5000 })
      const missingMedia = messages.filter(message => message.mediaAvailable && !message.mediaUrl).map(message => ({ id: message.id, type: message.type, fileName: message.fileName }))
      res.json({ ok: true, accountId, jid, exportedAt: new Date().toISOString(), messages, missingMedia })
    } catch (error) {
      res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not export this chat.') })
    }
  })
  app.get('/api/chats/:accountId/keep', requireAdmin, async (req, res) => {
    try { res.json({ ok: true, jids: await chatStore.listKeepForever(chatAccount(req.params.accountId)) }) }
    catch (error) { res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not read the keep-forever list.') }) }
  })
  // Server-side only: this never changes anything in WhatsApp.
  app.post('/api/chats/:accountId/:jid/keep', requireAdmin, async (req, res) => {
    try {
      const accountId = chatAccount(req.params.accountId), jid = decodeURIComponent(String(req.params.jid || ''))
      if (!authorizedChat(accountId, jid) || !isChatVisible(ctx.studioSettings[accountId], jid) || !await chatStore.hasConversation(accountId, jid)) return res.status(404).json({ ok: false, error: 'Conversation not found.' })
      res.json({ ok: true, jids: await chatStore.setKeepForever(accountId, jid, req.body?.keep === true) })
    } catch (error) { res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not update the keep-forever list.') }) }
  })
  app.post('/api/chats/:accountId/:jid/star', requireAdmin, async (req, res) => {
    try {
      const accountId = chatAccount(req.params.accountId), jid = decodeURIComponent(String(req.params.jid || ''))
      const messageId = String(req.body?.messageId || ''), starred = req.body?.starred === true
      if (!authorizedChat(accountId, jid) || !isChatVisible(ctx.studioSettings[accountId], jid) || !await chatStore.hasConversation(accountId, jid)) return res.status(404).json({ ok: false, error: 'Conversation not found.' })
      const original = await chatStore.getMessage(accountId, jid, messageId)
      if (!original) return res.status(404).json({ ok: false, error: 'Message not found.' })
      const session = ctx.accountRuntime.get(accountId), socket = session.socket
      if (!socket || session.state !== 'connected' || typeof socket.chatModify !== 'function') return res.status(503).json({ ok: false, error: 'Connect this WhatsApp account before starring messages.' })
      await socket.chatModify({ star: { messages: [{ id: original.id, fromMe: original.fromMe === true }], star: starred } }, jid)
      const result = await chatStore.setStarred(accountId, jid, original.id, starred)
      publishStudioEvent('whatsapp.message.starred', { accountId, jid, messageId: original.id, starred })
      res.json({ ok: true, ...result })
    } catch (error) {
      res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not update starred message.') })
    }
  })
}
