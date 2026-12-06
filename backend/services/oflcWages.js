// DOL OFLC prevailing wage tables: the Level I–IV wages, by occupation (SOC) and
// area, that H-1B, PERM and PWD prevailing wages come from. DOL publishes one ZIP a
// wage year (July 1 – June 30) on FLAG; each holds every area and occupation:
//   ALC_Export.csv     all industries: Area, SocCode, GeoLvl, Level1–4, Average, Label
//   EDC_Export.csv     ACWIA (higher education and research) employers, same columns
//   Geography.csv      area code → area name, state and county (or New England town)
//   oes_soc_occs.csv   occupation titles and descriptions
//   xwalk_plus.csv     O*NET → OEWS occupation crosswalk
// Wages are hourly, except rows labelled "Annual Wage" (yearly). "Average" is the
// H-2 program mean, not an H-1B or PERM level. See docs/oflc-wages.md.
const crypto = require('node:crypto');
const unzipper = require('unzipper');
const geo = require('./geo');
const occupationData = require('../data/geo/occupations.json');
const { BoundedCache } = require('./boundedCache');

const PAGE_URL = 'https://flag.dol.gov/wage-data/wage-data-downloads';
const USER_AGENT = 'LaborLens data import (+https://laborlens.fyi)';
const RELEASES = 'oflc_releases', WAGES = 'oflc_wages', AREAS = 'oflc_areas';
const HOURS = 2080;
const MAX_DOWNLOAD = 100 * 1024 * 1024, MAX_ENTRY = 200 * 1024 * 1024;
const FLAGS = { A: 'annual', H: 'high', M: 'mean-only', X: 'no-acwia', U: 'other' };
const LABEL_CODES = { 'annual wage': 'A', 'high wage': 'H', 'no leveled wage': 'M', 'no acwia': 'X' };
const NEW_ENGLAND = new Set(['CT', 'MA', 'ME', 'NH', 'RI', 'VT']);
const LADDERS = ['alc', 'edc'];

