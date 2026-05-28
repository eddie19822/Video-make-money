/**
 * 为缺少句级时间轴的本地配音补写 timedCues（保留已有 mp3，仅重拉异步 TTS 元数据并覆盖 meta）
 *
 *   npm run backfill-local-voice-cues
 *   LOCAL_VOICE_QUOTE_ID=quote-001 npm run backfill-local-voice-cues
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

const ONLY_QUOTE_ID = process.env.LOCAL_VOICE_QUOTE_ID?.trim() || ''
const ONLY_SPEAKER = process.env.LOCAL_VOICE_SPEAKER?.trim() || ''
const DELAY_MS = Math.max(400, parseInt(process.env.LOCAL_VOICE_DELAY_MS ?? '800', 10) || 800)

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms))
}

async function main() {
  const { isVolcTtsConfigured } = await import('../services/volcTtsAuth.mjs')
  if (!isVolcTtsConfigured()) {
    console.error('未配置豆包 TTS')
    process.exit(1)
  }

  let quotes = loadQuoteItems()
  if (ONLY_QUOTE_ID) quotes = quotes.filter((q) => q.id === ONLY_QUOTE_ID)

  let updated = 0
  let skipped = 0

  for (const quoteItem of quotes) {
    for (const preset of LOCAL_PRESET_VOICES) {
      if (ONLY_SPEAKER && preset.speaker !== ONLY_SPEAKER) continue

      const audioPath = path.join(voicesRoot, quoteItem.id, `${preset.speaker}.mp3`)
      const metaPath = path.join(voicesRoot, quoteItem.id, `${preset.speaker}.meta.json`)
      if (!fs.existsSync(audioPath)) continue

      let existing = null
      if (fs.existsSync(metaPath)) {
        try {
          existing = JSON.parse(fs.readFileSync(metaPath, 'utf8'))
        } catch {
          /* ignore */
        }
      }
      if (existing?.timedCues?.length) {
        skipped += 1
        continue
      }

      const label = `${quoteItem.id} · ${preset.name}`
      console.log(`补时间轴 ${label}…`)

      try {
        const tts = await synthesizeDoubaoTtsAsync({
          resourceId: preset.resourceId,
          speaker: preset.speaker,
          text: quoteItem.quote,
        })
        fs.writeFileSync(audioPath, tts.audio)

        let durationSec = null
        try {
          durationSec = await probeAudioDurationSeconds(audioPath)
        } catch {
          /* optional */
        }

        const meta = {
          ...(existing || {}),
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
        updated += 1
        console.log(`  ✓ ${label}（${meta.cueCount} 句）`)
      } catch (e) {
        console.error(`  ✗ ${label}:`, e.message)
      }

      await sleep(DELAY_MS)
    }
  }

  rebuildLocalVoiceManifest()
  console.log(`\n完成：更新 ${updated}，跳过 ${skipped}（已有时间轴）`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
