// Run with: npm test   (node --test)
import test from 'node:test'
import assert from 'node:assert/strict'
import * as XLSX from 'xlsx'
import { readWorkbook, rowsToPatients } from './excel.js'
import { mergePatients, toIsoDate } from './records.js'
import { enrichPatient } from './assess.js'
import { normalizeSettings } from './settings.js'

const settings = normalizeSettings()

function sheetBuffer(rows) {
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Data')
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
}

test('parses day-first and ISO dates', () => {
  assert.equal(toIsoDate('05/03/2026'), '2026-03-05')
  assert.equal(toIsoDate('2026-03-05T10:00:00'), '2026-03-05')
  assert.equal(toIsoDate(46086), '2026-03-05')
})

test('Excel rows with aliased headers become grouped patients with risk', () => {
  const buf = sheetBuffer([
    ['Name', 'Age', 'Facility', 'Date', 'GA', 'BP', 'Hb', 'Malaria', 'Unknown column'],
    ['Ama Mensah', 24, 'Madina', '01/02/2026', 12, '118/76', 12, 'Negative', 'x'],
    ['Ama Mensah', 24, 'Madina', '01/03/2026', 16, '165/112', 6.5, 'Positive (P. falciparum)', 'x'],
    ['Akosua', 'abc', 'Adenta', '01/03/2026', 10, '', '', '', ''],
  ])
  const sheet = readWorkbook(buf)
  assert.deepEqual(sheet.unknown, ['Unknown column'])
  const { patients, problems, visitCount } = rowsToPatients(sheet.rows)
  assert.equal(patients.length, 1)
  assert.equal(visitCount, 2)
  assert.equal(problems.filter(p => p.level === 'error').length, 1)
  const p = enrichPatient(patients[0], settings)
  assert.equal(p.assessment.level, 'high')
  assert.ok(p.assessment.breakdown.BP_SEVERE_HYPERTENSION)
  assert.ok(p.assessment.breakdown.HB_SEVERE_ANAEMIA)
  assert.ok(p.assessment.breakdown.LATE_FIRST_VISIT === undefined)
})

test('merge adds visits to an existing woman instead of duplicating her', () => {
  const first = mergePatients([], [{ source: 'excel', name: 'Ama', village: 'Madina', age: 24, visits: [{ date: '2026-01-01' }] }])
  const second = mergePatients(first.patients, [{ source: 'excel', name: 'Ama', village: 'Madina', age: 24, visits: [{ date: '2026-02-01' }, { date: '2026-01-01', haemoglobin: 10 }] }])
  assert.equal(second.patients.length, 1)
  assert.equal(second.updated, 1)
  assert.equal(second.patients[0].visits.length, 2)
})


