import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "sum",
  description: "Add finite numbers.",
  usage: "sum <input>",
  example: "!sum 2 3 5",
  execute: text => numbers(text).reduce((a,b)=>a+b,0),
})
