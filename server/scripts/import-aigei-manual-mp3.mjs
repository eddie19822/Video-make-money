/**
 * 手动从爱给网下载的 mp3 放入 inbox，自动裁 30 秒并写入候选目录
 *
 * 1. 在爱给网曲目页点击「下载」保存 mp3
 * 2. 将文件复制到 server/stock/bgm-aigei-candidates/inbox/
 *    文件名建议包含 manifest 中的 itemCode，如 an_jing_wen_qin_64.mp3
 * 3. 运行：npm run import-aigei-manual
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { resolveFfmpeg } from '../services/ffmpegUtil.mjs'
import { TARGET_DURATION_SEC } from '../services/videoConstants.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const bgmDir = path.join(__dirname, '..', 'stock', 'bgm-aigei-candidates')
const inboxDir = path.join(bgmDir, 'inbox')
const manifestPath = path.join(__dirname, '..', 'stock', 'bgm-aigei-candidates-manifest.json')

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const ff = spawn(resolveFfmpeg(), args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let err = ''
    ff.stderr?.on('data', (d) => {
      err += d.toString()
    })
    ff.on('error', reject)
    ff.on('close', (code) => {
      if (code === 0) resolve()
      else reject(new Error(err.slice(-400) || `ffmpeg exit ${code}`))
    })
  })
}

async function trimToTargetSec(src, dest) {
  const t = TARGET_DURATION_SEC
  const fadeOut = Math.max(1, t - 2)
  await runFfmpeg([
    '-y',
    '-i',
    src,
    '-t',
    String(t),
    '-af',
    `afade=t=in:st=0:d=2,afade=t=out:st=${fadeOut}:d=2`,
    '-c:a',
    'libmp3lame',
    '-q:a',
    '2',
    dest,
  ])
}

const data = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
const tracks = Array.isArray(data) ? data : data.tracks || []
fs.mkdirSync(inboxDir, { recursive: true })

const files = fs.readdirSync(inboxDir).filter((f) => /\.(mp3|wav|m4a)$/i.test(f))
if (!files.length) {
  console.error(`请将爱给网下载的音频放到：\n  ${inboxDir}`)
  process.exit(1)
}

let ok = 0
for (const track of tracks) {
  const match =
    files.find((f) => f.includes(track.itemCode)) ||
    files.find((f) => f.includes(track.resId)) ||
    files[tracks.indexOf(track)]
  if (!match) continue
  const src = path.join(inboxDir, match)
  const dest = path.join(bgmDir, track.filename)
  console.log(`${match} → ${track.filename}`)
  await trimToTargetSec(src, dest)
  track.hasLocalPreview = true
  track.durationSec = TARGET_DURATION_SEC
  track.bytes = fs.statSync(dest).size
  ok++
}

const payload = { ...data, tracks: Array.isArray(data) ? undefined : tracks, importedAt: new Date().toISOString() }
if (!Array.isArray(data)) fs.writeFileSync(manifestPath, JSON.stringify(payload, null, 2), 'utf8')
console.log(`\n已导入 ${ok} 首。试听：npm run preview-aigei-bgm`)
