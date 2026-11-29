import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { textCommand, requireText, numbers, integer, fields, isoDate, json, gcd, randomChoice } from '../_helpers.js'

export default textCommand({
  name: "contrast",
  description: "Calculate WCAG contrast ratio: hex | hex.",
  usage: "contrast hex | hex",
  example: "!contrast #000000 | #ffffff",
  execute: text => {const luminance=v=>{v=v.replace(/^#/,'');if(!/^[a-f0-9]{6}$/i.test(v))throw new Error('Use six-digit hex colours.');const c=[0,2,4].map(i=>parseInt(v.slice(i,i+2),16)/255).map(n=>n<=0.04045?n/12.92:((n+0.055)/1.055)**2.4);return c[0]*0.2126+c[1]*0.7152+c[2]*0.0722};const [a,b]=fields(text,2).map(luminance);return ((Math.max(a,b)+0.05)/(Math.min(a,b)+0.05)).toFixed(2)+':1'},
})
