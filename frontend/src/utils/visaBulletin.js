// Employment-based Visa Bulletin cutoffs, as USCIS copies them each month, and a reading
// of one priority date against them. USCIS's page for a month copies one chart, the one it
// designates for filing adjustment of status applications: Final Action Dates (when a
// green card can be approved) or Dates for Filing (when the application can be filed).
// Movement is a reading of the past, not a prediction: cutoffs can stand still or move back.
import { addDays, daysBetween, monthNumber, parseDay } from './processingTimes.js';

export const BULLETIN_URL = '/api/visa-bulletin';
export const BULLETIN_PATH = '/visa-bulletin';
export const STATE_KEYS = ['category', 'country', 'pd'];
export const CHARTS = ['final', 'filing'];

export const CATEGORIES = [
  { key: 'EB2', param: 'eb2', label: 'EB-2: advanced degree or exceptional ability', short: 'EB-2', perm: true },
  { key: 'EB3', param: 'eb3', label: 'EB-3: skilled worker or professional', short: 'EB-3', perm: true },
  { key: 'EW', param: 'eb3-other', label: 'EB-3: other workers', short: 'EB-3 other workers', perm: true },
  { key: 'EB1', param: 'eb1', label: 'EB-1: priority workers', short: 'EB-1', perm: false },
];
export const COUNTRIES = [
  { key: 'ALL', param: 'all', label: 'All other countries' },
  { key: 'CN', param: 'china', label: 'China (mainland-born)' },
  { key: 'IN', param: 'india', label: 'India' },
  { key: 'MX', param: 'mexico', label: 'Mexico' },
  { key: 'PH', param: 'philippines', label: 'Philippines' },
  { key: 'ESGH', param: 'central-america', label: 'El Salvador, Guatemala and Honduras' },
  { key: 'VN', param: 'vietnam', label: 'Vietnam' },
];
export const categoryOf = key => CATEGORIES.find(item => item.key === key || item.param === key) || CATEGORIES[0];
export const countryOf = key => COUNTRIES.find(item => item.key === key || item.param === key) || COUNTRIES[0];

// URL state: ?category=eb3&country=india&pd=2014-05-01
export function readState(params) {
  const pd = params.get('pd');
  return { category: categoryOf(params.get('category')).key, country: countryOf(params.get('country')).key, pd: parseDay(pd) ? pd : '' };
}
export function writeState({ category, country, pd }) {
  const params = new URLSearchParams();
  if (category && category !== CATEGORIES[0].key) params.set('category', categoryOf(category).param);
  if (country && country !== 'ALL') params.set('country', countryOf(country).param);
  if (pd) params.set('pd', pd);
  return params;
}

const isDate = value => Boolean(parseDay(value));
export const monthOf = number => `${Math.floor(number / 12)}-${String(number % 12 + 1).padStart(2, '0')}`;
export const addMonths = (month, count) => monthOf(monthNumber(month) + count);
// Visa numbers are allotted by fiscal year, which starts in October.
export const fiscalYear = month => Number(month.slice(0, 4)) + (Number(month.slice(5, 7)) >= 10 ? 1 : 0);

// A cutoff for one chart, category and country of birth in one month. A country without
// its own column that month is charged to "all other countries".
export function cutoffOf(entry, chart, category, country) {
  const row = entry?.[chart]?.[category];
  if (!row) return undefined;
  if (row[country] !== undefined) return row[country];
  return entry.columns?.includes(country) ? undefined : row.ALL;
}
// Every month with a cutoff on one chart, oldest first.
export const seriesOf = (data, chart, category, country) => (data?.months || [])
  .map(entry => ({ month: entry.month, value: cutoffOf(entry, chart, category, country) })).filter(point => point.value !== undefined);
// The countries the newest month lists.
export const countriesFor = data => {
  const columns = data?.months?.at(-1)?.columns || ['ALL'];
  return COUNTRIES.filter(country => columns.includes(country.key));
};

// Whether a priority date is current against a cutoff: "C" means every date is; "U" means
// none is; otherwise the priority date must be earlier than the cutoff.
export const isCurrent = (value, pd) => value === 'C' || (isDate(value) && pd < value);

// How fast a chart's cutoff moved: days of priority dates per calendar month, between the
// newest date on it and the earliest date in the window before it (at least half the window).
export function paceOf(points, windowMonths) {
  const dated = points.filter(point => isDate(point.value));
  const end = dated.at(-1);
  if (!end) return null;
  const start = dated.find(point => monthNumber(point.month) >= monthNumber(end.month) - windowMonths);
  const months = monthNumber(end.month) - monthNumber(start.month);
  if (months < windowMonths / 2) return null;
  return { windowMonths, from: start, to: end, months, daysPerMonth: daysBetween(start.value, end.value) / months };
}

