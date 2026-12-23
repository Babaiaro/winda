// The Winda reader: downloads a page and pulls out its readable text as sections of paragraphs.

const UA = `WindaSearch/0.2 (${process.env.WINDA_CONTACT || 'local development'})`
const TIMEOUT = 7000
const MAX_BYTES = 1_500_000
const SKIP_SECTIONS = /^(see also|references|external links|further reading|notes|bibliography|sources|citations|footnotes|works cited)$/i

// Pages already read stay in memory for an hour, so repeat questions don't re-download them.
const pageCache = new Map()
const PAGE_TTL = 60 * 60 * 1000

/** Returns { title, sections: [{ heading, paragraphs: [string] }] } or null. */
export async function readPage(url) {
  const hit = pageCache.get(url)
  if (hit && Date.now() - hit.at < PAGE_TTL) return hit.page
  const page = await readPageUncached(url)
  if (page) {
    pageCache.set(url, { at: Date.now(), page })
    if (pageCache.size > 300) pageCache.delete(pageCache.keys().next().value)
  }
  return page
}

async function readPageUncached(url) {
  let u
  try { u = new URL(url) } catch { return null }
  if (!/^https?:$/.test(u.protocol) || isPrivateHost(u.hostname)) return null

  if (/(^|\.)wikipedia\.org$/.test(u.hostname) && u.pathname.startsWith('/wiki/')) {
    return readWikipedia(u)
  }
  return readHtml(u)
}

async function fetchText(url, accept = 'text/html', retries = 2) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetchOnce(url, accept)
    if (res !== 429 || attempt >= retries) return res === 429 ? null : res
    await new Promise((r) => setTimeout(r, 800 * 2 ** attempt))   // site says slow down: wait, then retry
  }
}

async function fetchOnce(url, accept) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT)
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: accept }, signal: ctrl.signal, redirect: 'follow' })
    if (r.status === 429) return 429
    if (!r.ok) return null
    const type = r.headers.get('content-type') || ''
    if (!/html|json|text\/plain/.test(type)) return null
    const reader = r.body.getReader()
    const chunks = []
    let size = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      if (size > MAX_BYTES) { ctrl.abort(); break }
      chunks.push(value)
    }
    return new TextDecoder().decode(Buffer.concat(chunks))
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

// Wikipedia offers clean plain text through its API, which beats scraping its HTML.
async function readWikipedia(u) {
  const lang = u.hostname.split('.')[0]
  const title = decodeURIComponent(u.pathname.slice('/wiki/'.length))
  const params = new URLSearchParams({
    action: 'query', prop: 'extracts', explaintext: '1', redirects: '1', titles: title, format: 'json',
  })
  const raw = await fetchText(`https://${lang}.wikipedia.org/w/api.php?${params}`, 'application/json')
  if (!raw) return null
  const page = Object.values(JSON.parse(raw).query?.pages || {})[0]
  if (!page?.extract) return null

  const sections = [{ heading: 'Introduction', paragraphs: [] }]
  let skipping = false
  for (const line of page.extract.split('\n')) {
    const h = line.match(/^(={2,})\s*(.+?)\s*\1$/)
    if (h) {
      const level = h[1].length
      if (level === 2) skipping = SKIP_SECTIONS.test(h[2])
      if (!skipping) sections.push({ heading: h[2], paragraphs: [] })
      continue
    }
    if (!skipping && line.trim().length > 40) sections[sections.length - 1].paragraphs.push(line.trim())
  }
  return { title: page.title, sections: sections.filter((s) => s.paragraphs.length) }
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…',
  rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', copy: '©', reg: '®', deg: '°', middot: '·' }
const decode = (s) => s
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => safeChar(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => safeChar(parseInt(d, 10)))
  .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m)
const safeChar = (n) => { try { return String.fromCodePoint(n) } catch { return '' } }
const strip = (html) => decode(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()

async function readHtml(u) {
  let html = await fetchText(u.href)
  if (!html) return null

  const title = strip(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || u.hostname)
  // Prefer the page's main content if it marks one.
  const main = html.match(/<(article|main)\b[\s\S]*?<\/\1>/i)?.[0]
  if (main && main.length > 2000) html = main

  html = html.replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|svg|template|iframe|header|footer|nav|aside|form|button|select|figure)\b[\s\S]*?<\/\1>/gi, ' ')

  const sections = [{ heading: title, paragraphs: [] }]
  const re = /<(h[23]|p|li|blockquote)\b[^>]*>([\s\S]*?)<\/\1>/gi
  let m
  while ((m = re.exec(html)) && sections.reduce((n, s) => n + s.paragraphs.length, 0) < 400) {
    const text = strip(m[2])
    if (m[1].toLowerCase().startsWith('h')) {
      if (text && text.length < 120) sections.push({ heading: text, paragraphs: [] })
    } else if (text.length > 60 && /[.!?]["”)]?$/.test(text) && !/cookie|subscribe|sign up|newsletter|javascript/i.test(text)) {
      sections[sections.length - 1].paragraphs.push(text)
    }
  }
  const kept = sections.filter((s) => s.paragraphs.length && !SKIP_SECTIONS.test(s.heading))
  return kept.length ? { title, sections: kept } : null
}

function isPrivateHost(h) {
  return h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') ||
    /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.)/.test(h) || h === '[::1]' || /^\[?(fc|fd|fe80)/i.test(h)
}
