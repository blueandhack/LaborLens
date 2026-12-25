// PWD and PERM processing times: what DOL's FLAG page says it is working on now, how
// long recently disclosed cases took, and an estimate for one case's filing date.
// Everything here is a reading of public figures, not a case's status.
export const PROCESSING_URL = '/api/processing-times';
export const PROCESSING_PATH = '/processing-times';
export const CASE_STATUS_URL = 'https://flag.dol.gov/case-status-search';
export const STATE_KEYS = ['type', 'filed', 'source'];

export const KINDS = [
  { key: 'perm', label: 'PERM labor certification', short: 'PERM', program: 'perm', queue: 'PERM' },
  { key: 'pwd-perm', label: 'Prevailing wage for a PERM case', short: 'PWD for PERM', program: 'pwd', queue: 'PERM' },
  { key: 'pwd-h1b', label: 'Prevailing wage for an H-1B case', short: 'PWD for H-1B', program: 'pwd', queue: 'H-1B' },
  { key: 'pwd-h2b', label: 'Prevailing wage for an H-2B case', short: 'PWD for H-2B', program: 'pwd', queue: 'H-2B' },
  { key: 'pwd-cw1', label: 'Prevailing wage for a CW-1 case', short: 'PWD for CW-1', program: 'pwd', queue: 'CW-1' },
];
export const kindOf = key => KINDS.find(kind => kind.key === key) || KINDS[0];

const DAY = 24 * 60 * 60 * 1000;
const MONTH_DAYS = 365.25 / 12;
const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseDay(value) {
  const match = ISO_DAY.exec(String(value || ''));
  if (!match) return null;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.getUTCMonth() === Number(match[2]) - 1 && date.getUTCDate() === Number(match[3]) ? date : null;
}
export const isoDay = date => date.toISOString().slice(0, 10);
export const localDay = (date = new Date()) => isoDay(new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())));
export const addDays = (day, days) => isoDay(new Date(parseDay(day).getTime() + Math.round(days) * DAY));
export const daysBetween = (from, to) => Math.round((parseDay(to) - parseDay(from)) / DAY);
export const monthNumber = month => { const [year, number] = String(month).split('-').map(Number); return year * 12 + number - 1; };

// URL state: ?type=pwd-perm&filed=2026-03-15&source=other
export function readState(params) {
  const type = kindOf(params.get('type')).key;
  const filed = parseDay(params.get('filed')) ? params.get('filed') : '';
  return { type, filed, source: params.get('source') === 'other' ? 'nonOews' : 'oews' };
}
export function writeState({ type, filed, source }) {
  const params = new URLSearchParams();
  if (type && type !== 'perm') params.set('type', type);
  if (filed) params.set('filed', filed);
  if (source === 'nonOews' && kindOf(type).program === 'pwd') params.set('source', 'other');
  return params;
}

export const monthsFor = (data, kind) => data?.disclosures?.[kind.program]?.queues?.[kind.queue] || [];
// The latest whole month with enough decided cases to measure.
export const latestMeasured = months => [...months].reverse().find(month => month.p50 !== null && !month.incomplete) || null;

// How many receipt months a PWD queue moved per calendar month, between the oldest and
// newest FLAG snapshots LaborLens kept (at least about six weeks apart).
export function queuePace(history, queue, source = 'oews') {
  const points = (history || []).map(entry => ({ asOf: entry.pwdAsOf, month: entry.pwdQueues?.find(row => row.queue === queue)?.[source] }))
    .filter(point => parseDay(point.asOf) && point.month);
  if (points.length < 2) return null;
  const first = points[0], last = points.at(-1);
  const span = daysBetween(first.asOf, last.asOf);
  if (span < 45) return null;
  return { monthsPerMonth: (monthNumber(last.month) - monthNumber(first.month)) / (span / MONTH_DAYS), from: first, to: last };
}

// The analyst review averages DOL publishes, by period (30, 90, 180 days).
export function permAverages(data) {
  const rows = data?.flag?.perm?.averageDays || [];
  const review = rows.filter(row => /analyst review/i.test(row.queue));
  return (review.length ? review : rows).slice().sort((a, b) => a.periodDays - b.periodDays);
}

