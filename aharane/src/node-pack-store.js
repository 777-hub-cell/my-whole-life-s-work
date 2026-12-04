import { mkdir, readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { validateEngineManifest } from './engine-contract.js'

const PACK_FILE = /^([a-z][a-z0-9_-]{0,23})\.json$/
const PACK_ID = /^[a-z][a-z0-9_-]{0,23}$/
const ENGINE_SOURCE = /^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*export\s+(?:async\s+)?function\s+run\s*\(/
const MAX_PACKS = 50
const MAX_PACK_BYTES = 1024 * 1024
const MAX_ENGINES_PER_PACK = 25
const MAX_TOTAL_ENGINES = 100
const MAX_ENGINE_CODE_BYTES = 64 * 1024

function safeError(error) {
  return String(error?.message || error || 'Unknown pack error').slice(0, 240)
}

/**
 * Loads administrator-maintained Engine packs from DATA_DIR/node-packs.
 *
 * Pack files are data, not executable server modules. Their Engine source is
 * saved through the normal revisioned Engine store and executed by Aharane's
 * existing isolated QuickJS runtime. The pack loader never evaluates source in
 * the Node.js process and intentionally exposes no filesystem or WhatsApp
 * socket capability.
 */
export function createServerNodePackStore({ dataDir, engineStore, registerEngineNode, logger } = {}) {
  if (!dataDir) throw new TypeError('A server node pack store requires a persistent data directory.')
  if (!engineStore || typeof engineStore.get !== 'function' || typeof engineStore.save !== 'function') {
    throw new TypeError('A server node pack store requires the Engine store.')
  }
  if (typeof registerEngineNode !== 'function') throw new TypeError('A server node pack store requires an Engine node registrar.')

  const root = join(dataDir, 'node-packs')
  let tail = Promise.resolve()
  let lastReport = { packs: [], loadedEngines: 0, updatedEngines: 0, unchangedEngines: 0, errors: [] }

  async function init() {
    await mkdir(root, { recursive: true, mode: 0o700 })
  }

  async function scan() {
    await init()
    const entries = await readdir(root, { withFileTypes: true })
    const candidates = entries
      .filter(entry => entry.isFile() && PACK_FILE.test(entry.name))
      .sort((a, b) => a.name.localeCompare(b.name))

    const errors = []
    if (candidates.length > MAX_PACKS) {
      errors.push({ file: '', error: 'The server node-pack directory exceeds the limit of ' + MAX_PACKS + ' packs.' })
    }

    const packs = []
    const allEngineIds = new Set()
    for (const entry of candidates.slice(0, MAX_PACKS)) {
      const fileId = entry.name.match(PACK_FILE)?.[1] || ''
      try {
        const filename = join(root, entry.name)
        const source = await readFile(filename, 'utf8')
        if (Buffer.byteLength(source, 'utf8') > MAX_PACK_BYTES) throw new Error('Pack file exceeds the 1 MiB size limit.')
        const raw = JSON.parse(source)
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Pack file must contain a JSON object.')
        const id = String(raw.id || '')
        const name = String(raw.name || '').trim()
        const version = Number(raw.version)
        if (!PACK_ID.test(id) || id !== fileId) throw new Error('Pack ID must match its filename and use lowercase letters, numbers, - or _.')
        if (!name || name.length > 80) throw new Error('Pack name must contain 1 to 80 characters.')
        if (!Number.isSafeInteger(version) || version < 1) throw new Error('Pack version must be a positive integer.')
        if (!Array.isArray(raw.engines) || raw.engines.length < 1 || raw.engines.length > MAX_ENGINES_PER_PACK) {
          throw new Error('A pack must contain between 1 and ' + MAX_ENGINES_PER_PACK + ' Engines.')
        }

        const localIds = new Set()
        const engines = raw.engines.map((entry, index) => {
          if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error('Engine ' + (index + 1) + ' must be an object.')
          const manifest = validateEngineManifest(entry.manifest)
          if (!manifest.id.startsWith(id + '-')) {
            throw new Error('Engine ID "' + manifest.id + '" must start with the pack namespace "' + id + '-".')
          }
          if (localIds.has(manifest.id) || allEngineIds.has(manifest.id)) throw new Error('Duplicate Engine ID: ' + manifest.id)
          localIds.add(manifest.id)
          const code = entry.code
          if (typeof code !== 'string' || Buffer.byteLength(code, 'utf8') > MAX_ENGINE_CODE_BYTES || !ENGINE_SOURCE.test(code)) {
            throw new Error('Engine "' + manifest.id + '" must declare export function run or export async function run and fit within 64 KiB.')
          }
          return { manifest, code }
        })

        for (const engine of engines) allEngineIds.add(engine.manifest.id)
        packs.push({
          id, name, version,
          description: String(raw.description || '').slice(0, 220),
          engines,
          filename: entry.name,
        })
      } catch (error) {
        errors.push({ file: entry.name, error: safeError(error) })
      }
    }

    const engineCount = packs.reduce((sum, pack) => sum + pack.engines.length, 0)
    if (engineCount > MAX_TOTAL_ENGINES) {
      errors.push({ file: '', error: 'Server node packs contain more than ' + MAX_TOTAL_ENGINES + ' Engines in total.' })
      return { packs: [], errors }
    }
    return { packs, errors }
  }

  async function reload() {
    const operation = tail.catch(() => {}).then(async () => {
      const scanned = await scan()
      const report = {
        packs: [],
        loadedEngines: 0,
        updatedEngines: 0,
        unchangedEngines: 0,
        errors: [...scanned.errors],
      }

      for (const pack of scanned.packs) {
        const packResult = {
          id: pack.id, name: pack.name, version: pack.version,
          filename: pack.filename, engines: [], status: 'loaded',
        }
        try {
          // All definitions were validated before any Engine in this pack is written.
          for (const entry of pack.engines) {
            const existing = await engineStore.get(entry.manifest.id)
            const unchanged = existing &&
              JSON.stringify(existing.manifest) === JSON.stringify(entry.manifest) &&
              existing.code === entry.code

            if (unchanged) {
              registerEngineNode(existing.manifest)
              report.unchangedEngines += 1
              packResult.engines.push({ id: entry.manifest.id, name: entry.manifest.name, version: entry.manifest.version, status: 'unchanged' })
              continue
            }

            const saved = await engineStore.save(
              entry.manifest,
              entry.code,
              existing ? existing.manifest.version : null,
              existing ? { expectedRevision: existing.revision } : {},
            )
            registerEngineNode(saved.manifest)
            if (existing) report.updatedEngines += 1
            else report.loadedEngines += 1
            packResult.engines.push({ id: saved.manifest.id, name: saved.manifest.name, version: saved.manifest.version, revision: saved.revision, status: existing ? 'updated' : 'installed' })
          }
        } catch (error) {
          packResult.status = 'error'
          report.errors.push({ file: pack.filename, error: safeError(error) })
          logger?.warn?.({ event: 'node-pack.reload-failed', packId: pack.id, error: safeError(error) })
        }
        report.packs.push(packResult)
      }

      lastReport = structuredClone(report)
      return structuredClone(report)
    })
    tail = operation.catch(() => {})
    return operation
  }

  async function list() {
    await tail
    return structuredClone(lastReport)
  }

  return { init, reload, list }
}
