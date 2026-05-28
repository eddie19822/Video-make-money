/** 开发默认同源；生产子路径用 VITE_PUBLIC_PATH；dev:split 可设 VITE_API_BASE */
const CONFIGURED_API_BASE = (
  import.meta.env.VITE_API_BASE ||
  (import.meta.env.BASE_URL && import.meta.env.BASE_URL !== '/' ? import.meta.env.BASE_URL : '')
)
  .replace(/\/$/, '')

const DEV_PORT = Number(import.meta.env.VITE_DEV_PORT || 3847)

function isAiganhuoleHost(hostname) {
  return hostname === 'aiganhuole.com' || hostname.endsWith('.aiganhuole.com')
}

/**
 * 运行时解析 API 根路径（避免旧缓存构建请求 /api 而非 /vlog/api）
 */
export function getApiBase() {
  if (typeof window !== 'undefined') {
    const { pathname, port, hostname } = window.location
    if (isAiganhuoleHost(hostname)) {
      return '/vlog'
    }
    if (pathname === '/vlog' || pathname.startsWith('/vlog/')) {
      return '/vlog'
    }
    if (hostname === 'localhost' || hostname === '127.0.0.1') {
      if (port === String(DEV_PORT)) {
        return CONFIGURED_API_BASE
      }
    }
  }
  return CONFIGURED_API_BASE
}

/** 拼出绝对 API URL，避免相对路径在少数环境下解析错误 */
export function resolveApiUrl(path) {
  const normalized = path.startsWith('/') ? path : `/${path}`
  const base = getApiBase()
  if (typeof window === 'undefined') {
    return `${base}${normalized}`
  }
  if (base.startsWith('http://') || base.startsWith('https://')) {
    return `${base.replace(/\/$/, '')}${normalized}`
  }
  const { origin, hostname } = window.location
  const prefix = base || (isAiganhuoleHost(hostname) ? '/vlog' : '')
  return `${origin}${prefix}${normalized}`
}

export function getBackendConnectionHint() {
  if (typeof window === 'undefined') {
    return `请在终端执行 npm run dev，并打开 http://localhost:${DEV_PORT}`
  }
  const { protocol, port, hostname } = window.location
  if (protocol === 'file:') {
    return '不要直接打开 html 文件。请在终端执行 npm run dev，并打开 http://localhost:3847'
  }
  if (port === '5178' || port === '5173') {
    return '当前是仅前端页面。请另开终端执行 npm run dev，或改用 http://localhost:3847 打开（推荐一条命令启动前后端）'
  }
  if (isAiganhuoleHost(hostname)) {
    return '请强制刷新页面（Ctrl+F5 或 ⌘⇧R）；若仍失败说明 /vlog 后端未启动，请联系管理员'
  }
  if (hostname !== 'localhost' && hostname !== '127.0.0.1') {
    return `请在本机终端执行 npm run dev，并用 http://localhost:${DEV_PORT} 打开（不要用局域网 IP 访问未启动的后端）`
  }
  return `请在项目目录执行 npm run dev，并在浏览器打开 http://localhost:${DEV_PORT}`
}

export function mediaUrl(path) {
  if (!path) return ''
  if (path.startsWith('http')) return path
  return resolveApiUrl(path)
}

import { authHeader } from './auth/storage.js'

export function withAuthHeaders(headers = {}) {
  return { ...headers, ...authHeader() }
}

export async function api(path, opts = {}) {
  const url = resolveApiUrl(path)
  const headers = withAuthHeaders(opts.headers || {})
  let res
  try {
    res = await fetch(url, { ...opts, headers })
  } catch {
    throw new Error(`无法连接后端（${url}）。${getBackendConnectionHint()}`)
  }

  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    let msg = data.error
    if (msg && typeof msg === 'object') {
      const first = Object.values(msg).flat()[0]
      msg = typeof first === 'string' ? first : null
    }
    const err = new Error(msg || `请求失败 (${res.status})`)
    if (data.balance != null) err.balance = data.balance
    if (data.required != null) err.required = data.required
    throw err
  }
  return data
}
