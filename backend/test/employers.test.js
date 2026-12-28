const { test } = require('node:test');
const assert = require('node:assert/strict');
const { slugFor, searchKey, idFor } = require('../services/employers');
const { worksite, addWorksite } = require('../services/worksites');
const { buildSearch } = require('../services/caseSearch');

test('discovery tolerates punctuation without merging reported-name identities', () => {
    assert.equal(searchKey('Synthropic, INC.'), searchKey('synthropic inc'));
    assert.notEqual(idFor('synthropic, inc.'), idFor('synthropic inc'));
    assert.match(slugFor('synthropic, inc.'), /^synthropic-inc--[a-f0-9]{24}$/);
    assert.notEqual(slugFor('name & sons'), slugFor('name-and-sons'));
    assert.match(slugFor('公司'), /^employer--[a-f0-9]{24}$/);
});
test('worksites use reported primary locations, preserve source fields and never substitute employer addresses', () => {
    const raw = { EMPLOYER_CITY: 'Austin', EMPLOYER_STATE: 'TX', WORKSITE_CITY: '  Montréal  ', WORKSITE_STATE: 'QC' };
    const record = addWorksite({ ...raw }, 'h1b');
    assert.equal(record._WORKSITE_CITY_LOWER, 'montréal');
    assert.equal(record.WORKSITE_CITY, raw.WORKSITE_CITY);
    assert.deepEqual(worksite({ EMPLOYER_CITY: 'Austin', EMPLOYER_STATE: 'TX' }, 'h1b'), { city: null, state: null });
    assert.deepEqual(worksite({ PRIMARY_WORKSITE_CITY: '', WORKSITE_CITY: 'Boston', WORKSITE_STATE: 'MA' }, 'pwd'), { city: 'Boston', state: 'MA' });
    assert.deepEqual(worksite({ JOB_INFO_WORK_CITY: 'Denver', JOB_INFO_WORK_STATE: 'CO' }, 'perm'), { city: 'Denver', state: 'CO' });
});
test('exact reported names do not broaden into prefixes and worksite queries keep all other filters', () => {
    const spec = buildSearch('h1b', { employer: 'Synthropic, Inc.', company: 'Synthropic', location: 'TX', worksite: 'CA', jobTitle: 'Engineer' });
    assert.equal(spec.query.$and[0].EMPLOYER_NAME_LOWER, 'synthropic, inc.');
    const locations = spec.query.$and.filter(condition => condition.$or).flatMap(condition => condition.$or);
    assert(locations.some(condition => condition._WORKSITE_CITY_LOWER?.$regex === '^ca'));
    assert(locations.some(condition => condition.EMPLOYER_CITY_LOWER?.$regex === '^tx'));
    assert(spec.query.$and.some(condition => condition.JOB_TITLE_LOWER?.$regex === '^engineer'));
    assert.throws(() => buildSearch('pwd', { worksite: ['$ne'] }), error => error.status === 400);
    assert.equal(buildSearch('h1b', { employer: ' Amazon.com Services LLC\t' }).query.$and[0].EMPLOYER_NAME_LOWER, ' amazon.com services llc\t');
});

