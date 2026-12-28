const { randomUUID } = require('node:crypto');
const { programs, indexNames } = require('./searchConfig');
const { fields: worksiteFields, stringExpression } = require('./worksites');
const { employerPlaces } = require('./map');
const { hintFor } = require('./indexHints');
const { idFor, slugFor, searchKey, nameKey, NAME_VERSION, findIdentity, ensureIdentityIndexes } = require('./employerIdentity');
const { uscisForIdentity } = require('./uscisH1b');
const processingTimes = require('./processingTimes');
const { fields: levelSources, wageLevel } = require('./geo');
const VERSION = 1;
// Snapshots from before recent pay, job-title salaries and wage levels were added still
// render; the nightly job rebuilds the indexable ones first.
const CONTENT_VERSION = 2;
// An employer's median needs fewer cases than a national month's; pages show the count.
const EMPLOYER_MIN_CASES = 10;
// Pay and wage levels describe the last three calendar years, so they stay current.
// Only annual wages from $10,000 to $2,000,000 count; other pay periods are never converted.
const RECENT_YEARS = 3, PAY_MIN = 10000, PAY_MAX = 2000000, TITLE_MIN_CASES = 5, PAY_TITLES = 10;
const recentFrom = (now = new Date()) => now.getUTCFullYear() - RECENT_YEARS + 1;
const ANNUAL_UNITS = ['YEAR', 'YR', 'YEARLY', 'ANNUAL', 'ANNUALLY', 'PER YEAR'];
// Search engines get the profiles with enough recent filings to be useful on their own.
// The rest stay available to visitors and links, marked noindex and left out of the sitemap.
const INDEX_RULE = { minRecent: 25, minTotal: 100 };
const recentFilings = (summaries, from = recentFrom()) => Object.values(summaries || {})
    .reduce((sum, summary) => sum + (summary?.timeline || []).reduce((count, row) => count + (row._id >= from ? row.count : 0), 0), 0);
const isIndexable = ({ total, recent }) => total >= INDEX_RULE.minTotal && recent >= INDEX_RULE.minRecent;
// Case links use the reported name's own slug; profile routes redirect any
// included name to its combined identity.
const profileSlugFor = key => slugFor(key);
const display = name => String(name ?? '').replace(/\s+/g, ' ').trim();
const programCounts = row => Object.fromEntries(Object.entries(row.programs || {}).filter(([, info]) => info?.count)
    .map(([program, info]) => [program, { count: info.count, updatedAt: info.updatedAt }]));
const publicEmployer = row => ({ id: row._id, key: row.key, slug: row.slug || slugFor(row.key), name: display(row.name),
    updatedAt: row.updatedAt, programs: programCounts(row), location: row.location || null,
    ...(row.keys?.length > 1 ? { groupId: row._id, groupName: display(row.name), names: row.keys.length } : {}) });
// Before an identity build includes a new name, it is its own identity.
const singleIdentity = row => ({ ...row, slug: slugFor(row.key), keys: [row.key] });
const cacheIdFor = identity => identity.keys?.length > 1 ? `${identity._id}:names:${identity.scope}` : identity._id;
const GROUPING_POLICY = 'Related companies and subsidiaries with their own employer identification number (for example a separate “Services” or “Consulting” entity) are not included. Identical or normalized names can still belong to different legal entities; compare case addresses and source disclosures.';
let activeProfile = null;
const DEFER_MS = 24 * 60 * 60 * 1000;
const isTimeout = error => error?.code === 50 || error?.codeName === 'MaxTimeMSExpired' || /exceeded time limit/i.test(error?.message || '');

async function identitiesReady(db) {
    return Boolean((await db.collection('discovery_state').findOne({ _id: 'employer_identities' }, { projection: { ready: 1 }, maxTimeMS: 1000 }))?.ready);
}

async function resolveIdentity(db, id) {
    const identity = await findIdentity(db, id);
    if (identity) return identity;
    const reported = await db.collection('employers').findOne({ _id: id }, { maxTimeMS: 1000 });
    return reported ? singleIdentity(reported) : null;
}

async function ensureEmployerIndexes(db) {
    await db.collection('employers').createIndex({ searchKey: 1, _id: 1 });
    await db.collection('employers').createIndex({ featured: 1, featuredRank: 1 });
    await db.collection('employers').createIndex({ 'programs.h1b.count': -1, _id: 1 });
    for (const program of ['h1b', 'perm', 'pwd']) await db.collection('employers').createIndex(
        { [`programs.${program}.count`]: -1, searchKey: 1, _id: 1 }, { name: `directory_${program}_v1` });
    await db.collection('employer_profile_requests').createIndex({ requestedAt: 1, _id: 1 });
    await ensureIdentityIndexes(db);
}

