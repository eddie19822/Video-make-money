import { useEffect, useState } from 'react'
import { useAuth } from '../auth/AuthContext.jsx'
import { useToast } from '../toast/ToastContext.jsx'

function LoginPanel({ onSwitchToRegister }) {
  const { login, registeredHint } = useAuth()
  const { showToast } = useToast()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)

  async function onSubmit(e) {
    e.preventDefault()
    setBusy(true)
    try {
      await login(email, password)
    } catch (err) {
      showToast(err.message || '登录失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="auth-panel">
      <div className="auth-panel-head">
        <div className="auth-panel-icon auth-panel-icon--login">→</div>
        <h2>登录</h2>
        <p>使用 AI干活网 账号，积分通用</p>
        {registeredHint ? (
          <p className="auth-hint auth-hint--ok">注册成功，请登录</p>
        ) : null}
      </div>

      <form className="auth-form" onSubmit={onSubmit}>
        <label>
          <span>邮箱</span>
          <input
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@email.com"
          />
        </label>
        <label>
          <span>密码</span>
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
          />
        </label>
        <button type="submit" className="btn btn-primary auth-submit" disabled={busy}>
          {busy ? '登录中…' : '登录'}
        </button>
      </form>

      <p className="auth-switch">
        没有账号？{' '}
        <button type="button" className="auth-link" onClick={onSwitchToRegister}>
          注册
        </button>
      </p>
    </div>
  )
}

function RegisterPanel({ onSwitchToLogin }) {
  const { register, sendRegisterCode } = useAuth()
  const { showToast } = useToast()
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [inviteCode, setInviteCode] = useState('')
  const [codeHint, setCodeHint] = useState('')
  const [success, setSuccess] = useState(false)
  const [busy, setBusy] = useState(false)
  const [sendingCode, setSendingCode] = useState(false)

  async function handleSendCode() {
    setCodeHint('')
    if (!email.trim()) {
      showToast('请先填写邮箱')
      return
    }
    setSendingCode(true)
    try {
      await sendRegisterCode(email)
      setCodeHint('验证码已发送，请查收邮件')
    } catch (err) {
      showToast(err.message || '发送失败')
    } finally {
      setSendingCode(false)
    }
  }

  async function onSubmit(e) {
    e.preventDefault()
    if (password !== confirmPassword) {
      showToast('两次输入的密码不一致')
      return
    }
    if (password.length < 8) {
      showToast('密码长度至少为 8 位')
      return
    }
    if (code.length !== 6) {
      showToast('请填写 6 位邮箱验证码')
      return
    }
    const invite = inviteCode.trim()
    if (invite && !/^\d{6}$/.test(invite)) {
      showToast('邀请码须为 6 位数字')
      return
    }
    setBusy(true)
    try {
      await register({ email, password, code, inviteCode: invite || undefined })
      setSuccess(true)
      setTimeout(() => onSwitchToLogin(), 1200)
    } catch (err) {
      showToast(err.message || '注册失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="auth-panel">
      <div className="auth-panel-head">
        <div className="auth-panel-icon auth-panel-icon--register">+</div>
        <h2>注册</h2>
        <p>新用户送积分，与主站账号一致</p>
      </div>

      {success ? (
        <p className="auth-hint auth-hint--ok">注册成功，请登录</p>
      ) : (
        <form className="auth-form" onSubmit={onSubmit}>
          <label>
            <span>邮箱</span>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@email.com"
            />
          </label>
          <label>
            <span>邮箱验证码</span>
            <div className="auth-code-row">
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                placeholder="6 位数字"
              />
              <button
                type="button"
                className="btn btn-ghost auth-code-btn"
                disabled={sendingCode}
                onClick={() => void handleSendCode()}
              >
                {sendingCode ? '发送中…' : '获取验证码'}
              </button>
            </div>
            {codeHint ? <p className="auth-code-hint">{codeHint}</p> : null}
          </label>
          <label>
            <span>邀请码（选填）</span>
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value.replace(/\D/g, ''))}
              placeholder="6 位数字，填写后双方各得 10 积分"
            />
          </label>
          <label>
            <span>密码</span>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="至少 8 位密码"
            />
          </label>
          <label>
            <span>确认密码</span>
            <input
              type="password"
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="再次输入密码"
            />
          </label>
          <button
            type="submit"
            className="btn btn-primary auth-submit auth-submit--register"
            disabled={busy}
          >
            {busy ? '提交中…' : '注册'}
          </button>
        </form>
      )}

      <p className="auth-switch">
        已有账号？{' '}
        <button type="button" className="auth-link" onClick={onSwitchToLogin}>
          登录
        </button>
      </p>
    </div>
  )
}

export function AuthModal() {
  const { authModal, closeAuth, openRegister, openLogin } = useAuth()

  useEffect(() => {
    if (!authModal) return undefined
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e) => {
      if (e.key === 'Escape') closeAuth()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prev
      window.removeEventListener('keydown', onKey)
    }
  }, [authModal, closeAuth])

  if (!authModal) return null

  return (
    <div className="auth-modal-backdrop" role="presentation">
      <button type="button" className="auth-modal-scrim" aria-label="关闭" onClick={closeAuth} />
      <div className="auth-modal" role="dialog" aria-modal="true">
        <button type="button" className="auth-modal-close" onClick={closeAuth} aria-label="关闭">
          ×
        </button>
        {authModal === 'login' ? (
          <LoginPanel onSwitchToRegister={openRegister} />
        ) : (
          <RegisterPanel onSwitchToLogin={openLogin} />
        )}
      </div>
    </div>
  )
}
