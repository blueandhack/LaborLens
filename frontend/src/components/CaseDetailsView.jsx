import { useTranslation } from '../i18n/language.js';
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { getJSON } from "../utils/api";
import {
  FiArrowLeft,
  FiExternalLink,
  FiMapPin,
  FiRefreshCw,
} from "react-icons/fi";
import { programs } from "../utils/programs";
import { StatusBadge } from "./CaseResults";
import WageContext from "./WageContext";
import CaseTiming from "./CaseTiming";
import { presentCase, formatCaseDate } from "../utils/casePresentation";
import { applyPageSEO, getCaseSEO, getPageSEO } from "../utils/seo.js";

const FIELD_LABELS = {
  CASE_NUMBER: "Case number",
  CASE_STATUS: "Case status",
  ORIGINAL_CERT_DATE: "Original certification date",
  EMP_BUSINESS_NAME: "Employer name",
  EMPLOYER_LEGAL_BUSINESS_NAME: "Employer legal name",
  EMP_CITY: "Employer city",
  EMP_STATE: "Employer state",
  JOB_OPP_PWD_NUMBER: "Related PWD case number",
  JOB_OPP_WAGE_FROM: "Offered wage from",
  JOB_OPP_WAGE_TO: "Offered wage to",
  JOB_OPP_WAGE_PER: "Offered wage pay period",
  PWD_WAGE_RATE: "Prevailing wage rate",
  PWD_UNIT_OF_PAY: "Prevailing wage pay period",
  PWD_SOC_CODE: "Occupation code (SOC)",
  PWD_SOC_TITLE: "Occupation title (SOC)",
};
const fieldLabel = (key, program) =>
  (program === "h1b" && key === "DECISION_DATE" ? "Last recorded action date"
    : program === "h1b" && key === "RECEIVED_DATE" ? "DOL received date" : FIELD_LABELS[key]) ||
  key
    .split("_")
    .map((word) =>
      ["PWD", "SOC", "OES", "NAICS", "H1B", "H2B", "FEIN", "ZIP"].includes(word)
        ? word
        : word.charAt(0) + word.slice(1).toLowerCase(),
    )
    .join(" ");
const visibleEntries = (record) =>
  Object.entries(record).filter(
    ([key, value]) =>
      !["_id", "__v", "score", "createdAt", "updatedAt", "_PROGRAM", "_DISCOVERY_VERSION", "EMPLOYER_PROFILE_SLUG"].includes(key) &&
      !key.startsWith("_DOL_") &&
      !key.endsWith("_LOWER") &&
      value != null &&
      value !== "",
  );
function Field({ entry: [key, value], raw = false, program }) {
  const t = useTranslation();
  const display =
    !raw &&
    key.includes("DATE") &&
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}T/.test(value)
      ? formatCaseDate(value, t)
      : typeof value === "object"
        ? JSON.stringify(value)
        : String(value);
  return (
    <div className="detail-item">
      <dt className="detail-key" title={key}>
        {t(fieldLabel(key, program))}
      </dt>
      <dd
        className={`detail-value${/CODE|NUMBER|NAICS/.test(key) ? " mono" : ""}`}
      >
        {display}
      </dd>
    </div>
  );
}

