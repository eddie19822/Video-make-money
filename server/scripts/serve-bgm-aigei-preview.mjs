/**
 * 本地试听爱给网候选 BGM（不接入主站）
 * 用法：npm run preview-aigei-bgm
 */
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(__dirname, '..', '..')
const previewDir = path.join(root, 'preview')
const bgmDir = path.join(__dirname, '..', 'stock', 'bgm-aigei-candidates')
const manifestPath = path.join(__dirname, '..', 'stock', 'bgm-aigei-candidates-manifest.json')

const PORT = Number(process.env.AIGEI_BGM_PREVIEW_PORT) || 3951

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.mp3': 'audio/mpeg',
}

function send(res, status, body, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' })
  res.end(body)
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`)
  const pathname = decodeURIComponent(url.pathname)

  if (pathname === '/api/manifest') {
    if (!fs.existsSync(manifestPath)) {
      return send(
        res,
        404,
        JSON.stringify({ error: '请先运行 npm run scrape-aigei-bgm' }),
        MIME['.json'],
      )
    }
    const raw = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
    const tracks = Array.isArray(raw) ? raw : raw.tracks || []
    return send(res, 200, JSON.stringify(tracks), MIME['.json'])
  }

  if (pathname.startsWith('/audio/')) {
    const name = path.basename(pathname)
    const file = path.join(bgmDir, name)
    if (!file.startsWith(bgmDir) || !fs.existsSync(file)) {
      return send(res, 404, 'Not found')
    }
    return send(res, 200, fs.readFileSync(file), MIME['.mp3'])
  }

  let filePath =
    pathname === '/'
      ? path.join(previewDir, 'bgm-aigei-candidates.html')
      : path.join(previewDir, pathname.replace(/^\//, ''))
  if (!filePath.startsWith(previewDir)) return send(res, 403, 'Forbidden')
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    return send(res, 404, 'Not found')
  }
  const ext = path.extname(filePath)
  return send(res, 200, fs.readFileSync(filePath), MIME[ext] || 'application/octet-stream')
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`爱给网候选 BGM 试听 → http://127.0.0.1:${PORT}/`)
})
