/**
 * Mureka 国内版：纯音乐生成（异步任务 + 轮询）
 * 线上用户配乐：云端只存 Mureka 音频 URL，30 秒裁切在用户本机 FFmpeg.wasm 完成
 * @see https://platform.mureka.cn/docs/api/operations/post-v1-instrumental-generate.html
 */
import { buildMurekaInstrumentalPrompt } from './murekaBgmPrompt.mjs'
import { downloadAndTrimInstrumentalToMp3Buffer } from './murekaBgmTranscode.mjs'
import { TARGET_DURATION_SEC } from '../../shared/videoDimensions.mjs'

const API_BASE = (process.env.MUREKA_API_BASE || 'https://api.mureka.cn').replace(/\/$/, '')
const POLL_INTERVAL_MS = Number(process.env.MUREKA_POLL_INTERVAL_MS || 3000)
const POLL_TIMEOUT_MS = Number(process.env.MUREKA_POLL_TIMEOUT_MS || 180000)
const MODEL = process.env.MUREKA_INSTRUMENTAL_MODEL?.trim() || 'mureka-7.6'

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms))
}

function apiKey() {
  const key = process.env.MUREKA_API_KEY?.trim()
  if (!key) throw new Error('Mureka 配乐生成未配置（请设置 MUREKA_API_KEY）')
  return key
}

function headers() {
  return {
    Authorization: `Bearer ${apiKey()}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  }
}

async function murekaPost(path, body) {
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60000),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const msg = data?.error?.message || data?.message || data?.failed_reason || `Mureka 请求失败 (${res.status})`
    throw new Error(msg)
  }
  return data
}

async function murekaGet(path) {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: headers(),
    signal: AbortSignal.timeout(60000),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const msg = data?.error?.message || data?.message || `Mureka 查询失败 (${res.status})`
    throw new Error(msg)
  }
  return data
}

export async function pollInstrumentalTask(taskId) {
  const terminal = new Set(['succeeded', 'failed', 'timeouted', 'cancelled'])
  const deadline = Date.now() + POLL_TIMEOUT_MS
  let lastStatus = ''

  while (Date.now() < deadline) {
    const data = await murekaGet(`/v1/instrumental/query/${encodeURIComponent(taskId)}`)
    lastStatus = data.status || ''
    if (terminal.has(lastStatus)) {
      if (lastStatus !== 'succeeded') {
        const reason = data.failed_reason || lastStatus
        throw new Error(`配乐生成失败：${reason}`)
      }
      return data
    }
    await sleep(POLL_INTERVAL_MS)
  }

  throw new Error(`配乐生成超时（最后状态：${lastStatus || 'unknown'}）`)
}

export function pickInstrumentalAudioUrl(result) {
  const choice = result?.choices?.[0]
  return choice?.url || choice?.flac_url || null
}

/** 提交 Mureka 任务（仅提交，不轮询） */
export async function submitInstrumentalGeneration(opts) {
  const quote = String(opts.quote || '').trim()
  if (!quote) throw new Error('请提供口播文案')

  const mood = opts.mood || 'neutral'
  const prompt = await buildMurekaInstrumentalPrompt(quote, mood)
  const task = await murekaPost('/v1/instrumental/generate', {
    model: MODEL,
    prompt,
    n: 1,
  })

  const taskId = String(task.id || '').trim()
  if (!taskId) throw new Error('Mureka 未返回任务 ID')

  return { taskId, mood, prompt }
}

function shortTitle() {
  return 'AI 纯音乐'
}

/**
 * Mureka 异步任务，返回原始音频 URL（不下载、不裁切）
 * @param {{ quote: string, mood?: string, onStatus?: (msg: string) => void }} opts
 */
export async function generateInstrumentalAudioUrl(opts) {
  const quote = String(opts.quote || '').trim()
  if (!quote) throw new Error('请提供口播文案')

  const mood = opts.mood || 'neutral'
  opts.onStatus?.('构建配乐提示词…')
  const prompt = await buildMurekaInstrumentalPrompt(quote, mood)

  opts.onStatus?.('提交 Mureka 生成任务…')
  const task = await murekaPost('/v1/instrumental/generate', {
    model: MODEL,
    prompt,
    n: 1,
  })

  const taskId = String(task.id || '').trim()
  if (!taskId) throw new Error('Mureka 未返回任务 ID')

  opts.onStatus?.(`轮询任务 ${taskId}…`)
  const result = await pollInstrumentalTask(taskId)
  const audioUrl = pickInstrumentalAudioUrl(result)
  if (!audioUrl) throw new Error('Mureka 未返回音频地址')

  return { audioUrl, taskId, mood, prompt }
}

/**
 * 运维脚本：下载 Mureka 音频并在服务端裁切为 30 秒 MP3
 * @param {{ quote: string, mood?: string, onStatus?: (msg: string) => void }} opts
 */
export async function generateInstrumentalMp3Buffer(opts) {
  const { audioUrl, taskId, mood, prompt } = await generateInstrumentalAudioUrl(opts)
  opts.onStatus?.('下载并裁切为 30 秒 MP3…')
  const mp3Buffer = await downloadAndTrimInstrumentalToMp3Buffer(audioUrl)
  return { mp3Buffer, taskId, mood, prompt }
}

/**
 * @param {{ quote: string, mood?: string }} opts
 */
export async function generateInstrumentalBgmForQuote(opts) {
  const { audioUrl, taskId, mood } = await generateInstrumentalAudioUrl(opts)
  const key = `mk:${taskId}`

  return {
    key,
    id: key,
    taskId,
    title: shortTitle(),
    durationSec: TARGET_DURATION_SEC,
    duration: TARGET_DURATION_SEC,
    source: 'mureka',
    mood,
    audioUrl,
    storage: 'cloud',
  }
}
