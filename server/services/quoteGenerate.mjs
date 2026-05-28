import { getQuoteCategory, pickRandomLocalQuote } from './localQuoteLibrary.mjs'
import { generateCategoryQuote, generateCustomTopicQuote } from './dashscope.mjs'
import { getAtmospherePreset } from './videoAtmosphere.mjs'

/**
 * @param {{ exclude?: string, clickCount?: number, categoryId?: string, customTopic?: string }} options
 * clickCount：该类型/自定义主题下用户点击「AI 写文案」次数（第 1、2 次本地，第 3 次阿里云；自定义主题每次走阿里云）
 */
export async function generateQuoteForApp({
  exclude = '',
  clickCount = 0,
  categoryId = '',
  customTopic = '',
} = {}) {
  const topic = customTopic ? String(customTopic).trim() : ''

  if (topic) {
    const apiKey = process.env.DASHSCOPE_API_KEY?.trim()
    const model = process.env.DASHSCOPE_MODEL?.trim() || 'qwen-plus'
    if (!apiKey) {
      throw new Error('未配置 DASHSCOPE_API_KEY，自定义主题写文案需要阿里云 API Key')
    }
    const generated = await generateCustomTopicQuote(apiKey, model, topic)
    const label =
      topic.length > 24 ? `主题：${topic.slice(0, 24)}…` : `主题：${topic}`
    return {
      quote: generated.quote,
      mood: generated.mood,
      charCount: generated.charCount,
      quoteLength: generated.quoteLength,
      lengthInRange: generated.lengthInRange,
      source: 'dashscope',
      quoteId: null,
      quoteIndex: null,
      theme: topic,
      categoryId: null,
      categoryLabel: label,
      customTopic: topic,
      atmosphere: getAtmospherePreset(generated.mood),
    }
  }

  const count = Math.max(0, Number(clickCount) || 0)
  const catId = categoryId ? String(categoryId) : ''
  const category = catId ? getQuoteCategory(catId) : null
  const useAliyun = count > 0 && count % 3 === 0

  if (useAliyun && category) {
    const apiKey = process.env.DASHSCOPE_API_KEY?.trim()
    const model = process.env.DASHSCOPE_MODEL?.trim() || 'qwen-plus'
    if (apiKey) {
      try {
        const generated = await generateCategoryQuote(apiKey, model, category)
        return {
          quote: generated.quote,
          mood: generated.mood,
          charCount: generated.charCount,
          quoteLength: generated.quoteLength,
          lengthInRange: generated.lengthInRange,
          source: 'dashscope',
          quoteId: null,
          quoteIndex: null,
          theme: `${category.label}｜${category.tagline}`,
          categoryId: category.id,
          categoryLabel: category.label,
          atmosphere: getAtmospherePreset(generated.mood),
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e)
        console.warn('[quote] DashScope 分类生成失败，回退本地语录:', msg)
      }
    } else {
      console.warn('[quote] 未配置 DASHSCOPE_API_KEY，回退本地语录')
    }
  }

  const local = pickRandomLocalQuote({
    exclude,
    ...(catId ? { categoryId: catId } : {}),
  })
  return {
    ...local,
    atmosphere: getAtmospherePreset(local.mood),
  }
}
