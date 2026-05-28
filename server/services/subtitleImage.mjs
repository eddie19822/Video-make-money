import sharp from 'sharp'
import { VIDEO_WIDTH } from '../../shared/videoDimensions.mjs'
import {
  normalizeSubtitleStyleId,
  isVerticalSubtitleStyle,
} from '../../shared/subtitleStyles.mjs'
import { stripSubtitlePunctuation } from '../../shared/subtitleText.mjs'
import { expandTimedCuesForMotion } from '../../shared/subtitleMotion.mjs'

function escapeXml(s) {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function scalePx(base) {
  return Math.round(base * (VIDEO_WIDTH / 1080))
}

function emptyPng() {
  return sharp({
    create: { width: 1, height: 1, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .png()
    .toBuffer()
}

const FONT_SERIF =
  'Noto Serif CJK SC, Source Han Serif SC, Songti SC, STSong, SimSun, serif'
const FONT_ROUND =
  'PingFang SC, Hiragino Sans GB, Microsoft YaHei, Noto Sans SC, sans-serif'

const SUBTITLE_PNG_MAX_WIDTH = 560

/** 横版：留白慢绽 */
const HORIZONTAL_CONFIG = {
  maxChars: 12,
  maxLines: 2,
  fontFamily: FONT_ROUND,
  fontSize: scalePx(44),
  fontWeight: 300,
  lineHeight: scalePx(54),
  fill: '#F4FBF8',
  padX: scalePx(20),
  padY: scalePx(12),
  outline: { color: '#000000', radius: scalePx(1.8) },
  letterSpacing: 1.5,
}

/** 竖版：右缘竖排诗意（最初样式） */
const VERTICAL_CONFIG = {
  fontFamily: FONT_SERIF,
  fontSize: scalePx(46),
  fontWeight: 500,
  lineHeight: scalePx(54),
  fill: '#F2EDE6',
  padX: scalePx(14),
  padY: scalePx(14),
  outline: { color: '#000000', radius: scalePx(2) },
  shadow: { blur: 4, opacity: 0.35, dy: 2 },
  letterSpacing: 2,
}

function outlineFilterDef(id, color, radius) {
  return `
    <filter id="${id}" x="-45%" y="-45%" width="190%" height="190%">
      <feMorphology in="SourceAlpha" operator="dilate" radius="${radius}" result="dilated"/>
      <feFlood flood-color="${color}" result="flood"/>
      <feComposite in="flood" in2="dilated" operator="in" result="outline"/>
      <feMerge>
        <feMergeNode in="outline"/>
        <feMergeNode in="SourceGraphic"/>
      </feMerge>
    </filter>`
}

function shadowFilterDef(id, blur, opacity, dy = 3) {
  return `
    <filter id="${id}" x="-40%" y="-40%" width="180%" height="180%">
      <feDropShadow dx="0" dy="${dy}" stdDeviation="${blur}" flood-color="#000" flood-opacity="${opacity}"/>
    </filter>`
}

function wrapLines(text, maxChars, maxLines) {
  const content = stripSubtitlePunctuation(text)
  if (!content) return []
  const lines = []
  let i = 0
  while (i < content.length && lines.length < maxLines) {
    lines.push(content.slice(i, i + maxChars))
    i += maxChars
  }
  if (i < content.length && lines.length) {
    const last = lines.length - 1
    const trimmed = lines[last]
    lines[last] =
      trimmed.length > 1 ? `${trimmed.slice(0, Math.max(1, trimmed.length - 1))}…` : '…'
  }
  return lines
}

function buildHorizontalSvg(lines, cfg) {
  const {
    fontFamily,
    fontSize,
    fontWeight,
    lineHeight,
    fill,
    letterSpacing,
    padX,
    padY,
    outline,
  } = cfg

  const maxLineLen = Math.max(...lines.map((l) => l.length), 1)
  const textW = Math.ceil(maxLineLen * fontSize * 0.96 + letterSpacing * maxLineLen)
  const textH = lines.length * lineHeight
  const width = textW + padX * 2
  const height = textH + padY * 2
  const cx = width / 2
  const startY = padY + fontSize

  const defs = outline ? [outlineFilterDef('outline', outline.color, outline.radius)] : []
  const filterAttr = outline ? ' filter="url(#outline)"' : ''

  const tspans = lines
    .map((line, i) => {
      const dy = i === 0 ? 0 : lineHeight
      return `<tspan x="${cx}" dy="${dy}">${escapeXml(line)}</tspan>`
    })
    .join('')

  return {
    width,
    height,
    svg: `<?xml version="1.0" encoding="UTF-8"?>
<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
  <defs>${defs.join('')}</defs>
  <text x="${cx}" y="${startY}" text-anchor="middle" font-family="${fontFamily}" font-size="${fontSize}" font-weight="${fontWeight}" letter-spacing="${letterSpacing}" fill="${fill}"${filterAttr}>${tspans}</text>
</svg>`,
  }
}

function buildVerticalSvg(text, cfg) {
  const plain = stripSubtitlePunctuation(text)
  const chars = [...plain]
  if (!chars.length) return null

  const {
    fontFamily,
    fontSize,
    fontWeight,
    lineHeight,
    fill,
    letterSpacing,
    padX,
    padY,
    outline,
    shadow,
  } = cfg

  const colW = fontSize + letterSpacing
  const width = colW + padX * 2
  const height = chars.length * lineHeight + padY * 2
  const x = width - padX - fontSize * 0.5
  const startY = padY + fontSize

  const defs = []
  if (outline) defs.push(outlineFilterDef('outline', outline.color, outline.radius))
  if (shadow) defs.push(shadowFilterDef('shadow', shadow.blur, shadow.opacity, shadow.dy ?? 2))
  const filterAttr = outline
    ? ' filter="url(#outline)"'
    : shadow
      ? ' filter="url(#shadow)"'
      : ''

  const tspans = chars
    .map((ch, i) => {
      const dy = i === 0 ? 0 : lineHeight
      return `<tspan x="${x}" dy="${dy}">${escapeXml(ch)}</tspan>`
    })
    .join('')

  return {
    width,
    height,
    svg: `<?xml version="1.0" encoding="UTF-8"?>
<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
  <defs>${defs.join('')}</defs>
  <text x="${x}" y="${startY}" text-anchor="middle" font-family="${fontFamily}" font-size="${fontSize}" font-weight="${fontWeight}" letter-spacing="${letterSpacing}" fill="${fill}"${filterAttr}>${tspans}</text>
</svg>`,
  }
}

async function pngFromSvg(svg, width) {
  let pipeline = sharp(Buffer.from(svg, 'utf8'))
  if (width > SUBTITLE_PNG_MAX_WIDTH) {
    pipeline = pipeline.resize(SUBTITLE_PNG_MAX_WIDTH)
  }
  return pipeline.png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer()
}

async function renderHorizontalPng(text) {
  const lines = wrapLines(text, HORIZONTAL_CONFIG.maxChars, HORIZONTAL_CONFIG.maxLines)
  if (!lines.length) return emptyPng()
  const { width, height, svg } = buildHorizontalSvg(lines, HORIZONTAL_CONFIG)
  return pngFromSvg(svg, width)
}

async function renderVerticalPng(text) {
  const built = buildVerticalSvg(text, VERTICAL_CONFIG)
  if (!built) return emptyPng()
  return pngFromSvg(built.svg, built.width)
}

export async function buildSubtitlePngForStyle(text, styleId) {
  if (isVerticalSubtitleStyle(styleId)) {
    return renderVerticalPng(text)
  }
  return renderHorizontalPng(text)
}

export async function buildVerticalSubtitlePng(text) {
  return renderVerticalPng(text)
}

export const buildCinematicSubtitlePng = buildVerticalSubtitlePng
export const buildArtisticSubtitlePng = buildVerticalSubtitlePng

async function mapWithConcurrency(items, limit, fn) {
  const results = new Array(items.length)
  let nextIndex = 0

  async function worker() {
    while (nextIndex < items.length) {
      const i = nextIndex++
      results[i] = await fn(items[i], i)
    }
  }

  const workers = Math.min(Math.max(1, limit), items.length)
  await Promise.all(Array.from({ length: workers }, () => worker()))
  return results
}

export async function buildTimedSubtitleAssets(
  timedCues,
  { concurrency = 4, styleId, alreadyExpanded = false } = {},
) {
  const normalizedStyle = normalizeSubtitleStyleId(styleId)
  const cues = alreadyExpanded
    ? timedCues
    : expandTimedCuesForMotion(timedCues, normalizedStyle).cues
  const limit = Math.min(Math.max(1, concurrency), 4)
  return mapWithConcurrency(cues, limit, async (cue, i) => {
    const filename = `sub-${String(i + 1).padStart(3, '0')}.png`
    const buffer = await buildSubtitlePngForStyle(cue.text, normalizedStyle)
    return { filename, buffer, start: cue.start, end: cue.end, text: cue.text }
  })
}

export async function buildTimedSubtitleAssetsWithMeta(timedCues, opts = {}) {
  const normalizedStyle = normalizeSubtitleStyleId(opts.styleId)
  const { cues, typewriterFallback, overlayCount } = expandTimedCuesForMotion(
    timedCues,
    normalizedStyle,
  )
  const assets = await buildTimedSubtitleAssets(cues, {
    ...opts,
    styleId: normalizedStyle,
    alreadyExpanded: true,
  })
  return { assets, typewriterFallback, overlayCount }
}

export { expandTimedCuesForMotion }
