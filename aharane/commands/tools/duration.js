import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "duration",
  description: "Format a duration given in whole seconds.",
  usage: "duration <input>",
  example: "!duration 3661",
  execute: text => {const s=integer(text,0,3155760000); return Math.floor(s/3600)+'h '+Math.floor(s%3600/60)+'m '+s%60+'s'},
})