const MAX_MONTHS = 600;
// When the cutoff would pass a priority date if it kept a pace.
function reachAt(pace, pd) {
  if (!pace) return null;
  const remaining = daysBetween(pace.to.value, pd);
  if (remaining < 0) return { month: pace.to.month, months: 0, pace };
  if (pace.daysPerMonth <= 0) return { month: null, months: null, stalled: true, pace };
  const months = Math.ceil(remaining / pace.daysPerMonth);
  return months > MAX_MONTHS ? { month: null, months, tooFar: true, pace } : { month: addMonths(pace.to.month, months), months, pace };
}

// The newest month's cutoff for one chart: the newest value, and, when that is "U", the
// newest date before it.
function latestOn(points) {
  const latest = points.at(-1);
  if (!latest) return null;
  const dated = [...points].reverse().find(point => point.value !== 'U');
  return { ...latest, known: latest.value === 'U' ? dated || null : latest };
}

// A reading of one priority date: whether the application can be filed under the chart
// USCIS designates for the newest month, where Final Action Dates stand, and when they
// would reach the date at the pace of the last one and three years.
export function timeline(data, { category, country, pd, today }) {
  if (!pd) return null;
  if (!parseDay(pd)) return { error: 'Enter a full date.' };
  if (pd > today) return { error: 'Enter a date on or before today.' };
  if (pd < '1990-01-01') return { error: 'Enter a date from 1990 or later.' };
  const newest = data?.months?.at(-1);
  if (!newest) return null;
  const designated = [...CHARTS, 'unknown'].map(chart => ({ chart, value: cutoffOf(newest, chart, category, country) })).find(item => item.value !== undefined) || null;
  const finalPoints = seriesOf(data, 'final', category, country);
  const final = latestOn(finalPoints);
  const result = {
    pd, today, waited: daysBetween(pd, today), month: newest.month, bulletinUrl: newest.bulletinUrl,
    filing: designated && { ...designated, current: isCurrent(designated.value, pd) },
    // Final Action Dates from an earlier month than the newest; from an earlier fiscal year,
    // they may have reset since.
    final: final && { ...final, current: final.known ? isCurrent(final.known.value, pd) : false, stale: final.month !== newest.month,
      earlierYear: fiscalYear(final.month) < fiscalYear(newest.month) },
    paces: [],
  };
  if (result.final?.known && !result.final.current && isDate(result.final.known.value)) {
    result.final.behindDays = daysBetween(result.final.known.value, pd);
    result.paces = [12, 36].map(window => reachAt(paceOf(finalPoints, window), pd)).filter(Boolean)
      // Two windows that start at the same point are the same reading.
      .filter((item, index, all) => index === 0 || item.pace.from.month !== all[0].pace.from.month);
  }
  return result;
}

// The PERM step of the timeline: when DOL's recent average would decide a PERM filed on
// the priority date. Only for categories that need one.
export function permStep(processing, pd, today) {
  const averages = processing?.flag?.perm?.averageDays || [];
  const average = averages.filter(row => /analyst review/i.test(row.queue)).find(row => row.periodDays === 30) || averages[0];
  if (!average || !parseDay(pd)) return null;
  const expected = addDays(pd, average.days);
  return { days: average.days, asOf: processing.flag.perm.averageDaysAsOf, expected, past: expected <= today };
}

// How each cutoff in the newest month moved since the previous month that gave the same
// chart: { months, direction } with months of priority dates, or null when either is not a date.
export function changeOf(data, chart, category, country, month) {
  const points = seriesOf(data, chart, category, country);
  const index = points.findIndex(point => point.month === month);
  if (index <= 0) return null;
  const [before, now] = [points[index - 1], points[index]];
  if (now.value === before.value) return { months: 0, since: before.month };
  if (!isDate(now.value) || !isDate(before.value)) return { months: null, since: before.month, from: before.value };
  return { months: Math.round(daysBetween(before.value, now.value) / (365.25 / 12) * 10) / 10, since: before.month };
}

// The newest month that gave each chart for most cells.
export function latestChart(data, chart) {
  return [...(data?.months || [])].reverse().find(entry => Object.keys(entry[chart] || {}).length >= 3) || null;
}

// The years between each bulletin month and its cutoff, for the chart: how far back a
// priority date had to be to be current. "C" is no wait; "U" has no point.
export function chartRows(data, category, country, formatMonth) {
  return (data?.months || []).map(entry => {
    const values = {}, cutoffs = {};
    for (const chart of CHARTS) {
      const value = cutoffOf(entry, chart, category, country);
      if (value === undefined) continue;
      cutoffs[chart] = value;
      if (value === 'C') values[chart] = 0;
      else if (isDate(value)) values[chart] = Math.max(0, daysBetween(value, `${entry.month}-01`) / 365.25);
    }
    return { key: entry.month, label: formatMonth(entry.month, 'short'), title: formatMonth(entry.month), values, cutoffs };
  });
}
