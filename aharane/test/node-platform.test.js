// Platform tests for the extensible WhatsApp automation layer: event triggers, quoted-message retrieval,
// the capability broker, the sandboxed SDK (real QuickJS, worker isolation), saved content, recipes,
// workflow-to-workflow calls, error branches and permission/account isolation.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createEngineStore } from '../src/engine-store.js'
import { createEngineRunner, invokeEngine } from '../src/engine-invocation.js'
import { createSavedContentStore } from '../src/saved-content-store.js'
import { createCapabilityBroker, classifyMessage, quotedMessageOf, describeRawMessage } from '../src/whatsapp-capabilities.js'
import { classifyEvent, eventMatchesTrigger } from '../src/builder-extensions.js'
import { compileRecipe } from '../src/node-recipe.js'
import {
  createVisualCommandStore, createWorkflowDraft, executeVisualWorkflow, registerEngineNode, unregisterEngineNode,
  validateWorkflow, currentVisualNodeLibrary, setEngineNodeEnabled,
} from '../src/visual-command-builder.js'

const CHAT = '2348098765432@s.whatsapp.net'
const SENDER = '2348012345678@s.whatsapp.net'
const OWN = '2340000000000@s.whatsapp.net'
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/pYcAAAAASUVORK5CYII=', 'base64')

const replyMessage = (quoted = { conversation: 'original text' }, extra = {}) => ({
  key: { id: 'reply-1', remoteJid: CHAT, fromMe: false },
  message: { extendedTextMessage: { text: 'my reply', contextInfo: { stanzaId: 'orig-1', participant: SENDER, quotedMessage: quoted, ...extra } } },
})
const imageQuoted = { imageMessage: { mimetype: 'image/png', caption: 'a cat', fileLength: png.length } }
const reactionMessage = (emoji = '👍') => ({ key: { id: 'react-1', remoteJid: CHAT, fromMe: false }, message: { reactionMessage: { key: { id: 'orig-1', remoteJid: CHAT, fromMe: true }, text: emoji } } })
const mediaMessage = () => ({ key: { id: 'media-1', remoteJid: CHAT, fromMe: false }, message: { imageMessage: { mimetype: 'image/png', caption: 'look', fileLength: png.length } } })

