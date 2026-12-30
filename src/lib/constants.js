// Shared clinical constants (from the original DHIS2 app).

export const THRESHOLDS = {
  AGE_MIN: 18,
  AGE_MAX: 35,
  BP_SYSTOLIC_HIGH: 140,
  BP_DIASTOLIC_HIGH: 90,
  BP_SYSTOLIC_SEVERE: 160,
  BP_DIASTOLIC_SEVERE: 110,
  HB_NORMAL_MIN: 11.0,
  HB_MODERATE_ANAEMIA: 8.0,
  HB_SEVERE_ANAEMIA: 7.0,
  ANC_MINIMUM_VISITS: 4,
  FIRST_TRIMESTER_WEEKS: 13,
  GRAND_MULTIPARA_THRESHOLD: 4,
  SCORE_HIGH: 40,
  SCORE_MODERATE: 20,
}

export const THRESHOLD_LABELS = {
  AGE_MIN: 'Adolescent age (below)',
  AGE_MAX: 'Advanced maternal age (above)',
  BP_SYSTOLIC_HIGH: 'Hypertension systolic ≥',
  BP_DIASTOLIC_HIGH: 'Hypertension diastolic ≥',
  BP_SYSTOLIC_SEVERE: 'Severe hypertension systolic ≥',
  BP_DIASTOLIC_SEVERE: 'Severe hypertension diastolic ≥',
  HB_NORMAL_MIN: 'Mild anaemia Hb below (g/dL)',
  HB_MODERATE_ANAEMIA: 'Moderate anaemia Hb below (g/dL)',
  HB_SEVERE_ANAEMIA: 'Severe anaemia Hb below (g/dL)',
  ANC_MINIMUM_VISITS: 'Minimum ANC visits by week 36',
  FIRST_TRIMESTER_WEEKS: 'Late booking after week',
  GRAND_MULTIPARA_THRESHOLD: 'Grand multiparity (parity ≥)',
  SCORE_HIGH: 'High risk total score ≥',
  SCORE_MODERATE: 'Moderate risk total score ≥',
}

export const RULE_SCORES = {
  AGE_TOO_YOUNG: 25,
  AGE_TOO_OLD: 20,
  BP_HYPERTENSION: 35,
  BP_SEVERE_HYPERTENSION: 50,
  HB_MILD_ANAEMIA: 20,
  HB_MODERATE_ANAEMIA: 30,
  HB_SEVERE_ANAEMIA: 45,
  MALARIA_POSITIVE: 40,
  MALARIA_HISTORY: 15,
  MISSED_ANC_VISITS: 10,
  INSUFFICIENT_VISITS: 25,
  LATE_FIRST_VISIT: 20,
  DANGER_SIGNS: 25,
  GRAND_MULTIPARA: 15,
  PREVIOUS_COMPLICATIONS: 15,
}

export const RULE_LABELS = {
  AGE_TOO_YOUNG: 'Adolescent pregnancy',
  AGE_TOO_OLD: 'Advanced maternal age',
  BP_HYPERTENSION: 'Hypertension',
  BP_SEVERE_HYPERTENSION: 'Severe hypertension',
  HB_MILD_ANAEMIA: 'Mild anaemia',
  HB_MODERATE_ANAEMIA: 'Moderate anaemia',
  HB_SEVERE_ANAEMIA: 'Severe anaemia',
  MALARIA_POSITIVE: 'Active malaria infection',
  MALARIA_HISTORY: 'Previous malaria this pregnancy',
  MISSED_ANC_VISITS: 'Missed ANC appointments (per visit)',
  INSUFFICIENT_VISITS: 'Insufficient ANC visits',
  LATE_FIRST_VISIT: 'Late ANC booking (+10 if 3rd trimester)',
  DANGER_SIGNS: 'Danger signs (per sign)',
  GRAND_MULTIPARA: 'Grand multiparity',
  PREVIOUS_COMPLICATIONS: 'Previous complication (+10 if severe)',
}

export const MALARIA_RESULTS = [
  'Negative',
  'Positive (P. falciparum)',
  'Positive (P. vivax)',
  'Not done',
]

export const DANGER_SIGN_OPTIONS = [
  'Severe headache',
  'Blurred vision',
  'Severe abdominal pain',
  'Vaginal bleeding',
  'Convulsions',
  'Difficulty breathing',
  'Reduced fetal movement',
  'Swelling of face/hands',
]

export const COMPLICATION_OPTIONS = [
  'None',
  'Pre-eclampsia',
  'Gestational diabetes',
  'Placenta previa',
  'Previous C-section',
  'Postpartum haemorrhage',
  'Anaemia',
  'Preterm birth',
  'Stillbirth',
  'Miscarriage',
]

export const RISK_COLORS = {
  high: { main: '#dc2626', light: '#fef2f2', border: '#fecaca', dark: '#991b1b' },
  moderate: { main: '#d97706', light: '#fffbeb', border: '#fde68a', dark: '#92400e' },
  normal: { main: '#16a34a', light: '#f0fdf4', border: '#bbf7d0', dark: '#14532d' },
}

export const SOURCE_LABELS = {
  manual: 'Manual entry',
  excel: 'Excel upload',
  dhims2: 'DHIMS2',
}
