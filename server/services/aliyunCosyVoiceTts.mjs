import { findVoiceEntry } from './voicesCatalog.mjs'
import { wordsToPunctuationTimedCues } from './subtitleTiming.mjs'

const TTS_URL =
  'https://dashscope.aliyuncs.com/api/v1/services/audio/tts/SpeechSynthesizer'

/**
 * CosyVoice 复刻音色方言指令（须与官方文档一致，勿写「潮汕话」等未列方言）
 * @see https://help.aliyun.com/zh/model-studio/non-realtime-cosyvoice-api
 */
export const COSYVOICE_DIALECT_INSTRUCTIONS = {
  /** 闽南语 / 潮汕话（闽南方言）— 官方句式 */
  minnan: '请用闽南话表达。',
  teochew: '请用闽南话表达。',
  cantonese: '请用广东话表达。',
  sichuan: '请用四川话表达。',
  dongbei: '请用东北话表达。',
  shanghai: '请用上海话表达。',
}

export function isCosyVoiceResource(resourceId) {
  return /^cosyvoice-/.test(String(resourceId || '').trim())
}

export function getDashscopeApiKey() {
  return process.env.DASHSCOPE_API_KEY?.trim() || ''
}

export function isDashscopeTtsConfigured() {
  return Boolean(getDashscopeApiKey())
}

function resolveDialectInstruction(entry) {
  const dialect = String(entry?.dialect || '').trim().toLowerCase()
  if (dialect && COSYVOICE_DIALECT_INSTRUCTIONS[dialect]) {
    return COSYVOICE_DIALECT_INSTRUCTIONS[dialect]
  }
  return undefined
}

function resolveSynthesisParams({ resourceId, speaker }) {
  const entry = findVoiceEntry(resourceId, speaker)
  const rate = Number(entry?.rate)
  const dialectInstruction = resolveDialectInstruction(entry)
  const customInstruction = entry?.instruction?.trim() || undefined
  return {
    model: String(resourceId || '').trim(),
    voice: String(speaker || '').trim(),
    rate: Number.isFinite(rate) && rate > 0 ? rate : 1.0,
    /** 方言音色优先用官方闽南话/粤语等固定指令，避免误写「潮汕话」导致回退普通话 */
    instruction: dialectInstruction || customInstruction || undefined,
    dialect: entry?.dialect || null,
    sampleRate: Number(entry?.sample_rate) || 24000,
    wordTimestampEnabled: entry?.word_timestamp_enabled !== false,
  }
}

function buildInputPayload({
  text,
  voice,
  rate,
  instruction,
  dialect,
  sampleRate,
  wordTimestampEnabled,
}) {
  const input = {
    text: text.trim(),
    voice,
    format: 'mp3',
    sample_rate: sampleRate,
    rate,
  }
  if (instruction) {
    input.instruction = instruction
  } else if (dialect) {
    throw new Error(`CosyVoice 方言音色缺少 instruction（dialect=${dialect}）`)
  }
  if (wordTimestampEnabled) input.word_timestamp_enabled = true
  return input
}

async function downloadAudio(url) {
  const res = await fetch(url)
  if (!res.ok) {
    throw new Error(`下载 CosyVoice 音频失败 HTTP ${res.status}`)
  }
  return Buffer.from(await res.arrayBuffer())
}

function wordsJoinText(words) {
  return words.map((w) => w.text ?? '').join('')
}

/**
 * CosyVoice SSE 会多次推送 sentence-end：
 * - 常见为「递增草稿」（前几次是前文前缀、时间轴已是全片绝对时间）→ 只能用最后一次
 * - 少见为「按句分段」（每段 0 起算）→ 才需要 offset 拼接
 */
function extractCosyVoiceTimedCues(events) {
  const ends = events.filter(
    (ev) => ev.output?.type === 'sentence-end' && ev.output.sentence?.words?.length,
  )
  if (!ends.length) return []

  const lastWords = ends[ends.length - 1].output.sentence.words
  const uniqueWordLists = []
  const seen = new Set()

  for (const ev of ends) {
    const words = ev.output.sentence.words
    const key = wordsJoinText(words)
    if (seen.has(key)) continue
    seen.add(key)
    uniqueWordLists.push(words)
  }

  if (uniqueWordLists.length <= 1) {
    return wordsToPunctuationTimedCues(lastWords)
  }

  const lastText = wordsJoinText(uniqueWordLists[uniqueWordLists.length - 1])
  const progressivePrefixes = uniqueWordLists.slice(0, -1).every((words) => {
    const t = wordsJoinText(words)
    return t.length > 0 && t.length < lastText.length && lastText.startsWith(t)
  })

  // 递增草稿：合并 offset 会把第 2+ 段推到片尾 → 仅开头一句有字幕、结尾字幕齐闪
  if (progressivePrefixes) {
    return wordsToPunctuationTimedCues(lastWords)
  }

  const mergedWords = []
  let offsetMs = 0
  for (const words of uniqueWordLists) {
    let localMax = 0
    for (const w of words) {
      const begin = Number(w.begin_time)
      const end = Number(w.end_time)
      if (!Number.isFinite(begin) || !Number.isFinite(end)) continue
      mergedWords.push({
        text: w.text,
        begin_time: begin + offsetMs,
        end_time: end + offsetMs,
      })
      localMax = Math.max(localMax, end)
    }
    offsetMs += localMax
  }

  return wordsToPunctuationTimedCues(mergedWords)
}

