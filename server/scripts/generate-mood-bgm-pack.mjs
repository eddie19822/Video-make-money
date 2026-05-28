/**
 * 从本地 30 条语录中随机抽 5 条，调用 Mureka 生成 5 首 30 秒情绪配乐，
 * 写入 server/stock/bgm/ 并登记为「情绪音乐1」–「情绪音乐5」。
 *
 * 用法（项目根目录，需 .env 中 MUREKA_API_KEY）：
 *   npm run generate-mood-bgm
 *   MOOD_BGM_SEED=42 npm run generate-mood-bgm   # 可复现随机
 *   MOOD_BGM_FORCE=1 npm run generate-mood-bgm   # 覆盖已有 mood-bgm-*.mp3
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'
import { loadQuoteItems } from '../services/localQuoteLibrary.mjs'
import { generateInstrumentalMp3Buffer } from '../services/murekaInstrumental.mjs'
import { replaceMoodBgmEntries, isMoodBgmId } from '../services/bgmCatalog.mjs'
import { TARGET_DURATION_SEC } from '../services/videoConstants.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(__dirname, '..', '..')
const bgmDir = path.join(__dirname, '..', 'stock', 'bgm')

dotenv.config({ path: path.join(root, '.env') })

const PACK_SIZE = 5
const FORCE = process.env.MOOD_BGM_FORCE === '1'

function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function pickRandomQuotes(count) {
  const items = loadQuoteItems()
  if (items.length < count) {
    throw new Error(`本地语录仅 ${items.length} 条，无法抽取 ${count} 条`)
  }

  const seedRaw = process.env.MOOD_BGM_SEED
  const pool = [...items]
  if (seedRaw != null && String(seedRaw).trim() !== '') {
    const rand = mulberry32(Number(seedRaw) || 0)
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1))
      ;[pool[i], pool[j]] = [pool[j], pool[i]]
    }
  } else {
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[pool[i], pool[j]] = [pool[j], pool[i]]
    }
  }

  return pool.slice(0, count)
}

async function main() {
  if (!process.env.MUREKA_API_KEY?.trim()) {
    console.error('请在 .env 中设置 MUREKA_API_KEY')
    process.exit(1)
  }

  fs.mkdirSync(bgmDir, { recursive: true })

  const quotes = pickRandomQuotes(PACK_SIZE)
  console.log('本次选用的本地语录：')
  for (const q of quotes) {
    console.log(`  - ${q.id} (${q.mood})：${q.quote.slice(0, 36)}…`)
  }

  const entries = []

  for (let i = 0; i < PACK_SIZE; i++) {
    const n = i + 1
    const id = `mood-bgm-0${n}`
    const filename = `${id}.mp3`
    const outPath = path.join(bgmDir, filename)
    const title = `情绪音乐${n}`
    const quote = quotes[i]

    if (fs.existsSync(outPath) && !FORCE) {
      console.log(`\n[${n}/${PACK_SIZE}] 跳过 ${title}（已存在，设 MOOD_BGM_FORCE=1 覆盖）`)
      entries.push({
        id,
        title,
        filename,
        durationSec: TARGET_DURATION_SEC,
        source: 'mureka',
        license: 'Mureka AI',
        quoteId: quote.id,
        quoteIndex: quote.index,
      })
      continue
    }

    console.log(`\n[${n}/${PACK_SIZE}] 生成 ${title} ← ${quote.id}`)
    const { mp3Buffer, taskId } = await generateInstrumentalMp3Buffer({
      quote: quote.quote,
      mood: quote.mood,
      onStatus: (msg) => console.log(`    ${msg}`),
    })

    fs.writeFileSync(outPath, mp3Buffer)
    const bytes = fs.statSync(outPath).size
    console.log(`    已写入 ${filename} (${bytes} bytes), task=${taskId}`)

    entries.push({
      id,
      title,
      filename,
      durationSec: TARGET_DURATION_SEC,
      source: 'mureka',
      license: 'Mureka AI',
      quoteId: quote.id,
      quoteIndex: quote.index,
      murekaTaskId: taskId,
      bytes,
    })
  }

  const merged = replaceMoodBgmEntries(entries)
  const moodCount = merged.filter((t) => isMoodBgmId(t.id)).length
  console.log(`\n完成：manifest 共 ${merged.length} 条，其中情绪配乐 ${moodCount} 条。`)
  console.log('部署后用户可在「配乐」步骤看到：情绪音乐1 – 情绪音乐5')
}

main().catch((e) => {
  console.error(e.message || e)
  process.exit(1)
})
