import { ACCOUNTS, MEDIA_TYPES, accountId, bareId, safeJid } from '../chat-message.js'
import { randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { appendFile, chmod, mkdir, readFile, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { createGzip } from 'node:zlib'

// Keep-forever list, backups, tombstone expiry, orphan sweeps and the retention prune job.
export function createRetention(ctx) {
  const { backupRoot, deletedFiles, enqueue, ensureReady, files, init, keepFile, mediaRoot, readRows, rewriteRows, root, statsFiles } = ctx

    // ---- Retention -----------------------------------------------------------
    // Everything here touches only this server's own files; WhatsApp itself is never contacted.
    const validMediaName = name => /^[a-f0-9]{64}\.[a-z0-9]{1,8}$/.test(String(name || ''))
    function normalizeKeep(list) {
      return [...new Set((Array.isArray(list) ? list : []).map(value => {
        const text = String(value || '').trim()
        return /^\d{7,15}$/.test(text) ? text + '@s.whatsapp.net' : bareId(text) || safeJid(text)
      }).filter(Boolean))]
    }
    async function readKeep() {
      try {
        const parsed = JSON.parse(await readFile(keepFile, 'utf8'))
        return Object.fromEntries([...ACCOUNTS].map(id => [id, normalizeKeep(parsed?.[id])]))
      } catch { return Object.fromEntries([...ACCOUNTS].map(id => [id, []])) }
    }
    let keepTail = Promise.resolve()
    async function listKeepForever(id) { return (await readKeep())[accountId(id)] }
    async function setKeepForever(id, jidValue, keep) {
      const account = accountId(id), jid = safeJid(jidValue)
      if (!jid) throw Object.assign(new Error('Invalid WhatsApp conversation.'), { status: 400 })
      const task = keepTail.catch(() => {}).then(async () => {
        await mkdir(root, { recursive: true, mode: 0o700 })
        const current = await readKeep()
        current[account] = current[account].filter(value => value !== jid)
        if (keep === true) current[account].push(jid)
        const temporary = keepFile + '.' + randomUUID() + '.tmp'
        try {
          await writeFile(temporary, JSON.stringify(current), { encoding: 'utf8', mode: 0o600, flag: 'wx' })
          await rename(temporary, keepFile)
        } finally { await unlink(temporary).catch(() => {}) }
        return current[account]
      })
      keepTail = task
      return task
    }

    async function makeBackup(account, keep) {
      await mkdir(backupRoot, { recursive: true, mode: 0o700 })
      const prefix = 'chats-' + account + '-'
      const names = (await readdir(backupRoot).catch(() => [])).filter(name => name.startsWith(prefix) && name.endsWith('.jsonl.gz')).sort()
      const newest = names.at(-1) && await stat(join(backupRoot, names.at(-1))).catch(() => null)
      if (newest && Date.now() - newest.mtimeMs < 20 * 3_600_000) return '' // at most about one backup a day
      const name = prefix + new Date().toISOString().replace(/[:.]/g, '-') + '.jsonl.gz'
      await pipeline(createReadStream(files[account]), createGzip(), createWriteStream(join(backupRoot, name), { mode: 0o600 }))
      const all = [...names, name]
      for (const old of all.slice(0, Math.max(0, all.length - keep))) await unlink(join(backupRoot, old)).catch(() => {})
      return name
    }

    // Retention tombstones only need to outlive the history window; user deletions never expire.
    async function expireTombstones(account, cutoff, dryRun) {
      const text = await readFile(deletedFiles[account], 'utf8').catch(error => { if (error?.code === 'ENOENT') return ''; throw error })
      if (!text) return 0
      const kept = []; let dropped = 0
      for (const line of text.split('\n')) {
        if (!line) continue
        try { const row = JSON.parse(line); if (row.reason === 'retention' && Number(row.deletedAt) < cutoff) { dropped++; continue } } catch {}
        kept.push(line)
      }
      if (!dropped || dryRun) return dropped
      const temporary = deletedFiles[account] + '.' + randomUUID() + '.tmp'
      try {
        await writeFile(temporary, kept.length ? kept.join('\n') + '\n' : '', { encoding: 'utf8', mode: 0o600, flag: 'wx' })
        await rename(temporary, deletedFiles[account])
      } finally { await unlink(temporary).catch(() => {}) }
      return dropped
    }

    // Unreferenced media files and abandoned temp files. Anything younger than an hour is left
    // alone so an upload or download that is still in flight is never disturbed.
    async function sweepOrphans(account, rows, dryRun, result) {
      const referenced = new Set(rows.map(row => row.mediaFile).filter(Boolean))
      const sweep = async (directory, wanted) => {
        for (const entry of await readdir(directory, { withFileTypes: true }).catch(() => [])) {
          if (!entry.isFile() || !wanted(entry.name)) continue
          const full = join(directory, entry.name), info = await stat(full).catch(() => null)
          if (!info || Date.now() - info.mtimeMs < 3_600_000) continue
          result.orphanFiles++; result.orphanBytes += info.size
          if (!dryRun) await unlink(full).catch(() => {})
        }
      }
      await sweep(join(mediaRoot, account), name => !referenced.has(name) && (validMediaName(name) || name.endsWith('.tmp')))
      await sweep(root, name => name.endsWith('.tmp') && name.startsWith(account + '.'))
    }

    // Age- and size-based retention. Media goes first (the message text stays and the UI shows the
    // attachment as removed), then whole messages past the history window. Starred messages, unopened
    // view-once media and keep-forever chats are never touched.
    async function pruneOlderThan(id, { mediaMs = 0, historyMs = 0, mediaBudgetBytes = 0, keepJids = [], keepStats = true, backups = 0, tombstoneMs = 0, dryRun = false, now = Date.now() } = {}) {
      const account = accountId(id)
      await ensureReady(account)
      const result = { accountId: account, dryRun, mediaRows: 0, mediaFiles: 0, mediaBytes: 0, historyRows: 0, budgetRows: 0, orphanFiles: 0, orphanBytes: 0, tombstonesDropped: 0, backup: '' }
      const mediaCutoff = mediaMs > 0 ? now - mediaMs : 0
      const historyCutoff = historyMs > 0 ? now - historyMs : 0
      if (!mediaCutoff && !historyCutoff && !(mediaBudgetBytes > 0)) return result
      const keepSet = new Set([...normalizeKeep(keepJids), ...(await readKeep())[account]])
      const isKept = row => keepSet.has(row.jid) || keepSet.has(bareId(row.jid))
      return enqueue(account, async () => {
        const rows = await readRows(account)
        const protectedRow = row => row.starred === true || (row.viewOnce === true && row.viewOnceViewed !== true) || isKept(row)
        const age = row => Number(row.timestamp) || Number(row.receivedAt) || 0
        const doomed = new Set(), mediaPruned = new Set(), unlinkFiles = [], sizes = new Map()
        const sizeOf = async row => {
          if (!validMediaName(row.mediaFile)) return 0
          if (!sizes.has(row)) sizes.set(row, (await stat(join(mediaRoot, account, row.mediaFile)).catch(() => null))?.size || 0)
          return sizes.get(row)
        }
        const releaseFile = async row => {
          if (!validMediaName(row.mediaFile)) return
          result.mediaFiles++; result.mediaBytes += await sizeOf(row); unlinkFiles.push(row.mediaFile)
        }
        const clearMedia = (row, reason) => {
          mediaPruned.add(row)
          if (dryRun) return
          row.mediaFile = ''; row.mediaUrl = ''; row.sourceMessage = ''; row.mediaUnavailable = reason
        }
        for (const row of rows) {
          const when = age(row)
          if (!when || protectedRow(row)) continue
          if (historyCutoff && when < historyCutoff) { doomed.add(row); result.historyRows++; await releaseFile(row); continue }
          if (mediaCutoff && when < mediaCutoff && MEDIA_TYPES.has(row.type) && (row.mediaFile || row.sourceMessage)) {
            result.mediaRows++; await releaseFile(row); clearMedia(row, 'Media was removed by the retention policy.')
          }
        }
        if (mediaBudgetBytes > 0) {
          let total = 0; const candidates = []
          for (const row of rows) {
            if (doomed.has(row) || mediaPruned.has(row) || !validMediaName(row.mediaFile)) continue
            total += await sizeOf(row)
            if (!protectedRow(row)) candidates.push(row)
          }
          candidates.sort((a, b) => age(a) - age(b))
          for (const row of candidates) {
            if (total <= mediaBudgetBytes) break
            total -= await sizeOf(row); result.budgetRows++
            await releaseFile(row); clearMedia(row, 'Media was removed to stay within the storage limit.')
          }
        }
        const tombstoneCutoff = tombstoneMs > 0 ? Date.now() - Math.max(tombstoneMs, historyMs * 2) : 0
        if (!dryRun && doomed.size) {
          if (backups > 0) result.backup = await makeBackup(account, backups) // a failed backup stops the prune
          const stamp = Date.now(), valid = [...doomed].filter(row => /^[A-Za-z0-9_-]{1,256}$/.test(String(row.id)))
          if (keepStats) {
            const stubs = [...doomed].map(row => JSON.stringify({ jid: row.jid, id: row.id, timestamp: age(row), fromMe: row.fromMe === true, origin: row.origin || '',
              commandInvocation: row.commandInvocation === true, commandOutcome: row.commandOutcome || '', system: row.system === true }) + '\n').join('')
            await appendFile(statsFiles[account], stubs, { encoding: 'utf8', mode: 0o600 })
            await chmod(statsFiles[account], 0o600)
          }
          // Tombstones stop a later WhatsApp history sync from re-adding these rows.
          if (valid.length) {
            await appendFile(deletedFiles[account], valid.map(row => JSON.stringify({ jid: row.jid, id: row.id, deletedAt: stamp, reason: 'retention' }) + '\n').join(''), { encoding: 'utf8', mode: 0o600 })
            await chmod(deletedFiles[account], 0o600)
          }
        }
        let remaining = rows
        if (!dryRun && (doomed.size || mediaPruned.size)) {
          remaining = doomed.size ? rows.filter(row => !doomed.has(row)) : rows
          await rewriteRows(account, remaining)
          for (const name of unlinkFiles) await unlink(join(mediaRoot, account, name)).catch(() => {})
        }
        if (tombstoneCutoff) result.tombstonesDropped = await expireTombstones(account, tombstoneCutoff, dryRun)
        await sweepOrphans(account, remaining, dryRun, result)
        return result
      })
    }

    async function retentionInfo() {
      await init()
      const info = { backups: { count: 0, bytes: 0, newest: 0 }, accounts: {} }
      for (const name of await readdir(backupRoot).catch(() => [])) {
        const item = name.endsWith('.jsonl.gz') ? await stat(join(backupRoot, name)).catch(() => null) : null
        if (item) { info.backups.count++; info.backups.bytes += item.size; info.backups.newest = Math.max(info.backups.newest, item.mtimeMs) }
      }
      const keep = await readKeep()
      for (const account of ACCOUNTS) {
        const size = async file => (await stat(file).catch(() => null))?.size || 0
        info.accounts[account] = { keptChats: keep[account].length, statsBytes: await size(statsFiles[account]), tombstoneBytes: await size(deletedFiles[account]) }
      }
      return info
    }

    async function mediaUsage() {
      await init()
      let total = 0, count = 0
      async function visit(directory) {
        const { readdir } = await import('node:fs/promises')
        const entries = await readdir(directory, { withFileTypes: true }).catch(() => [])
        for (const entry of entries) {
          const full = join(directory, entry.name)
          if (entry.isSymbolicLink()) continue
          if (entry.isDirectory()) await visit(full)
          else if (entry.isFile()) {
            const info = await stat(full).catch(() => null)
            if (info) { total += info.size; count += 1 }
          }
        }
      }
      await visit(mediaRoot)
      return { bytes: total, files: count }
    }

  return { listKeepForever, mediaUsage, pruneOlderThan, retentionInfo, setKeepForever }
}
