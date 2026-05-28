/**
 * 根据口播文案生成 Pexels/Pixabay 英文检索词（竖屏情感 B-roll，贴近具体画面）
 */
const API_URL =
  'https://dashscope.aliyuncs.com/api/v1/services/aigc/text-generation/generation'

/** 中文口播常见意象 → 英文检索词（AI 失败时的补充） */
const CN_VISUAL_HINTS = [
  [/雨|下雨|雨天|淋雨/, ['rain', 'rainy', 'wet pavement']],
  [/夜|深夜|夜晚|午夜/, ['night', 'night city', 'streetlight']],
  [/窗|窗户|窗边/, ['window', 'rain on window']],
  [/海|海边|大海|浪/, ['ocean', 'sea waves', 'beach']],
  [/城市|街头|街景|霓虹/, ['city night', 'urban street', 'neon']],
  [/背影|离去|离开|走远/, ['walking away', 'silhouette', 'back view']],
  [/孤独|寂寞|一个人/, ['lonely', 'alone', 'empty street']],
  [/日落|黄昏|夕阳/, ['sunset', 'golden hour', 'dusk']],
  [/日出|清晨|黎明/, ['sunrise', 'dawn', 'morning light']],
  [/雪|下雪/, ['snow', 'snowfall', 'winter']],
  [/咖啡|咖啡馆/, ['coffee shop', 'cafe window']],
  [/地铁|列车|站台/, ['subway', 'train station', 'metro']],
  [/花|花开/, ['flowers', 'blossom']],
  [/山|森林|自然/, ['mountain', 'forest', 'nature']],
  [/泪|哭|悲伤/, ['sad', 'tears', 'melancholy']],
  [/希望|光|温暖/, ['hopeful', 'warm light', 'bright sky']],
]

export function extractChineseVisualHints(quote) {
  const text = String(quote || '')
  const out = []
  for (const [re, words] of CN_VISUAL_HINTS) {
    if (re.test(text)) out.push(...words)
  }
  return out
}

function tokenizeKeywordText(text) {
  return (text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/[\s-]+/)
    .filter((w) => w.length > 2)
}

export function buildKeywordSet({ scenes = [], queries = [], quote = '' }) {
  const set = new Set()
  for (const s of scenes) {
    for (const w of tokenizeKeywordText(s)) set.add(w)
    const phrase = String(s).toLowerCase().trim()
    if (phrase.length > 4) set.add(phrase)
  }
  for (const q of queries) {
    for (const w of tokenizeKeywordText(q)) set.add(w)
  }
  for (const w of extractChineseVisualHints(quote)) {
    set.add(w.toLowerCase())
  }
  return set
}

function normalizeStockQuery(q) {
  let s = String(q || '')
    .trim()
    .replace(/\s+/g, ' ')
  if (s.length < 4) return ''
  if (!/\b(vertical|portrait)\b/i.test(s)) s += ' vertical'
  return s
}

function parseAiSearchJson(text) {
  const m = text.match(/\{[\s\S]*\}/)
  if (!m) return { scenes: [], queries: [] }
  try {
    const parsed = JSON.parse(m[0])
    const scenes = (parsed.scenes || parsed.visuals || [])
      .map((x) => String(x).trim())
      .filter((x) => x.length > 2)
    const queries = (parsed.queries || [])
      .map((x) => normalizeStockQuery(x))
      .filter(Boolean)
    return { scenes: scenes.slice(0, 6), queries: queries.slice(0, 6) }
  } catch {
    return { scenes: [], queries: [] }
  }
}

export function finalizeSearchPlan({ scenes, queries, quote, mood }) {
  const mergedQueries = [...queries]
  for (const scene of scenes) {
    const base = normalizeStockQuery(`${scene} cinematic emotional`)
    if (base && !mergedQueries.includes(base)) mergedQueries.push(base)
    const alt = normalizeStockQuery(`${scene} b-roll mood`)
    if (alt && !mergedQueries.includes(alt)) mergedQueries.push(alt)
  }

  const keywords = buildKeywordSet({ scenes, queries: mergedQueries, quote })

  return {
    queries: mergedQueries.slice(0, 8),
    keywords: [...keywords],
    scenes,
  }
}

/**
 * @returns {Promise<{ queries: string[], keywords: string[], scenes: string[] }>}
 */
export async function generateStockSearchPlan(apiKey, model, quote, mood) {
  if (!apiKey?.trim()) return { queries: [], keywords: [], scenes: [] }

  const body = {
    model: model?.trim() || 'qwen-plus',
    input: {
      messages: [
        {
          role: 'system',
          content: `You output JSON only. Read a Chinese emotional voiceover script and plan stock B-roll search for Pexels/Pixabay.

Return:
- "scenes": 4-6 short English visual phrases (2-5 words each) that literally match what the script evokes (objects, weather, place, action). Examples: "rain on window", "empty subway platform", "woman walking away at night", "coffee cup on table".
- "queries": 4-6 English search strings (5-10 words), each MUST include one scene idea + mood + end with "vertical" or "portrait".

Rules:
- Tie scenes to the script imagery, not generic mood-only clips.
- No talking-head interview, no wedding, no vlog selfie, no text on screen.
- mood hint: ${mood || 'neutral'}
- Prefer concrete nouns: rain, window, street, ocean, train, silhouette, sunset, moon, traffic, flowers.`,
        },
        {
          role: 'user',
          content: `Script:\n${quote.slice(0, 500)}\n\nReturn JSON only: {"scenes":["..."],"queries":["..."]}`,
        },
      ],
    },
    parameters: { result_format: 'message', temperature: 0.55 },
  }

  const res = await fetch(API_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey.trim()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(12000),
  })

  const json = await res.json()
  if (!res.ok) {
    throw new Error(json?.message || json?.code || `DashScope ${res.status}`)
  }

  const text = json?.output?.choices?.[0]?.message?.content || ''
  const { scenes, queries } = parseAiSearchJson(text)
  return finalizeSearchPlan({ scenes, queries, quote, mood })
}

/** @deprecated 使用 generateStockSearchPlan */
export async function generateStockSearchQueries(apiKey, model, quote, mood) {
  const plan = await generateStockSearchPlan(apiKey, model, quote, mood)
  return plan.queries
}
