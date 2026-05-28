/**
 * 在已登录的爱给网会话中抓取 Top20 音频，裁切 30 秒到 bgm-aigei-candidates/
 *
 * 首次：会弹出 Chrome 窗口，请用 QQ 等方式登录，脚本会自动检测并继续
 *   AIGEI_LOGIN=1 npm run fetch-aigei-bgm
 *
 * 之后：
 *   npm run fetch-aigei-bgm
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn, spawnSync } from 'node:child_process'
import { resolveFfmpeg } from '../services/ffmpegUtil.mjs'
import { TARGET_DURATION_SEC } from '../services/videoConstants.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const bgmDir = path.join(__dirname, '..', 'stock', 'bgm-aigei-candidates')
const manifestPath = path.join(__dirname, '..', 'stock', 'bgm-aigei-candidates-manifest.json')
const profileDir = path.join(__dirname, '..', '.secrets', 'aigei-browser-profile')
const storageStatePath = path.join(__dirname, '..', '.secrets', 'aigei-storage.json')
const cookiesPath = path.join(__dirname, '..', '.secrets', 'aigei-cookies.json')
const LIST_URL = 'https://www.aigei.com/music/cc/lyric_47_warm?order=download'

let chromium
try {
  ;({ chromium } = await import('playwright'))
} catch {
  console.error('请先安装：npm install -D playwright && npx playwright install chromium')
  process.exit(1)
}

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

async function downloadFile(url, dest, extraHeaders = {}) {
  const res = await fetch(url, { redirect: 'follow', headers: extraHeaders })
  if (!res.ok) throw new Error(`下载失败 ${res.status}`)
  fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer()))
}

function loadManifest() {
  if (!fs.existsSync(manifestPath)) {
    console.error(`缺少 ${manifestPath}，请先运行 npm run scrape-aigei-bgm`)
    process.exit(1)
  }
  const data = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  return Array.isArray(data) ? data : data.tracks || []
}

function findMediaUrl(obj, depth = 0) {
  if (!obj || depth > 8) return null
  if (typeof obj === 'string') {
    const s = obj
    if (
      /^https?:\/\//i.test(s) &&
      (/\.(mp3|m4a|wav)(\?|$)/i.test(s) || /aigei|cdn|res\./i.test(s))
    ) {
      return s
    }
    return null
  }
  if (Array.isArray(obj)) {
    for (const v of obj) {
      const u = findMediaUrl(v, depth + 1)
      if (u) return u
    }
    return null
  }
  if (typeof obj === 'object') {
    for (const key of ['url', 'fileUrl', 'downUrl', 'playUrl', 'resUrl', 'fileDownUrl', 'src']) {
      if (obj[key]) {
        const u = findMediaUrl(obj[key], depth + 1)
        if (u) return u
      }
    }
    for (const v of Object.values(obj)) {
      const u = findMediaUrl(v, depth + 1)
      if (u) return u
    }
  }
  return null
}

async function isLoggedIn(page) {
  return page.evaluate(() => document.body.innerText.includes('退出登录'))
}

async function waitForLogin(page, maxMs = 300000) {
  const start = Date.now()
  while (Date.now() - start < maxMs) {
    if (await isLoggedIn(page)) return true
    await page.waitForTimeout(2000)
  }
  return false
}

fs.mkdirSync(bgmDir, { recursive: true })
fs.mkdirSync(path.dirname(profileDir), { recursive: true })

const tracks = loadManifest()
const needLogin = process.env.AIGEI_LOGIN === '1'

const hasCookieFile = fs.existsSync(cookiesPath)
const useCookieFile = hasCookieFile && !needLogin && process.env.AIGEI_USE_CURSOR_COOKIES === '1'
const headless = useCookieFile

let browser
let context
if (useCookieFile) {
  browser = await chromium.launch({ headless })
  context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    locale: 'zh-CN',
  })
  const cookies = JSON.parse(fs.readFileSync(cookiesPath, 'utf8'))
  await context.addCookies(cookies)
} else {
  const launchOpts = {
    headless: false,
    viewport: { width: 1280, height: 900 },
    locale: 'zh-CN',
    args: ['--disable-blink-features=AutomationControlled'],
  }
  try {
    context = await chromium.launchPersistentContext(profileDir, launchOpts)
  } catch {
    context = await chromium.launchPersistentContext(profileDir, {
      ...launchOpts,
      channel: 'chrome',
    })
  }
}

const page = context.pages()?.[0] || (await context.newPage())

if (!useCookieFile && (needLogin || !(await isLoggedIn(page)))) {
  console.log('请在弹出的 Chromium 窗口中用 QQ 登录爱给网，登录成功后脚本会自动继续（最多等待 5 分钟）…')
  try {
    spawnSync('osascript', [
      '-e',
      'display notification "请切换到 Chromium 窗口完成 QQ 登录" with title "爱给网配乐下载"',
    ])
  } catch {}
  await page.goto('https://www.aigei.com/', { waitUntil: 'domcontentloaded', timeout: 90000 })
  const ok = await waitForLogin(page, needLogin ? 300000 : 15000)
  if (!ok) {
    console.error('未检测到登录。请运行：AIGEI_LOGIN=1 npm run fetch-aigei-bgm 并在弹出窗口完成登录')
    await context.close()
    process.exit(1)
  }
  await context.storageState({ path: storageStatePath })
  console.log('已保存登录状态 →', storageStatePath)
}

await page.goto(LIST_URL, { waitUntil: 'domcontentloaded', timeout: 90000 })
await page.waitForTimeout(4000)

if (!(await isLoggedIn(page))) {
  console.error(
    useCookieFile
      ? 'Cookie 无效或已过期。请运行：npm run fetch-aigei-bgm:login'
      : '未检测到登录。请运行：npm run fetch-aigei-bgm:login',
  )
  if (browser) await browser.close()
  else await context.close()
  process.exit(1)
}

if (useCookieFile) console.log('已使用 Cursor 浏览器 Cookie 登录')

async function capturePlayUrl(track) {
  let apiUrl = null
  const mp3Urls = []

  const onResp = async (res) => {
    const u = res.url()
    const ct = res.headers()['content-type'] || ''
    if (res.status() === 200 && (u.includes('.mp3') || ct.includes('audio/mpeg') || ct.includes('audio/mp4'))) {
      mp3Urls.push(u)
    }
    if (res.request().method() === 'POST' && u.includes('/f/d') && !u.includes('/f/d/l')) {
      try {
        const text = await res.text()
        const json = JSON.parse(text)
        if (json.errorCode === 'needLogin' || json.statusCode === 'error') return
        const found = findMediaUrl(json)
        if (found) apiUrl = found
      } catch {
        /* ignore */
      }
    }
  }

  page.on('response', onResp)

  if (!page.url().includes('lyric_47_warm')) {
    await page.goto(LIST_URL, { waitUntil: 'domcontentloaded', timeout: 90000 })
    await page.waitForTimeout(2000)
  }

  await page.locator(`#audioItemBox_${track.resId}`).scrollIntoViewIfNeeded({ timeout: 20000 })

  const evalResult = await page.evaluate(async (resId) => {
    const el = document.querySelector(`#itemInfoToken_audio_mp3_${resId}`)
    if (!el || typeof window.fileGet !== 'function') {
      return { err: 'no token or fileGet' }
    }
    return new Promise((resolve) => {
      const cb = 'callBackAudioFilePlay'
      const prev = window[cb]
      window[cb] = function (itemId, opts, url, ...rest) {
        const u =
          typeof url === 'string'
            ? url
            : url?.url || url?.fileUrl || url?.downUrl || rest.find((x) => typeof x === 'string' && x.startsWith('http'))
        resolve({ url: u || null, raw: typeof url === 'object' ? JSON.stringify(url) : null })
        window[cb] = prev
      }
      try {
        window.fileGet(el, 'play', null, null, cb)
      } catch (e) {
        resolve({ err: String(e) })
      }
      setTimeout(() => resolve({ err: 'timeout' }), 15000)
    })
  }, track.resId)

  if (evalResult?.url) apiUrl = evalResult.url
  if (!apiUrl && evalResult?.raw) apiUrl = findMediaUrl(JSON.parse(evalResult.raw))

  if (!apiUrl) {
    const playBtn = page.locator(`#audioItemBox_${track.resId} .audio-player-btn`).first()
    if ((await playBtn.count()) > 0) await playBtn.click({ timeout: 15000 })
    await page.waitForTimeout(4000)
  }

  const audioSrc = await page.evaluate(() => {
    const a = document.querySelector('audio')
    return a?.src || a?.currentSrc || ''
  })

  page.off('response', onResp)
  await page.evaluate(() => {
    document.querySelectorAll('audio').forEach((a) => {
      try {
        a.pause()
      } catch {}
    })
  })

  const pick =
    apiUrl ||
    (audioSrc && audioSrc.startsWith('http') ? audioSrc : null) ||
    mp3Urls[mp3Urls.length - 1] ||
    mp3Urls[0]

  if (pick?.startsWith('/')) return new URL(pick, 'https://www.aigei.com').href
  if (evalResult?.err && !pick) throw new Error(evalResult.err)
  return pick || null
}

