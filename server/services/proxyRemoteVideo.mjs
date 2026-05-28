/**
 * 将远程视频以流式方式代理给浏览器，并转发 Range（支持边下边播）
 */
import { Readable } from 'node:stream'

export async function proxyRemoteVideoToResponse(req, res, remoteUrl) {
  const headers = {}
  const range = req.headers.range
  if (range) headers.Range = range

  let upstream
  try {
    upstream = await fetch(remoteUrl, {
      headers,
      redirect: 'follow',
      signal: AbortSignal.timeout(120000),
    })
  } catch (e) {
    if (!res.headersSent) res.status(502).json({ error: e.message || '无法连接远程视频' })
    return
  }

  if (!upstream.ok) {
    if (!res.headersSent) {
      res.status(502).json({ error: `无法拉取远程预览 (${upstream.status})` })
    }
    return
  }

  res.status(upstream.status)
  for (const name of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
    const v = upstream.headers.get(name)
    if (v) res.setHeader(name, v)
  }
  if (!res.getHeader('content-type')) {
    res.setHeader('Content-Type', 'video/mp4')
  }
  res.setHeader('Cache-Control', 'private, max-age=3600')

  if (!upstream.body) {
    const buf = Buffer.from(await upstream.arrayBuffer())
    res.send(buf)
    return
  }

  Readable.fromWeb(upstream.body).on('error', () => {
    if (!res.headersSent) res.status(502).end()
    else res.destroy()
  }).pipe(res)
}
