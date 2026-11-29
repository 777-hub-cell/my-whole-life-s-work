import { mkdir, readFile, rename, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { WHATSAPP_LIBRARY } from './whatsapp-contract.js'

const TERMINAL = new Set(['completed', 'failed', 'rolled-back'])
const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
const HASH = /^[a-f0-9]{64}$/
const SHA = /^[a-f0-9]{40}$/
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i
const RELEASE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/
const REPOSITORY = 'https://github.com/777-hub-cell/my-whole-life-s-work/releases/download/'

function reject(code, status = 400) {
  const error = new Error(code)
  error.code = code
  error.status = status
  throw error
}
function exact(input, fields) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some(key => !fields.includes(key))) reject('INVALID_UPDATE_FIELDS')
}
function version(value) {
  if (typeof value !== 'string' || !VERSION.test(value) || value.split('.').some(part => !Number.isSafeInteger(Number(part)))) reject('INVALID_RELEASE_VERSION')
  return value
}
function compare(a, b) {
  const left = version(a).split('.').map(Number), right = version(b).split('.').map(Number)
  for (let i = 0; i < 3; i++) if (left[i] !== right[i]) return left[i] > right[i] ? 1 : -1
  return 0
}
function artifactUrl(value) {
  let url
  try { url = new URL(value) } catch { reject('INVALID_ARTIFACT_URL') }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
      !url.href.startsWith(REPOSITORY) || url.pathname.includes('%') ||
      !/^\/777-hub-cell\/my-whole-life-s-work\/releases\/download\/[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(url.pathname)) reject('UNTRUSTED_ARTIFACT_URL')
  return url.href
}
function notes(value) {
  if (typeof value !== 'string' || value.length > 4000) reject('INVALID_RELEASE_NOTES')
  return value
}
function boundedInteger(value) {
  if (!Number.isSafeInteger(value) || value < 1) reject('INVALID_RELEASE_SIZE_OR_VERSION')
  return value
}

/** Loaded only from reviewed server-owned definitions; never from a client URL. */
export function validateApprovedUpdates(input) {
  exact(input, ['schemaVersion', 'runtime', 'android'])
  if (input.schemaVersion !== 1) reject('UNSUPPORTED_UPDATE_SCHEMA')
  let runtime = null, android = null
  if (input.runtime !== null) {
    const row = input.runtime
    exact(row, ['id', 'version', 'sourceCommit', 'minimumRuntimeVersion', 'maximumRuntimeVersion', 'minimumAppVersion', 'artifactUrl', 'sha256', 'dependencies', 'nodeMajor', 'ci', 'releaseNotes'])
    if (!RELEASE.test(row.id || '') || !SHA.test(row.sourceCommit || '') || !HASH.test(row.sha256 || '')) reject('INVALID_RUNTIME_RELEASE')
    if (row.nodeMajor !== 24) reject('UNSUPPORTED_NODE_VERSION')
    exact(row.dependencies, ['express', 'pino', 'yauzl', 'ws', 'quickjs-emscripten', WHATSAPP_LIBRARY.packageName])
    const expectedDependencies = ['express', 'pino', 'yauzl', 'ws', 'quickjs-emscripten', WHATSAPP_LIBRARY.packageName]
    if (Object.keys(row.dependencies).length !== expectedDependencies.length ||
        row.dependencies[WHATSAPP_LIBRARY.packageName] !== WHATSAPP_LIBRARY.version ||
        Object.values(row.dependencies).some(value => typeof value !== 'string' || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(value))) reject('UNAPPROVED_DEPENDENCIES')
    exact(row.ci, ['runId', 'sourceCommit', 'conclusion', 'checks'])
    const checks = ['backend', 'android', 'dependency-lock', 'security', 'artifact']
    if (!Number.isSafeInteger(row.ci.runId) || row.ci.runId < 1 || row.ci.sourceCommit !== row.sourceCommit ||
        row.ci.conclusion !== 'success' || !Array.isArray(row.ci.checks) ||
        row.ci.checks.length !== checks.length || new Set(row.ci.checks).size !== checks.length || checks.some(check => !row.ci.checks.includes(check))) reject('RELEASE_CI_GATES_NOT_MET')
    runtime = { ...row, version: version(row.version), minimumRuntimeVersion: version(row.minimumRuntimeVersion),
      maximumRuntimeVersion: version(row.maximumRuntimeVersion), minimumAppVersion: version(row.minimumAppVersion),
      artifactUrl: artifactUrl(row.artifactUrl), releaseNotes: notes(row.releaseNotes) }
    if (compare(runtime.minimumRuntimeVersion, runtime.maximumRuntimeVersion) > 0) reject('INVALID_RUNTIME_RANGE')
  }
  if (input.android !== null) {
    const row = input.android
    exact(row, ['packageId', 'version', 'versionCode', 'url', 'sha256', 'certificateSha256', 'signing', 'downloadBytes', 'releaseNotes', 'sourceCommit', 'ciRunId'])
    if (row.packageId !== 'com.aharane.studio' || !HASH.test(row.sha256 || '') || !HASH.test(row.certificateSha256 || '') ||
        !['release', 'debug'].includes(row.signing) || !SHA.test(row.sourceCommit || '')) reject('INVALID_ANDROID_RELEASE')
    android = { ...row, version: version(row.version), versionCode: boundedInteger(row.versionCode),
      downloadBytes: boundedInteger(row.downloadBytes), ciRunId: boundedInteger(row.ciRunId),
      url: artifactUrl(row.url), releaseNotes: notes(row.releaseNotes) }
    if (!android.url.endsWith('.apk')) reject('INVALID_ANDROID_ARTIFACT')
  }
  return JSON.parse(JSON.stringify({ schemaVersion: 1, runtime, android }))
}

