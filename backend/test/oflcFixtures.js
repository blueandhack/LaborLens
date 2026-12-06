// Small OFLC wage files in the published layouts, for the wage table tests.
const zlib = require('node:zlib');

const q = values => values.map(value => `"${value}"`).join(',');
// [area, soc, geoLevel, level1..4, mean, label]
const ROWS = [
    ['41940', '15-1252', 1, '73.46', '89.94', '106.43', '122.91', '106.59', ''],
    ['41940', '25-1022', 1, '93980', '110837', '127693', '144550', '127860', 'Annual Wage'],
    ['41940', '29-1214', 1, '', '', '', '', '147.95', 'High Wage'],
    ['14460', '15-1252', 1, '54.94', '66.46', '77.98', '89.50', '78.10', ''],
    ['100001', '15-1252', 3, '30.00', '40.00', '50.00', '60.00', '50.10', ''],
];
const EDC = [['41940', '15-1252', 2, '60.00', '70.00', '80.00', '90.00', '80.10', ''], ['14460', '15-1252', 4, '', '', '', '', '', 'No ACWIA']];

function release({ year = '2026-27', scale = 1, labelled = true, towns = false } = {}) {
    const header = q(['Area', 'SocCode', 'GeoLvl', 'Level1', 'Level2', 'Level3', 'Level4', 'Average', ...(labelled ? ['Label'] : [])]);
    const line = ([area, soc, level, ...values]) => {
        const scaled = values.slice(0, 5).map(value => value === '' ? '' : (Number(value) * scale).toFixed(2));
        return [q([area, soc]), level, q(labelled ? [...scaled, values[5]] : scaled)].join(',');
    };
    const geography = [q(['Area', 'AreaName', 'StateAb', 'State', 'CountyTownName']),
        q(['41940', 'San Jose-Sunnyvale-Santa Clara, CA', 'CA', 'California', 'Santa Clara County']),
        q(['41940', 'San Jose-Sunnyvale-Santa Clara, CA', 'CA', 'California', 'San Benito County']),
        ...(towns ? [q(['71650', 'Boston-Cambridge-Nashua, MA-NH', 'MA', 'Massachusetts', 'Cambridge city']), q(['71650', 'Boston-Cambridge-Nashua, MA-NH', 'MA', 'Massachusetts', 'Newton city'])]
            : [q(['14460', 'Boston-Cambridge-Newton, MA-NH', 'MA', 'Massachusetts', 'Middlesex County']), q(['14460', 'Boston-Cambridge-Newton, MA-NH', 'MA', 'Massachusetts', 'Suffolk County'])]),
        q(['100001', 'Northwest Alabama nonmetropolitan area', 'AL', 'Alabama', 'Cullman County']),
        q(['7200001', 'Puerto Rico nonmetropolitan area', 'PR', 'Puerto Rico', 'Anasco Municipio']),
        q(['6600001', 'Guam', 'GU', 'Guam', 'AGAT']),
    ].join('\r\n');
    const rows = towns ? ROWS.map(row => row[0] === '14460' ? ['71650', ...row.slice(1)] : row) : ROWS;
    return {
        year,
        alc: [header, ...rows.map(line)].join('\r\n') + '\r\n',
        edc: [header, ...EDC.map(line)].join('\r\n') + '\r\n',
        geography,
        occupations: [q(['soccode', 'Title', 'Description']), q(['15-1252', 'Software Developers', 'Research, design, and develop computer and network software, or specialized utility programs.']),
            q(['25-1022', 'Mathematical Science Teachers, Postsecondary', 'Teach courses pertaining to mathematical concepts, statistics, and actuarial science.']),
            q(['29-1214', 'Emergency Medicine Physicians', 'Physicians who specialize in emergency medicine.'])].join('\r\n'),
        crosswalk: [q(['OES_SOCCODE', 'OES_SOCTITLE', 'TruncOnetCode', 'OnetCode', 'ONetTitle']), q(['15-1252', 'Software Developers', '15-1252', '15-1252.00', 'Software Developers'])].join('\r\n'),
    };
}
const MINIMUM = { rows: 1, areas: 1, occupations: 1 };

// A ZIP archive with stored (uncompressed) entries.
function zip(files) {
    const parts = [], central = [];
    let offset = 0;
    for (const [name, content] of Object.entries(files).filter(([, value]) => value != null)) {
        const data = Buffer.isBuffer(content) ? content : Buffer.from(content), path = Buffer.from(name), crc = zlib.crc32(data);
        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt32LE(crc, 14);
        local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(path.length, 26);
        parts.push(local, path, data);
        const entry = Buffer.alloc(46);
        entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(20, 4); entry.writeUInt16LE(20, 6); entry.writeUInt32LE(crc, 16);
        entry.writeUInt32LE(data.length, 20); entry.writeUInt32LE(data.length, 24); entry.writeUInt16LE(path.length, 28); entry.writeUInt32LE(offset, 42);
        central.push(entry, path);
        offset += 30 + path.length + data.length;
    }
    const directory = Buffer.concat(central), end = Buffer.alloc(22);
    const count = central.length / 2;
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(count, 8); end.writeUInt16LE(count, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
    return Buffer.concat([...parts, directory, end]);
}
const archive = (files, folder = 'OFLC_Wages_2026-27/') => zip({ [folder + 'ALC_Export.csv']: files.alc, [folder + 'EDC_Export.csv']: files.edc,
    [folder + 'Geography.csv']: files.geography, [folder + 'oes_soc_occs.csv']: files.occupations, [folder + 'xwalk_plus.csv']: files.crosswalk, [folder + 'readme.pdf']: 'not read' });

const PAGE = (rows) => `<html><body><table class="table"><thead><tr><th>Wage Year</th><th>Updated On</th><th>Download</th></tr></thead><tbody>${rows.map(([years, updated, href]) =>
    `<tr><td>${years}</td><td>${updated}</td><td><a href="${href}">Wage Files</a> (.zip, 12MB)</td></tr>`).join('')}</tbody></table></body></html>`;

module.exports = { release, zip, archive, PAGE, MINIMUM };
