/**
 * 根据口播文案情绪生成 Mureka 纯音乐 prompt（英文，便于模型理解风格）
 */
import { generateBgmSearchQueries } from './bgmSearchQueries.mjs'

const MOOD_INSTRUMENTAL = {
  melancholy:
    'melancholy emotional cinematic instrumental, slow piano and soft strings, intimate vlog mood, no vocals, no lyrics, 30 seconds',
  healing:
    'warm healing ambient instrumental, gentle piano, soft hope, calm emotional vlog, no vocals, no lyrics, 30 seconds',
  hopeful:
    'hopeful uplifting cinematic instrumental, light piano, emotional but bright, vlog background, no vocals, no lyrics, 30 seconds',
  neutral:
    'cinematic emotional piano instrumental, calm documentary mood, subtle atmosphere, no vocals, no lyrics, 30 seconds',
}

export async function buildMurekaInstrumentalPrompt(quote, mood) {
  const m = mood || 'neutral'
  const base = MOOD_INSTRUMENTAL[m] || MOOD_INSTRUMENTAL.neutral
  const snippet = String(quote || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)

  const apiKey = process.env.DASHSCOPE_API_KEY?.trim()
  if (apiKey) {
    try {
      const queries = await generateBgmSearchQueries(
        apiKey,
        process.env.DASHSCOPE_MODEL,
        quote,
        m,
      )
      const style = queries?.[0] || base
      return `${style}, instrumental only, no vocals, no lyrics, exactly 30 seconds, for Chinese emotional voiceover vlog. Context: ${snippet}`
    } catch {
      /* fallback */
    }
  }

  return `${base}, for Chinese emotional voiceover. Context mood from script: ${snippet}`
}
