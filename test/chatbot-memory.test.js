import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createChatbotService } from '../lib/chatbot/chatbot-service.js'
import { createAiSwitch } from '../lib/chatbot/ai-switch.js'
import { createMemoryStore, extractMemoryTags } from '../lib/chatbot/memory.js'
import { buildTranscript, createSummaryService, formatSummaryReply, parseHours, parseSummaryRequest } from '../lib/chatbot/summary.js'
import { createGroupLog, mediaPlaceholder } from '../lib/group/group-log.js'
import aiCommand from '../private-commands/ai.js'
import summaryCommand from '../commands/group/summary.js'
import memoryCommand from '../commands/memory.js'

const BOT = ['15550001111@s.whatsapp.net']
const GROUP_A = '120363000000000001@g.us'
const GROUP_B = '120363000000000002@g.us'
const sandbox = async fn => {
  const dir = await mkdtemp(join(tmpdir(), 'aharane-ai-'))
  try { return await fn(dir) } finally { await rm(dir, { recursive: true, force: true }) }
}

function fakeFetch(replies, calls = []) {
  let index = 0
  const impl = async (url, init) => {
    calls.push(JSON.parse(init.body))
    const reply = replies[Math.min(index++, replies.length - 1)]
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: reply } }], usage: { prompt_tokens: 50, completion_tokens: 5 } }) }
  }
  impl.calls = calls
  return impl
}
const service = (replies, extra = {}, env = {}) => {
  const fetchImpl = fakeFetch(replies)
  return { bot: createChatbotService({ env: { DEEPSEEK_API_KEY: 'k', ...env }, fetchImpl, ...extra }), calls: fetchImpl.calls }
}
const turn = (extra = {}) => ({ chatKey: 'public:dm-1', reason: 'name', speaker: 'Ada', personKey: '2348011111111', isGroup: false, text: 'hi', quotedText: '', botIds: BOT, ...extra })

// ---------- on/off switch ----------
test('the AI switch covers DMs, all groups and single groups, and survives a restart', async () => sandbox(async dir => {
  const events = []
  const sw = createAiSwitch({ dataDir: dir, onChange: event => events.push(event) })
  await sw.load()
  assert.equal(sw.allowed({ isGroup: false }), true)
  assert.equal(sw.allowed({ isGroup: true, jid: GROUP_A }), true)

  await sw.set('dm', false)
  assert.equal(sw.allowed({ isGroup: false }), false)
  assert.equal(sw.allowed({ isGroup: true, jid: GROUP_A }), true)

  await sw.set('group', false, GROUP_A)
  assert.equal(sw.allowed({ isGroup: true, jid: GROUP_A }), false)
  assert.equal(sw.allowed({ isGroup: true, jid: GROUP_B }), true)

  await sw.set('groups', false)            // everything off, exceptions cleared
  await sw.set('group', true, GROUP_B)     // one group back on
  assert.equal(sw.allowed({ isGroup: true, jid: GROUP_A }), false)
  assert.equal(sw.allowed({ isGroup: true, jid: GROUP_B }), true)
  assert.equal(sw.status().exceptions, 1)

  await sw.set('group', false, GROUP_B)    // equals the default again, so the exception disappears
  assert.equal(sw.status().exceptions, 0)

  await sw.set('all', true)
  assert.deepEqual(events.map(event => event.target), ['dm', 'group', 'groups', 'group', 'group', 'all'])
  await sw.set('group', false, GROUP_A)
  const reloaded = await createAiSwitch({ dataDir: dir }).load()
  assert.equal(reloaded.allowed({ isGroup: true, jid: GROUP_A }), false)
  assert.equal(reloaded.allowed({ isGroup: false }), true)
  await assert.rejects(sw.set('group', false, 'not-a-group'), /not a group id/)
}))

