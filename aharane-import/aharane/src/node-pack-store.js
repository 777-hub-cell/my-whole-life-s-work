import { copyFile, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { createHash, randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { validateEngineManifest, compareEngineInterfaces, ENGINE_SOURCE_PATTERN } from './engine-contract.js'
import { compileRecipe } from './node-recipe.js'
import { checkCompatibility, validateRequires } from './node-compat.js'

const PACK_FILE = /^([a-z][a-z0-9_-]{0,23})\.json$/
const PACK_ID = /^[a-z][a-z0-9_-]{0,23}$/
const ENGINE_SOURCE = ENGINE_SOURCE_PATTERN
const MAX_PACKS = 50
const MAX_PACK_BYTES = 1024 * 1024
const MAX_ENGINES_PER_PACK = 25
const MAX_TOTAL_ENGINES = 100
const MAX_ENGINE_CODE_BYTES = 64 * 1024
const MAX_HISTORY = 30
export const PACK_FORMAT = 'aharane.node-pack'
export const PACK_DIRECTORY = 'whatsapp-node-packs'
export const LEGACY_PACK_DIRECTORY = 'node-packs'

function safeError(error) {
  return String(error?.message || error || 'Unknown pack error').slice(0, 240)
}

/** Stable JSON: object keys sorted so the integrity digest never depends on key order. */
function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().filter(key => value[key] !== undefined).map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}'
  }
  return JSON.stringify(value)
}

/** sha256 over the pack content, excluding the integrity field itself. */
export function packIntegrity(pack) {
  const { integrity: _ignored, ...rest } = pack
  return 'sha256-' + createHash('sha256').update(canonical(rest)).digest('hex')
}

/**
 * Validate and normalise one pack document. Pure: never touches disk or evaluates code.
 * Returns the pack with generated code for recipe Engines and a verified (or computed) integrity value.
 */
export function validatePackDefinition(raw, { expectedId = null, requireIntegrity = false } = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Pack file must contain a JSON object.')
  if (raw.format != null && raw.format !== PACK_FORMAT) throw new Error('Unsupported pack format.')
  const id = String(raw.id || '')
  const name = String(raw.name || '').trim()
  const version = Number(raw.version)
  if (!PACK_ID.test(id) || (expectedId && id !== expectedId)) throw new Error('Pack ID must match its filename and use lowercase letters, numbers, - or _.')
  if (!name || name.length > 80) throw new Error('Pack name must contain 1 to 80 characters.')
  if (!Number.isSafeInteger(version) || version < 1) throw new Error('Pack version must be a positive integer.')
  if (!Array.isArray(raw.engines) || raw.engines.length < 1 || raw.engines.length > MAX_ENGINES_PER_PACK) {
    throw new Error('A pack must contain between 1 and ' + MAX_ENGINES_PER_PACK + ' Engines.')
  }
  const requires = validateRequires(raw.requires)
  const localIds = new Set()
  const engines = raw.engines.map((entry, index) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error('Engine ' + (index + 1) + ' must be an object.')
    const manifest = validateEngineManifest(entry.manifest)
    if (!manifest.id.startsWith(id + '-')) throw new Error('Engine ID "' + manifest.id + '" must start with the pack namespace "' + id + '-".')
    if (localIds.has(manifest.id)) throw new Error('Duplicate Engine ID: ' + manifest.id)
    localIds.add(manifest.id)
    let code = entry.code
    if (manifest.kind === 'recipe' && typeof code !== 'string') code = compileRecipe(manifest.recipe, manifest)
    if (typeof code !== 'string' || Buffer.byteLength(code, 'utf8') > MAX_ENGINE_CODE_BYTES || !ENGINE_SOURCE.test(code)) {
      throw new Error('Engine "' + manifest.id + '" must declare export function run or execute (optionally async) and fit within 64 KiB.')
    }
    return { manifest, code }
  })
  const pack = {
    format: PACK_FORMAT, id, name, version,
    description: String(raw.description || '').slice(0, 220),
    author: String(raw.author || '').slice(0, 80),
    license: String(raw.license || '').slice(0, 40),
    changelog: String(raw.changelog || '').slice(0, 1000),
    requires,
    engines: engines.map(engine => ({ manifest: engine.manifest, code: engine.code })),
  }
  const computed = packIntegrity(pack)
  if (raw.integrity != null) {
    if (String(raw.integrity) !== computed) throw new Error('Package integrity check failed: the pack content does not match its integrity value.')
    pack.integrity = computed
  } else if (requireIntegrity) {
    throw new Error('This server requires packs to carry an integrity value.')
  } else pack.integrity = computed
  return { pack, integrityDeclared: raw.integrity != null, sha256: computed }
}

