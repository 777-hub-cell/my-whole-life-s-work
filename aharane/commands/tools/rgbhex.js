import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "rgbhex",
  description: "Convert RGB channels to a hex colour.",
  usage: "rgbhex <input>",
  example: "!rgbhex 255 128 0",
  execute: text => {const a=numbers(text,3);if(a.length!==3||!a.every(n=>Number.isInteger(n)&&n>=0&&n<=255))throw new Error('Use exactly three integer channels from 0–255.');return '#'+a.map(n=>n.toString(16).padStart(2,'0')).join('')},
})
