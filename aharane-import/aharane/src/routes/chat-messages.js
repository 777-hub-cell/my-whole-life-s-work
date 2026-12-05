import { prepareVoiceNote } from '../../lib/media/voice-note.js'
import { createPollVoteEnvelope } from '../chat-polls.js'
import { isChatVisible } from '../studio-settings.js'
import { jidNormalizedUser } from '@itsliaaa/baileys'
import express from 'express'
import { createHash } from 'node:crypto'

export function registerChatMessageRoutes(app, ctx) {
  const { admitUpload, authorizedChat, chatAccount, chatStore, currentPollActorKey, publishStudioEvent, requireAdmin, retrieveMedia, uploadProfile } = ctx

  app.get('/api/chats/:accountId/:jid/sync', requireAdmin, async (req, res) => {
    try {
      const accountId = chatAccount(req.params.accountId)
      const jid = decodeURIComponent(String(req.params.jid || ''))
      if (!authorizedChat(accountId, jid) || !isChatVisible(ctx.studioSettings[accountId], jid) || !await chatStore.hasConversation(accountId, jid)) {
        return res.status(404).json({ ok: false, error: 'Conversation not found.' })
      }
      const limit = Math.max(1, Math.min(500, Number(req.query.limit) || 200))
      const after = Math.max(0, Number(req.query.after) || 0)
      const before = Math.max(0, Number(req.query.before) || 0)
      const afterId = String(req.query.afterId || '').slice(0, 256)
      const beforeId = String(req.query.beforeId || '').slice(0, 256)
      if (after > 0 && before > 0) return res.status(400).json({ ok: false, error: 'Use either an after or before cursor, not both.' })
      if (afterId && !after) return res.status(400).json({ ok: false, error: 'An after message id requires an after timestamp.' })
      if (beforeId && !before) return res.status(400).json({ ok: false, error: 'A before message id requires a before timestamp.' })
      const messages = await chatStore.getMessages(accountId, jid, {
        limit, after, before, afterId, beforeId,
        pollActorKey: currentPollActorKey(accountId),
      })
      const deletedMessageIds = before > 0 ? [] : await chatStore.listDeletedMessageIds(accountId, jid)
      const remoteDeletedMessages = await chatStore.listRemoteDeletedMessages(accountId, jid)
      const pollUpdates = (await chatStore.getMessages(accountId, jid, {
        limit: 500,
        pollActorKey: currentPollActorKey(accountId),
      })).filter(message => message.type === 'poll').slice(-100)
      const timestamps = messages.map(message => Number(message.timestamp) || 0).filter(value => value > 0)
      res.json({
        ok: true,
        messages,
        pollUpdates,
        deletedMessageIds,
        remoteDeletedMessages,
        hasOlder: before > 0 ? messages.length >= limit : after === 0 && messages.length >= limit,
        hasNewer: after > 0 && messages.length >= limit,
        oldestTimestamp: timestamps.length ? Math.min(...timestamps) : 0,
        newestTimestamp: timestamps.length ? Math.max(...timestamps) : 0,
        syncedAt: Date.now(),
        cursor: {
          after, before, afterId, beforeId, limit,
          nextAfter: messages.length ? Number(messages[messages.length - 1].timestamp) : after,
          nextAfterId: messages.length ? String(messages[messages.length - 1].id) : afterId,
          nextBefore: messages.length ? Number(messages[0].timestamp) : before,
          nextBeforeId: messages.length ? String(messages[0].id) : beforeId,
        },
      })
    } catch (error) {
      res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not sync conversation messages.') })
    }
  })

  app.get('/api/chats/:accountId/:jid/messages', requireAdmin, async (req, res) => {
    try {
      const accountId = chatAccount(req.params.accountId)
      const jid = decodeURIComponent(String(req.params.jid || ''))
      if ((!authorizedChat(accountId, jid) || !isChatVisible(ctx.studioSettings[accountId], jid)) || !await chatStore.hasConversation(accountId, jid)) return res.status(404).json({ ok: false, error: 'Conversation not found.' })
      const messages = await chatStore.getMessages(accountId, jid, {
        limit: req.query.limit, before: req.query.before, beforeId: req.query.beforeId,
        pollActorKey: currentPollActorKey(accountId),
      })
      await chatStore.markRead(accountId, jid)
      const deletedMessageIds = await chatStore.listDeletedMessageIds(accountId,jid)
      res.json({ ok: true, messages, deletedMessageIds, hasOlder: messages.length >= Math.max(1, Math.min(500, Number(req.query.limit) || 200)), nextBefore: messages[0] ? { timestamp: messages[0].timestamp, id: messages[0].id } : null })
    } catch (error) {
      res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not read messages.') })
    }
  })
  app.post('/api/chats/:accountId/:jid/media/:messageId/download', requireAdmin, async (req, res) => {
    try {
      const accountId = chatAccount(req.params.accountId)
      const jid = decodeURIComponent(String(req.params.jid || ''))
      if (!authorizedChat(accountId, jid) || !isChatVisible(ctx.studioSettings[accountId], jid)) return res.status(404).json({ ok: false, error: 'Conversation not found.' })
      const session = ctx.accountRuntime.get(accountId), socket = session.socket
      if (!socket || session.state !== 'connected') return res.status(503).json({ ok: false, error: 'Connect this WhatsApp account before downloading media.' })
      const downloaded = await chatStore.downloadMessageMedia(accountId, jid, req.params.messageId,
        retrieveMedia, socket)
      if (!downloaded) return res.status(410).json({ ok: false, error: 'This media is no longer available to download.' })
      res.json({ ok: true, message: downloaded })
    } catch (error) {
      res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not download this media.') })
    }
  })
  app.post('/api/chats/:accountId/:jid/reaction', requireAdmin, async (req, res) => {
    try {
      const accountId = chatAccount(req.params.accountId)
      const jid = decodeURIComponent(String(req.params.jid || ''))
      const messageId = String(req.body?.messageId || '')
      const emoji = String(req.body?.emoji || '')
      if (!authorizedChat(accountId, jid) || !isChatVisible(ctx.studioSettings[accountId], jid) || !await chatStore.hasConversation(accountId, jid)) return res.status(404).json({ ok: false, error: 'Conversation not found.' })
      if (!/^[\p{Extended_Pictographic}\uFE0F\u200D\u{1F1E6}-\u{1F1FF}]{1,16}$/u.test(emoji)) return res.status(400).json({ ok: false, error: 'Choose a valid emoji reaction.' })
      const original = await chatStore.getMessage(accountId, jid, messageId)
      if (!original) return res.status(404).json({ ok: false, error: 'Message not found.' })
      const session = ctx.accountRuntime.get(accountId), socket = session.socket
      if (!socket || session.state !== 'connected') return res.status(503).json({ ok: false, error: 'This WhatsApp account is not connected.' })
      await socket.sendMessage(jid, { react: { key: original.key, text: emoji } })
      const reactions = await chatStore.applyReaction(accountId, jid, messageId, emoji, 'You')
      publishStudioEvent('whatsapp.message.reaction', { accountId, jid, messageId })
      res.json({ ok: true, reactions })
    } catch (error) {
      res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not react to this message.') })
    }
  })
  app.post('/api/chats/:accountId/:jid/forward', requireAdmin, async (req, res) => {
    try {
      const accountId = chatAccount(req.params.accountId)
      const jid = decodeURIComponent(String(req.params.jid || ''))
      const targetJid = String(req.body?.targetJid || '')
      if (!authorizedChat(accountId, jid) || !isChatVisible(ctx.studioSettings[accountId], jid) ||
          !authorizedChat(accountId, targetJid) || !isChatVisible(ctx.studioSettings[accountId], targetJid) ||
          !await chatStore.hasConversation(accountId, targetJid)) return res.status(404).json({ ok: false, error: 'Source or destination conversation is not available.' })
      const original = await chatStore.getMessage(accountId, jid, String(req.body?.messageId || ''))
      if (!original?.sourceMessage) return res.status(410).json({ ok: false, error: 'This message is too old to forward from the stored inbox.' })
      const session = ctx.accountRuntime.get(accountId), socket = session.socket
      if (!socket || session.state !== 'connected') return res.status(503).json({ ok: false, error: 'This WhatsApp account is not connected.' })
      const sent = await socket.sendMessage(targetJid, { forward: original.sourceMessage })
      await chatStore.recordMessage({ sessionId: accountId, message: sent, socket, origin: 'owner' })
      publishStudioEvent('whatsapp.message.forwarded', { accountId, jid: targetJid })
      res.json({ ok: true })
    } catch (error) {
      res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not forward this message.') })
    }
  })
  app.post('/api/chats/:accountId/:jid/delete', requireAdmin, async (req, res) => {
    try {
      const accountId = chatAccount(req.params.accountId)
      const jid = decodeURIComponent(String(req.params.jid || ''))
      if (!authorizedChat(accountId, jid) || !isChatVisible(ctx.studioSettings[accountId], jid)) return res.status(404).json({ ok: false, error: 'Conversation not found.' })
      const original = await chatStore.getMessage(accountId, jid, String(req.body?.messageId || ''))
      if (!original) return res.status(404).json({ ok: false, error: 'Message not found.' })
      const session = ctx.accountRuntime.get(accountId), socket = session.socket
      if (!socket || session.state !== 'connected') return res.status(503).json({ ok: false, error: 'Connect this WhatsApp account before deleting a message.' })
      if (original.fromMe) {
        await socket.sendMessage(jid, { delete: original.key })
      } else {
        if (typeof socket.chatModify !== 'function') return res.status(501).json({ ok: false, error: 'This WhatsApp connection does not support deleting incoming messages for this account.' })
        await socket.chatModify({ clear: { messages: [{
          id: original.id, fromMe: false, timestamp: String(Math.floor(Number(original.timestamp || 0) / 1000)),
        }] } }, jid)
      }
      await chatStore.deleteMessage(accountId, jid, original.id)
      publishStudioEvent('whatsapp.message.deleted', { accountId, jid, messageId: original.id })
      res.json({ ok: true })
    } catch (error) {
      res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not delete this message.') })
    }
  })
  app.post('/api/chats/:accountId/:jid/polls', requireAdmin, async (req, res) => {
    try {
      const accountId = chatAccount(req.params.accountId)
      const jid = decodeURIComponent(String(req.params.jid || ''))
      if (!authorizedChat(accountId, jid) || !isChatVisible(ctx.studioSettings[accountId], jid) ||
          !await chatStore.hasConversation(accountId, jid)) {
        return res.status(404).json({ ok: false, error: 'Conversation not found or not authorized.' })
      }
      const name = String(req.body?.name || '').trim()
      const options = Array.isArray(req.body?.options)
        ? req.body.options.map(value => String(value || '').trim()) : []
      const selectableCount = Number(req.body?.selectableCount || 1)
      if (!name || name.length > 120) {
        return res.status(400).json({ ok: false, error: 'Enter a poll question up to 120 characters.' })
      }
      if (options.length < 2 || options.length > 12 ||
          options.some(value => !value || value.length > 100) ||
          new Set(options.map(value => value.toLocaleLowerCase())).size !== options.length) {
        return res.status(400).json({ ok: false, error: 'A poll needs 2–12 unique options, each up to 100 characters.' })
      }
      if (!Number.isInteger(selectableCount) || selectableCount < 1 || selectableCount > options.length) {
        return res.status(400).json({ ok: false, error: 'The maximum number of choices must be between 1 and the number of options.' })
      }
      const session = ctx.accountRuntime.get(accountId), socket = session.socket
      if (!socket || session.state !== 'connected') {
        return res.status(503).json({ ok: false, error: 'Connect this WhatsApp account before creating a poll.' })
      }
      const sent = await socket.sendMessage(jid, {
        poll: {
          name,
          values: options,
          selectableCount,
          toAnnouncementGroup: false,
          hideVoter: false,
          canAddOption: false,
        },
      })
      await chatStore.recordMessage({ sessionId: accountId, message: sent, socket, origin: 'owner' })
      publishStudioEvent('whatsapp.poll.created', { accountId, jid, messageId: String(sent?.key?.id || '') })
      res.json({ ok: true, message: String(sent?.key?.id || '') })
    } catch (error) {
      res.status(error?.status || 503).json({ ok: false, error: String(error?.message || 'Could not create this poll.') })
    }
  })

  app.post('/api/chats/:accountId/:jid/:messageId/poll-vote', requireAdmin, async (req, res) => {
    try {
      const accountId = chatAccount(req.params.accountId)
      const jid = decodeURIComponent(String(req.params.jid || ''))
      const messageId = String(req.params.messageId || '')
      if (!authorizedChat(accountId, jid) || !isChatVisible(ctx.studioSettings[accountId], jid) ||
          !await chatStore.hasConversation(accountId, jid)) {
        return res.status(404).json({ ok: false, error: 'Conversation not found or not authorized.' })
      }
      const selectedOptions = Array.isArray(req.body?.selectedOptions)
        ? req.body.selectedOptions.map(value => String(value || '').trim()) : []
      const pollMessage = await chatStore.getMessage(accountId, jid, messageId)
      if (!pollMessage || pollMessage.type !== 'poll' || !pollMessage.sourceMessage) {
        return res.status(404).json({ ok: false, error: 'The original poll is not available in this conversation.' })
      }
      const session = ctx.accountRuntime.get(accountId), socket = session.socket
      if (!socket || session.state !== 'connected') {
        return res.status(503).json({ ok: false, error: 'Connect this WhatsApp account before voting.' })
      }
      const voterJid = jidNormalizedUser(String(socket.user?.id || ''))
      const encrypted = createPollVoteEnvelope({ pollMessage, selectedOptions, voterJid })
      await socket.sendMessage(jid, {
        pollUpdate: {
          metadata: {},
          key: pollMessage.sourceMessage.key,
          vote: encrypted.vote,
        },
      }, { quoted: pollMessage.sourceMessage })
      const actorKey = createHash('sha256').update(encrypted.voterJid, 'utf8').digest('hex')
      const updated = await chatStore.applyPollVote(
        accountId, jid, messageId, actorKey, encrypted.selectedOptionHashes
      )
      publishStudioEvent('whatsapp.poll.updated', { accountId, jid, pollMessageId: messageId })
      res.json({ ok: true, messageId, selectedOptions: encrypted.selectedOptionNames, poll: updated })
    } catch (error) {
      res.status(error?.status || 503).json({ ok: false, error: String(error?.message || 'Could not submit this poll vote.') })
    }
  })

  app.post('/api/chats/:accountId/:jid/send', requireAdmin, async (req, res) => {
    let transmitting = false
    try {
      const accountId = chatAccount(req.params.accountId)
      const jid = decodeURIComponent(String(req.params.jid || ''))
      const text = String(req.body?.text || '').trim()
      if (!text || Buffer.byteLength(text, 'utf8') > 12000) return res.status(400).json({ ok: false, error: 'Enter a message up to 12 KB.' })
      if ((!authorizedChat(accountId, jid) || !isChatVisible(ctx.studioSettings[accountId], jid)) || !await chatStore.hasConversation(accountId, jid)) return res.status(404).json({ ok: false, error: 'Conversation not found or not authorized.' })
      const session = ctx.accountRuntime.get(accountId), socket = session.socket
      if (!socket || session.state !== 'connected') return res.status(503).json({ ok: false, error: 'This WhatsApp account is not connected.' })
      const quotedMessageId = String(req.body?.quotedMessageId || '')
      const quoted = quotedMessageId ? await chatStore.getMessage(accountId, jid, quotedMessageId) : null
      if (quotedMessageId && !quoted?.sourceMessage) return res.status(410).json({ ok: false, error: 'The original message is not available to quote.' })
      const clientMessageId = String(req.body?.clientMessageId || '')
      if (clientMessageId) {
        const intent = await chatStore.beginIdempotentSend(accountId, { clientMessageId, jid, text, quotedMessageId })
        if (intent.state === 'sent') return res.json({ ok: true, state: 'accepted', message: intent.messageId, clientMessageId, idempotentReplay: true })
        if (intent.state === 'uncertain') {
          return res.status(409).json({
            ok: false, state: 'uncertain', clientMessageId,
            error: 'This send was already started but its final WhatsApp result was not recorded. It was not sent again to avoid a duplicate.',
          })
        }
      }
      transmitting = true
      const sent = await socket.sendMessage(jid, { text }, quoted?.sourceMessage ? { quoted: quoted.sourceMessage } : undefined)
      if (!sent?.key?.id) throw new Error('Transport result is unknown.')
      await chatStore.recordMessage({ sessionId: accountId, message: sent, socket, origin: 'owner' })
      const messageId = sent?.key?.id || ''
      if (clientMessageId) await chatStore.completeIdempotentSend(accountId, clientMessageId, messageId)
      publishStudioEvent('whatsapp.message.sent', { accountId, jid, type: 'text' })
      res.json({ ok: true, state: 'accepted', message: messageId, clientMessageId })
    } catch (error) {
      if (transmitting) return res.status(409).json({ ok: false, state: 'uncertain',
        error: 'The final WhatsApp result could not be confirmed. Check the conversation before sending again.' })
      res.status(error?.status || 503).json({ ok: false, error: String(error?.message || 'Could not send the message.') })
    }
  })
  app.post('/api/chats/:accountId/:jid/media', requireAdmin, admitUpload, express.raw({ type: '*/*', limit: uploadProfile.maxMediaBytes }), async (req, res) => {
    res.locals.uploadRunning = true
    let transmitting = false
    try {
      const accountId = chatAccount(req.params.accountId)
      const jid = decodeURIComponent(String(req.params.jid || ''))
      if (!authorizedChat(accountId, jid) || !isChatVisible(ctx.studioSettings[accountId], jid) || !await chatStore.hasConversation(accountId, jid)) return res.status(404).json({ ok: false, error: 'Conversation not found or not authorized.' })
      const session = ctx.accountRuntime.get(accountId), socket = session.socket
      if (!socket || session.state !== 'connected') return res.status(503).json({ ok: false, error: 'This WhatsApp account is not connected.' })
      if (!Buffer.isBuffer(req.body) || !req.body.length || req.body.length > uploadProfile.maxMediaBytes) return res.status(400).json({ ok: false, error: 'Choose a file within the configured attachment limit.' })
      const mime = String(req.get('x-media-type') || 'application/octet-stream').split(';')[0].toLowerCase()
      let decodedFilename;try{decodedFilename=decodeURIComponent(String(req.get('x-file-name')||'attachment'))}catch{return res.status(400).json({ok:false,error:'Attachment filename is not valid UTF-8.'})}
      const filename = decodedFilename.slice(0, 100).replace(/[\u0000-\u001f/\\]/g, '_')
      const caption = String(req.get('x-caption') || '').slice(0, 1000)
      const isVoiceNote = req.get('x-voice-note') === 'true'
      const durationSeconds = Math.max(0, Math.min(3600, Number(req.get('x-duration-seconds')) || 0))
      const prepared=isVoiceNote?await prepareVoiceNote(req.body,{mimeType:mime}):{buffer:req.body,mimeType:mime}
      const clientMessageId = String(req.get('x-client-message-id') || '')
      const mediaDigest = createHash('sha256').update(req.body).digest('hex')
      if (clientMessageId) {
        const intent = await chatStore.beginIdempotentMediaSend(accountId, {
          clientMessageId, jid, mimeType: mime, fileName: filename, caption,
          sha256: mediaDigest, sizeBytes: req.body.length, isVoiceNote, durationSeconds,
        })
        if (intent.state === 'sent') {
          return res.json({ ok: true, state: 'accepted', message: intent.messageId, clientMessageId, idempotentReplay: true })
        }
        if (intent.state === 'uncertain') {
          return res.status(409).json({
            ok: false, state: 'uncertain', clientMessageId,
            error: 'This attachment send already started but its final WhatsApp result was not recorded. It was not sent again to avoid a duplicate.',
          })
        }
      }
      let content
      if (mime.startsWith('image/') && mime !== 'image/webp') content = { image: req.body, caption }
      else if (mime.startsWith('video/')) content = { video: req.body, caption }
      else if (mime.startsWith('audio/')) content = { audio: prepared.buffer, mimetype: prepared.mimeType, ptt: req.get('x-voice-note') === 'true' }
      else if (mime === 'image/webp') content = { sticker: req.body }
      else content = { document: req.body, mimetype: mime, fileName: filename, caption }
      transmitting = true
      const sent = await socket.sendMessage(jid, content)
      if (!sent?.key?.id) throw new Error('Transport result is unknown.')
      await chatStore.recordOutgoingMedia({ sessionId: accountId, jid, buffer: prepared.buffer, mimeType: prepared.mimeType, fileName: filename, sendResult: sent, text: caption, ptt: isVoiceNote, duration: durationSeconds })
      const messageId = sent?.key?.id || ''
      if (clientMessageId) await chatStore.completeIdempotentSend(accountId, clientMessageId, messageId)
      publishStudioEvent('whatsapp.message.sent', { accountId, jid, type: 'media' })
      res.json({ ok: true, state: 'accepted', message: messageId, clientMessageId })
    } catch (error) {
      if (transmitting) return res.status(409).json({ ok: false, state: 'uncertain',
        error: 'The final WhatsApp result could not be confirmed. Check the conversation before sending again.' })
      res.status(error?.status || 503).json({ ok: false, error: String(error?.message || 'Could not send the attachment.') })
    } finally {
      res.locals.releaseUpload()
    }
  })
  app.get('/api/chats/:accountId/media/:messageId', requireAdmin, async (req, res) => {
    try {
      const accountId = chatAccount(req.params.accountId)
      const media = await chatStore.getMedia(accountId, req.params.messageId, req.query.jid)
      if (!media || !authorizedChat(accountId, media.jid) || !isChatVisible(ctx.studioSettings[accountId], media.jid)) return res.status(404).json({ ok: false, error: 'Attachment not found.' })
      res.set('Content-Security-Policy',"default-src 'none'; sandbox; style-src 'unsafe-inline'")
      res.set('Content-Type', media.mimeType)
      res.set('Content-Length', String(media.size))
      const inlineMedia = ['image/', 'video/', 'audio/'].some(prefix => String(media.mimeType || '').startsWith(prefix))
      res.set('Content-Disposition', inlineMedia ? 'inline' : `attachment; filename*=UTF-8''${encodeURIComponent(media.fileName)}`)
      res.set('X-Content-Type-Options', 'nosniff')
      res.sendFile(media.path)
    } catch (error) {
      res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not open the attachment.') })
    }
  })
  app.post('/api/chats/:accountId/media/:messageId/view-once', requireAdmin, async (req, res) => {
    try {
      const accountId = chatAccount(req.params.accountId)
      const info = await chatStore.getViewOnceInfo(accountId, req.params.messageId, req.query.jid)
      if (!info || !authorizedChat(accountId, info.jid) || !isChatVisible(ctx.studioSettings[accountId], info.jid)) {
        return res.status(404).json({ ok: false, error: 'View-once media not found.' })
      }
      if (info.viewed) return res.status(410).json({ ok: false, error: 'This view-once media has already been opened.' })
      if (!['image/', 'video/'].some(prefix => String(info.mimeType).startsWith(prefix))) {
        return res.status(415).json({ ok: false, error: 'This view-once media type is not supported.' })
      }
      if (!info.viewed) {
        const session = ctx.accountRuntime.get(accountId), socket = session.socket
        if (!socket || session.state !== 'connected') return res.status(503).json({ ok: false, error: 'Connect this WhatsApp account before opening view-once media.' })
        await chatStore.downloadMessageMedia(accountId, info.jid, req.params.messageId,
          retrieveMedia, socket)
      }
      const media = await chatStore.consumeViewOnceMedia(accountId, req.params.messageId, info.jid)
      if (!media) return res.status(410).json({ ok: false, error: 'This view-once media is no longer available.' })
      if (!authorizedChat(accountId, media.jid) || !isChatVisible(ctx.studioSettings[accountId], media.jid)) {
        return res.status(404).json({ ok: false, error: 'View-once media not found.' })
      }
      res.set('Content-Security-Policy',"default-src 'none'; sandbox; style-src 'unsafe-inline'")
      res.set('Content-Type', media.mimeType)
      res.set('Content-Length', String(media.size))
      res.set('Content-Disposition', 'inline')
      res.set('Cache-Control', 'private, no-store, no-cache, must-revalidate, max-age=0')
      res.set('Pragma', 'no-cache')
      res.set('Expires', '0')
      res.set('X-Content-Type-Options', 'nosniff')
      res.status(200).end(media.buffer)
    } catch (error) {
      res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not open view-once media.') })
    }
  })
}
