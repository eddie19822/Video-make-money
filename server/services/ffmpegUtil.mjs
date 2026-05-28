import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'

export function resolveFfmpeg() {
  const fromEnv = process.env.FFMPEG_PATH?.trim()
  if (fromEnv && fs.existsSync(fromEnv)) return fromEnv
  return 'ffmpeg'
}

export function resolveFfprobe() {
  const fromEnv = process.env.FFPROBE_PATH?.trim()
  if (fromEnv && fs.existsSync(fromEnv)) return fromEnv
  const ffm = resolveFfmpeg()
  const name = process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe'
  const sibling = path.join(path.dirname(ffm), name)
  if (fs.existsSync(sibling)) return sibling
  return 'ffprobe'
}

export function probeMediaDurationSeconds(filePath) {
  return new Promise((resolve) => {
    const child = spawn(resolveFfprobe(), [
      '-v',
      'error',
      '-show_entries',
      'format=duration',
      '-of',
      'default=noprint_wrappers=1:nokey=1',
      filePath,
    ])
    let out = ''
    child.stdout?.on('data', (d) => {
      out += d.toString()
    })
    child.on('error', () => resolve(null))
    child.on('close', (code) => {
      if (code !== 0) return resolve(null)
      const sec = parseFloat(out.trim())
      resolve(Number.isFinite(sec) && sec > 0 ? sec : null)
    })
  })
}

export function formatFfmpegError(stderr, code) {
  const lines = stderr.split('\n')
  const important = lines.filter((l) =>
    /Error|Invalid|failed|not found|No such filter|unsupported|EINVAL/i.test(l),
  )
  if (important.length) {
    return `ffmpeg 失败 (${code}):\n${important.slice(-6).join('\n')}`
  }
  return `ffmpeg 失败 (${code}): ${stderr.trim().slice(-900)}`
}

export function runFfmpeg(args, cwd) {
  return new Promise((resolve, reject) => {
    const ff = spawn(resolveFfmpeg(), args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] })
    let err = ''
    ff.stderr?.on('data', (d) => {
      err += d.toString()
    })
    ff.on('error', (e) =>
      reject(new Error(`无法启动 ffmpeg：${e.message}`)),
    )
    ff.on('close', (code) => {
      if (code === 0) resolve()
      else reject(new Error(formatFfmpegError(err, code)))
    })
  })
}
