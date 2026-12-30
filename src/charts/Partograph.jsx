// The WHO partograph (WHO/FHE/MSM/93.8, Fig. I.2) drawn as aligned panels that share one hour axis:
// fetal heart rate · liquor and moulding · cervix (X) and descent (O) with alert and action lines ·
// contractions per 10 minutes · oxytocin · drugs and IV fluids · pulse and BP · temperature · urine.
// Hour 0 is the start of the active phase; the shaded block before it is the 8-hour latent phase.
import React, { useMemo } from 'react'
import {
  ComposedChart, Scatter, Bar, Cell, Line, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine, ReferenceArea, ResponsiveContainer, Legend,
} from 'recharts'
import { partographPoints, sortedObs, fmtTime, LATENT_LIMIT_HOURS, ACTION_LAG_HOURS } from '../lib/labourEngine.js'

const C = {
  grid: '#dfe8e3', axis: '#64748b', dil: '#006b3f', desc: '#b8860b', alert: '#d97706', action: '#dc2626', latent: '#eef4f1',
  fhr: '#0f766e', pulse: '#0f241c', bp: '#1f9d6b', temp: '#ea580c', band: '#e7f7ec', text: '#0f241c',
  dur: { '<20': '#cfe8da', '20-40': '#6fbf97', '>40': '#006b3f' },
}
const MARGIN = { top: 8, right: 18, left: 0, bottom: 0 }
const YW = 58
const tick = { fontSize: 11, fill: C.axis }
const tip = { borderRadius: 8, border: `1px solid ${C.grid}`, fontSize: 12 }

const range = (a, b) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i)

/** Shared x-axis props so every panel lines up. `hours` shows "hours since the partograph started" (1, 2, 3 … as on the sheet). */
function useAxis(pg) {
  return useMemo(() => {
    const ticks = range(pg.minH, pg.maxH)
    return {
      domain: [pg.minH, pg.maxH], ticks,
      hourLabel: h => String(h - pg.minH),
      timeLabel: h => { const t = pg.scale.timeAt(h); return t ? t.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '' },
    }
  }, [pg])
}

const XMark = ({ cx, cy, fill }) => <text x={cx} y={cy} dy={5} textAnchor="middle" fontSize={15} fontWeight={800} fill={fill} style={{ pointerEvents: 'none' }}>X</text>
const OMark = ({ cx, cy, fill }) => <circle cx={cx} cy={cy} r={6} fill="#fff" stroke={fill} strokeWidth={2.2} />
const Dot = ({ cx, cy, fill }) => <circle cx={cx} cy={cy} r={4} fill={fill} />
const NoMark = () => null
const Label = ({ cx, cy, payload }) => (
  <text x={cx} y={cy} dy={4} textAnchor="middle" fontSize={12} fontWeight={700} fill={C.text}>{payload.label}</text>
)

function Tip({ active, payload, pg, render }) {
  if (!active || !payload?.length) return null
  const p = payload[0].payload
  const t = pg.scale.timeAt(p.x)
  return (
    <div style={{ ...tip, background: '#fff', padding: '6px 10px' }}>
      <div style={{ color: C.axis }}>{t ? t.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}</div>
      {render(p)}
    </div>
  )
}

/* recharts only recognises axis and reference elements that are direct children of the chart, so these
   helpers return arrays of elements rather than wrapping them in a component. */
function xAxes(axis, show, top) {
  return [
    <XAxis key="h" type="number" dataKey="x" domain={axis.domain} ticks={axis.ticks} tickFormatter={axis.hourLabel} tick={tick} axisLine={false} tickLine={false} hide={!show} height={show ? 22 : 0} allowDataOverflow />,
    top ? <XAxis key="t" xAxisId="time" type="number" dataKey="x" domain={axis.domain} ticks={axis.ticks} tickFormatter={axis.timeLabel} tick={{ fontSize: 10, fill: C.axis }} orientation="top" axisLine={false} tickLine={false} height={18} interval={1} allowDataOverflow /> : null,
  ]
}

/** Latent block + a thin "now" line on panels that run in time. */
function zones(pg, nowX) {
  return [
    pg.minH < 0 ? <ReferenceArea key="latent" x1={pg.minH} x2={0} fill={C.latent} fillOpacity={0.9} ifOverflow="hidden" /> : null,
    pg.minH < 0 ? <ReferenceLine key="latent-end" x={0} stroke="#94a3b8" strokeWidth={1.5} /> : null,
    nowX != null && nowX > pg.minH && nowX < pg.maxH ? <ReferenceLine key="now" x={nowX} stroke="#94a3b8" strokeDasharray="2 3" label={{ value: 'now', position: 'insideTopRight', fontSize: 10, fill: C.axis }} /> : null,
  ]
}

