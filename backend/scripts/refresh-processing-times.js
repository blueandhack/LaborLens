// Reads DOL's FLAG processing times page and summarizes how long disclosed PWD and
// PERM cases took (daily job).
//
//   node scripts/refresh-processing-times.js                     # read the FLAG page; recompute disclosure times if an import changed them
//   node scripts/refresh-processing-times.js page.html           # read a saved copy of the page instead
//   node scripts/refresh-processing-times.js --dry-run           # parse the page and print it, store nothing
//   node scripts/refresh-processing-times.js --force             # recompute disclosure times even if no import changed them
//   node scripts/refresh-processing-times.js --skip-disclosures  # only read the page
//
// A page that cannot be read with confidence fails that step and leaves the stored
// figures in place; the disclosure step still runs.
require('dotenv').config();
const { readFile } = require('node:fs/promises');
const mongoose = require('mongoose');
const { SOURCE_URL, parseProcessingTimesPage, importProcessingTimes, refreshDisclosureTimes } = require('../services/processingTimes');

const log = value => console.log(JSON.stringify({ time: new Date().toISOString(), ...value }));
const OPTIONS = ['--dry-run', '--force', '--skip-disclosures'];

async function download(url) {
    const response = await fetch(url, { headers: { 'User-Agent': 'LaborLens data import (+https://laborlens.fyi)', Accept: 'text/html' }, signal: AbortSignal.timeout(60000) });
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    return response.text();
}

async function main() {
    const args = process.argv.slice(2);
    const unknown = args.filter(arg => arg.startsWith('--') && !OPTIONS.includes(arg));
    if (unknown.length) throw new Error(`Unknown option ${unknown[0]}`);
    const file = args.find(arg => !arg.startsWith('--'));
    let parsed = null, failed = false;
    try {
        parsed = parseProcessingTimesPage(file ? await readFile(file, 'utf8') : await download(SOURCE_URL));
        for (const warning of parsed.warnings) log({ event: 'processing-times-warning', warning });
    } catch (error) {
        failed = true;
        log({ event: 'processing-times-page-failed', error: error.message });
    }
    if (args.includes('--dry-run')) { if (parsed) console.log(JSON.stringify(parsed, null, 2)); process.exitCode = failed ? 1 : 0; return; }

    const controller = new AbortController();
    const stop = () => controller.abort(new Error('Processing times refresh interrupted'));
    process.once('SIGTERM', stop);
    process.once('SIGINT', stop);
    await mongoose.connect(process.env.MONGO_URI || 'mongodb://localhost:27017/pwd_cases', { autoIndex: false, maxPoolSize: 2, serverSelectionTimeoutMS: 15000 });
    try {
        if (parsed) log({ event: 'processing-times-page', ...await importProcessingTimes(mongoose.connection.db, parsed, { url: file ? `file:${file}` : SOURCE_URL }),
            pwdAsOf: parsed.pwd.asOf, permAsOf: parsed.perm.averageDaysAsOf });
        if (!args.includes('--skip-disclosures')) {
            try {
                log({ event: 'processing-times-disclosures', ...await refreshDisclosureTimes(mongoose.connection.db, require('../models/programModels'),
                    { force: args.includes('--force'), signal: controller.signal }) });
            } catch (error) {
                failed = true;
                log({ event: 'processing-times-disclosures-failed', error: error.message });
            }
        }
    } finally {
        await mongoose.disconnect();
        process.removeListener('SIGTERM', stop);
        process.removeListener('SIGINT', stop);
    }
    if (failed) process.exitCode = 1;
}

main().catch(error => { log({ event: 'processing-times-failed', error: error.message }); process.exitCode = 1; });
