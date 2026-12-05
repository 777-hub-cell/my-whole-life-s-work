// Real-process API test: boots the actual backend (fixture WhatsApp transport, temp data dir) and exercises the
// administrator-only Node Studio routes end to end, so route wiring errors (undefined identifiers etc.) are caught.
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { packIntegrity, validatePackDefinition } from '../src/node-pack-store.js'

const root = new URL('../', import.meta.url)
const port = 18700 + Math.floor(Math.random() * 200)
const token = randomBytes(24).toString('hex')
let dataDir, child
const base = () => 'http://127.0.0.1:' + port
const call = async (path, { method = 'GET', body, auth = true } = {}) => {
  const response = await fetch(base() + path, { method, headers: { ...(auth ? { Authorization: 'Bearer ' + token } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
  const text = await response.text()
  let json = null; try { json = JSON.parse(text) } catch { /* html error page */ }
  return { status: response.status, json, text }
}

before(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'aharane-api-'))
  await mkdir(join(dataDir, 'whatsapp-auth-private'), { recursive: true })
  child = spawn(process.execPath, ['--import', './dev/fixture-loader.mjs', 'src/index.js'], {
    cwd: root, stdio: ['ignore', 'ignore', 'pipe'],
    env: { ...process.env, AHARANE_HOST: '127.0.0.1', AHARANE_PORT: String(port), AHARANE_DATA_DIR: dataDir, AHARANE_ADMIN_TOKEN: token, LOG_LEVEL: 'error' },
  })
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(base() + '/healthz')).ok) return } catch { /* starting */ }
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  throw new Error('The backend did not start.')
})
after(async () => { child?.kill(); await new Promise(resolve => setTimeout(resolve, 200)); if (dataDir) await rm(dataDir, { recursive: true, force: true }) })

const manifest = (id, extra = {}) => ({ id, name: id, version: 1, entryPoint: 'execute', kind: 'code', category: 'My nodes', inputs: [{ id: 'message', type: 'message' }], outputs: [{ id: 'result', type: 'string' }], permissions: ['message.read'], allowedHosts: [], timeoutMs: 4000, maxResults: 10, ...extra })

test('every Node Studio route requires administrator authentication', async () => {
  for (const [method, path] of [['GET', '/api/whatsapp-nodes'], ['GET', '/api/whatsapp-nodes/provider'], ['POST', '/api/node-packs/install'], ['GET', '/api/node-packs/updates'], ['POST', '/api/engines/x/sample-run'], ['GET', '/api/saved-content/public'], ['POST', '/api/node-packs/settings']]) {
    assert.equal((await call(path, { method, auth: false, body: method === 'POST' ? {} : undefined })).status, 401, method + ' ' + path)
  }
})

test('catalog and provider routes respond with versions, capabilities and the new nodes', async () => {
  const catalog = await call('/api/whatsapp-nodes')
  assert.equal(catalog.status, 200, catalog.text.slice(0, 300))
  assert.equal(catalog.json.provider.providerVersion, 1)
  assert.ok(catalog.json.capabilities.length > 10)
  assert.ok(catalog.json.library.flatMap(g => g.nodes).some(n => n.type === 'trigger.reply'))
  const provider = await call('/api/whatsapp-nodes/provider')
  assert.equal(provider.status, 200, provider.text.slice(0, 300))
  assert.equal(typeof provider.json.connected, 'boolean')
  assert.ok(Array.isArray(provider.json.capabilities))
})

test('publish, sample-run, version, roll back, disable and delete a node through the API', async () => {
  const code = v => `export async function execute(input, context) { const q = await context.message.quoted(input.message); return { result: 'v${v}:' + (q.found ? q.message.text : 'none') } }`
  const created = await call('/api/engines', { method: 'POST', body: { manifest: manifest('api_node'), code: code(1) } })
  assert.equal(created.status, 201, created.text.slice(0, 300))
  const run = await call('/api/engines/api_node/sample-run', { method: 'POST', body: { account: 'public', sample: { kind: 'reply', text: 'hi', quotedText: 'earlier' } } })
  assert.equal(run.status, 200, run.text.slice(0, 300))
  assert.equal(run.json.outputs.result, 'v1:earlier')
  assert.equal(run.json.simulated, true)
  const updated = await call('/api/engines/api_node', { method: 'PUT', body: { manifest: manifest('api_node', { version: 2 }), code: code(2), expectedVersion: 1, expectedRevision: created.json.engine.revision } })
  assert.equal(updated.status, 200, updated.text.slice(0, 300))
  const revisions = (await call('/api/engines/api_node/revisions')).json.revisions
  assert.equal(revisions.length, 2)
  const back = await call('/api/engines/api_node/rollback', { method: 'POST', body: { revision: revisions[0].revision } })
  assert.equal(back.status, 200, back.text.slice(0, 300))
  assert.equal((await call('/api/engines/api_node')).json.engine.code.includes('v1:'), true)
  assert.equal((await call('/api/engines/api_node/enabled', { method: 'POST', body: { enabled: false } })).json.enabled, false)
  const listed = (await call('/api/whatsapp-nodes')).json.engines.find(e => e.id === 'api_node')
  assert.equal(listed.enabled, false)
  const impact = await call('/api/engines/api_node/impact')
  assert.equal(impact.status, 200)
  assert.equal((await call('/api/engines/api_node', { method: 'DELETE', body: { confirm: true } })).status, 200)
})

