import { programs } from './programs.js';
import { presentCase } from './casePresentation.js';
import { employerHighlights, dollars, thousands } from './employerHighlights.js';
import { SPONSORS_PATH, SPONSOR_KEYS, sponsorSummary } from './sponsors.js';

export const SITE_ORIGIN = 'https://laborlens.fyi';
export const SITE_NAME = 'LaborLens';
// Several unrelated products share the name, so the site and its publisher are
// described explicitly for search engines' site-name and entity matching.
const SITE_ENTITIES = [
  { '@type': 'WebSite', '@id': `${SITE_ORIGIN}/#website`, url: SITE_ORIGIN + '/', name: SITE_NAME, alternateName: ['Labor Lens', 'laborlens.fyi'], publisher: { '@id': `${SITE_ORIGIN}/#organization` } },
  { '@type': 'Organization', '@id': `${SITE_ORIGIN}/#organization`, name: SITE_NAME, url: SITE_ORIGIN + '/', logo: SITE_ORIGIN + '/icon.png', sameAs: ['https://github.com/blueandhack/LaborLens'] },
];
export const PUBLIC_PATHS = ['/', '/h1b', '/perm', '/processing-times', '/visa-bulletin', '/h1b-lottery', '/h1b-lottery-odds', '/h1b-approvals', '/i140', '/map', '/wages', '/employers', SPONSORS_PATH, '/data', '/privacy/', '/terms/'];
export const SEARCH_RESULT_KEYS = ['company', 'employer', 'employerGroup', 'jobTitle', 'location', 'worksite', 'worksiteState', 'caseNumber', 'determinationYear', 'decisionYear', 'receivedYear', 'page', 'sort'];
const searchPrograms = { '/': 'pwd', '/perm': 'perm', '/h1b': 'h1b' };
const descriptions = {
  pwd: 'Search public DOL prevailing wage determinations by employer, job title, location, and case number. View reported wage rates and original disclosure sources.',
  perm: 'Search the PERM database for employer labor certification records, offered wages, case decisions, and original U.S. Department of Labor disclosures.',
  h1b: 'Search the H1B salary database and DOL LCA records by employer, job title, location, and case number. Compare reported wage ranges in their original pay periods.',
};

