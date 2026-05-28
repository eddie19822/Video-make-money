/** Mureka AI 配乐：云端存原始链接，本机 IndexedDB 缓存裁切后的 30 秒 MP3 */
const DB_NAME = 'feel-quote-generated-bgm-v2'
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

export function base64ToUint8Array(b64) {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

export async function loadGeneratedBgmForQuote(quote) {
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

export async function findGeneratedBgmByKey(trackKey, quote) {
  const items = await loadGeneratedBgmForQuote(quote)
  return items.find((i) => i.key === trackKey) || null
}

/** @returns {Uint8Array | null} */
export async function loadGeneratedBgmMp3Bytes(trackKey, quote) {
  const item = await findGeneratedBgmByKey(trackKey, quote)
  if (!item?.mp3Base64) return null
  return base64ToUint8Array(item.mp3Base64)
}

export function createGeneratedBgmBlobUrl(item) {
  if (!item?.mp3Base64) return null
  const bytes = base64ToUint8Array(item.mp3Base64)
  const blob = new Blob([bytes], { type: 'audio/mpeg' })
  return URL.createObjectURL(blob)
}

export async function persistGeneratedBgmListForQuote(quote, items) {
  const key = quoteCacheKey(quote)
  if (!key || typeof indexedDB === 'undefined') return items || []
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).put({ quoteKey: key, items: items || [], updatedAt: Date.now() })
    tx.oncomplete = () => resolve(items || [])
    tx.onerror = () => reject(tx.error)
  })
}

export async function appendGeneratedBgmForQuote(quote, item) {
  if (!item?.key) return loadGeneratedBgmForQuote(quote)
  if (!item.mp3Base64 && !item.previewUrl) return loadGeneratedBgmForQuote(quote)
  const prev = await loadGeneratedBgmForQuote(quote)
  const merged = prev.some((i) => i.key === item.key)
    ? prev.map((i) => (i.key === item.key ? item : i))
    : [item, ...prev]
  const key = quoteCacheKey(quote)
  if (!key || typeof indexedDB === 'undefined') return merged
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).put({ quoteKey: key, items: merged, updatedAt: Date.now() })
    tx.oncomplete = () => resolve(merged)
    tx.onerror = () => reject(tx.error)
  })
}
