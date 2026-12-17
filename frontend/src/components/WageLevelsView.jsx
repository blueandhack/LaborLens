import { useTranslation } from '../i18n/language.js';
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FiMap, FiRefreshCw } from 'react-icons/fi';
import { useJSON } from '../utils/useJSON';
import { resolvedWorksite, searchParams, track } from '../utils/analytics';
import { useResultTracking } from '../utils/useResultTracking';
import { PageSkeleton } from './Loading';
import { Segmented } from './Compare';
import { LevelTable, WageLadder } from './WageLadder';
import WagePreview from './WagePreview';
import { isPreviewBaseline } from '../utils/wagePreview';
import LotteryOdds from './LotteryOdds';
import { Combobox } from './WageInputs';
import { usePlaces } from '../utils/usePlaces';
import { FLAG_NOTES, GEO_LEVELS, LADDER_PHRASES, ROMAN, UNITS, compareURL, formatShort, formatYearly, levelMet, levelName, lookupURL, matchNotes, nextLevel, occupationSections, readWageState, toYearly, writeWageState } from '../utils/wageLevels';
import './UscisView.css';
import './Employers.css';
import './WageLevels.css';

const EXAMPLES = [
  { label: 'Software developer in San Jose, $185k', state: { soc: '15-1252', place: 'area:41940', wage: 185000 } },
  { label: 'Registered nurse in Houston, $90k', state: { soc: '29-1141', place: 'area:26420', wage: 90000 } },
  { label: 'Accountant in New York, $85k', state: { soc: '13-2011', place: 'area:35620', wage: 85000 } },
];
const COMPARE_PAGE = 25;

function Verdict({ yearly, ladder, unit, wage }) {
  const t = useTranslation();
  const level = levelMet(yearly, ladder.yearly), next = nextLevel(yearly, ladder.yearly);
  return <div className={`wage-verdict level-${level}`} role="status">
    <p className="wage-verdict-kicker">{t("{0} a year{1}", formatYearly(yearly), unit !== 'Year' ? ` (${wage.toLocaleString('en-US')} ${t(UNITS.find(item => item.value === unit).label)})` : '')}</p>
    <p className="wage-verdict-level">{level === 0 ? t("Below Level I") : t("Meets Level {0}", ROMAN[level])}</p>
    <p>{next ? t("{0} short of Level {1} ({2}).", formatYearly(next.gap), ROMAN[next.level], formatYearly(next.yearly)) : t("This is the highest OFLC level.")}</p>
    <p className="wage-verdict-lottery">{level === 0
      ? <>{t("Below Level I, an H-1B or PERM filing needs another valid wage source, such as a private survey. With one, an H-1B cap registration would be entered as Level I: {0} out of a possible 4 in the wage-weighted lottery.", <strong>{t("1 entry")}</strong>)}</>
      : <>{t("As an H-1B cap registration at this wage, it would get {0} out of a possible 4 in the wage-weighted lottery.", <strong>{level} {level === 1 ? t("entry") : t("entries")}</strong>)}</>}</p>
  </div>;
}

function History({ rows, requested, wageYearly, ladder, current }) {
  const t = useTranslation();
  if (!rows?.some(row => row.alc || row.edc)) return null;
  return <section className="wage-section" aria-labelledby="wage-history">
    <h2 id="wage-history">{t("How these wages changed")}</h2>
    <p className="uscis-note">{t("The same occupation and place in every OFLC wage year LaborLens has. Each year runs July 1 to June 30.{0}", wageYearly ? (" " + t("The last column shows the level your wage meets in each year.")) : '')}</p>
    <div className="uscis-table-scroll"><table className="uscis-employer-table wage-history-table">
      <thead><tr><th scope="col">{t("Wage year")}</th><th scope="col">{t("Level I")}</th><th scope="col">{t("Level II")}</th><th scope="col">{t("Level III")}</th><th scope="col">{t("Level IV")}</th>{wageYearly && <th scope="col">{t("Your wage")}</th>}</tr></thead>
      <tbody>{[...rows].reverse().map(row => {
        const values = row[ladder];
        const notes = [...matchNotes(row, requested, t), values?.geoLevel > 1 ? t(GEO_LEVELS[values.geoLevel]) : null].filter(Boolean);
        return <tr key={row.label} className={row.label === current ? 'is-selected' : undefined}>
          <th scope="row">{row.label}{notes.length > 0 && <small>{notes.join('; ')}</small>}</th>
          {values?.yearly ? values.yearly.map((value, index) => <td key={index}>{formatYearly(value)}</td>)
            : <td colSpan={4} className="wage-missing">{row.missing === 'area' ? t("Place not in this year’s table") : row.missing === 'occupation' ? t("Occupation not in this year’s table") : t(FLAG_NOTES[values?.flag]) || t("No levels published")}</td>}
          {wageYearly && <td>{values?.yearly ? t(levelName(levelMet(wageYearly, values.yearly))) : '—'}</td>}
        </tr>;
      })}</tbody>
    </table></div>
  </section>;
}

