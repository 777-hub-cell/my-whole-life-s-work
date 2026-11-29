import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "reverse",
  description: "Reverse Unicode code points in text.",
  usage: "reverse <input>",
  example: "!reverse Hello 👋",
  execute: text => Array.from(text).reverse().join(''),
})
