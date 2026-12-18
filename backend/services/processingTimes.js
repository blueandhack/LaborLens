// How long DOL takes to issue prevailing wage determinations (PWD) and to decide PERM
// labor certifications, from two public sources:
//
//   - DOL's FLAG processing times page. Once a month (data through the first of the
//     month) it gives the receipt month each PWD queue is working on, the PWD requests
//     still waiting by receipt month, the PERM reconsideration queue, and the average
//     days PERM analyst review took over the last 30, 90 and 180 days. A daily job reads
//     it; an unchanged page only records the check.
//   - The imported disclosure records: the days from receipt to decision of every case
//     decided in each calendar month. They change only when an import does.
//
// FLAG's case status search sits behind a CAPTCHA and FLAG accounts are for the filer's
// own use, so LaborLens never looks up individual cases; pages link to that search.
const { createHash } = require('node:crypto');
const { hintFor } = require('./indexHints');
const { indexNames, programs } = require('./searchConfig');

const SOURCE_URL = process.env.FLAG_PROCESSING_TIMES_URL || 'https://flag.dol.gov/processingtimes';
const CASE_STATUS_URL = 'https://flag.dol.gov/case-status-search';
const COLLECTION = 'dol_processing_times';
const FLAG_ID = 'flag', DISCLOSURE_ID = 'disclosures';
const SCHEMA_VERSION = 1;
const HISTORY_LIMIT = 120;
const PWD_QUEUES = ['PERM', 'H-1B', 'H-2B', 'CW-1'];

// ---------------------------------------------------------------- FLAG page

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = text => String(text).replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (match, name) => {
    if (name[0] !== '#') return ENTITIES[name.toLowerCase()] ?? match;
    const code = name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return Number.isInteger(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : match;
});
// A cell's text, keeping its paragraphs and line breaks as separate lines.
const cellText = html => decode(String(html).replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<[^>]*>/g, ' '))
    .split('\n').map(line => line.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
const plain = html => cellText(html).replace(/\n/g, ' ');

// Every table with its caption, its rows of cell text, and the text between it and the
// previous table (where DOL puts each section's heading and "as of" date).
function readTables(html) {
    const clean = String(html).replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '');
    const found = [];
    let last = 0;
    for (const match of clean.matchAll(/<table\b[\s\S]*?<\/table>/gi)) {
        const body = match[0];
        found.push({
            before: plain(clean.slice(last, match.index)),
            caption: plain(body.match(/<caption\b[^>]*>([\s\S]*?)<\/caption>/i)?.[1] || ''),
            rows: [...body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)]
                .map(row => [...row[1].matchAll(/<t([hd])\b[^>]*>([\s\S]*?)<\/t\1>/gi)].map(cell => cellText(cell[2]))),
        });
        last = match.index + body.length;
    }
    return found;
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
// "August 2026" or "Sept. 2026" → "2026-08"; a dash or blank cell → null.
function parseMonth(text) {
    const value = String(text ?? '').trim();
    if (/^(-+|—|n\/?a)?$/i.test(value)) return null;
    const match = value.match(/^([a-z]{3,9})\.?,?\s+(\d{4})$/i);
    const index = match ? MONTHS.findIndex(name => name.startsWith(match[1].toLowerCase())) : -1;
    if (index < 0) throw new Error(`Unexpected month "${value}"`);
    return `${match[2]}-${String(index + 1).padStart(2, '0')}`;
}
// The last "(as of 11/30/2026)" in a piece of text, as "2026-11-30".
function parseAsOf(text) {
    const matches = [...String(text).matchAll(/as of\s+(\d{1,2})\/(\d{1,2})\/(\d{4})/gi)];
    const match = matches.at(-1);
    if (!match) return null;
    const [month, day, year] = [Number(match[1]), Number(match[2]), Number(match[3])];
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) throw new Error(`Unexpected date "${match[0]}"`);
    return date.toISOString().slice(0, 10);
}
// A count of requests. DOL has written a thousands separator as a period ("2.242"); a
// count cannot be fractional, so that is read as 2,242 and reported as a warning.
function parseCount(text, warnings, where) {
    const value = String(text ?? '').replace(/\s+/g, '');
    if (/^\d{1,3}(,\d{3})*$|^\d+$/.test(value)) return Number(value.replace(/,/g, ''));
    if (/^\d{1,3}(\.\d{3})+$/.test(value)) {
        warnings.push(`${where}: read "${value}" as ${value.replace(/\./g, ',')} (a period used as the thousands separator)`);
        return Number(value.replace(/\./g, ''));
    }
    throw new Error(`${where}: unexpected count "${text}"`);
}
const queueName = text => {
    const value = String(text).replace(/\s+/g, ' ').trim();
    return PWD_QUEUES.find(queue => queue.toLowerCase() === value.toLowerCase()) || value;
};
const headerIndex = (table, test) => table.rows.findIndex(row => test(row.map(cell => cell.toLowerCase())));
// "H-1B: September 2026" lines in one cell.
const queueLines = (cell, where) => String(cell || '').split('\n').map(line => line.match(/^([^:]+):\s*(.*)$/)).filter(Boolean)
    .map(([, queue, month]) => { try { return { queue: queueName(queue), month: parseMonth(month) }; } catch (error) { throw new Error(`${where}: ${error.message}`); } });

