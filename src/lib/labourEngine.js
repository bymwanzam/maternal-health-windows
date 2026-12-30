// Labour monitoring rules: turns a woman's labour record (admission details + timed observations)
// into partograph points, danger-sign findings and recommended actions for the midwife.
//
// Sources: the WHO partograph, "Preventing Prolonged Labour: a practical guide, Part I" (WHO/FHE/MSM/93.8):
// active phase from 3 cm, alert line at 1 cm/hour to 10 cm, action line 4 hours to its right, latent
// phase not longer than 8 hours; the modified WHO partograph (active phase from 4 cm) can be chosen per
// record. Observation thresholds follow the WHO Labour Care Guide 2020 and the Safe Motherhood danger
// signs in labour. The output supports and never replaces clinical
// judgement; every "refer" assumes a facility that cannot do a caesarean section.

export const LIQUOR_OPTIONS = [
  { value: 'I', label: 'I — membranes intact' },
  { value: 'C', label: 'C — clear' },
  { value: 'M1', label: 'M1 — light meconium' },
  { value: 'M2', label: 'M2 — moderate meconium' },
  { value: 'M3', label: 'M3 — thick meconium' },
  { value: 'B', label: 'B — blood-stained' },
  { value: 'A', label: 'A — ruptured, no liquor' },
]
export const DECELERATION_OPTIONS = ['None', 'Early', 'Variable', 'Late', 'Prolonged']
export const CONTRACTION_DURATIONS = [
  { value: '<20', label: 'Under 20 s' },
  { value: '20-40', label: '20–40 s' },
  { value: '>40', label: 'Over 40 s' },
]
export const URINE_GRADES = ['nil', '+', '++', '+++', '++++']
export const DANGER_SIGNS = [
  'Vaginal bleeding', 'Convulsions / fits', 'Severe headache or blurred vision', 'Epigastric pain',
  'Cord prolapse', 'Foul-smelling liquor', 'Severe continuous abdominal pain', "Bandl's ring / tender uterus",
  'Difficulty breathing', 'Loss of consciousness', 'Reduced or absent fetal movements', 'Loss of bladder control / haematuria',
]
export const RISK_FACTORS = [
  'Previous caesarean section', 'Grand multipara (5 or more births)', 'Primigravida', 'Hypertension / pre-eclampsia',
  'Anaemia (Hb below 10 g/dL)', 'Multiple pregnancy', 'Malpresentation (breech / transverse)', 'Suspected big baby',
  'Preterm (below 37 weeks)', 'Post-term (42 weeks or more)', 'Prolonged rupture of membranes', 'Previous postpartum haemorrhage',
  'HIV positive', 'Sickle cell disease', 'Short stature (below 150 cm)', 'Age under 18 or over 35', 'Diabetes', 'Previous stillbirth',
]
export const DELIVERY_MODES = ['Spontaneous vaginal delivery', 'Vacuum extraction', 'Caesarean section', 'Breech delivery', 'Referred before delivery']

/** Time limits (hours) to advance one centimetre in the active phase, WHO Labour Care Guide 2020. */
export const LCG_LIMITS = { 5: 6, 6: 5, 7: 3, 8: 2.5, 9: 2 }
/** Where the active phase (and the alert line) starts: 3 cm in WHO/FHE/MSM/93.8, 4 cm in the modified WHO partograph. */
export const ACTIVE_PHASE_OPTIONS = [{ value: 3, label: '3 cm — WHO partograph (WHO/FHE/MSM/93.8)' }, { value: 4, label: '4 cm — modified WHO partograph' }]
export const DEFAULT_ACTIVE_CM = 3
export const ACTION_LAG_HOURS = 4
export const LATENT_LIMIT_HOURS = 8
/** Active-phase threshold for a record. */
export const activeCm = rec => (rec?.activePhaseCm === 4 ? 4 : DEFAULT_ACTIVE_CM)

export const uidObs = () => `o_${Math.random().toString(36).slice(2, 12)}`

export const emptyObservation = (at = new Date()) => ({
  at: toLocalInput(at),
  fhr: '', decelerations: 'None', liquor: 'C', moulding: '0', caput: '0',
  dilatation: '', descent: '', contractions: '', contractionDuration: '20-40',
  pulse: '', systolic: '', diastolic: '', temperature: '',
  urineProtein: 'nil', urineKetones: 'nil', urineVolume: '',
  oxytocin: '', oxytocinDrops: '', ivFluids: '', drugs: '',
  dangerSigns: [], notes: '',
})

