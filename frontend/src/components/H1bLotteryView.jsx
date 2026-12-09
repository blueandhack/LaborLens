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
const OUTCOMES = [{ key: 'selected', label: 'Selected', tone: 'approved' }, { key: 'notSelected', label: 'Not selected', tone: 'muted' }];
const RATE = [{ key: 'rate', label: 'Selection rate', tone: 'approved' }];
const percent = value => `${Math.round(value)}%`;
const checkedDate = value => value ? new Date(value).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) : null;

function Stat({ label, value, detail }) {
  return <div className="lottery-stat"><dt>{label}</dt><dd>{value}</dd>{detail && <small>{detail}</small>}</div>;
}

function Latest({ year, previous }) {
  return <section className="lottery-latest" aria-labelledby="lottery-latest-title">
    <h2 id="lottery-latest-title">{fyLabel(year.fiscalYear)}: the latest year USCIS has counted</h2>
    <dl className="lottery-stats">
      <Stat label="Eligible registrations" value={formatCount(year.eligibleRegistrations)}
        detail={previous ? `${formatChange(year.eligibleChange)} from ${fyLabel(previous.fiscalYear)}` : `${formatCount(year.totalRegistrations)} submitted`} />
      <Stat label="Registrations selected" value={formatCount(year.selectedRegistrations)} detail={`${roundsLabel(year.rounds).toLowerCase()} of selection`} />
      <Stat label="Selection rate" value={formatRate(year.selectionRate)} detail={`${oddsLabel(year.selectionRate)} eligible registrations`} />
      {Number.isFinite(year.beneficiaries)
        ? <Stat label="Workers registered" value={`≈ ${formatCount(year.beneficiaries)}`}
          detail={year.beneficiarySelectionRate !== null ? `${formatRate(year.beneficiarySelectionRate)} of them selected` : Number.isFinite(year.employers) ? `by ${formatApprox(year.employers)} employers` : null} />
        : <Stat label="Registered by more than one employer" value={formatRate(year.multipleShare)} detail="of eligible registrations" />}
    </dl>
  </section>;
}

function Pending({ year, latest }) {
  const early = year.preliminary;
  const change = early && latest ? (early.registrations - latest.eligibleRegistrations) / latest.eligibleRegistrations : null;
  const firstRound = year.rounds[0];
  return <section className="lottery-pending" aria-labelledby="lottery-pending-title">
    <div className="lottery-pending-head">
      <p className="section-kicker">{METHOD_LABELS[year.method] || 'Selection'}</p>
      <h2 id="lottery-pending-title">{fyLabel(year.fiscalYear)}{year.method === 'weighted' ? ': the first weighted lottery' : ''}</h2>
      <p>{year.method === 'weighted'
        ? <>Each worker was entered one to four times by the OEWS wage level of their offer: four entries at Level IV down to one at Level I. </>
        : null}
        USCIS has not added {fyLabel(year.fiscalYear)} to its registration table yet; this page updates when it does.</p>
    </div>
    <dl className="lottery-stats is-compact">
      {early && <Stat label="Registrations (preliminary)" value={formatCount(early.registrations)} detail={change !== null ? `${formatChange(change)} from ${fyLabel(latest.fiscalYear)}` : null} />}
      {Number.isFinite(early?.selectedLevelIShare) && <Stat label="Selected at wage Level I" value={formatRate(early.selectedLevelIShare)} detail="of selected registrations" />}
      {Number.isFinite(early?.selectedAdvancedDegreeShare) && <Stat label="Selected with a U.S. advanced degree" value={formatRate(early.selectedAdvancedDegreeShare)}
        detail={Number.isFinite(early.previousAdvancedDegreeShare) ? `${formatRate(early.previousAdvancedDegreeShare)} in ${fyLabel(year.fiscalYear - 1)}` : null} />}
      <Stat label={year.capReached ? 'Cap reached' : 'Selection'} value={year.capReached ? formatDay(year.capReached) : formatDay(firstRound?.date) || '—'}
        detail={year.capReached ? `${roundsLabel(year.rounds).toLowerCase()} of selection` : firstRound?.label} />
    </dl>
    {early && <p className="lottery-note">{early.note} <a href={early.source.url} target="_blank" rel="noreferrer">{early.source.label}<FiExternalLink aria-hidden="true" /></a></p>}
    {year.method === 'weighted' && <p className="lottery-note"><Link to="/wages">Check which level an offer meets, and how many entries it would get <FiArrowRight aria-hidden="true" /></Link> · <Link to="/h1b-lottery-odds">Estimate the FY2028 odds for a job <FiArrowRight aria-hidden="true" /></Link></p>}
  </section>;
}

