// The socket below never connects to a network.
import { EventEmitter } from 'node:events'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
const moduleUrl = process.argv[2] ? pathToFileURL(resolve(process.argv[2])) : new URL('../src/account-runtime.js',import.meta.url)
const {createAccountRuntime} = await import(moduleUrl)
const root = await mkdtemp(join(tmpdir(), 'aharane-transport-local-'))
const samples = {}
async function measure(name, operation) {
  const start = performance.now()
  await operation()
  if (!samples[name]) samples[name] = []
  samples[name].push(performance.now() - start)
}
async function until(test) {
  const timeout = performance.now() + 5000
  while (!test()) {
    if (performance.now() >= timeout) throw new Error('Synthetic fixture timed out')
    await delay(1)
  }
}
const runtime = createAccountRuntime({
  authDirs:{private:join(root,'private'),public:join(root,'public')},
  async loadAuthState(dir) {
    const path=join(dir,'fixture.json')
    let creds
    try {creds=JSON.parse(await readFile(path,'utf8'))}
    catch(error){if(error.code!=='ENOENT')throw error;creds={registered:true}}
    return {state:{creds},saveCreds:()=>writeFile(path,JSON.stringify(creds),{mode:0o600})}
  },
  makeSocket({pairingCandidate}) {
    const socket={ev:new EventEmitter(),end(){},requestPairingCode:async()=> 'TESTONLY'}
    setImmediate(()=>socket.ev.emit('connection.update',pairingCandidate?{qr:'TESTONLY'}:{connection:'open'}))
    return socket
  },
  reconnectBaseMs:5,reconnectMaxMs:5,reconnectJitterRatio:0,
  logger:{info(){},warn(){},error(){}},
})
try {
  await measure('coldBothAccounts',async()=>{
    await Promise.all(['private','public'].map(id=>runtime.start(id)))
    await until(()=>runtime.snapshot().accounts.private.connected && runtime.snapshot().accounts.public.connected)
  })
  for(let i=0;i<12;i++) {
    await measure('warmPrivateRestart',async()=>{
      await runtime.restart('private')
      await until(()=>runtime.snapshot().accounts.private.connected)
    })
    await measure('privateNetworkInterruption',async()=>{
      runtime.get('private').socket.ev.emit('connection.update',{connection:'close',lastDisconnect:{error:{output:{statusCode:408}}}})
      await until(()=>runtime.snapshot().accounts.private.connected)
    })
  }
  for(let i=0;i<4;i++) {
    await measure('pairingRequestThroughSyntheticCode',async()=>{
      assert.equal(await runtime.requestPairingCode('public','00000000'),'TESTONLY')
    })
    await runtime.cancelPairing('public')
  }
  assert.equal(runtime.snapshot().accounts.public.connected,true)
  runtime.get('public').socket.ev.emit('connection.update',{connection:'close',lastDisconnect:{error:{output:{statusCode:401}}}})
  assert.equal(runtime.snapshot().accounts.public.state,'needs-pairing')
  console.log(JSON.stringify(Object.fromEntries(Object.entries(samples).map(([name,values])=>{
    values.sort((a,b)=>a-b)
    const percentile=p=>+values[Math.ceil(p*values.length)-1].toFixed(3)
    return [name,{n:values.length,p50Ms:percentile(.5),maxMs:percentile(1)}]
  })),null,2))
} finally {
  await runtime.shutdown()
  await rm(root,{recursive:true,force:true})
}
