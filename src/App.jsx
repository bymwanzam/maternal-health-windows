import React, { useEffect, useState } from 'react'
import { BrowserRouter, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { DataProvider, useData } from './DataContext.jsx'
import { LabourProvider, useLabour } from './LabourContext.jsx'
import { DeathsProvider, useDeaths } from './DeathsContext.jsx'
import { AuthProvider, useAuth, ROLE_LABELS, scopeLabel } from './AuthContext.jsx'
import { Toast, UserAvatar } from './components/ui.jsx'
import { Icon, Logo, Radar } from './components/art.jsx'
import Dashboard from './pages/Dashboard.jsx'
import Patients from './pages/Patients.jsx'
import PatientDetail from './pages/PatientDetail.jsx'
import AddData from './pages/AddData.jsx'
import Alerts from './pages/Alerts.jsx'
import Settings from './pages/Settings.jsx'
import MapReport from './pages/MapReport.jsx'
import Report from './pages/Report.jsx'
import SmsAlerts from './pages/SmsAlerts.jsx'
import Login from './pages/Login.jsx'
import Users from './pages/Users.jsx'
import Account from './pages/Account.jsx'
import Labour from './pages/Labour.jsx'
import LabourDetail from './pages/LabourDetail.jsx'
import ModuleHub from './pages/ModuleHub.jsx'
import MaternalDeaths from './pages/MaternalDeaths.jsx'
import DeathDetail from './pages/DeathDetail.jsx'
import { platform } from './lib/platform.js'
import { SETUP_NAV, isEnabled, moduleFor, modulesFor } from './lib/modules.js'

const under = (pathname, root) => pathname === root || pathname.startsWith(`${root}/`)

/** The nav entry (and its section) for the current address; /patients/123 → Patients. */
function currentPage(pathname, items) {
  let section = '', best = null
  for (const item of items) {
    if (item.section) { section = item.section; continue }
    if (under(pathname, item.to)) {
      if (!best || item.to.length > best.to.length) best = { ...item, section }
    }
  }
  return best
}

/** Signing out with changes on the way: ask first. */
function useSignOut(busy) {
  const { logout } = useAuth()
  return () => {
    const unsent = platform.unsent?.() || 0
    const ask = unsent
      ? `${unsent} change${unsent === 1 ? ' has' : 's have'} not been sent to the server yet. They stay on this ${platform.device} and are sent the next time you sign in here. Sign out?`
      : busy && 'Changes are still being saved. Sign out anyway?'
    if (!ask || window.confirm(ask)) logout()
  }
}

function Shell({ children }) {
  const { patients, saving } = useData()
  const { labours, saving: savingLabour } = useLabour()
  const { stats: deathStats, saving: savingDeaths } = useDeaths()
  const { session } = useAuth()
  const user = session.user
  const [open, setOpen] = useState(false)
  const location = useLocation()
  useEffect(() => setOpen(false), [location.pathname])
  const highCount = patients.filter(p => p.assessment.level === 'high').length
  const inLabour = labours.filter(l => l.status === 'in-labour' || !l.status)
  const dangerCount = inLabour.filter(l => l.assessment.level === 'danger').length
  const badges = { high: highCount, danger: dangerCount, reviews: deathStats.reviewsDue }
  const mod = moduleFor(location.pathname)
  const items = [...(mod ? mod.nav : []), ...SETUP_NAV].filter(item => !item.show || item.show(session))
  const page = currentPage(location.pathname, items)
    || (location.pathname === '/' ? { label: 'Choose a tool', section: '' } : { label: mod?.name || 'Maternal Health Risk Alert', section: '' })
  const today = new Date().toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
  const busy = saving || savingLabour || savingDeaths
  const signOut = useSignOut(busy)
  if (location.pathname === '/') return <><main className="hub-page">{children}</main><Toast /></>
  const tools = modulesFor(user)
  const bell = mod?.key === 'labour'
    ? <NavLink to="/labour" end className="topbar-bell" title="Women in danger" aria-label={dangerCount ? `${dangerCount} women in danger` : 'Women in labour'}><Icon name="bell" size={18} />{dangerCount > 0 && <span className="topbar-count">{dangerCount > 99 ? '99+' : dangerCount}</span>}</NavLink>
    : mod?.key === 'deaths'
      ? <NavLink to="/deaths/recommendations" className="topbar-bell" title="Recommendation reviews due" aria-label={deathStats.reviewsDue ? `${deathStats.reviewsDue} reviews due` : 'Recommendations'}><Icon name="bell" size={18} />{deathStats.reviewsDue > 0 && <span className="topbar-count">{deathStats.reviewsDue > 99 ? '99+' : deathStats.reviewsDue}</span>}</NavLink>
      : <NavLink to="/alerts" className="topbar-bell" title="Risk alerts" aria-label={highCount ? `Risk alerts: ${highCount} high risk` : 'Risk alerts'}><Icon name="bell" size={18} />{highCount > 0 && <span className="topbar-count">{highCount > 99 ? '99+' : highCount}</span>}</NavLink>

  // Facility users work in one tool at a time: no sidebar, just that tool's few links and a way back to the tools.
  if (user.role === 'facility' && mod) {
    const links = mod.nav.filter(item => !item.section)
    return (
      <div className="shell focus">
        <div className="main">
          <header className="topbar focus-bar">
            <NavLink to="/" className="focus-back" title="All tools"><Icon name="menu" size={18} /><span>All tools</span></NavLink>
            <div className="topbar-title">
              <span className="topbar-crumb">{mod.name}</span>
              <b>{page.label}</b>
            </div>
            <div className="topbar-actions">
              <span className="topbar-date"><Icon name="calendar" size={15} />{today}</span>
              {bell}
              {mod.cta && (!mod.cta.entry || session.canEnterData) && <NavLink to={mod.cta.to} className="btn primary small topbar-cta"><Icon name="plus" size={16} /><span>{mod.cta.label}</span></NavLink>}
              <NavLink to="/account" className="topbar-me" title={`${user.name} · My account`} aria-label="My account"><UserAvatar user={user} /></NavLink>
              <button type="button" className="btn small ghost icon-only" aria-label="Sign out" title="Sign out" onClick={signOut}><Icon name="logout" size={17} /></button>
            </div>
          </header>
          <nav className="focus-nav" aria-label={`${mod.short} pages`}>
            <span className="focus-tool" aria-hidden><Icon name={mod.icon} size={16} /></span>
            {links.map(item => (
              <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => `focus-link ${isActive ? 'active' : ''}`}>
                <Icon name={item.icon} size={15} />{item.label}
                {item.badge && badges[item.badge] > 0 && <span className={`count ${item.badge}`}>{badges[item.badge]}</span>}
              </NavLink>
            ))}
            <span className="focus-spacer" />
            <span className="focus-scope">{busy ? 'Saving…' : scopeLabel(user)}</span>
          </nav>
          <main className="content">{children}</main>
        </div>
        <Toast />
      </div>
    )
  }

  const foot = mod?.key === 'labour'
    ? <><b>{inLabour.length} in labour now</b>{busy ? 'Saving…' : scopeLabel(user)}</>
    : mod?.key === 'deaths'
      ? <><b>{deathStats.deaths} death{deathStats.deaths === 1 ? '' : 's'} · {deathStats.open} open action{deathStats.open === 1 ? '' : 's'}</b>{busy ? 'Saving…' : scopeLabel(user)}</>
    : <><b>{patients.length} women on record</b>{busy ? 'Saving…' : scopeLabel(user)}</>

  return (
    <div className="shell">
      <aside className={`sidebar ${open ? 'open' : ''}`} aria-label="Main navigation">
        <Radar className="sb-radar" seconds={8} blips={[[30, 32], [150, 24], [260, 36]]} />
        <div className="brand">
          <Logo />
          <div><b>Maternal Health</b><span>Risk Alert · GHS</span></div>
        </div>

        {mod ? (
          <div className="tool-switch">
            <NavLink to="/" className="tool-current" title="Choose another tool">
              <span className="tool-ico" aria-hidden><Icon name={mod.icon} size={17} /></span>
              <span className="tool-text"><small>Current tool</small><b>{mod.short}</b></span>
              <span className="tool-go" aria-hidden><Icon name="menu" size={15} /></span>
            </NavLink>
            <div className="tool-others">
              {tools.filter(m => m.key !== mod.key).map(m => (
                <NavLink key={m.key} to={m.home} className={`tool-other ${m.soon ? 'soon' : ''}`} title={m.name}>
                  <Icon name={m.icon} size={13} /> {m.short}
                </NavLink>
              ))}
            </div>
          </div>
        ) : (
          <ul className="nav">
            <li className="nav-section">Tools</li>
            {tools.map(m => (
              <li key={m.key}>
                <NavLink to={m.home} className={({ isActive }) => (isActive ? 'active' : '')}>
                  <span className="icon" aria-hidden><Icon name={m.icon} size={16} /></span>{m.short}
                  {m.soon && <span className="count soon">soon</span>}
                </NavLink>
              </li>
            ))}
          </ul>
        )}

        <ul className="nav">
          {items.map((item, i) => item.section
            ? <li key={i} className="nav-section">{item.section}</li>
            : (
              <li key={item.to}>
                <NavLink to={item.to} end={item.end} className={({ isActive }) => (isActive ? 'active' : '')}>
                  <span className="icon" aria-hidden><Icon name={item.icon} size={16} /></span>{item.label}
                  {item.badge && badges[item.badge] > 0 && <span className={`count ${item.badge}`} aria-label={`${badges[item.badge]} ${item.badge}`}>{badges[item.badge]}</span>}
                </NavLink>
              </li>
            ))}
        </ul>
        <div className="sidebar-foot">
          <span className="ico" aria-hidden><Icon name={mod?.icon || 'heart'} size={18} /></span>
          <span>{foot}</span>
        </div>
        <div className="sidebar-user">
          <NavLink to="/account" className="me" title="My account">
            <UserAvatar user={user} />
            <span className="me-text"><b>{user.name}</b>{user.cadre || ROLE_LABELS[user.role]}</span>
          </NavLink>
          <button type="button" className="btn small ghost icon-only" aria-label="Sign out" title="Sign out" onClick={signOut}><Icon name="logout" size={17} /></button>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <button type="button" className="topbar-menu" aria-label="Open menu" onClick={() => setOpen(true)}><Icon name="menu" size={20} /></button>
          <div className="topbar-title">
            <span className="topbar-crumb">{mod ? mod.short : 'Maternal Health Risk Alert'}{page.section ? ` · ${page.section}` : ''}</span>
            <b>{page.label}</b>
          </div>
          <div className="topbar-actions">
            <span className="topbar-date"><Icon name="calendar" size={15} />{today}</span>
            {bell}
            {mod?.cta && (!mod.cta.entry || session.canEnterData) && <NavLink to={mod.cta.to} className="btn primary small topbar-cta"><Icon name="plus" size={16} /><span>{mod.cta.label}</span></NavLink>}
            <NavLink to="/account" className="topbar-me" title={`${user.name} · ${ROLE_LABELS[user.role]}`} aria-label="My account">
              <UserAvatar user={user} />
            </NavLink>
          </div>
        </header>
        <main className="content">{children}</main>
      </div>
      <Toast />
    </div>
  )
}

