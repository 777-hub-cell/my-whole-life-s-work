import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "hexencode",
  description: "Encode UTF-8 text as hexadecimal bytes.",
  usage: "hexencode <input>",
  example: "!hexencode Hi",
  execute: text => Buffer.from(text, 'utf8').toString('hex'),
})
