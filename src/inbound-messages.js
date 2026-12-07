import { wantsTranscriptOnly, wordCount } from '../lib/chatbot/media-input.js'
import { personKeyFrom } from '../lib/chatbot/memory.js'
import { wantsSpeech } from '../lib/chatbot/speech.js'
import { formatSummaryReply, parseHours, parseSummaryRequest } from '../lib/chatbot/summary.js'
import { createGroupContext } from '../lib/group/group-context.js'
import { enforceGroupMessage, groupMessageNeedsModeration } from '../lib/group/group-moderation.js'
import { mediaPlaceholder } from '../lib/group/group-log.js'
import { contextInfo as messageContextInfo } from '../lib/whatsapp/messages.js'
import { createWhatsAppDiscovery } from '../lib/whatsapp/whatsapp-discovery.js'
import { resolveExecutionAuthorization } from './authorization.js'
import { decryptIncomingPollVote } from './chat-polls.js'
import { dispatchCommand, parseCommand } from './command-registry.js'
import { logger } from './config.js'
import { isPrivateVisibleChatJid, isSafeMessageUpsert, senderNumberFromJid } from './policy.js'
import { executeVisualWorkflow } from './visual-command-builder.js'
import { WAMessageStubType, getKeyAuthor, jidNormalizedUser } from '@itsliaaa/baileys'
import { createHash } from 'node:crypto'

