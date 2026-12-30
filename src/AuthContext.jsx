// Who is signed in. The session lives in an HttpOnly cookie, so the page asks the server (/auth-api/me).

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { api, onSignedOut } from './lib/api.js'
import { onPlatform } from './lib/platform.js'

const Ctx = createContext(null)

export const ROLE_LABELS = { superadmin: 'Super admin', region: 'Regional admin', district: 'District admin', facility: 'Facility user' }

/** "Bongo Hospital · Bongo" style description of where an account works. */
export function scopeLabel(u) {
  if (!u) return ''
  if (u.role === 'superadmin') return 'All regions'
  if (u.role === 'region') return `${u.region} Region`
  if (u.role === 'district') return `${u.district} · ${u.region}`
  return `${u.facility} · ${u.district}`
}

export function AuthProvider({ children }) {
  const [state, setState] = useState({ checked: false, session: null, expired: false })

  const refresh = useCallback(() => api('/auth-api/me')
    .then(session => setState({ checked: true, session, expired: false }))
    .catch(() => setState(s => ({ checked: true, session: null, expired: s.expired }))), [])

  useEffect(() => { refresh() }, [refresh])
  useEffect(() => onSignedOut(() => setState(s => ({ checked: true, session: null, expired: Boolean(s.session) }))), [])

  useEffect(() => onPlatform('session', refresh), [refresh]) // the app learned of a changed account while synchronising

  const login = useCallback(async (username, password) => {
    const session = await api('/auth-api/login', { method: 'POST', body: { username, password } })
    setState({ checked: true, session, expired: false })
    return session
  }, [])

  const logout = useCallback(async () => {
    try { await api('/auth-api/logout', { method: 'POST' }) } catch { /* already signed out */ }
    setState({ checked: true, session: null, expired: false })
  }, [])

  const value = {
    checked: state.checked,
    expired: state.expired,
    session: state.session,
    user: state.session?.user || null,
    canDelete: Boolean(state.session?.canDelete),
    canEnterData: Boolean(state.session?.canEnterData),
    isAdmin: Boolean(state.session?.canDelete),
    login, logout, refresh,
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useAuth() {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}
