// Owner-only switch for the chat AI (the bot's replies, memory and group summaries).
// Runs from the private account's self-chat, e.g.:
//   .ai off dm              .ai off groups            .ai off all
//   .ai off group Football  .ai on group 1203630...   .ai status      .ai groups [name]
const GROUP_ID = /^(\d{10,}(?:-\d+)?)(@g\.us)?$/

const TARGETS = {
  dm: 'dm', dms: 'dm', direct: 'dm', private: 'dm', chats: 'dm',
  groups: 'groups', 'all-groups': 'groups', allgroups: 'groups',
  all: 'all', everything: 'all', everywhere: 'all',
  group: 'group', here: 'group',
}
const on = value => (value ? '✅ on' : '⛔ off')

function statusText(status, names = new Map()) {
  const lines = ['*AI status*', `Direct chats: ${on(status.dm)}`, `Groups (default): ${on(status.groups)}`]
  const exceptions = Object.entries(status.overrides)
  if (exceptions.length) {
    lines.push('Group exceptions:')
    for (const [jid, value] of exceptions) lines.push(`• ${names.get(jid) || jid.replace('@g.us', '')}: ${on(value)}`)
  }
  return lines.join('\n')
}

async function resolveGroup(ai, query) {
  const direct = query.match(GROUP_ID)
  if (direct) return { jid: direct[1] + '@g.us', name: '' }
  const found = (await ai.findGroups(query)) || []
  const wanted = query.toLowerCase()
  const exact = found.filter(group => String(group.name).toLowerCase() === wanted)
  const matches = exact.length === 1 ? exact : found
  if (matches.length === 1) return { jid: matches[0].jid, name: matches[0].name }
  if (!matches.length) return { error: `I could not find a group matching "${query}". Try ".ai groups" to see them.` }
  const rows = matches.slice(0, 8).map(group => `• ${group.name} (${group.jid.replace('@g.us', '').slice(-6)})`)
  return { error: ['More than one group matches. Use more of the name, or the last digits of the id:', ...rows].join('\n') }
}

export default {
  name: 'ai',
  description: 'Turn the chat AI on or off for DMs, all groups, or one group.',
  usage: '.ai on|off [dm|groups|all|group <name or id>] · .ai status · .ai groups',
  async run(ctx) {
    const ai = ctx.ai
    if (!ai?.switch) return ctx.reply('The AI switch is not available right now.')
    const [first = 'status', second = '', ...rest] = ctx.args.map(value => String(value))
    const action = first.toLowerCase()

    if (action === 'status') return ctx.reply(statusText(ai.switch.status()))

    // ".ai groups on|off" means the same as ".ai on|off groups".
    if (action === 'groups' && ['on', 'off'].includes(second.toLowerCase())) return this.run({ ...ctx, args: [second, 'groups', ...rest] })
    if (action === 'groups' || action === 'list') {
      const filter = [second, ...rest].join(' ').trim()
      const groups = ((await ai.findGroups(filter)) || []).slice(0, 25)
      if (!groups.length) return ctx.reply('No groups found' + (filter ? ' matching "' + filter + '".' : ' yet.'))
      return ctx.reply(['*Groups*', ...groups.map(group => `• ${group.name} (${group.jid.replace('@g.us', '').slice(-6)}): ${on(ai.switch.allowed({ isGroup: true, jid: group.jid }))}`)].join('\n'))
    }

    if (!['on', 'off'].includes(action)) {
      return ctx.reply('Use: .ai on|off [dm|groups|all|group <name>] · .ai status · .ai groups')
    }
    const value = action === 'on'
    const target = TARGETS[second.toLowerCase()] || (second ? '' : 'all')
    if (!target) return ctx.reply('Say where: dm, groups, all, or group <name or id>.')

    if (target === 'group') {
      const query = rest.join(' ').trim()
      if (!query) return ctx.reply('Which group? Use the name or the id: .ai ' + action + ' group Football')
      const group = await resolveGroup(ai, query)
      if (group.error) return ctx.reply(group.error)
      await ai.switch.set('group', value, group.jid)
      return ctx.reply(`${on(value)} in ${group.name || 'that group'}.\n\n` + statusText(ai.switch.status(), new Map([[group.jid, group.name]])))
    }
    await ai.switch.set(target, value)
    const where = { dm: 'direct chats', groups: 'all groups', all: 'direct chats and all groups' }[target]
    return ctx.reply(`${on(value)} for ${where}.\n\n` + statusText(ai.switch.status()))
  },
}
