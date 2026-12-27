import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from '../i18n/language.js';
import { getJSON } from '../utils/api';
import { dollars } from '../utils/employerHighlights';
import { formatShare } from '../utils/processingTimes';
import { applyPageSEO, getSponsorsSEO } from '../utils/seo';
import { SPONSOR_SORTS, readSponsorState, sponsorParams, sponsorRows, sponsorSummary } from '../utils/sponsors';
import { PageLoadState } from './Loading';
import ResearchHeader from './ResearchHeader';
import './Employers.css';
import './Timing.css';

const number = value => Number(value || 0).toLocaleString('en-US');

// The employers with the most H-1B filings in recent years, read from their
// profile summaries; the server renders the default view with its data.
export default function TopSponsorsView({ initialSponsors }) {
  const t = useTranslation();
  const [params, setParams] = useSearchParams();
  const state = readSponsorState(params);
  const [attempt, setAttempt] = useState(0);
  const [response, setResponse] = useState(() => ({ data: initialSponsors || null, error: null }));
  const data = response.data;
  useEffect(() => {
    if (data) return;
    const controller = new AbortController();
    getJSON('/api/employers/top-sponsors', { signal: controller.signal })
      .then(value => { if (!controller.signal.aborted) setResponse({ data: value, error: null }); })
      .catch(() => { if (!controller.signal.aborted) setResponse({ data: null, error: 'The ranking could not load. Please try again.' }); });
    return () => controller.abort();
  }, [data, attempt]);
  const search = params.toString();
  useEffect(() => { if (data) applyPageSEO(getSponsorsSEO(data, search ? '?' + search : '')); }, [data, search]);
  const update = change => setParams(sponsorParams({ ...state, ...change }), { replace: true });

  const summary = sponsorSummary(data?.employers);
  const rows = sponsorRows(data?.employers, state);
  const header = <ResearchHeader source={t("DOL H-1B LCA disclosures")} title={t("Top H-1B sponsors")}>
    {t("Filings are labor condition applications (LCAs) an employer filed for H-1B workers, counted by decision date. An LCA is not a petition, an approval or a hire, and one LCA can cover several positions. Salaries are the lower end of each reported annual range; hourly and other pay periods are left out. Each employer combines its reported spellings, as on its profile.")}
  </ResearchHeader>;
  const breadcrumb = <nav className="employer-breadcrumb" aria-label={t("Breadcrumb")}><Link to="/employers">{t("Employers")}</Link><span aria-hidden="true">/</span><span>{t("Top H-1B sponsors")}</span></nav>;
  if (!data) return <section className="employers-page sponsors-page">{breadcrumb}{header}
    <PageLoadState label={t("Loading the ranking…")} error={response.error && t(response.error)} retry={() => { setResponse({ data: null, error: null }); setAttempt(value => value + 1); }} controls={2} stats={4} chart={false} />
  </section>;
  if (!summary.count) return <section className="employers-page sponsors-page">{breadcrumb}{header}
    <div className="search-state"><h3>{t("The ranking is being prepared")}</h3><p>{t("Employer summaries are still being built. Browse employers in the meantime.")}</p><Link to="/employers">{t("Browse employers")}</Link></div>
  </section>;

  return <section className="employers-page sponsors-page">
    {breadcrumb}
    {header}
    <p className="sponsors-lead">{t("The {0} employers with the most H-1B filings since {1}, what they offered, at which wage levels, and whether they also filed for green cards.", number(summary.count), data.from)}</p>
    <dl className="sponsors-summary">
      <div><dt>{t("Most H-1B filings")}</dt><dd><Link to={'/employers/' + summary.leader.slug}>{summary.leader.name}</Link><small>{t("{0} filings since {1}", number(summary.leader.filings.h1b), data.from)}</small></dd></div>
      <div><dt>{t("H-1B filings by these employers")}</dt><dd><strong>{number(summary.total)}</strong><small>{t("Since {0}", data.from)}</small></dd></div>
      <div><dt>{t("Also filed PERM (green card) applications")}</dt><dd><strong>{t("{0} of {1}", number(summary.withPerm), number(summary.count))}</strong><small>{t("Since {0}", data.from)}</small></dd></div>
    </dl>

    <form className="sponsors-controls" role="search" aria-label={t("Filter the ranking")} onSubmit={event => event.preventDefault()}>
      <label>{t("Employer name")}<input className="search-input" type="search" value={state.query} placeholder={t("Filter by name")} maxLength={80} onChange={event => update({ query: event.target.value })} /></label>
      <label>{t("Sort by")}<select className="search-input" value={state.sort} onChange={event => update({ sort: event.target.value })}>{SPONSOR_SORTS.map(option => <option key={option.value} value={option.value}>{t(option.label)}</option>)}</select></label>
      <label className="sponsors-check"><input type="checkbox" checked={state.permOnly} onChange={event => update({ permOnly: event.target.checked })} />{t("Only employers that also filed PERM applications")}</label>
    </form>

    {rows.length ? <div className="timing-scroll"><table className="timing-table sponsors-table">
      <caption className="sr-only">{t("Top H-1B sponsors since {0}", data.from)}</caption>
      <thead><tr>
        <th scope="col">{t("Rank")}</th><th scope="col">{t("Employer")}</th><th scope="col">{t("H-1B filings")}</th>
        <th scope="col">{t("Median H-1B salary")}</th><th scope="col">{t("Most common role")}</th>
        <th scope="col">{t("Level III–IV")}</th><th scope="col">{t("PERM filings")}</th>
      </tr></thead>
      <tbody>{rows.map(row => <tr key={row.slug}>
        <td>{row.rank}</td>
        <th scope="row"><Link to={'/employers/' + row.slug}>{row.name}</Link>{row.location && <small>{row.location}</small>}</th>
        <td>{number(row.filings.h1b)}</td>
        <td>{row.pay ? <>{dollars(row.pay.median)}<small>{dollars(row.pay.p25)} – {dollars(row.pay.p75)}</small></> : '—'}</td>
        <td className="sponsors-role">{row.title ? <>{row.title.title}<small>{t("{0} filings", number(row.title.count))}{row.title.median ? ' · ' + dollars(row.title.median) : ''}</small></> : '—'}</td>
        <td>{row.upper ? formatShare(row.upper.share, 1, t) : '—'}</td>
        <td>{row.filings.perm ? number(row.filings.perm) : '—'}</td>
      </tr>)}</tbody>
    </table></div>
      : <div className="search-state"><h3>{t("No employers match")}</h3><p>{t("Try a shorter name or clear the filters.")}</p><button type="button" className="btn" onClick={() => setParams(new URLSearchParams(), { replace: true })}>{t("Clear filters")}</button></div>}

    <aside className="employer-coverage-note">
      <strong>{t("How to read this ranking")}</strong>
      <p>{t("Rank is by H-1B filings since {0}. The salary column shows the median and middle half of annual offered wages; level III–IV is the share of filings at the two upper prevailing wage levels, among those that report a level. PERM filings are green card labor certifications filed since {0}. A dash means too few annual wages or reported levels to summarize.", data.from)}</p>
      <p>{t("Filing counts are not approvals or a promise to sponsor. For USCIS approval and denial rates see {0}; for how wage levels change lottery odds see {1}. {2}", <Link to="/h1b-approvals">{t("H-1B approvals")}</Link>, <Link to="/h1b-lottery-odds">{t("lottery odds")}</Link>, <Link to="/data">{t("Read the sources and coverage notes.")}</Link>)}</p>
    </aside>
  </section>;
}
