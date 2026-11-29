import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "uniquelines",
  description: "Remove duplicate lines while preserving order.",
  usage: "uniquelines <input>",
  example: "!uniquelines a\nb\na",
  execute: text => [...new Set(text.split(/\r?\n/))].join('\n'),
})
