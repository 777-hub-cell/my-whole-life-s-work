/**
 * Custom Engine manifest contract. This module validates metadata only.
 * It deliberately does NOT evaluate user code: execution requires a separately
 * isolated, resource-limited worker and an explicit capability broker.
 */
const ID = /^[a-z][a-z0-9_-]{0,47}$/
const PORT = /^[a-z][a-zA-Z0-9_]{0,31}$/
const TYPES = new Set(['string', 'number', 'boolean', 'json', 'text', 'image', 'media', 'list', 'message', 'mediaRef', 'savedRef', 'any'])
// Permissions are explicit capability grants. network.fetch predates the capability broker; every other
// permission maps to a group of broker capabilities (see whatsapp-capabilities.js).
export const ENGINE_PERMISSIONS = Object.freeze([
  'network.fetch', 'message.read', 'media.read', 'content.read', 'content.write',
  'message.send', 'message.react', 'message.edit', 'group.read', 'group.manage', 'contact.read', 'workflow.call',
])
const PERMISSIONS = new Set(ENGINE_PERMISSIONS)
const ENTRY_POINTS = new Set(['run', 'execute'])
const KINDS = new Set(['code', 'recipe'])
const CONFIG_TYPES = new Set(['string', 'text', 'number', 'boolean', 'select'])
const CONFIG_KEY = /^[a-z][a-zA-Z0-9_]{0,31}$/
const CATEGORY = /^[\p{L}\p{N}][\p{L}\p{N} &/_-]{0,47}$/u
/** Matches the declaration both entry-point names accept; shared by the store, pack loader and runtime. */
export const ENGINE_SOURCE_PATTERN = /^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*export\s+(?:async\s+)?function\s+(?:run|execute)\s*\(/
const MAX_PORTS = 16
const MAX_MESSAGE_OUTPUT = 20
const isPlain = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key)

