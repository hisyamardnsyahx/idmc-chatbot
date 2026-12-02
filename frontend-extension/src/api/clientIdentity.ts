/** Stable per-browser client id used to scope chat history per user (login-free). */

const STORAGE_KEY = 'idmc_client_id'
const ID_RE = /^[a-zA-Z0-9_-]{1,64}$/

function randomId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID()
    }
  } catch {
    // Fall through to the Math.random fallback below.
  }
  return `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 14)}`
}

/** Returns the stored id, creating and persisting one on first call. */
export function getClientId(): string {
  if (typeof window === 'undefined' || !window.localStorage) return ''
  try {
    const existing = window.localStorage.getItem(STORAGE_KEY)
    if (existing && ID_RE.test(existing)) return existing
    const fresh = randomId()
    window.localStorage.setItem(STORAGE_KEY, fresh)
    return fresh
  } catch {
    return ''
  }
}

/** Extra headers carrying the client identity; empty when unavailable. */
export function clientIdentityHeaders(): Record<string, string> {
  const id = getClientId()
  return id ? { 'X-Client-Id': id } : {}
}
