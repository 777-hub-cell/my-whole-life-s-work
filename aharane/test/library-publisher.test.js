import test, { afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { getLibraryCatalogue, setActiveLibraryRelease, activeLibraryRelease } from '../src/library-catalogue.js'
import { createLibraryPublisher, registerLibraryPublishingRoutes, LibraryPublishError } from '../src/library-publisher.js'

const NODE = 'node:message.sendText'
const named = name => ({ [NODE]: { name, description: 'Sends plain text to the current chat.' } })
const baseline = () => getLibraryCatalogue('public')
const asset = (account = 'public', id = NODE) => JSON.parse(getLibraryCatalogue(account).payload).assets.find(row => row.id === id)
const dirs = []
async function fresh() {
  const dataDir = await mkdtemp(join(tmpdir(), 'aharane-library-'))
  dirs.push(dataDir)
  return { dataDir, publisher: createLibraryPublisher({ dataDir, now: (() => { let n = 0; return () => new Date(Date.UTC(2026, 10, 30, 0, 0, n++)) })() }) }
}
afterEach(async () => {
  setActiveLibraryRelease({ sequence: 0, overrides: {} })
  await Promise.all(dirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })))
})
const rejects = (promise, code, status) => assert.rejects(promise, error => error instanceof LibraryPublishError && error.code === code && (status === undefined || error.status === status))

test('with no release the catalogue is the unchanged built-in one', () => {
  const before = baseline().sha256
  assert.equal(activeLibraryRelease().sequence, 0)
  assert.equal(getLibraryCatalogue('public').sha256, before)
})

test('drafts reject anything beyond declarative presentation and configuration', async () => {
  const { publisher } = await fresh()
  const bad = [
    [{ [NODE]: { ports: { inputs: [], outputs: [] } } }, 'ports'],
    [{ [NODE]: { engineId: 'aharane.conversion' } }, 'engineId'],
    [{ [NODE]: { handlerId: 'workflow:x' } }, 'handlerId'],
    [{ [NODE]: { capabilities: [] } }, 'capabilities'],
    [{ [NODE]: { accountScopes: ['private'] } }, 'accountScopes'],
    [{ 'node:does.not.exist': { name: 'x' } }, 'unknown asset'],
    [{ [NODE]: {} }, 'empty change'],
    [{ [NODE]: { name: '' } }, 'empty name'],
    [{ [NODE]: { name: 'x', code: 'process.exit()' } }, 'executable payload'],
    [{ [NODE]: { configurationFields: [{ id: 'a', label: 'A', control: 'script', required: false }] } }, 'unsupported control'],
    [{ 'aharane.workflow': { configurationFields: [] } }, 'engine configuration'],
    [[], 'array'], [null, 'null'], ['x', 'string'],
  ]
  for (const [overrides, label] of bad) await rejects(publisher.saveDraft({ overrides }), 'INVALID_PUBLICATION', 400, label)
  assert.equal(publisher.listDrafts().length, 0)
})

test('publish activates an immutable numbered release and changes only presentation', async () => {
  const { publisher } = await fresh()
  const before = asset()
  const baselineHash = baseline().sha256
  const draft = await publisher.saveDraft({ overrides: named('Send a text'), note: 'Clearer name' })
  assert.equal(draft.baseSequence, 0)
  const release = await publisher.publish({ draftId: draft.id, expectedSequence: 0 })
  assert.equal(release.sequence, 1)
  assert.equal(release.parentSequence, 0)
  assert.equal(release.kind, 'publish')
  assert.equal(activeLibraryRelease().sequence, 1)
  const after = asset()
  assert.equal(after.name, 'Send a text')
  assert.notEqual(getLibraryCatalogue('public').sha256, baselineHash)
  assert.equal(after.description, 'Sends plain text to the current chat.')
  assert.deepEqual({ ...after, name: before.name, description: before.description }, before)
  assert.equal(asset('private').name, 'Send a text')
  assert.equal(publisher.listDrafts().length, 0)
  assert.throws(() => { publisher.getRelease(1).overrides[NODE].name = 'tampered' }, TypeError)
})

test('stale or repeated publishes are rejected', async () => {
  const { publisher } = await fresh()
  const first = await publisher.saveDraft({ overrides: named('One') })
  const second = await publisher.saveDraft({ overrides: named('Two') })
  await rejects(publisher.publish({ draftId: first.id, expectedSequence: undefined }), 'EXPECTED_SEQUENCE_REQUIRED')
  await publisher.publish({ draftId: first.id, expectedSequence: 0 })
  await rejects(publisher.publish({ draftId: second.id, expectedSequence: 0 }), 'STALE_RELEASE', 409)
  await rejects(publisher.publish({ draftId: first.id, expectedSequence: 1 }), 'DRAFT_NOT_FOUND', 404)
  assert.equal((await publisher.publish({ draftId: second.id, expectedSequence: 1 })).sequence, 2)
  assert.equal(asset().name, 'Two')
})

test('concurrent publishes cannot both succeed', async () => {
  const { publisher } = await fresh()
  const a = await publisher.saveDraft({ overrides: named('A') })
  const b = await publisher.saveDraft({ overrides: named('B') })
  const results = await Promise.allSettled([publisher.publish({ draftId: a.id, expectedSequence: 0 }), publisher.publish({ draftId: b.id, expectedSequence: 0 })])
  assert.equal(results.filter(row => row.status === 'fulfilled').length, 1)
  assert.equal(publisher.status().latestSequence, 1)
})

