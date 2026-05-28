import { useEffect, useState } from 'react'

const QUOTE_PREVIEW_LEN = 20

/** 生成按钮旁的已选摘要卡片（默认收起，点击展开） */
export function SelectionSummaryFloat({
  quote,
  clips = [],
  clipSummary,
  voiceName,
  bgmLabel,
  onRemoveClip,
}) {
  const [panelOpen, setPanelOpen] = useState(false)
  const [quoteExpanded, setQuoteExpanded] = useState(false)
  const trimmed = String(quote || '').trim()

  useEffect(() => {
    setQuoteExpanded(false)
  }, [trimmed])

  const hasQuote = Boolean(trimmed)
  const needsQuoteMore = trimmed.length > QUOTE_PREVIEW_LEN
  const quotePreview = needsQuoteMore
    ? `${trimmed.slice(0, QUOTE_PREVIEW_LEN)}…`
    : trimmed

  const totalSec = clipSummary?.totalSec ?? 0
  const requiredSec = clipSummary?.requiredSec ?? 30
  const durationOk = clipSummary?.sufficient
  const voiceDisplay = voiceName?.trim() || '未选'
  const bgmDisplay = bgmLabel?.trim() || '未选'

  const collapsedSummary = [
    clips.length > 0
      ? `${clips.length} 段${durationOk ? '' : '·时长不足'}`
      : '画面未选',
    voiceDisplay,
    bgmDisplay,
  ].join(' · ')

  return (
    <div
      className={`selection-float-tray${panelOpen ? ' is-panel-open' : ''}`}
      role="region"
      aria-label="已选内容预览"
    >
      <button
        type="button"
        className="selection-float-cap"
        aria-expanded={panelOpen}
        onClick={() => setPanelOpen((v) => !v)}
      >
        <span className="selection-float-cap-dot" aria-hidden="true" />
        <span className="selection-float-cap-title">已选预览</span>
        {!panelOpen ? (
          <span className="selection-float-cap-summary">{collapsedSummary}</span>
        ) : (
          <span className="selection-float-cap-hint">生成前确认</span>
        )}
        <span className="selection-float-cap-toggle" aria-hidden="true">
          {panelOpen ? '收起' : '展开'}
        </span>
      </button>

      {panelOpen ? (
        <div className="selection-float">
          <div className="selection-float-block selection-float-block--quote">
            {hasQuote ? (
              <div className="selection-float-quote-wrap">
                <p className="selection-float-quote">
                  {quoteExpanded ? trimmed : quotePreview}
                </p>
                {needsQuoteMore ? (
                  <button
                    type="button"
                    className="selection-float-more"
                    onClick={(e) => {
                      e.stopPropagation()
                      setQuoteExpanded((v) => !v)
                    }}
                  >
                    {quoteExpanded ? '收起' : '更多'}
                  </button>
                ) : null}
              </div>
            ) : (
              <span className="selection-float-empty">未填写口播</span>
            )}
          </div>

          <div className="selection-float-block selection-float-block--clips">
            <div className="selection-float-label-row">
              <span className="selection-float-label">画面</span>
              {clips.length > 0 ? (
                <span
                  className={
                    durationOk
                      ? 'selection-float-duration selection-float-duration--ok'
                      : 'selection-float-duration selection-float-duration--warn'
                  }
                >
                  {clips.length} 段 · {totalSec.toFixed(1)}s / {requiredSec.toFixed(1)}s
                </span>
              ) : (
                <span className="selection-float-empty">未选择</span>
              )}
            </div>
            {clips.length > 0 ? (
              <div className="selection-float-thumbs" role="list">
                {clips.map((c, index) => (
                  <div
                    key={`${c.type}-${c.id}`}
                    className="selection-float-thumb"
                    role="listitem"
                    title={c.label}
                  >
                    {c.posterSrc ? (
                      <img
                        src={c.posterSrc}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        onError={(e) => {
                          if (
                            c.fallbackPosterSrc &&
                            e.currentTarget.src !== c.fallbackPosterSrc
                          ) {
                            e.currentTarget.src = c.fallbackPosterSrc
                          }
                        }}
                      />
                    ) : (
                      <span className="selection-float-thumb-ph" aria-hidden="true">
                        {index + 1}
                      </span>
                    )}
                    {onRemoveClip ? (
                      <button
                        type="button"
                        className="selection-float-thumb-remove"
                        aria-label={`移除 ${c.label || '素材'}`}
                        onClick={(e) => {
                          e.stopPropagation()
                          onRemoveClip(c.type, c.id)
                        }}
                      >
                        ×
                      </button>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : null}
          </div>

          <div className="selection-float-audio">
            <div className="selection-float-pill" title={voiceDisplay}>
              <span className="selection-float-pill-k">配音</span>
              <span className="selection-float-pill-v">{voiceDisplay}</span>
            </div>
            <div className="selection-float-pill" title={bgmDisplay}>
              <span className="selection-float-pill-k">配乐</span>
              <span className="selection-float-pill-v">{bgmDisplay}</span>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
