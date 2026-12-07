import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'

const MAX_RULES = 6000
const MAX_WARN_USERS = 5000
const BOOLEAN_SETTINGS = new Set(['antiLink', 'antiSpam', 'antiTag', 'antiGroupMention'])
const DEFAULT_SETTINGS = Object.freeze({
  rulesText: '',
  antiLink: false,
  antiSpam: false,
  antiTag: false,
  antiGroupMention: false,
})

/**
 * Small persistent per-group settings store (rules, moderation policy and warning counts).
 * It is loaded once at start-up and kept in memory; every change is written atomically.
 */
export function createGroupStore({ dataDir } = {}) {
  if (!dataDir) throw new TypeError('Group store requires a persistent data directory.')
  const file = join(dataDir, 'groups.json')
  let groups = {}
  let queue = Promise.resolve()

  async function persist() {
    const snapshot = JSON.stringify({ version: 1, groups })
    queue = queue.then(async () => {
      await mkdir(dirname(file), { recursive: true, mode: 0o700 })
      const temporary = file + '.' + randomUUID() + '.tmp'
      await writeFile(temporary, snapshot, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
      await rename(temporary, file)
    }).catch(() => {})
    return queue
  }

  const entry = jid => (groups[jid] ||= { settings: {}, warnings: {} })

  return {
    async load() {
      try {
        const parsed = JSON.parse(await readFile(file, 'utf8'))
        groups = parsed && typeof parsed.groups === 'object' && parsed.groups ? parsed.groups : {}
      } catch (error) {
        if (error?.code !== 'ENOENT') throw error
        groups = {}
      }
    },
    getSettings(jid) {
      return { ...DEFAULT_SETTINGS, ...(groups[jid]?.settings || {}) }
    },
    async patchSettings(jid, patch = {}) {
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
        throw new TypeError('Group settings patch must be an object.')
      }
      const settings = entry(jid).settings
      if ('rulesText' in patch) settings.rulesText = String(patch.rulesText || '').slice(0, MAX_RULES)
      for (const key of BOOLEAN_SETTINGS) {
        if (key in patch) settings[key] = patch[key] === true
      }
      await persist()
      return { ...DEFAULT_SETTINGS, ...settings }
    },
    warningCount(jid, userKey) {
      return Number(groups[jid]?.warnings?.[userKey]?.count || 0)
    },
    async addWarning(jid, userKey, reason = '') {
      const warnings = entry(jid).warnings
      if (!warnings[userKey] && Object.keys(warnings).length >= MAX_WARN_USERS) {
        throw new Error('This group has too many warning records.')
      }
      const record = warnings[userKey] ||= { count: 0 }
      record.count += 1
      record.lastReason = String(reason || '').slice(0, 300)
      record.lastAt = Date.now()
      await persist()
      return { count: record.count }
    },
    async clearWarnings(jid, userKey) {
      const had = Boolean(groups[jid]?.warnings?.[userKey])
      if (had) { delete groups[jid].warnings[userKey]; await persist() }
      return had
    },
  }
}
