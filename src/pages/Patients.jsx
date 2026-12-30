import React, { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useData } from '../DataContext.jsx'
import { useAuth } from '../AuthContext.jsx'
import { SOURCE_LABELS } from '../lib/constants.js'
import { exportPatients } from '../lib/excel.js'
import { Avatar, NoData, PageHead, RiskBadge, SourceBadge, fmtDate } from '../components/ui.jsx'

const ORDER = { high: 0, moderate: 1, normal: 2 }
const PAGE = 50

export default function Patients() {
  const { canEnterData } = useAuth()
  const { patients } = useData()
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const [level, setLevel] = useState('')
  const [source, setSource] = useState('')
  const [facility, setFacility] = useState('')
  const [sort, setSort] = useState('risk')
  const [limit, setLimit] = useState(PAGE)

  const facilities = useMemo(() => [...new Set(patients.map(p => p.facility).filter(Boolean))].sort(), [patients])
  const rows = useMemo(() => {
    const term = q.trim().toLowerCase()
    const list = patients.filter(p =>
      (!level || p.assessment.level === level) &&
      (!source || p.source === source) &&
      (!facility || p.facility === facility) &&
      (!term || [p.name, p.village, p.phone, p.externalId, p.facility].some(v => String(v || '').toLowerCase().includes(term)))
    )
    const sorters = {
      risk: (a, b) => ORDER[a.assessment.level] - ORDER[b.assessment.level] || b.assessment.score - a.assessment.score,
      name: (a, b) => a.name.localeCompare(b.name),
      recent: (a, b) => String(b.lastVisitDate || '').localeCompare(String(a.lastVisitDate || '')),
    }
    return list.sort(sorters[sort])
  }, [patients, q, level, source, facility, sort])

  if (!patients.length) return <><PageHead title="Patients" icon="users" /><NoData /></>

  return (
    <>
      <PageHead title="Patients" icon="users" sub={`${rows.length} of ${patients.length} women`}>
        <button className="btn" type="button" onClick={() => exportPatients(rows)}>⬇ Export</button>
        {canEnterData && <Link className="btn primary" to="/add/manual">+ Register woman</Link>}
      </PageHead>

      <div className="toolbar">
        <input type="search" placeholder="Search name, community, phone, ID…" aria-label="Search" value={q} onChange={e => { setQ(e.target.value); setLimit(PAGE) }} />
        <select aria-label="Risk level" value={level} onChange={e => setLevel(e.target.value)}>
          <option value="">All risk levels</option><option value="high">High risk</option><option value="moderate">Moderate risk</option><option value="normal">Normal</option>
        </select>
        <select aria-label="Facility" value={facility} onChange={e => setFacility(e.target.value)}>
          <option value="">All facilities</option>{facilities.map(f => <option key={f}>{f}</option>)}
        </select>
        <select aria-label="Source" value={source} onChange={e => setSource(e.target.value)}>
          <option value="">All sources</option>{Object.entries(SOURCE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select aria-label="Sort" value={sort} onChange={e => setSort(e.target.value)}>
          <option value="risk">Sort: highest risk</option><option value="recent">Sort: latest visit</option><option value="name">Sort: name</option>
        </select>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>Name</th><th>Risk</th><th className="num">Age</th><th className="num">GA (wks)</th><th className="num">Visits</th><th>Last visit</th><th>Facility / community</th><th>Source</th></tr>
          </thead>
          <tbody>
            {rows.slice(0, limit).map(p => (
              <tr key={p.id} className="click" tabIndex={0} onClick={() => navigate(`/patients/${p.id}`)} onKeyDown={e => e.key === 'Enter' && navigate(`/patients/${p.id}`)}>
                <td><div className="who"><Avatar name={p.name} level={p.assessment.level} /><div><b>{p.name}</b>{p.externalId && <div className="faint">{p.externalId}</div>}</div></div></td>
                <td><RiskBadge level={p.assessment.level} score={p.assessment.score} /></td>
                <td className="num">{p.age ?? '—'}</td>
                <td className="num">{p.gestationalAge ?? '—'}</td>
                <td className="num">{p.totalVisits}</td>
                <td>{fmtDate(p.lastVisitDate)}</td>
                <td>{p.facility || '—'}<div className="faint">{p.village}</div></td>
                <td><SourceBadge source={p.source} /></td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={8} className="muted" style={{ textAlign: 'center', padding: 24 }}>No women match these filters.</td></tr>}
          </tbody>
        </table>
      </div>
      {rows.length > limit && (
        <div style={{ textAlign: 'center', marginTop: 12 }}>
          <button className="btn" type="button" onClick={() => setLimit(l => l + PAGE)}>Show more ({rows.length - limit} remaining)</button>
        </div>
      )}
    </>
  )
}
