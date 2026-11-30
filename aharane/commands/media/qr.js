import { simpleCommand, limitedText, useServices, useImageSender } from '../_simple.js'
export default simpleCommand({
  name: 'qr', category: 'media',
  description: 'Turn text or a link into a QR code image.',
  usage: 'qr <text or link>', example: '!qr https://example.com',
  async execute(text, context) {
    const value = limitedText(text, 300)
    const services = useServices(context)
    const send = useImageSender(context)
    const image = await services.fetchImage('https://api.qrserver.com/v1/create-qr-code/?size=480x480&margin=12&format=png&data=' + encodeURIComponent(value))
    await send(image, 'QR code')
    return null
  },
})
