import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRuntimeMetrics } from '../lib/runtime/runtime-metrics.js'
import express from 'express'
import { WebSocket, WebSocketServer } from 'ws'
import makeWASocket, { Browsers, DisconnectReason, useMultiFileAuthState, WAMessageStubType, downloadMediaMessage } from '@itsliaaa/baileys'
import { isPrivateVisibleChatJid, senderNumberFromJid } from './policy.js'
import { scheduledDestinationError } from './schedule-destination.js'
import { createAccountRuntime } from './account-runtime.js'
import { normalizeReceiptStatus } from '../lib/whatsapp/whatsapp-contract.js'
import { loadCommandRegistry, commandDirectorySignature } from './command-registry.js'
import { resolveExecutionAuthorization } from './authorization.js'
import { loadOwnerConfig } from './owner-config.js'
import { resourceProfile } from '../lib/runtime/resource-profile.js'
import { createAutomationQueue } from './automation-queue.js'
import { createChatStore } from './chat-store.js'
import { createMessageDedupeStore } from './message-dedupe-store.js'
import { createEngineStore } from './engine-store.js'
import { createServerNodePackStore } from './node-pack-store.js'
import { createSavedContentStore } from './saved-content-store.js'
import { createNodeUpdateService } from './node-updates.js'
import { PROVIDER_VERSION } from './whatsapp-capabilities.js'
import { registerNodePlatformRoutes } from './routes/node-platform.js'
import { createSchedulerStore } from './scheduler-store.js'
import { createSchedulerRunner } from './scheduler-runner.js'
import { createEngineRunner } from './engine-invocation.js'
import { loadStudioSettings, envView } from './studio-settings.js'
import { discoverEnvironmentRows } from '../lib/env/environment-discovery.js'
import { createActivityStore } from './activity-store.js'
import { createGroupStore } from '../lib/group/group-store.js'
import { createChatbotService } from '../lib/chatbot/chatbot-service.js'
import { createAiSwitch } from '../lib/chatbot/ai-switch.js'
import { createGroupLog } from '../lib/group/group-log.js'
import { createTranscriber } from '../lib/chatbot/transcribe.js'
import { createMediaInput } from '../lib/chatbot/media-input.js'
import { createSpeaker } from '../lib/chatbot/speech.js'
import { createAiReplyService } from './ai-reply.js'
import { createVisualCommandStore, executeVisualWorkflow, registerEngineNode, unregisterEngineNode, setEngineNodeEnabled, workflowsUsingEngine } from './visual-command-builder.js'


import { SOURCE_ROOT, HOST, PORT, DATA_DIR, AUTH_DIR, PRIVATE_AUTH_DIR, OWNER_CONFIG_FILE, ADMIN_AUTH_FILE, ADMIN_TOKEN, WHATSAPP_CONNECT_TIMEOUT_MS, WHATSAPP_HTTPS_AGENT, LEGACY_PRIVATE_OWNER_NUMBER, LEGACY_PUBLIC_OWNER_NUMBER, LEGACY_PUBLIC_BOT_NUMBER, UPDATE_DIR, UPLOADS_DIR, logger } from './config.js'
import { createAdminAuth } from './admin-auth.js'
import { createUpdateService } from './update-service.js'
import { createInboundMessages } from './inbound-messages.js'
import { registerHealthRoutes } from './routes/health.js'
import { registerAuthRoutes } from './routes/auth.js'
import { registerAutomationRoutes } from './routes/automation.js'
import { registerAccountRoutes } from './routes/accounts.js'
import { registerUpdateRoutes } from './routes/updates.js'
import { registerGitHubSourceRoutes } from './routes/github-source.js'
import { registerSystemManagementRoutes } from './routes/system-management.js'
import { registerSettingsRoutes } from './routes/settings.js'
import { registerChatRoutes } from './routes/chats.js'
import { registerChatDetailRoutes } from './routes/chat-details.js'
import { registerChatMessageRoutes } from './routes/chat-messages.js'
import { registerInsightRoutes } from './routes/insights.js'
import { registerFileRoutes } from './routes/files.js'

// Prefixes are editable in the Studio; always read the live setting.
const commandPrefixFor = accountId => String(studioSettings?.[accountId]?.prefix || (accountId === 'private' ? '.' : '!'))
const aiReplyService = createAiReplyService({ env: process.env })
// Owner on/off switch for the AI (set with the private `.ai` command). Switching a group (or all
// groups) off also deletes the group text saved for summaries.
const GROUP_LOG_HOURS = Math.min(168, Math.max(1, Math.floor(Number(process.env.CHATBOT_GROUP_LOG_HOURS)) || 48))
const GROUP_LOG_ENABLED = !['0', 'false', 'off', 'no'].includes(String(process.env.CHATBOT_GROUP_LOG ?? 'true').trim().toLowerCase())
const VIEW_ONCE_RESEND_ENABLED = String(process.env.AHARANE_VIEW_ONCE_RESEND_ENABLED ?? 'true').trim().toLowerCase() === 'true'
const groupLog = createGroupLog({ dataDir: DATA_DIR, maxAgeMs: GROUP_LOG_HOURS * 3_600_000 })
const aiSwitch = createAiSwitch({
  dataDir: DATA_DIR,
  onChange: ({ target, on, jid }) => {
    if (on) return
    if (target === 'group') groupLog.forget(jid)
    else if (target === 'groups' || target === 'all') groupLog.clear()
  },
})
const chatbotService = createChatbotService({ env: process.env, logger, dataDir: DATA_DIR, stickerDirs: [join(DATA_DIR, 'stickers'), join(SOURCE_ROOT, 'assets', 'stickers')], groupLog, isAllowedHere: args => aiSwitch.allowed(args), resolveNames: parts => resolveDisplayNames(parts) })
// Photos (read by DeepSeek) and voice notes (transcribed by Groq Whisper) - used only when the bot is addressed.
const mediaInput = createMediaInput({ env: process.env, transcriber: createTranscriber({ env: process.env }), logger })
// "Tilly, say it": DeepSeek text-to-speech sent back as a WhatsApp voice note.
const speaker = createSpeaker({ env: process.env })
logger.info({ event: 'chatbot.config', enabled: chatbotService.enabled, model: chatbotService.config.model, thinking: chatbotService.config.thinking, persona: chatbotService.persona.source, directChatAlways: chatbotService.directChatAlways })

if (HOST !== '127.0.0.1') {
  throw new Error('AHARANE_HOST must remain bound to 127.0.0.1')
}
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  throw new Error('AHARANE_PORT must be a valid TCP port')
}
if (ADMIN_TOKEN.length < 32) {
  throw new Error('AHARANE_ADMIN_TOKEN must contain at least 32 characters')
}

