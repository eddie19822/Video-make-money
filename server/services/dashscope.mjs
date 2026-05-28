import {
  QUOTE_CHAR_MIN,
  QUOTE_CHAR_MAX,
  countQuoteChars,
  quoteLengthStatus,
} from './videoConstants.mjs'

const QUOTE_TARGET = Math.round((QUOTE_CHAR_MIN + QUOTE_CHAR_MAX) / 2)
const MAX_GENERATE_ATTEMPTS = 4
const MAX_EXPAND_ATTEMPTS = 4
const MAX_SHRINK_ATTEMPTS = 2

const QUOTE_STYLE_POOL = [
  {
    id: 'counter-intuitive',
    name: '反常识断言',
    brief:
      '先抛一句让人愣住的反常识判断（挑战「努力就有回报」「时间治愈一切」这类默认信念），再用 2–3 句轻轻落地到情绪与选择。开头禁止「其实」「不是……而是」连用。',
  },
  {
    id: 'second-person-hook',
    name: '第二人称质问',
    brief:
      '用「你」开头或贯穿，像深夜对话里的一句追问（例如「你究竟在等谁点头？」），反常识点藏在问句里；不要排比三连「你是不是…是不是…」。',
  },
  {
    id: 'scene-flip',
    name: '场景顿悟',
    brief:
      '从一个极具体画面切入（电梯、雨夜、未回的消息、关掉的灯），最后一句反转认知；避免「有些路只能一个人走」「深夜的…」等泛滥意象。',
  },
  {
    id: 'paradox-pair',
    name: '悖论对照',
    brief:
      '用两组看似矛盾的话形成张力（越…越… / 最…的往往是…），让读者感到「不对劲但说得通」；两句结构要不对称，别写成对联。',
  },
  {
    id: 'quiet-bomb',
    name: '轻句重击',
    brief:
      '前两句极短、极冷（每句 8–14 字），后 1–2 句突然拉长、说出反常识的真相；节奏要有落差，不要四句一样长。',
  },
  {
    id: 'time-anchor',
    name: '时间锚点',
    brief:
      '用「三年前的你 / 下一次天亮 / 三十岁那年」这类时间刻度开场，说出与直觉相反的人生结论；禁止「多年以后」「终有一天」套话。',
  },
  {
    id: 'definition-rewrite',
    name: '重定义',
    brief:
      '给某个常见词（勇敢、放下、成熟、孤独）下一句颠覆字典的定义，让人想截图；不要「真正的X不是Y，而是Z」固定模板。',
  },
  {
    id: 'permission-slip',
    name: '允许式反转',
    brief:
      '告诉别人「你可以不必…」（不必坚强、不必原谅、不必解释），反常识在于：社会要你做的，你其实可以不做；语气温柔，不鸡汤。',
  },
]

const BANNED_PATTERNS_HINT = `禁用烂梗与同质句式（命中任一条视为失败，需重写）：
- 「有些路只能一个人走」「时间会治愈」「愿你三冬暖」类网络金句
- 连续四句都是「不是A，而是B」或「你以为…其实…」
- 每句都以「我们」开头、或每句都是 20 字左右的整齐排比
- 「余生」「岁月」「山河」堆砌古风`;

const QUOTE_SYSTEM = `你是一位写 30 秒短视频情感口播的顶级中文文案，擅长反常识、强钩子、高完播。

【内容——与字数同等重要】
- 必须有一个「反常识」核心：挑战观众的默认信念，让人愣一下再点头
- 开头 1–2 句必须有吸引力（质问、悖论、具体场景、颠覆定义），禁止温吞铺垫
- 每次生成句式结构必须不同：长短句交错、节奏有起伏，禁止四句工整对联体
- ${BANNED_PATTERNS_HINT}

【字数——不达标即失败】
- quote 去掉空格与换行后，必须 ${QUOTE_CHAR_MIN}–${QUOTE_CHAR_MAX} 字
- 推荐 ${QUOTE_TARGET} 字（约 28–30 秒口播）
- 可用 3–5 句，句长要有明显差异，不要机械凑满字数

【输出】
只输出一行 JSON，无其它文字：
{"quote":"……","mood":"melancholy|healing|hopeful|neutral"}`