export function validateEngineManifest(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Engine manifest must be an object.')
  const id = String(value.id ?? '')
  const name = String(value.name ?? '').trim()
  const version = Number(value.version)
  const entryPoint = String(value.entryPoint ?? '')
  if (!ID.test(id)) throw new Error('Invalid Engine ID.')
  if (!name || name.length > 80) throw new Error('Engine name must be 1–80 characters.')
  if (!Number.isSafeInteger(version) || version < 1) throw new Error('Engine version must be a positive integer.')
  if (!ENTRY_POINTS.has(entryPoint)) throw new Error('Engine entry point must be run or execute; arbitrary module paths are forbidden.')
  const parsePorts = (ports, direction) => {
    if (!Array.isArray(ports) || ports.length > MAX_PORTS) throw new Error('Invalid Engine ' + direction + ' ports.')
    const seen = new Set()
    return ports.map(port => {
      if (!port || typeof port !== 'object' || Array.isArray(port)) throw new Error('Invalid port.')
      const pid = String(port.id ?? '')
      const type = String(port.type ?? '')
      if (!PORT.test(pid) || seen.has(pid) || !TYPES.has(type)) throw new Error('Duplicate or invalid Engine port.')
      seen.add(pid)
      const required = direction === 'input' ? port.required !== false : true
      return { id: pid, type, required }
    })
  }
  const inputs = parsePorts(value.inputs, 'input')
  const outputs = parsePorts(value.outputs, 'output')
  if (!outputs.length) throw new Error('An Engine requires at least one output.')
  if (!Array.isArray(value.permissions)) throw new Error('Engine permissions must be an explicit list.')
  const permissions = [...new Set(value.permissions)]
  if (permissions.some(p => !PERMISSIONS.has(p))) throw new Error('Engine requested an unsupported permission.')
  const allowedHosts = Array.isArray(value.allowedHosts) ? [...new Set(value.allowedHosts.map(host => String(host).trim().toLowerCase()))] : []
  if (allowedHosts.length > 20 || allowedHosts.some(host => !validPublicHostname(host))) {
    throw new Error('Engine allowedHosts must contain up to 20 exact public DNS hostnames; wildcards, ports and IP addresses are forbidden.')
  }
  if (allowedHosts.length && !permissions.includes('network.fetch')) throw new Error('Allowed hosts require the network.fetch permission.')
  const timeoutMs = value.timeoutMs ?? 10000
  const maxResults = value.maxResults ?? 10
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 30000) throw new Error('Engine timeout must be 100–30000 ms.')
  if (!Number.isSafeInteger(maxResults) || maxResults < 1 || maxResults > MAX_MESSAGE_OUTPUT) throw new Error('Engine result limit must be 1–20.')
  // Optional descriptive metadata. Absent fields normalise to stable defaults so older manifests keep their meaning.
  const description = String(value.description ?? '').slice(0, 220)
  const category = String(value.category ?? 'Engine').trim() || 'Engine'
  if (!CATEGORY.test(category)) throw new Error('Engine category must be 1–48 letters, numbers, spaces, & / _ or -.')
  const kind = String(value.kind ?? 'code')
  if (!KINDS.has(kind)) throw new Error('Engine kind must be code or recipe.')
  const minProvider = value.minProvider ?? 1
  if (!Number.isSafeInteger(minProvider) || minProvider < 1 || minProvider > 1000) throw new Error('Engine minProvider must be a positive integer.')
  const configSchema = parseConfigSchema(value.configSchema)
  for (const field of configSchema) {
    if (inputs.some(port => port.id === field.id)) throw new Error('Config field "' + field.id + '" has the same ID as an input port. Use a different ID.')
  }
  let recipe = null
  if (kind === 'recipe') {
    if (!value.recipe || typeof value.recipe !== 'object' || Array.isArray(value.recipe)) throw new Error('A recipe Engine requires a recipe object.')
    if (JSON.stringify(value.recipe).length > 32768) throw new Error('Engine recipe is too large.')
    recipe = structuredClone(value.recipe)
  }
  const result = { id, name, version, entryPoint, inputs, outputs, permissions, allowedHosts, timeoutMs, maxResults, description, category, kind, minProvider, configSchema }
  // Only present when set, so manifests saved before these fields existed hash identically.
  if (recipe) result.recipe = recipe
  return Object.freeze(result)
}

function parseConfigSchema(value) {
  if (value == null) return []
  if (!Array.isArray(value) || value.length > 12) throw new Error('Engine configSchema must be a list of at most 12 fields.')
  const seen = new Set()
  return value.map(field => {
    if (!field || typeof field !== 'object' || Array.isArray(field)) throw new Error('Invalid Engine configuration field.')
    const id = String(field.id ?? '')
    const type = String(field.type ?? 'string')
    if (!CONFIG_KEY.test(id) || seen.has(id) || !CONFIG_TYPES.has(type)) throw new Error('Duplicate or invalid Engine configuration field.')
    seen.add(id)
    const result = { id, label: String(field.label ?? id).slice(0, 80), type }
    if (field.default !== undefined) {
      const d = field.default
      if (!['string', 'number', 'boolean'].includes(typeof d) || (typeof d === 'string' && d.length > 500)) throw new Error('Invalid Engine configuration default.')
      result.default = d
    }
    if (type === 'select') {
      if (!Array.isArray(field.options) || !field.options.length || field.options.length > 20) throw new Error('A select configuration field needs 1–20 options.')
      result.options = field.options.map(option => String(option).slice(0, 60))
    }
    return result
  })
}

export function validateEngineInputs(manifest, values) {
  const engine = validateEngineManifest(manifest)
  if (!values || typeof values !== 'object' || Array.isArray(values)) throw new Error('Engine inputs must be an object.')
  const allowed = new Set(engine.inputs.map(port => port.id))
  if (Object.keys(values).some(k => !allowed.has(k))) throw new Error('Unexpected Engine input.')
  for (const port of engine.inputs) {
    if (!own(values, port.id)) {
      if (port.required) throw new Error('Missing Engine input: ' + port.id)
      continue
    }
    if (!validValue(values[port.id], port.type)) throw new Error('Invalid Engine input: ' + port.id)
  }
  return structuredClone(values)
}

