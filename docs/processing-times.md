# PWD and PERM processing times

`/processing-times` answers "how long will my PWD or PERM take?" from two public sources, and estimates a wait for one receipt date. It is an estimate, never a case's status.

## Sources

**DOL's FLAG processing times page** (<https://flag.dol.gov/processingtimes>). DOL updates its PWD and PERM figures in the first work week of each month, for data through the first of the month:

- the receipt month each PWD queue (CW-1, H-1B, H-2B, PERM) is working on, separately for OEWS and other wage sources;
- the redetermination and Center Director review months;
- PWD requests still waiting, by queue and receipt month (withdrawn requests are excluded, so earlier months can change);
- the PERM reconsideration queue month;
- the average calendar days PERM analyst review took over the last 30, 90 and 180 days.

The page is plain HTML. `parseProcessingTimesPage` (`backend/services/processingTimes.js`) reads its tables, ignores commented-out HTML, and fails loudly if the PWD queue table or the PERM averages are missing, if a month or count cannot be read, or if a receipt month is later than the page's own date. DOL once wrote a count as `2.242`; a count cannot be fractional, so it is read as 2,242 and logged as a warning. `backend/test/fixtures/flag-processing-times.html` is a trimmed copy of the real page.

**Imported disclosure records.** For each calendar month, the days from `RECEIVED_DATE` to the decision of every PERM case certified, certified-expired or denied (`DECISION_DATE`), and every PWD with status Determination Issued (`DETERMINATION_DATE`). Withdrawals, redeterminations and Center Director reviews are left out because their dates do not measure first processing. PWDs are split into FLAG's queues by `VISA_CLASS` (E-3 and H-1B1 count as H-1B). Percentiles are exact (nearest rank) from per-day counts; months with fewer than 30 measured cases keep only their counts, which shows gaps such as the October 2025 government shutdown. A latest month whose last decision falls before the 25th is marked incomplete.

## What LaborLens does not do

FLAG's case status search is a JavaScript app behind reCAPTCHA, and FLAG accounts are for employers and their attorneys. LaborLens does not look up individual cases or call FLAG's internal endpoints; the page links to the case status search instead.

## Estimates

`estimate()` in `frontend/src/utils/processingTimes.js`:

- **PERM:** receipt date plus DOL's 30-day analyst review average, with the 25th–75th percentile range of the latest whole month of disclosed decisions.
- **PWD:** the queue position (receipt month versus the month DOL is working on), the requests DOL lists as still waiting from earlier months, and when DOL reaches the receipt month. That uses the pace the queue moved between the oldest and newest stored FLAG snapshots at least 45 days apart, or, until there are two, assumes DOL stays the same number of months behind. The disclosure range is shown alongside; it lags by a quarter, so when a backlog grows it understates the wait.

## Refresh

`node scripts/refresh-processing-times.js` reads the page and stores it in `dol_processing_times` (`_id: flag`). An unchanged page only records `checkedAt`; a changed one is kept with up to 120 history entries for the queue pace. It then recomputes the disclosure summary (`_id: disclosures`) only when the PWD or PERM import revision in `search_insights` changed (`--force` recomputes anyway). Options: a saved page file, `--dry-run`, `--skip-disclosures`.

PERM reads only the `search_recent_v5` index (36 months, about 8 seconds in production). PWD needs `VISA_CLASS`, so it reads documents one month at a time with a short pause (24 months, about 1 second a month). Measured on production in December 2026.

The CronJob `laborlens-processing-times-refresh` (`k8s/auto-import.yaml`) runs daily at 05:20 Pacific. A page that no longer parses fails that step and leaves the stored figures in place; the disclosure step still runs.

The API is `GET /api/processing-times` (cached 10 minutes).
