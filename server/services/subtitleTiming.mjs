import { TARGET_DURATION_SEC } from '../../shared/videoDimensions.mjs'
import { stripSubtitlePunctuation } from '../../shared/subtitleText.mjs'

export { stripSubtitlePunctuation }

const PUNCT_STRONG_RE = /[。！？!?…；\n]/
const PUNCT_WEAK_RE = /[，、,.]/

/** 词级时间戳字段 → 秒（CosyVoice 为毫秒） */
function wordTimeToSec(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return NaN
  return n > 500 ? n / 1000 : n
}

function wordChar(w) {
  return String(w?.word ?? w?.text ?? '').trim()
}

/**
 * 字/词级时间戳 → 按标点切分的字幕条（全音色通用）
 * 强标点：。！？…； 弱标点：，、,.
 */
export function wordsToPunctuationTimedCues(words, options = {}) {
  const flushOnWeak = options.flushOnWeak !== false
  if (!Array.isArray(words) || words.length === 0) return []

  const cues = []
  let buf = ''
  let start = null
  let end = null

  const flush = () => {
    const text = buf.trim()
    if (!text || start == null || end == null || end <= start) {
      buf = ''
      start = null
      end = null
      return
    }
    cues.push({ text, start, end })
    buf = ''
    start = null
    end = null
  }

  for (const w of words) {
    const ch = wordChar(w)
    if (!ch) continue
    const ws = wordTimeToSec(w.startTime ?? w.start_time ?? w.begin_time)
    const we = wordTimeToSec(w.endTime ?? w.end_time)
    if (!Number.isFinite(ws) || !Number.isFinite(we)) continue
    if (start == null) start = ws
    end = we
    buf += ch
    if (PUNCT_STRONG_RE.test(ch)) {
      flush()
    } else if (flushOnWeak && PUNCT_WEAK_RE.test(ch)) {
      flush()
    }
  }
  flush()
  return cues
}

/**
 * 豆包 sentences：优先用词级时间戳按标点切分；否则按句内标点拆句级时间轴
 */
export function sentencesToPunctuationTimedCues(sentences) {
  if (!Array.isArray(sentences)) return []

  const allWords = []
  for (const s of sentences) {
    if (Array.isArray(s?.words) && s.words.length) {
      allWords.push(...s.words)
    }
  }
  if (allWords.length) {
    const fromWords = wordsToPunctuationTimedCues(allWords)
    if (fromWords.length) return fromWords
  }

  const out = []
  for (const s of sentences) {
    const text = String(s?.text ?? '').trim()
    if (!text) continue
    const start = wordTimeToSec(s.startTime ?? s.start_time)
    const end = wordTimeToSec(s.endTime ?? s.end_time)
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue

    const parts = splitQuoteToCues(text)
    if (parts.length <= 1) {
      out.push({ text, start, end })
      continue
    }
    const sub = assignCueTimings(parts, end - start)
    for (const c of sub) {
      out.push({
        text: c.text,
        start: start + c.start,
        end: Math.min(end, start + c.end),
      })
    }
  }
  return out
}

export function getCuesTimeSpan(cues) {
  if (!cues?.length) return { minStart: 0, maxEnd: 0, span: 0 }
  const starts = cues.map((c) => Number(c.start) || 0)
  const ends = cues.map((c) => Number(c.end) || 0)
  const minStart = Math.min(...starts)
  const maxEnd = Math.max(...ends)
  return { minStart, maxEnd, span: maxEnd - minStart }
}

/** 词级时间轴与真实音频时长明显不符（常见于 CosyVoice rate≠1） */
export function cuesMisalignedWithAudio(cues, audioDurationSec, options = {}) {
  const dur = Math.max(0.1, Number(audioDurationSec) || 0)
  const { maxEnd, span } = getCuesTimeSpan(cues)
  if (span < 0.05) return true
  const low = options.lowRatio ?? 0.72
  const high = options.highRatio ?? 1.35
  return maxEnd < dur * low || maxEnd > dur * high
}

/**
 * CosyVoice 在 rate 小于 1 时，词级时间戳常仍按「未变速」轴返回，先按 1/rate 拉伸再 align。
 */
