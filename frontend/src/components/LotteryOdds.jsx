import { useTranslation } from '../i18n/language.js';
import { useId } from 'react';
import { Link } from 'react-router-dom';
import { useJSON } from '../utils/useJSON';
import { formatRate, fyLabel } from '../utils/uscisPresentation';
import { LOTTERY_URL, splitYears, versusRandom } from '../utils/h1bLottery';
import { ROMAN } from '../utils/wageLevels';

const LEVELS = [1, 2, 3, 4];

// The estimated chance of selection in the wage-weighted H-1B lottery at each level,
// with this filing's level marked, and the actual selection rates USCIS has published.
export default function LotteryOdds({ level, subject = 'this filing' }) {
  const t = useTranslation();
  const titleId = useId();
  const { data } = useJSON(LOTTERY_URL, 'H-1B lottery results could not load.');
  const estimate = data?.weightedEstimate;
  const chance = estimate?.levels?.[level];
  if (!Number.isFinite(chance)) return null;
  const { latestOfficial, pending } = splitYears(data.years);
  const scale = Math.max(...LEVELS.map(item => estimate.levels[item] || 0), estimate.random) * 1.08;
  const weightedYear = pending?.method === 'weighted' ? pending : null;
  const fewer = weightedYear?.preliminary?.registrations && weightedYear.preliminary.registrations < estimate.registrations;
  return <div className="lottery-odds" role="group" aria-labelledby={titleId}>
    <h3 id={titleId}>{t("H-1B lottery odds")}</h3>
    <p>{t("As a cap registration at Level {0}, DHS estimates a {1} in the wage-weighted lottery, {2} the {3} every registration had under random selection.", ROMAN[level], <strong>{t("{0} chance of selection", formatRate(chance))}</strong>, versusRandom(chance, estimate.random, t), formatRate(estimate.random))}</p>
    <ul className="lottery-odds-bars" aria-label={t("DHS estimated chance of selection by wage level")}>
      {LEVELS.map(item => <li key={item} className={item === level ? 'is-current' : undefined} aria-current={item === level ? 'true' : undefined}>
        <span>{t("Level {0}", ROMAN[item])}</span>
        <span className="lottery-odds-track" aria-hidden="true">
          <i style={{ width: `${estimate.levels[item] / scale * 100}%` }} />
          <b style={{ left: `${estimate.random / scale * 100}%` }} />
        </span>
        <span className="lottery-odds-value">{formatRate(estimate.levels[item])}{item === level ? <em> {t(subject)}</em> : null}</span>
      </li>)}
    </ul>
    <p className="lottery-odds-key">{t("{0} {1} under random selection", <b aria-hidden="true" />, formatRate(estimate.random))}</p>
    <p className="wage-reported">
      {t("{0}USCIS has not published selection rates by wage level.{1} {2} · {3} · {4}", fewer ? (t("{0}, the first weighted lottery, drew about {1} registrations, fewer than the {2} DHS assumed, so actual chances were probably higher at every level.", fyLabel(weightedYear.fiscalYear), weightedYear.preliminary.registrations.toLocaleString('en-US'), estimate.registrations.toLocaleString('en-US')) + " ") : '', latestOfficial ? (" " + t("In {0}, the last year USCIS has counted, it selected {1} of eligible registrations.", fyLabel(latestOfficial.fiscalYear), formatRate(latestOfficial.selectionRate))) : '', <Link to="/h1b-lottery-odds">{t("Estimate next year’s odds")}</Link>, <Link to="/h1b-lottery">{t("H-1B lottery results by year")}</Link>, <a href={estimate.source.url} target="_blank" rel="noreferrer">{estimate.source.label}</a>)}
    </p>
  </div>;
}
