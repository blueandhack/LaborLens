// The FY 2028 H-1B lottery odds estimator: a model of USCIS's wage-weighted,
// two-stage selection, calibrated to what is known about FY 2027.
//
// How USCIS selects (8 CFR 214.2(h)(8)(iii), as amended Dec. 29, 2025):
//  1. Each unique worker is entered once per wage level their offer meets:
//     Level I once, II twice, III three times, IV four times. Entries are drawn at
//     random until enough workers are selected; a worker is selected at most once.
//  2. First USCIS selects for the regular cap (65,000) from everyone, then for the
//     advanced-degree exemption (20,000) from the workers with a qualifying U.S.
//     master's or higher degree who were not yet selected, again weighted.
//
// For a large pool, drawing entries without replacement until `k` workers are
// selected gives a worker with weight w the chance 1 − e^(−w·t), where t solves
//   Σ n_g · (1 − e^(−w_g·t)) = k   over the groups g of the pool.
// (DHS's own table multiplies a Level I chance by 1–4, which overstates the higher
// levels and can exceed 100% when the pool is small.)

export const LEVELS = [1, 2, 3, 4];
const MAX_RATE = 60; // e^(−60) is zero for these purposes

const sum = values => values.reduce((total, value) => total + value, 0);
export const normalizeMix = counts => { const total = sum(counts); return counts.map(value => total > 0 ? value / total : 0); };

function bisect(f, low, high, steps = 70) {
  for (let i = 0; i < steps; i++) {
    const middle = (low + high) / 2;
    if (f(middle) > 0) high = middle; else low = middle;
  }
  return (low + high) / 2;
}

// t such that the expected number selected from `groups` ([{ people, weight }]) is `target`.
export function solveRate(groups, target) {
  const total = sum(groups.map(group => group.people));
  if (!(target > 0)) return 0;
  if (target >= total) return Infinity;
  const selected = t => sum(groups.map(group => group.people * (1 - Math.exp(-group.weight * t))));
  return bisect(t => selected(t) - target, 0, MAX_RATE);
}

const chanceAt = (weight, rate) => rate === Infinity ? 1 : 1 - Math.exp(-weight * rate);

// The pool: workers at each level ([I, II, III, IV]) with and without a qualifying
// U.S. advanced degree. `tilt` shifts the base mix toward higher levels (> 1) or
// lower ones (< 1): level L's share is multiplied by tilt^(L−1), then renormalized.
export function buildPool({ people, advancedShare, tilt = 1, mix }) {
  const shape = counts => normalizeMix(normalizeMix(counts).map((share, index) => share * tilt ** index));
  return {
    advanced: shape(mix.advanced).map(share => share * people * advancedShare),
    other: shape(mix.other).map(share => share * people * (1 - advancedShare)),
  };
}

// Chance of selection by level for workers with and without a U.S. advanced
// degree, the chance from the regular-cap round alone, and the make-up of those
// selected. `selections` is the number of workers USCIS selects in all, split
// between the rounds in proportion to the two caps.
export function selectionOdds(pool, selections, caps = { regular: 65000, advanced: 20000 }) {
  const regularTarget = selections * caps.regular / (caps.regular + caps.advanced);
  const advancedTarget = selections - regularTarget;
  const groups = [...pool.advanced, ...pool.other].map((people, index) => ({ people, weight: (index % 4) + 1 }));
  const regularRate = solveRate(groups, regularTarget);
  const remaining = pool.advanced.map((people, index) => ({ people: people * (1 - chanceAt(index + 1, regularRate)), weight: index + 1 }));
  const advancedRate = regularRate === Infinity ? Infinity : solveRate(remaining, advancedTarget);
  const regular = LEVELS.map(level => chanceAt(level, regularRate));
  const advanced = LEVELS.map(level => chanceAt(level, regularRate + advancedRate));
  const selectedAdvanced = pool.advanced.map((people, index) => people * advanced[index]);
  const selectedOther = pool.other.map((people, index) => people * regular[index]);
  const total = sum(selectedAdvanced) + sum(selectedOther);
  return {
    regular, advanced, other: regular,
    selected: {
      total,
      levelShares: LEVELS.map((_, index) => total ? (selectedAdvanced[index] + selectedOther[index]) / total : 0),
      advancedShare: total ? sum(selectedAdvanced) / total : 0,
    },
  };
}

const peopleFor = (forecast, registrations) => registrations * (forecast.beneficiariesPerRegistration?.value ?? 1);

// The advanced-degree share and level tilt of the FY 2027 pool that reproduce
// what USCIS said about those selected: the share at Level I and the share with
// a U.S. advanced degree. Uses the assumed number of FY 2027 selections.
export function calibrate(forecast, preliminary) {
  const people = peopleFor(forecast, preliminary.registrations);
  const selections = forecast.calibration.selections;
  const run = (advancedShare, tilt) => selectionOdds(buildPool({ people, advancedShare, tilt, mix: forecast.levelMix }), selections, forecast.caps).selected;
  let advancedShare = 0.5, tilt = 1;
  for (let round = 0; round < 30; round++) {
    // A higher tilt means fewer Level I workers, so fewer of those selected.
    tilt = Math.exp(bisect(logTilt => preliminary.selectedLevelIShare - run(advancedShare, Math.exp(logTilt)).levelShares[0], Math.log(0.1), Math.log(10), 50));
    advancedShare = bisect(share => run(share, tilt).advancedShare - preliminary.selectedAdvancedDegreeShare, 0.001, 0.999, 50);
  }
  const achieved = run(advancedShare, tilt);
  const pool = buildPool({ people: 1, advancedShare, tilt, mix: forecast.levelMix });
  return {
    advancedShare, tilt, people, selections,
    levelMix: LEVELS.map((_, index) => pool.advanced[index] + pool.other[index]),
    achieved: { levelIShare: achieved.levelShares[0], advancedShare: achieved.advancedShare },
  };
}

