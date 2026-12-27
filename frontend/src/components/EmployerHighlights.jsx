import { Link } from 'react-router-dom';
import { useTranslation } from '../i18n/language.js';
import { employerHighlights, dollars } from '../utils/employerHighlights';
import { formatShare } from '../utils/processingTimes';

const number = value => Number(value || 0).toLocaleString('en-US');

// The profile's main figures in one place: recent filings, the typical offered
// salary and role, wage levels, PERM pay and decision time.
export default function EmployerHighlights({ profile }) {
  const t = useTranslation();
  const { activity, h1bPay, permPay, levels, permTiming } = employerHighlights(profile);
  const role = h1bPay?.titles?.[0];
  if (!activity?.total && !h1bPay && !permPay && !permTiming) return null;
  return <section className="employer-highlights" aria-labelledby="employer-highlights-title">
    <h2 id="employer-highlights-title">{t("{0} at a glance", profile.name)}</h2>
    <dl>
      {activity?.total > 0 && <div><dt>{t("Filings since {0}", activity.from)}</dt><dd><strong>{number(activity.total)}</strong>
        <small>{t("{0} H-1B · {1} PERM · {2} prevailing wage", number(activity.counts.h1b), number(activity.counts.perm), number(activity.counts.pwd))}</small></dd></div>}
      {h1bPay && <div><dt>{t("Median H-1B offered salary")}</dt><dd><strong>{dollars(h1bPay.median)}</strong>
        <small>{t("Middle half {0}–{1} · {2} annual wages since {3}", dollars(h1bPay.p25), dollars(h1bPay.p75), number(h1bPay.count), h1bPay.from)}</small></dd></div>}
      {role && <div><dt>{t("Most common H-1B role")}</dt><dd><strong>{dollars(role.median)}</strong>
        <small>{t("{0} · median of {1} filings", role.title, number(role.count))}</small></dd></div>}
      {levels && <div><dt>{t("H-1B filings at wage level III or IV")}</dt><dd><strong>{formatShare(levels.upper, 1, t)}</strong>
        <small>{t("Of {0} filings since {1} that report a level.", number(levels.known), levels.from)} <Link to="/h1b-lottery-odds">{t("How wage levels affect lottery odds")}</Link></small></dd></div>}
      {permPay && <div><dt>{t("Median PERM offered salary")}</dt><dd><strong>{dollars(permPay.median)}</strong>
        <small>{t("Green card jobs · {0} annual wages since {1}", number(permPay.count), permPay.from)}</small></dd></div>}
      {permTiming && <div><dt>{t("Median PERM decision time")}</dt><dd><strong>{t("{0} days", number(permTiming.days))}</strong>
        <small>{t("All employers: {0} days · {1} decisions, {2} to {3}", number(permTiming.national), number(permTiming.count), permTiming.from, permTiming.to)}</small></dd></div>}
    </dl>
    <p>{t("Wages are the lower end of each reported annual range from DOL disclosures: offers, not payroll. Hourly and other pay periods are left out rather than converted.")}</p>
  </section>;
}
