/**
 * 移除不符合准入规则（含人物正面）的本地素材，并删除 mp4
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isManifestItemAcceptable } from '../services/stockAccept.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const videosDir = path.join(__dirname, '..', 'stock', 'videos')
const manifestPath = path.join(__dirname, '..', 'stock', 'manifest.json')

if (!fs.existsSync(manifestPath)) {
  console.error('未找到 manifest.json')
  process.exit(1)
}

const before = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
const kept = []
const removed = []

for (const item of before) {
  if (isManifestItemAcceptable(item)) {
    kept.push(item)
  } else {
    removed.push(item)
    const fp = path.join(videosDir, item.filename)
    if (fs.existsSync(fp)) fs.unlinkSync(fp)
  }
}

fs.writeFileSync(manifestPath, JSON.stringify(kept, null, 2), 'utf8')

console.log(`剔除 ${removed.length} 条（人物正面/不合规）→ 保留 ${kept.length} 条`)
for (const r of removed) {
  console.log(`  - ${r.id}: ${r.title}`)
}

if (kept.length === 0) {
  console.warn('库已空，请执行 npm run fetch-stock 或 fetch-stock:refetch')
}
