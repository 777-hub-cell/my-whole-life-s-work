import test from 'node:test'
import assert from 'node:assert/strict'
import { createChatbotService } from '../lib/chatbot/chatbot-service.js'
import { createHistoryStore } from '../lib/chatbot/history.js'
import { createDeepseekClient, normalizeUsage } from '../lib/chatbot/deepseek-client.js'
import { createNameMatcher, detectTrigger, replaceBotMentions } from '../lib/chatbot/triggers.js'

const BOT = '15550001111@s.whatsapp.net'
const botIds = [BOT, '99887766@lid']

const withContext = (text, contextInfo) => ({ message: { extendedTextMessage: { text, contextInfo } } })
const plain = text => ({ message: { conversation: text } })

function fakeFetch(replies, calls = []) {
  let index = 0
  const impl = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) })
    const reply = replies[Math.min(index++, replies.length - 1)]
    if (reply instanceof Error) throw reply
    if (typeof reply === 'number') return { ok: false, status: reply, json: async () => ({}) }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        id: 'req-' + index,
        model: 'deepseek-flash',
        choices: [{ message: { content: reply } }],
        usage: { prompt_tokens: 100, completion_tokens: 12, prompt_cache_hit_tokens: 40, prompt_cache_miss_tokens: 60 },
      }),
    }
  }
  impl.calls = calls
  return impl
}

const serviceWith = (replies, env = {}) => {
  const fetchImpl = fakeFetch(replies)
  const service = createChatbotService({ env: { DEEPSEEK_API_KEY: 'sk-test', ...env }, fetchImpl })
  return { service, calls: fetchImpl.calls }
}

const turn = (extra = {}) => ({
  chatKey: 'public:chat-1', reason: 'name', speaker: 'Sam', isGroup: false, text: 'hello', quotedText: '', botIds, ...extra,
})

test('name matching is whole-word and case-insensitive', () => {
  const matches = createNameMatcher(['tilly'])
  assert.equal(matches('hey Tilly, what is up'), true)
  assert.equal(matches('TILLY!'), true)
  assert.equal(matches('Tillyard is a place'), false)
  assert.equal(matches('stilly water'), false)
  assert.equal(createNameMatcher(['tilly', 'til'])('til then'), true)
})

test('a reply to the bot, an @mention and the name are all triggers', () => {
  const matchesName = createNameMatcher(['tilly'])
  const reply = withContext('ok', { stanzaId: 'A1', participant: BOT, quotedMessage: { conversation: 'earlier' } })
  assert.deepEqual(detectTrigger({ message: reply, text: 'ok', botIds, matchesName }),
    { reason: 'reply', quotedText: 'earlier', quotedFromBot: true })
  const lidReply = withContext('ok', { stanzaId: 'A1', participant: '99887766@lid', quotedMessage: { conversation: 'x' } })
  assert.equal(detectTrigger({ message: lidReply, text: 'ok', botIds, matchesName }).reason, 'reply')
  const mention = withContext('@15550001111 hi', { mentionedJid: [BOT] })
  assert.equal(detectTrigger({ message: mention, text: '@15550001111 hi', botIds, matchesName }).reason, 'mention')
  assert.equal(detectTrigger({ message: plain('tilly help'), text: 'tilly help', botIds, matchesName }).reason, 'name')
})

test('replies to other people and unrelated mentions are not triggers', () => {
  const matchesName = createNameMatcher(['tilly'])
  const toSomeoneElse = withContext('lol', { stanzaId: 'B2', participant: '19998887777@s.whatsapp.net', quotedMessage: { conversation: 'hi' } })
  assert.equal(detectTrigger({ message: toSomeoneElse, text: 'lol', botIds, matchesName }), null)
  const mentionsOther = withContext('@1999 hi', { mentionedJid: ['19998887777@s.whatsapp.net'] })
  assert.equal(detectTrigger({ message: mentionsOther, text: '@1999 hi', botIds, matchesName }), null)
  assert.equal(detectTrigger({ message: plain('good morning'), text: 'good morning', botIds, matchesName }), null)
})

