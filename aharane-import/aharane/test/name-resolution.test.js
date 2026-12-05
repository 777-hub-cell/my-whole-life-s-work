import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createChatStore } from '../src/chat-store.js'

test('LID and phone identities resolve to the same display name', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'aharane-names-'))
  try {
    const store = createChatStore({ dataDir })
    const group = '120363111111111111@g.us'
    const msg = (id, key, pushName) => ({ key: { id, remoteJid: group, fromMe: false, ...key }, message: { conversation: id }, messageTimestamp: 1000 + id.length, pushName })
    await store.recordMessage({ sessionId: 'public', message: msg('a', { participant: '99887766554433@lid', participantAlt: '2348012345678@s.whatsapp.net' }, 'Ada') })
    await store.recordMessage({ sessionId: 'public', message: msg('bb', { participant: '2348012345678@s.whatsapp.net' }, '') })
    const rows = await store.getMessages('public', group)
    assert.deepEqual(rows.map(row => row.senderName), ['Ada', 'Ada'])
    const names = await store.resolveNames('public', ['99887766554433@lid'])
    assert.equal(names['99887766554433@lid'].name, 'Ada')
  } finally { await rm(dataDir, { recursive: true, force: true }) }
})

test('saved contact names beat push names and link LID to phone', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'aharane-contacts-'))
  try {
    const store = createChatStore({ dataDir })
    const jid = '2348099999999@s.whatsapp.net'
    await store.recordMessage({ sessionId: 'public', message: { key: { id: 'x1', remoteJid: jid, fromMe: false }, message: { conversation: 'hey' }, messageTimestamp: 2000, pushName: 'dayo_99' } })
    let chats = await store.listChats('public')
    assert.equal(chats[0].name, 'dayo_99')
    await store.recordContacts('public', [{ id: jid, lid: '11122233344455@lid', name: 'Dayo (Work)', notify: 'dayo_99' }])
    chats = await store.listChats('public')
    assert.equal(chats[0].name, 'Dayo (Work)')
    // A later push-name-only update must not clobber the saved name.
    await store.recordContacts('public', [{ id: jid, notify: 'dayo_new' }])
    const names = await store.resolveNames('public', ['11122233344455@lid', jid])
    assert.equal(names['11122233344455@lid'].name, 'Dayo (Work)')
    assert.equal(names[jid].name, 'Dayo (Work)')
    // Accounts are isolated.
    const other = await store.resolveNames('private', [jid])
    assert.equal(other[jid].name, '')
  } finally { await rm(dataDir, { recursive: true, force: true }) }
})
