import { useTranslation } from '../i18n/language.js';
import { Link, useSearchParams } from 'react-router-dom';
import { FiArrowRight, FiExternalLink, FiRefreshCw } from 'react-icons/fi';
import { useJSON } from '../utils/useJSON';
import { useResultTracking } from '../utils/useResultTracking';
import { track } from '../utils/analytics';
import { PageSkeleton } from './Loading';
import { Legend, Lines } from './StatCharts';
import { PROCESSING_PATH, PROCESSING_URL, formatDate, formatMonth, formatNumber, localDay } from '../utils/processingTimes';
import {
  BULLETIN_URL, CATEGORIES, categoryOf, changeOf, chartRows, countriesFor, countryOf, latestChart, permStep, readState, timeline, writeState,
} from '../utils/visaBulletin';
import './ProcessingTimes.css';
import './VisaBulletin.css';

const FAILURE = 'Visa Bulletin dates could not load. Please try again.';
const CHART_NAMES = { final: 'Final Action Dates', filing: 'Dates for Filing', unknown: 'the chart USCIS copied' };
const series = t => [{ key: 'final', label: t("Final Action Dates"), tone: 'approved' }, { key: 'filing', label: t("Dates for Filing"), tone: 'pending' }];
const cutoff = (value, t) => value === 'C' ? t("Current (C)") : value === 'U' ? t("Unavailable (U)") : formatDate(value, t);
const span = (days, t) => {
  const months = Math.round(days / (365.25 / 12));
  if (months < 12) return t("{0} months", formatNumber(Math.max(0, months), t));
  const years = Math.round(months / 12 * 10) / 10;
  return t("{0} years", formatNumber(years, t));
};

function Step({ label, value, detail, state }) {
  return <li className={`vb-step is-${state}`}><span className="vb-step-mark" aria-hidden="true" />
    <div><h3>{label}</h3><p className="vb-step-value">{value}</p>{detail && <div className="vb-step-detail">{detail}</div>}</div></li>;
}

