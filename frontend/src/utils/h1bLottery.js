// Presentation for the H-1B lottery page: USCIS's yearly registration counts,
// selection rounds and the selection method each year used.
import { fyLabel } from './uscisPresentation.js';

export const LOTTERY_URL = '/api/uscis-h1b/lottery';

export const METHOD_LABELS = {
  registration: 'Random, by registration',
  beneficiary: 'Random, by worker',
  weighted: 'Weighted by wage level',
};

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// "2026-03-31" → "March 31, 2026"; "2020-03" → "March 2020". Dates are calendar days, not instants.
export function formatDay(value) {
  const match = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(String(value || ''));
  if (!match) return '';
  const month = MONTHS[Number(match[2]) - 1];
  if (!month) return '';
  return match[3] ? `${month} ${Number(match[3])}, ${match[1]}` : `${month} ${match[1]}`;
}

// A registration window within one year: "March 4–19, 2026".
export function formatWindow(window) {
  if (!window?.from || !window?.to) return '';
  const [fromYear, fromMonth, fromDay] = window.from.split('-').map(Number);
  const [toYear, toMonth, toDay] = window.to.split('-').map(Number);
  if (fromYear === toYear && fromMonth === toMonth) return `${MONTHS[fromMonth - 1]} ${fromDay}–${toDay}, ${toYear}`;
  return `${formatDay(window.from)} – ${formatDay(window.to)}`;
}

export const formatApprox = value => Number.isFinite(value) ? `about ${value.toLocaleString('en-US')}` : '—';

// Signed percentage change: "+57%", "−26.9%".
export function formatChange(value) {
  if (!Number.isFinite(value)) return '';
  const percent = Math.round(Math.abs(value) * 1000) / 10;
  return `${value < 0 ? '−' : '+'}${percent.toLocaleString('en-US', { maximumFractionDigits: 1 })}%`;
}

// "1 in 3" style odds from a rate, rounded to a whole number of registrations.
export function oddsLabel(rate) {
  if (!(rate > 0)) return '';
  const one = 1 / rate;
  return one < 1.05 ? 'nearly every one' : `about 1 in ${one < 10 ? Math.round(one * 10) / 10 : Math.round(one)}`;
}

// The years with USCIS's counts, oldest first, and the newest year USCIS has not tabulated yet.
export function splitYears(years = []) {
  const official = years.filter(year => year.official).sort((a, b) => a.fiscalYear - b.fiscalYear);
  const latestOfficial = official.at(-1) || null;
  const pending = years.filter(year => !year.official && (!latestOfficial || year.fiscalYear > latestOfficial.fiscalYear))
    .sort((a, b) => b.fiscalYear - a.fiscalYear)[0] || null;
  return { official, latestOfficial, pending };
}

// Chart rows: each year's eligible registrations, split into selected and not selected.
export function chartRows(official) {
  return official.map(year => ({
    key: year.fiscalYear,
    label: String(year.fiscalYear),
    title: fyLabel(year.fiscalYear),
    year,
    values: {
      selected: year.selectedRegistrations,
      notSelected: Math.max(0, year.eligibleRegistrations - year.selectedRegistrations),
      single: year.eligibleSingle,
      multiple: year.eligibleMultiple,
      rate: year.selectionRate === null ? null : year.selectionRate * 100,
    },
  }));
}

// One sentence on a selection round: "77,600 registrations selected".
export function roundSummary(round) {
  const parts = [];
  if (Number.isFinite(round.registrations)) parts.push(`${round.registrations.toLocaleString('en-US')} registrations`);
  if (Number.isFinite(round.beneficiaries)) parts.push(`${round.beneficiaries.toLocaleString('en-US')} workers`);
  return parts.length ? `${parts.join(' for ')} selected` : '';
}

// How many rounds a year took, in words.
export function roundsLabel(rounds = []) {
  return rounds.length ? ['', 'One round', 'Two rounds', 'Three rounds', 'Four rounds'][rounds.length] || `${rounds.length} rounds` : '—';
}

// A wage level's estimated chance against random selection, as DHS put it: "48% lower", "about the same", "107% higher".
export function versusRandom(chance, random) {
  if (!(chance > 0) || !(random > 0)) return '';
  const change = chance / random - 1;
  if (Math.abs(change) < 0.05) return 'about the same as';
  return `${Math.round(Math.abs(change) * 100)}% ${change < 0 ? 'lower' : 'higher'} than`;
}
