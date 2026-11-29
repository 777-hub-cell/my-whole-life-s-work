import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "trimlines",
  description: "Remove outer whitespace from each line.",
  usage: "trimlines <input>",
  example: "!trimlines  first \n second ",
  execute: text => text.split(/\r?\n/).map(line => line.trim()).join('\n'),
})
