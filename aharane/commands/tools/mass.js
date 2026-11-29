import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "mass",
  description: "Convert mass: value | from | to (g, kg, lb, oz).",
  usage: "mass value | from | to (g, kg, lb, oz)",
  example: "!mass 1 | kg | g",
  execute: text => {const [v,from,to]=fields(text,3);const units={g:1,kg:1000,lb:453.59237,oz:28.349523125};if(!Object.hasOwn(units,from)||!Object.hasOwn(units,to))throw new Error('Supported units: g, kg, lb, oz.');const a=numbers(v);if(a.length!==1)throw new Error('Provide one mass.');return a[0]*units[from]/units[to]+' '+to},
})
