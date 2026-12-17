import { useTranslation } from '../i18n/language.js';
import { useEffect, useId, useRef, useState } from "react";
import { programs } from "../utils/programs";
import { getJSON } from "../utils/api";
import { calendarSeries, outcomeTicks, statusLabel } from "../utils/insights";
import "./SearchInsights.css";

const number = (value) => value.toLocaleString();
const compact = (value) => Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(value);
const percentage = (count, total) => total ? `${(count / total * 100).toLocaleString(undefined, { maximumFractionDigits: 1 })}%` : "0%";

// Lieflat Basics F2: calendar floor, hairline path, dots and separated peak labels.
function DecisionTrend({ data, program, onSelectYear }) {
  const t = useTranslation();
  const config = programs[program];
  const titleId = useId();
  const descriptionId = useId();
  const yearSelectId = useId();
  const plot = useRef(null);
  const [width, setWidth] = useState(568);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(220, Math.round(entry.contentRect.width))));
    if (plot.current) observer.observe(plot.current);
    return () => observer.disconnect();
  }, [data.timeline.length]);
  const series = calendarSeries(data.timeline);
  const max = Math.max(1, ...series.map((row) => row.count));
  const x = (i) => series.length === 1 ? width / 2 : 56 + i / (series.length - 1) * (width - 80);
  const y = (count) => 208 - count / max * 154;
  const peaks = [];
  for (const i of series.map((_, i) => i).sort((a, b) => series[b].count - series[a].count)) {
    if (series[i].count > 0 && peaks.every((other) => Math.abs(x(other) - x(i)) > 100)) peaks.push(i);
    if (peaks.length === 2) break;
  }
  const labelEvery = Math.max(1, Math.ceil(series.length / Math.max(2, Math.floor((width - 80) / 70))));
  const event = t(config.events);
  return (
    <figure className="insight-figure">
      <figcaption>
        <h4>{t("{0} over time", program === "h1b" ? t("Latest recorded actions") : program === "perm" ? t("Decisions") : t("Determinations"))}</h4>
        <p>{t("Cases by calendar year · {0}", t(config.dateLabel).toLowerCase())}</p>
      </figcaption>
      {series.length ? (
        <div className="insight-plot-scroll" ref={plot}>
          <svg className="insight-trend" viewBox={`0 0 ${width} 260`} role="group" aria-labelledby={`${titleId} ${descriptionId}`}>
            <title id={titleId}>{t("Imported {0} by year", event)}</title>
            <desc id={descriptionId}>{t("Zero-based count axis. Select a year to filter cases. The data table below includes every value.")}</desc>
            {[0, 0.5, 1].map((fraction) => (
              <g key={fraction} className="insight-axis">
                <line x1="56" x2={width - 16} y1={y(max * fraction)} y2={y(max * fraction)} />
                <text x="46" y={y(max * fraction) + 4} textAnchor="end">{compact(max * fraction)}</text>
              </g>
            ))}
            <path className="insight-line" d={series.map((row, i) => `${i ? "L" : "M"}${x(i)},${y(row.count)}`).join(" ")} />
            {series.map((row, i) => (
              <g key={row.year}>
                <line className="insight-calendar-tick" x1={x(i)} x2={x(i)} y1="208" y2="201" />
                {((i % labelEvery === 0 && series.length - 1 - i >= labelEvery / 2) || i === series.length - 1) &&
                  <text className="insight-year-label" x={x(i)} y="235" textAnchor="middle">{row.year}</text>}
                {peaks.includes(i) && <text className="insight-peak" x={x(i)} y={y(row.count) - 14} textAnchor="middle">{compact(row.count)}</text>}
                <a href={`#year-${row.year}`} onClick={(event) => { event.preventDefault(); onSelectYear(row.year); }}
                  aria-label={t("Filter {0}: {1} cases", row.year, number(row.count))}>
                  <title>{t("{0}: {1} cases · select to filter", row.year, number(row.count))}</title>
                  <circle className="insight-hit" cx={x(i)} cy={y(row.count)} r="12" />
                  <circle className="insight-point" cx={x(i)} cy={y(row.count)} r={peaks.includes(i) ? 4 : 2.5} />
                </a>
              </g>
            ))}
          </svg>
        </div>
      ) : <p className="insight-empty">{t("No usable {0} dates in these cases.", t(config.event))}</p>}
      {series.length > 0 && <label className="insight-year-filter" htmlFor={yearSelectId}>{t("Filter by {0}", t(config.yearLabel).toLowerCase())}
        <select id={yearSelectId} aria-label={t("Filter by {0}", t(config.yearLabel).toLowerCase())} className="search-input" value="" onChange={event => { if (event.target.value) onSelectYear(Number(event.target.value)); }}>
          <option value="">{t("Choose a year…")}</option>
          {series.map(row => <option value={row.year} key={row.year}>{t("{0} · {1} cases", row.year, number(row.count))}</option>)}
        </select>
      </label>}
      <p className="insight-chart-note">{t("Select a year to filter. {0} cases without a usable date are excluded from this chart.", number(data.missingDateCount))}</p>
      <p className="insight-source">{t("Source: U.S. Department of Labor disclosures")}</p>
    </figure>
  );
}

