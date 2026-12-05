export default {
  name: 'delete',
  aliases: ['del'],
  description: 'Delete a replied message (bot must be a group admin).',
  usage: '!delete (reply to a message)',
  adminOnly: true,
  async run(ctx) {
    if (!ctx.groupKey) return ctx.reply('This one is for groups.')
    try {
      const result = await ctx.deleteRepliedMessage()
      if (result?.deleted > 0) return // Success is silent.
      return ctx.reply(result?.error || 'Reply to the message you want deleted.')
    } catch (error) { return ctx.reply(error?.message || 'I could not delete that message.') }
  },
}
