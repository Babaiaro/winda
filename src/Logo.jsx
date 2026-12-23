export default function Logo({ size = 'lg', onClick }) {
  return (
    <a
      href="/"
      className={`logo logo-${size}`}
      onClick={(e) => { if (onClick) { e.preventDefault(); onClick() } }}
      aria-label="Winda home"
    >
      <svg className="logo-mark" viewBox="0 0 64 64" aria-hidden="true">
        <defs>
          <linearGradient id="wg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#14b8a6" />
            <stop offset="1" stopColor="#6366f1" />
          </linearGradient>
        </defs>
        <path d="M8 24h30a7 7 0 1 0-7-7M8 34h40a7 7 0 1 1-7 7M8 44h20"
          fill="none" stroke="url(#wg)" strokeWidth="6" strokeLinecap="round" />
      </svg>
      <span className="logo-word">winda</span>
    </a>
  )
}
