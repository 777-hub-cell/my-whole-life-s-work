import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createMessageDedupeStore } from '../src/message-dedupe-store.js'

test('message claims are unique per account and persist across store instances', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'aharane-message-dedupe-'))
  try {
    const first = createMessageDedupeStore({ dataDir: dir })
    await first.init()
    assert.equal(await first.claim('public', '2348012345678@s.whatsapp.net', 'message-1'), true)
    assert.equal(await first.claim('public', '2348012345678@s.whatsapp.net', 'message-1'), false)
    assert.equal(await first.claim('private', '2348012345678@s.whatsapp.net', 'message-1'), true)

    const afterRestart = createMessageDedupeStore({ dataDir: dir })
    await afterRestart.init()
    assert.equal(await afterRestart.claim('public', '2348012345678@s.whatsapp.net', 'message-1'), false)
    assert.equal(await afterRestart.claim('private', '2348012345678@s.whatsapp.net', 'message-2'), true)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('concurrent duplicate upserts admit automation only once', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'aharane-message-dedupe-race-'))
  try {
    const store = createMessageDedupeStore({ dataDir: dir })
    const claims = await Promise.all(Array.from({ length: 20 }, () =>
      store.claim('public', '2348012345678@s.whatsapp.net', 'same-message')
    ))
    assert.equal(claims.filter(Boolean).length, 1)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('message dedupe rejects malformed identities', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'aharane-message-dedupe-invalid-'))
  try {
    const store = createMessageDedupeStore({ dataDir: dir })
    await assert.rejects(store.claim('public', '', 'message-1'), /valid conversation/)
    await assert.rejects(store.claim('guest', '2348012345678@s.whatsapp.net', 'message-1'), /Unknown WhatsApp account/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})


test('one-time chat-history seed prevents replay after restart', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'aharane-message-dedupe-seed-'))
  try {
    const store = createMessageDedupeStore({ dataDir: dir })
    assert.equal(await store.needsHistorySeed(), true)
    await store.seed('public', [
      { jid: '2348012345678@s.whatsapp.net', id: 'old-command-1' },
      { jid: '2348012345678@s.whatsapp.net', id: 'old-command-2' },
    ])
    assert.equal(await store.claim('public', '2348012345678@s.whatsapp.net', 'old-command-1'), false)
    assert.equal(await store.completeHistorySeed(), true)

    const afterRestart = createMessageDedupeStore({ dataDir: dir })
    assert.equal(await afterRestart.needsHistorySeed(), false)
    assert.equal(await afterRestart.claim('public', '2348012345678@s.whatsapp.net', 'old-command-2'), false)
    assert.equal(await afterRestart.claim('public', '2348012345678@s.whatsapp.net', 'new-command'), true)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})


test('history-sync batches are deduped across restarts without displacing newer live claims', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'aharane-message-dedupe-history-'))
  try {
    const jid = '2348012345678@s.whatsapp.net'
    const store = createMessageDedupeStore({ dataDir: dir })
    await store.init()
    assert.equal(await store.claim('public', jid, 'live-command'), true)
    assert.equal(await store.rememberHistory('public', [
      { jid, id: 'history-message' },
      { jid, id: 'history-message' },
    ]), 1)
    assert.equal(await store.claim('public', jid, 'history-message'), false)
    assert.equal(await store.completeHistorySeed(), true)

    const afterRestart = createMessageDedupeStore({ dataDir: dir })
    await afterRestart.init()
    assert.equal(await afterRestart.claim('public', jid, 'history-message'), false)
    assert.equal(await afterRestart.claim('public', jid, 'live-command'), false)
    assert.equal(await afterRestart.claim('public', jid, 'new-command'), true)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
