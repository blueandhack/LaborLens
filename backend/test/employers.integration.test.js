const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const express = require('express');
const { randomUUID } = require('node:crypto');
const { programs, searchIndexes } = require('../services/searchConfig');
const { addWorksite, normalizeWorksites } = require('../services/worksites');
const { refreshDirectory, suggestions, computeProfile, getProfile, slugFor, refreshFeatured, refreshRequested, sitemapEmployers, backfillProfiles, cacheIdFor } = require('../services/employers');
const { searchCases, countCases, buildSearch, invalidateCounts } = require('../services/caseSearch');
const { computeInsights } = require('../services/searchInsights');
const { createEmployerRoutes } = require('../routes/employers');
const { refreshIdentities } = require('../services/employerIdentity');

test('employer directory, profiles and indexed worksite search preserve identity and source semantics', { skip: !process.env.MONGO_TEST_URI }, async t => {
    const connection = await mongoose.createConnection(process.env.MONGO_TEST_URI, { dbName: 'employers_' + randomUUID().replaceAll('-', ''), autoIndex: false }).asPromise();
    const models = {};
    t.after(async () => { invalidateCounts(); await connection.dropDatabase(); await connection.close(); });
    for (const [program, config] of Object.entries(programs)) {
        const Model = connection.model(program, new mongoose.Schema({}, { strict: false }), config.collection); models[program] = Model;
        for (const index of searchIndexes(program)) await Model.collection.createIndex(index.key, { name: index.name, ...(index.partialFilterExpression ? { partialFilterExpression: index.partialFilterExpression } : {}) });
        const rows = Array.from({ length: 32 }, (_, i) => {
            const name = i < 30 ? 'Synthropic, Inc.' : 'Synthropic INC';
            const city = i % 2 ? 'San Francisco' : 'California City', state = 'CA';
            return addWorksite({ CASE_NUMBER: `${program}-${i}`, [config.employer]: name, [config.company]: name.toLowerCase(),
                [config.city]: 'austin', [config.state]: 'TX', EMPLOYER_CITY: 'Austin', EMP_CITY: 'Austin',
                WORKSITE_CITY: city, WORKSITE_STATE: state, PRIMARY_WORKSITE_CITY: city, PRIMARY_WORKSITE_STATE: state,
                JOB_TITLE: 'Software Engineer', JOB_TITLE_LOWER: 'software engineer',
                [config.date]: new Date(i < 20 ? '2025-06-01' : '2024-06-01'), RECEIVED_DATE: new Date('2024-01-01'),
                CASE_STATUS: i % 2 ? 'Certified-Withdrawn' : 'Certified',
                WAGE_RATE_OF_PAY_FROM: i % 2 ? 70 : 120000, WAGE_RATE_OF_PAY_TO: i % 2 ? 90 : 150000, WAGE_UNIT_OF_PAY: i % 2 ? 'Hour' : 'Year',
                JOB_OPP_WAGE_FROM: 100000, JOB_OPP_WAGE_TO: 120000, JOB_OPP_WAGE_PER: 'Year', PWD_WAGE_RATE: 60, PWD_UNIT_OF_PAY: 'Hour',
                _DOL_SOURCE: { url: 'https://www.dol.gov/sites/dolgov/files/example.xlsx', filename: 'example.xlsx', fiscalYear: 2025 },
            }, program);
        });
        rows.push({ CASE_NUMBER: `${program}-missing-location`, [config.company]: 'other employer', [config.employer]: 'Other Employer', [config.state]: 'CA', [config.city]: 'california city' });
        await Model.collection.insertMany(rows);
        const processed = await normalizeWorksites(Model, program);
        assert.equal(processed, 1);
        assert.equal(await normalizeWorksites(Model, program), 0, 'normalization is resumable and idempotent');
    }
    await t.test('worksite and employer location are independent, overlapping branches are deduplicated', async () => {
        for (const [program, Model] of Object.entries(models)) {
            for (const input of [{ worksite: 'ca' }, { worksite: 'ca', location: 'TX' }, { worksite: 'ca', location: 'CA' },
                { worksite: 'san', company: 'Synthropic' }, { worksite: 'CA', employer: 'synthropic, inc.', jobTitle: 'software' },
                { worksite: 'CA', page: '2', limit: '12' }, { worksite: 'CA', receivedYear: '2024' }]) {
                invalidateCounts(); const spec = buildSearch(program, input);
                const expected = await Model.collection.find(spec.query).sort(spec.sort).skip(spec.skip).limit(spec.limit + 1).toArray();
                const result = await searchCases(Model, program, { ...input, count: 'deferred' });
                assert.deepEqual(result.cases.map(row => String(row._id)), expected.slice(0, spec.limit).map(row => String(row._id)));
                assert.equal(result.hasNextPage, expected.length > spec.limit);
                const total = (await countCases(Model, program, input)).totalCount;
                assert.equal(total, await Model.collection.countDocuments(spec.query));
                const insights = await computeInsights(Model, program, input);
                assert.equal(insights.totalCount, total, 'worksite insights must not double count a matching city and state');
            }
            assert.equal((await countCases(Model, program, { worksite: 'CA' })).totalCount, 32, 'an employer address cannot fill a missing worksite');
        }
    });
    await t.test('normal worksite pages select covered IDs and fetch only displayed disclosures', async () => {
        await connection.db.command({ profile: 2 });
        try {
            for (const [program, Model] of Object.entries(models)) {
                invalidateCounts();
                await searchCases(Model, program, { worksite: 'CA', company: 'Synthropic', count: 'deferred', limit: '12' });
                await countCases(Model, program, { worksite: 'CA', company: 'Synthropic' });
            }
        } finally { await connection.db.command({ profile: 0 }); }
        const reads = await connection.db.collection('system.profile').find({ ns: { $in: Object.values(programs).map(config => connection.name + '.' + config.collection) },
            $or: [{ 'command.find': { $exists: true } }, { 'command.aggregate': { $exists: true } }] }).toArray();
        assert(reads.length > 3);
        for (const read of reads) assert(read.docsExamined <= 12, 'worksite selection/count must read covered metadata, not full matching disclosures');
    });
    await t.test('directory groups capitalization only, with separate punctuation variants and indexed suggestions', async () => {
        await refreshDirectory(connection.db, models);
        const matches = await suggestions(connection.db, 'Synthropic INC');
        assert.equal(matches.length, 2); assert.notEqual(matches[0].id, matches[1].id);
        assert.equal(matches[0].name, 'Synthropic, Inc.', 'the substantial filing history should precede minor spelling variants');
        assert.equal(matches.find(row => row.name === 'Synthropic, Inc.').programs.h1b.count, 30);
        assert.equal(matches.find(row => row.name === 'Synthropic INC').programs.h1b.count, 2);
        const plan = await connection.db.collection('employers').find({ searchKey: /^synthropic/ }).sort({ searchKey: 1, _id: 1 }).limit(8).explain('executionStats');
        assert(plan.executionStats.totalKeysExamined <= 8);
        await assert.rejects(suggestions(connection.db, { $ne: '' }), error => error.status === 400);
    });
    await t.test('complete profiles separate programs, wage periods, date years and source provenance', async () => {
        const employer = await connection.db.collection('employers').findOne({ key: 'synthropic, inc.' });
        await computeProfile(connection.db, models, employer);
        const profile = await getProfile(connection.db, models, employer.slug, { refresh: false });
        assert.equal(profile.ready, true);
        assert.equal(profile.summaries.h1b.totalCount, 30);
        assert.equal(profile.summaries.h1b.recent.length, 5);
        const wages = profile.summaries.h1b.wages;
        assert.equal(wages.find(row => row._id === 'HOUR').minimum, 70);
        assert.equal(wages.find(row => row._id === 'HOUR').maximum, 90);
        assert.equal(wages.find(row => row._id === 'YEAR').minimum, 120000);
        assert.equal(profile.summaries.pwd.wages[0].maximum, 60);
        assert.deepEqual(profile.summaries.h1b.timeline, [{ _id: 2024, count: 10 }, { _id: 2025, count: 20 }]);
        assert.equal(profile.summaries.h1b.sources[0].filename, 'example.xlsx');
        assert.equal(await getProfile(connection.db, models, 'invalid', { refresh: false }), null);
        const before = (await suggestions(connection.db, 'Synthropic')).map(row => row.id).sort();
        await refreshDirectory(connection.db, models);
        assert.deepEqual((await suggestions(connection.db, 'Synthropic')).map(row => row.id).sort(), before, 'refresh must preserve profile URLs');
    });
    await t.test('recent pay keeps annual wages only, by job title, with wage levels I–IV', async () => {
        const config = programs.h1b, year = new Date().getUTCFullYear();
        const row = (i, title, wage, unit, level, date = new Date(Date.UTC(year, 0, 15))) => addWorksite({ CASE_NUMBER: `pay-${i}`,
            [config.employer]: 'Pay Example LLC', [config.company]: 'pay example llc', [config.city]: 'austin', [config.state]: 'TX',
            WORKSITE_CITY: 'Austin', WORKSITE_STATE: 'TX', JOB_TITLE: title, JOB_TITLE_LOWER: title.toLowerCase(), [config.date]: date,
            CASE_STATUS: 'Certified', WAGE_RATE_OF_PAY_FROM: wage, WAGE_UNIT_OF_PAY: unit, ...(level ? { PW_WAGE_LEVEL: level } : {}) }, 'h1b');
        let i = 0;
        await models.h1b.collection.insertMany([
            ...Array.from({ length: 12 }, (_, n) => row(i++, 'DATA SCIENTIST', 150000, 'Year', n < 8 ? 'II' : 'IV')),
            ...Array.from({ length: 6 }, () => row(i++, 'Analyst', 80000, 'Year', 'I')),
            ...Array.from({ length: 3 }, () => row(i++, 'Intern', 50000, 'Year')),
            // Hourly rates are never converted; implausible annual amounts and older years are left out.
            ...Array.from({ length: 4 }, () => row(i++, 'Analyst', 50, 'Hour', 'Level III')),
            ...Array.from({ length: 2 }, () => row(i++, 'Analyst', 5000, 'Year')),
            ...Array.from({ length: 3 }, () => row(i++, 'Analyst', 300000, 'Year', 'IV', new Date('2015-06-01'))),
        ]);
        await normalizeWorksites(models.h1b, 'h1b');
        await refreshDirectory(connection.db, models);
        const employer = await connection.db.collection('employers').findOne({ key: 'pay example llc' });
        const snapshot = await computeProfile(connection.db, models, employer);
        assert.equal(snapshot.content, 2);
        const { pay, levels } = snapshot.summaries.h1b;
        assert.equal(pay.from, year - 2);
        assert.deepEqual([pay.count, pay.p25, pay.median, pay.p75], [21, 80000, 150000, 150000]);
        assert.deepEqual(pay.titles.map(title => [title.title, title.count, title.median]), [['DATA SCIENTIST', 12, 150000], ['Analyst', 6, 80000]],
            'titles need five annual cases; the intern median is not shown');
        assert.deepEqual(levels.counts, { 1: 6, 2: 8, 3: 4, 4: 4 });
        assert.equal(levels.unknown, 5);
        const profile = await getProfile(connection.db, models, employer.slug, { refresh: false });
        assert.equal(profile.ready, true);
        assert.equal(profile.indexable, false, '30 filings are too few for search engines');
    });
    await t.test('PERM and PWD summaries measure decided cases over the national summary’s year', async () => {
        const { COLLECTION, SCHEMA_VERSION } = require('../services/processingTimes');
        await connection.db.collection(COLLECTION).insertOne({ _id: 'disclosures', schemaVersion: SCHEMA_VERSION,
            perm: { recent: { from: '2024-10', to: '2025-09', queues: { PERM: { count: 100, measured: 100, p25: 300, p50: 400, p75: 500, denied: 3 } } } },
            pwd: { recent: { from: '2024-10', to: '2025-09', queues: { PERM: { count: 50, measured: 50, p50: 99 } } } } });
        const employer = await connection.db.collection('employers').findOne({ key: 'synthropic, inc.' });
        await computeProfile(connection.db, models, employer);
        const { summaries } = await getProfile(connection.db, models, employer.slug, { refresh: false });
        // Of 30 PERM cases, the 20 decided June 2025 fall in the year; withdrawals are left out.
        const perm = summaries.perm.processing;
        assert.deepEqual([perm.from, perm.to, perm.minCases], ['2024-10', '2025-09', 10]);
        assert.equal(perm.queues.PERM.count, 10);
        assert.equal(perm.queues.PERM.p50, 517);
        assert.equal(perm.queues.PERM.denied, 0);
        assert.equal(perm.national.PERM.p50, 400);
        // Certified is not a PWD outcome, so no PWD request is measured.
        assert.deepEqual(summaries.pwd.processing.queues, {});
        assert.equal(summaries.pwd.processing.national.PERM.p50, 99);
        assert.equal(summaries.h1b.processing, undefined);
        await connection.db.collection(COLLECTION).deleteOne({ _id: 'disclosures' });
    });
    await t.test('requested profiles outside the featured cap are still materialized', async () => {
        const variants = await connection.db.collection('employers').find({ searchKey: 'synthropic inc' }).limit(3).toArray();
        assert.equal(variants.length, 2);
        await connection.db.collection('employer_profiles').deleteMany({});
        await connection.db.collection('employer_profile_requests').insertOne({ _id: variants[1]._id, requestedAt: new Date() });
        await refreshFeatured(connection.db, models, { maxProfiles: 1 });
        assert(await connection.db.collection('employer_profiles').findOne({ _id: variants[1]._id }), 'a candidate skipped by the featured limit still needs its requested summary');
    });
    await t.test('the nightly job works through every requested summary, and one failure never stops it', async () => {
        // Models whose summary for "synthropic inc" times out, as a very large employer's does.
        const timeout = () => Object.assign(new Error('operation exceeded time limit'), { code: 50 });
        const slow = Object.fromEntries(Object.entries(models).map(([program, Model]) => {
            const collection = new Proxy(Model.collection, { get(target, key) {
                if (key === 'aggregate') return (pipeline, options) => { if (JSON.stringify(pipeline[0]).includes('"synthropic inc"')) throw timeout(); return target.aggregate(pipeline, options); };
                const value = target[key]; return typeof value === 'function' ? value.bind(target) : value;
            } });
            return [program, new Proxy(Model, { get(target, key) { if (key === 'collection') return collection; const value = target[key]; return typeof value === 'function' ? value.bind(target) : value; } })];
        }));
        const requests = connection.db.collection('employer_profile_requests');
        const [failing, working] = await Promise.all(['synthropic inc', 'synthropic, inc.'].map(key => connection.db.collection('employers').findOne({ key })));
        const other = await connection.db.collection('employers').findOne({ key: 'other employer' });
        await connection.db.collection('employer_profiles').deleteMany({});
        await requests.deleteMany({});
        await requests.insertMany([
            { _id: failing._id, requestedAt: new Date('2026-12-01') },
            { _id: 'f'.repeat(24), requestedAt: new Date('2026-12-02') },
            { _id: working._id, requestedAt: new Date('2026-12-03') },
            { _id: other._id, requestedAt: new Date('2026-12-04') },
        ]);
        // Past the deadline, only the minimum is attempted.
        assert.deepEqual(await refreshRequested(connection.db, slow, { deadline: Date.now() - 1, minimum: 0 }), { done: 0, failed: 0 });
        const events = [];
        const result = await refreshRequested(connection.db, slow, { deadline: Date.now() + 60000, minimum: 1, onProgress: event => events.push(event) });
        assert.deepEqual(result, { done: 2, failed: 1 });
        assert.deepEqual((await requests.find().toArray()).map(row => [row._id, row.failures]), [[failing._id, 1]], 'built and unknown requests are removed; the failure stays for the next run');
        assert(await connection.db.collection('employer_profiles').findOne({ _id: other._id }), 'requests after a failure are still built');
        assert.equal(events.filter(event => event.event === 'profile-failed').length, 1);

        // A page request that times out leaves the summary to the nightly job instead of retrying each minute.
        await requests.deleteMany({});
        const before = Date.now();
        await getProfile(connection.db, slow, failing.slug);
        let request;
        for (let i = 0; i < 50 && !request?.retryAfter; i++) { await new Promise(resolve => setTimeout(resolve, 40)); request = await requests.findOne({ _id: failing._id }); }
        assert(request.deferredAt, 'a timeout is recorded as deferred');
        assert(request.retryAfter.getTime() - before > 23 * 60 * 60 * 1000, 'the next page-request attempt waits a day');
        await requests.deleteMany({});
    });
    await t.test('only profiles with enough recent filings are indexed, listed and upgraded', async () => {
        const { isIndexable, INDEX_RULE } = require('../services/employers');
        assert.deepEqual(INDEX_RULE, { minRecent: 25, minTotal: 100 });
        assert.equal(isIndexable({ total: 100, recent: 25 }), true);
        assert.equal(isIndexable({ total: 99, recent: 500 }), false);
        assert.equal(isIndexable({ total: 5000, recent: 24 }), false, 'a large but inactive employer is not indexed');
        const employer = await connection.db.collection('employers').findOne({ key: 'synthropic, inc.' });
        await computeProfile(connection.db, models, employer);
        assert.equal((await getProfile(connection.db, models, employer.slug, { refresh: false })).indexable, false, '90 filings are below the minimum');
        // This year's filings bring the employer to 120 in total.
        const config = programs.h1b, year = new Date().getUTCFullYear();
        await models.h1b.collection.insertMany(Array.from({ length: 30 }, (_, i) => addWorksite({ CASE_NUMBER: `h1b-current-${i}`,
            [config.employer]: 'Synthropic, Inc.', [config.company]: 'synthropic, inc.', [config.city]: 'austin', [config.state]: 'TX',
            WORKSITE_CITY: 'Austin', WORKSITE_STATE: 'TX', JOB_TITLE: 'Software Engineer', [config.date]: new Date(Date.UTC(year, 0, 15)),
            CASE_STATUS: 'Certified', WAGE_RATE_OF_PAY_FROM: 130000, WAGE_UNIT_OF_PAY: 'Year' }, 'h1b')));
        await normalizeWorksites(models.h1b, 'h1b');
        await refreshDirectory(connection.db, models);
        const grown = await connection.db.collection('employers').findOne({ key: 'synthropic, inc.' });
        await computeProfile(connection.db, models, grown);
        assert.equal((await getProfile(connection.db, models, grown.slug, { refresh: false })).indexable, true);
        const listed = (await sitemapEmployers(connection.db)).map(row => row.slug);
        assert(listed.includes(grown.slug));
        assert(!listed.includes(slugFor('pay example llc')), 'small profiles stay out of the sitemap');

        // Snapshots from before the new content still render; the nightly job rebuilds only indexable ones.
        await refreshIdentities(connection.db, models);
        const identities = await Promise.all(['synthropic, inc.', 'pay example llc'].map(key => connection.db.collection('employer_identities').findOne({ keys: key })));
        for (const identity of identities) await computeProfile(connection.db, models, identity);
        const [grownId, payId] = identities.map(cacheIdFor);
        const snapshots = connection.db.collection('employer_profiles');
        await snapshots.updateMany({ _id: { $in: [grownId, payId] } }, { $unset: { content: '' } });
        await backfillProfiles(connection.db, models, { deadline: Date.now() + 60000, minFilings: 1 });
        assert.equal((await snapshots.findOne({ _id: grownId })).content, 2);
        assert.equal((await snapshots.findOne({ _id: payId })).content, undefined);
    });
    await t.test('the top sponsors ranking lists indexable employers by recent H-1B filings', async () => {
        const { topSponsors } = require('../services/employers');
        const year = new Date().getUTCFullYear();
        const ranking = await topSponsors(connection.db);
        assert.equal(ranking.from, year - 2); assert.equal(ranking.to, year);
        const identity = await connection.db.collection('employer_identities').findOne({ keys: 'synthropic, inc.' });
        assert.deepEqual(ranking.employers.map(row => row.slug), [identity.slug], 'small and inactive employers are left out');
        const [row] = ranking.employers;
        assert.equal(row.rank, 1);
        assert(row.filings.h1b >= 30 && row.filings.h1b <= 120);
        assert(row.pay.count >= 10 && row.pay.p25 <= row.pay.median && row.pay.median <= row.pay.p75);
        assert.equal(typeof row.title.title, 'string');
        // Snapshots from an older content version have no recent pay to show.
        await connection.db.collection('employer_profiles').updateOne({ _id: cacheIdFor(identity) }, { $unset: { 'summaries.h1b.pay': '' } });
        assert.equal((await topSponsors(connection.db)).employers[0].pay, null);
        await computeProfile(connection.db, models, identity);
    });
    await t.test('public API, canonical redirects and real missing-page status work together', async () => {
        const app = express(), routes = createEmployerRoutes({ db: () => connection.db, models, render: (url, profile) => `<html><title>${profile?.name || url}</title></html>` });
        app.use('/api/employers', routes.api); app.use('/employers', routes.pages);
        const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
        try {
            const base = `http://127.0.0.1:${server.address().port}`;
            const directory = await fetch(base + '/api/employers?directory=1&sort=name_desc&page=1');
            assert.equal(directory.status, 200); assert.equal((await directory.json()).sort, 'name_desc');
            assert.equal((await fetch(base + '/api/employers?directory=1&sort=unrecognized')).status, 400);
            const trailing = await fetch(base + '/employers/?sort=name_asc&page=2', { redirect: 'manual' });
            assert.equal(trailing.status, 301); assert.equal(trailing.headers.get('location'), '/employers?sort=name_asc&page=2');
            const slug = slugFor('synthropic, inc.');
            const response = await fetch(base + '/api/employers/' + slug); assert.equal(response.status, 200); assert.equal((await response.json()).ready, true);
            const page = await fetch(base + '/employers/' + slug); assert.equal(page.status, 200); assert.match(await page.text(), /Synthropic/);
            assert.equal(page.headers.get('x-robots-tag'), 'index, follow');
            const alias = await fetch(base + '/employers/another-name--' + slug.slice(-24), { redirect: 'manual' }); assert.equal(alias.status, 301); assert.equal(alias.headers.get('location'), '/employers/' + slug);
            assert.equal((await fetch(base + '/employers/missing--' + '0'.repeat(24))).status, 404);
            assert.equal((await fetch(base + '/api/employers?q=a&q=b')).status, 400);
            const ranking = await fetch(base + '/employers/top-h1b-sponsors');
            assert.equal(ranking.status, 200); assert.equal(ranking.headers.get('x-robots-tag'), 'index, follow');
            assert.match(await ranking.text(), /top-h1b-sponsors/);
            assert.equal((await fetch(base + '/employers/top-h1b-sponsors?sort=pay')).headers.get('x-robots-tag'), 'noindex, follow', 'sorted views are not indexed');
            const rankingTrailing = await fetch(base + '/employers/top-h1b-sponsors/', { redirect: 'manual' });
            assert.equal(rankingTrailing.status, 301); assert.equal(rankingTrailing.headers.get('location'), '/employers/top-h1b-sponsors');
            const rankingData = await (await fetch(base + '/api/employers/top-sponsors')).json();
            assert.equal(rankingData.employers.length, 1);
            await connection.db.collection('discovery_state').updateOne({ _id: 'employers' }, { $set: { ready: false, building: true } });
            const pending = await fetch(base + '/employers/missing--' + '0'.repeat(24));
            assert.equal(pending.status, 503); assert.equal(pending.headers.get('retry-after'), '30');
            assert.equal((await getProfile(connection.db, models, slug, { refresh: false })).ready, false, 'an incomplete initial directory cannot publish a partial profile as complete');
            await connection.db.collection('discovery_state').updateOne({ _id: 'employers' }, { $set: { ready: true, building: false } });
        } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
    });
});
