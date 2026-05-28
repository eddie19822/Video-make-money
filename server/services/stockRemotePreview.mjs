/**
 * 缓存在线搜索结果的远程预览 URL（供 video 标签代理播放）
 */
const TTL_MS = Number(process.env.STOCK_REMOTE_PREVIEW_TTL_MS || 2 * 60 * 60 * 1000)
const cache = new Map()

export function rememberRemotePreview(key, remotePreviewUrl, remoteFileUrl) {
  const preview = remotePreviewUrl || remoteFileUrl
  const full = remoteFileUrl || remotePreviewUrl
  if (!key || !preview) return
  cache.set(key, { previewUrl: preview, fileUrl: full, at: Date.now() })
}

export function getRemotePreviewUrl(key) {
  const hit = cache.get(key)
  if (!hit) return null
  if (Date.now() - hit.at > TTL_MS) {
    cache.delete(key)
    return null
  }
  return hit.previewUrl ?? hit.url ?? null
}

export function getRemoteFileUrl(key) {
  const hit = cache.get(key)
  if (!hit) return null
  if (Date.now() - hit.at > TTL_MS) {
    cache.delete(key)
    return null
  }
  return hit.fileUrl ?? hit.url ?? null
}

export function registerSearchItems(items) {
  for (const item of items) {
    if (item?.key && (item.remotePreviewUrl || item.remoteFileUrl)) {
      rememberRemotePreview(item.key, item.remotePreviewUrl, item.remoteFileUrl)
    }
  }
}
