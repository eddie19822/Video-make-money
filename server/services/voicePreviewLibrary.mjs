import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
/** 试听固定短句（约 3–4 秒） */
export const VOICE_PREVIEW_TEXT =
  process.env.VOLC_TTS_PREVIEW_TEXT?.trim() ||
  '有些路，只能一个人走；有些话语，说给自己听。'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
export const voicePreviewsRoot = path.join(__dirname, '..', 'data', 'voice-previews')
const voicesPath = path.join(__dirname, '..', 'data', 'voices.json')
const manifestPath = path.join(voicePreviewsRoot, 'manifest.json')

export function loadVoicesCatalog() {
  const data = JSON.parse(fs.readFileSync(voicesPath, 'utf8'))
  const resources = data.resources?.length
    ? data.resources
    : Object.keys(data.voices || {}).map((id) => ({ id, label: id }))

  const entries = []
  for (const res of resources) {
    for (const v of data.voices?.[res.id] || []) {
      entries.push({
        resourceId: res.id,
        resourceLabel: res.label,
        speaker: v.speaker,
        name: v.name,
        tag: v.tag,
      })
    }
  }
  return entries
}

export function voicePreviewFilePath(resourceId, speaker) {
  return path.join(voicePreviewsRoot, resourceId, `${speaker}.mp3`)
}

export function readLocalVoicePreview({ resourceId, speaker }) {
  const file = voicePreviewFilePath(resourceId, speaker)
  if (!fs.existsSync(file)) return null
  return {
    audio: fs.readFileSync(file),
    source: 'local',
    path: file,
  }
}

export function getVoicePreviewStats() {
  const catalog = loadVoicesCatalog()
  let files = 0
  for (const v of catalog) {
    if (fs.existsSync(voicePreviewFilePath(v.resourceId, v.speaker))) files += 1
  }
  return {
    catalogCount: catalog.length,
    fileCount: files,
    complete: catalog.length > 0 && files >= catalog.length,
    previewText: VOICE_PREVIEW_TEXT,
    root: voicePreviewsRoot,
  }
}

export function rebuildVoicePreviewManifest() {
  const catalog = loadVoicesCatalog()
  const generatedAt = new Date().toISOString()
  const entries = catalog.map((v) => {
    const file = voicePreviewFilePath(v.resourceId, v.speaker)
    const exists = fs.existsSync(file)
    return {
      ...v,
      audioFile: exists ? path.relative(voicePreviewsRoot, file) : null,
      bytes: exists ? fs.statSync(file).size : 0,
    }
  })

  const manifest = {
    version: 1,
    previewText: VOICE_PREVIEW_TEXT,
    generatedAt,
    voiceCount: catalog.length,
    fileCount: entries.filter((e) => e.audioFile).length,
    entries,
  }

  fs.mkdirSync(voicePreviewsRoot, { recursive: true })
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8')
  return manifest
}

export function loadVoicePreviewManifest() {
  if (!fs.existsSync(manifestPath)) {
    return rebuildVoicePreviewManifest()
  }
  try {
    return JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  } catch {
    return rebuildVoicePreviewManifest()
  }
}