function parseProcessingTimesPage(html) {
    const tables = readTables(html);
    const warnings = [];
    const pwd = { asOf: null, queues: [], redeterminations: [], centerDirectorReviews: [], remaining: [] };
    const perm = { asOf: null, queues: [], averageDaysAsOf: null, averageDays: [] };
    let section = null;
    for (const table of tables) {
        if (/prevailing wage determination processing times/i.test(table.before)) section = 'pwd';
        else if (/perm processing times/i.test(table.before) || /perm processing times/i.test(table.caption)) section = 'perm';
        else if (/(h-2a|h-2b|cw-1) processing times/i.test(table.before)) section = null;

        const queueHeader = headerIndex(table, row => row.includes('processing queue') && row.some(cell => /oews receipt date/.test(cell)));
        if (queueHeader >= 0) {
            pwd.asOf = parseAsOf(table.before);
            const columns = table.rows[queueHeader].map(cell => cell.toLowerCase());
            const oews = columns.findIndex(cell => /^oews receipt date/.test(cell)), other = columns.findIndex(cell => /non-oews receipt date/.test(cell));
            for (const row of table.rows.slice(queueHeader + 1)) {
                const name = row[0] || '';
                if (/^redeterminations?$/i.test(name)) pwd.redeterminations = queueLines(row[1], 'PWD redeterminations');
                else if (/^center director reviews?$/i.test(name)) pwd.centerDirectorReviews = queueLines(row[1], 'PWD center director reviews');
                else if (name) pwd.queues.push({ queue: queueName(name), oews: parseMonth(row[oews]), nonOews: other >= 0 ? parseMonth(row[other]) : null });
            }
            continue;
        }
        const remainingHeader = headerIndex(table, row => row.some(cell => /^receipt month/.test(cell)) && row.some(cell => /^remaining requests/.test(cell)));
        if (remainingHeader >= 0 && section === 'pwd') {
            const queue = queueName(table.rows.slice(0, remainingHeader).flat()[0] || '');
            if (!PWD_QUEUES.includes(queue)) { warnings.push(`Skipped a remaining-requests table for "${queue}"`); continue; }
            pwd.remaining.push({ queue, months: table.rows.slice(remainingHeader + 1).filter(row => row[0])
                .map(row => ({ month: parseMonth(row[0]), count: parseCount(row[1], warnings, `PWD ${queue} ${row[0]}`) })) });
            continue;
        }
        const averageHeader = headerIndex(table, row => row.some(cell => /reporting period/.test(cell)) && row.some(cell => /calendar days/.test(cell)));
        if (averageHeader >= 0) {
            perm.averageDaysAsOf = parseAsOf(table.caption) || parseAsOf(table.before);
            const rows = table.rows.slice(averageHeader + 1).map(row => row.length >= 3 ? row : ['', ...row]);
            // DOL centres the queue name ("Analyst Review") on the middle of its rows, so
            // rows above the first name belong to it too.
            let queue = rows.find(row => row[0])?.[0] || 'All';
            for (const row of rows) {
                const [label, period, days] = row;
                if (label) queue = label;
                const periodDays = Number(String(period).match(/last\s+(\d+)\s+days/i)?.[1]);
                const value = Number(String(days).replace(/[,\s]/g, ''));
                if (!periodDays || !Number.isFinite(value) || value <= 0 || value > 3650) throw new Error(`PERM average days: unexpected row "${row.join(' | ')}"`);
                perm.averageDays.push({ queue, periodDays, days: value });
            }
            continue;
        }
        const permQueueHeader = headerIndex(table, row => row.includes('processing queue'));
        if (permQueueHeader >= 0 && section === 'perm') {
            perm.asOf = parseAsOf(table.before) || perm.asOf;
            for (const row of table.rows.slice(permQueueHeader + 1)) if (row[0]) perm.queues.push({ queue: row[0], month: parseMonth(row[1]) });
        }
    }
    // Every average must belong to a named queue, and DOL's analyst review figures lead.
    if (!pwd.asOf || !pwd.queues.some(row => row.queue === 'PERM' && row.oews)) throw new Error('The PWD processing queue table is missing or changed');
    if (!perm.averageDaysAsOf || !perm.averageDays.length) throw new Error('The PERM average processing days table is missing or changed');
    if (!pwd.remaining.length) warnings.push('No PWD remaining-requests tables were found');
    if (!perm.queues.length) warnings.push('No PERM processing queue table was found');
    // A queue month after the page's own date would be a misreading.
    const latest = month => month && month > (pwd.asOf || '').slice(0, 7);
    for (const row of [...pwd.queues.flatMap(item => [item.oews, item.nonOews]), ...pwd.remaining.flatMap(item => item.months.map(entry => entry.month))])
        if (latest(row)) throw new Error(`A PWD receipt month (${row}) is after the page's date (${pwd.asOf})`);
    return { pwd, perm, warnings };
}

