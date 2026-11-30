export default {
  name: 'ping',
  category: 'general',
  allowGroups: true,
  usage: 'ping',
  example: '!ping',
  description: 'Check whether Aharane is online.',
  async run({ reply }) {
    await reply('Aharane is online.')
  },
}
