// Web-editable environment. Values saved from the Studio ENV tab live in
// <data dir>/env-overrides.json and are applied to process.env while this module
// loads, so they win over values set by the host panel. Import it before any
// other application module so startup-time reads see the override.
import { readFileSync, writeFileSync, renameSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'

const KEY = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/
// The override file lives under this key's directory, so it must come from the host.
export const BOOTSTRAP_KEYS = Object.freeze(['AHARANE_DATA_DIR'])
const MAX_VALUE = 16 * 1024

const hostEnv = { ...process.env }
const file = join(resolve(process.env.AHARANE_DATA_DIR || '/var/lib/aharane'), 'env-overrides.json')
let overrides = {}

function read() {
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'))
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const clean = {}
    for (const [key, value] of Object.entries(parsed)) {
      if (KEY.test(key) && !BOOTSTRAP_KEYS.includes(key) && (value === null || typeof value === 'string')) clean[key] = value
    }
    return clean
  } catch { return {} }
}
function apply(key) {
  if (!(key in overrides)) {
    if (key in hostEnv) process.env[key] = hostEnv[key]; else delete process.env[key]
  } else if (overrides[key] === null) delete process.env[key]
  else process.env[key] = overrides[key]
}
function persist() {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  const temporary = file + '.' + randomUUID() + '.tmp'
  try {
    writeFileSync(temporary, JSON.stringify(overrides, null, 2), { mode: 0o600 })
    renameSync(temporary, file)
  } finally { rmSync(temporary, { force: true }) }
}

overrides = read()
for (const key of Object.keys(overrides)) apply(key)

export function isValidEnvKey(key) { return KEY.test(String(key || '')) }
export function envOverrideInfo(key) {
  return { overridden: key in overrides, bootstrap: BOOTSTRAP_KEYS.includes(key), hostValue: key in hostEnv }
}
/** value: string to set, '' to unset, undefined to drop the override and return to the host value. */
export function setEnvOverride(key, value) {
  if (!KEY.test(key)) throw Object.assign(new Error('Invalid variable name: ' + String(key).slice(0, 60)), { status: 400 })
  if (BOOTSTRAP_KEYS.includes(key)) throw Object.assign(new Error(key + ' tells Aharane where this file lives, so it can only be set in the host panel.'), { status: 409 })
  if (value === undefined) delete overrides[key]
  else {
    const text = String(value)
    if (text.length > MAX_VALUE) throw Object.assign(new Error(key + ' is too long.'), { status: 400 })
    if (text.includes('\0')) throw Object.assign(new Error(key + ' contains an invalid character.'), { status: 400 })
    overrides[key] = text === '' ? null : text
  }
  apply(key)
}
export function saveEnvOverrides() { persist() }
