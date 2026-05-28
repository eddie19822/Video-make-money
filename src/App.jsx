import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, mediaUrl, getBackendConnectionHint } from './api.js'
import { useAuth } from './auth/AuthContext.jsx'
import { composeVideoOnDevice } from './clientRender/composeOnDevice.js'
import {
  readLocalVideoFiles,
  fileToUint8Array,
  revokeLocalClipPreview,
} from './clientRender/localClips.js'
import {
  buildClipMetaFromSelection,
  enrichClipMetaWithProbedDurations,
  summarizeClipMeta,
} from './clipMeta.js'
import { getOrFetchClipBytes } from './clientRender/clipBytesCache.js'
import { BGM_GENERATE_POINTS_COST } from '../shared/bgmGenerateBilling.mjs'
import { getQuoteCategory } from '../shared/quoteCategories.mjs'
import {
  MANUAL_QUOTE_SUBTITLE_STYLE,
  normalizeSubtitleStyleId,
} from '../shared/subtitleStyles.mjs'
import { SubtitleLayoutToggle } from './components/SubtitleLayoutToggle.jsx'
import { DouyinSupportBanner } from './components/DouyinSupportBanner.jsx'
import {
  appendSearchedForQuote,
  loadSearchedForQuote,
  quoteCacheKey,
} from './searchedStockCache.js'
import {
  appendGeneratedBgmForQuote,
  createGeneratedBgmBlobUrl,
  findGeneratedBgmByKey,
} from './generatedBgmCache.js'
import {
  syncGeneratedBgmFromServer,
  prefetchAllGeneratedBgmFromServer,
  ensureGeneratedBgmMp3Cached,
} from './generatedBgmSync.js'
import {
  fetchAndTrimGeneratedBgmPreviewUrl,
  fetchGeneratedBgmRawBytes,
  uint8ArrayToBase64,
} from './clientRender/trimGeneratedBgm.js'
import { AuthModal } from './components/AuthModal.jsx'
import { BgmGenerateConfirmModal } from './components/BgmGenerateConfirmModal.jsx'
import { QuoteCategoryPickerModal } from './components/QuoteCategoryPickerModal.jsx'
import { UserAuthBar } from './components/UserAuthBar.jsx'
import { FeedbackButton } from './components/FeedbackButton.jsx'
import { SeoLandingSection } from './components/SeoLandingSection.jsx'
import { SITE_DISPLAY_NAME } from './seo/siteSeo.js'
import { SectionCard } from './components/SectionCard.jsx'
import { SelectionSummaryFloat } from './components/SelectionSummaryFloat.jsx'
import { VideoThumbPreview } from './components/VideoThumbPreview.jsx'
import { VideoFullscreenModal } from './components/VideoFullscreenModal.jsx'
import {
  buildMergedVoices,
  partitionVoices,
  findVoice,
  getVoiceDisplayName,
  DEFAULT_SPEAKER_ID,
} from './voiceCatalog.js'
import { resolveVideoBlob, saveVideoToDevice } from './saveVideoToDevice.js'
import { useToast } from './toast/ToastContext.jsx'

export const SITE_NAME = SITE_DISPLAY_NAME
export const SITE_TAGLINE = SITE_DISPLAY_NAME
export const SITE_BRAND = '一键制作竖屏短视频 Vlog'

/** 暂时隐藏顶部「问题反馈」入口 */
const SHOW_FEEDBACK_ENTRY = false

const FLOW_STEPS = ['文案', '画面', '配音', '配乐']

const TARGET_SEC = 30
/** 配乐默认展示数量（含「无配乐」） */
const BGM_DEFAULT_VISIBLE_COUNT = 4
const QUOTE_CHAR_MIN_DEFAULT = 75
const QUOTE_CHAR_MAX_DEFAULT = 100

function countQuoteChars(text) {
  return String(text || '').replace(/\s/g, '').length
}

/** 用户输入上限：按不计空白的汉字数截断 */
function limitQuoteInput(text, maxChars) {
  let count = 0
  let out = ''
  for (const ch of String(text || '')) {
    if (!/\s/.test(ch)) {
      if (count >= maxChars) break
      count += 1
    }
    out += ch
  }
  return out
}

function formatPoints(n) {
  if (n == null || Number.isNaN(n)) return '0'
  const v = Number(n)
  return Number.isInteger(v) ? String(v) : v.toFixed(1)
}

/** 用户可见配乐名：去掉后台情绪/氛围类标签文案 */
function displayBgmTitle(title) {
  if (!title) return ''
  return String(title)
    .replace(/^AI 纯音乐 · (伤感|治愈|希望|情感)氛围$/, 'AI 纯音乐')
    .replace(/^AI 纯音乐 · .+氛围$/, 'AI 纯音乐')
    .replace(/^(伤感|治愈|希望|情感|浪漫|氛围|电影感) · /, '')
}

/** 快速切换试听时 play() 常被 pause() 打断，不应弹错 */
function isBenignPlayError(err) {
  if (!err) return false
  if (err.name === 'AbortError') return true
  const msg = String(err.message || '')
  return /interrupted by a call to pause/i.test(msg)
}

async function playAudioSafely(audio) {
  try {
    await audio.play()
    return true
  } catch (err) {
    if (isBenignPlayError(err)) return false
    throw err
  }
}

function detachAudioElement(audio) {
  if (!audio) return
  audio.onended = null
  audio.onerror = null
  try {
    audio.pause()
  } catch {
    /* ignore */
  }
  try {
    audio.removeAttribute('src')
    audio.load()
  } catch {
    /* ignore */
  }
}

const DRAFT_QUOTE_STORAGE_KEY = 'feel_quote_vlog_draft_quote'
const DRAFT_MOOD_STORAGE_KEY = 'feel_quote_vlog_draft_mood'
const DRAFT_SUBTITLE_STYLE_KEY = 'feel_quote_vlog_draft_subtitle_style'

function loadDraftQuote() {
  try {
    return sessionStorage.getItem(DRAFT_QUOTE_STORAGE_KEY) || ''
  } catch {
    return ''
  }
}

function loadDraftMood() {
  try {
    return sessionStorage.getItem(DRAFT_MOOD_STORAGE_KEY) || 'neutral'
  } catch {
    return 'neutral'
  }
}

function loadDraftSubtitleStyle() {
  try {
    const raw = sessionStorage.getItem(DRAFT_SUBTITLE_STYLE_KEY)
    if (raw) return normalizeSubtitleStyleId(raw)
  } catch {
    /* ignore */
  }
  return MANUAL_QUOTE_SUBTITLE_STYLE
}