test('revert publishes a new release and never edits history', async () => {
  const { dataDir, publisher } = await fresh()
  const baselineHash = baseline().sha256
  for (const [index, name] of ['One', 'Two'].entries()) {
    const draft = await publisher.saveDraft({ overrides: named(name) })
    await publisher.publish({ draftId: draft.id, expectedSequence: index })
  }
  const releaseOne = JSON.stringify(publisher.getRelease(1))
  const reverted = await publisher.revert({ sequence: 1, expectedSequence: 2 })
  assert.equal(reverted.sequence, 3)
  assert.equal(reverted.revertedTo, 1)
  assert.equal(asset().name, 'One')
  assert.equal(JSON.stringify(publisher.getRelease(1)), releaseOne)
  const builtIn = await publisher.revert({ sequence: 0, expectedSequence: 3 })
  assert.equal(builtIn.sequence, 4)
  assert.equal(baseline().sha256, baselineHash)
  assert.deepEqual(publisher.listReleases().map(row => row.sequence), [4, 3, 2, 1])
  await rejects(publisher.revert({ sequence: 99, expectedSequence: 4 }), 'RELEASE_NOT_FOUND', 404)
  const saved = JSON.parse(await readFile(join(dataDir, 'library-publications.json'), 'utf8'))
  assert.equal(saved.releases.length, 4)
})

test('a restart restores the newest valid release and skips tampered ones', async () => {
  const { dataDir, publisher } = await fresh()
  for (const [index, name] of ['One', 'Two'].entries()) {
    const draft = await publisher.saveDraft({ overrides: named(name) })
    await publisher.publish({ draftId: draft.id, expectedSequence: index })
  }
  setActiveLibraryRelease({ sequence: 0, overrides: {} })
  const restarted = createLibraryPublisher({ dataDir })
  assert.deepEqual(await restarted.load(), { activeSequence: 2, latestSequence: 2, skipped: [] })
  assert.equal(asset().name, 'Two')

  const file = join(dataDir, 'library-publications.json')
  const saved = JSON.parse(await readFile(file, 'utf8'))
  saved.releases[1].overrides[NODE].name = 'Edited on disk'
  await writeFile(file, JSON.stringify(saved))
  setActiveLibraryRelease({ sequence: 0, overrides: {} })
  const afterTamper = await createLibraryPublisher({ dataDir }).load()
  assert.equal(afterTamper.activeSequence, 1)
  assert.equal(afterTamper.latestSequence, 2)
  assert.equal(afterTamper.skipped.length, 1)
  assert.equal(asset().name, 'One')
})

test('a missing or unreadable publications file leaves the built-in catalogue active', async () => {
  const { dataDir, publisher } = await fresh()
  assert.deepEqual(await publisher.load(), { activeSequence: 0, latestSequence: 0, skipped: [] })
  await writeFile(join(dataDir, 'library-publications.json'), '{not json')
  assert.equal((await createLibraryPublisher({ dataDir }).load()).activeSequence, 0)
})

test('configuration fields can be republished and the strict schema still applies', async () => {
  const { publisher } = await fresh()
  const fields = [{ id: 'text', label: 'Message text', control: 'multiline', required: true }]
  const draft = await publisher.saveDraft({ overrides: { [NODE]: { configurationFields: fields } } })
  await publisher.publish({ draftId: draft.id, expectedSequence: 0 })
  assert.deepEqual(asset().configurationFields, fields)
  await rejects(publisher.saveDraft({ overrides: { [NODE]: { configurationFields: [...fields, ...fields] } } }), 'INVALID_PUBLICATION')
})

test('admin routes map success, validation, conflict and unexpected failures', async () => {
  const { publisher } = await fresh()
  const routes = new Map()
  const app = Object.fromEntries(['get', 'post', 'delete'].map(method => [method, (path, ...handlers) => routes.set(method + ' ' + path, handlers)]))
  const requireAdmin = (_req, _res, next) => next()
  registerLibraryPublishingRoutes(app, { requireAdmin, publisher })
  assert.equal(routes.size, 7)
  for (const handlers of routes.values()) assert.equal(handlers[0], requireAdmin)
  const call = async (key, req) => {
    const out = { headers: {}, status: 200, body: null }
    const res = { set: (k, v) => { out.headers[k] = v }, status(code) { out.status = code; return this }, json(body) { out.body = body } }
    await routes.get(key)[1](req, res)
    return out
  }
  const saved = await call('post /api/library/publications/drafts', { body: { overrides: named('Route') } })
  assert.equal(saved.status, 200)
  assert.equal(saved.headers['Cache-Control'], 'no-store')
  const invalid = await call('post /api/library/publications/drafts', { body: { overrides: { [NODE]: { ports: 1 } } } })
  assert.equal(invalid.status, 400)
  assert.equal(invalid.body.code, 'INVALID_PUBLICATION')
  const stale = await call('post /api/library/publications/publish', { body: { draftId: saved.body.draft.id, expectedSequence: 5 } })
  assert.equal(stale.status, 409)
  const ok = await call('post /api/library/publications/publish', { body: { draftId: saved.body.draft.id, expectedSequence: 0 } })
  assert.equal(ok.body.release.sequence, 1)
  assert.equal((await call('get /api/library/publications/:sequence', { params: { sequence: '1' } })).body.release.overrides[NODE].name, 'Route')
  assert.equal((await call('get /api/library/publications/:sequence', { params: { sequence: '9' } })).status, 404)
  const broken = { ...publisher, status() { throw new Error('disk path /secret leaked') } }
  const failing = new Map()
  registerLibraryPublishingRoutes(Object.fromEntries(['get', 'post', 'delete'].map(m => [m, (p, ...h) => failing.set(m + ' ' + p, h)])), { requireAdmin() {}, publisher: broken })
  const res = { set() {}, status(code) { this.code = code; return this }, json(body) { this.body = body } }
  await failing.get('get /api/library/publications')[1]({}, res)
  assert.equal(res.code, 500)
  assert.doesNotMatch(JSON.stringify(res.body), /secret/)
})
