import { mkdir, readFile, rename, rm, writeFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

/**
 * Account-isolated "saved content" for workflows and custom nodes.
 *
 * Each WhatsApp account (private / public) has its own directory and index, so a workflow or node
 * running for one account can never read or overwrite another account's items. Text/JSON values are
 * kept in the index; media bytes are stored as opaque blobs named by item id. Nothing here is
 * addressable by a client-supplied path.
 */
const ACCOUNTS = new Set(['private', 'public'])
const COLLECTION = /^[a-z0-9][a-z0-9_-]{0,31}$/
const KEY = /^[A-Za-z0-9][A-Za-z0-9 _.:@/-]{0,79}$/
const ID = /^sc_[0-9a-f-]{36}$/
export const SAVED_CONTENT_LIMITS = Object.freeze({
  maxItemsPerAccount: 2000,
  maxValueBytes: 64 * 1024,
  maxMediaBytes: 16 * 1024 * 1024,
  maxTotalMediaBytes: 512 * 1024 * 1024,
  maxTags: 8,
})

function assertAccount(account) {
  if (!ACCOUNTS.has(account)) throw new Error('Saved content requires a valid WhatsApp account.')
}

export function createSavedContentStore({ dataDir } = {}) {
  if (!dataDir) throw new TypeError('A saved-content store requires a persistent data directory.')
  const root = join(dataDir, 'saved-content')
  const loaded = new Map()
  let tail = Promise.resolve()
  const serial = operation => {
    const pending = tail.catch(() => {}).then(operation)
    tail = pending.catch(() => {})
    return pending
  }
  const dirFor = account => join(root, account)
  const indexFile = account => join(dirFor(account), 'index.json')
  const blobFile = (account, id) => join(dirFor(account), 'blobs', id)

  async function writeAtomic(path, data) {
    const tmp = path + '.' + randomUUID() + '.tmp'
    try {
      await writeFile(tmp, data, { mode: 0o600, flag: 'wx' })
      await rename(tmp, path)
    } finally { await rm(tmp, { force: true }).catch(() => {}) }
  }

  async function load(account) {
    assertAccount(account)
    if (loaded.has(account)) return loaded.get(account)
    await mkdir(join(dirFor(account), 'blobs'), { recursive: true, mode: 0o700 })
    let items = []
    try {
      const parsed = JSON.parse(await readFile(indexFile(account), 'utf8'))
      if (Array.isArray(parsed?.items)) items = parsed.items.filter(item => item && ID.test(String(item.id)))
    } catch (error) {
      if (error.code !== 'ENOENT') items = []
    }
    loaded.set(account, items)
    return items
  }
  const persist = (account, items) => writeAtomic(indexFile(account), JSON.stringify({ version: 1, items }))

  const publicItem = (item, includeValue = false) => {
    const view = {
      kind: 'saved', id: item.id, key: item.key, collection: item.collection, type: item.type,
      mimeType: item.mimeType || null, fileName: item.fileName || null, size: item.size || 0,
      tags: item.tags || [], source: item.source || null, createdAt: item.createdAt, updatedAt: item.updatedAt,
    }
    if (includeValue && item.type !== 'media') view.value = structuredClone(item.value)
    return view
  }

  function cleanTags(tags) {
    if (tags == null) return []
    if (!Array.isArray(tags) || tags.length > SAVED_CONTENT_LIMITS.maxTags) throw new Error('Tags must be a list of at most ' + SAVED_CONTENT_LIMITS.maxTags + '.')
    return [...new Set(tags.map(tag => String(tag).trim().toLowerCase().slice(0, 32)).filter(Boolean))]
  }

  /** Save or replace (same collection + key) an item. `media` is { bytes: Buffer, mimeType, fileName }. */
  function save(account, { collection = 'default', key = '', value, media, tags, source } = {}) {
    return serial(async () => {
      const items = await load(account)
      collection = String(collection || 'default')
      if (!COLLECTION.test(collection)) throw new Error('Collection must be lowercase letters, numbers, - or _ (max 32).')
      key = String(key || '').trim()
      if (key && !KEY.test(key)) throw new Error('Saved-content key contains unsupported characters or is too long.')
      const now = new Date().toISOString()
      let type, size = 0, stored
      if (media) {
        if (!Buffer.isBuffer(media.bytes) || !media.bytes.length) throw new Error('Saved media is empty.')
        if (media.bytes.length > SAVED_CONTENT_LIMITS.maxMediaBytes) throw new Error('Saved media exceeds the 16 MiB limit.')
        type = 'media'; size = media.bytes.length
      } else {
        let encoded
        try { encoded = JSON.stringify(value) } catch { throw new Error('Saved value must be JSON-serialisable.') }
        if (encoded === undefined) throw new Error('A value or media is required.')
        if (Buffer.byteLength(encoded, 'utf8') > SAVED_CONTENT_LIMITS.maxValueBytes) throw new Error('Saved value exceeds the 64 KiB limit.')
        type = typeof value === 'string' ? 'text' : 'json'; size = Buffer.byteLength(encoded, 'utf8'); stored = JSON.parse(encoded)
      }
      const existing = key ? items.find(item => item.collection === collection && item.key === key) : null
      if (!existing && items.length >= SAVED_CONTENT_LIMITS.maxItemsPerAccount) throw new Error('Saved-content item limit reached for this account.')
      if (type === 'media') {
        const used = items.reduce((sum, item) => sum + (item.type === 'media' && item !== existing ? item.size : 0), 0)
        if (used + size > SAVED_CONTENT_LIMITS.maxTotalMediaBytes) throw new Error('Saved media storage limit reached for this account.')
      }
      const id = existing?.id || 'sc_' + randomUUID()
      const record = {
        id, key: key || id, collection, type, size,
        mimeType: type === 'media' ? String(media.mimeType || 'application/octet-stream').slice(0, 100) : null,
        fileName: type === 'media' && media.fileName ? String(media.fileName).replace(/[\\/\r\n\0]/g, '_').slice(0, 120) : null,
        value: type === 'media' ? undefined : stored,
        tags: cleanTags(tags), source: source && typeof source === 'object' ? { chat: String(source.chat || '').slice(0, 100), messageId: String(source.messageId || '').slice(0, 100) } : null,
        createdAt: existing?.createdAt || now, updatedAt: now,
      }
      if (type === 'media') await writeAtomic(blobFile(account, id), media.bytes)
      else if (existing?.type === 'media') await rm(blobFile(account, id), { force: true })
      const next = existing ? items.map(item => item === existing ? record : item) : [...items, record]
      await persist(account, next)
      loaded.set(account, next)
      return publicItem(record, true)
    })
  }

  async function find(account, { id, collection = 'default', key } = {}) {
    const items = await load(account)
    if (id) { if (!ID.test(String(id))) return null; return items.find(item => item.id === id) || null }
    return items.find(item => item.collection === String(collection || 'default') && item.key === String(key || '')) || null
  }

  async function get(account, query) {
    await tail
    const item = await find(account, query)
    return item ? publicItem(item, true) : null
  }

  async function getMedia(account, query) {
    await tail
    const item = await find(account, query)
    if (!item || item.type !== 'media') return null
    const bytes = await readFile(blobFile(account, item.id)).catch(error => { if (error.code === 'ENOENT') return null; throw error })
    return bytes ? { meta: publicItem(item), bytes } : null
  }

  async function list(account, { collection, tag, limit = 50, offset = 0 } = {}) {
    await tail
    const items = await load(account)
    let rows = items
    if (collection) rows = rows.filter(item => item.collection === String(collection))
    if (tag) rows = rows.filter(item => item.tags?.includes(String(tag).toLowerCase()))
    rows = [...rows].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
    const total = rows.length
    const start = Math.max(0, Number(offset) || 0), count = Math.max(1, Math.min(100, Number(limit) || 50))
    return { total, items: rows.slice(start, start + count).map(item => publicItem(item, true)) }
  }

  function remove(account, query) {
    return serial(async () => {
      const items = await load(account)
      const item = await find(account, query)
      if (!item) return false
      const next = items.filter(entry => entry !== item)
      await persist(account, next)
      loaded.set(account, next)
      if (item.type === 'media') await rm(blobFile(account, item.id), { force: true })
      return true
    })
  }

  async function stats(account) {
    await tail
    const items = await load(account)
    return {
      items: items.length,
      mediaBytes: items.reduce((sum, item) => sum + (item.type === 'media' ? item.size : 0), 0),
      collections: [...new Set(items.map(item => item.collection))].sort(),
    }
  }

  async function init() { await mkdir(root, { recursive: true, mode: 0o700 }); await readdir(root) }
  return { init, save, get, getMedia, list, remove, stats }
}
