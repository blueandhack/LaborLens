import { useTranslation } from '../i18n/language.js';
import { Link } from 'react-router-dom';
import { payPeriod } from '../utils/wage.js';
import { useJSON } from '../utils/useJSON';
import { FLAG_NOTES, GEO_LEVELS, LADDERS, LADDER_PHRASES, ROMAN, checkerPath, formatYearly, levelName, matchNotes } from '../utils/wageLevels';
import { LevelTable, WageLadder } from './WageLadder';
import LotteryOdds from './LotteryOdds';
import './WageLevels.css';

const REASONS = {
  'before-coverage': (date, t) => t('LaborLens has OFLC wage tables from July {0}; this case is older.', date.slice(0, 4)),
  'not-published': () => 'DOL has not yet published the wage table for this case’s date.',
  'no-occupation': () => 'This case reports no occupation code, so it cannot be placed on a wage table.',
  'no-occupation-row': () => 'This occupation and area have no row in the OFLC wage table for that year.',
  'no-area': () => 'The worksite could not be matched to an OFLC wage area.',
  'needs-town': () => 'In that year DOL listed New England by town, and this worksite’s town could not be matched.',
};

function basisText(basis, release, t) {
  if (basis?.kind === 'reported') return t('the {0} table named on the filing', release.label);
  if (basis?.field === 'linked PWD determination') return t('the table in effect when its PWD was determined ({0})', basis.date);
  return t('the table in effect on its {0} date ({1})', t(basis?.kind === 'determination' ? 'determination' : 'filing'), basis?.date);
}

// Where this case's wages sit on the OFLC Level I–IV wages for its occupation, area and year.
export default function WageContext({ id, program }) {
  const t = useTranslation();
  const { data } = useJSON(`/api/wages/case/${id}`, 'Wage levels could not load.');
  if (!data || data.reason === 'no-tables' || data.reason === 'no-case') return null;
  if (!data.available) {
    const reason = REASONS[data.reason];
    return reason ? <p className="source-note wage-context-note">{t("Wage levels: {0}", t(reason(data.coverage?.from || '2021', t)))}</p> : null;
  }
  const ladder = data[data.ladder] || data.alc || data.edc;
  const pw = data.prevailingWage, offer = data.offer;
  const notes = matchNotes(data, data.occupation.reported, t);
  const markers = [pw?.yearly && { label: t("Prevailing wage"), value: pw.yearly, tone: 'pw' }, offer?.yearly && { label: program === 'pwd' ? t("Wage") : t("Offer"), value: offer.yearly, tone: 'offer' }].filter(Boolean);
  const checker = checkerPath({ soc: data.occupation.soc, place: `area:${data.area.code}`, year: data.release.label, wage: offer?.yearly ? Math.round(offer.yearly) : pw?.yearly ? Math.round(pw.yearly) : null, ladder: data.ladder });
  return <section className="wage-context" aria-labelledby="wage-context-title">
    <div className="wage-context-head">
      <h2 id="wage-context-title">{t("Where this wage sits")}</h2>
      <Link to={checker} className="wage-context-link">{t("Open in the wage level checker")}</Link>
    </div>
    <p className="wage-context-meta">
      {data.occupation.title} <span className="mono">({data.occupation.soc})</span> · {data.area.name} <span className="mono">({data.area.code})</span> · OFLC {t(LADDER_PHRASES[data.ladder])}{t(", from")} {basisText(data.basis, data.release, t)}.
      {notes.length > 0 && (" " + t("Note: {0}.", notes.join('; ')))}
    </p>
    {ladder?.yearly ? <>
      <WageLadder yearly={ladder.yearly} markers={markers} label={t("OFLC levels for {0}", data.occupation.title)} />
      <div className="wage-context-body">
        <LevelTable ladder={ladder} highlight={pw?.match?.label === data.release.label && pw.match.ladder === data.ladder ? pw.match.level : undefined} />
        <ul className="wage-findings">
          {pw && <li>
            <strong>{t("Prevailing wage {0}/yr", formatYearly(pw.yearly))}</strong>{pw.unit && !/^y/i.test(pw.unit) ? (" " + t("(reported {0} per {1})", pw.value.toLocaleString('en-US'), payPeriod(pw.unit, t).toLowerCase())) : ''}{pw.fromLinkedPwd ? t(", from linked PWD {0}", pw.fromLinkedPwd) : ''}:{' '}
            {pw.match ? (pw.match.level === 'mean' ? t("equals the OFLC average wage (the H-2 program wage), not a Level I–IV wage.")
              : t("matches OFLC Level {0} exactly{1}{2}.", ROMAN[pw.match.level], pw.match.ladder !== data.ladder ? (" " + t("on the {0} table", t(LADDERS[pw.match.ladder]))) : '', pw.match.label !== data.release.label ? (" " + t("in the {0} table", pw.match.label)) : ''))
              : t("does not equal any OFLC level for this occupation and area{0}. It may come from a private survey, a collective bargaining agreement or a different area or year.", pw.source && !/oes|oews/i.test(pw.source) ? (" " + t("(source reported: {0})", pw.source)) : '')}
            {pw.reportedLevel && <span className="wage-reported"> {t("Reported level: {0}.", pw.reportedLevel)}</span>}
          </li>}
          {offer?.yearly != null && <li>
            {t("{0}{1} meets {2}{3}", <strong>{t("{0} {1}/yr", program === 'perm' ? t("Offered wage") : t("Offer"), formatYearly(offer.yearly))}</strong>, offer.to && offer.to !== offer.from ? (" " + t("(lower end of the range)")) : '', <strong>{t(levelName(offer.level))}</strong>, offer.next ? t(", {0} short of Level {1} ({2}).", formatYearly(offer.next.gap), ROMAN[offer.next.level], formatYearly(offer.next.yearly)) : offer.level === 4 ? t(", the highest level.") : '.')}
          </li>}
          {data.lotteryEntries != null && <li>{t("As an H-1B cap registration, this offer would count as Level {0}: {1} out of a possible 4 in the wage-weighted lottery used since March 2026{2}.", ROMAN[data.lotteryEntries], <strong>{data.lotteryEntries} {data.lotteryEntries === 1 ? t("entry") : t("entries")}</strong>, offer?.level === 0 ? (" " + t("(an offer below Level I is entered as Level I when another wage source supports it)")) : '')}<span className="wage-reported"> {t("This LCA is not itself a registration; USCIS uses the lowest level across all worksites.")}</span>
          </li>}
        </ul>
      </div>
      {program === 'h1b' && data.lotteryEntries != null && <LotteryOdds level={data.lotteryEntries} />}
    </> : <p className="source-note">{t(FLAG_NOTES[ladder?.flag]) || t("DOL publishes no Level I–IV wages for this row.")}</p>}
    <p className="source-note wage-context-source">
      {t("{0}{1}Source: {2}. Yearly figures use 2,080 hours, 52 weeks, 26 pay periods or 12 months.", t(GEO_LEVELS[ladder?.geoLevel]) ? `${t(GEO_LEVELS[ladder.geoLevel])}. ` : '', ladder?.flag && t(FLAG_NOTES[ladder.flag]) && ladder.yearly ? t(FLAG_NOTES[ladder.flag]) + ' ' : '', <a href={data.release.url} target="_blank" rel="noreferrer">{t("DOL OFLC wage data, {0}", data.release.label)}</a>)}</p>
  </section>;
}
