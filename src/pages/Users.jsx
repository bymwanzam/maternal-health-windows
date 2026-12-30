import React, { useCallback, useEffect, useState } from 'react'
import { useAuth, ROLE_LABELS, scopeLabel } from '../AuthContext.jsx'
import { useData } from '../DataContext.jsx'
import { api } from '../lib/api.js'
import { useLocations } from '../lib/mapData.js'
import { REGIONS } from '../lib/orgUnits.js'
import { Field, PageHead, fmtDate } from '../components/ui.jsx'

const same = (a, b) => String(a || '').toLowerCase().replace(/[^a-z0-9]/g, '') === String(b || '').toLowerCase().replace(/[^a-z0-9]/g, '')

/** A readable random password: 10 characters, letters and digits, no look-alikes. */
function makePassword() {
  const letters = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ', digits = '23456789'
  const pick = (set, n) => Array.from(crypto.getRandomValues(new Uint32Array(n)), x => set[x % set.length]).join('')
  return pick(letters, 7) + pick(digits, 3)
}

const EMPTY = { username: '', name: '', phone: '', email: '', password: '', region: '', district: '', subdistrict: '', facility: '' }

function AreaFields({ role, actor, values, onChange, locations }) {
  const set = k => e => onChange({ ...values, [k]: e.target.value })
  if (role === 'region') {
    return (
      <Field label="Region" required hint="The region this admin manages">
        <select value={values.region} onChange={set('region')}>
          <option value="">— select region —</option>
          {REGIONS.map(r => <option key={r.id} value={r.name}>{r.name}</option>)}
        </select>
      </Field>
    )
  }
  if (role === 'district') {
    const districts = locations?.districts ?? []
    return (
      <Field label="District" required>
        {districts.length ? (
          <select value={values.district} onChange={set('district')}>
            <option value="">— Select district —</option>
            {districts.map(d => <option key={d.id || d.code} value={d.name}>{d.name}</option>)}
          </select>
        ) : <input value={values.district} onChange={set('district')} placeholder="District name" />}
      </Field>
    )
  }
  const district = locations?.districts.find(d => same(d.name, actor.district))
  const subs = district?.subs ?? []
  const sub = subs.find(s => s.name === values.subdistrict)
  return (
    <>
      <Field label="Sub-district" required>
        {subs.length ? (
          <select value={values.subdistrict} onChange={e => onChange({ ...values, subdistrict: e.target.value, facility: '' })}>
            <option value="">— Select sub-district —</option>
            {subs.map(s => <option key={s.id || s.code} value={s.name}>{s.name}</option>)}
          </select>
        ) : <input value={values.subdistrict} onChange={set('subdistrict')} />}
      </Field>
      <Field label="Health facility" required hint={subs.length && !values.subdistrict ? 'Select a sub-district first' : undefined}>
        {subs.length ? (
          <select value={values.facility} onChange={set('facility')} disabled={!sub}>
            <option value="">— Select health facility —</option>
            {(sub?.facilities ?? []).filter((f, i, all) => all.findIndex(x => x.name === f.name) === i).map(f => <option key={f.id || f.name} value={f.name}>{f.name}</option>)}
          </select>
        ) : <input value={values.facility} onChange={set('facility')} />}
      </Field>
    </>
  )
}

