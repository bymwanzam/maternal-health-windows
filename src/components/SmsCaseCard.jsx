import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useData } from '../DataContext.jsx'
import { useAuth } from '../AuthContext.jsx'
import { caseFromPatient, caseRef, smsApi } from '../lib/smsClient.js'
import { composeAlert } from '../lib/smsMessages.js'
import { fmtDate, HIco } from './ui.jsx'

/** SMS follow-up panel on a patient's page: alert the district's DDHS and DPHN, record feedback. */
export default function SmsCaseCard({ patient }) {
  const { sendCaseSms, recordSmsFeedback, smsStatus, notify } = useData()
  const { user } = useAuth()
  const [server, setServer] = useState(null)
  const [mode, setMode] = useState(null) // 'send' | 'feedback'
  const [message, setMessage] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const high = patient.assessment.level === 'high'
  const sms = patient.sms || {}

  useEffect(() => {
    smsApi(`/cases/${encodeURIComponent(patient.id)}`).then(setServer).catch(() => setServer(null))
  }, [patient.id, sms.alertedAt, sms.feedbackAt])

  const alertedAt = server?.alertedAt || sms.alertedAt
  const feedbackAt = server?.feedbackAt || sms.feedbackAt
  const feedback = server?.feedback || sms.feedback

  function openSend() {
    setMessage(composeAlert(caseFromPatient(patient), smsStatus?.settings?.signature))
    setMode(mode === 'send' ? null : 'send')
  }

  async function send() {
    setBusy(true)
    try { await sendCaseSms([patient.id], { message }); setMode(null) } catch (err) { notify(err.message, 'error') } finally { setBusy(false) }
  }

  async function saveFeedback(e) {
    e.preventDefault()
    if (!note.trim()) return
    setBusy(true)
    try {
      const r = await recordSmsFeedback(patient.id, note.trim())
      notify(`Feedback recorded${r.cancelled ? '; the pending reminder was cancelled' : ''}.`)
      setMode(null); setNote('')
    } catch (err) { notify(err.message, 'error') } finally { setBusy(false) }
  }

  if (!high && !alertedAt) return null
  return (
    <div className="card" style={{ marginBottom: 14, borderLeft: `4px solid ${feedbackAt ? 'var(--normal)' : alertedAt ? 'var(--moderate)' : 'var(--high)'}` }}>
      <div className="card-head">
        <div>
          <h2><HIco n="message" />District follow-up</h2>
          <p>
            Case <b>{caseRef(patient)}</b> · {patient.facility || 'no facility'}{patient.subdistrict ? `, ${patient.subdistrict} sub-district` : ''} · {patient.district || 'no district'}
          </p>
        </div>
        <div className="actions">
          <button className="btn small primary" type="button" onClick={openSend} disabled={!patient.district}>{alertedAt ? 'Resend to DDHS & DPHN' : 'Notify DDHS & DPHN'}</button>
          {alertedAt && !feedbackAt && <button className="btn small" type="button" onClick={() => setMode(mode === 'feedback' ? null : 'feedback')}>Record feedback</button>}
        </div>
      </div>
      <ul className="list-plain">
        <li>{alertedAt ? <>✅ DDHS and DPHN alerted on <b>{fmtDate(alertedAt)}</b>{smsStatus?.mode === 'simulation' ? ' (simulation)' : ''}</> : <>⏳ Officers not yet alerted{smsStatus?.settings?.autoEnabled ? '' : ' — automatic alerts are off'}</>}</li>
        {alertedAt && <li>{feedbackAt ? <>💬 Feedback received {fmtDate(feedbackAt)}: <i>{feedback}</i></> : <>⏰ Waiting for feedback from the facility and sub-district — a reminder will go to both officers if none is recorded.</>}</li>}
        {!patient.district && <li className="muted">Add the district (Edit details) to send SMS alerts.</li>}
      </ul>
      {mode === 'send' && (
        <div style={{ marginTop: 12 }}>
          <label className="faint" htmlFor="sms-msg">Message to the {patient.district} DDHS and DPHN ({message.length} characters; no patient name or phone)</label>
          <textarea id="sms-msg" value={message} onChange={e => setMessage(e.target.value)} maxLength={459} style={{ marginTop: 6 }} />
          <div className="form-foot" style={{ marginTop: 10 }}>
            {user?.role === 'superadmin' && <Link className="btn small ghost" to="/sms">Officers & settings</Link>}
            <button className="btn small" type="button" onClick={() => setMode(null)}>Cancel</button>
            <button className="btn small primary" type="button" onClick={send} disabled={busy || !message.trim()}>{busy ? 'Sending…' : 'Send SMS'}</button>
          </div>
        </div>
      )}
      {mode === 'feedback' && (
        <form onSubmit={saveFeedback} style={{ marginTop: 12 }}>
          <label className="faint" htmlFor="sms-fb">Feedback from the facility / sub-district</label>
          <textarea id="sms-fb" value={note} onChange={e => setNote(e.target.value)} maxLength={500} placeholder="e.g. Woman seen at Bongo Hospital on 7 Nov, BP controlled, referred to regional hospital." style={{ marginTop: 6 }} />
          <div className="form-foot" style={{ marginTop: 10 }}>
            <button className="btn small" type="button" onClick={() => setMode(null)}>Cancel</button>
            <button className="btn small primary" type="submit" disabled={busy || !note.trim()}>Save feedback</button>
          </div>
        </form>
      )}
    </div>
  )
}
