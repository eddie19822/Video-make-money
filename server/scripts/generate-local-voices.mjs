/**
 * 为本地语录 × 预设音色（鸡汤女、深夜播客）批量生成配音并落盘
 *
 *   npm run generate-local-voices
 *   LOCAL_VOICE_SKIP_EXISTING=1 npm run generate-local-voices
 *   LOCAL_VOICE_QUOTE_ID=quote-005 npm run generate-local-voices
 *
 * 输出：server/data/local-voices/{quoteId}/{speaker}.mp3 + .meta.json
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'
import { loadQuoteItems } from '../services/localQuoteLibrary.mjs'
import { LOCAL_PRESET_VOICES } from '../services/localVoiceConstants.mjs'
import { rebuildLocalVoiceManifest, voicesRoot } from '../services/localVoiceLibrary.mjs'
import { synthesizeDoubaoTtsAsync } from '../services/doubaoTtsAsync.mjs'
import { probeAudioDurationSeconds } from '../services/composeVideo.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(__dirname, '..', '..')
dotenv.config({ path: path.join(root, '.env') })

const SKIP_EXISTING = process.env.LOCAL_VOICE_SKIP_EXISTING === '1'
const ONLY_QUOTE_ID = process.env.LOCAL_VOICE_QUOTE_ID?.trim() || ''
const DELAY_MS = Math.max(400, parseInt(process.env.LOCAL_VOICE_DELAY_MS ?? '800', 10) || 800)

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms))
}

async function main() {
  const { isVolcTtsConfigured } = await import('../services/volcTtsAuth.mjs')
  if (!isVolcTtsConfigured()) {
    console.error('未配置豆包 TTS，无法生成本地配音')
    process.exit(1)
  }
  let quotes = loadQuoteItems()
  if (ONLY_QUOTE_ID) {
    quotes = quotes.filter((q) => q.id === ONLY_QUOTE_ID)
    if (quotes.length === 0) {
      console.error('未找到语录:', ONLY_QUOTE_ID)
      process.exit(1)
    }
  }

  if (quotes.length === 0) {
    console.error('本地语录为空，请先执行 npm run seed-quote-library')
    process.exit(1)
  }

  fs.mkdirSync(voicesRoot, { recursive: true })

  let created = 0
  let skipped = 0
  let failed = 0

  for (const quoteItem of quotes) {
    const quoteDir = path.join(voicesRoot, quoteItem.id)
    fs.mkdirSync(quoteDir, { recursive: true })

    for (const preset of LOCAL_PRESET_VOICES) {
      const audioPath = path.join(quoteDir, `${preset.speaker}.mp3`)
      const metaPath = path.join(quoteDir, `${preset.speaker}.meta.json`)

      if (SKIP_EXISTING && fs.existsSync(audioPath) && fs.existsSync(metaPath)) {
        skipped += 1
        console.log(`跳过 ${quoteItem.id} · ${preset.name}`)
        continue
      }

      const label = `${quoteItem.id} · ${preset.name}`
      console.log(`合成 ${label}…`)

      try {
        const tts = await synthesizeDoubaoTtsAsync({
          resourceId: preset.resourceId,
          speaker: preset.speaker,
          text: quoteItem.quote,
          onProgress: (pct, msg) => {
            process.stdout.write(`\r  [${pct}%] ${msg}`.padEnd(60))
          },
        })
        process.stdout.write('\n')

        fs.writeFileSync(audioPath, tts.audio)

        let durationSec = null
        try {
          durationSec = await probeAudioDurationSeconds(audioPath)
        } catch {
          /* optional */
        }

        const meta = {
          quoteId: quoteItem.id,
          quoteIndex: quoteItem.index,
          speaker: preset.speaker,
          resourceId: preset.resourceId,
          name: preset.name,
          mood: quoteItem.mood,
          charCount: quoteItem.charCount,
          durationSec,
          timedCues: tts.timedCues,
          cueCount: tts.timedCues?.length ?? 0,
          source: tts.source,
          taskId: tts.taskId ?? null,
          generatedAt: new Date().toISOString(),
        }
        fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2), 'utf8')
        created += 1
        console.log(`  ✓ ${label} (${durationSec?.toFixed(1) ?? '?'}s, ${meta.cueCount} 句)`)
      } catch (e) {
        failed += 1
        console.error(`  ✗ ${label}:`, e.message)
      }

      await sleep(DELAY_MS)
    }
  }

  const manifest = rebuildLocalVoiceManifest()
  console.log('\n完成')
  console.log(`  新建: ${created}  跳过: ${skipped}  失败: ${failed}`)
  console.log(`   manifest: ${manifest.voiceFiles}/${manifest.quoteCount * LOCAL_PRESET_VOICES.length} 个配音文件`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
