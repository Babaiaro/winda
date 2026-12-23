// The Winda ranker: scores every sentence for how well it answers the question,
// rewards facts that several sources agree on, and picks a varied set of the best ones.
import { terms } from './text.js'

/** Work out what kind of answer the question wants. */
export function questionType(q) {
  const s = q.toLowerCase().trim()
  if (/^(when|what year|what date)\b/.test(s)) return 'when'
  if (/^(who|whom)\b/.test(s)) return 'who'
  if (/^(where)\b/.test(s)) return 'where'
  if (/^(how (many|much|long|far|big|old|tall|fast))\b/.test(s)) return 'quantity'
  if (/^(why)\b/.test(s)) return 'why'
  if (/^(how)\b/.test(s)) return 'how'
  if (/^(what|which) (is|are|was|were)\b|^define\b|^meaning of\b/.test(s) || s.split(/\s+/).length <= 3) return 'what'
  return 'general'
}

const CUES = {
  when: [/\b\d{1,2} (January|February|March|April|May|June|July|August|September|October|November|December) \d{4}\b|\b(January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2},? \d{4}\b/,
    /\b(on|in|since|until|from) (\d{1,2} )?(January|February|March|April|May|June|July|August|September|October|November|December|1[0-9]{3}|20[0-9]{2})\b/, /\b(1[0-9]{3}|20[0-9]{2})\b/, /\b(century|decade|january|february|march|april|may|june|july|august|september|october|november|december)\b/i],
  who: [/\b(was|is) (a|an|the) [a-z]+/i, /\b(founded|invented|discovered|created|led|wrote|born)\b/i],
  where: [/\b(located|situated|found in|lies|capital|region|country|city|north|south|east|west)\b/i],
  quantity: [/\d/, /\b(million|billion|thousand|percent|%|km|miles|kg|tons|years)\b/i],
  why: [/\b(because|due to|as a result|caused by|leads? to|reason|since|therefore)\b/i],
  how: [/\bworks? by\b|\bby (caus|stimulat|train|teach|introduc|using|allow|produc|convert|combin)/i, /\b(process|mechanism|involves?|steps?)\b/i],
  what: [/\b(is|are) (a|an|the)\b/i, /\b(refers to|is defined as|is known as|is the)\b/i],
  general: [],
}

/**
 * candidates: [{ text, terms, docIndex, sectionIndex, position, inLead }]
 * Returns the same objects with .score set, sorted best first.
 */
