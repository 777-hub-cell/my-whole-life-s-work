import test from 'node:test'
import assert from 'node:assert/strict'
import { loadCommandRegistry, dispatchCommand } from '../src/command-registry.js'

const strangerJid = '2348077777777@s.whatsapp.net'
const publicAuth = {
  source: 'direct',
  sessionId: 'public',
  ownerConfig: { privateOwnerNumber: '2348012345678', publicOwnerNumber: '2348055555555' },
  message: { key: { id: 'm1', remoteJid: strangerJid, fromMe: false }, message: { conversation: '!wiki hi' } },
  remoteJid: strangerJid,
  senderJid: strangerJid,
}

test('the real public !wiki hi command dispatches through the registry and replies', async () => {
  const originalFetch = globalThis.fetch
  const requests = []
  const replies = []
  globalThis.fetch = async input => {
    const url = new URL(String(input))
    requests.push(url)
    if (url.searchParams.get('list') === 'search') {
      return { ok: true, json: async () => ({ query: { search: [{ pageid: 42, title: 'Hello' }] } }) }
    }
    if (url.searchParams.get('pageids') === '42') {
      return {
        ok: true,
        json: async () => ({ query: { pages: [{
          pageid: 42,
          title: 'Hello',
          extract: 'Hello is a greeting.',
          fullurl: 'https://en.wikipedia.org/wiki/Hello',
        }] } }),
      }
    }
    throw new Error('Unexpected Wikipedia request.')
  }

  try {
    const registry = await loadCommandRegistry(new URL('../commands/', import.meta.url), { scope: 'public' })
    const handled = await dispatchCommand({
      registry,
      rawText: '!wiki hi',
      prefix: '!',
      auth: publicAuth,
      context: { reply: async value => replies.push(String(value)) },
    })
    assert.equal(handled, true)
    assert.match(replies[0], /Hello/)
    assert.match(replies[0], /Hello is a greeting/)
    assert.match(replies[0], /https:\/\/en\.wikipedia\.org\/wiki\/Hello/)
    assert.equal(requests.length, 2)
  } finally {
    globalThis.fetch = originalFetch
  }
})
