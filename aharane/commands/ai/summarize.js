import { simpleCommand, limitedText, useServices } from '../_simple.js'
export default simpleCommand({
  name: 'summarize', category: 'ai',
  description: 'Summarise a pasted text in a few sentences (needs an AI key on the server).',
  usage: 'summarize <text>', example: '!summarize <paste a long paragraph>',
  async execute(text, context) {
    return useServices(context).ai.ask(limitedText(text, 1500), 'summarize', context.chatJid)
  },
})
