import express from 'express'
import cors from 'cors'
import multer from 'multer'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import dotenv from 'dotenv'
import { getLocalQuoteCount, QUOTE_CATEGORIES } from './services/localQuoteLibrary.mjs'
import { generateQuoteForApp } from './services/quoteGenerate.mjs'
import { getLocalVoiceStats } from './services/localVoiceLibrary.mjs'
import {
  createRenderJob,
  getRenderJob,
  renderJobSnapshot,
} from './services/renderJobs.mjs'
import { runRenderJob } from './services/runRender.mjs'
import { synthesizeVoicePreview } from './services/voicePreview.mjs'
import { isVolcTtsConfigured } from './services/volcTtsAuth.mjs'
import { isDashscopeTtsConfigured } from './services/aliyunCosyVoiceTts.mjs'
import {
  getVoicePreviewStats,
  VOICE_PREVIEW_TEXT,
} from './services/voicePreviewLibrary.mjs'
import { enrichStockItem } from './services/stockMood.mjs'
import {
  loadLocalStockManifestForDisplay,
  loadLocalStockManifest,
  videosDir,
} from './services/stockLibrary.mjs'
import { searchVideosForQuote } from './services/stockSearch.mjs'
import { importSearchItemToLibraryAsync, getLocalItemById } from './services/stockImport.mjs'
import { getRemotePreviewUrl } from './services/stockRemotePreview.mjs'
import { proxyRemoteVideoToResponse } from './services/proxyRemoteVideo.mjs'
import {
  TARGET_DURATION_SEC,
  QUOTE_CHAR_MIN,
  QUOTE_CHAR_MAX,
  countQuoteChars,
} from './services/videoConstants.mjs'
import { VIDEO_WIDTH, VIDEO_HEIGHT } from '../shared/videoDimensions.mjs'
import { BGM_GENERATE_POINTS_COST } from '../shared/bgmGenerateBilling.mjs'
import { estimateDoubaoTtsBilling } from './services/doubaoTtsBilling.mjs'
import {
  ensureGeneratedBgmStoreFile,
  createPendingGeneratedBgm,
  listGeneratedBgmForUser,
  getGeneratedBgmRecord,
  taskIdFromKey,
} from './services/generatedBgmStore.mjs'
import {
  enqueueGeneratedBgmJob,
  newGeneratedBgmJobKey,
  resumePendingGeneratedBgmJobs,
} from './services/generatedBgmJob.mjs'
import { getBgmRemoteUrl } from './services/bgmRemotePreview.mjs'
import {
  prepareClientRender,
  probeClipDurationsFromPaths,
} from './services/prepareClientRender.mjs'
import {
  probeVideoDurationSeconds,
  summarizeClipSelection,
} from './services/videoMontage.mjs'
import { ensureStockPoster, posterFilePath } from './services/stockPoster.mjs'
import { loadBgmManifest, resolveBgmPath, isMoodBgmId } from './services/bgmCatalog.mjs'
import { ensureBgmWavFile } from './services/bgmWav.mjs'
import {
  proxyToAiMatchHub,
  fetchHubSession,
  fetchHubPoints,
  consumeHubPoints,
  fetchPaymentPacks,
  createWechatNativeOrder,
  getAiMatchHubBaseUrl,
} from './services/aiMatchHubProxy.mjs'
import {
  recordComposeUsage,
  attachStockUsage,
  attachBgmUsage,
  attachVoiceUsage,
  ensureUsageStatsFile,
  getBgmUseCount,
} from './services/libraryUsageStats.mjs'
import {
  reportVlogStatsToHub,
  VLOG_SIGNUP_SOURCE,
} from './services/vlogHubAnalytics.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(__dirname, '..')
dotenv.config({ path: path.join(root, '.env') })

const PORT = Number(process.env.PORT) || 3847
const isProd = process.env.NODE_ENV === 'production'
/** 生产反代子路径，如 /vlog（勿带末尾斜杠） */
const PUBLIC_PATH = (process.env.PUBLIC_PATH || '').replace(/\/$/, '')

const uploadsDir = path.join(__dirname, 'uploads')
const outputDir = path.join(__dirname, 'output')
const voicesPath = path.join(__dirname, 'data', 'voices.json')

fs.mkdirSync(uploadsDir, { recursive: true })
fs.mkdirSync(outputDir, { recursive: true })

const upload = multer({
  storage: multer.diskStorage({
    destination: uploadsDir,
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname) || '.mp4'
      cb(null, `${randomUUID()}${ext}`)
    },
  }),
  limits: { fileSize: 120 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (/^video\//.test(file.mimetype) || /\.(mp4|mov|webm)$/i.test(file.originalname)) {
      cb(null, true)
    } else {
      cb(new Error('仅支持视频文件（mp4 / mov / webm）'))
    }
  },
})

