import React, { useRef } from 'react'
import { Field } from './ui.jsx'
import { COMPLICATION_OPTIONS, DANGER_SIGN_OPTIONS, MALARIA_RESULTS } from '../lib/constants.js'
import { useLocations } from '../lib/mapData.js'
import { DEFAULT_REGION, REGIONS } from '../lib/orgUnits.js'
import { useAuth } from '../AuthContext.jsx'
import { DIAGNOSIS_OPTIONS, suggestDiagnoses } from '../lib/diagnosis.js'

// Household address details.
export const EMPTY_HOUSEHOLD = {
  houseOwner: '', landmark: '', houseNo: '', ghanaPost: '',
}
export const EMPTY_PATIENT = {
  name: '', age: '', village: '', phone: '', parity: '', previousComplications: 'None', region: '', facility: '', district: '', subdistrict: '', externalId: '',
  household: { ...EMPTY_HOUSEHOLD },
}
export const emptyVisit = () => ({
  date: new Date().toISOString().slice(0, 10), gestationalAge: '', bpSystolic: '', bpDiastolic: '', haemoglobin: '',
  weight: '', malariaResult: 'Negative', dangerSigns: [], ironGiven: true, folicGiven: true, diagnosis: '', notes: '', nextVisitDate: '',
})

const n = v => (v === '' || v == null ? null : Number(v))
export function cleanHousehold(h = {}) {
  const out = {}
  Object.keys(EMPTY_HOUSEHOLD).forEach(k => {
    const v = h[k]
    out[k] = String(v ?? '').trim()
  })
  out.ghanaPost = out.ghanaPost.toUpperCase()
  return out
}
export function cleanPatient(v) {
  const household = cleanHousehold(v.household)
  return {
    ...v, name: v.name.trim(), age: n(v.age), parity: n(v.parity), village: (v.village || '').trim(), phone: v.phone.trim(), externalId: v.externalId?.trim() || null,
    household,
  }
}
export function cleanVisit(v) {
  return {
    ...v,
    gestationalAge: n(v.gestationalAge), bpSystolic: n(v.bpSystolic), bpDiastolic: n(v.bpDiastolic),
    haemoglobin: n(v.haemoglobin), weight: n(v.weight), nextVisitDate: v.nextVisitDate || null, diagnosis: String(v.diagnosis || '').trim(),
  }
}

/** Hides a field's error as soon as the user changes that field after a failed submit.
 *  Keys may be nested paths such as "household.ghanaPost". */
const getPath = (obj, path) => path.split('.').reduce((o, k) => o?.[k], obj)
function useLiveErrors(errors, values) {
  const snap = useRef({ errors: null, values: null })
  if (snap.current.errors !== errors) snap.current = { errors, values }
  return Object.fromEntries(Object.entries(errors || {}).filter(([k]) => getPath(values, k) === getPath(snap.current.values, k)))
}

export function PatientFields({ values, errors = {}, onChange }) {
  const live = useLiveErrors(errors, values)
  const set = k => e => onChange({ ...values, [k]: e.target.value })
  return (
    <>
      <div className="form-grid">
        <Field label="Full name" required error={live.name}><input value={values.name} onChange={set('name')} autoComplete="off" /></Field>
        <Field label="Age (years)" required error={live.age}><input type="number" inputMode="numeric" min="10" max="60" value={values.age} onChange={set('age')} /></Field>
        <Field label="Phone number" error={live.phone} hint="Optional"><input type="tel" value={values.phone} onChange={set('phone')} /></Field>
        <Field label="Parity" error={live.parity} hint="Number of previous births"><input type="number" min="0" max="15" value={values.parity} onChange={set('parity')} /></Field>
        <Field label="Previous complications">
          <select value={values.previousComplications || 'None'} onChange={set('previousComplications')}>
            {COMPLICATION_OPTIONS.map(o => <option key={o}>{o}</option>)}
          </select>
        </Field>
        <Field label="Patient / ANC ID" hint="Optional — helps match later Excel uploads"><input value={values.externalId || ''} onChange={set('externalId')} /></Field>
      </div>
      <div className="section-title">Health facility</div>
      <div className="form-grid location-grid">
        <LocationFields values={values} errors={live} onChange={onChange} />
      </div>
      <HouseholdFields values={values} errors={live} onChange={onChange} />
    </>
  )
}

