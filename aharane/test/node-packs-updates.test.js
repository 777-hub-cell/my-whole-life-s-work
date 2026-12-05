// Node pack lifecycle, compatibility and trusted-update tests (real stores on a temp data directory).
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { generateKeyPairSync, sign } from 'node:crypto'
import { createEngineStore } from '../src/engine-store.js'
import { createServerNodePackStore, packIntegrity, validatePackDefinition } from '../src/node-pack-store.js'
import { createNodeUpdateService, verifyIndexSignature } from '../src/node-updates.js'
import { satisfiesRange, checkCompatibility } from '../src/node-compat.js'

const manifest = (packId, name, extra = {}) => ({
  id: packId + '-' + name, name, version: 1, entryPoint: 'run', inputs: [{ id: 'text', type: 'string' }],
  outputs: [{ id: 'result', type: 'string' }], permissions: [], allowedHosts: [], timeoutMs: 2000, maxResults: 5, ...extra,
})
const makePack = (id = 'demo', version = 1, extra = {}) => {
  const pack = {
    format: 'aharane.node-pack', id, name: 'Demo ' + id, version, description: 'd', changelog: 'v' + version,
    engines: [{ manifest: manifest(id, 'shout'), code: 'export function run(i){ return { result: String(i.text).toUpperCase() + "' + version + '" } }' }],
    ...extra,
  }
  return validatePackDefinition(pack).pack
}

async function setup(t, options = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'aharane-packs-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const engineStore = createEngineStore({ dataDir: dir })
  await engineStore.init()
  const registered = new Map()
  const store = createServerNodePackStore({
    dataDir: dir, engineStore, registerEngineNode: m => registered.set(m.id, m), unregisterEngineNode: id => registered.delete(id),
    environment: { providerVersion: 1, baileysVersion: '0.5.6', aharaneVersion: '1.0.0' }, ...options,
  })
  await store.init()
  return { dir, engineStore, store, registered }
}

test('semver ranges and component-classified compatibility', () => {
  assert.equal(satisfiesRange('0.5.6', '>=0.5.0 <0.6.0'), true)
  assert.equal(satisfiesRange('0.6.0', '^0.5.0'), false)
  assert.equal(satisfiesRange('1.2.3', '~1.2.0'), true)
  assert.throws(() => satisfiesRange('1.0.0', 'latest'), /Unsupported version range/)
  const env = { providerVersion: 1, baileysVersion: '0.5.6', aharaneVersion: '1.0.0' }
  assert.equal(checkCompatibility({ requires: { provider: 2 } }, env).components[0], 'provider')
  assert.equal(checkCompatibility({ requires: { baileys: '>=0.7.0' } }, env).components[0], 'baileys')
  assert.equal(checkCompatibility({ requires: { aharane: '>=2.0.0' } }, env).components[0], 'backend')
  assert.equal(checkCompatibility({ requires: { provider: 1 } }, env).compatible, true)
})

test('pack validation: integrity, namespace and format are enforced', () => {
  const good = makePack()
  assert.equal(validatePackDefinition(good).pack.id, 'demo')
  assert.throws(() => validatePackDefinition({ ...good, name: 'Tampered' }), /integrity check failed/)
  const foreign = { ...good, engines: [{ ...good.engines[0], manifest: manifest('other', 'x') }] }
  delete foreign.integrity
  assert.throws(() => validatePackDefinition(foreign), /namespace/)
  assert.throws(() => validatePackDefinition({ ...good, format: 'nope' }), /Unsupported pack format/)
  const { integrity, ...bare } = good
  assert.throws(() => validatePackDefinition(bare, { requireIntegrity: true }), /requires packs to carry an integrity/)
})

test('install, update, history, downgrade refusal, rollback and removal', async t => {
  const { store, engineStore, registered } = await setup(t)
  const first = await store.install(makePack('demo', 1))
  assert.equal(first.status, 'loaded')
  assert.ok(registered.has('demo-shout'))
  await store.install(makePack('demo', 2))
  assert.equal((await engineStore.get('demo-shout')).code.includes('"2"'), true)
  const installed = (await store.listInstalled())[0]
  assert.equal(installed.version, 2)
  assert.deepEqual(installed.history.map(h => h.version), [1, 2])
  await assert.rejects(store.install(makePack('demo', 1)), /newer than 1/)
  const changedSame = makePack('demo', 2, { description: 'different' })
  await assert.rejects(store.install(changedSame), /already installed with different content/)
  assert.deepEqual((await store.listVersions('demo')).map(v => v.version), [2, 1])
  const back = await store.rollback('demo', 1)
  assert.equal((await engineStore.get('demo-shout')).code.includes('"1"'), true, 'content restored')
  assert.ok((await engineStore.get('demo-shout')).manifest.version >= 1)
  assert.equal(back.id, 'demo')
  await assert.rejects(store.rollback('demo', 99), /not archived/)
  await assert.rejects(store.remove('demo'), /Confirm/)
  await store.remove('demo', { confirm: true })
  assert.equal((await store.listInstalled()).length, 0)
  assert.equal(await engineStore.get('demo-shout'), null)
  assert.equal(registered.has('demo-shout'), false)
})

