import test from 'node:test'
import assert from 'node:assert/strict'
import { createChatbotService } from '../lib/chatbot/chatbot-service.js'
import { createTranscriber, audioFileName } from '../lib/chatbot/transcribe.js'
import { createMediaInput, findBotMedia, wantsTranscriptOnly } from '../lib/chatbot/media-input.js'

const BOT = ['15550001111@s.whatsapp.net']
const JPEG = Buffer.from('fake-jpeg-bytes')
const OGG = Buffer.from('fake-ogg-bytes')

const image = (extra = {}) => ({ imageMessage: { mimetype: 'image/jpeg', fileLength: JPEG.length, ...extra } })
const voice = (extra = {}) => ({ audioMessage: { mimetype: 'audio/ogg; codecs=opus', ptt: true, seconds: 8, fileLength: OGG.length, ...extra } })
const msg = (content, id = 'M1') => ({ key: { remoteJid: '2348011111111@s.whatsapp.net', id }, message: content })
const replyingTo = (quotedContent, text = 'tilly transcribe') => msg({
  extendedTextMessage: {
    text,
    contextInfo: { stanzaId: 'Q1', participant: '2348022222222@s.whatsapp.net', quotedMessage: quotedContent },
  },
}, 'M2')

function deepseekFetch(reply = 'It is a cat.', calls = []) {
  const impl = async (url, init) => {
    calls.push(JSON.parse(init.body))
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: reply } }], usage: { prompt_tokens: 40, completion_tokens: 6 } }) }
  }
  impl.calls = calls
  return impl
}
const bot = (fetchImpl, env = {}) => createChatbotService({ env: { DEEPSEEK_API_KEY: 'k', CHATBOT_MEMORY: 'false', ...env }, fetchImpl })
const turn = (extra = {}) => ({ chatKey: 'public:dm-1', reason: 'name', speaker: 'Ada', personKey: '2348011111111', isGroup: false, text: 'tilly what is this?', quotedText: '', botIds: BOT, ...extra })

// ---------- photos ----------
test('a photo is attached to this request only; history keeps a text marker, never the image', async () => {
  const fetchImpl = deepseekFetch()
  const service = bot(fetchImpl)
  await service.respond(turn({ images: [{ mime: 'image/png', base64: 'QUJD' }] }))
  const last = fetchImpl.calls[0].messages.at(-1)
  assert.equal(last.role, 'user')
  assert.ok(Array.isArray(last.content))
  assert.match(last.content[0].text, /\[sent a photo\].*what is this/)
  assert.equal(last.content[1].type, 'image_url')
  assert.equal(last.content[1].image_url.url, 'data:image/png;base64,QUJD')

  await service.respond(turn({ text: 'tilly and the colour?' }))
  const second = fetchImpl.calls[1].messages
  assert.ok(second.every(m => typeof m.content === 'string'), 'no image parts resent')
  assert.ok(second.some(m => m.content.includes('[sent a photo]')))
  assert.ok(!JSON.stringify(second).includes('QUJD'))
})

test('photo turns use the vision model and the media token cap; plain turns do not', async () => {
  const fetchImpl = deepseekFetch()
  const service = bot(fetchImpl, { DEEPSEEK_VISION_MODEL: 'vision-x', CHATBOT_MEDIA_MAX_TOKENS: '900', DEEPSEEK_IMAGE_DETAIL: 'low' })
  await service.respond(turn({ images: [{ mime: 'image/jpeg', base64: 'QUJD' }] }))
  assert.equal(fetchImpl.calls[0].model, 'vision-x')
  assert.equal(fetchImpl.calls[0].max_tokens, 900)
  assert.equal(fetchImpl.calls[0].messages.at(-1).content[1].image_url.detail, 'low')
  await service.respond(turn({ chatKey: 'public:dm-2' }))
  assert.equal(fetchImpl.calls[1].model, 'deepseek-flash')
  assert.equal(fetchImpl.calls[1].max_tokens, 300)
})

