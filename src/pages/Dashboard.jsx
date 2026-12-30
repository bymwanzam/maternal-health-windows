import React, { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useData } from '../DataContext.jsx'
import { computeStats } from '../lib/stats.js'
import { RULE_LABELS, SOURCE_LABELS } from '../lib/constants.js'
import { exportPatients } from '../lib/excel.js'
import { Avatar, NoData, PageHead, RiskBadge, fmtDate, greeting, HIco } from '../components/ui.jsx'
import RiskDistributionChart from '../charts/RiskDistributionChart.jsx'
import CompletionBarChart from '../charts/CompletionBarChart.jsx'
import VisitTrendChart from '../charts/VisitTrendChart.jsx'
import { useAuth } from '../AuthContext.jsx'
import { Icon, MotherIllustration, Radar } from '../components/art.jsx'

function Kpi({ tone = '', icon, label, value, sub, pct }) {
  return (
    <div className={`kpi ${tone}`}>
      <div className="kpi-top"><label>{label}</label><span className="kpi-icon" aria-hidden><Icon name={icon} size={18} /></span></div>
      <div className="value">{value}</div>
      <div className="sub">{sub}</div>
      {pct != null && <div className="bar" aria-hidden><i style={{ width: `${Math.min(100, pct)}%` }} /></div>}
    </div>
  )
}