function Timeline({ data, processing, state, update }) {
  const t = useTranslation();
  const today = localDay();
  const category = categoryOf(state.category);
  const countries = countriesFor(data);
  const country = countries.find(item => item.key === state.country) || countries[0];
  const result = timeline(data, { category: category.key, country: country.key, pd: state.pd, today });
  const perm = category.perm && result && !result.error ? permStep(processing, state.pd, today) : null;
  useResultTracking(state.pd ? JSON.stringify(state) : null, Boolean(result && !result.error), () => {
    track('visa_bulletin_timeline', { category: category.key, country: country.key, can_file: result.filing?.current ? 'yes' : 'no', final_current: result.final?.current ? 'yes' : 'no' });
  }, 500);
  const month = result && !result.error ? formatMonth(result.month, t) : '';
  const bulletin = result?.bulletinUrl && <a href={result.bulletinUrl} target="_blank" rel="noreferrer">{t("the State Department’s {0} bulletin", month)}<FiExternalLink aria-hidden="true" /></a>;
  const final = result?.final;
  const reach = result?.paces?.filter(item => item.month).map(item => item.month).sort() || [];

  return <section className="pt-estimate" aria-labelledby="vb-timeline-title">
    <h2 id="vb-timeline-title">{t("Your green card timeline")}</h2>
    <div className="pt-form">
      <label>{t("Category")}
        <select className="search-input" value={category.key} onChange={event => update({ category: event.target.value })}>
          {CATEGORIES.map(item => <option key={item.key} value={item.key}>{t(item.label)}</option>)}
        </select>
      </label>
      <label>{t("Country of birth")}
        <select className="search-input" value={country.key} onChange={event => update({ country: event.target.value })}>
          {countries.map(item => <option key={item.key} value={item.key}>{t(item.label)}</option>)}
        </select>
      </label>
      <label>{t("Priority date")}
        <input className="search-input" type="date" value={state.pd} min="1990-01-01" max={today} onChange={event => update({ pd: event.target.value })} />
      </label>
    </div>
    {!result && <p className="pt-hint">{t("Your priority date is the date DOL received your PERM application, or the date USCIS received your I-140 if it needed no PERM. It is on the I-140 receipt and approval notices.")}</p>}
    {result?.error && <p className="pt-hint" role="alert">{t(result.error)}</p>}
    {result && !result.error && <div aria-live="polite">
      <p className="vb-waited">{t("Priority date {0}: waiting {1} so far.", formatDate(result.pd, t), span(result.waited, t))}</p>
      <ol className="vb-steps">
        {category.perm && <Step label={t("PERM labor certification")} state={perm?.past !== false ? 'done' : 'now'}
          value={perm ? (perm.past ? t("Likely decided by now") : t("Around {0}", formatDate(perm.expected, t))) : t("Filed on your priority date")}
          detail={<>{perm && t("At DOL’s average for the last 30 days ({0} days, as of {1}).", formatNumber(perm.days, t), formatDate(perm.asOf, t))}{' '}
            <Link to={`${PROCESSING_PATH}?filed=${result.pd}`}>{t("PERM processing times")} <FiArrowRight aria-hidden="true" /></Link>
            <span className="vb-aside">{' '}{t("A national interest waiver (NIW) needs no PERM; its priority date is the I-140 filing date.")}</span></>} />}
        <Step label={t("I-140 immigrant petition")} state={category.perm && perm && !perm.past ? 'later' : 'done'}
          value={category.perm ? t("Within 180 days of PERM certification") : t("Filed on your priority date")}
          detail={<>{category.perm ? t("A certified PERM is valid for 180 days; the I-140 keeps the PERM’s priority date.") : null}{' '}
            <Link to="/i140">{t("I-140 approvals and the visa backlog")} <FiArrowRight aria-hidden="true" /></Link></>} />
        {result.filing && <Step label={t("Green card application (Form I-485)")} state={result.filing.current ? 'now' : 'later'}
          value={result.filing.current ? t("You can file in {0}", month) : t("Not yet in {0}", month)}
          detail={t("For {0}, USCIS accepts applications under {1}: {2} for {3}, {4}. {5}", month, t(CHART_NAMES[result.filing.chart]), cutoff(result.filing.value, t), t(category.short), t(country.label),
            result.filing.current ? t("This is for applicants in the United States; the I-485 can be filed with the I-140 or after it.") : t("Your priority date must be earlier than that date."))} />}
        {final && <Step label={t("Green card approval (Final Action Date)")} state={final.current ? 'now' : 'later'}
          value={final.current ? t("Your date is current") : !final.known ? t("Not available") : reach.length
            ? (reach[0] === reach.at(-1) ? t("About {0}", formatMonth(reach[0], t)) : t("About {0} – {1}", formatMonth(reach[0], t), formatMonth(reach.at(-1), t)))
            : t("{0} behind", span(final.behindDays, t))}
          detail={<>
            <p>{final.known ? t("Final Action Date for {0}: {1}.", formatMonth(final.known.month, t), cutoff(final.known.value, t)) : null}{' '}
              {final.value === 'U' ? t("In {0}, visa numbers in this category were not authorized for issuance (“Unavailable (U)”).", formatMonth(final.month, t)) : null}{' '}
              {!final.current && final.behindDays > 0 ? t("Your priority date is {0} after it.", span(final.behindDays, t)) : null}</p>
            {result.paces.map(item => <p key={item.pace.windowMonths}>{item.stalled
              ? t("In the {0} months to {1}, it did not move forward.", item.pace.windowMonths, formatMonth(item.pace.to.month, t))
              : item.tooFar ? t("At the pace of the {0} months to {1}, it would take more than 50 years.", item.pace.windowMonths, formatMonth(item.pace.to.month, t))
                : t("It moved {0} in the {1} months to {2}; at that pace it reaches your date in about {3}.", span(item.pace.daysPerMonth * item.pace.months, t),
                  item.pace.windowMonths, formatMonth(item.pace.to.month, t), formatMonth(item.month, t))}</p>)}
            {final.stale && <p className="vb-warn">{final.earlierYear
              ? t("These are the newest Final Action Dates on USCIS’s pages, from the previous fiscal year; they often change in October. See {0} for this month’s.", bulletin)
              : t("USCIS’s pages after {0} copy Dates for Filing instead. See {1} for this month’s Final Action Dates.", formatMonth(final.month, t), bulletin)}</p>}
          </>} />}
      </ol>
    </div>}
    <p className="pt-note">{t("A reading of public cutoff dates, not legal advice or your case’s status. The State Department sets cutoffs each month, and they can stand still or move back (retrogress).")}</p>
  </section>;
}