export function getPageSEO(pathname, search = '') {
  const path = pathname === '/' ? '/' : pathname.replace(/\/+$/, '');
  const program = searchPrograms[path];
  const params = new URLSearchParams(search);
  const filtered = Boolean(program && SEARCH_RESULT_KEYS.some(key => params.get(key)) || path === '/employers' && ['q', 'sort', 'page'].some(key => params.get(key))
    || path === '/map' && ['program', 'year', 'occupation', 'metric', 'view'].some(key => params.get(key))
    || path === '/h1b-approvals' && ['from', 'to', 'fy', 'state', 'industry', 'q', 'sort', 'page', 'by', 'industries', 'states', 'employers', 'metric'].some(key => params.get(key))
    || path === '/i140' && ['category', 'country', 'from', 'to', 'compare', 'metric'].some(key => params.get(key))
    || path === '/wages' && ['soc', 'place', 'wage', 'unit', 'year', 'ladder'].some(key => params.get(key))
    || path === '/processing-times' && ['type', 'filed', 'source'].some(key => params.get(key))
    || path === '/visa-bulletin' && ['category', 'country', 'pd'].some(key => params.get(key))
    || path === SPONSORS_PATH && SPONSOR_KEYS.some(key => params.get(key))
    || path === '/h1b-lottery-odds' && ['soc', 'place', 'wage', 'unit', 'degree', 'situation', 'employer', 'registrations', 'selections', 'shared'].some(key => params.get(key)));
  // The homepage leads with the brand so a search for the name finds it.
  const title = path === '/' && !filtered ? 'LaborLens: H-1B, PERM & Prevailing Wage Data Search' : program ? `${program === 'h1b' ? 'H1B Salary Database & LCA Search' : program === 'perm' ? 'PERM Database & Employer Case Search' : 'Prevailing Wage Determination Search'} | LaborLens`
    : path === '/employers' ? 'Employer H1B, PERM & Wage Profiles | LaborLens' : path === SPONSORS_PATH ? 'Top H-1B Sponsors: Filings, Salaries & Green Card Activity | LaborLens' : path === '/map' ? 'H1B, PERM & Prevailing Wage Map by State and Metro | LaborLens' : path === '/h1b-lottery' ? 'H1B Lottery Results by Year: Registrations, Selections & Odds | LaborLens' : path === '/h1b-lottery-odds' ? 'FY2028 H1B Lottery Odds Calculator: Chance by Wage Level, Degree & Location | LaborLens' : path === '/h1b-approvals' ? 'H1B Approval & Denial Rates by Employer (USCIS Data) | LaborLens' : path === '/i140' ? 'I-140 Approval & Denial Rates, Pending Petitions and Visa Backlog | LaborLens' : path === '/wages' ? 'Prevailing Wage Level Checker: OFLC Level I–IV Wages by Occupation & Area | LaborLens' : path === '/processing-times' ? 'PERM & Prevailing Wage Processing Times: Where DOL Is Now | LaborLens' : path === '/visa-bulletin' ? 'Visa Bulletin Employment Dates & Green Card Timeline by Priority Date | LaborLens' : path === '/data' ? 'DOL Data Sources & Methodology | LaborLens'
      : ['/admin/data', '/import'].includes(path) ? 'Administration | LaborLens'
        : /^\/cases\/[a-f\d]{24}$/i.test(path) ? 'Case Disclosure | LaborLens' : 'Page Not Found | LaborLens';
  const description = path === '/' && !filtered
    ? 'LaborLens is a free search of public DOL prevailing wage determinations, H-1B LCA salaries, and PERM labor certifications by employer, job title, location, and case number.'
    : program ? descriptions[program] : path === SPONSORS_PATH
    ? 'The employers with the most H-1B filings in the last three years, with median offered salaries, the share at wage levels III and IV, and PERM green card filings, from DOL disclosures.'
    : path === '/i140'
    ? 'USCIS Form I-140 statistics: petitions received, approved, denied and pending by quarter and EB-1, EB-2, NIW and EB-3 category, outcomes by year filed, and approved petitions awaiting a visa.'
    : path === '/h1b-lottery'
    ? 'H-1B cap lottery results for every year since FY2021: registrations submitted and eligible, registrations selected, selection rates, selection rounds and the FY2027 wage-weighted lottery, from USCIS.'
    : path === '/h1b-lottery-odds'
    ? 'Estimate your chance in the FY2028 H-1B lottery by wage level, U.S. master’s degree, occupation, worksite and salary. See best and worst cases and what would raise your odds. An estimate, not USCIS data.'
    : path === '/h1b-approvals'
    ? 'USCIS H-1B petition approvals and denials by fiscal year, employer, state and industry. Compare initial and continuing denial rates from the H-1B Employer Data Hub.'
    : path === '/visa-bulletin'
    ? 'Employment-based Visa Bulletin cutoff dates (EB-1, EB-2, EB-3) by country of birth, how far they moved, and a green card timeline for your priority date: PERM, I-140, I-485 and Final Action Date.'
    : path === '/processing-times'
    ? 'How long DOL takes to issue prevailing wage determinations and decide PERM applications: the receipt month DOL is working on, requests still waiting, recent wait times, and an estimate for your filing date.'
    : path === '/wages'
    ? 'Check which OFLC prevailing wage level (I–IV) a salary meets for any occupation and worksite, what that means for H-1B lottery entries, and how the levels changed by year and area.'
    : path === '/map'
    ? 'Map H-1B LCA, PERM, and prevailing wage filings by worksite state and metro area. Compare filing volume, filings per resident, median wages, and wage levels by occupation and year.'
    : path === '/data'
    ? 'Understand LaborLens H-1B, PERM, and prevailing wage data: DOL sources, historical coverage, reported wage periods, case dates, and validation.'
    : 'Research public U.S. Department of Labor H-1B LCA, PERM labor certification, and prevailing wage disclosure records with LaborLens.';
  const indexable = Boolean((program || ['/data', '/employers', '/map', '/wages', '/processing-times', '/visa-bulletin', '/h1b-lottery', '/h1b-lottery-odds', '/h1b-approvals', '/i140', SPONSORS_PATH].includes(path)) && !filtered);
  return {
    title, description, canonical: indexable ? SITE_ORIGIN + path : null,
    robots: indexable ? 'index, follow' : 'noindex, follow',
    structuredData: indexable ? {
      '@context': 'https://schema.org', '@graph': [
        SITE_ENTITIES[0],
        { '@type': 'WebPage', '@id': SITE_ORIGIN + path, url: SITE_ORIGIN + path, name: title, description, inLanguage: 'en', isPartOf: { '@id': `${SITE_ORIGIN}/#website` } },
        SITE_ENTITIES[1],
      ],
    } : null,
  };
}