export default function Dashboard() {
  const { patients, settings } = useData()
  const navigate = useNavigate()
  const { user, canEnterData } = useAuth()
  const firstName = (user?.name || '').trim().split(/\s+/)[0]
  const hello = firstName && firstName.toLowerCase() !== 'admin' ? `${greeting()}, ${firstName}` : greeting()
  const [facility, setFacility] = useState('')
  const [source, setSource] = useState('')

  const facilities = useMemo(() => [...new Set(patients.map(p => p.facility).filter(Boolean))].sort(), [patients])
  const scoped = useMemo(
    () => patients.filter(p => (!facility || p.facility === facility) && (!source || p.source === source)),
    [patients, facility, source]
  )
  const s = useMemo(() => computeStats(scoped, settings), [scoped, settings])
  const pct = v => (s.total ? Math.round((v / s.total) * 100) : 0)
  const today = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

  if (!patients.length) {
    return (
      <>
        <div className="hero">
          <Radar className="hero-radar" />
          <div>
            <span className="hero-eyebrow">{today}</span>
            <h1 className="display">{hello} <span className="wave" aria-hidden>👋🏾</span></h1>
            <p>{canEnterData ? 'Welcome to Maternal Health Risk Alert. Add your antenatal data and every woman is screened for risk straight away.' : 'Welcome to Maternal Health Risk Alert. Every woman your facilities register is screened for risk straight away; this is the picture for your area.'}</p>
          </div>
          <MotherIllustration className="hero-art solo" />
        </div>
        <NoData />
      </>
    )
  }

  const maxFactor = s.topFactors[0]?.count || 1

  return (
    <>
      <div className="hero">
        <Radar className="hero-radar" />
        <div>
          <span className="hero-eyebrow">{today}</span>
          <h1 className="display">{hello} <span className="wave" aria-hidden>👋🏾</span></h1>
          <p>
            {s.highRisk > 0
              ? <><b>{s.highRisk} {s.highRisk === 1 ? 'woman needs' : 'women need'} urgent attention</b> and {s.moderate} need closer follow-up. Here's today's antenatal picture.</>
              : <>No high-risk pregnancies right now. 🎉 Here's today's antenatal picture.</>}
          </p>
          <div className="actions">
            <Link className="btn primary" to="/alerts"><Icon name="alert" size={16} /> View risk alerts</Link>
            {canEnterData && <Link className="btn" to="/add/manual"><Icon name="pen" size={16} /> Register</Link>}
            {canEnterData && <Link className="btn" to="/add/excel"><Icon name="sheet" size={16} /> Upload Excel</Link>}
          </div>
        </div>
        <MotherIllustration className="hero-art" />
        <div className="hero-side">
          <div className="hero-stat"><b>{s.total}</b><span>Pregnancies tracked</span></div>
          <div className="hero-stat"><b>{s.totalVisits}</b><span>ANC visits</span></div>
          <div className="hero-stat"><b>{s.avgVisits}</b><span>Visits per woman</span></div>
          <div className="hero-stat"><b>{facilities.length || '—'}</b><span>Facilities</span></div>
        </div>
      </div>

      <PageHead title="Overview" sub="Filter by facility or data source">
        <select aria-label="Filter by facility" value={facility} onChange={e => setFacility(e.target.value)} style={{ width: 'auto' }}>
          <option value="">🏥 All facilities</option>
          {facilities.map(f => <option key={f}>{f}</option>)}
        </select>
        <select aria-label="Filter by data source" value={source} onChange={e => setSource(e.target.value)} style={{ width: 'auto' }}>
          <option value="">🗂️ All sources</option>
          {Object.entries(SOURCE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <button className="btn" type="button" onClick={() => exportPatients(scoped)}>⬇ Export Excel</button>
      </PageHead>

      <div className="kpis">
        <Kpi icon="baby" label="Pregnancies" value={s.total} sub={`${s.totalVisits} ANC visits`} />
        <Kpi tone="high" icon="alert" label="High risk" value={s.highRisk} sub={`${pct(s.highRisk)}% of total`} pct={pct(s.highRisk)} />
        <Kpi tone="moderate" icon="activity" label="Moderate risk" value={s.moderate} sub={`${pct(s.moderate)}% of total`} pct={pct(s.moderate)} />
        <Kpi tone="normal" icon="check" label="Normal" value={s.normal} sub={`${pct(s.normal)}% of total`} pct={pct(s.normal)} />
        <Kpi tone="info" icon="calendar" label={`${settings.thresholds.ANC_MINIMUM_VISITS}+ ANC visits`} value={`${s.completionRate}%`} sub={`avg ${s.avgVisits} visits / woman`} pct={s.completionRate} />
      </div>

      <div className="grid grid-main" style={{ marginBottom: 16 }}>
        <div className="card">
          <div className="card-head"><div><h2><HIco n="trend" />ANC visits per month</h2><p>Last 12 months · dashed line = visits with high BP or severe anaemia</p></div></div>
          <VisitTrendChart data={s.monthlyTrend} height={260} />
        </div>
        <div className="card">
          <div className="card-head"><h2><HIco n="pie" />Risk distribution</h2></div>
          <RiskDistributionChart data={s.riskDistribution} total={s.total} height={190} />
        </div>
      </div>

      <div className="grid grid-3">
        <div className="card">
          <div className="card-head"><div><h2><HIco n="bell" />Needs follow-up</h2><p>Highest risk scores</p></div><button className="btn small" type="button" onClick={() => navigate('/alerts')}>See all →</button></div>
          {s.alertPatients.length ? (
            <ul className="list-plain">
              {s.alertPatients.map(p => (
                <li key={p.id}>
                  <Link className="list-row" to={`/patients/${p.id}`}>
                    <Avatar name={p.name} level={p.assessment.level} />
                    <span className="grow"><b>{p.name}</b><span className="faint">{p.facility || p.village || '—'} · {fmtDate(p.lastVisitDate)}</span></span>
                    <RiskBadge level={p.assessment.level} score={p.assessment.score} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="muted">No high or moderate risk women. 🎉</p>}
        </div>
        <div className="card">
          <div className="card-head"><div><h2><HIco n="stethoscope" />Top risk factors</h2><p>Number of women affected</p></div></div>
          {s.topFactors.length ? (
            <ul className="list-plain">
              {s.topFactors.map(f => (
                <li key={f.id} className="factor">
                  <span className="label">{RULE_LABELS[f.id]?.replace(/\s*\(.*\)$/, '') || f.id}</span>
                  <span className="meter" aria-hidden><i style={{ width: `${(f.count / maxFactor) * 100}%` }} /></span>
                  <b className="num" style={{ minWidth: 28, textAlign: 'right' }}>{f.count}</b>
                </li>
              ))}
            </ul>
          ) : <p className="muted">No risk factors identified.</p>}
        </div>
        <div className="card">
          <div className="card-head"><div><h2><HIco n="check" tone="ok" />ANC completion by stage</h2><p>Women with the expected visits for their gestation</p></div></div>
          <CompletionBarChart data={s.completionStages} height={180} />
        </div>
      </div>
    </>
  )
}
