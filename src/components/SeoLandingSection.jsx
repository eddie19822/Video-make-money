import { SEO_DESCRIPTION, SEO_FAQ, SITE_DISPLAY_NAME } from '../seo/siteSeo.js'

/**
 * 面向搜索引擎与 AI 摘要的可见说明区（GEO + 传统 SEO）。
 * 使用语义化 HTML，关键词自然出现在标题与正文中。
 */
export function SeoLandingSection() {
  return (
    <section className="site-seo" aria-labelledby="site-seo-heading">
      <h2 id="site-seo-heading" className="site-seo-title">
        免费制作竖屏短视频 Vlog · 在线剪辑
      </h2>
      <p className="site-seo-lead">{SEO_DESCRIPTION}</p>

      <div className="site-seo-grid">
        <article className="site-seo-card">
          <h3 className="site-seo-card-title">竖屏短视频 Vlog</h3>
          <p>
            自己写口播、选择文案类型，或输入自定义主题让 AI 撰写，搭配画面素材与配音，快速生成适合抖音、视频号与个人账号的
            <strong>竖屏短视频</strong>，约 30 秒成片。
          </p>
        </article>
        <article className="site-seo-card">
          <h3 className="site-seo-card-title">浏览器内免费剪辑</h3>
          <p>
            无需下载剪辑软件：上传本地视频或搜索素材库，多段拼接、配音、字幕与 BGM 一站完成，属于
            <strong>免费在线视频剪辑</strong>工具，打开网页即可用。
          </p>
        </article>
        <article className="site-seo-card">
          <h3 className="site-seo-card-title">AI 配音与配乐</h3>
          <p>
            多音色试听选型，字幕随配音同步；可选库内 BGM 或 AI 生成纯音乐，让
            <strong>{SITE_DISPLAY_NAME}</strong>更有氛围。
          </p>
        </article>
      </div>

      <h3 className="site-seo-subtitle">常见问题</h3>
      <dl className="site-seo-faq">
        {SEO_FAQ.map(({ q, a }) => (
          <div key={q} className="site-seo-faq-item">
            <dt>{q}</dt>
            <dd>{a}</dd>
          </div>
        ))}
      </dl>

      <p className="site-seo-foot">
        {SITE_DISPLAY_NAME} 由{' '}
        <a href="https://aiganhuole.com/bbs/" rel="noopener noreferrer">
          AI干活网
        </a>{' '}
        提供，与主站账号、积分互通。
      </p>
    </section>
  )
}
