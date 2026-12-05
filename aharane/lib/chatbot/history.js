export const estimateTokens = text => Math.ceil(String(text || '').length / 3.5)

/**
 * Conversation memory shaped for prompt caching.
 *
 * Providers cache the longest identical *prefix* of a request. So history is append-only: earlier
 * messages are never edited, re-ordered or re-labelled. A sliding window that drops one old message
 * per turn would change the start of the prompt every time and defeat the cache. Instead, when the
 * budget is exceeded, a whole block is dropped at once (down to `trimToRatio` of the budget). The
 * prefix then changes once and stays stable for many turns.
 */
export function createHistoryStore({
  maxTokens = 3000,
  trimToRatio = 0.5,
  ttlMs = 6 * 60 * 60 * 1000,
  maxChats = 500,
  now = Date.now,
} = {}) {
  const chats = new Map()

  function entryFor(key, create = false) {
    const current = chats.get(key)
    if (current && now() - current.touched > ttlMs) chats.delete(key)
    else if (current) {
      chats.delete(key) // re-insert so Map order is least-recently-used first
      current.touched = now()
      chats.set(key, current)
      return current
    }
    if (!create) return null
    while (chats.size >= maxChats) chats.delete(chats.keys().next().value)
    const fresh = { messages: [], tokens: 0, touched: now() }
    chats.set(key, fresh)
    return fresh
  }

  function trim(entry) {
    if (entry.tokens <= maxTokens) return false
    const target = Math.floor(maxTokens * trimToRatio)
    while (entry.messages.length > 1 && entry.tokens > target) {
      entry.tokens -= entry.messages.shift().tokens
    }
    // A conversation must open with a user turn.
    while (entry.messages.length && entry.messages[0].role !== 'user') {
      entry.tokens -= entry.messages.shift().tokens
    }
    return true
  }

  return {
    messages(key) {
      const entry = entryFor(key)
      return entry ? entry.messages.map(({ role, content }) => ({ role, content })) : []
    },
    lastAssistant(key) {
      const entry = entryFor(key)
      for (let i = (entry?.messages.length || 0) - 1; i >= 0; i--) {
        if (entry.messages[i].role === 'assistant') return entry.messages[i].content
      }
      return ''
    },
    append(key, role, content) {
      const entry = entryFor(key, true)
      const tokens = estimateTokens(content)
      entry.messages.push({ role, content, tokens })
      entry.tokens += tokens
      return { trimmed: trim(entry) }
    },
    // Used when a request fails, so an unanswered user turn never lingers in the prefix.
    popLast(key) {
      const entry = entryFor(key)
      const last = entry?.messages.pop()
      if (last) entry.tokens -= last.tokens
    },
    clear(key) { chats.delete(key) },
    // Persistence: only the chats that are still fresh are saved and restored.
    exportState() {
      const cutoff = now() - ttlMs
      return [...chats].filter(([, entry]) => entry.touched >= cutoff && entry.messages.length)
        .map(([key, entry]) => ({ key, touched: entry.touched, messages: entry.messages.map(({ role, content }) => ({ role, content })) }))
    },
    importState(rows) {
      for (const row of Array.isArray(rows) ? rows : []) {
        if (!row || typeof row.key !== 'string' || !Array.isArray(row.messages) || now() - Number(row.touched) > ttlMs) continue
        const messages = row.messages.filter(item => item && ['user', 'assistant'].includes(item.role) && typeof item.content === 'string')
          .map(item => ({ role: item.role, content: item.content, tokens: estimateTokens(item.content) }))
        while (messages.length && messages[0].role !== 'user') messages.shift()
        if (!messages.length) continue
        while (chats.size >= maxChats) chats.delete(chats.keys().next().value)
        chats.set(row.key, { messages, tokens: messages.reduce((sum, item) => sum + item.tokens, 0), touched: Number(row.touched) })
      }
    },
    size: () => chats.size,
  }
}
