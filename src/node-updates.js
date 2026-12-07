import { createPublicKey, verify as cryptoVerify } from 'node:crypto'
import { brokerFetch } from './engine-runtime.js'
import { checkCompatibility } from './node-compat.js'
import { compareEngineInterfaces } from './engine-contract.js'
import { packIntegrity, validatePackDefinition } from './node-pack-store.js'

/**
 * Trusted update checking for node packs.
 *
 * Trust model (nothing is executed here, ever):
 *  - the update index lives at an administrator-configured HTTPS URL;
 *  - when AHARANE_NODE_INDEX_PUBLIC_KEY is set, the index must carry a valid ed25519 signature;
 *  - every pack download must come from the same host as the index and match the sha256 integrity in the index;
 *  - downloaded packs are JSON data that still pass full validation and only ever run inside the sandbox;
 *  - automatic installation requires a verified signature and a non-breaking, compatible update.
 */
const MAX_INDEX_PACKS = 100

function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}'
  return JSON.stringify(value)
}

export function verifyIndexSignature(index, publicKeyText) {
  if (!publicKeyText) return { verified: false, reason: 'no-public-key' }
  if (typeof index?.signature !== 'string') return { verified: false, reason: 'unsigned' }
  try {
    const key = /BEGIN PUBLIC KEY/.test(publicKeyText)
      ? createPublicKey(publicKeyText)
      : createPublicKey({ key: Buffer.from(publicKeyText.trim(), 'base64'), format: 'der', type: 'spki' })
    const ok = cryptoVerify(null, Buffer.from(canonical(index.packs)), key, Buffer.from(index.signature, 'base64'))
    return ok ? { verified: true } : { verified: false, reason: 'bad-signature' }
  } catch { return { verified: false, reason: 'bad-key-or-signature' } }
}

function hostOf(url) {
  const parsed = new URL(url)
  if (parsed.protocol !== 'https:') throw new Error('Update URLs must use HTTPS.')
  return parsed.hostname.toLowerCase()
}

async function defaultFetchText(url) {
  const host = hostOf(url)
  const response = await brokerFetch({ permissions: ['network.fetch'], allowedHosts: [host] }, url, { method: 'GET', timeoutMs: 10000 })
  if (response.status !== 200) throw new Error('The update server answered with status ' + response.status + '.')
  return response.body
}

