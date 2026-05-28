/**
 * 按口播文案在 Openverse 搜索可商用 BGM（CC0 / BY / PDM），每批 10 条
 */
import { generateBgmSearchQueries } from './bgmSearchQueries.mjs'
import { registerBgmSearchItems } from './bgmRemotePreview.mjs'

const BATCH_SIZE = Number(process.env.BGM_SEARCH_BATCH || 10)
/** Openverse 匿名请求 page_size 上限为 20，超过会 401 */
const OPENVERSE_PAGE_SIZE = Math.min(
  20,
  Math.max(BATCH_SIZE, Number(process.env.OPENVERSE_PAGE_SIZE || 20)),
)
const OPENVERSE_AUDIO = 'https://api.openverse.org/v1/audio/'
const OPENVERSE_USER_AGENT =
  process.env.OPENVERSE_USER_AGENT || 'feel-quote-studio/1.0 (+https://aiganhuole.com/vlog)'

const ALLOWED_LICENSES = new Set(['cc0', 'by', 'pdm'])

const MOOD_FALLBACK_QUERIES = {
  melancholy: ['piano emotional instrumental', 'melancholy ambient instrumental'],
  healing: ['warm piano healing instrumental', 'gentle cinematic ambient'],
  hopeful: ['hopeful piano cinematic instrumental', 'uplifting ambient instrumental'],
  neutral: ['cinematic emotional piano instrumental', 'ambient documentary instrumental'],
}

function licenseAllowed(license) {
  const l = String(license || '')
    .toLowerCase()
    .replace(/^cc\s+/, '')
    .trim()
  if (!l || l.includes('nc')) return false
  if (l.includes('nd')) return false
  return ALLOWED_LICENSES.has(l)
}

function shortTitle(title, max = 40) {
  const t = String(title || '背景音乐').trim()
  return t.length > max ? `${t.slice(0, max)}…` : t
}

function buildHeaders() {
  const headers = {
    Accept: 'application/json',
    'User-Agent': OPENVERSE_USER_AGENT,
  }
  const token = process.env.OPENVERSE_ACCESS_TOKEN?.trim()
  if (token) headers.Authorization = `Bearer ${token}`
  return headers
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms))
}

/**
 * @param {{ query: string, apiPage: number }} params
 */
async function fetchOpenverseAudioPage({ query, apiPage }) {
  const url = new URL(OPENVERSE_AUDIO)
  url.searchParams.set('q', query)
  url.searchParams.set('page_size', String(OPENVERSE_PAGE_SIZE))
  url.searchParams.set('page', String(apiPage))
  url.searchParams.set('license', 'cc0,by,pdm')
  // 不加 category=music：该参数会导致大量查询在 page>1 时返回空结果

  const headers = buildHeaders()
  const attempts = [
    { query, waitMs: 0 },
    { query, waitMs: 1500 },
    { query: simplifyQuery(query), waitMs: 2500 },
  ]

  let lastStatus = 0
  for (const attempt of attempts) {
    if (attempt.waitMs) await sleep(attempt.waitMs)
    const u = new URL(url)
    u.searchParams.set('q', attempt.query)

    const res = await fetch(u.toString(), {
      headers,
      signal: AbortSignal.timeout(25000),
    })
    lastStatus = res.status

    if (res.ok) {
      const data = await res.json()
      return { data, query: attempt.query, status: res.status }
    }

    if (res.status !== 403 && res.status !== 429) {
      if (res.status === 401) {
        throw new Error('配乐搜索服务暂时不可用，请稍后重试')
      }
      throw new Error(`Openverse 请求失败 (${res.status})`)
    }
  }

  if (lastStatus === 403 || lastStatus === 429) {
    throw new Error('配乐搜索请求过于频繁，请稍后再试')
  }
  throw new Error('无法连接 Openverse 音乐搜索')
}

/** 过长或复合检索词在翻页时更容易空结果，重试时简化为 2–3 个词 */
function simplifyQuery(query) {
  const words = String(query || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (words.length <= 3) return words.join(' ') || 'piano instrumental'
  return `${words[0]} ${words[1]} instrumental`
}

async function resolveSearchQueries(quote, mood) {
  const fallback = MOOD_FALLBACK_QUERIES[mood] || MOOD_FALLBACK_QUERIES.neutral
  try {
    const ai = await generateBgmSearchQueries(
      process.env.DASHSCOPE_API_KEY,
      process.env.DASHSCOPE_MODEL,
      quote,
      mood,
    )
    if (ai?.length) {
      return [...new Set([...ai, ...fallback])]
    }
  } catch {
    /* fallback */
  }
  return [...fallback]
}

function collectFromHits(hits, { query, exclude, seen, collected }) {
  for (const hit of hits ?? []) {
    if (!hit?.url || !licenseAllowed(hit.license)) continue
    const key = `ov:${hit.id}`
    if (exclude.has(key) || seen.has(key)) continue
    seen.add(key)

    const durationSec = hit.duration ? Math.round(hit.duration / 1000) : null
    collected.push({
      key,
      id: key,
      title: shortTitle(hit.title),
      fullTitle: hit.title,
      creator: hit.creator || '',
      license: hit.license,
      attribution: hit.attribution || '',
      durationSec,
      duration: durationSec,
      remoteFileUrl: hit.url,
      source: 'openverse',
      provider: hit.provider || hit.source,
      searchQuery: query,
    })
    if (collected.length >= BATCH_SIZE) break
  }
}

/**
 * @param {{ quote: string, mood?: string, page?: number, excludeKeys?: string[] }} opts
 */
export async function searchBgmForQuote(opts) {
  const quote = String(opts.quote || '').trim()
  if (!quote) throw new Error('请先生成或填写口播文案')

  const mood = opts.mood || 'neutral'
  const page = Math.max(1, Number(opts.page) || 1)
  const exclude = new Set(opts.excludeKeys || [])

  const queries = await resolveSearchQueries(quote, mood)
  const startIdx = (page - 1) % queries.length
  const apiPage = Math.floor((page - 1) / queries.length) + 1

  const collected = []
  const seen = new Set(exclude)
  let usedQuery = queries[startIdx]
  let lastData = null

  for (let i = 0; i < queries.length && collected.length < BATCH_SIZE; i++) {
    const query = queries[(startIdx + i) % queries.length]
    const { data, query: effectiveQuery } = await fetchOpenverseAudioPage({
      query,
      apiPage,
    })
    lastData = data
    usedQuery = effectiveQuery
    collectFromHits(data.results, { query: effectiveQuery, exclude, seen, collected })
    if (collected.length >= BATCH_SIZE) break
  }

  registerBgmSearchItems(collected)

  const items = collected.map((item) => ({
    ...item,
    previewUrl: `/api/bgm/remote/file?key=${encodeURIComponent(item.key)}`,
  }))

  return {
    items,
    page,
    query: usedQuery,
    queries,
    queryIndex: startIdx,
    apiPage,
    hasMore: (lastData?.result_count ?? 0) > apiPage * OPENVERSE_PAGE_SIZE || queries.length > 1,
  }
}

export { BATCH_SIZE }
