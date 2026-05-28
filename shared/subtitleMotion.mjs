import { normalizeSubtitleStyleId, isVerticalSubtitleStyle } from './subtitleStyles.mjs'
import { stripSubtitlePunctuation } from './subtitleText.mjs'

/** @typedef {{ start: number, end: number, text: string }} TimedCue */

/** 横版逐字分步上限（wasm 内存） */
export const SUBTITLE_OVERLAY_BUDGET = 20

const HORIZONTAL = {
  maxChars: 12,
  maxStepsPerCue: 3,
  yRatio: 0.38,
}

const VERTICAL = {
  yRatio: 0.48,
}

function layoutMetrics(w) {
  const scale = w / 1080
  return {
    marginBottom: Math.round(175 * scale),
    marginRight: Math.round(72 * scale),
  }
}

function fmt(n) {
  return Number(n).toFixed(4)
}

function plainCueText(cue) {
  return stripSubtitlePunctuation(cue.text) || cue.text
}

function expandTypewriterCue(cue, cfg) {
  const plain = plainCueText(cue)
  const chars = [...plain]
  const dur = Math.max(0.05, cue.end - cue.start)

  if (chars.length <= 1) {
    return [{ ...cue, text: plain }]
  }

  const maxSteps = Math.min(cfg.maxStepsPerCue, chars.length)
  const chunk = Math.ceil(chars.length / maxSteps)
  const out = []

  for (let step = 0; step < maxSteps; step++) {
    const endIdx = step === maxSteps - 1 ? chars.length : Math.min(chars.length, (step + 1) * chunk)
    const start = cue.start + (dur * step) / maxSteps
    const end = step === maxSteps - 1 ? cue.end : cue.start + (dur * (step + 1)) / maxSteps
    out.push({
      start,
      end: Math.max(start + 0.04, end),
      text: plain.slice(0, endIdx),
    })
  }
  return out
}

/**
 * 仅横版：逐字分步；竖版不展开
 */
export function expandTimedCuesForMotion(cues, styleId) {
  const id = normalizeSubtitleStyleId(styleId)
  if (isVerticalSubtitleStyle(id)) {
    return { cues, typewriterFallback: false, overlayCount: cues.length }
  }

  let expanded = []
  for (const cue of cues) {
    const plain = plainCueText(cue)
    const charCount = [...plain].length
    if (charCount > HORIZONTAL.maxChars) {
      expanded.push({ ...cue, text: plain })
      continue
    }
    expanded.push(...expandTypewriterCue(cue, HORIZONTAL))
  }

  if (expanded.length > SUBTITLE_OVERLAY_BUDGET) {
    return {
      cues: cues.map((cue) => ({ ...cue, text: plainCueText(cue) })),
      typewriterFallback: true,
      overlayCount: cues.length,
    }
  }
  return { cues: expanded, typewriterFallback: false, overlayCount: expanded.length }
}

export function buildSubtitleOverlayExprs(styleId, w, h, _cue, opts = {}) {
  const id = normalizeSubtitleStyleId(styleId)
  const { marginBottom, marginRight } = layoutMetrics(w)

  if (isVerticalSubtitleStyle(id)) {
    return {
      x: `W-w-${marginRight}`,
      y: `(H-h)*${VERTICAL.yRatio}`,
    }
  }

  return {
    x: '(W-w)/2',
    y: `(H-h)*${HORIZONTAL.yRatio}`,
  }
}

export function getSubtitleOverlayPosition(styleId, w, h) {
  const { x, y } = buildSubtitleOverlayExprs(styleId, w, h, { start: 0, end: 1, text: '' })
  return { x, y }
}

export function computeSubtitleOverlayPx(styleId, w, h, subW, subH) {
  const id = normalizeSubtitleStyleId(styleId)
  const { marginBottom, marginRight } = layoutMetrics(w)

  if (isVerticalSubtitleStyle(id)) {
    return {
      left: Math.max(0, w - subW - marginRight),
      top: Math.round((h - subH) * VERTICAL.yRatio),
    }
  }

  return {
    left: Math.round((w - subW) / 2),
    top: Math.round((h - subH) * HORIZONTAL.yRatio),
  }
}
