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
  const files = Object.fromEntries(ACCOUNTS.map(account => [account, join(root, account + '.jsonl')]))
  const seen = Object.fromEntries(ACCOUNTS.map(account => [account, new Map()]))
  const journalLines = { private: 0, public: 0 }
  const storageAvailable = { private: true, public: true }
  const tails = new Map()
  let initPromise = null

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
        for (const account of ACCOUNTS) {
          const content = await readFile(files[account], 'utf8').catch(error => {
            if (error?.code === 'ENOENT') return ''
            throw error
          })
          for (const line of content.split('\n')) {
            if (!line) continue
            try {
              const row = JSON.parse(line)
              if (typeof row?.key !== 'string' || !Number.isFinite(Number(row.at))) continue
              seen[account].delete(row.key)
              seen[account].set(row.key, Number(row.at))
              journalLines[account]++
            } catch {
              logger.warn?.({ event: 'automation-dedupe.invalid-row', account })
            }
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

  return { init, claim }
}
