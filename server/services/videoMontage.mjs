import fs from 'node:fs'
import path from 'node:path'
import {
  TARGET_DURATION_SEC,
  VIDEO_WIDTH,
  VIDEO_HEIGHT,
} from '../../shared/videoDimensions.mjs'
import { summarizeClipSelection } from '../../shared/clipSelection.mjs'
import { planMontage, buildMontageFilterString } from '../../shared/montagePlan.mjs'

export { summarizeClipSelection }
import { probeMediaDurationSeconds, runFfmpeg } from './ffmpegUtil.mjs'

export { planMontage }

export function probeVideoDurationSeconds(videoPath) {
  return probeMediaDurationSeconds(videoPath)
}

/**
 * 将多段素材拼成 30 秒竖屏背景（xfade 转场）
 */
export async function buildMontageBackground({
  clips,
  workDir,
  outputName = 'bg.mp4',
  w = VIDEO_WIDTH,
  h = VIDEO_HEIGHT,
  onProgress,
}) {
  const { plan, xfadeSec } = planMontage(clips)
  onProgress?.('正在拼接多段背景视频（平滑转场）…')

  const inputArgs = ['-y']
  for (let i = 0; i < plan.length; i++) {
    const dest = path.join(workDir, `clip-${i}.mp4`)
    fs.copyFileSync(plan[i].path, dest)
    inputArgs.push('-i', `clip-${i}.mp4`)
  }

  const filter = buildMontageFilterString(plan, w, h, { xfadeSec })

  const filterPath = path.join(workDir, 'montage-filter.txt')
  fs.writeFileSync(filterPath, filter, 'utf8')

  await runFfmpeg(
    [
      ...inputArgs,
      '-filter_complex_script',
      'montage-filter.txt',
      '-map',
      '[outv]',
      '-t',
      TARGET_DURATION_SEC.toFixed(3),
      '-an',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '20',
      '-pix_fmt',
      'yuv420p',
      outputName,
    ],
    workDir,
  )

  return { outputPath: path.join(workDir, outputName), plan }
}

export async function probeClips(videoPaths) {
  const clips = []
  for (const p of videoPaths) {
    const durationSec = (await probeVideoDurationSeconds(p)) ?? 0
    if (durationSec <= 0) {
      throw new Error(`无法读取视频时长：${path.basename(p)}`)
    }
    clips.push({ path: p, durationSec })
  }
  return clips
}

