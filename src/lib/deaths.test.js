// Run with: npm test   (node --test)
import test from 'node:test'
import assert from 'node:assert/strict'
import { enrichPatient } from './assess.js'
import { normalizeSettings } from './settings.js'
import { defaultAppliesTo, dueForLevel, flattenRecommendations, lessonsFor, patientTags, recState, reviewSchedule, summarize } from './deathsEngine.js'

const settings = normalizeSettings()
const NOW = new Date('2026-11-25T10:00:00Z')

const anaemic = enrichPatient({
  id: 'p1', name: 'A', age: 26, parity: 1, facility: 'Zaare CHPS', district: 'Bolgatanga Municipal',
  visits: [{ id: 'v1', date: '2026-11-20', gestationalAge: 12, bpSystolic: 110, bpDiastolic: 70, haemoglobin: 6.5, malariaResult: 'Negative', dangerSigns: [] }],
}, settings)

const death = {
  id: 'd_1', facility: 'Zaare CHPS', district: 'Bolgatanga Municipal', dateOfDeath: '2026-09-01', cause: 'anaemia', riskFactors: ['late-anc', 'other'],
  recommendations: [
    { id: 'r1', text: 'Screen Hb at booking', appliesTo: ['anaemia'], status: 'in-progress', dueDate: '2026-12-31', agreedOn: '2026-11-01', facilityEvery: 7, updates: [] },
    { id: 'r2', text: 'Blood bank', appliesTo: ['haemorrhage'], status: 'not-started', dueDate: '2026-10-31', agreedOn: '2026-10-01', updates: [] },
    { id: 'r3', text: 'All high-risk women seen by midwife', appliesTo: ['high-risk'], status: 'done', dueDate: '2026-10-01', updates: [] },
  ],
}

test('ANC records are tagged with the risk factors a recommendation can address', () => {
  const tags = patientTags(anaemic)
  assert.ok(tags.has('anaemia'))
  assert.ok(tags.has('high-risk'), `level ${anaemic.assessment.level}`)
  assert.ok(!tags.has('hypertension'))
})

test('a facility that had an anaemia death is reminded when it sees an anaemic woman', () => {
  const lessons = lessonsFor(anaemic, patientTags(anaemic), [death], NOW)
  assert.deepEqual(lessons.map(l => l.rec.id), ['r1', 'r3']) // open before implemented; haemorrhage not matched
  assert.deepEqual(lessons[0].matched, ['anaemia'])
  assert.equal(lessonsFor({ ...anaemic, facility: 'Bawku CHPS' }, patientTags(anaemic), [death], NOW).length, 0)
})

test('recommendation state and monitoring schedule', () => {
  const [r1, r2, r3] = death.recommendations
  assert.equal(recState(r1, NOW), 'in-progress')
  assert.equal(recState(r2, NOW), 'overdue')
  assert.equal(recState(r3, NOW), 'done')
  const s = reviewSchedule(r1, NOW)
  assert.deepEqual(s.map(x => x.every), [7, 30, 91])
  assert.deepEqual(s.map(x => x.overdue), [true, false, false]) // weekly facility review overdue since 8 Nov
  const withReview = { ...r1, updates: [{ level: 'facility', at: '2026-11-22T09:00:00Z' }] }
  assert.equal(reviewSchedule(withReview, NOW)[0].overdue, false)
  assert.equal(reviewSchedule(r3, NOW).some(x => x.overdue), false) // implemented: nothing to review
  const rows = flattenRecommendations([death], NOW)
  assert.equal(dueForLevel(rows, 'facility').length, 2)
  assert.equal(dueForLevel(rows, 'region').length, 0)
  const k = summarize([death], NOW, 'district')
  assert.equal(k.recommendations, 3)
  assert.equal(k.overdue, 1)
  assert.equal(k.pctDone, 33)
  assert.equal(k.reviewsDue, 1) // r2 agreed 1 Oct, monthly district review due 31 Oct
})

test('new recommendations default to the cause and linkable risk factors', () => {
  assert.deepEqual(defaultAppliesTo(death), ['anaemia', 'late-anc'])
})
