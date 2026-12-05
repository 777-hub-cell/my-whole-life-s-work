import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createChatStore } from '../src/chat-store.js'

const DAY = 86_400_000
const jid = '2348012345678@s.whatsapp.net'

test('retention removes old media first, then old history, and spares starred rows', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'aharane-prune-'))
  try {
    const store = createChatStore({ dataDir: dir, logger: { warn() {} }, retention: { historyMs: 7 * DAY } })
    await store.init()
    const now = Date.now()
    const at = days => Math.floor((now - days * DAY) / 1000)
    const text = (id, days, body) => store.recordMessage({ sessionId: 'public', message: { key: { id, remoteJid: jid, fromMe: false }, messageTimestamp: at(days), message: { conversation: body } } })
    const image = async (id, days) => {
      await store.recordMessage({ sessionId: 'public', message: { key: { id, remoteJid: jid, fromMe: false }, messageTimestamp: at(days), message: { imageMessage: { mimetype: 'image/png', fileLength: 5, caption: id } } } })
      await store.downloadMessageMedia('public', jid, id, async () => Buffer.from('image'), {})
    }
    await text('fresh', 1, 'fresh')
    await text('old', 9, 'old')
    await text('kept', 20, 'starred and old')
    await store.setStarred('public', jid, 'kept', true)
    await image('img-fresh', 2)
    await image('img-mid', 6)
    await image('img-old', 10)

    const dry = await store.pruneOlderThan('public', { mediaMs: 5 * DAY, historyMs: 7 * DAY, dryRun: true })
    assert.equal(dry.mediaRows, 1)
    assert.equal(dry.historyRows, 2)
    assert.equal((await readdir(join(dir, 'chat-media', 'public'))).length, 3)

    const result = await store.pruneOlderThan('public', { mediaMs: 5 * DAY, historyMs: 7 * DAY })
    assert.equal(result.mediaRows, 1)
    assert.equal(result.historyRows, 2)
    assert.equal((await readdir(join(dir, 'chat-media', 'public'))).length, 1)

    const ids = (await store.getMessages('public', jid)).map(row => row.id).sort()
    assert.deepEqual(ids, ['fresh', 'img-fresh', 'img-mid', 'kept'])
    const mid = (await store.getMessages('public', jid)).find(row => row.id === 'img-mid')
    assert.equal(mid.mediaUrl, '')
    assert.match(mid.mediaUnavailable, /removed/)
    assert.equal(mid.mediaAvailable, false)

    // A history sync must not bring the pruned rows back.
    await store.recordHistoryMessages({ sessionId: 'public', messages: [{ key: { id: 'old', remoteJid: jid, fromMe: false }, messageTimestamp: at(9), message: { conversation: 'old' } }] })
    assert.equal((await store.getMessages('public', jid)).some(row => row.id === 'old'), false)

    // Idempotent.
    const again = await store.pruneOlderThan('public', { mediaMs: 5 * DAY, historyMs: 7 * DAY })
    assert.equal(again.mediaRows + again.historyRows, 0)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

const SECOND = 1000
const withStore = async (options, run) => {
  const { mkdtemp, rm } = await import('node:fs/promises')
  const dir = await mkdtemp(join(tmpdir(), 'aharane-prune2-'))
  try {
    const store = createChatStore({ dataDir: dir, logger: { warn() {} }, ...options })
    await store.init()
    await run(store, dir)
  } finally { await rm(dir, { recursive: true, force: true }) }
}
const incoming = (store, id, secondsAgo, jidValue = jid, body = id) => store.recordMessage({ sessionId: 'public', message: { key: { id, remoteJid: jidValue, fromMe: false }, messageTimestamp: Math.floor(Date.now() / 1000) - secondsAgo, message: { conversation: body } } })

test('pruned messages still count in report statistics, and a backup is written', async () => {
  await withStore({}, async (store, dir) => {
    await incoming(store, 'a', 30)
    await incoming(store, 'b', 20)
    const before = (await store.metrics()).thisMonth
    const result = await store.pruneOlderThan('public', { historyMs: 5 * SECOND, backups: 2 })
    assert.equal(result.historyRows, 2)
    assert.match(result.backup, /^chats-public-.*\.jsonl\.gz$/)
    assert.equal((await store.getMessages('public', jid)).length, 0)
    const after = (await store.metrics()).thisMonth
    assert.equal(after.received, before.received)
    assert.equal(after.received, 2)
    const info = await store.retentionInfo()
    assert.equal(info.backups.count, 1)
    assert.ok(info.accounts.public.statsBytes > 0)
    // A second run inside the same day does not create another backup.
    await incoming(store, 'c', 30)
    const second = await store.pruneOlderThan('public', { historyMs: 5 * SECOND, backups: 2 })
    assert.equal(second.backup, '')
    assert.equal((await store.metrics()).thisMonth.received, 3)
  })
})

test('keep-forever chats, by option or saved list, are skipped', async () => {
  await withStore({}, async store => {
    const other = '2349099999999@s.whatsapp.net', third = '2347000000000@s.whatsapp.net'
    await incoming(store, 'x', 30, jid)
    await incoming(store, 'y', 30, other)
    await incoming(store, 'z', 30, third)
    await store.setKeepForever('public', other, true)
    assert.deepEqual(await store.listKeepForever('public'), [other])
    const result = await store.pruneOlderThan('public', { historyMs: 5 * SECOND, keepJids: ['2348012345678'] })
    assert.equal(result.historyRows, 1)
    assert.equal((await store.getMessages('public', jid)).length, 1)
    assert.equal((await store.getMessages('public', other)).length, 1)
    assert.equal((await store.getMessages('public', third)).length, 0)
    await store.setKeepForever('public', other, false)
    assert.deepEqual(await store.listKeepForever('public'), [])
  })
})

test('size cap removes the oldest media first until the folder fits', async () => {
  await withStore({}, async (store, dir) => {
    const add = async (id, secondsAgo) => {
      await store.recordMessage({ sessionId: 'public', message: { key: { id, remoteJid: jid, fromMe: false }, messageTimestamp: Math.floor(Date.now() / 1000) - secondsAgo, message: { imageMessage: { mimetype: 'image/png', fileLength: 10, caption: id } } } })
      await store.downloadMessageMedia('public', jid, id, async () => Buffer.alloc(10, 1), {})
    }
    await add('m1', 300); await add('m2', 200); await add('m3', 100)
    const dry = await store.pruneOlderThan('public', { mediaBudgetBytes: 15, dryRun: true })
    assert.equal(dry.budgetRows, 2)
    assert.equal((await store.mediaUsage()).files, 3)
    const result = await store.pruneOlderThan('public', { mediaBudgetBytes: 15 })
    assert.equal(result.budgetRows, 2)
    assert.equal((await store.mediaUsage()).files, 1)
    const rows = await store.getMessages('public', jid)
    assert.match(rows.find(row => row.id === 'm1').mediaUnavailable, /storage limit/)
    assert.notEqual(rows.find(row => row.id === 'm3').mediaUrl, '')
  })
})

test('orphan files and expired retention tombstones are cleaned, user deletions are not', async () => {
  const { writeFile, utimes, readFile, appendFile } = await import('node:fs/promises')
  await withStore({}, async (store, dir) => {
    await incoming(store, 'live', 1)
    await incoming(store, 'user-deleted', 1)
    await store.deleteMessage('public', jid, 'user-deleted')
    const mediaDir = join(dir, 'chat-media', 'public')
    const { mkdir } = await import('node:fs/promises')
    await mkdir(mediaDir, { recursive: true })
    const old = new Date(Date.now() - 3 * 3_600_000)
    const orphan = join(mediaDir, 'a'.repeat(64) + '.png'), fresh = join(mediaDir, 'b'.repeat(64) + '.png'), stray = join(mediaDir, 'c.tmp')
    for (const file of [orphan, fresh, stray]) await writeFile(file, 'xx')
    for (const file of [orphan, stray]) await utimes(file, old, old)
    const tomb = join(dir, 'chats', 'public.deleted.jsonl')
    await appendFile(tomb, JSON.stringify({ jid, id: 'ancient', deletedAt: Date.now() - 90 * 86_400_000, reason: 'retention' }) + '\n')
    await appendFile(tomb, JSON.stringify({ jid, id: 'recent', deletedAt: Date.now() - 1000, reason: 'retention' }) + '\n')
    const dry = await store.pruneOlderThan('public', { historyMs: 30 * 86_400_000, tombstoneMs: 60 * 86_400_000, dryRun: true })
    assert.equal(dry.orphanFiles, 2)
    assert.equal(dry.tombstonesDropped, 1)
    const result = await store.pruneOlderThan('public', { historyMs: 30 * 86_400_000, tombstoneMs: 60 * 86_400_000 })
    assert.equal(result.orphanFiles, 2)
    assert.equal(result.tombstonesDropped, 1)
    const left = (await readdir(mediaDir)).sort()
    assert.deepEqual(left, ['b'.repeat(64) + '.png'])
    const text = await readFile(tomb, 'utf8')
    assert.ok(!text.includes('ancient'))
    assert.ok(text.includes('recent'))
    assert.ok(text.includes('user-deleted'))
  })
})