export function preScaleTimedCuesForPlaybackRate(cues, rate, audioDurationSec) {
  const r = Number(rate)
  if (!cues?.length || !Number.isFinite(r) || r <= 0 || r >= 0.99) return cues
  const dur = Math.max(0.1, Number(audioDurationSec) || 0)
  const { maxEnd } = getCuesTimeSpan(cues)
  if (maxEnd <= 0 || dur <= maxEnd * 1.08) return cues
  const factor = 1 / r
  if (dur < maxEnd * (1 / r) * 0.85) return cues
  return cues.map((c) => ({
    ...c,
    start: c.start * factor,
    end: c.end * factor,
  }))
}

/**
 * 将字幕时间轴线性拉伸/压缩到实际配音时长（修复 CosyVoice rate≠1、方言等时间戳偏短）
 */
export function alignTimedCuesToAudioDuration(cues, audioDurationSec, options = {}) {
  if (!cues?.length) return cues ?? []
  const dur = Math.max(0.1, Number(audioDurationSec) || 0)
  const leadIn = Number(options.leadInSec) || 0
  const maxEnd = Math.max(...cues.map((c) => Number(c.end) || 0))
  const minStart = Math.min(...cues.map((c) => Number(c.start) || 0))
  const span = maxEnd - minStart
  if (!Number.isFinite(span) || span < 0.05) return cues

  const targetSpan = Math.max(0.1, dur - leadIn)
  const scale = targetSpan / span
  if (Math.abs(scale - 1) < 0.04) {
    return cues.map((c) => ({
      ...c,
      start: Math.max(0, c.start),
      end: Math.min(dur, c.end),
    }))
  }

  const mapped = cues.map((c) => {
    const start = leadIn + (c.start - minStart) * scale
    const end = leadIn + (c.end - minStart) * scale
    return {
      ...c,
      start: Math.max(0, start),
      end: Math.max(start + 0.08, Math.min(dur, end)),
    }
  })
  if (mapped.length > 0) {
    mapped[mapped.length - 1].end = Math.min(dur, Math.max(mapped[mapped.length - 1].end, mapped[mapped.length - 1].start + 0.12))
  }
  return mapped
}

/** 将已有时间轴再按标点拆细（避免单条里塞多句） */
export function normalizeCuesToPunctuation(cues) {
  if (!cues?.length) return []
  const out = []
  for (const cue of cues) {
    const raw = String(cue.text || '').replace(/\s/g, '')
    if (!raw) continue
    const parts = splitIntoPhraseAtoms(raw)
    if (parts.length <= 1) {
      out.push(cue)
      continue
    }
    out.push(...distributeCueTiming(cue, parts))
  }
  return out.length ? out : cues
}

/** 豆包异步 TTS 返回的 sentences → 字幕时间轴（秒） */
export function sentencesToTimedCues(sentences) {
  if (!Array.isArray(sentences)) return []
  const cues = []
  for (const s of sentences) {
    const text = (s?.text ?? '').trim()
    if (!text) continue
    const start = Number(s.startTime ?? s.start_time ?? NaN)
    const end = Number(s.endTime ?? s.end_time ?? NaN)
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue
    cues.push({ text, start, end })
  }
  return cues
}

/**
 * 字级时间戳：合并为短词组显示（更跟读），每组最多 maxChars 个字
 */
export function wordsToPhraseCues(sentences, maxChars = 5) {
  if (!Array.isArray(sentences)) return []
  const cues = []
  for (const sent of sentences) {
    const words = sent?.words
    if (!Array.isArray(words) || words.length === 0) continue
    let buf = ''
    let start = null
    let end = null
    let weight = 0

    const flush = () => {
      if (!buf.trim() || start == null || end == null || end <= start) {
        buf = ''
        start = null
        end = null
        weight = 0
        return
      }
      cues.push({ text: buf.trim(), start, end })
      buf = ''
      start = null
      end = null
      weight = 0
    }

    for (const w of words) {
      const ch = (w?.word ?? '').trim()
      if (!ch) continue
      const ws = Number(w.startTime ?? w.start_time ?? NaN)
      const we = Number(w.endTime ?? w.end_time ?? NaN)
      if (!Number.isFinite(ws) || !Number.isFinite(we)) continue
      if (start == null) start = ws
      end = we
      buf += ch
      weight += /[\u4e00-\u9fff]/.test(ch) ? 2 : 1
      const minPhraseChars = Math.max(3, maxChars)
      if (buf.length >= minPhraseChars && weight >= maxChars * 2) flush()
    }
    flush()
  }
  return cues
}