// ---------- private .ai command ----------
const aiCtx = (args, sw, groups = []) => {
  const replies = []
  return {
    replies,
    ctx: { args, reply: async text => replies.push(text), ai: { switch: sw, findGroups: async query => groups.filter(group => group.name.toLowerCase().includes(String(query || '').toLowerCase())) } },
  }
}
test('.ai turns the AI off for DMs, all groups, everything, or a named group', async () => {
  const sw = createAiSwitch()
  const groups = [{ jid: GROUP_A, name: 'Anime Club' }, { jid: GROUP_B, name: 'Anime Games' }]
  let run = aiCtx(['off', 'dm'], sw, groups); await aiCommand.run.call(aiCommand, run.ctx)
  assert.equal(sw.status().dm, false)
  run = aiCtx(['off', 'groups'], sw, groups); await aiCommand.run.call(aiCommand, run.ctx)
  assert.equal(sw.status().groups, false)
  run = aiCtx(['on', 'group', 'anime', 'club'], sw, groups); await aiCommand.run.call(aiCommand, run.ctx)
  assert.equal(sw.allowed({ isGroup: true, jid: GROUP_A }), true)
  assert.equal(sw.allowed({ isGroup: true, jid: GROUP_B }), false)
  assert.match(run.replies[0], /Anime Club/)
  run = aiCtx(['on', 'group', 'anime'], sw, groups); await aiCommand.run.call(aiCommand, run.ctx)
  assert.match(run.replies[0], /More than one group/)
  run = aiCtx(['on', 'group', GROUP_B.replace('@g.us', '')], sw, groups); await aiCommand.run.call(aiCommand, run.ctx)
  assert.equal(sw.allowed({ isGroup: true, jid: GROUP_B }), true)
  run = aiCtx(['off'], sw, groups); await aiCommand.run.call(aiCommand, run.ctx)
  assert.deepEqual([sw.status().dm, sw.status().groups, sw.status().exceptions], [false, false, 0])
  run = aiCtx(['groups', 'off'], sw, groups); await aiCommand.run.call(aiCommand, run.ctx)
  run = aiCtx(['status'], sw, groups); await aiCommand.run.call(aiCommand, run.ctx)
  assert.match(run.replies[0], /Direct chats: ⛔ off/)
  run = aiCtx(['groups', 'club'], sw, groups); await aiCommand.run.call(aiCommand, run.ctx)
  assert.match(run.replies[0], /Anime Club/)
  assert.doesNotMatch(run.replies[0], /Anime Games/)
  run = aiCtx(['off', 'banana'], sw, groups); await aiCommand.run.call(aiCommand, run.ctx)
  assert.match(run.replies[0], /Say where/)
})

// ---------- memory ----------
test('memory tags are removed from the reply and capped', () => {
  assert.deepEqual(extractMemoryTags('Nice! [[mem: likes Frieren]]'), { text: 'Nice!', notes: ['likes Frieren'] })
  assert.deepEqual(extractMemoryTags('Ok\n[[mem: a dog named Rex]]\n[[MEMORY: plays chess]]'), { text: 'Ok', notes: ['a dog named Rex', 'plays chess'] })
  assert.equal(extractMemoryTags('Fine [[mem: cut off by the token lim').text, 'Fine')
  assert.equal(extractMemoryTags('x [[mem: 1 aa]] [[mem: 2 bb]] [[mem: 3 cc]] [[mem: 4 dd]]').notes.length, 3)
})

test('DM notes never appear in a group; group notes follow the person and name their source', () => {
  const memory = createMemoryStore()
  memory.add('2348011111111', 'likes the anime Frieren', { kind: 'dm' })
  memory.add('2348011111111', 'has a dog called Rex', { kind: 'group', id: 'public:' + GROUP_A, label: 'Pet Lovers' })
  assert.equal(memory.notesFor('2348011111111', { isGroup: true, chatId: 'public:' + GROUP_A }), 'has a dog called Rex')
  assert.equal(memory.notesFor('2348011111111', { isGroup: true, chatId: 'public:' + GROUP_B }), 'has a dog called Rex (from group "Pet Lovers")')
  assert.equal(memory.notesFor('2348011111111', { isGroup: false }), 'likes the anime Frieren; has a dog called Rex (from group "Pet Lovers")')
  assert.equal(memory.notesFor('2348022222222', { isGroup: false }), '')
  const open = createMemoryStore({ includeDmInGroups: true })
  open.add('1', 'likes tea', { kind: 'dm' })
  assert.equal(open.notesFor('1', { isGroup: true }), 'likes tea')
})

