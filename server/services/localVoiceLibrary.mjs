import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadQuoteItems, normalizeQuoteKey, getLocalQuoteById } from './localQuoteLibrary.mjs'
import {
  LOCAL_PRESET_VOICES,
  LOCAL_PRESET_SPEAKER_IDS,
  findPresetVoice,
} from './localVoiceConstants.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const voicesRoot = path.join(__dirname, '..', 'data', 'local-voices')
const manifestPath = path.join(voicesRoot, 'manifest.json')

function voiceFilePaths(quoteId, speaker) {
  const dir = path.join(voicesRoot, quoteId)
  return {
    dir,
    audio: path.join(dir, `${speaker}.mp3`),
    meta: path.join(dir, `${speaker}.meta.json`),
  }
}

function loadManifest() {
  if (!fs.existsSync(manifestPath)) {
    return { version: 1, speakers: LOCAL_PRESET_VOICES, entries: [] }
  }
  try {
    return JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  } catch {
    return { version: 1, speakers: LOCAL_PRESET_VOICES, entries: [] }
  }
}

/**
 * 解析本地预生成配音（仅鸡汤女 / 深夜播客）：
 * 调用方应先确认 isLocalLibraryQuote；需 quoteId 或文案精确匹配库内条目。
 * @returns {{ audio: Buffer, timedCues: object[]|null, source: string, quoteId: string, speaker: string } | null}
 */
export function resolveLocalVoice({ quoteId, quoteText, speaker }) {
  if (!speaker || !LOCAL_PRESET_SPEAKER_IDS.has(speaker)) {
    return null
  }

  const textKey = quoteText ? normalizeQuoteKey(quoteText) : ''
  let resolvedId = quoteId || null

  if (!resolvedId && textKey) {
    const hit = loadQuoteItems().find(
      (i) => normalizeQuoteKey(i.quote) === textKey,
    )
    resolvedId = hit?.id ?? null
  }

  if (!resolvedId) return null

  const quoteItem = getLocalQuoteById(resolvedId)
  if (!quoteItem) return null

  if (textKey && normalizeQuoteKey(quoteItem.quote) !== textKey) {
    return null
  }

  const { audio: audioPath, meta: metaPath } = voiceFilePaths(resolvedId, speaker)
  if (!fs.existsSync(audioPath)) {
    return null
  }

  const audio = fs.readFileSync(audioPath)
  let timedCues = null
  if (fs.existsSync(metaPath)) {
    try {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'))
      if (Array.isArray(meta.timedCues) && meta.timedCues.length > 0) {
        timedCues = meta.timedCues
      }
    } catch {
      /* ignore broken meta */
    }
  }

  return {
    audio,
    timedCues,
    source: timedCues?.length ? 'local' : 'local-sse',
    quoteId: resolvedId,
    speaker,
  }
}

export function getLocalVoiceStats() {
  const quotes = loadQuoteItems()
  const expected = quotes.length * LOCAL_PRESET_VOICES.length
  let voiceFiles = 0
  const byQuote = []

  for (const q of quotes) {
    const voices = []
    for (const preset of LOCAL_PRESET_VOICES) {
      const { audio } = voiceFilePaths(q.id, preset.speaker)
      if (fs.existsSync(audio)) {
        voiceFiles += 1
        voices.push(preset.speaker)
      }
    }
    byQuote.push({ quoteId: q.id, voices })
  }

  return {
    quoteCount: quotes.length,
    presetSpeakers: LOCAL_PRESET_VOICES.length,
    voiceFiles,
    expected,
    complete: expected > 0 && voiceFiles >= expected,
    speakers: LOCAL_PRESET_VOICES,
    manifest: loadManifest(),
  }
}

export function rebuildLocalVoiceManifest() {
  const quotes = loadQuoteItems()
  const generatedAt = new Date().toISOString()
  const entries = quotes.map((q) => {
    const voices = []
    for (const preset of LOCAL_PRESET_VOICES) {
      const { audio, meta } = voiceFilePaths(q.id, preset.speaker)
      if (!fs.existsSync(audio)) continue
      let metaData = {}
      if (fs.existsSync(meta)) {
        try {
          metaData = JSON.parse(fs.readFileSync(meta, 'utf8'))
        } catch {
          /* ignore */
        }
      }
      voices.push({
        speaker: preset.speaker,
        resourceId: preset.resourceId,
        name: preset.name,
        audioFile: `${preset.speaker}.mp3`,
        metaFile: `${preset.speaker}.meta.json`,
        durationSec: metaData.durationSec ?? null,
        cueCount: metaData.timedCues?.length ?? 0,
      })
    }
    return { quoteId: q.id, quoteIndex: q.index, mood: q.mood, voices }
  })

  const manifest = {
    version: 1,
    generatedAt,
    quoteCount: quotes.length,
    speakers: LOCAL_PRESET_VOICES,
    voiceFiles: entries.reduce((n, e) => n + e.voices.length, 0),
    entries,
  }

  fs.mkdirSync(voicesRoot, { recursive: true })
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8')
  return manifest
}

export { voicesRoot, findPresetVoice, LOCAL_PRESET_VOICES, LOCAL_PRESET_SPEAKER_IDS }
