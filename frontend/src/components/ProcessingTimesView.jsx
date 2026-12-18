import { useTranslation } from '../i18n/language.js';
import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FiArrowRight, FiExternalLink, FiRefreshCw } from 'react-icons/fi';
import { useJSON } from '../utils/useJSON';
import { useResultTracking } from '../utils/useResultTracking';
import { track } from '../utils/analytics';
import { PageSkeleton } from './Loading';
import { Legend, Lines } from './StatCharts';
import { Segmented } from './Compare';
import {
  CASE_STATUS_URL, KINDS, PROCESSING_URL, chartRows, estimate, formatDate, formatMonth, formatNumber, kindOf, localDay, monthsFor,
  permAverages, readState, remainingTable, writeState,
} from '../utils/processingTimes';
import './ProcessingTimes.css';

const FAILURE = 'Processing times could not load. Please try again.';
const SOURCES = [{ key: 'oews', label: 'OEWS wage data' }, { key: 'nonOews', label: 'Other wage source' }];
const series = t => [{ key: 'p50', label: t('Median'), tone: 'approved' }, { key: 'p90', label: t('90th percentile'), tone: 'pending' }];
const days = (value, t) => Number.isFinite(value) ? t('{0} days', formatNumber(value, t)) : '—';
const checkedDate = (value, t) => value ? new Date(value).toLocaleDateString(t.locale, { month: 'long', day: 'numeric', year: 'numeric' }) : null;

function Stat({ label, value, detail, tone }) {
  return <div className={`pt-stat${tone ? ` is-${tone}` : ''}`}><dt>{label}</dt><dd>{value}</dd>{detail && <small>{detail}</small>}</div>;
}

function PermResult({ result }) {
  const t = useTranslation();
  const { dol, recent } = result;
  return <dl className="pt-stats">
    {dol && <Stat label={t("Expected decision at DOL’s pace")} value={formatDate(dol.expected, t)}
      detail={t("{0} after filing: DOL’s analyst review average for the last {1} days (as of {2})", days(dol.days, t), dol.periodDays, formatDate(dol.asOf, t))} tone="lead" />}
    {recent && <Stat label={t("Range from recent cases")} value={`${formatDate(recent.early, t)} – ${formatDate(recent.late, t)}`}
      detail={t("Half of the cases decided in {0} took {1}–{2} days; the median was {3}.", formatMonth(recent.month, t), recent.p25, recent.p75, recent.p50)} />}
    <Waited result={result} />
  </dl>;
}

function PwdResult({ result }) {
  const t = useTranslation();
  const { dol, recent, kind } = result;
  const position = dol && (dol.position === 'ahead'
    ? t("Yours was received {0} {1} after that.", dol.gap, dol.gap === 1 ? t("month") : t("months"))
    : dol.position === 'current' ? t("DOL is working on your receipt month now.")
      : t("DOL has moved past your receipt month. If you have no determination yet, check the case status."));
  return <dl className="pt-stats">
    {dol && <Stat label={t("DOL is issuing determinations for")} value={t("Requests received in {0}", formatMonth(dol.processing, t))}
      detail={<>{t("{0} queue · {1} · as of {2}.", kind.queue, t(SOURCES.find(item => item.key === dol.source).label), formatDate(dol.asOf, t))} {position}</>} tone="lead" />}
    {dol && Number.isFinite(dol.waitingBefore) && <Stat label={t("Requests still waiting from earlier months")} value={formatNumber(dol.waitingBefore, t)}
      detail={<>{Number.isFinite(dol.waitingSame) ? t("Plus {0} from your own receipt month.", formatNumber(dol.waitingSame, t)) : null}{' '}
        {dol.listedThrough && dol.filedMonth > dol.listedThrough ? t("DOL lists months only through {0}.", formatMonth(dol.listedThrough, t)) : null}</>} />}
    {(dol || recent) && <Stat label={t("Expected determination")}
      value={dol?.reach ? t("Around {0}", formatDate(dol.reach, t)) : dol && dol.position !== 'ahead' ? t("Any time now") : formatDate(recent.typical, t)}
      detail={<>{dol?.reachBasis === 'pace' ? t("When DOL reaches your receipt month, at the pace its queue moved from {0} to {1}.", formatDate(dol.pace.from.asOf, t), formatDate(dol.pace.to.asOf, t)) + ' '
        : dol?.reachBasis === 'lag' ? t("When DOL reaches your receipt month, if it keeps working about {0} {1} behind.", dol.lag, dol.lag === 1 ? t("month") : t("months")) + ' ' : null}
        {recent ? t("Half of the requests decided in {0} took {1}–{2} days ({3} – {4}).", formatMonth(recent.month, t), recent.p25, recent.p75, formatDate(recent.early, t), formatDate(recent.late, t)) : null}</>} />}
    <Waited result={result} />
  </dl>;
}

