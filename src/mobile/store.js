// The phone's own database: a small key → value store in IndexedDB. Unlike src/lib/storage.js it never
// falls back to memory: if a record cannot be written to the phone, the person must be told.

const DB = 'mhra-offline', STORE = 'kv'

export function openStore(idb = globalThis.indexedDB, name = DB) {
  let opening = null
  const open = () => (opening ||= new Promise((resolve, reject) => {
    const req = idb.open(name, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => { opening = null; reject(req.error) }
  }))
  return {
    async get(key) {
      const db = await open()
      return new Promise((resolve, reject) => {
        const r = db.transaction(STORE).objectStore(STORE).get(key)
        r.onsuccess = () => resolve(r.result)
        r.onerror = () => reject(r.error)
      })
    },
    /** Every value whose key starts with `prefix`. */
    async list(prefix) {
      const db = await open()
      return new Promise((resolve, reject) => {
        const r = db.transaction(STORE).objectStore(STORE).getAll(IDBKeyRangeOf(prefix))
        r.onsuccess = () => resolve(r.result)
        r.onerror = () => reject(r.error)
      })
    },
    /** Writes [[key, value], …] together, all or nothing; an undefined value deletes the key. */
    async write(pairs) {
      if (!pairs.length) return
      const db = await open()
      await new Promise((resolve, reject) => {
        const t = db.transaction(STORE, 'readwrite', { durability: 'strict' })
        const s = t.objectStore(STORE)
        for (const [k, v] of pairs) { if (v === undefined) s.delete(k); else s.put(v, k) }
        t.oncomplete = () => resolve()
        t.onerror = t.onabort = () => reject(t.error || new Error('The data could not be stored'))
      })
    },
    async deletePrefix(prefix) {
      const db = await open()
      await new Promise((resolve, reject) => {
        const t = db.transaction(STORE, 'readwrite')
        t.objectStore(STORE).delete(IDBKeyRangeOf(prefix))
        t.oncomplete = () => resolve()
        t.onerror = t.onabort = () => reject(t.error)
      })
    },
  }
}
const IDBKeyRangeOf = prefix => globalThis.IDBKeyRange.bound(prefix, `${prefix}\uffff`)