function Change({ data, chart, category, country, month }) {
  const t = useTranslation();
  const change = changeOf(data, chart, category, country, month);
  if (!change) return null;
  if (change.months === 0) return <small className="vb-change">{t("No change")}</small>;
  if (change.months === null) return <small className="vb-change">{t("Was {0}", cutoff(change.from, t))}</small>;
  return <small className={`vb-change ${change.months > 0 ? 'is-up' : 'is-down'}`}>{change.months > 0 ? '+' : '−'}{t("{0} mo", formatNumber(Math.abs(change.months), t))}</small>;
}

function ChartTable({ data, chart, entry, selected }) {
  const t = useTranslation();
  const columns = countriesFor({ months: [entry] });
  const title = `${t(CHART_NAMES[chart])}: ${formatMonth(entry.month, t)}`;
  return <div>
    <h3>{title}</h3>
    <div className="pt-table-scroll" tabIndex={0} role="region" aria-label={title}>
      <table className="pt-table vb-table">
        <thead><tr><th scope="col">{t("Category")}</th>{columns.map(country => <th scope="col" key={country.key}>{t(country.label)}</th>)}</tr></thead>
        <tbody>{CATEGORIES.map(category => <tr key={category.key}><th scope="row">{t(category.short)}</th>
          {columns.map(country => {
            const value = entry[chart]?.[category.key]?.[country.key];
            const current = selected.category === category.key && selected.country === country.key;
            return <td key={country.key} className={current ? 'is-current' : undefined}>{value === undefined ? '—' : cutoff(value, t)}
              {value !== undefined && <Change data={data} chart={chart} category={category.key} country={country.key} month={entry.month} />}</td>;
          })}</tr>)}</tbody>
      </table>
    </div>
  </div>;
}

function Charts({ data, state }) {
  const t = useTranslation();
  const newest = data.months.at(-1);
  const tables = ['filing', 'final'].map(chart => [chart, latestChart(data, chart)]).filter(([, entry]) => entry)
    .sort((a, b) => b[1].month.localeCompare(a[1].month));
  return <section className="pt-now" aria-labelledby="vb-charts-title">
    <h2 id="vb-charts-title">{t("Employment-based cutoff dates")}</h2>
    <p className="pt-note">{t("USCIS’s page for {0} copies {1}. A priority date earlier than the cutoff is current; “Current (C)” means every date is. Changes are from the previous month that gave the same chart.", formatMonth(newest.month, t),
      t(CHART_NAMES[tables[0]?.[1].month === newest.month ? tables[0][0] : 'unknown']))}</p>
    <div className="pt-now-grid vb-charts">{tables.map(([chart, entry]) => <ChartTable key={chart} data={data} chart={chart} entry={entry} selected={state} />)}</div>
  </section>;
}

function History({ data, state }) {
  const t = useTranslation();
  const category = categoryOf(state.category), country = countryOf(state.country);
  const rows = chartRows(data, category.key, country.key, (month, style) => formatMonth(month, t, style));
  const years = value => t("{0} yr", formatNumber(Math.round(value * 10) / 10, t));
  return <section className="pt-trends" aria-labelledby="vb-history-title">
    <h2 id="vb-history-title">{t("How far back the cutoff is: {0}, {1}", t(category.short), t(country.label))}</h2>
    <Legend series={series(t)} />
    <Lines title={t("Years between each bulletin and its cutoff date")} subtitle={t("Each month shows the chart USCIS copied; 0 means current")} rows={rows} series={series(t)} breakGaps format={years}
      describe={row => [row.title, ...Object.entries(row.cutoffs).map(([chart, value]) => `${t(CHART_NAMES[chart])}: ${cutoff(value, t)}`)].join('. ')}
      tooltip={row => <dl className="pt-tooltip">{Object.entries(row.cutoffs).map(([chart, value]) => <div key={chart}><dt>{t(CHART_NAMES[chart])}</dt><dd>{cutoff(value, t)}</dd></div>)}</dl>} />
    <p className="pt-note">{t("Rising lines mean a longer wait. A gap is a month USCIS copied the other chart, or a month with no visa numbers authorized (“Unavailable (U)”).")}</p>
    <details className="pt-details"><summary>{t("Show the numbers")}</summary>
      <div className="pt-table-scroll"><table className="pt-table">
        <thead><tr><th scope="col">{t("Bulletin")}</th><th scope="col">{t("Final Action Dates")}</th><th scope="col">{t("Dates for Filing")}</th></tr></thead>
        <tbody>{[...rows].reverse().map(row => <tr key={row.key}><th scope="row"><a href={data.months.find(entry => entry.month === row.key).url} target="_blank" rel="noreferrer">{row.title}</a></th>
          <td>{row.cutoffs.final ? cutoff(row.cutoffs.final, t) : '—'}</td><td>{row.cutoffs.filing ? cutoff(row.cutoffs.filing, t) : '—'}</td></tr>)}</tbody>
      </table></div>
    </details>
  </section>;
}

