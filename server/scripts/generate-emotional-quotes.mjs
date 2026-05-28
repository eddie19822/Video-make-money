/**
 * 批量调用阿里云 DashScope 生成情感语录库
 *
 * 用法：
 *   npm run generate-quotes
 *   QUOTE_BATCH_COUNT=100 npm run generate-quotes
 *   QUOTE_BATCH_OVERWRITE=1 npm run generate-quotes   # 清空后重生成
 *
 * 输出：server/data/emotional-quotes/
 *   manifest.json
 *   quote-001.json / quote-001.txt  …
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'
import { generateArtisticEmotionalQuote } from '../services/dashscope.mjs'
import { countQuoteChars, QUOTE_CHAR_MIN, QUOTE_CHAR_MAX } from '../services/videoConstants.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(__dirname, '..', '..')
dotenv.config({ path: path.join(root, '.env') })

const outDir = path.join(__dirname, '..', 'data', 'emotional-quotes')
const manifestPath = path.join(outDir, 'manifest.json')

const TARGET_COUNT = Math.max(
  1,
  parseInt(process.env.QUOTE_BATCH_COUNT ?? '100', 10) || 100,
)
const OVERWRITE = process.env.QUOTE_BATCH_OVERWRITE === '1'
const DELAY_MS = Math.max(200, parseInt(process.env.QUOTE_BATCH_DELAY_MS ?? '600', 10) || 600)
const AVOID_WINDOW = 12

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms))
}

function padId(n) {
  return String(n).padStart(3, '0')
}

function normalizeQuote(text) {
  return String(text || '')
    .replace(/\s/g, '')
    .toLowerCase()
}

function isTooSimilar(a, b) {
  const na = normalizeQuote(a)
  const nb = normalizeQuote(b)
  if (!na || !nb) return false
  if (na === nb) return true
  const minLen = Math.min(na.length, nb.length)
  if (minLen >= 12 && (na.includes(nb.slice(0, 14)) || nb.includes(na.slice(0, 14)))) {
    return true
  }
  const setA = new Set()
  for (let i = 0; i < na.length - 1; i++) setA.add(na.slice(i, i + 2))
  let overlap = 0
  for (let i = 0; i < nb.length - 1; i++) {
    if (setA.has(nb.slice(i, i + 2))) overlap++
  }
  const denom = Math.max(na.length, nb.length) - 1
  return denom > 0 && overlap / denom > 0.55
}

function isDuplicateCandidate(quote, existingQuotes) {
  return existingQuotes.some((q) => isTooSimilar(quote, q))
}

function loadManifest() {
  if (!fs.existsSync(manifestPath)) {
    return { version: 1, generatedAt: null, count: 0, charRange: [QUOTE_CHAR_MIN, QUOTE_CHAR_MAX], items: [] }
  }
  return JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
}

function loadQuoteFromDisk(index) {
  const jsonPath = path.join(outDir, `quote-${padId(index)}.json`)
  if (!fs.existsSync(jsonPath)) return null
  try {
    return JSON.parse(fs.readFileSync(jsonPath, 'utf8'))
  } catch {
    return null
  }
}

/** 从磁盘汇总已有语录（用于去重与续跑） */
function loadAllQuotesFromDisk() {
  const byIndex = new Map()
  if (!fs.existsSync(outDir)) return byIndex
  for (const name of fs.readdirSync(outDir)) {
    const m = /^quote-(\d+)\.json$/.exec(name)
    if (!m) continue
    const item = loadQuoteFromDisk(parseInt(m[1], 10))
    if (item?.quote) byIndex.set(item.index, item)
  }
  return byIndex
}

function getMissingIndices(target, byIndex) {
  const missing = []
  for (let i = 1; i <= target; i++) {
    if (!byIndex.has(i)) missing.push(i)
  }
  return missing
}

function saveManifest(manifest) {
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
}

function saveQuoteFile(item) {
  const base = `quote-${padId(item.index)}`
  const jsonPath = path.join(outDir, `${base}.json`)
  const txtPath = path.join(outDir, `${base}.txt`)
  fs.writeFileSync(jsonPath, `${JSON.stringify(item, null, 2)}\n`, 'utf8')
  fs.writeFileSync(txtPath, `${item.quote}\n`, 'utf8')
  return { jsonPath, txtPath }
}

function clearOutputDir() {
  if (!fs.existsSync(outDir)) return
  for (const name of fs.readdirSync(outDir)) {
    if (name === 'manifest.json' || name.startsWith('quote-')) {
      fs.unlinkSync(path.join(outDir, name))
    }
  }
}

