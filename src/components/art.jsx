// Inline artwork: line icons for navigation and a warm illustration of an expectant mother.
// Everything is plain SVG so it works offline and prints cleanly.

import React, { useId } from 'react'

const PATHS = {
  dashboard: <><rect x="3" y="3" width="7" height="9" rx="2" /><rect x="14" y="3" width="7" height="5" rx="2" /><rect x="14" y="12" width="7" height="9" rx="2" /><rect x="3" y="16" width="7" height="5" rx="2" /></>,
  alert: <><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" /><path d="M12 9v4" /><path d="M12 17h.01" /></>,
  users: <><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></>,
  map: <><path d="M9 3 3 6v15l6-3 6 3 6-3V3l-6 3-6-3Z" /><path d="M9 3v15" /><path d="M15 6v15" /></>,
  report: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" /><path d="M14 2v6h6" /><path d="M8 13h8" /><path d="M8 17h5" /></>,
  pen: <><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></>,
  sheet: <><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 9h18" /><path d="M3 15h18" /><path d="M9 3v18" /></>,
  link: <><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" /><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" /></>,
  lock: <><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></>,
  message: <><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z" /><path d="M8 9h8" /><path d="M8 13h5" /></>,
  sliders: <><path d="M4 21v-7" /><path d="M4 10V3" /><path d="M12 21v-9" /><path d="M12 8V3" /><path d="M20 21v-5" /><path d="M20 12V3" /><path d="M1 14h6" /><path d="M9 8h6" /><path d="M17 16h6" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
  heart: <path d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7Z" />,
  bell: <><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0" /></>,
  shield: <><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" /><path d="m9 12 2 2 4-4" /></>,
  eye: <><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></>,
  eyeOff: <><path d="M9.9 4.2A10 10 0 0 1 12 4c6.5 0 10 8 10 8a17 17 0 0 1-2.2 3.2" /><path d="M6.6 6.6A17 17 0 0 0 2 12s3.5 8 10 8a9.7 9.7 0 0 0 5.4-1.6" /><path d="M14.1 14.1a3 3 0 1 1-4.2-4.2" /><path d="m2 2 20 20" /></>,
  logout: <><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="m16 17 5-5-5-5" /><path d="M21 12H9" /></>,
  menu: <><path d="M4 6h16" /><path d="M4 12h16" /><path d="M4 18h16" /></>,
  whatsapp: <><path d="M3 21l1.65-3.8A9 9 0 1 1 8.3 20.1Z" /><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5l1.2-1.2-1.9-1-1 .7a4 4 0 0 1-2.3-2.3l.7-1-1-1.9Z" /></>,
  mail: <><rect x="2" y="4" width="20" height="16" rx="2" /><path d="m22 7-10 6L2 7" /></>,
  plus: <><path d="M12 5v14" /><path d="M5 12h14" /></>,
  calendar: <><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4" /><path d="M8 2v4" /><path d="M3 10h18" /></>,
  trend: <><path d="m22 7-8.5 8.5-5-5L2 17" /><path d="M16 7h6v6" /></>,
  pie: <><path d="M21.2 15.9A10 10 0 1 1 8 2.8" /><path d="M22 12A10 10 0 0 0 12 2v10Z" /></>,
  stethoscope: <><path d="M4.8 2.3A.3.3 0 1 0 5 2H4a2 2 0 0 0-2 2v5a6 6 0 0 0 6 6 6 6 0 0 0 6-6V4a2 2 0 0 0-2-2h-1a.2.2 0 1 0 .3.3" /><path d="M8 15v1a6 6 0 0 0 6 6 6 6 0 0 0 6-6v-4" /><circle cx="20" cy="10" r="2" /></>,
  check: <><circle cx="12" cy="12" r="10" /><path d="m9 12 2 2 4-4" /></>,
  book: <><path d="M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2Z" /><path d="M22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h7Z" /></>,
  pin: <><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" /><circle cx="12" cy="10" r="3" /></>,
  building: <><path d="M3 21h18" /><path d="M5 21V7l7-4 7 4v14" /><path d="M10 21v-5h4v5" /><path d="M12 8v4" /><path d="M10 10h4" /></>,
  home: <><path d="m3 10 9-7 9 7v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" /><path d="M9 22V12h6v10" /></>,
  trash: <><path d="M3 6h18" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" /><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /><path d="M10 11v6" /><path d="M14 11v6" /></>,
  key: <><circle cx="7.5" cy="15.5" r="5.5" /><path d="m21 2-9.6 9.6" /><path d="m15.5 7.5 3 3L22 7l-3-3" /></>,
  flask: <><path d="M9 3h6" /><path d="M10 3v6.5L4.5 19a2 2 0 0 0 1.7 3h11.6a2 2 0 0 0 1.7-3L14 9.5V3" /><path d="M7 15h10" /></>,
  clock: <><circle cx="12" cy="12" r="10" /><path d="M12 6v6l4 2" /></>,
  list: <><path d="M8 6h13" /><path d="M8 12h13" /><path d="M8 18h13" /><path d="M3 6h.01" /><path d="M3 12h.01" /><path d="M3 18h.01" /></>,
  download: <><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="m7 10 5 5 5-5" /><path d="M12 15V3" /></>,
  phone: <><rect x="5" y="2" width="14" height="20" rx="2" /><path d="M12 18h.01" /></>,
  activity: <path d="M22 12h-4l-3 9L9 3l-3 9H2" />,
  baby: <><circle cx="12" cy="6" r="3" /><path d="M7 21v-4a5 5 0 0 1 10 0v4" /><path d="M12 13v.01" /></>,
  heartbeat: <><path d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7Z" /><path d="M4 12h4l2-3 3 6 2-3h5" /></>,
  clipboard: <><rect x="5" y="4" width="14" height="18" rx="2" /><path d="M9 4a2 2 0 0 1 6 0" /><path d="M9 12h6" /><path d="M9 16h4" /></>,
  thermometer: <><path d="M14 14.8V4a2 2 0 0 0-4 0v10.8a4 4 0 1 0 4 0Z" /><path d="M12 17v-6" /></>,
  partograph: <><path d="M3 3v18h18" /><path d="m7 17 4-4 3 3 6-8" /><path d="M11 17l4-4 3 3" strokeDasharray="2 2" /></>,
  labour: <><path d="M12 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z" /><path d="M8 21v-5a4 4 0 0 1 4-4 4 4 0 0 1 4 4v5" /><path d="M3 13h3l2-3 2 6 2-4 2 2h2" /></>,
}

