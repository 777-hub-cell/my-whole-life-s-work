import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "urldecode",
  description: "Decode a percent-encoded URL component.",
  usage: "urldecode <input>",
  example: "!urldecode hello%20Lagos",
  execute: text => decodeURIComponent(text),
})
