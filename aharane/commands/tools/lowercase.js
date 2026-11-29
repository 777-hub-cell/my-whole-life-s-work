import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "lowercase",
  description: "Convert text to lowercase.",
  usage: "lowercase <input>",
  example: "!lowercase HELLO Lagos",
  execute: text => text.toLocaleLowerCase('en'),
})
