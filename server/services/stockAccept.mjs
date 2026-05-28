/**
 * 素材标题/检索词准入规则（下载与展示共用）
 */

export const HARD_FACE_BLOCK =
  /\b(portrait|selfie|headshot|close-?up|face|facial|eyes|eye|gaze|staring|looking-at-camera|looking at camera|makeup|talking|interview|vlog|wedding|kiss|smiling|smile|grin|holding-face|hand holding|mirror-selfie|front-view|front view|frontal|from-front|in-front-of|in front of|talking-to-camera|beauty|head and shoulders|lip|mouth|head-on|facing-camera|camera-facing|model shoot|fashion model|looking down|sadly looking|eye contact|book cover|decoration)\b/i

export const NATURE_SCENERY_BLOCK =
  /\b(landscape|mountain|forest|waterfall|meadow|aurora|desert dunes|lavender field|bamboo|milky way|wildflower|beach shore|lake reflection|grass field|foggy valley|ocean sunset|golden hour waves|drone view of dramatic|nature timelapse|cherry blossom petals)\b/i

export const MOOD_CONTEXT_HINT =
  /\b(emotional|emotion|mood|melancholy|melancholic|sad|sadness|lonely|loneliness|heartbreak|tear|tears|memory|nostalg|somber|rain|rainy|night|street|city|neon|window|candle|dark|silhouette|back|behind|away|moonlight|moon|sunset|sunrise|dusk|twilight|golden hour|traffic|crosswalk|subway|rooftop|tunnel|bokeh|goodbye|figure|walking)\b/i

const PERSON_WORD =
  /\b(woman|man|girl|boy|couple|crowd|dancer|person|people|human|model)\b/i

const PERSON_SAFE =
  /\b(back|behind|away|rear|walking-away|from-behind|back view|backview|hooded|figure)\b/i

const PERSON_RISKY_ACTION =
  /\b(standing|sitting|holding|running|in the middle|looking|walking on|walking in)\b/i

/** 侧面/正面剪影、正脸人物 */
const RISKY_SILHOUETTE =
  /\bsilhouette\b/i

const RISKY_SILHOUETTE_SUBJECT =
  /\b(woman|man|girl|boy|human|person|photographer|model)\b/i

export function stockMetaText(...parts) {
  return parts
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
    .replace(/-/g, ' ')
}

/**
 * @param {string} fullMeta 标题 + 检索词（风景/情绪词）
 * @param {string} [personMeta] 仅标题或 slug（人物/正脸判断，不含检索词）
 */
export function isStockAcceptable(fullMeta, personMeta = fullMeta) {
  const text = stockMetaText(fullMeta)
  const person = stockMetaText(personMeta)

  if (HARD_FACE_BLOCK.test(text) || HARD_FACE_BLOCK.test(person)) return false
  if (NATURE_SCENERY_BLOCK.test(text) && !MOOD_CONTEXT_HINT.test(text)) {
    return false
  }

  if (RISKY_SILHOUETTE.test(person) && RISKY_SILHOUETTE_SUBJECT.test(person)) {
    if (!PERSON_SAFE.test(person) && !/\bwalking\b/i.test(person)) {
      return false
    }
  }

  if (PERSON_WORD.test(person) && !PERSON_SAFE.test(person)) {
    return false
  }

  if (PERSON_WORD.test(person) && PERSON_RISKY_ACTION.test(person) && !PERSON_SAFE.test(person)) {
    return false
  }

  return true
}

export function isManifestItemAcceptable(item) {
  const title = item?.title || ''
  const full = stockMetaText(title, item?.query)
  return isStockAcceptable(full, title)
}

export function isMoonOrSunsetQuery(query) {
  return /\b(moon|moonlight|sunset|sunrise|dusk|twilight|golden hour)\b/i.test(query || '')
}
