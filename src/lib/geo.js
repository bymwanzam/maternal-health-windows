// Map report logic: place women on the map, aggregate by district / sub-district / facility,
// and write the story for an area.
import { RULE_LABELS } from './constants.js'

const STOP = /\b(chps|compound|health|centre|center|clinic|hospital|district|municipal|polyclinic|maternity|home|hc|the)\b/g
export const normName = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()
const tight = s => normName(s).replace(/\s/g, '')
const core = s => normName(s).replace(STOP, '').replace(/\s/g, '')
export const normArea = s => tight(String(s ?? '').toLowerCase().replace(/\b(sub[\s-]*district|municipal|district|metro|metropolitan|assembly)\b/g, ''))

// Other spellings people use for DHIMS2 district names (normalised form → DHIMS2 form).
const DISTRICT_ALIASES = {
  kasenanankanaeast: 'kasenanankana',
  bolgaeast: 'bolgatangaeast',
  bolga: 'bolgatanga',
  bolgatangacentral: 'bolgatanga',
}

/** Builds lookups from the three GeoJSON files. */
export function buildIndex(districtsGeo, subdistrictsGeo, facilitiesGeo) {
  const subdistricts = subdistrictsGeo.features.map(f => ({ ...f.properties, level: 'subdistrict', feature: f }))
  const districts = districtsGeo.features.map(f => ({
    ...f.properties,
    level: 'district',
    outline: f,
    members: subdistricts.filter(s => s.districtCode === f.properties.code),
  }))
  const byCode = Object.fromEntries([...districts, ...subdistricts].map(a => [a.code, a]))
  const districtByName = new Map(districts.map(d => [normArea(d.name), d]))
  const subByName = new Map()
  subdistricts.forEach(s => subByName.set(normArea(s.name), [...(subByName.get(normArea(s.name)) || []), s]))

  const facilities = facilitiesGeo.features.map(f => ({ ...f.properties, lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] }))
  const exact = new Map()
  const loose = new Map()
  facilities.forEach(f => {
    exact.set(tight(f.name), f)
    const k = core(f.name)
    if (k) loose.set(k, [...(loose.get(k) || []), f])
  })
  return { districts, subdistricts, byCode, districtByName, subByName, facilities, exact, loose, region: districtsGeo.metadata?.region || 'Region' }
}

function findDistrict(index, name) {
  if (!name) return null
  let n = normArea(name)
  n = DISTRICT_ALIASES[n] || n
  return index.districtByName.get(n) ||
    index.districts.find(d => n.length > 3 && (normArea(d.name).startsWith(n) || n.startsWith(normArea(d.name)))) || null
}

function findSubdistrict(index, name, district) {
  if (!name) return null
  const list = index.subByName.get(normArea(name)) || []
  return (district && list.find(s => s.districtCode === district.code)) || (list.length === 1 ? list[0] : null)
}

/** Finds the facility, sub-district and district for a woman. */
export function locate(index, patient) {
  let district = findDistrict(index, patient.district)
  let facility = patient.facility ? index.exact.get(tight(patient.facility)) : null
  if (!facility && patient.facility) {
    const candidates = index.loose.get(core(patient.facility)) || []
    facility = (district && candidates.find(c => c.districtCode === district.code)) || (candidates.length === 1 ? candidates[0] : null)
  }
  if (facility) {
    return { facility, subdistrict: index.byCode[facility.subdistrictCode] || null, district: index.byCode[facility.districtCode] || district }
  }
  const subdistrict = findSubdistrict(index, patient.subdistrict, district)
  if (subdistrict) district = index.byCode[subdistrict.districtCode]
  return { facility: null, subdistrict, district }
}

