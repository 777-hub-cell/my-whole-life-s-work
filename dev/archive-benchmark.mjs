import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const modulePath = process.argv[2] ? pathToFileURL(resolve(process.argv[2])).href : new URL('../src/chat-store.js', import.meta.url).href
const N = Number(process.argv[3] || 30000), CHATS = 300
const { createChatStore } = await import(modulePath)
const dir = await mkdtemp(join(tmpdir(), 'aharane-archive-'))
await mkdir(join(dir, 'chats'), { recursive: true })
const now = Date.now() - N * 1000
const filler = 'x'.repeat(500)
let lines = ''
for (let i = 0; i < N; i++) {
  const jid = `23480000${String(i % CHATS).padStart(5, '0')}@s.whatsapp.net`
  lines += JSON.stringify({ id: 'M' + i, jid, fromMe: i % 5 === 0, participant: jid, pushName: 'User ' + (i % CHATS), timestamp: now + i * 1000, type: 'text', text: 'hello message number ' + i, directionKnown: true,
    sourceMessage: JSON.stringify({ key: { id: 'M' + i, remoteJid: jid }, message: { conversation: filler } }) }) + '\n'
}
await writeFile(join(dir, 'chats', 'private.jsonl'), lines)
const store = createChatStore({ dataDir: dir, logger: { warn() {} } })
const jid = '2348000000000' + '0'.padStart(0) // placeholder replaced below
const hot = `23480000${String(7).padStart(5, '0')}@s.whatsapp.net`
const ms = async f => { const t = performance.now(); await f(); return +(performance.now() - t).toFixed(1) }
const med = a => a.sort((x, y) => x - y)[a.length >> 1]
const out = { rows: N, fileMB: +(lines.length / 1048576).toFixed(1) }
await store.listChats('private', {}) // warm
const runs = async (name, f, n = 5) => { const a = []; for (let i = 0; i < n; i++) a.push(await ms(f)); out[name] = med(a) }
await runs('listChats_ms', () => store.listChats('private', {}))
await runs('getMessages200_ms', () => store.getMessages('private', hot, { limit: 200 }))
let k = 0
const mk = id => ({ key: { id, remoteJid: hot, fromMe: false }, messageTimestamp: Math.floor(Date.now() / 1000), message: { conversation: 'live' } })
await runs('recordMessage_ms', () => store.recordMessage({ sessionId: 'private', message: mk('LIVE' + k++) }))
// command cycle: incoming command -> pending outcome -> succeeded outcome -> next incoming message
const cycle = []
for (let i = 0; i < 5; i++) {
  const id = 'CMD' + i
  await store.recordMessage({ sessionId: 'private', message: mk(id) })
  const t = performance.now()
  await store.setCommandOutcome('private', hot, id, 'pending')
  await store.setCommandOutcome('private', hot, id, 'succeeded')
  await store.recordMessage({ sessionId: 'private', message: mk('AFTER' + i) })
  cycle.push(+(performance.now() - t).toFixed(1))
}
out.commandCycle_ms = med(cycle)
const t = performance.now(); const page = await store.getMessages('private', hot, { limit: 200 }); out.sanity_pageLen = page.length
console.log(JSON.stringify(out))
await rm(dir, { recursive: true, force: true })
