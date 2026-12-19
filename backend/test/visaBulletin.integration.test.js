const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const mongoose = require('mongoose');
const { randomUUID } = require('crypto');
const { COLLECTION, INDEX_URL, PARSER_VERSION, parseIndexPage, refreshVisaBulletin, getVisaBulletin, clearVisaBulletinCache } = require('../services/visaBulletin');

const fixture = name => readFileSync(path.join(__dirname, 'fixtures/visa-bulletin', name), 'utf8');

test('the daily Visa Bulletin import', { skip: !process.env.MONGO_TEST_URI }, async t => {
    const connection = await mongoose.createConnection(process.env.MONGO_TEST_URI, {
        dbName: 'laborlens_visa_bulletin_test_' + randomUUID().replaceAll('-', ''), autoIndex: false,
    }).asPromise();
    t.after(async () => { clearVisaBulletinCache(); await connection.dropDatabase(); await connection.close(); });
    const db = connection.db;
    // The index lists 135 months; the fixtures stand in for a few of them.
    const listed = parseIndexPage(fixture('index.html')).months;
    const urlOf = month => listed.find(entry => entry.month === month).url;
    const pages = { [urlOf('2026-12')]: fixture('2026-12.html'), [urlOf('2026-09')]: fixture('2026-09.html'), [urlOf('2020-01')]: fixture('2020-01.html') };
    const index = fixture('index.html').replace(/<a\b[^>]*when-to-file[^>]*>[\s\S]*?<\/a>/gi, link =>
        /December 2026|September 2026|January 2020|2025|2024/.test(link) ? link : '');
    const requested = [];
    const fetchPage = async url => {
        requested.push(url);
        if (url === INDEX_URL) return index;
        if (pages[url]) return pages[url];
        throw new Error(`HTTP 404 for ${url}`);
    };

    await t.test('the first run imports every listed month it can read and reports the rest', async () => {
        const result = await refreshVisaBulletin(db, { fetchPage, pause: 0, now: new Date('2026-12-18T13:00:00Z') });
        assert.equal(result.listed, 27);
        assert.deepEqual(result.changed.sort(), ['2020-01', '2026-09', '2026-12']);
        assert.equal(result.failed.length, 24);
        const stored = await db.collection(COLLECTION).findOne({ _id: '2026-12' });
        assert.equal(stored.parserVersion, PARSER_VERSION);
        assert.equal(stored.cells.EB2.IN.value, '2015-01-15');
    });

    await t.test('later runs re-read only the newest months and unread ones', async () => {
        requested.length = 0;
        delete pages[urlOf('2026-12')];
        pages[urlOf('2026-09')] = fixture('2026-09.html').replace('01JAN14', '15FEB14');
        const result = await refreshVisaBulletin(db, { fetchPage, pause: 0, now: new Date('2026-12-19T13:00:00Z') });
        // The two newest months (December 2026 fails this time) and the 24 never read.
        assert.equal(requested.length, 1 + 26);
        assert.ok(!requested.includes(urlOf('2020-01')));
        assert.ok(result.failed.some(entry => entry.month === '2026-12'));
        // A month that fails keeps what was stored.
        assert.equal((await db.collection(COLLECTION).findOne({ _id: '2026-12' })).cells.EB2.IN.value, '2015-01-15');
        assert.equal((await db.collection(COLLECTION).findOne({ _id: '2025-12' })), null);
        assert.equal(result.listed, 27);
    });

    await t.test('the API gives each month’s cutoffs by chart, oldest first', async () => {
        clearVisaBulletinCache();
        const data = await getVisaBulletin(db);
        assert.deepEqual(data.months.map(entry => entry.month), ['2020-01', '2026-09', '2026-12']);
        const [january, september, december] = data.months;
        assert.equal(december.filing.EB2.IN, '2015-01-15');
        assert.deepEqual(december.final, {});
        assert.equal(september.final.EB3.IN, '2014-02-15');
        assert.equal(january.final.EB3.ALL, 'C');
        assert.equal(january.filing.EB3.IN, '2010-02-01');
        assert.equal(january.final.EB3.IN, undefined);
        assert.match(december.bulletinUrl, /2027\/visa-bulletin-for-december-2026\.html$/);
        assert.equal(data.source.checkedAt.toISOString(), '2026-12-19T13:00:00.000Z');
        assert.equal(data.source.url, INDEX_URL);
    });
});
