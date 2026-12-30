// Labour ward board: every woman in labour in the user's area, her partograph status and the next
// action, plus the admission form.
import React, { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useLabour } from '../LabourContext.jsx'
import { useData } from '../DataContext.jsx'
import { useAuth } from '../AuthContext.jsx'
import { DEFAULT_REGION } from '../lib/orgUnits.js'
import { Avatar, Empty, HIco, PageHead } from '../components/ui.jsx'
import { Icon } from '../components/art.jsx'
import { AdmissionFields, cleanAdmission, emptyAdmission, validateAdmission } from '../components/labourForms.jsx'
import { fmtDateTime, fmtHours, hoursBetween, LEVEL_LABELS } from '../lib/labourEngine.js'

export function LevelBadge({ level, small }) {
  return <span className={`lab-level ${level} ${small ? 'small' : ''}`}><span className="dot" />{LEVEL_LABELS[level] || level}</span>
}

function Kpi({ tone = 'info', icon, label, value, sub }) {
  return (
    <div className={`kpi ${tone}`}>
      <div className="kpi-top"><label>{label}</label><span className="kpi-icon" aria-hidden><Icon name={icon} size={18} /></span></div>
      <div className="value">{value}</div>
      <div className="sub">{sub}</div>
    </div>
  )
}

