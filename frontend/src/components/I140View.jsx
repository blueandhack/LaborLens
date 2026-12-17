import { useTranslation } from '../i18n/language.js';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FiArrowRight, FiRefreshCw, FiStar } from 'react-icons/fi';
import { cachedJSON, getJSON } from '../utils/api';
import { PageSkeleton } from './Loading';
import { STATES } from '../utils/states';
import { compact, formatCount, formatRate } from '../utils/uscisPresentation';
import { CATEGORY_CODES, COMPARE_METRICS, INCOMPLETE_SHARE, MAX_COMPARE, SHORT_LABELS, awaitingColumns, backlogMonths, categorySummary, denialRate, formatMonths, levelOf,
  quarterLabel, quarterMonths, readI140State, suggestedCompare, titleCase, writeI140State } from '../utils/i140Presentation';
import { Legend, Lines, StackedColumns } from './StatCharts';
import { CompareChart, CompareCheck, Segmented } from './Compare';
import { browserStore } from '../utils/browserStore';
import YearRange from './YearRange';
import { inRange, normalizeRange } from '../utils/yearRange';
import './UscisView.css';
import './I140View.css';

const decisions = t => [{ key: 'approved', label: t('Approved'), tone: 'approved' }, { key: 'denied', label: t('Denied'), tone: 'denied' }];
const outcomes = t => [...decisions(t), { key: 'pending', label: t('Pending or other'), tone: 'pending' }];
const stateNames = new Set(STATES.map(([, name]) => name.toLowerCase()));
const Values = ({ rows }) => <dl>{rows.map(([label, value, tone]) => <div key={label}><dt>{tone && <i className={`stat-swatch tone-${tone}`} />}{label}</dt><dd>{value}</dd></div>)}</dl>;
const shortMonths = (value, t) => Number.isFinite(value) ? t("{0} mo", Math.round(value)) : '—';
const signed = value => Number.isFinite(value) ? `${value > 0 ? '+' : value < 0 ? '−' : ''}${formatRate(Math.abs(value))}` : '—';

// The saved category lives in this browser; the prerendered page has none.
const savedStore = browserStore('i140Category');
const readSaved = () => { const value = savedStore.read(); return CATEGORY_CODES.includes(value) ? value : ''; };

function Breakdown({ title, note, rows, category, kind }) {
  const t = useTranslation();
  const [open, setOpen] = useState(false);
  if (!rows?.receipts) return null;
  const approvals = new Map((rows.approvals || []).map(row => [row.name, row.values[category] ?? 0]));
  const total = rows.receipts.find(row => row.name === 'Total')?.values[category] || 0;
  const list = rows.receipts.filter(row => row.name !== 'Total').map(row => ({ name: row.name, receipts: row.values[category] ?? 0, approvals: approvals.get(row.name) ?? 0 }))
    .filter(row => row.receipts || row.approvals).sort((a, b) => (a.name === 'Unknown') - (b.name === 'Unknown') || b.receipts - a.receipts);
  const shown = open ? list : list.slice(0, 12);
  const largest = Math.max(1, ...list.map(row => row.receipts));
  const display = name => kind === 'country' ? titleCase(name) : name;
  return <section className="i140-breakdown" aria-labelledby={`i140-${kind}`}>
    <h3 id={`i140-${kind}`}>{title}</h3><p className="uscis-note">{note}</p>
    <div className="uscis-table-scroll"><table className="uscis-employer-table">
      <thead><tr><th scope="col">{kind === 'country' ? t("Country of birth") : t("Beneficiary state")}</th><th scope="col">{t("Received")}</th><th scope="col">{t("Share")}</th><th scope="col">{t("Approved")}</th></tr></thead>
      <tbody>{shown.map(row => <tr key={row.name}><th scope="row">{display(row.name)}{kind === 'state' && !stateNames.has(row.name.toLowerCase()) && row.name !== 'Unknown' && <small>{t("Territory or abroad")}</small>}</th>
        <td>{formatCount(row.receipts)}</td><td><span className="i140-share" aria-hidden="true"><i style={{ '--share': row.receipts / largest }} /></span>{formatRate(total ? row.receipts / total : null)}</td><td>{formatCount(row.approvals)}</td></tr>)}</tbody>
    </table></div>
    {list.length > 12 && <button type="button" className="text-button" onClick={() => setOpen(value => !value)}>{open ? t("Show fewer") : t("Show all {0}", list.length)}</button>}
  </section>;
}

