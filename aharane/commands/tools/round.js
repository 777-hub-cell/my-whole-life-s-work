import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "round",
  description: "Round a number: value | decimal places (0–10).",
  usage: "round value | decimal places (0–10)",
  example: "!round 3.14159 | 2",
  execute: text => { const [value,places]=fields(text,2); const a=numbers(value); if(a.length!==1) throw new Error('Provide one number.'); return a[0].toFixed(integer(places,0,10)) },
})
