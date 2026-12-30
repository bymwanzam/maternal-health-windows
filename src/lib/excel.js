// Excel / CSV import, template and export.
// One row = one ANC visit. Patient columns repeat on every row of the same woman.
// A row with patient details but no visit columns registers the woman only.

import * as XLSX from 'xlsx'
import { saveBlob } from './platform.js'
import { norm, toNumber, toBool, toList, toIsoDate, patientKey } from './records.js'
import { validatePatient, validateVisit, validateHousehold } from './validation.js'
import { MALARIA_RESULTS, DANGER_SIGN_OPTIONS, COMPLICATION_OPTIONS } from './constants.js'
import { getRiskLabel } from './riskEngine.js'

// field → header shown in the template + accepted aliases
export const COLUMNS = [
  { field: 'externalId', header: 'Patient ID', group: 'patient', aliases: ['id', 'patient id', 'patient no', 'anc number', 'anc no', 'folder number', 'registration number', 'client id', 'nhis number'], help: 'Optional. Your ANC/folder number. Rows with the same ID are treated as the same woman.' },
  { field: 'name', header: 'Full Name', group: 'patient', aliases: ['name', 'patient name', 'client name', 'full name'], help: 'Required.' },
  { field: 'age', header: 'Age', group: 'patient', aliases: ['age years', 'age (years)', 'maternal age'], help: 'Required unless Date of Birth is given. Years, 10–60.' },
  { field: 'dateOfBirth', header: 'Date of Birth', group: 'patient', aliases: ['dob', 'birth date'], help: 'Optional. Used to calculate age when Age is empty.' },
  { field: 'phone', header: 'Phone', group: 'patient', aliases: ['phone number', 'telephone', 'mobile', 'contact', 'mobile number'], help: 'Optional. 7–15 digits.' },
  { field: 'parity', header: 'Parity', group: 'patient', aliases: ['para', 'number of births', 'previous births'], help: 'Number of previous births (0–15).' },
  { field: 'previousComplications', header: 'Previous Complications', group: 'patient', aliases: ['complications', 'previous complication', 'obstetric history', 'past complications'], help: `Free text or one of: ${COMPLICATION_OPTIONS.join(', ')}` },
  { field: 'facility', header: 'Facility', group: 'patient', aliases: ['health facility', 'clinic', 'org unit', 'organisation unit', 'organization unit'], help: 'Optional. Health facility name.' },
  { field: 'district', header: 'District', group: 'patient', aliases: ['district name'], help: 'Optional. DHIMS2 district name, e.g. Bongo.' },
  { field: 'subdistrict', header: 'Sub-district', group: 'patient', aliases: ['sub district', 'subdistrict', 'sub-district name'], help: 'Optional. DHIMS2 sub-district name, e.g. Bongo Soe. Used to place the woman on the Map report when the facility is not recognised.' },
  { field: 'hh.houseOwner', header: 'Name of hse/owner', group: 'household', aliases: ['house owner', 'name of house owner', 'name of house/owner', 'owner'], help: 'Name of the house or its owner.' },
  { field: 'hh.landmark', header: 'Popular Land mark', group: 'household', aliases: ['landmark', 'popular landmark'], help: 'Popular landmark near the house.' },
  { field: 'hh.houseNo', header: 'Hse No.', group: 'household', aliases: ['house no', 'house number', 'hse no or ecg/vra/plot no', 'plot no'], help: 'House, ECG, VRA or plot number.' },
  { field: 'hh.ghanaPost', header: 'GhanaPost', group: 'household', aliases: ['ghanapost gps', 'gps address', 'digital address'], help: 'GhanaPost GPS address, e.g. UB-0123-4567.' },
  { field: 'date', header: 'Visit Date', group: 'visit', aliases: ['date', 'anc date', 'date of visit', 'visit date', 'event date', 'occurred at'], help: 'Required for a visit. YYYY-MM-DD or DD/MM/YYYY.' },
  { field: 'gestationalAge', header: 'Gestational Age (weeks)', group: 'visit', aliases: ['ga', 'gestational age', 'gestation', 'weeks', 'ga weeks', 'gestational age weeks'], help: '1–42.' },
  { field: 'bloodPressure', header: 'Blood Pressure', group: 'visit', aliases: ['bp', 'blood pressure mmhg'], help: 'Optional alternative to the two BP columns, e.g. 120/80.' },
  { field: 'bpSystolic', header: 'BP Systolic', group: 'visit', aliases: ['systolic', 'sbp', 'systolic bp', 'bp systolic mmhg'], help: 'mmHg, 60–250.' },
  { field: 'bpDiastolic', header: 'BP Diastolic', group: 'visit', aliases: ['diastolic', 'dbp', 'diastolic bp', 'bp diastolic mmhg'], help: 'mmHg, 40–150.' },
  { field: 'haemoglobin', header: 'Haemoglobin (g/dL)', group: 'visit', aliases: ['hb', 'hemoglobin', 'haemoglobin', 'hb gdl', 'haemoglobin level'], help: 'g/dL, 3–20.' },
  { field: 'weight', header: 'Weight (kg)', group: 'visit', aliases: ['weight', 'wt', 'body weight'], help: 'kg, 25–250.' },
  { field: 'malariaResult', header: 'Malaria Result', group: 'visit', aliases: ['malaria', 'malaria test', 'rdt', 'malaria rdt', 'malaria test result'], help: `One of: ${MALARIA_RESULTS.join(', ')}` },
  { field: 'dangerSigns', header: 'Danger Signs', group: 'visit', aliases: ['danger sign', 'warning signs'], help: `Comma separated, e.g. ${DANGER_SIGN_OPTIONS.slice(0, 3).join(', ')}` },
  { field: 'ironGiven', header: 'Iron Given', group: 'visit', aliases: ['iron', 'iron supplementation', 'ifa'], help: 'Yes / No' },
  { field: 'folicGiven', header: 'Folic Acid Given', group: 'visit', aliases: ['folic acid', 'folic'], help: 'Yes / No' },
  { field: 'diagnosis', header: 'Diagnosis', group: 'visit', aliases: ['diagnosis', 'provisional diagnosis', 'clinical diagnosis', 'suggested diagnosis'], help: 'Optional. Diagnosis recorded by the health worker. Separate several with ;' },
  { field: 'notes', header: 'Notes', group: 'visit', aliases: ['nurse notes', 'remarks', 'comments', 'comment'], help: 'Optional.' },
  { field: 'nextVisitDate', header: 'Next Visit Date', group: 'visit', aliases: ['next visit', 'next appointment', 'return date'], help: 'Optional.' },
]

