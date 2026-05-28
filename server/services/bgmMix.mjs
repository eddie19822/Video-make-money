import fs from 'node:fs'
import path from 'node:path'
import { TARGET_DURATION_SEC } from '../../shared/videoDimensions.mjs'
import { buildBgmMixFilterString } from '../../shared/bgmMixFilter.mjs'
import { runFfmpeg } from './ffmpegUtil.mjs'

/** BGM 铺底音量（0–1），有配音时还会被侧链再压低 */
const DEFAULT_BGM_VOLUME = Number(process.env.BGM_VOLUME ?? '0.5')
/** 配音轨增益（默认不额外提亮，避免发炸） */
const DEFAULT_VOICE_GAIN = Number(process.env.VOICE_GAIN ?? '1.0')
/** 侧链压缩比：人声出现时 BGM 压低幅度，越大压得越狠（默认较轻） */
const DEFAULT_DUCK_RATIO = Number(process.env.BGM_DUCK_RATIO ?? '2.5')

/**
 * 配音 + 背景音乐混音（固定 30 秒）
 * - 口播：高通 + 轻压缩 + 微增益，保证清晰靠前
 * - BGM：铺底音量 + 起止淡入淡出
 * - 侧链：有人声时自动压低 BGM，避免抢戏
 */
export async function mixVoiceWithBgm({
  workDir,
  voiceName = 'voice.mp3',
  bgmPath,
  outputName = 'voice-mixed.mp3',
  bgmVolume = DEFAULT_BGM_VOLUME,
  voiceGain = DEFAULT_VOICE_GAIN,
}) {
  if (!bgmPath || !fs.existsSync(bgmPath)) {
    throw new Error('背景音乐文件不存在')
  }

  const voicePath = path.join(workDir, voiceName)
  const outPath = path.join(workDir, outputName)

  const filter = buildBgmMixFilterString({
    bgmVolume,
    voiceGain,
    duckRatio: DEFAULT_DUCK_RATIO,
  })
  const t = TARGET_DURATION_SEC.toFixed(3)

  await runFfmpeg(
    [
      '-y',
      '-i',
      voicePath,
      '-i',
      bgmPath,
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
      outPath,
    ],
    workDir,
  )

  fs.copyFileSync(outPath, voicePath)
  try {
    fs.unlinkSync(outPath)
  } catch {
    /* ignore */
  }

  return { bgmVolume, voiceGain, duckRatio: DEFAULT_DUCK_RATIO }
}
