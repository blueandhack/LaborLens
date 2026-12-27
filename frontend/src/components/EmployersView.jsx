import { PageLoadState } from './Loading';
import { useTranslation } from '../i18n/language.js';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { getJSON } from '../utils/api';
import { trackDirectorySearch } from '../utils/analytics';
import { useResultTracking } from '../utils/useResultTracking';
import { programs } from '../utils/programs';
import { employerSortOptions } from '../utils/sorting';
import EmployerAutocomplete from './EmployerAutocomplete';
import './Employers.css';

function EmployerFinder({ query, onSearch }) {
  const t = useTranslation();
  const navigate = useNavigate();
  const [name, setName] = useState(query);
  return <form className="employer-finder" role="search" aria-label={t("Find an employer")} onSubmit={event => { event.preventDefault(); onSearch(name.trim()); }}>
    <EmployerAutocomplete id="employer-directory-name" value={name} onChange={setName} onSelect={employer => navigate('/employers/' + employer.slug)} label={t("Find a reported employer")} placeholder={t("Start typing a company name")} />
    <button className="btn" type="submit">{t("Find employers")}</button>
    <details><summary>{t("How names are grouped")}</summary><p>{t("Names come from DOL disclosures. Spelling variants of one employer are combined; related companies with different names stay separate.")}</p></details>
  </form>;
}

export default function EmployersView({ initialEmployers }) {
  const t = useTranslation();
  const [params, setParams] = useSearchParams();
  const query = params.get('q') || '';
  const sort = employerSortOptions.some(option => option.value === params.get('sort')) ? params.get('sort') : 'h1b_desc';
  const requestedPage = Number(params.get('page') || 1);
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 && requestedPage <= 100000 ? requestedPage : 1;
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify([query, sort, page, attempt]);
  const initial = initialEmployers && !Array.isArray(initialEmployers) ? initialEmployers : null;
  const [response, setResponse] = useState(() => ({ key: initial ? key : null, data: initial, error: null }));
  useEffect(() => {
    if (initial && query === initial.query && sort === initial.sort && page === initial.page && attempt === 0) return;
    const controller = new AbortController();
    const search = new URLSearchParams({ directory: '1', sort, page: String(page), ...(query ? { q: query } : {}) });
    getJSON('/api/employers?' + search, { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setResponse({ key, data, error: null }); })
      .catch(() => { if (!controller.signal.aborted) setResponse({ key, data: null, error: 'Employer names could not load. Please try again.' }); });
    return () => controller.abort();
  }, [query, sort, page, key, initial, attempt]);
  const initialMatches = Boolean(initial && query === initial.query && sort === initial.sort && page === initial.page && attempt === 0);
  // The server-rendered first response remains usable on browser Back.
  const data = initialMatches ? initial : response.key === key ? response.data : null;
  const pending = !initialMatches && response.key !== key;
  const error = !initialMatches && !pending && response.error;
  const [submission, setSubmission] = useState(null);
  useResultTracking(submission, submission?.query === query && Boolean(data) && page === 1, () => {
    trackDirectorySearch('employers', query, data, '/api/employers?directory=1&q=' + encodeURIComponent(query));
  });
  const update = (nextQuery = query, nextSort = sort, nextPage = 1) => {
    const next = new URLSearchParams();
    if (nextQuery) next.set('q', nextQuery);
    if (nextSort !== 'h1b_desc') next.set('sort', nextSort);
    if (nextPage > 1) next.set('page', String(nextPage));
    setParams(next);
    requestAnimationFrame(() => document.querySelector('.employer-directory-heading')?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' }));
  };
  return <section className="employers-page">
    <header className="employers-intro"><div><h1>{t("Employers")}</h1><p>{t("Explore H-1B, PERM, and prevailing wage records together, with reported wages, filing history, and original government sources.")}</p><p className="employer-ranking-link"><Link to="/employers/top-h1b-sponsors">{t("See the top H-1B sponsors")} <span aria-hidden="true">→</span></Link></p></div>
      <EmployerFinder key={query} query={query} onSearch={value => { setSubmission(value ? { query: value } : null); update(value); }} />
    </header>
    <div className="employer-directory-heading"><div><h2>{query ? t("Matches for “{0}”", query) : t("Browse reported employers")}</h2><p>{t("Each employer combines its reported spellings across H-1B, PERM, and prevailing wage filings. Counts include all imported years.")}</p></div>
      <div className="employer-directory-controls">{query && <button type="button" className="text-button" onClick={() => update('')}>{t("Clear employer search")}</button>}
        <label className="result-sort">{t("Sort by")}<select className="search-input" aria-label={t("Sort employers")} value={sort} onChange={event => update(query, event.target.value)}>{employerSortOptions.map(option => <option key={option.value} value={option.value}>{t(option.label)}</option>)}</select></label>
      </div>
    </div>
    {pending || error ? <PageLoadState label={t("Loading employer names…")} error={error && t(error)}
      retry={() => setAttempt(value => value + 1)} controls={0} stats={0} chart={false} />
      : !data?.employers.length ? <div className="search-state"><h3>{t("No employers found")}</h3><p>{t("Try a shorter name, another reported spelling, or the first page.")}</p>{page > 1 && <button className="btn" type="button" onClick={() => update(query, sort)}>{t("First page")}</button>}<Link to="/h1b">{t("Search H-1B cases")}</Link></div>
        : <ul className="employer-directory-list">{data.employers.map(employer => <li key={employer.id}><Link to={'/employers/' + employer.slug}><div><h3>{employer.name}</h3><p>{employer.location || t("Employer location not reported")}</p>{employer.groupId && <p className="employer-group-link">{t("Combines {0} reported filing names", employer.names.toLocaleString())}</p>}</div><dl>{['h1b', 'perm', 'pwd'].map(program => <div key={program}><dt>{programs[program].label}</dt><dd>{(employer.programs[program]?.count || 0).toLocaleString()}</dd></div>)}</dl><span className="employer-open">{t("View profile")} <span aria-hidden="true">→</span></span></Link></li>)}</ul>}
    {data && !pending && !error && <nav className="pagination" aria-label={t("Employer directory pages")}><button type="button" className="btn btn-secondary" disabled={page <= 1} onClick={() => update(query, sort, page - 1)}>{t("Previous")}</button><span className="page-info">{t("Page {0}", <strong>{page.toLocaleString()}</strong>)}</span><button type="button" className="btn btn-secondary" disabled={!data.hasNextPage || page >= 100000} onClick={() => update(query, sort, page + 1)}>{t("Next")}</button></nav>}
    <aside className="employer-coverage-note"><strong>{t("Research the records, with their limits.")}</strong><p>{t("Counts describe imported applications, not workers, visa approvals, current vacancies, or a commitment to sponsor. Combined names share a normalized spelling, a reported employer FEIN, or a USCIS petitioner tax ID and ZIP code (which links former company names); they do not establish common ownership of related companies. {0}", <Link to="/data">{t("Read the sources and coverage notes.")}</Link>)}</p></aside>
  </section>;
}