// Columns added by export that are recalculated, so ignore them on re-import.
const EXPORT_ONLY = ['risklevel', 'riskscore', 'riskfactors', 'suggesteddiagnosisapp', 'source', 'totalvisits']

const HEADER_INDEX = (() => {
  const map = new Map()
  COLUMNS.forEach(c => [c.header, c.field, ...c.aliases].forEach(a => map.set(norm(a), c.field)))
  return map
})()

export function matchHeader(header) {
  return HEADER_INDEX.get(norm(header)) ?? null
}

const HOUSEHOLD_FIELDS = ['houseOwner', 'landmark', 'houseNo', 'ghanaPost']
const VISIT_FIELDS = ['date', 'gestationalAge', 'bloodPressure', 'bpSystolic', 'bpDiastolic', 'haemoglobin', 'weight', 'malariaResult', 'dangerSigns', 'diagnosis', 'notes']
const has = v => v !== undefined && v !== null && String(v).trim() !== ''

function splitBp(value) {
  const m = String(value ?? '').match(/(\d{2,3})\s*[/\\-]\s*(\d{2,3})/)
  return m ? [Number(m[1]), Number(m[2])] : [null, null]
}

/** Reads the first sheet that has recognisable headers. */
export function readWorkbook(arrayBuffer) {
  const wb = XLSX.read(arrayBuffer, { type: 'array', cellDates: true })
  for (const sheetName of wb.SheetNames) {
    const sheet = wb.Sheets[sheetName]
    const grid = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: true, blankrows: false })
    // header row = first of the first 10 rows that matches at least 2 known columns
    const headerRowIdx = grid.slice(0, 10).findIndex(r => r.filter(h => matchHeader(h)).length >= 2)
    if (headerRowIdx === -1) continue
    const headers = grid[headerRowIdx].map(h => String(h ?? '').trim())
    const mapping = headers.map(h => matchHeader(h))
    const unknown = headers.filter((h, i) => h && !mapping[i] && !EXPORT_ONLY.includes(norm(h)))
    const rows = grid.slice(headerRowIdx + 1).map((cells, i) => ({
      rowNumber: headerRowIdx + i + 2,
      values: Object.fromEntries(mapping.map((f, c) => [f, cells[c]]).filter(([f]) => f)),
    }))
    return { sheetName, headers, mapping, unknown, rows }
  }
  throw new Error('No sheet with recognisable column headers was found. Download the template to see the expected columns.')
}

