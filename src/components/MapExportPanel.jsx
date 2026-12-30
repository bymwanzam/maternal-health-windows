import { HIco } from './ui.jsx'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { BASEMAPS, labelPoint } from '../lib/geo.js'
import { NO_DATA, exportPdf, exportPng, quantileClasses, renderMap } from '../lib/mapExport.js'
import { HEAT_STOPS, fmtDensity, heatCss } from '../lib/density.js'

const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/** Wraps a name onto short lines: breaks at spaces and after "/" (e.g. "Aniisi/ Kukparigu"). */
export function wrapName(name, max = 12) {
  const tokens = name.replace(/\//g, '/ ').split(/\s+/).filter(Boolean)
  const lines = []
  tokens.forEach(t => {
    const last = lines[lines.length - 1]
    if (last && (last + (last.endsWith('/') ? '' : ' ') + t).length <= max) lines[lines.length - 1] = last + (last.endsWith('/') ? '' : ' ') + t
    else lines.push(t)
  })
  return lines.slice(0, 3)
}

const LIMITS = { all: Infinity, 20: 20, 10: 10, none: 0 }

/** Builds the export spec from the current Map report state. */
function buildSpec({ index, agg, metric, mode, district, sub, settings, options, density }) {
  const isDrill = mode === 'drill'
  const dist = district ? index.byCode[district] : null
  const shaded = mode === 'district' ? index.districts : mode === 'subdistrict' ? index.subdistricts : dist.members
  const levelWord = mode === 'district' ? 'district' : 'sub-district'
  const areaName = isDrill ? (sub ? `${index.byCode[sub].name} sub-district, ${dist.name}` : `${dist.name} District`) : `${index.region} Region`
  const fmt = metric.label.startsWith('%') ? v => `${Math.round(v)}%` : v => `${Math.round(v)}`

  const rows = shaded.map(a => {
    const stats = agg.byArea[a.code]
    const noData = metric.needsData && !stats.women
    return { a, stats, noData, value: noData ? null : metric.value(stats, a) }
  })
  const { classes, classify } = quantileClasses(rows.map(r => r.value), fmt)
  const areas = density
    // Density view: draw every sub-district in the view with a faint edge; the heat layer carries the colour
    ? (isDrill ? (sub ? [index.byCode[sub]] : dist.members) : index.subdistricts).map(s => ({
      geometries: [s.feature.geometry], color: 'rgba(255,255,255,0.10)', edge: 1.1, edgeColor: 'rgba(60,80,70,0.55)',
    }))
    : rows.map(({ a, noData, value }) => {
      const geometries = a.level === 'district' ? a.members.map(s => s.feature.geometry) : [a.feature.geometry]
      return {
        geometries,
        color: noData ? NO_DATA : classify(value)?.color || NO_DATA,
        edge: a.level === 'district' ? 0 : 1.4,
      }
    })
  const outlines = (isDrill ? [dist] : index.districts).map(d => d.outline.geometry)

  // Labels: district names for whole-region maps (never all 101 sub-districts), sub-district names
  // only when zoomed into one district. The renderer drops labels that collide or do not fit.
  // Sub-districts with high-risk women always get a call-out (wrapped name + count), most high-risk first.
  const subPool = isDrill ? (sub ? [index.byCode[sub]] : dist.members) : index.subdistricts
  const highSubs = subPool.filter(s => agg.byArea[s.code]?.high > 0)
    .sort((p, q) => agg.byArea[q.code].high - agg.byArea[p.code].high || agg.byArea[q.code].pctHigh - agg.byArea[p.code].pctHigh)
  const callouts = highSubs.slice(0, LIMITS[options.callouts]).map(s => {
    const st = agg.byArea[s.code]
    return { lines: wrapName(s.name), count: `${st.high} high-risk`, at: labelPoint([s.feature.geometry]), priority: st.high * 1000 + st.pctHigh }
  })
  const calloutCodes = new Set(highSubs.slice(0, LIMITS[options.callouts]).map(s => s.code))

  // Plain names: districts on whole-region maps; in a drill-down, the sub-districts without a call-out.
  const labelAreas = isDrill ? (sub ? [] : dist.members.filter(s => !calloutCodes.has(s.code))) : index.districts
  const labels = !options.labels ? [] : labelAreas.map(a => {
    const geometries = a.level === 'district' ? a.members.map(s => s.feature.geometry) : [a.feature.geometry]
    return {
      text: a.name.replace(/ Municipal$/, ''),
      at: labelPoint(geometries),
      geometries,
      size: isDrill ? 22 : 23,
      weight: isDrill ? 600 : 800,
      color: isDrill ? '#333' : '#111',
    }
  })

  const colors = settings.riskColors
  const points = []
  if (options.facilities) {
    index.facilities.forEach(f => {
      const a = agg.byFacility[f.id]
      const hub = f.emonc === 'Comprehensive'
      if (isDrill && f.districtCode !== district) return
      if (sub && f.subdistrictCode !== sub) return
      if (!a?.women && !hub) return
      points.push({
        lat: f.lat, lng: f.lng,
        color: !a?.women ? '#e6b726' : a.high ? colors.high.main : a.moderate ? colors.moderate.main : colors.normal.main,
        radius: a?.women ? Math.min(16, 5 + Math.sqrt(a.women) * 2) : 7,
        ring: hub ? '#7a5a07' : null,
      })
    })
  }

  const legendItems = density ? [] : classes.map(c => ({ color: c.color, label: c.label }))
  if (!density && rows.some(r => r.noData)) legendItems.push({ color: NO_DATA, label: 'No women on record' })
  if (callouts.length) legendItems.push({ color: '#ffffff', ring: colors.high.main, label: 'Sub-district with high-risk women' })
  if (options.facilities) {
    legendItems.push({ color: colors.high.main, label: 'Facility with high-risk women' })
    legendItems.push({ color: colors.moderate.main, label: 'Facility, moderate risk only' })
    legendItems.push({ color: colors.normal.main, label: 'Facility, normal risk only' })
    legendItems.push({ color: '#e6b726', ring: '#7a5a07', label: 'Comprehensive EmONC' })
  }
  const month = new Date().toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
  const b = BASEMAPS[options.basemap]
  return {
    // PNG: 2:1 picture. PDF: shaped to fill an A4 landscape page (277 × 190 mm printable area).
    width: 2400, height: options.format === 'pdf' ? 1646 : 1200,
    areas, outlines, points, labels, callouts, calloutColor: colors.high.main, highSubCount: highSubs.length,
    raster: density ? { canvas: density.canvas, bounds: density.bounds } : null,
    outlineColor: density ? 'rgba(20,40,32,0.85)' : undefined,
    legendGradient: density ? {
      stops: HEAT_STOPS.slice(1).map(([t]) => [Math.sqrt(t), heatCss(t)]),
      minLabel: '0',
      maxLabel: `${fmtDensity(density.max)} per km²`,
      note: density.peakFacility ? `Peak near ${density.peakFacility.name}` : '',
    } : null,
    tileUrl: b?.url, maxZoom: b?.maxZoom,
    title: options.title,
    subtitle: (() => {
      const t = sub ? agg.byArea[sub] : dist ? agg.byArea[dist.code] : agg.region
      return `${t.women} ${t.women === 1 ? 'woman' : 'women'} on record · ${t.high} high risk (${t.pctHigh}%) · ${new Date().toLocaleDateString('en-GB')}`
    })(),
    legendTitle: density ? `${isDrill ? dist.name : index.region}: case density` : `${isDrill ? dist.name : index.region}: maternal risk by ${levelWord}`,
    legendSubtitle: density ? `${density.caseLabel} per km² · σ = ${density.sigmaM} m` : `${metric.label}, ${month}`,
    legendItems,
    attribution: `${options.basemap === 'streets' ? '© OpenStreetMap contributors' : options.basemap === 'none' ? '' : '© Esri, OpenStreetMap contributors'} · Maternal Health Risk Alert (GHS)`.replace(/^ · /, ''),
    filename: density ? `case-density-${slug(areaName)}-sigma-${density.sigmaM}m` : `maternal-risk-${slug(areaName)}-${slug(metric.label)}`,
    footer: density
      ? `Gaussian kernel density, σ = ${density.sigmaM} m, cases located at their health facility. Boundaries: DHIMS2 sub-districts · Facilities: Upper East facility list.`
      : `Boundaries: DHIMS2 sub-districts · Facilities: Upper East facility list · Classes are quantiles of ${metric.label.toLowerCase()} by ${levelWord}.`,
  }
}

export default function MapExportPanel({ index, agg, metric, mode, district, sub, settings, density, onClose }) {
  const dist = district ? index.byCode[district] : null
  const place = dist ? (sub ? `${index.byCode[sub].name}, ${dist.name}` : `${dist.name} District`) : `${index.region} Region`
  const defaultTitle = density ? `${density.caseLabel.replace(/ women.*$/, '')} Case Density (${place})` : `Maternal Health Risk (${place})`
  const [options, setOptions] = useState({ title: defaultTitle, format: 'png', basemap: 'streets', labels: true, facilities: false, callouts: 'all' })
  const [meta, setMeta] = useState(null)
  const [preview, setPreview] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const canvasRef = useRef(null)
  const set = (k, v) => setOptions(o => ({ ...o, [k]: v }))

  useEffect(() => { setOptions(o => ({ ...o, title: defaultTitle })) }, [defaultTitle])

  const spec = useMemo(() => buildSpec({ index, agg, metric, mode, district, sub, settings, options, density }), [index, agg, metric, mode, district, sub, settings, options, density])

  useEffect(() => {
    let active = true
    setBusy(true)
    const t = setTimeout(() => {
      renderMap(spec).then(canvas => {
        if (!active) return
        canvasRef.current = { canvas, spec }
        setMeta(canvas.meta || null)
        setPreview(canvas.toDataURL('image/jpeg', 0.8))
        setError(null)
      }).catch(err => active && setError(err.message)).finally(() => active && setBusy(false))
    }, 350)
    return () => { active = false; clearTimeout(t) }
  }, [spec])

  async function download() {
    try {
      setBusy(true)
      // Reuse the preview only if it was drawn for exactly these options (e.g. not before a format switch).
      const canvas = canvasRef.current?.spec === spec ? canvasRef.current.canvas : await renderMap(spec)
      if (options.format === 'pdf') await exportPdf(canvas, spec.filename, spec.footer)
      else await exportPng(canvas, spec.filename)
    } catch (err) {
      setError(err.message?.includes('tainted') ? 'The basemap blocked export. Choose another basemap or "No basemap".' : err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="card export-panel">
      <div className="card-head">
        <div><h2><HIco n="download" />Export map</h2><p>A print-ready map of the current view ({dist ? (sub ? 'sub-district' : 'district drill-down') : 'whole region'}, {density ? `case density, σ = ${density.sigmaM} m` : metric.label.toLowerCase()}).</p></div>
        <button className="btn small ghost" type="button" onClick={onClose} aria-label="Close export">✕</button>
      </div>
      <div className="export-body">
        <div className="export-preview">
          {preview ? <img src={preview} alt="Map export preview" /> : <div className="empty"><span className="spinner" /> Drawing map…</div>}
          {busy && preview && <span className="export-busy"><span className="spinner" /> Updating…</span>}
        </div>
        <div className="export-options">
          <div className="field">
            <label htmlFor="exp-title">Title</label>
            <input id="exp-title" value={options.title} onChange={e => set('title', e.target.value)} />
          </div>
          <div className="field">
            <label>Format</label>
            <div className="tabs" role="radiogroup" aria-label="Format" style={{ marginBottom: 0 }}>
              <button type="button" className={options.format === 'png' ? 'on' : ''} onClick={() => set('format', 'png')}>🖼 PNG picture</button>
              <button type="button" className={options.format === 'pdf' ? 'on' : ''} onClick={() => set('format', 'pdf')}>📄 PDF (A4)</button>
            </div>
          </div>
          <div className="field">
            <label htmlFor="exp-base">Basemap</label>
            <select id="exp-base" value={options.basemap} onChange={e => set('basemap', e.target.value)}>
              {Object.entries(BASEMAPS).map(([k, b]) => <option key={k} value={k}>{k === 'streets' ? 'OpenStreetMap' : b.label}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="exp-callouts">Name sub-districts with high-risk women</label>
            <select id="exp-callouts" value={options.callouts} onChange={e => set('callouts', e.target.value)}>
              <option value="all">All of them ({spec.highSubCount})</option>
              <option value="20">Top 20 by high-risk women</option>
              <option value="10">Top 10 by high-risk women</option>
              <option value="none">None</option>
            </select>
            {meta && meta.callouts > 0 && (
              <span className={meta.calloutsDrawn < meta.callouts ? 'err' : 'hint'}>
                {meta.calloutsDrawn === meta.callouts
                  ? `All ${meta.callouts} names fit on the map.`
                  : `${meta.calloutsDrawn} of ${meta.callouts} names fit; the rest had no room. Choose Top 20 / Top 10, or export one district.`}
              </span>
            )}
          </div>
          <div className="checks">
            <label className="check"><input type="checkbox" checked={options.labels} onChange={e => set('labels', e.target.checked)} /> {dist ? 'Sub-district names' : 'District names'}</label>
            <label className="check"><input type="checkbox" checked={options.facilities} onChange={e => set('facilities', e.target.checked)} /> Facility points</label>
          </div>
          {error && <div className="alert error">{error}</div>}
          <button className="btn primary" type="button" onClick={download} disabled={busy && !preview}>
            {busy && !preview ? <><span className="spinner" /> Preparing…</> : `⬇ Download ${options.format.toUpperCase()}`}
          </button>
          <p className="faint">Colours use 5 quantile classes (purple = lowest, yellow = highest). Change the metric, level or district on the map to export a different view.</p>
        </div>
      </div>
    </div>
  )
}