test('direct chats only answer everything when the option is on', () => {
  const matchesName = createNameMatcher(['tilly'])
  const message = plain('what time is it')
  assert.equal(detectTrigger({ message, text: 'x', botIds, matchesName, isGroup: false }), null)
  assert.equal(detectTrigger({ message, text: 'x', botIds, matchesName, isGroup: false, directChatAlways: true }).reason, 'direct')
  assert.equal(detectTrigger({ message, text: 'x', botIds, matchesName, isGroup: true, directChatAlways: true }), null)
})

test('the bot tag becomes its name instead of a phone number', () => {
  assert.equal(replaceBotMentions('@15550001111 hi', botIds, 'Tilly'), 'Tilly hi')
  assert.equal(replaceBotMentions('@155500011119 hi', botIds, 'Tilly'), '@155500011119 hi')
})

test('history trims in blocks and never edits earlier messages', () => {
  const history = createHistoryStore({ maxTokens: 100, trimToRatio: 0.5 })
  const key = 'c'
  const trims = []
  const seen = []
  for (let i = 0; i < 40; i++) {
    const role = i % 2 === 0 ? 'user' : 'assistant'
    trims.push(history.append(key, role, `${role} message number ${i} `.padEnd(60, '.')).trimmed)
    seen.push(history.messages(key))
  }
  const trimCount = trims.filter(Boolean).length
  assert.ok(trimCount > 0 && trimCount < 15, 'trims happen in occasional blocks, not every turn: ' + trimCount)
  assert.equal(history.messages(key)[0].role, 'user')
  // Between two trims every snapshot is the previous one plus new messages (a stable prefix).
  for (let i = 1; i < seen.length; i++) {
    if (trims[i]) continue
    assert.deepEqual(seen[i].slice(0, seen[i - 1].length), seen[i - 1])
  }
})

test('history expires after the idle time and caps the number of chats', () => {
  let clock = 0
  const history = createHistoryStore({ ttlMs: 1000, maxChats: 2, now: () => clock })
  history.append('a', 'user', 'hi')
  clock = 2000
  assert.deepEqual(history.messages('a'), [])
  history.append('b', 'user', 'one')
  history.append('c', 'user', 'two')
  history.append('d', 'user', 'three')
  assert.deepEqual(history.messages('b'), [])
  assert.equal(history.messages('d').length, 1)
})

test('usage reads the same cache counters as the Cache Lab page', () => {
  assert.deepEqual(normalizeUsage({ prompt_tokens: 100, completion_tokens: 5, prompt_cache_hit_tokens: 64, prompt_cache_miss_tokens: 36 }),
    { hit: 64, miss: 36, input: 100, output: 5 })
  assert.deepEqual(normalizeUsage({ prompt_tokens: 100, completion_tokens: 5, prompt_tokens_details: { cached_tokens: 30 } }),
    { hit: 30, miss: 70, input: 100, output: 5 })
  assert.deepEqual(normalizeUsage(undefined), { hit: 0, miss: 0, input: 0, output: 0 })
})

test('request shape: persona first, thinking off, no tools, capped output', async () => {
  const { service, calls } = serviceWith(['Hi there!'])
  const reply = await service.respond(turn())
  assert.equal(reply, 'Hi there!')
  const { body, url, init } = calls[0]
  assert.equal(url, 'https://api.deepseek.com/chat/completions')
  assert.equal(init.headers.Authorization, 'Bearer sk-test')
  assert.equal(body.model, 'deepseek-flash')
  assert.deepEqual(body.thinking, { type: 'disabled' })
  assert.equal(body.stream, false)
  assert.equal(body.max_tokens, 300)
  assert.equal('tools' in body, false)
  assert.equal(body.messages[0].role, 'system')
  assert.equal(body.messages[0].content, service.persona.text)
  assert.deepEqual(body.messages.slice(1), [{ role: 'user', content: 'hello' }])
})

