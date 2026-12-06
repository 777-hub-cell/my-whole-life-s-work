import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { useMultiFileAuthState } from '@itsliaaa/baileys'
import { createAccountRuntime } from '../src/account-runtime.js'

async function setup(t, overrides = {}) {
  const root = await mkdtemp(join(tmpdir(), 'aharane-local-lifecycle-'))
  const sockets = []
  const config = {
    authDirs: { private: join(root, 'private'), public: join(root, 'public') },
    loadAuthState: async () => ({ state: { creds: { registered: true } }, saveCreds: async () => {} }),
    makeSocket: options => {
      const socket = { ...options, ev: new EventEmitter(), closed: false, end() { this.closed = true } }
      sockets.push(socket)
      return socket
    },
    reconnectBaseMs: 2, reconnectMaxMs: 5, reconnectJitterRatio: 0,
    logger: { info() {}, warn() {}, error() {} },
    ...overrides,
  }
  const runtime = createAccountRuntime(config)
  t.after(async () => {
    await runtime.shutdown().finally(() => rm(root, { recursive: true, force: true }))
  })
  return { config, sockets, runtime }
}

const close = (socket, code) => socket.ev.emit('connection.update', {
  connection: 'close', lastDisconnect: { error: Object.assign(new Error('test fixture'), { output: { statusCode: code } }) },
})
async function until(predicate) {
  const deadline = performance.now() + 2000
  while (!predicate() && performance.now() < deadline) await delay(2)
  assert.ok(predicate())
}

test('concurrent starts share a socket; stale copied callbacks cannot write credentials, publish, or reopen it', async t => {
  let writes = 0
  const { sockets, runtime } = await setup(t, {
    loadAuthState: async () => ({ state: { creds: { registered: true } }, saveCreds: async () => { writes++ } }),
  })
  const [a,b] = await Promise.all([runtime.start('private'),runtime.start('private'),runtime.start('public')])
  assert.equal(a,b)
  assert.equal(sockets.length,2)
  const oldOpen = a.ev.listeners('connection.update')[0], oldCreds = a.ev.listeners('creds.update')[0]
  const unrelatedListener = () => {}
  a.ev.on('creds.update', unrelatedListener)
  close(a, 408)
  close(a, 408)
  await until(() => sockets.length === 3)
  assert.deepEqual(a.ev.listeners('creds.update'), [unrelatedListener])
  oldOpen({ connection: 'open' })
  oldOpen({ connection: 'close' })
  oldCreds()
  await delay(4)
  assert.equal(runtime.snapshot().accounts.private.state, 'connecting')
  assert.equal(runtime.snapshot().accounts.public.state, 'connecting')
  assert.equal(writes,0)
  assert.equal(sockets.length,3)
})

test('repeated post-link 515 consumes the retry budget; an open is required to reset it', async t => {
  const { runtime, sockets } = await setup(t, { reconnectLimit: 2 })
  await runtime.start('public')
  close(sockets[0],515)
  await until(() => sockets.length === 2)
  close(sockets[1],515)
  await until(() => sockets.length === 3)
  close(sockets[2],515)
  assert.equal(runtime.snapshot().accounts.public.state,'reconnect-exhausted')
})

test('registered accounts pause on 429 and connection replacement while the other account stays connected', async t => {
  const { runtime, sockets } = await setup(t)
  const [privateSocket, publicSocket] = await Promise.all([runtime.start('private'),runtime.start('public')])
  publicSocket.ev.emit('connection.update',{connection:'open'})
  close(privateSocket,429)
  await delay(20)
  assert.equal(sockets.length,2)
  assert.equal(runtime.snapshot().accounts.private.state,'rate-limited')
  assert.equal(runtime.snapshot().accounts.public.connected,true)
  await runtime.reconnect('private')
  close(runtime.get('private').socket,440)
  assert.equal(runtime.snapshot().accounts.private.state,'connection-replaced')
  assert.equal(runtime.snapshot().accounts.private.registered,true)
})

