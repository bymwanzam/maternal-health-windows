import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useData } from '../DataContext.jsx'
import { useAuth } from '../AuthContext.jsx'
import { getRiskLabel } from '../lib/riskEngine.js'
import { platform } from '../lib/platform.js'
import { SOURCE_LABELS } from '../lib/constants.js'
import { Icon, MotherIllustration, Radar, hasIcon } from './art.jsx'

export function fmtDate(iso) {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

export function RiskBadge({ level, score }) {
  const { settings } = useData()
  const c = settings.riskColors[level] || settings.riskColors.normal
  return (
    <span className={`badge ${level === 'high' ? 'pulse' : ''}`} style={{ background: c.light, color: c.dark, borderColor: c.border }}>
      <span className="dot" style={{ background: c.main }} />
      {getRiskLabel(level)}{score != null ? ` · ${score}` : ''}
    </span>
  )
}

export function SourceBadge({ source }) {
  return <span className="badge src">{SOURCE_LABELS[source] || source}</span>
}

export function Field({ label, required, error, hint, wide, children }) {
  return (
    <div className={`field ${wide ? 'wide' : ''} ${error ? 'invalid' : ''}`}>
      <label>{label}{required && <span className="req"> *</span>}</label>
      {children}
      {error ? <span className="err" role="alert">{error}</span> : hint ? <span className="hint">{hint}</span> : null}
    </div>
  )
}

export function Empty({ icon = '🗂️', art, title, children, action }) {
  return (
    <div className="empty">
      {art || <div className="big" aria-hidden>{hasIcon(icon) ? <Icon name={icon} size={36} strokeWidth={1.7} /> : icon}</div>}
      <h2>{title}</h2>
      {children && <p style={{ marginBottom: 14 }}>{children}</p>}
      {action}
    </div>
  )
}

export function NoData() {
  const { canEnterData } = useAuth()
  if (!canEnterData) {
    return (
      <div className="card">
        <Empty art={<MotherIllustration className="empty-art" />} title="No records yet in your area">
          Facilities register women and record their ANC visits; the data appears here as soon as it is saved.
        </Empty>
      </div>
    )
  }
  return (
    <div className="card">
      <Empty art={<MotherIllustration className="empty-art" />} title="Let's get started" action={
        <div className="actions" style={{ justifyContent: 'center' }}>
          <Link className="btn primary" to="/add/manual"><Icon name="pen" size={16} /> Register a woman</Link>
          <Link className="btn" to="/add/excel"><Icon name="sheet" size={16} /> Upload Excel</Link>
        </div>
      }>
        Add data with manual entry or an Excel sheet. Risk is calculated as soon as data arrives.
      </Empty>
    </div>
  )
}

export function Toast() {
  const { toast, dismissToast } = useData()
  if (!toast) return null
  return (
    <div className={`toast ${toast.tone}`} role="status" aria-live="polite">
      <span>{toast.message}</span>
      <button type="button" aria-label="Dismiss" onClick={dismissToast}>×</button>
    </div>
  )
}

export function PageHead({ title, sub, icon, children }) {
  return (
    <div className="page-head">
      {icon && <Radar className="ph-radar" seconds={7} blips={[[60, 28], [200, 34], [310, 22]]} />}
      <div className="title-wrap">
        {icon && <div className="page-icon" aria-hidden>{hasIcon(icon) ? <Icon name={icon} size={24} /> : icon}</div>}
        <div><h1>{title}</h1>{sub && <p>{sub}</p>}</div>
      </div>
      {children && <div className="actions">{children}</div>}
    </div>
  )
}

/** Small icon chip in front of a card title: <h2><HIco n="trend" />ANC visits</h2> */
export function HIco({ n, tone }) {
  return <span className={`h-ico ${tone || ''}`} aria-hidden><Icon name={n} size={15} /></span>
}

const AVATAR_GRADIENTS = [
  ['#0d5c43', '#1f9d6b'], ['#b8860b', '#e6b726'], ['#0f766e', '#2dd4bf'], ['#14532d', '#16a34a'],
  ['#9a3412', '#ea580c'], ['#0a3529', '#13805c'], ['#a16207', '#ca8a04'], ['#115e59', '#0d9488'],
]

export function Avatar({ name = '', level, size }) {
  const { settings } = useData()
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || '?'
  const hash = [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)
  const [a, b] = AVATAR_GRADIENTS[hash % AVATAR_GRADIENTS.length]
  const ring = level && level !== 'normal' ? settings.riskColors[level]?.main : 'transparent'
  return (
    <span className={`avatar ${size === 'lg' ? 'lg' : ''}`} aria-hidden style={{ background: `linear-gradient(135deg, ${a}, ${b})`, '--ring': ring }}>
      {initials}
    </span>
  )
}

/** Circular gauge showing the risk score against the high-risk cut-off. */
export function ScoreRing({ score, level }) {
  const { settings } = useData()
  const max = Math.max(settings.thresholds.SCORE_HIGH * 2, score)
  const r = 40, c = 2 * Math.PI * r
  const color = settings.riskColors[level]?.main || settings.riskColors.normal.main
  return (
    <div className="score-ring" role="img" aria-label={`Risk score ${score}`}>
      <svg width="96" height="96" viewBox="0 0 96 96">
        <circle cx="48" cy="48" r={r} fill="none" stroke="var(--surface-2)" strokeWidth="9" />
        <circle cx="48" cy="48" r={r} fill="none" stroke={color} strokeWidth="9" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(score / max, 1))} style={{ transition: 'stroke-dashoffset .8s ease' }} />
      </svg>
      <div className="val" style={{ color }}><div>{score}<small>score</small></div></div>
    </div>
  )
}

export function greeting() {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

const initialsOf = (name = '') => name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || '?'

/** In the Windows app, pictures on the server are fetched (and kept) by the app; the website uses the address itself. */
function usePhoto(url) {
  const remote = Boolean(platform.photo && url?.startsWith('/'))
  const [got, setGot] = useState({ url: null, src: null })
  useEffect(() => {
    if (!remote) return undefined
    let live = true
    platform.photo(url).then(src => { if (live) setGot({ url, src }) }).catch(() => {})
    return () => { live = false }
  }, [remote, url])
  return remote ? (got.url === url ? got.src : null) : url
}

/** A signed-in account's picture, or its initials when there is none. `src` overrides the saved picture (preview). */
export function UserAvatar({ user, src, className = '' }) {
  const photo = usePhoto(src === undefined ? user?.photoUrl : src)
  return (
    <span className={`me-avatar ${photo ? 'has-photo' : ''} ${className}`} aria-hidden>
      {photo ? <img src={photo} alt="" draggable={false} /> : initialsOf(user?.name)}
    </span>
  )
}