test('incompatible packs are refused with the component that needs updating', async t => {
  const { store } = await setup(t)
  const pack = makePack('future', 1, { requires: { provider: 5 } })
  const { integrity, ...rest } = pack
  await assert.rejects(store.install(rest), error => /provider version 5/.test(error.message) && error.compatibility.components[0] === 'provider')
})

test('invalid and incompatible pack files on disk are reported and never crash a reload', async t => {
  const { dir, store } = await setup(t)
  await writeFile(join(dir, 'whatsapp-node-packs', 'broken.json'), '{ not json')
  await writeFile(join(dir, 'whatsapp-node-packs', 'evil.json'), JSON.stringify({ id: 'evil', name: 'E', version: 1, engines: [{ manifest: manifest('evil', 'x'), code: 'process.exit(1)' }] }))
  await writeFile(join(dir, 'whatsapp-node-packs', 'good.json'), JSON.stringify(makePack('good', 1)))
  const report = await store.reload()
  assert.equal(report.errors.length >= 2, true)
  assert.ok(report.packs.some(p => p.id === 'good' && p.status === 'loaded'))
  assert.ok(!report.packs.some(p => p.id === 'evil' && p.engines.length))
})

test('disable/enable, pinning and settings validation', async t => {
  const { store } = await setup(t)
  await store.install(makePack('demo', 1))
  await store.setNodeEnabled('demo-shout', false)
  assert.equal(await store.isEnabled('demo-shout'), false)
  await store.setPackEnabled('demo', true)
  assert.equal(await store.isEnabled('demo-shout'), true)
  assert.deepEqual(await store.setPackPin('demo', 1), { id: 'demo', pinnedVersion: 1 })
  assert.equal((await store.install(makePack('demo', 2))).status, 'pinned')
  await store.setPackPin('demo', null)
  await assert.rejects(store.updateSettings({ indexUrl: 'http://insecure.example/index.json' }), /HTTPS/)
  await assert.rejects(store.updateSettings({ autoUpdate: 'yolo' }), /off or compatible/)
  assert.equal((await store.updateSettings({ autoUpdate: 'compatible', indexUrl: 'https://updates.example/index.json' })).autoUpdate, 'compatible')
})

// ----------------------------------------------------------------------------- update service
const canonical = value => Array.isArray(value) ? '[' + value.map(canonical).join(',') + ']'
  : value && typeof value === 'object' ? '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}' : JSON.stringify(value)

function feed(packs, { keys, tamper } = {}) {
  const entries = packs.map(p => ({ id: p.id, version: p.version, url: '/packs/' + p.id + '-' + p.version + '.json', integrity: packIntegrity(p), changelog: p.changelog, requires: p.requires }))
  const index = { format: 'aharane.node-index', packs: entries }
  if (keys) index.signature = sign(null, Buffer.from(canonical(entries)), keys.privateKey).toString('base64')
  const files = new Map([['https://updates.example/index.json', JSON.stringify(index)]])
  for (const p of packs) files.set('https://updates.example/packs/' + p.id + '-' + p.version + '.json', JSON.stringify(tamper === p.id ? { ...p, name: 'X' } : p))
  const requested = []
  return { requested, fetchText: async url => { requested.push(url); if (!files.has(url)) throw new Error('404 ' + url); return files.get(url) }, files }
}

test('index signatures: valid, forged and missing', () => {
  const keys = generateKeyPairSync('ed25519'), other = generateKeyPairSync('ed25519')
  const pem = keys.publicKey.export({ type: 'spki', format: 'pem' })
  const { files } = feed([makePack('demo', 2)], { keys })
  const index = JSON.parse(files.get('https://updates.example/index.json'))
  assert.equal(verifyIndexSignature(index, pem).verified, true)
  assert.equal(verifyIndexSignature({ ...index, packs: [{ ...index.packs[0], version: 9 }] }, pem).verified, false)
  assert.equal(verifyIndexSignature(index, other.publicKey.export({ type: 'spki', format: 'pem' })).verified, false)
  assert.equal(verifyIndexSignature({ ...index, signature: undefined }, pem).reason, 'unsigned')
  assert.equal(verifyIndexSignature(index, '').reason, 'no-public-key')
})

