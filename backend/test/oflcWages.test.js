const { test } = require('node:test');
const assert = require('node:assert/strict');
const wages = require('../services/oflcWages');
const geo = require('../services/geo');
const { release, archive, PAGE } = require('./oflcFixtures');

test('the FLAG page lists each wage year with its update date, keeping only DOL files', () => {
    const html = PAGE([['7/2026 - 6/2027', 'July 1, 2026', 'https://flag.dol.gov/sites/default/files/wages/OFLC_Wages_2026-27.zip'],
        ['7/2025 - 6/2026', 'August 1st, 2025', '/sites/default/files/wages/OFLC_Wages_2025-26.zip'],
        ['7/2024 - 6/2025', 'July 1, 2024', 'https://example.com/OFLC_Wages_2024-25.zip'],
        ['7/2023 - 6/2024', 'July 1, 2023', 'https://flag.dol.gov/sites/default/files/wages/OFLC_Wages_2023-25.zip']]);
    const found = wages.discoverReleases(html);
    assert.deepEqual(found.map(item => [item.id, item.label, item.wageYear, item.updatedOn]),
        [['OFLC_Wages_2026-27', '2026-27', 2026, '2026-07-01'], ['OFLC_Wages_2025-26', '2025-26', 2025, '2025-08-01']]);
    assert.equal(found[1].url, 'https://flag.dol.gov/sites/default/files/wages/OFLC_Wages_2025-26.zip');
    // A local copy of the page may link its own files.
    assert.equal(wages.discoverReleases(PAGE([['', 'July 1, 2026', '/OFLC_Wages_2026-27.zip']]), 'http://127.0.0.1:9/page.html')[0].url, 'http://127.0.0.1:9/OFLC_Wages_2026-27.zip');
});

test('CSV rows keep quoted commas, quotes and line breaks, with any line ending', () => {
    const rows = [...wages.csvRows('"a","b, c"\r\n"say ""hi""",2\n"two\nlines",\n\n')];
    assert.deepEqual(rows, [['a', 'b, c'], ['say "hi"', '2'], ['two\nlines', '']]);
    assert.equal(wages.decodeText(Buffer.from([0x22, 0x41, 0xf1, 0x22])), '"Añ"', 'Windows-1252 when not UTF-8');
    assert.equal(wages.decodeText(Buffer.from('﻿Area', 'utf8')), 'Area');
});

test('ladders are read with their labels, and yearly-only rows are recognized in unlabelled files', () => {
    const warnings = new Set();
    const parsed = wages.parseLadder(release().alc, 'ALC_Export.csv', warnings);
    assert.equal(parsed.count, 5);
    assert.equal(parsed.bySoc.get('15-1252')['41940'], '1,73.46,89.94,106.43,122.91,106.59,');
    assert.equal(parsed.bySoc.get('25-1022')['41940'].split(',').pop(), 'A');
    assert.equal(parsed.bySoc.get('29-1214')['41940'], '1,,,,,147.95,H');
    const old = wages.parseLadder(release({ labelled: false }).alc, 'ALC_Export.csv', warnings);
    assert.equal(old.bySoc.get('25-1022')['41940'].split(',').pop(), 'A');
    assert.equal(old.bySoc.get('15-1252')['41940'].split(',').pop(), '');
    assert.equal(warnings.size, 0);
    assert.throws(() => wages.parseLadder('"Area","SocCode"\n"1","2"\n', 'ALC_Export.csv', warnings), /missing column geolvl/);
    const bad = '"Area","SocCode","GeoLvl","Level1","Level2","Level3","Level4","Average"\n' + Array(20).fill('"x","15-1252",1,"1","2","3","4","5"').join('\n');
    assert.throws(() => wages.parseLadder(bad, 'ALC_Export.csv', new Set()), /20 rows could not be read/);
});

