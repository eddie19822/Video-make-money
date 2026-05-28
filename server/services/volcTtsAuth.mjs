import { randomUUID } from 'node:crypto'

/**
 * 豆包语音合成鉴权（火山引擎控制台「服务接口认证信息」）
 * @see https://www.volcengine.com/docs/6561/1329505
 * @see https://www.volcengine.com/docs/6561/1598757 — HTTP Chunked/SSE V3
 *
 * 新版：X-Api-App-Id + X-Api-Access-Key（Access Token）
 * 旧版：仅 X-Api-Key（API Key）
 */
export function getVolcTtsCredentials() {
  const appId = process.env.VOLC_TTS_APP_ID?.trim() || ''
  const accessKey =
    process.env.VOLC_TTS_ACCESS_TOKEN?.trim() ||
    process.env.VOLC_TTS_ACCESS_KEY?.trim() ||
    ''
  const apiKey = process.env.VOLC_TTS_API_KEY?.trim() || ''
  return { appId, accessKey, apiKey }
}

export function isVolcTtsConfigured(creds = getVolcTtsCredentials()) {
  return Boolean((creds.appId && creds.accessKey) || creds.apiKey)
}

export function resolveVolcTtsCredentials(overrides = {}) {
  const env = getVolcTtsCredentials()
  const merged = {
    appId: overrides.appId?.trim() || env.appId,
    accessKey: overrides.accessKey?.trim() || env.accessKey,
    apiKey: overrides.apiKey?.trim() || env.apiKey,
  }
  /** 新 Token 未开通 grant 时避免每次先失败再回退，加快配音 */
  if (merged.apiKey && process.env.VOLC_TTS_PREFER_API_KEY === '1') {
    return { appId: '', accessKey: '', apiKey: merged.apiKey }
  }
  return merged
}

/** 豆包语音合成 2.0（非声音复刻 seed-icl-2.0） */
export function isSeedTts2Resource(resourceId) {
  return String(resourceId || '').trim() === 'seed-tts-2.0'
}

/** S_ / icl_ 开头为控制台声音复刻音色 */
export function isVolcCloneSpeaker(speaker) {
  const id = String(speaker || '').trim()
  return id.startsWith('S_') || id.startsWith('icl_')
}

/** 仅当显式配置时跳过异步；2.0 默认走异步（带字幕时间戳），避免 SSE 报 resource not granted */
export function shouldSkipAsyncVolcTts(_resourceId) {
  return process.env.VOLC_TTS_SKIP_ASYNC === '1'
}

/** 火山返回的 resource not granted 等 → 可操作提示 */
export function humanizeVolcTtsError(message) {
  const m = String(message || '').trim()
  if (!m) return m
  if (/not granted|volc\.seed|resource_id/i.test(m)) {
    return (
      '豆包语音资源未授权：请在火山引擎控制台 → 语音技术 → 为当前应用开通「豆包语音合成 2.0」' +
      '（资源 ID：seed-tts-2.0），并确认 VOLC_TTS_APP_ID 与 Access Token 属于该应用。' +
      '也可改选「经典配音模版（男）」或库内语录（走本地预生成配音）。'
    )
  }
  if (/grant|401|403|unauthorized/i.test(m)) {
    return `豆包 TTS 鉴权失败：${m}。请检查 VOLC_TTS_APP_ID、VOLC_TTS_ACCESS_TOKEN 是否有效。`
  }
  return m
}

/** @param {{ appId?: string, accessKey?: string, apiKey?: string, resourceId: string, requestId?: string }} opts */
export function buildVolcTtsHeaders({ appId, accessKey, apiKey, resourceId, requestId }) {
  if (!resourceId?.trim()) {
    throw new Error('未指定 X-Api-Resource-Id（如 seed-tts-2.0）')
  }

  const headers = {
    'Content-Type': 'application/json',
    'X-Api-Resource-Id': resourceId.trim(),
    'X-Api-Request-Id': requestId ?? randomUUID(),
  }

  if (appId && accessKey) {
    headers['X-Api-App-Id'] = appId
    headers['X-Api-Access-Key'] = accessKey
    return headers
  }

  if (apiKey) {
    headers['X-Api-Key'] = apiKey
    return headers
  }

  throw new Error(
    '未配置豆包 TTS：请设置 VOLC_TTS_APP_ID + VOLC_TTS_ACCESS_TOKEN，或 VOLC_TTS_API_KEY',
  )
}

/** 2.0 资源包默认模型（standard 延时更低；expressive 表现力更强） */
export function defaultTtsModelForResource(resourceId) {
  if (isSeedTts2Resource(resourceId)) {
    return process.env.VOLC_TTS_MODEL?.trim() || 'seed-tts-2.0-standard'
  }
  return undefined
}

export function buildTtsAdditions(extra = {}) {
  return JSON.stringify({
    disable_emoji_filter: true,
    ...extra,
  })
}
