import { useId } from 'react';
import { Link } from 'react-router-dom';
import { chanceOf, formatChance, writeOddsState } from '../utils/lotteryForecast';
import { formatYearly, levelMet, levelName, nextLevel, ROMAN } from '../utils/wageLevels';
import { estimateWageLevels, isPreviewBaseline } from '../utils/wagePreview';

const RULE = 'https://www.govinfo.gov/content/pkg/FR-2026-12-11/html/2026-25225.htm';

function SalaryComparison({ salary, current, projected, odds, advanced, state }) {
  const before = levelMet(salary, current);
  const after = levelMet(salary, projected);
  const next = nextLevel(salary, projected);
  const entries = level => level <= 1 ? '1 entry' : `${level} entries`;
  const chance = level => formatChance(chanceOf(odds, Math.max(1, level), advanced));
  return <div className="wage-verdict">
    <p className="wage-verdict-kicker">At {formatYearly(salary)} a year</p>
    <p className="wage-preview-level">{levelName(before)} now → {levelName(after)} estimated</p>
    {next && <p>About {formatYearly(next.gap)} more per year would reach the estimated Level {ROMAN[next.level]} threshold.</p>}
    {state.ladder !== 'edc' && <>
      <p className="wage-verdict-lottery">H-1B lottery weight for an eligible registration<br />
        <strong>{entries(before)} now → {entries(after)} estimated</strong></p>
      {(before === 0 || after === 0) && <p>Below Level I, the one-entry comparison assumes another valid wage source supports the offer.</p>}
      {odds ? <p>With the same applicant pool and degree, estimated selection odds go from <strong>{chance(before)}</strong> to <strong>{chance(after)}</strong>.</p>
        : <Link to={`/h1b-lottery-odds?${writeOddsState(state)}`}>Compare odds for your degree</Link>}
    </>}
  </div>;
}

export default function WagePreview({ release, current, salary, state, odds, advanced }) {
  const heading = useId();
  if (!isPreviewBaseline(release)) return null;
  const projected = estimateWageLevels(current);
  if (!projected) return null;
  const level = levelMet(salary, projected);
  return <section className="wage-section wage-preview" aria-labelledby={heading}>
    <h2 id={heading}>2027 wage preview</h2>
    <p className="uscis-note"><strong>DOL has not yet published the revised wage tables.</strong> The <a href={RULE} target="_blank" rel="noreferrer">final rule</a> is scheduled to take effect February 9, 2027. These LaborLens estimates are for planning only.</p>
    <div className="wage-result-grid">
      {salary ? <SalaryComparison salary={salary} current={current} projected={projected} state={state} odds={odds} advanced={advanced} />
        : <p className="uscis-note">Enter a salary above to compare the level it meets today with the estimated level under the new rule.</p>}
      <div className="wage-table-scroll">
        <table className="wage-level-table">
          <caption>Annual thresholds for {state.ladder === 'edc' ? 'ACWIA employers' : 'all industries'}</caption>
          <thead><tr><th scope="col">Level</th><th scope="col">Current</th><th scope="col">2027 estimate</th><th scope="col">Change</th></tr></thead>
          <tbody>{projected.map((value, index) => {
            const change = Math.round(value - current[index]);
            return <tr key={index} className={level === index + 1 ? 'is-highlight' : undefined}>
              <th scope="row">Level {ROMAN[index + 1]}</th>
              <td>{formatYearly(current[index])}</td><td>{formatYearly(value)}</td>
              <td>{change > 0 ? '+' : ''}{formatYearly(change)}</td>
            </tr>;
          })}</tbody>
        </table>
      </div>
    </div>
    <details className="wage-description">
      <summary>How LaborLens estimates the new thresholds</summary>
      <p>We use the July 2026 Level I and IV wages for this occupation, wage area and employer type to estimate the wage distribution. We assume wages follow a lognormal curve and treat those two wages as the averages of the bottom third and upper two-thirds of earners.</p>
      <p>We estimate the 34th and 88th percentiles for Levels I and IV, then divide the dollar gap into thirds for Levels II and III. We round to the nearest $100. The actual distribution and DOL’s treatment of very high wages can change the results, especially near a cutoff.</p>
    </details>
  </section>;
}
