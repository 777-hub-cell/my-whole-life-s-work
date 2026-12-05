import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'
import { normalizeStudioSettings } from '../src/studio-settings.js'

const MODULE = pathToFileURL(join(import.meta.dirname, '..', 'lib', 'env', 'env-overrides.js')).href

// env-overrides snapshots process.env at import, so each case runs in its own process.
function run(dir, host, script) {
  return execFileSync(process.execPath, ['--input-type=module', '-e',
    `import * as o from ${JSON.stringify(MODULE)}\n${script}`],
  { env: { PATH: process.env.PATH, AHARANE_DATA_DIR: dir, ...host }, encoding: 'utf8' }).trim()
}

test('web overrides win over host values, persist across restarts, and can be reset', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'aharane-env-'))
  try {
    run(dir, { AHARANE_PORT: '8790' }, `o.setEnvOverride('AHARANE_PORT','9000');o.setEnvOverride('NEW_THING','abc');o.setEnvOverride('GONE','x');o.saveEnvOverrides()`)
    const saved = JSON.parse(await readFile(join(dir, 'env-overrides.json'), 'utf8'))
    assert.equal(saved.AHARANE_PORT, '9000')
    // Next boot: override beats the host value and new keys exist.
    assert.equal(run(dir, { AHARANE_PORT: '8790' }, `console.log(process.env.AHARANE_PORT+'|'+process.env.NEW_THING)`), '9000|abc')
    // Empty string unsets a host-provided variable.
    run(dir, { AHARANE_PORT: '8790' }, `o.setEnvOverride('AHARANE_PORT','');o.saveEnvOverrides()`)
    assert.equal(run(dir, { AHARANE_PORT: '8790' }, `console.log(String(process.env.AHARANE_PORT))`), 'undefined')
    // Reset returns to the host value without restarting.
    assert.equal(run(dir, { AHARANE_PORT: '8790' }, `o.setEnvOverride('AHARANE_PORT','1');o.setEnvOverride('AHARANE_PORT',undefined);console.log(process.env.AHARANE_PORT)`), '8790')
    // The bootstrap key and invalid names are refused.
    assert.throws(() => run(dir, {}, `o.setEnvOverride('AHARANE_DATA_DIR','/x')`))
    assert.throws(() => run(dir, {}, `o.setEnvOverride('bad key','x')`))
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('a corrupt override file is ignored instead of stopping startup', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'aharane-env-'))
  try {
    await writeFile(join(dir, 'env-overrides.json'), '{not json')
    assert.equal(run(dir, { KEEP: 'host' }, `console.log(process.env.KEEP)`), 'host')
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('command prefixes are editable per account and validated', () => {
  const next = normalizeStudioSettings({ private: { prefix: '#' }, public: { prefix: '/' } })
  assert.equal(next.private.prefix, '#')
  assert.equal(next.public.prefix, '/')
  assert.equal(normalizeStudioSettings({}).private.prefix, '.')
  assert.equal(normalizeStudioSettings({}).public.prefix, '!')
  assert.throws(() => normalizeStudioSettings({ private: { prefix: 'ab cd' } }))
  assert.throws(() => normalizeStudioSettings({ public: { prefix: '!!!!' } }))
})
