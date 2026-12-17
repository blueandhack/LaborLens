import { useTranslation } from '../i18n/language.js';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FiArrowRight, FiRefreshCw, FiStar } from 'react-icons/fi';
import { useJSON } from '../utils/useJSON';
import { trackDirectorySearch } from '../utils/analytics';
import { useResultTracking } from '../utils/useResultTracking';
import { browserStore } from '../utils/browserStore';
import { PageSkeleton } from './Loading';
import { stateName } from '../utils/states';
import {
  SERIES, USCIS_SORTS, coverageLabel, formatCount, formatRate, fyLabel, location, rate, readUscisState, seriesValues, uscisEmployersURL, uscisOverviewURL, viewOf, writeUscisState,
} from '../utils/uscisPresentation';
import { CompareCheck, MAX_COMPARE } from './Compare';
import UscisCompare from './UscisCompare';
import { ApprovalsChart, DenialRateChart, TrendTable } from './UscisCharts';
import YearRange from './YearRange';
import { inRange, normalizeRange } from '../utils/yearRange';
import './UscisView.css';

const FAILURE = 'USCIS approval data could not load. Please try again.';
// The visitor's own filters and comparisons, kept in this browser.
const viewStore = browserStore('h1bApprovalsView');
const readView = () => viewOf(readUscisState(new URLSearchParams(viewStore.read())));

function Stat({ label, value, detail }) {
  return <div className="uscis-stat"><dt>{label}</dt><dd>{value}</dd><small>{detail}</small></div>;
}

function Employers({ employers, state, update, industries, range, onCompare }) {
  const t = useTranslation();
  const { data, error, loading, retry } = employers;
  const [draft, setDraft] = useState(state.q);
  const [shownQ, setShownQ] = useState(state.q);
  // The URL changed (back/forward or a cleared filter): show its query in the box.
  if (shownQ !== state.q) { setShownQ(state.q); if (draft.trim() !== state.q) setDraft(state.q); }
  useEffect(() => {
    if (draft.trim() === state.q) return undefined;
    const timer = setTimeout(() => update({ q: draft, page: 1 }), 350);
    return () => clearTimeout(timer);
  }, [draft]); // eslint-disable-line react-hooks/exhaustive-deps
  const query = state.q.trim();
  const inputs = query ? JSON.stringify([query, state.from, state.to, state.state, state.industry]) : null;
  useResultTracking(inputs, !loading && Boolean(data?.available) && draft.trim() === query && state.page === 1, () => {
    trackDirectorySearch('h1b_approvals', query, data, uscisEmployersURL(state), range.single ? range.from : null);
  }, 350);
  const rows = data?.employers || [];
  return <section className="uscis-employers" aria-labelledby="uscis-employers-title">
    <header>
      <div><h2 id="uscis-employers-title">{t("Petitioners")}</h2><p>{t("Each row combines the spellings of one petitioner name; underlined names link to the matching LaborLens employer profile. Tick up to {0} to compare them{1}.{2}", MAX_COMPARE, state.employers.length > 0 && <> (<a href="#uscis-compare">{t("{0} in the chart above", state.employers.length)}</a>)</>, range.single ? (" " + t("Rankings cover {0}.", fyLabel(range.from))) : (" " + t("Rankings cover {0}–{1}{2}.", fyLabel(range.from), fyLabel(range.to), range.whole ? t(", every imported fiscal year") : '')))}</p></div>
      <div className="uscis-employer-controls">
        <label htmlFor="uscis-search">{t("Petitioner name")}<input id="uscis-search" className="search-input" type="search" value={draft} placeholder={t("Starts with…")} autoComplete="off"
          onChange={event => setDraft(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') update({ q: draft, page: 1 }); }} /></label>
        <label htmlFor="uscis-sort">{t("Sort")}<select id="uscis-sort" className="search-input" value={state.sort} onChange={event => update({ sort: event.target.value, page: 1 })}>
          {Object.entries(USCIS_SORTS).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}</select></label>
      </div>
    </header>
    {state.sort === 'denialRate' && <p className="uscis-note">{t("Only petitioners with at least 20 decisions in this selection are ranked by denial rate.")}</p>}
    {error ? <div className="search-state" role="alert"><p>{error}</p><button className="btn" type="button" onClick={retry}>{t("Try again")}</button></div>
      : <div className={`uscis-table-scroll${loading ? ' is-loading' : ''}`} aria-busy={loading}><table className="uscis-employer-table compare-scorecard">
        <thead><tr><th scope="col" className="compare-check">{t("Chart")}</th><th scope="col">{t("Petitioner")}</th><th scope="col">{t("Initial approved")}</th><th scope="col">{t("Initial denied")}</th><th scope="col">{t("Continuing approved")}</th><th scope="col">{t("Continuing denied")}</th><th scope="col">{t("Denial rate")}</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.key}>
          <CompareCheck slot={state.employers.indexOf(row.key)} label={row.name} count={state.employers.length} keepOne={false} onToggle={() => onCompare(row.key)} />
          <th scope="row"><span className="uscis-employer-name">{row.profile ? <Link to={'/employers/' + row.profile}>{row.name}</Link> : row.name}</span>
            <small>{[location(row.location), t(industries.find(item => item.code === row.industry)?.label)].filter(Boolean).join(' · ')}</small></th>
          <td>{formatCount(row.initialApprovals)}</td><td>{formatCount(row.initialDenials)}</td><td>{formatCount(row.continuingApprovals)}</td><td>{formatCount(row.continuingDenials)}</td>
          <td>{row.denialRate === null ? <span title={t("Fewer than 20 decisions")}>—</span> : formatRate(row.denialRate)}</td>
        </tr>)}</tbody>
      </table>
      {!loading && !rows.length && <p className="uscis-empty">{t("No petitioner {0} in this selection.", state.q ? <>{t("name starts with “{0}”", state.q)}</> : t("matches"))}</p>}
      </div>}
    <nav className="uscis-pages" aria-label={t("Petitioner pages")}>
      <button className="btn btn-secondary" type="button" disabled={state.page <= 1} onClick={() => update({ page: state.page - 1 })}>{t("Previous")}</button>
      <span>{t("Page {0}", state.page)}</span>
      <button className="btn btn-secondary" type="button" disabled={!data?.hasNextPage} onClick={() => update({ page: state.page + 1 })}>{t("Next")}</button>
    </nav>
  </section>;
}