/**
 * Server-managed node packs. Packs are JSON data (never server modules) stored in
 * $DATA/whatsapp-node-packs/; every Engine they contain is saved through the revisioned Engine store and
 * executed only in the sandbox. Existing $DATA/node-packs/ files are still read for compatibility.
 *
 * The store also owns the registry of installed pack versions, archived copies for rollback, and the
 * enabled/disabled state of every Engine node.
 */
export function createServerNodePackStore({
  dataDir, engineStore, registerEngineNode, unregisterEngineNode, logger,
  requireIntegrity = false, environment = {}, usageOf = async () => [],
} = {}) {
  if (!dataDir) throw new TypeError('A server node pack store requires a persistent data directory.')
  if (!engineStore || typeof engineStore.get !== 'function' || typeof engineStore.save !== 'function') {
    throw new TypeError('A server node pack store requires the Engine store.')
  }
  if (typeof registerEngineNode !== 'function') throw new TypeError('A server node pack store requires an Engine node registrar.')

  const root = join(dataDir, PACK_DIRECTORY)
  const legacyRoot = join(dataDir, LEGACY_PACK_DIRECTORY)
  const registryFile = join(root, '_registry.json')
  const versionsRoot = join(root, '_versions')
  let tail = Promise.resolve()
  let registry = null
  let lastReport = { packs: [], loadedEngines: 0, updatedEngines: 0, unchangedEngines: 0, errors: [] }

  const serial = operation => {
    const pending = tail.catch(() => {}).then(operation)
    tail = pending.catch(() => {})
    return pending
  }

  async function writeAtomic(path, text) {
    const tmp = path + '.' + randomUUID() + '.tmp'
    try {
      await writeFile(tmp, text, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
      await rename(tmp, path)
    } finally { await rm(tmp, { force: true }).catch(() => {}) }
  }

  async function init() {
    await mkdir(root, { recursive: true, mode: 0o700 })
    await mkdir(legacyRoot, { recursive: true, mode: 0o700 })
    await mkdir(versionsRoot, { recursive: true, mode: 0o700 })
    await loadRegistry()
  }

  async function loadRegistry() {
    if (registry) return registry
    let parsed = null
    try { parsed = JSON.parse(await readFile(registryFile, 'utf8')) } catch { parsed = null }
    registry = {
      formatVersion: 1,
      packs: parsed?.packs && typeof parsed.packs === 'object' ? parsed.packs : {},
      nodes: parsed?.nodes && typeof parsed.nodes === 'object' ? parsed.nodes : {},
      settings: { autoUpdate: ['off', 'compatible'].includes(parsed?.settings?.autoUpdate) ? parsed.settings.autoUpdate : 'off', indexUrl: String(parsed?.settings?.indexUrl || '').slice(0, 300) },
    }
    return registry
  }
  const saveRegistry = () => writeAtomic(registryFile, JSON.stringify(registry, null, 1))

  async function readPackFile(directory, fileName) {
    const fileId = fileName.match(PACK_FILE)?.[1] || ''
    const source = await readFile(join(directory, fileName), 'utf8')
    if (Buffer.byteLength(source, 'utf8') > MAX_PACK_BYTES) throw new Error('Pack file exceeds the 1 MiB size limit.')
    let raw
    try { raw = JSON.parse(source) } catch { throw new Error('Pack file is not valid JSON.') }
    return validatePackDefinition(raw, { expectedId: fileId, requireIntegrity })
  }

  async function scan() {
    await init()
    const errors = []
    const seenIds = new Set()
    const packs = []
    for (const [directory, legacy] of [[root, false], [legacyRoot, true]]) {
      let entries
      try { entries = await readdir(directory, { withFileTypes: true }) } catch (error) {
        if (error.code === 'ENOENT') continue
        throw error
      }
      const candidates = entries.filter(entry => entry.isFile() && PACK_FILE.test(entry.name)).sort((a, b) => a.name.localeCompare(b.name))
      for (const entry of candidates) {
        const fileId = entry.name.match(PACK_FILE)[1]
        if (seenIds.has(fileId)) continue // the new directory wins over a legacy file of the same pack ID
        if (packs.length >= MAX_PACKS) { errors.push({ file: '', error: 'The server node-pack directories exceed the limit of ' + MAX_PACKS + ' packs.' }); break }
        try {
          const { pack, integrityDeclared, sha256 } = await readPackFile(directory, entry.name)
          seenIds.add(fileId)
          packs.push({ ...pack, filename: entry.name, legacy, integrityDeclared, sha256 })
        } catch (error) {
          seenIds.add(fileId)
          errors.push({ file: entry.name, error: safeError(error) })
        }
      }
    }
    const engineCount = packs.reduce((sum, pack) => sum + pack.engines.length, 0)
    if (engineCount > MAX_TOTAL_ENGINES) {
      errors.push({ file: '', error: 'Server node packs contain more than ' + MAX_TOTAL_ENGINES + ' Engines in total.' })
      return { packs: [], errors }
    }
    const owner = new Map()
    const unique = []
    for (const pack of packs) {
      const clash = pack.engines.find(engine => owner.has(engine.manifest.id))
      if (clash) { errors.push({ file: pack.filename, error: 'Duplicate Engine ID: ' + clash.manifest.id }); continue }
      for (const engine of pack.engines) owner.set(engine.manifest.id, pack.id)
      unique.push(pack)
    }
    return { packs: unique, errors }
  }

  /**
   * Save one Engine from a pack. `lift` is used by rollback: an older manifest version is raised to the
   * current version (or one above when the interface differs) so history never moves backwards.
   */
  async function applyEngine(entry, { lift = false } = {}) {
    const existing = await engineStore.get(entry.manifest.id)
    let manifest = entry.manifest
    if (existing && lift && manifest.version <= existing.manifest.version) {
      manifest = validateEngineManifest({ ...manifest, version: existing.manifest.version })
      if (!compareEngineInterfaces(existing.manifest, manifest).compatible) manifest = validateEngineManifest({ ...manifest, version: existing.manifest.version + 1 })
    }
    const unchanged = existing && JSON.stringify(existing.manifest) === JSON.stringify(manifest) && existing.code === entry.code
    if (unchanged) { registerEngineNode(existing.manifest); return { status: 'unchanged', saved: existing } }
    const saved = await engineStore.save(manifest, entry.code, existing ? existing.manifest.version : null, existing ? { expectedRevision: existing.revision } : {})
    registerEngineNode(saved.manifest)
    return { status: existing ? 'updated' : 'installed', saved }
  }

  async function applyPack(pack, { source = 'file', lift = false, action = 'load' } = {}) {
    const result = { id: pack.id, name: pack.name, version: pack.version, filename: pack.filename || pack.id + '.json', engines: [], status: 'loaded', integrity: pack.integrityDeclared === false ? 'computed' : 'verified', legacy: Boolean(pack.legacy) }
    const compat = checkCompatibility({ requires: pack.requires, engines: pack.engines.map(engine => engine.manifest) }, environment)
    result.compatibility = compat
    if (!compat.compatible) { result.status = 'incompatible'; return result }
    const record = registry.packs[pack.id]
    if (record?.pinnedVersion && record.pinnedVersion !== pack.version && action !== 'rollback') { result.status = 'pinned'; return result }
    for (const entry of pack.engines) {
      const outcome = await applyEngine(entry, { lift })
      result.engines.push({ id: outcome.saved.manifest.id, name: outcome.saved.manifest.name, version: outcome.saved.manifest.version, revision: outcome.saved.revision, status: outcome.status })
    }
    const now = new Date().toISOString()
    const changed = result.engines.some(item => item.status !== 'unchanged')
    const previous = registry.packs[pack.id]
    const entryRecord = previous || { installedAt: now, history: [] }
    if (!previous || previous.version !== pack.version || previous.sha256 !== pack.sha256 || changed) {
      entryRecord.history = [...(entryRecord.history || []), { version: pack.version, sha256: pack.sha256, at: now, source, action: previous ? action : 'install' }].slice(-MAX_HISTORY)
      entryRecord.updatedAt = now
    }
    Object.assign(entryRecord, { version: pack.version, sha256: pack.sha256, name: pack.name, description: pack.description, author: pack.author, license: pack.license, changelog: pack.changelog, requires: pack.requires, source: previous?.source || source, legacy: Boolean(pack.legacy), engines: pack.engines.map(engine => engine.manifest.id) })
    registry.packs[pack.id] = entryRecord
    // Archive every applied version so it can be restored later.
    await mkdir(join(versionsRoot, pack.id), { recursive: true, mode: 0o700 })
    const archived = { ...pack }
    delete archived.filename; delete archived.legacy; delete archived.integrityDeclared; delete archived.sha256
    await writeAtomic(join(versionsRoot, pack.id, pack.version + '.json'), JSON.stringify(archived))
    return result
  }

  async function reloadUnlocked() {
    const scanned = await scan()
    const report = { packs: [], loadedEngines: 0, updatedEngines: 0, unchangedEngines: 0, errors: [...scanned.errors] }
    for (const pack of scanned.packs) {
      let packResult
      try {
        packResult = await applyPack(pack, { source: pack.legacy ? 'legacy-file' : 'file' })
      } catch (error) {
        packResult = { id: pack.id, name: pack.name, version: pack.version, filename: pack.filename, engines: [], status: 'error' }
        report.errors.push({ file: pack.filename, error: safeError(error) })
        logger?.warn?.({ event: 'node-pack.reload-failed', packId: pack.id, error: safeError(error) })
      }
      if (packResult.status === 'incompatible') report.errors.push({ file: pack.filename, error: packResult.compatibility.problems.map(item => item.message).join(' ') })
      for (const item of packResult.engines) {
        if (item.status === 'installed') report.loadedEngines += 1
        else if (item.status === 'updated') report.updatedEngines += 1
        else report.unchangedEngines += 1
      }
      report.packs.push(packResult)
    }
    // Re-register every enabled stored Engine so nodes created in the editor are also present in the Builder.
    await saveRegistry()
    lastReport = structuredClone(report)
    return structuredClone(report)
  }
  const reload = () => serial(reloadUnlocked)

  async function list() {
    await tail
    await init()
    return { ...structuredClone(lastReport), installed: await listInstalled(), directory: root, legacyDirectory: legacyRoot }
  }

  async function listInstalled() {
    await loadRegistry()
    return Object.entries(registry.packs).map(([id, record]) => ({
      id, name: record.name, version: record.version, description: record.description, author: record.author, license: record.license,
      changelog: record.changelog, requires: record.requires || {}, sha256: record.sha256, source: record.source, legacy: Boolean(record.legacy),
      installedAt: record.installedAt, updatedAt: record.updatedAt, pinnedVersion: record.pinnedVersion || null,
      engines: (record.engines || []).map(engineId => ({ id: engineId, enabled: !registry.nodes[engineId]?.disabled })),
      history: (record.history || []).slice(-10),
    })).sort((a, b) => a.name.localeCompare(b.name))
  }

  /** Install or update a pack from a validated document supplied through the administrator API. */
  function install(raw, { source = 'api', allowSameVersion = false } = {}) {
    return serial(async () => {
      await init()
      const { pack, integrityDeclared, sha256 } = validatePackDefinition(raw, { requireIntegrity })
      const current = registry.packs[pack.id]
      if (current) {
        if (pack.version < current.version) throw new Error('Installed version ' + current.version + ' is newer than ' + pack.version + '. Use rollback to restore an older version deliberately.')
        if (pack.version === current.version && current.sha256 !== sha256 && !allowSameVersion) throw new Error('Version ' + pack.version + ' of this pack is already installed with different content. Increase the pack version.')
      }
      if (!current && Object.keys(registry.packs).length >= MAX_PACKS) throw new Error('The pack limit of ' + MAX_PACKS + ' has been reached.')
      const compat = checkCompatibility({ requires: pack.requires, engines: pack.engines.map(engine => engine.manifest) }, environment)
      if (!compat.compatible) { const error = new Error(compat.problems.map(item => item.message).join(' ')); error.compatibility = compat; throw error }
      // Every Engine is checked against its existing interface before anything is written.
      const reports = []
      for (const entry of pack.engines) {
        const existing = await engineStore.get(entry.manifest.id)
        if (existing) {
          const diff = compareEngineInterfaces(existing.manifest, entry.manifest)
          if (!diff.compatible && entry.manifest.version <= existing.manifest.version) throw new Error('Engine "' + entry.manifest.id + '" has breaking changes (' + diff.breaking.join('; ') + '); increase its manifest version.')
          reports.push({ id: entry.manifest.id, breaking: diff.breaking })
        }
      }
      const file = join(root, pack.id + '.json')
      const previousText = await readFile(file, 'utf8').catch(() => null)
      await writeAtomic(file, JSON.stringify(pack, null, 1))
      let result
      try {
        result = await applyPack({ ...pack, filename: pack.id + '.json', integrityDeclared, sha256 }, { source, action: current ? 'update' : 'install' })
      } catch (error) {
        if (previousText != null) await writeAtomic(file, previousText); else await rm(file, { force: true })
        throw error
      }
      await saveRegistry()
      logger?.info?.({ event: 'node-pack.installed', packId: pack.id, version: pack.version, source })
      return { ...result, breaking: reports.filter(item => item.breaking.length) }
    })
  }

  function remove(packId, { confirm = false, deleteEngines = true } = {}) {
    return serial(async () => {
      if (confirm !== true) throw new Error('Confirm pack removal.')
      await init()
      const record = registry.packs[packId]
      if (!record) throw new Error('Pack is not installed.')
      const used = []
      for (const engineId of record.engines || []) for (const workflow of await usageOf(engineId)) used.push({ engineId, workflowId: workflow.id, workflowName: workflow.name })
      if (used.length) { const error = new Error('Pack Engines are used by saved workflows: ' + [...new Set(used.map(item => item.workflowName || item.workflowId))].slice(0, 5).join(', ') + '. Update those workflows first.'); error.usedBy = used; throw error }
      if (deleteEngines) for (const engineId of record.engines || []) {
        await engineStore.remove(engineId, { confirm: true, usedBy: [] })
        unregisterEngineNode?.(engineId)
        delete registry.nodes[engineId]
      }
      await rm(join(root, packId + '.json'), { force: true })
      delete registry.packs[packId]
      await rm(join(versionsRoot, packId), { recursive: true, force: true })
      await saveRegistry()
      return { removed: true, engines: record.engines || [] }
    })
  }

  async function listVersions(packId) {
    await tail
    const record = registry?.packs[packId] || (await loadRegistry()).packs[packId]
    if (!record) return []
    const names = await readdir(join(versionsRoot, packId)).catch(() => [])
    return names.map(name => Number(name.replace(/\.json$/, ''))).filter(Number.isSafeInteger).sort((a, b) => b - a)
      .map(version => ({ version, current: version === record.version }))
  }

  function rollback(packId, version) {
    return serial(async () => {
      await init()
      const record = registry.packs[packId]
      if (!record) throw new Error('Pack is not installed.')
      const wanted = Number(version)
      if (!Number.isSafeInteger(wanted)) throw new Error('A pack version is required.')
      let raw
      try { raw = JSON.parse(await readFile(join(versionsRoot, packId, wanted + '.json'), 'utf8')) } catch { throw new Error('That pack version is not archived on this server.') }
      const { pack, sha256 } = validatePackDefinition(raw, { expectedId: packId })
      const compat = checkCompatibility({ requires: pack.requires, engines: pack.engines.map(engine => engine.manifest) }, environment)
      if (!compat.compatible) throw new Error(compat.problems.map(item => item.message).join(' '))
      await writeAtomic(join(root, packId + '.json'), JSON.stringify(pack, null, 1))
      const result = await applyPack({ ...pack, filename: packId + '.json', integrityDeclared: true, sha256 }, { source: 'rollback', lift: true, action: 'rollback' })
      await saveRegistry()
      return result
    })
  }

  async function exportPack(packId) {
    await tail
    await loadRegistry()
    if (!registry.packs[packId]) throw new Error('Pack is not installed.')
    const archived = JSON.parse(await readFile(join(versionsRoot, packId, registry.packs[packId].version + '.json'), 'utf8'))
    return { ...archived, integrity: packIntegrity(archived) }
  }

  /** Build a pack from Engines already in the library (used to create packages from the editor). */
  async function createPackFromEngines({ id, name, version = 1, description = '', engineIds = [] }) {
    if (!PACK_ID.test(String(id))) throw new Error('Pack ID must use lowercase letters, numbers, - or _.')
    const engines = []
    for (const engineId of engineIds) {
      const engine = await engineStore.get(engineId)
      if (!engine) throw new Error('Engine not found: ' + engineId)
      engines.push({ manifest: engine.manifest, code: engine.code })
    }
    const raw = { format: PACK_FORMAT, id, name, version, description, engines }
    const { pack } = validatePackDefinition(raw)
    return pack
  }

  function setNodeEnabled(engineId, enabled) {
    return serial(async () => {
      await loadRegistry()
      if (!/^[a-z][a-z0-9_-]{0,47}$/.test(String(engineId))) throw new Error('Invalid Engine ID.')
      if (!await engineStore.get(engineId)) throw new Error('Engine not found.')
      if (enabled) delete registry.nodes[engineId]
      else registry.nodes[engineId] = { disabled: true, at: new Date().toISOString() }
      await saveRegistry()
      return { id: engineId, enabled: Boolean(enabled) }
    })
  }
  function forgetNode(engineId) {
    return serial(async () => { await loadRegistry(); if (registry.nodes[engineId]) { delete registry.nodes[engineId]; await saveRegistry() } })
  }
  function setPackEnabled(packId, enabled) {
    return serial(async () => {
      await loadRegistry()
      const record = registry.packs[packId]
      if (!record) throw new Error('Pack is not installed.')
      for (const engineId of record.engines || []) {
        if (enabled) delete registry.nodes[engineId]
        else registry.nodes[engineId] = { disabled: true, at: new Date().toISOString() }
      }
      await saveRegistry()
      return { id: packId, enabled: Boolean(enabled), engines: record.engines || [] }
    })
  }
  function setPackPin(packId, version) {
    return serial(async () => {
      await loadRegistry()
      const record = registry.packs[packId]
      if (!record) throw new Error('Pack is not installed.')
      if (version == null) delete record.pinnedVersion
      else {
        const wanted = Number(version)
        if (!Number.isSafeInteger(wanted) || wanted < 1) throw new Error('Invalid pack version.')
        record.pinnedVersion = wanted
      }
      await saveRegistry()
      return { id: packId, pinnedVersion: record.pinnedVersion || null }
    })
  }
  function updateSettings(patch = {}) {
    return serial(async () => {
      await loadRegistry()
      if (patch.autoUpdate != null) {
        if (!['off', 'compatible'].includes(patch.autoUpdate)) throw new Error('autoUpdate must be off or compatible.')
        registry.settings.autoUpdate = patch.autoUpdate
      }
      if (patch.indexUrl != null) {
        const value = String(patch.indexUrl).trim()
        if (value) { const url = new URL(value); if (url.protocol !== 'https:') throw new Error('The update index must use HTTPS.') }
        registry.settings.indexUrl = value.slice(0, 300)
      }
      await saveRegistry()
      return structuredClone(registry.settings)
    })
  }

  /** Engines whose node state is "disabled". Synchronous after init so the runner can check cheaply. */
  const isEnabled = async engineId => !(await loadRegistry()).nodes[engineId]?.disabled
  const disabledNodes = async () => Object.keys((await loadRegistry()).nodes).filter(id => registry.nodes[id]?.disabled)
  const settings = async () => structuredClone((await loadRegistry()).settings)
  const packOf = async engineId => {
    await loadRegistry()
    for (const [id, record] of Object.entries(registry.packs)) if ((record.engines || []).includes(engineId)) return { id, version: record.version, name: record.name }
    return null
  }

  /**
   * Restore an Engine to the content of an earlier saved revision as a NEW revision (history is never
   * rewritten). The manifest version is kept at, or lifted above, the current version.
   */
  function rollbackEngine(engineId, revision) {
    return serial(async () => {
      const old = await engineStore.getRevision(engineId, revision)
      if (!old) throw new Error('That Engine revision is not available.')
      const outcome = await applyEngine({ manifest: old.manifest, code: old.code }, { lift: true })
      return outcome.saved
    })
  }

  return {
    init, reload, list, listInstalled, install, remove, rollback, listVersions, exportPack, createPackFromEngines,
    setNodeEnabled, forgetNode, setPackEnabled, setPackPin, updateSettings, settings, isEnabled, disabledNodes, packOf, rollbackEngine,
    directory: root, legacyDirectory: legacyRoot,
  }
}
