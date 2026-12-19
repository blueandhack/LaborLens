// Employment-based Visa Bulletin cutoff dates, from USCIS's "Adjustment of Status Filing
// Charts from the Visa Bulletin" pages.
//
// The State Department publishes the Visa Bulletin each month with two charts: Final
// Action Dates (when a green card can be approved) and Dates for Filing (when an
// application can be filed). travel.state.gov refuses automated requests, so LaborLens
// does not read it. USCIS keeps an official page per bulletin month, open to automated
// readers, that copies the chart USCIS designates for filing adjustment of status
// applications that month: sometimes Final Action Dates, sometimes Dates for Filing. A
// daily job reads USCIS's list of those pages and imports each month once, re-reading the
// newest months in case USCIS corrects them. A month whose page shows only one chart has
// no figures for the other; the page says so instead of filling the gap.
const { createHash } = require('node:crypto');
const { plain, readTables } = require('./htmlTables');

const INDEX_URL = process.env.USCIS_FILING_CHARTS_URL
    || 'https://www.uscis.gov/green-card/green-card-processes-and-procedures/visa-availability-priority-dates/adjustment-of-status-filing-charts-from-the-visa-bulletin';
const STATE_URL = 'https://travel.state.gov/content/travel/en/legal/visa-law0/visa-bulletin.html';
const COLLECTION = 'visa_bulletin';
const INDEX_ID = 'index';
const PARSER_VERSION = 1;
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

// Rows LaborLens keeps (the preferences most workers with a PERM or I-140 wait in) and the
// rows it knowingly skips; any other row label is reported.
const CATEGORIES = [['EB1', /^1st$/i], ['EB2', /^2nd$/i], ['EB3', /^3rd$/i], ['EW', /^other workers?$/i]];
const SKIPPED_ROWS = /^(4th|5th|certain religious|iraqi|afghan|schedule a|\*)/i;
// Areas of chargeability: where a worker was born, as the bulletin groups them.
const COUNTRIES = [
    ['ALL', /all chargeability/i], ['CN', /china/i], ['ESGH', /el salvador|guatemala|honduras/i], ['IN', /^india/i],
    ['MX', /^mexico/i], ['PH', /^philippines/i], ['VN', /^vietnam/i],
];

const monthKey = (year, index) => `${year}-${String(index + 1).padStart(2, '0')}`;
// "December 2026" or "May 2021" (anywhere in a label) → "2026-12".
function monthFromText(text) {
    const match = String(text).match(/\b(january|february|march|april|may|june|july|august|september|october|november|december)\s+(\d{4})\b/i);
    return match ? monthKey(Number(match[2]), MONTHS.indexOf(match[1].toLowerCase())) : null;
}

// The monthly pages USCIS lists, newest month first, from the index page's links.
function parseIndexPage(html, base = INDEX_URL) {
    const months = new Map();
    const warnings = [];
    for (const match of String(html).matchAll(/<a\b[^>]*\bhref="([^"]*when-to-file-your-adjustment-of-status-application[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)) {
        const month = monthFromText(plain(match[2]));
        if (!month) continue;
        // Only USCIS's public site is read (one link has pointed at its editing host).
        const link = new URL(match[1].replace(/&amp;/g, '&'), base);
        if (!/(^|\.)uscis\.gov$/i.test(link.hostname)) { warnings.push(`${month}: skipped a link to ${link.hostname}`); continue; }
        link.protocol = 'https:';
        link.hostname = 'www.uscis.gov';
        const url = link.href;
        if (months.has(month) && months.get(month) !== url) warnings.push(`${month} is listed twice; kept ${months.get(month)}`);
        else months.set(month, url);
    }
    if (months.size < 12) throw new Error(`Found only ${months.size} monthly chart pages on the USCIS index page`);
    return { months: [...months].map(([month, url]) => ({ month, url })).sort((a, b) => b.month.localeCompare(a.month)), warnings };
}

