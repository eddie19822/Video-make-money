import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { randomUUID } from 'node:crypto'
import { synthesizeTtsWithTimestamps } from './ttsRouter.mjs'
import { isCosyVoiceResource } from './aliyunCosyVoiceTts.mjs'
import { findVoiceEntry } from './voicesCatalog.mjs'
import { isLocalLibraryQuote } from './localQuoteLibrary.mjs'
import { resolveLocalVoice } from './localVoiceLibrary.mjs'
import { fitAudioAndCues } from './audioFit.mjs'
import { buildTimedSubtitleAssetsWithMeta } from './subtitleImage.mjs'
import { normalizeSubtitleStyleId, isVerticalSubtitleStyle } from '../../shared/subtitleStyles.mjs'
import {
  alignTimedCuesToAudioDuration,
  buildEstimatedTimedCues,
  enhanceSubtitleCues,
  normalizeCuesToPunctuation,
  preScaleTimedCuesForPlaybackRate,
  splitVerticalTimedCues,
} from './subtitleTiming.mjs'
import { probeMediaDurationSeconds } from './ffmpegUtil.mjs'
import { resolveBgmPath } from './bgmCatalog.mjs'
import { ensureBgmWavFile } from './bgmWav.mjs'
import { getBgmRemoteUrl } from './bgmRemotePreview.mjs'

function isGeneratedBgmKey(key) {
  return String(key || '').startsWith('mk:')
}
import { VIDEO_WIDTH, VIDEO_HEIGHT, TARGET_DURATION_SEC } from '../../shared/videoDimensions.mjs'

function bufferToBase64(buf) {
  return Buffer.from(buf).toString('base64')
}

/**
 * 为本机 FFmpeg.wasm 合成准备素材（TTS + 字幕 PNG + 对齐配音）
 */