// Every category side by side for one period, and up to four of them over time.
function Compare({ data, all, start, end, rangeIndexes, category, compare, suggested, metric, periodLabel, onChange }) {
  const t = useTranslation();
  const series = compare.map((code, index) => ({ key: code, label: t(SHORT_LABELS[code]), tone: `s${index + 1}` }));
  const names = Object.fromEntries(data.categories.map(item => [item.code, t(item.label)]));
  const measure = COMPARE_METRICS.find(item => item.key === metric);
  const valueOf = (index, code) => {
    const values = all[index].categories[code] || {};
    return metric === 'rate' ? denialRate(values.approved || 0, values.denied || 0) : metric === 'backlog' ? backlogMonths(all, index, code) : values[metric] ?? null;
  };
  const format = measure.rate ? formatRate : measure.months ? value => shortMonths(value, t) : formatCount;
  const rows = rangeIndexes.map(index => {
    const quarter = all[index];
    return { key: `${quarter.fiscalYear}-${quarter.quarter}`, label: quarterLabel(quarter.fiscalYear, quarter.quarter, t),
      title: `${quarterLabel(quarter.fiscalYear, quarter.quarter, t)} · ${quarterMonths(quarter.fiscalYear, quarter.quarter, t)}`, values: Object.fromEntries(compare.map(code => [code, valueOf(index, code)])) };
  });
  const toggle = code => onChange({ compare: compare.includes(code) ? compare.filter(item => item !== code) : [...compare, code] });
  return <section className="uscis-trends i140-compare" aria-labelledby="i140-compare">
    <h2 id="i140-compare" className="i140-section-title">{t("Compare categories")}</h2>
    <p className="uscis-note">{t("All categories for {0}. Tick up to {1} to chart them together; select a name to show it above.", periodLabel, MAX_COMPARE)}</p>
    <div className="uscis-table-scroll"><table className="uscis-employer-table compare-scorecard">
      <thead><tr><th scope="col" className="compare-check">{t("Chart")}</th><th scope="col">{t("Category")}</th><th scope="col">{t("Received")}</th><th scope="col">{t("vs. prior period")}</th><th scope="col">{t("Approved")}</th><th scope="col">{t("Denied")}</th>
        <th scope="col">{t("Denial rate")}</th><th scope="col">{t("Pending at end")}</th><th scope="col"><abbr title={t("Pending petitions ÷ average decided per quarter over the last four quarters")}>{t("Backlog")}</abbr></th></tr></thead>
      <tbody>{data.categories.map(item => {
        const row = categorySummary(all, start, end, item.code);
        const sub = item.level !== item.code && item.code !== 'all';
        return <tr key={item.code} className={[item.code === category && 'is-selected', sub && 'is-sub', item.code === 'all' && 'is-total'].filter(Boolean).join(' ') || undefined}>
          <CompareCheck slot={compare.indexOf(item.code)} label={t(item.label)} count={compare.length} onToggle={() => toggle(item.code)} />
          <th scope="row"><button type="button" className="compare-pick" aria-pressed={item.code === category} onClick={() => onChange({ category: item.code })}>{t(item.label)}</button></th>
          <td>{formatCount(row.received)}</td>
          <td>{signed(row.receivedChange)}</td>
          <td>{formatCount(row.approved)}</td><td>{formatCount(row.denied)}</td>
          <td>{formatRate(row.rate)}{row.rateBefore !== null && <small>{t("was {0}", formatRate(row.rateBefore))}</small>}</td>
          <td>{formatCount(row.pending)}</td><td>{shortMonths(row.backlog, t)}</td>
        </tr>;
      })}</tbody>
    </table></div>
    <div className="compare-controls">
      <Segmented label={t("Measure to chart")} options={COMPARE_METRICS} value={metric} onChange={key => onChange({ metric: key })} />
      {compare.join() !== suggested.join() && <button type="button" className="text-button" onClick={() => onChange({ compare: null })}>{t("Reset to suggested")}</button>}
    </div>
    <CompareChart title={t(measure.title)} firstColumn={t("Quarter")} rows={rows} series={series} names={names} format={format}
      subtitle={measure.months ? t("Pending ÷ average decided per quarter over the last four quarters · zero-based scale") : measure.rate ? t("Denied ÷ (approved + denied) · zero-based scale") : t("Petitions (primary beneficiaries) · zero-based scale")}
      axisFormat={measure.rate ? value => `${Math.round(value * 100)}%` : measure.months ? value => compact(Math.round(value)) : compact} />
    <p className="uscis-note">{t("Categories overlap: EB-2 includes NIW and the advanced-degree category, and “All categories” includes everything. Backlog is how long the pending petitions would take to decide at the recent pace, not a USCIS processing time; see {0} for those.", <a href="https://egov.uscis.gov/processing-times/" target="_blank" rel="noreferrer">{t("USCIS processing times")}</a>)}</p>
  </section>;
}

