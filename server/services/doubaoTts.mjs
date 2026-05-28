import {
  buildTtsAdditions,
  buildVolcTtsHeaders,
  defaultTtsModelForResource,
  humanizeVolcTtsError,
  resolveVolcTtsCredentials,
} from './volcTtsAuth.mjs'

/** V3 单向流式 SSE — 与文档 1329505 / 1598757 一致 */
const TTS_SSE_URL =
  'https://openspeech.bytedance.com/api/v3/tts/unidirectional/sse'

function concatMp3FromSseBody(sseBody) {
  const chunks = []
  let lastErr = ''
  let eventId = ''

  for (const line of sseBody.split(/\r?\n/)) {
    if (line.startsWith('event:')) {
      eventId = line.slice(6).trim()
      continue
    }
    if (!line.startsWith('data:')) continue

    const raw = line.slice(5).trim()
    if (!raw) continue

    try {
      const obj = JSON.parse(raw)
      if (eventId === '153') lastErr = obj.message ?? 'SessionFailed'
      const c = obj.code
      if (
        typeof c === 'number' &&
        c !== 0 &&
        c !== 20000000 &&
        (c >= 40000000 ||
          c === 40402003 ||
          c === 45000000 ||
          c === 55000000)
      ) {
        lastErr = obj.message ?? `code ${c}`
      }
      if (typeof obj.data === 'string' && obj.data.length > 0) {
        chunks.push(Buffer.from(obj.data, 'base64'))
      }
    } catch {
      /* ignore */
    }
  }

  if (chunks.length === 0) {
    throw new Error(
      humanizeVolcTtsError(
        lastErr ||
          '豆包 TTS 未返回音频，请检查 APP_ID、Access Token、RESOURCE_ID 与 SPEAKER 是否匹配',
      ),
    )
  }

  return Buffer.concat(chunks)
}

/**
 * 豆包语音合成 2.0 — SSE 流式 MP3（短文本、试听）
 */
export async function synthesizeDoubaoTtsMp3({
  apiKey,
  appId,
  accessKey,
  resourceId,
  speaker,
  text,
  sampleRate = 24000,
}) {
  const creds = resolveVolcTtsCredentials({ apiKey, appId, accessKey })
  const clean = text.trim()
  if (!clean) throw new Error('合成文本为空')

  const req_params = {
    text: clean.slice(0, 1024),
    speaker,
    audio_params: { format: 'mp3', sample_rate: sampleRate },
    additions: buildTtsAdditions(),
  }
  const model = defaultTtsModelForResource(resourceId)
  if (model) req_params.model = model

  const body = {
    user: { uid: 'feel-quote-studio' },
    req_params,
  }

  async function requestOnce(headerCreds) {
    const res = await fetch(TTS_SSE_URL, {
      method: 'POST',
      headers: buildVolcTtsHeaders({ ...headerCreds, resourceId }),
      body: JSON.stringify(body),
    })
    const sseText = await res.text()
    if (!res.ok) {
      throw new Error(`豆包 TTS HTTP ${res.status}: ${sseText.slice(0, 400)}`)
    }
    return concatMp3FromSseBody(sseText)
  }

  try {
    return await requestOnce(creds)
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    const canFallback =
      creds.appId &&
      creds.accessKey &&
      creds.apiKey &&
      /grant|401|403|unauthorized/i.test(msg)
    if (!canFallback) throw e
    console.warn('[doubao] app+token failed, fallback to X-Api-Key:', msg.slice(0, 120))
    return await requestOnce({ apiKey: creds.apiKey })
  }
}
