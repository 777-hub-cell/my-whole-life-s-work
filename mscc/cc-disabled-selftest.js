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
  'unlockViewOnce', 'futureproof(', 'unlocked(',
]) {
  assert.equal(index.includes(marker), false, 'NIGHT must not contain owner forwarding path: ' + marker)
}

const messages = await readFile(new URL('./utils/whatsapp/messages.js', import.meta.url), 'utf8')
assert.equal(messages.includes('findViewOnceMedia'), true, 'the post command keeps its safe view-once rejection')
assert.equal(messages.includes('unlockViewOnce'), false, 'NIGHT must not expose view-once unlocking')

const post = await readFile(new URL('./commands/fun/post.js', import.meta.url), 'utf8')
assert.equal(post.includes('findViewOnceMedia'), true, 'post cards must reject unsupported view-once input')
assert.equal(post.includes('cannot be used in post cards'), true, 'unsupported view-once input must not be claimed as sent')

console.log('PASS NIGHT owner CC forwarding and view-once recovery are disabled')
