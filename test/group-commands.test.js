import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { dispatchCommand } from '../src/command-registry.js'
import { createGroupContext } from '../lib/group/group-context.js'
import { createGroupStore } from '../lib/group/group-store.js'

const GROUP = '120363000000000001@g.us'
const OWNER = '2348011111111'
const owners = { publicOwnerNumber: OWNER, privateOwnerNumber: '2348022222222' }
const proof = (sender, over = {}) => ({
  source: 'direct', sessionId: 'public', ownerConfig: owners,
  message: { key: { id: 'm1', remoteJid: GROUP, fromMe: false, participant: sender + '@s.whatsapp.net' }, message: { conversation: '!x' } },
  remoteJid: GROUP, senderJid: sender + '@s.whatsapp.net',
  participantJid: sender + '@s.whatsapp.net', ...over,
})
const registryFor = command => ({ scope: 'public', commands: new Map([[command.name, command]]), canonical: [command] })
const parsed = name => ({ name, args: [], rawArgs: '' })

function run(command, { sender, isGroup = true, admin = false, over } = {}) {
  const replies = []
  let ran = false
  const context = {
    reply: async text => { replies.push(text) },
    isGroup,
    senderIsGroupAdmin: async () => admin,
  }
  const cmd = { ...command, run: async () => { ran = true } }
  return dispatchCommand({ registry: registryFor(cmd), parsed: parsed(cmd.name), prefix: '!', context, auth: proof(sender, over) })
    .then(handled => ({ handled, replies, ran }))
}

test('adminOnly: group admins and the public owner run it; members and DMs are refused with a reply', async () => {
  const command = { name: 'kick', adminOnly: true }
  const member = await run(command, { sender: '2348033333333' })
  assert.equal(member.ran, false); assert.deepEqual(member.replies, ['Only group admins can use this command.'])
  const admin = await run(command, { sender: '2348033333333', admin: true })
  assert.equal(admin.ran, true)
  const owner = await run(command, { sender: OWNER })
  assert.equal(owner.ran, true)
  const dm = await run(command, { sender: '2348033333333', isGroup: false, admin: true })
  assert.equal(dm.ran, false); assert.deepEqual(dm.replies, ['This command is for groups.'])
})

test('adminOnly fails closed when the admin check throws', async () => {
  const replies = []
  const command = { name: 'kick', adminOnly: true, run: async () => { throw new Error('must not run') } }
  const context = { reply: async t => replies.push(t), isGroup: true, senderIsGroupAdmin: async () => { throw new Error('boom') } }
  await dispatchCommand({ registry: registryFor(command), parsed: parsed('kick'), prefix: '!', context, auth: proof('2348033333333') })
  assert.deepEqual(replies, ['Only group admins can use this command.'])
})

test('ordinary public commands run for any valid participant in a group', async () => {
  const result = await run({ name: 'sticker' }, { sender: '2348033333333' })
  assert.equal(result.ran, true)
})

function groupWith(participants, { fromSender = '2348033333333', info = {}, calls = [] } = {}) {
  const sock = {
    user: { id: '2348099999999:7@s.whatsapp.net', lid: '999@lid' },
    groupMetadata: async () => ({ participants }),
    groupParticipantsUpdate: async (...args) => { calls.push(['update', ...args]) },
    groupSettingUpdate: async (...args) => { calls.push(['setting', ...args]) },
    sendMessage: async (...args) => { calls.push(['send', ...args]); return { key: { id: 'x' } } },
  }
  const message = { key: { id: 'cmd1', remoteJid: GROUP, participant: fromSender + '@s.whatsapp.net' }, message: { extendedTextMessage: { text: '!kick', contextInfo: info } } }
  return createGroupContext({
    sock, message, remoteJid: GROUP, senderIds: [message.key.participant],
    send: (content, options) => sock.sendMessage(GROUP, content, options), store: null,
  })
}

const people = [
  { id: '111@lid', phoneNumber: '2348033333333@s.whatsapp.net', admin: 'admin' },
  { id: '222@lid', phoneNumber: '2348044444444@s.whatsapp.net', admin: null },
  { id: '333@lid', phoneNumber: '2348055555555@s.whatsapp.net', admin: 'superadmin' },
  { id: '2348099999999@s.whatsapp.net', lid: '999@lid', admin: 'admin' },
]

test('senderIsGroupAdmin matches LID or phone identities against the group member list', async () => {
  assert.equal(await groupWith(people).senderIsGroupAdmin(), true)
  assert.equal(await groupWith(people, { fromSender: '2348044444444' }).senderIsGroupAdmin(), false)
  assert.equal(await groupWith(people, { fromSender: '2348000000000' }).senderIsGroupAdmin(), false)
})