test('a recipe node compiles server-side and runs in the sandbox', async () => {
  const recipeManifest = manifest('api_recipe', { kind: 'recipe', entryPoint: 'run', recipe: { steps: [{ id: 'q', capability: 'message.getQuoted', args: {} }], outputs: { result: 'found={{q.found}}' } } })
  const compiled = await call('/api/whatsapp-nodes/recipe/compile', { method: 'POST', body: { manifest: recipeManifest } })
  assert.equal(compiled.status, 200, compiled.text.slice(0, 300))
  assert.ok(compiled.json.code.includes('export async function run'))
  assert.equal((await call('/api/engines', { method: 'POST', body: { manifest: recipeManifest, code: '' } })).status, 201)
  const run = await call('/api/engines/api_recipe/sample-run', { method: 'POST', body: { sample: { kind: 'reply' } } })
  assert.equal(run.json.outputs.result, 'found=true')
  const denied = await call('/api/whatsapp-nodes/recipe/compile', { method: 'POST', body: { manifest: { ...recipeManifest, permissions: [], recipe: { steps: [{ id: 'q', capability: 'message.getQuoted' }], outputs: { result: 'x' } } } } })
  assert.equal(denied.status, 400)
})

test('packs: validate, install, export, pin, disable, settings, rollback and removal; bad packs are rejected', async () => {
  const pack = validatePackDefinition({ id: 'apipack', name: 'API pack', version: 1, engines: [{ manifest: manifest('apipack-hello', { inputs: [], permissions: [], entryPoint: 'run' }), code: 'export function run(){ return { result: "hi" } }' }] }).pack
  assert.equal((await call('/api/node-packs/validate', { method: 'POST', body: { pack } })).json.engines[0].id, 'apipack-hello')
  assert.equal((await call('/api/node-packs/validate', { method: 'POST', body: { pack: { ...pack, name: 'tampered' } } })).status, 400)
  assert.equal((await call('/api/node-packs/install', { method: 'POST', body: { pack } })).status, 201)
  const v2 = validatePackDefinition({ ...pack, version: 2, integrity: undefined, engines: [{ manifest: manifest('apipack-hello', { inputs: [], permissions: [], entryPoint: 'run', version: 2 }), code: 'export function run(){ return { result: "hi2" } }' }] }).pack
  assert.equal((await call('/api/node-packs/install', { method: 'POST', body: { pack: v2 } })).status, 201)
  assert.deepEqual((await call('/api/node-packs/apipack/versions')).json.versions.map(v => v.version), [2, 1])
  const exported = await call('/api/node-packs/apipack/export')
  assert.equal(exported.json.id, 'apipack')
  assert.equal((await call('/api/node-packs/apipack/pin', { method: 'POST', body: { version: 2 } })).json.pinnedVersion, 2)
  assert.equal((await call('/api/node-packs/apipack/pin', { method: 'POST', body: { version: null } })).json.pinnedVersion, null)
  assert.equal((await call('/api/node-packs/apipack/enabled', { method: 'POST', body: { enabled: false } })).status, 200)
  assert.equal((await call('/api/node-packs/apipack/rollback', { method: 'POST', body: { version: 1 } })).status, 200)
  assert.equal((await call('/api/node-packs/settings', { method: 'POST', body: { autoUpdate: 'compatible', indexUrl: 'http://insecure.example/i.json' } })).status, 400)
  assert.equal((await call('/api/node-packs/settings', { method: 'POST', body: { autoUpdate: 'off', indexUrl: 'https://updates.example/index.json' } })).status, 200)
  assert.equal((await call('/api/node-packs/updates')).status, 400, 'an unreachable index is reported, not a crash')
  const bad = await call('/api/node-packs/install', { method: 'POST', body: { pack: { id: 'evil', name: 'E', version: 1, engines: [{ manifest: manifest('other-x'), code: 'export function execute(){}' }] } } })
  assert.equal(bad.status, 409)
  assert.equal((await call('/api/node-packs/apipack', { method: 'DELETE', body: {} })).status, 409, 'removal needs confirmation')
  assert.equal((await call('/api/node-packs/apipack', { method: 'DELETE', body: { confirm: true } })).status, 200)
  assert.equal((await call('/api/node-packs')).status, 200)
})

test('custom nodes cannot be created with invalid sources or manifests', async () => {
  assert.equal((await call('/api/engines', { method: 'POST', body: { manifest: manifest('bad_one', { permissions: ['not.a.permission'] }), code: 'export async function execute(){return {result:"x"}}' } })).status, 400)
  assert.equal((await call('/api/engines', { method: 'POST', body: { manifest: manifest('bad_two'), code: 'console.log(1)' } })).status, 400)
})
