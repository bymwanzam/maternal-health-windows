// Suggested diagnoses from a woman's latest ANC visit.
// Decision support only: each suggestion names the findings it is based on and must be confirmed by a clinician.
// Pure JavaScript, no React, so it can be tested and reused anywhere.
import { THRESHOLDS } from './riskEngine.js'

/** Common ANC diagnoses offered in the visit form's Diagnosis field (free text is also accepted). */
export const DIAGNOSIS_OPTIONS = [
  'Normal pregnancy',
  'Gestational hypertension',
  'Pre-eclampsia',
  'Pre-eclampsia with severe features',
  'Eclampsia',
  'Chronic hypertension',
  'Mild anaemia in pregnancy',
  'Moderate anaemia in pregnancy',
  'Severe anaemia in pregnancy',
  'Malaria in pregnancy',
  'Severe malaria in pregnancy',
  'Antepartum haemorrhage',
  'Threatened miscarriage',
  'Ectopic pregnancy',
  'Placental abruption',
  'Placenta praevia',
  'Preterm labour',
  'Reduced fetal movement',
  'Urinary tract infection',
  'Gestational diabetes',
]

const num = v => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v))
const isPositive = r => Boolean(r) && String(r).toLowerCase().includes('positive')

/**
 * suggestDiagnoses(visit, { thresholds }) → [{ id, name, basis, urgent }]
 * visit: { gestationalAge, bpSystolic, bpDiastolic, haemoglobin, malariaResult, dangerSigns[] }
 * Most urgent first. Empty when the findings suggest no condition.
 */
