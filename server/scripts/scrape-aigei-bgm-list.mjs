/**
 * 抓取爱给网「抒情/温暖」分类当前页，按下载量排序取 Top 20，写入 manifest
 * 用法：npm run scrape-aigei-bgm
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const manifestPath = path.join(__dirname, '..', 'stock', 'bgm-aigei-candidates-manifest.json')
const LIST_URL = 'https://www.aigei.com/music/cc/lyric_47_warm?order=download'
const TOP_N = 20

let chromium
try {
  ;({ chromium } = await import('playwright'))
} catch {
  console.error('请先安装 Playwright：npm install -D playwright && npx playwright install chromium')
  process.exit(1)
}

const browser = await chromium.launch({ headless: true })
const page = await browser.newPage()
await page.goto(LIST_URL, { waitUntil: 'domcontentloaded', timeout: 90000 })
await page.waitForTimeout(6000)

const raw = await page.evaluate(() => {
  const rows = [...document.querySelectorAll('.audio-item-box')]
  return rows.map((row) => {
    const resId = row.getAttribute('itemid')
    const box = row.closest('[js-item-code]')
    const itemCode = box?.getAttribute('js-item-code') || ''
    const title =
      row.querySelector('.title-name')?.getAttribute('title') ||
      row.querySelector('.title-name')?.textContent?.trim() ||
      itemCode
    const downEl = document.querySelector(`#item-row-down-num-wrap-item-${resId} [data-count]`)
    const downloads = Number(downEl?.getAttribute('data-count') || 0)
    const durEl = document.querySelector(`#item-row-audio-quality-duration-wrap-item-${resId}`)
    const duration = durEl?.textContent?.replace(/\s+/g, ' ').trim() || ''
    return { resId, itemCode, title, downloads, duration }
  })
})

await browser.close()

raw.sort((a, b) => b.downloads - a.downloads)
const top = raw.slice(0, TOP_N)

const tracks = top.map((it, i) => {
  const id = `bgm-aigei-${String(i + 1).padStart(2, '0')}`
  return {
    id,
    title: it.title,
    downloads: it.downloads,
    duration: it.duration,
    resId: it.resId,
    itemCode: it.itemCode,
    pageUrl: it.itemCode ? `https://www.aigei.com/item/${it.itemCode}.html` : '',
    listUrl: `${LIST_URL}#item-${it.resId}`,
    filename: `${id}.mp3`,
    durationSec: 30,
    source: 'aigei',
    categoryUrl: LIST_URL,
    license: '爱给网 CC 协议（请按曲目页标注商用/署名要求）',
    hasLocalPreview: false,
  }
})

const payload = {
  sourceUrl: LIST_URL,
  sortedBy: 'downloads',
  scrapedAt: new Date().toISOString(),
  tracks,
}

fs.mkdirSync(path.dirname(manifestPath), { recursive: true })
fs.writeFileSync(manifestPath, JSON.stringify(payload, null, 2), 'utf8')
console.log(`已写入 Top ${tracks.length} → ${manifestPath}`)
