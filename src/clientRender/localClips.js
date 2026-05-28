const MAX_BYTES = 120 * 1024 * 1024

export function isLocalVideoFile(file) {
  return /^video\//.test(file?.type || '') || /\.(mp4|mov|webm)$/i.test(file?.name || '')
}

/** 从本机文件截取一帧 JPEG 作封面（约几十 KB） */
export function captureVideoPoster(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    video.preload = 'auto'
    video.setAttribute('playsinline', '')

    const cleanup = () => URL.revokeObjectURL(url)

    const drawFrame = () => {
      try {
        const w = 240
        const h = Math.max(1, Math.round((w * video.videoHeight) / video.videoWidth) || 426)
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        canvas.getContext('2d')?.drawImage(video, 0, 0, w, h)
        const dataUrl = canvas.toDataURL('image/jpeg', 0.72)
        cleanup()
        resolve(dataUrl)
      } catch (e) {
        cleanup()
        reject(e)
      }
    }

    const seekAndCapture = () => {
      const seekTo = Math.min(0.15, Math.max(0.01, (video.duration || 0.5) * 0.05))
      const onSeeked = () => {
        video.removeEventListener('seeked', onSeeked)
        drawFrame()
      }
      video.addEventListener('seeked', onSeeked)
      try {
        video.currentTime = seekTo
      } catch {
        drawFrame()
      }
    }

    video.onloadeddata = () => {
      if (video.videoWidth > 0) {
        seekAndCapture()
        return
      }
      seekAndCapture()
    }
    video.onerror = () => {
      cleanup()
      reject(new Error(`无法读取视频：${file.name}`))
    }
    video.src = url
    video.load()
  })
}

export function probeVideoFileDuration(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const video = document.createElement('video')
    video.preload = 'metadata'
    const cleanup = () => URL.revokeObjectURL(url)
    video.onloadedmetadata = () => {
      const dur = video.duration
      cleanup()
      if (!Number.isFinite(dur) || dur <= 0) {
        reject(new Error(`无法读取视频时长：${file.name}`))
        return
      }
      resolve(dur)
    }
    video.onerror = () => {
      cleanup()
      reject(new Error(`无法读取视频：${file.name}`))
    }
    video.src = url
  })
}

/** @param {FileList|File[]} fileList */
export async function readLocalVideoFiles(fileList) {
  const files = [...(fileList || [])].filter(Boolean)
  const added = []
  for (const file of files) {
    if (!isLocalVideoFile(file)) {
      throw new Error('仅支持视频文件（mp4 / mov / webm）')
    }
    if (file.size > MAX_BYTES) {
      throw new Error(`${file.name} 超过 120MB 上限`)
    }
    const durationSec = await probeVideoFileDuration(file)
    const previewUrl = URL.createObjectURL(file)
    let posterUrl = null
    try {
      posterUrl = await captureVideoPoster(file)
    } catch {
      posterUrl = null
    }
    added.push({
      id: crypto.randomUUID(),
      file,
      originalName: file.name,
      durationSec,
      previewUrl,
      posterUrl,
    })
  }
  return added
}

export async function fileToUint8Array(file) {
  const buf = await file.arrayBuffer()
  return new Uint8Array(buf)
}

export function revokeLocalClipPreview(clip) {
  if (clip?.previewUrl?.startsWith('blob:')) {
    URL.revokeObjectURL(clip.previewUrl)
  }
  if (clip?.posterUrl?.startsWith('blob:')) {
    URL.revokeObjectURL(clip.posterUrl)
  }
}
