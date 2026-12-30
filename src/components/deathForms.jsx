// Forms of the Maternal Death Recommendation tool: the death (line-list entry and review findings),
// a recommendation (what, action points, who, by when, which risk factors it addresses) and a
// monitoring review of a recommendation.
import React from 'react'
import { Field } from './ui.jsx'
import { LocationFields } from './forms.jsx'
import {
  AVOIDABLE, CAUSE_OPTIONS, DELAYS, FACILITY_CADENCE, LEVELS, LINK_OPTIONS, PLACE_OPTIONS, REVIEWERS, RISK_TAGS, STATUS_LABELS, STATUS_OPTIONS, TIMING_OPTIONS,
} from '../lib/deathsEngine.js'

const today = () => new Date().toISOString().slice(0, 10)
const num = v => (v === '' || v == null ? null : Number(v))

// ── Death ─────────────────────────────────────────────────────────────

export const emptyDeath = () => ({
  region: '', district: '', subdistrict: '', facility: '',
  name: '', age: '', gravida: '', parity: '', community: '',
  dateOfDeath: '', placeOfDeath: PLACE_OPTIONS[0], timing: '', gestationalAge: '',
  cause: '', causeDetail: '', riskFactors: [], delays: [], avoidable: 'Undetermined',
  reviewDate: '', reviewedBy: '', findings: '',
})

export const deathToForm = d => {
  const f = emptyDeath()
  for (const k of Object.keys(f)) if (d[k] != null) f[k] = Array.isArray(d[k]) ? [...d[k]] : typeof f[k] === 'string' ? String(d[k]) : d[k]
  return f
}

export function validateDeath(v) {
  const e = {}
  if (!v.district) e.district = 'Choose the district.'
  if (!v.facility) e.facility = 'Choose the health facility that reviews this death.'
  if (!v.dateOfDeath) e.dateOfDeath = 'Enter the date of death.'
  else if (v.dateOfDeath > today()) e.dateOfDeath = 'The date cannot be in the future.'
  const age = num(v.age)
  if (age == null) e.age = 'Enter her age.'
  else if (!(age >= 10 && age <= 60)) e.age = 'Age must be between 10 and 60.'
  if (!v.cause) e.cause = 'Choose the main cause (Other / unknown if not yet known).'
  if (v.reviewDate && v.dateOfDeath && v.reviewDate < v.dateOfDeath) e.reviewDate = 'The review cannot be before the death.'
  return e
}

export const cleanDeath = v => ({
  ...v,
  name: v.name.trim(), community: v.community.trim(), causeDetail: v.causeDetail.trim(), findings: v.findings.trim(),
  age: num(v.age), gravida: num(v.gravida), parity: num(v.parity), gestationalAge: num(v.gestationalAge),
  reviewDate: v.reviewDate || null,
})

function Chips({ options, value, onChange, label }) {
  const toggle = k => onChange(value.includes(k) ? value.filter(x => x !== k) : [...value, k])
  return (
    <div className="checks" role="group" aria-label={label}>
      {options.map(o => {
        const on = value.includes(o.key)
        return <label key={o.key} className={`check ${on ? 'on' : ''}`}><input type="checkbox" checked={on} onChange={() => toggle(o.key)} /> {o.label}</label>
      })}
    </div>
  )
}

export function DeathFields({ values, errors = {}, onChange }) {
  const set = k => e => onChange({ ...values, [k]: e.target.value })
  return (
    <>
      <div className="section-title">Where the death is reviewed</div>
      <div className="form-grid location-grid">
        <LocationFields values={values} errors={errors} onChange={onChange} />
      </div>

      <div className="section-title">The woman</div>
      <div className="form-grid">
        <Field label="Name or initials" hint="Optional"><input value={values.name} onChange={set('name')} autoComplete="off" /></Field>
        <Field label="Age (years)" required error={errors.age}><input type="number" min="10" max="60" value={values.age} onChange={set('age')} /></Field>
        <Field label="Gravida"><input type="number" min="1" max="20" value={values.gravida} onChange={set('gravida')} /></Field>
        <Field label="Parity"><input type="number" min="0" max="20" value={values.parity} onChange={set('parity')} /></Field>
        <Field label="Community / town" hint="Optional"><input value={values.community} onChange={set('community')} /></Field>
      </div>

      <div className="section-title">The death</div>
      <div className="form-grid">
        <Field label="Date of death" required error={errors.dateOfDeath}><input type="date" max={today()} value={values.dateOfDeath} onChange={set('dateOfDeath')} /></Field>
        <Field label="Place of death">
          <select value={values.placeOfDeath} onChange={set('placeOfDeath')}>{PLACE_OPTIONS.map(o => <option key={o}>{o}</option>)}</select>
        </Field>
        <Field label="Timing">
          <select value={values.timing} onChange={set('timing')}><option value="">— Select —</option>{TIMING_OPTIONS.map(o => <option key={o}>{o}</option>)}</select>
        </Field>
        <Field label="Gestational age (weeks)" hint="If known"><input type="number" min="1" max="45" value={values.gestationalAge} onChange={set('gestationalAge')} /></Field>
        <Field label="Main cause of death" required error={errors.cause}>
          <select value={values.cause} onChange={set('cause')}><option value="">— Select —</option>{CAUSE_OPTIONS.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}</select>
        </Field>
        <Field label="Cause in detail" wide hint="e.g. severe anaemia (Hb 4.2) with heart failure, 2 days postpartum"><input value={values.causeDetail} onChange={set('causeDetail')} /></Field>
      </div>

      <div className="section-title">Contributing risk factors</div>
      <Chips label="Contributing risk factors" options={RISK_TAGS.filter(t => t.key !== 'high-risk' && t.key !== 'other' && t.key !== values.cause)} value={values.riskFactors} onChange={riskFactors => onChange({ ...values, riskFactors })} />

      <div className="section-title">Review findings</div>
      <Chips label="Delays" options={DELAYS} value={values.delays} onChange={delays => onChange({ ...values, delays })} />
      <div className="form-grid" style={{ marginTop: 14 }}>
        <Field label="Review date" error={errors.reviewDate}><input type="date" value={values.reviewDate || ''} onChange={set('reviewDate')} /></Field>
        <Field label="Reviewed by">
          <select value={values.reviewedBy} onChange={set('reviewedBy')}><option value="">— Select —</option>{REVIEWERS.map(o => <option key={o}>{o}</option>)}</select>
        </Field>
        <Field label="Was the death avoidable?">
          <select value={values.avoidable} onChange={set('avoidable')}>{AVOIDABLE.map(o => <option key={o}>{o}</option>)}</select>
        </Field>
        <Field label="Summary of findings" wide><textarea value={values.findings} onChange={set('findings')} placeholder="What happened, the gaps in care and what could have been done differently." /></Field>
      </div>
    </>
  )
}