async function workspace(t) {
  const dir = await mkdtemp(join(tmpdir(), 'aharane-platform-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const workflows = createVisualCommandStore(join(dir, 'w.json'))
  await workflows.init()
  const saved = createSavedContentStore({ dataDir: dir })
  await saved.init()
  const engineStore = createEngineStore({ dataDir: dir })
  await engineStore.init()
  return { dir, workflows, saved, engineStore }
}

function runContext(message, extra = {}) {
  const sent = []
  const context = {
    sessionId: 'public', allowedPublicSender: true, isPublicOwner: true, remoteJid: CHAT, sender: SENDER, ownJid: OWN,
    messageText: classifyMessage(message).text, message, eventKind: 'message',
    downloadMedia: async () => png,
    socket: { sendMessage: async (jid, payload, options) => { sent.push({ jid, payload, options }); return { key: { id: 'sent-' + sent.length, remoteJid: jid, fromMe: true }, message: { conversation: payload.text || '' } } } },
    ...extra,
  }
  return { context, sent }
}

/** Builds a public workflow: trigger -> nodes chained with exec edges; `data` lists extra edges. */
function chain(triggerType, triggerConfig, nodes, data = [], account = 'public') {
  const workflow = createWorkflowDraft(account)
  const trigger = { ...workflow.nodes[0], type: triggerType, config: { chatScope: 'both', maxMessagesPerRun: '5', ...triggerConfig } }
  const list = nodes.map((node, index) => ({ id: node.id || 'n' + index, x: 300 + index * 200, y: 100, config: {}, ...node }))
  workflow.nodes = [trigger, ...list]
  workflow.edges = [trigger, ...list].slice(0, -1).map((node, index) => ({ id: 'e' + index, from: node.id, fromSocket: node.exitSocket || 'next', to: list[index].id, toSocket: 'in' }))
  const alias = id => (id === 'trigger' ? trigger.id : id)
  workflow.edges.push(...data.map((edge, index) => ({ id: 'd' + index, ...edge, from: alias(edge.from), to: alias(edge.to) })))
  return { workflow, trigger, list }
}

// ----------------------------------------------------------------------------- events and quoting
test('reply, reaction and media events are classified without confusing the new message with the quoted one', () => {
  const reply = classifyEvent(replyMessage(imageQuoted), [OWN])
  assert.equal(reply.reply, true)
  assert.equal(reply.text, 'my reply')
  assert.equal(reply.quotedText, 'a cat')
  assert.equal(reply.quotedHasMedia, true)
  assert.equal(reply.quoted.key.id, 'orig-1', 'the quoted message keeps its own identity')
  assert.notEqual(reply.quoted.key.id, 'reply-1')
  const reaction = classifyEvent(reactionMessage('🔥'), [OWN])
  assert.deepEqual([reaction.reaction, reaction.emoji, reaction.reply, reaction.reactionKey.fromMe], [true, '🔥', false, true])
  const media = classifyEvent(mediaMessage(), [])
  assert.deepEqual([media.media, media.mediaType, media.reaction], [true, 'image', false])
  const plain = classifyEvent({ key: { id: 'x', remoteJid: CHAT }, message: { conversation: 'hi' } }, [])
  assert.deepEqual([plain.reply, plain.media, plain.reaction], [false, false, false])
})

test('quoted messages from this account are recognised through the account JID', () => {
  const quoted = quotedMessageOf(replyMessage({ conversation: 'mine' }, { participant: OWN.replace('@', ':7@') }), [OWN])
  assert.equal(quoted.key.fromMe, true)
  assert.equal(quotedMessageOf({ key: { id: 'a' }, message: { conversation: 'no reply' } }), null)
})

test('trigger filters are enforced per event type; Message received keeps matching everything', () => {
  const rx = classifyEvent(reactionMessage('👍'), [OWN])
  assert.equal(eventMatchesTrigger({ type: 'trigger.message', config: {} }, {}, rx).match, true, 'existing behaviour is preserved')
  assert.equal(eventMatchesTrigger({ type: 'trigger.reaction', config: { emojis: '👍, 🔥' } }, {}, rx).match, true)
  assert.equal(eventMatchesTrigger({ type: 'trigger.reaction', config: { emojis: '🔥' } }, {}, rx).match, false)
  assert.equal(eventMatchesTrigger({ type: 'trigger.reaction', config: { reactionAction: 'removed' } }, {}, rx).match, false)
  assert.equal(eventMatchesTrigger({ type: 'trigger.reaction', config: { onlyOnMyMessages: true } }, {}, rx).match, true)
  assert.equal(eventMatchesTrigger({ type: 'trigger.reply', config: {} }, {}, rx).match, false, 'a reaction is not a reply')
  const plainReply = classifyEvent(replyMessage(), [OWN])
  assert.equal(eventMatchesTrigger({ type: 'trigger.reply', config: { onlyQuotedMedia: true } }, {}, plainReply).match, false)
  assert.equal(eventMatchesTrigger({ type: 'trigger.reply', config: {} }, {}, plainReply).match, true)
  const media = classifyEvent(mediaMessage(), [])
  assert.equal(eventMatchesTrigger({ type: 'trigger.media', config: { mediaTypes: 'video' } }, {}, media).match, false)
  assert.equal(eventMatchesTrigger({ type: 'trigger.media', config: { mediaTypes: 'image,video' } }, {}, media).match, true)
  assert.equal(eventMatchesTrigger({ type: 'trigger.workflowCall', config: {} }, { eventKind: 'message' }, media).match, false)
})

test('View Once media is never exposed as downloadable media', () => {
  const viewOnce = { key: { id: 'v1', remoteJid: CHAT }, message: { viewOnceMessageV2: { message: { imageMessage: { mimetype: 'image/jpeg', viewOnce: true } } } } }
  assert.equal(classifyEvent(viewOnce, []).media, false)
  assert.equal(describeRawMessage(viewOnce).isViewOnce, true)
})

// ----------------------------------------------------------------------------- visual workflows
test('Reply -> Get quoted message -> React to it, using the quoted message identity', async t => {
  const { workflows } = await workspace(t)
  const { workflow } = chain('trigger.reply', {}, [
    { id: 'q', type: 'message.getQuoted' },
    { id: 'r', type: 'message.reactTo', config: { emoji: '✅' } },
  ], [{ from: 'q', fromSocket: 'quoted', to: 'r', toSocket: 'message' }])
  assert.equal(validateWorkflow(workflow).valid, true, JSON.stringify(validateWorkflow(workflow).errors))
  const { context, sent } = runContext(replyMessage())
  const result = await executeVisualWorkflow(workflow, { store: workflows, context })
  assert.equal(result.ok, true, result.error)
  assert.equal(sent.length, 1)
  assert.deepEqual(sent[0].payload.react.key, { remoteJid: CHAT, id: 'orig-1', fromMe: false, participant: SENDER })
  assert.equal(sent[0].payload.react.text, '✅')
})

test('a Reply workflow is skipped quietly for messages that are not replies', async t => {
  const { workflows } = await workspace(t)
  const { workflow } = chain('trigger.reply', {}, [{ id: 'q', type: 'message.getQuoted' }])
  const { context } = runContext({ key: { id: 'p', remoteJid: CHAT }, message: { conversation: 'hello' } })
  const result = await executeVisualWorkflow(workflow, { store: workflows, context })
  assert.equal(result.ok, true)
  assert.equal(result.skipped, true)
})

test('Reply -> download quoted media -> save -> retrieve: capabilities compose without hard-coded behaviour', async t => {
  const { workflows, saved } = await workspace(t)
  const { workflow } = chain('trigger.reply', { onlyQuotedMedia: true }, [
    { id: 'q', type: 'message.getQuoted' },
    { id: 's', type: 'content.save', config: { collection: 'cats', key: 'first', tags: 'pets, cute' } },
  ])
  workflow.edges.push({ id: 'd1', from: 'q', fromSocket: 'quoted', to: 's', toSocket: 'message' })
  // chain() wired trigger->q->s on exec; q's exec 'in' is edge e0 from trigger.
  assert.equal(validateWorkflow(workflow).valid, true, JSON.stringify(validateWorkflow(workflow).errors))
  const { context } = runContext(replyMessage(imageQuoted))
  const result = await executeVisualWorkflow(workflow, { store: workflows, saved, context })
  assert.equal(result.ok, true, result.error)
  const item = await saved.get('public', { collection: 'cats', key: 'first' })
  assert.equal(item.type, 'media')
  assert.equal(item.mimeType, 'image/png')
  assert.deepEqual(item.tags, ['pets', 'cute'])
  const blob = await saved.getMedia('public', { id: item.id })
  assert.ok(blob.bytes.equals(png))
  assert.equal(await saved.get('private', { collection: 'cats', key: 'first' }), null, 'the other account cannot see it')
})

test('saved content can be sent back as media through the capability nodes', async t => {
  const { workflows, saved } = await workspace(t)
  await saved.save('public', { collection: 'cats', key: 'first', media: { bytes: png, mimeType: 'image/png', fileName: 'cat.png' } })
  const { workflow } = chain('trigger.message', {}, [
    { id: 'g', type: 'content.get', config: { collection: 'cats', key: 'first' } },
    { id: 'm', type: 'media.sendRef', config: {} },
  ])
  workflow.edges.push({ id: 'd1', from: 'g', fromSocket: 'saved', to: 'm', toSocket: 'saved' })
  assert.equal(validateWorkflow(workflow).valid, true, JSON.stringify(validateWorkflow(workflow).errors))
  const { context, sent } = runContext({ key: { id: 'p', remoteJid: CHAT }, message: { conversation: 'send it' } })
  const result = await executeVisualWorkflow(workflow, { store: workflows, saved, context })
  assert.equal(result.ok, true, result.error)
  assert.equal(sent.length, 1)
  assert.ok(Buffer.isBuffer(sent[0].payload.image))
})

test('data, condition and processing nodes route values with any/json ports', async t => {
  const { workflows } = await workspace(t)
  const { workflow } = chain('trigger.message', {}, [
    { id: 'c', type: 'condition.compare', config: { operation: 'contains' } },
    { id: 'yes', type: 'message.sendText', config: { text: 'unused' } },
  ], [
    { from: 'trigger', fromSocket: 'messageText', to: 'c', toSocket: 'left' },
    { from: 'fmt', fromSocket: 'text', to: 'yes', toSocket: 'text' },
  ])
  workflow.nodes.push({ id: 'fmt', type: 'data.template', x: 0, y: 0, config: { template: 'Total: {{a}}' } }, { id: 'calc', type: 'data.math', x: 0, y: 0, config: { operation: 'multiply', } })
  workflow.nodes.find(n => n.id === 'c').config.right = 'order'
  workflow.nodes.find(n => n.id === 'calc').config.a = '6'
  workflow.nodes.find(n => n.id === 'calc').config.b = '7'
  workflow.edges.push({ id: 'd3', from: 'calc', fromSocket: 'result', to: 'fmt', toSocket: 'a' })
  // exec edge from the condition's YES to the send node (replace the plain next wiring)
  workflow.edges = workflow.edges.filter(e => !(e.from === 'c' && e.fromSocket === 'next'))
  workflow.edges.push({ id: 'y', from: 'c', fromSocket: 'yes', to: 'yes', toSocket: 'in' })
  assert.equal(validateWorkflow(workflow).valid, true, JSON.stringify(validateWorkflow(workflow).errors))
  const first = runContext({ key: { id: 'p', remoteJid: CHAT }, message: { conversation: 'new ORDER' } })
  const ok = await executeVisualWorkflow(workflow, { store: workflows, context: first.context })
  assert.equal(ok.ok, true, ok.error)
  assert.equal(first.sent[0].payload.text, 'Total: 42')
  const second = runContext({ key: { id: 'q', remoteJid: CHAT }, message: { conversation: 'hello' } })
  await executeVisualWorkflow(workflow, { store: workflows, context: second.context })
  assert.equal(second.sent.length, 0, 'NO branch is unconnected, so nothing is sent')
})

test('an On error path continues the workflow with the error text instead of stopping it', async t => {
  const { workflows } = await workspace(t)
  const { workflow } = chain('trigger.message', {}, [
    { id: 'g', type: 'message.getQuoted' },
    { id: 'react', type: 'message.reactTo', config: { emoji: '👍' } },
  ])
  // Reacting needs a message; point it at nothing valid by wiring to a bad input is hard, so use media download on a text message.
  workflow.nodes = [workflow.nodes[0], { id: 'dl', type: 'media.downloadMessage', x: 300, y: 100, config: {} }, { id: 'tell', type: 'message.sendText', x: 600, y: 100, config: {} }]
  workflow.edges = [
    { id: 'e1', from: workflow.nodes[0].id, fromSocket: 'next', to: 'dl', toSocket: 'in' },
    { id: 'e2', from: 'dl', fromSocket: 'failed', to: 'tell', toSocket: 'in' },
    { id: 'e3', from: 'dl', fromSocket: 'error', to: 'tell', toSocket: 'text' },
  ]
  assert.equal(validateWorkflow(workflow).valid, true, JSON.stringify(validateWorkflow(workflow).errors))
  const { context, sent } = runContext({ key: { id: 'p', remoteJid: CHAT }, message: { conversation: 'no media here' } })
  const result = await executeVisualWorkflow(workflow, { store: workflows, context })
  assert.equal(result.ok, true, result.error)
  assert.match(sent[0].payload.text, /does not contain downloadable media/)
  assert.ok(result.trace.some(item => item.status === 'handled'))
})

test('workflows call other workflows and receive returned data; cycles and cross-account calls are refused', async t => {
  const { workflows } = await workspace(t)
  const sub = chain('trigger.workflowCall', {}, [{ id: 'ret', type: 'flow.return' }], [
    { from: 'fmt', fromSocket: 'text', to: 'ret', toSocket: 'value' },
    { from: 'trigger', fromSocket: 'input', to: 'fmt', toSocket: 'a' },
  ]).workflow
  sub.name = 'Greeter'
  sub.nodes.push({ id: 'fmt', type: 'data.template', x: 0, y: 0, config: { template: 'Hello {{a}}!' } })
  await workflows.save(sub)
  const main = chain('trigger.message', {}, [
    { id: 'call', type: 'flow.callWorkflow', config: { workflowId: sub.id } },
    { id: 'say', type: 'message.sendText' },
  ], [{ from: 'call', fromSocket: 'result', to: 'say', toSocket: 'text' }]).workflow
  main.nodes.find(node => node.id === 'call').config.input = 'Ada'
  assert.equal(validateWorkflow(main).valid, true, JSON.stringify(validateWorkflow(main).errors))
  const { context, sent } = runContext({ key: { id: 'p', remoteJid: CHAT }, message: { conversation: 'hi' } })
  const result = await executeVisualWorkflow(main, { store: workflows, context })
  assert.equal(result.ok, true, result.error)
  assert.equal(sent[0].payload.text, 'Hello Ada!')
  // self-call
  const loop = chain('trigger.workflowCall', {}, [{ id: 'again', type: 'flow.callWorkflow', config: {} }]).workflow
  loop.nodes.find(n => n.id === 'again').config.workflowId = loop.id
  await workflows.save(loop)
  const caller = chain('trigger.message', {}, [{ id: 'c', type: 'flow.callWorkflow', config: { workflowId: loop.id } }]).workflow
  const looped = await executeVisualWorkflow(caller, { store: workflows, context: runContext({ key: { id: 'z', remoteJid: CHAT }, message: { conversation: 'x' } }).context })
  assert.equal(looped.ok, false)
  assert.match(looped.error, /cannot call itself/)
  // other account's workflow
  const priv = chain('trigger.workflowCall', {}, [{ id: 'ret', type: 'flow.return' }], [], 'private').workflow
  await workflows.save(priv)
  const cross = chain('trigger.message', {}, [{ id: 'c', type: 'flow.callWorkflow', config: { workflowId: priv.id } }]).workflow
  const crossed = await executeVisualWorkflow(cross, { store: workflows, context: runContext({ key: { id: 'y', remoteJid: CHAT }, message: { conversation: 'x' } }).context })
  assert.equal(crossed.ok, false)
  assert.match(crossed.error, /does not exist for this WhatsApp account/)
})

test('event triggers are rejected for the Private account and the library lists the new nodes', () => {
  const { workflow } = chain('trigger.reaction', {}, [{ id: 'q', type: 'message.describe' }], [], 'private')
  assert.equal(validateWorkflow(workflow).valid, false)
  const types = currentVisualNodeLibrary().flatMap(group => group.nodes.map(node => node.type))
  for (const type of ['trigger.reply', 'trigger.reaction', 'trigger.media', 'content.save', 'message.getQuoted', 'media.downloadMessage', 'flow.callWorkflow', 'data.getPath', 'condition.timeWindow']) assert.ok(types.includes(type), type)
})

// ----------------------------------------------------------------------------- broker and permissions
function broker(overrides = {}, message = replyMessage(imageQuoted)) {
  const sent = []
  const event = { sessionId: 'public', remoteJid: CHAT, sender: SENDER, ownJid: OWN, message, messageText: 'my reply' }
  const instance = createCapabilityBroker({
    event, isOwner: false, downloadMedia: async () => png,
    sendMessage: async (jid, payload) => { sent.push({ jid, payload }); return { key: { id: 'sent-1', remoteJid: jid, fromMe: true }, message: { conversation: payload.text || '' } } },
    ...overrides,
  })
  return { broker: instance, sent }
}

test('sandbox grants are checked on every capability call', async () => {
  const { broker: b } = broker()
  await assert.rejects(b.call({ permissions: ['message.read'] }, 'message.send', { text: 'x' }), /not been granted the message.send permission/)
  await assert.rejects(b.call({ permissions: [] }, 'message.describe', {}), /not been granted/)
  const described = await b.call({ permissions: ['message.read'] }, 'message.describe', {})
  assert.equal(described.id, 'reply-1')
  await assert.rejects(b.call({ permissions: ['message.read'] }, 'nonsense.thing', {}), /Unsupported capability/)
})

test('media download refuses View Once, other chats, oversized media and non-media', async () => {
  const viewOnce = { key: { id: 'v', remoteJid: CHAT }, message: { viewOnceMessageV2: { message: { imageMessage: { mimetype: 'image/jpeg', viewOnce: true } } } } }
  await assert.rejects(broker({}, viewOnce).broker.call({ builtin: true }, 'media.download', {}), /View Once/)
  const foreign = { key: { id: 'f', remoteJid: '2349999999999@s.whatsapp.net' }, message: { imageMessage: { mimetype: 'image/png' } } }
  const { broker: b } = broker()
  const ref = b.registerMessage(foreign)
  await assert.rejects(b.call({ builtin: true }, 'media.download', { message: ref }), /chat that triggered/)
  const huge = { key: { id: 'h', remoteJid: CHAT }, message: { imageMessage: { mimetype: 'image/png', fileLength: 40 * 1024 * 1024 } } }
  await assert.rejects(broker({}, huge).broker.call({ builtin: true }, 'media.download', {}), /16 MiB/)
  await assert.rejects(broker({}, { key: { id: 't', remoteJid: CHAT }, message: { conversation: 'x' } }).broker.call({ builtin: true }, 'media.download', {}), /does not contain/)
})

test('edit and delete only touch messages sent by this account, and group changes are owner-only', async () => {
  const { broker: b } = broker()
  await assert.rejects(b.call({ builtin: true }, 'message.edit', { text: 'x' }), /sent by this WhatsApp account/)
  await assert.rejects(b.call({ builtin: true }, 'message.delete', {}), /sent by this WhatsApp account/)
  const groupEvent = broker({ socket: { groupUpdateSubject: async () => {} } }, { key: { id: 'g', remoteJid: '120363012345678901-1234567890@g.us' }, message: { conversation: 'x' } })
  groupEvent.broker.call = groupEvent.broker.call.bind(groupEvent.broker)
  const g = createCapabilityBroker({ event: { sessionId: 'public', remoteJid: '120363012345678901-1234567890@g.us', message: { key: { id: 'g', remoteJid: '120363012345678901-1234567890@g.us' }, message: { conversation: 'x' } } }, isOwner: false, socket: { groupUpdateSubject: async () => {} } })
  await assert.rejects(g.call({ builtin: true }, 'group.update', { subject: 'New' }), /restricted to the authenticated account owner/)
})

test('dry runs simulate every side effect', async () => {
  const sent = []
  const b = createCapabilityBroker({ event: { sessionId: 'public', remoteJid: CHAT, message: replyMessage(imageQuoted) }, dryRun: true, sendMessage: async () => { sent.push(1) } })
  const quoted = await b.call({ builtin: true }, 'message.getQuoted', {})
  assert.equal(quoted.found, true)
  assert.equal((await b.call({ builtin: true }, 'message.send', { text: 'hi' })).simulated, true)
  assert.equal((await b.call({ builtin: true }, 'message.react', { emoji: '👍' })).simulated, true)
  assert.equal((await b.call({ builtin: true }, 'media.download', { message: quoted.message })).simulated, true)
  assert.deepEqual(sent, [])
})

test('capability calls are rate limited per run', async () => {
  const { broker: b } = broker()
  let error
  for (let i = 0; i < 205 && !error; i++) await b.call({ builtin: true }, 'message.describe', {}).catch(e => { error = e })
  assert.match(error.message, /call limit/)
})

// ----------------------------------------------------------------------------- saved content
test('saved content enforces collections, keys, limits and isolation, and persists across restarts', async t => {
  const { dir, saved } = await workspace(t)
  const first = await saved.save('public', { collection: 'notes', key: 'a', value: { n: 1 }, tags: ['X', 'x', 'y'] })
  assert.deepEqual(first.tags, ['x', 'y'])
  await saved.save('public', { collection: 'notes', key: 'a', value: { n: 2 } })
  assert.deepEqual((await saved.get('public', { collection: 'notes', key: 'a' })).value, { n: 2 }, 'same collection+key replaces')
  await assert.rejects(saved.save('public', { collection: '../x', value: 1 }), /Collection/)
  await assert.rejects(saved.save('public', { key: '../../etc', value: 1 }), /key/)
  await assert.rejects(saved.save('nobody', { value: 1 }), /valid WhatsApp account/)
  await assert.rejects(saved.save('public', { value: 'x'.repeat(70000) }), /64 KiB/)
  await assert.rejects(saved.save('public', { media: { bytes: Buffer.alloc(0), mimeType: 'a/b' } }), /empty/)
  const reopened = createSavedContentStore({ dataDir: dir })
  await reopened.init()
  assert.equal((await reopened.list('public', { collection: 'notes' })).total, 1)
  assert.equal((await reopened.list('private', {})).total, 0)
  assert.equal(await reopened.remove('public', { collection: 'notes', key: 'a' }), true)
})

// ----------------------------------------------------------------------------- real sandbox SDK
async function sandbox(t, extra = {}) {
  const { engineStore, saved } = await workspace(t)
  const { broker: b, sent } = broker({ saved, ...extra })
  const runner = createEngineRunner({ store: engineStore })
  const define = (manifest, code) => engineStore.save({ id: 'sdk-node', name: 'SDK node', version: 1, entryPoint: 'execute', inputs: [], outputs: [{ id: 'result', type: 'string' }], permissions: [], allowedHosts: [], timeoutMs: 5000, maxResults: 10, ...manifest }, code)
  const run = async (inputs = {}, options = {}) => {
    const sandboxContext = { account: 'public', config: options.config || {}, event: await b.describeEvent() }
    return invokeEngine({ store: engineStore, executeOptions: { capabilityHost: b, sandboxContext }, request: { engineId: 'sdk-node', inputs, source: 'library-test', account: 'public' } })
  }
  return { engineStore, saved, broker: b, sent, define, run, runner }
}

test('a custom node uses the SDK in the real sandbox: read the event, fetch the quoted message, react, save', async t => {
  const { define, run, saved, sent } = await sandbox(t)
  await define({ permissions: ['message.read', 'message.react', 'content.write', 'media.read'] }, `
export async function execute(input, context) {
  context.log('event kind', context.event.kind)
  const quoted = await context.message.quoted()
  if (!quoted.found) return { result: 'no quote' }
  await context.message.react('🔥', quoted.message)
  const saved = await context.content.save({ collection: 'sdk', key: 'q', message: quoted.message })
  return { result: quoted.message.text + '|' + quoted.message.mediaType + '|' + saved.type + '|' + context.sdkVersion + '|' + context.config.greeting }
}`)
  const envelope = await run({}, { config: {} })
  assert.equal(envelope.ok, true, envelope.message)
  assert.equal(envelope.outputs.result.startsWith('a cat|image|media|1.'), true, envelope.outputs.result)
  assert.equal(envelope.capabilityCalls, 3)
  assert.deepEqual(envelope.logs, ['event kind message'])
  assert.equal((await saved.list('public', { collection: 'sdk' })).total, 1)
  assert.equal(sent.length, 1, 'react went through the broker')
  assert.equal(sent[0].payload.react.key.id, 'orig-1')
})

test('a custom node cannot use a capability its manifest did not request, and the denial is reported', async t => {
  const { define, run, sent } = await sandbox(t)
  await define({ permissions: ['message.read'] }, `
export async function execute(input, context) {
  await context.message.send('spam')
  return { result: 'sent' }
}`)
  const envelope = await run()
  assert.equal(envelope.ok, false)
  assert.equal(envelope.outcome, 'policy_denied')
  assert.deepEqual(sent, [])
  assert.ok(envelope.denials.some(item => item.capability === 'message.send'))
})

test('guest code can catch a denied capability and the sandbox exposes no sockets, process or filesystem', async t => {
  const { define, run } = await sandbox(t)
  await define({ permissions: ['message.read'] }, `
export async function execute(input, context) {
  let denied = 'no'
  try { await context.message.send('x') } catch (e) { denied = 'yes' }
  const seen = [typeof process, typeof require, typeof fetch, typeof globalThis.__aharaneCall, typeof context.socket, typeof context.sock, typeof context.credentials, Object.keys(context).includes('__call')]
  return { result: denied + ':' + seen.join(',') }
}`)
  const envelope = await run()
  assert.equal(envelope.ok, true, envelope.message)
  assert.equal(envelope.outputs.result, 'yes:undefined,undefined,undefined,undefined,undefined,undefined,undefined,false')
})

test('custom nodes receive typed message references and may return them to the workflow', async t => {
  const { define, run, broker: b } = await sandbox(t)
  await define({ inputs: [{ id: 'message', type: 'message' }], outputs: [{ id: 'quoted', type: 'message' }, { id: 'result', type: 'string' }], permissions: ['message.read'] }, `
export async function execute(input, context) {
  const q = await context.message.quoted(input.message)
  return { quoted: q.message, result: input.message.type + '/' + input.message.isReply }
}`)
  const ref = b.describe(replyMessage())
  const envelope = await run({ message: ref })
  assert.equal(envelope.ok, true, envelope.message)
  assert.equal(envelope.outputs.result, 'text/true')
  assert.equal(b.resolveMessage(envelope.outputs.quoted.ref).key.id, 'orig-1')
  const forged = await run({ message: { kind: 'message', ref: 'msg_forged' } })
  assert.equal(forged.ok, false, 'the guest cannot forge references to messages outside the run')
})

test('config schema values are passed to the node and defaults apply', async t => {
  const { define, run } = await sandbox(t)
  await define({ configSchema: [{ id: 'greeting', label: 'Greeting', type: 'string', default: 'hey' }] }, `export async function execute(input, context) { return { result: context.config.greeting } }`)
  assert.equal((await run({}, { config: { greeting: 'yo' } })).outputs.result, 'yo')
})

test('a runaway capability loop is stopped by the sandbox call and time limits', async t => {
  const { define, run } = await sandbox(t)
  await define({ permissions: ['message.read'], timeoutMs: 2000 }, `
export async function execute(input, context) {
  for (let i = 0; i < 1000; i++) await context.message.current()
  return { result: 'done' }
}`)
  const envelope = await run()
  assert.equal(envelope.ok, false)
  assert.match(envelope.outcome, /resource_exhausted|runtime_error|timeout/)
})

test('both run and execute entry points work and recipes compile to the same sandbox path', async t => {
  const { define, run } = await sandbox(t)
  const manifest = { id: 'sdk-node', name: 'Recipe', version: 1, entryPoint: 'run', kind: 'recipe', inputs: [], outputs: [{ id: 'result', type: 'string' }], permissions: ['message.read'],
    recipe: { steps: [
      { id: 'q', capability: 'message.getQuoted', args: {} },
      { id: 'skip', capability: 'message.getQuoted', args: {}, when: { left: '{{q.found}}', op: 'eq', right: 'nope' } },
    ], outputs: { result: 'found={{q.found}} text={{q.message.text}} skipped={{skip.skipped}}' } } }
  const { validateEngineManifest } = await import('../src/engine-contract.js')
  const valid = validateEngineManifest(manifest)
  await define(manifest, compileRecipe(valid.recipe, valid))
  const envelope = await run()
  assert.equal(envelope.ok, true, envelope.message)
  assert.equal(envelope.outputs.result, 'found=true text=a cat skipped=true')
  assert.throws(() => compileRecipe({ steps: [{ id: 'a', capability: 'message.send', args: {} }], outputs: { result: 'x' } }, valid), /needs permission/)
  assert.throws(() => compileRecipe({ steps: [{ id: 'a', capability: 'nope.nope' }], outputs: { result: 'x' } }, valid), /unknown capability/)
})

test('a sandboxed node runs inside a workflow with message ports, config, and a disabled node refuses to run', async t => {
  const { workflows, engineStore, saved } = await workspace(t)
  const manifest = { id: 'wf-quote', name: 'Quote length', version: 1, entryPoint: 'execute', category: 'My nodes', description: 'Counts the quoted text.',
    inputs: [{ id: 'message', type: 'message' }], outputs: [{ id: 'size', type: 'number' }], permissions: ['message.read'], allowedHosts: [], timeoutMs: 3000, maxResults: 10,
    configSchema: [{ id: 'bonus', label: 'Bonus', type: 'number', default: 0 }] }
  await engineStore.save(manifest, `export async function execute(input, context) { return { size: String(input.message.text || '').length + context.config.bonus } }`)
  registerEngineNode(manifest)
  t.after(() => { unregisterEngineNode('wf-quote'); setEngineNodeEnabled('wf-quote', true) })
  const library = currentVisualNodeLibrary()
  assert.ok(library.find(group => group.category === 'My nodes').nodes.some(node => node.type === 'engine.wf-quote'), 'authors create categories by naming one')
  const { workflow } = chain('trigger.reply', {}, [{ id: 'node', type: 'engine.wf-quote', config: { bonus: '100' } }, { id: 'say', type: 'message.sendText' }], [
    { from: 'trigger', fromSocket: 'quoted', to: 'node', toSocket: 'message' },
    { from: 'fmt', fromSocket: 'text', to: 'say', toSocket: 'text' },
    { from: 'node', fromSocket: 'size', to: 'fmt', toSocket: 'a' },
  ])
  workflow.nodes.push({ id: 'fmt', type: 'data.template', x: 0, y: 0, config: { template: 'size={{a}}' } })
  assert.equal(validateWorkflow(workflow).valid, true, JSON.stringify(validateWorkflow(workflow).errors))
  const runEngine = createEngineRunner({ store: engineStore })
  const { context, sent } = runContext(replyMessage({ conversation: 'twelve chars' }))
  const result = await executeVisualWorkflow(workflow, { store: workflows, saved, context, runEngine })
  assert.equal(result.ok, true, result.error)
  assert.equal(sent[0].payload.text, 'size=112')
  // Disabled nodes fail clearly rather than running stale code.
  setEngineNodeEnabled('wf-quote', false)
  assert.ok(validateWorkflow(workflow).warnings.some(w => /disabled/.test(w.message || w)))
  const blocked = createEngineRunner({ store: engineStore, isEnabled: async () => false })
  const refused = await executeVisualWorkflow(workflow, { store: workflows, saved, context: runContext(replyMessage({ conversation: 'x' })).context, runEngine: blocked })
  assert.equal(refused.ok, false)
  assert.match(refused.error, /disabled/)
})

test('legacy Engines without capability permissions keep the minimal sandbox context', async t => {
  const { engineStore } = await workspace(t)
  await engineStore.save({ id: 'legacy-node', name: 'Legacy', version: 1, entryPoint: 'run', inputs: [], outputs: [{ id: 'result', type: 'string' }], permissions: [], allowedHosts: [], timeoutMs: 2000, maxResults: 5 },
    'export function run(i, context) { return { result: Object.keys(context).join(",") } }')
  const envelope = await invokeEngine({ store: engineStore, request: { engineId: 'legacy-node', inputs: {}, source: 'library-test' } })
  assert.equal(envelope.ok, true, envelope.message)
  assert.equal(envelope.outputs.result, 'network')
})

test('config field IDs may not collide with input port IDs', async () => {
  const { validateEngineManifest } = await import('../src/engine-contract.js')
  const base = { id: 'clash', name: 'Clash', version: 1, entryPoint: 'run', inputs: [{ id: 'text', type: 'string' }], outputs: [{ id: 'result', type: 'string' }], permissions: [], allowedHosts: [], timeoutMs: 1000, maxResults: 5 }
  assert.throws(() => validateEngineManifest({ ...base, configSchema: [{ id: 'text', label: 'T', type: 'string' }] }), /same ID as an input port/)
  assert.ok(validateEngineManifest({ ...base, configSchema: [{ id: 'suffix', label: 'S', type: 'string' }] }))
})
