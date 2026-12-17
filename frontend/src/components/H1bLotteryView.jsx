import { useTranslation } from '../i18n/language.js';
import { Link } from 'react-router-dom';
import { FiArrowRight, FiExternalLink, FiRefreshCw } from 'react-icons/fi';
import { useJSON } from '../utils/useJSON';
import { PageSkeleton } from './Loading';
import { Legend, Lines, StackedColumns } from './StatCharts';
import { formatCount, formatRate, fyLabel } from '../utils/uscisPresentation';
import {
  LOTTERY_URL, METHOD_LABELS, chartRows, formatApprox, formatChange, formatDay, formatWindow, oddsLabel, roundSummary, roundsLabel, splitYears,
} from '../utils/h1bLottery';
import './H1bLottery.css';

const FAILURE = 'H-1B lottery results could not load. Please try again.';
const outcomes = t => [{ key: 'selected', label: t('Selected'), tone: 'approved' }, { key: 'notSelected', label: t('Not selected'), tone: 'muted' }];
const rate = t => [{ key: 'rate', label: t('Selection rate'), tone: 'approved' }];
const percent = value => `${Math.round(value)}%`;
const checkedDate = (value, t) => value ? new Date(value).toLocaleDateString(t.locale, { month: 'long', day: 'numeric', year: 'numeric' }) : null;

function Stat({ label, value, detail }) {
  return <div className="lottery-stat"><dt>{label}</dt><dd>{value}</dd>{detail && <small>{detail}</small>}</div>;
}

function Latest({ year, previous }) {
  const t = useTranslation();
  return <section className="lottery-latest" aria-labelledby="lottery-latest-title">
    <h2 id="lottery-latest-title">{t("{0}: the latest year USCIS has counted", fyLabel(year.fiscalYear))}</h2>
    <dl className="lottery-stats">
      <Stat label={t("Eligible registrations")} value={formatCount(year.eligibleRegistrations)}
        detail={previous ? t("{0} from {1}", formatChange(year.eligibleChange), fyLabel(previous.fiscalYear)) : t("{0} submitted", formatCount(year.totalRegistrations))} />
      <Stat label={t("Registrations selected")} value={formatCount(year.selectedRegistrations)} detail={t("{0} of selection", roundsLabel(year.rounds, t).toLowerCase())} />
      <Stat label={t("Selection rate")} value={formatRate(year.selectionRate)} detail={t("{0} eligible registrations", oddsLabel(year.selectionRate, t))} />
      {Number.isFinite(year.beneficiaries)
        ? <Stat label={t("Workers registered")} value={`≈ ${formatCount(year.beneficiaries)}`}
          detail={year.beneficiarySelectionRate !== null ? t("{0} of them selected", formatRate(year.beneficiarySelectionRate)) : Number.isFinite(year.employers) ? t("by {0} employers", formatApprox(year.employers, t)) : null} />
        : <Stat label={t("Registered by more than one employer")} value={formatRate(year.multipleShare)} detail={t("of eligible registrations")} />}
    </dl>
  </section>;
}

