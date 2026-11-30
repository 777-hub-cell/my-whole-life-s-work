import { randomInt } from 'node:crypto'
import { simpleCommand, InputError } from '../_simple.js'
const MOVES = Object.freeze(['rock', 'paper', 'scissors'])
const BEATS = Object.freeze({ rock: 'scissors', paper: 'rock', scissors: 'paper' })
export function playRps(move, botMove = MOVES[randomInt(MOVES.length)]) {
  const outcome = move === botMove ? 'It is a draw.' : BEATS[move] === botMove ? 'You win!' : 'Aharane wins.'
  return 'You: ' + move + '\nAharane: ' + botMove + '\n' + outcome
}
export default simpleCommand({
  name: 'rps', category: 'game',
  description: 'Play rock, paper, scissors against Aharane.',
  usage: 'rps <rock|paper|scissors>', example: '!rps rock',
  execute: text => {
    const move = text.toLowerCase()
    if (!MOVES.includes(move)) throw new InputError('Choose rock, paper or scissors.')
    return playRps(move)
  },
})
