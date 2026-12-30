import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useData } from '../DataContext.jsx'
import { PageHead } from '../components/ui.jsx'
import { CONFIG, bookingMonths, buildReport, monthName, monthShort, prettyDate, shiftMonth } from '../lib/reportEngine.js'
import { saveBlob } from '../lib/platform.js'
import '../report.css'

const fmt = v => (v == null ? '–' : v)
const today = () => new Date().toISOString().slice(0, 10)
const STATUS_WORD = { green: 'On track', amber: 'Watch', red: 'Act now', none: 'No data' }

function niceMax(v) {
  if (v <= 0) return 10
  const p = 10 ** Math.floor(Math.log10(v)), n = v / p
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p
}

// ── Charts (inline SVG strings; contain only numbers and month names) ──
function stackedColumns(trend) {
  const W = 340, H = 158, L = 30, Rr = 6, T = 14, B = 22, iw = W - L - Rr, ih = H - T - B
  const max = niceMax(Math.max(1, ...trend.map(t => t.n)))
  const step = iw / trend.length, bw = step * 0.58
  const y = v => T + ih - (v / max) * ih
  let s = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Bookings by risk level per month">`
  ;[0, max / 2, max].forEach(v => {
    s += `<line x1="${L}" x2="${W - Rr}" y1="${y(v)}" y2="${y(v)}" stroke="#dbe4df" stroke-width="1"/>`
    s += `<text x="${L - 6}" y="${y(v) + 3.5}" text-anchor="end" font-size="10" fill="#8a9a92">${v}</text>`
  })
  trend.forEach((t, i) => {
    const x = L + step * i + (step - bw) / 2
    let base = 0
    ;[['low', '#2f8a62'], ['moderate', '#b9770e'], ['high', '#c0392b']].forEach(([k, col]) => {
      const v = t[k]
      if (!v) return
      s += `<rect x="${x}" y="${y(base + v)}" width="${bw}" height="${y(base) - y(base + v)}" fill="${col}"/>`
      base += v
    })
    const last = i === trend.length - 1
    if (t.n) s += `<text x="${x + bw / 2}" y="${y(t.n) - 4}" text-anchor="middle" font-size="10" font-weight="${last ? 700 : 500}" fill="#5a6b63">${t.n}</text>`
    s += `<text x="${x + bw / 2}" y="${H - 6}" text-anchor="middle" font-size="10.5" font-weight="${last ? 700 : 400}" fill="${last ? '#13241d' : '#5a6b63'}">${monthShort(t.month)}</text>`
  })
  return s + '</svg>'
}

function trendLines(trend, target) {
  const W = 340, H = 158, L = 34, Rr = 10, T = 10, B = 22, iw = W - L - Rr, ih = H - T - B
  const series = [
    { key: 'highPct', col: '#c0392b' },
    { key: 'malariaPct', col: '#5847b5' },
    { key: 'earlyPct', col: '#2f8a62' },
    { key: 'anaemiaPct', col: '#b9770e' },
  ]
  const vals = trend.flatMap(t => series.map(se => t[se.key])).filter(v => v != null).concat([target])
  const max = Math.min(100, niceMax(Math.max(...vals)))
  const x = i => L + (iw / (trend.length - 1)) * i
  const y = v => T + ih - (v / max) * ih
  let s = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Six-month trend of key indicators">`
  for (let v = 0; v <= max + 0.001; v += max / 4) {
    s += `<line x1="${L}" x2="${W - Rr}" y1="${y(v)}" y2="${y(v)}" stroke="#dbe4df" stroke-width="1"/>`
    s += `<text x="${L - 6}" y="${y(v) + 3.5}" text-anchor="end" font-size="10" fill="#8a9a92">${Math.round(v)}%</text>`
  }
  s += `<line x1="${L}" x2="${W - Rr}" y1="${y(target)}" y2="${y(target)}" stroke="#2f8a62" stroke-dasharray="4 3" stroke-width="1.2"/>`
  s += `<text x="${W - Rr}" y="${y(target) - 4}" text-anchor="end" font-size="9.5" fill="#2f8a62">target ${target}%</text>`
  series.forEach(se => {
    const pts = trend.map((t, i) => (t[se.key] == null ? null : [x(i), y(t[se.key])])).filter(Boolean)
    if (pts.length > 1) s += `<polyline points="${pts.map(p => p.join(',')).join(' ')}" fill="none" stroke="${se.col}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>`
    pts.forEach((p, i) => {
      const last = i === pts.length - 1
      s += `<circle cx="${p[0]}" cy="${p[1]}" r="${last ? 3.8 : 2.3}" fill="${last ? se.col : '#fff'}" stroke="${se.col}" stroke-width="1.6"/>`
    })
  })
  trend.forEach((t, i) => {
    const last = i === trend.length - 1
    s += `<text x="${x(i)}" y="${H - 6}" text-anchor="middle" font-size="10.5" font-weight="${last ? 700 : 400}" fill="${last ? '#13241d' : '#5a6b63'}">${monthShort(t.month)}</text>`
  })
  return s + '</svg>'
}

