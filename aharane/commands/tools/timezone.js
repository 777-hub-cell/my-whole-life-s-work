import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "timezone",
  description: "Format an ISO timestamp in an IANA time zone: date | zone.",
  usage: "timezone date | zone",
  example: "!timezone 2026-01-01T12:00:00Z | Africa/Lagos",
  execute: text => {const [date,zone]=fields(text,2);return new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(isoDate(date))},
})
