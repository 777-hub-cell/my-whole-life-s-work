// Local synthetic command/service measurements. No socket or account is connected.
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'
const root = process.argv[2] ? resolve(process.argv[2]) : fileURLToPath(new URL('..', import.meta.url))
const moduleAt = file => import(pathToFileURL(join(root, 'src', file)))
const { loadCommandRegistry, parseCommand, dispatchCommand } = await moduleAt('command-registry.js')
const { createEngineStore } = await moduleAt('engine-store.js')
const { invokeEngine } = await moduleAt('engine-invocation.js')
const result = { node: process.version, units: 'milliseconds', scenarios: {} }
async function measure(label, count, fn) {
  const values = []
  for (let i = 0; i < count; i++) {
    const start = performance.now()
    await fn(i)
    values.push(performance.now() - start)
  }
  values.sort((a,b) => a-b)
  const quantile = n => +values[Math.ceil(count*n)-1].toFixed(5)
  result.scenarios[label] = { n: count, p50: quantile(.5), ...(count >= 20 && {p95: quantile(.95)}),
    ...(count >= 100 && {p99: quantile(.99)}), max: quantile(1) }
}

const dir = await mkdtemp(join(tmpdir(), 'aharane-command-bench-'))
try {
  const directory = pathToFileURL(join(root, 'commands') + '/')
  let registry
  let total = 0
  const auth = { source: 'direct', sessionId: 'public', remoteJid: '15550000001@s.whatsapp.net', message: { key:{fromMe:false} } }
  async function run(proof, expected) {
    const ok = await dispatchCommand({ registry, rawText:'!ping', auth: proof, context: { reply: async () => { total++ } } })
    assert.equal(ok, expected)
  }
  await measure('coldRegistryAndPing', 1, async () => {
    registry = await loadCommandRegistry(directory,{scope:'public'})
    await run(auth,true)
  })
  await measure('parseAndLookup', 2000, () => { assert.ok(registry.commands.get(parseCommand('!ping').name)) })
  await measure('warmAuthorizedPing', 2000, () => run(auth,true))
  await measure('warmDeniedPing', 2000, () => run({...auth,sessionId:'private'},false))
  assert.equal(total, 2001)
  const commandDir = pathToFileURL(dir+'/')
  const file = join(dir, 'revision.js')
  await writeFile(join(dir,'package.json'), '{"type":"module"}')
  await measure('reloadEditedDefinition', 20, async i => {
    await writeFile(file, 'export default {name:"sample",revision:'+i+',run(){}}')
    const fresh = await loadCommandRegistry(commandDir, {scope:'public', cacheBust:i})
    assert.equal(fresh.commands.get('sample').revision, i)
  })
  const engines = createEngineStore({dataDir:dir})
  await engines.init()
  const definition = { id:'probe',name:'Probe',version:1,entryPoint:'run',inputs:[],outputs:[{id:'text',type:'string'}],
    permissions:[],allowedHosts:[],timeoutMs:1000,maxResults:10 }
  const saved = await engines.save(definition,'export function run(){return {text:"done"}}')
  const request = {engineId:'probe',revision:saved.revision,inputs:{},source:'library-test'}
  await measure('quickjsEngineInvocation', 8, async () => { assert.equal((await invokeEngine({store:engines,request})).outputs.text, 'done') })
  await measure('engineCancelledBeforeStart', 8, async () => {
    const result = await invokeEngine({store:engines,request,signal:AbortSignal.abort()})
    assert.equal(result.outcome, 'cancelled')
  })
  console.log(JSON.stringify(result,null,2))
} finally { await rm(dir,{recursive:true,force:true}) }
