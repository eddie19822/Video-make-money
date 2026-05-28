import { loadClientFFmpeg } from './ffmpegLoader.js'
import { TARGET_DURATION_SEC } from '../../shared/videoDimensions.mjs'
import { mediaUrl, withAuthHeaders } from '../api.js'

export function uint8ArrayToBase64(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < arr.length; i += chunk) {
    binary += String.fromCharCode(...arr.subarray(i, i + chunk))
  }
  return btoa(binary)
}

/**
 * 将完整配乐 MP3 在本机裁切为成片用 30 秒 MP3
 */
export async function trimBgmAudioToMp3Bytes(sourceBytes, { onStatus } = {}) {
  const ffmpeg = await loadClientFFmpeg({ onStatus })
  await ffmpeg.writeFile('bgm-in.mp3', sourceBytes)
  const code = await ffmpeg.exec([
    '-y',
    '-i',
    'bgm-in.mp3',
    '-vn',
    '-t',
    String(TARGET_DURATION_SEC),
    '-c:a',
    'libmp3lame',
    '-q:a',
    '2',
    'bgm-out.mp3',
  ])
  if (code !== 0) throw new Error('配乐裁切失败')
  const out = await ffmpeg.readFile('bgm-out.mp3')
  return out instanceof Uint8Array ? out : new Uint8Array(out)
}

export async function fetchGeneratedBgmRawBytes(previewUrl) {
  const url = mediaUrl(previewUrl)
  const res = await fetch(url, { headers: withAuthHeaders() })
  if (!res.ok) {
    throw new Error(`下载配乐失败 (${res.status})`)
  }
  return new Uint8Array(await res.arrayBuffer())
}

export async function fetchAndTrimGeneratedBgmPreviewUrl(previewUrl, { onStatus } = {}) {
  onStatus?.('正在下载配乐…')
  const raw = await fetchGeneratedBgmRawBytes(previewUrl)
  onStatus?.('正在处理配乐…')
  return trimBgmAudioToMp3Bytes(raw, { onStatus })
}
