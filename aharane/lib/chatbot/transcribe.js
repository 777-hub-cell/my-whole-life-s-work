// Voice-note transcription.
//
// Primary: DeepSeek's own speech-to-text (POST /v1/tools/asr), using the same DEEPSEEK_API_KEY as the
// chatbot. It takes Ogg Opus (which is what WhatsApp voice notes are) and 16-bit PCM WAV, up to
// 120 seconds and 8 MiB, with the language detected automatically.
// Backup: Groq Whisper (OpenAI-compatible), used only if a Groq key is set and DeepSeek can't take the
// audio (longer than 120 s, another format) or fails. Audio is sent only when someone addresses the bot.
const DEEPSEEK_URL = 'https://api.deepseek.com/v1/tools/asr'
const DEEPSEEK_MAX_BYTES = 8 * 1024 * 1024
const DEEPSEEK_MAX_SECONDS = 120
const GROQ_URL = 'https://api.groq.com/openai/v1/audio/transcriptions'
const GROQ_MODEL = 'whisper-large-v3-turbo'
const GROQ_MAX_BYTES = 24 * 1024 * 1024

const flag = (value, fallback) => {
  const raw = String(value ?? '').trim().toLowerCase()
  if (!raw) return fallback
  return !['0', 'false', 'off', 'no'].includes(raw)
}
const splitValues = value => String(value || '').split(/[\s,;]+/).map(item => item.trim()).filter(Boolean)

function failure(status, message) {
  return Object.assign(new Error(message), { status })
}

// WhatsApp voice notes are Ogg/Opus; other audio keeps its own container.
export function audioFileName(mimetype) {
  const mime = String(mimetype || '').toLowerCase()
  if (mime.includes('ogg') || mime.includes('opus')) return 'voice.ogg'
  if (mime.includes('mpeg') || mime.includes('mp3')) return 'voice.mp3'
  if (mime.includes('mp4') || mime.includes('m4a') || mime.includes('aac')) return 'voice.m4a'
  if (mime.includes('webm')) return 'voice.webm'
  if (mime.includes('wav')) return 'voice.wav'
  if (mime.includes('flac')) return 'voice.flac'
  return 'voice.ogg'
}

const deepseekAccepts = mimetype => /ogg|opus|wav/i.test(String(mimetype || ''))

