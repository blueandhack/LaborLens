import { FiArrowDown } from 'react-icons/fi';
import { PageSkeleton } from './Loading';
import { useTranslation } from '../i18n/language.js';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getJSON } from '../utils/api';
import { programs } from '../utils/programs';
import { payPeriod } from '../utils/wage.js';
import { presentCase } from '../utils/casePresentation';
import { applyPageSEO, getEmployerSEO } from '../utils/seo';
import NotFound from './NotFound';
import EmployerPlaces from './EmployerPlaces';
import EmployerUscis from './EmployerUscis';
import EmployerTiming from './EmployerTiming';
import EmployerHighlights from './EmployerHighlights';
import EmployerPay from './EmployerPay';
import './Employers.css';
import './MapView.css';

const number = value => Number(value || 0).toLocaleString('en-US');
const date = (value, t) => value ? new Date(value).toLocaleDateString(t.locale, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }) : t('Not yet available');
const money = value => Number(value).toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 0, maximumFractionDigits: 2 });
const caseURL = (program, employer, extra = {}) => (program === 'pwd' ? '/' : '/' + program) + '?' + new URLSearchParams({ ...(employer.groupId ? { employerGroup: employer.groupId, company: employer.name } : { employer: employer.key }), ...extra });
const location = (value, t) => [value.city, value.state].filter(Boolean).join(', ') || t('Not reported');

// Separate legal employers found related by the nightly identity build: one public
// system's FEIN, the same name, or the same leading name at one business ZIP code.
function RelatedEmployers({ related }) {
  const t = useTranslation();
  if (!related?.length) return null;
  const reason = item => item.basis === 'fein' ? t("Shares FEIN ending {0} (public system)", item.feinEnding)
    : item.basis === 'name' ? t("Same name, filed separately") : t("Same leading name, business ZIP code {0}", item.zip);
  const filings = item => Object.values(item.programs || {}).reduce((sum, info) => sum + (info?.count || 0), 0);
  return <section className="employer-related" aria-labelledby="employer-related-title">
    <h2 id="employer-related-title">{t("Related employers")}</h2>
    <p>{t("Each files under its own employer identification number (FEIN), so its cases are counted on its own profile, not here.")}</p>
    <ul>{related.map(item => <li key={item.id}><Link to={'/employers/' + item.slug}>{item.name}</Link><small>{[item.location, t("{0} imported cases", number(filings(item))), reason(item)].filter(Boolean).join(' · ')}</small></li>)}</ul>
    <p className="employer-related-note">{t("Matched from filing data, not a verified corporate relationship.")}</p>
  </section>;
}

function RankedNames({ title, rows, locations = false }) {
  const t = useTranslation();
  return <section className="employer-ranked"><h3>{title}</h3><ol>{rows.map((row, index) => <li key={index}><span>{locations ? location(row._id, t) : row._id || t("Not reported")}</span><strong>{number(row.count)}</strong></li>)}</ol><p>{t("Most common reported values · imported cases")}</p></section>;
}

