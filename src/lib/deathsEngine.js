// Maternal death recommendation tracking (MDSR response): the line list of maternal deaths, the
// recommendations each review agreed (what, the action points, who, by when), their monitoring at
// facility (weekly / 2-weekly), district (monthly) and regional (quarterly) level, and the link back
// to the High Risk Pregnancy tool: when a facility that had a death sees a woman with the same risk
// factor, the earlier recommendation is shown again.
// Pure JavaScript, no React, so it can be tested and reused anywhere.

const DAY = 86_400_000

/**
 * Causes and risk factors, shared by the death record (cause, contributing factors) and by the
 * recommendations ("applies to"). Each key lists what in an ANC record means a woman has it:
 * risk-rule ids (riskEngine.js), suggested-diagnosis ids (diagnosis.js), previous complications and
 * danger signs. 'high-risk' matches every woman the risk engine scores high.
 */
export const RISK_TAGS = [
  { key: 'high-risk', label: 'Any high-risk woman', short: 'High risk', cause: false, level: 'high' },
  { key: 'haemorrhage', label: 'Haemorrhage (APH / PPH)', short: 'Haemorrhage', diagnoses: ['APH'], complications: ['Postpartum haemorrhage', 'Placenta previa'], signs: ['Vaginal bleeding'] },
  { key: 'hypertension', label: 'Hypertensive disorders (pre-eclampsia / eclampsia)', short: 'Hypertension', rules: ['BP_HYPERTENSION', 'BP_SEVERE_HYPERTENSION'], diagnoses: ['ECLAMPSIA', 'PRE_ECLAMPSIA_SEVERE', 'GESTATIONAL_HYPERTENSION', 'CHRONIC_HYPERTENSION'], complications: ['Pre-eclampsia'], signs: ['Convulsions'] },
  { key: 'anaemia', label: 'Anaemia', short: 'Anaemia', rules: ['HB_MILD_ANAEMIA', 'HB_MODERATE_ANAEMIA', 'HB_SEVERE_ANAEMIA'], diagnoses: ['ANAEMIA'], complications: ['Anaemia'] },
  { key: 'sepsis', label: 'Sepsis / infection', short: 'Sepsis' },
  { key: 'abortion', label: 'Abortion, miscarriage or ectopic pregnancy', short: 'Abortion / ectopic', diagnoses: ['EARLY_BLEEDING'], complications: ['Miscarriage'] },
  { key: 'malaria', label: 'Malaria', short: 'Malaria', rules: ['MALARIA_POSITIVE', 'MALARIA_HISTORY'], diagnoses: ['MALARIA', 'SEVERE_MALARIA'] },
  { key: 'obstructed', label: 'Obstructed labour / ruptured uterus', short: 'Obstructed labour', rules: ['GRAND_MULTIPARA'], complications: ['Previous C-section'] },
  { key: 'indirect', label: 'Other medical condition (sickle cell, heart disease, HIV…)', short: 'Medical condition', diagnoses: ['BREATHING'] },
  { key: 'late-anc', label: 'Late booking / missed ANC visits', short: 'Late / missed ANC', cause: false, rules: ['LATE_FIRST_VISIT', 'MISSED_ANC_VISITS', 'INSUFFICIENT_VISITS'] },
  { key: 'adolescent', label: 'Adolescent pregnancy', short: 'Adolescent', cause: false, rules: ['AGE_TOO_YOUNG'] },
  { key: 'advanced-age', label: 'Advanced maternal age', short: 'Advanced age', cause: false, rules: ['AGE_TOO_OLD'] },
  { key: 'other', label: 'Other / unknown', short: 'Other', link: false },
]
const TAG = new Map(RISK_TAGS.map(t => [t.key, t]))
export const tagLabel = key => TAG.get(key)?.short || key
export const tagFullLabel = key => TAG.get(key)?.label || key
/** Options for the cause of death (factors such as late ANC or age are not causes). */
export const CAUSE_OPTIONS = RISK_TAGS.filter(t => t.cause !== false)
/** Options for "applies to": everything that can be found in an ANC record. */
export const LINK_OPTIONS = RISK_TAGS.filter(t => t.link !== false)

export const PLACE_OPTIONS = ['This health facility', 'After referral to another facility', 'In transit', 'At home / in the community']
export const TIMING_OPTIONS = ['During pregnancy (antepartum)', 'During labour (intrapartum)', 'After delivery (within 42 days)', 'After abortion / ectopic']
export const DELAYS = [
  { key: 'd1', label: 'Delay 1: deciding to seek care' },
  { key: 'd2', label: 'Delay 2: reaching a health facility' },
  { key: 'd3', label: 'Delay 3: receiving adequate care at the facility' },
]
export const REVIEWERS = ['Facility MDR committee', 'District MDR committee', 'Regional MDR committee']
export const AVOIDABLE = ['Yes', 'No', 'Undetermined']

// ── Recommendations and their monitoring ──────────────────────────────

export const STATUS_LABELS = { 'not-started': 'Not started', 'in-progress': 'In progress', done: 'Implemented', overdue: 'Overdue' }
export const STATUS_OPTIONS = ['not-started', 'in-progress', 'done']

/** Who monitors and how often. The facility chooses weekly or every 2 weeks per recommendation. */
export const LEVELS = [
  { key: 'facility', label: 'Facility', cadence: 'weekly / 2-weekly' },
  { key: 'district', label: 'District', cadence: 'monthly', days: 30 },
  { key: 'region', label: 'Region', cadence: 'quarterly', days: 91 },
]
export const LEVEL_LABELS = Object.fromEntries(LEVELS.map(l => [l.key, l.label]))
export const FACILITY_CADENCE = [{ days: 7, label: 'Weekly' }, { days: 14, label: 'Every 2 weeks' }]
/** The monitoring level of a signed-in account (the super admin picks one). */
export const levelForRole = role => (role === 'facility' ? 'facility' : role === 'district' ? 'district' : role === 'region' ? 'region' : null)

