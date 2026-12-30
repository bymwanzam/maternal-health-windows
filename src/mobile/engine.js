// Offline engine of the Windows app (the Android project has its own copy: copy fixes across). It answers the same addresses as the website's server
// (/auth-api, /data-api, /sms-api), so the pages work unchanged:
//
//   • Records are read from and written to the phone first, with or without internet.
//   • Every change waits on the phone until the server has accepted it. sync() fetches the server's
//     records, merges them with the changes made here (merge.js), sends the changes, then sends the
//     queued actions (deletions, reviews, SMS alerts) in the order they were made.
//   • Signing in without internet works for accounts that have signed in online on this phone before.
//
// "Phone" in the comments is the phone or computer the app runs on.
// No Windows or browser code here: `http`, `store` and the clock are passed in (see boot.js and the tests).

import { mergeRecord, same, withServerFields } from './merge.js'

const HOUR = 3600_000
export const UNLOCK_HOURS = 12        // like a session on the website
const OFFLINE_DAYS = 30               // sign in online at least this often
const FRESH_MS = 2 * 60_000           // do not fetch everything again within this time of the last fetch
const LOCK_TRIES = 5, LOCK_MS = 15 * 60_000
const COLLS = {
  patients: { url: '/data-api/patients', key: 'patients', chunk: 100, noun: 'patient' },
  labour: { url: '/data-api/labour', key: 'labours', chunk: 20, noun: 'labour' },
  deaths: { url: '/data-api/deaths', key: 'deaths', chunk: 10, noun: 'maternal death' },
}
const DEFAULT_REGION = 'Upper East' // as on the server (records.php)

export class NetworkError extends Error {
  constructor(message = 'No internet connection.') { super(message); this.network = true }
}
class HttpFailure extends Error {
  constructor(status, json) { super(json?.message || `Server error (HTTP ${status})`); this.status = status; this.json = json }
}

const ok = json => ({ status: 200, json })
const fail = (status, message) => ({ status, json: { message } })
const norm = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('')
const newId = p => `${p}_${hex(crypto.getRandomValues(new Uint8Array(6)))}`

async function passwordHash(password, salt, iterations) {
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits'])
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations }, key, 256))
}

/**
 * http({ method, path, headers, body }) → { status, json }, or throws NetworkError
 * stillHigh(patient, settings) → is an automatic alert that waited still justified?
 * device → 'phone' or 'computer', for the messages
 */
