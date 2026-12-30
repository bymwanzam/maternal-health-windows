// Dashboard aggregates computed from enriched patients.

function monthlyTrend(patients, settings) {
  const t = settings.thresholds
  const buckets = {}
  const now = new Date()
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    buckets[key] = { month: d.toLocaleDateString('en-GB', { month: 'short', year: '2-digit' }), visits: 0, high: 0 }
  }
  patients.forEach(p => p.visits.forEach(v => {
    const b = buckets[v.date?.slice(0, 7)]
    if (!b) return
    b.visits += 1
    if (v.bpSystolic >= t.BP_SYSTOLIC_HIGH || v.bpDiastolic >= t.BP_DIASTOLIC_HIGH ||
        (v.haemoglobin != null && v.haemoglobin < t.HB_SEVERE_ANAEMIA)) b.high += 1
  }))
  return Object.values(buckets)
}

function completionStages(patients) {
  const stages = [
    { label: '< 13 wks', target: 1, test: ga => ga > 0 && ga < 13 },
    { label: '13–26 wks', target: 2, test: ga => ga >= 13 && ga <= 26 },
    { label: '27–36 wks', target: 4, test: ga => ga >= 27 && ga <= 36 },
    { label: '37+ wks', target: 6, test: ga => ga >= 37 },
  ]
  return stages.map(st => {
    const relevant = patients.filter(p => st.test(p.gestationalAge ?? 0))
    const done = relevant.filter(p => p.totalVisits >= st.target).length
    return { stage: st.label, rate: relevant.length ? Math.round((done / relevant.length) * 100) : 0, count: relevant.length }
  })
}

function topFactors(patients) {
  const counts = {}
  patients.forEach(p => p.assessment.rules.forEach(r => { counts[r.id] = (counts[r.id] || 0) + 1 }))
  return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([id, count]) => ({ id, count }))
}

export function computeStats(patients, settings) {
  const total = patients.length
  const highRisk = patients.filter(p => p.assessment.level === 'high').length
  const moderate = patients.filter(p => p.assessment.level === 'moderate').length
  const normal = total - highRisk - moderate
  const totalVisits = patients.reduce((n, p) => n + p.totalVisits, 0)
  const colors = settings.riskColors
  const bySource = patients.reduce((acc, p) => { acc[p.source] = (acc[p.source] || 0) + 1; return acc }, {})

  return {
    total, highRisk, moderate, normal, totalVisits, bySource,
    avgVisits: total ? (totalVisits / total).toFixed(1) : '0',
    completionRate: total ? Math.round((patients.filter(p => p.totalVisits >= settings.thresholds.ANC_MINIMUM_VISITS).length / total) * 100) : 0,
    riskDistribution: [
      { name: 'High risk', value: highRisk, color: colors.high.main },
      { name: 'Moderate', value: moderate, color: colors.moderate.main },
      { name: 'Normal', value: normal, color: colors.normal.main },
    ],
    monthlyTrend: monthlyTrend(patients, settings),
    completionStages: completionStages(patients),
    topFactors: topFactors(patients),
    alertPatients: patients
      .filter(p => p.assessment.level !== 'normal')
      .sort((a, b) => b.assessment.score - a.assessment.score)
      .slice(0, 6),
  }
}
