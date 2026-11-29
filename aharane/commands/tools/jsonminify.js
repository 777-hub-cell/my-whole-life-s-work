import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "jsonminify",
  description: "Validate JSON and remove unnecessary whitespace.",
  usage: "jsonminify <input>",
  example: "!jsonminify { \"a\": 1 }",
  execute: text => JSON.stringify(json(text)),
})