function Elsewhere({ state, wageYearly, currentArea, onPick }) {
  const t = useTranslation();
  const { data, error } = useJSON(compareURL(state), 'Other areas could not load.');
  const [metro, setMetro] = useState(true);
  const [query, setQuery] = useState('');
  const [all, setAll] = useState(false);
  const ladder = state.ladder;
  const rows = useMemo(() => {
    if (!data) return [];
    const text = query.trim().toLowerCase();
    return data.rows.filter(row => row[ladder] && (!metro || row.metro) && (!text || row.name.toLowerCase().includes(text) || row.code.includes(text)))
      .map(row => ({ ...row, level: wageYearly ? levelMet(wageYearly, row[ladder]) : null }))
      .sort((a, b) => (wageYearly ? b.level - a.level : 0) || a[ladder][0] - b[ladder][0] || a.name.localeCompare(b.name));
  }, [data, ladder, metro, query, wageYearly]);
  if (error) return <p className="source-note">{error}</p>;
  if (!data?.occupation) return null;
  const counts = wageYearly ? [4, 3, 2, 1, 0].map(level => [level, rows.filter(row => row.level === level).length]) : [];
  const shown = all ? rows : rows.slice(0, COMPARE_PAGE);
  return <section className="wage-section" aria-labelledby="wage-elsewhere">
    <h2 id="wage-elsewhere">{wageYearly ? t("The same {0} wage in other areas", formatShort(wageYearly)) : t("This occupation in other areas")}</h2>
    <p className="uscis-note">{data.occupation.title}, {t(LADDER_PHRASES[ladder])}, {data.release.label}. {wageYearly ? t("Areas where the wage reaches a higher level come first.") : t("Lowest Level I wage first.")}</p>
    {wageYearly && <ul className="wage-level-counts" aria-label={t("Areas by level reached")}>{counts.map(([level, count]) => <li key={level} className={`level-${level}`}><strong>{count.toLocaleString('en-US')}</strong> {t(levelName(level))}</li>)}</ul>}
    <div className="wage-compare-controls">
      <label className="wage-compare-search">{t("Filter areas")}<input className="search-input" type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder={t("e.g. Texas or Seattle")} /></label>
      <label className="wage-check"><input type="checkbox" checked={metro} onChange={event => setMetro(event.target.checked)} /> {t("Metro areas only")}</label>
    </div>
    <div className="uscis-table-scroll"><table className="uscis-employer-table wage-compare-table">
      <thead><tr><th scope="col">{t("Wage area")}</th>{wageYearly && <th scope="col">{t("Your wage")}</th>}<th scope="col">{t("Level I")}</th><th scope="col">{t("Level II")}</th><th scope="col">{t("Level III")}</th><th scope="col">{t("Level IV")}</th></tr></thead>
      <tbody>{shown.map(row => <tr key={row.code} className={row.code === currentArea ? 'is-selected' : undefined}>
        <th scope="row"><button type="button" className="compare-pick" onClick={() => onPick(row)}>{row.name}</button>{row.geoLevel > 1 && <small>{t(GEO_LEVELS[row.geoLevel])}</small>}</th>
        {wageYearly && <td className={`wage-level-cell level-${row.level}`}>{t(levelName(row.level))}</td>}
        {row[ladder].map((value, index) => <td key={index}>{formatYearly(value)}</td>)}
      </tr>)}</tbody>
    </table></div>
    {!rows.length && <p className="uscis-empty">{t("No areas match.")}</p>}
    {rows.length > COMPARE_PAGE && <button type="button" className="text-button" onClick={() => setAll(value => !value)}>{all ? t("Show fewer") : t("Show all {0} areas", rows.length.toLocaleString('en-US'))}</button>}
  </section>;
}

