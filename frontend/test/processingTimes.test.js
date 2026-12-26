import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays, chartRows, daysBetween, estimate, formatMonth, latestMeasured, queuePace, readState, remainingTable, writeState,
} from '../src/utils/processingTimes.js';
import { getPageSEO, PUBLIC_PATHS } from '../src/utils/seo.js';
import { activeNavItem } from '../src/utils/navigation.js';

const month = (key, p50, extra = {}) => ({ month: key, count: 1000, measured: 1000, unmeasured: 0, p10: p50 - 20, p25: p50 - 10, p50, p75: p50 + 10, p90: p50 + 25, mean: p50, ...extra });
const data = {
  flag: {
    pwd: {
      asOf: '2026-11-30',
      queues: [{ queue: 'PERM', oews: '2026-08', nonOews: '2026-07' }, { queue: 'H-1B', oews: '2026-08', nonOews: '2026-07' }],
      remaining: [{ queue: 'PERM', months: [{ month: '2026-06', count: 7 }, { month: '2026-07', count: 100 }, { month: '2026-08', count: 5090 }, { month: '2026-09', count: 14365 }] }],
    },
    perm: { averageDaysAsOf: '2026-11-30', averageDays: [{ queue: 'Analyst Review', periodDays: 90, days: 315 }, { queue: 'Analyst Review', periodDays: 30, days: 300 }, { queue: 'Analyst Review', periodDays: 180, days: 360 }] },
  },
  history: [
    { pwdAsOf: '2026-08-31', pwdQueues: [{ queue: 'PERM', oews: '2026-05' }] },
    { pwdAsOf: '2026-11-30', pwdQueues: [{ queue: 'PERM', oews: '2026-08' }] },
  ],
  disclosures: {
    perm: { queues: { PERM: [month('2026-08', 334), month('2026-09', 302)] } },
    pwd: { queues: { PERM: [month('2026-08', 98), month('2026-09', 99), month('2026-10', 99, { incomplete: true })] } },
  },
};

test('calendar arithmetic in whole UTC days', () => {
  assert.equal(addDays('2026-03-15', 300), '2027-01-09');
  assert.equal(daysBetween('2024-02-28', '2024-03-01'), 2);
});

test('PERM: DOL’s 30-day average leads, with the spread of recently decided cases', () => {
  const result = estimate(data, { type: 'perm', filed: '2026-03-15', today: '2026-12-18' });
  assert.equal(result.elapsed, 278);
  assert.equal(result.dol.days, 300);
  assert.equal(result.dol.periodDays, 30);
  assert.equal(result.dol.expected, '2027-01-09');
  assert.deepEqual(result.dol.averages.map(row => row.periodDays), [30, 90, 180]);
  assert.equal(result.recent.month, '2026-09');
  assert.equal(result.recent.typical, addDays('2026-03-15', 302));
  assert.equal(result.recent.early, addDays('2026-03-15', 292));
  assert.equal(result.overdue, false);
  assert.equal(estimate(data, { type: 'perm', filed: '2025-01-02', today: '2026-12-18' }).overdue, true);
});

test('PWD: queue position, requests ahead and the queue’s pace', () => {
  const ahead = estimate(data, { type: 'pwd-perm', filed: '2026-10-05', today: '2026-12-18' });
  assert.equal(ahead.dol.processing, '2026-08');
  assert.equal(ahead.dol.gap, 2);
  assert.equal(ahead.dol.position, 'ahead');
  assert.equal(ahead.dol.waitingBefore, 7 + 100 + 5090 + 14365);
  assert.equal(ahead.dol.waitingSame, null);
  assert.equal(ahead.dol.listedThrough, '2026-09');
  // Three receipt months in three calendar months: one month per month.
  assert.ok(Math.abs(ahead.dol.pace.monthsPerMonth - 1) < 0.02);
  assert.equal(ahead.dol.reach.slice(0, 7), '2027-01');
  assert.equal(ahead.dol.reachBasis, 'pace');
  assert.equal(ahead.dol.lag, 3);
  // The incomplete October month is not the basis; September is.
  assert.equal(ahead.recent.month, '2026-09');

  const current = estimate(data, { type: 'pwd-perm', filed: '2026-08-20', today: '2026-12-18' });
  assert.equal(current.dol.position, 'current');
  assert.equal(current.dol.waitingBefore, 107);
  assert.equal(current.dol.waitingSame, 5090);
  assert.equal(current.dol.reach, null);
  assert.equal(estimate(data, { type: 'pwd-perm', filed: '2026-06-02', today: '2026-12-18' }).dol.position, 'past');
  // Other wage sources (surveys, union contracts) have their own receipt month.
  assert.equal(estimate(data, { type: 'pwd-perm', filed: '2026-08-20', source: 'nonOews', today: '2026-12-18' }).dol.position, 'ahead');
  // No disclosure months for H-1B requests in this data: the queue still answers.
  const h1b = estimate(data, { type: 'pwd-h1b', filed: '2026-09-01', today: '2026-12-18' });
  assert.equal(h1b.recent, null);
  assert.equal(h1b.dol.waitingBefore, null);
  // No pace yet for this queue: assume DOL stays three months behind.
  assert.equal(h1b.dol.reachBasis, 'lag');
  assert.equal(h1b.dol.reach, addDays('2026-11-30', Math.round(365.25 / 12)));
});

