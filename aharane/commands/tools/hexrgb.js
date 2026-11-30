import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "hexrgb",
  description: "Convert a six-digit hex colour to RGB.",
  usage: "hexrgb <input>",
  example: "!hexrgb #ff8000",
  execute: text => {const v=text.trim().replace(/^#/,'');if(!/^[a-f0-9]{6}$/i.test(v))throw new Error('Use six hexadecimal colour digits.');return 'rgb('+[0,2,4].map(i=>parseInt(v.slice(i,i+2),16)).join(', ')+')'},
})