export default function Users() {
  const { user: actor, session } = useAuth()
  const { notify } = useData()
  const { locations } = useLocations(actor.region)
  const role = session.childRole
  const [users, setUsers] = useState(null)
  const [error, setError] = useState('')
  const [form, setForm] = useState(EMPTY)
  const [formErrors, setFormErrors] = useState([])
  const [busy, setBusy] = useState(false)
  const [created, setCreated] = useState(null)

  const load = useCallback(() => api('/auth-api/users').then(setUsers).catch(err => setError(err.message)), [])
  useEffect(() => { load() }, [load])

  const set = k => e => setForm(f => ({ ...f, [k]: e.target.value }))

  async function create(e) {
    e.preventDefault()
    setBusy(true)
    setFormErrors([])
    try {
      const r = await api('/auth-api/users', { method: 'POST', body: form })
      setCreated({ ...r.user, password: form.password })
      setForm(EMPTY)
      load()
    } catch (err) {
      setFormErrors(err.errors?.length ? err.errors : [err.message])
    } finally {
      setBusy(false)
    }
  }

  async function update(u, changes, message) {
    try {
      await api(`/auth-api/users/${encodeURIComponent(u.id)}`, { method: 'PATCH', body: changes })
      notify(message)
      load()
    } catch (err) {
      notify(err.message, 'error')
    }
  }

  function resetPassword(u) {
    const pw = window.prompt(`New password for ${u.name} (${u.username}).\nAt least 8 characters with letters and numbers. Give it to them in person or by phone.`, makePassword())
    if (pw == null) return
    update(u, { password: pw }, `Password for ${u.username} reset. They have been signed out everywhere.`)
  }

  const others = (users || []).filter(u => u.id !== actor.id)

  return (
    <>
      <PageHead title="User accounts" icon="lock"
        sub={role ? `You can create ${ROLE_LABELS[role].toLowerCase()} accounts for ${scopeLabel(actor)}, and disable or reset accounts below yours.` : 'Accounts in your area.'} />

      {role && (
        <form className="card" style={{ marginBottom: 14 }} onSubmit={create} noValidate>
          <div className="card-head"><div><h2>New {ROLE_LABELS[role].toLowerCase()}</h2><p>
            {role === 'region' && 'A regional admin creates district admins and approves deletion requests in the region.'}
            {role === 'district' && 'A district admin creates facility users in the district and sees all its records.'}
            {role === 'facility' && 'A facility user registers and edits the women of one health facility.'}
          </p></div></div>
          {formErrors.length > 0 && <div className="alert error" role="alert" style={{ marginBottom: 12 }}>{formErrors.length === 1 ? formErrors[0] : <ul>{formErrors.map(e => <li key={e}>{e}</li>)}</ul>}</div>}
          <div className="form-grid">
            <Field label="Full name" required><input value={form.name} onChange={set('name')} autoComplete="off" /></Field>
            <Field label="Username" required hint="3–32 letters, numbers, dots, dashes"><input value={form.username} onChange={set('username')} autoComplete="off" autoCapitalize="none" spellCheck={false} /></Field>
            <AreaFields role={role} actor={actor} values={form} onChange={setForm} locations={locations} />
            <Field label="Phone"><input type="tel" value={form.phone} onChange={set('phone')} /></Field>
            <Field label="Email"><input type="email" value={form.email} onChange={set('email')} /></Field>
            <Field label="First password" required hint="They can change it under My account">
              <div className="actions" style={{ flexWrap: 'nowrap' }}>
                <input value={form.password} onChange={set('password')} autoComplete="new-password" style={{ flex: 1, minWidth: 0 }} />
                <button className="btn small" type="button" onClick={() => setForm(f => ({ ...f, password: makePassword() }))}>Generate</button>
              </div>
            </Field>
          </div>
          <div className="form-foot"><button className="btn primary" type="submit" disabled={busy}>{busy ? 'Creating…' : 'Create account'}</button></div>
        </form>
      )}

      {created && (
        <div className="alert ok" style={{ marginBottom: 14 }} role="status">
          Account created for <b>{created.name}</b>. Username <b>{created.username}</b>, password <b>{created.password}</b>.
          Give these to them privately; the password is not shown again.{' '}
          <button className="btn small ghost" type="button" onClick={() => setCreated(null)}>Done</button>
        </div>
      )}

      {error && <div className="alert error">{error}</div>}
      <div className="table-wrap">
        <table>
          <thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Area</th><th>Contact</th><th>Last sign-in</th><th>Status</th><th /></tr></thead>
          <tbody>
            {users == null && <tr><td colSpan={8} className="muted"><span className="spinner" /> Loading…</td></tr>}
            {users && !others.length && <tr><td colSpan={8} className="muted">No accounts yet{role ? ' — create one above.' : '.'}</td></tr>}
            {others.map(u => (
              <tr key={u.id}>
                <td><b>{u.name}</b></td>
                <td>{u.username}</td>
                <td>{ROLE_LABELS[u.role]}</td>
                <td>{scopeLabel(u)}</td>
                <td>{[u.phone, u.email].filter(Boolean).join(' · ') || '—'}</td>
                <td>{fmtDate(u.lastLoginAt)}</td>
                <td>{u.active ? <span className="chip">Active</span> : <span className="chip high">Disabled</span>}</td>
                <td>
                  <div className="actions" style={{ flexWrap: 'nowrap' }}>
                    <button className="btn small" type="button" onClick={() => resetPassword(u)}>Reset password</button>
                    {u.active
                      ? <button className="btn small danger" type="button" onClick={() => window.confirm(`Disable ${u.username}? They will be signed out and cannot sign in.`) && update(u, { active: false }, `${u.username} disabled.`)}>Disable</button>
                      : <button className="btn small" type="button" onClick={() => update(u, { active: true }, `${u.username} enabled.`)}>Enable</button>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
