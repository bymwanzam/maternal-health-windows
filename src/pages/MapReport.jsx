import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useData } from '../DataContext.jsx'
import { BASEMAPS, METRICS, aggregate, areaStory, buildIndex, labelPoint, scale } from '../lib/geo.js'
import { Avatar, Empty, PageHead, RiskBadge, fmtDate, HIco } from '../components/ui.jsx'

import { loadGeo } from '../lib/mapData.js'
import MapExportPanel from '../components/MapExportPanel.jsx'
import { CASE_TYPES, SIGMA_OPTIONS, HEAT_STOPS, boundsOf, densityCanvas, fmtDensity, heatCss, kde } from '../lib/density.js'

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const tick = v => (v ? '✅' : '—')
const shortName = n => n.replace(/ Municipal$/, '')

function facilityPopup(f, a) {
  return `<div class="map-pop">
    <b>${esc(f.name)}</b><div class="faint">${esc(f.type)} · ${esc(f.subdistrict)} sub-district · ${esc(f.district)}</div>
    ${a?.women ? `<div class="pop-risk"><span class="r-high">${a.high} high</span><span class="r-mod">${a.moderate} moderate</span><span class="r-norm">${a.normal} normal</span></div>` : '<div class="faint" style="margin:6px 0">No women on record here</div>'}
    <table><tr><td>Midwife</td><td>${tick(f.midwife)}</td><td>Deliveries</td><td>${tick(f.delivery)}</td></tr>
    <tr><td>EmONC</td><td>${esc(f.emonc)}</td><td>C-section</td><td>${tick(f.csection)}</td></tr>
    <tr><td>Labour bed</td><td>${tick(f.labourBed)}</td><td>Blood bank</td><td>${tick(f.bloodBank)}</td></tr></table>
  </div>`
}

