// Reads USCIS's H-1B registration and selection table (weekly job).
//
//   node scripts/import-h1b-lottery.js              # download the USCIS page and store any change
//   node scripts/import-h1b-lottery.js page.html    # read a saved copy of the page instead
//   node scripts/import-h1b-lottery.js --dry-run    # parse and print, store nothing
//
// A page that cannot be read with confidence (missing columns or years, counts
// that contradict each other) fails the job and leaves the stored table in place.
require('dotenv').config();
const { readFile } = require('node:fs/promises');
const mongoose = require('mongoose');
const { SOURCE_URL, parseLotteryPage, importLottery } = require('../services/h1bLottery');

const log = value => console.log(JSON.stringify({ time: new Date().toISOString(), ...value }));

async function download(url) {
    const response = await fetch(url, { headers: { 'User-Agent': 'LaborLens data import (+https://laborlens.fyi)', Accept: 'text/html' }, signal: AbortSignal.timeout(60000) });
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    return response.text();
}

async function main() {
    const args = process.argv.slice(2);
    const dryRun = args.includes('--dry-run');
    const file = args.find(arg => !arg.startsWith('--'));
    const html = file ? await readFile(file, 'utf8') : await download(SOURCE_URL);
    const parsed = parseLotteryPage(html);
    for (const warning of parsed.warnings) log({ event: 'h1b-lottery-warning', warning });
    if (dryRun) { console.log(JSON.stringify(parsed, null, 2)); return; }
    await mongoose.connect(process.env.MONGO_URI || 'mongodb://localhost:27017/pwd_cases', { serverSelectionTimeoutMS: 15000 });
    try {
        const result = await importLottery(mongoose.connection.db, parsed, { url: file ? `file:${file}` : SOURCE_URL });
        log({ event: 'h1b-lottery', ...result, latest: parsed.years.at(-1).fiscalYear });
    } finally {
        await mongoose.disconnect();
    }
}

main().catch(error => { log({ event: 'h1b-lottery-failed', error: error.message }); process.exitCode = 1; });
