// Browser side of the SMS notifications. The LetsFish credentials stay on the server;
// the page only sends case summaries (no names or phone numbers) to /sms-api.

import { api } from './api.js'

const PIN_KEY = 'mhra.smsAdminPin'
export const getPin = () => { try { return sessionStorage.getItem(PIN_KEY) || '' } catch { return '' } }
export const setPinMemory = pin => { try { pin ? sessionStorage.setItem(PIN_KEY, pin) : sessionStorage.removeItem(PIN_KEY) } catch { /* storage blocked */ } }

export async function smsApi(path, { method = 'GET', body, admin = false } = {}) {
  return api(`/sms-api${path}`, { method, body, headers: admin ? { 'X-Admin-Pin': getPin() } : {} })
}

/** A short, stable case reference without personal details. */
export function caseRef(p) {
  return p.externalId || p.sourceId || `MHRA-${String(p.id || '').replace(/^p_/, '').slice(0, 6).toUpperCase()}`
}

/** Case summary sent to the server: where it was recorded and why it is high risk — no name or phone. */
export function caseFromPatient(p) {
  const latest = (p.visits || [])[p.visits.length - 1]
  return {
    caseId: p.id,
    ref: caseRef(p),
    district: p.district || '',
    subdistrict: p.subdistrict || '',
    facility: p.facility || '',
    score: p.assessment?.score ?? null,
    factors: (p.assessment?.rules || []).slice().sort((a, b) => b.score - a.score).map(r => r.message.split(' — ')[0]),
    date: latest?.date || p.enrollmentDate || new Date().toISOString().slice(0, 10),
  }
}

/** Import summary rows: high-risk cases per district and facility. */
export function digestRows(patients) {
  const map = new Map()
  patients.forEach(p => {
    const key = `${p.district}|${p.facility}`
    const row = map.get(key) || { district: p.district, facility: p.facility || 'Unknown facility', count: 0, caseIds: [] }
    row.count++
    row.caseIds.push(p.id)
    map.set(key, row)
  })
  return [...map.values()].filter(r => r.district)
}

export const ROLE_TITLES = {
  ddhs: 'District Director of Health Services (DDHS)', dphn: 'District Public Health Nurse (DPHN)',
  mw1: 'Standby midwife 1', mw2: 'Standby midwife 2', mw3: 'Standby midwife 3',
  rdhs: 'Regional Director of Health Services (RDHS)', ddph: 'Deputy Director of Public Health (DDPH)',
  ddcc: 'Deputy Director of Clinical Care (DDCC)', rmdc: 'Maternal death coordinator / RPHN',
}
/** Regional health directorate: quarterly maternal death follow-up reminders. Stored as officers["region:<name>"]. */
export const REGION_ROLES = ['rdhs', 'ddph', 'ddcc', 'rmdc']
export const LABOUR_ROLES = ['ddhs', 'dphn', 'mw1', 'mw2', 'mw3']

/** Short labour case reference without personal details. */
export const labourRef = rec => rec.hospitalNo || `LAB-${String(rec.id || '').replace(/^l_/, '').slice(0, 6).toUpperCase()}`

/** Short clause of a finding: "Temperature 38.1 °C — fever in labour (…)" → "Temperature 38.1 °C". */
const clause = s => {
  const t = String(s).split(' — ')[0].split('. ')[0].replace(/\s*\(.*?\)\s*/g, ' ').replace(/\s+/g, ' ').trim()
  return t.length > 60 ? `${t.slice(0, 59).trimEnd()}…` : t
}

/**
 * What the standby team is told about a woman in labour: where she is, the partograph state, the
 * danger/alert findings and the plan, plus the midwife's phone so that they can call back. No name.
 */
export function labourCase(rec, user) {
  const a = rec.assessment || {}
  const serious = (a.findings || []).filter(f => f.severity !== 'info')
  return {
    caseId: rec.id,
    ref: labourRef(rec),
    district: rec.district || '',
    subdistrict: rec.subdistrict || '',
    facility: rec.facility || '',
    gravida: rec.gravida ?? null,
    parity: rec.parity ?? null,
    dilatation: a.dilatation ?? null,
    hoursActive: a.hoursActive || 0,
    level: a.level === 'danger' ? 'danger' : 'alert',
    findings: serious.slice(0, 3).map(f => clause(f.message)),
    actions: (a.actions || []).filter(x => x.key !== 'continue').slice(0, 2).map(x => x.label),
    contact: user?.phone || '',
  }
}
