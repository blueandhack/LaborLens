// DOL case numbers contain long digit runs too. Ignore those only for the
// phone check, so a second value in a combined search still gets checked.
const CASE_NUMBER = /\b(?:[ipg]-\d{3}-|[ag]-)\d{5}(?:-\d{1,6})?\b/gi;
const PHONE = /(?:\d[\s.()+-]*){6}\d/;
let previous;

function trackingEnabled() {
  try {
    return typeof window !== 'undefined' && typeof window.gtag === 'function'
      && !window['ga-disable-G-FTJ2GBZKEC'] && !window.navigator?.globalPrivacyControl
      && window.navigator?.doNotTrack !== '1' && window.doNotTrack !== '1';
  } catch {
    return false;
  }
}

// Keep the initial query-free location current across client-side navigation.
export function setAnalyticsPath(pathname) {
  if (!trackingEnabled()) return;
  try {
    window.gtag('set', 'page_location', window.location.origin + pathname);
  } catch { /* Tracking is optional. */ }
}

export function track(eventName, params = {}) {
  if (!trackingEnabled()) return;
  try {
    const clean = {};
    for (const key of Object.keys(params).sort()) {
      const value = params[key];
      if (Number.isFinite(value)) clean[key] = value;
      if (typeof value !== 'string') continue;
      const text = value.trim();
      if (!text || text.includes('@') || PHONE.test(text.replace(CASE_NUMBER, ''))) continue;
      clean[key] = Array.from(text).slice(0, 100).join('');
    }
    const signature = JSON.stringify([eventName, clean]);
    const now = Date.now();
    if (previous?.signature === signature && now - previous.time < 2000) return;
    window.gtag('event', eventName, clean);
    previous = { signature, time: now };
  } catch {
    // A blocked or failing analytics script must never interrupt a search.
  }
}

export function searchParams(tool, { employer, jobTitle, worksite, location, caseNumber, worksiteState, year, salary }, count) {
  return {
    search_tool: tool,
    search_term: [employer, jobTitle, worksite, location, caseNumber].map(text => text?.trim()).filter(Boolean).join(' | '),
    employer, job_title: jobTitle, worksite, worksite_state: worksiteState,
    filter_year: year ? Number(year) : undefined, salary_annual: salary, result_count: count,
  };
}

// The two directories fetch a page plus one row. Ask for a full count only
// for multi-page searches, without activating the site's loading indicator.
export async function trackDirectorySearch(tool, employer, data, url, year) {
  if (!trackingEnabled()) return;
  let count = data.totalCount;
  if (count == null && !data.hasNextPage && data.page === 1) count = data.employers.length;
  if (count == null) {
    try {
      const response = await fetch(url + '&count=only');
      if (!response.ok) return;
      count = (await response.json()).totalCount;
    } catch {
      return; // An unavailable count is not zero results.
    }
  }
  if (Number.isFinite(count)) track('search', searchParams(tool, { employer, year }, count));
}

export function resolvedWorksite(result) {
  const label = result?.place?.label;
  if (!label || /^ZIP \d{5}$/.test(label)) return result?.area?.name || label;
  return label.replace(/^ZIP \d{5} · /, '');
}

export function salaryBand(yearly) {
  if (yearly < 60000) return '<60k';
  if (yearly < 80000) return '60-80k';
  if (yearly < 100000) return '80-100k';
  if (yearly < 125000) return '100-125k';
  if (yearly < 150000) return '125-150k';
  if (yearly < 200000) return '150-200k';
  return '200k+';
}

export function oddsBand(percent) {
  if (percent >= 50) return '50%+';
  const floor = Math.floor(percent / 10) * 10;
  return `${floor}-${floor + 10}%`;
}
