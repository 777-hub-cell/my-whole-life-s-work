import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "jsonformat",
  description: "Validate JSON and indent it for reading.",
  usage: "jsonformat <input>",
  example: "!jsonformat {\"a\":1}",
  execute: text => JSON.stringify(json(text), null, 2),
})