test('each request starts with exactly the previous request plus the last reply (cacheable prefix)', async () => {
  const { service, calls } = serviceWith(['one', 'two', 'three'])
  await service.respond(turn({ text: 'first' }))
  await service.respond(turn({ text: 'second' }))
  await service.respond(turn({ text: 'third' }))
  const [a, b, c] = calls.map(call => call.body.messages)
  assert.deepEqual(b.slice(0, a.length), a)
  assert.deepEqual(b[a.length], { role: 'assistant', content: 'one' })
  assert.deepEqual(c.slice(0, b.length), b)
  assert.equal(c.at(-1).content, 'third')
  assert.equal(JSON.stringify(a[0]), JSON.stringify(c[0]))
})

test('groups label the speaker and DMs do not', async () => {
  const group = serviceWith(['ok'])
  await group.service.respond(turn({ isGroup: true, speaker: 'Maya', text: '@15550001111 hi' }))
  assert.equal(group.calls[0].body.messages.at(-1).content, 'Maya: Tilly hi')
  const direct = serviceWith(['ok'])
  await direct.service.respond(turn({ isGroup: false, speaker: 'Maya', text: 'hi' }))
  assert.equal(direct.calls[0].body.messages.at(-1).content, 'hi')
})

test('recent group context is supplied as background without replacing the current message', async () => {
  const { service, calls } = serviceWith(['That makes more sense now.'])
  await service.respond(turn({
    isGroup: true,
    speaker: 'Mimi',
    text: 'Dad, you are doing too much',
    recentGroupContext: [
      { speaker: 'Pato', text: 'No dey cry' },
      { speaker: 'Joe', text: 'You are back huh' },
    ],
  }))
  const content = calls[0].body.messages.at(-1).content
  assert.match(content, /recent group context/)
  assert.match(content, /Pato: No dey cry/)
  assert.match(content, /Joe: You are back huh/)
  assert.match(content, /Current message: Dad, you are doing too much/)
})

test('a direct emoji correction is remembered for that person', async () => {
  const { service, calls } = serviceWith(['Okay, I will stop.', 'Got it.'])
  const sender = { personKey: '2348012345678', isGroup: true, speaker: 'Pato', chatLabel: 'Friends' }
  await service.respond(turn({ ...sender, text: 'Stop using 😭' }))
  await service.respond(turn({ ...sender, text: 'Say that again.' }))
  assert.match(calls[1].body.messages.at(-1).content, /does not want the 😭 emoji in replies/)
})

test('the model can stay quiet without leaving a fake turn in history', async () => {
  const { service, calls } = serviceWith(['[[silent]]', 'Hello.'])
  assert.equal(await service.respond(turn({ text: 'nothing to add' })), null)
  assert.equal(await service.respond(turn({ text: 'a new topic' })), 'Hello.')
  assert.deepEqual(calls[1].body.messages.slice(1), [{ role: 'user', content: 'a new topic' }])
})

test('quoted text is included once, and skipped when it is the bot\'s last reply', async () => {
  const { service, calls } = serviceWith(['bot answer one', 'bot answer two'])
  await service.respond(turn({ text: 'what do you think', quotedText: 'a message from someone else' }))
  assert.match(calls[0].body.messages.at(-1).content, /reply context from another member's message: "a message from someone else"/)
  await service.respond(turn({ text: 'and then?', quotedText: 'bot answer one' }))
  assert.equal(calls[1].body.messages.at(-1).content, 'and then?')
})

test('long input and quotes are clipped', async () => {
  const { service, calls } = serviceWith(['ok'], { CHATBOT_MAX_INPUT_CHARS: '100', CHATBOT_MAX_QUOTE_CHARS: '40' })
  await service.respond(turn({ text: 'x'.repeat(5000), quotedText: 'q'.repeat(500) }))
  const content = calls[0].body.messages.at(-1).content
  assert.ok(content.length < 220, 'clipped: ' + content.length)
  assert.ok(content.includes('…'))
})

test('a failed request leaves no dangling user turn and reports an error', async () => {
  const { service, calls } = serviceWith([503, 'recovered'])
  await assert.rejects(service.respond(turn({ text: 'will fail' })), error => error.status === 503)
  assert.equal(await service.respond(turn({ text: 'retry' })), 'recovered')
  assert.deepEqual(calls[1].body.messages.slice(1), [{ role: 'user', content: 'retry' }])
  assert.equal(service.stats().failures, 1)
})

test('network errors never leak the API key', async () => {
  const { service } = serviceWith([new Error('connect failed for Bearer sk-test')])
  await assert.rejects(service.respond(turn()), error => !String(error.message).includes('sk-test'))
})

test('turns for one chat run in order, and different chats do not wait for each other', async () => {
  const order = []
  const release = []
  const fetchImpl = async (url, init) => {
    const content = JSON.parse(init.body).messages.at(-1).content
    order.push('start:' + content)
    await new Promise(resolve => release.push(resolve))
    order.push('end:' + content)
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 're:' + content } }], usage: {} }) }
  }
  const service = createChatbotService({ env: { DEEPSEEK_API_KEY: 'k' }, fetchImpl })
  const a1 = service.respond(turn({ chatKey: 'A', text: 'a1' }))
  const a2 = service.respond(turn({ chatKey: 'A', text: 'a2' }))
  const b1 = service.respond(turn({ chatKey: 'B', text: 'b1' }))
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.deepEqual(order.filter(item => item.startsWith('start')).sort(), ['start:a1', 'start:b1'])
  release.shift()(); release.shift()()
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.ok(order.includes('start:a2'))
  release.shift()()
  assert.deepEqual(await Promise.all([a1, a2, b1]), ['re:a1', 're:a2', 're:b1'])
})

