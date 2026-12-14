import { test } from 'node:test';
import assert from 'node:assert/strict';
import { oddsBand, resolvedWorksite, salaryBand, searchParams, track, trackDirectorySearch } from '../src/utils/analytics.js';

function capture(t) {
  const calls = [];
  globalThis.window = { gtag: (...args) => calls.push(args), navigator: {} };
  t.after(() => { delete globalThis.window; });
  return calls;
}

test('tracking tolerates SSR, absent tags, opt-outs and throwing scripts', t => {
  track('search');
  const calls = capture(t);
  const tag = window.gtag;
  delete window.gtag;
  track('search');
  window.gtag = () => { throw new Error('blocked'); };
  track('search');
  window.gtag = tag;
  window.navigator.doNotTrack = '1';
  track('search');
  window.navigator = { globalPrivacyControl: true };
  track('search');
  window.navigator = {};
  window['ga-disable-G-FTJ2GBZKEC'] = true;
  track('search');
  assert.equal(calls.length, 0);
  window['ga-disable-G-FTJ2GBZKEC'] = false;
  track('search');
  assert.equal(calls.length, 1);
});

test('trims, limits Unicode strings and drops empty, unsafe and non-finite values before sending', t => {
  const calls = capture(t);
  track('search', {
    a: '', b: '  \n ', c: null, d: undefined, e: NaN, f: Infinity,
    email: 'x'.repeat(100) + '@example.com', handle: '@lab',
    phone: 'call +1 (212) 555-0123', local: '555.0123', mobile: '2125550123',
    international: '020 7946 0123', combined: 'A-24123-45678 | 212-555-5555',
    employer: '  Acme  ', job_title: '  ' + '🧪'.repeat(101), result_count: 0,
    search_term: 'I-200-26001-100000 | P-100-26092-123456 | A-24123-45678',
  });
  assert.deepEqual(calls, [['event', 'search', {
    employer: 'Acme', job_title: '🧪'.repeat(100), result_count: 0,
    search_term: 'I-200-26001-100000 | P-100-26092-123456 | A-24123-45678',
  }]]);
});

test('only consecutive identical cleaned events within two seconds are ignored, regardless of key order', t => {
  const calls = capture(t);
  let now = 100000;
  t.mock.method(Date, 'now', () => now);
  track('search', { employer: 'Acme ', result_count: 1, empty: '' });
  now += 1999;
  track('search', { result_count: 1, employer: 'Acme' });
  assert.equal(calls.length, 1);
  now++;
  track('search', { employer: 'Acme', result_count: 1 });
  track('search', { employer: 'Acme', result_count: 2 });
  track('other', { employer: 'Acme', result_count: 2 });
  track('search', { employer: 'Acme', result_count: 2 });
  assert.equal(calls.length, 5);
});

test('case search sends only registered dimensions and numeric counts and years', t => {
  const calls = capture(t);
  track('search', searchParams('perm', {
    employer: ' Acme ', jobTitle: 'Developer', worksite: '  ', location: 'HQ',
    caseNumber: 'A-24123-45678', year: '2025', worksiteState: 'WA',
  }, 0));
  assert.deepEqual(calls[0], ['event', 'search', {
    search_tool: 'perm', search_term: 'Acme | Developer | HQ | A-24123-45678',
    employer: 'Acme', job_title: 'Developer', filter_year: 2025, worksite_state: 'WA', result_count: 0,
  }]);
});

test('directory totals distinguish empty, paginated and failed counts', async t => {
  const calls = capture(t);
  const request = t.mock.method(globalThis, 'fetch', async url => {
    assert.equal(url, '/api/employers?q=Lab&count=only');
    return Response.json({ totalCount: 129 });
  });
  const search = hasNextPage => trackDirectorySearch('employers', 'Lab', { page: 1, employers: [], hasNextPage }, '/api/employers?q=Lab');
  await search(false);
  assert.equal(request.mock.callCount(), 0);
  await search(true);
  request.mock.mockImplementation(async () => { throw new Error('offline'); });
  await search(true);
  assert.deepEqual(calls.map(call => call[2].result_count), [0, 129]);
});

test('ZIP lookups prefer the county and then the wage area', () => {
  const area = { name: 'San Jose, CA' };
  assert.equal(resolvedWorksite({ place: { label: 'ZIP 95110 · Santa Clara County, CA' }, area }), 'Santa Clara County, CA');
  assert.equal(resolvedWorksite({ place: { label: 'ZIP 95110' }, area }), area.name);
});

test('salary and odds buckets include their lower boundary', () => {
  assert.deepEqual([59999, 60000, 80000, 100000, 125000, 150000, 200000, 500000].map(salaryBand),
    ['<60k', '60-80k', '80-100k', '100-125k', '125-150k', '150-200k', '200k+', '200k+']);
  assert.deepEqual([0, 9.9, 10, 20, 30, 40, 49.9, 50, 100].map(oddsBand),
    ['0-10%', '0-10%', '10-20%', '20-30%', '30-40%', '40-50%', '40-50%', '50%+', '50%+']);
});
