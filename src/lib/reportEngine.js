// One-page monthly ANC risk report — calculation logic only (no DOM, no React), unit-tested.
// Ported from the district-report prototype (report-engine.js) and adapted to this app's records.
//
// Unit of analysis: women whose BOOKING (first) visit falls in the selected month.
// Trend: the 6 months ending on the selected month.
// Risk level: the app's own stored assessment (patient.assessment), so the report matches the
// Dashboard and Risk alerts. Records without one are scored with the prototype's booking rules.

import { RULE_LABELS } from './constants.js'

export const CONFIG = {
  bpSys: 140, bpDia: 90,
  earlyWeek: 13,            // first visit at or before this week = early booking
  hbAnaemia: 11, hbSevere: 7,
  highScore: 50, moderateScore: 15, // fallback scoring only (records without a stored assessment)
  trendMonths: 6,
  earlyTarget: 50,          // %; amber below 50, red below 40
  earlyRed: 40,
  malariaAmber: 10, malariaRed: 20,
  anaemiaAmber: 30, anaemiaRed: 40,
  htnAlert: 10,
  missedWindowDays: 30,     // missed within the last 30 days
  maxGA: 41,                // estimated GA must be under 41 weeks (still pregnant)
  maxRows: 10,              // facility table rows, the rest grouped as "Other"
  bookedDropAmber: 20,      // % fall in bookings vs last month → amber
  highRiseAmber: 5, highRiseRed: 10, // percentage-point rise in high-risk % → amber / red
  missedAmber: 1, missedRed: 5,
}

const women = n => `${n} high-risk ${n === 1 ? 'woman' : 'women'}`
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
export const monthName = m => `${MONTHS[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}`
export const monthShort = m => MONTHS[+m.slice(5, 7) - 1].slice(0, 3)
export const prettyDate = d => `${+d.slice(8, 10)} ${MONTHS[+d.slice(5, 7) - 1].slice(0, 3)} ${d.slice(0, 4)}`

export function shiftMonth(m, d) {
  let [y, mo] = m.split('-').map(Number)
  mo += d
  while (mo < 1) { mo += 12; y-- }
  while (mo > 12) { mo -= 12; y++ }
  return `${y}-${String(mo).padStart(2, '0')}`
}
export const lastDayOfMonth = m => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10) }
const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5)
export const pct = (a, b) => (b ? Math.round((a / b) * 100) : null)
const num = v => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v))

// Malaria: "Not tested" / "Not done" / empty are excluded from the denominator.
export const isTested = m => !!m && String(m).trim() !== '' && !/not/i.test(m)
export const isPositive = m => /^pos/i.test(String(m || '').trim())

// ── Fallback booking assessment (prototype rules) ──────────────────────────
const FALLBACK_POINTS = { danger: 50, malaria: 40, severeAnaemia: 40, htn: 35, late: 20, anaemia: 20, prevComp: 15, age: 10, parity: 10 }
const FALLBACK_LABELS = {
  danger: 'Danger signs', malaria: 'Active malaria infection', severeAnaemia: 'Severe anaemia', htn: 'Hypertension',
  late: 'Late ANC booking', anaemia: 'Anaemia', prevComp: 'Previous obstetric complication', age: 'Maternal age', parity: 'Grand multiparity',
}
const HIGH_CODES = new Set(['danger', 'malaria', 'severeAnaemia', 'htn'])

/** Prototype rule: high if malaria +, BP ≥ 140/90, Hb < 7 or a danger sign, OR score ≥ 50; moderate if score ≥ 15. */
export function assessBooking(w, b) {
  const codes = []
  if (b.danger_signs?.length) codes.push('danger')
  if (isPositive(b.malaria)) codes.push('malaria')
  if (b.hb != null && b.hb < CONFIG.hbSevere) codes.push('severeAnaemia')
  else if (b.hb != null && b.hb < CONFIG.hbAnaemia) codes.push('anaemia')
  if ((b.sbp != null && b.sbp >= CONFIG.bpSys) || (b.dbp != null && b.dbp >= CONFIG.bpDia)) codes.push('htn')
  if (b.ga != null && b.ga > CONFIG.earlyWeek) codes.push('late')
  if (w.prev_complication && !/^none$/i.test(w.prev_complication)) codes.push('prevComp')
  if (w.age != null && (w.age < 18 || w.age > 35)) codes.push('age')
  if (w.parity != null && w.parity >= 5) codes.push('parity')
  const score = codes.reduce((s, c) => s + FALLBACK_POINTS[c], 0)
  const anyHigh = codes.some(c => HIGH_CODES.has(c))
  const level = anyHigh || score >= CONFIG.highScore ? 'high' : score >= CONFIG.moderateScore ? 'moderate' : 'low'
  return { score, level, factors: codes.map(code => ({ code, label: FALLBACK_LABELS[code], severity: HIGH_CODES.has(code) ? 'high' : 'moderate' })) }
}

