import test from 'node:test'
import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { randomBytes } from 'node:crypto'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { createAutomationQueue } from '../src/automation-queue.js'
import { saveStudioSettings } from '../src/studio-settings.js'

test('automation has separate budgets, FIFO per chat and an observable capacity limit', async () => {
  const q = createAutomationQueue({ concurrency: 2, capacity: 3 })
  const output = []
  const gate = Promise.withResolvers()
  q.submit('public', 'first', async () => { await gate.promise; output.push('first') })
  q.submit('public', 'first', () => output.push('second'))
  q.submit('public', 'other', () => output.push('other'))
  assert.equal(q.submit('public', 'excess', () => {}), false)
  q.submit('private', 'first', () => output.push('private'))
  await delay(0)
  assert.deepEqual(output, ['other', 'private'])
  gate.resolve()
  await q.close()
  assert.deepEqual(output, ['other', 'private', 'first', 'second'])
  assert.equal(q.snapshot().public.saturated, 1)
  assert.equal(q.snapshot().public.queued, 0)
  assert.equal(q.submit('private', 'late', () => {}), false)
})

async function until(check) {
  for (let n = 0; n < 300; n++) { if (await check()) return; await delay(20) }
  assert.fail('Timed out waiting for the synthetic runtime')
}

test('local transport, real dispatch and HTTP outbox survive replay and an ambiguous send', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'aharane-dispatch-'))

  const probe = createServer()
  probe.listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const port = probe.address().port
  await new Promise(resolve => probe.close(resolve))
  const token = randomBytes(32).toString('hex')
  const sender = '15550000001@s.whatsapp.net', other = '15550000002@s.whatsapp.net'
  for (const account of ['private', 'public']) {
    const auth = join(dir, account === 'public' ? 'whatsapp-auth' : 'whatsapp-auth-private')
    await mkdir(auth)
    await writeFile(join(auth, 'creds.json'), JSON.stringify({ registered: true, me: { id: sender, name: account } }))
  }
  await saveStudioSettings(join(dir, 'studio-settings.json'), { public: { commandCooldown: 0, welcomeMessage: 'Fixture welcome' } })
  const sent = [], ready = new Set()
  let child
  async function start() {
    ready.clear()
    child = fork(new URL('../src/index.js', import.meta.url), [], {
      cwd: new URL('../', import.meta.url), execArgv: ['--import', './dev/fixture-loader.mjs'],
      env: { PATH: process.env.PATH, AHARANE_TEST_IPC: '1', AHARANE_HOST: '127.0.0.1', AHARANE_PORT: String(port),
        AHARANE_DATA_DIR: dir, AHARANE_APP_BASE: dir, AHARANE_ADMIN_TOKEN: token, LOG_LEVEL: 'error' },
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
    })
    child.stderr.resume()
    child.on('message', msg => { if (msg.ready) ready.add(msg.ready); if (msg.sent) sent.push(msg) })
    await until(() => ready.size === 2)
  }
  async function stop() {
    if (!child || child.exitCode !== null || child.signalCode) return
    const exited = once(child, 'exit')
    child.disconnect()
    child.kill('SIGTERM')
    await exited
  }
  t.after(async () => { await stop(); await rm(dir, { recursive: true, force: true }) })
  const msg = (jid, id, text = '!ping', fromMe = false) => ({
    key: { remoteJid: jid, id, fromMe }, message: { conversation: text },
    messageTimestamp: Math.floor(Date.now() / 1000),
  })
  const upsert = (account, type, ...messages) => child.send({ account, upsert: { type, messages } })
  await start()
  upsert('public', 'notify', msg(sender, 'shared'), msg(other, 'shared'), msg(sender, 'shared'))
  await until(() => sent.length === 4)
  assert.deepEqual(sent.map(x => x.text).sort(), ['Aharane is online.', 'Aharane is online.', 'Fixture welcome', 'Fixture welcome'])
  const post = async (text, clientMessageId) => fetch('http://127.0.0.1:' + port + '/api/chats/public/' + encodeURIComponent(sender) + '/send', {
    method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify({ text, clientMessageId }),
  }).then(r => r.json())
  assert.equal((await post('synthetic ambiguous send', 'uncertain-id')).state, 'uncertain')
  assert.equal((await post('synthetic ambiguous send', 'uncertain-id')).state, 'uncertain')
  assert.equal(sent.filter(x => x.text === 'synthetic ambiguous send').length, 1)
  assert.equal((await post('fixture accepted', 'accepted-id')).state, 'accepted')
  assert.equal((await post('fixture accepted', 'accepted-id')).idempotentReplay, true)
  assert.equal(sent.filter(x => x.text === 'fixture accepted').length, 1)
  await stop()
  await start()
  upsert('public', 'notify', msg(sender, 'shared'))
  upsert('public', 'append', msg(other, 'historical'))
  upsert('public', 'notify', msg(other, 'historical'), msg(other, 'own', '!ping', true))
  upsert('public', 'notify', msg(other, 'barrier'))
  await until(() => sent.length >= 7)
  assert.equal(sent.length, 7)
  assert.equal(sent.at(-1).text, 'Aharane is online.')
  assert.equal(sent.at(-1).jid, other)
})
