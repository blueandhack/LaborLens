const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { parseLotteryPage, buildYears, importLottery, getLotteryOverview, COLLECTION, DOC_ID } = require('../services/h1bLottery');

// USCIS's table as published (FY 2021–2026), in the page's own markup.
const ROWS = [
    [2021, 274237, 269424, 241299, 28125, 124415], [2022, 308613, 301447, 211304, 90143, 131924],
    [2023, 483927, 474421, 309241, 165180, 127600], [2024, 780884, 758994, 350103, 408891, 188400],
    [2025, 479953, 470342, 423028, 47314, 135137], [2026, 358737, 343981, 336153, 7828, 120141],
];
const HEADINGS = ['Cap Fiscal Year', 'Total Registrations', 'Eligible Registrations*', 'Eligible Registrations for Beneficiaries with No Other Eligible Registrations',
    'Eligible Registrations for Beneficiaries with Multiple Eligible Registrations', '<strong>Selected Registrations</strong>'];
const n = value => value.toLocaleString('en-US');
const page = ({ rows = ROWS, headings = HEADINGS, prose = true } = {}) => `<html><body><main>
  ${prose ? `<ul><li data-list-item-id="a">The number of unique employers for FY 2026 (approximately 57,600) was comparable to the number for FY 2025 (approximately 52,700).</li><li data-list-item-id="b">The number of eligible unique beneficiaries for FY 2026 (approximately 339,000) was significantly lower than the number for FY 2025 (approximately 442,000).</li><li>Overall, there was an average of 1.01 registrations per beneficiary.</li></ul>` : ''}
  <p>This chart shows registration and selection numbers for FYs 2021-26:</p>
  <table class="table dataTable"><thead><tr>${headings.map(heading => `<th scope="col">${heading}</th>`).join('')}</tr></thead>
  <tbody>${rows.map(([year, ...counts]) => `<tr><td><strong>${year}</strong></td>${counts.map(value => `<td>${n(value)}</td>`).join('')}</tr>`).join('')}</tbody></table>
  <p><em>*The count of eligible registrations excludes duplicate registrations.</em></p></main></body></html>`;

test('the USCIS registration table and its approximate counts parse', () => {
    const parsed = parseLotteryPage(page());
    assert.equal(parsed.years.length, 6);
    assert.deepEqual(parsed.years[3], { fiscalYear: 2024, totalRegistrations: 780884, eligibleRegistrations: 758994, eligibleSingle: 350103, eligibleMultiple: 408891, selectedRegistrations: 188400 });
    assert.deepEqual(parsed.approximations, { employers: { 2025: 52700, 2026: 57600 }, beneficiaries: { 2025: 442000, 2026: 339000 } });
    assert.deepEqual(parsed.warnings, []);
});

test('a new year, reordered columns and missing prose still parse', () => {
    const rows = [...ROWS, [2027, 220000, 211600, 210000, 1600, 118000]].reverse();
    const order = [0, 5, 1, 2, 3, 4];
    const parsed = parseLotteryPage(page({ rows: rows.map(row => order.map(i => row[i])), headings: order.map(i => HEADINGS[i]), prose: false }));
    assert.deepEqual(parsed.years.map(year => year.fiscalYear), [2021, 2022, 2023, 2024, 2025, 2026, 2027], 'sorted by year');
    assert.equal(parsed.years.at(-1).selectedRegistrations, 118000);
    assert.deepEqual(parsed.approximations, { employers: {}, beneficiaries: {} });
});

