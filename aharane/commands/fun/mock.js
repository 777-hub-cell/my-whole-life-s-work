import { simpleCommand, limitedText } from '../_simple.js'
export default simpleCommand({
  name: 'mock', category: 'fun',
  description: 'Write text in aLtErNaTiNg cAsE.',
  usage: 'mock <text>', example: '!mock this is fine',
  execute: text => {
    let upper = false
    return [...limitedText(text, 500)].map(char => {
      if (!/\p{L}/u.test(char)) return char
      upper = !upper
      return upper ? char.toLocaleLowerCase() : char.toLocaleUpperCase()
    }).join('')
  },
})
