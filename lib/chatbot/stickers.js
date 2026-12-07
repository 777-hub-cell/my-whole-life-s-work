import { readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, extname, join } from 'node:path'

// Stickers for the chatbot. Drop WebP stickers into the sticker folder (data/stickers, or CHATBOT_STICKER_DIR;
// the starter pack ships in assets/stickers and is always loaded unless CHATBOT_STICKER_DIR is set) and name each one after a mood:
// "laugh.webp", "laugh-2.webp", "roast.webp". The mood is the file name without a trailing number.
// The model ends a reply with [[sticker: mood]] when one fits; the service strips the tag and picks a
// random file of that mood. The persona lists the available moods once at startup, so it stays
// byte-identical (cache friendly) until the folder changes and the bot restarts.

const TAG = /\[\[\s*sticker\s*:\s*([^\]]{1,40}?)\s*\]\]/gi
const DANGLING_TAG = /\[\[\s*sticker[^\]]*$/i
const MAX_FILE_BYTES = 600 * 1024

export const moodFromFile = file => basename(file, extname(file)).toLowerCase().replace(/[\s_-]*\d+$/, '').replace(/[^a-z]+/g, '')

/** Pulls the model's hidden [[sticker: mood]] tag out of a reply. */
export function extractStickerTag(reply) {
  let mood = ''
  let text = String(reply || '').replace(TAG, (_, value) => { mood ||= String(value).toLowerCase().replace(/[^a-z]+/g, ''); return '' })
  text = text.replace(DANGLING_TAG, '')
  return { text: text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim(), mood }
}

const flag = (value, fallback) => {
  const raw = String(value ?? '').trim().toLowerCase()
  if (!raw) return fallback
  return !['0', 'false', 'off', 'no'].includes(raw)
}

export function createStickerStore({
  env = process.env,
  defaultDirs = [],
  now = Date.now,
  random = Math.random,
  readDir = readdirSync,
  readFile = readFileSync,
  stat = statSync,
} = {}) {
  const custom = String(env.CHATBOT_STICKER_DIR || '').trim()
  const dirs = custom ? [custom] : defaultDirs.filter(Boolean)
  const chance = Math.min(1, Math.max(0, Number(env.CHATBOT_STICKER_CHANCE ?? 0.6)))
  const cooldownMs = Math.max(0, Number(env.CHATBOT_STICKER_COOLDOWN_SECONDS ?? 120)) * 1000
  const files = new Map() // mood -> [paths]
  if (flag(env.CHATBOT_STICKERS, true)) {
    for (const dir of dirs) {
      try {
        for (const name of readDir(dir)) {
          if (extname(name).toLowerCase() !== '.webp') continue
          const path = join(dir, name)
          const mood = moodFromFile(name)
          try { if (!mood || stat(path).size > MAX_FILE_BYTES) continue } catch { continue }
          if (!files.has(mood)) files.set(mood, [])
          files.get(mood).push(path)
        }
      } catch { /* this sticker folder does not exist: skip it */ }
    }
  }
  const moods = [...files.keys()].sort()
  const lastSent = new Map()

  return {
    moods,
    available: moods.length > 0,
    /** A sticker Buffer for the mood, or null (unknown mood, chance said no, or this chat had one recently). */
    pick(mood, chatKey = '') {
      const list = files.get(String(mood || '').toLowerCase())
      if (!list?.length) return null
      const time = now()
      if (time - (lastSent.get(chatKey) || 0) < cooldownMs) return null
      if (random() >= chance) return null
      try {
        const buffer = readFile(list[Math.floor(random() * list.length)])
        if (lastSent.size >= 500) lastSent.delete(lastSent.keys().next().value)
        lastSent.set(chatKey, time)
        return buffer
      } catch { return null }
    },
  }
}