const digest = parsed => createHash('sha256').update(JSON.stringify({ pwd: parsed.pwd, perm: parsed.perm })).digest('hex');

// Stores a parsed page. An unchanged page only records the check; a changed one is
// kept with a short history, from which the page shows how fast each queue moves.
async function importProcessingTimes(db, parsed, { url = SOURCE_URL, now = new Date() } = {}) {
    const collection = db.collection(COLLECTION);
    const sha256 = digest(parsed);
    const current = await collection.findOne({ _id: FLAG_ID }, { projection: { sha256: 1 } });
    if (current?.sha256 === sha256) {
        await collection.updateOne({ _id: FLAG_ID }, { $set: { checkedAt: now } });
        cached = null;
        return { changed: false, sha256 };
    }
    await collection.updateOne({ _id: FLAG_ID }, {
        $set: { url, sha256, pwd: parsed.pwd, perm: parsed.perm, warnings: parsed.warnings, checkedAt: now, changedAt: now },
        $push: { history: { $each: [{ sha256, changedAt: now, pwdAsOf: parsed.pwd.asOf, permAsOf: parsed.perm.averageDaysAsOf,
            pwdQueues: parsed.pwd.queues, permAverageDays: parsed.perm.averageDays }], $slice: -HISTORY_LIMIT } },
    }, { upsert: true });
    cached = null;
    return { changed: true, sha256, previous: current?.sha256 || null };
}

// ---------------------------------------------------------------- Disclosure records

const MONTHS_BACK = { perm: 36, pwd: 24 };
const MIN_CASES = 30;
const MAX_DAYS = 3650;
const DECIDED = {
    perm: ['CERTIFIED', 'CERTIFIED-EXPIRED', 'CERTIFIED - EXPIRED', 'DENIED'],
    pwd: ['DETERMINATION ISSUED'],
};
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const monthKey = date => date.toISOString().slice(0, 7);
const monthStart = (year, month) => new Date(Date.UTC(year, month, 1));

// The PWD queue of a visa class, as FLAG groups them (E-3 and H-1B1 are H-1B requests).
const pwdQueue = { $switch: { branches: [
    { case: { $regexMatch: { input: '$visa', regex: /^PERM/ } }, then: 'PERM' },
    { case: { $regexMatch: { input: '$visa', regex: /^(H-1B|E-3)/ } }, then: 'H-1B' },
    { case: { $regexMatch: { input: '$visa', regex: /^H-2B/ } }, then: 'H-2B' },
    { case: { $regexMatch: { input: '$visa', regex: /^CW-1/ } }, then: 'CW-1' },
], default: 'Other' } };

