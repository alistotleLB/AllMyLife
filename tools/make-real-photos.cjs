/*
 * Made-up photos with a real picture in them, for the photo optimizer's checks (the JPEGs of make-photo-archive.cjs
 * hold tags only). Drawn as noise and colour. Never a real photo.
 *   real({ w, h, seed, quality, turn, grey, exif, xmpText, p3, blocks, tail, dpi })   → the JPEG's bytes
 */
'use strict';
const A = require('./make-photo-archive.cjs');

const block = (marker, ...data) => {
  const body = Buffer.concat(data.map((d) => (typeof d === 'string' ? Buffer.from(d, 'latin1') : d)));
  const head = Buffer.from([0xff, marker, 0, 0]);
  head.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([head, body]);
};

// A plain JPEG (4:4:4, no tags) of pixels, drawn here so that the made-up photos don't come from the tools they check.
const ZIG = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63];
const LIGHT = [16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99];
// Its codes: 4 bits for a block's step; for the rest 2 bits for "nothing more", 4 for the commonest four, else 9.
const DC = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const AC = [0, 1, 2, 3, 4, 0xf0, ...Array.from({ length: 156 }, (_x, i) => (((i + 4) / 10) << 4) | (((i + 4) % 10) + 1))];
const COS = Float64Array.from({ length: 64 }, (_x, i) => (i >> 3 ? 0.5 : Math.SQRT1_2 / 2) * Math.cos(((2 * (i & 7) + 1) * (i >> 3) * Math.PI) / 16));
function jpegOf(w, h, n, d, quality) {
  const by = quality < 50 ? 50 / quality : 2 - quality / 50;
  const q = LIGHT.map((x) => Math.max(1, Math.min(255, Math.round(x * by))));
  const out = Buffer.alloc(w * h * n * 2 + 100000);
  let o = 0;
  let held = 0;
  let bits = 0;
  const put = (v, len) => {
    held = (held << len) | v;
    bits += len;
    while (bits >= 8) {
      const b = (held >> (bits - 8)) & 255;
      out[o++] = b;
      if (b === 255) out[o++] = 0;
      bits -= 8;
    }
    held &= (1 << bits) - 1;
  };
  const acAt = new Map(AC.map((v, i) => [v, i === 0 ? [0, 2] : i < 5 ? [3 + i, 4] : [251 + i, 9]]));
  const last = new Int32Array(n);
  const s = new Float64Array(64);
  const t = new Float64Array(64);
  const z = new Int32Array(64);
  const value = (v, len) => len && put(v < 0 ? v + (1 << len) - 1 : v, len);
  for (let by0 = 0; by0 < h; by0 += 8) {
    for (let bx = 0; bx < w; bx += 8) {
      for (let c = 0; c < n; c++) {
        for (let y = 0; y < 8; y++) {
          for (let x = 0; x < 8; x++) {
            const i = (Math.min(h - 1, by0 + y) * w + Math.min(w - 1, bx + x)) * n;
            s[y * 8 + x] = n === 1 ? d[i] - 128 : c === 0 ? 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2] - 128 : c === 1 ? -0.168736 * d[i] - 0.331264 * d[i + 1] + 0.5 * d[i + 2] : 0.5 * d[i] - 0.418688 * d[i + 1] - 0.081312 * d[i + 2];
          }
        }
        for (let y = 0; y < 8; y++) for (let u = 0; u < 8; u++) { let a = 0; for (let x = 0; x < 8; x++) a += s[y * 8 + x] * COS[u * 8 + x]; t[y * 8 + u] = a; }
        for (let u = 0; u < 8; u++) for (let v = 0; v < 8; v++) { let a = 0; for (let y = 0; y < 8; y++) a += t[y * 8 + u] * COS[v * 8 + y]; z[v * 8 + u] = Math.max(-1023, Math.min(1023, Math.round(a / q[v * 8 + u]))); }
        const step = z[0] - last[c];
        last[c] = z[0];
        const len = 32 - Math.clz32(Math.abs(step));
        put(len, 4);
        value(step, len);
        let run = 0;
        for (let k = 1; k < 64; k++) {
          const v = z[ZIG[k]];
          if (!v) { run++; continue; }
          for (; run > 15; run -= 16) put(...acAt.get(0xf0));
          const size = 32 - Math.clz32(Math.abs(v));
          put(...acAt.get((run << 4) | size));
          value(v, size);
          run = 0;
        }
        if (run) put(...acAt.get(0));
      }
    }
  }
  if (bits) put((1 << (8 - bits)) - 1, 8 - bits);
  const counts = (many) => Buffer.from(Array.from({ length: 16 }, (_x, i) => many[i + 1] || 0));
  const parts = Array.from({ length: n }, (_x, i) => i + 1);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    block(0xdb, Buffer.from([0, ...ZIG.map((i) => q[i])])),
    block(0xc0, Buffer.from([8, h >> 8, h & 255, w >> 8, w & 255, n, ...parts.flatMap((i) => [i, 0x11, 0])])),
    block(0xc4, Buffer.from([0]), counts({ 4: DC.length }), Buffer.from(DC)),
    block(0xc4, Buffer.from([0x10]), counts({ 2: 1, 4: 4, 9: AC.length - 5 }), Buffer.from(AC)),
    block(0xda, Buffer.from([n, ...parts.flatMap((i) => [i, 0]), 0, 63, 0])),
    out.subarray(0, o),
    Buffer.from([0xff, 0xd9]),
  ]);
}