/** True when `name` is one of the line icons above. */
export const hasIcon = name => Object.prototype.hasOwnProperty.call(PATHS, name)

export function Icon({ name, size = 18, className = '', strokeWidth = 2 }) {
  return (
    <svg className={`icon-svg ${className}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {PATHS[name] || PATHS.heart}
    </svg>
  )
}

/** Ghana Health Service logo (public/ghs-logo.png) on a white tile. */
export function Logo({ className = 'brand-logo', alt = 'Ghana Health Service' }) {
  return <span className={className}><img src="/ghs-logo.png" alt={alt} width="480" height="560" decoding="async" /></span>
}

/**
 * Animated radar (rings, sweep and blips) — the sign-in page's signature motif, reusable on banners.
 * `blips` are [angle°, distance % from centre]; each lights up as the sweep passes it.
 */
const DEFAULT_BLIPS = [[38, 30], [122, 20], [205, 36], [290, 26], [330, 40]]
export function Radar({ className = '', seconds = 6, blips = DEFAULT_BLIPS }) {
  return (
    <div className={`signin-radar ${className}`} aria-hidden="true" style={{ '--sweep': `${seconds}s` }}>
      <svg className="signin-rings" viewBox="0 0 600 600" focusable="false">
        {[290, 230, 170, 110].map(r => <circle key={r} cx="300" cy="300" r={r} />)}
      </svg>
      <div className="signin-sweep" />
      {blips.map(([angle, dist]) => (
        <span key={angle} className="signin-blip" style={{
          left: `${50 + dist * Math.sin(angle * Math.PI / 180)}%`,
          top: `${50 - dist * Math.cos(angle * Math.PI / 180)}%`,
          animationDelay: `${(angle / 360) * seconds}s`,
        }} />
      ))}
    </div>
  )
}

/** Brand mark: a mother's silhouette cradling a heart. */
export function BrandMark({ className = 'brand-mark' }) {
  return (
    <div className={className} aria-hidden>
      <svg viewBox="0 0 32 32" width="24" height="24" fill="none">
        <circle cx="16" cy="8.5" r="4" fill="#fff" />
        <path d="M9 28c0-6 1.5-10.5 7-10.5 3.2 0 5 1.6 5.8 4 1.8.4 3.2 2 3.2 3.8 0 1.5-.6 2.7-1.6 2.7Z" fill="#fff" opacity=".92" />
        <path d="M19.6 23.2c.9-.9 1.6-1.8 1.6-2.9a1.6 1.6 0 0 0-2.9-1 1.6 1.6 0 0 0-2.9 1c0 1.1.7 2 1.6 2.9l1.3 1.2Z" fill="#e6b726" />
      </svg>
    </div>
  )
}

/**
 * A warm, flat illustration of an expectant mother in a headwrap and kente-patterned dress,
 * one hand resting on her bump, with a heart floating above. Purely decorative.
 */
export function MotherIllustration({ className = '', skin = '#8a5a3b' }) {
  // Unique ids per instance: two copies on one page must not share gradient / clip ids
  const uid = useId().replace(/:/g, '')
  const id = name => `${name}-${uid}`
  return (
    <svg className={`mother-art ${className}`} viewBox="0 0 260 280" role="presentation" aria-hidden="true" focusable="false">
      <defs>
        <pattern id={id('kente')} width="16" height="12" patternUnits="userSpaceOnUse">
          <rect width="16" height="12" fill="#e6b726" />
          <rect width="5" height="12" fill="#0d5c43" />
          <rect x="8" y="3" width="5" height="6" fill="#ce1126" />
        </pattern>
        <linearGradient id={id('dress')} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1f9d6b" />
          <stop offset="1" stopColor="#0d5c43" />
        </linearGradient>
        <linearGradient id={id('glow')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fbe9b0" />
          <stop offset="1" stopColor="#f6d77a" stopOpacity=".55" />
        </linearGradient>
        <clipPath id={id('dress-clip')}>
          <path d="M92 128 Q130 110 168 128 Q176 150 175 166 Q214 186 207 230 Q201 262 172 272 L78 272 Q74 196 92 128 Z" />
        </clipPath>
      </defs>

      {/* backdrop */}
      <circle cx="132" cy="152" r="112" fill={`url(#${id('glow')})`} />
      <circle cx="40" cy="70" r="6" fill="#1f9d6b" opacity=".35" className="art-twinkle" />
      <circle cx="226" cy="96" r="4" fill="#ce1126" opacity=".35" className="art-twinkle d2" />
      <circle cx="222" cy="232" r="7" fill="#e6b726" opacity=".55" className="art-twinkle d3" />

      {/* back arm */}
      <path d="M166 134 Q190 160 186 196" stroke={skin} strokeWidth="15" strokeLinecap="round" fill="none" />

      {/* dress with bump */}
      <path d="M92 128 Q130 110 168 128 Q176 150 175 166 Q214 186 207 230 Q201 262 172 272 L78 272 Q74 196 92 128 Z" fill={`url(#${id('dress')})`} />
      <g clipPath={`url(#${id('dress-clip')})`}>
        <rect x="60" y="150" width="170" height="16" fill={`url(#${id('kente')})`} />
        <rect x="60" y="246" width="170" height="10" fill={`url(#${id('kente')})`} opacity=".9" />
        <path d="M188 186 Q204 204 198 232" stroke="#fff" strokeWidth="5" strokeLinecap="round" fill="none" opacity=".18" />
      </g>

      {/* neck & head */}
      <rect x="119" y="94" width="22" height="26" rx="8" fill={skin} />
      <ellipse cx="130" cy="78" rx="26" ry="30" fill={skin} />
      <circle cx="105" cy="84" r="3.5" fill="#e6b726" />

      {/* face */}
      <path d="M118 78 q4 3 8 0" stroke="#3b2214" strokeWidth="2.2" strokeLinecap="round" fill="none" />
      <path d="M136 78 q4 3 8 0" stroke="#3b2214" strokeWidth="2.2" strokeLinecap="round" fill="none" />
      <path d="M124 92 q6 5 12 0" stroke="#3b2214" strokeWidth="2.2" strokeLinecap="round" fill="none" />
      <circle cx="117" cy="88" r="4" fill="#e88a6b" opacity=".35" />
      <circle cx="145" cy="88" r="4" fill="#e88a6b" opacity=".35" />

      {/* headwrap */}
      <path d="M101 74 Q96 34 130 30 Q166 28 160 70 Q148 54 130 55 Q112 55 101 74 Z" fill="#e6b726" />
      <path d="M104 60 Q130 44 158 58" stroke="#ce1126" strokeWidth="4" fill="none" strokeLinecap="round" />
      <path d="M150 34 Q174 22 176 44 Q168 40 156 46 Z" fill="#d4a017" />
      <circle cx="156" cy="40" r="7" fill="#e6b726" />

      {/* front arm resting on bump */}
      <path d="M96 138 Q84 196 150 214" stroke={skin} strokeWidth="15" strokeLinecap="round" fill="none" />
      <ellipse cx="156" cy="214" rx="11" ry="8" fill={skin} />

      {/* floating heart */}
      <g className="art-heart">
        <path d="M200 66 C184 55 179 46 184 39 C189 32 198 34 200 41 C202 34 211 32 216 39 C221 46 216 55 200 66 Z" fill="#e85d75" />
        <path d="M187 42 a5 5 0 0 1 5-4" stroke="#fff" strokeWidth="2" strokeLinecap="round" fill="none" opacity=".7" />
      </g>
    </svg>
  )
}