export function createNodeUpdateService({ packStore, engineStore, environment = {}, publicKey = '', fetchText = defaultFetchText, logger } = {}) {
  async function loadIndex(indexUrl) {
    const url = String(indexUrl || (await packStore.settings()).indexUrl || '')
    if (!url) throw new Error('No update index is configured. Set the update index URL in Node Studio.')
    hostOf(url)
    const text = await fetchText(url)
    let index
    try { index = JSON.parse(text) } catch { throw new Error('The update index is not valid JSON.') }
    if (index?.format !== 'aharane.node-index' || !Array.isArray(index.packs) || index.packs.length > MAX_INDEX_PACKS) throw new Error('The update index has an unsupported format.')
    const signature = verifyIndexSignature(index, publicKey)
    if (publicKey && !signature.verified) throw new Error('The update index signature could not be verified (' + signature.reason + ').')
    return { url, index, signature }
  }

  async function check(indexUrl) {
    const { url, index, signature } = await loadIndex(indexUrl)
    const installed = new Map((await packStore.listInstalled()).map(pack => [pack.id, pack]))
    const updates = []
    for (const entry of index.packs) {
      const current = installed.get(String(entry?.id))
      if (!current) continue
      const version = Number(entry.version)
      if (!Number.isSafeInteger(version) || version <= current.version) continue
      let compat
      try {
        compat = checkCompatibility({ requires: entry.requires || {}, engines: [] }, environment)
      } catch { compat = { compatible: false, problems: [{ component: 'node', message: 'The update declares an invalid compatibility range.' }], components: ['node'] } }
      updates.push({
        id: current.id, name: current.name, installedVersion: current.version, availableVersion: version,
        changelog: String(entry.changelog || '').slice(0, 500), pinned: current.pinnedVersion != null,
        compatible: compat.compatible, problems: compat.problems,
        // Which component must change for this update to work: the pack alone, the provider, Baileys or the backend.
        component: compat.compatible ? 'node' : compat.components[0] || 'node',
      })
    }
    return { indexUrl: url, signatureVerified: signature.verified, checkedAt: new Date().toISOString(), updates }
  }

  async function download(entry, url) {
    const base = new URL(url)
    const target = new URL(String(entry.url || ''), base)
    if (target.hostname.toLowerCase() !== base.hostname.toLowerCase()) throw new Error('A pack download must come from the update index host.')
    const text = await fetchText(target.toString())
    let raw
    try { raw = JSON.parse(text) } catch { throw new Error('The downloaded pack is not valid JSON.') }
    if (entry.integrity && packIntegrity(raw) !== entry.integrity) throw new Error('The downloaded pack does not match the integrity value in the update index.')
    if (!entry.integrity) throw new Error('The update index does not declare an integrity value for this pack.')
    return validatePackDefinition(raw).pack
  }

  /** Describe what installing an update would change, without installing it. */
  async function preview(packId, indexUrl) {
    const { url, index } = await loadIndex(indexUrl)
    const entry = index.packs.find(item => item.id === packId)
    if (!entry) throw new Error('The update index has no entry for this pack.')
    const pack = await download(entry, url)
    const changes = []
    for (const engine of pack.engines) {
      const existing = await engineStore.get(engine.manifest.id)
      if (!existing) { changes.push({ id: engine.manifest.id, change: 'added', breaking: [] }); continue }
      const diff = compareEngineInterfaces(existing.manifest, engine.manifest)
      changes.push({ id: engine.manifest.id, change: existing.code === engine.code && JSON.stringify(existing.manifest) === JSON.stringify(engine.manifest) ? 'unchanged' : 'modified', breaking: diff.breaking })
    }
    return { pack, changes, breaking: changes.some(item => item.breaking.length) }
  }

  async function apply(packId, { indexUrl, allowBreaking = false } = {}) {
    const { url, index } = await loadIndex(indexUrl)
    const entry = index.packs.find(item => item.id === packId)
    if (!entry) throw new Error('The update index has no entry for this pack.')
    const record = (await packStore.listInstalled()).find(item => item.id === packId)
    if (record?.pinnedVersion != null) throw new Error('This pack is pinned to version ' + record.pinnedVersion + '. Remove the pin to update it.')
    const pack = await download(entry, url)
    const result = await (async () => {
      const { changes, breaking } = await previewPack(pack)
      if (breaking && !allowBreaking) { const error = new Error('This update changes node interfaces in a breaking way. Review the impact report and confirm to continue.'); error.changes = changes; throw error }
      return packStore.install(pack, { source: 'update' })
    })()
    logger?.info?.({ event: 'node-pack.update-applied', packId, version: pack.version })
    return result
  }
  async function previewPack(pack) {
    const changes = []
    for (const engine of pack.engines) {
      const existing = await engineStore.get(engine.manifest.id)
      const diff = existing ? compareEngineInterfaces(existing.manifest, engine.manifest) : { breaking: [] }
      changes.push({ id: engine.manifest.id, breaking: diff.breaking })
    }
    return { changes, breaking: changes.some(item => item.breaking.length && item.breaking.some(Boolean)) }
  }

  /** Install compatible, non-breaking updates. Requires a verified signature; never touches pinned packs. */
  async function autoUpdate(indexUrl) {
    if ((await packStore.settings()).autoUpdate !== 'compatible') return { skipped: 'disabled', applied: [], skippedPacks: [] }
    const loaded = await loadIndex(indexUrl)
    if (!loaded.signature.verified) return { skipped: 'index-not-signed', applied: [], skippedPacks: [] }
    const { updates } = await check(loaded.url)
    const applied = [], skippedPacks = []
    for (const update of updates) {
      if (update.pinned || !update.compatible) { skippedPacks.push({ id: update.id, reason: update.pinned ? 'pinned' : 'incompatible' }); continue }
      try { await apply(update.id, { indexUrl: loaded.url, allowBreaking: false }); applied.push({ id: update.id, version: update.availableVersion }) }
      catch (error) { skippedPacks.push({ id: update.id, reason: String(error?.message || error).slice(0, 160) }) }
    }
    return { applied, skippedPacks }
  }

  return { check, preview, apply, autoUpdate }
}
