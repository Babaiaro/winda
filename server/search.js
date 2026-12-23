// Search providers. Each returns { provider, total, results: [{ title, url, displayUrl, snippet, favicon }] }

const PER_PAGE = 10
const UA = `WindaSearch/0.2 (${process.env.WINDA_CONTACT || 'local development'})`

const stripTags = (s = '') =>
  s.replace(/<[^>]*>/g, '')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')

const faviconFor = (url) => {
  try { return `https://icons.duckduckgo.com/ip3/${new URL(url).hostname}.ico` } catch { return null }
}

const displayUrl = (url) => {
  try {
    const u = new URL(url)
    const parts = u.pathname.split('/').filter(Boolean).map(decodeURIComponent)
    return [u.hostname.replace(/^www\./, ''), ...parts].join(' › ')
  } catch { return url }
}

// Simple in-memory cache so repeat searches are instant and save API quota.
const cache = new Map()
const TTL = 10 * 60 * 1000

async function brave(q, page) {
  const params = new URLSearchParams({ q, count: PER_PAGE, offset: page - 1, safesearch: 'moderate' })
  const r = await fetch(`https://api.search.brave.com/res/v1/web/search?${params}`, {
    headers: { Accept: 'application/json', 'X-Subscription-Token': process.env.BRAVE_API_KEY },
  })
  if (!r.ok) throw new Error(`Brave ${r.status}: ${await r.text()}`)
  const data = await r.json()
  const results = (data.web?.results || []).map((x) => ({
    title: stripTags(x.title),
    url: x.url,
    displayUrl: displayUrl(x.url),
    snippet: stripTags(x.description),
    favicon: x.meta_url?.favicon || faviconFor(x.url),
    age: x.age || null,
  }))
  return { provider: 'Brave Search', total: null, results, hasMore: !!data.query?.more_results_available }
}

async function wikipedia(q, page) {
  const params = new URLSearchParams({
    action: 'query', list: 'search', srsearch: q, srlimit: PER_PAGE,
    sroffset: (page - 1) * PER_PAGE, srprop: 'snippet|timestamp', format: 'json',
  })
  let r
  for (let attempt = 0; attempt < 3; attempt++) {
    r = await fetch(`https://en.wikipedia.org/w/api.php?${params}`, { headers: { 'User-Agent': UA } })
    if (r.status !== 429) break
    await new Promise((res) => setTimeout(res, 800 * 2 ** attempt))
  }
  if (!r.ok) throw new Error(`Wikipedia ${r.status}`)
  const data = await r.json()
  const total = data.query?.searchinfo?.totalhits ?? 0
  const results = (data.query?.search || []).map((x) => {
    const url = `https://en.wikipedia.org/wiki/${encodeURIComponent(x.title.replace(/ /g, '_'))}`
    return {
      title: x.title,
      url,
      displayUrl: displayUrl(url),
      snippet: stripTags(x.snippet) + '…',
      favicon: 'https://en.wikipedia.org/static/favicon/wikipedia.ico',
      age: x.timestamp ? new Date(x.timestamp).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : null,
    }
  })
  return { provider: 'Wikipedia', total, results, hasMore: page * PER_PAGE < total }
}

export async function search(q, page = 1) {
  const key = `${q.toLowerCase()}|${page}`
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < TTL) return hit.data

  const data = process.env.BRAVE_API_KEY ? await brave(q, page) : await wikipedia(q, page)
  cache.set(key, { at: Date.now(), data })
  if (cache.size > 500) cache.delete(cache.keys().next().value)
  return data
}
