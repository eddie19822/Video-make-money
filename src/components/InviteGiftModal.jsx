import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { api } from '../api.js'
import { useToast } from '../toast/ToastContext.jsx'

export function InviteGiftModal({ open, onClose }) {
  const { showToast } = useToast()
  const [loading, setLoading] = useState(false)
  const [inviteCode, setInviteCode] = useState('')
  const [rewardPoints, setRewardPoints] = useState(10)
  const [copied, setCopied] = useState(false)

  const loadCode = useCallback(async () => {
    setLoading(true)
    setCopied(false)
    try {
      const data = await api('/api/account/invite-code')
      setInviteCode(data.inviteCode || '')
      if (data.rewardPoints != null) setRewardPoints(data.rewardPoints)
    } catch (e) {
      showToast(e.message || '获取邀请码失败')
      onClose()
    } finally {
      setLoading(false)
    }
  }, [onClose, showToast])

  useEffect(() => {
    if (!open) return undefined
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    void loadCode()
    return () => {
      document.body.style.overflow = prev
      window.removeEventListener('keydown', onKey)
    }
  }, [open, onClose, loadCode])

  async function copyCode() {
    if (!inviteCode) return
    try {
      await navigator.clipboard.writeText(inviteCode)
      setCopied(true)
      showToast('邀请码已复制')
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      showToast('复制失败，请手动记下邀请码')
    }
  }

  if (!open) return null

  return createPortal(
    <div className="invite-gift-backdrop" role="presentation">
      <button type="button" className="invite-gift-scrim" aria-label="关闭" onClick={onClose} />
      <div
        className="invite-gift-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="invite-gift-title"
      >
        <button type="button" className="invite-gift-close" onClick={onClose} aria-label="关闭">
          ×
        </button>

        <div className="invite-gift-badge" aria-hidden>
          <span className="invite-gift-badge-icon">+{rewardPoints}</span>
          <span className="invite-gift-badge-label">积分</span>
        </div>

        <h2 id="invite-gift-title" className="invite-gift-title">
          邀请好友得积分
        </h2>
        <p className="invite-gift-lead">好友注册时填写你的邀请码，双方各得 {rewardPoints} 积分</p>

        {loading ? (
          <div className="invite-code-card invite-code-card--loading" aria-busy="true">
            <span className="invite-code-skeleton" />
            <span className="invite-gift-muted">正在生成邀请码…</span>
          </div>
        ) : (
          <>
            <button
              type="button"
              className="invite-code-card"
              onClick={() => void copyCode()}
              disabled={!inviteCode}
              aria-label={inviteCode ? `邀请码 ${inviteCode}，点击复制` : '邀请码加载中'}
            >
              <span className="invite-code-label">我的邀请码</span>
              <span className="invite-code-digits">{inviteCode || '------'}</span>
              <span className="invite-code-tap">{copied ? '已复制' : '点击复制'}</span>
            </button>
            <button
              type="button"
              className="btn btn-primary invite-gift-copy"
              disabled={!inviteCode}
              onClick={() => void copyCode()}
            >
              {copied ? '已复制到剪贴板' : '复制邀请码'}
            </button>
          </>
        )}
      </div>
    </div>,
    document.body,
  )
}
