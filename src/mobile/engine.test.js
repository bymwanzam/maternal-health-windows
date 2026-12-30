// The offline engine of the Windows app against the real PHP server: several "phones" (each with its own
// database and session) that lose the internet, lose answers, restart, and change the same records.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { NetworkError, createEngine } from './engine.js'
import { mergeRecord } from './merge.js'
import { openStore } from './store.js'

globalThis.IDBKeyRange = IDBKeyRange
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const PHP = process.env.PHP_BIN || 'php'
// The website's server is in its own project: its php/ folder, next to this project or in MHRA_SERVER_DIR.
// Without it (or without PHP) the tests that need a server are skipped.
const SERVER = path.resolve(process.env.MHRA_SERVER_DIR || path.join(ROOT, '..', 'maternal-health-risk-alert-main', 'php'))
const hasPhp = fs.existsSync(path.join(SERVER, 'router.php')) && spawnSync(PHP, ['-v']).status === 0
const t = hasPhp ? test : test.skip
const PASS = 'Passw0rd!'
let server, base, env, home

function php(code) {
  const r = spawnSync(PHP, ['-r', `define('MHRA_APP', ${JSON.stringify(path.join(SERVER, 'app').replaceAll('\\', '/'))}); require MHRA_APP . '/bootstrap.php'; $db = mhra_db(); ${code}`], { env, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr + r.stdout)
  return r.stdout
}

test.before(async () => {
  if (!hasPhp) return
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'mhra-app-'))
  env = { ...process.env, MHRA_DATA_DIR: path.join(home, 'data'), MHRA_SMS_SCHEDULER: '0' }
  const area = { region: 'Upper East', district: 'Bongo', subdistrict: 'Soe', facility: 'Soe HC' }
  const users = [
    ['u_reg', 'reg', 'region', { region: 'Upper East' }], ['u_dist', 'dist', 'district', { region: 'Upper East', district: 'Bongo' }],
    ['u_fac', 'fac', 'facility', area], ['u_two', 'two', 'facility', { ...area, facility: 'Other HC' }], ['u_pw', 'pw', 'facility', area],
  ].map(([id, username, role, scope]) => ({ id, username, name: username, role, region: null, district: null, subdistrict: null, facility: null, phone: '', email: '', ...scope }))
  assert.equal(php(`foreach (json_decode('${JSON.stringify(users)}', true) as $u) { set_password($u, '${PASS}'); insert_user($db, $u); }
    (new SmsService($db))->saveOfficers(json_decode('{"Bongo":{"ddhs":{"name":"A","phone":"0241234567"},"dphn":{"name":"B","phone":"0241234568"}}}')); echo 'ok';`), 'ok')
  // A free port from the system: Windows reserves some, where PHP cannot start
  const port = await new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port: p } = s.address(); s.close(() => r(p)) }) })
  base = `http://127.0.0.1:${port}`
  server = spawn(PHP, ['-S', `127.0.0.1:${port}`, '-t', path.join(SERVER, 'public'), path.join(SERVER, 'router.php')], { env, stdio: 'ignore' })
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(`${base}/health`)).ok) return } catch { /* starting */ }
    await new Promise(r => setTimeout(r, 100))
  }
  throw new Error('php -S did not start')
})
test.after(() => server?.kill())

