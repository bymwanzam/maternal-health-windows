// Combines a record changed on this phone with the version now on the server, using the last version
// both had in common (three-way merge). Changes to different fields, visits or observations are all
// kept. When both sides changed the same field, this phone's value is kept and the field is reported.

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const isIdList = v => Array.isArray(v) && v.every(x => isObj(x) && x.id)

function canon(v) {
  if (v === undefined || v === null) return 'null'
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`
  if (typeof v === 'object') {
    return `{${Object.keys(v).sort().filter(k => v[k] !== null && v[k] !== undefined).map(k => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}`
  }
  return JSON.stringify(v)
}
/** Same content? (key order ignored; a missing field equals an empty one) */
export const same = (a, b) => a === b || canon(a) === canon(b)

function mergeLists(base, local, remote, path, conflicts) {
  const by = list => new Map(list.map(x => [x.id, x]))
  const b = by(isIdList(base) ? base : []), l = by(local), r = by(remote)
  const out = []
  for (const [id, theirs] of r) {
    const mine = l.get(id), old = b.get(id)
    if (mine) out.push(mergeValue(old, mine, theirs, `${path}.${id}`, conflicts))
    else if (!old || !same(old, theirs)) out.push(theirs) // added there, or removed here but changed there
  }
  for (const [id, mine] of l) {
    if (r.has(id)) continue
    const old = b.get(id)
    if (!old || !same(old, mine)) out.push(mine) // added here, or removed there but changed here
  }
  return out
}

function mergeValue(base, local, remote, path, conflicts) {
  if (same(local, remote) || same(remote, base)) return local
  if (same(local, base)) return remote
  if (isObj(local) && isObj(remote)) {
    const out = {}
    for (const k of new Set([...Object.keys(remote), ...Object.keys(local)])) {
      const v = mergeValue(isObj(base) ? base[k] : undefined, local[k], remote[k], path ? `${path}.${k}` : k, conflicts)
      if (v !== undefined) out[k] = v
    }
    return out
  }
  if (isIdList(local) && isIdList(remote)) return mergeLists(base, local, remote, path, conflicts)
  conflicts.push({ path, mine: local ?? null, theirs: remote ?? null })
  return local
}

// Stamped by the server, whatever a phone or browser sends
const OWNED = ['createdAt', 'createdBy', 'updatedAt', 'updatedBy', 'deletionRequest', 'smsReminders']
const REC_OWNED = ['updates', 'status', 'doneAt', 'createdAt', 'createdBy']

/** Copies the server's own fields (stamps, review history) from `from` onto `rec`. */
export function withServerFields(rec, from) {
  const out = { ...rec }
  for (const k of OWNED) {
    if (from?.[k] !== undefined) out[k] = from[k]
    else if (k === 'deletionRequest' || k === 'smsReminders') delete out[k]
  }
  if (Array.isArray(rec.recommendations)) {
    const known = new Map((from?.recommendations || []).map(r => [r.id, r]))
    out.recommendations = rec.recommendations.map(r => {
      const old = known.get(r.id)
      if (!old) return { ...r, updates: [], status: 'not-started' }
      const m = { ...r }
      for (const k of REC_OWNED) { if (old[k] === undefined) delete m[k]; else m[k] = old[k] }
      return m
    })
  }
  return out
}

/** → { record, conflicts: [{ path, mine, theirs }] } */
export function mergeRecord(base, local, remote) {
  const conflicts = []
  const b = withServerFields(base || {}, remote), l = withServerFields(local, remote)
  const record = mergeValue(b, l, withServerFields(remote, remote), '', conflicts)
  return { record: withServerFields(record, remote), conflicts }
}
