import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, basename } from 'node:path'

const SOURCES = new Set(['github', 'zip', 'manual-files', 'manual-restart', 'rollback', 'manual'])
const STATUSES = new Set(['downloading', 'validating', 'preparing', 'awaiting-healthcheck', 'restarting', 'succeeded', 'failed', 'rolled_back', 'rollback_failed'])

function short(value, max = 240) {
  return String(value ?? '').replace(/[\r\n\t]+/g, ' ').slice(0, max)
}

function safeName(value) {
  const name = basename(String(value || ''))
  return name !== '.' && name !== '..' && /^[A-Za-z0-9._-]{1,180}$/.test(name) ? name : ''
}

function normalizeSourceRef(value) {
  if (!value || typeof value !== 'object') return null
  const sha = String(value.sha || '').toLowerCase()
  if (!/^[a-f0-9]{40,64}$/.test(sha)) return null
  const owner = short(value.owner, 39)
  const repo = short(value.repo, 100)
  if (!/^[A-Za-z0-9-]{1,39}$/.test(owner) || !/^[A-Za-z0-9_.-]{1,100}$/.test(repo)) return null
  return {
    owner,
    repo,
    branch: short(value.branch || 'main', 100),
    sha,
    message: short(value.message, 240),
    url: typeof value.url === 'string' && /^https:\/\/github\.com\//.test(value.url) ? value.url.slice(0, 500) : null,
  }
}

/**
 * Small bounded deployment ledger stored outside the release tree. It records
 * metadata only: never credentials, ENV values, session data, or file contents.
 */
export function createDeploymentHistoryStore({ dataDir, maxEntries = 250 } = {}) {
  if (!dataDir) throw new TypeError('Deployment history requires a persistent data directory.')
  const file = join(dataDir, 'updates', 'history.json')
  const limit = Math.max(20, Math.min(1000, Math.floor(Number(maxEntries) || 250)))
  let queue = Promise.resolve()

  async function readRows() {
    try {
      const parsed = JSON.parse(await readFile(file, 'utf8'))
      return Array.isArray(parsed) ? parsed.filter(row => row && typeof row === 'object' && typeof row.updateId === 'string') : []
    } catch (error) {
      if (error?.code === 'ENOENT') return []
      throw new Error('The deployment history file could not be read.')
    }
  }

  async function writeRows(rows) {
    await mkdir(dirname(file), { recursive: true, mode: 0o700 })
    const temporary = `${file}.${randomUUID()}.tmp`
    try {
      await writeFile(temporary, JSON.stringify(rows.slice(0, limit), null, 2) + '\n', { encoding: 'utf8', mode: 0o600, flag: 'wx' })
      await rename(temporary, file)
    } finally {
      await rm(temporary, { force: true }).catch(() => {})
    }
  }

  function normalizeEvent(event = {}) {
    const updateId = short(event.updateId, 80)
    if (!/^[0-9a-f-]{20,80}$/i.test(updateId)) throw new Error('A valid deployment ID is required for history.')
    const source = SOURCES.has(event.source) ? event.source : 'manual'
    const status = STATUSES.has(event.status) ? event.status : 'preparing'
    const startedAt = typeof event.startedAt === 'string' && !Number.isNaN(Date.parse(event.startedAt))
      ? new Date(event.startedAt).toISOString()
      : new Date().toISOString()
    return {
      updateId,
      source,
      status,
      version: short(event.version, 80) || null,
      sourceRef: normalizeSourceRef(event.sourceRef),
      release: safeName(event.release || event.candidateRelease),
      previousRelease: safeName(event.previousRelease),
      startedAt,
      finishedAt: typeof event.finishedAt === 'string' && !Number.isNaN(Date.parse(event.finishedAt))
        ? new Date(event.finishedAt).toISOString() : null,
      message: short(event.message, 360),
      changedFiles: Array.isArray(event.changedFiles)
        ? event.changedFiles.slice(0, 100).map(value => short(value, 200)).filter(Boolean)
        : [],
      changedCount: Math.max(0, Math.min(100000, Number(event.changedCount) || 0)),
    }
  }

  async function upsert(event) {
    const normalized = normalizeEvent(event)
    const operation = queue.catch(() => {}).then(async () => {
      const rows = await readRows()
      const index = rows.findIndex(row => row.updateId === normalized.updateId)
      let next
      if (index >= 0) {
        const previous = rows[index]
        next = {
          ...previous,
          ...normalized,
          sourceRef: normalized.sourceRef || previous.sourceRef || null,
          release: normalized.release || previous.release || '',
          previousRelease: normalized.previousRelease || previous.previousRelease || '',
          changedFiles: normalized.changedFiles.length ? normalized.changedFiles : (previous.changedFiles || []),
          changedCount: normalized.changedCount || previous.changedCount || 0,
          startedAt: previous.startedAt || normalized.startedAt,
          finishedAt: normalized.finishedAt || (['succeeded', 'failed', 'rolled_back', 'rollback_failed'].includes(normalized.status) ? new Date().toISOString() : previous.finishedAt || null),
        }
        rows.splice(index, 1)
      } else {
        next = {
          ...normalized,
          finishedAt: normalized.finishedAt || (['succeeded', 'failed', 'rolled_back', 'rollback_failed'].includes(normalized.status) ? new Date().toISOString() : null),
        }
      }
      rows.unshift(next)
      await writeRows(rows)
      return next
    })
    queue = operation
    return operation
  }

  async function list({ limit: requested = 100 } = {}) {
    await queue.catch(() => {})
    const rows = await readRows()
    return rows.slice(0, Math.max(1, Math.min(250, Number(requested) || 100)))
  }

  return { file, list, upsert }
}