// "01JAN15" → "2015-01-01"; "C" (current) and "U" (unavailable) stay as they are. A
// two-digit year is in this century unless that would put it after the bulletin's year.
function parseCutoff(text, bulletinMonth) {
    const value = String(text ?? '').replace(/[\s*]+/g, '').toUpperCase();
    if (value === 'C' || value === 'U') return value;
    const match = value.match(/^(\d{2})([A-Z]{3})(\d{2})$/);
    const index = match ? MONTHS.findIndex(name => name.slice(0, 3).toUpperCase() === match[2]) : -1;
    if (index < 0) return undefined;
    const bulletinYear = Number(bulletinMonth.slice(0, 4));
    const year = 2000 + Number(match[3]) <= bulletinYear + 1 ? 2000 + Number(match[3]) : 1900 + Number(match[3]);
    const day = Number(match[1]);
    const date = new Date(Date.UTC(year, index, day));
    if (date.getUTCDate() !== day) return undefined;
    return date.toISOString().slice(0, 10);
}

// The chart a table copies, from its caption or the heading just before it.
function chartOf(table) {
    const label = table.caption || table.before.slice(-200);
    if (/final action/i.test(label)) return 'final';
    if (/dates for filing|filing dates/i.test(label)) return 'filing';
    return null;
}

// One monthly page: each employment-based cutoff with the chart it came from. In a month
// whose page splits the chart (January 2020 gave Final Action Dates for some rows and sent
// the rest to Dates for Filing), each cell comes from the first table that fills it.
function parseMonthPage(html, month) {
    const tables = readTables(html);
    const warnings = [];
    const text = plain(String(html).replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ''));
    if (!text.toLowerCase().includes(`${MONTHS[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}`))
        throw new Error(`${month}: the page does not name that month`);
    const cells = {};
    const charts = new Set();
    let columns = null, read = 0, unreadable = 0;
    for (const table of tables) {
        const header = table.rows[0] || [];
        if (!/employment/i.test(header[0] || '')) continue;
        const chart = chartOf(table);
        if (!chart) warnings.push(`${month}: an employment table does not say which chart it is ("${(table.caption || table.before.slice(-80)).trim()}")`);
        const keys = header.slice(1).map(cell => {
            const name = cell.replace(/\s+/g, ' ').replace(/- /g, '-').trim();
            const country = COUNTRIES.find(([, pattern]) => pattern.test(name))?.[0];
            if (!country) throw new Error(`${month}: unexpected column "${name}"`);
            return country;
        });
        columns = columns && columns.length >= keys.length ? columns : keys;
        for (const row of table.rows.slice(1)) {
            const label = String(row[0] || '').replace(/\s+/g, ' ').trim();
            const category = CATEGORIES.find(([, pattern]) => pattern.test(label))?.[0];
            if (!category) {
                if (label && !SKIPPED_ROWS.test(label)) warnings.push(`${month}: skipped the row "${label}"`);
                continue;
            }
            keys.forEach((country, index) => {
                const cell = row[index + 1];
                if (cells[category]?.[country]) return;
                const value = parseCutoff(cell, month);
                read++;
                if (value === undefined) {
                    // "Use Dates for Filing Chart below" defers to the next table.
                    if (!/use .*chart/i.test(cell || '')) { unreadable++; warnings.push(`${month}: could not read ${category} ${country} "${cell ?? ''}"`); }
                    return;
                }
                (cells[category] ||= {})[country] = { value, chart };
                if (chart) charts.add(chart);
            });
        }
    }
    if (!columns) throw new Error(`${month}: no employment-based table`);
    if (unreadable > read / 4) throw new Error(`${month}: ${unreadable} of ${read} cutoffs could not be read`);
    for (const [category] of CATEGORIES.slice(0, 3)) if (!cells[category]?.ALL) throw new Error(`${month}: no ${category} row`);
    return { month, columns, charts: [...charts].sort(), cells, warnings };
}

const digest = parsed => createHash('sha256').update(JSON.stringify({ columns: parsed.columns, cells: parsed.cells })).digest('hex');

// The State Department's own page for a bulletin month, for readers to open (LaborLens
// does not read it). Bulletins are filed by fiscal year, which starts in October.
function bulletinUrl(month) {
    const [year, number] = month.split('-').map(Number);
    return `https://travel.state.gov/content/travel/en/legal/visa-law0/visa-bulletin/${number >= 10 ? year + 1 : year}/visa-bulletin-for-${MONTHS[number - 1]}-${year}.html`;
}

