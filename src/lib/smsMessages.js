// SMS message wording and Ghana phone formatting — shared by the server (sending) and the page (preview).
// No patient names or phone numbers are ever placed in messages.

export const DEFAULT_SIGNATURE = 'UER RHD'

/** Ghana numbers → 233XXXXXXXXX (no "+"). Returns null when the number is not valid. */
export function normalizeGhanaPhone(raw) {
  const digits = String(raw ?? '').replace(/[^\d+]/g, '').replace(/^\+/, '').replace(/^00/, '')
  let n = digits
  if (/^0\d{9}$/.test(n)) n = `233${n.slice(1)}`
  else if (/^\d{9}$/.test(n)) n = `233${n}`
  return /^233[2-5]\d{8}$/.test(n) ? n : null
}

const clip = (s, max) => (s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`)
export const shortDate = iso => {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? String(iso).slice(0, 10) : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
}

/**
 * case = { caseId, ref, district, subdistrict, facility, score, factors: [string], date }
 * No names or phone numbers. Kept short (≈ 2 SMS segments at most).
 */
export function composeAlert(c, signature = DEFAULT_SIGNATURE) {
  const where = [c.facility, c.subdistrict && `${c.subdistrict} SD`, c.district].filter(Boolean).join(', ')
  const why = (c.factors || []).slice(0, 2).join('; ')
  return clip(`HIGH-RISK ANC CASE ${c.ref || ''}: ${where}. Score ${c.score ?? '-'}${why ? ` (${why})` : ''}. Recorded ${shortDate(c.date)}. ` +
    `Please follow up with the facility and sub-district and send feedback. -${signature}`, 300)
}

export function composeReminder(c, alertedAt, signature = DEFAULT_SIGNATURE) {
  const where = [c.facility, c.subdistrict && `${c.subdistrict} SD`].filter(Boolean).join(', ')
  return clip(`REMINDER: feedback still pending on high-risk ANC case ${c.ref || ''} at ${where} (${c.district}), alerted ${shortDate(alertedAt)}. ` +
    `Please follow up and report back. -${signature}`, 300)
}

/** Labour alert to the standby team (DDHS, DPHN and three experienced midwives). Must match php/app/sms_messages.php. */
export function composeLabourAlert(c, signature = DEFAULT_SIGNATURE) {
  const where = [c.facility, c.subdistrict && `${c.subdistrict} SD`, c.district].filter(Boolean).join(', ')
  const gp = c.gravida != null || c.parity != null ? `G${c.gravida ?? '?'}P${c.parity ?? '?'}` : ''
  const state = [gp, c.dilatation != null ? `cervix ${c.dilatation} cm` : '', c.hoursActive > 0 ? `active phase ${Math.round(c.hoursActive * 10) / 10} h` : ''].filter(Boolean).join(', ')
  const level = String(c.level || '').toUpperCase() || 'ALERT'
  const actions = (c.actions || []).slice(0, 2).join('; ')
  // The plan, the call-back number and the signature always fit; the findings take what room is left (≈ 2 SMS).
  const head = `LABOUR ${level} ${c.ref || ''}: ${where}.${state ? ` ${state}.` : ''}`
  const plan = actions ? ` Plan: ${actions}.` : ''
  const tail = ` Please call or come to support the midwife${c.contact ? ` (${c.contact})` : ''}. -${signature}`
  let findings = (c.findings || []).slice(0, 3).map(f => clip(String(f), 70)).join('; ')
  if (findings) findings = ` ${clip(findings, Math.max(24, 320 - head.length - plan.length - tail.length - 2))}.`
  return clip(head + findings + plan + tail, 360)
}

export function composeDigest(district, rows, signature = DEFAULT_SIGNATURE) {
  const total = rows.reduce((s, r) => s + r.count, 0)
  const top = rows.slice().sort((a, b) => b.count - a.count).slice(0, 3).map(r => `${r.facility} ${r.count}`).join(', ')
  return clip(`ANC ALERT ${district}: ${total} new high-risk case${total === 1 ? '' : 's'} imported (${top}${rows.length > 3 ? ', ...' : ''}). ` +
    `Please follow up with the facilities and sub-districts. -${signature}`, 300)
}

