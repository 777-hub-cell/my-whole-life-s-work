import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "base64decode",
  description: "Decode canonical Base64 as valid UTF-8 text.",
  usage: "base64decode <input>",
  example: "!base64decode TGFnb3M=",
  execute: text => { const value = text.trim(); if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) throw new Error('Invalid Base64.'); const bytes = Buffer.from(value, 'base64'); if (bytes.toString('base64') !== value) throw new Error('Noncanonical Base64.'); return new TextDecoder('utf-8', {fatal:true}).decode(bytes) },
})
