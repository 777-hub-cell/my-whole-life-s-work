const DEFAULT_URL = 'https://api.deepseek.com/chat/completions'

const clamp = (value, min, max, fallback) => {
  const number = Number(value)
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback
}

// Same counters the DeepSeek Cache Lab page reads: top-level fields first, nested as a fallback.
export function normalizeUsage(usage = {}) {
  const topHit = Number(usage?.prompt_cache_hit_tokens)
  const nestedHit = Number(usage?.prompt_tokens_details?.cached_tokens)
  const hit = Math.max(Number.isFinite(topHit) ? topHit : 0, Number.isFinite(nestedHit) ? nestedHit : 0)
  const promptTokens = Number(usage?.prompt_tokens)
  const missRaw = Number(usage?.prompt_cache_miss_tokens)
  const miss = Number.isFinite(missRaw) ? missRaw : Math.max(0, (Number.isFinite(promptTokens) ? promptTokens : hit) - hit)
  const output = Number(usage?.completion_tokens)
  return { hit, miss, input: hit + miss, output: Number.isFinite(output) ? output : 0 }
}

function failure(status, message) {
  return Object.assign(new Error(message), { status })
}

export function createDeepseekClient({ env = process.env, fetchImpl = globalThis.fetch } = {}) {
  const apiKey = String(env.DEEPSEEK_API_KEY || '').trim()
  const config = {
    url: String(env.DEEPSEEK_API_URL || DEFAULT_URL).trim() || DEFAULT_URL,
    model: String(env.DEEPSEEK_MODEL || 'deepseek-flash').trim() || 'deepseek-flash',
    // Model used for turns that carry a photo. Defaults to the normal model (deepseek-flash reads images).
    visionModel: String(env.DEEPSEEK_VISION_MODEL || env.DEEPSEEK_MODEL || 'deepseek-flash').trim() || 'deepseek-flash',
    // Optional image detail hint passed straight through ('low' is cheapest). Empty = provider default.
    imageDetail: String(env.DEEPSEEK_IMAGE_DETAIL || '').trim().toLowerCase(),
    // Thinking tokens are billed as output and a chat reply rarely needs them.
    thinking: String(env.DEEPSEEK_THINKING || 'disabled').trim().toLowerCase() === 'enabled' ? 'enabled' : 'disabled',
    temperature: clamp(env.DEEPSEEK_TEMPERATURE, 0, 2, 1),
    maxTokens: clamp(env.DEEPSEEK_MAX_TOKENS, 1, 16384, 300),
    timeoutMs: clamp(env.DEEPSEEK_TIMEOUT_MS, 1000, 120000, 30000),
  }
  const available = Boolean(apiKey) && typeof fetchImpl === 'function'

  async function complete(messages, { signal, maxTokens, model } = {}) {
    if (!available) throw failure(503, 'The chatbot is not configured.')
    const body = {
      model: model || config.model,
      messages,
      stream: false,
      temperature: config.temperature,
      max_tokens: clamp(maxTokens, 1, 16384, config.maxTokens),
      thinking: { type: config.thinking },
    }
    const timeout = AbortSignal.timeout(config.timeoutMs)
    let response
    try {
      response = await fetchImpl(config.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey },
        body: JSON.stringify(body),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      })
    } catch (error) {
      throw failure(504, timeout.aborted ? 'The AI provider timed out.' : 'The AI provider could not be reached.')
    }
    let data = null
    try { data = await response.json() } catch { /* handled below */ }
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) throw failure(503, 'The DeepSeek API key was rejected.')
      if (response.status === 429) throw failure(429, 'The AI provider is rate-limiting requests.')
      throw failure(503, 'The AI provider returned an error (HTTP ' + response.status + ').')
    }
    const text = String(data?.choices?.[0]?.message?.content ?? '').trim()
    return { text, usage: normalizeUsage(data?.usage), id: String(data?.id || ''), model: String(data?.model || model || config.model) }
  }

  return { available, config, complete }
}
