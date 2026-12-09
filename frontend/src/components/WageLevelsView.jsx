import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FiChevronDown, FiMap, FiRefreshCw } from 'react-icons/fi';
import { getJSON } from '../utils/api';
import { useJSON } from '../utils/useJSON';
import { PageSkeleton } from './Loading';
import { Segmented } from './Compare';
import { LevelTable, WageLadder } from './WageLadder';
import LotteryOdds from './LotteryOdds';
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

// A text box with a list of choices under it (the WAI-ARIA combobox pattern). With
// `browse`, the list opens on focus or with the arrow button even before typing, and
// `sections` can group the choices under headings.
function Combobox({ id, label, value, onChange, sections, onSelect, status, hint, placeholder, render, browse = false, current, keyOf }) {
  const listId = useId();
  const input = useRef(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const items = useMemo(() => sections.flatMap(section => section.items), [sections]);
  const visible = open && (browse || value.trim().length > 0) && (items.length > 0 || Boolean(status));
  const optionId = index => `${listId}-${index}`;
  const show = () => {
    setOpen(true);
    // Opening the full list starts at the current choice.
    const index = current ? items.findIndex(item => keyOf(item) === current) : -1;
    setActive(index);
  };
  useEffect(() => {
    if (visible && active >= 0) document.getElementById(optionId(active))?.scrollIntoView({ block: 'nearest' });
  });
  const choose = item => { onSelect(item); setOpen(false); setActive(-1); };
  // Each section's first option number, so every option has a stable position.
  const starts = sections.reduce((list, section, at) => [...list, at ? list[at - 1] + sections[at - 1].items.length : 0], []);
  const option = (item, position) => <li role="presentation" key={keyOf(item)}><button type="button" role="option" id={optionId(position)} tabIndex={-1}
    aria-selected={position === active} className={current && keyOf(item) === current ? 'is-current' : undefined}
    onMouseDown={event => event.preventDefault()} onClick={() => choose(item)}>{render(item)}</button></li>;
  return <div className={`employer-autocomplete wage-combobox${browse ? ' is-dropdown' : ''}`}>
    <label htmlFor={id}>{label}</label>
    <div className="wage-combobox-field">
      <input ref={input} id={id} className="search-input" value={value} placeholder={placeholder} autoComplete="off" maxLength={120} spellCheck={false}
        role="combobox" aria-autocomplete="list" aria-expanded={visible} aria-controls={listId}
        aria-activedescendant={visible && active >= 0 && items[active] ? optionId(active) : undefined}
        onFocus={event => { if (browse) event.target.select(); show(); }} onBlur={() => setOpen(false)}
        onClick={() => { if (!open) show(); }}
        onChange={event => { onChange(event.target.value); setActive(-1); setOpen(true); }}
        onKeyDown={event => {
          if (event.key === 'Escape') { setOpen(false); return; }
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (!open) { show(); return; }
            setActive(position => items.length ? (position + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length : -1);
          } else if (event.key === 'Enter' && visible && items.length) { event.preventDefault(); choose(items[Math.max(0, active)]); }
        }} />
      {browse && <button type="button" className="wage-combobox-toggle" tabIndex={-1} aria-label={visible ? `Close ${label.toLowerCase()} list` : `Show all ${label.toLowerCase()}s`}
        onMouseDown={event => event.preventDefault()} onClick={() => { if (visible) setOpen(false); else { input.current?.focus(); show(); } }}>
        <FiChevronDown aria-hidden="true" />
      </button>}
    </div>
    {hint && <small className="wage-field-hint">{hint}</small>}
    {visible && <div className="employer-suggestions">
      <ul id={listId} role="listbox" aria-label={label}>
        {sections.map((section, sectionIndex) => section.label
          ? <li role="group" key={section.label} aria-labelledby={`${listId}-g${sectionIndex}`}>
            <span className="wage-combobox-group" id={`${listId}-g${sectionIndex}`}>{section.label}</span>
            <ul role="presentation">{section.items.map((item, at) => option(item, starts[sectionIndex] + at))}</ul>
          </li>
          : section.items.map((item, at) => option(item, starts[sectionIndex] + at)))}
      </ul>
      {!items.length && status && <p role="status">{status}</p>}
    </div>}
  </div>;
}

// Place suggestions from the server: ZIP codes, wage areas and counties.
function usePlaces(query, enabled) {
  const [response, setResponse] = useState({ key: null, places: [], error: false });
  const text = query.trim();
  useEffect(() => {
    if (!enabled || text.length < 2) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => getJSON('/api/wages/places?q=' + encodeURIComponent(text), { signal: controller.signal })
      .then(places => setResponse({ key: text, places, error: false }))
      .catch(() => { if (!controller.signal.aborted) setResponse({ key: text, places: [], error: true }); }), 180);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [text, enabled]);
  if (text.length < 2) return { places: [], status: 'Type a ZIP code, city, metro area or county.' };
  if (response.key !== text) return { places: [], status: 'Finding places…' };
  return { places: response.places, status: response.error ? 'Places could not load. Please try again.' : 'No wage area matches. Try a five-digit ZIP code or a county name.' };
}

function Verdict({ yearly, ladder, unit, wage }) {
  const level = levelMet(yearly, ladder.yearly), next = nextLevel(yearly, ladder.yearly);
  return <div className={`wage-verdict level-${level}`} role="status">
    <p className="wage-verdict-kicker">{formatYearly(yearly)} a year{unit !== 'Year' ? ` (${wage.toLocaleString('en-US')} ${UNITS.find(item => item.value === unit).label})` : ''}</p>
    <p className="wage-verdict-level">{level === 0 ? 'Below Level I' : `Meets Level ${ROMAN[level]}`}</p>
    <p>{next ? `${formatYearly(next.gap)} short of Level ${ROMAN[next.level]} (${formatYearly(next.yearly)}).` : 'This is the highest OFLC level.'}</p>
    <p className="wage-verdict-lottery">{level === 0
      ? <>Below Level I, an H-1B or PERM filing needs another valid wage source, such as a private survey. With one, an H-1B cap registration would be entered as Level I: <strong>1 entry</strong> out of a possible 4 in the wage-weighted lottery.</>
      : <>As an H-1B cap registration at this wage, it would get <strong>{level} {level === 1 ? 'entry' : 'entries'}</strong> out of a possible 4 in the wage-weighted lottery.</>}</p>
  </div>;
}

function History({ rows, requested, wageYearly, ladder, current }) {
  if (!rows?.some(row => row.alc || row.edc)) return null;
  return <section className="wage-section" aria-labelledby="wage-history">
    <h2 id="wage-history">How these wages changed</h2>
    <p className="uscis-note">The same occupation and place in every OFLC wage year LaborLens has. Each year runs July 1 to June 30.{wageYearly ? ' The last column shows the level your wage meets in each year.' : ''}</p>
    <div className="uscis-table-scroll"><table className="uscis-employer-table wage-history-table">
      <thead><tr><th scope="col">Wage year</th><th scope="col">Level I</th><th scope="col">Level II</th><th scope="col">Level III</th><th scope="col">Level IV</th>{wageYearly && <th scope="col">Your wage</th>}</tr></thead>
      <tbody>{[...rows].reverse().map(row => {
        const values = row[ladder];
        const notes = [...matchNotes(row, requested), values?.geoLevel > 1 ? GEO_LEVELS[values.geoLevel].replace('Not enough local data: DOL used', 'uses') : null].filter(Boolean);
        return <tr key={row.label} className={row.label === current ? 'is-selected' : undefined}>
          <th scope="row">{row.label}{notes.length > 0 && <small>{notes.join('; ')}</small>}</th>
          {values?.yearly ? values.yearly.map((value, index) => <td key={index}>{formatYearly(value)}</td>)
            : <td colSpan={4} className="wage-missing">{row.missing === 'area' ? 'Place not in this year’s table' : row.missing === 'occupation' ? 'Occupation not in this year’s table' : FLAG_NOTES[values?.flag] || 'No levels published'}</td>}
          {wageYearly && <td>{values?.yearly ? levelName(levelMet(wageYearly, values.yearly)) : '—'}</td>}
        </tr>;
      })}</tbody>
    </table></div>
  </section>;
}

function Elsewhere({ state, wageYearly, currentArea, onPick }) {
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
    <h2 id="wage-elsewhere">{wageYearly ? `The same ${formatShort(wageYearly)} wage in other areas` : 'This occupation in other areas'}</h2>
    <p className="uscis-note">{data.occupation.title}, {LADDER_PHRASES[ladder]}, {data.release.label}. {wageYearly ? 'Areas where the wage reaches a higher level come first.' : 'Lowest Level I wage first.'}</p>
    {wageYearly && <ul className="wage-level-counts" aria-label="Areas by level reached">{counts.map(([level, count]) => <li key={level} className={`level-${level}`}><strong>{count.toLocaleString('en-US')}</strong> {levelName(level)}</li>)}</ul>}
    <div className="wage-compare-controls">
      <label className="wage-compare-search">Filter areas<input className="search-input" type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="e.g. Texas or Seattle" /></label>
      <label className="wage-check"><input type="checkbox" checked={metro} onChange={event => setMetro(event.target.checked)} /> Metro areas only</label>
    </div>
    <div className="uscis-table-scroll"><table className="uscis-employer-table wage-compare-table">
      <thead><tr><th scope="col">Wage area</th>{wageYearly && <th scope="col">Your wage</th>}<th scope="col">Level I</th><th scope="col">Level II</th><th scope="col">Level III</th><th scope="col">Level IV</th></tr></thead>
      <tbody>{shown.map(row => <tr key={row.code} className={row.code === currentArea ? 'is-selected' : undefined}>
        <th scope="row"><button type="button" className="compare-pick" onClick={() => onPick(row)}>{row.name}</button>{row.geoLevel > 1 && <small>{GEO_LEVELS[row.geoLevel].replace('Not enough local data: DOL used', 'Uses')}</small>}</th>
        {wageYearly && <td className={`wage-level-cell level-${row.level}`}>{levelName(row.level)}</td>}
        {row[ladder].map((value, index) => <td key={index}>{formatYearly(value)}</td>)}
      </tr>)}</tbody>
    </table></div>
    {!rows.length && <p className="uscis-empty">No areas match.</p>}
    {rows.length > COMPARE_PAGE && <button type="button" className="text-button" onClick={() => setAll(value => !value)}>{all ? 'Show fewer' : `Show all ${rows.length.toLocaleString('en-US')} areas`}</button>}
  </section>;
}

export default function WageLevelsView() {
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
  const occupationList = useMemo(() => occupationSections(occupations, occupationText), [occupations, occupationText]);
  const places = usePlaces(placeText || '', placeText != null);
  const placeList = useMemo(() => [{ label: null, items: places.places }], [places.places]);

  const update = changes => setParams(writeWageState({ ...state, ...changes }), { replace: true });
  const applyExample = example => { setOccupationText(null); setPlaceText(null); setWageText(null); update({ ...example.state, unit: 'Year', year: '', ladder: 'alc' }); };
  const wageYearly = state.wage ? toYearly(state.wage, state.unit) : null;
  const result = lookup.data;
  const ladder = result?.[state.ladder];
  // A code missing from the chosen year still gets a heading.
  const occupation = result?.occupation || { soc: state.soc, title: titleOf(state.soc) || 'Occupation not in the OFLC tables' };
  const releases = meta.data?.releases || [];

  const intro = <header className="uscis-intro">
    <p className="section-kicker">DOL prevailing wages · OFLC wage levels</p>
    <h1>Which wage level is this salary?</h1>
    <p>Look up the Level I–IV prevailing wages the Department of Labor publishes for every occupation and wage area, and see which level a salary meets.
      Since March 2026 the H-1B cap lottery gives each registration one to four entries by the wage level its offer meets, so the level now matters for the lottery as well as for H-1B and PERM filings. <Link to="/h1b-lottery">Past lottery results by year</Link>.</p>
  </header>;

  if (!meta.data) return <article className="uscis-page wage-page">{intro}{meta.error ? <div className="search-state" role="alert"><p>{meta.error}</p>
    <button className="btn" type="button" onClick={meta.retry}><FiRefreshCw aria-hidden="true" /> Try again</button></div> : <PageSkeleton label="Loading wage tables…" controls={4} rows={6} />}</article>;
  if (!meta.data.current) return <article className="uscis-page wage-page">{intro}<div className="search-state"><h2>Wage tables are being prepared</h2><p>Please check back soon.</p></div></article>;

  return <article className="uscis-page wage-page">
    {intro}
    <form className="wage-form" aria-label="Wage level lookup" onSubmit={event => { event.preventDefault(); }}>
      <Combobox id="wage-occupation" label="Occupation" value={shownOccupation} placeholder="e.g. software developers or 15-1252"
        onChange={setOccupationText} sections={occupationList} status={occupationText?.trim() ? 'No occupation matches. Try a shorter word or the SOC code.' : ''}
        browse current={state.soc} keyOf={item => item.soc}
        onSelect={item => { setOccupationText(null); update({ soc: item.soc }); }}
        render={item => <><strong>{item.title}</strong><span>{item.soc}</span></>} hint="Choose from the list, or type a title or SOC code." />
      <Combobox id="wage-place" label="Worksite" value={shownPlace} placeholder="ZIP code, city or county"
        onChange={setPlaceText} sections={placeList} status={places.status} keyOf={item => item.id}
        onSelect={item => { setPlaceText(null); update({ place: item.id }); }}
        render={item => <><strong>{item.label}</strong><span>{item.detail}</span></>} hint="A ZIP code picks the wage area exactly." />
      <div className="wage-amount">
        <label htmlFor="wage-amount">Salary <span className="wage-optional">(optional)</span></label>
        <div className="wage-amount-row">
          <input id="wage-amount" className="search-input" inputMode="decimal" value={shownWage} placeholder="e.g. 150000"
            onChange={event => setWageText(event.target.value)}
            onBlur={() => { if (wageText == null) return; const number = Number(wageText.replace(/[$,\s]/g, '')); setWageText(null); update({ wage: Number.isFinite(number) && number > 0 ? number : null }); }}
            onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
          <select aria-label="Pay period" className="search-input" value={state.unit} onChange={event => update({ unit: event.target.value })}>
            {UNITS.map(unit => <option key={unit.value} value={unit.value}>{unit.label}</option>)}
          </select>
        </div>
      </div>
      <label className="wage-year">Wage year<select className="search-input" value={state.year} onChange={event => update({ year: event.target.value })}>
        <option value="">Current ({meta.data.current})</option>
        {releases.map(release => <option key={release.id} value={release.label}>{release.label} (from {release.effectiveFrom})</option>)}
      </select></label>
    </form>
    <div className="wage-examples"><span>Try:</span>{EXAMPLES.map(example => <button key={example.label} type="button" className="filter-chip" onClick={() => applyExample(example)}>{example.label}</button>)}</div>

    {!state.soc || !state.place ? <div className="wage-empty">
      <h2>How it works</h2>
      <ol>
        <li>Choose the occupation (SOC code) and the worksite. DOL groups places into about 530 wage areas.</li>
        <li>LaborLens shows the four OFLC wage levels for that pair, from the table in effect for the year you choose.</li>
        <li>Enter a salary to see which level it meets, how far it is from the next one, and how it compares in other areas.</li>
      </ol>
    </div> : lookup.error ? <div className="search-state" role="alert"><p>{lookup.error}</p><button className="btn" type="button" onClick={lookup.retry}><FiRefreshCw aria-hidden="true" /> Try again</button></div>
      : !result ? <PageSkeleton label="Loading wage levels…" rows={4} />
      : <div className="wage-result" aria-live="polite">
        <header className="wage-result-head">
          <div>
            <h2>{occupation.title} <span className="mono">{occupation.soc}</span></h2>
            <p>{result.area ? <>{result.area.name} <span className="mono">({result.area.code})</span></> : result.place.label} · OFLC wage year {result.release.label}, in effect {result.release.effectiveFrom} to {result.release.end}</p>
          </div>
          {(result.edc || state.ladder === 'edc') && <Segmented label="Wage table" value={state.ladder} onChange={value => update({ ladder: value })}
            options={[{ key: 'alc', label: 'All industries' }, { key: 'edc', label: 'ACWIA' }]} />}
        </header>
        {matchNotes(result, state.soc).length > 0 && <p className="uscis-note">Note: {matchNotes(result, state.soc).join('; ')}.</p>}
        {result.missing ? <div className="search-state"><p>{result.missing === 'area' ? 'This place is not in the wage table for that year.' : 'This occupation has no row in the wage table for that year. DOL may publish it under a broader code; try searching by its title.'}</p></div>
          : !ladder ? <p className="source-note">{state.ladder === 'edc' ? 'No ACWIA wages are published for this occupation and area.' : 'No wages are published for this occupation and area.'}</p>
          : !ladder.yearly ? <p className="source-note">{FLAG_NOTES[ladder.flag] || 'DOL publishes no Level I–IV wages for this row.'}{ladder.meanYearly ? ` Average wage: ${formatYearly(ladder.meanYearly)} a year.` : ''}</p>
          : <>
            <div className="wage-result-grid">
              {wageYearly ? <Verdict yearly={wageYearly} ladder={ladder} unit={state.unit} wage={state.wage} />
                : <div className="wage-verdict"><p className="wage-verdict-kicker">Level I starts at</p><p className="wage-verdict-level">{formatYearly(ladder.yearly[0])}</p><p>Enter a salary above to see which level it meets.</p></div>}
              <div className="wage-result-ladder">
                <WageLadder yearly={ladder.yearly} markers={wageYearly ? [{ label: 'Your wage', value: wageYearly, tone: 'offer' }] : []} label={`OFLC levels for ${occupation.title}`} />
                <LevelTable ladder={ladder} highlight={wageYearly ? levelMet(wageYearly, ladder.yearly) : undefined} />
              </div>
            </div>
            {wageYearly && <LotteryOdds level={Math.max(1, levelMet(wageYearly, ladder.yearly))} subject="this wage" />}
            <ul className="wage-notes">
              {GEO_LEVELS[ladder.geoLevel] && <li>{GEO_LEVELS[ladder.geoLevel]}.</li>}
              {ladder.flag && FLAG_NOTES[ladder.flag] && <li>{FLAG_NOTES[ladder.flag]}</li>}
              {state.ladder === 'alc' && result.edc?.yearly && <li>Colleges, universities, their affiliated nonprofits and research organizations (ACWIA employers) use a separate, usually lower table. Switch to ACWIA above.</li>}
              <li>Yearly figures use 2,080 hours. Employers may also use a private survey or a union contract instead of these levels.</li>
            </ul>
          </>}
        {occupation.description && <details className="wage-description"><summary>What {occupation.title.toLowerCase()} do</summary><p>{occupation.description}</p></details>}
        <p className="wage-links">
          <Link to={`/map?program=h1b&occupation=${occupation.soc}&metric=median`}><FiMap aria-hidden="true" /> Offered H-1B wages for this occupation on the map</Link>
        </p>
        <History rows={result.history} requested={state.soc} wageYearly={wageYearly} ladder={state.ladder} current={result.release.label} />
        <Elsewhere state={state} wageYearly={wageYearly} currentArea={result.area?.code} onPick={row => { setPlaceText(null); update({ place: `area:${row.code}` }); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />
      </div>}
    <p className="source-note wage-source">Source: <a href="https://flag.dol.gov/wage-data/wage-data-downloads" target="_blank" rel="noreferrer">DOL Office of Foreign Labor Certification wage data</a>, from the OEWS survey.
      LaborLens checks for new files weekly. This is not legal advice; a prevailing wage determination from DOL is the official answer for a job.</p>
  </article>;
}
