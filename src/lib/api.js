// Calls to the website's own server (/auth-api, /data-api, /sms-api). The session is an HttpOnly
// cookie; every call sends X-Requested-With so the server can block cross-site form posts.

import { platform } from './platform.js'

const listeners = new Set()
/** Called with no arguments whenever the server says the session has ended (HTTP 401). */
export const onSignedOut = fn => { listeners.add(fn); return () => listeners.delete(fn) }

export const signalSignedOut = () => listeners.forEach(fn => fn())

export async function api(url, { method = 'GET', body, headers = {} } = {}) {
  if (platform.request) return fromApp(url, { method, body, headers })
  const h = { Accept: 'application/json', 'X-Requested-With': 'mhra', ...headers }
  if (body !== undefined) h['Content-Type'] = 'application/json'
  let res
  try {
    res = await fetch(url, { method, headers: h, credentials: 'same-origin', body: body === undefined ? undefined : JSON.stringify(body) })
  } catch {
    throw new Error('Cannot reach the website server. Check your connection, or that the server is running (npm run dev while developing).')
  }
  const json = await res.json().catch(() => null)
  if (!res.ok) {
    if (res.status === 401 && !url.endsWith('/login')) listeners.forEach(fn => fn())
    const err = new Error(json?.message || `Server error (HTTP ${res.status})`)
    err.status = res.status
    err.errors = json?.errors
    throw err
  }
  return json
}

/** In the Windows app the calls are answered by the offline engine (src/mobile/engine.js). */
async function fromApp(url, options) {
  const { status, json } = await platform.request(url, options)
  if (status >= 200 && status < 300) return json
  if (status === 401 && !url.endsWith('/login')) signalSignedOut()
  const err = new Error(json?.message || `Server error (HTTP ${status})`)
  err.status = status
  err.errors = json?.errors
  throw err
}
