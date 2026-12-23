// Text tools for the Winda engine: tokenizing, stemming, sentence splitting.

export const STOPWORDS = new Set(`a about above after again against all am an and any are aren't as at be because been
before being below between both but by can can't cannot could couldn't did didn't do does doesn't doing don't down
during each few for from further had hadn't has hasn't have haven't having he he'd he'll he's her here here's hers
herself him himself his how how's i i'd i'll i'm i've if in into is isn't it it's its itself let's me more most
mustn't my myself no nor not of off on once only or other ought our ours ourselves out over own same shan't she
she'd she'll she's should shouldn't so some such than that that's the their theirs them themselves then there
there's these they they'd they'll they're they've this those through to too under until up very was wasn't we
we'd we'll we're we've were weren't what what's when when's where where's which while who who's whom why why's
with won't would wouldn't you you'd you'll you're you've your yours yourself yourselves also many much one two
tell explain define meaning mean means does work works know get got make made use used using like vs`.split(/\s+/))

// A small suffix-stripping stemmer: "running", "runs" and "run" all become "run".
export function stem(w) {
  if (w.length <= 3 || /\d/.test(w)) return w
  const rules = [
    [/ational$/, 'ate'], [/tional$/, 'tion'], [/ization$/, 'ize'], [/fulness$/, 'ful'], [/ousness$/, 'ous'],
    [/iveness$/, 'ive'], [/ements?$/, ''], [/ments?$/, ''], [/ities$/, 'ity'], [/ies$/, 'y'], [/ied$/, 'y'],
    [/(ss)es$/, '$1'], [/([^aeiou])es$/, '$1e'], [/ing$/, ''], [/edly$/, ''], [/ed$/, ''], [/ly$/, ''],
    [/([^su])s$/, '$1'],
  ]
  for (const [re, rep] of rules) {
    if (re.test(w)) {
      const out = w.replace(re, rep)
      if (out.length >= 3) return out.replace(/(.)\1$/, (m, c) => ('lsz'.includes(c) ? m : c))
    }
  }
  return w
}

export function tokenize(text) {
  return (text.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').match(/[\p{L}\p{N}]+(?:'[\p{L}]+)?/gu) || [])
}

/** Meaningful stemmed terms (stopwords removed). */
export function terms(text) {
  return tokenize(text).filter((t) => !STOPWORDS.has(t) && t.length > 1).map(stem)
}

const ABBREV = /\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|Mt|vs|etc|e\.g|i\.e|approx|ca|Inc|Ltd|Co|Corp|No|Vol|Fig|U\.S|U\.K|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.$/i

export function sentences(paragraph) {
  const parts = paragraph.split(/(?<=[.!?])["”')\]]?\s+(?=["“(]?[A-Z0-9])/)
  const out = []
  for (const p of parts) {
    if (out.length && (ABBREV.test(out[out.length - 1]) || /\b[A-Z]\.$/.test(out[out.length - 1]))) {
      out[out.length - 1] += ' ' + p
    } else out.push(p)
  }
  return out.map((s) => s.trim()).filter(Boolean)
}

/** Clean a sentence for display: drop reference markers like [12] or [citation needed]. */
export function cleanSentence(s) {
  return s.replace(/\[(?:\d+|[a-z]|citation needed|note \d+|clarification needed)\]/gi, '')
    .replace(/\s+([,.;:])/g, '$1').replace(/\s{2,}/g, ' ').trim()
}

/** Escape characters that Markdown would treat as formatting. */
export const escapeMd = (s) => s.replace(/([\\`*_[\]<>])/g, '\\$1').replace(/^(\s*)([#+-]|\d+\.)(\s)/, '$1\\$2$3')