// Stores one parsed month; an unchanged month only records the check.
async function storeMonth(db, parsed, { url, now = new Date() }) {
    const collection = db.collection(COLLECTION);
    const sha256 = digest(parsed);
    const current = await collection.findOne({ _id: parsed.month }, { projection: { sha256: 1, parserVersion: 1 } });
    if (current?.sha256 === sha256 && current.parserVersion === PARSER_VERSION) {
        await collection.updateOne({ _id: parsed.month }, { $set: { checkedAt: now } });
        return { month: parsed.month, changed: false };
    }
    await collection.replaceOne({ _id: parsed.month }, {
        month: parsed.month, url, parserVersion: PARSER_VERSION, sha256, columns: parsed.columns, charts: parsed.charts, cells: parsed.cells,
        warnings: parsed.warnings, checkedAt: now, changedAt: now,
    }, { upsert: true });
    cached = null;
    return { month: parsed.month, changed: true, previous: current?.sha256 || null };
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const RECHECK = 2;

// The daily job: read the index, then import each month not stored yet (or stored by an
// older parser), and re-read the newest months. `fetchPage(url)` returns a page's HTML.
// A month that cannot be read is reported and leaves what was stored in place.
async function refreshVisaBulletin(db, { fetchPage, now = new Date(), pause = 2000, signal, log = () => {} }) {
    const collection = db.collection(COLLECTION);
    const index = parseIndexPage(await fetchPage(INDEX_URL));
    for (const warning of index.warnings) log({ event: 'visa-bulletin-warning', warning });
    const stored = new Map((await collection.find({ month: { $exists: true } }, { projection: { parserVersion: 1 } }).toArray())
        .map(doc => [doc._id, doc.parserVersion]));
    const due = index.months.filter((entry, position) => position < RECHECK || stored.get(entry.month) !== PARSER_VERSION);
    const results = { listed: index.months.length, checked: 0, changed: [], failed: [] };
    for (const [position, entry] of due.entries()) {
        signal?.throwIfAborted();
        if (position && pause) await sleep(pause);
        try {
            const parsed = parseMonthPage(await fetchPage(entry.url), entry.month);
            for (const warning of parsed.warnings) log({ event: 'visa-bulletin-warning', warning });
            const result = await storeMonth(db, parsed, { url: entry.url, now });
            results.checked++;
            if (result.changed) results.changed.push(entry.month);
        } catch (error) {
            results.failed.push({ month: entry.month, error: error.message });
            log({ event: 'visa-bulletin-month-failed', month: entry.month, error: error.message });
        }
    }
    await collection.updateOne({ _id: INDEX_ID }, {
        $set: { url: INDEX_URL, checkedAt: now, listed: index.months.length, latest: index.months[0].month,
            ...(results.changed.length ? { changedAt: now } : {}) },
    }, { upsert: true });
    cached = null;
    return results;
}

// ---------------------------------------------------------------- Reading

let cached = null;
// Every stored month, oldest first, with each chart's cutoffs as { EB2: { IN: '2013-01-01' } }.
async function getVisaBulletin(db) {
    if (cached && cached.expires > Date.now()) return cached.value;
    const collection = db.collection(COLLECTION);
    const [index, docs] = await Promise.all([
        collection.findOne({ _id: INDEX_ID }, { maxTimeMS: 2000 }),
        collection.find({ month: { $exists: true } }, { projection: { month: 1, url: 1, columns: 1, cells: 1 }, maxTimeMS: 2000 }).sort({ _id: 1 }).toArray(),
    ]);
    const months = docs.map(doc => {
        const entry = { month: doc.month, url: doc.url, bulletinUrl: bulletinUrl(doc.month), columns: doc.columns, final: {}, filing: {}, unknown: {} };
        for (const [category, countries] of Object.entries(doc.cells || {}))
            for (const [country, cell] of Object.entries(countries)) (entry[cell.chart || 'unknown'][category] ||= {})[country] = cell.value;
        return entry;
    });
    const value = { source: { url: index?.url || INDEX_URL, stateUrl: STATE_URL, checkedAt: index?.checkedAt || null, changedAt: index?.changedAt || null }, months };
    cached = { value, expires: Date.now() + 5 * 60 * 1000 };
    return value;
}

module.exports = {
    COLLECTION, INDEX_URL, STATE_URL, PARSER_VERSION, parseIndexPage, parseMonthPage, parseCutoff, monthFromText, bulletinUrl, storeMonth, refreshVisaBulletin,
    getVisaBulletin, clearVisaBulletinCache: () => { cached = null; },
};
