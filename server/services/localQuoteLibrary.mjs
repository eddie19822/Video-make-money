import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { QUOTE_CATEGORIES, getQuoteCategory } from '../../shared/quoteCategories.mjs'
import { countQuoteChars, quoteLengthStatus } from './videoConstants.mjs'

export { QUOTE_CATEGORIES, getQuoteCategory }

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const quotesDir = path.join(__dirname, '..', 'data', 'emotional-quotes')

let cache = { mtimeMs: 0, items: [] }

export function normalizeQuoteKey(text) {
  return String(text || '').replace(/\s/g, '')
}

function loadQuoteItems() {
  if (!fs.existsSync(quotesDir)) {
    return []
  }

  let manifestMtime = 0
  const manifestPath = path.join(quotesDir, 'manifest.json')
  if (fs.existsSync(manifestPath)) {
    manifestMtime = fs.statSync(manifestPath).mtimeMs
  }

  let dirMtime = 0
  try {
    dirMtime = fs.statSync(quotesDir).mtimeMs
  } catch {
    /* ignore */
  }

  const cacheKey = Math.max(manifestMtime, dirMtime)
  if (cache.items.length > 0 && cache.mtimeMs >= cacheKey) {
    return cache.items
  }

  const items = []
  for (const name of fs.readdirSync(quotesDir)) {
    const m = /^quote-(\d+)\.json$/.exec(name)
    if (!m) continue
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(quotesDir, name), 'utf8'))
      if (!raw?.quote) continue
      items.push({
        index: raw.index ?? parseInt(m[1], 10),
        id: raw.id ?? `quote-${m[1]}`,
        category: raw.category ? String(raw.category) : null,
        categoryLabel: raw.categoryLabel || null,
        quote: String(raw.quote).trim(),
        mood: raw.mood || 'neutral',
        theme: raw.theme || null,
        charCount: raw.charCount ?? countQuoteChars(raw.quote),
      })
    } catch {
      /* skip broken file */
    }
  }

  items.sort((a, b) => a.index - b.index)
  cache = { mtimeMs: Date.now(), items }
  return items
}

export function getLocalQuoteCount() {
  return loadQuoteItems().length
}

export function getLocalQuoteById(quoteId) {
  if (!quoteId) return null
  return loadQuoteItems().find((i) => i.id === quoteId) ?? null
}

export function findLocalQuoteByText(quoteText) {
  const key = normalizeQuoteKey(quoteText)
  if (!key) return null
  return loadQuoteItems().find((i) => normalizeQuoteKey(i.quote) === key) ?? null
}

/** 当前文案是否来自本地语录库（有 quoteId 或全文精确匹配） */
export function isLocalLibraryQuote({ quoteId, quoteText }) {
  if (quoteId) {
    const byId = getLocalQuoteById(quoteId)
    if (!byId) return false
    const key = normalizeQuoteKey(quoteText)
    if (!key) return true
    return normalizeQuoteKey(byId.quote) === key
  }
  return Boolean(findLocalQuoteByText(quoteText))
}

export { loadQuoteItems }

/**
 * 从本地语录库随机取一条（可选排除当前文案，避免连点重复）
 */
export function pickRandomLocalQuote(options = {}) {
  const items = loadQuoteItems()
  if (items.length === 0) {
    throw new Error(
      '本地语录库为空，请先在项目根目录执行 npm run seed-quote-library',
    )
  }

  const categoryId = options.categoryId ? String(options.categoryId) : ''
  const excludeKey = options.exclude ? normalizeQuoteKey(options.exclude) : ''
  let pool = items
  if (categoryId) {
    const inCategory = items.filter((i) => i.category === categoryId)
    if (inCategory.length > 0) pool = inCategory
  }
  if (excludeKey) {
    const filtered = pool.filter((i) => normalizeQuoteKey(i.quote) !== excludeKey)
    if (filtered.length > 0) pool = filtered
  }

  const picked = pool[Math.floor(Math.random() * pool.length)]
  const quoteLength = quoteLengthStatus(picked.quote)
  const cat = picked.category ? getQuoteCategory(picked.category) : null

  return {
    quote: picked.quote,
    mood: picked.mood,
    charCount: picked.charCount ?? countQuoteChars(picked.quote),
    quoteLength,
    lengthInRange: quoteLength.level === 'ok',
    source: 'local',
    quoteId: picked.id,
    quoteIndex: picked.index,
    theme: picked.theme,
    categoryId: picked.category ?? null,
    categoryLabel: picked.categoryLabel ?? cat?.label ?? null,
  }
}
