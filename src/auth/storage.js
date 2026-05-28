const TOKEN_KEY = 'feel_quote_ai_match_token'

export function loadAccessToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || ''
  } catch {
    return ''
  }
}

export function saveAccessToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token)
    else localStorage.removeItem(TOKEN_KEY)
  } catch {
    /* ignore */
  }
}

export function authHeader() {
  const token = loadAccessToken()
  if (!token) return {}
  return { Authorization: `Bearer ${token}` }
}
