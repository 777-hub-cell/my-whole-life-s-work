import { isChatVisible, normalizeChatVisibility, normalizeStudioSettings, saveStudioSettings } from '../studio-settings.js'

export function registerChatRoutes(app, ctx) {
  const { SETTINGS_FILE, authorizedChat, chatAccount, chatStore, publishStudioEvent, requireAdmin } = ctx

  app.get('/api/chats/:accountId/visibility', requireAdmin, async (req, res) => {
    try {
      const accountId = chatAccount(req.params.accountId)
      const chats = await chatStore.listChats(accountId, { limit: 500 })
      res.json({
        ok: true,
        visibility: ctx.studioSettings[accountId].chatVisibility,
        chats: chats.filter(chat => authorizedChat(accountId, chat.jid)).map(chat => ({
          ...chat, kind: String(chat.jid).endsWith('@g.us') ? 'groups' : 'individuals',
          visible: isChatVisible(ctx.studioSettings[accountId], chat.jid),
        })),
      })
    } catch (error) {
      res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not read inbox visibility.') })
    }
  })
  app.put('/api/chats/:accountId/visibility', requireAdmin, async (req, res) => {
    try {
      const accountId = chatAccount(req.params.accountId)
      const next = structuredClone(ctx.studioSettings)
      next[accountId].chatVisibility = normalizeChatVisibility(req.body?.visibility || {})
      ctx.studioSettings = await saveStudioSettings(SETTINGS_FILE, normalizeStudioSettings(next))
      publishStudioEvent('settings.updated', { [accountId]: true })
      res.json({ ok: true, visibility: ctx.studioSettings[accountId].chatVisibility })
    } catch (error) {
      res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not save inbox visibility.') })
    }
  })
  app.put('/api/chats/:accountId/preferences', requireAdmin, async (req, res) => {
    try {
      const accountId = chatAccount(req.params.accountId)
      const jid = String(req.body?.jid || '')
      if (!authorizedChat(accountId, jid) || !isChatVisible(ctx.studioSettings[accountId], jid) || !await chatStore.hasConversation(accountId, jid)) {
        return res.status(404).json({ ok: false, error: 'Conversation not found.' })
      }
      const next = structuredClone(ctx.studioSettings)
      const preferences = next[accountId].chatPreferences || { pinned: [], muted: [] }
      const session = ctx.accountRuntime.get(accountId), socket = session.socket
      if (!socket || session.state !== 'connected' || typeof socket.chatModify !== 'function') {
        return res.status(503).json({ ok: false, error: 'Connect this WhatsApp account before changing chat settings.' })
      }
      if (typeof req.body?.pinned === 'boolean') {
        await socket.chatModify({ pin: req.body.pinned }, jid)
        preferences.pinned = (preferences.pinned || []).filter(value => value !== jid)
        if (req.body.pinned) preferences.pinned.push(jid)
      }
      if (typeof req.body?.muted === 'boolean') {
        await socket.chatModify({ mute: req.body.muted ? 7 * 24 * 60 * 60 * 1000 : null }, jid)
        preferences.muted = (preferences.muted || []).filter(value => value !== jid)
        if (req.body.muted) preferences.muted.push(jid)
      }
      next[accountId].chatPreferences = preferences
      ctx.studioSettings = await saveStudioSettings(SETTINGS_FILE, normalizeStudioSettings(next))
      publishStudioEvent('settings.updated', { [accountId]: true })
      res.json({ ok: true, preferences: ctx.studioSettings[accountId].chatPreferences })
    } catch (error) {
      res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not save chat preferences.') })
    }
  })
  app.get('/api/chats/:accountId', requireAdmin, async (req, res) => {
    try {
      const accountId = chatAccount(req.params.accountId)
      const chats = await chatStore.listChats(accountId, { limit: req.query.limit, query: req.query.q })
      res.json({ ok: true, preferences: ctx.studioSettings[accountId].chatPreferences, chats: chats.filter(chat => authorizedChat(accountId, chat.jid) && isChatVisible(ctx.studioSettings[accountId], chat.jid)) })
    } catch (error) {
      res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not read conversations.') })
    }
  })
  app.get('/api/chats/:accountId/starred', requireAdmin, async (req, res) => {
    try {
      const accountId = chatAccount(req.params.accountId)
      const starred = await chatStore.listStarredMessages(accountId, { limit: req.query.limit || 200 })
      res.json({ ok: true, messages: starred.filter(row => authorizedChat(accountId, row.jid) && isChatVisible(ctx.studioSettings[accountId], row.jid)) })
    } catch (error) {
      res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not read starred messages.') })
    }
  })
  app.get('/api/chats/:accountId/search', requireAdmin, async (req, res) => {
    try {
      const accountId = chatAccount(req.params.accountId)
      const query = String(req.query.q || '').trim()
      if (query.length < 2) return res.json({ ok: true, results: [] })
      if (query.length > 100) return res.status(400).json({ ok: false, error: 'Search text must be 100 characters or fewer.' })
      const results = await chatStore.searchMessages(accountId, { query, limit: req.query.limit || 60 })
      res.json({ ok: true, results: results.filter(row => authorizedChat(accountId, row.jid) && isChatVisible(ctx.studioSettings[accountId], row.jid)) })
    } catch (error) {
      res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not search stored messages.') })
    }
  })
  app.get('/api/chats/:accountId/:jid/search', requireAdmin, async (req, res) => {
    try {
      const accountId = chatAccount(req.params.accountId)
      const jid = decodeURIComponent(String(req.params.jid || ''))
      const query = String(req.query.q || '').trim()
      if ((!authorizedChat(accountId, jid) || !isChatVisible(ctx.studioSettings[accountId], jid)) || !await chatStore.hasConversation(accountId, jid)) return res.status(404).json({ ok: false, error: 'Conversation not found.' })
      if (query.length < 2) return res.json({ ok: true, results: [] })
      if (query.length > 100) return res.status(400).json({ ok: false, error: 'Search text must be 100 characters or fewer.' })
      const results = await chatStore.searchMessages(accountId, { query, jid, limit: req.query.limit || 100 })
      res.json({ ok: true, results })
    } catch (error) {
      res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not search this conversation.') })
    }
  })
  async function lastChatMessageForModify(accountId, jid) {
    const [last] = await chatStore.getMessages(accountId, jid, { limit: 1 })
    if (!last) throw Object.assign(new Error('This conversation has no saved message to anchor the WhatsApp update.'), { status: 410 })
    const original = await chatStore.getMessage(accountId, jid, last.id)
    if (!original?.key) throw Object.assign(new Error('The latest WhatsApp message is not available.'), { status: 410 })
    return { key: original.key, messageTimestamp: String(Math.floor(Number(last.timestamp || 0) / 1000)) }
  }
  app.post('/api/chats/:accountId/:jid/archive', requireAdmin, async (req, res) => {
    try {
      const accountId = chatAccount(req.params.accountId), jid = decodeURIComponent(String(req.params.jid || ''))
      const archived = req.body?.archived === true
      if (!authorizedChat(accountId, jid) || !isChatVisible(ctx.studioSettings[accountId], jid) || !await chatStore.hasConversation(accountId, jid)) return res.status(404).json({ ok: false, error: 'Conversation not found.' })
      const session = ctx.accountRuntime.get(accountId), socket = session.socket
      if (!socket || session.state !== 'connected' || typeof socket.chatModify !== 'function') return res.status(503).json({ ok: false, error: 'Connect this WhatsApp account before archiving chats.' })
      const lastMessage = await lastChatMessageForModify(accountId, jid)
      await socket.chatModify({ archive: archived, lastMessages: [lastMessage] }, jid)
      const next = structuredClone(ctx.studioSettings), preferences = next[accountId].chatPreferences || { pinned: [], muted: [], archived: [] }
      preferences.archived = (preferences.archived || []).filter(value => value !== jid)
      if (archived) preferences.archived.push(jid)
      next[accountId].chatPreferences = preferences
      ctx.studioSettings = await saveStudioSettings(SETTINGS_FILE, normalizeStudioSettings(next))
      publishStudioEvent('whatsapp.chat.archived', { accountId, jid, archived })
      res.json({ ok: true, preferences: ctx.studioSettings[accountId].chatPreferences })
    } catch (error) {
      res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not archive this chat.') })
    }
  })
  app.post('/api/chats/:accountId/:jid/mark-unread', requireAdmin, async (req, res) => {
    try {
      const accountId = chatAccount(req.params.accountId), jid = decodeURIComponent(String(req.params.jid || ''))
      if (!authorizedChat(accountId, jid) || !isChatVisible(ctx.studioSettings[accountId], jid) || !await chatStore.hasConversation(accountId, jid)) return res.status(404).json({ ok: false, error: 'Conversation not found.' })
      const session = ctx.accountRuntime.get(accountId), socket = session.socket
      if (!socket || session.state !== 'connected' || typeof socket.chatModify !== 'function') return res.status(503).json({ ok: false, error: 'Connect this WhatsApp account before marking unread.' })
      const lastMessage = await lastChatMessageForModify(accountId, jid)
      await socket.chatModify({ markRead: false, lastMessages: [lastMessage] }, jid)
      const state = await chatStore.markUnread(accountId, jid)
      publishStudioEvent('whatsapp.chat.unread', { accountId, jid })
      res.json({ ok: true, ...state })
    } catch (error) {
      res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not mark this chat unread.') })
    }
  })
}
