import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkerPath, compareURL, formatShort, levelMet, levelName, lookupURL, matchNotes, matchOccupations, nextLevel, occupationSections, readWageState, toYearly, writeWageState } from '../src/utils/wageLevels.js';
import { getPageSEO, PUBLIC_PATHS } from '../src/utils/seo.js';
import { activeNavItem, currentPageLabel } from '../src/utils/navigation.js';
import { estimateWageLevels, isPreviewBaseline } from '../src/utils/wagePreview.js';

const SAN_JOSE = [152796.8, 187075.2, 221374.4, 255652.8];

test('the preview uses only the original July 2026 table', () => {
  const release = { id: 'OFLC_Wages_2026-27', updatedOn: '2026-07-01' };
  assert.equal(isPreviewBaseline(release), true);
  assert.equal(isPreviewBaseline({ ...release, updatedOn: '2027-02-09' }), false);
  assert.equal(isPreviewBaseline({ ...release, id: 'OFLC_Wages_2025-26' }), false);
  assert.equal(isPreviewBaseline(null), false);
});

test('preview estimates the endpoints, divides the wage gap in thirds and keeps the original offer', () => {
  const published = Object.freeze([...SAN_JOSE]);
  const projected = estimateWageLevels(published);
  // Independently fitted lognormal quantiles before rounding are $185,946 and $303,130.
  assert.ok(Math.abs(projected[0] - 185946) < 100);
  assert.ok(Math.abs(projected[3] - 303130) < 100);
  const step = (projected[3] - projected[0]) / 3;
  assert.ok(Math.abs(projected[1] - projected[0] - step) <= 100);
  assert.ok(Math.abs(projected[3] - projected[2] - step) <= 100);
  const salary = toYearly(100, 'Hour');
  assert.equal(levelMet(salary, published), 2);
  assert.equal(levelMet(salary, projected), 1);
  assert.equal(levelMet(185000, projected), 0);
  assert.equal(levelMet(320000, projected), 4);
  assert.equal(levelMet(null, projected), null);
});

test('incomplete or invalid wage ladders cannot produce a preview', () => {
  for (const levels of [null, [], [1, 2, 3], [0, 2, 3, 4], [1, 2, 3, Infinity], [1, 3, 2, 4], [2, 2, 2, 2]]) {
    assert.equal(estimateWageLevels(levels), null);
  }
});

test('reported wages convert to yearly figures', () => {
  assert.equal(toYearly(185000, 'Year'), 185000);
  assert.equal(toYearly('$73.46', 'Hour'), 152796.8);
  assert.equal(toYearly('1,000', 'Bi-Weekly'), 26000);
  assert.equal(toYearly(4000, 'Week'), 208000);
  assert.equal(toYearly(10000, 'Month'), 120000);
  assert.equal(toYearly(100, 'per fortnight'), null);
  assert.equal(toYearly('', 'Year'), null);
  assert.equal(toYearly(0, 'Year'), null);
  assert.equal(toYearly(-5, 'Hour'), null);
});

test('the level a wage meets, and the gap to the next one', () => {
  assert.equal(levelMet(150000, SAN_JOSE), 0);
  assert.equal(levelMet(152796, SAN_JOSE), 1, 'a dollar of rounding is allowed');
  assert.equal(levelMet(205000, SAN_JOSE), 2);
  assert.equal(levelMet(300000, SAN_JOSE), 4);
  assert.equal(levelMet(NaN, SAN_JOSE), null);
  assert.deepEqual(nextLevel(205000, SAN_JOSE), { level: 3, yearly: 221374.4, gap: 16374.399999999994 });
  assert.equal(nextLevel(300000, SAN_JOSE), null);
  assert.equal(levelName(0), 'Below Level I');
  assert.equal(levelName(3), 'Level III');
  assert.equal(formatShort(187075.2), '$187k');
  assert.equal(formatShort(1250000), '$1.25M');
});