export default function App() {
  const { isLoggedIn, authReady, points, openLogin, refreshMe } = useAuth()
  const [health, setHealth] = useState(null)
  const [backendOk, setBackendOk] = useState(null)
  const [quote, setQuote] = useState(loadDraftQuote)
  const [quoteId, setQuoteId] = useState(null)
  const [mood, setMood] = useState(loadDraftMood)
  const [quoteLoading, setQuoteLoading] = useState(false)
  const [billingEstimate, setBillingEstimate] = useState(null)
  const [quoteCategoryPickerOpen, setQuoteCategoryPickerOpen] = useState(false)
  const [quoteCategoryId, setQuoteCategoryId] = useState(null)
  const [quoteTopicLabel, setQuoteTopicLabel] = useState(null)
  const [subtitleStyleId, setSubtitleStyleId] = useState(loadDraftSubtitleStyle)

  const [stockVideos, setStockVideos] = useState([])
  /** 在线搜索素材（仅存用户浏览器） */
  const [searchedVideos, setSearchedVideos] = useState([])
  const [searchLoading, setSearchLoading] = useState(false)
  const [searchTip, setSearchTip] = useState('')
  /** @type {{ type: 'stock' | 'local' | 'searched', id: string }[]} */
  const [selectedClips, setSelectedClips] = useState([])
  const [localClips, setLocalClips] = useState([])
  const [uploading, setUploading] = useState(false)
  const [clipSummary, setClipSummary] = useState(null)

  const [voiceData, setVoiceData] = useState(null)
  const [resourceId, setResourceId] = useState('seed-tts-2.0')
  const [speaker, setSpeaker] = useState('')

  const [rendering, setRendering] = useState(false)
  const [renderProgress, setRenderProgress] = useState(null)
  const [result, setResult] = useState(null)
  const [renderCompleteNoticeOpen, setRenderCompleteNoticeOpen] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const { showToast } = useToast()
  const [previewingSpeaker, setPreviewingSpeaker] = useState(null)
  const [bgmTracks, setBgmTracks] = useState([])
  /** Mureka AI 生成配乐（仅存用户浏览器） */
  const [generatedBgm, setGeneratedBgm] = useState([])
  const [bgmGenerateLoading, setBgmGenerateLoading] = useState(false)
  const [bgmGenerateConfirmOpen, setBgmGenerateConfirmOpen] = useState(false)
  const [bgmGenerateTip, setBgmGenerateTip] = useState('')
  const [bgmId, setBgmId] = useState('')
  const [showMoreBgm, setShowMoreBgm] = useState(false)
  const [previewingBgmId, setPreviewingBgmId] = useState(null)
  const lastBgmQuoteCacheKeyRef = useRef('')
  const pendingBgmWatchKeyRef = useRef(null)
  const bgmPollToastShownRef = useRef(false)
  /** @type {[{ src: string, posterSrc?: string | null, label?: string } | null]} */
  const [fullscreenClip, setFullscreenClip] = useState(null)
  const [showMoreVoices, setShowMoreVoices] = useState(false)
  const [showMoreClips, setShowMoreClips] = useState(false)
  const [clipGridCols, setClipGridCols] = useState(4)
  const clipGridRef = useRef(null)
  const resultRef = useRef(null)
  const moreVoicesRef = useRef(null)
  const searchPageRef = useRef(0)
  const searchStreakRef = useRef(0)
  const lastQuoteCacheKeyRef = useRef('')
  const initialQuoteLoadedRef = useRef(false)
  const initialQuoteGenRef = useRef(0)
  const quoteRef = useRef(quote)
  quoteRef.current = quote
  /** 各文案类型下用户点击「AI 写文案」次数（首屏自动加载不计） */
  const quoteClickByCategoryRef = useRef({})
  const quoteGenerateGenRef = useRef(0)
  const previewAudioRef = useRef(null)
  const previewBlobUrlRef = useRef(null)
  const bgmAudioRef = useRef(null)
  const bgmPreviewBlobUrlRef = useRef(null)
  const voicePreviewGenRef = useRef(0)
  const bgmPreviewGenRef = useRef(0)
  const localFileInputRef = useRef(null)
  const [resultPlaybackUrl, setResultPlaybackUrl] = useState(null)

  const refreshBackend = useCallback(async () => {
    try {
      const data = await api('/api/health')
      setHealth(data)
      setBackendOk(true)
      return true
    } catch {
      setHealth({ ok: false })
      setBackendOk(false)
      return false
    }
  }, [])

  useEffect(() => {
    api('/api/analytics/page-view', { method: 'POST' }).catch(() => {})
    refreshBackend()
    api('/api/stock-videos')
      .then((d) => setStockVideos(d.items || []))
      .catch(() => {})
    api('/api/voices')
      .then((d) => {
        setVoiceData(d)
        const merged = buildMergedVoices(d)
        const pick =
          findVoice(merged, DEFAULT_SPEAKER_ID) ||
          merged[0]
        if (pick) {
          setSpeaker(pick.speaker)
          setResourceId(pick.resourceId)
        }
      })
      .catch(() => {})
    api('/api/bgm')
      .then((d) => setBgmTracks(d.tracks || []))
      .catch(() => {})
  }, [refreshBackend])

  const localClipsRef = useRef(localClips)
  localClipsRef.current = localClips
  useEffect(
    () => () => {
      localClipsRef.current.forEach(revokeLocalClipPreview)
    },
    [],
  )

  const selectBgm = useCallback((id) => {
    setBgmId(id)
  }, [])

  const syncGeneratedBgmCache = useCallback(
    async (quoteText) => {
      const items = await syncGeneratedBgmFromServer(quoteText, { isLoggedIn })
      setGeneratedBgm(items)
      return items
    },
    [isLoggedIn],
  )

  useEffect(() => {
    try {
      const trimmed = quote.trim()
      if (trimmed) {
        sessionStorage.setItem(DRAFT_QUOTE_STORAGE_KEY, trimmed)
        sessionStorage.setItem(DRAFT_MOOD_STORAGE_KEY, mood || 'neutral')
      } else {
        sessionStorage.removeItem(DRAFT_QUOTE_STORAGE_KEY)
      }
    } catch {
      /* ignore */
    }
  }, [quote, mood])

  useEffect(() => {
    try {
      sessionStorage.setItem(DRAFT_SUBTITLE_STYLE_KEY, subtitleStyleId)
    } catch {
      /* ignore */
    }
  }, [subtitleStyleId])

  const loggedInBgmPrefetchRef = useRef(false)
  useEffect(() => {
    if (!authReady || !isLoggedIn) {
      loggedInBgmPrefetchRef.current = false
      return undefined
    }
    if (loggedInBgmPrefetchRef.current) return undefined
    loggedInBgmPrefetchRef.current = true
    void prefetchAllGeneratedBgmFromServer().then(() => {
      const key = quote.trim()
      if (!key) return
      void syncGeneratedBgmCache(key)
    })
  }, [authReady, isLoggedIn, syncGeneratedBgmCache, quote])

  const bgmGenerateEnabled =
    health?.bgmGenerate ?? health?.bgmSearch
  const bgmGeneratePointsCost =
    health?.bgmGeneratePointsCost ?? health?.bgmSearchPointsCost ?? BGM_GENERATE_POINTS_COST
  useEffect(() => {
    if (!authReady) return
    const key = quote.trim()
    if (!key) {
      setGeneratedBgm([])
      lastBgmQuoteCacheKeyRef.current = ''
      setBgmGenerateTip('')
      return
    }
    setBgmGenerateTip('')
    void syncGeneratedBgmCache(key).then((items) => {
      lastBgmQuoteCacheKeyRef.current = key
      return items
    })
  }, [authReady, quote, isLoggedIn, syncGeneratedBgmCache])

  const hasPendingGeneratedBgm = useMemo(
    () => generatedBgm.some((t) => t.status === 'pending'),
    [generatedBgm],
  )

  useEffect(() => {
    if (!isLoggedIn || !quote.trim() || !hasPendingGeneratedBgm) return undefined
    const tick = () => {
      void syncGeneratedBgmCache(quote.trim())
    }
    tick()
    const timer = window.setInterval(tick, 4000)
    return () => window.clearInterval(timer)
  }, [hasPendingGeneratedBgm, isLoggedIn, quote, syncGeneratedBgmCache])

  useEffect(() => {
    const watchKey = pendingBgmWatchKeyRef.current
    if (!watchKey) return
    const item = generatedBgm.find((t) => t.key === watchKey)
    if (!item) return
    if (item.status === 'ready' && item.previewUrl) {
      selectBgm(item.key)
      setShowMoreBgm(true)
      if (!bgmPollToastShownRef.current) {
        bgmPollToastShownRef.current = true
        showToast('AI 配乐已生成，可试听或用于成片')
      }
      pendingBgmWatchKeyRef.current = null
      setBgmGenerateLoading(false)
      setBgmGenerateConfirmOpen(false)
      setBgmGenerateTip('')
    } else if (item.status === 'failed') {
      pendingBgmWatchKeyRef.current = null
      setBgmGenerateLoading(false)
      showToast(item.error || 'AI 配乐生成失败')
    }
  }, [generatedBgm, selectBgm, showToast])

  const allVoices = useMemo(() => buildMergedVoices(voiceData), [voiceData])

  const { featured: featuredVoices, rest: moreVoices } = useMemo(
    () => partitionVoices(allVoices),
    [allVoices],
  )

  const selectVoice = useCallback((v) => {
    setSpeaker(v.speaker)
    setResourceId(v.resourceId)
  }, [])

  useEffect(() => {
    if (!allVoices.length) return
    if (!allVoices.some((v) => v.speaker === speaker)) {
      const pick = findVoice(allVoices, DEFAULT_SPEAKER_ID) || allVoices[0]
      if (pick) selectVoice(pick)
    } else {
      const current = findVoice(allVoices, speaker)
      if (current && current.resourceId !== resourceId) {
        setResourceId(current.resourceId)
      }
    }
  }, [allVoices, speaker, resourceId, selectVoice])

  useEffect(() => {
    if (moreVoices.some((v) => v.speaker === speaker)) {
      setShowMoreVoices(true)
    }
  }, [speaker, moreVoices])

  useEffect(() => {
    if (showMoreVoices && moreVoicesRef.current) {
      moreVoicesRef.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    }
  }, [showMoreVoices])

  const renderVoiceChip = (v, { showUseCount = false } = {}) => (
    <div
      key={v.speaker}
      className={`voice-chip ${speaker === v.speaker ? 'active' : ''}`}
    >
      <button type="button" className="chip-label" onClick={() => selectVoice(v)}>
        <span className="chip-label-text">{getVoiceDisplayName(v)}</span>
        {showUseCount ? (
          <span className="library-use-count">{v.useCount ?? 0} 次</span>
        ) : null}
      </button>
      <button
        type="button"
        className={`chip-play ${previewingSpeaker === v.speaker ? 'playing' : ''}`}
        title="试听"
        disabled={!health?.voicePreview}
        onClick={(e) => previewVoice(v, e)}
      >
        {previewingSpeaker === v.speaker ? '■' : '▶'}
      </button>
    </div>
  )

  const clipMetaArgs = useMemo(
    () => ({
      selectedClips,
      localClips,
      searchedVideos,
      stockVideos,
      mediaUrl,
    }),
    [selectedClips, localClips, searchedVideos, stockVideos],
  )

  const refreshClipSummary = useCallback(() => {
    if (!selectedClips.length) {
      setClipSummary(null)
      return
    }
    setClipSummary(summarizeClipMeta(buildClipMetaFromSelection(clipMetaArgs)))
  }, [selectedClips.length, clipMetaArgs])

  const removeClipFromSelection = useCallback((type, id) => {
    setSelectedClips((prev) => prev.filter((c) => !(c.type === type && c.id === id)))
  }, [])

  const toggleClipSelection = useCallback((type, id) => {
    setSelectedClips((prev) => {
      const i = prev.findIndex((c) => c.type === type && c.id === id)
      if (i >= 0) return prev.filter((_, j) => j !== i)
      return [...prev, { type, id }]
    })
  }, [])

  const removeLocalClip = useCallback((id) => {
    setLocalClips((prev) => {
      const clip = prev.find((c) => c.id === id)
      revokeLocalClipPreview(clip)
      return prev.filter((c) => c.id !== id)
    })
    setSelectedClips((prev) => prev.filter((c) => !(c.type === 'local' && c.id === id)))
  }, [])

  useEffect(() => {
    refreshClipSummary()
  }, [refreshClipSummary])

  const loadStockVideos = useCallback(async () => {
    const d = await api('/api/stock-videos')
    setStockVideos(d.items || [])
    return d
  }, [])

  const refreshLibraryCatalog = useCallback(async () => {
    await Promise.all([
      loadStockVideos(),
      api('/api/bgm')
        .then((d) => setBgmTracks(d.tracks || []))
        .catch(() => {}),
      api('/api/voices')
        .then(setVoiceData)
        .catch(() => {}),
    ])
  }, [loadStockVideos])

  /** 成片后刷新库内 useCount（统计已在 /api/render/prepare 服务端写入） */
  const refreshLibraryUsage = useCallback(async () => {
    try {
      await refreshLibraryCatalog()
    } catch {
      /* 刷新失败不影响成片 */
    }
  }, [refreshLibraryCatalog])

  const generateQuote = async ({ categoryId = '', customTopic = '' } = {}) => {
    showToast('')
    const gen = ++quoteGenerateGenRef.current
    setQuoteLoading(true)
    const trackKey = customTopic ? '__custom_topic__' : categoryId
    const prev = quoteClickByCategoryRef.current[trackKey] ?? 0
    const clickCount = prev + 1
    quoteClickByCategoryRef.current[trackKey] = clickCount
    try {
      const data = await api('/api/quote/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          exclude: quote,
          clickCount,
          categoryId: customTopic ? '' : categoryId,
          ...(customTopic ? { customTopic } : {}),
        }),
      })
      if (gen !== quoteGenerateGenRef.current) return
      applyQuoteFromServer(data)
    } catch (e) {
      if (gen === quoteGenerateGenRef.current) showToast(e.message)
    } finally {
      if (gen === quoteGenerateGenRef.current) setQuoteLoading(false)
    }
    void loadStockVideos().catch(() => {})
  }

  const openQuoteCategoryPicker = () => {
    if (quoteLoading) return
    setQuoteCategoryPickerOpen(true)
  }

  const onQuoteCategorySelected = (categoryId) => {
    setQuoteCategoryPickerOpen(false)
    void generateQuote({ categoryId })
  }

  const onQuoteCustomTopic = (topic) => {
    setQuoteCategoryPickerOpen(false)
    void generateQuote({ customTopic: topic })
  }

  const onUploadFiles = useCallback(async (fileList) => {
    const files = [...(fileList || [])].filter(Boolean)
    if (!files.length) return
    showToast('')
    setUploading(true)
    try {
      const added = await readLocalVideoFiles(files)
      setLocalClips((prev) => [...prev, ...added])
      setSelectedClips((prev) => [
        ...prev,
        ...added.map((c) => ({ type: 'local', id: c.id })),
      ])
    } catch (e) {
      showToast(e.message)
    } finally {
      setUploading(false)
    }
  }, [])

  const syncSearchedCache = useCallback(async (quoteText) => {
    const items = await loadSearchedForQuote(quoteText)
    setSearchedVideos(items)
    return items
  }, [])

  useEffect(() => {
    const key = quoteCacheKey(quote)
    if (!key) {
      setSearchedVideos([])
      searchPageRef.current = 0
      searchStreakRef.current = 0
      lastQuoteCacheKeyRef.current = ''
      setSearchTip('')
      return
    }
    if (key === lastQuoteCacheKeyRef.current) return
    const prevKey = lastQuoteCacheKeyRef.current
    lastQuoteCacheKeyRef.current = key
    if (prevKey && prevKey !== key) {
      searchPageRef.current = 0
      searchStreakRef.current = 0
      setSearchTip('')
      setSelectedClips((prev) => prev.filter((c) => c.type !== 'searched'))
    }
    void syncSearchedCache(key)
  }, [quote, syncSearchedCache])

  useEffect(() => {
    const trimmed = quote.trim()
    if (!trimmed || !speaker) {
      setBillingEstimate(null)
      return undefined
    }
    const timer = window.setTimeout(() => {
      api('/api/render/points-estimate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quote: trimmed,
          ...(quoteId ? { quoteId } : {}),
          speaker,
        }),
      })
        .then(setBillingEstimate)
        .catch(() => setBillingEstimate(null))
    }, 220)
    return () => window.clearTimeout(timer)
  }, [quote, quoteId, speaker])

  const fetchMoreVideos = async () => {
    if (!quote.trim()) {
      showToast('请先写好口播文案')
      return
    }
    if (!health?.stockSearch) {
      showToast('素材搜索未开启')
      return
    }
    showToast('')
    setSearchLoading(true)
    searchPageRef.current += 1
    try {
      const excludeKeys = searchedVideos.map((v) => v.key)
      const data = await api('/api/stock-videos/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quote: quote.trim(),
          mood,
          page: searchPageRef.current,
          excludeKeys,
        }),
      })
      const batch = data.items || []
      if (!batch.length) {
        showToast('暂无更多素材，可改文案再试')
        return
      }
      const merged = await appendSearchedForQuote(quote.trim(), batch)
      setSearchedVideos(merged)
      searchStreakRef.current += 1
      if (searchStreakRef.current >= 3) {
        const tip = '已连续搜索 3 次：若素材不太贴切，可改口播文案后重新搜索'
        setSearchTip(tip)
        showToast(tip)
      }
    } catch (e) {
      showToast(e.message)
      searchPageRef.current = Math.max(0, searchPageRef.current - 1)
    } finally {
      setSearchLoading(false)
    }
  }

  const clipSelectionIndex = useCallback(
    (type, id) => selectedClips.findIndex((c) => c.type === type && c.id === id),
    [selectedClips],
  )

  const renderVideoThumb = ({
    clipKey,
    clipType,
    clipId,
    previewSrc,
    posterSrc,
    durationSec,
    tag = '',
    isSearched = false,
    showUseCount = false,
    useCount = 0,
    onActivate,
    onRemove,
  }) => {
    const order = clipSelectionIndex(clipType, clipId)
    const selected = order >= 0
    return (
      <div
        key={clipKey}
        className={`video-thumb ${selected ? 'selected' : ''} ${isSearched ? 'searched' : ''} ${
          onRemove ? 'video-thumb--user' : ''
        }`}
        onClick={onActivate}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === 'Enter' && onActivate()}
      >
        <VideoThumbPreview
          key={`${clipKey}-${previewSrc || 'empty'}`}
          src={previewSrc}
          posterSrc={posterSrc}
          variant={clipType === 'local' ? 'local' : 'stream'}
        />
        {previewSrc ? (
          <button
            type="button"
            className="thumb-fullscreen"
            title="全屏预览"
            aria-label="全屏预览"
            onClick={(e) => {
              e.stopPropagation()
              setFullscreenClip({
                src: previewSrc,
                posterSrc: posterSrc || null,
                label: `${tag}${Math.round(durationSec || 0)}s`.trim(),
              })
            }}
          >
            <svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true">
              <path
                fill="currentColor"
                d="M3 9V3h6v2H5v4H3zm12-6h6v6h-2V5h-4V3zM5 15H3v6h6v-2H5v-4zm14 4h-4v2h6v-6h-2v4z"
              />
            </svg>
          </button>
        ) : null}
        {selected ? <span className="order-badge">{order + 1}</span> : null}
        {onRemove ? (
          <button
            type="button"
            className="thumb-remove"
            title="移除"
            aria-label="删除视频"
            onClick={(e) => {
              e.stopPropagation()
              onRemove()
            }}
          >
            ×
          </button>
        ) : null}
        <span className="thumb-duration">
          {tag}
          {Math.round(durationSec || 0)}s
          {showUseCount ? <span className="library-use-count">{useCount} 次</span> : null}
        </span>
      </div>
    )
  }

  const onLocalDrop = (e) => {
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.classList.remove('dragover')
    onUploadFiles(e.dataTransfer.files)
  }

  const stopPreview = useCallback(() => {
    voicePreviewGenRef.current += 1
    detachAudioElement(previewAudioRef.current)
    previewAudioRef.current = null
    if (previewBlobUrlRef.current) {
      URL.revokeObjectURL(previewBlobUrlRef.current)
      previewBlobUrlRef.current = null
    }
    setPreviewingSpeaker(null)
  }, [])

  const previewVoice = async (v, e) => {
    e.stopPropagation()
    if (previewingSpeaker === v.speaker) {
      stopPreview()
      return
    }
    stopPreview()
    stopBgmPreview()
    const gen = ++voicePreviewGenRef.current
    setPreviewingSpeaker(v.speaker)
    showToast('')
    try {
      const res = await fetch(mediaUrl('/api/voices/preview'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resourceId: v.resourceId, speaker: v.speaker }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error(data.error || '试听失败')
      }
      if (gen !== voicePreviewGenRef.current) return
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      previewBlobUrlRef.current = url
      const audio = new Audio(url)
      previewAudioRef.current = audio
      audio.onended = () => {
        if (gen === voicePreviewGenRef.current) stopPreview()
      }
      audio.onerror = () => {
        if (gen === voicePreviewGenRef.current) stopPreview()
      }
      if (gen !== voicePreviewGenRef.current) return
      const played = await playAudioSafely(audio)
      if (!played && gen === voicePreviewGenRef.current) stopPreview()
    } catch (err) {
      if (gen !== voicePreviewGenRef.current || isBenignPlayError(err)) return
      stopPreview()
      showToast(err.message)
    }
  }

  useEffect(() => () => stopPreview(), [stopPreview])

  const stopBgmPreview = useCallback(() => {
    bgmPreviewGenRef.current += 1
    detachAudioElement(bgmAudioRef.current)
    bgmAudioRef.current = null
    if (bgmPreviewBlobUrlRef.current) {
      URL.revokeObjectURL(bgmPreviewBlobUrlRef.current)
      bgmPreviewBlobUrlRef.current = null
    }
    setPreviewingBgmId(null)
  }, [])

  const previewBgm = async (track, e) => {
    e?.stopPropagation()
    const trackKey = track.id || track.key
    if (previewingBgmId === trackKey) {
      stopBgmPreview()
      return
    }
    stopPreview()
    stopBgmPreview()
    const gen = ++bgmPreviewGenRef.current
    try {
      if (gen !== bgmPreviewGenRef.current) return
      let previewSrc = null
      if (track.status === 'pending') {
        showToast('配乐生成中，请稍后再试听')
        return
      }
      if (track.status === 'failed') {
        showToast(track.error || '配乐生成失败')
        return
      }
      if (trackKey?.startsWith('mk:') || trackKey?.startsWith('job:')) {
        const cached =
          track.mp3Base64 != null
            ? track
            : await findGeneratedBgmByKey(trackKey, quote.trim())
        if (cached?.mp3Base64) {
          previewSrc = createGeneratedBgmBlobUrl(cached)
        } else if (cached?.previewUrl || track.previewUrl) {
          const raw = await fetchGeneratedBgmRawBytes(cached?.previewUrl || track.previewUrl)
          if (gen !== bgmPreviewGenRef.current) return
          previewSrc = URL.createObjectURL(new Blob([raw], { type: 'audio/mpeg' }))
        }
        if (!previewSrc) {
          showToast('配乐不可用，请重新生成或登录后再试')
          return
        }
        if (bgmPreviewBlobUrlRef.current) {
          URL.revokeObjectURL(bgmPreviewBlobUrlRef.current)
        }
        bgmPreviewBlobUrlRef.current = previewSrc
      } else {
        const previewPath =
          track.previewUrl ||
          (trackKey ? `/api/bgm/${trackKey}/file` : '')
        previewSrc = mediaUrl(previewPath)
      }
      const audio = new Audio(previewSrc)
      bgmAudioRef.current = audio
      setPreviewingBgmId(trackKey)
      audio.onended = () => {
        if (gen === bgmPreviewGenRef.current) stopBgmPreview()
      }
      audio.onerror = () => {
        if (gen !== bgmPreviewGenRef.current) return
        stopBgmPreview()
        showToast('配乐试听失败，请重新生成后再试')
      }
      if (gen !== bgmPreviewGenRef.current) return
      const played = await playAudioSafely(audio)
      if (!played && gen === bgmPreviewGenRef.current) stopBgmPreview()
    } catch (err) {
      if (gen !== bgmPreviewGenRef.current || isBenignPlayError(err)) return
      stopBgmPreview()
      showToast(err.message || '配乐试听失败')
    }
  }

  useEffect(() => () => stopBgmPreview(), [stopBgmPreview])

  /** 本机成片用 Blob 生成播放地址；避免 StrictMode/重挂载后旧 blob: URL 失效导致「视频没了」 */
  useEffect(() => {
    if (!result?.videoBlob) {
      setResultPlaybackUrl(result?.previewUrl ? mediaUrl(result.previewUrl) : null)
      return undefined
    }
    const url = URL.createObjectURL(result.videoBlob)
    setResultPlaybackUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [result?.videoBlob, result?.previewUrl])

  const getSelectedClipMeta = useCallback(
    () => buildClipMetaFromSelection(clipMetaArgs),
    [clipMetaArgs],
  )

  const renderVideo = async () => {
    showToast('')
    setResult(null)
    if (!quote.trim()) {
      showToast('请先填写口播文案')
      return
    }
    if (!selectedClips.length) {
      showToast('请至少选一段视频')
      return
    }
    if (!speaker) {
      showToast('请选择配音')
      return
    }

    const cost = billingEstimate?.pointsCost ?? 0
    const needsDoubao = billingEstimate?.requiresDoubao && cost > 0
    if (needsDoubao) {
      if (!isLoggedIn) {
        showToast('自定义或修改口播需登录；将按字数扣除豆包配音积分')
        openLogin()
        return
      }
      if (points != null && points + 1e-9 < cost) {
        showToast(
          `积分不足：本次约需 ${formatPoints(cost)} 分，当前 ${formatPoints(points)} 分`,
        )
        return
      }
    }

    if (bgmId && bgmId !== 'none') {
      const genTrack = generatedBgm.find((t) => t.key === bgmId)
      if (genTrack?.status === 'pending') {
        showToast('AI 配乐仍在云端生成中，请稍候')
        return
      }
      if (genTrack?.status === 'failed') {
        showToast(genTrack.error || 'AI 配乐生成失败，请重新选择')
        return
      }
    }

    const body = {
      quote: quote.trim(),
      ...(quoteId ? { quoteId } : {}),
      mood,
      subtitleStyle: subtitleStyleId,
      resourceId,
      speaker,
      bgmId: bgmId || 'none',
      ...(selectedClips.some((c) => c.type === 'stock')
        ? {
            stockVideoIds: selectedClips.filter((c) => c.type === 'stock').map((c) => c.id),
          }
        : {}),
    }

    if (typeof WebAssembly === 'undefined') {
      showToast('请换用手机自带浏览器或 Chrome 再试')
      return
    }

    setRendering(true)
    setRenderCompleteNoticeOpen(false)
    setRenderProgress({ percent: 0, label: '准备中…' })

    try {
      setRenderProgress({ percent: 2, label: '准备素材与配音…' })
      const baseClipMeta = getSelectedClipMeta()

      const [clipMeta, prepare] = await Promise.all([
        enrichClipMetaWithProbedDurations(baseClipMeta, {
          prefetchBytes: true,
          onProgress: (done, total) =>
            setRenderProgress({
              percent: 2 + Math.round((done / Math.max(total, 1)) * 10),
              label: `准备素材 ${done}/${total}…`,
            }),
        }),
        api('/api/render/prepare', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }),
      ])

      if (prepare.billing?.deducted != null) await refreshMe()

      const summary = summarizeClipMeta(clipMeta)
      setClipSummary(summary)
      if (!summary.sufficient) {
        showToast(summary.message || '素材不够 30 秒，请再选几段')
        return
      }

      const clips = clipMeta.map((c) => ({ durationSec: c.durationSec }))
      const clipBytes = clipMeta.map(() => null)
      const clipUrls = clipMeta.map((c) => c.url || '')
      const needsClipLoad = clipMeta.some(
        (c) => (c.file || c.url) && !(c.prefetchedBytes instanceof Uint8Array && c.prefetchedBytes.length),
      )
      if (needsClipLoad) {
        setRenderProgress({ percent: 14, label: '读取视频…' })
      }
      await Promise.all(
        clipMeta.map(async (c, i) => {
          if (c.prefetchedBytes instanceof Uint8Array && c.prefetchedBytes.length) {
            clipBytes[i] = c.prefetchedBytes
            return
          }
          if (c.file) {
            clipBytes[i] = await fileToUint8Array(c.file)
          } else if (c.url) {
            clipBytes[i] = await getOrFetchClipBytes(c)
          }
        }),
      )

      let bgmBytes = null
      if (bgmId?.startsWith('mk:') || bgmId?.startsWith('job:')) {
        const hint = generatedBgm.find((x) => x.key === bgmId)
        bgmBytes = await ensureGeneratedBgmMp3Cached(bgmId, quote.trim(), hint, {
          onStatus: (label) => setRenderProgress({ percent: 6, label: label || '准备 AI 配乐…' }),
        })
        if (!bgmBytes?.length) {
          throw new Error('AI 配乐准备失败，请重新生成后再成片')
        }
      }

      const blob = await composeVideoOnDevice({
        prepare,
        clips,
        clipMeta,
        clipBytes,
        clipUrls,
        bgmBytes,
        bgmWavUrl:
          !bgmBytes && prepare.bgmWavUrl ? mediaUrl(prepare.bgmWavUrl) : null,
        bgmUrl: !bgmBytes && prepare.bgmUrl ? mediaUrl(prepare.bgmUrl) : null,
        onProgress: (percent, label) => setRenderProgress({ percent, label }),
      })

      setResult({
        localRender: true,
        videoBlob: blob,
        durationSec: prepare.targetDurationSec ?? TARGET_SEC,
        clipCount: clipMeta.length,
        subtitleSource: prepare.subtitleSource,
        ttsSource: prepare.ttsSource,
        videoResolution: `${prepare.width}×${prepare.height}`,
      })
      setRenderCompleteNoticeOpen(true)
      await refreshLibraryUsage()
      setRenderProgress(null)
      showToast('视频已合成完成，请向下查看并保存', { long: true })
    } catch (e) {
      showToast(e.message)
      setRenderProgress(null)
    } finally {
      setRendering(false)
    }
  }

  const quoteCharMin = health?.quoteCharRange?.[0] ?? QUOTE_CHAR_MIN_DEFAULT
  const quoteCharMax = health?.quoteCharRange?.[1] ?? QUOTE_CHAR_MAX_DEFAULT
  const charCount = countQuoteChars(quote)
  const quoteAtMax = charCount >= quoteCharMax
  const activeQuoteCategory = quoteCategoryId ? getQuoteCategory(quoteCategoryId) : null
  const quoteTagLabel = quoteTopicLabel || activeQuoteCategory?.label || null

  const applyQuoteFromServer = useCallback(
    (data) => {
      const nextQuote = limitQuoteInput(data.quote, quoteCharMax)
      const nextKey = quoteCacheKey(nextQuote)
      const prevKey = quoteCacheKey(quoteRef.current)
      const quoteUnchanged = Boolean(prevKey && nextKey && prevKey === nextKey)

      setQuote(nextQuote)
      setQuoteId(data.quoteId ?? null)
      setQuoteCategoryId(data.categoryId ? String(data.categoryId) : null)
      setQuoteTopicLabel(
        data.categoryLabel
          ? String(data.categoryLabel)
          : data.customTopic
            ? `主题：${String(data.customTopic).slice(0, 24)}${String(data.customTopic).length > 24 ? '…' : ''}`
            : null,
      )
      setMood(data.mood || 'neutral')

      if (!quoteUnchanged) {
        searchPageRef.current = 0
        searchStreakRef.current = 0
        setBgmGenerateTip('')
        lastQuoteCacheKeyRef.current = ''
        lastBgmQuoteCacheKeyRef.current = ''
        setSelectedClips([])
        setBgmId('')
      } else {
        lastQuoteCacheKeyRef.current = nextKey
      }

      void syncSearchedCache(nextKey)
      void syncGeneratedBgmCache(nextKey)
    },
    [quoteCharMax, syncSearchedCache, syncGeneratedBgmCache],
  )

  const openBgmGenerateConfirm = () => {
    if (!quote.trim()) {
      showToast('请先写好口播文案')
      return
    }
    if (!bgmGenerateEnabled) {
      showToast('AI 配乐生成未开启')
      return
    }
    if (!isLoggedIn) {
      showToast('生成配乐需先登录')
      openLogin()
      return
    }
    if (points != null && points + 1e-9 < bgmGeneratePointsCost) {
      showToast(`积分不足，生成需 ${formatPoints(bgmGeneratePointsCost)} 积分`)
      return
    }
    setBgmGenerateConfirmOpen(true)
  }

  const generateBgm = async () => {
    showToast('')
    setBgmGenerateLoading(true)
    setBgmGenerateTip('已提交，云端生成中…')
    bgmPollToastShownRef.current = false
    try {
      const data = await api('/api/bgm/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quote: quote.trim(),
          mood,
        }),
      })
      const item = data.item || data.items?.[0]
      if (!item?.key) {
        showToast('配乐任务提交失败，请稍后重试')
        return
      }
      pendingBgmWatchKeyRef.current = item.key
      await appendGeneratedBgmForQuote(quote.trim(), item)
      const merged = await syncGeneratedBgmCache(quote.trim())
      setGeneratedBgm(merged)
      setShowMoreBgm(true)
      if (data.deducted != null) await refreshMe()
      setBgmGenerateConfirmOpen(false)
      showToast('AI 配乐已在云端生成，可关闭页面，完成后会自动出现在配乐列表')
      if (item.status === 'ready' && item.previewUrl) {
        selectBgm(item.key)
        setBgmGenerateLoading(false)
        setBgmGenerateTip('')
        pendingBgmWatchKeyRef.current = null
        showToast('AI 配乐已生成，可试听或用于成片')
      }
    } catch (e) {
      pendingBgmWatchKeyRef.current = null
      setBgmGenerateLoading(false)
      setBgmGenerateTip('')
      showToast(e.message)
    }
  }

  useEffect(() => {
    if (initialQuoteLoadedRef.current) return
    if (backendOk !== true) return
    if ((health?.localQuoteCount ?? 0) <= 0) return

    initialQuoteLoadedRef.current = true
    const existingKey = quoteCacheKey(quoteRef.current)
    if (existingKey) {
      void syncSearchedCache(existingKey)
      void loadStockVideos().catch(() => {})
      return
    }

    const gen = ++initialQuoteGenRef.current
    setQuoteLoading(true)
    api('/api/quote/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    })
      .then((data) => {
        if (gen !== initialQuoteGenRef.current) return
        if (quoteCacheKey(quoteRef.current)) return
        applyQuoteFromServer(data)
      })
      .catch(() => {})
      .finally(() => {
        if (gen === initialQuoteGenRef.current) setQuoteLoading(false)
      })
    void loadStockVideos().catch(() => {})
  }, [backendOk, health?.localQuoteCount, applyQuoteFromServer, loadStockVideos, syncSearchedCache])

  useEffect(() => {
    if (!result || rendering) return
    const timer = window.setTimeout(() => {
      resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }, 80)
    return () => window.clearTimeout(timer)
  }, [result, rendering, resultPlaybackUrl])

  const downloadResult = async (item = result) => {
    if (!item?.downloadUrl && !item?.videoBlob) return
    setDownloading(true)
    showToast('')
    try {
      const blob = await resolveVideoBlob(
        item.localRender
          ? item
          : { ...item, downloadUrl: mediaUrl(item.downloadUrl) },
      )
      const outcome = await saveVideoToDevice(blob)
      if (outcome.method === 'cancelled') return
    } catch (e) {
      if (e?.name !== 'AbortError') showToast(e.message)
    } finally {
      setDownloading(false)
    }
  }

  const renderButtonLabel = rendering ? '生成中…' : '生成 Vlog'

  const selectionVoiceName = useMemo(() => {
    const fromCatalog = findVoice(allVoices, speaker)
    if (fromCatalog) return getVoiceDisplayName(fromCatalog)
    const fromHealth = health?.localVoice?.speakers?.find((s) => s.speaker === speaker)?.name
    if (fromHealth) return fromHealth
    const featured = featuredVoices.find((v) => v.speaker === speaker)?.name
    if (featured) return featured
    const more = moreVoices.find((v) => v.speaker === speaker)?.name
    if (more) return more
    return speaker ? '已选音色' : ''
  }, [allVoices, speaker, health, featuredVoices, moreVoices])

  const selectionBgmLabel = useMemo(() => {
    if (!bgmId) return '未选'
    if (bgmId === 'none') return '无配乐'
    if (bgmId?.startsWith('mk:') || bgmId?.startsWith('job:')) {
      const t = generatedBgm.find((x) => x.key === bgmId)
      return displayBgmTitle(t?.title) || 'AI 纯音乐'
    }
    return bgmTracks.find((t) => t.id === bgmId)?.title || '已选配乐'
  }, [bgmId, bgmTracks, generatedBgm])

  const selectionFloatClips = useMemo(
    () =>
      selectedClips.map(({ type, id }) => {
        if (type === 'local') {
          const u = localClips.find((c) => c.id === id)
          return {
            type,
            id,
            label: u?.label || u?.file?.name || '上传视频',
            posterSrc: u?.posterUrl || null,
            durationSec: u?.durationSec,
          }
        }
        if (type === 'searched') {
          const v = searchedVideos.find((s) => s.key === id)
          const thumb = v?.posterUrl || v?.thumbnailUrl || null
          return {
            type,
            id,
            label: v?.title || '搜索素材',
            posterSrc: mediaUrl(thumb),
            fallbackPosterSrc: thumb && !thumb.startsWith('http') ? mediaUrl(thumb) : thumb,
            durationSec: v?.durationSec ?? v?.duration,
          }
        }
        const v = stockVideos.find((s) => s.id === id)
        const posterPath = v?.posterUrl || `/api/stock-videos/${id}/poster`
        return {
          type,
          id,
          label: v?.title || id,
          posterSrc: mediaUrl(posterPath),
          fallbackPosterSrc: mediaUrl(`/api/stock-videos/${id}/poster`),
          durationSec: v?.durationSec ?? v?.duration,
        }
      }),
    [selectedClips, localClips, searchedVideos, stockVideos],
  )

  const selectionFloatProps = {
    quote,
    clips: selectionFloatClips,
    clipSummary,
    voiceName: selectionVoiceName,
    bgmLabel: selectionBgmLabel,
    onRemoveClip: removeClipFromSelection,
  }

  const showMoreStockAction =
    Boolean(health?.stockSearch && quote.trim() && backendOk)
  const showBgmGenerateAction = Boolean(bgmGenerateEnabled && quote.trim() && backendOk)

  const CLIP_GRID_ROWS_COLLAPSED = 2

  useEffect(() => {
    const el = clipGridRef.current
    if (!el) return undefined

    const measure = () => {
      const first = el.querySelector('.video-thumb')
      if (!first) {
        setClipGridCols(4)
        return
      }
      const gap = parseFloat(getComputedStyle(el).columnGap) || 0
      const w = first.getBoundingClientRect().width
      if (w <= 0) return
      const cols = Math.max(1, Math.floor((el.clientWidth + gap) / (w + gap)))
      setClipGridCols(cols)
    }

    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [localClips.length, stockVideos.length, searchedVideos.length, showMoreClips])

  const clipGridSlots = useMemo(() => {
    const slots = [{ kind: 'upload' }]
    for (const u of localClips) slots.push({ kind: 'local', id: u.id })
    for (const v of stockVideos) slots.push({ kind: 'stock', id: v.id })
    for (const v of searchedVideos) slots.push({ kind: 'searched', id: v.key })
    if (showMoreStockAction) slots.push({ kind: 'search' })
    return slots
  }, [localClips, stockVideos, searchedVideos, showMoreStockAction])

  const clipGridMaxVisible = clipGridCols * CLIP_GRID_ROWS_COLLAPSED
  const clipGridHiddenCount = Math.max(0, clipGridSlots.length - clipGridMaxVisible)
  const visibleClipSlots = showMoreClips
    ? clipGridSlots
    : clipGridSlots.slice(0, clipGridMaxVisible)

  useEffect(() => {
    if (showMoreClips || clipGridHiddenCount === 0) return
    const hidden = clipGridSlots.slice(clipGridMaxVisible)
    const needsExpand = selectedClips.some(({ type, id }) =>
      hidden.some((s) => s.kind === type && s.id === id),
    )
    if (needsExpand) setShowMoreClips(true)
  }, [
    showMoreClips,
    clipGridHiddenCount,
    clipGridSlots,
    clipGridMaxVisible,
    selectedClips,
  ])

  const bgmCatalogItems = useMemo(
    () => [
      ...bgmTracks.map((track) => ({ kind: 'library', track, id: track.id })),
      ...generatedBgm.map((track) => ({ kind: 'generated', track, id: track.key })),
    ],
    [bgmTracks, generatedBgm],
  )

  const bgmVisibleCatalog = useMemo(
    () => bgmCatalogItems.slice(0, BGM_DEFAULT_VISIBLE_COUNT - 1),
    [bgmCatalogItems],
  )

  const bgmMoreCatalog = useMemo(
    () => bgmCatalogItems.slice(BGM_DEFAULT_VISIBLE_COUNT - 1),
    [bgmCatalogItems],
  )

  const showBgmMoreToggle = bgmMoreCatalog.length > 0

  useEffect(() => {
    if (bgmId === 'none' || !bgmId) return
    if (bgmMoreCatalog.some((item) => item.id === bgmId)) {
      setShowMoreBgm(true)
    }
  }, [bgmId, bgmMoreCatalog])

  useEffect(() => {
    if (bgmGenerateLoading) setShowMoreBgm(true)
  }, [bgmGenerateLoading])

  const renderGeneratedBgmTag = (track) => {
    if (track.status === 'pending') return <span className="bgm-chip-tag">生成中</span>
    if (track.status === 'failed') return <span className="bgm-chip-tag">失败</span>
    return <span className="bgm-chip-tag">AI</span>
  }

  const canPreviewGeneratedBgm = (track, kind) =>
    kind !== 'generated' || track.status === 'ready'

  return (
    <div className="app-shell">
      <div className="app">
      <header className="site-header">
        <h1 className="site-brand" title={SITE_NAME}>
          <span className="site-title">{SITE_TAGLINE}</span>
          <span className="site-sub">{SITE_BRAND}</span>
        </h1>
        <div className="site-header-actions">
          {SHOW_FEEDBACK_ENTRY ? <FeedbackButton /> : null}
          <UserAuthBar />
        </div>
      </header>

      <AuthModal />
      <QuoteCategoryPickerModal
        open={quoteCategoryPickerOpen}
        loading={quoteLoading}
        onClose={() => {
          if (!quoteLoading) setQuoteCategoryPickerOpen(false)
        }}
        onSelect={onQuoteCategorySelected}
        onCustomTopic={onQuoteCustomTopic}
      />
      <BgmGenerateConfirmModal
        open={bgmGenerateConfirmOpen}
        pointsCost={bgmGeneratePointsCost}
        confirming={bgmGenerateLoading}
        onClose={() => {
          if (!bgmGenerateLoading) setBgmGenerateConfirmOpen(false)
        }}
        onConfirm={() => void generateBgm()}
      />
      <VideoFullscreenModal clip={fullscreenClip} onClose={() => setFullscreenClip(null)} />

      {backendOk === false ? (
        <div className="alert alert-error backend-alert">
          <p>
            连接失败（请确认地址为 https://aiganhuole.com/vlog/ 并强制刷新）。
            {getBackendConnectionHint()}
          </p>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => refreshBackend()}
          >
            重试
          </button>
        </div>
      ) : null}

      <nav className="flow-strip" aria-label="制作步骤">
        {FLOW_STEPS.map((label, i) => (
          <span key={label} className="flow-strip-item">
            <span className="flow-strip-num">{i + 1}</span>
            {label}
          </span>
        ))}
      </nav>

      <main className="workflow">
        <SectionCard
          step="1"
          title="文案"
          hint="自己写或让 AI 生成"
          action={
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={quoteLoading || backendOk === false}
              onClick={openQuoteCategoryPicker}
            >
              {quoteLoading ? <span className="spinner" /> : null}
              {quoteLoading ? '生成中' : 'AI 写文案'}
            </button>
          }
        >
          {quoteTagLabel ? (
            <p className="quote-category-tag" aria-label={`文案：${quoteTagLabel}`}>
              {quoteTagLabel}
            </p>
          ) : null}
          <div className="quote-area-wrap">
            <textarea
              className="quote-area"
              placeholder="口播文案，约 30 秒朗读"
              value={quote}
              onChange={(e) => setQuote(limitQuoteInput(e.target.value, quoteCharMax))}
              spellCheck={false}
            />
          </div>
          <div className="meta-row meta-row--quote">
            <SubtitleLayoutToggle
              value={subtitleStyleId}
              onChange={setSubtitleStyleId}
            />
            <span className={quoteAtMax ? 'quote-len-warn' : 'meta-muted'}>
              {charCount} / {quoteCharMax} 字
            </span>
          </div>
        </SectionCard>

        <SectionCard step="2" title="画面" hint="多选拼满约 30 秒">
          <input
            ref={localFileInputRef}
            type="file"
            className="sr-only"
            accept="video/mp4,video/quicktime,video/webm"
            multiple
            onChange={(e) => {
              onUploadFiles(e.target.files)
              e.target.value = ''
            }}
          />
          <div ref={clipGridRef} className="video-grid">
            {visibleClipSlots.map((slot) => {
              if (slot.kind === 'upload') {
                return (
                  <div
                    key="upload"
                    className={`video-thumb video-thumb--pick ${uploading ? 'is-loading' : ''}`}
                    role="button"
                    tabIndex={0}
                    onClick={() => !uploading && localFileInputRef.current?.click()}
                    onKeyDown={(e) =>
                      e.key === 'Enter' && !uploading && localFileInputRef.current?.click()
                    }
                    onDragOver={(e) => {
                      e.preventDefault()
                      e.currentTarget.classList.add('dragover')
                    }}
                    onDragLeave={(e) => e.currentTarget.classList.remove('dragover')}
                    onDrop={onLocalDrop}
                  >
                    <div className="pick-inner">
                      {uploading ? <span className="spinner" /> : <span className="pick-plus">+</span>}
                      <span className="pick-label">上传</span>
                    </div>
                  </div>
                )
              }
              if (slot.kind === 'local') {
                const u = localClips.find((c) => c.id === slot.id)
                if (!u) return null
                return renderVideoThumb({
                  clipKey: u.id,
                  clipType: 'local',
                  clipId: u.id,
                  previewSrc: u.previewUrl,
                  posterSrc: u.posterUrl || null,
                  durationSec: u.durationSec,
                  tag: '',
                  onActivate: () => toggleClipSelection('local', u.id),
                  onRemove: () => removeLocalClip(u.id),
                })
              }
              if (slot.kind === 'stock') {
                const v = stockVideos.find((s) => s.id === slot.id)
                if (!v) return null
                return renderVideoThumb({
                  clipKey: v.id,
                  clipType: 'stock',
                  clipId: v.id,
                  previewSrc: mediaUrl(v.previewUrl),
                  posterSrc: mediaUrl(v.posterUrl || `/api/stock-videos/${v.id}/poster`),
                  durationSec: v.durationSec ?? v.duration,
                  showUseCount: true,
                  useCount: v.useCount ?? 0,
                  onActivate: () => toggleClipSelection('stock', v.id),
                })
              }
              if (slot.kind === 'searched') {
                const v = searchedVideos.find((s) => s.key === slot.id)
                if (!v) return null
                return renderVideoThumb({
                  clipKey: v.key,
                  clipType: 'searched',
                  clipId: v.key,
                  previewSrc: mediaUrl(v.previewUrl),
                  posterSrc: v.posterUrl || v.thumbnailUrl || null,
                  durationSec: v.durationSec ?? v.duration,
                  isSearched: true,
                  onActivate: () => toggleClipSelection('searched', v.key),
                })
              }
              return (
                <button
                  key="search-more"
                  type="button"
                  className={`video-thumb video-thumb--search ${searchLoading ? 'is-loading' : ''}`}
                  disabled={searchLoading}
                  onClick={() => void fetchMoreVideos()}
                  aria-label="搜索更多素材"
                >
                  <span className="search-thumb-inner">
                    {searchLoading ? (
                      <span className="spinner" />
                    ) : (
                      <svg className="search-thumb-icon" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                        <path
                          fill="currentColor"
                          d="M15.5 14h-.79l-.28-.27A6.471 6.471 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"
                        />
                      </svg>
                    )}
                    <span className="search-thumb-label">
                      {searchLoading ? '搜索中' : '搜索更多素材'}
                    </span>
                  </span>
                </button>
              )
            })}
          </div>

          {clipGridHiddenCount > 0 ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm clip-more-toggle"
              onClick={() => setShowMoreClips((open) => !open)}
              aria-expanded={showMoreClips}
            >
              {showMoreClips ? '收起画面' : `更多画面 · ${clipGridHiddenCount}`}
            </button>
          ) : null}

          {searchTip ? <p className="meta-line warn">{searchTip}</p> : null}

          {clipSummary ? (
            <p className={`meta-line ${clipSummary.sufficient ? 'ok' : 'warn'}`}>
              {clipSummary.sufficient
                ? `已选 ${selectedClips.length} 段 · 约 ${(clipSummary.totalSec || 0).toFixed(1)} 秒（成片需 ${clipSummary.targetSec ?? 30} 秒）`
                : clipSummary.message}
            </p>
          ) : null}
        </SectionCard>

        <SectionCard step="3" title="配音" hint="点 ▶ 试听">
          <div className="voice-chips voice-chips--scroll">
            {featuredVoices.map((v) => renderVoiceChip(v, { showUseCount: true }))}
          </div>

          {moreVoices.length > 0 ? (
            <>
              <button
                type="button"
                className="btn btn-ghost btn-sm voice-more-toggle"
                onClick={() => setShowMoreVoices((open) => !open)}
                aria-expanded={showMoreVoices}
              >
                {showMoreVoices ? '收起' : `更多 · ${moreVoices.length}`}
              </button>
              {showMoreVoices ? (
                <div ref={moreVoicesRef} className="voice-chips voice-chips--more">
                  {moreVoices.map((v) => renderVoiceChip(v, { showUseCount: true }))}
                </div>
              ) : null}
            </>
          ) : null}
        </SectionCard>

        <SectionCard
          step="4"
          title="配乐"
          hint="点 ▶ 试听"
          action={
            showBgmGenerateAction ? (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={bgmGenerateLoading}
                onClick={openBgmGenerateConfirm}
              >
                {bgmGenerateLoading ? <span className="spinner" /> : null}
                {bgmGenerateLoading ? '生成中…' : 'AI配乐'}
              </button>
            ) : null
          }
        >
          <div className="bgm-section">
            <div className="bgm-list bgm-list--primary" role="listbox" aria-label="背景音乐">
              <div
                className={`bgm-chip bgm-chip--row ${bgmId === 'none' ? 'active' : ''}`}
                role="option"
                aria-selected={bgmId === 'none'}
              >
                <button type="button" className="chip-label chip-label--row" onClick={() => selectBgm('none')}>
                  <span className="bgm-row-title">无配乐</span>
                </button>
              </div>
              {bgmVisibleCatalog.map(({ kind, track, id }) => (
                <div
                  key={id}
                  className={`bgm-chip bgm-chip--row ${kind === 'generated' ? 'bgm-chip--searched' : ''} ${bgmId === id ? 'active' : ''}`}
                  role="option"
                  aria-selected={bgmId === id}
                >
                  <button
                    type="button"
                    className="chip-label chip-label--row"
                    onClick={() => selectBgm(id)}
                  >
                    <span className="bgm-row-title">
                      {displayBgmTitle(track.title) || (kind === 'generated' ? 'AI 纯音乐' : track.title)}
                    </span>
                    {kind === 'library' ? (
                      <span className="library-use-count">{track.useCount ?? 0} 次</span>
                    ) : (
                      renderGeneratedBgmTag(track)
                    )}
                  </button>
                  <button
                    type="button"
                    className={`chip-play ${previewingBgmId === id ? 'playing' : ''}`}
                    title="试听"
                    aria-label={`试听 ${track.title || '配乐'}`}
                    disabled={!canPreviewGeneratedBgm(track, kind)}
                    onClick={(e) => previewBgm(track, e)}
                  >
                    {previewingBgmId === id ? '■' : '▶'}
                  </button>
                </div>
              ))}
            </div>
            {showBgmMoreToggle ? (
              <>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm voice-more-toggle bgm-more-toggle"
                  onClick={() => setShowMoreBgm((open) => !open)}
                  aria-expanded={showMoreBgm}
                >
                  {showMoreBgm ? '收起配乐' : `更多配乐 · ${bgmMoreCatalog.length}`}
                </button>
                {showMoreBgm ? (
                  <div className="bgm-list bgm-list--more" role="listbox" aria-label="更多背景音乐">
                    {bgmMoreCatalog.map(({ kind, track, id }) => (
                      <div
                        key={id}
                        className={`bgm-chip bgm-chip--row ${kind === 'generated' ? 'bgm-chip--searched' : ''} ${bgmId === id ? 'active' : ''}`}
                        role="option"
                        aria-selected={bgmId === id}
                      >
                        <button
                          type="button"
                          className="chip-label chip-label--row"
                          onClick={() => selectBgm(id)}
                        >
                          <span className="bgm-row-title">
                            {displayBgmTitle(track.title) ||
                              (kind === 'generated' ? 'AI 纯音乐' : track.title)}
                          </span>
                          {kind === 'library' ? (
                            <span className="library-use-count">{track.useCount ?? 0} 次</span>
                          ) : (
                            renderGeneratedBgmTag(track)
                          )}
                        </button>
                        <button
                          type="button"
                          className={`chip-play ${previewingBgmId === id ? 'playing' : ''}`}
                          title="试听"
                          aria-label={`试听 ${track.title || '配乐'}`}
                          disabled={!canPreviewGeneratedBgm(track, kind)}
                          onClick={(e) => previewBgm(track, e)}
                        >
                          {previewingBgmId === id ? '■' : '▶'}
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}
              </>
            ) : null}
          </div>
          {bgmGenerateTip ? <p className="meta-line warn">{bgmGenerateTip}</p> : null}
        </SectionCard>

        {result && !rendering ? (
          <section
            ref={resultRef}
            className="result-card result-card--done workflow-result"
            aria-label="成片预览"
          >
            <div className="result-done-head">
              <span className="result-done-head-icon" aria-hidden>
                ✓
              </span>
              <div className="result-done-head-text">
                <p className="result-done-head-title">视频已生成，请及时保存</p>
                <p className="result-done-douyin-hint">
                  使用问题请复制抖音号 <strong>83700705394</strong>，在抖音搜索后私信
                </p>
              </div>
            </div>
            <div className="result-actions">
              <button
                type="button"
                className="btn btn-primary"
                disabled={downloading || !resultPlaybackUrl}
                onClick={() => downloadResult()}
              >
                {downloading ? '保存中…' : '保存视频'}
              </button>
            </div>
            {resultPlaybackUrl ? (
              <video
                key={resultPlaybackUrl}
                src={resultPlaybackUrl}
                controls
                playsInline
                preload="metadata"
              />
            ) : (
              <p className="meta-line warn">视频加载中…</p>
            )}
          </section>
        ) : null}

        <DouyinSupportBanner />
        <SeoLandingSection />
      </main>
      </div>

      {result && !rendering && renderCompleteNoticeOpen ? (
        <aside
          className="render-complete-aside"
          role="status"
          aria-live="polite"
          aria-label="合成完成提醒"
        >
          <button
            type="button"
            className="render-complete-aside-close"
            aria-label="关闭提醒"
            onClick={() => setRenderCompleteNoticeOpen(false)}
          >
            ×
          </button>
          <p className="render-complete-aside-text">视频已合成完成</p>
          <p className="render-complete-aside-douyin">有问题？复制抖音号 83700705394 反馈</p>
          <button
            type="button"
            className="btn btn-primary btn-sm render-complete-aside-action"
            onClick={() => {
              setRenderCompleteNoticeOpen(false)
              resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
            }}
          >
            查看视频
          </button>
        </aside>
      ) : null}

      <footer className="mobile-dock" aria-label="生成视频">
        <SelectionSummaryFloat {...selectionFloatProps} />
        <div className="mobile-dock-actions">
          {rendering && renderProgress ? (
            <div className="mobile-dock-progress">
              <div className="mobile-dock-progress-head">
                <span className="progress-label">{renderProgress?.label || '处理中…'}</span>
                <span className="progress-pct">{renderProgress?.percent ?? 0}%</span>
              </div>
              <div className="progress-track" role="progressbar" aria-valuenow={renderProgress?.percent ?? 0}>
                <div
                  className={`progress-fill ${(renderProgress?.percent ?? 0) < 8 ? 'indeterminate' : ''}`}
                  style={{ width: `${Math.max(renderProgress?.percent ?? 0, 3)}%` }}
                />
              </div>
            </div>
          ) : (
            <button
              type="button"
              className="btn btn-primary btn-dock"
              disabled={rendering}
              onClick={renderVideo}
            >
              {renderButtonLabel}
            </button>
          )}
        </div>
      </footer>
    </div>
  )
}