function pickQuoteStyle() {
  const i = Math.floor(Math.random() * QUOTE_STYLE_POOL.length)
  return QUOTE_STYLE_POOL[i]
}

function buildQuoteUserPrompt() {
  const style = pickQuoteStyle()
  return `写一条 30 秒情感口播语录。

【本次句式框架——必须遵守】
风格名：${style.name}
写法：${style.brief}

硬性要求：
1. quote 必须是 ${QUOTE_CHAR_MIN}–${QUOTE_CHAR_MAX} 字（目标 ${QUOTE_TARGET} 字）
2. 全文围绕上述框架展开，不要偷换为其它套路
3. 必须有反常识点 + 强开头；输出前自己数清字数
4. 与常见情感语录相比，句式要新鲜，不要像抄来的模板

其它：真诚、好懂、有画面感；不要英文、不要标题、不要列表、不要 hashtag。

mood 四选一：melancholy / healing / hopeful / neutral（与文案情绪一致）。`
}

function buildRetryUserPrompt(quote, charCount, level) {
  if (level === 'short') {
    return `不合格：仅 ${charCount} 字，少于下限 ${QUOTE_CHAR_MIN} 字。
请扩写至 ${QUOTE_CHAR_MIN}–${QUOTE_CHAR_MAX} 字（目标 ${QUOTE_TARGET} 字），保持原意、mood、反常识角度与句式节奏，不要改成套路排比。

原文：
${quote}

只输出 JSON。`
  }
  return `不合格：${charCount} 字，超过上限 ${QUOTE_CHAR_MAX} 字。
请压缩到 ${QUOTE_CHAR_MIN}–${QUOTE_CHAR_MAX} 字，保留最强钩子与反常识句，删废话。

原文：
${quote}

只输出 JSON。`
}

function buildExpandOnlyPrompt(quote, charCount, mood) {
  const need = QUOTE_CHAR_MIN - charCount
  return `任务：把口播文案扩写到合格字数。

当前：${charCount} 字（不合格，还差至少 ${need} 字）
目标：${QUOTE_CHAR_MIN}–${QUOTE_CHAR_MAX} 字，建议 ${QUOTE_TARGET} 字
mood 保持：${mood}

规则：
- 在原文基础上自然续写 1–2 句，或把每句写饱满，不要换主题
- 保持原文的反常识角度与句式节奏，不要改成四平八稳的排比
- 扩写后全文必须 ≥ ${QUOTE_CHAR_MIN} 字且 ≤ ${QUOTE_CHAR_MAX} 字
- 输出前数清字数

原文：
${quote}

只输出 JSON：{"quote":"……","mood":"${mood}"}`
}

const EXPAND_SYSTEM = `你是口播文案扩写器。你的唯一任务是：把用户给的短文扩写到 ${QUOTE_CHAR_MIN}–${QUOTE_CHAR_MAX} 字（目标 ${QUOTE_TARGET} 字）。少于 ${QUOTE_CHAR_MIN} 字视为失败。只输出一行 JSON。`

function trimQuoteToMax(text, maxChars) {
  let n = 0
  let out = ''
  for (const ch of text) {
    if (!/\s/.test(ch)) {
      if (n >= maxChars) break
      n++
    }
    out += ch
  }
  return out.trim()
}

function parseQuoteResponse(rawText) {
  let quote = rawText
  let mood = 'neutral'

  const jsonMatch = rawText.match(/\{[\s\S]*\}/)
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[0])
      if (parsed.quote) quote = String(parsed.quote).trim()
      if (parsed.mood) mood = String(parsed.mood).trim().toLowerCase()
    } catch {
      /* 回退为纯文本 */
    }
  }

  quote = quote
    .replace(/^["「『]+|["」』]+$/g, '')
    .replace(/\n{2,}/g, '\n')
    .trim()

  const allowed = new Set(['melancholy', 'healing', 'hopeful', 'neutral'])
  if (!allowed.has(mood)) mood = 'neutral'

  return { quote, mood, charCount: countQuoteChars(quote) }
}

