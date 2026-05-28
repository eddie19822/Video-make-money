/**
 * Pexels / Pixabay 视频搜索与文件选取（在线搜索与下载共用）
 */
import fs from 'node:fs'

const DUR_MIN = Number(process.env.STOCK_DUR_MIN || 5)
const DUR_MAX = Number(process.env.STOCK_DUR_MAX || 30)

export function slugFromPexelsUrl(url) {
  const m = url?.match(/\/video\/([^/?#]+)/)
  if (!m) return ''
  return m[1].replace(/-\d+$/, '')
}

export function titleFromPexels(v, query) {
  const slug = slugFromPexelsUrl(v.url)
  return slug ? slug.replace(/-/g, ' ') : query
}

export function durationOk(dur) {
  return dur >= DUR_MIN && dur <= DUR_MAX
}

export function pickPexelsFile(videoFiles) {
  const mp4 = (videoFiles ?? [])
    .filter((f) => f.file_type === 'video/mp4' && f.link)
    .sort((a, b) => (b.height ?? 0) - (a.height ?? 0))
  const portrait = mp4.find((f) => (f.height ?? 0) >= (f.width ?? 0))
  return portrait ?? mp4[0]
}

/** 在线预览用：竖屏 MP4 取较低分辨率，加快首帧与全屏起播 */
export function pickPexelsPreviewFile(videoFiles) {
  const mp4 = (videoFiles ?? []).filter((f) => f.file_type === 'video/mp4' && f.link)
  const portrait = mp4
    .filter((f) => (f.height ?? 0) >= (f.width ?? 0))
    .sort((a, b) => (a.height ?? 0) - (b.height ?? 0))
  const sweet =
    portrait.find((f) => (f.height ?? 0) >= 360 && (f.height ?? 0) <= 720) ??
    portrait[0] ??
    mp4.sort((a, b) => (a.height ?? 0) - (b.height ?? 0))[0]
  return sweet ?? null
}

export function pickPixabayFile(videos) {
  const order = ['large', 'medium', 'small', 'tiny']
  for (const key of order) {
    const v = videos?.[key]
    if (v?.url) return v
  }
  return null
}

/** 在线预览用：优先 small / medium，避免拉取 large */
export function pickPixabayPreviewFile(videos) {
  for (const key of ['small', 'medium', 'tiny', 'large']) {
    const v = videos?.[key]
    if (v?.url) return v
  }
  return null
}

export async function searchPexels(query, { apiKey, perPage = 20, page = 1 } = {}) {
  if (!apiKey?.trim()) return { videos: [] }
  const url = new URL('https://api.pexels.com/videos/search')
  url.searchParams.set('query', query)
  url.searchParams.set('per_page', String(perPage))
  url.searchParams.set('page', String(page))
  url.searchParams.set('orientation', 'portrait')

  const res = await fetch(url, { headers: { Authorization: apiKey.trim() } })
  const text = await res.text()
  if (!res.ok) throw new Error(`Pexels ${res.status}: ${text.slice(0, 200)}`)
  return JSON.parse(text)
}

export async function searchPixabay(query, { apiKey, perPage = 20, page = 1 } = {}) {
  if (!apiKey?.trim()) return { hits: [] }
  const url = new URL('https://pixabay.com/api/videos/')
  url.searchParams.set('key', apiKey.trim())
  url.searchParams.set('q', query)
  url.searchParams.set('per_page', String(perPage))
  url.searchParams.set('page', String(page))
  url.searchParams.set('video_type', 'film')

  const res = await fetch(url)
  const text = await res.text()
  if (!res.ok) throw new Error(`Pixabay ${res.status}: ${text.slice(0, 200)}`)
  return JSON.parse(text)
}

export async function downloadRemoteFile(url, dest) {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`下载失败 ${res.status}`)
  const buf = Buffer.from(await res.arrayBuffer())
  fs.writeFileSync(dest, buf)
  return buf.length
}
