/**
 * 按口播文案在线搜索竖屏视频（Pexels + Pixabay），每批 10 条
 */
import { enrichStockItem, rankSearchResultsForQuote } from './stockCurate.mjs'
import { isStockAcceptable, stockMetaText } from './stockAccept.mjs'
import {
  durationOk,
  pickPexelsFile,
  pickPexelsPreviewFile,
  pickPixabayFile,
  pickPixabayPreviewFile,
  searchPexels,
  searchPixabay,
  titleFromPexels,
} from './stockProviders.mjs'
import {
  generateStockSearchPlan,
  extractChineseVisualHints,
  buildKeywordSet,
  finalizeSearchPlan,
} from './stockSearchQueries.mjs'
import { registerSearchItems } from './stockRemotePreview.mjs'

const BATCH_SIZE = Number(process.env.STOCK_SEARCH_BATCH || 10)
const QUERIES_PER_SEARCH = Number(process.env.STOCK_QUERIES_PER_SEARCH || 2)
const CANDIDATES_PER_PAGE = Number(process.env.STOCK_CANDIDATES_PER_PAGE || 20)

const MOOD_QUERY_POOL = {
  melancholy: [
    'rain on window night emotional vertical',
    'lonely person walking away night vertical',
    'melancholy city street rain vertical',
    'empty subway platform night vertical',
  ],
  healing: [
    'sunset golden hour calm ocean vertical',
    'gentle warm light window vertical',
    'peaceful beach waves sunset vertical',
  ],
  hopeful: [
    'sunrise bright sky hope vertical',
    'morning light city hopeful vertical',
  ],
  neutral: [
    'cinematic moody city night vertical',
    'emotional nature landscape vertical',
  ],
}

