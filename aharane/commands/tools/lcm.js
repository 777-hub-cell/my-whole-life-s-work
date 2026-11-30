import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "lcm",
  description: "Find the least common multiple of integers.",
  usage: "lcm <input>",
  example: "!lcm 6 8",
  execute: text => { const a=numbers(text,2); if (!a.every(Number.isSafeInteger)) throw new Error('Use safe integers.'); const result=a.reduce((x,y)=> x===0 || y===0 ? 0 : Math.abs(x/gcd(x,y)*y)); if(!Number.isSafeInteger(result)) throw new Error('Result exceeds safe integer range.'); return result },
})
