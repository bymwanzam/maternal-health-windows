// Maternal Death Recommendation tool: the line list of every maternal death in the user's area,
// the recommendation tracker (what, action points, who, by when, and the facility / district /
// regional monitoring reviews), and the form to record a death.
import React, { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import * as XLSX from 'xlsx'
import { saveWorkbook } from '../lib/excel.js'
import { useDeaths } from '../DeathsContext.jsx'
import { useData } from '../DataContext.jsx'
import { useAuth } from '../AuthContext.jsx'
import { DEFAULT_REGION } from '../lib/orgUnits.js'
import { Empty, HIco, PageHead, fmtDate } from '../components/ui.jsx'
import { Icon } from '../components/art.jsx'
import { RecStatus } from '../components/DeathLessons.jsx'
import { DeathFields, cleanDeath, emptyDeath, validateDeath } from '../components/deathForms.jsx'
import {
  CAUSE_OPTIONS, DELAYS, LEVEL_LABELS, STATUS_LABELS, deathRef, dueForLevel, flattenRecommendations, recState, tagFullLabel, tagLabel,
} from '../lib/deathsEngine.js'

function Kpi({ tone = 'info', icon, label, value, sub }) {
  return (
    <div className={`kpi ${tone}`}>
      <div className="kpi-top"><label>{label}</label><span className="kpi-icon" aria-hidden><Icon name={icon} size={18} /></span></div>
      <div className="value">{value}</div>
      <div className="sub">{sub}</div>
    </div>
  )
}

function Kpis() {
  const { stats, level } = useDeaths()
  return (
    <div className="kpis lab-kpis">
      <Kpi tone="info" icon="clipboard" label="Maternal deaths" value={stats.deaths} sub="on the line list" />
      <Kpi tone="normal" icon="check" label="Implemented" value={stats.pctDone == null ? '—' : `${stats.pctDone}%`} sub={`${stats.done} of ${stats.recommendations} recommendations`} />
      <Kpi tone="high" icon="alert" label="Past the timeline" value={stats.overdue} sub={`${stats.open} still open`} />
      <Kpi tone="moderate" icon="calendar" label={level ? `${LEVEL_LABELS[level]} reviews due` : 'Reviews due'} value={stats.reviewsDue} sub={level === 'facility' ? 'weekly / 2-weekly' : level === 'district' ? 'monthly' : level === 'region' ? 'quarterly' : 'at any level'} />
    </div>
  )
}

function exportExcel(deaths) {
  const now = new Date()
  const list = deaths.map(d => ({
    Ref: deathRef(d), 'Date of death': d.dateOfDeath || '', Name: d.name || '', Age: d.age ?? '', Gravida: d.gravida ?? '', Parity: d.parity ?? '',
    Community: d.community || '', Region: d.region || '', District: d.district || '', 'Sub-district': d.subdistrict || '', Facility: d.facility || '',
    'Place of death': d.placeOfDeath || '', Timing: d.timing || '', 'GA (weeks)': d.gestationalAge ?? '',
    'Main cause': tagFullLabel(d.cause), 'Cause detail': d.causeDetail || '', 'Risk factors': (d.riskFactors || []).map(tagFullLabel).join('; '),
    Delays: DELAYS.filter(x => (d.delays || []).includes(x.key)).map(x => x.label).join('; '), Avoidable: d.avoidable || '',
    'Review date': d.reviewDate || '', 'Reviewed by': d.reviewedBy || '', Findings: d.findings || '',
    Recommendations: (d.recommendations || []).length, Implemented: (d.recommendations || []).filter(r => r.status === 'done').length,
  }))
  const recs = flattenRecommendations(deaths, now).map(({ death: d, rec: r, state, schedule }) => {
    const last = r.updates?.length ? r.updates[r.updates.length - 1] : null
    const s = Object.fromEntries(schedule.map(x => [x.level, x]))
    return {
      'Death ref': deathRef(d), Facility: d.facility || '', District: d.district || '', Cause: tagFullLabel(d.cause),
      Recommendation: r.text, 'Agreed action points': r.actions, Responsible: r.responsible, 'Implemented at': LEVEL_LABELS[r.implementer] || '',
      'Date agreed': r.agreedOn || '', 'Complete by': r.dueDate || '', Status: STATUS_LABELS[state],
      'Applies to': (r.appliesTo || []).map(tagFullLabel).join('; '),
      'Last facility review': s.facility.last?.at?.slice(0, 10) || '', 'Next facility review': s.facility.due.toISOString().slice(0, 10),
      'Last district review': s.district.last?.at?.slice(0, 10) || '', 'Next district review': s.district.due.toISOString().slice(0, 10),
      'Last regional review': s.region.last?.at?.slice(0, 10) || '', 'Next regional review': s.region.due.toISOString().slice(0, 10),
      'Latest review note': last ? `${last.at.slice(0, 10)} (${LEVEL_LABELS[last.level]}): ${last.note}` : '',
    }
  })
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(list.length ? list : [{ Ref: 'No deaths recorded' }]), 'Line list')
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(recs.length ? recs : [{ Recommendation: 'No recommendations recorded' }]), 'Recommendations')
  return saveWorkbook(wb, `maternal-death-recommendations-${now.toISOString().slice(0, 10)}.xlsx`)
}

