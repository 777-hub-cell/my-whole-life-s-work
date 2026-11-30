import { simpleCommand, limitedText, useServices } from '../_simple.js'
export default simpleCommand({
  name: 'country', category: 'info',
  description: 'Show capital, region, population, languages and currency of a country.',
  usage: 'country <name>', example: '!country Ghana',
  async execute(text, context) {
    const name = limitedText(text, 60)
    const rows = await useServices(context).fetchJson('https://restcountries.com/v3.1/name/' + encodeURIComponent(name) + '?fields=name,capital,region,population,languages,currencies')
    const list = Array.isArray(rows) ? rows : []
    const row = list.find(r => String(r?.name?.common || '').toLowerCase() === name.toLowerCase()) || list[0]
    if (!row?.name?.common) return 'No country named “' + name + '” was found.'
    const currencies = Object.values(row.currencies || {}).map(c => c?.name).filter(Boolean).join(', ') || 'Unknown'
    const languages = Object.values(row.languages || {}).filter(Boolean).slice(0, 6).join(', ') || 'Unknown'
    return [row.name.common + (row.name.official ? ' — ' + row.name.official : ''),
      'Capital: ' + ((row.capital || []).join(', ') || 'None'),
      'Region: ' + (row.region || 'Unknown'),
      'Population: ' + (Number.isFinite(row.population) ? row.population.toLocaleString('en-US') : 'Unknown'),
      'Languages: ' + languages, 'Currency: ' + currencies].join('\n')
  },
})