// Skies, hills and grain: every seed another picture, the top left corner always red so its way up can be seen.
function pixels(w, h, seed, grey) {
  let s = (seed * 2654435761) >>> 0 || 1;
  const n = grey ? 1 : 3;
  const d = Buffer.alloc(w * h * n);
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      const grain = ((s >>> 24) - 128) / 8;
      const corner = x < w / 4 && y < h / 4;
      for (let c = 0; c < n; c++, i++) d[i] = Math.max(0, Math.min(255, corner ? [220, 30, 30][c] + grain : 125 + 70 * Math.sin((x / w) * 7 + c + seed) + 40 * Math.cos((y / h) * 5 + 2 * c) + grain));
    }
  }
  return d;
}
const made = new Map(); // one drawing for many files with other tags
function plain(w, h, seed, quality, grey) {
  const key = [w, h, seed, quality, grey].join();
  if (!made.has(key)) made.set(key, jpegOf(w, h, grey ? 1 : 3, pixels(w, h, seed, grey), quality));
  return made.get(key);
}

// A Display P3 profile, as phones write it: the same curve as sRGB, wider colours.
function p3() {
  const s15 = (...v) => { const b = Buffer.alloc(4 * v.length); v.forEach((x, i) => b.writeInt32BE(Math.round(x * 65536), 4 * i)); return b; };
  const tag = (type, ...d) => { const b = Buffer.concat([Buffer.from(type, 'latin1'), Buffer.alloc(4), ...d]); return Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]); };
  const text = (t) => { const u = Buffer.from(t, 'utf16le').swap16(); const h = Buffer.alloc(20); h.writeUInt32BE(1, 0); h.writeUInt32BE(12, 4); h.write('enUS', 8, 'latin1'); h.writeUInt32BE(u.length, 12); h.writeUInt32BE(28, 16); return tag('mluc', h, u); };
  const curve = tag('para', Buffer.from([0, 3, 0, 0]), s15(2.4, 1 / 1.055, 0.055 / 1.055, 1 / 12.92, 0.04045));
  const tags = [['desc', text('Display P3')], ['cprt', text('None')], ['wtpt', tag('XYZ ', s15(0.9642, 1, 0.8249))], ['rXYZ', tag('XYZ ', s15(0.51512, 0.2412, -0.00105))], ['gXYZ', tag('XYZ ', s15(0.29198, 0.69225, 0.04189))], ['bXYZ', tag('XYZ ', s15(0.1571, 0.06657, 0.78407))], ['rTRC', curve], ['gTRC', curve], ['bTRC', curve]];
  let at = 132 + 12 * tags.length;
  const dir = Buffer.alloc(4 + 12 * tags.length);
  dir.writeUInt32BE(tags.length, 0);
  tags.forEach(([name, d], i) => { dir.write(name, 4 + 12 * i, 'latin1'); dir.writeUInt32BE(at, 8 + 12 * i); dir.writeUInt32BE(d.length, 12 + 12 * i); at += d.length; });
  const head = Buffer.alloc(128);
  head.writeUInt32BE(at, 0);
  head.writeUInt32BE(0x04000000, 8);
  head.write('mntrRGB XYZ ', 12, 'latin1');
  head.write('acsp', 36, 'latin1');
  s15(0.9642, 1, 0.8249).copy(head, 68);
  return Buffer.concat([head, dir, ...tags.map((x) => x[1])]);
}

function real({ w = 1200, h = 800, seed = 1, quality = 93, turn = 0, grey = false, exif, xmpText, p3: wide = false, blocks = [], tail = null, dpi = 0 } = {}) {
  const b = plain(w, h, seed, quality, grey);
  const tags = [];
  const ex = exif || (turn ? A.tiff({ ifd0: [[0x0112, 3, turn]] }) : null);
  if (ex) tags.push(block(0xe1, 'Exif\0\0', ex));
  if (xmpText) tags.push(block(0xe1, 'http://ns.adobe.com/xap/1.0/\0', Buffer.from(xmpText, 'utf8')));
  if (wide) tags.push(block(0xe2, 'ICC_PROFILE\0\x01\x01', p3()));
  return Buffer.concat([b.subarray(0, 2), block(0xe0, 'JFIF\0\x01\x01', Buffer.from(dpi ? [1, dpi >> 8, dpi & 255, dpi >> 8, dpi & 255, 0, 0] : [0, 0, 1, 0, 1, 0, 0])), ...tags, ...blocks, b.subarray(2), ...(tail ? [tail] : [])]);
}

module.exports = { real, block, p3 };
