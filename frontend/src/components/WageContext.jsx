import { Link } from 'react-router-dom';
import { useJSON } from '../utils/useJSON';
import { FLAG_NOTES, GEO_LEVELS, LADDERS, LADDER_PHRASES, ROMAN, checkerPath, formatYearly, levelName, matchNotes } from '../utils/wageLevels';
import { LevelTable, WageLadder } from './WageLadder';
import LotteryOdds from './LotteryOdds';
import './WageLevels.css';

const REASONS = {
  'before-coverage': date => `LaborLens has OFLC wage tables from July ${date.slice(0, 4)}; this case is older.`,
  'not-published': () => 'DOL has not yet published the wage table for this case’s date.',
  'no-occupation': () => 'This case reports no occupation code, so it cannot be placed on a wage table.',
  'no-occupation-row': () => 'This occupation and area have no row in the OFLC wage table for that year.',
  'no-area': () => 'The worksite could not be matched to an OFLC wage area.',
  'needs-town': () => 'In that year DOL listed New England by town, and this worksite’s town could not be matched.',
};

function basisText(basis, release) {
  if (basis?.kind === 'reported') return `the ${release.label} table named on the filing`;
  if (basis?.field === 'linked PWD determination') return `the table in effect when its PWD was determined (${basis.date})`;
  return `the table in effect on its ${basis?.kind === 'determination' ? 'determination' : 'filing'} date (${basis?.date})`;
}

// Where this case's wages sit on the OFLC Level I–IV wages for its occupation, area and year.
export default function WageContext({ id, program }) {
  const { data } = useJSON(`/api/wages/case/${id}`, 'Wage levels could not load.');
  if (!data || data.reason === 'no-tables' || data.reason === 'no-case') return null;
  if (!data.available) {
    const reason = REASONS[data.reason];
    return reason ? <p className="source-note wage-context-note">Wage levels: {reason(data.coverage?.from || '2021')}</p> : null;
  }
  const ladder = data[data.ladder] || data.alc || data.edc;
  const pw = data.prevailingWage, offer = data.offer;
  const notes = matchNotes(data, data.occupation.reported);
  const markers = [pw?.yearly && { label: 'Prevailing wage', value: pw.yearly, tone: 'pw' }, offer?.yearly && { label: program === 'pwd' ? 'Wage' : 'Offer', value: offer.yearly, tone: 'offer' }].filter(Boolean);
  const checker = checkerPath({ soc: data.occupation.soc, place: `area:${data.area.code}`, year: data.release.label, wage: offer?.yearly ? Math.round(offer.yearly) : pw?.yearly ? Math.round(pw.yearly) : null, ladder: data.ladder });
  return <section className="wage-context" aria-labelledby="wage-context-title">
    <div className="wage-context-head">
      <h2 id="wage-context-title">Where this wage sits</h2>
      <Link to={checker} className="wage-context-link">Open in the wage level checker</Link>
    </div>
    <p className="wage-context-meta">
      {data.occupation.title} <span className="mono">({data.occupation.soc})</span> · {data.area.name} <span className="mono">({data.area.code})</span> · OFLC {LADDER_PHRASES[data.ladder]}, from {basisText(data.basis, data.release)}.
      {notes.length > 0 && ` Note: ${notes.join('; ')}.`}
    </p>
    {ladder?.yearly ? <>
      <WageLadder yearly={ladder.yearly} markers={markers} label={`OFLC levels for ${data.occupation.title}`} />
      <div className="wage-context-body">
        <LevelTable ladder={ladder} highlight={pw?.match?.label === data.release.label && pw.match.ladder === data.ladder ? pw.match.level : undefined} />
        <ul className="wage-findings">
          {pw && <li>
            <strong>Prevailing wage {formatYearly(pw.yearly)}/yr</strong>{pw.unit && !/^y/i.test(pw.unit) ? ` (reported ${pw.value.toLocaleString('en-US')} per ${pw.unit.toLowerCase()})` : ''}{pw.fromLinkedPwd ? `, from linked PWD ${pw.fromLinkedPwd}` : ''}:{' '}
            {pw.match ? (pw.match.level === 'mean' ? `equals the OFLC average wage (the H-2 program wage), not a Level I–IV wage.`
              : `matches OFLC Level ${ROMAN[pw.match.level]} exactly${pw.match.ladder !== data.ladder ? ` on the ${LADDERS[pw.match.ladder]} table` : ''}${pw.match.label !== data.release.label ? ` in the ${pw.match.label} table` : ''}.`)
              : `does not equal any OFLC level for this occupation and area${pw.source && !/oes|oews/i.test(pw.source) ? ` (source reported: ${pw.source})` : ''}. It may come from a private survey, a collective bargaining agreement or a different area or year.`}
            {pw.reportedLevel && <span className="wage-reported"> Reported level: {pw.reportedLevel}.</span>}
          </li>}
          {offer?.yearly != null && <li>
            <strong>{program === 'perm' ? 'Offered wage' : 'Offer'} {formatYearly(offer.yearly)}/yr</strong>{offer.to && offer.to !== offer.from ? ' (lower end of the range)' : ''} meets <strong>{levelName(offer.level)}</strong>
            {offer.next ? `, ${formatYearly(offer.next.gap)} short of Level ${ROMAN[offer.next.level]} (${formatYearly(offer.next.yearly)}).` : offer.level === 4 ? ', the highest level.' : '.'}
          </li>}
          {data.lotteryEntries != null && <li>
            As an H-1B cap registration, this offer would count as Level {ROMAN[data.lotteryEntries]}: <strong>{data.lotteryEntries} {data.lotteryEntries === 1 ? 'entry' : 'entries'}</strong> out of a possible 4 in the wage-weighted lottery used since March 2026{offer?.level === 0 ? ' (an offer below Level I is entered as Level I when another wage source supports it)' : ''}.
            <span className="wage-reported"> This LCA is not itself a registration; USCIS uses the lowest level across all worksites.</span>
          </li>}
        </ul>
      </div>
      {program === 'h1b' && data.lotteryEntries != null && <LotteryOdds level={data.lotteryEntries} />}
    </> : <p className="source-note">{FLAG_NOTES[ladder?.flag] || 'DOL publishes no Level I–IV wages for this row.'}</p>}
    <p className="source-note wage-context-source">
      {GEO_LEVELS[ladder?.geoLevel] ? `${GEO_LEVELS[ladder.geoLevel]}. ` : ''}{ladder?.flag && FLAG_NOTES[ladder.flag] && ladder.yearly ? FLAG_NOTES[ladder.flag] + ' ' : ''}
      Source: <a href={data.release.url} target="_blank" rel="noreferrer">DOL OFLC wage data, {data.release.label}</a>. Yearly figures use 2,080 hours, 52 weeks, 26 pay periods or 12 months.
    </p>
  </section>;
}
