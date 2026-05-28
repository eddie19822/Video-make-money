import { api } from './api.js'
import {
  loadGeneratedBgmForQuote,
  appendGeneratedBgmForQuote,
  findGeneratedBgmByKey,
  persistGeneratedBgmListForQuote,
  quoteCacheKey,
  base64ToUint8Array,
} from './generatedBgmCache.js'
import {
  fetchAndTrimGeneratedBgmPreviewUrl,
  uint8ArrayToBase64,
} from './clientRender/trimGeneratedBgm.js'

function mergeGeneratedBgmLists(localItems, serverItems) {
  const byKey = new Map()
  for (const item of localItems || []) {
    if (item?.key) byKey.set(item.key, { ...item })
  }
  for (const item of serverItems || []) {
    if (!item?.key) continue
    const prev = byKey.get(item.key)
    byKey.set(item.key, {
      ...item,
      ...(prev?.mp3Base64 ? { mp3Base64: prev.mp3Base64 } : {}),
      previewUrl: item.previewUrl || prev?.previewUrl,
      quote: item.quote || prev?.quote,
      title: item.title || prev?.title,
      createdAt: item.createdAt || prev?.createdAt,
      storage: item.storage || prev?.storage || 'cloud',
      status: item.status || prev?.status || (item.previewUrl ? 'ready' : 'pending'),
      error: item.error ?? prev?.error ?? null,
    })
  }
  return [...byKey.values()].sort((a, b) => {
    const ta = Date.parse(a.createdAt || '') || 0
    const tb = Date.parse(b.createdAt || '') || 0
    return tb - ta
  })
}

async function fetchAllServerGeneratedBgm() {
  const all = await api('/api/bgm/generated')
  return all.items || []
}

/** 登录后把云端全部 AI 配乐按口播写入 IndexedDB（避免按文案过滤漏拉） */
export async function prefetchAllGeneratedBgmFromServer() {
  try {
    const allItems = await fetchAllServerGeneratedBgm()
    const byQuote = new Map()
    for (const item of allItems) {
      const qk = quoteCacheKey(item.quote)
      if (!qk || !item?.key) continue
      if (!byQuote.has(qk)) byQuote.set(qk, [])
      byQuote.get(qk).push(item)
    }
    for (const [qk, serverItems] of byQuote) {
      const localItems = await loadGeneratedBgmForQuote(qk)
      const merged = mergeGeneratedBgmLists(localItems, serverItems)
      await persistGeneratedBgmListForQuote(qk, merged)
    }
    return allItems
  } catch {
    return []
  }
}

/** 登录后从云端拉取 AI 配乐（Mureka 链接存服务器），与本机 IndexedDB 合并 */
export async function syncGeneratedBgmFromServer(quote, { isLoggedIn }) {
  const key = quoteCacheKey(quote)
  if (!isLoggedIn) {
    if (!key) return []
    return loadGeneratedBgmForQuote(key)
  }

  try {
    await prefetchAllGeneratedBgmFromServer()
    if (!key) return []
    return loadGeneratedBgmForQuote(key)
  } catch {
    if (!key) return []
    return loadGeneratedBgmForQuote(key)
  }
}

/**
 * 确保 mk: 配乐在本机已有 30 秒 MP3；无则经云端代理下载并裁切
 */
export async function ensureGeneratedBgmMp3Cached(trackKey, quote, itemHint, { onStatus } = {}) {
  const existing = await findGeneratedBgmByKey(trackKey, quote)
  if (existing?.mp3Base64) {
    return base64ToUint8Array(existing.mp3Base64)
  }

  const item = itemHint || existing
  const previewUrl = item?.previewUrl
  if (!previewUrl) {
    throw new Error('配乐链接不可用，请重新生成')
  }

  const trimmed = await fetchAndTrimGeneratedBgmPreviewUrl(previewUrl, { onStatus })
  const mp3Base64 = uint8ArrayToBase64(trimmed)
  await appendGeneratedBgmForQuote(quote, {
    key: trackKey,
    id: trackKey,
    title: item?.title || 'AI 纯音乐',
    durationSec: item?.durationSec ?? 30,
    duration: item?.duration ?? 30,
    source: 'mureka',
    storage: 'cloud',
    previewUrl,
    mp3Base64,
  })
  return trimmed
}
