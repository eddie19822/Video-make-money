import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const stockDir = path.join(__dirname, '..', 'stock')
const manifestPath = path.join(stockDir, 'bgm-manifest.json')
const bgmDir = path.join(stockDir, 'bgm')

export function loadBgmManifest() {
  if (!fs.existsSync(manifestPath)) return []
  try {
    return JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  } catch {
    return []
  }
}

const MOOD_BGM_ID_PREFIX = 'mood-bgm-'

export function isMoodBgmId(bgmId) {
  return String(bgmId || '').startsWith(MOOD_BGM_ID_PREFIX)
}

/** 写入/替换库内情绪配乐（情绪音乐1–5） */
export function replaceMoodBgmEntries(entries) {
  const rest = loadBgmManifest().filter((t) => !isMoodBgmId(t.id))
  const merged = [...rest, ...entries]
  fs.mkdirSync(bgmDir, { recursive: true })
  fs.writeFileSync(manifestPath, `${JSON.stringify(merged, null, 2)}\n`, 'utf8')
  return merged
}

export function resolveBgmPath(bgmId) {
  if (!bgmId || bgmId === 'none') return null
  const item = loadBgmManifest().find((b) => b.id === bgmId)
  if (!item) throw new Error(`未找到背景音乐：${bgmId}`)
  const file = path.join(bgmDir, item.filename)
  if (!fs.existsSync(file)) {
    throw new Error('背景音乐尚未下载，请在项目根目录执行 npm run fetch-bgm')
  }
  return { path: file, item }
}
