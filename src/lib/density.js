// Case density (Gaussian kernel density estimate), expressed as cases per km².
//
//   λ(u) = Σ wᵢ · 1/(2πσ²) · exp(−‖u − xᵢ‖² / 2σ²)      (σ in km → result per km²)
//
// The same estimator as spatstat::density.ppp(X, sigma, weights) without edge correction.
// Computed on a regular lat/lng grid over the area; each case only touches cells within 3σ.

const KM_PER_DEG_LAT = 110.574

export const SIGMA_OPTIONS = [200, 300, 400, 500, 600, 700, 800, 900, 1000] // metres

export const CASE_TYPES = {
  high: { label: 'High-risk women', count: a => a.high },
  atRisk: { label: 'High + moderate risk women', count: a => a.high + a.moderate },
  all: { label: 'All women on record', count: a => a.women },
}

/**
 * points: [{ lat, lng, w }], bounds: { west, south, east, north }, sigmaM: metres
 * Returns { grid: Float32Array, nx, ny, bounds, resKm, sigmaM, max, peak: { lat, lng, value }, total }
 */
export function kde(points, bounds, sigmaM, { maxCells = 2_500_000 } = {}) {
  const sigma = sigmaM / 1000
  const lat0 = (bounds.north + bounds.south) / 2
  const kmPerDegLng = 111.32 * Math.cos((lat0 * Math.PI) / 180)
  const widthKm = (bounds.east - bounds.west) * kmPerDegLng
  const heightKm = (bounds.north - bounds.south) * KM_PER_DEG_LAT
  const res = Math.max(sigma / 4, Math.sqrt((widthKm * heightKm) / maxCells))
  const nx = Math.max(1, Math.ceil(widthKm / res))
  const ny = Math.max(1, Math.ceil(heightKm / res))
  const grid = new Float32Array(nx * ny)
  // Kernel is cut at 3σ; rescale by the mass inside that radius (1 − e^−4.5) so each case still counts as 1.
  const norm = 1 / (2 * Math.PI * sigma * sigma) / (1 - Math.exp(-4.5))
  const r = Math.ceil((3 * sigma) / res)
  let total = 0

  points.forEach(({ lat, lng, w }) => {
    if (!w) return
    total += w
    const cx = ((lng - bounds.west) * kmPerDegLng) / res
    const cy = ((bounds.north - lat) * KM_PER_DEG_LAT) / res
    const i0 = Math.max(0, Math.floor(cx - r)), i1 = Math.min(nx - 1, Math.ceil(cx + r))
    const j0 = Math.max(0, Math.floor(cy - r)), j1 = Math.min(ny - 1, Math.ceil(cy + r))
    for (let j = j0; j <= j1; j++) {
      const dy = (j + 0.5 - cy) * res
      for (let i = i0; i <= i1; i++) {
        const dx = (i + 0.5 - cx) * res
        const d2 = dx * dx + dy * dy
        if (d2 > 9 * sigma * sigma) continue
        grid[j * nx + i] += w * norm * Math.exp(-d2 / (2 * sigma * sigma))
      }
    }
  })

  let max = 0, at = 0
  for (let k = 0; k < grid.length; k++) if (grid[k] > max) { max = grid[k]; at = k }
  const pi = at % nx, pj = Math.floor(at / nx)
  const peak = {
    lng: bounds.west + ((pi + 0.5) * res) / kmPerDegLng,
    lat: bounds.north - ((pj + 0.5) * res) / KM_PER_DEG_LAT,
    value: max,
  }
  return { grid, nx, ny, bounds, resKm: res, sigmaM, max, peak, total }
}

// Transparent → yellow → orange → red → dark red
export const HEAT_STOPS = [
  [0.0, [255, 255, 178, 0]],
  [0.04, [255, 237, 160, 0.45]],
  [0.2, [254, 178, 76, 0.7]],
  [0.45, [253, 141, 60, 0.8]],
  [0.7, [240, 59, 32, 0.88]],
  [1.0, [165, 0, 38, 0.94]],
]

function heat(t) {
  for (let s = 1; s < HEAT_STOPS.length; s++) {
    const [t1, c1] = HEAT_STOPS[s]
    if (t <= t1) {
      const [t0, c0] = HEAT_STOPS[s - 1]
      const f = (t - t0) / (t1 - t0 || 1)
      return c0.map((v, k) => v + (c1[k] - v) * f)
    }
  }
  return HEAT_STOPS[HEAT_STOPS.length - 1][1]
}

export const heatCss = t => { const [r, g, b, a] = heat(t); return `rgba(${r | 0},${g | 0},${b | 0},${a.toFixed(2)})` }

/**
 * Paints the density grid onto a canvas (one pixel per cell), clipped to the given polygons.
 * Values below 1% of the maximum are left transparent.
 */
export function densityCanvas(result, clipGeometries = []) {
  const { grid, nx, ny, max, bounds } = result
  const canvas = document.createElement('canvas')
  canvas.width = nx
  canvas.height = ny
  const ctx = canvas.getContext('2d')
  const img = ctx.createImageData(nx, ny)
  if (max > 0) {
    for (let k = 0; k < grid.length; k++) {
      const t = grid[k] / max
      if (t < 0.01) continue
      const [r, g, b, a] = heat(Math.sqrt(t)) // sqrt stretch so low-density spread stays visible
      img.data[k * 4] = r; img.data[k * 4 + 1] = g; img.data[k * 4 + 2] = b; img.data[k * 4 + 3] = Math.round(a * 255)
    }
  }
  ctx.putImageData(img, 0, 0)
  if (clipGeometries.length) {
    const sx = nx / (bounds.east - bounds.west), sy = ny / (bounds.north - bounds.south)
    ctx.globalCompositeOperation = 'destination-in'
    ctx.beginPath()
    clipGeometries.forEach(g => {
      const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates
      polys.forEach(poly => poly.forEach(ring => ring.forEach(([lng, lat], i) => {
        const x = (lng - bounds.west) * sx, y = (bounds.north - lat) * sy
        if (i === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      })))
    })
    ctx.fillStyle = '#000'
    ctx.fill('nonzero')
    ctx.globalCompositeOperation = 'source-over'
  }
  return canvas
}

/** Bounding box of geometries, padded by 3σ so kernels at the edge are not cut off. */
export function boundsOf(geometries, sigmaM = 0) {
  let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity
  const walk = c => (typeof c[0] === 'number'
    ? (west = Math.min(west, c[0]), east = Math.max(east, c[0]), south = Math.min(south, c[1]), north = Math.max(north, c[1]))
    : c.forEach(walk))
  geometries.forEach(g => walk(g.coordinates))
  const padDeg = (3 * sigmaM) / 1000 / 110
  return { west: west - padDeg, south: south - padDeg, east: east + padDeg, north: north + padDeg }
}

export function fmtDensity(v) {
  if (!v) return '0'
  return v >= 10 ? v.toFixed(0) : v >= 1 ? v.toFixed(1) : v.toFixed(2)
}
