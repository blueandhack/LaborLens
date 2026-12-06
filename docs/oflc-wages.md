# OFLC prevailing wage levels

`/wages` looks up the Level I–IV prevailing wages that DOL's Office of Foreign Labor Certification
(OFLC) publishes for every occupation and wage area, and says which level a salary meets. Every
PWD, PERM and H-1B case page also shows a **Where this wage sits** card that places the case's
prevailing wage and offer on the levels for its occupation, area and date. The card is computed
when the page is read, so no case record changes.

## Source

DOL publishes one ZIP archive per wage year on
[FLAG wage data downloads](https://flag.dol.gov/wage-data/wage-data-downloads)
(`OFLC_Wages_YYYY-YY.zip`, about 12 MB). A wage year runs July 1 to June 30. LaborLens imports
2021-22 onward.

| File | Used for |
|---|---|
| `ALC_Export.csv` | All-industry wages: one row per area and SOC code with `GeoLvl`, `Level1`–`Level4`, `Average` and, from 2022-23, `Label` |
| `EDC_Export.csv` | ACWIA wages (colleges, universities, affiliated nonprofits and research organizations), same layout |
| `Geography.csv` | Each wage area's counties, or New England towns before 2025-26 |
| `oes_soc_occs.csv` | Occupation titles and descriptions (`soctitle`/`socdefinition` in 2021-22) |
| `xwalk_plus.csv` | O*NET codes that publish under a broader OES code |

How the files read:

- **Hourly or yearly.** Wages are hourly. Rows labelled `Annual Wage` (or, in unlabelled years,
  values above 1,000) are yearly. Yearly figures use 2,080 hours.
- **No levels.** `High Wage` rows have no levels (the average is above the survey's top value).
  `No Leveled Wage` rows have only an average. `No ACWIA` rows mean the all-industry wage applies.
- **Area data.** `GeoLvl` 1 is local data. 2, 3 and 4 mean DOL filled the row from nearby areas,
  the state or the nation. The page says so.
- **Codes and towns.** 2021-22 uses SOC 2010 codes. Later years use SOC 2018. A lookup moves
  between them (for example 15-1252 ↔ 15-1132) and says when it did. New England was listed by
  town (NECTA areas such as 71650) until 2024-25. Lookups for those years match by town, or by
  the area's main city.
- **Text encoding.** Older files are Windows-1252, not UTF-8.

## Storage

| Collection | One document per | Contents |
|---|---|---|
| `oflc_releases` | wage year file | URL, Updated On date, ETag, Last-Modified, SHA-256, counts, warnings, last 10 versions |
| `oflc_wages` | release and SOC code | `alc` and `edc`: area → `"geoLvl,l1,l2,l3,l4,mean,flag"` |
| `oflc_areas` | release | area → name, states, county FIPS codes and New England towns |

Each import writes under a new key (`file id @ sha256 prefix`). Readers see the new table only
after it is complete, then the old key's documents are removed. A year that DOL republishes
under the same file name replaces that year. A file published later under a new name takes
effect from its Updated On date.

## Importing

```bash
node scripts/import-oflc-wages.js                 # check FLAG; import new or changed files
node scripts/import-oflc-wages.js --force         # re-download and re-import every year
node scripts/import-oflc-wages.js --year=2026-27  # one year (comma-separate several)
```

The weekly CronJob `laborlens-oflc-wages-refresh` (`k8s/auto-import.yaml`, Mondays 04:45
Pacific) sends a HEAD request for each file. It skips any file whose URL, Updated On date and
ETag (or Last-Modified) are unchanged, and also skips a download whose SHA-256 matches. An
import stops if a file has fewer than 100,000 rows, 400 areas or 500 occupations, or too many
invalid rows. In that case the previous table stays in place.

Memory use: one year peaks near 350 MB RSS. A first run importing all years peaks near 600 MB.
The job's limit is 768Mi, with a V8 heap of 160 MB. Run it in a job or the backend pod, never
inside the MongoDB pod.

## API

| Route | Returns |
|---|---|
| `GET /api/wages/meta` | Current wage year, releases with effective dates, occupation list |
| `GET /api/wages/places?q=` | ZIP codes, wage areas and counties matching the text |
| `GET /api/wages/lookup?soc=&place=&year=` | Both ladders for one occupation and place, plus every year's history. `place` is `zip:95134`, `county:06085` or `area:41940` |
| `GET /api/wages/compare?soc=&year=` | Every area's yearly levels for one occupation |
| `GET /api/wages/case/:id` | The case card: table used and why, prevailing wage match, offer level, H-1B lottery entries |

## How a case is placed

1. **Table.**
   - An H-1B LCA uses the wage period it names (`PW_OES_YEAR`), when that period is reported.
   - Otherwise a case uses the table in effect on its date. That is the determination date for a
     PWD, the linked PWD's determination date for a PERM case, and the received date otherwise.
2. **Occupation.** The case's SOC code. The O*NET suffix is dropped, and the code moves between
   SOC 2010 and 2018 when needed.
3. **Area.** The worksite's ZIP code, then county, then New England town, then the area's main
   city.
4. **Prevailing wage match.** The reported prevailing wage is converted to a yearly figure and
   compared with each level, allowing half a cent per hour or $2 a year. The ACWIA table and the
   neighbouring wage years are also tried. No match usually means a private survey, a union
   contract, or a different area or year.
5. **Offer.** The lower end of the offered range sets the level it meets and the gap to the next
   level.
6. **H-1B lottery.** Entries equal the level the offer meets. Since the FY2027 season (March
   2026), the cap lottery enters a registration once per level. An offer below Level I is entered
   once, as Level I, when another valid wage source supports it. An LCA is not a registration,
   so the card says "would count as".

## Known limits

- About 30 retired places in older Geography files do not match a current county. These are
  Virginia independent cities, older Alaska census areas and Puerto Rico barrios. They are logged
  as import warnings.
- Area 11200 (Amherst, MA town-based years) has no main city that matches a current county.
- `backend/data/geo/counties.json` stores some names as Latin-1 mojibake (for example
  `AÃ±asco`). The wage import repairs these when it matches names, but the source file still
  needs regenerating.
