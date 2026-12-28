const { createHash, randomUUID } = require('node:crypto');
const { groups: reviewedGroups, groupForQuery } = require('./employerGroups');

// Employer identities combine reported filing names that refer to the same
// employer. Two kinds of evidence are automatic:
//  1. Names that are identical after normalizing capitalization, punctuation,
//     spacing, diacritics and the spelling of a corporate suffix (Corp. vs
//     Corporation). The suffix itself must agree: an Inc. never merges with an LLC.
//  2. Names whose H-1B, PERM and PWD filings mostly report the same employer
//     FEIN; see feinLinks for the guards against stray FEINs and public systems.
//  3. Names that USCIS H-1B petition data (FY2009 onward, long before DOL
//     disclosed FEINs) reports under the same petitioner tax ID ending and ZIP
//     code, starting with the same word; see taxIdLinks for the safeguards.
// Reviewed links from employerGroups.js add documented history that no data
// source links.
const NAME_VERSION = 2;       // 2: HTML entities decoded.
const MAX_TAX_NAMES = 6;       // Names starting with one word under one tax ID and ZIP; more is a shared office.
const MAX_LINKED_NAMES = 12;   // A tax-ID link may add a group of at most this many names to an identity...
const MAX_IDENTITY_NAMES = 400; // ...and no identity grows past this many normalized names.
const FEIN_SHARE = 0.6;        // A FEIN must dominate each linked name's FEIN-bearing filings.
const TAX_SHARE = 0.6;         // A tax ID must dominate each linked name's USCIS rows.
const MAX_TAX_WORDS = 3;       // More distinct first words on one tax ID and ZIP: a shared system or office.
const CONCURRENT_DAYS = 365;   // Differently named peers both filing within a year of each other stay separate...
const MINOR_SHARE = 0.1;       // ...unless one has under 10% of the other's filings and adds words to it (a dba).
const MAX_SHARED_YEARS = 2;    // Fiscal years a former and a new name can both appear in USCIS data.

const idFor = key => createHash('sha256').update(key).digest('hex').slice(0, 24);
const searchKey = name => (name.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).join(' ');
const slugFor = key => `${searchKey(key).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'employer'}--${idFor(key)}`;
const SYNONYMS = new Map([['corporation', 'corp'], ['incorporated', 'inc'], ['company', 'co'], ['limited', 'ltd'],
    ['private', 'pvt'], ['international', 'intl']]);
const letter = token => token.length === 1 && /\p{L}/u.test(token);

// Some disclosure years store names HTML-escaped ("JPMORGAN CHASE &AMP; CO.",
// "&quot;D.L. LEE & SONS INC.&quot;"), which split them from the plain spelling.
const ENTITIES = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', rsquo: "'", lsquo: "'", acute: "'", rdquo: '"', ldquo: '"',
    ndash: '-', mdash: '-', reg: ' ', copy: ' ', trade: ' ' };
const MARKS = { acute: '\u0301', grave: '\u0300', uml: '\u0308', tilde: '\u0303', circ: '\u0302', cedil: '\u0327', ring: '\u030a' };
function decodeEntities(value) {
    let text = String(value ?? '');
    for (let pass = 0; pass < 2 && /&[a-z#0-9]+;/i.test(text); pass++) {
        text = text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]+);/gi, (match, name) => {
            const lower = name.toLowerCase();
            if (lower.startsWith('#')) {
                const code = lower[1] === 'x' ? parseInt(lower.slice(2), 16) : Number(lower.slice(1));
                return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
            }
            if (Object.hasOwn(ENTITIES, lower)) return ENTITIES[lower];
            // &eacute; &ntilde; &uuml; …: the letter with its accent.
            const accented = /^([a-z])(acute|grave|uml|tilde|circ|cedil|ring|slash)$/i.exec(name);
            return accented ? accented[1] + (MARKS[accented[2].toLowerCase()] || '') : match;
        });
    }
    return text.normalize('NFC');
}