test('inputs that cannot be estimated', () => {
  assert.equal(estimate(data, { type: 'perm', filed: '', today: '2026-12-18' }), null);
  assert.equal(estimate(data, { type: 'perm', filed: '2026-12-19', today: '2026-12-18' }).error, 'Enter a date on or before today.');
  assert.equal(estimate(data, { type: 'perm', filed: '2009-12-31', today: '2026-12-18' }).error, 'Enter a date from 2010 or later.');
  assert.equal(estimate(data, { type: 'perm', filed: '2026-02-30', today: '2026-12-18' }).error, 'Enter a full date.');
  assert.equal(estimate({}, { type: 'perm', filed: '2026-03-15', today: '2026-12-18' }).dol, null);
});

test('a queue pace needs two snapshots about six weeks apart', () => {
  assert.equal(queuePace(data.history.slice(0, 1), 'PERM'), null);
  assert.equal(queuePace([{ pwdAsOf: '2026-10-31', pwdQueues: [{ queue: 'PERM', oews: '2026-07' }] }, data.history[1]], 'PERM'), null);
  assert.equal(queuePace(data.history, 'H-2B'), null);
});

test('URL state, tables and charts', () => {
  assert.deepEqual(readState(new URLSearchParams('type=pwd-h1b&filed=2026-04-01&source=other')), { type: 'pwd-h1b', filed: '2026-04-01', source: 'nonOews' });
  assert.deepEqual(readState(new URLSearchParams('type=nope&filed=2026-04-31')), { type: 'perm', filed: '', source: 'oews' });
  assert.equal(writeState({ type: 'perm', filed: '2026-04-01', source: 'nonOews' }).toString(), 'filed=2026-04-01');
  assert.equal(writeState({ type: 'pwd-perm', filed: '', source: 'nonOews' }).toString(), 'type=pwd-perm&source=other');
  const table = remainingTable({ remaining: [{ queue: 'PERM', months: [{ month: '2026-07', count: 1 }] }, { queue: 'H-1B', months: [{ month: '2026-08', count: 2 }] }] });
  assert.deepEqual(table, { queues: ['PERM', 'H-1B'], rows: [{ month: '2026-07', counts: [1, null] }, { month: '2026-08', counts: [null, 2] }] });
  const rows = chartRows(data.disclosures.pwd.queues.PERM);
  assert.deepEqual(rows.map(row => [row.key, row.label, row.incomplete]), ['08', '09', '10'].map(number => [`2026-${number}`, new Date(`2026-${number}-01T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' }), number === '10']));
  assert.equal(formatMonth('2026-09'), 'September 2026');
  const gap = chartRows([month('2025-09', 458), month('2025-10', null, { p50: null, count: 1 }), month('2025-11', 495)]);
  assert.deepEqual(gap.map(row => row.values), [{ p50: 458, p90: 483 }, {}, { p50: 495, p90: 520 }]);
  assert.equal(latestMeasured([month('2026-08', 90), month('2026-09', null, { p50: null })]).month, '2026-08');
});

test('the page is public, indexed when empty, and in the Timelines navigation', () => {
  assert.ok(PUBLIC_PATHS.includes('/processing-times'));
  const page = getPageSEO('/processing-times');
  assert.equal(page.robots, 'index, follow');
  assert.match(page.title, /PERM/);
  assert.equal(getPageSEO('/processing-times', '?filed=2026-03-01').robots, 'noindex, follow');
  assert.equal(activeNavItem('/processing-times').group, 'timelines');
});
