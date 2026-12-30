// Renders a print-quality map image (PNG / PDF): basemap tiles, shaded areas, title card,
// legend card and attribution — independent of the on-screen Leaflet view.
import { saveBlob } from './platform.js'

export const VIRIDIS = ['#440154', '#3b528b', '#21918c', '#5ec962', '#fde725']
export const NO_DATA = '#d4d4d4'

/** Quantile classes (up to 5) with range labels, like "0.014 – 0.027". */
export function quantileClasses(values, fmt, palette = VIRIDIS) {
  const v = values.filter(x => x != null && !Number.isNaN(x)).sort((a, b) => a - b)
  if (!v.length) return { classes: [], classify: () => null }
  const q = p => v[Math.min(v.length - 1, Math.round(p * (v.length - 1)))]
  const cuts = [...new Set([0, 0.2, 0.4, 0.6, 0.8, 1].map(q))]
  if (cuts.length === 1) cuts.push(cuts[0])
  const n = cuts.length - 1
  const last = palette.length - 1
  const colors = Array.from({ length: n }, (_, i) => palette[n === 1 ? last : Math.round((i * last) / (n - 1))])
  const classes = cuts.slice(0, -1).map((lo, i) => ({ lo, hi: cuts[i + 1], color: colors[i], label: lo === cuts[i + 1] ? fmt(lo) : `${fmt(lo)} – ${fmt(cuts[i + 1])}` }))
  const classify = x => (x == null ? null : (classes.find(c => x <= c.hi) || classes[classes.length - 1]))
  return { classes, classify }
}

// ── Web Mercator ─────────────────────────────────────────────
const lon2x = lon => (lon + 180) / 360
const lat2y = lat => {
  const r = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180
  return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2
}

function eachCoord(geometry, fn) {
  const walk = c => (typeof c[0] === 'number' ? fn(c) : c.forEach(walk))
  walk(geometry.coordinates)
}

function loadTile(url) {
  return new Promise(resolve => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    const t = setTimeout(() => resolve(null), 10000)
    img.onload = () => { clearTimeout(t); resolve(img) }
    img.onerror = () => { clearTimeout(t); resolve(null) }
    img.src = url
  })
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function card(ctx, x, y, w, h) {
  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,0.18)'
  ctx.shadowBlur = 14
  ctx.shadowOffsetY = 3
  roundRect(ctx, x, y, w, h, 12)
  ctx.fillStyle = 'rgba(255,255,255,0.97)'
  ctx.fill()
  ctx.restore()
  roundRect(ctx, x, y, w, h, 12)
  ctx.strokeStyle = '#c9c9c9'
  ctx.lineWidth = 1.5
  ctx.stroke()
}

const FONT = '"Segoe UI", "Helvetica Neue", Arial, sans-serif'

/**
 * spec = {
 *   width, height,
 *   areas: [{ geometries: [geojson geometry], color, label?, labelAt?: [lat, lng] }],
 *   outlines: [geojson (Multi)LineString geometry],
 *   points: [{ lat, lng, color, radius, ring? }],
 *   tileUrl, maxZoom,
 *   title, subtitle, legendTitle, legendSubtitle, legendItems: [{ color, label }],
 *   attribution,
 * }
 */