function ChartTitle({ children, right }) {
  return <div className="pg-title"><span>{children}</span>{right && <span className="faint">{right}</span>}</div>
}

// ── Panels ──

export function FetalHeartPanel({ record, pg, axis, height = 130, showX = false }) {
  const pts = sortedObs(record).filter(o => o.fhr != null).map(o => ({ x: pg.scale.x(o.at), y: o.fhr, decel: o.decelerations }))
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={pts} margin={MARGIN}>
        <CartesianGrid stroke={C.grid} />
        {zones(pg)}
        {xAxes(axis, showX, false)}
        <YAxis dataKey="y" type="number" domain={[80, 200]} ticks={[80, 100, 120, 140, 160, 180, 200]} width={YW} tick={tick} axisLine={false} tickLine={false} />
        <ReferenceArea y1={110} y2={160} fill={C.band} fillOpacity={0.6} />
        <ReferenceLine y={120} stroke="#334155" strokeWidth={1.2} />
        <ReferenceLine y={160} stroke="#334155" strokeWidth={1.2} />
        <ReferenceLine y={110} stroke={C.action} strokeDasharray="4 3" />
        <Tooltip content={<Tip pg={pg} render={p => <div><b>FHR {p.y}/min</b>{p.decel && p.decel !== 'None' ? ` · ${p.decel} decelerations` : ''}</div>} />} />
        <Scatter data={pts} line={{ stroke: C.fhr, strokeWidth: 2 }} shape={<Dot fill={C.fhr} />} fill={C.fhr} isAnimationActive={false} />
      </ComposedChart>
    </ResponsiveContainer>
  )
}

/** One or more text rows (liquor / moulding, oxytocin, drugs, urine) at the time of each observation. */
export function StripPanel({ pg, axis, rows, height, showX = false }) {
  // rows: [{ name, points: [{x, label}] }]
  const data = rows.flatMap(r => r.points.map(p => ({ x: p.x, y: r.name, label: p.label })))
  const h = height || 14 + rows.length * 30
  return (
    <ResponsiveContainer width="100%" height={h}>
      <ComposedChart data={data} margin={MARGIN}>
        <CartesianGrid stroke={C.grid} />
        {zones(pg)}
        {xAxes(axis, showX, false)}
        <YAxis dataKey="y" type="category" domain={rows.map(r => r.name)} allowDuplicatedCategory={false} padding={{ top: 14, bottom: 14 }} width={YW} tick={{ fontSize: 10.5, fill: C.axis }} axisLine={false} tickLine={false} />
        <Tooltip content={<Tip pg={pg} render={p => <div><b>{p.y}:</b> {p.label}</div>} />} />
        <Scatter data={data} shape={<Label />} isAnimationActive={false} />
      </ComposedChart>
    </ResponsiveContainer>
  )
}

export function CervixPanel({ record, pg, axis, height = 280, showX = true, showTime = true, nowX }) {
  const dil = pg.dilatation.map(p => ({ x: p.h, y: p.cm, zone: p.zone, kind: 'Cervix' }))
  const desc = pg.descent.map(p => ({ x: p.h, y: p.fifths, kind: 'Descent' }))
  const al = pg.alertLine.map(p => ({ x: p.h, y: p.cm }))
  const ac = pg.actionLine.map(p => ({ x: p.h, y: p.cm }))
  const tr = pg.transfer.map(p => ({ x: p.h, y: p.cm }))
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart margin={MARGIN}>
        <CartesianGrid stroke={C.grid} />
        {zones(pg, nowX)}
        {pg.minH < 0 && <ReferenceArea x1={pg.minH} x2={0} y1={0} y2={pg.activeCm} fill="none" stroke="#334155" strokeWidth={1.5} label={{ value: 'Latent phase', position: 'insideTop', fontSize: 11, fill: C.axis }} />}
        <ReferenceArea x1={0} x2={Math.min(pg.maxH, 10 - pg.activeCm)} y1={pg.activeCm} y2={10} fill="none" label={{ value: 'Active phase', position: 'insideTopLeft', fontSize: 11, fill: C.axis }} />
        {xAxes(axis, showX, showTime)}
        <YAxis dataKey="y" type="number" domain={[0, 10]} ticks={range(0, 10)} width={YW} tick={tick} axisLine={false} tickLine={false} label={{ value: 'Cervix (cm) X · Descent (fifths) O', angle: -90, position: 'insideLeft', offset: 14, fontSize: 10.5, fill: C.axis }} />
        <Tooltip content={<Tip pg={pg} render={p => <div><b>{p.kind === 'Cervix' ? `Cervix ${p.y} cm` : `Head ${p.y}/5 palpable`}</b>{p.zone && p.zone !== 'left' && p.zone !== 'latent' ? ` · ${p.zone === 'action' ? 'past the ACTION line' : 'right of the ALERT line'}` : ''}</div>} />} />
        <Scatter name="Alert line" data={al} line={{ stroke: C.alert, strokeWidth: 2.2 }} shape={<NoMark />} fill={C.alert} legendType="plainline" isAnimationActive={false} />
        <Scatter name="Action line" data={ac} line={{ stroke: C.action, strokeWidth: 2.2 }} shape={<NoMark />} fill={C.action} legendType="plainline" isAnimationActive={false} />
        {tr.length > 0 && <Scatter name="Transfer" data={tr} line={{ stroke: C.dil, strokeWidth: 1.5, strokeDasharray: '5 4' }} shape={<NoMark />} legendType="none" isAnimationActive={false} />}
        <Scatter name="Cervical dilatation (X)" data={dil} line={{ stroke: C.dil, strokeWidth: 2 }} shape={<XMark fill={C.dil} />} fill={C.dil} isAnimationActive={false} />
        <Scatter name="Descent of head (O)" data={desc} line={{ stroke: C.desc, strokeWidth: 1.6, strokeDasharray: '3 3' }} shape={<OMark fill={C.desc} />} fill={C.desc} isAnimationActive={false} />
        <Legend iconSize={10} wrapperStyle={{ fontSize: 11.5 }} />
      </ComposedChart>
    </ResponsiveContainer>
  )
}

