import express from 'express'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { search } from './search.js'
import { research } from './engine/index.js'

const app = express()
const PORT = process.env.PORT || 3001
const __dirname = path.dirname(fileURLToPath(import.meta.url))

app.get('/api/search', async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 400)
  const page = Math.max(1, Math.min(10, parseInt(req.query.page, 10) || 1))
  if (!q) return res.status(400).json({ error: 'Missing query' })

  try {
    const started = performance.now()
    const data = await search(q, page)
    res.json({ ...data, query: q, page, ms: Math.round(performance.now() - started) })
  } catch (err) {
    console.error('[search]', err)
    res.status(502).json({ error: 'Search provider failed. Try again in a moment.' })
  }
})

app.get('/api/research', research)

app.get('/api/health', (_req, res) => res.json({ ok: true }))

if (process.env.NODE_ENV === 'production') {
  const dist = path.join(__dirname, '..', 'dist')
  app.use(express.static(dist))
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')))
}

app.listen(PORT, () => {
  const provider = process.env.BRAVE_API_KEY ? 'Brave Search' : 'Wikipedia (no BRAVE_API_KEY set)'
  console.log(`Winda API on http://localhost:${PORT} — provider: ${provider}`)
})