test('map: women are placed by facility, sub-district or district name, and stories are written', async () => {
  const { buildIndex, aggregate, areaStory, locate, labelPoint } = await import('./geo.js')
  const square = (x, y) => ({ type: 'MultiPolygon', coordinates: [[[[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1], [x, y]]]] })
  const sub = (code, name, x, dCode, dName, facilities) => ({ type: 'Feature', geometry: square(x, 0), properties: { code, name, districtCode: dCode, district: dName, facilities } })
  const index = buildIndex(
    { metadata: { region: 'Upper East' }, features: [
      { type: 'Feature', geometry: { type: 'MultiLineString', coordinates: [] }, properties: { code: 'D1', name: 'Kasena-Nankana', subdistricts: 2, facilities: 2 } },
      { type: 'Feature', geometry: { type: 'MultiLineString', coordinates: [] }, properties: { code: 'D2', name: 'Bolgatanga East', subdistricts: 1, facilities: 1 } },
    ] },
    { features: [sub('S1', 'Paga', 0, 'D1', 'Kasena-Nankana', 1), sub('S2', 'Kandiga', 1, 'D1', 'Kasena-Nankana', 1), sub('S3', 'Zuarungu', 2, 'D2', 'Bolgatanga East', 1)] },
    { features: [
      { geometry: { coordinates: [0.5, 0.5] }, properties: { id: 'F1', name: 'Paga Hospital', subdistrictCode: 'S1', districtCode: 'D1', district: 'Kasena-Nankana', midwife: true, delivery: true, emonc: 'Comprehensive' } },
      { geometry: { coordinates: [1.2, 0.2] }, properties: { id: 'F2', name: 'Kandiga CHPS', subdistrictCode: 'S2', districtCode: 'D1', district: 'Kasena-Nankana', midwife: false, delivery: false, emonc: 'None' } },
      { geometry: { coordinates: [2.5, 0.5] }, properties: { id: 'F3', name: 'Zuarungu Health Centre', subdistrictCode: 'S3', districtCode: 'D2', district: 'Bolgatanga East', midwife: true, delivery: true, emonc: 'Basic' } },
    ] }
  )
  assert.equal(locate(index, { facility: 'KANDIGA chps' }).subdistrict.code, 'S2')
  assert.equal(locate(index, { facility: 'Paga District Hospital' }).facility.id, 'F1')
  assert.equal(locate(index, { district: 'Kasena Nankana East' }).district.code, 'D1')
  assert.equal(locate(index, { district: 'Bolga East' }).district.code, 'D2')
  assert.equal(locate(index, { subdistrict: 'Zuarungu Sub-district' }).district.code, 'D2')
  assert.equal(locate(index, { facility: 'Korle Bu', district: 'Accra' }).district, null)

  const mk = (name, facility, level, score) => ({ name, facility, totalVisits: 2, assessment: { level, score, rules: level === 'high' ? [{ id: 'HB_SEVERE_ANAEMIA' }] : [] } })
  const agg = aggregate(index, [mk('A', 'Kandiga CHPS', 'high', 50), mk('B', 'Paga Hospital', 'normal', 0), mk('C', 'Korle Bu', 'high', 45)])
  assert.equal(agg.byArea.D1.women, 2)
  assert.equal(agg.byArea.D1.pctHigh, 50)
  assert.equal(agg.byArea.S2.high, 1)
  assert.equal(agg.unplaced.length, 1)

  const d = areaStory(index, agg, 'D1')
  assert.match(d.story[0], /Kasena-Nankana has 2 pregnant women/)
  assert.ok(d.story.some(s => /Kandiga sub-district has the most high-risk women/.test(s)))
  assert.ok(d.story.some(s => /1 attend facilities without a midwife/.test(s)))
  const s2 = areaStory(index, agg, 'S2')
  assert.match(s2.story[0], /Kandiga sub-district has 1 pregnant woman .* above Kasena-Nankana district \(50%\)/)

  // label for two neighbouring squares sits inside their union
  const [lat, lng] = labelPoint([square(0, 0), square(1, 0)])
  assert.ok(lat > 0 && lat < 1 && lng > 0.5 && lng < 1.5)
})

test('case density: Gaussian KDE integrates to the number of cases and peaks at 1/(2πσ²) per km²', async () => {
  const { kde, boundsOf } = await import('./density.js')
  const area = { type: 'Polygon', coordinates: [[[-0.9, 10.7], [-0.7, 10.7], [-0.7, 10.9], [-0.9, 10.9], [-0.9, 10.7]]] }
  for (const sigmaM of [200, 500, 1000]) {
    const r = kde([{ lat: 10.8, lng: -0.8, w: 3 }, { lat: 10.75, lng: -0.75, w: 2 }], boundsOf([area], sigmaM), sigmaM)
    const integral = r.grid.reduce((s, v) => s + v, 0) * r.resKm * r.resKm
    assert.ok(Math.abs(integral - 5) < 0.05, `σ=${sigmaM}: integral ${integral.toFixed(3)} should be 5`)
    const sigmaKm = sigmaM / 1000
    const expectedPeak = 3 / (2 * Math.PI * sigmaKm * sigmaKm)
    assert.ok(Math.abs(r.max - expectedPeak) / expectedPeak < 0.12, `σ=${sigmaM}: peak ${r.max.toFixed(2)} vs ${expectedPeak.toFixed(2)}`)
    assert.ok(Math.abs(r.peak.lat - 10.8) < 0.01 && Math.abs(r.peak.lng + 0.8) < 0.01)
  }
})

