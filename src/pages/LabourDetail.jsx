// One woman's labour: observation entry with a live check, the WHO partograph, the individual charts,
// the alerts and recommendations, the observation log, the admission details and the outcome.
import React, { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useLabour } from '../LabourContext.jsx'
import { useData } from '../DataContext.jsx'
import { useAuth } from '../AuthContext.jsx'
import { Avatar, Empty, HIco, PageHead } from '../components/ui.jsx'
import { Icon } from '../components/art.jsx'
import {
  AdmissionFields, ObservationFields, OutcomeFields, admissionToForm, cleanAdmission, cleanOutcome, outcomeToForm, validateAdmission, validateObservation, validateOutcome,
} from '../components/labourForms.jsx'
import Partograph, { CervixPanel, ContractionsPanel, FetalHeartPanel, PulseBpPanel, TemperaturePanel, usePartograph } from '../charts/Partograph.jsx'
import {
  ACTIVE_PHASE_OPTIONS, checkDraft, cleanObservation, emptyObservation, fmtDateTime, fmtHours, fmtTime, hoursBetween, observationToForm, sortedObs, LCG_LIMITS, URINE_GRADES,
} from '../lib/labourEngine.js'
import { LevelBadge } from './Labour.jsx'
import LabourSmsCard from '../components/LabourSmsCard.jsx'

const TABS = [
  ['observe', 'Record observation', 'pen'], ['partograph', 'Partograph', 'partograph'], ['charts', 'Charts', 'trend'],
  ['advice', 'Alerts & advice', 'alert'], ['log', 'Observation log', 'list'], ['admission', 'Admission', 'user'], ['outcome', 'Outcome', 'baby'],
]
const GROUPS = ['Danger signs', 'Fetal', 'Progress', 'Maternal', 'Monitoring']

function Findings({ assessment, compact, actionsOnly }) {
  const { findings, actions } = assessment
  return (
    <>
      {actionsOnly ? null : findings.length === 0 ? <p className="faint">No abnormal finding.</p> : (
        <ul className="lab-findings">
          {findings.filter(f => !compact || f.severity !== 'info').map(f => (
            <li key={f.id} className={f.severity}><span className={`chip ${f.severity === 'danger' ? 'high' : f.severity === 'alert' ? 'moderate' : ''}`}>{f.severity}</span><span>{f.message}</span></li>
          ))}
        </ul>
      )}
      {actions.length > 0 && (
        <ol className="lab-actions">
          {actions.slice(0, compact ? 4 : actions.length).map(a => (
            <li key={a.key} className={a.key === 'refer' || a.key === 'stop-oxytocin' || a.key === 'mgso4' || a.key === 'iur' || a.key === 'cord' ? 'urgent' : ''}>
              <b>{a.label}</b>{!compact && <span>{a.detail}</span>}
              {compact && <span>{a.detail.length > 120 ? `${a.detail.slice(0, 120)}…` : a.detail}</span>}
            </li>
          ))}
        </ol>
      )}
    </>
  )
}