function Gate({ children }) {
  const { ready, loadError, reload } = useData()
  const { session } = useAuth()
  if (loadError && !ready) {
    return <div className="alert error">Could not load records: {loadError} <button className="btn small" type="button" onClick={reload}>Try again</button></div>
  }
  if (!ready) return <div className="empty"><span className="spinner" /> Loading your records…</div>
  return (
    <>
      {session.defaultPassword && (
        <div className="alert warn" style={{ marginBottom: 14 }}>
          The super admin still uses the installation password. <NavLink to="/account">Change it now</NavLink>.
        </div>
      )}
      {children}
    </>
  )
}

/** Signed out → sign-in page. Signed in → the tool hub, with data for this user's area. */
function SignedIn() {
  const { checked, session } = useAuth()
  if (!checked) return <div className="splash"><Radar className="splash-radar" /><Logo className="brand-logo big" /><span className="spinner" /></div>
  if (!session) return <Login />
  return (
    <DataProvider key={session.user.id}>
      <LabourProvider>
      <DeathsProvider>
      {platform.SyncBar && <platform.SyncBar />}
      <Shell>
        <Gate>
          <Routes>
            <Route path="/" element={<ModuleHub />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/alerts" element={<Alerts />} />
            <Route path="/patients" element={<Patients />} />
            <Route path="/patients/:id" element={<PatientDetail />} />
            <Route path="/add" element={<Navigate to={session.canEnterData ? '/add/manual' : '/patients'} replace />} />
            <Route path="/add/:mode" element={session.canEnterData ? <AddData /> : <Navigate to="/patients" replace />} />
            <Route path="/settings" element={session.user.role === 'superadmin' ? <Settings /> : <Navigate to="/" replace />} />
            <Route path="/map" element={<MapReport />} />
            <Route path="/report" element={<Report />} />
            <Route path="/sms" element={session.user.role === 'superadmin' ? <SmsAlerts /> : <Navigate to="/" replace />} />
            <Route path="/users" element={session.childRole ? <Users /> : <Navigate to="/" replace />} />
            <Route path="/account" element={<Account />} />
            {platform.SyncPage && <Route path="/sync" element={<platform.SyncPage />} />}
            {isEnabled('labour') && <>
              <Route path="/labour" element={<Labour />} />
              <Route path="/labour/admit" element={session.canEnterData ? <Labour admit /> : <Navigate to="/labour" replace />} />
              <Route path="/labour/:id" element={<LabourDetail />} />
            </>}
            {isEnabled('deaths') && <>
              <Route path="/deaths" element={<MaternalDeaths view="list" />} />
              <Route path="/deaths/recommendations" element={<MaternalDeaths view="tracker" />} />
              <Route path="/deaths/new" element={session.canEnterData ? <MaternalDeaths view="new" /> : <Navigate to="/deaths" replace />} />
              <Route path="/deaths/:id" element={<DeathDetail />} />
            </>}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Gate>
      </Shell>
      </DeathsProvider>
      </LabourProvider>
    </DataProvider>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <SignedIn />
      </AuthProvider>
    </BrowserRouter>
  )
}
