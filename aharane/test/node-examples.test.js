// The shipped examples must actually work: packs install, the signed example index updates v1 -> v2,
// and every example workflow imports, validates and (for the custom-node one) runs end to end.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createEngineStore } from '../src/engine-store.js'
import { createEngineRunner } from '../src/engine-invocation.js'
import { createServerNodePackStore } from '../src/node-pack-store.js'
import { createNodeUpdateService } from '../src/node-updates.js'
import { createCapabilityBroker, classifyMessage } from '../src/whatsapp-capabilities.js'
import { createVisualCommandStore, importWorkflow, validateWorkflow, executeVisualWorkflow, registerEngineNode, unregisterEngineNode } from '../src/visual-command-builder.js'

const read = async path => JSON.parse(await readFile(new URL('../examples/' + path, import.meta.url), 'utf8'))
const ENV = { providerVersion: 1, baileysVersion: '0.5.6', aharaneVersion: '1.0.0' }

test('example pack installs, example signed index updates it, and the update is applied', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'aharane-ex-')); t.after(() => rm(dir, { recursive: true, force: true }))
  const engineStore = createEngineStore({ dataDir: dir }); await engineStore.init()
  const store = createServerNodePackStore({ dataDir: dir, engineStore, registerEngineNode, unregisterEngineNode, environment: ENV })
  await store.init()
  t.after(() => ['quote-length', 'describe-message', 'quoted-text', 'keep-quoted'].forEach(id => unregisterEngineNode('starter-' + id)))
  assert.equal((await store.install(await read('node-packs/starter-pack.json'))).status, 'loaded')
  const publicKey = await readFile(new URL('../examples/update-index/DEMO-PUBLIC-KEY.pem', import.meta.url), 'utf8')
  const files = { 'https://updates.example/index.json': 'update-index/index.json', 'https://updates.example/starter-pack-v2.json': 'update-index/starter-pack-v2.json' }
  const service = createNodeUpdateService({ packStore: store, engineStore, environment: ENV, publicKey, fetchText: async url => { if (!files[url]) throw new Error('404'); return JSON.stringify(await read(files[url])) } })
  const checked = await service.check('https://updates.example/index.json')
  assert.equal(checked.signatureVerified, true)
  assert.equal(checked.updates[0].availableVersion, 2)
  await service.apply('starter', { indexUrl: 'https://updates.example/index.json' })
  assert.equal((await store.listInstalled())[0].version, 2)
  assert.equal((await store.listVersions('starter')).length, 2)
})

test('every example workflow imports as a disabled draft and validates; the custom-node workflow runs', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'aharane-ex-')); t.after(() => rm(dir, { recursive: true, force: true }))
  const engineStore = createEngineStore({ dataDir: dir }); await engineStore.init()
  const store = createServerNodePackStore({ dataDir: dir, engineStore, registerEngineNode, unregisterEngineNode, environment: ENV })
  await store.init()
  t.after(() => ['quote-length', 'describe-message', 'quoted-text', 'keep-quoted'].forEach(id => unregisterEngineNode('starter-' + id)))
  await store.install(await read('node-packs/starter-pack.json'))
  const names = (await readdir(new URL('../examples/workflows/', import.meta.url))).filter(n => n.endsWith('.json'))
  assert.equal(names.length >= 5, true)
  let target
  for (const name of names) {
    const { workflow } = importWorkflow(await read('workflows/' + name), { account: 'public' })
    assert.equal(workflow.enabled, false, name + ' imports disabled')
    const report = validateWorkflow(workflow)
    assert.equal(report.valid, true, name + ': ' + JSON.stringify(report.errors))
    if (name.startsWith('quoted-length')) target = workflow
  }
  const workflows = createVisualCommandStore(join(dir, 'w.json')); await workflows.init()
  const sent = []
  const message = { key: { id: 'r1', remoteJid: '2348000000000@s.whatsapp.net', fromMe: false }, message: { extendedTextMessage: { text: 'reply', contextInfo: { stanzaId: 'o1', participant: '2348011111111@s.whatsapp.net', quotedMessage: { conversation: 'twelve chars' } } } } }
  const context = { sessionId: 'public', allowedPublicSender: true, isPublicOwner: true, remoteJid: message.key.remoteJid, sender: '2348011111111@s.whatsapp.net', messageText: classifyMessage(message).text, message, eventKind: 'message',
    socket: { sendMessage: async (jid, payload) => { sent.push(payload); return { key: { id: 's1', remoteJid: jid, fromMe: true }, message: { conversation: payload.text } } } } }
  const result = await executeVisualWorkflow(target, { store: workflows, context, runEngine: createEngineRunner({ store: engineStore }) })
  assert.equal(result.ok, true, result.error)
  assert.equal(sent[0].text, 'The message you replied to has 12 characters.')
})
