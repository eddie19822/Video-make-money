import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { randomUUID } from 'node:crypto'
import { buildTimedSubtitleAssets } from './subtitleImage.mjs'
import { normalizeSubtitleStyleId, isVerticalSubtitleStyle } from '../../shared/subtitleStyles.mjs'
import {
  alignTimedCuesToAudioDuration,
  buildEstimatedTimedCues,
  enhanceSubtitleCues,
  splitVerticalTimedCues,
  normalizeCuesToPunctuation,
  preScaleTimedCuesForPlaybackRate,
} from './subtitleTiming.mjs'
import { isCosyVoiceResource } from './aliyunCosyVoiceTts.mjs'
import { findVoiceEntry } from './voicesCatalog.mjs'
import { normalizeMood } from './videoAtmosphere.mjs'
import { buildMontageBackground, probeClips } from './videoMontage.mjs'
import { fitAudioAndCues } from './audioFit.mjs'
import { mixVoiceWithBgm } from './bgmMix.mjs'
import { TARGET_DURATION_SEC, VIDEO_WIDTH, VIDEO_HEIGHT } from '../../shared/videoDimensions.mjs'
import { buildComposeFilterString } from '../../shared/composeFilters.mjs'
import { probeMediaDurationSeconds, runFfmpeg } from './ffmpegUtil.mjs'

export function probeAudioDurationSeconds(audioPath) {
  return probeMediaDurationSeconds(audioPath)
}

function videoCodecArgs() {
  if (process.platform === 'darwin' && process.env.EXPORT_FFMPEG_SOFTWARE !== '1') {
    return ['-c:v', 'h264_videotoolbox', '-b:v', '8M', '-allow_sw', '1']
  }
  return ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23']
}

function buildFfmpegArgs({
  work,
  vName,
  aName,
  outName,
  subtitleAssets,
  audioInputIndex,
}) {
  const inputArgs = ['-y', '-i', vName]
  for (const asset of subtitleAssets) {
    inputArgs.push('-loop', '1', '-i', asset.filename)
  }
  inputArgs.push('-i', aName)

  const filterPath = path.join(work, 'filter.txt')
  return [
    ...inputArgs,
    '-filter_complex_script',
    'filter.txt',
    '-map',
    '[outv]',
    '-map',
    `${audioInputIndex}:a:0`,
    '-t',
    TARGET_DURATION_SEC.toFixed(3),
    ...videoCodecArgs(),
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-movflags',
    '+faststart',
    outName,
  ]
}

/**
 * 竖屏 720×1280，固定 30 秒：多段背景 xfade + 氛围 + 配音 + 字幕
 */
