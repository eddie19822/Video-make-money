/**
 * 用真实字幕渲染逻辑生成样式预览 PNG（public/subtitle-previews/）
 * 运行：node server/scripts/generate-subtitle-previews.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { buildSubtitlePngForStyle } from '../services/subtitleImage.mjs'
import { computeSubtitleOverlayPx } from '../../shared/composeFilters.mjs'
import { SUBTITLE_LAYOUTS } from '../../shared/subtitleStyles.mjs'
import { VIDEO_WIDTH } from '../../shared/videoDimensions.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const OUT_DIR = path.join(__dirname, '../../public/subtitle-previews')

const PREVIEW_W = 216
const PREVIEW_H = 384

const SAMPLE_TEXT = {
  horizontal: '允许自己慢慢好起来',
  vertical: '后来才懂',
}

const PREVIEW_MOOD = {
  horizontal: 'healing',
  vertical: 'melancholy',
}

async function buildMoodBackground(w, h, mood = 'melancholy') {
  const palettes = {
    melancholy: { colors: ['#1a1528', '#0d1218', '#283040'], glow: '#7eb8ff' },
    growth: { colors: ['#2a1f4a', '#120e22', '#4a3a70'], glow: '#c4a1ff' },
    intimacy: { colors: ['#2a1520', '#140a10', '#503040'], glow: '#ff9eb8' },
    healing: { colors: ['#1a2420', '#0e1410', '#3a5048'], glow: '#a8e6cf' },
    reality: { colors: ['#121418', '#080a0c', '#2a3038'], glow: '#ffe566' },
    neutral: { colors: ['#141820', '#0a0c10', '#2a3040'], glow: '#7eb8ff' },
  }
  const p = palettes[mood] ?? palettes.melancholy
  const [c1, c2, c3] = p.colors
  const glow = p.glow
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0.2" y2="1">
      <stop offset="0%" stop-color="${c3}" stop-opacity="0.55"/>
      <stop offset="45%" stop-color="${c1}"/>
      <stop offset="100%" stop-color="${c2}"/>
    </linearGradient>
    <radialGradient id="glow" cx="30%" cy="25%" r="55%">
      <stop offset="0%" stop-color="${glow}" stop-opacity="0.22"/>
      <stop offset="100%" stop-color="${glow}" stop-opacity="0"/>
    </radialGradient>
    <filter id="blur">
      <feGaussianBlur stdDeviation="18"/>
    </filter>
  </defs>
  <rect width="${w}" height="${h}" fill="url(#sky)"/>
  <rect width="${w}" height="${h}" fill="url(#glow)"/>
  <ellipse cx="${w * 0.72}" cy="${h * 0.38}" rx="${w * 0.35}" ry="${h * 0.12}" fill="#000" opacity="0.35" filter="url(#blur)"/>
  <ellipse cx="${w * 0.25}" cy="${h * 0.62}" rx="${w * 0.4}" ry="${h * 0.15}" fill="#4a3860" opacity="0.25" filter="url(#blur)"/>
  <rect x="0" y="${h * 0.7}" width="${w}" height="${h * 0.3}" fill="#000" opacity="0.35"/>
</svg>`
  return sharp(Buffer.from(svg, 'utf8')).png().toBuffer()
}

async function renderPreview(styleId) {
  const text = SAMPLE_TEXT[styleId] ?? '示例字幕'
  const subBuf = await buildSubtitlePngForStyle(text, styleId)
  const subMeta = await sharp(subBuf).metadata()
  const rawW = subMeta.width ?? 1
  const rawH = subMeta.height ?? 1
  const layoutScale = PREVIEW_W / VIDEO_WIDTH
  const subW = Math.max(1, Math.round(rawW * layoutScale))
  const subH = Math.max(1, Math.round(rawH * layoutScale))
  const subScaled = await sharp(subBuf).resize(subW, subH).png().toBuffer()

  const { left, top } = computeSubtitleOverlayPx(styleId, PREVIEW_W, PREVIEW_H, subW, subH)
  const bg = await buildMoodBackground(PREVIEW_W, PREVIEW_H, PREVIEW_MOOD[styleId] ?? 'melancholy')

  return sharp(bg)
    .composite([{ input: subScaled, left, top }])
    .png()
    .toBuffer()
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true })
  for (const style of SUBTITLE_LAYOUTS) {
    const outPath = path.join(OUT_DIR, `${style.id}.png`)
    const buf = await renderPreview(style.id)
    fs.writeFileSync(outPath, buf)
    console.log('wrote', outPath)
  }
  console.log('done')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
