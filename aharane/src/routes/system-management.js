import { randomUUID } from 'node:crypto'
import { lstat, readFile, readdir, realpath, rename, rm, stat, statfs, symlink } from 'node:fs/promises'
import { basename, join, sep } from 'node:path'
import {
  APP_BASE, CURRENT_RELEASE, DATA_DIR, MANUAL_EDIT_STATE_FILE,
  RELEASES_DIR, UPDATE_STATE_FILE,
} from '../config.js'

const ACTIVE_STATES = new Set(['downloading', 'validating', 'preparing', 'awaiting-healthcheck', 'restarting'])
const RELEASE_NAME = /^[A-Za-z0-9._-]{1,180}$/

async function readJson(path) {
  try { return JSON.parse(await readFile(path, 'utf8')) }
  catch (error) { if (error?.code === 'ENOENT') return null; throw error }
}

function inside(candidate, parent) {
  return candidate === parent || candidate.startsWith(parent + sep)
}

async function currentVersion(release) {
  const pkg = await readJson(join(release, 'package.json'))
  return pkg?.name === 'aharane-whatsapp-bot' ? String(pkg.version || 'unknown') : 'unknown'
}

async function sourceMarker(release) {
  try {
    const value = (await readFile(join(release, '.deployed-source-ref'), 'utf8')).trim()
    const match = value.match(/^github:([A-Za-z0-9-]{1,39})\/([A-Za-z0-9_.-]{1,100})@([a-f0-9]{40,64})$/i)
    if (match) return { source: 'github', owner: match[1], repo: match[2], sha: match[3].toLowerCase() }
    return value ? { source: value.startsWith('zip:') ? 'zip' : 'unknown', label: value.slice(0, 120) } : null
  } catch { return null }
}

