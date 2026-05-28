/** 线上 canonical 根路径（与 VITE_PUBLIC_PATH=/vlog/ 一致） */
export const SITE_CANONICAL_ORIGIN = 'https://aiganhuole.com'
export const SITE_PUBLIC_PATH = '/vlog/'
export const SITE_URL = `${SITE_CANONICAL_ORIGIN}${SITE_PUBLIC_PATH}`

/** 站点对外名称 */
export const SITE_DISPLAY_NAME = '视频vlog小助手'

export const SEO_TITLE =
  `${SITE_DISPLAY_NAME} · 免费制作竖屏短视频 Vlog | 在线剪辑出片`

export const SEO_DESCRIPTION =
  '视频vlog小助手：在线制作约 30 秒竖屏短视频。AI 写口播文案（可选类型或自定义主题）、智能配音、配乐与字幕，多段素材一键合成 Vlog。浏览器即可剪辑，无需下载软件，适合抖音、视频号与个人 Vlog 账号。'

export const SEO_KEYWORDS = [
  '视频vlog小助手',
  '免费制作短视频',
  '竖屏短视频',
  'Vlog 剪辑',
  '免费剪辑视频',
  '在线视频剪辑',
  'AI 写口播文案',
  '口播文案 AI',
  '一键出片',
  'AI 配音',
  'AI 配乐',
  '30秒短视频',
  'AI干活网',
].join(', ')

export const SEO_FAQ = [
  {
    q: '可以免费制作短视频 Vlog 吗？',
    a: `可以。在${SITE_DISPLAY_NAME}选择文案类型、输入自定义主题，或由 AI 写口播，搭配视频素材、配音与配乐，一键合成约 30 秒竖屏短视频，浏览器内完成，无需安装剪辑软件。`,
  },
  {
    q: '这是免费的在线视频剪辑工具吗？',
    a: '本站提供免费的在线短视频剪辑流程：上传或搜索素材、编辑口播文案、试听配音、选择 BGM，在本地合成导出 MP4。部分 AI 能力（如自定义主题写文案、AI 配音、AI 生成配乐）可能消耗积分。',
  },
  {
    q: '适合做什么类型的视频？',
    a: '适合生活 Vlog、口播短视频、治愈/励志/情感向文案、节日祝福、日常记录等竖屏内容，也可快速拼接多段素材出片。',
  },
  {
    q: '需要注册吗？',
    a: '浏览与体验部分功能无需注册；登录 AI干活网 账号后可保存积分、充值，并使用需登录的 AI 配音等功能。',
  },
]

export function buildWebApplicationJsonLd() {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: SITE_DISPLAY_NAME,
    url: SITE_URL,
    applicationCategory: 'MultimediaApplication',
    operatingSystem: 'Web',
    browserRequirements: 'Requires JavaScript. Modern browser recommended.',
    inLanguage: 'zh-CN',
    description: SEO_DESCRIPTION,
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'CNY',
      description: '免费使用在线短视频 Vlog 制作与剪辑流程',
    },
    featureList: [
      '免费在线制作竖屏短视频 Vlog',
      'AI 写口播文案（类型或自定义主题）',
      '多音色 AI 配音与字幕',
      '素材搜索与上传、多段拼接',
      'BGM 配乐与一键合成导出',
      '浏览器内免费剪辑，无需下载',
    ],
    provider: {
      '@type': 'Organization',
      name: 'AI干活网',
      url: 'https://aiganhuole.com/bbs/',
    },
  }
}

export function buildFaqPageJsonLd() {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: SEO_FAQ.map(({ q, a }) => ({
      '@type': 'Question',
      name: q,
      acceptedAnswer: {
        '@type': 'Answer',
        text: a,
      },
    })),
  }
}
