import { useState } from 'react'
import { FeedbackModal } from './FeedbackModal.jsx'

export function FeedbackButton() {
  const [open, setOpen] = useState(false)

  return (
    <>
      <button
        type="button"
        className="btn btn-ghost btn-sm site-feedback-btn"
        onClick={() => setOpen(true)}
      >
        问题反馈
      </button>
      <FeedbackModal open={open} onClose={() => setOpen(false)} />
    </>
  )
}
