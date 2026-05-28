/**
 * 候选 BGM（与正式 bgm-manifest 不重复），裁切为 30 秒供试听
 * 用法：npm run fetch-bgm-candidates
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { resolveFfmpeg } from '../services/ffmpegUtil.mjs'
import { TARGET_DURATION_SEC } from '../services/videoConstants.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const bgmDir = path.join(__dirname, '..', 'stock', 'bgm-candidates')
const manifestPath = path.join(__dirname, '..', 'stock', 'bgm-candidates-manifest.json')

/** 已上线 mixkitId：614,657,682,659,493,587,688,684,31 */
const TRACKS = [
  { id: 'bgm-cand-01', title: 'Skyline', mood: 'romantic', tag: '情感 · 大提琴钢琴', mixkitId: 601 },
  { id: 'bgm-cand-02', title: 'Possible Dreams', mood: 'hopeful', tag: '希望 · 弦乐钢琴', mixkitId: 599 },
  { id: 'bgm-cand-03', title: 'Classical 7', mood: 'melancholy', tag: '伤感 · 纪录片钢琴', mixkitId: 714 },
  { id: 'bgm-cand-04', title: 'Classical 2', mood: 'hopeful', tag: '希望 · 沉静钢琴', mixkitId: 709 },
  { id: 'bgm-cand-05', title: 'Love in the Air', mood: 'emotional', tag: '情感 · 钢琴弦乐', mixkitId: 41 },
  { id: 'bgm-cand-06', title: 'Classical 6', mood: 'healing', tag: '治愈 · 纪录片钢琴', mixkitId: 713 },
  { id: 'bgm-cand-07', title: 'Wedding Harp', mood: 'healing', tag: '治愈 · 竖琴', mixkitId: 672 },
  { id: 'bgm-cand-08', title: 'Classical 4', mood: 'romantic', tag: '浪漫 · 钢琴', mixkitId: 711 },
  { id: 'bgm-cand-09', title: 'Classical vibes 1', mood: 'melancholy', tag: '伤感 · 古典钢琴', mixkitId: 681 },
  {
    id: 'bgm-cand-10',
    title: 'Forest Mist Whispers',
    mood: 'neutral',
    tag: '氛围 · 钢琴合成',
    mixkitId: 148,
  },
]

fs.mkdirSync(bgmDir, { recursive: true })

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
      else reject(new Error(err.slice(-600) || `ffmpeg exit ${code}`))
    })
  })
}

async function downloadFile(url, dest) {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`下载失败 ${res.status}`)
  const buf = Buffer.from(await res.arrayBuffer())
  fs.writeFileSync(dest, buf)
  return buf.length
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

const manifest = []

for (const track of TRACKS) {
  const rawName = `${track.id}-raw.mp3`
  const filename = `${track.id}.mp3`
  const rawPath = path.join(bgmDir, rawName)
  const outPath = path.join(bgmDir, filename)
  const url = `https://assets.mixkit.co/music/${track.mixkitId}/${track.mixkitId}.mp3`

  if (fs.existsSync(outPath)) {
    console.log(`跳过（已存在）: ${filename}`)
    const stat = fs.statSync(outPath)
    manifest.push({
      ...track,
      filename,
      durationSec: TARGET_DURATION_SEC,
      source: 'mixkit',
      license: 'Mixkit License',
      sourceUrl: 'https://mixkit.co/free-stock-music/mood/emotional/',
      bytes: stat.size,
    })
    continue
  }

  console.log(`下载: ${track.title} (${track.id}, mixkit ${track.mixkitId})`)
  try {
    await downloadFile(url, rawPath)
    console.log(`  裁切为 ${TARGET_DURATION_SEC}s → ${filename}`)
    await trimToTargetSec(rawPath, outPath)
    fs.unlinkSync(rawPath)
    const stat = fs.statSync(outPath)
    manifest.push({
      ...track,
      filename,
      durationSec: TARGET_DURATION_SEC,
      source: 'mixkit',
      license: 'Mixkit License',
      sourceUrl: 'https://mixkit.co/free-stock-music/mood/emotional/',
      bytes: stat.size,
    })
  } catch (e) {
    console.warn(`  失败: ${e.message}`)
    if (fs.existsSync(rawPath)) fs.unlinkSync(rawPath)
    if (fs.existsSync(outPath)) fs.unlinkSync(outPath)
  }
}

fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8')
console.log(`\n完成：${manifest.length} 首候选 BGM → ${manifestPath}`)
if (manifest.length === 0) process.exit(1)
