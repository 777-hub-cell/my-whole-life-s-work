import { DatabaseSync } from 'node:sqlite'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createInterface } from 'node:readline'

// Disposable, disk-backed projection. JSONL remains the durable format. Each
// process owns its projection. Atomic replacements from other processes are
// detected by inode and ordinary appends by size/mtime.
export function createChatIndex(path, deletedPath, validJid, warn, statsPath = '') {
  const db = new DatabaseSync('')
  db.exec(`PRAGMA cache_size = -1024;
    CREATE TABLE messages(jid TEXT, id TEXT, timestamp INTEGER, fromMe INTEGER, origin TEXT,
      commandInvocation INTEGER, commandOutcome TEXT, system INTEGER, PRIMARY KEY(jid,id)) WITHOUT ROWID;
    CREATE INDEX messages_time ON messages(timestamp);
    CREATE TABLE tombstones(jid TEXT, id TEXT, PRIMARY KEY(jid,id)) WITHOUT ROWID;
    CREATE TABLE stats(jid TEXT, id TEXT, timestamp INTEGER, fromMe INTEGER, origin TEXT,
      commandInvocation INTEGER, commandOutcome TEXT, system INTEGER, PRIMARY KEY(jid,id)) WITHOUT ROWID;
    CREATE VIEW all_messages AS SELECT * FROM messages
      UNION ALL SELECT s.* FROM stats s WHERE NOT EXISTS (SELECT 1 FROM messages m WHERE m.jid=s.jid AND m.id=s.id);`)
  const insert = db.prepare('INSERT OR REPLACE INTO messages VALUES (?,?,?,?,?,?,?,?)')
  const insertStat = db.prepare('INSERT OR REPLACE INTO stats VALUES (?,?,?,?,?,?,?,?)')
  const has = db.prepare('SELECT 1 FROM messages WHERE jid=? AND id=?')
  const chat = db.prepare('SELECT 1 FROM messages WHERE jid=? LIMIT 1')
  const deleted = db.prepare('SELECT 1 FROM tombstones WHERE jid=? AND id=?')
  const tombstone = db.prepare('INSERT OR IGNORE INTO tombstones VALUES (?,?)')
  let signature, deletedSignature, statsSignature, pending

  function addStat(row) {
    insertStat.run(row.jid, row.id, Number(row.timestamp) || 0, Number(row.fromMe === true),
      row.origin || '', Number(row.commandInvocation === true), row.commandOutcome || '', Number(row.system === true))
  }

  function add(row) {
    insert.run(row.jid, row.id, Number(row.timestamp) || 0, Number(row.fromMe === true),
      row.origin || '', Number(row.commandInvocation === true), row.commandOutcome || '', Number(row.system === true))
  }

  async function version(file) {
    try {
      const info = await stat(file, { bigint: true })
      return [info.ino, info.size, info.mtimeNs].join(':')
    } catch (error) {
      if (error.code === 'ENOENT') return 'absent'
      throw error
    }
  }

  async function rebuild(file, table, update, stamp) {
    db.exec('DELETE FROM ' + table)
    if (stamp === 'absent') return
    const stream = createReadStream(file)
    const reader = createInterface({ input: stream, crlfDelay: Infinity })
    try {
      for await (const line of reader) {
        if (!line) continue
        let row
        try { row = JSON.parse(line) } catch { warn(); continue }
        if (validJid(row?.jid) && typeof row.id === 'string') update(row)
      }
    } finally { reader.close(); stream.destroy() }
  }

  async function refresh() {
    const [next, deletedNext, statsNext] = await Promise.all([version(path), version(deletedPath), statsPath ? version(statsPath) : 'absent'])
    if (signature !== next) {
      signature = undefined
      await rebuild(path, 'messages', add, next)
      signature = next
    }
    if (deletedSignature !== deletedNext) {
      deletedSignature = undefined
      await rebuild(deletedPath, 'tombstones', row => tombstone.run(row.jid, row.id), deletedNext)
      deletedSignature = deletedNext
    }
    if (statsPath && statsSignature !== statsNext) {
      statsSignature = undefined
      await rebuild(statsPath, 'stats', addStat, statsNext)
      statsSignature = statsNext
    }
  }

  async function report(window) {
    await this.ready()
    // The time index constrains the active period. Month discovery reads
    // metadata only. Resolving each UTC day's two endpoints also handles local
    // month boundaries without running Intl over every historical message.
    const months = new Set()
    let since = null
    for (const row of db.prepare(`SELECT min(timestamp) AS first, max(timestamp) AS last
      FROM all_messages WHERE timestamp > 0 AND timestamp <= ? AND system=0 GROUP BY timestamp / 86400000`).iterate(window.now)) {
      since = since === null ? row.first : Math.min(since, row.first)
      months.add(window.dateAt(row.first).slice(0, 7))
      months.add(window.dateAt(row.last).slice(0, 7))
    }
    db.function('report_date', window.dateAt)
    const dateExpr = window.timeZone === 'UTC' ? "strftime('%Y-%m-%d', timestamp / 1000, 'unixepoch')" : 'report_date(timestamp)'
    const days = db.prepare(`SELECT ${dateExpr} AS date,
      sum(fromMe AND origin='owner') AS owner,
      sum(fromMe AND origin='bot') AS bot,
      sum(fromMe AND origin='owner' AND NOT (commandInvocation OR commandOutcome!='')) AS personal,
      sum(commandInvocation OR commandOutcome!='') AS commands,
      sum(commandOutcome='succeeded') AS succeeded, sum(commandOutcome='failed') AS failed,
      sum(fromMe AND origin NOT IN ('owner','bot')) AS unknownOutbound, sum(NOT fromMe) AS received
      FROM all_messages WHERE timestamp >= ? AND timestamp < ? AND timestamp <= ? AND system=0 GROUP BY date`).all(window.start, window.end, window.now)
    return { days, since, months }
  }

  return {
    db, report,
    async ready() {
      if (!pending) pending = refresh().finally(() => { pending = null })
      await pending
    },
    // Replace the projection with rows the caller already holds after an atomic
    // rewrite, instead of re-streaming and re-parsing the whole file.
    async adopt(rows) {
      if (pending) await pending.catch(() => {})
      signature = undefined
      const next = await version(path)
      db.exec('BEGIN')
      try {
        db.exec('DELETE FROM messages')
        for (const row of rows) if (validJid(row?.jid) && typeof row.id === 'string') add(row)
        db.exec('COMMIT')
      } catch (error) { db.exec('ROLLBACK'); throw error }
      signature = next
    },
    has: (jid, id) => Boolean(has.get(jid, id)),
    hasChat: jid => Boolean(chat.get(jid)),
    deleted: (jid, id) => Boolean(deleted.get(jid, id)),
    async appended(row, size) {
      const previousSize = signature === 'absent' ? 0 : Number(signature?.split(':')[1])
      const current = await version(path)
      if (Number(current.split(':')[1]) === previousSize + size) {
        add(row)
        signature = current
      } else signature = undefined
    },
  }
}