function loadManifest() {
  return loadLocalStockManifest()
}

function loadVoices() {
  return JSON.parse(fs.readFileSync(voicesPath, 'utf8'))
}

/** 下发给前端的 BGM 条目：不含 mood / tag 等后台字段 */
function publicBgmTrack(t) {
  return {
    id: t.id,
    title: t.title,
    durationSec: t.durationSec,
    duration: t.durationSec ?? t.duration,
    previewUrl: `/api/bgm/${t.id}/file`,
  }
}

/** 下发给前端的 AI 配乐条目（音频经同源代理，30 秒裁切在用户本机） */
function publicGeneratedBgmItem(item) {
  const status = item.status || (item.audioUrl ? 'ready' : 'pending')
  const murekaTaskId = item.murekaTaskId || item.taskId || taskIdFromKey(item.key)
  const out = {
    key: item.key,
    id: item.id,
    title: item.title,
    durationSec: item.durationSec,
    duration: item.duration,
    source: item.source,
    storage: item.storage || 'cloud',
    quote: item.quote,
    createdAt: item.createdAt,
    status,
    error: status === 'failed' ? item.error || '生成失败' : null,
  }
  if (status === 'ready' && murekaTaskId) {
    out.previewUrl = `/api/bgm/generated/${encodeURIComponent(murekaTaskId)}/audio`
  }
  return out
}

/** 语录接口：保留 mood 供成片逻辑，去掉带中文标签的 atmosphere 等 */
function publicQuotePayload(payload) {
  const { atmosphere, ...rest } = payload
  return rest
}

/** 音色列表：仅 speaker + name，不含 tag */
function publicVoices(data) {
  const voices = {}
  for (const [resourceId, list] of Object.entries(data.voices || {})) {
    voices[resourceId] = (list || []).map(({ speaker, name }) => ({ speaker, name }))
  }
  return {
    resources: data.resources,
    voices,
  }
}

const app = express()
app.use(cors())
app.use(express.json({ limit: '2mb' }))

ensureUsageStatsFile()
ensureGeneratedBgmStoreFile()
resumePendingGeneratedBgmJobs()

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    composeEngine: 'overlay-png-v9-wasm-720p',
    clientRender: true,
    videoWidth: VIDEO_WIDTH,
    videoHeight: VIDEO_HEIGHT,
    videoResolution: `${VIDEO_WIDTH}x${VIDEO_HEIGHT}`,
    subtitleTiming: 'punctuation',
    subtitleStyles: ['horizontal', 'vertical'],
    atmosphere: true,
    subtitleFade: false,
    dashscope: Boolean(process.env.DASHSCOPE_API_KEY?.trim()),
    dashscopeTts: isDashscopeTtsConfigured(),
    localQuoteCount: getLocalQuoteCount(),
    localVoice: getLocalVoiceStats(),
    quoteSource: 'local',
    doubao: isVolcTtsConfigured(),
    voicePreview:
      getVoicePreviewStats().complete ||
      isVolcTtsConfigured() ||
      isDashscopeTtsConfigured(),
    voicePreviewLocal: getVoicePreviewStats(),
    voicePreviewText: VOICE_PREVIEW_TEXT,
    stockCount: loadManifest().length,
    stockSearch:
      Boolean(process.env.PEXELS_API_KEY?.trim()) ||
      Boolean(process.env.PIXABAY_API_KEY?.trim()),
    stockSearchPointsCost: 0,
    pexels: Boolean(process.env.PEXELS_API_KEY?.trim()),
    pixabay: Boolean(process.env.PIXABAY_API_KEY?.trim()),
    bgmCount: loadBgmManifest().length,
    bgmGenerate: Boolean(process.env.MUREKA_API_KEY?.trim()),
    bgmGeneratePointsCost: BGM_GENERATE_POINTS_COST,
    /** @deprecated 使用 bgmGenerate */
    bgmSearch: Boolean(process.env.MUREKA_API_KEY?.trim()),
    bgmSearchPointsCost: BGM_GENERATE_POINTS_COST,
    targetDurationSec: TARGET_DURATION_SEC,
    quoteCharRange: [QUOTE_CHAR_MIN, QUOTE_CHAR_MAX],
    aiMatchHubUrl: getAiMatchHubBaseUrl(),
  })
})

function pickAuthHeader(req) {
  const h = req.headers.authorization
  return typeof h === 'string' && h.trim() ? h.trim() : ''
}

app.post('/api/auth/send-code', async (req, res) => {
  try {
    const { status, data } = await proxyToAiMatchHub('/api/v1/auth/send-code', {
      method: 'POST',
      body: JSON.stringify(req.body ?? {}),
    })
    res.status(status).json(data)
  } catch (e) {
    res.status(503).json({ error: e.message })
  }
})

