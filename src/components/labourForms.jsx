// Forms for the labour monitoring module: admission, one partograph observation, and the outcome.
import React, { useState } from 'react'
import { Field } from './ui.jsx'
import { LocationFields } from './forms.jsx'
import { useData } from '../DataContext.jsx'
import { isValidPhoneNumber } from '../lib/validation.js'
import {
  ACTIVE_PHASE_OPTIONS, CONTRACTION_DURATIONS, DANGER_SIGNS, DECELERATION_OPTIONS, DELIVERY_MODES, DEFAULT_ACTIVE_CM, LIQUOR_OPTIONS,
  RISK_FACTORS, URINE_GRADES, toLocalInput, fromLocalInput,
} from '../lib/labourEngine.js'

const n = v => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v))
const s = v => (v == null ? '' : String(v))

export const emptyAdmission = () => ({
  patientId: null, name: '', age: '', gravida: '', parity: '', gestationalAge: '', phone: '', hospitalNo: '',
  admittedAt: toLocalInput(new Date()), membranes: 'intact', membranesRupturedAt: '', admissionDilatation: '', admissionDescent: '',
  bloodGroup: '', haemoglobin: '', riskFactors: [], activePhaseCm: DEFAULT_ACTIVE_CM, notes: '',
  region: '', district: '', subdistrict: '', facility: '',
})

export function admissionToForm(rec) {
  return {
    ...emptyAdmission(), ...rec,
    age: s(rec.age), gravida: s(rec.gravida), parity: s(rec.parity), gestationalAge: s(rec.gestationalAge), phone: rec.phone || '', hospitalNo: rec.hospitalNo || '',
    admittedAt: toLocalInput(rec.admittedAt), membranes: rec.membranesRupturedAt ? 'ruptured' : 'intact', membranesRupturedAt: toLocalInput(rec.membranesRupturedAt),
    admissionDilatation: s(rec.admissionDilatation), admissionDescent: s(rec.admissionDescent), bloodGroup: rec.bloodGroup || '', haemoglobin: s(rec.haemoglobin),
    riskFactors: rec.riskFactors || [], activePhaseCm: rec.activePhaseCm === 4 ? 4 : DEFAULT_ACTIVE_CM, notes: rec.notes || '',
    region: rec.region || '', district: rec.district || '', subdistrict: rec.subdistrict || '', facility: rec.facility || '',
  }
}

export function cleanAdmission(v) {
  const { membranes, ...rest } = v
  return {
    ...rest, name: v.name.trim(), age: n(v.age), gravida: n(v.gravida), parity: n(v.parity), gestationalAge: n(v.gestationalAge), phone: v.phone.trim(), hospitalNo: v.hospitalNo.trim(),
    admittedAt: fromLocalInput(v.admittedAt) || new Date().toISOString(),
    membranesRupturedAt: membranes === 'ruptured' ? fromLocalInput(v.membranesRupturedAt) || fromLocalInput(v.admittedAt) : null,
    admissionDilatation: n(v.admissionDilatation), admissionDescent: n(v.admissionDescent), haemoglobin: n(v.haemoglobin),
    activePhaseCm: Number(v.activePhaseCm) === 4 ? 4 : DEFAULT_ACTIVE_CM, notes: v.notes.trim(),
  }
}

export function validateAdmission(v) {
  const e = {}
  if (!v.name.trim()) e.name = 'Enter her name.'
  const age = n(v.age)
  if (age == null || age < 10 || age > 60) e.age = 'Enter an age between 10 and 60.'
  if (v.parity === '' || n(v.parity) == null || n(v.parity) < 0) e.parity = 'Enter the number of previous births (0 for a first baby).'
  if (!fromLocalInput(v.admittedAt)) e.admittedAt = 'Enter the date and time of admission.'
  else if (new Date(v.admittedAt) > new Date(Date.now() + 5 * 60000)) e.admittedAt = 'Admission time is in the future.'
  if (v.membranes === 'ruptured' && v.membranesRupturedAt && new Date(v.membranesRupturedAt) > new Date(Date.now() + 5 * 60000)) e.membranesRupturedAt = 'Time is in the future.'
  if (v.admissionDilatation !== '' && (n(v.admissionDilatation) == null || n(v.admissionDilatation) < 0 || n(v.admissionDilatation) > 10)) e.admissionDilatation = '0 to 10 cm.'
  if (v.phone && !isValidPhoneNumber(v.phone)) e.phone = 'Enter a valid Ghana phone number.'
  if (!v.district) e.district = 'Select the district.'
  if (!v.facility) e.facility = 'Select the facility.'
  return e
}

