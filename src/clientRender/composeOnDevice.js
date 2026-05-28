import { fetchFile } from '@ffmpeg/util'
import { planMontage, buildMontageFilterString } from '../../shared/montagePlan.mjs'
import { TARGET_DURATION_SEC } from '../../shared/videoDimensions.mjs'
import { buildBgmMixFilterWasm } from '../../shared/bgmMixFilter.mjs'
import {
  assertWasmSafeFilterGraph,
  buildComposeFilterString,
} from '../../shared/composeFilters.mjs'
import { loadClientFFmpeg } from './ffmpegLoader.js'
import {
  probeWasmClipDuration,
  throwIfCorruptProbe,
} from './probeClipDuration.mjs'
import { getOrFetchClipBytes } from './clipBytesCache.js'
import {
  detectCorruptClipInLogs,
  corruptClipUserMessage,
} from '../../shared/ffmpegClipErrors.mjs'
import { summarizeClipMeta } from '../clipMeta.js'

function attachFfmpegLogCapture(ffmpeg) {
  const lines = []
  const onLog = ({ message }) => {
    if (message) lines.push(message)
    if (lines.length > 24) lines.shift()
  }
  ffmpeg.on('log', onLog)
  return () => {
    ffmpeg.off('log', onLog)
    return lines
  }
}

function formatFfmpegFailure(label, lines) {
  const corrupt = detectCorruptClipInLogs(lines)
  if (corrupt) {
    return corruptClipUserMessage(corrupt.clipIndex, corrupt.hint)
  }
  const tail = lines
    .filter((l) => /error|invalid|not found|no such filter/i.test(l))
    .slice(-3)
    .join(' · ')
  return tail ? `${label}：${tail}` : label
}

