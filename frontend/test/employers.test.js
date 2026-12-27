import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getEmployerSEO, getPageSEO } from '../src/utils/seo.js';
import { readSearchState, writeSearchState } from '../src/utils/searchState.js';

test('indexable employer profiles have their own canonical identity; small, inactive and pending ones stay noindex', () => {
  const profile = { name: 'Synthropic, Inc.', slug: 'synthropic-inc--' + 'a'.repeat(24), ready: true, indexable: true, snapshotAt: '2026-11-08T00:00:00Z' };
  const seo = getEmployerSEO(profile);
  assert.match(seo.title, /Synthropic, Inc.*H1B.*PERM/, 'an older snapshot without recent pay keeps the general title');
  assert.equal(seo.canonical, 'https://laborlens.fyi/employers/' + profile.slug);
  assert.equal(seo.robots, 'index, follow');
  assert.equal(getEmployerSEO({ ...profile, indexable: false }).robots, 'noindex, follow');
  assert.equal(getEmployerSEO({ ...profile, ready: false, indexable: false }).robots, 'noindex, follow');
  assert.equal(getPageSEO('/employers').robots, 'index, follow');
  for (const query of ['?employer=synthropic', '?worksite=CA']) assert.equal(getPageSEO('/h1b', query).robots, 'noindex, follow');
});
test('exact employer selection and separate worksite/employer locations survive URL navigation', () => {
  const params = new URLSearchParams('company=Synthropic&employer=synthropic%2C+inc.&location=TX&worksite=CA&page=2&limit=48');
  const { filters, page, limit } = readSearchState(params, 'h1b');
  assert.equal(filters.employer, 'synthropic, inc.');
  assert.equal(filters.location, 'TX'); assert.equal(filters.worksite, 'CA');
  const roundTrip = writeSearchState(filters, page, limit);
  assert.equal(roundTrip.get('employer'), filters.employer); assert.equal(roundTrip.get('worksite'), 'CA');
  assert.equal(roundTrip.get('location'), 'TX'); assert.equal(roundTrip.get('page'), '2');
  const stored = ' Amazon.com Services LLC\t';
  const exact = writeSearchState({ employer: stored }, 1, 24);
  assert.equal(exact.get('employer'), stored, 'source spacing must survive profile-to-case URLs');
  assert.equal(readSearchState(exact, 'h1b').filters.employer, stored);
});

test('verified filing-name group URLs retain readable names, scope and sorting', () => {
  const group = '11ae440bbf7c49bd9884ce58';
  const query = new URLSearchParams({ employerGroup: group, company: 'INFOSYS LIMITED', sort: 'event_asc', page: '2' });
  const state = readSearchState(query, 'perm');
  assert.equal(state.filters.employerGroup, group);
  assert.equal(state.filters.employer, '');
  const written = writeSearchState(state.filters, state.page, state.limit, 'cards', query.get('sort'));
  assert.equal(written.get('employerGroup'), group); assert.equal(written.get('sort'), 'event_asc');
  assert.equal(getPageSEO('/perm', '?employerGroup=' + group).robots, 'noindex, follow');
});
test('employer titles and descriptions carry the employer’s own recent figures', () => {
  const pay = { from: 2024, count: 40, median: 152400, p25: 120000, p75: 180000, titles: [{ title: 'Data Scientist', count: 12, median: 165000 }, { title: 'Analyst', count: 8, median: 98000 }, { title: 'Intern', count: 5, median: 60000 }] };
  const profile = { name: 'Synthropic, Inc.', slug: 'synthropic-inc--' + 'a'.repeat(24), ready: true, indexable: true, summaries: {
    h1b: { pay, timeline: [{ _id: 2019, count: 400 }, { _id: 2024, count: 30 }, { _id: 2025, count: 20 }] },
    perm: { pay: { from: 2024, count: 3, titles: [] }, timeline: [{ _id: 2025, count: 3 }] } } };
  const seo = getEmployerSEO(profile);
  assert.equal(seo.title, 'Synthropic, Inc. H-1B Salaries: $152K Median | LaborLens');
  assert.equal(seo.description, 'Synthropic, Inc. filed 50 H-1B and 3 PERM applications since 2024. Median H-1B offered salary $152,400; Data Scientist $165,000, Analyst $98,000. From DOL disclosures.');
  // Too few PERM wages for a median: an employer with only PERM pay figures falls back to the general title.
  assert.match(getEmployerSEO({ ...profile, summaries: { perm: profile.summaries.perm } }).title, /Filing History/);
});
