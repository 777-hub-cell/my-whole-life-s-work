import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "variance",
  description: "Calculate population variance.",
  usage: "variance <input>",
  example: "!variance 2 4 6",
  execute: text => { const a=numbers(text); const mean=a.reduce((s,n)=>s+n,0)/a.length; return a.reduce((s,n)=>s+(n-mean)**2,0)/a.length },
})
