// H-1B cap lottery results by fiscal year. USCIS keeps one table of registration
// and selection counts on its H-1B Electronic Registration Process page (one row
// per cap fiscal year since FY 2021) and states a few more figures in the text
// around it. The weekly import reads that page; facts USCIS gives only in alerts
// (selection rounds, the date the cap was reached) are kept by hand in
// data/h1b-lottery.json.
const { createHash } = require('node:crypto');
const curated = require('../data/h1b-lottery.json');

const COLLECTION = 'uscis_h1b_lottery', DOC_ID = 'registrations';
const SOURCE_URL = process.env.USCIS_LOTTERY_URL || 'https://www.uscis.gov/working-in-the-united-states/temporary-workers/h-1b-specialty-occupations/h-1b-electronic-registration-process';
const FIRST_YEAR = 2021;

// ---------------------------------------------------------------- Parsing

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ndash: '–', mdash: '—' };
const text = html => String(html)
    .replace(/<\/?(?:br|p|li|ul|ol|div|h\d|tr|td|th|table|section)\b[^>]*>/gi, ' ').replace(/<[^>]+>/g, '')
    .replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (match, name) => name[0] === '#'
        ? String.fromCodePoint(name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : Number(name.slice(1)))
        : ENTITIES[name.toLowerCase()] ?? match)
    .replace(/\s+/g, ' ').trim();

const cells = row => [...row.matchAll(/<t([hd])\b[^>]*>([\s\S]*?)<\/t\1>/gi)].map(match => text(match[2]));

// Columns are found by their headings, so a reordered or renamed table still
// reads correctly, and a table that no longer has one of them is refused.
const COLUMNS = {
    fiscalYear: heading => /fiscal year/.test(heading),
    totalRegistrations: heading => /^total registrations/.test(heading),
    eligibleRegistrations: heading => /^eligible registrations\W*$/.test(heading),
    eligibleSingle: heading => /eligible registrations.*no other/.test(heading),
    eligibleMultiple: heading => /eligible registrations.*multiple/.test(heading),
    selectedRegistrations: heading => /^selected registrations/.test(heading),
};

const count = (value, label) => {
    const cleaned = String(value).replace(/[,\s*]/g, '');
    if (!/^\d+$/.test(cleaned)) throw new Error(`${label}: "${value}" is not a count`);
    return Number(cleaned);
};

function parseTable(html) {
    const tables = [...html.matchAll(/<table\b[\s\S]*?<\/table>/gi)].map(match => match[0]);
    for (const table of tables) {
        const rows = [...table.matchAll(/<tr\b[\s\S]*?<\/tr>/gi)].map(match => cells(match[0]));
        if (rows.length < 2) continue;
        const headings = rows[0].map(heading => heading.toLowerCase());
        const index = Object.fromEntries(Object.entries(COLUMNS).map(([key, test]) => [key, headings.findIndex(test)]));
        if (index.fiscalYear < 0 || index.selectedRegistrations < 0) continue;
        const missing = Object.keys(COLUMNS).filter(key => index[key] < 0);
        if (missing.length) throw new Error(`The registration table no longer has the columns ${missing.join(', ')} (headings: ${rows[0].join(' | ')})`);
        const years = rows.slice(1).filter(row => row.length >= headings.length).map(row => {
            const fiscalYear = count(row[index.fiscalYear], 'Fiscal year');
            const entry = { fiscalYear };
            for (const key of Object.keys(COLUMNS)) if (key !== 'fiscalYear') entry[key] = count(row[index[key]], `FY ${fiscalYear} ${key}`);
            return entry;
        });
        return { years, headings: rows[0] };
    }
    throw new Error('No registration table was found on the page.');
}

// Sentences such as "The number of unique employers for FY 2026 (approximately
// 57,600) was comparable to the number for FY 2025 (approximately 52,700)."
function parseApproximations(html) {
    const prose = text(html.replace(/<table\b[\s\S]*?<\/table>/gi, ' '));
    const found = { employers: {}, beneficiaries: {} };
    for (const sentence of prose.split(/(?<=[.;])\s+/)) {
        const key = /unique employers/i.test(sentence) ? 'employers' : /unique beneficiar/i.test(sentence) ? 'beneficiaries' : null;
        if (!key) continue;
        for (const match of sentence.matchAll(/FY\s?(\d{4})\s*\((?:approximately|about|roughly)?\s*([\d,]+)\)/gi)) {
            found[key][match[1]] ??= Number(match[2].replace(/,/g, ''));
        }
    }
    return found;
}

