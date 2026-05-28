/** FFmpeg 日志里常见的「素材文件不可用」特征 */
const CORRUPT_LINE_RE =
  /moov atom not found|invalid data found when processing input|error opening input|could not find codec parameters|file format not recognized|partial file|truncated|no decoder/i

/**
 * 从 FFmpeg 日志中识别损坏/未下完的 clip-N.mp4
 * @param {string[]} logs
 * @returns {{ clipIndex: number | null, hint: string } | null}
 */
export function detectCorruptClipInLogs(logs) {
  const lines = Array.isArray(logs) ? logs : []
  if (!lines.length) return null

  const joined = lines.join('\n')
  if (!CORRUPT_LINE_RE.test(joined)) return null

  let clipIndex = null
  for (const line of lines) {
    const m = line.match(/clip-(\d+)\.mp4/i)
    if (m) {
      clipIndex = Number(m[1])
      break
    }
  }

  let hint = '无法解码'
  if (/moov atom not found/i.test(joined)) {
    hint = '视频未完整下载或录制未结束'
  } else if (/invalid data found when processing input/i.test(joined)) {
    hint = '文件不是有效的 MP4'
  } else if (/error opening input/i.test(joined)) {
    hint = '无法打开视频文件'
  }

  return { clipIndex, hint }
}

/**
 * @param {number | null} clipIndex 0-based，与 clip-N 一致
 * @param {string} hint
 */
export function corruptClipUserMessage(clipIndex, hint) {
  const detail = hint ? `（${hint}）` : ''
  if (clipIndex != null && Number.isFinite(clipIndex)) {
    return `第 ${clipIndex + 1} 段素材文件损坏或未下载完整${detail}，请删除该段后重新选择`
  }
  return `有素材文件损坏或未下载完整${detail}，请逐一更换后重试`
}