// Titles and descriptions carry the employer's own recent figures, so profiles do
// not share one sentence. Only profiles with enough recent filings are indexed.
export function getEmployerSEO(profile) {
  const { activity, h1bPay, permPay } = employerHighlights(profile);
  const lead = h1bPay ? ['H-1B', h1bPay] : permPay ? ['PERM', permPay] : null;
  const title = lead ? `${profile.name} ${lead[0]} Salaries: ${thousands(lead[1].median)} Median | LaborLens`
    : `${profile.name} · H1B Salary & PERM Filing History | LaborLens`;
  const count = value => value.toLocaleString('en-US');
  const facts = [];
  const filed = [['h1b', 'H-1B'], ['perm', 'PERM'], ['pwd', 'prevailing wage']].filter(([key]) => activity?.counts[key]).map(([key, label]) => `${count(activity.counts[key])} ${label}`);
  if (filed.length) facts.push(`${profile.name} filed ${filed.length > 1 ? filed.slice(0, -1).join(', ') + ' and ' + filed.at(-1) : filed[0]} applications since ${activity.from}.`);
  if (lead) facts.push(`Median ${lead[0]} offered salary ${dollars(lead[1].median)}${lead[1].titles?.length
    ? '; ' + lead[1].titles.slice(0, 2).map(row => `${row.title} ${dollars(row.median)}`).join(', ') : ''}.`);
  const description = facts.length ? `${facts.join(' ')} From DOL disclosures.`
    : `Research ${profile.name} in public DOL H-1B, PERM, and prevailing wage disclosures. View filing history, reported wage ranges by pay period, job titles, and original sources.`;
  const canonical = SITE_ORIGIN + '/employers/' + profile.slug;
  return { title, description, canonical, robots: profile.indexable ? 'index, follow' : 'noindex, follow', structuredData: profile.ready ? {
    '@context': 'https://schema.org', '@type': 'WebPage', url: canonical, name: title, description,
    dateModified: profile.snapshotAt, isPartOf: { '@type': 'WebSite', name: 'LaborLens', url: SITE_ORIGIN },
  } : null };
}

