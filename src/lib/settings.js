// Risk settings (thresholds, scores, colours) — stored in the browser.
import { THRESHOLDS, RULE_SCORES, RISK_COLORS } from './constants.js'
import { normalizeRiskColors } from './riskColors.js'

export const DEFAULT_SETTINGS = {
  thresholds: { ...THRESHOLDS },
  ruleScores: { ...RULE_SCORES },
  riskColors: { ...RISK_COLORS },
}

function toNumberMap(source = {}, defaults = {}) {
  const out = { ...defaults }
  Object.entries(source || {}).forEach(([k, v]) => {
    const n = Number(v)
    if (v !== '' && v != null && !Number.isNaN(n)) out[k] = n
  })
  return out
}

export function normalizeSettings(stored) {
  return {
    thresholds: toNumberMap(stored?.thresholds, THRESHOLDS),
    ruleScores: toNumberMap(stored?.ruleScores, RULE_SCORES),
    riskColors: normalizeRiskColors(stored?.riskColors),
  }
}
