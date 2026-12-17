import { formatMessage } from '../i18n/format.js';

// OFLC prevailing wage levels: yearly conversion, which level a wage meets, page
// state in the URL, and the plain-language notes shown beside the tables.

export const ROMAN = ['', 'I', 'II', 'III', 'IV'];
export const UNITS = [
  { value: 'Year', label: 'per year', factor: 1 },
  { value: 'Hour', label: 'per hour', factor: 2080 },
  { value: 'Month', label: 'per month', factor: 12 },
  { value: 'Bi-Weekly', label: 'every two weeks', factor: 26 },
  { value: 'Week', label: 'per week', factor: 52 },
];
const FACTORS = [[['ye', 'yr'], 1], [['ho', 'hr'], 2080], [['we', 'wk'], 52], [['bi'], 26], [['mo', 'mt'], 12]];

// A reported wage as a yearly figure (2,080 hours, 52 weeks, 26 pay periods or 12 months).
export function toYearly(value, unit) {
  const number = typeof value === 'number' ? value : Number(String(value ?? '').replace(/[$,\s]/g, ''));
  if (value == null || value === '' || !Number.isFinite(number) || number <= 0) return null;
  const prefix = String(unit ?? '').trim().toLowerCase().slice(0, 2);
  const factor = FACTORS.find(([units]) => units.includes(prefix))?.[1];
  return factor ? number * factor : null;
}

// The highest level a yearly wage meets (0 = below Level I); a dollar is allowed for rounding.
export function levelMet(yearly, levels) {
  if (!Number.isFinite(yearly) || !levels) return null;
  return levels.reduce((met, threshold, index) => yearly + 1 >= threshold ? index + 1 : met, 0);
}
export function nextLevel(yearly, levels) {
  const level = levelMet(yearly, levels);
  if (level == null || level >= 4) return null;
  return { level: level + 1, yearly: levels[level], gap: Math.max(0, levels[level] - yearly) };
}

const whole = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const exact = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const formatYearly = value => Number.isFinite(value) ? whole.format(Math.round(value)) : '—';
export const formatHourly = value => Number.isFinite(value) ? exact.format(value) : '—';
export const formatShort = value => !Number.isFinite(value) ? '—' : value >= 1e6 ? `$${(value / 1e6).toFixed(2)}M` : `$${Math.round(value / 1000)}k`;
export const levelName = level => level == null ? 'Not comparable' : level === 0 ? 'Below Level I' : `Level ${ROMAN[level]}`;

export const GEO_LEVELS = {
  1: 'Local data for this area',
  2: 'Not enough local data: DOL used nearby areas',
  3: 'Not enough local data: DOL used statewide data',
  4: 'Not enough local data: DOL used national data',
};
export const FLAG_NOTES = {
  annual: 'DOL publishes yearly wages for this occupation; hourly figures are the yearly wage ÷ 2,080.',
  high: 'DOL publishes no levels here: the average wage is above the survey’s top reported value.',
  'mean-only': 'DOL publishes only an average wage here, not Levels I–IV.',
  'no-acwia': 'No ACWIA wage for this occupation: ACWIA employers use the all-industry wage.',
  other: 'DOL flagged this row with an unusual label.',
};
export const LADDERS = { alc: 'All industries', edc: 'ACWIA (higher education and research)' };
export const LADDER_PHRASES = { alc: 'all-industry wages', edc: 'ACWIA wages (higher education and research)' };

// ── URL state ────────────────────────────────────────────────────────────────
const SOC = /^\d{2}-\d{4}$/, PLACE = /^(zip:\d{5}|county:\d{5}|area:\d{5,7})$/, YEAR = /^\d{4}-\d{2}$/;
export function readWageState(params) {
  const wage = Number(params.get('wage'));
  const unit = UNITS.some(item => item.value === params.get('unit')) ? params.get('unit') : 'Year';
  return {
    soc: SOC.test(params.get('soc') || '') ? params.get('soc') : '',
    place: PLACE.test(params.get('place') || '') ? params.get('place') : '',
    wage: Number.isFinite(wage) && wage > 0 && wage < 1e8 ? wage : null,
    unit,
    year: YEAR.test(params.get('year') || '') ? params.get('year') : '',
    ladder: params.get('ladder') === 'edc' ? 'edc' : 'alc',
  };
}
export function writeWageState(state) {
  const params = new URLSearchParams();
  if (state.soc) params.set('soc', state.soc);
  if (state.place) params.set('place', state.place);
  if (state.wage) params.set('wage', String(state.wage));
  if (state.wage && state.unit && state.unit !== 'Year') params.set('unit', state.unit);
  if (state.year) params.set('year', state.year);
  if (state.ladder === 'edc') params.set('ladder', 'edc');
  return params;
}
export const lookupURL = state => state.soc && state.place
  ? `/api/wages/lookup?${new URLSearchParams({ soc: state.soc, place: state.place, ...(state.year ? { year: state.year } : {}) })}` : null;
