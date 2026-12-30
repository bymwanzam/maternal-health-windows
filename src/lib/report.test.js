// Unit tests for the one-page report engine. Run with: npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import { assessBooking, riskOf, metrics, missedVisit, change, buildReport, shiftMonth, isTested, CONFIG } from './reportEngine.js'

const visit = (o = {}) => ({ date: '2026-10-10', ga: 10, sbp: 110, dbp: 70, hb: 12, malaria: 'Negative', next_visit: null, supplements: { iron: true, folic: true }, danger_signs: [], ...o })
const woman = (o = {}, v = {}) => ({ age: 25, parity: 1, prev_complication: 'None', community: 'X', facility: 'F1', district: 'D1', visits: [visit(v)], ...o })
const prep = w => ({ ...w, booking: w.visits[0], risk: riskOf(w, w.visits[0]) })

test('high-risk classification: stored assessment is used as-is ("normal" reported as "low")', () => {
  const stored = woman({ risk: { score: 45, level: 'high', factors: [{ code: 'LATE_FIRST_VISIT' }] } })
  assert.equal(riskOf(stored, stored.visits[0]).level, 'high') // booking vitals are normal, stored level wins
  const normal = woman({ risk: { score: 0, level: 'normal', factors: [] } }, { malaria: 'Positive (P. falciparum)' })
  assert.equal(riskOf(normal, normal.visits[0]).level, 'low')
})

test('high-risk classification: fallback booking rules when no assessment is stored', () => {
  const lvl = (o, v) => assessBooking(woman(o), visit(v)).level
  assert.equal(lvl({}, {}), 'low')
  assert.equal(lvl({}, { malaria: 'Positive (P. falciparum)' }), 'high')
  assert.equal(lvl({}, { sbp: 140 }), 'high')
  assert.equal(lvl({}, { dbp: 90 }), 'high')
  assert.equal(lvl({}, { sbp: 139, dbp: 89 }), 'low')
  assert.equal(lvl({}, { hb: 6.9 }), 'high')
  assert.equal(lvl({}, { danger_signs: ['Vaginal bleeding'] }), 'high')
  // no high-severity factor, but score 20 (late) + 20 (anaemia) + 10 (age) = 50 → high
  assert.equal(lvl({ age: 16 }, { ga: 20, hb: 9 }), 'high')
  assert.equal(lvl({ prev_complication: 'Stillbirth' }, {}), 'moderate') // 15
  assert.equal(lvl({ parity: 6 }, {}), 'low') // 10
})

test('malaria positivity: positives ÷ women tested ("Not tested", "Not done" and blanks excluded)', () => {
  const list = ['Positive (P. falciparum)', 'Positive (P. vivax)', 'Negative', 'Negative', 'Negative', 'Not tested', 'Not done', '']
    .map(m => prep(woman({}, { malaria: m })))
  const m = metrics(list)
  assert.equal(m.malariaTested, 5)
  assert.equal(m.malariaPos, 2)
  assert.equal(m.malariaPct, 40)
  assert.equal(isTested('Not done'), false)
})

test('early booking %: first visit at or before week 13; women without GA are excluded', () => {
  const list = [12, 13, 13, 14, 20, null].map(ga => prep(woman({}, { ga })))
  const m = metrics(list)
  assert.equal(m.gaKnown, 5)
  assert.equal(m.early, 3)
  assert.equal(m.earlyPct, 60)
})

test('missed visit: next visit passed, no later visit, est. GA < 41, missed within the last 30 days', () => {
  const asOf = '2026-11-05'
  const mk = (bookingGA, visits) => prep(woman({}, {}) && { ...woman(), visits })
  const v = (date, ga, next) => visit({ date, ga, next_visit: next })
  // missed 10 days ago → counted
  assert.equal(missedVisit(mk(20, [v('2026-09-01', 20, '2026-10-26')]), asOf).missed, true)
  // missed exactly 30 days ago → counted; 31 days → not (possible loss to follow-up)
  assert.equal(missedVisit(mk(20, [v('2026-09-01', 20, '2026-10-06')]), asOf).missed, true)
  assert.equal(missedVisit(mk(20, [v('2026-09-01', 20, '2026-10-05')]), asOf).missed, false)
  // a later visit happened → the old appointment is not missed
  assert.equal(missedVisit(mk(20, [v('2026-09-01', 20, '2026-10-20'), v('2026-10-21', 27, '2026-11-18')]), asOf).missed, false)
  // next visit still in the future → not missed
  assert.equal(missedVisit(mk(20, [v('2026-10-20', 30, '2026-11-10')]), asOf).missed, false)
  // estimated GA has reached 41 weeks (probably delivered) → not missed
  assert.equal(missedVisit(mk(38, [v('2026-08-01', 30, '2026-10-26')]), asOf).missed, false)
  // evaluated at an earlier date, later visits are ignored
  assert.equal(missedVisit(mk(20, [v('2026-09-01', 20, '2026-09-20'), v('2026-10-21', 27, '2026-11-18')]), '2026-09-30').missed, true)
})

test('month-on-month change and month arithmetic', () => {
  assert.deepEqual(change(30, 25), { diff: 5, dir: 'up' })
  assert.deepEqual(change(20, 25), { diff: -5, dir: 'down' })
  assert.deepEqual(change(25, 25), { diff: 0, dir: 'same' })
  assert.equal(change(null, 25), null)
  assert.equal(change(25, null), null)
  assert.equal(shiftMonth('2026-01', -1), '2025-12')
  assert.equal(shiftMonth('2026-11', -5), '2026-06')

  const data = [
    ...Array.from({ length: 4 }, (_, i) => woman({ risk: { score: 50, level: i < 1 ? 'high' : 'normal', factors: [] } }, { date: '2026-09-10' })),
    ...Array.from({ length: 5 }, (_, i) => woman({ risk: { score: 50, level: i < 3 ? 'high' : 'normal', factors: [] } }, { date: '2026-10-10' })),
  ]
  const r = buildReport(data, { district: 'D1', month: '2026-10', today: '2026-11-05' })
  const k = Object.fromEntries(r.kpis.map(x => [x.key, x]))
  assert.equal(k.booked.value, 5)
  assert.deepEqual(k.booked.change, { diff: 1, dir: 'up' })
  assert.equal(k.high.value, 60) // 3 of 5
  assert.deepEqual(k.high.change, { diff: 35, dir: 'up' }) // from 25%
  assert.equal(k.high.status, 'red') // rose ≥ 10 points
})

test('facility table: at most 10 rows, the rest grouped as "Other"; empty month does not break', () => {
  const data = Array.from({ length: 14 }, (_, i) => woman({ facility: `Facility ${i + 1}`, risk: { score: 0, level: 'normal', factors: [] } }, { date: '2026-10-05' }))
  const r = buildReport(data, { district: 'D1', month: '2026-10', today: '2026-11-05' })
  assert.equal(r.groups.length, CONFIG.maxRows)
  assert.match(r.groups[r.groups.length - 1].key, /^Other \(5 facilities\)$/)
  assert.equal(r.groups.reduce((s, g) => s + g.m.n, 0), 14)

  const empty = buildReport(data, { district: 'D1', month: '2026-03', today: '2026-11-05' })
  assert.equal(empty.current.n, 0)
  assert.equal(empty.groups.length, 0)
  assert.match(empty.headline, /No first ANC visits/)
  assert.ok(empty.kpis.every(k => k.value == null || k.value === 0))
  assert.ok(empty.actions.length >= 1)
})
