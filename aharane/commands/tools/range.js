import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "range",
  description: "Find the minimum, maximum and span.",
  usage: "range <input>",
  example: "!range 3 8 2",
  execute: text => { const a=numbers(text); return {min:Math.min(...a),max:Math.max(...a),range:Math.max(...a)-Math.min(...a)} },
})
