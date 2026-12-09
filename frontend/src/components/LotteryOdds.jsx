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
    <h3 id={titleId}>H-1B lottery odds</h3>
    <p>As a cap registration at Level {ROMAN[level]}, DHS estimates a <strong>{formatRate(chance)} chance of selection</strong> in the wage-weighted lottery, {versusRandom(chance, estimate.random)} the {formatRate(estimate.random)} every registration had under random selection.</p>
    <ul className="lottery-odds-bars" aria-label="DHS estimated chance of selection by wage level">
      {LEVELS.map(item => <li key={item} className={item === level ? 'is-current' : undefined} aria-current={item === level ? 'true' : undefined}>
        <span>Level {ROMAN[item]}</span>
        <span className="lottery-odds-track" aria-hidden="true">
          <i style={{ width: `${estimate.levels[item] / scale * 100}%` }} />
          <b style={{ left: `${estimate.random / scale * 100}%` }} />
        </span>
        <span className="lottery-odds-value">{formatRate(estimate.levels[item])}{item === level ? <em> {subject}</em> : null}</span>
      </li>)}
    </ul>
    <p className="lottery-odds-key"><b aria-hidden="true" /> {formatRate(estimate.random)} under random selection</p>
    <p className="wage-reported">
      {fewer ? `${fyLabel(weightedYear.fiscalYear)}, the first weighted lottery, drew about ${weightedYear.preliminary.registrations.toLocaleString('en-US')} registrations, fewer than the ${estimate.registrations.toLocaleString('en-US')} DHS assumed, so actual chances were probably higher at every level. ` : ''}
      USCIS has not published selection rates by wage level.{latestOfficial ? ` In ${fyLabel(latestOfficial.fiscalYear)}, the last year USCIS has counted, it selected ${formatRate(latestOfficial.selectionRate)} of eligible registrations.` : ''}{' '}
      <Link to="/h1b-lottery-odds">Estimate next year’s odds</Link> · <Link to="/h1b-lottery">H-1B lottery results by year</Link> · <a href={estimate.source.url} target="_blank" rel="noreferrer">{estimate.source.label}</a>
    </p>
  </div>;
}
