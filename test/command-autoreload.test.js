import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { commandDirectorySignature, loadCommandRegistry } from '../src/command-registry.js'

const source = (name, reply) => `export default { name: '${name}', run: async () => '${reply}' }\n`

test('folder signature notices added and edited command files, and a reload picks up new code', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'aharane-cmd-'))
  try {
    const url = pathToFileURL(dir + '/')
    await writeFile(join(dir, 'one.js'), source('one', 'first'))
    const a = await commandDirectorySignature(url)
    const registryA = await loadCommandRegistry(url, { scope: 'public' })
    assert.equal(await registryA.commands.get('one').run(), 'first')
    assert.equal(await commandDirectorySignature(url), a)

    await writeFile(join(dir, 'one.js'), source('one', 'second, longer'))
    await writeFile(join(dir, 'two.js'), source('two', 'new'))
    const b = await commandDirectorySignature(url)
    assert.notEqual(a, b)
    const registryB = await loadCommandRegistry(url, { scope: 'public' })
    assert.equal(await registryB.commands.get('one').run(), 'second, longer')
    assert.ok(registryB.commands.has('two'))

    // A broken file no longer rejects the load: it is skipped and reported.
    await writeFile(join(dir, 'bad.js'), 'export default { name: "bad" }\n')
    const registryC = await loadCommandRegistry(url, { scope: 'public', previous: registryB })
    assert.ok(registryC.commands.has('two'))
    assert.equal(registryC.errors.length, 1)
    assert.equal(registryC.errors[0].file, 'bad.js')
  } finally { await rm(dir, { recursive: true, force: true }) }
})

import { dispatchCommand } from '../src/command-registry.js'

const owners = { privateOwnerNumber: '2348012345678', publicOwnerNumber: '2348055555555' }
const ownerJid = '2348012345678@s.whatsapp.net'
const privateAuth = () => ({
  source: 'direct', sessionId: 'private', ownerConfig: owners, message: { key: { id: 'm1', remoteJid: ownerJid, fromMe: true }, message: { conversation: 'x' } },
  remoteJid: ownerJid, senderJid: ownerJid, ownJid: ownerJid,
})

test('one bad file never blocks the others, and a broken edit keeps the last working version', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'aharane-cmd-bad-'))
  try {
    const url = pathToFileURL(dir + '/')
    await writeFile(join(dir, 'good.js'), source('good', 'ok'))
    await writeFile(join(dir, 'syntax.js'), 'export default {{{ nope')
    await writeFile(join(dir, 'norun.js'), "export default { name: 'norun' }\n")
    await writeFile(join(dir, 'thrower.js'), "throw new Error('boom at import')\n")
    await writeFile(join(dir, 'zdup.js'), source('good', 'dup'))
    await writeFile(join(dir, 'alias.js'), "export default { name: 'alias', aliases: ['bad name!'], run() {} }\n")
    const first = await loadCommandRegistry(url, { scope: 'public' })
    assert.deepEqual([...first.commands.keys()], ['good'])
    assert.deepEqual(first.errors.map(error => error.file).sort(), ['alias.js', 'norun.js', 'syntax.js', 'thrower.js', 'zdup.js'])
    assert.ok(first.errors.every(error => error.usingPrevious === false && error.error))

    await writeFile(join(dir, 'good.js'), 'this is not javascript (')
    const second = await loadCommandRegistry(url, { scope: 'public', previous: first })
    assert.equal(await second.commands.get('good').run(), 'ok')
    assert.equal(second.errors.find(error => error.file === 'good.js').usingPrevious, true)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('a missing folder is an empty registry and a stuck import is abandoned', async () => {
  const empty = await loadCommandRegistry(pathToFileURL(join(tmpdir(), 'aharane-does-not-exist') + '/'), { scope: 'private' })
  assert.equal(empty.commands.size, 0)
  assert.equal(empty.errors.length, 0)
  const dir = await mkdtemp(join(tmpdir(), 'aharane-cmd-hang-'))
  try {
    await writeFile(join(dir, 'hang.js'), 'await new Promise(() => {})\nexport default { name: "hang", run() {} }\n')
    await writeFile(join(dir, 'fine.js'), source('fine', 'ok'))
    const registry = await loadCommandRegistry(pathToFileURL(dir + '/'), { scope: 'public', importTimeoutMs: 200 })
    assert.deepEqual([...registry.commands.keys()], ['fine'])
    assert.match(registry.errors[0].error, /took longer/)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('dispatch contains thrown, rejected and never-finishing commands', async () => {
  const make = run => ({ scope: 'private', commands: new Map([['x', { name: 'x', run }]]), canonical: [] })
  const args = registry => ({ registry, rawText: '.x', prefix: '.', auth: privateAuth() })
  await assert.rejects(dispatchCommand(args(make(() => { throw new Error('sync boom') }))), /sync boom/)
  await assert.rejects(dispatchCommand(args(make(async () => { throw new Error('async boom') }))), /async boom/)
  const controller = new AbortController()
  const pending = dispatchCommand({ ...args(make(() => new Promise(() => {}))), context: { signal: controller.signal } })
  setTimeout(() => controller.abort(new Error('timed out')), 50)
  await assert.rejects(pending, /timed out/)
  // A late failure after the abort must not surface as an unhandled rejection.
  const late = new AbortController()
  const lateRun = dispatchCommand({ ...args(make(() => new Promise((_, reject) => setTimeout(() => reject(new Error('late')), 80)))), context: { signal: late.signal } })
  setTimeout(() => late.abort(new Error('stop')), 20)
  await assert.rejects(lateRun, /stop/)
  await new Promise(done => setTimeout(done, 150))
  assert.equal(await dispatchCommand(args(make(async () => {}))), true)
})
