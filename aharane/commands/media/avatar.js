import { simpleCommand, limitedText, useServices, useImageSender } from '../_simple.js'
export default simpleCommand({
  name: 'avatar', category: 'media',
  description: 'Generate a cartoon avatar picture from any word or name.',
  usage: 'avatar <word or name>', example: '!avatar sunrise',
  async execute(text, context) {
    const seed = limitedText(text, 40)
    const services = useServices(context)
    const send = useImageSender(context)
    const image = await services.fetchImage('https://api.dicebear.com/9.x/adventurer/png?size=384&seed=' + encodeURIComponent(seed))
    await send(image, 'Avatar for “' + seed + '”')
    return null
  },
})