async function callDashScope(apiKey, model, messages, temperature = 0.82) {
  const url =
    process.env.DASHSCOPE_CHAT_COMPLETIONS_URL?.trim() ||
    'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions'

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey.trim()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: model.trim() || 'qwen-plus',
      messages,
      temperature,
      max_tokens: 768,
    }),
  })

  const raw = await res.text()
  let json
  try {
    json = JSON.parse(raw)
  } catch {
    throw new Error(`DashScope 返回非 JSON：${raw.slice(0, 300)}`)
  }

  if (!res.ok) {
    const msg = json?.error?.message || `HTTP ${res.status}`
    throw new Error(`生成语录失败：${msg}`)
  }

  const rawText = json?.choices?.[0]?.message?.content?.trim()
  if (!rawText) throw new Error('模型返回空内容')
  return rawText
}

function inTargetRange(charCount) {
  return charCount >= QUOTE_CHAR_MIN && charCount <= QUOTE_CHAR_MAX
}

function pickCloserToTarget(a, b) {
  if (!a) return b
  if (!b) return a
  const da = Math.abs(a.charCount - QUOTE_TARGET)
  const db = Math.abs(b.charCount - QUOTE_TARGET)
  if (inTargetRange(a.charCount) && !inTargetRange(b.charCount)) return a
  if (inTargetRange(b.charCount) && !inTargetRange(a.charCount)) return b
  return da <= db ? a : b
}

/** 扩写/压缩直到进入字数区间，否则抛错 */
async function ensureQuoteInRange(apiKey, model, seed) {
  let current = { ...seed }

  for (let i = 0; i < MAX_EXPAND_ATTEMPTS && current.charCount < QUOTE_CHAR_MIN; i++) {
    const rawText = await callDashScope(
      apiKey,
      model,
      [
        { role: 'system', content: EXPAND_SYSTEM },
        {
          role: 'user',
          content: buildExpandOnlyPrompt(current.quote, current.charCount, current.mood),
        },
      ],
      0.35,
    )
    const next = parseQuoteResponse(rawText)
    if (!next.quote) continue
    if (next.charCount >= current.charCount) {
      current = { quote: next.quote, mood: next.mood || current.mood, charCount: next.charCount }
    }
    if (inTargetRange(current.charCount)) return current
  }

  for (let i = 0; i < MAX_SHRINK_ATTEMPTS && current.charCount > QUOTE_CHAR_MAX; i++) {
    const rawText = await callDashScope(
      apiKey,
      model,
      [
        { role: 'system', content: QUOTE_SYSTEM },
        {
          role: 'user',
          content: buildRetryUserPrompt(current.quote, current.charCount, 'long'),
        },
      ],
      0.35,
    )
    const next = parseQuoteResponse(rawText)
    if (!next.quote) break
    if (next.charCount < current.charCount) {
      current = { quote: next.quote, mood: next.mood || current.mood, charCount: next.charCount }
    }
    if (inTargetRange(current.charCount)) return current
  }

  if (current.charCount > QUOTE_CHAR_MAX) {
    const quote = trimQuoteToMax(current.quote, QUOTE_CHAR_MAX)
    current = {
      quote,
      mood: current.mood,
      charCount: countQuoteChars(quote),
    }
  }

  if (current.charCount < QUOTE_CHAR_MIN) {
    throw new Error(
      `文案字数未达标（${current.charCount} 字，需要 ${QUOTE_CHAR_MIN}–${QUOTE_CHAR_MAX} 字），请再次点击「一键生成语录」`,
    )
  }

  return current
}

