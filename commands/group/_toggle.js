function parseToggle(value) {
  const normalized = String(value || '').trim().toLowerCase()
  if (['on', 'enable', 'enabled', 'yes', '1'].includes(normalized)) return true
  if (['off', 'disable', 'disabled', 'no', '0'].includes(normalized)) return false
  return null
}

export function createGroupToggleCommand({ name, setting, label, description }) {
  return {
    name,
    description,
    usage: '!' + name + ' <on|off>',
    adminOnly: true,
    async run(ctx) {
      if (!ctx.groupKey) return ctx.reply('This one is for groups.')
      const enabled = parseToggle(ctx.args?.[0])
      if (enabled === null) {
        const current = ctx.groupPolicyGet?.() || {}
        return ctx.reply(label + ' is ' + (current[setting] ? 'ON' : 'OFF') + '.\nUse !' + name + ' on or !' + name + ' off.')
      }
      const next = await ctx.groupPolicySet?.({ [setting]: enabled })
      return ctx.reply(label + ' is now ' + (next?.[setting] ? 'ON' : 'OFF') + '.')
    },
  }
}
