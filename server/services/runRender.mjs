import fs from 'node:fs'
import path from 'node:path'
import { synthesizeTtsWithTimestamps } from './ttsRouter.mjs'
import { isCosyVoiceResource } from './aliyunCosyVoiceTts.mjs'
import { isLocalLibraryQuote } from './localQuoteLibrary.mjs'
import { resolveLocalVoice } from './localVoiceLibrary.mjs'
import { composeQuoteVideo } from './composeVideo.mjs'
import {
  updateRenderJob,
  completeRenderJob,
  failRenderJob,
} from './renderJobs.mjs'

function setProgress(jobId, percent, label) {
  updateRenderJob(jobId, {
    status: 'running',
    percent: Math.min(99, Math.max(0, Math.round(percent))),
    label,
  })
}

export async function runRenderJob(jobId, options) {
  const {
    quote,
    quoteId,
    videoPaths,
    resourceId,
    speaker,
    outputFile,
    mood,
    bgmPath,
    bgmId,
  } = options

  try {
    setProgress(jobId, 5, '准备合成任务…')

    let timedCues = null
    let ttsSource = 'sse'

    const localVoice = isLocalLibraryQuote({ quoteId, quoteText: quote })
      ? resolveLocalVoice({
          quoteId: quoteId || null,
          quoteText: quote,
          speaker,
        })
      : null

    let tts
    if (localVoice) {
      setProgress(jobId, 18, '使用本地预生成配音…')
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
        onProgress: (percent, label) => setProgress(jobId, percent, label),
      })
    }

    ttsSource = tts.source
    if (tts.timedCues?.length) {
      timedCues = tts.timedCues
      const label =
        ttsSource === 'local' || ttsSource === 'local-sse'
          ? `本地配音（时间轴 ${timedCues.length} 句）…`
          : `配音完成（豆包时间轴 ${timedCues.length} 句）…`
      setProgress(jobId, 42, label)
    } else {
      setProgress(
        jobId,
        42,
        ttsSource.startsWith('local')
          ? '本地配音完成，字幕将按字数估时…'
          : '配音完成，字幕将按字数估时…',
      )
    }

    const { durationSec, subtitleSource, atmosphereMood, clipCount } =
      await composeQuoteVideo({
      videoPaths,
      quoteText: quote,
      audioMp3Buffer: tts.audio,
      timedCues,
      subtitleSource: tts.timedCues?.length
        ? isCosyVoiceResource(resourceId)
          ? 'dashscope'
          : ttsSource === 'local' || ttsSource === 'local-sse'
            ? 'local'
            : 'doubao'
        : 'estimated',
      mood,
      bgmPath,
      outputPath: outputFile,
      resourceId,
      speaker,
      onProgress: (percent, label) => setProgress(jobId, percent, label),
    })

    completeRenderJob(jobId, {
      jobId,
      durationSec,
      filename: `${jobId}.mp4`,
      localPath: `server/output/${jobId}.mp4`,
      previewUrl: `/api/render/${jobId}/file`,
      downloadUrl: `/api/render/${jobId}/download`,
      ttsSource,
      subtitleSource,
      atmosphereMood,
      clipCount,
      bgmId: bgmId || null,
    })
  } catch (e) {
    if (fs.existsSync(outputFile)) {
      try {
        fs.unlinkSync(outputFile)
      } catch {
        /* ignore */
      }
    }
    let msg = e instanceof Error ? e.message : String(e)
    if (msg.includes('subtitles=') || msg.includes("Unknown filter 'subtitles'")) {
      msg =
        '后端仍在使用旧版合成逻辑，请完全退出后重新执行 npm run dev。新版应显示 composeEngine: overlay-png-v3-atmosphere（可在 /api/health 查看）。'
    }
    failRenderJob(jobId, msg)
  }
}