test('loading memory removes legacy roast directives but preserves facts and explicit preferences', async () => sandbox(async dir => {
  await writeFile(join(dir, 'chatbot-memory.json'), JSON.stringify({
    version: 1,
    people: {
      '2348011111111': {
        name: 'Pato',
        touched: Date.now(),
        notes: [
          { t: 'rude to Tilly, roast hard', at: Date.now(), s: 'g', id: GROUP_A, l: 'Friends' },
          { t: 'likes football', at: Date.now(), s: 'd' },
          { t: 'does not want the 😭 emoji in replies', at: Date.now(), s: 'g', id: GROUP_A, l: 'Friends' },
        ],
      },
    },
  }), 'utf8')
  const memory = createMemoryStore({ dataDir: dir })
  await memory.load()
  assert.deepEqual(memory.list('2348011111111'), [
    'likes football',
    'does not want the 😭 emoji in replies',
  ])
  await memory.flush()
}))

test('notes are deduplicated, capped, and can be forgotten', () => {
  const memory = createMemoryStore({ maxNotes: 3 })
  memory.add('1', 'likes Frieren')
  memory.add('1', 'Likes frieren a lot')
  assert.deepEqual(memory.list('1'), ['Likes frieren a lot'])
  for (const note of ['plays chess', 'owns a cat', 'lives in Lagos']) memory.add('1', note)
  assert.deepEqual(memory.list('1'), ['plays chess', 'owns a cat', 'lives in Lagos'])
  assert.equal(memory.forget('1', 'cat'), 1)
  assert.equal(memory.forget('1'), 2)
  assert.equal(memory.people(), 0)
})

test('memory and chat history are saved to disk and come back after a restart', async () => sandbox(async dir => {
  const first = service(['Noted! [[mem: loves the anime Frieren]]'], { dataDir: dir }).bot
  assert.equal(await first.respond(turn({ text: 'tilly I love Frieren' })), 'Noted!')
  await first.flush()
  const second = service(['ok'], { dataDir: dir })
  await second.bot.load()
  await second.bot.respond(turn({ text: 'what do I like?' }))
  const sent = second.calls[0].messages
  assert.equal(sent.at(-1).content, '[notes: loves the anime Frieren]\nwhat do I like?')
  assert.deepEqual(sent.slice(1, 3).map(item => item.content), ['tilly I love Frieren', 'Noted!'])
}))

test('two people in one group keep separate notes and are never merged', async () => {
  const { bot, calls } = service(['Cool! [[mem: collects anime figures]]', 'Nice! [[mem: plays Elden Ring]]', 'ok', 'ok'])
  const group = { chatKey: 'public:' + GROUP_A, isGroup: true, chatLabel: 'Otaku Hub' }
  await bot.respond(turn({ ...group, speaker: 'Ada', personKey: '2348011111111', text: 'tilly I collect anime figures' }))
  await bot.respond(turn({ ...group, speaker: 'Bayo', personKey: '2348022222222', text: 'tilly I play Elden Ring' }))
  await bot.respond(turn({ ...group, speaker: 'Ada', personKey: '2348011111111', text: 'tilly what do I like?' }))
  await bot.respond(turn({ ...group, speaker: 'Bayo', personKey: '2348022222222', text: 'tilly what do I like?' }))
  assert.equal(calls[2].messages.at(-1).content, '[notes: collects anime figures]\nAda: tilly what do I like?')
  assert.equal(calls[3].messages.at(-1).content, '[notes: plays Elden Ring]\nBayo: tilly what do I like?')
  assert.equal(bot.memory.list('2348011111111').includes('plays Elden Ring'), false)
})

test('two members with the same display name get different labels', async () => {
  const { bot, calls } = service(['ok'])
  const group = { chatKey: 'public:' + GROUP_A, isGroup: true }
  await bot.respond(turn({ ...group, speaker: 'Sam', personKey: '2348011111111', text: 'one' }))
  await bot.respond(turn({ ...group, speaker: 'Sam', personKey: '2348022222222', text: 'two' }))
  await bot.respond(turn({ ...group, speaker: 'Sam', personKey: '2348011111111', text: 'three' }))
  const contents = calls[2].messages.map(item => item.content)
  assert.ok(contents.includes('Sam: one'))
  assert.ok(contents.includes('Sam ·222: two'))
  assert.equal(contents.at(-1), 'Sam: three')
})

