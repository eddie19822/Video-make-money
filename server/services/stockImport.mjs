/**
 * 将在线搜索结果下载到 server/stock/videos/ 并写入 manifest
 */
import fs from 'node:fs'
import path from 'node:path'
import { enrichStockItem } from './stockCurate.mjs'
import { downloadRemoteFile } from './stockProviders.mjs'
import {
  findLocalByExternalId,
  loadLocalStockManifest,
  nextStockId,
  readManifestRaw,
  videosDir,
  writeManifest,
} from './stockLibrary.mjs'

export async function importSearchItemToLibraryAsync(item) {
  const manifest = readManifestRaw()
  const existing = findLocalByExternalId(manifest, {
    pexelsId: item.pexelsId,
    pixabayId: item.pixabayId,
  })
  if (existing && fs.existsSync(path.join(videosDir, existing.filename))) {
    return { item: existing, created: false }
  }

  if (!item.remoteFileUrl) {
    throw new Error('缺少远程视频地址，无法导入')
  }

  const id = existing?.id || nextStockId(manifest)
  const filename = existing?.filename || `${id}.mp4`
  const dest = path.join(videosDir, filename)
  fs.mkdirSync(videosDir, { recursive: true })

  const bytes = await downloadRemoteFile(item.remoteFileUrl, dest)

  const record = enrichStockItem({
    ...(existing || {}),
    id,
    filename,
    title: item.title,
    query: item.searchQuery || item.query,
    style: 'emotional',
    duration: item.duration,
    width: item.width,
    height: item.height,
    pexelsId: item.pexelsId,
    pexelsUrl: item.pexelsUrl,
    pixabayId: item.pixabayId,
    pixabayUrl: item.pixabayUrl,
    source: item.source,
    category: 'emotional',
    bytes,
  })

  const withoutDup = manifest.filter((m) => m.id !== id)
  withoutDup.push(record)
  writeManifest(withoutDup)

  return { item: record, created: true }
}

export function getLocalItemById(id) {
  return loadLocalStockManifest().find(
    (v) => v.id === id || v.filename === id || v.filename === `${id}.mp4`,
  )
}
