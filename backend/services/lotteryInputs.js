// Inputs for the H-1B lottery odds estimator that come from the DOL H-1B LCA
// disclosures LaborLens already holds:
//  - which occupation (SOC) codes employers used for a job title, and
//  - what one employer offered for one occupation on its recent H-1B LCAs.
// Both read through existing search indexes (job title, employer name), are
// bounded by a time limit and a row limit, and are cached in memory.
const { programs, indexNames } = require('./searchConfig');
const { hintFor } = require('./indexHints');
const { annualize } = require('./geo');
const { resolveIdentity } = require('./employers');
const { BoundedCache } = require('./boundedCache');

const HOUR = 3600 * 1000;
const titleCache = new BoundedCache({ capacity: 500, ttlMs: 12 * HOUR });
const payCache = new BoundedCache({ capacity: 300, ttlMs: 12 * HOUR });
const config = programs.h1b;
const TITLE_ROWS = 3000, PAY_ROWS = 20000;
const badRequest = message => Object.assign(new Error(message), { status: 400 });
// Uncached employer reads can take several seconds for the largest sponsors, so
// only a few run at once; the rest are asked to try again.
const MAX_PAY_LOADS = 2;
let payLoads = 0;

// Job titles are stored lowercased in JOB_TITLE_LOWER; match that form.
function normalizeTitle(input) {
    if (typeof input !== 'string') throw badRequest('Missing job title');
    const title = input.toLowerCase().replace(/\s+/g, ' ').trim();
    if (title.length < 2 || title.length > 100) throw badRequest('Job titles are 2 to 100 characters');
    return title;
}

// "15-1252.00" or "15-1252" → "15-1252"; anything else → null.
function socOf(value) {
    const match = /^\s*(\d{2}-\d{4})(?:\.\d{2})?\s*$/.exec(String(value ?? ''));
    return match ? match[1] : null;
}

function normalizeSoc(input) {
    const soc = socOf(input);
    if (!soc) throw badRequest('Invalid occupation code');
    return soc;
}

// The first day of the federal fiscal year `back` years before the current one
// (FY N runs October 1 of N−1 to September 30 of N).
function fiscalYearStart(now, back) {
    const year = now.getUTCFullYear() + (now.getUTCMonth() >= 9 ? 1 : 0) - back;
    return new Date(Date.UTC(year - 1, 9, 1));
}