async function main() {
  const apiKey = process.env.DASHSCOPE_API_KEY?.trim()
  const model = process.env.DASHSCOPE_MODEL?.trim() || 'qwen-plus'
  if (!apiKey) {
    console.error('未配置 DASHSCOPE_API_KEY，请在 .env 中填写')
    process.exit(1)
  }

  fs.mkdirSync(outDir, { recursive: true })

  let manifest = loadManifest()
  if (OVERWRITE) {
    clearOutputDir()
    manifest = {
      version: 1,
      generatedAt: null,
      count: 0,
      charRange: [QUOTE_CHAR_MIN, QUOTE_CHAR_MAX],
      items: [],
    }
  }

  const byIndex = loadAllQuotesFromDisk()
  const existingQuotes = [...byIndex.values()].map((i) => i.quote)
  const missingIndices = getMissingIndices(TARGET_COUNT, byIndex)

  if (missingIndices.length === 0) {
    console.log(`已有 ${byIndex.size} 条（编号 1–${TARGET_COUNT} 齐全），无需继续。`)
    console.log(`目录：${outDir}`)
    return
  }

  console.log(
    `开始生成情感语录：目标 ${TARGET_COUNT} 条，待补 ${missingIndices.length} 个编号，字数 ${QUOTE_CHAR_MIN}–${QUOTE_CHAR_MAX}，模型 ${model}`,
  )
  console.log(`待补编号：${missingIndices.join(', ')}`)
  console.log(`输出目录：${outDir}\n`)

  if (!manifest.generatedAt) manifest.generatedAt = new Date().toISOString()
  manifest.items = [...byIndex.values()]
    .sort((a, b) => a.index - b.index)
    .map((item) => ({
      index: item.index,
      id: item.id,
      mood: item.mood,
      theme: item.theme,
      charCount: item.charCount,
      quotePreview: item.quote.replace(/\s+/g, '').slice(0, 40),
      files: { json: `quote-${padId(item.index)}.json`, txt: `quote-${padId(item.index)}.txt` },
    }))

  let failures = 0
  const maxFailures = 30

  for (const i of missingIndices) {
    const avoidQuotes = existingQuotes.slice(-AVOID_WINDOW)
    let saved = false
    let lastError = null

    for (let attempt = 0; attempt < 5 && !saved; attempt++) {
      try {
        const result = await generateArtisticEmotionalQuote(apiKey, model, {
          index: i,
          avoidQuotes,
        })

        if (isDuplicateCandidate(result.quote, existingQuotes)) {
          lastError = new Error('与已有语录过于相似')
          console.log(`  [${i}/${TARGET_COUNT}] 重复/相似，重试 (${attempt + 1}/5)…`)
          await sleep(400)
          continue
        }

        const item = {
          index: i,
          id: `quote-${padId(i)}`,
          quote: result.quote,
          mood: result.mood,
          theme: result.theme,
          charCount: result.charCount,
          lengthInRange: result.lengthInRange,
          createdAt: new Date().toISOString(),
        }

        const paths = saveQuoteFile(item)
        manifest.items = manifest.items.filter((x) => x.index !== item.index)
        manifest.items.push({
          index: item.index,
          id: item.id,
          mood: item.mood,
          theme: item.theme,
          charCount: item.charCount,
          quotePreview: item.quote.replace(/\s+/g, '').slice(0, 40),
          files: {
            json: path.basename(paths.jsonPath),
            txt: path.basename(paths.txtPath),
          },
        })
        manifest.items.sort((a, b) => a.index - b.index)
        manifest.count = manifest.items.length
        saveManifest(manifest)

        existingQuotes.push(result.quote)
        console.log(
          `[${i}/${TARGET_COUNT}] ✓ ${result.charCount} 字 · ${result.mood} · ${result.quote.slice(0, 28)}…`,
        )
        saved = true
      } catch (err) {
        lastError = err
        console.log(`  [${i}/${TARGET_COUNT}] 失败：${err.message} (${attempt + 1}/5)`)
        await sleep(1200)
      }
    }

    if (!saved) {
      failures++
      console.error(`  [${i}/${TARGET_COUNT}] 跳过：${lastError?.message || '未知错误'}`)
      if (failures >= maxFailures) {
        console.error(`连续失败过多，中止于第 ${i} 条`)
        break
      }
    } else {
      failures = 0
    }

    await sleep(DELAY_MS)
  }

  const finalByIndex = loadAllQuotesFromDisk()
  manifest.generatedAt = new Date().toISOString()
  manifest.count = finalByIndex.size
  manifest.items = [...finalByIndex.values()]
    .sort((a, b) => a.index - b.index)
    .map((item) => ({
      index: item.index,
      id: item.id,
      mood: item.mood,
      theme: item.theme,
      charCount: item.charCount,
      quotePreview: item.quote.replace(/\s+/g, '').slice(0, 40),
      files: { json: `quote-${padId(item.index)}.json`, txt: `quote-${padId(item.index)}.txt` },
    }))
  saveManifest(manifest)

  const stillMissing = getMissingIndices(TARGET_COUNT, finalByIndex)
  console.log(`\n完成：共 ${manifest.count} 条 → ${outDir}`)
  if (stillMissing.length) {
    console.log(`仍缺编号：${stillMissing.join(', ')}（可再次运行 npm run generate-quotes 补全）`)
  }
  console.log(`索引：${manifestPath}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
