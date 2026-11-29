import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "gcd",
  description: "Find the greatest common divisor of integers.",
  usage: "gcd <input>",
  example: "!gcd 24 18",
  execute: text => { const a=numbers(text,2); if (!a.every(Number.isSafeInteger)) throw new Error('Use safe integers.'); return a.reduce(gcd) },
})