test('household details: validation, Excel import, and merge keeps earlier values', async () => {
  const { validateHousehold } = await import('./validation.js')
  assert.deepEqual(validateHousehold({ ghanaPost: 'UB-0123-4567' }), {})
  const bad = validateHousehold({ ghanaPost: 'UB01234567' })
  assert.ok(bad['household.ghanaPost'])

  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ['Full Name', 'Age', 'District',
      'Name of hse/owner', 'Popular Land mark', 'Hse No.', 'GhanaPost'],
    ['Ama Atia', 22, 'Bongo', 'Atia House', 'Near market', 'BS-14', 'ub-0123-4567'],
    ['Esi Abugri', 30, 'Bolgatanga East', 'Esi House', '', '', 'BAD'],
  ]), 'Data')
  const sheet = readWorkbook(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }))
  assert.deepEqual(sheet.unknown, [])
  const { patients, problems } = rowsToPatients(sheet.rows)
  assert.equal(patients.length, 2)
  const h = patients[0].household
  assert.equal(h.houseNo, 'BS-14'); assert.equal(patients[0].district, 'Bongo')
  assert.equal(h.ghanaPost, 'UB-0123-4567'); assert.equal(h.houseOwner, 'Atia House')
  const h2 = patients[1].household
  assert.equal(h2.ghanaPost, undefined); assert.equal(h2.houseOwner, 'Esi House')
  assert.equal(problems.filter(p => p.level === 'warning').length, 1)

  const first = mergePatients([], [{ source: 'excel', name: 'Ama', village: 'Soe', age: 22, household: { houseOwner: 'Akolgo', landmark: 'Market' }, visits: [] }])
  const second = mergePatients(first.patients, [{ source: 'excel', name: 'Ama', village: 'Soe', age: 22, household: { houseOwner: '', houseNo: 'BS-14' }, visits: [] }])
  assert.deepEqual({ houseOwner: second.patients[0].household.houseOwner, landmark: second.patients[0].household.landmark, houseNo: second.patients[0].household.houseNo }, { houseOwner: 'Akolgo', landmark: 'Market', houseNo: 'BS-14' })
})

test('DHIMS2 org units: 16 regions with UIDs, matched by ID or by name', async () => {
  const { GHANA, REGIONS, regionById, regionByName, canonicalRegion } = await import('./orgUnits.js')
  assert.equal(GHANA.id, 'E4h5WBOg71F')
  assert.equal(REGIONS.length, 16)
  REGIONS.forEach(r => assert.match(r.id, /^[A-Za-z][A-Za-z0-9]{10}$/, r.name))
  assert.equal(new Set(REGIONS.map(r => r.id)).size, 16)
  assert.equal(regionById('ggEw5nfApv3').name, 'Upper East')
  assert.equal(regionByName('UPPER EAST REGION').id, 'ggEw5nfApv3')
  assert.equal(regionByName('greater-accra').name, 'Greater Accra')
  assert.equal(canonicalRegion('western north region'), 'Western North')
  assert.equal(canonicalRegion('Nowhere'), 'Nowhere')
})


test('DHIMS2 org-unit file: every region with its districts, sub-districts and facilities, and the location lists built from it', async () => {
  const { readFile } = await import('node:fs/promises')
  const { GHANA, REGIONS, regionLocations } = await import('./orgUnits.js')
  const tree = JSON.parse(await readFile(new URL('../../public/data/org-units.json', import.meta.url), 'utf8'))
  assert.deepEqual(tree.country, [GHANA.id, GHANA.name])
  // the hand-kept region list matches the DHIMS2 export
  assert.deepEqual(tree.regions.map(r => `${r[0]} ${r[1]}`).sort(), REGIONS.map(r => `${r.id} ${r.name}`).sort())
  const districts = tree.regions.flatMap(r => r[2])
  assert.equal(districts.length, 261)
  const ue = regionLocations(tree, 'UPPER EAST REGION', new Map([['bolgatangaregionalhospital', 'Hospital']]))
  assert.equal(ue.regionId, 'ggEw5nfApv3')
  assert.equal(ue.districts.length, 15)
  assert.ok(ue.districts.every(d => /^[A-Za-z][A-Za-z0-9]{10}$/.test(d.id) && d.subs.length))
  assert.ok(ue.districts.some(d => d.name === 'Bongo'))
  assert.equal(regionLocations(tree, 'Ashanti').districts.length, 43)
  assert.equal(regionLocations(tree, 'Nowhere'), null)
})

