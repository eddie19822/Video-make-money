import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'

const ToastContext = createContext(null)

const TOAST_DURATION_MS = 1500
const TOAST_DURATION_LONG_MS = 4500

/** 按分号拆成多行，避免长句挤在一行 */
function toastLines(text) {
  const parts = String(text)
    .split(/[；;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)
  return parts.length ? parts : [text]
}

export function ToastProvider({ children }) {
  const [message, setMessage] = useState(null)
  const timerRef = useRef(null)

  const showToast = useCallback((msg, options = {}) => {
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    const text = String(msg || '').trim()
    if (!text) {
      setMessage(null)
      return
    }
    const duration =
      typeof options.durationMs === 'number'
        ? options.durationMs
        : options.long
          ? TOAST_DURATION_LONG_MS
          : TOAST_DURATION_MS
    setMessage(text)
    timerRef.current = setTimeout(() => {
      setMessage(null)
      timerRef.current = null
    }, duration)
  }, [])

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [])

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      {message ? (
        <div className="toast-layer" role="status" aria-live="polite">
          <div className="toast-message">
            {toastLines(message).map((line, i) => (
              <p key={i} className="toast-line">
                {line}
              </p>
            ))}
          </div>
        </div>
      ) : null}
    </ToastContext.Provider>
  )
}

export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be used within ToastProvider')
  return ctx
}
