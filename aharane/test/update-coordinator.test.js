import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import express from 'express'
import { createUpdateCoordinator, registerUpdateRoutes, validateApprovedUpdates } from '../src/update-coordinator.js'

const admin = { kind: 'studio-admin', id: 'studio-admin' }
const sourceCommit = 'a'.repeat(40)
const runtime = {
  id: 'runtime-0.2.0', version: '0.2.0', sourceCommit,
  minimumRuntimeVersion: '0.1.0', maximumRuntimeVersion: '0.1.9', minimumAppVersion: '0.1.0',
  artifactUrl: 'https://github.com/777-hub-cell/my-whole-life-s-work/releases/download/approved-test/runtime.zip',
  sha256: 'b'.repeat(64), nodeMajor: 24,
  dependencies: { express: '4.21.2', pino: '9.5.0', yauzl: '3.4.0', ws: '8.23.0', 'quickjs-emscripten': '0.32.0', '@itsliaaa/baileys': '0.5.6' },
  ci: { runId: 123, sourceCommit, conclusion: 'success', checks: ['backend', 'android', 'dependency-lock', 'security', 'artifact'] },
  releaseNotes: 'Test-only approved runtime.',
}
const android = {
  packageId: 'com.aharane.studio', version: '0.2.0', versionCode: 200,
  url: 'https://github.com/777-hub-cell/my-whole-life-s-work/releases/download/approved-test/aharane.apk',
  sha256: 'c'.repeat(64), certificateSha256: 'd'.repeat(64), signing: 'release', downloadBytes: 1234,
  releaseNotes: 'Test-only approved APK.', sourceCommit, ciRunId: 123,
}
const feed = () => structuredClone({ schemaVersion: 1, runtime, android })
const request = () => ({ releaseId: runtime.id, confirmation: 'apply-approved-runtime-update', requestId: randomUUID() })
function adapter(events, overrides = {}) {
  return {
    stage: async release => { events.push('stage'); return { releaseId: release.id } },
    verify: async () => { events.push('verify'); return true },
    preflight: async () => { events.push('preflight'); return true },
    activate: async () => { events.push('activate') },
    health: async () => { events.push('health'); return true },
    rollback: async () => { events.push('rollback'); return true },
    ...overrides,
  }
}
async function directory(t) {
  const path = await mkdtemp(join(tmpdir(), 'aharane-update-test-'))
  t.after(() => rm(path, { recursive: true, force: true }))
  return path
}
async function coordinator(t, options = {}) {
  const dataDir = await directory(t)
  return createUpdateCoordinator({ dataDir, currentVersion: '0.1.0', libraryVersion: () => 'catalogue-test', loadApproved: async () => feed(), ...options })
}

test('approved feed accepts immutable reviewed runtime and APK metadata', () => {
  const value = validateApprovedUpdates(feed())
  assert.equal(value.runtime.dependencies['@itsliaaa/baileys'], '0.5.6')
  assert.equal(value.android.packageId, 'com.aharane.studio')
  value.runtime.version = '9.9.9'
  assert.equal(runtime.version, '0.2.0')
})

test('feed rejects executable fields, arbitrary hosts, traversal and dependency substitution', () => {
  for (const mutate of [
    value => { value.runtime.command = 'restart' },
    value => { value.runtime.artifactUrl = 'https://evil.example/runtime.zip' },
    value => { value.runtime.artifactUrl = 'https://github.com/777-hub-cell/my-whole-life-s-work/releases/download/x/../runtime.zip' },
    value => { value.runtime.dependencies['@whiskeysockets/baileys'] = '7.0.0-rc14' },
    value => { value.runtime.dependencies['@itsliaaa/baileys'] = 'latest' },
    value => { value.runtime.ci.conclusion = 'failure' },
    value => { value.runtime.ci.sourceCommit = 'e'.repeat(40) },
    value => { value.runtime.ci.checks.pop() },
    value => { value.runtime.sourceCommit = 'main' },
    value => { value.runtime.nodeMajor = 20 },
    value => { value.android.packageId = 'org.other.app' },
    value => { value.android.sha256 = 'bad' },
    value => { value.android.certificateSha256 = 'bad' },
    value => { value.android.signing = 'unsigned' },
    value => { value.android.versionCode = -1 },
    value => { value.android.url = 'http://github.com/file.apk' },
  ]) {
    const value = feed()
    mutate(value)
    assert.throws(() => validateApprovedUpdates(value))
  }
})

