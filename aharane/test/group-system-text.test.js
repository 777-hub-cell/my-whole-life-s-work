import test from 'node:test'
import assert from 'node:assert/strict'
import { WAMessageStubType as S } from '@itsliaaa/baileys'
import { groupSystemNotificationText as text } from '../src/group-system-text.js'

const group = '120363000000000001@g.us'
const msg = (stub, extra = {}) => ({ key: { remoteJid: group }, messageStubType: stub, ...extra })

test('a leave event names the sender, who is the person that left', () => {
  assert.equal(text(msg(S.GROUP_PARTICIPANT_LEAVE, { pushName: 'Ada' })), 'Ada left the group.')
})

test('removal, add, promote and demote never name the acting admin as the affected person', () => {
  for (const [stub, tail] of [
    [S.GROUP_PARTICIPANT_REMOVE, 'was removed from the group.'],
    [S.GROUP_PARTICIPANT_ADD, 'was added to the group.'],
    [S.GROUP_PARTICIPANT_PROMOTE, 'was made a group admin.'],
    [S.GROUP_PARTICIPANT_DEMOTE, 'is no longer a group admin.'],
  ]) {
    assert.equal(text(msg(stub, { pushName: 'Admin Bob', messageStubParameters: ['2348012345678@s.whatsapp.net'] })), '+2348012345678 ' + tail)
    assert.equal(text(msg(stub, { pushName: 'Admin Bob', messageStubParameters: ['2348012345678:12@s.whatsapp.net'] })), '+2348012345678 ' + tail)
    assert.equal(text(msg(stub, { pushName: 'Admin Bob', messageStubParameters: ['Chidi'] })), 'Chidi ' + tail)
    assert.equal(text(msg(stub, { pushName: 'Admin Bob', messageStubParameters: ['123456789012345@lid'] })), 'A participant ' + tail)
    assert.equal(text(msg(stub, { pushName: 'Admin Bob' })), 'A participant ' + tail)
  }
})

test('non-group chats and unrelated stub types produce no system text', () => {
  assert.equal(text({ key: { remoteJid: '234801@s.whatsapp.net' }, messageStubType: S.GROUP_PARTICIPANT_LEAVE }), '')
  assert.equal(text(msg(S.REVOKE)), '')
})

test('LID-addressed JSON parameters show the phone number when one is supplied', () => {
  const withPhone = JSON.stringify({ id: '123456789012345@lid', phoneNumber: '2348012345678@s.whatsapp.net' })
  const lidOnly = JSON.stringify({ id: '123456789012345@lid' })
  assert.equal(text(msg(S.GROUP_PARTICIPANT_ADD, { pushName: 'Admin Bob', messageStubParameters: [withPhone] })), '+2348012345678 was added to the group.')
  assert.equal(text(msg(S.GROUP_PARTICIPANT_ADD, { messageStubParameters: [lidOnly] })), 'A participant was added to the group.')
  assert.equal(text(msg(S.GROUP_PARTICIPANT_ADD, { messageStubParameters: ['{not json'] })), 'A participant was added to the group.')
})

test('several affected participants are listed, pluralised and bounded', () => {
  const phone = n => '23480000000' + String(n).padStart(2, '0') + '@s.whatsapp.net'
  assert.equal(text(msg(S.GROUP_PARTICIPANT_ADD, { messageStubParameters: [phone(1), phone(2)] })), '+2348000000001, +2348000000002 were added to the group.')
  assert.equal(text(msg(S.GROUP_PARTICIPANT_REMOVE, { messageStubParameters: [1, 2, 3, 4, 5].map(phone) })), '+2348000000001, +2348000000002, +2348000000003 and 2 others were removed from the group.')
  assert.equal(text(msg(S.GROUP_PARTICIPANT_PROMOTE, { messageStubParameters: ['1@lid', '2@lid'] })), '2 participants were made group admins.')
  assert.equal(text(msg(S.GROUP_PARTICIPANT_DEMOTE, { messageStubParameters: [phone(1), phone(1)] })), '+2348000000001 is no longer a group admin.')
})

test('a leave event without a sender name falls back to the affected participant', () => {
  assert.equal(text(msg(S.GROUP_PARTICIPANT_LEAVE, { messageStubParameters: ['2348012345678@s.whatsapp.net'] })), '+2348012345678 left the group.')
  assert.equal(text(msg(S.GROUP_PARTICIPANT_LEAVE)), 'A participant left the group.')
})
