import test from 'node:test'
import assert from 'node:assert/strict'
import { loadCommandRegistry, dispatchCommand, parseCommand } from '../src/command-registry.js'
import wikiCommand from '../commands/wiki.js'

test('public and private command registries are separate namespaces', async () => {
  const publicRegistry = await loadCommandRegistry(new URL('../commands/', import.meta.url), { scope: 'public' })
  const privateRegistry = await loadCommandRegistry(new URL('../private-commands/', import.meta.url), { scope: 'private' })
  assert.deepEqual([...publicRegistry.commands.keys()].sort(), ['help', 'ping', 'wiki', 'wikipedia'])
  assert.equal(privateRegistry.commands.size, 0)
  assert.equal(publicRegistry.scope, 'public')
  assert.equal(privateRegistry.scope, 'private')
})

const owners = { privateOwnerNumber: '2348012345678', publicOwnerNumber: '2348055555555' }
const ownerJid = '2348012345678@s.whatsapp.net'
const publicOwnerJid = '2348055555555@s.whatsapp.net'
const strangerJid = '2348077777777@s.whatsapp.net'
const groupJid = '120363000000000001@g.us'
const msg = (remoteJid, fromMe = false, extra = {}) => ({ key: { id: 'm1', remoteJid, fromMe, ...extra }, message: { conversation: 'x' } })
const publicAuth = (jid, over = {}) => ({
  source: 'direct', sessionId: 'public', ownerConfig: owners, message: msg(jid), remoteJid: jid, senderJid: jid, ...over,
})
const privateAuth = (over = {}) => ({
  source: 'direct', sessionId: 'private', ownerConfig: owners, message: msg(ownerJid, true), remoteJid: ownerJid,
  senderJid: ownerJid, ownJid: ownerJid, ...over,
})
const registryOf = (scope, name, command = {}) => {
  const calls = []
  return {
    calls,
    registry: { scope, commands: new Map([[name, { name, run: async ctx => { calls.push(ctx) }, ...command }]]), canonical: [] },
  }
}

test('public ownerOnly commands check only the verified Public Owner identity', async () => {
  const { registry, calls } = registryOf('public', 'danger', { ownerOnly: true })
  assert.equal(await dispatchCommand({ registry, rawText: '!danger', auth: publicAuth(strangerJid) }), false)
  assert.equal(calls.length, 0)
  assert.equal(await dispatchCommand({ registry, rawText: '!danger', auth: publicAuth(publicOwnerJid) }), true)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].isPublicOwner, true)
  // The Private Owner never inherits Public Owner privilege.
  assert.equal(await dispatchCommand({ registry, rawText: '!danger', auth: publicAuth(ownerJid) }), false)
})

test('ordinary public commands work for any direct sender but not groups, self or other sessions', async () => {
  const { registry, calls } = registryOf('public', 'ping')
  assert.equal(await dispatchCommand({ registry, rawText: '!ping', auth: publicAuth(strangerJid) }), true)
  assert.equal(calls[0].isPublicOwner, false)
  assert.equal(await dispatchCommand({ registry, rawText: '!ping', auth: publicAuth(groupJid, { senderJid: strangerJid }) }), false)
  assert.equal(await dispatchCommand({ registry, rawText: '!ping', auth: publicAuth(strangerJid, { message: msg(strangerJid, true) }) }), false)
  assert.equal(await dispatchCommand({ registry, rawText: '!ping', auth: publicAuth(strangerJid, { sessionId: 'private' }) }), false)
  assert.equal(await dispatchCommand({ registry, rawText: '!ping', auth: publicAuth('status@broadcast') }), false)
  assert.equal(calls.length, 1)
})

test('private commands run only for verified Private Owner self-chat control', async () => {
  const { registry, calls } = registryOf('private', 'secret')
  const run = auth => dispatchCommand({ registry, rawText: '!secret', auth })
  assert.equal(await run(privateAuth({ sessionId: 'public' })), false)
  assert.equal(await run(privateAuth({ message: msg(ownerJid, false) })), false)
  assert.equal(await run(privateAuth({ remoteJid: strangerJid, message: msg(strangerJid, true) })), false)
  assert.equal(await run(privateAuth({ remoteJid: groupJid, message: msg(groupJid, true) })), false)
  assert.equal(await run(privateAuth({ ownerConfig: { ...owners, privateOwnerNumber: '' } })), false)
  assert.equal(await run(privateAuth({ ownJid: strangerJid })), false)
  assert.equal(calls.length, 0)
  assert.equal(await run(privateAuth()), true)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].privateControl, true)
})

