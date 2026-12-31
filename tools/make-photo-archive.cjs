#!/usr/bin/env node
/*
 * A made-up photo archive for the photo-library checks (npm test -- --only meta).
 *
 *   node tools/make-photo-archive.cjs <empty folder>
 *
 * Writes small files built byte by byte (no real photos, nothing personal): dated, undated, GPS, an edited
 * date (EXIF DateTime differs), a scan with only "digitized", offset and subseconds, a date only in the
 * file name, XMP dates, HEIC, CR2 and DNG headers, MP4 with and without Apple's date, a 1904 and a 1970
 * zero date, a video whose `moov` is at its end, MOV (H.264 and MJPEG), AVI, sidecars, system files, a
 * damaged and an empty file, a path over 260 characters, and a junction to a folder outside the archive.
 * make(dir) returns { root, outside, files: { <relative path>: what the reader and the rules should say } }.
 * The pixel data is never real: the reader only reads the files' headers.
 */
'use strict';
const fs = require('fs');
const path = require('path');

// ── TIFF / EXIF ──────────────────────────────────────────────────────────
// spec: { ifd0: [[tag, type, value]], exif: [...], gps: [...], interop: [...] }; pointers are added.
function tiff(spec, { le = true, extra = Buffer.alloc(0), magic = 42, sig = null } = {}) {
  const groups = ['ifd0', 'exif', 'interop', 'gps'].filter((g) => g === 'ifd0' || (spec[g] && spec[g].length));
  const list = {};
  for (const g of groups) list[g] = [...(spec[g] || [])];
  if (list.exif) list.ifd0.push([0x8769, 4, 'exif']);
  if (list.gps) list.ifd0.push([0x8825, 4, 'gps']);
  if (list.interop) list.exif.push([0xa005, 4, 'interop']);
  for (const g of groups) list[g].sort((a, b) => a[0] - b[0]);
  const at = {};
  let off = 8 + extra.length;
  for (const g of groups) {
    at[g] = off;
    off += 2 + 12 * list[g].length + 4;
  }
  const w16 = (n) => { const b = Buffer.alloc(2); le ? b.writeUInt16LE(n) : b.writeUInt16BE(n); return b; };
  const w32 = (n) => { const b = Buffer.alloc(4); le ? b.writeUInt32LE(n >>> 0) : b.writeUInt32BE(n >>> 0); return b; };
  const enc = (type, v) => {
    const arr = (x) => (Array.isArray(x) ? x : [x]);
    if (type === 2) return { bytes: Buffer.concat([Buffer.from(String(v), 'utf8'), Buffer.from([0])]), count: Buffer.byteLength(String(v)) + 1 };
    if (type === 1 || type === 7) { const b = Buffer.from(typeof v === 'string' ? Buffer.from(v, 'latin1') : v); return { bytes: b, count: b.length }; }
    if (type === 3) { const a = arr(v); return { bytes: Buffer.concat(a.map(w16)), count: a.length }; }
    if (type === 4) { const a = arr(v).map((x) => (typeof x === 'string' ? at[x] : x)); return { bytes: Buffer.concat(a.map(w32)), count: a.length }; }
    if (type === 5 || type === 10) { const a = Array.isArray(v[0]) ? v : [v]; return { bytes: Buffer.concat(a.flatMap(([n, d]) => [w32(n), w32(d)])), count: a.length }; }
    throw new Error(`type ${type}`);
  };
  const ifds = [];
  const data = [];
  for (const g of groups) {
    const parts = [w16(list[g].length)];
    for (const [tag, type, v] of list[g]) {
      const { bytes, count } = enc(type, v);
      let field;
      if (bytes.length <= 4) field = Buffer.concat([bytes, Buffer.alloc(4 - bytes.length)]);
      else {
        field = w32(off);
        data.push(bytes);
        if (bytes.length & 1) data.push(Buffer.alloc(1));
        off += bytes.length + (bytes.length & 1);
      }
      parts.push(w16(tag), w16(type), w32(count), field);
    }
    parts.push(w32(0));
    ifds.push(Buffer.concat(parts));
  }
  const head = Buffer.concat([Buffer.from(le ? 'II' : 'MM', 'latin1'), w16(magic), w32(8 + extra.length)]);
  const out = Buffer.concat([head, extra, ...ifds, ...data]);
  if (sig) out.write(sig, 8, 'latin1');
  return out;
}
const R = (n, d = 1) => [n, d];
const gps = (lat, lon, alt, dir) => {
  const deg = (x) => { const a = Math.abs(x); const d = Math.floor(a); const m = Math.floor((a - d) * 60); return [R(d), R(m), R(Math.round(((a - d) * 60 - m) * 60 * 10000), 10000)]; };
  const g = [[0, 1, [2, 3, 0, 0]], [1, 2, lat < 0 ? 'S' : 'N'], [2, 5, deg(lat)], [3, 2, lon < 0 ? 'W' : 'E'], [4, 5, deg(lon)]];
  if (alt != null) g.push([5, 1, [alt < 0 ? 1 : 0]], [6, 5, R(Math.round(Math.abs(alt) * 100), 100)]);
  if (dir != null) g.push([16, 2, 'T'], [17, 5, R(Math.round(dir * 100), 100)]);
  g.push([29, 2, '2019:05:12'], [7, 5, [R(13), R(3), R(22)]]);
  return g;
};