// ── Text helpers ────────────────────────────────────────────────────────────
const plain = html => String(html).replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
function longDate(text) {
    const match = String(text).match(/\b([A-Za-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?,\s*(\d{4})\b/);
    const month = match && MONTHS.indexOf(match[1].toLowerCase());
    if (!match || month < 0) return null;
    return `${match[3]}-${String(month + 1).padStart(2, '0')}-${match[2].padStart(2, '0')}`;
}
const isoDate = date => date.toISOString().slice(0, 10);
const labelOf = wageYear => `${wageYear}-${String(wageYear + 1).slice(2)}`;
// July 1 starts a wage year.
const wageYearOf = date => date.getUTCMonth() >= 6 ? date.getUTCFullYear() : date.getUTCFullYear() - 1;

// Some county names in data/geo/counties.json were decoded as Latin-1 ("AÃ±asco"); this restores them.
const fixText = value => /[ÃÂ][\u0080-\u00bf]/.test(value) ? Buffer.from(value, 'latin1').toString('utf8') : value;
// A place name compared without accents, punctuation, case or common abbreviations.
function placeKey(value) {
    return fixText(String(value ?? '')).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
        .replace(/^st /, 'saint ').replace(/^ste /, 'sainte ').replace(/^ft /, 'fort ').replace(/^mt /, 'mount ');
}
const TOWN_SUFFIX = / (town|city|plantation|gore|grant|location|purchase|township|unorganized territory|unorganized)$/;
const townKey = value => placeKey(value).replace(TOWN_SUFFIX, '');
const COUNTY_SUFFIX = / (county|parish|borough|census area|municipality|municipio|city and borough|planning region|island|district)$/;

// Text from a ZIP entry: UTF-8 when valid, otherwise Windows-1252 (older Geography files).
function decodeText(buffer) {
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(buffer); } catch { text = new TextDecoder('windows-1252').decode(buffer); }
    return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

// CSV rows one at a time (quoted fields may hold commas, quotes and line breaks),
// so a 30 MB table is never held as hundreds of thousands of arrays at once.
function* csvRows(text) {
    let row = [], field = '', quoted = false, start = 0;
    for (let i = 0; i < text.length; i++) {
        const char = text.charCodeAt(i);
        if (quoted) {
            if (char === 34) {
                if (text.charCodeAt(i + 1) === 34) { field += text.slice(start, i + 1); i++; start = i + 1; }
                else { field += text.slice(start, i); quoted = false; start = i + 1; }
            }
        } else if (char === 34 && field === '' && start === i) { quoted = true; start = i + 1; }
        else if (char === 44) { row.push(field + text.slice(start, i)); field = ''; start = i + 1; }
        else if (char === 10 || char === 13) {
            row.push(field + text.slice(start, i)); field = '';
            if (char === 13 && text.charCodeAt(i + 1) === 10) i++;
            start = i + 1;
            if (row.some(value => value !== '')) yield row;
            row = [];
        }
    }
    row.push(field + text.slice(start));
    if (row.some(value => value !== '')) yield row;
}
function table(text, required, name) {
    const rows = csvRows(text);
    const header = (rows.next().value || []).map(value => value.trim().toLowerCase().replace(/[^a-z0-9]/g, ''));
    // "title|soctitle": the first spelling present; "?description": optional.
    const names = required.map(spec => spec.replace(/^\?/, '').split('|'));
    const index = Object.fromEntries(names.map(options => [options[0], options.map(option => header.indexOf(option)).find(position => position >= 0) ?? -1]));
    const missing = required.filter((spec, i) => !spec.startsWith('?') && index[names[i][0]] < 0);
    if (missing.length) throw new Error(`${name}: missing column ${missing.join(', ')}`);
    return { rows, index, has: column => header.includes(column), column: column => header.indexOf(column) };
}

// ── Finding and reading the published files ─────────────────────────────────
// Each table row on the FLAG page: wage year, the date it was last updated, and the ZIP link.
function discoverReleases(html, base = PAGE_URL) {
    const found = new Map();
    for (const row of String(html).match(/<tr\b[\s\S]*?<\/tr>/gi) || []) {
        const href = row.match(/href\s*=\s*"([^"]+\.zip)"/i)?.[1];
        if (!href) continue;
        const url = new URL(href.replace(/&amp;/g, '&'), base);
        // Only DOL's own files (or the page's own host, for a local test copy).
        if (url.origin !== new URL(base).origin && (url.protocol !== 'https:' || !/(^|\.)dol\.gov$/i.test(url.hostname))) continue;
        const id = decodeURIComponent(url.pathname.split('/').pop()).replace(/\.zip$/i, '');
        const years = id.match(/(\d{4})-(\d{2})/);
        if (!years || Number(years[2]) !== (Number(years[1]) + 1) % 100) continue;
        const wageYear = Number(years[1]);
        const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(match => plain(match[1]));
        found.set(id, { id, wageYear, label: labelOf(wageYear), url: url.href, updatedOn: cells.map(longDate).find(Boolean) || null });
    }
    return [...found.values()].sort((a, b) => b.wageYear - a.wageYear || String(b.updatedOn).localeCompare(String(a.updatedOn)));
}

async function fetchChecked(url, fetcher, options = {}) {
    const response = await fetcher(url, { ...options, headers: { 'User-Agent': USER_AGENT }, signal: options.signal || AbortSignal.timeout(120000) });
    if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}`);
    return response;
}
async function download(url, fetcher) {
    const response = await fetchChecked(url, fetcher);
    const length = Number(response.headers.get('content-length'));
    if (length > MAX_DOWNLOAD) throw new Error(`${url} is larger than expected (${length} bytes)`);
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > MAX_DOWNLOAD) throw new Error(`${url} is larger than expected (${buffer.length} bytes)`);
    return buffer;
}

const ENTRIES = { alc: 'ALC_Export.csv', edc: 'EDC_Export.csv', geography: 'Geography.csv', occupations: 'oes_soc_occs.csv', crosswalk: 'xwalk_plus.csv' };
async function readArchive(buffer) {
    const archive = await unzipper.Open.buffer(buffer);
    const files = {};
    for (const entry of archive.files) {
        if (entry.type !== 'File' || /(^|\/)__MACOSX\//.test(entry.path)) continue;
        const base = entry.path.split('/').pop().toLowerCase();
        const key = Object.keys(ENTRIES).find(name => ENTRIES[name].toLowerCase() === base);
        if (!key || files[key]) continue;
        if (entry.uncompressedSize > MAX_ENTRY) throw new Error(`${entry.path} is larger than expected`);
        // Read when needed, so only one large table's text is in memory at a time.
        files[key] = async () => decodeText(await entry.buffer());
    }
    for (const key of ['alc', 'geography', 'occupations']) if (!files[key]) throw new Error(`The wage archive has no ${ENTRIES[key]}`);
    return files;
}

// ── Parsing one release ─────────────────────────────────────────────────────
const NUMBER = /^\d+(?:\.\d+)?$/;
// One area's row, kept compact: "geoLevel,level1,level2,level3,level4,mean,flag".
function parseLadder(text, name, warnings) {
    const { rows, index, column } = table(text, ['area', 'soccode', 'geolvl', 'level1', 'level2', 'level3', 'level4', 'average'], name);
    const labelIndex = column('label'), labelled = labelIndex >= 0;
    const bySoc = new Map(), areas = new Set();
    let count = 0, invalid = 0, duplicates = 0;
    const examples = [];
    for (const row of rows) {
        const area = row[index.area]?.trim(), soc = row[index.soccode]?.trim(), level = row[index.geolvl]?.trim() ?? '';
        const values = ['level1', 'level2', 'level3', 'level4', 'average'].map(column => row[index[column]]?.trim() ?? '');
        const label = labelled ? (row[labelIndex] ?? '').trim() : '';
        if (!/^\d{5,7}$/.test(area) || !/^\d{2}-\d{4}$/.test(soc) || !/^[1-4]?$/.test(level) || values.some(value => value !== '' && !NUMBER.test(value))) {
            invalid++; if (examples.length < 5) examples.push(row.join(',').slice(0, 120)); continue;
        }
        // Files before July 2022 have no Label column; their yearly-only rows hold values above $1,000.
        let flag = labelled ? (label ? LABEL_CODES[label.toLowerCase()] || 'U' : '') : (values.some(value => value !== '' && Number(value) > 1000) ? 'A' : '');
        if (flag === 'U') warnings.add(`${name}: unrecognized label "${label.slice(0, 40)}"`);
        if (!bySoc.has(soc)) bySoc.set(soc, Object.create(null));
        const cells = bySoc.get(soc);
        if (cells[area]) { duplicates++; continue; }
        cells[area] = [level, ...values, flag].join(',');
        areas.add(area); count++;
    }
    if (invalid > Math.max(10, count * 0.001)) throw new Error(`${name}: ${invalid} rows could not be read, for example: ${examples.join(' | ')}`);
    if (invalid) warnings.add(`${name}: skipped ${invalid} unreadable rows (${examples[0]})`);
    if (duplicates) warnings.add(`${name}: ignored ${duplicates} repeated area and occupation rows`);
    return { bySoc, count, areas: areas.size };
}

// Area code → name, state, county FIPS codes and (New England before July 2025) towns.
function parseGeography(text, warnings, countyList = [...geo.counties.values()]) {
    const { rows, index } = table(text, ['area', 'areaname', 'stateab', 'countytownname'], 'Geography.csv');
    const counties = new Map(), byState = new Map();
    for (const county of countyList) {
        const key = placeKey(county.name), bare = key.replace(COUNTY_SUFFIX, '');
        for (const variant of [key, bare, key.replaceAll(' ', ''), bare.replaceAll(' ', '')]) counties.set(county.state + '|' + variant, county.fips);
        byState.set(county.state, [...(byState.get(county.state) || []), county.fips]);
    }
    const areas = Object.create(null), unmatched = [];
    for (const row of rows) {
        const code = row[index.area]?.trim(), state = row[index.stateab]?.trim().toUpperCase(), place = row[index.countytownname]?.trim() || '';
        if (!/^\d{5,7}$/.test(code) || !/^[A-Z]{2}$/.test(state)) continue;
        const area = areas[code] ||= { name: (row[index.areaname] || '').trim(), state, states: [], counties: [], towns: [] };
        if (!area.states.includes(state)) area.states.push(state);
        const key = placeKey(place);
        const bare = key.replace(COUNTY_SUFFIX, '');
        const fips = [key, bare, key.replaceAll(' ', ''), bare.replaceAll(' ', '')].map(variant => counties.get(state + '|' + variant)).find(Boolean);
        if (fips) { if (!area.counties.includes(fips)) area.counties.push(fips); continue; }
        if (NEW_ENGLAND.has(state) && TOWN_SUFFIX.test(key)) { area.towns.push(state + '|' + townKey(place)); continue; }
        // Territories listed by village (Guam) belong to their only county-equivalent.
        if (byState.get(state)?.length === 1) { const only = byState.get(state)[0]; if (!area.counties.includes(only)) area.counties.push(only); continue; }
        unmatched.push(`${place}, ${state}`);
    }
    if (unmatched.length) warnings.add(`Geography.csv: ${unmatched.length} places not matched to a county (${unmatched.slice(0, 6).join('; ')})`);
    return { areas, unmatched };
}

function parseOccupations(text) {
    const occupations = new Map();
    const occ = table(text, ['soccode', 'title|soctitle', '?description|socdefinition'], 'oes_soc_occs.csv');
    for (const row of occ.rows) {
        const soc = row[occ.index.soccode]?.trim();
        if (/^\d{2}-\d{4}$/.test(soc)) occupations.set(soc, { title: (row[occ.index.title] || '').trim(), description: occ.index.description >= 0 ? (row[occ.index.description] || '').trim() : '' });
    }
    return occupations;
}
// O*NET-SOC codes whose wages this release publishes under a different OEWS code.
function parseAliases(text, published) {
    const aliases = Object.create(null);
    if (!text) return aliases;
    const walk = table(text, ['oessoccode', 'trunconetcode'], 'xwalk_plus.csv');
    for (const row of walk.rows) {
        const oes = row[walk.index.oessoccode]?.trim(), onet = row[walk.index.trunconetcode]?.trim();
        if (/^\d{2}-\d{4}$/.test(oes) && /^\d{2}-\d{4}$/.test(onet) && oes !== onet && published.has(oes) && !published.has(onet) && !aliases[onet]) aliases[onet] = oes;
    }
    return aliases;
}
// A real ALC table has about 450,000 rows, 530 areas and 850 occupations.
const MINIMUM = { rows: 100000, areas: 400, occupations: 500 };
function checkComplete(alc, minimum = MINIMUM) {
    if (alc.count < minimum.rows || alc.areas < minimum.areas || alc.bySoc.size < minimum.occupations)
        throw new Error(`ALC_Export.csv looks incomplete: ${alc.count} rows, ${alc.areas} areas, ${alc.bySoc.size} occupations`);
}

// ── Storing ─────────────────────────────────────────────────────────────────
async function ensureWageIndexes(db) {
    await db.collection(WAGES).createIndex({ release: 1, key: 1 }, { name: 'release_key' });
    await db.collection(AREAS).createIndex({ release: 1 }, { name: 'release' });
}

// Writes the release under a new key, then switches the release to it, so readers
// never see a half-written table; the previous key's documents are removed last.
// The all-industry table is written before the ACWIA table is read, and each
// file's text is released once parsed, so only one large table is held at a time.
async function importRelease(db, meta, files, { sha256, now = new Date(), minimum }) {
    const key = `${meta.id}@${sha256.slice(0, 12)}`;
    const warnings = new Set();
    const text = async name => typeof files[name] === 'function' ? files[name]() : files[name];
    const { areas, unmatched } = parseGeography(await text('geography'), warnings);
    const descriptions = parseOccupations(await text('occupations'));
    const docFor = soc => ({ key, release: meta.id, soc, title: descriptions.get(soc)?.title || geo.occupationTitle(soc) || soc, description: descriptions.get(soc)?.description || '' });
    const write = operations => db.collection(WAGES).bulkWrite(operations, { ordered: false });
    let alc = parseLadder(await text('alc'), 'ALC_Export.csv', warnings);
    checkComplete(alc, minimum);
    const missingAreas = new Set();
    for (const cells of alc.bySoc.values()) for (const code in cells) if (!areas[code]) missingAreas.add(code);
    if (missingAreas.size) warnings.add(`ALC_Export.csv: ${missingAreas.size} area codes are not in Geography.csv (${[...missingAreas].slice(0, 5).join(', ')})`);
    const aliases = parseAliases(await text('crosswalk'), alc.bySoc);
    const socs = new Set(alc.bySoc.keys()), counts = { alc: alc.count, edc: 0 };
    const alcEntries = [...alc.bySoc];
    alc = null;
    for (let i = 0; i < alcEntries.length; i += 50)
        await write(alcEntries.slice(i, i + 50).map(([soc, cells]) => ({ replaceOne: { filter: { _id: `${key}|${soc}` }, replacement: { _id: `${key}|${soc}`, ...docFor(soc), alc: cells, edc: {} }, upsert: true } })));
    alcEntries.length = 0;
    if (files.edc) {
        let edc = parseLadder(await text('edc'), 'EDC_Export.csv', warnings);
        counts.edc = edc.count;
        const edcEntries = [...edc.bySoc];
        edc = null;
        for (let i = 0; i < edcEntries.length; i += 50)
            await write(edcEntries.slice(i, i + 50).map(([soc, cells]) => {
                socs.add(soc);
                return { updateOne: { filter: { _id: `${key}|${soc}` }, update: { $set: { edc: cells }, $setOnInsert: { ...docFor(soc), alc: {} } }, upsert: true } };
            }));
    }
    const sorted = [...socs].sort();
    Object.assign(counts, { occupations: sorted.length, areas: Object.keys(areas).length });
    await db.collection(AREAS).replaceOne({ _id: key }, { _id: key, key, release: meta.id, areas, unmatched }, { upsert: true });
    const previous = await db.collection(RELEASES).findOne({ _id: meta.id }, { projection: { versions: 1 } });
    const version = { key, sha256, updatedOn: meta.updatedOn, importedAt: now };
    await db.collection(RELEASES).replaceOne({ _id: meta.id }, {
        _id: meta.id, key, wageYear: meta.wageYear, label: meta.label, url: meta.url, updatedOn: meta.updatedOn,
        etag: meta.etag || null, lastModified: meta.lastModified || null, bytes: meta.bytes || null, sha256,
        counts, warnings: [...warnings], aliases, occupations: sorted.map(soc => [soc, descriptions.get(soc)?.title || geo.occupationTitle(soc) || soc]),
        importedAt: now, checkedAt: now, versions: [...(previous?.versions || []).filter(item => item.key !== key), version].slice(-10),
    }, { upsert: true });
    await db.collection(WAGES).deleteMany({ release: meta.id, key: { $ne: key } });
    await db.collection(AREAS).deleteMany({ release: meta.id, key: { $ne: key } });
    clearWageCache();
    return { key, counts, warnings: [...warnings] };
}

// Checks FLAG and imports each release whose file is new or has changed.
async function runWageImport(db, { fetcher = fetch, pageUrl = PAGE_URL, force = false, only = null, log = () => {}, now = () => new Date(), minimum } = {}) {
    const html = await (await fetchChecked(pageUrl, fetcher)).text();
    const found = discoverReleases(html, pageUrl).filter(item => !only || only.includes(item.label) || only.includes(item.id));
    if (!found.length) throw new Error('No OFLC wage files were found on the FLAG download page');
    await ensureWageIndexes(db);
    const results = [];
    for (const meta of found) {
        const stored = await db.collection(RELEASES).findOne({ _id: meta.id }, { projection: { sha256: 1, etag: 1, lastModified: 1, url: 1, updatedOn: 1 } });
        let etag = null, lastModified = null;
        try {
            const head = await fetchChecked(meta.url, fetcher, { method: 'HEAD', signal: AbortSignal.timeout(30000) });
            etag = head.headers.get('etag'); lastModified = head.headers.get('last-modified');
        } catch (error) { log({ event: 'head-failed', release: meta.id, error: error.message }); }
        const same = stored && stored.url === meta.url && stored.updatedOn === meta.updatedOn;
        if (!force && same && ((etag && stored.etag === etag) || (!etag && lastModified && stored.lastModified === lastModified))) {
            await db.collection(RELEASES).updateOne({ _id: meta.id }, { $set: { checkedAt: now() } });
            results.push({ release: meta.id, status: 'unchanged' }); log({ event: 'unchanged', release: meta.id }); continue;
        }
        let buffer = await download(meta.url, fetcher);
        const sha256 = crypto.createHash('sha256').update(buffer).digest('hex'), bytes = buffer.length;
        if (!force && stored?.sha256 === sha256) {
            await db.collection(RELEASES).updateOne({ _id: meta.id }, { $set: { checkedAt: now(), etag, lastModified, updatedOn: meta.updatedOn, url: meta.url } });
            clearWageCache();
            results.push({ release: meta.id, status: 'unchanged' }); log({ event: 'unchanged', release: meta.id, sha256 }); continue;
        }
        const files = await readArchive(buffer);
        buffer = null;
        const result = await importRelease(db, { ...meta, etag, lastModified, bytes }, files, { sha256, now: now(), minimum });
        results.push({ release: meta.id, status: 'imported', ...result.counts, warnings: result.warnings.length });
        log({ event: 'imported', release: meta.id, ...result.counts, warnings: result.warnings });
    }
    return results;
}

// ── Reading ─────────────────────────────────────────────────────────────────
const releaseCache = new BoundedCache({ capacity: 1, ttlMs: 10 * 60 * 1000 });
const areaCache = new BoundedCache({ capacity: 16, ttlMs: 30 * 60 * 1000 });
const socCache = new BoundedCache({ capacity: 256, ttlMs: 30 * 60 * 1000 });
function clearWageCache() { releaseCache.clear(); areaCache.clear(); socCache.clear(); }
const unavailable = message => Object.assign(new Error(message), { status: 503 });
const invalid = message => Object.assign(new Error(message), { status: 400 });

// Newest first. Within a wage year, the first release starts July 1 and a later,
// separately named file (for example tables issued under a new rule) starts on its update date.
async function listReleases(db) {
    return releaseCache.get('all', async () => {
        const docs = await db.collection(RELEASES).find({}, { projection: { versions: 0, warnings: 0 }, maxTimeMS: 5000 }).toArray();
        const byYear = new Map();
        for (const doc of docs) byYear.set(doc.wageYear, [...(byYear.get(doc.wageYear) || []), doc]);
        for (const [wageYear, list] of byYear) {
            list.sort((a, b) => String(a.updatedOn).localeCompare(String(b.updatedOn)));
            list.forEach((doc, index) => {
                const start = `${wageYear}-07-01`;
                doc.effectiveFrom = index === 0 || !doc.updatedOn || doc.updatedOn < start ? start : doc.updatedOn;
                doc.end = `${wageYear + 1}-06-30`;
                doc.socSet = new Set(doc.occupations.map(([soc]) => soc));
            });
        }
        return docs.sort((a, b) => b.wageYear - a.wageYear || b.effectiveFrom.localeCompare(a.effectiveFrom));
    });
}
const publicRelease = release => release && ({ id: release._id, label: release.label, wageYear: release.wageYear, effectiveFrom: release.effectiveFrom, end: release.end,
    updatedOn: release.updatedOn, url: release.url, importedAt: release.importedAt });

// The table in effect on a date, or null outside the published wage years.
function releaseFor(releases, date) {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) return null;
    const day = isoDate(date), wageYear = wageYearOf(date);
    return releases.find(release => release.wageYear === wageYear && release.effectiveFrom <= day) || null;
}
// The current table of a wage year ("2025-26").
const releaseOfYear = (releases, label) => releases.find(release => release.label === label) || null;
// One release per wage year (the latest in effect), oldest first, for history.
function yearlyReleases(releases) {
    const seen = new Set();
    return releases.filter(release => !seen.has(release.wageYear) && seen.add(release.wageYear)).reverse();
}

async function areaIndex(db, release) {
    return areaCache.get(release.key, async () => {
        const doc = await db.collection(AREAS).findOne({ _id: release.key }, { maxTimeMS: 5000 });
        if (!doc) throw unavailable('The wage tables are being updated. Please try again shortly.');
        const byCounty = new Map(), byTown = new Map();
        for (const [code, area] of Object.entries(doc.areas)) {
            for (const fips of area.counties) byCounty.set(fips, [...(byCounty.get(fips) || []), code]);
            for (const town of area.towns) byTown.set(town, code);
        }
        return { areas: doc.areas, byCounty, byTown };
    });
}
async function socDoc(db, release, soc) {
    return socCache.get(release.key + '|' + soc, () => db.collection(WAGES).findOne({ _id: release.key + '|' + soc }, { maxTimeMS: 5000 }));
}

// Codes to try for an occupation in a release: as reported, its SOC 2018 successor,
// the release's own alias, and older codes that became it (2021-22 uses SOC 2010).
const predecessors = new Map();
for (const [older, newer] of Object.entries(occupationData.successors || {})) predecessors.set(newer, [...(predecessors.get(newer) || []), older]);
function occupationIn(release, value) {
    const raw = String(value ?? '').match(/^(\d{2})-?(\d{4})/);
    if (!raw) return null;
    const reported = `${raw[1]}-${raw[2]}`, modern = geo.occupationCode(reported);
    const tries = [...new Set([reported, modern, ...(predecessors.get(modern) || [])])];
    for (const code of tries) {
        for (const candidate of [code, release.aliases?.[code]]) {
            if (candidate && release.socSet.has(candidate)) return { soc: candidate, reported, exact: candidate === reported };
        }
    }
    return null;
}

const toNumber = value => value === '' || value == null ? null : Number(value);
const cents = value => Math.round(value * 100) / 100;
const roundCents = value => value == null ? null : cents(value);
// A stored row as hourly and yearly levels.
function decodeCell(text) {
    if (!text) return null;
    const [level, l1, l2, l3, l4, mean, flag = ''] = text.split(',');
    const yearlyOnly = flag === 'A';
    const raw = [l1, l2, l3, l4].map(toNumber);
    const levels = raw.every(value => value != null && value > 0) ? raw : null;
    const meanValue = toNumber(mean);
    const hourly = value => value == null ? null : yearlyOnly ? cents(value / HOURS) : value;
    const yearly = value => value == null ? null : yearlyOnly ? value : cents(value * HOURS);
    return { geoLevel: toNumber(level), flag: FLAGS[flag] || null, unit: yearlyOnly ? 'year' : 'hour',
        hourly: levels && levels.map(hourly), yearly: levels && levels.map(yearly), meanHourly: hourly(meanValue), meanYearly: yearly(meanValue) };
}

// The highest level a yearly wage meets (0 = below Level I), with $1 allowed for rounding.
function levelMet(yearly, levels) {
    if (!Number.isFinite(yearly) || !levels) return null;
    return levels.reduce((met, threshold, index) => yearly + 1 >= threshold ? index + 1 : met, 0);
}
// Which level a reported prevailing wage equals, compared in its own pay period.
function matchLevel(value, unit, cell) {
    if (!cell || !Number.isFinite(value)) return null;
    const hourly = /^h/i.test(String(unit ?? '').trim()), yearly = geo.annualize(value, unit);
    if (!hourly && yearly == null) return null;
    const same = (hour, year) => hourly ? Math.abs(value - hour) <= 0.005 : Math.abs(yearly - year) <= 2;
    for (let i = 0; cell.hourly && i < 4; i++) if (same(cell.hourly[i], cell.yearly[i])) return i + 1;
    if (cell.meanHourly != null && same(cell.meanHourly, cell.meanYearly)) return 'mean';
    return null;
}

// Resolves a place to the release's area: a chosen area code, a New England town,
// a ZIP's county, a county code, or a reported county name.
// "Boston-Cambridge-Newton, MA-NH" → "boston": links New England's town-based areas
// (before July 2025) to the county-based metro areas that replaced them.
const principalCity = name => placeKey(String(name).split(',')[0].split('-')[0]);
function resolveArea(index, { area, counties = [], zip, county, countyName, city, state, areaName, areaStates = [] }) {
    if (area && index.areas[area]) return { code: area, basis: 'area' };
    if (state && city && index.byTown.size) {
        const code = index.byTown.get(state + '|' + townKey(city));
        if (code) return { code, basis: 'town' };
    }
    const fromZip = zip ? geo.zipPlace(zip, state)?.county : null;
    let fips = fromZip || county || null, basis = fromZip ? 'zip' : county ? 'county' : null;
    if (!fips && countyName && state) {
        const key = placeKey(countyName).replace(COUNTY_SUFFIX, '');
        fips = [...geo.counties.values()].find(item => item.state === state && placeKey(item.name).replace(COUNTY_SUFFIX, '') === key)?.fips || null;
        basis = 'county-name';
    }
    const codes = fips ? index.byCounty.get(fips) : null;
    if (codes?.length) return { code: codes[0], basis, ambiguous: codes.length > 1 };
    // An area chosen in another release, through the counties it covered.
    const votes = new Map();
    for (const item of counties) for (const code of index.byCounty.get(item) || []) votes.set(code, (votes.get(code) || 0) + 1);
    const best = [...votes].sort((a, b) => b[1] - a[1])[0];
    if (best) return { code: best[0], basis: 'counties' };
    if (areaName) {
        const principal = principalCity(areaName);
        const found = Object.entries(index.areas).find(([code, item]) => code.length === 5 && principalCity(item.name) === principal && item.states.some(value => areaStates.includes(value)));
        if (found) return { code: found[0], basis: 'principal-city' };
    }
    return null;
}
const areaInfo = (index, code, extra = {}) => {
    const area = index.areas[code];
    return area ? { code, name: area.name, state: area.state, states: area.states, metro: code.length === 5, ...extra } : null;
};

// The ladders for an occupation and place in one release.
async function wagesIn(db, release, soc, place) {
    const occupation = occupationIn(release, soc);
    if (!occupation) return { release, missing: 'occupation' };
    const index = await areaIndex(db, release);
    const resolved = resolveArea(index, place);
    if (!resolved) return { release, missing: 'area', towns: index.byTown.size > 0 && NEW_ENGLAND.has(place.state || '') };
    const doc = await socDoc(db, release, occupation.soc);
    if (!doc) return { release, missing: 'occupation' };
    const alc = decodeCell(doc.alc?.[resolved.code]), edc = decodeCell(doc.edc?.[resolved.code]);
    if (!alc && !edc) return { release, missing: 'row', area: areaInfo(index, resolved.code, resolved) };
    return { release, occupation: { ...occupation, title: doc.title, description: doc.description }, area: areaInfo(index, resolved.code, resolved),
        counties: index.areas[resolved.code]?.counties || [], alc, edc };
}

// ── Public reads ────────────────────────────────────────────────────────────
async function getWageMeta(db, { today = new Date() } = {}) {
    const releases = await listReleases(db);
    if (!releases.length) throw unavailable('OFLC wage tables have not been imported yet.');
    const current = releaseFor(releases, today) || releases[0];
    return { current: current.label, releases: yearlyReleases(releases).reverse().map(publicRelease), occupations: current.occupations };
}

function parsePlace(value) {
    const match = String(value ?? '').match(/^(zip|county|area):(\d{1,7})$/);
    if (!match) throw invalid('Choose a ZIP code, county or wage area.');
    const [, kind, code] = match;
    if (kind === 'zip') { if (!/^\d{5}$/.test(code)) throw invalid('Enter a five-digit ZIP code.'); return { zip: code }; }
    if (kind === 'county') { if (!geo.counties.has(code)) throw invalid('Unknown county.'); return { county: code, state: geo.counties.get(code).state }; }
    if (code.length < 5) throw invalid('Unknown wage area.');
    return { area: code };
}
const parseSoc = value => { if (!/^\d{2}-\d{4}$/.test(String(value ?? ''))) throw invalid('Choose an occupation (SOC code such as 15-1252).'); return value; };

// Places matching typed text: a ZIP code, counties and OFLC wage areas.
async function searchPlaces(db, query, { today = new Date() } = {}) {
    const text = String(query ?? '').trim().slice(0, 80);
    if (/^\d{5}$/.test(text)) {
        const place = geo.zipPlace(text);
        const county = place && geo.counties.get(place.county);
        return county ? [{ id: `zip:${text}`, kind: 'zip', label: `ZIP ${text}`, detail: `${fixText(county.name)}, ${county.state}` }] : [];
    }
    const words = placeKey(text.replace(/,\s*([A-Za-z]{2})$/, ' $1')).split(' ').filter(Boolean);
    if (!words.length || words.join('').length < 2) return [];
    const releases = await listReleases(db);
    const current = releaseFor(releases, today) || releases[0];
    const index = current ? await areaIndex(db, current) : { areas: {} };
    const matches = name => { const tokens = placeKey(name).split(' '); return words.every(word => tokens.some(token => token.startsWith(word))); };
    const rank = name => placeKey(name).startsWith(words[0]) ? 0 : 1;
    const areas = Object.entries(index.areas).filter(([code, area]) => matches(`${area.name} ${area.states.join(' ')} ${code}`))
        .map(([code, area]) => ({ id: `area:${code}`, kind: 'area', label: area.name, detail: code.length === 5 ? `Metro wage area ${code}` : `Nonmetro wage area ${code}`, rank: rank(area.name) }));
    const counties = [...geo.counties.values()].filter(county => matches(`${county.name} ${county.state} ${geo.states.get(county.state)?.name || ''}`))
        .map(county => ({ id: `county:${county.fips}`, kind: 'county', label: `${fixText(county.name)}, ${county.state}`, detail: 'County', rank: rank(county.name) }));
    return [...areas, ...counties].sort((a, b) => a.rank - b.rank || a.label.localeCompare(b.label)).slice(0, 12).map(({ rank: _rank, ...item }) => item);
}

const ladderOut = cell => cell ? { geoLevel: cell.geoLevel, flag: cell.flag, unit: cell.unit, hourly: cell.hourly, yearly: cell.yearly, meanHourly: cell.meanHourly, meanYearly: cell.meanYearly } : null;

// The checker: one occupation and place, the chosen (or current) wage year, and every year's ladder.
async function lookupWages(db, { soc, place, year, today = new Date() }) {
    soc = parseSoc(soc);
    const location = parsePlace(place);
    if (year != null && !/^\d{4}-\d{2}$/.test(year)) throw invalid('Unknown wage year.');
    const releases = await listReleases(db);
    if (!releases.length) throw unavailable('OFLC wage tables have not been imported yet.');
    const release = year ? releaseOfYear(releases, year) : releaseFor(releases, today) || releases[0];
    if (!release) throw invalid('Unknown wage year.');
    const main = await wagesIn(db, release, soc, location);
    const anchor = { ...location, counties: main.counties || [], areaName: main.area?.name, areaStates: main.area?.states || [] };
    const history = [];
    for (const item of yearlyReleases(releases)) {
        const result = item.key === release.key ? main : await wagesIn(db, item, soc, anchor);
        history.push({ label: item.label, wageYear: item.wageYear, missing: result.missing || null, area: result.area || null,
            occupation: result.occupation ? { soc: result.occupation.soc, exact: result.occupation.soc === soc } : null, alc: ladderOut(result.alc), edc: ladderOut(result.edc) });
    }
    const county = location.zip ? geo.counties.get(geo.zipPlace(location.zip)?.county) : location.county ? geo.counties.get(location.county) : null;
    const areaName = location.area && !main.area ? (await areaIndex(db, release)).areas[location.area]?.name : null;
    const placeLabel = location.zip ? `ZIP ${location.zip}${county ? ` · ${fixText(county.name)}, ${county.state}` : ''}` : county ? `${fixText(county.name)}, ${county.state}` : main.area?.name || areaName || place;
    return { release: publicRelease(release), place: { id: place, label: placeLabel }, missing: main.missing || null, occupation: main.occupation || null, area: main.area || null,
        alc: ladderOut(main.alc), edc: ladderOut(main.edc), history };
}

// Every area's ladder for one occupation: the "same salary elsewhere" table.
async function compareAreas(db, { soc, year, today = new Date() }) {
    soc = parseSoc(soc);
    const releases = await listReleases(db);
    if (!releases.length) throw unavailable('OFLC wage tables have not been imported yet.');
    const release = year ? releaseOfYear(releases, year) : releaseFor(releases, today) || releases[0];
    if (!release) throw invalid('Unknown wage year.');
    const occupation = occupationIn(release, soc);
    if (!occupation) return { release: publicRelease(release), occupation: null, rows: [] };
    const [doc, index] = await Promise.all([socDoc(db, release, occupation.soc), areaIndex(db, release)]);
    const rows = Object.keys({ ...doc.alc, ...doc.edc }).map(code => {
        const area = index.areas[code], alc = decodeCell(doc.alc[code]), edc = decodeCell(doc.edc[code]);
        return { code, name: area?.name || code, state: area?.state || null, metro: code.length === 5, geoLevel: alc?.geoLevel ?? null,
            alc: alc?.yearly?.map(Math.round) || null, alcFlag: alc?.flag || null, edc: edc?.yearly?.map(Math.round) || null, edcFlag: edc?.flag || null };
    });
    return { release: publicRelease(release), occupation: { soc: occupation.soc, title: doc.title }, rows };
}

// ── Case context ────────────────────────────────────────────────────────────
const CASE_FIELDS = {
    h1b: { offer: 'WAGE_RATE_OF_PAY_FROM', offerTo: 'WAGE_RATE_OF_PAY_TO', offerUnit: 'WAGE_UNIT_OF_PAY', pw: ['PREVAILING_WAGE', 'PREVAILING_WAGE_1'],
        pwUnit: ['PW_UNIT_OF_PAY', 'PW_UNIT_OF_PAY_1'], level: ['PW_WAGE_LEVEL', 'PW_WAGE_LEVEL_1'], county: ['WORKSITE_COUNTY', 'WORKSITE_COUNTY_1'],
        tableYear: ['PW_OES_YEAR', 'PW_OES_YEAR_1'], dates: ['RECEIVED_DATE', 'DECISION_DATE'] },
    pwd: { pw: ['PWD_WAGE_RATE'], pwUnit: ['PWD_UNIT_OF_PAY'], level: ['PWD_OES_WAGE_LEVEL'], source: ['PWD_WAGE_SOURCE'], county: ['PRIMARY_WORKSITE_COUNTY'],
        dates: ['DETERMINATION_DATE', 'PREVAIL_WAGE_DETERM_DATE', 'RECEIVED_DATE'] },
    perm: { offer: 'JOB_OPP_WAGE_FROM', offerTo: 'JOB_OPP_WAGE_TO', offerUnit: 'JOB_OPP_WAGE_PER', pw: ['PW_WAGE', 'PW_AMOUNT_9089'], pwUnit: ['PW_UNIT_OF_PAY', 'PW_UNIT_OF_PAY_9089'],
        level: ['PWD_OES_WAGE_LEVEL'], county: ['PRIMARY_WORKSITE_COUNTY', 'WORKSITE_COUNTY'], pwDates: ['PW_DETERMINATION_DATE', 'PW_DETERM_DATE'], dates: ['RECEIVED_DATE', 'DECISION_DATE'] },
};
const LINKED_PWD_FIELDS = ['CASE_NUMBER', 'PWD_WAGE_RATE', 'PWD_UNIT_OF_PAY', 'PWD_OES_WAGE_LEVEL', 'PWD_WAGE_SOURCE', 'DETERMINATION_DATE', 'PREVAIL_WAGE_DETERM_DATE',
    'RECEIVED_DATE', 'PRIMARY_WORKSITE_POSTAL_CODE', 'PRIMARY_WORKSITE_CITY', 'PRIMARY_WORKSITE_STATE', 'PRIMARY_WORKSITE_COUNTY', 'PWD_SOC_CODE'];
function caseProjection(program) {
    const config = CASE_FIELDS[program], fields = geo.fields[program];
    const names = [...fields.zip, ...fields.city, ...fields.state, ...fields.soc, ...Object.values(config).flat(), 'JOB_OPP_PWD_NUMBER', 'CASE_NUMBER'];
    return Object.fromEntries([...new Set(names)].map(name => [name, 1]));
}
const first = (record, names) => names.map(name => record[name]).find(value => value != null && value !== '' && !(typeof value === 'string' && !value.trim()));
const asDate = value => { const date = value instanceof Date ? value : typeof value === 'string' ? new Date(value) : null; return date && !Number.isNaN(date.getTime()) ? date : null; };
const asNumber = value => { const number = typeof value === 'number' ? value : Number(String(value ?? '').replace(/[$,\s]/g, '')); return value != null && value !== '' && Number.isFinite(number) && number > 0 ? number : null; };
// "7/1/2025 - 6/30/2026" → 2025.
function tableYear(value) {
    const match = String(value ?? '').match(/(\d{1,2})\/\d{1,2}\/(\d{4})\s*[-–]\s*\d{1,2}\/\d{1,2}\/(\d{4})/);
    return match && Number(match[1]) === 7 && Number(match[3]) === Number(match[2]) + 1 ? Number(match[2]) : null;
}

async function caseWageContext(db, record, program, { today = new Date() } = {}) {
    const config = CASE_FIELDS[program], fields = geo.fields[program];
    const releases = await listReleases(db);
    if (!releases.length) return { available: false, reason: 'no-tables' };
    let linked = null;
    if (program === 'perm' && typeof record.JOB_OPP_PWD_NUMBER === 'string' && record.JOB_OPP_PWD_NUMBER.trim()) {
        linked = await db.collection('cases').findOne({ CASE_NUMBER: record.JOB_OPP_PWD_NUMBER.trim() },
            { projection: Object.fromEntries(LINKED_PWD_FIELDS.map(name => [name, 1])), maxTimeMS: 3000 }).catch(() => null);
    }
    const soc = first(record, fields.soc) || linked?.PWD_SOC_CODE;
    const state = geo.stateCode(first(record, fields.state)) || geo.stateCode(linked?.PRIMARY_WORKSITE_STATE);
    const place = { zip: geo.zipCode(first(record, fields.zip)) || geo.zipCode(linked?.PRIMARY_WORKSITE_POSTAL_CODE), state,
        city: first(record, fields.city) || linked?.PRIMARY_WORKSITE_CITY, countyName: first(record, config.county) || linked?.PRIMARY_WORKSITE_COUNTY };
    // Which wage year's table applies.
    let release = null, basis = null;
    const reportedYear = config.tableYear ? tableYear(first(record, config.tableYear)) : null;
    if (reportedYear != null) { release = yearlyReleases(releases).find(item => item.wageYear === reportedYear) || null; basis = { kind: 'reported', field: 'PW_OES_YEAR', wageYear: reportedYear }; }
    if (!release) {
        const pwdDate = linked ? asDate(linked.DETERMINATION_DATE) || asDate(linked.PREVAIL_WAGE_DETERM_DATE) : config.pwDates ? asDate(first(record, config.pwDates)) : null;
        const own = config.dates.map(name => [name, asDate(record[name])]).find(([, date]) => date);
        const [field, date] = pwdDate ? [linked ? 'linked PWD determination' : 'PW_DETERMINATION_DATE', pwdDate] : own || [null, null];
        if (!date) return { available: false, reason: 'no-date' };
        release = releaseFor(releases, date);
        basis = { kind: pwdDate || program === 'pwd' ? 'determination' : 'filing', field, date: isoDate(date) };
        if (!release) return { available: false, reason: date < new Date(`${Math.min(...releases.map(item => item.wageYear))}-07-01`) ? 'before-coverage' : 'not-published', basis,
            coverage: { from: `${Math.min(...releases.map(item => item.wageYear))}-07-01` } };
    }
    if (!soc) return { available: false, reason: 'no-occupation', release: publicRelease(release), basis };
    let wages = await wagesIn(db, release, soc, place);
    // New England before July 2025 was listed by town: without a matching town, find the
    // metro through the newest (county-based) table and link it by its principal city.
    if (wages.missing === 'area' && release.key !== releases[0].key) {
        const reference = await wagesIn(db, releases[0], soc, place);
        if (reference.area) wages = await wagesIn(db, release, soc, { ...place, counties: reference.counties, areaName: reference.area.name, areaStates: reference.area.states });
    }
    if (wages.missing) return { available: false, reason: wages.missing === 'area' ? (wages.towns ? 'needs-town' : 'no-area') : 'no-occupation-row', release: publicRelease(release), basis, area: wages.area || null };
    // The reported prevailing wage, matched against both ladders (and the neighbouring years).
    const ownPw = asNumber(first(record, config.pw));
    const pwValue = ownPw ?? asNumber(linked?.PWD_WAGE_RATE);
    const pwUnit = (ownPw != null ? first(record, config.pwUnit) : linked?.PWD_UNIT_OF_PAY) || null;
    const reportedLevel = first(record, config.level) || linked?.PWD_OES_WAGE_LEVEL || null;
    let match = null;
    if (pwValue != null) {
        for (const ladder of LADDERS) { const level = matchLevel(pwValue, pwUnit, wages[ladder]); if (level) { match = { ladder, level, label: release.label }; break; } }
        if (!match) {
            for (const other of yearlyReleases(releases).filter(item => Math.abs(item.wageYear - release.wageYear) === 1)) {
                const near = await wagesIn(db, other, soc, place);
                for (const ladder of LADDERS) { const level = !near.missing && matchLevel(pwValue, pwUnit, near[ladder]); if (level) { match = { ladder, level, label: other.label }; break; } }
                if (match) break;
            }
        }
    }
    const ladder = match?.ladder === 'edc' && match.label === release.label ? 'edc' : 'alc';
    const shown = wages[ladder] || wages.alc || wages.edc;
    const offerFrom = config.offer ? asNumber(record[config.offer]) : null;
    const offerUnit = config.offer ? record[config.offerUnit] || null : null;
    const offerYearly = offerFrom != null ? roundCents(geo.annualize(offerFrom, offerUnit)) : null;
    const offerLevel = levelMet(offerYearly, shown?.yearly);
    return {
        available: true, release: publicRelease(release), basis, ladder,
        occupation: { soc: wages.occupation.soc, reported: wages.occupation.reported, exact: wages.occupation.exact, title: wages.occupation.title },
        area: wages.area, alc: ladderOut(wages.alc), edc: ladderOut(wages.edc),
        prevailingWage: pwValue != null ? { value: pwValue, unit: pwUnit, yearly: roundCents(geo.annualize(pwValue, pwUnit)), reportedLevel, source: first(record, config.source || []) || linked?.PWD_WAGE_SOURCE || null,
            fromLinkedPwd: ownPw == null ? linked.CASE_NUMBER : null, match } : null,
        offer: offerFrom != null ? { from: offerFrom, to: config.offerTo ? asNumber(record[config.offerTo]) : null, unit: offerUnit, yearly: offerYearly, level: offerLevel,
            next: offerLevel != null && offerLevel < 4 && shown?.yearly ? { level: offerLevel + 1, yearly: shown.yearly[offerLevel], gap: Math.max(0, cents(shown.yearly[offerLevel] - offerYearly)) } : null } : null,
        // The weighted lottery enters an offer below Level I once, as Level I, when another valid wage source supports it.
        lotteryEntries: program === 'h1b' && offerLevel != null ? Math.max(1, offerLevel) : null,
    };
}

async function getWageStatus(db) {
    const releases = await listReleases(db).catch(() => []);
    return releases.length ? { latest: releases[0].label, releases: yearlyReleases(releases).length, importedAt: releases.map(item => item.importedAt).sort().pop(), checkedAt: releases.map(item => item.checkedAt).sort().pop() } : null;
}

module.exports = {
    PAGE_URL, RELEASES, WAGES, AREAS, discoverReleases, readArchive, decodeText, csvRows, parseLadder, parseGeography, parseOccupations, parseAliases, importRelease, runWageImport,
    ensureWageIndexes, listReleases, fixText, releaseFor, releaseOfYear, yearlyReleases, occupationIn, decodeCell, levelMet, matchLevel, resolveArea, tableYear, placeKey, townKey,
    getWageMeta, searchPlaces, lookupWages, compareAreas, caseProjection, caseWageContext, getWageStatus, clearWageCache, parsePlace,
};
