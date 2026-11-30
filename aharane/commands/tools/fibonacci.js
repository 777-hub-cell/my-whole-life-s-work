import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "fibonacci",
  description: "Calculate a Fibonacci number (F0 = 0).",
  usage: "fibonacci <input>",
  example: "!fibonacci 10",
  execute: text => { const n=integer(text,0,2000); let a=0n,b=1n; for(let i=0;i<n;i++) [a,b]=[b,a+b]; return a.toString() },
})