await mkdir(DATA_DIR, { recursive: true, mode: 0o700 })
await mkdir(AUTH_DIR, { recursive: true, mode: 0o700 })
await mkdir(PRIVATE_AUTH_DIR, { recursive: true, mode: 0o700 })
await mkdir(UPDATE_DIR, { recursive: true, mode: 0o700 })
await mkdir(UPLOADS_DIR, { recursive: true, mode: 0o700 })

let ownerConfig = await loadOwnerConfig(OWNER_CONFIG_FILE, {
  privateOwnerNumber: LEGACY_PRIVATE_OWNER_NUMBER,
  publicOwnerNumber: LEGACY_PUBLIC_OWNER_NUMBER,
  publicBotNumber: LEGACY_PUBLIC_BOT_NUMBER,
})
const retentionDays = key => { const n = Number(process.env[key]); return Number.isFinite(n) && n > 0 ? n : 0 }
const RETAIN_MEDIA_MS = retentionDays('AHARANE_MEDIA_RETAIN_DAYS') * 86_400_000
const RETAIN_HISTORY_MS = retentionDays('AHARANE_HISTORY_RETAIN_DAYS') * 86_400_000
const RETAIN_MEDIA_BUDGET = Math.round(retentionDays('AHARANE_MEDIA_STORE_MAX_GB') * 1024 ** 3)
const RETAIN_KEEP_JIDS = String(process.env.AHARANE_RETAIN_FOREVER || '').split(',').map(value => value.trim()).filter(Boolean)
const RETAIN_BACKUPS = process.env.AHARANE_PRUNE_BACKUPS === undefined || process.env.AHARANE_PRUNE_BACKUPS === '' ? 3 : Math.max(0, Math.min(30, Math.floor(Number(process.env.AHARANE_PRUNE_BACKUPS)) || 0))
const RETAIN_TOMBSTONE_MS = (process.env.AHARANE_TOMBSTONE_RETAIN_DAYS === undefined || process.env.AHARANE_TOMBSTONE_RETAIN_DAYS === '' ? 60 : retentionDays('AHARANE_TOMBSTONE_RETAIN_DAYS')) * 86_400_000
const RETAIN_KEEP_STATS = process.env.AHARANE_KEEP_REPORT_STATS !== 'false'
const RETENTION_ENABLED = Boolean(RETAIN_MEDIA_MS || RETAIN_HISTORY_MS || RETAIN_MEDIA_BUDGET)
const RETENTION_STATUS_FILE = join(DATA_DIR, 'retention-status.json')
let retentionStatus = null
const chatStoreCore = createChatStore({ dataDir: DATA_DIR, logger, onChange: data => publishStudioEvent('chat.changed', data), retention: { historyMs: RETAIN_HISTORY_MS } })
// AHARANE_CHAT_STORAGE=false: do not save message history at all. Commands still work because they read the
// live message (including replied-to media) rather than the saved copy. Contacts, group names and the
// duplicate-command journal are separate and keep working. Studio's chat view will be empty.
const CHAT_STORAGE = !['false', '0', 'no', 'off'].includes(String(process.env.AHARANE_CHAT_STORAGE || '').trim().toLowerCase())
const chatStore = CHAT_STORAGE ? chatStoreCore : {
  ...chatStoreCore,
  recordMessage: async () => undefined,
  recordHistoryMessages: async () => ({ stored: 0 }),
  recordOutgoingMedia: async () => undefined,
  setCommandOutcome: async () => false,
  getMessage: async () => null,
  recentMessageKeys: async () => [],
  updateMessageStatus: async () => false,
  deleteMessage: async () => false,
  markMessageDeletedByOther: async () => false,
  markMessageDeletedRemotely: async () => false,
  markConversationIncomingMessagesDeletedRemotely: async () => false,
}
if (!CHAT_STORAGE) logger.info({ event: 'chat-storage.disabled' })
const messageDedupeStore = createMessageDedupeStore({ dataDir: DATA_DIR, logger })
const activityStore = createActivityStore({ dataDir: DATA_DIR })
const groupStore = createGroupStore({ dataDir: DATA_DIR })
await groupStore.load()
await Promise.all([aiSwitch.load(), groupLog.load(), chatbotService.load()])
const visualCommandStore = createVisualCommandStore(join(DATA_DIR, 'visual-commands.json'))
const engineStore = createEngineStore({ dataDir: DATA_DIR })
const savedContentStore = createSavedContentStore({ dataDir: DATA_DIR })
function readPackageVersion(...segments) {
  try { return JSON.parse(readFileSync(join(SOURCE_ROOT, ...segments, 'package.json'), 'utf8')).version || '' } catch { return '' }
}
const NODE_ENVIRONMENT = {
  providerVersion: PROVIDER_VERSION,
  aharaneVersion: readPackageVersion(),
  baileysVersion: readPackageVersion('node_modules', '@itsliaaa', 'baileys'),
}
const serverNodePackStore = createServerNodePackStore({
  dataDir: DATA_DIR, engineStore, registerEngineNode, unregisterEngineNode, logger,
  requireIntegrity: process.env.AHARANE_NODE_PACK_REQUIRE_INTEGRITY === '1',
  environment: NODE_ENVIRONMENT,
  usageOf: async engineId => workflowsUsingEngine(visualCommandStore.list(), engineId),
})
const nodeUpdateService = createNodeUpdateService({
  packStore: serverNodePackStore, engineStore, environment: NODE_ENVIRONMENT,
  publicKey: process.env.AHARANE_NODE_INDEX_PUBLIC_KEY || '', logger,
})
const schedulerStore = createSchedulerStore(join(DATA_DIR, 'scheduled-workflows.json'))
await Promise.all([chatStore.init(), messageDedupeStore.init(), activityStore.init(), visualCommandStore.init(), engineStore.init(), schedulerStore.init(), savedContentStore.init()])
// Optional retention job. Off unless a retention setting is present. AHARANE_PRUNE_DRY_RUN=true only logs.
let pruneTimer = null
try { retentionStatus = JSON.parse(await readFile(RETENTION_STATUS_FILE, 'utf8')) } catch {}
if (RETENTION_ENABLED) {
  const dryRun = process.env.AHARANE_PRUNE_DRY_RUN === 'true'
  const runPrune = async () => {
    const accounts = {}
    for (const account of ['private', 'public']) {
      try {
        const result = await chatStore.pruneOlderThan(account, {
          mediaMs: RETAIN_MEDIA_MS, historyMs: RETAIN_HISTORY_MS, mediaBudgetBytes: RETAIN_MEDIA_BUDGET, keepJids: RETAIN_KEEP_JIDS,
          keepStats: RETAIN_KEEP_STATS, backups: RETAIN_BACKUPS, tombstoneMs: RETAIN_TOMBSTONE_MS, dryRun,
        })
        accounts[account] = result
        if (Object.values(result).some(value => typeof value === 'number' && value > 0)) logger.info({ event: 'chat-retention.pruned', ...result })
      } catch (error) {
        accounts[account] = { error: String(error?.message || error) }
        logger.warn({ event: 'chat-retention.failed', accountId: account, error: String(error?.message || error) })
      }
    }
    retentionStatus = { at: Date.now(), dryRun, accounts }
    await writeFile(RETENTION_STATUS_FILE, JSON.stringify(retentionStatus), { mode: 0o600 }).catch(() => {})
    pruneTimer = setTimeout(runPrune, 6 * 3_600_000)
    pruneTimer.unref?.()
  }
  pruneTimer = setTimeout(runPrune, 5 * 60_000)
  pruneTimer.unref?.()
}
// The first rollout seeds the independent automation dedupe journal from
// existing chat history, preventing a reconnect from replaying pre-upgrade
// messages as fresh commands. This migration runs once and is never on the
// live message-processing path.
if (await messageDedupeStore.needsHistorySeed()) {
  try {
    for (const account of ['private', 'public']) {
      const identities = await chatStore.recentMessageKeys(account, 50_000)
      await messageDedupeStore.seed(account, identities)
    }
    if (!await messageDedupeStore.completeHistorySeed()) {
      logger.warn({ event: 'automation.dedupe.history-seed-incomplete' })
    }
  } catch (error) {
    // Existing chat history is an optional migration source. A read failure
    // must never prevent the independent WhatsApp command runtime from starting.
    logger.warn({ event: 'automation.dedupe.history-seed-unavailable', error: String(error?.message || error) })
  }
}
await serverNodePackStore.init()
for (const engine of await engineStore.list()) registerEngineNode(engine)
for (const id of await serverNodePackStore.disabledNodes()) setEngineNodeEnabled(id, false)
try {
  const nodePackReport = await serverNodePackStore.reload()
  if (nodePackReport.errors.length) logger.warn({ event: 'node-pack.startup-errors', count: nodePackReport.errors.length })
} catch (error) {
  // Pack loading is optional: a broken pack must not stop WhatsApp pairing or the Studio.
  logger.warn({ event: 'node-pack.startup-unavailable', error: String(error?.message || error).slice(0, 240) })
}
for (const id of await serverNodePackStore.disabledNodes()) setEngineNodeEnabled(id, false)

