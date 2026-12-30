// Synchronisation status in the Windows app: the bar at the top of every page, and the Sync page.

import React, { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { platform } from '../lib/platform.js'
import { useAuth } from '../AuthContext.jsx'
import { PageHead } from '../components/ui.jsx'

function useSync() {
  const [s, set] = useState(() => platform.engine.state())
  const [net, setNet] = useState(navigator.onLine)
  useEffect(() => {
    const read = () => set(platform.engine.state())
    const off = platform.engine.on(e => { if (e.type === 'state') read() })
    read() // it may have changed between the first drawing and now
    return off
  }, [])
  useEffect(() => {
    const f = () => setNet(navigator.onLine)
    window.addEventListener('online', f); window.addEventListener('offline', f)
    return () => { window.removeEventListener('online', f); window.removeEventListener('offline', f) }
  }, [])
  return { ...s, offline: s.offline || !net }
}
const changes = n => `${n} change${n === 1 ? '' : 's'}`
const clock = t => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

function describe(s) {
  const refused = s.waiting.filter(w => w.blocked).length + s.issues.length
  if (s.offline) return ['off', s.pending ? `Offline · ${changes(s.pending)} saved on this ${platform.device}` : 'Offline · you can keep working']
  if (s.needPassword) return ['warn', `Password needed to sync${s.pending ? ` ${changes(s.pending)}` : ''}`]
  if (s.syncing) return ['busy', s.pending ? `Sending ${changes(s.pending)}…` : 'Synchronising…']
  if (refused) return ['warn', `${refused} item${refused === 1 ? ' needs' : 's need'} your attention`]
  if (s.lastError) return ['warn', `Not synchronised${s.pending ? ` · ${changes(s.pending)} waiting` : ''}`]
  if (s.pending) return ['busy', `${changes(s.pending)} waiting`]
  return ['ok', s.syncedAt ? `Up to date · ${clock(s.syncedAt)}` : 'Up to date']
}

export function SyncBar() {
  const s = useSync()
  const { pathname } = useLocation()
  const [tone, text] = describe(s)
  return <Link to="/sync" replace={pathname === '/sync'} className={`syncbar ${tone}`} role="status"><i aria-hidden />{text}</Link>
}

export function SignInNote() {
  const [net, setNet] = useState(navigator.onLine)
  useEffect(() => {
    const f = () => setNet(navigator.onLine)
    window.addEventListener('online', f); window.addEventListener('offline', f)
    return () => { window.removeEventListener('online', f); window.removeEventListener('offline', f) }
  }, [])
  if (net) return null
  return <p className="signin-offline">No internet. You can still sign in with an account that has been used on this {platform.device} before.</p>
}

export function SyncPage() {
  const s = useSync()
  const { user } = useAuth()
  const [pass, setPass] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const engine = platform.engine
  const [tone, text] = describe(s)

  async function run(fn) {
    setBusy(true); setMsg('')
    try { await fn() } catch (err) { setMsg(err.message) } finally { setBusy(false) }
  }
  function wipe() {
    if (window.confirm(`Remove all records of ${user.name} from this ${platform.device} and sign out? They stay on the server.`)) run(() => engine.wipe())
  }

  return (
    <>
      <PageHead title="Sync" icon="activity" sub={`What is saved on this ${platform.device}, and what the server already has`} />
      {msg && <div className="alert error" role="alert">{msg}</div>}

      <div className="card sync-card">
        <h2 className={`sync-state ${tone}`}><i aria-hidden />{text}</h2>
        <p className="faint">
          Your records are kept on this {platform.device}, so everything you enter is saved without internet. Changes are sent
          automatically while the app is open and connected{s.syncedAt ? `. Last synchronised ${clock(s.syncedAt)}` : ''}.
        </p>
        {s.lastError && !s.offline && !s.needPassword && <p className="sync-error">{s.lastError}</p>}
        {s.needPassword && (
          <form onSubmit={e => { e.preventDefault(); run(async () => { await engine.reconnect(pass); setPass('') }) }}>
            <div className="field">
              <label htmlFor="sync-pass">Your password, to reconnect to the server</label>
              <input id="sync-pass" type="password" autoComplete="current-password" value={pass} onChange={e => setPass(e.target.value)} />
            </div>
            <button className="btn primary" type="submit" disabled={busy || !pass}>Reconnect and sync</button>
          </form>
        )}
        {!s.needPassword && (
          <button className="btn primary" type="button" disabled={busy || s.syncing || s.offline} onClick={() => run(() => engine.retryBlocked())}>
            {s.syncing ? 'Synchronising…' : 'Sync now'}
          </button>
        )}
      </div>

      {s.issues.length > 0 && (
        <div className="card sync-card">
          <h2>Needs your attention</h2>
          <ul className="sync-list">
            {s.issues.map(it => (
              <li key={it.id}>
                <b>{it.label || 'Record'}</b><small>{clock(it.at)}</small>
                <p>{it.text}</p>
                {(it.conflicts || []).filter(c => typeof c.theirs !== 'object' && typeof c.mine !== 'object').map(c => (
                  <p key={c.path} className="faint">{c.path.split('.').pop()}: kept “{String(c.mine ?? '')}”, the server had “{String(c.theirs ?? '')}”</p>
                ))}
                <div className="sync-actions">
                  {it.rec && <button className="btn small" type="button" onClick={() => run(() => engine.restoreIssue(it.id))}>Send it again as a new record</button>}
                  <button className="btn small ghost" type="button" onClick={() => {
                    if (!it.rec || window.confirm('Your unsent changes to this record will be lost. Continue?')) run(() => engine.dismissIssue(it.id))
                  }}>{it.rec ? 'Discard' : 'OK'}</button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="card sync-card">
        <h2>Waiting to be sent ({s.pending})</h2>
        {s.waiting.length === 0 && <p className="faint">Nothing. The server has everything entered on this {platform.device}.</p>}
        <ul className="sync-list">
          {s.waiting.slice(0, 100).map(w => (
            <li key={w.key}>
              <b>{w.label || w.what}</b><small>{clock(w.at)}</small>
              <p>{w.what}</p>
              {w.blocked && (
                <>
                  <p className="sync-error">Refused by the server: {w.blocked} Correct the record, or discard the change.</p>
                  <button className="btn small ghost" type="button" onClick={() => { if (window.confirm('Discard your unsent changes to this record?')) run(() => engine.discard(w.key)) }}>Discard change</button>
                </>
              )}
            </li>
          ))}
        </ul>
        {s.waiting.length > 100 && <p className="faint">and {s.waiting.length - 100} more</p>}
      </div>

      <div className="card sync-card">
        <h2>This {platform.device}</h2>
        <p className="faint">Passing the {platform.device} to somebody else? Remove your records first. This is possible when everything has been sent.</p>
        <button className="btn danger" type="button" disabled={busy || s.pending > 0} onClick={wipe}>Remove my records from this {platform.device}</button>
      </div>
    </>
  )
}