function validPublicHostname(host) {
  if (!host || host.length > 253 || host.includes('*') || host.includes(':')) return false
  const labels = host.split('.')
  if (labels.length < 2 || !/^[a-z]{2,63}$/.test(labels[labels.length - 1])) return false
  return labels.every(label => label.length >= 1 && label.length <= 63 &&
    /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)) &&
    !labels.every(label => /^[0-9]+$/.test(label))
}

function validValue(value, type) {
  if (type === 'any') {
    if (value === undefined) return false
    try { return JSON.stringify(value).length <= 65536 } catch { return false }
  }
  if (type === 'message') return isPlain(value) && value.kind === 'message' && typeof value.ref === 'string' && value.ref.length <= 64
  if (type === 'mediaRef') return isPlain(value) && value.kind === 'media' && typeof value.ref === 'string' && value.ref.length <= 64
  if (type === 'savedRef') return isPlain(value) && value.kind === 'saved' && typeof value.id === 'string' && value.id.length <= 80
  if (type === 'number') return typeof value === 'number' && Number.isFinite(value)
  if (type === 'boolean') return typeof value === 'boolean'
  if (type === 'list') return Array.isArray(value) && value.length <= 100
  if (type === 'json') {
    if (value === undefined) return false
    try { return JSON.stringify(value).length <= 65536 } catch { return false }
  }
  if (type === 'image' || type === 'media') {
    return value !== null && typeof value === 'object' && !Array.isArray(value) &&
      typeof value.mimeType === 'string' && value.mimeType.length <= 100 &&
      ((typeof value.uri === 'string' && value.uri.length <= 2048) ||
       (typeof value.base64 === 'string' && value.base64.length <= 700000))
  }
  return typeof value === 'string' && value.length <= 8192
}

export function validateEngineOutputs(manifest, result) {
  const engine = validateEngineManifest(manifest)
  if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error('Engine outputs must be an object.')
  const allowed = new Set(engine.outputs.map(port => port.id))
  if (Object.keys(result).some(k => !allowed.has(k))) throw new Error('Unexpected Engine output.')
  for (const port of engine.outputs) {
    if (!own(result, port.id) || !validValue(result[port.id], port.type)) throw new Error('Invalid Engine output: ' + port.id)
    if (Array.isArray(result[port.id]) && result[port.id].length > engine.maxResults) throw new Error('Engine exceeded its result limit.')
  }
  return structuredClone(result)
}

/** Keep pinned command graphs safe when an Engine's interface evolves. */
export function compareEngineInterfaces(previous, next) {
  const before = validateEngineManifest(previous)
  const after = validateEngineManifest(next)
  if (before.id !== after.id) throw new Error('Cannot compare different Engines.')
  const breaking = []
  for (const old of before.inputs) {
    const replacement = after.inputs.find(port => port.id === old.id)
    if (!replacement || replacement.type !== old.type) breaking.push('Input removed or retyped: ' + old.id)
  }
  for (const newInput of after.inputs) {
    if (newInput.required && !before.inputs.some(port => port.id === newInput.id && port.required)) {
      breaking.push('New required input: ' + newInput.id)
    }
  }
  for (const old of before.outputs) {
    const replacement = after.outputs.find(port => port.id === old.id)
    if (!replacement || replacement.type !== old.type) breaking.push('Output removed or retyped: ' + old.id)
  }
  for (const field of before.configSchema) {
    const replacement = after.configSchema.find(item => item.id === field.id)
    if (!replacement || replacement.type !== field.type) breaking.push('Configuration field removed or retyped: ' + field.id)
  }
  if (after.version < before.version) breaking.push('Engine version decreased.')
  if (breaking.length && after.version <= before.version) breaking.push('Breaking changes require a new version.')
  return { compatible: breaking.length === 0, breaking }
}