export function createEngine({ http, store, clearSession = async () => {}, now = () => Date.now(), stillHigh = () => true, device = 'phone', iterations = 600_000 }) {
  const iso = () => new Date(now()).toISOString()
  const listeners = new Set()
  const emit = (type, data = {}) => listeners.forEach(fn => fn({ type, ...data }))

  let me = null            // the signed-in account, as /auth-api/me gives it
  let unlockedAt = 0
  let username = ''
  let password = null      // only in memory: renews an ended server session without asking again
  let colls = null         // { patients: Map(id → entry), … }; entry = { id, coll, base, cur, dirty, rev, ord, blocked }
  let ops = [], issues = [], cache = {}, pulledAt = 0, syncedAt = 0
  let syncing = null, syncingFor = null, again = false, againPull = false, stale = false, lastError = '', offline = false, needPassword = false

  const uid = () => me?.user?.id
  const K = rest => `u/${uid()}/${rest}`
  const entryKey = e => K(`r/${e.coll}/${e.id}`)
  const dirtyCount = () => (colls ? Object.values(colls).reduce((n, m) => n + [...m.values()].filter(e => e.dirty).length, 0) : 0)

  function state() {
    return {
      signedIn: Boolean(me), user: me?.user || null, pending: dirtyCount() + ops.length, waiting: waitingList(),
      issues, syncing: Boolean(syncing), offline, needPassword, lastError, syncedAt,
    }
  }
  const changedState = () => emit('state')

  function labelOf(coll, rec) {
    if (!rec) return COLLS[coll]?.noun || 'record'
    return rec.name || rec.externalId || rec.hospitalNo || rec.initials || `${COLLS[coll].noun} record`
  }
  function waitingList() {
    if (!colls) return []
    const out = []
    for (const [coll, map] of Object.entries(colls)) {
      for (const e of map.values()) if (e.dirty) out.push({ key: `${coll}:${e.id}`, what: e.base ? `Changed ${COLLS[coll].noun} record` : `New ${COLLS[coll].noun} record`, label: labelOf(coll, e.cur), at: e.cur.updatedAt, blocked: e.blocked || '' })
    }
    const names = { delete: 'Deletion', 'deletion-request': 'Deletion request', 'deletion-decision': 'Deletion decision', review: 'Review of a recommendation', 'sms-alert': 'SMS alert to the district', 'sms-digest': 'SMS import summary', 'sms-feedback': 'Feedback on an SMS alert' }
    for (const o of ops) out.push({ key: o.id, what: names[o.type], label: o.label || '', at: o.at, blocked: '' })
    return out
  }

  // ── Storage ──
  const meta = () => [K('meta'), { ops, issues, cache, pulledAt, syncedAt }]
  /** Stores entries (null = removed) and the queue together. */
  const save = (entries = []) => store.write([...entries.map(([k, e]) => [k, e]), meta()])
  const put = e => [entryKey(e), e]

  async function openUser(session) {
    me = session
    const id = uid()
    const [m, rows] = await Promise.all([store.get(`u/${id}/meta`), store.list(`u/${id}/r/`)])
    ops = m?.ops || []; issues = m?.issues || []; cache = m?.cache || {}; pulledAt = m?.pulledAt || 0; syncedAt = m?.syncedAt || 0
    colls = Object.fromEntries(Object.keys(COLLS).map(c => [c, new Map()]))
    rows.forEach(e => colls[e.coll]?.set(e.id, e))
    lastError = ''; needPassword = false
  }
  function closeUser() {
    me = null; colls = null; ops = []; issues = []; cache = {}; pulledAt = 0; syncedAt = 0
    password = null; username = ''; unlockedAt = 0; needPassword = false; lastError = ''
  }

  function addIssue(kind, text, extra = {}) {
    issues = [{ id: newId('i'), kind, text, at: iso(), ...extra }, ...issues].slice(0, 200)
  }

  // ── Server calls ──
  async function call(method, path, body, headers = {}) {
    let r
    try {
      r = await http({ method, path, headers, body })
      if (offline) { offline = false; changedState() }
    } catch (err) {
      if (err.network && !offline) { offline = true; changedState() }
      throw err
    }
    return r
  }
  /** A call that needs the server session: renews an ended one with the password still in memory. */
  async function authed(method, path, body, headers) {
    const forUser = uid()
    let r = await call(method, path, body, headers)
    if (r.status === 401 && path !== '/auth-api/login') {
      if (!password) {
        needPassword = true; changedState()
        throw new HttpFailure(428, { message: 'Enter your password again (Sync page) to reconnect to the server.' })
      }
      const l = await call('POST', '/auth-api/login', { username, password })
      if (l.status !== 200) {
        if (/wrong username|disabled/i.test(l.json?.message || '')) {
          await store.write([[`login/${username.toLowerCase()}`, undefined]])
          await signOutLocal(true)
        }
        throw new HttpFailure(l.status === 401 ? 428 : l.status, l.json)
      }
      if (uid() !== forUser) throw new NetworkError('Signed out.')
      r = await call(method, path, body, headers)
    }
    return r
  }
  async function must(method, path, body, headers) {
    const r = await authed(method, path, body, headers)
    if (r.status < 200 || r.status >= 300) throw new HttpFailure(r.status, r.json)
    return r.json
  }

  // ── Signing in ──
  async function rememberLogin(name, pass, session) {
    const salt = hex(crypto.getRandomValues(new Uint8Array(16)))
    await store.write([[`login/${name.toLowerCase()}`, { salt, iterations, hash: await passwordHash(pass, salt, iterations), session, seenAt: now(), tries: 0, until: 0 }]])
  }
  async function begin(session, name, pass) {
    await openUser(session)
    username = name; password = pass; unlockedAt = now()
    await store.write([['session', { username: name, unlockedAt }]])
    changedState()
  }
  async function login({ username: name = '', password: pass = '' }) {
    name = String(name).trim(); pass = String(pass)
    const key = `login/${name.toLowerCase()}`
    let r = null
    try { r = await call('POST', '/auth-api/login', { username: name, password: pass }) } catch (err) { if (!err.network) throw err }
    const known = await store.get(key)
    if (r && r.status < 500) {
      if (r.status !== 200) {
        // The server no longer accepts what this phone remembers: password reset, or account disabled
        if (known && (/disabled/i.test(r.json?.message || '') || (/wrong username/i.test(r.json?.message || '') && await passwordHash(pass, known.salt, known.iterations) === known.hash))) await store.write([[key, undefined]])
        return r
      }
      await rememberLogin(name, pass, r.json)
      await begin(r.json, name, pass)
      sync({ pull: true })
      return r
    }
    if (!known) return fail(401, `No internet connection. The first sign-in with this account on this ${device} needs the internet.`)
    if (known.until > now()) return fail(401, 'Too many wrong attempts. Try again in 15 minutes.')
    if (now() - known.seenAt > OFFLINE_DAYS * 24 * HOUR) return fail(401, `This ${device} has not reached the server for ${OFFLINE_DAYS} days. Connect to the internet to sign in. Your unsent changes are safe.`)
    if (await passwordHash(pass, known.salt, known.iterations) !== known.hash) {
      const tries = known.tries + 1, lock = tries >= LOCK_TRIES
      await store.write([[key, { ...known, tries: lock ? 0 : tries, until: lock ? now() + LOCK_MS : 0 }]])
      return fail(401, 'Wrong username or password.')
    }
    await store.write([[key, { ...known, tries: 0, until: 0 }]])
    await begin(known.session, name, pass)
    return ok(known.session)
  }
  /** Starts the app: is somebody still signed in from last time? */
  async function restore() {
    if (me) return true
    const s = await store.get('session')
    if (!s || now() - s.unlockedAt > UNLOCK_HOURS * HOUR || s.unlockedAt > now() + HOUR) return false
    const known = await store.get(`login/${s.username.toLowerCase()}`)
    if (!known) return false
    await openUser(known.session)
    username = s.username; unlockedAt = s.unlockedAt
    changedState()
    return true
  }
  async function signOutLocal(expired = false) {
    closeUser()
    await store.write([['session', undefined]])
    await clearSession()
    changedState()
    if (expired) emit('signed-out')
  }
  async function updateMe(session) {
    if (!me || session?.user?.id !== uid()) return
    const differs = !same(me, session)
    me = session
    const key = `login/${username.toLowerCase()}`
    const known = await store.get(key)
    if (known) await store.write([[key, { ...known, session, seenAt: now() }]])
    if (differs) emit('session')
  }
  /** Password typed on the Sync page after the app was restarted offline. */
  async function reconnect(pass) {
    const r = await call('POST', '/auth-api/login', { username, password: pass })
    if (r.status !== 200) throw new Error(r.json?.message || 'Sign-in failed.')
    if (r.json?.user?.id !== uid()) throw new Error('That password belongs to another account.')
    await rememberLogin(username, pass, r.json)
    password = pass; needPassword = false; unlockedAt = now()
    await store.write([['session', { username, unlockedAt }]])
    changedState()
    return sync({ pull: true })
  }

  // ── Reading ──
  const pendingDeletes = coll => new Set(ops.filter(o => o.type === 'delete' && o.coll === coll).flatMap(o => o.ids)
    .concat(coll === 'patients' ? ops.filter(o => o.type === 'deletion-decision' && o.approve).map(o => o.recId) : []))

  /** A record as the pages show it: with the actions that are still waiting. */
  function view(coll, rec) {
    let r = rec
    for (const o of ops) {
      if (o.recId !== rec.id) continue
      if (coll === 'patients' && o.type === 'deletion-request') r = { ...r, deletionRequest: { by: me.user.username, byName: me.user.name, role: me.user.role, at: o.at, reason: o.reason } }
      if (coll === 'patients' && o.type === 'deletion-decision') r = { ...r, deletionRequest: null }
      if (coll === 'deaths' && o.type === 'review') {
        const level = { facility: 'facility', district: 'district', region: 'region' }[me.user.role] || o.body.level
        r = { ...r, recommendations: (r.recommendations || []).map(x => (x.id !== o.body.recId ? x : {
          ...x, status: o.body.status, doneAt: o.body.status === 'done' ? x.doneAt || o.at : null,
          updates: [...(x.updates || []), { id: o.id, at: o.at, by: me.user.username, byName: me.user.name, level, status: o.body.status, note: o.body.note }],
        })) }
      }
    }
    return r
  }
  function list(coll) {
    const entries = [...colls[coll].values()]
    const fresh = entries.filter(e => e.ord == null).sort((a, b) => String(b.cur.createdAt).localeCompare(String(a.cur.createdAt)))
    const known = entries.filter(e => e.ord != null).sort((a, b) => a.ord - b.ord)
    return [...fresh, ...known].map(e => view(coll, e.cur))
  }
  async function loaded() {
    if (pulledAt) return
    if (syncing && syncingFor === uid()) await syncing
    if (!pulledAt) await sync({ pull: true })
    if (!pulledAt) throw new NetworkError(lastError || `The first sign-in on this ${device} needs the internet, to fetch your records.`)
  }

  // ── Changing records ──
  /** The same area rules as the server (records.php, place_in_scope). → [record, error] */
  function placed(rec) {
    const u = me.user, r = { ...rec }
    if (!r.region) r.region = u.role === 'superadmin' ? DEFAULT_REGION : u.region
    const levels = ['region', 'district', 'facility']
    for (const f of levels.slice(0, u.role === 'superadmin' ? 0 : levels.indexOf(u.role) + 1)) {
      if (!r[f]) r[f] = u[f]
      else if (norm(r[f]) !== norm(u[f])) return [null, `${f[0].toUpperCase()}${f.slice(1)} "${r[f]}" is outside your area (${u[f]}).`]
    }
    if (u.role === 'facility' && !r.subdistrict) r.subdistrict = u.subdistrict
    return [r, null]
  }
  function edit(e, rec) {
    e.cur = rec; e.rev++; e.dirty = true; e.blocked = ''
    return e
  }
  async function upsert(coll, incoming) {
    const saved = [], rejected = [], touched = []
    for (const data of Array.isArray(incoming) ? incoming : []) {
      if (!data?.id) { rejected.push({ id: null, error: 'Record has no valid id.' }); continue }
      const [rec, error] = placed(data)
      if (error) { rejected.push({ id: data.id, error }); continue }
      const e = colls[coll].get(data.id) || { id: data.id, coll, base: null, cur: null, dirty: false, rev: 0, ord: null, blocked: '' }
      const full = { ...withServerFields(rec, e.cur || {}), createdAt: e.cur?.createdAt || rec.createdAt || iso(), createdBy: e.cur?.createdBy || me.user.username, updatedAt: iso(), updatedBy: me.user.username }
      colls[coll].set(e.id, edit(e, full))
      touched.push(e); saved.push(view(coll, full))
    }
    await stored(save(touched.map(put)))
    later()
    return ok({ saved, rejected })
  }
  /** Turns a storage failure into words for the person. */
  const stored = p => p.catch(err => { throw new Error(`This ${device} could not store the change (${err?.name === 'QuotaExceededError' ? `the ${device} is full` : err?.message || 'storage error'}). Write it down before closing the app.`) })

  async function queue(op) {
    ops = [...ops, { id: newId('u'), at: iso(), tried: false, ...op }]
    await stored(save())
    later()
  }
  async function removeLocal(coll, ids) {
    const gone = ids.filter(id => colls[coll].has(id))
    const label = gone.length === 1 ? labelOf(coll, colls[coll].get(gone[0]).cur) : `${gone.length} records`
    ops = ops.filter(o => !(ids.includes(o.recId) && o.type !== 'sms-feedback'))
    const keys = gone.map(id => [entryKey(colls[coll].get(id)), undefined])
    gone.forEach(id => colls[coll].delete(id))
    return { n: gone.length, label, keys }
  }

  // ── Synchronising ──
  let timer = null
  function later(ms = 250) { clearTimeout(timer); timer = setTimeout(() => sync(), ms); timer.unref?.(); changedState() }

  function sync(opts = {}) {
    if (!me) return Promise.resolve(false)
    if (syncing) {
      if (syncingFor !== uid()) return syncing.then(() => sync(opts)) // somebody else was signed in when it started
      again = true; if (opts.pull) againPull = true
      return syncing
    }
    clearTimeout(timer)
    const forUser = syncingFor = uid()
    const current = () => uid() === forUser
    syncing = (async () => {
      let done = false
      try {
        let o = opts
        do { again = againPull = false; await round(o, current); o = { pull: againPull } } while (again && current())
        if (current()) { lastError = ''; syncedAt = now(); await save(); done = true }
      } catch (err) {
        if (current()) lastError = err.message || String(err)
      }
      return done
    })()
    changedState()
    return (syncing = syncing.finally(() => { syncing = null; changedState(); if (again && me) later(1000) }))
  }
  class Stopped extends Error {}
  const check = current => { if (!current()) throw new Stopped('Signed out.') }

  async function round({ pull = false } = {}, current) {
    let changed = false
    // A record is sent whole: without the server's latest version first, it would undo what others just changed.
    // (New records have nothing to undo.)
    const edited = Object.values(colls).some(m => [...m.values()].some(e => e.dirty && !e.blocked && e.base))
    if (pull || stale || edited || now() - pulledAt > FRESH_MS) { changed = await pullAll(current); }
    for (const coll of Object.keys(COLLS)) changed = await pushColl(coll, current) || changed
    if (ops.length) {
      changed = await runOps(current) || changed
      for (const coll of Object.keys(COLLS)) changed = await pushColl(coll, current) || changed
    }
    if (changed) emit('changed')
  }

  async function pullAll(current) {
    const session = await must('GET', '/auth-api/me')
    check(current)
    await updateMe(session)
    const [patients, labour, deaths, settings, sms] = await Promise.all([
      must('GET', COLLS.patients.url), must('GET', COLLS.labour.url), must('GET', COLLS.deaths.url),
      must('GET', '/data-api/settings'), must('GET', '/sms-api/status'),
    ])
    check(current)
    if (![patients, labour, deaths].every(Array.isArray)) throw new Error('The server gave an unexpected answer.')
    let changed = !pulledAt || !same(cache['/data-api/settings'], settings)
    cache = { ...cache, '/data-api/settings': settings, '/sms-api/status': sms }
    const writes = []
    for (const [coll, rows] of Object.entries({ patients, labour, deaths })) {
      const map = colls[coll], hidden = pendingDeletes(coll), seen = new Set()
      rows.forEach((rec, ord) => {
        seen.add(rec.id)
        if (hidden.has(rec.id)) return
        const e = map.get(rec.id)
        if (!e) {
          const n = { id: rec.id, coll, base: rec, cur: rec, dirty: false, rev: 0, ord, blocked: '' }
          map.set(rec.id, n); writes.push(put(n)); changed = true
        } else if (e.dirty) {
          absorb(e, e.base, rec, true)
          e.ord = ord; writes.push(put(e)); changed = true
        } else if (e.ord !== ord || !same(e.base, rec)) {
          Object.assign(e, { base: rec, cur: rec, ord, rev: e.rev + 1 }); writes.push(put(e)); changed = true
        }
      })
      for (const e of [...map.values()]) {
        if (seen.has(e.id) || !e.base) continue
        if (e.dirty) addIssue('gone', 'This record was deleted on the server (or moved out of your area) while you had unsent changes to it.', { coll, label: labelOf(coll, e.cur), rec: e.cur })
        writes.push([entryKey(e), undefined]); map.delete(e.id); changed = true
      }
    }
    pulledAt = now(); stale = false
    await save(writes)
    return changed
  }

  /** Takes in the server's version of a record that may have newer changes here. `base`: what both had. */
  function absorb(e, base, server, report = false) {
    const { record, conflicts } = mergeRecord(base, e.cur, server)
    if (report && conflicts.length) {
      addIssue('merged', `Changed here and on the server at the same time. Your value was kept for: ${conflicts.map(c => c.path.replace(/\.[a-z]_[0-9a-z]+/gi, '').replace(/^\./, '')).join(', ')}.`, {
        coll: e.coll, recId: e.id, label: labelOf(e.coll, e.cur), conflicts: conflicts.slice(0, 30),
      })
    }
    e.base = server; e.cur = record; e.rev++
    e.dirty = !same(record, server)
    if (!e.dirty) e.cur = server
  }

  async function pushColl(coll, current) {
    const { url, key, chunk } = COLLS[coll]
    const todo = [...colls[coll].values()].filter(e => e.dirty && !e.blocked)
    let changed = false
    for (let i = 0; i < todo.length; i += chunk) {
      const batch = todo.slice(i, i + chunk).filter(e => colls[coll].get(e.id) === e).map(e => ({ e, sent: e.cur, rev: e.rev }))
      if (!batch.length) continue
      const r = await must('POST', url, { [key]: batch.map(b => b.sent) })
      check(current)
      const savedBy = new Map((r.saved || []).map(s => [s.id, s])), badBy = new Map((r.rejected || []).map(s => [s.id, s.error]))
      const writes = []
      for (const { e, sent, rev } of batch) {
        if (colls[coll].get(e.id) !== e) continue // deleted here meanwhile
        if (savedBy.has(e.id)) {
          const s = savedBy.get(e.id)
          if (e.rev === rev) Object.assign(e, { base: s, cur: s, dirty: false })
          else absorb(e, sent, s) // edited again while it was being sent
          if (e.dirty) again = true
        } else if (e.rev === rev) {
          e.blocked = badBy.get(e.id) || 'The server did not accept this record.'
          emit('toast', { message: `The server did not accept ${labelOf(coll, e.cur)}: ${e.blocked} See the Sync page.`, tone: 'error' })
        }
        writes.push(put(e)); changed = true
      }
      await save(writes)
      changedState()
    }
    return changed
  }

  async function runOps(current) {
    let changed = false
    while (ops.length) {
      const op = ops[0]
      const wasTried = op.tried
      if (!wasTried) { op.tried = true; await save() }
      const writes = []
      try {
        writes.push(...await runOp(op, wasTried))
      } catch (err) {
        if (err.network || err instanceof Stopped || !err.status || err.status >= 500 || err.status === 428 || err.status === 429) throw err
        addIssue('op', `${op.type === 'review' ? 'Review' : 'Action'} refused by the server: ${err.message}`, { label: op.label || '' })
        emit('toast', { message: `Refused by the server: ${err.message}`, tone: 'error' })
        stale = true; again = true // show the server's version again
      }
      check(current)
      ops = ops.filter(o => o !== op)
      await save(writes)
      changed = true
      changedState()
    }
    return changed
  }
  /** Carries out one queued action. → storage writes */
  async function runOp(op, wasTried) {
    const enc = encodeURIComponent
    const take = (coll, rec) => {
      const e = rec && colls?.[coll].get(rec.id)
      if (!e) return []
      absorb(e, e.base, rec)
      return [put(e)]
    }
    switch (op.type) {
      case 'delete':
        for (let i = 0; i < op.ids.length; i += 400) await must('POST', `${COLLS[op.coll].url}/delete`, { ids: op.ids.slice(i, i + 400) })
        return []
      case 'deletion-request': return take('patients', (await must('POST', `/data-api/patients/${enc(op.recId)}/deletion-request`, { reason: op.reason })).record)
      case 'deletion-decision': return take('patients', (await must('POST', `/data-api/patients/${enc(op.recId)}/deletion-decision`, { approve: op.approve })).record)
      case 'review': {
        if (wasTried) { // the answer may have been lost on the way: do not record the same review twice
          const stored = (await must('GET', COLLS.deaths.url)).find(d => d.id === op.recId)
          const done = stored?.recommendations?.find(r => r.id === op.body.recId)?.updates
            ?.some(u => u.by === me.user.username && u.note === String(op.body.note).trim() && u.status === op.body.status && u.at >= op.at)
          if (done) return take('deaths', stored)
        }
        return take('deaths', (await must('POST', `/data-api/deaths/${enc(op.recId)}/reviews`, op.body)).record)
      }
      case 'sms-alert': {
        const e = colls.patients.get(op.recId)
        if (!e || e.cur.sms?.alertedAt || !stillHigh(e.cur, cache['/data-api/settings']?.settings)) return []
        const [r] = await must('POST', '/sms-api/notify', { trigger: 'auto', cases: [op.case] })
        if (r?.ok) {
          emit('toast', { message: `📲 ${op.case.district} DDHS and DPHN alerted about high-risk case ${op.case.ref}${cache['/sms-api/status']?.mode === 'simulation' ? ' (simulation — not actually sent)' : ''}.`, tone: 'success' })
          return markSms([op.recId], { alertedAt: iso(), lastOutcome: r.outcome })
        }
        if (r?.error) { addIssue('op', `SMS alert not sent: ${r.error}`, { label: op.label }); emit('toast', { message: `SMS alert not sent: ${r.error}`, tone: 'warn' }) }
        return []
      }
      case 'sms-digest': {
        const results = await must('POST', '/sms-api/digest', { trigger: 'auto', rows: op.rows })
        const sent = new Set(results.filter(r => r.ok).map(r => r.district))
        results.filter(r => r.error).forEach(r => addIssue('op', `SMS summary not sent: ${r.error}`))
        if (sent.size) emit('toast', { message: `📲 Import summary sent to DDHS and DPHN of ${sent.size} district${sent.size === 1 ? '' : 's'}.`, tone: 'success' })
        return markSms(op.rows.filter(r => sent.has(r.district)).flatMap(r => r.caseIds || []), { alertedAt: iso(), lastOutcome: 'digest' })
      }
      case 'sms-feedback': await must('POST', '/sms-api/feedback', { caseId: op.recId, note: op.note }); return []
    }
    return []
  }
  const markSms = (ids, info) => ids.map(id => colls?.patients.get(id)).filter(Boolean)
    .map(e => put(edit(e, { ...e.cur, sms: { ...(e.cur.sms || {}), ...info }, updatedAt: iso() })))

  // ── The addresses the pages call ──
  const OFFLINE_OK = [/^\/sms-api\/status$/, /^\/sms-api\/cases\/[^/]+$/, /^\/auth-api\/users$/]
  async function online(method, path, body, headers) {
    try {
      const r = await authed(method, path, body, headers)
      if (method === 'GET' && r.status === 200 && OFFLINE_OK.some(re => re.test(path))) { cache = { ...cache, [path]: r.json }; await save() }
      return r
    } catch (err) {
      if (err.network) {
        if (method === 'GET' && path in cache) return ok(cache[path])
        throw new NetworkError(/notify/.test(path)
          ? 'No internet connection: the SMS was NOT sent. If it is urgent, phone the officers now.'
          : 'This needs an internet connection. Connect and try again.')
      }
      if (err.status) return { status: err.status, json: err.json }
      throw err
    }
  }

  async function handle(path, { method = 'GET', body, headers = {} } = {}) {
    if (path === '/auth-api/login') return login(body || {})
    if (path === '/auth-api/me') return await restore() ? ok(me) : fail(401, 'Please sign in.')
    if (!me) return fail(401, 'Please sign in.')
    if (path === '/auth-api/logout') {
      if (!offline) await Promise.race([call('POST', '/auth-api/logout', {}).catch(() => {}), new Promise(r => setTimeout(r, 4000))])
      await signOutLocal()
      return ok({ ok: true })
    }
    if (path === '/auth-api/password') {
      const r = await online(method, path, body, headers)
      if (r.status === 200) { password = body.next; await rememberLogin(username, body.next, { ...me, defaultPassword: false }) }
      return r
    }
    if (path === '/auth-api/profile') {
      const r = await online(method, path, body, headers)
      if (r.status === 200) { const { ok: _, ...session } = r.json; await updateMe(session) }
      return r
    }

    const m = path.match(/^\/data-api\/(patients|labour|deaths)(?:\/(.+))?$/)
    if (m) {
      const [, coll, rest] = m
      await loaded()
      if (!rest) return method === 'GET' ? ok(list(coll)) : upsert(coll, body?.[COLLS[coll].key])
      if (rest === 'delete') {
        if (!me.canDelete) return fail(403, 'Only regional admins can delete records.')
        const ids = (body?.ids || []).map(String)
        const { n, label, keys } = await removeLocal(coll, ids)
        ops = [...ops, { id: newId('u'), at: iso(), tried: false, type: 'delete', coll, ids, label }]
        await stored(save(keys))
        later()
        return ok({ ok: true, deleted: n })
      }
      const [idPart, action] = rest.split('/')
      const id = decodeURIComponent(idPart), e = colls[coll].get(id)
      if (!e) return fail(404, 'Record not found.')
      const label = labelOf(coll, e.cur)
      if (action === 'deletion-request') {
        const reason = String(body?.reason ?? '').trim().slice(0, 300)
        if (!reason) return fail(400, 'Give a reason for the deletion.')
        ops = ops.filter(o => !(o.type === 'deletion-request' && o.recId === id))
        await queue({ type: 'deletion-request', recId: id, reason, label })
        return ok({ ok: true, record: view(coll, e.cur) })
      }
      if (action === 'deletion-decision') {
        if (!me.canDelete) return fail(403, 'Only regional admins can decide deletion requests.')
        const approve = Boolean(body?.approve)
        let keys = []
        if (approve) keys = (await removeLocal(coll, [id])).keys
        ops = [...ops, { id: newId('u'), at: iso(), tried: false, type: 'deletion-decision', recId: id, approve, label }]
        await stored(save(keys))
        later()
        return ok({ ok: true, deleted: approve, record: approve ? null : view(coll, e.cur) })
      }
      if (action === 'reviews') {
        if (!String(body?.note ?? '').trim()) return fail(400, 'Say what was found or done at this review.')
        await queue({ type: 'review', recId: id, body, label })
        return ok({ ok: true, record: view(coll, e.cur) })
      }
    }
    if (path === '/data-api/settings') {
      if (method === 'GET') { await loaded(); return ok(cache[path] || { settings: null }) }
      const r = await online(method, path, body, headers)
      if (r.status === 200) { cache = { ...cache, [path]: { settings: body.settings } }; await save() }
      return r
    }
    // Automatic SMS alerts wait for the internet; an alert somebody sends by hand must go now or say it did not
    if (path === '/sms-api/notify' && body?.trigger === 'auto') {
      const cases = body.cases || [], ids = new Set(cases.map(c => c.caseId))
      ops = ops.filter(o => !(o.type === 'sms-alert' && ids.has(o.recId) && !(syncing && o === ops[0]))) // the newest replaces an earlier one
      for (const c of cases) await queue({ type: 'sms-alert', recId: c.caseId, case: c, label: c.ref })
      if (offline && cases.length) emit('toast', { message: `High-risk case saved. The SMS alert goes out when this ${device} is online; if it is urgent, phone the district now.`, tone: 'warn' })
      return ok([])
    }
    if (path === '/sms-api/digest' && body?.trigger === 'auto') { await queue({ type: 'sms-digest', rows: body.rows || [] }); return ok([]) }
    if (path === '/sms-api/feedback') {
      await queue({ type: 'sms-feedback', recId: body?.caseId, note: body?.note || '', label: labelOf('patients', colls.patients.get(body?.caseId)?.cur) })
      return ok({ ok: true, cancelled: 0 })
    }
    return online(method, path, body, headers)
  }

  return {
    handle, sync, state, reconnect, restore,
    on(fn) { listeners.add(fn); return () => listeners.delete(fn) },
    /** Called when the app comes back to the front. */
    async wake() {
      if (me && now() - unlockedAt > UNLOCK_HOURS * HOUR) { await signOutLocal(true); return }
      if (me) sync({ pull: now() - pulledAt > FRESH_MS })
    },
    /** Sends records the server refused once more. */
    async retryBlocked() {
      for (const m of Object.values(colls || {})) for (const e of m.values()) e.blocked = ''
      return sync({ pull: true })
    },
    /** Gives up the changes to one refused record: back to the server's version (or gone, when it is new). */
    async discard(key) {
      const i = key.indexOf(':'), coll = key.slice(0, i), e = colls?.[coll]?.get(key.slice(i + 1))
      if (!e?.blocked) return
      if (e.base) { Object.assign(e, { cur: e.base, dirty: false, blocked: '', rev: e.rev + 1 }); await save([put(e)]) }
      else { colls[coll].delete(e.id); await save([[entryKey(e), undefined]]) }
      changedState(); emit('changed')
    },
    /** Puts a record deleted on the server back as a new one. */
    async restoreIssue(id) {
      const it = issues.find(x => x.id === id)
      if (!it?.rec) return
      const e = { id: it.rec.id, coll: it.coll, base: null, cur: it.rec, dirty: true, rev: 1, ord: null, blocked: '' }
      colls[it.coll].set(e.id, e)
      issues = issues.filter(x => x !== it)
      await save([put(e)])
      emit('changed'); later()
    },
    async dismissIssue(id) { issues = id ? issues.filter(x => x.id !== id) : issues.filter(x => x.rec); await save(); changedState() },
    /** Removes this account's records from the phone and signs out. Refused while changes are unsent. */
    async wipe() {
      if (!me) return
      if (dirtyCount() + ops.length) throw new Error('Some changes have not been sent yet. Sync first.')
      const id = uid(), name = username.toLowerCase()
      await signOutLocal(true)
      await store.deletePrefix(`u/${id}/`)
      await store.write([[`login/${name}`, undefined]])
    },
  }
}
