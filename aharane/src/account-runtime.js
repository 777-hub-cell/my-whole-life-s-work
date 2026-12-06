import { chmod, lstat, mkdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join, resolve, sep } from 'node:path'
import { randomUUID } from 'node:crypto'
import { normalizeConnectionUpdate } from '../lib/whatsapp/whatsapp-contract.js'
import { DEFAULT_WHATSAPP_CONNECT_TIMEOUT_MS, resolveWhatsAppReadyTimeoutMs } from '../lib/whatsapp/whatsapp-connection-settings.js'

const SESSION_IDS = Object.freeze(['private', 'public'])

function accountId(value) {
  const id = String(value || '').trim().toLowerCase()
  if (!SESSION_IDS.includes(id)) throw new Error('Choose either the private or public WhatsApp account.')
  return id
}

// Only the current write and one dirty bit are retained during event bursts.
// The fork snapshots the mutable credentials in saveCreds() before atomic replacement.
function credentialWriter(save) {
  let pending = null
  let dirty = false
  return {
    flush() { return pending || Promise.resolve() },
    save() {
      dirty = true
      if (!pending) {
        pending = Promise.resolve().then(async () => {
          try {
            while (dirty) {
              dirty = false
              await save()
            }
          } finally {
            pending = null
          }
        })
      }
      return pending
    },
  }
}

/**
 * Owns two isolated Baileys sessions. The public session keeps the original
 * Aharane auth directory so existing installations retain their linked device.
 * The private session always uses a different auth directory.
 */