const prefixPattern = value => new RegExp('^' + value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
const namePrefixes = value => [...new Set([searchKey(value), nameKey(value)].filter(Boolean))].map(prefixPattern);

async function listEmployers(db, input = {}, { countOnly = false } = {}) {
    const invalid = () => Object.assign(new Error('Invalid employer directory sort, query, or page'), { status: 400 });
    const sort = input.sort === undefined ? 'h1b_desc' : input.sort;
    const q = input.q === undefined ? '' : input.q;
    const page = input.page === undefined ? 1 : Number(input.page);
    const limit = 24;
    if (!['h1b_desc', 'perm_desc', 'pwd_desc', 'name_asc', 'name_desc'].includes(sort) || typeof q !== 'string' || q.length > 160 ||
        input.page !== undefined && typeof input.page !== 'string' || !Number.isSafeInteger(page) || page < 1 || page > 100000) throw invalid();
    // Rows are employer identities: every reported spelling of a name is counted once, together.
    const collection = db.collection(await identitiesReady(db) ? 'employer_identities' : 'employers');
    const combined = collection.collectionName === 'employer_identities';
    const prefixes = searchKey(q) ? namePrefixes(q) : [];
    const query = !prefixes.length ? {} : combined ? { searchKeys: { $in: prefixes } } : { searchKey: { $in: prefixes } };
    if (countOnly) {
        const hint = !prefixes.length ? '_id_' : combined ? { searchKeys: 1 } : { searchKey: 1, _id: 1 };
        return { totalCount: await collection.countDocuments(query, { hint, maxTimeMS: 5000 }) };
    }
    const program = sort.split('_')[0];
    const order = sort.startsWith('name_') ? { searchKey: sort === 'name_asc' ? 1 : -1, _id: sort === 'name_asc' ? 1 : -1 }
        : { [`programs.${program}.count`]: -1, searchKey: 1, _id: 1 };
    const projection = Object.fromEntries(Object.keys(order).map(field => [field, 1]));
    // Selective prefixes read the name index; browsing and very short prefixes
    // read the sorted index and stop after a page of matches.
    const hint = prefixes.length && combined && searchKey(q).length >= 3 ? { searchKeys: 1 } : sort.startsWith('name_') ? { searchKey: 1, _id: 1 } : `directory_${program}_v1`;
    const ids = await collection.find(query, { projection, hint, maxTimeMS: 5000, allowDiskUse: true })
        .sort(order).skip((page - 1) * limit).limit(limit + 1).toArray();
    const selected = ids.slice(0, limit);
    const rows = await collection.find({ _id: { $in: selected.map(row => row._id) } }, { maxTimeMS: 1000 }).toArray();
    const byId = new Map(rows.map(row => [row._id, row]));
    return { employers: selected.filter(row => byId.has(row._id)).map(row => publicEmployer(byId.get(row._id))), page, limit, hasNextPage: ids.length > limit, sort, query: q.trim() };
}

async function suggestions(db, input) {
    if (typeof input !== 'string' || input.length > 160) throw Object.assign(new Error('Invalid employer query'), { status: 400 });
    if (searchKey(input).length < 2) return [];
    const volume = row => Object.values(row.programs || {}).reduce((total, info) => total + (info?.count || 0), 0);
    const projection = { key: 1, name: 1, slug: 1, programs: 1, location: 1, keys: 1, updatedAt: 1 };
    // A bounded prefix-index read, never a DISTINCT over millions of filings.
    // Ranking by volume within the bounded candidates prefers substantive histories.
    const candidates = await identitiesReady(db)
        ? await db.collection('employer_identities').find({ searchKeys: { $in: namePrefixes(input) } }, { projection, maxTimeMS: 1000 })
            .hint({ searchKeys: 1 }).limit(200).toArray()
        : await db.collection('employers').find({ searchKey: { $in: namePrefixes(input) } }, { projection, maxTimeMS: 1000 })
            .sort({ searchKey: 1, _id: 1 }).limit(32).toArray();
    return candidates.sort((a, b) => volume(b) - volume(a) || display(a.name).localeCompare(display(b.name))).slice(0, 8).map(publicEmployer);
}

async function refreshDirectory(db, models, { signal, onProgress = () => {} } = {}) {
    await ensureEmployerIndexes(db);
    await db.collection('discovery_state').updateOne({ _id: 'employers' }, { $set: { building: true, startedAt: new Date() } }, { upsert: true });
    for (const [program, Model] of Object.entries(models)) {
        signal?.throwIfAborted();
        const config = programs[program], generation = randomUUID();
        const cursor = Model.collection.aggregate([
            { $match: { [config.company]: { $type: 'string', $ne: '' } } },
            { $project: { _id: 1, [config.company]: 1, [config.date]: 1 } },
            { $group: { _id: '$' + config.company, count: { $sum: 1 }, caseId: { $first: '$_id' }, latest: { $max: '$' + config.date } } },
        ], { hint: await hintFor(Model.collection, indexNames.company), allowDiskUse: true, maxTimeMS: 60 * 60 * 1000, batchSize: 250, signal,
            comment: 'laborlens-employer-directory' });
        let batch = [], processed = 0;
        async function flush() {
            if (!batch.length) return;
            const examples = await Model.collection.find({ _id: { $in: batch.map(row => row.caseId) } }, {
                projection: { [config.employer]: 1, [config.state]: 1, EMPLOYER_CITY: 1, EMP_CITY: 1 }, signal,
            }).toArray();
            const byId = new Map(examples.map(row => [String(row._id), row]));
            await db.collection('employers').bulkWrite(batch.map(row => {
                const example = byId.get(String(row.caseId)) || {};
                return { updateOne: { filter: { _id: idFor(row._id) }, update: { $set: {
                    key: row._id, slug: slugFor(row._id), name: example[config.employer] || row._id, searchKey: searchKey(row._id),
                    nameKey: nameKey(row._id), nameVersion: NAME_VERSION,
                    [`programs.${program}`]: { count: row.count, generation, updatedAt: new Date(),
                        ...(row.latest instanceof Date ? { latest: row.latest } : {}) },
                    location: [example.EMPLOYER_CITY || example.EMP_CITY, example[config.state]].filter(Boolean).join(', ') || null,
                    updatedAt: new Date(),
                } }, upsert: true } };
            }), { ordered: false });
            processed += batch.length; batch = [];
            await onProgress({ event: 'directory', program, employers: processed });
        }
        try { for await (const row of cursor) { batch.push(row); if (batch.length >= 250) await flush(); } await flush(); }
        finally { await cursor.close(); }
        // Only retire stale entries after this program's entire scan succeeded.
        await db.collection('employers').updateMany({ [`programs.${program}`]: { $exists: true }, [`programs.${program}.generation`]: { $ne: generation } }, { $unset: { [`programs.${program}`]: '' } });
        await db.collection('discovery_state').updateOne({ _id: 'employers' }, { $set: { [`programs.${program}`]: { employers: processed, updatedAt: new Date() } } });
    }
    await db.collection('employers').deleteMany({ programs: {} });
    await db.collection('discovery_state').updateOne({ _id: 'employers' }, { $set: { building: false, ready: true, updatedAt: new Date() } });
}

const wageFields = {
    h1b: ['WAGE_RATE_OF_PAY_FROM', 'WAGE_RATE_OF_PAY_TO', 'WAGE_UNIT_OF_PAY'],
    perm: ['JOB_OPP_WAGE_FROM', 'JOB_OPP_WAGE_TO', 'JOB_OPP_WAGE_PER'],
    pwd: ['PWD_WAGE_RATE', 'PWD_WAGE_RATE', 'PWD_UNIT_OF_PAY'],
};
// window: the national summary's last whole year ({ from: '2025-10', to: '2026-09' }),
// over which the employer's own decided PERM or PWD cases are measured.
function profilePipeline(program, key, window = null, payFrom = recentFrom()) {
    const config = programs[program], [from, to, period] = wageFields[program];
    const date = '$' + config.date;
    const validDate = { $and: [{ $eq: [{ $type: date }, 'date'] }, { $gte: [date, new Date('1901-01-01')] }, { $lt: [date, new Date('2100-01-01')] }] };
    const groupText = field => ({ $cond: [{ $eq: [{ $type: '$' + field }, 'string'] }, { $trim: { input: '$' + field } }, 'Not reported'] });
    const ranked = expression => [{ $group: { _id: expression, count: { $sum: 1 } } }, { $sort: { count: -1, _id: 1 } }, { $limit: 8 }];
    const levels = levelSources[program].level;
    const recent = { $and: [validDate, { $gte: [date, new Date(Date.UTC(payFrom, 0, 1))] }] };
    const annual = { $match: { $expr: { $and: [recent, { $isNumber: '$' + from }, { $gte: ['$' + from, PAY_MIN] }, { $lte: ['$' + from, PAY_MAX] },
        { $in: [{ $toUpper: groupText(period) }, ANNUAL_UNITS] }] } } };
    const spread = { count: { $sum: 1 }, median: { $median: { input: '$' + from, method: 'approximate' } },
        quartiles: { $percentile: { input: '$' + from, p: [0.25, 0.75], method: 'approximate' } } };
    const projected = [config.date, config.state, 'EMPLOYER_CITY', 'EMP_CITY', 'JOB_TITLE', 'CASE_STATUS', from, to, period, ...levels,
        ...worksiteFields[program].city, ...worksiteFields[program].state, '_DOL_SOURCE.url', '_DOL_SOURCE.filename', '_DOL_SOURCE.fiscalYear',
        ...(window ? ['RECEIVED_DATE', 'VISA_CLASS'] : [])];
    const [fromYear, fromMonth] = window ? window.from.split('-').map(Number) : [], [toYear, toMonth] = window ? window.to.split('-').map(Number) : [];
    return [
        { $match: { [config.company]: Array.isArray(key) ? { $in: key } : key } },
        { $project: Object.fromEntries([...new Set(projected)].map(field => [field, 1])) },
        { $facet: {
            total: [{ $count: 'count' }],
            timeline: [{ $match: { $expr: validDate } }, { $group: { _id: { $year: date }, count: { $sum: 1 } } }, { $sort: { _id: 1 } }],
            statuses: ranked(groupText('CASE_STATUS')),
            jobs: ranked(groupText('JOB_TITLE')),
            employers: ranked({ city: groupText(program === 'perm' ? 'EMP_CITY' : 'EMPLOYER_CITY'), state: groupText(config.state) }),
            worksites: ranked({ city: stringExpression(worksiteFields[program].city), state: stringExpression(worksiteFields[program].state) }),
            wages: [
                { $match: { [from]: { $type: 'number', $gte: 0, $lte: 1e10 } } },
                { $group: { _id: { $toUpper: { $trim: { input: { $cond: [{ $eq: [{ $type: '$' + period }, 'string'] }, '$' + period, 'NOT REPORTED'] } } } },
                    count: { $sum: 1 }, minimum: { $min: '$' + from }, maximum: { $max: { $cond: [
                        { $and: [{ $isNumber: '$' + to }, { $gte: ['$' + to, '$' + from] }, { $lte: ['$' + to, 1e10] }] }, '$' + to, '$' + from,
                    ] } } } }, { $sort: { count: -1, _id: 1 } }, { $limit: 20 },
            ],
            sources: [{ $match: { '_DOL_SOURCE.url': { $regex: '^https://www\\.dol\\.gov/' } } },
                { $group: { _id: '$_DOL_SOURCE.url', filename: { $first: '$_DOL_SOURCE.filename' }, fiscalYear: { $first: '$_DOL_SOURCE.fiscalYear' }, count: { $sum: 1 } } },
                { $sort: { count: -1, _id: 1 } }, { $limit: 12 }],
            // Offered (or prevailing) annual wages: the lower end of each reported range.
            pay: [annual, { $group: { _id: null, ...spread } }],
            payTitles: [annual, { $group: { _id: { $toUpper: groupText('JOB_TITLE') }, title: { $first: groupText('JOB_TITLE') }, ...spread } },
                { $match: { _id: { $ne: 'NOT REPORTED' }, count: { $gte: TITLE_MIN_CASES } } }, { $sort: { count: -1, _id: 1 } }, { $limit: PAY_TITLES }],
            levels: [{ $match: { $expr: recent } }, { $group: { _id: { $ifNull: [...levels.map(field => '$' + field), null] }, count: { $sum: 1 } } }],
            ...(window ? { processing: [{ $match: { [config.date]: { $gte: new Date(Date.UTC(fromYear, fromMonth - 1, 1)), $lt: new Date(Date.UTC(toYear, toMonth, 1)) } } },
                ...processingTimes.decisionStages(program)] } : {}),
        } },
    ];
}

// Whole-dollar medians and quartiles, a median only from enough cases, and wage
// levels I–IV counted apart from filings that report none.
const spreadOf = row => ({ count: row.count, p25: Math.round(row.quartiles[0]), median: Math.round(row.median), p75: Math.round(row.quartiles[1]) });
function recentPay(summary, from) {
    const overall = summary.pay?.[0];
    const pay = { from, count: overall?.count || 0, minCases: EMPLOYER_MIN_CASES,
        ...(overall?.count >= EMPLOYER_MIN_CASES ? spreadOf(overall) : {}),
        titles: overall?.count >= EMPLOYER_MIN_CASES ? (summary.payTitles || []).map(row => ({ title: row.title, ...spreadOf(row) })) : [] };
    const counts = { 1: 0, 2: 0, 3: 0, 4: 0 };
    let unknown = 0;
    for (const row of summary.levels || []) { const level = wageLevel(row._id); if (level) counts[level] += row.count; else unknown += row.count; }
    return { pay, levels: { from, counts, unknown } };
}

// identity: an employer_identities document (or a single reported name).
async function computeProfile(db, models, identity, { maxTimeMS = 12000, signal } = {}) {
    if (!identity.keys) identity = singleIdentity(identity);
    const keys = identity.keys.length > 1 ? identity.keys : identity.keys[0];
    const summaries = {}, payFrom = recentFrom();
    // The national figures for the last whole year, kept with the employer's own so the
    // two always describe the same months.
    const national = await db.collection(processingTimes.COLLECTION).findOne({ _id: 'disclosures', schemaVersion: processingTimes.SCHEMA_VERSION },
        { projection: { 'perm.recent': 1, 'pwd.recent': 1 }, maxTimeMS: 1000 }).catch(() => null);
    for (const [program, info] of Object.entries(identity.programs || {})) {
        if (!info?.count || !models[program]) continue;
        const window = national?.[program]?.recent?.from ? national[program].recent : null;
        const [summary] = await models[program].collection.aggregate(profilePipeline(program, keys, window, payFrom), {
            hint: await hintFor(models[program].collection, indexNames.company), maxTimeMS, allowDiskUse: false, signal, comment: 'laborlens-employer-profile',
        }).toArray();
        const recent = await models[program].collection.find({ [programs[program].company]: Array.isArray(keys) ? { $in: keys } : keys }, {
            projection: Object.fromEntries(programs[program].fields.map(field => [field, 1])), maxTimeMS: 2000, signal,
        }).sort({ [programs[program].date]: -1, _id: 1 }).hint(await hintFor(models[program].collection, indexNames.company)).limit(5).toArray();
        // Worksite metros are an enhancement: a slow or failed breakdown never blocks the profile.
        const places = await employerPlaces(db, models[program], program, keys, { maxTimeMS, signal })
            .catch(error => { if (signal?.aborted) throw error; console.error('Employer worksite map failed:', error.message); return null; });
        summaries[program] = { ...summary, totalCount: summary.total[0]?.count || 0, recent, places,
            ...recentPay(summary, payFrom),
            ...(window ? { processing: { from: window.from, to: window.to, minCases: EMPLOYER_MIN_CASES,
                queues: processingTimes.summarizeQueues(summary.processing, program, EMPLOYER_MIN_CASES), national: window.queues } } : {}) };
        delete summaries[program].total; delete summaries[program].payTitles;
    }
    const snapshot = { _id: cacheIdFor(identity), version: VERSION, content: CONTENT_VERSION, summaries, updatedAt: new Date() };
    await db.collection('employer_profiles').replaceOne({ _id: snapshot._id }, snapshot, { upsert: true });
    await db.collection('employer_profile_requests').deleteMany({ _id: { $in: [identity._id, ...identity.keys.map(idFor)] } });
    return snapshot;
}

// Separate employers the identity build found related (see relatedIdentities), read
// fresh so their names and counts match their own profiles.
async function relatedEmployers(db, identity) {
    const list = Array.isArray(identity.related) ? identity.related.filter(item => typeof item?.id === 'string') : [];
    if (!list.length) return [];
    const rows = await db.collection('employer_identities').find({ _id: { $in: list.map(item => item.id) } },
        { projection: { key: 1, name: 1, slug: 1, programs: 1, location: 1, updatedAt: 1, keys: 1 }, maxTimeMS: 1000 }).toArray().catch(() => []);
    const byId = new Map(rows.map(row => [row._id, row]));
    return list.filter(item => byId.has(item.id)).map(item => ({ ...publicEmployer(byId.get(item.id)), basis: item.basis,
        ...(item.zip ? { zip: item.zip } : {}), ...(item.feinEnding ? { feinEnding: item.feinEnding } : {}) }));
}

async function getProfile(db, models, slug, { refresh = true } = {}) {
    if (typeof slug !== 'string' || !/^[a-z0-9-]+--[a-f0-9]{24}$/.test(slug) || slug.length > 110) return null;
    const identity = await resolveIdentity(db, slug.slice(-24));
    if (!identity) return null;
    const snapshot = await db.collection('employer_profiles').findOne({ _id: cacheIdFor(identity), version: VERSION }, { maxTimeMS: 1000 });
    const complete = Boolean(snapshot && Object.entries(identity.programs || {}).every(([program, info]) => !info?.count || snapshot.summaries[program]));
    const directory = await db.collection('discovery_state').findOne({ _id: 'employers' }, { projection: { ready: 1 }, maxTimeMS: 1000 });
    const ready = Boolean(complete && directory?.ready);
    if (refresh && (!complete || Date.now() - snapshot.updatedAt.getTime() > 24 * 60 * 60 * 1000)) {
        const request = await db.collection('employer_profile_requests').findOneAndUpdate({ _id: identity._id }, { $setOnInsert: { requestedAt: new Date() } }, { upsert: true, returnDocument: 'after' });
        if (!activeProfile && (!request.retryAfter || request.retryAfter <= new Date())) {
            activeProfile = identity._id;
            void computeProfile(db, models, identity).catch(async error => {
                console.error('Employer summary failed:', error.message);
                // An employer too large to summarize within a page request's time limit is left
                // to the nightly job, which allows longer queries, rather than retried each minute.
                const deferred = isTimeout(error);
                await db.collection('employer_profile_requests').updateOne({ _id: identity._id }, { $set: {
                    retryAfter: new Date(Date.now() + (deferred ? DEFER_MS : 60000)), ...(deferred ? { deferredAt: new Date() } : {}) } }).catch(() => {});
            })
                .finally(() => { activeProfile = null; });
        }
    }
    const summaries = Object.fromEntries(Object.entries(snapshot?.summaries || {}).filter(([program]) => identity.programs?.[program]?.count));
    const related = await relatedEmployers(db, identity);
    const similarNames = (await suggestions(db, display(identity.name).slice(0, 160))).filter(row => row.id !== identity._id && !related.some(item => item.id === row.id));
    const combined = identity.keys.length > 1;
    const reportedNames = combined ? (await db.collection('employers').find({ _id: { $in: identity.keys.map(idFor) } }, { maxTimeMS: 1000 }).toArray())
        .sort((a, b) => identity.keys.indexOf(a.key) - identity.keys.indexOf(b.key))
        .map(member => ({ id: member._id, key: member.key, name: display(member.name), location: member.location || null, programs: programCounts(member) })) : [];
    // USCIS petition decisions are a small live lookup; a failure never blocks the profile.
    const uscis = await uscisForIdentity(db, identity.keys.map(idFor)).catch(error => { console.error('USCIS profile lookup failed:', error.message); return null; });
    const indexable = ready && isIndexable({ total: totalFilings(identity), recent: recentFilings(summaries) });
    return { ...publicEmployer(identity), ready, indexable, summaries, related, similarNames, uscis, snapshotAt: snapshot?.updatedAt || null,
        ...(combined ? { reportedNames, grouping: { kind: identity.grouping?.kind || 'automatic', description: identity.grouping?.description || '',
            reason: identity.grouping?.reason || '', evidence: identity.grouping?.evidence || [], policy: GROUPING_POLICY } } : {}) };
}

async function clearEmployerProgram(db, program) {
    for (const name of ['employers', 'employer_identities']) {
        await db.collection(name).updateMany({ [`programs.${program}`]: { $exists: true } }, { $unset: { [`programs.${program}`]: '' } });
        await db.collection(name).deleteMany({ programs: {} });
    }
    await db.collection('employer_profiles').deleteMany({ [`summaries.${program}`]: { $exists: true } });
}

async function featuredEmployers(db, limit) {
    const collection = db.collection(await identitiesReady(db) ? 'employer_identities' : 'employers');
    return (await collection.find({ featured: true }, { maxTimeMS: 1000 }).sort({ featuredRank: 1 }).limit(limit).toArray())
        .map(row => row.keys ? row : singleIdentity(row));
}

// Each snapshot's program list, content version and recent filing count, without
// reading its summaries back out.
async function snapshotPrograms(db, ids) {
    const from = recentFrom();
    const rows = await db.collection('employer_profiles').aggregate([
        { $match: { version: VERSION, ...(ids ? { _id: { $in: ids } } : {}) } },
        { $project: { updatedAt: 1, content: { $ifNull: ['$content', 1] }, programs: { $map: { input: { $objectToArray: { $ifNull: ['$summaries', {}] } }, in: '$$this.k' } },
            recent: { $sum: { $map: { input: { $objectToArray: { $ifNull: ['$summaries', {}] } }, as: 'summary', in: { $sum: { $map: {
                input: { $filter: { input: { $ifNull: ['$$summary.v.timeline', []] }, cond: { $gte: ['$$this._id', from] } } }, in: '$$this.count' } } } } } } } },
    ], { maxTimeMS: 30000 }).toArray();
    return new Map(rows.map(row => [row._id, row]));
}
const isComplete = (identity, snapshot) => Boolean(snapshot) && Object.entries(identity.programs || {}).every(([program, info]) => !info?.count || snapshot.programs.includes(program));
const totalFilings = identity => Object.values(identity.programs || {}).reduce((sum, info) => sum + (info?.count || 0), 0);

// The profiles search engines may index (see isIndexable): complete, with enough
// filings overall and in recent years. The rest are left to directory links.
const SITEMAP_LIMIT = 50000;
async function sitemapEmployers(db) {
    const collection = db.collection(await identitiesReady(db) ? 'employer_identities' : 'employers');
    const snapshots = await snapshotPrograms(db);
    // A combined identity's snapshot ID is `<identity id>:names:<scope>`.
    const ids = [...new Set([...snapshots.keys()].map(id => String(id).slice(0, 24)))];
    const rows = [];
    for (let start = 0; start < ids.length; start += 1000) {
        const found = await collection.find({ _id: { $in: ids.slice(start, start + 1000) } },
            { projection: { key: 1, keys: 1, slug: 1, scope: 1, programs: 1, featured: 1 }, maxTimeMS: 5000 }).toArray();
        for (const row of found) {
            const identity = row.keys ? row : singleIdentity(row), snapshot = snapshots.get(cacheIdFor(identity)), total = totalFilings(identity);
            if (!isComplete(identity, snapshot) || !isIndexable({ total, recent: snapshot.recent })) continue;
            rows.push({ slug: identity.slug || slugFor(identity.key), updatedAt: snapshot.updatedAt, total });
        }
    }
    return rows.sort((a, b) => b.total - a.total || a.slug.localeCompare(b.slug)).slice(0, SITEMAP_LIMIT);
}

// The top H-1B sponsors page: the employers with the most H-1B filings in the
// last three calendar years, read from their profile snapshots. Only the largest
// employers by all-year H-1B count are candidates, so it reads a bounded number of
// snapshots; every listed employer has an indexable profile.
const SPONSOR_LIMIT = 200, SPONSOR_CANDIDATES = 1500, SPONSOR_MIN_LEVELS = 10;
async function topSponsors(db, { limit = SPONSOR_LIMIT, candidates = SPONSOR_CANDIDATES, now = new Date() } = {}) {
    const from = recentFrom(now);
    if (!await identitiesReady(db)) return { from, updatedAt: null, employers: [] };
    const identities = await db.collection('employer_identities').find({ 'programs.h1b.count': { $gt: 0 } }, {
        projection: { key: 1, keys: 1, name: 1, slug: 1, scope: 1, location: 1, programs: 1 },
        sort: { 'programs.h1b.count': -1, searchKey: 1, _id: 1 }, limit: candidates, maxTimeMS: 10000 }).toArray();
    const ids = identities.map(identity => cacheIdFor(identity));
    const snapshots = new Map();
    for (let start = 0; start < ids.length; start += 500) {
        const rows = await db.collection('employer_profiles').find({ _id: { $in: ids.slice(start, start + 500) }, version: VERSION }, {
            projection: { updatedAt: 1, 'summaries.h1b.timeline': 1, 'summaries.h1b.pay': 1, 'summaries.h1b.levels': 1,
                'summaries.perm.timeline': 1, 'summaries.perm.pay': 1, 'summaries.pwd.timeline': 1 }, maxTimeMS: 30000 }).toArray();
        for (const row of rows) snapshots.set(row._id, row);
    }
    const since = summary => (summary?.timeline || []).reduce((sum, row) => sum + (row._id >= from ? row.count : 0), 0);
    const median = pay => pay?.median == null ? null : { median: pay.median, p25: pay.p25, p75: pay.p75, count: pay.count };
    const employers = [];
    let updatedAt = null;
    for (const identity of identities) {
        const snapshot = snapshots.get(cacheIdFor(identity)), summaries = snapshot?.summaries || {};
        if (!snapshot || !summaries.h1b) continue;
        const filings = { h1b: since(summaries.h1b), perm: since(summaries.perm), pwd: since(summaries.pwd) };
        if (!filings.h1b || !isIndexable({ total: totalFilings(identity), recent: filings.h1b + filings.perm + filings.pwd })) continue;
        const levels = summaries.h1b.levels?.from === from ? summaries.h1b.levels.counts || {} : null;
        const known = levels ? [1, 2, 3, 4].reduce((sum, level) => sum + (levels[level] || 0), 0) : 0;
        const pay = summaries.h1b.pay?.from === from ? summaries.h1b.pay : null;
        const permPay = summaries.perm?.pay?.from === from ? summaries.perm.pay : null;
        const title = pay?.titles?.[0];
        employers.push({
            name: identity.name, slug: identity.slug || slugFor(identity.key), location: identity.location || null, filings,
            pay: median(pay), permPay: median(permPay),
            title: title ? { title: title.title, count: title.count, median: title.median ?? null } : null,
            upper: known >= SPONSOR_MIN_LEVELS ? { share: ((levels[3] || 0) + (levels[4] || 0)) / known, known } : null,
        });
        if (!updatedAt || snapshot.updatedAt > updatedAt) updatedAt = snapshot.updatedAt;
    }
    employers.sort((a, b) => b.filings.h1b - a.filings.h1b || a.name.localeCompare(b.name));
    return { from, to: now.getUTCFullYear(), updatedAt, employers: employers.slice(0, limit).map((employer, index) => ({ rank: index + 1, ...employer })) };
}

// After the featured profiles, prepare missing summaries for the largest
// employers until the time budget runs out, so coverage grows each night.
// Existing summaries are left alone (they refresh when visited), except that
// indexable profiles from before CONTENT_VERSION are rebuilt.
async function backfillProfiles(db, models, { signal, budgetMs, deadline = Date.now() + (budgetMs || 0), minFilings = 100, skip = new Set(), onProgress = () => {} } = {}) {
    if (!(deadline > Date.now()) || !await identitiesReady(db)) return 0;
    const candidates = await db.collection('employer_identities').find({ total: { $gte: minFilings } }, {
        projection: { key: 1, keys: 1, name: 1, slug: 1, scope: 1, programs: 1 }, sort: { total: -1, _id: 1 }, limit: 50000, maxTimeMS: 30000,
    }).toArray();
    let built = 0;
    for (let start = 0; start < candidates.length && Date.now() < deadline; start += 500) {
        const page = candidates.slice(start, start + 500).filter(identity => !skip.has(identity._id));
        const snapshots = await snapshotPrograms(db, page.map(cacheIdFor));
        for (const identity of page) {
            if (Date.now() >= deadline) break;
            // Complete summaries are rebuilt only to add newer content to an indexable profile.
            const snapshot = snapshots.get(cacheIdFor(identity));
            if (isComplete(identity, snapshot) && (snapshot.content >= CONTENT_VERSION
                || !isIndexable({ total: totalFilings(identity), recent: snapshot.recent }))) continue;
            signal?.throwIfAborted();
            try { await computeProfile(db, models, identity, { signal, maxTimeMS: 120000 }); built++; }
            catch (error) { signal?.throwIfAborted(); await onProgress({ event: 'profile-failed', employer: identity.name, error: error.message }); continue; }
            await onProgress({ event: 'profile-backfill', employer: identity.name, completed: built });
        }
    }
    return built;
}

// Summaries visitors asked for (a missing or day-old snapshot), oldest request first: at
// least `minimum` of them, then more until the deadline. A failure is logged and the
// request kept for the next run, so one employer never stops the rest.
const REQUEST_PAGE = 500;
async function refreshRequested(db, models, { signal, deadline, minimum = 20, skip = new Set(), onProgress = () => {} } = {}) {
    let done = 0, failed = 0, after = null;
    for (;;) {
        const page = await db.collection('employer_profile_requests').find(after ? { $or: [{ requestedAt: { $gt: after.requestedAt } }, { requestedAt: after.requestedAt, _id: { $gt: after._id } }] } : {},
            { maxTimeMS: 5000 }).sort({ requestedAt: 1, _id: 1 }).limit(REQUEST_PAGE).toArray();
        for (const request of page) {
            if (done + failed >= minimum && Date.now() >= deadline) return { done, failed };
            signal?.throwIfAborted();
            after = request;
            if (skip.has(request._id)) continue;
            const identity = await resolveIdentity(db, request._id);
            if (!identity) { await db.collection('employer_profile_requests').deleteOne({ _id: request._id }); continue; }
            try { await computeProfile(db, models, identity, { signal, maxTimeMS: 120000 }); done++; }
            catch (error) {
                signal?.throwIfAborted();
                failed++;
                await db.collection('employer_profile_requests').updateOne({ _id: request._id }, { $set: { failedAt: new Date(), error: String(error.message).slice(0, 300) }, $inc: { failures: 1 } });
                await onProgress({ event: 'profile-failed', employer: identity.name, error: error.message });
                continue;
            }
            await onProgress({ event: 'profile-requested', employer: identity.name, completed: done });
        }
        if (page.length < REQUEST_PAGE) return { done, failed };
    }
}

async function refreshFeatured(db, models, { signal, maxProfiles = 20, backfillMs = 0, onProgress = () => {} } = {}) {
    const collection = db.collection(await identitiesReady(db) ? 'employer_identities' : 'employers');
    const top = await collection.find({ 'programs.h1b.count': { $gt: 0 } }).sort({ 'programs.h1b.count': -1, _id: 1 }).limit(maxProfiles).toArray();
    const synthropic = await collection.find({ searchKey: 'synthropic inc' }).limit(3).toArray();
    const unique = new Map([...synthropic, ...top].map(row => [row._id, row.keys ? row : singleIdentity(row)]));
    const attempted = new Set(), featured = [];
    let rank = 0;
    for (const identity of unique.values()) {
        if (rank >= maxProfiles) break;
        signal?.throwIfAborted();
        attempted.add(identity._id);
        try { await computeProfile(db, models, identity, { signal, maxTimeMS: 120000 }); }
        catch (error) { signal?.throwIfAborted(); await onProgress({ event: 'profile-failed', employer: identity.name, error: error.message }); continue; }
        await collection.updateOne({ _id: identity._id }, { $set: { featured: true, featuredRank: rank++ } });
        featured.push(identity._id);
        await onProgress({ event: 'profile', employer: identity.name, completed: rank });
    }
    await collection.updateMany({ featured: true, _id: { $nin: featured } }, { $unset: { featured: '', featuredRank: '' } });
    // One budget, counted after the featured profiles, covers requested summaries and then missing ones.
    const deadline = Date.now() + backfillMs;
    const requests = await refreshRequested(db, models, { signal, deadline, minimum: maxProfiles, skip: attempted, onProgress });
    await onProgress({ event: 'profile-requests', ...requests, remaining: await db.collection('employer_profile_requests').countDocuments({}, { maxTimeMS: 5000 }) });
    await backfillProfiles(db, models, { signal, deadline, skip: attempted, onProgress });
}
module.exports = { topSponsors, isIndexable, recentFilings, recentFrom, INDEX_RULE, CONTENT_VERSION, idFor, slugFor, profileSlugFor, searchKey, publicEmployer, resolveIdentity, ensureEmployerIndexes, listEmployers, suggestions, refreshDirectory, profilePipeline, computeProfile, getProfile, refreshFeatured, refreshRequested, backfillProfiles, featuredEmployers, sitemapEmployers, clearEmployerProgram, cacheIdFor };