async function atomicWrite(path, value) {
  const temporary = path + '.' + randomUUID() + '.tmp'
  try {
    await writeFile(temporary, JSON.stringify(value), { encoding: 'utf8', mode: 0o600, flag: 'wx' })
    await rename(temporary, path)
  } finally { await rm(temporary, { force: true }).catch(() => {}) }
}

/**
 * Runtime deployment adapters are trusted server dependencies, never client input.
 * No adapter is configured by default: this module cannot restart a live service.
 * verify must check staged bytes/attestation/lockfile against the approved release.
 * preflight must enforce separate staging, retained data/session directories,
 * disk/config checks and compatibility. activate/rollback use recoverable switches.
 */
export async function createUpdateCoordinator({
  dataDir,
  currentVersion,
  libraryVersion = () => null,
  clientContractVersion = '0.1.0',
  loadApproved = async () => JSON.parse(await readFile(new URL('../releases/approved-updates.json', import.meta.url), 'utf8')),
  adapter = null,
  clock = () => new Date().toISOString(),
} = {}) {
  if (!dataDir) throw new TypeError('Update state requires a persistent data directory.')
  version(currentVersion)
  version(clientContractVersion)
  const directory = join(dataDir, 'update-centre')
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const stateFile = join(directory, 'state.json')
  let state = { schemaVersion: 1, checkedAt: null, operation: null, history: [] }
  try {
    const saved = JSON.parse(await readFile(stateFile, 'utf8'))
    if (saved.schemaVersion !== 1 || !Array.isArray(saved.history)) reject('INVALID_UPDATE_STATE')
    state = saved
  } catch (error) { if (error.code !== 'ENOENT') throw error }
  // A restart is never reported as a completed update. Block reapplication until
  // an operator has reconciled an interrupted switch with the trusted adapter.
  let recoveryRequired = ['INTERRUPTED_UPDATE_REQUIRES_RECOVERY', 'ROLLBACK_FAILED_REQUIRES_RECOVERY'].includes(state.operation?.error)
  if (state.operation && !TERMINAL.has(state.operation.status)) {
    recoveryRequired = true
    state.operation = { ...state.operation, status: 'failed', error: 'INTERRUPTED_UPDATE_REQUIRES_RECOVERY', updatedAt: clock(), finishedAt: clock() }
    state.history = [...state.history, state.operation].slice(-100)
    await atomicWrite(stateFile, state)
  }
  let persistence = Promise.resolve()
  const persist = () => {
    const snapshot = structuredClone(state)
    persistence = persistence.catch(() => {}).then(() => atomicWrite(stateFile, snapshot))
    return persistence
  }
  let active = null
  let approved = { schemaVersion: 1, runtime: null, android: null }
  let feedError = null
  async function loadFeed() {
    try { approved = validateApprovedUpdates(await loadApproved()); feedError = null }
    catch { feedError = 'Approved release metadata could not be validated. Retry after the server configuration is corrected.' }
  }
  await loadFeed()
  const supportedAdapter = adapter && ['stage', 'verify', 'preflight', 'activate', 'health', 'rollback'].every(key => typeof adapter[key] === 'function')
  function compatible(release) {
    return release && compare(currentVersion, release.minimumRuntimeVersion) >= 0 && compare(currentVersion, release.maximumRuntimeVersion) <= 0 && compare(clientContractVersion, release.minimumAppVersion) >= 0
  }
  function status() {
    const release = !feedError && approved.runtime
    const newer = release && compare(release.version, currentVersion) > 0
    const eligible = Boolean(newer && compatible(release))
    const canApply = Boolean(eligible && supportedAdapter && !recoveryRequired && !active)
    let reason = feedError || (!release ? 'No approved runtime release is configured.' :
      !newer ? 'The running runtime is current.' : !compatible(release) ? 'The approved release is incompatible with this runtime or supported client contract.' :
      recoveryRequired ? 'An interrupted runtime update requires administrator recovery.' :
      !supportedAdapter ? 'A trusted runtime deployment adapter has not been configured.' : active ? 'A runtime update is in progress.' : '')
    const apk = !feedError && approved.android
    return {
      ok: true, schemaVersion: 1, checkedAt: state.checkedAt,
      library: { currentVersion: libraryVersion(), status: 'current' },
      runtime: {
        currentVersion, latestVersion: release?.version || null,
        status: eligible ? 'update-available' : release && !newer ? 'up-to-date' : 'unavailable',
        available: eligible, canApply, minimumAppVersion: release?.minimumAppVersion || null, reason, releaseNotes: release?.releaseNotes || '', releaseId: release?.id || null,
      },
      android: {
        packageId: 'com.aharane.studio', currentVersion: null, latestVersion: apk?.version || null,
        versionCode: apk?.versionCode || null, status: apk ? 'approved' : 'unavailable',
        available: Boolean(apk), url: apk?.url || null, sha256: apk?.sha256 || null,
        certificateSha256: apk?.certificateSha256 || null, signing: apk?.signing || null,
        downloadBytes: apk?.downloadBytes || null, releaseNotes: apk?.releaseNotes || '',
        reason: feedError || (apk ? 'The client must validate package, version, checksum and installed signing identity before requesting installation.' : 'No approved Android release is configured.'),
      },
      operation: state.operation ? { ...state.operation } : null,
    }
  }
  async function check() {
    await loadFeed()
    state.checkedAt = clock()
    await persist()
    return status()
  }
  async function transition(operation, step, extra = {}) {
    Object.assign(operation, { status: step, updatedAt: clock() }, extra)
    state.operation = { ...operation }
    if (TERMINAL.has(step)) {
      state.operation.finishedAt = clock()
      state.history = [...state.history.filter(row => row.id !== operation.id), state.operation].slice(-100)
    }
    await persist()
  }
  async function execute(operation, release) {
    let staged, switchAttempted = false
    try {
      await transition(operation, 'staging')
      staged = await adapter.stage(release)
      await transition(operation, 'validating')
      if (await adapter.verify(staged, release) !== true) reject('ARTIFACT_VERIFICATION_FAILED')
      await transition(operation, 'preflight')
      if (await adapter.preflight(staged, release) !== true) reject('PREFLIGHT_FAILED')
      await transition(operation, 'applying')
      // A partially failed activation must still restore the previous release.
      switchAttempted = true
      await adapter.activate(staged, release)
      await transition(operation, 'restarting')
      if (await adapter.health(release) !== true) reject('HEALTH_CHECK_FAILED')
      currentVersion = release.version
      await transition(operation, 'completed')
    } catch (error) {
      const safeError = ['ARTIFACT_VERIFICATION_FAILED', 'PREFLIGHT_FAILED', 'HEALTH_CHECK_FAILED'].includes(error.code) ? error.code : 'RUNTIME_UPDATE_FAILED'
      if (switchAttempted) {
        await transition(operation, 'rolling-back', { error: safeError })
        try {
          if (await adapter.rollback(staged, release, operation.previousVersion) !== true) reject('ROLLBACK_FAILED')
          currentVersion = operation.previousVersion
          await transition(operation, 'rolled-back', { error: safeError })
        } catch {
          recoveryRequired = true
          await transition(operation, 'failed', { error: 'ROLLBACK_FAILED_REQUIRES_RECOVERY' })
        }
      } else await transition(operation, 'failed', { error: safeError })
    } finally { active = null }
  }
  async function apply(input, actor) {
    exact(input, ['releaseId', 'confirmation', 'requestId'])
    if (actor?.kind !== 'studio-admin' || actor?.id !== 'studio-admin') reject('RUNTIME_UPDATE_FORBIDDEN', 403)
    if (input.confirmation !== 'apply-approved-runtime-update' || !UUID.test(input.requestId || '') || !RELEASE.test(input.releaseId || '')) reject('UPDATE_CONFIRMATION_REQUIRED')
    const previous = [state.operation, ...state.history].find(row => row?.requestId === input.requestId)
    if (previous) {
      if (previous.releaseId !== input.releaseId) reject('IDEMPOTENCY_KEY_CONFLICT', 409)
      return { ok: true, operation: { ...previous } }
    }
    if (active) reject('RUNTIME_UPDATE_IN_PROGRESS', 409)
    // Re-read the server-owned allowlist at application time, not a client manifest.
    await loadFeed()
    const concurrentPrevious = [state.operation, ...state.history].find(row => row?.requestId === input.requestId)
    if (concurrentPrevious) {
      if (concurrentPrevious.releaseId !== input.releaseId) reject('IDEMPOTENCY_KEY_CONFLICT', 409)
      return { ok: true, operation: { ...concurrentPrevious } }
    }
    if (input.releaseId !== approved.runtime?.id || !status().runtime.canApply) reject('RUNTIME_UPDATE_UNAVAILABLE', 409)
    const release = structuredClone(approved.runtime)
    const operation = {
      id: randomUUID(), requestId: input.requestId, releaseId: release.id,
      actor: 'studio-admin', previousVersion: currentVersion, targetVersion: release.version,
      sourceCommit: release.sourceCommit, ciRunId: release.ci.runId,
      startedAt: clock(), updatedAt: clock(), finishedAt: null, status: 'queued', error: null,
    }
    // Reserve before the first await: concurrent requests cannot both activate.
    active = operation
    try { await transition(operation, 'queued') } catch (error) { active = null; throw error }
    void execute(operation, release).catch(() => {
      recoveryRequired = true
      state.operation = { ...operation, status: 'failed', error: 'UPDATE_STATE_PERSISTENCE_FAILED', updatedAt: clock() }
    })
    return { ok: true, operation: { ...operation } }
  }
  return { status, check, apply, whenIdle: async () => {
    // Test/host hook awaits the live operation without timer-dependent assertions.
    while (active) await new Promise(resolve => setTimeout(resolve, 5))
  } }
}

export function registerUpdateRoutes(app, { requireAdmin, coordinator }) {
  const respond = callback => async (req, res) => {
    try { res.json(await callback(req)) }
    catch (error) {
      res.status(error.status || 500).json({ ok: false, error: error.code || 'UPDATE_OPERATION_FAILED' })
    }
  }
  app.get('/api/updates/status', requireAdmin, respond(() => coordinator.status()))
  app.post('/api/updates/check', requireAdmin, respond(req => {
    exact(req.body || {}, [])
    return coordinator.check()
  }))
  app.post('/api/updates/runtime', requireAdmin, respond(req =>
    coordinator.apply(req.body, { kind: 'studio-admin', id: 'studio-admin' })))
}
