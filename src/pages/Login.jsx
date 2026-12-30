import React, { useState } from 'react'
import { useAuth } from '../AuthContext.jsx'
import { Icon, Logo } from '../components/art.jsx'
import { platform } from '../lib/platform.js'

const FEATURES = [
  { icon: 'heart', title: 'ANC risk screening', text: 'Every visit scored High, Moderate or Normal the moment it is recorded' },
  { icon: 'bell', title: 'SMS alerts to district officers', text: 'DDHS and DPHN alerted for each high-risk woman, with follow-up reminders' },
  { icon: 'map', title: 'Map report and monthly brief', text: 'Hotspots by district and sub-district, and a one-page report for directors' },
]

// Radar sweep on the welcome panel: one turn every SWEEP_SECONDS; each blip ([angle°, distance % from centre])
// lights up as the sweep's leading edge passes it.
const SWEEP_SECONDS = 6

// Support contacts shown under the sign-in card
const SUPPORT = {
  whatsapp: '0246828504',
  whatsappIntl: '233246828504', // same number in international form, for the wa.me chat link
  email: 'babayahaya.mohammed@ghs.gov.gh',
}
const BLIPS = [[38, 30], [122, 20], [205, 36], [290, 26], [330, 40]]

export default function Login() {
  const { login, expired } = useAuth()
  const [form, setForm] = useState({ username: '', password: '' })
  const [error, setError] = useState(expired ? 'Your session has ended. Please sign in again.' : '')
  const [busy, setBusy] = useState(false)
  const [showPass, setShowPass] = useState(false)
  const set = k => e => setForm(f => ({ ...f, [k]: e.target.value }))

  async function submit(e) {
    e.preventDefault()
    if (!form.username.trim() || !form.password) { setError('Enter your username and password.'); return }
    setBusy(true)
    setError('')
    try {
      await login(form.username.trim(), form.password)
    } catch (err) {
      setError(err.message)
      setForm(f => ({ ...f, password: '' }))
    } finally {
      setBusy(false)
    }
  }

  const isExpiredNote = expired && !busy && error.startsWith('Your session')

  return (
    <div className="signin" style={{ '--sweep': `${SWEEP_SECONDS}s` }}>
      <div className="signin-flag" aria-hidden />

      <section className="signin-hero" aria-label="About this website">
        <div className="signin-radar" aria-hidden="true">
          <svg className="signin-rings" viewBox="0 0 600 600" focusable="false">
            {[290, 230, 170, 110].map(r => <circle key={r} cx="300" cy="300" r={r} />)}
          </svg>
          <div className="signin-sweep" />
          {BLIPS.map(([angle, dist]) => (
            <span key={angle} className="signin-blip" style={{
              left: `${50 + dist * Math.sin(angle * Math.PI / 180)}%`,
              top: `${50 - dist * Math.cos(angle * Math.PI / 180)}%`,
              animationDelay: `${(angle / 360) * SWEEP_SECONDS}s`,
            }} />
          ))}
        </div>

        <Logo className="signin-logo" />

        <p className="signin-eyebrow">Ghana Health Service · Maternal Health</p>
        <h1 className="signin-headline display">Find every risk.{' '}<br />Follow up every mother.</h1>
        <p className="signin-lede">
          The antenatal care workspace for health workers: register women, import Excel data,
          and see who needs help first, for your facility, district or region.
        </p>

        <ul className="signin-features">
          {FEATURES.map(f => (
            <li key={f.title}>
              <span className="signin-feat-ico"><Icon name={f.icon} size={18} /></span>
              <span><b>{f.title}</b><small>{f.text}</small></span>
            </li>
          ))}
        </ul>

        <p className="signin-motto">Every mother · Every visit</p>
      </section>

      <section className="signin-side">
        <form className="signin-card" onSubmit={submit} noValidate>
          <p className="signin-eyebrow blue">Welcome back</p>
          <h2 className="signin-title display">Sign in</h2>
          <p className="signin-sub">Use your Maternal Health Risk Alert account to continue.</p>

          {error && <div className={`signin-alert ${isExpiredNote ? 'warn' : ''}`} role="alert">{error}</div>}

          <label className="signin-label" htmlFor="login-user">Username</label>
          <input id="login-user" className="signin-input" autoComplete="username" autoCapitalize="none" spellCheck={false}
            value={form.username} onChange={set('username')} autoFocus />

          <label className="signin-label" htmlFor="login-pass">Password</label>
          <div className="signin-pass">
            <input id="login-pass" className="signin-input" type={showPass ? 'text' : 'password'} autoComplete="current-password"
              value={form.password} onChange={set('password')} />
            <button type="button" className="signin-show" onClick={() => setShowPass(v => !v)} aria-pressed={showPass}
              aria-label={showPass ? 'Hide password' : 'Show password'}>
              {showPass ? 'Hide' : 'Show'}
            </button>
          </div>

          <button className="signin-submit" type="submit" disabled={busy}>
            {busy ? <><span className="spinner" /> Signing in…</> : 'Sign in'}
          </button>

          {platform.SignInNote && <platform.SignInNote />}

          <div className="signin-note">
            <Icon name="lock" size={15} />
            <span>Patient records are shown only to signed-in accounts, each for its own area. Forgotten password? Ask the administrator who created your account to reset it.</span>
          </div>
        </form>

        <footer className="signin-foot">
          <span>© {new Date().getFullYear()} Ghana Health Service · Maternal Health Risk Alert</span>
          <span className="signin-support" aria-label="Support">
            <a href={`https://wa.me/${SUPPORT.whatsappIntl}`} target="_blank" rel="noopener noreferrer" title="Chat with support on WhatsApp">
              <Icon name="whatsapp" size={16} />{SUPPORT.whatsapp}
            </a>
            <a href={`mailto:${SUPPORT.email}?subject=${encodeURIComponent('Maternal Health Risk Alert – support')}`} title={SUPPORT.email}>
              <Icon name="mail" size={16} />Email support
            </a>
          </span>
        </footer>
      </section>
    </div>
  )
}
