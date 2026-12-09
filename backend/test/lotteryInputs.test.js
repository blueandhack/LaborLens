const { test } = require('node:test');
const assert = require('node:assert/strict');
const { MongoClient } = require('mongodb');
const { normalizeTitle, socOf, fiscalYearStart, rankOccupations, percentiles, summarizePay, reportedLevel, titleOccupations, employerPay } = require('../services/lotteryInputs');

test('titles and SOC codes are normalized, and bad input is a 400', () => {
    assert.equal(normalizeTitle('  Software   ENGINEER '), 'software engineer');
    assert.throws(() => normalizeTitle('x'), { status: 400 });
    assert.throws(() => normalizeTitle(undefined), { status: 400 });
    assert.equal(socOf('15-1252.00'), '15-1252');
    assert.equal(socOf('15-1252'), '15-1252');
    assert.equal(socOf('15-12520'), null);
});

test('fiscal years start on October 1', () => {
    assert.equal(fiscalYearStart(new Date('2026-12-09T00:00:00Z'), 0).toISOString().slice(0, 10), '2026-10-01');
    assert.equal(fiscalYearStart(new Date('2026-09-30T00:00:00Z'), 0).toISOString().slice(0, 10), '2025-10-01');
    assert.equal(fiscalYearStart(new Date('2026-12-09T00:00:00Z'), 2).toISOString().slice(0, 10), '2024-10-01');
});

test('occupations rank by use with their most common title', () => {
    const rows = [
        { PWD_SOC_CODE: '15-1252.00', PWD_SOC_TITLE: 'Software Developers' }, { PWD_SOC_CODE: '15-1252.00', PWD_SOC_TITLE: 'Software Developers' },
        { SOC_CODE: '15-1252', SOC_TITLE: 'SOFTWARE DEVELOPERS' }, { PWD_SOC_CODE: '15-1251.00', PWD_SOC_TITLE: 'Computer Programmers' }, { PWD_SOC_CODE: 'bad' },
    ];
    const ranked = rankOccupations(rows);
    assert.deepEqual(ranked.map(row => [row.soc, row.count]), [['15-1252', 3], ['15-1251', 1]]);
    assert.equal(ranked[0].title, 'Software Developers');
    assert.equal(ranked[0].share, 0.75);
});

test('pay summaries count certified filings for the occupation and annualize wages', () => {
    assert.deepEqual(percentiles([1, 2, 3], 50), [1, 2, 3]);
    assert.equal(reportedLevel('Level III'), 3);
    assert.equal(reportedLevel('II'), 2);
    assert.equal(reportedLevel(null), 0);
    const summary = summarizePay([
        { PWD_SOC_CODE: '15-1252.00', CASE_STATUS: 'Certified', PW_WAGE_LEVEL: 'II', WAGE_RATE_OF_PAY_FROM: 120000, WAGE_UNIT_OF_PAY: 'Year', NEW_EMPLOYMENT: 1 },
        { PWD_SOC_CODE: '15-1252.00', CASE_STATUS: 'Certified - Withdrawn', PW_WAGE_LEVEL: 'IV', WAGE_RATE_OF_PAY_FROM: 80, WAGE_UNIT_OF_PAY: 'Hour', NEW_EMPLOYMENT: 0 },
        { PWD_SOC_CODE: '15-1252.00', CASE_STATUS: 'Denied', WAGE_RATE_OF_PAY_FROM: 1, WAGE_UNIT_OF_PAY: 'Year' },
        { PWD_SOC_CODE: '15-2051.00', CASE_STATUS: 'Certified', WAGE_RATE_OF_PAY_FROM: 999999, WAGE_UNIT_OF_PAY: 'Year' },
    ], '15-1252');
    assert.equal(summary.filings, 2);
    assert.equal(summary.newEmployment, 1);
    assert.equal(summary.wageCount, 2);
    assert.deepEqual(summary.reportedLevels, { 1: 0, 2: 1, 3: 0, 4: 1, none: 0 });
    assert.equal(summary.percentiles[0], 120000);
    assert.equal(summary.percentiles[20], 166400);
});

test('title and employer lookups read the H-1B collection', { skip: !process.env.MONGO_TEST_URI }, async t => {
    const client = await MongoClient.connect(process.env.MONGO_TEST_URI);
    const db = client.db(`laborlens_lottery_inputs_${process.pid}`);
    t.after(async () => { await db.dropDatabase(); await client.close(); });
    const recent = new Date('2026-11-01T00:00:00Z'), old = new Date('2019-01-01T00:00:00Z');
    const now = new Date('2026-12-09T00:00:00Z');
    await db.collection('h1bcases').insertMany([
        ...Array.from({ length: 4 }, (_, index) => ({ CASE_NUMBER: `A${index}`, JOB_TITLE_LOWER: 'data engineer', PWD_SOC_CODE: '15-1252.00', PWD_SOC_TITLE: 'Software Developers', RECEIVED_DATE: recent,
            EMPLOYER_NAME_LOWER: 'example corp', CASE_STATUS: 'Certified', WAGE_RATE_OF_PAY_FROM: 100000 + index * 10000, WAGE_UNIT_OF_PAY: 'Year', PW_WAGE_LEVEL: 'II' })),
        { CASE_NUMBER: 'B1', JOB_TITLE_LOWER: 'data engineer ii', PWD_SOC_CODE: '15-1243.00', PWD_SOC_TITLE: 'Database Architects', RECEIVED_DATE: recent, EMPLOYER_NAME_LOWER: 'other inc' },
        { CASE_NUMBER: 'C1', JOB_TITLE_LOWER: 'data engineer', PWD_SOC_CODE: '15-1132.00', RECEIVED_DATE: old, EMPLOYER_NAME_LOWER: 'example corp', CASE_STATUS: 'Certified' },
    ]);
    // The lookups hint the search indexes, so create the ones they use.
    const { searchIndexes, indexNames } = require('../services/searchConfig');
    for (const index of searchIndexes('h1b').filter(index => [indexNames.title, indexNames.company].includes(index.name))) {
        await db.collection('h1bcases').createIndex(index.key, { name: index.name });
    }
    const titles = await titleOccupations(db, 'Data Engineer', { now });
    assert.equal(titles.match, 'exact-and-prefix');
    assert.deepEqual(titles.occupations.map(row => row.soc), ['15-1252', '15-1243'], 'old filings and codes are left out');
    await db.collection('employers').insertOne({ _id: 'example-id', key: 'example corp', name: 'Example Corp' });
    const pay = await employerPay(db, 'example-id', '15-1252', { now });
    assert.equal(pay.found, true);
    assert.equal(pay.employer.name, 'Example Corp');
    assert.equal(pay.filings, 4);
    assert.equal(pay.percentiles[10], 115000);
    assert.equal((await employerPay(db, 'missing', '15-1252', { now })).found, false);
    await assert.rejects(employerPay(db, 'example-id', 'nope', { now }), { status: 400 });
});