export async function renderMap(spec) {
  const W = spec.width || 2400
  const H = spec.height || 1200
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')

  // Fit the areas: leave room for the cards on the left
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  spec.areas.forEach(a => a.geometries.forEach(g => eachCoord(g, ([lng, lat]) => {
    const x = lon2x(lng), y = lat2y(lat)
    minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y)
  })))
  const usableW = W * 0.62, usableH = H * 0.8
  const zf = Math.min(Math.log2(usableW / ((maxX - minX) * 256)), Math.log2(usableH / ((maxY - minY) * 256)), 17)
  const worldPx = 256 * 2 ** zf
  const cx = ((minX + maxX) / 2) * worldPx - W * 0.06 // nudge content right of the cards
  const cy = ((minY + maxY) / 2) * worldPx
  const left = cx - W / 2, top = cy - H / 2
  const px = (lng, lat) => [lon2x(lng) * worldPx - left, lat2y(lat) * worldPx - top]

  // Background + tiles
  ctx.fillStyle = '#f2efe9'
  ctx.fillRect(0, 0, W, H)
  if (spec.tileUrl) {
    const z = Math.max(0, Math.min(spec.maxZoom || 18, Math.ceil(zf)))
    const scale = 2 ** (zf - z)
    const size = 256 * scale
    const n = 2 ** z
    const x0 = Math.floor(left / size), x1 = Math.floor((left + W) / size)
    const y0 = Math.max(0, Math.floor(top / size)), y1 = Math.min(n - 1, Math.floor((top + H) / size))
    const jobs = []
    for (let tx = x0; tx <= x1; tx++) {
      for (let ty = y0; ty <= y1; ty++) {
        const wrapX = ((tx % n) + n) % n
        const url = spec.tileUrl.replace('{z}', z).replace('{x}', wrapX).replace('{y}', ty).replace('{s}', 'a').replace('{r}', '')
        jobs.push(loadTile(url).then(img => img && ctx.drawImage(img, Math.round(tx * size - left), Math.round(ty * size - top), Math.ceil(size) + 1, Math.ceil(size) + 1)))
      }
    }
    await Promise.all(jobs)
  }

  // Areas
  const path = geometry => {
    const polys = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : []
    polys.forEach(poly => poly.forEach(ring => ring.forEach(([lng, lat], i) => {
      const [x, y] = px(lng, lat)
      if (i === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    })))
  }
  // Fill each piece separately (so overlapping neighbours never cancel out), then stroke the
  // pieces in the same colour to close hairline gaps between neighbouring sub-districts.
  spec.areas.forEach(a => {
    ctx.fillStyle = a.color
    ctx.strokeStyle = a.color
    ctx.lineWidth = 3
    ctx.lineJoin = 'round'
    a.geometries.forEach(g => {
      ctx.beginPath()
      path(g)
      ctx.fill('evenodd')
      ctx.stroke()
    })
  })
  // density heat layer (lat/lng grid image) drawn over the area fills
  if (spec.raster) {
    const { canvas: img, bounds: b } = spec.raster
    const [x0, y0] = px(b.west, b.north)
    const [x1, y1] = px(b.east, b.south)
    ctx.save()
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, x0, y0, x1 - x0, y1 - y0)
    ctx.restore()
  }
  // area edges
  spec.areas.forEach(a => {
    const edge = a.edge ?? 1.6
    if (!edge) return // canvas ignores lineWidth = 0, so skip instead
    ctx.beginPath()
    a.geometries.forEach(path)
    ctx.strokeStyle = a.edgeColor || 'rgba(255,255,255,0.85)'
    ctx.lineWidth = edge
    ctx.stroke()
  })
  ;(spec.outlines || []).forEach(g => {
    ctx.beginPath()
    const lines = g.type === 'LineString' ? [g.coordinates] : g.coordinates
    lines.forEach(line => line.forEach(([lng, lat], i) => { const [x, y] = px(lng, lat); if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y) }))
    ctx.strokeStyle = spec.outlineColor || 'rgba(255,255,255,0.95)'
    ctx.lineWidth = 3
    ctx.lineJoin = 'round'
    ctx.stroke()
  })

  // Facility points
  ;(spec.points || []).forEach(p => {
    const [x, y] = px(p.lng, p.lat)
    ctx.beginPath()
    ctx.arc(x, y, p.radius || 6, 0, Math.PI * 2)
    ctx.fillStyle = p.color
    ctx.fill()
    ctx.strokeStyle = p.ring || '#ffffff'
    ctx.lineWidth = p.ring ? 3 : 1.5
    ctx.stroke()
  })

  // Labels — biggest areas first; skip any label that would overlap another, leave the canvas,
  // or be much wider than its own area (keeps the map readable at a glance).
  const placed = []
  // cards are drawn later; keep labels out from under them (approximate card boxes)
  const gradH = spec.legendGradient ? 74 + (spec.legendGradient.note ? 34 : 0) : 0
  const legendHApprox = 34 + (spec.legendTitle ? 32 : 0) + (spec.legendSubtitle ? 30 : 0) + 12 + (spec.legendItems?.length || 0) * 40 + 10 + gradH
  ctx.font = `700 36px ${FONT}`
  const reserved = [
    { x0: 0, x1: ctx.measureText(spec.title || '').width + 80, y0: 0, y1: 140 },
    { x0: 0, x1: 520, y0: H - legendHApprox - 30, y1: H },
  ]
  const overlaps = (box, list) => list.some(b => !(box.x1 < b.x0 || box.x0 > b.x1 || box.y1 < b.y0 || box.y0 > b.y1))
  const onCanvas = box => box.x0 >= 4 && box.x1 <= W - 4 && box.y0 >= 4 && box.y1 <= H - 40
  // Positions to try around an anchor: on it first, then rings further out (drawn with a pointer line)
  const RINGS = [[0, 0]]
  ;[70, 110, 155, 205].forEach(r => { for (let k = 0; k < 12; k++) { const t = (k / 12) * Math.PI * 2; RINGS.push([Math.round(Math.cos(t) * r * 1.3), Math.round(Math.sin(t) * r)]) } })

  // 1) Sub-district call-outs (most high-risk women first): wrapped name + count in a red-bordered box
  const calloutColor = spec.calloutColor || '#dc2626'
  const nameSize = 18, countSize = 15, lineH = 21, padX = 9, padY = 7
  const callouts = [...(spec.callouts || [])].filter(c => c.at).sort((p, q) => q.priority - p.priority)
  const drawn = []
  callouts.forEach(c => {
    const [ax, ay] = px(c.at[1], c.at[0])
    ctx.font = `700 ${nameSize}px ${FONT}`
    const nameW = Math.max(...c.lines.map(l => ctx.measureText(l).width))
    ctx.font = `700 ${countSize}px ${FONT}`
    const countW = c.count ? ctx.measureText(c.count).width : 0
    const w = Math.max(nameW, countW) + padX * 2
    const h = c.lines.length * lineH + (c.count ? countSize + 4 : 0) + padY * 2
    for (const [dx, dy] of RINGS) {
      const box = { x0: ax + dx - w / 2, x1: ax + dx + w / 2, y0: ay + dy - h / 2, y1: ay + dy + h / 2 }
      const padded = { x0: box.x0 - 4, x1: box.x1 + 4, y0: box.y0 - 4, y1: box.y1 + 4 }
      if (!onCanvas(box) || overlaps(padded, placed) || overlaps(padded, reserved)) continue
      placed.push(box)
      drawn.push({ c, box, ax, ay, moved: dx !== 0 || dy !== 0 })
      return
    }
  })
  // pointer lines + anchor dots first, so boxes sit on top
  drawn.filter(d => d.moved).forEach(({ box, ax, ay }) => {
    const ex = Math.max(box.x0, Math.min(ax, box.x1)), ey = Math.max(box.y0, Math.min(ay, box.y1))
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ex, ey)
    ctx.strokeStyle = 'rgba(40,40,40,0.75)'; ctx.lineWidth = 2; ctx.stroke()
    ctx.beginPath(); ctx.arc(ax, ay, 4.5, 0, Math.PI * 2)
    ctx.fillStyle = calloutColor; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke()
  })
  ctx.textAlign = 'center'
  ctx.textBaseline = 'top'
  drawn.forEach(({ c, box }) => {
    ctx.save()
    ctx.shadowColor = 'rgba(0,0,0,0.22)'; ctx.shadowBlur = 6; ctx.shadowOffsetY = 2
    roundRect(ctx, box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0, 7)
    ctx.fillStyle = 'rgba(255,255,255,0.96)'; ctx.fill()
    ctx.restore()
    roundRect(ctx, box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0, 7)
    ctx.strokeStyle = calloutColor; ctx.lineWidth = 2.5; ctx.stroke()
    const cx = (box.x0 + box.x1) / 2
    let y = box.y0 + padY
    ctx.fillStyle = '#161616'; ctx.font = `700 ${nameSize}px ${FONT}`
    c.lines.forEach(l => { ctx.fillText(l, cx, y); y += lineH })
    if (c.count) { ctx.fillStyle = calloutColor; ctx.font = `700 ${countSize}px ${FONT}`; ctx.fillText(c.count, cx, y + 2) }
  })

  // 2) Area names (districts, or sub-districts in a drill-down) where there is still room
  ctx.textBaseline = 'middle'
  const candidates = (spec.labels || []).filter(l => l.at).map(l => {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
    l.geometries.forEach(g => eachCoord(g, ([lng, lat]) => {
      const [x, y] = px(lng, lat)
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y)
    }))
    return { ...l, areaW: x1 - x0, areaH: y1 - y0 }
  }).sort((a, b) => b.areaW * b.areaH - a.areaW * a.areaH)
  candidates.forEach(l => {
    const [ax, ay] = px(l.at[1], l.at[0])
    ctx.font = `${l.weight || 600} ${l.size || 20}px ${FONT}`
    const w = ctx.measureText(l.text).width
    const h = (l.size || 20) * 1.25
    if (w > l.areaW * 1.35) return
    for (const [dx, dy] of [[0, 0], [0, -34], [0, 34], [-50, 0], [50, 0], [0, -64], [0, 64]]) {
      const x = ax + dx, y = ay + dy
      const box = { x0: x - w / 2 - 6, x1: x + w / 2 + 6, y0: y - h / 2 - 3, y1: y + h / 2 + 3 }
      if (!onCanvas(box) || overlaps(box, placed) || overlaps(box, reserved)) continue
      placed.push(box)
      ctx.lineJoin = 'round'
      ctx.lineWidth = 5
      ctx.strokeStyle = 'rgba(255,255,255,0.92)'
      ctx.strokeText(l.text, x, y)
      ctx.fillStyle = l.color || '#1a1a1a'
      ctx.fillText(l.text, x, y)
      return
    }
  })
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  canvas.meta = { callouts: callouts.length, calloutsDrawn: drawn.length }

  // Title card (top-left)
  const pad = 26, m = 22
  ctx.font = `700 36px ${FONT}`
  const tW = ctx.measureText(spec.title).width
  ctx.font = `400 23px ${FONT}`
  const sW = spec.subtitle ? ctx.measureText(spec.subtitle).width : 0
  const cardW = Math.min(W - 2 * m, Math.max(tW, sW) + pad * 2)
  const cardH = spec.subtitle ? 104 : 74
  card(ctx, m, m, cardW, cardH)
  ctx.fillStyle = '#1b1b1b'
  ctx.font = `700 36px ${FONT}`
  ctx.fillText(spec.title, m + pad, m + 50)
  if (spec.subtitle) {
    ctx.fillStyle = '#555'
    ctx.font = `400 23px ${FONT}`
    ctx.fillText(spec.subtitle, m + pad, m + 84)
  }

  // Legend card (bottom-left)
  const items = spec.legendItems || []
  const rowH = 40, sw = 30
  ctx.font = `700 25px ${FONT}`
  let lw = ctx.measureText(spec.legendTitle || '').width
  ctx.font = `400 22px ${FONT}`
  lw = Math.max(lw, ctx.measureText(spec.legendSubtitle || '').width, ...items.map(i => ctx.measureText(i.label).width + sw + 14),
    spec.legendGradient ? 340 : 0, spec.legendGradient?.note ? ctx.measureText(spec.legendGradient.note).width : 0)
  const legW = lw + pad * 2
  const legH = 34 + (spec.legendTitle ? 32 : 0) + (spec.legendSubtitle ? 30 : 0) + 12 + items.length * rowH + 10 + gradH
  const lx = m, ly = H - m - legH
  card(ctx, lx, ly, legW, legH)
  let yy = ly + 44
  if (spec.legendTitle) { ctx.fillStyle = '#1b1b1b'; ctx.font = `700 25px ${FONT}`; ctx.fillText(spec.legendTitle, lx + pad, yy); yy += 32 }
  if (spec.legendSubtitle) { ctx.fillStyle = '#666'; ctx.font = `400 22px ${FONT}`; ctx.fillText(spec.legendSubtitle, lx + pad, yy); yy += 30 }
  yy += 14
  if (spec.legendGradient) {
    const g = spec.legendGradient
    const barW = 340, barH = 24
    const grad = ctx.createLinearGradient(lx + pad, 0, lx + pad + barW, 0)
    g.stops.forEach(([t, c]) => grad.addColorStop(t, c))
    ctx.fillStyle = '#fffbe6'
    ctx.fillRect(lx + pad, yy, barW, barH)
    ctx.fillStyle = grad
    ctx.fillRect(lx + pad, yy, barW, barH)
    ctx.strokeStyle = '#bbb'; ctx.lineWidth = 1; ctx.strokeRect(lx + pad, yy, barW, barH)
    ctx.fillStyle = '#222'; ctx.font = `400 21px ${FONT}`
    ctx.fillText(g.minLabel, lx + pad, yy + barH + 26)
    const mw = ctx.measureText(g.maxLabel).width
    ctx.fillText(g.maxLabel, lx + pad + barW - mw, yy + barH + 26)
    yy += barH + 50
    if (g.note) { ctx.fillStyle = '#555'; ctx.font = `400 20px ${FONT}`; ctx.fillText(g.note, lx + pad, yy + 8); yy += 34 }
    yy += 6
  }
  items.forEach(it => {
    ctx.fillStyle = it.color
    ctx.fillRect(lx + pad, yy, sw, sw)
    if (it.ring) { ctx.strokeStyle = it.ring; ctx.lineWidth = 3; ctx.strokeRect(lx + pad + 1.5, yy + 1.5, sw - 3, sw - 3) }
    ctx.fillStyle = '#222'
    ctx.font = `400 22px ${FONT}`
    ctx.fillText(it.label, lx + pad + sw + 14, yy + sw - 7)
    yy += rowH
  })

  // Attribution (bottom-right)
  if (spec.attribution) {
    ctx.font = `400 19px ${FONT}`
    const aw = ctx.measureText(spec.attribution).width + 18
    ctx.fillStyle = 'rgba(255,255,255,0.75)'
    ctx.fillRect(W - aw - 8, H - 34, aw, 28)
    ctx.fillStyle = '#444'
    ctx.fillText(spec.attribution, W - aw + 1, H - 14)
  }
  return canvas
}

export async function exportPng(canvas, filename) {
  const blob = await new Promise(r => canvas.toBlob(r, 'image/png'))
  await saveBlob(blob, `${filename}.png`)
}

export async function exportPdf(canvas, filename, footer) {
  const { jsPDF } = await import('jspdf')
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
  const pw = pdf.internal.pageSize.getWidth(), ph = pdf.internal.pageSize.getHeight()
  const margin = 10
  const w = pw - margin * 2
  const h = (w * canvas.height) / canvas.width
  pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', margin, Math.max(margin, (ph - h) / 2 - 4), w, h)
  if (footer) {
    pdf.setFontSize(8)
    pdf.setTextColor(110)
    pdf.text(footer, margin, ph - 6)
  }
  await saveBlob(pdf.output('blob'), `${filename}.pdf`)
}
