import { synthesizeDoubaoTtsMp3 } from './doubaoTts.mjs'
import { isVolcTtsConfigured } from './volcTtsAuth.mjs'
import {
  isCosyVoiceResource,
  isDashscopeTtsConfigured,
  synthesizeAliyunCosyVoiceMp3,
} from './aliyunCosyVoiceTts.mjs'
import {
  readLocalVoicePreview,
  VOICE_PREVIEW_TEXT,
} from './voicePreviewLibrary.mjs'

export { VOICE_PREVIEW_TEXT }

const cache = new Map()
const CACHE_TTL_MS = 60 * 60 * 1000

function cacheKey(resourceId, speaker) {
  return `${resourceId}::${speaker}`
}

/**
 * 试听：优先读 server/data/voice-previews/ 预生成 MP3；缺失时再调 TTS（豆包 / 阿里云）
 */
export async function synthesizeVoicePreview({ apiKey, appId, accessKey, resourceId, speaker }) {
  const local = readLocalVoicePreview({ resourceId, speaker })
  if (local) {
    return { audio: local.audio, cached: true, source: 'local' }
  }

  const key = cacheKey(resourceId, speaker)
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
    return { audio: hit.buffer, cached: true, source: 'memory' }
  }

  let audio
  let source

  if (isCosyVoiceResource(resourceId)) {
    if (!isDashscopeTtsConfigured()) {
      throw new Error(
        '该音色暂无本地试听，且未配置 DASHSCOPE_API_KEY。请配置后执行 npm run generate-voice-previews',
      )
    }
    const result = await synthesizeAliyunCosyVoiceMp3({
      resourceId,
      speaker,
      text: VOICE_PREVIEW_TEXT,
    })
    audio = result.audio
    source = result.source || 'dashscope'
  } else {
    if (!isVolcTtsConfigured()) {
      throw new Error(
        '该音色暂无本地试听，且未配置豆包 TTS（VOLC_TTS_APP_ID + VOLC_TTS_ACCESS_TOKEN）。请执行 npm run generate-voice-previews',
      )
    }
    audio = await synthesizeDoubaoTtsMp3({
      apiKey,
      appId,
      accessKey,
      resourceId,
      speaker,
      text: VOICE_PREVIEW_TEXT,
    })
    source = 'doubao'
  }

  cache.set(key, { buffer: audio, at: Date.now() })
  return { audio, cached: false, source }
}
