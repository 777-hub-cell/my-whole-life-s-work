import test from 'node:test'
import assert from 'node:assert/strict'
import { isSafeMessageUpsert } from '../src/policy.js'
import { patchBaileysReceiveSource } from '../scripts/apply-baileys-consented-view-once-resend.mjs'

const ORIGINAL_BLOCK = `if (unavailableType === 'bot_unavailable_fanout' ||
                            unavailableType === 'hosted_unavailable_fanout' ||
                            unavailableType === 'view_once_unavailable_fanout') {
                            logger.debug({ msgId: msg.key.id, unavailableType }, 'skipping placeholder resend for excluded unavailable type');
                            acked = true;
                            return sendMessageAck(node);
                        }`

test('Baileys patch only enables view-once resend behind the runtime consent setting', () => {
  const patched = patchBaileysReceiveSource(ORIGINAL_BLOCK)
  assert.match(patched, /config\\.allowViewOncePlaceholderResend === true/)
  assert.match(patched, /msg\\.key\\.isViewOnce = true/)
  assert.match(patched, /unavailableType === 'view_once_unavailable_fanout' && !consentedViewOnceResend/)
  assert.equal(patchBaileysReceiveSource(patched), patched)
})

test('Baileys patch fails closed if the pinned dependency source changes', () => {
  assert.throws(() => patchBaileysReceiveSource('unexpected upstream source'), /Unsupported @itsliaaa\\/baileys/)
})

test('ordinary notify upserts remain accepted', () => {
  assert.equal(isSafeMessageUpsert({ type: 'notify', messages: [{ key: { id: 'normal' } }] }), true)
})

test('requestId recovery upserts require View Once identity on every message', () => {
  assert.equal(isSafeMessageUpsert({ type: 'notify', requestId: 'pdo-123', messages: [{ key: { id: 'once', isViewOnce: true } }] }), true)
  assert.equal(isSafeMessageUpsert({ type: 'notify', requestId: 'pdo-123', messages: [{ key: { id: 'normal' } }] }), false)
  assert.equal(isSafeMessageUpsert({ type: 'notify', requestId: 'pdo-123', messages: [] }), false)
  assert.equal(isSafeMessageUpsert({ type: 'append', requestId: 'pdo-123', messages: [{ key: { id: 'once', isViewOnce: true } }] }), false)
})
