import test from 'node:test'
import assert from 'node:assert/strict'
import { isPublicRoute, resolveUpstreamPath } from '../control-centre/api/aharane/[...path].js'

test('the control-centre proxy maps Builder, Engine, pairing and chat routes to the authenticated API', () => {
  assert.equal(resolveUpstreamPath('visual-commands', 'GET'), '/api/visual-commands')
  assert.equal(resolveUpstreamPath('visual-commands', 'POST'), '/api/visual-commands')
  assert.equal(resolveUpstreamPath('visual-commands/abc-123/test', 'POST'), '/api/visual-commands/abc-123/test')
  assert.equal(resolveUpstreamPath('visual-commands/abc-123', 'PUT'), '/api/visual-commands/abc-123')
  assert.equal(resolveUpstreamPath('engines', 'GET'), '/api/engines')
  assert.equal(resolveUpstreamPath('engines/text_transform/run', 'POST'), '/api/engines/text_transform/run')
  assert.equal(resolveUpstreamPath('accounts/private/pair-code', 'POST'), '/api/accounts/private/pair-code')
  assert.equal(resolveUpstreamPath('chats/private/2348012345678@s.whatsapp.net/messages', 'GET'), '/api/chats/private/2348012345678@s.whatsapp.net/messages')
  assert.equal(resolveUpstreamPath('chats/public/12345-67890@g.us/media/ABC123/download', 'POST'), '/api/chats/public/12345-67890@g.us/media/ABC123/download')
  assert.equal(resolveUpstreamPath('update/status', 'GET'), '/api/update/status')
})

test('the control-centre proxy rejects unlisted paths, malformed segments and invalid Builder verbs', () => {
  assert.equal(resolveUpstreamPath('admin/raw-proxy', 'GET'), null)
  assert.equal(resolveUpstreamPath('visual-commands', 'DELETE'), null)
  assert.equal(resolveUpstreamPath('visual-commands/../status', 'GET'), null)
  assert.equal(resolveUpstreamPath('chats/private/%2Fetc/passwd', 'GET'), null)
  assert.equal(resolveUpstreamPath('engines/bad-id/anything', 'POST'), null)
})

test('only login, setup and auth status are public proxy routes', () => {
  assert.equal(isPublicRoute('auth/status', 'GET'), true)
  assert.equal(isPublicRoute('auth/setup', 'POST'), true)
  assert.equal(isPublicRoute('auth/login', 'POST'), true)
  assert.equal(isPublicRoute('auth/logout', 'POST'), true)
  assert.equal(isPublicRoute('auth/change-password', 'POST'), false)
  assert.equal(isPublicRoute('visual-commands', 'GET'), false)
})
