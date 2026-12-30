// DHIMS2 organisation units for Ghana: the country (level 1) and its 16 regions (level 2), with their DHIMS2 UIDs.
// Checked against public/data/org-units.json (the DHIMS2 export) by the tests.
import { normArea } from './geo.js'

export const GHANA = { id: 'E4h5WBOg71F', name: 'Ghana', level: 1 }

export const REGIONS = [
  { id: 'RnDSNvg7zR2', name: 'Ahafo' },
  { id: 'RsqZPg2HY4G', name: 'Ashanti' },
  { id: 'zPBXYbJelxL', name: 'Bono' },
  { id: 'lvnfkhftpE9', name: 'Bono East' },
  { id: 'ASxaoGqXcp4', name: 'Central' },
  { id: 'kN9mOJX8htL', name: 'Eastern' },
  { id: 'pNf9RX5OfpD', name: 'Greater Accra' },
  { id: 'iZkdzJsg4at', name: 'North East' },
  { id: 'pgK6c65S7p8', name: 'Northern' },
  { id: 'Ad9Om7WAcp8', name: 'Oti' },
  { id: 'oc06xnDuMU0', name: 'Savannah' },
  { id: 'ggEw5nfApv3', name: 'Upper East' },
  { id: 'K0pFiL2SfJZ', name: 'Upper West' },
  { id: 'UB11IjDHsJd', name: 'Volta' },
  { id: 'KrbgVvX8Q1X', name: 'Western' },
  { id: 'gs24yL4OahW', name: 'Western North' },
].map(r => ({ ...r, level: 2 }))

const byId = new Map(REGIONS.map(r => [r.id, r]))
const byName = new Map(REGIONS.map(r => [normArea(r.name.replace(/\s+region$/i, '')), r]))

/** Region for a DHIMS2 UID, or null. */
export const regionById = id => byId.get(id) || null

/** Region for a name as people write it ("Upper East", "UPPER EAST REGION", "upper-east"), or null. */
export const regionByName = name => byName.get(normArea(String(name ?? '').replace(/\s+region\s*$/i, ''))) || null

/** The official region name for whatever was written, or the text unchanged when it is not a region. */
export const canonicalRegion = name => regionByName(name)?.name ?? (String(name ?? '').trim() || '')

// ── Full DHIMS2 hierarchy (districts, sub-districts, facilities) ─────────────
// public/data/org-units.json is built from a DHIMS2 export by scripts/build-org-units.mjs and loaded on first use:
// { country: [uid, name], regions: [[uid, name, [[uid, district, [[uid, sub-district, [[uid, facility]]]]]]]] }

export const DEFAULT_REGION = 'Upper East' // same default as the server (php/app/records.php)

let treeCache = null
export function loadOrgUnits() {
  treeCache ||= fetch('/data/org-units.json').then(r => {
    if (!r.ok) throw new Error('Could not load the DHIMS2 organisation-unit list.')
    return r.json()
  })
  treeCache.catch(() => { treeCache = null })
  return treeCache
}

const byLabel = (a, b) => a.name.localeCompare(b.name)

/**
 * District › Sub-district › Facility lists of one region from the loaded tree, in the shape the
 * location dropdowns use: { region, regionId, districts: [{ id, code, name, subs: [{ id, code, name, facilities: [{ id, name, type }] }] }] }.
 * `types` optionally maps a tight facility name to its type (e.g. "CHPS"), from the map files.
 */
export function regionLocations(tree, regionName, types = null) {
  const want = regionByName(regionName || DEFAULT_REGION)
  const node = tree?.regions?.find(r => (want ? r[0] === want.id || regionByName(r[1])?.id === want.id : false))
  if (!node) return null
  const tight = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '')
  const districts = node[2].map(([id, name, subs]) => ({
    id, code: id, name,
    subs: subs.map(([sid, sname, facs]) => ({
      id: sid, code: sid, name: sname,
      facilities: facs.map(([fid, fname]) => ({ id: fid, name: fname, type: types?.get(tight(fname)) || '' })).sort(byLabel),
    })).sort(byLabel),
  })).sort(byLabel)
  return { region: regionByName(node[1])?.name || node[1], regionId: node[0], districts }
}
