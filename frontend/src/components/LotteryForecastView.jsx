import { useEffect, useId, useMemo, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { FiAlertTriangle, FiArrowRight, FiExternalLink, FiRefreshCw, FiSearch } from 'react-icons/fi';
import { useJSON } from '../utils/useJSON';
import { oddsBand, resolvedWorksite, salaryBand, track } from '../utils/analytics';
import { useResultTracking } from '../utils/useResultTracking';
import { usePlaces } from '../utils/usePlaces';
import { PageSkeleton } from './Loading';
import { Combobox } from './WageInputs';
import WagePreview from './WagePreview';
import { isPreviewBaseline } from '../utils/wagePreview';
import EmployerAutocomplete from './EmployerAutocomplete';
import { fyLabel } from '../utils/uscisPresentation';
import { LOTTERY_URL } from '../utils/h1bLottery';
import { ROMAN, UNITS, compareURL, formatShort, formatYearly, levelMet, levelName, lookupURL, nextLevel, occupationSections, toYearly } from '../utils/wageLevels';
import { LEVELS, chanceOf, chanceRange, forecastOdds, formatChance, formatRange, levelShares, readOddsState, writeOddsState } from '../utils/lotteryForecast';
import './UscisView.css';
import './Employers.css';
import './WageLevels.css';
import './H1bLottery.css';
import './LotteryForecast.css';

const FAILURE = 'The lottery estimate could not load. Please try again.';
const count = value => Math.round(value).toLocaleString('en-US');
const scenarioName = scenario => scenario.key === 'custom' ? 'your assumptions' : `the ${scenario.label.toLowerCase()} scenario`;
const thousands = value => `${Math.round(value / 1000).toLocaleString('en-US')}k`;
const EXAMPLES = [
  { label: 'Software developer, San Jose, $165k, U.S. master’s', state: { soc: '15-1252', place: 'area:41940', wage: 165000, degree: 'us' } },
  { label: 'Data scientist, New York, $110k, U.S. master’s', state: { soc: '15-2051', place: 'area:35620', wage: 110000, degree: 'us' } },
  { label: 'Accountant, Houston, $68k, bachelor’s', state: { soc: '13-2011', place: 'area:26420', wage: 68000, degree: 'other' } },
];

function Disclaimer({ forecast }) {
  return <aside className="forecast-disclaimer" aria-label="About this estimate">
    <FiAlertTriangle aria-hidden="true" />
    <p><strong>This is an estimate, not a USCIS number.</strong> USCIS has not announced the {fyLabel(forecast.fiscalYear)} registration, and it has never published selection rates by wage level.
      The percentages come from LaborLens’s model of the weighted lottery, built on public figures and on assumptions about how many people will register that may turn out wrong.
      Use them to compare situations, not to plan around a precise number. This is not legal advice.</p>
  </aside>;
}

// Which occupation codes employers used on H-1B LCAs for a job title.
function TitleHelper({ occupations, onPick }) {
  const id = useId();
  const [text, setText] = useState('');
  const [submission, setSubmission] = useState(null);
  const query = submission?.query;
  const { data, error, loading } = useJSON(query ? `/api/wages/titles?q=${encodeURIComponent(query)}` : null, 'Job titles could not load. Please try again.');
  const titleOf = soc => occupations?.find(([code]) => code === soc)?.[1];
  const rows = (data?.occupations || []).filter(row => titleOf(row.soc));
  useResultTracking(submission, !loading && Boolean(data && occupations), () => {
    track('lottery_job_title_lookup', { job_title: query, result_count: rows.length });
  });
  return <div className="forecast-title-helper">
    <form role="search" onSubmit={event => { event.preventDefault(); setSubmission({ query: text.trim() }); }}>
      <label htmlFor={id}>Not sure of the occupation? Start from a job title</label>
      <div className="forecast-title-row">
        <input id={id} className="search-input" value={text} maxLength={100} placeholder="e.g. software engineer" onChange={event => setText(event.target.value)} />
        <button className="btn" type="submit" disabled={text.trim().length < 2}><FiSearch aria-hidden="true" /> Find</button>
      </div>
    </form>
    {query && (loading ? <p className="wage-field-hint" role="status">Looking up H-1B filings…</p>
      : error ? <p className="wage-field-hint" role="alert">{error}</p>
      : !rows.length ? <p className="wage-field-hint" role="status">No recent H-1B filings use that title. Try a shorter or more common title.</p>
      : <div className="forecast-title-results" role="status">
        <p className="wage-field-hint">Occupations on {count(data.filings)}{data.limited ? '+' : ''} H-1B LCAs since {data.since.slice(0, 4)} titled “{data.title}”{data.match !== 'exact' ? ' or starting with it' : ''}:</p>
        <ul>{rows.map(row => <li key={row.soc}><button type="button" className="filter-chip" onClick={() => onPick(row.soc)}>
          <strong>{titleOf(row.soc)}</strong> <span className="mono">{row.soc}</span> <span>{Math.round(row.share * 100)}%</span>
        </button></li>)}</ul>
        <p className="wage-field-hint">The code must match the job’s actual duties, not the title. Your employer or attorney chooses it.</p>
      </div>)}
  </div>;
}

function Choice({ legend, name, value, options, onChange }) {
  return <fieldset className="forecast-choice">
    <legend>{legend}</legend>
    {options.map(option => <label key={option.key} className={value === option.key ? 'is-checked' : undefined}>
      <input type="radio" name={name} value={option.key} checked={value === option.key} onChange={() => onChange(option.key)} />
      <span><strong>{option.label}</strong>{option.detail && <small>{option.detail}</small>}</span>
    </label>)}
  </fieldset>;
}

// The headline: one profile's chance, with the range across scenarios.
function Headline({ result, level, advanced, central, below, forecast }) {
  const chance = chanceOf(central.odds, level, advanced);
  const range = chanceRange(result.scenarios, level, advanced);
  const regular = central.odds.regular[level - 1];
  return <section className="forecast-headline" aria-labelledby="forecast-headline-title">
    <div className="forecast-headline-number">
      <p className="section-kicker">{fyLabel(forecast.fiscalYear)} estimate · {scenarioName(central).replace(/^the /, '')}</p>
      <h2 id="forecast-headline-title"><span className="forecast-big">{formatChance(chance)}</span> estimated chance of selection</h2>
      <p>Likely range <strong>{formatRange(range)}</strong>, from the harder to the easier scenario below.</p>
    </div>
    <ul className="forecast-facts">
      <li><strong>Level {ROMAN[level]}: {level} {level === 1 ? 'entry' : 'entries'}</strong> out of a possible 4{below ? ' (an offer below Level I is entered as Level I, if another valid wage source supports it)' : ''}.</li>
      {advanced
        ? <li><strong>Two chances.</strong> About {formatChance(regular)} in the regular-cap round; if not picked there, the master’s-cap round brings the total to {formatChance(chance)}.</li>
        : <li><strong>One chance,</strong> in the regular-cap round. A qualifying U.S. master’s at the same level: {formatChance(chanceOf(central.odds, level, true))}.</li>}
      <li>On average, about {formatChance(central.odds.selected.total / (central.registrations * (forecast.beneficiariesPerRegistration?.value ?? 1)))} of registered people would be selected in this scenario.</li>
    </ul>
  </section>;
}

// The 4 × 2 grid of chances: the best and worst cases for anyone.
function Matrix({ result, central, level, advanced }) {
  const best = chanceOf(central.odds, 4, true), worst = chanceOf(central.odds, 1, false);
  return <section className="wage-section" aria-labelledby="forecast-matrix-title">
    <h2 id="forecast-matrix-title">Best and worst cases</h2>
    <p className="uscis-note">Only two things set the chance for a cap-subject worker: the wage level of the offer and whether they hold a qualifying U.S. master’s or higher. Best case: Level IV with a U.S. master’s, {formatChance(best)}. Worst case: Level I without one, {formatChance(worst)}. Each cell shows the estimate under {scenarioName(central)} and the range across scenarios.</p>
    <div className="uscis-table-scroll"><table className="uscis-employer-table forecast-matrix">
      <thead><tr><th scope="col">Wage level of the offer</th><th scope="col">With a U.S. master’s or higher</th><th scope="col">Without</th></tr></thead>
      <tbody>{[...LEVELS].reverse().map(item => <tr key={item} className={item === level ? 'is-selected' : undefined}>
        <th scope="row">Level {ROMAN[item]} <small>{item} {item === 1 ? 'entry' : 'entries'}</small></th>
        {[true, false].map(degree => {
          const mine = item === level && degree === advanced;
          return <td key={String(degree)} className={mine ? 'is-mine' : undefined}>
            <strong>{formatChance(chanceOf(central.odds, item, degree))}</strong>
            <small>{formatRange(chanceRange(result.scenarios, item, degree))}{mine ? ' · you' : ''}</small>
          </td>;
        })}
      </tr>)}</tbody>
    </table></div>
  </section>;
}

// What a higher salary would do, at this occupation and place.
function SalaryLever({ ladder, yearly, level, advanced, central }) {
  const next = nextLevel(yearly, ladder);
  return <div className="forecast-lever">
    <h3>Salary</h3>
    <p>{next ? <>A raise of <strong>{formatYearly(next.gap)}</strong> to {formatYearly(next.yearly)} would reach Level {ROMAN[next.level]}: about <strong>{formatChance(chanceOf(central.odds, next.level, advanced))}</strong>.</> : 'This offer already meets Level IV, the highest level.'}</p>
    <table className="forecast-mini-table">
      <thead><tr><th scope="col">Level</th><th scope="col">From</th><th scope="col">Chance</th></tr></thead>
      <tbody>{LEVELS.map(item => <tr key={item} className={item === level ? 'is-selected' : undefined}>
        <th scope="row">Level {ROMAN[item]}</th><td>{formatYearly(ladder[item - 1])}</td><td>{formatChance(chanceOf(central.odds, item, advanced))}</td>
      </tr>)}</tbody>
    </table>
    <p className="wage-field-hint">The offer must be the wage actually paid, and the level is checked again when the petition is filed.</p>
  </div>;
}

// Metro areas with the most H-1B jobs, matched by the start of the wage area's name.
const HUB_METROS = ['San Jose', 'San Francisco', 'Seattle', 'New York', 'Boston', 'Austin', 'Dallas', 'Houston', 'Chicago', 'Atlanta', 'Washington-Arlington', 'Los Angeles', 'Raleigh', 'Detroit', 'Phoenix'];

// The same salary in other metro areas.
function PlaceLever({ soc, place, yearly, advanced, central, currentArea }) {
  const { data } = useJSON(compareURL({ soc }), 'Other areas could not load.');
  const rows = useMemo(() => (data?.rows || []).filter(row => row.metro && row.alc).map(row => ({ ...row, level: Math.max(1, levelMet(yearly, row.alc)) })), [data, yearly]);
  if (!rows.length) return null;
  const counts = [4, 3, 2, 1].map(item => [item, rows.filter(row => row.level === item).length]);
  const hubs = HUB_METROS.map(prefix => rows.find(row => row.name.startsWith(prefix))).filter(Boolean)
    .sort((a, b) => b.level - a.level || a.name.localeCompare(b.name));
  return <div className="forecast-lever">
    <h3>Worksite</h3>
    <p>The level depends on where the job is. At {formatShort(yearly)}, across {count(rows.length)} metro areas this offer would meet:</p>
    <ul className="wage-level-counts">{counts.map(([item, value]) => <li key={item} className={`level-${item}`}><strong>{count(value)}</strong> Level {ROMAN[item]}</li>)}</ul>
    {hubs.length > 0 && <table className="forecast-mini-table">
      <thead><tr><th scope="col">Large H-1B metro</th><th scope="col">Level</th><th scope="col">Chance</th></tr></thead>
      <tbody>{hubs.map(row => <tr key={row.code} className={row.code === currentArea ? 'is-selected' : undefined}>
        <th scope="row">{row.name.split(/[-,]/)[0]}</th><td>{ROMAN[row.level]}</td><td>{formatChance(chanceOf(central.odds, row.level, advanced))}</td>
      </tr>)}</tbody>
    </table>}
    <p className="wage-field-hint">The worksite has to be where the work is actually done. <Link to={`/wages?${new URLSearchParams({ soc, place, wage: String(Math.round(yearly)) })}`}>Every area in the wage level checker</Link>.</p>
  </div>;
}

function DegreeLever({ level, advanced, central }) {
  const other = chanceOf(central.odds, level, !advanced), mine = chanceOf(central.odds, level, advanced);
  return <div className="forecast-lever">
    <h3>Degree</h3>
    <p>{advanced
      ? <>A qualifying U.S. master’s gives a second chance in the master’s-cap round. Without it, the same offer would be about <strong>{formatChance(other)}</strong> instead of {formatChance(mine)}.</>
      : <>With a master’s or higher from a public or nonprofit U.S. school, the same offer would be about <strong>{formatChance(other)}</strong> instead of {formatChance(mine)}. The degree must be finished (or its requirements met) by the time the petition is filed.</>}</p>
    <h3>More than one employer</h3>
    <p>Being registered by several employers no longer adds chances. If they register you at different levels, USCIS uses the <strong>lowest</strong> one, so a low offer can pull a high one down.</p>
  </div>;
}

// What the chosen employer offered for this occupation on its recent H-1B LCAs.
function EmployerPay({ employer, soc, occupationTitle, ladder, advanced, central, areaName, onName }) {
  const { data, error, loading, retry } = useJSON(`/api/wages/employer-pay?${new URLSearchParams({ employer, soc })}`, 'Employer wages could not load.');
  const found = data?.employer?.name;
  useEffect(() => {
    if (!loading) onName(previous => found || previous || '');
  }, [loading, found, onName]);
  if (loading) return <div className="forecast-employer" role="status"><p>Reading this employer’s recent H-1B filings…</p></div>;
  if (error) return <div className="forecast-employer" role="alert"><p>{error} <button type="button" className="text-button" onClick={retry}>Try again</button></p></div>;
  if (!data?.found) return null;
  const name = data.employer.name;
  if (data.wageCount < 5) return <div className="forecast-employer">
    <h3>{name}</h3>
    <p>{data.filings ? `Only ${data.filings} certified H-1B LCA${data.filings === 1 ? '' : 's'}` : 'No certified H-1B LCAs'} for {occupationTitle.toLowerCase()} since {data.since.slice(0, 4)}, too few to summarize. Only the offer itself matters for the lottery.</p>
  </div>;
  const median = data.percentiles[10];
  const shares = ladder ? levelShares(data.percentiles, ladder) : null;
  const typical = shares ? shares.reduce((total, share, item) => total + share * chanceOf(central.odds, Math.max(1, item), advanced), 0) : null;
  const atLeastThree = shares ? shares[3] + shares[4] : null;
  return <div className="forecast-employer">
    <h3>What {name} offered for this job</h3>
    <p>{count(data.wageCount)} certified H-1B LCAs for {occupationTitle.toLowerCase()} since {data.since.slice(0, 4)}{data.limited ? ' (newest 20,000 of its filings read)' : ''}. Middle half of offers: {formatYearly(data.percentiles[5])} to {formatYearly(data.percentiles[15])}; median <strong>{formatYearly(median)}</strong>.</p>
    {shares && <>
      <p>Against the {areaName} wage levels, the median offer meets <strong>{levelName(levelMet(median, ladder))}</strong>, and about <strong>{Math.round(atLeastThree * 100)}%</strong> of its offers would meet Level III or higher. A typical offer from {name} here would carry about a <strong>{formatChance(typical)}</strong> chance{advanced ? ' with a U.S. master’s' : ''}.</p>
      <div className="forecast-employer-bar" aria-hidden="true">{shares.map((share, item) => share > 0.005 && <i key={item} className={`level-${item}`} style={{ width: `${share * 100}%` }} title={`${levelName(item)}: ${Math.round(share * 100)}%`} />)}</div>
      <ul className="forecast-employer-key">{shares.map((share, item) => <li key={item} className={`level-${item}`}><b aria-hidden="true" />{levelName(item)} {Math.round(share * 100)}%</li>)}</ul>
    </>}
    <p className="wage-field-hint">LCAs include extensions, transfers and jobs in other places, and list the lowest wage of the offered range; this shows what the employer tends to pay, not what it will offer you. The employer itself does not change the odds: only the offer’s level does, unless the employer is cap-exempt.</p>
  </div>;
}

function Assumptions({ forecast, result, custom, onChange }) {
  const people = value => value * (forecast.beneficiariesPerRegistration?.value ?? 1);
  const central = forecast.scenarios.find(item => item.key === 'central');
  const [registrations, setRegistrations] = useState(custom?.registrations || central.registrations);
  const [selections, setSelections] = useState(custom?.selections || central.selections);
  return <section className="wage-section" aria-labelledby="forecast-assumptions-title">
    <h2 id="forecast-assumptions-title">Scenarios</h2>
    <p className="uscis-note">The estimate depends most on how many people register and how many USCIS selects. Neither is known until spring 2027.</p>
    <div className="uscis-table-scroll"><table className="uscis-employer-table forecast-scenarios">
      <thead><tr><th scope="col">Scenario</th><th scope="col">Registrations</th><th scope="col">Selected</th><th scope="col">Level I, no U.S. master’s</th><th scope="col">Level II, U.S. master’s</th><th scope="col">Level IV, U.S. master’s</th></tr></thead>
      <tbody>{[...result.scenarios, ...(result.custom ? [result.custom] : [])].map(scenario => <tr key={scenario.key} className={scenario.key === (result.custom ? 'custom' : 'central') ? 'is-selected' : undefined}>
        <th scope="row">{scenario.label}{scenario.why && <small>{scenario.why}</small>}</th>
        <td>{count(scenario.registrations)}</td><td>{count(scenario.selections)}</td>
        <td>{formatChance(chanceOf(scenario.odds, 1, false))}</td><td>{formatChance(chanceOf(scenario.odds, 2, true))}</td><td>{formatChance(chanceOf(scenario.odds, 4, true))}</td>
      </tr>)}</tbody>
    </table></div>
    <form className="forecast-sliders" aria-label="Your own assumptions" onSubmit={event => event.preventDefault()}>
      <label>Registrations: <strong>{thousands(registrations)}</strong> <small>(≈ {thousands(people(registrations))} people)</small>
        <input type="range" min={100000} max={450000} step={5000} value={registrations} onChange={event => setRegistrations(Number(event.target.value))}
          onPointerUp={() => onChange({ registrations, selections })} onKeyUp={() => onChange({ registrations, selections })} />
      </label>
      <label>People selected: <strong>{thousands(selections)}</strong>
        <input type="range" min={85000} max={150000} step={1000} value={selections} onChange={event => setSelections(Number(event.target.value))}
          onPointerUp={() => onChange({ registrations, selections })} onKeyUp={() => onChange({ registrations, selections })} />
      </label>
      <div className="forecast-slider-actions">
        <button className="btn" type="button" onClick={() => onChange({ registrations, selections })}>Use my assumptions</button>
        {custom && <button className="text-button" type="button" onClick={() => { setRegistrations(central.registrations); setSelections(central.selections); onChange(null); }}>Back to central</button>}
      </div>
    </form>
  </section>;
}

function Method({ forecast, result, preliminary }) {
  const c = result.calibration;
  return <section className="lottery-method-notes forecast-method" aria-labelledby="forecast-method-title">
    <h2 id="forecast-method-title">How the estimate works</h2>
    <ul>
      <li><strong>The selection.</strong> Each registered worker is entered once per wage level their offer meets (Level IV four times, Level I once). USCIS draws entries until it has enough people for the 65,000 regular cap; a person can only be picked once. It then draws again, weighted the same way, for the 20,000 master’s cap from the remaining workers with a qualifying U.S. degree.</li>
      <li><strong>The math.</strong> For a large pool, a worker with w entries is selected with probability 1 − e<sup>−w·t</sup>, where t is set so the expected number selected equals the number USCIS selects. A U.S. master’s holder gets the regular round’s t plus the master’s round’s. DHS’s own estimate (Level I 15.29%, IV 61.16%) simply multiplied a Level I chance by the number of entries, which overstates the higher levels.</li>
      <li><strong>The pool.</strong> DHS’s mix of wage levels on cap petitions, FY 2020–2024, separately for workers with and without a U.S. master’s, shifted until the model reproduces what USCIS said about {fyLabel(forecast.calibration.fiscalYear)}: {Math.round(preliminary.selectedLevelIShare * 1000) / 10}% of those selected were at Level I and {Math.round(preliminary.selectedAdvancedDegreeShare * 1000) / 10}% held a U.S. advanced degree, from {count(preliminary.registrations)} registrations and an assumed {count(forecast.calibration.selections)} selections. That gives a pool about {LEVELS.map(item => `${Math.round(c.levelMix[item - 1] * 100)}% Level ${ROMAN[item]}`).join(', ')}, with {Math.round(c.advancedShare * 100)}% holding a U.S. master’s or higher.</li>
      <li><strong>Your level.</strong> The main estimate uses the current OFLC all-industry wage table for your occupation and area, just like the <Link to="/wages">wage level checker</Link>. The thresholds in effect when registration opens may differ. The 2027 preview estimates how a change in thresholds could affect your odds with the same applicant pool.</li>
      <li><strong>What it leaves out.</strong> A second selection round (none was needed in FY 2026 or FY 2027), employers raising offers to reach higher levels, differences in who goes on to file, and the H-1B1 set-aside for Chile and Singapore. USCIS has not published how many people it selected for FY 2027, so that number is an assumption too.</li>
    </ul>
    <p>Sources: <a href={forecast.levelMix.source.url} target="_blank" rel="noreferrer">{forecast.levelMix.source.label}</a>; <a href={preliminary.source.url} target="_blank" rel="noreferrer">{preliminary.source.label}</a>; <Link to="/h1b-lottery">USCIS registration and selection counts by year</Link>. Assumptions last reviewed {forecast.reviewed}.</p>
  </section>;
}

export default function LotteryForecastView() {
  const [params, setParams] = useSearchParams();
  const state = readOddsState(params);
  const lottery = useJSON(LOTTERY_URL, FAILURE);
  const meta = useJSON('/api/wages/meta', 'Wage tables could not load.');
  const lookup = useJSON(state.soc && state.place ? lookupURL({ soc: state.soc, place: state.place }) : null, 'Wage levels could not load.');
  const occupations = meta.data?.occupations;
  const titleOf = soc => occupations?.find(([code]) => code === soc)?.[1];
  const [occupationText, setOccupationText] = useState(null);
  const [placeText, setPlaceText] = useState(null);
  const [wageText, setWageText] = useState(null);
  const [employerText, setEmployerText] = useState(null);
  const [employerName, setEmployerName] = useState(null);
  const places = usePlaces(placeText || '', placeText != null);
  const placeList = useMemo(() => [{ label: null, items: places.places }], [places.places]);
  const occupationList = useMemo(() => occupationSections(occupations, occupationText), [occupations, occupationText]);
  // Mark the history entry rather than comparing values. The same offer can
  // be a genuine estimate, and refreshing an example should keep it excluded.
  const example = useLocation().state?.lotteryExample;
  const update = (changes, fromExample = false) => {
    setParams(writeOddsState({ ...state, ...changes }), { replace: true, state: fromExample ? { lotteryExample: true } : null });
  };

  const forecast = lottery.data?.forecast;
  const preliminary = lottery.data?.years?.find(year => year.fiscalYear === forecast?.calibration.fiscalYear)?.preliminary;
  const custom = state.registrations && state.selections ? { registrations: state.registrations, selections: state.selections } : null;
  const result = useMemo(() => forecast && preliminary ? forecastOdds(forecast, preliminary, custom) : null, [forecast, preliminary, custom?.registrations, custom?.selections]); // eslint-disable-line react-hooks/exhaustive-deps
  const central = result?.custom || result?.scenarios.find(item => item.key === 'central');
  const advanced = state.degree === 'us';
  const ladder = lookup.data?.alc?.yearly || null;
  const yearly = state.wage ? toYearly(state.wage, state.unit) : null;
  const met = yearly && ladder ? levelMet(yearly, ladder) : null;
  const level = met == null ? null : Math.max(1, met);
  const occupationTitle = lookup.data?.occupation?.title || titleOf(state.soc) || 'this occupation';
  const capSubject = state.situation === 'cap';
  const ready = capSubject && state.degree && level != null;
  const employer = employerText ?? employerName ?? '';
  const resolvingEmployer = state.employer && employerText == null && employerName == null;
  const inputs = capSubject ? JSON.stringify([state, employer]) : state.situation;
  const shown = !capSubject || (ready && !lookup.loading && !resolvingEmployer && wageText == null);
  useResultTracking(example ? null : inputs, Boolean(result && shown && !example), () => {
    if (!capSubject) {
      // These outcomes hide the entire job form, including any previous offer.
      track('lottery_odds_estimate', { cap_status: state.situation === 'counted' ? 'already_counted' : 'cap_exempt' });
      return;
    }
    const odds = Math.round(chanceOf(central.odds, level, advanced) * 1000) / 10;
    track('lottery_odds_estimate', {
      cap_status: 'new_cap', occupation_soc: state.soc, occupation_title: occupationTitle,
      worksite: resolvedWorksite(lookup.data), employer, degree: advanced ? 'us_masters' : 'other',
      salary_annual: yearly, salary_band: salaryBand(yearly), wage_level: met === 0 ? 'below I' : ROMAN[met],
      odds_pct: odds, odds_band: oddsBand(odds),
    });
  }, 500);

  const intro = <header className="lottery-intro">
    <p className="section-kicker">USCIS · H-1B cap · estimate</p>
    <h1>{forecast ? fyLabel(forecast.fiscalYear) : 'Next year’s'} H-1B lottery odds</h1>
    <p>Since 2026 the H-1B lottery favors higher wage levels, and a U.S. master’s still gives a second chance. Enter a job, place and salary to estimate the chance of selection in the lottery expected in March 2027, see the best and worst cases, and find out what would change it.
      For actual results so far, see <Link to="/h1b-lottery">H-1B lottery results by year</Link>.</p>
  </header>;

  if (!result) return <article className="lottery-page forecast-page">{intro}{lottery.error ? <div className="search-state" role="alert"><p>{lottery.error}</p>
    <button className="btn" type="button" onClick={lottery.retry}><FiRefreshCw aria-hidden="true" /> Try again</button></div>
    : lottery.data ? <div className="search-state"><h2>The estimate is not available</h2><p>Please check back soon.</p></div>
    : <PageSkeleton label="Loading the estimate…" controls={4} rows={6} />}</article>;

  const areaName = lookup.data?.area?.name || lookup.data?.place?.label || 'this area';
  const shownOccupation = occupationText ?? (state.soc ? `${titleOf(state.soc) || ''} (${state.soc})`.trim() : '');
  const shownPlace = placeText ?? (lookup.data?.place?.id === state.place ? lookup.data.place.label : state.place ? state.place.replace(/^\w+:/, '') : '');
  const shownWage = wageText ?? (state.wage ? String(state.wage) : '');

  return <article className="lottery-page forecast-page">
    {intro}
    <Disclaimer forecast={forecast} />

    <div className="forecast-form" role="group" aria-label="Your situation">
      <Choice legend="Do you need the lottery?" name="situation" value={state.situation} onChange={value => update({ situation: value })} options={[
        { key: 'cap', label: 'Yes, a new cap H-1B', detail: 'For example on F-1 OPT, abroad, or in another status' },
        { key: 'counted', label: 'Already counted', detail: 'I had a cap H-1B in the last six years' },
        { key: 'exempt', label: 'Cap-exempt employer', detail: 'University, affiliated nonprofit, or nonprofit or government research organization' },
      ]} />
      {capSubject && <>
        <div className="forecast-job">
          <Combobox id="forecast-occupation" label="Occupation" value={shownOccupation} placeholder="e.g. software developers or 15-1252"
            onChange={setOccupationText} sections={occupationList} status={occupationText?.trim() ? 'No occupation matches. Try a shorter word or the SOC code.' : ''}
            browse current={state.soc} keyOf={item => item.soc}
            onSelect={item => { setOccupationText(null); update({ soc: item.soc }); }}
            render={item => <><strong>{item.title}</strong><span>{item.soc}</span></>} hint="The SOC code on the job’s LCA." />
          <TitleHelper occupations={occupations} onPick={soc => { setOccupationText(null); update({ soc }); }} />
        </div>
        <div className="forecast-where">
          <Combobox id="forecast-place" label="Worksite" value={shownPlace} placeholder="ZIP code, city or county"
            onChange={setPlaceText} sections={placeList} status={places.status} keyOf={item => item.id}
            onSelect={item => { setPlaceText(null); update({ place: item.id }); }}
            render={item => <><strong>{item.label}</strong><span>{item.detail}</span></>} hint="Where the work will be done." />
          <div className="wage-amount">
            <label htmlFor="forecast-wage">Offered salary</label>
            <div className="wage-amount-row">
              <input id="forecast-wage" className="search-input" inputMode="decimal" value={shownWage} placeholder="e.g. 120000"
                onChange={event => setWageText(event.target.value)}
                onBlur={() => { if (wageText == null) return; const number = Number(wageText.replace(/[$,\s]/g, '')); setWageText(null); update({ wage: Number.isFinite(number) && number > 0 ? number : null }); }}
                onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
              <select aria-label="Pay period" className="search-input" value={state.unit} onChange={event => update({ unit: event.target.value })}>
                {UNITS.map(unit => <option key={unit.value} value={unit.value}>{unit.label}</option>)}
              </select>
            </div>
          </div>
        </div>
        <Choice legend="Highest degree" name="degree" value={state.degree} onChange={value => update({ degree: value })} options={[
          { key: 'us', label: 'U.S. master’s or higher', detail: 'From a public or nonprofit U.S. college or university' },
          { key: 'other', label: 'Other', detail: 'Bachelor’s, a foreign master’s, or a for-profit U.S. school' },
        ]} />
        <div className="forecast-employer-field">
          <EmployerAutocomplete id="forecast-employer" label="Employer (optional)" value={employer}
            onChange={value => { setEmployerText(value); if (!value.trim() && state.employer) update({ employer: '' }); }}
            onSelect={item => { setEmployerText(null); setEmployerName(item.name); update({ employer: item.id }); }} />
          <small className="wage-field-hint">Shows what this employer has paid for the job on H-1B filings.</small>
        </div>
      </>}
    </div>
    {capSubject && <div className="wage-examples"><span>Try:</span>{EXAMPLES.map(example => <button key={example.label} type="button" className="filter-chip"
      onClick={() => { setOccupationText(null); setPlaceText(null); setWageText(null); update({ ...example.state, unit: 'Year', situation: 'cap' }, true); }}>{example.label}</button>)}</div>}

    {!capSubject ? <section className="forecast-headline is-exempt" aria-labelledby="forecast-exempt-title">
      <h2 id="forecast-exempt-title">{state.situation === 'counted' ? 'You probably do not need the lottery' : 'No lottery for cap-exempt employers'}</h2>
      <p>{state.situation === 'counted'
        ? 'Someone counted against the H-1B cap in the past six years can usually change employers or extend without being selected again, and time spent outside the United States can be added back to the six years. Check the details with an immigration attorney.'
        : 'Institutions of higher education, their affiliated or related nonprofits, and nonprofit or government research organizations can file H-1B petitions at any time of year with no registration or selection. Working for one does not count against the cap, so moving later to a cap-subject employer would still need the lottery.'}</p>
    </section>
      : ready ? <>
        <Headline result={result} level={level} advanced={advanced} central={central} below={met === 0} forecast={forecast} />
        {!lookup.loading && forecast.fiscalYear === 2028 && isPreviewBaseline(meta.data?.releases?.[0]) &&
          <WagePreview release={lookup.data.release} current={ladder} salary={yearly} state={state} odds={central.odds} advanced={advanced} />}
        <section className="wage-section" aria-labelledby="forecast-levers-title">
          <h2 id="forecast-levers-title">What would change your odds</h2>
          <p className="uscis-note">{occupationTitle} <span className="mono">{state.soc}</span> in {areaName}, at {formatYearly(yearly)} a year: {met === 0 ? 'below Level I' : `Level ${ROMAN[met]}`}.</p>
          <div className="forecast-levers">
            <SalaryLever ladder={ladder} yearly={yearly} level={level} advanced={advanced} central={central} />
            <PlaceLever soc={state.soc} place={state.place} yearly={yearly} advanced={advanced} central={central} currentArea={lookup.data?.area?.code} />
            <DegreeLever level={level} advanced={advanced} central={central} />
          </div>
          {state.employer && <EmployerPay employer={state.employer} soc={state.soc} occupationTitle={occupationTitle} ladder={ladder} advanced={advanced} central={central} areaName={areaName}
            onName={setEmployerName} />}
        </section>
      </>
      : <div className="wage-empty">
        <h2>{lookup.loading ? 'Looking up wage levels…' : 'Get your estimate'}</h2>
        {lookup.error ? <p role="alert">{lookup.error}</p> : lookup.data && !ladder && state.soc && state.place ? <p>DOL publishes no Level I–IV wages for this occupation and area, so the level cannot be checked here.</p> : <ol>
          <li className={state.soc ? 'is-done' : undefined}>Choose the occupation, or find it from a job title.</li>
          <li className={state.place ? 'is-done' : undefined}>Choose the worksite.</li>
          <li className={state.wage ? 'is-done' : undefined}>Enter the offered salary.</li>
          <li className={state.degree ? 'is-done' : undefined}>Choose your highest degree.</li>
        </ol>}
      </div>}

    {capSubject && <Matrix result={result} central={central} level={ready ? level : null} advanced={ready ? advanced : null} />}

    <section className="wage-section" aria-labelledby="forecast-not-title">
      <h2 id="forecast-not-title">What does not change your odds</h2>
      <ul className="forecast-list">
        <li><strong>Country of birth or citizenship.</strong> The H-1B cap has no per-country limit, and selection never looks at nationality.</li>
        <li><strong>Employer size or name.</strong> A large company and a startup offering the same level get the same number of entries. Only cap-exempt employers skip the lottery.</li>
        <li><strong>Registering early in the window,</strong> or having several employers register you (USCIS uses the lowest level among them).</li>
        <li><strong>Job title.</strong> Only the occupation code (SOC), the worksite and the wage decide the level. The code has to match the actual duties; USCIS can deny a petition if the level or code does not fit the job.</li>
      </ul>
    </section>

    <Assumptions forecast={forecast} result={result} custom={custom} onChange={value => update(value || { registrations: null, selections: null })} />

    <section className="wage-section" aria-labelledby="forecast-changes-title">
      <h2 id="forecast-changes-title">What could change before March 2027</h2>
      <ul className="forecast-list">{forecast.changes.map(item => <li key={item.title}><strong>{item.title}.</strong> {item.text}{item.source && <> <a href={item.source.url} target="_blank" rel="noreferrer">{item.source.label}<FiExternalLink aria-hidden="true" /></a></>}</li>)}</ul>
    </section>

    <section className="wage-section" aria-labelledby="forecast-timeline-title">
      <h2 id="forecast-timeline-title">{fyLabel(forecast.fiscalYear)} timeline</h2>
      <p className="uscis-note">{forecast.status}</p>
      <ol className="lottery-timeline forecast-timeline">{forecast.timeline.map(item => <li key={item.when}><span>{item.when}</span><strong>{item.what}</strong></li>)}</ol>
    </section>

    <Method forecast={forecast} result={result} preliminary={preliminary} />
    <p className="lottery-note"><Link to="/wages">Wage level checker <FiArrowRight aria-hidden="true" /></Link> · <Link to="/h1b-lottery">H-1B lottery results by year <FiArrowRight aria-hidden="true" /></Link></p>
    <Disclaimer forecast={forecast} />
  </article>;
}