export function ContractionsPanel({ record, pg, axis, height = 120, showX = false }) {
  const pts = sortedObs(record).filter(o => o.contractions != null).map(o => ({ x: pg.scale.x(o.at), y: Math.min(6, o.contractions), dur: o.contractionDuration || '20-40', n: o.contractions }))
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={pts} margin={MARGIN}>
        <CartesianGrid stroke={C.grid} />
        {zones(pg)}
        {xAxes(axis, showX, false)}
        <YAxis dataKey="y" type="number" domain={[0, 6]} ticks={[1, 2, 3, 4, 5]} width={YW} tick={tick} axisLine={false} tickLine={false} label={{ value: 'per 10 min', angle: -90, position: 'insideLeft', offset: 14, fontSize: 10.5, fill: C.axis }} />
        <ReferenceLine y={5} stroke={C.action} strokeDasharray="4 3" />
        <Tooltip content={<Tip pg={pg} render={p => <div><b>{p.n} in 10 min</b> · {p.dur} s</div>} />} />
        <Bar dataKey="y" barSize={14} isAnimationActive={false}>
          {pts.map((p, i) => <Cell key={i} fill={C.dur[p.dur] || C.dur['20-40']} stroke={C.dil} strokeWidth={p.dur === '<20' ? 1 : 0} />)}
        </Bar>
      </ComposedChart>
    </ResponsiveContainer>
  )
}

export function PulseBpPanel({ record, pg, axis, height = 180, showX = false }) {
  const pts = sortedObs(record).filter(o => o.pulse != null || (o.systolic != null && o.diastolic != null))
    .map(o => ({ x: pg.scale.x(o.at), pulse: o.pulse, bp: o.systolic != null && o.diastolic != null ? [o.diastolic, o.systolic] : null, sys: o.systolic, dia: o.diastolic }))
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={pts} margin={MARGIN}>
        <CartesianGrid stroke={C.grid} />
        {zones(pg)}
        {xAxes(axis, showX, false)}
        <YAxis type="number" domain={[50, 190]} ticks={[60, 80, 100, 120, 140, 160, 180]} width={YW} tick={tick} axisLine={false} tickLine={false} />
        <ReferenceLine y={140} stroke={C.action} strokeDasharray="4 3" />
        <ReferenceLine y={90} stroke={C.alert} strokeDasharray="4 3" />
        <Tooltip content={<Tip pg={pg} render={p => <div>{p.bp && <div><b>BP {p.sys}/{p.dia}</b></div>}{p.pulse != null && <div>Pulse {p.pulse}/min</div>}</div>} />} />
        <Bar dataKey="bp" name="BP" barSize={7} fill={C.bp} radius={3} isAnimationActive={false} />
        <Line dataKey="pulse" name="Pulse" stroke={C.pulse} strokeWidth={1.6} dot={{ r: 4, fill: C.pulse }} connectNulls isAnimationActive={false} />
        <Legend iconSize={10} wrapperStyle={{ fontSize: 11.5 }} />
      </ComposedChart>
    </ResponsiveContainer>
  )
}

