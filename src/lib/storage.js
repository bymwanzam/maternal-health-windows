// Tiny IndexedDB key/value store (falls back to memory if IndexedDB is unavailable).
// IndexedDB is used instead of localStorage because a large import can be several MB.

const DB_NAME = 'mhra'
const STORE = 'kv'
let dbPromise = null
const memory = new Map()

function openDb() {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB unavailable'))
    const req = indexedDB.open(DB_NAME, 1)
    // Never leave the app on "Loading…" if storage is blocked (e.g. another tab holds an upgrade).
    const timer = setTimeout(() => reject(new Error('IndexedDB did not open in time')), 4000)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => { clearTimeout(timer); resolve(req.result) }
    req.onerror = () => { clearTimeout(timer); reject(req.error) }
  })
  dbPromise.catch(() => { dbPromise = null })
  return dbPromise
}

function tx(mode, fn) {
  return openDb().then(db => new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode)
    const req = fn(t.objectStore(STORE))
    t.oncomplete = () => resolve(req?.result)
    t.onerror = () => reject(t.error)
  }))
}

export async function getItem(key, fallback = null) {
  try {
    const value = await tx('readonly', s => s.get(key))
    return value === undefined ? fallback : value
  } catch {
    return memory.has(key) ? memory.get(key) : fallback
  }
}

export async function setItem(key, value) {
  try {
    await tx('readwrite', s => s.put(value, key))
  } catch {
    memory.set(key, value)
  }
}

// Small helpers for session/local storage (connection details).
export function readLocal(key, fallback = null, area = 'local') {
  try {
    const store = area === 'session' ? sessionStorage : localStorage
    const raw = store.getItem(key)
    return raw == null ? fallback : JSON.parse(raw)
  } catch {
    return fallback
  }
}

export function writeLocal(key, value, area = 'local') {
  try {
    const store = area === 'session' ? sessionStorage : localStorage
    if (value == null) store.removeItem(key)
    else store.setItem(key, JSON.stringify(value))
  } catch { /* storage blocked */ }
}
