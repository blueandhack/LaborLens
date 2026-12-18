const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { parseProcessingTimesPage, summarize, parseMonth, parseAsOf } = require('../services/processingTimes');

const page = readFileSync(path.join(__dirname, 'fixtures/flag-processing-times.html'), 'utf8');

test('reads the PWD queues, remaining requests and PERM averages from the FLAG page', () => {
    const parsed = parseProcessingTimesPage(page);
    assert.equal(parsed.pwd.asOf, '2026-11-30');
    assert.deepEqual(parsed.pwd.queues, [
        { queue: 'CW-1', oews: '2026-10', nonOews: null },
        { queue: 'H-1B', oews: '2026-08', nonOews: '2026-07' },
        { queue: 'H-2B', oews: '2026-10', nonOews: null },
        { queue: 'PERM', oews: '2026-08', nonOews: '2026-07' },
    ]);
    assert.deepEqual(parsed.pwd.redeterminations, [{ queue: 'H-1B', month: '2026-09' }, { queue: 'PERM', month: '2026-09' }]);
    assert.deepEqual(parsed.pwd.centerDirectorReviews.map(row => row.queue), ['CW-1', 'H-1B', 'H-2B', 'PERM']);
    assert.equal(parsed.pwd.centerDirectorReviews[0].month, null);
    const perm = parsed.pwd.remaining.find(row => row.queue === 'PERM');
    assert.deepEqual(perm.months.map(row => row.month), ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']);
    assert.deepEqual(perm.months.map(row => row.count), [7, 100, 5090, 14365, 13123, 11199]);
    // "2.242" is a count written with a period; it is read as 2,242 and reported.
    assert.equal(parsed.pwd.remaining.find(row => row.queue === 'H-2B').months.at(-1).count, 2242);
    assert.equal(parsed.warnings.length, 1);
    assert.match(parsed.warnings[0], /2\.242/);

    assert.equal(parsed.perm.asOf, '2026-12-12');
    assert.deepEqual(parsed.perm.queues, [{ queue: 'Reconsideration Request to CO', month: '2026-06' }]);
    assert.equal(parsed.perm.averageDaysAsOf, '2026-11-30');
    // The queue name sits on the middle row; all three rows are analyst review.
    assert.deepEqual(parsed.perm.averageDays, [
        { queue: 'Analyst Review', periodDays: 30, days: 300 },
        { queue: 'Analyst Review', periodDays: 90, days: 315 },
        { queue: 'Analyst Review', periodDays: 180, days: 360 },
    ]);
});

test('ignores commented-out tables and fails loudly when the page changes shape', () => {
    // The page keeps an old copy of its footnotes in an HTML comment; a table there must not be read.
    const commented = page.replace('<p><strong>Prevailing Wage', '<!-- <table><tr><th>Processing Queue</th><th>OEWS Receipt Date</th></tr><tr><td>PERM</td><td>January 1999</td></tr></table> --><p><strong>Prevailing Wage');
    assert.equal(parseProcessingTimesPage(commented).pwd.queues.find(row => row.queue === 'PERM').oews, '2026-08');
    assert.throws(() => parseProcessingTimesPage(page.replace(/OEWS Receipt Date/g, 'Receipt')), /PWD processing queue table/);
    assert.throws(() => parseProcessingTimesPage(page.replace(/Calendar Days/g, 'Days')), /PERM average processing days/);
    assert.throws(() => parseProcessingTimesPage(page.replace('August 2026</td><td headers="c">July 2026</td></tr><tr><td headers="a">H-2B', 'Augtober 2026</td><td headers="c">July 2026</td></tr><tr><td headers="a">H-2B')), /Unexpected month/);
    assert.throws(() => parseProcessingTimesPage(page.replace('<td>5,090</td>', '<td>about 5k</td>')), /unexpected count/);
    // A receipt month later than the page's own date is a misreading, not data.
    assert.throws(() => parseProcessingTimesPage(page.replace('<td>November 2026</td><td>11,199', '<td>December 2026</td><td>11,199')), /after the page's date/);
    assert.throws(() => parseProcessingTimesPage('<html><body>Service unavailable</body></html>'), /missing or changed/);
});

test('month and date cells', () => {
    assert.equal(parseMonth('Sept. 2026'), '2026-09');
    assert.equal(parseMonth('may 2025'), '2025-05');
    assert.equal(parseMonth('--'), null);
    assert.equal(parseMonth(''), null);
    assert.throws(() => parseMonth('2026-08'), /Unexpected month/);
    assert.equal(parseAsOf('Processing Times (as of 2/3/2027) and (as of 11/30/2026)'), '2026-11-30');
    assert.equal(parseAsOf('no date'), null);
    assert.throws(() => parseAsOf('(as of 2/30/2026)'), /Unexpected date/);
});

test('exact nearest-rank percentiles from day counts, with too-small months left blank', () => {
    const histogram = Array.from({ length: 100 }, (_, index) => [index + 1, 1]);
    const summary = summarize([...histogram, [null, 4]]);
    assert.deepEqual(summary, { count: 104, measured: 100, unmeasured: 4, p10: 10, p25: 25, p50: 50, p75: 75, p90: 90, mean: 51 });
    assert.deepEqual(summarize([[300, 40], [10, 10]]), { count: 50, measured: 50, unmeasured: 0, p10: 10, p25: 300, p50: 300, p75: 300, p90: 300, mean: 242 });
    const few = summarize([[100, 29]]);
    assert.equal(few.count, 29);
    assert.equal(few.p50, null);
});
