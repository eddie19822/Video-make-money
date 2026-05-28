/**
 * 从 Pexels（可选 Pixabay 补足）下载情感/伤感/心情向竖屏视频（5–15 秒）
 * 过滤正脸特写；不使用风景/自然类检索词
 *
 * 用法：npm run fetch-stock
 * 全量重下 50 条：npm run fetch-stock:refetch
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'
import {
  areItemsSimilar,
  enrichStockItem,
  inferVisualBucket,
} from '../services/stockCurate.mjs'
import {
  isStockAcceptable,
  isMoonOrSunsetQuery,
  stockMetaText,
} from '../services/stockAccept.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(__dirname, '..', '..')
dotenv.config({ path: path.join(root, '.env') })

const pexelsKey = process.env.PEXELS_API_KEY?.trim()
const pixabayKey = process.env.PIXABAY_API_KEY?.trim()

if (!pexelsKey && !pixabayKey) {
  console.error('请配置 PEXELS_API_KEY 和/或 PIXABAY_API_KEY')
  process.exit(1)
}

const TARGET_COUNT = Number(process.env.STOCK_TARGET_COUNT || 50)
const DUR_MIN = Number(process.env.STOCK_DUR_MIN || 5)
const DUR_MAX = Number(process.env.STOCK_DUR_MAX || 15)

/** 月光 / 夕阳 / 黄昏（优先检索，每条 query 可多下几条） */
const MOON_SUNSET_QUERIES = [
  'moonlight emotional mood vertical',
  'full moon night sky melancholy vertical',
  'moon over city night emotional vertical',
  'moonlight clouds night mood vertical',
  'moonlight silhouette back emotional',
  'sunset golden hour emotional vertical',
  'melancholy sunset sky orange vertical',
  'sunset back view emotional vertical',
  'dusk twilight sad mood vertical',
  'emotional sunset horizon vertical',
]

/** 仅情感 / 伤感 / 心情 / 氛围（不含 landscape、nature scenery 等） */
const EMOTIONAL_QUERIES = [
  ...MOON_SUNSET_QUERIES,
  'emotional mood cinematic vertical',
  'melancholy sad atmosphere vertical',
  'sad lonely mood vertical',
  'heartbreak emotional mood vertical',
  'emotional rain window vertical',
  'melancholy night street rain vertical',
  'lonely figure back view night',
  'person walking away emotional night',
  'emotional neon city night vertical',
  'sad mood empty street night',
  'nostalgic sad memory mood vertical',
  'somber emotional mood vertical',
  'lonely emotional night bokeh',
  'emotional goodbye walking away',
  'sad rainy night traffic mood',
  'melancholy subway night mood',
  'emotional rooftop city night mood',
  'lonely rainy crosswalk night',
  'sad emotional tunnel lights',
  'emotional window city lights night',
  'melancholy wet pavement night',
  'lonely mood cafe street night',
  'empty parking lot night mood vertical',
  'lonely bridge night fog emotional',
  'emotional candle room dark vertical',
  'rooftop city night lonely vertical',
  'abandoned hallway night mood vertical',
  'lake reflection night melancholy',
  'neon alley rain mood vertical',
  'quiet cafe interior night mood',
  'train window night emotional vertical',
  'coastal cliff sunset melancholy vertical',
  'city rooftop sunset emotional vertical',
  'stars night sky emotional vertical',
]