test('kick resolves a mention, calls WhatsApp once, and protects the bot and the group creator', async () => {
  const calls = []
  const ctx = groupWith(people, { calls, info: { mentionedJid: ['222@lid'] } })
  const target = await ctx.groupParticipantAction('', 'remove')
  assert.equal(target.jid, '222@lid')
  assert.deepEqual(calls[0], ['update', GROUP, ['222@lid'], 'remove'])
  await assert.rejects(groupWith(people, { info: { participant: '333@lid' } }).groupParticipantAction('', 'remove'), /group creator/)
  await assert.rejects(groupWith(people, { info: { mentionedJid: ['999@lid'] } }).groupParticipantAction('', 'remove'), /myself/)
  await assert.rejects(groupWith(people).groupParticipantAction('2348077777777', 'remove'), /not in this group/)
  await assert.rejects(groupWith(people).groupParticipantAction('', 'remove'), /Mention a member/)
})

test('delete removes the replied message and then the command message itself', async () => {
  const calls = []
  const ctx = groupWith(people, { calls, info: { stanzaId: 'QUOTED1', participant: '222@lid' } })
  assert.deepEqual(await ctx.deleteRepliedMessage(), { deleted: 1 })
  const deletes = calls.filter(call => call[0] === 'send').map(call => call[2].delete)
  assert.equal(deletes.length, 2)
  assert.equal(deletes[0].id, 'QUOTED1')
  assert.equal(deletes[1].id, 'cmd1')
  assert.deepEqual((await groupWith(people).deleteRepliedMessage()).deleted, 0)
})

test('moderation needs the bot to be a group admin', async () => {
  const noBotAdmin = people.map(p => (p.lid === '999@lid' ? { ...p, admin: null } : p))
  await assert.rejects(groupWith(noBotAdmin, { info: { mentionedJid: ['222@lid'] } }).groupParticipantAction('', 'remove'), /need to be a group admin/)
  await assert.rejects(groupWith(noBotAdmin).groupSetAnnouncement(true), /need to be a group admin/)
  assert.equal(await groupWith(people).botIsGroupAdmin(), true)
  assert.equal(await groupWith(noBotAdmin).botIsGroupAdmin(), false)

  const calls = []
  const ctx = groupWith(people, { calls })
  await ctx.deleteIncomingMessage()
  const deletion = calls.find(call => call[0] === 'send')?.[2]?.delete
  assert.equal(deletion?.id, 'cmd1')
  assert.equal(deletion?.remoteJid, GROUP)
})

test('group store keeps rules and warning counts across a reload', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'aharane-groups-'))
  try {
    const store = createGroupStore({ dataDir: dir }); await store.load()
    await store.patchSettings(GROUP, { rulesText: 'Be kind.', antiLink: true, antiSpam: true })
    assert.deepEqual(await store.addWarning(GROUP, '2348044444444', 'spam'), { count: 1 })
    assert.deepEqual(await store.addWarning(GROUP, '2348044444444'), { count: 2 })
    const again = createGroupStore({ dataDir: dir }); await again.load()
    assert.equal(again.getSettings(GROUP).rulesText, 'Be kind.')
    assert.equal(again.getSettings(GROUP).antiLink, true)
    assert.equal(again.getSettings(GROUP).antiSpam, true)
    assert.equal(again.getSettings(GROUP).antiTag, false)
    assert.equal(again.warningCount(GROUP, '2348044444444'), 2)
    assert.equal(await again.clearWarnings(GROUP, '2348044444444'), true)
    assert.equal(again.warningCount(GROUP, '2348044444444'), 0)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('a targeted member is tagged with the id WhatsApp can resolve, and has a display name', async () => {
  const ctx = (info, resolveName) => {
    const calls = []
    const sock = {
      user: { id: '2348099999999:7@s.whatsapp.net', lid: '999@lid' },
      groupMetadata: async () => ({ participants: people }),
      groupParticipantsUpdate: async () => {},
      sendMessage: async () => ({ key: { id: 'x' } }),
    }
    const message = { key: { id: 'c', remoteJid: GROUP, participant: '2348033333333@s.whatsapp.net' }, message: { extendedTextMessage: { text: '!x', contextInfo: info } } }
    return createGroupContext({ sock, message, remoteJid: GROUP, senderIds: [message.key.participant], send: async () => ({}), store: null, resolveName })
  }
  const named = await ctx({ mentionedJid: ['222@lid'] }, async ids => new Map([['2348044444444', 'Bayo']])).groupParticipantAction('', 'remove')
  assert.equal(named.mentionText, '@222')      // same id as the tagged LID, so WhatsApp shows the name
  assert.equal(named.displayName, 'Bayo')
  const unnamed = await ctx({ mentionedJid: ['222@lid'] }, async () => new Map()).groupParticipantAction('', 'remove')
  assert.equal(unnamed.displayName, '2348044444444')   // number only when no name is known
  const broken = await ctx({ mentionedJid: ['222@lid'] }, async () => { throw new Error('x') }).groupParticipantAction('', 'remove')
  assert.equal(broken.displayName, '2348044444444')
})
