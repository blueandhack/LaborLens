const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const mongoose = require('mongoose');
const { randomUUID } = require('crypto');
const { programs, searchIndexes } = require('../services/searchConfig');
const {
    COLLECTION, parseProcessingTimesPage, importProcessingTimes, refreshDisclosureTimes, getProcessingTimes, monthPipeline, clearProcessingTimesCache,
} = require('../services/processingTimes');

const DAY = 24 * 60 * 60 * 1000;

test('processing times from the FLAG page and from disclosure records', { skip: !process.env.MONGO_TEST_URI }, async t => {
    const connection = await mongoose.createConnection(process.env.MONGO_TEST_URI, {
        dbName: 'laborlens_processing_test_' + randomUUID().replaceAll('-', ''), autoIndex: false,
    }).asPromise();
    t.after(async () => { clearProcessingTimesCache(); await connection.dropDatabase(); await connection.close(); });
    const db = connection.db;
    const models = {};
    for (const program of ['perm', 'pwd']) {
        const config = programs[program];
        models[program] = connection.model(program, new mongoose.Schema({}, { strict: false }), config.collection);
        for (const index of searchIndexes(program)) await models[program].collection.createIndex(index.key, { name: index.name, ...(index.partialFilterExpression ? { partialFilterExpression: index.partialFilterExpression } : {}) });
    }

    await t.test('an unchanged page only records the check, and history keeps one entry per change', async () => {
        clearProcessingTimesCache();
        const parsed = parseProcessingTimesPage(readFileSync(path.join(__dirname, 'fixtures/flag-processing-times.html'), 'utf8'));
        const first = await importProcessingTimes(db, parsed, { now: new Date('2026-12-08T13:00:00Z') });
        assert.equal(first.changed, true);
        const again = await importProcessingTimes(db, parsed, { now: new Date('2026-12-09T13:00:00Z') });
        assert.equal(again.changed, false);
        const next = structuredClone(parsed);
        next.pwd.asOf = '2026-12-31';
        next.pwd.queues.find(row => row.queue === 'PERM').oews = '2026-09';
        assert.equal((await importProcessingTimes(db, next, { now: new Date('2027-01-08T13:00:00Z') })).changed, true);
        const stored = await db.collection(COLLECTION).findOne({ _id: 'flag' });
        assert.equal(stored.history.length, 2);
        assert.equal(stored.checkedAt.toISOString(), '2027-01-08T13:00:00.000Z');
        const data = await getProcessingTimes(db);
        assert.equal(data.flag.pwd.asOf, '2026-12-31');
        assert.deepEqual(data.history.map(entry => entry.pwdAsOf), ['2026-11-30', '2026-12-31']);
        assert.equal(data.source.caseStatusUrl, 'https://flag.dol.gov/case-status-search');
    });

    await t.test('days from receipt to decision, by decision month and PWD queue', async () => {
        clearProcessingTimesCache();
        const perm = [], pwd = [];
        let n = 0;
        const decided = new Date('2026-09-15T00:00:00Z');
        // September 2026: 40 certified or denied PERM cases at 300 days, 10 at 310; withdrawals
        // and a negative interval are not counted as processing time.
        for (let i = 0; i < 50; i++) perm.push({ CASE_NUMBER: `G-100-${n++}`, CASE_STATUS: [' Certified ', 'Certified - Expired', 'CERTIFIED-EXPIRED', 'Denied'][i % 4],
            DECISION_DATE: decided, RECEIVED_DATE: new Date(decided - (i < 40 ? 300 : 310) * DAY) });
        for (let i = 0; i < 20; i++) perm.push({ CASE_NUMBER: `G-100-${n++}`, CASE_STATUS: 'Withdrawn', DECISION_DATE: decided, RECEIVED_DATE: new Date(decided - 5 * DAY) });
        perm.push({ CASE_NUMBER: `G-100-${n++}`, CASE_STATUS: 'Certified', DECISION_DATE: decided, RECEIVED_DATE: new Date(decided.getTime() + DAY) });
        // August 2026 has too few cases for percentiles; it still has a count.
        for (let i = 0; i < 5; i++) perm.push({ CASE_NUMBER: `G-100-${n++}`, CASE_STATUS: 'Certified', DECISION_DATE: new Date('2026-08-10T00:00:00Z'), RECEIVED_DATE: new Date('2025-10-01T00:00:00Z') });
        // The latest decision is September 30, so September is a complete month.
        perm.push({ CASE_NUMBER: `G-100-${n++}`, CASE_STATUS: 'Certified', DECISION_DATE: new Date('2026-09-30T00:00:00Z'), RECEIVED_DATE: new Date(new Date('2026-09-30T00:00:00Z') - 300 * DAY) });
        for (const [visa, days, count] of [['PERM', 99, 40], ['H-1B', 98, 35], ['E-3 Australian', 98, 1], ['H-2B', 35, 30], ['CW-1', 36, 3]])
            for (let i = 0; i < count; i++) pwd.push({ CASE_NUMBER: `P-400-${n++}`, CASE_STATUS: 'Determination Issued', VISA_CLASS: visa,
                DETERMINATION_DATE: new Date('2026-09-20T00:00:00Z'), RECEIVED_DATE: new Date(new Date('2026-09-20T00:00:00Z') - days * DAY) });
        // Redeterminations measure an appeal, not the original request.
        for (let i = 0; i < 10; i++) pwd.push({ CASE_NUMBER: `P-400-${n++}`, CASE_STATUS: 'Redetermination Affirmed', VISA_CLASS: 'PERM',
            DETERMINATION_DATE: new Date('2026-09-20T00:00:00Z'), RECEIVED_DATE: new Date('2025-01-01T00:00:00Z') });
        await models.perm.collection.insertMany(perm);
        await models.pwd.collection.insertMany(pwd);

        const now = new Date('2026-12-18T00:00:00Z');
        const result = await refreshDisclosureTimes(db, models, { now, pause: 0 });
        assert.equal(result.unchanged, false);
        const data = await getProcessingTimes(db);
        const permMonths = data.disclosures.perm.queues.PERM;
        assert.equal(data.disclosures.perm.latestDecision, '2026-09-30');
        assert.deepEqual(permMonths.map(row => row.month), ['2026-08', '2026-09']);
        const september = permMonths.at(-1);
        assert.equal(september.incomplete, undefined);
        assert.equal(september.count, 52);
        assert.equal(september.measured, 51);
        assert.equal(september.unmeasured, 1);
        assert.equal(september.p50, 300);
        assert.equal(september.p90, 310);
        assert.equal(permMonths[0].count, 5);
        assert.equal(permMonths[0].p50, null);
        const queues = data.disclosures.pwd.queues;
        assert.deepEqual(Object.keys(queues).sort(), ['CW-1', 'H-1B', 'H-2B', 'PERM']);
        assert.equal(queues['CW-1'].at(-1).count, 3);
        assert.equal(queues['CW-1'].at(-1).p50, null);
        assert.equal(queues.PERM.at(-1).count, 40);
        assert.equal(queues.PERM.at(-1).p50, 99);
        assert.equal(queues['H-1B'].at(-1).count, 36);
        assert.equal(queues['H-2B'].at(-1).p50, 35);
        // The last whole year pooled: August and September, with September's 12 denials.
        const recent = data.disclosures.perm.recent;
        assert.deepEqual([recent.from, recent.to], ['2025-10', '2026-09']);
        assert.equal(recent.queues.PERM.count, 57);
        assert.equal(recent.queues.PERM.denied, 12);
        assert.equal(september.denied, 12);
        assert.equal(recent.queues.PERM.p50, 300);
        // The PWD file ends September 20, so its year stops at August, before every request.
        assert.equal(data.disclosures.pwd.recent.to, '2026-08');
        assert.deepEqual(data.disclosures.pwd.recent.queues, {});
        assert.equal(queues.PERM.at(-1).denied, undefined);

        // Nothing changed since: the summary is kept until an import changes a revision.
        assert.equal((await refreshDisclosureTimes(db, models, { now, pause: 0 })).unchanged, true);
        await db.collection('search_insights').updateOne({ _id: 'perm' }, { $inc: { revision: 1 } }, { upsert: true });
        assert.equal((await refreshDisclosureTimes(db, models, { now, pause: 0 })).unchanged, false);
    });

    await t.test('a file that ends mid-month marks that month as incomplete', async () => {
        await models.perm.collection.insertOne({ CASE_NUMBER: 'G-100-late', CASE_STATUS: 'Certified', DECISION_DATE: new Date('2026-10-09T00:00:00Z'), RECEIVED_DATE: new Date('2025-12-01T00:00:00Z') });
        await refreshDisclosureTimes(db, models, { now: new Date('2026-12-18T00:00:00Z'), force: true, pause: 0 });
        clearProcessingTimesCache();
        const months = (await getProcessingTimes(db)).disclosures.perm.queues.PERM;
        assert.equal(months.at(-1).month, '2026-10');
        assert.equal(months.at(-1).incomplete, true);
        assert.equal(months.at(-2).incomplete, undefined);
        // A partial latest month is left out of the pooled year.
        const recent = (await getProcessingTimes(db)).disclosures.perm.recent;
        assert.deepEqual([recent.from, recent.to], ['2025-10', '2026-09']);
    });

    await t.test('the PERM summary reads only the search index', async () => {
        const plan = await models.perm.collection.aggregate(monthPipeline('perm', new Date('2026-09-01'), new Date('2026-10-01')), { hint: 'search_recent_v5' }).explain('queryPlanner');
        const text = JSON.stringify(plan);
        assert.match(text, /IXSCAN/);
        assert.doesNotMatch(text, /"FETCH"/);
    });
});
