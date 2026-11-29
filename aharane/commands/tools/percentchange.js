import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "percentchange",
  description: "Calculate percentage change: old | new.",
  usage: "percentchange old | new",
  example: "!percentchange 100 | 125",
  execute: text => { const [a,b]=fields(text,2).map(v=>{const n=numbers(v); if(n.length!==1) throw new Error('Provide one number per field.'); return n[0]}); if(a===0) throw new Error('The old value cannot be zero.'); return ((b-a)/Math.abs(a)*100)+'%' },
})