test('suggested diagnosis: hypertensive disorders, bleeding, anaemia, malaria and danger signs', async () => {
  const { suggestDiagnoses } = await import('./diagnosis.js')
  const ids = v => suggestDiagnoses(v).map(d => d.id)
  assert.deepEqual(suggestDiagnoses({ gestationalAge: 20, bpSystolic: 118, bpDiastolic: 76, haemoglobin: 12, malariaResult: 'Negative', dangerSigns: [] }), [])
  assert.deepEqual(ids({ gestationalAge: 30, bpSystolic: 145, bpDiastolic: 92 }), ['GESTATIONAL_HYPERTENSION'])
  assert.deepEqual(ids({ gestationalAge: 12, bpSystolic: 145, bpDiastolic: 92 }), ['CHRONIC_HYPERTENSION'])
  assert.deepEqual(ids({ gestationalAge: 32, bpSystolic: 150, bpDiastolic: 95, dangerSigns: ['Severe headache'] }), ['PRE_ECLAMPSIA_SEVERE'])
  assert.deepEqual(ids({ gestationalAge: 32, bpSystolic: 165, bpDiastolic: 100 }), ['PRE_ECLAMPSIA_SEVERE'])
  const ecl = suggestDiagnoses({ gestationalAge: 34, bpSystolic: 170, bpDiastolic: 115, dangerSigns: ['Convulsions'] })
  assert.equal(ecl[0].name, 'Eclampsia'); assert.equal(ecl[0].urgent, true)
  assert.deepEqual(ids({ gestationalAge: 30, dangerSigns: ['Vaginal bleeding'] }), ['APH'])
  assert.deepEqual(ids({ gestationalAge: 8, dangerSigns: ['Vaginal bleeding', 'Severe abdominal pain'] }), ['EARLY_BLEEDING'])
  const anaemia = suggestDiagnoses({ haemoglobin: 6.2, malariaResult: 'Positive (P. falciparum)' })
  assert.deepEqual(anaemia.map(d => d.id), ['ANAEMIA', 'SEVERE_MALARIA'])
  assert.equal(anaemia[0].name, 'Severe anaemia in pregnancy')
  assert.deepEqual(ids({ haemoglobin: 10.2, malariaResult: 'Positive (P. vivax)' }), ['ANAEMIA', 'MALARIA'])
  // thresholds from the risk settings are respected
  assert.deepEqual(ids({ gestationalAge: 30, bpSystolic: 135, bpDiastolic: 85 }), [])
  assert.deepEqual(suggestDiagnoses({ gestationalAge: 30, bpSystolic: 135, bpDiastolic: 85 }, { thresholds: { BP_SYSTOLIC_HIGH: 130 } }).map(d => d.id), ['GESTATIONAL_HYPERTENSION'])
  // urgent suggestions come first
  const mixed = suggestDiagnoses({ gestationalAge: 30, haemoglobin: 10, dangerSigns: ['Reduced fetal movement'] })
  assert.deepEqual(mixed.map(d => d.id), ['REDUCED_FM', 'ANAEMIA'])
})

test('Excel: Diagnosis column is imported with the visit', () => {
  const buf = sheetBuffer([
    ['Name', 'Age', 'Visit Date', 'BP', 'Diagnosis'],
    ['Ama Mensah', 24, '01/02/2026', '150/95', 'Gestational hypertension'],
  ])
  const { patients } = rowsToPatients(readWorkbook(buf).rows)
  assert.equal(patients[0].visits[0].diagnosis, 'Gestational hypertension')
})
