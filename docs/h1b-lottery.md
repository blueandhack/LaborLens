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

## Next year's odds estimator

`/h1b-lottery-odds` estimates the chance of selection in the next lottery (FY 2028, expected
March 2027) for a job: occupation (or a job title that suggests one), worksite, salary, whether
the worker holds a qualifying U.S. master's, and optionally the employer. It is LaborLens's own
model, not USCIS data, and the page says so at the top and bottom.

**The model** (`frontend/src/utils/lotteryForecast.js`) follows the selection in 8 CFR
214.2(h)(8)(iii) as amended in December 2025:

- Each worker has one entry per wage level met (Level I one, IV four) and is selected at most
  once. For a large pool that makes a worker with w entries selected with probability
  1 − e^(−w·t), where t is set so the expected number selected equals the number USCIS selects.
  DHS's table multiplies Level I's chance by the number of entries instead, which overstates
  the higher levels and can pass 100% when the pool is small.
- Two rounds: the regular cap (65,000) from everyone, then the advanced-degree exemption
  (20,000) from the remaining workers with a U.S. master's or higher. Selections are split
  between the rounds in proportion to the caps.
- The pool's wage levels start from DHS's Table 12 (cap petitions by level, FY 2020–2024,
  with and without a U.S. master's). Two numbers are then fitted to what USCIS said about
  FY 2027 (`years.2027.preliminary`): the share of the pool with a U.S. master's, and a tilt
  toward higher levels, until 17.7% of those selected are at Level I and 71.5% hold a U.S.
  advanced degree. USCIS did not say how many it selected for FY 2027; the fit assumes
  `forecast.calibration.selections`.
- Three scenarios (`forecast.scenarios`) set registrations and selections for FY 2028; the
  headline uses the central one, and the range runs from harder to easier. Readers can enter
  their own numbers (`registrations`, `selections` in the URL).

The salary's level comes from the current OFLC all-industry table (`/api/wages/lookup`), so a
salary below Level I is entered as Level I, as the rule allows when another wage source supports it.

**From the H-1B LCA disclosures:**

- `GET /api/wages/titles?q=` returns the occupation codes on H-1B LCAs with that
  exact job title, or titles starting with it, received in the last three fiscal years (at most
  3,000 rows, through the job-title index).
- `GET /api/wages/employer-pay?employer=<id>&soc=` returns percentiles (0, 5, …, 100) of the
  yearly offered wage on an employer's certified LCAs for one occupation in the current and two
  previous fiscal years (the newest 20,000 of its LCAs, through the employer index), plus the
  prevailing-wage levels it reported. The page compares those wages with the reader's area.
  At most two uncached reads run at once; results are cached for 12 hours.

**Share card.** Once an estimate is shown, the page draws a 1200 × 630 PNG card in the browser
(`OddsShareCard.jsx`; text from `utils/oddsCard.js`, drawing in `utils/drawOddsCard.js`). The
card shows the chance, the likely range, the chance at every level for the same degree, and the
calculator's address. Readers can share the image (Web Share API, on phones), copy it, download it,
or copy a link. The card and link never include the salary or employer. The occupation and area
appear on the card only if the reader turns that on. The link is `/h1b-lottery-odds?shared=<level>-<us|other>`.
Opening it shows that level and degree at today's estimate, marks the cell in the best-and-worst
grid, and asks the visitor to enter their own job. The first change to the form removes `shared`
from the URL. Shared links are `noindex`. Analytics events: `lottery_share` (`method`:
share, copy_image, download or copy_link) and `lottery_share_open`.

**Keeping it current.** Review `forecast` in `backend/data/h1b-lottery.json` when USCIS
announces the FY 2028 registration (dates, fee), publishes FY 2027 selection counts (update
`calibration.selections` and the scenarios), or when a fee rule changes. After the FY 2028
selection, move the page to FY 2029: change `fiscalYear`, the timeline, the calibration year
(and its `preliminary` facts) and the scenarios. Update `reviewed` each time.

## API

`GET /api/uscis-h1b/lottery` returns `available`, `source` (URL, `checkedAt`, `changedAt`),
`reviewed`, `methods`, `weightedEstimate`, `forecast` (the estimator's assumptions), and `years`. Each year has USCIS's counts (or nulls), the derived rates
(`selectionRate`, `multipleShare`, `eligibleChange`, `beneficiarySelectionRate`) and the
hand-kept fields.
