import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "uuid",
  description: "Generate 1–10 random version 4 UUIDs.",
  usage: "uuid <input>",
  example: "!uuid 1",
  execute: text => Array.from({length:integer(text,1,10)},()=>randomUUID()).join('\n'),
})
