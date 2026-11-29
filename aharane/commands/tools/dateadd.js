import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "dateadd",
  description: "Add whole days to an ISO date: date | days.",
  usage: "dateadd date | days",
  example: "!dateadd 2026-01-01 | 2",
  execute: text => {const [source,days]=fields(text,2);const d=isoDate(source);d.setUTCDate(d.getUTCDate()+integer(days,-100000,100000));return d.toISOString().slice(0,10)},
})
