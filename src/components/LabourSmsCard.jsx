// "Notify standby team": sends the labour findings and plan by SMS to the district's five standby
// officers (DDHS, DPHN and three experienced midwives) when the midwife needs help.
import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { useData } from '../DataContext.jsx'
import { useAuth } from '../AuthContext.jsx'
import { useLabour } from '../LabourContext.jsx'
import { ROLE_TITLES, labourCase, labourRef, smsApi } from '../lib/smsClient.js'
import { composeLabourAlert } from '../lib/smsMessages.js'
import { fmtDateTime } from '../lib/labourEngine.js'
import { HIco } from './ui.jsx'
import { Icon } from '../components/art.jsx'

export default function LabourSmsCard({ record }) {
  const { smsStatus, notify } = useData()
  const { user } = useAuth()
  const { updateLabour } = useLabour()
  const [open, setOpen] = useState(false)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const sms = record.sms || {}
  const level = record.assessment?.level
  const closed = record.status === 'delivered' || record.status === 'referred'

  function toggle() {
    if (!open) setMessage(composeLabourAlert(labourCase(record, user), smsStatus?.settings?.signature))
    setOpen(o => !o)
  }

  async function send() {
    setBusy(true)
    try {
      const r = await smsApi('/labour-notify', { method: 'POST', body: { case: labourCase(record, user), message } })
      if (!r.ok) { notify(r.error || 'SMS not sent.', 'error'); return }
      const names = r.officers.map(o => o.name || ROLE_TITLES[o.role] || o.role).join(', ')
      updateLabour(record.id, rec => ({ ...rec, sms: { alertedAt: r.at, count: (rec.sms?.count || 0) + 1, lastOutcome: r.outcome, officers: r.officers } }))
      notify(`📲 Standby team alerted (${r.officers.length}): ${names}${r.outcome === 'simulated' ? ' (simulation — not actually sent)' : ''}.`)
      setOpen(false)
    } catch (err) {
      notify(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const tone = level === 'danger' ? 'var(--high)' : level === 'alert' ? 'var(--moderate)' : 'var(--border)'
  return (
    <div className="card lab-sms" style={{ marginBottom: 16, borderLeft: `4px solid ${tone}` }}>
      <div className="card-head">
        <div>
          <h2><HIco n="message" />Standby team</h2>
          <p>
            Case <b>{labourRef(record)}</b> · {record.facility || 'no facility'} · {record.district || 'no district'}.
            {sms.alertedAt
              ? <> Alerted <b>{sms.count || 1}×</b>, last {fmtDateTime(sms.alertedAt)} to {sms.officers?.length || 5} officer{(sms.officers?.length || 5) === 1 ? '' : 's'}{sms.lastOutcome === 'simulated' ? ' (simulation)' : ''}.</>
              : <> Sends the findings and plan to the DDHS, DPHN and three experienced midwives of {record.district || 'the district'} so they can call or come to help.</>}
          </p>
        </div>
        <div className="actions">
          <button className={`btn small ${level === 'danger' ? 'danger' : 'primary'}`} type="button" onClick={toggle} disabled={!record.district || closed}>
            <Icon name="message" size={15} /> {sms.alertedAt ? 'Notify standby team again' : 'Notify standby team'}
          </button>
        </div>
      </div>
      {!record.district && <p className="muted">Add the district under <b>Admission</b> to send SMS alerts.</p>}
      {open && (
        <div>
          <label className="faint" htmlFor="lab-sms-msg">Message to the {record.district} standby team ({message.length} characters, about {Math.max(1, Math.ceil(message.length / 153))} SMS; no woman's name or phone)</label>
          <textarea id="lab-sms-msg" value={message} onChange={e => setMessage(e.target.value)} maxLength={480} style={{ marginTop: 6, minHeight: 110 }} />
          <div className="form-foot" style={{ marginTop: 10 }}>
            {smsStatus?.mode !== 'live' && <span className="faint">Simulation mode: the message is logged, not sent. Set up LetsFish under SMS alerts.</span>}
            {user?.role === 'superadmin' && <Link className="btn small ghost" to="/sms">Officers &amp; settings</Link>}
            <button className="btn small" type="button" onClick={() => setOpen(false)}>Cancel</button>
            <button className="btn small primary" type="button" onClick={send} disabled={busy || !message.trim()}>{busy ? 'Sending…' : 'Send SMS to standby team'}</button>
          </div>
        </div>
      )}
    </div>
  )
}
