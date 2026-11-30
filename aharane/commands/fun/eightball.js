import { randomInt } from 'node:crypto'
import { simpleCommand, limitedText } from '../_simple.js'
export const EIGHT_BALL_ANSWERS = Object.freeze([
  'It is certain.', 'It is decidedly so.', 'Without a doubt.', 'Yes, definitely.', 'You may rely on it.',
  'As I see it, yes.', 'Most likely.', 'Outlook good.', 'Yes.', 'Signs point to yes.',
  'Reply hazy, try again.', 'Ask again later.', 'Better not tell you now.', 'Cannot predict now.', 'Concentrate and ask again.',
  "Don't count on it.", 'My reply is no.', 'My sources say no.', 'Outlook not so good.', 'Very doubtful.',
])
export default simpleCommand({
  name: 'eightball', category: 'fun',
  description: 'Ask the magic 8-ball a yes/no question.',
  usage: 'eightball <question>', example: '!eightball Will it rain today?',
  execute: text => 'Question: ' + limitedText(text, 200) + '\nAnswer: ' + EIGHT_BALL_ANSWERS[randomInt(EIGHT_BALL_ANSWERS.length)],
})
