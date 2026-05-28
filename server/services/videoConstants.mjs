/** 成片固定时长（秒） */
export const TARGET_DURATION_SEC = 30

/** 多段素材之间的交叉淡化时长 */
export const XFADE_SEC = Number(process.env.VIDEO_XFADE_SEC) || 1.2

/** 30 秒口播目标字数（汉字，不含空白） */
export const QUOTE_CHAR_MIN = Number(process.env.QUOTE_CHAR_MIN) || 75
export const QUOTE_CHAR_MAX = Number(process.env.QUOTE_CHAR_MAX) || 100

export function countQuoteChars(text) {
  return String(text || '').replace(/\s/g, '').length
}

export function quoteLengthStatus(text) {
  const n = countQuoteChars(text)
  if (n < QUOTE_CHAR_MIN) return { n, level: 'short', message: `偏短（建议 ${QUOTE_CHAR_MIN}–${QUOTE_CHAR_MAX} 字）` }
  if (n > QUOTE_CHAR_MAX) return { n, level: 'long', message: `偏长（建议 ${QUOTE_CHAR_MIN}–${QUOTE_CHAR_MAX} 字）` }
  return { n, level: 'ok', message: '时长适中' }
}
