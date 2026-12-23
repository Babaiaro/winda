import { useEffect, useState } from 'react'

export default function SearchBox({ initial = '', onSearch, autoFocus, compact }) {
  const [value, setValue] = useState(initial)
  useEffect(() => setValue(initial), [initial])

  return (
    <form
      className={`searchbox ${compact ? 'compact' : ''}`}
      role="search"
      onSubmit={(e) => { e.preventDefault(); if (value.trim()) onSearch(value) }}
    >
      <svg className="searchbox-icon" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="m20 20-3.5-3.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
      <input
        type="search"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Ask Winda anything…"
        aria-label="Search"
        autoFocus={autoFocus}
        autoComplete="off"
        spellCheck="false"
      />
      {value && (
        <button type="button" className="searchbox-clear" aria-label="Clear" onClick={() => setValue('')}>×</button>
      )}
    </form>
  )
}