function buildCategoryQuoteUserPrompt(category) {
  const style = pickQuoteStyle()
  const moodHint = category.defaultMood || 'neutral'
  return `写一条 30 秒短视频情感口播语录（互联网爆款口播风格，适合抖音/视频号）。

【文案类型——必须严格遵守】
类型：${category.label}｜${category.tagline}
要求：${category.description}

【本次句式框架——必须遵守】
风格名：${style.name}
写法：${style.brief}

硬性要求：
1. quote 必须是 ${QUOTE_CHAR_MIN}–${QUOTE_CHAR_MAX} 字（目标 ${QUOTE_TARGET} 字），不得超过 ${QUOTE_CHAR_MAX} 字
2. 全文情绪与「${category.label}」一致，不要跑题到其它类型
3. 必须有强开头 + 高完播节奏；输出前自己数清字数
4. 真诚、好懂、有画面感；不要英文、不要标题、不要列表、不要 hashtag

mood 四选一：melancholy / healing / hopeful / neutral（推荐 ${moodHint}，与文案一致）。`
}

function buildCustomTopicUserPrompt(topic) {
  const style = pickQuoteStyle()
  const trimmed = String(topic).trim()
  return `写一条 30 秒短视频口播文案（互联网爆款口播风格，适合抖音/视频号竖屏 Vlog）。

【用户自定义主题——必须严格遵守】
用户给出的主题：${trimmed}

要求：
- 全文紧扣该主题展开，口播内容要让听众立刻感到「这就是在讲这个主题」
- 若主题是场景、事件、人物或节日，要有具体画面；若主题是观点、情绪或态度，要有清晰立场
- 不要偏题到与主题无关的泛泛鸡汤；不要机械重复主题原句超过两次

【本次句式框架——必须遵守】
风格名：${style.name}
写法：${style.brief}

硬性要求：
1. quote 必须是 ${QUOTE_CHAR_MIN}–${QUOTE_CHAR_MAX} 字（目标 ${QUOTE_TARGET} 字），不得超过 ${QUOTE_CHAR_MAX} 字
2. 必须有强开头 + 高完播节奏；输出前自己数清字数
3. 真诚、好懂、有画面感；不要英文、不要标题、不要列表、不要 hashtag

mood 四选一：melancholy / healing / hopeful / neutral（与文案情绪一致）。`
}

/** 按用户自定义主题生成一条口播文案 */
export async function generateCustomTopicQuote(apiKey, model = 'qwen-plus', topic) {
  const trimmed = String(topic ?? '').trim()
  if (!trimmed) {
    throw new Error('请填写自定义主题')
  }
  if (!apiKey?.trim()) {
    throw new Error('未配置 DASHSCOPE_API_KEY，请在 .env 中填写阿里云 API Key')
  }

  const messages = [
    { role: 'system', content: QUOTE_SYSTEM },
    { role: 'user', content: buildCustomTopicUserPrompt(trimmed) },
  ]

  let best = null

  for (let attempt = 0; attempt < MAX_GENERATE_ATTEMPTS; attempt++) {
    const temperature = attempt === 0 ? 0.88 : 0.62
    const rawText = await callDashScope(apiKey, model, messages, temperature)
    const parsed = parseQuoteResponse(rawText)

    if (!parsed.quote) throw new Error('模型返回空语录')

    best = pickCloserToTarget(best, parsed)

    if (inTargetRange(parsed.charCount)) {
      best = parsed
      break
    }

    const status = quoteLengthStatus(parsed.quote)
    if (attempt < MAX_GENERATE_ATTEMPTS - 1) {
      messages.push({ role: 'assistant', content: rawText })
      messages.push({
        role: 'user',
        content: buildRetryUserPrompt(parsed.quote, parsed.charCount, status.level),
      })
    }
  }

  if (!best?.quote) {
    throw new Error('生成语录失败，请重试')
  }

  const ensured = await ensureQuoteInRange(apiKey, model, best)
  const quoteLength = quoteLengthStatus(ensured.quote)
  return {
    quote: ensured.quote,
    mood: ensured.mood || 'neutral',
    charCount: ensured.charCount,
    quoteLength,
    lengthInRange: quoteLength.level === 'ok',
  }
}