test('a failed photo request leaves no half-turn in history', async () => {
  const service = createChatbotService({
    env: { DEEPSEEK_API_KEY: 'k', CHATBOT_MEMORY: 'false' },
    fetchImpl: async () => ({ ok: false, status: 400, json: async () => ({}) }),
  })
  await assert.rejects(service.respond(turn({ images: [{ mime: 'image/jpeg', base64: 'QUJD' }] })))
  const ok = deepseekFetch()
  const fresh = bot(ok)
  await fresh.respond(turn())
  assert.equal(ok.calls[0].messages.filter(m => m.role === 'user').length, 1)
})

// ---------- voice notes ----------
test('a voice transcript reaches the model as text in the turn and in history', async () => {
  const fetchImpl = deepseekFetch('Sure, 5pm works.')
  const service = bot(fetchImpl)
  const reply = await service.respond(turn({ text: 'tilly can I make this?', voiceText: 'are you free at five today' }))
  assert.equal(reply, 'Sure, 5pm works.')
  const last = fetchImpl.calls[0].messages.at(-1)
  assert.equal(typeof last.content, 'string')
  assert.match(last.content, /\[voice note: "are you free at five today"\]/)
  assert.equal(fetchImpl.calls[0].model, 'deepseek-flash')
})

test('a voice note with no typed text still produces a turn (DM or reply-to-bot)', async () => {
  const fetchImpl = deepseekFetch('Got it.')
  const service = bot(fetchImpl)
  assert.equal(await service.respond(turn({ text: '', voiceText: 'hello there' })), 'Got it.')
  const detected = service.detect({
    message: replyingTo({ conversation: 'x' }, ''),
    text: '', botIds: BOT, isGroup: false, hasMedia: true,
  })
  assert.equal(detected, null, 'reply to someone else with no name is not addressed to the bot')
  assert.equal(service.detect({ message: msg({}), text: '', botIds: BOT, isGroup: false, hasMedia: false }), null)
})

test('media rules are added to the persona once, and can be switched off', () => {
  const on = bot(deepseekFetch())
  assert.match(on.persona.text, /PHOTOS AND VOICE NOTES/)
  const off = bot(deepseekFetch(), { CHATBOT_VISION: 'off', CHATBOT_VOICE: 'off' })
  assert.doesNotMatch(off.persona.text, /PHOTOS AND VOICE NOTES/)
  assert.equal(off.mediaEnabled, false)
})

test('transcribe requests are recognised; longer asks go to the model', () => {
  for (const text of ['tilly transcribe', 'tilly transcribe this vn pls', 'what did he say', 'speech to text', 'type it out']) {
    assert.equal(wantsTranscriptOnly(text), true, text)
  }
  assert.equal(wantsTranscriptOnly('tilly transcribe this and translate it into french for my mum please'), false)
  assert.equal(wantsTranscriptOnly('tilly summarise this'), false)
})

// ---------- transcriber ----------
test('the transcriber posts multipart audio to Whisper and returns clean text', async () => {
  let seen
  const transcriber = createTranscriber({
    env: { GROQ_API_KEY: 'gk' },
    fetchImpl: async (url, init) => {
      seen = { url, init }
      return { ok: true, status: 200, json: async () => ({ text: '  hello \n there ' }) }
    },
  })
  assert.equal(transcriber.available, true)
  const text = await transcriber.transcribe({ buffer: OGG, mimetype: 'audio/ogg; codecs=opus' })
  assert.equal(text, 'hello there')
  assert.match(seen.url, /audio\/transcriptions$/)
  assert.equal(seen.init.headers.authorization, 'Bearer gk')
  assert.ok(seen.init.body instanceof FormData)
  assert.equal(seen.init.body.get('model'), 'whisper-large-v3-turbo')
  assert.equal(seen.init.body.get('file').name, 'voice.ogg')
  assert.equal(audioFileName('audio/mpeg'), 'voice.mp3')
})

