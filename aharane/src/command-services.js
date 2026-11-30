/**
 * Capabilities handed to public commands through their context.
 *
 * Commands never receive the raw socket-fetch or an unrestricted fetch. Outbound
 * requests are limited to a fixed list of HTTPS API hosts, follow at most two
 * redirects (every hop is re-checked against the same list), time out, and are size-capped. A command cannot make the server contact an
 * address a chat user typed, so this cannot be used for SSRF.
 */
export const COMMAND_API_HOSTS = Object.freeze([
  'api.qrserver.com',
  'api.dicebear.com',
  'en.wikipedia.org',
  'api.dictionaryapi.dev',
  'geocoding-api.open-meteo.com',
  'api.open-meteo.com',
  'restcountries.com',
])

export class ServiceError extends Error {
  constructor(message) {
    super(message)
    this.name = 'ServiceError'
  }
}

const TIMEOUT_MS = 8000
const MAX_REDIRECTS = 2
const MAX_JSON_BYTES = 512 * 1024
const MAX_IMAGE_BYTES = 3 * 1024 * 1024

export const AI_CHAT_LIMIT = Object.freeze({ count: 5, windowMs: 10 * 60_000 })
export const AI_GLOBAL_LIMIT = Object.freeze({ count: 60, windowMs: 60 * 60_000 })

/**
 * Public AI commands spend the owner's provider key for anyone who can message the
 * bot, so they are off unless the owner opts in (publicAiEnabled) and are rate limited
 * per chat and across the whole server.
 */
export function createCommandServices({
  fetchImpl = globalThis.fetch,
  aiReplyService = null,
  hosts = COMMAND_API_HOSTS,
  publicAiEnabled = false,
  now = () => Date.now(),
} = {}) {
  const allowed = new Set(hosts)
  const chatHits = new Map()
  let globalHits = []
  const recent = (hits, windowMs) => hits.filter(at => now() - at < windowMs)
  function takeAiSlot(key) {
    const chatKey = String(key || 'unknown').slice(0, 120)
    const chat = recent(chatHits.get(chatKey) || [], AI_CHAT_LIMIT.windowMs)
    globalHits = recent(globalHits, AI_GLOBAL_LIMIT.windowMs)
    if (chat.length >= AI_CHAT_LIMIT.count) throw new ServiceError('This chat has used its AI requests for now. Try again in a few minutes.')
    if (globalHits.length >= AI_GLOBAL_LIMIT.count) throw new ServiceError('The AI is busy right now. Try again later.')
    chat.push(now())
    globalHits.push(now())
    chatHits.set(chatKey, chat)
    if (chatHits.size > 5000) for (const [k, v] of chatHits) if (!recent(v, AI_CHAT_LIMIT.windowMs).length) chatHits.delete(k)
  }

  function checked(url) {
    let parsed
    try { parsed = new URL(url) } catch { throw new ServiceError('Invalid service address.') }
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port || !allowed.has(parsed.hostname)) {
      throw new ServiceError('That service is not permitted.')
    }
    return parsed
  }

  async function read(url, accept, maxBytes) {
    let parsed = checked(url)
    if (typeof fetchImpl !== 'function') throw new ServiceError('Network access is unavailable on this server.')
    let response
    // Wikipedia and similar APIs redirect non-canonical titles (for example "lagos" to "Lagos").
    // Redirects are followed by hand so each target is checked against the allowlist first.
    for (let hop = 0; ; hop += 1) {
      try {
        response = await fetchImpl(parsed.href, {
          redirect: 'manual',
          headers: { accept, 'user-agent': 'Aharane-WhatsApp-Bot' },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        })
      } catch (error) {
        throw new ServiceError(['TimeoutError', 'AbortError'].includes(error?.name) ? 'The service took too long to respond.' : 'The service could not be reached.')
      }
      if (!(response.status >= 300 && response.status < 400)) break
      const location = response.headers?.get?.('location')
      if (hop >= MAX_REDIRECTS || !location) throw new ServiceError('The service redirected, which is not permitted.')
      try {
        parsed = checked(new URL(location, parsed).href)
      } catch {
        throw new ServiceError('The service redirected somewhere that is not permitted.')
      }
    }
    if (response.status === 404) return { notFound: true }
    if (!response.ok) throw new ServiceError('The service returned an error (' + response.status + ').')
    const declared = Number(response.headers?.get?.('content-length') || 0)
    if (declared > maxBytes) throw new ServiceError('The service response is too large.')
    const bytes = Buffer.from(await response.arrayBuffer())
    if (bytes.length > maxBytes) throw new ServiceError('The service response is too large.')
    return { bytes }
  }

  return Object.freeze({
    /** Resolves to parsed JSON, or null when the service reports not found. */
    async fetchJson(url) {
      const result = await read(url, 'application/json', MAX_JSON_BYTES)
      if (result.notFound) return null
      try { return JSON.parse(result.bytes.toString('utf8')) } catch { throw new ServiceError('The service returned an unreadable response.') }
    },
    /** Resolves to an image Buffer, verified by its magic bytes. */
    async fetchImage(url) {
      const result = await read(url, 'image/png', MAX_IMAGE_BYTES)
      if (result.notFound) throw new ServiceError('The image service has nothing for that input.')
      const b = result.bytes
      const png = b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47
      const jpeg = b.length > 3 && b[0] === 0xff && b[1] === 0xd8
      if (!png && !jpeg) throw new ServiceError('The image service did not return a valid image.')
      return b
    },
    ai: Object.freeze({
      available: () => publicAiEnabled && Boolean(aiReplyService?.availability?.().enabled),
      async ask(prompt, task, chatKey) {
        if (!publicAiEnabled) throw new ServiceError('AI commands are switched off. The server owner can enable them with AHARANE_PUBLIC_AI_COMMANDS=true.')
        if (!aiReplyService?.availability?.().enabled) throw new ServiceError('AI is not configured. The server owner must set GROQ_API_KEY in Aharane’s ENV.')
        takeAiSlot(chatKey)
        try {
          return await aiReplyService.ask({ prompt, task })
        } catch (error) {
          throw new ServiceError(String(error?.message || 'The AI provider failed.').slice(0, 200))
        }
      },
    }),
  })
}
