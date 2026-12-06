import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDeploymentHistoryStore } from '../src/deployment-history.js'

async function withStore(run, maxEntries) {
  const dataDir = await mkdtemp(join(tmpdir(), 'aharane-history-test-'))
  try { await run(createDeploymentHistoryStore({ dataDir, maxEntries }), dataDir) }
  finally { await rm(dataDir, { recursive: true, force: true }) }
}

test('stores deployment metadata outside the release tree with private permissions', async () => {
  await withStore(async (store, dataDir) => {
    const sha = 'a'.repeat(40)
    const event = await store.upsert({
      updateId: '12345678-1234-4234-8234-123456789abc',
      source: 'github', status: 'awaiting-healthcheck', version: '1.2.3',
      sourceRef: { owner: 'owner', repo: 'aharane', branch: 'main', sha, message: 'Release update' },
      previousRelease: '/opt/aharane/releases/old',
      candidateRelease: '/opt/aharane/releases/new',
      startedAt: '2026-12-06T00:00:00.000Z',
      token: 'must-never-be-written',
    })
    assert.equal(event.sourceRef.sha, sha)
    assert.equal(event.release, 'new')
    assert.equal(event.previousRelease, 'old')
    const file = join(dataDir, 'updates', 'history.json')
    assert.equal((await stat(file)).mode & 0o777, 0o600)
    const raw = await readFile(file, 'utf8')
    assert.equal(raw.includes('must-never-be-written'), false)
    assert.equal(JSON.parse(raw).length, 1)
  })
})

test('upserts the same deployment instead of duplicating history rows', async () => {
  await withStore(async store => {
    const updateId = '12345678-1234-4234-8234-123456789abc'
    await store.upsert({ updateId, source: 'zip', status: 'awaiting-healthcheck', version: '1.0.0' })
    await store.upsert({ updateId, source: 'zip', status: 'succeeded', version: '1.0.0', finishedAt: '2026-12-06T01:00:00Z' })
    const rows = await store.list()
    assert.equal(rows.length, 1)
    assert.equal(rows[0].status, 'succeeded')
    assert.ok(rows[0].finishedAt)
  })
})

test('keeps history bounded and stores only a safe release basename', async () => {
  await withStore(async store => {
    for (let i = 0; i < 25; i += 1) {
      await store.upsert({
        updateId: `12345678-1234-4234-8234-${String(i).padStart(12, '0')}`,
        source: 'manual-files', status: 'succeeded', release: '../../etc/passwd',
      })
    }
    const rows = await store.list({ limit: 100 })
    assert.equal(rows.length, 20)
    assert.equal(rows[0].release, 'passwd')
  }, 20)
})

test('retains the deployment file summary when a later health-check update only changes status', async () => {
  await withStore(async store => {
    const updateId = '12345678-1234-4234-8234-123456789abc'
    await store.upsert({
      updateId, source: 'github', status: 'awaiting-healthcheck', version: '1.0.0',
      changedFiles: ['src/index.js', 'control-centre/production-bridge.js'], changedCount: 2,
    })
    await store.upsert({ updateId, source: 'github', status: 'succeeded', version: '1.0.0' })
    const [row] = await store.list()
    assert.equal(row.status, 'succeeded')
    assert.equal(row.changedCount, 2)
    assert.deepEqual(row.changedFiles, ['src/index.js', 'control-centre/production-bridge.js'])
  })
})
