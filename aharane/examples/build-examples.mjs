// Regenerates the example node pack, example workflows and example update index.
//   node examples/build-examples.mjs
// The update index is signed with a THROWAWAY key generated on each run; it only demonstrates the format.
import { writeFile } from 'node:fs/promises'
import { generateKeyPairSync, sign } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { compileRecipe } from '../src/node-recipe.js'
import { validateEngineManifest } from '../src/engine-contract.js'
import { validatePackDefinition } from '../src/node-pack-store.js'
import { createWorkflowDraft, exportWorkflow, validateWorkflow, registerEngineNode } from '../src/visual-command-builder.js'

const here = path => fileURLToPath(new URL(path, import.meta.url))
const write = (path, value) => writeFile(here(path), JSON.stringify(value, null, 2) + '\n')

const node = (packId, id, extra) => ({ id: packId + '-' + id, version: 1, entryPoint: 'execute', kind: 'code', category: 'Starter nodes', allowedHosts: [], timeoutMs: 5000, maxResults: 10, ...extra })
const recipeNode = manifest => { const valid = validateEngineManifest(manifest); return { manifest, code: compileRecipe(valid.recipe, valid) } }
function starterPack(version = 1) {
  return validatePackDefinition({
    format: 'aharane.node-pack', id: 'starter', name: 'Starter nodes', version,
    description: 'Small example nodes: a JavaScript SDK node, a configurable node and two no-code recipe nodes.',
    changelog: version === 1 ? 'First release.' : 'Quoted text length now ignores surrounding whitespace.',
    engines: [
      { manifest: node('starter', 'quote-length', { name: 'Quoted text length', description: 'Counts the characters in the message that was replied to.', version, inputs: [], outputs: [{ id: 'length', type: 'number' }, { id: 'text', type: 'string' }], permissions: ['message.read'],
          configSchema: [{ id: 'bonus', label: 'Add to the length', type: 'number', default: 0 }] }),
        code: `export async function execute(input, context) {\n  const quoted = await context.message.quoted();\n  if (!quoted.found) return { length: 0, text: '' };\n  const text = ${version === 1 ? 'quoted.message.text || \'\'' : '(quoted.message.text || \'\').trim()'};\n  return { length: text.length + Number(context.config.bonus || 0), text };\n}\n` },
      { manifest: node('starter', 'describe-message', { name: 'Describe message', description: 'Turns a message reference into its type, text and sender.', inputs: [{ id: 'message', type: 'message' }], outputs: [{ id: 'type', type: 'string' }, { id: 'summary', type: 'string' }], permissions: [] }),
        code: `export async function execute(input) {\n  const m = input.message;\n  return { type: m.type, summary: m.type + (m.text ? ': ' + m.text : '') };\n}\n` },
      recipeNode(node('starter', 'quoted-text', { name: 'Quoted text (no-code)', description: 'Recipe node: returns the replied-to text.', kind: 'recipe', entryPoint: 'run', inputs: [], outputs: [{ id: 'text', type: 'string' }, { id: 'found', type: 'boolean' }], permissions: ['message.read'],
          recipe: { steps: [{ id: 'q', capability: 'message.getQuoted', args: {} }], outputs: { text: '{{q.message.text}}', found: '{{q.found}}' } } })),
      recipeNode(node('starter', 'keep-quoted', { name: 'Keep replied-to message (no-code)', description: 'Recipe node: saves the replied-to message (and its media) into the “kept” collection.', kind: 'recipe', entryPoint: 'run', inputs: [], outputs: [{ id: 'saved', type: 'savedRef' }], permissions: ['message.read', 'content.write', 'media.read'],
          recipe: { steps: [{ id: 'q', capability: 'message.getQuoted', args: {} }, { id: 's', capability: 'content.save', args: { collection: 'kept', message: '{{q.message}}', tags: ['starter'] }, when: { left: '{{q.found}}', op: 'eq', right: 'true' } }], outputs: { saved: '{{s.result}}' } } })),
    ],
  }).pack
}

