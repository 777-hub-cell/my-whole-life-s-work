const WIKI_API = 'https://en.wikipedia.org/w/api.php'
const USER_AGENT = 'Aharane/1.0 (+https://github.com/777-hub-cell/my-whole-life-s-work)'

function clean(value, max = 1800) {
  return String(value ?? '').replace(/\\s+/g, ' ').trim().slice(0, max)
}

async function wikiJson(params) {
  const url = new URL(WIKI_API)
  for (const [key, value] of Object.entries({
    format: 'json',
    formatversion: '2',
    origin: '*',
    ...params,
  })) url.searchParams.set(key, String(value))

  const response = await fetch(url, {
    headers: {
      'user-agent': USER_AGENT,
      accept: 'application/json',
      'accept-language': 'en-US,en;q=0.9',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(12_000),
  })
  if (!response.ok) throw new Error(`Wikipedia returned HTTP ${response.status}.`)
  const data = await response.json()
  if (data?.error) throw new Error(data.error.info || 'Wikipedia request failed.')
  return data
}

async function wikipediaArticle(query) {
  const search = await wikiJson({
    action: 'query',
    list: 'search',
    srsearch: clean(query, 240),
    srnamespace: 0,
    srlimit: 5,
    srprop: 'snippet',
  })
  const top = search?.query?.search?.find(item => item?.pageid && item?.title)
  if (!top) return null

  const pageData = await wikiJson({
    action: 'query',
    pageids: top.pageid,
    prop: 'extracts|info',
    exintro: '1',
    explaintext: '1',
    exsectionformat: 'plain',
    inprop: 'url',
  })
  const page = (Array.isArray(pageData?.query?.pages) ? pageData.query.pages : [])
    .find(item => !item?.missing)
  if (!page) return null

  const title = clean(page.title || top.title, 220)
  const extract = clean(page.extract, 1800)
  const url = clean(page.fullurl, 1800) ||
    'https://en.wikipedia.org/wiki/' + encodeURIComponent(title.replace(/ /g, '_'))
  return title && extract ? { title, extract, url } : null
}

export default {
  name: 'wiki',
  aliases: ['wikipedia'],
  description: 'Search Wikipedia and return a short article summary.',
  usage: '!wiki <topic>',
  async run({ args, reply }) {
    const query = clean(Array.isArray(args) ? args.join(' ') : '', 240)
    if (!query) return reply('Usage: !wiki <topic>')

    try {
      const article = await wikipediaArticle(query)
      if (!article) return reply(`I could not find a Wikipedia article for “${query}”.`)
      return reply([`📚 ${article.title}`, '', article.extract, '', article.url].join('\\n'))
    } catch (error) {
      return reply(error?.message || 'Wikipedia lookup failed. Please try again.')
    }
  },
}
