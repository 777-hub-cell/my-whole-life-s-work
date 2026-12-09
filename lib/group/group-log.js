import { join } from 'node:path'
import { normalizedContent } from '../whatsapp/messages.js'
import { createJsonState } from '../util/json-state.js'

/** Short label for a message with no text, so a summary can say "sent a photo". '' = skip it. */
export function mediaPlaceholder(message) {
  const content = normalizedContent(message) || {}
  if (content.imageMessage) return '[photo]'
  if (content.videoMessage) return '[video]'
  if (content.audioMessage) return content.audioMessage.ptt ? '[voice note]' : '[audio]'
  if (content.documentMessage) return '[file]'
  if (content.pollCreationMessage || content.pollCreationMessageV3) return '[poll]'
  if (content.locationMessage) return '[location]'
  return ''
}

/**
 * Rolling text-only log of recent group messages, kept so the bot can summarise "the last 24 hours"
 * without reading the whole chat store and without spending any tokens until someone asks.
 * Bounded by age, by messages per group and by number of groups. Saved to disk (debounced).
 */
export function createGroupLog({
  dataDir,
  maxAgeMs = 48 * 3_600_000,
  maxPerGroup = 800,
  maxGroups = 300,
  maxChars = 400,
  now = Date.now,
} = {}) {
  const groups = new Map() // jid -> { entries: [{ t, k, n, x }], ids: Set }
  const store = dataDir ? createJsonState({
    file: join(dataDir, 'group-log.json'),
    delayMs: 15000,
    snapshot: () => ({ version: 1, groups: Object.fromEntries([...groups].map(([jid, group]) => [jid, group.entries])) }),
  }) : null

  function trim(group) {
    const cutoff = now() - maxAgeMs
    while (group.entries.length && (group.entries[0].t < cutoff || group.entries.length > maxPerGroup)) group.entries.shift()
  }

  return {
    async load() {
      const saved = await store?.load()
      for (const [jid, entries] of Object.entries(saved?.groups || {})) {
        if (!Array.isArray(entries)) continue
        const group = { entries: entries.filter(item => item && Number.isFinite(item.t) && typeof item.x === 'string'), ids: new Set() }
        trim(group)
        if (group.entries.length) groups.set(jid, group)
      }
    },
    record({ jid, id = '', key = '', name = '', text = '', at = now() }) {
      const body = String(text || '').replace(/\s+/g, ' ').trim().slice(0, maxChars)
      if (!jid || !body) return false
      let group = groups.get(jid)
      if (!group) {
        while (groups.size >= maxGroups) groups.delete(groups.keys().next().value)
        group = { entries: [], ids: new Set() }
      } else groups.delete(jid) // re-insert: Map order is least-recently-active first
      groups.set(jid, group)
      if (id) {
        if (group.ids.has(id)) return false
        group.ids.add(id)
        if (group.ids.size > 200) group.ids.delete(group.ids.values().next().value)
      }
      let time = Number(at)
      if (!Number.isFinite(time) || time <= 0) time = now()
      if (time < 1e12) time *= 1000 // WhatsApp timestamps are in seconds
      group.entries.push({ t: time, i: String(id).slice(0, 120), k: String(key).slice(0, 40), n: String(name).replace(/\s+/g, ' ').trim().slice(0, 40), x: body })
      group.entries.sort((a, b) => a.t - b.t)
      trim(group)
      store?.touch()
      return true
    },
    since(jid, windowMs) {
      const group = groups.get(jid)
      if (!group) return []
      const cutoff = now() - windowMs
      return group.entries.filter(item => item.t >= cutoff)
    },
    forget(jid) { if (groups.delete(jid)) store?.touch() },
    clear() { if (groups.size) { groups.clear(); store?.touch() } },
    size: () => groups.size,
    flush: () => store?.flush(),
  }
}
