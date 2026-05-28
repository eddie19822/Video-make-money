/**
 * 为 voices.json 中全部音色预生成试听 MP3（固定短句）
 *
 *   npm run generate-voice-previews
 *   VOICE_PREVIEW_SKIP_EXISTING=1 npm run generate-voice-previews
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'
import { synthesizeVoicePreview } from '../services/voicePreview.mjs'
import { isDashscopeTtsConfigured } from '../services/aliyunCosyVoiceTts.mjs'
import {
  loadVoicesCatalog,
  voicePreviewFilePath,
  voicePreviewsRoot,
  rebuildVoicePreviewManifest,
  VOICE_PREVIEW_TEXT,
} from '../services/voicePreviewLibrary.mjs'
const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(__dirname, '..', '..')
dotenv.config({ path: path.join(root, '.env') })

const SKIP_EXISTING = process.env.VOICE_PREVIEW_SKIP_EXISTING === '1'
const DELAY_MS = Math.max(300, parseInt(process.env.VOICE_PREVIEW_DELAY_MS ?? '600', 10) || 600)

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms))
}

/** 豆包 1.0 等资源不可用时，从 local-voices 任一条语录拷贝同 speaker 的 MP3 */
function tryCopyFromLocalVoices(speaker, outPath) {
  const localRoot = path.join(__dirname, '..', 'data', 'local-voices')
  if (!fs.existsSync(localRoot)) return false
  for (const dir of fs.readdirSync(localRoot)) {
    const src = path.join(localRoot, dir, `${speaker}.mp3`)
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, outPath)
      return true
    }
  }
  return false
}

async function main() {
  const { isVolcTtsConfigured } = await import('../services/volcTtsAuth.mjs')
  if (!isVolcTtsConfigured() && !isDashscopeTtsConfigured()) {
    console.error(
      '未配置配音：豆包（VOLC_TTS_APP_ID + VOLC_TTS_ACCESS_TOKEN）或阿里云（DASHSCOPE_API_KEY）',
    )
    process.exit(1)
  }

  const catalog = loadVoicesCatalog()
  if (catalog.length === 0) {
    console.error('voices.json 无音色')
    process.exit(1)
  }

  fs.mkdirSync(voicePreviewsRoot, { recursive: true })
  console.log(`试听文案: ${VOICE_PREVIEW_TEXT}`)
  console.log(`共 ${catalog.length} 个音色\n`)

  let created = 0
  let skipped = 0
  let failed = 0

  for (const v of catalog) {
    const outPath = voicePreviewFilePath(v.resourceId, v.speaker)
    fs.mkdirSync(path.dirname(outPath), { recursive: true })

    if (SKIP_EXISTING && fs.existsSync(outPath)) {
      skipped += 1
      console.log(`跳过 ${v.name} (${v.resourceId})`)
      continue
    }

    const label = `${v.name} · ${v.resourceId}`
    console.log(`合成 ${label}…`)

    try {
      const { audio, source } = await synthesizeVoicePreview({
        resourceId: v.resourceId,
        speaker: v.speaker,
      })
      fs.writeFileSync(outPath, audio)
      created += 1
      console.log(
        `  ✓ ${(audio.length / 1024).toFixed(1)} KB (${source}) → ${path.relative(root, outPath)}`,
      )
    } catch (e) {
      if (tryCopyFromLocalVoices(v.speaker, outPath)) {
        created += 1
        console.warn(
          `  ⚠ API 失败，已用 local-voices 同音色 MP3 兜底（${e instanceof Error ? e.message : e}）`,
        )
      } else {
        failed += 1
        console.error(`  ✗ ${e instanceof Error ? e.message : e}`)
      }
    }

    await sleep(DELAY_MS)
  }

  const manifest = rebuildVoicePreviewManifest()
  console.log('\n---')
  console.log(`新建 ${created}，跳过 ${skipped}，失败 ${failed}`)
  console.log(`manifest: ${manifest.fileCount}/${manifest.voiceCount} 条`)
  if (failed > 0) process.exit(1)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