// Lieflat Basics F5: category queues, fifty tick slots, every fifth marked.
function CaseOutcomes({ data }) {
  const t = useTranslation();
  return (
    <figure className="insight-figure">
      <figcaption>
        <h4>{t("Reported case outcomes")}</h4>
        <p>{t("Reported case status · share of all matching cases")}</p>
      </figcaption>
      <ul className="insight-outcomes" aria-label={t("Case outcomes")}>
        {data.outcomes.map((row) => (
          <li key={`${row.other ? "group" : "status"}-${row.status}`}>
            <div className="insight-outcome-label">
              <span>{t(statusLabel(row.status))}</span>
              <span><strong>{number(row.count)}</strong> <small>{percentage(row.count, data.totalCount)}</small></span>
            </div>
            <svg viewBox="0 0 300 24" preserveAspectRatio="none" className="insight-ticks" aria-hidden="true">
              <line className="insight-guide" x1="0" x2="300" y1="17" y2="17" />
              {outcomeTicks(row.count, data.totalCount).map((fraction, i) => (
                <g key={i}>
                  <rect x={i * 6 + 2} y="3" width={2 * fraction} height="14" />
                  {i % 5 === 4 && <circle className="insight-fifth" cx={i * 6 + 3} cy="22" r="1" />}
                </g>
              ))}
            </svg>
          </li>
        ))}
      </ul>
      {!data.totalCount && <p className="insight-empty">{t("No matching cases to summarize.")}</p>}
      <p className="insight-chart-note">{t("One full tick = 2% of cases. Partial ticks show the remainder. Statuses retain DOL’s distinctions.")}</p>
      <p className="insight-source">{t("Source: U.S. Department of Labor disclosures")}</p>
    </figure>
  );
}

export default function SearchInsights({ program, filters, onSelectYear, onOverview }) {
  const t = useTranslation();
  const [response, setResponse] = useState({ key: null });
  const [retry, setRetry] = useState(0);
  const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value)).toString();
  const endpoint = programs[program].endpoint + "/insights";
  const key = `${endpoint}?${query}&retry=${retry}`;
  const loading = response.key !== key;
  const data = !loading && response.data;
  useEffect(() => {
    const controller = new AbortController();
    getJSON(`${endpoint}?${query}${query ? "&" : ""}retry=${retry}`, { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setResponse({ key, data }); })
      .catch((error) => { if (!controller.signal.aborted) setResponse({ key, error: error.message }); });
    return () => controller.abort();
  }, [endpoint, query, key, retry]);
  return (
    <section className="search-insights" aria-label={t("Search insights")} aria-busy={loading}>
      <div className="insights-heading">
        <div>
          <span className="insight-eyebrow">{query ? t("Current search") : t("All imported {0} data", programs[program].label)}</span>
          <h3>{data ? t("{0} cases, in context", number(data.totalCount)) : t("Search insights")}</h3>
        </div>
        {query && <button type="button" className="text-button" onClick={onOverview}>{t("Explore all {0} data", programs[program].label)}</button>}
      </div>
      {loading ? <p className="insights-message" role="status">{t("Analyzing all matching cases…")}</p>
        : response.error ? <div className="insights-message" role="alert"><p>{t(response.error)}</p><button type="button" className="text-button" onClick={() => setRetry((value) => value + 1)}>{t("Retry insights")}</button></div>
        : data && <>
          <p className="insights-coverage">{t("{0}Historical coverage is expanding. These counts are not annual application totals. A gap means no matching imported records.", query ? (t("All matching cases, across every page.") + " ") : (t("All imported cases for this program.") + " "))}</p>
          {program === "h1b" && <p className="insights-coverage">{t("Each application is counted once at its last recorded action, including withdrawals. This timeline describes case events rather than certification processing time. An application may request multiple workers.")}</p>}
          <p className="insights-asof">{data.source === "snapshot" ? (t("Dataset overview as of") + " ") : (t("Search analyzed") + " ")}<time dateTime={data.generatedAt}>{new Date(data.generatedAt).toLocaleString(t.locale, { dateStyle: "medium", timeStyle: "short" })}</time>{data.stale ? (" " + t("· New data is awaiting the next overview refresh.")) : ""}</p>
          <div className="insights-charts">
            <DecisionTrend data={data} program={program} onSelectYear={onSelectYear} />
            <CaseOutcomes data={data} />
          </div>
          <details className="insight-data">
            <summary>{t("View chart data")}</summary>
            <div className="insight-data-tables">
              <div className="insight-data-scroll" tabIndex={0} role="region" aria-label={t("Annual case counts")}><table><caption>{t(programs[program].yearLabel)}</caption><thead><tr><th scope="col">{t("Year")}</th><th scope="col">{t("Cases")}</th></tr></thead><tbody>
                {calendarSeries(data.timeline).map((row) => <tr key={row.year}><th scope="row"><button className="text-button" type="button" onClick={() => onSelectYear(row.year)}>{row.year}</button></th><td>{number(row.count)}</td></tr>)}
                <tr><th scope="row">{t("Date not reported / unusable")}</th><td>{number(data.missingDateCount)}</td></tr>
              </tbody></table></div>
              <div className="insight-data-scroll" tabIndex={0} role="region" aria-label={t("Case outcome counts")}><table><caption>{t("Case outcomes")}</caption><thead><tr><th scope="col">{t("Status")}</th><th scope="col">{t("Cases")}</th><th scope="col">{t("Share")}</th></tr></thead><tbody>
                {data.outcomes.map((row) => <tr key={`${row.other}-${row.status}`}><th scope="row">{t(statusLabel(row.status))}</th><td>{number(row.count)}</td><td>{percentage(row.count, data.totalCount)}</td></tr>)}
              </tbody></table></div>
            </div>
          </details>
        </>}
    </section>
  );
}
