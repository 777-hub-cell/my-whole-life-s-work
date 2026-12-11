import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { loadCommands } from './command-registry.js'

const registry = await loadCommands(new URL('./private-commands/', import.meta.url))
for (const name of ['autocc', 'replycc', 'antidelete']) {
  assert.equal(registry.commands.has(name), false, name + ' must not be available in NIGHT')
}

const index = await readFile(new URL('./index.js', import.meta.url), 'utf8')
for (const marker of [
  'sendInbox(', 'onDelete(', 'messages.update',
  'settings.autoCc', 'settings.replyCc', 'settings.antiDelete',
  'findViewOnceMedia', 'unlockViewOnce', 'futureproof(', 'unlocked(',
]) {
  assert.equal(index.includes(marker), false, 'NIGHT must not contain owner forwarding path: ' + marker)
}

const messages = await readFile(new URL('./utils/whatsapp/messages.js', import.meta.url), 'utf8')
for (const marker of ['findViewOnceMedia', 'unlockViewOnce', 'VIEW_ONCE_MEDIA_KEYS']) {
  assert.equal(messages.includes(marker), false, 'NIGHT WhatsApp utilities must not expose view-once recovery: ' + marker)
}

console.log('PASS NIGHT owner CC forwarding and view-once recovery are disabled')
