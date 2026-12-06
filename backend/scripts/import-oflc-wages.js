// Imports DOL OFLC prevailing wage tables (Level I–IV wages by occupation and area)
// from the FLAG wage data download page. Files that have not changed are skipped.
//
//   node scripts/import-oflc-wages.js                  # import new or changed wage years
//   node scripts/import-oflc-wages.js --year=2026-27   # only these wage years (comma-separated)
//   node scripts/import-oflc-wages.js --force          # import again even if unchanged
//
// OFLC_WAGES_PAGE replaces the download page address (used by tests).
require('dotenv').config();
const mongoose = require('mongoose');
const { runWageImport, PAGE_URL } = require('../services/oflcWages');

const log = value => console.log(JSON.stringify({ time: new Date().toISOString(), ...value }));

async function main() {
    if (!process.env.MONGO_URI) throw new Error('MONGO_URI is required');
    const args = process.argv.slice(2);
    const unknown = args.filter(arg => arg !== '--force' && !/^--year=\d{4}-\d{2}(,\d{4}-\d{2})*$/.test(arg));
    if (unknown.length) throw new Error(`Unexpected argument ${unknown[0]}`);
    const only = args.find(arg => arg.startsWith('--year='))?.slice(7).split(',') || null;
    await mongoose.connect(process.env.MONGO_URI, { autoIndex: false, maxPoolSize: 2 });
    try {
        const results = await runWageImport(mongoose.connection.db, { force: args.includes('--force'), only, log, pageUrl: process.env.OFLC_WAGES_PAGE || PAGE_URL });
        log({ event: 'done', imported: results.filter(item => item.status === 'imported').map(item => item.release), unchanged: results.filter(item => item.status === 'unchanged').length });
    } finally { await mongoose.disconnect(); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