// Workflows and the Scheduler reach the sandbox only through invokeEngine (via this runner). A
// pinned revision runs exactly that saved snapshot; otherwise the latest saved Engine runs and its
// revision is recorded in the result.
const runStoredEngine = createEngineRunner({ store: engineStore, logger, isEnabled: id => serverNodePackStore.isEnabled(id) })

/** Services every workflow run may use through the capability broker. Never exposes a socket or credentials. */
const workflowServices = {
  saved: savedContentStore,
  resolveNames: (account, jids) => chatStore.resolveNames(account, jids),
}
const MEDIA_DOWNLOAD_LIMIT = 16 * 1024 * 1024
/** Downloads one message's media into memory with a hard size cap. View Once is refused earlier by the broker. */
async function downloadRawMedia(raw, socket) {
  const stream = await retrieveMedia(raw, socket)
  const chunks = []
  let total = 0
  for await (const chunk of stream) {
    total += chunk.length
    if (total > MEDIA_DOWNLOAD_LIMIT) { stream.destroy?.(); throw new Error('That media exceeds the 16 MiB workflow limit.') }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

async function executeScheduledWorkflow(schedule) {
  const workflow = visualCommandStore.get(schedule.workflowId)
  if (!workflow || !workflow.enabled) throw new Error('The scheduled command is missing or disabled.')
  const trigger = workflow.nodes.find(node => node.type === 'trigger.command')
  if (!trigger) throw new Error('Only saved command-trigger workflows can be scheduled.')
  const destinationError = scheduledDestinationError(workflow, schedule.destinationJid, ownerConfig)
  if (destinationError) throw new Error(destinationError)

  const session = accountRuntime?.get(schedule.account)
  if (!session || session.state !== 'connected' || !session.socket) {
    throw new Error('The ' + schedule.account + ' WhatsApp session is not connected. This occurrence was recorded as failed and will not be replayed.')
  }
  const currentSocket = session.socket
  const destinationJid = schedule.destinationJid
  // Re-evaluate owner privilege now; an approval from when the schedule was
  // created is never trusted after the owner configuration or session changed.
  const privileges = resolveExecutionAuthorization({
    source: 'scheduler',
    sessionId: schedule.account,
    ownerConfig,
    ownJid: currentSocket.user?.id || '',
  })
  if (schedule.account === 'private' && !privileges.privateControl) {
    throw new Error('Scheduled run denied by owner policy (' + privileges.decisions.privateControl.reason + '). This occurrence was recorded as failed and will not be replayed.')
  }
  const ownerNumber = schedule.account === 'private'
    ? ownerConfig.privateOwnerNumber
    : ownerConfig.publicOwnerNumber
  const senderJid = String(ownerNumber || '').replace(/\\D/g, '') + '@s.whatsapp.net'
  const visualWorkflowSocket = {
    sendMessage: async (...args) => {
      const sent = await currentSocket.sendMessage(...args)
      if (sent?.key?.id) await chatStore.recordMessage({ sessionId: schedule.account, message: sent, socket: currentSocket, origin: 'bot' })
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

  const prefix = commandPrefixFor(schedule.account)
  const commandName = String(trigger.config.command || '')
  const messageText = prefix + commandName + ' scheduled'
  const message = {
    key: {
      id: 'aharane-scheduled-' + String(schedule.claimedRunId).replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 120),
      remoteJid: destinationJid,
      fromMe: true,
      ...(destinationJid.endsWith('@g.us') ? { participant: currentSocket.user?.id || senderJid } : {}),
    },
    message: { conversation: messageText },
  }
  const result = await executeVisualWorkflow(workflow, {
    store: visualCommandStore,
    ...workflowServices,
    runEngine: runStoredEngine,
    context: {
      ownJid: currentSocket.user?.id,
      ownLid: currentSocket.user?.lid,
      downloadMedia: raw => downloadRawMedia(raw, currentSocket),
      sessionId: schedule.account,
      privateControl: privileges.privateControl,
      isPublicOwner: privileges.isPublicOwner,
      allowedPublicSender: privileges.allowedPublicSender,
      socket: visualWorkflowSocket,
      message,
      messageText,
      sender: senderJid,
      senderJid,
      isGroupChat: destinationJid.endsWith('@g.us'),
      remoteJid: destinationJid,
      commandName,
      rawArgs: '',
      args: [],
      scheduledExecution: true,
      scheduleId: schedule.id,
      scheduleRunId: schedule.claimedRunId,
    },
  })
  if (!result.ok) throw new Error(result.error || 'Scheduled workflow failed.')
  return {
    ok: true,
    summary: 'Scheduled command .' .replace('.', prefix) + commandName + ' completed.',
    trace: result.trace,
  }
}
const SETTINGS_FILE = join(DATA_DIR, 'studio-settings.json')
const CHAT_WALLPAPER_FILE = join(DATA_DIR, 'chat-wallpaper')
let studioSettings = await loadStudioSettings(SETTINGS_FILE)
logger.info({ event: 'command.prefixes', private: commandPrefixFor('private'), public: commandPrefixFor('public') })
let accountRuntime = null
let publicCommandRegistry = null
let privateCommandRegistry = null
let updateInProgress = false
let shuttingDown = false
let sourceMutationTail = Promise.resolve()

const automationQueue = createAutomationQueue({
  onError: account => logger.warn({ event: 'automation.failed', account }),
})
const uploadProfile = resourceProfile()
const activeUploads = { private: 0, public: 0 }
function admitUpload(req, res, next) {
  const account = req.params.accountId
  if (!Object.hasOwn(activeUploads, account)) return res.status(400).json({ ok: false, error: 'Invalid account.' })
  if (activeUploads[account] >= uploadProfile.mediaConcurrency) {
    return res.set('Retry-After', '1').status(429).json({ ok: false, error: 'Attachment processing is busy. Retry shortly.' })
  }
  activeUploads[account]++
  let released = false
  const release = () => {
    if (released) return
    released = true
    activeUploads[account]--
  }
  // A disconnect during decoding or transmission must not release the slot
  // until the handler's work ends. Before parsing completes, close frees it.
  res.locals.releaseUpload = release
  res.once('close', () => { if (!res.locals.uploadRunning) release() })
  res.once('finish', release)
  next()
}
const triggerQueue = createAutomationQueue({
  onError: account => logger.warn({ event: 'visual-workflow.failed', account }),
})
const commandTimes = new Map()
const metrics = createRuntimeMetrics()
const studioClients = new Set()
let studioEventSequence = 0

function retrieveMedia(message, socket) {
  return downloadMediaMessage(message, 'stream', {}, {
    logger: logger.child({}, { level: 'silent' }),
    reuploadRequest: socket.updateMediaMessage,
  })
}

function studioRuntimeSnapshot() {
  const runtime = accountRuntime?.snapshot() || {
    state: 'starting',
    connected: false,
    registered: false,
    reconnectAttempts: 0,
    lastConnectedAt: null,
    accounts: {},
  }
  return {
    ...runtime,
    groupsEnabled: false,
    ownerIdentities: {
      ownerConfigured: Boolean(ownerConfig?.ownerNumber || ownerConfig?.privateOwnerNumber),
      privateOwnerConfigured: Boolean(ownerConfig?.ownerNumber || ownerConfig?.privateOwnerNumber),
      publicOwnerConfigured: Boolean(ownerConfig?.ownerNumber || ownerConfig?.publicOwnerNumber),
    },
  }
}

function publishStudioEvent(type, data = {}) {
  if (type !== 'chat.changed') void activityStore.append({ level: type.includes('failed') || type.includes('error') ? 'error' : 'info', source: 'runtime', message: type, details: data }).catch(() => {})
  const event = {
    id: ++studioEventSequence,
    type,
    at: new Date().toISOString(),
    data,
  }
  const payload = JSON.stringify(event)
  for (const client of studioClients) {
    if (client.readyState === WebSocket.OPEN) {
      if (client.bufferedAmount > 1024 * 1024) { metrics.slowClient(); client.close(1013, 'Resynchronise'); continue }
      try { client.send(payload) } catch {}
    }
  }
}


// Shared runtime handed to the modules below. Getters keep reads live, so a module always sees the
// current value of anything reassigned later (settings, registries, the account runtime).
const ctx = {
  get savedContentStore() { return savedContentStore },
  get nodeUpdateService() { return nodeUpdateService },
  get workflowServices() { return workflowServices },
  get downloadRawMedia() { return downloadRawMedia },
  get NODE_ENVIRONMENT() { return NODE_ENVIRONMENT },
  get CHAT_WALLPAPER_FILE() { return CHAT_WALLPAPER_FILE },
  get GROUP_LOG_ENABLED() { return GROUP_LOG_ENABLED },
  get RETAIN_BACKUPS() { return RETAIN_BACKUPS },
  get RETAIN_HISTORY_MS() { return RETAIN_HISTORY_MS },
  get RETAIN_MEDIA_BUDGET() { return RETAIN_MEDIA_BUDGET },
  get RETAIN_MEDIA_MS() { return RETAIN_MEDIA_MS },
  get RETENTION_ENABLED() { return RETENTION_ENABLED },
  get SETTINGS_FILE() { return SETTINGS_FILE },
  get accountRuntime() { return accountRuntime },
  set accountRuntime(value) { accountRuntime = value },
  get activityStore() { return activityStore },
  get adminLoginAttempts() { return adminLoginAttempts },
  get adminSetupInProgress() { return adminSetupInProgress },
  set adminSetupInProgress(value) { adminSetupInProgress = value },
  get admitUpload() { return admitUpload },
  get aiReplyService() { return aiReplyService },
  get aiSwitch() { return aiSwitch },
  get allowAdminLogin() { return allowAdminLogin },
  get allowCommand() { return allowCommand },
  get assembleUpdateArchive() { return assembleUpdateArchive },
  get authorizedChat() { return authorizedChat },
  get automationQueue() { return automationQueue },
  get chatAccount() { return chatAccount },
  get chatStore() { return chatStore },
  get chatStorageEnabled() { return CHAT_STORAGE },
  get chatbotService() { return chatbotService },
  get clearAdminSessionCookie() { return clearAdminSessionCookie },
  get commandPrefixFor() { return commandPrefixFor },
  get currentBotVersion() { return currentBotVersion },
  get currentEnvironmentRows() { return currentEnvironmentRows },
  get currentPollActorKey() { return currentPollActorKey },
  get currentReleaseDirectory() { return currentReleaseDirectory },
  get currentUpdateState() { return currentUpdateState },
  get engineStore() { return engineStore },
  get ensureManualEditBackup() { return ensureManualEditBackup },
  get groupLog() { return groupLog },
  get groupStore() { return groupStore },
  get listSourceFiles() { return listSourceFiles },
  get makePasswordRecord() { return makePasswordRecord },
  get mediaInput() { return mediaInput },
  get messageDedupeStore() { return messageDedupeStore },
  get metrics() { return metrics },
  get ownerConfig() { return ownerConfig },
  set ownerConfig(value) { ownerConfig = value },
  get passwordMatches() { return passwordMatches },
  get prepareAndActivateUpdate() { return prepareAndActivateUpdate },
  get privateCommandRegistry() { return privateCommandRegistry },
  set privateCommandRegistry(value) { privateCommandRegistry = value },
  get publicCommandRegistry() { return publicCommandRegistry },
  set publicCommandRegistry(value) { publicCommandRegistry = value },
  get publishStudioEvent() { return publishStudioEvent },
  get readJsonFile() { return readJsonFile },
  get deploymentHistory() { return deploymentHistory },
  get releaseDeployLock() { return releaseDeployLock },
  get recordManualEdit() { return recordManualEdit },
  get recordManualEdits() { return recordManualEdits },
  get recoverStaleManualEditWorkspace() { return recoverStaleManualEditWorkspace },
  get requireAdmin() { return requireAdmin },
  get retentionStatus() { return retentionStatus },
  set retentionStatus(value) { retentionStatus = value },
  get retrieveMedia() { return retrieveMedia },
  get runStoredEngine() { return runStoredEngine },
  get safeSourceTarget() { return safeSourceTarget },
  get sameOriginRequest() { return sameOriginRequest },
  get schedulerStore() { return schedulerStore },
  get serializeSourceMutations() { return serializeSourceMutations },
  get serverNodePackStore() { return serverNodePackStore },
  get setAdminSessionCookie() { return setAdminSessionCookie },
  get setDeployLockSource() { return setDeployLockSource },
  get sourceMutationTail() { return sourceMutationTail },
  set sourceMutationTail(value) { sourceMutationTail = value },
  get sourcePathError() { return sourcePathError },
  get sourceWorkspaceDirectory() { return sourceWorkspaceDirectory },
  get speaker() { return speaker },
  get studioClients() { return studioClients },
  get studioRuntimeSnapshot() { return studioRuntimeSnapshot },
  get studioSettings() { return studioSettings },
  set studioSettings(value) { studioSettings = value },
  get triggerQueue() { return triggerQueue },
  get updateInProgress() { return updateInProgress },
  set updateInProgress(value) { updateInProgress = value },
  get uploadDirectory() { return uploadDirectory },
  get uploadProfile() { return uploadProfile },
  get validPassword() { return validPassword },
  get validUpdateId() { return validUpdateId },
  get validateManualEditWorkspaceFiles() { return validateManualEditWorkspaceFiles },
  get validateSourceContent() { return validateSourceContent },
  get visualCommandStore() { return visualCommandStore },
  get whatsappDiscovery() { return whatsappDiscovery },
  get writeJsonAtomic() { return writeJsonAtomic },
}

const { ADMIN_SESSION_COOKIE, adminLoginAttempts, adminSessionMatches, allowAdminLogin, clearAdminSessionCookie, makePasswordRecord, passwordMatches, requestCookie, requireAdmin, sameOriginRequest, setAdminSessionCookie, tokenMatches, validPassword } = createAdminAuth(ctx)
let adminSetupInProgress = false

function allowCommand(sender) {
  const now = Date.now()
  const cooldown = Number(studioSettings?.[sender.split(':')[0]]?.commandCooldown ?? 1.2)
  const cooldownMs = Number.isFinite(cooldown) ? Math.max(0, cooldown * 1000) : 1200
  if (!cooldownMs) return true
  if ((commandTimes.get(sender) || 0) > now) return false
  if (commandTimes.size >= 4096) {
    for (const [key, expires] of commandTimes) if (expires <= now) commandTimes.delete(key)
    if (commandTimes.size >= 4096 && !commandTimes.has(sender)) return false
  }
  commandTimes.set(sender, now + cooldownMs)
  return true
}
const { assembleUpdateArchive, currentBotVersion, currentReleaseDirectory, currentUpdateState, deploymentHistory, ensureManualEditBackup, listSourceFiles, prepareAndActivateUpdate, readJsonFile, recordManualEdit, recordManualEdits, recoverStaleManualEditWorkspace, releaseDeployLock, safeSourceTarget, serializeSourceMutations, setDeployLockSource, sourcePathError, sourceWorkspaceDirectory, uploadDirectory, validUpdateId, validateManualEditWorkspaceFiles, validateSourceContent, writeJsonAtomic } = createUpdateService(ctx)
const { SAVE_HISTORY, currentPollActorKey, findPollUpdate, handleMessages, historyPersistence, persistHistoryInBackground, resolveDisplayNames, whatsappDiscovery } = createInboundMessages(ctx)

// Loading never throws for a bad command file: that file is skipped (or keeps its last working
// version on a reload) and the problem is logged, so one mistake cannot stop the bot.
const emptyCommandRegistry = scope => ({ scope, commands: new Map(), canonical: [], sources: new Map(), errors: [] })
async function loadCommandsSafely(scope, directory, previous) {
  try {
    const registry = await loadCommandRegistry(directory, { scope, previous })
    for (const failure of registry.errors) {
      logger.warn({ event: 'commands.load-failed', scope, file: failure.file, error: failure.error, usingPreviousVersion: failure.usingPrevious })
    }
    return registry
  } catch (error) {
    logger.error({ event: 'commands.load-crashed', scope, error: String(error?.message || error) })
    return previous || emptyCommandRegistry(scope)
  }
}
publicCommandRegistry = await loadCommandsSafely('public', new URL('../commands/', import.meta.url), null)
privateCommandRegistry = await loadCommandsSafely('private', new URL('../private-commands/', import.meta.url), null)
logger.info({ event: 'commands.loaded', public: publicCommandRegistry.canonical.map(command => command.name), private: privateCommandRegistry.canonical.map(command => command.name) })

// Command files are re-read while the bot runs. A folder is reloaded once its files stop changing
// (two identical readings 5 s apart). A file that fails to load keeps its last working version and
// the error is logged. Set AHARANE_COMMAND_AUTORELOAD=false to disable.
let commandWatchTimer = null
if (process.env.AHARANE_COMMAND_AUTORELOAD !== 'false') {
  const dirs = { public: new URL('../commands/', import.meta.url), private: new URL('../private-commands/', import.meta.url) }
  const seen = { public: await commandDirectorySignature(dirs.public), private: await commandDirectorySignature(dirs.private) }
  const settling = { public: null, private: null }
  const watchCommands = async () => {
    for (const scope of ['public', 'private']) {
      try {
        const current = await commandDirectorySignature(dirs[scope])
        if (current === seen[scope]) { settling[scope] = null; continue }
        if (settling[scope] !== current) { settling[scope] = current; continue }
        settling[scope] = null; seen[scope] = current
        const previous = scope === 'public' ? publicCommandRegistry : privateCommandRegistry
        const next = await loadCommandsSafely(scope, dirs[scope], previous)
        if (scope === 'public') publicCommandRegistry = next; else privateCommandRegistry = next
        logger.info({ event: next.errors.length ? 'commands.reloaded-with-errors' : 'commands.reloaded', scope, commands: next.canonical.map(command => command.name), errors: next.errors.length })
      } catch {}
    }
    commandWatchTimer = setTimeout(watchCommands, 5000)
    commandWatchTimer.unref?.()
  }
  commandWatchTimer = setTimeout(watchCommands, 5000)
  commandWatchTimer.unref?.()
}

logger.info({ event: 'whatsapp.transport-configured', connectTimeoutMs: WHATSAPP_CONNECT_TIMEOUT_MS, readinessTimeoutMs: WHATSAPP_CONNECT_TIMEOUT_MS + 10_000, addressFamily: 4 })
const SYNC_HISTORY_ENABLED = ['true', '1', 'yes', 'on'].includes(String(process.env.AHARANE_SYNC_HISTORY || '').trim().toLowerCase())
accountRuntime = createAccountRuntime({
  authDirs: { public: AUTH_DIR, private: PRIVATE_AUTH_DIR },
  loadAuthState: useMultiFileAuthState,
  ingestionQueueLimit: chatStore.resources().writeBacklog,
  socketConnectTimeoutMs: WHATSAPP_CONNECT_TIMEOUT_MS,
  makeSocket: ({ auth }) => {
    // The pinned Baileys fork prefers Node's built-in Undici WebSocket on
    // Node 22+, which currently hides useful handshake failure details.
    // Force its supported ws fallback for this Node server instead.
    const nativeWebSocket = globalThis.WebSocket
    try {
      globalThis.WebSocket = undefined
      return makeWASocket({
        auth,
        logger: logger.child({}, { level: 'silent' }),
        connectTimeoutMs: WHATSAPP_CONNECT_TIMEOUT_MS,
        // Azure has IPv4 reachability to WhatsApp but no usable IPv6 route.
        // Baileys passes this agent to its supported ws fallback, pinning the
        // WebSocket handshake to IPv4 without changing global DNS behavior.
        agent: WHATSAPP_HTTPS_AGENT,
        browser: Browsers.macOS('Chrome'),
        markOnlineOnConnect: false,
        // Only allow the explicitly configured View Once placeholder-resend path.
        allowViewOncePlaceholderResend: VIEW_ONCE_RESEND_ENABLED,
        syncFullHistory: false,
        // Once an account is linked, stop asking WhatsApp for old chat history: it costs CPU,
        // memory and disk on small hosts. A brand-new link still syncs so contact and LID
        // mappings are created. Set AHARANE_SYNC_HISTORY=true to sync history again.
        shouldSyncHistoryMessage: () => SYNC_HISTORY_ENABLED || !auth?.state?.creds?.me,
        // Keep Baileys' default selective history policy. Disabling all sync
        // prevents initial LID mappings and can destabilize fresh WhatsApp links.
        // Baileys 0.5.6 calls messageRetryManager.flushAll() on close, but that
        // method is absent in this release; disable the affected retry cache.
        enableRecentMessageCache: false,
        generateHighQualityLinkPreview: false,
      })
    } finally {
      globalThis.WebSocket = nativeWebSocket
    }
  },
  loggedOutCode: DisconnectReason.loggedOut,
  onGroupMetadata: ({ sessionId, updates }) => chatStore.updateGroupMetadata(sessionId, updates),
  onContacts: ({ sessionId, contacts }) => chatStore.recordContacts(sessionId, contacts),
  onHistoryMessages: async ({sessionId,socket,messages,receivedAt}) => {
    // Library history is persistence-only: it never enters command dispatch.
    const safe=messages.filter(message=>isPrivateVisibleChatJid(message?.key?.remoteJid)&&!findPollUpdate(message))
    // Register historical IDs first, so a later live notify cannot execute an
    // already-imported message even if chat-history persistence is unavailable.
    await messageDedupeStore.rememberHistory(sessionId, safe.map(message => ({
      jid: message.key.remoteJid,
      id: message.key.id,
    }))).catch(error => logger.warn({
      event: 'automation.dedupe.history-registration-failed',
      account: sessionId,
      error: String(error?.message || error),
    }))
    // AHARANE_SAVE_HISTORY=false keeps only the replay-protection IDs above and
    // skips storing old messages, so history never touches your chat archive.
    if (!SAVE_HISTORY) return
    // Persisting history is slow and bulk. It runs on its own per-account lane so
    // a large sync can never hold the event queue that live commands arrive on.
    // Registration above stays in-queue, so replayed IDs are still never executed.
    persistHistoryInBackground(sessionId, socket, safe, receivedAt)
  },
  onMessages: ({ sessionId, socket: currentSocket, event }) =>
    handleMessages(sessionId, currentSocket, event),
  onMessageUpdates: async ({ sessionId, socket, updates }) => {
    if (!Array.isArray(updates)) return
    for (const item of updates) {
      const jid = String(item?.key?.remoteJid || '')
      const messageId = String(item?.key?.id || '')
      if (!jid || !messageId) continue
      const update = item?.update || {}

      // Baileys v7 emits a delete-for-everyone protocol message as a
      // messages.update entry with message=null and messageStubType=REVOKE.
      if (update.message === null && update.messageStubType === WAMessageStubType.REVOKE) {
        if (item.key?.fromMe === false) {
          // Another participant revoked it. Preserve the original content,
          // including our own message if the other participant revoked it.
          await chatStore.markMessageDeletedByOther(sessionId, jid, messageId)
        } else if (item.key?.fromMe === true) {
          // Our linked account revoked its own message; retain the existing
          // explicit owner-side deletion semantics.
          await chatStore.deleteMessage(sessionId, jid, messageId)
        }
        continue
      }

      // Protocol MESSAGE_EDIT updates are also emitted here, not as upserts.
      // Rebuild the original message key from its stored record so its sender,
      // group participant and timestamp remain attached to the edited payload.
      if (update.message?.editedMessage) {
        const existing = await chatStore.getMessage(sessionId, jid, messageId)
        if (existing) {
          await chatStore.recordMessage({
            sessionId,
            socket,
            message: {
              key: {
                remoteJid: jid,
                id: messageId,
                fromMe: existing.fromMe === true,
                ...(existing.participant ? { participant: existing.participant } : {}),
              },
              message: update.message,
              messageTimestamp: update.messageTimestamp || existing.timestamp,
              pushName: existing.pushName || '',
            },
          })
        }
      }

      const status = normalizeReceiptStatus(update.status)
      // Receipts are applied in batches off the ingest queue so a burst of ticks
      // can never hold up the next incoming command.
      if (status) void chatStore.updateMessageStatus(sessionId, jid, messageId, status).catch(error => logger.warn({
        event: 'chat-history.status-update-failed', account: sessionId, error: String(error?.message || error),
      }))
    }
  },
  onMessageDeletes: async ({ sessionId, update }) => {
    if (update?.jid && update?.all === true) {
      // A remote clear/delete-all event must not erase the Hub's incoming history.
      // Mark only messages known to be from the other participant; preserve the
      // owner's own messages and any rows whose direction is unknown.
      await chatStore.markConversationIncomingMessagesDeletedRemotely(sessionId, update.jid)
      return
    }
    const keys = Array.isArray(update?.keys) ? update.keys : (update?.key ? [update.key] : [])
    for (const key of keys) {
      const jid = String(key?.remoteJid || '')
      const messageId = String(key?.id || '')
      if (!jid || !messageId) continue
      const existing = await chatStore.getMessage(sessionId, jid, messageId)
      if (!existing || existing.deletedByRemote === true) continue
      if (key?.fromMe === false || (existing.directionKnown !== false && existing.fromMe === false)) {
        // A message deleted by the other participant stays in Aharane Hub.
        // Preserve its body and media reference, with a visible deleted marker.
        await chatStore.markMessageDeletedRemotely(sessionId, jid, messageId, key?.fromMe)
      } else if (key?.fromMe === true || (existing.directionKnown !== false && existing.fromMe === true)) {
        // Keep the existing behaviour for the account owner's own deleted messages.
        await chatStore.deleteMessage(sessionId, jid, messageId)
      }
      // Unknown direction is intentionally kept; never discard a message when
      // the socket event does not identify who sent it.
    }
  },
  publish: () => publishStudioEvent('whatsapp.status', studioRuntimeSnapshot()),
  onCalls: async ({ sessionId, socket, calls }) => {
    if (!studioSettings[sessionId].rejectCalls || !Array.isArray(calls)) return
    for (const call of calls) {
      if (call?.id && call?.from) await socket.rejectCall(call.id, call.from).catch(() => {})
    }
  },
  onConnection: async ({ sessionId, socket, update }) => {
    if (update?.connection === 'open' && socket?.sendPresenceUpdate) {
      await socket.sendPresenceUpdate(studioSettings[sessionId].alwaysOnline ? 'available' : 'unavailable').catch(() => {})
    }
  },
  logger,
})

const app = express()
app.set('trust proxy', 'loopback')
app.disable('x-powered-by')
// Compress API JSON and studio assets. Optional on purpose: if the package is not
// installed on the host (zip deploy without npm install) the bot still starts.
try {
  const { default: compression } = await import('compression')
  app.use(compression({ threshold: 1024, filter: (req, res) => !String(res.getHeader('Content-Type') || '').startsWith('text/event-stream') && compression.filter(req, res) }))
} catch { logger.info({ event: 'http.compression-unavailable' }) }
app.use((_req,res,next)=>{
  res.set('X-Content-Type-Options','nosniff')
  res.set('Referrer-Policy','no-referrer')
  res.set('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; media-src 'self' blob: data:; connect-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'")
  next()
})
app.use('/api', metrics.middleware)
app.use(express.json({ limit: '2mb', strict: true }))
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store, max-age=0')
  res.set('Pragma', 'no-cache')
  next()
})
registerHealthRoutes(app, ctx)
registerAuthRoutes(app, ctx)
registerAutomationRoutes(app, ctx)
registerNodePlatformRoutes(app, ctx)
registerAccountRoutes(app, ctx)
registerUpdateRoutes(app, ctx)
registerGitHubSourceRoutes(app, ctx)
registerSystemManagementRoutes(app, ctx)

function chatAccount(value) {
  const accountId = String(value || '').toLowerCase()
  if (!['private', 'public'].includes(accountId)) throw Object.assign(new Error('Unknown WhatsApp account.'), { status: 404 })
  return accountId
}
function authorizedChat(accountId, jid) {
  if (!isPrivateVisibleChatJid(jid)) return false
  if (accountId === 'private') {
    const session = accountRuntime.get('private')
    const ownJid = session.socket?.user?.id || session.auth?.state?.creds?.me?.id || ''
    const own = senderNumberFromJid(ownJid)
    return Boolean(ownerConfig.privateOwnerNumber && own === ownerConfig.privateOwnerNumber)
  }
  return true
}
async function currentEnvironmentRows() {
  const managed = envView(studioSettings)
  const aiRows = aiReplyService.environmentRows()
  const existingKeys = new Set([...managed, ...aiRows].map(row => row.key))
  const discovered = await discoverEnvironmentRows(SOURCE_ROOT, process.env)
  return [...managed, ...aiRows, ...discovered.filter(row => !existingKeys.has(row.key))]
}
registerSettingsRoutes(app, ctx)
if (CHAT_STORAGE) {
  registerChatRoutes(app, ctx)
  registerChatDetailRoutes(app, ctx)
  registerChatMessageRoutes(app, ctx)
}
registerInsightRoutes(app, ctx)
registerFileRoutes(app, ctx)

app.use('/studio/api',(_req,res)=>res.status(404).end())
app.use('/studio',(req,res,next)=>{res.set('X-Content-Type-Options','nosniff');res.set('Referrer-Policy','no-referrer');next()},express.static(fileURLToPath(new URL('../control-centre/',import.meta.url)),{index:'index.html',fallthrough:true,etag:false,maxAge:0}))
app.use(express.static(fileURLToPath(new URL('../public/', import.meta.url)), {
  index: 'index.html',
  fallthrough: true,
  etag: false,
  maxAge: 0,
}))

const server = app.listen(PORT, HOST, () => {
  logger.info({ event: 'http.listening', host: HOST, port: PORT })
})

const studioWss = new WebSocketServer({
  noServer: true,
  maxPayload: 64 * 1024,
  perMessageDeflate: false,
})

server.on('upgrade', async (req, transport, head) => {
  let pathname = ''
  try { pathname = new URL(req.url || '/', 'http://127.0.0.1').pathname } catch {}
  if (pathname !== '/ws') {
    transport.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n')
    transport.destroy()
    return
  }
  try {
    const authorization = String(req.headers.authorization || '')
    const match = authorization.match(/^Bearer\s+(.+)$/i)
    const bearer = match?.[1] || ''
    const cookie = requestCookie(req, ADMIN_SESSION_COOKIE)
    const auth = await readJsonFile(ADMIN_AUTH_FILE)
    // Match HTTP authentication: the permanent install token is invalid
    // after password setup; signed sessions remain valid until password rotation.
    const ok = (!auth?.passwordHash && tokenMatches(bearer)) || adminSessionMatches(bearer, auth) ||
      (sameOriginRequest(req) && adminSessionMatches(cookie, auth))
    if (!ok) {
      transport.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n')
      transport.destroy()
      return
    }
    studioWss.handleUpgrade(req, transport, head, client => studioWss.emit('connection', client, req))
  } catch {
    transport.write('HTTP/1.1 500 Internal Server Error\r\nConnection: close\r\n\r\n')
    transport.destroy()
  }
})

studioWss.on('connection', (client, req) => {
  const candidate=String(req.headers.authorization||'').replace(/^Bearer\s+/i,'')||requestCookie(req, ADMIN_SESSION_COOKIE)
  const revalidate=setInterval(async()=>{
    try{const auth=await readJsonFile(ADMIN_AUTH_FILE);if(!((!auth?.passwordHash&&tokenMatches(candidate))||adminSessionMatches(candidate,auth)))client.close(1008,'Session expired')}catch{client.close(1011,'Session check failed')}
  },30000)
  revalidate.unref?.()
  client.once('close',()=>clearInterval(revalidate))
  studioClients.add(client)
  client.send(JSON.stringify({
    id: ++studioEventSequence,
    type: 'studio.connected',
    at: new Date().toISOString(),
    data: studioRuntimeSnapshot(),
  }))

  let messageWindowStartedAt = Date.now()
  let messageCount = 0
  client.on('message', (raw, isBinary) => {
    if (isBinary) {
      client.close(1003, 'Text messages only')
      return
    }
    const now = Date.now()
    if (now - messageWindowStartedAt >= 10_000) {
      messageWindowStartedAt = now
      messageCount = 0
    }
    messageCount += 1
    if (messageCount > 30) {
      client.close(1008, 'Message rate limit exceeded')
      return
    }

    let message
    try { message = JSON.parse(String(raw)) } catch {
      client.send(JSON.stringify({ type: 'studio.error', data: { error: 'Send a valid JSON message.' } }))
      return
    }

    if (message?.type === 'ping') {
      client.send(JSON.stringify({ type: 'pong', at: new Date().toISOString() }))
      return
    }
    if (message?.type === 'status.get') {
      client.send(JSON.stringify({
        id: ++studioEventSequence,
        type: 'studio.snapshot',
        at: new Date().toISOString(),
        data: studioRuntimeSnapshot(),
      }))
      return
    }
    client.send(JSON.stringify({
      type: 'studio.error',
      data: { error: 'Unsupported message type. Available messages: ping, status.get.' },
    }))
  })

  client.on('close', () => studioClients.delete(client))
  client.on('error', () => studioClients.delete(client))
})
server.on('error', error => {
  logger.error({ event: 'http.server-failed', code: error?.code || 'unknown' })
  process.exitCode = 1
})

// Start both sessions independently. A problem with one account must not
// prevent the other account from connecting or accepting commands.
await Promise.all(['private', 'public'].map(async accountId => {
  try {
    await accountRuntime.start(accountId, { deferUnregistered: true })
  } catch (error) {
    logger.error({ event: 'whatsapp.initial-start-failed', accountId, error: String(error?.message || error) })
  }
}))

const schedulerRunner = createSchedulerRunner({
  store: schedulerStore,
  execute: executeScheduledWorkflow,
  logger,
  onResult: ({ schedule, ok, summary, error }) => {
    publishStudioEvent(ok ? 'scheduler.completed' : 'scheduler.failed', {
      scheduleId: schedule.id,
      workflowId: schedule.workflowId,
      account: schedule.account,
      summary: summary || '',
      error: error || '',
    })
  },
})


async function shutdown(signal) {
  if (shuttingDown) return
  shuttingDown = true
  clearTimeout(pruneTimer)
  clearTimeout(commandWatchTimer)
  metrics.close()
  for (const client of studioClients) client.close(1001, 'Aharane is shutting down')
  await schedulerRunner.close()
  await automationQueue.close()
  await triggerQueue.close()
  await Promise.race([Promise.allSettled([...historyPersistence.values()]), new Promise(done => setTimeout(done, 5000).unref?.())])
  await Promise.allSettled([chatbotService.flush(), aiSwitch.flush(), groupLog.flush()])
  await accountRuntime.shutdown()
  await new Promise(resolveClose => server.close(() => resolveClose()))
  logger.info({ event: 'process.stopped', signal })
}

// Safety net: a command that leaves a promise unhandled or throws from a timer must not take the
// bot down. Faults are logged; a burst of them (more than 10 in a minute) exits so the service
// manager can restart a clean process.
const processFaults = []
function noteProcessFault(kind, error) {
  logger.error({ event: 'process.' + kind, error: String(error?.stack || error).slice(0, 800) })
  const now = Date.now()
  processFaults.push(now)
  while (processFaults.length && now - processFaults[0] > 60_000) processFaults.shift()
  if (processFaults.length > 10 && !shuttingDown) { logger.fatal({ event: 'process.fault-burst', faults: processFaults.length }); process.exit(1) }
}
process.on('unhandledRejection', reason => noteProcessFault('unhandled-rejection', reason))
process.on('uncaughtException', error => noteProcessFault('uncaught-exception', error))
process.once('SIGTERM', () => { void shutdown('SIGTERM') })
process.once('SIGINT', () => { void shutdown('SIGINT') })

if (!ownerConfig.privateOwnerNumber) {
  logger.warn({ event: 'security.private-owner-unconfigured', reason: 'Private self-chat commands remain disabled until the Private Owner number is configured' })
}
if (!ownerConfig.publicOwnerNumber) {
  logger.warn({ event: 'security.public-owner-unconfigured', reason: 'Public owner-only commands remain disabled until the Public Owner number is configured' })
}
