import { targetArg } from '../../lib/group/targets.js'

export default {
  name:'kick',
  description:'Remove a member from the group.',
  usage:'!kick @user',
  adminOnly:true,
  async run(ctx) {
    if (!ctx.groupKey) return ctx.reply('This one is for groups.')
    try {
      const target = await ctx.groupParticipantAction?.(targetArg(ctx.args), 'remove')
      return ctx.replyWithMentions('✅ Removed *' + (target.displayName || target.mentionText) + '* from the group.', [target.jid])
    } catch (error) { return ctx.reply(error?.message || 'I could not remove that member.') }
  },
}
