import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "unix",
  description: "Convert an ISO date to Unix seconds.",
  usage: "unix <input>",
  example: "!unix 2026-01-01",
  execute: text => Math.floor(isoDate(text.trim()).getTime()/1000),
})
