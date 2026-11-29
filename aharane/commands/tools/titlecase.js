import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "titlecase",
  description: "Capitalize the first letter of each word.",
  usage: "titlecase <input>",
  example: "!titlecase hello LAGOS",
  execute: text => text.toLocaleLowerCase('en').replace(/\b\p{L}/gu, c => c.toLocaleUpperCase('en')),
})
