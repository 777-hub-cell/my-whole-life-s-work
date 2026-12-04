import { appendFile, chmod, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'

const ACCOUNTS = ['private', 'public']
const DEFAULT_MAX_ENTRIES = 50_000

function accountId(value) {
  const account = String(value || '').trim().toLowerCase()
  if (!ACCOUNTS.includes(account)) throw new TypeError('Unknown WhatsApp account.')
  return account
}

function validMessageIdentity(jid, messageId) {
  return typeof jid === 'string' && jid.length > 0 && jid.length <= 128 &&
    typeof messageId === 'string' && messageId.length > 0 && messageId.length <= 256
}

// This journal is deliberately separate from chat history. It records only
// message identities already admitted to automation, so slow or unavailable
// chat-history storage cannot hold command dispatch behind its write queue.
export function createMessageDedupeStore({
  dataDir,
  logger = console,
  maxEntries = DEFAULT_MAX_ENTRIES,
} = {}) {
  if (!dataDir) throw new TypeError('Message dedupe store requires a persistent data directory.')
  if (!Number.isInteger(maxEntries) || maxEntries < 100) throw new RangeError('Message dedupe limit must be at least 100.')

  const root = join(dataDir, 'automation-dedupe')
  const migrationFile = join(root, 'chat-history-seeded-v1')
  const files = Object.fromEntries(ACCOUNTS.map(account => [account, join(root, account + '.jsonl')]))
  const seen = Object.fromEntries(ACCOUNTS.map(account => [account, new Map()]))
  const journalLines = { private: 0, public: 0 }
  const storageAvailable = { private: true, public: true }
  const tails = new Map()
  let initPromise = null
  let historySeeded = false

  async function compact(account) {
    const temporary = files[account] + '.' + randomUUID() + '.tmp'
    const body = [...seen[account]].map(([key, at]) => JSON.stringify({ key, at })).join('\n')
    try {
      await writeFile(temporary, body ? body + '\n' : '', { encoding: 'utf8', mode: 0o600, flag: 'wx' })
      await rename(temporary, files[account])
      await chmod(files[account], 0o600)
      journalLines[account] = seen[account].size
    } finally {
      await unlink(temporary).catch(() => {})
    }
  }

  async function init() {
    if (initPromise) return initPromise
    initPromise = (async () => {
      try {
        await mkdir(root, { recursive: true, mode: 0o700 })
        historySeeded = await readFile(migrationFile, 'utf8').then(value => value.trim() === '1').catch(error => {
          if (error?.code === 'ENOENT') return false
          throw error
        })
        for (const account of ACCOUNTS) {
          const content = await readFile(files[account], 'utf8').catch(error => {
            if (error?.code === 'ENOENT') return ''
            throw error
          })
          const rows = []
          let order = 0
          for (const line of content.split('\n')) {
            if (!line) continue
            try {
              const row = JSON.parse(line)
              if (typeof row?.key !== 'string' || !Number.isFinite(Number(row.at))) continue
              rows.push({ key: row.key, at: Number(row.at), order: order++ })
              journalLines[account]++
            } catch {
              logger.warn?.({ event: 'automation-dedupe.invalid-row', account })
            }
          }
          // History-sync rows are appended later but carry at=0, keeping them
          // older than live command claims when the journal is rebuilt.
          rows.sort((left, right) => left.at - right.at || left.order - right.order)
          for (const row of rows) {
            seen[account].delete(row.key)
            seen[account].set(row.key, row.at)
          }
          while (seen[account].size > maxEntries) {
            seen[account].delete(seen[account].keys().next().value)
          }
          if (journalLines[account] > maxEntries * 2) {
            await compact(account)
          }
        }
      } catch (error) {
        // Keep the bot usable if this optional journal cannot be opened. The
        // in-memory map still prevents duplicate dispatch during this process.
        for (const account of ACCOUNTS) storageAvailable[account] = false
        logger.warn?.({ event: 'automation-dedupe.storage-unavailable', error: String(error?.message || error) })
      }
    })()
    return initPromise
  }

  function enqueue(account, work) {
    const previous = tails.get(account) || Promise.resolve()
    const next = previous.catch(() => {}).then(work)
    tails.set(account, next.catch(() => {}))
    return next
  }

  async function needsHistorySeed() {
    await init()
    return !historySeeded
  }

  async function seed(accountValue, identities) {
    const account = accountId(accountValue)
    await init()
    const seeded = new Map()
    for (const identity of Array.isArray(identities) ? identities : []) {
      const jid = String(identity?.jid || '')
      const messageId = String(identity?.id || '')
      if (!validMessageIdentity(jid, messageId)) continue
      const key = JSON.stringify([jid, messageId])
      seeded.delete(key)
      seeded.set(key, 0)
    }
    const existing = new Map(seen[account])
    seen[account].clear()
    for (const [key, at] of seeded) seen[account].set(key, at)
    // Previously journaled identities are newer than the one-time history
    // migration and therefore retain the newest positions in the bounded set.
    for (const [key, at] of existing) {
      seen[account].delete(key)
      seen[account].set(key, at)
    }
    while (seen[account].size > maxEntries) seen[account].delete(seen[account].keys().next().value)
  }

  async function completeHistorySeed() {
    await init()
    if (historySeeded) return false
    try {
      for (const account of ACCOUNTS) {
        await enqueue(account, () => compact(account))
      }
      const temporary = migrationFile + '.' + randomUUID() + '.tmp'
      try {
        await writeFile(temporary, '1\n', { encoding: 'utf8', mode: 0o600, flag: 'wx' })
        await rename(temporary, migrationFile)
        await chmod(migrationFile, 0o600)
      } finally {
        await unlink(temporary).catch(() => {})
      }
      historySeeded = true
      return true
    } catch (error) {
      logger.warn?.({ event: 'automation-dedupe.history-seed-failed', error: String(error?.message || error) })
      for (const account of ACCOUNTS) storageAvailable[account] = false
      return false
    }
  }

  async function rememberHistory(accountValue, identities) {
    const account = accountId(accountValue)
    await init()
    return enqueue(account, async () => {
      const fresh = new Map()
      for (const identity of Array.isArray(identities) ? identities : []) {
        const jid = String(identity?.jid || '')
        const messageId = String(identity?.id || '')
        if (!validMessageIdentity(jid, messageId)) continue
        const key = JSON.stringify([jid, messageId])
        if (seen[account].has(key) || fresh.has(key)) continue
        fresh.set(key, { key, at: 0 })
      }
      if (!fresh.size) return 0

      const existing = new Map(seen[account])
      seen[account].clear()
      for (const [key, row] of fresh) seen[account].set(key, row.at)
      for (const [key, at] of existing) {
        seen[account].delete(key)
        seen[account].set(key, at)
      }
      while (seen[account].size > maxEntries) seen[account].delete(seen[account].keys().next().value)

      if (!storageAvailable[account]) {
        historySeeded = false
        await unlink(migrationFile).catch(() => {})
        return fresh.size
      }
      try {
        const lines = [...fresh.values()].map(row => JSON.stringify(row)).join('\n') + '\n'
        await appendFile(files[account], lines, { encoding: 'utf8', mode: 0o600 })
        journalLines[account] += fresh.size
        if (journalLines[account] > maxEntries * 2) await compact(account)
      } catch (error) {
        storageAvailable[account] = false
        historySeeded = false
        await unlink(migrationFile).catch(() => {})
        logger.warn?.({ event: 'automation-dedupe.history-write-failed', account, error: String(error?.message || error) })
      }
      return fresh.size
    })
  }

  async function claim(accountValue, jidValue, messageIdValue) {
    const account = accountId(accountValue)
    const jid = String(jidValue || '')
    const messageId = String(messageIdValue || '')
    if (!validMessageIdentity(jid, messageId)) throw new TypeError('A valid conversation and WhatsApp message id are required.')
    await init()
    return enqueue(account, async () => {
      const key = JSON.stringify([jid, messageId])
      const entries = seen[account]
      if (entries.has(key)) return false

      const at = Date.now()
      entries.set(key, at)
      while (entries.size > maxEntries) entries.delete(entries.keys().next().value)

      if (storageAvailable[account]) {
        try {
          await appendFile(files[account], JSON.stringify({ key, at }) + '\n', { encoding: 'utf8', mode: 0o600 })
          journalLines[account]++
          if (journalLines[account] > maxEntries * 2) await compact(account)
        } catch (error) {
          storageAvailable[account] = false
          logger.warn?.({ event: 'automation-dedupe.write-failed', account, error: String(error?.message || error) })
        }
      }
      return true
    })
  }

  return { init, claim, needsHistorySeed, seed, rememberHistory, completeHistorySeed }
}