function slugFromPexelsUrl(url) {
  const m = url?.match(/\/video\/([^/?#]+)/)
  if (!m) return ''
  return m[1].replace(/-\d+$/, '')
}

function titleFromPexels(v, query) {
  const slug = slugFromPexelsUrl(v.url)
  return slug ? slug.replace(/-/g, ' ') : query
}

function metaFromPexels(v, query) {
  const slug = slugFromPexelsUrl(v.url)
  return {
    full: stockMetaText(slug, query),
    person: stockMetaText(slug),
  }
}

function metaFromPixabay(hit, query) {
  const title = hit.tags?.split(',')[0]?.trim() || query
  return {
    full: stockMetaText(hit.tags, hit.pageURL, query),
    person: stockMetaText(title),
  }
}

function maxPerQueryFor(query) {
  if (isMoonOrSunsetQuery(query)) {
    return Number(process.env.STOCK_MAX_PER_MOON_SUNSET || 4)
  }
  return Number(process.env.STOCK_MAX_PER_QUERY || 2)
}

function saveManifest() {
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8')
}

const videosDir = path.join(__dirname, '..', 'stock', 'videos')
const manifestPath = path.join(__dirname, '..', 'stock', 'manifest.json')

fs.mkdirSync(videosDir, { recursive: true })

function refetchClean() {
  if (process.env.STOCK_REFETCH !== '1') return
  console.log('STOCK_REFETCH=1：清空旧推荐视频与清单…')
  if (fs.existsSync(manifestPath)) {
    const backup = `${manifestPath}.bak-${Date.now()}`
    fs.copyFileSync(manifestPath, backup)
    console.log(`  已备份 manifest → ${path.basename(backup)}`)
  }
  for (const f of fs.readdirSync(videosDir)) {
    if (/^stock-\d+\.mp4$/i.test(f)) {
      fs.unlinkSync(path.join(videosDir, f))
    }
  }
}

refetchClean()

function loadExistingManifest() {
  if (!fs.existsSync(manifestPath)) return []
  try {
    return JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  } catch {
    return []
  }
}

function pickPexelsFile(videoFiles) {
  const mp4 = videoFiles
    .filter((f) => f.file_type === 'video/mp4' && f.link)
    .sort((a, b) => (b.height ?? 0) - (a.height ?? 0))
  const portrait = mp4.find((f) => (f.height ?? 0) >= (f.width ?? 0))
  return portrait ?? mp4[0]
}

function pickPixabayFile(videos) {
  const order = ['large', 'medium', 'small', 'tiny']
  for (const key of order) {
    const v = videos?.[key]
    if (v?.url) return v
  }
  return null
}

function durationOk(dur) {
  return dur >= DUR_MIN && dur <= DUR_MAX
}

async function searchPexels(query, perPage = 20, page = 1) {
  const url = new URL('https://api.pexels.com/videos/search')
  url.searchParams.set('query', query)
  url.searchParams.set('per_page', String(perPage))
  url.searchParams.set('page', String(page))
  url.searchParams.set('orientation', 'portrait')

  const res = await fetch(url, { headers: { Authorization: pexelsKey } })
  const text = await res.text()
  if (!res.ok) throw new Error(`Pexels ${res.status}: ${text.slice(0, 200)}`)
  return JSON.parse(text)
}

async function searchPixabay(query, perPage = 20, page = 1) {
  const url = new URL('https://pixabay.com/api/videos/')
  url.searchParams.set('key', pixabayKey)
  url.searchParams.set('q', query)
  url.searchParams.set('per_page', String(perPage))
  url.searchParams.set('page', String(page))
  url.searchParams.set('video_type', 'film')

  const res = await fetch(url)
  const text = await res.text()
  if (!res.ok) throw new Error(`Pixabay ${res.status}: ${text.slice(0, 200)}`)
  return JSON.parse(text)
}

async function downloadFile(url, dest) {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`下载失败 ${res.status}`)
  const buf = Buffer.from(await res.arrayBuffer())
  fs.writeFileSync(dest, buf)
  return buf.length
}

const manifest =
  process.env.STOCK_REFETCH === '1' ? [] : loadExistingManifest()
const seenPexels = new Set(manifest.filter((m) => m.pexelsId).map((m) => m.pexelsId))
const seenPixabay = new Set(manifest.filter((m) => m.pixabayId).map((m) => m.pixabayId))
let index = manifest.length

function nextId() {
  index += 1
  return `stock-${String(index).padStart(2, '0')}`
}

async function tryAddPexels(v, query) {
  if (manifest.length >= TARGET_COUNT) return false
  if (seenPexels.has(v.id)) return false
  const dur = v.duration ?? 0
  if (!durationOk(dur)) return false

  const { full, person } = metaFromPexels(v, query)
  if (!isStockAcceptable(full, person)) return false

  const queryCount = manifest.filter((m) => m.query === query).length
  if (queryCount >= maxPerQueryFor(query)) {
    return false
  }

  const candidate = enrichStockItem({
    title: titleFromPexels(v, query),
    query,
    style: 'emotional',
  })
  const simThreshold = Number(process.env.STOCK_SIM_THRESHOLD || 0.38)
  if (manifest.some((m) => areItemsSimilar(m, candidate, simThreshold))) {
    return false
  }
  const bucket = inferVisualBucket(candidate)
  const maxPerBucket = Number(process.env.STOCK_MAX_PER_BUCKET || 3)
  if (manifest.filter((m) => inferVisualBucket(m) === bucket).length >= maxPerBucket) {
    return false
  }

  const file = pickPexelsFile(v.video_files ?? [])
  if (!file?.link) return false

  const id = nextId()
  const filename = `${id}.mp4`
  const dest = path.join(videosDir, filename)

  console.log(`  [Pexels] #${index} ${dur}s → ${filename}`)
  try {
    const bytes = await downloadFile(file.link, dest)
    seenPexels.add(v.id)
    manifest.push({
      ...candidate,
      id,
      filename,
      duration: dur,
      width: file.width,
      height: file.height,
      pexelsId: v.id,
      pexelsUrl: v.url,
      source: 'pexels',
      category: 'emotional',
      bytes,
    })
    saveManifest()
    return true
  } catch (e) {
    console.warn(`    失败: ${e.message}`)
    if (fs.existsSync(dest)) fs.unlinkSync(dest)
    index -= 1
    return false
  }
}

async function tryAddPixabay(hit, query) {
  if (manifest.length >= TARGET_COUNT) return false
  if (seenPixabay.has(hit.id)) return false
  const dur = hit.duration ?? 0
  if (!durationOk(dur)) return false

  const { full, person } = metaFromPixabay(hit, query)
  if (!isStockAcceptable(full, person)) return false

  const queryCount = manifest.filter((m) => m.query === query).length
  if (queryCount >= maxPerQueryFor(query)) {
    return false
  }

  const title = hit.tags?.split(',')[0]?.trim() || query
  const candidate = enrichStockItem({ title, query, style: 'emotional' })
  const simThreshold = Number(process.env.STOCK_SIM_THRESHOLD || 0.38)
  if (manifest.some((m) => areItemsSimilar(m, candidate, simThreshold))) {
    return false
  }
  const bucket = inferVisualBucket(candidate)
  const maxPerBucket = Number(process.env.STOCK_MAX_PER_BUCKET || 3)
  if (manifest.filter((m) => inferVisualBucket(m) === bucket).length >= maxPerBucket) {
    return false
  }

  const file = pickPixabayFile(hit.videos)
  if (!file?.url) return false

  const w = file.width ?? 0
  const h = file.height ?? 0
  if (h > 0 && w > h * 1.15) return false

  const id = nextId()
  const filename = `${id}.mp4`
  const dest = path.join(videosDir, filename)
  const url = file.url.includes('?') ? `${file.url}&download=1` : `${file.url}?download=1`

  console.log(`  [Pixabay] #${index} ${dur}s → ${filename}`)
  try {
    const bytes = await downloadFile(url, dest)
    seenPixabay.add(hit.id)
    manifest.push({
      ...candidate,
      id,
      filename,
      duration: dur,
      width: file.width,
      height: file.height,
      pixabayId: hit.id,
      pixabayUrl: hit.pageURL,
      source: 'pixabay',
      category: 'emotional',
      bytes,
    })
    saveManifest()
    return true
  } catch (e) {
    console.warn(`    失败: ${e.message}`)
    if (fs.existsSync(dest)) fs.unlinkSync(dest)
    index -= 1
    return false
  }
}

const SEARCH_QUERIES = process.env.STOCK_QUERIES_ONLY
  ? process.env.STOCK_QUERIES_ONLY.split('|').map((q) => q.trim()).filter(Boolean)
  : EMOTIONAL_QUERIES

console.log(`目标 ${TARGET_COUNT} 条情感/伤感素材 | 当前 ${manifest.length} 条`)

if (pexelsKey) {
  for (const query of SEARCH_QUERIES) {
    if (manifest.length >= TARGET_COUNT) break
    for (let page = 1; page <= 3 && manifest.length < TARGET_COUNT; page++) {
      console.log(`Pexels 搜索: ${query} (p${page})`)
      let data
      try {
        data = await searchPexels(query, 20, page)
      } catch (e) {
        console.warn(`  跳过: ${e.message}`)
        break
      }
      for (const v of data.videos ?? []) {
        await tryAddPexels(v, query)
        if (manifest.length >= TARGET_COUNT) break
      }
      if (!data.videos?.length) break
    }
  }
}

if (pixabayKey && manifest.length < TARGET_COUNT) {
  console.log(`\nPexels 已 ${manifest.length} 条，尝试 Pixabay 补足…`)
  for (const query of SEARCH_QUERIES) {
    if (manifest.length >= TARGET_COUNT) break
    for (let page = 1; page <= 2 && manifest.length < TARGET_COUNT; page++) {
      console.log(`Pixabay 搜索: ${query} (p${page})`)
      let data
      try {
        data = await searchPixabay(query, 20, page)
      } catch (e) {
        console.warn(`  跳过: ${e.message}`)
        break
      }
      for (const hit of data.hits ?? []) {
        await tryAddPixabay(hit, query)
        if (manifest.length >= TARGET_COUNT) break
      }
    }
  }
}

saveManifest()
console.log(`\n完成：${manifest.length} / ${TARGET_COUNT} → ${manifestPath}`)

if (manifest.length < TARGET_COUNT) {
  console.warn(`未凑满 ${TARGET_COUNT} 条，可增加检索词后重试`)
}

if (manifest.length === 0) {
  process.exit(1)
}
