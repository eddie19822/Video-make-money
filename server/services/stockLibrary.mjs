/**
 * 本地推荐库：仅 server/stock/videos/ 内真实存在的 mp4
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
export const stockDir = path.join(__dirname, '..', 'stock')
export const videosDir = path.join(stockDir, 'videos')
export const manifestPath = path.join(stockDir, 'manifest.json')

export function listLocalVideoFilenames() {
  if (!fs.existsSync(videosDir)) return new Set()
  return new Set(
    fs
      .readdirSync(videosDir)
      .filter((f) => f.toLowerCase().endsWith('.mp4')),
  )
}

export function readManifestRaw() {
  if (!fs.existsSync(manifestPath)) return []
  try {
    return JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  } catch {
    return []
  }
}

export function writeManifest(items) {
  fs.mkdirSync(videosDir, { recursive: true })
  fs.writeFileSync(manifestPath, JSON.stringify(items, null, 2), 'utf8')
}

/** 磁盘上全部 mp4（以 videos/ 为准，manifest 仅补充元数据） */
export function loadLocalStockManifest() {
  const filesOnDisk = [...listLocalVideoFilenames()].sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true }),
  )
  const manifest = readManifestRaw()
  const byFilename = new Map(
    manifest.filter((m) => m?.filename).map((m) => [m.filename, m]),
  )

  const items = []
  for (const filename of filesOnDisk) {
    const fromManifest = byFilename.get(filename)
    if (fromManifest) {
      items.push(fromManifest)
      continue
    }
    const idMatch = filename.match(/^(stock-\d+)\.mp4$/i)
    items.push({
      id: idMatch ? idMatch[1] : filename.replace(/\.mp4$/i, ''),
      filename,
      title: filename.replace(/\.mp4$/i, '').replace(/-/g, ' '),
      style: 'emotional',
      source: 'local',
      category: 'emotional',
    })
  }

  return items.sort((a, b) =>
    String(a.id).localeCompare(String(b.id), undefined, { numeric: true }),
  )
}

/** 本地库展示用：不做准入过滤，保证文件夹内视频全部可见 */
export function loadLocalStockManifestForDisplay() {
  return loadLocalStockManifest()
}

export function nextStockId(manifest) {
  let max = 0
  for (const item of manifest) {
    const m = String(item.id || '').match(/stock-(\d+)/i)
    if (m) max = Math.max(max, Number(m[1]))
  }
  return `stock-${String(max + 1).padStart(2, '0')}`
}

export function findLocalByExternalId(manifest, { pexelsId, pixabayId }) {
  if (pexelsId != null) {
    const hit = manifest.find((m) => m.pexelsId === pexelsId)
    if (hit) return hit
  }
  if (pixabayId != null) {
    const hit = manifest.find((m) => m.pixabayId === pixabayId)
    if (hit) return hit
  }
  return null
}
