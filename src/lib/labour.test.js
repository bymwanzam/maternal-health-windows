// Labour monitoring rules. Run with: npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import { assessLabour, partographPoints, cleanObservation, emptyObservation } from './labourEngine.js'

const t0 = Date.parse('2026-11-12T06:00:00Z')
const at = h => new Date(t0 + h * 3600000).toISOString()
const obs = (h, o) => ({ id: `o${h}`, at: at(h), decelerations: 'None', liquor: 'C', moulding: 0, caput: 0, dangerSigns: [], ...o })
const base = (over = {}) => ({ id: 'l1', name: 'Test', age: 24, parity: 0, status: 'in-labour', admittedAt: at(0), admissionDilatation: 2, riskFactors: [], observations: [], ...over })
const ids = a => a.findings.map(f => f.id)
const keys = a => a.actions.map(x => x.key)

test('WHO partograph: latent block, alert and action lines from 3 cm', () => {
  const rec = base({ observations: [obs(4, { dilatation: 3, descent: 4 }), obs(8, { dilatation: 6 }), obs(12, { dilatation: 7 })] })
  const pg = partographPoints(rec)
  assert.equal(pg.activeCm, 3)
  assert.equal(pg.minH, -8)
  assert.deepEqual(pg.alertLine, [{ h: 0, cm: 3 }, { h: 7, cm: 10 }])
  assert.deepEqual(pg.actionLine, [{ h: 4, cm: 3 }, { h: 11, cm: 10 }])
  assert.deepEqual(pg.dilatation.map(p => [p.h, p.cm, p.zone]), [[-8, 2, 'latent'], [0, 3, 'left'], [4, 6, 'alert'], [8, 7, 'action']])
  assert.equal(pg.transfer.length, 2)
  const modified = partographPoints(base({ activePhaseCm: 4, observations: [obs(4, { dilatation: 4 })] }))
  assert.deepEqual(modified.alertLine, [{ h: 0, cm: 4 }, { h: 6, cm: 10 }])
})

test('slow progress: alert line → transfer, action line → refer; augmentation only when safe', () => {
  const slow = base({ observations: [obs(1, { dilatation: 3, fhr: 140, contractions: 2, contractionDuration: '<20', pulse: 80, systolic: 110, diastolic: 70, temperature: 36.8 }), obs(5, { dilatation: 4, fhr: 140, contractions: 2, contractionDuration: '<20' })] })
  const a = assessLabour(slow, new Date(at(5.1)))
  assert.equal(a.level, 'alert')
  assert.ok(ids(a).includes('partograph') && ids(a).includes('weak'))
  assert.ok(keys(a).includes('refer-prepare') && keys(a).includes('augment'))
  assert.ok(keys(a).indexOf('refer-prepare') < keys(a).indexOf('augment'))

  const action = base({ observations: [obs(1, { dilatation: 3, fhr: 140 }), obs(7, { dilatation: 5, fhr: 140, contractions: 2, contractionDuration: '20-40' })] })
  const b = assessLabour(action, new Date(at(7.1)))
  assert.equal(b.level, 'danger')
  assert.equal(b.actions[0].key, 'refer')

  const scarred = base({ riskFactors: ['Previous caesarean section'], observations: slow.observations })
  const c = assessLabour(scarred, new Date(at(5.1)))
  assert.ok(!keys(c).includes('augment'))
  assert.equal(c.actions[0].key, 'refer')

  const cpd = base({ observations: [obs(1, { dilatation: 3 }), obs(5, { dilatation: 4, moulding: 3, contractions: 2 })] })
  const d = assessLabour(cpd, new Date(at(5.1)))
  assert.ok(!keys(d).includes('augment') && keys(d).includes('refer') && keys(d).includes('stop-oxytocin'))
})

test('no new examination: the plot drifts past the action line in real time', () => {
  const rec = base({ observations: [obs(1, { dilatation: 3, fhr: 140, contractions: 3, contractionDuration: '>40' })] })
  assert.equal(assessLabour(rec, new Date(at(1.5))).level, 'normal')
  const later = assessLabour(rec, new Date(at(6.5)))
  assert.ok(ids(later).includes('partograph-now'))
  assert.equal(later.findings.find(f => f.id === 'partograph-now').severity, 'danger')
})

test('prolonged latent phase over 8 hours with contractions → transfer', () => {
  const rec = base({ observations: [obs(8.5, { dilatation: 2, contractions: 2, contractionDuration: '20-40', fhr: 140 })] })
  const a = assessLabour(rec, new Date(at(8.6)))
  assert.equal(a.findings.find(f => f.id === 'latent').severity, 'danger')
  assert.ok(keys(a).includes('refer'))
})