test('identity names normalize spelling and abbreviations but keep the legal form', () => {
    const { nameKey, normalizeFein, feinLinks } = require('../services/employerIdentity');
    for (const variant of ['COGNIZANT TECHNOLOGY SOLUTIONS U.S. CORPORATION', 'Cognizant Technology Solutions US Corp.', ' cognizant technology solutions us corporation\t'])
        assert.equal(nameKey(variant), 'cognizant technology solutions us corp');
    assert.equal(nameKey('Tech Mahindra ( Americas),Inc.'), nameKey('tech mahindra (americas) inc'));
    assert.equal(nameKey('Ernst &Young U.S. LLP'), nameKey('ernst and young us llp'));
    assert.equal(nameKey('The Société Générale'), nameKey('societe generale'));
    assert.equal(nameKey('JPMORGAN CHASE &AMP; CO.'), nameKey('JPMorgan Chase & Co.'));
    assert.equal(nameKey('&quot;D.L. Lee & Sons Inc.&quot;'), nameKey('D.L. Lee and Sons, Inc.'));
    assert.equal(nameKey('MACY&#39;S, INC.'), nameKey('Macys Inc'));
    assert.equal(nameKey('IBM India Pvt. Ltd.'), nameKey('ibm india private limited'));
    assert.notEqual(nameKey('Acme Widgets LLC'), nameKey('Acme Widgets, Inc.'));
    assert.notEqual(nameKey('Infosys BPM Limited'), nameKey('Infosys Limited'));
    assert.equal(normalizeFein('20-1665019'), '201665019');
    for (const invalid of ['000000000', '123456789', '12-34', null]) assert.equal(normalizeFein(invalid), null);
    const row = (name, fein, count, zips) => ({ nameKey: name, fein, count, zips });
    const { links, unlinked, shared, zipsByName } = feinLinks([
        row('facebook inc', '20-1665019', 1, ['94025']), row('facebook inc', '99-0000001', 0, []),
        row('meta platforms inc', '201665019', 500, ['94025']),
        // A stray FEIN: another first word, another part of the country.
        row('typo inc', '201665019', 2, ['10001']),
        row('alpha inc', '30-0000001', 40, ['11111']), row('beta inc', '30-0000001', 30, ['22222']),
        row('fmr llc', '04-3532603', 3126, ['2210']), row('fmr llc dba fidelity investments', '043532603', 918, ['02210']),
        row('mostly other inc', '201665019', 3, ['94025']), row('mostly other inc', '40-0000001', 7, ['94025']),
        // A rename that moved across town shares the ZIP area; a branch shares the first word.
        row('grammarly inc', '45-1234567', 132, ['94111']), row('superhuman platform inc', '45-1234567', 69, ['94114']),
        row('troon golf llc', '46-1234567', 63, ['85254']), row('troon golf llc at ballenisles country club inc', '46-1234567', 39, ['33418']),
        // A public system: campuses share a FEIN but stay separate; the same institution's names join.
        ...Array.from({ length: 7 }, (_, i) => row(`state university campus ${i + 1}`, '50-0000001', 3, ['33333'])),
        row('university of maryland college park', '47-1234567', 564, ['20742']), row('towson university', '47-1234567', 125, ['21252']),
        row('regents of university of maryland college park', '47-1234567', 5, ['20742']),
        row('university of maryland', '47-1234567', 19, ['20742']),
        row('maricopa unified school district 20', '48-1234567', 40, ['85138']), row('maricopa unified school district', '48-1234567', 35, ['85138']),
        row('maricopa unified school district no 21', '48-1234567', 3, ['85138']),
    ]);
    const pairs = links.map(link => [link.a, link.b].sort().join(' + ')).sort();
    assert.deepEqual(pairs, ['facebook inc + meta platforms inc', 'fmr llc + fmr llc dba fidelity investments', 'grammarly inc + superhuman platform inc',
        'maricopa unified school district + maricopa unified school district 20', 'regents of university of maryland college park + university of maryland college park',
        'troon golf llc + troon golf llc at ballenisles country club inc']);
    assert.deepEqual(Object.fromEntries(links.map(link => [link.b, link.basis])), { 'facebook inc': 'zip', 'fmr llc dba fidelity investments': 'zip',
        'superhuman platform inc': 'area', 'troon golf llc at ballenisles country club inc': 'name', 'maricopa unified school district': 'zip',
        'regents of university of maryland college park': 'zip' });
    assert.equal(unlinked, 1 + 1 + 6 + 2 + 1, 'stray, unrelated, campuses, other institutions and another district');
    // Institutions kept apart on one FEIN are listed for related employers; stray FEINs are not.
    assert.deepEqual(Object.fromEntries(shared.map(group => [group.fein, group.names])), {
        500000001: Array.from({ length: 7 }, (_, i) => `state university campus ${i + 1}`),
        471234567: ['university of maryland college park', 'towson university', 'university of maryland'],
        481234567: ['maricopa unified school district 20', 'maricopa unified school district no 21'],
    });
    assert.deepEqual([...zipsByName.get('fmr llc')], ['02210']);
});

