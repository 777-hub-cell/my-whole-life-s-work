import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "extracturls",
  description: "Extract HTTP and HTTPS links without fetching them.",
  usage: "extracturls <input>",
  example: "!extracturls visit https://example.com now",
  execute: text => { const found = text.match(/https?:\/\/[^\s<>]+/gi) || []; if (!found.length) throw new Error('No HTTP or HTTPS links found.'); return [...new Set(found)].join('\n') },
})