function metaFromPexels(v, query) {
  const slug = (v.url || '').match(/\/video\/([^/?#]+)/)?.[1]?.replace(/-\d+$/, '') || ''
  return {
    full: stockMetaText(slug, query),
    person: stockMetaText(slug),
  }
}

function metaFromPixabay(hit, query) {
  const title = hit.tags?.split(',')[0]?.trim() || query
  return {
    full: stockMetaText(hit.tags, hit.pageURL, query),
    person: stockMetaText(title),
  }
}

function externalKey(source, id) {
  return `${source}:${id}`
}

function mapPexelsHit(v, query) {
  const file = pickPexelsFile(v.video_files)
  const previewFile = pickPexelsPreviewFile(v.video_files) || file
  if (!file?.link) return null
  const dur = v.duration ?? 0
  if (!durationOk(dur)) return null
  const { full, person } = metaFromPexels(v, query)
  if (!isStockAcceptable(full, person)) return null

  const title = titleFromPexels(v, query)
  const enriched = enrichStockItem({ title, query, style: 'emotional' })

  return {
    ...enriched,
    key: externalKey('pexels', v.id),
    source: 'pexels',
    externalId: v.id,
    pexelsId: v.id,
    pexelsUrl: v.url,
    duration: dur,
    width: file.width,
    height: file.height,
    remoteFileUrl: file.link,
    remotePreviewUrl: previewFile?.link || file.link,
    thumbnailUrl: v.image || file.link,
    searchQuery: query,
    isLocal: false,
  }
}

function mapPixabayHit(hit, query) {
  const file = pickPixabayFile(hit.videos)
  const previewFile = pickPixabayPreviewFile(hit.videos) || file
  if (!file?.url) return null
  const dur = hit.duration ?? 0
  if (!durationOk(dur)) return null
  const w = file.width ?? 0
  const h = file.height ?? 0
  if (h > 0 && w > h * 1.15) return null

  const { full, person } = metaFromPixabay(hit, query)
  if (!isStockAcceptable(full, person)) return null

  const title = hit.tags?.split(',')[0]?.trim() || query
  const enriched = enrichStockItem({ title, query, style: 'emotional' })

  const url = file.url.includes('?') ? `${file.url}&download=1` : `${file.url}?download=1`
  const previewUrlRaw = previewFile?.url || file.url
  const previewUrl = previewUrlRaw.includes('?')
    ? `${previewUrlRaw}&download=1`
    : `${previewUrlRaw}?download=1`

  return {
    ...enriched,
    key: externalKey('pixabay', hit.id),
    source: 'pixabay',
    externalId: hit.id,
    pixabayId: hit.id,
    pixabayUrl: hit.pageURL,
    duration: dur,
    width: file.width,
    height: file.height,
    remoteFileUrl: url,
    remotePreviewUrl: previewUrl,
    thumbnailUrl: hit.userImageURL || url,
    searchQuery: query,
    isLocal: false,
  }
}

async function resolveSearchPlan(quote, mood) {
  try {
    const plan = await generateStockSearchPlan(
      process.env.DASHSCOPE_API_KEY,
      process.env.DASHSCOPE_MODEL,
      quote,
      mood,
    )
    if (plan.queries?.length) return plan
  } catch {
    /* fallback */
  }

  const pool = MOOD_QUERY_POOL[mood] || MOOD_QUERY_POOL.neutral
  const hints = extractChineseVisualHints(quote)
  const scenes = hints.slice(0, 4)
  return finalizeSearchPlan({
    scenes,
    queries: [...pool],
    quote,
    mood,
  })
}

function pickQueriesForPage(queries, page, count = QUERIES_PER_SEARCH) {
  if (!queries.length) return []
  const start = ((page - 1) * count) % queries.length
  const picked = []
  for (let i = 0; i < Math.min(count, queries.length); i++) {
    picked.push(queries[(start + i) % queries.length])
  }
  return picked
}

async function fetchCandidatesForQuery(query, apiPage, { pexelsKey, pixabayKey, exclude, tryPush }) {
  if (pexelsKey) {
    try {
      const data = await searchPexels(query, {
        apiKey: pexelsKey,
        perPage: CANDIDATES_PER_PAGE,
        page: apiPage,
      })
      for (const v of data.videos ?? []) {
        tryPush(mapPexelsHit(v, query))
      }
    } catch (e) {
      if (!pixabayKey) throw e
    }
  }

  if (pixabayKey) {
    try {
      const data = await searchPixabay(query, {
        apiKey: pixabayKey,
        perPage: CANDIDATES_PER_PAGE,
        page: apiPage,
      })
      for (const hit of data.hits ?? []) {
        tryPush(mapPixabayHit(hit, query))
      }
    } catch (e) {
      if (!pexelsKey) throw e
    }
  }
}

/**
 * @param {{ quote: string, mood?: string, page?: number, excludeKeys?: string[] }} opts
 */
export async function searchVideosForQuote(opts) {
  const quote = String(opts.quote || '').trim()
  if (!quote) throw new Error('请先生成或填写口播文案')

  const mood = opts.mood || 'neutral'
  const page = Math.max(1, Number(opts.page) || 1)
  const exclude = new Set(opts.excludeKeys || [])

  const pexelsKey = process.env.PEXELS_API_KEY?.trim()
  const pixabayKey = process.env.PIXABAY_API_KEY?.trim()
  if (!pexelsKey && !pixabayKey) {
    throw new Error('请配置 PEXELS_API_KEY 和/或 PIXABAY_API_KEY 以搜索视频')
  }

  const plan = await resolveSearchPlan(quote, mood)
  const { queries, keywords, scenes } = plan
  const activeQueries = pickQueriesForPage(queries, page)
  const queryIdx = (page - 1) % Math.max(queries.length, 1)
  const apiPage = Math.floor((page - 1) / Math.max(queries.length, 1)) + 1

  const pool = []
  const seen = new Set(exclude)

  const tryPush = (item) => {
    if (!item || seen.has(item.key)) return
    seen.add(item.key)
    pool.push(item)
  }

  for (const q of activeQueries) {
    await fetchCandidatesForQuery(q, apiPage, { pexelsKey, pixabayKey, exclude, tryPush })
  }

  const keywordSet = keywords?.length ? keywords : buildKeywordSet({ scenes, queries, quote })
  const items = rankSearchResultsForQuote(pool, mood, keywordSet, { batchSize: BATCH_SIZE })
  registerSearchItems(items)

  return {
    items,
    page,
    query: activeQueries[0] || queries[0],
    queries,
    activeQueries,
    scenes,
    queryIndex: queryIdx,
    apiPage,
    hasMore: Boolean(pexelsKey || pixabayKey),
  }
}

export { externalKey, BATCH_SIZE }
