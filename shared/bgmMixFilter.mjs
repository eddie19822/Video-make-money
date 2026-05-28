import { TARGET_DURATION_SEC } from './videoDimensions.mjs'

const BGM_FADE_OUT_SEC = 2
const FADE_OUT_START = Math.max(0.5, TARGET_DURATION_SEC - BGM_FADE_OUT_SEC)

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n))
}

/** BGM 混音 filter_complex（与 server/services/bgmMix.mjs 一致） */
export function buildBgmMixFilterString({
  bgmVolume = 0.5,
  voiceGain = 1.0,
  duckRatio = 2.5,
}) {
  const bgmVol = clamp(bgmVolume, 0.06, 0.65)
  const vGain = clamp(voiceGain, 0.9, 1.25)
  const ratio = clamp(duckRatio, 1.5, 10)
  const t = TARGET_DURATION_SEC.toFixed(3)
  const fadeOutStart = FADE_OUT_START.toFixed(2)
  const fadeOutDur = BGM_FADE_OUT_SEC.toFixed(2)

  return [
    `[0:a]highpass=f=100,acompressor=threshold=-18dB:ratio=2:attack=15:release=200:makeup=1,volume=${vGain.toFixed(3)}[vox]`,
    '[vox]asplit=2[vox_sc][vox_mix]',
    `[1:a]volume=${bgmVol.toFixed(3)},lowpass=f=14000,afade=t=in:st=0:d=1.0,afade=t=out:st=${fadeOutStart}:d=${fadeOutDur}[bgm]`,
    `[bgm][vox_sc]sidechaincompress=threshold=0.04:ratio=${ratio.toFixed(1)}:attack=500:release=1300:knee=8:makeup=2.5[bgduck]`,
    '[vox_mix][bgduck]amix=inputs=2:duration=first:dropout_transition=0:weights=1.0 1.0:normalize=0,alimiter=limit=0.92:attack=8:release=80:level=false[out]',
  ].join(';')
}

/**
 * 两路已归一化为 44.1kHz WAV 后的混音（避免 wasm 直接 filter MP3）
 */
export function buildBgmMixFilterWasm({
  bgmVolume = 0.45,
  voiceGain = 1.0,
}) {
  const bgmVol = clamp(bgmVolume, 0.06, 0.65)
  const vGain = clamp(voiceGain, 0.9, 1.25)
  const fadeOutStart = FADE_OUT_START.toFixed(2)
  const fadeOutDur = BGM_FADE_OUT_SEC.toFixed(2)

  return [
    `[0:a]volume=${vGain.toFixed(3)}[vox]`,
    `[1:a]volume=${bgmVol.toFixed(3)},afade=t=in:st=0:d=1.0,afade=t=out:st=${fadeOutStart}:d=${fadeOutDur}[bgm]`,
    '[vox][bgm]amix=inputs=2:duration=longest[out]',
  ].join(';')
}

export function buildBgmMixFfmpegArgs(filter) {
  return [
    '-y',
    '-i',
    'voice.mp3',
    '-i',
    'bgm.mp3',
    '-filter_complex',
    filter,
    '-map',
    '[out]',
    '-t',
    t,
    '-c:a',
    'libmp3lame',
    '-q:a',
    '2',
    'voice-mixed.mp3',
  ]
}
