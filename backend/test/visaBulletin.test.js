const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { parseIndexPage, parseMonthPage, parseCutoff, monthFromText, bulletinUrl } = require('../services/visaBulletin');

const fixture = name => readFileSync(path.join(__dirname, 'fixtures/visa-bulletin', name), 'utf8');
const cells = (parsed, category) => Object.fromEntries(Object.entries(parsed.cells[category]).map(([country, cell]) => [country, cell.value]));

test('the index lists every monthly page once, newest first, on USCIS’s public host', () => {
    const { months, warnings } = parseIndexPage(fixture('index.html'));
    assert.deepEqual(warnings, []);
    assert.equal(months.length, 135);
    assert.equal(months[0].month, '2026-12');
    assert.equal(months.at(-1).month, '2015-10');
    assert.equal(new Set(months.map(entry => entry.month)).size, months.length);
    assert.ok(months.every(entry => entry.url.startsWith('https://www.uscis.gov/green-card/')));
    // January 2026 is linked on USCIS's editing host; it is read from the public site.
    assert.match(months.find(entry => entry.month === '2026-01').url, /^https:\/\/www\.uscis\.gov\/.*-120$/);
    assert.throws(() => parseIndexPage('<a href="/x/when-to-file-your-adjustment-of-status-application-1">May 2026</a>'), /only 1/);
    const other = parseIndexPage(fixture('index.html').replace('href="/green-card', 'href="https://example.com/green-card'));
    assert.equal(other.warnings.length, 1);
});

test('a month whose USCIS page gives Dates for Filing', () => {
    const parsed = parseMonthPage(fixture('2026-12.html'), '2026-12');
    assert.deepEqual(parsed.charts, ['filing']);
    assert.deepEqual(parsed.columns, ['ALL', 'CN', 'IN', 'MX', 'PH']);
    assert.deepEqual(cells(parsed, 'EB2'), { ALL: '2026-03-15', CN: '2023-01-01', IN: '2015-01-15', MX: '2026-03-15', PH: '2026-03-15' });
    assert.deepEqual(cells(parsed, 'EB1'), { ALL: 'C', CN: '2024-07-01', IN: '2024-07-01', MX: 'C', PH: 'C' });
    assert.deepEqual(Object.keys(parsed.cells), ['EB1', 'EB2', 'EB3', 'EW']);
    assert.deepEqual(parsed.warnings, []);
});

test('a month whose USCIS page gives Final Action Dates, including unavailable (U)', () => {
    const parsed = parseMonthPage(fixture('2026-09.html'), '2026-09');
    assert.deepEqual(parsed.charts, ['final']);
    assert.equal(parsed.cells.EB2.IN.value, 'U');
    assert.equal(parsed.cells.EB3.IN.value, '2014-01-01');
    assert.ok(Object.values(parsed.cells).every(row => Object.values(row).every(cell => cell.chart === 'final')));
});

test('a split month takes each cell from the chart that gives it', () => {
    // January 2020: Final Action Dates for EB-3 where they were current, Dates for Filing for the rest.
    const parsed = parseMonthPage(fixture('2020-01.html'), '2020-01');
    assert.deepEqual(parsed.charts, ['filing', 'final']);
    assert.deepEqual(parsed.columns, ['ALL', 'CN', 'ESGH', 'IN', 'MX', 'PH', 'VN']);
    assert.equal(parsed.cells.EB3.ALL.chart, 'final');
    assert.equal(parsed.cells.EB3.IN.chart, 'filing');
    assert.equal(parsed.cells.EB2.IN.chart, 'filing');
    assert.deepEqual(parsed.warnings, []);
});

test('older layouts: a heading before the table, and a heading that names no chart', () => {
    const january = parseMonthPage(fixture('2016-01.html'), '2016-01');
    assert.deepEqual(january.charts, ['final']);
    assert.equal(january.cells.EB2.IN.value, '2008-02-01');
    const october = parseMonthPage(fixture('2016-10.html'), '2016-10');
    assert.deepEqual(october.charts, []);
    assert.equal(october.cells.EB2.IN.chart, null);
    assert.match(october.warnings[0], /does not say which chart/);
});

test('pages that cannot be read with confidence fail', () => {
    assert.throws(() => parseMonthPage(fixture('2026-12.html'), '2026-11'), /does not name that month/);
    assert.throws(() => parseMonthPage(fixture('2026-12.html').replace(/INDIA/g, 'ATLANTIS'), '2026-12'), /unexpected column "ATLANTIS"/);
    assert.throws(() => parseMonthPage(fixture('2026-12.html').replace(/>2nd</g, '>Second<'), '2026-12'), /no EB2 row/);
    assert.throws(() => parseMonthPage(fixture('2026-12.html').replace(/\d{2}(JAN|MAR|JUL|AUG|OCT|JUN)\d{2}/g, '??'), '2026-12'), /could not be read/);
    assert.throws(() => parseMonthPage('<p>December 2026</p>', '2026-12'), /no employment-based table/);
});

test('cutoff dates, centuries and bulletin links', () => {
    assert.equal(parseCutoff('01JAN15', '2026-12'), '2015-01-01');
    assert.equal(parseCutoff(' 15MAR26 ', '2026-12'), '2026-03-15');
    assert.equal(parseCutoff('08MAY99', '2021-02'), '1999-05-08');
    assert.equal(parseCutoff('01JAN27', '2026-12'), '2027-01-01');
    assert.equal(parseCutoff('c', '2026-12'), 'C');
    assert.equal(parseCutoff('U*', '2026-12'), 'U');
    assert.equal(parseCutoff('31FEB20', '2026-12'), undefined);
    assert.equal(parseCutoff('Use Dates for Filing Chart below', '2020-01'), undefined);
    assert.equal(monthFromText('USCIS May 2021 Adjustment of Status Filing Charts'), '2021-05');
    assert.equal(monthFromText('Coming soon'), null);
    assert.equal(bulletinUrl('2026-12'), 'https://travel.state.gov/content/travel/en/legal/visa-law0/visa-bulletin/2027/visa-bulletin-for-december-2026.html');
    assert.equal(bulletinUrl('2026-09'), 'https://travel.state.gov/content/travel/en/legal/visa-law0/visa-bulletin/2026/visa-bulletin-for-september-2026.html');
});
