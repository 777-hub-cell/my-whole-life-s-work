import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "temperature",
  description: "Convert Celsius/Fahrenheit: value | C or F.",
  usage: "temperature value | C or F",
  example: "!temperature 100 | C",
  execute: text => { const [v,u]=fields(text,2); const a=numbers(v); if(a.length!==1) throw new Error('Provide one temperature.'); if(u.toUpperCase()==='C') return (a[0]*9/5+32)+' °F'; if(u.toUpperCase()==='F') return ((a[0]-32)*5/9)+' °C'; throw new Error('Unit must be C or F.') },
})
