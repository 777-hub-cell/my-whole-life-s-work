import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createChatStore } from '../src/chat-store.js'

test('Baileys key-level View Once identity is preserved for recovered plain media messages', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'aharane-key-view-once-'))
  try {
    const store = createChatStore({ dataDir: dir, logger: { warn() {} } })
    await store.init()
    const jid = '2348012345678@s.whatsapp.net'
    await store.recordMessage({
      sessionId: 'public',
      message: {
        key: { id: 'recovered-once-image', remoteJid: jid, fromMe: false, isViewOnce: true },
        message: { imageMessage: { mimetype: 'image/jpeg', fileLength: 4, caption: 'Recovered with consent' } },
      },
    })
    const [message] = await store.getMessages('public', jid)
    assert.equal(message.viewOnce, true)
    assert.equal(message.viewOnceViewed, false)
    assert.equal(message.mediaUrl, '')
    assert.equal(await store.getMedia('public', 'recovered-once-image'), null)
    assert.deepEqual(await store.getViewOnceInfo('public', 'recovered-once-image'), {
      jid, viewed: false, mimeType: 'image/jpeg',
    })
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