export async function composeQuoteVideo({
  videoPaths,
  quoteText,
  audioMp3Buffer,
  outputPath,
  onProgress,
  timedCues: presetTimedCues,
  subtitleSource: presetSubtitleSource,
  mood: presetMood,
  bgmPath,
  resourceId,
  speaker,
}) {
  const report = (percent, label) => onProgress?.(percent, label)
  const paths = Array.isArray(videoPaths) ? videoPaths : [videoPaths].filter(Boolean)
  if (!paths.length) throw new Error('未提供视频素材')

  const work = path.join(os.tmpdir(), `feel-quote-${randomUUID()}`)
  fs.mkdirSync(work, { recursive: true })

  const vName = 'bg.mp4'
  const aName = 'voice.mp3'
  const outName = 'out.mp4'
  const w = VIDEO_WIDTH
  const h = VIDEO_HEIGHT
  const mood = normalizeMood(presetMood)

  fs.writeFileSync(path.join(work, aName), audioMp3Buffer)

  const clips = await probeClips(paths)
  report(44, `正在处理 ${clips.length} 段背景素材…`)
  await buildMontageBackground({
    clips,
    workDir: work,
    outputName: vName,
    w,
    h,
    onProgress: (label) => report(48, label),
  })

  let timedCues = presetTimedCues
  let subtitleSource = presetSubtitleSource ?? 'estimated'

  const speechDur =
    (await probeMediaDurationSeconds(path.join(work, aName))) ?? TARGET_DURATION_SEC

  const voiceEntry = findVoiceEntry(resourceId, speaker)
  const playbackRate = Number(voiceEntry?.rate) > 0 ? Number(voiceEntry.rate) : 1
  const dialect = String(voiceEntry?.dialect || '').toLowerCase()
  const isMinnanDialect = dialect === 'minnan' || dialect === 'teochew'
  const isCosyVoice = isCosyVoiceResource(resourceId)

  if (!timedCues?.length) {
    report(46, '按口播时长估算字幕…')
    timedCues = buildEstimatedTimedCues(quoteText, speechDur)
    subtitleSource = 'estimated'
  } else if (isCosyVoice || presetSubtitleSource === 'dashscope') {
    report(46, '对齐闽南语/方言字幕与配音…')
    timedCues = preScaleTimedCuesForPlaybackRate(timedCues, playbackRate, speechDur)
    timedCues = alignTimedCuesToAudioDuration(timedCues, speechDur)
    subtitleSource = 'dashscope'
  }

  const fit = await fitAudioAndCues(work, aName, timedCues)
  timedCues = fit.timedCues
  const contentDur = fit.contentDurationSec ?? fit.durationSec

  if (timedCues?.length) {
    timedCues = alignTimedCuesToAudioDuration(timedCues, contentDur)
  }

  if (bgmPath) {
    report(49, '正在混入背景音乐…')
    await mixVoiceWithBgm({ workDir: work, bgmPath })
  }

  if (presetTimedCues?.length) {
    report(50, `使用配音时间轴（${timedCues.length} 句）…`)
    subtitleSource = presetSubtitleSource ?? 'doubao'
  }

  timedCues = normalizeCuesToPunctuation(timedCues)

  report(52, '优化句间留白…')
  timedCues = enhanceSubtitleCues(timedCues, contentDur, {
    gapBetween: isMinnanDialect ? 0.12 : undefined,
  })

  if (isVerticalSubtitleStyle(subtitleStyleId)) {
    report(53, '拆分竖排列…')
    timedCues = splitVerticalTimedCues(timedCues)
  }

  report(54, `正在生成 ${timedCues.length} 条字幕…`)
  const subtitleAssets = await buildTimedSubtitleAssets(timedCues, {
    styleId: subtitleStyleId,
  })
  subtitleAssets.forEach((asset) => {
    fs.writeFileSync(path.join(work, asset.filename), asset.buffer)
  })

  report(58, `正在合成氛围画面与配音（${mood}，${TARGET_DURATION_SEC} 秒）…`)

  const audioInputIndex = 1 + subtitleAssets.length
  const outTmp = path.join(work, outName)

  let ffmpegTicker
  try {
    let tick = 60
    ffmpegTicker = setInterval(() => {
      tick = Math.min(92, tick + 2)
      report(tick, '正在编码 30 秒成片…')
    }, 1200)

    const filter = buildComposeFilterString(w, h, subtitleAssets, mood, subtitleStyleId)
    fs.writeFileSync(path.join(work, 'filter.txt'), filter, 'utf8')

    const args = buildFfmpegArgs({
      work,
      vName,
      aName,
      outName,
      subtitleAssets,
      audioInputIndex,
    })
    await runFfmpeg(args, work)

    report(96, '正在写入成片文件…')
    fs.mkdirSync(path.dirname(outputPath), { recursive: true })
    fs.copyFileSync(outTmp, outputPath)
  } finally {
    if (ffmpegTicker) clearInterval(ffmpegTicker)
    try {
      fs.rmSync(work, { recursive: true, force: true })
    } catch {
      /* ignore */
    }
  }

  return {
    durationSec: TARGET_DURATION_SEC,
    outputPath,
    subtitleCueCount: subtitleAssets.length,
    subtitleSource,
    atmosphereMood: mood,
    clipCount: clips.length,
  }
}
