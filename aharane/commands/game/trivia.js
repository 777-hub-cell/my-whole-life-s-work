import { simpleCommand } from '../_simple.js'
import { startTrivia, TRIVIA_TTL_MS } from './_trivia.js'
export default simpleCommand({
  name: 'trivia', category: 'game',
  description: 'Ask a trivia question for this chat; reply with !answer.',
  usage: 'trivia', example: '!trivia',
  execute: (_text, { chatJid }) => 'Trivia: ' + startTrivia(String(chatJid || 'direct')) + '\nReply with !answer <your answer> within ' + TRIVIA_TTL_MS / 60000 + ' minutes.',
})
