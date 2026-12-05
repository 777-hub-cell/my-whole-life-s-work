import { contextInfo, messageMedia, quotedMessage } from '../whatsapp/messages.js'
import { classifyMessageMedia, downloadMediaWithSocketHost } from '../sticker/media-conversion.js'

// Photos and voice notes the chatbot can use. Looks at the message itself first, then at the message
// being replied to, so "tilly transcribe this" works as a reply to someone else's voice note.
// Nothing is stored: media is downloaded into memory for one request and dropped.

const IMAGE_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif'])
const silentLogger = { trace() {}, debug() {}, info() {}, warn() {}, error() {} }

const flag = (value, fallback) => {
  const raw = String(value ?? '').trim().toLowerCase()
  if (!raw) return fallback
  return !['0', 'false', 'off', 'no'].includes(raw)
}
const whole = (value, min, max, fallback) => {
  const number = Math.floor(Number(value))
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback
}
function numberValue(value) {
  if (typeof value === 'number') return value
  if (typeof value === 'bigint') return Number(value)
  if (value && typeof value.toNumber === 'function') return value.toNumber()
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

// "transcribe", "what did he say", "type it out", "speech to text" ...
const TRANSCRIPT_REQUEST = /\b(?:transcri(?:be|bes|bing|ption|pt)|speech[\s-]*to[\s-]*text|voice[\s-]*(?:note[\s-]*)?to[\s-]*text|what\s+(?:did|does|is)\s+(?:he|she|they|it|this|that)\s+say(?:ing)?|(?:type|write)\s+(?:it|this|that)\s+out)\b/i

export const wordCount = text => String(text || '').trim().split(/\s+/).filter(Boolean).length

/**
 * True for a short, plain "transcribe this" message. The transcript is then sent back as it is,
 * with no AI call at all. Longer requests ("transcribe and translate to French") go to the model
 * with the transcript as context.
 */
export function wantsTranscriptOnly(text) {
  const value = String(text || '')
  return TRANSCRIPT_REQUEST.test(value) && wordCount(value) <= 8
}

/**
 * Finds the first photo or voice note in the message, then in the message it quotes.
 * Returns { target, found, kind, source }, { refused } for media that must not be used, or null.
 */
export function findBotMedia(message) {
  const info = contextInfo(message?.message)
  const quoted = quotedMessage(message, info, message?.key?.remoteJid)
  for (const [source, target] of [['message', message], ['quoted', quoted]]) {
    const found = messageMedia(target?.message)
    if (!found) continue
    const kind = classifyMessageMedia(found)
    if (kind !== 'image' && kind !== 'audio') continue
    if (found.media?.viewOnce === true) return { refused: 'I can’t open view-once media.' }
    return { target, found, kind, source }
  }
  return null
}

export function createMediaInput({
  env = process.env,
  transcriber = null,
  download = downloadMediaWithSocketHost,
  logger = { info() {}, warn() {} },
} = {}) {
  const visionEnabled = flag(env.CHATBOT_VISION, true)
  const voiceEnabled = flag(env.CHATBOT_VOICE, true) && Boolean(transcriber?.available)
  const maxImageBytes = whole(env.CHATBOT_MAX_IMAGE_BYTES, 20_000, 20_000_000, 6_000_000)
  const maxVoiceBytes = whole(env.CHATBOT_MAX_VOICE_BYTES, 20_000, 25_000_000, 12_000_000)
  const configuredSeconds = whole(env.CHATBOT_MAX_VOICE_SECONDS, 5, 1800, 300)
  // DeepSeek takes up to 120 s; the cap follows whatever the configured providers can handle.
  const maxVoiceSeconds = Number.isFinite(transcriber?.maxSeconds) && transcriber.maxSeconds > 0
    ? Math.min(configuredSeconds, transcriber.maxSeconds)
    : configuredSeconds

  /** Cheap synchronous check: is there anything here the bot could look at or listen to? */
  function hasMedia(message) {
    const hit = findBotMedia(message)
    if (!hit || hit.refused) return Boolean(hit?.refused)
    return hit.kind === 'image' ? visionEnabled : voiceEnabled
  }

  /**
   * Downloads and prepares the media for one chatbot turn.
   * Returns { images: [{ mime, base64 }], voiceText, notice } - `notice` is a plain-language
   * reason when the media could not be used.
   */
  async function prepare({ message, sock, signal } = {}) {
    const out = { images: [], voiceText: '', notice: '' }
    const hit = findBotMedia(message)
    if (!hit) return out
    if (hit.refused) { out.notice = hit.refused; return out }
    const media = hit.found.media || {}
    const declared = numberValue(media.fileLength)

    if (hit.kind === 'image') {
      if (!visionEnabled) { out.notice = 'Looking at photos is switched off.'; return out }
      const mime = String(media.mimetype || 'image/jpeg').split(';')[0].trim().toLowerCase()
      if (!IMAGE_MIMES.has(mime)) { out.notice = 'I can’t read that image format.'; return out }
      if (declared > maxImageBytes) { out.notice = 'That photo is too large for me to look at.'; return out }
    } else {
      if (!voiceEnabled) { out.notice = 'Voice note transcription is not set up.'; return out }
      if (numberValue(media.seconds) > maxVoiceSeconds) {
        out.notice = `That voice note is too long for me to transcribe (limit ${maxVoiceSeconds >= 120 ? Math.round(maxVoiceSeconds / 60 * 10) / 10 + ' min' : maxVoiceSeconds + ' s'}).`
        return out
      }
      if (declared > maxVoiceBytes) { out.notice = 'That voice note is too large for me to transcribe.'; return out }
    }

    let buffer
    try {
      const retryContext = typeof sock?.updateMediaMessage === 'function'
        ? { logger: silentLogger, reuploadRequest: item => sock.updateMediaMessage(item) }
        : undefined
      buffer = await download(hit.target, sock, retryContext)
    } catch (error) {
      logger.warn({ event: 'chatbot.media-download-failed', kind: hit.kind, error: String(error?.message || error) })
      out.notice = hit.kind === 'image' ? 'I couldn’t download that photo.' : 'I couldn’t download that voice note.'
      return out
    }
    if (!Buffer.isBuffer(buffer) || !buffer.length) {
      out.notice = hit.kind === 'image' ? 'I couldn’t download that photo.' : 'I couldn’t download that voice note.'
      return out
    }

    if (hit.kind === 'image') {
      if (buffer.length > maxImageBytes) { out.notice = 'That photo is too large for me to look at.'; return out }
      const mime = String(media.mimetype || 'image/jpeg').split(';')[0].trim().toLowerCase().replace('image/jpg', 'image/jpeg')
      out.images.push({ mime, base64: buffer.toString('base64') })
      return out
    }

    if (buffer.length > maxVoiceBytes) { out.notice = 'That voice note is too large for me to transcribe.'; return out }
    try {
      const text = await transcriber.transcribe({ buffer, mimetype: media.mimetype, seconds: numberValue(media.seconds), signal })
      if (!text) out.notice = 'I couldn’t make out any speech in that voice note.'
      else out.voiceText = text
    } catch (error) {
      logger.warn({ event: 'chatbot.transcribe-failed', status: error?.status, error: String(error?.message || error) })
      out.notice = error?.status === 413 ? 'That voice note is too long for me to transcribe.'
        : error?.status === 415 ? 'I can’t transcribe that audio format.'
        : 'I couldn’t transcribe that voice note right now.'
    }
    return out
  }

  return { hasMedia, prepare, config: { visionEnabled, voiceEnabled, maxImageBytes, maxVoiceBytes, maxVoiceSeconds } }
}
