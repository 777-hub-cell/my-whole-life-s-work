import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, webcrypto } from 'node:crypto'
import '../control-centre/library-cache.js'
const { create, validate, groups } = globalThis.AharaneLibraryCache
const port = { id: 'text', label: 'Text', type: 'string', required: true }
const base = { name: 'Text', description: 'Trusted text tools', category: 'Tools', version: '1.0.0', schemaVersion: 1, minimumAppVersion: '0.1.0', accountScopes: ['private', 'public'], capabilities: [], deprecated: false }
function envelope(mutate = value => value) {
  const payload = JSON.stringify(mutate({ schemaVersion: 1, minimumAppVersion: '0.1.0', assets: [
    { ...base, id: 'aharane.text', kind: 'engine', operations: [{ id: 'text.echo', handlerId: 'text.echo', inputs: [structuredClone(port)], outputs: [structuredClone(port)] }] },
    { ...base, id: 'node:text.echo', kind: 'node', nodeType: 'text.echo', engineId: 'aharane.text', operationId: 'text.echo', ports: { inputs: [structuredClone(port)], outputs: [structuredClone(port)] }, configurationFields: [{ id: 'text', label: 'Text', control: 'text', required: true }] }
  ] }))
  const sha256 = createHash('sha256').update(payload).digest('hex')
  return { schemaVersion: 1, catalogueVersion: sha256, sha256, payload }
}
function storage() {
  const map = new Map()
  return { getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key, value), map }
}
test('one verified catalogue exposes Engines and Nodes with an existing operation reference', async () => {
  const snapshot = await validate(envelope(), webcrypto)
  assert.deepEqual(snapshot.assets.map(asset => asset.kind), ['engine', 'node'])
  assert.equal(groups(snapshot, 'private')[0].nodes[0].engineId, 'aharane.text')
})
test('cached catalogue is available before delayed refresh and survives application restart', async () => {
  const disk = storage(), first = create({ storage: disk, scope: 'https://example.test|private', crypto: webcrypto, fetchCatalogue: async () => ({ catalogue: envelope() }) })
  await first.refresh()
  let respond
  const pending = new Promise(resolve => { respond = resolve })
  const restarted = create({ storage: disk, scope: 'https://example.test|private', crypto: webcrypto, fetchCatalogue: () => pending })
  const refresh = restarted.refresh()
  const cached = await restarted.read()
  assert.equal(cached.cached, true)
  assert.equal(cached.assets[1].nodeType, 'text.echo')
  respond({ catalogue: envelope() })
  await refresh
})
test('offline and invalid refreshes keep the previous verified snapshot and storage intact', async () => {
  const disk = storage()
  let response = { catalogue: envelope() }, reject = false
  const repo = create({ storage: disk, scope: 'server|private', crypto: webcrypto, fetchCatalogue: async () => { if (reject) throw new Error('Offline'); return response } })
  await repo.refresh()
  const previous = [...disk.map.values()][0]
  reject = true
  await assert.rejects(repo.refresh(), /Offline/)
  reject = false
  response = { catalogue: { ...envelope(), payload: '{}' } }
  await assert.rejects(repo.refresh(), /checksum/)
  assert.equal([...disk.map.values()][0], previous)
  assert.equal((await repo.read()).assets.length, 2)
})
test('server and account cache keys isolate catalogues', async () => {
  const disk = storage()
  const saved = create({ storage: disk, scope: 'a|private', crypto: webcrypto, fetchCatalogue: async () => ({ catalogue: envelope() }) })
  await saved.refresh()
  for (const scope of ['a|public', 'b|private']) {
    const repo = create({ storage: disk, scope, crypto: webcrypto, fetchCatalogue: async () => { throw new Error('Offline') } })
    assert.equal(await repo.read(), null)
  }
})
test('duplicate refresh requests share one network operation', async () => {
  let calls = 0
  const repo = create({ storage: storage(), scope: 'server|public', crypto: webcrypto, fetchCatalogue: async () => { calls++; return { catalogue: envelope() } } })
  await Promise.all([repo.refresh(), repo.refresh()])
  assert.equal(calls, 1)
})
test('validation rejects executable payloads, unknown handlers, unsafe controls and unsupported versions', async () => {
  const invalid = [
    value => { value.assets[1].code = 'fetch("https://evil.test")'; return value },
    value => { value.assets[1].operationId = 'unregistered.operation'; return value },
    value => { value.assets[1].configurationFields[0].control = 'script'; return value },
    value => { value.assets.push(value.assets[1]); return value },
    value => { value.minimumAppVersion = '99.0.0'; return value },
    value => { value.assets[1].ports.inputs[0].type = 'downloaded-code'; return value }
  ]
  for (const mutate of invalid) await assert.rejects(validate(envelope(mutate), webcrypto), /Library validation/)
})
test('unknown future asset data is retained without becoming a rendered or invokable Node', async () => {
  const snapshot = await validate(envelope(value => { value.assets.push({ ...base, id: 'future.asset', kind: 'future', data: 'preserve me' }); return value }), webcrypto)
  assert.equal(snapshot.payload.assets.length, 3)
  assert.equal(snapshot.assets.length, 2)
  assert.equal(groups(snapshot, 'private')[0].nodes.length, 1)
})
test('corrupted stored catalogue is never rendered', async () => {
  const disk = storage()
  disk.setItem('aharane-library-v1:server|private', JSON.stringify({ envelope: { ...envelope(), sha256: '0'.repeat(64) } }))
  const repo = create({ storage: disk, scope: 'server|private', crypto: webcrypto, fetchCatalogue: async () => ({ catalogue: envelope() }) })
  assert.equal(await repo.read(), null)
})