export function createAccountRuntime({
  authDirs,
  loadAuthState,
  makeSocket,
  onMessages = async () => {},
  onGroupMetadata = async () => {},
  onContacts = async () => {},
  onHistoryMessages = async () => {},
  onMessageUpdates = async () => {},
  onMessageDeletes = async () => {},
  onCalls = async () => {},
  onConnection = async () => {},
  publish = () => {},
  logger = console,
  loggedOutCode = 401,
  reconnectBaseMs = 2000,
  reconnectMaxMs = 60000,
  reconnectLimit = 3,
  reconnectJitterRatio = 0.2,
  reconnectRandom = Math.random,
  pairingLifetimeMs = 300_000,
  ingestionQueueLimit = 128,
  socketConnectTimeoutMs = DEFAULT_WHATSAPP_CONNECT_TIMEOUT_MS,
}) {
  if (typeof loadAuthState !== 'function' || typeof makeSocket !== 'function') {
    throw new TypeError('Account runtime requires auth-state and socket factories.')
  }
  if (!Number.isSafeInteger(ingestionQueueLimit) || ingestionQueueLimit < 1 || ingestionQueueLimit > 65_536) {
    throw new RangeError('ingestionQueueLimit must be between 1 and 65536 event batches per account.')
  }
  const jitterRatioValue = Number(reconnectJitterRatio)
  const jitterRatio = Number.isFinite(jitterRatioValue)
    ? Math.min(0.5, Math.max(0, jitterRatioValue))
    : 0.2
  const randomValue = typeof reconnectRandom === 'function' ? reconnectRandom : Math.random
  const connectionReadyTimeoutMs = resolveWhatsAppReadyTimeoutMs(socketConnectTimeoutMs)

  const privatePath = String(authDirs?.private || '').trim()
  const publicPath = String(authDirs?.public || '').trim()
  if (!privatePath || !publicPath) {
    throw new Error('Private and public WhatsApp account authentication directories are required.')
  }
  const directories = {
    private: resolve(privatePath),
    public: resolve(publicPath),
  }
  if (directories.private === directories.public ||
      directories.private.startsWith(directories.public + sep) ||
      directories.public.startsWith(directories.private + sep)) {
    throw new Error('Private and public WhatsApp accounts must use separate authentication directories.')
  }

  let authDirectoriesReady = null
  async function verifyAuthDirectories() {
    if (!authDirectoriesReady) {
      authDirectoriesReady = (async () => {
        const canonical = []
        for (const id of SESSION_IDS) {
          const directory = directories[id]
          await mkdir(directory, { recursive: true, mode: 0o700 })
          const info = await lstat(directory)
          if (!info.isDirectory() || info.isSymbolicLink()) {
            throw new Error('WhatsApp account authentication paths must be real directories, not links.')
          }
          await chmod(directory, 0o700)
          const actual = await realpath(directory)
          for (const previous of canonical) {
            if (actual === previous.path ||
                actual.startsWith(previous.path + sep) ||
                previous.path.startsWith(actual + sep)) {
              throw new Error('Private and public WhatsApp accounts must use separate authentication directories.')
            }
          }
          canonical.push({ id, path: actual })
        }
      })().catch(error => {
        authDirectoriesReady = null
        throw error
      })
    }
    return authDirectoriesReady
  }

  function candidateRoot(id) {
    return resolve(dirname(directories[id]), '.aharane-auth-candidates', id)
  }

  async function isCanonicalCandidatePath(id, root) {
    const expected = join(await realpath(dirname(directories[id])), '.aharane-auth-candidates', id)
    return await realpath(root) === expected
  }

  async function readActiveAuthDirectory(session) {
    const pointerPath = directories[session.id] + '.active'
    const pointer = await readFile(pointerPath, 'utf8').catch(error => {
      if (error.code === 'ENOENT') return ''
      throw error
    })
    if (!pointer.trim()) return directories[session.id]
    const active = resolve(pointer.trim())
    const root = candidateRoot(session.id)
    if (dirname(active) !== root || !await isCanonicalCandidatePath(session.id, root)) {
      throw new Error('The saved WhatsApp authentication pointer is outside its protected account directory.')
    }
    const info = await lstat(active).catch(error => {
      if (error.code === 'ENOENT') throw new Error('The active WhatsApp authentication directory is missing; the previous session backup has been preserved.')
      throw error
    })
    if (!info.isDirectory() || info.isSymbolicLink()) {
      throw new Error('The active WhatsApp authentication path must be a real directory.')
    }
    return active
  }

  async function writeActiveAuthDirectory(session, directory) {
    const pointerPath = directories[session.id] + '.active'
    const target = resolve(directory)
    if (target === directories[session.id]) {
      await rm(pointerPath, { force: true })
      return
    }
    const root = candidateRoot(session.id)
    if (!target.startsWith(root + sep)) {
      throw new Error('A replacement WhatsApp session must use its own protected candidate directory.')
    }
    const temporary = pointerPath + '.' + randomUUID() + '.tmp'
    await writeFile(temporary, target + '\n', { mode: 0o600 })
    try {
      await rename(temporary, pointerPath)
    } catch (error) {
      await rm(temporary, { force: true }).catch(() => {})
      throw error
    }
  }

  const sessions = new Map(SESSION_IDS.map(id => [id, {
    id,
    authDir: directories[id],
    socket: null,
    auth: null,
    state: 'starting',
    registered: false,
    reconnectAttempts: 0,
    lastConnectedAt: 0,
    reconnectTimer: null,
    startPromise: null,
    readyPromise: Promise.resolve(),
    resolveReady: null,
    rejectReady: null,
    pairRequestActive: false,
    pairingCodeIssued: false,
    qr: '',
    pairingCandidate: null,
    pairingSucceeded: false,
    pairingError: '',
    replacementPending: null,
    manuallyStopped: false,
    credentialWriter: null,
    credentialPersistence: 'idle',
    lifecycle: {},
    ingest: {
      pending: [], draining: null, received: 0, completed: 0, failed: 0,
      overflow: 0, affectedMessages: 0, highWater: 0, maxWaitMs: 0, maxWorkMs: 0,
    },
    // Live incoming messages run in their own ordered lane so a slow contacts,
    // history, receipt or delete event can never delay command handling.
    ingestLive: {
      pending: [], draining: null, received: 0, completed: 0, failed: 0,
      overflow: 0, affectedMessages: 0, highWater: 0, maxWaitMs: 0, maxWorkMs: 0,
    },
    reconnectSeriesStartedAt: null,
  }]))
  const managerReadyMs = Math.round(process.uptime() * 1000)
  let shuttingDown = false
  const socketListeners = new WeakMap()

  function listen(socket, name, callback) {
    socket.ev.on(name, callback)
    if (!socketListeners.has(socket)) socketListeners.set(socket, [])
    socketListeners.get(socket).push([name, callback])
  }

  function detach(socket) {
    if (!socket) return
    for (const [name, callback] of socketListeners.get(socket) || []) {
      socket.ev.off?.(name, callback)
    }
    socketListeners.delete(socket)
  }

  async function closeSocket(socket, error) {
    if (!socket) return
    detach(socket)
    try { await socket.end?.(error) } catch {
      logger.warn?.({ event: 'whatsapp.socket-close-failed' })
    }
  }

  function writerFor(session, auth, candidate = false) {
    return credentialWriter(async () => {
      try {
        await auth.saveCreds?.()
        if (!candidate && session.credentialPersistence !== 'saved') {
          session.credentialPersistence = 'saved'
          emit()
        }
      } catch {
        if (!candidate) session.credentialPersistence = 'failed'
        logger.error?.({ event: 'auth.save-failed', accountId: session.id, candidate })
        emit()
        throw new Error('WhatsApp credentials could not be saved. Check storage space and permissions before restarting.')
      }
    })
  }

  function get(id) {
    return sessions.get(accountId(id))
  }

  function enqueue(session, type, count, work, live = false) {
    const queue = live ? session.ingestLive : session.ingest
    queue.received++
    if (session.state === 'connected') session.lifecycle.firstEventAt ??= Date.now()
    if (queue.pending.length >= ingestionQueueLimit) {
      queue.overflow++
      queue.affectedMessages += count
      // The event API has no acknowledgment. Report the gap explicitly. Never
      // retry a side effect or claim that WhatsApp will replay missing history.
      if (queue.overflow === 1 || queue.overflow % 100 === 0) {
        logger.error?.({ event: 'whatsapp.ingestion-overflow', accountId: session.id, type, rejectedBatches: queue.overflow })
        emit()
      }
      return
    }
    queue.pending.push({ type, work, at: performance.now() })
    queue.highWater = Math.max(queue.highWater, queue.pending.length)
    if (!queue.draining) {
      queue.draining = Promise.resolve().then(async () => {
        try {
          while (queue.pending.length) {
            const item = queue.pending.shift()
            const started = performance.now()
            queue.maxWaitMs = Math.max(queue.maxWaitMs, started - item.at)
            try {
              await item.work()
              queue.completed++
            } catch {
              queue.failed++
              logger.error?.({ event: 'whatsapp.ingestion-failed', accountId: session.id, type: item.type })
            } finally {
              queue.maxWorkMs = Math.max(queue.maxWorkMs, performance.now() - started)
            }
          }
        } finally {
          queue.draining = null
        }
      })
    }
  }

  function sessionSnapshot(session) {
    return {
      id: session.id,
      state: session.state,
      pairingRetryAt: null,
      connected: session.state === 'connected',
      registered: session.registered,
      reconnectAttempts: session.reconnectAttempts,
      lastConnectedAt: session.lastConnectedAt || null,
      credentialPersistence: session.credentialPersistence,
      pairingExpiresAt: session.pairingCandidate?.expiresAt ?? session.replacementPending?.expiresAt ?? null,
      pairingMode: session.pairingCandidate?.mode || session.replacementPending?.mode || '',
      ingestion: {
        queueLimit: ingestionQueueLimit,
        queued: session.ingest.pending.length + session.ingestLive.pending.length,
        active: Boolean(session.ingest.draining || session.ingestLive.draining),
        highWater: session.ingest.highWater,
        receivedBatches: session.ingest.received,
        completedBatches: session.ingest.completed,
        failedBatches: session.ingest.failed,
        rejectedBatches: session.ingest.overflow,
        rejectedItems: session.ingest.affectedMessages,
        maxQueueWaitMs: session.ingest.maxWaitMs,
        maxProcessingMs: session.ingest.maxWorkMs,
      },
      lifecycle: { managerReadyMs, ...session.lifecycle },
      pairingInProgress: session.pairRequestActive || Boolean(session.pairingCandidate) || Boolean(session.replacementPending),
      pairingSucceeded: session.pairingSucceeded,
      pairingError: session.pairingError,
    }
  }

  function pairingQr(id) {
    const session = get(id)
    return session.pairingCandidate?.qr || ''
  }

  function pairingChallenge(id) {
    const session = get(id)
    const candidate = session.pairingCandidate
    const replacement = session.replacementPending
    return {
      mode: candidate?.mode || replacement?.mode || '',
      qr: candidate?.qr || '',
      pairingCode: candidate?.pairingCode || replacement?.pairingCode || '',
    }
  }

  function snapshot() {
    const accounts = Object.fromEntries(SESSION_IDS.map(id => [id, sessionSnapshot(sessions.get(id))]))
    const primary = accounts.public
    return { ...primary, accounts }
  }

  function emit() {
    try { publish(snapshot()) } catch (error) {
      logger.warn?.({ event: 'account.status-publish-failed' })
    }
  }

  function scheduleReconnect(id, { immediate = false } = {}) {
    const session = get(id)
    if (shuttingDown || session.manuallyStopped || session.reconnectTimer ||
        session.state === 'needs-pairing' || session.state === 'reconnect-exhausted' ||
        session.state === 'not-paired' ||
        session.state === 'stopped') return
    if (session.reconnectAttempts >= reconnectLimit) {
      session.state = 'reconnect-exhausted'
      logger.error?.({
        event: 'whatsapp.reconnect-limit-reached',
        accountId: id,
        attempts: session.reconnectAttempts,
        reconnectLimit,
      })
      emit()
      return
    }
    session.reconnectAttempts += 1
    const baseDelayMs = Math.min(
      reconnectMaxMs,
      reconnectBaseMs * (2 ** Math.min(5, session.reconnectAttempts - 1)),
    )
    const sample = Number(randomValue())
    const boundedSample = Number.isFinite(sample) ? Math.min(1, Math.max(0, sample)) : 0.5
    const jitterFactor = 1 + ((boundedSample * 2) - 1) * jitterRatio
    const delayMs = immediate ? 0 : Math.min(
      reconnectMaxMs,
      Math.max(0, Math.round(baseDelayMs * jitterFactor)),
    )
    session.reconnectSeriesStartedAt ??= Date.now()
    session.lifecycle.reconnectScheduledAt = Date.now()
    session.lifecycle.reconnectDelayMs = delayMs
    session.state = 'reconnecting'
    emit()
    logger.warn?.({ event: 'whatsapp.reconnect-scheduled', accountId: id, attempt: session.reconnectAttempts, delayMs })
    session.reconnectTimer = setTimeout(() => {
      session.reconnectTimer = null
      session.lifecycle.reconnectStartedAt = Date.now()
      void start(id).catch(() => scheduleReconnect(id))
    }, delayMs)
    session.reconnectTimer.unref?.()
  }

  async function startInternal(id, { deferUnregistered = false } = {}) {
    const session = get(id)
    if (shuttingDown) return null
    if (session.socket) return session.socket
    if (session.startPromise) return session.startPromise
    if (session.reconnectTimer) {
      clearTimeout(session.reconnectTimer)
      session.reconnectTimer = null
    }
    session.manuallyStopped = false

    session.startPromise = (async () => {
      session.lifecycle.startAt = Date.now()
      session.lifecycle.transportConnectingAt = null
      session.lifecycle.openAt = null
      session.lifecycle.firstEventAt = null
      // A closed socket may still have a credential write in flight. Loading
      // its auth directory earlier can resurrect an obsolete snapshot.
      if (session.credentialPersistence === 'failed') await session.credentialWriter?.save()
      await session.credentialWriter?.flush()
      await verifyAuthDirectories()
      session.authDir = await readActiveAuthDirectory(session)
      session.lifecycle.authReadAt = Date.now()
      const readAt = performance.now()
      const auth = await loadAuthState(session.authDir)
      session.lifecycle.authReadMs = performance.now() - readAt
      session.auth = auth
      session.credentialWriter = writerFor(session, auth)
      session.registered = auth.state?.creds?.registered === true
      if (deferUnregistered && !session.registered) {
        session.state = 'not-paired'
        session.qr = ''
        emit()
        return null
      }
      session.readyPromise = new Promise((resolveReady, rejectReady) => {
        session.resolveReady = resolveReady
        session.rejectReady = rejectReady
      })
      // Keep a handler attached for sessions that close before a pairing request awaits readiness.
      void session.readyPromise.catch(() => {})

      const socketAt = performance.now()
      const currentSocket = makeSocket({ sessionId: id, auth: auth.state })
      if (!currentSocket?.ev?.on) throw new Error('WhatsApp socket factory returned an invalid socket.')
      session.lifecycle.socketCreateMs = performance.now() - socketAt
      session.socket = currentSocket
      session.state = session.registered ? 'connecting' : 'pairing'
      emit()

      listen(currentSocket, 'creds.update', () => {
        if (session.socket !== currentSocket || shuttingDown || session.manuallyStopped) return
        session.registered = auth.state?.creds?.registered === true
        void session.credentialWriter.save().catch(() => {})
      })

      listen(currentSocket, 'connection.update', update => {
        if (session.socket !== currentSocket || shuttingDown || session.manuallyStopped) return
        const normalizedUpdate = normalizeConnectionUpdate(update)
        if (normalizedUpdate.state === 'connecting') session.lifecycle.transportConnectingAt ??= Date.now()
        Promise.resolve(onConnection({ sessionId: id, socket: currentSocket, update })).catch(error => logger.warn?.({ event: 'whatsapp.connection-hook-failed', accountId: id }))
        if (update?.qr) session.qr = String(update.qr)
        if (normalizedUpdate.state === 'connected' || normalizedUpdate.state === 'disconnected') session.qr = ''
        // Phone-number pairing must wait for WhatsApp's initial pair-device/QR
        // event, not merely the earlier transport-level "connecting" update.
        if (normalizedUpdate.qrAvailable || normalizedUpdate.state === 'connected') {
          session.resolveReady?.()
          session.resolveReady = null
          session.rejectReady = null
        }
        if (normalizedUpdate.state === 'connected') {
          session.registered = true
          session.pairingCodeIssued = false
          session.state = 'connected'
          session.reconnectAttempts = 0
          session.lastConnectedAt = Date.now()
          session.lifecycle.openAt = session.lastConnectedAt
          if (session.reconnectSeriesStartedAt !== null) {
            session.lifecycle.recoveryMs = session.lastConnectedAt - session.reconnectSeriesStartedAt
            session.reconnectSeriesStartedAt = null
          }
          if (session.replacementPending) {
            clearTimeout(session.replacementPending.timeoutTimer)
            session.replacementPending = null
            session.pairingSucceeded = true
            session.pairingError = ''
          }
          logger.info?.({ event: 'whatsapp.connected', accountId: id })
          emit()
          return
        }
        if (normalizedUpdate.state === 'disconnected') {
          // A stale socket's close event must never mutate a newer session.
          if (session.socket !== currentSocket) return
          session.rejectReady?.(
            update.lastDisconnect?.error || new Error('WhatsApp closed before the pairing session became ready.')
          )
          session.resolveReady = null
          session.rejectReady = null
          const disconnectError = update.lastDisconnect?.error
          const code = disconnectError?.output?.statusCode
          const replacement = session.replacementPending
          detach(currentSocket)
          session.socket = null
          session.pairingCodeIssued = false
          if (code === 515 && session.registered) {
            // 515 is Baileys' normal post-link restart signal. Honour it even
            // while a replacement is pending; do not roll back a valid link.
            session.state = 'reconnecting'
            emit()
            scheduleReconnect(id, { immediate: session.reconnectAttempts === 0 })
            return
          }
          if (replacement) {
            session.qr = ''
            logger.error?.({
              event: 'whatsapp.replacement-session-restart-failed',
              accountId: id,
              disconnect: disconnectDetails(disconnectError),
            })
            void serializeSessionOperation(id, () => rollbackReplacementInternal(id, replacement, disconnectError))
              .catch(error => logger.error?.({ event: 'whatsapp.replacement-rollback-failed', accountId: id }))
            emit()
            return
          }
          const wasUnregisteredPairing = !session.registered &&
            (session.pairRequestActive || session.state === 'pairing')
          const pairingRateLimited = (session.pairingCodeIssued || session.pairRequestActive || session.state === 'pairing') && isPairingRateLimit(disconnectError)
          if (pairingRateLimited) {
            clearUnfinishedPairingCredentials(session)
            session.registered = false
            session.state = 'not-paired'
            logger.warn?.({ event: 'whatsapp.pairing-rate-limited', accountId: id, disconnect: disconnectDetails(disconnectError) })
            emit()
            return
          }
          if (wasUnregisteredPairing) {
            // A failed first-time link is not a broken saved session. Do not
            // reconnect or re-use a pairing socket that WhatsApp has closed.
            clearUnfinishedPairingCredentials(session)
            session.registered = false
            session.state = 'not-paired'
            logger.error?.({
              event: 'whatsapp.pairing-connection-closed',
              accountId: id,
              code: Number.isFinite(code) ? code : null,
              disconnect: disconnectDetails(disconnectError),
            })
            emit()
            return
          }
          if (isPairingRateLimit(disconnectError) || code === 440) {
            session.state = isPairingRateLimit(disconnectError) ? 'rate-limited' : 'connection-replaced'
            logger.warn?.({ event: 'whatsapp.automatic-reconnect-paused', accountId: id, state: session.state })
            emit()
            return
          }
          if (code === loggedOutCode || code === 401 || code === 403 || code === 411) {
            session.registered = false
            session.state = 'needs-pairing'
            logger.error?.({ event: 'whatsapp.auth-rejected', accountId: id })
            emit()
            return
          }
          session.state = 'disconnected'
          logger.warn?.({
            event: 'whatsapp.connection-closed',
            accountId: id,
            code: Number.isFinite(code) ? code : null,
            disconnect: disconnectDetails(disconnectError),
          })
          emit()
          scheduleReconnect(id)
        }
      })

      listen(currentSocket, 'call', calls => {
        if (session.socket !== currentSocket || session.manuallyStopped || shuttingDown) return
        Promise.resolve(onCalls({ sessionId: id, socket: currentSocket, calls })).catch(error => logger.warn?.({ event: 'whatsapp.call-hook-failed', accountId: id }))
      })

      function ingest(name, handle, isLive = () => false) {
        listen(currentSocket, name, payload => {
          if (session.socket !== currentSocket || session.manuallyStopped || shuttingDown) return
          const context = { sessionId: id, socket: currentSocket, receivedAt: Date.now() }
          const count = Array.isArray(payload) ? payload.length : (payload?.messages?.length ?? 1)
          enqueue(session, name, count, () => handle(payload, context), isLive(payload))
        })
      }

      for (const name of ['groups.update', 'groups.upsert']) {
        ingest(name, (updates, context) => onGroupMetadata({ ...context, updates }))
      }
      for (const name of ['contacts.upsert', 'contacts.update']) {
        ingest(name, (contacts, context) => onContacts({ ...context, contacts }))
      }
      ingest('lid-mapping.update', (mapping, context) => {
        const contacts = (Array.isArray(mapping) ? mapping : [mapping])
          .filter(item => item?.lid && item?.pn).map(item => ({ id: item.pn, lid: item.lid }))
        if (contacts.length) return onContacts({ ...context, contacts })
      })
      ingest('messaging-history.set', async (history, context) => {
        const updates = (history?.chats || []).filter(chat => chat.id?.endsWith('@g.us') && chat.name)
          .map(chat => ({ id: chat.id, subject: chat.name }))
        await onHistoryMessages({ ...context, messages: history?.messages || [] })
        if (history?.contacts?.length) await onContacts({ ...context, contacts: history.contacts })
        if (updates.length) await onGroupMetadata({ ...context, updates })
      })
      ingest('messages.upsert', (event, context) => {
        if (!Array.isArray(event?.messages)) return
        if (event.type === 'append' || event.requestId) {
          return onHistoryMessages({ ...context, messages: event.messages })
        }
        if (event.type === 'notify') {
          return onMessages({ ...context, event: { ...event, receivedAt: context.receivedAt } })
        }
      }, event => event?.type === 'notify' && !event.requestId && Array.isArray(event?.messages))
      ingest('messages.update', (updates, context) => onMessageUpdates({ ...context, updates }))
      ingest('messages.delete', (update, context) => onMessageDeletes({ ...context, update }))

      logger.info?.({ event: 'whatsapp.socket-started', accountId: id, registered: session.registered })
      return currentSocket
    })()

    try {
      return await session.startPromise
    } catch (error) {
      session.socket = null
      session.qr = ''
      if (!session.registered) {
        // Initial pairing failures must wait for an explicit user request.
        session.state = 'not-paired'
        emit()
      } else if (session.replacementPending) {
        const replacement = session.replacementPending
        session.state = 'disconnected'
        emit()
        queueMicrotask(() => {
          void serializeSessionOperation(id, () => rollbackReplacementInternal(id, replacement, error))
            .catch(rollbackError => logger.error?.({ event: 'whatsapp.replacement-rollback-failed', accountId: id }))
        })
      } else {
        session.state = 'disconnected'
        emit()
        scheduleReconnect(id)
      }
      throw error
    } finally {
      session.startPromise = null
    }
  }

  function disconnectDetails(error) {
    // Socket errors can contain a JID, URL, auth material or arbitrary response
    // headers. Preserve only numeric statuses and recognized OS error classes.
    const transport = error?.data ?? error?.cause
    const codeNumber = value => Number.isInteger(value) && value >= 0 && value <= 999 ? value : null
    const handshake = String(transport?.message || error?.message || '').match(/Unexpected server response:\s*(\d{3})/i)
    const statusCode = codeNumber(error?.output?.statusCode ?? error?.statusCode ?? error?.status)
    const explicitResponseStatus = codeNumber(transport?.statusCode ?? transport?.status ?? transport?.response?.statusCode ??
      transport?.response?.status ?? (handshake ? Number(handshake[1]) : null))
    const rawCode = error?.code ?? transport?.code
    const code = ['ECONNRESET', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENETUNREACH', 'ENOTFOUND', 'ECONNREFUSED', 'EAI_AGAIN', 'ENOSPC', 'EACCES'].includes(rawCode) ? rawCode : null
    return {
      code, statusCode, explicitResponseStatus,
      statusIsFallback: /^WebSocket Error\s*\(/i.test(error?.message || '') && statusCode === 500 && explicitResponseStatus === null,
    }
  }

  function isPairingRateLimit(error) {
    const statusCode = error?.output?.statusCode ?? error?.statusCode ?? error?.status
    const message = String(error?.message || error || '')
    return statusCode === 429 || /rate[-_\s]?overlimit|peer.{0,24}rate|rate.{0,24}limit/i.test(message)
  }

  function clearUnfinishedPairingCredentials(session) {
    const auth = session.auth
    const creds = auth?.state?.creds
    if (!creds) return
    creds.registered = false
    delete creds.me
    delete creds.pairingCode
    delete creds.pairingEphemeralKeyPair
    void session.credentialWriter?.save().catch(() => {})
  }

  function pairingRateLimitError() {
    return Object.assign(new Error('WhatsApp refused this pairing attempt because of its own rate limit. The existing account session has not been changed; try again when WhatsApp allows it.'), { status: 429 })
  }

  function candidateFailureMessage(error) {
    if (isPairingRateLimit(error)) return pairingRateLimitError().message
    const details = disconnectDetails(error)
    const diagnostic = [
      details.code,
      details.explicitResponseStatus !== null && 'HTTP response ' + details.explicitResponseStatus,
      details.statusIsFallback && 'Baileys fallback code 500 (no HTTP 500 response was confirmed)',
      !details.statusIsFallback && details.explicitResponseStatus === null && details.statusCode !== null && 'connection status ' + details.statusCode,
    ].filter(Boolean).join('; ')
    if (details.code === 'ETIMEDOUT' || details.statusCode === 408) {
      const reason = details.code === 'ETIMEDOUT' ? 'ETIMEDOUT / 408' : 'connection status 408'
      return 'The WhatsApp pairing transport timed out (' + reason + ') before Aharane confirmed the new device link. This is a connection timeout, not confirmation that the phone number or pairing code is invalid. Your previous session was kept. Check outbound WebSocket connectivity from the Aharane server and retry.'
    }
    return 'The replacement WhatsApp link did not complete (' + (diagnostic || 'The WebSocket closed without a diagnostic reason.') + '). Your previous session was kept. Try again after checking the connection details.'
  }

  async function saveCandidate(candidate) {
    await candidate.writer.save()
  }

  function endCandidate(candidate) {
    candidate.closed = true
    clearTimeout(candidate.expiryTimer)
    const error = new Error('This WhatsApp pairing attempt has ended.')
    candidate.rejectReady?.(error)
    candidate.cancelCode(error)
  }

  async function discardCandidateInternal(session, candidate, error) {
    if (session.pairingCandidate !== candidate) return
    session.pairingCandidate = null
    endCandidate(candidate)
    await candidate.writer.flush().catch(() => {})
    session.qr = ''
    session.pairingError = candidateFailureMessage(error)
    await closeSocket(candidate.socket, error)
    await rm(candidate.authDir, { recursive: true, force: true }).catch(() => {})
    logger.warn?.({
      event: 'whatsapp.replacement-pairing-failed',
      accountId: session.id,
      mode: candidate.mode,
      candidateAgeMs: Date.now() - candidate.startedAt,
      qrAvailable: Boolean(candidate.qrAvailableAt),
      pairingCodeIssued: Boolean(candidate.pairingCode),
      disconnect: disconnectDetails(error),
    })
    emit()
  }

  async function rollbackReplacementInternal(id, replacement, error) {
    const session = get(id)
    if (session.replacementPending !== replacement) return
    clearTimeout(replacement.timeoutTimer)
    const failedSocket = session.socket
    session.socket = null
    if (failedSocket) {
      await closeSocket(failedSocket, error)
    }
    await writeActiveAuthDirectory(session, replacement.previousAuthDir)
    session.authDir = replacement.previousAuthDir
    session.auth = null
    session.registered = replacement.previousRegistered
    session.replacementPending = null
    session.pairingSucceeded = false
    session.pairingError = candidateFailureMessage(error)
    session.qr = ''
    session.reconnectAttempts = 0
    if (replacement.previousSocketActive ||
        (replacement.previousRegistered && !['stopped', 'needs-pairing', 'reconnect-exhausted'].includes(replacement.previousState))) {
      session.manuallyStopped = false
      try {
        await startInternal(id)
      } catch (restoreError) {
        logger.error?.({
          event: 'whatsapp.previous-session-restore-failed',
          accountId: id,
        })
      }
    } else {
      session.state = replacement.previousState
    }
    logger.warn?.({
      event: 'whatsapp.replacement-rolled-back',
      accountId: id,
      previousAuthPreserved: true,
      reason: disconnectDetails(error),
    })
    emit()
  }

  async function promoteCandidateInternal(id, candidate) {
    const session = get(id)
    if (session.pairingCandidate !== candidate || candidate.promoting || candidate.closed) return
    candidate.promoting = true
    try {
      await saveCandidate(candidate)
      if (candidate.auth.state?.creds) candidate.auth.state.creds.registered = true
      await saveCandidate(candidate)
      const previousAuthDir = session.authDir
      const previousRegistered = session.registered
      const previousState = session.state
      const previousSocketActive = Boolean(session.socket)
      await session.credentialWriter?.save()
      // Persist the candidate pointer while the old socket is still usable. If
      // this fails, the existing session has not been interrupted.
      await writeActiveAuthDirectory(session, candidate.authDir)
      if (session.reconnectTimer) clearTimeout(session.reconnectTimer)
      session.reconnectTimer = null
      session.authDir = candidate.authDir
      session.auth = null
      session.registered = true
      session.manuallyStopped = false
      session.qr = ''
      session.pairingCandidate = null
      endCandidate(candidate)
      const replacement = {
        previousAuthDir,
        previousRegistered,
        previousState,
        previousSocketActive,
        mode: candidate.mode,
        pairingCode: candidate.pairingCode,
        expiresAt: candidate.expiresAt,
        timeoutTimer: null,
      }
      session.replacementPending = replacement
      if (session.socket) {
        const previousSocket = session.socket
        session.socket = null
        await closeSocket(previousSocket)
      }
      replacement.timeoutTimer = setTimeout(() => {
        void serializeSessionOperation(id, () => rollbackReplacementInternal(
          id,
          replacement,
          new Error('The newly linked WhatsApp session did not reconnect in time.')
        )).catch(error => logger.error?.({ event: 'whatsapp.replacement-rollback-failed', accountId: id }))
      }, 30000)
      replacement.timeoutTimer.unref?.()
      await closeSocket(candidate.socket)
      session.state = 'connecting'
      session.reconnectAttempts = 0
      emit()
      await startInternal(id)
      logger.info?.({
        event: 'whatsapp.replacement-session-promoted',
        accountId: id,
        previousSessionPreserved: true,
      })
    } catch (error) {
      if (session.pairingCandidate === candidate) {
        await discardCandidateInternal(session, candidate, error)
      } else if (session.replacementPending) {
        await rollbackReplacementInternal(id, session.replacementPending, error)
      } else {
        session.pairingError = candidateFailureMessage(error)
        emit()
      }
    }
  }

  async function createPairingCandidateInternal(id, mode = 'qr') {
    const session = get(id)
    if (session.pairingCandidate && !session.pairingCandidate.closed) {
      const previousCandidate = session.pairingCandidate
      session.pairingCandidate = null
      endCandidate(previousCandidate)
      previousCandidate.rejectReady?.(new Error('A newer pairing request replaced this pending attempt.'))
      await closeSocket(previousCandidate.socket)
      await previousCandidate.writer.flush().catch(() => {})
      await rm(previousCandidate.authDir, { recursive: true, force: true }).catch(() => {})
    }
    await verifyAuthDirectories()
    session.authDir = await readActiveAuthDirectory(session)
    if (!session.auth) {
      session.auth = await loadAuthState(session.authDir)
      session.credentialWriter = writerFor(session, session.auth)
      session.registered = session.auth.state?.creds?.registered === true
    }
    const root = candidateRoot(id)
    const parent = dirname(root)
    await mkdir(parent, { recursive: true, mode: 0o700 })
    if ((await lstat(parent)).isSymbolicLink()) throw new Error('The WhatsApp replacement authentication root must be a real directory.')
    await mkdir(root, { recursive: true, mode: 0o700 })
    const rootInfo = await lstat(root)
    if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink() || !await isCanonicalCandidatePath(id, root)) {
      throw new Error('The WhatsApp replacement authentication root must be a real directory.')
    }
    await chmod(root, 0o700)
    const directory = join(root, randomUUID())
    await mkdir(directory, { mode: 0o700 })
    await chmod(directory, 0o700)
    const auth = await loadAuthState(directory)
    const candidate = {
      authDir: directory,
      auth,
      socket: null,
      mode,
      qr: '',
      pairingCode: '',
      startedAt: Date.now(),
      transportConnectingAt: null,
      qrAvailableAt: null,
      linkAcceptedAt: null,
      registered: false,
      pairingCodeIssued: false,
      readyPromise: null,
      resolveReady: null,
      rejectReady: null,
      writer: writerFor(session, auth, true),
      closed: false,
      promoting: false,
      expiryTimer: null,
      expiresAt: Date.now() + pairingLifetimeMs,
    }
    candidate.codeCancelled = new Promise((_, reject) => { candidate.cancelCode = reject })
    void candidate.codeCancelled.catch(() => {})
    candidate.readyPromise = new Promise((resolveReady, rejectReady) => {
      candidate.resolveReady = resolveReady
      candidate.rejectReady = rejectReady
    })
    void candidate.readyPromise.catch(() => {})
    try {
      session.pairingCandidate = candidate
      session.lifecycle.pairingStartedAt = Date.now()
      session.lifecycle.qrAvailableAt = null
      session.lifecycle.codeAvailableAt = null
      candidate.expiryTimer = setTimeout(() => {
        void serializeSessionOperation(id, () => discardCandidateInternal(
          session,
          candidate,
          new Error('This WhatsApp pairing attempt expired. Start a fresh attempt to try again.')
        )).catch(error => logger.warn?.({ event: 'whatsapp.pairing-expiry-failed', accountId: id }))
      }, pairingLifetimeMs)
      candidate.expiryTimer.unref?.()
      const socket = makeSocket({ sessionId: id, auth: auth.state, pairingCandidate: true })
      if (!socket?.ev?.on) throw new Error('WhatsApp pairing socket factory returned an invalid socket.')
      candidate.socket = socket
      session.pairingError = ''
      session.pairingSucceeded = false
      listen(socket, 'creds.update', () => {
        if (session.pairingCandidate !== candidate || candidate.closed || shuttingDown) return
        candidate.registered = auth.state?.creds?.registered === true
        void saveCandidate(candidate).catch(error => {
          logger.warn?.({ event: 'auth.pairing-candidate-save-failed', accountId: id })
        })
      })
      listen(socket, 'connection.update', update => {
        if (session.pairingCandidate !== candidate || candidate.closed) return
        if (update?.connection === 'connecting') candidate.transportConnectingAt ??= Date.now()
        if (update?.qr) {
          candidate.qrAvailableAt ??= Date.now()
          session.lifecycle.qrAvailableAt = candidate.qrAvailableAt
          logger.info?.({
            event: 'whatsapp.pairing-qr-available', accountId: id, mode: candidate.mode,
            waitMs: candidate.qrAvailableAt - candidate.startedAt,
            transportWaitMs: candidate.transportConnectingAt ? candidate.qrAvailableAt - candidate.transportConnectingAt : null,
          })
          candidate.qr = String(update.qr)
          candidate.resolveReady?.()
          candidate.resolveReady = null
          candidate.rejectReady = null
          emit()
        }
        if (update?.isNewLogin) {
          candidate.linkAcceptedAt ??= Date.now()
          candidate.registered = true
          void saveCandidate(candidate).catch(error => {
            logger.warn?.({ event: 'auth.pairing-candidate-save-failed', accountId: id })
          })
        }
        if (update?.connection === 'open') {
          candidate.linkAcceptedAt ??= Date.now()
          candidate.registered = true
          if (auth.state?.creds) auth.state.creds.registered = true
          candidate.qr = ''
          candidate.resolveReady?.()
          candidate.resolveReady = null
          candidate.rejectReady = null
          void saveCandidate(candidate).then(() =>
            serializeSessionOperation(id, () => promoteCandidateInternal(id, candidate))
          ).catch(error => {
            logger.error?.({ event: 'whatsapp.replacement-promote-failed', accountId: id })
          })
          return
        }
        if (update?.connection === 'close') {
          const error = update.lastDisconnect?.error || new Error('WhatsApp closed before the replacement account linked.')
          logger.warn?.({
            event: 'whatsapp.pairing-candidate-closed', accountId: id, mode: candidate.mode,
            candidateAgeMs: Date.now() - candidate.startedAt,
            transportWaitMs: candidate.transportConnectingAt ? candidate.transportConnectingAt - candidate.startedAt : null,
            qrWaitMs: candidate.qrAvailableAt ? candidate.qrAvailableAt - candidate.startedAt : null,
            linkAccepted: Boolean(candidate.linkAcceptedAt),
            pairingCodeIssued: Boolean(candidate.pairingCode),
            disconnect: disconnectDetails(error),
          })
          candidate.qr = ''
          candidate.rejectReady?.(error)
          candidate.resolveReady = null
          candidate.rejectReady = null
          candidate.registered = candidate.registered || auth.state?.creds?.registered === true
          void saveCandidate(candidate).then(() => {
            if (candidate.registered && Number(error?.output?.statusCode) === 515) {
              return serializeSessionOperation(id, () => promoteCandidateInternal(id, candidate))
            }
            return serializeSessionOperation(id, () => discardCandidateInternal(session, candidate, error))
          }).catch(saveError => {
            logger.error?.({ event: 'whatsapp.replacement-close-save-failed', accountId: id })
          })
        }
        emit()
      })
      logger.info?.({ event: 'whatsapp.replacement-pairing-started', accountId: id })
      emit()
      return candidate
    } catch (error) {
      session.pairingCandidate = candidate
      await discardCandidateInternal(session, candidate, error)
      throw error
    }
  }

  async function waitUntilReady(id, timeoutMs = connectionReadyTimeoutMs) {
    const session = get(id)
    let timer
    try {
      await Promise.race([
        session.readyPromise,
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('WhatsApp connection is not ready; retry shortly.')), timeoutMs)
        }),
      ])
    } finally {
      clearTimeout(timer)
    }
  }

  async function requestPairingCodeInternal(id, phoneNumber) {
    const session = get(id)
    if (session.pairRequestActive) throw Object.assign(new Error('A pairing-code request is already in progress.'), { status: 409 })
    session.pairRequestActive = true
    session.pairingError = ''
    session.pairingSucceeded = false
    emit()
    let candidate = null
    try {
      candidate = await serializeSessionOperation(id, () => createPairingCandidateInternal(id, 'code'))
      await waitUntilCandidateReady(candidate)
      if (session.pairingCandidate !== candidate || candidate.closed) {
        throw new Error('The replacement WhatsApp pairing attempt closed before a code was requested.')
      }
      session.lifecycle.codeRequestedAt = Date.now()
      const code = await Promise.race([
        candidate.socket.requestPairingCode(phoneNumber), candidate.codeCancelled,
      ])
      if (session.pairingCandidate !== candidate || candidate.closed || shuttingDown) {
        throw new Error('This WhatsApp pairing attempt has ended. Request a fresh code.')
      }
      session.lifecycle.codeAvailableAt = Date.now()
      candidate.pairingCode = String(code).replace(/\s/g, '')
      candidate.pairingCodeIssued = true
      candidate.qr = ''
      emit()
      return candidate.pairingCode
    } catch (error) {
      if (candidate && session.pairingCandidate === candidate && !candidate.closed) {
        await discardCandidateInternal(session, candidate, error)
      } else if (!candidate && !session.pairingCandidate) {
        session.pairingError = candidateFailureMessage(error)
        emit()
      }
      // A late response from a cancelled/replaced candidate must not mutate a
      // newer attempt or delete its temporary authentication directory.
      logger.error?.({
        event: 'whatsapp.pairing-code-request-failed',
        accountId: id,
        disconnect: disconnectDetails(error),
        rateLimited: isPairingRateLimit(error),
      })
      if (isPairingRateLimit(error)) throw pairingRateLimitError()
      const status = Number(error?.status)
      const unavailable = error?.output?.statusCode === 428 ? 'Connection Closed. ' : ''
      throw Object.assign(new Error(unavailable + candidateFailureMessage(error)), {
        status: Number.isInteger(status) && status >= 400 && status <= 599 ? status : 503,
      })
    } finally {
      session.pairRequestActive = false
      emit()
    }
  }

  async function waitUntilCandidateReady(candidate, timeoutMs = connectionReadyTimeoutMs) {
    let timer
    try {
      await Promise.race([
        candidate.readyPromise,
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('WhatsApp pairing socket did not become ready. Check the server network connection and retry.')), timeoutMs)
        }),
      ])
    } finally {
      clearTimeout(timer)
    }
  }

  async function cancelPairingInternal(id) {
    const session = get(id)
    if (session.pairingCandidate) {
      const candidate = session.pairingCandidate
      session.pairingCandidate = null
      endCandidate(candidate)
      candidate.rejectReady?.(new Error('This WhatsApp replacement attempt was cancelled.'))
      await closeSocket(candidate.socket)
      await candidate.writer.flush().catch(() => {})
      await rm(candidate.authDir, { recursive: true, force: true }).catch(() => {})
      session.pairingError = ''
      session.pairingSucceeded = false
      emit()
      return sessionSnapshot(session)
    }
    if (session.replacementPending) {
      await rollbackReplacementInternal(
        id,
        session.replacementPending,
        new Error('The replacement WhatsApp link was cancelled before it became active.')
      )
      session.pairingError = ''
      emit()
    }
    return sessionSnapshot(session)
  }

  async function startPairingInternal(id) {
    const session = get(id)
    const candidate = await createPairingCandidateInternal(id, 'qr')
    return {
      ...sessionSnapshot(session),
      qr: candidate.qr,
    }
  }

  async function reconnect(id) {
    const session = get(id)
    if (session.state === 'needs-pairing') {
      throw Object.assign(new Error('WhatsApp rejected this account authentication. Use safe Re-pair to stage a replacement without changing the saved authentication until the new link connects.'), { status: 409 })
    }
    if (session.state === 'reconnect-exhausted') {
      // Automatic retries are deliberately bounded. A user-initiated reconnect
      // starts a fresh retry budget with the existing linked credentials.
      session.reconnectAttempts = 0
      session.state = 'disconnected'
    }
    if (!session.registered && !session.socket) {
      throw Object.assign(new Error('This WhatsApp account has not been paired yet. Use the explicit Pair action to request a code or QR.'), { status: 409 })
    }
    if (session.socket) return sessionSnapshot(session)
    session.manuallyStopped = false
    await start(id)
    return sessionSnapshot(session)
  }

  async function stopInternal(id) {
    const session = get(id)
    session.manuallyStopped = true
    session.qr = ''
    if (session.replacementPending) {
      const replacement = session.replacementPending
      clearTimeout(replacement.timeoutTimer)
      await writeActiveAuthDirectory(session, replacement.previousAuthDir)
      session.authDir = replacement.previousAuthDir
      session.registered = replacement.previousRegistered
      session.replacementPending = null
      session.pairingSucceeded = false
      session.pairingError = ''
    }
    if (session.pairingCandidate) {
      const candidate = session.pairingCandidate
      session.pairingCandidate = null
      endCandidate(candidate)
      candidate.rejectReady?.(new Error('WhatsApp pairing was cancelled because the account was stopped.'))
      await closeSocket(candidate.socket)
      await candidate.writer.flush().catch(() => {})
      await rm(candidate.authDir, { recursive: true, force: true }).catch(() => {})
    }
    if (session.reconnectTimer) clearTimeout(session.reconnectTimer)
    session.reconnectTimer = null
    const currentSocket = session.socket
    session.rejectReady?.(new Error('WhatsApp session was stopped before pairing became ready.'))
    session.resolveReady = null
    session.rejectReady = null
    session.socket = null
    await closeSocket(currentSocket)
    await session.ingest.draining
    await session.ingestLive.draining
    let flushError
    try { await session.credentialWriter?.save() } catch (error) { flushError = error }
    session.state = 'stopped'
    emit()
    if (flushError) throw flushError
    return sessionSnapshot(session)
  }

  async function restartInternal(id) {
    const session = get(id)
    await stopInternal(id)
    session.manuallyStopped = false
    await startInternal(id)
    return sessionSnapshot(session)
  }

  async function repairInternal(id, _backupRoot) {
    const session = get(id)
    if (session.pairRequestActive) {
      throw Object.assign(new Error('This account is already processing a pairing request.'), { status: 409 })
    }
    // Kept for older clients: repair now starts a safe replacement candidate.
    // The previously linked auth directory and socket remain untouched until
    // WhatsApp confirms the new link and Aharane promotes it.
    const candidate = await createPairingCandidateInternal(id)
    return {
      ...sessionSnapshot(session),
      replacementSession: true,
      previousSessionPreserved: true,
      backupCreated: false,
      qr: candidate.qr,
    }
  }

  const sessionOperationTails = new Map()
  function serializeSessionOperation(id, operation) {
    const key = accountId(id)
    const previous = sessionOperationTails.get(key) || Promise.resolve()
    const current = previous.catch(() => {}).then(operation)
    let tracked
    tracked = current.catch(() => {}).finally(() => {
      if (sessionOperationTails.get(key) === tracked) sessionOperationTails.delete(key)
    })
    sessionOperationTails.set(key, tracked)
    return current
  }
  function start(id, options) { return serializeSessionOperation(id, () => startInternal(id, options)) }
  function startPairing(id) { return serializeSessionOperation(id, () => startPairingInternal(id)) }
  function cancelPairing(id) { return serializeSessionOperation(id, () => cancelPairingInternal(id)) }
  function requestPairingCode(id, phoneNumber) { return requestPairingCodeInternal(id, phoneNumber) }
  function stop(id) { return serializeSessionOperation(id, () => stopInternal(id)) }
  function restart(id) { return serializeSessionOperation(id, () => restartInternal(id)) }
  function repair(id, backupRoot) { return serializeSessionOperation(id, () => repairInternal(id, backupRoot)) }

  async function shutdown() {
    shuttingDown = true
    const results = await Promise.allSettled(SESSION_IDS.map(id => serializeSessionOperation(id, () => stopInternal(id))))
    if (results.some(result => result.status === 'rejected')) {
      throw new Error('One or more WhatsApp accounts could not finish shutdown. Check credential persistence diagnostics.')
    }
  }

  return {
    get,
    snapshot,
    pairingQr,
    pairingChallenge,
    start,
    waitUntilReady,
    startPairing,
    cancelPairing,
    requestPairingCode,
    reconnect,
    stop,
    restart,
    repair,
    shutdown,
  }
}
