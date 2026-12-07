import { prepareVoiceNote } from '../media/voice-note.js'

// "Tilly, say it" -> a WhatsApp voice note. Text-to-speech is DeepSeek's own (POST /v1/tools/tts, same
// DEEPSEEK_API_KEY as the chatbot). It returns WAV; FFmpeg (already required for voice notes) turns it
// into the Ogg/Opus WhatsApp expects. DeepSeek voices: "stella" (female, default) and "tide" (male).
// Languages: English, Chinese, Cantonese, Japanese, Korean, Malay, Arabic, Indonesian, Thai, Vietnamese.
const DEFAULT_URL = 'https://api.deepseek.com/v1/tools/tts'
const VOICES = new Set(['stella', 'tide'])

const flag = (value, fallback) => {
  const raw = String(value ?? '').trim().toLowerCase()
  if (!raw) return fallback
  return !['0', 'false', 'off', 'no'].includes(raw)
}
const whole = (value, min, max, fallback) => {
  const number = Math.floor(Number(value))
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback
}
const failure = (status, message) => Object.assign(new Error(message), { status })

// Punctuation never matters: "Tilly, say it!" and "tilly say it" read the same.
const normalize = text => String(text || '').toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, ' ').replace(/\s+/g, ' ').trim()
const SAY_IT = /\b(?:(?:say|read|speak|voice)\s+(?:it|that|this)(?:\s+out)?|read\s+(?:(?:it|that|this)\s+)?out(?:\s+loud)?|(?:as|in|into)\s+(?:a\s+)?(?:voice\s*(?:note|message)|vn))\b/

/** True for a short "say it" / "read that out" / "send it as a voice note" request. */
export function wantsSpeech(text) {
  const value = normalize(text)
  if (!value) return false
  return SAY_IT.test(value) && value.split(' ').length <= 9
}

// Text that reads well aloud: no links, markdown or stray symbols (DeepSeek also strips markdown itself).
export function speakableText(text, maxChars = 1500) {
  const value = String(text || '')
    .replace(/https?:\/\/\S+/g, 'link')
    .replace(/[*_~`#>]+/g, '')
    .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
  return value.length > maxChars ? value.slice(0, maxChars - 1).replace(/\s+\S*$/, '') + '…' : value
}

// A streamed WAV cut off midway is a failed synthesis, not a short clip.
function checkWav(buffer) {
  if (buffer.length < 1000 || buffer.subarray(0, 4).toString() !== 'RIFF') throw failure(502, 'The voice service returned no audio.')
  const declared = buffer.readUInt32LE(4)
  if (declared !== 0 && declared !== 0xffffffff && buffer.length < declared + 8) throw failure(502, 'The voice service cut the audio off.')
}

export function createSpeaker({
  env = process.env,
  fetchImpl = globalThis.fetch,
  convert = prepareVoiceNote,
} = {}) {
  const apiKey = String(env.DEEPSEEK_API_KEY || '').trim()
  const voice = VOICES.has(String(env.CHATBOT_TTS_VOICE || '').trim().toLowerCase())
    ? String(env.CHATBOT_TTS_VOICE).trim().toLowerCase() : 'stella'
  const config = {
    url: String(env.DEEPSEEK_TTS_URL || DEFAULT_URL).trim() || DEFAULT_URL,
    voice,
    maxChars: whole(env.CHATBOT_TTS_MAX_CHARS, 50, 6000, 1500),
    timeoutMs: whole(env.CHATBOT_TTS_TIMEOUT_MS, 5000, 120000, 60000),
  }
  const available = flag(env.CHATBOT_TTS, true) && Boolean(apiKey) && typeof fetchImpl === 'function'

  /** Returns { buffer, mimeType } ready to send as a WhatsApp voice note (ptt). */
  async function speak(text, { signal } = {}) {
    if (!available) throw failure(503, 'Voice replies are not configured.')
    const clean = speakableText(text, config.maxChars)
    if (!clean) throw failure(400, 'There is nothing to say.')
    const timeout = AbortSignal.timeout(config.timeoutMs)
    let response
    try {
      response = await fetchImpl(config.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + apiKey },
        body: JSON.stringify({ text: clean, voice_id: config.voice, format: 'wav', filter_markdown: true }),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      })
    } catch {
      throw failure(timeout.aborted ? 504 : 503, 'The voice service could not be reached.')
    }
    if (!response.ok) {
      if (response.status === 400) throw failure(422, 'The voice service would not read that text.')
      throw failure(response.status === 429 ? 429 : 503, 'The voice service returned HTTP ' + response.status)
    }
    const wav = Buffer.from(await response.arrayBuffer())
    checkWav(wav)
    return convert(wav, { mimeType: 'audio/wav' })
  }

  return { available, config, speak }
}
