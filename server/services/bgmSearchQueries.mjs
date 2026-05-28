/**
 * 根据口播文案生成 Openverse 音乐英文检索词
 */
const API_URL =
  'https://dashscope.aliyuncs.com/api/v1/services/aigc/text-generation/generation'

const MOOD_BGM_POOL = {
  melancholy: [
    'piano emotional cinematic instrumental',
    'melancholy ambient piano no vocals',
    'sad cinematic strings instrumental',
    'rain mood piano documentary instrumental',
  ],
  healing: [
    'warm piano healing ambient instrumental',
    'gentle acoustic emotional instrumental',
    'soft hope piano cinematic',
  ],
  hopeful: [
    'hopeful piano cinematic uplifting instrumental',
    'bright ambient inspirational no vocals',
  ],
  neutral: [
    'cinematic emotional piano instrumental',
    'ambient mood documentary background music',
  ],
}

export async function generateBgmSearchQueries(apiKey, model, quote, mood) {
  if (!apiKey?.trim()) return []

  const body = {
    model: model?.trim() || 'qwen-plus',
    input: {
      messages: [
        {
          role: 'system',
          content: `You output JSON only. Given a Chinese emotional voiceover script, produce 4 short English queries to find background music on Openverse (instrumental, cinematic, no vocals).
Rules:
- Calm / emotional / vlog mood; no lyrics, no EDM drop, no comedy.
- Each query 3-6 English words, include "instrumental" or "cinematic" or "piano".
- mood hint: ${mood || 'neutral'}`,
        },
        {
          role: 'user',
          content: `Script:\n${quote.slice(0, 400)}\n\nReturn JSON: {"queries":["...","...","...","..."]}`,
        },
      ],
    },
    parameters: { result_format: 'message', temperature: 0.55 },
  }

  try {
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
    const m = text.match(/\{[\s\S]*\}/)
    if (!m) return []

    const parsed = JSON.parse(m[0])
    if (Array.isArray(parsed?.queries) && parsed.queries.length) {
      return parsed.queries.map((q) => String(q).trim()).filter(Boolean).slice(0, 4)
    }
  } catch {
    /* fallback */
  }

  const pool = MOOD_BGM_POOL[mood] || MOOD_BGM_POOL.neutral
  return [...pool]
}
