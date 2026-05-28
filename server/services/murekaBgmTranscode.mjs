/**
 * 下载 Mureka 音频并在临时目录裁切为 30 秒 MP3（不落盘到项目 data 目录）
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { TARGET_DURATION_SEC } from '../../shared/videoDimensions.mjs'
import { runFfmpeg } from './ffmpegUtil.mjs'

export async function downloadAndTrimInstrumentalToMp3Buffer(audioUrl) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mureka-bgm-'))
  const rawName = `raw-${randomUUID()}.mp3`
  const outName = `out-${randomUUID()}.mp3`
  const rawPath = path.join(tmp, rawName)
  const outPath = path.join(tmp, outName)

  try {
    const res = await fetch(audioUrl, { signal: AbortSignal.timeout(120000) })
    if (!res.ok) throw new Error(`下载生成配乐失败 (${res.status})`)
    fs.writeFileSync(rawPath, Buffer.from(await res.arrayBuffer()))

    await runFfmpeg(
      [
        '-y',
        '-i',
        rawName,
        '-vn',
        '-t',
        TARGET_DURATION_SEC.toFixed(3),
        '-c:a',
        'libmp3lame',
        '-q:a',
        '2',
        outName,
      ],
      tmp,
    )

    if (!fs.existsSync(outPath)) throw new Error('配乐裁切失败')
    return fs.readFileSync(outPath)
  } finally {
    try {
      fs.rmSync(tmp, { recursive: true, force: true })
    } catch {
      /* ignore */
    }
  }
}
