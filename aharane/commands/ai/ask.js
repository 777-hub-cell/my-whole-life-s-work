import { simpleCommand, limitedText, useServices } from '../_simple.js'
export default simpleCommand({
  name: 'ask', category: 'ai',
  description: 'Ask the AI a question (needs an AI key on the server).',
  usage: 'ask <question>', example: '!ask Why is the sky blue?',
  async execute(text, context) {
    return useServices(context).ai.ask(limitedText(text, 1500), 'answer', context.chatJid)
  },
})
