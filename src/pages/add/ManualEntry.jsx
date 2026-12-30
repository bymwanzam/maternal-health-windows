import React, { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useData } from '../../DataContext.jsx'
import { useAuth } from '../../AuthContext.jsx'
import { validatePatient, validateVisit } from '../../lib/validation.js'
import { assessPatient, enrichPatient } from '../../lib/assess.js'
import DeathLessons from '../../components/DeathLessons.jsx'
import { RiskBadge } from '../../components/ui.jsx'
import { DEFAULT_REGION } from '../../lib/orgUnits.js'
import { EMPTY_PATIENT, PatientFields, VisitFields, cleanPatient, cleanVisit, emptyVisit } from '../../components/forms.jsx'

export default function ManualEntry() {
  const { addPatient, notify, settings } = useData()
  const navigate = useNavigate()
  const { user } = useAuth()
  // Start from the user's own district / sub-district / facility
  const blank = useMemo(() => ({
    ...EMPTY_PATIENT,
    region: user.region || DEFAULT_REGION,
    district: user.district || '', subdistrict: user.role === 'facility' ? user.subdistrict || '' : '', facility: user.role === 'facility' ? user.facility || '' : '',
  }), [user])
  const [patient, setPatient] = useState(blank)
  const [visit, setVisit] = useState(emptyVisit)
  const [errors, setErrors] = useState({ patient: {}, visit: {} })

  // The draft as an assessed record, for the reminder of maternal death recommendations at this facility.
  const draft = useMemo(() => (patient.facility ? enrichPatient({ ...cleanPatient(patient), visits: [cleanVisit(visit)] }, settings) : null), [patient, visit, settings])

  // Live preview of the risk result while typing.
  const preview = useMemo(() => {
    if (!patient.age) return null
    return assessPatient({ ...cleanPatient(patient), visits: [cleanVisit(visit)] }, settings)
  }, [patient, visit, settings])

  function submit(e) {
    e.preventDefault()
    const pe = validatePatient(patient, { requireLocation: true })
    const ve = validateVisit(visit, { requireClinical: true })
    setErrors({ patient: pe, visit: ve })
    if (Object.keys(pe).length || Object.keys(ve).length) {
      notify('Please correct the highlighted fields.', 'error')
      return
    }
    const id = addPatient(cleanPatient(patient), cleanVisit(visit))
    notify(`${patient.name.trim()} registered.`)
    navigate(`/patients/${id}`)
  }

  return (
    <form className="card" onSubmit={submit} noValidate>
      <div className="section-title">Woman's details</div>
      <PatientFields values={patient} errors={errors.patient} onChange={setPatient} />
      <div className="section-title">First ANC visit (booking)</div>
      <VisitFields values={visit} errors={errors.visit} onChange={setVisit} required thresholds={settings?.thresholds} />
      {draft && <DeathLessons compact patient={draft} />}
      <div className="form-foot" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <div>{preview && <span className="muted">Risk preview: <RiskBadge level={preview.level} score={preview.score} /></span>}</div>
        <div className="actions">
          <button className="btn" type="button" onClick={() => { setPatient(blank); setVisit(emptyVisit()); setErrors({ patient: {}, visit: {} }) }}>Clear</button>
          <button className="btn primary" type="submit">Register & assess</button>
        </div>
      </div>
    </form>
  )
}
