import { useEffect, useState, useCallback } from 'react'
import Logo from './Logo.jsx'
import SearchBox from './SearchBox.jsx'
import Results from './Results.jsx'

const readUrl = () => {
  const p = new URLSearchParams(location.search)
  const mode = location.pathname.startsWith('/research') ? 'research' : 'search'
  return { q: p.get('q') || '', page: Math.max(1, parseInt(p.get('page'), 10) || 1), mode }
}

export default function App() {
  const [route, setRoute] = useState(readUrl)

  useEffect(() => {
    const onPop = () => setRoute(readUrl())
    addEventListener('popstate', onPop)
    return () => removeEventListener('popstate', onPop)
  }, [])

  const go = useCallback((q, page = 1, mode = 'search') => {
    q = q.trim()
    const url = q ? `/${mode}?q=${encodeURIComponent(q)}${page > 1 ? `&page=${page}` : ''}` : '/'
    history.pushState(null, '', url)
    setRoute({ q, page, mode })
    window.scrollTo(0, 0)
  }, [])

  useEffect(() => {
    document.title = route.q ? `${route.q} – Winda` : 'Winda'
  }, [route.q])

  if (!route.q) return <Home onSearch={go} />
  return <Results query={route.q} page={route.page} mode={route.mode} onSearch={go} />
}

function Home({ onSearch }) {
  const submitAs = (mode) => {
    const q = document.querySelector('.searchbox input')?.value || ''
    if (q.trim()) onSearch(q, 1, mode)
    else document.querySelector('.searchbox input')?.focus()
  }
  return (
    <div className="home">
      <main className="home-main">
        <Logo size="lg" />
        <p className="tagline">Search the web, or let Winda research it for you.</p>
        <SearchBox autoFocus onSearch={onSearch} />
        <div className="home-actions">
          <button className="btn" onClick={() => submitAs('search')}>Winda Search</button>
          <button className="btn btn-ai" onClick={() => submitAs('research')}>✦ Research it</button>
        </div>
      </main>
      <footer className="home-footer">Winda · v0.2</footer>
    </div>
  )
}