export const compareURL = state => state.soc ? `/api/wages/compare?${new URLSearchParams({ soc: state.soc, ...(state.year ? { year: state.year } : {}) })}` : null;
export const checkerPath = state => `/wages?${writeWageState(state)}`;

// Occupations whose code or title words start with what was typed.
export function matchOccupations(list, query, limit = 12) {
  const text = query.trim().toLowerCase();
  if (!text) return [];
  const words = text.split(/[^a-z0-9-]+/).filter(Boolean);
  const scored = [];
  for (const [soc, title] of list) {
    const lower = title.toLowerCase();
    const tokens = lower.split(/[^a-z0-9]+/);
    if (soc.startsWith(text) || soc.replace('-', '').startsWith(text.replace('-', ''))) { scored.push([0, soc, title]); continue; }
    if (!words.every(word => tokens.some(token => token.startsWith(word)))) continue;
    scored.push([lower.startsWith(text) ? 1 : tokens[0].startsWith(words[0]) ? 2 : 3, soc, title]);
  }
  return scored.sort((a, b) => a[0] - b[0] || a[2].length - b[2].length || a[2].localeCompare(b[2])).slice(0, limit).map(([, soc, title]) => ({ soc, title }));
}

// Notes for a history row or case lookup that did not use the exact code or place.
export function matchNotes({ occupation, area } = {}, requestedSoc, t = formatMessage) {
  const notes = [];
  if (occupation && requestedSoc && occupation.soc !== requestedSoc) notes.push(t('uses occupation {0}, this table’s code for it', occupation.soc));
  if (area?.basis === 'principal-city') notes.push(t('New England town-based area {0}, matched by its main city', area.code));
  if (area?.basis === 'counties') notes.push(t('area {0}, matched through its counties', area.code));
  if (area?.ambiguous) notes.push(t('this county is split between wage areas'));
  return notes;
}

// SOC 2018 major groups, by the first two digits of the code.
export const SOC_GROUPS = {
  11: 'Management', 13: 'Business and financial operations', 15: 'Computer and mathematical', 17: 'Architecture and engineering',
  19: 'Life, physical and social science', 21: 'Community and social service', 23: 'Legal', 25: 'Educational instruction and library',
  27: 'Arts, design, entertainment, sports and media', 29: 'Healthcare practitioners and technical', 31: 'Healthcare support', 33: 'Protective service',
  35: 'Food preparation and serving', 37: 'Building and grounds cleaning and maintenance', 39: 'Personal care and service', 41: 'Sales',
  43: 'Office and administrative support', 45: 'Farming, fishing and forestry', 47: 'Construction and extraction', 49: 'Installation, maintenance and repair',
  51: 'Production', 53: 'Transportation and material moving', 55: 'Military specific',
};
// Occupations that H-1B and PERM filings name most often, listed first in the dropdown.
export const COMMON_OCCUPATIONS = ['15-1252', '15-1211', '15-1299', '15-2051', '15-1253', '15-1244', '15-1241', '15-1212', '11-3021', '13-2011',
  '13-1111', '13-2051', '13-1161', '17-2141', '17-2072', '17-2061', '29-1141', '25-1071', '19-1042'];

// The dropdown's sections: matches for typed text, or common occupations then every major group.
export function occupationSections(list, query, t = formatMessage) {
  if (!list) return [];
  if (query?.trim()) return [{ label: null, items: matchOccupations(list, query, 60) }];
  const items = list.map(([soc, title]) => ({ soc, title }));
  const bySoc = new Map(items.map(item => [item.soc, item]));
  const groups = new Map();
  for (const item of [...items].sort((a, b) => a.title.localeCompare(b.title))) {
    const code = item.soc.slice(0, 2);
    if (!groups.has(code)) groups.set(code, []);
    groups.get(code).push(item);
  }
  const common = COMMON_OCCUPATIONS.map(soc => bySoc.get(soc)).filter(Boolean);
  return [
    ...(common.length ? [{ label: 'Common on H-1B and PERM filings', items: common }] : []),
    ...[...groups].sort(([a], [b]) => a.localeCompare(b)).map(([code, group]) => ({ label: `${code} · ${t(SOC_GROUPS[code] || 'Other')}`, items: group })),
  ];
}