export function score(question, candidates, docCount, subject = '') {
  const qTerms = [...new Set(terms(question))]
  const type = questionType(question)
  if (!qTerms.length || !candidates.length) return []

  // Phrase matching: "nuclear fusion" as a pair beats "nuclear" and "fusion" far apart.
  const qSeq = terms(question)
  const qBigrams = new Set(qSeq.slice(1).map((t, i) => qSeq[i] + ' ' + t))
  // Definitions: "Nuclear fusion is a ..." is exactly what "what is nuclear fusion" wants.
  const subj = subject.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const definitional = subj && new RegExp(`^(the |an? )?${subj}(\\s*\\([^)]{0,80}\\))?(,[^,]{0,80},)?\\s+(is|are|was|were|refers to|describes|means)\\b`, 'i')

  // BM25 over sentences.
  const N = candidates.length
  const df = new Map()
  for (const c of candidates) for (const t of new Set(c.terms)) df.set(t, (df.get(t) || 0) + 1)
  const avgLen = candidates.reduce((n, c) => n + c.terms.length, 0) / N
  const idf = (t) => Math.log(1 + (N - (df.get(t) || 0) + 0.5) / ((df.get(t) || 0) + 0.5))
  const k1 = 0.9, b = 0.6

  for (const c of candidates) {
    const tf = new Map()
    for (const t of c.terms) tf.set(t, (tf.get(t) || 0) + 1)
    let bm25 = 0, matched = 0
    for (const t of qTerms) {
      const f = tf.get(t) || 0
      if (!f) continue
      matched++
      bm25 += idf(t) * (f * (k1 + 1)) / (f + k1 * (1 - b + b * c.terms.length / avgLen))
    }
    const coverage = matched / qTerms.length
    const cue = CUES[type].filter((re) => re.test(c.text)).length
    const lead = c.inLead ? (type === 'who' || type === 'what' ? 1.6 : 1) / (1 + c.position / 4) : 0   // early in an article's intro
    const position = 1 / (1 + c.position / 25)
    const sourceRank = 1 / (1 + c.docIndex * 0.35)                 // higher-ranked search results
    const topLead = c.docIndex === 0 && c.inLead && c.position < 3 ? 1 : 0   // opening lines of the best page
    const len = c.text.length
    const lengthFit = len < 50 ? 0.4 : len > 420 ? 0.6 : 1
    let phrase = 0
    for (let i = 1; i < c.terms.length; i++) if (qBigrams.has(c.terms[i - 1] + ' ' + c.terms[i])) phrase++
    const defines = definitional && (type === 'what' || type === 'who') && definitional.test(c.text) ? 1 : 0

    c.matched = matched
    c.defines = defines
    c.score = lengthFit * (c.docWeight ?? 1) * (bm25 * (0.5 + coverage) + 1.2 * coverage + 0.6 * cue + 0.8 * lead
      + 0.3 * position + 0.5 * sourceRank + 2.5 * topLead + 0.8 * Math.min(phrase, 2) + 3 * defines * (c.inLead ? 1.5 : 1))
  }

  // Corroboration: a fact counts for more when other sources say something similar.
  const top = candidates.filter((c) => c.matched).sort((a, b) => b.score - a.score).slice(0, 80)
  const vecs = new Map(top.map((c) => [c, vector(c.terms)]))
  if (docCount > 1) {
    for (const c of top) {
      let best = 0
      for (const o of top) if (o.docIndex !== c.docIndex) best = Math.max(best, cosine(vecs.get(c), vecs.get(o)))
      c.agreement = best
      c.score *= 1 + 0.5 * Math.min(best, 0.6)
    }
  }
  return top.sort((a, b) => b.score - a.score)
}

/** Maximal marginal relevance: take strong sentences, but skip ones that repeat what is already chosen. */
export function pickDiverse(ranked, k = 7, lambda = 0.72, perDoc = 3) {
  if (!ranked.length) return []
  const maxScore = ranked[0].score
  const chosen = [ranked[0]]
  const pool = ranked.slice(1).filter((c) => c.score > maxScore * 0.18)
  while (chosen.length < k && pool.length) {
    let bestIdx = -1, bestVal = -Infinity
    for (let i = 0; i < pool.length; i++) {
      if (chosen.filter((c) => c.docIndex === pool[i].docIndex).length >= perDoc) continue
      const sim = Math.max(...chosen.map((c) => jaccard(c.terms, pool[i].terms)))
      if (sim > 0.55) continue
      const val = lambda * (pool[i].score / maxScore) - (1 - lambda) * sim
      if (val > bestVal) { bestVal = val; bestIdx = i }
    }
    if (bestIdx === -1) break
    chosen.push(pool.splice(bestIdx, 1)[0])
  }
  return chosen
}

const vector = (ts) => { const v = new Map(); for (const t of ts) v.set(t, (v.get(t) || 0) + 1); return v }
function cosine(a, b) {
  let dot = 0, na = 0, nb = 0
  for (const [t, x] of a) { na += x * x; if (b.has(t)) dot += x * b.get(t) }
  for (const [, y] of b) nb += y * y
  return na && nb ? dot / Math.sqrt(na * nb) : 0
}
function jaccard(a, b) {
  const A = new Set(a), B = new Set(b)
  let inter = 0
  for (const t of A) if (B.has(t)) inter++
  return inter / (A.size + B.size - inter || 1)
}
