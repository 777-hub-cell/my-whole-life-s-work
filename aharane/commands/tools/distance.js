import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "distance",
  description: "Convert distances: value | from | to (m, km, mi, ft, in).",
  usage: "distance value | from | to (m, km, mi, ft, in)",
  example: "!distance 1 | km | m",
  execute: text => {const [v,from,to]=fields(text,3); const units={m:1,km:1000,mi:1609.344,ft:0.3048,in:0.0254};if(!Object.hasOwn(units,from)||!Object.hasOwn(units,to)) throw new Error('Supported units: m, km, mi, ft, in.'); const a=numbers(v);if(a.length!==1)throw new Error('Provide one distance.');return a[0]*units[from]/units[to]+' '+to},
})
