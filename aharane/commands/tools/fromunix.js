import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "fromunix",
  description: "Convert Unix seconds to a UTC ISO timestamp.",
  usage: "fromunix <input>",
  example: "!fromunix 0",
  execute: text => new Date(integer(text,-8640000000000,8640000000000)*1000).toISOString(),
})
