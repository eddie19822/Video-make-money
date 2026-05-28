/**
 * 从 Cursor 内置浏览器导出爱给网 Cookie，供 Playwright 抓取脚本使用
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import os from 'node:os'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const outPath = path.join(__dirname, '..', '.secrets', 'aigei-cookies.json')

const dbCandidates = [
  path.join(
    os.homedir(),
    'Library/Application Support/Cursor/Partitions/cursor-browser/Cookies',
  ),
  path.join(os.homedir(), 'Library/Application Support/Cursor/Cookies'),
]

const db = dbCandidates.find((p) => fs.existsSync(p))
if (!db) {
  console.error('未找到 Cursor 浏览器 Cookie 数据库')
  process.exit(1)
}

const sql =
  "SELECT host_key as domain, name, value, path, expires_utc, is_secure, is_httponly, samesite FROM cookies WHERE host_key LIKE '%aigei%';"

const res = spawnSync('sqlite3', ['-json', db, sql], { encoding: 'utf8' })
if (res.status !== 0) {
  console.error(res.stderr || 'sqlite3 失败')
  process.exit(1)
}

const rows = JSON.parse(res.stdout || '[]')
if (!rows.length) {
  console.error('未找到 aigei.com Cookie，请先在 Cursor 浏览器中登录爱给网')
  process.exit(1)
}

/** Chrome expires_utc → Unix 秒 */
function chromeExpiry(expires_utc) {
  if (!expires_utc || expires_utc <= 0) return -1
  const unix = Math.floor(expires_utc / 1_000_000) - 11_644_473_600
  return unix > 0 ? unix : -1
}

const cookies = rows.map((r) => ({
  name: r.name,
  value: r.value,
  domain: r.domain,
  path: r.path || '/',
  expires: chromeExpiry(r.expires_utc),
  httpOnly: !!r.is_httponly,
  secure: !!r.is_secure,
  sameSite: r.samesite === 0 ? 'Strict' : r.samesite === 1 ? 'Lax' : 'None',
}))

fs.mkdirSync(path.dirname(outPath), { recursive: true })
fs.writeFileSync(outPath, JSON.stringify(cookies, null, 2), 'utf8')
console.log(`已导出 ${cookies.length} 条 Cookie → ${outPath}`)
