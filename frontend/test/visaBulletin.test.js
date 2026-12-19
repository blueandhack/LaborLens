import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addMonths, changeOf, chartRows, countriesFor, cutoffOf, fiscalYear, isCurrent, latestChart, paceOf, permStep, readState, seriesOf, timeline, writeState,
} from '../src/utils/visaBulletin.js';
import { getPageSEO, PUBLIC_PATHS } from '../src/utils/seo.js';
import { activeNavItem } from '../src/utils/navigation.js';

const COLUMNS = ['ALL', 'CN', 'IN', 'MX', 'PH'];
// EB-2 India Final Action Dates move one month per bulletin from January 2012 (January 2024
// bulletin) to September 2026, except a hole USCIS filled with Dates for Filing; then the
// new fiscal year's pages copy Dates for Filing.
function bulletin() {
  const months = [];
  for (let index = 0; index < 36; index++) {
    const month = addMonths('2024-01', index);
    const entry = { month, url: `https://www.uscis.gov/${month}`, bulletinUrl: `https://travel.state.gov/${month}`, columns: COLUMNS, final: {}, filing: {}, unknown: {} };
    const indiaFinal = `${addMonths('2012-01', index)}-01`;
    if (month >= '2026-10' || month === '2025-03') entry.filing = { EB2: { ALL: '2026-03-15', CN: '2023-01-01', IN: addMonths('2015-01', index - 33) + '-15', MX: 'C', PH: 'C' }, EB3: { ALL: 'C', IN: '2015-01-15' }, EW: { ALL: 'C' } };
    else entry.final = { EB2: { ALL: 'C', CN: '2021-09-01', IN: month === '2026-09' ? 'U' : indiaFinal, MX: 'C', PH: 'C' }, EB3: { ALL: 'C', IN: '2014-01-01' }, EW: { ALL: 'C' } };
    months.push(entry);
  }
  return { source: { url: 'https://www.uscis.gov/index', stateUrl: 'https://travel.state.gov/' }, months };
}
const data = bulletin();

test('URL state keeps readable parameters and drops defaults', () => {
  const state = readState(new URLSearchParams('category=eb3-other&country=india&pd=2014-05-01'));
  assert.deepEqual(state, { category: 'EW', country: 'IN', pd: '2014-05-01' });
  assert.equal(writeState(state).toString(), 'category=eb3-other&country=india&pd=2014-05-01');
  assert.equal(writeState({ category: 'EB2', country: 'ALL', pd: '' }).toString(), '');
  assert.deepEqual(readState(new URLSearchParams('category=x&country=y&pd=2014-02-30')), { category: 'EB2', country: 'ALL', pd: '' });
});

test('cutoffs, fallbacks and what counts as current', () => {
  assert.equal(cutoffOf(data.months[0], 'final', 'EB2', 'IN'), '2012-01-01');
  // A country without its own column is charged to all other countries.
  assert.equal(cutoffOf(data.months[0], 'final', 'EB2', 'VN'), 'C');
  // A country with a column but no figure has none.
  assert.equal(cutoffOf(data.months[0], 'final', 'EB3', 'CN'), undefined);
  assert.equal(cutoffOf(data.months[0], 'filing', 'EB2', 'IN'), undefined);
  assert.equal(isCurrent('C', '2026-01-01'), true);
  assert.equal(isCurrent('U', '2001-01-01'), false);
  assert.equal(isCurrent('2015-01-15', '2015-01-14'), true);
  assert.equal(isCurrent('2015-01-15', '2015-01-15'), false);
  assert.deepEqual(countriesFor(data).map(country => country.key), COLUMNS);
  assert.equal(fiscalYear('2026-09'), 2026);
  assert.equal(fiscalYear('2026-10'), 2027);
});

test('pace: days of priority dates per month over a window, from the newest date', () => {
  const points = seriesOf(data, 'final', 'EB2', 'IN');
  const year = paceOf(points, 12);
  assert.equal(year.to.month, '2026-08');
  assert.equal(year.from.month, '2025-08');
  assert.equal(year.months, 12);
  assert.ok(Math.abs(year.daysPerMonth - 365 / 12) < 1);
  assert.equal(paceOf(points.slice(-3), 12), null);
  assert.equal(paceOf([{ month: '2026-01', value: 'C' }], 12), null);
});

