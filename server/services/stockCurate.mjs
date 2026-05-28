/**
 * 推荐视频去重 + 情绪相关性打分
 */

const MOOD_SIGNALS = {
  melancholy: {
    strong: [
      'rain',
      'rainy',
      'lonely',
      'melancholy',
      'moonlight',
      'moon',
      'silhouette',
      'back',
      'behind',
      'away',
      'night',
      'dark',
      'storm',
      'winter',
      'fog',
      'mist',
      'tear',
      'sad',
      'empty',
      'wet',
      'pavement',
    ],
    weak: ['street', 'urban', 'city', 'traffic', 'tunnel', 'subway'],
  },
  healing: {
    strong: [
      'sunset',
      'ocean',
      'wave',
      'calm',
      'peace',
      'gentle',
      'warm',
      'flower',
      'bloom',
      'morning',
      'soft',
      'tranquil',
      'serene',
    ],
    weak: ['light', 'water', 'beach', 'shore', 'golden'],
  },
  hopeful: {
    strong: [
      'sunrise',
      'dawn',
      'aurora',
      'horizon',
      'bright',
      'golden',
      'sky',
      'timelapse',
      'cloud',
      'rise',
      'new',
    ],
    weak: ['bridge', 'field', 'grass', 'spring'],
  },
  neutral: {
    strong: [
      'landscape',
      'mountain',
      'forest',
      'river',
      'lake',
      'nature',
      'drone',
      'aerial',
      'cinematic',
      'bokeh',
      'abstract',
    ],
    weak: ['rock', 'grass', 'tree', 'valley', 'cliff'],
  },
}

const STOP_WORDS = new Set([
  'video',
  'vertical',
  'cinematic',
  'nature',
  'the',
  'and',
  'with',
  'for',
  'from',
  'into',
  'that',
  'this',
  'slow',
  'motion',
  'view',
  'scene',
  'footage',
  'stock',
])

export function tokenizeForSimilarity(text) {
  const words = (text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/[\s-]+/)
    .filter((w) => w.length > 2 && !STOP_WORDS.has(w))
  return new Set(words)
}

export function jaccardSimilarity(setA, setB) {
  if (!setA.size && !setB.size) return 1
  let inter = 0
  for (const w of setA) {
    if (setB.has(w)) inter++
  }
  const union = new Set([...setA, ...setB]).size
  return union ? inter / union : 0
}

export function itemTextBlob(item) {
  const parts = [item.title || '']
  if (item.style === 'emotional' || item.style === 'emotional-urban') {
    parts.push(item.query || '')
  }
  return parts.join(' ').trim()
}

/** 匹配推荐分时只用标题，避免检索词里的 back/rain 污染排序 */
export function itemTitleBlob(item) {
  return (item.title || '').trim()
}

export function areItemsSimilar(a, b, threshold = 0.52) {
  const ta = tokenizeForSimilarity(itemTextBlob(a))
  const tb = tokenizeForSimilarity(itemTextBlob(b))
  if (jaccardSimilarity(ta, tb) >= threshold) return true
  if (a.query && a.query === b.query) {
    const titleA = tokenizeForSimilarity(a.title || '')
    const titleB = tokenizeForSimilarity(b.title || '')
    if (jaccardSimilarity(titleA, titleB) >= 0.38) return true
  }
  return false
}

export function scoreMoodSignals(item) {
  const text = itemTextBlob(item).toLowerCase()
  const scores = { melancholy: 0, healing: 0, hopeful: 0, neutral: 0 }

  for (const [mood, { strong, weak }] of Object.entries(MOOD_SIGNALS)) {
    for (const w of strong) {
      if (text.includes(w)) scores[mood] += 4
    }
    for (const w of weak) {
      if (text.includes(w)) scores[mood] += 1
    }
  }

  if (item.style === 'emotional' || item.style === 'emotional-urban') {
    scores.melancholy += 2
    if (
      /rain|night|lonely|back|moon|moonlight|sunset|dusk|twilight|golden|wet|traffic|street|sad|tear|heartbreak/.test(
        text,
      )
    ) {
      scores.melancholy += 4
    }
    if (/sunset|moonlight|moon|dusk|twilight|golden hour/.test(text)) {
      scores.melancholy += 3
      scores.healing += 2
    }
  }

  if (/calm|peace|gentle|warm|healing|comfort/.test(text)) scores.healing += 3
  if (/hope|bright|dawn|rise|aurora/.test(text)) scores.hopeful += 2

  return scores
}

export function inferPrimaryMood(item) {
  const scores = scoreMoodSignals(item)
  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1])
  const [best, score] = ranked[0]
  if (score <= 0) return 'neutral'
  const second = ranked[1][1]
  if (best !== 'neutral' && score - second < 2 && ranked[1][0] === 'neutral') {
    return best
  }
  return best
}