test('flushes coalesced updates to the installed atomic auth adapter and restores synthetic credentials', async t => {
  const { config, runtime } = await setup(t, {loadAuthState:useMultiFileAuthState})
  const socket = await runtime.start('private')
  for(let i=0; i<50; i++) {
    socket.auth.creds.nextPreKeyId = i+1
    socket.ev.emit('creds.update',{})
  }
  await runtime.shutdown()
  const restored = createAccountRuntime(config)
  try {
    const next = await restored.start('private')
    assert.equal(next.auth.creds.nextPreKeyId,50)
    const permissions = (await stat(config.authDirs.private)).mode & 0o777
    assert.equal(permissions,0o700)
  } finally {
    await restored.shutdown()
  }
})

test('storage failure is visible, shutdown presses it to completion and a successful retry clears the fault', async t => {
  let deny = true
  const { runtime } = await setup(t, {
    loadAuthState: async () => ({ state: { creds: { registered: true } }, async saveCreds() {
      if (deny) throw new Error('private path and phone number must not be exposed')
    }}),
  })
  const s=await runtime.start('private')
  s.ev.emit('creds.update',{})
  await until(()=>runtime.snapshot().accounts.private.credentialPersistence==='failed')
  await assert.rejects(runtime.stop('private'), /storage space/)
  assert.equal(s.closed,true)
  assert.equal(runtime.snapshot().accounts.private.state,'stopped')
  deny=false
  await runtime.start('private')
  assert.equal(runtime.snapshot().accounts.private.credentialPersistence,'saved')
})

test('live incoming messages bypass blocked history work and queue saturation stays account-local', async t => {
  let releaseHistory
  const historyBlock = new Promise(resolve=>{releaseHistory=resolve})
  const seen=[]
  const { runtime }=await setup(t,{
    ingestionQueueLimit:2,
    onMessages:async({sessionId,event})=>{seen.push(sessionId+' live '+event.messages.join(','))},
    onHistoryMessages:async({sessionId,messages})=>{
      seen.push(sessionId+' history '+messages.join(','))
      if(sessionId==='private'&&messages[0]==='x')await historyBlock
    },
    onMessageUpdates:async()=>{seen.push('updated')},
  })
  const [a,b]=await Promise.all([runtime.start('private'),runtime.start('public')])
  a.ev.emit('messages.upsert',{type:'append',messages:['x']})
  await until(()=>seen.includes('private history x'))
  a.ev.emit('messages.upsert',{type:'notify',messages:['a','b']})
  await until(()=>seen.includes('private live a,b'))
  a.ev.emit('messages.upsert',{type:'notify',requestId:'resend',messages:['y']})
  a.ev.emit('messages.update',[{}])
  a.ev.emit('messages.delete',{keys:[]})
  b.ev.emit('messages.upsert',{type:'notify',messages:['d']})
  await until(()=>seen.includes('public live d'))
  const snapshot=runtime.snapshot().accounts.private.ingestion
  assert.equal(snapshot.highWater,2)
  assert.equal(snapshot.rejectedBatches,1)
  assert.equal(snapshot.rejectedItems,1)
  releaseHistory()
  await runtime.shutdown()
  assert.deepEqual(seen,['private history x','private live a,b','public live d','private history y','updated'])
  assert.equal(runtime.snapshot().accounts.private.ingestion.completedBatches,3)
})

test('candidate expiry clears QR and rejects a late pairing-code result', async t=>{
  const {runtime}=await setup(t,{pairingLifetimeMs:100})
  const pending=assert.rejects(runtime.requestPairingCode('public','00000000'))
  await until(()=>runtime.get('public').pairingCandidate?.socket)
  const candidate=runtime.get('public').pairingCandidate
  let resolveCode
  candidate.socket.requestPairingCode=()=>new Promise(resolve=>{resolveCode=resolve})
  candidate.socket.ev.emit('connection.update',{qr:'synthetic-challenge'})
  await until(()=>resolveCode)
  assert.equal(runtime.pairingQr('private'),'')
  await until(()=>!runtime.get('public').pairingCandidate)
  resolveCode('synthetic-late-result')
  await pending
  assert.equal(runtime.snapshot().accounts.public.pairingExpiresAt,null)
  assert.equal(runtime.pairingQr('public'),'')
  assert.equal(candidate.socket.ev.listenerCount('creds.update'),0)
})