test('missing approved releases are honest unavailable and check does not restart or erase catalogue', async t => {
  let actions = 0
  const service = await coordinator(t, { loadApproved: async () => ({ schemaVersion: 1, runtime: null, android: null }), adapter: adapter([], { activate: async () => actions++ }) })
  assert.equal(service.status().checkedAt, null)
  const result = await service.check()
  assert.ok(result.checkedAt)
  assert.equal(result.library.currentVersion, 'catalogue-test')
  assert.equal(result.runtime.status, 'unavailable')
  assert.equal(result.android.available, false)
  assert.equal(actions, 0)
})

test('valid release with no trusted adapter is visible but cannot apply', async t => {
  const service = await coordinator(t)
  assert.equal(service.status().runtime.available, true)
  assert.equal(service.status().runtime.canApply, false)
  await assert.rejects(service.apply(request(), admin), { code: 'RUNTIME_UPDATE_UNAVAILABLE' })
})

test('runtime permissions reject ordinary users, both WhatsApp owners and forged account context', async t => {
  const events = []
  const service = await coordinator(t, { adapter: adapter(events) })
  for (const actor of [undefined, { kind: 'user' }, { kind: 'public-owner', id: 'studio-admin' }, { kind: 'private-owner', id: 'studio-admin' }, { kind: 'studio-admin', id: 'public' }]) {
    await assert.rejects(service.apply(request(), actor), { code: 'RUNTIME_UPDATE_FORBIDDEN' })
  }
  assert.deepEqual(events, [])
})

test('client cannot select a URL, ref, workflow, package, command or version', async t => {
  const service = await coordinator(t, { adapter: adapter([]) })
  for (const key of ['url', 'ref', 'workflow', 'package', 'command', 'version', 'account', 'actor']) {
    await assert.rejects(service.apply({ ...request(), [key]: 'untrusted' }, admin), { code: 'INVALID_UPDATE_FIELDS' })
  }
  await assert.rejects(service.apply({ ...request(), confirmation: '' }, admin), { code: 'UPDATE_CONFIRMATION_REQUIRED' })
})

test('successful test adapter stages and verifies before applying, then confirms health and persists audit', async t => {
  const events = []
  const dataDir = await directory(t)
  await mkdir(join(dataDir, 'whatsapp-auth'))
  await writeFile(join(dataDir, 'whatsapp-auth', 'test-session'), 'untouched')
  const service = await coordinator(t, { dataDir, adapter: adapter(events) })
  const input = request()
  const result = await service.apply(input, admin)
  assert.ok(result.operation.id)
  await service.whenIdle()
  assert.deepEqual(events, ['stage', 'verify', 'preflight', 'activate', 'health'])
  assert.equal(service.status().operation.status, 'completed')
  assert.equal(service.status().runtime.currentVersion, '0.2.0')
  assert.equal(await readFile(join(dataDir, 'whatsapp-auth', 'test-session'), 'utf8'), 'untouched')
  const saved = JSON.parse(await readFile(join(dataDir, 'update-centre', 'state.json'), 'utf8'))
  assert.equal(saved.history[0].actor, 'studio-admin')
  assert.equal(saved.history[0].sourceCommit, sourceCommit)
  const restored = await coordinator(t, { dataDir, currentVersion: '0.2.0', adapter: adapter([]) })
  assert.equal(restored.status().operation.id, result.operation.id)
  assert.equal(restored.status().operation.status, 'completed')
  assert.equal((await restored.apply(input, admin)).operation.id, result.operation.id)
})

test('tampered artifact and failed preflight preserve working runtime before activation', async t => {
  for (const overrides of [{ verify: async () => false }, { preflight: async () => false }]) {
    const events = []
    const service = await coordinator(t, { adapter: adapter(events, overrides) })
    await service.apply(request(), admin)
    await service.whenIdle()
    assert.equal(service.status().operation.status, 'failed')
    assert.equal(service.status().runtime.currentVersion, '0.1.0')
    assert.ok(!events.includes('activate'))
    assert.ok(!events.includes('rollback'))
  }
})

test('failed health or partially failed activation rolls back and keeps current version', async t => {
  for (const overrides of [{ health: async () => false }, { activate: async () => { throw new Error('contains sensitive internal details') } }]) {
    const events = []
    const service = await coordinator(t, { adapter: adapter(events, overrides) })
    await service.apply(request(), admin)
    await service.whenIdle()
    assert.equal(service.status().operation.status, 'rolled-back')
    assert.equal(service.status().runtime.currentVersion, '0.1.0')
    assert.ok(events.includes('rollback'))
    assert.ok(!JSON.stringify(service.status()).includes('sensitive'))
  }
})