/** 按五大文案类型生成一条语录（≤100 字） */
export async function generateCategoryQuote(apiKey, model = 'qwen-plus', category) {
  if (!category?.id) {
    throw new Error('缺少文案类型 category')
  }
  if (!apiKey?.trim()) {
    throw new Error('未配置 DASHSCOPE_API_KEY，请在 .env 中填写阿里云 API Key')
  }

  const messages = [
    { role: 'system', content: QUOTE_SYSTEM },
    { role: 'user', content: buildCategoryQuoteUserPrompt(category) },
  ]

  let best = null

  for (let attempt = 0; attempt < MAX_GENERATE_ATTEMPTS; attempt++) {
    const temperature = attempt === 0 ? 0.88 : 0.62
    const rawText = await callDashScope(apiKey, model, messages, temperature)
    const parsed = parseQuoteResponse(rawText)

    if (!parsed.quote) throw new Error('模型返回空语录')

    best = pickCloserToTarget(best, parsed)

    if (inTargetRange(parsed.charCount)) {
      best = parsed
      break
    }

    const status = quoteLengthStatus(parsed.quote)
    if (attempt < MAX_GENERATE_ATTEMPTS - 1) {
      messages.push({ role: 'assistant', content: rawText })
      messages.push({
        role: 'user',
        content: buildRetryUserPrompt(parsed.quote, parsed.charCount, status.level),
      })
    }
  }

  if (!best?.quote) {
    throw new Error('生成语录失败，请重试')
  }

  const ensured = await ensureQuoteInRange(apiKey, model, best)
  const quoteLength = quoteLengthStatus(ensured.quote)
  return {
    quote: ensured.quote,
    mood: ensured.mood || category.defaultMood || 'neutral',
    charCount: ensured.charCount,
    quoteLength,
    lengthInRange: quoteLength.level === 'ok',
  }
}

export async function generateEmotionalQuote(apiKey, model = 'qwen-plus') {
  if (!apiKey?.trim()) {
    throw new Error('未配置 DASHSCOPE_API_KEY，请在 .env 中填写阿里云 API Key')
  }

  const messages = [
    { role: 'system', content: QUOTE_SYSTEM },
    { role: 'user', content: buildQuoteUserPrompt() },
  ]

  let best = null

  for (let attempt = 0; attempt < MAX_GENERATE_ATTEMPTS; attempt++) {
    const temperature = attempt === 0 ? 0.88 : 0.62
    const rawText = await callDashScope(apiKey, model, messages, temperature)
    const parsed = parseQuoteResponse(rawText)

    if (!parsed.quote) throw new Error('模型返回空语录')

    best = pickCloserToTarget(best, parsed)

    if (inTargetRange(parsed.charCount)) {
      best = parsed
      break
    }

    const status = quoteLengthStatus(parsed.quote)
    if (attempt < MAX_GENERATE_ATTEMPTS - 1) {
      messages.push({ role: 'assistant', content: rawText })
      messages.push({
        role: 'user',
        content: buildRetryUserPrompt(parsed.quote, parsed.charCount, status.level),
      })
    }
  }

  if (!best?.quote) {
    throw new Error('生成语录失败，请重试')
  }

  const ensured = await ensureQuoteInRange(apiKey, model, best)
  const quoteLength = quoteLengthStatus(ensured.quote)
  return {
    quote: ensured.quote,
    mood: ensured.mood,
    charCount: ensured.charCount,
    quoteLength,
    lengthInRange: quoteLength.level === 'ok',
  }
}

const ARTISTIC_THEMES = [
  '深夜独处与自洽',
  '告别与释怀',
  '等待与放手',
  '自我原谅',
  '沉默里的力量',
  '成长后的回望',
  '爱与边界',
  '城市里的孤独',
  '雨夜与记忆',
  '勇气不是不哭',
  '时间教会的事',
  '与自己和解',
  '错过的温柔',
  '重新开始的清晨',
  '成年人的体面',
  '不必讨好的自由',
  '慢下来的生活',
  '遗憾里的礼物',
  '陪伴与距离',
  '梦醒后的清醒',
  '写信给过去的自己',
  '灯火与人海',
  '风与远方',
  '家与漂泊',
  '一句迟到的谢谢',
]

