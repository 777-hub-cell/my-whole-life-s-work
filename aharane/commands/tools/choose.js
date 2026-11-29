import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "choose",
  description: "Choose one option with a cryptographic random generator.",
  usage: "choose <input>",
  example: "!choose Tea | Coffee",
  execute: text => {const a=text.split('|').map(v=>v.trim()).filter(Boolean);if(a.length<2||a.length>100)throw new Error('Provide 2–100 options separated by |.');return randomChoice(a)},
})
