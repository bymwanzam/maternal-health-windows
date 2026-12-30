// Maternal death line list and recommendation tracking, kept on the website's server
// (/data-api/deaths) inside the signed-in user's area. Changes show at once and are saved in the
// background, like patient and labour records. Reviews of a recommendation go through their own
// endpoint, because the server stamps who reviewed and at which level.

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { api } from './lib/api.js'
import { onPlatform } from './lib/platform.js'
import { useAuth } from './AuthContext.jsx'
import { useData } from './DataContext.jsx'
import { uid } from './lib/records.js'
import { levelForRole, summarize } from './lib/deathsEngine.js'

const Ctx = createContext(null)

export function DeathsProvider({ children }) {
  const { user, canDelete } = useAuth()
  const { notify } = useData()
  const [deaths, setDeaths] = useState([])
  const [ready, setReady] = useState(false)
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(0)
  const ref = useRef(deaths)
  ref.current = deaths
  const set = useCallback(next => { ref.current = next; setDeaths(next) }, [])

  const reload = useCallback(async () => {
    setError(null)
    try {
      const list = await api('/data-api/deaths')
      set(Array.isArray(list) ? list : [])
    } catch (err) {
      setError(err.message)
    } finally {
      setReady(true)
    }
  }, [set])

  const userId = user?.id
  useEffect(() => { if (userId) { setReady(false); reload() } }, [userId, reload])

  useEffect(() => onPlatform('changed', reload), [reload])

  const push = useCallback(async id => {
    const rec = ref.current.find(d => d.id === id)
    if (!rec) return null
    setSaving(n => n + 1)
    try {
      const r = await api('/data-api/deaths', { method: 'POST', body: { deaths: [rec] } })
      if (r.rejected.length) {
        notify(`Not saved: ${r.rejected[0].error}`, 'error')
        await reload()
        return null
      }
      const stored = r.saved[0]
      set(ref.current.map(d => (d.id === id ? stored : d)))
      return stored
    } catch (err) {
      notify(`Not saved to the server: ${err.message}`, 'error')
      await reload()
      return null
    } finally {
      setSaving(n => n - 1)
    }
  }, [set, notify, reload])

  const change = useCallback((id, fn) => {
    set(ref.current.map(d => (d.id === id ? { ...fn(d), updatedAt: new Date().toISOString() } : d)))
    return push(id)
  }, [set, push])

  const actions = useMemo(() => ({
    /** Records a death. Returns the new record id. */
    addDeath(data) {
      const now = new Date().toISOString()
      const rec = { ...data, id: uid('d'), recommendations: [], createdAt: now, updatedAt: now }
      set([rec, ...ref.current])
      push(rec.id)
      return rec.id
    },
    updateDeath(id, changes) { return change(id, d => ({ ...d, ...changes })) },
    addRecommendation(id, rec) {
      const now = new Date().toISOString()
      return change(id, d => ({ ...d, recommendations: [...(d.recommendations || []), { ...rec, id: uid('r'), status: 'not-started', updates: [], createdAt: now }] }))
    },
    updateRecommendation(id, recId, rec) {
      return change(id, d => ({ ...d, recommendations: d.recommendations.map(r => (r.id === recId ? { ...r, ...rec, id: recId } : r)) }))
    },
    removeRecommendation(id, recId) { return change(id, d => ({ ...d, recommendations: d.recommendations.filter(r => r.id !== recId) })) },
    /** A monitoring review: { recId, status, note, level? }. Throws with the server's message. */
    async review(id, body) {
      setSaving(n => n + 1)
      try {
        const r = await api(`/data-api/deaths/${encodeURIComponent(id)}/reviews`, { method: 'POST', body })
        set(ref.current.map(d => (d.id === id ? r.record : d)))
        return r.record
      } finally {
        setSaving(n => n - 1)
      }
    },
    async deleteDeath(id) {
      await api('/data-api/deaths/delete', { method: 'POST', body: { ids: [id] } })
      set(ref.current.filter(d => d.id !== id))
    },
  }), [set, push, change])

  const level = levelForRole(user?.role)
  const stats = useMemo(() => summarize(deaths, new Date(), level), [deaths, level])

  const value = { ready, error, reload, saving: saving > 0, deaths, stats, level, canDelete, ...actions }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useDeaths() {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useDeaths must be used inside <DeathsProvider>')
  return ctx
}