export function suggestDiagnoses(visit, { thresholds } = {}) {
  if (!visit) return []
  const t = { ...THRESHOLDS, ...(thresholds || {}) }
  const ga = num(visit.gestationalAge)
  const sys = num(visit.bpSystolic), dia = num(visit.bpDiastolic)
  const hb = num(visit.haemoglobin)
  const signs = new Set(Array.isArray(visit.dangerSigns) ? visit.dangerSigns : String(visit.dangerSigns || '').split(',').map(s => s.trim()).filter(Boolean))
  const has = s => signs.has(s)
  const out = []
  const add = (id, name, basis, urgent = false) => out.push({ id, name, basis, urgent })

  const bpText = sys != null && dia != null ? `BP ${sys}/${dia} mmHg` : ''
  const highBp = sys != null && dia != null && (sys >= t.BP_SYSTOLIC_HIGH || dia >= t.BP_DIASTOLIC_HIGH)
  const severeBp = highBp && (sys >= t.BP_SYSTOLIC_SEVERE || dia >= t.BP_DIASTOLIC_SEVERE)
  const gaText = ga != null ? `${ga} weeks` : 'gestational age not recorded'
  const severeFeatures = ['Severe headache', 'Blurred vision', 'Severe abdominal pain', 'Swelling of face/hands'].filter(has)
  const severeAnaemia = hb != null && hb < t.HB_SEVERE_ANAEMIA

  // Hypertensive disorders and convulsions
  if (has('Convulsions')) {
    add('ECLAMPSIA', highBp ? 'Eclampsia' : 'Convulsions in pregnancy — treat as eclampsia until proven otherwise',
      [bpText, 'convulsions'].filter(Boolean).join(', '), true)
  } else if (highBp) {
    if (ga != null && ga < 20) {
      add('CHRONIC_HYPERTENSION', 'Chronic (pre-existing) hypertension', `${bpText} before 20 weeks (${gaText})`, severeBp)
    } else if (severeBp || severeFeatures.length) {
      add('PRE_ECLAMPSIA_SEVERE', 'Pre-eclampsia with severe features (suspected)',
        [bpText, ...severeFeatures.map(s => s.toLowerCase()), gaText].join(', ') + '. Check urine protein.', true)
    } else {
      add('GESTATIONAL_HYPERTENSION', ga == null ? 'Hypertension in pregnancy' : 'Gestational hypertension (rule out pre-eclampsia)',
        `${bpText}, ${gaText}. Check urine protein: proteinuria means pre-eclampsia.`)
    }
  }

  // Bleeding and abdominal pain
  if (has('Vaginal bleeding')) {
    if (ga != null && ga >= 28) {
      add('APH', 'Antepartum haemorrhage (placenta praevia or abruption)', `vaginal bleeding at ${gaText}${has('Severe abdominal pain') ? ' with severe abdominal pain (abruption more likely)' : ''}. Do not do a digital vaginal examination.`, true)
    } else if (ga != null && ga < 14 && has('Severe abdominal pain')) {
      add('EARLY_BLEEDING', 'Ectopic pregnancy or miscarriage (suspected)', `vaginal bleeding with severe abdominal pain at ${gaText}`, true)
    } else {
      add('EARLY_BLEEDING', ga == null ? 'Vaginal bleeding in pregnancy' : 'Threatened miscarriage / bleeding before 28 weeks', `vaginal bleeding, ${gaText}`, true)
    }
  } else if (has('Severe abdominal pain') && !out.some(d => d.id === 'PRE_ECLAMPSIA_SEVERE')) {
    add('ABDOMINAL_PAIN', ga != null && ga >= 20 ? 'Severe abdominal pain — consider placental abruption or preterm labour' : 'Severe abdominal pain — consider ectopic pregnancy, miscarriage or urinary tract infection',
      `severe abdominal pain, ${gaText}`, true)
  }

  // Anaemia
  if (hb != null && hb < t.HB_NORMAL_MIN) {
    const grade = severeAnaemia ? 'Severe' : hb < t.HB_MODERATE_ANAEMIA ? 'Moderate' : 'Mild'
    add('ANAEMIA', `${grade} anaemia in pregnancy`,
      `Hb ${hb} g/dL${severeAnaemia && has('Difficulty breathing') ? ' with difficulty breathing (possible heart failure)' : ''}`, severeAnaemia)
  }

  // Malaria
  if (isPositive(visit.malariaResult)) {
    const severe = ['Convulsions', 'Difficulty breathing'].filter(has)
    if (severe.length || severeAnaemia) {
      add('SEVERE_MALARIA', 'Severe malaria in pregnancy (suspected)',
        [`malaria ${visit.malariaResult}`, ...severe.map(s => s.toLowerCase()), severeAnaemia ? `Hb ${hb} g/dL` : ''].filter(Boolean).join(', '), true)
    } else {
      add('MALARIA', 'Malaria in pregnancy', `malaria test ${visit.malariaResult}`)
    }
  }

  // Remaining danger signs
  if (has('Reduced fetal movement')) {
    add('REDUCED_FM', 'Reduced fetal movement — possible fetal compromise', `reported reduced fetal movement, ${gaText}`, ga == null || ga >= 28)
  }
  if (has('Difficulty breathing') && !severeAnaemia && !out.some(d => d.id === 'SEVERE_MALARIA')) {
    add('BREATHING', 'Difficulty breathing — consider pneumonia, heart disease or anaemia', 'difficulty breathing', true)
  }
  if (has('Swelling of face/hands') && !highBp) {
    add('OEDEMA', 'Oedema of face/hands — screen for pre-eclampsia', `swelling of face/hands${bpText ? `, ${bpText}` : ', BP not recorded'}. Recheck BP and urine protein.`)
  }
  if ((has('Severe headache') || has('Blurred vision')) && !highBp && !has('Convulsions')) {
    add('HEADACHE', 'Severe headache / blurred vision — screen for pre-eclampsia', `${[...signs].filter(s => s === 'Severe headache' || s === 'Blurred vision').join(', ').toLowerCase()}${bpText ? `, ${bpText}` : ', BP not recorded'}`)
  }

  return out.sort((a, b) => Number(b.urgent) - Number(a.urgent))
}
