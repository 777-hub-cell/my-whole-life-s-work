import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createEngineStore } from '../src/engine-store.js'
import { createServerNodePackStore } from '../src/node-pack-store.js'

const manifest = (extra = {}) => ({
  id: 'tools-uppercase',
  name: 'Uppercase text',
  version: 1,
  entryPoint: 'run',
  inputs: [{ id: 'value', type: 'string' }],
  outputs: [{ id: 'result', type: 'string' }],
  permissions: [],
  allowedHosts: [],
  ...extra,
})

const code = 'export function run(inputs) { return { result: String(inputs.value || "").toUpperCase() } }'

async function fixture(t) {
  const dataDir = await mkdtemp(join(tmpdir(), 'aharane-node-packs-'))
  t.after(() => rm(dataDir, { recursive: true, force: true }))
  const engineStore = createEngineStore({ dataDir })
  await engineStore.init()
  const registered = []
  const packs = createServerNodePackStore({
    dataDir,
    engineStore,
    registerEngineNode: item => registered.push(item),
  })
  await packs.init()
  return { dataDir, engineStore, packs, registered, packDir: join(dataDir, 'node-packs') }
}

function pack(overrides = {}) {
  return {
    id: 'tools',
    name: 'Tools',
    version: 1,
    description: 'Example server-managed logic nodes.',
    engines: [{ manifest: manifest(), code }],
    ...overrides,
  }
}

test('server node packs install versioned Engines and skip unchanged code on refresh', async t => {
  const { dataDir, engineStore, packs, registered, packDir } = await fixture(t)
  await writeFile(join(packDir, 'tools.json'), JSON.stringify(pack()), 'utf8')

  const installed = await packs.reload()
  assert.equal(installed.loadedEngines, 1)
  assert.equal(installed.updatedEngines, 0)
  assert.equal(installed.packs[0].engines[0].status, 'installed')
  assert.equal((await engineStore.get('tools-uppercase')).revision, 1)
  assert.deepEqual(registered.map(item => item.id), ['tools-uppercase'])

  const unchanged = await packs.reload()
  assert.equal(unchanged.unchangedEngines, 1)
  assert.equal((await engineStore.get('tools-uppercase')).revision, 1)

  const updatedPack = pack({
    version: 2,
    engines: [{ manifest: manifest({ version: 2 }), code: code.replace('toUpperCase()', 'toLowerCase()') }],
  })
  await writeFile(join(packDir, 'tools.json'), JSON.stringify(updatedPack), 'utf8')
  const updated = await packs.reload()
  assert.equal(updated.updatedEngines, 1)
  assert.equal(updated.packs[0].engines[0].status, 'updated')
  const saved = await engineStore.get('tools-uppercase')
  assert.equal(saved.revision, 2)
  assert.equal(saved.manifest.version, 2)
  assert.match(saved.code, /toLowerCase/)
  assert.equal(dataDir.length > 0, true)
})

test('invalid server node packs are reported without installing an Engine', async t => {
  const { engineStore, packs, packDir } = await fixture(t)
  const invalid = pack({
    engines: [{ manifest: manifest({ id: 'outside-pack-namespace' }), code }],
  })
  await writeFile(join(packDir, 'tools.json'), JSON.stringify(invalid), 'utf8')

  const report = await packs.reload()
  assert.equal(report.loadedEngines, 0)
  assert.equal(report.errors.length, 1)
  assert.match(report.errors[0].error, /pack namespace/)
  assert.equal(await engineStore.get('outside-pack-namespace'), null)
})

test('pack source is stored as sandboxed Engine code and is not evaluated by the loader', async t => {
  const { packs, engineStore, packDir } = await fixture(t)
  const marker = 'globalThis.__aharaneNodePackLoaderMustNotEvaluate = true'
  const source = 'export function run(inputs) { ' + marker + '; return { result: inputs.value } }'
  await writeFile(join(packDir, 'tools.json'), JSON.stringify(pack({
    engines: [{ manifest: manifest(), code: source }],
  })), 'utf8')

  const report = await packs.reload()
  assert.equal(report.loadedEngines, 1)
  assert.equal((await engineStore.get('tools-uppercase')).code, source)
  assert.equal(globalThis.__aharaneNodePackLoaderMustNotEvaluate, undefined)
})
