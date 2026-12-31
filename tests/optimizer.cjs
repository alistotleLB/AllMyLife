/*
 * The photo optimizer (lib/optimizer.cjs): one JPEG in, one AVIF out, or why it stays as it is.
 *   npm test -- --only optimizer
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { expect } = require('./library-db.cjs');
const A = require('../tools/make-photo-archive.cjs');
const { real, block, p3 } = require('../tools/make-real-photos.cjs');
const O = require('../lib/optimizer.cjs');
const M = require('../public/mediameta.js');

const eq = (a, b, what) => expect(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)} instead of ${JSON.stringify(b)}`);
const u32 = (...n) => { const b = Buffer.alloc(4 * n.length); n.forEach((x, i) => b.writeUInt32BE(x, 4 * i)); return b; };
// The block that lists a JPEG's other pictures; each [kind, size, offset from its TIFF start].
const mpf = (list) => {
  const e = Buffer.concat([[0x030000, 0, 0], ...list].map(([k, s, o]) => Buffer.concat([u32(k, s, o), Buffer.alloc(4)])));
  return block(0xe2, 'MPF\0', Buffer.from('4d4d002a00000008', 'hex'), Buffer.from([0, 1]), Buffer.from([0xb0, 2, 0, 7]), u32(e.length, 26), u32(0), e);
};

async function check() {
  // The tools are the ones that were checked in, and the licence of every part is beside them.
  const dir = path.join(__dirname, '..', 'vendor', 'avif');
  const list = JSON.parse(fs.readFileSync(path.join(dir, 'files.json'), 'utf8')).files;
  eq(fs.readdirSync(dir).filter((f) => /\.(exe|dll)$/.test(f)).sort(), Object.keys(list).sort(), 'the tools in vendor/avif');
  for (const [f, print] of Object.entries(list)) expect(crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, f))).digest('hex') === print, `${f} is not the file that was checked in`);
  const readme = fs.readFileSync(path.join(dir, 'README.md'), 'utf8');
  for (const f of Object.keys(list)) expect(readme.includes(`\`${f}\``), `${f} is not in the list of licences`);
  for (const [, l] of readme.matchAll(/`(licenses\/[^`]+)`/g)) expect(fs.statSync(path.join(dir, l)).size > 500, `${l} is missing`);

  const o = O.createOptimizer();
  expect(await o.ready(), 'the tools do not run');
  expect(!(await O.createOptimizer({ bin: path.join(dir, 'nothing') }).ready()), 'missing tools count as working');

  // A phone's photo: turned, wide colours, a place, a caption, a comment and a note after its end. All of it stays.
  const exif = A.tiff({ ifd0: [[0x010f, 2, 'Made-up'], [0x0110, 2, 'Phone 1'], [0x0112, 3, 6]], exif: [[0x9003, 2, '2019:05:12 14:03:22'], [0x927c, 7, 'maker '.repeat(700)]], gps: A.gps(38.7223, -9.1393, 12, 90) });
  const xmpText = A.xmp({ 'xmp:Rating': '5' });
  const iptc = A.jpeg({ iptcText: 'By the river' });
  const app13 = iptc.subarray(iptc.indexOf(Buffer.from([0xff, 0xed])));
  const caption = app13.subarray(0, 2 + app13.readUInt16BE(2));
  const src = real({ exif, xmpText, p3: true, blocks: [caption, block(0xfe, 'a comment')], tail: Buffer.from('a note of the phone') });
  const r = await o.photo(src);
  expect(r.bytes, `a good photo was kept as it is: ${r.keep}`);
  expect(r.bytes.length < src.length * 0.6, `it only went from ${src.length} to ${r.bytes.length} bytes`);
  const [a, b] = [await M.read(src), await M.read(r.bytes)];
  eq([b.kind, b.format, b.width, b.height, b.orientation], ['photo', 'avif', 1200, 800, 6], 'what the result says it is');
  for (const k of ['exif', 'xmp', 'iptc', 'make', 'model', 'lat', 'lon', 'alt', 'direction']) {
    expect(a[k] != null, `the made-up photo has no ${k}`);
    eq(b[k], a[k], `its ${k}`);
  }
  eq(M.taken(b), M.taken(a), 'the date it was taken');
  expect(r.bytes.includes(exif) && r.bytes.includes('a comment') && r.bytes.includes('a note of the phone'), 'a tag was not carried over byte for byte');
  const first = await M.read(r.bytes.subarray(0, M.HEAD), { size: r.bytes.length });
  eq([first.exif, first.xmp, first.orientation], [b.exif, b.xmp, 6], 'its tags, from the first part of the file');
  eq((await o.photo(src)).bytes.equals(r.bytes), true, 'the same photo gives the same bytes');
  // A JPEG for other programs: turned the right way up.
  const back = O.jpegParts(await o.toJpeg(r.bytes));
  eq([back.no, back.w, back.h], [undefined, 800, 1200], 'the JPEG made of it');
  const c = await M.read(await o.toJpeg(r.bytes));
  eq([c.format, c.orientation || 1, c.make, c.lat, c.iptc, M.taken(c).taken], ['jpeg', 1, a.make, a.lat, a.iptc, M.taken(a).taken], 'the tags of that JPEG');
  const only = await o.photo(real({ xmpText: A.xmp({ 'tiff:Orientation': '6', 'xmp:Rating': '4' }), seed: 9 }));
  expect(only.bytes, `a photo with only XMP was kept as it is: ${only.keep}`);
  const said = (await M.read(await o.toJpeg(only.bytes))).xmp || '';
  expect(/Rating/.test(said) && /Orientation(="|>)6/.test(said), `XMP that turned nothing is now ${said.slice(0, 200)}`);
  // Turned by its EXIF tags: turned in the JPEG, so its XMP doesn't turn it again. Its dots per inch and its end come along.
  const both = real({ turn: 6, xmpText: A.xmp({ 'tiff:Orientation': '6', 'xmp:Rating': '4' }), seed: 9, dpi: 300, tail: Buffer.from('a note') });
  const print = await o.toJpeg((await o.photo(both)).bytes);
  const xmpNow = (await M.read(print)).xmp || '';
  expect(/Rating/.test(xmpNow) && !/Orientation(="|>)6/.test(xmpNow), `the XMP of the turned JPEG is ${xmpNow.slice(0, 200)}`);
  eq([print.toString('latin1', 6, 10), print[13], print.readUInt16BE(14), print.toString('latin1', print.length - 8), O.jpegParts(print).no], ['JFIF', 1, 300, '\xff\xd9a note', undefined], 'the dots per inch and the note of the JPEG');
  // A tool that hangs is stopped, and nothing is said of the photo.
  eq(await O.createOptimizer({ limit: 1 }).photo(src).then((x) => x.keep || 'made', (err) => err.code), 'slow', 'a tool that takes too long');

  // With tags that say nothing of the way up.
  const plain = await o.photo(real({ exif: A.tiff({ ifd0: [[0x010f, 2, 'Made-up']] }), seed: 2 }));
  eq([plain.keep, plain.bytes && (await M.read(plain.bytes)).width], [undefined, 1200], 'a photo with few tags');
  // Every way up, grey, and a tiny strip.
  for (let turn = 1; turn <= 8; turn++) {
    const t = await o.photo(real({ w: 640, h: 400, turn }));
    expect(t.bytes, `orientation ${turn} was kept as it is: ${t.keep}`);
    eq((await M.read(t.bytes)).orientation || 1, turn, 'the way up');
  }
  expect((await o.photo(real({ grey: true, w: 900, h: 700 }))).bytes, 'a grey photo was kept as it is');
  expect((await o.photo(real({ w: 1400, h: 33 }))).bytes, 'a very wide photo was kept as it is');

  // What stays an exact copy.
  const good = real();
  const kept = async (b2, why, what) => eq((await o.photo(b2)).keep, why, what);
  await kept(good.subarray(0, good.length >> 1), 'damaged', 'a photo cut short');
  const hurt = Buffer.from(good);
  hurt.fill(0x5a, good.length >> 1, (good.length >> 1) + 400);
  await kept(hurt, 'damaged', 'a photo with a damaged part');
  await kept(Buffer.concat([good.subarray(0, good.length - 400), good.subarray(good.length - 2)]), 'damaged', 'a photo whose last lines are missing');
  await kept(A.jpeg(), 'damaged', 'a JPEG with no picture in it');
  await kept(Buffer.alloc(0), 'not a JPEG', 'an empty file');
  await kept(A.png(), 'not a JPEG', 'a PNG');
  await kept(A.webp(), 'not a JPEG', 'a WebP');
  await kept(real({ w: 48, h: 32, quality: 10 }), 'small already', 'a photo that is small already');
  const cmyk = Buffer.from(good);
  cmyk[good.indexOf(Buffer.from([0xff, 0xc0])) + 9] = 4;
  await kept(cmyk, 'print colours', 'a photo in print colours');
  await kept(real({ xmpText: A.xmp({ 'hdrgm:Version': '1.0' }) }), 'more than one picture', 'an HDR photo');
  await kept(real({ xmpText: A.xmp({ 'GCamera:MotionPhoto': '1' }) }), 'more than one picture', 'a motion photo');
  await kept(real({ blocks: [block(0xe2, 'urn:iso:std:iso:ts:21496:-1\0', Buffer.alloc(8))] }), 'more than one picture', 'an HDR photo of the newer kind');
  await kept(real({ tail: Buffer.alloc(200000, 7) }), 'more than one picture', 'a photo with something big after its end');
  await kept(real({ blocks: [mpf([[0, 5000, 100]])], tail: Buffer.alloc(5000, 7) }), 'more than one picture', 'a file of two pictures');
  await kept(real({ blocks: [block(0xe2, 'ICC_PROFILE\0\x01\x01', Buffer.from('not a profile'))] }), 'damaged', 'a photo with a broken colour profile');
  // The checks themselves notice what they are for: a changed corner, another colour, another size, half a file.
  const img = (f) => { const planes = [[200, 200], [100, 100], [100, 100]].map(([w, h]) => ({ w, h, d: Buffer.alloc(w * h, 100) })); f(planes.map((p) => p.d)); return { w: 200, h: 200, planes }; };
  const same = img(() => {});
  eq([O.differs(same, img(([y]) => y.forEach((_x, i) => (y[i] += i % 7)))), O.differs(same, null)], ['', 'the result does not open'], 'the same picture with noise, and none');
  expect(O.differs(same, img(([y]) => { for (let r = 0; r < 32; r++) y.fill(140, r * 200, r * 200 + 32); })), 'a changed corner was not noticed');
  expect(O.differs(same, img(([, u]) => { for (let r = 0; r < 32; r++) u.fill(140, r * 100, r * 100 + 32); })), 'a corner of another colour was not noticed');
  // One block, half of it much darker and half much lighter: on the whole as before, and still not the picture. In the
  // light and in a colour, and also beside a lot that is as it was.
  const halves = (by, w, off = 0) => (d) => { for (let r = 0; r < 32; r++) for (let c = 0; c < 32; c++) d[(r + off) * w + c + off] += r < 16 ? by : -by; };
  for (const off of [8, 16, 150]) expect(O.differs(same, img(([y]) => halves(40, 200, off)(y))), `a spoiled block at ${off} was not noticed`);
  expect(O.differs(same, img(([y]) => halves(40, 200)(y))) && O.differs(same, img(([, u]) => halves(40, 100)(u))), 'one spoiled block was not noticed');
  // And photo() asks: what it is told there is what it does; the pictures are the made one and the original's.
  const seen = [];
  const told = O.createOptimizer({ compare: (x, y) => (seen.push(x, y), O.differs(x, { ...y, planes: y.planes.map((p, n) => (n ? p : { ...p, d: Buffer.from(p.d.map((v, i) => (i % p.w < 32 && i < p.w * 32 ? 255 - v : v))) })) })) });
  eq([(await told.photo(real({ seed: 3 }))).keep, seen.length, seen.every((x) => x && x.planes.length === 3)], ['the result looks different', 2, true], 'a photo whose result has a spoiled block');
  expect(O.differs(same, { ...same, w: 100, h: 400 }) && O.differs(same, { ...same, planes: same.planes.slice(0, 1) }), 'another size was not noticed');
  const y4 = (c, n) => Buffer.concat([Buffer.from(`YUV4MPEG2 W3 H3 F25:1 Ip A0:0 ${c} XYSCSS=420JPEG\nFRAME\n`), Buffer.alloc(n)]);
  eq([y4('C420jpeg', 17), y4('Cmono', 9), y4('C420jpeg', 16), y4('C444', 27), Buffer.alloc(0)].map((x) => (O.y4m(x) || { planes: [] }).planes.length), [3, 1, 0, 0, 0], 'the pixels of the tool');
  // The camera's own small copy after the picture isn't a second picture.
  const small = Buffer.alloc(120000, 9);
  const start = good.length + mpf([[0x010002, 1, 1]]).length;
  const cam = real({ blocks: [mpf([[0x010002, small.length, start - (2 + 18 + 8)]])], tail: small });
  expect((await o.photo(cam)).bytes, `a photo with the camera's small copy in it was kept: ${(await o.photo(cam)).keep}`);

  // Stopped in the middle: at once, and nothing of it goes on.
  // The gentler setting below 3 megapixels, by the photo's own pixels, whichever way up; the estimate follows it.
  for (const [w, h, turn, quality] of [[2000, 1499, 0, 60], [1499, 2000, 6, 60], [2000, 1500, 0, 50], [2000, 1501, 0, 50]]) {
    const r = await o.photo(real({ w, h, turn, seed: 4 }));
    eq([r.keep, r.how], [undefined, { quality, speed: 6 }], `${w} x ${h}`);
  }
  const [below, at] = [O.estimate({ size: 9e5, w: 2000, h: 1499 }), O.estimate({ size: 9e5, w: 2000, h: 1500 })];
  expect(below > at * 1.2 && below < at * 2, `the estimates on either side of 3 megapixels: ${below}, ${at}`);

  const ac = new AbortController();
  const big = real({ w: 4000, h: 3000, seed: 3 });
  const from = Date.now();
  setTimeout(() => ac.abort(), 150);
  const jobs = await Promise.allSettled(Array.from({ length: 10 }, () => o.photo(big, { signal: ac.signal })));
  expect(jobs.every((j) => j.status === 'rejected' && j.reason.name === 'AbortError') && Date.now() - from < 2000, `stopping took ${Date.now() - from} ms`);
  expect((await o.photo(real({ w: 640, h: 400 }))).bytes, 'nothing works any more after a stop');

  const guess = O.estimate({ size: src.length, w: 1200, h: 800 });
  expect(guess > r.bytes.length / 3 && guess < r.bytes.length * 3, `the estimate says ${guess}, it took ${r.bytes.length}`);
}

module.exports = { check };