// Incoming WhatsApp traffic: persistence, group metadata, polls, chatbot replies and live automation.
export function createInboundMessages(ctx) {
  const { GROUP_LOG_ENABLED, aiSwitch, allowCommand, automationQueue, chatStore, chatbotService, commandPrefixFor, groupLog, groupStore, mediaInput, messageDedupeStore, publishStudioEvent, runStoredEngine, speaker, triggerQueue, visualCommandStore } = ctx

  function textFromMessage(message) {
    const content = message?.message?.ephemeralMessage?.message
      || message?.message?.viewOnceMessageV2?.message
      || message?.message
      || {}
    return String(
      content.conversation
      || content.extendedTextMessage?.text
      || content.imageMessage?.caption
      || content.videoMessage?.caption
      || ''
    ).trim()
  }

  function currentPollActorKey(accountId) {
    const socket = ctx.accountRuntime.get(accountId)?.socket
    const voterJid = jidNormalizedUser(String(socket?.user?.id || ''))
    return voterJid ? createHash('sha256').update(voterJid, 'utf8').digest('hex') : ''
  }

  function findPollUpdate(message) {
    let current = message?.message
    for (let depth = 0; current && depth < 6; depth += 1) {
      if (current.pollUpdateMessage) return current.pollUpdateMessage
      const next =
        current.ephemeralMessage?.message ||
        current.viewOnceMessage?.message ||
        current.viewOnceMessageV2?.message ||
        current.viewOnceMessageV2Extension?.message ||
        current.deviceSentMessage?.message ||
        current.documentWithCaptionMessage?.message ||
        current.editedMessage?.message ||
        null
      if (!next) return null
      current = next
    }
    return null
  }

  async function applyIncomingPollVote(accountId, currentSocket, message, pollUpdate) {
    const jid = String(message?.key?.remoteJid || '')
    const pollMessageId = String(pollUpdate?.pollCreationMessageKey?.id || '')
    const normalizedMe = jidNormalizedUser(String(currentSocket?.user?.id || ''))
    const voterJid = getKeyAuthor(message?.key, normalizedMe)
    if (!jid || !pollMessageId || !voterJid || !normalizedMe) return false
    const pollMessage = await chatStore.getMessage(accountId, jid, pollMessageId)
    if (!pollMessage || pollMessage.type !== 'poll' || !pollMessage.sourceMessage) return false
    const selectedHashes = decryptIncomingPollVote({
      pollMessage,
      vote: pollUpdate.vote,
      voterJid,
    })
    if (!selectedHashes.length) return false
    const actorKey = createHash('sha256').update(String(voterJid), 'utf8').digest('hex')
    const result = await chatStore.applyPollVote(accountId, jid, pollMessageId, actorKey, selectedHashes)
    if (!result) return false
    publishStudioEvent('whatsapp.poll.updated', { accountId, jid, pollMessageId })
    return true
  }

  const whatsappDiscovery = createWhatsAppDiscovery()

  const GROUP_MEMBER_STUB_ACTIONS = new Map([
    [WAMessageStubType.GROUP_PARTICIPANT_LEAVE, 'left the group'],
    [WAMessageStubType.GROUP_PARTICIPANT_REMOVE, 'was removed from the group'],
    [WAMessageStubType.GROUP_PARTICIPANT_ADD, 'was added to the group'],
    [WAMessageStubType.GROUP_PARTICIPANT_PROMOTE, 'was made a group admin'],
    [WAMessageStubType.GROUP_PARTICIPANT_DEMOTE, 'is no longer a group admin'],
  ].filter(([stubType]) => stubType != null))

  // Stub parameters name the people the action was applied to (the actor is
  // message.participant / pushName, which is a different person for add, remove,
  // promote and demote). Newer Baileys sends each parameter as a JSON string
  // holding lid/pn; older versions send a bare jid.
  function stubParameterIds(message) {
    const ids = []
    for (const raw of Array.isArray(message?.messageStubParameters) ? message.messageStubParameters : []) {
      const text = String(raw || '').trim()
      if (!text) continue
      try {
        const parsed = JSON.parse(text)
        if (parsed && typeof parsed === 'object') {
          const found = [parsed.id, parsed.lid, parsed.pn, parsed.phoneNumber].map(value => String(value || '')).filter(value => value.includes('@'))
          if (found.length) { ids.push(found); continue }
        }
      } catch {}
      if (text.includes('@')) ids.push([text])
      else if (/^\+?\d{7,15}$/.test(text)) ids.push([text.replace(/^\+/, '') + '@s.whatsapp.net'])
    }
    return ids
  }

  async function groupSystemNotificationText(sessionId, message) {
    if (!String(message?.key?.remoteJid || '').endsWith('@g.us')) return ''
    const action = GROUP_MEMBER_STUB_ACTIONS.get(message?.messageStubType)
    if (!action) return ''
    const targets = stubParameterIds(message).slice(0, 5)
    const actor = String(message?.key?.participant || '')
    const wanted = [...targets.flat(), actor].filter(Boolean)
    let resolved = {}
    if (wanted.length) resolved = await chatStore.resolveNames(sessionId, wanted).catch(() => ({}))
    const nameFor = ids => {
      for (const id of ids) if (resolved[id]?.name) return resolved[id].name
      const phone = ids.find(id => id.endsWith('@s.whatsapp.net'))
      return phone ? '+' + phone.replace(/@.*$/, '') : ''
    }
    const names = targets.map(nameFor).filter(Boolean)
    // Without parameters the actor is the only person known; for "left" that is correct.
    const fallback = names.length ? '' : String(message?.pushName || nameFor(actor ? [actor] : []) || '').trim()
    const subject = (names.length ? names.join(', ') : fallback || 'A participant').slice(0, 120)
    const plural = names.length > 1
    const verb = plural ? action.replace(/^was /, 'were ').replace(/^is /, 'are ') : action
    return subject + ' ' + verb + '.'
  }

  // Metadata requests never hold the incoming persistence path. A bounded TTL
  // prevents repeated fetches during bursts while groups.update remains authoritative.
  const groupMetadataRequests = new Map()
  const groupSubjects = new Map()
  const groupLabel = (sessionId, jid) => groupSubjects.get(sessionId + '|' + jid) || ''
  function refreshGroupSubject(sessionId, socket, jid) {
    if (!jid.endsWith('@g.us') || typeof socket?.groupMetadata !== 'function') return
    const key = sessionId + '|' + jid, now = Date.now()
    if (now - (groupMetadataRequests.get(key) || 0) < 300000) return
    if (groupMetadataRequests.size > 2000) groupMetadataRequests.delete(groupMetadataRequests.keys().next().value)
    groupMetadataRequests.set(key, now)
    if (groupMetadataQueue.length >= 500) { groupMetadataRequests.delete(key); return }
    groupMetadataQueue.push(() => socket.groupMetadata(jid).then(meta => {
      if (typeof meta?.subject === 'string' && meta.subject.trim()) {
        if (groupSubjects.size > 2000) groupSubjects.delete(groupSubjects.keys().next().value)
        groupSubjects.set(sessionId + '|' + jid, meta.subject.trim().slice(0, 80))
      }
      return chatStore.updateGroupMetadata(sessionId, [{ ...meta, id: jid }])
    })
      .catch(() => groupMetadataRequests.delete(key)))
    pumpGroupMetadata()
  }
  // A history sync can name hundreds of groups at once. Fetch a couple at a time so
  // the lookups cannot crowd command replies off the WhatsApp socket.
  const groupMetadataQueue = []
  let groupMetadataActive = 0
  function pumpGroupMetadata() {
    while (groupMetadataActive < 2 && groupMetadataQueue.length) {
      const task = groupMetadataQueue.shift()
      groupMetadataActive++
      void Promise.resolve().then(task).catch(() => {}).finally(() => { groupMetadataActive--; pumpGroupMetadata() })
    }
  }

  const SAVE_HISTORY = !['false', '0', 'no', 'off'].includes(String(process.env.AHARANE_SAVE_HISTORY || '').trim().toLowerCase())
  const historyPersistence = new Map()
  function persistHistoryInBackground(sessionId, socket, messages, receivedAt) {
    if (!messages.length) return
    const next = (historyPersistence.get(sessionId) || Promise.resolve()).then(async () => {
      await chatStore.recordHistoryMessages({ sessionId, messages, receivedAt }).catch(error => logger.warn({
        event: 'chat-history.import-failed',
        account: sessionId,
        error: String(error?.message || error),
      }))
      for (const jid of new Set(messages.map(message => message.key.remoteJid))) refreshGroupSubject(sessionId, socket, jid)
    }).catch(() => {})
    historyPersistence.set(sessionId, next)
    void next.then(() => { if (historyPersistence.get(sessionId) === next) historyPersistence.delete(sessionId) })
  }

  const MESSAGE_WORKFLOW_TIMEOUT_MS = 35_000
  // Hold the slot until the operation actually settles. Aborting a guest may
  // stop its next action, but cannot recall an already submitted network send.
  function withHardTimeout(run, ms) {
    return run(AbortSignal.timeout(ms))
  }

  function runMessageWorkflowsInBackground(sessionId, workflowContext) {
    const workflows = visualCommandStore.findMessageTriggers(sessionId)
    if (!workflows.length) return
    const accepted = triggerQueue.submit(sessionId, workflowContext.remoteJid, async () => {
      for (const workflow of workflows) {
          const startedAt = Date.now()
          try {
            const result = await withHardTimeout(
              signal => executeVisualWorkflow(workflow, { store: visualCommandStore, ...ctx.workflowServices, context: workflowContext, runEngine: runStoredEngine, deduplicate: true, signal }),
              MESSAGE_WORKFLOW_TIMEOUT_MS,
            )
            if (!result.ok) {
              logger.warn({ event: 'visual-workflow.failed', workflowId: workflow.id, account: sessionId, error: result.error })
              publishStudioEvent('visual-workflow.failed', { workflowId: workflow.id, account: sessionId, error: result.error })
            } else {
              publishStudioEvent('visual-workflow.completed', { workflowId: workflow.id, account: sessionId })
            }
          } catch (error) {
            logger.warn({ event: 'visual-workflow.failed', workflowId: workflow.id, account: sessionId, durationMs: Date.now() - startedAt, error: String(error?.message || error) })
          }
        }
    })
    if (!accepted) {
      logger.warn({ event: 'visual-workflow.queue-full', account: sessionId })
      publishStudioEvent('visual-workflow.failed', { account: sessionId, error: 'The message workflow queue is full.' })
    }
  }

  function persistChatMessageInBackground(args) {
    void chatStore.recordMessage(args).catch(error => {
      logger.warn({
        event: 'chat-history.background-write-failed',
        account: args.sessionId,
        messageId: String(args.message?.key?.id || ''),
        error: String(error?.message || error),
      })
    })
  }

  function persistCommandOutcomeInBackground(sessionId, remoteJid, messageId, outcome, afterPersistence) {
    void Promise.resolve(afterPersistence)
      .then(() => chatStore.setCommandOutcome(sessionId, remoteJid, messageId, outcome))
      .catch(error => logger.warn({
        event: 'chat-history.command-outcome-write-failed',
        account: sessionId,
        messageId: String(messageId || ''),
        outcome,
        error: String(error?.message || error),
      }))
  }

  async function handleMessages(sessionId, currentSocket, event) {
    if (!isSafeMessageUpsert(event)) return
    const receivedAt = Number(event.receivedAt) || Date.now()
    for (const message of event.messages) {
      const jid = String(message?.key?.remoteJid || '')
      if (!message?.key?.id || !isPrivateVisibleChatJid(jid)) continue
      const pollUpdate = findPollUpdate(message)
      if (pollUpdate) {
        if (sessionId === 'private' || message.key.fromMe !== true) {
          try { await applyIncomingPollVote(sessionId, currentSocket, message, pollUpdate) }
          catch { logger.warn({ event: 'chat.poll.vote-decrypt-failed', accountId: sessionId }) }
        }
        continue
      }
      const systemText = await groupSystemNotificationText(sessionId, message)
      if (!message.message && !systemText) continue

      // Chat history is written independently. Command admission never waits for
      // the chat JSONL queue or for the website to display the message.
      let insertion
      const chatPersistencePromise = chatStore.recordMessage({
        sessionId, message, receivedAt, systemText,
        onInsert: info => { insertion = info },
      }).then(() => insertion).catch(error => {
        logger.warn({
          event: 'chat-history.incoming-write-failed',
          account: sessionId,
          messageId: String(message.key.id),
          error: String(error?.message || error),
        })
        return null
      })
      if (systemText) continue
      if (sessionId === 'public' && message.key.fromMe === true) continue

      const messageText = textFromMessage(message)
      const prefix = commandPrefixFor(sessionId)
      const parsedCommand = parseCommand(messageText, prefix)
      if (sessionId === 'private' && (!parsedCommand || message.key.fromMe !== true)) continue

      let claimed
      try {
        claimed = await messageDedupeStore.claim(sessionId, jid, String(message.key.id))
      } catch (error) {
        logger.warn({
          event: 'automation.dedupe-claim-failed',
          account: sessionId,
          messageId: String(message.key.id),
          error: String(error?.message || error),
        })
        continue
      }
      if (!claimed) continue

      const firstConversationPromise = sessionId === 'public' &&
        Boolean(ctx.studioSettings.public.welcomeMessage) &&
        chatPersistencePromise.then(info => info?.firstConversationMessage === true)
      void chatPersistencePromise.then(info => {
        if (info) refreshGroupSubject(sessionId, currentSocket, jid)
      })
      const accepted = automationQueue.submit(sessionId, jid, () => {
        if (currentSocket !== ctx.accountRuntime.get(sessionId).socket) {
          throw new Error('The message socket has been superseded.')
        }
        return handleLiveAutomation({
          sessionId, currentSocket, message, messageText, parsedCommand, prefix, receivedAt,
          remoteJid: jid, firstConversationPromise, chatPersistencePromise,
        })
      })
      if (!accepted) {
        logger.warn({ event: 'automation.queue-full', account: sessionId })
        publishStudioEvent('automation.queue-full', { accountId: sessionId, error: 'Message saved. Automation could not start.' })
      }
    }
  }

  // Display names for people (numbers or LIDs given as digits): saved contact name first, then the
  // push name they were last seen with. Only people we have a name for are in the result.
  // Looking a name up rebuilds a directory from every stored message, so results are remembered for a
  // few minutes and the second account is only asked about people the first one did not know.
  const nameCache = new Map()
  const NAME_TTL_MS = 5 * 60 * 1000
  async function resolveDisplayNames(parts) {
    const unique = [...new Set([...parts].map(part => personKeyFrom(part)).filter(Boolean))].slice(0, 80)
    const found = new Map()
    if (!unique.length) return found
    const now = Date.now()
    let missing = []
    for (const part of unique) {
      const cached = nameCache.get(part)
      if (cached && now - cached.at < NAME_TTL_MS) { if (cached.name) found.set(part, cached.name) } else missing.push(part)
    }
    // Names live per account, so look in both: the chatbot can run on either one.
    for (const account of ['public', 'private']) {
      if (!missing.length) break
      try {
        const rows = await chatStore.resolveNames(account, missing.flatMap(part => [part + '@s.whatsapp.net', part + '@lid']))
        for (const part of missing) {
          const name = rows[part + '@s.whatsapp.net']?.name || rows[part + '@lid']?.name
          if (name) found.set(part, name)
        }
        missing = missing.filter(part => !found.has(part))
      } catch { /* names are a nicety; a lookup failure must not stop a reply */ }
    }
    for (const part of unique) {
      if (nameCache.size >= 2000) nameCache.delete(nameCache.keys().next().value)
      // A person with no name yet is only remembered briefly so a new push name shows up soon.
      nameCache.set(part, { name: found.get(part) || '', at: found.has(part) ? now : now - NAME_TTL_MS + 30_000 })
    }
    return found
  }

  // Same person, same key, in DMs and in groups: prefer the phone-number identity when WhatsApp gives both.
  function groupSenderJid(message) {
    const raw = String(message.key?.participant || '')
    const alternate = String(message.key?.participantAlt || '')
    return senderNumberFromJid(raw) ? raw : (senderNumberFromJid(alternate) ? alternate : raw)
  }

  // Text-only copy of recent group chat, used only for "!summary". Nothing is sent to the AI until someone asks.
  function recordGroupText({ message, jid, messageText, parsedCommand }) {
    if (!GROUP_LOG_ENABLED || !chatbotService.enabled || !jid.endsWith('@g.us')) return
    if (message.key.fromMe === true || parsedCommand) return
    if (!aiSwitch.allowed({ isGroup: true, jid })) return
    const media = mediaPlaceholder(message.message)
    const text = media ? (messageText ? media + ' ' + messageText : media) : messageText
    if (!text) return
    const stamp = message.messageTimestamp
    groupLog.record({
      jid,
      id: String(message.key.id),
      key: personKeyFrom(groupSenderJid(message)),
      name: String(message.pushName || ''),
      text,
      at: typeof stamp?.toNumber === 'function' ? stamp.toNumber() : Number(stamp),
    })
  }

  // What commands may use of the chat AI. Only the private (owner) scope gets the on/off switch.
  const publicAiContext = {
    memory: chatbotService.memory,
    summarizeGroup: args => chatbotService.summarizeGroup(args),
    formatSummary: formatSummaryReply,
    parseHours,
  }
  const recentTimings = []
  const privateAiContext = {
    ...publicAiContext,
    speedTest: () => chatbotService.speedTest(),
    voiceTest: async () => { const started = Date.now(); try { await speaker.speak('Testing, one two three.'); return { ok: true, ms: Date.now() - started } } catch (error) { return { ok: false, ms: Date.now() - started, status: error?.status || 0 } } },
    voiceAvailable: () => speaker.available,
    recentTimings: () => recentTimings.slice(),
    switch: aiSwitch,
    findGroups: async query => (await chatStore.listChats('public', { query: String(query || ''), limit: 50 }))
      .filter(chat => chat.group).map(chat => ({ jid: chat.jid, name: chat.name })),
  }

  // Random voice replies: short, plain replies only (no links or lists). Chances come from the environment.
  function wantsRandomVoice(text, heardVoice) {
    const number = (name, fallback) => { const value = Number(process.env[name] ?? fallback); return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback }
    const maxChars = Number(process.env.CHATBOT_VOICE_REPLY_MAX_CHARS ?? 280) || 280
    if (!text || text.length > maxChars || /https?:\/\/|\n\s*[-*\d]/.test(text)) return false
    const chance = heardVoice ? number('CHATBOT_VOICE_REPLY_CHANCE_TO_VOICE', 0.05) : number('CHATBOT_VOICE_REPLY_CHANCE', 0.03)
    return Math.random() < chance
  }

  // Chatbot replies run in the background so a slow AI call never delays commands in the same chat.
  // The chatbot service itself keeps each chat's turns in order.
  function startChatbotReply({ sessionId, currentSocket, message, messageText, remoteJid, senderJid }) {
    if (!chatbotService.enabled) return
    const isGroup = remoteJid.endsWith('@g.us')
    if (!aiSwitch.allowed({ isGroup, jid: remoteJid })) return
    const botIds = [currentSocket.user?.id, currentSocket.user?.lid]
    const hasMedia = chatbotService.mediaEnabled && mediaInput.hasMedia(message)
    const trigger = chatbotService.detect({ message, text: messageText, botIds, isGroup, hasMedia })
    if (!trigger) return
    if (!allowCommand(sessionId + ':chat:' + (senderNumberFromJid(senderJid) || senderJid))) return
    // "tilly summarise the last 12 hours" in a group is answered from the saved group text, not as a chat turn.
    const summaryRequest = isGroup ? parseSummaryRequest(messageText) : null
    // Typing / recording indicators for the whole time the bot is working. WhatsApp hides an indicator
    // after about ten seconds, so it is re-sent every 8 seconds until the reply goes out. Always on for
    // chatbot replies; set CHATBOT_PRESENCE=false to turn it off.
    const showPresence = !['0', 'false', 'off', 'no'].includes(String(process.env.CHATBOT_PRESENCE ?? '').trim().toLowerCase())
    void (async () => {
      const startedAt = Date.now()
      const timing = {}
      let presence = 'composing'
      const sendPresence = () => { if (showPresence) void currentSocket.sendPresenceUpdate(presence, remoteJid).catch(() => {}) }
      sendPresence()
      const presenceTimer = showPresence ? setInterval(sendPresence, 8000) : null
      presenceTimer?.unref?.()
      let text = ''
      let voiceNote = null
      let stickerBuffer = null
      let fromChat = false
      let heardVoice = false
      try {
        if (summaryRequest) {
          text = formatSummaryReply(await chatbotService.summarizeGroup({ jid: remoteJid, hours: summaryRequest.hours }))
        } else if (speaker.available && !hasMedia && wantsSpeech(messageText)) {
          // Reads out the message being replied to, otherwise the bot's last reply. No chat-model call.
          const source = trigger.quotedText || chatbotService.lastReply(sessionId + ':' + remoteJid)
          if (!source) text = 'Reply to the message you want me to say out loud, or ask me something first.'
          else {
            try {
              presence = 'recording'
              sendPresence()
              voiceNote = await speaker.speak(source)
            } catch (error) {
              logger.warn({ event: 'chatbot.tts-failed', status: error?.status, error: String(error?.message || error) })
              text = error?.status === 422 ? 'I couldn’t read that out loud.' : 'I couldn’t make a voice note right now.'
            }
          }
        } else {
          // Who was tagged, who is being replied to, and who is speaking: show names, not numbers.
          const info = messageContextInfo(message.message) || {}
          const botKeys = new Set(botIds.map(personKeyFrom).filter(Boolean))
          const mentioned = (Array.isArray(info.mentionedJid) ? info.mentionedJid : []).map(personKeyFrom).filter(id => id && !botKeys.has(id))
          const quotedKey = personKeyFrom(info.participant)
          const quotedAuthorKey = quotedKey && !botKeys.has(quotedKey) ? quotedKey : ''
          const personKey = personKeyFrom(senderJid)
          const namesStart = Date.now()
          const names = await resolveDisplayNames([...mentioned, quotedAuthorKey, personKey])
          timing.namesMs = Date.now() - namesStart
          // Photo or voice note in this message (or the one being replied to): download it and, for a
          // voice note, transcribe it. A plain "transcribe this" is answered with the transcript itself.
          const mediaStart = Date.now()
          const media = hasMedia ? await mediaInput.prepare({ message, sock: currentSocket }) : { images: [], voiceText: '', notice: '' }
          timing.mediaMs = Date.now() - mediaStart
          const usable = media.images.length > 0 || Boolean(media.voiceText)
          if (media.voiceText && wantsTranscriptOnly(messageText)) {
            text = '🎙️ *Transcript*\n' + media.voiceText
          } else if (!usable && media.notice && (!messageText || wordCount(messageText) <= 8)) {
            text = media.notice
          } else {
            heardVoice = Boolean(media.voiceText)
            const modelStart = Date.now()
            text = await chatbotService.respond({
              chatKey: sessionId + ':' + remoteJid,
              reason: trigger.reason,
              speaker: names.get(personKey) || String(message.pushName || '').trim(),
              mentionNames: Object.fromEntries(names),
              quotedAuthor: names.get(quotedAuthorKey) || '',
              quotedAuthorKey,
              quotedFromBot: Boolean(trigger.quotedFromBot),
              onSticker: buffer => { stickerBuffer = buffer },
              personKey,
              chatLabel: isGroup ? groupLabel(sessionId, remoteJid) : '',
              isGroup,
              text: messageText,
              quotedText: trigger.quotedText,
              botIds,
              images: media.images,
              voiceText: media.voiceText,
              mediaNote: usable ? '' : media.notice,
            })
            timing.replyMs = Date.now() - modelStart
            fromChat = Boolean(text)
          }
        }
      } catch {
        // Already logged by the service. Only an explicit address gets an apology; a name match might
        // be a false alarm and should stay quiet.
        if (trigger.reason !== 'name' || summaryRequest) text = 'Sorry, I could not answer that right now. Please try again in a moment.'
      }
      // Now and then the reply goes out as a voice note instead of text (more often after a voice note).
      if (fromChat && !voiceNote && speaker.available && wantsRandomVoice(text, heardVoice)) {
        presence = 'recording'
        sendPresence()
        const ttsStart = Date.now()
        try { voiceNote = await speaker.speak(text) } catch { /* the text reply still goes out */ }
        timing.ttsMs = Date.now() - ttsStart
      }
      try {
        if (voiceNote) {
          const sent = await currentSocket.sendMessage(remoteJid, { audio: voiceNote.buffer, mimetype: voiceNote.mimeType, ptt: true }, { quoted: message })
          if (sent?.key?.id) persistChatMessageInBackground({ sessionId, message: sent, socket: currentSocket, origin: 'bot' })
        } else if (text) {
          const sent = await currentSocket.sendMessage(remoteJid, { text }, { quoted: message })
          if (sent?.key?.id) persistChatMessageInBackground({ sessionId, message: sent, socket: currentSocket, origin: 'bot' })
        }
        if (stickerBuffer && (voiceNote || text)) {
          const sentSticker = await currentSocket.sendMessage(remoteJid, { sticker: stickerBuffer })
          if (sentSticker?.key?.id) persistChatMessageInBackground({ sessionId, message: sentSticker, socket: currentSocket, origin: 'bot' })
        }
      } catch (error) {
        logger.warn({ event: 'chatbot.send-failed', error: String(error?.message || error) })
      } finally {
        if (presenceTimer) clearInterval(presenceTimer)
        const record = { reason: trigger.reason, ...timing, totalMs: Date.now() - startedAt, voice: Boolean(voiceNote), sticker: Boolean(stickerBuffer) }
        logger.info({ event: 'chatbot.timing', ...record })
        recentTimings.push(record)
        if (recentTimings.length > 8) recentTimings.shift()
        if (showPresence) void currentSocket.sendPresenceUpdate('paused', remoteJid).catch(() => {})
      }
    })()
  }

  async function handleLiveAutomation({ sessionId, currentSocket, message, messageText,
    parsedCommand, prefix, receivedAt, remoteJid, firstConversationPromise = Promise.resolve(false),
    chatPersistencePromise = Promise.resolve(null) }) {
    const handlerStartedAt = Date.now()
    const rawSenderJid = String(message.key?.participant || remoteJid)
    const senderAlternateJid = String(remoteJid.endsWith('@g.us')
      ? (message.key?.participantAlt || '')
      : (message.key?.remoteJidAlt || ''))
    // Prefer the phone-number identity paired by Baileys when WhatsApp uses
    // LIDs. This is used for allow-list, owner and rate-limit checks only;
    // outgoing replies use the original remoteJid.
    const senderJid = senderNumberFromJid(rawSenderJid)
      ? rawSenderJid
      : (senderNumberFromJid(senderAlternateJid) ? senderAlternateJid : rawSenderJid)
    let registry
    let isPublicOwner = false
    let privateControl = false
    let allowedForAutomation = false
    let canChat = false

    // One canonical evaluation per inbound message. Identity proof comes only
    // from verified transport metadata; the privilege flags below are derived
    // here by the evaluator and nowhere else.
    const authorizationProof = {
      source: 'direct',
      sessionId,
      ownerConfig: ctx.ownerConfig,
      message,
      remoteJid,
      remoteJidAlt: message.key?.remoteJidAlt,
      senderJid,
      participantJid: rawSenderJid,
      participantAltJid: senderAlternateJid,
      ownJid: currentSocket.user?.id || '',
      ownLid: currentSocket.user?.lid || '',
    }
    const privileges = resolveExecutionAuthorization(authorizationProof)

    if (sessionId === 'private') {
      if (!isPrivateVisibleChatJid(remoteJid)) return
      // Chat history is persisted independently of command execution.
      if (!privileges.privateControl) return
      if (!parsedCommand) return
      privateControl = privileges.privateControl
      allowedForAutomation = true
      registry = ctx.privateCommandRegistry
    } else if (sessionId === 'public') {
      if (message.key.fromMe === true || !isPrivateVisibleChatJid(remoteJid)) return
      // Public commands are open to valid WhatsApp senders in direct chats and in groups.
      // Visual workflows can still be limited per chat through their configured chat scope.
      const allowedToUseCommands = privileges.canRunPublicCommands
      const allowedVisualSender = privileges.allowedPublicSender
      // The store establishes conversation creation atomically with insertion.
      if (ctx.studioSettings.public.autoRead) void currentSocket.readMessages([message.key]).catch(() => {})
      if (!allowedVisualSender) return
      if (allowedToUseCommands && !remoteJid.endsWith('@g.us') && ctx.studioSettings.public.welcomeMessage) {
        void Promise.resolve(firstConversationPromise).then(async firstConversationMessage => {
          if (!firstConversationMessage || currentSocket !== ctx.accountRuntime.get(sessionId).socket) return
          const welcome = await currentSocket.sendMessage(remoteJid, { text: ctx.studioSettings.public.welcomeMessage })
          if (welcome?.key?.id) persistChatMessageInBackground({ sessionId, message: welcome, socket: currentSocket, origin: 'bot' })
        }).catch(error => logger.warn({
          event: 'chat.welcome.send-failed',
          account: sessionId,
          error: String(error?.message || error),
        }))
      }
      allowedForAutomation = true
      canChat = allowedToUseCommands
      if (allowedToUseCommands) registry = ctx.publicCommandRegistry
      isPublicOwner = privileges.isPublicOwner
    } else {
      return
    }

    if (sessionId === 'public') {
      if (remoteJid.endsWith('@g.us')) {
        const policy = groupStore.getSettings(remoteJid)
        if (groupMessageNeedsModeration(policy, message, messageText)) {
          const moderationContext = createGroupContext({
            sock: currentSocket,
            message,
            remoteJid,
            senderIds: [rawSenderJid, senderAlternateJid, senderJid, message.key?.participantAlt],
            store: groupStore,
            send: (content, options) => currentSocket.sendMessage(remoteJid, content, options),
          })
          try {
            const [senderIsAdmin, botIsAdmin] = await Promise.all([
              moderationContext.senderIsGroupAdmin(),
              moderationContext.botIsGroupAdmin(),
            ])
            const result = await enforceGroupMessage({
              message,
              text: messageText,
              policy,
              senderIdentity: senderJid !== remoteJid ? senderJid : '',
              senderIsAdmin,
              botIsAdmin,
              deleteMessage: () => moderationContext.deleteIncomingMessage(),
              record: (event, data) => logger.info({ event, account: sessionId, ...data }),
            })
            if (result.handled) return
          } catch (error) {
            logger.warn({
              event: 'group.moderation.failed',
              account: sessionId,
              group: remoteJid,
              error: String(error?.message || error).slice(0, 240),
            })
          }
        }
      }
      recordGroupText({ message, jid: remoteJid, messageText, parsedCommand })
    }

    const visualWorkflowSocket = {
      sendMessage: async (...args) => {
        const sent = await currentSocket.sendMessage(...args)
        if (sent?.key?.id) persistChatMessageInBackground({ sessionId, message: sent, socket: currentSocket, origin: 'bot' })
        return sent
      },
    }
    for (const method of [
      'groupMetadata',
      'groupUpdateSubject',
      'groupUpdateDescription',
      'groupParticipantsUpdate',
      'groupSettingUpdate',
      'updateBlockStatus',
      'updateProfileName',
      'updateProfileStatus',
      'newsletterCreate',
      'newsletterFollow',
      'newsletterUnfollow',
    ]) {
      if (typeof currentSocket[method] === 'function') {
        visualWorkflowSocket[method] = (...args) => currentSocket[method](...args)
      }
    }

    const workflowContext = {
      ownJid: currentSocket.user?.id,
      ownLid: currentSocket.user?.lid,
      downloadMedia: raw => ctx.downloadRawMedia(raw, currentSocket),
      sessionId,
      privateControl,
      isPublicOwner,
      allowedPublicSender: sessionId === 'public' && allowedForAutomation,
      socket: visualWorkflowSocket,
      message,
      messageText,
      idempotencyKey: createHash('sha256').update(JSON.stringify([sessionId, remoteJid, message.key.id])).digest('hex'),
      sender: senderJid,
      senderJid,
      isGroupChat: remoteJid.endsWith('@g.us'),
      remoteJid,
      commandName: '',
      rawArgs: '',
      args: [],
    }

    // Message Received workflows run only after the same account-specific
    // authorization gates used by the existing command dispatcher. They run in
    // the background with a hard timeout so a slow workflow can never hold up
    // command replies such as !ping.
    if (allowedForAutomation && sessionId === 'public' &&
        allowCommand('visual-message:' + (senderJid || remoteJid))) {
      runMessageWorkflowsInBackground(sessionId, workflowContext)
    }

    // A voice note or photo has no text, but may still be addressed to the bot (a reply to it, or a DM).
    if (!messageText && !(canChat && chatbotService.mediaEnabled && mediaInput.hasMedia(message))) return
    if (!parsedCommand) {
      // Not a command: the chatbot answers only when addressed (reply, @mention or name).
      if (canChat) startChatbotReply({ sessionId, currentSocket, message, messageText, remoteJid, senderJid })
      return
    }
    const visualWorkflows = visualCommandStore.findCommand(sessionId, parsedCommand.name)
    if (!visualWorkflows.length && !registry?.commands?.has(parsedCommand.name)) return
    if (!allowCommand(sessionId + ':' + (sessionId === 'private'
      ? ctx.ownerConfig.privateOwnerNumber
      : senderNumberFromJid(senderJid) || senderJid))) return

    const command = parsedCommand.name.slice(0, 40)
    if (visualWorkflows.length) {
      persistCommandOutcomeInBackground(sessionId, remoteJid, message.key.id, 'pending', chatPersistencePromise)
      let commandSucceeded = true
      for (const workflow of visualWorkflows) {
        try {
          const result = await executeVisualWorkflow(workflow, {
            store: visualCommandStore,
            ...ctx.workflowServices,
            runEngine: runStoredEngine,
            deduplicate: true,
            signal: AbortSignal.timeout(MESSAGE_WORKFLOW_TIMEOUT_MS),
            context: {
              ...workflowContext,
              commandName: parsedCommand.name,
              rawArgs: parsedCommand.rawArgs,
              args: parsedCommand.args,
            },
          })
          if (!result.ok) {
            commandSucceeded = false
            logger.warn({ event: 'visual-workflow.failed', workflowId: workflow.id, account: sessionId, command, error: result.error })
            publishStudioEvent('visual-workflow.failed', { workflowId: workflow.id, account: sessionId, command, error: result.error })
          } else {
            publishStudioEvent('visual-workflow.completed', { workflowId: workflow.id, account: sessionId, command })
          }
        } catch (error) {
          commandSucceeded = false
          logger.warn({ event: 'visual-workflow.failed', workflowId: workflow.id, account: sessionId, command, error: String(error?.message || error) })
        }
      }
      persistCommandOutcomeInBackground(sessionId, remoteJid, message.key.id, commandSucceeded ? 'succeeded' : 'failed', chatPersistencePromise)
      publishStudioEvent('whatsapp.command.received', { sessionId, scope: sessionId, command, visual: true })
      return
    }
    if (!registry?.commands?.has(parsedCommand.name)) return
    const commandStartedAt = Date.now()
    logger.info({ event: 'command.start', sessionId, command, sinceReceivedMs: commandStartedAt - receivedAt, sinceHandlerStartMs: commandStartedAt - handlerStartedAt })
    persistCommandOutcomeInBackground(sessionId, remoteJid, message.key.id, 'pending', chatPersistencePromise)

    const commandSignal = AbortSignal.timeout(MESSAGE_WORKFLOW_TIMEOUT_MS)
    let replied = false
    try {
      const handled = await dispatchCommand({
        registry,
        parsed: parsedCommand,
        prefix,
        auth: authorizationProof,
        onDenied: denied => logger.warn({
          event: 'command.denied', sessionId, command, reason: denied.reason, policyVersion: denied.policyVersion,
        }),
        context: {
          signal: commandSignal,
          // Raw WhatsApp message and socket, so media commands can read replied-to media and send files.
          message,
          account: { sock: currentSocket },
          senderJid,
          ai: sessionId === 'private' ? privateAiContext : publicAiContext,
          // Display names for commands: the sender's, and anyone else by number/LID/JID ('' when unknown).
          senderName: String(message.pushName || '').trim(),
          nameOf: async value => (await resolveDisplayNames([value])).get(personKeyFrom(value)) || '',
          ...createGroupContext({
            sock: currentSocket,
            message,
            remoteJid,
            senderIds: [rawSenderJid, senderAlternateJid, senderJid, message.key?.participant, message.key?.participantAlt],
            store: groupStore,
            resolveName: parts => resolveDisplayNames(parts),
            onReplied: () => { replied = true },
            send: async (content, options) => {
              const sent = await currentSocket.sendMessage(remoteJid, content, options)
              if (sent?.key?.id) persistChatMessageInBackground({ sessionId, message: sent, socket: currentSocket, origin: 'bot' })
              return sent
            },
          }),
          reply: async value => {
            commandSignal.throwIfAborted()
            if (ctx.studioSettings[sessionId].showTyping) void currentSocket.sendPresenceUpdate('composing', remoteJid).catch(() => {})
            try {
              const sent = await currentSocket.sendMessage(remoteJid, { text: String(value) }, { quoted: message })
              if (!sent?.key?.id) throw new Error('WhatsApp response did not include a message key.')
              replied = true
              logger.info({ event: 'command.reply-timing', sessionId, command, sinceReceivedMs: Date.now() - receivedAt, sinceHandlerStartMs: Date.now() - handlerStartedAt, sinceCommandStartMs: Date.now() - commandStartedAt })
              persistChatMessageInBackground({ sessionId, message: sent, socket: currentSocket, origin: 'bot' })
              return sent
            } finally {
              if (ctx.studioSettings[sessionId].showTyping) void currentSocket.sendPresenceUpdate('paused', remoteJid).catch(() => {})
            }
          },
        },
      })
      commandSignal.throwIfAborted()
      if (!handled) { persistCommandOutcomeInBackground(sessionId, remoteJid, message.key.id, 'failed', chatPersistencePromise); return }
      persistCommandOutcomeInBackground(sessionId, remoteJid, message.key.id, 'succeeded', chatPersistencePromise)
      publishStudioEvent('whatsapp.command.received', { sessionId, scope: sessionId, command })
      publishStudioEvent('whatsapp.command.replied', { sessionId, scope: sessionId, command })
    } catch (error) {
      persistCommandOutcomeInBackground(sessionId, remoteJid, message.key.id, 'failed', chatPersistencePromise)
      const timedOut = commandSignal.aborted || error?.name === 'TimeoutError'
      const detail = String(error?.message || error).replace(/\s+/g, ' ').slice(0, 300)
      logger.warn({
        event: 'message.command-failed', sessionId, command, timedOut, replied, durationMs: Date.now() - commandStartedAt, error: detail,
        stack: String(error?.stack || '').split('\n').slice(1, 4).map(line => line.trim()).join(' | ').slice(0, 400),
      })
      // Tell the sender something went wrong, unless the command already answered. Only the verified
      // owner's private chat sees the error text; everyone else gets a generic message.
      if (!replied) {
        const text = sessionId === 'private'
          ? '⚠️ ' + prefix + parsedCommand.name + (timedOut ? ' took too long and was stopped.' : ' failed: ' + (detail.slice(0, 200) || 'unknown error'))
          : (timedOut ? 'Sorry, that took too long. Please try again.' : 'Sorry, that command ran into a problem. Please try again later.')
        try {
          const sent = await currentSocket.sendMessage(remoteJid, { text }, { quoted: message })
          if (sent?.key?.id) persistChatMessageInBackground({ sessionId, message: sent, socket: currentSocket, origin: 'bot' })
        } catch { /* the failure notice is best effort */ }
      }
    }
  }

  return { SAVE_HISTORY, currentPollActorKey, findPollUpdate, handleMessages, historyPersistence, persistHistoryInBackground, resolveDisplayNames, whatsappDiscovery }
}