function haversineKm(a, b) {
  const R = 6371, rad = x => (x * Math.PI) / 180
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

export function nearest(from, list) {
  let best = null
  list.forEach(f => {
    const km = f.id === from.id ? 0 : haversineKm(from, f)
    if (!best || km < best.km) best = { facility: f, km }
  })
  return best
}

const emptyAgg = () => ({ women: 0, high: 0, moderate: 0, normal: 0, visits: 0, patients: [], factors: {}, pctHigh: 0 })

function add(agg, p) {
  agg.women++
  agg[p.assessment.level]++
  agg.visits += p.totalVisits
  agg.patients.push(p)
  p.assessment.rules.forEach(r => { agg.factors[r.id] = (agg.factors[r.id] || 0) + 1 })
  agg.pctHigh = Math.round((agg.high / agg.women) * 100)
}

export function topFactors(factors, n = 4) {
  return Object.entries(factors).sort((a, b) => b[1] - a[1]).slice(0, n)
    .map(([id, count]) => ({ id, count, label: (RULE_LABELS[id] || id).replace(/\s*\(.*\)$/, '') }))
}

/** Aggregates women by district, sub-district and facility. */
export function aggregate(index, patients) {
  const byArea = Object.fromEntries([...index.districts, ...index.subdistricts].map(a => [a.code, emptyAgg()]))
  const byFacility = {}
  const unplaced = []
  const region = emptyAgg()

  patients.forEach(p => {
    const loc = locate(index, p)
    if (!loc.district) { unplaced.push(p); return }
    const item = { ...p, mapFacility: loc.facility, mapSubdistrict: loc.subdistrict, mapDistrict: loc.district }
    add(region, item)
    add(byArea[loc.district.code], item)
    if (loc.subdistrict) add(byArea[loc.subdistrict.code], item)
    if (loc.facility) add(byFacility[loc.facility.id] ||= emptyAgg(), item)
  })
  return { byArea, byFacility, region, unplaced }
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const verb = (n, one, many) => `${n} ${n === 1 ? one : many}`
const list = arr => (arr.length <= 1 ? arr.join('') : `${arr.slice(0, -1).join(', ')} and ${arr[arr.length - 1]}`)
const lowerFirst = s => s.replace(/^\w/, c => c.toLowerCase())

/** Profile and plain-language story for a district or sub-district. */
export function areaStory(index, agg, code) {
  const area = index.byCode[code]
  const isSub = area.level === 'subdistrict'
  const parent = isSub ? index.byCode[area.districtCode] : null
  const a = agg.byArea[code]
  const compareTo = isSub ? { name: `${parent.name} district`, pct: agg.byArea[parent.code].pctHigh } : { name: 'the regional rate', pct: agg.region.pctHigh }
  const facilities = index.facilities.filter(f => (isSub ? f.subdistrictCode : f.districtCode) === code)
  const cemonc = index.facilities.filter(f => f.emonc === 'Comprehensive')
  const readiness = {
    total: facilities.length,
    midwife: facilities.filter(f => f.midwife).length,
    delivery: facilities.filter(f => f.delivery).length,
    basic: facilities.filter(f => f.emonc === 'Basic').length,
    comprehensive: facilities.filter(f => f.emonc === 'Comprehensive').length,
    csection: facilities.filter(f => f.csection).length,
    bloodBank: facilities.filter(f => f.bloodBank).length,
  }
  const factors = topFactors(a.factors)
  const highRisk = a.patients.filter(p => p.assessment.level === 'high').sort((x, y) => y.assessment.score - x.assessment.score)
  const facilityRows = facilities
    .map(f => ({ ...f, ...(agg.byFacility[f.id] || emptyAgg()) }))
    .sort((x, y) => y.high - x.high || y.moderate - x.moderate || y.women - x.women)
  const subRows = isSub ? [] : area.members
    .map(s => ({ ...s, ...agg.byArea[s.code] }))
    .sort((x, y) => y.high - x.high || y.pctHigh - x.pctHigh || y.facilities - x.facilities)

  const atFacility = highRisk.filter(p => p.mapFacility)
  const noMidwife = atFacility.filter(p => !p.mapFacility.midwife).length
  const noDelivery = atFacility.filter(p => !p.mapFacility.delivery).length
  const distances = atFacility.map(p => nearest(p.mapFacility, cemonc)).filter(Boolean)
  const avgKm = distances.length ? distances.reduce((s, x) => s + x.km, 0) / distances.length : null
  const far = distances.filter(x => x.km > 20).length

  const title = isSub ? `${area.name} sub-district` : area.name
  const story = []
  if (!a.women) {
    story.push(`No women from ${title} are on record yet. It has ${plural(readiness.total, 'mapped facility', 'mapped facilities')}; add ANC data for them to see the risk picture.`)
  } else {
    const diff = a.pctHigh - compareTo.pct
    const cmp = Math.abs(diff) < 3 ? 'about the same as' : diff > 0 ? `${diff} points above` : `${-diff} points below`
    story.push(`${title} has ${plural(a.women, 'pregnant woman', 'pregnant women')} on record with ${plural(a.visits, 'ANC visit')}. ` +
      `${a.high} (${a.pctHigh}%) ${a.high === 1 ? 'is' : 'are'} high risk and ${a.moderate} moderate risk — ${cmp} ${compareTo.name} (${compareTo.pct}%).`)
    if (factors.length) story.push(`The risks driving this are ${list(factors.slice(0, 3).map(f => `${lowerFirst(f.label)} (${plural(f.count, 'woman', 'women')})`))}.`)
    const hotSub = subRows.find(s => s.high > 0)
    if (hotSub) story.push(`${hotSub.name} sub-district has the most high-risk women: ${hotSub.high} of ${hotSub.women} (${hotSub.pctHigh}%).`)
    const hot = facilityRows.find(f => f.high > 0)
    if (hot) story.push(`${hot.name} carries the heaviest facility load, with ${plural(hot.high, 'high-risk woman', 'high-risk women')} out of ${hot.women} attending there.`)
  }
  story.push(`Of ${plural(readiness.total, 'facility', 'facilities')}, ${verb(readiness.midwife, 'has', 'have')} a midwife, ${verb(readiness.delivery, 'conducts', 'conduct')} deliveries and ` +
    `${verb(readiness.comprehensive, 'provides', 'provide')} comprehensive EmONC${readiness.csection ? ` (${readiness.csection} with caesarean section)` : ''}.`)
  if (atFacility.length) {
    const gaps = []
    if (noMidwife) gaps.push(`${noMidwife} attend facilities without a midwife`)
    if (noDelivery) gaps.push(`${noDelivery} attend facilities that do not conduct deliveries`)
    if (gaps.length) story.push(`Among high-risk women, ${list(gaps)}.`)
    if (avgKm != null) story.push(`On average their facility is ${avgKm.toFixed(1)} km (straight line) from the nearest comprehensive EmONC facility${far ? `, and ${far} are more than 20 km away` : ''}.`)
  }

  const actions = []
  if (highRisk.length) actions.push(`Follow up the ${plural(highRisk.length, 'high-risk woman', 'high-risk women')} listed below and confirm a birth-preparedness and referral plan for each.`)
  if (factors.some(f => /anaemia/i.test(f.label))) actions.push('Strengthen haemoglobin screening, iron/folate supply and malaria prevention (IPTp, ITNs).')
  if (factors.some(f => /hypertension/i.test(f.label))) actions.push('Ensure BP machines, urine protein tests and magnesium sulphate are available at ANC points.')
  if (factors.some(f => /late anc|insufficient|missed/i.test(f.label))) actions.push('Use CHPS outreach and community health volunteers to bring women in early and keep them attending.')
  if (noMidwife || noDelivery) actions.push('Link facilities without midwives or delivery services to a named referral facility and transport arrangement.')
  if (!readiness.comprehensive && cemonc.length && facilities.length) {
    const hub = nearest(facilities[0], cemonc)?.facility
    if (hub) actions.push(`There is no comprehensive EmONC facility here — the nearest mapped one is ${hub.name} (${hub.district}).`)
  }

  return { area, parent, title, agg: a, readiness, factors, highRisk, facilityRows, subRows, story, actions, avgKm }
}

/** Label point for a (Multi)Polygon or a set of polygons: middle of the widest horizontal stretch
 *  inside the shape, preferring lines near the area-weighted centroid. Returns [lat, lng]. */
export function labelPoint(polygons) {
  const polys = polygons.flatMap(g => (g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []))
  if (!polys.length) return null
  let A = 0, CX = 0, CY = 0, minY = Infinity, maxY = -Infinity
  polys.forEach(poly => {
    const ring = poly[0]
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const f = ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1]
      A += f; CX += (ring[j][0] + ring[i][0]) * f; CY += (ring[j][1] + ring[i][1]) * f
      minY = Math.min(minY, ring[i][1]); maxY = Math.max(maxY, ring[i][1])
    }
  })
  const cy = A ? CY / (3 * A) : (minY + maxY) / 2
  let pick = null
  for (let k = 1; k < 30; k++) {
    const y = minY + ((maxY - minY) * k) / 30
    const spans = []
    polys.forEach(poly => {
      const xs = []
      poly.forEach(ring => {
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          if ((ring[i][1] > y) !== (ring[j][1] > y)) xs.push(ring[i][0] + ((y - ring[i][1]) * (ring[j][0] - ring[i][0])) / (ring[j][1] - ring[i][1]))
        }
      })
      xs.sort((p, q) => p - q)
      for (let s = 0; s + 1 < xs.length; s += 2) spans.push([xs[s], xs[s + 1]])
    })
    spans.sort((p, q) => p[0] - q[0])
    const merged = [] // join spans of neighbouring sub-districts
    spans.forEach(sp => {
      const last = merged[merged.length - 1]
      if (last && sp[0] - last[1] < 0.002) last[1] = Math.max(last[1], sp[1])
      else merged.push([...sp])
    })
    merged.forEach(([x0, x1]) => {
      const score = (x1 - x0) * (1 - 0.6 * (Math.abs(y - cy) / (maxY - minY || 1)))
      if (!pick || score > pick.score) pick = { score, lat: y, lng: (x0 + x1) / 2 }
    })
  }
  return pick ? [pick.lat, pick.lng] : null
}

