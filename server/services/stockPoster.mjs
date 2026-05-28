import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { runFfmpeg } from './ffmpegUtil.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const postersDir = path.join(__dirname, '../stock/posters')

export function posterFilePath(stockId) {
  return path.join(postersDir, `${stockId}.jpg`)
}

/** 按需生成竖屏封面（约 240px 宽 JPEG），缓存到 stock/posters/ */
export async function ensureStockPoster(videoPath, stockId) {
  fs.mkdirSync(postersDir, { recursive: true })
  const out = posterFilePath(stockId)
  if (fs.existsSync(out)) return out

  await runFfmpeg(
    [
      '-y',
      '-ss',
      '1',
      '-i',
      videoPath,
      '-frames:v',
      '1',
      '-vf',
      'scale=240:-2',
      '-q:v',
      '6',
      path.basename(out),
    ],
    postersDir,
  )
  return out
}
