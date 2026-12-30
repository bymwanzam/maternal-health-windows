// Labour monitoring records: women admitted in labour, their timed observations and the outcome.
// Kept on the website's server (/data-api/labour) inside the signed-in user's area. Changes show at
// once and are saved in the background, like patient records.

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { api } from './lib/api.js'
import { onPlatform } from './lib/platform.js'
import { useAuth } from './AuthContext.jsx'
import { useData } from './DataContext.jsx'
import { uid } from './lib/records.js'
import { assessLabour, uidObs } from './lib/labourEngine.js'

const Ctx = createContext(null)

export function LabourProvider({ children }) {
  const { user, canDelete } = useAuth()
  const { notify } = useData()
  const [raw, setRaw] = useState([])
  const [ready, setReady] = useState(false)
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(0)
  const [tick, setTick] = useState(0) // re-assess every minute so time-based alerts update on screen
  const rawRef = useRef(raw)
  rawRef.current = raw
  const set = useCallback(next => { rawRef.current = next; setRaw(next) }, [])

  const reload = useCallback(async () => {
    setError(null)
    try {
      const list = await api('/data-api/labour')
      set(Array.isArray(list) ? list : [])
      setReady(true)
    } catch (err) {
      setError(err.message)
      setReady(true)
    }
  }, [set])

  const userId = user?.id
  useEffect(() => { if (userId) { setReady(false); reload() } }, [userId, reload])
  useEffect(() => {
    const t = window.setInterval(() => setTick(n => n + 1), 60_000)
    return () => window.clearInterval(t)
  }, [])

  useEffect(() => onPlatform('changed', reload), [reload])

  const push = useCallback(async ids => {
    const want = new Set(ids)
    const recs = rawRef.current.filter(r => want.has(r.id))
    if (!recs.length) return { saved: [], rejected: [] }
    setSaving(n => n + 1)
    try {
      const r = await api('/data-api/labour', { method: 'POST', body: { labours: recs } })
      const byId = new Map(r.saved.map(x => [x.id, x]))
      set(rawRef.current.map(x => byId.get(x.id) || x))
      if (r.rejected.length) {
        notify(`Labour record not saved: ${r.rejected[0].error}`, 'error')
        await reload()
      }
      return r
    } catch (err) {
      notify(`Not saved to the server: ${err.message}`, 'error')
      await reload()
      return { saved: [], rejected: recs.map(x => ({ id: x.id, error: err.message })) }
    } finally {
      setSaving(n => n - 1)
    }
  }, [set, notify, reload])

  const change = useCallback((id, fn) => {
    set(rawRef.current.map(r => (r.id === id ? { ...fn(r), updatedAt: new Date().toISOString() } : r)))
    return push([id])
  }, [set, push])

  const actions = useMemo(() => ({
    /** Admits a woman. Returns the new record id. */
    addLabour(data) {
      const now = new Date().toISOString()
      const rec = { ...data, id: uid('l'), status: 'in-labour', observations: data.observations || [], createdAt: now, updatedAt: now }
      set([rec, ...rawRef.current])
      push([rec.id])
      return rec.id
    },
    updateLabour(id, changes) { return change(id, r => ({ ...r, ...(typeof changes === 'function' ? changes(r) : changes) })) },
    addObservation(id, obs) { return change(id, r => ({ ...r, observations: [...r.observations, { ...obs, id: uidObs() }] })) },
    updateObservation(id, obsId, obs) { return change(id, r => ({ ...r, observations: r.observations.map(o => (o.id === obsId ? { ...o, ...obs, id: obsId } : o)) })) },
    deleteObservation(id, obsId) { return change(id, r => ({ ...r, observations: r.observations.filter(o => o.id !== obsId) })) },
    async deleteLabour(id) {
      await api('/data-api/labour/delete', { method: 'POST', body: { ids: [id] } })
      set(rawRef.current.filter(r => r.id !== id))
    },
  }), [set, push, change])

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const labours = useMemo(() => raw.map(r => ({ ...r, assessment: assessLabour(r) })), [raw, tick])

  const value = { ready, error, reload, saving: saving > 0, labours, canDelete, ...actions }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useLabour() {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useLabour must be used inside <LabourProvider>')
  return ctx
}
