export default {
  name: 'summary',
  aliases: ['recap', 'tldr'],
  description: 'Summarise what happened in this group (default 24h, max 48h).',
  usage: '!summary [12h | 2d | 90m]',
  async run(ctx) {
    if (!ctx.groupKey) return ctx.reply('This one is for groups.')
    const ai = ctx.ai
    if (!ai?.summarizeGroup) return ctx.reply('Summaries are not available right now.')
    const result = await ai.summarizeGroup({ jid: ctx.groupKey, hours: ai.parseHours(ctx.rawArgs, 24) })
    return ctx.reply(ai.formatSummary(result))
  },
}
