import { synthesizeDoubaoTtsWithTimestamps } from './doubaoTtsAsync.mjs'
import {
  isCosyVoiceResource,
  synthesizeAliyunCosyVoiceWithTimestamps,
} from './aliyunCosyVoiceTts.mjs'

export { isCosyVoiceResource }

export async function synthesizeTtsWithTimestamps(opts) {
  const { resourceId } = opts
  if (isCosyVoiceResource(resourceId)) {
    return synthesizeAliyunCosyVoiceWithTimestamps(opts)
  }
  return synthesizeDoubaoTtsWithTimestamps(opts)
}