for (const engine of starterPack(1).engines) registerEngineNode(engine.manifest) // so workflows that use the pack validate
const trigger = (type, config = {}) => ({ id: 't', type, x: 40, y: 120, config: { chatScope: 'both', maxMessagesPerRun: '10', ...config } })
const step = (id, type, x, config = {}) => ({ id, type, x, y: 120, config })
const exec = (from, to, fromSocket = 'next') => ({ id: from + '-' + to + '-' + fromSocket, from, fromSocket, to, toSocket: 'in' })
const data = (from, fromSocket, to, toSocket) => ({ id: from + '-' + fromSocket + '-' + to + '-' + toSocket, from, fromSocket, to, toSocket })
function workflow(name, nodes, edges) {
  const draft = createWorkflowDraft('public')
  const wf = { ...draft, name, enabled: false, nodes, edges }
  const report = validateWorkflow(wf)
  if (!report.valid) throw new Error(name + ': ' + JSON.stringify(report.errors))
  return exportWorkflow(wf)
}
const workflows = {
  'react-to-replied-message': workflow('React ✅ to the message I reply to',
    [trigger('trigger.reply'), step('q', 'message.getQuoted', 320), step('r', 'message.reactTo', 600, { emoji: '✅' })],
    [exec('t', 'q'), exec('q', 'r'), data('q', 'quoted', 'r', 'message')]),
  'keep-replied-media': workflow('Keep media from a replied-to message',
    [trigger('trigger.reply', { onlyQuotedMedia: true }), step('q', 'message.getQuoted', 320), step('s', 'content.save', 600, { collection: 'kept', tags: 'reply' }), step('say', 'message.sendText', 880, { text: 'Saved.' })],
    [exec('t', 'q'), exec('q', 's'), exec('s', 'say'), data('q', 'quoted', 's', 'message')]),
  'send-kept-item': workflow('!kept sends the newest kept item',
    [{ id: 't', type: 'trigger.command', x: 40, y: 120, config: { command: 'kept', aliases: [], chatScope: 'both', maxMessagesPerRun: '10' } }, step('g', 'content.get', 320, { collection: 'kept', key: '' }), step('m', 'media.sendRef', 600, {})],
    [exec('t', 'g'), exec('g', 'm'), data('g', 'saved', 'm', 'saved')]),
  'thumbs-up-acknowledge': workflow('Acknowledge a 👍 reaction',
    [trigger('trigger.reaction', { emojis: '👍', reactionAction: 'added', onlyOnMyMessages: true }), step('say', 'message.sendText', 320, { text: 'Thanks for the thumbs up!' })],
    [exec('t', 'say')]),
  'quoted-length-with-custom-node': workflow('Tell me how long the replied-to text is (uses the Starter pack)',
    [trigger('trigger.reply'), step('n', 'engine.starter-quote-length', 320, { bonus: '0' }), step('f', 'data.template', 600, { template: 'The message you replied to has {{a}} characters.' }), step('say', 'message.sendText', 880, {})],
    [exec('t', 'n'), exec('n', 'say'), data('n', 'length', 'f', 'a'), data('f', 'text', 'say', 'text')]),
}

await write('node-packs/starter-pack.json', starterPack(1))
await write('node-packs/starter-pack-v2.json', starterPack(2))
for (const [name, value] of Object.entries(workflows)) await write('workflows/' + name + '.json', value)

// Example signed update index (format demonstration; the key is throwaway and NOT trusted by any server).
const canonical = value => Array.isArray(value) ? '[' + value.map(canonical).join(',') + ']' : value && typeof value === 'object' ? '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}' : JSON.stringify(value)
const v2 = starterPack(2)
const entries = [{ id: 'starter', version: 2, url: 'starter-pack-v2.json', integrity: v2.integrity, changelog: v2.changelog }]
const keys = generateKeyPairSync('ed25519')
await write('update-index/index.json', { format: 'aharane.node-index', packs: entries, signature: sign(null, Buffer.from(canonical(entries)), keys.privateKey).toString('base64') })
await writeFile(here('update-index/DEMO-PUBLIC-KEY.pem'), keys.publicKey.export({ type: 'spki', format: 'pem' }))
