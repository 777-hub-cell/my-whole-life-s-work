import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "median",
  description: "Calculate the median.",
  usage: "median <input>",
  example: "!median 8 1 4 2",
  execute: text => { const a=numbers(text).sort((a,b)=>a-b); const i=Math.floor(a.length/2); return a.length%2?a[i]:(a[i-1]+a[i])/2 },
})
