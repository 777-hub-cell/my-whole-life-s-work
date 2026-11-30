import { randomInt } from 'node:crypto'
import { simpleCommand } from '../_simple.js'
export default simpleCommand({
  name: 'coinflip', category: 'fun',
  description: 'Flip a fair coin.',
  usage: 'coinflip', example: '!coinflip',
  execute: () => randomInt(2) === 0 ? 'Heads' : 'Tails',
})
