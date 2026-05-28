import { normalizeSubtitleStyleId } from './subtitleStyles.mjs'
import { buildSubtitleOverlayExprs } from './subtitleMotion.mjs'

const PRESETS = {
  melancholy: {
    speed: 0.9,
    vignette: 'angle=PI/4:mode=forward',
    eq: 'brightness=-0.06:contrast=1.1:saturation=0.72',
    colorbalance: 'bs=0.06:rs=-0.03:gs=-0.02',
  },
  healing: {
    speed: 0.93,
    vignette: 'angle=PI/5:mode=forward',
    eq: 'brightness=-0.02:contrast=1.05:saturation=0.82',
    colorbalance: 'rs=0.08:bs=-0.05:gs=0.02',
  },
  hopeful: {
    speed: 0.95,
    vignette: 'angle=PI/6:mode=forward',
    eq: 'brightness=0.02:contrast=1.04:saturation=0.88',
    colorbalance: 'rs=0.05:gs=0.03',
  },
  neutral: {
    speed: 0.92,
    vignette: 'angle=PI/4:mode=forward',
    eq: 'brightness=-0.04:contrast=1.08:saturation=0.78',
    colorbalance: 'bs=-0.04:rs=0.04',
  },
}

export function normalizeMood(mood) {
  const m = String(mood || 'neutral')
    .trim()
    .toLowerCase()
  if (PRESETS[m]) return m
  if (/伤|悲|孤独|失落|melanchol|sad|lonely/.test(m)) return 'melancholy'
  if (/治愈|暖|温柔|heal|warm|comfort/.test(m)) return 'healing'
  if (/希望|励志|光|hope|bright/.test(m)) return 'hopeful'
  return 'neutral'
}

export function buildAtmosphereVideoFilter(w, h, mood) {
  const p = PRESETS[normalizeMood(mood)]
  const chain = [
    `scale=${w}:${h}:force_original_aspect_ratio=increase`,
    `crop=${w}:${h}`,
    'fps=24',
    `setpts=PTS/${p.speed}`,
    `vignette=${p.vignette}`,
    `eq=${p.eq}`,
    `colorbalance=${p.colorbalance}`,
  ]
  return `[0:v]${chain.join(',')}[v0]`
}

function overlayEnableExpr(start, end) {
  const s = Number(start).toFixed(4)
  const e = Number(end).toFixed(4)
  return `between(t\\,${s}\\,${e})`
}

export { getSubtitleOverlayPosition, computeSubtitleOverlayPx } from './subtitleMotion.mjs'

/**
 * @param {object} [options]
 * @param {boolean} [options.applyAtmosphere=true] 仅首批字幕应 true；分批后续 pass 必须 false
 * @param {boolean} [options.wasmSafeOverlay=false] 客户端 wasm：用静态坐标，避免表达式不兼容
 */
export function buildComposeFilterString(w, h, subtitleAssets, mood, subtitleStyleId, options = {}) {
  const { applyAtmosphere = true, wasmSafeOverlay = false } = options
  const styleId = normalizeSubtitleStyleId(subtitleStyleId)
  const parts = []
  let prev

  if (applyAtmosphere) {
    parts.push(buildAtmosphereVideoFilter(w, h, mood))
    prev = 'v0'
  } else {
    prev = '0:v'
  }

  for (let i = 0; i < subtitleAssets.length; i++) {
    const inputIdx = i + 1
    const cue = subtitleAssets[i]
    const branchLabel = `sub${i}`
    const midLabel = `vx${i + 1}`
    const { x, y } = buildSubtitleOverlayExprs(styleId, w, h, cue, { wasmSafe: wasmSafeOverlay })
    parts.push(`[${inputIdx}:v]format=rgba[${branchLabel}]`)
    parts.push(
      `[${prev}][${branchLabel}]overlay=x='${x}':y='${y}':enable='${overlayEnableExpr(cue.start, cue.end)}'[${midLabel}]`,
    )
    prev = midLabel
  }

  if (subtitleAssets.length === 0) {
    if (applyAtmosphere) {
      parts.push('[v0]format=yuv420p[outv]')
    } else {
      parts.push('[0:v]format=yuv420p[outv]')
    }
  } else {
    parts.push(`[${prev}]format=yuv420p[outv]`)
  }
  return parts.join(';')
}

/** 禁止 wasm 不支持的滤镜（曾导致 Invalid argument） */
export function assertWasmSafeFilterGraph(filter) {
  const forbidden = [/colorchannelmixer/i, /geq=.*alpha/i, /lutrgb/i]
  for (const re of forbidden) {
    if (re.test(filter)) {
      throw new Error(`字幕滤镜含不兼容节点：${re}`)
    }
  }
}
