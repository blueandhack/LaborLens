import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  buildPool, calibrate, chanceOf, chanceRange, forecastOdds, formatChance, formatRange, levelShares, readOddsState, selectionOdds, shareBelow, solveRate, writeOddsState,
} from '../src/utils/lotteryForecast.js';
import { getPageSEO, PUBLIC_PATHS } from '../src/utils/seo.js';
import { activeNavItem } from '../src/utils/navigation.js';

const data = JSON.parse(readFileSync(new URL('../../backend/data/h1b-lottery.json', import.meta.url)));
const forecast = data.forecast, preliminary = data.years['2027'].preliminary;
const close = (actual, expected, tolerance = 1e-6) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} ≠ ${expected}`);

test('the rate solver selects the target number of people, and everyone when the pool is small', () => {
  const groups = [{ people: 1000, weight: 1 }, { people: 500, weight: 4 }];
  const t = solveRate(groups, 600);
  close(groups.reduce((total, group) => total + group.people * (1 - Math.exp(-group.weight * t)), 0), 600, 1e-3);
  assert.equal(solveRate(groups, 1500), Infinity);
  assert.equal(solveRate(groups, 0), 0);
});

test('with equal weights the model is a plain random draw', () => {
  const pool = { advanced: [0, 1000, 0, 0], other: [0, 3000, 0, 0] };
  const odds = selectionOdds(pool, 1000, { regular: 1, advanced: 0 });
  close(odds.other[1], 0.25, 1e-6);
  close(odds.selected.total, 1000, 1e-3);
});

test('higher levels and a U.S. master’s always help, but never past 100%', () => {
  const pool = buildPool({ people: 200000, advancedShare: 0.6, tilt: 1, mix: forecast.levelMix });
  const odds = selectionOdds(pool, 110000, forecast.caps);
  for (let level = 1; level < 4; level++) {
    assert.ok(odds.other[level] > odds.other[level - 1]);
    assert.ok(odds.advanced[level] > odds.advanced[level - 1]);
  }
  for (let level = 0; level < 4; level++) assert.ok(odds.advanced[level] > odds.other[level] && odds.advanced[level] < 1);
  close(odds.selected.total, 110000, 1);
  // A level's chance is less than its number of entries times Level I's (the DHS shortcut).
  assert.ok(odds.other[3] < 4 * odds.other[0]);
  // Selecting more than the pool selects everyone.
  assert.equal(selectionOdds(buildPool({ people: 50000, advancedShare: 0.5, mix: forecast.levelMix }), 85000, forecast.caps).other[0], 1);
});

test('the calibration reproduces what USCIS said about FY 2027 selections', () => {
  const calibration = calibrate(forecast, preliminary);
  close(calibration.achieved.levelIShare, preliminary.selectedLevelIShare, 1e-4);
  close(calibration.achieved.advancedShare, preliminary.selectedAdvancedDegreeShare, 1e-4);
  assert.ok(calibration.advancedShare > 0.3 && calibration.advancedShare < 0.95);
  close(calibration.levelMix.reduce((a, b) => a + b, 0), 1, 1e-9);
});

test('scenarios order from harder to easier, and custom assumptions add a row', () => {
  const result = forecastOdds(forecast, preliminary, { registrations: 400000, selections: 100000 });
  const [harder, central, easier] = ['harder', 'central', 'easier'].map(key => result.scenarios.find(item => item.key === key));
  for (const level of [1, 2, 3, 4]) for (const advanced of [true, false]) {
    assert.ok(chanceOf(harder.odds, level, advanced) < chanceOf(central.odds, level, advanced));
    assert.ok(chanceOf(central.odds, level, advanced) < chanceOf(easier.odds, level, advanced));
    const [low, high] = chanceRange(result.scenarios, level, advanced);
    assert.equal(low, chanceOf(harder.odds, level, advanced));
    assert.equal(high, chanceOf(easier.odds, level, advanced));
  }
  assert.ok(chanceOf(result.custom.odds, 1, false) < chanceOf(harder.odds, 1, false));
  assert.equal(chanceOf(central.odds, 0, false), chanceOf(central.odds, 1, false), 'below Level I counts as Level I');
});

test('chances read as whole percentages', () => {
  assert.equal(formatChance(0.4249), '42%');
  assert.equal(formatChance(0.999), 'over 99%');
  assert.equal(formatChance(0.004), 'under 1%');
  assert.equal(formatRange([0.17, 0.33]), '17–33%');
  assert.equal(formatRange([0.5, 0.501]), '50%');
});

test('employer wage percentiles split into levels', () => {
  const points = Array.from({ length: 21 }, (_, index) => 100000 + index * 5000); // 100k … 200k
  assert.equal(shareBelow(points, 90000), 0);
  assert.equal(shareBelow(points, 250000), 1);
  close(shareBelow(points, 150000), 0.5);
  const shares = levelShares(points, [80000, 125000, 150000, 175000]);
  close(shares.reduce((a, b) => a + b, 0), 1);
  close(shares[0], 0); close(shares[1], 0.25); close(shares[2], 0.25); close(shares[3], 0.25); close(shares[4], 0.25);
});

test('page state round-trips through the URL and ignores bad values', () => {
  const state = readOddsState(new URLSearchParams('soc=15-1252&place=area:41940&wage=165000&degree=us&situation=exempt&employer=abc&registrations=250000&selections=100000'));
  assert.deepEqual(state, { soc: '15-1252', place: 'area:41940', wage: 165000, unit: 'Year', degree: 'us', situation: 'exempt', employer: 'abc', registrations: 250000, selections: 100000, shared: '' });
  assert.deepEqual(readOddsState(writeOddsState(state)), state);
  const bad = readOddsState(new URLSearchParams('soc=abc&wage=-5&unit=Decade&degree=phd&situation=maybe'));
  assert.deepEqual([bad.soc, bad.wage, bad.unit, bad.degree, bad.situation], ['', null, 'Year', '', 'cap']);
  assert.equal(writeOddsState({ situation: 'cap', unit: 'Year' }).toString(), '');
});

test('the estimator is a public, indexable page only without inputs', () => {
  assert.equal(PUBLIC_PATHS.includes('/h1b-lottery-odds'), true);
  const seo = getPageSEO('/h1b-lottery-odds');
  assert.equal(seo.canonical, 'https://laborlens.fyi/h1b-lottery-odds');
  assert.match(seo.title, /Lottery Odds/);
  assert.equal(getPageSEO('/h1b-lottery-odds', '?soc=15-1252').robots, 'noindex, follow');
  assert.equal(activeNavItem('/h1b-lottery-odds/').label, 'Lottery odds');
  assert.equal(activeNavItem('/h1b-lottery').label, 'H-1B lottery');
});