// ── Line list ─────────────────────────────────────────────────────────

function LineList() {
  const { deaths } = useDeaths()
  const { canEnterData } = useAuth()
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const [year, setYear] = useState('')
  const [cause, setCause] = useState('')
  const years = [...new Set(deaths.map(d => String(d.dateOfDeath || '').slice(0, 4)).filter(Boolean))].sort().reverse()
  const now = new Date()
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase()
    return deaths
      .filter(d => (!year || String(d.dateOfDeath).startsWith(year)) && (!cause || d.cause === cause))
      .filter(d => !s || [d.name, d.facility, d.district, d.community, deathRef(d), d.causeDetail].some(v => String(v || '').toLowerCase().includes(s)))
      .sort((a, b) => String(b.dateOfDeath).localeCompare(String(a.dateOfDeath)))
  }, [deaths, q, year, cause])

  if (!deaths.length) {
    return (
      <div className="card">
        <Empty icon="clipboard" title="No maternal death recorded in your area" action={canEnterData && <Link className="btn primary" to="/deaths/new"><Icon name="plus" size={16} /> Record a death</Link>}>
          {canEnterData
            ? 'Record each maternal death after it is notified, then add the recommendations of its review. They are tracked here until they are implemented.'
            : 'Facilities record each maternal death and the recommendations of its review. They appear here as soon as they are saved, for you to follow up with your reviews.'}
        </Empty>
      </div>
    )
  }
  return (
    <>
      <div className="toolbar">
        <input type="search" placeholder="Search by name, facility, district or ref…" value={q} onChange={e => setQ(e.target.value)} aria-label="Search" />
        <select value={year} onChange={e => setYear(e.target.value)} aria-label="Year"><option value="">All years</option>{years.map(y => <option key={y}>{y}</option>)}</select>
        <select value={cause} onChange={e => setCause(e.target.value)} aria-label="Cause"><option value="">All causes</option>{CAUSE_OPTIONS.map(c => <option key={c.key} value={c.key}>{c.short}</option>)}</select>
      </div>
      <div className="table-wrap">
        <table className="lab-table">
          <thead><tr><th>Ref</th><th>Date of death</th><th>Woman</th><th>Facility</th><th>Cause</th><th>Delays</th><th>Avoidable</th><th>Recommendations</th></tr></thead>
          <tbody>
            {rows.map(d => {
              const recs = d.recommendations || []
              const states = recs.map(r => recState(r, now))
              const overdue = states.filter(s => s === 'overdue').length
              const done = states.filter(s => s === 'done').length
              return (
                <tr key={d.id} className={`lab-row ${overdue ? 'danger' : ''}`} tabIndex={0} onClick={() => navigate(`/deaths/${d.id}`)} onKeyDown={e => { if (e.key === 'Enter') navigate(`/deaths/${d.id}`) }}>
                  <td><Link to={`/deaths/${d.id}`} onClick={e => e.stopPropagation()}><b>{deathRef(d)}</b></Link></td>
                  <td>{fmtDate(d.dateOfDeath)}</td>
                  <td>{d.name || <span className="faint">not named</span>}<div className="faint">{d.age ?? '?'} y · G{d.gravida ?? '?'} P{d.parity ?? '?'}</div></td>
                  <td>{d.facility}<div className="faint">{d.district}</div></td>
                  <td><span className="chip">{tagLabel(d.cause)}</span>{(d.riskFactors || []).slice(0, 2).map(k => <span key={k} className="chip faint-chip">{tagLabel(k)}</span>)}</td>
                  <td>{(d.delays || []).length ? (d.delays || []).map(k => k.replace('d', '')).join(', ') : '—'}</td>
                  <td>{d.avoidable || '—'}</td>
                  <td>
                    {recs.length === 0 ? <span className="chip moderate">none yet</span> : (
                      <>
                        <b>{done}/{recs.length}</b> implemented
                        {overdue > 0 && <div><span className="chip high">{overdue} overdue</span></div>}
                      </>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {rows.length === 0 && <p className="muted" style={{ marginTop: 10 }}>No death matches the filters.</p>}
    </>
  )
}

// ── Recommendation tracker ────────────────────────────────────────────

function ReviewCell({ s }) {
  return (
    <td className={`md-review ${s.overdue ? 'overdue' : ''}`}>
      <span className="faint">{s.last ? `last ${fmtDate(s.last.at)}` : 'not yet reviewed'}</span>
      <b>{s.overdue ? 'due ' : 'next '}{fmtDate(s.due.toISOString())}</b>
    </td>
  )
}

function Tracker() {
  const { deaths, level } = useDeaths()
  const navigate = useNavigate()
  const all = useMemo(() => flattenRecommendations(deaths), [deaths])
  const due = dueForLevel(all, level)
  const [tab, setTab] = useState(due.length ? 'due' : 'open')
  const [q, setQ] = useState('')
  const lists = {
    due, open: all.filter(x => x.state !== 'done'), overdue: all.filter(x => x.state === 'overdue'), done: all.filter(x => x.state === 'done'), all,
  }
  const order = { overdue: 0, 'not-started': 1, 'in-progress': 2, done: 3 }
  const s = q.trim().toLowerCase()
  const rows = lists[tab]
    .filter(x => !s || [x.rec.text, x.rec.actions, x.rec.responsible, x.death.facility, x.death.district].some(v => String(v || '').toLowerCase().includes(s)))
    .sort((a, b) => order[a.state] - order[b.state] || String(a.rec.dueDate).localeCompare(String(b.rec.dueDate)))
  const tabs = [
    ['due', level ? `Due for ${LEVEL_LABELS[level].toLowerCase()} review` : 'Reviews due'], ['open', 'Open'], ['overdue', 'Past the timeline'], ['done', 'Implemented'], ['all', 'All'],
  ]

  if (!all.length) {
    return (
      <div className="card">
        <Empty icon="clipboard" title="No recommendation to track yet" action={<Link className="btn" to="/deaths">Open the line list</Link>}>
          The facility opens a death on the line list and adds the recommendations its review agreed: what is to be implemented, the action points, who is responsible and by when.
        </Empty>
      </div>
    )
  }
  return (
    <>
      <div className="tabs" role="tablist" aria-label="Recommendations">
        {tabs.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{label} ({lists[k].length})</button>)}
      </div>
      <div className="toolbar"><input type="search" placeholder="Search recommendation, action, responsible or facility…" value={q} onChange={e => setQ(e.target.value)} aria-label="Search" /></div>
      {rows.length === 0 ? (
        <div className="card"><Empty icon="check" title={tab === 'due' ? 'No review is due' : 'Nothing here'}>{tab === 'due' ? 'Every open recommendation has been reviewed on time at your level.' : 'Try another tab or clear the search.'}</Empty></div>
      ) : (
        <div className="table-wrap">
          <table className="lab-table md-tracker">
            <thead><tr><th>Status</th><th>Recommendation and agreed actions</th><th>Responsible</th><th>Agreed timeline</th><th>Facility review</th><th>District (monthly)</th><th>Region (quarterly)</th></tr></thead>
            <tbody>
              {rows.map(({ death: d, rec: r, state, schedule }) => {
                const go = () => navigate(`/deaths/${d.id}#${r.id}`)
                const actions = String(r.actions || '').split('\n').map(x => x.trim()).filter(Boolean)
                return (
                  <tr key={r.id} className={`lab-row ${state === 'overdue' ? 'danger' : schedule.some(x => x.overdue) ? 'alert' : ''}`} tabIndex={0} onClick={go} onKeyDown={e => { if (e.key === 'Enter') go() }}>
                    <td><RecStatus state={state} /></td>
                    <td className="md-rec-cell">
                      <b>{r.text}</b>
                      {actions.length > 0 && <ul className="md-actions">{actions.slice(0, 3).map((a, i) => <li key={i}>{a}</li>)}{actions.length > 3 && <li className="faint">+{actions.length - 3} more</li>}</ul>}
                      <span className="faint">{deathRef(d)} · {d.facility} · {tagLabel(d.cause)}</span>
                    </td>
                    <td>{r.responsible}<div className="faint">{LEVEL_LABELS[r.implementer] || ''} level</div></td>
                    <td>{fmtDate(r.dueDate)}<div className="faint">agreed {fmtDate(r.agreedOn)}</div></td>
                    {schedule.map(x => <ReviewCell key={x.level} s={x} />)}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}

// ── Record a death ────────────────────────────────────────────────────

function NewDeath() {
  const { addDeath } = useDeaths()
  const { notify } = useData()
  const { user } = useAuth()
  const navigate = useNavigate()
  const [form, setForm] = useState(() => ({
    ...emptyDeath(), region: user.region || DEFAULT_REGION, district: user.district || '',
    subdistrict: user.role === 'facility' ? user.subdistrict || '' : '', facility: user.role === 'facility' ? user.facility || '' : '',
  }))
  const [errors, setErrors] = useState({})
  function submit(e) {
    e.preventDefault()
    const errs = validateDeath(form)
    setErrors(errs)
    if (Object.keys(errs).length) { notify('Check the highlighted fields.', 'error'); return }
    const id = addDeath(cleanDeath(form))
    notify('Death recorded. Now add the recommendations of the review.')
    navigate(`/deaths/${id}#add`)
  }
  return (
    <form className="card" onSubmit={submit} noValidate>
      <div className="card-head"><h2><HIco n="pen" />Record a maternal death</h2><p>Add the recommendations of the review on the next page.</p></div>
      <DeathFields values={form} errors={errors} onChange={setForm} />
      <div className="form-foot">
        <Link className="btn" to="/deaths">Cancel</Link>
        <button className="btn primary" type="submit">Save and add recommendations</button>
      </div>
    </form>
  )
}

// ── Page ──────────────────────────────────────────────────────────────

const HEADS = {
  list: ['Maternal death line list', 'Every maternal death in your area, its cause, the delays found by the review and how far its recommendations have been implemented.'],
  tracker: ['Recommendation tracker', 'What each review agreed, who is responsible and by when. Facilities review progress weekly or every 2 weeks, districts monthly and the region quarterly.'],
  new: ['Record a maternal death', 'Line-list details and review findings. Recommendations are added next.'],
}

export default function MaternalDeaths({ view = 'list' }) {
  const { deaths, ready, error, reload } = useDeaths()
  const { canEnterData } = useAuth()
  if (!ready) return <div className="empty"><span className="spinner" /> Loading maternal death records…</div>
  const [title, sub] = HEADS[view]
  return (
    <>
      <PageHead title={title} icon="clipboard" sub={sub}>
        {view !== 'new' && <button className="btn" type="button" onClick={() => exportExcel(deaths)} disabled={!deaths.length}><Icon name="download" size={16} /> Export Excel</button>}
        {view !== 'new' && canEnterData && <Link className="btn primary" to="/deaths/new"><Icon name="plus" size={16} /> Record a death</Link>}
      </PageHead>
      {error && <div className="alert error" style={{ marginBottom: 14 }}>Could not load maternal death records: {error} <button className="btn small" type="button" onClick={reload}>Try again</button></div>}
      {view !== 'new' && <Kpis />}
      {view === 'list' && <LineList />}
      {view === 'tracker' && <Tracker />}
      {view === 'new' && <NewDeath />}
    </>
  )
}