function Waited({ result }) {
  const t = useTranslation();
  return <Stat label={t("Waiting so far")} value={days(result.elapsed, t)} tone={result.overdue ? 'warn' : undefined}
    detail={result.overdue ? t("Longer than 9 in 10 recently decided cases ({0} or more). Check the case status with DOL.", days(result.recent.p90, t))
      : t("Since DOL received it on {0}.", formatDate(result.filed, t))} />;
}

function Estimator({ data, state, update }) {
  const t = useTranslation();
  const today = localDay();
  const kind = kindOf(state.type);
  const result = useMemo(() => estimate(data, { ...state, today }), [data, state, today]);
  useResultTracking(state.filed ? JSON.stringify(state) : null, Boolean(result && !result.error), () => {
    track('processing_time_estimate', { case_type: kind.key, ...(result.dol?.position ? { queue_position: result.dol.position } : {}), overdue: result.overdue ? 'yes' : 'no' });
  }, 500);
  return <section className="pt-estimate" aria-labelledby="pt-estimate-title">
    <h2 id="pt-estimate-title">{t("Estimate a wait")}</h2>
    <div className="pt-form">
      <label>{t("Case")}
        <select className="search-input" value={state.type} onChange={event => update({ type: event.target.value })}>
          {KINDS.map(item => <option key={item.key} value={item.key}>{t(item.label)}</option>)}
        </select>
      </label>
      <label>{t("Date DOL received it")}
        <input className="search-input" type="date" value={state.filed} min="2010-01-01" max={today} onChange={event => update({ filed: event.target.value })} />
      </label>
      {kind.program === 'pwd' && <div className="pt-source"><span>{t("Wage source requested")}</span>
        <Segmented label={t("Wage source requested")} options={SOURCES} value={state.source} onChange={source => update({ source })} /></div>}
    </div>
    {!result && <p className="pt-hint">{t("Enter the receipt date from DOL’s confirmation, or the filing date your employer or attorney gave you.")}</p>}
    {result?.error && <p className="pt-hint" role="alert">{t(result.error)}</p>}
    {result && !result.error && <div aria-live="polite">
      {kind.program === 'perm' ? <PermResult result={result} /> : <PwdResult result={result} />}
      {!result.dol && !result.recent && <p className="pt-hint">{t("There are no recent figures for this kind of case yet.")}</p>}
    </div>}
    <p className="pt-note">{t("An estimate from public figures, not your case’s status. {0} Cases DOL audits or sends to supervised recruitment take longer, and DOL does not publish their times. For the status of one case, use {1} or ask your employer or attorney.",
      kind.program === 'perm' ? t("Most PERM cases go through analyst review.") : t("Redeterminations and Center Director reviews are separate queues."),
      <a href={CASE_STATUS_URL} target="_blank" rel="noreferrer">{t("DOL’s case status search")}<FiExternalLink aria-hidden="true" /></a>)}</p>
  </section>;
}

