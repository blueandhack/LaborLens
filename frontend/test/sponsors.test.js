import test from 'node:test';
import assert from 'node:assert/strict';
import { SPONSORS_PATH, readSponsorState, sponsorParams, sponsorRows, sponsorSummary } from '../src/utils/sponsors.js';
import { getPageSEO, getSponsorsSEO, PUBLIC_PATHS } from '../src/utils/seo.js';
import { activeNavItem } from '../src/utils/navigation.js';

const row = (rank, name, h1b, extra = {}) => ({ rank, name, slug: name.toLowerCase().replace(/\W+/g, '-') + '--' + String(rank).padStart(24, '0'), location: null,
  filings: { h1b, perm: 0, pwd: 0 }, pay: null, permPay: null, title: null, upper: null, ...extra });
const ranking = { from: 2024, to: 2026, updatedAt: '2026-12-27T00:00:00.000Z', employers: [
  row(1, 'Alpha Corp', 9000, { pay: { median: 120000, p25: 100000, p75: 140000, count: 8000 }, upper: { share: 0.2, known: 8000 }, filings: { h1b: 9000, perm: 300, pwd: 50 } }),
  row(2, 'Beta LLC', 5000, { pay: { median: 180000, p25: 150000, p75: 210000, count: 4000 }, upper: { share: 0.6, known: 4000 } }),
  row(3, 'Gamma Inc', 4000, { filings: { h1b: 4000, perm: 900, pwd: 0 } }),
] };

test('the ranking re-sorts by any column, with missing figures last and ties by rank', () => {
  assert.deepEqual(sponsorRows(ranking.employers).map(r => r.rank), [1, 2, 3]);
  assert.deepEqual(sponsorRows(ranking.employers, { sort: 'pay' }).map(r => r.rank), [2, 1, 3]);
  assert.deepEqual(sponsorRows(ranking.employers, { sort: 'upper' }).map(r => r.rank), [2, 1, 3]);
  assert.deepEqual(sponsorRows(ranking.employers, { sort: 'perm' }).map(r => r.rank), [3, 1, 2]);
  assert.deepEqual(sponsorRows(ranking.employers, { permOnly: true }).map(r => r.rank), [1, 3]);
  assert.deepEqual(sponsorRows(ranking.employers, { query: 'beta' }).map(r => r.rank), [2]);
  assert.deepEqual(sponsorSummary(ranking.employers), { count: 3, total: 18000, withPerm: 2, leader: ranking.employers[0] });
});

test('ranking views live in the address, and unknown values fall back to the default', () => {
  const state = readSponsorState(new URLSearchParams('sort=pay&q=%20beta%20&perm=1'));
  assert.deepEqual(state, { sort: 'pay', query: 'beta', permOnly: true });
  assert.equal(sponsorParams(state).toString(), 'sort=pay&q=beta&perm=1');
  assert.deepEqual(readSponsorState(new URLSearchParams('sort=nope')), { sort: 'h1b', query: '', permOnly: false });
  assert.equal(sponsorParams({ sort: 'h1b', query: '', permOnly: false }).toString(), '');
});

test('the default ranking is indexed with its years and leaders; sorted views are not', () => {
  assert.ok(PUBLIC_PATHS.includes(SPONSORS_PATH));
  assert.equal(activeNavItem(SPONSORS_PATH).label, 'Top sponsors');
  assert.equal(activeNavItem('/employers/alpha-corp--' + '0'.repeat(24)).label, 'Employers');
  const seo = getSponsorsSEO(ranking);
  assert.equal(seo.title, 'Top 3 H-1B Sponsors 2024–2026: Filings, Salaries & Green Cards | LaborLens');
  assert.equal(seo.description, 'The 3 employers with the most H-1B filings since 2024, led by Alpha Corp, Beta LLC and Gamma Inc (9,000 filings). Median offered salaries, wage levels III–IV and PERM green card filings, from DOL disclosures.');
  assert.equal(seo.robots, 'index, follow');
  assert.equal(seo.canonical, 'https://laborlens.fyi' + SPONSORS_PATH);
  const list = seo.structuredData['@graph'].find(item => item['@type'] === 'ItemList');
  assert.deepEqual(list.itemListElement[0], { '@type': 'ListItem', position: 1, name: 'Alpha Corp', url: 'https://laborlens.fyi/employers/' + ranking.employers[0].slug });
  const sorted = getSponsorsSEO(ranking, '?sort=pay');
  assert.equal(sorted.robots, 'noindex, follow'); assert.equal(sorted.canonical, null); assert.equal(sorted.structuredData, null);
  assert.equal(getSponsorsSEO({ from: 2024, to: 2026, employers: [] }).robots, 'noindex, follow');
  assert.match(getPageSEO(SPONSORS_PATH).title, /^Top H-1B Sponsors/);
});