/** Household address fields. */
function HouseholdFields({ values, errors, onChange }) {
  const h = { ...EMPTY_HOUSEHOLD, ...(values.household || {}) }
  const setH = k => e => onChange({ ...values, household: { ...h, [k]: e.target.value } })
  const err = k => errors[`household.${k}`]
  const val = v => (v == null ? '' : v)
  return (
    <>
      <div className="section-title">Address</div>
      <div className="form-grid">
        <Field label="Name of house / owner"><input value={val(h.houseOwner)} onChange={setH('houseOwner')} /></Field>
        <Field label="Popular landmark"><input value={val(h.landmark)} onChange={setH('landmark')} /></Field>
        <Field label="House No."><input value={val(h.houseNo)} onChange={setH('houseNo')} /></Field>
        <Field label="GhanaPost GPS address" error={err('ghanaPost')} hint="e.g. UB-0123-4567"><input value={val(h.ghanaPost)} onChange={setH('ghanaPost')} style={{ textTransform: 'uppercase' }} /></Field>
      </div>
    </>
  )
}

/** (Region ›) District › Sub-district › Health facility, each narrowing the next. Lists come from the DHIMS2 organisation units. */
export function LocationFields({ values, errors, onChange }) {
  // District and facility users can only record women in their own district / facility; only the super admin picks a region
  const { user } = useAuth()
  const pickRegionToo = user?.role === 'superadmin'
  const region = (pickRegionToo ? values.region : user?.region) || values.region || DEFAULT_REGION
  const { locations, error } = useLocations(region)
  const lockDistrict = user?.role === 'district' || user?.role === 'facility'
  const lockFacility = user?.role === 'facility'
  const districts = locations?.districts ?? []
  const district = districts.find(d => d.name === values.district)
  const subs = district?.subs ?? []
  const sub = subs.find(s => s.name === values.subdistrict)
  const facilities = sub?.facilities ?? []
  // Keep a saved value that is not in the lists (e.g. imported from elsewhere) visible and selectable.
  const extra = (value, list) => (value && !list.some(x => x.name === value)
    ? <option value={value}>{value} (not in {locations?.region || region} list)</option> : null)

  const pickDistrict = e => onChange({ ...values, district: e.target.value, subdistrict: '', facility: '' })
  const pickSub = e => onChange({ ...values, subdistrict: e.target.value, facility: '' })
  const pickFacility = e => onChange({ ...values, facility: e.target.value })
  const loading = !locations && !error

  return (
    <>
      {pickRegionToo && (
        <Field label="Region" required error={errors.region}>
          <select value={region} onChange={e => onChange({ ...values, region: e.target.value, district: '', subdistrict: '', facility: '' })}>
            {!REGIONS.some(r => r.name === region) && <option value={region}>{region}</option>}
            {REGIONS.map(r => <option key={r.id} value={r.name}>{r.name}</option>)}
          </select>
        </Field>
      )}
      <Field label="District" required error={errors.district || error} hint={lockDistrict ? 'Your district' : undefined}>
        <select value={values.district || ''} onChange={pickDistrict} disabled={loading || lockDistrict}>
          <option value="">{loading ? 'Loading…' : '— Select district —'}</option>
          {extra(values.district, districts)}
          {districts.map(d => <option key={d.id} value={d.name}>{d.name}</option>)}
        </select>
      </Field>
      <Field label="Sub-district" required error={errors.subdistrict} hint={!values.district ? 'Select a district first' : undefined}>
        <select value={values.subdistrict || ''} onChange={pickSub} disabled={!values.district || lockFacility}>
          <option value="">— Select sub-district —</option>
          {extra(values.subdistrict, subs)}
          {subs.map(s => <option key={s.id} value={s.name}>{s.name}</option>)}
        </select>
      </Field>
      <Field label="Health facility" required error={errors.facility}
        hint={lockFacility ? 'Your health facility' : !values.subdistrict ? 'Select a sub-district first' : `${facilities.length} facilities in ${values.subdistrict}`}>
        <select value={values.facility || ''} onChange={pickFacility} disabled={!values.subdistrict || lockFacility}>
          <option value="">— Select health facility —</option>
          {extra(values.facility, facilities)}
          {facilities.filter((f, i) => facilities.findIndex(x => x.name === f.name) === i).map(f => <option key={f.id || f.name} value={f.name}>{f.name}{f.type ? ` · ${f.type}` : ''}</option>)}
        </select>
      </Field>
    </>
  )
}

