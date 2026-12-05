export default {
  name: 'ping',
  description: 'Check whether Tilly is online.',
  async run({ reply }) {
    await reply('Tilly is online.')
  },
}
