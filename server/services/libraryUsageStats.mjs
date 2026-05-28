/**
 * 本地库素材（视频 / BGM / 非默认音色）被用于成片的次数统计
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadBgmManifest } from './bgmCatalog.mjs'
import { loadLocalStockManifest } from './stockLibrary.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const statsPath = path.join(__dirname, '..', 'data', 'library-usage-stats.json')

const EMPTY = { stock: {}, bgm: {}, voice: {}, updatedAt: null }

let cache = null

function loadRaw({ forceReload = false } = {}) {
  if (cache && !forceReload) return cache
  if (!fs.existsSync(statsPath)) {
    cache = { ...EMPTY }
    return cache
  }
  try {
    const data = JSON.parse(fs.readFileSync(statsPath, 'utf8'))
    cache = {
      stock: data.stock && typeof data.stock === 'object' ? data.stock : {},
      bgm: data.bgm && typeof data.bgm === 'object' ? data.bgm : {},
      voice: data.voice && typeof data.voice === 'object' ? data.voice : {},
      updatedAt: data.updatedAt ?? null,
    }
    return cache
  } catch {
    cache = { ...EMPTY }
    return cache
  }
}

/** 启动时确保统计文件存在（无需登录，全局累计） */
export function ensureUsageStatsFile() {
  if (!fs.existsSync(statsPath)) {
    saveRaw({ ...EMPTY })
    return
  }
  loadRaw()
}

function saveRaw(data) {
  const dir = path.dirname(statsPath)
  fs.mkdirSync(dir, { recursive: true })
  const payload = {
    stock: data.stock || {},
    bgm: data.bgm || {},
    voice: data.voice || {},
    updatedAt: new Date().toISOString(),
  }
  fs.writeFileSync(statsPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
  cache = payload
}

function readCounts() {
  return loadRaw({ forceReload: true })
}

export function getStockUseCount(id) {
  return Number(readCounts().stock[id]) || 0
}

export function getBgmUseCount(id) {
  return Number(readCounts().bgm[id]) || 0
}

export function getVoiceUseCount(speaker) {
  return Number(readCounts().voice[speaker]) || 0
}

function inc(map, key) {
  if (!key) return
  map[key] = (Number(map[key]) || 0) + 1
}

/**
 * 成片成功后累计使用次数（仅统计本地库内资源）
 * @param {{ stockVideoIds?: string[], bgmId?: string, speaker?: string, resourceId?: string }} payload
 */
export function recordComposeUsage(payload) {
  const data = loadRaw({ forceReload: true })
  let changed = false
  let materialUsageCount = 0

  const validStock = new Set(loadLocalStockManifest().map((v) => v.id))
  const stockIds = new Set(
    (payload.stockVideoIds || []).map((id) => String(id || '').trim()).filter(Boolean),
  )
  for (const id of stockIds) {
    if (!validStock.has(id)) continue
    inc(data.stock, id)
    changed = true
    materialUsageCount += 1
  }

  const bgmId = String(payload.bgmId || '').trim()
  if (
    bgmId &&
    bgmId !== 'none' &&
    !bgmId.startsWith('ov:') &&
    !bgmId.startsWith('mk:')
  ) {
    const inLib = loadBgmManifest().some((t) => t.id === bgmId)
    if (inLib) {
      inc(data.bgm, bgmId)
      changed = true
      materialUsageCount += 1
    }
  }

  const speaker = String(payload.speaker || '').trim()
  if (speaker) {
    inc(data.voice, speaker)
    changed = true
    materialUsageCount += 1
  }

  if (changed) saveRaw(data)
  return { changed, materialUsageCount, composeCount: 1 }
}

export function sortByUseCountDesc(items, getId = (item) => item.id) {
  return [...items].sort((a, b) => {
    const diff = (b.useCount ?? 0) - (a.useCount ?? 0)
    if (diff !== 0) return diff
    return String(getId(a)).localeCompare(String(getId(b)), undefined, { numeric: true })
  })
}

export function attachStockUsage(items) {
  const { stock } = readCounts()
  return sortByUseCountDesc(
    items.map((item) => ({
      ...item,
      useCount: Number(stock[item.id]) || 0,
    })),
  )
}

export function attachBgmUsage(tracks) {
  const { bgm } = readCounts()
  const withCounts = tracks.map((t) => ({
    ...t,
    useCount: t.id === 'none' ? 0 : Number(bgm[t.id]) || 0,
  }))
  const none = withCounts.find((t) => t.id === 'none')
  const rest = sortByUseCountDesc(
    withCounts.filter((t) => t.id !== 'none'),
    (t) => t.id,
  )
  return none ? [none, ...rest] : rest
}

/** 为 voices.json 结构中的每条音色附加 useCount（不改动 featured 排序，由前端 partition） */
export function attachVoiceUsage(voiceData) {
  if (!voiceData?.voices) return voiceData
  const { voice: voiceCounts } = readCounts()
  const resources = voiceData.resources?.length
    ? voiceData.resources
    : Object.keys(voiceData.voices).map((id) => ({ id, label: id }))
  const voices = {}
  for (const res of resources) {
    const list = voiceData.voices[res.id] || []
    voices[res.id] = list.map((v) => ({
      ...v,
      useCount: Number(voiceCounts[v.speaker]) || 0,
    }))
  }
  return { ...voiceData, voices }
}
