import { randomUUID } from 'node:crypto'
import { sentencesToPunctuationTimedCues } from './subtitleTiming.mjs'
import { synthesizeDoubaoTtsMp3 } from './doubaoTts.mjs'
import {
  buildTtsAdditions,
  buildVolcTtsHeaders,
  defaultTtsModelForResource,
  humanizeVolcTtsError,
  resolveVolcTtsCredentials,
  isSeedTts2Resource,
  shouldSkipAsyncVolcTts,
} from './volcTtsAuth.mjs'

const SUBMIT_URL = 'https://openspeech.bytedance.com/api/v3/tts/submit'
const QUERY_URL = 'https://openspeech.bytedance.com/api/v3/tts/query'

const SUCCESS_CODE = 20000000
const TASK_SUCCESS = 2
const TASK_FAILED = 3

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms))
}

function assertVolcOk(json, label) {
  if (json?.code !== SUCCESS_CODE) {
    throw new Error(
      humanizeVolcTtsError(json?.message || `${label} 失败 (code ${json?.code})`),
    )
  }
}

function isTts2Resource(resourceId) {
  return isSeedTts2Resource(resourceId)
}

async function submitAsyncTask({
  creds,
  resourceId,
  speaker,
  text,
  sampleRate,
}) {
  const requestId = randomUUID()
  const headers = buildVolcTtsHeaders({ ...creds, resourceId, requestId })
  const audio_params = {
    format: 'mp3',
    sample_rate: sampleRate,
  }
  if (isTts2Resource(resourceId)) {
    audio_params.enable_subtitle = true
  } else {
    audio_params.enable_timestamp = true
  }

  const req_params = {
    text,
    speaker,
    audio_params,
    additions: buildTtsAdditions(),
  }
  const model = defaultTtsModelForResource(resourceId)
  if (model) req_params.model = model

  const body = {
    user: { uid: 'feel-quote-studio' },
    unique_id: requestId.replace(/-/g, '').slice(0, 32),
    req_params,
  }

  async function submitWithHeaders(hdrs) {
    const res = await fetch(SUBMIT_URL, {
      method: 'POST',
      headers: hdrs,
      body: JSON.stringify(body),
    })
    const raw = await res.text()
    let json
    try {
      json = JSON.parse(raw)
    } catch {
      throw new Error(`submit 非 JSON (${res.status}): ${raw.slice(0, 300)}`)
    }
    if (!res.ok) {
      throw new Error(`submit HTTP ${res.status}: ${json?.message || raw.slice(0, 300)}`)
    }
    assertVolcOk(json, 'submit')
    const taskId = json.data?.task_id
    if (!taskId) throw new Error('submit 未返回 task_id')
    return { taskId, headers: hdrs }
  }

  try {
    return await submitWithHeaders(headers)
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    const canFallback =
      creds.appId &&
      creds.accessKey &&
      creds.apiKey &&
      /grant|401|403|unauthorized/i.test(msg)
    if (!canFallback) throw e
    console.warn('[doubao] async submit app+token failed, fallback to X-Api-Key')
    const fallbackHeaders = buildVolcTtsHeaders({
      apiKey: creds.apiKey,
      resourceId,
      requestId,
    })
    return await submitWithHeaders(fallbackHeaders)
  }
}

async function pollTaskResult(taskId, headers, onProgress) {
  const maxAttempts = parseInt(process.env.VOLC_TTS_POLL_MAX ?? '', 10) || 120
  const intervalMs = parseInt(process.env.VOLC_TTS_POLL_MS ?? '', 10) || 600

  for (let i = 0; i < maxAttempts; i++) {
    const res = await fetch(QUERY_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify({ task_id: taskId }),
    })
    const raw = await res.text()
    let json
    try {
      json = JSON.parse(raw)
    } catch {
      throw new Error(`query 非 JSON: ${raw.slice(0, 300)}`)
    }
    if (!res.ok) {
      throw new Error(`query HTTP ${res.status}: ${json?.message || raw.slice(0, 300)}`)
    }
    assertVolcOk(json, 'query')

    const data = json.data ?? {}
    const status = data.task_status

    if (status === TASK_SUCCESS) {
      if (!data.audio_url) throw new Error('任务成功但未返回 audio_url')
      return data
    }
    if (status === TASK_FAILED) {
      throw new Error(json.message || data.message || '豆包 TTS 任务失败')
    }

    onProgress?.(
      Math.min(38, 14 + Math.floor((i / maxAttempts) * 24)),
      '豆包正在合成配音与时间轴…',
    )
    await sleep(intervalMs)
  }
  throw new Error('豆包异步 TTS 超时，请稍后重试')
}

async function downloadAudio(url) {
  const res = await fetch(url)
  if (!res.ok) {
    throw new Error(`下载配音失败 HTTP ${res.status}`)
  }
  return Buffer.from(await res.arrayBuffer())
}

/**
 * 异步长文本 TTS + 句级时间戳
 */
export async function synthesizeDoubaoTtsAsync({
  apiKey,
  appId,
  accessKey,
  resourceId,
  speaker,
  text,
  sampleRate = 24000,
  onProgress,
}) {
  const creds = resolveVolcTtsCredentials({ apiKey, appId, accessKey })
  const clean = text.trim()
  if (!clean) throw new Error('合成文本为空')

  onProgress?.(12, '提交豆包异步配音（带时间轴）…')
  const { taskId, headers } = await submitAsyncTask({
    creds,
    resourceId,
    speaker,
    text: clean.slice(0, 10000),
    sampleRate,
  })

  const data = await pollTaskResult(taskId, headers, onProgress)
  onProgress?.(40, '下载配音与时间轴…')

  const audio = await downloadAudio(data.audio_url)

  let timedCues = sentencesToPunctuationTimedCues(data.sentences)

  if (timedCues.length === 0) {
    throw new Error('异步 TTS 未返回 sentences 时间戳（可能命中缓存，请换一句文案重试）')
  }

  return {
    audio,
    timedCues,
    source: 'async',
    taskId,
  }
}

/**
 * 优先异步时间戳；失败则回退 SSE 流式（无时间戳，由调用方估时）
 */
export async function synthesizeDoubaoTtsWithTimestamps({
  apiKey,
  appId,
  accessKey,
  resourceId,
  speaker,
  text,
  sampleRate = 24000,
  onProgress,
}) {
  const creds = resolveVolcTtsCredentials({ apiKey, appId, accessKey })

  try {
    return await synthesizeDoubaoTtsAsync({
      ...creds,
      resourceId,
      speaker,
      text,
      sampleRate,
      onProgress,
    })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    console.warn('[doubao] async TTS fallback to SSE:', msg)
    onProgress?.(14, '异步配音不可用，改用流式配音…')
    const audio = await synthesizeDoubaoTtsMp3({
      ...creds,
      resourceId,
      speaker,
      text,
      sampleRate,
    })
    return { audio, timedCues: null, source: 'sse', fallbackReason: msg }
  }
}
