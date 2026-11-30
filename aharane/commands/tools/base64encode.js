import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "base64encode",
  description: "Encode UTF-8 text as Base64.",
  usage: "base64encode <input>",
  example: "!base64encode Lagos",
  execute: text => Buffer.from(text, 'utf8').toString('base64'),
})
