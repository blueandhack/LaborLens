import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chartRows, formatChange, formatDay, formatWindow, oddsLabel, roundSummary, roundsLabel, splitYears } from '../src/utils/h1bLottery.js';
import { getPageSEO, PUBLIC_PATHS } from '../src/utils/seo.js';
import { activeNavItem, NAV_GROUPS } from '../src/utils/navigation.js';

const year = (fiscalYear, official, extra = {}) => ({ fiscalYear, official, rounds: [], ...extra });

test('dates read as calendar days, with month-only dates kept as months', () => {
  assert.equal(formatDay('2026-03-31'), 'March 31, 2026');
  assert.equal(formatDay('2020-03'), 'March 2020');
  assert.equal(formatDay('2026-13-01'), '');
  assert.equal(formatDay(null), '');
  assert.equal(formatWindow({ from: '2026-03-04', to: '2026-03-19' }), 'March 4–19, 2026');
  assert.equal(formatWindow({ from: '2024-03-06', to: '2024-04-02' }), 'March 6, 2024 – April 2, 2024');
});

test('rates, changes and rounds read plainly', () => {
  assert.equal(formatChange(-0.26866), '−26.9%');
  assert.equal(formatChange(0.6), '+60%');
  assert.equal(formatChange(null), '');
  assert.equal(oddsLabel(120141 / 343981), 'about 1 in 2.9');
  assert.equal(oddsLabel(188400 / 758994), 'about 1 in 4');
  assert.equal(oddsLabel(0), '');
  assert.equal(roundSummary({ registrations: 14534, beneficiaries: 13607 }), '14,534 registrations for 13,607 workers selected');
  assert.equal(roundSummary({ registrations: 77600 }), '77,600 registrations selected');
  assert.equal(roundSummary({}), '');
  assert.equal(roundsLabel([{}, {}, {}]), 'Three rounds');
  assert.equal(roundsLabel([]), '—');
});

test('the newest untabulated year is shown apart from USCIS’s counted years', () => {
  const { official, latestOfficial, pending } = splitYears([year(2027, false), year(2025, true), year(2026, true)]);
  assert.deepEqual(official.map(item => item.fiscalYear), [2025, 2026]);
  assert.equal(latestOfficial.fiscalYear, 2026);
  assert.equal(pending.fiscalYear, 2027);
  assert.equal(splitYears([year(2025, true), year(2026, true)]).pending, null);
  assert.equal(splitYears([]).latestOfficial, null);
  const [row] = chartRows([year(2026, true, { eligibleRegistrations: 343981, selectedRegistrations: 120141, eligibleSingle: 336153, eligibleMultiple: 7828, selectionRate: 0.3493 })]);
  assert.deepEqual(row.values, { selected: 120141, notSelected: 223840, single: 336153, multiple: 7828, rate: 34.93 });
});

test('the lottery page is public, indexed and in the USCIS navigation', () => {
  assert.equal(PUBLIC_PATHS.includes('/h1b-lottery'), true);
  const seo = getPageSEO('/h1b-lottery');
  assert.equal(seo.canonical, 'https://laborlens.fyi/h1b-lottery');
  assert.equal(seo.robots, 'index, follow');
  assert.match(seo.title, /Lottery Results by Year/);
  assert.equal(activeNavItem('/h1b-lottery/').label, 'H-1B lottery');
  assert.equal(NAV_GROUPS.find(group => group.id === 'uscis').items.some(item => item.to === '/h1b-lottery'), true);
});

test('a level’s estimated chance reads against random selection the way DHS states it', async () => {
  const { versusRandom } = await import('../src/utils/h1bLottery.js');
  assert.equal(versusRandom(0.1529, 0.2959), '48% lower than');
  assert.equal(versusRandom(0.3058, 0.2959), 'about the same as');
  assert.equal(versusRandom(0.4587, 0.2959), '55% higher than');
  assert.equal(versusRandom(0.6116, 0.2959), '107% higher than');
  assert.equal(versusRandom(null, 0.2959), '');
});
