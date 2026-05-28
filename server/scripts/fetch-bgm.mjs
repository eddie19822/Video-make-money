/**
 * 下载 10 首情感向 BGM（30 秒成片用），写入 server/stock/bgm/
 *
 * 说明：Pexels 开放 API 仅支持图片/视频，不含音乐检索接口。
 * Pexels 站内音乐由 Pixabay 托管，且 Pixabay 亦无公开 Music API。
 * 本脚本从 Mixkit 免版权曲库拉取情感类曲目（Mixkit License），
 * 用 ffmpeg 裁切/淡入淡出为 30 秒，供成片与配音混音。
 *
 * 用法：npm run fetch-bgm
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { resolveFfmpeg } from '../services/ffmpegUtil.mjs'
import { TARGET_DURATION_SEC } from '../services/videoConstants.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const bgmDir = path.join(__dirname, '..', 'stock', 'bgm')
const manifestPath = path.join(__dirname, '..', 'stock', 'bgm-manifest.json')

/** @type {{ id: string, title: string, mood: string, tag: string, mixkitId: number }[]} */
const TRACKS = [
  {
    id: 'bgm-01',
    title: 'Silent Descent',
    mood: 'melancholy',
    tag: '伤感 · 钢琴',
    mixkitId: 614,
  },
  {
    id: 'bgm-02',
    title: 'Wedding 01',
    mood: 'healing',
    tag: '治愈 · 竖琴钢琴',
    mixkitId: 657,
  },
  {
    id: 'bgm-03',
    title: 'Discover',
    mood: 'hopeful',
    tag: '希望 · 弦乐',
    mixkitId: 682,
  },
  {
    id: 'bgm-05',
    title: 'Romantic',
    mood: 'emotional',
    tag: '情感 · 低音提琴',
    mixkitId: 659,
  },
  {
    id: 'bgm-06',
    title: 'Piano Reflection',
    mood: 'melancholy',
    tag: '伤感 · 慢板钢琴',
    mixkitId: 493,
  },
  {
    id: 'bgm-07',
    title: 'Cinematic Drone',
    mood: 'neutral',
    tag: '电影感 · 氛围铺底',
    mixkitId: 587,
  },
  {
    id: 'bgm-08',
    title: 'Strings of Thought',
    mood: 'healing',
    tag: '治愈 · 弦乐',
    mixkitId: 688,
  },
  {
    id: 'bgm-09',
    title: 'Soft Horizon',
    mood: 'hopeful',
    tag: '希望 · 环境音',
    mixkitId: 684,
  },
  {
    id: 'bgm-10',
    title: 'Gentle Dawn',
    mood: 'healing',
    tag: '温柔 · 钢琴晨光',
    mixkitId: 31,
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
  const url = `https://assets.mixkit.co/music/${track.mixkitId}/${track.mixkitId}.mp3`

  const outPath = path.join(bgmDir, filename)
  if (fs.existsSync(outPath)) {
    console.log(`跳过（已存在）: ${filename}`)
    const stat = fs.statSync(outPath)
    manifest.push({
      id: track.id,
      title: track.title,
      mood: track.mood,
      tag: track.tag,
      filename,
      durationSec: TARGET_DURATION_SEC,
      mixkitId: track.mixkitId,
      source: 'mixkit',
      license: 'Mixkit License',
      sourceUrl: `https://mixkit.co/free-stock-music/`,
      bytes: stat.size,
    })
    continue
  }

  console.log(`下载: ${track.title} (${track.id})`)
  try {
    const bytes = await downloadFile(url, rawPath)
    console.log(`  裁切为 ${TARGET_DURATION_SEC}s → ${filename}`)
    await trimToTargetSec(rawPath, outPath)
    fs.unlinkSync(rawPath)

    manifest.push({
      id: track.id,
      title: track.title,
      mood: track.mood,
      tag: track.tag,
      filename,
      durationSec: TARGET_DURATION_SEC,
      mixkitId: track.mixkitId,
      source: 'mixkit',
      license: 'Mixkit License',
      sourceUrl: `https://mixkit.co/free-stock-music/`,
      bytes,
    })
  } catch (e) {
    console.warn(`  失败: ${e.message}`)
    if (fs.existsSync(rawPath)) fs.unlinkSync(rawPath)
    if (fs.existsSync(outPath)) fs.unlinkSync(outPath)
  }
}

fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8')
console.log(`\n完成：${manifest.length} 首 BGM → ${manifestPath}`)

if (manifest.length === 0) {
  process.exit(1)
}