app.post('/api/auth/register', async (req, res) => {
  try {
    const body = {
      ...(req.body ?? {}),
      signupSource:
        typeof req.body?.signupSource === 'string' && req.body.signupSource.trim()
          ? req.body.signupSource.trim()
          : VLOG_SIGNUP_SOURCE,
    }
    const { status, data } = await proxyToAiMatchHub('/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify(body),
    })
    res.status(status).json(data)
  } catch (e) {
    res.status(503).json({ error: e.message })
  }
})

/** 记录 Vlog 页面 PV/UV（转发主站，回写 Cookie） */
app.post('/api/analytics/page-view', async (req, res) => {
  try {
    const cookie = req.headers.cookie || ''
    const upstream = await fetch(
      `${getAiMatchHubBaseUrl()}/api/analytics/vlog/page-view`,
      {
        method: 'POST',
        headers: cookie ? { cookie } : {},
      },
    )
    const setCookie = upstream.headers.get('set-cookie')
    if (setCookie) res.setHeader('set-cookie', setCookie)
    const data = await upstream.json().catch(() => ({}))
    res.status(upstream.status).json(data)
  } catch (e) {
    res.status(503).json({ error: e.message })
  }
})

app.post('/api/auth/login', async (req, res) => {
  try {
    const { status, data } = await proxyToAiMatchHub('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify(req.body ?? {}),
    })
    res.status(status).json(data)
  } catch (e) {
    res.status(503).json({ error: e.message })
  }
})

app.get('/api/auth/me', async (req, res) => {
  const authorization = pickAuthHeader(req)
  if (!authorization) {
    return res.json({ user: null, points: null })
  }
  try {
    const user = await fetchHubSession(authorization)
    if (!user) {
      return res.status(401).json({ error: '未登录或令牌无效', user: null })
    }
    const points = await fetchHubPoints(authorization)
    return res.json({ user, points })
  } catch (e) {
    return res.status(503).json({ error: e.message })
  }
})

/** 获取或生成当前用户 6 位邀请码 */
app.get('/api/account/invite-code', async (req, res) => {
  const authorization = pickAuthHeader(req)
  if (!authorization) {
    return res.status(401).json({ error: '请先登录' })
  }
  try {
    const { status, data } = await proxyToAiMatchHub('/api/v1/account/invite-code', {
      headers: { Authorization: authorization },
    })
    res.status(status).json(data)
  } catch (e) {
    res.status(503).json({ error: e.message })
  }
})

/** 积分充值套餐（AI干活网） */
app.get('/api/payment/packs', async (_req, res) => {
  try {
    const { status, data } = await fetchPaymentPacks()
    res.status(status).json(data)
  } catch (e) {
    res.status(503).json({ error: e.message })
  }
})

/** 微信扫码购买积分（AI干活网） */
app.post('/api/payment/wechat/native', async (req, res) => {
  const authorization = pickAuthHeader(req)
  if (!authorization) {
    return res.status(401).json({ error: '请先登录后再充值' })
  }
  try {
    const packId = req.body?.packId
    const { status, data } = await createWechatNativeOrder(authorization, packId)
    res.status(status).json(data)
  } catch (e) {
    res.status(503).json({ error: e.message })
  }
})

app.get('/api/voices', (_req, res) => {
  res.json(attachVoiceUsage(publicVoices(loadVoices())))
})

app.get('/api/bgm', (_req, res) => {
  const raw = loadBgmManifest().map(publicBgmTrack)
  const moodTracks = raw
    .filter((t) => isMoodBgmId(t.id))
    .map((t) => ({ ...t, useCount: getBgmUseCount(t.id) }))
    .sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }))
  const libraryTracks = attachBgmUsage(raw.filter((t) => !isMoodBgmId(t.id)))
  res.json({
    tracks: [...moodTracks, ...libraryTracks],
    sourceNote: '曲库含 Mixkit 免版权 BGM 与 Mureka 情绪配乐',
  })
})