export default function MapReport() {
  const { patients, settings } = useData()
  const [geo, setGeo] = useState(null)
  const [error, setError] = useState(null)
  const [metric, setMetric] = useState('pctHigh')
  const [level, setLevel] = useState('district') // whole-region shading: district | subdistrict
  const [district, setDistrict] = useState('')
  const [sub, setSub] = useState('')
  const [showFacilities, setShowFacilities] = useState('active')
  const [highlightEmonc, setHighlightEmonc] = useState(true)
  const [basemap, setBasemap] = useState('light')
  const [exportOpen, setExportOpen] = useState(false)
  const [view, setView] = useState('areas') // areas | density
  const [caseType, setCaseType] = useState('high')
  const [sigma, setSigma] = useState(500) // metres

  const mapEl = useRef(null)
  const mapRef = useRef(null)
  const layers = useRef({})

  useEffect(() => { loadGeo().then(setGeo).catch(e => setError(e.message)) }, [])

  const index = useMemo(() => (geo ? buildIndex(geo[0], geo[1], geo[2]) : null), [geo])
  const agg = useMemo(() => (index ? aggregate(index, patients) : null), [index, patients])
  const focus = sub || district
  const story = useMemo(() => (index && focus ? areaStory(index, agg, focus) : null), [index, agg, focus])
  const hasData = agg?.region.women > 0
  const m = METRICS[!hasData && METRICS[metric].needsData ? 'facilities' : metric]

  // What is shaded: whole-region districts, whole-region sub-districts, or the selected district's sub-districts
  const mode = district ? 'drill' : level
  const shaded = useMemo(() => {
    if (!index) return []
    if (mode === 'district') return index.districts
    if (mode === 'subdistrict') return index.subdistricts
    return index.byCode[district].members
  }, [index, mode, district])
  const sc = useMemo(() => (index ? scale(shaded.map(a => m.value(agg.byArea[a.code], a)), m.palette) : null), [index, agg, shaded, m])

  // Case density (Gaussian kernel) for the area in view; cases sit at their facility's location
  const density = useMemo(() => {
    if (view !== 'density' || !index) return null
    const geoms = sub ? [index.byCode[sub].feature.geometry]
      : district ? index.byCode[district].members.map(s => s.feature.geometry)
        : index.subdistricts.map(s => s.feature.geometry)
    const count = CASE_TYPES[caseType].count
    const points = index.facilities
      .filter(f => (!district || f.districtCode === district) && (!sub || f.subdistrictCode === sub))
      .map(f => ({ lat: f.lat, lng: f.lng, w: agg.byFacility[f.id] ? count(agg.byFacility[f.id]) : 0, f }))
      .filter(p => p.w > 0)
    const result = kde(points, boundsOf(geoms, sigma), sigma)
    const near = points.reduce((best, p) => {
      const d = (p.lat - result.peak.lat) ** 2 + (p.lng - result.peak.lng) ** 2
      return !best || d < best.d ? { d, f: p.f } : best
    }, null)
    const pool = sub ? agg.byArea[sub] : district ? agg.byArea[district] : agg.region
    const inType = p => (caseType === 'high' ? p.assessment.level === 'high' : caseType === 'atRisk' ? p.assessment.level !== 'normal' : true)
    const withoutFacility = pool.patients.filter(p => !p.mapFacility && inType(p)).length
    return {
      ...result,
      canvas: densityCanvas(result, geoms),
      peakFacility: near?.f || null,
      caseLabel: CASE_TYPES[caseType].label,
      withoutFacility,
      facilitiesWithCases: points.length,
    }
  }, [view, index, agg, district, sub, caseType, sigma])

  const selectDistrict = code => { setDistrict(code); setSub('') }
  const selectSub = s => { setDistrict(s.districtCode); setSub(s.code) }

  // Create the map once
  useEffect(() => {
    if (!index || mapRef.current) return undefined
    const map = L.map(mapEl.current, { zoomSnap: 0.25, scrollWheelZoom: true })
    mapRef.current = map
    // panes: area fills (400) < density heat (410) < district borders (415) < facility points (420)
    map.createPane('density').style.zIndex = 410
    map.getPane('density').style.pointerEvents = 'none'
    map.createPane('borders').style.zIndex = 415
    map.createPane('points').style.zIndex = 420
    layers.current.fill = L.layerGroup().addTo(map)
    layers.current.borders = L.layerGroup().addTo(map)
    layers.current.facilities = L.layerGroup().addTo(map)
    layers.current.labels = L.layerGroup().addTo(map)
    map.fitBounds(L.geoJSON(geo[1]).getBounds(), { padding: [10, 10] })
    return () => { map.remove(); mapRef.current = null }
  }, [index, geo])

  // Basemap
  useEffect(() => {
    const map = mapRef.current
    if (!map) return undefined
    const b = BASEMAPS[basemap]
    if (!b.url) return undefined
    const tiles = L.tileLayer(b.url, { maxZoom: b.maxZoom, attribution: b.attribution }).addTo(map)
    tiles.bringToBack()
    return () => { map.removeLayer(tiles) }
  }, [basemap, index])

  // Area fills, borders and labels
  useEffect(() => {
    const map = mapRef.current
    if (!map || !index) return
    const { fill, borders, labels } = layers.current
    fill.clearLayers(); borders.clearLayers(); labels.clearLayers()
    const tip = (title, a, area) => `<b>${esc(title)}</b><br>${esc(m.label)}: <b>${m.fmt(m.value(a, area))}</b>` +
      `${a.women ? `<br>${a.women} women · ${a.high} high · ${a.moderate} moderate` : ''}<br><span class="faint">${area.facilities} facilities</span>`

    index.subdistricts.forEach(s => {
      const d = index.byCode[s.districtCode]
      let color, opacity = 0.78, onClick, title, a, area
      if (mode === 'district') {
        area = d; a = agg.byArea[d.code]; color = sc.colorFor(m.value(a, d)); onClick = () => selectDistrict(d.code); title = d.name
      } else if (mode === 'subdistrict' || s.districtCode === district) {
        area = s; a = agg.byArea[s.code]; color = sc.colorFor(m.value(a, s)); title = `${s.name} sub-district · ${d.name}`
        onClick = () => selectSub(s)
        if (mode === 'drill' && sub && s.code !== sub) opacity = 0.5
      } else {
        area = d; a = agg.byArea[d.code]; color = '#dfe8e3'; opacity = 0.45; onClick = () => selectDistrict(d.code); title = d.name
      }
      const showSubEdges = mode !== 'district'
      if (view === 'density') { color = '#ffffff'; opacity = 0.06 } // let the heat layer speak
      const layer = L.geoJSON(s.feature, {
        style: view === 'density'
          ? { fillColor: color, fillOpacity: opacity, color: s.code === sub ? '#0a3529' : '#55675f', weight: s.code === sub ? 3 : 0.8, opacity: 0.55 }
          : {
            fillColor: color, fillOpacity: opacity,
            color: s.code === sub ? '#0a3529' : '#ffffff', weight: s.code === sub ? 3 : showSubEdges ? 1 : 0.4, opacity: showSubEdges || s.code === sub ? 0.95 : 0.35,
          },
      })
      layer.on('click', onClick)
      layer.on('mouseover', e => e.target.setStyle({ fillOpacity: Math.min(1, opacity + 0.15) }))
      layer.on('mouseout', e => e.target.setStyle({ fillOpacity: opacity }))
      layer.bindTooltip(tip(title, a, area), { sticky: true, className: 'map-tip' })
      fill.addLayer(layer)
    })

    index.districts.forEach(d => {
      const isSel = d.code === district
      borders.addLayer(L.geoJSON(d.outline, { pane: 'borders', interactive: false, style: { color: '#0a3529', weight: isSel ? 3.5 : 1.8, opacity: isSel ? 1 : 0.75 } }))
    })

    const label = (latlng, text, cls = '') => L.marker(latlng, { interactive: false, icon: L.divIcon({ className: `district-label ${cls}`, html: `<span>${esc(text)}</span>`, iconSize: null }) })
    if (mode === 'drill') {
      index.byCode[district].members.forEach(s => {
        const p = labelPoint([s.feature.geometry])
        if (p) labels.addLayer(label(p, s.name, 'sub'))
      })
    } else {
      index.districts.forEach(d => {
        const p = labelPoint(d.members.map(s => s.feature.geometry))
        if (p) labels.addLayer(label(p, shortName(d.name)))
      })
    }
  }, [index, agg, sc, m, mode, district, sub, view])

  // Facilities
  useEffect(() => {
    const map = mapRef.current
    if (!map || !index) return
    const group = layers.current.facilities
    group.clearLayers()
    if (showFacilities === 'none') return
    const colors = settings.riskColors
    index.facilities.forEach(f => {
      const a = agg.byFacility[f.id]
      const hub = highlightEmonc && f.emonc === 'Comprehensive'
      if (showFacilities === 'active' && !a?.women && !hub) return
      if (district && f.districtCode !== district && !hub) return
      if (sub && f.subdistrictCode !== sub && !hub) return
      const fill = !a?.women ? '#94a3a0' : a.high ? colors.high.main : a.moderate ? colors.moderate.main : colors.normal.main
      // In density view facilities become small dark dots so the heat layer stays readable
      const dot = view === 'density'
      const marker = L.circleMarker([f.lat, f.lng], {
        pane: 'points',
        radius: dot ? (hub ? 5 : 2.5) : a?.women ? Math.min(18, 4 + Math.sqrt(a.women) * 2.2) : hub ? 6 : 3.5,
        fillColor: dot ? (hub ? '#e6b726' : '#1f2a26') : hub && !a?.women ? '#e6b726' : fill, fillOpacity: dot ? 0.85 : 0.9,
        color: hub ? '#7a5a07' : '#ffffff', weight: hub ? (dot ? 2 : 2.5) : dot ? 0.6 : 1,
      })
      marker.bindPopup(facilityPopup(f, a), { maxWidth: 300 })
      group.addLayer(marker)
    })
  }, [index, agg, showFacilities, highlightEmonc, district, sub, settings, view])

  // Density heat overlay
  useEffect(() => {
    const map = mapRef.current
    if (!map || !density) return undefined
    let overlay = null, url = null, cancelled = false
    density.canvas.toBlob(blob => {
      if (cancelled || !blob) return
      url = URL.createObjectURL(blob)
      const b = density.bounds
      overlay = L.imageOverlay(url, [[b.south, b.west], [b.north, b.east]], { pane: 'density', interactive: false }).addTo(map)
    })
    return () => { cancelled = true; if (overlay) map.removeLayer(overlay); if (url) URL.revokeObjectURL(url) }
  }, [density])

  // Zoom to the focus area
  useEffect(() => {
    const map = mapRef.current
    if (!map || !index) return
    const target = sub ? index.byCode[sub].feature
      : district ? { type: 'FeatureCollection', features: index.byCode[district].members.map(s => s.feature) }
        : geo[1]
    map.flyToBounds(L.geoJSON(target).getBounds(), { padding: [20, 20], duration: 0.6 })
  }, [district, sub, index, geo])

  if (error) return <><PageHead title="Map report" icon="map" /><div className="alert error">{error}. Run <code>npm run build-map-data</code> to create the map files.</div></>

  const ranking = index ? (level === 'district' ? index.districts : index.subdistricts)
    .map(x => ({ x, a: agg.byArea[x.code] }))
    .sort((p, q) => q.a.high - p.a.high || q.a.pctHigh - p.a.pctHigh || q.x.facilities - p.x.facilities) : []
  const distObj = district && index ? index.byCode[district] : null

  return (
    <>
      <PageHead title="Map report" icon="map" sub={index ? `${index.region} Region · ${index.districts.length} districts · ${index.subdistricts.length} sub-districts · ${index.facilities.length} health facilities` : 'Loading…'}>
        <select aria-label="District" value={district} onChange={e => selectDistrict(e.target.value)} style={{ width: 'auto' }}>
          <option value="">🌍 Whole region</option>
          {index?.districts.map(d => <option key={d.code} value={d.code}>{d.name}</option>)}
        </select>
        {distObj && (
          <select aria-label="Sub-district" value={sub} onChange={e => setSub(e.target.value)} style={{ width: 'auto' }}>
            <option value="">All sub-districts</option>
            {distObj.members.map(s => <option key={s.code} value={s.code}>{s.name}</option>)}
          </select>
        )}
        <button className="btn primary" type="button" onClick={() => setExportOpen(o => !o)} disabled={!index}>⬇ Export map</button>
        <button className="btn" type="button" onClick={() => window.print()}>🖨 Print report</button>
      </PageHead>

      {exportOpen && index && (
        <MapExportPanel index={index} agg={agg} metric={m} mode={mode} district={district} sub={sub} settings={settings} density={density} onClose={() => setExportOpen(false)} />
      )}

      {agg && !hasData && (
        <div className="alert info" style={{ marginBottom: 14 }}>
          No women are on record for {index.region} facilities yet, so the map shows facilities only. Add data with a facility, sub-district or district name from the region.
        </div>
      )}
      {agg?.unplaced.length > 0 && hasData && (
        <div className="alert warn" style={{ marginBottom: 14 }}>
          {agg.unplaced.length} of {patients.length} women could not be placed on the map because their facility, sub-district or district is not in the {index.region} files.
        </div>
      )}

      <div className="map-layout">
        <div className="card map-card">
          <div className="view-switch">
            <div className="tabs" role="tablist" aria-label="Map view" style={{ marginBottom: 0 }}>
              <button type="button" className={view === 'areas' ? 'on' : ''} onClick={() => setView('areas')}>🗺️ Area shading</button>
              <button type="button" className={view === 'density' ? 'on' : ''} onClick={() => setView('density')} disabled={!hasData}>🔥 Case density</button>
            </div>
            {view === 'density' && (
              <div className="actions density-controls">
                <label className="faint" htmlFor="case-type">Cases</label>
                <select id="case-type" value={caseType} onChange={e => setCaseType(e.target.value)} style={{ width: 'auto' }}>
                  {Object.entries(CASE_TYPES).map(([k, c]) => <option key={k} value={k}>{c.label}</option>)}
                </select>
                <label className="faint" htmlFor="sigma">Sigma (σ)</label>
                <select id="sigma" value={sigma} onChange={e => setSigma(Number(e.target.value))} style={{ width: 'auto' }}>
                  {SIGMA_OPTIONS.map(v => <option key={v} value={v}>{v} m</option>)}
                </select>
              </div>
            )}
          </div>
          <div className="map-controls">
            {view === 'areas' ? (
              <div className="tabs" role="tablist" aria-label="Map colour">
                {Object.entries(METRICS).map(([k, x]) => (
                  <button key={k} type="button" className={m === x ? 'on' : ''} disabled={x.needsData && !hasData} onClick={() => setMetric(k)}>{x.label}</button>
                ))}
              </div>
            ) : <span className="faint">Cases per km² · Gaussian kernel, σ = {sigma} m · cases are placed at their facility{!district && sigma < 800 ? ' · tip: pick a district, or use σ 800–1000 m for the whole region' : ''}</span>}
            <div className="actions">
              {!district && view === 'areas' && (
                <div className="tabs" role="tablist" aria-label="Map level" style={{ marginBottom: 0 }}>
                  <button type="button" className={level === 'district' ? 'on' : ''} onClick={() => setLevel('district')}>Districts</button>
                  <button type="button" className={level === 'subdistrict' ? 'on' : ''} onClick={() => setLevel('subdistrict')}>Sub-districts</button>
                </div>
              )}
              <select aria-label="Facilities shown" value={showFacilities} onChange={e => setShowFacilities(e.target.value)} style={{ width: 'auto' }}>
                <option value="active">📍 Facilities with women</option>
                <option value="all">📍 All facilities</option>
                <option value="none">Hide facilities</option>
              </select>
              <select aria-label="Basemap" value={basemap} onChange={e => setBasemap(e.target.value)} style={{ width: 'auto' }}>
                {Object.entries(BASEMAPS).map(([k, b]) => <option key={k} value={k}>🗺️ {b.label}</option>)}
              </select>
              <label className="check"><input type="checkbox" checked={highlightEmonc} onChange={e => setHighlightEmonc(e.target.checked)} /> Comprehensive EmONC</label>
            </div>
          </div>
          {distObj && (
            <div className="crumbs">
              <button type="button" onClick={() => selectDistrict('')}>🌍 {index.region}</button><span>›</span>
              <button type="button" onClick={() => setSub('')} className={!sub ? 'on' : ''}>{distObj.name}</button>
              {sub && <><span>›</span><b>{index.byCode[sub].name}</b></>}
              <span className="faint" style={{ marginLeft: 'auto' }}>Click a sub-district to read its story</span>
            </div>
          )}
          <div ref={mapEl} className="map" role="region" aria-label="Map of districts, sub-districts and facilities">
            {!index && <div className="empty"><span className="spinner" /> Loading map…</div>}
          </div>
          {density && (
            <div className="legend density-legend">
              <span className="faint">{density.caseLabel} per km² (σ = {sigma} m)</span>
              <span className="heat-bar" style={{ background: `linear-gradient(90deg, ${HEAT_STOPS.slice(1).map(([t]) => `${heatCss(t)} ${Math.round(Math.sqrt(t) * 100)}%`).join(', ')})` }} />
              <span className="faint">0 – {fmtDensity(density.max)}</span>
              <span className="legend-dots">
                {density.peakFacility
                  ? <>Peak <b>&nbsp;{fmtDensity(density.max)}/km²&nbsp;</b> near {density.peakFacility.name}</>
                  : 'No cases in this area'}
                {density.withoutFacility > 0 && <> · {density.withoutFacility} without a facility location not shown</>}
              </span>
            </div>
          )}
          {sc && view === 'areas' && (
            <div className="legend">
              <span className="faint">{m.label} by {mode === 'district' ? 'district' : 'sub-district'}</span>
              <span className="legend-scale">
                {m.palette.map((c, i) => <span key={c} style={{ background: c }} title={`up to ${m.fmt(sc.breaks[i])}`} />)}
              </span>
              <span className="faint">0 – {m.fmt(sc.max)}</span>
              <span className="legend-dots">
                <i style={{ background: settings.riskColors.high.main }} />has high-risk women
                <i style={{ background: settings.riskColors.moderate.main }} />moderate only
                <i style={{ background: settings.riskColors.normal.main }} />normal
                {highlightEmonc && <><i style={{ background: '#e6b726', boxShadow: '0 0 0 2px #7a5a07' }} />CEmONC</>}
              </span>
            </div>
          )}
        </div>

        <aside className="card story">
          {!story ? (
            <>
              <div className="card-head"><h2><HIco n="book" />{index?.region || 'Region'} at a glance</h2></div>
              {agg && (
                <>
                  <div className="story-kpis">
                    <div><b>{agg.region.women}</b><span>women placed</span></div>
                    <div className="hi"><b>{agg.region.high}</b><span>high risk</span></div>
                    <div className="mo"><b>{agg.region.moderate}</b><span>moderate</span></div>
                  </div>
                  <p className="muted" style={{ margin: '12px 0' }}>Click a {level === 'district' ? 'district' : 'sub-district'} on the map, or pick one below, to read its story.</p>
                  <ul className="list-plain">
                    {ranking.slice(0, level === 'district' ? 20 : 25).map(({ x, a }) => (
                      <li key={x.code}>
                        <button type="button" className="rank-row" onClick={() => (x.level === 'district' ? selectDistrict(x.code) : selectSub(x))}>
                          <span className="swatch" style={{ background: sc.colorFor(m.value(a, x)) }} />
                          <span className="grow">{x.name}{x.level === 'subdistrict' && <span className="faint"> · {shortName(x.district)}</span>}</span>
                          {a.women ? <span className="faint">{a.high} high · {a.pctHigh}%</span> : <span className="faint">{x.facilities} facilities</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </>
          ) : (
            <>
              <div className="card-head">
                <div>
                  <h2><HIco n="pin" />{story.title}</h2>
                  <p>{story.parent ? `${story.parent.name} · ` : `${story.area.subdistricts} sub-districts · `}{story.readiness.total} facilities</p>
                </div>
                <button className="btn small" type="button" onClick={() => (sub ? setSub('') : selectDistrict(''))}>← {sub ? 'District' : 'Region'}</button>
              </div>
              <div className="story-kpis">
                <div><b>{story.agg.women}</b><span>women</span></div>
                <div className="hi"><b>{story.agg.high}</b><span>high risk</span></div>
                <div className="mo"><b>{story.agg.moderate}</b><span>moderate</span></div>
              </div>
              <div className="story-text">{story.story.map((s, i) => <p key={i}>{s}</p>)}</div>
              {story.subRows.length > 0 && (
                <>
                  <div className="section-title">Sub-districts</div>
                  <ul className="list-plain">
                    {story.subRows.map(s => (
                      <li key={s.code}>
                        <button type="button" className="rank-row" onClick={() => selectSub(s)}>
                          <span className="swatch" style={{ background: sc.colorFor(m.value(s, s)) }} />
                          <span className="grow">{s.name}</span>
                          <span className="faint">{s.women ? `${s.high} high · ${s.pctHigh}%` : `${s.facilities} facilities`}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {story.factors.length > 0 && (
                <>
                  <div className="section-title">Risk factors</div>
                  <ul className="list-plain">
                    {story.factors.map(f => (
                      <li key={f.id} className="factor">
                        <span className="label">{f.label}</span>
                        <span className="meter" aria-hidden><i style={{ width: `${(f.count / story.factors[0].count) * 100}%` }} /></span>
                        <b className="num" style={{ minWidth: 24, textAlign: 'right' }}>{f.count}</b>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <div className="section-title">Facility readiness</div>
              <div className="readiness">
                {[['🩺', 'Midwife', story.readiness.midwife], ['🛏️', 'Deliveries', story.readiness.delivery], ['🚑', 'Basic EmONC', story.readiness.basic],
                  ['🏥', 'Comprehensive EmONC', story.readiness.comprehensive], ['✂️', 'C-section', story.readiness.csection], ['🩸', 'Blood bank', story.readiness.bloodBank]]
                  .map(([icon, label, n]) => (
                    <div key={label}><span aria-hidden>{icon}</span><b>{n}</b><span>{label}</span></div>
                  ))}
              </div>
              {story.actions.length > 0 && (
                <>
                  <div className="section-title">What to do</div>
                  <ul className="actions-list">{story.actions.map((a, i) => <li key={i}>{a}</li>)}</ul>
                </>
              )}
            </>
          )}
        </aside>
      </div>

      {story && (
        <div className="grid grid-2" style={{ marginTop: 16 }}>
          <div className="card">
            <div className="card-head"><div><h2><HIco n="alert" tone="high" />High-risk women in {story.title}</h2><p>Highest scores first</p></div></div>
            {story.highRisk.length ? (
              <ul className="list-plain">
                {story.highRisk.slice(0, 15).map(p => (
                  <li key={p.id}>
                    <Link className="list-row" to={`/patients/${p.id}`}>
                      <Avatar name={p.name} level="high" />
                      <span className="grow"><b>{p.name}</b><span className="faint">{p.mapFacility?.name || p.facility || p.village || '—'} · {p.assessment.rules.slice(0, 2).map(r => r.message.split(' — ')[0]).join(', ')}</span></span>
                      <RiskBadge level="high" score={p.assessment.score} />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : <Empty icon="heart" title="No high-risk women">None recorded here.</Empty>}
            {story.highRisk.length > 15 && <p className="faint" style={{ marginTop: 8 }}>+{story.highRisk.length - 15} more — see <Link to="/alerts">Risk alerts</Link>.</p>}
          </div>
          <div className="card">
            <div className="card-head"><div><h2><HIco n="building" />Facilities</h2><p>Sorted by number of high-risk women</p></div></div>
            <div className="table-wrap" style={{ maxHeight: 460, overflowY: 'auto' }}>
              <table>
                <thead><tr><th>Facility</th><th className="num">Women</th><th className="num">High</th><th>Midwife</th><th>EmONC</th></tr></thead>
                <tbody>
                  {story.facilityRows.map(f => (
                    <tr key={f.id}>
                      <td><b>{f.name}</b><div className="faint">{f.type} · {f.subdistrict}</div></td>
                      <td className="num">{f.women || '—'}</td>
                      <td className="num" style={{ color: f.high ? 'var(--high)' : undefined, fontWeight: f.high ? 700 : 400 }}>{f.high || '—'}</td>
                      <td>{f.midwife ? '✅' : '—'}</td>
                      <td>{f.emonc === 'None' ? '—' : f.emonc}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
      <p className="faint" style={{ marginTop: 14 }}>
        Boundaries: {geo?.[1]?.metadata?.source || 'GHS_Suddistricts.geojson'} (DHIMS2 sub-districts; district borders derived from them) · Facilities: {geo?.[2]?.metadata?.source || 'UER_facilities.csv'} ·
        Generated {fmtDate(new Date().toISOString())}. Distances are straight-line estimates.
      </p>
    </>
  )
}
