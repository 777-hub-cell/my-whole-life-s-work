import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import { createHash, webcrypto } from 'node:crypto'
const workspace = await readFile(new URL('../control-centre/web-workspace.js', import.meta.url), 'utf8')
const cache = await readFile(new URL('../control-centre/library-cache.js', import.meta.url), 'utf8')
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise(setImmediate) }
function fixture({ respond, confirm = () => false } = {}) {
  const requests = [], values = new Map()
  const view = { innerHTML: '', className: '', onclick: null }
  const body = { classList: { add() {}, remove() {} } }
  const cataloguePayload = JSON.stringify({ schemaVersion: 1, minimumAppVersion: '0.1.0', assets: [] })
  const sha256 = createHash('sha256').update(cataloguePayload).digest('hex')
  const status = { ok: true, schemaVersion: 1, checkedAt: '2026-11-29T12:00:00Z', library: { currentVersion: sha256, status: 'current' }, runtime: { currentVersion: '0.1.0', latestVersion: null, available: false, canApply: false, status: 'unavailable', reason: 'No approved runtime release' }, android: { packageId: 'com.aharane.studio', status: 'unavailable' }, operation: null }
  const context = {
    T: {}, S: { tab: 'more', sub: null }, render() {}, nav() {}, pill() {},
    document: { body, visibilityState: 'visible', getElementById: id => id === 'view' ? view : null, addEventListener() {} },
    location: { origin: 'https://example.test' }, localStorage: { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) },
    crypto: webcrypto, TextEncoder, TextDecoder, console, confirm,
    setInterval() {}, clearInterval() {}, setTimeout() {}, clearTimeout() {}, scrollTo() {}, Promise,
    fetch: async (url, options) => {
      requests.push({ url, options })
      const data = respond ? await respond(url, options, status) : url.includes('/library?') ? { catalogue: { schemaVersion: 1, catalogueVersion: sha256, sha256, payload: cataloguePayload } } : status
      return { ok: true, status: 200, text: async () => JSON.stringify(data) }
    }
  }
  context.window = context
  vm.createContext(context)
  vm.runInContext(cache, context)
  vm.runInContext(workspace, context)
  const click = name => view.onclick({ target: { closest: selector => selector === '[' + name + ']' ? {} : null } })
  return { context, requests, view, status, values, click }
}
test('Updates preserves five navigation destinations and calls authenticated status/check APIs', async () => {
  const app = fixture()
  app.context.openWebUpdates()
  await settle()
  assert.deepEqual(Object.keys(app.context.T), ['home', 'files', 'chats', 'env', 'more'])
  assert.match(app.view.innerHTML, /Library updates/)
  assert.match(app.view.innerHTML, /Aharane server runtime/)
  assert.match(app.view.innerHTML, /Android app/)
  assert.match(app.view.innerHTML, /No approved runtime release/)
  assert.ok(app.requests.some(request => request.url === '/aharane/api/updates/status'))
  app.click('data-check-updates')
  await settle()
  const request = app.requests.find(request => request.url === '/aharane/api/updates/check')
  assert.equal(request.options.method, 'POST')
  assert.equal(request.options.credentials, 'same-origin')
  assert.deepEqual(JSON.parse(request.options.body), {})
})
test('cached update metadata renders before a delayed server request and errors remain visible', async () => {
  let reject
  const pending = new Promise((resolve, fail) => { reject = fail })
  const app = fixture({ respond: () => pending })
  app.values.set('aharane-updates-v1:https://example.test', JSON.stringify(app.status))
  app.context.openWebUpdates()
  assert.match(app.view.innerHTML, /No approved runtime release/)
  reject(new Error('Server offline'))
  await settle()
  assert.match(app.view.innerHTML, /Server offline/)
  assert.match(app.view.innerHTML, /Cached information remains available/)
})
test('runtime apply needs explicit confirmation and sends only the approved release ID and idempotency UUID', async () => {
  let approved = false
  const app = fixture({ confirm: () => approved, respond: async (url, options, status) => {
    status.runtime = { currentVersion: '0.1.0', latestVersion: '0.2.0', status: 'update-available', available: true, canApply: true, releaseId: 'approved-0.2.0' }
    if (url.endsWith('/updates/runtime')) return { ok: true, operation: { id: 'operation-1', releaseId: 'approved-0.2.0', status: 'queued' } }
    if (url.includes('/library?')) throw new Error('No Library connection in this fixture')
    return status
  } })
  app.context.openWebUpdates()
  await settle()
  assert.match(app.view.innerHTML, /Update now to 0.2.0/)
  app.click('data-update-runtime')
  await settle()
  assert.equal(app.requests.filter(request => request.url.endsWith('/updates/runtime')).length, 0)
  approved = true
  app.click('data-update-runtime')
  await settle()
  const request = app.requests.find(request => request.url.endsWith('/updates/runtime'))
  const body = JSON.parse(request.options.body)
  assert.deepEqual(Object.keys(body).sort(), ['confirmation', 'releaseId', 'requestId'])
  assert.equal(body.releaseId, 'approved-0.2.0')
  assert.equal(body.confirmation, 'apply-approved-runtime-update')
  assert.match(body.requestId, /^[a-f0-9-]{36}$/)
  assert.match(app.view.innerHTML, /operation-1/)
})