export const BASEMAPS = {
  light: {
    label: 'Light',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri — Esri, HERE, Garmin, &copy; OpenStreetMap contributors',
    maxZoom: 16,
  },
  streets: {
    label: 'Streets',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
    maxZoom: 19,
  },
  satellite: {
    label: 'Satellite',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics',
    maxZoom: 18,
  },
  none: { label: 'No basemap' },
}

// ── Choropleth scales ──────────────────────────────────────────
const REDS = ['#fdeee9', '#f9c4b4', '#f08f73', '#d9472f', '#a3121f']
export const METRICS = {
  pctHigh: { label: '% high risk', palette: REDS, value: a => a.pctHigh, fmt: v => `${v}%`, needsData: true },
  high: { label: 'High-risk women', palette: REDS, value: a => a.high, fmt: v => v, needsData: true },
  women: { label: 'Women on record', palette: ['#e3f3ec', '#b5e0cb', '#7cc6a4', '#3f9e78', '#0d5c43'], value: a => a.women, fmt: v => v, needsData: true },
  facilities: { label: 'Mapped facilities', palette: ['#fbf3dc', '#f3dd9a', '#e6b726', '#b8860b', '#7a5a07'], value: (a, area) => area.facilities, fmt: v => v },
}

/** Equal-interval classes from 0..max (5 classes). */
export function scale(values, palette) {
  const max = Math.max(1, ...values)
  const step = max / palette.length
  const breaks = palette.map((_, i) => Math.round(step * (i + 1)))
  const colorFor = v => (v <= 0 ? '#f1f4f2' : palette[Math.min(palette.length - 1, Math.floor((v - 0.0001) / step))])
  return { breaks, colorFor, max }
}
