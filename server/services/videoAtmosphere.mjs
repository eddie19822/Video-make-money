/** 画面氛围：慢镜、暗角、调色（ffmpeg 滤镜链） */

const PRESETS = {
  melancholy: {
    label: '伤感沉静',
    speed: 0.9,
    vignette: 'angle=PI/4:mode=forward',
    eq: 'brightness=-0.06:contrast=1.1:saturation=0.72',
    colorbalance: 'bs=0.06:rs=-0.03:gs=-0.02',
  },
  healing: {
    label: '治愈温暖',
    speed: 0.93,
    vignette: 'angle=PI/5:mode=forward',
    eq: 'brightness=-0.02:contrast=1.05:saturation=0.82',
    colorbalance: 'rs=0.08:bs=-0.05:gs=0.02',
  },
  hopeful: {
    label: '希望明亮',
    speed: 0.95,
    vignette: 'angle=PI/6:mode=forward',
    eq: 'brightness=0.02:contrast=1.04:saturation=0.88',
    colorbalance: 'rs=0.05:gs=0.03',
  },
  neutral: {
    label: '电影感',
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

export function getAtmospherePreset(mood) {
  const key = normalizeMood(mood)
  return { key, ...PRESETS[key] }
}

/**
 * 背景视频基础滤镜（接在 [0:v] 后，输出 [v0]）
 */
export function buildAtmosphereVideoFilter(w, h, mood) {
  const p = getAtmospherePreset(mood)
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