// ── Colour profile, IPTC, XMP ────────────────────────────────────────────
function icc(name) {
  const desc = Buffer.alloc(12 + name.length + 1 + 80);
  desc.write('desc', 0, 'latin1');
  desc.writeUInt32BE(name.length + 1, 8);
  desc.write(name, 12, 'latin1');
  const head = Buffer.alloc(144);
  head.write('acsp', 36, 'latin1');
  head.writeUInt32BE(1, 128);
  head.write('desc', 132, 'latin1');
  head.writeUInt32BE(144, 136);
  head.writeUInt32BE(desc.length, 140);
  const all = Buffer.concat([head, desc]);
  all.writeUInt32BE(all.length, 0);
  return all;
}
function iptc(caption) {
  const ds = Buffer.concat([Buffer.from([0x1c, 2, 120]), Buffer.from([0, caption.length]), Buffer.from(caption, 'latin1')]);
  const res = Buffer.concat([Buffer.from('8BIM', 'latin1'), Buffer.from([4, 4, 0, 0]), u32be(ds.length), ds, Buffer.alloc(ds.length & 1)]);
  return { block: ds, app13: Buffer.concat([Buffer.from('Photoshop 3.0\0', 'latin1'), res]) };
}
const xmp = (props) => `<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:exif="http://ns.adobe.com/exif/1.0/" xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/" xmlns:xmp="http://ns.adobe.com/xap/1.0/" ${Object.entries(props).map(([k, v]) => `${k}="${v}"`).join(' ')}/></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
const u32be = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };
const u16be = (n) => { const b = Buffer.alloc(2); b.writeUInt16BE(n); return b; };

// ── JPEG ─────────────────────────────────────────────────────────────────
const seg = (marker, body) => Buffer.concat([Buffer.from([0xff, marker]), u16be(body.length + 2), body]);
function jpeg({ exif, xmpText, iccName, iptcText, w = 640, h = 480, extraApp = [] } = {}) {
  const parts = [Buffer.from([0xff, 0xd8]), seg(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1'))];
  if (exif) parts.push(seg(0xe1, Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), exif])));
  if (xmpText) parts.push(seg(0xe1, Buffer.concat([Buffer.from('http://ns.adobe.com/xap/1.0/\0', 'latin1'), Buffer.from(xmpText, 'utf8')])));
  if (iccName) parts.push(seg(0xe2, Buffer.concat([Buffer.from('ICC_PROFILE\0', 'latin1'), Buffer.from([1, 1]), icc(iccName)])));
  if (iptcText) parts.push(seg(0xed, iptc(iptcText).app13));
  parts.push(...extraApp);
  parts.push(seg(0xdb, Buffer.concat([Buffer.from([0]), Buffer.alloc(64, 1)])));
  parts.push(seg(0xc0, Buffer.concat([Buffer.from([8]), u16be(h), u16be(w), Buffer.from([3, 1, 0x22, 0, 2, 0x11, 0, 3, 0x11, 0])])));
  parts.push(seg(0xda, Buffer.from([3, 1, 0, 2, 0x11, 3, 0x11, 0, 0x3f, 0])), Buffer.alloc(256, 0x55), Buffer.from([0xff, 0xd9]));
  return Buffer.concat(parts);
}

// ── PNG, WebP, GIF, BMP ──────────────────────────────────────────────────
const CRC = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, body) => Buffer.concat([u32be(body.length), Buffer.from(type, 'latin1'), body, u32be(crc32(Buffer.concat([Buffer.from(type, 'latin1'), body])))]);
function png({ w = 300, h = 200, exif, xmpText } = {}) {
  const ihdr = Buffer.concat([u32be(w), u32be(h), Buffer.from([8, 2, 0, 0, 0])]);
  const parts = [Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', ihdr)];
  if (exif) parts.push(chunk('eXIf', exif));
  if (xmpText) parts.push(chunk('iTXt', Buffer.concat([Buffer.from('XML:com.adobe.xmp\0\0\0\0\0', 'latin1'), Buffer.from(xmpText, 'utf8')])));
  parts.push(chunk('IDAT', Buffer.alloc(20)), chunk('IEND', Buffer.alloc(0)));
  return Buffer.concat(parts);
}
function webp({ w = 400, h = 300, exif } = {}) {
  const le32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
  const ck = (t, body) => Buffer.concat([Buffer.from(t, 'latin1'), le32(body.length), body, Buffer.alloc(body.length & 1)]);
  const vp8x = Buffer.alloc(10);
  vp8x[0] = exif ? 0x08 : 0;
  vp8x.writeUIntLE(w - 1, 4, 3);
  vp8x.writeUIntLE(h - 1, 7, 3);
  const body = Buffer.concat([Buffer.from('WEBP', 'latin1'), ck('VP8X', vp8x), ck('VP8 ', Buffer.alloc(30)), exif ? ck('EXIF', exif) : Buffer.alloc(0)]);
  return Buffer.concat([Buffer.from('RIFF', 'latin1'), le32(body.length), body]);
}
const gif = (w = 120, h = 90) => { const b = Buffer.alloc(64); b.write('GIF89a', 0, 'latin1'); b.writeUInt16LE(w, 6); b.writeUInt16LE(h, 8); b.write('NETSCAPE2.0', 20, 'latin1'); b[63] = 0x3b; return b; };
const bmp = (w = 64, h = 32) => { const b = Buffer.alloc(54 + 16); b.write('BM', 0, 'latin1'); b.writeUInt32LE(b.length, 2); b.writeUInt32LE(54, 10); b.writeUInt32LE(40, 14); b.writeInt32LE(w, 18); b.writeInt32LE(-h, 22); b.writeUInt16LE(1, 26); b.writeUInt16LE(24, 28); return b; };

// ── ISO media boxes ──────────────────────────────────────────────────────
const box = (type, ...parts) => { const body = Buffer.concat(parts); return Buffer.concat([u32be(body.length + 8), Buffer.from(type, 'latin1'), body]); };
const full = (type, v, flags, ...parts) => box(type, Buffer.from([v, (flags >> 16) & 255, (flags >> 8) & 255, flags & 255]), ...parts);
const MATRIX = (rot) => {
  const m = Buffer.alloc(36);
  const [a, b, c, d] = rot === 90 ? [0, 0x10000, -0x10000, 0] : [0x10000, 0, 0, 0x10000];
  m.writeInt32BE(a, 0); m.writeInt32BE(b, 4); m.writeInt32BE(c, 12); m.writeInt32BE(d, 16); m.writeInt32BE(0x40000000, 32);
  return m;
};
// A QuickTime/MP4 movie: { brand, created (seconds since 1904), durationS, codec, w, h, audio, xyz, apple: {key: value}, moovLast }
function movie({ brand = 'isom', created = 0, durationS = 10, codec = 'avc1', w = 1920, h = 1080, rot = 0, audio = 'mp4a', xyz, apple, moovLast = false, mdatSize = 4096 }) {
  const mvhd = full('mvhd', 0, 0, u32be(created), u32be(created), u32be(1000), u32be(Math.round(durationS * 1000)), u32be(0x10000), u16be(0x100), Buffer.alloc(10), MATRIX(0), Buffer.alloc(24), u32be(3));
  const sample = (fmt, visual) => {
    const head = Buffer.concat([Buffer.alloc(6), u16be(1)]);
    const rest = visual ? Buffer.concat([Buffer.alloc(16), u16be(w), u16be(h), Buffer.alloc(50)]) : Buffer.alloc(20);
    return box(fmt, head, rest);
  };
  const trak = (handler, fmt, id) => box('trak',
    full('tkhd', 0, 3, u32be(created), u32be(created), u32be(id), Buffer.alloc(4), u32be(Math.round(durationS * 1000)), Buffer.alloc(8), Buffer.alloc(8), MATRIX(handler === 'vide' ? rot : 0), u32be(handler === 'vide' ? w * 65536 : 0), u32be(handler === 'vide' ? h * 65536 : 0)),
    box('mdia',
      full('mdhd', 0, 0, u32be(created), u32be(created), u32be(1000), u32be(Math.round(durationS * 1000)), Buffer.alloc(4)),
      full('hdlr', 0, 0, Buffer.alloc(4), Buffer.from(handler, 'latin1'), Buffer.alloc(12), Buffer.from('\0', 'latin1')),
      box('minf', box('stbl', full('stsd', 0, 0, u32be(1), sample(fmt, handler === 'vide')), full('stts', 0, 0, u32be(0)), full('stsz', 0, 0, u32be(0), u32be(0)), full('stco', 0, 0, u32be(0))))));
  const kids = [mvhd];
  if (codec) kids.push(trak('vide', codec, 1));
  if (audio) kids.push(trak('soun', audio, 2));
  if (xyz) kids.push(box('udta', box('\xa9xyz', u16be(Buffer.byteLength(xyz)), u16be(0x15c7), Buffer.from(xyz, 'latin1'))));
  if (apple) {
    const keys = Object.keys(apple);
    kids.push(box('meta',
      full('hdlr', 0, 0, Buffer.alloc(4), Buffer.from('mdta', 'latin1'), Buffer.alloc(12), Buffer.from('\0', 'latin1')),
      full('keys', 0, 0, u32be(keys.length), ...keys.map((k) => Buffer.concat([u32be(8 + Buffer.byteLength(k)), Buffer.from('mdta', 'latin1'), Buffer.from(k, 'utf8')]))),
      box('ilst', ...keys.map((k, i) => {
        const data = box('data', u32be(1), u32be(0), Buffer.from(String(apple[k]), 'utf8'));
        return Buffer.concat([u32be(8 + data.length), u32be(i + 1), data]); // an item's type is its key's number
      }))));
  }
  const moov = box('moov', ...kids);
  const ftyp = box('ftyp', Buffer.from(brand, 'latin1'), u32be(0x200), Buffer.from(brand === 'qt  ' ? 'qt  ' : 'isommp41', 'latin1'));
  const mdat = box('mdat', Buffer.alloc(mdatSize, 0x11));
  return Buffer.concat(moovLast ? [ftyp, mdat, moov] : [ftyp, moov, mdat]);
}
const QT = (iso) => Math.round((Date.parse(iso) - Date.UTC(1904, 0, 1)) / 1000);

// HEIC: one primary item (hvc1) and an Exif item whose bytes sit in `mdat`.
function heic({ exif, w = 4032, h = 3024 }) {
  const exifItem = Buffer.concat([u32be(0), exif]);
  const build = (mdatStart) => {
    const infe = (id, type) => full('infe', 2, 0, u16be(id), u16be(0), Buffer.from(type, 'latin1'), Buffer.from('\0', 'latin1'));
    const iloc = full('iloc', 0, 0, Buffer.from([0x44, 0x00]), u16be(2),
      u16be(1), u16be(0), u16be(1), u32be(mdatStart + 8), u32be(100),
      u16be(2), u16be(0), u16be(1), u32be(mdatStart + 8 + 100), u32be(exifItem.length));
    const meta = full('meta', 0, 0,
      full('hdlr', 0, 0, Buffer.alloc(4), Buffer.from('pict', 'latin1'), Buffer.alloc(12), Buffer.from('\0', 'latin1')),
      full('pitm', 0, 0, u16be(1)),
      iloc,
      full('iinf', 0, 0, u16be(2), infe(1, 'hvc1'), infe(2, 'Exif')),
      box('iprp', box('ipco', full('ispe', 0, 0, u32be(w), u32be(h)), box('irot', Buffer.from([0]))), full('ipma', 0, 0, u32be(1), u16be(1), Buffer.from([2, 0x81, 0x02]))));
    const ftyp = box('ftyp', Buffer.from('heic', 'latin1'), u32be(0), Buffer.from('mif1heic', 'latin1'));
    return { ftyp, meta };
  };
  let { ftyp, meta } = build(0);
  ({ ftyp, meta } = build(ftyp.length + meta.length));
  return Buffer.concat([ftyp, meta, box('mdat', Buffer.alloc(100, 0x22), exifItem)]);
}

// ── AVI ──────────────────────────────────────────────────────────────────
function avi({ codec = 'MJPG', w = 640, h = 480, frames = 300, usPerFrame = 33367 }) {
  const le32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
  const ck = (id, body) => Buffer.concat([Buffer.from(id, 'latin1'), le32(body.length), body, Buffer.alloc(body.length & 1)]);
  const list = (t, ...parts) => { const body = Buffer.concat([Buffer.from(t, 'latin1'), ...parts]); return Buffer.concat([Buffer.from('LIST', 'latin1'), le32(body.length), body]); };
  const avih = Buffer.alloc(56);
  avih.writeUInt32LE(usPerFrame, 0); avih.writeUInt32LE(frames, 16); avih.writeUInt32LE(1, 24); avih.writeUInt32LE(w, 32); avih.writeUInt32LE(h, 36);
  const strh = Buffer.alloc(56);
  strh.write('vids', 0, 'latin1'); strh.write(codec, 4, 'latin1');
  const strf = Buffer.alloc(40);
  strf.writeUInt32LE(40, 0); strf.writeInt32LE(w, 4); strf.writeInt32LE(h, 8); strf.writeUInt16LE(1, 12); strf.writeUInt16LE(24, 14); strf.write(codec, 16, 'latin1');
  const body = Buffer.concat([Buffer.from('AVI ', 'latin1'), list('hdrl', ck('avih', avih), list('strl', ck('strh', strh), ck('strf', strf))), list('movi', ck('00dc', Buffer.alloc(64)))]);
  return Buffer.concat([Buffer.from('RIFF', 'latin1'), le32(body.length), body]);
}

// ── WMV / WMA (ASF): a header object whose stream list comes after 40 KB of other objects ─────────────
function asf(video) {
  const le64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
  const obj = (guid, body) => Buffer.concat([Buffer.from(guid, 'hex'), le64(24 + body.length), body]);
  const stream = obj('9107dcb7b7a9cf118ee600c00c205365', Buffer.concat([Buffer.from(video ? 'c0ef19bc4d5bcf11a8fd00805f5c442b' : '409e69f84d5bcf11a8fd00805f5c442b', 'hex'), Buffer.alloc(40)]));
  const pad = obj('11d2d3abbaa9cf118ee600c00c205365', Buffer.alloc(40000));
  const body = Buffer.concat([Buffer.from([2, 0, 0, 0, 1, 2]), pad, stream]);
  return Buffer.concat([Buffer.from('3026b2758e66cf11a6d900aa0062ce6c', 'hex'), le64(24 + body.length), body, Buffer.alloc(512)]);
}

// ── The archive ──────────────────────────────────────────────────────────
function make(dir) {
  const root = path.join(dir, 'Photos Archive');
  const outside = path.join(dir, 'Elsewhere');
  const files = {};
  const put = (rel, bytes, expect) => {
    const full = path.join(root, ...rel.split('/'));
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, bytes);
    files[rel] = { size: bytes.length, ...expect };
  };
  const D = (s) => s; // EXIF dates are written as the camera writes them
  // Travels/Lisbon: a fully tagged camera photo, an edited one, a HEIC, a phone video with Apple's date.
  put('Travels/Lisbon 2019/IMG_0001.JPG', jpeg({
    w: 5184, h: 3456, iccName: 'sRGB IEC61966-2.1', iptcText: 'Made-up caption',
    xmpText: xmp({ 'xmp:Rating': '4' }),
    exif: tiff({
      ifd0: [[0x010f, 2, 'Canon'], [0x0110, 2, 'Canon EOS 600D'], [0x0112, 3, 6], [0x011a, 5, R(72)], [0x0132, 2, D('2019:05:12 14:03:22')], [0x0131, 2, 'Made-up 1.0']],
      exif: [[0x829a, 5, R(1, 250)], [0x829d, 5, R(56, 10)], [0x8827, 3, 200], [0x9000, 7, '0230'], [0x9003, 2, D('2019:05:12 14:03:22')], [0x9004, 2, D('2019:05:12 14:03:22')],
        [0x9011, 2, '+01:00'], [0x9291, 2, '45'], [0x920a, 5, R(18)], [0x927c, 7, Buffer.alloc(200, 7)], [0x9286, 7, Buffer.concat([Buffer.from('ASCII\0\0\0', 'latin1'), Buffer.from('Hello there')])],
        [0xa002, 4, 5184], [0xa003, 4, 3456], [0xa434, 2, 'EF-S18-55mm f/3.5-5.6 IS II']],
      interop: [[1, 2, 'R98'], [2, 7, '0100']],
      gps: gps(38.7223, -9.1393, 12.5, 270.25),
    }),
  }), { kind: 'photo', format: 'jpeg', status: 'import', taken: '2019-05-12T14:03:22.45', takenOff: 60, takenFrom: 'exif', takenSure: true, lat: 38.7223, lon: -9.1393, alt: 12.5, direction: 270.25, make: 'Canon', model: 'Canon EOS 600D', lens: 'EF-S18-55mm f/3.5-5.6 IS II', width: 5184, height: 3456, orientation: 6, icc: 'sRGB IEC61966-2.1', iptc: true, xmp: true, scanned: '2019-05-12T14:03:22' });
  put('Travels/Lisbon 2019/IMG_0002.JPG', jpeg({ exif: tiff({ ifd0: [[0x010f, 2, 'Canon'], [0x0132, 2, '2021:01:02 10:00:00']], exif: [[0x9003, 2, '2019:05:13 09:00:00']] }) }),
    { kind: 'photo', format: 'jpeg', status: 'import', taken: '2019-05-13T09:00:00', takenOff: null, takenFrom: 'exif', takenSure: true, saved: '2021:01:02 10:00:00' });
  put('Travels/Lisbon 2019/IMG_0003.HEIC', heic({ exif: tiff({ ifd0: [[0x010f, 2, 'Apple'], [0x0110, 2, 'iPhone 12']], exif: [[0x9003, 2, '2019:05:14 18:30:00'], [0x9011, 2, '+01:00']], gps: gps(38.7, -9.14) }, { le: false }) }),
    { kind: 'photo', format: 'heic', status: 'waiting', reason: 'HEIC photo', taken: '2019-05-14T18:30:00', takenOff: 60, takenFrom: 'exif', takenSure: true, width: 4032, height: 3024, lat: 38.7, lon: -9.14, make: 'Apple' });
  put('Travels/Lisbon 2019/IMG_0004.MOV', movie({ brand: 'qt  ', created: QT('2019-05-14T18:00:05Z'), durationS: 12.5, codec: 'avc1', w: 1920, h: 1080, rot: 90, audio: 'mp4a', xyz: '+38.7223-009.1393+012.500/', apple: { 'com.apple.quicktime.creationdate': '2019-05-14T19:00:05+0100', 'com.apple.quicktime.location.ISO6709': '+38.7223-009.1393+012.500/', 'com.apple.quicktime.make': 'Apple', 'com.apple.quicktime.model': 'iPhone 12' } }),
    { kind: 'video', format: 'mov', status: 'import', taken: '2019-05-14T19:00:05', takenOff: 60, takenFrom: 'qt-apple', takenSure: true, lat: 38.7223, lon: -9.1393, codec: 'avc1', width: 1920, height: 1080, duration: 12.5, rotation: 90, make: 'Apple' });
  // RAW: a Canon CR2 and a DNG (headers only).
  put('Travels/RAW/IMG_9999.CR2', tiff({ ifd0: [[0x0100, 4, 5184], [0x0101, 4, 3456], [0x010f, 2, 'Canon'], [0x0110, 2, 'Canon EOS REBEL T3i']], exif: [[0x9003, 2, '2010:10:10 10:10:10']] }, { extra: Buffer.from([0x43, 0x52, 2, 0, 0, 0, 0, 0]) }),
    { kind: 'photo', format: 'cr2', status: 'waiting', reason: 'RAW photo', taken: '2010-10-10T10:10:10', takenFrom: 'exif', takenSure: true, make: 'Canon', width: 5184, height: 3456 });
  put('Travels/RAW/DSC_0001.DNG', tiff({ ifd0: [[0x00fe, 4, 1], [0x0100, 4, 256], [0x0101, 4, 171], [0x010f, 2, 'NIKON CORPORATION'], [0x0110, 2, 'NIKON D200'], [0xc612, 1, [1, 4, 0, 0]]], exif: [[0x9003, 2, '2009:01:02 03:04:05']] }),
    { kind: 'photo', format: 'dng', status: 'waiting', reason: 'RAW photo', taken: '2009-01-02T03:04:05', takenFrom: 'exif', takenSure: true });
  // Family: a scan, a photo only "saved" by software, a WhatsApp name, XMP dates, a PNG.
  put('Family/scan_001.jpg', jpeg({ exif: tiff({ ifd0: [[0x010f, 2, 'EPSON'], [0x0132, 2, '2008:03:01 10:00:00']], exif: [[0x9004, 2, '2008:03:01 10:00:00']] }) }),
    { kind: 'photo', format: 'jpeg', status: 'import', taken: null, takenFrom: null, takenSure: false, scanned: '2008-03-01T10:00:00', digitizedOnly: true });
  put('Family/edited_only.jpg', jpeg({ exif: tiff({ ifd0: [[0x0131, 2, 'Picasa'], [0x0132, 2, '2015:06:01 12:00:00']] }) }),
    { kind: 'photo', format: 'jpeg', status: 'import', taken: null, takenFrom: null, takenSure: false, modifiedOnly: true });
  put('Family/IMG-20190512-WA0003.jpg', jpeg({}), { kind: 'photo', format: 'jpeg', status: 'import', taken: null, nameDate: '2019-05-12' });
  put('Family/xmp_only.jpg', jpeg({ xmpText: xmp({ 'exif:DateTimeOriginal': '2012-07-04T20:15:00-04:00' }) }),
    { kind: 'photo', format: 'jpeg', status: 'import', taken: '2012-07-04T20:15:00', takenOff: -240, takenFrom: 'xmp', takenSure: true });
  put('Family/photoshop_date.jpg', jpeg({ xmpText: xmp({ 'photoshop:DateCreated': '2011-02-03' }) }),
    { kind: 'photo', format: 'jpeg', status: 'import', taken: '2011-02-03', takenFrom: 'xmp', takenSure: true });
  put('Family/undated.png', png({ w: 300, h: 200 }), { kind: 'photo', format: 'png', status: 'import', taken: null, width: 300, height: 200 });
  put('Family/dated.png', png({ exif: tiff({ ifd0: [[0x010f, 2, 'Made-up']], exif: [[0x9003, 2, '2018:08:08 08:08:08']] }) }), { kind: 'photo', format: 'png', status: 'import', taken: '2018-08-08T08:08:08', takenFrom: 'exif' });
  put('Family/photo.webp', webp({ exif: tiff({ ifd0: [[0x010f, 2, 'Made-up']], exif: [[0x9003, 2, '2021:12:25 08:00:00']] }) }), { kind: 'photo', format: 'webp', status: 'import', taken: '2021-12-25T08:00:00', takenFrom: 'exif', width: 400, height: 300 });
  put('Family/anim.gif', gif(), { kind: 'photo', format: 'gif', status: 'import', taken: null, width: 120, height: 90 });
  put('Family/old.bmp', bmp(), { kind: 'photo', format: 'bmp', status: 'import', taken: null, width: 64, height: 32 });
  // Videos: no Apple date (container time, not sure), zero dates, moov at the end, old camera formats.
  put('Videos/clip.mp4', movie({ created: QT('2020-08-01T10:00:00Z'), codec: 'avc1', w: 1280, h: 720 }),
    { kind: 'video', format: 'mp4', status: 'import', taken: '2020-08-01T10:00:00', takenOff: null, takenFrom: 'qt', takenSure: false, width: 1280, height: 720 });
  put('Videos/zero1904.mp4', movie({ created: 0, codec: 'hvc1', w: 3840, h: 2160, moovLast: true, mdatSize: 300 * 1024 }),
    { kind: 'video', format: 'mp4', status: 'import', taken: null, takenFrom: null, codec: 'hvc1', width: 3840, height: 2160 });
  put('Videos/zero1970.mp4', movie({ created: QT('1970-01-01T00:00:00Z'), codec: 'avc1', xyz: '+40.4168-003.7038/' }),
    { kind: 'video', format: 'mp4', status: 'import', taken: null, takenFrom: null, lat: 40.4168, lon: -3.7038 });
  put('Videos/MVI_0014.MOV', movie({ brand: 'qt  ', created: QT('2007-06-01T15:00:00Z'), codec: 'jpeg', w: 640, h: 480, audio: 'sowt' }),
    { kind: 'video', format: 'mov', status: 'waiting', reason: 'MJPEG video', taken: '2007-06-01T15:00:00', takenFrom: 'qt', takenSure: false, codec: 'jpeg' });
  put('Videos/MVI_0015.AVI', avi({ codec: 'MJPG' }), { kind: 'video', format: 'avi', status: 'waiting', reason: 'MJPEG video (AVI)', taken: null, codec: 'MJPG', width: 640, height: 480 });
  put('Videos/old.wmv', asf(true), { kind: 'video', format: 'wmv', status: 'waiting', reason: 'WMV video', taken: null });
  put('Family/tune.wma', asf(false), { kind: 'audio', format: 'wma', status: 'not', reason: 'sound only' });
  // A photo taken the day clip.mp4's container says: the video's uncertain date is then agreed.
  put('Videos/same_day.jpg', jpeg({ exif: tiff({ ifd0: [[0x010f, 2, 'Made-up']], exif: [[0x9003, 2, '2020:08:01 18:00:00']] }) }), { kind: 'photo', format: 'jpeg', status: 'import', taken: '2020-08-01T18:00:00', takenFrom: 'exif', takenSure: true });
  // Sidecars, system files, and what isn't a photo or video.
  put('Videos/MVI_0014.THM', jpeg({ w: 160, h: 120 }), { sidecar: true });
  put('Travels/Lisbon 2019/IMG_0001.xmp', Buffer.from(xmp({ 'xmp:Rating': '5' }), 'utf8'), { sidecar: true });
  put('Family/.picasa.ini', Buffer.from('[IMG-20190512-WA0003.jpg]\r\nstar=yes\r\n', 'latin1'), { sidecar: true });
  put('Family/.DS_Store', Buffer.concat([Buffer.from([0, 0, 0, 1]), Buffer.from('Bud1', 'latin1'), Buffer.alloc(56)]), { system: true });
  put('Family/Thumbs.db', Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(504)]), { system: true });
  put('Family/notes.doc', Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(504)]), { kind: 'document', status: 'not', reason: 'damaged, or not what its name says' });
  put('Family/song.mp3', Buffer.concat([Buffer.from('ID3\x03\0\0\0\0\0\x0a', 'latin1'), Buffer.alloc(200)]), { kind: 'audio', status: 'not', reason: 'sound only' });
  // Damaged: random bytes under a photo's name; a JPEG whose EXIF points nowhere; an empty file.
  put('Family/broken.jpg', Buffer.from(Array.from({ length: 2000 }, (_, i) => (i * 7919 + 13) & 0xff ^ 0x5a)), { kind: 'other', status: 'not', reason: 'damaged, or not what its name says' });
  const badExif = Buffer.from('MM\0*\x7f\xff\xff\xf0', 'latin1');
  put('Family/cut.jpg', jpeg({ exif: badExif }).subarray(0, 120), { kind: 'photo', format: 'jpeg', status: 'import', taken: null, errors: true });
  put('Family/empty.jpg', Buffer.alloc(0), { status: 'not', reason: 'empty file' });
  // A path over 260 characters.
  const deep = ['Deep', 'a'.repeat(60), 'b'.repeat(60), 'c'.repeat(60), 'd'.repeat(60)].join('/');
  put(`${deep}/IMG_LONG.jpg`, jpeg({ exif: tiff({ ifd0: [[0x010f, 2, 'Made-up']], exif: [[0x9003, 2, '2016:01:01 00:00:01']] }) }), { kind: 'photo', format: 'jpeg', status: 'import', taken: '2016-01-01T00:00:01', takenFrom: 'exif', long: true });
  // A junction to a folder outside the archive: never followed.
  fs.mkdirSync(outside, { recursive: true });
  fs.writeFileSync(path.join(outside, 'outside.jpg'), jpeg({ exif: tiff({ ifd0: [], exif: [[0x9003, 2, '2001:01:01 01:01:01']] }) }));
  let junction = false;
  try {
    fs.symlinkSync(outside, path.join(root, 'Linked'), 'junction');
    junction = true;
  } catch {
    /* no junctions here: the check says so */
  }
  return { root, outside, files, junction, longest: Math.max(...Object.keys(files).map((r) => path.join(root, r).length)) };
}

module.exports = { make, tiff, jpeg, png, webp, movie, heic, avi, asf, gps, xmp, QT };
if (require.main === module) {
  const dir = process.argv[2];
  if (!dir) {
    console.error('Usage: node tools/make-photo-archive.cjs <empty folder>');
    process.exit(1);
  }
  const r = make(path.resolve(dir));
  console.log(`${Object.keys(r.files).length} files in ${r.root} (junction: ${r.junction}, longest path ${r.longest} characters)`);
}
