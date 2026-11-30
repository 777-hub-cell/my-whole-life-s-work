import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "sha256",
  description: "Calculate a SHA-256 text digest.",
  usage: "sha256 <input>",
  example: "!sha256 abc",
  execute: text => createHash('sha256').update(text).digest('hex'),
})
