import { test } from 'node:test';
import assert from 'node:assert/strict';
import { caseTiming, employerTimingRows, formatShare, isDecided, pwdQueueOf } from '../src/utils/processingTimes.js';

const month = (key, p50, extra = {}) => ({ month: key, count: 500, measured: 500, unmeasured: 0, p10: p50 - 40, p25: p50 - 20, p50, p75: p50 + 20, p90: p50 + 50, mean: p50, ...extra });
const data = { disclosures: {
  perm: { queues: { PERM: [month('2026-07', 380), month('2026-08', 390), month('2026-09', 400)] } },
  pwd: { queues: { 'H-1B': [month('2026-08', 98), { month: '2026-09', count: 12, measured: 12, p50: null }] } },
} };
const perm = (elapsed, extra = {}) => caseTiming(data, { program: 'perm', status: 'Certified', decided: '2026-09-15T00:00:00.000Z', elapsed, ...extra });

test('a decided case is placed among the cases decided the same month', () => {
  assert.equal(perm(412).position, 'typical');
  assert.equal(perm(412).difference, 12);
  assert.equal(perm(412).kind.key, 'perm');
  assert.equal(perm(355).position, 'fastest');
  assert.equal(perm(370).position, 'faster');
  assert.equal(perm(430).position, 'slower');
  assert.equal(perm(451).position, 'slowest');
  // Expired certifications and denials are decisions; withdrawals and missing dates are not.
  assert.equal(perm(400, { status: ' CERTIFIED-EXPIRED ' }).position, 'typical');
  assert.equal(perm(400, { status: 'Denied' }).position, 'typical');
  assert.equal(perm(400, { status: 'Withdrawn' }), null);
  assert.equal(perm(null), null);
  assert.equal(caseTiming(data, { program: 'h1b', status: 'Certified', decided: '2026-09-01', elapsed: 5 }), null);
});

test('a month outside the summary or with too few cases is reported, not compared', () => {
  const outside = perm(400, { decided: '2023-01-10T00:00:00.000Z' });
  assert.equal(outside.entry, null);
  assert.deepEqual(outside.coverage, { from: '2026-07', to: '2026-09' });
  const pwd = caseTiming(data, { program: 'pwd', status: 'Determination Issued', visa: 'E-3 Australian', decided: '2026-09-02T00:00:00.000Z', elapsed: 90 });
  assert.equal(pwd.queue, 'H-1B');
  assert.equal(pwd.kind.key, 'pwd-h1b');
  assert.equal(pwd.position, null);
  assert.equal(caseTiming(data, { program: 'pwd', status: 'Determination Issued', visa: 'PERM', decided: '2026-09-02', elapsed: 90 }), null, 'no PERM queue in this data');
  assert.equal(caseTiming(data, { program: 'pwd', status: 'Redetermination Affirmed', visa: 'H-1B', decided: '2026-08-02', elapsed: 90 }), null);
});

test('PWD queues, decided statuses and shares follow the disclosure summary', () => {
  assert.deepEqual(['PERM', 'H-1B1 Chile', 'e-3', 'H-2B', 'CW-1', 'H-2A', ''].map(pwdQueueOf), ['PERM', 'H-1B', 'H-1B', 'H-2B', 'CW-1', null, null]);
  assert.equal(isDecided('pwd', 'determination issued'), true);
  assert.equal(isDecided('perm', 'Certified-Withdrawn'), false);
  assert.equal(formatShare(3, 120), '2.5%');
  assert.equal(formatShare(30, 120), '25%');
  assert.equal(formatShare(0, 0), '—');
});

test('employer rows pair each queue with the national figure, largest first', () => {
  const rows = employerTimingRows({ queues: { PERM: { count: 4 }, 'H-1B': { count: 40, p50: 97 }, 'H-2B': { count: 0 } }, national: { 'H-1B': { p50: 98 } } }, 'pwd');
  assert.deepEqual(rows.map(row => row.queue), ['H-1B', 'PERM']);
  assert.equal(rows[0].national.p50, 98);
  assert.equal(rows[0].kind.key, 'pwd-h1b');
  assert.equal(rows[1].national, null);
  assert.deepEqual(employerTimingRows(undefined, 'perm'), []);
});