export async function prepareClientRender({
  quote,
  quoteId,
  resourceId,
  speaker,
  mood,
  bgmId,
  subtitleStyle,
  onProgress,
}) {
  const subtitleStyleId = normalizeSubtitleStyleId(subtitleStyle)
  const report = (percent, label) => onProgress?.(percent, label)
  report(8, '正在生成配音…')

  // 本地语录 + 鸡汤女/深夜播客：用服务器预生成配音；其余走豆包 TTS
  const localVoice = isLocalLibraryQuote({ quoteId, quoteText: quote })
    ? resolveLocalVoice({
        quoteId: quoteId || null,
        quoteText: quote,
        speaker,
      })
    : null

  let tts
  if (localVoice) {
    tts = {
      audio: localVoice.audio,
      timedCues: localVoice.timedCues,
      source: localVoice.timedCues?.length ? 'local' : 'local-estimated',
    }
  } else {
    tts = await synthesizeTtsWithTimestamps({
      resourceId,
      speaker,
      text: quote,
      onProgress: (p, l) => report(Math.min(38, p), l),
    })
  }

  const work = path.join(os.tmpdir(), `feel-prepare-${randomUUID()}`)
  fs.mkdirSync(work, { recursive: true })
  const voiceName = 'voice.mp3'
  fs.writeFileSync(path.join(work, voiceName), tts.audio)

  const voicePath = path.join(work, voiceName)
  let speechDur =
    (await probeMediaDurationSeconds(voicePath)) ?? TARGET_DURATION_SEC

  const voiceEntry = findVoiceEntry(resourceId, speaker)
  const playbackRate = Number(voiceEntry?.rate) > 0 ? Number(voiceEntry.rate) : 1
  const dialect = String(voiceEntry?.dialect || '').toLowerCase()
  const isMinnanDialect = dialect === 'minnan' || dialect === 'teochew'

  let timedCues = tts.timedCues
  let subtitleSourceKind = tts.timedCues?.length
    ? isCosyVoiceResource(resourceId)
      ? 'dashscope'
      : 'doubao'
    : 'estimated'

  if (!timedCues?.length) {
    report(38, '按口播时长估算字幕…')
    timedCues = buildEstimatedTimedCues(quote, speechDur)
    subtitleSourceKind = 'estimated'
  } else if (isCosyVoiceResource(resourceId)) {
    report(38, '对齐闽南语/方言字幕与配音…')
    timedCues = preScaleTimedCuesForPlaybackRate(timedCues, playbackRate, speechDur)
    timedCues = alignTimedCuesToAudioDuration(timedCues, speechDur)
    /* 勿在方言下 fallback 到字数估时：易出现整片字幕堆在结尾 */
  }

  report(40, '正在对齐配音时长…')
  const fit = await fitAudioAndCues(work, voiceName, timedCues)
  timedCues = fit.timedCues
  const contentDur = fit.contentDurationSec ?? fit.durationSec

  if (timedCues?.length && subtitleSourceKind !== 'estimated-dialect') {
    timedCues = alignTimedCuesToAudioDuration(timedCues, contentDur)
  }
  const voiceMp3 = fs.readFileSync(path.join(work, voiceName))

  timedCues = normalizeCuesToPunctuation(timedCues)

  if (tts.timedCues?.length) {
    report(44, `字幕时间轴 ${timedCues.length} 句…`)
  }

  report(48, '优化字幕留白…')
  timedCues = enhanceSubtitleCues(timedCues, contentDur, {
    gapBetween: isMinnanDialect ? 0.12 : undefined,
  })
  if (isVerticalSubtitleStyle(subtitleStyleId)) {
    timedCues = splitVerticalTimedCues(timedCues)
  }

  report(52, `生成 ${timedCues.length} 条字幕…`)
  const { assets: subtitleAssets, typewriterFallback, overlayCount } =
    await buildTimedSubtitleAssetsWithMeta(timedCues, {
      styleId: subtitleStyleId,
    })
  const subtitles = subtitleAssets.map((asset) => ({
    filename: asset.filename,
    base64: bufferToBase64(asset.buffer),
    start: asset.start,
    end: asset.end,
    text: asset.text,
  }))

  let bgmUrl = null
  let bgmWavUrl = null
  if (bgmId && bgmId !== 'none') {
    if (isGeneratedBgmKey(bgmId)) {
      /* AI 配乐由浏览器 IndexedDB 提供，成片在客户端混入 */
    } else if (String(bgmId).startsWith('ov:')) {
      if (!getBgmRemoteUrl(bgmId)) {
        throw new Error('配乐预览已过期，请重新搜索后选用')
      }
      report(46, '正在准备背景音乐…')
      bgmUrl = `/api/bgm/remote/file?key=${encodeURIComponent(bgmId)}`
    } else {
      const { path: bgmPath, item } = resolveBgmPath(bgmId)
      report(46, '正在准备背景音乐（WAV）…')
      await ensureBgmWavFile(bgmPath)
      bgmWavUrl = `/api/bgm/${item.id}/wav`
      bgmUrl = `/api/bgm/${item.id}/file`
    }
  }

  try {
    fs.rmSync(work, { recursive: true, force: true })
  } catch {
    /* ignore */
  }

  return {
    voiceMp3Base64: bufferToBase64(voiceMp3),
    subtitles,
    timedCueCount: timedCues.length,
    subtitleOverlayCount: overlayCount,
    subtitleTypewriterFallback: typewriterFallback,
    subtitleSource: subtitleSourceKind,
    subtitleStyle: subtitleStyleId,
    ttsSource: tts.source,
    mood: mood || 'neutral',
    bgmUrl,
    bgmWavUrl,
    bgmId: bgmId && bgmId !== 'none' ? bgmId : null,
    width: VIDEO_WIDTH,
    height: VIDEO_HEIGHT,
    targetDurationSec: TARGET_DURATION_SEC,
  }
}

export async function probeClipDurationsFromPaths(videoPaths) {
  const clips = []
  for (const p of videoPaths) {
    const durationSec = (await probeMediaDurationSeconds(p)) ?? 0
    if (durationSec <= 0) throw new Error(`无法读取视频时长：${path.basename(p)}`)
    clips.push({ path: p, durationSec })
  }
  return clips
}