/** 成片成功后上报本地库素材使用（无需登录，全站累计） */
app.post('/api/library/record-usage', (req, res) => {
  try {
    const { stockVideoIds, bgmId, speaker } = req.body ?? {}
    const usage = recordComposeUsage({ stockVideoIds, bgmId, speaker })
    res.json({ ok: true, ...usage })
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

/** 须在 /api/bgm/:id/file 之前注册，否则 :id 会吃掉 "remote" */
app.get('/api/bgm/remote/file', async (req, res) => {
  const key = String(req.query.key || '')
  const url = getBgmRemoteUrl(key)
  if (!url) {
    return res.status(404).json({ error: '配乐预览已过期，请重新搜索' })
  }
  try {
    const upstream = await fetch(url, { signal: AbortSignal.timeout(60000) })
    if (!upstream.ok) {
      return res.status(502).json({ error: '无法拉取远程配乐' })
    }
    const ct = upstream.headers.get('content-type') || 'audio/mpeg'
    res.setHeader('Content-Type', ct)
    res.setHeader('Cache-Control', 'private, max-age=3600')
    res.setHeader('Accept-Ranges', 'bytes')
    const buf = Buffer.from(await upstream.arrayBuffer())
    res.send(buf)
  } catch (e) {
    res.status(502).json({ error: e.message || '配乐加载失败' })
  }
})

/** 当前用户已生成的 AI 配乐（云端存 Mureka 链接，按口播可选过滤） */
app.get('/api/bgm/generated', async (req, res) => {
  const authorization = pickAuthHeader(req)
  if (!authorization) {
    return res.status(401).json({ error: '请先登录' })
  }
  try {
    const user = await fetchHubSession(authorization)
    if (!user?.id) {
      return res.status(401).json({ error: '未登录或令牌无效' })
    }
    const quote = String(req.query.quote || '').trim()
    const items = listGeneratedBgmForUser(String(user.id), quote ? { quote } : {})
    res.json({ items: items.map(publicGeneratedBgmItem) })
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

/** 代理用户自己的 Mureka 原始音频（供本机试听 / 裁切） */
app.get('/api/bgm/generated/:taskId/audio', async (req, res) => {
  const authorization = pickAuthHeader(req)
  if (!authorization) {
    return res.status(401).json({ error: '请先登录' })
  }
  try {
    const user = await fetchHubSession(authorization)
    if (!user?.id) {
      return res.status(401).json({ error: '未登录或令牌无效' })
    }
    const taskId = String(req.params.taskId || '').trim()
    const record = getGeneratedBgmRecord(String(user.id), taskId)
    if (!record?.audioUrl || record.status !== 'ready') {
      return res.status(404).json({ error: '配乐不存在或尚未生成完成' })
    }
    const upstream = await fetch(record.audioUrl, {
      signal: AbortSignal.timeout(120000),
    })
    if (!upstream.ok) {
      return res.status(502).json({ error: `拉取 Mureka 音频失败 (${upstream.status})` })
    }
    const buf = Buffer.from(await upstream.arrayBuffer())
    const ctype = upstream.headers.get('content-type') || 'audio/mpeg'
    res.setHeader('Content-Type', ctype)
    res.setHeader('Cache-Control', 'private, max-age=3600')
    res.send(buf)
  } catch (e) {
    if (!res.headersSent) res.status(502).json({ error: e.message || '配乐加载失败' })
  }
})

/** Mureka 纯音乐生成（云端存链接，30 秒裁切在用户本机） */
app.post('/api/bgm/generate', async (req, res) => {
  if (!process.env.MUREKA_API_KEY?.trim()) {
    return res.status(503).json({ error: 'AI 配乐生成未配置' })
  }

  const authorization = pickAuthHeader(req)
  if (!authorization) {
    return res.status(401).json({ error: '生成配乐需先登录' })
  }

  const user = await fetchHubSession(authorization)
  if (!user?.id) {
    return res.status(401).json({ error: '未登录或令牌无效' })
  }

  const consumed = await consumeHubPoints(authorization, BGM_GENERATE_POINTS_COST)
  if (!consumed.ok) {
    const msg =
      consumed.data?.error ||
      (consumed.status === 409 ? '积分不足' : '积分扣减失败')
    return res.status(consumed.status === 409 ? 409 : 502).json({
      error: msg,
      balance: consumed.data?.balance,
      required: BGM_GENERATE_POINTS_COST,
    })
  }

  try {
    const quote = String(req.body?.quote || '').trim()
    const mood = req.body?.mood
    if (!quote) {
      return res.status(400).json({ error: '请提供口播文案' })
    }

    const jobKey = newGeneratedBgmJobKey()
    const item = createPendingGeneratedBgm(String(user.id), { jobKey, quote, mood })
    enqueueGeneratedBgmJob({
      userId: String(user.id),
      jobKey,
      quote,
      mood,
    })

    const publicItem = publicGeneratedBgmItem(item)
    res.json({
      status: 'pending',
      item: publicItem,
      items: [publicItem],
      pointsCost: BGM_GENERATE_POINTS_COST,
      balance: consumed.data?.balance,
      deducted: consumed.data?.deducted,
    })
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

app.get('/api/bgm/:id/file', (req, res) => {
  try {
    const { path: file } = resolveBgmPath(req.params.id)
    res.setHeader('Content-Type', 'audio/mpeg')
    res.setHeader('Cache-Control', 'public, max-age=86400')
    res.sendFile(file, (err) => {
      if (err && !res.headersSent) {
        res.status(500).json({ error: err.message })
      }
    })
  } catch (e) {
    res.status(404).json({ error: e.message })
  }
})

app.get('/api/bgm/:id/wav', async (req, res) => {
  try {
    const { path: mp3Path } = resolveBgmPath(req.params.id)
    const wavPath = await ensureBgmWavFile(mp3Path)
    res.setHeader('Content-Type', 'audio/wav')
    res.setHeader('Cache-Control', 'public, max-age=86400')
    res.sendFile(wavPath, (err) => {
      if (err && !res.headersSent) {
        res.status(500).json({ error: err.message })
      }
    })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

/** 音色试听：优先本地预生成 MP3（npm run generate-voice-previews） */
app.post('/api/voices/preview', async (req, res) => {
  const { resourceId, speaker } = req.body ?? {}
  if (!resourceId || !speaker) {
    return res.status(400).json({ error: '请指定 resourceId 与 speaker' })
  }

  try {
    const { audio, source } = await synthesizeVoicePreview({
      resourceId,
      speaker,
    })
    res.setHeader('Content-Type', 'audio/mpeg')
    res.setHeader('Cache-Control', 'public, max-age=86400')
    if (source) res.setHeader('X-Voice-Preview-Source', source)
    res.send(audio)
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

/** 本地推荐：仅列出 server/stock/videos/ 内全部 mp4，不按氛围筛选或排序 */
app.get('/api/stock-videos', async (_req, res) => {
  try {
    const raw = loadLocalStockManifestForDisplay()
    const items = []
    for (const v of raw) {
      let duration = Number(v.duration)
      if (!Number.isFinite(duration) || duration <= 0) {
        const fp = path.join(videosDir, v.filename)
        if (fs.existsSync(fp)) {
          duration = (await probeVideoDurationSeconds(fp)) ?? 0
        } else {
          duration = 0
        }
      }
      items.push({
        ...enrichStockItem(v),
        duration: Math.round(duration),
        isLocal: true,
        previewUrl: `/api/stock-videos/${v.id}/file`,
        posterUrl: `/api/stock-videos/${v.id}/poster`,
      })
    }
    const sorted = attachStockUsage(items)
    res.json({
      items: sorted,
      count: items.length,
      source: 'local',
    })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

app.post('/api/stock-videos/search', async (req, res) => {
  try {
    const { quote, mood, page, excludeKeys } = req.body ?? {}
    const result = await searchVideosForQuote({
      quote,
      mood,
      page,
      excludeKeys,
    })
    const items = result.items.map((v) => ({
      key: v.key,
      title: v.title,
      duration: v.duration,
      durationSec: v.duration,
      previewUrl: `/api/stock-videos/remote/preview?key=${encodeURIComponent(v.key)}`,
      posterUrl: v.thumbnailUrl || null,
      thumbnailUrl: v.thumbnailUrl || null,
      source: v.source,
    }))
    res.json({
      items,
      page: result.page,
      query: result.query,
      hasMore: result.hasMore,
      pointsCost: 0,
    })
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

app.get('/api/stock-videos/remote/preview', async (req, res) => {
  const key = String(req.query.key || '')
  const url = getRemotePreviewUrl(key)
  if (!url) {
    return res.status(404).json({ error: '预览已过期，请重新搜索' })
  }
  try {
    await proxyRemoteVideoToResponse(req, res, url)
  } catch (e) {
    if (!res.headersSent) res.status(502).json({ error: e.message })
  }
})

app.post('/api/stock-videos/import', async (req, res) => {
  try {
    const { item } = req.body ?? {}
    if (!item?.key && !item?.pexelsId && !item?.pixabayId) {
      return res.status(400).json({ error: '缺少视频信息' })
    }
    const { item: local, created } = await importSearchItemToLibraryAsync(item)
    res.json({
      id: local.id,
      created,
      previewUrl: `/api/stock-videos/${local.id}/file`,
      item: local,
    })
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

app.get('/api/stock-videos/:id/poster', async (req, res) => {
  const item = getLocalItemById(req.params.id)
  if (!item?.filename) {
    return res.status(404).json({ error: '本地视频不存在' })
  }
  const videoPath = path.join(videosDir, item.filename)
  if (!fs.existsSync(videoPath)) {
    return res.status(404).json({ error: '视频文件不存在' })
  }
  try {
    await ensureStockPoster(videoPath, item.id)
    const poster = posterFilePath(item.id)
    res.setHeader('Cache-Control', 'public, max-age=86400')
    res.type('image/jpeg')
    res.sendFile(poster)
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

app.get('/api/stock-videos/:id/file', (req, res) => {
  if (req.params.id === 'remote') return res.status(404).end()
  const item = getLocalItemById(req.params.id)
  if (!item?.filename) {
    return res.status(404).json({ error: '本地视频不存在' })
  }
  const file = path.join(videosDir, item.filename)
  if (!fs.existsSync(file)) {
    return res.status(404).json({ error: '视频文件不存在，请运行 npm run fetch-stock' })
  }
  res.setHeader('Cache-Control', 'public, max-age=3600')
  res.sendFile(file)
})

app.get('/api/quote/categories', (_req, res) => {
  res.json({
    categories: QUOTE_CATEGORIES.map((c) => ({
      id: c.id,
      label: c.label,
      tagline: c.tagline,
    })),
  })
})

app.post('/api/quote/generate', async (req, res) => {
  try {
    const exclude = typeof req.body?.exclude === 'string' ? req.body.exclude : ''
    const clickCount = Math.max(0, parseInt(String(req.body?.clickCount ?? ''), 10) || 0)
    const categoryId =
      typeof req.body?.categoryId === 'string' ? req.body.categoryId.trim() : ''
    const customTopic =
      typeof req.body?.customTopic === 'string' ? req.body.customTopic.trim() : ''
    if (customTopic.length > 100) {
      return res.status(400).json({ error: '主题不超过 100 字' })
    }
    if (customTopic.length > 0 && customTopic.length < 2) {
      return res.status(400).json({ error: '主题至少 2 个字' })
    }
    if (customTopic && categoryId) {
      return res.status(400).json({ error: '请只选择类型或自定义主题其一' })
    }
    const payload = await generateQuoteForApp({
      exclude,
      clickCount,
      categoryId,
      customTopic,
    })
    res.json(publicQuotePayload(payload))
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

app.post('/api/upload', (req, res) => {
  upload.single('video')(req, res, async (err) => {
    if (err) return res.status(400).json({ error: err.message })
    if (!req.file) return res.status(400).json({ error: '未收到文件' })
    try {
      const filePath = path.join(uploadsDir, req.file.filename)
      const durationSec = (await probeVideoDurationSeconds(filePath)) ?? null
      res.json({
        uploadId: req.file.filename,
        originalName: req.file.originalname,
        previewUrl: `/api/uploads/${req.file.filename}`,
        durationSec,
      })
    } catch (e) {
      res.status(500).json({ error: e.message })
    }
  })
})

app.get('/api/uploads/:name', (req, res) => {
  const file = path.join(uploadsDir, path.basename(req.params.name))
  if (!fs.existsSync(file)) return res.status(404).end()
  res.sendFile(file)
})

function resolveClipPaths({ stockVideoIds, uploadIds }) {
  const paths = []
  const stockIds = Array.isArray(stockVideoIds)
    ? stockVideoIds
    : stockVideoIds
      ? [stockVideoIds]
      : []
  const upIds = Array.isArray(uploadIds) ? uploadIds : uploadIds ? [uploadIds] : []

  for (const id of stockIds) {
    const item = getLocalItemById(id)
    if (!item) throw new Error(`未找到推荐视频：${id}`)
    const file = path.join(videosDir, item.filename)
    if (!fs.existsSync(file)) {
      throw new Error('本地视频文件不存在，请检查 server/stock/videos/')
    }
    paths.push(file)
  }
  for (const id of upIds) {
    const file = path.join(uploadsDir, path.basename(id))
    if (!fs.existsSync(file)) throw new Error('上传的视频已失效，请重新上传')
    paths.push(file)
  }
  return paths
}

app.post('/api/video/validate-clips', async (req, res) => {
  try {
    const { stockVideoIds, uploadIds } = req.body ?? {}
    const paths = resolveClipPaths({ stockVideoIds, uploadIds })
    const clips = []
    for (const p of paths) {
      clips.push({
        path: p,
        durationSec: (await probeVideoDurationSeconds(p)) ?? 0,
      })
    }
    res.json(summarizeClipSelection(clips))
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

/** 预估豆包 TTS 积分消耗（不扣费） */
app.post('/api/render/points-estimate', (req, res) => {
  const { quote, quoteId, speaker } = req.body ?? {}
  if (!quote?.trim()) {
    return res.status(400).json({ error: '请先填写口播文案' })
  }
  if (!speaker) {
    return res.status(400).json({ error: '请选择配音音色' })
  }
  const quoteChars = countQuoteChars(quote.trim())
  if (quoteChars > QUOTE_CHAR_MAX) {
    return res.status(400).json({
      error: `口播文案不能超过 ${QUOTE_CHAR_MAX} 字（当前 ${quoteChars} 字）`,
    })
  }
  const billing = estimateDoubaoTtsBilling({
    quote: quote.trim(),
    quoteId: typeof quoteId === 'string' ? quoteId.trim() : '',
    speaker,
  })
  return res.json({
    ...billing,
    formula: '字数×0.003，向上取整至 1 位小数',
  })
})

/** 本机 FFmpeg.wasm：仅生成配音与字幕素材，视频合成在浏览器完成 */
app.post('/api/render/prepare', async (req, res) => {
  const {
    quote,
    quoteId,
    resourceId,
    speaker,
    mood,
    bgmId,
    stockVideoIds,
    uploadIds,
    subtitleStyle,
  } = req.body ?? {}

  if (!quote?.trim()) {
    return res.status(400).json({ error: '请先填写或生成语录文案' })
  }
  if (!speaker || !resourceId) {
    return res.status(400).json({ error: '请选择配音音色' })
  }

  const quoteChars = countQuoteChars(quote.trim())
  if (quoteChars > QUOTE_CHAR_MAX) {
    return res.status(400).json({
      error: `口播文案不能超过 ${QUOTE_CHAR_MAX} 字（当前 ${quoteChars} 字）`,
    })
  }

  try {
    const billing = estimateDoubaoTtsBilling({
      quote: quote.trim(),
      quoteId: typeof quoteId === 'string' ? quoteId.trim() : '',
      speaker,
    })

    if (billing.requiresDoubao && billing.pointsCost > 0) {
      const authorization = pickAuthHeader(req)
      if (!authorization) {
        return res.status(401).json({
          error: '自定义或修改口播需登录后扣除豆包配音积分',
          ...billing,
        })
      }
      const consumed = await consumeHubPoints(authorization, billing.pointsCost)
      if (!consumed.ok) {
        const msg =
          consumed.data?.error ||
          (consumed.status === 409 ? '积分不足' : '积分扣减失败')
        return res.status(consumed.status === 409 ? 409 : 502).json({
          error: msg,
          balance: consumed.data?.balance,
          required: billing.pointsCost,
          ...billing,
        })
      }
      billing.balanceAfter = consumed.data?.balance
      billing.deducted = consumed.data?.deducted
    }

    let videoPaths = []
    if (stockVideoIds?.length || uploadIds?.length) {
      videoPaths = resolveClipPaths({
        stockVideoIds: stockVideoIds ?? [],
        uploadIds: uploadIds ?? [],
      })
    }

    const payload = await prepareClientRender({
      quote: quote.trim(),
      quoteId: typeof quoteId === 'string' ? quoteId.trim() : '',
      resourceId,
      speaker,
      mood: mood || 'neutral',
      bgmId: bgmId || 'none',
      subtitleStyle,
    })
    payload.billing = billing
    if (videoPaths.length) {
      const clips = await probeClipDurationsFromPaths(videoPaths)
      payload.clipSources = clips.map((c, i) => ({
        index: i,
        durationSec: c.durationSec,
      }))
    }

    const usage = recordComposeUsage({
      stockVideoIds: stockVideoIds ?? [],
      bgmId: bgmId || 'none',
      speaker,
    })
    if (usage.changed) payload.libraryUsageRecorded = true
    void reportVlogStatsToHub({
      composeCount: usage.composeCount,
      materialUsageCount: usage.materialUsageCount,
    })

    res.json(payload)
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

app.post('/api/render', async (req, res) => {
  const {
    quote,
    quoteId,
    stockVideoIds,
    uploadIds,
    stockVideoId,
    uploadId,
    resourceId,
    speaker,
    mood,
    bgmId,
  } = req.body ?? {}

  if (!quote?.trim()) {
    return res.status(400).json({ error: '请先填写或生成语录文案' })
  }
  if (!speaker || !resourceId) {
    return res.status(400).json({ error: '请选择配音音色' })
  }

  const quoteChars = countQuoteChars(quote.trim())
  if (quoteChars > QUOTE_CHAR_MAX) {
    return res.status(400).json({
      error: `口播文案不能超过 ${QUOTE_CHAR_MAX} 字（当前 ${quoteChars} 字）`,
    })
  }

  let videoPaths
  try {
    videoPaths = resolveClipPaths({
      stockVideoIds: stockVideoIds ?? (stockVideoId ? [stockVideoId] : []),
      uploadIds: uploadIds ?? (uploadId ? [uploadId] : []),
    })
  } catch (e) {
    return res.status(400).json({ error: e.message })
  }

  if (!videoPaths.length) {
    return res.status(400).json({ error: '请至少选择一段视频素材（可多选拼满 30 秒）' })
  }

  try {
    const clips = []
    for (const p of videoPaths) {
      clips.push({
        path: p,
        durationSec: (await probeVideoDurationSeconds(p)) ?? 0,
      })
    }
    const summary = summarizeClipSelection(clips)
    if (!summary.sufficient) {
      return res.status(400).json({ error: summary.message })
    }
  } catch (e) {
    return res.status(400).json({ error: e.message })
  }

  let bgmPath = null
  if (bgmId && bgmId !== 'none') {
    try {
      bgmPath = resolveBgmPath(bgmId).path
    } catch (e) {
      return res.status(400).json({ error: e.message })
    }
  }

  const job = createRenderJob()
  const outputFile = path.join(outputDir, `${job.jobId}.mp4`)

  res.json({ jobId: job.jobId })

  runRenderJob(job.jobId, {
    quote: quote.trim(),
    quoteId: typeof quoteId === 'string' ? quoteId.trim() : '',
    videoPaths,
    resourceId,
    speaker,
    outputFile,
    mood: mood || 'neutral',
    bgmPath,
    bgmId: bgmId && bgmId !== 'none' ? bgmId : null,
  }).catch((e) => {
    console.error('[render]', job.jobId, e)
  })
})

app.get('/api/render/:jobId/status', (req, res) => {
  const job = getRenderJob(req.params.jobId)
  if (!job) return res.status(404).json({ error: '任务不存在或已过期' })
  res.json(renderJobSnapshot(job))
})

function outputMp4Path(jobId) {
  return path.join(outputDir, `${path.basename(jobId)}.mp4`)
}

/** 在线预览（inline，供 video 标签播放） */
app.get('/api/render/:jobId/file', (req, res) => {
  const file = outputMp4Path(req.params.jobId)
  if (!fs.existsSync(file)) return res.status(404).json({ error: '成片不存在或已过期' })
  res.setHeader('Content-Type', 'video/mp4')
  res.setHeader('Content-Disposition', 'inline')
  res.sendFile(file)
})

/** 下载到本地（attachment） */
app.get('/api/render/:jobId/download', (req, res) => {
  const file = outputMp4Path(req.params.jobId)
  if (!fs.existsSync(file)) return res.status(404).json({ error: '成片不存在或已过期' })
  const name = `视频vlog-${Date.now()}.mp4`
  res.download(file, name)
})

/** 最近生成的成片列表（方便找回） */
app.get('/api/outputs', (_req, res) => {
  let names = []
  try {
    names = fs.readdirSync(outputDir).filter((f) => f.endsWith('.mp4'))
  } catch {
    names = []
  }
  const items = names
    .map((filename) => {
      const file = path.join(outputDir, filename)
      const stat = fs.statSync(file)
      const jobId = filename.replace(/\.mp4$/i, '')
      return {
        jobId,
        filename,
        size: stat.size,
        createdAt: stat.mtime.toISOString(),
        previewUrl: `/api/render/${jobId}/file`,
        downloadUrl: `/api/render/${jobId}/download`,
      }
    })
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, 24)
  res.json({ items, outputDir })
})

async function start() {
  if (isProd) {
    const dist = path.join(root, 'dist')
    const indexHtml = path.join(dist, 'index.html')
    if (!fs.existsSync(indexHtml)) {
      console.warn('[warn] 未找到 dist/index.html，请先执行 npm run build')
    }
    app.use(
      express.static(dist, {
        setHeaders(res, filePath) {
          if (filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache')
          } else if (filePath.includes(`${path.sep}subtitle-previews${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=86400')
            res.setHeader('Content-Type', 'image/svg+xml')
          }
        },
      }),
    )
    app.get(/^(?!\/api).*/, (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache')
      res.sendFile(indexHtml)
    })
  } else {
    const { createServer } = await import('vite')
    const vite = await createServer({
      root,
      configFile: path.join(root, 'vite.config.js'),
      server: { middlewareMode: true },
      appType: 'spa',
    })
    app.use(vite.middlewares)
  }

  const gateway = express()
  if (PUBLIC_PATH) gateway.use(PUBLIC_PATH, app)
  else gateway.use(app)

  gateway.listen(PORT, () => {
    const base = PUBLIC_PATH ? `http://localhost:${PORT}${PUBLIC_PATH}` : `http://localhost:${PORT}`
    console.log(`视频vlog小助手 → ${base}`)
    if (!isProd) {
      console.log('开发模式：前后端同一端口，请用上方地址打开页面')
    } else if (PUBLIC_PATH) {
      console.log(`生产子路径 PUBLIC_PATH=${PUBLIC_PATH}（公网 https://aiganhuole.com${PUBLIC_PATH}）`)
    }
  })
}

start().catch((e) => {
  console.error(e)
  process.exit(1)
})