/** Uses the stored assessment when present ('normal' is reported as 'low'). */
export function riskOf(w, booking) {
  const a = w.risk
  if (a && a.level) {
    return {
      score: a.score ?? 0,
      level: a.level === 'normal' ? 'low' : a.level,
      factors: (a.factors || []).map(f => ({ code: f.code, label: f.label || f.code, severity: f.severity || 'moderate' })),
    }
  }
  return assessBooking(w, booking)
}

// ── Map an app patient record to the report record shape ───────────────────
export function toReportRecord(p) {
  const visits = (p.visits || []).filter(v => v.date).map(v => ({
    date: String(v.date).slice(0, 10),
    ga: num(v.gestationalAge),
    sbp: num(v.bpSystolic),
    dbp: num(v.bpDiastolic),
    hb: num(v.haemoglobin),
    weight: num(v.weight),
    malaria: v.malariaResult || '',
    next_visit: v.nextVisitDate ? String(v.nextVisitDate).slice(0, 10) : null,
    supplements: { iron: !!v.ironGiven, folic: !!v.folicGiven },
    danger_signs: v.dangerSigns || [],
  }))
  return {
    age: num(p.age),
    parity: num(p.parity),
    community: p.village || '',
    prev_complication: p.previousComplications || 'None',
    facility: (p.facility || '').trim(),
    district: (p.district || '').trim(),
    visits,
    risk: p.assessment ? {
      score: p.assessment.score,
      level: p.assessment.level,
      factors: (p.assessment.rules || []).map(r => ({
        code: r.id,
        label: (RULE_LABELS[r.id] || r.id).replace(/\s*\(.*\)$/, ''),
        severity: r.severity,
      })),
    } : null,
  }
}

// ── Indicators ─────────────────────────────────────────────────────────────
/** Month-on-month change; null when either side is missing. */
export function change(cur, prev) {
  if (cur == null || prev == null) return null
  const diff = cur - prev
  return { diff, dir: diff > 0 ? 'up' : diff < 0 ? 'down' : 'same' }
}

export function metrics(list) {
  const n = list.length
  const withGA = list.filter(w => w.booking.ga != null)
  const early = withGA.filter(w => w.booking.ga <= CONFIG.earlyWeek).length
  const tested = list.filter(w => isTested(w.booking.malaria))
  const malariaPos = tested.filter(w => isPositive(w.booking.malaria)).length
  const withHb = list.filter(w => w.booking.hb != null)
  const anaemic = withHb.filter(w => w.booking.hb < CONFIG.hbAnaemia).length
  const withBp = list.filter(w => w.booking.sbp != null || w.booking.dbp != null)
  const htn = withBp.filter(w => (w.booking.sbp ?? 0) >= CONFIG.bpSys || (w.booking.dbp ?? 0) >= CONFIG.bpDia).length
  const high = list.filter(w => w.risk.level === 'high').length
  const moderate = list.filter(w => w.risk.level === 'moderate').length
  const supp = list.filter(w => w.booking.supplements?.iron && w.booking.supplements?.folic).length
  const factors = {}
  list.forEach(w => w.risk.factors.forEach(f => {
    factors[f.code] ||= { code: f.code, label: f.label, severity: f.severity, count: 0 }
    factors[f.code].count++
  }))
  return {
    n, high, moderate, low: n - high - moderate, highPct: pct(high, n),
    gaKnown: withGA.length, early, earlyPct: pct(early, withGA.length),
    malariaTested: tested.length, malariaPos, malariaPct: pct(malariaPos, tested.length),
    hbKnown: withHb.length, anaemic, anaemiaPct: pct(anaemic, withHb.length),
    severeAnaemia: withHb.filter(w => w.booking.hb < CONFIG.hbSevere).length,
    htnPct: pct(htn, withBp.length),
    suppPct: pct(supp, n),
    factors,
  }
}

