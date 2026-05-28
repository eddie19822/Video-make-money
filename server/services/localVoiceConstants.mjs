/**
 * 有本地预生成 MP3 的推荐音色（FEATURED_SPEAKER_IDS 共 4 个，仅下列 2 个走本地库）
 * @see src/voiceCatalog.js FEATURED_SPEAKER_IDS
 */
export const LOCAL_PRESET_VOICES = [
  {
    speaker: 'zh_female_jitangnv_uranus_bigtts',
    resourceId: 'seed-tts-2.0',
    name: '经典配音模版（女）',
  },
  {
    speaker: 'zh_male_shenyeboke_moon_bigtts',
    resourceId: 'seed-tts-1.0',
    name: '经典配音模版（男）',
  },
]

export const LOCAL_PRESET_SPEAKER_IDS = new Set(
  LOCAL_PRESET_VOICES.map((v) => v.speaker),
)

export function findPresetVoice(speaker) {
  return LOCAL_PRESET_VOICES.find((v) => v.speaker === speaker) ?? null
}
