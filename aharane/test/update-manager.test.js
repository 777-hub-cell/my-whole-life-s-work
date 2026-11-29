import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeUpdatePath, validateUpdateManifest, validateUpdateLockfile } from '../src/update-manager.js'

const validPackage = {
  name: 'aharane-whatsapp-bot',
  private: true,
  version: '1.2.3',
  engines: { node: '>=24' },
  dependencies: { '@itsliaaa/baileys': '0.5.6' },
}
const validManifest = {
  package_type: 'aharane-bot-update',
  target: 'aharane',
  format_version: 1,
  bot_version: '1.2.3',
}

test('accepts ordinary source paths and the example environment file', () => {
  assert.deepEqual(normalizeUpdatePath('src/index.js'), { path: 'src/index.js', directory: false })
  assert.deepEqual(normalizeUpdatePath('src/'), { path: 'src', directory: true })
  assert.equal(normalizeUpdatePath('.env.example').path, '.env.example')
})

test('rejects absolute, traversal and backslash paths', () => {
  for (const value of ['/etc/passwd', '../secrets', 'src/../secrets', 'src\\index.js', 'C:/temp/file']) {
    assert.throws(() => normalizeUpdatePath(value))
  }
})

test('blocks auth, persistent data, dependency and secret directories', () => {
  for (const value of [
    'node_modules/baileys/index.js',
    'whatsapp-auth/creds.json',
    'data/users.json',
    'backups/latest.zip',
    '.env',
    '.env.production',
    'keys/admin.pem',
    'secrets/id_rsa',
    'install-azure.sh',
  ]) {
    assert.throws(() => normalizeUpdatePath(value))
  }
})

test('blocks both WhatsApp auth directories and the isolated auth-backup directory', () => {
  for (const value of [
    'whatsapp-auth/creds.json',
    'whatsapp-auth-private/creds.json',
    'whatsapp-auth-backups/private-2026/creds.json',
  ]) assert.throws(() => normalizeUpdatePath(value))
})

test('accepts separate public/private command folders and shared plugin source', () => {
  for (const value of [
    'commands/ping.js',
    'private-commands/status.js',
    'plugins/media.js',
    'lib/format.js',
  ]) assert.doesNotThrow(() => normalizeUpdatePath(value))
})

test('accepts a correctly identified Aharane update package', () => {
  assert.deepEqual(validateUpdateManifest(validManifest, validPackage), validManifest)
})

test('rejects packages without the Aharane marker, matching version or reviewed Baileys dependency', () => {
  assert.throws(() => validateUpdateManifest({ ...validManifest, target: 'night' }, validPackage))
  assert.throws(() => validateUpdateManifest({ ...validManifest, bot_version: '1.2.4' }, validPackage))
  assert.throws(() => validateUpdateManifest(validManifest, { ...validPackage, dependencies: {} }))
  assert.throws(() => validateUpdateManifest(validManifest, {
    ...validPackage,
    dependencies: { ...validPackage.dependencies, '@itsliaaa/baileys': 'latest' },
  }))
  assert.throws(() => validateUpdateManifest(validManifest, { ...validPackage, engines: { node: '>=20' } }))
})

test('rejects a replacement Baileys package in every dependency group', () => {
  for (const group of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
    assert.throws(() => validateUpdateManifest(validManifest, {
      ...validPackage, [group]: { ...(validPackage[group] || {}), '@whiskeysockets/baileys': '7.0.0-rc14' },
    }), /substitute|override/)
  }
})
test('the update dependency policy is identical to the committed runtime contract', async () => {
  const { WHATSAPP_LIBRARY } = await import('../src/whatsapp-contract.js')
  const { readFile } = await import('node:fs/promises')
  const packageJson = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(packageJson.dependencies[WHATSAPP_LIBRARY.packageName], WHATSAPP_LIBRARY.version)
  assert.doesNotThrow(() => validateUpdateManifest({ ...validManifest, bot_version: packageJson.version }, packageJson))
  for (const version of ['latest', '^0.5.6', '0.5.5']) {
    assert.throws(() => validateUpdateManifest(validManifest, { ...validPackage, dependencies: { [WHATSAPP_LIBRARY.packageName]: version } }))
  }
})

test('resolved lockfile pins the reviewed fork registry, version and integrity', () => {
  const makeLock = () => ({
    lockfileVersion: 3,
    packages: {
      '': { name: validPackage.name, version: validPackage.version, dependencies: validPackage.dependencies },
      'node_modules/@itsliaaa/baileys': { version: '0.5.6', resolved: 'https://registry.npmjs.org/@itsliaaa/baileys/-/baileys-0.5.6.tgz', integrity: 'sha512-dGVzdA==' },
    },
  })
  assert.equal(validateUpdateLockfile(makeLock(), validPackage).packageName, '@itsliaaa/baileys')
  for (const mutate of [
    lock => { lock.lockfileVersion = 2 },
    lock => { lock.packages[''].version = '9.9.9' },
    lock => { lock.packages['node_modules/@itsliaaa/baileys'].version = '0.5.5' },
    lock => { lock.packages['node_modules/@itsliaaa/baileys'].resolved = 'https://untrusted.example/baileys.tgz' },
    lock => { lock.packages['node_modules/@itsliaaa/baileys'].integrity = '' },
    lock => { lock.packages['node_modules/other/node_modules/@whiskeysockets/baileys'] = { version: '7.0.0-rc14' } },
  ]) {
    const lock = makeLock(); mutate(lock)
    assert.throws(() => validateUpdateLockfile(lock, validPackage))
  }
  assert.throws(() => validateUpdateLockfile(null, validPackage))
})
