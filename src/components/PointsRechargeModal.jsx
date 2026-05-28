import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { api } from '../api.js'
import { useAuth } from '../auth/AuthContext.jsx'
import { useToast } from '../toast/ToastContext.jsx'

export function PointsRechargeModal({ open, onClose }) {
  const { points, defaultSignupPoints, refreshMe } = useAuth()
  const { showToast } = useToast()
  const [packs, setPacks] = useState([])
  const [loadingPacks, setLoadingPacks] = useState(false)
  const [loadingPackId, setLoadingPackId] = useState(null)
  const [payModal, setPayModal] = useState(null)
  const [qrSrc, setQrSrc] = useState(null)
  const pollRef = useRef(null)

  const balance = points ?? 0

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

  useEffect(() => {
    if (!open) return
    setLoadingPacks(true)
    api('/api/payment/packs')
      .then((data) => setPacks(data.packs || []))
      .catch((e) => showToast(e.message || '无法加载充值套餐'))
      .finally(() => setLoadingPacks(false))
  }, [open, showToast])

  useEffect(() => {
    if (!payModal?.codeUrl) {
      setQrSrc(null)
      return undefined
    }
    let cancelled = false
    void import('qrcode')
      .then((QR) => QR.default.toDataURL(payModal.codeUrl, { width: 240, margin: 2 }))
      .then((url) => {
        if (!cancelled) setQrSrc(url)
      })
      .catch(() => setQrSrc(null))
    return () => {
      cancelled = true
    }
  }, [payModal?.codeUrl])

  const checkPaid = useCallback(async () => {
    const data = await refreshMe()
    const b = data?.points?.balance ?? null
    if (b == null || !payModal) return
    if (b >= payModal.balanceBefore + payModal.expectedGain - 1e-9) {
      setPayModal(null)
      showToast('充值成功，积分已到账')
      onClose()
    }
  }, [refreshMe, payModal, showToast, onClose])

  useEffect(() => {
    if (!payModal) {
      if (pollRef.current) {
        clearInterval(pollRef.current)
        pollRef.current = null
      }
      return undefined
    }
    pollRef.current = setInterval(() => {
      void checkPaid()
    }, 2000)
    return () => {
      if (pollRef.current) clearInterval(pollRef.current)
      pollRef.current = null
    }
  }, [payModal, checkPaid])

  async function buy(packId) {
    setLoadingPackId(packId)
    const balanceBefore = balance
    try {
      const data = await api('/api/payment/wechat/native', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ packId }),
      })
      if (!data.codeUrl || data.points == null) {
        showToast('下单返回异常，请稍后重试')
        return
      }
      setPayModal({
        codeUrl: data.codeUrl,
        expectedGain: data.points,
        balanceBefore,
        description: data.description || `购买 ${data.points} 积分`,
      })
    } catch (e) {
      showToast(e.message || '下单失败')
    } finally {
      setLoadingPackId(null)
    }
  }

  if (!open) return null

  return createPortal(
    <>
      <div className="points-recharge-backdrop" role="presentation">
        <button type="button" className="points-recharge-scrim" aria-label="关闭" onClick={onClose} />
        <div className="points-recharge-dialog" role="dialog" aria-modal="true" aria-labelledby="points-recharge-title">
          <button type="button" className="points-recharge-close" onClick={onClose} aria-label="关闭">
            ×
          </button>
          <h2 id="points-recharge-title" className="points-recharge-title">
            充值积分
          </h2>
          <p className="points-recharge-lead">微信扫码支付，秒级到账。</p>

          <div className="points-pay-notice" role="note">
            <p className="points-pay-notice-title">支付说明</p>
            <ul className="points-pay-notice-list">
              <li>请用电脑或另一台手机打开本页面，再用手机微信扫二维码付款。</li>
              <li>请勿保存二维码到相册后稍后再付，保存后支付会失效。</li>
            </ul>
          </div>

          <div className="points-recharge-balance">
            <span className="points-recharge-balance-label">当前余额</span>
            <span className="points-recharge-balance-value">
              {balance == null ? '—' : Number.isInteger(Number(balance)) ? balance : Number(balance).toFixed(1)}{' '}
              积分
            </span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void refreshMe()}>
              刷新
            </button>
          </div>

          {loadingPacks ? (
            <p className="points-recharge-muted">加载套餐中…</p>
          ) : packs.length === 0 ? (
            <p className="points-recharge-muted">暂无可用套餐</p>
          ) : (
            <div className="points-pack-grid">
              {packs.map((pack) => (
                <div key={pack.id} className="points-pack-card">
                  <div className="points-pack-head">
                    <span className="points-pack-label">{pack.label}</span>
                    <span className="points-pack-price">¥{pack.priceYuan}</span>
                  </div>
                  <p className="points-pack-points">
                    {pack.points}
                    <span className="points-pack-unit"> 积分</span>
                  </p>
                  <button
                    type="button"
                    className="btn btn-primary points-pack-buy"
                    disabled={loadingPackId != null}
                    onClick={() => void buy(pack.id)}
                  >
                    {loadingPackId === pack.id ? '下单中…' : '去支付'}
                  </button>
                </div>
              ))}
            </div>
          )}

          <p className="points-recharge-foot">
            注册送 {defaultSignupPoints} 积分 · 支付后自动到账
          </p>
        </div>
      </div>

      {payModal ? (
        <div className="points-pay-qr-backdrop" role="presentation">
          <div className="points-pay-qr-dialog" role="dialog" aria-modal="true">
            <button
              type="button"
              className="points-recharge-close"
              onClick={() => setPayModal(null)}
              aria-label="关闭"
            >
              ×
            </button>
            <h3 className="points-pay-qr-title">微信扫码支付</h3>
            <p className="points-pay-qr-desc">{payModal.description}</p>
            <div className="points-pay-notice points-pay-notice--qr" role="note">
              <p>
                请用<strong>电脑或另一台手机</strong>打开本页，再用<strong>手机微信</strong>扫下方二维码。
              </p>
              <p className="points-pay-notice-warn">保存二维码后支付会失效，请当场扫码。</p>
            </div>
            <div className="points-pay-qr-wrap">
              {qrSrc ? (
                <img src={qrSrc} alt="微信支付二维码" width={240} height={240} className="points-pay-qr-img" />
              ) : (
                <div className="points-pay-qr-placeholder">生成二维码中…</div>
              )}
            </div>
            <p className="points-pay-qr-hint">请当场用微信扫一扫，到账后自动关闭</p>
          </div>
        </div>
      ) : null}
    </>,
    document.body,
  )
}