test('checker state round-trips through the URL and rejects bad values', () => {
  const state = readWageState(new URLSearchParams('soc=15-1252&place=zip:95134&wage=90&unit=Hour&year=2025-26&ladder=edc'));
  assert.deepEqual(state, { soc: '15-1252', place: 'zip:95134', wage: 90, unit: 'Hour', year: '2025-26', ladder: 'edc' });
  assert.equal(writeWageState(state).toString(), 'soc=15-1252&place=zip%3A95134&wage=90&unit=Hour&year=2025-26&ladder=edc');
  assert.deepEqual(readWageState(new URLSearchParams('soc=15&place=zip:1&wage=-1&unit=Day&year=2025&ladder=x')),
    { soc: '', place: '', wage: null, unit: 'Year', year: '', ladder: 'alc' });
  assert.equal(writeWageState({ soc: '15-1252', unit: 'Hour', ladder: 'alc' }).toString(), 'soc=15-1252', 'a pay period without a wage is dropped');
  assert.equal(lookupURL({ soc: '15-1252', place: 'area:41940', year: '' }), '/api/wages/lookup?soc=15-1252&place=area%3A41940');
  assert.equal(lookupURL({ soc: '15-1252', place: '' }), null);
  assert.equal(compareURL({ soc: '15-1252', year: '2024-25' }), '/api/wages/compare?soc=15-1252&year=2024-25');
  assert.equal(checkerPath({ soc: '15-1252', place: 'area:41940', wage: 205000, ladder: 'alc' }), '/wages?soc=15-1252&place=area%3A41940&wage=205000');
});

test('occupation suggestions match codes and title words', () => {
  const list = [['15-1252', 'Software Developers'], ['15-1253', 'Software Quality Assurance Analysts and Testers'], ['29-1141', 'Registered Nurses'], ['13-2011', 'Accountants and Auditors']];
  assert.deepEqual(matchOccupations(list, 'software').map(item => item.soc), ['15-1252', '15-1253']);
  assert.deepEqual(matchOccupations(list, '151252').map(item => item.soc), ['15-1252']);
  assert.deepEqual(matchOccupations(list, 'nur reg').map(item => item.soc), ['29-1141']);
  assert.deepEqual(matchOccupations(list, 'audit').map(item => item.soc), ['13-2011']);
  assert.deepEqual(matchOccupations(list, '  '), []);
});

test('notes explain a substituted code or a matched area', () => {
  assert.deepEqual(matchNotes({ occupation: { soc: '15-1132' }, area: { code: '71650', basis: 'principal-city' } }, '15-1252'),
    ['uses occupation 15-1132, this table’s code for it', 'New England town-based area 71650, matched by its main city']);
  assert.deepEqual(matchNotes({ occupation: { soc: '15-1252' }, area: { code: '41940', basis: 'zip' } }, '15-1252'), []);
});

test('the wage checker is a public, indexed page; lookups are not indexed', () => {
  assert.equal(PUBLIC_PATHS.includes('/wages'), true);
  assert.equal(getPageSEO('/wages').canonical, 'https://laborlens.fyi/wages');
  assert.equal(getPageSEO('/wages', '?soc=15-1252&place=area:41940').robots, 'noindex, follow');
  assert.match(getPageSEO('/wages').title, /Wage Level/);
  assert.equal(activeNavItem('/wages').label, 'Wage levels');
  assert.equal(currentPageLabel('/wages/'), 'Wage levels');
});

test('the occupation dropdown lists common occupations, then every major group', () => {
  const list = [['15-1252', 'Software Developers'], ['15-1211', 'Computer Systems Analysts'], ['29-1141', 'Registered Nurses'], ['11-1011', 'Chief Executives'], ['51-9199', 'Production Workers, All Other']];
  const sections = occupationSections(list, '');
  assert.deepEqual(sections.map(section => section.label), ['Common on H-1B and PERM filings', '11 · Management', '15 · Computer and mathematical', '29 · Healthcare practitioners and technical', '51 · Production']);
  assert.deepEqual(sections[0].items.map(item => item.soc), ['15-1252', '15-1211', '29-1141']);
  assert.deepEqual(sections[2].items.map(item => item.title), ['Computer Systems Analysts', 'Software Developers'], 'titles sorted within a group');
  assert.equal(sections.slice(1).reduce((sum, section) => sum + section.items.length, 0), list.length, 'every occupation appears in its group');
  assert.deepEqual(occupationSections(list, 'nurse'), [{ label: null, items: [{ soc: '29-1141', title: 'Registered Nurses' }] }]);
  assert.deepEqual(occupationSections(undefined, ''), []);
});