test('the transcriber rotates to the next key on a rate limit and reports a rejected key', async () => {
  const used = []
  const rotating = createTranscriber({
    env: { GROQ_API_KEYS: 'a b' },
    fetchImpl: async (url, init) => {
      used.push(init.headers.authorization)
      return used.length === 1
        ? { ok: false, status: 429, json: async () => ({}) }
        : { ok: true, status: 200, json: async () => ({ text: 'ok' }) }
    },
  })
  assert.equal(await rotating.transcribe({ buffer: OGG }), 'ok')
  assert.deepEqual(used, ['Bearer a', 'Bearer b'])

  const rejected = createTranscriber({ env: { GROQ_API_KEY: 'bad' }, fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({}) }) })
  await assert.rejects(rejected.transcribe({ buffer: OGG }), /rejected/)
  assert.equal(createTranscriber({ env: {} }).available, false)
  assert.equal(createTranscriber({ env: { GROQ_API_KEY: 'k', CHATBOT_VOICE: 'off' } }).available, false)
})

test('DeepSeek ASR is tried first: multipart `file` to /v1/tools/asr with the DeepSeek key', async () => {
  const seen = []
  const transcriber = createTranscriber({
    env: { DEEPSEEK_API_KEY: 'dk', GROQ_API_KEY: 'gk' },
    fetchImpl: async (url, init) => {
      seen.push({ url, init })
      return { ok: true, status: 200, json: async () => ({ request_id: 'r', text: ' are you   free ', duration_ms: 3000 }) }
    },
  })
  assert.deepEqual(transcriber.providers, ['deepseek', 'groq'])
  assert.equal(await transcriber.transcribe({ buffer: OGG, mimetype: 'audio/ogg; codecs=opus', seconds: 8 }), 'are you free')
  assert.equal(seen.length, 1)
  assert.equal(seen[0].url, 'https://api.deepseek.com/v1/tools/asr')
  assert.equal(seen[0].init.headers.authorization, 'Bearer dk')
  assert.equal(seen[0].init.body.get('file').name, 'voice.ogg')
})

test('Groq is the backup: used when DeepSeek fails, when the note is over 120 s, or the format is not Ogg/WAV', async () => {
  const hits = []
  const make = deepseekStatus => createTranscriber({
    env: { DEEPSEEK_API_KEY: 'dk', GROQ_API_KEY: 'gk' },
    fetchImpl: async url => {
      hits.push(url)
      if (url.includes('deepseek')) return { ok: deepseekStatus === 200, status: deepseekStatus, json: async () => ({ text: 'from deepseek' }) }
      return { ok: true, status: 200, json: async () => ({ text: 'from groq' }) }
    },
  })
  assert.equal(await make(503).transcribe({ buffer: OGG, mimetype: 'audio/ogg', seconds: 30 }), 'from groq')
  assert.equal(hits.length, 2)

  hits.length = 0
  assert.equal(await make(200).transcribe({ buffer: OGG, mimetype: 'audio/ogg', seconds: 200 }), 'from groq')
  assert.equal(hits.length, 1)
  assert.ok(hits[0].includes('groq'))

  hits.length = 0
  assert.equal(await make(200).transcribe({ buffer: OGG, mimetype: 'audio/mp4', seconds: 20 }), 'from groq')
  assert.ok(hits[0].includes('groq'))
})

test('with only a DeepSeek key, long or unsupported audio is refused clearly', async () => {
  const transcriber = createTranscriber({
    env: { DEEPSEEK_API_KEY: 'dk' },
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ text: 'x' }) }),
  })
  assert.deepEqual(transcriber.providers, ['deepseek'])
  assert.equal(transcriber.maxSeconds, 120)
  await assert.rejects(transcriber.transcribe({ buffer: OGG, mimetype: 'audio/ogg', seconds: 150 }), error => error.status === 413)
  await assert.rejects(transcriber.transcribe({ buffer: OGG, mimetype: 'audio/mp4', seconds: 10 }), error => error.status === 415)
  const input = createMediaInput({ env: {}, transcriber, download: async () => OGG })
  const note = await input.prepare({ message: msg(voice({ seconds: 150 })), sock: {} })
  assert.match(note.notice, /too long.*2 min/)
})