export function TemperaturePanel({ record, pg, axis, height = 120, showX = false }) {
  const pts = sortedObs(record).filter(o => o.temperature != null).map(o => ({ x: pg.scale.x(o.at), y: o.temperature }))
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={pts} margin={MARGIN}>
        <CartesianGrid stroke={C.grid} />
        {zones(pg)}
        {xAxes(axis, showX, false)}
        <YAxis dataKey="y" type="number" domain={[35, 40]} ticks={[35, 36, 37, 38, 39, 40]} width={YW} tick={tick} axisLine={false} tickLine={false} label={{ value: '°C', position: 'insideLeft', offset: 14, fontSize: 10.5, fill: C.axis }} />
        <ReferenceArea y1={36} y2={37.5} fill={C.band} fillOpacity={0.6} />
        <ReferenceLine y={37.5} stroke={C.alert} strokeDasharray="4 3" />
        <ReferenceLine y={38} stroke={C.action} strokeDasharray="4 3" />
        <Tooltip content={<Tip pg={pg} render={p => <div><b>{p.y} °C</b></div>} />} />
        <Scatter data={pts} line={{ stroke: C.temp, strokeWidth: 2 }} shape={<Dot fill={C.temp} />} fill={C.temp} isAnimationActive={false} />
      </ComposedChart>
    </ResponsiveContainer>
  )
}

/** Rows for the text strips. */
export function stripRows(record, pg) {
  const obs = sortedObs(record)
  const x = o => pg.scale.x(o.at)
  const pts = (key, fmt) => obs.filter(o => o[key] != null && o[key] !== '' && o[key] !== 'nil' && o[key] !== 0 && o[key] !== 'None').map(o => ({ x: x(o), label: fmt ? fmt(o) : String(o[key]) }))
  return {
    fetal: [
      { name: 'Liquor', points: obs.filter(o => o.liquor).map(o => ({ x: x(o), label: o.liquor })) },
      { name: 'Mould.', points: obs.filter(o => o.moulding != null).map(o => ({ x: x(o), label: o.moulding === 0 ? '0' : '+'.repeat(Math.min(3, o.moulding)) })) },
    ],
    oxytocin: [
      { name: 'Oxyt. U/L', points: pts('oxytocin') },
      { name: 'Drops/min', points: pts('oxytocinDrops') },
    ],
    drugs: [
      { name: 'Drugs', points: pts('drugs', o => o.drugs.length > 22 ? `${o.drugs.slice(0, 22)}…` : o.drugs) },
      { name: 'IV fluids', points: pts('ivFluids', o => o.ivFluids.length > 22 ? `${o.ivFluids.slice(0, 22)}…` : o.ivFluids) },
    ],
    urine: [
      { name: 'Protein', points: pts('urineProtein') },
      { name: 'Acetone', points: pts('urineKetones') },
      { name: 'Vol. mL', points: pts('urineVolume') },
    ],
  }
}

/** Everything the record needs to draw any panel. */
export function usePartograph(record) {
  const pg = useMemo(() => partographPoints(record), [record])
  const axis = useAxis(pg)
  const nowX = record.status === 'delivered' || record.status === 'referred' ? null : pg.scale.x(new Date().toISOString())
  return { pg, axis, nowX }
}

/** The whole sheet. */
export default function Partograph({ record }) {
  const { pg, axis, nowX } = usePartograph(record)
  const rows = stripRows(record, pg)
  const hours = n => `${n} h`
  return (
    <div className="partograph">
      <ChartTitle right="Normal 110–160 /min">Fetal heart rate</ChartTitle>
      <FetalHeartPanel record={record} pg={pg} axis={axis} />
      <StripPanel pg={pg} axis={axis} rows={rows.fetal} />
      <ChartTitle right={`Active phase from ${pg.activeCm} cm · alert line 1 cm/h · action line ${hours(ACTION_LAG_HOURS)} to the right · latent phase ≤ ${hours(LATENT_LIMIT_HOURS)}`}>Progress of labour</ChartTitle>
      <CervixPanel record={record} pg={pg} axis={axis} nowX={nowX} />
      <ChartTitle right="Shade: light under 20 s · mid 20–40 s · dark over 40 s">Contractions per 10 minutes</ChartTitle>
      <ContractionsPanel record={record} pg={pg} axis={axis} />
      <StripPanel pg={pg} axis={axis} rows={rows.oxytocin} />
      <StripPanel pg={pg} axis={axis} rows={rows.drugs} />
      <ChartTitle right="Bars: diastolic to systolic · dots: pulse">Pulse and blood pressure</ChartTitle>
      <PulseBpPanel record={record} pg={pg} axis={axis} />
      <ChartTitle>Temperature °C</ChartTitle>
      <TemperaturePanel record={record} pg={pg} axis={axis} />
      <ChartTitle>Urine</ChartTitle>
      <StripPanel pg={pg} axis={axis} rows={rows.urine} showX />
      <p className="faint" style={{ marginTop: 6 }}>Hours count from the start of the partograph; clock times are shown above the progress graph. Last observation {fmtTime(pg.dilatation[pg.dilatation.length - 1]?.at)}.</p>
    </div>
  )
}
