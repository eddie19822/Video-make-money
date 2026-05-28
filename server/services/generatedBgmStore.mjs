/**
 * 用户 AI 配乐：云端仅存 Mureka 原始音频 URL 与元数据（按登录用户隔离）
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { TARGET_DURATION_SEC } from '../../shared/videoDimensions.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const storePath = path.join(__dirname, '..', 'data', 'generated-bgm-by-user.json')

let cache = null

function normalizeUserId(userId) {
  return String(userId ?? '').trim()
}

function emptyStore() {
  return { users: {}, updatedAt: null }
}

function loadRaw({ forceReload = false } = {}) {
  if (cache && !forceReload) return cache
  if (!fs.existsSync(storePath)) {
    cache = emptyStore()
    return cache
  }
  try {
    const data = JSON.parse(fs.readFileSync(storePath, 'utf8'))
    cache = {
      users: data.users && typeof data.users === 'object' ? data.users : {},
      updatedAt: data.updatedAt ?? null,
    }
    return cache
  } catch {
    cache = emptyStore()
    return cache
  }
}

function saveRaw(data) {
  const dir = path.dirname(storePath)
  fs.mkdirSync(dir, { recursive: true })
  const payload = {
    users: data.users || {},
    updatedAt: new Date().toISOString(),
  }
  fs.writeFileSync(storePath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
  cache = payload
}

export function ensureGeneratedBgmStoreFile() {
  if (!fs.existsSync(storePath)) {
    saveRaw(emptyStore())
    return
  }
  loadRaw()
}

export function taskIdFromKey(key) {
  const k = String(key || '').trim()
  if (k.startsWith('mk:')) return k.slice(3) || null
  return null
}

export function mkKeyFromTaskId(taskId) {
  return `mk:${String(taskId || '').trim()}`
}

function userItems(uid) {
  const items = loadRaw().users[uid]
  return Array.isArray(items) ? items : []
}

function upsertUserItem(uid, item) {
  const data = loadRaw()
  const prev = userItems(uid)
  const merged = prev.some((i) => i.key === item.key)
    ? prev.map((i) => (i.key === item.key ? { ...i, ...item } : i))
    : [item, ...prev]
  data.users[uid] = merged
  saveRaw(data)
  return item
}

/**
 * @param {string} userId
 * @param {{ jobKey: string, quote: string, mood?: string }} record
 */
export function createPendingGeneratedBgm(userId, record) {
  const uid = normalizeUserId(userId)
  const jobKey = String(record.jobKey || '').trim()
  const quote = String(record.quote || '').trim()
  if (!uid || !jobKey || !quote) {
    throw new Error('配乐任务参数不完整')
  }

  const now = new Date().toISOString()
  const item = {
    key: jobKey,
    id: jobKey,
    jobKey,
    quote,
    mood: record.mood || 'neutral',
    title: 'AI 纯音乐',
    durationSec: TARGET_DURATION_SEC,
    duration: TARGET_DURATION_SEC,
    source: 'mureka',
    storage: 'cloud',
    status: 'pending',
    murekaTaskId: null,
    taskId: null,
    audioUrl: null,
    error: null,
    createdAt: now,
    updatedAt: now,
  }

  return upsertUserItem(uid, item)
}

/**
 * @param {string} userId
 * @param {string} jobKey
 * @param {{ murekaTaskId: string, mood?: string }} patch
 */
export function updateGeneratedBgmMurekaTask(userId, jobKey, patch) {
  const uid = normalizeUserId(userId)
  const key = String(jobKey || '').trim()
  const murekaTaskId = String(patch.murekaTaskId || '').trim()
  if (!uid || !key || !murekaTaskId) {
    throw new Error('Mureka 任务 ID 无效')
  }

  const prev = getGeneratedBgmByKey(uid, key)
  if (!prev) throw new Error('配乐任务不存在')

  return upsertUserItem(uid, {
    ...prev,
    murekaTaskId,
    taskId: murekaTaskId,
    mood: patch.mood || prev.mood,
    status: 'pending',
    updatedAt: new Date().toISOString(),
  })
}

/**
 * @param {string} userId
 * @param {string} jobKey
 * @param {{ audioUrl: string, murekaTaskId?: string, title?: string }} patch
 */
