import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { readRuntimeSource } from '../dev/runtime-source.mjs'

const read = path => readFile(new URL(path, import.meta.url), 'utf8')

test('Aharane uses two scoped command registries and independent WhatsApp auth stores', async () => {
  const runtime = await readRuntimeSource()
  const accounts = await read('../src/account-runtime.js')
  for (const marker of [
    "join(DATA_DIR, 'whatsapp-auth')",
    "join(DATA_DIR, 'whatsapp-auth-private')",
    "new URL('../commands/'",
    "new URL('../private-commands/'",
    "dispatchCommand({",
    "sessionId === 'private'",
    "sessionId === 'public'",
    "accountRuntime.start(accountId, { deferUnregistered: true })",
    'await accountRuntime.shutdown()',
  ]) assert.ok(runtime.includes(marker), 'Missing runtime integration: ' + marker)
  assert.ok(accounts.includes("SESSION_IDS = Object.freeze(['private', 'public'])"))
  assert.ok(accounts.includes('verifyAuthDirectories()'))
  assert.ok(accounts.includes('session.socket !== currentSocket'))
  assert.ok(!runtime.includes('let socket = null'), 'The old single-socket runtime must be removed')
})

test('Private and Public sessions persist distinct Owner identities', async () => {
  const runtime = await readRuntimeSource()
  const config = await read('../src/owner-config.js')
  assert.ok(config.includes('publicBotNumber'))
  assert.ok(config.includes('ownerNumber'))
  assert.ok(config.includes('privateOwnerNumber,'))
  assert.ok(config.includes('publicOwnerNumber,'))
  assert.ok(config.includes('version: 4'))
  assert.ok(runtime.includes('privateOwnerNumber: req.body?.privateOwnerNumber'))
  assert.ok(runtime.includes('publicOwnerNumber: req.body?.publicOwnerNumber'))
  assert.ok(config.includes('allowedPublicSenders: []'))
  const auth = await read('../src/authorization.js')
  assert.ok(runtime.includes("OWNER_CONFIG_FILE = join(DATA_DIR, 'owner-config.json')"))
  assert.ok(runtime.includes("app.get('/api/owners'"))
  assert.ok(runtime.includes("app.put('/api/owners'"))
  assert.ok(!config.includes('The Owner number and Public bot WhatsApp number must be different.'))
  assert.ok(auth.includes('Private Owner never inherits this role.'))
  assert.ok(runtime.includes('resolveExecutionAuthorization'))
})

test('every execution path derives privilege from the canonical evaluator, never directly', async () => {
  const runtime = await readRuntimeSource()
  const registry = await read('../src/command-registry.js')
  // No entry path may call the identity primitives or invent flags from the account type.
  for (const forbidden of [
    'isPrivateSelfCommand(', 'isPrivateSelfChat(', 'isPublicOwnerSender(', 'isAllowedInbound(',
    "privateControl: workflow.account", "isPublicOwner: workflow.account", "allowedPublicSender: workflow.account",
    "privateControl: schedule.account", "isPublicOwner: schedule.account", "allowedPublicSender: schedule.account",
  ]) assert.ok(!runtime.includes(forbidden), 'index.js must not use: ' + forbidden)
  // Every call site resolves through the evaluator: direct, scheduler and admin preview.
  assert.equal(runtime.match(/resolveExecutionAuthorization\((?:\{|authorizationProof)/g).length, 3)
  assert.ok(runtime.includes("source: 'direct'") && runtime.includes("source: 'scheduler'") && runtime.includes("source: 'admin-preview'"))
  // Dispatch authorises through the evaluator and no longer trusts caller flags.
  assert.ok(registry.includes('resolveExecutionAuthorization(auth'))
  assert.ok(!registry.includes('context.privateControl') && !registry.includes('context.isPublicOwner'))
  assert.ok(runtime.includes('auth: authorizationProof'))
})

test('private and public account management is wired into the supplied Studio preview', async () => {
  const html = await read('../control-centre/index.html')
  const bridge = await read('../control-centre/production-bridge.js')
  assert.ok(html.includes('<title>Aharane Control Centre</title>'))
  for (const marker of [
    'id="owner-private"',
    'id="owner-public"',
    'id="owner-public-bot"',
    "privateOwnerNumber:Q('#owner-private').value",
    "publicOwnerNumber:Q('#owner-public').value",
    'Ordinary Public users do not need an allow-list',
    'data-pair-account',
    'data-account',
    'data-action="reconnect"',
    'id="prod-cancel-pairing"',
    'id="prod-pair-back"',
  ]) assert.ok(bridge.includes(marker), 'Missing production account control: ' + marker)
  assert.ok(!bridge.includes('id="owner-allow"'))
  assert.ok(!bridge.includes('Allowed public senders'))
  assert.ok(bridge.includes('id="owner-public"'))
  for (const marker of [
    "apiP('owners'",
    "apiP('accounts/'+id+'/pair-code'",
    "apiP('accounts/'+id+'/'+action",
    "apiP('accounts/'+id+'/qr'",
  ]) assert.ok(bridge.includes(marker), 'Missing account API integration: ' + marker)
})

test('source manager and community update docs keep code editable but exclude auth stores', async () => {
  const runtime = await readRuntimeSource()
  const updater = await read('../src/update-manager.js')
  const updateDocs = await read('../docs/GITHUB-SOURCE-UPDATES.md')
  for (const folder of ['commands', 'private-commands', 'plugins', 'lib']) {
    assert.ok(runtime.includes("'" + folder + "'"))
    assert.ok(updateDocs.includes(folder))
  }
  for (const secretFolder of ['whatsapp-auth', 'whatsapp-auth-private', 'whatsapp-auth-backups']) {
    assert.ok(updater.includes("'" + secretFolder + "'"))
    assert.ok(updateDocs.includes(secretFolder))
  }
})
