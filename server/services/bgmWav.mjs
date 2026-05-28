import fs from 'node:fs'
import path from 'node:path'
import { TARGET_DURATION_SEC } from '../../shared/videoDimensions.mjs'
import { runFfmpeg } from './ffmpegUtil.mjs'

/**
 * 为本机 wasm 合成准备 44.1kHz 立体声 WAV（与 MP3 同目录缓存）
 */
export async function ensureBgmWavFile(mp3Path) {
  const wavPath = mp3Path.replace(/\.mp3$/i, '.wav')
  if (fs.existsSync(wavPath)) {
    const stat = fs.statSync(wavPath)
    if (stat.size > 1000) return wavPath
  }

  const dir = path.dirname(mp3Path)
  const inputName = path.basename(mp3Path)
  const outputName = path.basename(wavPath)

  await runFfmpeg(
    [
      '-y',
      '-i',
      inputName,
      '-vn',
      '-ar',
      '44100',
      '-ac',
      '2',
      '-c:a',
      'pcm_s16le',
      '-t',
      TARGET_DURATION_SEC.toFixed(3),
      outputName,
    ],
    dir,
  )

  if (!fs.existsSync(wavPath)) {
    throw new Error('BGM 转 WAV 失败')
  }
  return wavPath
}
