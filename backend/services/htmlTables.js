// Reading the tables of a plain HTML page (government statistics pages), without a DOM.
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = text => String(text).replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (match, name) => {
    if (name[0] !== '#') return ENTITIES[name.toLowerCase()] ?? match;
    const code = name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return Number.isInteger(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : match;
});
// A cell's text, keeping its paragraphs and line breaks as separate lines.
const cellText = html => decode(String(html).replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<[^>]*>/g, ' '))
    .split('\n').map(line => line.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
const plain = html => cellText(html).replace(/\n/g, ' ');

// Every table with its caption, its rows of cell text, and the text between it and the
// previous table (where DOL puts each section's heading and "as of" date).
function readTables(html) {
    const clean = String(html).replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '');
    const found = [];
    let last = 0;
    for (const match of clean.matchAll(/<table\b[\s\S]*?<\/table>/gi)) {
        const body = match[0];
        found.push({
            before: plain(clean.slice(last, match.index)),
            caption: plain(body.match(/<caption\b[^>]*>([\s\S]*?)<\/caption>/i)?.[1] || ''),
            rows: [...body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)]
                .map(row => [...row[1].matchAll(/<t([hd])\b[^>]*>([\s\S]*?)<\/t\1>/gi)].map(cell => cellText(cell[2]))),
        });
        last = match.index + body.length;
    }
    return found;
}

module.exports = { decode, cellText, plain, readTables };