// Counts by occupation, most used first.
function rankOccupations(rows, limit = 6) {
    const counts = new Map();
    for (const row of rows) {
        const soc = socOf(row.PWD_SOC_CODE) || socOf(row.SOC_CODE);
        if (!soc) continue;
        const entry = counts.get(soc) || { soc, count: 0, titles: new Map() };
        entry.count++;
        const title = typeof row.PWD_SOC_TITLE === 'string' ? row.PWD_SOC_TITLE.trim() : typeof row.SOC_TITLE === 'string' ? row.SOC_TITLE.trim() : '';
        if (title) entry.titles.set(title, (entry.titles.get(title) || 0) + 1);
        counts.set(soc, entry);
    }
    const total = [...counts.values()].reduce((sum, entry) => sum + entry.count, 0);
    return [...counts.values()].sort((a, b) => b.count - a.count || a.soc.localeCompare(b.soc)).slice(0, limit).map(entry => ({
        soc: entry.soc, count: entry.count, share: total ? entry.count / total : 0,
        title: [...entry.titles.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null,
    }));
}

// Which SOC codes employers used on recent H-1B LCAs for this job title: the exact
// title first, then titles that start with it ("software engineer ii").
async function titleOccupations(db, input, { now = new Date() } = {}) {
    const title = normalizeTitle(input);
    return titleCache.get(title, async () => {
        const collection = db.collection(config.collection);
        const since = fiscalYearStart(now, 3);
        const projection = { PWD_SOC_CODE: 1, SOC_CODE: 1, PWD_SOC_TITLE: 1, SOC_TITLE: 1, _id: 0 };
        const hint = await hintFor(collection, indexNames.title);
        const read = filter => collection.find({ ...filter, RECEIVED_DATE: { $gte: since } }, { projection, maxTimeMS: 8000, comment: 'laborlens-lottery-titles' })
            .hint(hint).limit(TITLE_ROWS).toArray();
        let rows = await read({ JOB_TITLE_LOWER: title }), match = 'exact';
        if (rows.length < 50) {
            const prefix = await read({ JOB_TITLE_LOWER: { $gt: title, $lt: title + '￿' } });
            if (prefix.length) { rows = rows.concat(prefix); match = rows.length > prefix.length ? 'exact-and-prefix' : 'prefix'; }
        }
        return { title, match, since: since.toISOString().slice(0, 10), filings: rows.length, limited: rows.length >= TITLE_ROWS, occupations: rankOccupations(rows) };
    });
}

// Evenly spaced percentiles (0, 5, …, 100) of sorted numbers.
function percentiles(sorted, step = 5) {
    if (!sorted.length) return [];
    const points = [];
    for (let p = 0; p <= 100; p += step) {
        const position = (sorted.length - 1) * p / 100, low = Math.floor(position), high = Math.ceil(position);
        points.push(Math.round(sorted[low] + (sorted[high] - sorted[low]) * (position - low)));
    }
    return points;
}

const LEVEL_KEYS = { I: 1, II: 2, III: 3, IV: 4 };
const reportedLevel = value => LEVEL_KEYS[String(value ?? '').trim().toUpperCase().replace(/^LEVEL\s+/, '')] || 0;

// Summary of one employer's certified H-1B LCAs for one occupation since `since`.
function summarizePay(rows, soc) {
    const wages = [], levels = [0, 0, 0, 0, 0];
    let filings = 0, newEmployment = 0;
    for (const row of rows) {
        if ((socOf(row.PWD_SOC_CODE) || socOf(row.SOC_CODE)) !== soc) continue;
        if (!/^certified/i.test(String(row.CASE_STATUS || ''))) continue;
        filings++;
        if (Number(row.NEW_EMPLOYMENT) > 0) newEmployment++;
        levels[reportedLevel(row.PW_WAGE_LEVEL)]++;
        const yearly = annualize(row.WAGE_RATE_OF_PAY_FROM, row.WAGE_UNIT_OF_PAY);
        if (yearly && yearly >= 15000 && yearly <= 2e6) wages.push(yearly);
    }
    wages.sort((a, b) => a - b);
    return {
        filings, newEmployment, wageCount: wages.length, percentiles: percentiles(wages),
        reportedLevels: { 1: levels[1], 2: levels[2], 3: levels[3], 4: levels[4], none: levels[0] },
    };
}

// What an employer offered for an occupation on its certified H-1B LCAs in the
// current and two previous fiscal years (at most the newest 20,000 LCAs).
async function employerPay(db, id, socInput, { now = new Date() } = {}) {
    if (typeof id !== 'string' || !id || id.length > 200) throw badRequest('Missing employer');
    const soc = normalizeSoc(socInput);
    return payCache.get(`${id}\n${soc}`, async () => {
        if (payLoads >= MAX_PAY_LOADS) throw Object.assign(new Error('Employer wages are busy. Please try again in a moment.'), { status: 503 });
        payLoads++;
        try { return await loadEmployerPay(db, id, soc, now); } finally { payLoads--; }
    });
}

async function loadEmployerPay(db, id, soc, now) {
    const identity = await resolveIdentity(db, id);
    if (!identity) return { found: false };
    const keys = identity.keys?.length ? identity.keys : [identity.key];
    const collection = db.collection(config.collection);
    const since = fiscalYearStart(now, 2);
    const rows = await collection.find({ [config.company]: keys.length > 1 ? { $in: keys } : keys[0], RECEIVED_DATE: { $gte: since } }, {
        projection: { PWD_SOC_CODE: 1, SOC_CODE: 1, CASE_STATUS: 1, PW_WAGE_LEVEL: 1, WAGE_RATE_OF_PAY_FROM: 1, WAGE_UNIT_OF_PAY: 1, NEW_EMPLOYMENT: 1, _id: 0 },
        maxTimeMS: 25000, comment: 'laborlens-lottery-employer-pay',
    }).sort({ RECEIVED_DATE: -1, _id: 1 }).hint(await hintFor(collection, indexNames.company)).limit(PAY_ROWS).toArray();
    return {
        found: true, employer: { id: identity._id, name: String(identity.name ?? '').replace(/\s+/g, ' ').trim(), slug: identity.slug || null },
        soc, since: since.toISOString().slice(0, 10), scanned: rows.length, limited: rows.length >= PAY_ROWS, ...summarizePay(rows, soc),
    };
}

module.exports = { titleOccupations, employerPay, normalizeTitle, socOf, fiscalYearStart, rankOccupations, percentiles, summarizePay, reportedLevel };
