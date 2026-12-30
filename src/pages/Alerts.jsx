import React, { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useData } from '../DataContext.jsx'
import { exportPatients } from '../lib/excel.js'
import { Avatar, Empty, NoData, PageHead, RiskBadge, fmtDate } from '../components/ui.jsx'

export default function Alerts() {
  const { patients, sendCaseSms, notify } = useData()
  const [level, setLevel] = useState('all')
  const [sending, setSending] = useState(null)
  const notAlerted = useMemo(() => patients.filter(p => p.assessment.level === 'high' && !p.sms?.alertedAt && p.district), [patients])
  async function sendSms(ids, key) {
    setSending(key)
    try { await sendCaseSms(ids, { force: false }) } catch (err) { notify(err.message, 'error') } finally { setSending(null) }
  }

  const alerts = useMemo(() => patients
    .filter(p => p.assessment.level !== 'normal' && (level === 'all' || p.assessment.level === level))
    .sort((a, b) => b.assessment.score - a.assessment.score), [patients, level])
  const counts = useMemo(() => ({
    high: patients.filter(p => p.assessment.level === 'high').length,
    moderate: patients.filter(p => p.assessment.level === 'moderate').length,
  }), [patients])

  if (!patients.length) return <><PageHead title="Risk alerts" icon="bell" /><NoData /></>

  return (
    <>
      <PageHead title="Risk alerts" icon="bell" sub="Women who need urgent attention or closer follow-up">
        {notAlerted.length > 0 && (
          <button className="btn primary" type="button" disabled={!!sending} onClick={() => {
            if (window.confirm(`Send SMS alerts to the DDHS and DPHN for ${notAlerted.length} high-risk case${notAlerted.length === 1 ? '' : 's'} not yet alerted? (2 SMS per case)`)) sendSms(notAlerted.slice(0, 50).map(p => p.id), 'all')
          }}>{sending === 'all' ? 'Sending…' : `📲 Notify officers (${notAlerted.length} not yet alerted)`}</button>
        )}
        <button className="btn" type="button" onClick={() => exportPatients(alerts, 'anc-risk-alerts.xlsx')} disabled={!alerts.length}>⬇ Export list</button>
      </PageHead>
      <div className="tabs" role="tablist">
        {[['all', `All (${counts.high + counts.moderate})`], ['high', `High risk (${counts.high})`], ['moderate', `Moderate (${counts.moderate})`]].map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={level === k} className={level === k ? 'on' : ''} onClick={() => setLevel(k)}>{label}</button>
        ))}
      </div>

      {!alerts.length ? <div className="card"><Empty icon="check" title="No alerts">No women at this risk level.</Empty></div> : (
        <div className="stack">
          {alerts.map(p => {
            const a = p.assessment
            return (
              <div className="card alert-card" key={p.id} style={{ '--tone': a.level === 'high' ? 'var(--high)' : 'var(--moderate)' }}>
                <div className="card-head" style={{ alignItems: 'flex-start', marginBottom: 10 }}>
                  <div className="who">
                    <Avatar name={p.name} level={a.level} />
                    <div>
                    <h2><Link to={`/patients/${p.id}`} style={{ color: 'inherit', textDecoration: 'none' }}>{p.name}</Link></h2>
                    <p className="faint">
                      Age {p.age ?? '—'} · GA {p.gestationalAge ?? '—'} wks · {p.totalVisits} visit{p.totalVisits === 1 ? '' : 's'} · last {fmtDate(p.lastVisitDate)}
                      {p.facility && ` · ${p.facility}`}{p.phone && ` · ☎ ${p.phone}`}
                    </p>
                    </div>
                  </div>
                  <RiskBadge level={a.level} score={a.score} />
                </div>
                <div style={{ marginBottom: 8 }}>
                  {a.rules.map(r => <span key={r.id} className={`chip ${r.severity}`}>{r.message}</span>)}
                </div>
                {(p.diagnoses?.length > 0 || p.visits.some(v => v.diagnosis)) && (
                  <div className="action-box" style={{ marginBottom: 8 }}><span aria-hidden>🩺</span><span>
                    {p.diagnoses?.length > 0 && <><b style={{ color: 'var(--text)' }}>Suggested diagnosis:</b> {p.diagnoses.map(d => d.name).join('; ')}</>}
                    {p.visits.some(v => v.diagnosis) && <>{p.diagnoses?.length > 0 && <br />}<b style={{ color: 'var(--text)' }}>Recorded:</b> {[...p.visits].reverse().find(v => v.diagnosis).diagnosis}</>}
                  </span></div>
                )}
                <div className="action-box"><span aria-hidden>💡</span><span><b style={{ color: 'var(--text)' }}>Recommended action:</b> {a.recommendations[0]}</span></div>
                {a.level === 'high' && (
                  <div className="actions" style={{ marginTop: 10 }}>
                    {p.sms?.alertedAt
                      ? <span className="faint">📲 DDHS & DPHN alerted {fmtDate(p.sms.alertedAt)}{p.sms.feedbackAt ? ` · feedback received ${fmtDate(p.sms.feedbackAt)}` : ' · awaiting feedback'}</span>
                      : <button className="btn small" type="button" disabled={!!sending || !p.district} onClick={() => sendSms([p.id], p.id)} title={p.district ? '' : 'No district recorded'}>{sending === p.id ? 'Sending…' : `📲 Notify ${p.district || 'district'} DDHS & DPHN`}</button>}
                    <Link className="btn small ghost" to={`/patients/${p.id}`}>Open case →</Link>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </>
  )
}
