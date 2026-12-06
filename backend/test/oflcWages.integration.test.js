const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { MongoClient } = require('mongodb');
const wages = require('../services/oflcWages');
const { release, archive, PAGE, MINIMUM } = require('./oflcFixtures');

const PAGE_URL = 'https://flag.dol.gov/wage-data/wage-data-downloads';
const FILE = year => `https://flag.dol.gov/sites/default/files/wages/OFLC_Wages_${year}.zip`;

// FLAG, served from memory: the page, and each archive with an ETag.
function fakeFlag(files) {
    const requests = [];
    const fetcher = async (url, options = {}) => {
        requests.push(`${options.method || 'GET'} ${url}`);
        if (url === PAGE_URL) return new Response(PAGE(Object.entries(files).map(([year, item]) => [year, item.updated, FILE(year)])));
        const year = Object.keys(files).find(key => url === FILE(key));
        if (!year) return new Response('missing', { status: 404 });
        const headers = { etag: `"${files[year].etag}"`, 'content-length': String(files[year].body.length) };
        return options.method === 'HEAD' ? new Response(null, { headers }) : new Response(files[year].body, { headers });
    };
    return { fetcher, requests };
}

test('wage tables import, skip unchanged files, replace a republished year, and answer lookups and case context', { skip: !process.env.MONGO_TEST_URI }, async t => {
    const client = await MongoClient.connect(process.env.MONGO_TEST_URI);
    const db = client.db('laborlens_import_test_' + randomUUID().replaceAll('-', ''));
    t.after(async () => { wages.clearWageCache(); await db.dropDatabase(); await client.close(); });
    const files = {
        '2026-27': { updated: 'July 1, 2026', etag: 'a1', body: archive(release()) },
        '2025-26': { updated: 'July 1, 2025', etag: 'b1', body: archive(release({ year: '2025-26', scale: 0.9, towns: true }), 'OFLC_Wages_2025-26_Updated/') },
    };
    const flag = fakeFlag(files);
    const first = await wages.runWageImport(db, { fetcher: flag.fetcher, minimum: MINIMUM });
    assert.deepEqual(first.map(item => [item.release, item.status]), [['OFLC_Wages_2026-27', 'imported'], ['OFLC_Wages_2025-26', 'imported']]);
    assert.equal(await db.collection(wages.WAGES).countDocuments(), 6, 'three occupations in each of two years');

    // Unchanged ETags: nothing is downloaded again.
    flag.requests.length = 0;
    const second = await wages.runWageImport(db, { fetcher: flag.fetcher, minimum: MINIMUM });
    assert.deepEqual(second.map(item => item.status), ['unchanged', 'unchanged']);
    assert.equal(flag.requests.filter(request => request.startsWith('GET ') && request.endsWith('.zip')).length, 0);

    const today = new Date('2026-12-05T12:00:00Z');
    const meta = await wages.getWageMeta(db, { today });
    assert.equal(meta.current, '2026-27');
    assert.deepEqual(meta.releases.map(item => [item.label, item.effectiveFrom]), [['2026-27', '2026-07-01'], ['2025-26', '2025-07-01']]);
    assert.deepEqual(meta.occupations[0], ['15-1252', 'Software Developers']);

    const lookup = await wages.lookupWages(db, { soc: '15-1252', place: 'zip:95134', today });
    assert.equal(lookup.area.code, '41940');
    assert.deepEqual(lookup.place, { id: 'zip:95134', label: 'ZIP 95134 · Santa Clara County, CA' });
    assert.deepEqual(lookup.alc.yearly, [152796.8, 187075.2, 221374.4, 255652.8]);
    assert.deepEqual(lookup.edc.yearly, [124800, 145600, 166400, 187200]);
    assert.equal(lookup.occupation.description.startsWith('Research, design'), true);
    // Boston: a county in 2026-27, a town-based area the year before, linked by principal city.
    const boston = await wages.lookupWages(db, { soc: '15-1252', place: 'zip:02139', today });
    assert.deepEqual(boston.history.map(item => [item.label, item.area?.code, item.area?.basis]), [['2025-26', '71650', 'principal-city'], ['2026-27', '14460', 'zip']]);
    assert.equal(boston.history[0].alc.hourly[0], 49.45);
    await assert.rejects(wages.lookupWages(db, { soc: '15-1252', place: 'zip:95134', year: '2019-20', today }), /Unknown wage year/);
    const missing = await wages.lookupWages(db, { soc: '11-1011', place: 'zip:95134', today });
    assert.equal(missing.missing, 'occupation');

    const compare = await wages.compareAreas(db, { soc: '15-1252', today });
    assert.deepEqual(compare.rows.map(row => [row.code, row.metro, row.alc?.[1]]).sort(), [['100001', false, 83200], ['14460', true, 138237], ['41940', true, 187075]]);
    assert.equal(compare.rows.find(row => row.code === '14460').edcFlag, 'no-acwia');

    const places = await wages.searchPlaces(db, 'san jose', { today });
    assert.deepEqual(places[0], { id: 'area:41940', kind: 'area', label: 'San Jose-Sunnyvale-Santa Clara, CA', detail: 'Metro wage area 41940' });
    assert.equal((await wages.searchPlaces(db, 'santa clara', { today })).some(item => item.id === 'county:06085'), true);
    assert.deepEqual(await wages.searchPlaces(db, '95134', { today }), [{ id: 'zip:95134', kind: 'zip', label: 'ZIP 95134', detail: 'Santa Clara County, CA' }]);

    // An H-1B LCA with its reported table period, prevailing wage and offer.
    const lca = { CASE_NUMBER: 'I-1', RECEIVED_DATE: new Date('2026-10-01'), PWD_SOC_CODE: '15-1252.00', WORKSITE_POSTAL_CODE: '95134', WORKSITE_STATE: 'CA',
        PREVAILING_WAGE: 187075, PW_UNIT_OF_PAY: 'Year', PW_WAGE_LEVEL: 'II', PW_OES_YEAR: '7/1/2026 - 6/30/2027', WAGE_RATE_OF_PAY_FROM: 205000, WAGE_UNIT_OF_PAY: 'Year' };
    const context = await wages.caseWageContext(db, lca, 'h1b', { today });
    assert.equal(context.available, true);
    assert.deepEqual(context.basis, { kind: 'reported', field: 'PW_OES_YEAR', wageYear: 2026 });
    assert.deepEqual(context.prevailingWage.match, { ladder: 'alc', level: 2, label: '2026-27' });
    assert.deepEqual(context.offer.next, { level: 3, yearly: 221374.4, gap: 16374.4 });
    assert.equal(context.lotteryEntries, 2);
    // A 2025-26 Cambridge filing, placed by its town; the offer is below Level I.
    const town = await wages.caseWageContext(db, { CASE_NUMBER: 'I-2', RECEIVED_DATE: new Date('2025-09-01'), PWD_SOC_CODE: '15-1252', WORKSITE_CITY: 'Cambridge', WORKSITE_STATE: 'MA',
        PREVAILING_WAGE: 49.45, PW_UNIT_OF_PAY: 'Hour', WAGE_RATE_OF_PAY_FROM: 40, WAGE_UNIT_OF_PAY: 'Hour' }, 'h1b', { today });
    assert.equal(town.area.code, '71650'); assert.equal(town.area.basis, 'town');
    assert.equal(town.prevailingWage.match.level, 1);
    assert.equal(town.offer.level, 0);
    assert.equal(town.lotteryEntries, 1, 'below Level I is entered once, as Level I');
    // PERM uses its linked PWD's determination date and wage.
    await db.collection('cases').insertOne({ CASE_NUMBER: 'P-1', DETERMINATION_DATE: new Date('2026-08-01'), PWD_WAGE_RATE: 89.94, PWD_UNIT_OF_PAY: 'Hour', PWD_OES_WAGE_LEVEL: 'Level II', PWD_SOC_CODE: '15-1252' });
    const perm = await wages.caseWageContext(db, { CASE_NUMBER: 'G-1', RECEIVED_DATE: new Date('2027-03-01'), JOB_OPP_PWD_NUMBER: 'P-1', PWD_SOC_CODE: '15-1252',
        PRIMARY_WORKSITE_POSTAL_CODE: '95134', JOB_OPP_WAGE_FROM: 230000, JOB_OPP_WAGE_PER: 'Year' }, 'perm', { today });
    assert.equal(perm.release.label, '2026-27');
    assert.equal(perm.basis.field, 'linked PWD determination');
    assert.equal(perm.prevailingWage.fromLinkedPwd, 'P-1');
    assert.equal(perm.offer.level, 3);
    assert.equal(perm.lotteryEntries, null, 'lottery entries are only for H-1B');
    assert.equal((await wages.caseWageContext(db, { ...lca, PW_OES_YEAR: null, RECEIVED_DATE: new Date('2019-05-01') }, 'h1b', { today })).reason, 'before-coverage');

    // DOL republishes 2026-27: the new table replaces the old one, which is removed.
    files['2026-27'] = { updated: 'December 1, 2026', etag: 'a2', body: archive(release({ scale: 1.1 })) };
    const third = await wages.runWageImport(db, { fetcher: flag.fetcher, minimum: MINIMUM });
    assert.deepEqual(third.map(item => item.status), ['imported', 'unchanged']);
    assert.equal(await db.collection(wages.WAGES).countDocuments({ release: 'OFLC_Wages_2026-27' }), 3);
    const stored = await db.collection(wages.RELEASES).findOne({ _id: 'OFLC_Wages_2026-27' });
    assert.equal(stored.versions.length, 2);
    assert.equal(stored.updatedOn, '2026-12-01');
    const updated = await wages.lookupWages(db, { soc: '15-1252', place: 'area:41940', today });
    assert.equal(updated.alc.hourly[0], 80.81);
    assert.equal(updated.release.effectiveFrom, '2026-07-01', 'a republished file replaces the year, from July 1');
});
