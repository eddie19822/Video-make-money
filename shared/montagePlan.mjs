import { TARGET_DURATION_SEC, XFADE_SEC } from './videoDimensions.mjs'
import { resolveClipDurationSec } from './clipDuration.mjs'
import { computeMontageRequirements } from './montageRequirements.mjs'

export { TARGET_DURATION_SEC, XFADE_SEC }

function normalizeDurationSec(sec) {
  const n = Number(sec)
  if (!Number.isFinite(n) || n <= 0) return 0.5
  return n
}

/** 多段时单段至少露出这么久，避免被 1.2s 转场完全盖住 */
function minUsePerClip(n, requiredSource) {
  if (n <= 1) return requiredSource
  const fair = requiredSource / n
  return Math.min(5, Math.max(2, fair - XFADE_SEC * 0.35))
}

/**
 * 将 requiredSource 秒素材用量分配到各段（保证每段选中素材都会用到）
 */
function allocateSourceTime(segments, requiredSource) {
  const n = segments.length
  const minEach = minUsePerClip(n, requiredSource)

  for (const s of segments) {
    s.use = 0
  }

  let remaining = requiredSource
  const base = requiredSource / n
  for (const s of segments) {
    const alloc = Math.min(s.durationSec, base, remaining)
    s.use += alloc
    remaining -= alloc
  }

  for (let guard = 0; guard < n * 16 && remaining > 0.01; guard++) {
    const pool = segments.filter((s) => s.use < s.durationSec - 0.05)
    if (!pool.length) break
    const share = remaining / pool.length
    for (const s of pool) {
      const add = Math.min(share, s.durationSec - s.use)
      s.use += add
      remaining -= add
    }
  }

  for (let pass = 0; pass < n * 2; pass++) {
    const needy = segments.filter(
      (s) => s.use + 0.01 < minEach && s.use < s.durationSec - 0.05,
    )
    if (!needy.length) break
    for (const s of needy) {
      const need = Math.min(minEach, s.durationSec) - s.use
      const donors = segments
        .filter((d) => d !== s && d.use > minEach + 0.05)
        .sort((a, b) => b.use - a.use)
      for (const d of donors) {
        if (need <= 0.01) break
        const give = Math.min(need, d.use - minEach)
        if (give <= 0) continue
        d.use -= give
        s.use += give
      }
    }
  }

  let used = segments.reduce((s, x) => s + x.use, 0)
  if (used + 0.2 < requiredSource) {
    let leftover = requiredSource - used
    const pool = segments.filter((s) => s.use < s.durationSec - 0.05)
    for (const s of pool) {
      if (leftover <= 0.01) break
      const add = Math.min(leftover, s.durationSec - s.use)
      s.use += add
      leftover -= add
    }
    used = segments.reduce((s, x) => s + x.use, 0)
  }

  if (used + 0.35 < requiredSource) {
    throw new Error(
      `素材实际可裁切时长不足（约 ${used.toFixed(1)} 秒，需要约 ${requiredSource.toFixed(1)} 秒）。请减少段数或换更长的视频。`,
    )
  }

  return segments
}

export function planMontage(clips) {
  const n = clips.length
  if (n === 0) throw new Error('请至少选择一段视频素材')

  const segments = clips.map((c) => ({
    path: c.path,
    durationSec: normalizeDurationSec(resolveClipDurationSec(c, 0.5)),
    use: 0,
  }))
  const total = segments.reduce((s, c) => s + c.durationSec, 0)
  const req = computeMontageRequirements(n, total)

  if (!req.sufficient) {
    throw new Error(req.message)
  }

  const requiredSource = req.requiredSec
  const xfade = req.xfadeSec

  allocateSourceTime(segments, requiredSource)

  const plan = segments.map((s, index) => {
    const maxSeg = Math.max(0.35, s.durationSec)
    const segmentLen = Math.min(maxSeg, Math.max(0.35, s.use))
    const trimStart =
      s.durationSec > segmentLen
        ? Math.max(0, (s.durationSec - segmentLen) / 2)
        : 0
    const safeLen = Math.min(segmentLen, Math.max(0.35, s.durationSec - trimStart - 0.04))
    return { path: s.path, segmentLen: safeLen, trimStart, index }
  })

  return { plan, xfadeSec: xfade }
}

function prepChain(inputLabel, outLabel, trimStart, segmentLen, w, h) {
  return `[${inputLabel}]scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},fps=24,trim=start=${trimStart.toFixed(3)}:duration=${segmentLen.toFixed(3)},setpts=PTS-STARTPTS[${outLabel}]`
}

function xfadeDuration(prevLen, curLen, xfadeCap = XFADE_SEC) {
  if (prevLen <= 0 || curLen <= 0) return 0
  return Math.min(xfadeCap, prevLen * 0.5, curLen * 0.5)
}

/** 生成 montage 的 filter_complex 字符串（不含文件 IO） */
export function buildMontageFilterString(plan, w, h, options = {}) {
  const xfadeCap =
    options.xfadeSec != null && Number.isFinite(Number(options.xfadeSec))
      ? Number(options.xfadeSec)
      : XFADE_SEC
  const parts = []
  for (let i = 0; i < plan.length; i++) {
    parts.push(prepChain(`${i}:v`, `v${i}`, plan[i].trimStart, plan[i].segmentLen, w, h))
  }

  if (plan.length === 1) {
    return parts[0].replace('[v0]', '[outv]')
  }

  const useHardCut =
    xfadeCap < 0.08 || plan.length >= 8

  if (useHardCut) {
    const labels = plan.map((_, i) => `[v${i}]`).join('')
    parts.push(`${labels}concat=n=${plan.length}:v=1:a=0[outv]`)
    return parts.join(';')
  }

  let prev = 'v0'
  let timeline = plan[0].segmentLen
  for (let i = 1; i < plan.length; i++) {
    const fade = xfadeDuration(plan[i - 1].segmentLen, plan[i].segmentLen, xfadeCap)
    const out = i === plan.length - 1 ? 'outv' : `vx${i}`
    if (fade < 0.08) {
      parts.push(`[${prev}][v${i}]concat=n=2:v=1:a=0[${out}]`)
      timeline = timeline + plan[i].segmentLen
    } else {
      const offset = Math.max(0, timeline - fade)
      parts.push(
        `[${prev}][v${i}]xfade=transition=fade:duration=${fade.toFixed(3)}:offset=${offset.toFixed(3)}[${out}]`,
      )
      timeline = timeline + plan[i].segmentLen - fade
    }
    prev = out
  }
  return parts.join(';')
}
