import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { getLibraryCatalogue, libraryCatalogueResponse, validateCatalogueAssets, invokeLibraryConversion, getLibraryAvailability } from '../src/library-catalogue.js'
import { VISUAL_NODE_LIBRARY, convertTextToNumber, convertTextToBoolean, convertTextToList } from '../src/visual-command-builder.js'

const payload = account => JSON.parse(getLibraryCatalogue(account).payload)
const clone = () => structuredClone(payload().assets)
test('one immutable content-addressed publication contains distinct Engine and Node kinds', () => {
  const snapshot = getLibraryCatalogue(), document = payload()
  assert.equal(snapshot.schemaVersion, 1)
  assert.equal(snapshot.sha256, createHash('sha256').update(snapshot.payload, 'utf8').digest('hex'))
  assert.equal(snapshot.catalogueVersion, snapshot.sha256)
  assert.equal(getLibraryCatalogue(), snapshot)
  assert.equal(document.schemaVersion, 1)
  assert.equal(document.minimumAppVersion, '0.1.0')
  assert.equal(document.assets.filter(asset => asset.kind === 'engine').length, 2)
  const nodes = document.assets.filter(asset => asset.kind === 'node')
  assert.equal(nodes.length, VISUAL_NODE_LIBRARY.flatMap(group => group.nodes).length)
  assert.deepEqual(new Set(nodes.map(node => node.nodeType)), new Set(VISUAL_NODE_LIBRARY.flatMap(group => group.nodes.map(node => node.type))))
  assert.doesNotThrow(() => validateCatalogueAssets(document.assets))
})
test('each published node maps to a real trusted operation with identical typed ports', () => {
  const assets = clone()
  for (const node of assets.filter(asset => asset.kind === 'node')) {
    const engine = assets.find(asset => asset.kind === 'engine' && asset.id === node.engineId)
    const operation = engine.operations.find(operation => operation.id === node.operationId)
    assert.ok(operation)
    assert.deepEqual(operation.inputs, node.ports.inputs)
    assert.deepEqual(operation.outputs, node.ports.outputs)
    assert.ok(operation.handlerId.startsWith(node.engineId === 'aharane.conversion' ? 'conversion:' : 'workflow:'))
  }
  const conversion = assets.find(asset => asset.id === 'aharane.conversion')
  assert.equal(conversion.operations.length, 4)
})
test('publication rejects unknown fields, executable payloads, duplicate IDs and unregistered handlers', () => {
  for (const mutate of [
    assets => { assets.push(structuredClone(assets[0])) },
    assets => { assets[0].code = 'export function run() {}' },
    assets => { assets[0].url = 'https://untrusted.example/code.js' },
    assets => { assets.find(asset => asset.kind === 'engine').operations[0].handlerId = 'shell:exec' },
    assets => { assets.find(asset => asset.kind === 'node').engineId = 'unknown.engine' },
    assets => { assets.find(asset => asset.kind === 'node').kind = 'script' },
    assets => { assets.find(asset => asset.kind === 'node').schemaVersion = 99 },
    assets => { assets.find(asset => asset.kind === 'node').version = 'latest' },
  ]) {
    const assets = clone(); mutate(assets)
    assert.throws(() => validateCatalogueAssets(assets), /Invalid Library catalogue/)
  }
})
test('publication rejects unsafe UI controls and incompatible port declarations', () => {
  for (const mutate of [
    node => { node.ports.inputs.push({ id: 'unsafe', label: 'Unsafe', type: 'script', required: false }) },
    node => { node.configurationFields.push({ id: 'unsafe', label: 'Unsafe', control: 'javascript', required: false }) },
    node => { node.configurationFields.push({ id: 'choice', label: 'Choice', control: 'select', required: false }) },
    node => { node.accountScopes = ['owner'] },
  ]) {
    const assets = clone(); mutate(assets.find(asset => asset.kind === 'node'))
    assert.throws(() => validateCatalogueAssets(assets), /Invalid Library catalogue/)
  }
})
test('account scoping does not expose Public group operations to Private catalogue', () => {
  const privateNodes = payload('private').assets.filter(asset => asset.kind === 'node')
  const publicNodes = payload('public').assets.filter(asset => asset.kind === 'node')
  assert.ok(publicNodes.some(node => node.nodeType === 'group.getInfo'))
  assert.ok(!privateNodes.some(node => node.nodeType.startsWith('group.')))
  assert.ok(privateNodes.every(node => node.accountScopes.includes('private')))
  assert.notEqual(getLibraryCatalogue('private').sha256, getLibraryCatalogue('public').sha256)
  assert.throws(() => getLibraryCatalogue('another-account'))
})
test('conditional authenticated route adapter returns ETag and safe account errors', () => {
  const response = libraryCatalogueResponse({ account: 'public' })
  assert.equal(response.status, 200)
  assert.match(response.headers.ETag, /^"[0-9a-f]{64}"$/)
  assert.equal(response.headers['Cache-Control'], 'private, no-cache')
  const unchanged = libraryCatalogueResponse({ account: 'public', ifNoneMatch: response.headers.ETag })
  assert.equal(unchanged.status, 304); assert.equal(unchanged.body, null)
  assert.equal(libraryCatalogueResponse({ account: '../private' }).status, 400)
})
test('conversion Engine operations execute the same trusted functions as Builder nodes', () => {
  assert.deepEqual(invokeLibraryConversion('value.toText', { value: 123.5 }), { value: '123.5' })
  assert.equal(invokeLibraryConversion('value.toNumber', { value: ' 42 ' }).value, convertTextToNumber(' 42 '))
  assert.equal(invokeLibraryConversion('value.toBoolean', { value: 'yes' }).value, convertTextToBoolean('yes'))
  assert.deepEqual(invokeLibraryConversion('value.toList', { value: ' a | b ', separator: '|' }).value, convertTextToList(' a | b ', '|'))
})
test('conversion rejects bad types, unknown operations and invalid values honestly', () => {
  for (const [operation, inputs] of [
    ['value.toText', { value: '12' }], ['value.toText', { value: Infinity }],
    ['value.toNumber', { value: '' }], ['value.toNumber', { value: 'twelve' }],
    ['value.toBoolean', { value: 'perhaps' }], ['value.toBoolean', { value: true }],
    ['value.toList', { value: 'a', separator: {} }], ['value.toList', { value: Array(102).fill('a').join(',') }],
    ['value.toNumber', { value: '2', command: 'run' }], ['shell.exec', { value: '2' }],
  ]) assert.throws(() => invokeLibraryConversion(operation, inputs))
})