export function inferMoodTags(item) {
  const scores = scoreMoodSignals(item)
  const tags = Object.entries(scores)
    .filter(([, s]) => s >= 3)
    .sort((a, b) => b[1] - a[1])
    .map(([m]) => m)
  const primary = inferPrimaryMood(item)
  if (!tags.includes(primary)) tags.unshift(primary)
  if (tags.length === 0) return [primary]
  return [...new Set(tags)]
}

function durationQuality(item) {
  const d = item.duration ?? 0
  if (d >= 7 && d <= 13) return 3
  if (d >= 5 && d <= 15) return 2
  return 0
}

export function uniquenessScore(item) {
  const titleTokens = tokenizeForSimilarity(item.title || '')
  return titleTokens.size + durationQuality(item)
}

/** 画面主题分桶，避免库里堆满雨夜街景/地铁/车流等同质素材 */
const VISUAL_BUCKET_RULES = [
  ['moon', /\b(moon|moonlight|full moon|moonlit|lunar)\b/i],
  ['sunset', /\b(sunset|sunrise|golden hour|golden sunset|dusk|twilight)\b/i],
  ['subway', /\b(subway|metro|train platform|train station)\b/i],
  ['tunnel', /\b(tunnel)\b/i],
  ['rain-night', /\b(rain|rainy|rainfall|downpour|wet pavement|rain soaked)\b/i],
  ['traffic-night', /\b(traffic|bokeh|tail light|highway|intersection|crossing with cars)\b/i],
  ['window', /\b(window|windowpane|rain on glass)\b/i],
  ['street-night', /\b(nighttime|night walk|street|storefront|sidewalk|streetlight)\b/i],
  ['silhouette', /\b(silhouette|back view|walking away|hooded)\b/i],
  ['ocean', /\b(ocean|sea|ship on sea|moon over the sea)\b/i],
  ['fog', /\b(fog|foggy|misty)\b/i],
]

export function inferVisualBucket(item) {
  const t = itemTitleBlob(item).toLowerCase()
  for (const [bucket, re] of VISUAL_BUCKET_RULES) {
    if (re.test(t)) return bucket
  }
  return 'misc'
}

/**
 * 主题分桶 + 标题相似度去重（下载整理与展示排序共用）
 */
export function dedupeStockLibrary(items, options = {}) {
  const similarityThreshold = Number(options.similarityThreshold ?? 0.4)
  const maxPerBucket = Number(options.maxPerBucket ?? 2)
  const maxPerQuery = Number(options.maxPerQuery ?? 2)

  const enriched = enrichStockItems(items)
  const sorted = [...enriched].sort((a, b) => uniquenessScore(b) - uniquenessScore(a))
  const kept = []
  const bucketCount = new Map()

  for (const item of sorted) {
    if (kept.some((k) => areItemsSimilar(k, item, similarityThreshold))) continue

    const bucket = inferVisualBucket(item)
    const bc = bucketCount.get(bucket) || 0
    if (bc >= maxPerBucket) continue

    const qCount = kept.filter((k) => k.query === item.query).length
    if (qCount >= maxPerQuery) continue

    kept.push(item)
    bucketCount.set(bucket, bc + 1)
  }

  return {
    items: kept,
    removed: items.length - kept.length,
    buckets: Object.fromEntries(bucketCount),
  }
}

/** 为单条素材补充情绪元数据 */
export function enrichStockItem(item) {
  const moodTags = inferMoodTags(item)
  const moodScores = scoreMoodSignals(item)
  const primaryMood = inferPrimaryMood(item)
  return {
    ...item,
    moodTags,
    primaryMood,
    moodScores,
  }
}

export function enrichStockItems(items) {
  return items.map(enrichStockItem)
}

function titleHasWord(text, word) {
  const re = new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i')
  return re.test(text)
}

/**
 * 检索结果与口播画面关键词的匹配分（标题 + 检索词）
 * @param {object} item
 * @param {Iterable<string>} keywords - 英文词或短语
 */
export function scoreItemForQuoteKeywords(item, keywords) {
  const text = `${itemTitleBlob(item)} ${item.searchQuery || item.query || ''}`.toLowerCase()
  const titleTokens = tokenizeForSimilarity(text)
  let score = 0

  for (const raw of keywords || []) {
    const kw = String(raw || '').toLowerCase().trim()
    if (!kw) continue
    if (kw.length > 5 && text.includes(kw)) {
      score += 8
      continue
    }
    if (titleHasWord(text, kw)) score += 4
    for (const t of tokenizeForSimilarity(kw)) {
      if (titleTokens.has(t)) score += 2
    }
  }

  const kwTokens = tokenizeForSimilarity([...keywords].join(' '))
  if (kwTokens.size) {
    score += Math.round(jaccardSimilarity(titleTokens, kwTokens) * 20)
  }

  return score
}

export function scoreSearchItem(item, mood, keywords) {
  const moodScore = scoreItemForMood(item, mood)
  const quoteScore = scoreItemForQuoteKeywords(item, keywords)
  return moodScore + quoteScore * 2
}

/**
 * 在线搜索结果：按口播相关度排序，并控制同质化
 */