export function createTranscriber({ env = process.env, fetchImpl = globalThis.fetch } = {}) {
  const enabled = flag(env.CHATBOT_VOICE, true) && typeof fetchImpl === 'function'
  const timeoutMs = Math.min(120000, Math.max(5000, Number(env.CHATBOT_STT_TIMEOUT_MS) || 45000))
  const deepseekKey = String(env.DEEPSEEK_API_KEY || '').trim()
  const groqKeys = [...new Set([String(env.GROQ_API_KEY || '').trim(), ...splitValues(env.GROQ_API_KEYS)].filter(Boolean))]
  const groqModel = String(env.CHATBOT_STT_MODEL || GROQ_MODEL).trim() || GROQ_MODEL
  // Empty = auto-detect. Only used by Groq; DeepSeek always detects the language itself.
  const groqLanguage = String(env.CHATBOT_STT_LANGUAGE || '').trim().toLowerCase()
  const groqCooling = new Map()
  let groqCursor = 0

  function request(url, headers, form, signal) {
    const timeout = AbortSignal.timeout(timeoutMs)
    return fetchImpl(url, {
      method: 'POST',
      headers,
      body: form,
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    }).catch(() => { throw failure(timeout.aborted ? 504 : 503, 'The transcription provider could not be reached.') })
  }

  async function viaDeepseek({ buffer, mimetype, signal }) {
    const form = new FormData()
    form.append('file', new Blob([buffer], { type: String(mimetype).split(';')[0] || 'audio/ogg' }), audioFileName(mimetype))
    const response = await request(String(env.DEEPSEEK_ASR_URL || DEEPSEEK_URL).trim() || DEEPSEEK_URL,
      { authorization: 'Bearer ' + deepseekKey }, form, signal)
    if (!response.ok) throw failure(response.status, 'DeepSeek transcription returned HTTP ' + response.status)
    let data = null
    try { data = await response.json() } catch { /* handled below */ }
    return String(data?.text ?? '').replace(/\s+/g, ' ').trim()
  }

  async function viaGroq({ buffer, mimetype, signal }) {
    let lastStatus = 503
    for (let attempt = 0; attempt < groqKeys.length; attempt += 1) {
      const index = (groqCursor + attempt) % groqKeys.length
      if ((groqCooling.get(index) || 0) > Date.now()) continue
      const form = new FormData()
      form.append('file', new Blob([buffer], { type: String(mimetype).split(';')[0] || 'audio/ogg' }), audioFileName(mimetype))
      form.append('model', groqModel)
      form.append('response_format', 'json')
      form.append('temperature', '0')
      if (groqLanguage) form.append('language', groqLanguage)
      let response
      try {
        response = await request(String(env.CHATBOT_STT_URL || GROQ_URL).trim() || GROQ_URL,
          { authorization: 'Bearer ' + groqKeys[index] }, form, signal)
      } catch (error) {
        lastStatus = error.status || 503
        continue
      }
      if (!response.ok) {
        lastStatus = response.status
        if (response.status === 429) groqCooling.set(index, Date.now() + 60_000)
        continue
      }
      groqCursor = (index + 1) % groqKeys.length
      let data = null
      try { data = await response.json() } catch { /* handled below */ }
      return String(data?.text ?? '').replace(/\s+/g, ' ').trim()
    }
    throw failure(lastStatus, 'Groq transcription returned HTTP ' + lastStatus)
  }

  // auto = DeepSeek first, Groq as backup. "deepseek" or "groq" use only that one.
  const preference = String(env.CHATBOT_STT_PROVIDER || 'auto').trim().toLowerCase()
  const providers = []
  if (deepseekKey && preference !== 'groq') {
    providers.push({ name: 'deepseek', maxSeconds: DEEPSEEK_MAX_SECONDS, maxBytes: DEEPSEEK_MAX_BYTES, accepts: deepseekAccepts, run: viaDeepseek })
  }
  if (groqKeys.length && preference !== 'deepseek') {
    providers.push({ name: 'groq', maxSeconds: Infinity, maxBytes: GROQ_MAX_BYTES, accepts: () => true, run: viaGroq })
  }
  if (preference === 'groq') providers.reverse()

  const available = enabled && providers.length > 0
  // Longest voice note any configured provider can take (so oversized notes are refused before download).
  const maxSeconds = providers.length ? Math.max(...providers.map(provider => provider.maxSeconds)) : 0

  async function transcribe({ buffer, mimetype = 'audio/ogg', seconds = 0, signal } = {}) {
    if (!available) throw failure(503, 'Voice transcription is not configured.')
    if (!Buffer.isBuffer(buffer) || !buffer.length) throw failure(400, 'There is no audio to transcribe.')
    const usable = providers.filter(provider => provider.accepts(mimetype))
    if (!usable.length) throw failure(415, 'That audio format is not supported.')
    const fits = usable.filter(provider => buffer.length <= provider.maxBytes && !(seconds > provider.maxSeconds))
    if (!fits.length) throw failure(413, 'That voice note is too long or too large.')
    let last = null
    for (const provider of fits) {
      try {
        return await provider.run({ buffer, mimetype, signal })
      } catch (error) {
        last = error
      }
    }
    if (last?.status === 401 || last?.status === 403) throw failure(503, 'The transcription key was rejected.')
    if (last?.status === 429) throw failure(429, 'The transcription provider is rate-limiting requests.')
    throw failure(503, 'The transcription provider is unavailable.')
  }

  return {
    available,
    maxSeconds,
    providers: providers.map(provider => provider.name),
    config: { preference, timeoutMs, groqModel },
    transcribe,
  }
}