test('rollback failure blocks later requests and remains blocked after restart', async t => {
  const dataDir = await directory(t)
  const service = await coordinator(t, { dataDir, adapter: adapter([], { health: async () => false, rollback: async () => false }) })
  await service.apply(request(), admin)
  await service.whenIdle()
  assert.equal(service.status().operation.error, 'ROLLBACK_FAILED_REQUIRES_RECOVERY')
  assert.equal(service.status().runtime.canApply, false)
  const restored = await coordinator(t, { dataDir, adapter: adapter([]) })
  assert.equal(restored.status().runtime.canApply, false)
})

test('simultaneous duplicate requests reuse operation and another request cannot update concurrently', async t => {
  let unblock
  const gate = new Promise(resolve => { unblock = resolve })
  const events = []
  const service = await coordinator(t, { adapter: adapter(events, { stage: async () => { events.push('stage'); await gate; return {} } }) })
  const input = request()
  const [first, duplicate] = await Promise.all([service.apply(input, admin), service.apply(input, admin)])
  assert.equal(first.operation.id, duplicate.operation.id)
  await assert.rejects(service.apply(request(), admin), { code: 'RUNTIME_UPDATE_IN_PROGRESS' })
  unblock()
  await service.whenIdle()
  assert.equal(events.filter(row => row === 'stage').length, 1)
  await assert.rejects(service.apply({ ...input, releaseId: 'another-release' }, admin), { code: 'IDEMPOTENCY_KEY_CONFLICT' })
})

test('interrupted operation is recovered as failure rather than falsely reporting success', async t => {
  const dataDir = await directory(t)
  await mkdir(join(dataDir, 'update-centre'))
  await writeFile(join(dataDir, 'update-centre', 'state.json'), JSON.stringify({
    schemaVersion: 1, checkedAt: null, history: [],
    operation: { id: randomUUID(), status: 'applying', previousVersion: '0.1.0', targetVersion: '0.2.0' },
  }))
  const service = await coordinator(t, { dataDir, adapter: adapter([]) })
  assert.equal(service.status().operation.status, 'failed')
  assert.equal(service.status().operation.error, 'INTERRUPTED_UPDATE_REQUIRES_RECOVERY')
  assert.equal(service.status().runtime.canApply, false)
})

test('incompatible or invalid release feed cannot activate and failed checks retain library version', async t => {
  for (const loadApproved of [
    async () => { const value = feed(); value.runtime.minimumRuntimeVersion = '0.1.1'; return value },
    async () => { const value = feed(); value.runtime.minimumAppVersion = '0.2.0'; return value },
    async () => { throw new Error('private path or token') },
  ]) {
    const service = await coordinator(t, { loadApproved, adapter: adapter([]) })
    const result = await service.check()
    assert.equal(result.runtime.canApply, false)
    assert.equal(result.library.currentVersion, 'catalogue-test')
    assert.ok(!JSON.stringify(result).includes('private path'))
    await assert.rejects(service.apply(request(), admin), { code: 'RUNTIME_UPDATE_UNAVAILABLE' })
  }
})

test('real HTTP check and runtime routes enforce supplied authentication middleware and strict input', async t => {
  const service = await coordinator(t)
  const app = express()
  app.use(express.json())
  registerUpdateRoutes(app, {
    coordinator: service,
    requireAdmin: (req, res, next) => req.get('authorization') === 'Bearer test-admin'
      ? next() : res.status(401).json({ ok: false, error: 'Admin authentication required' }),
  })
  const server = app.listen(0, '127.0.0.1')
  await new Promise(resolve => server.once('listening', resolve))
  t.after(() => new Promise(resolve => server.close(resolve)))
  const base = 'http://127.0.0.1:' + server.address().port
  for (const path of ['/api/updates/check', '/api/updates/runtime']) {
    assert.equal((await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 401)
  }
  const headers = { authorization: 'Bearer test-admin', 'content-type': 'application/json' }
  const check = await fetch(base + '/api/updates/check', { method: 'POST', headers, body: '{}' })
  assert.equal(check.status, 200)
  assert.ok((await check.json()).checkedAt)
  const bad = await fetch(base + '/api/updates/check', { method: 'POST', headers, body: JSON.stringify({ url: 'evil' }) })
  assert.equal(bad.status, 400)
  const status = await fetch(base + '/api/updates/status', { headers })
  assert.equal((await status.json()).runtime.canApply, false)
})
