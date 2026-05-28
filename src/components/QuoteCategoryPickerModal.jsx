import { useEffect, useState } from 'react'
import { QUOTE_CATEGORIES } from '../../shared/quoteCategories.mjs'

/**
 * @param {{
 *   open: boolean
 *   onClose: () => void
 *   onSelect: (categoryId: string) => void
 *   onCustomTopic?: (topic: string) => void
 *   loading?: boolean
 * }} props
 */
export function QuoteCategoryPickerModal({
  open,
  onClose,
  onSelect,
  onCustomTopic,
  loading = false,
}) {
  const [customTopic, setCustomTopic] = useState('')

  useEffect(() => {
    if (!open) return undefined
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e) => {
      if (e.key === 'Escape' && !loading) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prev
      window.removeEventListener('keydown', onKey)
    }
  }, [open, onClose, loading])

  useEffect(() => {
    if (!open) setCustomTopic('')
  }, [open])

  if (!open) return null

  const submitCustomTopic = () => {
    const topic = customTopic.trim()
    if (topic.length < 2) return
    if (topic.length > 100) return
    onCustomTopic?.(topic)
  }

  return (
    <div className="confirm-modal-backdrop" role="presentation">
      <button
        type="button"
        className="confirm-modal-scrim"
        aria-label="关闭"
        disabled={loading}
        onClick={onClose}
      />
      <div
        className="confirm-modal quote-category-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="quote-category-picker-title"
      >
        <p id="quote-category-picker-title" className="confirm-modal-title">
          AI 写文案
        </p>

        {onCustomTopic ? (
          <div className="quote-custom-topic">
            <label className="quote-custom-topic-label" htmlFor="quote-custom-topic-input">
              自定义主题
            </label>
            <input
              id="quote-custom-topic-input"
              type="text"
              className="quote-custom-topic-input"
              placeholder="例如：周末露营、毕业告别、职场逆袭…"
              maxLength={100}
              value={customTopic}
              disabled={loading}
              onChange={(e) => setCustomTopic(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && customTopic.trim().length >= 2) {
                  e.preventDefault()
                  submitCustomTopic()
                }
              }}
            />
            <button
              type="button"
              className="btn btn-primary quote-custom-topic-submit"
              disabled={loading || customTopic.trim().length < 2}
              onClick={submitCustomTopic}
            >
              按主题生成
            </button>
            <p className="quote-custom-topic-hint">2–100 字，将按你的主题调用 AI 写口播</p>
          </div>
        ) : null}

        {onCustomTopic ? (
          <p className="quote-category-divider" aria-hidden="true">
            或选择文案类型
          </p>
        ) : (
          <p className="quote-category-divider">选择文案类型</p>
        )}

        <ul className="quote-category-list">
          {QUOTE_CATEGORIES.map((cat) => (
            <li key={cat.id}>
              <button
                type="button"
                className="quote-category-item"
                disabled={loading}
                onClick={() => onSelect(cat.id)}
              >
                <span className="quote-category-item-title">{cat.label}</span>
                <span className="quote-category-item-tag">{cat.tagline}</span>
              </button>
            </li>
          ))}
        </ul>
        <div className="confirm-modal-actions">
          <button type="button" className="btn btn-ghost" disabled={loading} onClick={onClose}>
            取消
          </button>
        </div>
      </div>
    </div>
  )
}
