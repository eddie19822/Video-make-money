/**
 * 整理本地推荐视频：写入情绪标签；可选物理去重
 *
 * 默认只更新 manifest（不删文件），展示时由 API 去重排序
 * 物理精简：STOCK_PRUNE=1 npm run curate-stock
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { curateManifestItems, enrichStockItem } from '../services/stockCurate.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const videosDir = path.join(__dirname, '..', 'stock', 'videos')
const manifestPath = path.join(__dirname, '..', 'stock', 'manifest.json')

if (!fs.existsSync(manifestPath)) {
  console.error('未找到 manifest.json，请先 npm run fetch-stock')
  process.exit(1)
}

const before = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
const opts = {
  similarityThreshold: Number(process.env.STOCK_SIM_THRESHOLD || 0.4),
  maxPerBucket: Number(process.env.STOCK_MAX_PER_BUCKET || 2),
  maxPerQuery: Number(process.env.STOCK_MAX_PER_QUERY || 2),
}

const { items, removed, buckets } = curateManifestItems(before, opts)

const prune = process.env.STOCK_PRUNE === '1'
let deletedFiles = 0

if (prune) {
  const keepIds = new Set(items.map((i) => i.filename))
  for (const f of fs.readdirSync(videosDir)) {
    if (!/^stock-\d+\.mp4$/i.test(f)) continue
    if (!keepIds.has(f)) {
      fs.unlinkSync(path.join(videosDir, f))
      deletedFiles++
    }
  }
  fs.writeFileSync(manifestPath, JSON.stringify(items, null, 2), 'utf8')
  console.log(`物理精简：${before.length} → ${items.length} 条，删除 ${deletedFiles} 个文件`)
  if (removed > 0) console.log('主题分桶：', buckets)
} else {
  const enrichedAll = before.map((raw) => enrichStockItem(raw))
  fs.writeFileSync(manifestPath, JSON.stringify(enrichedAll, null, 2), 'utf8')
  console.log(
    `已更新 ${enrichedAll.length} 条情绪标签（展示时去重，库内可保留 ${before.length} 条）`,
  )
  console.log(`若仅保留去重后 ${items.length} 条，可设 STOCK_PRUNE=1 再执行一次`)
}

const byMood = {}
for (const item of (prune ? items : before)) {
  const m = item.primaryMood || 'neutral'
  byMood[m] = (byMood[m] || 0) + 1
}
console.log('情绪分布（primaryMood）：', byMood)
