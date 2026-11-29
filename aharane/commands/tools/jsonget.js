import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "jsonget",
  description: "Read a dot-separated own-property path: JSON | path.",
  usage: "jsonget JSON | path",
  example: "!jsonget {\"a\":{\"b\":3}} | a.b",
  execute: text => { const [source,path] = fields(text,2); let value=json(source); for (const key of path.split('.')) { if (!value || typeof value!=='object' || !Object.hasOwn(value,key)) throw new Error('Path not found.'); value=value[key] } return JSON.stringify(value) },
})
