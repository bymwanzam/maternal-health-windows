// The Windows app: shows the website's own pages (built into www/) in a window and does what a page cannot:
//   • calls the website's server. The sign-in cookie stays on this side, encrypted by Windows; the page never sees it.
//   • saves exports in the Downloads folder, and prints.
// Records, the queue of unsent changes and synchronising are in src/mobile/ (the Android project has its own copy).

const { app, BrowserWindow, Menu, dialog, ipcMain, net, protocol, safeStorage, session, shell } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const SERVER = require('./package.json').serverUrl
const WWW = path.join(__dirname, 'www')
const ORIGIN = 'app://mhra' // never change this: the records on the computer belong to this address
const CONNECT_MS = 15_000, TOTAL_MS = 75_000
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.geojson': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2',
}
const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "font-src 'self' data:",
  "img-src 'self' data: blob: https:", "connect-src 'self' data: blob: https:", "frame-src 'self' blob:", "object-src 'none'", "base-uri 'self'",
].join('; ')

let win = null, pending = 0, closing = false, question = null

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }])

// ── The pages ──
async function servePage(request) {
  const url = new URL(request.url)
  let file
  try { file = path.normalize(path.join(WWW, decodeURIComponent(url.pathname))) } catch { return new Response('Bad address', { status: 400 }) }
  if (url.host !== 'mhra' || (file !== WWW && !file.startsWith(WWW + path.sep))) return new Response('Not found', { status: 404 })
  if (!path.extname(file)) file = path.join(WWW, 'index.html') // /patients/123 is a page of the app, not a file
  try {
    return new Response(await fs.promises.readFile(file), {
      headers: { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff' },
    })
  } catch { return new Response('Not found', { status: 404 }) }
}

// ── The server session ──
const cookieFile = () => path.join(app.getPath('userData'), 'session.bin')
let cookie // undefined: not read yet
function getCookie() {
  if (cookie === undefined) {
    try { cookie = safeStorage.decryptString(fs.readFileSync(cookieFile())) } catch { cookie = '' }
  }
  return cookie
}
function setCookie(value) {
  if (value === getCookie()) return
  cookie = value
  try {
    if (value && safeStorage.isEncryptionAvailable()) fs.writeFileSync(cookieFile(), safeStorage.encryptString(value))
    else fs.rmSync(cookieFile(), { force: true })
  } catch (err) { console.error('session', err.message) } // it still works until the app is closed
}
function takeCookie(lines) {
  for (const line of [].concat(lines || [])) {
    const pair = line.split(';', 1)[0].trim()
    if (!pair.startsWith('mhra_session=')) continue
    const value = pair.slice('mhra_session='.length)
    setCookie(!value || value === 'deleted' ? '' : pair)
  }
}

/** { path, method, headers, body } → { status, body, type } (pictures: body is base64, binary = true). */
function request({ path: address, method = 'GET', headers = {}, body }) {
  return new Promise((resolve, reject) => {
    if (typeof address !== 'string' || !/^\/(?![/\\])/.test(address)) throw new Error('Bad address')
    // net uses the proxy settings of Windows. Redirects are refused: the cookie only ever goes to our own server.
    const r = net.request({ url: SERVER + address, method, redirect: 'error', useSessionCookies: false, credentials: 'omit', cache: 'no-store' })
    const failed = () => { clearTimeout(connect); clearTimeout(total); reject(new Error('Cannot reach the server')) }
    const stop = () => { failed(); r.abort() }
    const connect = setTimeout(stop, body === undefined ? CONNECT_MS : TOTAL_MS), total = setTimeout(stop, TOTAL_MS)
    for (const [k, v] of Object.entries(headers)) r.setHeader(k, String(v))
    if (getCookie()) r.setHeader('Cookie', getCookie())
    r.on('error', failed)
    r.on('response', res => {
      clearTimeout(connect)
      takeCookie(res.headers['set-cookie'])
      const parts = []
      res.on('data', d => parts.push(d))
      res.on('error', failed)
      res.on('aborted', failed)
      res.on('end', () => {
        clearTimeout(total)
        const type = [].concat(res.headers['content-type'] || '')[0] || '', binary = type.startsWith('image/')
        resolve({ status: res.statusCode, type, binary, body: Buffer.concat(parts).toString(binary ? 'base64' : 'utf8') })
      })
    })
    r.end(body === undefined ? undefined : Buffer.from(body, 'utf8'))
  })
}

/** Saves in Downloads, never over an existing file: "report.pdf", "report (1).pdf", … */
async function saveFile({ name, data }) {
  const clean = path.basename(String(name || 'file').replace(/[\\/:*?"<>|\x00-\x1f]/g, '-')).replace(/[. ]+$/, '') || 'file'
  const { name: stem, ext } = path.parse(clean)
  const bytes = Buffer.from(data, 'base64')
  for (let i = 0; i < 1000; i++) {
    const file = i ? `${stem} (${i})${ext}` : clean
    try {
      await fs.promises.writeFile(path.join(app.getPath('downloads'), file), bytes, { flag: 'wx' })
      return { where: 'Downloads', name: file }
    } catch (err) {
      if (err.code !== 'EEXIST') throw new Error(`The file could not be saved: ${err.message}`)
    }
  }
  throw new Error('The file could not be saved: too many files with this name in Downloads.')
}

const print = () => new Promise(resolve => {
  win.webContents.print({ printBackground: true, pageSize: 'A4' }, () => resolve())
})

// ── Questions ──
async function confirm(message) {
  const r = await dialog.showMessageBox(win, { type: 'question', title: 'Maternal Health', message, buttons: ['OK', 'Cancel'], defaultId: 0, cancelId: 1, noLink: true })
  return r.response === 0
}
function prompt(message, value) {
  return new Promise(resolve => {
    const w = new BrowserWindow({
      parent: win, modal: true, width: 480, height: 260, useContentSize: true, resizable: false, minimizable: false, maximizable: false, title: 'Maternal Health',
      webPreferences: { preload: path.join(__dirname, 'prompt-preload.cjs'), sandbox: true, contextIsolation: true, spellcheck: false },
    })
    let answer = null
    question = { message, value, id: w.webContents.id, done: v => { answer = v; w.close() } }
    w.setMenu(null)
    w.on('closed', () => { question = null; resolve(answer) })
    w.loadFile(path.join(__dirname, 'prompt.html'))
  })
}

// ── What the pages may ask (preload.cjs) ──
const fromApp = e => e.sender === win?.webContents && e.senderFrame?.url.startsWith(`${ORIGIN}/`)
const fromPrompt = e => question && e.sender.id === question.id
function answers(name, fn) {
  ipcMain.handle(name, (e, ...args) => { if (!fromApp(e)) throw new Error('Not allowed'); return fn(...args) })
}
function answersNow(name, fallback, fn) {
  ipcMain.on(name, (e, ...args) => {
    if (!fromApp(e)) { e.returnValue = fallback; return }
    fn(...args).then(v => { e.returnValue = v }, () => { e.returnValue = fallback })
  })
}
answers('request', request)
answers('clear-session', () => setCookie(''))
answers('save-file', saveFile)
answers('print', print)
answersNow('confirm', false, confirm)
answersNow('prompt', null, prompt)
ipcMain.on('pending', (e, n) => { if (fromApp(e)) pending = Number(n) || 0 })
ipcMain.handle('prompt-question', e => (fromPrompt(e) ? { message: question.message, value: question.value } : null))
ipcMain.on('prompt-answer', (e, v) => { if (fromPrompt(e)) question.done(v == null ? null : String(v)) })

// ── The window ──
function menu() {
  const history = () => win.webContents.navigationHistory
  return Menu.buildFromTemplate([
    { label: '&File', submenu: [{ label: 'Print…', accelerator: 'Ctrl+P', click: print }, { type: 'separator' }, { role: 'quit', label: 'Exit' }] },
    { role: 'editMenu' },
    { label: '&View', submenu: [
      { label: 'Back', accelerator: 'Alt+Left', click: () => history().goBack() },
      { label: 'Forward', accelerator: 'Alt+Right', click: () => history().goForward() },
      { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' },
    ] },
    { label: '&Help', submenu: [{ label: 'About', click: () => dialog.showMessageBox(win, { type: 'info', title: 'Maternal Health', message: `Maternal Health ${app.getVersion()}`, detail: `Server: ${SERVER}\nRecords on this computer: ${app.getPath('userData')}` }) }] },
  ])
}

function openOutside(url) {
  if (/^(https:|mailto:)/i.test(url)) shell.openExternal(url).catch(() => {})
}

function openWindow() {
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 380, minHeight: 500, show: false, backgroundColor: '#0a3529', autoHideMenuBar: true, title: 'Maternal Health',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false,
      backgroundThrottling: false, // keep synchronising while the window is minimised
    },
  })
  win.once('ready-to-show', () => { win.maximize(); win.show() })
  win.on('close', e => {
    if (closing || !pending) return
    e.preventDefault()
    dialog.showMessageBox(win, {
      type: 'warning', title: 'Maternal Health', noLink: true, buttons: ['Keep open', 'Close'], defaultId: 0, cancelId: 0,
      message: `${pending} change${pending === 1 ? ' has' : 's have'} not been sent to the server yet.`,
      detail: 'Nothing is lost: they are saved on this computer. They are sent only while the app is open and connected to the internet.',
    }).then(r => { if (r.response === 1) { closing = true; win.close() } })
  })
  win.on('query-session-end', () => { closing = true }) // Windows is shutting down: do not hold it up
  win.on('closed', () => { win = null })
  win.webContents.setWindowOpenHandler(({ url }) => { openOutside(url); return { action: 'deny' } })
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(`${ORIGIN}/`)) { e.preventDefault(); openOutside(url) } })
  win.webContents.on('context-menu', (_, p) => {
    if (!p.isEditable && !p.selectionText) return
    Menu.buildFromTemplate([...(p.isEditable ? [{ role: 'cut' }] : []), { role: 'copy' }, ...(p.isEditable ? [{ role: 'paste' }] : []), { role: 'selectAll' }]).popup({ window: win })
  })
  win.loadURL(`${ORIGIN}/`)
}

app.setAppUserModelId('online.rhduer.anc')
if (!app.requestSingleInstanceLock()) app.quit() // two windows would each have their own idea of the queue
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus() } })
  app.on('window-all-closed', () => app.quit())
  app.whenReady().then(() => {
    protocol.handle('app', servePage)
    const allowed = new Set(['persistent-storage', 'clipboard-sanitized-write', 'fullscreen'])
    session.defaultSession.setPermissionRequestHandler((_, permission, done) => done(allowed.has(permission)))
    session.defaultSession.setPermissionCheckHandler((_, permission) => allowed.has(permission))
    // The street map refuses pictures asked for without saying for which website
    session.defaultSession.webRequest.onBeforeSendHeaders({ urls: ['https://tile.openstreetmap.org/*'] }, (d, done) => {
      done({ requestHeaders: { ...d.requestHeaders, Referer: `${SERVER}/` } })
    })
    Menu.setApplicationMenu(menu())
    openWindow()
  })
}