export default function VisaBulletinView() {
  const t = useTranslation();
  const [params, setParams] = useSearchParams();
  const state = readState(params);
  const update = changes => setParams(writeState({ ...state, ...changes }), { replace: true });
  const { data, error, retry } = useJSON(BULLETIN_URL, FAILURE);
  const { data: processing } = useJSON(PROCESSING_URL);
  const intro = <header className="pt-intro">
    <p className="section-kicker">{t("Visa Bulletin")}</p>
    <h1>{t("Visa Bulletin dates and your green card timeline")}</h1>
    <p>{t("Employment-based green cards are limited each year and by country of birth, so most workers wait for their priority date to become current in the State Department’s monthly Visa Bulletin. See where the cutoffs stand, how far they moved, and what that means for your priority date.")}</p>
  </header>;

  if (!data) return <article className="pt-page">{intro}
    {error ? <div className="search-state" role="alert"><p>{error}</p><button className="btn" type="button" onClick={retry}><FiRefreshCw aria-hidden="true" /> {t("Try again")}</button></div>
      : <PageSkeleton label={t("Loading Visa Bulletin dates…")} controls={3} stats={3} chart rows={5} />}</article>;
  if (!data.months.length) return <article className="pt-page">{intro}
    <div className="search-state"><h2>{t("Visa Bulletin dates are being imported")}</h2><p>{t("They will appear after the next daily check.")}</p></div></article>;

  const checked = data.source.checkedAt ? new Date(data.source.checkedAt).toLocaleDateString(t.locale, { month: 'long', day: 'numeric', year: 'numeric' }) : null;
  return <article className="pt-page">
    {intro}
    <Timeline data={data} processing={processing} state={state} update={update} />
    <Charts data={data} state={state} />
    <History data={data} state={state} />
    <section className="pt-method" aria-labelledby="vb-method-title">
      <h2 id="vb-method-title">{t("What these dates mean")}</h2>
      <ul>
        <li>{t("{0} When a green card can be approved: the priority date must be earlier than the cutoff for the category and country of birth.", <strong>{t("Final Action Dates.")}</strong>)}</li>
        <li>{t("{0} When an application can be filed, if USCIS says so that month. Each month USCIS tells applicants in the United States which of the two charts to use.", <strong>{t("Dates for Filing.")}</strong>)}</li>
        <li>{t("{0} LaborLens reads USCIS’s copy of the chart it designates each month, checked daily. In months USCIS designates Dates for Filing, its page does not repeat the Final Action Dates, so LaborLens shows the newest ones it has and links to the State Department’s bulletin, which does not allow automated reading.", <strong>{t("Where the dates come from.")}</strong>)}</li>
        <li>{t("{0} How far Final Action Dates moved over the last 12 and 36 months, carried forward. Retrogression, unused visas from other categories and changes in law make real movement uneven.", <strong>{t("Estimates.")}</strong>)}</li>
      </ul>
      <p>{t("Sources: {0} · {1}{2} · {3}", <a href={data.source.url} target="_blank" rel="noreferrer">{t("USCIS adjustment of status filing charts")}</a>,
        <a href={data.source.stateUrl} target="_blank" rel="noreferrer">{t("State Department Visa Bulletin")}</a>, checked ? ' ' + t("· checked {0}", checked) : '',
        <Link to="/data">{t("LaborLens sources and methodology")} <FiArrowRight aria-hidden="true" /></Link>)}</p>
    </section>
  </article>;
}
