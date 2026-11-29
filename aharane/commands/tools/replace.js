import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "replace",
  description: "Replace every literal occurrence: text | find | replacement.",
  usage: "replace text | find | replacement",
  example: "!replace hello world | world | Lagos",
  execute: text => { const [value, find, replacement] = fields(text, 3); return value.split(find).join(replacement) },
})
