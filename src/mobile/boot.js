// Starts the Windows app: connects the offline engine to the computer (src/lib/platform.js says what for).

import { firePlatform, platform } from '../lib/platform.js'
import { signalSignedOut } from '../lib/api.js'
import { enrichPatient } from '../lib/assess.js'
import { normalizeSettings } from '../lib/settings.js'
import { NetworkError, createEngine } from './engine.js'
import { openStore } from './store.js'
import { SignInNote, SyncBar, SyncPage } from './Sync.jsx'
import './fonts.css'
import './mobile.css'

const Device = window.mhraDesktop // desktop/preload.cjs, desktop/main.cjs
const device = 'computer'

async function http({ method, path, headers = {}, body }) {
  if (!navigator.onLine) throw new NetworkError()
  let r
  try {
    r = await Device.request({
      method, path, body: body === undefined ? undefined : JSON.stringify(body),
      headers: { Accept: 'application/json', 'X-Requested-With': 'mhra', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
    })
  } catch { throw new NetworkError('The server cannot be reached.') }
  if (r.binary) return { status: r.status, dataUrl: `data:${r.type};base64,${r.body}` }
  let json
  // A Wi-Fi sign-in page or a proxy answered instead of our server
  try { json = JSON.parse(r.body) } catch { throw new NetworkError('The server cannot be reached.') }
  return { status: r.status, json }
}

const toBase64 = blob => new Promise((resolve, reject) => {
  const f = new FileReader()
  f.onload = () => resolve(String(f.result).split(',')[1] || '')
  f.onerror = () => reject(f.error)
  f.readAsDataURL(blob)
})

export async function boot() {
  const store = openStore()
  const engine = createEngine({
    http, store, device,
    clearSession: () => Device.clearSession(),
    stillHigh: (p, settings) => enrichPatient(p, normalizeSettings(settings)).assessment.level === 'high',
  })
  navigator.storage?.persist?.().catch(() => {})

  Object.assign(platform, {
    device, engine, SyncBar, SyncPage, SignInNote,
    request: engine.handle,
    unsent: () => engine.state().pending,
    async saveFile(blob, name) {
      try {
        const r = await Device.saveFile({ name, mime: blob.type.split(';')[0] || 'application/octet-stream', data: await toBase64(blob) })
        if (r.where === 'Downloads') firePlatform('toast', { message: `Saved in the ${device}'s Downloads folder: ${r.name || name}`, tone: 'success' })
      } catch (err) {
        firePlatform('toast', { message: err.message, tone: 'error' })
        throw err
      }
    },
    /** An account picture, kept on the device (its address changes when the picture does). */
    async photo(url) {
      const key = `photo/${url}`
      const kept = await store.get(key)
      if (kept) return kept
      const r = await http({ method: 'GET', path: url })
      if (!r.dataUrl) throw new Error('No picture')
      await store.write([[key, r.dataUrl]])
      return r.dataUrl
    },
  })
  window.print = () => { Device.print({ title: document.title }) }
  window.confirm = Device.confirm
  window.prompt = Device.prompt
  engine.on(e => { if (e.type === 'state') Device.setPending(engine.state().pending) })
  window.addEventListener('focus', () => engine.wake()) // the window counts as visible even when minimised

  engine.on(e => {
    if (e.type === 'signed-out') signalSignedOut()
    else firePlatform(e.type, e)
  })
  // Synchronise when the internet returns, when the app comes back to the front, and now and then in between
  window.addEventListener('online', () => engine.sync({ pull: true }))
  window.addEventListener('offline', () => engine.sync())
  document.addEventListener('visibilitychange', () => { if (!document.hidden) engine.wake() })
  let ticks = 0
  setInterval(() => {
    if (document.hidden || !navigator.onLine) return
    ticks++
    const s = engine.state()
    if (s.signedIn && (s.pending || s.offline || ticks % 10 === 0)) engine.sync({ pull: ticks % 10 === 0 })
  }, 60_000)

  await engine.restore().catch(err => console.error('restore', err))
  engine.sync({ pull: true })
}