let ok = 0
for (const track of tracks) {
  const outPath = path.join(bgmDir, track.filename)
  if (fs.existsSync(outPath)) {
    track.hasLocalPreview = true
    track.durationSec = TARGET_DURATION_SEC
    ok++
    console.log(`跳过（已存在）: ${track.filename}`)
    continue
  }

  console.log(`抓取: ${track.id} ${track.title.slice(0, 40)}…`)
  try {
    const playUrl = await capturePlayUrl(track)
    if (!playUrl) throw new Error('未捕获到音频 URL')
    const rawPath = path.join(bgmDir, `${track.id}-raw.mp3`)
    await downloadFile(playUrl, rawPath)
    await trimToTargetSec(rawPath, outPath)
    fs.unlinkSync(rawPath)
    track.hasLocalPreview = true
    track.previewUrl = playUrl
    track.bytes = fs.statSync(outPath).size
    track.durationSec = TARGET_DURATION_SEC
    ok++
    console.log(`  → ${track.filename}`)
  } catch (e) {
    console.warn(`  失败: ${e.message}`)
    track.hasLocalPreview = false
  }
}

await context.storageState({ path: storageStatePath })
if (browser) await browser.close()
else await context.close()

const payload = {
  sourceUrl: LIST_URL,
  sortedBy: 'downloads',
  fetchedAt: new Date().toISOString(),
  tracks,
}
fs.writeFileSync(manifestPath, JSON.stringify(payload, null, 2), 'utf8')
console.log(`\n完成：${ok}/${tracks.length} 首 → ${bgmDir}`)
console.log(`试听：npm run preview-aigei-bgm  → http://127.0.0.1:3951/`)
if (ok === 0) process.exit(1)
