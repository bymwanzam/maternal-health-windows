import React, { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useData } from '../DataContext.jsx'
import { useAuth, scopeLabel } from '../AuthContext.jsx'
import { RULE_LABELS, SOURCE_LABELS, THRESHOLD_LABELS } from '../lib/constants.js'
import { DEFAULT_SETTINGS } from '../lib/settings.js'
import { exportPatients } from '../lib/excel.js'
import { saveBlob } from '../lib/platform.js'
import { Field, PageHead, fmtDate, HIco } from '../components/ui.jsx'

export default function Settings() {
  const { settings, saveSettings, patients, clearAll, importPatients, decideDeletion, uploadLegacy, legacyCount, notify } = useData()
  const { user, canDelete } = useAuth()
  const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState(() => ({
    thresholds: { ...settings.thresholds },
    ruleScores: { ...settings.ruleScores },
    riskColors: { high: settings.riskColors.high.main, moderate: settings.riskColors.moderate.main, normal: settings.riskColors.normal.main },
  }))
  const backupRef = useRef(null)
  const set = (group, key) => e => setDraft(d => ({ ...d, [group]: { ...d[group], [key]: e.target.value } }))

  async function save(e) {
    e.preventDefault()
    if (Number(draft.thresholds.SCORE_MODERATE) >= Number(draft.thresholds.SCORE_HIGH)) {
      notify('The moderate score cut-off must be lower than the high cut-off.', 'error')
      return
    }
    try {
      await saveSettings(draft)
      notify('Risk rules saved for everyone. All assessments recalculated.')
    } catch (err) {
      notify(`Risk rules not saved: ${err.message}`, 'error')
    }
  }

  async function reset() {
    if (!window.confirm('Restore the default risk rules for everyone?')) return
    setDraft({
      thresholds: { ...DEFAULT_SETTINGS.thresholds },
      ruleScores: { ...DEFAULT_SETTINGS.ruleScores },
      riskColors: { high: DEFAULT_SETTINGS.riskColors.high.main, moderate: DEFAULT_SETTINGS.riskColors.moderate.main, normal: DEFAULT_SETTINGS.riskColors.normal.main },
    })
    try {
      await saveSettings(DEFAULT_SETTINGS)
      notify('Default risk rules restored.')
    } catch (err) {
      notify(`Risk rules not saved: ${err.message}`, 'error')
    }
  }

  function backup() {
    const blob = new Blob([JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), settings, patients: patients.map(({ assessment, totalVisits, lastVisitDate, gestationalAge, ...p }) => p) }, null, 2)], { type: 'application/json' })
    saveBlob(blob, `anc-risk-backup-${new Date().toISOString().slice(0, 10)}.json`).catch(err => notify(err.message, 'error'))
  }

  async function restore(file) {
    if (!file) return
    try {
      const data = JSON.parse(await file.text())
      if (!Array.isArray(data.patients)) throw new Error('Not a backup file')
      if (data.settings && canDelete) await saveSettings(data.settings)
      const s = importPatients(data.patients, { mode: 'merge' })
      const r = await s.done
      notify(`Backup restored: ${s.added} added, ${s.updated} merged${r.rejected.length ? `; ${r.rejected.length} outside your area not saved` : ''}.`)
    } catch (err) {
      notify(`Could not restore: ${err.message}`, 'error')
    } finally {
      if (backupRef.current) backupRef.current.value = ''
    }
  }

  async function clear(source) {
    const n = source ? patients.filter(p => p.source === source).length : patients.length
    if (!n) return
    if (!window.confirm(`Delete ${n} record${n > 1 ? 's' : ''}${source ? ` from ${SOURCE_LABELS[source]}` : ''} in ${scopeLabel(user)} for every user? This cannot be undone.`)) return
    try {
      const r = await clearAll(source)
      notify(`${r.deleted} records deleted.`)
    } catch (err) {
      notify(err.message, 'error')
    }
  }

  async function decide(p, approve) {
    if (approve && !window.confirm(`Delete ${p.name} and all ${p.visits.length} visits? This cannot be undone.`)) return
    try {
      await decideDeletion(p.id, approve)
      notify(approve ? `${p.name} deleted.` : `Request for ${p.name} rejected.`)
    } catch (err) {
      notify(err.message, 'error')
    }
  }

  async function moveLegacy() {
    setBusy(true)
    try {
      const r = await uploadLegacy()
      notify(r.rejected
        ? `Records uploaded; ${r.rejected} outside your area stay in this browser.`
        : `Records from this browser uploaded: ${r.added} new, ${r.updated} merged.`, r.rejected ? 'warn' : 'success')
    } catch (err) {
      notify(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const counts = patients.reduce((acc, p) => { acc[p.source] = (acc[p.source] || 0) + 1; return acc }, {})
  const requests = patients.filter(p => p.deletionRequest)

  return (
    <>
      <PageHead title="Risk rules & data" icon="sliders" sub={canDelete
        ? "Adjust cut-offs and scores to your national protocol. Changes apply to every user and recalculate every woman's risk immediately."
        : 'The risk rules used for every woman. Only the super admin and regional admins can change them.'} />

      {legacyCount > 0 && (
        <div className="alert warn" style={{ marginBottom: 14 }}>
          <b>{legacyCount} record{legacyCount === 1 ? ' is' : 's are'} still saved only in this browser</b>, from before sign-in was added.
          Upload them so others in your area can see them. Records outside your area ({scopeLabel(user)}) stay here.
          <div className="actions" style={{ marginTop: 8 }}>
            <button className="btn small primary" type="button" disabled={busy} onClick={moveLegacy}>{busy ? 'Uploading…' : '⬆ Upload to the server'}</button>
          </div>
        </div>
      )}

      {canDelete && requests.length > 0 && (
        <div className="card" style={{ marginBottom: 14 }}>
          <div className="card-head"><div><h2><HIco n="trash" tone="high" />Deletion requests ({requests.length})</h2><p>District and facility users asked for these records to be deleted.</p></div></div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Woman</th><th>Facility</th><th>Asked by</th><th>When</th><th>Reason</th><th /></tr></thead>
              <tbody>
                {requests.map(p => (
                  <tr key={p.id}>
                    <td><Link to={`/patients/${p.id}`}>{p.name}</Link></td>
                    <td>{p.facility || '—'}{p.district ? ` · ${p.district}` : ''}</td>
                    <td>{p.deletionRequest.byName || p.deletionRequest.by}</td>
                    <td>{fmtDate(p.deletionRequest.at)}</td>
                    <td>{p.deletionRequest.reason}</td>
                    <td><div className="actions" style={{ flexWrap: 'nowrap' }}>
                      <button className="btn small danger" type="button" onClick={() => decide(p, true)}>Delete</button>
                      <button className="btn small" type="button" onClick={() => decide(p, false)}>Reject</button>
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <form onSubmit={save}>
        <fieldset disabled={!canDelete} className="stack" style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
          <div className="grid grid-2">
            <div className="card">
              <div className="card-head"><h2>Clinical thresholds</h2></div>
              <div className="form-grid">
                {Object.keys(THRESHOLD_LABELS).map(k => (
                  <Field key={k} label={THRESHOLD_LABELS[k]}><input type="number" step="any" value={draft.thresholds[k]} onChange={set('thresholds', k)} /></Field>
                ))}
              </div>
            </div>
            <div className="card">
              <div className="card-head"><h2>Rule scores</h2></div>
              <div className="form-grid">
                {Object.keys(RULE_LABELS).map(k => (
                  <Field key={k} label={RULE_LABELS[k]}><input type="number" min="0" value={draft.ruleScores[k]} onChange={set('ruleScores', k)} /></Field>
                ))}
              </div>
            </div>
          </div>
          <div className="card">
            <div className="card-head"><h2>Risk colours</h2></div>
            <div className="form-grid">
              {['high', 'moderate', 'normal'].map(k => (
                <Field key={k} label={`${k[0].toUpperCase()}${k.slice(1)}`}><input type="color" value={draft.riskColors[k]} onChange={set('riskColors', k)} style={{ padding: 2 }} /></Field>
              ))}
            </div>
            {canDelete && (
              <div className="form-foot">
                <button className="btn" type="button" onClick={reset}>Restore defaults</button>
                <button className="btn primary" type="submit">Save risk rules</button>
              </div>
            )}
          </div>
        </fieldset>
      </form>

      <div className="card" style={{ marginTop: 14 }}>
        <div className="card-head"><div><h2>Records in your area</h2><p>Stored on the website's server and shared with everyone working in {scopeLabel(user)}. {canDelete ? 'Download a backup regularly.' : 'Only regional admins can delete records; use “Request deletion” on a patient page.'}</p></div></div>
        <dl className="kv" style={{ marginBottom: 14 }}>
          {Object.entries(SOURCE_LABELS).map(([k, v]) => <React.Fragment key={k}><dt>{v}</dt><dd>{counts[k] || 0} women</dd></React.Fragment>)}
        </dl>
        <div className="actions">
          <button className="btn" type="button" onClick={() => exportPatients(patients)} disabled={!patients.length}>⬇ Export all to Excel</button>
          <button className="btn" type="button" onClick={backup} disabled={!patients.length}>⬇ Download backup (.json)</button>
          <button className="btn" type="button" onClick={() => backupRef.current?.click()}>⬆ Restore backup</button>
          <input ref={backupRef} type="file" accept=".json,application/json" hidden onChange={e => restore(e.target.files?.[0])} />
        </div>
        {canDelete && (
          <div className="actions" style={{ marginTop: 10 }}>
            {Object.entries(SOURCE_LABELS).map(([k, v]) => (
              <button key={k} className="btn danger small" type="button" disabled={!counts[k]} onClick={() => clear(k)}>Delete {v} data</button>
            ))}
            <button className="btn danger small" type="button" disabled={!patients.length} onClick={() => clear()}>Delete everything</button>
          </div>
        )}
      </div>
    </>
  )
}