/** Converts raw rows to validated patient records grouped per woman. */
export function rowsToPatients(rows) {
  const problems = [] // { rowNumber, level: 'error'|'warning', message }
  const byKey = new Map()
  let skipped = 0

  rows.forEach(({ rowNumber, values: v }) => {
    if (!Object.values(v).some(has)) return

    let age = toNumber(v.age)
    const dateOfBirth = toIsoDate(v.dateOfBirth)
    if (age == null && dateOfBirth) {
      const d = new Date(dateOfBirth), now = new Date()
      age = now.getFullYear() - d.getFullYear() - (now < new Date(now.getFullYear(), d.getMonth(), d.getDate()) ? 1 : 0)
    }

    const patient = {
      source: 'excel',
      externalId: has(v.externalId) ? String(v.externalId).trim() : null,
      name: String(v.name ?? '').trim(),
      age,
      dateOfBirth,
      phone: has(v.phone) ? String(v.phone).trim() : '',
      parity: toNumber(v.parity),
      previousComplications: String(v.previousComplications ?? '').trim() || null,
      facility: String(v.facility ?? '').trim(),
      district: String(v.district ?? '').trim(),
      subdistrict: String(v.subdistrict ?? '').trim(),
    }

    // Household fields (all optional); invalid values become warnings and are ignored
    const hh = {}
    HOUSEHOLD_FIELDS.forEach(k => { if (has(v[`hh.${k}`])) hh[k] = String(v[`hh.${k}`]).trim() })
    if (Object.keys(hh).length) {
      if (hh.ghanaPost) hh.ghanaPost = hh.ghanaPost.toUpperCase()
      Object.entries(validateHousehold(hh)).forEach(([key, message]) => {
        problems.push({ rowNumber, level: 'warning', message: `${message} — ignored` })
        delete hh[key.replace('household.', '')]
      })
      patient.household = hh
    }

    const pErrors = validatePatient({ ...patient, household: null })
    if (pErrors.phone) { problems.push({ rowNumber, level: 'warning', message: `${pErrors.phone} — phone ignored` }); patient.phone = ''; delete pErrors.phone }
    if (pErrors.parity) { problems.push({ rowNumber, level: 'warning', message: `${pErrors.parity} — parity ignored` }); patient.parity = null; delete pErrors.parity }
    if (Object.keys(pErrors).length) {
      problems.push({ rowNumber, level: 'error', message: Object.values(pErrors).join('; ') })
      skipped++
      return
    }

    const key = patientKey(patient)
    if (!byKey.has(key)) byKey.set(key, { ...patient, visits: [] })
    const rec = byKey.get(key)

    if (!VISIT_FIELDS.some(f => has(v[f]))) return

    let [sys, dia] = [toNumber(v.bpSystolic), toNumber(v.bpDiastolic)]
    if ((sys == null || dia == null) && has(v.bloodPressure)) [sys, dia] = splitBp(v.bloodPressure)

    const visit = {
      date: toIsoDate(v.date),
      gestationalAge: toNumber(v.gestationalAge),
      bpSystolic: sys,
      bpDiastolic: dia,
      haemoglobin: toNumber(v.haemoglobin),
      weight: toNumber(v.weight),
      malariaResult: has(v.malariaResult) ? String(v.malariaResult).trim() : null,
      dangerSigns: toList(v.dangerSigns),
      ironGiven: toBool(v.ironGiven),
      folicGiven: toBool(v.folicGiven),
      diagnosis: has(v.diagnosis) ? String(v.diagnosis).trim() : '',
      notes: has(v.notes) ? String(v.notes).trim() : '',
      nextVisitDate: toIsoDate(v.nextVisitDate),
    }

    const vErrors = validateVisit(visit)
    if (vErrors.date) {
      problems.push({ rowNumber, level: 'error', message: `${rec.name}: ${vErrors.date} — visit skipped` })
      skipped++
      return
    }
    const soft = Object.entries(vErrors)
    if (soft.length) {
      soft.forEach(([f]) => { visit[f] = null })
      if (vErrors.bpSystolic || vErrors.bpDiastolic) { visit.bpSystolic = null; visit.bpDiastolic = null }
      problems.push({ rowNumber, level: 'warning', message: `${rec.name}: ${soft.map(([, m]) => m).join('; ')} — value ignored` })
    }
    rec.visits = rec.visits.filter(x => x.date !== visit.date).concat(visit)
  })

  const patients = [...byKey.values()]
  return {
    patients,
    problems,
    skipped,
    visitCount: patients.reduce((n, p) => n + p.visits.length, 0),
  }
}

export async function parseExcelFile(file) {
  const buf = await file.arrayBuffer()
  const sheet = readWorkbook(buf)
  return { ...sheet, ...rowsToPatients(sheet.rows) }
}

// ── Template & export ────────────────────────────────────────

const TEMPLATE_COLUMNS = COLUMNS.filter(c => c.field !== 'bloodPressure')
const TEMPLATE_HEADERS = TEMPLATE_COLUMNS.map(c => c.header)

