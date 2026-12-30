import React, { useCallback, useEffect, useState } from 'react'
import { useData } from '../DataContext.jsx'
import { useAuth } from '../AuthContext.jsx'
import { Field, PageHead, fmtDate, HIco } from '../components/ui.jsx'
import { useLocations } from '../lib/mapData.js'
import { REGION_ROLES, ROLE_TITLES, getPin, setPinMemory, smsApi } from '../lib/smsClient.js'
import { DEFAULT_REGION } from '../lib/orgUnits.js'
import { normalizeGhanaPhone } from '../lib/smsMessages.js'

const when = iso => (iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—')
const OUTCOME = {
  accepted: ['Accepted by LetsFish', 'ok'], simulated: ['Simulated (not sent)', 'info'], failed: ['Failed', 'error'], blocked: ['Blocked by daily limit', 'warn'],
}

function Status({ st }) {
  if (!st) return <div className="alert error">The SMS service is not reachable. Check your connection and try again; while developing, start the server with npm run dev.</div>
  return st.mode === 'live' ? (
    <div className="alert ok">
      <b>Live.</b> Messages are sent through LetsFish as sender <b>{st.senderId}</b>. {st.sentToday} of {st.dailyLimit} SMS used today
      {st.settings.autoEnabled ? ' · automatic alerts ON' : ' · automatic alerts OFF'}.
    </div>
  ) : (
    <div className="alert warn">
      <b>Simulation mode</b> — nothing is sent yet. Missing: {st.missing.join(', ')}. Every message that would be sent is still written to the activity log below,
      so you can check the wording and recipients. Enter your LetsFish App ID, App Secret and Sender ID to go live.
    </div>
  )
}

export default function SmsAlerts() {
  const { notify, refreshSms, smsStatus: st } = useData()
  const { user } = useAuth()
  const { locations } = useLocations(user?.region)
  const districts = (locations?.districts ?? []).map(d => d.name)
  const regionName = locations?.region || user?.region || DEFAULT_REGION
  const regionKey = `region:${regionName}`
  const [unlocked, setUnlocked] = useState(false)
  const [pinInput, setPinInput] = useState('')
  const [busy, setBusy] = useState('')

  const [cred, setCred] = useState({ appId: '', appSecret: '', senderId: '', webhookUrl: '', newPin: '', newPin2: '' })
  const [credMsg, setCredMsg] = useState(null)
  const [settings, setSettings] = useState(null)
  const [officers, setOfficers] = useState({})
  const [offErrors, setOffErrors] = useState([])
  const [activity, setActivity] = useState(null)
  const [testPhone, setTestPhone] = useState('')
  const [pinChange, setPinChange] = useState({ current: '', next: '' })

  const loadAdmin = useCallback(async () => {
    const [o, a] = await Promise.all([smsApi('/officers', { admin: true }), smsApi('/log?limit=100', { admin: true })])
    setOfficers(o || {})
    setActivity(a)
  }, [])

  useEffect(() => {
    if (!st) return
    setSettings(s => s || st.settings)
    setCred(c => ({ ...c, appId: c.appId || st.credentials.appId || '', senderId: c.senderId || st.credentials.senderId || '' }))
    // already unlocked in this browser tab?
    if (st.pinSet && getPin() && !unlocked) {
      smsApi('/pin/check', { method: 'POST', body: { pin: getPin() } }).then(() => setUnlocked(true)).catch(() => setPinMemory(''))
    }
  }, [st]) // eslint-disable-line react-hooks/exhaustive-deps

  const canAdmin = unlocked || (st && !st.pinSet)
  useEffect(() => { if (canAdmin) loadAdmin().catch(err => notify(err.message, 'error')) }, [canAdmin, loadAdmin, notify])

  const run = async (key, fn) => {
    setBusy(key)
    try { await fn() } catch (err) { notify(err.message, 'error') } finally { setBusy('') }
  }

  async function unlock(e) {
    e.preventDefault()
    await run('unlock', async () => {
      await smsApi('/pin/check', { method: 'POST', body: { pin: pinInput } })
      setPinMemory(pinInput)
      setUnlocked(true)
      setPinInput('')
    })
  }

  async function saveCredentials(e) {
    e.preventDefault()
    setCredMsg(null)
    if (!st.pinSet) {
      if (!/^\d{4,8}$/.test(cred.newPin)) return setCredMsg({ tone: 'error', text: 'Create an admin PIN of 4 to 8 digits.' })
      if (cred.newPin !== cred.newPin2) return setCredMsg({ tone: 'error', text: 'The two PINs do not match.' })
    }
    await run('cred', async () => {
      const r = await smsApi('/credentials', { method: 'PUT', admin: true, body: { appId: cred.appId, appSecret: cred.appSecret, senderId: cred.senderId, webhookUrl: cred.webhookUrl, newPin: st.pinSet ? undefined : cred.newPin } })
      if (!r.ok) return setCredMsg({ tone: 'error', text: r.errors.join(' ') })
      if (!st.pinSet) { setPinMemory(cred.newPin); setUnlocked(true) }
      setCred(c => ({ ...c, appSecret: '', newPin: '', newPin2: '' }))
      setCredMsg({ tone: 'ok', text: 'Saved on the server. Use "Check credentials" to confirm LetsFish accepts them.' })
      await refreshSms()
    })
  }

  const verify = () => run('verify', async () => {
    const r = await smsApi('/credentials/verify', { method: 'POST', admin: true })
    setCredMsg(r.ok ? { tone: 'ok', text: r.message } : { tone: 'error', text: r.error })
  })

  const clearCredentials = () => {
    if (!window.confirm('Remove the saved LetsFish credentials from the server? SMS will go back to simulation mode.')) return
    run('clear', async () => {
      await smsApi('/credentials', { method: 'PUT', admin: true, body: { clear: true } })
      setCred(c => ({ ...c, appId: '', appSecret: '', senderId: '' }))
      setCredMsg({ tone: 'ok', text: 'Credentials removed.' })
      await refreshSms()
    })
  }

  const saveSettings = e => {
    e.preventDefault()
    run('settings', async () => {
      const s = await smsApi('/settings', { method: 'PUT', admin: true, body: settings })
      setSettings(s)
      await refreshSms()
      notify('SMS settings saved.')
    })
  }

  const setOfficer = (d, role, k) => e => setOfficers(o => ({ ...o, [d]: { ...(o[d] || {}), [role]: { ...((o[d] || {})[role] || {}), [k]: e.target.value } } }))
  const saveOfficers = e => {
    e.preventDefault()
    run('officers', async () => {
      const r = await smsApi('/officers', { method: 'PUT', admin: true, body: { officers } })
      if (!r.ok) { setOffErrors(r.errors); notify('Some phone numbers are not valid.', 'error'); return }
      setOffErrors([])
      setOfficers(r.officers)
      notify('Officer directory saved.')
    })
  }

  const sendTest = e => {
    e.preventDefault()
    run('test', async () => {
      const r = await smsApi('/test', { method: 'POST', admin: true, body: { phone: testPhone } })
      notify(r.ok ? (r.outcome === 'simulated' ? 'Test logged (simulation mode — not sent).' : 'Test SMS accepted by LetsFish.') : r.error, r.ok ? 'success' : 'error')
      await loadAdmin()
    })
  }

  const changePin = e => {
    e.preventDefault()
    run('pin', async () => {
      const r = await smsApi('/pin', { method: 'POST', body: { currentPin: pinChange.current, newPin: pinChange.next } })
      if (!r.ok) return notify(r.error, 'error')
      setPinMemory(pinChange.next)
      setPinChange({ current: '', next: '' })
      notify('Admin PIN changed.')
    })
  }

  const complete = districts.filter(d => normalizeGhanaPhone(officers[d]?.ddhs?.phone) && normalizeGhanaPhone(officers[d]?.dphn?.phone)).length
  const pending = activity?.queue?.filter(q => q.status === 'pending') ?? []
  const caseRefOf = id => activity?.cases?.[id]?.ref || id

  return (
    <>
      <PageHead title="SMS alerts" icon="message" sub="High-risk case alerts and follow-up reminders to each district's DDHS and DPHN, sent through LetsFish" />
      <div className="stack">
        <Status st={st} />

        {st && st.pinSet && !unlocked && (
          <form className="card" onSubmit={unlock}>
            <div className="card-head"><div><h2><HIco n="lock" />Admin access</h2><p>Enter the admin PIN to change credentials, officers and settings.</p></div></div>
            <div className="actions">
              <input type="password" inputMode="numeric" autoComplete="off" placeholder="Admin PIN" value={pinInput} onChange={e => setPinInput(e.target.value)} style={{ maxWidth: 200 }} aria-label="Admin PIN" />
              <button className="btn primary" type="submit" disabled={busy === 'unlock'}>Unlock</button>
            </div>
          </form>
        )}

        {st && (!st.pinSet || unlocked) && (
          <>
            <form className="card" onSubmit={saveCredentials} noValidate>
              <div className="card-head">
                <div><h2><HIco n="key" />LetsFish credentials</h2><p>From your Fish Africa dashboard: Settings › Applications › Default App. Stored on the website server only — never in this browser.</p></div>
              </div>
              <div className="form-grid">
                <Field label="App ID" required><input value={cred.appId} onChange={e => setCred({ ...cred, appId: e.target.value })} autoComplete="off" spellCheck="false" /></Field>
                <Field label="App Secret" required hint={st.credentials.appSecretMasked ? `Saved: ${st.credentials.appSecretMasked} — leave blank to keep it` : 'Shown only while typing'}>
                  <input type="password" value={cred.appSecret} onChange={e => setCred({ ...cred, appSecret: e.target.value })} autoComplete="new-password" placeholder={st.credentials.appSecretMasked || ''} />
                </Field>
                <Field label="Sender ID" required hint="Up to 11 characters, as registered with LetsFish (e.g. GHS-UER)">
                  <input value={cred.senderId} maxLength={11} onChange={e => setCred({ ...cred, senderId: e.target.value })} />
                </Field>
                <Field label="Delivery webhook URL" hint="Optional. LetsFish posts delivery reports here."><input type="url" value={cred.webhookUrl} onChange={e => setCred({ ...cred, webhookUrl: e.target.value })} /></Field>
              </div>
              {!st.pinSet && (
                <>
                  <div className="section-title">Create an admin PIN</div>
                  <p className="faint" style={{ marginBottom: 10 }}>The PIN protects these settings so that only the regional team can change credentials, officers or send test messages.</p>
                  <div className="form-grid">
                    <Field label="New admin PIN" required hint="4 to 8 digits"><input type="password" inputMode="numeric" value={cred.newPin} onChange={e => setCred({ ...cred, newPin: e.target.value })} autoComplete="new-password" /></Field>
                    <Field label="Repeat PIN" required><input type="password" inputMode="numeric" value={cred.newPin2} onChange={e => setCred({ ...cred, newPin2: e.target.value })} autoComplete="new-password" /></Field>
                  </div>
                </>
              )}
              {credMsg && <div className={`alert ${credMsg.tone}`} style={{ marginTop: 12 }}>{credMsg.text}</div>}
              <div className="form-foot">
                {st.credentials.source === 'settings' && <button className="btn danger" type="button" onClick={clearCredentials} disabled={!!busy}>Remove</button>}
                <button className="btn" type="button" onClick={verify} disabled={!!busy || !st.credentials.appId}>{busy === 'verify' ? 'Checking…' : 'Check credentials'}</button>
                <button className="btn primary" type="submit" disabled={!!busy}>{busy === 'cred' ? 'Saving…' : 'Save credentials'}</button>
              </div>
            </form>

            {settings && (
              <form className="card" onSubmit={saveSettings}>
                <div className="card-head"><div><h2><HIco n="sliders" />How alerts are sent</h2><p>Each high-risk case goes to the district's DDHS and DPHN once, followed by a reminder until feedback is recorded.</p></div></div>
                <div className="checks" style={{ marginBottom: 14 }}>
                  <label className="check"><input type="checkbox" checked={settings.autoEnabled} onChange={e => setSettings({ ...settings, autoEnabled: e.target.checked })} /> Send automatically when a woman becomes high risk</label>
                  <label className="check"><input type="checkbox" checked={settings.reminderEnabled} onChange={e => setSettings({ ...settings, reminderEnabled: e.target.checked })} /> Send a follow-up reminder</label>
                  <label className="check"><input type="checkbox" checked={settings.includeImports} onChange={e => setSettings({ ...settings, includeImports: e.target.checked })} /> Excel imports: one summary SMS per district</label>
                  <label className="check"><input type="checkbox" checked={settings.mdrEnabled !== false} onChange={e => setSettings({ ...settings, mdrEnabled: e.target.checked })} /> Maternal death follow-up: remind the facility and district monthly and the region quarterly</label>
                </div>
                <div className="form-grid">
                  <Field label="Reminder after">
                    <select value={settings.reminderHours} onChange={e => setSettings({ ...settings, reminderHours: Number(e.target.value) })} disabled={!settings.reminderEnabled}>
                      {[24, 48, 72, 120, 168, 336].map(h => <option key={h} value={h}>{h / 24} day{h === 24 ? '' : 's'}</option>)}
                    </select>
                  </Field>
                  <Field label="Message signature" hint="Added to the end of every SMS"><input value={settings.signature} maxLength={20} onChange={e => setSettings({ ...settings, signature: e.target.value })} /></Field>
                </div>
                <div className="form-foot"><button className="btn primary" type="submit" disabled={!!busy}>Save settings</button></div>
              </form>
            )}

            <form className="card" onSubmit={saveOfficers} noValidate>
              <div className="card-head">
                <div><h2><HIco n="users" />District officers</h2><p>The {ROLE_TITLES.ddhs} and the {ROLE_TITLES.dphn} of each district. {complete} of {districts.length} districts complete.</p></div>
              </div>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>District</th><th>DDHS name</th><th>DDHS phone</th><th>DPHN name</th><th>DPHN phone</th></tr></thead>
                  <tbody>
                    {districts.map(d => {
                      const o = officers[d] || {}
                      const bad = role => o[role]?.phone && !normalizeGhanaPhone(o[role].phone)
                      return (
                        <tr key={d}>
                          <td><b>{d}</b></td>
                          <td><input value={o.ddhs?.name || ''} onChange={setOfficer(d, 'ddhs', 'name')} aria-label={`${d} DDHS name`} /></td>
                          <td><input type="tel" value={o.ddhs?.phone || ''} onChange={setOfficer(d, 'ddhs', 'phone')} aria-label={`${d} DDHS phone`} style={bad('ddhs') ? { borderColor: 'var(--high)' } : undefined} placeholder="024…" /></td>
                          <td><input value={o.dphn?.name || ''} onChange={setOfficer(d, 'dphn', 'name')} aria-label={`${d} DPHN name`} /></td>
                          <td><input type="tel" value={o.dphn?.phone || ''} onChange={setOfficer(d, 'dphn', 'phone')} aria-label={`${d} DPHN phone`} style={bad('dphn') ? { borderColor: 'var(--high)' } : undefined} placeholder="020…" /></td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              <h3 style={{ margin: '18px 0 6px' }}>Regional health directorate: {regionName}</h3>
              <p className="faint" style={{ marginBottom: 10 }}>
                Maternal death follow-up. Every quarter, these four officers get an SMS about each case whose recommendations are not all implemented, whether or not they were reviewed.
                The district's DDHS and DPHN, and the phone numbers on the facility's own user accounts, are reminded monthly when they have not reviewed the case in the month.
              </p>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Officer</th><th>Name</th><th>Phone</th></tr></thead>
                  <tbody>
                    {REGION_ROLES.map(role => {
                      const o = officers[regionKey] || {}
                      const bad = o[role]?.phone && !normalizeGhanaPhone(o[role].phone)
                      return (
                        <tr key={role}>
                          <td><b>{ROLE_TITLES[role]}</b></td>
                          <td><input value={o[role]?.name || ''} onChange={setOfficer(regionKey, role, 'name')} aria-label={`${ROLE_TITLES[role]} name`} /></td>
                          <td><input type="tel" value={o[role]?.phone || ''} onChange={setOfficer(regionKey, role, 'phone')} aria-label={`${ROLE_TITLES[role]} phone`} style={bad ? { borderColor: 'var(--high)' } : undefined} placeholder="024…" /></td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              <h3 style={{ margin: '18px 0 6px' }}>Standby team for labour alerts</h3>
              <p className="faint" style={{ marginBottom: 10 }}>Three experienced midwives per district who, with the DDHS and DPHN, receive the findings when a midwife asks for help during labour monitoring.</p>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>District</th><th>Midwife 1</th><th>Phone</th><th>Midwife 2</th><th>Phone</th><th>Midwife 3</th><th>Phone</th></tr></thead>
                  <tbody>
                    {districts.map(d => {
                      const o = officers[d] || {}
                      const bad = role => o[role]?.phone && !normalizeGhanaPhone(o[role].phone)
                      return (
                        <tr key={d}>
                          <td><b>{d}</b></td>
                          {['mw1', 'mw2', 'mw3'].map(role => (
                            <React.Fragment key={role}>
                              <td><input value={o[role]?.name || ''} onChange={setOfficer(d, role, 'name')} aria-label={`${d} ${ROLE_TITLES[role]} name`} /></td>
                              <td><input type="tel" value={o[role]?.phone || ''} onChange={setOfficer(d, role, 'phone')} aria-label={`${d} ${ROLE_TITLES[role]} phone`} style={bad(role) ? { borderColor: 'var(--high)' } : undefined} placeholder="024…" /></td>
                            </React.Fragment>
                          ))}
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              {offErrors.length > 0 && <div className="alert error" style={{ marginTop: 12 }}><ul>{offErrors.map(e => <li key={e}>{e}</li>)}</ul></div>}
              <div className="form-foot"><button className="btn primary" type="submit" disabled={!!busy}>{busy === 'officers' ? 'Saving…' : 'Save officers'}</button></div>
            </form>

            <div className="grid grid-2">
              <form className="card" onSubmit={sendTest}>
                <div className="card-head"><div><h2><HIco n="flask" />Test SMS</h2><p>Sends one short test message.</p></div></div>
                <div className="actions">
                  <input type="tel" placeholder="Phone, e.g. 0241234567" value={testPhone} onChange={e => setTestPhone(e.target.value)} style={{ maxWidth: 240 }} aria-label="Test phone number" />
                  <button className="btn" type="submit" disabled={!!busy || !testPhone}>Send test</button>
                </div>
              </form>
              {st.pinSet && (
                <form className="card" onSubmit={changePin}>
                  <div className="card-head"><div><h2><HIco n="lock" />Change admin PIN</h2></div></div>
                  <div className="actions">
                    <input type="password" inputMode="numeric" placeholder="Current PIN" value={pinChange.current} onChange={e => setPinChange({ ...pinChange, current: e.target.value })} style={{ maxWidth: 150 }} aria-label="Current PIN" />
                    <input type="password" inputMode="numeric" placeholder="New PIN" value={pinChange.next} onChange={e => setPinChange({ ...pinChange, next: e.target.value })} style={{ maxWidth: 150 }} aria-label="New PIN" />
                    <button className="btn" type="submit" disabled={!!busy || !pinChange.current || !pinChange.next}>Change</button>
                  </div>
                </form>
              )}
            </div>

            <div className="card">
              <div className="card-head">
                <div><h2><HIco n="clock" tone="warn" />Follow-up reminders due</h2><p>Cancelled automatically when feedback is recorded on the patient's page.</p></div>
                <button className="btn small" type="button" onClick={() => run('reload', loadAdmin)}>Refresh</button>
              </div>
              {pending.length ? (
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Case</th><th>District</th><th>Due</th><th>Message</th><th /></tr></thead>
                    <tbody>{pending.map(q => (
                      <tr key={q.id}>
                        <td><b>{caseRefOf(q.caseId)}</b></td><td>{q.district}</td><td>{when(q.dueAt)}</td><td style={{ maxWidth: 420 }}>{q.message}</td>
                        <td><button className="btn small" type="button" onClick={() => run('cancel', async () => { await smsApi(`/reminders/${q.id}/cancel`, { method: 'POST', admin: true }); await loadAdmin() })}>Cancel</button></td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              ) : <p className="muted">No reminders waiting.</p>}
            </div>

            <div className="card">
              <div className="card-head"><div><h2><HIco n="list" />Activity log</h2><p>Latest messages, newest first.</p></div></div>
              {activity?.log?.length ? (
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Time</th><th>Type</th><th>District</th><th>To</th><th>Outcome</th><th>Message</th><th /></tr></thead>
                    <tbody>{activity.log.map(e => {
                      const [label, tone] = OUTCOME[e.outcome] || [e.outcome, 'info']
                      return (
                        <tr key={e.id}>
                          <td>{when(e.at)}</td>
                          <td>{e.kind === 'mdr-reminder' ? 'maternal death follow-up' : e.kind}{e.trigger === 'auto' ? ' · auto' : ''}</td>
                          <td>{e.district || '—'}</td>
                          <td className="num">{e.recipients.length}</td>
                          <td><span className={`badge ${tone === 'ok' ? '' : 'src'}`} style={tone === 'error' ? { background: 'var(--high-soft)', color: '#8f1d1d' } : tone === 'ok' ? { background: 'var(--normal-soft)', color: '#14532d' } : undefined}>{label}</span>
                            {e.error && <div className="faint" style={{ color: 'var(--high)' }}>{e.error}</div>}
                            {e.results?.some(r => r.reference) && <div className="faint">{e.results.map(r => r.status).join(', ')}</div>}</td>
                          <td style={{ maxWidth: 380 }}>{e.message}</td>
                          <td>{e.mode === 'live' && e.results?.some(r => r.reference) && (
                            <button className="btn small ghost" type="button" title="Refresh delivery status" onClick={() => run('refresh', async () => { await smsApi(`/refresh/${e.id}`, { method: 'POST', admin: true }); await loadAdmin() })}>↻</button>
                          )}</td>
                        </tr>
                      )
                    })}</tbody>
                  </table>
                </div>
              ) : <p className="muted">No messages yet.</p>}
            </div>
          </>
        )}
        <p className="faint">
          Messages contain the case reference, facility, sub-district, district, risk score and main risk factors — never the woman's name or phone number.
          Last checked {fmtDate(new Date().toISOString())}.
        </p>
      </div>
    </>
  )
}