test('CHATBOT_STT_PROVIDER=groq skips DeepSeek even when both keys exist', () => {
  const transcriber = createTranscriber({ env: { DEEPSEEK_API_KEY: 'dk', GROQ_API_KEY: 'gk', CHATBOT_STT_PROVIDER: 'groq' }, fetchImpl: async () => ({}) })
  assert.deepEqual(transcriber.providers, ['groq'])
})

// ---------- finding and preparing media ----------
test('media is found in the message itself first, then in the message it replies to', () => {
  assert.equal(findBotMedia(msg(image())).kind, 'image')
  assert.equal(findBotMedia(msg(image())).source, 'message')
  const quoted = findBotMedia(replyingTo(voice()))
  assert.equal(quoted.kind, 'audio')
  assert.equal(quoted.source, 'quoted')
  assert.equal(quoted.target.key.id, 'Q1')
  assert.equal(findBotMedia(msg({ conversation: 'hi' })), null)
  assert.equal(findBotMedia(msg({ stickerMessage: { mimetype: 'image/webp' } })), null)
  assert.ok(findBotMedia(msg(image({ viewOnce: true }))).refused)
})

test('prepare downloads a photo to base64 and transcribes a voice note', async () => {
  const transcriber = { available: true, transcribe: async ({ buffer }) => (buffer.equals(OGG) ? 'meet at six' : '') }
  const download = async target => (target.message.audioMessage ? OGG : JPEG)
  const input = createMediaInput({ env: {}, transcriber, download })

  const photo = await input.prepare({ message: msg(image()), sock: {} })
  assert.deepEqual(photo.images, [{ mime: 'image/jpeg', base64: JPEG.toString('base64') }])
  assert.equal(photo.notice, '')

  const note = await input.prepare({ message: replyingTo(voice()), sock: {} })
  assert.equal(note.voiceText, 'meet at six')
  assert.deepEqual(note.images, [])
  assert.equal(input.hasMedia(replyingTo(voice())), true)
  assert.equal(input.hasMedia(msg({ conversation: 'hi' })), false)
})

test('prepare refuses oversized, over-long, unsupported and failed media with a plain notice', async () => {
  const transcriber = { available: true, transcribe: async () => { throw new Error('boom') } }
  const ok = async () => OGG
  const input = createMediaInput({ env: { CHATBOT_MAX_VOICE_SECONDS: '10', CHATBOT_MAX_IMAGE_BYTES: '20000' }, transcriber, download: ok })

  assert.match((await input.prepare({ message: msg(voice({ seconds: 60 })), sock: {} })).notice, /too long/)
  assert.match((await input.prepare({ message: msg(image({ fileLength: 5_000_000 })), sock: {} })).notice, /too large/)
  assert.match((await input.prepare({ message: msg(image({ mimetype: 'image/heic' })), sock: {} })).notice, /format/)
  assert.match((await input.prepare({ message: msg(image({ viewOnce: true })), sock: {} })).notice, /view-once/)
  assert.match((await input.prepare({ message: msg(voice()), sock: {} })).notice, /couldn’t transcribe/)

  const failing = createMediaInput({ env: {}, transcriber, download: async () => { throw new Error('cdn down') } })
  assert.match((await failing.prepare({ message: msg(image()), sock: {} })).notice, /couldn’t download/)

  const silent = createMediaInput({ env: {}, transcriber: { available: true, transcribe: async () => '' }, download: ok })
  assert.match((await silent.prepare({ message: msg(voice()), sock: {} })).notice, /any speech/)

  const noStt = createMediaInput({ env: {}, transcriber: { available: false }, download: ok })
  assert.equal(noStt.hasMedia(msg(voice())), false)
  const noVision = createMediaInput({ env: { CHATBOT_VISION: 'off' }, transcriber, download: ok })
  assert.equal(noVision.hasMedia(msg(image())), false)
})
