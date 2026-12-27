// Keep the desktop disclosures and the compact menu in the same order.
export const NAV_GROUPS = [
  {
    id: 'cases', label: 'Case search',
    items: [
      { to: '/', label: 'PWD', description: 'Prevailing wage determinations' },
      { to: '/perm', label: 'PERM', description: 'Green card labor certifications' },
      { to: '/h1b', label: 'H-1B LCA', description: 'Labor condition applications and offered wages' },
    ],
  },
  {
    id: 'timelines', label: 'Timelines',
    items: [
      { to: '/processing-times', label: 'Processing times', description: 'How long PWD and PERM take, and where DOL is now' },
      { to: '/visa-bulletin', label: 'Visa Bulletin', description: 'Green card cutoff dates and your priority date’s timeline' },
    ],
  },
  {
    id: 'uscis', label: 'USCIS',
    items: [
      { to: '/h1b-lottery', label: 'H-1B lottery', description: 'Cap registrations and selection rates by year' },
      { to: '/h1b-lottery-odds', label: 'Lottery odds', description: 'Estimate next year’s chance of selection' },
      { to: '/h1b-approvals', label: 'H-1B approvals', description: 'Approval and denial rates by employer' },
      { to: '/i140', label: 'I-140', description: 'Green card petitions and the visa backlog' },
    ],
  },
  {
    id: 'explore', label: 'Explore',
    items: [
      { to: '/employers', label: 'Employers', description: 'One profile across every program', prefix: true },
      { to: '/employers/top-h1b-sponsors', label: 'Top sponsors', description: 'Employers with the most H-1B filings in recent years' },
      { to: '/map', label: 'Map', description: 'Filings by state, county and city' },
      { to: '/wages', label: 'Wage levels', description: 'OFLC Level I–IV prevailing wages by occupation and area' },
    ],
  },
];

export const NAV_ITEMS = NAV_GROUPS.flatMap(group => group.items.map(item => ({ ...item, group: group.id })));

// Secondary destinations, shown in the small-screen menu (they are also in the footer).
export const MENU_LINKS = [
  { to: '/data', label: 'Data sources' },
  { to: '/admin/data', label: 'Administration' },
];

// Standalone documents must use a full navigation outside the React router.
export const FINDER_PAGES = [
  ...NAV_ITEMS,
  ...MENU_LINKS,
  { to: '/privacy/', label: 'Privacy', reloadDocument: true },
  { to: '/terms/', label: 'Terms', reloadDocument: true },
  { to: '/backups/', label: 'Backups', reloadDocument: true },
];

// Administration sections live in the URL so each can be linked, bookmarked,
// opened in a new tab, and reached with the back button.
export const ADMIN_SECTIONS = ['overview', 'automatic', 'data', 'manual', 'security'];
export const adminSection = search => {
  const section = new URLSearchParams(search).get('section');
  return ADMIN_SECTIONS.includes(section) ? section : 'overview';
};
export const adminSectionPath = section => section === 'overview' ? '/admin/data' : `/admin/data?section=${section}`;

const normalize = pathname => (pathname || '/').replace(/\/+$/, '') || '/';

export function activeNavItem(pathname) {
  const path = normalize(pathname);
  // An exact page (the sponsors ranking) wins over a section prefix (employer profiles).
  return NAV_ITEMS.find(item => path === item.to) || NAV_ITEMS.find(item => item.prefix && path.startsWith(item.to + '/')) || null;
}

// The label on the small-screen menu button, so readers always see where they are.
export function currentPageLabel(pathname) {
  const item = activeNavItem(pathname);
  if (item) return item.label;
  const path = normalize(pathname);
  if (path === '/data') return 'Data sources';
  if (path === '/admin/data' || path === '/import') return 'Administration';
  if (/^\/cases\//.test(path)) return 'Case';
  return 'Menu';
}
