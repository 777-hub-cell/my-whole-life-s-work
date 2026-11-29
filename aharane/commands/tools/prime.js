import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "prime",
  description: "Check whether an integer is prime.",
  usage: "prime <input>",
  example: "!prime 97",
  execute: text => { const n=integer(text,0,1000000000); let prime=n>=2; for(let d=2;prime&&d*d<=n;d++) if(n%d===0) prime=false; return n + (prime?' is prime.':' is not prime.') },
})
