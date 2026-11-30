import { simpleCommand, limitedText, useServices } from '../_simple.js'
export default simpleCommand({
  name: 'wiki', category: 'info',
  description: 'Get the English Wikipedia summary of a topic.',
  usage: 'wiki <topic>', example: '!wiki Lagos',
  async execute(text, context) {
    const topic = limitedText(text, 100)
    const data = await useServices(context).fetchJson('https://en.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(topic.replace(/\s+/g, '_')))
    if (!data || typeof data.extract !== 'string' || !data.extract) return 'No Wikipedia article was found for “' + topic + '”.'
    const title = String(data.title || topic).slice(0, 120)
    const note = data.type === 'disambiguation' ? '\n(This title can mean several things; be more specific.)' : ''
    const link = String(data.content_urls?.desktop?.page || '')
    return title + '\n' + data.extract.slice(0, 900) + note + (link.startsWith('https://en.wikipedia.org/') ? '\n' + link : '')
  },
})