export function VisitFields({ values, errors: submitted = {}, onChange, required = false, thresholds }) {
  const errors = useLiveErrors(submitted, values)
  const set = k => e => onChange({ ...values, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  const toggleSign = s => onChange({
    ...values,
    dangerSigns: values.dangerSigns.includes(s) ? values.dangerSigns.filter(x => x !== s) : [...values.dangerSigns, s],
  })
  return (
    <>
      <div className="form-grid">
        <Field label="Visit date" required error={errors.date}><input type="date" value={values.date} max={new Date().toISOString().slice(0, 10)} onChange={set('date')} /></Field>
        <Field label="Gestational age (weeks)" required={required} error={errors.gestationalAge}><input type="number" min="1" max="42" value={values.gestationalAge} onChange={set('gestationalAge')} /></Field>
        <Field label="BP systolic (mmHg)" required={required} error={errors.bpSystolic}><input type="number" min="60" max="250" value={values.bpSystolic} onChange={set('bpSystolic')} /></Field>
        <Field label="BP diastolic (mmHg)" required={required} error={errors.bpDiastolic}><input type="number" min="40" max="150" value={values.bpDiastolic} onChange={set('bpDiastolic')} /></Field>
        <Field label="Haemoglobin (g/dL)" required={required} error={errors.haemoglobin}><input type="number" step="0.1" min="3" max="20" value={values.haemoglobin} onChange={set('haemoglobin')} /></Field>
        <Field label="Weight (kg)" required={required} error={errors.weight}><input type="number" step="0.1" min="25" max="250" value={values.weight} onChange={set('weight')} /></Field>
        <Field label="Malaria test result">
          <select value={values.malariaResult || ''} onChange={set('malariaResult')}>
            {MALARIA_RESULTS.map(o => <option key={o}>{o}</option>)}
          </select>
        </Field>
        <Field label="Next visit date"><input type="date" value={values.nextVisitDate || ''} onChange={set('nextVisitDate')} /></Field>
        <Field label="Supplements">
          <div className="checks">
            <label className="check"><input type="checkbox" checked={values.ironGiven} onChange={set('ironGiven')} /> Iron</label>
            <label className="check"><input type="checkbox" checked={values.folicGiven} onChange={set('folicGiven')} /> Folic acid</label>
          </div>
        </Field>
      </div>
      <div className="section-title">Danger signs</div>
      <div className="checks" role="group" aria-label="Danger signs">
        {DANGER_SIGN_OPTIONS.map(s => {
          const on = values.dangerSigns.includes(s)
          return (
            <label key={s} className={`check ${on ? 'on' : ''}`}>
              <input type="checkbox" checked={on} onChange={() => toggleSign(s)} /> {s}
            </label>
          )
        })}
      </div>
      <DiagnosisField values={values} onChange={onChange} thresholds={thresholds} />
      <div className="form-grid" style={{ marginTop: 14 }}>
        <Field label="Nurse notes" wide><textarea value={values.notes} onChange={set('notes')} /></Field>
      </div>
    </>
  )
}

/** Diagnosis for this visit: suggestions worked out from the findings above, which the health worker can use, change or ignore. */
function DiagnosisField({ values, onChange, thresholds }) {
  const suggestions = suggestDiagnoses(values, { thresholds })
  const current = values.diagnosis || ''
  const use = name => onChange({ ...values, diagnosis: current.trim() ? `${current.trim()}; ${name}` : name })
  return (
    <>
      <div className="section-title">Diagnosis</div>
      <div className="suggest-box" aria-live="polite">
        <b>Suggested from this visit's findings</b>
        {suggestions.length ? (
          <ul>
            {suggestions.map(d => (
              <li key={d.id}>
                <span>{d.urgent && <span className="chip high">urgent</span>}<b>{d.name}</b><span className="faint"> — {d.basis}</span></span>
                <button className="btn small" type="button" disabled={current.includes(d.name)} onClick={() => use(d.name)}>{current.includes(d.name) ? 'Added' : 'Use'}</button>
              </li>
            ))}
          </ul>
        ) : <p className="faint">No condition suggested by the findings entered so far.</p>}
        <p className="faint">Suggestions support, and do not replace, clinical judgement. Confirm before treating.</p>
      </div>
      <div className="form-grid" style={{ marginTop: 10 }}>
        <Field label="Diagnosis (health worker)" wide hint="Pick a suggestion, choose from the list or type your own. Separate several with ;">
          <input list="diagnosis-options" value={current} onChange={e => onChange({ ...values, diagnosis: e.target.value })} autoComplete="off" />
          <datalist id="diagnosis-options">{DIAGNOSIS_OPTIONS.map(o => <option key={o} value={o} />)}</datalist>
        </Field>
      </div>
    </>
  )
}
