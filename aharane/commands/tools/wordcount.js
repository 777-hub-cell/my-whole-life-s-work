import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "wordcount",
  description: "Count words, Unicode characters and lines.",
  usage: "wordcount <input>",
  example: "!wordcount Hello Lagos\nToday",
  execute: text => ({words: text.trim().split(/\s+/u).length, characters: Array.from(text).length, lines: text.split(/\r?\n/).length}),
})
