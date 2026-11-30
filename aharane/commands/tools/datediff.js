import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "datediff",
  description: "Find elapsed days: start | end.",
  usage: "datediff start | end",
  example: "!datediff 2026-01-01 | 2026-01-04",
  execute: text => {const [a,b]=fields(text,2);return (isoDate(b)-isoDate(a))/86400000+' days'},
})
