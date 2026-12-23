import { useEffect, useMemo, useRef, useState } from 'react'
import { marked } from 'marked'
import DOMPurify from 'dompurify'

const host = (url) => { try { return new URL(url).hostname.replace(/^www\./, '') } catch { return url } }
const favicon = (url) => `https://icons.duckduckgo.com/ip3/${host(url)}.ico`

export default function Research({ query }) {
  const [steps, setSteps] = useState([])            // what Claude is doing: searches and page reads
  const [found, setFound] = useState(new Map())     // url -> {url,title,age,read}
  const [segments, setSegments] = useState([{ text: '', cites: [] }])
  const [cited, setCited] = useState([])            // urls in citation order -> number = index+1
  const [status, setStatus] = useState('running')   // running | done | error
  const [error, setError] = useState(null)
  const [notice, setNotice] = useState(null)
  const [meta, setMeta] = useState(null)
  const citedRef = useRef([])

  useEffect(() => {
    setSteps([]); setFound(new Map()); setSegments([{ text: '', cites: [] }])
    setCited([]); citedRef.current = []; setStatus('running'); setError(null); setNotice(null); setMeta(null)

    const es = new EventSource(`/api/research?q=${encodeURIComponent(query)}`)
    es.onmessage = (e) => {
      const ev = JSON.parse(e.data)
      switch (ev.type) {
        case 'search':
          setSteps((s) => [...s, { kind: 'search', label: ev.query }]); break
        case 'fetch':
          setSteps((s) => [...s, { kind: 'fetch', label: ev.url }]); break
        case 'note':
          setSteps((s) => [...s, { kind: 'note', label: ev.text }]); break
        case 'sources':
          setFound((m) => {
            const next = new Map(m)
            for (const src of ev.sources) next.set(src.url, { ...next.get(src.url), ...src })
            return next
          }); break
        case 'text':
          setSegments((segs) => {
            const last = segs[segs.length - 1]
            return [...segs.slice(0, -1), { ...last, text: last.text + ev.text }]
          }); break
        case 'segment': {
          const nums = []
          for (const c of ev.citations) {
            let i = citedRef.current.indexOf(c.url)
            if (i === -1) { citedRef.current.push(c.url); i = citedRef.current.length - 1 }
            if (!nums.includes(i + 1)) nums.push(i + 1)
            setFound((m) => (m.has(c.url) ? m : new Map(m).set(c.url, { url: c.url, title: c.title })))
          }
          setCited([...citedRef.current])
          setSegments((segs) => {
            const last = segs[segs.length - 1]
            return [...segs.slice(0, -1), { ...last, cites: nums }, { text: '', cites: [] }]
          }); break
        }
        case 'notice': setNotice(ev.text); break
        case 'error': setError(ev.error); setStatus('error'); es.close(); break
        case 'done': setMeta(ev); setStatus((s) => (s === 'error' ? s : 'done')); es.close(); break
      }
    }
    es.onerror = () => {
      es.close()
      setStatus((s) => { if (s === 'running') setError('Lost connection to the research server.'); return s === 'running' ? 'error' : s })
    }
    return () => es.close()
  }, [query])

  const html = useMemo(() => {
    // Glue segments into one Markdown string, with citation markers after each cited segment.
    const md = segments.map((seg) => {
      if (!seg.cites.length) return seg.text
      const m = seg.text.match(/^([\s\S]*?)(\s*)$/)
      return `${m[1]}⟦${seg.cites.join(',')}⟧${m[2]}`
    }).join('')
    const raw = DOMPurify.sanitize(marked.parse(md, { breaks: false, gfm: true }))
    return raw.replace(/⟦([\d,]+)⟧/g, (_, list) =>
      list.split(',').map((n) => `<a class="cite" href="#src-${n}" data-n="${n}">${n}</a>`).join(''))
  }, [segments])

  const hasAnswer = segments.some((s) => s.text.trim())
  const citedSources = cited.map((url) => found.get(url) || { url, title: url })
  const otherSources = [...found.values()].filter((s) => !cited.includes(s.url))

  return (
    <div className="research">
      <Progress steps={steps} status={status} hasAnswer={hasAnswer} sourceCount={found.size} />

      {error && <p className="serp-error">⚠ {error}</p>}

      {(hasAnswer || status === 'running') && (
        <article className={`answer ${status === 'running' ? 'streaming' : ''}`}>
          {hasAnswer
            ? <div className="answer-body" dangerouslySetInnerHTML={{ __html: html }} />
            : <AnswerSkeleton />}
          {notice && <p className="notice">{notice}</p>}
          {meta && (
            <p className="answer-meta">
              Researched in {(meta.ms / 1000).toFixed(1)}s · {steps.filter((s) => s.kind === 'search').length} searches ·{' '}
              {steps.filter((s) => s.kind === 'fetch').length} pages read · by {meta.model}. Every line is quoted from a source; check them for context.
            </p>
          )}
        </article>
      )}

      {citedSources.length > 0 && (
        <section className="sources">
          <h2>Sources</h2>
          <ol>
            {citedSources.map((s, i) => (
              <li key={s.url} id={`src-${i + 1}`}>
                <a href={s.url} target="_blank" rel="noopener noreferrer">
                  <span className="src-num">{i + 1}</span>
                  <img src={favicon(s.url)} alt="" width="16" height="16" loading="lazy"
                    onError={(e) => { e.currentTarget.style.visibility = 'hidden' }} />
                  <span className="src-text">
                    <span className="src-title">{s.title || host(s.url)}</span>
                    <span className="src-host">{host(s.url)}{s.age ? ` · ${s.age}` : ''}</span>
                  </span>
                </a>
              </li>
            ))}
          </ol>
        </section>
      )}

      {status !== 'running' && otherSources.length > 0 && (
        <details className="also">
          <summary>Also looked at {otherSources.length} more pages</summary>
          <ul>
            {otherSources.map((s) => (
              <li key={s.url}><a href={s.url} target="_blank" rel="noopener noreferrer">{s.title || s.url}</a> <span className="muted">{host(s.url)}</span></li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

function Progress({ steps, status, hasAnswer, sourceCount }) {
  const [open, setOpen] = useState(true)
  useEffect(() => { if (status === 'done') setOpen(false) }, [status])
  const label = status === 'running'
    ? (hasAnswer ? 'Writing the answer…' : steps.some((s) => s.kind === 'note') ? 'Picking the best sentences…' : steps.length ? 'Reading pages…' : 'Starting…')
    : `Read ${steps.filter((s) => s.kind === 'fetch').length} pages, ${sourceCount} sources found`

  return (
    <div className={`progress ${status}`}>
      <button className="progress-head" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span className="spark">✦</span> {label}
        <span className="chev">{open ? '▾' : '▸'}</span>
      </button>
      {open && steps.length > 0 && (
        <ul className="steps">
          {steps.map((s, i) => (
            <li key={i} className={`step step-${s.kind}`}>
              {s.kind === 'search' && <><span className="step-icon">⌕</span> Searched <q>{s.label}</q></>}
              {s.kind === 'fetch' && <><img src={favicon(s.label)} alt="" width="14" height="14" /> Read <span className="muted">{decodeURIComponent(new URL(s.label).pathname.split('/').pop() || host(s.label)).replace(/_/g, ' ')}</span></>}
              {s.kind === 'note' && <><span className="step-icon">≡</span> {s.label}</>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function AnswerSkeleton() {
  return (
    <div className="skeleton">
      <div className="sk-item"><div className="sk sk-title" /><div className="sk sk-line" /><div className="sk sk-line" /><div className="sk sk-line short" /></div>
    </div>
  )
}
