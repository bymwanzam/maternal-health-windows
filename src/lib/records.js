// Record helpers: ids, keys, value parsing and merging imported data into the store.

export function uid(prefix = 'id') {
  const rand = typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
    : Math.random().toString(36).slice(2, 14)
  return `${prefix}_${rand}`
}

export const norm = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')

/** Stable key used to recognise the same woman across imports. */
export function patientKey(p) {
  if (p.source === 'dhims2' && p.sourceId) return `dhims2:${p.sourceId}`
  if (p.externalId) return `ext:${norm(p.externalId)}`
  return `nm:${norm(p.name)}|${norm(p.village)}|${p.age ?? ''}`
}

export function toNumber(v) {
  if (v === '' || v == null) return null
  const n = Number(String(v).replace(',', '.').trim())
  return Number.isNaN(n) ? null : n
}

export function toBool(v) {
  if (typeof v === 'boolean') return v
  return ['yes', 'y', 'true', '1', 'given', 'x'].includes(String(v ?? '').trim().toLowerCase())
}

export function toList(v) {
  if (Array.isArray(v)) return v.map(s => String(s).trim()).filter(Boolean)
  return String(v ?? '')
    .split(/[,;|\n]/)
    .map(s => s.trim())
    .filter(s => s && !['none', 'no', 'nil', 'n/a', '-'].includes(s.toLowerCase()))
}

const pad = n => String(n).padStart(2, '0')
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

/**
 * Parses dates from Excel/DHIS2/forms into YYYY-MM-DD.
 * Accepts Date objects, Excel serial numbers, ISO strings and day-first
 * strings such as 12/03/2026 or 12-03-2026 (as used in Ghana).
 */
export function toIsoDate(v) {
  if (v == null || v === '') return null
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : iso(v)
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    const d = new Date(Math.round((v - 25569) * 86400000))
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
  }
  const s = String(v).trim()
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/)
  if (m) {
    const year = m[3].length === 2 ? `20${m[3]}` : m[3]
    const day = Number(m[1]), month = Number(m[2])
    if (month > 12 && day <= 12) return `${year}-${pad(day)}-${pad(month)}` // was month-first
    return `${year}-${pad(month)}-${pad(day)}`
  }
  const d = new Date(s)
  return Number.isNaN(d.getTime()) ? null : iso(d)
}

function mergeVisits(existing = [], incoming = []) {
  const byKey = new Map(existing.map(v => [v.sourceId || v.date, v]))
  incoming.forEach(v => {
    const k = v.sourceId || v.date
    const prev = byKey.get(k)
    byKey.set(k, prev ? { ...prev, ...v, id: prev.id } : { ...v, id: v.id || uid('v') })
  })
  return [...byKey.values()]
}

/**
 * Merge imported patients into the existing list.
 * mode 'merge'   → same woman: update details, add/replace visits (matched by date or source event id)
 * mode 'replace' → drop all existing records from the same source first
 */
export function mergePatients(existing, incoming, { mode = 'merge', source } = {}) {
  const base = mode === 'replace' && source ? existing.filter(p => p.source !== source) : [...existing]
  const index = new Map(base.map((p, i) => [patientKey(p), i]))
  const now = new Date().toISOString()
  let added = 0, updated = 0, visits = 0

  incoming.forEach(p => {
    const key = patientKey(p)
    visits += p.visits?.length ?? 0
    if (index.has(key)) {
      const i = index.get(key)
      const prev = base[i]
      const details = Object.fromEntries(Object.entries(p).filter(([k, v]) => k !== 'source' && k !== 'visits' && v !== null && v !== '' && v !== undefined))
      if (p.household) {
        const incoming = Object.fromEntries(Object.entries(p.household).filter(([, v]) => v !== null && v !== '' && v !== undefined))
        details.household = { ...(prev.household || {}), ...incoming }
      }
      base[i] = { ...prev, ...details, id: prev.id, visits: mergeVisits(prev.visits, p.visits), updatedAt: now }
      updated++
    } else {
      const rec = {
        ...p,
        id: p.id || uid('p'),
        visits: mergeVisits([], p.visits),
        createdAt: now,
        updatedAt: now,
      }
      index.set(key, base.length)
      base.push(rec)
      added++
    }
  })
  return { patients: base, added, updated, visits }
}
