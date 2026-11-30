import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "factorial",
  description: "Calculate a factorial from 0 through 500.",
  usage: "factorial <input>",
  example: "!factorial 5",
  execute: text => { const n=integer(text,0,500); let result=1n; for(let i=2n;i<=BigInt(n);i++) result*=i; return result.toString() },
})
