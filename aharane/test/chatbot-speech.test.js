import test from 'node:test'
import assert from 'node:assert/strict'
import { createChatbotService } from '../lib/chatbot/chatbot-service.js'
import { createSpeaker, speakableText, wantsSpeech } from '../lib/chatbot/speech.js'

function wavBytes(size = 4000, declared) {
  const buffer = Buffer.alloc(size)
  buffer.write('RIFF', 0)
  buffer.writeUInt32LE(declared ?? size - 8, 4)
  buffer.write('WAVEfmt ', 8)
  return buffer
}
const okFetch = (calls = []) => Object.assign(async (url, init) => {
  calls.push({ url, init, body: JSON.parse(init.body) })
  return { ok: true, status: 200, arrayBuffer: async () => wavBytes().buffer.slice(0) }
}, { calls })
const fakeConvert = async (buffer, options) => ({ buffer: Buffer.concat([Buffer.from('OggS'), buffer.subarray(0, 8)]), mimeType: 'audio/ogg; codecs=opus', options })

test('"say it" requests are recognised whatever the punctuation, and ordinary chat is not', () => {
  for (const text of ['Tilly, say it', 'tilly say it', 'Hey Tilly! say it', 'tilly, say that out loud', 'Tilly - read this out', 'tilly can you say it again',
    'tilly send that as a voice note', 'tilly, say it in a voice note pls', 'Tilly...say it!!']) {
    assert.equal(wantsSpeech(text), true, text)
  }
  for (const text of ['tilly how are you', 'tilly what did she say', 'say it', '', 'tilly I want to say it was great but the weather was awful and we left early']) {
    assert.equal(wantsSpeech(text), text === 'say it', text)
  }
})

test('text is cleaned for speech: no links, no markdown, clipped on a word boundary', () => {
  assert.equal(speakableText('*Hello* see https://example.com/a?b=1 now'), 'Hello see link now')
  const long = speakableText('word '.repeat(1000), 100)
  assert.ok(long.length <= 101 && long.endsWith('…'))
})

test('speak() calls DeepSeek TTS and returns a WhatsApp-ready voice note', async () => {
  const fetchImpl = okFetch()
  const speaker = createSpeaker({ env: { DEEPSEEK_API_KEY: 'dk', CHATBOT_TTS_VOICE: 'TIDE' }, fetchImpl, convert: fakeConvert })
  assert.equal(speaker.available, true)
  const note = await speaker.speak('Hello **there**')
  assert.equal(fetchImpl.calls[0].url, 'https://api.deepseek.com/v1/tools/tts')
  assert.equal(fetchImpl.calls[0].init.headers.authorization, 'Bearer dk')
  assert.deepEqual(fetchImpl.calls[0].body, { text: 'Hello there', voice_id: 'tide', format: 'wav', filter_markdown: true })
  assert.equal(note.mimeType, 'audio/ogg; codecs=opus')
  assert.equal(note.options.mimeType, 'audio/wav')
  assert.equal(note.buffer.subarray(0, 4).toString(), 'OggS')
})

test('speak() treats a cut-off, empty or refused response as a failure', async () => {
  const make = fetchImpl => createSpeaker({ env: { DEEPSEEK_API_KEY: 'dk' }, fetchImpl, convert: fakeConvert })
  const cut = async () => ({ ok: true, status: 200, arrayBuffer: async () => wavBytes(4000, 999999).buffer.slice(0) })
  await assert.rejects(make(cut).speak('hi'), /cut the audio off/)
  const empty = async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(10) })
  await assert.rejects(make(empty).speak('hi'), /no audio/)
  const refused = async () => ({ ok: false, status: 400 })
  await assert.rejects(make(refused).speak('hi'), error => error.status === 422)
  const busy = async () => ({ ok: false, status: 503 })
  await assert.rejects(make(busy).speak('hi'), error => error.status === 503)
  await assert.rejects(make(okFetch()).speak('   '), error => error.status === 400)
})

test('voice replies need a DeepSeek key and can be switched off; an unknown voice falls back to stella', () => {
  assert.equal(createSpeaker({ env: {}, fetchImpl: okFetch() }).available, false)
  assert.equal(createSpeaker({ env: { DEEPSEEK_API_KEY: 'k', CHATBOT_TTS: 'off' }, fetchImpl: okFetch() }).available, false)
  assert.equal(createSpeaker({ env: { DEEPSEEK_API_KEY: 'k', CHATBOT_TTS_VOICE: 'robot' }, fetchImpl: okFetch() }).config.voice, 'stella')
})

test('the chatbot exposes its last reply per chat, for "say it"', async () => {
  const bot = createChatbotService({
    env: { DEEPSEEK_API_KEY: 'k', CHATBOT_MEMORY: 'false' },
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'Hi Ada!' } }], usage: {} }) }),
  })
  assert.equal(bot.lastReply('public:dm-1'), '')
  await bot.respond({ chatKey: 'public:dm-1', reason: 'name', speaker: 'Ada', personKey: '1', isGroup: false, text: 'tilly hi', quotedText: '', botIds: [] })
  assert.equal(bot.lastReply('public:dm-1'), 'Hi Ada!')
  assert.equal(bot.lastReply('public:other'), '')
})
