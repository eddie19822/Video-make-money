/** 从素材元数据解析有效时长（秒）；0 / 无效视为未提供 */
export function resolveClipDurationSec(meta, fallback = 8) {
  const a = Number(meta?.durationSec)
  if (Number.isFinite(a) && a > 0) return a
  const b = Number(meta?.duration)
  if (Number.isFinite(b) && b > 0) return b
  return fallback
}