test('availability needs trusted adapter contract, connected account and supported operation', () => {
  const disconnected = getLibraryAvailability({ account: 'public' })
  assert.equal(disconnected['message.sendText'].available, false)
  assert.match(disconnected['message.sendText'].reason, /disconnected/)
  assert.equal(disconnected['value.toNumber'].available, true)
  const session = { state: 'connected', socket: { sendMessage() {} } }
  assert.equal(getLibraryAvailability({ account: 'public', session })['message.sendText'].available, true)
  assert.equal(getLibraryAvailability({ account: 'public', session })['group.getInfo'].available, false)
  assert.equal(getLibraryAvailability({ account: 'public', session })['message.sendViewOnceText'].available, false)
  assert.equal(getLibraryAvailability({ account: 'public', session, library: { packageName: '@whiskeysockets/baileys', version: '7.0.0-rc14' } })['message.sendText'].available, false)
  assert.equal(getLibraryAvailability({ account: 'private', session })['group.getInfo'], undefined)
})
test('conditional response ETag changes when capability state changes', () => {
  const old = libraryCatalogueResponse({ account: 'public' })
  const fresh = libraryCatalogueResponse({ account: 'public', ifNoneMatch: old.headers.ETag, session: { state: 'connected', socket: { sendMessage() {} } } })
  assert.equal(fresh.status, 200)
  assert.notEqual(fresh.headers.ETag, old.headers.ETag)
  assert.equal(fresh.body.catalogue.sha256, old.body.catalogue.sha256)
})

test('matching a forged node and operation cannot change a trusted handler contract', () => {
  const assets = clone(), node = assets.find(asset => asset.id === 'node:value.toNumber')
  const engine = assets.find(asset => asset.id === node.engineId)
  const operation = engine.operations.find(operation => operation.id === node.operationId)
  node.ports.inputs[0].type = 'number'
  operation.inputs[0].type = 'number'
  assert.throws(() => validateCatalogueAssets(assets), /trusted port contract/)
})
