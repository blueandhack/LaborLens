import { formatMessage } from '../i18n/format.js';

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
export function formatDay(value, t = formatMessage) {
  const match = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(String(value || ''));
  if (!match) return '';
  const month = MONTHS[Number(match[2]) - 1];
  if (!month) return '';
  if (t.locale && t.language !== 'en') {
    const date = new Date(Date.UTC(+match[1], +match[2] - 1, +(match[3] || 1)));
    return date.toLocaleDateString(t.locale, { timeZone: 'UTC', year: 'numeric', month: 'long', day: match[3] ? 'numeric' : undefined });
  }
  return match[3] ? `${month} ${Number(match[3])}, ${match[1]}` : `${month} ${match[1]}`;
}

// A registration window within one year: "March 4–19, 2026".
export function formatWindow(window, t = formatMessage) {
  if (!window?.from || !window?.to) return '';
  const [fromYear, fromMonth, fromDay] = window.from.split('-').map(Number);
  const [toYear, toMonth, toDay] = window.to.split('-').map(Number);
  if ((!t.locale || t.language === 'en') && fromYear === toYear && fromMonth === toMonth) return `${MONTHS[fromMonth - 1]} ${fromDay}–${toDay}, ${toYear}`;
  return `${formatDay(window.from, t)} – ${formatDay(window.to, t)}`;
}

export const formatApprox = (value, t = formatMessage) => Number.isFinite(value) ? t('about {0}', value.toLocaleString('en-US')) : '—';

// Signed percentage change: "+57%", "−26.9%".
export function formatChange(value) {
  if (!Number.isFinite(value)) return '';
  const percent = Math.round(Math.abs(value) * 1000) / 10;
  return `${value < 0 ? '−' : '+'}${percent.toLocaleString('en-US', { maximumFractionDigits: 1 })}%`;
}

// "1 in 3" style odds from a rate, rounded to a whole number of registrations.
export function oddsLabel(rate, t = formatMessage) {
  if (!(rate > 0)) return '';
  const one = 1 / rate;
  return one < 1.05 ? t('nearly every one') : t('about 1 in {0}', one < 10 ? Math.round(one * 10) / 10 : Math.round(one));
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
export function roundSummary(round, t = formatMessage) {
  const parts = [];
  if (Number.isFinite(round.registrations)) parts.push(t('{0} registrations', round.registrations.toLocaleString('en-US')));
  if (Number.isFinite(round.beneficiaries)) parts.push(t('{0} workers', round.beneficiaries.toLocaleString('en-US')));
  return parts.length ? t('{0} selected', parts.join(` ${t('for')} `)) : '';
}

// How many rounds a year took, in words.
export function roundsLabel(rounds = [], t = formatMessage) {
  return rounds.length ? t(['', 'One round', 'Two rounds', 'Three rounds', 'Four rounds'][rounds.length]) || t('{0} rounds', rounds.length) : '—';
}

// A wage level's estimated chance against random selection, as DHS put it: "48% lower", "about the same", "107% higher".
export function versusRandom(chance, random, t = formatMessage) {
  if (!(chance > 0) || !(random > 0)) return '';
  const change = chance / random - 1;
  if (Math.abs(change) < 0.05) return t('about the same as');
  return t('{0}% {1} than', Math.round(Math.abs(change) * 100), t(change < 0 ? 'lower' : 'higher'));
}