/** 将语录拆成口播节奏字幕条，并按字数分配显示时长（回退方案） */

function charWeight(text) {
  let w = 0
  for (const ch of text) {
    w += /[\u4e00-\u9fff\u3040-\u30ff]/.test(ch) ? 2 : 1
  }
  return Math.max(w, 1)
}

function pushCue(out, text) {
  const t = text.trim()
  if (t) out.push(t)
}

/** 仅按句号等拆成整句（方案 A 估时回退） */
export function splitQuoteToSentences(text) {
  const raw = text.trim().replace(/\s+/g, '')
  if (!raw) return []

  const sentences = []
  let buf = ''
  for (const ch of raw) {
    buf += ch
    if ('。！？!?…'.includes(ch)) {
      pushCue(sentences, buf)
      buf = ''
    }
  }
  pushCue(sentences, buf)

  if (sentences.length === 0) return [raw]

  const maxChars = 32
  const out = []
  for (const sent of sentences) {
    if (charWeight(sent) <= maxChars) {
      out.push(sent)
      continue
    }
    let part = ''
    for (const ch of sent) {
      part += ch
      if ('，、；,.'.includes(ch) && charWeight(part) >= 14) {
        pushCue(out, part)
        part = ''
      }
    }
    pushCue(out, part)
  }
  return out.length ? out : [raw]
}

/** 按句号、逗号等拆成适合跟读的一句/半句（无时间戳时的切分基准） */
export function splitQuoteToCues(text) {
  const raw = text.trim().replace(/\s+/g, '')
  if (!raw) return []

  const sentences = []
  let buf = ''
  for (const ch of raw) {
    buf += ch
    if ('。！？!?…'.includes(ch)) {
      pushCue(sentences, buf)
      buf = ''
    }
  }
  pushCue(sentences, buf)

  const cues = []
  const maxChars = 22

  for (const sent of sentences) {
    if (charWeight(sent) <= maxChars) {
      cues.push(sent)
      continue
    }
    let part = ''
    for (const ch of sent) {
      part += ch
      if ('，、；,.'.includes(ch) && charWeight(part) >= 10) {
        pushCue(cues, part)
        part = ''
      }
    }
    pushCue(cues, part)
  }

  if (cues.length === 0) return [raw]
  return cues
}

/**
 * 按字数占比分配时间轴（无词级时间戳时的合理近似）
 * @returns {{ text: string, start: number, end: number }[]}
 */
export function assignCueTimings(cues, totalSec) {
  const dur = Math.max(1, totalSec)
  if (cues.length === 0) return []

  const weights = cues.map((c) => charWeight(c))
  const totalW = weights.reduce((a, b) => a + b, 0)
  const minCue = Math.min(1.35, dur / Math.max(cues.length, 1) * 0.55)
  const maxCue = Math.min(10, dur * 0.55)
  const gap = 0.1

  let t = 0.12
  const out = []

  for (let i = 0; i < cues.length; i++) {
    let segDur = (weights[i] / totalW) * (dur - 0.12)
    segDur = Math.min(maxCue, Math.max(minCue, segDur))
    const start = t
    let end = start + segDur
    if (i === cues.length - 1) end = dur
    if (end <= start) end = start + minCue
    out.push({ text: cues[i], start, end: Math.min(dur, end) })
    t = Math.min(dur, end + gap)
  }

  if (out.length > 0) {
    out[out.length - 1].end = dur
  }

  return out
}

/** 无豆包句级时间戳时：按实际口播时长与短语切分估时 */
export function buildEstimatedTimedCues(quoteText, speechDurationSec) {
  const parts = splitQuoteToCues(quoteText)
  const dur = Math.max(0.5, Number(speechDurationSec) || TARGET_DURATION_SEC)
  return assignCueTimings(parts, dur)
}

