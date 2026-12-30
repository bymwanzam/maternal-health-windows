// The tools of the website and which addresses belong to each. Shared by the shell (App.jsx) and the hub page.

/**
 * The website is a set of tools. After signing in the user picks one on the hub (/); each tool has
 * its own sidebar, and the switcher at the top of the sidebar moves between them. Setup pages are shared.
 */
export const MODULES = [
  {
    key: 'anc', name: 'High Risk Pregnancy Monitoring tool', short: 'High risk pregnancy', icon: 'heartbeat', home: '/dashboard',
    blurb: 'Antenatal risk screening: register women, record ANC visits, score risk, alert districts and map the picture.',
    roots: ['/dashboard', '/alerts', '/patients', '/map', '/report', '/add'],
    cta: { to: '/add/manual', label: 'Register woman', entry: true },
    nav: [
      { section: 'Overview' },
      { to: '/dashboard', label: 'Dashboard', icon: 'dashboard' },
      { to: '/alerts', label: 'Risk alerts', icon: 'alert', badge: 'high' },
      { to: '/patients', label: 'Patients', icon: 'users' },
      { to: '/map', label: 'Map report', icon: 'map' },
      { to: '/report', label: 'Report', icon: 'report' },
      { section: 'Add data', show: s => s.canEnterData },
      { to: '/add/manual', label: 'Manual entry', icon: 'pen', show: s => s.canEnterData },
      { to: '/add/excel', label: 'Excel upload', icon: 'sheet', show: s => s.canEnterData },
    ],
  },
  {
    key: 'deaths', name: 'Maternal Death Recommendation tool', short: 'Maternal deaths', icon: 'clipboard', home: '/deaths',
    disabled: true, // ON/OFF switch: true = tool switched off, false = tool switched on (rebuild after changing)
    // Facilities record the deaths and recommendations (as in every tool, only facilities enter data);
    // every level reviews them (facilities weekly / 2-weekly, districts monthly, the region quarterly)
    blurb: 'Line list of maternal deaths and tracking of the review recommendations: agreed actions, who, by when, and the facility, district and regional follow-up.',
    roots: ['/deaths'],
    cta: { to: '/deaths/new', label: 'Record death', entry: true },
    nav: [
      { section: 'Death reviews' },
      { to: '/deaths', label: 'Line list', icon: 'list', end: true },
      { to: '/deaths/recommendations', label: 'Recommendations', icon: 'clipboard', badge: 'reviews' },
      { to: '/deaths/new', label: 'Record a death', icon: 'plus', show: s => s.canEnterData },
    ],
  },
  {
    key: 'labour', name: 'Labour Monitoring tool', short: 'Labour monitoring', icon: 'activity', home: '/labour',
    disabled: true, // ON/OFF switch: true = tool switched off, false = tool switched on (rebuild after changing)
    blurb: 'Partograph-based monitoring of every woman in labour: danger signs, progress against the alert and action lines, what to do next, and an SMS to the standby team.',
    roots: ['/labour'],
    cta: { to: '/labour/admit', label: 'Admit woman', entry: true },
    nav: [
      { section: 'Labour ward' },
      { to: '/labour', label: 'Women in labour', icon: 'labour', end: true, badge: 'danger' },
      { to: '/labour/admit', label: 'Admit a woman', icon: 'plus', show: s => s.canEnterData },
    ],
  },
]

// Setup: the super admin sees everything; regional and district admins see User accounts and My account; facility users only My account.
export const SETUP_NAV = [
  { section: 'Setup' },
  { to: '/users', label: 'User accounts', icon: 'lock', show: s => Boolean(s.childRole) },
  { to: '/sms', label: 'SMS alerts', icon: 'message', show: s => s.user.role === 'superadmin' },
  { to: '/settings', label: 'Risk rules & data', icon: 'sliders', show: s => s.user.role === 'superadmin' },
  { to: '/account', label: 'My account', icon: 'user' },
]

const under = (pathname, root) => pathname === root || pathname.startsWith(`${root}/`)
/** The tools this user may open. */
export const modulesFor = user => MODULES.filter(m => !m.disabled && (!m.roles || m.roles.includes(user?.role)))
export const canOpen = (mod, user) => !mod?.disabled && (!mod?.roles || mod.roles.includes(user?.role))
/** False when the tool with this key is switched off with `disabled: true` above. */
export const isEnabled = key => !MODULES.find(m => m.key === key)?.disabled
export const moduleFor = pathname => MODULES.find(m => m.roots.some(r => under(pathname, r))) || null

