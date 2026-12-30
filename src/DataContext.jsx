// Global state: patient records, risk settings and toast notifications.
// Records and risk settings are kept on the website's server (/data-api), which only returns and
// accepts records inside the signed-in user's area. Changes show at once and are saved in the background.
// High-risk case summaries (no names or phone numbers) go to /sms-api for SMS alerts to officers.

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { getItem, setItem } from './lib/storage.js'
import { api } from './lib/api.js'
import { onPlatform } from './lib/platform.js'
import { useAuth } from './AuthContext.jsx'
import { DEFAULT_SETTINGS, normalizeSettings } from './lib/settings.js'
import { enrichPatient } from './lib/assess.js'
import { mergePatients, patientKey, uid } from './lib/records.js'
import { caseFromPatient, caseRef, digestRows, smsApi } from './lib/smsClient.js'

const Ctx = createContext(null)

export function DataProvider({ children }) {
  const { user, canDelete } = useAuth()
  const [rawPatients, setRawPatients] = useState([])
  const [settings, setSettings] = useState(normalizeSettings(DEFAULT_SETTINGS))
  const [ready, setReady] = useState(false)
  const [loadError, setLoadError] = useState(null)
  const [saving, setSaving] = useState(0)
  const [toast, setToast] = useState(null)
  const [legacy, setLegacy] = useState([]) // records left in this browser by the earlier, browser-only version

  const notify = useCallback((message, tone = 'success') => {
    const id = Date.now() + Math.random()
    setToast({ id, message, tone })
    window.setTimeout(() => setToast(t => (t?.id === id ? null : t)), 6000)
  }, [])

  const [smsStatus, setSmsStatus] = useState(null)
  const refreshSms = useCallback(() => smsApi('/status').then(st => { setSmsStatus(st); return st }).catch(() => null), [])

  const rawRef = useRef(rawPatients)
  rawRef.current = rawPatients
  const setRaw = useCallback(next => { rawRef.current = next; setRawPatients(next) }, [])

  const reload = useCallback(async () => {
    setLoadError(null)
    try {
      const [list, s] = await Promise.all([api('/data-api/patients'), api('/data-api/settings')])
      setRaw(Array.isArray(list) ? list : [])
      setSettings(normalizeSettings(s?.settings || DEFAULT_SETTINGS))
      setReady(true)
    } catch (err) {
      setLoadError(err.message)
    }
  }, [setRaw])

  const userId = user?.id
  useEffect(() => {
    if (!userId) return
    setReady(false)
    reload()
    getItem('patients', []).then(p => setLegacy(Array.isArray(p) ? p : [])).catch(() => setLegacy([]))
  }, [userId, reload])

  // Windows app: it has just synchronised with the server, or has something to say
  useEffect(() => onPlatform('changed', () => { reload(); refreshSms() }), [reload, refreshSms])
  useEffect(() => onPlatform('toast', t => notify(t.message, t.tone)), [notify])

  /** Sends whole records to the server and takes back its stored versions (location filled in). */
  const push = useCallback(async ids => {
    const set = new Set(ids)
    const recs = rawRef.current.filter(p => set.has(p.id))
    if (!recs.length) return { saved: [], rejected: [] }
    setSaving(n => n + 1)
    try {
      const out = { saved: [], rejected: [] }
      for (let i = 0; i < recs.length; i += 500) {
        const r = await api('/data-api/patients', { method: 'POST', body: { patients: recs.slice(i, i + 500) } })
        out.saved.push(...r.saved)
        out.rejected.push(...r.rejected)
      }
      const byId = new Map(out.saved.map(p => [p.id, p]))
      setRaw(rawRef.current.map(p => byId.get(p.id) || p))
      if (out.rejected.length) {
        notify(`${out.rejected.length} record${out.rejected.length === 1 ? ' was' : 's were'} not saved: ${out.rejected[0].error}`, 'error')
        await reload()
      }
      return out
    } catch (err) {
      notify(`Not saved to the server: ${err.message}`, 'error')
      await reload()
      return { saved: [], rejected: recs.map(p => ({ id: p.id, error: err.message })) }
    } finally {
      setSaving(n => n - 1)
    }
  }, [setRaw, notify, reload])

  /** Applies a change here at once, then saves the changed records on the server. */
  const savePatients = useCallback((updater, changedIds) => {
    const next = typeof updater === 'function' ? updater(rawRef.current) : updater
    setRaw(next)
    return push(changedIds)
  }, [setRaw, push])

  // ── SMS alerts to the district's DDHS and DPHN ──
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const smsRef = useRef(null)
  smsRef.current = smsStatus
  useEffect(() => { if (userId) refreshSms() }, [userId, refreshSms])

  const markSms = useCallback((ids, info) => {
    const set = new Set(ids)
    savePatients(prev => prev.map(p => (set.has(p.id) ? { ...p, sms: { ...(p.sms || {}), ...info } } : p)), ids)
  }, [savePatients])

  const reportResults = useCallback((results, byId) => {
    const sim = smsRef.current?.mode === 'simulation' ? ' (simulation — not actually sent)' : ''
    results.forEach(r => {
      const p = byId[r.caseId]
      if (r.ok) {
        markSms([r.caseId], { alertedAt: new Date().toISOString(), lastOutcome: r.outcome })
        notify(`📲 ${p?.district || 'District'} DDHS and DPHN alerted about high-risk case ${p ? caseRef(p) : ''}${sim}.`)
      } else if (r.error) {
        notify(`SMS alert not sent: ${r.error}`, 'warn')
      }
    })
  }, [markSms, notify])

  /** Automatic alert for cases that just became high risk and have not been alerted yet. */
  const autoAlert = useCallback(async ids => {
    const st = smsRef.current || await refreshSms()
    if (!st?.settings?.autoEnabled) return
    const targets = rawRef.current.filter(p => ids.includes(p.id)).map(p => enrichPatient(p, settingsRef.current))
      .filter(p => p.assessment.level === 'high' && !p.sms?.alertedAt && p.district)
    if (!targets.length) return
    try {
      const results = await smsApi('/notify', { method: 'POST', body: { trigger: 'auto', cases: targets.map(caseFromPatient) } })
      reportResults(results, Object.fromEntries(targets.map(p => [p.id, p])))
    } catch (err) {
      notify(`SMS alert not sent: ${err.message}`, 'warn')
    }
  }, [refreshSms, reportResults, notify])

  /** Excel imports: one summary SMS per district (when switched on in SMS settings). */
  const importDigest = useCallback(async ids => {
    const st = smsRef.current || await refreshSms()
    if (!st?.settings?.autoEnabled || !st?.settings?.includeImports) return
    const targets = rawRef.current.filter(p => ids.includes(p.id)).map(p => enrichPatient(p, settingsRef.current))
      .filter(p => p.assessment.level === 'high' && !p.sms?.alertedAt && p.district)
    if (!targets.length) return
    try {
      const results = await smsApi('/digest', { method: 'POST', body: { trigger: 'auto', rows: digestRows(targets) } })
      const okDistricts = new Set(results.filter(r => r.ok).map(r => r.district))
      markSms(targets.filter(p => okDistricts.has(p.district)).map(p => p.id), { alertedAt: new Date().toISOString(), lastOutcome: 'digest' })
      if (okDistricts.size) notify(`📲 Import summary sent to DDHS and DPHN of ${okDistricts.size} district${okDistricts.size === 1 ? '' : 's'}.`)
      results.filter(r => r.error).forEach(r => notify(`SMS summary not sent: ${r.error}`, 'warn'))
    } catch (err) {
      notify(`SMS summary not sent: ${err.message}`, 'warn')
    }
  }, [refreshSms, markSms, notify])

  const patients = useMemo(() => rawPatients.map(p => enrichPatient(p, settings)), [rawPatients, settings])

  const actions = useMemo(() => {
    const touch = (patientId, fn) => savePatients(prev => prev.map(p => (p.id === patientId ? { ...fn(p), updatedAt: new Date().toISOString() } : p)), [patientId])
    return {
      addPatient(patient, firstVisit) {
        const now = new Date().toISOString()
        const rec = {
          ...patient,
          id: uid('p'),
          source: 'manual',
          visits: firstVisit ? [{ ...firstVisit, id: uid('v') }] : [],
          createdAt: now,
          updatedAt: now,
        }
        savePatients(prev => [rec, ...prev], [rec.id]).then(r => { if (r.saved.length) autoAlert([rec.id]) })
        return rec.id
      },
      updatePatient(id, changes) {
        return touch(id, p => ({ ...p, ...changes }))
      },
      /** Admins delete; district and facility users send a deletion request with a reason. */
      async deletePatient(id, reason) {
        if (!canDelete) {
          const r = await api(`/data-api/patients/${encodeURIComponent(id)}/deletion-request`, { method: 'POST', body: { reason } })
          setRaw(rawRef.current.map(p => (p.id === id ? r.record : p)))
          return { requested: true }
        }
        await api('/data-api/patients/delete', { method: 'POST', body: { ids: [id] } })
        setRaw(rawRef.current.filter(p => p.id !== id))
        return { deleted: true }
      },
      /** Regional admin: approve (delete) or reject a deletion request. */
      async decideDeletion(id, approve) {
        const r = await api(`/data-api/patients/${encodeURIComponent(id)}/deletion-decision`, { method: 'POST', body: { approve } })
        setRaw(approve ? rawRef.current.filter(p => p.id !== id) : rawRef.current.map(p => (p.id === id ? r.record : p)))
        return r
      },
      addVisit(patientId, visit) {
        touch(patientId, p => ({ ...p, visits: [...(p.visits || []), { ...visit, id: uid('v') }] })).then(r => { if (r.saved.length) autoAlert([patientId]) })
      },
      updateVisit(patientId, visitId, visit) {
        touch(patientId, p => ({ ...p, visits: p.visits.map(v => (v.id === visitId ? { ...v, ...visit } : v)) })).then(r => { if (r.saved.length) autoAlert([patientId]) })
      },
      deleteVisit(patientId, visitId) {
        return touch(patientId, p => ({ ...p, visits: p.visits.filter(v => v.id !== visitId) }))
      },
      /**
       * Merges imported women into the records. 'replace' (drop earlier imports from the same source)
       * needs delete rights; for other users it falls back to 'merge'. Returns the counts at once and
       * `done`, a promise that settles when the server has stored them.
       */
      importPatients(incoming, options = {}) {
        const opts = !canDelete && options.mode === 'replace' ? { ...options, mode: 'merge' } : options
        const before = rawRef.current
        const result = mergePatients(before, incoming, opts)
        const keys = new Set(incoming.map(patientKey))
        const ids = result.patients.filter(p => keys.has(patientKey(p))).map(p => p.id)
        const kept = new Set(result.patients.map(p => p.id))
        const removed = before.filter(p => !kept.has(p.id)).map(p => p.id)
        setRaw(result.patients)
        result.replaceIgnored = opts !== options
        result.done = (async () => {
          if (removed.length) {
            await api('/data-api/patients/delete', { method: 'POST', body: { ids: removed } })
              .catch(err => notify(`Earlier records not removed: ${err.message}`, 'error'))
          }
          const r = await push(ids)
          if (r.saved.length) setTimeout(() => importDigest(r.saved.map(p => p.id)), 0)
          return r
        })()
        return result
      },
      /** Manual alert from the patient page or Risk alerts (can resend, with an edited message). */
      async sendCaseSms(patientIds, { message, force = true } = {}) {
        const targets = rawRef.current.filter(p => patientIds.includes(p.id)).map(p => enrichPatient(p, settingsRef.current))
        const results = await smsApi('/notify', { method: 'POST', body: { trigger: 'manual', force, message, cases: targets.map(caseFromPatient) } })
        reportResults(results, Object.fromEntries(targets.map(p => [p.id, p])))
        return results
      },
      /** Feedback from the facility / sub-district: recorded and the pending reminder is cancelled. */
      async recordSmsFeedback(patientId, note) {
        const r = await smsApi('/feedback', { method: 'POST', body: { caseId: patientId, note } })
        markSms([patientId], { feedbackAt: new Date().toISOString(), feedback: note })
        return r
      },
      /** Admins only: deletes every record in their area (optionally only one source). */
      async clearAll(source) {
        const ids = rawRef.current.filter(p => !source || p.source === source).map(p => p.id)
        if (!ids.length) return { deleted: 0 }
        const r = await api('/data-api/patients/delete', { method: 'POST', body: { ids } })
        const gone = new Set(ids)
        setRaw(rawRef.current.filter(p => !gone.has(p.id)))
        return r
      },
      /** Shared risk rules (super admin and regional admins). */
      async saveSettings(next) {
        const s = normalizeSettings(next)
        const prev = settingsRef.current
        setSettings(s)
        try {
          await api('/data-api/settings', { method: 'PUT', body: { settings: s } })
        } catch (err) {
          setSettings(prev)
          throw err
        }
      },
      /** Uploads records saved in this browser by the earlier version, then clears the ones stored. */
      async uploadLegacy() {
        const local = await getItem('patients', [])
        if (!Array.isArray(local) || !local.length) return { added: 0, updated: 0, rejected: 0 }
        const result = mergePatients(rawRef.current, local, { mode: 'merge' })
        const keys = new Set(local.map(patientKey))
        const ids = result.patients.filter(p => keys.has(patientKey(p))).map(p => p.id)
        setRaw(result.patients)
        const r = await push(ids)
        const savedKeys = new Set(r.saved.map(patientKey))
        const left = local.filter(p => !savedKeys.has(patientKey(p)))
        await setItem('patients', left)
        setLegacy(left)
        return { added: result.added, updated: result.updated, rejected: left.length }
      },
    }
  }, [savePatients, setRaw, push, canDelete, autoAlert, importDigest, reportResults, markSms, notify])

  const value = {
    ready, loadError, reload, saving: saving > 0, patients, settings, toast, notify, dismissToast: () => setToast(null),
    smsStatus, refreshSms, legacyCount: legacy.length, ...actions,
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useData() {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useData must be used inside <DataProvider>')
  return ctx
}