// ── Pieces of the sheet ──
function Kpi({ k }) {
  const c = k.change
  let delta = <span className="delta flat">no previous month</span>
  if (c) {
    if (c.dir === 'same') delta = <span className="delta flat">no change vs last month</span>
    else {
      const cls = k.goodDir ? (c.dir === k.goodDir ? 'good' : 'bad') : 'flat'
      delta = <span className={`delta ${cls}`}>{c.dir === 'up' ? '▲' : '▼'} {Math.abs(c.diff)}{k.unitChange} vs last month</span>
    }
  }
  return (
    <div className={`r-kpi st-${k.status}`}>
      <div className="lab">{k.label}</div>
      <div className="val">{fmt(k.value)}{k.value != null && k.unit ? <span>{k.unit}</span> : null}</div>
      {delta}
      <div className="note">{k.note}</div>
      <div className={`status ${k.status}`}><i />{STATUS_WORD[k.status]}</div>
    </div>
  )
}

function Cell({ v, st }) {
  if (v == null) return <span className="muted">–</span>
  return <span className={`cell ${st === 'red' ? 'bad' : st === 'amber' ? 'warn' : ''}`}>{v}%</span>
}

function Sheet({ r, sheetRef }) {
  const c = r.current, C = r.config
  const unit = r.groupBy === 'facility' ? 'Facility' : 'District'
  const dq = r.dataQuality
  const S = {
    early: v => (v == null ? 'none' : v < C.earlyRed ? 'red' : v < C.earlyTarget ? 'amber' : 'green'),
    malaria: v => (v == null ? 'none' : v >= C.malariaRed ? 'red' : v >= C.malariaAmber ? 'amber' : 'green'),
    anaemia: v => (v == null ? 'none' : v >= C.anaemiaRed ? 'red' : v >= C.anaemiaAmber ? 'amber' : 'green'),
  }
  const maxF = Math.max(1, ...r.factors.map(f => f.pct || 0))
  return (
    <section className="rpt-sheet" ref={sheetRef} aria-label="One-page ANC risk report">
      <header className="masthead">
        <div>
          <div className="eyebrow">Maternal risk report · {r.region}</div>
          <h1>{r.scopeLabel}</h1>
          <div className="sub">First ANC visits booked in {monthName(r.month)} · follow-up as of {prettyDate(r.asOf)}</div>
        </div>
        <div className="stamp"><b>{monthName(r.month)}</b>Generated {prettyDate(r.today)}</div>
      </header>

      <div className="body">
        <p className="headline">{r.headline}.</p>

        <div className="r-kpis">{r.kpis.map(k => <Kpi key={k.key} k={k} />)}</div>

        <div className="row2">
          <div>
            <h2>Risk mix by month <small>women booked, last {C.trendMonths} months</small></h2>
            <div dangerouslySetInnerHTML={{ __html: stackedColumns(r.trend) }} />
            <div className="r-legend"><span><i style={{ background: '#c0392b' }} />High</span><span><i style={{ background: '#b9770e' }} />Moderate</span><span><i style={{ background: '#2f8a62' }} />Low</span></div>
          </div>
          <div>
            <h2>Key trends <small>% of women booked</small></h2>
            <div dangerouslySetInnerHTML={{ __html: trendLines(r.trend, C.earlyTarget) }} />
            <div className="r-legend">
              <span><i style={{ background: '#c0392b' }} />High risk <b>{fmt(c.highPct)}%</b></span>
              <span><i style={{ background: '#2f8a62' }} />Early booking <b>{fmt(c.earlyPct)}%</b></span>
              <span><i style={{ background: '#5847b5' }} />Malaria + <b>{fmt(c.malariaPct)}%</b></span>
              <span><i style={{ background: '#b9770e' }} />Anaemia <b>{fmt(c.anaemiaPct)}%</b></span>
            </div>
          </div>
        </div>

        <div>
          <h2>{unit === 'Facility' ? 'Facilities' : 'Districts'} compared <small>bookings in {monthName(r.month)} · missed visits as of {prettyDate(r.asOf)}</small></h2>
          {r.groups.length ? (
            <table>
              <thead><tr><th className="l">{unit}</th><th>Booked</th><th>High risk</th><th>Early booking</th><th>Malaria +</th><th>Anaemia</th><th>High-risk missed</th></tr></thead>
              <tbody>
                {r.groups.map(g => (
                  <tr key={g.key} className={g.other ? 'other' : ''}>
                    <td className="l name">{g.key}</td>
                    <td>{g.m.n}</td>
                    <td className="nw">{g.m.n ? <>{g.m.high} <span className="muted">({g.m.highPct}%)</span><span className="minibar"><b style={{ width: `${g.m.highPct}%` }} /></span></> : <span className="muted">–</span>}</td>
                    <td><Cell v={g.m.earlyPct} st={S.early(g.m.earlyPct)} /></td>
                    <td><Cell v={g.m.malariaPct} st={S.malaria(g.m.malariaPct)} /></td>
                    <td><Cell v={g.m.anaemiaPct} st={S.anaemia(g.m.anaemiaPct)} /></td>
                    <td>{g.missed ? <b className="miss">{g.missed}</b> : <span className="muted">0</span>}</td>
                  </tr>
                ))}
                <tr className="total">
                  <td className="l">All {unit === 'Facility' ? 'facilities' : 'districts'}</td><td>{c.n}</td>
                  <td>{c.high} ({fmt(c.highPct)}%)</td><td>{fmt(c.earlyPct)}%</td><td>{fmt(c.malariaPct)}%</td><td>{fmt(c.anaemiaPct)}%</td><td>{r.missed.now}</td>
                </tr>
              </tbody>
            </table>
          ) : (
            <div className="empty-box">No first ANC visits were recorded in {monthName(r.month)} for {r.scopeLabel}. The trend charts above show earlier months.</div>
          )}
        </div>

        <div className="row2 bottom">
          <div>
            <h2>Top 5 risk factors <small>share of women booked</small></h2>
            {r.factors.length ? (
              <div className="factors">
                {r.factors.map(f => (
                  <div className="fac" key={f.code}>
                    <span className="flabel"><i className={f.severity === 'high' ? 'h' : 'm'} />{f.label}</span>
                    <span className="track"><b style={{ width: `${(f.pct / maxF) * 100}%`, background: f.severity === 'high' ? '#c0392b' : '#b9770e' }} /></span>
                    <span className="fnum">{f.pct}% <small>({f.count})</small></span>
                  </div>
                ))}
              </div>
            ) : <div className="empty-box small">No risk factors recorded for this month.</div>}
          </div>
          <div>
            <h2>Priority actions</h2>
            {r.actions.length ? (
              <ol className="acts">{r.actions.map((a, i) => <li key={i}><span className={`lvl ${a.level}`}>{a.level}</span><span className="txt">{a.text}</span></li>)}</ol>
            ) : <div className="empty-box small">All indicators are within their targets this month.</div>}
          </div>
        </div>
      </div>

      <footer className="foot">
        <p>
          <b>Definitions.</b> Women whose first ANC visit (booking) fell in {monthName(r.month)}; trend = {C.trendMonths} months to {monthShort(r.month)}.
          Risk level = the system's assessment (same as Dashboard and Risk alerts). Early booking = first visit ≤ week {C.earlyWeek} (women with GA recorded; target {C.earlyTarget}%, amber &lt; {C.earlyTarget}%, red &lt; {C.earlyRed}%).
          Malaria + = positives ÷ women tested at booking (amber ≥ {C.malariaAmber}%, red ≥ {C.malariaRed}%). Anaemia = Hb &lt; {C.hbAnaemia} g/dL at booking (amber ≥ {C.anaemiaAmber}%, red ≥ {C.anaemiaRed}%).
          High-risk missed visit = next-visit date passed with no later visit, est. GA &lt; {C.maxGA} wk, missed in the last {C.missedWindowDays} days (any booking month).
          Tile status: booked red if none, amber if down ≥ {C.bookedDropAmber}%; high risk amber/red if up ≥ {C.highRiseAmber}/{C.highRiseRed} pts; missed visits amber ≥ {C.missedAmber}, red ≥ {C.missedRed}.
        </p>
        <p>
          <b>Data completeness ({dq.n} booked).</b> {dq.n ? `No malaria result ${dq.noMalaria}% · no Hb ${dq.noHb}% · no GA ${dq.noGA}% · no next-visit date ${dq.noNextVisit}% · no facility ${dq.noFacility}%.` : 'No bookings this month.'}
          {dq.excluded ? ` ${dq.excluded} records without any visit date are excluded.` : ''} Aggregate figures only; no patient identifiers.
        </p>
        <div className="foot-line"><span>{r.scopeLabel} · {monthName(r.month)} · Maternal Health Risk Alert</span><span>Page 1 of 1</span></div>
      </footer>
    </section>
  )
}

