import { useTranslation } from '../i18n/language.js';
import { Link, useLocation } from "react-router-dom";
import { FiArrowUpRight, FiMapPin, FiArrowDown, FiArrowUp, FiChevronDown } from "react-icons/fi";
import { nextCaseSort } from "../utils/sorting";
import { programs } from "../utils/programs";
import { presentCase, formatCaseDate, certificationDate } from "../utils/casePresentation";

export function StatusBadge({ status, statusClass }) {
  return (
    <span className={`status-badge status-badge-${statusClass}`}>{status}</span>
  );
}

function DateHeading({ field, label, sort, onSort }) {
  const t = useTranslation();
  const active = sort.startsWith(field + "_");
  const ascending = sort.endsWith("_asc");
  const next = nextCaseSort(sort, field);
  const Icon = !active ? FiChevronDown : ascending ? FiArrowUp : FiArrowDown;
  return (
    <th scope="col" aria-sort={active ? (ascending ? "ascending" : "descending") : undefined}>
      <button className="date-sort" type="button" onClick={() => onSort(next)}
        title={t(label) + " " + t(next.endsWith("_asc") ? "· oldest first" : "· newest first")}>
        {t(label)}&nbsp;<Icon aria-hidden="true" />
      </button>
    </th>
  );
}

export default function CaseResults({ records, program, view, sort = "event_desc", sortLabel, onSort }) {
  const t = useTranslation();
  const location = useLocation();
  const from = location.pathname + location.search;
  const perm = program !== "pwd";
  const certificationSort = sort.startsWith("certification_");
  const dateLabel = certificationSort ? "Certification date" : programs[program].dateLabel;
  const displayedDate = (record, data) => certificationSort ? certificationDate(record) : data.eventDate;
  const wageLabel = programs[program].wageLabel;
  const columnLabel = program === "pwd" ? "Determined" : program === "perm" ? "Decided" : dateLabel;
  if (view === "table")
    return (
      <div className="table-result-frame">
        <p className="table-scroll-note">{t("Scroll within the table to see all columns. Employer and case numbers stay visible.")}</p>
        <div
          className="table-scroll"
          role="region"
          aria-label={t("{0} results, scrollable table", programs[program].label)}
          tabIndex={0}
        >
          <table className="case-table">
            <caption className="sr-only">
              {t("{0} cases, {1}. Open a case for its complete disclosure.", programs[program].label, sortLabel || t("newest {0} first", t(programs[program].events)))}</caption>
            <colgroup>
              <col className="col-employer" />
              <col className="col-job" />
              <col className="col-location" />
              <col className="col-wage" />
              <col className="col-status" />
              <col className="col-date" />
              <col className="col-date" />
            </colgroup>
            <thead>
              <tr>
                <th scope="col">{t("Employer / case")}</th>
                <th scope="col">{t("Job / occupation")}</th>
                <th scope="col">{t("Employer location")}</th>
                <th scope="col">{t(wageLabel)}</th>
                <th scope="col">{t("Case status")}</th>
                <DateHeading field="received" label={programs[program].receivedLabel} sort={sort} onSort={onSort} />
                <DateHeading field={certificationSort ? "certification" : "event"} label={columnLabel} sort={sort} onSort={onSort} />
              </tr>
            </thead>
            <tbody>
              {records.map((record) => {
                const data = presentCase(record, program, t);
                return (
                  <tr key={record._id}>
                    <th scope="row">
                      {record.EMPLOYER_PROFILE_SLUG ? (
                        <Link className="result-employer employer-profile-link" to={'/employers/' + record.EMPLOYER_PROFILE_SLUG}
                          title={t("Employer profile")}>
                          <span className="sr-only">{t("Employer profile")} </span>
                          {data.employer}
                        </Link>
                      ) : <span className="result-employer">{data.employer}</span>}
                      <Link
                        className="result-case-link"
                        to={`/cases/${record._id}`}
                        state={{ from }}
                        aria-label={t("View {0} case {1}: {2}, {3}, {4}", programs[program].label, record.CASE_NUMBER, data.employer, data.title, data.status)}
                      >
                        <span className="result-case-number mono">
                          {record.CASE_NUMBER || t("View case")}{" "}
                          <FiArrowUpRight aria-hidden="true" />
                        </span>
                      </Link>
                    </th>
                    <td>
                      <span className="result-job">{data.title}</span>
                      {record.PWD_SOC_CODE && (
                        <span
                          className="cell-secondary"
                          title={record.PWD_SOC_TITLE}
                        >
                          SOC {record.PWD_SOC_CODE}
                          {record.PWD_SOC_TITLE && ` · ${record.PWD_SOC_TITLE}`}
                        </span>
                      )}
                    </td>
                    <td>
                      <span>{data.location}</span>
                      {program === "h1b" && (record.WORKSITE_CITY || record.WORKSITE_STATE) && <span className="cell-secondary">{t("Worksite: {0}", [record.WORKSITE_CITY, record.WORKSITE_STATE].filter(Boolean).join(", "))}</span>}
                      {record.VISA_CLASS && (
                        <span className="cell-secondary">
                          {record.VISA_CLASS}
                        </span>
                      )}
                    </td>
                    <td>
                      <span className="result-wage">
                        {data.wage === "N/A" ? t("Not reported") : data.wage}
                      </span>
                      {record.PWD_OES_WAGE_LEVEL && (
                        <span className="cell-secondary">
                          {record.PWD_OES_WAGE_LEVEL}
                        </span>
                      )}
                      {program === "perm" && record.JOB_OPP_PWD_NUMBER && (
                        <Link
                          className="cell-secondary related-pwd-link"
                          to={`/?caseNumber=${encodeURIComponent(record.JOB_OPP_PWD_NUMBER)}`}
                        >{t("Find PWD {0}", record.JOB_OPP_PWD_NUMBER)}
                        </Link>
                      )}
                    </td>
                    <td>
                      <StatusBadge
                        status={data.status}
                        statusClass={data.statusClass}
                      />
                    </td>
                    <td className="date-cell">
                      {formatCaseDate(record.RECEIVED_DATE, t)}
                    </td>
                    <td className="date-cell">
                      {formatCaseDate(displayedDate(record, data), t)}
                      {certificationSort && record.DECISION_DATE && record.DECISION_DATE !== certificationDate(record) && <span className="cell-secondary">{t("Last action {0}", formatCaseDate(record.DECISION_DATE, t))}</span>}
                      {!certificationSort && data.originalCertificationDate && <span className="cell-secondary">{t("Originally certified {0}", formatCaseDate(data.originalCertificationDate, t))}</span>}
                      {data.elapsed !== null && (
                        <span className="cell-secondary">
                          {t(data.elapsed === 1 ? "{0} day after receipt" : "{0} days after receipt", data.elapsed.toLocaleString(t.locale))}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );
  return (
    <div className="results-grid">
      {records.map((record) => {
        const data = presentCase(record, program, t);
        return (
          <article className={`case-card status-${data.statusClass}`} key={record._id}>
            <div className="card-status-row">
              <StatusBadge
                status={data.status}
                statusClass={data.statusClass}
              />
              {record.VISA_CLASS && (
                <span className="visa-tag">{record.VISA_CLASS}</span>
              )}
            </div>
            <h3 className="company-name">{data.employer}</h3>
            <p className="card-job-title">{data.title}</p>
            <p className="card-location">
              <FiMapPin aria-hidden="true" />
              {data.location}
            </p>
            {program === "h1b" && (record.WORKSITE_CITY || record.WORKSITE_STATE) && (
              <p className="card-location">{t("Worksite: {0}", [record.WORKSITE_CITY, record.WORKSITE_STATE].filter(Boolean).join(", "))}</p>
            )}
            <div className="card-wage">
              <span className="info-label">{t(wageLabel)}</span>
              <strong>
                {data.wage === "N/A" ? t("Not reported") : data.wage}
              </strong>
              {record.PWD_OES_WAGE_LEVEL && (
                <span className="cell-secondary">
                  {record.PWD_OES_WAGE_LEVEL}
                </span>
              )}
            </div>
            <dl className="card-facts">
              <div>
                <dt>{t(programs[program].receivedLabel)}</dt>
                <dd>{formatCaseDate(record.RECEIVED_DATE, t)}</dd>
              </div>
              <div>
                <dt>{t(dateLabel)}</dt>
                <dd>{formatCaseDate(displayedDate(record, data), t)}</dd>
              </div>
              {!certificationSort && data.originalCertificationDate && <div><dt>{t("Original certification")}</dt><dd>{formatCaseDate(data.originalCertificationDate, t)}</dd></div>}
              {certificationSort && record.DECISION_DATE !== certificationDate(record) && <div><dt>{t("Last action")}</dt><dd>{formatCaseDate(record.DECISION_DATE, t)}</dd></div>}
              {data.elapsed !== null && (
                <div>
                  <dt>{t("Receipt to {0}", perm ? t("decision") : t("determination"))}</dt>
                  <dd>{t(data.elapsed === 1 ? "{0} day" : "{0} days", data.elapsed.toLocaleString(t.locale))}</dd>
                </div>
              )}
              {record.PWD_SOC_CODE && (
                <div>
                  <dt>{t("Occupation (SOC)")}</dt>
                  <dd title={record.PWD_SOC_TITLE}>{record.PWD_SOC_CODE}</dd>
                </div>
              )}
            </dl>
            <div className="card-footer">
              <Link
                className="case-card-link"
                to={`/cases/${record._id}`}
                state={{ from }}
                aria-label={t("View {0} case {1}: {2}, {3}, {4}", programs[program].label, record.CASE_NUMBER, data.employer, data.title, data.status)}
              >
                <span className="case-number">{record.CASE_NUMBER || t("View case")}</span>
                <FiArrowUpRight aria-hidden="true" />
              </Link>
              {record.EMPLOYER_PROFILE_SLUG && (
                <Link className="card-employer-profile" to={'/employers/' + record.EMPLOYER_PROFILE_SLUG}>
                  {t("Employer profile")} <FiArrowUpRight aria-hidden="true" />
                </Link>
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}