test('timeline: filing under the designated chart, and stale Final Action Dates', () => {
  const result = timeline(data, { category: 'EB2', country: 'IN', pd: '2015-03-01', today: '2026-12-18' });
  assert.equal(result.month, '2026-12');
  assert.deepEqual(result.filing, { chart: 'filing', value: '2015-03-15', current: true });
  // September's "U" falls back to August's date, from the previous fiscal year.
  assert.equal(result.final.month, '2026-09');
  assert.equal(result.final.value, 'U');
  assert.deepEqual(result.final.known, { month: '2026-08', value: '2014-08-01' });
  assert.equal(result.final.stale, true);
  assert.equal(result.final.earlierYear, true);
  assert.equal(result.final.current, false);
  assert.equal(result.final.behindDays, 212);
  // One month a month over both windows: seven months from August 2026.
  assert.deepEqual(result.paces.map(item => [item.pace.windowMonths, item.month]), [[12, '2027-03'], [36, '2027-03']]);
  assert.equal(result.waited, 4310);
  const later = timeline(data, { category: 'EB2', country: 'IN', pd: '2020-01-01', today: '2026-12-18' });
  assert.equal(later.filing.current, false);
  assert.equal(later.paces[0].month, '2032-02');
  const row = timeline(data, { category: 'EB2', country: 'ALL', pd: '2025-01-01', today: '2026-12-18' });
  assert.equal(row.final.current, true);
  assert.deepEqual(row.paces, []);
});

test('timeline: stalled and backward cutoffs, and input errors', () => {
  const stalled = structuredClone(data);
  for (const entry of stalled.months) if (entry.final.EB3) entry.final.EB3.IN = '2014-01-01';
  const result = timeline(stalled, { category: 'EB3', country: 'IN', pd: '2016-01-01', today: '2026-12-18' });
  assert.ok(result.paces.length >= 1 && result.paces.every(item => item.stalled));
  assert.deepEqual(timeline(data, { category: 'EB2', country: 'IN', pd: '2027-01-01', today: '2026-12-18' }), { error: 'Enter a date on or before today.' });
  assert.deepEqual(timeline(data, { category: 'EB2', country: 'IN', pd: '1989-12-31', today: '2026-12-18' }), { error: 'Enter a date from 1990 or later.' });
  assert.deepEqual(timeline(data, { category: 'EB2', country: 'IN', pd: '2026-02-30', today: '2026-12-18' }), { error: 'Enter a full date.' });
  assert.equal(timeline(data, { category: 'EB2', country: 'IN', pd: '', today: '2026-12-18' }), null);
});

test('changes, latest charts, chart rows and the PERM step', () => {
  assert.deepEqual(changeOf(data, 'filing', 'EB2', 'IN', '2026-12'), { months: 0.9, since: '2026-11' });
  assert.deepEqual(changeOf(data, 'final', 'EB2', 'MX', '2026-09'), { months: 0, since: '2026-08' });
  assert.deepEqual(changeOf(data, 'final', 'EB2', 'IN', '2026-09'), { months: null, since: '2026-08', from: '2014-08-01' });
  assert.equal(changeOf(data, 'final', 'EB2', 'IN', '2024-01'), null);
  assert.equal(latestChart(data, 'final').month, '2026-09');
  assert.equal(latestChart(data, 'filing').month, '2026-12');
  const rows = chartRows(data, 'EB2', 'IN', month => month);
  assert.equal(rows.length, 36);
  assert.ok(Math.abs(rows[0].values.final - 12) < 0.01);
  assert.deepEqual(rows.find(row => row.key === '2026-09').values, {});
  assert.equal(rows.find(row => row.key === '2026-09').cutoffs.final, 'U');
  assert.equal(chartRows(data, 'EB2', 'MX', month => month)[0].values.final, 0);
  const processing = { flag: { perm: { averageDaysAsOf: '2026-11-30', averageDays: [{ queue: 'Analyst Review', periodDays: 90, days: 315 }, { queue: 'Analyst Review', periodDays: 30, days: 300 }] } } };
  assert.deepEqual(permStep(processing, '2026-03-15', '2026-12-18'), { days: 300, asOf: '2026-11-30', expected: '2027-01-09', past: false });
  assert.equal(permStep(processing, '2024-03-15', '2026-12-18').past, true);
  assert.equal(permStep(null, '2026-03-15', '2026-12-18'), null);
});

test('SEO and navigation for the Visa Bulletin page', () => {
  assert.ok(PUBLIC_PATHS.includes('/visa-bulletin'));
  const page = getPageSEO('/visa-bulletin');
  assert.match(page.title, /^Visa Bulletin/);
  assert.equal(page.canonical, 'https://laborlens.fyi/visa-bulletin');
  assert.equal(getPageSEO('/visa-bulletin', '?country=india&pd=2015-01-01').canonical, null);
  assert.equal(activeNavItem('/visa-bulletin')?.to, '/visa-bulletin');
});
