/**
 * 缓存在线 BGM 搜索结果的远程音频 URL（供试听/合成代理）
 */
const TTL_MS = Number(process.env.BGM_REMOTE_PREVIEW_TTL_MS || 2 * 60 * 60 * 1000)
const cache = new Map()

/** Openverse 常见音频 CDN（防 SSRF） */
const ALLOWED_REMOTE_HOSTS = new Set([
  'cdn.freesound.org',
  'freesound.org',
  'prod-1.storage.jamendo.com',
  'storage.jamendo.com',
  'files.freedm.org',
  'upload.wikimedia.org',
  'archive.org',
])

export function isAllowedBgmRemoteUrl(remoteFileUrl) {
  try {
    const u = new URL(String(remoteFileUrl || ''))
    if (u.protocol !== 'https:') return false
    return ALLOWED_REMOTE_HOSTS.has(u.hostname)
  } catch {
    return false
  }
}

export function rememberBgmRemote(key, remoteFileUrl) {
  if (!key || !remoteFileUrl || !isAllowedBgmRemoteUrl(remoteFileUrl)) return false
  cache.set(key, { url: remoteFileUrl, at: Date.now() })
  return true
}

export function getBgmRemoteUrl(key) {
  const hit = cache.get(key)
  if (!hit) return null
  if (Date.now() - hit.at > TTL_MS) {
    cache.delete(key)
    return null
  }
  return hit.url
}

export function registerBgmSearchItems(items) {
  for (const item of items) {
    if (item?.key && item.remoteFileUrl) {
      rememberBgmRemote(item.key, item.remoteFileUrl)
    }
  }
}

/** 浏览器 IndexedDB 恢复后，把远程 URL 写回服务端内存缓存 */
export function warmBgmRemoteItems(items) {
  let n = 0
  for (const item of items || []) {
    if (rememberBgmRemote(item?.key, item?.remoteFileUrl)) n += 1
  }
  return n
}
