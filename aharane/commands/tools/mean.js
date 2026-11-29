import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "mean",
  description: "Calculate the arithmetic mean.",
  usage: "mean <input>",
  example: "!mean 2 4 6",
  execute: text => { const values=numbers(text); return values.reduce((a,b)=>a+b,0)/values.length },
})