test('notes are added to the newest turn only, so the cached prefix is untouched', async () => {
  const { bot, calls } = service(['a [[mem: has a cat named Mimi]]', 'b', 'c'])
  await bot.respond(turn({ text: 'one' }))
  await bot.respond(turn({ text: 'two' }))
  await bot.respond(turn({ text: 'three' }))
  assert.equal(calls[0].messages[0].content, calls[2].messages[0].content)
  assert.deepEqual(calls[0].messages.map(item => item.content).slice(0, 1), calls[1].messages.map(item => item.content).slice(0, 1))
  assert.equal(calls[1].messages.filter(item => item.content.startsWith('[notes:')).length, 1)
  assert.equal(calls[2].messages.filter(item => item.content.startsWith('[notes:')).length, 1)
  assert.match(calls[1].messages[0].content, /\[\[mem:/) // the rule explaining the tag is part of the persona
})

test('with memory switched off nothing is injected or saved', async () => {
  const { bot, calls } = service(['a [[mem: x y z]]'], {}, { CHATBOT_MEMORY: 'false' })
  assert.equal(bot.memory, null)
  assert.doesNotMatch(bot.persona.text, /MEMORY:/)
  await bot.respond(turn())
  await bot.respond(turn())
  assert.equal(calls[1].messages.at(-1).content, 'hi')
})

// ---------- group log and summaries ----------
test('the group log keeps text only, skips repeats, expires and survives restarts', async () => sandbox(async dir => {
  let clock = 1_700_000_000_000
  const log = createGroupLog({ dataDir: dir, now: () => clock, maxAgeMs: 3_600_000 })
  assert.equal(log.record({ jid: GROUP_A, id: 'm1', key: '1', name: 'Ada', text: 'hello   there', at: clock / 1000 }), true)
  assert.equal(log.since(GROUP_A, 60_000)[0].i, 'm1')
  assert.equal(log.record({ jid: GROUP_A, id: 'm1', key: '1', name: 'Ada', text: 'hello there', at: clock / 1000 }), false)
  assert.equal(log.record({ jid: GROUP_A, id: 'm2', text: '   ' }), false)
  assert.equal(log.since(GROUP_A, 60_000)[0].x, 'hello there')
  await log.flush()
  const again = createGroupLog({ dataDir: dir, now: () => clock, maxAgeMs: 3_600_000 })
  await again.load()
  assert.equal(again.since(GROUP_A, 3_600_000).length, 1)
  clock += 2 * 3_600_000
  log.record({ jid: GROUP_A, id: 'm3', key: '2', name: 'Bayo', text: 'later', at: clock })
  assert.deepEqual(log.since(GROUP_A, 10 * 3_600_000).map(item => item.x), ['later'])
  log.forget(GROUP_A)
  assert.equal(log.size(), 0)
  assert.equal(mediaPlaceholder({ imageMessage: {} }), '[photo]')
  assert.equal(mediaPlaceholder({ audioMessage: { ptt: true } }), '[voice note]')
  assert.equal(mediaPlaceholder({ stickerMessage: {} }), '')
}))

test('the transcript is compact: merged lines, readable mentions, day markers', () => {
  const t = Date.UTC(2026, 11, 4, 9, 0, 0)
  const lines = buildTranscript([
    { t, k: '111111', n: 'Ada', x: 'anyone free?' },
    { t: t + 30_000, k: '111111', n: 'Ada', x: 'for football' },
    { t: t + 60_000, k: '222222', n: 'Bayo', x: '@111111 yes, 5pm' },
    { t: t + 26 * 3_600_000, k: '111111', n: 'Ada', x: 'thanks all' },
  ], { timezone: 'UTC' })
  assert.deepEqual(lines, [
    '--- 4 Dec ---', '[09:00] Ada: anyone free? / for football', '[09:01] Bayo: @Ada yes, 5pm',
    '--- 5 Dec ---', '[11:00] Ada: thanks all',
  ])
})

test('summaries: asks once, answers repeats from cache, respects the switch, needs enough chat', async () => {
  const sent = []
  const client = { complete: async messages => { sent.push(messages); return { text: '• Football at 5pm', usage: { hit: 0, miss: 10, output: 5, input: 10 } } } }
  let clock = 1_700_000_000_000
  const log = createGroupLog({ now: () => clock })
  let allowed = true
  const summary = createSummaryService({ client, log, now: () => clock, isAllowed: () => allowed, timezone: 'UTC', cooldownMs: 1000 })
  assert.equal((await summary.summarize({ jid: GROUP_A })).status, 'empty')
  for (let i = 0; i < 4; i++) log.record({ jid: GROUP_A, id: 'x' + i, key: '1', name: 'Ada', text: 'message ' + i, at: clock - (4 - i) * 600_000 })
  const first = await summary.summarize({ jid: GROUP_A, hours: 24 })
  assert.equal(first.status, 'ok')
  assert.equal(first.count, 4)
  assert.equal(sent.length, 1)
  assert.equal(sent[0][0].role, 'system')
  assert.match(sent[0][1].content, /message 3/)
  assert.equal((await summary.summarize({ jid: GROUP_A, hours: 24 })).cached, true)
  assert.equal(sent.length, 1)
  clock += 5000
  log.record({ jid: GROUP_A, id: 'x9', key: '2', name: 'Bayo', text: 'new', at: clock })
  assert.equal((await summary.summarize({ jid: GROUP_A, hours: 24 })).status, 'ok')
  assert.equal(sent.length, 2)
  clock += 100
  log.record({ jid: GROUP_A, id: 'x10', key: '2', name: 'Bayo', text: 'newer', at: clock })
  assert.equal((await summary.summarize({ jid: GROUP_A, hours: 24 })).status, 'busy')
  allowed = false
  assert.equal((await summary.summarize({ jid: GROUP_A })).status, 'off')
  assert.match(formatSummaryReply(first), /Recap of the last 1d/)
})

test('a very long chat is summarised in chunks and then merged', async () => {
  const calls = []
  const client = { complete: async messages => { calls.push(messages.at(-1).content); return { text: 'bullet', usage: { hit: 0, miss: 1, output: 1, input: 1 } } } }
  const clock = 1_700_000_000_000
  const log = createGroupLog({ now: () => clock, maxPerGroup: 2000 })
  for (let i = 0; i < 700; i++) log.record({ jid: GROUP_A, id: 'l' + i, key: String(i % 5), name: 'P' + (i % 5), text: 'a fairly long message about plan number ' + i + ' '.repeat(1) + 'x'.repeat(150), at: clock - (700 - i) * 1000 })
  const summary = createSummaryService({ client, log, now: () => clock, chunkTokens: 3000 })
  const result = await summary.summarize({ jid: GROUP_A })
  assert.equal(result.status, 'ok')
  assert.ok(calls.length >= 3, 'chunks + merge: ' + calls.length)
  assert.match(calls.at(-1), /Merge them into a single recap/)
})

test('natural-language summary requests are recognised, ordinary questions are not', () => {
  assert.deepEqual(parseSummaryRequest('tilly summarise the last 12 hours'), { hours: 12 })
  assert.deepEqual(parseSummaryRequest('tilly catch me up'), { hours: 24 })
  assert.deepEqual(parseSummaryRequest('tilly what happened today?'), { hours: 16 })
  assert.deepEqual(parseSummaryRequest('can you recap the last 2 days'), { hours: 48 })
  assert.equal(parseSummaryRequest('tilly what happened in the Roman empire'), null)
  assert.equal(parseSummaryRequest('tilly tell me a joke'), null)
  assert.equal(parseHours('90m'), 2)
  assert.equal(parseHours(''), 24)
})

test('!summary and !memory commands', async () => {
  const replies = []
  const base = { reply: async text => replies.push(text), groupKey: GROUP_A, sessionId: 'public', senderJid: '2348011111111@s.whatsapp.net', rawArgs: '' }
  const ai = {
    parseHours, formatSummary: formatSummaryReply,
    summarizeGroup: async ({ jid, hours }) => ({ status: 'ok', text: '• plan', count: 7, hours: jid === GROUP_A ? hours : 0 }),
  }
  await summaryCommand.run({ ...base, groupKey: '', ai })
  assert.equal(replies.pop(), 'This one is for groups.')
  await summaryCommand.run({ ...base, rawArgs: '12h', ai })
  assert.match(replies.pop(), /last 12h.*7 messages/s)

  const memory = createMemoryStore()
  memory.add('2348011111111', 'has a dog called Rex', { kind: 'group', id: 'public:' + GROUP_A, label: 'Pets' })
  memory.add('2348011111111', 'private DM fact', { kind: 'dm' })
  await memoryCommand.run({ ...base, name: 'memory', ai: { memory } })
  const shown = replies.pop()
  assert.match(shown, /has a dog called Rex/)
  assert.doesNotMatch(shown, /private DM fact/)
  await memoryCommand.run({ ...base, groupKey: '', name: 'forgetme', rawArgs: 'rex', ai: { memory } })
  assert.match(replies.pop(), /forgot 1 thing/)
  await memoryCommand.run({ ...base, groupKey: '', name: 'forgetme', ai: { memory } })
  assert.match(replies.pop(), /forgot 1 thing/)
  await memoryCommand.run({ ...base, name: 'memory', ai: { memory } })
  assert.match(replies.pop(), /not saved anything/)
})

// ---------- display names instead of numbers ----------
import { replaceMentionNames } from '../lib/chatbot/triggers.js'

test('tagged people show as display names; unknown numbers stay as they are', () => {
  const names = { 2348011111111: 'Ada', 99887766554433: 'Bayo' }
  assert.equal(replaceMentionNames('@2348011111111 and @99887766554433 meet @2348033333333', names), '@Ada and @Bayo meet @2348033333333')
  assert.equal(replaceMentionNames('mail me@2 ok', names), 'mail me@2 ok')
  assert.equal(replaceMentionNames('@2348011111111', { 2348011111111: 'Ada "x"\nnewline' }), '@Ada x newline')
})

test('the model sees the tagged person, the replied-to author and the sender by name', async () => {
  const { bot, calls } = service(['ok'])
  await bot.respond(turn({
    chatKey: 'public:' + GROUP_A, isGroup: true, speaker: 'Ada', personKey: '2348011111111',
    text: 'tilly is @99887766554433 right?', quotedText: 'I think so, @2348033333333 agrees',
    mentionNames: { 99887766554433: 'Bayo' }, quotedAuthor: 'Chidi',
  }))
  assert.equal(calls[0].messages.at(-1).content, 'Ada: [replying to Chidi: "I think so, @2348033333333 agrees"] tilly is @Bayo right?')
})

test('a sender with no known name is shown by number, not a made-up label', async () => {
  const { bot, calls } = service(['ok'])
  await bot.respond(turn({ chatKey: 'public:' + GROUP_A, isGroup: true, speaker: '', personKey: '2348011111111', text: 'tilly hi' }))
  assert.equal(calls[0].messages.at(-1).content, '2348011111111: tilly hi')
})

test('summaries resolve unnamed senders and mentions through the name lookup', async () => {
  const sent = []
  const client = { complete: async messages => { sent.push(messages.at(-1).content); return { text: 'ok', usage: { hit: 0, miss: 1, output: 1, input: 1 } } } }
  const clock = 1_700_000_000_000
  const log = createGroupLog({ now: () => clock })
  log.record({ jid: GROUP_A, id: '1', key: '2348011111111', name: '', text: 'hello @2348044444444', at: clock - 3000 })
  log.record({ jid: GROUP_A, id: '2', key: '2348055555555', name: '', text: 'who?', at: clock - 2000 })
  log.record({ jid: GROUP_A, id: '3', key: '2348066666666', name: 'Dee', text: 'me', at: clock - 1000 })
  const lookups = []
  const summary = createSummaryService({
    client, log, now: () => clock, timezone: 'UTC',
    resolveNames: async parts => { lookups.push(parts); return new Map([['2348011111111', 'Ada'], ['2348044444444', 'Eze']]) },
  })
  await summary.summarize({ jid: GROUP_A })
  assert.deepEqual(lookups[0].sort(), ['2348011111111', '2348044444444', '2348055555555'])
  assert.match(sent[0], /Ada: hello @Eze/)
  assert.match(sent[0], /\+2348055555555: who\?/)
})