/** Pick a woman already registered for ANC: fills name, age, parity, phone and location. */
function PatientPicker({ values, onChange }) {
  const { patients } = useData()
  const [q, setQ] = useState('')
  const matches = q.trim().length < 2 ? [] : patients.filter(p => p.name.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8)
  const linked = values.patientId ? patients.find(p => p.id === values.patientId) : null
  const pick = p => {
    onChange({
      ...values, patientId: p.id, name: p.name, age: s(p.age), parity: s(p.parity), phone: p.phone || '',
      region: p.region || values.region, district: p.district || values.district, subdistrict: p.subdistrict || values.subdistrict, facility: p.facility || values.facility,
      riskFactors: Array.from(new Set([...values.riskFactors, ...riskFactorsFromPatient(p)])),
    })
    setQ('')
  }
  return (
    <div className="picker">
      <Field label="Registered for ANC here?" hint="Search by name to copy her details and risk factors from the ANC record.">
        <input type="search" placeholder="Type a name…" value={q} onChange={e => setQ(e.target.value)} />
      </Field>
      {matches.length > 0 && (
        <div className="picker-list" role="listbox">
          {matches.map(p => (
            <button key={p.id} type="button" role="option" aria-selected={false} onClick={() => pick(p)}>
              <b>{p.name}</b><span className="faint">{p.age ?? '—'} y · para {p.parity ?? '—'} · {p.facility || p.district || '—'} · {p.assessment?.level === 'high' ? 'HIGH RISK' : p.assessment?.level || ''}</span>
            </button>
          ))}
        </div>
      )}
      {linked && <p className="faint">Linked to ANC record of <b>{linked.name}</b> ({linked.totalVisits} visit{linked.totalVisits === 1 ? '' : 's'}, {linked.assessment.level} risk). <button type="button" className="link" onClick={() => onChange({ ...values, patientId: null })}>Unlink</button></p>}
    </div>
  )
}

/** Risk factors in labour that follow from the ANC record. */
export function riskFactorsFromPatient(p) {
  const out = []
  const a = p.assessment
  const last = p.visits?.[p.visits.length - 1]
  if (p.age != null && (p.age < 18 || p.age > 35)) out.push('Age under 18 or over 35')
  if (p.parity != null && p.parity >= 5) out.push('Grand multipara (5 or more births)')
  if (p.parity === 0) out.push('Primigravida')
  if (last?.haemoglobin != null && last.haemoglobin < 10) out.push('Anaemia (Hb below 10 g/dL)')
  if (last?.bpSystolic >= 140 || last?.bpDiastolic >= 90) out.push('Hypertension / pre-eclampsia')
  const pc = String(p.previousComplications || '').toLowerCase()
  if (pc.includes('caesarean') || pc.includes('c-section') || pc.includes('cs')) out.push('Previous caesarean section')
  if (pc.includes('haemorrhage') || pc.includes('pph') || pc.includes('bleeding')) out.push('Previous postpartum haemorrhage')
  if (pc.includes('stillbirth')) out.push('Previous stillbirth')
  if (a?.rules?.some(r => /multiple|twin/i.test(r.message))) out.push('Multiple pregnancy')
  return out
}