// An estimate for a case DOL received on `filed`. `today` is the reader's local date.
export function estimate(data, { type, filed, source = 'oews', today }) {
  const kind = kindOf(type);
  if (!filed) return null;
  if (!parseDay(filed)) return { kind, error: 'Enter a full date.' };
  if (filed > today) return { kind, error: 'Enter a date on or before today.' };
  if (filed < '2010-01-01') return { kind, error: 'Enter a date from 2010 or later.' };
  const elapsed = daysBetween(filed, today);
  const basis = latestMeasured(monthsFor(data, kind));
  const recent = basis && {
    month: basis.month, measured: basis.measured, p25: basis.p25, p50: basis.p50, p75: basis.p75, p90: basis.p90,
    early: addDays(filed, basis.p25), typical: addDays(filed, basis.p50), late: addDays(filed, basis.p75), slow: addDays(filed, basis.p90),
  };
  const result = { kind, filed, today, elapsed, recent, dol: null, overdue: Boolean(recent && elapsed > recent.p90) };

  if (kind.program === 'perm') {
    const averages = permAverages(data);
    const latest = averages.find(row => row.periodDays === 30) || averages[0];
    if (latest) result.dol = { type: 'perm', asOf: data.flag.perm.averageDaysAsOf, averages, days: latest.days, periodDays: latest.periodDays, expected: addDays(filed, latest.days) };
    return result;
  }
  const pwd = data?.flag?.pwd;
  const processing = pwd?.queues?.find(row => row.queue === kind.queue)?.[source] || null;
  if (!processing) return result;
  const filedMonth = filed.slice(0, 7);
  const gap = monthNumber(filedMonth) - monthNumber(processing);
  const remaining = pwd.remaining?.find(row => row.queue === kind.queue)?.months || [];
  const pace = queuePace(data.history, kind.queue, source);
  result.dol = {
    type: 'pwd', asOf: pwd.asOf, processing, source, filedMonth, gap,
    position: gap > 0 ? 'ahead' : gap === 0 ? 'current' : 'past',
    // Requests DOL listed as still waiting from receipt months before this one.
    waitingBefore: remaining.length ? remaining.filter(row => row.month < filedMonth).reduce((sum, row) => sum + row.count, 0) : null,
    waitingSame: remaining.find(row => row.month === filedMonth)?.count ?? null,
    listedThrough: remaining.at(-1)?.month || null,
    pace,
    // How many months behind its own date DOL is working (August requests on November 30: 3).
    lag: monthNumber(pwd.asOf.slice(0, 7)) - monthNumber(processing),
  };
  // When DOL would reach this receipt month: at the pace its queue moved between the FLAG
  // pages LaborLens kept, or, before there are two, if it stays the same months behind.
  if (gap > 0) {
    const moving = pace && pace.monthsPerMonth > 0.05;
    result.dol.reach = addDays(pwd.asOf, gap / (moving ? pace.monthsPerMonth : 1) * MONTH_DAYS);
    result.dol.reachBasis = moving ? 'pace' : 'lag';
  } else {
    result.dol.reach = null;
    result.dol.reachBasis = null;
  }
  return result;
}

// Remaining PWD requests as one table: a row per receipt month, a column per queue.
export function remainingTable(pwd) {
  const queues = (pwd?.remaining || []).filter(row => row.months.length);
  const months = [...new Set(queues.flatMap(row => row.months.map(entry => entry.month)))].sort();
  return { queues: queues.map(row => row.queue), rows: months.map(month => ({ month, counts: queues.map(row => row.months.find(entry => entry.month === month)?.count ?? null) })) };
}

const dateOf = month => new Date(`${month}-01T00:00:00Z`);
export const formatMonth = (month, t, style = 'long') => month
  ? dateOf(month).toLocaleDateString(t?.locale || 'en-US', style === 'short' ? { month: 'short', year: '2-digit', timeZone: 'UTC' } : { month: 'long', year: 'numeric', timeZone: 'UTC' }) : '—';
