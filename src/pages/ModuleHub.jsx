// The page after sign-in: a split screen — brand panel on the left, the tools as a stacked list on the right.
import React from 'react'
import { Link } from 'react-router-dom'
import { useData } from '../DataContext.jsx'
import { useLabour } from '../LabourContext.jsx'
import { useDeaths } from '../DeathsContext.jsx'
import { useAuth, ROLE_LABELS, scopeLabel } from '../AuthContext.jsx'
import { Icon, Logo } from '../components/art.jsx'
import { UserAvatar, greeting } from '../components/ui.jsx'
import { modulesFor } from '../lib/modules.js'

export default function ModuleHub() {
  const { patients } = useData()
  const { labours } = useLabour()
  const { stats } = useDeaths()
  const { user, logout } = useAuth()
  const high = patients.filter(p => p.assessment.level === 'high').length
  const inLabour = labours.filter(l => l.status === 'in-labour' || !l.status)
  const danger = inLabour.filter(l => l.assessment.level === 'danger').length

  const facts = {
    anc: [[patients.length, 'women'], [high, 'high risk', high ? 'high' : '']],
    labour: [[inLabour.length, 'in labour'], [danger, 'in danger', danger ? 'high' : '']],
    deaths: [[stats.open, 'open actions'], [stats.reviewsDue, 'reviews due', stats.reviewsDue ? 'high' : '']],
  }

  return (
    <div className="hub">
      <aside className="hub-left" aria-hidden="false">
        <span className="hub-ring r1" aria-hidden /><span className="hub-ring r2" aria-hidden /><span className="hub-ring r3" aria-hidden /><span className="hub-ring r4" aria-hidden />
        <span className="hub-dot d1" aria-hidden /><span className="hub-dot d2" aria-hidden />
        <div className="hub-brand"><Logo /><span>Ghana Health Service</span></div>
        <h1 className="display"><span>Maternal</span> <span>Health</span> <em>Tools</em></h1>
        <span className="hub-bar" aria-hidden />
        <p className="hub-scope">{scopeLabel(user)}</p>
      </aside>

      <section className="hub-right">
        <header className="hub-top">
          <div className="hub-who">
            <UserAvatar user={user} />
            <span><b>{greeting()}, {user.name.split(' ')[0]}</b><small>{user.cadre || ROLE_LABELS[user.role]}</small></span>
          </div>
          <div className="actions">
            <Link className="btn small ghost" to="/account"><Icon name="user" size={15} /> My account</Link>
            <button type="button" className="btn small ghost" onClick={logout}><Icon name="logout" size={15} /> Sign out</button>
          </div>
        </header>

        <p className="hub-lede">{user.role === 'facility' ? 'Choose what you want to do. Use “All tools” at the top of a page to come back here.' : 'Choose the tool to monitor. Facilities enter the data; you see every facility in your area as it happens.'}</p>

        <nav className="hub-list" aria-label="Tools">
          {modulesFor(user).map(m => (
            <Link key={m.key} to={m.home} className={`hub-row ${m.key} ${m.soon ? 'soon' : ''}`} aria-label={`Open ${m.name}`}>
              <span className="hub-row-ico" aria-hidden><Icon name={m.icon} size={26} strokeWidth={2.2} /></span>
              <span className="hub-row-text">
                <b>{m.name}</b>
                <small>{m.blurb}</small>
              </span>
              <span className="hub-row-side">
                {m.soon ? <span className="hub-badge">Coming soon</span> : facts[m.key].map(([n, label, tone]) => (
                  <span key={label} className={`hub-fact ${tone || ''}`}><b>{n}</b>{label}</span>
                ))}
                <span className="hub-arrow" aria-hidden><Icon name="logout" size={18} /></span>
              </span>
            </Link>
          ))}
        </nav>
      </section>
    </div>
  )
}
