import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile, writeFile, appendFile, rename } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createChatStore } from '../src/chat-store.js'

const jid = '2348012345678@s.whatsapp.net'
const incoming = (id, text, ts) => ({ key: { id, remoteJid: jid, fromMe: false }, messageTimestamp: ts, message: { conversation: text } })
const texts = async store => (await store.getMessages('private', jid, { limit: 500 })).map(row => row.text)

test('row cache follows appends, rewrites and outside replacement of the archive', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'aharane-row-cache-'))
  try {
    const store = createChatStore({ dataDir: dir, logger: { warn() {} }, limits: { rowCacheBytes: 8 * 1024 * 1024, writeBacklog: 256, mediaConcurrency: 1, mediaBacklog: 8, maxMediaBytes: 1024 * 1024 } })
    await store.init()
    await store.recordMessage({ sessionId: 'private', message: incoming('a', 'one', 1760000001) })
    assert.deepEqual(await texts(store), ['one'])
    // incremental read after an append
    await store.recordMessage({ sessionId: 'private', message: incoming('b', 'two', 1760000002) })
    assert.deepEqual(await texts(store), ['one', 'two'])
    // in-place mutation followed by a rewrite is visible and persisted
    await store.setCommandOutcome('private', jid, 'b', 'succeeded')
    await store.applyReaction('private', jid, 'a', '👍')
    assert.equal((await store.getMessages('private', jid)).find(row => row.id === 'a').reactions.length, 1)
    // append after a rewrite still lands on the adopted cache
    await store.recordMessage({ sessionId: 'private', message: incoming('c', 'three', 1760000003) })
    assert.deepEqual(await texts(store), ['one', 'two', 'three'])
    // deletion
    assert.equal(await store.deleteMessage('private', jid, 'a'), true)
    assert.deepEqual(await texts(store), ['two', 'three'])
    // the file on disk agrees with what the cache served
    const onDisk = (await readFile(join(dir, 'chats', 'private.jsonl'), 'utf8')).trim().split('\n').map(line => JSON.parse(line).id)
    assert.deepEqual(onDisk, ['b', 'c'])
    // another process replaces the file atomically: a new inode must be noticed
    const replacement = join(dir, 'chats', 'private.jsonl.other')
    await writeFile(replacement, JSON.stringify({ id: 'z', jid, fromMe: false, timestamp: 1760000009, type: 'text', text: 'outside' }) + '\n')
    await rename(replacement, join(dir, 'chats', 'private.jsonl'))
    assert.deepEqual(await texts(store), ['outside'])
    // an unterminated final line is served but not cached as complete
    await appendFile(join(dir, 'chats', 'private.jsonl'), JSON.stringify({ id: 'y', jid, fromMe: false, timestamp: 1760000010, type: 'text', text: 'partial' }))
    assert.deepEqual(await texts(store), ['outside', 'partial'])
    await appendFile(join(dir, 'chats', 'private.jsonl'), '\n')
    assert.deepEqual(await texts(store), ['outside', 'partial'])
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('archives above the cache limit are still read correctly', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'aharane-row-cache-small-'))
  try {
    const store = createChatStore({ dataDir: dir, logger: { warn() {} }, limits: { rowCacheBytes: 1, writeBacklog: 256, mediaConcurrency: 1, mediaBacklog: 8, maxMediaBytes: 1024 * 1024 } })
    await store.init()
    await store.recordMessage({ sessionId: 'private', message: incoming('a', 'one', 1760000001) })
    await store.recordMessage({ sessionId: 'private', message: incoming('b', 'two', 1760000002) })
    await store.setCommandOutcome('private', jid, 'b', 'failed')
    assert.deepEqual(await texts(store), ['one', 'two'])
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('a failed mutation never leaves stale rows in the cache', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'aharane-row-cache-fail-'))
  try {
    const store = createChatStore({ dataDir: dir, logger: { warn() {} }, limits: { rowCacheBytes: 8 * 1024 * 1024, writeBacklog: 256, mediaConcurrency: 1, mediaBacklog: 8, maxMediaBytes: 1024 * 1024 } })
    await store.init()
    await store.recordMessage({ sessionId: 'private', message: incoming('a', 'one', 1760000001) })
    await texts(store)
    await assert.rejects(store.setCommandOutcome('private', jid, 'a', 'bogus'))
    assert.deepEqual(await texts(store), ['one'])
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('a burst of receipts is applied together and never downgrades a status', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'aharane-receipts-'))
  try {
    const store = createChatStore({ dataDir: dir, logger: { warn() {} }, limits: { rowCacheBytes: 8 * 1024 * 1024, statusBatchMs: 20, writeBacklog: 256, mediaConcurrency: 1, mediaBacklog: 8, maxMediaBytes: 1024 * 1024 } })
    await store.init()
    for (const [id, ts] of [['a', 1760000001], ['b', 1760000002]]) await store.recordMessage({ sessionId: 'private', message: { key: { id, remoteJid: jid, fromMe: true }, messageTimestamp: ts, message: { conversation: id } } })
    const results = await Promise.all([
      store.updateMessageStatus('private', jid, 'a', 'read'),
      store.updateMessageStatus('private', jid, 'a', 'delivered'),
      store.updateMessageStatus('private', jid, 'b', 'delivered'),
      store.updateMessageStatus('private', jid, 'missing', 'read'),
    ])
    assert.equal(results[0].status, 'read')
    assert.equal(results[1].status, 'read')
    assert.equal(results[2].status, 'delivered')
    assert.equal(results[3], null)
    const status = Object.fromEntries((await store.getMessages('private', jid)).map(row => [row.id, row.status]))
    assert.deepEqual(status, { a: 'read', b: 'delivered' })
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('a history import announces itself once, not once per message', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'aharane-history-'))
  try {
    const events = []
    const store = createChatStore({ dataDir: dir, logger: { warn() {} }, onChange: event => events.push(event), limits: { rowCacheBytes: 8 * 1024 * 1024, writeBacklog: 256, mediaConcurrency: 1, mediaBacklog: 8, maxMediaBytes: 1024 * 1024 } })
    await store.init()
    const messages = Array.from({ length: 25 }, (_, i) => incoming('h' + i, 'old ' + i, 1750000000 + i))
    const { added } = await store.recordHistoryMessages({ sessionId: 'private', messages })
    assert.equal(added, 25)
    assert.equal(events.length, 1)
    assert.equal(events[0].invalidated, true)
    assert.equal((await store.getMessages('private', jid, { limit: 500 })).length, 25)
    // live messages still announce themselves individually
    await store.recordMessage({ sessionId: 'private', message: incoming('live', 'now', 1760000000) })
    assert.equal(events.length, 2)
    assert.equal(events[1].messageId, 'live')
  } finally { await rm(dir, { recursive: true, force: true }) }
})
