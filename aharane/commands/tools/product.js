import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "product",
  description: "Multiply finite numbers.",
  usage: "product <input>",
  example: "!product 2 3 5",
  execute: text => numbers(text).reduce((a,b)=>a*b,1),
})
