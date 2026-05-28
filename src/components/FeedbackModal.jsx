import { useEffect } from 'react'

const FEEDBACK_QR_URL = `${import.meta.env.BASE_URL}feedback-wechat-qr.png`.replace(
  /([^:]\/)\/+/g,
  '$1',
)

export function FeedbackModal({ open, onClose }) {
  useEffect(() => {
    if (!open) return undefined
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prev
      window.removeEventListener('keydown', onKey)
    }
  }, [open, onClose])

  if (!open) return null

  return (
    <div className="feedback-modal-backdrop" role="presentation">
      <button
        type="button"
        className="feedback-modal-scrim"
        aria-label="关闭"
        onClick={onClose}
      />
      <div className="feedback-modal" role="dialog" aria-modal="true" aria-label="问题反馈">
        <button
          type="button"
          className="feedback-modal-close"
          onClick={onClose}
          aria-label="关闭"
        >
          ×
        </button>
        <p className="feedback-modal-title">问题反馈</p>
        <p className="feedback-modal-hint">微信扫码添加好友，反馈使用问题</p>
        <img
          className="feedback-modal-qr"
          src={FEEDBACK_QR_URL}
          alt="微信扫码添加好友进行问题反馈"
          width={280}
          height={280}
        />
      </div>
    </div>
  )
}
