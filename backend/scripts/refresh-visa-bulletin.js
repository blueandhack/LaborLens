// Imports employment-based Visa Bulletin cutoff dates from USCIS's monthly adjustment of
// status filing chart pages (daily job).
//
//   node scripts/refresh-visa-bulletin.js            # read USCIS's list; import new months and re-read the newest two
//   node scripts/refresh-visa-bulletin.js --dry-run  # parse the list and the newest month and print them, store nothing
//
// The first run imports every month USCIS lists (about 135 pages, two seconds apart). A
// month that cannot be read with confidence is reported and leaves the stored month in place.
require('dotenv').config();
const mongoose = require('mongoose');
const { INDEX_URL, parseIndexPage, parseMonthPage, refreshVisaBulletin } = require('../services/visaBulletin');

const log = value => console.log(JSON.stringify({ time: new Date().toISOString(), ...value }));
const OPTIONS = ['--dry-run'];

async function fetchPage(url) {
    if (new URL(url).hostname !== 'www.uscis.gov') throw new Error(`Refusing to read ${url}`);
    const response = await fetch(url, { headers: { 'User-Agent': 'LaborLens data import (+https://laborlens.fyi)', Accept: 'text/html' }, signal: AbortSignal.timeout(60000) });
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    return response.text();
}

async function main() {
    const args = process.argv.slice(2);
    const unknown = args.filter(arg => !OPTIONS.includes(arg));
    if (unknown.length) throw new Error(`Unknown option ${unknown[0]}`);
    if (args.includes('--dry-run')) {
        const index = parseIndexPage(await fetchPage(INDEX_URL));
        console.log(JSON.stringify({ listed: index.months.length, newest: index.months.slice(0, 3), warnings: index.warnings,
            parsed: parseMonthPage(await fetchPage(index.months[0].url), index.months[0].month) }, null, 2));
        return;
    }
    const controller = new AbortController();
    const stop = () => controller.abort(new Error('Visa Bulletin refresh interrupted'));
    process.once('SIGTERM', stop);
    process.once('SIGINT', stop);
    await mongoose.connect(process.env.MONGO_URI || 'mongodb://localhost:27017/pwd_cases', { autoIndex: false, maxPoolSize: 2, serverSelectionTimeoutMS: 15000 });
    try {
        const result = await refreshVisaBulletin(mongoose.connection.db, { fetchPage, signal: controller.signal, log });
        log({ event: 'visa-bulletin', ...result });
        if (result.failed.length) process.exitCode = 1;
    } finally {
        await mongoose.disconnect();
        process.removeListener('SIGTERM', stop);
        process.removeListener('SIGINT', stop);
    }
}

main().catch(error => { log({ event: 'visa-bulletin-failed', error: error.message }); process.exitCode = 1; });
