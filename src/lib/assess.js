// Turns a stored patient record (patient + visits[]) into a risk assessment.
import { assessRisk } from './riskEngine.js'
import { suggestDiagnoses } from './diagnosis.js'

const num = v => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v))

export function sortVisits(visits = []) {
  return [...visits].sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')))
}

function isPositive(result) {
  return Boolean(result) && String(result).toLowerCase().includes('positive')
}

export function ageFromDob(dob, at = new Date()) {
  if (!dob) return null
  const d = new Date(dob)
  if (Number.isNaN(d.getTime())) return null
  let age = at.getFullYear() - d.getFullYear()
  const m = at.getMonth() - d.getMonth()
  if (m < 0 || (m === 0 && at.getDate() < d.getDate())) age -= 1
  return age >= 0 && age < 120 ? age : null
}

export function assessPatient(patient, settings) {
  const visits = sortVisits(patient.visits)
  const latest = visits[visits.length - 1] ?? null
  const first = visits[0] ?? null
  const earlier = visits.slice(0, -1)

  return assessRisk(
    {
      age: num(patient.age),
      parity: num(patient.parity),
      previousComplications: patient.previousComplications || null,
    },
    {
      totalVisits: visits.length,
      currentWeek: num(latest?.gestationalAge) ?? 0,
      firstVisitWeek: num(first?.gestationalAge),
      latestBpSystolic: num(latest?.bpSystolic),
      latestBpDiastolic: num(latest?.bpDiastolic),
      latestHaemoglobin: num(latest?.haemoglobin),
      latestMalariaResult: latest?.malariaResult || null,
      malariaHistory: earlier.some(v => isPositive(v.malariaResult)),
      dangerSigns: latest?.dangerSigns ?? [],
    },
    { thresholds: settings?.thresholds, scores: settings?.ruleScores }
  )
}

/** Adds derived fields used by lists, dashboards and alerts. */
export function enrichPatient(patient, settings) {
  const visits = sortVisits(patient.visits)
  const latest = visits[visits.length - 1] ?? null
  return {
    ...patient,
    visits,
    totalVisits: visits.length,
    lastVisitDate: latest?.date ?? null,
    gestationalAge: num(latest?.gestationalAge),
    assessment: assessPatient({ ...patient, visits }, settings),
    diagnoses: suggestDiagnoses(latest, { thresholds: settings?.thresholds }),
  }
}
