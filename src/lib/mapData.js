// Loads the region's map files once for the Map report, and the location lists for the dropdowns.
import { useEffect, useState } from 'react'
import { DEFAULT_REGION, loadOrgUnits, regionByName, regionLocations } from './orgUnits.js'

const tight = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
const sameRegion = (a, b) => (regionByName(a)?.id ?? a) === (regionByName(b || DEFAULT_REGION)?.id ?? b)

let geoCache = null
export function loadGeo() {
  geoCache ||= Promise.all(['/maps/districts.geojson', '/maps/subdistricts.geojson', '/maps/facilities.geojson'].map(u =>
    fetch(u).then(r => { if (!r.ok) throw new Error(`Could not load ${u}`); return r.json() })))
  geoCache.catch(() => { geoCache = null })
  return geoCache
}

const byName = (a, b) => a.name.localeCompare(b.name)

/** District › Sub-district › Facility lists for the location dropdowns. */
export function buildLocations([districtsGeo, subdistrictsGeo, facilitiesGeo]) {
  const districts = districtsGeo.features.map(f => ({ name: f.properties.name, code: f.properties.code, subs: [] })).sort(byName)
  const dByCode = Object.fromEntries(districts.map(d => [d.code, d]))
  const subByCode = {}
  subdistrictsGeo.features.forEach(f => {
    const s = { name: f.properties.name, code: f.properties.code, facilities: [] }
    subByCode[s.code] = s
    dByCode[f.properties.districtCode]?.subs.push(s)
  })
  facilitiesGeo.features.forEach(f => {
    const p = f.properties
    subByCode[p.subdistrictCode]?.facilities.push({ name: p.name, type: p.type })
  })
  districts.forEach(d => {
    d.subs.sort(byName)
    d.subs.forEach(s => s.facilities.sort(byName))
  })
  return { region: districtsGeo.metadata?.region || 'Region', districts }
}

/**
 * District › Sub-district › Facility lists of a region for the location dropdowns, from the DHIMS2
 * organisation-unit list (every region). Facility types come from the map files where they are known.
 * Falls back to the map files alone if the DHIMS2 list cannot be loaded.
 */
export function useLocations(region) {
  const [state, setState] = useState({ locations: null, error: null })
  useEffect(() => {
    let active = true
    const geo = loadGeo().catch(() => null)
    loadOrgUnits()
      .then(async tree => {
        const g = await geo
        const types = g ? new Map(g[2].features.map(f => [tight(f.properties.name), f.properties.type || ''])) : null
        const locations = regionLocations(tree, region, types)
        if (!locations) throw new Error(`No DHIMS2 districts found for region "${region}".`)
        return locations
      })
      .catch(async err => {
        const g = await geo
        if (g && sameRegion(g[0].metadata?.region, region)) return buildLocations(g)
        throw err
      })
      .then(locations => active && setState({ locations, error: null }))
      .catch(err => active && setState({ locations: null, error: err.message }))
    return () => { active = false }
  }, [region])
  return state
}
