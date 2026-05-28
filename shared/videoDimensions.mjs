function envNumber(key, fallback) {
  const raw =
    typeof process !== 'undefined' && process.env ? process.env[key] : undefined
  const n = Number(raw)
  return Number.isFinite(n) && n > 0 ? n : fallback
}

/** 竖屏成片分辨率（720P） */
export const VIDEO_WIDTH = envNumber('VIDEO_WIDTH', 720)
export const VIDEO_HEIGHT = envNumber('VIDEO_HEIGHT', 1280)
export const TARGET_DURATION_SEC = 30
export const XFADE_SEC = envNumber('VIDEO_XFADE_SEC', 1.2)
