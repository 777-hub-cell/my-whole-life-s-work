import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { VISUAL_NODE_LIBRARY } from './visual-command-builder.js'
import { CONVERSION_OPERATIONS, invokeLibraryConversion } from './library-conversion.js'
import { WHATSAPP_LIBRARY } from './whatsapp-contract.js'

export { invokeLibraryConversion }
export const LIBRARY_SCHEMA_VERSION = 1
export const LIBRARY_PORT_TYPES = Object.freeze(['exec', 'string', 'message', 'number', 'list', 'image', 'media', 'boolean'])
export const LIBRARY_CONTROLS = Object.freeze(['text', 'multiline', 'number', 'boolean', 'select', 'list', 'json', 'media', 'secret-reference'])
const manifest = JSON.parse(readFileSync(new URL('../library/builtin-manifest.json', import.meta.url), 'utf8'))
const builtins = VISUAL_NODE_LIBRARY.flatMap(group => group.nodes.map(node => ({ ...node, category: group.category })))
const trustedTypes = new Set(manifest.trustedNodeTypes)
if (manifest.schemaVersion !== 1 || trustedTypes.size !== manifest.trustedNodeTypes.length ||
    manifest.trustedNodeTypes.some(type => !builtins.some(node => node.type === type))) throw new Error('Invalid reviewed Library publication.')
