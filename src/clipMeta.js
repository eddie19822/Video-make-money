import { resolveClipDurationSec } from '../shared/clipDuration.mjs'
import { summarizeClipSelection } from '../shared/clipSelection.mjs'
import { probeVideoUrlDuration } from './clientRender/probeClipDuration.mjs'
import {
  getOrFetchClipBytes,
  getCachedClipBytes,
  peekSessionClipBytes,
} from './clientRender/clipBytesCache.js'

/** 从已选条目构建合成用元数据（不含探测） */
export function buildClipMetaFromSelection({
  selectedClips,
  localClips,
  searchedVideos,
  stockVideos,
  mediaUrl,
}) {
  return selectedClips.map(({ type, id }) => {
    if (type === 'local') {
      const u = localClips.find((c) => c.id === id)
      return {
        type,
        id,
        durationSec: resolveClipDurationSec(u, 0),
        file: u?.file,
        url: u?.previewUrl || null,
      }
    }
    if (type === 'searched') {
      const v = searchedVideos.find((s) => s.key === id)
      return {
        type,
        id,
        durationSec: resolveClipDurationSec(v, 0),
        url: mediaUrl(`/api/stock-videos/remote/preview?key=${encodeURIComponent(id)}`),
      }
    }
    const v = stockVideos.find((s) => s.id === id)
    return {
      type,
      id,
      durationSec: resolveClipDurationSec(v, 0),
      url: mediaUrl(`/api/stock-videos/${id}/file`),
    }
  })
}

function applyTrustedCatalogDuration(c) {
  const dur = resolveClipDurationSec(c, 0)
  if (dur > 0.35) {
    c.durationSec = dur
    c.probedSec = dur
    c.probedTrusted = true
    if (c.url && !c.file) c.probedRemote = true
  }
}

async function prefetchClipBytesIfNeeded(c) {
  if (!c.url) return
  const sessionHit = peekSessionClipBytes(c)
  if (sessionHit?.length) {
    c.prefetchedBytes = sessionHit
    return
  }
  const cached = await getCachedClipBytes(c)
  if (cached?.length) {
    c.prefetchedBytes = cached
    return
  }
  try {
    c.prefetchedBytes = await getOrFetchClipBytes(c)
  } catch {
    /* 预取失败不阻塞，合成阶段会再试 */
  }
}

/**
 * 并行探测时长 / 预取字节（远程 URL 在缺元数据时才走 video 探测）
 * @param {ReturnType<typeof buildClipMetaFromSelection>} clipMeta
 */
export async function enrichClipMetaWithProbedDurations(
  clipMeta,
  { onProgress, prefetchBytes = false } = {},
) {
  const total = clipMeta.length
  let completed = 0
  const bump = () => {
    completed += 1
    onProgress?.(completed, total)
  }

  const out = await Promise.all(
    clipMeta.map(async (c) => {
      const item = { ...c }

      if (item.file) {
        const dur = resolveClipDurationSec(item, 0)
        if (dur < 0.35) {
          throw new Error(`本地上传素材时长未知：${item.id}`)
        }
        applyTrustedCatalogDuration(item)
        bump()
        return item
      }

      if (!item.url) {
        bump()
        return item
      }

      const catalogDur = resolveClipDurationSec(item, 0)
      if (catalogDur > 0.35) {
        applyTrustedCatalogDuration(item)
      } else {
        try {
          const probed = await probeVideoUrlDuration(item.url)
          if (probed > 0) {
            item.durationSec = probed
            item.probedSec = probed
            item.probedRemote = true
          }
        } catch {
          /* 探测失败时保留元数据时长 */
        }
      }

      if (prefetchBytes) {
        await prefetchClipBytesIfNeeded(item)
      }

      bump()
      return item
    }),
  )

  return out
}

export function summarizeClipMeta(clipMeta) {
  return summarizeClipSelection(
    clipMeta.map((c) => ({ durationSec: Math.max(0, Number(c.durationSec) || 0) })),
  )
}
