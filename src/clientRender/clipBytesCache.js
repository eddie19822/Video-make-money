import { fetchFile } from '@ffmpeg/util'

const DB_NAME = 'feel-quote-clip-bytes-v1'
const STORE = 'clips'
const VERSION = 1

/** @type {Map<string, Uint8Array>} */
const sessionCache = new Map()

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('indexedDB unavailable'))
      return
    }
    const req = indexedDB.open(DB_NAME, VERSION)
    req.onerror = () => reject(req.error)
    req.onsuccess = () => resolve(req.result)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE)
      }
    }
  })
}

/** Stable cache key from clip meta or URL */
export function clipBytesCacheKey(metaOrUrl) {
  if (typeof metaOrUrl === 'string') return metaOrUrl.trim()
  const m = metaOrUrl || {}
  if (m.type && m.id) return `${m.type}:${m.id}`
  return String(m.url || '').trim()
}

export function peekSessionClipBytes(key) {
  const k = clipBytesCacheKey(key)
  if (!k) return null
  const hit = sessionCache.get(k)
  return hit instanceof Uint8Array && hit.length ? hit : null
}

export async function getCachedClipBytes(key) {
  const k = clipBytesCacheKey(key)
  if (!k) return null
  const session = peekSessionClipBytes(k)
  if (session) return session
  if (typeof indexedDB === 'undefined') return null
  try {
    const db = await openDb()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly')
      const req = tx.objectStore(STORE).get(k)
      req.onsuccess = () => {
        const val = req.result
        if (val instanceof Uint8Array && val.length) {
          sessionCache.set(k, val)
          resolve(val)
        } else if (val?.buffer instanceof ArrayBuffer && val.byteLength) {
          const bytes = new Uint8Array(val.buffer)
          sessionCache.set(k, bytes)
          resolve(bytes)
        } else {
          resolve(null)
        }
      }
      req.onerror = () => reject(req.error)
    })
  } catch {
    return null
  }
}

export async function setCachedClipBytes(key, bytes) {
  const k = clipBytesCacheKey(key)
  if (!k || !(bytes instanceof Uint8Array) || !bytes.length) return
  sessionCache.set(k, bytes)
  if (typeof indexedDB === 'undefined') return
  try {
    const db = await openDb()
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).put(bytes, k)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  } catch {
    /* session cache still valid */
  }
}

async function downloadClipBytes(url) {
  const data = await fetchFile(url)
  return data instanceof Uint8Array ? data : new Uint8Array(data)
}

/** Cache-first fetch; stores on miss */
export async function getOrFetchClipBytes(metaOrUrl, urlOverride) {
  const meta = typeof metaOrUrl === 'string' ? { url: metaOrUrl } : metaOrUrl
  const url = urlOverride || meta?.url
  const key = clipBytesCacheKey(meta)
  const cached = await getCachedClipBytes(key)
  if (cached?.length) return cached
  if (!url) throw new Error('视频地址为空')
  const bytes = await downloadClipBytes(url)
  if (!bytes?.length) throw new Error('素材下载失败')
  await setCachedClipBytes(key, bytes)
  return bytes
}
