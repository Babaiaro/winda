import { useEffect, useState } from 'react'
import Logo from './Logo.jsx'
import SearchBox from './SearchBox.jsx'
import Research from './Research.jsx'

export default function Results({ query, page, mode, onSearch }) {
  const research = mode === 'research'
  return (
    <div className="serp">
      <header className="serp-header">
        <Logo size="sm" onClick={() => onSearch('')} />
        <div className="serp-header-main">
          <SearchBox compact initial={query} onSearch={(q) => onSearch(q, 1, mode)} />
          <nav className="tabs">
            <button className={`tab ${!research ? 'active' : ''}`} onClick={() => onSearch(query, 1, 'search')}>All results</button>
            <button className={`tab tab-ai ${research ? 'active' : ''}`} onClick={() => onSearch(query, 1, 'research')}>✦ Research</button>
          </nav>
        </div>
      </header>

      <main className={`serp-main ${research ? 'wide' : ''}`}>
        {research ? <Research key={query} query={query} /> : <WebResults query={query} page={page} onSearch={onSearch} />}
      </main>
    </div>
  )
}

function WebResults({ query, page, onSearch }) {
  const [state, setState] = useState({ status: 'loading' })

  useEffect(() => {
    const ctrl = new AbortController()
    setState({ status: 'loading' })
    fetch(`/api/search?q=${encodeURIComponent(query)}&page=${page}`, { signal: ctrl.signal })
      .then(async (r) => {
        const data = await r.json()
        if (!r.ok) throw new Error(data.error || 'Search failed')
        setState({ status: 'ok', data })
      })
      .catch((err) => { if (err.name !== 'AbortError') setState({ status: 'error', error: err.message }) })
    return () => ctrl.abort()
  }, [query, page])

  if (state.status === 'loading') return <Skeleton />
  if (state.status === 'error') return <p className="serp-error">⚠ {state.error}</p>
  return (
    <>
      <button className="ai-nudge" onClick={() => onSearch(query, 1, 'research')}>
        <span className="spark">✦</span> Want a researched answer? <strong>Let Winda research “{query}”</strong> ›
      </button>
      <ResultList data={state.data} query={query} onSearch={onSearch} />
    </>
  )
}

function ResultList({ data, query, onSearch }) {
  const { results, total, ms, provider, page, hasMore } = data
  if (!results.length) {
    return (
      <div className="serp-empty">
        <p>No results for <strong>{query}</strong>.</p>
        <p className="muted">Try different or fewer keywords.</p>
      </div>
    )
  }
  return (
    <>
      <p className="serp-stats">
        {total != null && <>About {total.toLocaleString()} results · </>}
        {(ms / 1000).toFixed(2)}s · via {provider}
      </p>
      <ol className="results">
        {results.map((r) => (
          <li key={r.url} className="result">
            <a className="result-link" href={r.url} target="_blank" rel="noopener noreferrer">
              <div className="result-source">
                {r.favicon && <img src={r.favicon} alt="" width="18" height="18" loading="lazy"
                  onError={(e) => { e.currentTarget.style.visibility = 'hidden' }} />}
                <span className="result-url">{r.displayUrl}</span>
              </div>
              <h3 className="result-title">{r.title}</h3>
            </a>
            <p className="result-snippet">
              {r.age && <span className="result-age">{r.age} — </span>}
              <Highlight text={r.snippet} query={query} />
            </p>
          </li>
        ))}
      </ol>
      <nav className="pager">
        {page > 1 && <button className="btn" onClick={() => onSearch(query, page - 1)}>‹ Previous</button>}
        <span className="pager-num">Page {page}</span>
        {hasMore && page < 10 && <button className="btn" onClick={() => onSearch(query, page + 1)}>Next ›</button>}
      </nav>
    </>
  )
}

function Highlight({ text, query }) {
  const terms = query.split(/\s+/).filter((t) => t.length > 1).map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  if (!terms.length) return text
  const re = new RegExp(`(${terms.join('|')})`, 'gi')
  return text.split(re).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part))
}

function Skeleton() {
  return (
    <div className="skeleton" aria-label="Loading results">
      {Array.from({ length: 5 }, (_, i) => (
        <div key={i} className="sk-item">
          <div className="sk sk-url" />
          <div className="sk sk-title" />
          <div className="sk sk-line" />
          <div className="sk sk-line short" />
        </div>
      ))}
    </div>
  )
}
