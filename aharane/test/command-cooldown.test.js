import test from 'node:test'
import assert from 'node:assert/strict'
import { createCommandCooldown } from '../src/command-cooldown.js'

test('different commands from one sender do not block each other', () => {
  let now = 10_000
  const allow = createCommandCooldown({ now: () => now, getCooldownSeconds: () => 1.2 })

  assert.equal(allow('public', '2348012345678@s.whatsapp.net', 'ping'), true)
  assert.equal(allow('public', '2348012345678@s.whatsapp.net', 'wiki'), true)
  assert.equal(allow('public', '2348012345678@s.whatsapp.net', 'ping'), false)

  now += 1_200
  assert.equal(allow('public', '2348012345678@s.whatsapp.net', 'ping'), true)
})

test('cooldowns are isolated by WhatsApp identity and account', () => {
  let now = 20_000
  const allow = createCommandCooldown({ now: () => now })

  assert.equal(allow('public', '123456789012345@lid', 'ping'), true)
  assert.equal(allow('public', '987654321098765@lid', 'ping'), true)
  assert.equal(allow('private', '123456789012345@lid', 'ping'), true)
  assert.equal(allow('public', '123456789012345@lid', 'ping'), false)
})

test('invalid identities and command names fail closed', () => {
  const allow = createCommandCooldown()
  assert.equal(allow('public', '', 'ping'), false)
  assert.equal(allow('public', 'sender', ''), false)
  assert.equal(allow('', 'sender', 'ping'), false)
})

test('a zero configured cooldown permits immediate repeated commands', () => {
  const allow = createCommandCooldown({ getCooldownSeconds: () => 0 })
  assert.equal(allow('public', 'sender', 'ping'), true)
  assert.equal(allow('public', 'sender', 'ping'), true)
})

test('invalid cooldown settings use the safe default', () => {
  const allow = createCommandCooldown({ getCooldownSeconds: () => Number.NaN })
  assert.equal(allow('public', 'sender', 'ping'), true)
  assert.equal(allow('public', 'sender', 'ping'), false)
})
