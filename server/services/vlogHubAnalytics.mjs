import { proxyToAiMatchHub } from './aiMatchHubProxy.mjs'

export const VLOG_SIGNUP_SOURCE = 'feel-quote-vlog'

function ingestSecret() {
  return (
    process.env.VLOG_STATS_INGEST_SECRET?.trim() ||
    process.env.POINTS_GRANT_SECRET?.trim() ||
    ''
  )
}

/** 上报 Vlog 合成 / 素材使用至主站统计（失败静默） */
export async function reportVlogStatsToHub({ composeCount = 0, materialUsageCount = 0 } = {}) {
  const secret = ingestSecret()
  if (!secret) return false
  const compose = Math.max(0, Math.floor(composeCount))
  const material = Math.max(0, Math.floor(materialUsageCount))
  if (compose === 0 && material === 0) return false

  try {
    const { status } = await proxyToAiMatchHub('/api/v1/analytics/vlog/ingest', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Vlog-Stats-Ingest-Secret': secret,
      },
      body: JSON.stringify({ composeCount: compose, materialUsageCount: material }),
    })
    return status === 200
  } catch (e) {
    console.warn('[vlog-stats-ingest]', e?.message || e)
    return false
  }
}
