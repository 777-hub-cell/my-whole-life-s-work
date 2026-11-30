export default {
  name: 'help',
  category: 'general',
  allowGroups: true,
  description: 'Discover permitted public commands by category or show a command usage.',
  usage: 'help [command]',
  example: '!help temperature',
  async run({reply,commandList,rawArgs,prefix}) {
    const commands=commandList().sort((a,b)=>a.name.localeCompare(b.name))
    if (rawArgs.trim()) {
      const query=rawArgs.trim().replace(/^!/, '').toLowerCase()
      const command=commands.find(c=>c.name===query || c.aliases?.includes(query))
      await reply(command ? [command.name+' — '+command.description, 'Usage: '+prefix+command.usage, 'Example: '+command.example].join('\n') : 'No permitted command found. Use '+prefix+'help to list commands.')
      return
    }
    const groups=new Map()
    for(const command of commands) {
      const category=command.category || 'general'
      if(!groups.has(category)) groups.set(category,[])
      groups.get(category).push(prefix+command.name+' — '+command.description)
    }
    await reply(['Aharane commands:',...[...groups].flatMap(([category,rows])=>['\n'+category.toUpperCase(),...rows]),'\nUse '+prefix+'help <command> for usage.'].join('\n'))
  },
}