function phone(options = {}) {
  const p = { online: true, cookie: '', idb: new IDBFactory(), time: 0, sent: [], loseAnswer: null, toasts: [], signedOut: 0 }
  const http = async ({ method, path: url, headers = {}, body }) => {
    if (!p.online) throw new NetworkError()
    p.sent.push(`${method} ${url}`)
    const res = await fetch(base + url, { method, headers: { 'X-Requested-With': 'mhra', 'Content-Type': 'application/json', ...headers, ...(p.cookie ? { Cookie: p.cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) })
    for (const c of res.headers.getSetCookie()) p.cookie = c.split(';')[0]
    const json = await res.json()
    if (p.loseAnswer?.test(`${method} ${url}`)) { p.loseAnswer = null; throw new NetworkError() }
    if (p.during) { const f = p.during; p.during = null; await f(`${method} ${url}`) }
    return { status: res.status, json }
  }
  p.start = () => {
    p.engine = createEngine({ http, store: openStore(p.idb), clearSession: async () => { p.cookie = '' }, now: () => Date.now() + p.time, iterations: 1000, ...options })
    p.engine.on(e => { if (e.type === 'toast') p.toasts.push(e.message); if (e.type === 'signed-out') p.signedOut++ })
  }
  p.start()
  p.call = async (url, method = 'GET', body) => {
    const r = await p.engine.handle(url, { method, body })
    if (r.status >= 300) throw Object.assign(new Error(r.json.message), { status: r.status })
    return r.json
  }
  p.login = (username, password = PASS) => p.call('/auth-api/login', 'POST', { username, password })
  p.patients = () => p.call('/data-api/patients')
  p.save = rec => p.call('/data-api/patients', 'POST', { patients: [rec] })
  p.get = async id => (await p.patients()).find(x => x.id === id)
  p.sync = async () => { await p.engine.sync({ pull: true }); assert.equal(p.engine.state().lastError, ''); assert.equal(p.engine.state().syncing, false) }
  return p
}
const woman = (id, extra = {}) => ({ id, name: `Woman ${id}`, age: 25, source: 'manual', visits: [], ...extra })
async function ready(username, options) { const p = phone(options); await p.login(username); await p.patients(); return p }

test('merge: different fields and visits from both sides are kept; the same field is reported', () => {
  const b = { id: 'p', name: 'A', age: 20, phone: '1', visits: [{ id: 'v1', hb: 10 }, { id: 'v2', hb: 9 }] }
  const mine = { ...b, age: 21, phone: '2', visits: [{ id: 'v1', hb: 11 }, { id: 'v3', hb: 8 }] }
  const theirs = { ...b, name: 'B', phone: '3', visits: [{ id: 'v1', hb: 10, bp: '120/80' }, { id: 'v2', hb: 9 }, { id: 'v4' }] }
  const { record, conflicts } = mergeRecord(b, mine, theirs)
  assert.equal(record.name, 'B'); assert.equal(record.age, 21); assert.equal(record.phone, '2')
  assert.deepEqual(record.visits, [{ id: 'v1', hb: 11, bp: '120/80' }, { id: 'v4' }, { id: 'v3', hb: 8 }])
  assert.deepEqual(conflicts, [{ path: 'phone', mine: '2', theirs: '3' }])
})

t('work offline, restart, and synchronise when the internet returns', async () => {
  const a = await ready('fac')
  a.online = false
  const r = await a.save(woman('p_off1'))
  assert.equal(r.saved[0].facility, 'Soe HC') // the area is filled in as on the server
  await a.save({ ...(await a.get('p_off1')), visits: [{ id: 'v_1', date: '2026-12-01', hb: 9 }] })
  a.start() // the app is closed and opened again without internet
  assert.equal((await a.call('/auth-api/me')).user.username, 'fac')
  assert.equal((await a.get('p_off1')).visits.length, 1)
  assert.equal(a.engine.state().pending, 1)
  a.online = true
  await a.sync()
  assert.equal(a.engine.state().pending, 0)
  const web = await ready('fac')
  assert.equal((await web.get('p_off1')).visits[0].hb, 9)
})

t('two phones change the same woman: nothing is lost', async () => {
  const a = await ready('fac'), b = await ready('fac')
  await a.save(woman('p_two', { visits: [{ id: 'v_0', date: '2026-10-01' }] })); await a.sync(); await b.sync()
  a.online = b.online = false
  await a.save({ ...(await a.get('p_two')), phone: '0200000001', visits: [{ id: 'v_0', date: '2026-10-01' }, { id: 'v_a', date: '2026-11-01' }] })
  await b.save({ ...(await b.get('p_two')), age: 31, visits: [{ id: 'v_0', date: '2026-10-01' }, { id: 'v_b', date: '2026-11-15' }] })
  a.online = b.online = true
  await a.sync(); await b.sync(); await a.sync()
  for (const p of [a, b]) {
    const w = await p.get('p_two')
    assert.deepEqual([w.phone, w.age, w.visits.map(v => v.id).sort()], ['0200000001', 31, ['v_0', 'v_a', 'v_b']])
  }
  assert.equal(b.engine.state().issues.length, 0)
  // the same field on both: the last phone wins and says so
  a.online = b.online = false
  await a.save({ ...(await a.get('p_two')), village: 'X' }); await b.save({ ...(await b.get('p_two')), village: 'Y' })
  a.online = b.online = true
  await a.sync(); await b.sync()
  assert.equal((await b.get('p_two')).village, 'Y')
  assert.deepEqual(b.engine.state().issues[0].conflicts, [{ path: 'village', mine: 'Y', theirs: 'X' }])
})

t('a change sent moments after the last fetch does not overwrite what somebody else just changed', async () => {
  const a = await ready('fac'), b = await ready('fac')
  await a.save(woman('p_fresh', { visits: [{ id: 'v_0', date: '2026-10-01' }] })); await a.sync(); await b.sync()
  await a.save({ ...(await a.get('p_fresh')), phone: '0200000001', visits: [{ id: 'v_0', date: '2026-10-01' }, { id: 'v_a', date: '2026-11-01' }] })
  await a.engine.sync()
  await b.save({ ...(await b.get('p_fresh')), age: 31 }) // b fetched seconds ago, before a's change
  await b.engine.sync() // as the app does by itself after a change: not asked to fetch
  await a.sync()
  for (const p of [a, b]) {
    const w = await p.get('p_fresh')
    assert.deepEqual([w.phone, w.age, w.visits.map(v => v.id).sort()], ['0200000001', 31, ['v_0', 'v_a']])
  }
})

t('a lost answer does not duplicate or lose anything', async () => {
  const a = await ready('fac')
  a.loseAnswer = /POST \/data-api\/patients$/
  await a.save(woman('p_lost'))
  await a.engine.sync()
  assert.equal(a.engine.state().pending, 1)
  await a.sync()
  assert.equal(a.engine.state().pending, 0)
  assert.equal(a.engine.state().issues.length, 0)
  assert.equal((await a.patients()).filter(p => p.id === 'p_lost').length, 1)
})

t('an edit made while the record is being sent is kept and sent', async () => {
  const a = await ready('fac')
  await a.save(woman('p_race'))
  a.during = async () => { await a.save({ ...(await a.get('p_race')), phone: '0209' }) }
  await a.sync(); await a.sync()
  assert.equal(a.engine.state().pending, 0)
  assert.equal((await (await ready('fac')).get('p_race')).phone, '0209')
})

t('deleted on the server while changed here: not brought back silently, and not lost', async () => {
  const a = await ready('fac'), admin = await ready('reg')
  await a.save(woman('p_gone')); await a.sync(); await admin.sync()
  a.online = false
  await a.save({ ...(await a.get('p_gone')), phone: '0555' })
  await admin.call('/data-api/patients/delete', 'POST', { ids: ['p_gone'] })
  assert.equal(await admin.get('p_gone'), undefined)
  await admin.sync()
  a.online = true
  await a.sync()
  assert.equal(await a.get('p_gone'), undefined)
  const issue = a.engine.state().issues.find(i => i.kind === 'gone')
  assert.equal(issue.rec.phone, '0555')
  await a.engine.restoreIssue(issue.id); await a.sync()
  assert.equal((await (await ready('fac')).get('p_gone')).phone, '0555')
})

t('deletion request and decision made offline', async () => {
  const a = await ready('fac'), admin = await ready('reg')
  a.online = false
  await a.save(woman('p_req')); await a.save(woman('p_req2'))
  const r = await a.call('/data-api/patients/p_req/deletion-request', 'POST', { reason: 'Duplicate' })
  assert.equal(r.record.deletionRequest.reason, 'Duplicate')
  await a.call('/data-api/patients/p_req2/deletion-request', 'POST', { reason: 'Twice' })
  a.online = true
  await a.sync(); await admin.sync()
  assert.equal((await admin.get('p_req')).deletionRequest.by, 'fac')
  admin.online = false
  await admin.call('/data-api/patients/p_req/deletion-decision', 'POST', { approve: true })
  await admin.call('/data-api/patients/p_req2/deletion-decision', 'POST', { approve: false })
  assert.equal(await admin.get('p_req'), undefined)
  admin.online = true
  await admin.sync(); await a.sync()
  assert.equal(await a.get('p_req'), undefined)
  assert.equal((await a.get('p_req2')).deletionRequest, null)
  await assert.rejects(a.call('/data-api/patients/delete', 'POST', { ids: ['p_req2'] }), { status: 403 })
})

t('labour records and death reviews offline; a review whose answer was lost is recorded once', async () => {
  const a = await ready('fac')
  a.online = false
  await a.call('/data-api/labour', 'POST', { labours: [{ id: 'l_1', name: 'L', status: 'in-labour', observations: [{ id: 'o_1', dil: 4 }] }] })
  await a.call('/data-api/deaths', 'POST', { deaths: [{ id: 'd_1', initials: 'AB', recommendations: [{ id: 'r_1', text: 'Blood', status: 'not-started', updates: [] }] }] })
  const r = await a.call('/data-api/deaths/d_1/reviews', 'POST', { recId: 'r_1', status: 'in-progress', note: 'Ordered' })
  assert.equal(r.record.recommendations[0].updates[0].note, 'Ordered')
  // saving the record again must not turn the waiting review into two
  await a.call('/data-api/deaths', 'POST', { deaths: [{ ...r.record, cause: 'PPH' }] })
  assert.equal((await a.call('/data-api/deaths'))[0].recommendations[0].updates.length, 1)
  a.online = true
  a.loseAnswer = /reviews$/
  await a.engine.sync({ pull: true })
  assert.equal(a.engine.state().pending, 1)
  await a.sync()
  const d = (await (await ready('fac')).call('/data-api/deaths')).find(x => x.id === 'd_1')
  assert.equal(d.cause, 'PPH')
  assert.equal(d.recommendations[0].updates.length, 1)
  assert.equal(d.recommendations[0].status, 'in-progress')
  const dist = await ready('dist')
  assert.equal((await dist.call('/data-api/labour')).find(l => l.id === 'l_1').observations.length, 1)
})

t('an automatic SMS alert waits for the internet, goes out once, and is dropped when no longer high risk', async () => {
  let high = true
  const a = await ready('fac', { stillHigh: () => high })
  const alert = id => a.call('/sms-api/notify', 'POST', { trigger: 'auto', cases: [{ caseId: id, ref: id, district: 'Bongo', facility: 'Soe HC', factors: ['Severe anaemia'] }] })
  a.online = false
  await a.save(woman('p_sms')); await alert('p_sms'); await alert('p_sms')
  assert.equal(a.engine.state().pending, 2)
  await assert.rejects(a.call('/sms-api/notify', 'POST', { trigger: 'manual', cases: [] }), /NOT sent/)
  a.online = true
  await a.sync()
  assert.equal(a.engine.state().pending, 0)
  assert.ok((await (await ready('fac')).get('p_sms')).sms.alertedAt)
  assert.equal(a.toasts.filter(m => /alerted about/.test(m)).length, 1)
  a.sent.length = 0; high = false
  await a.save(woman('p_sms2')); await alert('p_sms2'); await a.sync()
  assert.ok(!a.sent.includes('POST /sms-api/notify'))
})

t('the server session ends: renewed with the password in memory, asked for after a restart', async () => {
  const a = await ready('fac')
  a.cookie = ''
  await a.save(woman('p_sess')); await a.sync()
  assert.equal(a.engine.state().pending, 0)
  a.start(); await a.call('/auth-api/me'); a.cookie = ''
  await a.save(woman('p_sess2')); await a.engine.sync({ pull: true })
  assert.equal(a.engine.state().needPassword, true)
  assert.equal(a.signedOut, 0) // nobody is thrown out of a form
  await assert.rejects(a.engine.reconnect('wrong-one'))
  await a.engine.reconnect(PASS)
  assert.equal(a.engine.state().pending, 0)
  a.time = 13 * 3600_000; a.start()
  await assert.rejects(a.call('/auth-api/me'), { status: 401 })
})

t('offline sign-in: right password only, known accounts only, locked after five attempts, refused after a reset', async () => {
  const a = await ready('pw')
  await a.call('/auth-api/logout', 'POST'); a.online = false
  await assert.rejects(a.login('two'), /first sign-in/)
  await a.login('pw'); await a.call('/auth-api/logout', 'POST')
  for (let i = 0; i < 5; i++) await assert.rejects(a.login('pw', 'nope'), /Wrong/)
  await assert.rejects(a.login('pw'), /Too many/)
  a.time = 16 * 60_000
  await a.login('pw')
  await a.save(woman('p_pw'))
  php(`$u = get_user($db, 'u_pw'); $u['active'] = false; $u['sessionVersion'] += 1; save_user($db, $u);`)
  a.online = true
  await a.engine.sync({ pull: true })
  assert.equal(a.signedOut, 1)
  a.online = false
  await assert.rejects(a.login('pw'), /first sign-in/)
  php(`$u = get_user($db, 'u_pw'); $u['active'] = true; save_user($db, $u);`)
  a.online = true
  await a.login('pw'); await a.sync() // the unsent change was still on the phone
  assert.ok((await (await ready('fac')).get('p_pw')))
})

t('another account on the same phone sees only its own records; wiping needs everything sent', async () => {
  const a = await ready('fac')
  a.online = false
  await a.save(woman('p_mine'))
  await assert.rejects(a.engine.wipe(), /not been sent/)
  await a.call('/auth-api/logout', 'POST')
  a.online = true
  await a.login('two')
  assert.equal(await a.get('p_mine'), undefined)
  await a.login('fac'); await a.sync()
  assert.ok(await a.get('p_mine'))
  await a.engine.wipe()
  assert.equal(a.signedOut, 1)
  assert.equal((await openStore(a.idb).list('u/u_fac/')).length, 0)
})

t('a record the server refuses stays on the phone, marked, and can be discarded', async () => {
  const a = await ready('fac')
  await a.save(woman('p_big', { note: 'x'.repeat(210_000) }))
  await a.engine.sync()
  const w = a.engine.state().waiting.find(x => x.key === 'patients:p_big')
  assert.match(w.blocked, /too large/)
  await a.engine.discard(w.key)
  assert.equal(a.engine.state().pending, 0)
  const r = await a.save(woman('p_out', { facility: 'Elsewhere' }))
  assert.match(r.rejected[0].error, /outside your area/)
})