/**
 * Missed visit: the latest visit's next_visit date has passed (no later visit exists by definition),
 * estimated GA is under 41 weeks, and the missed date is within the last 30 days of `asOf`.
 * Returns { missed, overdueDays, estGA }.
 */
export function missedVisit(w, asOf) {
  // Only visits on or before asOf count, so past months are evaluated as they stood then.
  const seen = w.visits.filter(v => v.date <= asOf)
  if (!seen.length) return { missed: false, overdueDays: 0, estGA: null }
  const last = seen[seen.length - 1]
  const nv = last.next_visit
  const anchor = seen[0].ga != null ? seen[0] : [...seen].reverse().find(v => v.ga != null)
  const estGA = anchor ? anchor.ga + days(anchor.date, asOf) / 7 : null
  const overdueDays = nv && nv < asOf ? days(nv, asOf) : 0
  const stillPregnant = estGA == null || estGA < CONFIG.maxGA
  return { missed: stillPregnant && overdueDays > 0 && overdueDays <= CONFIG.missedWindowDays, overdueDays, estGA }
}

function prepare(records) {
  return records.filter(w => w.visits?.length).map(w => {
    const visits = [...w.visits].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    const booking = visits[0]
    return { ...w, visits, booking, bookMonth: booking.date.slice(0, 7), risk: riskOf(w, booking) }
  })
}

const missedHigh = (list, asOf) => list.filter(w => w.risk.level === 'high' && missedVisit(w, asOf).missed).length

// ── Status rules (green / amber / red) ─────────────────────────────────────
export const status = {
  early: v => (v == null ? 'none' : v < CONFIG.earlyRed ? 'red' : v < CONFIG.earlyTarget ? 'amber' : 'green'),
  malaria: v => (v == null ? 'none' : v >= CONFIG.malariaRed ? 'red' : v >= CONFIG.malariaAmber ? 'amber' : 'green'),
  anaemia: v => (v == null ? 'none' : v >= CONFIG.anaemiaRed ? 'red' : v >= CONFIG.anaemiaAmber ? 'amber' : 'green'),
  booked: (n, prev) => (!n ? 'red' : prev && pct(prev - n, prev) >= CONFIG.bookedDropAmber ? 'amber' : 'green'),
  high: (v, prev) => (v == null ? 'none' : prev == null ? 'green' : v - prev >= CONFIG.highRiseRed ? 'red' : v - prev >= CONFIG.highRiseAmber ? 'amber' : 'green'),
  missed: n => (n >= CONFIG.missedRed ? 'red' : n >= CONFIG.missedAmber ? 'amber' : 'green'),
}

// ── The report ─────────────────────────────────────────────────────────────
/**
 * buildReport(patients, { district: 'ALL' | name, month: 'YYYY-MM', today: 'YYYY-MM-DD', region })
 * `patients` are app records (see toReportRecord) or report-shaped records.
 */