export const formatDate = (day, t) => parseDay(day)
  ? parseDay(day).toLocaleDateString(t?.locale || 'en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '—';
export const formatNumber = (value, t) => Number.isFinite(value) ? value.toLocaleString(t?.locale || 'en-US') : '—';

// Every month stays on the axis; one with too few decided cases (such as during a
// government shutdown) has no point rather than being skipped.
export function chartRows(months, t) {
  return months.map(month => ({
    key: month.month, label: formatMonth(month.month, t, 'short'), title: formatMonth(month.month, t),
    values: month.p50 === null ? {} : { p50: month.p50, p90: month.p90 }, incomplete: Boolean(month.incomplete), month,
  }));
}

// ---------------------------------------------------------------- One case or employer

// The statuses the disclosure summary measures: withdrawn cases and redeterminations
// are left out, as the backend does.
const DECIDED = { perm: ['CERTIFIED', 'CERTIFIED-EXPIRED', 'CERTIFIED - EXPIRED', 'DENIED'], pwd: ['DETERMINATION ISSUED'] };
export const isDecided = (program, status) => (DECIDED[program] || []).includes(String(status ?? '').trim().toUpperCase());
// The FLAG queue of a PWD request's visa class (E-3 and H-1B1 requests are H-1B ones).
export function pwdQueueOf(visa) {
  const value = String(visa ?? '').trim().toUpperCase();
  return /^PERM/.test(value) ? 'PERM' : /^(H-1B|E-3)/.test(value) ? 'H-1B' : /^H-2B/.test(value) ? 'H-2B' : /^CW-1/.test(value) ? 'CW-1' : null;
}

// Where one decided case's days from receipt to decision sit among the cases decided in
// the same month and queue.
export function caseTiming(data, { program, status, visa, decided, elapsed }) {
  if (!['perm', 'pwd'].includes(program) || !isDecided(program, status) || !Number.isFinite(elapsed)) return null;
  const queue = program === 'perm' ? 'PERM' : pwdQueueOf(visa);
  const months = data?.disclosures?.[program]?.queues?.[queue];
  if (!queue || !months?.length) return null;
  const month = typeof decided === 'string' ? decided.slice(0, 7) : null;
  const kind = KINDS.find(item => item.program === program && item.queue === queue);
  const coverage = { from: months[0].month, to: months.at(-1).month };
  const entry = months.find(row => row.month === month);
  if (!entry) return { kind, queue, month, elapsed, coverage, entry: null };
  if (entry.p50 === null) return { kind, queue, month, elapsed, coverage, entry, position: null };
  const position = elapsed < entry.p10 ? 'fastest' : elapsed < entry.p25 ? 'faster'
    : elapsed <= entry.p75 ? 'typical' : elapsed <= entry.p90 ? 'slower' : 'slowest';
  return { kind, queue, month, elapsed, coverage, entry, position, difference: elapsed - entry.p50 };
}

export const POSITIONS = {
  fastest: 'Among the fastest tenth of cases decided that month.',
  faster: 'Faster than about three in four cases decided that month.',
  typical: 'Within the middle half of cases decided that month.',
  slower: 'Slower than about three in four cases decided that month.',
  slowest: 'Among the slowest tenth of cases decided that month.',
};

// A share as a percentage with one decimal below 10% ("2.4%") and none above ("13%").
export function formatShare(part, whole, t) {
  if (!whole) return '—';
  const value = part / whole * 100;
  return `${value.toLocaleString(t?.locale || 'en-US', { maximumFractionDigits: value < 10 ? 1 : 0 })}%`;
}

// An employer's PERM or PWD queues next to the national figures, largest first. A queue
// the employer has no decided cases in is left out.
export function employerTimingRows(processing, program) {
  if (!processing?.queues) return [];
  return Object.entries(processing.queues).filter(([, own]) => own.count > 0)
    .map(([queue, own]) => ({ queue, kind: KINDS.find(item => item.program === program && item.queue === queue), own, national: processing.national?.[queue] || null }))
    .sort((a, b) => b.own.count - a.own.count);
}
