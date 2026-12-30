// Form validation shared by manual entry and Excel import.

export function isValidPhoneNumber(phone) {
  if (!phone || typeof phone !== 'string') return false
  const cleaned = phone.trim().replace(/[\s\-().]/g, '')
  return /^\+?[0-9]{7,15}$/.test(cleaned)
}

const empty = v => v === undefined || v === null || String(v).trim() === ''

function range(errors, key, value, min, max, message) {
  if (empty(value)) return
  const n = Number(value)
  if (Number.isNaN(n) || n < min || n > max) errors[key] = message
}

export function validatePatient(values, { requireLocation = false } = {}) {
  const errors = {}
  if (requireLocation) {
    if (empty(values.district)) errors.district = 'Select a district'
    if (empty(values.subdistrict)) errors.subdistrict = 'Select a sub-district'
    if (empty(values.facility)) errors.facility = 'Select a health facility'
  }
  if (empty(values.name)) errors.name = 'Full name is required'
  else if (String(values.name).trim().length < 2) errors.name = 'Full name must be at least 2 characters'

  if (empty(values.age)) errors.age = 'Age is required'
  else range(errors, 'age', values.age, 10, 60, 'Age must be between 10 and 60 years')


  if (!empty(values.phone) && !isValidPhoneNumber(String(values.phone))) {
    errors.phone = 'Enter a valid phone number (7–15 digits, optional +)'
  }
  range(errors, 'parity', values.parity, 0, 15, 'Parity must be between 0 and 15')
  Object.assign(errors, validateHousehold(values.household))
  return errors
}

// GhanaPost GPS digital address: 2 letters, 3–4 digits, 4 digits (e.g. UB-0123-4567, GA-123-4567)
export const GHANAPOST_PATTERN = /^[A-Z]{2}-\d{3,4}-\d{4}$/

/** Household fields (all optional). Error keys are "household.<field>". */
export function validateHousehold(h) {
  const errors = {}
  if (!h) return errors
  const e = (k, msg) => { errors[`household.${k}`] = msg }
  if (!empty(h.ghanaPost) && !GHANAPOST_PATTERN.test(String(h.ghanaPost).trim().toUpperCase())) e('ghanaPost', 'Use the GhanaPost format, e.g. UB-0123-4567')
  return errors
}

export function validateVisit(values, { requireClinical = false } = {}) {
  const errors = {}
  if (empty(values.date)) errors.date = 'Visit date is required'
  else if (Number.isNaN(new Date(values.date).getTime())) errors.date = 'Visit date is not a valid date'
  else if (new Date(values.date) > new Date(Date.now() + 86400000)) errors.date = 'Visit date cannot be in the future'

  if (requireClinical) {
    if (empty(values.gestationalAge)) errors.gestationalAge = 'Gestational age is required'
    if (empty(values.bpSystolic)) errors.bpSystolic = 'Systolic BP is required'
    if (empty(values.bpDiastolic)) errors.bpDiastolic = 'Diastolic BP is required'
    if (empty(values.haemoglobin)) errors.haemoglobin = 'Haemoglobin is required'
    if (empty(values.weight)) errors.weight = 'Weight is required'
  }

  range(errors, 'gestationalAge', values.gestationalAge, 1, 42, 'Gestational age must be 1–42 weeks')
  range(errors, 'bpSystolic', values.bpSystolic, 60, 250, 'Systolic BP must be 60–250 mmHg')
  range(errors, 'bpDiastolic', values.bpDiastolic, 40, 150, 'Diastolic BP must be 40–150 mmHg')
  range(errors, 'haemoglobin', values.haemoglobin, 3, 20, 'Haemoglobin must be 3.0–20.0 g/dL')
  range(errors, 'weight', values.weight, 25, 250, 'Weight must be 25–250 kg')

  if (!errors.bpSystolic && !errors.bpDiastolic && !empty(values.bpSystolic) && !empty(values.bpDiastolic) &&
      Number(values.bpSystolic) <= Number(values.bpDiastolic)) {
    errors.bpSystolic = 'Systolic BP must be higher than diastolic BP'
  }
  return errors
}
