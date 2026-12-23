// Winda Engine: Winda's own research engine. No outside AI service.
// Search → read pages → score every sentence → pick the best, varied, corroborated ones → cited answer.
import { search } from '../search.js'
import { readPage } from './reader.js'
import { score, pickDiverse, questionType } from './rank.js'
import { sentences, terms, cleanSentence, escapeMd, STOPWORDS, tokenize } from './text.js'

const PAGES_TO_READ = 6
const PRONOUN_START = /^(it|this|these|that|those|they|he|she|his|her|its|their|such|however|also|but)\b/i
const QUESTION_WORDS = /^(what|who|whom|when|where|why|how|which|is|are|was|were|do|does|did|can|could|should|tell me( about)?|explain|define)\b\s*/i

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** Turn "what is the boiling point of water?" into "boiling point water" for the search step. */
export function keywordQuery(q) {
  const words = tokenize(q.replace(QUESTION_WORDS, ''))
  const kept = words.filter((w) => !STOPWORDS.has(w))
  return (kept.length ? kept : words).join(' ')
}

/** Runs one research job, calling emit(event) as it goes. Returns when done. */
export async function runResearch(question, emit, isCancelled = () => false) {
  const started = Date.now()

  // 1. Search.
  const kw = keywordQuery(question)
  emit({ type: 'search', query: kw })
  let results = (await search(kw, 1)).results
  if (results.length < 3 && kw !== question) {
    emit({ type: 'search', query: question })
    const more = (await search(question, 1)).results
    results = dedupe([...results, ...more])
  }
  if (!results.length) {
    emit({ type: 'error', error: 'Winda found no pages about this. Try different words.' })
    return
  }
  emit({ type: 'sources', sources: results.map((r) => ({ url: r.url, title: r.title, age: r.age })) })
  if (isCancelled()) return

  // 2. Read the top pages in parallel.
  const toRead = results.slice(0, PAGES_TO_READ)
  const docs = (await mapLimit(toRead, 3, async (r, i) => {
    if (isCancelled()) return null
    emit({ type: 'fetch', url: r.url })
    const page = await readPage(r.url)
    if (!page) return null
    emit({ type: 'sources', sources: [{ url: r.url, title: page.title || r.title, read: true }] })
    return { ...page, url: r.url, title: page.title || r.title, rank: i }
  })).filter(Boolean)
  if (isCancelled()) return

  if (!docs.length) {
    emit({ type: 'error', error: 'Winda found pages but could not read any of them. Try again in a moment.' })
    return
  }

  // 3. Break every page into sentences and score them all.
  // Pages whose title matches the question closely ("Nuclear fusion") count for more than
  // related pages ("Cold fusion", "Fusion power").
  const qSet = new Set(terms(question))
  const docVec = (doc) => {
    const v = new Map()
    for (const sec of doc.sections) for (const p of sec.paragraphs) for (const t of terms(p)) v.set(t, (v.get(t) || 0) + 1)
    return v
  }
  const vecs = docs.map(docVec)
  for (const [i, doc] of docs.entries()) {
    const t = new Set(terms(doc.title.replace(/\s[-–—|·:].*$/, '')))
    let inter = 0
    for (const x of t) if (qSet.has(x)) inter++
    const titleMatch = inter / ((t.size + qSet.size - inter) || 1)
    // Topic check: does this page talk about the same things as the best-matching page?
    // ("The Vaccines", a rock band, shares a title word with "Vaccine" but little else.)
    const sameTopic = i === 0 ? 1 : cosine(vecs[0], vecs[i])
    doc.weight = (0.5 + 0.5 * titleMatch) * (0.25 + 0.75 * Math.min(1, sameTopic * 1.6)) * (i === 0 ? 1.1 : 1)
  }
  const candidates = []
  docs.forEach((doc, docIndex) => {
    let position = 0
    doc.sections.forEach((section, sectionIndex) => {
      for (const para of section.paragraphs) {
        for (const raw of sentences(para)) {
          const text = cleanSentence(raw)
          if (text.length < 40 || text.length > 600 || !/[.!?]["”)]?$/.test(text)) { position++; continue }
          candidates.push({ text, terms: terms(text), doc, docWeight: doc.weight, docIndex, sectionIndex, section: section.heading, position, inLead: sectionIndex === 0 })
          position++
        }
      }
    })
  })

  const ranked = score(question, candidates, docs.length, kw)
  for (const c of ranked) if (PRONOUN_START.test(c.text)) c.score *= 0.7   // weak on its own, out of context
  ranked.sort((a, b) => b.score - a.score)
  if (process.env.WINDA_DEBUG) {
    for (const c of ranked.slice(0, 8)) {
      console.log(c.score.toFixed(2), `doc${c.docIndex} w${c.docWeight.toFixed(2)} pos${c.position} lead${+c.inLead}`, c.text.slice(0, 110))
    }
  }
  emit({ type: 'note', text: `Compared ${candidates.length.toLocaleString()} sentences from ${docs.length} pages` })

  const qCount = new Set(terms(question)).size
  if (!ranked.length || ranked[0].matched / Math.max(qCount, 1) < 0.5) {
    emit({ type: 'error', error: 'Winda read the pages but did not find a clear answer. Try rephrasing, or use fewer, more specific words.' })
    return
  }

  // 4. Choose a varied set of strong sentences and write the answer.
  // For "what is" / "who is" questions, a true definition makes the best opening line.
  const definition = ranked.find((c) => c.defines)
  if (definition) ranked.splice(ranked.indexOf(definition), 1) && ranked.unshift(definition)
  const chosen = pickDiverse(ranked, 7)
  const [lead, ...rest] = chosen

  // Lead paragraph: the best sentence, plus the sentence right after it when that one is also on topic.
  const follow = candidates.find((c) => c.doc === lead.doc && c.position === lead.position + 1)
  const followOk = follow && follow.terms.some((t) => terms(question).includes(t)) && !rest.includes(follow)

  const cite = (c) => [{ url: c.doc.url, title: c.doc.title }]
  const stream = async (text, citations) => {
    // Send text a few words at a time so the answer appears progressively.
    const words = text.split(/(?<=\s)/)
    for (let i = 0; i < words.length; i += 4) {
      if (isCancelled()) return
      emit({ type: 'text', text: words.slice(i, i + 4).join('') })
      await sleep(12)
    }
    emit({ type: 'segment', citations })
  }

  await stream(escapeMd(lead.text) + (followOk ? ' ' + escapeMd(follow.text) : ''), cite(lead))

  const points = rest.filter((c) => c !== follow)
  if (points.length) {
    await stream('\n\n## Key points\n\n', [])
    for (const c of points) await stream(`- ${escapeMd(c.text)}\n`, cite(c))
  }

  const agreeing = new Set(chosen.map((c) => c.doc.url)).size
  emit({
    type: 'notice',
    text: `Answer built from ${agreeing} source${agreeing > 1 ? 's' : ''}${questionType(question) !== 'general' ? ` · question type: ${questionType(question)}` : ''}.`,
  })
  emit({ type: 'done', ms: Date.now() - started, model: 'Winda Engine' })
}

/** Like Promise.all over items, but at most `limit` at a time, so sites are not flooded. */
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length)
  let next = 0
  const worker = async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i], i) } }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return out
}

function cosine(a, b) {
  let dot = 0, na = 0, nb = 0
  for (const [t, x] of a) { na += x * x; if (b.has(t)) dot += x * b.get(t) }
  for (const [, y] of b) nb += y * y
  return na && nb ? dot / Math.sqrt(na * nb) : 0
}

function dedupe(list) {
  const seen = new Set()
  return list.filter((r) => !seen.has(r.url) && seen.add(r.url))
}

/** Express handler: streams the research as Server-Sent Events. */
export async function research(req, res) {
  const q = String(req.query.q || '').trim().slice(0, 400)
  if (!q) return res.status(400).json({ error: 'Missing query' })

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  })
  let closed = false
  res.on('close', () => { closed = true })
  const emit = (event) => { if (!closed) res.write(`data: ${JSON.stringify(event)}\n\n`) }

  try {
    await runResearch(q, emit, () => closed)
  } catch (err) {
    console.error('[research]', err)
    emit({ type: 'error', error: 'Something went wrong during research. Please try again.' })
  }
  res.end()
}
