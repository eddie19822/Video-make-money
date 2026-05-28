const BASE = (process.env.AI_MATCH_HUB_URL || 'http://127.0.0.1:3000').replace(/\/$/, '')

export function getAiMatchHubBaseUrl() {
  return BASE
}

/**
 * 转发请求到 AI 需求撮合（ai-match-hub）Next.js API
 */
export async function proxyToAiMatchHub(path, options = {}) {
  const url = `${BASE}${path.startsWith('/') ? path : `/${path}`}`
  const headers = { ...(options.headers || {}) }
  if (options.body != null && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json'
  }

  let res
  try {
    res = await fetch(url, {
      method: options.method || 'GET',
      headers,
      body: options.body,
    })
  } catch (e) {
    const err = new Error(
      `无法连接 AI 需求撮合服务（${BASE}）。请确认 ai-match-hub 已启动：cd ai-match-hub && npm run dev`,
    )
    err.cause = e
    err.code = 'HUB_UNREACHABLE'
    throw err
  }

  const text = await res.text()
  let data
  try {
    data = text ? JSON.parse(text) : {}
  } catch {
    data = { error: text.slice(0, 300) || '响应非 JSON' }
  }

  return { status: res.status, data }
}

export async function fetchHubSession(authorization) {
  if (!authorization?.trim()) return null
  const { status, data } = await proxyToAiMatchHub('/api/v1/auth/session', {
    headers: { Authorization: authorization.trim() },
  })
  if (status !== 200) return null
  return data.user ?? null
}

export async function fetchHubPoints(authorization) {
  if (!authorization?.trim()) return null
  const { status, data } = await proxyToAiMatchHub('/api/v1/account/points', {
    headers: { Authorization: authorization.trim() },
  })
  if (status !== 200) return null
  return {
    balance: data.balance,
    defaultSignupPoints: data.defaultSignupPoints,
    needsRecharge: data.needsRecharge,
  }
}

/**
 * 扣减积分（amount 支持 1 位小数，如豆包 TTS 0.3 分）
 */
export async function consumeHubPoints(authorization, amount) {
  if (!authorization?.trim()) {
    return { ok: false, status: 401, data: { error: '未登录' } }
  }
  const { status, data } = await proxyToAiMatchHub('/api/v1/account/points/consume', {
    method: 'POST',
    headers: { Authorization: authorization.trim() },
    body: JSON.stringify({ amount }),
  })
  return { ok: status === 200 && data?.ok === true, status, data }
}

/** 积分充值套餐（公开） */
export async function fetchPaymentPacks() {
  return proxyToAiMatchHub('/api/v1/payment/wechat/packs')
}

/** 创建微信 Native 扫码订单 */
export async function createWechatNativeOrder(authorization, packId) {
  if (!authorization?.trim()) {
    return { status: 401, data: { error: '请先登录' } }
  }
  return proxyToAiMatchHub('/api/v1/payment/wechat/native', {
    method: 'POST',
    headers: { Authorization: authorization.trim() },
    body: JSON.stringify({ packId, source: 'feel-quote-vlog' }),
  })
}