test('geography matches counties despite accents and abbreviations, and keeps New England towns', () => {
    const warnings = new Set();
    const { areas, unmatched } = wages.parseGeography(release().geography, warnings);
    assert.deepEqual(areas['41940'].counties, ['06085', '06069']);
    assert.deepEqual(areas['7200001'].counties, ['72011'], 'Anasco Municipio is Añasco');
    assert.deepEqual(areas['6600001'].counties, ['66010'], 'Guam villages belong to Guam');
    assert.deepEqual(unmatched, []);
    const towns = wages.parseGeography(release({ towns: true }).geography, warnings);
    assert.deepEqual(towns.areas['71650'].towns, ['MA|cambridge', 'MA|newton']);
    assert.deepEqual(towns.areas['71650'].counties, []);
    assert.equal(wages.placeKey('Añasco Municipio'), 'anasco municipio');
    const garbled = require('../data/geo/counties.json').counties.filter(county => /[ÃÂ][\u0080-\u00bf]/.test(county.name));
    assert.deepEqual(garbled, [], 'county names are UTF-8, not Latin-1 decoded');
    assert.equal(wages.placeKey('St. Albans town'), 'saint albans town');
});

test('archives are read from any folder, only when each table is needed', async () => {
    const files = await wages.readArchive(archive(release()));
    assert.deepEqual(Object.keys(files).sort(), ['alc', 'crosswalk', 'edc', 'geography', 'occupations']);
    assert.equal(typeof files.alc, 'function');
    assert.match(await files.alc(), /^"Area","SocCode"/);
    const { alc: _alc, ...withoutAlc } = release();
    await assert.rejects(wages.readArchive(archive({ ...withoutAlc, alc: undefined }, '')).then(() => {}), /no ALC_Export\.csv/);
});

test('stored rows decode to hourly and yearly levels, and levels are met with a dollar for rounding', () => {
    const hourly = wages.decodeCell('1,73.46,89.94,106.43,122.91,106.59,');
    assert.deepEqual(hourly.yearly, [152796.8, 187075.2, 221374.4, 255652.8]);
    assert.equal(hourly.unit, 'hour');
    const yearly = wages.decodeCell('1,93980,110837,127693,144550,127860,A');
    assert.deepEqual(yearly.yearly, [93980, 110837, 127693, 144550]);
    assert.deepEqual(yearly.hourly, [45.18, 53.29, 61.39, 69.5]);
    const high = wages.decodeCell('1,,,,,147.95,H');
    assert.equal(high.yearly, null); assert.equal(high.flag, 'high'); assert.equal(high.meanYearly, 307736);
    assert.equal(wages.levelMet(152796, hourly.yearly), 1, '152,797 rounded down still meets Level I');
    assert.equal(wages.levelMet(152700, hourly.yearly), 0);
    assert.equal(wages.levelMet(205000, hourly.yearly), 2);
    assert.equal(wages.levelMet(300000, hourly.yearly), 4);
    assert.equal(wages.levelMet(200000, null), null);
    assert.equal(wages.matchLevel(89.94, 'Hour', hourly), 2);
    assert.equal(wages.matchLevel(187075, 'Year', hourly), 2);
    assert.equal(wages.matchLevel(15589.6, 'Month', hourly), 2);
    assert.equal(wages.matchLevel(106.59, 'Hour', hourly), 'mean');
    assert.equal(wages.matchLevel(190000, 'Year', hourly), null);
    assert.equal(wages.matchLevel(100, 'Per Piece', hourly), null);
});

test('the wage year comes from a reported table period or a date, and later files start on their update date', () => {
    assert.equal(wages.tableYear('7/1/2025 - 6/30/2026'), 2025);
    assert.equal(wages.tableYear('2016'), null);
    assert.equal(wages.tableYear('1/1/2025 - 12/31/2025'), null);
    const releases = [
        { key: 'b', label: '2026-27', wageYear: 2026, effectiveFrom: '2026-12-01' },
        { key: 'a', label: '2026-27', wageYear: 2026, effectiveFrom: '2026-07-01' },
        { key: 'c', label: '2025-26', wageYear: 2025, effectiveFrom: '2025-07-01' },
    ];
    assert.equal(wages.releaseFor(releases, new Date('2026-06-30T12:00:00Z')).key, 'c');
    assert.equal(wages.releaseFor(releases, new Date('2026-07-01T00:00:00Z')).key, 'a');
    assert.equal(wages.releaseFor(releases, new Date('2026-12-05T00:00:00Z')).key, 'b');
    assert.equal(wages.releaseFor(releases, new Date('2024-01-01')), null);
    assert.deepEqual(wages.yearlyReleases(releases).map(item => item.key), ['c', 'b']);
});

