import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "hexdecode",
  description: "Decode hexadecimal bytes as valid UTF-8.",
  usage: "hexdecode <input>",
  example: "!hexdecode 4869",
  execute: text => { const value = text.trim(); if (!/^(?:[a-f0-9]{2})+$/i.test(value)) throw new Error('Provide pairs of hexadecimal digits.'); return new TextDecoder('utf-8',{fatal:true}).decode(Buffer.from(value,'hex')) },
})
