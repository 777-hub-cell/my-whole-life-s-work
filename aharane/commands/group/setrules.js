function bodyFromRaw(ctx) {
  return String(ctx.rawArgs || ctx.args.join(' ')).trim()
}

export default {
  name:'setrules',
  description:'Set or clear the rules Tilly shows in this group.',
  usage:'!setrules <rules|clear>',
  adminOnly:true,
  async run(ctx) {
    if (!ctx.groupKey) return ctx.reply('This one is for groups.')
    const body = bodyFromRaw(ctx)
    if (!body) return ctx.reply('Use !setrules <rules>. Multiline rules are supported.')
    if (body.toLowerCase() === 'clear') {
      await ctx.groupPolicySet({ rulesText:'' })
      return ctx.reply('Group rules cleared.')
    }
    await ctx.groupPolicySet({ rulesText:body.slice(0,6000) })
    return ctx.reply('Group rules updated. Members can read them with !rules.')
  },
}