function parseEnvFloat(name, fallback) {
  const n = parseFloat(process.env[name] ?? '')
  return Number.isFinite(n) ? n : fallback
}

/**
 * 句间留白 + 淡入淡出参数（配合 ffmpeg 字幕支路）
 */
export function enhanceSubtitleCues(cues, audioDur, options = {}) {
  if (!cues?.length) return []

  const gapBetween = options.gapBetween ?? parseEnvFloat('SUBTITLE_GAP_SEC', 0.28)
  const dur = Math.max(0.5, audioDur)

  const out = cues.map((c) => ({
    text: c.text,
    start: Math.max(0, c.start),
    end: Math.min(dur, c.end),
  }))

  for (let i = 1; i < out.length; i++) {
    const prev = out[i - 1]
    const cur = out[i]
    const gap = cur.start - prev.end
    if (gap < gapBetween) {
      const shift = gapBetween - gap
      cur.start = Math.min(dur - 0.35, cur.start + shift)
      if (cur.end <= cur.start) cur.end = Math.min(dur, cur.start + 0.45)
    }
  }

  if (out.length > 0) {
    out[out.length - 1].end = Math.min(dur, out[out.length - 1].end)
  }

  return out.filter((c) => c.end > c.start + 0.08)
}

function parseEnvInt(name, fallback) {
  const n = parseInt(process.env[name] ?? '', 10)
  return Number.isFinite(n) && n > 0 ? n : fallback
}

const BREAK_STRONG = '。！？!?…'
const BREAK_WEAK = '，、；,.'

/** 竖排/硬切后单列最少字数，避免「一词拆成两个单字幕」 */
function verticalMinChars() {
  return parseEnvInt('SUBTITLE_VERTICAL_MIN_CHARS', 2)
}

/** 合并过短片段（如「你」「好」分两列 → 合并为「你好」） */
function mergeOrphanCharSegments(segments, minLen) {
  const min = Math.max(1, minLen)
  if (!segments?.length) return []
  const out = []
  for (const seg of segments) {
    if (!seg) continue
    if (seg.length < min && out.length) {
      out[out.length - 1] += seg
    } else {
      out.push(seg)
    }
  }
  if (out.length >= 2 && out[0].length < min) {
    out[1] = out[0] + out[1]
    out.shift()
  }
  if (out.length >= 2 && out[out.length - 1].length < min) {
    out[out.length - 2] += out.pop()
  }
  return out.filter(Boolean)
}

const SOFT_BREAK_AFTER = new Set([
  '的',
  '了',
  '在',
  '是',
  '与',
  '和',
  '把',
  '被',
  '着',
  '过',
  '吗',
  '呢',
  '吧',
  '啊',
  '呀',
  '让',
  '向',
  '从',
  '到',
  '对',
  '给',
  '也',
  '都',
  '就',
  '还',
  '又',
  '而',
  '但',
  '却',
  '若',
  '如',
  '很',
  '更',
  '最',
  '再',
])

/** 虚词、助词之后更适合断开，减少词组拦腰切 */
function findPhraseSplitIndex(text, start, maxEnd) {
  const lookback = Math.min(14, maxEnd - start - 1)
  for (let j = 0; j < lookback; j++) {
    const idx = maxEnd - 1 - j
    const ch = text[idx]
    if (BREAK_WEAK.includes(ch) || BREAK_STRONG.includes(ch)) {
      return idx + 1
    }
    if (j > 0 && SOFT_BREAK_AFTER.has(ch)) {
      return idx + 1
    }
  }
  return maxEnd
}

/** 按标点切成不可再拆的短语片段（标点留在上一段末尾） */
function splitIntoPhraseAtoms(text) {
  const raw = String(text || '').replace(/\s/g, '')
  if (!raw) return []

  const atoms = []
  let buf = ''
  for (const ch of raw) {
    buf += ch
    if (BREAK_STRONG.includes(ch) || BREAK_WEAK.includes(ch)) {
      atoms.push(buf)
      buf = ''
    }
  }
  if (buf) atoms.push(buf)
  return atoms.length ? atoms : [raw]
}