export function buildReport(patients, { district = 'ALL', month, today, region = 'Upper East Region' }) {
  const isAppRecord = p => 'assessment' in p || 'village' in p || (p.visits || []).some(v => 'gestationalAge' in v)
  const records = patients.map(p => (isAppRecord(p) ? toReportRecord(p) : p))
  const all = prepare(records)
  const scope = district === 'ALL' ? all : all.filter(w => w.district === district)
  const asOfFor = m => { const end = lastDayOfMonth(m); return end < today ? end : today }
  const asOf = asOfFor(month)
  const prevMonth = shiftMonth(month, -1)

  const months = []
  for (let i = CONFIG.trendMonths - 1; i >= 0; i--) months.push(shiftMonth(month, -i))
  const cohortOf = m => scope.filter(w => w.bookMonth === m)
  const trend = months.map(m => ({ month: m, ...metrics(cohortOf(m)) }))
  const cur = trend[trend.length - 1]
  const prev = trend[trend.length - 2]
  const cohort = cohortOf(month)

  const missedNow = missedHigh(scope, asOf)
  const missedPrev = missedHigh(scope, asOfFor(prevMonth))

  const kpis = [
    { key: 'booked', label: 'Women booked', value: cur.n, unit: '', change: change(cur.n, prev.n), unitChange: '', goodDir: null, status: status.booked(cur.n, prev.n), note: `first ANC visit in ${monthShort(month)}` },
    { key: 'high', label: 'High risk', value: cur.highPct, unit: '%', change: change(cur.highPct, prev.highPct), unitChange: ' pts', goodDir: 'down', status: status.high(cur.highPct, prev.highPct), note: `${cur.high} women` },
    { key: 'early', label: 'Early booking', value: cur.earlyPct, unit: '%', change: change(cur.earlyPct, prev.earlyPct), unitChange: ' pts', goodDir: 'up', status: status.early(cur.earlyPct), note: `≤ week ${CONFIG.earlyWeek} · target ${CONFIG.earlyTarget}%` },
    { key: 'malaria', label: 'Malaria +', value: cur.malariaPct, unit: '%', change: change(cur.malariaPct, prev.malariaPct), unitChange: ' pts', goodDir: 'down', status: status.malaria(cur.malariaPct), note: `${cur.malariaPos} of ${cur.malariaTested} tested` },
    { key: 'anaemia', label: 'Anaemia', value: cur.anaemiaPct, unit: '%', change: change(cur.anaemiaPct, prev.anaemiaPct), unitChange: ' pts', goodDir: 'down', status: status.anaemia(cur.anaemiaPct), note: `Hb < ${CONFIG.hbAnaemia} · ${cur.severeAnaemia} severe` },
    { key: 'missed', label: 'High-risk missed visits', value: missedNow, unit: '', change: change(missedNow, missedPrev), unitChange: '', goodDir: 'down', status: status.missed(missedNow), note: `last ${CONFIG.missedWindowDays} days, as of ${prettyDate(asOf)}` },
  ]

  // Comparison table: facilities in a district, or districts in the region
  const groupBy = district === 'ALL' ? 'district' : 'facility'
  const blank = groupBy === 'district' ? 'No district recorded' : 'No facility recorded'
  const keyOf = w => w[groupBy] || blank
  const keys = [...new Set([...cohort.map(keyOf), ...scope.filter(w => w.risk.level === 'high' && missedVisit(w, asOf).missed).map(keyOf)])]
  let groups = keys.map(key => {
    const members = cohort.filter(w => keyOf(w) === key)
    return { key, members, m: metrics(members), missed: missedHigh(scope.filter(w => keyOf(w) === key), asOf) }
  }).sort((a, b) => b.m.high - a.m.high || b.m.n - a.m.n || b.missed - a.missed || a.key.localeCompare(b.key))
  if (groups.length > CONFIG.maxRows) {
    const keep = groups.slice(0, CONFIG.maxRows - 1)
    const rest = groups.slice(CONFIG.maxRows - 1)
    const members = rest.flatMap(g => g.members)
    keep.push({ key: `Other (${rest.length} ${groupBy === 'district' ? 'districts' : 'facilities'})`, members, m: metrics(members), missed: rest.reduce((s, g) => s + g.missed, 0), other: true })
    groups = keep
  }
  groups = groups.map(({ members, ...g }) => g)

  const factors = Object.values(cur.factors).sort((a, b) => b.count - a.count).slice(0, 5)
    .map(f => ({ ...f, pct: pct(f.count, cur.n) }))

  const dq = {
    n: cohort.length,
    noMalaria: pct(cohort.filter(w => !isTested(w.booking.malaria)).length, cohort.length),
    noHb: pct(cohort.filter(w => w.booking.hb == null).length, cohort.length),
    noGA: pct(cohort.filter(w => w.booking.ga == null).length, cohort.length),
    noNextVisit: pct(cohort.filter(w => !w.booking.next_visit).length, cohort.length),
    noFacility: pct(cohort.filter(w => !w.facility).length, cohort.length),
    excluded: patients.length - records.filter(w => w.visits?.length).length,
  }

  const report = {
    region, district, scopeLabel: district === 'ALL' ? region : district, month, prevMonth, today, asOf,
    groupBy, months, trend, current: cur, previous: prev, kpis, groups, factors, dataQuality: dq,
    missed: { now: missedNow, prev: missedPrev }, config: CONFIG,
  }
  report.headline = headline(report)
  report.actions = actions(report)
  return report
}

