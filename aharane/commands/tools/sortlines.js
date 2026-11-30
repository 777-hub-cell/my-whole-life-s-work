import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "sortlines",
  description: "Sort lines using English collation.",
  usage: "sortlines <input>",
  example: "!sortlines zebra\napple",
  execute: text => text.split(/\r?\n/).sort((a,b) => a.localeCompare(b, 'en')).join('\n'),
})
