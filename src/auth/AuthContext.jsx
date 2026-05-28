import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { api } from '../api.js'
import { loadAccessToken, saveAccessToken } from './storage.js'

const AuthContext = createContext(null)

function formatApiError(data, fallback) {
  if (!data) return fallback
  if (typeof data.error === 'string') return data.error
  if (data.error && typeof data.error === 'object') {
    const first = Object.values(data.error).flat()[0]
    if (typeof first === 'string') return first
  }
  return fallback
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [points, setPoints] = useState(null)
  const [defaultSignupPoints, setDefaultSignupPoints] = useState(7)
  const [authReady, setAuthReady] = useState(false)
  const [authModal, setAuthModal] = useState(null)
  const [registeredHint, setRegisteredHint] = useState(false)

  const refreshMe = useCallback(async () => {
    const token = loadAccessToken()
    if (!token) {
      setUser(null)
      setPoints(null)
      return null
    }
    try {
      const data = await api('/api/auth/me', { headers: { Authorization: `Bearer ${token}` } })
      if (!data.user) {
        saveAccessToken('')
        setUser(null)
        setPoints(null)
        return null
      }
      setUser(data.user)
      setPoints(data.points?.balance ?? 0)
      if (data.points?.defaultSignupPoints != null) {
        setDefaultSignupPoints(data.points.defaultSignupPoints)
      }
      return data
    } catch {
      saveAccessToken('')
      setUser(null)
      setPoints(null)
      return null
    }
  }, [])

  useEffect(() => {
    refreshMe().finally(() => setAuthReady(true))
  }, [refreshMe])

  const openLogin = useCallback(() => {
    setRegisteredHint(false)
    setAuthModal('login')
  }, [])

  const openRegister = useCallback(() => {
    setRegisteredHint(false)
    setAuthModal('register')
  }, [])

  const closeAuth = useCallback(() => {
    setAuthModal(null)
    setRegisteredHint(false)
  }, [])

  const login = useCallback(
    async (email, password) => {
      const data = await api('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
      })
      saveAccessToken(data.accessToken)
      setUser(data.user)
      await refreshMe()
      closeAuth()
      return data
    },
    [closeAuth, refreshMe],
  )

  const sendRegisterCode = useCallback(async (email) => {
    await api('/api/auth/send-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email.trim().toLowerCase() }),
    })
  }, [])

  const register = useCallback(async ({ email, password, code, inviteCode }) => {
    try {
      const body = {
        email: email.trim().toLowerCase(),
        password,
        code,
      }
      const invite = inviteCode?.trim()
      if (invite) body.inviteCode = invite
      await api('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
    } catch (err) {
      throw new Error(err.message || '注册失败')
    }
    setRegisteredHint(true)
    setAuthModal('login')
  }, [])

  const logout = useCallback(() => {
    saveAccessToken('')
    setUser(null)
    setPoints(null)
  }, [])

  const value = useMemo(
    () => ({
      user,
      points,
      defaultSignupPoints,
      authReady,
      authModal,
      registeredHint,
      isLoggedIn: Boolean(user?.id),
      openLogin,
      openRegister,
      closeAuth,
      login,
      register,
      sendRegisterCode,
      logout,
      refreshMe,
      formatApiError,
    }),
    [
      user,
      points,
      defaultSignupPoints,
      authReady,
      authModal,
      registeredHint,
      openLogin,
      openRegister,
      closeAuth,
      login,
      register,
      sendRegisterCode,
      logout,
      refreshMe,
    ],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth 须在 AuthProvider 内使用')
  return ctx
}
