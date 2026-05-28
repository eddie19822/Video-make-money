export function makeVideoFilename() {
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')
  return `视频vlog-${stamp}.mp4`
}

/** iOS / 部分 Android 是否支持用系统分享面板保存视频文件 */
export function canUseNativeVideoShare() {
  if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') {
    return false
  }
  try {
    const probe = new File([], 'probe.mp4', { type: 'video/mp4' })
    return navigator.canShare({ files: [probe] })
  } catch {
    return false
  }
}

/**
 * 优先调起系统分享（iPhone 可选「存储到照片」「存储到文件」等），否则走浏览器下载
 * @returns {{ method: 'share' | 'download' | 'cancelled' }}
 */
export async function saveVideoToDevice(blob, filename = makeVideoFilename()) {
  if (!blob?.size) throw new Error('视频数据为空')

  const file = new File([blob], filename, { type: 'video/mp4' })

  if (canUseNativeVideoShare()) {
    try {
      await navigator.share({
        files: [file],
        title: '视频vlog',
      })
      return { method: 'share' }
    } catch (e) {
      if (e?.name === 'AbortError') return { method: 'cancelled' }
    }
  }

  const url = URL.createObjectURL(blob)
  try {
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    a.rel = 'noopener'
    document.body.appendChild(a)
    a.click()
    a.remove()
    return { method: 'download' }
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function resolveVideoBlob(item) {
  if (item?.videoBlob instanceof Blob) return item.videoBlob
  const url = item?.downloadUrl
  if (!url) throw new Error('没有可保存的视频')
  if (url.startsWith('blob:')) {
    const res = await fetch(url)
    if (!res.ok) throw new Error('读取视频失败')
    return res.blob()
  }
  const res = await fetch(url)
  if (!res.ok) throw new Error('下载失败，请刷新后重试')
  return res.blob()
}