function parseSseJsonLines(body) {
  const events = []
  for (const line of body.split(/\r?\n/)) {
    if (!line.startsWith('data:')) continue
    const raw = line.slice(5).trim()
    if (!raw || raw === '[DONE]') continue
    try {
      events.push(JSON.parse(raw))
    } catch {
      /* ignore */
    }
  }
  return events
}

/**
 * 流式合成：拼接 MP3，并从 sentence-end 提取字级时间戳
 */
async function synthesizeCosyVoiceStreamingMp3({
  apiKey,
  model,
  input,
  onProgress,
}) {
  const res = await fetch(TTS_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'X-DashScope-SSE': 'enable',
    },
    body: JSON.stringify({ model, input }),
  })

  const body = await res.text()
  if (!res.ok) {
    let msg = body.slice(0, 400)
    try {
      const j = JSON.parse(body)
      msg = j.message || j.code || msg
    } catch {
      /* ignore */
    }
    throw new Error(`阿里云 CosyVoice HTTP ${res.status}: ${msg}`)
  }

  const events = parseSseJsonLines(body)
  const audioChunks = []
  const timedCues = extractCosyVoiceTimedCues(events)

  for (const ev of events) {
    const out = ev.output
    if (!out) continue
    const data = out.audio?.data
    if (typeof data === 'string' && data.length > 0) {
      audioChunks.push(Buffer.from(data, 'base64'))
      onProgress?.(20, '阿里云配音生成中…')
    }
  }

  if (audioChunks.length === 0) {
    const last = events[events.length - 1]
    const url = last?.output?.audio?.url
    if (url) {
      return { audio: await downloadAudio(url), timedCues, source: 'dashscope-sse-url' }
    }
    throw new Error('阿里云 CosyVoice 未返回音频数据')
  }

  return {
    audio: Buffer.concat(audioChunks),
    timedCues: timedCues.length ? timedCues : null,
    source: 'dashscope-sse',
  }
}

/**
 * 非流式合成（回退）
 */
async function synthesizeCosyVoiceMp3({ apiKey, model, input }) {
  const res = await fetch(TTS_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ model, input }),
  })

  const json = await res.json()
  if (!res.ok) {
    throw new Error(
      `阿里云 CosyVoice HTTP ${res.status}: ${json?.message || json?.code || '合成失败'}`,
    )
  }
  if (json.code && json.code !== 'Success' && json.code !== '') {
    throw new Error(json.message || `CosyVoice 错误: ${json.code}`)
  }

  const audioObj = json.output?.audio
  if (!audioObj) throw new Error('阿里云 CosyVoice 响应缺少 audio')

  if (typeof audioObj.data === 'string' && audioObj.data.length > 0) {
    return { audio: Buffer.from(audioObj.data, 'base64'), timedCues: null, source: 'dashscope' }
  }
  if (audioObj.url) {
    return {
      audio: await downloadAudio(audioObj.url),
      timedCues: null,
      source: 'dashscope-url',
    }
  }
  throw new Error('阿里云 CosyVoice 未返回音频 URL 或 data')
}

export async function synthesizeAliyunCosyVoiceMp3({
  resourceId,
  speaker,
  text,
  onProgress,
}) {
  const apiKey = getDashscopeApiKey()
  if (!apiKey) {
    throw new Error('未配置 DASHSCOPE_API_KEY，无法使用阿里云 CosyVoice 配音')
  }

  const { model, voice, rate, instruction, dialect, sampleRate, wordTimestampEnabled } =
    resolveSynthesisParams({ resourceId, speaker })
  if (!model || !voice) throw new Error('CosyVoice 模型或音色未指定')
  const clean = String(text || '').trim()
  if (!clean) throw new Error('合成文本为空')

  const input = buildInputPayload({
    text: clean.slice(0, 20000),
    voice,
    rate,
    instruction,
    dialect,
    sampleRate,
    wordTimestampEnabled,
  })

  onProgress?.(12, dialect === 'minnan' || dialect === 'teochew' ? '闽南语配音生成中…' : '阿里云 CosyVoice 配音…')

  try {
    return await synthesizeCosyVoiceStreamingMp3({
      apiKey,
      model,
      input,
      onProgress,
    })
  } catch (e) {
    console.warn('[cosyvoice] SSE failed, fallback to sync:', e instanceof Error ? e.message : e)
    return synthesizeCosyVoiceMp3({ apiKey, model, input })
  }
}

export async function synthesizeAliyunCosyVoiceWithTimestamps(opts) {
  const result = await synthesizeAliyunCosyVoiceMp3(opts)
  return {
    audio: result.audio,
    timedCues: result.timedCues?.length ? result.timedCues : null,
    source: result.source || 'dashscope',
  }
}
