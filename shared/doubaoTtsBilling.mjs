/** 走豆包 TTS 时需计费的预设本地音色（与 localVoiceConstants / voiceCatalog 一致） */
export const LOCAL_PRESET_SPEAKER_IDS = new Set([
  'zh_female_jitangnv_uranus_bigtts',
  'zh_male_shenyeboke_moon_bigtts',
])

export function countQuoteChars(text) {
  return String(text || '').replace(/\s/g, '').length
}

/**
 * 豆包 TTS 积分：字数 × 0.003，向上取整到 1 位小数
 * @param {number} charCount
 * @returns {number}
 */
export function computeDoubaoTtsPointsCost(charCount) {
  const n = Number(charCount) || 0
  if (n <= 0) return 0
  const raw = n * 0.003
  return Math.ceil(raw * 10) / 10
}

/**
 * 本次成片是否会调用豆包 TTS（需扣积分）
 * @param {{ isLocalLibraryQuote: boolean, speaker: string }} params
 */
export function requiresDoubaoTtsBilling({ isLocalLibraryQuote, speaker }) {
  if (!speaker) return false
  if (!isLocalLibraryQuote) return true
  return !LOCAL_PRESET_SPEAKER_IDS.has(speaker)
}