// Throws when the page cannot be read with confidence; the stored table then stays in place.
function parseLotteryPage(html) {
    const { years, headings } = parseTable(html);
    const warnings = [];
    const seen = new Set();
    for (const year of years) {
        const label = `FY ${year.fiscalYear}`;
        if (year.fiscalYear < FIRST_YEAR || year.fiscalYear > new Date().getUTCFullYear() + 2) throw new Error(`${label} is outside the expected range.`);
        if (seen.has(year.fiscalYear)) throw new Error(`${label} appears twice.`);
        seen.add(year.fiscalYear);
        if (year.eligibleRegistrations > year.totalRegistrations) throw new Error(`${label}: more eligible than total registrations.`);
        if (year.selectedRegistrations > year.eligibleRegistrations) throw new Error(`${label}: more selected than eligible registrations.`);
        if (year.eligibleSingle + year.eligibleMultiple !== year.eligibleRegistrations) warnings.push(`${label}: single and multiple registrations do not add up to the eligible count.`);
    }
    for (let fiscalYear = FIRST_YEAR; fiscalYear <= 2026; fiscalYear++) {
        if (!seen.has(fiscalYear)) throw new Error(`FY ${fiscalYear} is missing from the registration table.`);
    }
    years.sort((a, b) => a.fiscalYear - b.fiscalYear);
    return { years, approximations: parseApproximations(html), headings, warnings };
}

// ---------------------------------------------------------------- Import

const digest = parsed => createHash('sha256').update(JSON.stringify({ years: parsed.years, approximations: parsed.approximations })).digest('hex');

// Stores a parsed page. An unchanged table only records the check.
async function importLottery(db, parsed, { url = SOURCE_URL, now = new Date() } = {}) {
    const collection = db.collection(COLLECTION);
    const sha256 = digest(parsed);
    const current = await collection.findOne({ _id: DOC_ID }, { projection: { sha256: 1 } });
    if (current?.sha256 === sha256) {
        await collection.updateOne({ _id: DOC_ID }, { $set: { checkedAt: now } });
        return { changed: false, sha256, years: parsed.years.length };
    }
    await collection.updateOne({ _id: DOC_ID }, {
        $set: { url, sha256, years: parsed.years, approximations: parsed.approximations, headings: parsed.headings, warnings: parsed.warnings, checkedAt: now, changedAt: now },
        $push: { history: { $each: [{ sha256, changedAt: now, years: parsed.years.map(year => year.fiscalYear) }], $slice: -10 } },
    }, { upsert: true });
    return { changed: true, sha256, years: parsed.years.length, previous: current?.sha256 || null };
}

// ---------------------------------------------------------------- Reading

const ratio = (part, whole) => Number.isFinite(part) && whole > 0 ? part / whole : null;

// One row per fiscal year: USCIS's counts, the hand-kept facts, and the rates derived from them.
function buildYears(stored, notes = curated) {
    const official = new Map((stored?.years || []).map(year => [year.fiscalYear, year]));
    const fiscalYears = [...new Set([...official.keys(), ...Object.keys(notes.years).map(Number)])].sort((a, b) => a - b);
    return fiscalYears.map((fiscalYear, position) => {
        const counts = official.get(fiscalYear) || null;
        const extra = notes.years[fiscalYear] || {};
        const beneficiaries = stored?.approximations?.beneficiaries?.[fiscalYear] ?? extra.beneficiaries ?? null;
        const employers = stored?.approximations?.employers?.[fiscalYear] ?? extra.employers ?? null;
        const previous = official.get(fiscalYears[position - 1]);
        return {
            fiscalYear,
            official: Boolean(counts),
            totalRegistrations: counts?.totalRegistrations ?? null,
            eligibleRegistrations: counts?.eligibleRegistrations ?? null,
            eligibleSingle: counts?.eligibleSingle ?? null,
            eligibleMultiple: counts?.eligibleMultiple ?? null,
            selectedRegistrations: counts?.selectedRegistrations ?? null,
            selectionRate: counts ? ratio(counts.selectedRegistrations, counts.eligibleRegistrations) : null,
            multipleShare: counts ? ratio(counts.eligibleMultiple, counts.eligibleRegistrations) : null,
            eligibleChange: counts && previous ? ratio(counts.eligibleRegistrations - previous.eligibleRegistrations, previous.eligibleRegistrations) : null,
            beneficiaries,
            employers,
            selectedBeneficiaries: extra.selectedBeneficiaries ?? null,
            beneficiarySelectionRate: ratio(extra.selectedBeneficiaries, beneficiaries),
            method: extra.method || null,
            registration: extra.registration || null,
            rounds: extra.rounds || [],
            capReached: extra.capReached || null,
            preliminary: extra.preliminary || null,
            notes: extra.notes || [],
            sources: extra.sources || [],
        };
    });
}

async function getLotteryOverview(db) {
    const stored = await db.collection(COLLECTION).findOne({ _id: DOC_ID }, { projection: { history: 0, headings: 0 } });
    const years = buildYears(stored);
    return {
        available: Boolean(stored?.years?.length),
        source: { url: stored?.url || SOURCE_URL, checkedAt: stored?.checkedAt || null, changedAt: stored?.changedAt || null },
        reviewed: curated.reviewed,
        methods: curated.methods,
        weightedEstimate: curated.weightedEstimate || null,
        forecast: curated.forecast || null,
        years,
    };
}

module.exports = { COLLECTION, DOC_ID, SOURCE_URL, parseLotteryPage, importLottery, buildYears, getLotteryOverview, text };
