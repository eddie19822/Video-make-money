import { FFmpeg } from '@ffmpeg/ffmpeg'
import { toBlobURL } from '@ffmpeg/util'

let ffmpegInstance = null
let loadPromise = null

const CORE_VERSION = '0.12.6'

/**
 * 单例加载 FFmpeg.wasm（PC / 手机浏览器共用，首次约 20MB）
 */
export function loadClientFFmpeg({ onStatus } = {}) {
  if (ffmpegInstance?.loaded) return Promise.resolve(ffmpegInstance)
  if (loadPromise) return loadPromise

  loadPromise = (async () => {
    onStatus?.('正在加载合成引擎…')
    const ffmpeg = new FFmpeg()
    ffmpeg.on('log', ({ message }) => {
      if (message?.includes('Error') || message?.includes('error')) {
        onStatus?.(message.slice(-120))
      }
    })

    const baseURL = `https://cdn.jsdelivr.net/npm/@ffmpeg/core@${CORE_VERSION}/dist/esm`
    await ffmpeg.load({
      coreURL: await toBlobURL(`${baseURL}/ffmpeg-core.js`, 'text/javascript'),
      wasmURL: await toBlobURL(`${baseURL}/ffmpeg-core.wasm`, 'application/wasm'),
    })

    ffmpegInstance = ffmpeg
    onStatus?.('合成引擎已就绪')
    return ffmpeg
  })().catch((e) => {
    loadPromise = null
    throw e
  })

  return loadPromise
}

export function resetClientFFmpeg() {
  ffmpegInstance = null
  loadPromise = null
}
