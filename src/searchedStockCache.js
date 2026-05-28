/** 按口播文案缓存搜索结果（仅存用户浏览器，不上传服务器） */
const DB_NAME = 'feel-quote-searched-stock-v1'
const STORE = 'quotes'
const VERSION = 1

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION)
    req.onerror = () => reject(req.error)
    req.onsuccess = () => resolve(req.result)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'quoteKey' })
      }
    }
  })
}

export function quoteCacheKey(quote) {
  return String(quote || '').trim()
}

export async function loadSearchedForQuote(quote) {
  const key = quoteCacheKey(quote)
  if (!key || typeof indexedDB === 'undefined') return []
  try {
    const db = await openDb()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly')
      const req = tx.objectStore(STORE).get(key)
      req.onsuccess = () => resolve(req.result?.items ?? [])
      req.onerror = () => reject(req.error)
    })
  } catch {
    return []
  }
}

export async function saveSearchedForQuote(quote, items) {
  const key = quoteCacheKey(quote)
  if (!key || typeof indexedDB === 'undefined') return items
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).put({ quoteKey: key, items, updatedAt: Date.now() })
    tx.oncomplete = () => resolve(items)
    tx.onerror = () => reject(tx.error)
  })
}

export async function appendSearchedForQuote(quote, batch) {
  const key = quoteCacheKey(quote)
  const prev = await loadSearchedForQuote(quote)
  const seen = new Set(prev.map((i) => i.key))
  const merged = [...prev]
  for (const item of batch) {
    if (item?.key && !seen.has(item.key)) {
      seen.add(item.key)
      merged.push(item)
    }
  }
  await saveSearchedForQuote(quote, merged)
  return merged
}