function DolNow({ flag, source }) {
  const t = useTranslation();
  const averages = permAverages({ flag });
  const remaining = remainingTable(flag.pwd);
  const appeals = [[t("Redeterminations"), flag.pwd.redeterminations], [t("Center Director reviews"), flag.pwd.centerDirectorReviews]]
    .filter(([, rows]) => rows?.some(row => row.month));
  return <section className="pt-now" aria-labelledby="pt-now-title">
    <h2 id="pt-now-title">{t("Where DOL is now")}</h2>
    <div className="pt-now-grid">
      <div>
        <h3>{t("PERM analyst review: average days to a decision")}</h3>
        <dl className="pt-stats is-compact">{averages.map(row => <Stat key={row.periodDays} label={t("Last {0} days", row.periodDays)} value={days(row.days, t)} />)}</dl>
        <p className="pt-note">{t("Cases DOL decided in each period, as of {0}.", formatDate(flag.perm.averageDaysAsOf, t))}
          {flag.perm.queues.filter(row => row.month).map(row => <span key={row.queue}> {t("{0}: DOL is reviewing requests from {1}.", /^reconsideration request to co$/i.test(row.queue) ? t("Reconsideration requests to the Certifying Officer") : row.queue, formatMonth(row.month, t))}</span>)}</p>
      </div>
      <div>
        <h3>{t("Prevailing wage: the receipt month DOL is working on")}</h3>
        <div className="pt-table-scroll" tabIndex={0} role="region" aria-label={t("Prevailing wage: the receipt month DOL is working on")}>
          <table className="pt-table">
            <thead><tr><th scope="col">{t("Queue")}</th><th scope="col">{t("OEWS wage data")}</th><th scope="col">{t("Other wage source")}</th></tr></thead>
            <tbody>{flag.pwd.queues.map(row => <tr key={row.queue}><th scope="row">{row.queue}</th>
              <td className={source === 'oews' ? 'is-current' : undefined}>{formatMonth(row.oews, t)}</td><td className={source === 'nonOews' ? 'is-current' : undefined}>{formatMonth(row.nonOews, t)}</td></tr>)}</tbody>
          </table>
        </div>
        {appeals.map(([label, rows]) => <p className="pt-note" key={label}><strong>{label}:</strong> {rows.filter(row => row.month).map(row => `${row.queue} ${formatMonth(row.month, t)}`).join(' · ')}</p>)}
        <p className="pt-note">{t("As of {0}. OEWS is the government wage survey most requests use; other sources include employer surveys and union contracts.", formatDate(flag.pwd.asOf, t))}</p>
      </div>
    </div>
    {remaining.rows.length > 0 && <>
      <h3>{t("Prevailing wage requests still waiting, by receipt month")}</h3>
      <div className="pt-table-scroll" tabIndex={0} role="region" aria-label={t("Prevailing wage requests still waiting, by receipt month")}>
        <table className="pt-table">
          <thead><tr><th scope="col">{t("Received")}</th>{remaining.queues.map(queue => <th scope="col" key={queue}>{queue}</th>)}</tr></thead>
          <tbody>{remaining.rows.map(row => <tr key={row.month}><th scope="row">{formatMonth(row.month, t)}</th>{row.counts.map((count, index) => <td key={remaining.queues[index]}>{formatNumber(count, t)}</td>)}</tr>)}</tbody>
        </table>
      </div>
      <p className="pt-note">{t("DOL leaves out withdrawn requests, so earlier months can change.")}</p>
    </>}
  </section>;
}

function Trends({ data, kind }) {
  const t = useTranslation();
  const months = monthsFor(data, kind);
  const rows = chartRows(months, t);
  const ordered = [...months].reverse();
  return <section className="pt-trends" aria-labelledby="pt-trends-title">
    <h2 id="pt-trends-title">{t("How long recent cases took: {0}", t(kind.short))}</h2>
    {rows.filter(row => Number.isFinite(row.values.p50)).length < 2 ? <p className="pt-hint">{t("Too few disclosed cases to chart for this kind of case.")}</p> : <>
      <Legend series={series(t)} />
      <Lines title={t("Days from receipt to decision")} subtitle={t("Cases decided in each month, from DOL disclosure files")} rows={rows} series={series(t)} breakGaps format={value => formatNumber(Math.round(value), t)}
        describe={row => Number.isFinite(row.values.p50) ? t("{0}: median {1} days; 1 in 10 took {2} days or more.", row.title, row.values.p50, row.values.p90)
          : t("{0}: {1} decided cases, too few to measure.", row.title, formatNumber(row.month.count, t))}
        tooltip={row => !Number.isFinite(row.values.p50) ? <p className="pt-tooltip-note">{t("{0} decided cases, too few to measure.", formatNumber(row.month.count, t))}</p> : <dl className="pt-tooltip">
          <div><dt>{t("Decided")}</dt><dd>{formatNumber(row.month.measured, t)}</dd></div>
          <div><dt>{t("Middle half")}</dt><dd>{days(row.month.p25, t)} – {formatNumber(row.month.p75, t)}</dd></div>
          <div><dt>{t("Median")}</dt><dd>{days(row.values.p50, t)}</dd></div>
          <div><dt>{t("90th percentile")}</dt><dd>{days(row.values.p90, t)}</dd></div>
        </dl>} />
      {rows.some(row => !Number.isFinite(row.values.p50)) && <p className="pt-note">{t("A month without a point had fewer than {0} decided cases, as when DOL stopped work during a government shutdown.", data.disclosures.minCases)}</p>}
      {rows.some(row => row.incomplete) && <p className="pt-note">{t("* The latest month is only partly in DOL’s files so far.")}</p>}
      <details className="pt-details"><summary>{t("Show the numbers")}</summary>
        <div className="pt-table-scroll"><table className="pt-table">
          <thead><tr><th scope="col">{t("Decided in")}</th><th scope="col">{t("Cases")}</th><th scope="col">{t("25th percentile")}</th><th scope="col">{t("Median")}</th><th scope="col">{t("75th percentile")}</th><th scope="col">{t("90th percentile")}</th></tr></thead>
          <tbody>{ordered.map(month => <tr key={month.month}><th scope="row">{formatMonth(month.month, t)}{month.incomplete ? '*' : ''}</th>
            <td>{formatNumber(month.count, t)}</td><td>{formatNumber(month.p25, t)}</td><td>{formatNumber(month.p50, t)}</td><td>{formatNumber(month.p75, t)}</td><td>{formatNumber(month.p90, t)}</td></tr>)}</tbody>
        </table></div>
        <p className="pt-note">{t("Days from receipt to decision. A quarter of the month’s cases took no longer than the 25th percentile, half no longer than the median, and nine in ten no longer than the 90th percentile. Months with fewer than {0} cases show counts only.", data.disclosures.minCases)}</p>
      </details>
    </>}
  </section>;
}

