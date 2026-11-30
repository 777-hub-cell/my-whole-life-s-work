import { simpleCommand, InputError, useServices } from '../_simple.js'
export default simpleCommand({
  name: 'define', category: 'info',
  description: 'Look up the English dictionary definitions of a word.',
  usage: 'define <word>', example: '!define resilient',
  async execute(text, context) {
    const word = text.toLowerCase()
    if (!/^[a-z][a-z'-]{0,39}$/.test(word)) throw new InputError('Give a single English word of letters only.')
    const data = await useServices(context).fetchJson('https://api.dictionaryapi.dev/api/v2/entries/en/' + encodeURIComponent(word))
    const entry = Array.isArray(data) ? data[0] : null
    const lines = []
    for (const meaning of entry?.meanings || []) {
      const definition = meaning?.definitions?.[0]?.definition
      if (meaning?.partOfSpeech && definition) lines.push(String(meaning.partOfSpeech) + ': ' + String(definition).slice(0, 240))
      if (lines.length === 3) break
    }
    if (!lines.length) return 'No definition was found for “' + word + '”.'
    return word + '\n' + lines.join('\n')
  },
})
