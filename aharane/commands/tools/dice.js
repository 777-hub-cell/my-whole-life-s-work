import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "dice",
  description: "Roll a number of dice: count | sides.",
  usage: "dice count | sides",
  example: "!dice 2 | 6",
  execute: text => {const [count,sides]=fields(text,2); const n=integer(count,1,50),s=integer(sides,2,10000);const rolls=Array.from({length:n},()=>randomInt(1,s+1));return {rolls,total:rolls.reduce((a,b)=>a+b,0)}},
})