// One month of decisions, counted by queue and by whole days waited. Grouping by day
// keeps the result small and lets the percentiles be exact.
function monthPipeline(program, from, to) {
    const date = programs[program].date;
    const text = field => ({ $cond: [{ $eq: [{ $type: field }, 'string'] }, field, ''] });
    return [
        { $match: { [date]: { $gte: from, $lt: to } } },
        { $project: { _id: 0, decided: '$' + date, received: '$RECEIVED_DATE', status: '$CASE_STATUS', ...(program === 'pwd' ? { visa: '$VISA_CLASS' } : {}) } },
        { $match: { status: { $type: 'string' } } },
        { $set: { status: { $toUpper: { $trim: { input: '$status' } } } } },
        { $match: { status: { $in: DECIDED[program] } } },
        { $set: {
            ...(program === 'pwd' ? { visa: { $toUpper: { $trim: { input: text('$visa') } } } } : {}),
            days: { $cond: [{ $and: [{ $eq: [{ $type: '$received' }, 'date'] }, { $eq: [{ $type: '$decided' }, 'date'] }] },
                { $dateDiff: { startDate: '$received', endDate: '$decided', unit: 'day', timezone: 'UTC' } }, null] },
        } },
        { $group: {
            _id: { queue: program === 'pwd' ? pwdQueue : 'PERM', days: { $cond: [{ $and: [{ $gte: ['$days', 0] }, { $lte: ['$days', MAX_DAYS] }] }, '$days', null] } },
            count: { $sum: 1 },
        } },
    ];
}

// Exact percentiles (nearest rank) from a list of [days, count] pairs.
function summarize(histogram) {
    const sorted = histogram.filter(([days]) => days !== null).sort((a, b) => a[0] - b[0]);
    const measured = sorted.reduce((sum, [, count]) => sum + count, 0);
    const unmeasured = histogram.filter(([days]) => days === null).reduce((sum, [, count]) => sum + count, 0);
    const summary = { count: measured + unmeasured, measured, unmeasured, p10: null, p25: null, p50: null, p75: null, p90: null, mean: null };
    if (measured < MIN_CASES) return summary;
    const at = share => { const rank = Math.ceil(share * measured); let seen = 0; for (const [days, count] of sorted) { seen += count; if (seen >= rank) return days; } return sorted.at(-1)[0]; };
    Object.assign(summary, { p10: at(0.1), p25: at(0.25), p50: at(0.5), p75: at(0.75), p90: at(0.9),
        mean: Math.round(sorted.reduce((sum, [days, count]) => sum + days * count, 0) / measured) });
    return summary;
}

async function latestDecision(Model, program, now) {
    const date = programs[program].date;
    const [row] = await Model.collection.find({ [date]: { $type: 'date', $lte: now } }, { projection: { _id: 0, [date]: 1 } })
        .sort({ [date]: -1, _id: 1 }).hint(await hintFor(Model.collection, indexNames.recent)).limit(1).toArray();
    return row?.[date] || null;
}

async function computeProgram(Model, program, { now = new Date(), signal, pause = 150 } = {}) {
    const latest = await latestDecision(Model, program, now);
    if (!latest) return { latestDecision: null, queues: {} };
    const hint = await hintFor(Model.collection, indexNames.recent);
    const lastMonth = monthStart(latest.getUTCFullYear(), latest.getUTCMonth());
    const queues = {};
    // Month by month, so each read is short and the database cache is not flooded at once.
    for (let back = MONTHS_BACK[program] - 1; back >= 0; back--) {
        signal?.throwIfAborted();
        const from = monthStart(lastMonth.getUTCFullYear(), lastMonth.getUTCMonth() - back);
        const to = monthStart(from.getUTCFullYear(), from.getUTCMonth() + 1);
        const rows = await Model.collection.aggregate(monthPipeline(program, from, to < now ? to : now), {
            hint, maxTimeMS: 120000, allowDiskUse: false, comment: 'laborlens-processing-times', signal,
        }).toArray();
        const byQueue = {};
        for (const row of rows) (byQueue[row._id.queue] ||= []).push([row._id.days, row.count]);
        for (const [queue, histogram] of Object.entries(byQueue)) {
            if (queue === 'Other') continue;
            // DOL's quarterly files end on the last day of a month; a latest month that ends
            // early (a partial file) is marked so the page does not read it as a full month.
            const incomplete = back === 0 && latest.getUTCDate() < 25;
            (queues[queue] ||= []).push({ month: monthKey(from), ...summarize(histogram), ...(incomplete ? { incomplete: true } : {}) });
        }
        if (program === 'pwd' && back && pause) await sleep(pause);
    }
    return { latestDecision: latest.toISOString().slice(0, 10), queues };
}