function Charts({ rows }) {
  return <section className="lottery-trends" aria-labelledby="lottery-trends-title">
    <h2 id="lottery-trends-title">Registrations and selections by year</h2>
    <Legend series={OUTCOMES} />
    <div className="lottery-charts">
      <StackedColumns title="Eligible registrations" subtitle="Selected and not selected, all rounds" rows={rows} series={OUTCOMES}
        describe={row => `${row.title}: ${formatCount(row.year.eligibleRegistrations)} eligible registrations, ${formatCount(row.year.selectedRegistrations)} selected (${formatRate(row.year.selectionRate)}).`}
        tooltip={row => <dl className="lottery-tooltip">
          <div><dt>Eligible</dt><dd>{formatCount(row.year.eligibleRegistrations)}</dd></div>
          <div><dt><i className="stat-swatch tone-approved" aria-hidden="true" />Selected</dt><dd>{formatCount(row.year.selectedRegistrations)}</dd></div>
          <div><dt><i className="stat-swatch tone-muted" aria-hidden="true" />Not selected</dt><dd>{formatCount(row.values.notSelected)}</dd></div>
        </dl>} />
      <Lines title="Selection rate" subtitle="Selected as a share of eligible registrations" rows={rows} series={RATE} format={percent}
        describe={row => `${row.title}: ${formatRate(row.year.selectionRate)} of eligible registrations selected.`}
        tooltip={row => <dl className="lottery-tooltip">
          <div><dt>Selection rate</dt><dd>{formatRate(row.year.selectionRate)}</dd></div>
          <div><dt>Odds</dt><dd>{oddsLabel(row.year.selectionRate)}</dd></div>
          <div><dt>Method</dt><dd>{METHOD_LABELS[row.year.method] || '—'}</dd></div>
        </dl>} />
    </div>
  </section>;
}