test('related employers list separate FEINs of one company, one name or one public system', () => {
    const { relatedRecord, relatedIdentities } = require('../services/employerIdentity');
    const zips = new Map([['amazon com services llc', ['98109']], ['amazon web services inc', ['98109', '20171']], ['amazon development center us inc', ['98109']],
        ['amazon logistics inc', ['10001']], ['apple payments services llc', ['78727']], ['apple processing llc', ['78727']],
        ['global systems inc', ['08837']], ['global tech llc', ['08837']], ['law offices of a', ['10001']], ['law offices of b', ['10001']]]);
    const identity = (name, total, location = 'Seattle, WA', keys = [name]) => ({ id: name, record: relatedRecord({ _id: name, name, total, location }, keys, key => zips.get(key)) });
    const rows = [
        identity('Amazon.com Services LLC', 150000, 'Seattle, WA', ['amazon com services llc']), identity('Amazon Web Services, Inc.', 40000, 'Seattle, WA', ['amazon web services inc']),
        identity('Amazon Development Center U.S., Inc.', 16000, 'Seattle, WA', ['amazon development center us inc']),
        identity('Amazon Logistics, Inc.', 500, 'New York, NY', ['amazon logistics inc']),
        identity('Apple Payments Services LLC', 75, 'Austin, TX', ['apple payments services llc']), identity('Apple Processing LLC', 9, 'Austin, TX', ['apple processing llc']),
        identity('Global Systems Inc', 50, 'Edison, NJ', ['global systems inc']), identity('Global Tech LLC', 50, 'Edison, NJ', ['global tech llc']),
        identity('Law Offices of A', 50, 'New York, NY', ['law offices of a']), identity('Law Offices of B', 50, 'New York, NY', ['law offices of b']),
        identity('BrightView Landscape Services, Inc. - VA Beach', 90, 'Virginia Beach, VA'), identity('BrightView Landscape Services, Inc.', 183, 'Blue Bell, PA'),
        identity('Brightview Landscape Services, Inc', 35, 'Blue Bell, PENNSYLVANIA'),
        identity('Towson University', 495, 'Towson, MD'), identity('University of Maryland College Park', 3869, 'College Park, MD'),
        identity('University of Maryland Global Campus', 300, 'Adelphi, MD'), identity('University of Maryland Campus Abroad', 20, 'Heidelberg, DE'),
        identity('Other State University', 50, 'Dover, DE'),
    ];
    const related = relatedIdentities(rows.map(row => row.record), [{ fein: '471234567',
        ids: ['Towson University', 'University of Maryland College Park', 'University of Maryland Global Campus', 'Other State University'] }]);
    const peers = id => (related.get(id) || []).map(item => [item.id, item.basis, item.zip || item.feinEnding || ''].filter(Boolean).join(' · '));
    assert.deepEqual(peers('Amazon.com Services LLC'), ['Amazon Web Services, Inc. · zip · 98109', 'Amazon Development Center U.S., Inc. · zip · 98109'],
        'same first word and ZIP, largest first; another ZIP is not evidence');
    assert.deepEqual(peers('Apple Payments Services LLC'), [], 'an identity under the minimum filings takes no part');
    assert.deepEqual([peers('Global Systems Inc'), peers('Law Offices of A')], [[], []], 'generic first words are not a brand');
    assert.deepEqual(peers('BrightView Landscape Services, Inc. - VA Beach'), ['BrightView Landscape Services, Inc. · name', 'Brightview Landscape Services, Inc · name']);
    assert.deepEqual(peers('Towson University'), ['University of Maryland College Park · fein · 4567', 'University of Maryland Global Campus · fein · 4567'],
        'one state system; another state on the FEIN is a stray');
    assert.deepEqual(peers('Other State University'), []);
    assert.equal(peers('University of Maryland Campus Abroad').length, 0, 'not on the FEIN, and institutions never relate by name or ZIP');
});

test('an identity of branch names is titled by their shared name', () => {
    const { describeIdentity } = require('../services/employerIdentity');
    const member = (name, count) => ({ _id: name, key: name.toLowerCase(), name, programs: { pwd: { count } } });
    assert.equal(describeIdentity([member('BrightView Landscape Services, Inc. - Ocala, FL', 30), member('BrightView Landscape Services, Inc.- Richmond, VA', 25),
        member('BrightView Landscape Services, Inc. - Austin', 20), member('BrightView Landscape Services, Inc.', 5)]).name, 'BrightView Landscape Services, Inc.');
    assert.equal(describeIdentity([member('Hewlett-Packard Enterprise', 30), member('Hewlett Packard Enterprise', 20)]).name, 'Hewlett-Packard Enterprise');
    assert.equal(describeIdentity([member('Acme - Austin', 30), member('Acme Corp', 20)]).name, 'Acme - Austin', 'two names are not a branch pattern');
    assert.equal(describeIdentity([member('JPMORGAN CHASE &AMP; CO.', 30)]).name, 'JPMORGAN CHASE & CO.');
});

