import { useTranslation } from '../i18n/language.js';
import { useId } from 'react';
import { Link } from 'react-router-dom';
import { chanceOf, formatChance, writeOddsState } from '../utils/lotteryForecast';
import { formatYearly, levelMet, levelName, nextLevel, ROMAN } from '../utils/wageLevels';
import { estimateWageLevels, isPreviewBaseline } from '../utils/wagePreview';

const RULE = 'https://www.govinfo.gov/content/pkg/FR-2026-12-11/html/2026-25225.htm';

function SalaryComparison({ salary, current, projected, odds, advanced, state }) {
  const t = useTranslation();
  const before = levelMet(salary, current);
  const after = levelMet(salary, projected);
  const next = nextLevel(salary, projected);
  const entries = level => level <= 1 ? t("1 entry") : t("{0} entries", level);
  const chance = level => t(formatChance(chanceOf(odds, Math.max(1, level), advanced)));
  return <div className="wage-verdict">
    <p className="wage-verdict-kicker">{t("At {0} a year", formatYearly(salary))}</p>
    <p className="wage-preview-level">{t("{0} now → {1} estimated", t(levelName(before)), t(levelName(after)))}</p>
    {next && <p>{t("About {0} more per year would reach the estimated Level {1} threshold.", formatYearly(next.gap), ROMAN[next.level])}</p>}
    {state.ladder !== 'edc' && <>
      <p className="wage-verdict-lottery">{t("H-1B lottery weight for an eligible registration")}<br />
        <strong>{t("{0} now → {1} estimated", entries(before), entries(after))}</strong></p>
      {(before === 0 || after === 0) && <p>{t("Below Level I, the one-entry comparison assumes another valid wage source supports the offer.")}</p>}
      {odds ? <p>{t("With the same applicant pool and degree, estimated selection odds go from {0} to {1}.", <strong>{chance(before)}</strong>, <strong>{chance(after)}</strong>)}</p>
        : <Link to={`/h1b-lottery-odds?${writeOddsState(state)}`}>{t("Compare odds for your degree")}</Link>}
    </>}
  </div>;
}

export default function WagePreview({ release, current, salary, state, odds, advanced }) {
  const t = useTranslation();
  const heading = useId();
  if (!isPreviewBaseline(release)) return null;
  const projected = estimateWageLevels(current);
  if (!projected) return null;
  const level = levelMet(salary, projected);
  return <section className="wage-section wage-preview" aria-labelledby={heading}>
    <h2 id={heading}>{t("2027 wage preview")}</h2>
    <p className="uscis-note">{t("{0} The {1} is scheduled to take effect February 9, 2027. These LaborLens estimates are for planning only.", <strong>{t("DOL has not yet published the revised wage tables.")}</strong>, <a href={RULE} target="_blank" rel="noreferrer">{t("final rule")}</a>)}</p>
    <div className="wage-result-grid">
      {salary ? <SalaryComparison salary={salary} current={current} projected={projected} state={state} odds={odds} advanced={advanced} />
        : <p className="uscis-note">{t("Enter a salary above to compare the level it meets today with the estimated level under the new rule.")}</p>}
      <div className="wage-table-scroll">
        <table className="wage-level-table">
          <caption>{t("Annual thresholds for {0}", state.ladder === 'edc' ? t("ACWIA employers") : t("all industries"))}</caption>
          <thead><tr><th scope="col">{t("Level")}</th><th scope="col">{t("Current")}</th><th scope="col">{t("2027 estimate")}</th><th scope="col">{t("Change")}</th></tr></thead>
          <tbody>{projected.map((value, index) => {
            const change = Math.round(value - current[index]);
            return <tr key={index} className={level === index + 1 ? 'is-highlight' : undefined}>
              <th scope="row">{t("Level {0}", ROMAN[index + 1])}</th>
              <td>{formatYearly(current[index])}</td><td>{formatYearly(value)}</td>
              <td>{change > 0 ? '+' : ''}{formatYearly(change)}</td>
            </tr>;
          })}</tbody>
        </table>
      </div>
    </div>
    <details className="wage-description">
      <summary>{t("How LaborLens estimates the new thresholds")}</summary>
      <p>{t("We use the July 2026 Level I and IV wages for this occupation, wage area and employer type to estimate the wage distribution. We assume wages follow a lognormal curve and treat those two wages as the averages of the bottom third and upper two-thirds of earners.")}</p>
      <p>{t("We estimate the 34th and 88th percentiles for Levels I and IV, then divide the dollar gap into thirds for Levels II and III. We round to the nearest $100. The actual distribution and DOL’s treatment of very high wages can change the results, especially near a cutoff.")}</p>
    </details>
  </section>;
}