function Pending({ year, latest }) {
  const t = useTranslation();
  const early = year.preliminary;
  const change = early && latest ? (early.registrations - latest.eligibleRegistrations) / latest.eligibleRegistrations : null;
  const firstRound = year.rounds[0];
  return <section className="lottery-pending" aria-labelledby="lottery-pending-title">
    <div className="lottery-pending-head">
      <p className="section-kicker">{t(METHOD_LABELS[year.method]) || t("Selection")}</p>
      <h2 id="lottery-pending-title">{fyLabel(year.fiscalYear)}{year.method === 'weighted' ? t(": the first weighted lottery") : ''}</h2>
      <p>{t("{0}USCIS has not added {1} to its registration table yet; this page updates when it does.", year.method === 'weighted'
        ? <>{t("Each worker was entered one to four times by the OEWS wage level of their offer: four entries at Level IV down to one at Level I.")} </>
        : null, fyLabel(year.fiscalYear))}</p>
    </div>
    <dl className="lottery-stats is-compact">
      {early && <Stat label={t("Registrations (preliminary)")} value={formatCount(early.registrations)} detail={change !== null ? t("{0} from {1}", formatChange(change), fyLabel(latest.fiscalYear)) : null} />}
      {Number.isFinite(early?.selectedLevelIShare) && <Stat label={t("Selected at wage Level I")} value={formatRate(early.selectedLevelIShare)} detail={t("of selected registrations")} />}
      {Number.isFinite(early?.selectedAdvancedDegreeShare) && <Stat label={t("Selected with a U.S. advanced degree")} value={formatRate(early.selectedAdvancedDegreeShare)}
        detail={Number.isFinite(early.previousAdvancedDegreeShare) ? t("{0} in {1}", formatRate(early.previousAdvancedDegreeShare), fyLabel(year.fiscalYear - 1)) : null} />}
      <Stat label={year.capReached ? t("Cap reached") : t("Selection")} value={year.capReached ? formatDay(year.capReached, t) : formatDay(firstRound?.date, t) || '—'}
        detail={year.capReached ? t("{0} of selection", roundsLabel(year.rounds, t).toLowerCase()) : t(firstRound?.label)} />
    </dl>
    {early && <p className="lottery-note">{t(early.note)} <a href={early.source.url} target="_blank" rel="noreferrer">{early.source.label}<FiExternalLink aria-hidden="true" /></a></p>}
    {year.method === 'weighted' && <p className="lottery-note"><Link to="/wages">{t("Check which level an offer meets, and how many entries it would get")} <FiArrowRight aria-hidden="true" /></Link> · <Link to="/h1b-lottery-odds">{t("Estimate the FY2028 odds for a job")} <FiArrowRight aria-hidden="true" /></Link></p>}
  </section>;
}

function Charts({ rows }) {
  const t = useTranslation();
  return <section className="lottery-trends" aria-labelledby="lottery-trends-title">
    <h2 id="lottery-trends-title">{t("Registrations and selections by year")}</h2>
    <Legend series={outcomes(t)} />
    <div className="lottery-charts">
      <StackedColumns title={t("Eligible registrations")} subtitle={t("Selected and not selected, all rounds")} rows={rows} series={outcomes(t)}
        describe={row => t("{0}: {1} eligible registrations, {2} selected ({3}).", row.title, formatCount(row.year.eligibleRegistrations), formatCount(row.year.selectedRegistrations), formatRate(row.year.selectionRate))}
        tooltip={row => <dl className="lottery-tooltip">
          <div><dt>{t("Eligible")}</dt><dd>{formatCount(row.year.eligibleRegistrations)}</dd></div>
          <div><dt>{t("{0}Selected", <i className="stat-swatch tone-approved" aria-hidden="true" />)}</dt><dd>{formatCount(row.year.selectedRegistrations)}</dd></div>
          <div><dt>{t("{0}Not selected", <i className="stat-swatch tone-muted" aria-hidden="true" />)}</dt><dd>{formatCount(row.values.notSelected)}</dd></div>
        </dl>} />
      <Lines title={t("Selection rate")} subtitle={t("Selected as a share of eligible registrations")} rows={rows} series={rate(t)} format={percent}
        describe={row => t("{0}: {1} of eligible registrations selected.", row.title, formatRate(row.year.selectionRate))}
        tooltip={row => <dl className="lottery-tooltip">
          <div><dt>{t("Selection rate")}</dt><dd>{formatRate(row.year.selectionRate)}</dd></div>
          <div><dt>{t("Odds")}</dt><dd>{oddsLabel(row.year.selectionRate, t)}</dd></div>
          <div><dt>{t("Method")}</dt><dd>{t(METHOD_LABELS[row.year.method]) || '—'}</dd></div>
        </dl>} />
    </div>
  </section>;
}

