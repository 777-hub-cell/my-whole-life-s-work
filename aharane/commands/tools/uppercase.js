import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "uppercase",
  description: "Convert text to uppercase.",
  usage: "uppercase <input>",
  example: "!uppercase hello Lagos",
  execute: text => text.toLocaleUpperCase('en'),
})
