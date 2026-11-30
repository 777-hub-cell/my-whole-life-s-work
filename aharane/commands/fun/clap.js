import { simpleCommand, limitedText } from '../_simple.js'
export default simpleCommand({
  name: 'clap', category: 'fun',
  description: 'Put clapping hands between every word.',
  usage: 'clap <text>', example: '!clap great job team',
  execute: text => limitedText(text, 300).split(/\s+/).join(' 👏 '),
})