const ARTISTIC_QUOTE_SYSTEM = `你是一位写情感短视频口播的中文短句作者。作品要有文学性与画面感，思想深刻，但用词朴素、一听就懂，不堆砌辞藻、不装高深。

【字数——硬性】
- quote 去掉空格与换行后必须 ${QUOTE_CHAR_MIN}–${QUOTE_CHAR_MAX} 字（目标 ${QUOTE_TARGET} 字）
- 3–5 句，长短句交错，适合 30 秒朗读

【内容】
- 每篇只讲一个情绪核心，有具体意象（光、雨、窗、路、电话等），避免空泛鸡汤
- 可以温柔、可以克制，但不要网络烂梗与同质排比
- ${BANNED_PATTERNS_HINT}

【输出】
只输出一行 JSON：
{"quote":"……","mood":"melancholy|healing|hopeful|neutral"}`

function buildArtisticUserPrompt({ index, theme, avoidQuotes }) {
  const avoidBlock =
    avoidQuotes.length > 0
      ? `\n【禁止重复】以下开头/意象/句式已用过，本条必须完全不同（勿只改几个字）：\n${avoidQuotes
          .filter(Boolean)
          .map((q, i) => `${i + 1}. ${String(q).replace(/\s+/g, '').slice(0, 36)}…`)
          .join('\n')}`
      : ''

  return `写第 ${index} 条情感口播语录（批量库用，须与已有条目差异明显）。

【主题启发——勿照搬标题，只作情绪方向】
${theme}

要求：
1. ${QUOTE_CHAR_MIN}–${QUOTE_CHAR_MAX} 字，输出前数清字数
2. 有艺术性、有洞察、普通人能听懂
3. 句式新鲜，不要像常见情感语录模板${avoidBlock}

mood 四选一：melancholy / healing / hopeful / neutral。`
}

/** 批量库：艺术性 + 易懂 + 75–100 字，可传入已生成文案防重复 */
export async function generateArtisticEmotionalQuote(
  apiKey,
  model = 'qwen-plus',
  options = {},
) {
  if (!apiKey?.trim()) {
    throw new Error('未配置 DASHSCOPE_API_KEY')
  }

  const index = options.index ?? 1
  const theme =
    options.theme ??
    ARTISTIC_THEMES[(index - 1) % ARTISTIC_THEMES.length]
  const avoidQuotes = options.avoidQuotes ?? []

  const messages = [
    { role: 'system', content: ARTISTIC_QUOTE_SYSTEM },
    { role: 'user', content: buildArtisticUserPrompt({ index, theme, avoidQuotes }) },
  ]

  let best = null

  for (let attempt = 0; attempt < MAX_GENERATE_ATTEMPTS; attempt++) {
    const temperature = attempt === 0 ? 0.9 : 0.65
    const rawText = await callDashScope(apiKey, model, messages, temperature)
    const parsed = parseQuoteResponse(rawText)
    if (!parsed.quote) throw new Error('模型返回空语录')

    best = pickCloserToTarget(best, parsed)
    if (inTargetRange(parsed.charCount)) {
      best = parsed
      break
    }

    const status = quoteLengthStatus(parsed.quote)
    if (attempt < MAX_GENERATE_ATTEMPTS - 1) {
      messages.push({ role: 'assistant', content: rawText })
      messages.push({
        role: 'user',
        content: buildRetryUserPrompt(parsed.quote, parsed.charCount, status.level),
      })
    }
  }

  if (!best?.quote) throw new Error('生成语录失败')

  const ensured = await ensureQuoteInRange(apiKey, model, best)
  const quoteLength = quoteLengthStatus(ensured.quote)
  return {
    quote: ensured.quote,
    mood: ensured.mood,
    charCount: ensured.charCount,
    quoteLength,
    lengthInRange: quoteLength.level === 'ok',
    theme,
  }
}