export default function WageLevelsView() {
  const t = useTranslation();
  const [params, setParams] = useSearchParams();
  const state = readWageState(params);
  const meta = useJSON('/api/wages/meta', 'Wage tables could not load.');
  const lookup = useJSON(lookupURL(state), 'Wage levels could not load.');
  const occupations = meta.data?.occupations;
  const titleOf = soc => occupations?.find(([code]) => code === soc)?.[1];
  // What the boxes show; picking a suggestion writes the code to the URL.
  const [occupationText, setOccupationText] = useState(null);
  const [placeText, setPlaceText] = useState(null);
  const [wageText, setWageText] = useState(null);
  const shownOccupation = occupationText ?? (state.soc ? `${titleOf(state.soc) || ''} (${state.soc})`.trim() : '');
  const shownPlace = placeText ?? (lookup.data?.place?.id === state.place ? lookup.data.place.label : state.place ? state.place.replace(/^\w+:/, '') : '');
  const shownWage = wageText ?? (state.wage ? String(state.wage) : '');
  const occupationList = useMemo(() => occupationSections(occupations, occupationText, t), [occupations, occupationText, t]);
  const places = usePlaces(placeText || '', placeText != null);
  const placeList = useMemo(() => [{ label: null, items: places.places }], [places.places]);

  const update = changes => setParams(writeWageState({ ...state, ...changes }), { replace: true });
  const applyExample = example => { setOccupationText(null); setPlaceText(null); setWageText(null); update({ ...example.state, unit: 'Year', year: '', ladder: 'alc' }); };
  const wageYearly = state.wage ? toYearly(state.wage, state.unit) : null;
  const result = lookup.data;
  const ladder = result?.[state.ladder];
  // A code missing from the chosen year still gets a heading.
  const occupation = result?.occupation || { soc: state.soc, title: titleOf(state.soc) || t("Occupation not in the OFLC tables") };
  const releases = meta.data?.releases || [];
  const showPreview = isPreviewBaseline(releases[0]) && (!state.year || state.year === meta.data.current);
  const inputs = state.soc && state.place ? JSON.stringify(state) : null;
  useResultTracking(inputs, Boolean(meta.data?.current && result && !lookup.loading && wageText == null), () => {
    track('search', searchParams('wages', {
      jobTitle: titleOf(state.soc) || result.occupation?.title || state.soc,
      worksite: resolvedWorksite(result), salary: wageYearly,
    }, !result.missing && ladder?.yearly ? 1 : 0));
  }, 500);

  const intro = <header className="uscis-intro">
    <p className="section-kicker">{t("DOL prevailing wages · OFLC wage levels")}</p>
    <h1>{t("Which wage level is this salary?")}</h1>
    <p>{t("Look up the Level I–IV prevailing wages the Department of Labor publishes for every occupation and wage area, and see which level a salary meets. Since March 2026 the H-1B cap lottery gives each registration one to four entries by the wage level its offer meets, so the level now matters for the lottery as well as for H-1B and PERM filings. {0} · {1}.", <Link to="/h1b-lottery">{t("Past lottery results by year")}</Link>, <Link to="/h1b-lottery-odds">{t("FY2028 lottery odds estimator")}</Link>)}</p>
  </header>;

  if (!meta.data) return <article className="uscis-page wage-page">{intro}{meta.error ? <div className="search-state" role="alert"><p>{meta.error}</p>
    <button className="btn" type="button" onClick={meta.retry}><FiRefreshCw aria-hidden="true" /> {t("Try again")}</button></div> : <PageSkeleton label={t("Loading wage tables…")} controls={4} rows={6} />}</article>;
  if (!meta.data.current) return <article className="uscis-page wage-page">{intro}<div className="search-state"><h2>{t("Wage tables are being prepared")}</h2><p>{t("Please check back soon.")}</p></div></article>;

  return <article className="uscis-page wage-page">
    {intro}
    <form className="wage-form" aria-label={t("Wage level lookup")} onSubmit={event => { event.preventDefault(); }}>
      <Combobox id="wage-occupation" label={t("Occupation")} value={shownOccupation} placeholder={t("e.g. software developers or 15-1252")}
        onChange={setOccupationText} sections={occupationList} status={occupationText?.trim() ? t("No occupation matches. Try a shorter word or the SOC code.") : ''}
        browse current={state.soc} keyOf={item => item.soc}
        onSelect={item => { setOccupationText(null); update({ soc: item.soc }); }}
        render={item => <><strong>{item.title}</strong><span>{item.soc}</span></>} hint={t("Choose from the list, or type a title or SOC code.")} />
      <Combobox id="wage-place" label={t("Worksite")} value={shownPlace} placeholder={t("ZIP code, city or county")}
        onChange={setPlaceText} sections={placeList} status={t(places.status)} keyOf={item => item.id}
        onSelect={item => { setPlaceText(null); update({ place: item.id }); }}
        render={item => <><strong>{item.label}</strong><span>{item.detail}</span></>} hint={t("A ZIP code picks the wage area exactly.")} />
      <div className="wage-amount">
        <label htmlFor="wage-amount">{t("Salary")} <span className="wage-optional">{t("(optional)")}</span></label>
        <div className="wage-amount-row">
          <input id="wage-amount" className="search-input" inputMode="decimal" value={shownWage} placeholder={t("e.g. 150000")}
            onChange={event => setWageText(event.target.value)}
            onBlur={() => { if (wageText == null) return; const number = Number(wageText.replace(/[$,\s]/g, '')); setWageText(null); update({ wage: Number.isFinite(number) && number > 0 ? number : null }); }}
            onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
          <select aria-label={t("Pay period")} className="search-input" value={state.unit} onChange={event => update({ unit: event.target.value })}>
            {UNITS.map(unit => <option key={unit.value} value={unit.value}>{t(unit.label)}</option>)}
          </select>
        </div>
      </div>
      <label className="wage-year">{t("Wage year")}<select className="search-input" value={state.year} onChange={event => update({ year: event.target.value })}>
        <option value="">{t("Current ({0})", meta.data.current)}</option>
        {releases.map(release => <option key={release.id} value={release.label}>{t("{0} (from {1})", release.label, release.effectiveFrom)}</option>)}
      </select></label>
    </form>
    <div className="wage-examples"><span>{t("Try:")}</span>{EXAMPLES.map(example => <button key={example.label} type="button" className="filter-chip" onClick={() => applyExample(example)}>{t(example.label)}</button>)}</div>

    {!state.soc || !state.place ? <div className="wage-empty">
      <h2>{t("How it works")}</h2>
      <ol>
        <li>{t("Choose the occupation (SOC code) and the worksite. DOL groups places into about 530 wage areas.")}</li>
        <li>{t("LaborLens shows the four OFLC wage levels for that pair, from the table in effect for the year you choose.")}</li>
        <li>{t("Enter a salary to see which level it meets, how far it is from the next one, and how it compares in other areas.")}</li>
        {showPreview &&
          <li>{t("Compare current wages with the 2027 preview. DOL has not yet published the revised wage tables.")}</li>}
      </ol>
    </div> : lookup.error ? <div className="search-state" role="alert"><p>{lookup.error}</p><button className="btn" type="button" onClick={lookup.retry}><FiRefreshCw aria-hidden="true" /> {t("Try again")}</button></div>
      : !result ? <PageSkeleton label={t("Loading wage levels…")} rows={4} />
      : <div className="wage-result" aria-live="polite">
        <header className="wage-result-head">
          <div>
            <h2>{occupation.title} <span className="mono">{occupation.soc}</span></h2>
            <p>{t("{0} · OFLC wage year {1}, in effect {2} to {3}", result.area ? <>{result.area.name} <span className="mono">({result.area.code})</span></> : result.place.label, result.release.label, result.release.effectiveFrom, result.release.end)}</p>
          </div>
          {(result.edc || state.ladder === 'edc') && <Segmented label={t("Wage table")} value={state.ladder} onChange={value => update({ ladder: value })}
            options={[{ key: 'alc', label: t("All industries") }, { key: 'edc', label: 'ACWIA' }]} />}
        </header>
        {matchNotes(result, state.soc, t).length > 0 && <p className="uscis-note">{t("Note: {0}.", matchNotes(result, state.soc, t).join('; '))}</p>}
        {result.missing ? <div className="search-state"><p>{result.missing === 'area' ? t("This place is not in the wage table for that year.") : t("This occupation has no row in the wage table for that year. DOL may publish it under a broader code; try searching by its title.")}</p></div>
          : !ladder ? <p className="source-note">{state.ladder === 'edc' ? t("No ACWIA wages are published for this occupation and area.") : t("No wages are published for this occupation and area.")}</p>
          : !ladder.yearly ? <p className="source-note">{t(FLAG_NOTES[ladder.flag]) || t("DOL publishes no Level I–IV wages for this row.")}{ladder.meanYearly ? (" " + t("Average wage: {0} a year.", formatYearly(ladder.meanYearly))) : ''}</p>
          : <>
            <div className="wage-result-grid">
              {wageYearly ? <Verdict yearly={wageYearly} ladder={ladder} unit={state.unit} wage={state.wage} />
                : <div className="wage-verdict"><p className="wage-verdict-kicker">{t("Level I starts at")}</p><p className="wage-verdict-level">{formatYearly(ladder.yearly[0])}</p><p>{t("Enter a salary above to see which level it meets.")}</p></div>}
              <div className="wage-result-ladder">
                <WageLadder yearly={ladder.yearly} markers={wageYearly ? [{ label: t("Your wage"), value: wageYearly, tone: 'offer' }] : []} label={t("OFLC levels for {0}", occupation.title)} />
                <LevelTable ladder={ladder} highlight={wageYearly ? levelMet(wageYearly, ladder.yearly) : undefined} />
              </div>
            </div>
            {showPreview && !lookup.loading &&
              <WagePreview release={result.release} current={ladder.yearly} salary={wageYearly} state={state} />}
            {wageYearly && <LotteryOdds level={Math.max(1, levelMet(wageYearly, ladder.yearly))} subject="this wage" />}
            <ul className="wage-notes">
              {t(GEO_LEVELS[ladder.geoLevel]) && <li>{t(GEO_LEVELS[ladder.geoLevel])}.</li>}
              {ladder.flag && t(FLAG_NOTES[ladder.flag]) && <li>{t(FLAG_NOTES[ladder.flag])}</li>}
              {state.ladder === 'alc' && result.edc?.yearly && <li>{t("Colleges, universities, their affiliated nonprofits and research organizations (ACWIA employers) use a separate, usually lower table. Switch to ACWIA above.")}</li>}
              <li>{t("Yearly figures use 2,080 hours. Employers may also use a private survey or a union contract instead of these levels.")}</li>
            </ul>
          </>}
        {occupation.description && <details className="wage-description"><summary>{t("What {0} do", occupation.title.toLowerCase())}</summary><p>{occupation.description}</p></details>}
        <p className="wage-links">
          <Link to={`/map?program=h1b&occupation=${occupation.soc}&metric=median`}><FiMap aria-hidden="true" /> {t("Offered H-1B wages for this occupation on the map")}</Link>
        </p>
        <History rows={result.history} requested={state.soc} wageYearly={wageYearly} ladder={state.ladder} current={result.release.label} />
        <Elsewhere state={state} wageYearly={wageYearly} currentArea={result.area?.code} onPick={row => { setPlaceText(null); update({ place: `area:${row.code}` }); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />
      </div>}
    <p className="source-note wage-source">{t("Source: {0}, from the OEWS survey. LaborLens checks for new files weekly. This is not legal advice; a prevailing wage determination from DOL is the official answer for a job.", <a href="https://flag.dol.gov/wage-data/wage-data-downloads" target="_blank" rel="noreferrer">{t("DOL Office of Foreign Labor Certification wage data")}</a>)}</p>
  </article>;
}
