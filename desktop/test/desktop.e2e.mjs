// Drives the built Windows program like a person, against the real PHP server with a throw-away database:
// sign in, lose the server, register a woman, close and reopen the app, get the server back, synchronise.
//
//   npm run windows -- --dir --server=http://127.0.0.1:18787
//   npm run test:windows
//
// It uses its own temporary profile, never the records of an installed app.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
// The website's server is in its own project: its php/ folder, next to this project or in MHRA_SERVER_DIR.
const PHP_DIR = path.resolve(process.env.MHRA_SERVER_DIR || path.join(ROOT, '..', 'maternal-health-risk-alert-main', 'php'))
const EXE = process.env.MHRA_EXE || path.join(ROOT, 'release/windows-test/win-unpacked/Maternal Health TEST.exe')
const PORT = 18787, CDP = 19333, PASS = 'Passw0rd!'
assert.ok(fs.existsSync(EXE), `Build the test program first: npm run windows -- --dir --server=http://127.0.0.1:${PORT}`)

assert.ok(fs.existsSync(path.join(PHP_DIR, 'router.php')), `The website project's php/ folder is needed: ${PHP_DIR} not found. Set MHRA_SERVER_DIR.`)

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'mhra-win-'))
const env = { ...process.env, MHRA_DATA_DIR: path.join(home, 'data'), MHRA_SMS_SCHEDULER: '0' }
delete env.ELECTRON_RUN_AS_NODE // set by VS Code
const sleep = ms => new Promise(r => setTimeout(r, ms))
async function until(what, fn, ms = 20_000) {
  const end = Date.now() + ms
  let last
  while (Date.now() < end) {
    try { const v = await fn(); if (v) return v } catch (err) { last = err }
    await sleep(150)
  }
  throw new Error(`Timed out: ${what}${last ? ` (${last.message})` : ''}`)
}
const step = text => console.log(`✔ ${text}`)

function php(code) {
  const r = spawnSync('php', ['-r', `define('MHRA_APP', ${JSON.stringify(path.join(PHP_DIR, 'app').replaceAll('\\', '/'))}); require MHRA_APP . '/bootstrap.php'; $db = mhra_db(); ${code}`], { env, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr + r.stdout)
  return r.stdout
}
let server = null, program = null
async function startServer() {
  server = spawn('php', ['-S', `127.0.0.1:${PORT}`, '-t', path.join(PHP_DIR, 'public'), path.join(PHP_DIR, 'router.php')], { env, stdio: 'ignore' })
  await until('the PHP server', async () => (await fetch(`http://127.0.0.1:${PORT}/health`)).ok)
}
const ended = p => (!p || p.exitCode !== null || p.signalCode ? Promise.resolve() : new Promise(r => p.once('exit', r)))
async function stopServer() { const p = server; server = null; p?.kill(); await ended(p) }

// ── The Chrome debugging protocol ──
const targets = async () => (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json()
async function attach(match) {
  const t = await until('a window', async () => (await targets()).find(x => x.type === 'page' && match(x.url)))
  const ws = new WebSocket(t.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error('debugger')) })
  let n = 0
  const waiting = new Map(), errors = []
  ws.onmessage = m => {
    const d = JSON.parse(m.data)
    if (d.id) { const w = waiting.get(d.id); waiting.delete(d.id); if (d.error) w.reject(new Error(d.error.message)); else w.resolve(d.result) }
    if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text)
    if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') errors.push(`${d.params.entry.text} ${d.params.entry.url || ''}`)
  }
  ws.onclose = () => { for (const w of waiting.values()) w.reject(new Error('The window closed')); waiting.clear() }
  const send = (method, params = {}) => new Promise((resolve, reject) => { waiting.set(++n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })) })
  const evaluate = async expression => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text)
    return r.result.value
  }
  await send('Runtime.enable'); await send('Log.enable')
  return { send, evaluate, errors, close: () => ws.close() }
}
const HELPERS = `
  window.t = {
    set(el, v) { const p = el.tagName === 'SELECT' ? HTMLSelectElement : el.tagName === 'TEXTAREA' ? HTMLTextAreaElement : HTMLInputElement
      Object.getOwnPropertyDescriptor(p.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })) },
    field(label, v) { const f = [...document.querySelectorAll('.field')].find(x => x.querySelector('label')?.textContent.startsWith(label)); if (!f) throw new Error('No field ' + label); this.set(f.querySelector('input,select,textarea'), v) },
    go(to) { history.pushState({}, '', to); dispatchEvent(new PopStateEvent('popstate', { state: {} })) },
    button(text) { const b = [...document.querySelectorAll('button')].find(x => x.textContent.includes(text)); if (!b) throw new Error('No button ' + text); b.click() },
    fail() { throw new Error('at ' + location.pathname + ' the bar says: ' + this.bar() + ' | ' + document.body.innerText.slice(0, 200)) },
    bar() { return document.querySelector('.syncbar')?.textContent || '' },
  }; true`
async function openApp() {
  program = spawn(EXE, [`--remote-debugging-port=${CDP}`, `--user-data-dir=${path.join(home, 'profile')}`], { env, stdio: 'ignore' })
  const page = await attach(url => url.startsWith('app://mhra'))
  await until('the pages', () => page.evaluate(`document.querySelector('#root')?.children.length > 0`))
  await page.evaluate(HELPERS)
  return page
}
/** As when the PC loses power: nothing gets a chance to be saved at the last moment. */
async function killApp(page) { page.close(); const p = program; program = null; p.kill(); await ended(p); await until('the program to end', async () => { try { await targets(); return false } catch { return true } }) }

