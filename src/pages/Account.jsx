import React, { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth, ROLE_LABELS } from '../AuthContext.jsx'
import { useData } from '../DataContext.jsx'
import { api } from '../lib/api.js'
import { Icon } from '../components/art.jsx'
import { Field, PageHead, UserAvatar, fmtDate } from '../components/ui.jsx'

const MAX_PHOTO_BYTES = 3 * 1024 * 1024
const PHOTO_SIZE = 400 // the picture is stored as a 400 × 400 JPEG

/** Reads a PNG/JPEG file, crops the middle square and returns a small JPEG data URL. */
function squarePhoto(file) {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpe?g)$/i.test(file.type)) { reject(new Error('Choose a PNG or JPEG picture.')); return }
    if (file.size > MAX_PHOTO_BYTES) { reject(new Error('The picture must be under 3 MB.')); return }
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      const side = Math.min(img.naturalWidth, img.naturalHeight)
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = PHOTO_SIZE
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#ffffff' // transparent PNGs get a white background
      ctx.fillRect(0, 0, PHOTO_SIZE, PHOTO_SIZE)
      ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, PHOTO_SIZE, PHOTO_SIZE)
      URL.revokeObjectURL(url)
      resolve(canvas.toDataURL('image/jpeg', 0.88))
    }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That picture could not be opened.')) }
    img.src = url
  })
}

function Tile({ label, children }) {
  return <div className="profile-tile"><span>{label}</span><b>{children || '—'}</b></div>
}