export default function Labour({ admit: admitRoute = false }) {
  const { labours, ready, error, reload, addLabour } = useLabour()
  const { notify } = useData()
  const { user, canEnterData } = useAuth()
  const navigate = useNavigate()
  const [tab, setTab] = useState('active')
  const [q, setQ] = useState('')
  const [admit, setAdmit] = useState(admitRoute)
  useEffect(() => { if (admitRoute) { setAdmit(true); setErrors({}) } }, [admitRoute])
  // Start from the user's own district / sub-district / facility
  const blank = () => ({
    ...emptyAdmission(), region: user.region || DEFAULT_REGION,
    district: user.district || '', subdistrict: user.role === 'facility' ? user.subdistrict || '' : '', facility: user.role === 'facility' ? user.facility || '' : '',
  })
  const [form, setForm] = useState(blank)
  const [errors, setErrors] = useState({})

  const active = labours.filter(l => l.status === 'in-labour' || !l.status)
  const closed = labours.filter(l => l.status === 'delivered' || l.status === 'referred')
  const danger = active.filter(l => l.assessment.level === 'danger')
  const alert = active.filter(l => l.assessment.level === 'alert')
  const week = closed.filter(l => l.status === 'delivered' && hoursBetween(l.outcome?.deliveredAt || l.updatedAt, new Date()) <= 24 * 7)

  const rows = useMemo(() => {
    const list = tab === 'active' ? active : tab === 'closed' ? closed : labours
    const order = { danger: 0, alert: 1, normal: 2, none: 3, closed: 4 }
    const s = q.trim().toLowerCase()
    return list.filter(l => !s || l.name.toLowerCase().includes(s) || (l.facility || '').toLowerCase().includes(s))
      .sort((a, b) => (order[a.assessment.level] - order[b.assessment.level]) || new Date(b.admittedAt) - new Date(a.admittedAt))
  }, [tab, q, labours, active, closed])

  function submit(e) {
    e.preventDefault()
    const errs = validateAdmission(form)
    setErrors(errs)
    if (Object.keys(errs).length) { notify('Check the highlighted fields.', 'error'); return }
    const id = addLabour(cleanAdmission(form))
    notify(`${form.name.trim()} admitted. Record the first observation now.`)
    setForm(blank())
    setAdmit(false)
    navigate(`/labour/${id}`)
  }

  if (!ready) return <div className="empty"><span className="spinner" /> Loading labour records…</div>

  return (
    <>
      <PageHead title="Labour monitoring" icon="labour" sub="Partograph-based monitoring of every woman in labour: danger signs, progress against the alert and action lines, and what to do next.">
        {canEnterData && <button className="btn primary" type="button" onClick={() => { setErrors({}); setAdmit(a => !a) }}><Icon name="plus" size={16} /> Admit woman in labour</button>}
      </PageHead>

      {error && <div className="alert error" style={{ marginBottom: 14 }}>Could not load labour records: {error} <button className="btn small" type="button" onClick={reload}>Try again</button></div>}

      {admit && canEnterData && (
        <form className="card" style={{ marginBottom: 16 }} onSubmit={submit} noValidate>
          <div className="card-head"><h2><HIco n="pen" />Admission</h2><p>Start the partograph. Women with complications on arrival (bleeding, fits, cord prolapse) are referred at once, not monitored.</p></div>
          <AdmissionFields values={form} errors={errors} onChange={setForm} />
          <div className="form-foot">
            <button className="btn" type="button" onClick={() => { setAdmit(false); if (admitRoute) navigate('/labour') }}>Cancel</button>
            <button className="btn primary" type="submit">Admit and start partograph</button>
          </div>
        </form>
      )}

      <div className="kpis lab-kpis">
        <Kpi tone="info" icon="labour" label="In labour now" value={active.length} sub={`${labours.length} on record`} />
        <Kpi tone="high" icon="alert" label="Danger" value={danger.length} sub="act now / refer" />
        <Kpi tone="moderate" icon="activity" label="Alert" value={alert.length} sub="review and act" />
        <Kpi tone="normal" icon="baby" label="Delivered, 7 days" value={week.length} sub={`${closed.filter(l => l.status === 'referred').length} referred in all`} />
      </div>

      <div className="tabs" role="tablist" aria-label="Labour records">
        <button type="button" role="tab" aria-selected={tab === 'active'} className={tab === 'active' ? 'on' : ''} onClick={() => setTab('active')}>In labour ({active.length})</button>
        <button type="button" role="tab" aria-selected={tab === 'closed'} className={tab === 'closed' ? 'on' : ''} onClick={() => setTab('closed')}>Delivered / referred ({closed.length})</button>
        <button type="button" role="tab" aria-selected={tab === 'all'} className={tab === 'all' ? 'on' : ''} onClick={() => setTab('all')}>All</button>
      </div>

      <div className="toolbar"><input type="search" placeholder="Search by name or facility…" value={q} onChange={e => setQ(e.target.value)} aria-label="Search" /></div>

      {rows.length === 0 ? (
        <div className="card">
          <Empty icon="labour" title={labours.length ? 'No records match' : 'No woman in labour yet'} action={!labours.length && canEnterData && <button className="btn primary" type="button" onClick={() => setAdmit(true)}>Admit the first woman</button>}>
            {labours.length ? 'Try another tab or clear the search.' : canEnterData ? 'Admit a woman to start her partograph. Observations are checked as you type and the midwife is told what to do.' : 'Facilities admit women and record their partographs; every labour in your area appears here as it happens.'}
          </Empty>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="lab-table">
            <thead><tr><th>Status</th><th>Woman</th><th>Admitted</th><th className="num">Cervix</th><th>In labour</th><th>Last obs.</th><th>Next action</th></tr></thead>
            <tbody>
              {rows.map(l => {
                const a = l.assessment
                return (
                  <tr key={l.id} className={`lab-row ${a.level}`} onClick={() => navigate(`/labour/${l.id}`)} tabIndex={0} onKeyDown={e => { if (e.key === 'Enter') navigate(`/labour/${l.id}`) }}>
                    <td><LevelBadge level={a.level} /></td>
                    <td>
                      <Link to={`/labour/${l.id}`} className="list-row" onClick={e => e.stopPropagation()}>
                        <Avatar name={l.name} level={a.level === 'danger' ? 'high' : a.level === 'alert' ? 'moderate' : 'normal'} />
                        <span className="grow"><b>{l.name}</b><span className="faint">{l.age} y · G{l.gravida ?? '?'} P{l.parity ?? '?'} · {l.facility || l.district || '—'}</span></span>
                      </Link>
                    </td>
                    <td>{fmtDateTime(l.admittedAt)}</td>
                    <td className="num">{a.dilatation != null ? `${a.dilatation} cm` : '—'}</td>
                    <td>{l.status === 'in-labour' || !l.status ? fmtHours(hoursBetween(l.admittedAt, new Date())) : <span className="chip">{l.status}</span>}</td>
                    <td>{a.lastObservationAt ? fmtDateTime(a.lastObservationAt) : <span className="faint">none</span>}</td>
                    <td className="lab-next"><b>{a.headline}</b>{a.actions[0] && a.level !== 'normal' && <span className="faint">{a.actions[0].detail.slice(0, 90)}{a.actions[0].detail.length > 90 ? '…' : ''}</span>}</td>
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
