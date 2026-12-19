# Visa Bulletin dates and the green card timeline

`/visa-bulletin` shows the employment-based Visa Bulletin cutoffs (EB-1, EB-2, EB-3 and EB-3 other workers) by country of birth, how they moved, and a timeline for one priority date: PERM, I-140, the I-485 filing and the Final Action Date. It is a reading of public dates, never a case's status or a prediction.

## Source

The State Department publishes the Visa Bulletin each month with two charts: **Final Action Dates** (a green card can be approved when the priority date is earlier than the cutoff) and **Dates for Filing** (an adjustment of status application can be filed). Each month USCIS designates which chart applicants in the United States use for filing.

`travel.state.gov` answers every automated request, including `robots.txt`, with a Cloudflare 403. LaborLens does not work around that: no browser user agents, headless browsers, mirrors or archives.

USCIS keeps an official page per bulletin month, [Adjustment of Status Filing Charts from the Visa Bulletin](https://www.uscis.gov/green-card/green-card-processes-and-procedures/visa-availability-priority-dates/adjustment-of-status-filing-charts-from-the-visa-bulletin), open to automated readers. Each monthly page copies the chart USCIS designated that month. Between October 2015 and December 2026 that was Final Action Dates in 84 months, Dates for Filing in 46, both in January and February 2020 (Final Action Dates for some EB-3 cells, Dates for Filing for the rest), and a heading that names no chart in October–December 2016. So:

- Final Action Dates are missing in months USCIS designated Dates for Filing. The page shows the newest Final Action Dates it has, says which month they are from, warns when they are from an earlier fiscal year (they often change in October), and links to that month's State Department bulletin.
- Months whose heading names no chart are stored as `unknown` and left out of both series.

## Import

`backend/services/visaBulletin.js`, run daily by `backend/scripts/refresh-visa-bulletin.js` (CronJob `laborlens-visa-bulletin-refresh`):

1. Read the USCIS index page and every link to a monthly page (`parseIndexPage`). Links are read from `www.uscis.gov` only; one has pointed at USCIS's editing host.
2. Import each month not stored yet or stored by an older `PARSER_VERSION`, and re-read the two newest months, two seconds apart. The first run reads about 135 pages.
3. `parseMonthPage` reads each employment-based table, the chart from its caption (or the heading before it on older pages), the country columns (all chargeability areas, China, El Salvador/Guatemala/Honduras, India, Mexico, Philippines, Vietnam) and the rows kept (1st, 2nd, 3rd, Other Workers). `C` (current) and `U` (unauthorized) are kept as they are; `01JAN15` becomes `2015-01-01`. In a split month each cell comes from the first table that gives it ("Use Dates for Filing Chart below" defers to the next table).
4. A page fails, and leaves the stored month in place, if it does not name its month, has no employment table, has an unknown column, lacks an EB-1, EB-2 or EB-3 row, or more than a quarter of its cells cannot be read. The job exits with status 1 if any month failed.

Each month is one document in `visa_bulletin` (`_id` `YYYY-MM`), with each cell's value and chart; `_id: 'index'` records the last check. `GET /api/visa-bulletin` returns every month oldest first, each chart's cutoffs as `{ EB2: { IN: '2015-01-15' } }`, and the State Department link for that month (built from its address pattern, never fetched).

Fixtures in `backend/test/fixtures/visa-bulletin/` are trimmed copies of the real index and of five monthly pages that cover each layout.

## Timeline

`timeline()` in `frontend/src/utils/visaBulletin.js`:

- **Filing (I-485):** current if the newest month's designated cutoff is `C` or later than the priority date.
- **Final Action Date:** the newest Final Action cutoff; when it is `U`, the newest date before it.
- **Pace:** days of priority dates per calendar month between the newest Final Action date and the earliest one in the 12 and 36 months before it (at least half the window apart), carried forward to the priority date. A pace of zero or less is reported as not moving; more than 50 years is reported as such.
- **PERM:** for EB-2 and EB-3, the priority date plus DOL's 30-day PERM analyst review average from `/api/processing-times`.

A country with no column in a month is charged to all other countries, as the bulletin does.

## Refresh by hand

```sh
node scripts/refresh-visa-bulletin.js --dry-run   # parse the index and the newest month, store nothing
kubectl -n laborlens create job vb-now --from=cronjob/laborlens-visa-bulletin-refresh
```
