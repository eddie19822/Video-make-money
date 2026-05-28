import { summarizeClipSelection } from './clipSelection.mjs'

/** 按 useCount 降序（同分按 id） */
export function sortByUseCountDesc(items, getId = (item) => item.id) {
  return [...items].sort((a, b) => {
    const diff = (b.useCount ?? 0) - (a.useCount ?? 0)
    if (diff !== 0) return diff
    return String(getId(a)).localeCompare(String(getId(b)), undefined, { numeric: true })
  })
}

/**
 * 默认画面：从使用次数最高的本地库视频起贪心选段，直到够 30 秒成片。
 * @param {Array<{ id: string, duration?: number, durationSec?: number, useCount?: number }>} stockVideos
 * @returns {{ type: 'stock', id: string }[]}
 */
export function pickDefaultStockClips(stockVideos) {
  const sorted = sortByUseCountDesc(stockVideos)
  const picked = []
  const durations = []

  for (const v of sorted) {
    const durationSec = Number(v.durationSec ?? v.duration ?? 0)
    if (!Number.isFinite(durationSec) || durationSec <= 0) continue
    picked.push({ type: 'stock', id: v.id })
    durations.push({ durationSec })
    if (summarizeClipSelection(durations).sufficient) break
  }

  if (!picked.length && sorted[0]?.id) {
    picked.push({ type: 'stock', id: sorted[0].id })
  }
  return picked
}

/** 默认配乐：库内 useCount 最高的一条（不含「无配乐」） */
export function pickDefaultBgmId(bgmTracks) {
  const sorted = sortByUseCountDesc(
    (bgmTracks || []).filter((t) => t.id && t.id !== 'none'),
    (t) => t.id,
  )
  return sorted[0]?.id ?? 'none'
}