try {
  assert.equal(php(`$u = ['id' => 'u_fac', 'username' => 'fac', 'name' => 'Facility', 'role' => 'facility', 'region' => 'Upper East', 'district' => 'Bongo', 'subdistrict' => 'Soe', 'facility' => 'Soe HC', 'phone' => '', 'email' => '']; set_password($u, '${PASS}'); insert_user($db, $u);
    (new SmsService($db))->saveOfficers(json_decode('{"Bongo":{"ddhs":{"name":"A","phone":"0241234567"},"dphn":{"name":"B","phone":"0241234568"}}}')); echo 'ok';`), 'ok')
  await startServer()

  let page = await openApp()
  assert.deepEqual(await page.evaluate(`[isSecureContext, typeof require, typeof process, Object.keys(window.mhraDesktop).length]`), [true, 'undefined', 'undefined', 7])
  assert.equal(await page.evaluate(`fetch('/../main.cjs').then(r => r.status)`), 404)
  assert.equal(await page.evaluate(`fetch('/..%5cmain.cjs').then(r => r.status)`), 404)
  step('opens; the page has no access to the computer or the program files')

  await page.evaluate(`t.set(document.querySelector('#login-user'), 'fac'); t.set(document.querySelector('#login-pass'), '${PASS}'); document.querySelector('.signin-submit').click()`)
  await until('signing in', () => page.evaluate(`t.go('/patients'); t.bar().startsWith('Up to date')`))
  const jar = fs.readFileSync(path.join(home, 'profile/session.bin'))
  assert.ok(jar.length > 20 && !jar.includes('mhra_session'))
  step('signs in; the server session is stored encrypted')

  await page.evaluate(`t.go('/map')`)
  await until('the map', () => page.evaluate(`document.querySelectorAll('.leaflet-container path').length > 10`))
  step('shows the map areas from the program itself')

  await stopServer()
  await page.evaluate(`t.go('/add/manual')`)
  await until('the form', () => page.evaluate(`!!document.querySelector('form.card')`))
  const today = new Date().toISOString().slice(0, 10)
  for (const [k, v] of Object.entries({ 'Full name': 'Offline Test Woman', 'Age (years)': '24', Parity: '1', 'Visit date': today, 'Gestational age': '28', 'BP systolic': '165', 'BP diastolic': '112', Haemoglobin: '11.5', Weight: '62' })) await page.evaluate(`t.field(${JSON.stringify(k)}, ${JSON.stringify(v)})`)
  await page.evaluate(`t.button('Register & assess')`)
  await until('the record', () => page.evaluate(`location.pathname.startsWith('/patients/') || (() => { throw new Error([...document.querySelectorAll('.err')].map(x => x.parentElement.textContent).join(' | ')) })()`))
  await until('the offline bar', () => page.evaluate(`/^Offline · \\d+ changes? saved on this computer/.test(t.bar())`))
  step(`registers a woman without the server: "${await page.evaluate('t.bar()')}"`)

  // Windows' key for the session file is written some seconds after the very first start. Ended before that,
  // the app asks for the password once (Sync page); the records are safe either way.
  await until('the encryption key on the disk', () => JSON.parse(fs.readFileSync(path.join(home, 'profile/Local State'), 'utf8')).os_crypt?.encrypted_key, 40_000)
  await killApp(page)
  page = await openApp()
  await page.evaluate(`t.go('/patients')`)
  await until('the record after a restart', () => page.evaluate(`document.body.textContent.includes('Offline Test Woman')`))
  await until('the offline bar after a restart', () => page.evaluate(`t.bar().startsWith('Offline · ') || t.fail()`))
  step('is ended by force, reopens offline, and still has her')

  await page.evaluate(`t.go('/'); setTimeout(() => { window.answer = window.prompt('Why?', 'first') }, 0); true`)
  const ask = await attach(url => url.endsWith('/prompt.html'))
  await until('the question', () => ask.evaluate(`document.querySelector('label').textContent === 'Why?' && document.querySelector('input').value === 'first'`))
  ask.evaluate(`document.querySelector('input').value = 'second'; document.querySelector('button[type=submit]').click()`).catch(() => {})
  await until('the answer', () => page.evaluate(`window.answer === 'second'`))
  step('asks questions in its own window (prompt)')

  await page.evaluate(`t.go('/patients')`) // the first page has no bar
  await startServer()
  assert.equal(php(`echo $db->get("SELECT COUNT(*) AS n FROM patients")["n"];`), '0')
  await until('synchronising by itself', () => page.evaluate(`t.bar().startsWith('Up to date') || t.fail()`), 90_000) // it tries every minute
  assert.equal(php(`echo $db->get("SELECT COUNT(*) AS n FROM patients")["n"];`), '1')
  step('sends her to the server by itself when the server is back')

  const unexpected = page.errors.filter(e => !/ERR_(CONNECTION|INTERNET|NAME)/.test(e))
  assert.deepEqual(unexpected, [])
  step('no errors in the pages')
  await page.send('Browser.close').catch(() => {})
  await ended(program); program = null
  console.log('\nAll passed.')
} finally {
  program?.kill(); await ended(program)
  await stopServer()
  await sleep(500)
  try { fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }) } catch { console.log(`Left behind: ${home}`) }
}
