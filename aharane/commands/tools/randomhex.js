import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "randomhex",
  description: "Generate 1–128 cryptographically random bytes as hex.",
  usage: "randomhex <input>",
  example: "!randomhex 16",
  execute: text => randomBytes(integer(text,1,128)).toString('hex'),
})
