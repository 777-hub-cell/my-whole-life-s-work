import test from 'node:test'
import assert from 'node:assert/strict'
import { loadCommandRegistry, dispatchCommand } from '../src/command-registry.js'
import { startTrivia, checkTrivia, resetTrivia, TRIVIA_BANK, TRIVIA_TTL_MS } from '../commands/game/_trivia.js'
import { playRps } from '../commands/game/rps.js'
import { EIGHT_BALL_ANSWERS } from '../commands/fun/eightball.js'

const registry = await loadCommandRegistry(new URL('../commands/', import.meta.url), { scope: 'public' })
async function run(name, rawArgs = '', extra = {}) {
  const replies = []
  await registry.commands.get(name).run({ rawArgs, prefix: '!', reply: async value => replies.push(value), chatJid: '2348011111111@s.whatsapp.net', ...extra })
  return replies
}

test('fun and game commands are registered in their own categories with usage metadata', () => {
  const expected = { coinflip: 'fun', eightball: 'fun', mock: 'fun', clap: 'fun', rps: 'game', guess: 'game', trivia: 'game', answer: 'game' }
  for (const [name, category] of Object.entries(expected)) {
    const command = registry.commands.get(name)
    assert.equal(command.category, category, name)
    assert.ok(command.description && command.usage && command.example, name)
    assert.equal(command.allowGroups, true, name)
    assert.notEqual(command.adminOnly, true, name)
  }
})

test('coinflip returns only Heads or Tails and both occur', async () => {
  const seen = new Set()
  for (let i = 0; i < 200; i += 1) seen.add((await run('coinflip'))[0])
  assert.deepEqual([...seen].sort(), ['Heads', 'Tails'])
})

test('eightball echoes the question with a classic answer and validates input', async () => {
  const [reply] = await run('eightball', 'Will it rain?')
  assert.match(reply, /^Question: Will it rain\?\nAnswer: /)
  assert.ok(EIGHT_BALL_ANSWERS.includes(reply.split('Answer: ')[1]))
  assert.equal(EIGHT_BALL_ANSWERS.length, 20)
  assert.match((await run('eightball', ''))[0], /^Cannot run eightball: Provide some text\.\nUsage: !eightball <question>/)
  assert.match((await run('eightball', 'x'.repeat(201)))[0], /^Cannot run eightball: Keep it to 200 characters/)
})

test('mock alternates case on letters only and keeps other characters', async () => {
  assert.deepEqual(await run('mock', 'this is fine'), ['tHiS iS fInE'])
  assert.deepEqual(await run('mock', 'a1b2c'), ['a1B2c'])
  assert.match((await run('mock', 'x'.repeat(501)))[0], /^Cannot run mock/)
})

test('clap puts clapping hands between words and collapses whitespace', async () => {
  assert.deepEqual(await run('clap', 'great   job team'), ['great 👏 job 👏 team'])
  assert.match((await run('clap', ''))[0], /^Cannot run clap/)
})

test('rps decides every combination correctly and rejects other moves', () => {
  for (const [you, bot, outcome] of [
    ['rock', 'scissors', 'You win!'], ['paper', 'rock', 'You win!'], ['scissors', 'paper', 'You win!'],
    ['rock', 'paper', 'Aharane wins.'], ['paper', 'scissors', 'Aharane wins.'], ['scissors', 'rock', 'Aharane wins.'],
    ['rock', 'rock', 'It is a draw.'], ['paper', 'paper', 'It is a draw.'], ['scissors', 'scissors', 'It is a draw.'],
  ]) assert.equal(playRps(you, bot), 'You: ' + you + '\nAharane: ' + bot + '\n' + outcome)
})
test('rps command validates input and plays a legal round', async () => {
  assert.match((await run('rps', 'lizard'))[0], /^Cannot run rps: Choose rock, paper or scissors\./)
  assert.match((await run('rps', 'ROCK'))[0], /^You: rock\nAharane: (rock|paper|scissors)\n(You win!|Aharane wins\.|It is a draw\.)$/)
})

test('guess validates the range and reports the secret number', async () => {
  for (const bad of ['', '0', '11', 'abc', '3.5', '-1', '007x']) assert.match((await run('guess', bad))[0], /^Cannot run guess/, bad)
  const outcomes = new Set()
  for (let i = 0; i < 100; i += 1) {
    const [reply] = await run('guess', '5')
    assert.match(reply, /^(Correct! The number was 5\.|Not this time\. The number was (?!5\b)(?:[1-9]|10)\.)$/)
    outcomes.add(reply.startsWith('Correct'))
  }
  assert.ok(outcomes.has(false))
})

test('trivia bank is well formed and each answer normalises to itself', () => {
  assert.ok(TRIVIA_BANK.length >= 15)
  assert.equal(new Set(TRIVIA_BANK.map(item => item.question)).size, TRIVIA_BANK.length)
  for (const item of TRIVIA_BANK) assert.ok(item.question.endsWith('?') && item.answers.length >= 1, item.question)
})
test('trivia is scoped to the chat, accepts correct answers once, and expires', () => {
  resetTrivia()
  const t0 = 1_000_000
  startTrivia('chat-a', { now: t0, pick: () => 0 })
  assert.equal(checkTrivia('chat-b', 'canberra', { now: t0 }), null)
  assert.deepEqual(checkTrivia('chat-a', 'Sydney', { now: t0 + 1 }), { correct: false, answer: 'canberra' })
  assert.deepEqual(checkTrivia('chat-a', '  CANBERRA! ', { now: t0 + 2 }), { correct: true, answer: 'canberra' })
  assert.equal(checkTrivia('chat-a', 'canberra', { now: t0 + 3 }), null)
  startTrivia('chat-a', { now: t0, pick: () => 0 })
  assert.equal(checkTrivia('chat-a', 'canberra', { now: t0 + TRIVIA_TTL_MS }), null)
})
test('trivia and answer commands play a full round per chat', async () => {
  resetTrivia()
  assert.match((await run('answer', 'anything'))[0], /^No trivia question is active here/)
  const [asked] = await run('trivia')
  assert.match(asked, /^Trivia: .+\?\nReply with !answer <your answer> within 2 minutes\.$/)
  const question = asked.split('\n')[0].slice('Trivia: '.length)
  const item = TRIVIA_BANK.find(row => row.question === question)
  assert.match((await run('answer', 'definitely wrong zzz'))[0], /^Not quite\./)
  assert.match((await run('answer', item.answers[0]))[0], /^Correct! The answer is /)
  assert.match((await run('answer', item.answers[0]))[0], /^No trivia question is active here/)
  assert.match((await run('answer', ''))[0], /^Cannot run answer/)
})

test('fun and game commands dispatch for direct senders and in groups without admin rights', async () => {
  const jid = '2348077777777@s.whatsapp.net'
  const direct = { source: 'direct', sessionId: 'public', remoteJid: jid, senderJid: jid, message: { key: { id: 'm', remoteJid: jid, fromMe: false }, message: { conversation: '!coinflip' } } }
  const replies = []
  assert.equal(await dispatchCommand({ registry, rawText: '!coinflip', auth: direct, context: { reply: async v => replies.push(v) } }), true)
  assert.ok(['Heads', 'Tails'].includes(replies[0]))
  assert.equal(await dispatchCommand({ registry, rawText: '!coinflip', auth: { ...direct, sessionId: 'private' }, context: { reply: async v => replies.push(v) } }), false)
})
