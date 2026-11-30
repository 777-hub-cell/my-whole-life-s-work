import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "percentage",
  description: "Calculate a percentage: percent | amount.",
  usage: "percentage percent | amount",
  example: "!percentage 15 | 200",
  execute: text => {const [a,b]=fields(text,2).map(v=>{const n=numbers(v); if(n.length!==1) throw new Error('Provide one number per field.'); return n[0]}); return a*b/100},
})