export default function ProcessingTimesView() {
  const t = useTranslation();
  const [params, setParams] = useSearchParams();
  const state = readState(params);
  const update = changes => setParams(writeState({ ...state, ...changes }), { replace: true });
  const { data, error, retry } = useJSON(PROCESSING_URL, FAILURE);
  const kind = kindOf(state.type);
  const intro = <header className="pt-intro">
    <p className="section-kicker">{t("DOL processing times")}</p>
    <h1>{t("PERM and prevailing wage processing times")}</h1>
    <p>{t("How long the Department of Labor takes to issue prevailing wage determinations and decide PERM labor certifications: what DOL says it is working on this month, how long recently decided cases took, and what that means for a case received on a given date.")}</p>
  </header>;

  if (!data) return <article className="pt-page">{intro}
    {error ? <div className="search-state" role="alert"><p>{error}</p><button className="btn" type="button" onClick={retry}><FiRefreshCw aria-hidden="true" /> {t("Try again")}</button></div>
      : <PageSkeleton label={t("Loading processing times…")} controls={2} stats={3} chart rows={5} />}</article>;

  const checked = checkedDate(data.source.checkedAt, t);
  return <article className="pt-page">
    {intro}
    {!data.flag && !data.disclosures && <div className="search-state"><h2>{t("Processing times are being imported")}</h2><p>{t("DOL’s figures will appear after the next daily check.")}</p></div>}
    <Estimator data={data} state={state} update={update} />
    {data.flag && <DolNow flag={data.flag} source={kind.program === 'pwd' ? state.source : null} />}
    {data.disclosures && <Trends data={data} kind={kind} />}

    <section className="pt-method" aria-labelledby="pt-method-title">
      <h2 id="pt-method-title">{t("What these numbers mean")}</h2>
      <ul>
        <li>{t("{0} DOL’s FLAG page lists, once a month, the receipt month each prevailing wage queue is working on, the requests still waiting, and the average days PERM analyst review took. LaborLens checks it daily and shows DOL’s figures as published.", <strong>{t("DOL’s figures.")}</strong>)}</li>
        <li>{t("{0} Days from the date DOL received a case to its decision, for every PERM case certified or denied and every prevailing wage determination issued in each month. Withdrawn cases, redeterminations and reviews are left out. DOL publishes these files each quarter, so the latest month is a few months old.", <strong>{t("Recent cases.")}</strong>)}</li>
        <li>{t("{0} The date DOL’s average puts a decision at, and the range the middle half of recently decided cases fell in. It assumes DOL keeps its recent pace, which changes with staffing, filing volume and government shutdowns.", <strong>{t("Estimates.")}</strong>)}</li>
        <li>{t("{0} LaborLens does not look up individual cases: DOL’s case status search is protected against automated use and FLAG accounts belong to employers and their attorneys.", <strong>{t("Your own case.")}</strong>)}</li>
      </ul>
      <p>{t("Source: {0}{1} · {2} · {3}", <a href={data.source.url} target="_blank" rel="noreferrer">{t("DOL FLAG processing times")}</a>, checked ? ' ' + t("· checked {0}", checked) : '',
        <Link to="/perm">{t("Search PERM cases")}</Link>, <Link to="/data">{t("LaborLens sources and methodology")} <FiArrowRight aria-hidden="true" /></Link>)}</p>
    </section>
  </article>;
}
