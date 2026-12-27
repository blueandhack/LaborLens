// The figures behind an employer profile's summary and its search title and
// description, read from the snapshot: filings in recent years, annual pay,
// wage levels and PERM decision time. Older snapshots without recent pay give
// no figures, so their pages look as they did before.
export const PROGRAM_ORDER = ['h1b', 'perm', 'pwd'];
const MIN_LEVELS = 10;

export function recentActivity(profile) {
  const from = PROGRAM_ORDER.map(program => profile?.summaries?.[program]?.pay?.from).find(Boolean);
  if (!from) return null;
  const counts = Object.fromEntries(PROGRAM_ORDER.map(program => [program,
    (profile.summaries[program]?.timeline || []).reduce((sum, row) => sum + (row._id >= from ? row.count : 0), 0)]));
  return { from, counts, total: counts.h1b + counts.perm + counts.pwd };
}

// Shares of filings at each wage level, among those that report one.
export function levelShares(levels) {
  if (!levels?.counts) return null;
  const known = [1, 2, 3, 4].reduce((sum, level) => sum + (levels.counts[level] || 0), 0);
  if (known < MIN_LEVELS) return null;
  return { from: levels.from, known, unknown: levels.unknown || 0,
    shares: Object.fromEntries([1, 2, 3, 4].map(level => [level, (levels.counts[level] || 0) / known])),
    upper: ((levels.counts[3] || 0) + (levels.counts[4] || 0)) / known };
}

const medianPay = summary => summary?.pay?.median ? summary.pay : null;

export function employerHighlights(profile) {
  const h1b = profile?.summaries?.h1b, perm = profile?.summaries?.perm;
  const processing = perm?.processing, own = processing?.queues?.PERM, national = processing?.national?.PERM;
  return {
    activity: recentActivity(profile),
    h1bPay: medianPay(h1b),
    permPay: medianPay(perm),
    levels: levelShares(h1b?.levels),
    permTiming: own?.p50 && own.count >= (processing.minCases || 0) && national?.p50
      ? { days: own.p50, national: national.p50, count: own.count, from: processing.from, to: processing.to } : null,
  };
}

export const dollars = value => Number(value).toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
export const thousands = value => `$${Math.round(value / 1000).toLocaleString('en-US')}K`;