const trustedHandlers = new Set(manifest.trustedNodeTypes.map(type => (CONVERSION_OPERATIONS.includes(type) ? 'conversion:' : 'workflow:') + type))
const trustedPorts = new Map(builtins.map(node => [node.type, {
  inputs: node.ports.inputs.map(port => ({ id: port.id, label: port.label, type: port.type, required: port.required === true })),
  outputs: node.ports.outputs.map(port => ({ id: port.id, label: port.label, type: port.type, required: port.required === true })),
}]))
const samePorts = (left, right) => JSON.stringify(left.map(port => ({ id: port.id, label: port.label, type: port.type, required: port.required }))) === JSON.stringify(right)
const BASE = ['id', 'kind', 'name', 'description', 'category', 'version', 'schemaVersion', 'minimumAppVersion', 'accountScopes', 'capabilities', 'deprecated']
const ID = /^[A-Za-z][A-Za-z0-9._:-]{0,119}$/
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
const fail = message => { throw new Error('Invalid Library catalogue: ' + message) }
const object = value => value && typeof value === 'object' && !Array.isArray(value)
function exact(value, allowed) {
  if (!object(value) || Object.keys(value).some(key => !allowed.includes(key))) fail('unknown or unsafe field')
}
function text(value, max = 1000) {
  if (typeof value !== 'string' || !value.length || value.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)) fail('invalid text')
}
function identifier(value) { if (typeof value !== 'string' || !ID.test(value)) fail('invalid identifier') }
function ports(value) {
  if (!Array.isArray(value) || value.length > 64) fail('invalid ports')
  const ids = new Set()
  for (const port of value) {
    exact(port, ['id', 'label', 'type', 'required'])
    identifier(port.id); text(port.label, 200)
    if (ids.has(port.id) || !LIBRARY_PORT_TYPES.includes(port.type) || typeof port.required !== 'boolean') fail('duplicate/invalid port')
    ids.add(port.id)
  }
}
function fields(value) {
  if (!Array.isArray(value) || value.length > 64) fail('invalid configuration fields')
  const ids = new Set()
  for (const field of value) {
    exact(field, ['id', 'label', 'control', 'required', 'options'])
    identifier(field.id); text(field.label, 200)
    if (ids.has(field.id) || !LIBRARY_CONTROLS.includes(field.control) || typeof field.required !== 'boolean') fail('duplicate/unsupported configuration field')
    ids.add(field.id)
    if (field.control === 'select') {
      if (!Array.isArray(field.options) || !field.options.length || field.options.length > 100) fail('select options required')
      field.options.forEach(option => text(option, 200))
    } else if (Object.hasOwn(field, 'options')) fail('options only apply to select fields')
  }
}
export function validateCatalogueAssets(assets) {
  if (!Array.isArray(assets) || !assets.length || assets.length > 1000) fail('invalid asset list')
  const ids = new Set(), engines = new Map()
  for (const asset of assets) {
    exact(asset, [...BASE, ...(asset?.kind === 'engine' ? ['operations'] : ['nodeType', 'engineId', 'operationId', 'ports', 'configurationFields'])])
    identifier(asset.id); text(asset.name, 200); text(asset.description); text(asset.category, 200)
    if (ids.has(asset.id) || !['engine', 'node'].includes(asset.kind) || asset.schemaVersion !== 1 ||
        !SEMVER.test(asset.version) || !SEMVER.test(asset.minimumAppVersion) || typeof asset.deprecated !== 'boolean') fail('invalid asset identity/version')
    ids.add(asset.id)
    if (!Array.isArray(asset.accountScopes) || !asset.accountScopes.length ||
        new Set(asset.accountScopes).size !== asset.accountScopes.length || asset.accountScopes.some(scope => !['public', 'private'].includes(scope))) fail('invalid account scope')
    if (!Array.isArray(asset.capabilities) || asset.capabilities.length > 32 || asset.capabilities.some(capability => typeof capability !== 'string' || !ID.test(capability))) fail('invalid capabilities')
    if (asset.kind === 'engine') {
      if (!['aharane.conversion', 'aharane.workflow'].includes(asset.id) || !Array.isArray(asset.operations) || !asset.operations.length || asset.operations.length > 100) fail('invalid Engine operations')
      const operations = new Map()
      for (const operation of asset.operations) {
        exact(operation, ['id', 'handlerId', 'inputs', 'outputs'])
        identifier(operation.id); identifier(operation.handlerId)
        if (operations.has(operation.id) || !trustedHandlers.has(operation.handlerId) ||
            operation.handlerId !== (CONVERSION_OPERATIONS.includes(operation.id) ? 'conversion:' : 'workflow:') + operation.id) fail('unknown trusted handler')
        ports(operation.inputs); ports(operation.outputs)
        const contract = trustedPorts.get(operation.id)
        const expectedEngine = CONVERSION_OPERATIONS.includes(operation.id) ? 'aharane.conversion' : 'aharane.workflow'
        if (asset.id !== expectedEngine || !contract || !samePorts(operation.inputs, contract.inputs) || !samePorts(operation.outputs, contract.outputs)) fail('operation does not match its trusted port contract')
        operations.set(operation.id, operation)
      }
      engines.set(asset.id, { asset, operations })
    } else {
      identifier(asset.nodeType); identifier(asset.engineId); identifier(asset.operationId)
      if (!trustedTypes.has(asset.nodeType) || asset.operationId !== asset.nodeType) fail('unknown node operation')
      exact(asset.ports, ['inputs', 'outputs']); ports(asset.ports.inputs); ports(asset.ports.outputs)
      fields(asset.configurationFields)
    }
  }
  for (const asset of assets.filter(asset => asset.kind === 'node')) {
    const engine = engines.get(asset.engineId), operation = engine?.operations.get(asset.operationId)
    if (!operation || !samePorts(asset.ports.inputs, trustedPorts.get(asset.operationId).inputs) ||
        !samePorts(asset.ports.outputs, trustedPorts.get(asset.operationId).outputs) ||
        asset.accountScopes.some(scope => !engine.asset.accountScopes.includes(scope))) fail('missing/incompatible Engine operation')
  }
  return assets
}
const makePort = port => ({ id: port.id, label: port.label, type: port.type, required: port.required === true })
const control = type => ['number', 'boolean', 'list', 'media'].includes(type) ? type : type === 'image' ? 'media' : 'text'
const configFields = {
  'trigger.command': [{ id: 'command', label: 'Command name', control: 'text', required: true }, { id: 'chatScope', label: 'Chat scope', control: 'select', required: false, options: ['direct', 'groups', 'both'] }, { id: 'maxMessagesPerRun', label: 'Maximum messages per run', control: 'number', required: false }],
  'trigger.message': [{ id: 'chatScope', label: 'Chat scope', control: 'select', required: false, options: ['direct', 'groups', 'both'] }],
  'variable.set': [{ id: 'key', label: 'Variable name', control: 'text', required: true }],
  'variable.get': [{ id: 'key', label: 'Variable name', control: 'text', required: true }],
  'counter.increment': [{ id: 'key', label: 'Counter name', control: 'text', required: true }],
}
// An adapter method is only one gate: publication/handler registration, fork contract,
// authenticated account, and connected runtime are independently required.
const OPERATION_METHODS = Object.freeze({
  'message.sendText': 'sendMessage', 'message.replyText': 'sendMessage', 'message.react': 'sendMessage',
  'message.editOriginal': 'sendMessage', 'message.deleteOriginal': 'sendMessage', 'message.pinOriginal': 'sendMessage',
  'message.keepOriginal': 'sendMessage', 'media.forwardOriginal': 'sendMessage', 'message.sendLocation': 'sendMessage',
  'contact.sendCard': 'sendMessage', 'media.sendImage': 'sendMessage', 'media.sendImages': 'sendMessage',
  'media.sendMedia': 'sendMessage', 'media.sendViewOnce': 'sendMessage', 'message.sendButtons': 'sendMessage',
  'message.sendPoll': 'sendMessage', 'chat.setDisappearing': 'sendMessage', 'newsletter.publishText': 'sendMessage',
  'group.getInfo': 'groupMetadata', 'condition.isGroupAdmin': 'groupMetadata',
  'group.updateSubject': 'groupUpdateSubject', 'group.updateDescription': 'groupUpdateDescription',
  'group.participantsUpdate': 'groupParticipantsUpdate', 'group.settingUpdate': 'groupSettingUpdate',
  'moderation.blockContact': 'updateBlockStatus', 'moderation.unblockContact': 'updateBlockStatus',
  'profile.updateName': 'updateProfileName', 'profile.updateStatus': 'updateProfileStatus',
  'newsletter.create': 'newsletterCreate', 'newsletter.follow': 'newsletterFollow', 'newsletter.unfollow': 'newsletterUnfollow',
})
export function getLibraryAvailability({ account = 'public', session, library = WHATSAPP_LIBRARY } = {}) {
  const catalogue = JSON.parse(getLibraryCatalogue(account).payload)
  const result = {}
  for (const node of catalogue.assets.filter(asset => asset.kind === 'node')) {
    let reason = ''
    const method = OPERATION_METHODS[node.nodeType]
    if (!trustedTypes.has(node.nodeType) || !trustedHandlers.has((CONVERSION_OPERATIONS.includes(node.nodeType) ? 'conversion:' : 'workflow:') + node.operationId)) reason = 'The trusted server operation is not registered.'
    else if (node.nodeType === 'message.sendViewOnceText') reason = 'WhatsApp beta View Once text has not been certified for this account.'
    else if (method) {
      if (library?.packageName !== WHATSAPP_LIBRARY.packageName || library?.version !== WHATSAPP_LIBRARY.version) reason = 'The WhatsApp runtime does not match the reviewed adapter contract.'
      else if (!session || session.state !== 'connected' || !session.socket) reason = 'This WhatsApp account is disconnected. Cached workflows remain editable.'
      else if (typeof session.socket[method] !== 'function') reason = 'This WhatsApp account does not support the required reviewed adapter operation.'
    }
    result[node.nodeType] = { available: !reason, reason }
  }
  return result
}
// Declarative-only edits that a reviewed publication may layer over the built-in
// definitions. Ports, handlers, capabilities and account scopes are never overridable:
// a publication can change presentation and configuration, never executable behaviour.
const OVERRIDABLE = Object.freeze({
  engine: Object.freeze(['name', 'description', 'category', 'deprecated']),
  node: Object.freeze(['name', 'description', 'category', 'deprecated', 'configurationFields']),
})
function checkOverrides(overrides) {
  if (!object(overrides) || Object.keys(overrides).length > 1000) fail('invalid publication overrides')
  const known = new Map(makeAssets('', {}).map(asset => [asset.id, asset.kind]))
  for (const [id, change] of Object.entries(overrides)) {
    const kind = known.get(id)
    if (!kind) fail('publication references an unknown asset')
    if (!object(change) || !Object.keys(change).length) fail('publication change must be a non-empty object')
    exact(change, OVERRIDABLE[kind])
  }
}
function applyOverrides(assets, overrides) {
  return assets.map(asset => Object.hasOwn(overrides, asset.id) ? { ...asset, ...structuredClone(overrides[asset.id]) } : asset)
}
function makeAssets(account, overrides = activeRelease.overrides) {
  const base = (id, kind, name, description, category) => ({
    id, kind, name, description, category, version: manifest.version, schemaVersion: 1,
    minimumAppVersion: manifest.minimumAppVersion, accountScopes: ['private', 'public'], capabilities: [], deprecated: false,
  })
  const engines = [
    { ...base('aharane.conversion', 'engine', 'Value conversions', 'Trusted finite number, text, boolean and list conversions. These operations are shared with workflow nodes.', 'Conversions'), operations: [] },
    { ...base('aharane.workflow', 'engine', 'Workflow runtime', 'Reviewed built-in workflow operations. WhatsApp execution still requires the authenticated account, trusted context, current permissions and an available transport.', 'Workflow'), operations: [] },
  ]
  const nodes = builtins.filter(node => trustedTypes.has(node.type)).map(node => {
    const converted = CONVERSION_OPERATIONS.includes(node.type)
    const engine = engines[converted ? 0 : 1]
    const nodePorts = { inputs: node.ports.inputs.map(makePort), outputs: node.ports.outputs.map(makePort) }
    engine.operations.push({ id: node.type, handlerId: (converted ? 'conversion:' : 'workflow:') + node.type, inputs: nodePorts.inputs, outputs: nodePorts.outputs })
    const asset = {
      ...base('node:' + node.type, 'node', node.name, node.description, node.category),
      nodeType: node.type, engineId: engine.id, operationId: node.type, ports: nodePorts,
      capabilities: OPERATION_METHODS[node.type] ? ['whatsapp.connected', 'whatsapp.' + OPERATION_METHODS[node.type]] : [],
      configurationFields: [...nodePorts.inputs.filter(port => port.type !== 'exec').map(port => ({ id: port.id, label: port.label, control: control(port.type), required: false })), ...(configFields[node.type] || [])],
    }
    if (node.type.startsWith('group.') || node.type === 'condition.isGroupAdmin' || node.type === 'chat.setDisappearing' || node.type === 'trigger.message') asset.accountScopes = ['public']
    return asset
  }).filter(node => !account || node.accountScopes.includes(account))
  // Keep Engine operations visible only where at least one included node uses them.
  for (const engine of engines) engine.operations = engine.operations.filter(operation => nodes.some(node => node.engineId === engine.id && node.operationId === operation.id))
  const assets = [...engines.filter(engine => engine.operations.length), ...nodes].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  return validateCatalogueAssets(applyOverrides(assets, overrides))
}
const snapshots = new Map()
let activeRelease = Object.freeze({ sequence: 0, overrides: Object.freeze({}) })
const catalogueHash = assets => createHash('sha256').update(JSON.stringify({ schemaVersion: 1, minimumAppVersion: manifest.minimumAppVersion, assets }), 'utf8').digest('hex')
export const activeLibraryRelease = () => activeRelease
/** Validates overrides against the strict schema for both accounts without activating them. */
export function previewLibraryOverrides(overrides) {
  checkOverrides(overrides)
  return { public: catalogueHash(makeAssets('public', overrides)), private: catalogueHash(makeAssets('private', overrides)) }
}
/** Activates an already-published release. Throws, leaving the current release active, if it no longer validates. */
export function setActiveLibraryRelease({ sequence, overrides }) {
  if (!Number.isSafeInteger(sequence) || sequence < 0) fail('invalid release sequence')
  previewLibraryOverrides(overrides)
  const frozen = Object.freeze(structuredClone(overrides))
  snapshots.clear()
  activeRelease = Object.freeze({ sequence, overrides: frozen })
}
export function getLibraryCatalogue(account) {
  if (account != null && account !== '' && !['private', 'public'].includes(account)) throw new Error('Account must be private or public.')
  const key = account || ''
  if (!snapshots.has(key)) {
    const payload = JSON.stringify({ schemaVersion: 1, minimumAppVersion: manifest.minimumAppVersion, assets: makeAssets(key) })
    const sha256 = createHash('sha256').update(payload, 'utf8').digest('hex')
    snapshots.set(key, Object.freeze({ schemaVersion: 1, catalogueVersion: sha256, sha256, payload }))
  }
  return snapshots.get(key)
}
export function libraryCatalogueResponse({ account, ifNoneMatch, session, library = WHATSAPP_LIBRARY } = {}) {
  if (account != null && account !== '' && !['private', 'public'].includes(account)) return { status: 400, headers: { 'Cache-Control': 'no-store' }, body: { ok: false, error: 'Account must be private or public.' } }
  try {
    const catalogue = getLibraryCatalogue(account)
    const availability = getLibraryAvailability({ account: account || 'public', session, library })
    const etag = '"' + createHash('sha256').update(catalogue.sha256 + JSON.stringify(availability)).digest('hex') + '"'
    const headers = { ETag: etag, 'Cache-Control': 'private, no-cache', Vary: 'Cookie, Authorization' }
    if (typeof ifNoneMatch === 'string' && ifNoneMatch.split(',').map(value => value.trim()).includes(etag)) return { status: 304, headers, body: null }
    return { status: 200, headers, body: { ok: true, catalogue, availability } }
  } catch {
    return { status: 500, headers: { 'Cache-Control': 'no-store' }, body: { ok: false, error: 'The reviewed Library catalogue is unavailable.' } }
  }
}
