/** 横版（默认） */
export const SUBTITLE_LAYOUT_HORIZONTAL = 'horizontal'

/** 竖版（右缘竖排） */
export const SUBTITLE_LAYOUT_VERTICAL = 'vertical'

export const DEFAULT_SUBTITLE_LAYOUT = SUBTITLE_LAYOUT_HORIZONTAL

/** 手输文案默认横版 */
export const MANUAL_QUOTE_SUBTITLE_STYLE = SUBTITLE_LAYOUT_HORIZONTAL

export const SUBTITLE_LAYOUTS = [
  { id: SUBTITLE_LAYOUT_HORIZONTAL, label: '横版字幕' },
  { id: SUBTITLE_LAYOUT_VERTICAL, label: '竖版字幕' },
]

const LEGACY_TO_LAYOUT = {
  'vertical-poetry': SUBTITLE_LAYOUT_VERTICAL,
  'growth-bottom-quote': SUBTITLE_LAYOUT_HORIZONTAL,
  'intimacy-glass-bar': SUBTITLE_LAYOUT_HORIZONTAL,
  'healing-center-soft': SUBTITLE_LAYOUT_HORIZONTAL,
  'reality-center-bold': SUBTITLE_LAYOUT_HORIZONTAL,
  horizontal: SUBTITLE_LAYOUT_HORIZONTAL,
  vertical: SUBTITLE_LAYOUT_VERTICAL,
}

export function normalizeSubtitleStyleId(raw) {
  const id = String(raw || '').trim()
  if (LEGACY_TO_LAYOUT[id]) return LEGACY_TO_LAYOUT[id]
  return id === SUBTITLE_LAYOUT_VERTICAL ? SUBTITLE_LAYOUT_VERTICAL : SUBTITLE_LAYOUT_HORIZONTAL
}

export function getSubtitleStyleMeta(styleId) {
  const id = normalizeSubtitleStyleId(styleId)
  return SUBTITLE_LAYOUTS.find((s) => s.id === id) ?? SUBTITLE_LAYOUTS[0]
}

/** 与文案类型解耦；默认横版 */
export function getSubtitleStyleForCategoryId(_categoryId) {
  return DEFAULT_SUBTITLE_LAYOUT
}

export function isVerticalSubtitleStyle(styleId) {
  return normalizeSubtitleStyleId(styleId) === SUBTITLE_LAYOUT_VERTICAL
}