function ProgramProfile({ employer, program, summary }) {
  const t = useTranslation();
  const config = programs[program];
  const timeline = summary.timeline || [], peak = Math.max(1, ...timeline.map(row => row.count));
  const missingDates = summary.totalCount - timeline.reduce((sum, row) => sum + row.count, 0);
  return <section className="employer-program" id={program} aria-labelledby={'employer-program-' + program}>
    <header className="employer-program-heading"><div><p className="section-kicker">{t(config.wageLabel)}</p><h2 id={'employer-program-' + program}>{t("{0} filing history", config.label)}</h2><p>{t("{0} imported {1} for {2}", <strong>{number(summary.totalCount)}</strong>, summary.totalCount === 1 ? t("case") : t("cases"), employer.groupId ? t("these combined filing names") : t("this reported name"))}</p></div><Link className="btn btn-secondary" to={caseURL(program, employer)}>{t("Browse {0} cases", config.label)}</Link></header>
    <div className="employer-program-grid">
      <section className="employer-history"><h3>{t("{0} by calendar year", t(config.dateLabel))}</h3><p>{program === 'h1b' ? t("The last action can be a later withdrawal. This does not measure initial certification or processing time.") : t("Years reflect recorded case dates, rather than the source file’s fiscal year.")}</p>
        {timeline.length ? <ol className="employer-year-chart" aria-label={t("{0} cases by calendar year", config.label)}>{timeline.map(row => <li key={row._id}><Link to={caseURL(program, employer, { [config.yearKey]: row._id })} aria-label={t("{0}: {1} {2} cases", row._id, number(row.count), config.label)}><span className="employer-year-count">{number(row.count)}</span><span className="employer-year-track" aria-hidden="true"><i style={{ '--share': row.count / peak }} /></span><strong>{row._id}</strong></Link></li>)}</ol> : <p>{t("No usable case dates were reported.")}</p>}
        <p className="employer-chart-note">{t("{0} cases without usable dates are excluded. Historical gaps can reflect missing disclosures; they do not establish that no applications existed.", number(missingDates))}</p>
      </section>
      <section className="employer-wages"><h3>{t("Reported wage ranges")}</h3><p>{t("{0}. Pay periods stay separate; hourly rates are never converted to annual salaries.", t(config.wageLabel))}</p>
        {summary.wages.length ? <dl>{summary.wages.map((row, index) => <div key={index}><dt>{row._id ? payPeriod(row._id, t) : t("Pay period not reported")}</dt><dd><strong>{money(row.minimum)}{row.maximum !== row.minimum && ` – ${money(row.maximum)}`}</strong><small>{t("{0} cases with reported numeric wages", number(row.count))}</small></dd></div>)}</dl> : <p>{t("No usable numeric wages were reported.")}</p>}
        <p>{t("These are the minimum and maximum reported values, not typical pay, total compensation, or verified payroll amounts.")}</p>
      </section>
    </div>
    <EmployerPay program={program} summary={summary} />
    <EmployerTiming program={program} processing={summary.processing} />
    <EmployerPlaces employer={employer} program={program} places={summary.places} />
    <div className="employer-breakdowns"><RankedNames title={t("Common job titles")} rows={summary.jobs} /><RankedNames title={t("Employer addresses")} rows={summary.employers} locations /><RankedNames title={t("Reported primary worksites")} rows={summary.worksites} locations /></div>
    <details className="employer-statuses"><summary>{t("Reported case statuses")}</summary><dl>{summary.statuses.map((row, index) => <div key={index}><dt>{t(row._id) || t("Not reported")}</dt><dd>{number(row.count)}</dd></div>)}</dl><p>{t("Statuses describe DOL applications. They do not establish USCIS visa or green card approvals.")}</p></details>
    <section className="employer-recent"><h3>{t("Recent {0} records", config.label)}</h3><ul>{summary.recent.map(record => { const item = presentCase(record, program, t); return <li key={String(record._id)}><Link to={'/cases/' + record._id} state={{ from: '/employers/' + employer.slug }}><span><strong>{item.title}</strong><small>{record.CASE_NUMBER} · {item.status}</small></span><span>{item.wage === 'N/A' ? t("Wage not reported") : item.wage}</span><span>{date(item.eventDate, t)}</span></Link></li>; })}</ul></section>
    <details className="employer-sources"><summary>{t("Original disclosure sources ({0}{1})", summary.sources.length, summary.sources.length === 12 ? '+' : '')}</summary>{summary.sources.length ? <ul>{summary.sources.map(row => <li key={row._id}><a href={row._id} target="_blank" rel="noreferrer">{row.filename || new URL(row._id).pathname.split('/').pop()}</a><span>{t("{0} canonical cases in this snapshot", number(row.count))}</span></li>)}</ul> : <p>{t("File provenance is unavailable for these older records. {0}", <a href="https://www.dol.gov/agencies/eta/foreign-labor/performance" target="_blank" rel="noreferrer">{t("View official DOL disclosure releases.")}</a>)}</p>}<p>{t("These sources describe the current canonical records. They do not establish complete coverage of every historical quarter.")}</p></details>
  </section>;
}

