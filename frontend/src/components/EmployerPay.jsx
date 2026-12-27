import { useTranslation } from '../i18n/language.js';
import { programs } from '../utils/programs';
import { dollars, levelShares } from '../utils/employerHighlights';
import { formatShare } from '../utils/processingTimes';
import './Timing.css';

const number = value => Number(value || 0).toLocaleString('en-US');
const LEVELS = [1, 2, 3, 4];
const ROMAN = { 1: 'I', 2: 'II', 3: 'III', 4: 'IV' };

// One program's annual wages in recent years: the median and middle half for
// the most common job titles, and the mix of wage levels.
export default function EmployerPay({ program, summary }) {
  const t = useTranslation();
  const pay = summary?.pay, levels = levelShares(summary?.levels);
  if (!pay?.titles?.length && !levels) return null;
  const label = t(programs[program].wageLabel);
  return <section className="employer-pay" aria-labelledby={'employer-pay-' + program}>
    <h3 id={'employer-pay-' + program}>{t("Salaries by job title since {0}", pay?.from || levels.from)}</h3>
    {pay?.titles?.length > 0 && <>
      <p>{t("{0} per year, for job titles with at least five annual wages. Each figure is the lower end of the reported range; hourly and other pay periods are left out.", label)}</p>
      <div className="timing-scroll"><table className="timing-table employer-pay-table">
        <caption className="sr-only">{t("{0} by job title", label)}</caption>
        <thead><tr><th scope="col">{t("Job title")}</th><th scope="col">{t("Filings")}</th><th scope="col">{t("Median")}</th><th scope="col">{t("Middle half")}</th></tr></thead>
        <tbody>{pay.titles.map(row => <tr key={row.title}><th scope="row">{row.title}</th><td>{number(row.count)}</td><td>{dollars(row.median)}</td><td>{dollars(row.p25)} – {dollars(row.p75)}</td></tr>)}</tbody>
        <tfoot><tr><th scope="row">{t("All annual wages")}</th><td>{number(pay.count)}</td><td>{pay.median ? dollars(pay.median) : '—'}</td><td>{pay.median ? `${dollars(pay.p25)} – ${dollars(pay.p75)}` : '—'}</td></tr></tfoot>
      </table></div>
    </>}
    {levels && <div className="employer-levels">
      <h4>{t("Wage level mix")}</h4>
      <div className="employer-level-bar" aria-hidden="true">{LEVELS.map(level => levels.shares[level] > 0 && <i key={level} className={'is-level-' + level} style={{ '--share': levels.shares[level] }} />)}</div>
      <ul>{LEVELS.map(level => <li key={level}><span className={'employer-level-key is-level-' + level} aria-hidden="true" />{t("Level {0}", ROMAN[level])}<strong>{formatShare(levels.shares[level], 1, t)}</strong></li>)}</ul>
      <p>{t("Of {0} filings since {1} that report a prevailing wage level; {2} report none. Level I is entry level and Level IV fully competent for the occupation and area.", number(levels.known), levels.from, number(levels.unknown))}</p>
    </div>}
  </section>;
}
