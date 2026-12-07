import test from 'node:test'
import assert from 'node:assert/strict'
import { enforceGroupMessage, groupMessageNeedsModeration } from '../lib/group/group-moderation.js'

const GROUP = '120363000000000001@g.us'
const SENDER = '2348033333333@s.whatsapp.net'

function message(text, { jid = GROUP, fromMe = false, mentionedJid, groupMentions } = {}) {
  return {
    key: { id: 'message-1', remoteJid: jid, fromMe, participant: SENDER },
    message: {
      extendedTextMessage: {
        text,
        contextInfo: {
          ...(mentionedJid ? { mentionedJid } : {}),
          ...(groupMentions ? { groupMentions } : {}),
        },
      },
    },
  }
}

test('moderation fast-path only requests metadata when an enabled policy matches', () => {
  assert.equal(groupMessageNeedsModeration({}, message('hello'), 'hello'), false)
  assert.equal(groupMessageNeedsModeration({ antiLink: true }, message('hello'), 'hello'), false)
  assert.equal(groupMessageNeedsModeration({ antiLink: true }, message('https://example.com'), 'https://example.com'), true)
  assert.equal(groupMessageNeedsModeration({ antiTag: true }, message('hi', { mentionedJid: ['2348044444444@s.whatsapp.net'] }), 'hi'), true)
  assert.equal(groupMessageNeedsModeration({ antiGroupMention: true }, message('@everyone'), '@everyone'), true)
  assert.equal(groupMessageNeedsModeration({ antiSpam: true }, message('hello'), 'hello'), true)
})

test('anti-link deletes a non-admin message only when the bot is a group admin', async () => {
  let deletes = 0
  const msg = message('Read this https://example.com')
  const blocked = await enforceGroupMessage({
    message: msg, text: 'Read this https://example.com', policy: { antiLink: true },
    senderIdentity: SENDER, senderIsAdmin: false, botIsAdmin: true,
    deleteMessage: async () => { deletes += 1 },
  })
  assert.deepEqual(blocked, { handled: true, reason: 'link', deleted: true })
  assert.equal(deletes, 1)

  const noBotAdmin = await enforceGroupMessage({
    message: msg, text: 'Read this https://example.com', policy: { antiLink: true },
    senderIdentity: SENDER, senderIsAdmin: false, botIsAdmin: false,
    deleteMessage: async () => { deletes += 1 },
  })
  assert.equal(noBotAdmin.handled, false)
  assert.equal(noBotAdmin.requiresBotAdmin, true)
  assert.equal(deletes, 1)
})

test('admins, self-sent messages and direct messages are never moderated', async () => {
  let deletes = 0
  const run = options => enforceGroupMessage({
    message: options.message, text: 'https://example.com', policy: { antiLink: true },
    senderIdentity: SENDER, senderIsAdmin: options.senderIsAdmin || false,
    botIsAdmin: true, deleteMessage: async () => { deletes += 1 },
  })
  assert.equal((await run({ message: message('https://example.com'), senderIsAdmin: true })).handled, false)
  assert.equal((await run({ message: message('https://example.com', { fromMe: true }) })).handled, false)
  assert.equal((await run({ message: message('https://example.com', { jid: '2348000000000@s.whatsapp.net' }) })).handled, false)
  assert.equal(deletes, 0)
})

test('anti-tag and group-wide mention policies identify their own reasons', async () => {
  const run = (msg, policy, text) => enforceGroupMessage({
    message: msg, text, policy, senderIdentity: SENDER, botIsAdmin: true,
    deleteMessage: async () => {},
  })
  assert.equal((await run(message('hello', { mentionedJid: ['2348044444444@s.whatsapp.net'] }), { antiTag: true }, 'hello')).reason, 'tag')
  assert.equal((await run(message('@everyone'), { antiGroupMention: true }, '@everyone')).reason, 'group-mention')
})

test('anti-spam catches repeated messages and bounds recent sender state', async () => {
  let deletes = 0
  let last
  for (let i = 0; i < 3; i += 1) {
    last = await enforceGroupMessage({
      message: message('same message'),
      text: 'same message',
      policy: { antiSpam: true },
      senderIdentity: SENDER,
      botIsAdmin: true,
      now: 1000 + i * 1000,
      deleteMessage: async () => { deletes += 1 },
    })
  }
  assert.equal(last.handled, true)
  assert.equal(last.reason, 'repeated-message-spam')
  assert.equal(deletes, 1)
})

test('anti-spam keeps its recent sender window bounded', async () => {
  for (let index = 0; index < 4100; index += 1) {
    await enforceGroupMessage({
      message: message('unique message ' + index),
      text: 'unique message ' + index,
      policy: { antiSpam: true },
      senderIdentity: String(2348000000000 + index) + '@s.whatsapp.net',
      botIsAdmin: true,
      now: 100000 + index,
      deleteMessage: async () => {},
    })
  }
  const { _test } = await import('../lib/group/group-moderation.js')
  assert.ok(_test.spamWindowSize() <= 4096)
})