export function rankSearchResultsForQuote(items, mood, keywords, options = {}) {
  const batchSize = Number(options.batchSize ?? 10)
  const maxPerBucket = Number(options.maxPerBucket ?? 3)

  const scored = items
    .map((item) => ({
      item,
      relevanceScore: scoreSearchItem(item, mood, keywords),
    }))
    .sort((a, b) => b.relevanceScore - a.relevanceScore || String(a.item.key).localeCompare(b.item.key))

  const kept = []
  const bucketCount = new Map()

  for (const { item, relevanceScore } of scored) {
    if (kept.length >= batchSize) break
    if (kept.some((k) => areItemsSimilar(k, item, 0.52))) continue

    const bucket = inferVisualBucket(item)
    if ((bucketCount.get(bucket) || 0) >= maxPerBucket) continue

    kept.push({ ...item, relevanceScore })
    bucketCount.set(bucket, (bucketCount.get(bucket) || 0) + 1)
  }

  if (kept.length < batchSize) {
    for (const { item, relevanceScore } of scored) {
      if (kept.length >= batchSize) break
      if (kept.some((k) => k.key === item.key)) continue
      kept.push({ ...item, relevanceScore })
    }
  }

  return kept
}

export function scoreItemForMood(item, mood) {
  const m = mood || 'neutral'
  let score = 0
  if (item.primaryMood === m) score += 14
  if (item.moodTags?.includes(m)) score += 8
  const hints = MOOD_SIGNALS[m]
  if (hints) {
    const text = itemTitleBlob(item).toLowerCase()
    for (const w of [...hints.strong, ...hints.weak]) {
      if (titleHasWord(text, w)) score += hints.strong.includes(w) ? 2 : 1
    }
  }
  score += durationQuality(item)
  if (m === 'melancholy' && (item.style === 'emotional' || item.style === 'emotional-urban')) {
    score += 4
  }
  if (m === 'healing' && /calm|peace|gentle|comfort|warm/.test(itemTitleBlob(item))) {
    score += 3
  }
  if (m === 'hopeful' && /hope|bright|dawn|rise/.test(itemTitleBlob(item))) {
    score += 3
  }
  if (m !== item.primaryMood && item.primaryMood && m !== 'neutral') {
    score -= 5
  }
  return score
}

/**
 * 去重：保留情绪区分度更高、标题更独特的一条
 */
export function dedupeSimilarItems(items, threshold = 0.5) {
  const kept = []
  for (const item of items) {
    const dup = kept.find((k) => areItemsSimilar(k, item, threshold))
    if (!dup) {
      kept.push(item)
      continue
    }
    if (uniquenessScore(item) > uniquenessScore(dup)) {
      const i = kept.indexOf(dup)
      kept[i] = item
    }
  }
  return kept
}

/**
 * 同一搜索词内再按标题相似度限量（不同 query 各自限额，不全局只有 6 条）
 */
export function capSimilarWithinQuery(items, maxPerQuery = 4) {
  const byQuery = new Map()
  for (const item of items) {
    const key = (item.query || 'unknown').toLowerCase().trim()
    if (!byQuery.has(key)) byQuery.set(key, [])
    byQuery.get(key).push(item)
  }

  const out = []
  for (const group of byQuery.values()) {
    const sorted = [...group].sort((a, b) => uniquenessScore(b) - uniquenessScore(a))
    const kept = []
    for (const item of sorted) {
      if (kept.length >= maxPerQuery) break
      if (kept.some((k) => areItemsSimilar(k, item, 0.55))) continue
      kept.push(item)
    }
    out.push(...kept)
  }
  return out
}

/**
 * 按情绪相关度排序，并保证列表内彼此不太相似（用于展示）
 */
export function rankStockForMood(items, mood, options = {}) {
  const {
    similarityThreshold = Number(options.similarityThreshold ?? 0.4),
    maxPerBucket = Number(options.maxPerBucket ?? 2),
    maxPerQuery = Number(options.maxPerQuery ?? 2),
  } = options

  const { items: unique, buckets } = dedupeStockLibrary(items, {
    similarityThreshold,
    maxPerBucket,
    maxPerQuery,
  })

  const ranked = unique
    .map((item) => ({
      item,
      moodScore: scoreItemForMood(item, mood),
    }))
    .sort(
      (a, b) =>
        b.moodScore - a.moodScore ||
        String(a.item.id).localeCompare(String(b.item.id), undefined, {
          numeric: true,
        }),
    )

  const suggestedStockId = ranked[0]?.item?.id ?? null

  const list = ranked.map(({ item, moodScore }) => ({
    ...item,
    moodScore,
    recommended: item.id === suggestedStockId && moodScore > 0,
  }))

  return {
    items: list,
    suggestedStockId,
    stats: {
      input: items.length,
      unique: unique.length,
      buckets,
      displayed: list.length,
    },
  }
}

/** 物理精简 manifest：去掉高度相似条目 */
export function curateManifestItems(items, options = {}) {
  const { items: unique, removed, buckets } = dedupeStockLibrary(items, options)
  return { items: unique, removed, enriched: unique, buckets }
}
