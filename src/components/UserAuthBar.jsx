import { useState } from 'react'
import { useAuth } from '../auth/AuthContext.jsx'
import { PointsRechargeModal } from './PointsRechargeModal.jsx'
import { InviteGiftModal } from './InviteGiftModal.jsx'

export function UserAuthBar() {
  const { authReady, isLoggedIn, user, points, openLogin, openRegister, logout } = useAuth()
  const [rechargeOpen, setRechargeOpen] = useState(false)
  const [inviteOpen, setInviteOpen] = useState(false)

  if (!authReady) {
    return (
      <div className="user-auth-bar">
        <span className="user-auth-muted">…</span>
      </div>
    )
  }

  if (!isLoggedIn) {
    return (
      <div className="user-auth-bar">
        <button type="button" className="btn btn-ghost btn-sm" onClick={openLogin}>
          登录
        </button>
        <button type="button" className="btn btn-primary btn-sm" onClick={openRegister}>
          注册
        </button>
      </div>
    )
  }

  const label = user.nickname || user.email?.split('@')[0] || '用户'
  const balanceText =
    points == null ? '0' : Number.isInteger(Number(points)) ? String(points) : Number(points).toFixed(1)

  return (
    <>
      <div className="user-auth-bar user-auth-bar--logged">
        <div className="user-credits" title="当前积分余额">
          <span className="user-credits-balance">{balanceText} 积分</span>
          <div className="user-credits-actions">
            <button
              type="button"
              className="user-credits-invite"
              onClick={() => setInviteOpen(true)}
              aria-label="邀请好友，双方各得积分"
            >
              <svg className="user-credits-invite-icon" viewBox="0 0 24 24" width="14" height="14" aria-hidden>
                <path
                  fill="currentColor"
                  d="M20 6h-2.18c.11-.31.18-.65.18-1 0-1.66-1.34-3-3-3-1.05 0-1.96.54-2.5 1.35l-.5.67-.5-.68C10.96 2.54 10.05 2 9 2 7.34 2 6 3.34 6 5c0 .35.07.69.18 1H4c-1.11 0-2 .89-2 2v11c0 1.11.89 2 2 2h16c1.11 0 2-.89 2-2V8c0-1.11-.89-2-2-2zm-5-2c.55 0 1 .45 1 1s-.45 1-1 1-1-.45-1-1 .45-1 1-1zM9 4c.55 0 1 .45 1 1s-.45 1-1 1-1-.45-1-1 .45-1 1-1zm11 15H4v-2h16v2zm0-5H4V8h5.08L7 10.83 8.62 12 11 8.76l1.04 1.42 1.42-1.93L15 10.83 14.92 8H20v6z"
                />
              </svg>
              邀好友
            </button>
            <button
              type="button"
              className="user-credits-recharge"
              onClick={() => setRechargeOpen(true)}
            >
              充值
            </button>
          </div>
        </div>
        <span className="user-auth-email" title={user.email}>
          {label}
        </span>
        <button type="button" className="btn btn-ghost btn-sm user-auth-logout" onClick={logout}>
          退出
        </button>
      </div>
      <PointsRechargeModal open={rechargeOpen} onClose={() => setRechargeOpen(false)} />
      <InviteGiftModal open={inviteOpen} onClose={() => setInviteOpen(false)} />
    </>
  )
}
