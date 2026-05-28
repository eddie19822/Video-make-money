/**
 * 用固定 30 条（5 类 × 6 条）覆盖 server/data/emotional-quotes
 *
 *   npm run seed-quote-library
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { QUOTE_LIBRARY_SEED } from '../data/quote-library-seed.mjs'
import { QUOTE_CATEGORIES } from '../../shared/quoteCategories.mjs'
import {
  QUOTE_CHAR_MIN,
  QUOTE_CHAR_MAX,
  countQuoteChars,
  quoteLengthStatus,
} from '../services/videoConstants.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const quotesDir = path.join(__dirname, '..', 'data', 'emotional-quotes')

function padId(n) {
  return String(n).padStart(3, '0')
}

function main() {
  fs.mkdirSync(quotesDir, { recursive: true })

  const now = new Date().toISOString()
  const manifestItems = []

  for (let i = 0; i < QUOTE_LIBRARY_SEED.length; i++) {
    const seed = QUOTE_LIBRARY_SEED[i]
    const index = i + 1
    const id = `quote-${padId(index)}`
    const quote = String(seed.quote).trim()
    const charCount = countQuoteChars(quote)
    const lengthInRange = quoteLengthStatus(quote).level === 'ok'

    const record = {
      index,
      id,
      category: seed.category,
      categoryLabel: seed.categoryLabel,
      quote,
      mood: seed.mood || 'neutral',
      theme: seed.theme,
      charCount,
      lengthInRange,
      createdAt: now,
      source: 'seed-v2',
    }

    const jsonPath = path.join(quotesDir, `${id}.json`)
    const txtPath = path.join(quotesDir, `${id}.txt`)
    fs.writeFileSync(jsonPath, JSON.stringify(record, null, 2), 'utf8')
    fs.writeFileSync(txtPath, quote, 'utf8')

    manifestItems.push({
      index,
      id,
      category: seed.category,
      categoryLabel: seed.categoryLabel,
      mood: record.mood,
      theme: seed.theme,
      charCount,
      quotePreview: quote.slice(0, 40),
      files: { json: `${id}.json`, txt: `${id}.txt` },
    })
  }

  const manifest = {
    version: 2,
    generatedAt: now,
    count: manifestItems.length,
    charRange: [QUOTE_CHAR_MIN, QUOTE_CHAR_MAX],
    categories: QUOTE_CATEGORIES.map((c) => ({
      id: c.id,
      label: c.label,
      tagline: c.tagline,
    })),
    items: manifestItems,
  }

  fs.writeFileSync(
    path.join(quotesDir, 'manifest.json'),
    JSON.stringify(manifest, null, 2),
    'utf8',
  )

  console.log(`已写入 ${manifestItems.length} 条语录 → ${quotesDir}`)
}

main()