function PasswordCard({ onDone, formRef }) {
  const { refresh } = useAuth()
  const { notify } = useData()
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const set = k => e => setPw(p => ({ ...p, [k]: e.target.value }))

  async function change(e) {
    e.preventDefault()
    setError('')
    if (pw.next !== pw.confirm) { setError('The new passwords do not match.'); return }
    setBusy(true)
    try {
      await api('/auth-api/password', { method: 'POST', body: { current: pw.current, next: pw.next } })
      setPw({ current: '', next: '', confirm: '' })
      notify('Password changed. You have been signed out on other devices.')
      refresh()
      onDone?.()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form ref={formRef} className="card profile-password" onSubmit={change} noValidate>
      <div className="card-head"><div><h2>Change password</h2><p>At least 8 characters, with letters and numbers. You stay signed in here; other devices are signed out.</p></div></div>
      {error && <div className="alert error" role="alert" style={{ marginBottom: 12 }}>{error}</div>}
      <div className="form-grid">
        <Field label="Current password" required><input type="password" autoComplete="current-password" value={pw.current} onChange={set('current')} autoFocus /></Field>
        <Field label="New password" required><input type="password" autoComplete="new-password" value={pw.next} onChange={set('next')} /></Field>
        <Field label="Repeat new password" required><input type="password" autoComplete="new-password" value={pw.confirm} onChange={set('confirm')} /></Field>
      </div>
      <div className="form-foot">
        {onDone && <button className="btn" type="button" onClick={onDone}>Cancel</button>}
        <button className="btn primary" type="submit" disabled={busy || !pw.current || !pw.next}>{busy ? 'Saving…' : 'Change password'}</button>
      </div>
    </form>
  )
}

export default function Account() {
  const { user, session, refresh } = useAuth()
  const { notify } = useData()
  const navigate = useNavigate()
  const cadres = session.cadres || []
  const [form, setForm] = useState({ name: user.name, cadre: user.cadre || '' })
  const [photo, setPhoto] = useState(undefined) // undefined = unchanged, null = remove, data URL = new picture
  const [errors, setErrors] = useState([])
  const [busy, setBusy] = useState(false)
  const [showPassword, setShowPassword] = useState(Boolean(session.defaultPassword))
  const fileRef = useRef(null)
  const passwordRef = useRef(null)

  useEffect(() => { if (showPassword && !session.defaultPassword) passwordRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, [showPassword, session.defaultPassword])

  const shownPhoto = photo === undefined ? user.photoUrl : photo
  const dirty = photo !== undefined || form.name.trim() !== user.name || form.cadre !== (user.cadre || '')

  async function pickFile(e) {
    const file = e.target.files?.[0]
    e.target.value = '' // so choosing the same file again still fires
    if (!file) return
    try {
      setPhoto(await squarePhoto(file))
      setErrors([])
    } catch (err) {
      setErrors([err.message])
    }
  }

  async function save(e) {
    e.preventDefault()
    setBusy(true)
    setErrors([])
    try {
      const body = { name: form.name, cadre: form.cadre }
      if (photo !== undefined) body.photo = photo
      await api('/auth-api/profile', { method: 'POST', body })
      await refresh()
      setPhoto(undefined)
      notify('Profile saved.')
    } catch (err) {
      setErrors(err.errors?.length ? err.errors : [err.message])
    } finally {
      setBusy(false)
    }
  }

  const back = () => (window.history.length > 1 ? navigate(-1) : navigate('/dashboard'))

  return (
    <>
      <PageHead title="Profile" icon="user" sub={`Your account · ${ROLE_LABELS[user.role]}${user.cadre ? ` · ${user.cadre}` : ''}`} />
      {session.defaultPassword && (
        <div className="alert warn" style={{ marginBottom: 14 }}>
          This super admin account still uses the password it was installed with. Change it now.
        </div>
      )}

      <form className="card profile-card" onSubmit={save} noValidate>
        <div className="profile-photo">
          <div className="profile-ring">
            <UserAvatar user={user} src={shownPhoto} className="profile-avatar" />
          </div>
          <div className="profile-photo-actions">
            <input ref={fileRef} type="file" accept="image/png,image/jpeg" hidden onChange={pickFile} />
            <button className="btn small" type="button" onClick={() => fileRef.current?.click()}>
              <Icon name="plus" size={15} />{shownPhoto ? 'Change picture' : 'Upload picture'}
            </button>
            {shownPhoto && <button className="btn small danger" type="button" onClick={() => setPhoto(null)}>Remove</button>}
          </div>
          <p className="faint">PNG or JPEG, under 3 MB. A square photo of your face works best.</p>
          {photo !== undefined && <p className="profile-unsaved">Picture not saved yet. Click <b>Save profile</b>.</p>}
        </div>

        <div className="profile-fields">
          {errors.length > 0 && <div className="alert error" role="alert">{errors.length === 1 ? errors[0] : <ul>{errors.map(x => <li key={x}>{x}</li>)}</ul>}</div>}
          <Field label="Full name" required>
            <input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} autoComplete="name" maxLength={80} />
          </Field>
          <Field label="Cadre">
            <select value={form.cadre} onChange={e => setForm(f => ({ ...f, cadre: e.target.value }))}>
              <option value="">— Select your cadre —</option>
              {form.cadre && !cadres.includes(form.cadre) && <option value={form.cadre}>{form.cadre}</option>}
              {cadres.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>

          <div className="profile-tiles">
            <Tile label="Username">{user.username}</Tile>
            <Tile label="Region">{user.role === 'superadmin' ? 'All regions' : user.region}</Tile>
            {user.district && <Tile label="District">{user.district}</Tile>}
            {user.subdistrict && <Tile label="Sub-district">{user.subdistrict}</Tile>}
            {user.facility && <Tile label="Health facility">{user.facility}</Tile>}
            <Tile label="Role">{ROLE_LABELS[user.role]}</Tile>
          </div>

          <div className="profile-actions">
            <button className="btn primary" type="submit" disabled={busy || !dirty || !form.name.trim()}>{busy ? 'Saving…' : 'Save profile'}</button>
            <button className="btn" type="button" onClick={back}>Back</button>
            <button className="btn" type="button" onClick={() => setShowPassword(v => !v)} aria-expanded={showPassword}>
              <Icon name="key" size={15} />Change password
            </button>
          </div>
          <p className="faint profile-meta">
            Last sign-in {fmtDate(user.lastLoginAt)}{user.createdBy ? ` · account created by ${user.createdBy}` : ''}.
            To change your area, ask the administrator who created your account.
          </p>
        </div>
      </form>

      {showPassword && <PasswordCard formRef={passwordRef} onDone={session.defaultPassword ? null : () => setShowPassword(false)} />}
    </>
  )
}