export default function I140View() {
  const t = useTranslation();
  const [params, setParams] = useSearchParams();
  const saved = useSyncExternalStore(savedStore.subscribe, readSaved, () => '');
  const state = readI140State(params, saved);
  const update = changes => setParams(writeI140State({ ...state, ...changes }, saved));
  // A saved category opens in the address too, so the link shares what is shown.
  useEffect(() => {
    if (saved && saved !== 'all' && !params.get('category')) setParams(writeI140State(readI140State(params, saved), saved), { replace: true });
  }, [saved, params, setParams]);
  // A kept or prefetched response shows on the first paint.
  const [response, setResponse] = useState(() => ({ data: cachedJSON('/api/i140') ?? null, error: null }));
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    getJSON('/api/i140', { signal: controller.signal }).then(data => setResponse({ data, error: null }))
      .catch(error => { if (!controller.signal.aborted) setResponse({ data: null, error: error.message || 'I-140 statistics could not load.' }); });
    return () => controller.abort();
  }, [retry]);

  const intro = <header className="uscis-intro">
    <p className="section-kicker">{t("USCIS immigration data · Form I-140")}</p>
    <h1>{t("I-140 employment-based green card petitions")}</h1>
    <p>{t("Form I-140 is the petition an employer (or, for some categories, the worker) files with USCIS for an employment-based green card. These are USCIS’s national counts of petitions received, approved, denied and pending. USCIS does not publish I-140 decisions by employer; for employer records, see {0}, the step before most EB-2 and EB-3 petitions.", <Link to="/perm">{t("PERM labor certifications")}</Link>)}</p>
  </header>;
  const { data, error } = response;
  if (!data) return <article className="uscis-page">{intro}{error ? <div className="search-state" role="alert"><p>{t(error)}</p><button className="btn" type="button" onClick={() => setRetry(value => value + 1)}><FiRefreshCw aria-hidden="true" /> {t("Try again")}</button></div>
    : <PageSkeleton label={t("Loading I-140 statistics…")} controls={2} stats={4} chart rows={6} />}</article>;
  if (!data.available) return <article className="uscis-page">{intro}<div className="search-state"><h2>{t("I-140 statistics are being prepared")}</h2><p>{t("Please check back soon.")}</p></div></article>;

  const category = state.category, categoryLabel = t(data.categories.find(item => item.code === category)?.label);
  // The time range covers both views: quarters (FY2022 onward) and years filed (FY2012 onward).
  const years = [...new Set([...data.quarters.map(quarter => quarter.fiscalYear), ...data.cohorts.countries.flatMap(item => item.years)])].sort((a, b) => a - b);
  const range = normalizeRange(years, state.from, state.to);
  const rangeLabel = range.single ? `FY${range.from}` : `FY${range.from}–FY${range.to}`;
  const all = data.quarters;
  const rangeIndexes = all.map((quarter, index) => inRange(quarter.fiscalYear, range) ? index : -1).filter(index => index >= 0);
  const quarters = rangeIndexes.map(index => ({ ...all[index], index, values: all[index].categories[category] || {} }));
  const latest = quarters.at(-1), fiscalYear = latest?.fiscalYear;
  const sumOf = list => list.reduce((sum, quarter) => {
    for (const key of ['received', 'approved', 'denied']) sum[key] += quarter.values[key] || 0;
    return sum;
  }, { received: 0, approved: 0, denied: 0 });
  const yearToDate = sumOf(quarters.filter(quarter => quarter.fiscalYear === fiscalYear));
  const rangeTotals = sumOf(quarters);
  const latestBacklog = latest ? backlogMonths(all, latest.index, category) : null;
  const quarterRows = quarters.map(quarter => ({ key: `${quarter.fiscalYear}-${quarter.quarter}`, label: quarterLabel(quarter.fiscalYear, quarter.quarter, t),
    title: `${quarterLabel(quarter.fiscalYear, quarter.quarter, t)} · ${quarterMonths(quarter.fiscalYear, quarter.quarter, t)}`,
    values: { ...quarter.values, rate: denialRate(quarter.values.approved || 0, quarter.values.denied || 0), backlog: backlogMonths(all, quarter.index, category) } }));
  // The comparison covers the latest four quarters, or the whole range once one is chosen.
  const compareEnd = rangeIndexes.at(-1), compareStart = range.whole ? Math.max(0, compareEnd - 3) : rangeIndexes[0];
  const compareLabel = compareEnd === undefined ? '' : `${range.whole ? (t("the latest four quarters,") + " ") : ''}${quarterLabel(all[compareStart].fiscalYear, all[compareStart].quarter, t)} – ${quarterLabel(all[compareEnd].fiscalYear, all[compareEnd].quarter, t)}`;
  const suggested = suggestedCompare(category);
  const compare = state.compare?.length ? state.compare : suggested;

  const level = levelOf(data.categories, category);
  const levelLabel = t(data.categories.find(item => item.code === level)?.label);
  const isSub = level !== category && category !== 'all';
  const countries = data.cohorts.countries;
  const country = countries.find(item => item.name === state.country) || countries[0];
  const cohort = country.categories[level];
  const subApprovals = isSub ? country.approvals?.[category] : null;
  const cohortRows = country.years.map((year, index) => [year, index]).filter(([year]) => inRange(year, range)).map(([year, index]) => {
    const pending = cohort.pending[index], total = cohort.total[index] || cohort.approved[index] + cohort.denied[index] + pending;
    return { key: year, label: String(year), title: t("Filed in FY{0}", year), incomplete: total > 0 && pending / total > INCOMPLETE_SHARE,
      values: { approved: cohort.approved[index], denied: cohort.denied[index], pending, total, rate: denialRate(cohort.approved[index], cohort.denied[index]),
        sub: subApprovals?.[index] ?? null, share: subApprovals?.[index] != null && cohort.approved[index] ? subApprovals[index] / cohort.approved[index] : null } };
  });
  const subRows = cohortRows.some(row => Number.isFinite(row.values.sub)) ? cohortRows : [];
  const olderShown = (country.older || []).filter(item => inRange(item.year, range));
  const awaiting = data.awaiting;
  const awaitingTotal = awaiting.countries.find(row => row.name === 'Total');
  const awaitingMax = Math.max(1, ...awaiting.countries.filter(row => row.name !== 'Total').map(row => row.values.at(-1)));
  const focusColumns = awaitingColumns(awaiting.categories, category, level);
  const isSaved = saved === category;

  return <article className="uscis-page i140-page">
    {intro}
    <form className="uscis-controls" aria-label={t("I-140 category")} onSubmit={event => event.preventDefault()}>
      <div className="i140-category">
        <label htmlFor="i140-category" className="uscis-industry">{t("Preference category")}<select id="i140-category" className="search-input" value={category} onChange={event => update({ category: event.target.value })}>
          {data.categories.map(item => <option key={item.code} value={item.code}>{item.level !== item.code && item.code !== 'all' ? '— ' : ''}{t(item.label)}</option>)}
        </select></label>
        {(category !== 'all' || saved) && <button type="button" className="compare-save" aria-pressed={isSaved} onClick={() => savedStore.write(isSaved || category === 'all' ? '' : category)}
          title={isSaved ? t("This page opens on this category in this browser. Select to stop.") : t("Open this page on this category next time, in this browser")}>
          <FiStar aria-hidden="true" />{isSaved ? t("My category") : t("Make my default")}</button>}
      </div>
      <YearRange years={years} from={state.from} to={state.to} onChange={changes => update(changes)} />
    </form>

    {!latest ? <section className="uscis-summary"><h2 id="i140-latest">{categoryLabel} · {rangeLabel}</h2>
      <p className="uscis-note">{t("Quarterly figures start in FY{0}. The charts of petitions by year filed below cover {1}.", data.quarters[0].fiscalYear, rangeLabel)}</p></section>
    : !range.whole ? <section className="uscis-summary" aria-labelledby="i140-latest">
      <h2 id="i140-latest">{categoryLabel} · {rangeLabel} <small className="i140-range-note">({quarterLabel(quarters[0].fiscalYear, quarters[0].quarter, t)} – {quarterLabel(fiscalYear, latest.quarter, t)})</small></h2>
      <dl className="uscis-stats">
        <div className="uscis-stat"><dt>{t("Received")}</dt><dd>{formatCount(rangeTotals.received)}</dd><small>{t("in {0} {1}", quarters.length, quarters.length === 1 ? t("quarter") : t("quarters"))}</small></div>
        <div className="uscis-stat"><dt>{t("Approved")}</dt><dd>{formatCount(rangeTotals.approved)}</dd><small>{t("{0} denied", formatCount(rangeTotals.denied))}</small></div>
        <div className="uscis-stat"><dt>{t("Denial rate")}</dt><dd>{formatRate(denialRate(rangeTotals.approved, rangeTotals.denied))}</dd><small>{t("of petitions decided in this range")}</small></div>
        <div className="uscis-stat"><dt>{t("Pending")}</dt><dd>{formatCount(latest.values.pending)}</dd><small>{t("at the end of {0} · backlog {1}", quarterLabel(fiscalYear, latest.quarter, t), formatMonths(latestBacklog, t))}</small></div>
      </dl>
      <p className="uscis-note">{t("Decisions in a quarter can be on petitions filed earlier. Denial rate is denied ÷ (approved + denied). Backlog is the pending petitions ÷ the average decided per quarter over the last four quarters. USCIS fiscal years run October through September.")}</p>
    </section>
    : <section className="uscis-summary" aria-labelledby="i140-latest">
      <h2 id="i140-latest">{categoryLabel} · {quarterLabel(fiscalYear, latest.quarter, t)} ({quarterMonths(fiscalYear, latest.quarter, t)})</h2>
      <dl className="uscis-stats">
        <div className="uscis-stat"><dt>{t("Received")}</dt><dd>{formatCount(latest.values.received)}</dd><small>{t("{0} in FY{1} so far", formatCount(yearToDate.received), fiscalYear)}</small></div>
        <div className="uscis-stat"><dt>{t("Approved")}</dt><dd>{formatCount(latest.values.approved)}</dd><small>{t("{0} in FY{1} so far", formatCount(yearToDate.approved), fiscalYear)}</small></div>
        <div className="uscis-stat"><dt>{t("Denial rate")}</dt><dd>{formatRate(denialRate(latest.values.approved, latest.values.denied))}</dd><small>{t("{0} denied · {1} in FY{2}", formatCount(latest.values.denied), formatRate(denialRate(yearToDate.approved, yearToDate.denied)), fiscalYear)}</small></div>
        <div className="uscis-stat"><dt>{t("Pending")}</dt><dd>{formatCount(latest.values.pending)}</dd><small>{t("backlog: {0} of decisions at the recent pace", formatMonths(latestBacklog, t))}</small></div>
      </dl>
      <p className="uscis-note">{t("Decisions in a quarter can be on petitions filed earlier. Denial rate is denied ÷ (approved + denied). Backlog is the pending petitions ÷ the average decided per quarter over the last four quarters. USCIS fiscal years run October through September.")}</p>
    </section>}

    {quarters.length > 0 && <section className="uscis-trends" aria-labelledby="i140-quarters">
      <h2 id="i140-quarters" className="i140-section-title">{t("Decisions by quarter")}</h2>
      <Legend series={[...decisions(t), { key: 'pending', label: t("Pending"), tone: 'pending' }]} />
      <div className="uscis-charts">
        <StackedColumns title={t("Petitions decided")} subtitle={t("{0} · approved and denied each quarter", categoryLabel)} rows={quarterRows} series={decisions(t)}
          describe={row => t("{0}: {1} approved, {2} denied", row.title, formatCount(row.values.approved), formatCount(row.values.denied))}
          tooltip={row => <Values rows={[[t("Received"), formatCount(row.values.received)], [t("Approved"), formatCount(row.values.approved), 'approved'], [t("Denied"), formatCount(row.values.denied), 'denied'], [t("Denial rate"), formatRate(row.values.rate)], [t("Pending at end"), formatCount(row.values.pending), 'pending']]} />} />
        <Lines title={t("Pending at the end of each quarter")} subtitle={t("{0} · petitions awaiting a decision", categoryLabel)} rows={quarterRows} series={[{ key: 'pending', label: t("Pending"), tone: 'pending' }]}
          describe={row => t("{0}: {1} pending, backlog {2}", row.title, formatCount(row.values.pending), formatMonths(row.values.backlog, t))}
          tooltip={row => <Values rows={[[t("Pending"), formatCount(row.values.pending), 'pending'], [t("Received this quarter"), formatCount(row.values.received)], [t("Backlog"), formatMonths(row.values.backlog, t)]]} />} />
      </div>
      <details className="uscis-table-view"><summary>{t("Show these numbers as a table")}</summary><div className="uscis-table-scroll"><table>
        <thead><tr><th scope="col">{t("Quarter")}</th><th scope="col">{t("Received")}</th><th scope="col">{t("Approved")}</th><th scope="col">{t("Denied")}</th><th scope="col">{t("Denial rate")}</th><th scope="col">{t("Pending at end")}</th><th scope="col">{t("Backlog")}</th></tr></thead>
        <tbody>{[...quarterRows].reverse().map(row => <tr key={row.key}><th scope="row">{row.title}</th><td>{formatCount(row.values.received)}</td><td>{formatCount(row.values.approved)}</td><td>{formatCount(row.values.denied)}</td><td>{formatRate(row.values.rate)}</td><td>{formatCount(row.values.pending)}</td><td>{shortMonths(row.values.backlog, t)}</td></tr>)}</tbody>
      </table></div></details>
    </section>}

    {rangeIndexes.length > 0 && <Compare data={data} all={all} start={compareStart} end={compareEnd} rangeIndexes={rangeIndexes} category={category} compare={compare} suggested={suggested}
      metric={state.metric} periodLabel={compareLabel} onChange={update} />}

    <section className="uscis-trends i140-cohorts" aria-labelledby="i140-cohorts">
      <header className="i140-section-head"><div><h2 id="i140-cohorts" className="i140-section-title">{t("What happened to petitions filed each year")}</h2>
        <p className="uscis-note">{t("Every petition filed in a fiscal year, by its status today ({0}).{1} {2}", cohortRows.length ? `FY${cohortRows[0].key}–FY${cohortRows.at(-1).key}` : rangeLabel, olderShown.length > 0 && (" " + t("{0} {1} from earlier USCIS reports ({2}) and {3} status then; nearly all had been decided.", olderShown.map(item => `FY${item.year}`).join((" " + t("and") + " ")), olderShown.length === 1 ? t("comes") : t("come"), [...new Set(olderShown.map(item => item.source?.match(/FY(\d{4})/i)?.[1]).filter(Boolean))].map(year => `FY${year}`).join(', '), olderShown.length === 1 ? t("shows its") : t("show their"))), level !== category ? t("USCIS reports outcomes for each preference level, so the first two charts show all of {0}{1}.", levelLabel, subRows.length ? t("; the third shows {0} approvals, which USCIS does report on their own", t(SHORT_LABELS[category])) : '') : '')}</p></div>
        <label htmlFor="i140-country">{t("Country of birth")}<select id="i140-country" className="search-input" value={country.name} onChange={event => update({ country: event.target.value === countries[0].name ? '' : event.target.value })}>
          {countries.map(item => <option key={item.name} value={item.name}>{item.name}</option>)}</select></label></header>
      <Legend series={outcomes(t)} extra={<li><i className="stat-swatch is-incomplete" aria-hidden="true" /><span>{t("* Still being decided {0}", <small>{t("(over 10% pending)")}</small>)}</span></li>} />
      <div className="uscis-charts">
        <StackedColumns title={t("Petitions by year filed")} subtitle={t("{0} · {1}current status of each year’s petitions", country.name, level === 'all' ? '' : `${levelLabel} · `)} rows={cohortRows} series={outcomes(t)}
          describe={row => t("{0}: {1} approved, {2} denied, {3} pending", row.title, formatCount(row.values.approved), formatCount(row.values.denied), formatCount(row.values.pending))}
          tooltip={row => <><Values rows={[[t("Filed"), formatCount(row.values.total)], [t("Approved"), formatCount(row.values.approved), 'approved'], [t("Denied"), formatCount(row.values.denied), 'denied'], [t("Pending or other"), formatCount(row.values.pending), 'pending'], [t("Denial rate so far"), formatRate(row.values.rate)]]} />{row.incomplete && <p>{t("Many petitions are still pending; the rate can change.")}</p>}</>} />
        <Lines title={t("Denial rate by year filed")} subtitle={t("Denied ÷ decided petitions · zero-based scale")} rows={cohortRows} series={[{ key: 'rate', label: t("Denial rate"), tone: 'denied' }]} format={value => formatRate(value)}
          describe={row => t("{0}: {1} denied so far", row.title, formatRate(row.values.rate))}
          tooltip={row => <><Values rows={[[t("Denial rate"), formatRate(row.values.rate), 'denied'], [t("Decided"), formatCount(row.values.approved + row.values.denied)], [t("Pending or other"), formatCount(row.values.pending)]]} />{row.incomplete && <p>{t("Still being decided.")}</p>}</>} />
        {subRows.length > 0 && <Lines title={t("{0} approvals by year filed", t(SHORT_LABELS[category]))} subtitle={t("{0} · {1} petitions approved so far", country.name, categoryLabel)} rows={subRows}
          series={[{ key: 'sub', label: t("Approved"), tone: 'approved' }]}
          describe={row => t("{0}: {1} {2} petitions approved, {3} of {4} approvals", row.title, formatCount(row.values.sub), t(SHORT_LABELS[category]), formatRate(row.values.share), t(SHORT_LABELS[level]))}
          tooltip={row => <><Values rows={[[t("Approved"), formatCount(row.values.sub), 'approved'], [t("Share of {0} approvals", t(SHORT_LABELS[level])), formatRate(row.values.share)]]} />{row.incomplete && <p>{t("{0} petitions from this year are still being decided.", t(SHORT_LABELS[level]))}</p>}{!Number.isFinite(row.values.sub) && <p>{t("Not reported separately for this year.")}</p>}</>} />}
      </div>
    </section>

    <section className="uscis-trends" aria-labelledby="i140-places">
      <h2 id="i140-places" className="i140-section-title">{t("Where {0}petitions come from · {1}", category === 'all' ? '' : `${t(SHORT_LABELS[category])} `, quarterLabel(data.latest.fiscalYear, data.latest.quarter, t))}</h2>{!range.whole && <p className="uscis-note">{t("The latest quarter USCIS reports by state and country; the time range does not apply.")}</p>}
      <div className="i140-breakdowns">
        <Breakdown kind="state" title={t("By the worker’s state")} rows={data.latest.states} category={category}
          note={t("The beneficiary’s U.S. state on the petition. Many EB-3 petitions are for workers abroad and have no state (Unknown).")} />
        <Breakdown kind="country" title={t("By country of birth")} rows={data.latest.countries} category={category}
          note={t("Green card limits apply per country of birth, which is why India and China have longer waits.")} />
      </div>
    </section>

    <section className="uscis-trends" aria-labelledby="i140-awaiting">
      <h2 id="i140-awaiting" className="i140-section-title">{t("Approved petitions waiting for a visa · {0}", awaiting.asOf)}</h2>
      <p className="uscis-note">{t("Approved employment-based petitions whose priority date is not yet current, so the worker cannot yet get a green card. {0} in total. Includes I-360 (4th preference) and I-526 (5th preference) petitions.{1}", formatCount(awaitingTotal?.values.at(-1)), focusColumns.size > 0 && (" " + t("{0} petitions are counted in the highlighted {1}.", categoryLabel, focusColumns.size === 1 ? t("column") : t("columns"))))}</p>
      <div className="uscis-table-scroll"><table className="uscis-employer-table i140-awaiting">
        <thead><tr><th scope="col">{t("Country of birth")}</th>{awaiting.categories.map((label, index) => <th key={label} scope="col" className={focusColumns.has(index) ? 'is-focus' : undefined}>{t(label === 'TOTAL' ? 'Total' : label)}</th>)}</tr></thead>
        <tbody>{awaiting.countries.filter(row => row.name !== 'Total').map(row => <tr key={row.name}><th scope="row">{row.name}<span className="i140-share" aria-hidden="true"><i style={{ '--share': row.values.at(-1) / awaitingMax }} /></span></th>
          {row.values.map((value, index) => <td key={index} className={focusColumns.has(index) ? 'is-focus' : undefined}>{formatCount(value)}</td>)}</tr>)}
          {awaitingTotal && <tr className="is-total"><th scope="row">{t("Total")}</th>{awaitingTotal.values.map((value, index) => <td key={index} className={focusColumns.has(index) ? 'is-focus' : undefined}>{formatCount(value)}</td>)}</tr>}</tbody>
      </table></div>
    </section>

    <section className="uscis-method" aria-labelledby="i140-method">
      <h2 id="i140-method">{t("What these numbers mean")}</h2>
      <ul>
        <li>{t("{0} USCIS does not publish I-140 data by employer, job or wage. Counts are petitions (primary beneficiaries), not family members.", <strong>{t("National counts only.")}</strong>)}</li>
        <li>{t("{0} “By quarter” counts what USCIS received and decided in each quarter, whenever the petition was filed. “By year filed” follows each fiscal year’s petitions to their current status; recent years are still being decided.", <strong>{t("Two views of the same petitions.")}</strong>)}</li>
        <li>{t("{0} divides the petitions pending at a quarter’s end by the average number decided per quarter over the four quarters ending there. It shows how far behind USCIS is in a category, not how long any one petition takes: premium processing, requests for evidence and the order USCIS works in all change that.", <strong>{t("Backlog")}</strong>)}</li>
        <li>{t("{0} includes petitions awaiting a decision and a small number with other outcomes, such as withdrawals.", <strong>{t("Pending or other")}</strong>)}</li>
        <li>{t("{0} EB-1A, EB-2 national interest waiver and some EB-1B petitions can be self-filed; the other categories are filed by employers, and most EB-2 and EB-3 petitions require an approved PERM labor certification first.", <strong>{t("Categories.")}</strong>)}</li>
        <li>{t("{0} “Make my default” keeps your category in this browser only, so the page opens on it next time.", <strong>{t("Your category.")}</strong>)}</li>
        <li>{t("{0} USCIS revises earlier figures as cases are entered; LaborLens checks for a new quarter weekly. {1} quarters are available (FY{2} onward); earlier quarterly reports are published only as PDFs.", <strong>{t("Updates.")}</strong>, compact(data.quarters.length), data.quarters[0].fiscalYear)}</li>
      </ul>
      <p>{t("Sources: {0} · {1} · {2}", [...data.sources, data.cohorts.source, data.awaiting.source].map((source, index) => <span key={source.name}>{index ? ' · ' : ''}{source.url ? <a href={source.url} target="_blank" rel="noreferrer">{source.name}</a> : source.name}</span>), <a href="https://www.uscis.gov/tools/reports-and-studies/immigration-and-citizenship-data" target="_blank" rel="noreferrer">{t("USCIS Immigration and Citizenship Data")}</a>, <Link to="/data">{t("Methodology")} <FiArrowRight aria-hidden="true" /></Link>)}</p>
    </section>
  </article>;
}
