import { randomInt } from 'node:crypto'
export const TRIVIA_TTL_MS = 120_000
const MAX_ACTIVE = 1000
export const TRIVIA_BANK = Object.freeze([
  ['What is the capital city of Australia?', ['canberra']],
  ['What is the chemical symbol for gold?', ['au']],
  ['Which is the largest planet in our Solar System?', ['jupiter']],
  ['Which element has atomic number 1?', ['hydrogen']],
  ['What is the capital city of Canada?', ['ottawa']],
  ['What is the capital city of Nigeria?', ['abuja']],
  ['What is the capital city of Manitoba?', ['winnipeg']],
  ['Which planet is known as the Red Planet?', ['mars']],
  ['How many sides does a hexagon have?', ['6', 'six']],
  ['How many bits are in a byte?', ['8', 'eight']],
  ['What is the square root of 144?', ['12', 'twelve']],
  ['What is binary 1010 in decimal?', ['10', 'ten']],
  ['Who wrote the novel Things Fall Apart?', ['chinua achebe', 'achebe']],
  ['What is the hardest naturally occurring substance?', ['diamond']],
  ['What gas do plants absorb from the air for photosynthesis?', ['carbon dioxide', 'co2']],
  ['In which ocean is the island nation of Madagascar?', ['indian', 'indian ocean']],
].map(([question, answers]) => Object.freeze({ question, answers: Object.freeze(answers) })))
const active = new Map()
const normalize = value => String(value || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim()
function sweep(now) {
  for (const [chat, entry] of active) if (entry.expiresAt <= now) active.delete(chat)
}
export function startTrivia(chat, { now = Date.now(), pick = () => randomInt(TRIVIA_BANK.length) } = {}) {
  sweep(now)
  if (!active.has(chat) && active.size >= MAX_ACTIVE) throw new Error('Too many active trivia games. Try again shortly.')
  const item = TRIVIA_BANK[pick()]
  active.set(chat, { item, expiresAt: now + TRIVIA_TTL_MS })
  return item.question
}
/** Returns null when this chat has no live question, otherwise whether the guess was right. */
export function checkTrivia(chat, guess, { now = Date.now() } = {}) {
  sweep(now)
  const entry = active.get(chat)
  if (!entry) return null
  const correct = entry.item.answers.includes(normalize(guess))
  if (correct) active.delete(chat)
  return { correct, answer: entry.item.answers[0] }
}
export const resetTrivia = () => active.clear()
