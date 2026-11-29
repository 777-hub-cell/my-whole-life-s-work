import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "sha512",
  description: "Calculate a SHA-512 text digest.",
  usage: "sha512 <input>",
  example: "!sha512 abc",
  execute: text => createHash('sha512').update(text).digest('hex'),
})