export function registerSystemManagementRoutes(app, ctx) {
  const {
    deploymentHistory: history,
    currentBotVersion, currentReleaseDirectory, currentUpdateState, readJsonFile,
    requireAdmin, serializeSourceMutations, setDeployLockSource,
    writeJsonAtomic,
  } = ctx
  if (!history) throw new TypeError('System management requires the shared deployment history store.')

  async function syncHistoryFromState(state) {
    if (!state?.updateId || !state?.source || !state?.status) return
    await history.upsert({
      updateId: state.updateId,
      source: state.source,
      status: state.status,
      version: state.version,
      sourceRef: state.sourceRef,
      previousRelease: state.previousRelease,
      release: state.candidateRelease,
      startedAt: state.startedAt,
      finishedAt: state.finishedAt,
      message: state.message,
      changedFiles: state.changedFiles,
      changedCount: state.changedCount,
    })
  }

  async function releases() {
    const root = await realpath(RELEASES_DIR)
    const active = await currentReleaseDirectory()
    const entries = await readdir(root, { withFileTypes: true })
    const result = []
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.isSymbolicLink() || entry.name.startsWith('manual-edit-workspace')) continue
      if (!RELEASE_NAME.test(entry.name)) continue
      const path = join(root, entry.name)
      const info = await lstat(path).catch(() => null)
      if (!info?.isDirectory() || info.isSymbolicLink()) continue
      const actual = await realpath(path).catch(() => null)
      if (!actual || !inside(actual, root)) continue
      const version = await currentVersion(actual)
      if (version === 'unknown') continue
      const fileInfo = await stat(actual)
      result.push({
        name: entry.name,
        version,
        active: actual === active,
        modifiedAt: fileInfo.mtime.toISOString(),
        source: await sourceMarker(actual),
        rollbackAvailable: actual !== active,
      })
    }
    return result.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt)).slice(0, 100)
  }

  async function completeRestartAfterBoot() {
    const state = await readJson(UPDATE_STATE_FILE)
    if (!state || state.source !== 'manual-restart' || state.status !== 'restarting') return state
    if (Number(state.pid) === process.pid) return state
    const completed = { ...state, status: 'succeeded', finishedAt: new Date().toISOString(), message: 'Aharane restarted and returned to service.' }
    await writeJsonAtomic(UPDATE_STATE_FILE, completed)
    await syncHistoryFromState(completed)
    return completed
  }

  app.get('/api/system/status', requireAdmin, async (_req, res) => {
    try {
      const restart = await completeRestartAfterBoot()
      const state = restart || await currentUpdateState()
      await syncHistoryFromState(state)
      const release = await currentReleaseDirectory()
      const runtime = ctx.metrics?.snapshot?.() || {}
      const memory = process.memoryUsage()
      let disk = null
      try {
        const info = await statfs(DATA_DIR)
        disk = { totalBytes: Number(info.blocks) * Number(info.bsize), freeBytes: Number(info.bavail) * Number(info.bsize) }
        disk.usedBytes = Math.max(0, disk.totalBytes - disk.freeBytes)
      } catch {}
      const account = id => {
        const session = ctx.accountRuntime?.get?.(id)
        return { connected: Boolean(session?.socket?.user), state: String(session?.state || 'unknown').slice(0, 40) }
      }
      res.json({
        ok: true,
        service: 'aharane',
        healthy: true,
        deploymentInProgress: Boolean(ctx.updateInProgress) || ACTIVE_STATES.has(state?.status),
        version: await currentBotVersion(),
        release: basename(release),
        source: await sourceMarker(release),
        pid: process.pid,
        uptimeSeconds: Math.floor(process.uptime()),
        memory: { rss: memory.rss, heapUsed: memory.heapUsed, heapTotal: memory.heapTotal },
        disk,
        runtime,
        accounts: { private: account('private'), public: account('public') },
        update: state,
      })
    } catch (error) {
      res.status(500).json({ ok: false, error: String(error?.message || 'System status is unavailable.').slice(0, 300) })
    }
  })

  app.get('/api/system/releases', requireAdmin, async (_req, res) => {
    try { res.json({ ok: true, releases: await releases() }) }
    catch (error) { res.status(500).json({ ok: false, error: String(error?.message || 'Could not list releases.').slice(0, 300) }) }
  })

  app.get('/api/system/history', requireAdmin, async (req, res) => {
    try {
      const state = await completeRestartAfterBoot() || await currentUpdateState()
      await syncHistoryFromState(state)
      const requested = Number(req.query?.limit) || 100
      res.json({ ok: true, entries: await history.list({ limit: requested }) })
    } catch (error) {
      res.status(500).json({ ok: false, error: String(error?.message || 'Could not read deployment history.').slice(0, 300) })
    }
  })

  app.use('/api/system/restart', serializeSourceMutations)
  app.post('/api/system/restart', requireAdmin, async (req, res) => {
    let pendingState = null
    try {
      if (req.body?.confirm !== true) return res.status(400).json({ ok: false, error: 'Explicit service-restart confirmation is required.' })
      if (ctx.updateInProgress) return res.status(409).json({ ok: false, error: 'An update or rollback is already running.' })
      const manual = await readJsonFile(MANUAL_EDIT_STATE_FILE)
      if (manual?.status === 'pending') return res.status(409).json({ ok: false, error: 'Apply or discard the pending Files Manager draft before restarting Aharane.' })
      if (!req.deployLockAcquired) return res.status(409).json({ ok: false, error: 'Could not acquire the service operation lock.' })
      const release = await currentReleaseDirectory()
      const updateId = randomUUID()
      const state = {
        status: 'restarting', source: 'manual-restart', updateId,
        version: await currentBotVersion(), previousRelease: release,
        candidateRelease: release, pid: process.pid,
        startedAt: new Date().toISOString(),
        message: 'Aharane is restarting under systemd supervision.',
      }
      pendingState = state
      await setDeployLockSource('manual-restart')
      await writeJsonAtomic(UPDATE_STATE_FILE, state)
      await syncHistoryFromState(state)
      ctx.updateInProgress = true
      req.keepDeployLock = true
      res.status(202).json({ ok: true, status: 'restarting', updateId, message: 'Aharane is restarting. The service will report healthy when it returns.' })
      setTimeout(() => process.exit(1), 300)
    } catch (error) {
      if (pendingState) {
        const failed = { ...pendingState, status: 'failed', message: String(error?.message || 'Could not start the service restart.').slice(0, 300), finishedAt: new Date().toISOString() }
        await writeJsonAtomic(UPDATE_STATE_FILE, failed).catch(() => {})
        await syncHistoryFromState(failed).catch(() => {})
      }
      ctx.updateInProgress = false
      res.status(error?.status || 500).json({ ok: false, error: String(error?.message || 'Could not restart Aharane.').slice(0, 300) })
    }
  })

  app.use('/api/system/rollback', serializeSourceMutations)
  app.post('/api/system/rollback', requireAdmin, async (req, res) => {
    let nextLink = ''
    let pendingState = null
    try {
      if (ctx.updateInProgress) return res.status(409).json({ ok: false, error: 'An update or another system operation is already running.' })
      const manual = await readJsonFile(MANUAL_EDIT_STATE_FILE)
      if (manual?.status === 'pending') return res.status(409).json({ ok: false, error: 'Apply or discard the pending Files Manager draft before rolling back.' })
      if (req.body?.confirm !== true) return res.status(400).json({ ok: false, error: 'Explicit rollback confirmation is required.' })
      if (!req.deployLockAcquired) return res.status(409).json({ ok: false, error: 'Could not acquire the service operation lock.' })
      const name = String(req.body?.release || '')
      if (!RELEASE_NAME.test(name) || name !== basename(name)) return res.status(400).json({ ok: false, error: 'Choose a valid release from the release list.' })
      const root = await realpath(RELEASES_DIR)
      const targetPath = join(root, name)
      const info = await lstat(targetPath).catch(() => null)
      if (!info?.isDirectory() || info.isSymbolicLink()) return res.status(404).json({ ok: false, error: 'The selected release is unavailable.' })
      const target = await realpath(targetPath)
      if (!inside(target, root) || target === await currentReleaseDirectory()) return res.status(400).json({ ok: false, error: 'The selected release is not a valid rollback target.' })
      const version = await currentVersion(target)
      if (version === 'unknown') return res.status(400).json({ ok: false, error: 'The selected directory is not a valid Aharane release.' })
      const previousRelease = await currentReleaseDirectory()
      const updateId = randomUUID()
      const source = await sourceMarker(target)
      const state = {
        status: 'awaiting-healthcheck', source: 'rollback', updateId, version,
        previousRelease, candidateRelease: target,
        sourceRef: source?.source === 'github' ? { owner: source.owner, repo: source.repo, branch: 'main', sha: source.sha } : null,
        startedAt: new Date().toISOString(),
        message: 'Restoring the selected previous Aharane release and verifying its health.',
      }
      pendingState = state
      await setDeployLockSource('rollback')
      await writeJsonAtomic(UPDATE_STATE_FILE, state)
      await history.upsert({ ...state, release: target, changedCount: 0 })
      nextLink = join(APP_BASE, '.current-rollback-' + updateId)
      await symlink(target, nextLink, 'dir')
      await rename(nextLink, CURRENT_RELEASE)
      ctx.updateInProgress = true
      req.keepDeployLock = true
      res.status(202).json({ ok: true, status: 'awaiting-healthcheck', updateId, version, message: 'The previous release is active. Aharane is restarting and checking it before confirming the rollback.' })
      setTimeout(() => process.exit(1), 300)
    } catch (error) {
      if (nextLink) await rm(nextLink, { force: true }).catch(() => {})
      if (pendingState) {
        const failed = { ...pendingState, status: 'failed', message: String(error?.message || 'Could not activate the selected release.').slice(0, 300), finishedAt: new Date().toISOString() }
        await writeJsonAtomic(UPDATE_STATE_FILE, failed).catch(() => {})
        await history.upsert(failed).catch(() => {})
      }
      ctx.updateInProgress = false
      res.status(error?.status || 400).json({ ok: false, error: String(error?.message || 'Could not roll back Aharane.').slice(0, 300) })
    }
  })
}