function YearTable({ official, pending }) {
  const t = useTranslation();
  return <section className="lottery-table-section" aria-labelledby="lottery-table-title">
    <h2 id="lottery-table-title">{t("Every year’s numbers")}</h2>
    <div className="lottery-table-scroll" tabIndex={0} role="region" aria-labelledby="lottery-table-title">
      <table className="lottery-table">
        <thead><tr>
          <th scope="col">{t("Cap year")}</th><th scope="col">{t("Registrations submitted")}</th><th scope="col">{t("Eligible")}</th>
          <th scope="col">{t("For workers with one registration")}</th><th scope="col">{t("For workers with several")}</th>
          <th scope="col">{t("Selected")}</th><th scope="col">{t("Selection rate")}</th><th scope="col">{t("Rounds")}</th>
        </tr></thead>
        <tbody>{[...official].reverse().map(year => <tr key={year.fiscalYear}>
          <th scope="row">{fyLabel(year.fiscalYear)}<small>{t(METHOD_LABELS[year.method]) || ''}</small></th>
          <td>{formatCount(year.totalRegistrations)}</td>
          <td>{formatCount(year.eligibleRegistrations)}{year.eligibleChange !== null && <small>{formatChange(year.eligibleChange)}</small>}</td>
          <td>{formatCount(year.eligibleSingle)}</td>
          <td>{formatCount(year.eligibleMultiple)}<small>{formatRate(year.multipleShare)}</small></td>
          <td>{formatCount(year.selectedRegistrations)}</td>
          <td>{formatRate(year.selectionRate)}</td>
          <td>{year.rounds.length || '—'}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <p className="lottery-note">{t("Eligible registrations leave out duplicates, registrations the employer deleted before the period closed, registrations denied for invalid passport or travel document information, and failed payments.{0}", pending && (" " + t("{0} is not in USCIS’s table yet.", fyLabel(pending.fiscalYear))))}</p>
  </section>;
}

function YearCard({ year, methods }) {
  const t = useTranslation();
  return <li className="lottery-year">
    <header>
      <h3>{fyLabel(year.fiscalYear)}</h3>
      {year.method && <span className={`lottery-method is-${year.method}`} title={t(methods?.[year.method])}>{t(METHOD_LABELS[year.method])}</span>}
    </header>
    {year.official
      ? <p className="lottery-year-summary">{t("{0} eligible registrations · {1} selected ({2})", formatCount(year.eligibleRegistrations), formatCount(year.selectedRegistrations), formatRate(year.selectionRate))}</p>
      : year.preliminary && <p className="lottery-year-summary">{t("{0} registrations (preliminary)", formatCount(year.preliminary.registrations))}</p>}
    <ol className="lottery-timeline">
      {year.registration && <li><span>{formatWindow(year.registration, t)}</span><strong>{t("Registration period")}</strong></li>}
      {year.rounds.map(round => <li key={round.date + round.label}><span>{formatDay(round.date, t)}</span><strong>{t(round.label)}</strong>{roundSummary(round, t) && <small>{roundSummary(round, t)}</small>}</li>)}
      {year.capReached && <li><span>{formatDay(year.capReached, t)}</span><strong>{t("Cap reached")}</strong><small>{t("USCIS received enough petitions for the 85,000 visas")}</small></li>}
    </ol>
    {year.notes.length > 0 && <ul className="lottery-year-notes">{year.notes.map(note => <li key={note}>{t(note)}</li>)}</ul>}
    {year.sources.length > 0 && <p className="lottery-sources">{year.sources.map((source, index) => <span key={source.url}>{index > 0 && ' · '}<a href={source.url} target="_blank" rel="noreferrer">{source.label}</a></span>)}</p>}
  </li>;
}

export default function H1bLotteryView() {
  const t = useTranslation();
  const { data, error, retry } = useJSON(LOTTERY_URL, FAILURE);
  const intro = <header className="lottery-intro">
    <p className="section-kicker">{t("USCIS H-1B cap registration")}</p>
    <h1>{t("H-1B lottery results by year")}</h1>
    <p>{t("Each March, employers register the workers they want to sponsor for the year’s 85,000 new H-1B visas: 65,000 under the regular cap and 20,000 for holders of a U.S. master’s degree or higher. When there are more registrations than visas, USCIS selects among them. These are USCIS’s counts for every cap year since registration began in {0}, with how each year’s selection ran.", fyLabel(2021))}</p>
  </header>;

  if (!data) return <article className="lottery-page">{intro}
    {error ? <div className="search-state" role="alert"><p>{error}</p><button className="btn" type="button" onClick={retry}><FiRefreshCw aria-hidden="true" /> {t("Try again")}</button></div>
      : <PageSkeleton label={t("Loading lottery results…")} controls={0} stats={4} chart rows={6} />}</article>;

  const { official, latestOfficial, pending } = splitYears(data.years);
  const rows = chartRows(official);
  const checked = checkedDate(data.source.checkedAt, t), changed = checkedDate(data.source.changedAt, t);

  return <article className="lottery-page">
    {intro}
    {!data.available && <div className="search-state"><h2>{t("USCIS’s table is being imported")}</h2><p>{t("The yearly counts will appear after the next import. Selection dates below come from USCIS announcements.")}</p></div>}
    {latestOfficial && <Latest year={latestOfficial} previous={official.at(-2)} />}
    {pending && <Pending year={pending} latest={latestOfficial} />}
    {rows.length > 0 && <Charts rows={rows} />}
    {official.length > 0 && <YearTable official={official} pending={pending} />}

    <section className="lottery-years" aria-labelledby="lottery-years-title">
      <h2 id="lottery-years-title">{t("How each year’s selection ran")}</h2>
      <ol className="lottery-year-list">{[...data.years].reverse().map(year => <YearCard key={year.fiscalYear} year={year} methods={data.methods} />)}</ol>
    </section>

    <section className="lottery-method-notes" aria-labelledby="lottery-method-title">
      <h2 id="lottery-method-title">{t("What these numbers mean")}</h2>
      <ul>
        <li>{t("{0} Selection lets an employer file an H-1B petition for that worker within the filing period, usually from April 1. USCIS selects more registrations than there are visas because some selected employers never file and some petitions are denied, and it runs another round when too few petitions arrive.", <strong>{t("Selected is not approved.")}</strong>)}</li>
        <li>{t("{0} Selected registrations divided by eligible registrations, across every round of the year. It is the share of registrations selected, not the chance for one worker.", <strong>{t("Selection rate.")}</strong>)}</li>
        <li>{t("{0} Until {1}, each registration had its own chance, so a worker registered by several employers had better odds. From {2}, USCIS selects workers (by passport): one chance each, and every employer that registered a selected worker may file. Worker counts are USCIS’s approximations.", <strong>{t("Several registrations for one worker.")}</strong>, fyLabel(2024), fyLabel(2025))}</li>
        <li>{t("{0} From {1}, each worker is entered once per wage level their offer meets for the occupation and area, so a Level IV offer has four entries and a Level I offer one. {2} shows the level for any occupation and worksite.", <strong>{t("Weighted selection.")}</strong>, fyLabel(2027), <Link to="/wages">{t("The wage level checker")}</Link>)}</li>
        <li>{t("{0} USCIS first selects for the 65,000 regular cap from all registrations, then for the 20,000 advanced-degree exemption from the remaining registrations for workers with a U.S. master’s degree or higher.", <strong>{t("Two caps.")}</strong>)}</li>
        <li>{t("{0} Employers mailed complete petitions and USCIS ran the lottery on those. Those years counted petitions, not registrations, so they are not shown here.", <strong>{t("Before {0}.", fyLabel(2021))}</strong>)}</li>
        <li>{t("{0} LaborLens reads USCIS’s registration table every week, so a new year appears once USCIS adds it. Selection rounds and cap dates come from USCIS announcements and are updated by hand (last reviewed {1}).", <strong>{t("Updates.")}</strong>, formatDay(data.reviewed, t))}</li>
      </ul>
      <p>{t("Source: {0}{1}{2} · {3}", <a href={data.source.url} target="_blank" rel="noreferrer">{t("USCIS H-1B Electronic Registration Process")}</a>, checked && (" " + t("· checked {0}", checked)), changed && changed !== checked && t(", table last changed {0}", changed), <Link to="/data">{t("LaborLens sources and methodology")} <FiArrowRight aria-hidden="true" /></Link>)}</p>
    </section>
  </article>;
}