export default function CaseDetailsView() {
  const t = useTranslation();
  const { id } = useParams();
  const location = useLocation();
  const [response, setResponse] = useState({
    key: null,
    data: null,
    error: null,
  });
  const [retry, setRetry] = useState(0);
  const requestKey = `${id}-${retry}`;
  const heading = useRef(null);
  useEffect(() => {
    const controller = new AbortController();
    let current = true;
    getJSON(`/api/cases/${id}`, { signal: controller.signal })
      .then((data) => {
        if (current) setResponse({ key: requestKey, data, error: null });
      })
      .catch((error) => {
        if (current && !controller.signal.aborted)
          setResponse({
            key: requestKey,
            data: null,
            error: error.status === 404 ? "missing" : "failed",
          });
      });
    return () => {
      current = false;
      controller.abort();
    };
  }, [id, requestKey]);
  const item = response.key === requestKey ? response.data : null;
  const program = item?._PROGRAM || item?._DOL_SOURCE?.type ||
    (item?.EMPLOYER_NAME ? "h1b" : item?.EMP_BUSINESS_NAME ? "perm" : "pwd");
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [id]);
  useEffect(() => {
    applyPageSEO(item ? getCaseSEO(item, program) : { ...getPageSEO(`/cases/${id}`),
      title: response.error === 'missing' ? 'Case Not Found | LaborLens' : 'Case Disclosure | LaborLens',
      ...(response.error ? { robots: 'noindex, follow', canonical: null } : {}),
    });
    if (item) heading.current?.focus({ preventScroll: true });
  }, [item, program, id, response.error]);
  const perm = program !== "pwd";
  const from = location.state?.from;
  const back = typeof from === "string" && /^\/(?:\?.*|(?:perm|h1b)(?:\?.*)?|employers\/[a-z0-9-]+--[a-f0-9]{24})?$/.test(from)
    ? from : program === "pwd" ? "/" : `/${program}`;
  if (response.key !== requestKey)
    return (
      <div className="loading-overlay" role="status">
        <div className="spinner-large" />
        <h2>{t("Loading case details")}</h2>
      </div>
    );
  if (!item || response.error)
    return (
      <div className="search-state" role="alert">
        <h2>
          {response.error === "missing"
            ? t("Case not found")
            : t("Couldn’t load this case")}
        </h2>
        <p>
          {response.error === "missing"
            ? t("This case is not available in the database.")
            : t("The connection failed. You can retry or return to your search.")}
        </p>
        {response.error !== "missing" && (
          <button
            className="btn"
            onClick={() => setRetry((value) => value + 1)}
          >
            <FiRefreshCw aria-hidden="true" />{t("Try again")}</button>
        )}
        <Link className="btn btn-secondary" to={back}>
          <FiArrowLeft aria-hidden="true" />
          {back.startsWith("/employers/") ? t("Back to employer") : t("Back to results")}
        </Link>
      </div>
    );
  const data = presentCase(item, program, t);
  const entries = visibleEntries(item);
  const grouped = [
    {
      name: program === "h1b" ? t("Case history and dates") : t("Case and processing"),
      matches: (key) =>
        /^(CASE_|VISA_|RECEIVED_|DECISION_|DETERMINATION_|REDETERMINATION_|WITHDRAWAL_|CENTER_|ORIGINAL_)/.test(
          key,
        ),
    },
    { name: t("Employer"), matches: (key) => /^(EMPLOYER_|EMP_)/.test(key) },
    {
      name: t("Job, worksite, and wages"),
      matches: (key) =>
        /^(JOB_|PWD_|PW_|WORKSITE_|WAGE_|SOC_|ALT_|BLS_|H2B_)/.test(key),
    },
    {
      name: t("Agent and attorney"),
      matches: (key) => /^(AGENT_|ATTORNEY_)/.test(key),
    },
  ];
  const groups = [
    ...grouped.map((group) => ({
      ...group,
      entries: entries.filter(([key]) => group.matches(key)),
    })),
    {
      name: t("Other reported information"),
      entries: entries.filter(
        ([key]) => !grouped.some((group) => group.matches(key)),
      ),
    },
  ].filter((group) => group.entries.length);
  const issues = Object.entries({
    ...item._DOL_RAW_VALUES,
    ...item._DOL_CELL_ERRORS,
  });
  const variants = item._DOL_ALTERNATE_RECORDS || [];
  const source = item._DOL_SOURCE || item._DOL_SUPPLEMENT_SOURCE;
  return (
    <article className="case-details-page">
      <Link className="back-to-results" to={back}>
        <FiArrowLeft aria-hidden="true" />
        {back.startsWith("/employers/") ? t("Back to employer") : t("Back to results")}
      </Link>
      <header className="case-details-header">
        <div className="case-detail-meta">
          <span className="section-kicker">
            {t("{0} disclosure", programs[program].label)}</span>
          <span className="mono">{item.CASE_NUMBER}</span>
          <StatusBadge status={data.status} statusClass={data.statusClass} />
        </div>
        <h1 ref={heading} tabIndex={-1}>
          {data.employer}
        </h1>
        <p className="detail-job-title">{data.title}</p>
        {item.EMPLOYER_PROFILE_SLUG && <p className="selected-employer-link"><Link to={'/employers/' + item.EMPLOYER_PROFILE_SLUG}>{t("View this reported employer’s profile")}</Link></p>}
        <p className="detail-location">
          <FiMapPin aria-hidden="true" />
          {data.location}
          {item.VISA_CLASS && <span>{item.VISA_CLASS}</span>}
        </p>
      </header>
      {program === "h1b" && <p className="source-note">{t(programs.h1b.description)}</p>}
      <dl className="case-overview">
        <div>
          <dt>{t(programs[program].wageLabel)}</dt>
          <dd>{data.wage === "N/A" ? t("Not reported") : data.wage}</dd>
          {item.PWD_OES_WAGE_LEVEL && <span>{item.PWD_OES_WAGE_LEVEL}</span>}
        </div>
        <div>
          <dt>{t(programs[program].receivedLabel)}</dt>
          <dd>{formatCaseDate(item.RECEIVED_DATE, t)}</dd>
        </div>
        <div>
          <dt>{t(programs[program].dateLabel)}</dt>
          <dd>{formatCaseDate(data.eventDate, t)}</dd>
        </div>
        {program === "h1b" ? <div>
          <dt>{t("Original certification")}</dt>
          <dd>{data.originalCertificationDate ? formatCaseDate(data.originalCertificationDate, t) : t("Not separately reported")}</dd>
        </div> : <div>
          <dt>{t("Receipt to {0}", perm ? t("decision") : t("determination"))}</dt>
          <dd>{data.elapsed === null ? t("Not reported") : t(data.elapsed === 1 ? "{0} calendar day" : "{0} calendar days", data.elapsed.toLocaleString(t.locale))}</dd>
        </div>}
      </dl>
      {program === "h1b" && <p className="source-note">{t(programs.h1b.dateExplanation)}</p>}
      {source?.url && (
        <p className="source-note">{t("Source: {0}. Missing historical values have not been inferred.", <a href={source.url} target="_blank" rel="noreferrer">{t("DOL disclosure, FY{0}", source.fiscalYear)}
            <FiExternalLink aria-hidden="true" />
          </a>)}</p>
      )}
      {Object.entries(item._DOL_DERIVED_FIELDS || {}).map(([field, derived]) => <p className="source-note" key={field}>{t(fieldLabel(field, program))}: {derived.reason} <a href={derived.reference} target="_blank" rel="noreferrer">{t("DOL case-number specification")}</a></p>)}
      <CaseTiming program={program} item={item} elapsed={data.elapsed} />
      <WageContext id={String(item._id || id)} program={program} />
      {issues.length > 0 && (
        <details className="source-records source-warning">
          <summary>{t("Source value issues ({0})", issues.length)}</summary>
          <p>{t("These values could not be interpreted reliably. Their original contents are preserved below.")}</p>
          {Object.entries(item._DOL_CELL_RESOLUTIONS || {}).map(([field, resolution]) => <p key={field}>{t("Resolved {0}: {1} The original Excel error is retained below.", t(fieldLabel(field, program)), resolution.reason)}</p>)}
          <dl className="details-grid">
            {issues.map((entry) => (
              <Field raw program={program} key={entry[0]} entry={entry} />
            ))}
          </dl>
        </details>
      )}
      {program === "perm" && item.JOB_OPP_PWD_NUMBER && (
        <p className="source-note">
          <Link
            className="related-pwd-link"
            to={`/?caseNumber=${encodeURIComponent(item.JOB_OPP_PWD_NUMBER)}`}
          >{t("Find related PWD case {0}", item.JOB_OPP_PWD_NUMBER)}
          </Link>
        </p>
      )}
      <nav
        className="detail-section-nav"
        aria-label={t("Case information sections")}
      >
        {groups.map((group, index) => (
          <a key={group.name} href={`#case-section-${index}`}>
            {group.name}
          </a>
        ))}
      </nav>
      {groups.map((group, index) => (
        <section
          key={group.name}
          className="detail-section"
          id={`case-section-${index}`}
        >
          <h3>{group.name}</h3>
          <dl className="details-grid">
            {group.entries.map((entry) => (
              <Field program={program} key={entry[0]} entry={entry} />
            ))}
          </dl>
        </section>
      ))}
      {variants.length > 0 && (
        <details className="source-records">
          <summary>{t("Additional source records or worksites ({0})", variants.length)}</summary>
          <p>{t("The primary record uses the latest recorded event. Differing rows from the same disclosure are retained below.")}</p>
          {variants.map((variant) => (
            <dl className="details-grid alternate-record" key={variant.row}>
              {visibleEntries(variant.data).map((entry) => (
                <Field program={program} key={entry[0]} entry={entry} />
              ))}
            </dl>
          ))}
        </details>
      )}
    </article>
  );
}