test('update check, preview and apply; breaking updates need confirmation; tampered downloads are refused', async t => {
  const { store, engineStore } = await setup(t)
  await store.install(makePack('demo', 1))
  const env = { providerVersion: 1, baileysVersion: '0.5.6', aharaneVersion: '1.0.0' }
  const v2 = makePack('demo', 2)
  const service = createNodeUpdateService({ packStore: store, engineStore, environment: env, ...feed([v2]) })
  const checked = await service.check('https://updates.example/index.json')
  assert.equal(checked.updates[0].availableVersion, 2)
  assert.equal(checked.updates[0].compatible, true)
  assert.equal((await service.preview('demo', 'https://updates.example/index.json')).changes[0].change, 'modified')
  await service.apply('demo', { indexUrl: 'https://updates.example/index.json' })
  assert.equal((await store.listInstalled())[0].version, 2)
  // breaking: rename the input port without raising the node version
  const breaking = { ...makePack('demo', 3), engines: [{ manifest: manifest('demo', 'shout', { inputs: [{ id: 'renamed', type: 'string' }] }), code: 'export function run(i){ return { result: "x" } }' }] }
  const breakingPack = validatePackDefinition({ ...breaking, integrity: undefined }).pack
  const svc2 = createNodeUpdateService({ packStore: store, engineStore, environment: env, ...feed([breakingPack]) })
  await assert.rejects(svc2.apply('demo', { indexUrl: 'https://updates.example/index.json' }), /breaking|increase its manifest version/)
  // tampered download
  const v4 = makePack('demo', 4)
  const svc3 = createNodeUpdateService({ packStore: store, engineStore, environment: env, ...feed([v4], { tamper: 'demo' }) })
  await assert.rejects(svc3.apply('demo', { indexUrl: 'https://updates.example/index.json' }), /integrity/)
  assert.equal((await store.listInstalled())[0].version, 2)
})

test('update index rejects other hosts, unsigned indexes when a key is set, and pinned packs', async t => {
  const { store, engineStore } = await setup(t)
  await store.install(makePack('demo', 1))
  const env = { providerVersion: 1, baileysVersion: '0.5.6', aharaneVersion: '1.0.0' }
  const keys = generateKeyPairSync('ed25519')
  const pem = keys.publicKey.export({ type: 'spki', format: 'pem' })
  const v2 = makePack('demo', 2)
  // unsigned index with a configured key
  await assert.rejects(createNodeUpdateService({ packStore: store, engineStore, environment: env, publicKey: pem, ...feed([v2]) }).check('https://updates.example/index.json'), /signature could not be verified/)
  // cross-host download
  const hostile = feed([v2], { keys })
  const index = JSON.parse(hostile.files.get('https://updates.example/index.json'))
  index.packs[0].url = 'https://evil.example/p.json'
  hostile.files.set('https://updates.example/index.json', JSON.stringify(index))
  await assert.rejects(createNodeUpdateService({ packStore: store, engineStore, environment: env, ...hostile }).apply('demo', { indexUrl: 'https://updates.example/index.json' }), /same host|index host/)
  // pinned
  await store.setPackPin('demo', 1)
  await assert.rejects(createNodeUpdateService({ packStore: store, engineStore, environment: env, ...feed([v2]) }).apply('demo', { indexUrl: 'https://updates.example/index.json' }), /pinned/)
})

test('auto-update installs only compatible updates from a verified index and skips pinned/incompatible packs', async t => {
  const { store, engineStore } = await setup(t)
  const env = { providerVersion: 1, baileysVersion: '0.5.6', aharaneVersion: '1.0.0' }
  await store.install(makePack('alpha', 1)); await store.install(makePack('beta', 1)); await store.install(makePack('gamma', 1))
  await store.setPackPin('beta', 1)
  const needsNewProvider = (() => { const p = makePack('gamma', 2, { requires: { provider: 9 } }); return p })()
  const keys = generateKeyPairSync('ed25519')
  const pem = keys.publicKey.export({ type: 'spki', format: 'pem' })
  const packs = [makePack('alpha', 2), makePack('beta', 2), needsNewProvider]
  const service = createNodeUpdateService({ packStore: store, engineStore, environment: env, publicKey: pem, ...feed(packs, { keys }) })
  assert.equal((await service.autoUpdate('https://updates.example/index.json')).skipped, 'disabled', 'off by default')
  await store.updateSettings({ autoUpdate: 'compatible', indexUrl: 'https://updates.example/index.json' })
  const result = await service.autoUpdate()
  assert.deepEqual(result.applied.map(a => a.id), ['alpha'])
  assert.deepEqual(result.skippedPacks.map(s => [s.id, s.reason]).sort(), [['beta', 'pinned'], ['gamma', 'incompatible']])
  const versions = Object.fromEntries((await store.listInstalled()).map(p => [p.id, p.version]))
  assert.deepEqual(versions, { alpha: 2, beta: 1, gamma: 1 })
  // unsigned index (no key configured) never auto-installs
  const unsigned = createNodeUpdateService({ packStore: store, engineStore, environment: env, ...feed([makePack('alpha', 3)]) })
  assert.equal((await unsigned.autoUpdate('https://updates.example/index.json')).skipped, 'index-not-signed')
})

test('legacy node-packs directory is still read, with computed integrity', async t => {
  const { dir, store } = await setup(t)
  await writeFile(join(dir, 'node-packs', 'old.json'), JSON.stringify({ id: 'old', name: 'Old', version: 1, engines: [{ manifest: manifest('old', 'a'), code: 'export function run(){ return { result: "x" } }' }] }))
  const report = await store.reload()
  const pack = report.packs.find(p => p.id === 'old')
  assert.equal(pack.status, 'loaded')
  assert.equal(pack.legacy, true)
  assert.equal(await readFile(join(dir, 'node-packs', 'old.json'), 'utf8').then(Boolean), true)
})