test('fetal distress: intra-uterine resuscitation, stop oxytocin, refer or expedite', () => {
  const rec = base({ observations: [obs(1, { dilatation: 5, fhr: 150 }), obs(1.5, { fhr: 95, oxytocin: 5, oxytocinDrops: 20 })] })
  const a = assessLabour(rec, new Date(at(1.6)))
  assert.equal(a.level, 'danger')
  assert.ok(keys(a).includes('iur') && keys(a).includes('stop-oxytocin') && keys(a).includes('refer') && keys(a).includes('infusion'))
  const borderline = base({ observations: [obs(1, { dilatation: 5, fhr: 150 }), obs(1.5, { fhr: 165 })] })
  assert.equal(assessLabour(borderline, new Date(at(1.6))).findings.find(f => f.id === 'fhr').severity, 'alert')
  const second = base({ observations: [obs(1, { dilatation: 10, descent: 1, fhr: 150 }), obs(1.2, { fhr: 100, decelerations: 'Late' })] })
  assert.ok(keys(assessLabour(second, new Date(at(1.3)))).includes('expedite'))
})

test('maternal danger: severe hypertension, fever, shock, ketosis → infusion', () => {
  const htn = assessLabour(base({ observations: [obs(1, { dilatation: 4, systolic: 165, diastolic: 112, urineProtein: '++' })] }), new Date(at(1.1)))
  assert.equal(htn.level, 'danger')
  assert.equal(htn.actions[0].key, 'mgso4')
  const fever = assessLabour(base({ observations: [obs(1, { dilatation: 4, temperature: 38.4 })] }), new Date(at(1.1)))
  assert.ok(keys(fever).includes('antibiotics') && keys(fever).includes('infusion'))
  const shock = assessLabour(base({ observations: [obs(1, { dilatation: 4, systolic: 85, diastolic: 50, pulse: 125 })] }), new Date(at(1.1)))
  assert.ok(ids(shock).includes('shock') && shock.actions[0].key === 'infusion')
  const ketones = assessLabour(base({ observations: [obs(1, { dilatation: 4, fhr: 140, urineKetones: '++' })] }), new Date(at(1.1)))
  assert.equal(ketones.level, 'alert')
  assert.ok(keys(ketones).includes('infusion'))
})

test('danger signs ticked by the midwife drive the recommendation', () => {
  const bleed = assessLabour(base({ observations: [obs(1, { dilatation: 4, dangerSigns: ['Vaginal bleeding'] })] }), new Date(at(1.1)))
  assert.equal(bleed.level, 'danger')
  assert.equal(bleed.actions[0].key, 'refer')
  const fits = assessLabour(base({ observations: [obs(1, { dangerSigns: ['Convulsions / fits'] })] }), new Date(at(1.1)))
  assert.ok(keys(fits).includes('mgso4'))
  const cord = assessLabour(base({ observations: [obs(1, { dangerSigns: ['Cord prolapse'] })] }), new Date(at(1.1)))
  assert.ok(keys(cord).includes('cord'))
})

test('hyperstimulation and oxytocin with a scar', () => {
  const hyper = assessLabour(base({ observations: [obs(1, { dilatation: 5, contractions: 6, contractionDuration: '>40', oxytocin: 10 })] }), new Date(at(1.1)))
  assert.equal(hyper.level, 'danger')
  assert.equal(hyper.actions[0].key, 'stop-oxytocin')
  const scar = assessLabour(base({ riskFactors: ['Previous caesarean section'], observations: [obs(1, { dilatation: 5, contractions: 3, contractionDuration: '>40', oxytocin: 5 })] }), new Date(at(1.1)))
  assert.ok(ids(scar).includes('oxy-risk'))
})

test('second stage limits by parity; membranes ruptured over 18 h → antibiotics; normal labour → routine care', () => {
  const second = base({ observations: [obs(1, { dilatation: 10, descent: 1, fhr: 140, contractions: 4, contractionDuration: '>40' })] })
  assert.ok(keys(assessLabour(second, new Date(at(1.5)))).includes('prepare-delivery'))
  assert.equal(assessLabour(second, new Date(at(3.2))).findings.find(f => f.id === 'second-stage').severity, 'alert')
  assert.equal(assessLabour({ ...second, parity: 2 }, new Date(at(3.2))).findings.find(f => f.id === 'second-stage').severity, 'danger')

  const prom = base({ membranesRupturedAt: at(-19), observations: [obs(1, { dilatation: 4, fhr: 140, contractions: 3, contractionDuration: '>40' })] })
  assert.ok(keys(assessLabour(prom, new Date(at(1.1)))).includes('antibiotics'))

  const normal = base({ observations: [obs(1, { dilatation: 4, descent: 3, fhr: 140, contractions: 3, contractionDuration: '>40', pulse: 78, systolic: 112, diastolic: 72, temperature: 36.7 })] })
  const n = assessLabour(normal, new Date(at(1.2)))
  assert.equal(n.level, 'normal')
  assert.equal(n.actions[0].key, 'continue')

  const closed = assessLabour(base({ status: 'delivered', observations: normal.observations }), new Date(at(30)))
  assert.equal(closed.level, 'closed')
})

test('form values become a stored observation', () => {
  const o = cleanObservation({ ...emptyObservation(new Date(t0)), fhr: '140', dilatation: '5', temperature: '37.2', moulding: '1' })
  assert.equal(o.fhr, 140)
  assert.equal(o.dilatation, 5)
  assert.equal(o.temperature, 37.2)
  assert.equal(o.moulding, 1)
  assert.equal(o.pulse, null)
  assert.equal(new Date(o.at).getTime(), t0)
})
