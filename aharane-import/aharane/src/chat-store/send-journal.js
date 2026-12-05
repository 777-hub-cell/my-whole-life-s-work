import { accountId, safeJid } from '../chat-message.js'
import { createHash, randomUUID } from 'node:crypto'
import { chmod, readFile, rename, unlink, writeFile } from 'node:fs/promises'

// Idempotent send journal: remembers client message ids so a retried send is never delivered twice.
export function createSendJournal(ctx) {
  const { enqueue, ensureReady, sendKeyFiles } = ctx

    async function readSendKeys(account) {
      return readFile(sendKeyFiles[account], 'utf8')
        .then(JSON.parse)
        .catch(error => {
          if (error?.code === 'ENOENT') return {}
          throw error
        })
    }

    async function writeSendKeys(account, value) {
      const temporary = sendKeyFiles[account] + '.' + randomUUID() + '.tmp'
      try {
        await writeFile(temporary, JSON.stringify(value), { encoding: 'utf8', mode: 0o600, flag: 'wx' })
        await rename(temporary, sendKeyFiles[account])
        await chmod(sendKeyFiles[account], 0o600)
      } finally {
        await unlink(temporary).catch(() => {})
      }
    }

    async function beginIdempotentSend(id, { clientMessageId, jid: jidValue, text, quotedMessageId = '' } = {}) {
      const account = accountId(id)
      const jid = safeJid(jidValue)
      const key = String(clientMessageId || '')
      if (!jid || !/^[A-Za-z0-9_-]{8,128}$/.test(key)) {
        throw Object.assign(new Error('A valid client message id and conversation are required.'), { status: 400 })
      }
      const content = String(text || '')
      const quote = String(quotedMessageId || '')
      const payloadHash = createHash('sha256').update(JSON.stringify({ jid, text: content, quotedMessageId: quote })).digest('hex')
      await ensureReady(account)
      return enqueue(account, async () => {
        const entries = await readSendKeys(account)
        const existing = entries[key]
        if (existing) {
          if (existing.payloadHash !== payloadHash || existing.jid !== jid) {
            throw Object.assign(new Error('This client message id was already used for different message content.'), { status: 409 })
          }
          if (existing.state === 'sent') return { state: 'sent', messageId: existing.messageId || '' }
          return { state: 'uncertain', messageId: existing.messageId || '' }
        }
        entries[key] = {
          clientMessageId: key,
          jid,
          payloadHash,
          state: 'sending',
          messageId: '',
          createdAt: Date.now(),
          updatedAt: Date.now(),
        }
        await writeSendKeys(account, entries)
        return { state: 'sending', messageId: '' }
      })
    }

    async function beginIdempotentMediaSend(id, {
      clientMessageId, jid: jidValue, mimeType, fileName, caption = '',
      sha256, sizeBytes, isVoiceNote = false, durationSeconds = 0,
    } = {}) {
      const account = accountId(id)
      const jid = safeJid(jidValue)
      const key = String(clientMessageId || '')
      if (!jid || !/^[A-Za-z0-9_-]{8,128}$/.test(key)) {
        throw Object.assign(new Error('A valid client message id and conversation are required.'), { status: 400 })
      }
      const digest = String(sha256 || '')
      if (!/^[a-f0-9]{64}$/.test(digest) || !Number.isSafeInteger(Number(sizeBytes)) || Number(sizeBytes) <= 0) {
        throw Object.assign(new Error('A valid attachment digest and size are required.'), { status: 400 })
      }
      const payloadHash = createHash('sha256').update(JSON.stringify({
        jid, mimeType: String(mimeType || ''), fileName: String(fileName || ''),
        caption: String(caption || ''), sha256: digest, sizeBytes: Number(sizeBytes),
        isVoiceNote: isVoiceNote === true, durationSeconds: Math.max(0, Number(durationSeconds) || 0),
      })).digest('hex')
      await ensureReady(account)
      return enqueue(account, async () => {
        const entries = await readSendKeys(account)
        const existing = entries[key]
        if (existing) {
          if (existing.payloadHash !== payloadHash || existing.jid !== jid) {
            throw Object.assign(new Error('This client media id was already used for different attachment content.'), { status: 409 })
          }
          if (existing.state === 'sent') return { state: 'sent', messageId: existing.messageId || '' }
          return { state: 'uncertain', messageId: existing.messageId || '' }
        }
        entries[key] = {
          clientMessageId: key, jid, payloadHash, state: 'sending', messageId: '',
          createdAt: Date.now(), updatedAt: Date.now(), kind: 'media',
        }
        await writeSendKeys(account, entries)
        return { state: 'sending', messageId: '' }
      })
    }

    async function completeIdempotentSend(id, clientMessageId, messageId) {
      const account = accountId(id), key = String(clientMessageId || '')
      if (!/^[A-Za-z0-9_-]{8,128}$/.test(key)) throw Object.assign(new Error('Invalid client message id.'), { status: 400 })
      if (!String(messageId || '').trim()) throw Object.assign(new Error('WhatsApp did not return a message identifier. Delivery is uncertain.'), { status: 502 })
      return enqueue(account, async () => {
        const entries = await readSendKeys(account)
        const existing = entries[key]
        if (!existing) throw Object.assign(new Error('The send intent was not found.'), { status: 404 })
        if (existing.state === 'sent' && existing.messageId && existing.messageId !== String(messageId || '')) {
          throw Object.assign(new Error('The client message id resolved to a different WhatsApp message.'), { status: 409 })
        }
        existing.state = 'sent'
        existing.messageId = String(messageId || '').slice(0, 256)
        existing.updatedAt = Date.now()
        await writeSendKeys(account, entries)
        return { state: 'sent', messageId: existing.messageId }
      })
    }

    async function getIdempotentSend(id, clientMessageId) {
      const account = accountId(id), key = String(clientMessageId || '')
      if (!/^[A-Za-z0-9_-]{8,128}$/.test(key)) return null
      const entries = await readSendKeys(account)
      const row = entries[key]
      return row ? { state: row.state, messageId: row.messageId || '' } : null
    }

  return { beginIdempotentMediaSend, beginIdempotentSend, completeIdempotentSend, getIdempotentSend }
}