export function markGeneratedBgmReady(userId, jobKey, patch) {
  const uid = normalizeUserId(userId)
  const key = String(jobKey || '').trim()
  const audioUrl = String(patch.audioUrl || '').trim()
  if (!uid || !key || !audioUrl) {
    throw new Error('配乐完成参数不完整')
  }

  const prev = getGeneratedBgmByKey(uid, key)
  if (!prev) throw new Error('配乐任务不存在')

  const murekaTaskId = patch.murekaTaskId || prev.murekaTaskId
  return upsertUserItem(uid, {
    ...prev,
    audioUrl,
    murekaTaskId,
    taskId: murekaTaskId,
    title: patch.title || prev.title || 'AI 纯音乐',
    status: 'ready',
    error: null,
    updatedAt: new Date().toISOString(),
  })
}

/**
 * @param {string} userId
 * @param {string} jobKey
 * @param {{ error: string }} patch
 */
export function markGeneratedBgmFailed(userId, jobKey, patch) {
  const uid = normalizeUserId(userId)
  const key = String(jobKey || '').trim()
  const prev = getGeneratedBgmByKey(uid, key)
  if (!prev) return null

  return upsertUserItem(uid, {
    ...prev,
    status: 'failed',
    error: String(patch.error || '配乐生成失败'),
    updatedAt: new Date().toISOString(),
  })
}

/** 兼容旧同步写入（直接 ready） */
export function upsertGeneratedBgmForUser(userId, record) {
  const uid = normalizeUserId(userId)
  const taskId = String(record.taskId || '').trim()
  const audioUrl = String(record.audioUrl || '').trim()
  const quote = String(record.quote || '').trim()
  if (!uid || !taskId || !audioUrl || !quote) {
    throw new Error('配乐记录参数不完整')
  }

  const key = mkKeyFromTaskId(taskId)
  const now = new Date().toISOString()
  return upsertUserItem(uid, {
    key,
    id: key,
    jobKey: key,
    taskId,
    murekaTaskId: taskId,
    quote,
    mood: record.mood || 'neutral',
    audioUrl,
    title: record.title || 'AI 纯音乐',
    durationSec: TARGET_DURATION_SEC,
    duration: TARGET_DURATION_SEC,
    source: 'mureka',
    storage: 'cloud',
    status: 'ready',
    error: null,
    createdAt: now,
    updatedAt: now,
  })
}

/**
 * @param {string} userId
 * @param {string} keyOrTaskId jobKey / mk:id / murekaTaskId
 */
export function getGeneratedBgmByKey(userId, keyOrTaskId) {
  const uid = normalizeUserId(userId)
  const needle = String(keyOrTaskId || '').trim()
  if (!uid || !needle) return null
  return (
    userItems(uid).find(
      (i) =>
        i.key === needle ||
        i.jobKey === needle ||
        i.taskId === needle ||
        i.murekaTaskId === needle,
    ) || null
  )
}

export function getGeneratedBgmRecord(userId, taskId) {
  return getGeneratedBgmByKey(userId, taskId)
}

/**
 * @param {string} userId
 * @param {{ quote?: string, includeFailed?: boolean }} [opts]
 */
export function listGeneratedBgmForUser(userId, opts = {}) {
  const uid = normalizeUserId(userId)
  if (!uid) return []
  const quoteFilter = String(opts.quote || '').trim()
  const includeFailed = Boolean(opts.includeFailed)

  let items = userItems(uid).filter((i) => includeFailed || i.status !== 'failed')
  if (!quoteFilter) return [...items]
  return items.filter((i) => String(i.quote || '').trim() === quoteFilter)
}

export function listAllPendingGeneratedBgm() {
  const data = loadRaw()
  const rows = []
  for (const [userId, items] of Object.entries(data.users || {})) {
    if (!Array.isArray(items)) continue
    for (const item of items) {
      if (item.status === 'pending') {
        rows.push({
          userId,
          jobKey: item.jobKey || item.key,
          quote: item.quote,
          mood: item.mood,
          murekaTaskId: item.murekaTaskId,
        })
      }
    }
  }
  return rows
}
