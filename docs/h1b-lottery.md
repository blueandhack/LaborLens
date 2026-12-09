# H-1B lottery results

`/h1b-lottery` shows USCIS's H-1B cap registration and selection counts for every cap fiscal
year since electronic registration began (FY2021), the selection rate, how each year's selection
ran, and the newest year before USCIS adds it to its table.

## Sources

| What | Where it comes from | How it updates |
|---|---|---|
| Registrations submitted and eligible, eligible registrations for workers with one or several registrations, registrations selected | The one table on USCIS's [H-1B Electronic Registration Process](https://www.uscis.gov/working-in-the-united-states/temporary-workers/h-1b-specialty-occupations/h-1b-electronic-registration-process) page | Automatically, weekly |
| Approximate unique employers and unique workers (beneficiaries) | Sentences next to that table, such as "unique employers for FY 2026 (approximately 57,600)" | Automatically, weekly, when the sentences are present; otherwise from the hand-kept file |
| Selection rounds (dates and any counts USCIS stated), date the cap was reached, selection method, registration window, preliminary figures, notes and source links | USCIS alerts and announcements | By hand, in `backend/data/h1b-lottery.json` |

USCIS publishes no file or API for this data. The table is HTML only, and round-by-round
counts appear only in one-off alerts, often not at all. That is why the import reads only the
table and the alert facts are kept by hand.

## Automatic import

```bash
node scripts/import-h1b-lottery.js              # download the page and store any change
node scripts/import-h1b-lottery.js page.html    # read a saved copy of the page
node scripts/import-h1b-lottery.js --dry-run    # parse and print, store nothing
```

The CronJob `laborlens-h1b-lottery-refresh` (`k8s/auto-import.yaml`) runs it on Mondays at 05:15
Pacific. The page is about 110 KB and the job needs under 100 MB.

- **Columns** are found by their headings, not their positions. A renamed or missing column
  fails the job.
- **The job also fails** when FY2021–FY2026 are not all present, a year appears twice, more
  registrations are eligible than submitted, or more are selected than eligible. The stored
  table then stays as it was. If single and multiple registrations do not add up to the eligible
  count, the job logs a warning and still imports.
- **Storage** is one document, `uscis_h1b_lottery` / `registrations`: the years, the
  approximations, `checkedAt`, `changedAt`, a SHA-256 of the parsed data and the last 10 changes.
  An unchanged table only updates `checkedAt`. The page's own ETag and Last-Modified change with
  every cache rebuild, so the import compares the parsed data instead.
- **The admin overview** shows the latest year in the table and when it was last checked.

## Updating the hand-kept file

Edit `backend/data/h1b-lottery.json` when USCIS:

- completes a selection round (add a `rounds` entry with its `date`, plus `registrations` and
  `beneficiaries` if USCIS states them);
- announces that the cap is reached (`capReached`);
- opens a new registration period (add the year with `method`, `registration` and `sources`);
- shares preliminary counts before adding the year to its table (`preliminary`, with its source
  and a note saying it is preliminary).

Dates are calendar days (`YYYY-MM-DD`). Use `YYYY-MM` when only the month is confirmed. Add a
figure only when USCIS stated it, and link the announcement in `sources`. When USCIS adds the
year to its table, the page switches to USCIS's counts automatically; remove `preliminary` then.
A test checks that, where every round of a year has a count, the rounds add up to USCIS's
selected total.

## How the numbers are read

- **Selection rate** is selected registrations ÷ eligible registrations, across all rounds. It is
  a share of registrations, not one worker's chance.
- **Through FY2024**, each registration was drawn separately, so a worker registered by several
  employers had several chances. **From FY2025**, USCIS selects unique workers by passport.
  **From FY2027**, the selection is weighted by OEWS wage level: a worker is entered once for
  Level I and up to four times for Level IV. See [oflc-wages.md](oflc-wages.md).
- **The worker selection rate** is shown only when USCIS has given both the selected and the
  registered worker counts (FY2026).
- **Before FY2021**, USCIS drew from mailed petitions, so those years counted petitions, not
  registrations, and are not shown.

## Odds on case pages and in the wage checker

The "Where this wage sits" card on an H-1B case page, and the wage level checker's result for an
entered salary, count the lottery entries (one per wage level met) and show **H-1B lottery odds**: DHS's estimated chance of selection at each
level under the weighted lottery, with the case's level marked, against the chance under random
selection.

The estimates come from Table 13 of the proposed rule (90 FR 45986, September 24, 2025), and
the final rule repeats them. DHS assumed 320,711 workers with eligible registrations and 94,900
petitions, with the regular cap and the advanced-degree exemption combined. Level I's chance
is 94,900 divided by the total number of entries (15.29%). Levels II, III and IV are two, three
and four times that (30.58%, 45.87%, 61.16%). Under random selection, every registration's
chance was 29.59%.

They are in `weightedEstimate` in `backend/data/h1b-lottery.json`. USCIS has not published
actual selection rates by wage level, so the card says so. When a year's preliminary
registrations are below DHS's assumption, the card adds that actual chances were probably
higher. Replace the estimates if USCIS publishes rates by level.

## API

`GET /api/uscis-h1b/lottery` returns `available`, `source` (URL, `checkedAt`, `changedAt`),
`reviewed`, `methods`, `weightedEstimate`, and `years`. Each year has USCIS's counts (or nulls), the derived rates
(`selectionRate`, `multipleShare`, `eligibleChange`, `beneficiarySelectionRate`) and the
hand-kept fields.