export default function EmployerProfile({ initialProfile }) {
  const t = useTranslation();
  const { slug } = useParams();
  const [attempt, setAttempt] = useState(0);
  const [response, setResponse] = useState(() => ({ slug: initialProfile?.slug, profile: initialProfile || null, error: null }));
  const profile = response.slug === slug ? response.profile : null;
  const error = response.slug === slug ? response.error : null;
  useEffect(() => {
    if (initialProfile?.slug === slug && initialProfile.ready && attempt === 0) return;
    const controller = new AbortController(); let timer, polls = 0;
    const load = () => getJSON('/api/employers/' + encodeURIComponent(slug), { signal: controller.signal, fresh: polls > 0 })
      .then(data => {
        if (controller.signal.aborted) return;
        setResponse({ slug, profile: data, error: null });
        if (!data.ready && polls++ < 20) timer = setTimeout(load, 2000);
      })
      .catch(failure => { if (!controller.signal.aborted) setResponse({ slug, profile: null, error: failure.status === 404 ? 'missing' : 'Employer information could not load. Please try again.' }); });
    load(); return () => { controller.abort(); clearTimeout(timer); };
  }, [slug, initialProfile, attempt]);
  useEffect(() => { if (profile) applyPageSEO(getEmployerSEO(profile)); }, [profile]);
  if (error === 'missing') return <NotFound />;
  if (!profile) return <section className="employers-page"><Link to="/employers">{t("← Employer directory")}</Link>{error ? <div className="search-state" role="alert"><h1>{t("Employer information unavailable")}</h1><p>{t(error)}</p><button className="btn" onClick={() => setAttempt(value => value + 1)}>{t("Try again")}</button></div> : <PageSkeleton label={t("Loading employer profile…")} controls={0} chart={false} />}</section>;
  return <article className="employer-profile">
    <nav aria-label={t("Breadcrumb")} className="employer-breadcrumb"><Link to="/employers">{t("Employers")}</Link><span aria-hidden="true">/</span><span>{profile.name}</span></nav>
    <header className="employer-profile-heading"><p className="section-kicker">{t("Reported employer · DOL disclosure history")}</p><h1>{profile.name}</h1><p>{profile.groupId ? t("Research this employer’s combined filing names across H-1B, PERM, and prevailing wage records.") : t("Research this reported name across H-1B, PERM, and prevailing wage records.")}</p><div className="employer-asof"><span>{t("Source: U.S. Department of Labor")}</span><span>{t("Snapshot: {0}", date(profile.snapshotAt || profile.updatedAt, t))}</span></div></header>
    <nav className="employer-program-nav" aria-label={t("Employer programs")}>
      {['h1b', 'perm', 'pwd'].map(program => {
        const count = profile.summaries[program]?.totalCount ?? profile.programs[program]?.count;
        return <a href={'#' + program} key={program}>
          <span>{programs[program].label}<FiArrowDown aria-hidden="true" /></span>
          <strong>{number(count)}</strong>
          <small>{count ? t("imported applications") : t("no imported matches")}</small>
        </a>;
      })}
      {profile.uscis && <a href="#uscis">
        <span>{t("USCIS decisions")}<FiArrowDown aria-hidden="true" /></span>
        <strong>{number(profile.uscis.years.reduce((sum, year) => sum + year.initialApprovals + year.continuingApprovals, 0))}</strong>
        <small>{t("Approvals")}</small>
      </a>}
    </nav>
    <EmployerHighlights profile={profile} />
    {profile.groupId ? <aside className="employer-verified-names">
      <strong>{t("Combined profile · {0} reported filing names{1}", profile.reportedNames.length, profile.grouping.kind === 'reviewed' ? (" " + t("· reviewed")) : '')}</strong>
      <details><summary>{t("Included names, counts, and matching evidence")}</summary>
        <p>{t("{0} Source names remain unchanged in every case.", profile.grouping.description)}</p>
        <ul className="employer-name-breakdown">{profile.reportedNames.map(member => <li key={member.id}><span className="employer-source-name">{member.name}<small>{member.location}</small></span><dl>{['h1b', 'perm', 'pwd'].map(program => <div key={program}><dt>{programs[program].label}</dt><dd>{member.programs[program]?.count ? <Link to={caseURL(program, member)} aria-label={t("{0} {1} cases filed as {2}", number(member.programs[program].count), programs[program].label, member.name)}>{number(member.programs[program].count)}</Link> : '0'}</dd></div>)}</dl></li>)}</ul>
        <p>{profile.grouping.reason}</p>{profile.grouping.evidence.length > 0 && <ul className="employer-group-evidence">{profile.grouping.evidence.map(item => <li key={item.url}>{item.url.startsWith('/') ? <Link to={item.url}>{item.title}</Link> : <a href={item.url} target="_blank" rel="noreferrer">{item.title}</a>}</li>)}</ul>}
        <p>{profile.grouping.policy}</p>
      </details>
    </aside> : <aside className="employer-identity-note"><strong>{t("Profile matches this reported name exactly.")}</strong><details><summary>{t("How names are grouped")}</summary><p>{t("Capitalization, punctuation, spacing, and abbreviated corporate words (Corp./Corporation, Inc./Incorporated) are ignored, and names that report the same employer FEIN, or the same USCIS petitioner tax ID and ZIP code (such as a former company name), are combined. No other variant of this name was found. Identical reported names can belong to different legal entities; compare the case addresses and source disclosures. {0}", <Link to="/employers">{t("Find another employer.")}</Link>)}</p></details></aside>}
    <RelatedEmployers related={profile.related} />
    {profile.similarNames?.length > 0 && <aside className="employer-similar"><h2>{t("Similar employer names, kept separate")}</h2><ul>{profile.similarNames.map(item => <li key={item.id}><Link to={'/employers/' + item.slug}>{item.name}</Link><small> {t("· {0} imported cases", number(Object.values(item.programs).reduce((sum, info) => sum + info.count, 0)))}</small></li>)}</ul><p>{t("These are separate employers with similar names, not verified affiliations.")}</p></aside>}
    {!profile.ready && <div className="inline-notice employer-summary-pending" role="status"><p>{t("Detailed summaries are being prepared. You can browse this employer’s cases now.")}</p><button className="text-button" type="button" onClick={() => setAttempt(value => value + 1)}>{t("Refresh summary")}</button></div>}
    {['h1b', 'uscis', 'perm', 'pwd'].map(program => program === 'uscis' ? <EmployerUscis key={program} uscis={profile.uscis} /> : profile.summaries[program] ? <ProgramProfile key={program} employer={profile} program={program} summary={profile.summaries[program]} /> : <section className="employer-program employer-program-empty" id={program} key={program}><h2>{t("{0} records", programs[program].label)}</h2><p>{profile.programs[program]?.count ? t("A detailed summary for this program is being prepared.") : t("No cases for these filing names are currently listed in the imported data. Coverage is expanding, and a related company with a different name may file separately.")}</p><Link to={caseURL(program, profile)}>{t("Search {0} cases for {1}", programs[program].label, profile.groupId ? t("these names") : t("this name"))}</Link></section>)}
    <footer className="employer-coverage-note"><strong>{t("What this profile establishes")}</strong><p>{t("The H-1B, PERM and prevailing wage sections are imported DOL applications, not worker counts, visa approvals, current vacancies, or sponsorship promises.{0} Wages retain their source pay periods. Historical coverage is expanding; an absent case or year is not proof that no filing existed. {1}", profile.uscis ? (" " + t("The USCIS section counts workers on H-1B petitions at USCIS’s first decision.")) : '', <Link to="/data">{t("Sources, coverage, and methodology.")}</Link>)}</p></footer>
  </article>;
}
