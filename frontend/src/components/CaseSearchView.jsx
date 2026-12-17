import { useTranslation } from '../i18n/language.js';
import { caseSortOptions, readCaseSort } from '../utils/sorting';
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { getJSON } from "../utils/api";
import { searchParams, track } from "../utils/analytics";
import { useResultTracking } from "../utils/useResultTracking";
import { Link, useSearchParams, useLocation } from "react-router-dom";
import {
  FiArrowLeft,
  FiArrowRight,
  FiGrid,
  FiList,
  FiSearch,
  FiX,
  FiRefreshCw,
  FiSliders,
  FiBarChart2,
} from "react-icons/fi";
import CaseResults from "./CaseResults";
import { STATES, stateName } from "../utils/states";
import EmployerAutocomplete from './EmployerAutocomplete';
import "./CaseSearchView.css";
import { programs } from "../utils/programs";
import {
  DEFAULT_LIMIT,
  PAGE_SIZES,
  readSearchState,
  searchRequests,
  writeSearchState,
} from "../utils/searchState";

const SearchInsights = lazy(() => import("./SearchInsights"));

const savedView = () => {
  if (typeof window === 'undefined') return null;
  try {
    return localStorage.getItem("laborlens-results-view");
  } catch {
    return null;
  }
};

function SearchFilters({
  initialValues,
  program,
  years,
  onSearch,
  onClear,
  loading,
  worksiteReady,
}) {
  const t = useTranslation();
  const [draft, setDraft] = useState(initialValues);
  const [selectedEmployer, setSelectedEmployer] = useState(null);
  const perm = program !== "pwd";
  const config = programs[program];
  const yearKey = config.yearKey;
  const edit = (key) => (event) =>
    setDraft((values) => ({ ...values, [key]: event.target.value }));
  return (
    <form
      className="case-search-form"
      role="search"
      aria-label={t("Search {0} cases", config.label)}
      onSubmit={(event) => {
        event.preventDefault();
        onSearch(draft);
      }}
    >
      <div className="primary-search-fields">
        <div className="field-employer"><EmployerAutocomplete id="search-company" value={draft.company || draft.employer || ''}
          onChange={company => { setDraft(values => ({ ...values, company, employer: '', employerGroup: '' })); setSelectedEmployer(null); }}
          onSelect={employer => { setDraft(values => ({ ...values, company: employer.name.slice(0, 160), employer: employer.groupId ? '' : employer.key, employerGroup: employer.groupId || '' })); setSelectedEmployer(employer); }} />
          {(draft.employer || draft.employerGroup) && <p className="selected-employer-link">{draft.employerGroup ? t("Matching every combined filing name for this employer.") : t("Matching this reported name exactly.")}{selectedEmployer && <> <Link to={'/employers/' + selectedEmployer.slug}>{t("View employer profile")}</Link></>}</p>}
        </div>
        <label htmlFor="search-job">{t("Job title")}<input
            id="search-job"
            name="jobTitle"
            className="search-input"
            placeholder={t("e.g. Software")}
            value={draft.jobTitle}
            onChange={edit("jobTitle")}
            autoComplete="off"
          />
        </label>
        <label htmlFor="search-worksite">{t("Worksite location")}<input id="search-worksite" name="worksite" className="search-input" placeholder={!worksiteReady ? t("Worksite search preparing…") : draft.worksiteState ? t("Primary worksite city") : t("Primary worksite city or state")}
            value={draft.worksite || ''} onChange={edit('worksite')} disabled={!worksiteReady} autoComplete="off" />
        </label>
        <label htmlFor="search-location">{t("Employer location")}<input
            id="search-location"
            name="location"
            className="search-input"
            placeholder={t("City or state")}
            value={draft.location}
            onChange={edit("location")}
            autoComplete="off"
          />
        </label>
      </div>
      <div className="search-refinements">
        <details
          className="advanced-search"
          open={Boolean(
            initialValues.caseNumber ||
            initialValues.worksiteState ||
            initialValues[yearKey] ||
            initialValues.receivedYear,
          )}
        >
          <summary>
            <FiSliders aria-hidden="true" />{t("Case number, dates and worksite state")}</summary>
          <div className="advanced-search-fields">
            <label htmlFor="search-case">{t("Case number")}<input
                id="search-case"
                name="caseNumber"
                className="search-input case-search-input"
                placeholder={program === "h1b" ? t("e.g. I-200-26001") : perm ? t("e.g. A-24123-45678") : t("e.g. P-100-26092")}
                value={draft.caseNumber}
                onChange={edit("caseNumber")}
                autoComplete="off"
                spellCheck="false"
              />
            </label>
            <label htmlFor="search-event-year">
              {t(config.yearLabel)}
              <select
                id="search-event-year"
                name={yearKey}
                aria-label={t(config.yearLabel)}
                className="search-input"
                value={draft[yearKey]}
                onChange={edit(yearKey)}
              >
                <option value="">{t("Any year")}</option>
                {[
                  ...new Set([
                    ...(draft[yearKey] ? [Number(draft[yearKey])] : []),
                    ...years,
                  ]),
                ]
                  .sort((a, b) => b - a)
                  .map((year) => (
                    <option key={year} value={year}>
                      {year}
                    </option>
                  ))}
              </select>
            </label>
            <label htmlFor="search-worksite-state">{t("Worksite state")}<select id="search-worksite-state" name="worksiteState" className="search-input" value={draft.worksiteState || ''}
                onChange={edit("worksiteState")} disabled={!worksiteReady}>
                <option value="">{t("Any state")}</option>
                {STATES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
              </select>
            </label>
            <label htmlFor="search-received-year">
              {t(program === "h1b" ? "DOL received year" : "Received year")}<select
                id="search-received-year"
                name="receivedYear"
                aria-label={t(program === "h1b" ? "DOL received year" : "Received year")}
                className="search-input"
                value={draft.receivedYear}
                onChange={edit("receivedYear")}
              >
                <option value="">{t("Any year")}</option>
                {[
                  ...new Set([
                    ...(draft.receivedYear ? [Number(draft.receivedYear)] : []),
                    ...years,
                  ]),
                ]
                  .sort((a, b) => b - a)
                  .map((year) => (
                    <option key={year} value={year}>
                      {year}
                    </option>
                  ))}
              </select>
            </label>
          </div>
        </details>
        <div className="search-actions">
          <button
            className="btn btn-secondary"
            type="button"
            onClick={() => {
              setDraft(
                Object.fromEntries(Object.keys(draft).map((key) => [key, ""])),
              );
              onClear();
            }}
          >{t("Reset")}</button>
          <button
            className="btn search-submit"
            type="submit"
            disabled={loading}
          >
            <FiSearch aria-hidden="true" />
            {loading ? t("Searching…") : t("Search cases")}
          </button>
        </div>
      </div>
      <p className="search-hint">{t("Search by the beginning of a name, title, city, or case number. Employer names tolerate punctuation and spacing differences. Combine fields to narrow your results. Employer location is the business address; worksite location is the reported primary worksite. With a worksite state selected, worksite location matches the city. Missing worksites are not inferred.")}</p>
    </form>
  );
}

export default function CaseSearchView({ program }) {
  const t = useTranslation();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const { filters, page, limit } = readSearchState(params, program);
  const sort = readCaseSort(params, program);
  const sortOptions = caseSortOptions(program, t);
  const sortLabel = sortOptions.find(option => option.value === sort).label;
  const [years, setYears] = useState([]);
  const [yearsError, setYearsError] = useState(false);
  const [worksites, setWorksites] = useState({});
  const [retry, setRetry] = useState(0);
  const [countRetry, setCountRetry] = useState(0);
  const [countResponse, setCountResponse] = useState({ key: null, totalCount: null, error: null });
  const [insightsOpen, setInsightsOpen] = useState(false);
  const [response, setResponse] = useState({
    key: null,
    data: null,
    error: null,
  });
  const [preference, setPreference] = useState(savedView);
  const [wide, setWide] = useState(
    () => typeof window !== 'undefined' && window.matchMedia("(min-width: 1280px)").matches,
  );
  const resultsHeading = useRef(null);
  const filtersPanel = useRef(null);
  const config = programs[program];
  const endpoint = config.endpoint;
  const requests = searchRequests(program, { filters, page, limit, sort });
  const { query, countQuery } = requests;
  const requestKey = `${endpoint}?${query}&retry=${retry}`;
  const countKey = `${endpoint}?${countQuery}&retry=${retry}`;
  const loading = response.key !== requestKey;
  const error = !loading && response.error;
  const data = !loading && !error ? response.data : null;
  // Keep an in-flight total across page/layout changes, but discard it when
  // filters change. A total must never delay or replace visible case results.
  const countEligible = response.countKey === countKey && Boolean(response.data) && response.data.totalCount == null;
  const viewParam = params.get("view");
  const view = ["table", "cards"].includes(viewParam)
    ? viewParam
    : ["table", "cards"].includes(preference)
      ? preference
      : wide
        ? "table"
        : "cards";
  const filtersKey = JSON.stringify(filters);
  const activeFilters = Object.entries(filters).filter(([key, value]) => value && !(key === 'company' && (filters.employer || filters.employerGroup)));
  const filterLabels = {
    company: t("Employer"),
    employer: t("Reported name"),
    employerGroup: t("Employer"),
    location: t("Location"),
    worksite: filters.worksiteState ? t("Worksite city") : t("Worksite"),
    worksiteState: t("Worksite state"),
    caseNumber: t("Case"),
    jobTitle: t("Job"),
    determinationYear: t("Determined"),
    decisionYear: program === "h1b" ? t("Last action") : t("Decided"),
    receivedYear: t(config.receivedLabel),
  };

  useEffect(() => {
    const controller = new AbortController();
    let timer;
    const load = () => getJSON('/api/employers/status', { signal: controller.signal, fresh: true }).then(data => {
      if (controller.signal.aborted) return;
      setWorksites(data.worksites || {});
      if (!data.worksites?.[program]?.ready) timer = setTimeout(load, 15000);
    }).catch(() => { if (!controller.signal.aborted) timer = setTimeout(load, 30000); });
    load();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [program]);

  useEffect(() => {
    const media = window.matchMedia("(min-width: 1280px)");
    const listener = (event) => setWide(event.matches);
    media.addEventListener("change", listener);
    return () => media.removeEventListener("change", listener);
  }, []);

  useEffect(() => {
    // A native details toggle can outlive its unchanged React open prop.
    // Reopen the desktop form when its compact toggle becomes hidden.
    if (wide && filtersPanel.current) filtersPanel.current.open = true;
  }, [wide]);

  useEffect(() => {
    const controller = new AbortController();
    let current = true;
    getJSON(requests.results, {
        signal: controller.signal,
      })
      .then((result) => {
        if (current)
          setResponse({ key: requestKey, countKey, data: result, error: null });
      })
      .catch((failure) => {
        if (current && !controller.signal.aborted)
          setResponse({
            key: requestKey,
            data: null,
            error:
              failure.status === 503 || failure.status === 400
                ? failure.message
                : "We couldn’t load these cases. Your search has been kept. Please try again.",
          });
      });
    return () => {
      current = false;
      controller.abort();
    };
  }, [requests.results, requestKey, countKey]);

  useEffect(() => {
    if (!countEligible) return;
    const controller = new AbortController();
    getJSON(requests.count, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setCountResponse({ key: countKey, totalCount: result.totalCount, error: null });
      })
      .catch(() => {
        if (!controller.signal.aborted) setCountResponse({ key: countKey, totalCount: null,
          error: "Total unavailable. You can still browse these results." });
      });
    return () => controller.abort();
  }, [requests.count, countKey, countEligible, countRetry]);

  useEffect(() => {
    const controller = new AbortController();
    getJSON(requests.years, { signal: controller.signal })
      .then((result) => {
        setYears(result);
        setYearsError(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setYearsError(true);
      });
    return () => controller.abort();
  }, [requests.years]);

  const update = (
    nextFilters = filters,
    nextPage = page,
    nextLimit = limit,
    nextView = viewParam,
    replace = false,
    nextSort = sort,
  ) =>
    setParams(writeSearchState(nextFilters, nextPage, nextLimit, nextView, nextSort), {
      replace,
    });
  const changeView = (next) => {
    setPreference(next);
    try {
      localStorage.setItem("laborlens-results-view", next);
    } catch {
      /* The URL still retains the view if storage is unavailable. */
    }
    update(filters, page, limit, next, true);
  };
  const reset = () =>
    update(
      Object.fromEntries(Object.keys(filters).map((key) => [key, ""])),
      1,
      limit,
    );
  const scrollToResults = () => {
    resultsHeading.current?.focus({ preventScroll: true });
    resultsHeading.current?.scrollIntoView({
      block: "start",
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  };
  const changePage = (next) => {
    update(filters, next);
    requestAnimationFrame(scrollToResults);
  };
  const count = data?.totalCount ?? (countResponse.key === countKey ? countResponse.totalCount : null);
  const [submission, setSubmission] = useState(null);
  useResultTracking(submission, submission?.query === countQuery && Boolean(data) && Number.isFinite(count), () => {
    track('search', searchParams(program === 'h1b' ? 'h1b_lca' : program, {
      ...filters, employer: filters.company || filters.employer, year: filters[config.yearKey],
    }, count));
  });
  const submit = next => {
    setSubmission({ query: writeSearchState(next, 1, DEFAULT_LIMIT).toString() });
    update(next, 1);
  };
  const countError = count === null && countResponse.key === countKey && countResponse.error;
  const totalPages = count === null ? null : Math.max(1, Math.ceil(count / limit));
  const currentPage = data?.currentPage || page;
  const hasNextPage = data?.hasNextPage ?? (totalPages !== null && currentPage < totalPages);

  return (
    <section
      className="case-search-page"
      aria-label={t("{0} case research", config.label)}
    >
      <div className="search-page-heading">
        <div>
          <h1>{t(config.title)}</h1>
          <p>
            {t(config.subtitle)}
          </p>
        </div>
        <details className="data-guide">
          <summary>{t("About this data")}</summary>
          <div>
            <p>
              {t(config.description)}
            </p>
            {config.dateExplanation && <p>{t(config.dateExplanation)}</p>}
            <p>{t("Year filters use the actual receipt or {0} date, not the disclosure’s fiscal year. Historical coverage is expanding; missing dates and pay periods are shown as not reported.", t(config.event))}</p>
            <a
              href="https://www.dol.gov/agencies/eta/foreign-labor/performance"
              target="_blank"
              rel="noreferrer"
            >{t("View DOL disclosure files")}</a>
            <p><Link to="/data">{t("Read our data sources and methodology")}</Link></p>
          </div>
        </details>
      </div>
      {program === "h1b" && <p className="inline-notice search-program-note">{t("DOL labor condition applications · case counts are applications, not workers or visa approvals.")}</p>}
      <div className="search-workspace">
      <aside className="search-filter-panel" aria-label={t("Search filters")}>
      <div className="filter-panel-heading"><p className="section-kicker">{t("Refine your results")}</p><h3>{t("Search filters")}</h3></div>
      <details
        ref={filtersPanel}
        className={`search-controls${activeFilters.length ? " has-filters" : ""}`}
        key={`${program}-${filtersKey}`}
        open={wide || !activeFilters.length}
      >
        <summary>
          <FiSearch aria-hidden="true" />{t("Search filters{0}", activeFilters.length > 0 && <span className="filter-count">{activeFilters.length === 1 ? t("1 applied") : t("{0} applied", activeFilters.length)}</span>)}
        </summary>
        <SearchFilters
          key={`${program}-${filtersKey}-${params.size ? "filtered" : location.key}`}
          initialValues={filters}
          program={program}
          years={years}
          loading={loading}
          worksiteReady={Boolean(worksites[program]?.ready)}
          onSearch={(next) => {
            submit(next);
            requestAnimationFrame(scrollToResults);
          }}
          onClear={reset}
        />
      </details>
      {yearsError && (
        <p className="inline-notice" role="status">{t("Year options are temporarily unavailable. The other search fields are still available.")}
          <button
            type="button"
            className="text-button"
            onClick={() => window.location.reload()}
          >{t("Reload year options")}</button>
        </p>
      )}
      </aside>
      <div className="search-results-panel">
      {activeFilters.length > 0 && (
        <div className="active-filters" aria-label={t("Applied filters")}>
          <FiSliders aria-hidden="true" />
          {activeFilters.map(([key, value]) => (
            <button
              className="filter-chip"
              key={key}
              onClick={() => submit({ ...filters, [key]: "", ...(['employer', 'employerGroup'].includes(key) ? { company: '', employer: '', employerGroup: '' } : {}) })}
              aria-label={t("Remove {0} filter {1}", filterLabels[key], key === 'employerGroup' ? filters.company || t("combined filing names") : value)}
            >
              <span>
                {filterLabels[key]}: {key === 'employerGroup' ? filters.company || data?.employerGroup?.name || t("Combined filing names") : key === 'worksiteState' ? stateName(value) : value}
              </span>
              <FiX aria-hidden="true" />
            </button>
          ))}
          <button type="button" className="text-button" onClick={reset}>{t("Clear filters")}</button>
        </div>
      )}
      {data?.employerGroup && <p className="inline-notice">{t("Matching {0} combined filing names for {1}. {2}", data.employerGroup.names, data.employerGroup.name, <Link to={'/employers/' + data.employerGroup.slug}>{t("View combined profile and source names")}</Link>)}</p>}
      <div className="results-toolbar" id="search-results">
        <div className="results-summary" aria-live="polite" aria-atomic="true">
          <h3 ref={resultsHeading} tabIndex={-1}>
            {loading
              ? t("Searching cases…")
              : error
                ? t("Results unavailable")
                : count === null
                  ? t("{0} cases", config.label)
                  : t(count === 1 ? "{0} {1} case" : "{0} {1} cases", count.toLocaleString(t.locale), config.label)}
          </h3>
          {data && (
            <p>
              {data.cases.length
                ? t("{0}–{1} shown", ((currentPage - 1) * limit + 1).toLocaleString(), ((currentPage - 1) * limit + data.cases.length).toLocaleString())
                : currentPage > 1
                  ? t("Page outside available results")
                  : t("No matching records")}
              <span aria-hidden="true"> · </span>{sortLabel}
            </p>
          )}
          {data && count === null && (
            <p className="result-count-status">
              {t(countError) || t("Counting total… You can browse now.")}
              {countError && <> <button type="button" className="text-button" onClick={() => {
                setCountResponse({ key: null, totalCount: null, error: null });
                setCountRetry((value) => value + 1);
              }}>{t("Retry total")}</button></>}
            </p>
          )}
        </div>
        <div className="result-controls">
          <label className="result-sort">{t("Sort by")}<select className="search-input" aria-label={t("Sort cases")} value={sort}
              onChange={event => update(filters, 1, limit, viewParam, false, event.target.value)}>
              {sortOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          <div className="view-switch" role="group" aria-label={t("Results layout")}>
            <button
              type="button"
              aria-pressed={view === "table"}
              onClick={() => changeView("table")}
            >
              <FiList aria-hidden="true" />{t("Table")}</button>
            <button
              type="button"
              aria-pressed={view === "cards"}
              onClick={() => changeView("cards")}
            >
              <FiGrid aria-hidden="true" />{t("Cards")}</button>
          </div>
          <label className="page-size">{t("Per page")}<select
              className="search-input"
              aria-label={t("Cases per page")}
              value={limit}
              onChange={(event) =>
                update(filters, 1, Number(event.target.value))
              }
            >
              {PAGE_SIZES.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="insights-toggle"
            aria-expanded={insightsOpen}
            aria-controls="search-insights"
            onClick={() => setInsightsOpen((value) => !value)}
          >
            <FiBarChart2 aria-hidden="true" />
            {insightsOpen ? t("Hide insights") : t("Explore insights")}
          </button>
        </div>
      </div>
      {program === 'h1b' && sort.startsWith('certification_') && <p className="sort-explanation">{t("Certification uses the determination date for Certified cases and the reported original certification date for other statuses. Missing certification dates appear last; withdrawal dates are not substituted.")}</p>}
      {insightsOpen && (
        <div id="search-insights">
          <Suspense fallback={<p className="inline-notice" role="status">{t("Loading insights…")}</p>}>
            <SearchInsights
              program={program}
              filters={filters}
              onSelectYear={(year) => submit({ ...filters, [config.yearKey]: String(year) })}
              onOverview={reset}
            />
          </Suspense>
        </div>
      )}
      <div aria-busy={loading} className="results-content">
        {loading ? (
          <div className={`results-skeleton skeleton-${view}`} role="status">
            <span className="sr-only">{t("Loading {0} cases", config.label)}</span>
            {Array.from({ length: view === "table" ? 8 : 6 }, (_, index) => (
              <div className="skeleton-row" key={index}>
                <span />
                <span />
                <span />
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="search-state" role="alert">
            <h3>{t("Search is temporarily unavailable")}</h3>
            <p>{t(error)}</p>
            <button
              type="button"
              className="btn"
              onClick={() => setRetry((value) => value + 1)}
            >
              <FiRefreshCw aria-hidden="true" />{t("Try again")}</button>
          </div>
        ) : !data.cases.length && currentPage === 1 ? (
          <div className="search-state">
            <FiSearch aria-hidden="true" size={28} />
            <h3>{t("No cases match this search")}</h3>
            <p>{t("Try the start of an employer or job title, check the case number, or remove a year filter. Older disclosures may not report every date.")}</p>
            <button className="btn btn-secondary" type="button" onClick={reset}>{t("Clear filters")}</button>
          </div>
        ) : !data.cases.length ? (
          <div className="search-state">
            <h3>{t("This page has no cases")}</h3>
            <p>{t("The available results may have changed. Return to the first page to continue.")}</p>
            <button
              type="button"
              className="btn"
              onClick={() => update(filters, 1)}
            >{t("First page")}</button>
          </div>
        ) : (
          <CaseResults records={data.cases} program={program} view={view} sort={sort} sortLabel={sortLabel} />
        )}
      </div>
      {data && (data.cases.length > 0 || currentPage > 1) && (
        <nav className="pagination" aria-label={t("Results pages")}>
          <button
            className="btn btn-secondary"
            onClick={() => changePage(currentPage - 1)}
            disabled={currentPage <= 1}
          >
            <FiArrowLeft aria-hidden="true" />{t("Previous")}</button>
          <span className="page-info">{t("Page {0}{1}", <strong>{currentPage.toLocaleString()}</strong>, totalPages !== null && <> {t("of {0}", totalPages.toLocaleString())}</>)}
          </span>
          <button
            className="btn btn-secondary"
            onClick={() => changePage(currentPage + 1)}
            disabled={!hasNextPage}
          >{t("Next")}<FiArrowRight aria-hidden="true" />
          </button>
        </nav>
      )}
      </div>
      </div>
      <footer className="search-data-note"><p>{t("Free public DOL disclosure research. Wages retain their reported pay periods; historical coverage is expanding.")}</p><Link to="/data">{t("Sources, coverage & methodology")}</Link></footer>
    </section>
  );
}