function YearTable({ official, pending }) {
  return <section className="lottery-table-section" aria-labelledby="lottery-table-title">
    <h2 id="lottery-table-title">Every year’s numbers</h2>
    <div className="lottery-table-scroll" tabIndex={0} role="region" aria-labelledby="lottery-table-title">
      <table className="lottery-table">
        <thead><tr>
          <th scope="col">Cap year</th><th scope="col">Registrations submitted</th><th scope="col">Eligible</th>
          <th scope="col">For workers with one registration</th><th scope="col">For workers with several</th>
          <th scope="col">Selected</th><th scope="col">Selection rate</th><th scope="col">Rounds</th>
        </tr></thead>
        <tbody>{[...official].reverse().map(year => <tr key={year.fiscalYear}>
          <th scope="row">{fyLabel(year.fiscalYear)}<small>{METHOD_LABELS[year.method] || ''}</small></th>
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
    <p className="lottery-note">Eligible registrations leave out duplicates, registrations the employer deleted before the period closed, registrations denied for invalid passport or travel document information, and failed payments.
      {pending && ` ${fyLabel(pending.fiscalYear)} is not in USCIS’s table yet.`}</p>
  </section>;
}

function YearCard({ year, methods }) {
  return <li className="lottery-year">
    <header>
      <h3>{fyLabel(year.fiscalYear)}</h3>
      {year.method && <span className={`lottery-method is-${year.method}`} title={methods?.[year.method]}>{METHOD_LABELS[year.method]}</span>}
    </header>
    {year.official
      ? <p className="lottery-year-summary">{formatCount(year.eligibleRegistrations)} eligible registrations · {formatCount(year.selectedRegistrations)} selected ({formatRate(year.selectionRate)})</p>
      : year.preliminary && <p className="lottery-year-summary">{formatCount(year.preliminary.registrations)} registrations (preliminary)</p>}
    <ol className="lottery-timeline">
      {year.registration && <li><span>{formatWindow(year.registration)}</span><strong>Registration period</strong></li>}
      {year.rounds.map(round => <li key={round.date + round.label}><span>{formatDay(round.date)}</span><strong>{round.label}</strong>{roundSummary(round) && <small>{roundSummary(round)}</small>}</li>)}
      {year.capReached && <li><span>{formatDay(year.capReached)}</span><strong>Cap reached</strong><small>USCIS received enough petitions for the 85,000 visas</small></li>}
    </ol>
    {year.notes.length > 0 && <ul className="lottery-year-notes">{year.notes.map(note => <li key={note}>{note}</li>)}</ul>}
    {year.sources.length > 0 && <p className="lottery-sources">{year.sources.map((source, index) => <span key={source.url}>{index > 0 && ' · '}<a href={source.url} target="_blank" rel="noreferrer">{source.label}</a></span>)}</p>}
  </li>;
}

export default function H1bLotteryView() {
  const { data, error, retry } = useJSON(LOTTERY_URL, FAILURE);
  const intro = <header className="lottery-intro">
    <p className="section-kicker">USCIS H-1B cap registration</p>
    <h1>H-1B lottery results by year</h1>
    <p>Each March, employers register the workers they want to sponsor for the year’s 85,000 new H-1B visas: 65,000 under the regular cap and 20,000 for holders of a U.S. master’s degree or higher. When there are more registrations than visas, USCIS selects among them. These are USCIS’s counts for every cap year since registration began in {fyLabel(2021)}, with how each year’s selection ran.</p>
  </header>;

  if (!data) return <article className="lottery-page">{intro}
    {error ? <div className="search-state" role="alert"><p>{error}</p><button className="btn" type="button" onClick={retry}><FiRefreshCw aria-hidden="true" /> Try again</button></div>
      : <PageSkeleton label="Loading lottery results…" controls={0} stats={4} chart rows={6} />}</article>;

  const { official, latestOfficial, pending } = splitYears(data.years);
  const rows = chartRows(official);
  const checked = checkedDate(data.source.checkedAt), changed = checkedDate(data.source.changedAt);

  return <article className="lottery-page">
    {intro}
    {!data.available && <div className="search-state"><h2>USCIS’s table is being imported</h2><p>The yearly counts will appear after the next import. Selection dates below come from USCIS announcements.</p></div>}
    {latestOfficial && <Latest year={latestOfficial} previous={official.at(-2)} />}
    {pending && <Pending year={pending} latest={latestOfficial} />}
    {rows.length > 0 && <Charts rows={rows} />}
    {official.length > 0 && <YearTable official={official} pending={pending} />}

    <section className="lottery-years" aria-labelledby="lottery-years-title">
      <h2 id="lottery-years-title">How each year’s selection ran</h2>
      <ol className="lottery-year-list">{[...data.years].reverse().map(year => <YearCard key={year.fiscalYear} year={year} methods={data.methods} />)}</ol>
    </section>

    <section className="lottery-method-notes" aria-labelledby="lottery-method-title">
      <h2 id="lottery-method-title">What these numbers mean</h2>
      <ul>
        <li><strong>Selected is not approved.</strong> Selection lets an employer file an H-1B petition for that worker within the filing period, usually from April 1. USCIS selects more registrations than there are visas because some selected employers never file and some petitions are denied, and it runs another round when too few petitions arrive.</li>
        <li><strong>Selection rate.</strong> Selected registrations divided by eligible registrations, across every round of the year. It is the share of registrations selected, not the chance for one worker.</li>
        <li><strong>Several registrations for one worker.</strong> Until {fyLabel(2024)}, each registration had its own chance, so a worker registered by several employers had better odds. From {fyLabel(2025)}, USCIS selects workers (by passport): one chance each, and every employer that registered a selected worker may file. Worker counts are USCIS’s approximations.</li>
        <li><strong>Weighted selection.</strong> From {fyLabel(2027)}, each worker is entered once per wage level their offer meets for the occupation and area, so a Level IV offer has four entries and a Level I offer one. <Link to="/wages">The wage level checker</Link> shows the level for any occupation and worksite.</li>
        <li><strong>Two caps.</strong> USCIS first selects for the 65,000 regular cap from all registrations, then for the 20,000 advanced-degree exemption from the remaining registrations for workers with a U.S. master’s degree or higher.</li>
        <li><strong>Before {fyLabel(2021)}.</strong> Employers mailed complete petitions and USCIS ran the lottery on those. Those years counted petitions, not registrations, so they are not shown here.</li>
        <li><strong>Updates.</strong> LaborLens reads USCIS’s registration table every week, so a new year appears once USCIS adds it. Selection rounds and cap dates come from USCIS announcements and are updated by hand (last reviewed {formatDay(data.reviewed)}).</li>
      </ul>
      <p>Source: <a href={data.source.url} target="_blank" rel="noreferrer">USCIS H-1B Electronic Registration Process</a>{checked && ` · checked ${checked}`}{changed && changed !== checked && `, table last changed ${changed}`} · <Link to="/data">LaborLens sources and methodology <FiArrowRight aria-hidden="true" /></Link></p>
    </section>
  </article>;
}