// ── time helpers ──
const pad = n => String(n).padStart(2, '0')
/** Date/ISO → "YYYY-MM-DDTHH:MM" for <input type="datetime-local"> in local time. */
export function toLocalInput(v) {
  if (!v) return ''
  const d = v instanceof Date ? v : new Date(v)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
/** "YYYY-MM-DDTHH:MM" (local) → ISO string, or null. */
export function fromLocalInput(s) {
  if (!s) return null
  const d = new Date(s)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}
export const hoursBetween = (a, b) => (new Date(b).getTime() - new Date(a).getTime()) / 3600000
export const fmtHours = h => {
  if (h == null || Number.isNaN(h)) return '—'
  const m = Math.round(h * 60)
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${pad(m % 60)} min`
}
export const fmtTime = iso => (iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '—')
export const fmtDateTime = iso => (iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—')

const num = v => (v === '' || v == null ? null : Number.isNaN(Number(v)) ? null : Number(v))

/** Turns form values into a stored observation (numbers as numbers, time as ISO). */
export function cleanObservation(o) {
  return {
    ...o,
    at: fromLocalInput(o.at) || new Date().toISOString(),
    fhr: num(o.fhr), moulding: num(o.moulding) ?? 0, caput: num(o.caput) ?? 0,
    dilatation: num(o.dilatation), descent: num(o.descent), contractions: num(o.contractions),
    pulse: num(o.pulse), systolic: num(o.systolic), diastolic: num(o.diastolic), temperature: num(o.temperature),
    urineVolume: num(o.urineVolume), oxytocin: num(o.oxytocin), oxytocinDrops: num(o.oxytocinDrops),
    ivFluids: String(o.ivFluids || '').trim(), drugs: String(o.drugs || '').trim(), notes: String(o.notes || '').trim(),
    dangerSigns: Array.isArray(o.dangerSigns) ? o.dangerSigns : [],
  }
}

/** Stored observation → form values. */
export function observationToForm(o) {
  const s = v => (v == null ? '' : String(v))
  return {
    ...emptyObservation(), ...o, at: toLocalInput(o.at),
    fhr: s(o.fhr), moulding: s(o.moulding ?? 0), caput: s(o.caput ?? 0), dilatation: s(o.dilatation), descent: s(o.descent),
    contractions: s(o.contractions), pulse: s(o.pulse), systolic: s(o.systolic), diastolic: s(o.diastolic), temperature: s(o.temperature),
    urineVolume: s(o.urineVolume), oxytocin: s(o.oxytocin), oxytocinDrops: s(o.oxytocinDrops),
  }
}

export const sortedObs = rec => [...(rec?.observations || [])].sort((a, b) => new Date(a.at) - new Date(b.at))

/** When the active phase (4 cm) began: recorded time, else the first observation at 4 cm or more. */
export function activePhaseStart(rec) {
  if (rec.activePhaseAt) return rec.activePhaseAt
  const cm = activeCm(rec)
  if (rec.admissionDilatation != null && rec.admissionDilatation >= cm) return rec.admittedAt
  const first = sortedObs(rec).find(o => o.dilatation != null && o.dilatation >= cm)
  return first ? first.at : null
}

/** Time the woman first reached full dilatation (recorded or observed). */
export function secondStageStart(rec) {
  if (rec.secondStageAt) return rec.secondStageAt
  const first = sortedObs(rec).find(o => o.dilatation != null && o.dilatation >= 10)
  return first ? first.at : null
}

/** Expected dilatation on the alert line after h hours of active phase. */
export const alertLineCm = (h, cm = DEFAULT_ACTIVE_CM) => cm + h
export const actionLineCm = (h, cm = DEFAULT_ACTIVE_CM) => cm + Math.max(0, h - ACTION_LAG_HOURS)

/**
 * Maps a clock time to the partograph's hour axis, as on the WHO sheet: the active phase starts at
 * hour 0 on the alert line; the latent phase is the 8-hour block before it (admission at hour −8),
 * so a plot that leaves the block to the right has exceeded the latent-phase limit.
 */
export function partographScale(rec) {
  const start = activePhaseStart(rec)
  const admitted = rec.admittedAt || sortedObs(rec)[0]?.at || null
  const isLatent = at => !start || new Date(at) < new Date(start)
  const x = at => (isLatent(at) ? (admitted ? hoursBetween(admitted, at) : 0) - LATENT_LIMIT_HOURS : hoursBetween(start, at))
  /** Clock time at a given x (for axis labels). */
  const timeAt = h => {
    if (h < 0 || !start) return admitted ? new Date(new Date(admitted).getTime() + (h + LATENT_LIMIT_HOURS) * 3600000) : null
    return new Date(new Date(start).getTime() + h * 3600000)
  }
  return { start, admitted, isLatent, x, timeAt }
}

/**
 * Points for the partograph. Each dilatation point says which zone it falls in: 'latent', 'left'
 * (of the alert line), 'alert' (between the lines) or 'action' (on or past the action line).
 */
export function partographPoints(rec) {
  const obs = sortedObs(rec)
  const cm0 = activeCm(rec)
  const scale = partographScale(rec)
  const { start, x, isLatent } = scale
  const zone = (at, h, cm) => {
    if (isLatent(at)) return 'latent'
    if (cm >= 10 || h < 0) return 'left'
    if (h > ACTION_LAG_HOURS && cm <= actionLineCm(h, cm0)) return 'action' // reaching the line counts (WHO/FHE/MSM/93.8 §4.2.1)
    if (cm < alertLineCm(h, cm0)) return 'alert'
    return 'left'
  }
  const dilatation = []
  if (rec.admissionDilatation != null && rec.admittedAt) {
    const h = x(rec.admittedAt)
    dilatation.push({ h, cm: rec.admissionDilatation, at: rec.admittedAt, zone: zone(rec.admittedAt, h, rec.admissionDilatation), admission: true })
  }
  obs.filter(o => o.dilatation != null).forEach(o => { const h = x(o.at); dilatation.push({ h, cm: o.dilatation, at: o.at, zone: zone(o.at, h, o.dilatation) }) })
  const descent = []
  if (rec.admissionDescent != null && rec.admittedAt) descent.push({ h: x(rec.admittedAt), fifths: rec.admissionDescent, at: rec.admittedAt })
  obs.filter(o => o.descent != null).forEach(o => descent.push({ h: x(o.at), fifths: o.descent, at: o.at }))
  const allX = [...dilatation.map(p => p.h), ...descent.map(p => p.h), ...obs.map(o => x(o.at))]
  const latent = allX.some(h => h < 0) || !start
  const nowX = rec.status === 'in-labour' || !rec.status ? x(new Date().toISOString()) : -Infinity
  const maxH = Math.max(12, Math.ceil(Math.max(...allX, nowX, 0)) + 1)
  const minH = latent ? -LATENT_LIMIT_HOURS : 0
  // The WHO transfer: the last latent point is joined to the first active point by a broken line
  const lastLatent = [...dilatation].reverse().find(p => p.zone === 'latent')
  const firstActive = dilatation.find(p => p.zone !== 'latent')
  const transfer = lastLatent && firstActive ? [lastLatent, firstActive] : []
  return {
    start, scale, minH, maxH, dilatation, descent, transfer, activeCm: cm0,
    alertLine: [{ h: 0, cm: cm0 }, { h: 10 - cm0, cm: 10 }],
    actionLine: [{ h: ACTION_LAG_HOURS, cm: cm0 }, { h: ACTION_LAG_HOURS + 10 - cm0, cm: 10 }],
  }
}

// ── the assessment ──
const sev = { danger: 3, alert: 2, info: 1 }
const latestWith = (obs, key) => [...obs].reverse().find(o => o[key] != null && o[key] !== '')

/**
 * Assesses a labour record. Returns
 *   level: 'danger' | 'alert' | 'normal' | 'none'  (none = no observation yet)
 *   headline, findings [{id, severity, message, group}], actions [{key, label, detail, priority}]
 */
export function assessLabour(rec, now = new Date()) {
  const obs = sortedObs(rec)
  const findings = []
  const actions = new Map()
  const add = (id, severity, message, group = 'Maternal') => findings.push({ id, severity, message, group })
  const act = (key, label, detail, priority = 5) => {
    const prev = actions.get(key)
    if (!prev || priority < prev.priority) actions.set(key, { key, label, detail: prev ? `${prev.detail} ${detail}`.trim() : detail, priority })
    else if (detail && !prev.detail.includes(detail)) prev.detail = `${prev.detail} ${detail}`.trim()
  }
  const closed = rec.status === 'delivered' || rec.status === 'referred'
  const last = obs[obs.length - 1] || null
  const prev = obs.length > 1 ? obs[obs.length - 2] : null
  const parity = Number(rec.parity ?? 0)
  const risks = rec.riskFactors || []
  const prevCS = risks.includes('Previous caesarean section')
  const flags = { fetalDistress: false, cpd: false, hyperstim: false, hypertensive: false, bleeding: false }

  // ── Danger signs ticked at the latest observation ──
  const signs = last?.dangerSigns || []
  const sign = s => signs.includes(s)
  if (sign('Vaginal bleeding')) {
    flags.bleeding = true
    add('ds-bleeding', 'danger', 'Vaginal bleeding in labour — possible placental abruption, placenta praevia or ruptured uterus.', 'Danger signs')
    act('refer', 'Refer immediately', 'Bleeding: do NOT do a vaginal examination. Two large-bore IV lines, run fluids fast, send with escort and blood donor.', 1)
    act('infusion', 'Set up IV infusion', 'Ringer’s lactate or normal saline, wide open; take blood for grouping and cross-match.', 2)
  }
  if (sign('Convulsions / fits') || sign('Loss of consciousness')) {
    add('ds-fits', 'danger', 'Convulsions or unconsciousness — treat as eclampsia until proven otherwise.', 'Danger signs')
    act('mgso4', 'Magnesium sulphate and antihypertensive', 'MgSO4 loading dose (4 g IV slowly + 10 g IM), protect airway, left lateral position, give antihypertensive if BP 160/110 or more.', 1)
    act('refer', 'Refer immediately', 'Eclampsia: refer after loading dose, with IV line and a skilled escort.', 1)
    flags.hypertensive = true
  }
  if (sign('Severe headache or blurred vision') || sign('Epigastric pain')) {
    add('ds-preeclampsia', 'danger', 'Severe headache, visual disturbance or epigastric pain — imminent eclampsia.', 'Danger signs')
    act('mgso4', 'Magnesium sulphate and antihypertensive', 'Check BP and urine protein now; give MgSO4 loading dose if BP is 160/110 or more or protein ++ or more.', 2)
    act('refer', 'Refer immediately', 'Imminent eclampsia needs obstetric care.', 1)
    flags.hypertensive = true
  }
  if (sign('Cord prolapse')) {
    add('ds-cord', 'danger', 'Cord prolapse — the baby’s oxygen supply is at risk.', 'Danger signs')
    act('cord', 'Relieve cord pressure', 'Knee-chest or exaggerated Sims position, push the presenting part up with a gloved hand and keep it there, fill bladder (500 mL saline) for transfer, do not handle the cord.', 1)
    act('refer', 'Refer immediately', 'Cord prolapse before full dilatation needs an urgent caesarean section.', 1)
    flags.fetalDistress = true
  }
  if (sign('Foul-smelling liquor')) {
    add('ds-sepsis', 'danger', 'Foul-smelling liquor — chorioamnionitis (infection of the womb).', 'Danger signs')
    act('antibiotics', 'Start IV antibiotics', 'Ampicillin 2 g IV 6-hourly plus gentamicin 5 mg/kg IV daily (add metronidazole after delivery); give paracetamol if feverish.', 2)
    act('refer', 'Refer immediately', 'Intra-uterine infection: deliver soon under obstetric care.', 2)
  }
  if (sign('Severe continuous abdominal pain') || sign("Bandl's ring / tender uterus") || sign('Loss of bladder control / haematuria')) {
    flags.cpd = true
    add('ds-obstructed', 'danger', 'Continuous pain, a tender uterus, a Bandl’s ring or haematuria — obstructed labour or impending uterine rupture.', 'Danger signs')
    act('stop-oxytocin', 'Stop oxytocin at once', 'Never augment an obstructed labour.', 1)
    act('refer', 'Refer immediately', 'Obstructed labour needs a caesarean section. IV line, catheter, antibiotics, lie on left side.', 1)
    act('infusion', 'Set up IV infusion', 'Ringer’s lactate while preparing for transfer.', 2)
  }
  if (sign('Difficulty breathing')) {
    add('ds-breathing', 'danger', 'Difficulty breathing — consider severe anaemia, heart failure, pulmonary oedema or embolism.', 'Danger signs')
    act('oxygen', 'Oxygen and sit her up', 'Give oxygen by face mask, prop her up, check pulse, BP, Hb and lungs.', 2)
    act('refer', 'Refer immediately', 'Breathlessness in labour needs medical care.', 1)
  }
  if (sign('Reduced or absent fetal movements')) {
    add('ds-fm', 'alert', 'Reduced or absent fetal movements reported.', 'Danger signs')
    act('fhr-check', 'Check the fetal heart now', 'Listen for a full minute after a contraction; if absent or abnormal treat as fetal distress.', 3)
  }

  // ── Fetal condition ──
  if (last?.fhr != null) {
    const f = last.fhr
    const persistent = prev?.fhr != null && (prev.fhr < 110 || prev.fhr > 160)
    if (f < 100 || f > 180 || ((f < 110 || f > 160) && persistent)) {
      flags.fetalDistress = true
      add('fhr', 'danger', `Fetal heart rate ${f}/min ${f < 110 ? '(bradycardia)' : '(tachycardia)'}${persistent ? ', abnormal on two consecutive checks' : ''} — fetal distress.`, 'Fetal')
    } else if (f < 110 || f > 160) {
      add('fhr', 'alert', `Fetal heart rate ${f}/min is outside 110–160. Recheck for a full minute after the next contraction, within 15 minutes.`, 'Fetal')
      act('fhr-check', 'Recheck fetal heart in 15 minutes', 'Turn her onto her left side meanwhile and check for fever or dehydration.', 3)
    }
  }
  if (last && ['Late', 'Prolonged'].includes(last.decelerations)) {
    flags.fetalDistress = true
    add('decel', 'danger', `${last.decelerations} decelerations of the fetal heart — fetal distress.`, 'Fetal')
  } else if (last?.decelerations === 'Variable') {
    add('decel', 'alert', 'Variable decelerations — possible cord compression. Change her position and recheck.', 'Fetal')
  }
  if (last?.liquor === 'M3') {
    add('liquor', last.fhr != null && (last.fhr < 110 || last.fhr > 160) ? 'danger' : 'alert', 'Thick meconium-stained liquor — watch the fetal heart every 15 minutes; prepare for newborn resuscitation.', 'Fetal')
    act('nb-resus', 'Prepare newborn resuscitation', 'Bag and mask, suction and a warm surface ready at delivery.', 4)
    if (flags.fetalDistress) act('refer', 'Refer immediately', 'Thick meconium with an abnormal fetal heart.', 1)
  } else if (last?.liquor === 'M1' || last?.liquor === 'M2') {
    add('liquor', 'alert', 'Meconium-stained liquor — listen to the fetal heart more often (every 15–30 minutes).', 'Fetal')
    act('nb-resus', 'Prepare newborn resuscitation', 'Have bag and mask ready at delivery.', 5)
  } else if (last?.liquor === 'B') {
    flags.bleeding = true
    add('liquor', 'danger', 'Blood-stained liquor — rule out abruption or uterine rupture.', 'Fetal')
    act('refer', 'Refer immediately', 'Blood-stained liquor with pain or an abnormal fetal heart is an emergency.', 1)
  }
  if (last?.moulding >= 3) {
    flags.cpd = true
    add('moulding', 'danger', 'Moulding 3+ (skull bones overlapping and not reducible) — cephalo-pelvic disproportion.', 'Fetal')
  } else if (last?.moulding === 2) {
    add('moulding', 'alert', 'Moulding 2+ — watch progress closely; possible disproportion.', 'Fetal')
  }
  if (last?.caput >= 3) add('caput', 'alert', 'Large caput (3+) — suggests a long or obstructed labour.', 'Fetal')

  // ── Progress of labour ──
  const start = activePhaseStart(rec)
  const c = last?.contractions
  const latest = latestWith(obs, 'dilatation')
  const dil = latest ? latest.dilatation : rec.admissionDilatation ?? null
  const second = secondStageStart(rec)
  const inSecond = Boolean(second) && !closed
  const pg = partographPoints(rec)
  const cm0 = pg.activeCm
  const lastPoint = pg.dilatation[pg.dilatation.length - 1]
  const hoursActive = start && !closed ? hoursBetween(start, now) : 0
  const hoursSinceAdmission = rec.admittedAt && !closed ? hoursBetween(rec.admittedAt, now) : 0

  if (!closed && !inSecond) {
    if (lastPoint?.zone === 'action') {
      add('partograph', 'danger', `Dilatation ${lastPoint.cm} cm at ${fmtHours(lastPoint.h)} of active phase has crossed the ACTION line.`, 'Progress')
    } else if (lastPoint?.zone === 'alert') {
      add('partograph', 'alert', `Dilatation ${lastPoint.cm} cm at ${fmtHours(lastPoint.h)} of active phase is to the right of the ALERT line (expected ${alertLineCm(lastPoint.h, cm0).toFixed(1)} cm).`, 'Progress')
    }
    // Would the plot cross a line by now even with no new examination?
    if (lastPoint && start && dil != null && dil < 10) {
      const hNow = hoursBetween(start, now)
      if (hNow > ACTION_LAG_HOURS && dil < actionLineCm(hNow, cm0) && lastPoint.zone !== 'action') {
        add('partograph-now', 'danger', `No examination since ${fmtTime(lastPoint.at)}: at ${dil} cm she is now past the ACTION line. Examine her now.`, 'Progress')
      } else if (dil < alertLineCm(hNow, cm0) && lastPoint.zone === 'left' && hNow - lastPoint.h >= 1) {
        add('partograph-now', 'alert', `By now ${dil} cm is to the right of the ALERT line. Reassess (contractions, descent, vaginal examination).`, 'Progress')
      }
    }
    // WHO Labour Care Guide: time allowed per centimetre from 5 cm
    if (dil != null && dil >= 5 && dil < 10) {
      const reached = pg.dilatation.find(p => p.cm >= dil)
      if (reached) {
        const stuck = hoursBetween(reached.at, now)
        const limit = LCG_LIMITS[Math.min(9, Math.floor(dil))]
        if (stuck > limit) add('lcg', 'alert', `No cervical change from ${dil} cm for ${fmtHours(stuck)} (WHO limit ${limit} h).`, 'Progress')
      }
    }
    if (!start && hoursSinceAdmission > LATENT_LIMIT_HOURS && dil != null && dil < cm0) {
      const contracting = c != null && c >= 2
      add('latent', contracting ? 'danger' : 'alert', `Prolonged latent phase: ${fmtHours(hoursSinceAdmission)} since admission and still ${dil} cm (limit ${LATENT_LIMIT_HOURS} h).`, 'Progress')
      if (contracting) act('refer', 'Refer immediately', 'Latent phase over 8 hours with 2 or more contractions in 10 minutes: transfer to hospital (WHO partograph guide). In hospital: critical assessment and a decision on augmentation.', 2)
      else act('reassess', 'Reassess: is she in established labour?', 'Review contractions and cervix; if not in labour, let her rest and mobilise. If the membranes are ruptured or there are risk factors, discuss referral.', 4)
    }
    if (start && hoursActive > 12) add('long-active', 'alert', `Active phase has lasted ${fmtHours(hoursActive)}.`, 'Progress')
  }

  // Contractions
  const inActive = Boolean(start) && !inSecond && !closed
  if (c != null) {
    if (c > 5) {
      flags.hyperstim = true
      add('tachysystole', 'danger', `${c} contractions in 10 minutes — uterine hyperstimulation.`, 'Progress')
    } else if (inActive && (c < 3 || last.contractionDuration === '<20')) {
      add('weak', 'alert', `Contractions inadequate: ${c} in 10 minutes${last.contractionDuration ? `, ${last.contractionDuration} s` : ''}.`, 'Progress')
    }
  }
  const slow = findings.some(f => ['partograph', 'partograph-now', 'lcg'].includes(f.id))
  const weak = findings.some(f => f.id === 'weak')
  const oxytocinOn = last?.oxytocin != null && last.oxytocin > 0

  // Descent
  const lastDescent = latestWith(obs, 'descent')
  if (inSecond && lastDescent && lastDescent.descent >= 3) {
    add('high-head', 'alert', `Head still ${lastDescent.descent}/5 palpable at full dilatation.`, 'Progress')
  }
  if (inActive && lastDescent) {
    const earlier = obs.filter(o => o.descent != null && hoursBetween(o.at, lastDescent.at) >= 2)
    if (earlier.length && earlier.every(o => o.descent <= lastDescent.descent) && c != null && c >= 3 && !weak) {
      add('no-descent', 'alert', 'No descent of the head over 2 hours despite good contractions — possible disproportion.', 'Progress')
    }
  }

  // Second stage
  if (inSecond) {
    const h = hoursBetween(second, now)
    const limit = parity === 0 ? 2 : 1
    if (h > limit + 1) add('second-stage', 'danger', `Second stage has lasted ${fmtHours(h)} (${parity === 0 ? 'first baby' : 'multipara'}; limit ${limit} h) — prolonged.`, 'Progress')
    else if (h > limit) add('second-stage', 'alert', `Second stage at ${fmtHours(h)} — longer than expected (${limit} h).`, 'Progress')
    else act('prepare-delivery', 'Prepare for delivery', 'Fully dilated: listen to the fetal heart every 5 minutes, delivery pack and newborn corner ready, active management of the third stage (oxytocin 10 IU IM).', 3)
    if (h > limit) {
      act('refer', 'Refer immediately', 'Prolonged second stage: assisted (vacuum) delivery or caesarean section needed. Do not push for longer.', 2)
      act('fhr-check', 'Fetal heart every 5 minutes', 'Empty the bladder; stop pushing if the fetal heart is abnormal.', 3)
    }
  }

  // ── Maternal condition ──
  if (last?.pulse != null) {
    if (last.pulse >= 120 || last.pulse < 60) add('pulse', 'danger', `Pulse ${last.pulse}/min — look for bleeding, infection, dehydration or shock.`, 'Maternal')
    else if (last.pulse >= 100) add('pulse', 'alert', `Pulse ${last.pulse}/min (over 100) — check temperature, hydration and bleeding.`, 'Maternal')
  }
  const sys = last?.systolic, dia = last?.diastolic
  const protein = URINE_GRADES.indexOf(last?.urineProtein || 'nil')
  const ketones = URINE_GRADES.indexOf(last?.urineKetones || 'nil')
  if (sys != null && dia != null) {
    if (sys >= 160 || dia >= 110) {
      flags.hypertensive = true
      add('bp', 'danger', `Blood pressure ${sys}/${dia} — severe hypertension${protein >= 2 ? ' with proteinuria (severe pre-eclampsia)' : ''}.`, 'Maternal')
      act('mgso4', 'Magnesium sulphate and antihypertensive', 'MgSO4 loading dose; nifedipine 10 mg oral or hydralazine 5 mg IV; recheck BP every 15 minutes.', 1)
      act('refer', 'Refer immediately', 'Severe hypertension in labour needs obstetric care.', 1)
    } else if (sys >= 140 || dia >= 90) {
      flags.hypertensive = true
      if (protein >= 2) {
        add('bp', 'danger', `Blood pressure ${sys}/${dia} with proteinuria ${last.urineProtein} — pre-eclampsia.`, 'Maternal')
        act('refer', 'Refer immediately', 'Pre-eclampsia in labour: refer with IV line; give MgSO4 loading dose if any severe feature.', 2)
      } else {
        add('bp', 'alert', `Blood pressure ${sys}/${dia} — raised. Check urine protein and recheck BP in 15–30 minutes.`, 'Maternal')
      }
    }
    if (sys < 90 || (sys < 100 && last?.pulse != null && last.pulse > 110)) {
      add('shock', 'danger', `Blood pressure ${sys}/${dia}${last.pulse ? ` with pulse ${last.pulse}` : ''} — shock. Look for concealed bleeding or sepsis.`, 'Maternal')
      act('infusion', 'Set up IV infusion', 'Two large-bore IV lines, 1 L Ringer’s lactate fast, oxygen, keep her warm, legs raised.', 1)
      act('refer', 'Refer immediately', 'Shock in labour is an emergency.', 1)
    }
  }
  if (last?.temperature != null) {
    const t = last.temperature
    if (t >= 38) {
      add('temp', 'danger', `Temperature ${t} °C — fever in labour (infection or chorioamnionitis).`, 'Maternal')
      act('antibiotics', 'Start IV antibiotics', 'Ampicillin 2 g IV 6-hourly plus gentamicin; paracetamol 1 g; test for malaria; encourage fluids.', 2)
      act('infusion', 'Set up IV infusion', 'Ringer’s lactate to correct dehydration and cover for sepsis.', 3)
      act('refer', 'Refer immediately', 'Fever in labour needs antibiotics and obstetric review, especially with a fast fetal heart.', 2)
    } else if (t >= 37.5) {
      add('temp', 'alert', `Temperature ${t} °C — low-grade fever. Encourage fluids, test for malaria, recheck in 1 hour.`, 'Maternal')
    } else if (t < 35.5) {
      add('temp', 'alert', `Temperature ${t} °C — hypothermia. Keep her warm and look for shock.`, 'Maternal')
    }
  }
  if (protein >= 2 && !flags.hypertensive) add('protein', 'alert', `Proteinuria ${last.urineProtein} — recheck BP and look for infection.`, 'Maternal')
  if (ketones >= 2) {
    add('ketones', 'alert', `Ketones ${last.urineKetones} in urine — dehydration and ketosis slow labour.`, 'Maternal')
    act('infusion', 'Set up IV infusion', '5% dextrose or Ringer’s lactate 1 L over 2–4 hours; oral fluids if she can drink.', 3)
  } else if (ketones === 1) {
    add('ketones', 'info', 'Ketones + in urine — encourage oral fluids and light food.', 'Maternal')
  }
  if (last?.urineVolume != null && last.urineVolume < 30) {
    add('urine', 'alert', `Urine output ${last.urineVolume} mL — low. Encourage fluids and empty the bladder.`, 'Maternal')
    act('infusion', 'Set up IV infusion', 'Low urine output: start IV fluids and record output.', 4)
  }

  // Membranes
  if (rec.membranesRupturedAt && !closed) {
    const h = hoursBetween(rec.membranesRupturedAt, now)
    if (h >= 24) {
      add('prom', 'danger', `Membranes ruptured ${fmtHours(h)} ago — high risk of infection.`, 'Maternal')
      act('antibiotics', 'Start antibiotics', 'Prophylactic antibiotics for prolonged rupture of membranes.', 3)
      act('refer', 'Refer immediately', 'Membranes ruptured over 24 hours without delivery.', 3)
    } else if (h >= 18) {
      add('prom', 'alert', `Membranes ruptured ${fmtHours(h)} ago (over 18 h).`, 'Maternal')
      act('antibiotics', 'Start antibiotics', 'Prophylactic antibiotics (ampicillin 2 g IV then 1 g 4-hourly) when membranes have been ruptured 18 hours or more.', 4)
    }
  }

  // ── Fetal distress, hyperstimulation and oxytocin ──
  if (flags.fetalDistress) {
    act('iur', 'Intra-uterine resuscitation', 'Left lateral position, oxygen 6–8 L/min by mask, IV fluids, stop oxytocin, correct fever; if no recovery, deliver by the fastest safe route.', 1)
    act('infusion', 'Set up IV infusion', 'Ringer’s lactate 500 mL fast as part of intra-uterine resuscitation.', 2)
    if (inSecond) act('expedite', 'Expedite delivery', 'Fully dilated with fetal distress: vacuum extraction if the head is low (2/5 or less), otherwise refer for caesarean section.', 1)
    else act('refer', 'Refer immediately', 'Fetal distress before full dilatation needs a caesarean section.', 1)
    if (oxytocinOn) act('stop-oxytocin', 'Stop oxytocin at once', 'Oxytocin is running with an abnormal fetal heart.', 1)
  }
  if (flags.hyperstim) {
    act('stop-oxytocin', 'Stop oxytocin at once', 'Hyperstimulation: stop the infusion, left lateral, IV fluids, consider terbutaline 250 µg subcutaneously if the fetal heart is abnormal.', 1)
    if (!oxytocinOn) act('refer', 'Refer immediately', 'Hyperstimulation without oxytocin may mean obstruction.', 2)
  }
  if (flags.cpd) {
    act('stop-oxytocin', 'Do not augment', 'Signs of disproportion / obstruction: oxytocin is contraindicated.', 1)
    act('refer', 'Refer immediately', 'Cephalo-pelvic disproportion needs a caesarean section. Catheterise, IV line, antibiotics.', 1)
  }

  // ── Slow progress: augment or refer? ──
  if (slow || weak) {
    const canAugment = !flags.cpd && !flags.fetalDistress && !prevCS && !flags.hyperstim && (last?.moulding ?? 0) < 2 && !flags.bleeding
    if (prevCS) {
      act('refer', 'Refer immediately', 'Slow progress after a previous caesarean section: do not augment with oxytocin; refer for obstetric review.', 1)
    } else if (!canAugment) {
      act('refer', 'Refer immediately', 'Slow progress with signs of obstruction or fetal compromise.', 1)
    } else {
      if (last?.liquor === 'I') act('arm', 'Rupture the membranes (ARM)', 'If the head is engaged and the cord is not felt, artificial rupture of membranes may speed labour; reassess in 2 hours.', 3)
      if (weak || slow) {
        act('augment', 'Augment labour with oxytocin', `${weak ? 'Contractions are inadequate.' : 'Progress is slow.'} Only where a caesarean section can be done or reached quickly: oxytocin 2.5 IU in 500 mL, 10 drops/min, increase every 30 minutes to 3 good contractions in 10 minutes (max 60 drops/min). Fetal heart and contractions every 30 minutes. ${lastPoint?.zone === 'action' ? 'ACTION line crossed: if not possible here, refer now.' : ''}`.trim(), lastPoint?.zone === 'action' ? 2 : 3)
      }
      if (lastPoint?.zone === 'action' || findings.some(f => f.id === 'partograph-now' && f.severity === 'danger')) {
        act('refer', 'Refer immediately', 'ACTION line crossed: she needs a facility that can augment safely and do a caesarean section.', 1)
      } else if (lastPoint?.zone === 'alert') {
        act('refer-prepare', 'Transfer to hospital (alert line)', 'ALERT line crossed: in a health centre or CHPS, transfer her to hospital now so that she arrives before the action line. In hospital: observe more frequently.', 2)
      }
      act('infusion', 'Set up IV infusion', 'Slow progress: hydrate (Ringer’s lactate 1 L over 2 hours) and empty the bladder before any augmentation.', 4)
      act('reassess', 'Reassess in 2 hours', 'Repeat vaginal examination and reassess contractions, descent and moulding.', 5)
    }
  }

  // Oxytocin in a woman with a previous scar or grand multipara
  if (oxytocinOn && (prevCS || risks.includes('Grand multipara (5 or more births)'))) {
    add('oxy-risk', 'danger', `Oxytocin is running in a woman with ${prevCS ? 'a previous caesarean scar' : 'grand multiparity'} — high risk of uterine rupture.`, 'Progress')
    act('stop-oxytocin', 'Stop oxytocin at once', 'Augmentation is unsafe with a uterine scar or grand multiparity outside a hospital.', 1)
  }

  // ── Monitoring due ──
  if (!closed && last) {
    const since = hoursBetween(last.at, now)
    const due = inSecond ? 5 / 60 : 0.5
    if (since > due * 2 + 0.25) add('overdue', 'info', `Last observation ${fmtHours(since)} ago — fetal heart, contractions and pulse are due every ${inSecond ? '5 minutes' : '30 minutes'}.`, 'Monitoring')
    const lastBp = latestWith(obs, 'systolic'), lastTemp = latestWith(obs, 'temperature'), lastVE = latestWith(obs, 'dilatation')
    if (lastBp && hoursBetween(lastBp.at, now) > 4.25) add('bp-due', 'info', 'Blood pressure not recorded for over 4 hours.', 'Monitoring')
    if (lastTemp && hoursBetween(lastTemp.at, now) > 4.25) add('temp-due', 'info', 'Temperature not recorded for over 4 hours.', 'Monitoring')
    if (lastVE && !inSecond && hoursBetween(lastVE.at, now) > 4.25) add('ve-due', 'info', 'Vaginal examination not recorded for over 4 hours.', 'Monitoring')
  }

  // ── Overall level and headline ──
  const level = closed ? 'closed' : !last && rec.admissionDilatation == null ? 'none'
    : findings.some(f => f.severity === 'danger') ? 'danger' : findings.some(f => f.severity === 'alert') ? 'alert' : 'normal'
  if (level === 'normal' && !inSecond) {
    act('continue', 'Continue routine monitoring', 'Fetal heart, contractions and pulse every 30 minutes; BP, temperature and vaginal examination every 4 hours; encourage fluids, food, mobility and an upright position; let her empty her bladder every 2 hours.', 9)
  }
  if (flags.hypertensive && !actions.has('mgso4')) act('bp-recheck', 'Recheck BP in 15 minutes', 'Test urine for protein; ask about headache, visual disturbance and epigastric pain.', 4)
  if (risks.includes('Previous postpartum haemorrhage') || risks.includes('Grand multipara (5 or more births)') || risks.includes('Multiple pregnancy') || risks.includes('Anaemia (Hb below 10 g/dL)')) {
    act('pph-prep', 'Prepare for postpartum haemorrhage', 'Risk factors for PPH: IV line in place, oxytocin drawn up for active management of the third stage, blood donor identified.', 6)
  }
  if (risks.includes('HIV positive')) act('pmtct', 'Prevention of mother-to-child transmission', 'Continue ART, avoid prolonged rupture of membranes and routine episiotomy; give the baby prophylaxis after birth.', 7)

  const sorted = [...actions.values()].sort((a, b) => a.priority - b.priority)
  findings.sort((a, b) => sev[b.severity] - sev[a.severity])
  const headline = closed ? (rec.status === 'delivered' ? 'Delivered' : 'Referred')
    : level === 'none' ? 'No observations yet — record the first observation'
      : level === 'danger' ? `DANGER — ${sorted[0]?.label || 'act now'}`
        : level === 'alert' ? `ALERT — ${sorted[0]?.label || 'review and act'}`
          : inSecond ? 'Second stage — prepare for delivery' : 'Progressing normally'
  return { level, headline, findings, actions: sorted, flags, hoursActive, hoursSinceAdmission, inSecond, dilatation: dil, lastObservationAt: last?.at || null }
}

/** One-line check of a single observation (used for the live preview while typing). */
export function checkDraft(rec, draft) {
  const trial = { ...rec, observations: [...(rec.observations || []), { ...cleanObservation(draft), id: 'draft' }] }
  return assessLabour(trial, new Date(fromLocalInput(draft.at) || Date.now()))
}

export const LEVEL_LABELS = { danger: 'Danger', alert: 'Alert', normal: 'Normal', none: 'Not started', closed: 'Closed' }