function base64ToBytes(b64) {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

async function fetchBytes(url, cacheKey) {
  if (cacheKey) {
    return getOrFetchClipBytes(cacheKey, url)
  }
  const data = await fetchFile(url)
  return data instanceof Uint8Array ? data : new Uint8Array(data)
}

function resolveProbedDurationSec(clipMetaEntry, fallbackSec) {
  const probed = Number(clipMetaEntry?.probedSec)
  if (probed > 0) return probed
  const dur = Number(fallbackSec)
  return Number.isFinite(dur) && dur > 0 ? dur : 0
}

/** 合成阶段是否跳过 wasm 逐段探测（库内/搜索/本机已有可信时长） */
function shouldSkipWasmDurationProbe(meta) {
  const sec = resolveProbedDurationSec(meta, meta?.durationSec)
  if (sec < 0.35) return false
  if (meta?.file) return Boolean(meta.probedTrusted)
  return Boolean(meta.probedTrusted || meta.probedRemote)
}

function montageUsesXfade(planLength, xfadeSec) {
  return planLength > 1 && xfadeSec >= 0.08 && planLength < 8
}

function effectiveMontageXfade(planLength, xfadeSec) {
  if (planLength >= 6 && planLength < 8) {
    return Math.min(xfadeSec, 0.65)
  }
  return xfadeSec
}

/** 单次 filter 叠加字幕层过多时 wasm 易 OOM */
const SUBTITLE_OVERLAY_BATCH = 6

function isLikelyMemoryError(logs) {
  const text = logs.join('\n').toLowerCase()
  return /out of memory|cannot allocate|memory|oom|allocation failed|array buffer/i.test(text)
}

async function safeDeleteFfmpegFile(ffmpeg, name) {
  try {
    await ffmpeg.deleteFile(name)
  } catch {
    /* ignore */
  }
}

/**
 * @param {import('@ffmpeg/ffmpeg').FFmpeg} ffmpeg
 * @param {object} opts
 */
async function runSubtitleOverlayPass(ffmpeg, opts) {
  const {
    baseVideo,
    batch,
    w,
    h,
    mood,
    styleId,
    outputName,
    audioFile,
    withAudio,
    applyAtmosphere,
    wasmSafeOverlay,
  } = opts

  const subtitleAssets = batch.map((s) => ({
    filename: s.filename,
    start: s.start,
    end: s.end,
  }))

  const composeFilter = buildComposeFilterString(w, h, subtitleAssets, mood, styleId, {
    applyAtmosphere,
    wasmSafeOverlay,
  })
  assertWasmSafeFilterGraph(composeFilter)
  await ffmpeg.writeFile('filter.txt', composeFilter)

  const args = ['-y', '-i', baseVideo]
  for (const sub of batch) {
    args.push('-loop', '1', '-i', sub.filename)
  }
  if (withAudio) {
    args.push('-i', audioFile)
  }

  const audioInputIndex = 1 + batch.length
  args.push('-filter_complex_script', 'filter.txt', '-map', '[outv]')
  if (withAudio) {
    args.push('-map', `${audioInputIndex}:a:0`, '-c:a', 'aac', '-b:a', '128k')
  } else {
    args.push('-an')
  }
  args.push(
    '-t',
    String(TARGET_DURATION_SEC),
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-crf',
    '23',
    '-pix_fmt',
    'yuv420p',
  )
  if (withAudio) {
    args.push('-movflags', '+faststart')
  }
  args.push(outputName)

  return ffmpeg.exec(args)
}

async function muxVideoWithAudio(ffmpeg, { videoFile, audioFile, outputName }) {
  return ffmpeg.exec([
    '-y',
    '-i',
    videoFile,
    '-i',
    audioFile,
    '-map',
    '0:v:0',
    '-map',
    '1:a:0',
    '-t',
    String(TARGET_DURATION_SEC),
    '-c:v',
    'copy',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-movflags',
    '+faststart',
    outputName,
  ])
}

/** MP3 → 44.1kHz 立体声 WAV（wasm 对 MP3 直接走 filter_complex 易报 Invalid argument） */
async function decodeToWav(ffmpeg, inputName, outputName) {
  return ffmpeg.exec([
    '-y',
    '-i',
    inputName,
    '-vn',
    '-map',
    '0:a:0',
    '-ar',
    '44100',
    '-ac',
    '2',
    '-c:a',
    'pcm_s16le',
    '-t',
    String(TARGET_DURATION_SEC),
    outputName,
  ])
}

async function mixVoiceWithBgmWasm(ffmpeg, endLog, { bgmWavReady = false } = {}) {
  const t = String(TARGET_DURATION_SEC)
  const logs = endLog

  let code = await decodeToWav(ffmpeg, 'voice.mp3', 'voice-a.wav')
  if (code !== 0) {
    throw new Error(formatFfmpegFailure('配音解码失败', logs()))
  }

  if (!bgmWavReady) {
    code = await decodeToWav(ffmpeg, 'bgm.mp3', 'bgm-a.wav')
    if (code !== 0) {
      throw new Error(formatFfmpegFailure('背景音乐解码失败', logs()))
    }
  }

  const mixFilter = buildBgmMixFilterWasm({})
  code = await ffmpeg.exec([
    '-y',
    '-i',
    'voice-a.wav',
    '-i',
    'bgm-a.wav',
    '-filter_complex',
    mixFilter,
    '-map',
    '[out]',
    '-t',
    t,
    '-c:a',
    'pcm_s16le',
    'voice-mix.wav',
  ])
  if (code !== 0) {
    throw new Error(formatFfmpegFailure('背景音乐混音失败，可尝试选「无 BGM」后重试', logs()))
  }

  return 'voice-mix.wav'
}

/**
 * 在用户设备上用 FFmpeg.wasm 合成 720P 成片
 * @param {object} opts
 * @param {object} opts.prepare - /api/render/prepare 响应
 * @param {{ durationSec: number }[]} opts.clips
 * @param {{ durationSec: number, probedSec?: number, probedRemote?: boolean, file?: File, type?: string, id?: string, url?: string }[]} [opts.clipMeta] 含远程探测结果的素材元数据
 * @param {string[]} [opts.clipUrls] 素材库片段 URL（与 clips 顺序一致）
 * @param {Uint8Array[]} [opts.clipBytes] 本机选择的视频字节（与 clips 顺序一致，优先于 clipUrls）
 * @param {Uint8Array} [opts.bgmBytes] 本机 AI 配乐 MP3（优先，与 mk: 配乐配合）
 * @param {string} [opts.bgmWavUrl] 服务器转好的 WAV
 * @param {string} [opts.bgmUrl] 备用 MP3
 * @param {(percent: number, label: string) => void} [opts.onProgress]
 */
export async function composeVideoOnDevice({
  prepare,
  clips,
  clipMeta = [],
  clipUrls = [],
  clipBytes = [],
  bgmBytes,
  bgmWavUrl,
  bgmUrl,
  onProgress,
}) {
  const report = (percent, label) => onProgress?.(percent, label)
  const w = prepare.width ?? 720
  const h = prepare.height ?? 1280

  const ffmpeg = await loadClientFFmpeg({
    onStatus: (msg) => report(8, msg),
  })

  report(12, '正在写入配音…')
  await ffmpeg.writeFile('voice.mp3', base64ToBytes(prepare.voiceMp3Base64))
  let audioForCompose = 'voice.mp3'

  const clipCount = clips.length
  if (!clipCount) throw new Error('未提供视频素材')

  report(16, `正在加载 ${clipCount} 段视频…`)
  for (let i = 0; i < clipCount; i++) {
    report(16 + Math.round((i / clipCount) * 12), `加载素材 ${i + 1}/${clipCount}…`)
    const meta = clipMeta[i] || {}
    const fromBytes = clipBytes[i]
    const fromUrl = clipUrls[i]
    const data =
      fromBytes instanceof Uint8Array && fromBytes.length
        ? fromBytes
        : fromUrl
          ? await fetchBytes(fromUrl, meta.type && meta.id ? meta : fromUrl)
          : null
    if (!data?.length) throw new Error(`素材 ${i + 1} 为空，请重新选择`)
    await ffmpeg.writeFile(`clip-${i}.mp4`, data)
  }

  report(30, '校验素材可裁切时长…')
  const clipsForPlan = clips.map((c, i) => ({
    path: `clip-${i}`,
    durationSec: Number(c.durationSec) || 0,
  }))
  for (let i = 0; i < clipCount; i++) {
    const meta = clipMeta[i] || {}

    if (shouldSkipWasmDurationProbe(meta)) {
      const probedSec = resolveProbedDurationSec(meta, clipsForPlan[i].durationSec)
      clipsForPlan[i].durationSec = probedSec
      if (probedSec < 0.35) {
        throw new Error(`第 ${i + 1} 段素材时长不足，请换一段更长的视频`)
      }
      continue
    }

    const probe = await probeWasmClipDuration(ffmpeg, `clip-${i}.mp4`)
    throwIfCorruptProbe(probe, i)
    const probed = probe.durationSec
    if (probed != null && probed > 0) {
      clipsForPlan[i].durationSec = Math.min(
        clipsForPlan[i].durationSec || probed,
        probed,
      )
    } else if (clipsForPlan[i].durationSec < 0.35) {
      throw new Error(
        `第 ${i + 1} 段素材无法读取时长，可能文件损坏，请删除后重新选择`,
      )
    }
  }

  const summary = summarizeClipMeta(
    clipsForPlan.map((c) => ({ durationSec: c.durationSec })),
  )
  if (!summary.sufficient) {
    throw new Error(
      summary.message ||
        '素材实际时长不足 30 秒，请减少段数或换更长的视频',
    )
  }

  const endMontageLog = attachFfmpegLogCapture(ffmpeg)
  const { plan, xfadeSec } = planMontage(clipsForPlan)
  const montageXfade = effectiveMontageXfade(plan.length, xfadeSec)
  const firstAttemptUsesXfade = montageUsesXfade(plan.length, montageXfade)
  const montageFilter = buildMontageFilterString(plan, w, h, { xfadeSec: montageXfade })
  await ffmpeg.writeFile('montage-filter.txt', montageFilter)

  const montageArgs = ['-y']
  for (let i = 0; i < plan.length; i++) {
    montageArgs.push('-i', `clip-${i}.mp4`)
  }
  montageArgs.push(
    '-filter_complex_script',
    'montage-filter.txt',
    '-map',
    '[outv]',
    '-t',
    String(TARGET_DURATION_SEC),
    '-an',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-crf',
    '23',
    '-pix_fmt',
    'yuv420p',
    'bg.mp4',
  )

  report(34, firstAttemptUsesXfade ? '正在拼接画面（转场）…' : '正在拼接画面…')
  let montageCode = await ffmpeg.exec(montageArgs)
  if (montageCode !== 0 && plan.length > 1 && firstAttemptUsesXfade) {
    const hardCutFilter = buildMontageFilterString(plan, w, h, { xfadeSec: 0 })
    await ffmpeg.writeFile('montage-filter.txt', hardCutFilter)
    report(36, '转场失败，改硬切重试…')
    montageCode = await ffmpeg.exec(montageArgs)
  }
  if (montageCode !== 0) {
    const montageLogs = endMontageLog()
    const corrupt = detectCorruptClipInLogs(montageLogs)
    if (corrupt) {
      throw new Error(corruptClipUserMessage(corrupt.clipIndex, corrupt.hint))
    }
    throw new Error(
      formatFfmpegFailure(
        '背景拼接失败：素材实际可播放时长可能不足，请减少段数（建议 ≤6 段）或换更长的视频',
        montageLogs,
      ),
    )
  }

  if (prepare.bgmId && prepare.bgmId !== 'none') {
    report(46, '正在混入背景音乐…')
    const endLog = attachFfmpegLogCapture(ffmpeg)
    let bgmWavReady = false
    if (bgmBytes instanceof Uint8Array && bgmBytes.length) {
      await ffmpeg.writeFile('bgm.mp3', bgmBytes)
    } else {
      const wavSource = bgmWavUrl || null
      if (wavSource) {
        const wavData = await fetchBytes(wavSource)
        if (!wavData?.length) {
          throw new Error('背景音乐（WAV）下载失败，请检查网络或改选「无 BGM」')
        }
        await ffmpeg.writeFile('bgm-a.wav', wavData)
        bgmWavReady = true
      } else if (bgmUrl) {
        const mp3Data = await fetchBytes(bgmUrl)
        if (!mp3Data?.length) {
          throw new Error('背景音乐下载失败，请检查网络或改选「无 BGM」')
        }
        await ffmpeg.writeFile('bgm.mp3', mp3Data)
      } else {
        throw new Error('未找到 AI 配乐，请重新生成或改选库内配乐')
      }
    }
    audioForCompose = await mixVoiceWithBgmWasm(ffmpeg, endLog, { bgmWavReady })
  }

  const allSubtitles = prepare.subtitles || []

  report(52, '正在添加字幕…')
  for (const sub of allSubtitles) {
    await ffmpeg.writeFile(sub.filename, base64ToBytes(sub.base64))
  }

  const endComposeLog = attachFfmpegLogCapture(ffmpeg)
  const mood = prepare.mood
  const styleId = prepare.subtitleStyle

  report(58, '正在生成视频，请勿锁屏…')

  if (allSubtitles.length === 0) {
    const code = await muxVideoWithAudio(ffmpeg, {
      videoFile: 'bg.mp4',
      audioFile: audioForCompose,
      outputName: 'out.mp4',
    })
    if (code !== 0) {
      throw new Error(
        formatFfmpegFailure('成片编码失败，请关闭其他标签页后重试', endComposeLog()),
      )
    }
  } else {
    const batches = []
    for (let i = 0; i < allSubtitles.length; i += SUBTITLE_OVERLAY_BATCH) {
      batches.push(allSubtitles.slice(i, i + SUBTITLE_OVERLAY_BATCH))
    }

    let videoLayer = 'bg.mp4'
    for (let b = 0; b < batches.length; b++) {
      const batch = batches[b]
      const isLast = b === batches.length - 1
      const outName = isLast ? 'out.mp4' : `sub-pass-${b}.mp4`
      if (batches.length > 1) {
        report(
          60 + Math.round((b / batches.length) * 8),
          `正在叠加字幕 ${b + 1}/${batches.length}…`,
        )
      }

      let code = await runSubtitleOverlayPass(ffmpeg, {
        baseVideo: videoLayer,
        batch,
        w,
        h,
        mood,
        styleId,
        outputName: outName,
        audioFile: audioForCompose,
        withAudio: isLast,
        applyAtmosphere: b === 0,
        wasmSafeOverlay: false,
      })

      if (code !== 0) {
        const logs = endComposeLog()
        const filterExprFail = /invalid argument|error initializing filter|overlay/i.test(
          logs.join('\n'),
        )
        if (filterExprFail && !isLikelyMemoryError(logs)) {
          code = await runSubtitleOverlayPass(ffmpeg, {
            baseVideo: videoLayer,
            batch,
            w,
            h,
            mood,
            styleId,
            outputName: outName,
            audioFile: audioForCompose,
            withAudio: isLast,
            applyAtmosphere: b === 0,
            wasmSafeOverlay: true,
          })
        }
      }

      if (code !== 0) {
        const logs = endComposeLog()
        if (isLikelyMemoryError(logs)) {
          throw new Error(
            '合成时内存不足：请关闭其他 App/标签页后重试，或减少口播句数；横版逐字已自动限步，仍失败可换竖版字幕',
          )
        }
        throw new Error(formatFfmpegFailure('成片编码失败，请关闭其他标签页后重试', logs))
      }

      if (!isLast) {
        await safeDeleteFfmpegFile(ffmpeg, videoLayer)
        for (const sub of batch) {
          await safeDeleteFfmpegFile(ffmpeg, sub.filename)
        }
        videoLayer = outName
      }
    }
  }

  for (let i = 0; i < clipCount; i++) {
    await safeDeleteFfmpegFile(ffmpeg, `clip-${i}.mp4`)
  }
  await safeDeleteFfmpegFile(ffmpeg, 'bg.mp4')

  report(92, '马上就好…')
  const outData = await ffmpeg.readFile('out.mp4')
  return new Blob([outData], { type: 'video/mp4' })
}
