/**
 * 将本地语录库裁剪为前 N 条（默认 30），删除多余文件并重建 manifest.json
 *
 *   npm run prune-quotes
 *   QUOTE_KEEP_COUNT=30 npm run prune-quotes
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { countQuoteChars, QUOTE_CHAR_MIN, QUOTE_CHAR_MAX } from '../services/videoConstants.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const quotesDir = path.join(__dirname, '..', 'data', 'emotional-quotes')
const manifestPath = path.join(quotesDir, 'manifest.json')

const KEEP = Math.max(1, parseInt(process.env.QUOTE_KEEP_COUNT ?? '30', 10) || 30)

function padId(n) {
  return String(n).padStart(3, '0')
}

function loadQuoteJson(index) {
  const jsonPath = path.join(quotesDir, `quote-${padId(index)}.json`)
  if (!fs.existsSync(jsonPath)) return null
  try {
    return JSON.parse(fs.readFileSync(jsonPath, 'utf8'))
  } catch {
    return null
  }
}

function rebuildManifest(items) {
  const manifest = {
    version: 1,
    generatedAt: new Date().toISOString(),
    count: items.length,
    charRange: [QUOTE_CHAR_MIN, QUOTE_CHAR_MAX],
    items: items.map((raw) => ({
      index: raw.index,
      id: raw.id ?? `quote-${padId(raw.index)}`,
      mood: raw.mood || 'neutral',
      theme: raw.theme || null,
      charCount: raw.charCount ?? countQuoteChars(raw.quote),
      quotePreview: String(raw.quote || '').slice(0, 40),
      files: {
        json: `quote-${padId(raw.index)}.json`,
        txt: `quote-${padId(raw.index)}.txt`,
      },
    })),
  }
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8')
  return manifest
}

function main() {
  if (!fs.existsSync(quotesDir)) {
    console.error('语录目录不存在:', quotesDir)
    process.exit(1)
  }

  let removed = 0
  for (const name of fs.readdirSync(quotesDir)) {
    const m = /^quote-(\d+)\.(json|txt)$/.exec(name)
    if (!m) continue
    const index = parseInt(m[1], 10)
    if (index > KEEP) {
      fs.unlinkSync(path.join(quotesDir, name))
      removed += 1
    }
  }

  const items = []
  for (let i = 1; i <= KEEP; i++) {
    const raw = loadQuoteJson(i)
    if (!raw?.quote) {
      console.warn(`缺少 quote-${padId(i)}，请先保证前 ${KEEP} 条语录存在`)
      continue
    }
    items.push({
      ...raw,
      index: raw.index ?? i,
      id: raw.id ?? `quote-${padId(i)}`,
    })
    const txtPath = path.join(quotesDir, `quote-${padId(i)}.txt`)
    if (!fs.existsSync(txtPath)) {
      fs.writeFileSync(txtPath, String(raw.quote).trim() + '\n', 'utf8')
    }
  }

  items.sort((a, b) => a.index - b.index)
  const manifest = rebuildManifest(items)

  console.log(`已保留 ${manifest.count} 条语录（quote-001 … quote-${padId(KEEP)}）`)
  console.log(`已删除 ${removed} 个多余文件`)
  console.log('manifest 已更新:', manifestPath)
}

main()
