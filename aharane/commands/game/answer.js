import { simpleCommand, limitedText } from '../_simple.js'
import { checkTrivia } from './_trivia.js'
export default simpleCommand({
  name: 'answer', category: 'game',
  description: 'Answer the current trivia question in this chat.',
  usage: 'answer <your answer>', example: '!answer Canberra',
  execute: (text, { chatJid }) => {
    const result = checkTrivia(String(chatJid || 'direct'), limitedText(text, 100))
    if (!result) return 'No trivia question is active here. Start one with !trivia.'
    return result.correct ? 'Correct! The answer is ' + result.answer + '.' : 'Not quite. Try again with !answer <your answer>.'
  },
})