// ── Headline (one line, from the data) ─────────────────────────────────────
export function headline(r) {
  const c = r.current, p = r.previous, mon = MONTHS[+r.month.slice(5, 7) - 1]
  if (!c.n) return `No first ANC visits were recorded in ${monthName(r.month)} for ${r.scopeLabel}`
  const top = Object.values(c.factors).sort((a, b) => b.count - a.count)[0]
  const driver = top ? top.label.toLowerCase().replace(/^anc /, 'ANC ') : null
  if (p.n && c.highPct - p.highPct >= 2) return `High-risk bookings rose to ${c.highPct}% in ${mon}${driver ? `, led by ${driver}` : ''}`
  if (p.n && p.highPct - c.highPct >= 2) return `High-risk bookings fell to ${c.highPct}% in ${mon}${r.missed.now ? `; ${women(r.missed.now)} ${r.missed.now === 1 ? 'needs' : 'need'} tracing` : ''}`
  return `${c.highPct}% of ${c.n} new bookings in ${mon} were high risk${driver ? `; ${driver} was the leading factor` : ''}`
}

// ── Up to 4 one-line priority actions ──────────────────────────────────────
export function actions(r) {
  const c = r.current, C = CONFIG, out = []
  if (!c.n) {
    out.push({ level: 'data', text: `Confirm that ${monthName(r.month)} bookings have been entered or uploaded.` })
    if (r.missed.now) out.push({ level: 'urgent', text: `Trace the ${women(r.missed.now)} who missed a visit in the last ${C.missedWindowDays} days.` })
    return out
  }
  const real = r.groups.filter(g => !g.other && g.m.n > 0)
  const names = arr => (arr.length > 1 ? `${arr.slice(0, -1).join(', ')} and ${arr[arr.length - 1]}` : arr[0] || '')
  if (r.missed.now) {
    const worst = [...r.groups].filter(g => !g.other && g.missed).sort((a, b) => b.missed - a.missed)[0]
    out.push({ level: 'urgent', text: `Trace the ${women(r.missed.now)} who missed a visit in the last ${C.missedWindowDays} days${worst ? `; most at ${worst.key}` : ''}.` })
  }
  if (c.malariaPct != null && c.malariaPct >= C.malariaAmber) {
    const top = real.filter(g => g.m.malariaPct != null).sort((a, b) => b.m.malariaPct - a.m.malariaPct).slice(0, 2)
    out.push({ level: c.malariaPct >= C.malariaRed ? 'urgent' : 'high', text: `Malaria positivity ${c.malariaPct}%: check IPTp-SP and ITN supply at ${names(top.map(g => g.key))}.` })
  }
  if (c.earlyPct != null && c.earlyPct < C.earlyTarget) {
    const low = real.filter(g => g.m.earlyPct != null).sort((a, b) => a.m.earlyPct - b.m.earlyPct).slice(0, 2)
    out.push({ level: c.earlyPct < C.earlyRed ? 'urgent' : 'high', text: `Early booking ${c.earlyPct}% (target ${C.earlyTarget}%): step up community outreach around ${names(low.map(g => g.key))}.` })
  }
  if (c.anaemiaPct != null && c.anaemiaPct >= C.anaemiaAmber) {
    const low = real.filter(g => g.m.suppPct != null).sort((a, b) => a.m.suppPct - b.m.suppPct).slice(0, 2)
    out.push({ level: c.anaemiaPct >= C.anaemiaRed ? 'urgent' : 'high', text: `Anaemia ${c.anaemiaPct}%: check iron and folic acid stock first at ${names(low.map(g => g.key))}.` })
  }
  if (c.htnPct != null && c.htnPct >= C.htnAlert) {
    const top = real.filter(g => g.m.htnPct != null).sort((a, b) => b.m.htnPct - a.m.htnPct).slice(0, 2)
    out.push({ level: 'moderate', text: `BP ≥ ${C.bpSys}/${C.bpDia} in ${c.htnPct}%: confirm BP machines and urine dipsticks at ${names(top.map(g => g.key))}.` })
  }
  if (r.dataQuality.noMalaria >= 10) out.push({ level: 'data', text: `${r.dataQuality.noMalaria}% of bookings have no malaria result: check RDT stock and data entry.` })
  return out.slice(0, 4)
}

/** Months that have at least one booking, newest first. */
export function bookingMonths(patients) {
  const set = new Set()
  patients.forEach(p => {
    const dates = (p.visits || []).map(v => v.date).filter(Boolean).sort()
    if (dates[0]) set.add(String(dates[0]).slice(0, 7))
  })
  return [...set].sort().reverse()
}
