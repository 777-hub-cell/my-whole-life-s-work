import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const read = path => readFile(new URL(path, import.meta.url), 'utf8')

test('web Chat appearance stays separate from the app theme and exposes touch reply', async () => {
  const app = await read('../control-centre/app.js')
  const bridge = await read('../control-centre/production-bridge.js')
  const css = await read('../control-centre/styles.css')
  assert.ok(app.includes("sec('Settings'"))
  assert.ok(app.includes('openChatAppearanceP()'))
  assert.ok(app.includes('data-message-reply="${ix}"'))
  assert.ok(app.includes('setReply(+b.dataset.messageReply)'))
  assert.ok(app.includes("sticker:'Sticker'"))
  assert.ok(bridge.includes('window.openChatAppearanceP=openChatAppearanceP;'))
  assert.ok(bridge.includes('chatBubbleTextColorP'))
  assert.ok(bridge.includes('chat-loading-spinner'))
  assert.ok(bridge.includes("m.k='sticker'"))
  assert.ok(!bridge.includes("root.setAttribute('data-theme'"))
  assert.ok(css.includes('--chat-incoming-text'))
  assert.ok(css.includes('.chat-loading-spinner'))
  assert.ok(css.includes('.message-reply-quick{display:grid'))
})

test('web Builder wire coordinates follow the SVG viewBox and hide internal cache diagnostics', async () => {
  const workspace = await read('../control-centre/web-workspace.js')
  assert.ok(workspace.includes('svg.viewBox?.baseVal'))
  assert.ok(workspace.includes('scaleX'))
  assert.ok(workspace.includes('scaleY'))
  assert.ok(workspace.includes('function drawWires()'))
  const status = workspace.slice(workspace.indexOf('function libraryCacheStatusP()'), workspace.indexOf('const notify='))
  assert.ok(!status.includes('sha256'))
  assert.ok(!status.includes('Library snapshot'))
  assert.ok(status.includes('Using your saved node library while offline'))
})

test('mobile browser capture exercises Chat reply and Builder wire alignment', async () => {
  const capture = await read('../scripts/capture_web_reference.mjs')
  assert.ok(capture.includes('wireAlignment'))
  assert.ok(capture.includes('[data-message-reply="4"]'))
  assert.ok(capture.includes('21-chat-reply-composer-mobile'))
  assert.ok(capture.includes('wireAlignment.start > 3'))
})
