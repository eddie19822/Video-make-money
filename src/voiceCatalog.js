/** 默认展示在前的 4 个推荐音色（前 2 个可走本地预生成配音） */
export const FEATURED_SPEAKER_IDS = [
  'zh_female_jitangnv_uranus_bigtts',
  'zh_male_shenyeboke_moon_bigtts',
  'S_FEPPcqw12',
]

/** 推荐音色在界面上的展示名（覆盖 API 里的 name） */
export const FEATURED_SPEAKER_LABELS = {
  zh_female_jitangnv_uranus_bigtts: '经典配音模版（女）',
  zh_male_shenyeboke_moon_bigtts: '经典配音模版（男）',
  S_FEPPcqw12: '谢南枝',
}

export const DEFAULT_SPEAKER_ID = FEATURED_SPEAKER_IDS[0]

export function getVoiceDisplayName(voice) {
  if (!voice?.speaker) return ''
  return FEATURED_SPEAKER_LABELS[voice.speaker] || voice.name || voice.speaker
}

/** 合并豆包 1.0 / 2.0 全部音色，每条附带 resourceId */
export function buildMergedVoices(voiceData) {
  if (!voiceData?.voices) return []

  const resources = voiceData.resources?.length
    ? voiceData.resources
    : Object.keys(voiceData.voices).map((id) => ({ id, label: id }))

  const merged = []
  for (const res of resources) {
    const list = voiceData.voices[res.id] || []
    for (const v of list) {
      merged.push({
        ...v,
        resourceId: res.id,
        modelLabel: res.label,
      })
    }
  }
  return merged
}

export function partitionVoices(allVoices) {
  const featured = []
  const rest = []
  const order = new Map(FEATURED_SPEAKER_IDS.map((id, i) => [id, i]))

  for (const v of allVoices) {
    if (order.has(v.speaker)) featured.push(v)
    else rest.push(v)
  }

  featured.sort((a, b) => (order.get(a.speaker) ?? 0) - (order.get(b.speaker) ?? 0))
  rest.sort((a, b) => {
    const diff = (b.useCount ?? 0) - (a.useCount ?? 0)
    if (diff !== 0) return diff
    return String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN')
  })
  return { featured, rest }
}

export function findVoice(allVoices, speakerId) {
  return allVoices.find((v) => v.speaker === speakerId) ?? null
}