async function importRevisions(db) {
    const states = await db.collection('search_insights').find({ _id: { $in: ['pwd', 'perm'] } }, { projection: { revision: 1 } }).toArray();
    return Object.fromEntries(['pwd', 'perm'].map(program => [program, states.find(state => state._id === program)?.revision ?? 0]));
}

// Recomputes the disclosure summary when an import has changed PWD or PERM records.
async function refreshDisclosureTimes(db, models, { force = false, now = new Date(), signal, pause } = {}) {
    const collection = db.collection(COLLECTION);
    const revisions = await importRevisions(db);
    const stored = await collection.findOne({ _id: DISCLOSURE_ID }, { projection: { revisions: 1, schemaVersion: 1 } });
    if (!force && stored?.schemaVersion === SCHEMA_VERSION && stored.revisions?.pwd === revisions.pwd && stored.revisions?.perm === revisions.perm)
        return { unchanged: true, revisions };
    const perm = await computeProgram(models.perm, 'perm', { now, signal, pause });
    const pwd = await computeProgram(models.pwd, 'pwd', { now, signal, pause });
    const summary = { schemaVersion: SCHEMA_VERSION, revisions, generatedAt: now, minCases: MIN_CASES, perm, pwd };
    await collection.replaceOne({ _id: DISCLOSURE_ID }, summary, { upsert: true });
    cached = null;
    return { unchanged: false, revisions, perm: { latestDecision: perm.latestDecision, months: perm.queues.PERM?.length || 0 },
        pwd: { latestDecision: pwd.latestDecision, queues: Object.fromEntries(Object.entries(pwd.queues).map(([queue, months]) => [queue, months.length])) } };
}

// ---------------------------------------------------------------- Reading

let cached = null;
async function getProcessingTimes(db) {
    if (cached && cached.expires > Date.now()) return cached.value;
    const [flag, disclosures] = await Promise.all([
        db.collection(COLLECTION).findOne({ _id: FLAG_ID }, { maxTimeMS: 2000 }),
        db.collection(COLLECTION).findOne({ _id: DISCLOSURE_ID }, { maxTimeMS: 2000 }),
    ]);
    const value = {
        source: { url: flag?.url || SOURCE_URL, caseStatusUrl: CASE_STATUS_URL, checkedAt: flag?.checkedAt || null, changedAt: flag?.changedAt || null },
        flag: flag ? { pwd: flag.pwd, perm: flag.perm } : null,
        // One entry per distinct PWD date, oldest first, for the pace of each queue.
        history: flag?.history ? [...new Map(flag.history.map(entry => [entry.pwdAsOf, { pwdAsOf: entry.pwdAsOf, permAsOf: entry.permAsOf,
            pwdQueues: entry.pwdQueues, permAverageDays: entry.permAverageDays }])).values()].sort((a, b) => a.pwdAsOf.localeCompare(b.pwdAsOf)) : [],
        disclosures: disclosures ? { generatedAt: disclosures.generatedAt, minCases: disclosures.minCases, perm: disclosures.perm, pwd: disclosures.pwd } : null,
    };
    cached = { value, expires: Date.now() + 5 * 60 * 1000 };
    return value;
}

module.exports = {
    COLLECTION, SOURCE_URL, CASE_STATUS_URL, parseProcessingTimesPage, importProcessingTimes, refreshDisclosureTimes,
    getProcessingTimes, summarize, monthPipeline, parseMonth, parseAsOf, clearProcessingTimesCache: () => { cached = null; },
};
