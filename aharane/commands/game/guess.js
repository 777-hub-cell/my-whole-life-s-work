import { randomInt } from 'node:crypto'
import { simpleCommand, InputError } from '../_simple.js'
export default simpleCommand({
  name: 'guess', category: 'game',
  description: 'Guess a number from 1 to 10; Aharane picks one at random.',
  usage: 'guess <1-10>', example: '!guess 7',
  execute: text => {
    if (!/^\d{1,2}$/.test(text) || Number(text) < 1 || Number(text) > 10) throw new InputError('Guess a whole number from 1 to 10.')
    const secret = randomInt(1, 11)
    return Number(text) === secret ? 'Correct! The number was ' + secret + '.' : 'Not this time. The number was ' + secret + '.'
  },
})
