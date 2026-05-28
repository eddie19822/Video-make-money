import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const voicesPath = path.join(__dirname, '..', 'data', 'voices.json')

export function loadVoicesData() {
  return JSON.parse(fs.readFileSync(voicesPath, 'utf8'))
}

/** @param {string} resourceId @param {string} speaker */
export function findVoiceEntry(resourceId, speaker) {
  const data = loadVoicesData()
  const list = data.voices?.[resourceId] || []
  return list.find((v) => v.speaker === speaker) ?? null
}