// Odds by level for each scenario. `custom` ({ registrations, selections }) adds a
// scenario with the reader's own assumptions.
export function forecastOdds(forecast, preliminary, custom = null, calibration = calibrate(forecast, preliminary)) {
  const oddsFor = scenario => selectionOdds(
    buildPool({ people: peopleFor(forecast, scenario.registrations), advancedShare: calibration.advancedShare, tilt: calibration.tilt, mix: forecast.levelMix }),
    scenario.selections, forecast.caps);
  const scenarios = forecast.scenarios.map(scenario => ({ ...scenario, odds: oddsFor(scenario) }));
  return {
    calibration, scenarios,
    custom: custom ? { key: 'custom', label: 'Your assumptions', ...custom, odds: oddsFor(custom) } : null,
  };
}

export const chanceOf = (odds, level, advanced) => (advanced ? odds.advanced : odds.other)[Math.max(1, Math.min(4, level)) - 1];

// The range across the scenarios for one profile: [lowest, highest].
export function chanceRange(scenarios, level, advanced) {
  const values = scenarios.map(scenario => chanceOf(scenario.odds, level, advanced));
  return [Math.min(...values), Math.max(...values)];
}

// Whole percentages; the model is far too uncertain for decimals.
export function formatChance(value) {
  if (!Number.isFinite(value)) return '—';
  if (value >= 0.995) return 'over 99%';
  if (value < 0.01) return 'under 1%';
  return `${Math.round(value * 100)}%`;
}
export const formatRange = ([low, high]) => {
  const a = Math.round(low * 100), b = Math.round(high * 100);
  return a === b ? formatChance(low) : `${Math.min(a, 99)}–${Math.min(b, 99)}%`;
};

// The share of an employer's wages (given as percentiles 0, 5, …, 100) below `value`.
export function shareBelow(points, value) {
  if (!points?.length) return 0;
  const step = 1 / (points.length - 1);
  if (value <= points[0]) return 0;
  if (value > points[points.length - 1]) return 1;
  for (let index = 0; index < points.length - 1; index++) {
    const low = points[index], high = points[index + 1];
    if (value > low && value <= high) return (index + (high > low ? (value - low) / (high - low) : 1)) * step;
  }
  return 1;
}

// Shares of those wages at each level ([below I, I, II, III, IV]) for a level ladder.
export function levelShares(points, ladder) {
  const cuts = [0, ...ladder.map(value => shareBelow(points, value)), 1];
  return [0, 1, 2, 3, 4].map(level => Math.max(0, cuts[level + 1] - cuts[level]));
}

// Page state in the URL.
export const SITUATIONS = ['cap', 'counted', 'exempt'];
export const ODDS_UNITS = ['Year', 'Hour', 'Week', 'Bi-Weekly', 'Month'];
export function readOddsState(params) {
  const number = key => { const value = Number(params.get(key)); return Number.isFinite(value) && value > 0 ? value : null; };
  const soc = /^\d{2}-\d{4}$/.test(params.get('soc') || '') ? params.get('soc') : '';
  const unit = params.get('unit');
  return {
    soc, place: (params.get('place') || '').slice(0, 80), wage: number('wage'),
    unit: ODDS_UNITS.includes(unit) ? unit : 'Year',
    degree: params.get('degree') === 'other' ? 'other' : params.get('degree') === 'us' ? 'us' : '',
    situation: SITUATIONS.includes(params.get('situation')) ? params.get('situation') : 'cap',
    employer: (params.get('employer') || '').slice(0, 200),
    registrations: number('registrations'), selections: number('selections'),
    shared: /^[1-4]-(us|other)$/.test(params.get('shared') || '') ? params.get('shared') : '',
  };
}
export function writeOddsState(state) {
  const params = new URLSearchParams();
  if (state.soc) params.set('soc', state.soc);
  if (state.place) params.set('place', state.place);
  if (state.wage) params.set('wage', String(state.wage));
  if (state.unit && state.unit !== 'Year') params.set('unit', state.unit);
  if (state.degree) params.set('degree', state.degree);
  if (state.situation && state.situation !== 'cap') params.set('situation', state.situation);
  if (state.employer) params.set('employer', state.employer);
  if (state.registrations) params.set('registrations', String(Math.round(state.registrations)));
  if (state.selections) params.set('selections', String(Math.round(state.selections)));
  if (state.shared) params.set('shared', state.shared);
  return params;
}
export const ODDS_KEYS = ['soc', 'place', 'wage', 'unit', 'degree', 'situation', 'employer', 'registrations', 'selections', 'shared'];