test('occupations fall back to their SOC 2018 successor, older codes and the release alias', () => {
    const modern = { socSet: new Set(['15-1252']), aliases: {} };
    const older = { socSet: new Set(['15-1132', '15-1133']), aliases: {} };
    assert.deepEqual(wages.occupationIn(modern, '15-1252.00'), { soc: '15-1252', reported: '15-1252', exact: true });
    assert.deepEqual(wages.occupationIn(modern, '15-1132'), { soc: '15-1252', reported: '15-1132', exact: false });
    assert.deepEqual(wages.occupationIn(older, '15-1252'), { soc: '15-1132', reported: '15-1252', exact: false });
    assert.deepEqual(wages.occupationIn({ socSet: new Set(['15-1035']), aliases: { '15-1132': '15-1035' } }, '15-1132'), { soc: '15-1035', reported: '15-1132', exact: false });
    assert.equal(wages.occupationIn(modern, 'n/a'), null);
});

test('places resolve by ZIP, town, county name, an earlier area’s counties, or principal city', () => {
    const index = { areas: { '41940': { name: 'San Jose-Sunnyvale-Santa Clara, CA', state: 'CA', states: ['CA'], counties: ['06085', '06069'], towns: [] },
        '71650': { name: 'Boston-Cambridge-Nashua, MA-NH', state: 'MA', states: ['MA', 'NH'], counties: [], towns: ['MA|cambridge'] } },
    byCounty: new Map([['06085', ['41940']], ['06069', ['41940']]]), byTown: new Map([['MA|cambridge', '71650']]) };
    assert.deepEqual(wages.resolveArea(index, { zip: '95134', state: 'CA' }), { code: '41940', basis: 'zip', ambiguous: false });
    assert.deepEqual(wages.resolveArea(index, { city: 'CAMBRIDGE', state: 'MA' }), { code: '71650', basis: 'town' });
    assert.deepEqual(wages.resolveArea(index, { countyName: 'SANTA CLARA', state: 'CA' }), { code: '41940', basis: 'county-name', ambiguous: false });
    assert.deepEqual(wages.resolveArea(index, { area: '99999', counties: ['06069'] }), { code: '41940', basis: 'counties' });
    assert.deepEqual(wages.resolveArea(index, { zip: '02139', areaName: 'Boston-Cambridge-Newton, MA-NH', areaStates: ['MA', 'NH'] }), { code: '71650', basis: 'principal-city' });
    assert.equal(wages.resolveArea(index, { zip: '02139' }), null);
    assert.deepEqual(wages.parsePlace('zip:95134'), { zip: '95134' });
    assert.deepEqual(wages.parsePlace('county:06085'), { county: '06085', state: 'CA' });
    assert.throws(() => wages.parsePlace('zip:9513'), /five-digit/);
    assert.throws(() => wages.parsePlace('city:austin'), /Choose a ZIP/);
});

test('reported wages convert to a yearly figure by pay period', () => {
    assert.equal(geo.annualize(89.94, 'Hour'), 187075.19999999998);
    assert.equal(geo.annualize('$4,000', 'Month'), 48000);
    assert.equal(geo.annualize(2000, 'Bi-Weekly'), 52000);
    assert.equal(geo.annualize(100000, 'Year'), 100000);
    assert.equal(geo.annualize(100, 'Piece'), null);
    assert.equal(geo.annualize(null, 'Year'), null);
});
