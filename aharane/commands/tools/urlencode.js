import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "urlencode",
  description: "Percent-encode a URL component.",
  usage: "urlencode <input>",
  example: "!urlencode hello Lagos",
  execute: text => encodeURIComponent(text),
})
