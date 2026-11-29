import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "jsonkeys",
  description: "List the top-level keys of a JSON object.",
  usage: "jsonkeys <input>",
  example: "!jsonkeys {\"a\":1,\"b\":2}",
  execute: text => { const value=json(text); if (!value || typeof value!=='object' || Array.isArray(value)) throw new Error('Provide a JSON object.'); return Object.keys(value).join('\n') },
})
