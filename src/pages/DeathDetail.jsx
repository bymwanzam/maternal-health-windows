// One maternal death: the line-list details and review findings, and its recommendations, each with
// the agreed action points, who is responsible, the agreed timeline, the monitoring schedule
// (facility weekly / 2-weekly, district monthly, region quarterly) and the history of reviews.
import React, { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useDeaths } from '../DeathsContext.jsx'
import { useData } from '../DataContext.jsx'
import { useAuth } from '../AuthContext.jsx'
import { Empty, HIco, PageHead, fmtDate } from '../components/ui.jsx'
import { Icon } from '../components/art.jsx'
import { RecStatus } from '../components/DeathLessons.jsx'
import {
  DeathFields, RecommendationFields, ReviewFields, cleanDeath, cleanRecommendation, deathToForm, emptyRecommendation, recommendationToForm, validateDeath, validateRecommendation,
} from '../components/deathForms.jsx'
import {
  DELAYS, LEVEL_LABELS, STATUS_LABELS, defaultAppliesTo, deathRef, recState, reviewSchedule, tagFullLabel, tagLabel,
} from '../lib/deathsEngine.js'

function ReviewForm({ death, rec, onDone }) {
  const { review, level } = useDeaths()
  const { notify } = useData()
  const [values, setValues] = useState({ status: rec.status === 'not-started' ? 'in-progress' : rec.status || 'in-progress', note: '', level: level || '' })
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  async function submit(e) {
    e.preventDefault()
    const errs = {}
    if (!values.note.trim()) errs.note = 'Say what was found or done.'
    if (!level && !values.level) errs.level = 'Choose the level.'
    setErrors(errs)
    if (Object.keys(errs).length) return
    setBusy(true)
    try {
      await review(death.id, { recId: rec.id, status: values.status, note: values.note.trim(), level: values.level || undefined })
      notify(values.status === 'done' ? 'Review saved. Recommendation marked implemented.' : 'Review saved.')
      onDone()
    } catch (err) {
      notify(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="md-subform" onSubmit={submit} noValidate>
      <h3>{level ? `${LEVEL_LABELS[level]} review` : 'Record a review'}</h3>
      <ReviewFields values={values} errors={errors} onChange={setValues} pickLevel={!level} />
      <div className="form-foot"><button className="btn" type="button" onClick={onDone}>Cancel</button><button className="btn primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save review'}</button></div>
    </form>
  )
}

function RecommendationEditor({ initial, onSave, onCancel, title }) {
  const [values, setValues] = useState(initial)
  const [errors, setErrors] = useState({})
  function submit(e) {
    e.preventDefault()
    const errs = validateRecommendation(values)
    setErrors(errs)
    if (Object.keys(errs).length) return
    onSave(cleanRecommendation(values))
  }
  return (
    <form className="md-subform" onSubmit={submit} noValidate>
      <h3>{title}</h3>
      <RecommendationFields values={values} errors={errors} onChange={setValues} />
      <div className="form-foot"><button className="btn" type="button" onClick={onCancel}>Cancel</button><button className="btn primary" type="submit">Save recommendation</button></div>
    </form>
  )
}

function RecommendationCard({ death, rec, n }) {
  const { updateRecommendation, removeRecommendation, canDelete } = useDeaths()
  const { notify } = useData()
  const { canEnterData: isFacility } = useAuth() // only the facility captures data; every level reviews
  const [mode, setMode] = useState(null) // 'review' | 'edit'
  const state = recState(rec)
  const schedule = reviewSchedule(rec)
  const actions = String(rec.actions || '').split('\n').map(s => s.trim()).filter(Boolean)
  const updates = [...(rec.updates || [])].reverse()
  // the facility removes its own unreviewed recommendations; a regional admin removes any
  const canRemove = isFacility ? !(rec.updates || []).length : canDelete

  return (
    <article className={`card md-rec ${state}`} id={rec.id}>
      <div className="md-rec-head">
        <span className="md-rec-n">{n}</span>
        <div className="grow">
          <RecStatus state={state} />
          <h3>{rec.text}</h3>
        </div>
        <div className="actions">
          {state !== 'done' && <button className="btn primary small" type="button" onClick={() => setMode(mode === 'review' ? null : 'review')}><Icon name="check" size={15} /> Record review</button>}
          {state === 'done' && <button className="btn small" type="button" onClick={() => setMode(mode === 'review' ? null : 'review')}>Reopen / review</button>}
          {isFacility && <button className="btn small" type="button" onClick={() => setMode(mode === 'edit' ? null : 'edit')}>Edit</button>}
          {canRemove && <button className="btn small ghost" type="button" aria-label="Remove recommendation" onClick={() => { if (window.confirm('Remove this recommendation?')) { removeRecommendation(death.id, rec.id); notify('Recommendation removed.') } }}><Icon name="trash" size={15} /></button>}
        </div>
      </div>

      <div className="md-rec-body">
        <div>
          <h4>Agreed action points</h4>
          {actions.length ? <ol className="md-actions numbered">{actions.map((a, i) => <li key={i}>{a}</li>)}</ol> : <p className="faint">None listed.</p>}
        </div>
        <dl className="kv">
          <dt>Responsible</dt><dd>{rec.responsible || '—'}</dd>
          <dt>Implemented at</dt><dd>{LEVEL_LABELS[rec.implementer] || '—'} level</dd>
          <dt>Agreed on</dt><dd>{fmtDate(rec.agreedOn)}</dd>
          <dt>Complete by</dt><dd className={state === 'overdue' ? 'md-late' : ''}>{fmtDate(rec.dueDate)}{rec.doneAt && <span className="faint"> · implemented {fmtDate(rec.doneAt)}</span>}</dd>
          <dt>Reminds when</dt><dd>{(rec.appliesTo || []).length ? rec.appliesTo.map(k => <span key={k} className="chip">{tagLabel(k)}</span>) : <span className="faint">no risk factor chosen: no reminder in the ANC tool</span>}</dd>
        </dl>
      </div>

      <div className="md-schedule" aria-label="Monitoring schedule">
        {schedule.map(s => (
          <div key={s.level} className={`md-sched ${s.overdue ? 'overdue' : ''}`}>
            <small>{s.label} · {s.cadence}</small>
            <b>{state === 'done' ? 'Closed' : `${s.overdue ? 'Due since' : 'Next'} ${fmtDate(s.due.toISOString())}`}</b>
            <span className="faint">{s.last ? `Last: ${fmtDate(s.last.at)} by ${s.last.byName || s.last.by}` : 'Not reviewed yet'}</span>
          </div>
        ))}
      </div>

      {mode === 'review' && <ReviewForm death={death} rec={rec} onDone={() => setMode(null)} />}
      {mode === 'edit' && (
        <RecommendationEditor title="Edit recommendation" initial={recommendationToForm(rec)} onCancel={() => setMode(null)}
          onSave={clean => { updateRecommendation(death.id, rec.id, clean); notify('Recommendation updated.'); setMode(null) }} />
      )}

      <details className="md-history" open={updates.length > 0 && updates.length <= 3}>
        <summary>Review history ({updates.length})</summary>
        {updates.length === 0 ? <p className="faint">No review recorded yet.</p> : (
          <ol>
            {updates.map(u => (
              <li key={u.id}>
                <div><RecStatus state={u.status} /> <b>{LEVEL_LABELS[u.level]}</b> <span className="faint">· {fmtDate(u.at)} · {u.byName || u.by}</span></div>
                <p>{u.note}</p>
              </li>
            ))}
          </ol>
        )}
      </details>
    </article>
  )
}

const SMS_LEVELS = [
  ['facility', 'Facility', 'monthly', "the facility's user accounts"],
  ['district', 'District', 'monthly', 'DDHS and DPHN'],
  ['region', 'Region', 'quarterly', 'RDHS, DDPH, DDCC and maternal death coordinator / RPHN'],
]

/** What the server's automatic follow-up SMS has done for this death at each level. */
function SmsReminders({ death }) {
  const sms = death.smsReminders || {}
  return (
    <div className="card md-sms" style={{ marginBottom: 14 }}>
      <div className="card-head">
        <div><h2><HIco n="message" />Automatic SMS reminders</h2>
          <p>While a recommendation is not implemented, the facility and the district get an SMS when they have not reviewed it in the month; recording a review stops it for that month. The region gets an SMS every quarter regardless.</p></div>
      </div>
      <div className="md-schedule">
        {SMS_LEVELS.map(([key, label, cadence, who]) => {
          const s = sms[key]
          const problem = s && s.outcome && !['accepted', 'simulated'].includes(s.outcome) ? s.error || s.outcome : null
          return (
            <div key={key} className={`md-sched ${problem ? 'overdue' : ''}`}>
              <small>{label} · {cadence}</small>
              <b>{s?.lastSent ? `Last SMS ${fmtDate(s.lastSent)}${s.count ? ` to ${s.count} phone${s.count === 1 ? '' : 's'}` : ''}` : 'No SMS sent yet'}</b>
              <span className="faint">{problem ? `Not sent: ${problem} Tried again daily.` : `To ${who}`}{s?.outcome === 'simulated' ? ' (simulation mode)' : ''}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export default function DeathDetail() {
  const { id } = useParams()
  const { hash } = useLocation()
  const navigate = useNavigate()
  const { deaths, ready, updateDeath, addRecommendation, deleteDeath, canDelete } = useDeaths()
  const { notify } = useData()
  const { canEnterData: isFacility } = useAuth()
  const death = deaths.find(d => d.id === id)
  const [editing, setEditing] = useState(null)
  const [errors, setErrors] = useState({})
  const [adding, setAdding] = useState(hash === '#add' && isFacility)

  useEffect(() => {
    if (!ready || !hash || hash === '#add') return
    const el = document.getElementById(hash.slice(1))
    if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); el.classList.add('flash') }
  }, [ready, hash])

  if (!ready) return <div className="empty"><span className="spinner" /> Loading…</div>
  if (!death) return <div className="card"><Empty icon="🔍" title="Maternal death record not found" action={<Link className="btn" to="/deaths">Back to the line list</Link>} /></div>

  const recs = death.recommendations || []
  const done = recs.filter(r => r.status === 'done').length

  function saveDetails(e) {
    e.preventDefault()
    const errs = validateDeath(editing)
    setErrors(errs)
    if (Object.keys(errs).length) return
    updateDeath(death.id, cleanDeath(editing))
    notify('Details updated.')
    setEditing(null)
  }
  async function remove() {
    if (!window.confirm(`Delete ${deathRef(death)} and its ${recs.length} recommendations? This cannot be undone.`)) return
    try { await deleteDeath(death.id); notify('Record deleted.'); navigate('/deaths') } catch (err) { notify(err.message, 'error') }
  }

  const info = [
    ['Name', death.name || '—'], ['Age', death.age ?? '—'], ['Gravida / parity', `G${death.gravida ?? '?'} P${death.parity ?? '?'}`], ['Community', death.community || '—'],
    ['Facility', death.facility], ['Sub-district', death.subdistrict || '—'], ['District', death.district || '—'],
    ['Date of death', fmtDate(death.dateOfDeath)], ['Place of death', death.placeOfDeath || '—'], ['Timing', death.timing || '—'], ['Gestational age', death.gestationalAge != null ? `${death.gestationalAge} weeks` : '—'],
  ]
  const review = [
    ['Main cause', tagFullLabel(death.cause)], ['Detail', death.causeDetail || '—'],
    ['Risk factors', (death.riskFactors || []).length ? death.riskFactors.map(k => <span key={k} className="chip">{tagLabel(k)}</span>) : '—'],
    ['Delays', (death.delays || []).length ? DELAYS.filter(x => death.delays.includes(x.key)).map(x => <div key={x.key}>{x.label}</div>) : '—'],
    ['Avoidable', death.avoidable || '—'], ['Reviewed', death.reviewDate ? `${fmtDate(death.reviewDate)}${death.reviewedBy ? ` · ${death.reviewedBy}` : ''}` : (death.reviewedBy || 'Not yet')],
  ]

  return (
    <>
      <PageHead title={deathRef(death)} icon="clipboard" sub={<>{tagFullLabel(death.cause)} · {death.facility} · died {fmtDate(death.dateOfDeath)}</>}>
        <Link className="btn" to="/deaths">Line list</Link>
        {isFacility && <button className="btn" type="button" onClick={() => { setErrors({}); setEditing(editing ? null : deathToForm(death)) }}>Edit details</button>}
        {canDelete && <button className="btn danger" type="button" onClick={remove}>Delete</button>}
      </PageHead>

      {editing && isFacility && (
        <form className="card" style={{ marginBottom: 14 }} onSubmit={saveDetails} noValidate>
          <div className="card-head"><h2>Edit details</h2></div>
          <DeathFields values={editing} errors={errors} onChange={setEditing} />
          <div className="form-foot"><button className="btn" type="button" onClick={() => setEditing(null)}>Cancel</button><button className="btn primary" type="submit">Save</button></div>
        </form>
      )}

      <div className="grid grid-2" style={{ marginBottom: 14 }}>
        <div className="card"><div className="card-head"><h2><HIco n="user" />The woman and the death</h2></div><dl className="kv">{info.map(([k, v]) => <React.Fragment key={k}><dt>{k}</dt><dd>{v}</dd></React.Fragment>)}</dl></div>
        <div className="card">
          <div className="card-head"><h2><HIco n="stethoscope" />Review findings</h2></div>
          <dl className="kv">{review.map(([k, v]) => <React.Fragment key={k}><dt>{k}</dt><dd>{v}</dd></React.Fragment>)}</dl>
          {death.findings && <p style={{ marginTop: 12, whiteSpace: 'pre-wrap' }}>{death.findings}</p>}
        </div>
      </div>

      <div className="md-recs-head">
        <h2><HIco n="list" />Recommendations <span className="faint">{recs.length ? `${done} of ${recs.length} implemented` : ''}</span></h2>
        {!adding && isFacility && <button className="btn primary" type="button" onClick={() => setAdding(true)}><Icon name="plus" size={16} /> Add recommendation</button>}
      </div>

      {adding && isFacility && (
        <div className="card" style={{ marginBottom: 14 }}>
          <RecommendationEditor title={`Recommendation ${recs.length + 1}`} initial={emptyRecommendation(defaultAppliesTo(death))}
            onCancel={() => setAdding(false)}
            onSave={clean => { addRecommendation(death.id, clean); notify('Recommendation added. It is now tracked.'); setAdding(false) }} />
        </div>
      )}

      {recs.length === 0 && !adding && (
        <div className="card"><Empty icon="list" title="No recommendation yet">{isFacility ? 'Add what the review agreed: what is to be implemented, the action points, who is responsible and the timeline. Your district and region will follow it up.' : 'The facility adds the recommendations of its review. You can then follow them up here with your reviews.'}</Empty></div>
      )}
      {recs.map((r, i) => <RecommendationCard key={r.id} death={death} rec={r} n={i + 1} />)}
      {recs.length > 0 && <SmsReminders death={death} />}
      <p className="faint" style={{ marginTop: 8 }}>Status options: {Object.values(STATUS_LABELS).join(', ')}. A recommendation past its timeline and not implemented shows as overdue.</p>
    </>
  )
}
