import fs from 'node:fs'
import path from 'node:path'
import { TARGET_DURATION_SEC } from '../../shared/videoDimensions.mjs'
import { probeMediaDurationSeconds, runFfmpeg } from './ffmpegUtil.mjs'

/** 将配音与字幕时间轴对齐到固定 30 秒 */
export async function fitAudioAndCues(workDir, audioName, timedCues) {
  const input = path.join(workDir, audioName)
  const output = path.join(workDir, 'voice-fit.mp3')
  const rawDur = (await probeMediaDurationSeconds(input)) ?? TARGET_DURATION_SEC
  let cues = timedCues ?? null

  if (rawDur > TARGET_DURATION_SEC + 0.05) {
    const ratio = TARGET_DURATION_SEC / rawDur
    if (cues?.length) {
      cues = cues.map((c) => ({
        ...c,
        start: c.start * ratio,
        end: Math.min(TARGET_DURATION_SEC, c.end * ratio),
      }))
    }
    await runFfmpeg(
      [
        '-y',
        '-i',
        input,
        '-t',
        TARGET_DURATION_SEC.toFixed(3),
        '-c:a',
        'libmp3lame',
        '-q:a',
        '2',
        output,
      ],
      workDir,
    )
  } else if (rawDur < TARGET_DURATION_SEC - 0.05) {
    const pad = TARGET_DURATION_SEC - rawDur
    await runFfmpeg(
      [
        '-y',
        '-i',
        input,
        '-af',
        `apad=pad_dur=${pad.toFixed(3)}`,
        '-t',
        TARGET_DURATION_SEC.toFixed(3),
        '-c:a',
        'libmp3lame',
        '-q:a',
        '2',
        output,
      ],
      workDir,
    )
  } else {
    fs.copyFileSync(input, output)
  }

  fs.copyFileSync(output, input)

  const contentDurationSec =
    rawDur > TARGET_DURATION_SEC + 0.05
      ? TARGET_DURATION_SEC
      : Math.min(TARGET_DURATION_SEC, Math.max(0.1, rawDur))

  return {
    durationSec: TARGET_DURATION_SEC,
    contentDurationSec,
    timedCues: cues,
    trimmed: rawDur > TARGET_DURATION_SEC + 0.05,
    padded: rawDur < TARGET_DURATION_SEC - 0.05,
  }
}
