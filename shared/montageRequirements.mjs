import { TARGET_DURATION_SEC, XFADE_SEC } from './videoDimensions.mjs'

/**
 * 多段拼接时转场会重叠；在素材总长有限时自动缩短有效转场，避免「加起来够 30 秒仍提示不足」。
 * @param {number} clipCount
 * @param {number} totalSec 已选素材总时长（秒）
 */
export function computeMontageRequirements(clipCount, totalSec) {
  const n = Math.max(0, clipCount)
  const total = Math.max(0, Number(totalSec) || 0)

  if (n === 0) {
    return {
      clipCount: 0,
      totalSec: total,
      targetSec: TARGET_DURATION_SEC,
      xfadeSec: 0,
      requiredSec: TARGET_DURATION_SEC,
      sufficient: false,
      message: '请选择至少一段视频',
    }
  }

  const xfadeCap = n > 1 ? XFADE_SEC : 0
  let xfadeSec = xfadeCap
  if (n > 1) {
    if (total > TARGET_DURATION_SEC) {
      xfadeSec = Math.min(xfadeCap, (total - TARGET_DURATION_SEC) / (n - 1))
    } else {
      xfadeSec = 0
    }
  }

  const requiredSec = TARGET_DURATION_SEC + (n - 1) * xfadeSec
  const sufficient = total >= TARGET_DURATION_SEC - 0.35

  let message
  if (!sufficient) {
    const lack = Math.max(0, TARGET_DURATION_SEC - total)
    message = `成片需要约 ${TARGET_DURATION_SEC} 秒画面，当前合计约 ${total.toFixed(1)} 秒，还差约 ${lack.toFixed(1)} 秒，请再选几段视频`
  } else if (n > 1 && xfadeSec < xfadeCap - 0.05) {
    message = `已选 ${n} 段 · 合计约 ${total.toFixed(1)} 秒（转场已按素材自动缩短，可生成）`
  } else if (total > requiredSec + 2) {
    message = `已选 ${n} 段，成片 ${TARGET_DURATION_SEC} 秒，每段都会用到（取中间片段拼接）`
  } else {
    message = `已选 ${n} 段，时长已够，可以生成`
  }

  return {
    clipCount: n,
    totalSec: total,
    targetSec: TARGET_DURATION_SEC,
    xfadeSec,
    requiredSec,
    sufficient,
    message,
  }
}