export default function Report() {
  const { patients } = useData()
  const months = useMemo(() => bookingMonths(patients), [patients])
  const districts = useMemo(() => [...new Set(patients.map(p => (p.district || '').trim()).filter(Boolean))].sort(), [patients])
  const now = today()
  const defaultMonth = months.includes(shiftMonth(now.slice(0, 7), -1)) ? shiftMonth(now.slice(0, 7), -1) : months[0] || now.slice(0, 7)
  const [district, setDistrict] = useState('ALL')
  const [month, setMonth] = useState(defaultMonth)
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')
  const [overflow, setOverflow] = useState(false)
  const sheetRef = useRef(null)

  const monthOptions = useMemo(() => {
    const set = new Set(months)
    set.add(defaultMonth)
    return [...set].sort().reverse()
  }, [months, defaultMonth])

  const report = useMemo(() => buildReport(patients, { district, month, today: now }), [patients, district, month, now])

  // Guard: the sheet must never need a second page
  useEffect(() => {
    const el = sheetRef.current
    if (!el) return
    const body = el.querySelector('.body')
    setOverflow(el.scrollHeight > el.clientHeight + 1 || (body && body.scrollHeight > body.clientHeight + 1))
  }, [report])

  const fileBase = `ANC-risk-brief_${district === 'ALL' ? 'Upper-East-Region' : district.replace(/\s+/g, '-')}_${month}`

  async function capture() {
    const { default: html2canvas } = await import('html2canvas')
    if (document.fonts?.ready) await document.fonts.ready
    const el = sheetRef.current
    el.classList.add('exporting')
    try {
      return await html2canvas(el, { scale: 2.5, backgroundColor: '#ffffff', useCORS: true, logging: false, windowWidth: 1200 })
    } finally {
      el.classList.remove('exporting')
    }
  }
  async function run(kind) {
    setBusy(kind); setMsg('')
    try {
      const canvas = await capture()
      if (kind === 'pdf') {
        const { jsPDF } = await import('jspdf')
        const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true })
        pdf.addImage(canvas.toDataURL('image/jpeg', 0.95), 'JPEG', 0, 0, 210, 297)
        await saveBlob(pdf.output('blob'), `${fileBase}.pdf`)
      } else {
        const blob = await new Promise(res => canvas.toBlob(res, 'image/png'))
        await saveBlob(blob, `${fileBase}.png`)
      }
      setMsg('Downloaded.')
    } catch (err) {
      setMsg(`Export failed: ${err.message}`)
    } finally {
      setBusy('')
    }
  }

  return (
    <>
      <PageHead title="Report" icon="report" sub="One-page monthly ANC risk report for district and regional health directors" />
      <div className="card rpt-toolbar">
        <div className="field">
          <label htmlFor="rpt-district">District</label>
          <select id="rpt-district" value={district} onChange={e => setDistrict(e.target.value)}>
            <option value="ALL">All districts (compare districts)</option>
            {districts.map(d => <option key={d} value={d}>{d}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="rpt-month">Reporting month</label>
          <select id="rpt-month" value={month} onChange={e => setMonth(e.target.value)}>
            {monthOptions.map(m => <option key={m} value={m}>{monthName(m)}{months.includes(m) ? '' : ' (no bookings)'}</option>)}
          </select>
        </div>
        <span className="grow" />
        {msg && <span className={msg.startsWith('Export failed') ? 'err' : 'faint'} role="status">{msg}</span>}
        {overflow && <span className="err" role="alert">Report content is taller than one A4 page.</span>}
        <button className="btn" type="button" onClick={() => window.print()} title="Sharpest output: choose 'Save as PDF', A4, no margins">🖨 Print</button>
        <button className="btn" type="button" onClick={() => run('png')} disabled={!!busy}>{busy === 'png' ? 'Preparing…' : '⬇ Download PNG'}</button>
        <button className="btn primary" type="button" onClick={() => run('pdf')} disabled={!!busy}>{busy === 'pdf' ? 'Preparing…' : '⬇ Download PDF'}</button>
      </div>
      <div className="rpt-desk">
        <div className="rpt"><Sheet r={report} sheetRef={sheetRef} /></div>
      </div>
    </>
  )
}