/** 超长且无标点的片段：优先标点/虚词处切，并避免单字落单 */
function hardSplitLongPhrase(text, maxLen) {
  const minSeg = verticalMinChars()
  const parts = []
  let i = 0
  while (i < text.length) {
    let end = Math.min(i + maxLen, text.length)
    if (end < text.length) {
      const splitAt = findPhraseSplitIndex(text, i, end)
      end = splitAt > i ? splitAt : end
      if (end - i < minSeg && end < text.length) {
        end = Math.min(i + maxLen + 1, text.length)
      }
      if (text.length - end === 1) {
        end = text.length
      }
    }
    parts.push(text.slice(i, end))
    i = end
  }
  return mergeOrphanCharSegments(parts.filter(Boolean), minSeg)
}

/** 把短语片段装箱到竖排列，单列不超过 maxCols 字 */
export function packTextIntoVerticalColumns(text, maxCols) {
  const maxLen = Math.max(4, maxCols)
  const normalized = String(text || '').replace(/\s/g, '')
  if (!normalized) return []
  if (normalized.length <= maxLen) return [normalized]

  const columns = []
  let cur = ''

  const flush = () => {
    if (cur) {
      columns.push(cur)
      cur = ''
    }
  }

  for (const atom of splitIntoPhraseAtoms(normalized)) {
    if (atom.length > maxLen) {
      flush()
      for (const part of hardSplitLongPhrase(atom, maxLen)) {
        if (cur.length + part.length <= maxLen) {
          cur += part
        } else {
          flush()
          cur = part
        }
      }
      continue
    }
    if (cur.length + atom.length <= maxLen) {
      cur += atom
    } else {
      flush()
      cur = atom
    }
  }
  flush()

  let merged = mergeOrphanCharSegments(columns, verticalMinChars())
  merged = mergeTinyVerticalColumns(merged, maxLen)
  merged = mergeOrphanCharSegments(merged, verticalMinChars())
  return merged.length ? merged : [normalized]
}

function mergeTinyVerticalColumns(columns, maxLen) {
  const minChars = Math.max(verticalMinChars(), 3)
  const out = [...columns]
  let i = 1
  while (i < out.length) {
    const canMerge = out[i].length < minChars && out[i - 1].length + out[i].length <= maxLen
    if (canMerge) {
      out[i - 1] += out[i]
      out.splice(i, 1)
      continue
    }
    i += 1
  }
  return out
}

function distributeCueTiming(cue, chunks) {
  const dur = Math.max(0.2, cue.end - cue.start)
  const weights = chunks.map((c) => Math.max(charWeight(c), 1))
  const totalW = weights.reduce((a, b) => a + b, 0)
  const minSeg = 0.32
  let t = cue.start
  const timed = []

  for (let i = 0; i < chunks.length; i++) {
    let segDur = (weights[i] / totalW) * dur
    segDur = Math.max(minSeg, segDur)
    let end = i === chunks.length - 1 ? cue.end : Math.min(cue.end, t + segDur)
    if (end <= t) end = Math.min(cue.end, t + minSeg)
    timed.push({ text: chunks[i], start: t, end })
    t = end
  }

  if (timed.length > 0) {
    timed[timed.length - 1].end = cue.end
  }
  return timed
}

/**
 * 长句拆成多列竖排段（优先在标点/短语边界断行），并按权重分配时间轴
 */
export function splitVerticalTimedCues(cues, maxCharsPerColumn) {
  const maxCols = maxCharsPerColumn ?? parseEnvInt('SUBTITLE_VERTICAL_MAX_CHARS', 12)
  if (!cues?.length) return []

  const out = []

  for (const cue of cues) {
    const text = stripSubtitlePunctuation(cue.text)
    if (!text) continue

    let chunks = packTextIntoVerticalColumns(text, maxCols)
    chunks = mergeOrphanCharSegments(chunks, verticalMinChars())
    if (chunks.length <= 1) {
      out.push({ ...cue, text: chunks[0] ?? text })
      continue
    }
    out.push(...distributeCueTiming(cue, chunks))
  }

  return out
}