function autoWidth(rows) {
  return rows[0].map((_, c) => ({ wch: Math.min(40, Math.max(10, ...rows.map(r => String(r[c] ?? '').length + 2))) }))
}

/** Value of a column for a patient + visit (visit may be null). */
function cellValue(field, p, v) {
  if (field.startsWith('hh.')) { const x = p.household?.[field.slice(3)]; return x == null ? '' : x }
  switch (field) {
    case 'externalId': return p.externalId || p.sourceId || ''
    case 'date': return v?.date || ''
    case 'dangerSigns': return (v?.dangerSigns || []).join(', ')
    case 'ironGiven': return v ? (v.ironGiven ? 'Yes' : 'No') : ''
    case 'folicGiven': return v ? (v.folicGiven ? 'Yes' : 'No') : ''
    default: {
      const col = COLUMNS.find(c => c.field === field)
      const src = col?.group === 'visit' ? v : p
      const x = src?.[field]
      return x == null ? '' : x
    }
  }
}
const rowFor = (p, v) => TEMPLATE_COLUMNS.map(c => cellValue(c.field, p, v))

/** Saves an Excel workbook. */
export function saveWorkbook(wb, filename) {
  const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  return saveBlob(new Blob([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })], { type }), filename)
}

export function downloadTemplate() {
  const today = new Date().toISOString().slice(0, 10)
  const examples = [
    [{
      externalId: 'ANC-001', name: 'Atampoka Ayamga', age: 24, phone: '0241234567', parity: 1, previousComplications: 'None',
      facility: 'Bongo Soe Health Centre', district: 'Bongo', subdistrict: 'Bongo Soe',
      household: { houseOwner: 'Ayamga House', landmark: 'Near Soe market', houseNo: 'BS-14', ghanaPost: 'UB-0123-4567' },
    }, { date: today, gestationalAge: 12, bpSystolic: 118, bpDiastolic: 76, haemoglobin: 11.8, weight: 62, malariaResult: 'Negative', dangerSigns: [], ironGiven: true, folicGiven: true, diagnosis: 'Normal pregnancy', notes: 'First visit', nextVisitDate: '' }],
    [{
      externalId: 'ANC-002', name: 'Asibi Akanbong', age: 17, phone: '', parity: 0, previousComplications: 'None',
      facility: 'Zuarungu Health Centre', district: 'Bolgatanga East', subdistrict: 'Zuarungu',
      household: { houseOwner: 'Akanbong Compound', landmark: 'Behind the chief palace' },
    }, { date: today, gestationalAge: 20, bpSystolic: 145, bpDiastolic: 95, haemoglobin: 9.6, weight: 55, malariaResult: 'Positive (P. falciparum)', dangerSigns: ['Severe headache', 'Blurred vision'], ironGiven: true, folicGiven: false, diagnosis: 'Pre-eclampsia with severe features; Malaria in pregnancy', notes: 'Refer', nextVisitDate: '' }],
  ]
  const rows = [TEMPLATE_HEADERS, ...examples.map(([p, v]) => rowFor(p, v))]
  const ws = XLSX.utils.aoa_to_sheet(rows)
  ws['!cols'] = autoWidth(rows)
  const groupName = { patient: 'Woman (repeat on each visit row)', household: 'Household (repeat on each visit row)', visit: 'Visit' }
  const help = [['Column', 'Applies to', 'Description'], ...COLUMNS.map(c => [c.header, groupName[c.group], c.help])]
  help.push([], ['Tip', '', 'Add one row per ANC visit. Repeat the patient and household details (or the same Patient ID) on each row for the same woman.'])
  const wsHelp = XLSX.utils.aoa_to_sheet(help)
  wsHelp['!cols'] = [{ wch: 26 }, { wch: 34 }, { wch: 90 }]
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'ANC Data')
  XLSX.utils.book_append_sheet(wb, wsHelp, 'Instructions')
  return saveWorkbook(wb, 'anc-risk-template.xlsx')
}

export function exportPatients(patients, filename = 'anc-risk-export.xlsx') {
  const header = [...TEMPLATE_HEADERS, 'Source', 'Risk Level', 'Risk Score', 'Risk Factors', 'Suggested Diagnosis (app)']
  const rows = [header]
  patients.forEach(p => {
    const risk = [p.source, getRiskLabel(p.assessment?.level), p.assessment?.score ?? '', (p.assessment?.flags || []).join(' | '), (p.diagnoses || []).map(d => d.name).join('; ')]
    const visits = p.visits?.length ? p.visits : [null]
    visits.forEach(v => rows.push([...rowFor(p, v), ...risk]))
  })
  const ws = XLSX.utils.aoa_to_sheet(rows)
  ws['!cols'] = autoWidth(rows.slice(0, 200))
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'ANC Data')
  return saveWorkbook(wb, filename)
}