export default function LabourDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { labours, addObservation, updateObservation, deleteObservation, updateLabour, deleteLabour, canDelete } = useLabour()
  const { notify } = useData()
  const { canEnterData } = useAuth()
  const record = labours.find(l => l.id === id)
  const [tab, setTab] = useState(canEnterData ? 'observe' : 'partograph')
  const [draft, setDraft] = useState(() => emptyObservation())
  const [editingId, setEditingId] = useState(null)
  const [errors, setErrors] = useState({})
  const [admission, setAdmission] = useState(null)
  const [outcome, setOutcome] = useState(null)

  useEffect(() => { if (record && !admission) setAdmission(admissionToForm(record)) }, [record, admission])
  useEffect(() => { if (record && !outcome) setOutcome(outcomeToForm(record)) }, [record, outcome])

  const live = useMemo(() => (record ? checkDraft(record, draft) : null), [record, draft])

  if (!record) {
    return <div className="card"><Empty icon="🔍" title="Labour record not found" action={<Link className="btn" to="/labour">Back to labour monitoring</Link>} /></div>
  }
  const a = record.assessment
  const closed = record.status === 'delivered' || record.status === 'referred'
  const obs = sortedObs(record)

  function saveObservation(e) {
    e.preventDefault()
    const errs = validateObservation(draft)
    setErrors(errs)
    if (Object.keys(errs).length) { notify('Check the highlighted fields.', 'error'); return }
    const clean = cleanObservation(draft)
    if (editingId) { updateObservation(record.id, editingId, clean); notify('Observation updated.') }
    else {
      addObservation(record.id, clean)
      const lv = live?.level
      notify(lv === 'danger' ? `Saved. ${live.headline}` : lv === 'alert' ? `Saved. ${live.headline}` : 'Observation saved. Progressing normally.', lv === 'danger' ? 'error' : lv === 'alert' ? 'warn' : 'success')
    }
    setEditingId(null)
    setDraft(emptyObservation())
    if (live?.level === 'danger' || live?.level === 'alert') setTab('advice')
  }

  function editObservation(o) {
    setEditingId(o.id)
    setDraft(observationToForm(o))
    setErrors({})
    setTab('observe')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function saveAdmission(e) {
    e.preventDefault()
    const errs = validateAdmission(admission)
    setErrors(errs)
    if (Object.keys(errs).length) { notify('Check the highlighted fields.', 'error'); return }
    updateLabour(record.id, cleanAdmission(admission))
    notify('Admission details updated.')
  }

  function saveOutcome(e) {
    e.preventDefault()
    const errs = validateOutcome(outcome)
    setErrors(errs)
    if (Object.keys(errs).length) { notify('Check the highlighted fields.', 'error'); return }
    updateLabour(record.id, cleanOutcome(outcome))
    notify(outcome.status === 'in-labour' ? 'Record reopened.' : outcome.status === 'delivered' ? 'Delivery recorded. Well done.' : 'Referral recorded.')
  }

  async function remove() {
    if (!window.confirm(`Delete the labour record of ${record.name}? This cannot be undone.`)) return
    try { await deleteLabour(record.id); notify('Record deleted.'); navigate('/labour') } catch (err) { notify(err.message, 'error') }
  }

  const since = fmtHours(hoursBetween(record.admittedAt, closed ? record.outcome?.deliveredAt || record.outcome?.referredAt || record.updatedAt : new Date()))
  const sub = <>{record.age} y · G{record.gravida ?? '?'} P{record.parity ?? '?'}{record.gestationalAge ? ` · ${record.gestationalAge} wk` : ''} · admitted {fmtDateTime(record.admittedAt)} · {closed ? `${record.status} after ${since}` : `${since} in labour`} · {record.facility || record.district}</>

  return (
    <>
      <PageHead title={<span className="who"><Avatar name={record.name} level={a.level === 'danger' ? 'high' : a.level === 'alert' ? 'moderate' : 'normal'} size="lg" />{record.name}</span>} sub={sub}>
        <LevelBadge level={a.level} />
        {!closed && canEnterData && <button className="btn primary" type="button" onClick={() => { setEditingId(null); setDraft(emptyObservation()); setTab('observe') }}><Icon name="plus" size={16} /> New observation</button>}
        {canDelete && <button className="btn danger" type="button" onClick={remove}>Delete</button>}
      </PageHead>

      <div className={`lab-banner ${a.level}`} role={a.level === 'danger' ? 'alert' : 'status'}>
        <div className="lab-banner-head">
          <span className="lab-banner-icon" aria-hidden><Icon name={a.level === 'danger' ? 'alert' : a.level === 'alert' ? 'activity' : a.level === 'closed' ? 'check' : 'heart'} size={22} /></span>
          <div>
            <b>{a.headline}</b>
            <span>
              {a.level === 'none' ? 'The partograph starts with the first observation.' : a.level === 'closed' ? (record.outcome?.mode || record.outcome?.referredTo || '') :
                `${a.findings.filter(f => f.severity === 'danger').length} danger · ${a.findings.filter(f => f.severity === 'alert').length} alert finding(s)${a.hoursActive > 0 ? ` · active phase ${fmtHours(a.hoursActive)}` : ''}${a.dilatation != null ? ` · cervix ${a.dilatation} cm` : ''}`}
            </span>
          </div>
        </div>
        {a.level !== 'none' && a.level !== 'closed' && a.actions.length > 0 && (
          <div className="lab-banner-actions">
            {a.actions.slice(0, 4).map(x => <button key={x.key} type="button" className={`lab-pill ${x.key}`} onClick={() => setTab('advice')} title={x.detail}>{x.label}</button>)}
            {a.actions.length > 4 && <button type="button" className="lab-pill more" onClick={() => setTab('advice')}>+{a.actions.length - 4} more</button>}
            <button type="button" className="lab-pill sms" onClick={() => document.querySelector('.lab-sms button')?.click()}>📲 Notify standby team</button>
          </div>
        )}
      </div>

      <LabourSmsCard record={record} />

      <div className="tabs lab-tabs" role="tablist" aria-label="Labour record sections">
        {TABS.filter(([k]) => canEnterData || k !== 'observe').map(([k, label, icon]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}><Icon name={icon} size={14} /> {label}</button>
        ))}
      </div>

      {tab === 'observe' && canEnterData && (
        <div className="lab-grid">
          <form className="card" onSubmit={saveObservation} noValidate>
            <div className="card-head">
              <h2><HIco n="pen" />{editingId ? 'Edit observation' : `Observation ${obs.length + 1}`}</h2>
              {closed && <span className="chip">Record closed: observations can still be corrected.</span>}
            </div>
            <ObservationFields values={draft} errors={errors} onChange={setDraft} />
            <div className="form-foot">
              {editingId && <button className="btn" type="button" onClick={() => { setEditingId(null); setDraft(emptyObservation()); setErrors({}) }}>Cancel edit</button>}
              <button className="btn primary" type="submit">{editingId ? 'Save changes' : 'Save observation'}</button>
            </div>
          </form>
          <aside className="card lab-live" aria-live="polite">
            <div className="card-head"><h2><HIco n="stethoscope" />Live check</h2></div>
            {live && (
              <>
                <div className={`lab-live-head ${live.level}`}><LevelBadge level={live.level} /> <b>{live.headline}</b></div>
                <p className="faint" style={{ margin: '6px 0 10px' }}>Updates as you type, using this observation together with the earlier ones. Save to put it on the partograph.</p>
                <Findings assessment={live} compact />
              </>
            )}
          </aside>
        </div>
      )}

      {tab === 'partograph' && (
        <div className="card">
          <div className="card-head">
            <h2><HIco n="partograph" />Partograph</h2>
            <label className="lab-inline">Active phase from
              <select value={record.activePhaseCm === 4 ? 4 : 3} disabled={!canEnterData} onChange={e => updateLabour(record.id, { activePhaseCm: Number(e.target.value) })}>
                {ACTIVE_PHASE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </label>
          </div>
          <div className="lab-sheet-head">
            <span><b>Name</b> {record.name}</span><span><b>Gravida</b> {record.gravida ?? '—'}</span><span><b>Para</b> {record.parity ?? '—'}</span><span><b>Hospital no.</b> {record.hospitalNo || '—'}</span>
            <span><b>Admitted</b> {fmtDateTime(record.admittedAt)}</span>
            <span><b>Ruptured membranes</b> {record.membranesRupturedAt ? `${fmtHours(hoursBetween(record.membranesRupturedAt, closed ? record.updatedAt : new Date()))} (${fmtTime(record.membranesRupturedAt)})` : 'intact'}</span>
            <span><b>Active phase began</b> {a.hoursActive > 0 || closed ? fmtDateTime(record.assessment && (record.activePhaseAt || obs.find(o => o.dilatation >= (record.activePhaseCm === 4 ? 4 : 3))?.at || (record.admissionDilatation >= (record.activePhaseCm === 4 ? 4 : 3) ? record.admittedAt : null))) : 'not yet'}</span>
          </div>
          {obs.length === 0 && record.admissionDilatation == null
            ? <p className="muted">Nothing to plot yet. Record the first observation.</p>
            : <Partograph record={record} />}
          <details className="lab-help">
            <summary>How to read it</summary>
            <ul>
              <li><b>Latent phase</b> (shaded block, up to 8 hours): from the onset of labour until {record.activePhaseCm === 4 ? 4 : 3} cm. Longer than 8 hours with 2 or more contractions in 10 minutes: transfer to hospital (in hospital: critical assessment).</li>
              <li><b>Alert line</b>: 1 cm per hour from {record.activePhaseCm === 4 ? 4 : 3} cm. A plot to its right means slow progress: in a health centre transfer her to hospital; in hospital observe more often.</li>
              <li><b>Action line</b>: 4 hours to the right of the alert line. Reaching it demands a critical assessment of the cause of delay and a decision (augmentation, caesarean section or referral).</li>
              <li><b>X</b> = cervical dilatation, <b>O</b> = descent of the head in fifths palpable above the brim. A broken line transfers the plot from the latent block to the alert line when the active phase is reached.</li>
              <li>WHO Labour Care Guide limits for one centimetre of progress: {Object.entries(LCG_LIMITS).map(([cm, h]) => `${cm} cm → ${h} h`).join(' · ')}.</li>
            </ul>
            <p className="faint">Source: WHO, Preventing Prolonged Labour: a practical guide. The Partograph, Part I (WHO/FHE/MSM/93.8), 1994; WHO Labour Care Guide, 2020.</p>
          </details>
        </div>
      )}

      {tab === 'charts' && <Charts record={record} />}

      {tab === 'advice' && (
        <div className="grid grid-main">
          <div className="card">
            <div className="card-head"><h2><HIco n="alert" />Findings</h2><p>Grouped by what was checked</p></div>
            {a.findings.length === 0 ? <p className="muted">No abnormal finding at the last observation.</p> : GROUPS.filter(g => a.findings.some(f => f.group === g)).map(g => (
              <div key={g} style={{ marginBottom: 12 }}>
                <h3 className="faint" style={{ textTransform: 'uppercase', letterSpacing: '.05em', marginBottom: 6 }}>{g}</h3>
                <ul className="lab-findings">
                  {a.findings.filter(f => f.group === g).map(f => <li key={f.id} className={f.severity}><span className={`chip ${f.severity === 'danger' ? 'high' : f.severity === 'alert' ? 'moderate' : ''}`}>{f.severity}</span><span>{f.message}</span></li>)}
                </ul>
              </div>
            ))}
            <h3 style={{ margin: '14px 0 6px' }}>Routine monitoring</h3>
            <div className="table-wrap">
              <table>
                <thead><tr><th>What</th><th>First stage</th><th>Second stage</th></tr></thead>
                <tbody>
                  <tr><td>Fetal heart rate</td><td>Every 30 min (every 15 min if liquor is meconium-stained)</td><td>Every 5 min</td></tr>
                  <tr><td>Contractions</td><td>Every 30 min</td><td>Every 15 min</td></tr>
                  <tr><td>Pulse</td><td>Every 30 min</td><td>Every 15 min</td></tr>
                  <tr><td>Blood pressure, temperature</td><td>Every 4 h (BP every 1 h if raised)</td><td>Every 1 h</td></tr>
                  <tr><td>Vaginal examination</td><td>Every 4 h</td><td>As needed</td></tr>
                  <tr><td>Urine (protein, acetone, volume)</td><td>Every 2–4 h, each time she passes urine</td><td>—</td></tr>
                </tbody>
              </table>
            </div>
          </div>
          <div className="card">
            <div className="card-head"><h2><HIco n="check" />Recommended actions</h2></div>
            {a.actions.length ? <Findings assessment={a} actionsOnly /> : <p className="muted">Nothing to do beyond routine care.</p>}
            <p className="faint" style={{ marginTop: 10 }}>Recommendations support, and do not replace, clinical judgement and your facility's protocols. "Refer" assumes a facility that cannot do a caesarean section.</p>
          </div>
        </div>
      )}

      {tab === 'log' && (
        <div className="card">
          <div className="card-head"><h2><HIco n="list" />Observation log</h2><p>{obs.length} observation{obs.length === 1 ? '' : 's'}</p></div>
          {obs.length === 0 ? <p className="muted">No observation yet.</p> : (
            <div className="table-wrap">
              <table className="lab-log">
                <thead><tr><th>Time</th><th className="num">FHR</th><th>Liquor</th><th>Mould.</th><th className="num">Cervix</th><th className="num">Descent</th><th>Contr.</th><th className="num">Pulse</th><th className="num">BP</th><th className="num">Temp</th><th>Urine P/A/mL</th><th>Oxytocin</th><th>Drugs / fluids</th><th>Danger signs</th><th>Notes</th><th /></tr></thead>
                <tbody>
                  {obs.map((o, i) => (
                    <tr key={o.id}>
                      <td>{fmtDateTime(o.at)}<div className="faint">#{i + 1}</div></td>
                      <td className={`num ${o.fhr != null && (o.fhr < 110 || o.fhr > 160) ? 'r-high' : ''}`}>{o.fhr ?? '—'}{o.decelerations && o.decelerations !== 'None' ? <div className="faint">{o.decelerations}</div> : null}</td>
                      <td>{o.liquor || '—'}</td>
                      <td>{o.moulding ? '+'.repeat(o.moulding) : '0'}{o.caput ? <div className="faint">caput {'+'.repeat(o.caput)}</div> : null}</td>
                      <td className="num">{o.dilatation ?? '—'}</td>
                      <td className="num">{o.descent != null ? `${o.descent}/5` : '—'}</td>
                      <td>{o.contractions != null ? `${o.contractions} / ${o.contractionDuration || ''}` : '—'}</td>
                      <td className={`num ${o.pulse >= 100 ? 'r-high' : ''}`}>{o.pulse ?? '—'}</td>
                      <td className={`num ${o.systolic >= 140 || o.diastolic >= 90 ? 'r-high' : ''}`}>{o.systolic != null ? `${o.systolic}/${o.diastolic}` : '—'}</td>
                      <td className={`num ${o.temperature >= 37.5 ? 'r-high' : ''}`}>{o.temperature ?? '—'}</td>
                      <td>{[o.urineProtein, o.urineKetones].map(u => (URINE_GRADES.includes(u) ? u : 'nil')).join(' / ')}{o.urineVolume != null ? ` / ${o.urineVolume}` : ''}</td>
                      <td>{o.oxytocin ? `${o.oxytocin} U/L · ${o.oxytocinDrops ?? '?'} dpm` : '—'}</td>
                      <td style={{ maxWidth: 180 }}>{[o.drugs, o.ivFluids].filter(Boolean).join(' · ') || '—'}</td>
                      <td>{o.dangerSigns?.length ? o.dangerSigns.map(s => <span key={s} className="chip high">{s}</span>) : '—'}</td>
                      <td style={{ maxWidth: 220 }}>{o.notes || '—'}</td>
                      <td className="lab-row-actions">
                        {canEnterData && <button className="btn small ghost" type="button" onClick={() => editObservation(o)} aria-label={`Edit observation ${i + 1}`}>Edit</button>}
                        {canEnterData && <button className="btn small ghost" type="button" onClick={() => { if (window.confirm('Delete this observation?')) deleteObservation(record.id, o.id) }} aria-label={`Delete observation ${i + 1}`}>🗑</button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'admission' && admission && (
        <form className="card" onSubmit={saveAdmission} noValidate>
          <div className="card-head"><h2><HIco n="user" />Admission details</h2><p>Recorded by {record.createdBy || '—'} · last change by {record.updatedBy || '—'}</p></div>
          <fieldset className="plain" disabled={!canEnterData}><AdmissionFields values={admission} errors={errors} onChange={setAdmission} editing /></fieldset>
          {canEnterData && <div className="form-foot"><button className="btn" type="button" onClick={() => setAdmission(admissionToForm(record))}>Reset</button><button className="btn primary" type="submit">Save</button></div>}
        </form>
      )}

      {tab === 'outcome' && outcome && (
        <form className="card" onSubmit={saveOutcome} noValidate>
          <div className="card-head"><h2><HIco n="baby" />Outcome</h2><p>Closing the record stops the time-based alerts.</p></div>
          <fieldset className="plain" disabled={!canEnterData}><OutcomeFields values={outcome} errors={errors} onChange={setOutcome} /></fieldset>
          {canEnterData && <div className="form-foot"><button className="btn primary" type="submit">Save outcome</button></div>}
        </form>
      )}
    </>
  )
}

function Charts({ record }) {
  const { pg, axis, nowX } = usePartograph(record)
  const empty = sortedObs(record).length === 0 && record.admissionDilatation == null
  if (empty) return <div className="card"><p className="muted">Charts appear after the first observation.</p></div>
  return (
    <div className="stack">
      <div className="card"><div className="card-head"><h2><HIco n="thermometer" />Temperature</h2><p>Normal band 36–37.5 °C · fever from 38 °C</p></div><TemperaturePanel record={record} pg={pg} axis={axis} height={220} showX /></div>
      <div className="grid grid-2">
        <div className="card"><div className="card-head"><h2><HIco n="heart" />Fetal heart rate</h2><p>Normal 110–160 /min</p></div><FetalHeartPanel record={record} pg={pg} axis={axis} height={240} showX /></div>
        <div className="card"><div className="card-head"><h2><HIco n="activity" />Pulse and blood pressure</h2><p>Bars run from diastolic to systolic</p></div><PulseBpPanel record={record} pg={pg} axis={axis} height={240} showX /></div>
      </div>
      <div className="card"><div className="card-head"><h2><HIco n="partograph" />Cervical dilatation and descent</h2><p>Against the alert and action lines</p></div><CervixPanel record={record} pg={pg} axis={axis} nowX={nowX} height={320} /></div>
      <div className="card"><div className="card-head"><h2><HIco n="trend" />Contractions per 10 minutes</h2><p>Adequate: 3 or more lasting over 40 s · hyperstimulation: more than 5</p></div><ContractionsPanel record={record} pg={pg} axis={axis} height={200} showX /></div>
    </div>
  )
}