function nameKey(value) {
    const text = decodeEntities(value).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
        .replace(/['’`]/gu, '').replace(/&/g, ' and ');
    const tokens = [];
    for (const token of text.match(/[\p{L}\p{N}]+/gu) || []) {
        // U.S.A. / L.L.C. / N.A. become usa / llc / na, matching their unpunctuated spelling.
        if (letter(token) && tokens.length && tokens.at(-1).letters) tokens.at(-1).text += token;
        else tokens.push({ text: token, letters: letter(token) });
    }
    const words = tokens.map(token => SYNONYMS.get(token.text) || token.text);
    if (words[0] === 'the' && words.length > 1) words.shift();
    return words.join(' ') || searchKey(String(value ?? ''));
}

// Public systems file campuses, schools and hospitals under one tax ID or FEIN, so
// these names link only as variants of each other, never as a rename.
const INSTITUTIONAL = new Set(['university', 'univ', 'college', 'school', 'schools', 'district', 'county', 'city', 'state', 'academy',
    'hospital', 'hospitals', 'campus', 'board', 'department', 'dept', 'government', 'regents', 'trustees', 'curators', 'commonwealth']);
const institutional = key => key.split(' ').some(word => INSTITUTIONAL.has(word));
// Words that name who signs for an institution rather than which one it is.
const ADMINISTRATIVE = new Set(['the', 'of', 'at', 'and', 'for', 'on', 'behalf', 'o', 'b', 'regents', 'regent', 'board', 'trustees', 'curators',
    'no', 'number', 'public', 'inc']);
const institutionWords = (key, numbers) => [...new Set(key.split(' ').filter(word => !ADMINISTRATIVE.has(word) && /^\d+$/.test(word) === numbers))].sort().join(' ');
// District numbers count only when both names give one ("No. 27" and "#27" agree; "#20" and none agree).
function sameInstitution(a, b) {
    const words = institutionWords(a, false), numbers = [a, b].map(key => institutionWords(key, true));
    return words !== '' && words === institutionWords(b, false) && (numbers[0] === numbers[1] || !numbers[0] || !numbers[1]);
}
const firstWord = key => key.split(' ')[0];

function normalizeFein(value) {
    const digits = String(value ?? '').replace(/\D/g, '');
    if (digits.length !== 9 || /^(\d)\1{8}$/.test(digits) || ['123456789', '987654321'].includes(digits)) return null;
    return digits;
}

// rows: [{ nameKey, fein, count, zips: [], caseId, program, name }] aggregated per (FEIN, reported name).
// A FEIN identifies one legal employer, so the names that mostly report it are
// one employer: spelling and typing variants, a dba, a branch or a rename. Two
// guards keep other filings out:
//  - stray FEINs: a name joins only if it shares a business ZIP code, a ZIP area
//    (the first three digits) or its first word with a name already joined.
//    Unrelated employers that mistype another's FEIN are elsewhere and named
//    differently (an Indiana University FEIN on a South Carolina consortium).
//  - public systems: a state, university system or school board often files
//    every campus or agency under one FEIN (SUNY, the University System of
//    Maryland, the State of Delaware). Names of institutions join only when they
//    name the same institution once administrative words are removed, so
//    "Regents of the University of California at Riverside" joins "University of
//    California, Riverside", but Towson University never joins College Park.
// The (name, FEIN) counts, kept compact: the three programs report over 300,000
// such pairs, and the nightly job has a 512 MiB heap.
const MAX_FEIN_ZIPS = 12;
function feinIndex() {
    const byName = new Map();
    return {
        byName,
        add(row) {
            const fein = normalizeFein(row.fein);
            if (!fein || !row.nameKey) return;
            let feins = byName.get(row.nameKey);
            if (!feins) byName.set(row.nameKey, feins = new Map());
            let entry = feins.get(fein);
            if (!entry) feins.set(fein, entry = { count: 0, zips: new Set(), examples: [] });
            entry.count += row.count;
            // Spreadsheet imports can store ZIP codes as numbers, dropping a leading zero.
            for (const zip of row.zips || []) {
                if (entry.zips.size >= MAX_FEIN_ZIPS) break;
                if (/^\d{4,5}$/.test(zip)) entry.zips.add(zip.padStart(5, '0'));
            }
            if (row.caseId && !entry.examples.length) entry.examples.push({ caseId: row.caseId, program: row.program, name: row.name });
        },
    };
}

function feinLinks(rows) {
    const index = feinIndex();
    for (const row of rows) index.add(row);
    return linkFeins(index.byName);
}

function linkFeins(byName) {
    const byFein = new Map(), dominant = new Map(), zipsByName = new Map(), shared = [];
    for (const [key, feins] of byName) {
        const total = [...feins.values()].reduce((sum, entry) => sum + entry.count, 0);
        for (const [fein, entry] of feins) if (entry.count / total >= FEIN_SHARE) {
            dominant.set(key, fein); zipsByName.set(key, entry.zips);
            const list = byFein.get(fein) || [];
            list.push({ nameKey: key, ...entry }); byFein.set(fein, list);
        }
    }
    const links = [];
    let unlinked = 0;
    for (const [fein, list] of byFein) {
        if (list.length < 2) continue;
        list.sort((a, b) => b.count - a.count || (a.nameKey < b.nameKey ? -1 : 1));
        const [anchor, ...others] = list, kept = [anchor], apart = [];
        const zips = new Set(anchor.zips), areas = new Set([...anchor.zips].map(zip => zip.slice(0, 3)));
        for (const other of others) {
            const zip = [...other.zips].find(value => zips.has(value));
            const area = !zip && [...other.zips].find(value => areas.has(value.slice(0, 3)));
            const word = kept.some(member => firstWord(member.nameKey) === firstWord(other.nameKey));
            // An institution must be the same institution as every institution already
            // joined, so a name without a district number cannot bridge two districts.
            const paired = member => institutional(member.nameKey) || institutional(other.nameKey);
            const joins = kept.every(member => !paired(member) || sameInstitution(member.nameKey, other.nameKey))
                && (kept.some(paired) || Boolean(zip || area || word));
            if (!joins) {
                unlinked++;
                // Another institution of a public system that files under the same FEIN.
                if (institutional(other.nameKey) && kept.some(member => institutional(member.nameKey))) apart.push(other.nameKey);
                continue;
            }
            kept.push(other);
            for (const value of other.zips) { zips.add(value); areas.add(value.slice(0, 3)); }
            links.push({ a: anchor.nameKey, b: other.nameKey, fein, zip: zip || null, area: area ? area.slice(0, 3) : null,
                basis: zip ? 'zip' : area ? 'area' : 'name', counts: [anchor.count, other.count],
                examples: [...anchor.examples.slice(0, 1), ...other.examples.slice(0, 1)] });
        }
        if (apart.length) shared.push({ fein, names: [anchor.nameKey, ...apart] });
    }
    // Strongest evidence first.
    links.sort((x, y) => Math.min(...y.counts) - Math.min(...x.counts) || (x.a + x.b < y.a + y.b ? -1 : 1));
    return { links, unlinked, dominant, zipsByName, shared };
}

// Trailing legal forms, so "salesforce com" and "salesforce com inc" read as one name.
const LEGAL_FORMS = new Set(['inc', 'llc', 'corp', 'co', 'ltd', 'llp', 'lp', 'lllp', 'pc', 'pllc', 'plc', 'pvt', 'pa', 'ps', 'sc', 'apc', 'gmbh', 'ag', 'sa']);
function baseName(key) {
    const words = key.split(' ');
    while (words.length > 1 && LEGAL_FORMS.has(words.at(-1))) words.pop();
    return words.join(' ');
}
const DAY = 24 * 60 * 60 * 1000;
const FILLER = new Set(['and', 'of', 'the', 'at']);
// One name's words all appear in the other (a dba, division or added word):
// "anthropic pbc" within "anthropic pbc dba anthropic inc".
function nested(a, b) {
    const [x, y] = [a, b].map(key => new Set(baseName(key).split(' ').filter(word => !FILLER.has(word))));
    const within = (small, big) => [...small].every(word => big.has(word));
    return within(x, y) || within(y, x);
}

// USCIS reports each petitioner's tax ID ending and ZIP code from FY2009, so it
// links renames that predate DOL's FEIN disclosure (Salesforce.com, Inc. →
// Salesforce, Inc.; Tesla Motors → Tesla). Four digits are not unique, so two
// directory names link only when they also share the first word, and:
//  - the tax ID and ZIP are not shared by names starting with several different
//    words (a university or college system files every campus under one tax ID);
//  - their DOL FEINs, where both report one, agree;
//  - names that differ beyond a legal form were not both in use, unless one is
//    a minor variant whose words the other contains: USCIS reports them together
//    in at most two fiscal years, and one stopped filing with DOL at least a year
//    before the other's latest filing. (Two campuses of a college system that
//    share a tax ID file side by side; a renamed employer hands over.)
//  - names of universities, schools, hospitals and governments link only when
//    one's words contain the other's (a campus never links to another campus).
// buckets: [{ taxId, zip, names: [{ nameKey, first, last, weight }] }] from collectTaxIdRows,
// weight being the name's petitions at that ZIP; a link cites the ZIP where both names have the most.
// activity: Map nameKey → { total, latest (ms) } for directory names.
function taxIdLinks(buckets, activity, { dominantFein = new Map() } = {}) {
    const compatible = (x, y) => {
        const [fx, fy] = [dominantFein.get(x.nameKey), dominantFein.get(y.nameKey)];
        if (fx && fy && fx !== fy) return false;
        if (baseName(x.nameKey) === baseName(y.nameKey)) return true;
        if ((institutional(x.nameKey) || institutional(y.nameKey)) && !nested(x.nameKey, y.nameKey)) return false;
        if (Math.min(x.total, y.total) < MINOR_SHARE * Math.max(x.total, y.total) && nested(x.nameKey, y.nameKey)) return true;
        if (Math.min(x.last, y.last) - Math.max(x.first, y.first) + 1 > MAX_SHARED_YEARS) return false;
        return Boolean(x.latest && y.latest) && Math.abs(x.latest - y.latest) >= CONCURRENT_DAYS * DAY;
    };
    const seen = new Map(), links = [];
    let umbrellas = 0;
    for (const bucket of buckets) {
        const words = new Map();
        for (const name of bucket.names) {
            const word = name.nameKey.split(' ')[0];
            words.set(word, [...(words.get(word) || []), name]);
        }
        if (words.size > MAX_TAX_WORDS) { umbrellas++; continue; }
        for (const names of words.values()) {
            const listed = names.filter(name => activity.has(name.nameKey)).map(name => ({ ...name, ...activity.get(name.nameKey) }));
            if (listed.length < 2 || listed.length > MAX_TAX_NAMES) continue;
            listed.sort((a, b) => b.total - a.total || (a.nameKey < b.nameKey ? -1 : 1));
            const [anchor, ...others] = listed, kept = [anchor];
            for (const other of others) {
                if (!kept.every(member => compatible(member, other))) continue;
                kept.push(other);
                const pair = [anchor.nameKey, other.nameKey].sort().join('|'), weight = Math.min(anchor.weight || 0, other.weight || 0);
                const found = seen.get(pair);
                if (found) { if (weight > found.weight) Object.assign(found, { zip: bucket.zip, weight }); continue; }
                const link = { source: 'uscis', a: anchor.nameKey, b: other.nameKey, taxId: bucket.taxId, zip: bucket.zip, weight, counts: [anchor.total, other.total],
                    years: [[anchor.first, anchor.last], [other.first, other.last]] };
                seen.set(pair, link); links.push(link);
            }
        }
    }
    links.sort((x, y) => Math.min(...y.counts) - Math.min(...x.counts) || (x.a + x.b < y.a + y.b ? -1 : 1));
    return { links, umbrellas };
}

class Clusters {
    constructor() { this.parent = new Map(); this.size = new Map(); }
    find(key) {
        let root = key;
        while (this.parent.has(root) && this.parent.get(root) !== root) root = this.parent.get(root);
        let node = key;
        while (this.parent.has(node) && this.parent.get(node) !== root) { const next = this.parent.get(node); this.parent.set(node, root); node = next; }
        return root;
    }
    // `limit` caps the joined size; `smaller` caps the size of the smaller side.
    union(a, b, limit = Infinity, smaller = Infinity) {
        for (const key of [a, b]) if (!this.parent.has(key)) { this.parent.set(key, key); this.size.set(key, 1); }
        const [x, y] = [this.find(a), this.find(b)];
        if (x === y) return true;
        if (this.size.get(x) + this.size.get(y) > limit || Math.min(this.size.get(x), this.size.get(y)) > smaller) return false;
        const [big, small] = this.size.get(x) >= this.size.get(y) ? [x, y] : [y, x];
        this.parent.set(small, big); this.size.set(big, this.size.get(x) + this.size.get(y)); this.size.delete(small);
        return true;
    }
    linked(key) { return this.parent.has(key) && this.size.get(this.find(key)) > 1; }
}

const total = programs => Object.values(programs || {}).reduce((sum, info) => sum + (info?.count || 0), 0);
const latest = programs => Math.max(0, ...Object.values(programs || {}).map(info => info?.latest instanceof Date && info.latest <= new Date() ? info.latest.getTime() : 0));
const RENAME_SHARE = 0.1;      // A name needs this share of an identity's filings to become its title.
const display = name => decodeEntities(name).replace(/\s+/g, ' ').trim();
const feinEnding = fein => fein.slice(-4);
const programLabel = { h1b: 'H-1B', perm: 'PERM', pwd: 'PWD' };

// Prevailing wage requests often name a branch ("Vivint, Inc. - Austin",
// "BrightView Landscape Services, Inc.- Richmond, VA"). When three or more of an
// identity's names share the part before such a suffix and hold most of its
// filings, that shared name titles the identity rather than one branch.
const BRANCH = /\s+-\s*|\s*-\s+/;
function branchBase(members) {
    const bases = new Map();
    let all = 0;
    for (const member of members) {
        const count = total(member.programs);
        all += count;
        const base = display(member.name).split(BRANCH)[0].replace(/[\s,;:]+$/, '');
        const key = nameKey(base), entry = bases.get(key) || { names: 0, count: 0, base, top: -1 };
        entry.names++; entry.count += count;
        if (count > entry.top) Object.assign(entry, { top: count, base });
        bases.set(key, entry);
    }
    const best = [...bases.values()].sort((a, b) => b.count - a.count)[0];
    if (!best || best.names < 3 || best.count * 2 < all) return null;
    // Only when a branch suffix is what differs: a single plain name keeps its own title.
    return members.some(member => BRANCH.test(display(member.name))) ? best.base : null;
}

// members: employer directory rows ({ _id, key, name, programs, location, nameKey }).
function describeIdentity(members, { links = [], reviewed = [] } = {}) {
    const reviewedGroup = reviewed[0];
    const sorted = [...members].sort((a, b) => total(b.programs) - total(a.programs) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    // Linked names (a rename such as Facebook -> Meta Platforms) are titled by
    // the most recently used substantial name; spelling variants by volume.
    const byName = new Map();
    for (const member of sorted) {
        const key = member.nameKey || nameKey(member.key), entry = byName.get(key) || { members: [], total: 0, latest: 0 };
        entry.members.push(member); entry.total += total(member.programs); entry.latest = Math.max(entry.latest, latest(member.programs));
        byName.set(key, entry);
    }
    const clusterTotal = sorted.reduce((sum, member) => sum + total(member.programs), 0);
    const current = [...byName.values()].filter(entry => entry.total >= RENAME_SHARE * clusterTotal)
        .sort((a, b) => b.latest - a.latest || b.total - a.total)[0];
    const canonical = (reviewedGroup && sorted.find(member => member.key === reviewedGroup.key)) || current?.members[0] || sorted[0];
    const keys = sorted.map(member => member.key);
    const programs = {};
    for (const member of sorted) for (const [program, info] of Object.entries(member.programs || {})) {
        if (!info?.count) continue;
        programs[program] ||= { count: 0, updatedAt: info.updatedAt };
        programs[program].count += info.count;
        if (info.updatedAt > programs[program].updatedAt) programs[program].updatedAt = info.updatedAt;
    }
    const name = reviewedGroup?.name || branchBase(sorted) || display(canonical.name);
    const identity = {
        _id: idFor(canonical.key), key: canonical.key, name, slug: slugFor(canonical.key), searchKey: searchKey(canonical.key),
        searchKeys: [...new Set(sorted.flatMap(member => [searchKey(member.key), member.nameKey || nameKey(member.key)]).filter(Boolean))],
        keys, programs, total: total(programs), location: canonical.location || null,
        scope: createHash('sha256').update(JSON.stringify([...keys].sort())).digest('hex').slice(0, 16),
    };
    if (keys.length < 2) return identity;
    const nameGroups = new Map();
    for (const member of sorted) nameGroups.set(member.nameKey || nameKey(member.key), (nameGroups.get(member.nameKey || nameKey(member.key)) || 0) + 1);
    const spellings = [...nameGroups.values()].some(count => count > 1);
    const nameOf = key => display(sorted.find(member => (member.nameKey || nameKey(member.key)) === key)?.name || key);
    const feinLinked = links.filter(link => link.source !== 'uscis'), taxLinked = links.filter(link => link.source === 'uscis');
    const feinPlace = link => link.zip ? ` and business ZIP code ${link.zip}` : link.area ? ` and business ZIP codes starting ${link.area}` : '';
    const feinNames = feinLinked.map(link => `${nameOf(link.a)} and ${nameOf(link.b)} report the same employer FEIN (ending ${feinEnding(link.fein)})${feinPlace(link)}`);
    const fiscalYears = ([first, last]) => first === last ? `FY${first}` : `FY${first}–FY${last}`;
    const taxNames = taxLinked.map(link => `USCIS H-1B petition data reports ${nameOf(link.a)} (${fiscalYears(link.years[0])}) and ${nameOf(link.b)} (${fiscalYears(link.years[1])}) under the same petitioner tax ID ending ${link.taxId} and ZIP code ${link.zip}`);
    const parts = [];
    if (reviewedGroup) parts.push(reviewedGroup.description);
    if (spellings) parts.push('Combines reported spellings that differ only in capitalization, punctuation, spacing, accents, or abbreviated corporate words such as Corp./Corporation, Inc./Incorporated and Ltd./Limited.');
    if (feinNames.length) parts.push('Also combines names linked by the employer identification number (FEIN) reported on H-1B, PERM and prevailing wage filings: one FEIN is one legal employer.');
    if (taxNames.length) parts.push('Also combines names, such as a former company name, that USCIS H-1B petition data reports under the same petitioner tax ID and ZIP code.');
    const reasons = [];
    if (reviewedGroup) reasons.push(reviewedGroup.reason);
    if (feinNames.length) reasons.push(feinNames.join('; ') + '.');
    if (taxNames.length) reasons.push(taxNames.join('; ') + '. USCIS publishes only the last four digits of a tax ID, so these names must also start with the same word, and names that are not spelling variants must not have been in use at the same time.');
    if (spellings) reasons.push('Spelling variants must normalize to the same name, including the same legal form (an Inc. never merges with an LLC).');
    const evidence = [...(reviewedGroup?.evidence || []), ...feinLinked.flatMap(link => link.examples.map(example => ({
        title: `${programLabel[example.program]}: ${display(example.name)} · FEIN ending ${feinEnding(link.fein)}`, url: `/cases/${example.caseId}`,
    }))), ...taxLinked.flatMap(link => [link.a, link.b].map((key, index) => ({
        title: `USCIS H-1B: ${nameOf(key)} · ${fiscalYears(link.years[index])} · tax ID ending ${link.taxId}`, url: `/h1b-approvals?q=${encodeURIComponent(nameOf(key))}`,
    })))].filter((item, index, list) => list.findIndex(other => other.url === item.url) === index).slice(0, 12);
    identity.grouping = {
        kind: reviewedGroup ? 'reviewed' : 'automatic', description: parts.join(' '), reason: reasons.join(' '), evidence,
        links: links.map(link => link.source === 'uscis' ? { source: 'uscis', names: [link.a, link.b], taxIdEnding: link.taxId, zip: link.zip }
            : { names: [link.a, link.b], feinEnding: feinEnding(link.fein), zip: link.zip || null, ...(link.area ? { area: link.area } : {}) }),
    };
    return identity;
}

// Related employers: separate identities that a reader of one should see. Different
// FEINs are different legal employers, so these are listed, never combined:
//  - fein: institutions of one public system that file under one FEIN, in one state
//    (Towson University and the University of Maryland, College Park);
//  - name: the same name apart from a legal form or a branch suffix (BrightView
//    Landscape Services regions, each with its own FEIN; an Inc. and an LLC);
//  - zip: names that start with the same distinctive word and report the same
//    business ZIP code (Amazon.com Services, Amazon Web Services and Amazon
//    Development Center in Seattle 98109).
// Only identities with RELATED_MIN filings take part, and a name or word and ZIP
// shared by more than MAX_PEERS identities is a common name or a shared office building.
const RELATED_MIN = 10, MAX_RELATED = 8, MAX_PEERS = 16, MAX_SYSTEM = 200, MAX_RELATED_ZIPS = 24;
// First words that say what a business does or where, not who it is.
const GENERIC_WORDS = new Set(('a an and of for in on at to by my our your us usa america american americas united national nationwide international intl '
    + 'global worldwide world universal general first new north south east west northern southern eastern western central mid midwest pacific atlantic '
    + 'gulf coastal coast mountain valley great grand metro advanced applied integrated innovative innovation smart digital data tech techno technology '
    + 'technologies info information software systems system solutions solution services service consulting consultants consultancy health healthcare '
    + 'medical care group capital enterprise enterprises premier prime royal star sun best golden gold silver green blue red quality total pro one all '
    + 'home family professional professionals premium elite express direct net web cloud cyber logic intelligent strategic dynamic creative modern '
    + 'future next true alpha omega apex summit pinnacle peak ace saint st san santa los la el de mount mt fort lake river city county state '
    + 'it is ai ny la sf tx ca nj ga fl il ma va '
    // Professions, and islands that are a single ZIP code (Saipan 96950).
    + 'law dental dentistry dr doctor doctors physicians pediatric pediatrics clinic pharmacy restaurant cafe hotel farm farms construction auto '
    + 'insurance realty cpa associates partners office offices test saipan marianas guam tinian rota hawaii alaska puerto island islands').split(' '));
const relatedBase = name => baseName(nameKey(display(name).split(BRANCH)[0].replace(/[\s,;:]+$/, '')));
const stateOf = location => /,\s*([A-Za-z]{2})\s*$/.exec(String(location ?? ''))?.[1]?.toUpperCase() || null;
// identity: as written by refreshIdentities; zipsFor(nameKey) gives a name's business ZIP codes.
function relatedRecord(identity, memberKeys, zipsFor = () => null) {
    const base = relatedBase(identity.name), zips = new Set();
    for (const key of memberKeys) for (const zip of zipsFor(key) || []) { if (zips.size >= MAX_RELATED_ZIPS) break; zips.add(zip); }
    return { id: identity._id, total: identity.total, base, word: firstWord(base), state: stateOf(identity.location),
        institution: institutional(base), zips: [...zips] };
}
// records: relatedRecord rows; shared: [{ fein, ids }], the identities of one public system's FEIN.
// Returns Map identity ID → [{ id, basis, zip?, feinEnding? }], strongest evidence first.
function relatedIdentities(records, shared = []) {
    const byId = new Map(records.filter(record => record.total >= RELATED_MIN).map(record => [record.id, record]));
    const rank = { fein: 0, name: 1, zip: 2 }, found = new Map();
    const add = (a, b, relation) => {
        for (const [x, y] of [[a, b], [b, a]]) {
            let peers = found.get(x.id);
            if (!peers) found.set(x.id, peers = new Map());
            const previous = peers.get(y.id);
            if (!previous || rank[relation.basis] < rank[previous.basis]) peers.set(y.id, relation);
        }
    };
    const pairs = (list, relation) => {
        for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) if (list[i].id !== list[j].id) add(list[i], list[j], relation);
    };
    for (const group of shared) {
        const members = [...new Set(group.ids)].map(id => byId.get(id)).filter(Boolean)
            .sort((a, b) => b.total - a.total || (a.id < b.id ? -1 : 1)).slice(0, MAX_SYSTEM);
        const states = new Map();
        for (const member of members) { const state = member.state || '?'; states.set(state, [...(states.get(state) || []), member]); }
        const unknown = states.get('?') || [];
        for (const [state, list] of states) pairs(state === '?' ? list : [...list, ...unknown], { basis: 'fein', feinEnding: group.fein.slice(-4) });
    }
    const buckets = new Map();
    const push = (key, record) => { const list = buckets.get(key); if (list) { if (list.length <= MAX_PEERS) list.push(record); } else buckets.set(key, [record]); };
    for (const record of byId.values()) {
        if (record.institution || record.word.length < 2 || GENERIC_WORDS.has(record.word)) continue;
        push('n ' + record.base, record);
        for (const zip of record.zips) push('z ' + record.word + ' ' + zip, record);
    }
    for (const [key, list] of buckets) {
        if (list.length < 2 || list.length > MAX_PEERS) continue;
        pairs(list, key[0] === 'n' ? { basis: 'name' } : { basis: 'zip', zip: key.slice(key.lastIndexOf(' ') + 1) });
    }
    const related = new Map();
    for (const [id, peers] of found) {
        related.set(id, [...peers].sort(([a, x], [b, y]) => rank[x.basis] - rank[y.basis] || byId.get(b).total - byId.get(a).total || (a < b ? -1 : 1))
            .slice(0, MAX_RELATED).map(([peer, relation]) => ({ id: peer, ...relation })));
    }
    return related;
}

async function ensureIdentityIndexes(db) {
    await db.collection('employers').createIndex({ nameKey: 1, _id: 1 });
    await db.collection('employers').createIndex({ identity: 1 });
    const identities = db.collection('employer_identities');
    await identities.createIndex({ searchKey: 1, _id: 1 });
    await identities.createIndex({ searchKeys: 1 });
    await identities.createIndex({ featured: 1, featuredRank: 1 });
    await identities.createIndex({ generation: 1 });
    await identities.createIndex({ total: -1, _id: 1 }, { name: 'profile_backfill_v1' });
    for (const program of ['h1b', 'perm', 'pwd']) await identities.createIndex(
        { [`programs.${program}.count`]: -1, searchKey: 1, _id: 1 }, { name: `directory_${program}_v1` });
}

async function backfillNameKeys(db, { signal } = {}) {
    let batch = [], updated = 0;
    const flush = async () => { if (batch.length) { await db.collection('employers').bulkWrite(batch, { ordered: false }); updated += batch.length; batch = []; } };
    const cursor = db.collection('employers').find({ $or: [{ nameVersion: { $ne: NAME_VERSION } }, { nameKey: { $exists: false } }] },
        { projection: { key: 1 }, batchSize: 1000, signal });
    try {
        for await (const row of cursor) {
            batch.push({ updateOne: { filter: { _id: row._id }, update: { $set: { nameKey: nameKey(row.key), nameVersion: NAME_VERSION } } } });
            if (batch.length >= 1000) await flush();
        }
        await flush();
    } finally { await cursor.close(); }
    return updated;
}

// H-1B LCAs report the employer FEIN from FY2023 (fully from 2024 decisions).
const feinSources = {
    h1b: { fein: 'EMPLOYER_FEIN', zip: 'EMPLOYER_POSTAL_CODE' },
    perm: { fein: 'EMP_FEIN', zip: 'EMP_POSTCODE' },
    pwd: { fein: 'EMPLOYER_FEIN', zip: 'EMPLOYER_POSTAL_CODE' },
};
async function collectFeinIndex(models, { signal } = {}) {
    const { programs } = require('./searchConfig');
    const index = feinIndex();
    for (const [program, source] of Object.entries(feinSources)) {
        if (!models[program]) continue;
        signal?.throwIfAborted();
        const company = programs[program].company;
        // FEINs exist only on recent disclosures; a natural-order scan avoids
        // fetching every document through the company index.
        const cursor = models[program].collection.aggregate([
            { $match: { [source.fein]: { $type: 'string', $ne: '' } } },
            { $group: { _id: { fein: '$' + source.fein, name: '$' + company }, count: { $sum: 1 }, caseId: { $first: '$_id' },
                display: { $first: '$' + programs[program].employer },
                zips: { $addToSet: { $substrCP: [{ $toString: { $ifNull: ['$' + source.zip, ''] } }, 0, 5] } } } },
            { $set: { zips: { $slice: ['$zips', MAX_FEIN_ZIPS * 2] } } },
        ], { allowDiskUse: true, hint: { $natural: 1 }, maxTimeMS: 2 * 60 * 60 * 1000, signal, comment: 'laborlens-employer-identities' });
        try {
            for await (const row of cursor) {
                if (typeof row._id.name !== 'string' || !normalizeFein(row._id.fein)) continue;
                index.add({ nameKey: nameKey(row._id.name), fein: row._id.fein, count: row.count, zips: row.zips,
                    caseId: String(row.caseId), program, name: row.display || row._id.name });
            }
        } finally { await cursor.close(); }
    }
    return index.byName;
}

// Tax ID and ZIP buckets holding two or more USCIS petitioner names, each name
// counted under its dominant tax ID. The grouping runs inside MongoDB, so only
// the small set of shared buckets reaches the application.
async function collectTaxIdRows(db, { signal } = {}) {
    const { ROWS } = require('./uscisH1b');
    const cursor = db.collection(ROWS).aggregate([
        { $match: { taxId: { $regex: /^\d{4}$/ }, zip: { $type: 'string' }, nameKey: { $type: 'string', $ne: '' } } },
        // Weighted by petitions, so a stray tax ID on a few small rows does not dilute the main one.
        { $group: { _id: { n: '$nameKey', t: '$taxId', z: '$zip' }, weight: { $sum: { $max: [1, { $add: [{ $ifNull: ['$initialApprovals', 0] }, { $ifNull: ['$initialDenials', 0] },
            { $ifNull: ['$continuingApprovals', 0] }, { $ifNull: ['$continuingDenials', 0] }] }] } }, first: { $min: '$fiscalYear' }, last: { $max: '$fiscalYear' } } },
        { $group: { _id: { n: '$_id.n', t: '$_id.t' }, rows: { $sum: '$weight' }, zips: { $push: { z: '$_id.z', w: '$weight' } }, first: { $min: '$first' }, last: { $max: '$last' } } },
        { $sort: { rows: -1, '_id.t': 1 } },
        { $group: { _id: '$_id.n', total: { $sum: '$rows' }, taxId: { $first: '$_id.t' }, rows: { $first: '$rows' }, zips: { $first: '$zips' },
            first: { $first: '$first' }, last: { $first: '$last' } } },
        { $match: { $expr: { $gte: ['$rows', { $multiply: [TAX_SHARE, '$total'] }] } } },
        { $project: { taxId: 1, first: 1, last: 1, zips: { $slice: [{ $sortArray: { input: '$zips', sortBy: { w: -1, z: 1 } } }, 20] } } },
        { $unwind: '$zips' },
        { $group: { _id: { t: '$taxId', z: '$zips.z' }, names: { $push: { nameKey: '$_id', first: '$first', last: '$last', weight: '$zips.w' } } } },
        { $match: { 'names.1': { $exists: true } } },
    ], { allowDiskUse: true, maxTimeMS: 60 * 60 * 1000, signal, comment: 'laborlens-employer-identities' });
    const buckets = [];
    try {
        for await (const row of cursor) buckets.push({ taxId: row._id.t, zip: row._id.z, names: row.names });
    } finally { await cursor.close(); }
    return buckets;
}

// Filing totals and latest filing date of the directory names in the buckets.
async function nameActivity(db, buckets, { signal } = {}) {
    const keys = [...new Set(buckets.flatMap(bucket => bucket.names.map(name => name.nameKey)))];
    const activity = new Map();
    for (let index = 0; index < keys.length; index += 5000) {
        signal?.throwIfAborted();
        const rows = await db.collection('employers').find({ nameKey: { $in: keys.slice(index, index + 5000) } },
            { projection: { nameKey: 1, programs: 1 }, maxTimeMS: 120000 }).toArray();
        for (const row of rows) {
            const entry = activity.get(row.nameKey) || { total: 0, latest: 0 };
            entry.total += total(row.programs); entry.latest = Math.max(entry.latest, latest(row.programs));
            activity.set(row.nameKey, entry);
        }
    }
    return activity;
}

async function refreshIdentities(db, models, { signal, onProgress = () => {} } = {}) {
    await ensureIdentityIndexes(db);
    const backfilled = await backfillNameKeys(db, { signal });
    await onProgress({ event: 'identity-names', backfilled });
    const { links, unlinked, dominant, zipsByName, shared } = linkFeins(await collectFeinIndex(models, { signal }));
    const buckets = await collectTaxIdRows(db, { signal });
    const tax = taxIdLinks(buckets, await nameActivity(db, buckets, { signal }), { dominantFein: dominant });
    const clusters = new Clusters();
    for (const group of reviewedGroups) for (const key of group.keys.slice(1)) clusters.union(nameKey(group.keys[0]), nameKey(key));
    // A FEIN identifies the legal employer, so FEIN links come first and may form
    // large identities (one company's many branch and typing variants). A tax-ID
    // link, four digits only, never joins two established groups.
    const accepted = [...links.filter(link => clusters.union(link.a, link.b, MAX_IDENTITY_NAMES)),
        ...tax.links.filter(link => clusters.union(link.a, link.b, MAX_IDENTITY_NAMES, MAX_LINKED_NAMES))];
    const taxAccepted = accepted.filter(link => link.source === 'uscis').length;
    await onProgress({ event: 'identity-links', fein: accepted.length - taxAccepted, taxId: taxAccepted, skipped: links.length + tax.links.length - accepted.length,
        feinUnlinked: unlinked, taxUmbrellas: tax.umbrellas });
    const reviewedByName = new Map(reviewedGroups.flatMap(group => group.keys.map(key => [nameKey(key), group])));
    const generation = randomUUID();
    const pending = new Map();
    // Compact rows for related employers (see relatedIdentities), and the identities
    // of names on a public system's shared FEIN.
    const relatedRows = [], systemNames = new Map(shared.flatMap((group, index) => group.names.map(key => [key, index]))), systemIds = shared.map(() => new Set());
    let identityWrites = [], memberWrites = [], identities = 0, combined = 0;
    async function flush(force = false) {
        if (identityWrites.length && (force || identityWrites.length >= 500)) {
            await db.collection('employer_identities').bulkWrite(identityWrites, { ordered: false }); identityWrites = [];
        }
        if (memberWrites.length && (force || memberWrites.length >= 1000)) {
            await db.collection('employers').bulkWrite(memberWrites, { ordered: false }); memberWrites = [];
        }
    }
    async function emit(members) {
        const keys = new Set(members.map(member => member.nameKey));
        const reviewed = [...new Set([...keys].map(key => reviewedByName.get(key)).filter(Boolean))];
        const identityLinks = clusters.linked(members[0].nameKey) ? accepted.filter(link => keys.has(link.a) && keys.has(link.b)) : [];
        const identity = describeIdentity(members, { links: identityLinks, reviewed });
        const { grouping, ...fields } = identity;
        identityWrites.push({ updateOne: { filter: { _id: identity._id }, update: {
            $set: { ...fields, generation, updatedAt: new Date(), ...(grouping ? { grouping } : {}) }, ...(grouping ? {} : { $unset: { grouping: '' } }),
        }, upsert: true } });
        for (const member of members) if (member.identity !== identity._id || member.identitySlug !== identity.slug) {
            memberWrites.push({ updateOne: { filter: { _id: member._id }, update: { $set: { identity: identity._id, identitySlug: identity.slug } } } });
        }
        if (identity.total >= RELATED_MIN) relatedRows.push(relatedRecord(identity, keys, key => zipsByName.get(key)));
        for (const key of keys) if (systemNames.has(key)) systemIds[systemNames.get(key)].add(identity._id);
        identities++; if (identity.keys.length > 1) combined++;
        await flush();
        if (identities % 50000 === 0) await onProgress({ event: 'identities', identities, combined });
    }
    const cursor = db.collection('employers').aggregate([
        { $project: { key: 1, name: 1, programs: 1, location: 1, nameKey: 1, identity: 1, identitySlug: 1 } },
        { $group: { _id: '$nameKey', members: { $push: '$$ROOT' } } },
    ], { allowDiskUse: true, batchSize: 500, maxTimeMS: 60 * 60 * 1000, signal, comment: 'laborlens-employer-identities' });
    try {
        for await (const row of cursor) {
            signal?.throwIfAborted();
            if (row._id && clusters.linked(row._id)) {
                const root = clusters.find(row._id);
                pending.set(root, [...(pending.get(root) || []), ...row.members]);
            } else await emit(row.members);
        }
    } finally { await cursor.close(); }
    for (const members of pending.values()) await emit(members);
    await flush(true);
    const related = relatedIdentities(relatedRows, shared.map((group, index) => ({ fein: group.fein, ids: [...systemIds[index]] })));
    relatedRows.length = 0;
    let relatedWrites = [];
    for (const [id, list] of related) {
        relatedWrites.push({ updateOne: { filter: { _id: id }, update: { $set: { related: list, relatedGeneration: generation } } } });
        if (relatedWrites.length >= 1000) { await db.collection('employer_identities').bulkWrite(relatedWrites, { ordered: false }); relatedWrites = []; }
    }
    if (relatedWrites.length) await db.collection('employer_identities').bulkWrite(relatedWrites, { ordered: false });
    await db.collection('employer_identities').updateMany({ related: { $exists: true }, relatedGeneration: { $ne: generation } }, { $unset: { related: '', relatedGeneration: '' } });
    await onProgress({ event: 'identity-related', identities: related.size });
    // Retire identities only after every name received its current identity.
    const retired = await db.collection('employer_identities').deleteMany({ generation: { $ne: generation } });
    await db.collection('discovery_state').updateOne({ _id: 'employer_identities' },
        { $set: { ready: true, identities, combined, feinLinks: accepted.length - taxAccepted, taxIdLinks: taxAccepted, updatedAt: new Date() } }, { upsert: true });
    await onProgress({ event: 'identities-ready', identities, combined, retired: retired.deletedCount });
    return { identities, combined, feinLinks: accepted.length - taxAccepted, taxIdLinks: taxAccepted };
}

const validId = value => typeof value === 'string' && /^[a-f0-9]{24}$/.test(value);
// Resolves an identity ID, or the ID of any reported name it includes.
async function findIdentity(db, id) {
    if (!validId(id)) return null;
    const identity = await db.collection('employer_identities').findOne({ _id: id }, { maxTimeMS: 1000 });
    if (identity) return identity;
    const member = await db.collection('employers').findOne({ _id: id }, { projection: { identity: 1 }, maxTimeMS: 1000 });
    return member?.identity ? db.collection('employer_identities').findOne({ _id: member.identity }, { maxTimeMS: 1000 }) : null;
}

// A typed, complete reviewed name keeps resolving to its whole identity.
async function identityForQuery(db, value) {
    const group = groupForQuery(value);
    if (!group) return null;
    return (await findIdentity(db, group.id)) || { _id: group.id, key: group.key, name: group.name, slug: slugFor(group.key), keys: group.keys };
}

async function profileSlugs(db, keys) {
    const ids = [...new Set(keys.filter(key => typeof key === 'string' && key).map(idFor))];
    const rows = ids.length && db ? await db.collection('employers').find({ _id: { $in: ids } }, { projection: { key: 1, identitySlug: 1 }, maxTimeMS: 1000 }).toArray() : [];
    const slugs = new Map(rows.filter(row => row.identitySlug).map(row => [row.key, row.identitySlug]));
    return key => slugs.get(key) || slugFor(key);
}

module.exports = { NAME_VERSION, decodeEntities, idFor, searchKey, slugFor, nameKey, normalizeFein, feinLinks, sameInstitution, institutional, taxIdLinks, baseName, nested, collectTaxIdRows, nameActivity, Clusters, describeIdentity,
    ensureIdentityIndexes, backfillNameKeys, collectFeinIndex, linkFeins, relatedRecord, relatedIdentities, refreshIdentities, findIdentity, identityForQuery, profileSlugs };