test('a public registry can never be dispatched for the private session or vice versa', async () => {
  const pub = registryOf('public', 'ping')
  const prv = registryOf('private', 'secret')
  assert.equal(await dispatchCommand({ registry: pub.registry, rawText: '!ping', auth: privateAuth() }), false)
  assert.equal(await dispatchCommand({ registry: prv.registry, rawText: '!secret', auth: publicAuth(publicOwnerJid) }), false)
})

test('dispatch ignores spoofed privilege flags and denies without verified auth', async () => {
  const { registry, calls } = registryOf('private', 'secret')
  const spoof = { sessionId: 'private', privateControl: true, isPrivateOwner: true, isPublicOwner: true }
  assert.equal(await dispatchCommand({ registry, rawText: '!secret', context: spoof }), false)
  assert.equal(await dispatchCommand({ registry, rawText: '!secret', context: spoof, auth: {} }), false)
  assert.equal(await dispatchCommand({ registry, rawText: '!secret', context: spoof, auth: privateAuth({ source: 'api' }) }), false)
  assert.equal(await dispatchCommand({ registry, rawText: '!secret', context: spoof, auth: privateAuth({ source: undefined }) }), false)
  assert.equal(calls.length, 0)
  // Even when allowed, caller-supplied flags are overwritten by evaluator output.
  const pub = registryOf('public', 'ping')
  await dispatchCommand({ registry: pub.registry, rawText: '!ping', auth: publicAuth(strangerJid), context: { isPublicOwner: true, privateControl: true } })
  assert.equal(pub.calls[0].isPublicOwner, false)
  assert.equal(pub.calls[0].privateControl, false)
})

test('denied dispatch reports only a safe reason code through the audit hook', async () => {
  const { registry } = registryOf('private', 'secret')
  const seen = []
  await dispatchCommand({
    registry, rawText: '!secret sensitive text', auth: privateAuth({ message: msg(ownerJid, false) }),
    onDenied: (d, meta) => seen.push({ d, meta }),
  })
  assert.equal(seen.length, 1)
  assert.deepEqual(Object.keys(seen[0].d).sort(), ['allow', 'policyVersion', 'reason'])
  assert.equal(seen[0].d.reason, 'not-from-owner-session')
  assert.ok(!JSON.stringify(seen).includes('sensitive'))
})

test('command parser preserves argument text and rejects malformed names', () => {
  assert.deepEqual(parseCommand('!play  First  Choice'), {
    name: 'play', args: ['First', 'Choice'], rawArgs: 'First  Choice',
  })
  assert.equal(parseCommand('hello'), null)
  assert.equal(parseCommand('!'), null)
  assert.equal(parseCommand('!bad/name'), null)
})

test('the real public !ping command replies to a verified direct Public message', async () => {
  const registry = await loadCommandRegistry(new URL('../commands/', import.meta.url), { scope: 'public' })
  const replies = []
  const handled = await dispatchCommand({
    registry,
    rawText: '!ping',
    prefix: '!',
    auth: publicAuth(strangerJid),
    context: { reply: async value => replies.push(String(value)) },
  })
  assert.equal(handled, true)
  assert.deepEqual(replies, ['Aharane is online.'])
})

test('public wiki command provides usage without a query and fetches a short article summary', async () => {
  const originalFetch = globalThis.fetch
  const requests = []
  const replies = []
  globalThis.fetch = async input => {
    const url = new URL(String(input))
    requests.push(url)
    if (url.searchParams.get('list') === 'search') {
      return {
        ok: true,
        json: async () => ({ query: { search: [{ pageid: 42, title: 'Hello' }] } }),
      }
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
    await wikiCommand.run({ args: [], reply: async value => replies.push(value) })
    assert.equal(replies[0], 'Usage: !wiki <topic>')
    replies.length = 0
    await wikiCommand.run({ args: ['hi'], reply: async value => replies.push(value) })
    assert.match(replies[0], /Hello/)
    assert.match(replies[0], /Hello is a greeting/)
    assert.match(replies[0], /https:\/\/en\.wikipedia\.org\/wiki\/Hello/)
    assert.equal(requests.length, 2)
    assert.equal(requests[0].searchParams.get('srsearch'), 'hi')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('wiki command reports no matching article and safely reports request failures', async () => {
  const originalFetch = globalThis.fetch
  const replies = []
  try {
    globalThis.fetch = async () => ({ ok: true, json: async () => ({ query: { search: [] } }) })
    await wikiCommand.run({ args: ['no-such-topic'], reply: async value => replies.push(value) })
    assert.match(replies[0], /could not find a Wikipedia article/)
    replies.length = 0
    globalThis.fetch = async () => ({ ok: false, status: 503, json: async () => ({}) })
    await wikiCommand.run({ args: ['hi'], reply: async value => replies.push(value) })
    assert.match(replies[0], /Wikipedia returned HTTP 503/)
  } finally {
    globalThis.fetch = originalFetch
  }
})
