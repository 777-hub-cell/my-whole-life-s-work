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
    assert.equal(text(msg(stub, { pushName: 'Admin Bob', messageStubParameters: ['2348012345678@s.whatsapp.net'] })), 'A participant ' + tail)
    assert.equal(text(msg(stub, { pushName: 'Admin Bob', messageStubParameters: ['Chidi'] })), 'Chidi ' + tail)
  }
})

test('non-group chats and unrelated stub types produce no system text', () => {
  assert.equal(text({ key: { remoteJid: '234801@s.whatsapp.net' }, messageStubType: S.GROUP_PARTICIPANT_LEAVE }), '')
  assert.equal(text(msg(S.REVOKE)), '')
})