test('a page that cannot be read with confidence is refused', () => {
    assert.throws(() => parseLotteryPage('<p>No table today</p>'), /No registration table/);
    assert.throws(() => parseLotteryPage(page({ headings: HEADINGS.map(heading => heading.replace('Total', 'Submitted')) })), /no longer has the columns totalRegistrations/);
    assert.throws(() => parseLotteryPage(page({ rows: ROWS.filter(row => row[0] !== 2023) })), /FY 2023 is missing/);
    assert.throws(() => parseLotteryPage(page({ rows: ROWS.map(row => row[0] === 2022 ? [2022, 1, 2, 1, 1, 1] : row) })), /more eligible than total/);
    assert.throws(() => parseLotteryPage(page({ rows: ROWS.map(row => row[0] === 2022 ? [2022, 9, 5, 4, 1, 6] : row) })), /more selected than eligible/);
    assert.throws(() => parseLotteryPage(page({ rows: [...ROWS, ROWS[0]] })), /appears twice/);
    const odd = parseLotteryPage(page({ rows: ROWS.map(row => row[0] === 2021 ? [2021, 10, 9, 5, 3, 2] : row) }));
    assert.match(odd.warnings[0], /FY 2021: single and multiple/);
});

test('years combine USCIS counts with the hand-kept notes and derived rates', () => {
    const parsed = parseLotteryPage(page());
    const years = buildYears(parsed);
    const byYear = Object.fromEntries(years.map(year => [year.fiscalYear, year]));
    assert.equal(byYear[2026].official, true);
    assert.equal(byYear[2026].selectionRate.toFixed(4), '0.3493');
    assert.equal(byYear[2026].eligibleChange.toFixed(3), '-0.269', 'matches USCIS’s 26.9% reduction');
    assert.equal(byYear[2026].beneficiarySelectionRate.toFixed(3), '0.350');
    assert.equal(byYear[2024].multipleShare.toFixed(3), '0.539');
    assert.equal(byYear[2021].eligibleChange, null);
    assert.equal(byYear[2025].method, 'beneficiary');
    // A year USCIS has not added to its table comes from the notes alone.
    assert.equal(byYear[2027].official, false);
    assert.equal(byYear[2027].selectedRegistrations, null);
    assert.equal(byYear[2027].method, 'weighted');
    assert.equal(byYear[2027].preliminary.registrations, 211600);
    // The notes' selected counts agree with USCIS's table wherever both exist.
    for (const year of years.filter(item => item.official)) {
        const rounds = year.rounds.filter(round => Number.isFinite(round.registrations));
        if (rounds.length && rounds.length === year.rounds.length) assert.equal(rounds.reduce((sum, round) => sum + round.registrations, 0), year.selectedRegistrations, `FY ${year.fiscalYear} rounds`);
    }
    // Before the first import, the notes still describe each year.
    assert.equal(buildYears(null).find(year => year.fiscalYear === 2024).selectedRegistrations, null);
});

test('imports store a change once and record later checks', { skip: !process.env.MONGO_TEST_URI }, async t => {
    const { MongoClient } = require('mongodb');
    const client = await MongoClient.connect(process.env.MONGO_TEST_URI);
    const db = client.db('laborlens_lottery_test_' + randomUUID().replaceAll('-', ''));
    t.after(async () => { await db.dropDatabase(); await client.close(); });
    const first = await importLottery(db, parseLotteryPage(page()), { now: new Date('2026-12-01') });
    assert.equal(first.changed, true);
    const again = await importLottery(db, parseLotteryPage(page()), { now: new Date('2026-12-08') });
    assert.equal(again.changed, false);
    const stored = await db.collection(COLLECTION).findOne({ _id: DOC_ID });
    assert.equal(stored.changedAt.toISOString(), '2026-12-01T00:00:00.000Z');
    assert.equal(stored.checkedAt.toISOString(), '2026-12-08T00:00:00.000Z');
    const added = await importLottery(db, parseLotteryPage(page({ rows: [...ROWS, [2027, 220000, 211600, 210000, 1600, 118000]] })), { now: new Date('2026-12-15') });
    assert.equal(added.changed, true);
    const overview = await getLotteryOverview(db);
    assert.equal(overview.available, true);
    assert.equal(overview.years.find(year => year.fiscalYear === 2027).official, true);
    assert.equal(overview.years.find(year => year.fiscalYear === 2027).eligibleChange.toFixed(3), '-0.385');
    assert.equal((await db.collection(COLLECTION).findOne({ _id: DOC_ID })).history.length, 2);
});
