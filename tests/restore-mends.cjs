/*
 * Restoring a backup over photos and videos that are there but damaged: a damaged one is replaced with the backup's good
 * copy, a good one never is, and what is said at the end is true. Both ways of restoring: the desktop's (the server reads
 * the file) and the browser's (the page sends it), and the words in the page.
 *   npm test -- --only restoremends             all of it
 *   AML_MENDS=judge,desktop npm test -- --only restoremends     only those steps
 * Pictures from demo/ and files made here; no real memories.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const D = require('./library-db.cjs');
const { box, zipOf, dropHere, restoreHere, pickHere, says, DESKTOP, eq } = require('./library-restore.cjs');
const { expect } = D;

const DEMO = path.join(__dirname, '..', 'demo', 'photos');
const pic = (n) => fs.readFileSync(path.join(DEMO, `${n}.jpg`));
const cut = (b, part = 0.6) => b.subarray(0, Math.floor(b.length * part));
const noise = (n, seed = 'x') => Buffer.concat(Array.from({ length: Math.ceil(n / 32) }, (_, i) => crypto.createHash('sha256').update(`${seed}${i}`).digest())).subarray(0, n);
// The same size with other bytes: as a drive that lost some of them gives it back (zeros), or with rubbish in their place.
const spoil = (b, how = 'zeros', at = 0.5, len = 6000) => {
  const c = Buffer.from(b);
  const from = Math.floor(b.length * at);
  if (how === 'zeros') c.fill(0, from, from + len);
  else noise(len, 'spoil').map((x) => (x === 255 ? 1 : x)).forEach((x, i) => (c[from + i] = x));
  return c;
};
const box4 = (type, ...parts) => {
  const body = Buffer.concat(parts);
  const h = Buffer.alloc(8);
  h.writeUInt32BE(body.length + 8, 0);
  h.write(type, 4, 'latin1');
  return Buffer.concat([h, body]);
};
const mp4 = (n, seed = 'v', free = 'made here') => Buffer.concat([box4('ftyp', Buffer.from('isom\0\0\0\0isommp42', 'latin1')), box4('free', Buffer.from(free.padEnd(64))), box4('mdat', noise(n, seed)), box4('moov', noise(300, `${seed}moov`))]);
// One with a real table of its pictures: H.264, 20 of them, each in two parts whose bytes never hold three zeros in a row.
// front: the table comes first.
const film = (seed = 'h', title = 'made here', front = false) => {
  const u32 = (...n) => Buffer.concat(n.map((x) => { const b = Buffer.alloc(4); b.writeUInt32BE(x); return b; }));
  const parts = (i) => [`${seed}${i}a`, `${seed}${i}b`].map((s, k) => noise(k ? 90000 : 700, s).map((x) => x || 1)).flatMap((x) => [u32(x.length), x]);
  const pictures = Array.from({ length: 20 }, (_, i) => Buffer.concat(parts(i)));
  const head = Buffer.concat([box4('ftyp', Buffer.from('isom\0\0\0\0isommp42', 'latin1')), box4('free', Buffer.from(title.padEnd(64)))]);
  const moov = (at) => {
    const avc1 = box4('avc1', Buffer.alloc(78), box4('avcC', Buffer.from([1, 100, 0, 30, 0xff, 0xe0, 0])));
    const table = box4('stbl', box4('stsd', u32(0, 1), avc1), box4('stsz', u32(0, 0, 20, ...pictures.map((x) => x.length))), box4('stsc', u32(0, 1, 1, 5, 1)), box4('stco', u32(0, 4, ...[0, 5, 10, 15].map((i) => at + pictures.slice(0, i).reduce((n, x) => n + x.length, 0)))));
    return box4('moov', box4('trak', box4('mdia', box4('hdlr', u32(0, 0), Buffer.from('vide'), Buffer.alloc(13)), box4('minf', table))));
  };
  const mdat = box4('mdat', ...pictures);
  return Buffer.concat(front ? [head, moov(head.length + moov(0).length + 8), mdat] : [head, mdat, moov(head.length + 8)]);
};
const webm = (n, seed = 'm', filling = 0) => {
  const el = (id, ...body) => {
    const b = Buffer.concat(body);
    const len = Buffer.alloc(8);
    len.writeBigUInt64BE(BigInt(b.length) | (1n << 56n));
    return Buffer.concat([Buffer.from(id, 'hex'), len, b]);
  };
  return Buffer.concat([el('1a45dfa3', Buffer.from('4282847765626d', 'hex')), el('18538067', el('ec', Buffer.alloc(4000, filling)), el('1f43b675', noise(n, seed)))]);
};
const gif = (seed, end = true) => Buffer.concat([Buffer.from('GIF89a\x40\0\x40\0\0\0\0', 'latin1'), Buffer.from([0x2c, 0, 0, 0, 0, 64, 0, 64, 0, 0, 8]), ...[1, 2, 3].flatMap((i) => [Buffer.from([200]), noise(200, `${seed}${i}`)]), Buffer.from(end ? [0, 0x3b] : [0])]);
const png = (seed = 'p', shade = null, parts = ['IHDR', 'IDAT', 'IEND'], data = null, laced = 0) => {
  const chunk = (type, d) => {
    const t = Buffer.concat([Buffer.from(type, 'latin1'), d]);
    const h = Buffer.alloc(4);
    h.writeUInt32BE(d.length);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(zlib.crc32(t));
    return Buffer.concat([h, t, c]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(64, 0);
  head.writeUInt32BE(64, 4);
  head.set([8, 2, 0, 0, laced], 8);
  const rows = Buffer.concat(Array.from({ length: 64 }, (_, y) => Buffer.concat([Buffer.from([0]), shade === null ? noise(192, `${seed}${y}`) : Buffer.alloc(192, shade)])));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), ...[['IHDR', head], ['IDAT', data || zlib.deflateSync(rows, { level: shade === null ? 6 : 0 })], ['IEND', Buffer.alloc(0)]].filter(([t]) => parts.includes(t)).map(([t, d]) => chunk(t, d))]);
};
const webp = (n, seed = 'w') => {
  const h = Buffer.alloc(20);
  h.write('RIFF', 0, 'latin1');
  h.writeUInt32LE(n + 12, 4);
  h.write('WEBPVP8 ', 8, 'latin1');
  h.writeUInt32LE(n, 16);
  const d = noise(n, seed);
  if (n) d.set([0x9d, 1, 0x2a], 3); // (as every such picture begins)
  return Buffer.concat([h, d]);
};
// Real ones, of one point each: of both kinds.
const DOT = ['UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA=='].map((x) => Buffer.from(x, 'base64'));
// Moving: each picture in a part of its own.
const moving = (...pictures) => {
  const part = (type, d) => {
    const n = Buffer.alloc(4);
    n.writeUInt32LE(d.length);
    return Buffer.concat([Buffer.from(type, 'latin1'), n, d]);
  };
  return part('RIFF', Buffer.concat([Buffer.from('WEBP', 'latin1'), part('VP8X', Buffer.alloc(10, 2)), part('ANIM', Buffer.alloc(6)), ...pictures.map((x) => part('ANMF', Buffer.concat([Buffer.alloc(16), x])))]));
};
// The names an import gives (public/import.js, mediaId): made from the content.
const sha = (...b) => `fb${crypto.createHash('sha256').update(Buffer.concat(b)).digest('hex').slice(0, 22)}`;
const MB = 1024 * 1024;
const named = (b, video = false) => (video ? sha(Buffer.from(`${b.length}|`), b.subarray(0, MB), b.subarray(Math.max(0, b.length - MB))) : sha(b));
// …and to a video when another one has its name already (wholeVideoId): from all of it, 4 MB at a time.
const namedWhole = (b) => {
  const parts = [Buffer.from(`${b.length}|`)];
  for (let at = 0; at < b.length; at += 4 * MB) parts.push(crypto.createHash('sha256').update(b.subarray(at, at + 4 * MB)).digest());
  return `fbv${crypto.createHash('sha256').update(Buffer.concat(parts)).digest('hex').slice(0, 22)}`;
};
// A comment written into a JPEG, as a program that edits its details does.
const noted = (b, words) => Buffer.concat([b.subarray(0, 2), Buffer.from([0xff, 0xfe, 0, words.length + 2]), Buffer.from(words, 'latin1'), b.subarray(2)]);
// …written right before the picture data.
const late = (b, words) => {
  let p = 2;
  while (b[p + 1] !== 0xda) p += 2 + b.readUInt16BE(p + 2);
  return Buffer.concat([b.subarray(0, p), noted(Buffer.alloc(4), words).subarray(2, 6 + words.length), b.subarray(p)]);
};
const looksLikeMp4 = (b) => Buffer.concat([b.subarray(0, 2), Buffer.from([0xff, 0xef]), Buffer.from('ftyp', 'latin1'), Buffer.alloc(0x6674 - 4), b.subarray(2)]);
const bmp = (shade) => {
  const b = Buffer.alloc(54 + 64 * 64 * 3, shade);
  b.fill(0, 0, 54);
  b.write('BM', 0, 'latin1');
  b.writeUInt32LE(b.length, 2);
  b.set([54, 0, 0, 0, 40, 0, 0, 0, 64, 0, 0, 0, 64, 0, 0, 0, 1, 0, 24], 10);
  return b;
};

// A packed one (RLE), 64 by 64: a row in one run or in two, and one point by point; its end mark can be left out.
const packed = (shade, bits = 8, end = true) => {
  const head = Buffer.alloc(54 + 4 * 2 ** bits);
  head.write('BM', 0, 'latin1');
  head.set([40, 0, 0, 0, 64, 0, 0, 0, 64, 0, 0, 0, 1, 0, bits, 0, bits === 8 ? 1 : 2], 14);
  const row = (y) => (y === 5 ? [0, 60, ...noise((60 * bits) / 8, `${shade}`), 4, shade] : y % 2 ? [64, shade] : [30, shade, 34, y]);
  const d = Buffer.from([...Array.from({ length: 64 }, (_, y) => [...row(y), ...(y < 63 ? [0, 0] : [])]).flat(), ...(end ? [0, 1] : [])]);
  head.writeUInt32LE(head.length + d.length, 2);
  head.writeUInt32LE(head.length, 10);
  head.writeUInt32LE(d.length, 34);
  return Buffer.concat([head, d]);
};

// The oldest kind of BMP, of one point: 30 bytes.
const dot = Buffer.from('424d1e000000000000001a0000000c000000010001000100180011223300', 'hex');

// [name, what the backup has, what is in the folder, what must be there after it, 'mended' | 'kept' | '' (nothing to say)]
function cases() {
  const [a, b, c, d] = ['bookfair', ...fs.readdirSync(DEMO).filter((n) => /\.jpg$/.test(n) && n !== 'bookfair.jpg').map((n) => n.slice(0, -4))].map(pic);
  const v = mp4(3 * MB);
  const big = mp4(9 * MB, 'big');
  const p = png();
  const w = webp(20000);
  const h = film();
  const m = webm(300000);
  const g = gif('g');
  const n = mp4(3 * MB, 'n');
  // All its rows (12352 bytes) or some, and what they are packed in ends as it shouldn't.
  const ends = (bytes, off, other = Buffer.alloc(0)) => png('p', null, undefined, Buffer.concat([zlib.deflateSync(noise(bytes)).subarray(0, -off), other]));
  const svg = (words) => Buffer.from(`\ufeff<svg xmlns="http://www.w3.org/2000/svg"><text>${words}</text></svg>`);
  // Filled up with zeros before its end mark, as some cameras do.
  const filled = (x) => Buffer.concat([x.subarray(0, x.length - 2), Buffer.alloc(300), x.subarray(x.length - 2)]);
  const odd = bmp(9);
  odd.writeUInt32LE(odd.length + 5000, 2);
  const jn = `${named(b)}.jpg`;
  const vn = `${named(v, true)}.mp4`;
  return [
    ['cutshort1.jpg', a, cut(a), a, 'mended'],
    ['cutshort1.thumb.jpg', c, cut(c, 0.3), c, 'mended'],
    ['zerotail1.jpg', a, spoil(a, 'zeros', 0.7, Math.ceil(a.length * 0.3)), a, 'mended'],
    ['zerohole1.jpg', b, spoil(b), b, 'mended'],
    ['rubbish01.jpg', b, spoil(b, 'rubbish'), b, 'mended'],
    ['allzero01.jpg', a, Buffer.alloc(a.length), a, 'mended'],
    ['empty0001.jpg', a, Buffer.alloc(0), a, 'mended'],
    ['rubbish02.png', p, spoil(p, 'rubbish', 0.5, 40), p, 'mended'],
    ['cutshort2.webp', w, cut(w), w, 'mended'],
    ['cutshort3.mp4', v, cut(v), v, 'mended'],
    ['zerohole2.mp4', h, spoil(h, 'zeros', 0.5, 70000), h, 'mended'],
    ['zerohole3.mp4', film('f', 'x', true), spoil(film('f', 'x', true), 'zeros', 0.3, 4096), film('f', 'x', true), 'mended'],
    [`${named(w)}.webp`, w, spoil(w, 'zeros', 0.5, 4096), w, 'mended'],
    ['bigvideo1.mp4', big, cut(big), big, 'mended'],
    [jn, b, spoil(b, 'rubbish', 0.4, 900), b, 'mended'],
    [vn, v, spoil(v, 'rubbish', 0.9, 900), v, 'mended'],
    // Named from all of it: the one that fits its name is the good one, wherever the other is damaged.
    [`${namedWhole(big)}.mp4`, big, spoil(big, 'rubbish', 0.5, 900), big, 'mended'],
    [`${namedWhole(v)}.mp4`, spoil(v, 'rubbish', 0.5, 900), v, v, ''],
    [`${namedWhole(big)}x2.mp4`, big, spoil(big, 'rubbish', 0.5, 900), big, 'mended'],
    ['missing01.jpg', d, null, d, ''],
    ['untouched.jpg', a, a, a, ''],
    ['untouched.mp4', v, v, v, ''],
    // Changed on purpose since the backup: whole, and another file. Kept, and said.
    ['edited001.jpg', a, noted(a, 'My words'), noted(a, 'My words'), 'kept'],
    ['edited002.jpg', a, c, c, 'kept'],
    [`${named(c)}.jpg`, c, noted(c, 'Mine too'), noted(c, 'Mine too'), 'kept'],
    ['edited003.png', p, png('other'), png('other'), 'kept'],
    ['edited004.mp4', v, mp4(3 * MB, 'v', 'a new title'), mp4(3 * MB, 'v', 'a new title'), 'kept'],
    // Damaged, or not? Nothing tells: a video with other bytes in its middle, whichever of the two has them.
    ['whoknows1.mp4', v, spoil(v, 'rubbish', 0.5, 900), spoil(v, 'rubbish', 0.5, 900), 'kept'],
    // Edits that look like damage: a word beside the picture data, black where it was white, something taken off its end.
    [`${named(noted(a, 'old'))}.jpg`, noted(a, 'old'), noted(a, 'new'), noted(a, 'new'), 'kept'],
    [`${named(late(b, 'old'))}.jpg`, late(b, 'old'), late(b, 'new'), late(b, 'new'), 'kept'],
    [`${named(bmp(255))}.bmp`, bmp(255), bmp(0), bmp(0), 'kept'],
    ['edited006.png', png('white', 255), png('black', 0), png('black', 0), 'kept'],
    ['edited007.bmp', Buffer.concat([bmp(9), Buffer.alloc(900, 7)]), bmp(9), bmp(9), 'kept'],
    ['edited008.jpg', a, looksLikeMp4(a), looksLikeMp4(a), 'kept'],
    ['edited009.mp4', v, Buffer.concat([box4('free', Buffer.alloc(8)), v]), Buffer.concat([box4('free', Buffer.alloc(8)), v]), 'kept'],
    ['edited010.jpg', a, Buffer.concat([Buffer.from('II*\0', 'latin1'), noise(5000)]), Buffer.concat([Buffer.from('II*\0', 'latin1'), noise(5000)]), 'kept'],
    // Zeros that can be meant: silence, padding, flat colour; or other bytes changed too.
    ['silence01.mp4', v, spoil(v, 'zeros', 0.5, 70000), spoil(v, 'zeros', 0.5, 70000), 'kept'],
    ['edited011.mp4', h, spoil(film('h', 'a new title'), 'zeros', 0.5, 70000), spoil(film('h', 'a new title'), 'zeros', 0.5, 70000), 'kept'],
    ['padding01.webm', webm(300000, 'm', 7), m, m, 'kept'],
    ['zerohole4.webp', w, spoil(w, 'zeros', 0.5, 4096), spoil(w, 'zeros', 0.5, 4096), 'kept'],
    // Whole, though it doesn't look like what its name says, or is written a little oddly.
    ['edited012.png', p, svg('mine'), svg('mine'), 'kept'],
    ['edited013.gif', g, gif('other', false), gif('other', false), 'kept'],
    ['edited014.bmp', bmp(3), odd, odd, 'kept'],
    ['edited015.jpg', a, filled(c), filled(c), 'kept'],
    ['edited016.mp4', v, Buffer.concat([v, Buffer.from('tagged by another program')]), Buffer.concat([v, Buffer.from('tagged by another program')]), 'kept'],
    [`${named(n, true)}.mp4`, n, spoil(spoil(n, 'rubbish', 0.99, 900), 'rubbish', 0.5, 900), spoil(spoil(n, 'rubbish', 0.99, 900), 'rubbish', 0.5, 900), 'kept'],
    // The backup's copy has no picture in it, or is of a kind not known here: it takes the place of nothing.
    ['nomedia01.mp4', film('q', 'x', true).subarray(0, film('q', 'x', true).indexOf('mdat') - 4), cut(film('q', 'x', true)), cut(film('q', 'x', true)), 'kept'],
    ['nomedia02.png', png('p', null, ['IHDR', 'IEND']), cut(p), cut(p), 'kept'],
    ['nomedia03.png', svg('x'), cut(p), cut(p), 'kept'],
    ['nomedia04.webp', Buffer.concat([Buffer.from('RIFF\x0c\0\0\0WEBPVP8 \xe8\x03\0\0', 'latin1')]), cut(w), cut(w), 'kept'],
    ['nomedia05.webp', webp(0), cut(w), cut(w), 'kept'],
    ['nomedia06.webp', moving(Buffer.alloc(0)), cut(w), cut(w), 'kept'],
    ['nomedia07.png', png('p', null, undefined, Buffer.alloc(0)), cut(p), cut(p), 'kept'],
    ['nomedia08.png', png('p', null, undefined, zlib.deflateSync(Buffer.alloc(0))), cut(p), cut(p), 'kept'],
    ['nomedia09.png', png('p', null, undefined, noise(500)), cut(p), cut(p), 'kept'],
    ['nomedia10.gif', Buffer.concat([g.subarray(0, 24), Buffer.from([0, 0x3b])]), cut(g), cut(g), 'kept'],
    ['nomedia11.png', png('p', null, undefined, zlib.deflateSync(Buffer.from([0]))), cut(p), cut(p), 'kept'],
    ['nomedia12.png', png('p', null, undefined, zlib.deflateSync(noise(12407)), 1), cut(p), cut(p), 'kept'],
    ['nomedia14.png', ends(193, 4), cut(p), cut(p), 'kept'], // (one row, and no end)
    ['nomedia15.png', ends(12351, 4), cut(p), cut(p), 'kept'],
    ['nomedia16.png', ends(12351, 4), Buffer.alloc(0), ends(12351, 4), ''], // (better than nothing, but nothing was made good)
    ['nomedia17.png', ends(193, 4, Buffer.alloc(4)), cut(p), cut(p), 'kept'],
    ['cutshortb.png', ends(12352, 4), cut(p), ends(12352, 4), 'mended'],
    ['cutshortc.png', ends(12352, 4, Buffer.alloc(4)), cut(p), ends(12352, 4, Buffer.alloc(4)), 'mended'],
    ['cutshort8.png', png('p', null, undefined, zlib.deflateSync(noise(12408)), 1), cut(p), png('p', null, undefined, zlib.deflateSync(noise(12408)), 1), 'mended'], // (interlaced: seven small pictures)
    ['cutshort9.bmp', packed(3), cut(packed(3), 0.95), packed(3), 'mended'],
    ['cutshorta.bmp', packed(3, 4, false), cut(packed(3, 4, false), 0.8), packed(3, 4, false), 'mended'],
    ['nomedia13.bmp', cut(packed(3), 0.95), cut(packed(3), 0.9), cut(packed(3), 0.9), 'kept'],
    ['edited021.bmp', packed(3), packed(9, 8, false), packed(9, 8, false), 'kept'],
    // Small, old or rare, and whole.
    ['edited017.bmp', bmp(3), dot, dot, 'kept'],
    ['edited018.webp', w, DOT[0], DOT[0], 'kept'],
    ['edited019.webp', w, DOT[1], DOT[1], 'kept'],
    ['edited020.webp', w, moving(DOT[0].subarray(12)), moving(DOT[0].subarray(12)), 'kept'],
    ['cutshort5.webp', DOT[1], cut(DOT[1]), DOT[1], 'mended'],
    ['cutshort6.webp', moving(DOT[1].subarray(12)), cut(DOT[1]), moving(DOT[1].subarray(12)), 'mended'],
    ['cutshort7.bmp', dot, dot.subarray(0, 27), dot, 'mended'],
    ['bothcut01.jpg', cut(a, 0.6), cut(a, 0.4), cut(a, 0.4), 'kept'],
    ['noend0001.jpg', a, a.subarray(0, a.length - 2), a, 'mended'],
    // The backup's own copy is the damaged one.
    ['worse0001.jpg', cut(a), a, a, ''],
    ['worse0002.jpg', spoil(b), b, b, ''],
    ['worse0003.mp4', spoil(h, 'zeros', 0.5, 70000), h, h, ''],
    [`${named(d)}.jpg`, spoil(d, 'rubbish', 0.6, 900), d, d, ''],
    ['bothbad01.jpg', cut(a, 0.5), spoil(cut(a, 0.4), 'rubbish', 0.5, 900), spoil(cut(a, 0.4), 'rubbish', 0.5, 900), 'kept'],
    // A small picture made again isn't the backup's, and nobody needs to hear of it.
    ['madeagain.thumb.jpg', c, d, d, ''],
  ];
}
const count = (list, how) => list.filter((x) => x[4] === how).length;
const lay = (o, list) => {
  for (const [name, , here] of list) {
    fs.rmSync(o.at(`photos/${name}`), { force: true });
    if (here) fs.writeFileSync(o.at(`photos/${name}`), here);
  }
};
const backup = (o, list) => zipOf([['allmylife.json', D.zipFile(o.zip, 'allmylife.json')], ['library.db', o.lib], ...list.map(([n, bytes]) => [`photos/${n}`, bytes])]);
const wrong = (o, list) => list.filter(([n, , , after]) => !o.has(`photos/${n}`) || !fs.readFileSync(o.at(`photos/${n}`)).equals(after)).map((x) => x[0]);
const left = (o) => fs.readdirSync(o.at('photos')).filter((n) => /\.tmp$/.test(n));
// The bytes of one file in a backup spoiled, its checksum as it was: a backup on a bad drive.
function rot(zip, name) {
  const z = Buffer.from(zip);
  const at = z.indexOf(Buffer.from(`photos/${name}`)) + `photos/${name}`.length;
  z.fill(0, at + 1000, at + 1400);
  return z;
}
async function media(o, bytes) {
  const file = path.join(o.files, 'b.zip');
  fs.writeFileSync(file, bytes);
  const { token } = await D.testOp(o.s.port, 'backup', { file });
  const r = await o.req('POST', `/api/restore/${token}/media`);
  eq(r.status, 200, 'the photos');
  return JSON.parse(r.body.trim().split('\n').pop());
}
// (The two photos of box's library aren't in these backups, nor here.)
const words = (list, files, failed = 0) => {
  const [m, k] = [count(list, 'mended'), count(list, 'kept')];
  return new RegExp(`^Backup restored${failed ? `, but ${failed} files? couldn’t be put back` : files}\\. 2 photos are missing: they aren’t in the backup or in your memories folder${m ? `\\. ${m} damaged files? (was|were) replaced` : ''}${k ? `\\. ${k} files? here (is|are) different from the backup’s,? and (was|were) left as (it is|they are)` : ''}(\\s*(Undo restore|OK))?$`);
};

const STEPS = {
  // The desktop's way.
  async desktop(o) {
    const list = cases();
    lay(o, list);
    const end = await media(o, backup(o, list));
    eq(wrong(o, list), [], 'files that aren’t what they must be');
    eq([end.end, end.done, end.failed, end.mended.sort(), end.kept], [true, list.length, 0, list.filter((x) => x[4] === 'mended').map((x) => x[0]).sort(), count(list, 'kept')], 'what it says');
    // Once more: now there is nothing to replace.
    const again = await media(o, backup(o, list));
    eq([again.failed, again.mended, again.kept, wrong(o, list), left(o)], [0, [], count(list, 'kept'), [], []], 'the same once more');
  },
  // What can't be done counts as failed, and the old file stays.
  async stopped(o) {
    const list = cases().slice(0, 1);
    const [[name, good, bad]] = list;
    const same = (b) => fs.readFileSync(o.at(`photos/${name}`)).equals(b);
    lay(o, list);
    eq([(await media(o, rot(backup(o, list), name))).failed, same(bad), left(o)], [1, true, []], 'a backup whose own copy is damaged');
    o.fail(`full-${name}`);
    const full = await media(o, backup(o, list));
    eq([full.error, full.failed, full.mended, same(bad), left(o)], ['The disk is full', 1, [], true, []], 'a full drive');
    o.fail();
    for (const share of ['Read', 'None']) {
      const free = await o.hold(`photos/${name}`, share);
      const r = await media(o, backup(o, list));
      await free();
      eq([r.end, r.failed, r.mended, same(bad), left(o)], [true, 1, [], true, []], `held by another program (${share})`);
    }
    // Replaced by the person at that moment, by a good copy of the same size and date: that one stays.
    const old = fs.statSync(o.at(`photos/${name}`));
    const theirs = Buffer.from(bad.map((x) => x ^ 1));
    for (const how of ['replaced', 'gone', 'gone for a moment']) {
      o.fail('wait-mend');
      const on = media(o, backup(o, list));
      await o.reached('mend');
      fs.rmSync(o.at(`photos/${name}`));
      const put = () => (fs.writeFileSync(o.at(`photos/${name}`), theirs), fs.utimesSync(o.at(`photos/${name}`), old.atimeMs / 1000, old.mtimeMs / 1000));
      if (how === 'replaced') put();
      o.fail();
      if (how === 'gone for a moment') setTimeout(put, 300);
      const r = await on;
      eq([r.failed, r.mended.length, r.kept, same(how === 'gone' ? good : theirs), left(o)], [0, how === 'gone' ? 1 : 0, how === 'gone' ? 0 : 1, true, []], `${how} meanwhile`);
      lay(o, list);
      fs.utimesSync(o.at(`photos/${name}`), old.atimeMs / 1000, old.mtimeMs / 1000);
    }
    // Stopped while it is being replaced: the old file is still there, whole as it was.
    o.fail('wait-mend');
    fs.writeFileSync(path.join(o.files, 'b.zip'), backup(o, list));
    const { token } = await D.testOp(o.s.port, 'backup', { file: path.join(o.files, 'b.zip') });
    o.req('POST', `/api/restore/${token}/media`).catch(() => {});
    await o.reached('mend');
    eq(same(bad), true, 'before the swap');
    o.s.child.kill('SIGKILL');
    await o.s.dead;
    o.servers.splice(0);
    eq(same(bad), true, 'killed before the swap');
    o.fail();
    const ago = new Date(Date.now() - 2 * 3600 * 1000);
    eq(left(o).length, 1, 'what the kill left');
    fs.utimesSync(o.at(`photos/${left(o)[0]}`), ago, ago);
    fs.writeFileSync(o.at('photos/holiday.tmp'), 'not one of ours');
    await o.start();
    await D.waitFor(() => left(o).length === 1, 'the next start didn’t clear up what the kill left');
    eq(left(o), ['holiday.tmp'], 'cleared up at the next start');
    fs.rmSync(o.at('photos/holiday.tmp'));
    eq([(await media(o, backup(o, list))).mended, same(good)], [[name], true], 'the next restore');
  },
  // The browser's way, and what each says in the page; the picture shown is the new one.
  async browser(o) {
    const list = cases().filter(([n]) => n !== 'bigvideo1.mp4');
    const zip = backup(o, list);
    await o.page(o.s, async (b) => {
      const shown = (n) => b.ev(`new Promise((r) => { const i = new Image(); i.onload = () => r([i.naturalWidth, i.naturalHeight]); i.onerror = () => r(null); i.src = 'photos/${n}'; })`);
      lay(o, list);
      eq(await shown('allzero01.jpg'), null, 'the damaged picture');
      await restoreHere(b, zip);
      await says(b, words(list, ' with \\d+ photos and \\d+ videos'));
      if (process.env.AML_SHOTS) await new Promise((r) => setTimeout(r, 600)), await b.shot(path.join(process.env.AML_SHOTS, 'restore-mends.png'));
      eq([wrong(o, list), left(o)], [[], []], 'files that aren’t what they must be');
      expect(await shown('allzero01.jpg'), 'the page still has the damaged picture');
      // A name twice in it: the first one counts, once.
      const twice = list.slice(0, 1);
      lay(o, twice);
      await restoreHere(b, backup(o, [...twice, [`more/photos/${twice[0][0]}`, pic('lisbontram')]]));
      await says(b, words(twice, ' with 1 photo'));
      eq(wrong(o, twice), [], 'a name twice');
      // Its library can't be read: nothing is restored, and what was made good is still said.
      lay(o, twice);
      await restoreHere(b, zipOf([['allmylife.json', D.zipFile(o.zip, 'allmylife.json')], ['library.db', 'not a library'], [`photos/${twice[0][0]}`, twice[0][1]]]));
      await says(b, /^That file couldn’t be restored: .*\. But 1 damaged file was replaced$/);
      // One letter wrong in its timeline, or in its library: neither is read.
      for (const [name, word] of [['allmylife.json', '"title"'], ['library.db', 'In the backup']]) {
        const bad = Buffer.from(zipOf(['allmylife.json', 'library.db'].map((n) => [n, D.zipFile(o.zip, n)])));
        const from = bad.indexOf(word, bad.indexOf(name) + name.length);
        expect(from > 0, `no ${word} in ${name}`);
        bad[from + word.length - 2] ^= 1;
        const was = o.saved().updatedAt;
        await (name === 'library.db' ? restoreHere : dropHere)(b, bad);
        await says(b, /^That file couldn’t be restored: the zip file is damaged/, name);
        eq(o.saved().updatedAt, was, `the timeline after a damaged ${name}`);
      }
      // A backup with a damaged copy, over a missing file and over a damaged one: neither is put back.
      const two = list.slice(0, 1).concat([['missing01.jpg', pic('bookfair'), null, null, '']]);
      lay(o, two);
      await restoreHere(b, rot(rot(backup(o, two), 'cutshort1.jpg'), 'missing01.jpg'));
      await says(b, words([], '', 2));
      eq([fs.readFileSync(o.at('photos/cutshort1.jpg')).equals(two[0][2]), o.has('photos/missing01.jpg')], [true, false], 'a damaged backup');
    });
  },
  async page(o) {
    const list = cases();
    const zip = path.join(o.files, 'AllMyLife backup 2026-12-20.zip');
    lay(o, list);
    await o.page(o.s, async (b) => {
      await b.cdp('Page.addScriptToEvaluateOnNewDocument', { source: DESKTOP(zip) });
      await b.reload();
      await b.waitFor('window.__allmylifeUndo && __allmylifeUndo.lib.state().loaded', 20000);
      await pickHere(b, zip, backup(o, list));
      await b.click('#modal [data-yes]');
      await says(b, words(list, ' with \\d+ photos and \\d+ videos'));
      eq(wrong(o, list), [], 'files that aren’t what they must be');
    });
  },
};
async function check() {
  const only = process.env.AML_MENDS ? process.env.AML_MENDS.split(',') : Object.keys(STEPS);
  expect(only.length && only.every((n) => STEPS[n]), `no such step; there are: ${Object.keys(STEPS).join(', ')}`);
  const bad = [];
  for (const n of only) {
    const o = await box(`mends-${n}`);
    try {
      await STEPS[n](o);
    } catch (err) {
      bad.push(`${n}: ${err.message}`);
    } finally {
      await o.end().catch((err) => bad.push(`${n}, at its end: ${err.message}`));
    }
  }
  expect(!bad.length, bad.join('\n      '));
}
module.exports = { check, cases };
