// The top H-1B sponsors ranking: employers with the most H-1B filings in the last
// three calendar years. The server ranks them by H-1B filings; readers can re-sort
// the same list or narrow it, and those views stay in the address but are not indexed.
export const SPONSORS_PATH = '/employers/top-h1b-sponsors';
export const SPONSOR_SORTS = [
  { value: 'h1b', label: 'Most H-1B filings' },
  { value: 'pay', label: 'Highest median H-1B salary' },
  { value: 'upper', label: 'Most filings at wage level III or IV' },
  { value: 'perm', label: 'Most PERM filings' },
];
export const SPONSOR_KEYS = ['sort', 'q', 'perm'];

export function readSponsorState(params) {
  const sort = SPONSOR_SORTS.some(option => option.value === params.get('sort')) ? params.get('sort') : 'h1b';
  return { sort, query: (params.get('q') || '').trim().slice(0, 80), permOnly: params.get('perm') === '1' };
}

export function sponsorParams({ sort, query, permOnly }) {
  const params = new URLSearchParams();
  if (sort && sort !== 'h1b') params.set('sort', sort);
  if (query) params.set('q', query);
  if (permOnly) params.set('perm', '1');
  return params;
}

const metric = {
  h1b: row => row.filings.h1b,
  pay: row => row.pay?.median ?? null,
  upper: row => row.upper?.share ?? null,
  perm: row => row.filings.perm,
};

// Missing figures sort last; ties keep the H-1B filing rank.
export function sponsorRows(employers, { sort = 'h1b', query = '', permOnly = false } = {}) {
  const needle = query.toLowerCase();
  const value = metric[sort] || metric.h1b;
  return (employers || [])
    .filter(row => (!permOnly || row.filings.perm > 0) && (!needle || row.name.toLowerCase().includes(needle)))
    .toSorted((a, b) => {
      const x = value(a), y = value(b);
      if (x === y) return a.rank - b.rank;
      if (x == null) return 1;
      if (y == null) return -1;
      return y - x;
    });
}

// Headline figures across the listed employers.
export function sponsorSummary(employers) {
  const rows = employers || [];
  const total = rows.reduce((sum, row) => sum + row.filings.h1b, 0);
  const withPerm = rows.filter(row => row.filings.perm > 0).length;
  return { count: rows.length, total, withPerm, leader: rows[0] || null };
}