const time = v => { const t = new Date(v).getTime(); return Number.isNaN(t) ? null : t }
const endOfDay = d => { const t = time(d); return t == null ? null : (String(d).length === 10 ? t + DAY - 1 : t) }

/** 'done' | 'overdue' | 'in-progress' | 'not-started' */
export function recState(rec, now = new Date()) {
  if (rec.status === 'done') return 'done'
  const due = endOfDay(rec.dueDate)
  if (due != null && due < time(now)) return 'overdue'
  return rec.status === 'in-progress' ? 'in-progress' : 'not-started'
}
export const isOpen = rec => rec.status !== 'done'

/**
 * When each level last reviewed the recommendation and when the next review is due.
 * → [{ level, label, cadence, every, last, due, overdue }]. Closed recommendations are never overdue.
 */
export function reviewSchedule(rec, now = new Date()) {
  const updates = Array.isArray(rec.updates) ? rec.updates : []
  const start = time(rec.agreedOn) ?? time(rec.createdAt) ?? time(now)
  return LEVELS.map(l => {
    const every = l.key === 'facility' ? (Number(rec.facilityEvery) === 7 ? 7 : 14) : l.days
    const mine = updates.filter(u => u.level === l.key).sort((a, b) => time(b.at) - time(a.at))
    const last = mine[0] || null
    const due = new Date((last ? time(last.at) : start) + every * DAY)
    return {
      level: l.key, label: l.label, cadence: l.key === 'facility' ? (every === 7 ? 'weekly' : 'every 2 weeks') : l.cadence, every,
      last, due, overdue: isOpen(rec) && due.getTime() < time(now),
    }
  })
}

/** Every recommendation with its death and computed state, for the tracker. */
export function flattenRecommendations(deaths, now = new Date()) {
  const out = []
  for (const d of deaths) {
    for (const r of d.recommendations || []) {
      out.push({ death: d, rec: r, state: recState(r, now), schedule: reviewSchedule(r, now) })
    }
  }
  return out
}

/** Open recommendations whose review at this level is due now. */
export function dueForLevel(rows, level) {
  if (!level) return rows.filter(x => isOpen(x.rec) && x.schedule.some(s => s.overdue))
  return rows.filter(x => isOpen(x.rec) && x.schedule.find(s => s.level === level)?.overdue)
}

export function summarize(deaths, now = new Date(), level = null) {
  const rows = flattenRecommendations(deaths, now)
  const done = rows.filter(x => x.state === 'done').length
  return {
    deaths: deaths.length,
    recommendations: rows.length,
    done,
    pctDone: rows.length ? Math.round((done / rows.length) * 100) : null,
    overdue: rows.filter(x => x.state === 'overdue').length,
    open: rows.filter(x => isOpen(x.rec)).length,
    reviewsDue: dueForLevel(rows, level).length,
  }
}

// ── Link to ANC records ───────────────────────────────────────────────

/**
 * The risk tags of an ANC record enriched by assess.js ({ assessment, diagnoses, visits,
 * previousComplications }). Returns a Set of RISK_TAGS keys.
 */
export function patientTags(patient) {
  const tags = new Set()
  if (!patient) return tags
  const rules = new Set((patient.assessment?.rules || []).map(r => r.id))
  const diags = new Set((patient.diagnoses || []).map(d => d.id))
  const visits = patient.visits || []
  const signs = new Set(visits.length ? visits[visits.length - 1].dangerSigns || [] : [])
  const comp = String(patient.previousComplications || '')
  for (const t of RISK_TAGS) {
    if (t.level && patient.assessment?.level === t.level) tags.add(t.key)
    if (t.rules?.some(id => rules.has(id))) tags.add(t.key)
    if (t.diagnoses?.some(id => diags.has(id))) tags.add(t.key)
    if (t.complications?.includes(comp)) tags.add(t.key)
    if (t.signs?.some(s => signs.has(s))) tags.add(t.key)
  }
  return tags
}

const norm = v => String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')

/**
 * Recommendations from maternal deaths at this woman's facility that address one of her risk
 * factors. → [{ death, rec, matched: [tag keys], state }], open ones first, then the newest death.
 */
export function lessonsFor(place, tags, deaths, now = new Date()) {
  if (!place?.facility || !tags?.size) return []
  const out = []
  for (const d of deaths || []) {
    if (norm(d.facility) !== norm(place.facility) || (place.district && d.district && norm(d.district) !== norm(place.district))) continue
    for (const rec of d.recommendations || []) {
      const matched = (rec.appliesTo || []).filter(k => tags.has(k))
      if (matched.length) out.push({ death: d, rec, matched, state: recState(rec, now) })
    }
  }
  const rank = s => (s === 'overdue' ? 0 : s === 'done' ? 2 : 1)
  return out.sort((a, b) => rank(a.state) - rank(b.state) || String(b.death.dateOfDeath).localeCompare(String(a.death.dateOfDeath)))
}

/** Short reference for a death: MD-20261103-AB12. */
export function deathRef(d) {
  const date = String(d.dateOfDeath || d.createdAt || '').slice(0, 10).replace(/-/g, '')
  return `MD-${date || 'NODATE'}-${String(d.id || '').slice(-4).toUpperCase()}`
}

/** Default "applies to" for a new recommendation: the cause and contributing factors of the death. */
export function defaultAppliesTo(death) {
  const keys = [death.cause, ...(death.riskFactors || [])].filter(k => k && TAG.get(k)?.link !== false)
  return [...new Set(keys)]
}
