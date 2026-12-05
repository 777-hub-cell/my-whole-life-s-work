export default {
  name: 'memory',
  aliases: ['notes', 'forgetme'],
  description: 'See, or erase, what I remember about you. Use !forgetme to erase it.',
  usage: '!memory · !forgetme [word]',
  async run(ctx) {
    const memory = ctx.ai?.memory
    if (!memory) return ctx.reply('Memory is switched off.')
    const person = ctx.senderJid
    if (ctx.name === 'forgetme') {
      const removed = memory.forget(person, ctx.rawArgs)
      return ctx.reply(removed ? `Done. I forgot ${removed} thing${removed === 1 ? '' : 's'} about you.` : 'I had nothing saved about you' + (ctx.rawArgs ? ' matching that.' : '.'))
    }
    const notes = memory.list(person, { isGroup: Boolean(ctx.groupKey), chatId: ctx.sessionId + ':' + ctx.groupKey })
    if (!notes.length) return ctx.reply('I have not saved anything about you yet.')
    return ctx.reply(['*What I remember about you*', ...notes.map(note => '• ' + note), '', 'Say !forgetme to erase it, or !forgetme <word> to erase matching notes.'].join('\n'))
  },
}