// The ranking's title and description name its years and leading employers.
export function getSponsorsSEO(ranking, search = '') {
  const base = getPageSEO(SPONSORS_PATH, search);
  const { count, leader } = sponsorSummary(ranking?.employers);
  if (!leader) return { ...base, robots: 'noindex, follow', canonical: null, structuredData: null };
  const rows = ranking.employers;
  const names = rows.slice(0, 3).map(row => row.name);
  const title = `Top ${count} H-1B Sponsors ${ranking.from}–${ranking.to}: Filings, Salaries & Green Cards | LaborLens`;
  const description = `The ${count} employers with the most H-1B filings since ${ranking.from}, led by ${names.slice(0, -1).join(', ')} and ${names.at(-1)} (${leader.filings.h1b.toLocaleString('en-US')} filings). Median offered salaries, wage levels III–IV and PERM green card filings, from DOL disclosures.`;
  if (base.robots !== 'index, follow') return { ...base, title, description };
  const url = SITE_ORIGIN + SPONSORS_PATH;
  return { ...base, title, description, structuredData: {
    '@context': 'https://schema.org', '@graph': [
      SITE_ENTITIES[0],
      { '@type': 'WebPage', '@id': url, url, name: title, description, inLanguage: 'en', dateModified: ranking.updatedAt || undefined, isPartOf: { '@id': `${SITE_ORIGIN}/#website` }, mainEntity: { '@id': url + '#ranking' } },
      { '@type': 'ItemList', '@id': url + '#ranking', name: `Top H-1B sponsors since ${ranking.from}`, numberOfItems: count, itemListOrder: 'https://schema.org/ItemListOrderDescending',
        itemListElement: rows.slice(0, 50).map(row => ({ '@type': 'ListItem', position: row.rank, name: row.name, url: `${SITE_ORIGIN}/employers/${row.slug}` })) },
      SITE_ENTITIES[1],
    ],
  } };
}

// Individual case pages are mostly one record's fields, which search engines
// treat as thin content. They are never indexed (nginx also sends the header);
// employer profiles are the indexed pages, and case links are still followed.
export function getCaseSEO(record, program) {
  const data = presentCase(record, program);
  return {
    title: `${record.CASE_NUMBER} · ${data.employer} · ${programs[program].label} | LaborLens`,
    description: `${programs[program].label} disclosure ${record.CASE_NUMBER}: ${data.employer}, ${data.title}. ${programs[program].wageLabel}: ${data.wage === 'N/A' ? 'not reported' : data.wage}. View the case and DOL source details.`,
    canonical: SITE_ORIGIN + '/cases/' + String(record._id).toLowerCase(),
    robots: 'noindex, follow', structuredData: null,
  };
}

export function applyPageSEO(metadata) {
  document.title = metadata.title;
  const meta = (attribute, key, value) => {
    let element = document.head.querySelector(`meta[${attribute}="${key}"]`);
    if (!element) { element = document.createElement('meta'); element.setAttribute(attribute, key); document.head.append(element); }
    element.content = value;
  };
  meta('name', 'description', metadata.description);
  meta('name', 'robots', metadata.robots);
  for (const [key, value] of Object.entries({ 'og:type': 'website', 'og:site_name': SITE_NAME, 'og:title': metadata.title, 'og:description': metadata.description, 'og:image': SITE_ORIGIN + '/og-image.png', 'og:image:width': '1200', 'og:image:height': '630', 'og:image:alt': 'LaborLens: H-1B, PERM and prevailing wage records', 'twitter:card': 'summary_large_image', 'twitter:title': metadata.title, 'twitter:description': metadata.description })) meta(key.startsWith('og:') ? 'property' : 'name', key, value);
  let canonical = document.head.querySelector('link[rel="canonical"]');
  if (metadata.canonical) {
    if (!canonical) { canonical = document.createElement('link'); canonical.rel = 'canonical'; document.head.append(canonical); }
    canonical.href = metadata.canonical;
    meta('property', 'og:url', metadata.canonical);
  } else {
    canonical?.remove();
    document.head.querySelector('meta[property="og:url"]')?.remove();
  }
  let structured = document.getElementById('seo-structured-data');
  if (metadata.structuredData) {
    if (!structured) { structured = document.createElement('script'); structured.id = 'seo-structured-data'; structured.type = 'application/ld+json'; document.head.append(structured); }
    structured.textContent = JSON.stringify(metadata.structuredData);
  } else structured?.remove();
}
