import React, { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useData } from '../DataContext.jsx'
import { useAuth } from '../AuthContext.jsx'
import { validatePatient, validateVisit } from '../lib/validation.js'
import { Avatar, Empty, PageHead, RiskBadge, ScoreRing, SourceBadge, fmtDate, HIco } from '../components/ui.jsx'
import { EMPTY_HOUSEHOLD, PatientFields, VisitFields, cleanPatient, cleanVisit, emptyVisit } from '../components/forms.jsx'
import VitalsChart from '../charts/VitalsChart.jsx'
import SmsCaseCard from '../components/SmsCaseCard.jsx'
import DeathLessons from '../components/DeathLessons.jsx'
import { useDeaths } from '../DeathsContext.jsx'
import { enrichPatient } from '../lib/assess.js'
import { lessonsFor, patientTags } from '../lib/deathsEngine.js'

const HOUSEHOLD_GROUPS = [
  ['Address', [['Name of house / owner', 'houseOwner'], ['Popular landmark', 'landmark'], ['House No.', 'houseNo'], ['GhanaPost', 'ghanaPost']]],
]

function HouseholdCard({ household }) {
  const h = household || {}
  const has = v => v !== '' && v != null
  const any = HOUSEHOLD_GROUPS.some(([, fields]) => fields.some(([, k]) => has(h[k])))
  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <div className="card-head"><h2><HIco n="home" />Household</h2></div>
      {!any ? <p className="muted">No household details recorded yet. Use <b>Edit details</b> to add them.</p> : (
        <div className="household-grid">
          {HOUSEHOLD_GROUPS.map(([title, fields]) => (
            <div key={title}>
              <h3 className="faint" style={{ textTransform: 'uppercase', letterSpacing: '.05em', marginBottom: 6 }}>{title}</h3>
              <dl className="kv">{fields.map(([label, k]) => <React.Fragment key={k}><dt>{label}</dt><dd>{has(h[k]) ? String(h[k]) : '—'}</dd></React.Fragment>)}</dl>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/** Suggested diagnoses from the latest visit, next to the diagnosis the health worker recorded. */
function DiagnosisCard({ patient }) {
  const latest = patient.visits[patient.visits.length - 1]
  const recorded = [...patient.visits].reverse().find(v => v.diagnosis)
  const n = recorded ? patient.visits.indexOf(recorded) + 1 : 0
  if (!latest) return null
  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <div className="card-head"><h2><HIco n="stethoscope" />Suggested diagnosis</h2></div>
      <div className="suggest-box">
        <b>From the latest visit ({fmtDate(latest.date)})</b>
        {patient.diagnoses?.length ? (
          <ul>
            {patient.diagnoses.map(d => (
              <li key={d.id}><span>{d.urgent && <span className="chip high">urgent</span>}<b>{d.name}</b><span className="faint"> — {d.basis}</span></span></li>
            ))}
          </ul>
        ) : <p className="faint">No condition suggested by the recorded findings.</p>}
        <p className="faint">Suggestions support, and do not replace, clinical judgement. Confirm before treating.</p>
      </div>
      <dl className="kv" style={{ marginTop: 12 }}>
        <dt>Recorded diagnosis</dt>
        <dd>{recorded ? <>{recorded.diagnosis} <span className="faint">(visit {n}, {fmtDate(recorded.date)})</span></> : <span className="faint">None recorded yet. Add it with the next visit.</span>}</dd>
      </dl>
    </div>
  )
}

export default function PatientDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { patients, addVisit, deleteVisit, updatePatient, deletePatient, decideDeletion, notify, settings } = useData()
  const { canDelete, canEnterData } = useAuth()
  const { deaths } = useDeaths()
  const patient = patients.find(p => p.id === id)
  const [mode, setMode] = useState(null) // 'visit' | 'edit'
  const [visit, setVisit] = useState(emptyVisit)
  const [details, setDetails] = useState(null)
  const [errors, setErrors] = useState({})

  if (!patient) {
    return <div className="card"><Empty icon="🔍" title="Patient not found" action={<Link className="btn" to="/patients">Back to patients</Link>} /></div>
  }
  const a = patient.assessment
  const chartData = patient.visits.map((v, i) => ({
    label: v.date ? new Date(v.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : `V${i + 1}`,
    sys: v.bpSystolic, dia: v.bpDiastolic, hb: v.haemoglobin,
  }))

  function saveVisit(e) {
    e.preventDefault()
    const errs = validateVisit(visit, { requireClinical: patient.visits.length === 0 })
    setErrors(errs)
    if (Object.keys(errs).length) return
    const clean = cleanVisit(visit)
    addVisit(patient.id, clean)
    const after = enrichPatient({ ...patient, visits: [...patient.visits, clean] }, settings)
    const reminders = lessonsFor(after, patientTags(after), deaths).filter(l => l.state !== 'done')
    notify(reminders.length ? `Visit saved. Reminder: ${reminders.length} recommendation${reminders.length === 1 ? '' : 's'} from a maternal death at this facility appl${reminders.length === 1 ? 'ies' : 'y'} to her (see top of page).` : 'Visit saved. Risk updated.', reminders.length ? 'warn' : 'success')
    setVisit(emptyVisit())
    setMode(null)
  }

  function saveDetails(e) {
    e.preventDefault()
    const errs = validatePatient(details, { requireLocation: true })
    setErrors(errs)
    if (Object.keys(errs).length) return
    updatePatient(patient.id, cleanPatient(details))
    notify('Details updated.')
    setMode(null)
  }

  async function remove() {
    try {
      if (canDelete) {
        if (!window.confirm(`Delete ${patient.name} and all ${patient.visits.length} visits from this website? This cannot be undone.`)) return
        await deletePatient(patient.id)
        notify('Record deleted.')
        navigate('/patients')
      } else {
        const reason = window.prompt(`Ask your regional admin to delete ${patient.name}'s record.
Why should it be deleted? (e.g. duplicate, registered at the wrong facility)`)
        if (reason == null) return
        if (!reason.trim()) { notify('Give a reason for the deletion.', 'error'); return }
        await deletePatient(patient.id, reason)
        notify('Deletion requested. Your regional admin will review it.')
      }
    } catch (err) {
      notify(err.message, 'error')
    }
  }

  async function decide(approve) {
    if (approve && !window.confirm(`Delete ${patient.name} and all ${patient.visits.length} visits? This cannot be undone.`)) return
    try {
      await decideDeletion(patient.id, approve)
      notify(approve ? 'Record deleted.' : 'Deletion request rejected.')
      if (approve) navigate('/patients')
    } catch (err) {
      notify(err.message, 'error')
    }
  }
  const dr = patient.deletionRequest

  const c = (k, v) => ({ k, v })
  const info = [
    c('Age', patient.age ?? '—'), c('Phone', patient.phone || '—'),
    c('Parity', patient.parity ?? '—'), c('Previous complications', patient.previousComplications || 'None'),
    c('Facility', patient.facility || '—'), c('District', patient.district || '—'), c('Sub-district', patient.subdistrict || '—'),
    c('Patient ID', patient.externalId || '—'), c('Enrolled', fmtDate(patient.enrollmentDate || patient.visits[0]?.date)),
  ]

  return (
    <>
      <PageHead title={<span className="who"><Avatar name={patient.name} level={a.level} size="lg" />{patient.name}</span>} sub={<><SourceBadge source={patient.source} /> &nbsp;{patient.totalVisits} ANC visit{patient.totalVisits === 1 ? '' : 's'} · GA {patient.gestationalAge ?? '—'} weeks</>}>
        {canEnterData && <button className="btn primary" type="button" onClick={() => { setErrors({}); setMode(mode === 'visit' ? null : 'visit') }}>+ Record visit</button>}
        {canEnterData && <button className="btn" type="button" onClick={() => { setErrors({}); setDetails({
          ...patient, age: patient.age ?? '', parity: patient.parity ?? '', village: patient.village || '', phone: patient.phone || '',
          region: patient.region || '', facility: patient.facility || '', district: patient.district || '', subdistrict: patient.subdistrict || '',
          household: { ...EMPTY_HOUSEHOLD, ...Object.fromEntries(Object.entries(patient.household || {}).map(([k, v]) => [k, v == null ? '' : String(v)])) },
        }); setMode(mode === 'edit' ? null : 'edit') }}>Edit details</button>}
        {canDelete
          ? <button className="btn danger" type="button" onClick={remove}>Delete</button>
          : canEnterData && <button className="btn danger" type="button" onClick={remove} disabled={Boolean(dr)}>{dr ? 'Deletion requested' : 'Request deletion'}</button>}
      </PageHead>

      {dr && (
        <div className="alert warn" style={{ marginBottom: 14 }}>
          <b>Deletion requested</b> by {dr.byName || dr.by} on {fmtDate(dr.at)}: “{dr.reason}”
          {canDelete && (
            <div className="actions" style={{ marginTop: 8 }}>
              <button className="btn small danger" type="button" onClick={() => decide(true)}>Approve and delete</button>
              <button className="btn small" type="button" onClick={() => decide(false)}>Reject — keep the record</button>
            </div>
          )}
        </div>
      )}

      {mode !== 'visit' && <DeathLessons patient={patient} />}

      {mode === 'visit' && (
        <form className="card" style={{ marginBottom: 14 }} onSubmit={saveVisit} noValidate>
          <div className="card-head"><h2>Record ANC visit {patient.visits.length + 1}</h2></div>
          <VisitFields values={visit} errors={errors} onChange={setVisit} required={patient.visits.length === 0} thresholds={settings?.thresholds} />
          <DeathLessons compact patient={enrichPatient({ ...patient, visits: [...patient.visits, cleanVisit(visit)] }, settings)} />
          <div className="form-foot"><button className="btn" type="button" onClick={() => setMode(null)}>Cancel</button><button className="btn primary" type="submit">Save visit</button></div>
        </form>
      )}
      {mode === 'edit' && details && (
        <form className="card" style={{ marginBottom: 14 }} onSubmit={saveDetails} noValidate>
          <div className="card-head"><h2>Edit details</h2></div>
          <PatientFields values={details} errors={errors} onChange={setDetails} />
          <div className="form-foot"><button className="btn" type="button" onClick={() => setMode(null)}>Cancel</button><button className="btn primary" type="submit">Save</button></div>
        </form>
      )}

      <div className="grid grid-main" style={{ marginBottom: 14 }}>
        <div className="card">
          <div className="card-head"><h2><HIco n="stethoscope" />Risk assessment</h2></div>
          <div className="profile" style={{ marginBottom: 14 }}>
            <ScoreRing score={a.score} level={a.level} />
            <div>
              <RiskBadge level={a.level} />
              <p style={{ marginTop: 8 }}>{a.summary}</p>
            </div>
          </div>
          {a.rules.length > 0 && (
            <div className="table-wrap" style={{ marginBottom: 12 }}>
              <table>
                <thead><tr><th>Risk factor</th><th className="num">Score</th></tr></thead>
                <tbody>{a.rules.map(r => <tr key={r.id}><td><span className={`chip ${r.severity}`}>{r.severity}</span> {r.message}</td><td className="num">+{r.score}</td></tr>)}</tbody>
              </table>
            </div>
          )}
          {a.recommendations.length > 0 && (
            <>
              <h3 style={{ marginBottom: 6 }}>Recommended actions</h3>
              <ul style={{ margin: 0, paddingLeft: 18 }}>{a.recommendations.map(r => <li key={r}>{r}</li>)}</ul>
            </>
          )}
        </div>
        <div className="card">
          <div className="card-head"><h2>Details</h2></div>
          <dl className="kv">{info.map(x => <React.Fragment key={x.k}><dt>{x.k}</dt><dd>{x.v}</dd></React.Fragment>)}</dl>
        </div>
      </div>

      <DiagnosisCard patient={patient} />
      <SmsCaseCard patient={patient} />
      <HouseholdCard household={patient.household} />

      {patient.visits.length > 0 && (
        <div className="grid grid-2" style={{ marginBottom: 14 }}>
          <div className="card"><div className="card-head"><h2>Blood pressure</h2></div><VitalsChart data={chartData} metric="bp" /></div>
          <div className="card"><div className="card-head"><h2>Haemoglobin</h2></div><VitalsChart data={chartData} metric="hb" /></div>
        </div>
      )}

      <div className="card">
        <div className="card-head"><h2>Visit history</h2></div>
        {patient.visits.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>#</th><th>Date</th><th className="num">GA</th><th className="num">BP</th><th className="num">Hb</th><th className="num">Weight</th><th>Malaria</th><th>Danger signs</th><th>Diagnosis</th><th>Notes</th><th /></tr></thead>
              <tbody>
                {patient.visits.map((v, i) => (
                  <tr key={v.id}>
                    <td>{i + 1}</td>
                    <td>{fmtDate(v.date)}{v.facility && <div className="faint">{v.facility}</div>}</td>
                    <td className="num">{v.gestationalAge ?? '—'}</td>
                    <td className="num">{v.bpSystolic && v.bpDiastolic ? `${v.bpSystolic}/${v.bpDiastolic}` : '—'}</td>
                    <td className="num">{v.haemoglobin ?? '—'}</td>
                    <td className="num">{v.weight ?? '—'}</td>
                    <td>{v.malariaResult || '—'}</td>
                    <td>{v.dangerSigns?.length ? v.dangerSigns.map(s => <span key={s} className="chip high">{s}</span>) : '—'}</td>
                    <td style={{ maxWidth: 220 }}>{v.diagnosis || '—'}</td>
                    <td style={{ maxWidth: 220 }}>{v.notes || '—'}</td>
                    <td>{canEnterData && <button className="btn small ghost" type="button" aria-label={`Delete visit ${i + 1}`} onClick={() => { if (window.confirm('Delete this visit?')) deleteVisit(patient.id, v.id) }}>🗑</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="muted">No visits recorded yet.</p>}
      </div>
    </>
  )
}
