import { useEffect } from 'react'

/**
 * @param {{ open: boolean, onClose: () => void, onConfirm: () => void, pointsCost: number, confirming?: boolean }} props
 */
export function BgmGenerateConfirmModal({ open, onClose, onConfirm, pointsCost, confirming = false }) {
  useEffect(() => {
    if (!open) return undefined
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e) => {
      if (e.key === 'Escape' && !confirming) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prev
      window.removeEventListener('keydown', onKey)
    }
  }, [open, onClose, confirming])

  if (!open) return null

  const costLabel = Number.isInteger(pointsCost) ? String(pointsCost) : String(pointsCost)

  return (
    <div className="confirm-modal-backdrop" role="presentation">
      <button
        type="button"
        className="confirm-modal-scrim"
        aria-label="关闭"
        disabled={confirming}
        onClick={onClose}
      />
      <div className="confirm-modal" role="dialog" aria-modal="true" aria-labelledby="bgm-generate-confirm-title">
        <p id="bgm-generate-confirm-title" className="confirm-modal-title">
          AI 配乐
        </p>
        <p className="confirm-modal-body">
          生成 AI 音乐将消耗 <strong>{costLabel}</strong> 积分，确认后继续。
        </p>
        <div className="confirm-modal-actions">
          <button type="button" className="btn btn-ghost" disabled={confirming} onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={confirming}
            onClick={onConfirm}
          >
            {confirming ? (
              <>
                <span className="spinner" /> 生成中…
              </>
            ) : (
              '确认生成'
            )}
          </button>
        </div>
      </div>
    </div>
  )
}
