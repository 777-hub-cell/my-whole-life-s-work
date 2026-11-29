import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "weekday",
  description: "Find the UTC weekday of an ISO date.",
  usage: "weekday <input>",
  example: "!weekday 2026-01-01",
  execute: text => isoDate(text.trim()).toLocaleDateString('en-US',{weekday:'long',timeZone:'UTC'}),
})
