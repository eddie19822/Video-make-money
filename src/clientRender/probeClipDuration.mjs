import {
  detectCorruptClipInLogs,
  corruptClipUserMessage,
} from '../../shared/ffmpegClipErrors.mjs'

/**
 * 用浏览器读取远程/同源视频的真实时长（秒），用于合成前校验。
 */
/**
 * 从 FFmpeg.wasm 日志解析素材时长与是否损坏
 * @returns {{ durationSec: number | null, corrupt: boolean, clipIndex: number | null, hint: string }}
 */
export async function probeWasmClipDuration(ffmpeg, inputName) {
  const logs = []
  const onLog = ({ message }) => {
    if (message) logs.push(message)
  }
  ffmpeg.on('log', onLog)
  try {
    await ffmpeg.exec(['-hide_banner', '-i', inputName, '-f', 'null', '-'])
  } catch {
    /* 探测时 exit code 可能非 0 */
  }
  ffmpeg.off('log', onLog)

  const corruptIssue = detectCorruptClipInLogs(logs)
  if (corruptIssue) {
    const m = String(inputName || '').match(/clip-(\d+)\.mp4/i)
    const clipIndex =
      corruptIssue.clipIndex ??
      (m ? Number(m[1]) : null)
    return {
      durationSec: null,
      corrupt: true,
      clipIndex,
      hint: corruptIssue.hint,
    }
  }

  for (const line of logs) {
    const dur = line.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/)
    if (dur) {
      const durationSec =
        Number(dur[1]) * 3600 + Number(dur[2]) * 60 + Number(dur[3])
      return {
        durationSec,
        corrupt: false,
        clipIndex: null,
        hint: '',
      }
    }
  }

  return { durationSec: null, corrupt: false, clipIndex: null, hint: '' }
}

/** 探测失败且日志显示损坏时抛出可读错误 */
export function throwIfCorruptProbe(probe, fallbackIndex) {
  if (!probe?.corrupt) return
  const idx = probe.clipIndex ?? fallbackIndex ?? null
  throw new Error(corruptClipUserMessage(idx, probe.hint))
}

export function probeVideoUrlDuration(url, timeoutMs = 20000) {
  const src = String(url || '').trim()
  if (!src) return Promise.reject(new Error('视频地址为空'))

  return new Promise((resolve, reject) => {
    const video = document.createElement('video')
    video.preload = 'metadata'
    video.muted = true
    video.playsInline = true

    let settled = false
    const finish = (fn, value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      video.removeAttribute('src')
      try {
        video.load()
      } catch {
        /* ignore */
      }
      fn(value)
    }

    const timer = setTimeout(() => {
      finish(reject, new Error('读取视频时长超时，请换一段素材或检查网络'))
    }, timeoutMs)

    video.onloadedmetadata = () => {
      const dur = video.duration
      if (!Number.isFinite(dur) || dur <= 0) {
        finish(reject, new Error('无法读取视频时长'))
        return
      }
      finish(resolve, dur)
    }
    video.onerror = () => {
      finish(reject, new Error('无法读取视频时长'))
    }
    video.src = src
  })
}
