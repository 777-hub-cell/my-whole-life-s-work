import { readFile, readdir } from 'node:fs/promises'

// The server runtime is split across src/index.js and the modules it wires together.
// Tests and checks that assert on runtime source read this combined text so they
// keep working wherever a piece of the runtime lives.
const SRC = new URL('../src/', import.meta.url)
const RUNTIME_FILES = ['index.js', 'config.js', 'admin-auth.js', 'update-service.js', 'inbound-messages.js']

export async function readRuntimeSource() {
  const parts = []
  for (const name of RUNTIME_FILES) {
    try { parts.push(await readFile(new URL(name, SRC), 'utf8')) } catch (error) { if (error.code !== 'ENOENT') throw error }
  }
  try {
    const routes = (await readdir(new URL('routes/', SRC))).filter(name => name.endsWith('.js')).sort()
    for (const name of routes) parts.push(await readFile(new URL('routes/' + name, SRC), 'utf8'))
  } catch (error) { if (error.code !== 'ENOENT') throw error }
  return parts.join('\n')
}

// The chat store is split the same way: the factory in src/chat-store.js, pure helpers in
// src/chat-message.js and the send-journal / retention parts in src/chat-store/.
export async function readChatStoreSource() {
  const parts = [await readFile(new URL('chat-store.js', SRC), 'utf8')]
  try { parts.push(await readFile(new URL('chat-message.js', SRC), 'utf8')) } catch (error) { if (error.code !== 'ENOENT') throw error }
  try {
    const names = (await readdir(new URL('chat-store/', SRC))).filter(name => name.endsWith('.js')).sort()
    for (const name of names) parts.push(await readFile(new URL('chat-store/' + name, SRC), 'utf8'))
  } catch (error) { if (error.code !== 'ENOENT') throw error }
  return parts.join('\n')
}
