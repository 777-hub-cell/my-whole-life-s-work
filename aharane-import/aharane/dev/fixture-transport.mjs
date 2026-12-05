export * from '@itsliaaa/baileys'
import { EventEmitter } from 'node:events'
import { randomUUID } from 'node:crypto'

export default function fixtureSocket({ auth }) {
  const ev = new EventEmitter()
  if (process.send && process.env.AHARANE_TEST_IPC === '1') {
    const account = auth.creds.me.name
    const user = { ...auth.creds.me }
    const receive = packet => {
      if (packet.account === account) ev.emit('messages.upsert', packet.upsert)
    }
    process.on('message', receive)
    const timer = setImmediate(() => {
      ev.emit('connection.update', { connection: 'open' })
      process.send({ ready: account })
    })
    return {
      ev, user,
      async sendMessage(jid, content) {
        const id = randomUUID()
        process.send({ sent: account, jid, text: content.text || '', id })
        if (content.text === 'synthetic ambiguous send') throw new Error('Synthetic interrupted response')
        return { key: { remoteJid: jid, id, fromMe: true }, message: { conversation: content.text || '' },
          messageTimestamp: Math.floor(Date.now() / 1000) }
      },
      end() { clearImmediate(timer); process.off('message', receive); ev.removeAllListeners() },
    }
  }
  const timer = setImmediate(() => ev.emit('connection.update', { connection: 'connecting', qr: 'synthetic-unlinkable-fixture' }))
  return {
    ev,
    requestPairingCode: async () => 'TESTCODE',
    end() { clearImmediate(timer); ev.removeAllListeners() },
  }
}