test('USCIS tax-ID links join renames but not campuses, peers, umbrellas or conflicting FEINs', () => {
    const { taxIdLinks, baseName, nested } = require('../services/employerIdentity');
    assert.equal(baseName('salesforce com inc'), 'salesforce com');
    assert(nested('anthropic pbc', 'anthropic pbc dba anthropic inc')); assert(!nested('salesforce org inc', 'salesforce com inc'));
    const at = date => new Date(date).getTime();
    const activity = new Map(Object.entries({
        'salesforce com inc': { total: 17000, latest: at('2022-09-30') }, 'salesforce inc': { total: 13000, latest: at('2026-06-30') },
        'salesforce com': { total: 3800, latest: at('2022-04-02') }, 'salesforce org inc': { total: 36, latest: at('2019-05-31') },
        'anthropic pbc': { total: 351, latest: at('2026-06-01') }, 'anthropic pbc dba anthropic inc': { total: 35, latest: at('2026-05-01') },
        'acme labs inc': { total: 400, latest: at('2026-06-01') }, 'acme robotics inc': { total: 300, latest: at('2026-05-01') },
        'nova data inc': { total: 50, latest: at('2018-01-01') }, 'nova cloud inc': { total: 60, latest: at('2026-01-01') },
        'university of x at north': { total: 900, latest: at('2021-01-01') }, 'university of x at south': { total: 300, latest: at('2026-01-01') },
        'zeta one inc': { total: 10, latest: at('2015-01-01') }, 'zeta two inc': { total: 10, latest: at('2026-01-01') },
        'omega a inc': { total: 10, latest: at('2015-01-01') }, 'omega b inc': { total: 10, latest: at('2026-01-01') },
    }));
    const name = (nameKey, first, last) => ({ nameKey, first, last });
    const { links, umbrellas } = taxIdLinks([
        // The rename (and the older suffix-less PERM spelling) share a tax ID; Salesforce.org reports its own.
        // A branch office ZIP is shared too, but the link cites the ZIP where both names petition most.
        { taxId: '0693', zip: '22102', names: [{ ...name('salesforce com inc', 2009, 2023), weight: 3 }, { ...name('salesforce inc', 2022, 2026), weight: 2 }] },
        { taxId: '0693', zip: '94105', names: [{ ...name('salesforce com inc', 2009, 2023), weight: 900 }, { ...name('salesforce inc', 2022, 2026), weight: 700 }, name('salesforce com', 2009, 2013), name('salesforcecom inc', 2019, 2019)] },
        { taxId: '9769', zip: '94105', names: [name('salesforce org inc', 2017, 2019), name('salesforce org', 2019, 2019)] },
        // A dba used alongside the main name, a minor variant whose words the main name's extend.
        { taxId: '6045', zip: '94104', names: [name('anthropic pbc', 2021, 2026), name('anthropic pbc dba anthropic inc', 2022, 2025)] },
        // Two names filing side by side are peers, not a rename.
        { taxId: '1111', zip: '10001', names: [name('acme labs inc', 2015, 2026), name('acme robotics inc', 2016, 2026)] },
        // A hand-over with too many shared fiscal years.
        { taxId: '2222', zip: '10002', names: [name('nova data inc', 2010, 2020), name('nova cloud inc', 2016, 2026)] },
        // Campuses of a system never link as a rename.
        { taxId: '3333', zip: '10003', names: [name('university of x at north', 2009, 2020), name('university of x at south', 2025, 2026)] },
        // Many unrelated first words on one tax ID and ZIP: a shared office.
        { taxId: '4444', zip: '10004', names: ['zeta one inc', 'zeta two inc', 'alpha inc', 'beta inc', 'gamma inc'].map(key => name(key, 2010, 2012)) },
        // Different DOL FEINs veto the link.
        { taxId: '5555', zip: '10005', names: [name('omega a inc', 2009, 2012), name('omega b inc', 2020, 2026)] },
    ], activity, { dominantFein: new Map([['omega a inc', '111111111'], ['omega b inc', '222222222']]) });
    const pairs = links.map(link => [link.a, link.b].sort().join(' + ')).sort();
    assert.deepEqual(pairs, ['anthropic pbc + anthropic pbc dba anthropic inc', 'salesforce com + salesforce com inc', 'salesforce com inc + salesforce inc']);
    assert.equal(umbrellas, 1);
    const rename = links.find(link => link.b === 'salesforce inc');
    assert.deepEqual([rename.taxId, rename.zip, rename.years], ['0693', '94105', [[2009, 2023], [2022, 2026]]]);
});