test('the hourly limit stops runaway spending in a chat', async () => {
  const { service, calls } = serviceWith(['ok'], { CHATBOT_MAX_REQUESTS_PER_CHAT_HOUR: '2' })
  assert.equal(await service.respond(turn()), 'ok')
  assert.equal(await service.respond(turn()), 'ok')
  assert.equal(await service.respond(turn()), null)
  assert.equal(calls.length, 2)
  assert.equal(await service.respond(turn({ chatKey: 'other' })), 'ok')
})

test('stats track cache hits across requests', async () => {
  const { service } = serviceWith(['a', 'b'])
  await service.respond(turn())
  await service.respond(turn())
  const stats = service.stats()
  assert.equal(stats.requests, 2)
  assert.equal(stats.hit, 80)
  assert.equal(stats.miss, 120)
  assert.equal(stats.hitRate, 0.4)
})

test('without an API key, or when switched off, the chatbot does nothing', async () => {
  const noKey = createChatbotService({ env: {}, fetchImpl: fakeFetch(['x']) })
  assert.equal(noKey.enabled, false)
  assert.equal(noKey.detect({ message: plain('tilly hi'), text: 'tilly hi', botIds, isGroup: false }), null)
  assert.equal(await noKey.respond(turn()), null)
  const off = createChatbotService({ env: { DEEPSEEK_API_KEY: 'k', CHATBOT_ENABLED: 'false' }, fetchImpl: fakeFetch(['x']) })
  assert.equal(off.enabled, false)
})

test('custom names and a persona file are honoured', () => {
  const service = createChatbotService({
    env: { DEEPSEEK_API_KEY: 'k', CHATBOT_NAMES: 'Mox, moxie', CHATBOT_PERSONA_FILE: '/x' },
    fetchImpl: fakeFetch(['x']),
  })
  assert.equal(service.displayName, 'Mox')
  assert.equal(service.detect({ message: plain('hey MOXIE'), text: 'hey MOXIE', botIds, isGroup: true }).reason, 'name')
  assert.equal(service.detect({ message: plain('hey tilly'), text: 'hey tilly', botIds, isGroup: true }), null)
})

test('the client builds its settings from the environment', () => {
  const client = createDeepseekClient({
    env: { DEEPSEEK_API_KEY: 'k', DEEPSEEK_MODEL: 'deepseek-v4-pro', DEEPSEEK_THINKING: 'enabled', DEEPSEEK_MAX_TOKENS: '99999' },
    fetchImpl: fakeFetch(['x']),
  })
  assert.equal(client.config.model, 'deepseek-v4-pro')
  assert.equal(client.config.thinking, 'enabled')
  assert.equal(client.config.maxTokens, 16384)
})
