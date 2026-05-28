import { resolveClipDurationSec } from './clipDuration.mjs'
import { computeMontageRequirements } from './montageRequirements.mjs'

/** 已选素材是否够 30 秒成片（多段时按实际总长自适应转场需求） */
export function summarizeClipSelection(clips) {
  const totalSec = clips.reduce(
    (s, c) => s + resolveClipDurationSec(c, 0),
    0,
  )
  return computeMontageRequirements(clips.length, totalSec)
}