export default function UscisView() {
  const t = useTranslation();
  const [params, setParams] = useSearchParams();
  const state = readUscisState(params);
  const update = changes => setParams(writeUscisState({ ...state, page: 1, ...changes }));
  // While a new selection loads, the previous one stays on screen (dimmed).
  const overview = useJSON(uscisOverviewURL(state), FAILURE);
  // Requested together with the overview, not after it: the table needs only the URL's filters.
  const employers = useJSON(uscisEmployersURL(state), FAILURE);
  // Changes to the comparisons keep the petitioner page.
  const updateCompare = changes => setParams(writeUscisState({ ...state, ...changes }));
  const savedView = useSyncExternalStore(viewStore.subscribe, readView, () => '');
  const currentView = viewOf(state), isSaved = Boolean(savedView) && savedView === currentView;
  // A plain visit opens on the kept view, written into the address so links share it.
  useEffect(() => {
    if (params.toString()) return;
    const saved = readView();
    if (saved) setParams(new URLSearchParams(saved), { replace: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const data = overview.data;
  const [hover, setHover] = useState(null);

  const intro = <header className="uscis-intro">
    <p className="section-kicker">{t("USCIS H-1B Employer Data Hub")}</p>
    <h1>{t("H-1B petition approvals and denials")}</h1>
    <p>{t("How often U.S. Citizenship and Immigration Services approved or denied H-1B petitions, by fiscal year, petitioner, state and industry. These are USCIS decisions on petitions, the step after the Department of Labor certifies a labor condition application.")}</p>
  </header>;

  if (!data) return <article className="uscis-page">{intro}
    {overview.error ? <div className="search-state" role="alert"><p>{overview.error}</p><button className="btn" type="button" onClick={overview.retry}><FiRefreshCw aria-hidden="true" /> {t("Try again")}</button></div>
      : <PageSkeleton label={t("Loading USCIS decisions…")} controls={3} stats={4} chart rows={8} />}</article>;
  if (!data.available) return <article className="uscis-page">{intro}<div className="search-state"><h2>{t("USCIS data is being prepared")}</h2><p>{t("The H-1B Employer Data Hub files have not been imported yet. Please check back soon.")}</p></div></article>;

  const years = data.years;
  const range = normalizeRange(years.map(year => year.fiscalYear), state.from, state.to);
  const selectedYear = range.single ? range.from : null;
  // One year is shown in its full trend; a range narrows the charts to it.
  const trend = range.single ? data.trend : data.trend.filter(row => inRange(row.fiscalYear, range));
  // Partial years noted are the ones in view.
  const partialYears = years.filter(year => year.partial && trend.some(row => row.fiscalYear === year.fiscalYear));
  const totals = data.totals, values = seriesValues(totals);
  const scope = [selectedYear ? fyLabel(selectedYear) : coverageLabel(years.filter(year => inRange(year.fiscalYear, range)), { excludePartial: data.totalsExcludePartial }),
    state.state && stateName(state.state), state.industry && t(data.industries.find(item => item.code === state.industry)?.label)].filter(Boolean).join(' · ');
  const filtered = !range.whole || state.state || state.industry;
  const missingRecent = years.length && years.at(-1).fiscalYear < new Date().getUTCFullYear() - 1;

  return <article className="uscis-page">
    {intro}
    <form className="uscis-controls" aria-label={t("Filter USCIS decisions")} onSubmit={event => event.preventDefault()}>
      <YearRange years={years.map(year => year.fiscalYear)} from={state.from} to={state.to} onChange={changes => update(changes)}
        format={year => `${fyLabel(year)}${years.find(item => item.fiscalYear === year)?.partial ? (" " + t("(partial)")) : ''}`} />
      <label htmlFor="uscis-state">{t("Petitioner state")}<select id="uscis-state" className="search-input" value={state.state} onChange={event => update({ state: event.target.value })}>
        <option value="">{t("All states")}</option>
        {data.states.map(code => <option key={code} value={code}>{stateName(code)}</option>)}
      </select></label>
      <label htmlFor="uscis-industry" className="uscis-industry">{t("Industry (NAICS)")}<select id="uscis-industry" className="search-input" value={state.industry} onChange={event => update({ industry: event.target.value })}>
        <option value="">{t("All industries")}</option>
        {data.industries.map(item => <option key={item.code} value={item.code}>{item.code} · {t(item.label)}</option>)}
      </select></label>
      {(currentView || savedView) && <button type="button" className="compare-save" aria-pressed={isSaved} onClick={() => viewStore.write(isSaved ? '' : currentView)}
        title={isSaved ? t("This page opens with these filters and comparisons in this browser. Select to stop.") : t("Open this page with these filters and comparisons next time, in this browser")}>
        <FiStar aria-hidden="true" />{isSaved ? t("My view") : t("Save as my view")}</button>}
      {filtered && <button type="button" className="text-button" onClick={() => setParams(writeUscisState({ ...state, from: '', to: '', state: '', industry: '', q: '', page: 1 }))}>{t("Clear filters")}</button>}
    </form>

    <section className={`uscis-summary${overview.loading ? ' is-loading' : ''}`} aria-labelledby="uscis-summary-title" aria-busy={overview.loading}>
      <h2 id="uscis-summary-title">{scope}</h2>
      {data.totalsExcludePartial && <p className="uscis-note">{t("Totals leave out {0}, which covers only part of the year. Select it to see it on its own.", partialYears.map(year => fyLabel(year.fiscalYear)).join(', '))}</p>}
      <dl className="uscis-stats">
        <Stat label={t("Initial petitions approved")} value={formatCount(values.initial.approvals)} detail={t("{0} denied", formatCount(values.initial.denials))} />
        <Stat label={t("Initial denial rate")} value={formatRate(values.initial.rate)} detail={t("of initial decisions")} />
        <Stat label={t("Continuing petitions approved")} value={formatCount(values.continuing.approvals)} detail={t("{0} denied", formatCount(values.continuing.denials))} />
        <Stat label={t("Continuing denial rate")} value={formatRate(values.continuing.rate)} detail={t("of continuing decisions")} />
      </dl>
      <p className="uscis-note">{t("Counts are workers on petitions, at USCIS’s first decision. Overall denial rate: {0}.", formatRate(rate(values.initial.denials + values.continuing.denials, values.initial.approvals + values.continuing.approvals)))}</p>
    </section>

    <section className="uscis-trends" aria-label={t("Decisions by fiscal year")}>
      <ul className="uscis-legend" aria-label={t("Petition types")}>
        {SERIES.map(series => <li key={series.key}><i className={`uscis-swatch is-${series.key}`} aria-hidden="true" /><strong>{t(series.label)}</strong><span>{t(series.description)}</span></li>)}
        {partialYears.length > 0 && <li><i className="uscis-swatch is-partial" aria-hidden="true" /><strong>{t("* Partial year")}</strong><span>{partialYears.map(year => year.note || t("{0} is incomplete.", fyLabel(year.fiscalYear))).join(' ')}</span></li>}
      </ul>
      <div className="uscis-charts">
        <ApprovalsChart rows={trend} selected={selectedYear} hover={hover} onHover={setHover} onSelect={year => update({ from: String(year), to: String(year) })} />
        <DenialRateChart rows={trend} selected={selectedYear} hover={hover} onHover={setHover} onSelect={year => update({ from: String(year), to: String(year) })} />
      </div>
      <p className="uscis-note">{t("Select a year to show it alone. {0}Source: USCIS H-1B Employer Data Hub.", state.state || state.industry ? (t("Charts follow the state and industry filters.") + " ") : '')}</p>
      <TrendTable rows={trend} />
    </section>

    <UscisCompare data={data} state={state} range={range} onChange={updateCompare} onFilter={update} petitioners={employers.data?.employers} />

    <Employers employers={employers} state={state} industries={data.industries} range={range} update={updateCompare}
      onCompare={key => updateCompare({ by: 'employer', employers: state.employers.includes(key) ? state.employers.filter(item => item !== key) : [...state.employers, key] })} />

    <section className="uscis-method" aria-labelledby="uscis-method-title">
      <h2 id="uscis-method-title">{t("What these numbers mean")}</h2>
      <ul>
        <li>{t("{0} A petition counts in the fiscal year USCIS first approved or denied it (October through September). Later outcomes, such as appeals or revocations, are not included, nor are petitions still pending.", <strong>{t("First decisions only.")}</strong>)}</li>
        <li>{t("{0} Counts are approved or denied workers (beneficiaries); one petition can name several.", <strong>{t("Workers, not petitions.")}</strong>)}</li>
        <li><strong>{t("Initial and continuing.")}</strong> {SERIES.map(series => `${t(series.label)}: ${t(series.description).toLowerCase()}.`).join(' ')}</li>
        <li>{t("{0} State and city are the petitioner’s mailing address, not where the employee works. Industry is the two-digit NAICS code the petitioner reported (99: unknown).", <strong>{t("Petitioner location.")}</strong>)}</li>
        <li>{t("{0} “Save as my view” keeps your state, industry and comparisons in this browser only, so the page opens on them next time.", <strong>{t("Your view.")}</strong>)}</li>
        <li>{t("{0} USCIS uses the most common spelling for each tax ID; older files abbreviate and cut names short. LaborLens combines spellings that differ only in punctuation or common abbreviations, and joins a cut-off name to the full name it begins with. Data is entered from paper forms and may contain errors.", <strong>{t("Names as filed.")}</strong>)}</li>
        {missingRecent && <li>{t("{0} LaborLens has {1}. USCIS currently publishes later fiscal years only in its interactive hub; they will be added when they can be imported.", <strong>{t("Coverage.")}</strong>, coverageLabel(years))}</li>}
      </ul>
      <p>{t("Source: {0} · {1}", <a href="https://www.uscis.gov/tools/reports-and-studies/h-1b-employer-data-hub" target="_blank" rel="noreferrer">{t("USCIS H-1B Employer Data Hub")}</a>, <Link to="/data">{t("LaborLens sources and methodology")} <FiArrowRight aria-hidden="true" /></Link>)}</p>
    </section>
  </article>;
}