// ── Recommendation ────────────────────────────────────────────────────

export const emptyRecommendation = (appliesTo = []) => ({
  text: '', actions: '', responsible: '', implementer: 'facility', agreedOn: today(), dueDate: '', facilityEvery: 14, appliesTo,
})

export const recommendationToForm = r => ({ ...emptyRecommendation(), ...r, facilityEvery: Number(r.facilityEvery) === 7 ? 7 : 14, appliesTo: [...(r.appliesTo || [])] })

export function validateRecommendation(v) {
  const e = {}
  if (!v.text.trim()) e.text = 'Write what is to be implemented.'
  if (!v.actions.trim()) e.actions = 'List the agreed action points.'
  if (!v.responsible.trim()) e.responsible = 'Name the person or office responsible.'
  if (!v.dueDate) e.dueDate = 'Enter the agreed completion date.'
  else if (v.agreedOn && v.dueDate < v.agreedOn) e.dueDate = 'The deadline cannot be before the date agreed.'
  return e
}

export const cleanRecommendation = v => ({
  text: v.text.trim(), actions: v.actions.trim(), responsible: v.responsible.trim(), implementer: v.implementer,
  agreedOn: v.agreedOn || today(), dueDate: v.dueDate, facilityEvery: Number(v.facilityEvery) === 7 ? 7 : 14, appliesTo: v.appliesTo,
})

export function RecommendationFields({ values, errors = {}, onChange }) {
  const set = k => e => onChange({ ...values, [k]: e.target.value })
  return (
    <>
      <div className="form-grid">
        <Field label="Recommendation: what is to be implemented" required wide error={errors.text}>
          <textarea value={values.text} onChange={set('text')} placeholder="e.g. Every pregnant woman has her haemoglobin checked at booking and at 28 and 36 weeks." />
        </Field>
        <Field label="Agreed action points" required wide error={errors.actions} hint="One per line">
          <textarea value={values.actions} onChange={set('actions')} placeholder={'Procure HemoCue cuvettes\nTrain midwives on anaemia management\nStart a register of anaemic women'} />
        </Field>
        <Field label="Responsible person / office" required error={errors.responsible}><input value={values.responsible} onChange={set('responsible')} placeholder="e.g. Facility in-charge" /></Field>
        <Field label="Implemented at">
          <select value={values.implementer} onChange={set('implementer')}>{LEVELS.map(l => <option key={l.key} value={l.key}>{l.label} level</option>)}</select>
        </Field>
        <Field label="Date agreed"><input type="date" value={values.agreedOn} onChange={set('agreedOn')} /></Field>
        <Field label="Agreed timeline: complete by" required error={errors.dueDate}><input type="date" value={values.dueDate} onChange={set('dueDate')} /></Field>
        <Field label="Facility monitoring" hint="District reviews monthly, region quarterly">
          <select value={values.facilityEvery} onChange={e => onChange({ ...values, facilityEvery: Number(e.target.value) })}>
            {FACILITY_CADENCE.map(c => <option key={c.days} value={c.days}>{c.label}</option>)}
          </select>
        </Field>
      </div>
      <div className="section-title">Remind the facility when a woman has</div>
      <p className="faint" style={{ margin: '-4px 0 8px' }}>When this facility registers or sees a woman with one of these, the High Risk Pregnancy tool shows this recommendation again.</p>
      <Chips label="Applies to" options={LINK_OPTIONS} value={values.appliesTo} onChange={appliesTo => onChange({ ...values, appliesTo })} />
    </>
  )
}

// ── Monitoring review ─────────────────────────────────────────────────

export function ReviewFields({ values, errors = {}, onChange, pickLevel }) {
  const set = k => e => onChange({ ...values, [k]: e.target.value })
  return (
    <div className="form-grid">
      {pickLevel && (
        <Field label="Review level" required error={errors.level}>
          <select value={values.level || ''} onChange={set('level')}><option value="">— Select —</option>{LEVELS.map(l => <option key={l.key} value={l.key}>{l.label} ({l.cadence})</option>)}</select>
        </Field>
      )}
      <Field label="Status now" required>
        <select value={values.status} onChange={set('status')}>{STATUS_OPTIONS.map(s => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}</select>
      </Field>
      <Field label="What was found or done" required wide error={errors.note}>
        <textarea value={values.note} onChange={set('note')} placeholder="Progress on the action points, evidence seen, challenges and next steps." />
      </Field>
    </div>
  )
}