export function AdmissionFields({ values, errors = {}, onChange, editing = false }) {
  const set = k => e => onChange({ ...values, [k]: e.target.value })
  const toggle = f => onChange({ ...values, riskFactors: values.riskFactors.includes(f) ? values.riskFactors.filter(x => x !== f) : [...values.riskFactors, f] })
  return (
    <>
      {!editing && <PatientPicker values={values} onChange={onChange} />}
      <div className="section-title">Woman</div>
      <div className="form-grid">
        <Field label="Full name" required error={errors.name}><input value={values.name} onChange={set('name')} autoComplete="off" /></Field>
        <Field label="Age (years)" required error={errors.age}><input type="number" inputMode="numeric" min="10" max="60" value={values.age} onChange={set('age')} /></Field>
        <Field label="Gravida" hint="Number of pregnancies including this one"><input type="number" min="1" max="20" value={values.gravida} onChange={set('gravida')} /></Field>
        <Field label="Para" required error={errors.parity} hint="Previous births (0 = first baby)"><input type="number" min="0" max="15" value={values.parity} onChange={set('parity')} /></Field>
        <Field label="Gestational age (weeks)"><input type="number" min="20" max="45" value={values.gestationalAge} onChange={set('gestationalAge')} /></Field>
        <Field label="Phone number" error={errors.phone} hint="Optional"><input type="tel" value={values.phone} onChange={set('phone')} /></Field>
        <Field label="Hospital / folder no."><input value={values.hospitalNo} onChange={set('hospitalNo')} /></Field>
        <Field label="Blood group">
          <select value={values.bloodGroup} onChange={set('bloodGroup')}>
            <option value="">— Unknown —</option>
            {['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'].map(g => <option key={g}>{g}</option>)}
          </select>
        </Field>
        <Field label="Haemoglobin (g/dL)"><input type="number" step="0.1" min="2" max="20" value={values.haemoglobin} onChange={set('haemoglobin')} /></Field>
      </div>
      <div className="section-title">Admission</div>
      <div className="form-grid">
        <Field label="Date and time of admission" required error={errors.admittedAt}><input type="datetime-local" value={values.admittedAt} onChange={set('admittedAt')} /></Field>
        <Field label="Membranes">
          <select value={values.membranes} onChange={set('membranes')}>
            <option value="intact">Intact</option>
            <option value="ruptured">Ruptured</option>
          </select>
        </Field>
        {values.membranes === 'ruptured' && (
          <Field label="Time membranes ruptured" error={errors.membranesRupturedAt} hint="Leave blank if at admission"><input type="datetime-local" value={values.membranesRupturedAt} onChange={set('membranesRupturedAt')} /></Field>
        )}
        <Field label="Cervical dilatation on admission (cm)" error={errors.admissionDilatation}><input type="number" min="0" max="10" value={values.admissionDilatation} onChange={set('admissionDilatation')} /></Field>
        <Field label="Descent of head (fifths palpable)">
          <select value={values.admissionDescent} onChange={set('admissionDescent')}>
            <option value="">— Not recorded —</option>
            {[5, 4, 3, 2, 1, 0].map(f => <option key={f} value={f}>{f}/5</option>)}
          </select>
        </Field>
        <Field label="Partograph" hint="Where the active phase and alert line start">
          <select value={values.activePhaseCm} onChange={set('activePhaseCm')}>
            {ACTIVE_PHASE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
      </div>
      <div className="section-title">Risk factors</div>
      <div className="checks">
        {RISK_FACTORS.map(f => (
          <label key={f} className={`check ${values.riskFactors.includes(f) ? 'on' : ''}`}>
            <input type="checkbox" checked={values.riskFactors.includes(f)} onChange={() => toggle(f)} /> {f}
          </label>
        ))}
      </div>
      <div className="section-title">Place</div>
      <div className="form-grid">
        <LocationFields values={values} errors={errors} onChange={onChange} />
      </div>
      <div className="form-grid" style={{ marginTop: 14 }}>
        <Field label="Notes on admission" wide><textarea value={values.notes} onChange={set('notes')} /></Field>
      </div>
    </>
  )
}

/** One partograph observation. `previous` pre-fills the slower-changing values for the hint text. */
export function ObservationFields({ values, errors = {}, onChange }) {
  const set = k => e => onChange({ ...values, [k]: e.target.value })
  const toggle = f => onChange({ ...values, dangerSigns: values.dangerSigns.includes(f) ? values.dangerSigns.filter(x => x !== f) : [...values.dangerSigns, f] })
  return (
    <>
      <div className="form-grid">
        <Field label="Date and time" required error={errors.at}><input type="datetime-local" value={values.at} onChange={set('at')} /></Field>
      </div>
      <div className="section-title">Fetal condition</div>
      <div className="form-grid">
        <Field label="Fetal heart rate (/min)" error={errors.fhr} hint="Count for a full minute after a contraction"><input type="number" inputMode="numeric" min="40" max="240" value={values.fhr} onChange={set('fhr')} /></Field>
        <Field label="Decelerations">
          <select value={values.decelerations} onChange={set('decelerations')}>{DECELERATION_OPTIONS.map(o => <option key={o}>{o}</option>)}</select>
        </Field>
        <Field label="Liquor">
          <select value={values.liquor} onChange={set('liquor')}>{LIQUOR_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
        </Field>
        <Field label="Moulding">
          <select value={values.moulding} onChange={set('moulding')}>
            <option value="0">0 — bones separated</option><option value="1">+ — bones touching</option><option value="2">++ — overlapping, reducible</option><option value="3">+++ — overlapping, not reducible</option>
          </select>
        </Field>
        <Field label="Caput">
          <select value={values.caput} onChange={set('caput')}><option value="0">0</option><option value="1">+</option><option value="2">++</option><option value="3">+++</option></select>
        </Field>
      </div>
      <div className="section-title">Progress of labour</div>
      <div className="form-grid">
        <Field label="Cervical dilatation (cm)" error={errors.dilatation} hint="Vaginal examination every 4 hours"><input type="number" inputMode="numeric" min="0" max="10" value={values.dilatation} onChange={set('dilatation')} /></Field>
        <Field label="Descent of head (fifths palpable)">
          <select value={values.descent} onChange={set('descent')}>
            <option value="">— Not examined —</option>
            {[5, 4, 3, 2, 1, 0].map(f => <option key={f} value={f}>{f}/5</option>)}
          </select>
        </Field>
        <Field label="Contractions in 10 minutes" error={errors.contractions}><input type="number" inputMode="numeric" min="0" max="10" value={values.contractions} onChange={set('contractions')} /></Field>
        <Field label="Duration of contractions">
          <select value={values.contractionDuration} onChange={set('contractionDuration')}>{CONTRACTION_DURATIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
        </Field>
      </div>
      <div className="section-title">Maternal condition</div>
      <div className="form-grid">
        <Field label="Pulse (/min)" error={errors.pulse}><input type="number" inputMode="numeric" min="30" max="220" value={values.pulse} onChange={set('pulse')} /></Field>
        <Field label="BP systolic" error={errors.systolic}><input type="number" inputMode="numeric" min="50" max="260" value={values.systolic} onChange={set('systolic')} /></Field>
        <Field label="BP diastolic" error={errors.diastolic}><input type="number" inputMode="numeric" min="20" max="160" value={values.diastolic} onChange={set('diastolic')} /></Field>
        <Field label="Temperature (°C)" error={errors.temperature}><input type="number" inputMode="decimal" step="0.1" min="33" max="43" value={values.temperature} onChange={set('temperature')} /></Field>
        <Field label="Urine protein"><select value={values.urineProtein} onChange={set('urineProtein')}>{URINE_GRADES.map(g => <option key={g}>{g}</option>)}</select></Field>
        <Field label="Urine acetone (ketones)"><select value={values.urineKetones} onChange={set('urineKetones')}>{URINE_GRADES.map(g => <option key={g}>{g}</option>)}</select></Field>
        <Field label="Urine volume (mL)"><input type="number" inputMode="numeric" min="0" max="3000" value={values.urineVolume} onChange={set('urineVolume')} /></Field>
      </div>
      <div className="section-title">Treatment given</div>
      <div className="form-grid">
        <Field label="Oxytocin (units per litre)" hint="Blank if not running"><input type="number" inputMode="decimal" step="0.5" min="0" max="40" value={values.oxytocin} onChange={set('oxytocin')} /></Field>
        <Field label="Oxytocin drops per minute"><input type="number" inputMode="numeric" min="0" max="80" value={values.oxytocinDrops} onChange={set('oxytocinDrops')} /></Field>
        <Field label="IV fluids" hint="e.g. RL 1 L"><input value={values.ivFluids} onChange={set('ivFluids')} /></Field>
        <Field label="Drugs given" hint="e.g. Ampicillin 2 g IV"><input value={values.drugs} onChange={set('drugs')} /></Field>
      </div>
      <div className="section-title">Danger signs</div>
      <div className="checks">
        {DANGER_SIGNS.map(f => (
          <label key={f} className={`check ${values.dangerSigns.includes(f) ? 'on' : ''}`}>
            <input type="checkbox" checked={values.dangerSigns.includes(f)} onChange={() => toggle(f)} /> {f}
          </label>
        ))}
      </div>
      <div className="form-grid" style={{ marginTop: 14 }}>
        <Field label="Notes" wide><textarea value={values.notes} onChange={set('notes')} placeholder="Position, food and fluids, companion, pain relief, what you told her…" /></Field>
      </div>
    </>
  )
}

export function validateObservation(v) {
  const e = {}
  if (!fromLocalInput(v.at)) e.at = 'Enter the date and time.'
  else if (new Date(v.at) > new Date(Date.now() + 5 * 60000)) e.at = 'Time is in the future.'
  const inRange = (k, lo, hi, label) => { if (v[k] !== '' && (n(v[k]) == null || n(v[k]) < lo || n(v[k]) > hi)) e[k] = `${label} must be between ${lo} and ${hi}.` }
  inRange('fhr', 40, 240, 'Fetal heart rate')
  inRange('dilatation', 0, 10, 'Dilatation')
  inRange('contractions', 0, 10, 'Contractions')
  inRange('pulse', 30, 220, 'Pulse')
  inRange('systolic', 50, 260, 'Systolic BP')
  inRange('diastolic', 20, 160, 'Diastolic BP')
  inRange('temperature', 33, 43, 'Temperature')
  if ((v.systolic === '') !== (v.diastolic === '')) e[v.systolic === '' ? 'systolic' : 'diastolic'] = 'Enter both systolic and diastolic.'
  const any = ['fhr', 'dilatation', 'contractions', 'pulse', 'systolic', 'temperature'].some(k => v[k] !== '') || v.dangerSigns.length || v.notes.trim() || v.drugs.trim()
  if (!any) e.fhr = 'Record at least one observation.'
  return e
}

export const emptyOutcome = () => ({
  status: 'in-labour', deliveredAt: '', mode: DELIVERY_MODES[0], babyOutcome: 'Live birth', sex: '', birthWeight: '', apgar1: '', apgar5: '',
  bloodLoss: '', perineum: 'Intact', placenta: 'Complete', complications: '', referredTo: '', referralReason: '', referredAt: '', notes: '',
})
export const outcomeToForm = rec => ({
  ...emptyOutcome(), ...(rec.outcome || {}), status: rec.status || 'in-labour',
  deliveredAt: toLocalInput(rec.outcome?.deliveredAt), referredAt: toLocalInput(rec.outcome?.referredAt),
  birthWeight: s(rec.outcome?.birthWeight), apgar1: s(rec.outcome?.apgar1), apgar5: s(rec.outcome?.apgar5), bloodLoss: s(rec.outcome?.bloodLoss),
})
export function cleanOutcome(v) {
  const { status, ...o } = v
  return {
    status,
    outcome: status === 'in-labour' ? null : {
      ...o, deliveredAt: fromLocalInput(v.deliveredAt), referredAt: fromLocalInput(v.referredAt),
      birthWeight: n(v.birthWeight), apgar1: n(v.apgar1), apgar5: n(v.apgar5), bloodLoss: n(v.bloodLoss),
    },
  }
}
export function validateOutcome(v) {
  const e = {}
  if (v.status === 'delivered' && !fromLocalInput(v.deliveredAt)) e.deliveredAt = 'Enter the time of delivery.'
  if (v.status === 'referred' && !v.referredTo.trim()) e.referredTo = 'Where was she referred to?'
  if (v.birthWeight !== '' && (n(v.birthWeight) < 300 || n(v.birthWeight) > 7000)) e.birthWeight = 'Weight in grams (300–7000).'
  return e
}

export function OutcomeFields({ values, errors = {}, onChange }) {
  const set = k => e => onChange({ ...values, [k]: e.target.value })
  return (
    <>
      <div className="form-grid">
        <Field label="Status" required>
          <select value={values.status} onChange={set('status')}>
            <option value="in-labour">Still in labour</option><option value="delivered">Delivered</option><option value="referred">Referred</option>
          </select>
        </Field>
      </div>
      {values.status === 'referred' && (
        <>
          <div className="section-title">Referral</div>
          <div className="form-grid">
            <Field label="Referred to" required error={errors.referredTo}><input value={values.referredTo} onChange={set('referredTo')} placeholder="Hospital" /></Field>
            <Field label="Time of referral"><input type="datetime-local" value={values.referredAt} onChange={set('referredAt')} /></Field>
            <Field label="Reason for referral" wide><textarea value={values.referralReason} onChange={set('referralReason')} /></Field>
          </div>
        </>
      )}
      {values.status === 'delivered' && (
        <>
          <div className="section-title">Delivery</div>
          <div className="form-grid">
            <Field label="Time of delivery" required error={errors.deliveredAt}><input type="datetime-local" value={values.deliveredAt} onChange={set('deliveredAt')} /></Field>
            <Field label="Mode of delivery"><select value={values.mode} onChange={set('mode')}>{DELIVERY_MODES.filter(m => !m.startsWith('Referred')).map(m => <option key={m}>{m}</option>)}</select></Field>
            <Field label="Blood loss (mL)"><input type="number" min="0" max="5000" value={values.bloodLoss} onChange={set('bloodLoss')} /></Field>
            <Field label="Perineum"><select value={values.perineum} onChange={set('perineum')}>{['Intact', 'First-degree tear', 'Second-degree tear', 'Third/fourth-degree tear', 'Episiotomy'].map(m => <option key={m}>{m}</option>)}</select></Field>
            <Field label="Placenta"><select value={values.placenta} onChange={set('placenta')}>{['Complete', 'Incomplete', 'Retained', 'Manual removal'].map(m => <option key={m}>{m}</option>)}</select></Field>
          </div>
          <div className="section-title">Baby</div>
          <div className="form-grid">
            <Field label="Outcome"><select value={values.babyOutcome} onChange={set('babyOutcome')}>{['Live birth', 'Fresh stillbirth', 'Macerated stillbirth', 'Early neonatal death'].map(m => <option key={m}>{m}</option>)}</select></Field>
            <Field label="Sex"><select value={values.sex} onChange={set('sex')}><option value="">—</option><option>Female</option><option>Male</option></select></Field>
            <Field label="Birth weight (g)" error={errors.birthWeight}><input type="number" min="300" max="7000" value={values.birthWeight} onChange={set('birthWeight')} /></Field>
            <Field label="Apgar at 1 min"><input type="number" min="0" max="10" value={values.apgar1} onChange={set('apgar1')} /></Field>
            <Field label="Apgar at 5 min"><input type="number" min="0" max="10" value={values.apgar5} onChange={set('apgar5')} /></Field>
          </div>
        </>
      )}
      {values.status !== 'in-labour' && (
        <div className="form-grid" style={{ marginTop: 14 }}>
          <Field label="Complications" wide><input value={values.complications} onChange={set('complications')} placeholder="e.g. PPH 800 mL managed with oxytocin and misoprostol" /></Field>
          <Field label="Notes" wide><textarea value={values.notes} onChange={set('notes')} /></Field>
        </div>
      )}
    </>
  )
}
