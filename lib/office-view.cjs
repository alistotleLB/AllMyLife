/*
 * A Word or PowerPoint file as a plain JSON model that public/officepages.js can draw. It works without a pause, so it runs in a
 * process of its own (lib/office.cjs, lib/office-worker.cjs), never in the server's.
 *
 *   read(file, { limits }) -> { kind: 'word', … } | { kind: 'slides', … } | { problem: 'locked' | 'damaged' | 'empty' }
 *   picture(file, part)    -> { type, data } or null        one picture inside the file, by the name the model gave
 *
 * The model holds numbers (CSS pixels at 96 dpi), colours (#rrggbb or #rrggbbaa), font names and words. Looks that
 * repeat are kept once: fmts (of words), paras (of paragraphs), cells (of table cells), pics, links, notes.
 *   word:   sections [{ from, to, type, w, h, mt, mr, mb, ml, hd, ft, cols, head, foot, … }], blocks, parts (headers and
 *           footers), rendered: Word itself said where its pages begin
 *   slides: w, h, layers (what the master and the layouts draw), slides [{ bg, layers, shapes, hidden? }]
 *   block:  { p, r: [[fmt, words, link?] | { o: thing } | { fld } | { n } …], n?: label, brk?: 1 told | 2 as Word had it | 3 column }
 *           { tb: { cols, rows: [{ h, c: [{ f, cs, rs, k: blocks }] }] } }
 *   thing:  a shape, a picture, a group, { chart } (chartOf below; drawn by public/officecharts.js) or { no: why it isn't shown }
 *   more:   1 when anything was left out because of a limit
 *
 * Every file is a stranger's. It is only read; every part has a limit and all of them together one more (LIMITS), also
 * on elements, nesting, blocks, slides, pictures and time. Only XML's own entities exist. Nothing the file names outside
 * itself is fetched, and its pictures count only if their own first bytes say what they are.
 */
'use strict';
const { open, zipParts, zipPart, xmlText, walk, ooxml, rightToLeft } = require('./docs.cjs').inside;
const Old = require('./office-old.cjs');

const MB = 1024 * 1024;
const LIMITS = {
  old: 256 * MB, // a whole file of the old kind (.doc, .ppt): it is read in one go
  total: 192 * MB, // everything unpacked from one file, together
  main: 48 * MB, // the text of a Word file
  part: 12 * MB, // any other part
  head: 128 * 1024, // of a picture, to see what it is
  elements: 1.5e6,
  depth: 100,
  ms: 8000,
  blocks: 60000,
  runs: 400000,
  text: 12e6, // letters
  cells: 120000,
  shapes: 40000,
  here: 4000, // shapes and cells on one slide or in one drawing
  points: 1e6, // of drawn outlines, and values in charts
  charts: 300,
  chart: 20000, // values in one chart
  long: 20000, // letters of one paragraph drawn in one piece
  rows: 60, // of one table laid out in one piece
  slides: 500,
  nested: 5, // tables in tables, groups in groups, boxes in boxes
  pics: 600,
  picBytes: 40 * MB,
  picPixels: 100e6,
  looks: 20000, // different looks of words, paragraphs and cells
};

// ─── what may still be used ───
// The parts of an old file after its translation (lib/office-old.cjs), as those of a new one are asked for. Its pictures
// are taken out of the file only when they are asked for, by a name that says where they lie.
const OLD_HEAD = 'd0cf11e0a1b11ae1';
const oldParts = (made, blip) => {
  let last = [null, null]; // (asked for more than once in a row)
  const of = (name) => { const n = String(name).toLowerCase(); if (made.has(n)) return made.get(n); if (last[0] !== n) last = [n, blip(n)]; return last[1]; };
  return {
    has: (name) => !!of(name),
    get: (name) => { const b = of(name); return b ? { usize: b.length, csize: b.length } : undefined; },
    read: (name, room) => { const b = of(name); return b && (b.length > room ? b.subarray(0, room) : b); },
  };
};
class Budget {
  constructor(R, parts, limits) {
    this.R = R;
    this.parts = parts;
    this.max = { ...LIMITS, ...limits };
    this.left = this.max.total;
    this.until = Date.now() + this.max.ms;
    this.used = { elements: 0, blocks: 0, runs: 0, text: 0, cells: 0, shapes: 0, here: 0, points: 0, charts: 0 };
    this.more = false; // something was left out
  }
  take(what, n = 1) {
    if ((this.used[what] += n) <= this.max[what]) return true;
    this.more = true;
    return false;
  }
  element() {
    if (!(this.used.elements & 1023) && Date.now() > this.until) { this.more = true; return false; }
    return this.take('elements');
  }
  async part(name, max = this.max.part, quiet = false) {
    if (!name || !this.parts.has(String(name).toLowerCase())) return null;
    const room = Math.min(max, this.left);
    if (room <= 0) { this.more = true; return null; }
    const b = this.parts.read ? this.parts.read(name, room) : await zipPart(this.R, this.parts, name, room);
    if (!b) { this.more = true; return null; } // (it is in the file, but can't be read)
    this.left -= b.length;
    if ((b.length >= room || b.cut) && !quiet) this.more = true;
    return b;
  }
}

// ─── XML as a tree ───
const NONE = Object.freeze([]);
const WORDS = new Set(['t', 'instrText', 'posOffset', 'align', 'tableStyleId', 'v', 'formatCode']);
const NOTHING = { n: '', a: () => undefined, k: NONE, t: '' };
/*
 * The elements as { n: name, a: attribute(name), k: children, t: words }. Words are kept only of the elements that hold
 * any. at/each: every child of the element `at` is handed over when it is whole and not kept, so that a long document
 * is never in memory as a tree.
 */
function tree(xml, B, at, each) {
  const root = { n: '#', a: NOTHING.a, k: [], t: '' };
  const stack = [root];
  let deep = 0;
  const pop = () => {
    const x = stack.pop();
    const up = stack[stack.length - 1];
    if (each && up.n === at) return each(x);
  };
  walk(xml, {
    on(n, a) {
      if (!B.element()) return false;
      if (deep || stack.length > B.max.depth) { deep++; B.more = true; return; }
      const x = { n, a, k: NONE, t: '' };
      const up = stack[stack.length - 1];
      if (!(each && up.n === at)) { if (up.k === NONE) up.k = [x]; else up.k.push(x); }
      stack.push(x);
    },
    off(n) {
      if (deep) { deep--; return; }
      if (stack[stack.length - 1].n !== n) { // ends that don't belong: a damaged file
        B.more = true;
        let i = stack.length - 1;
        while (i > 0 && stack[i].n !== n) i--;
        if (!i) return;
        while (stack.length - 1 > i) if (pop() === false) return false;
      }
      if (stack.length > 1) return pop();
    },
    text(s) {
      const x = stack[stack.length - 1];
      if (!deep && WORDS.has(x.n)) x.t += s;
    },
  });
  if (stack.length > 1) B.more = true; // cut off: what there was still counts, and it is said
  while (stack.length > 1) if (pop() === false) break;
  return root;
}
const kid = (x, n) => (x ? x.k.find((c) => c.n === n) : undefined);
const kids = (x, n) => (x ? x.k.filter((c) => c.n === n) : NONE);
const path = (x, ...names) => names.reduce((y, n) => kid(y, n), x);
const val = (x, n) => { const k = kid(x, n); return k && k.a('val'); };
// (A file of the strict kind says '595.3pt' or '2.5cm' where others count in twentieths of a point: read as those.)
const UNIT = { pt: 20, in: 1440, cm: 1440 / 2.54, mm: 144 / 2.54, pc: 240, pi: 240 };
const num = (v, or) => {
  let n = parseFloat(v);
  if (typeof v === 'string') { const u = UNIT[v.slice(-2)]; if (u && /^-?[\d.]+\w\w$/.test(v)) n = Math.round(n * u); }
  return Number.isFinite(n) ? Math.min(1e9, Math.max(-1e9, n)) : or;
};
// A share in thousandths of a percent: 85500, or '85.5%'
const share = (v, or) => (/%$/.test(v || '') ? num(v, or / 1000) * 1000 : num(v, or));
const half = (v) => { const n = num(v, undefined); return n && /[a-z]$/.test(v) ? n / 10 : n; }; // sizes of letters count in half points
const isOn = (x) => !!x && !/^(0|false|off|none)$/.test(x.a('val') ?? '');
const round = (n) => Math.round(n * 100) / 100;
const px = (twips) => round(twips / 15); // Word counts in twentieths of a point
const emu = (n) => round(n / 9525); // drawings in English Metric Units
const far = (v, or) => (/[a-z]$/.test(v || '') ? num(v, or) * 635 : num(v, or)); // (those with a unit too)
// Two versions of the same thing: the new one, unless it is something this reader doesn't know at all.
const KNOWN = new Set(['r', 'sp', 'pic', 'graphicFrame', 'grpSp', 'cxnSp', 'drawing', 'pict', 't', 'p', 'tbl', 'txbxContent', 'object']);
const DRAWN = new Set(['tbl', 'chart', 'relIds', 'oleObj', 'pic', 'wsp', 'wgp', 'wpc', 'sp', 'grpSp', 'AlternateContent']);
const some = (x, is, deep = 0) => x.k.some((c) => is(c) || (deep < 8 && some(c, is, deep + 1)));
// (a frame around something new, such as a chart of the newer kinds, isn't known because the frame is)
const strange = (c) => c.n === 'graphicData' && (/chartex/i.test(c.a('uri') || '') || !c.k.some((d) => DRAWN.has(d.n)));
const choice = (x) => {
  const c = kids(x, 'Choice').find((y) => y.k.some((z) => KNOWN.has(z.n)));
  const old = kid(x, 'Fallback');
  if (c && old && some(c, strange) && some(old, (d) => d.n === 'pic' || d.n === 'imagedata')) return old;
  return c || old || NOTHING;
};

// ─── where a part points ───
// Inside the file: id -> { type, target }. links: id -> a web or mail address, only ever shown as words.
async function pointers(B, of) {
  const dir = of.includes('/') ? of.slice(0, of.lastIndexOf('/') + 1) : '';
  const out = { to: new Map(), links: new Map(), outside: new Set(), all: [] };
  walk(xmlText(await B.part(`${dir}_rels/${of.slice(dir.length)}.rels`, 2 * MB)), {
    on(n, a) {
      if (n !== 'Relationship') return;
      if (!B.element()) return false;
      const id = a('Id');
      const type = String(a('Type') || '').split('/').pop();
      const t = a('Target') || '';
      if (/^external$/i.test(a('TargetMode') || '')) {
        if (type === 'hyperlink') { const u = address(t); if (u) out.links.set(id, u); } else out.outside.add(id);
        return;
      }
      const at = [];
      for (const s of (t.startsWith('/') ? t.slice(1) : dir + t).split('/')) {
        if (s === '..') at.pop();
        else if (s && s !== '.') at.push(s);
      }
      const r = { type, target: at.join('/') };
      out.to.set(id, r);
      out.all.push(r);
    },
  });
  return out;
}
const address = (u) => (/^(https?:\/\/|mailto:)[^\s\u0000-\u001f<>"]{1,2000}$/i.test(u) ? u : null);
const typed = (P, type) => P.all.find((r) => r.type === type);

// ─── pictures: only what their own bytes say ───
function sniff(b) {
  if (!b || b.length < 30) return null;
  const is = (s, at = 0) => b.toString('latin1', at, at + s.length) === s;
  if (b.readUInt32BE(0) === 0x89504e47 && is('IHDR', 12)) return { type: 'image/png', w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  if (is('GIF87a') || is('GIF89a')) return { type: 'image/gif', w: b.readUInt16LE(6), h: b.readUInt16LE(8) };
  if (is('BM') && b.readUInt32LE(14) >= 40 && b.readUInt32LE(14) <= 124) return { type: 'image/bmp', w: Math.abs(b.readInt32LE(18)), h: Math.abs(b.readInt32LE(22)) };
  if (is('RIFF') && is('WEBP', 8)) {
    if (is('VP8 ', 12)) return { type: 'image/webp', w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
    if (is('VP8L', 12)) { const v = b.readUInt32LE(21); return { type: 'image/webp', w: (v & 0x3fff) + 1, h: ((v >>> 14) & 0x3fff) + 1 }; }
    if (is('VP8X', 12)) return { type: 'image/webp', w: b.readUIntLE(24, 3) + 1, h: b.readUIntLE(27, 3) + 1 };
    return null;
  }
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    for (let p = 2; p + 9 < b.length;) {
      if (b[p] !== 0xff) return null;
      const m = b[p + 1];
      if (m === 0xff) { p++; continue; }
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { type: 'image/jpeg', w: b.readUInt16BE(p + 7), h: b.readUInt16BE(p + 5) };
      p += 2 + (m === 0x01 || (m >= 0xd0 && m <= 0xd7) ? 0 : Math.max(2, b.readUInt16BE(p + 2)));
    }
    return { type: 'image/jpeg', w: 0, h: 0 }; // its size comes later than what was read
  }
  return null;
}
// What the others are, for the words in their place.
function other(b, name) {
  if (b && b.length > 44 && b.readUInt32LE(0) === 1 && b.toString('latin1', 40, 44) === ' EMF') return 'EMF';
  if (b && b.length > 4 && (b.readUInt32LE(0) === 0x9ac6cdd7 || /\.wmf$/i.test(name))) return 'WMF';
  if (b && b.length > 4 && /^(II\*\0|MM\0\*)/.test(b.toString('latin1', 0, 4))) return 'TIFF';
  if (b && /<svg[\s>]/.test(b.toString('latin1', 0, 2000))) return 'SVG';
  return '';
}
const fits = (p, max) => p.w > 0 && p.h > 0 && p.w * p.h <= max.picPixels;
class Pictures {
  constructor(B) { this.B = B; this.at = new Map(); this.list = []; }
  add(part, no) {
    const key = part ? part.toLowerCase() : `!${no}`;
    if (this.at.has(key)) return this.at.get(key);
    if (part && this.list.length >= this.B.max.pics) { this.B.more = true; return this.add(null, 'more'); }
    this.at.set(key, this.list.length);
    this.list.push(part ? { part } : { no });
    return this.list.length - 1;
  }
  // blip: the element that names a picture
  of(blip, P) {
    const id = blip && blip.a('embed');
    const r = id && P.to.get(id);
    if (r) return this.add(r.target);
    return this.add(null, blip && (blip.a('link') || P.outside.has(id)) ? 'linked' : 'missing');
  }
  // Looks at every picture's first bytes, once the document is read.
  async look() {
    for (const p of this.list) {
      if (!p.part) continue;
      const e = this.B.parts.get(p.part.toLowerCase());
      let b = await this.B.part(p.part, this.B.max.head, true);
      let s = sniff(b);
      if (s && !s.w && b.length >= this.B.max.head) { b = await this.B.part(p.part, 2 * MB, true); s = sniff(b); }
      if (s && fits(s, this.B.max) && e.usize <= this.B.max.picBytes) { p.type = s.type; p.w = s.w; p.h = s.h; p.bytes = Math.max(e.usize, e.csize); } else {
        p.no = s ? 'big' : b ? other(b, p.part) || 'unknown' : 'missing';
        delete p.part;
      }
    }
    return this.list;
  }
}
// A file of the old kind is read whole: the last one is kept for its other pictures, while it is the same file.
let kept = null; // { key, blips }
async function picture(file, part, limits) {
  const R = await open(file);
  try {
    const max = { ...LIMITS, ...limits };
    const old = (await R.at(0, 8)).toString('hex') === OLD_HEAD;
    const st = old && (await R.fh.stat({ bigint: true }));
    const key = old && `${st.ino} ${st.size} ${st.mtimeNs} ${st.ctimeNs} ${file}`; // (ctime: written over in place, size and date put back)
    if (kept && kept.key !== key) kept = null;
    if (old && R.size > max.old) return null;
    const parts = old ? null : await zipParts(R);
    if (!old && !parts) return null;
    if (old && !kept) kept = { key, blips: Old.blips(await R.at(0, R.size)) };
    const data = old ? kept.blips(String(part)) : await zipPart(R, parts, part, max.picBytes + 1);
    const s = data && data.length <= max.picBytes ? sniff(data) : null;
    return s && fits(s, max) ? { type: s.type, data } : null;
  } finally {
    await R.close();
  }
}

// What may stand around the rows and cells of a table.
const WRAPS = ['sdt', 'sdtContent', 'ins', 'customXml', 'moveTo'];

// ─── looks that repeat are kept once ───
class Looks {
  constructor(B) { this.B = B; this.at = new Map(); this.list = []; }
  add(o) {
    const k = JSON.stringify(o);
    let i = this.at.get(k);
    if (i === undefined) {
      if (this.list.length >= this.B.max.looks) { this.B.more = true; return 0; }
      i = this.list.length;
      this.at.set(k, i);
      this.list.push(o);
    }
    return i;
  }
}

// ─── colours ───
const NAMED = { black: '000000', white: 'ffffff', red: 'ff0000', green: '008000', blue: '0000ff', yellow: 'ffff00', gray: '808080', grey: '808080', darkGray: 'a9a9a9', dkGray: 'a9a9a9', lightGray: 'd3d3d3', ltGray: 'd3d3d3', orange: 'ffa500', purple: '800080', cyan: '00ffff', magenta: 'ff00ff', navy: '000080', teal: '008080', maroon: '800000', silver: 'c0c0c0', lime: '00ff00', olive: '808000', brown: 'a52a2a', gold: 'ffd700', pink: 'ffc0cb' };
const MARKER = { yellow: '#ffff00', green: '#00ff00', cyan: '#00ffff', magenta: '#ff00ff', blue: '#0000ff', red: '#ff0000', darkBlue: '#000080', darkCyan: '#008080', darkGreen: '#008000', darkMagenta: '#800080', darkRed: '#800000', darkYellow: '#808000', darkGray: '#808080', lightGray: '#c0c0c0', black: '#000000', white: '#ffffff' };
const hex = (v) => (/^[0-9a-f]{6}$/i.test(v || '') ? `#${v.toLowerCase()}` : null);
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const two = (n) => Math.min(255, Math.max(0, Math.round(n))).toString(16).padStart(2, '0');
const written = (c, a = 1) => `#${c.map(two).join('')}${a < 0.996 ? two(a * 255) : ''}`;
const dark = (h) => { const [r, g, b] = rgb(h); return r * 0.299 + g * 0.587 + b * 0.114 < 110; };
const linear = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const curved = (c) => 255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
function toHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const hi = Math.max(r, g, b);
  const lo = Math.min(r, g, b);
  const l = (hi + lo) / 2;
  const d = hi - lo;
  if (!d) return [0, 0, l];
  const h = hi === r ? (g - b) / d + (g < b ? 6 : 0) : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, d / (l > 0.5 ? 2 - hi - lo : hi + lo), l];
}
function fromHsl([h, s, l]) {
  const f = (n) => { const k = (n + h * 12) % 12; return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))); };
  return [f(0), f(8), f(4)];
}
const one = (n) => Math.min(1, Math.max(0, n));
// A drawing's colour, with what is done to it (lighter, darker, see-through). T: { theme, map, ph }
function colour(c, T) {
  if (!c) return null;
  const v = c.a('val');
  let h = null;
  let a = 1;
  if (c.n === 'srgbClr') h = hex(v);
  else if (c.n === 'sysClr') h = hex(c.a('lastClr')) || (/window$/i.test(v || '') ? '#ffffff' : '#000000');
  else if (c.n === 'prstClr') h = hex(NAMED[v]) || '#000000';
  else if (c.n === 'scrgbClr') h = written(['r', 'g', 'b'].map((k) => curved(one(num(c.a(k), 0) / 1e5))));
  else if (c.n === 'hslClr') h = written(fromHsl([one(num(c.a('hue'), 0) / 216e5), one(num(c.a('sat'), 0) / 1e5), one(num(c.a('lum'), 0) / 1e5)]));
  else if (c.n === 'schemeClr') {
    if (v === 'phClr') { h = T.ph ? T.ph.slice(0, 7) : null; if (T.ph && T.ph.length === 9) a = parseInt(T.ph.slice(7), 16) / 255; } else h = T.theme.colors[T.map[v] || v] || null;
  }
  if (!h) return null;
  let x = rgb(h);
  for (const m of c.k.slice(0, 20)) {
    const by = num(m.a('val'), 0) / 1e5;
    if (m.n === 'alpha') a = one(by);
    else if (m.n === 'alphaMod') a = one(a * by);
    else if (m.n === 'shade') x = x.map((n) => curved(linear(n) * one(by)));
    else if (m.n === 'tint') x = x.map((n) => curved(linear(n) * one(by) + 1 - one(by)));
    else if (m.n === 'gray') x = x.fill(x[0] * 0.299 + x[1] * 0.587 + x[2] * 0.114);
    else if (/^(lum|sat|hue)(Mod|Off)?$/.test(m.n)) {
      const s = toHsl(x);
      const i = { hue: 0, sat: 1, lum: 2 }[m.n.slice(0, 3)];
      const off = i ? by : num(m.a('val'), 0) / 216e5;
      s[i] = m.n.endsWith('Mod') ? s[i] * by : m.n.endsWith('Off') ? s[i] + off : off;
      s[i] = i ? one(s[i]) : ((s[i] % 1) + 1) % 1;
      x = fromHsl(s);
    }
  }
  return written(x, a);
}
const colourIn = (x, T) => colour(x && x.k.find((c) => /Clr$/.test(c.n)), T);

// ─── the theme: its colours, fonts and ready-made fills ───
const OFFICE = { dk1: '#000000', lt1: '#ffffff', dk2: '#44546a', lt2: '#e7e6e6', accent1: '#4472c4', accent2: '#ed7d31', accent3: '#a5a5a5', accent4: '#ffc000', accent5: '#5b9bd5', accent6: '#70ad47', hlink: '#0563c1', folHlink: '#954f72' };
const MAP = { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2' };
function schemeOf(x) {
  const out = {};
  for (const c of x?.k || NONE) {
    const h = c.k[0] && (hex(c.k[0].a('val')) || hex(c.k[0].a('lastClr')));
    if (h && c.n in OFFICE) out[c.n] = h;
  }
  return out;
}
function readTheme(xml, B) {
  const out = { colors: { ...OFFICE }, major: {}, minor: {}, fills: NONE, lines: NONE, bgs: NONE };
  if (!xml) return out;
  const el = path(tree(xml, B), 'theme', 'themeElements');
  Object.assign(out.colors, schemeOf(kid(el, 'clrScheme')));
  for (const k of ['major', 'minor']) {
    const f = path(el, 'fontScheme', `${k}Font`);
    const face = (n) => kid(f, n)?.a('typeface') || '';
    out[k] = { latin: face('latin'), ea: face('ea'), cs: face('cs') || kids(f, 'font').find((x) => x.a('script') === 'Arab')?.a('typeface') || '' };
  }
  const fmt = kid(el, 'fmtScheme');
  out.fills = kid(fmt, 'fillStyleLst')?.k || NONE;
  out.lines = kid(fmt, 'lnStyleLst')?.k || NONE;
  out.bgs = kid(fmt, 'bgFillStyleLst')?.k || NONE;
  return out;
}

// ─── shapes: the same in Word and PowerPoint ───
const FILLS = new Set(['noFill', 'solidFill', 'gradFill', 'blipFill', 'pattFill', 'grpFill']);
const crop = (x) => {
  const s = kid(x, 'srcRect');
  if (!s) return undefined;
  const c = ['l', 't', 'r', 'b'].map((k) => Math.min(0.99, Math.max(-5, num(s.a(k), 0) / 1e5)));
  return c.some((n) => n) && c[0] + c[2] < 0.995 && c[1] + c[3] < 0.995 ? c.map((n) => Math.round(n * 1e4) / 1e4) : undefined;
};
const seeThrough = (blip) => { const m = kid(blip, 'alphaModFix'); return m ? one(num(m.a('amt'), 1e5) / 1e5) : undefined; };
// undefined: says nothing; null: no fill; else { c } | { g: [[at, colour]…], a: angle | r: 1 } | { p: picture, crop, o }
function fillOf(x, E, T = E.T) {
  const f = x && (FILLS.has(x.n) ? x : x.k.find((c) => FILLS.has(c.n)));
  if (!f) return undefined;
  if (f.n === 'noFill') return null;
  if (f.n === 'grpFill') return E.groupFill;
  if (f.n === 'solidFill') { const c = colourIn(f, T); return c ? { c } : undefined; }
  if (f.n === 'pattFill') { const c = colourIn(kid(f, 'bgClr'), T) || colourIn(kid(f, 'fgClr'), T); return c ? { c } : undefined; }
  if (f.n === 'blipFill') {
    const b = kid(f, 'blip');
    return b ? { p: E.pics.of(b, E.P), crop: crop(f), o: seeThrough(b), ...(kid(f, 'tile') && { tile: 1 }) } : null;
  }
  const g = kids(kid(f, 'gsLst'), 'gs').slice(0, 20).map((s) => [one(num(s.a('pos'), 0) / 1e5), colourIn(s, T)]).filter((s) => s[1]).sort((p, q) => p[0] - q[0]);
  if (!g.length) return undefined;
  if (g.length === 1) return { c: g[0][1] };
  return kid(f, 'path') ? { g, r: 1 } : { g, a: round(num(kid(f, 'lin')?.a('ang'), 0) / 6e4) };
}
const DASH = { dot: 'dot', sysDot: 'dot', dash: 'dash', sysDash: 'dash', lgDash: 'dash', dashDot: 'dash', lgDashDot: 'dash', sysDashDot: 'dash', lgDashDotDot: 'dash', sysDashDotDot: 'dash' };
function lineOf(ln, style, E) {
  let w;
  let f;
  const T = { ...E.T, ph: colourIn(style, E.T) };
  const idx = style ? num(style.a('idx'), 0) : 0;
  const ready = idx ? E.T.theme.lines[idx - 1] : null;
  if (idx) { w = num(ready?.a('w'), 9525); f = (ready && fillOf(ready, E, T)) || (T.ph ? { c: T.ph } : undefined); }
  if (ln) { w = num(ln.a('w'), w); const own = fillOf(ln, E); if (own !== undefined) f = own; }
  if (!f) return undefined;
  const c = f.c || (f.g && f.g[0][1]);
  if (!c) return undefined;
  const end = (n) => { const e = kid(ln, n); return e && !/^none$/.test(e.a('type') || 'none') ? 1 : undefined; };
  return { w: Math.max(0.5, emu(w ?? 9525)), c, d: DASH[val(ln, 'prstDash')] || DASH[val(ready, 'prstDash')], h: end('headEnd'), t: end('tailEnd') };
}
// The shapes that are drawn as they are; every other one is its box.
const SHAPES = new Set(['rect', 'roundRect', 'ellipse', 'triangle', 'rtTriangle', 'diamond', 'parallelogram', 'trapezoid', 'pentagon', 'hexagon', 'octagon', 'homePlate', 'chevron', 'rightArrow', 'leftArrow', 'upArrow', 'downArrow', 'leftRightArrow', 'star5', 'plus', 'line', 'straightConnector1', 'bentConnector2', 'bentConnector3', 'curvedConnector2', 'curvedConnector3', 'wedgeRectCallout', 'wedgeRoundRectCallout', 'donut', 'round2SameRect', 'round1Rect', 'snip1Rect', 'arc', 'flowChartTerminator', 'flowChartDecision', 'flowChartProcess', 'flowChartAlternateProcess', 'flowChartConnector', 'leftBrace', 'rightBrace', 'leftBracket', 'rightBracket', 'heart', 'teardrop', 'frame']);
const SAME = { flowChartTerminator: 'pill', flowChartDecision: 'diamond', flowChartProcess: 'rect', flowChartAlternateProcess: 'roundRect', flowChartConnector: 'ellipse', straightConnector1: 'line' };
function geometry(sp, B) {
  const g = kid(sp, 'prstGeom');
  if (g) {
    const name = g.a('prst') || 'rect';
    const adj = kids(kid(g, 'avLst'), 'gd').slice(0, 8).map((d) => { const m = /^val (-?\d{1,9})$/.exec(d.a('fmla') || ''); return m ? Number(m[1]) / 1e5 : 0; });
    return { g: SHAPES.has(name) ? SAME[name] || name : 'rect', ...(adj.length && { adj }) };
  }
  const c = kid(sp, 'custGeom');
  if (!c) return undefined;
  const d = [];
  for (const p of kids(kid(c, 'pathLst'), 'path').slice(0, 50)) {
    const w = num(p.a('w'), 0);
    const h = num(p.a('h'), 0);
    if (!(w > 0) && !(h > 0)) return { g: 'rect' }; // (a path that counts in the shape's own size: needs its formulas)
    let bad = false;
    const known = { l: 0, t: 0, r: w, b: h, w, h, hc: w / 2, vc: h / 2 };
    const n = (v, whole) => { const x = /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : known[v]; if (x === undefined) { bad = true; return 0; } return Math.round((x / (whole || 1)) * 1e4) / 1e4; };
    const one = [];
    for (const s of p.k.slice(0, 5000)) {
      const pts = kids(s, 'pt').flatMap((q) => [n(q.a('x'), w), n(q.a('y'), h)]);
      if (s.n === 'moveTo' && pts.length === 2) one.push('M', ...pts);
      else if (s.n === 'lnTo' && pts.length === 2) one.push('L', ...pts);
      else if (s.n === 'cubicBezTo' && pts.length === 6) one.push('C', ...pts);
      else if (s.n === 'quadBezTo' && pts.length === 4) one.push('Q', ...pts);
      else if (s.n === 'close') one.push('Z');
      else if (s.n === 'arcTo') one.push('A', n(s.a('wR'), w), n(s.a('hR'), h), num(s.a('stAng'), NaN) / 6e4, num(s.a('swAng'), NaN) / 6e4);
    }
    if (bad || one.some((v) => typeof v === 'number' && !Number.isFinite(v))) return { g: 'rect' };
    if (!B.take('points', one.length)) return { g: 'rect' };
    for (const v of one) d.push(v);
  }
  return d.length ? { g: 'path', d } : { g: 'rect' };
}
function place(x) {
  const off = kid(x, 'off');
  const ext = kid(x, 'ext');
  if (!off || !ext) return null;
  return {
    x: far(off.a('x'), 0), y: far(off.a('y'), 0), w: Math.max(0, far(ext.a('cx'), 0)), h: Math.max(0, far(ext.a('cy'), 0)),
    r: round(num(x.a('rot'), 0) / 6e4) || undefined, fh: /^(1|true)$/.test(x.a('flipH') || '') || undefined, fv: /^(1|true)$/.test(x.a('flipV') || '') || undefined,
  };
}
// Fill, outline and form of a shape. inherit: what its placeholder says, the nearest first.
function painted(sp, style, E, inherit = NONE) {
  const first = (f) => { for (const s of [sp, ...inherit]) { const v = s && f(s); if (v !== undefined) return v; } return undefined; };
  let fill = first((s) => fillOf(s, E));
  if (fill === undefined) {
    const ref = kid(style, 'fillRef');
    const idx = num(ref?.a('idx'), 0);
    const ph = colourIn(ref, E.T);
    if (idx > 0 && idx < 1000) fill = fillOf(E.T.theme.fills[idx - 1], E, { ...E.T, ph }) || (ph ? { c: ph } : undefined);
  }
  const ln = first((s) => kid(s, 'ln'));
  return { ...(first((s) => geometry(s, E.B)) || { g: 'rect' }), f: fill || undefined, l: lineOf(ln, kid(style, 'lnRef'), E) };
}
const placeholder = (t) => ({ no: t });

// ─── numbering ───
const ROMAN = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
const roman = (n) => { let s = ''; if (n > 0 && n < 5000) for (const [v, t] of ROMAN) while (n >= v) { s += t; n -= v; } return s; };
const letters = (n, abc) => (n > 0 && n < 2000 ? abc[(n - 1) % abc.length].repeat(Math.floor((n - 1) / abc.length) + 1) : String(n));
const LATIN = [...'abcdefghijklmnopqrstuvwxyz'];
const ALPHA = [...'أبتثجحخدذرزسشصضطظعغفقكلمنهوي'];
const ABJAD = [...'أبجدهوزحطيكلمنسعفصقرشتثخذضظغ'];
const indic = (n) => String(n).replace(/\d/g, (d) => String.fromCharCode(0x660 + Number(d)));
function counted(n, how) {
  switch (how) {
    case 'lowerLetter': return letters(n, LATIN);
    case 'upperLetter': return letters(n, LATIN).toUpperCase();
    case 'lowerRoman': return roman(n);
    case 'upperRoman': return roman(n).toUpperCase();
    case 'decimalZero': return String(n).padStart(2, '0');
    case 'ordinal': return `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
    case 'arabicAlpha': return letters(n, ALPHA);
    case 'arabicAbjad': return letters(n, ABJAD);
    case 'hindiNumbers': return indic(n);
    case 'none': return '';
    default: return String(n);
  }
}
// The signs of Symbol and Wingdings that lists and tick boxes use, as signs every font has.
const SIGNS = { b7: '•', a7: '▪', d8: '➢', fc: '✓', 76: '❖', a8: '☐', '6f': '☐', fe: '☑', fd: '☒', fb: '✗', '6e': '■', '6c': '●', 71: '❑', e0: '→', f0: '⇨', a4: '◉', a1: '○', '9f': '•', '2d': '–', ab: '★', '4a': '☺', 28: '☎', '2a': '✉' };
const sign = (s, font) => (/symbol|wingdings|webdings/i.test(font || '') || /[\uf000-\uf0ff]/.test(s) ? [...s].map((c) => { const n = c.charCodeAt(0); return (n >= 0xf020 && n <= 0xf0ff) || /wingdings|symbol|webdings/i.test(font || '') ? SIGNS[(n & 0xff).toString(16)] || (n < 0x100 && !/wing|web/i.test(font) ? c : '•') : c; }).join('') : s);

// What can't be shown of what a file says: signs that control something, and too much of it.
const clean = (s) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '');
const face = (s) => { const t = String(s || '').replace(/[^\p{L}\p{N} _.&+-]/gu, '').trim().slice(0, 60); return t || undefined; };

// The words of one paragraph: neighbours with the same look become one.
class Line {
  constructor(B, most) { this.B = B; this.r = []; this.most = most; this.n = 0; }
  words(f, t, link) {
    t = clean(t);
    if (this.most && t.length > this.most - this.n) { t = t.slice(0, Math.max(0, this.most - this.n)); this.B.more = true; }
    const room = this.B.max.text - this.B.used.text;
    if (t.length > room) { t = t.slice(0, Math.max(0, room)); this.B.more = true; }
    if (!t || !this.B.take('text', t.length)) return;
    this.n += t.length;
    const last = this.r[this.r.length - 1];
    if (Array.isArray(last) && last[0] === f && last[2] === link) { last[1] += t; return; }
    this.put(link === undefined ? [f, t] : [f, t, link]);
  }
  put(x) { if (this.B.take('runs')) this.r.push(x); }
}

// ─── Word ───
const own = (o) => { for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k]; return o; };
function wordFont(f, T) {
  if (!f) return {};
  const themed = (v) => (v ? T.theme[/^major/.test(v) ? 'major' : 'minor'][/Bidi$/.test(v) ? 'cs' : /EastAsia$/.test(v) ? 'ea' : 'latin'] : '');
  return own({
    font: face(themed(f.a('asciiTheme') || f.a('hAnsiTheme')) || f.a('ascii') || f.a('hAnsi')),
    fontCs: face(themed(f.a('cstheme')) || f.a('cs')),
  });
}
function wordRun(x, T) {
  if (!x) return {};
  const on = (n) => { const k = kid(x, n); return k && isOn(k); };
  const ink = (c) => {
    if (!c) return undefined;
    const v = c.a('val');
    return hex(v) || (c.a('themeColor') ? T.theme.colors[WORD_COLOUR[c.a('themeColor')]] : null) || null;
  };
  const u = kid(x, 'u');
  const sz = half(val(x, 'sz'));
  const szCs = half(val(x, 'szCs'));
  const mark = val(x, 'highlight');
  const st = kid(x, 'strike') || kid(x, 'dstrike');
  return own({
    style: val(x, 'rStyle'),
    b: on('b'), i: on('i'), bCs: on('bCs'), iCs: on('iCs'),
    caps: on('caps'), small: on('smallCaps'), hide: on('vanish'), rtl: on('rtl'), cs: on('cs'),
    u: u && (u.a('val') === 'none' ? false : /dott?ed|dash/i.test(u.a('val') || '') ? 2 : /double/i.test(u.a('val') || '') ? 3 : 1),
    s: st && isOn(st),
    c: ink(kid(x, 'color')),
    mark: mark && (MARKER[mark] || null),
    bg: shade(kid(x, 'shd'), T),
    sz: sz && Math.min(1638, sz) / 2, szCs: szCs && Math.min(1638, szCs) / 2, // points
    va: { superscript: 1, subscript: 2, baseline: 0 }[val(x, 'vertAlign')],
    ls: num(val(x, 'spacing'), undefined),
    up: num(val(x, 'position'), undefined),
    ...wordFont(kid(x, 'rFonts'), T),
  });
}
const WORD_COLOUR = { dark1: 'dk1', text1: 'dk1', light1: 'lt1', background1: 'lt1', dark2: 'dk2', text2: 'dk2', light2: 'lt2', background2: 'lt2', accent1: 'accent1', accent2: 'accent2', accent3: 'accent3', accent4: 'accent4', accent5: 'accent5', accent6: 'accent6', hyperlink: 'hlink', followedHyperlink: 'folHlink' };
// undefined: says nothing; null: none
function shade(s, T) {
  if (!s) return undefined;
  const f = hex(s.a('fill')) || (s.a('themeFill') ? T.theme.colors[WORD_COLOUR[s.a('themeFill')]] : null);
  const c = hex(s.a('color')) || '#000000';
  const m = /^pct(\d+)$/.exec(s.a('val') || '');
  if (s.a('val') === 'solid') return c;
  if (!m) return f || null;
  const part = Math.min(100, Number(m[1])) / 100;
  const under = rgb(f || '#ffffff');
  return written(rgb(c).map((n, i) => n * part + under[i] * (1 - part)));
}
const LINE = { dotted: 'dotted', dashed: 'dashed', dashSmallGap: 'dashed', dotDash: 'dashed', dotDotDash: 'dashed', double: 'double', triple: 'double', thinThickSmallGap: 'double', thickThinSmallGap: 'double' };
// [width, 'solid', colour], null for none, undefined when it says nothing
function edge(x, T) {
  if (!x) return undefined;
  const v = x.a('val');
  if (!v || v === 'nil' || v === 'none') return null;
  const how = LINE[v] || 'solid';
  const w = Math.min(12, Math.max(how === 'double' ? 3 : 0.75, num(x.a('sz'), 4) / 6));
  return [round(w), how, hex(x.a('color')) || (x.a('themeColor') ? T.theme.colors[WORD_COLOUR[x.a('themeColor')]] : null) || '#000000', num(x.a('space'), 0)];
}
function edges(x, T) {
  if (!x) return {};
  const e = (...n) => { for (const k of n) { const y = kid(x, k); if (y) return edge(y, T); } return undefined; };
  return own({ top: e('top'), left: e('left', 'start'), bottom: e('bottom'), right: e('right', 'end'), insideH: e('insideH'), insideV: e('insideV'), between: e('between') });
}
function wordPara(x, T) {
  if (!x) return {};
  const on = (n) => { const k = kid(x, n); return k && isOn(k); };
  const ind = kid(x, 'ind');
  const sp = kid(x, 'spacing');
  const n = (k, ...names) => { for (const m of names) { const v = k && num(k.a(m), undefined); if (v !== undefined) return v; } return undefined; };
  const np = kid(x, 'numPr');
  const bdr = kid(x, 'pBdr');
  const hang = n(ind, 'hanging');
  const fr = kid(x, 'framePr');
  return own({
    style: val(x, 'pStyle'),
    jc: val(x, 'jc'),
    il: n(ind, 'start', 'left'), ir: n(ind, 'end', 'right'), fi: hang !== undefined ? -hang : n(ind, 'firstLine'),
    sb: isOn(sp && { a: () => sp.a('beforeAutospacing') || '0' }) ? 280 : n(sp, 'before'), sa: isOn(sp && { a: () => sp.a('afterAutospacing') || '0' }) ? 280 : n(sp, 'after'),
    line: n(sp, 'line'), rule: sp && n(sp, 'line') !== undefined ? sp.a('lineRule') || 'auto' : undefined,
    num: np && kid(np, 'numId') ? val(np, 'numId') : undefined, lvl: np && kid(np, 'ilvl') ? num(val(np, 'ilvl'), 0) : undefined,
    kn: on('keepNext'), kl: on('keepLines'), pb: on('pageBreakBefore'), rtl: on('bidi'), tight: on('contextualSpacing'),
    bg: shade(kid(x, 'shd'), T),
    bd: bdr && edges(bdr, T),
    tabs: kid(x, 'tabs') && kids(kid(x, 'tabs'), 'tab').slice(0, 60).map((t) => [num(t.a('pos'), 0), t.a('val') || 'left', t.a('leader') || '']),
    drop: fr && /^(drop|margin)$/.test(fr.a('dropCap') || '') ? Math.min(10, Math.max(1, num(fr.a('lines'), 3))) : undefined,
  });
}
function over(...looks) {
  const out = {};
  for (const o of looks) {
    if (!o) continue;
    for (const k of Object.keys(o)) {
      if (k === 'tabs' && out.tabs) out.tabs = [...out.tabs.filter((t) => !o.tabs.some((n) => Math.abs(n[0] - t[0]) < 2)), ...o.tabs];
      else if (k === 'bd' && out.bd) out.bd = { ...out.bd, ...o.bd };
      else out[k] = o[k];
    }
  }
  return out;
}

class Styles {
  constructor(root, T) {
    this.T = T;
    this.raw = new Map();
    this.done = new Map();
    const s = kid(root, 'styles');
    const dd = kid(s, 'docDefaults');
    this.r = wordRun(path(dd, 'rPrDefault', 'rPr'), T);
    this.p = wordPara(path(dd, 'pPrDefault', 'pPr'), T);
    this.first = {};
    for (const x of kids(s, 'style').slice(0, 5000)) {
      const id = x.a('styleId');
      const type = x.a('type') || 'paragraph';
      if (!id) continue;
      this.raw.set(id, x);
      if (/^(1|true|on)$/.test(x.a('default') || '')) this.first[type] = id;
    }
  }
  // What a style says, with everything it builds on. (A circle of styles ends after 30.)
  get(id, deep = 0) {
    if (!id || !this.raw.has(id) || deep > 30) return { r: {}, p: {}, cond: {} };
    if (this.done.has(id)) return this.done.get(id);
    const x = this.raw.get(id);
    const under = this.get(val(x, 'basedOn'), deep + 1);
    const T = this.T;
    const r = wordRun(kid(x, 'rPr'), T);
    const p = wordPara(kid(x, 'pPr'), T);
    const out = { id, name: (val(x, 'name') || '').toLowerCase(), r: over(under.r, r), p: over(under.p, p), ownNum: p.num !== undefined ? p : under.ownNum, cond: { ...under.cond } };
    const t = kid(x, 'tblPr');
    out.table = { ...under.table, ...tableLook(t, T) };
    const c = kid(x, 'tcPr');
    if (c) out.table.bg = shade(kid(c, 'shd'), T) ?? out.table.bg;
    for (const s of kids(x, 'tblStylePr').slice(0, 13)) {
      const k = s.a('type');
      const tc = kid(s, 'tcPr');
      const was = under.cond[k] || {};
      out.cond[k] = {
        r: over(was.r, wordRun(kid(s, 'rPr'), T)), p: over(was.p, wordPara(kid(s, 'pPr'), T)),
        bg: shade(kid(tc, 'shd'), T) ?? was.bg, bd: { ...was.bd, ...edges(path(s, 'tblPr', 'tblBorders'), T), ...edges(kid(tc, 'tcBorders'), T) }, va: val(tc, 'vAlign') ?? was.va,
      };
    }
    this.done.set(id, out);
    return out;
  }
}
const margins = (m) => (m ? own({ t: num(kid(m, 'top')?.a('w'), undefined), l: num((kid(m, 'left') || kid(m, 'start'))?.a('w'), undefined), b: num(kid(m, 'bottom')?.a('w'), undefined), r: num((kid(m, 'right') || kid(m, 'end'))?.a('w'), undefined) }) : {});
function tableLook(t, T) {
  if (!t) return {};
  return own({
    bd: kid(t, 'tblBorders') && edges(kid(t, 'tblBorders'), T),
    mar: kid(t, 'tblCellMar') && margins(kid(t, 'tblCellMar')),
    bg: shade(kid(t, 'shd'), T), jc: val(t, 'jc'), ind: num(kid(t, 'tblInd')?.a('w'), undefined),
    band: num(val(t, 'tblStyleRowBandSize'), undefined),
  });
}

class Numbers {
  constructor(root, styles) {
    this.T = styles.T;
    this.abs = new Map();
    this.nums = new Map();
    this.count = new Map();
    const n = kid(root, 'numbering');
    const byStyle = new Map();
    for (const a of kids(n, 'abstractNum').slice(0, 5000)) {
      this.abs.set(a.a('abstractNumId'), a);
      if (val(a, 'styleLink')) byStyle.set(val(a, 'styleLink'), a);
    }
    for (const x of kids(n, 'num').slice(0, 20000)) {
      let a = this.abs.get(val(x, 'abstractNumId'));
      if (a && val(a, 'numStyleLink')) a = byStyle.get(val(a, 'numStyleLink')) || a;
      if (a) this.nums.set(x.a('numId'), { a, x, levels: new Map() });
    }
  }
  level(id, i) {
    const n = this.nums.get(id);
    if (!n) return null;
    if (!n.levels.has(i)) {
      const at = (l) => num(l.a('ilvl'), 0) === i;
      const o = kids(n.x, 'lvlOverride').find(at);
      const l = kid(o, 'lvl') || kids(n.a, 'lvl').find(at);
      const from = num(val(o, 'startOverride'), undefined);
      const lt = kid(l, 'lvlText');
      n.levels.set(i, l ? { start: from ?? num(val(l, 'start'), 1), anew: from !== undefined, how: val(l, 'numFmt') || path(l, 'AlternateContent', 'Fallback', 'numFmt')?.a('val') || 'decimal', text: (lt?.a('val') || '').slice(0, 100), jc: val(l, 'lvlJc'), suff: val(l, 'suff') || 'tab', again: num(val(l, 'lvlRestart'), undefined), legal: isOn(kid(l, 'isLgl')), p: wordPara(kid(l, 'pPr'), this.T), r: wordRun(kid(l, 'rPr'), this.T) } : null);
    }
    return n.levels.get(i);
  }
  // The next label of this list at this level: '3.2'
  next(id, i) {
    const l = this.level(id, i);
    if (!l) return null;
    const n = this.nums.get(id);
    let c = this.count.get(n.a);
    if (!c) this.count.set(n.a, (c = { at: [], anew: new Set() }));
    if (l.anew && !c.anew.has(`${id}/${i}`)) { c.anew.add(`${id}/${i}`); c.at[i] = undefined; }
    c.at[i] = (c.at[i] ?? l.start - 1) + 1;
    for (let d = i + 1; d < c.at.length; d++) { const a = c.at[d] !== undefined && this.level(id, d)?.again; if (!(a === 0 || (a && a <= i))) c.at[d] = undefined; } // (some levels go on, or wait for one further up)
    if (l.how === 'bullet') return { l, t: sign(l.text, l.r.font) || '•' };
    return { l, t: l.text.replace(/%([1-9])/g, (all, d) => {
      const k = Number(d) - 1;
      const o = this.level(id, k);
      return o ? counted(c.at[k] ?? o.start, l.legal && o.how !== 'none' ? 'decimal' : o.how) : '';
    }) };
  }
}

const SERIF = 1;
const MONO = 2;
const SCRIPT = 3;
// What kind of font each is, as the file itself says: decides what stands in for one that isn't on this computer.
function fontKinds(root) {
  const out = {};
  for (const f of kids(kid(root, 'fonts'), 'font').slice(0, 400)) {
    const k = val(f, 'pitch') === 'fixed' && val(f, 'family') === 'modern' ? MONO : { roman: SERIF, modern: MONO, script: SCRIPT }[val(f, 'family')];
    const n = face(f.a('name'));
    if (k && n) out[n] = k;
  }
  return out;
}

// Everything of one Word file while it is read.
class Word {
  constructor(B, T, styles, numbers) {
    Object.assign(this, { B, T, styles, numbers, links: [], notes: [], noteAt: new Map(), label: Object.assign(new Map(), { last: 0 }), fields: [], rendered: false, inkCache: new Map() });
    this.fmts = new Looks(B);
    this.paras = new Looks(B);
    this.cells = new Looks(B);
    this.pics = new Pictures(B);
    this.brk = 0; // a new page (1 told, 2 as Word had it, 3 column) before what comes next
    this.since = 0; // whether anything is on this page yet
  }
  link(url) {
    if (!url) return undefined;
    let i = this.links.indexOf(url, Math.max(0, this.links.length - 50));
    if (i < 0) i = this.links.push(url) - 1;
    return i;
  }
  fmt(r, E, link) {
    const key = JSON.stringify(r) + (E.bg && dark(E.bg) ? 1 : 0) + (link === undefined ? '' : 'l');
    let i = this.inkCache.get(key);
    if (i !== undefined) return i;
    const cs = r.rtl || r.cs;
    const sz = (cs ? r.szCs ?? r.sz : r.sz) ?? 10;
    const bg = r.mark || r.bg || undefined;
    i = this.fmts.add(own({
      ff: (cs ? r.fontCs || r.font : r.font) || 'Times New Roman',
      sz: round((sz * 4) / 3),
      b: (cs ? r.bCs ?? r.b : r.b) ? 1 : undefined, i: (cs ? r.iCs ?? r.i : r.i) ? 1 : undefined,
      u: r.u || undefined, s: r.s ? 1 : undefined,
      c: r.c || ((bg && dark(bg)) || (!bg && E.bg && dark(E.bg)) ? '#ffffff' : undefined),
      bg, caps: r.caps ? 1 : r.small ? 2 : undefined, va: r.va || undefined,
      ls: r.ls ? px(r.ls) : undefined, up: r.up ? round((r.up * 2) / 3) : undefined,
    }));
    this.inkCache.set(key, i);
    return i;
  }
  pf(p, r) {
    const line = p.line === undefined ? undefined : p.rule === 'exact' ? [1, px(p.line)] : p.rule === 'atLeast' ? [2, px(p.line)] : [0, Math.round((p.line / 240) * 1e3) / 1e3];
    const bd = p.bd && ['top', 'right', 'bottom', 'left'].map((k) => p.bd[k] || 0);
    return this.paras.add(own({
      al: { center: 'center', right: 'end', end: 'end', both: 'justify', distribute: 'justify', lowKashida: 'justify', mediumKashida: 'justify', highKashida: 'justify', thaiDistribute: 'justify' }[p.jc],
      il: p.il ? px(p.il) : undefined, ir: p.ir ? px(p.ir) : undefined, fi: p.fi ? px(p.fi) : undefined,
      sb: p.sb ? px(p.sb) : undefined, sa: p.sa ? px(p.sa) : undefined, lh: line,
      kn: p.kn ? 1 : undefined, kl: p.kl ? 1 : undefined, rtl: p.rtl ? 1 : undefined, bg: p.bg || undefined,
      bd: bd && bd.some((b) => b) ? bd : undefined,
      tabs: p.tabs && p.tabs.some((t) => !/^(clear|bar|num)$/.test(t[1])) ? p.tabs.filter((t) => !/^(clear|bar|num)$/.test(t[1])).sort((a, b) => a[0] - b[0]).map((t) => [px(t[0]), { center: 1, right: 2, end: 2, decimal: 2 }[t[1]] || 0, { dot: 1, middleDot: 1, underscore: 2, heavy: 2, hyphen: 3 }[t[2]] || 0]) : undefined,
      f: this.fmt(r, {}),
    }));
  }

  // ─── the paragraphs and tables in one place ───
  // E: { P: pointers, r, p: from the table around it, bg, deep, top: the document itself }
  blocks(nodes, E) {
    const out = [];
    for (const x of nodes) if (this.block(x, E, out) === false) break;
    this.settle(out);
    return out;
  }
  block(x, E, out) {
    if (x.n === 'p') return this.para(x, E, out);
    if (x.n === 'tbl') return this.table(x, E, out);
    if (x.n === 'sdt') x = kid(x, 'sdtContent') || NOTHING;
    else if (x.n === 'AlternateContent') x = choice(x);
    else if (x.n === 'altChunk') { this.put({ r: [{ o: { ...placeholder('Another document is embedded here'), w: 380, h: 60 } }], p: this.pf({}, this.styles.r) }, null, E, out); return; } else if (!['ins', 'moveTo', 'customXml', 'smartTag'].includes(x.n)) return;
    if (E.deep > 20) { this.B.more = true; return; }
    for (const c of x.k) if (this.block(c, { ...E, deep: E.deep + 1 }, out) === false) return false;
  }
  // The space between two paragraphs, and the box around several, are only known once the next one is there.
  put(b, raw, E, out) {
    if (!this.B.take('blocks') && raw) return false; // (a table is kept with what it holds)
    if (E.top && this.brk) { b.brk = this.brk; this.brk = 0; }
    const last = out.last;
    if (last && raw) {
      const a = last.p;
      const p = raw.p;
      const same = a.style === p.style;
      if (same && a.tight) a.sa = 0;
      if (same && p.tight) p.sb = 0;
      if (a.bd && p.bd && !b.brk && JSON.stringify([a.bd, a.il, a.ir]) === JSON.stringify([p.bd, p.il, p.ir])) { a.bd = { ...a.bd, bottom: a.bd.between || null }; p.bd = { ...p.bd, top: null }; p.joined = 1; }
    }
    this.settle(out);
    out.push(b);
    out.last = raw && { b, ...raw };
    if (E.top) this.since++;
  }
  settle(out) {
    const l = out.last;
    if (l) { l.b.p = this.pf(l.p, l.r); out.last = null; }
  }

  para(x, E, out) {
    const S = this.styles;
    const pPr = kid(x, 'pPr');
    const said = wordPara(pPr, this.T);
    const style = S.get(said.style && S.raw.has(said.style) ? said.style : S.first.paragraph);
    const direct = said.num !== undefined;
    const id = said.num ?? style.p.num;
    let label = null;
    let lp = null;
    if (id && id !== '0') {
      const lvl = Math.min(8, Math.max(0, said.lvl ?? style.p.lvl ?? 0));
      label = this.numbers.next(id, lvl);
      if (label) lp = label.l.p;
    }
    const p = direct ? over(S.p, E.p, style.p, lp, said) : over(S.p, E.p, lp, style.p, said);
    p.style = style.id;
    // A table's look counts for what the paragraph's own style leaves as the document has it.
    const r = over(S.r, E.r, E.r ? unlike(style.r, S.r) : style.r);
    const mark = over(r, S.get(val(kid(pPr, 'rPr'), 'rStyle')).r, wordRun(kid(pPr, 'rPr'), this.T));
    if (p.pb && E.top && this.since && !this.brk) this.brk = 1;
    const env = { ...E, bg: p.bg || E.bg };
    const me = { line: new Line(this.B), r, env, cut: 0, x: null, notes: [] };
    // One paragraph may lie on two pages: then it is two blocks, the second going on where the first ends.
    const end = (more) => {
      const b = { p: 0, r: me.line.r };
      const q = { ...p };
      if (me.cut) { b.go = 1; q.sb = 0; q.fi = 0; } else if (label && (label.t || label.l.suff !== 'nothing')) {
        const lr = over(r, wordRun(kid(pPr, 'rPr'), this.T), { u: false, s: false }, label.l.r);
        b.n = own({ t: clean(label.t), f: this.fmt(lr, env), j: { right: 1, end: 1, center: 2 }[label.l.jc], s: { space: 1, nothing: 2 }[label.l.suff] });
      }
      if (more) { b.cut = 1; q.sa = 0; }
      if (me.drop) b.drop = me.drop;
      if (me.notes.length) b.notes = me.notes;
      me.line = new Line(this.B);
      me.notes = [];
      const look = b.r.length ? r : mark;
      // An endless paragraph goes in pieces, so that no page has to lay out all of it.
      const pieces = pieceBy(b.r, this.B.max.long);
      if (pieces.length < 2) return this.put(b, { p: q, r: look }, E, out);
      for (const [i, piece] of pieces.entries()) {
        const last = i === pieces.length - 1;
        const ok = this.put({ ...(i ? {} : b), r: piece, ...((i || b.go) && { go: 1 }), ...((!last || b.cut) && { cut: 1 }) }, { p: { ...q, ...(i && { sb: 0, fi: 0 }), ...(!last && { sa: 0 }) }, r: look }, E, out);
        if (ok === false) return false;
      }
    };
    me.break = (kind) => {
      if (!E.top) { if (E.row && kind === 2 && !me.line.r.length && !out.length) E.row.brk = 2; return; }
      if (kind === 2) {
        this.rendered = true;
        if (this.brk || (!this.since && !me.line.r.length)) return;
      }
      if (me.line.r.length || (kind === 1 && me.told && this.brk === 1)) { end(true); me.cut = 1; } // (one break right after another: an empty page)
      this.brk = kind;
      me.told = kind !== 2;
    };
    if (p.drop && !E.deep) {
      this.inline(x, me);
      this.dropped = { r: me.line.r, lines: p.drop };
      return;
    }
    if (this.dropped) { me.drop = this.dropped; this.dropped = null; }
    this.inline(x, me);
    // A field that never got as far as its result hides nothing after its own paragraph.
    while (this.fields.length && this.fields[this.fields.length - 1].at === 'told') this.fields.pop();
    let ok;
    if (me.told && !me.cut && !me.line.r.length) { // nothing but the break: the paragraph's own end stays above it
      const brk = this.brk;
      this.brk = 0;
      ok = end(false);
      this.brk = brk;
    } else if (!me.cut || me.line.r.length) ok = end(false);
    const sect = kid(pPr, 'sectPr');
    if (sect && E.top) { this.settle(out); E.section(sect, out.length); }
    return ok;
  }

  inline(x, me, link, deep = 0) {
    if (deep > 30) { this.B.more = true; return; }
    for (const c of x.k) {
      switch (c.n) {
        case 'r': this.run(c, me, link); break;
        case 'hyperlink': this.inline(c, me, this.link(me.env.P.links.get(c.a('id'))) ?? link, deep + 1); break;
        case 'fldSimple': {
          const f = this.field(c.a('instr') || '');
          if (f.fld) me.line.put(own({ fld: f.fld, f: this.fmt(this.look(kid(kid(c, 'r'), 'rPr'), me), me.env) })); else this.inline(c, me, this.link(f.url) ?? link, deep + 1);
          break;
        }
        case 'sdt': this.inline(kid(c, 'sdtContent') || NOTHING, me, link, deep + 1); break;
        case 'ins': case 'moveTo': case 'smartTag': case 'customXml': case 'dir': case 'bdo': this.inline(c, me, link, deep + 1); break;
        case 'AlternateContent': this.inline(choice(c), me, link, deep + 1); break;
        case 'oMath': case 'oMathPara': {
          const t = [];
          const get = (y) => { if (y.n === 't') t.push(y.t); y.k.forEach(get); };
          get(c);
          me.line.words(this.fmt(over(me.r, { font: 'Cambria Math', i: true }), me.env), t.join(''), link);
          break;
        }
        default:
      }
    }
  }
  look(rPr, me) {
    const d = wordRun(rPr, this.T);
    let s = this.styles.get(d.style ?? null).r;
    // Bold in the paragraph's style and in the words' style too: together they are not bold.
    for (const k of ['b', 'i', 'bCs', 'iCs', 'caps', 'small']) if (s[k] && me.r[k] && !this.styles.r[k]) s = { ...s, [k]: false };
    return over(me.r, s, d);
  }
  field(instr) {
    const m = /^\s*([a-z]+)\s*(?:"([^"]*)"|(\S*))?/i.exec(instr) || [];
    const k = (m[1] || '').toUpperCase();
    if (k === 'PAGE') return { fld: 1 };
    if (k === 'NUMPAGES') return { fld: 2 };
    if (k === 'SECTIONPAGES') return { fld: 3 };
    return k === 'HYPERLINK' ? { url: address(m[2] || m[3] || '') } : {};
  }
  sign(n) { const l = this.label.get(n); return l === undefined || l === n + 1 ? {} : { l: String(l) }; }
  run(x, me, link) {
    const r = this.look(kid(x, 'rPr'), me);
    if (r.hide) return;
    let f = -1;
    const F = () => (f < 0 ? (f = this.fmt(r, me.env)) : f);
    const each = (list) => {
      for (const c of list) {
        const fd = this.fields[this.fields.length - 1];
        if (c.n === 'fldChar') {
          const t = c.a('fldCharType');
          if (t === 'begin') { if (this.fields.length < 50) this.fields.push({ at: 'told', instr: '' }); } else if (fd && t === 'separate') {
            Object.assign(fd, this.field(fd.instr), { at: 'shown' });
            if (fd.fld) me.line.put({ fld: fd.fld, f: F() });
          } else if (fd && t === 'end') {
            if (fd.at === 'told') { const s = this.field(fd.instr); if (s.fld) me.line.put({ fld: s.fld, f: F() }); }
            this.fields.pop();
          }
          continue;
        }
        if (c.n === 'instrText') { if (fd && fd.instr.length < 4000) fd.instr += c.t; continue; }
        if (this.fields.some((y) => y.at === 'told' || y.fld)) { if (c.n === 'lastRenderedPageBreak') me.break(2); continue; }
        const url = link ?? this.link(this.fields.findLast((y) => y.url)?.url);
        switch (c.n) {
          case 't': me.line.words(F(), /symbol|wingdings|webdings/i.test(r.font || '') ? sign(c.t, r.font) : c.t, url); break;
          case 'tab': me.line.words(F(), '\t', url); break;
          case 'ptab': me.line.put({ tab: { center: 1, right: 2 }[c.a('alignment')] || 0, f: F() }); break;
          case 'cr': me.line.words(F(), '\n', url); break;
          case 'br':
            if (c.a('type') === 'page') me.break(1); else if (c.a('type') === 'column') me.break(3); else me.line.words(F(), '\n', url);
            break;
          case 'lastRenderedPageBreak': me.break(2); break;
          case 'noBreakHyphen': me.line.words(F(), '\u2011', url); break;
          case 'softHyphen': me.line.words(F(), '\u00ad', url); break;
          case 'sym': { const n = parseInt(c.a('char'), 16); if (n > 31 && n < 0xffff) me.line.words(F(), sign(String.fromCharCode(n), c.a('font')), url); break; }
          case 'footnoteReference': case 'endnoteReference': {
            const key = `${c.n[0]}${c.a('id')}`;
            if (!this.noteAt.has(key) && this.noteAt.size < 5000) this.noteAt.set(key, this.noteAt.size);
            const n = this.noteAt.get(key);
            if (n === undefined) { this.B.more = true; break; }
            // The number it shows: its place among those numbered. One whose sign was typed by hand shows only that.
            if (!this.label.has(n)) this.label.set(n, /^(1|true|on)$/.test(c.a('customMarkFollows') || '') ? '' : ++this.label.last);
            me.line.put({ n, ...this.sign(n), f: this.fmt({ ...r, va: 1 }, me.env) });
            me.notes.push(n);
            break;
          }
          case 'footnoteRef': case 'endnoteRef': if (me.env.note !== undefined) me.line.put({ n: me.env.note, ...this.sign(me.env.note), f: this.fmt({ ...r, va: 1 }, me.env) }); break;
          case 'drawing': for (const d of c.k) this.drawing(d, me); break;
          case 'pict': case 'object': this.old(c, me); break;
          case 'AlternateContent': each(choice(c).k); break;
          default:
        }
      }
    };
    each(x.k);
  }

  // ─── pictures, boxes and shapes ───
  drawing(d, me) {
    if (d.n !== 'inline' && d.n !== 'anchor') return;
    this.B.used.here = 0;
    const ext = kid(d, 'extent');
    const w = Math.min(4000, Math.max(1, emu(far(ext?.a('cx'), 9525 * 200))));
    const h = Math.min(4000, Math.max(1, emu(far(ext?.a('cy'), 9525 * 100))));
    const data = path(d, 'graphic', 'graphicData');
    const E = this.shapeEnv(me);
    const list = this.things(data?.k || NONE, E, 0, data?.a('uri') || '');
    if (!list.length) return;
    const o = { ...(list.length === 1 && !list[0].kids ? { ...list[0], x: undefined, y: undefined } : { kids: list }), w, h };
    const alt = clean(kid(d, 'docPr')?.a('descr') || '').slice(0, 300);
    if (alt) o.alt = alt;
    if (d.n === 'anchor') {
      const far = (k) => emu(num(d.a(k), 0));
      const pos = (n) => { const p = kid(d, n); const off = kid(p, 'posOffset'); return { from: p?.a('relativeFrom') || '', off: off ? emu(num(textOf(off), 0)) : 0, al: textOf(kid(p, 'align')) || undefined }; };
      const X = pos('positionH');
      const Y = pos('positionV');
      const wrap = d.k.find((c) => /^wrap/.test(c.n));
      const side = /^wrap(Square|Tight|Through)$/.test(wrap?.n || '');
      if (side && w < E.width * 0.8) o.fl = [X.al === 'right' || (!X.al && X.off > E.width / 3) ? 1 : 0, far('distL') || 8, far('distR') || 8, Math.max(0, Y.from === 'paragraph' ? Y.off : 0)];
      else if (wrap?.n !== 'wrapTopAndBottom' && !side) o.at = [X.from, X.off, X.al, Y.from, Y.off, Y.al, /^(1|true)$/.test(d.a('behindDoc') || '') ? 1 : 0];
      else o.row = X.al || 1;
    }
    me.line.put({ o: own(o) });
  }
  shapeEnv(me) {
    const W = this;
    return {
      T: { theme: this.T.theme, map: MAP }, P: me.env.P, pics: this.pics, B: this.B, width: this.width || 600, diagrams: me.env.diagrams,
      words(sp, body, style) {
        const F = { T: { theme: W.T.theme, map: MAP }, P: me.env.P, B: W.B, pics: W.pics };
        if (kid(sp, 'txBody')) { // in a diagram
          const c2 = colourIn(kid(style, 'fontRef'), F.T);
          const k = dmlWords(W, kid(sp, 'txBody'), F, [Array.from({ length: 9 }, () => ({ p: {}, r: own({ c: c2 || undefined, font: face(W.T.theme.minor.latin) }) }))]);
          return k.some((b) => b.r.length) ? { ...bodyLook(body), k } : undefined;
        }
        const box = kid(kid(sp, 'txbx'), 'txbxContent');
        if (!box) return undefined;
        if ((me.env.box || 0) >= W.B.max.nested) { W.B.more = true; return undefined; }
        const c = colourIn(kid(style, 'fontRef'), { theme: W.T.theme, map: MAP });
        const k = W.blocks(box.k, { P: me.env.P, diagrams: me.env.diagrams, deep: 1, box: (me.env.box || 0) + 1, r: c ? { c } : undefined });
        return k.length ? { ...bodyLook(body), k } : undefined;
      },
    };
  }
  things(list, E, deep, uri, xf = null) {
    const out = [];
    for (const x of list) {
      if (x.n === 'pic' || x.n === 'wsp' || x.n === 'sp') { const s = oneShape(x, E, xf); if (s) out.push(s); } else if (x.n === 'wgp' || x.n === 'wpc' || x.n === 'grpSp') { const g = groupOf(x, E, xf, deep, (k, F, dd, f) => this.things(k, F, dd, '', f)); if (g) out.push(g); } else if (x.n === 'chart' || /chart/i.test(uri)) out.push(chartOf(x, E, 10) || placeholder('Chart, can’t be shown here'));
      else if (x.n === 'relIds') out.push(diagram(x, E, deep) || placeholder('Diagram, can’t be shown here'));
      else if (x.n === 'AlternateContent') out.push(...this.things(choice(x).k, E, deep, uri, xf));
    }
    return out;
  }
  // The way of older Word versions, still used for embedded objects, watermarks and some text boxes.
  old(x, me) {
    let shape = null;
    let image = null;
    let box = null;
    const see = (y, deep) => {
      if (deep > 8) { this.B.more = true; return; }
      if (/^(shape|rect|roundrect|oval)$/.test(y.n) && !shape) shape = y;
      if (y.n === 'imagedata') image = image || y;
      if (y.n === 'txbxContent') { box = box || y; return; }
      y.k.forEach((k) => see(k, deep + 1));
    };
    see(x, 0);
    const css = shape?.a('style') || '';
    const size = (k) => { const m = new RegExp(`(?:^|;)\\s*${k}:\\s*(-?[\\d.]+)(pt|in|px|cm|mm)?`, 'i').exec(css); return m ? Math.min(4000, Math.max(1, num(m[1], 0) * { pt: 4 / 3, in: 96, px: 1, cm: 37.8, mm: 3.78 }[(m[2] || 'px').toLowerCase()])) : 0; };
    const w = round(size('width')) || 200;
    const h = round(size('height')) || 80;
    if (image) {
      const id = image.a('id');
      const r = me.env.P.to.get(id);
      me.line.put({ o: { p: r ? this.pics.add(r.target) : this.pics.add(null, me.env.P.outside.has(id) ? 'linked' : 'missing'), w, h } });
    } else if (box) {
      if ((me.env.box || 0) >= this.B.max.nested) { this.B.more = true; return; }
      const k = this.blocks(box.k, { P: me.env.P, diagrams: me.env.diagrams, deep: 1, box: (me.env.box || 0) + 1 });
      if (k.length) me.line.put({ o: { g: 'rect', w, h, tx: { in: [6, 4, 6, 4], k } } });
    } else if (x.n === 'object') me.line.put({ o: { ...placeholder('Embedded object, can’t be shown here'), w, h } });
  }

  // ─── tables ───
  table(x, E, out) {
    const nest = (E.nest || 0) + 1;
    if (nest > this.B.max.nested) { this.B.more = true; return; }
    const pr = kid(x, 'tblPr');
    const style = this.styles.get(val(pr, 'tblStyle') || this.styles.first.table);
    const L = { ...style.table, ...tableLook(pr, this.T) };
    L.bd = { ...style.table?.bd, ...L.bd };
    L.mar = { t: 0, l: 108, b: 0, r: 108, ...style.table?.mar, ...L.mar };
    const lk = kid(pr, 'tblLook');
    const bits = parseInt(lk?.a('val') || '04A0', 16) || 0;
    const flag = (n, bit) => (lk?.a(n) !== undefined ? /^(1|true)$/.test(lk.a(n)) : !!(bits & bit));
    const use = { firstRow: flag('firstRow', 0x20), lastRow: flag('lastRow', 0x40), firstCol: flag('firstColumn', 0x80), lastCol: flag('lastColumn', 0x100), h: !flag('noHBand', 0x200), v: !flag('noVBand', 0x400) };
    const rows = [];
    const collect = (y, deep) => {
      for (const c of y.k) {
        if (c.n === 'tr') { if (!kid(kid(c, 'trPr'), 'del')) rows.push(c); } else if (WRAPS.includes(c.n)) { if (deep < 10) collect(c, deep + 1); else this.B.more = true; }
      }
    };
    collect(x, 0);
    const cols = kids(kid(x, 'tblGrid'), 'gridCol').slice(0, 200).map((c) => px(num(c.a('w'), 0)));
    const cellsOf = (tr) => {
      const list = [];
      const get = (y, deep) => { for (const c of y.k) { if (c.n === 'tc') list.push(c); else if (WRAPS.includes(c.n)) { if (deep < 10) get(c, deep + 1); else this.B.more = true; } } };
      get(tr, 0);
      return list;
    };
    const tb = { cols, rows: [] };
    const starts = new Map(); // row -> its cells that may go on below, and the column each begins in
    const since = this.since;
    const open = new Map(); // a cell that goes on in the row below: column -> cell
    let brk = 0;
    let dropped = 0;
    rows.forEach((tr, i) => {
      if (dropped) return;
      const trPr = kid(tr, 'trPr');
      const hgt = kid(trPr, 'trHeight');
      const spans = [];
      const row = own({ h: hgt ? px(Math.min(20000, num(hgt.a('val'), 0))) || undefined : undefined, head: isOn(kid(trPr, 'tblHeader')) && i === tb.rows.length && tb.rows.every((r) => r.head) ? 1 : undefined, c: [] });
      const before = Math.min(60, num(val(trPr, 'gridBefore'), 0));
      let at = 0;
      const none = (n) => { if (n > 0) { row.c.push({ f: this.cells.add({}), ...(n > 1 && { cs: n }), k: [] }); at += n; } };
      none(before);
      const list = cellsOf(tr);
      const widths = [];
      list.forEach((tc, j) => {
        const cp = kid(tc, 'tcPr');
        const cs = Math.min(200, Math.max(1, num(val(cp, 'gridSpan'), 1)));
        const vm = kid(cp, 'vMerge');
        const goes = vm && vm.a('val') !== 'restart';
        const start = at;
        at += cs;
        widths.push(num(kid(cp, 'tcW')?.a('type') === 'dxa' ? kid(cp, 'tcW').a('w') : undefined, 0));
        if (goes && open.has(start)) { const o = open.get(start); o.rs = (o.rs || 1) + 1; return; }
        open.delete(start);
        if (!this.B.take('cells')) { dropped = 1; return; }
        const last = j === list.length - 1;
        const band = Math.max(1, L.band || 1);
        const bi = i - (use.firstRow ? 1 : 0);
        const conds = [
          use.h && bi >= 0 && (Math.floor(bi / band) % 2 ? 'band2Horz' : 'band1Horz'), use.v && (((j - (use.firstCol ? 1 : 0)) % 2 + 2) % 2 ? 'band2Vert' : 'band1Vert'),
          use.lastCol && last && 'lastCol', use.firstCol && !j && 'firstCol', use.lastRow && i === rows.length - 1 && 'lastRow', use.firstRow && !i && 'firstRow',
          use.firstRow && !i && use.firstCol && !j && 'nwCell', use.firstRow && !i && use.lastCol && last && 'neCell',
        ].map((k) => k && style.cond[k]).filter(Boolean);
        let bg = L.bg;
        const bd = { top: i ? L.bd.insideH : L.bd.top, bottom: i === rows.length - 1 ? L.bd.bottom : L.bd.insideH, left: j ? L.bd.insideV : L.bd.left, right: last ? L.bd.right : L.bd.insideV };
        let va;
        for (const c of conds) {
          if (c.bg !== undefined) bg = c.bg;
          if (c.va) va = c.va;
          for (const k of ['top', 'bottom', 'left', 'right']) if (c.bd[k] !== undefined) bd[k] = c.bd[k];
          if (c.bd.insideV !== undefined) { if (j) bd.left = c.bd.insideV; if (!last) bd.right = c.bd.insideV; }
        }
        const mine = shade(kid(cp, 'shd'), this.T);
        if (mine !== undefined) bg = mine;
        const e = edges(kid(cp, 'tcBorders'), this.T);
        for (const k of ['top', 'bottom', 'left', 'right']) if (e[k] !== undefined) bd[k] = e[k];
        const m = { ...L.mar, ...margins(kid(cp, 'tcMar')) };
        const dir = val(cp, 'textDirection');
        const b4 = ['top', 'right', 'bottom', 'left'].map((k) => bd[k] && bd[k].slice(0, 3)).map((b) => b || 0);
        const cell = own({
          f: this.cells.add(own({ bg: bg || undefined, bd: b4.some((b) => b) ? b4 : undefined, in: [px(m.t), px(m.r), px(m.b), px(m.l)], va: { center: 1, bottom: 2 }[val(cp, 'vAlign') || va], dir: /^(btLr|tbLrV)$/.test(dir) ? 2 : /^tbRl/.test(dir || '') ? 1 : undefined })),
          cs: cs > 1 ? cs : undefined, k: null,
        });
        const F = {
          P: E.P, diagrams: E.diagrams, deep: 1, nest, box: E.box, note: undefined, row: E.top ? row : undefined, bg: bg || E.bg,
          r: over(E.r, style.r, ...conds.map((c) => c.r)), p: over(style.p, ...conds.map((c) => c.p)),
        };
        cell.k = this.blocks(tc.k, F);
        if (E.top) this.since++;
        if (vm) { open.set(start, cell); spans.push([cell, start]); }
        row.c.push(cell);
      });
      if (row.brk && !tb.rows.length) { if (!this.brk && since) brk = 2; this.rendered = true; delete row.brk; }
      none(Math.min(60, num(val(trPr, 'gridAfter'), 0)));
      if (!cols.length && widths.every((w) => w > 0)) cols.push(...widths.map(px));
      if (row.brk) this.rendered = true;
      if (spans.length) starts.set(row, spans);
      tb.rows.push(row);
    });
    if (!tb.rows.length) return;
    const tw = kid(pr, 'tblW');
    if (tw?.a('type') === 'pct') tb.pct = Math.min(100, round(num(tw.a('w'), 5000) / (/%$/.test(tw.a('w') || '') ? 1 : 50)));
    if (cols.some((c) => !c)) tb.cols = [];
    if (isOn(kid(pr, 'bidiVisual'))) tb.rtl = 1;
    const al = { center: 1, right: 2, end: 2 }[L.jc];
    if (al) tb.al = al; else if (L.ind || nest === 1) tb.in = px((L.ind || 0) - (this.compat >= 15 ? 0 : L.mar.l));
    if (brk && E.top) this.brk = this.brk || brk;
    // (An endless table that doesn't say how wide its columns are: all the same, so that its pieces fit together.)
    if (E.top && !tb.cols.length && tb.rows.length > this.B.max.rows * 4) { const n = Math.min(200, Math.max(1, ...tb.rows.slice(0, 2000).map((r) => r.c.reduce((a, c) => a + (c.cs || 1), 0)))); tb.cols = Array.from({ length: n }, () => round((this.width || 600) / n)); }
    if (!E.top || !tb.cols.length || tb.rows.length <= this.B.max.rows * 1.5) return this.put({ tb }, null, E, out);
    // A long table goes in pieces, cut where no cell goes on in the row below; each knows the rows to repeat above it.
    const { rows: every, ...same } = tb;
    const heads = every.filter((r) => r.head);
    let part = [];
    let held = 0;
    let going = []; // [cell, column, rows it still goes on after this one]
    let on = 0;
    for (const [i, r] of every.entries()) {
      part.push(r);
      held = Math.max(held - 1, ...r.c.map((c) => (c.rs || 1) - 1), 0);
      going = going.map(([c, x, n]) => [c, x, n - 1]).concat((starts.get(r) || []).map(([c, x]) => [c, x, (c.rs || 1) - 1])).filter((g) => g[2] > 0);
      if (i < every.length - 1 && (part.length < this.B.max.rows || (held && part.length < this.B.max.rows * 3))) continue;
      if (held && i < every.length - 1) { // a cell over very many rows: it ends here and goes on, empty, in the next piece
        const next = every[i + 1];
        let x = 0;
        const its = next.c.map((c) => { while (going.some((g) => g[1] === x)) x += going.find((g) => g[1] === x)[0].cs || 1; const w = [x, c]; x += c.cs || 1; return w; });
        const on2 = going.map(([c, y, n]) => { c.rs -= n; if (c.rs < 2) delete c.rs; return [y, own({ f: c.f, cs: c.cs, rs: n > 1 ? n : undefined, k: [] })]; });
        next.c = [...its, ...on2].sort((p, q) => p[0] - q[0]).map((w) => w[1]);
        starts.set(next, [...(starts.get(next) || []), ...on2.map(([y, c]) => [c, y])]);
        going = [];
        held = 0;
      }
      if (this.put({ tb: { ...same, rows: part, ...(on && { on: 1, ...(heads.length && heads.length < 4 && { heads }) }) } }, null, E, out) === false) return false;
      part = [];
      on = 1;
    }
  }
}
// Runs of words in pieces of at most so many letters.
function pieceBy(r, most) {
  if (r.reduce((n, x) => n + (Array.isArray(x) ? x[1].length : 1), 0) <= most) return [r];
  const out = [[]];
  let n = 0;
  for (const x of r) {
    const words = Array.isArray(x) ? x[1] : null;
    for (let i = 0; i < (words ? words.length : 1);) {
      if (n >= most) { out.push([]); n = 0; }
      if (!words) { out[out.length - 1].push(x); n++; break; }
      let to = i + most - n;
      if (to < words.length) { const sp = words.lastIndexOf(' ', to); if (sp > i + 200) to = sp + 1; else if (/[\udc00-\udfff]/.test(words[to] || '')) to++; }
      out[out.length - 1].push([x[0], words.slice(i, to), ...x.slice(2)]);
      n += Math.min(to, words.length) - i;
      if (to < words.length) n = most;
      i = to;
    }
  }
  return out;
}
// What a style says beyond what the document says of itself.
const unlike = (r, base) => { const o = {}; for (const k of Object.keys(r)) if (r[k] !== base[k]) o[k] = r[k]; return o; };
const textOf = (x) => (x ? x.t.trim() : '');

function bodyLook(b) {
  const n = (k, d) => emu(num(b?.a(k), d));
  const fit = kid(b, 'normAutofit');
  return own({
    in: [n('lIns', 91440), n('tIns', 45720), n('rIns', 91440), n('bIns', 45720)],
    an: { ctr: 1, b: 2 }[b?.a('anchor')], mid: /^(1|true)$/.test(b?.a('anchorCtr') || '') ? 1 : undefined,
    nw: b?.a('wrap') === 'none' ? 1 : undefined, v: { vert: 1, eaVert: 1, wordArtVert: 1, vert270: 2 }[b?.a('vert')],
    cols: num(b?.a('numCol'), 1) > 1 ? Math.min(6, num(b.a('numCol'), 1)) : undefined, gap: num(b?.a('numCol'), 1) > 1 ? n('spcCol', 0) : undefined,
    fit: fit ? 1 : undefined,
  });
}
/*
 * One shape or picture: { x, y, w, h, r, fh, fv, g, adj, d, f, l, p, crop, tx }. xf turns the group's own measures into
 * those around it; inherit: { sp: [spPr…], at } from its placeholder.
 */
function oneShape(x, E, xf, inherit) {
  if (!E.B.take('here') || !E.B.take('shapes')) return null;
  const sp = kid(x, 'spPr');
  const at = place(kid(sp, 'xfrm') || NOTHING) || inherit?.at;
  const box = at ? (xf ? xf(at) : at) : null;
  const size = box ? { x: emu(box.x), y: emu(box.y), w: emu(box.w), h: emu(box.h), r: box.r, fh: box.fh ? 1 : undefined, fv: box.fv ? 1 : undefined } : {};
  const style = kid(x, 'style');
  if (x.n === 'pic') {
    const bf = kid(x, 'blipFill');
    const blip = kid(bf, 'blip');
    const look = painted(sp, style, E);
    const nv = path(x, 'nvPicPr', 'nvPr');
    const film = nv && nv.k.find((c) => /^(video|audio|quickTime)/.test(c.n));
    return own({ ...size, p: E.pics.of(blip, E.P), crop: crop(bf), o: seeThrough(blip), ...(look.g !== 'rect' && look.g !== 'path' && { g: look.g, adj: look.adj }), l: look.l, film: film ? (/^audio/.test(film.n) ? 'Sound' : 'Video') : undefined, alt: clean(path(x, 'nvPicPr', 'cNvPr')?.a('descr') || '').slice(0, 300) || undefined });
  }
  const look = painted(sp, style, E, inherit?.sp);
  const tx = E.words(x, kid(x, 'bodyPr') || path(x, 'txBody', 'bodyPr'), style);
  if (!look.f && !look.l && !tx) return null;
  return own({ ...size, ...look, tx });
}
function groupOf(x, E, xf, deep, inner) {
  if (deep >= E.B.max.nested * 2) { E.B.more = true; return null; }
  const pr = kid(x, 'grpSpPr');
  const xm = kid(pr, 'xfrm');
  const at = place(xm || NOTHING);
  const co = kid(xm, 'chOff');
  const ce = kid(xm, 'chExt');
  const F = { ...E };
  const g = fillOf(pr, E);
  if (g !== undefined) F.groupFill = g;
  if (!at) { const k = inner(x.k, F, deep + 1, xf); return k.length ? { x: 0, y: 0, w: E.w || 1, h: E.h || 1, kids: k } : null; }
  const out = xf ? xf(at) : at;
  const cw = far(ce?.a('cx'), at.w) || at.w || 1;
  const ch = far(ce?.a('cy'), at.h) || at.h || 1;
  const cx = far(co?.a('x'), at.x);
  const cy = far(co?.a('y'), at.y);
  const kx = out.w / cw || 0;
  const ky = out.h / ch || 0;
  const k = inner(x.k, F, deep + 1, (b) => ({ ...b, x: (b.x - cx) * kx, y: (b.y - cy) * ky, w: b.w * kx, h: b.h * ky }));
  return k.length ? own({ x: emu(out.x), y: emu(out.y), w: emu(out.w), h: emu(out.h), r: out.r, fh: out.fh ? 1 : undefined, fv: out.fv ? 1 : undefined, kids: k }) : null;
}
// SmartArt: what it looked like is kept as ordinary shapes in a part of its own.
function diagram(x, E, deep) {
  const d = E.diagrams && E.diagrams.get(E.P.to.get(x.a('dm'))?.target);
  if (!d || deep > 5) return null;
  const F = { ...E, P: d.P };
  const inner = (list, G, dd, xf) => {
    const out = [];
    for (const y of list) {
      if (y.n === 'sp') {
        const s = oneShape(y, G, xf);
        // Its words have a place of their own.
        const t = place(kid(y, 'txXfrm') || NOTHING);
        if (s && s.tx && t && !s.r) { const b = xf ? xf(t) : t; out.push({ ...s, tx: undefined }, own({ x: emu(b.x), y: emu(b.y), w: emu(b.w), h: emu(b.h), g: 'rect', tx: s.tx })); } else if (s) out.push(s);
      } else if (y.n === 'grpSp') { const g = groupOf(y, G, xf, dd, inner); if (g) out.push(g); }
    }
    return out;
  };
  const k = inner(path(d.root, 'drawing', 'spTree')?.k || NONE, F, deep + 1, null);
  return k.length ? { x: 0, y: 0, kids: k } : null;
}
// What a part draws from parts of its own: diagrams and charts, by their names.
async function diagrams(B, P) {
  const out = await charts(B, P);
  const drawn = P.all.filter((r) => r.type === 'diagramDrawing');
  const n = (t) => (/(\d+)\.xml$/.exec(t) || [])[1];
  for (const d of P.all.filter((r) => r.type === 'diagramData').slice(0, 50)) {
    const r = drawn.find((y) => n(y.target) === n(d.target)) || (drawn.length === 1 ? drawn[0] : null);
    const xml = r && (await B.part(r.target));
    if (xml) out.set(d.target, { root: tree(xmlText(xml), B), P: await pointers(B, r.target) });
  }
  return out;
}

// ─── charts: from the values kept beside them, never from the workbook inside ───
const CHART = { barChart: 'bar', lineChart: 'line', pieChart: 'pie', doughnutChart: 'ring' };
async function charts(B, P) {
  const out = new Map();
  for (const r of P.all) {
    if (r.type !== 'chart' || out.has(r.target)) continue;
    if (!B.take('charts')) break;
    const xml = await B.part(r.target);
    if (!xml) continue;
    const Q = await pointers(B, r.target);
    const o = typed(Q, 'themeOverride'); // colours that came along from another file
    const its = o && path(tree(xmlText(await B.part(o.target)), B), 'themeOverride', 'clrScheme');
    out.set(r.target, { chart: kid(tree(xmlText(xml), B), 'chartSpace'), P: Q, colors: its ? schemeOf(its) : null });
  }
  return out;
}
const said = (x, n, or) => { const k = kid(x, n); return k ? isOn(k) : or; };
const real = (s) => { const n = Number(s); return typeof s === 'string' && s.trim() && Number.isFinite(n) && Math.abs(n) < 1e100 ? n : null; };
// The words or numbers kept for a series, its name or the categories: { v: [string or null …], fmt, num }
function stored(x, B) {
  const from = x && x.k.find((c) => /^(str|num|multiLvlStr)(Ref|Lit)$/.test(c.n));
  const c = from && (/Lit$/.test(from.n) ? from : from.k.find((y) => /Cache$/.test(y.n)));
  if (!c) return null;
  const pts = kids(kid(c, 'lvl') || c, 'pt');
  const n = Math.max(0, Math.round(num(val(c, 'ptCount'), pts.length)));
  if (n > B.max.chart || !B.take('points', n)) { B.more = true; return null; }
  const v = new Array(n).fill(null);
  for (const p of pts) { const i = num(p.a('idx'), -1); if (Number.isInteger(i) && i >= 0 && i < n) v[i] = clean(textOf(kid(p, 'v'))).slice(0, 300); }
  return { v, fmt: (kid(c, 'formatCode')?.t || '').slice(0, 200) || undefined, num: /^num/.test(from.n) };
}
// The sixth colour of the theme is the last: the next ones are those again, darker and then lighter.
function accent(i, T) {
  const c = T.theme.colors[`accent${(i % 6) + 1}`];
  const by = [null, [0.6, 0], [0.8, 0.2], [0.8, 0], [0.6, 0.4], [0.5, 0]][Math.floor(i / 6) % 6];
  if (!by) return c;
  const s = toHsl(rgb(c));
  s[2] = one(s[2] * by[0] + by[1]);
  return written(fromHsl(s));
}
/*
 * { chart: { k: 'bar' | 'line' | 'pie' | 'ring', h: lying bars, st: 1 on top of each other | 2 as parts of 100%, cats, catFmt, xs,
 *   s: [{ n, v, fmt, c, l, pc, out, mark, sm, lb }], x, y: axes, title, lg, bg, line, plot, gap, over, hole, turn, blank } }
 * or null: a kind that isn't drawn (3D, several kinds in one, areas, dots…) or one without its values.
 */
function chartOf(x, E, size) {
  const its = E.diagrams && E.diagrams.get(E.P.to.get(x.a('id'))?.target);
  if (!its || !its.chart) return null;
  const B = E.B;
  const T = its.colors ? { theme: { ...E.T.theme, colors: { ...E.T.theme.colors, ...its.colors } }, map: E.T.map } : E.T;
  const F = { ...E, T, P: its.P };
  const c = kid(its.chart, 'chart');
  const plot = kid(c, 'plotArea');
  const kinds = plot ? plot.k.filter((y) => /Chart$/.test(y.n)) : NONE;
  const k = kinds.length === 1 && CHART[kinds[0].n];
  if (!k || kid(c, 'view3D')) return null;
  const g = kinds[0];
  const ink = T.theme.colors[T.map.tx1 || 'dk1'] || '#000000';
  const look = (txPr, base) => ({ ...base, ...lookOf(dmlRun(path(txPr, 'p', 'pPr', 'defRPr'), F)) });
  const lookOf = (r) => own({ sz: r.sz ? round((r.sz * 4) / 3) : undefined, c: r.c, b: r.b === undefined ? undefined : r.b ? 1 : 0, i: r.i ? 1 : undefined, ff: r.font });
  const base = look(kid(its.chart, 'txPr'), { sz: round((size * 4) / 3), c: ink, ff: face(T.theme.minor.latin) || 'Calibri' });
  const words = (t, more, auto) => {
    if (!t) return undefined;
    const rich = path(t, 'tx', 'rich');
    if (!rich) { const s = stored(kid(t, 'tx'), B)?.v.filter(Boolean).join(' ') || auto; return s ? { t: s, f: look(kid(t, 'txPr'), { ...base, ...more }) } : undefined; }
    const first = kid(rich, 'p');
    const r = kids(first, 'r')[0];
    const s = kids(rich, 'p').slice(0, 10).map((p) => p.k.map((y) => (y.n === 'br' ? '\n' : y.n === 'r' || y.n === 'fld' ? kid(y, 't')?.t || '' : '')).join('')).join('\n');
    return s.trim() ? { t: clean(s).slice(0, 1000), f: { ...base, ...more, ...lookOf(dmlRun(path(first, 'pPr', 'defRPr'), F)), ...lookOf(dmlRun(kid(r, 'rPr'), F)) }, rot: turned(kid(rich, 'bodyPr')) } : undefined;
  };
  const turned = (b) => { const r = b && num(b.a('rot'), undefined); return r === undefined || Math.abs(r) > 54e5 ? undefined : Math.round(r / 6e4); };
  // undefined: says nothing; 0: none
  const paint = (sp) => { const f = fillOf(sp, F); return f === undefined ? undefined : f === null ? 0 : f.c || (f.g ? f.g[f.g.length >> 1][1] : undefined); };
  const line = (sp) => { const l = kid(sp, 'ln'); return !l ? undefined : kid(l, 'noFill') ? 0 : lineOf(l, null, F); };
  const labels = (d) => {
    if (!d) return undefined;
    if (said(d, 'delete', false)) return 0;
    const nf = kid(d, 'numFmt');
    const o = own({
      v: said(d, 'showVal', false) ? 1 : undefined, p: said(d, 'showPercent', false) ? 1 : undefined, c: said(d, 'showCatName', false) ? 1 : undefined, s: said(d, 'showSerName', false) ? 1 : undefined,
      at: val(d, 'dLblPos'), fmt: nf && !/^(1|true)$/.test(nf.a('sourceLinked') || '') ? (nf.a('formatCode') || '').slice(0, 200) : undefined, sep: textOf(kid(d, 'separator')).slice(0, 5) || undefined, f: look(kid(d, 'txPr'), base),
    });
    for (const y of kids(d, 'dLbl').slice(0, 2000)) {
      const i = num(val(y, 'idx'), -1);
      const t = path(y, 'tx', 'rich') && words(y, {});
      if (said(y, 'delete', false)) (o.no = o.no || []).push(i); else if (t) (o.own = o.own || {})[i] = t.t.slice(0, 200);
    }
    return o.v || o.p || o.c || o.s || o.own ? o : 0;
  };
  const all = labels(kid(g, 'dLbls'));
  const vary = said(g, 'varyColors', k === 'pie' || k === 'ring');
  const sers = kids(g, 'ser');
  if (sers.length > 255) return null;
  let cats = null;
  let many = 0;
  const s = [];
  for (const [j, y] of sers.entries()) {
    const v = stored(kid(y, 'val'), B);
    if (!v) return null; // (its values are only in the workbook, or missing: without them the others would tell something else)
    cats = cats || stored(kid(y, 'cat'), B);
    if ((many += v.v.length) > B.max.chart) { B.more = true; return null; }
    const i = Math.max(0, Math.round(num(val(y, 'idx'), j)));
    const sp = kid(y, 'spPr');
    const edge = line(sp);
    const auto = accent(i, T);
    const o = { n: stored(kid(y, 'tx'), B)?.v[0] || clean(textOf(path(y, 'tx', 'v'))).slice(0, 300) || `Series ${j + 1}`, v: v.v.map(real), fmt: v.fmt, c: k === 'line' ? (edge === 0 ? 0 : edge?.c || auto) : paint(sp) ?? auto, l: edge || undefined };
    if (k === 'line') {
      const m = kid(y, 'marker');
      const sym = val(m, 'symbol');
      if (said(g, 'marker', false) ? sym !== 'none' : sym && sym !== 'none') o.mark = own({ g: sym && sym !== 'auto' ? sym : undefined, sz: num(val(m, 'size'), 5), c: paint(kid(m, 'spPr')) ?? (o.c || auto), l: line(kid(m, 'spPr')) || undefined });
      if (said(y, 'smooth', false)) o.sm = 1;
    } else {
      const each = {};
      if (vary && (k !== 'bar' || sers.length === 1)) v.v.forEach((_, n) => { if (n < 2000) each[n] = accent(n, T); });
      const out = {};
      const all1 = num(val(y, 'explosion'), 0);
      for (const d of kids(y, 'dPt').slice(0, 2000)) {
        const n = num(val(d, 'idx'), -1);
        const f = paint(kid(d, 'spPr'));
        if (n >= 0 && f !== undefined) each[n] = f;
        if (!o.l) o.l = line(kid(d, 'spPr')) || undefined; // (the thin line between slices is kept with each of them)
        if (n >= 0 && kid(d, 'explosion')) out[n] = num(val(d, 'explosion'), 0);
      }
      if (Object.keys(each).length && !(k !== 'bar' && paint(sp) !== undefined && !kids(y, 'dPt').length)) o.pc = each;
      if (all1) o.out = all1;
      if (Object.keys(out).length) o.outs = out;
    }
    const lb = labels(kid(y, 'dLbls')) ?? all;
    if (lb) o.lb = lb;
    s.push(own(o));
  }
  if (!s.length || !s.some((y) => y.v.some((v) => v !== null))) return null;
  const axis = (a) => {
    if (!a) return undefined;
    const sc = kid(a, 'scaling');
    const nf = kid(a, 'numFmt');
    const grid = kid(a, 'majorGridlines');
    const at = (n) => real(val(sc, n));
    return own({
      min: at('min') ?? undefined, max: at('max') ?? undefined, step: real(val(a, 'majorUnit')) ?? undefined, rev: val(sc, 'orientation') === 'maxMin' ? 1 : undefined, off: said(a, 'delete', false) ? 1 : undefined,
      fmt: nf && !/^(1|true)$/.test(nf.a('sourceLinked') || '') ? (nf.a('formatCode') || '').slice(0, 200) : undefined, f: look(kid(a, 'txPr'), base), rot: turned(kid(kid(a, 'txPr'), 'bodyPr')),
      title: words(kid(a, 'title'), { b: 1 }, 'Axis Title'), grid: grid ? line(kid(grid, 'spPr')) ?? { w: 1, c: '#d9d9d9' } : undefined, line: line(kid(a, 'spPr')), lab: val(a, 'tickLblPos'), far: val(a, 'crosses') === 'max' ? 1 : undefined,
      skip: num(val(a, 'tickLblSkip'), undefined), mid: val(a, 'crossBetween') === 'midCat' ? 1 : undefined,
    });
  };
  const mine = kids(g, 'axId').map((y) => y.a('val'));
  const axisOf = (...n) => { const l = plot.k.filter((y) => n.includes(y.n)); return l.find((y) => mine.includes(val(y, 'axId'))) || l[0]; };
  const cat = axisOf('catAx', 'dateAx');
  const value = axisOf('valAx');
  if (kid(kid(value, 'scaling'), 'logBase')) return null;
  const o = { k, cats: cats ? cats.v.map((v) => v ?? '') : undefined, catFmt: cats?.num ? cats.fmt || 'General' : undefined, d04: cats?.num && said(its.chart, 'date1904', false) ? 1 : undefined, s };
  if (k === 'bar' || k === 'line') {
    const gr = val(g, 'grouping');
    if (k === 'bar' && val(g, 'barDir') === 'bar') o.h = 1;
    if (gr === 'stacked' || gr === 'percentStacked') o.st = gr === 'stacked' ? 1 : 2;
    if (k === 'bar') { o.gap = Math.min(500, Math.max(0, num(val(g, 'gapWidth'), 150))); o.over = Math.min(100, Math.max(-100, num(val(g, 'overlap'), 0))); }
    o.x = axis(cat);
    o.y = axis(value);
    // Days that aren't evenly apart stand where they belong.
    if (k === 'line' && cat?.n === 'dateAx' && cats?.num) { const d = cats.v.map(real); if (d.length > 1 && d.every((v, i) => v !== null && (!i || v > d[i - 1]))) { const all2 = d[d.length - 1] - d[0]; o.xs = d.map((v) => Math.round(((v - d[0]) / all2) * 1e4) / 1e4); } }
  } else { o.turn = num(val(g, 'firstSliceAng'), 0); if (k === 'ring') o.hole = Math.min(90, Math.max(10, num(val(g, 'holeSize'), 50))); }
  const big = { sz: round(base.sz * 1.2) };
  if (kid(c, 'title')) o.title = words(kid(c, 'title'), big, s.length === 1 ? s[0].n : 'Chart Title'); else if (s.length === 1 && !said(c, 'autoTitleDeleted', false) && kid(sers[0], 'tx')) o.title = { t: s[0].n, f: { ...base, ...big } };
  const lg = kid(c, 'legend');
  if (lg) o.lg = own({ at: { b: 'b', t: 't', l: 'l' }[val(lg, 'legendPos')] || 'r', f: look(kid(lg, 'txPr'), base), no: kids(lg, 'legendEntry').filter((y) => said(y, 'delete', false)).slice(0, 300).map((y) => num(val(y, 'idx'), -1)) });
  const sp = kid(its.chart, 'spPr');
  Object.assign(o, { bg: paint(sp), line: line(sp), plot: paint(kid(plot, 'spPr')), blank: { zero: 1, span: 2 }[val(c, 'dispBlanksAs')] });
  return { chart: own(o) };
}

const PAGE = { w: 816, h: 1056 };
function sectionOf(x, W) {
  const sz = kid(x, 'pgSz');
  const m = kid(x, 'pgMar');
  const side = (k, d) => px(num(m?.a(k), d));
  const at = (v, d) => Math.min(4000, Math.max(100, px(num(v, 0)) || d));
  const cols = kid(x, 'cols');
  const count = Math.min(8, Math.max(1, num(cols?.a('num'), 1)));
  const each = kids(cols, 'col').slice(0, 8).map((c) => [px(num(c.a('w'), 0)), px(num(c.a('space'), 0))]);
  const refs = (n) => Object.fromEntries(kids(x, n).slice(0, 6).map((r) => [r.a('type') || 'default', r.a('id')]));
  const pn = kid(x, 'pgNumType');
  const bd = kid(x, 'pgBorders');
  return own({
    type: val(x, 'type') || 'nextPage', w: at(sz?.a('w'), PAGE.w), h: at(sz?.a('h'), PAGE.h),
    mt: side('top', 1440), mr: side('right', 1440), mb: side('bottom', 1440), ml: side('left', 1440) + side('gutter', 0), hd: side('header', 720), ft: side('footer', 720),
    cols: count > 1 ? (each.length === count && !/^(1|true)$/.test(cols.a('equalWidth') ?? '0') && each.every((c) => c[0] > 0) ? { n: count, each } : { n: count, gap: px(num(cols.a('space'), 720)) }) : undefined,
    sep: count > 1 && /^(1|true)$/.test(cols.a('sep') || '') ? 1 : undefined,
    first: isOn(kid(x, 'titlePg')) ? 1 : undefined, headRefs: refs('headerReference'), footRefs: refs('footerReference'),
    no: num(pn?.a('start'), undefined), how: pn?.a('fmt'), rtl: isOn(kid(x, 'bidi')) ? 1 : undefined,
    frame: bd ? [...['top', 'right', 'bottom', 'left'].map((k) => edge(kid(bd, k), W.T) || 0), bd.a('offsetFrom') === 'page' ? 1 : 0] : undefined,
  });
}

async function wordModel(B, main) {
  const P = await pointers(B, main);
  const xmlOf = async (type, max) => { const r = typed(P, type); return r ? xmlText(await B.part(r.target, max)) : ''; };
  const T = { theme: readTheme(await xmlOf('theme'), B) };
  const styles = new Styles(tree(await xmlOf('styles'), B), T);
  const numbers = new Numbers(tree(await xmlOf('numbering'), B), styles);
  const kinds = fontKinds(tree(await xmlOf('fontTable'), B));
  const settings = kid(tree(await xmlOf('settings'), B), 'settings');
  const W = new Word(B, T, styles, numbers);
  const compat = kids(kid(settings, 'compat'), 'compatSetting').find((c) => c.a('name') === 'compatibilityMode');
  W.compat = num(compat?.a('val'), 12);
  const xml = xmlText(await B.part(main, B.max.main));
  if (!xml) return null;
  const blocks = [];
  const sections = [];
  let from = 0;
  const E = {
    P, diagrams: await diagrams(B, P), deep: 0, top: true,
    section(x, to) {
      if (sections.length >= 2000) { B.more = true; sections[sections.length - 1].to = to; return; }
      const s = sectionOf(x, W);
      sections.push({ from, to, ...s });
      from = to;
      W.width = s.w - s.ml - s.mr;
    },
  };
  let last = null;
  let ok = true;
  let background = null;
  const root = tree(xml, B, 'body', (x) => {
    if (x.n === 'sectPr') last = x;
    else if (W.block(x, E, blocks) === false) { ok = false; return false; }
  });
  W.settle(blocks);
  if (W.dropped) W.dropped = null;
  if (!kid(root, 'document')) return null;
  if (isOn(kid(settings, 'displayBackgroundShape'))) background = hex(path(root, 'document', 'background')?.a('color'));
  if (from < blocks.length || !sections.length) E.section(last || NOTHING, blocks.length);
  if (!ok) B.more = true;

  // Headers and footers: each part once; a section without one has the one before it. One that names its own, which isn't in
  // the file, has none, and that is said.
  const files = [];
  const at = new Map();
  const load = async (id) => {
    const r = P.to.get(id);
    if (!r || !/^(header|footer)$/.test(r.type) || !B.parts.has(r.target.toLowerCase())) { B.more = true; return undefined; }
    if (!at.has(r.target)) {
      if (files.length >= 200) { B.more = true; return undefined; }
      at.set(r.target, files.length);
      files.push([]);
      const Q = await pointers(B, r.target);
      const t = tree(xmlText(await B.part(r.target)), B);
      W.fields = [];
      files[at.get(r.target)] = W.blocks((kid(t, 'hdr') || kid(t, 'ftr') || NOTHING).k, { P: Q, diagrams: await diagrams(B, Q), deep: 1 });
    }
    return at.get(r.target);
  };
  const even = isOn(kid(settings, 'evenAndOddHeaders'));
  let head = {};
  let foot = {};
  for (const s of sections) {
    const own2 = async (refs, was) => { const o = { ...was }; for (const k of ['default', 'first', 'even']) { if (!(k in refs)) continue; const i = await load(refs[k]); if (i === undefined) delete o[k]; else o[k] = i; } return o; };
    head = await own2(s.headRefs, head);
    foot = await own2(s.footRefs, foot);
    delete s.headRefs;
    delete s.footRefs;
    const use = (o) => own({ d: o.default, f: s.first ? o.first ?? -1 : undefined, e: even ? o.even ?? -1 : undefined });
    s.head = use(head);
    s.foot = use(foot);
  }

  // Notes, only those the text names, numbered in the order it names them.
  const notes = [];
  for (const [type, letter, tag] of [['footnotes', 'f', 'footnote'], ['endnotes', 'e', 'endnote']]) {
    if (![...W.noteAt.keys()].some((k) => k[0] === letter)) continue;
    const r = typed(P, type);
    const Q = r ? await pointers(B, r.target) : null;
    if (r) tree(xmlText(await B.part(r.target)), B, type, (x) => {
      const n = W.noteAt.get(`${letter}${x.a('id')}`);
      if (x.n === tag && n !== undefined) notes[n] = W.blocks(x.k, { P: Q, deep: 1, note: n });
    });
  }
  if ([...W.noteAt.values()].some((n) => !notes[n])) B.more = true; // a note the text names isn't there
  // Nothing in it that could be drawn, or only words that Word hides: said in words (docpages.js), not with a white page.
  const there = (b) => b.tb || b.n || b.r.length;
  if (!blocks.some(there) && !files.some((f) => f.some(there))) return { problem: B.more ? 'damaged' : 'empty' };
  const model = {
    kind: 'word', sections, blocks, parts: files, notes: Array.from(notes, (n) => n || []), fmts: W.fmts.list, paras: W.paras.list, cells: W.cells.list,
    links: W.links, kinds, tab: px(num(val(settings, 'defaultTabStop'), 720)) || 48, rendered: W.rendered, pics: await W.pics.look(),
  };
  if (background && background !== '#ffffff') model.bg = background;
  return model;
}

// ─── words in a drawing (PowerPoint's own, and those in a diagram) ───
const theme = (v, T) => { const m = /^\+(mj|mn)-(lt|ea|cs)$/.exec(v || ''); return m ? T.theme[m[1] === 'mj' ? 'major' : 'minor'][{ lt: 'latin', ea: 'ea', cs: 'cs' }[m[2]]] : v; };
function dmlRun(x, E) {
  if (!x) return {};
  const on = (k) => { const v = x.a(k); return v === undefined ? undefined : /^(1|true)$/.test(v); };
  const f = fillOf(x, E);
  const bg = kid(x, 'highlight');
  const base = num(x.a('baseline'), undefined);
  const sz = num(x.a('sz'), undefined);
  const u = x.a('u');
  return own({
    sz: sz && Math.min(4000, Math.max(1, sz / 100)), b: on('b'), i: on('i'),
    u: u === undefined ? undefined : u === 'none' ? false : /^(dot|dash)/.test(u) ? 2 : u === 'dbl' ? 3 : 1,
    s: x.a('strike') === undefined ? undefined : x.a('strike') !== 'noStrike',
    c: f ? f.c || (f.g && f.g[0][1]) : undefined, bg: bg ? colourIn(bg, E.T) || undefined : undefined,
    font: face(theme(kid(x, 'latin')?.a('typeface'), E.T)), fontCs: face(theme(kid(x, 'cs')?.a('typeface'), E.T)),
    caps: x.a('cap') === undefined ? undefined : { all: 1, small: 2 }[x.a('cap')] || 0,
    va: base === undefined ? undefined : base > 0 ? 1 : base < 0 ? 2 : 0, ls: num(x.a('spc'), undefined),
  });
}
function dmlPara(x, E) {
  if (!x) return {};
  const space = (k) => { const s = kid(x, k); const pt = kid(s, 'spcPts'); const pc = kid(s, 'spcPct'); return pt ? [1, num(pt.a('val'), 0) / 75] : pc ? [0, share(pc.a('val'), 0) / 1e5] : undefined; };
  const n = (k) => { const v = num(x.a(k), undefined); return v === undefined ? undefined : emu(v); };
  const bu = x.k.find((c) => /^bu(None|Char|AutoNum|Blip)$/.test(c.n));
  const size = kid(x, 'buSzPct') || kid(x, 'buSzPts');
  return own({
    al: x.a('algn'), il: n('marL'), ir: n('marR'), fi: n('indent'), rtl: x.a('rtl') === undefined ? undefined : /^(1|true)$/.test(x.a('rtl')),
    ls: space('lnSpc'), sb: space('spcBef'), sa: space('spcAft'),
    bu: !bu ? undefined : bu.n === 'buNone' ? 0 : bu.n === 'buChar' ? { t: bu.a('char') || '•' } : bu.n === 'buBlip' ? { t: '•' } : { num: bu.a('type') || 'arabicPeriod', from: Math.max(1, num(bu.a('startAt'), 1)) },
    bf: kid(x, 'buFont') ? face(theme(kid(x, 'buFont').a('typeface'), E.T)) : kid(x, 'buFontTx') ? null : undefined,
    bc: kid(x, 'buClr') ? colourIn(kid(x, 'buClr'), E.T) : kid(x, 'buClrTx') ? null : undefined,
    bs: size ? (size.n === 'buSzPct' ? share(size.a('val'), 1e5) / 1e5 : undefined) : undefined,
    tabs: kid(x, 'tabLst') ? kids(kid(x, 'tabLst'), 'tab').slice(0, 40).map((t) => [emu(num(t.a('pos'), 0)), { ctr: 1, r: 2, dec: 2 }[t.a('algn')] || 0, 0]) : undefined,
  });
}
// A list of nine levels, as { p, r } each. Read once for each theme it is used with.
function levels(x, E) {
  if (!x) return NONE;
  const seen = (E.T.seen = E.T.seen || new WeakMap());
  if (seen.has(x)) return seen.get(x);
  const all = kid(x, 'defPPr');
  const out = Array.from({ length: 9 }, (_, i) => { const l = kid(x, `lvl${i + 1}pPr`); return { p: { ...dmlPara(all, E), ...dmlPara(l, E) }, r: { ...dmlRun(kid(all, 'defRPr'), E), ...dmlRun(kid(l, 'defRPr'), E) } }; });
  seen.set(x, out);
  return out;
}
const COUNT = { arabic: 'decimal', alphaLc: 'lowerLetter', alphaUc: 'upperLetter', romanLc: 'lowerRoman', romanUc: 'upperRoman', arabicDb: 'decimal', arabic1: 'arabicAlpha', arabic2: 'arabicAbjad' };
function autoNumber(n, type) {
  const m = /^(arabic1|arabic2|arabicDb|arabic|alphaLc|alphaUc|romanLc|romanUc)(ParenBoth|ParenR|Period|Plain|Minus)?/.exec(type) || [];
  const t = counted(n, COUNT[m[1]] || 'decimal');
  return m[2] === 'ParenBoth' ? `(${t})` : m[2] === 'ParenR' ? `${t})` : m[2] === 'Plain' ? t : m[2] === 'Minus' ? `${t}-` : `${t}.`;
}
// M: what keeps the looks. lists: the levels that count, the farthest first. more: { r, p } on top of them (a table's look).
function dmlWords(M, body, E, lists, more = {}) {
  const out = [];
  const bp = kid(body, 'bodyPr');
  const fit = kid(bp, 'normAutofit');
  const scale = fit ? Math.min(1, Math.max(0.1, share(fit.a('fontScale'), 1e5) / 1e5)) : 1;
  const less = fit ? Math.min(0.5, share(fit.a('lnSpcReduction'), 0) / 1e5) : 0;
  const counts = [];
  for (const x of kids(body, 'p')) {
    if (!M.B.take('blocks')) break;
    const pPr = kid(x, 'pPr');
    const lvl = Math.min(8, Math.max(0, num(pPr?.a('lvl'), 0)));
    const p = Object.assign({}, ...lists.map((l) => l[lvl]?.p), more.p, dmlPara(pPr, E));
    const base = Object.assign({}, ...lists.map((l) => l[lvl]?.r), more.r, dmlRun(kid(pPr, 'defRPr'), E));
    const line = new Line(M.B, M.B.max.long);
    const fmt = (r, words) => {
      const cs = rightToLeft(words || '');
      return M.fmts.add(own({
        ff: (cs && r.fontCs) || r.font || 'Calibri', sz: round(((r.sz || 18) * scale * 4) / 3), b: r.b ? 1 : undefined, i: r.i ? 1 : undefined, u: r.u || undefined, s: r.s ? 1 : undefined,
        c: r.c || undefined, bg: r.bg, caps: r.caps || undefined, va: r.va || undefined, ls: r.ls ? round(r.ls / 75) : undefined,
      }));
    };
    let first = null;
    const each = (list) => {
      for (const c of list) {
        if (c.n === 'AlternateContent') { each(choice(c).k); continue; }
        if (c.n === 'm') { const t = []; const get = (y) => { if (y.n === 't') t.push(y.t); y.k.forEach(get); }; get(c); line.words(fmt({ ...base, font: 'Cambria Math' }), t.join('')); continue; }
        if (c.n !== 'r' && c.n !== 'br' && c.n !== 'fld') continue;
        const rp = kid(c, 'rPr');
        const r = { ...base, ...dmlRun(rp, E) };
        let link;
        const h = kid(rp, 'hlinkClick');
        const url = h && E.P.links.get(h.a('id'));
        if (url) { link = M.link(url); r.c = E.T.theme.colors[E.T.map.hlink || 'hlink'] || r.c; r.u = r.u || 1; }
        const t = c.n === 'br' ? '\n' : (kid(c, 't')?.t || '').replace(/\u000b/g, '\n');
        first = first || r;
        if (c.n === 'fld' && /^slidenum$/i.test(c.a('type') || '')) line.put({ fld: 1, f: fmt(r) }); else line.words(fmt(r, t), t, link);
      }
    };
    each(x.k);
    const mark = first || { ...base, ...dmlRun(kid(x, 'endParaRPr'), E) };
    const size = ((mark.sz || 18) * scale * 4) / 3;
    const gap = (s) => (!s ? undefined : round(s[0] ? s[1] * scale : s[1] * size * 1.2) || undefined);
    const b = { p: 0, r: line.r };
    if (p.bu && line.r.length) {
      let t = p.bu.t;
      if (p.bu.num) {
        const was = counts[lvl];
        const n = was && was[1] === p.bu.num && was[2] === p.bu.from ? was[0] + 1 : p.bu.from;
        counts[lvl] = [n, p.bu.num, p.bu.from];
        t = autoNumber(n, p.bu.num);
      } else { t = sign(t, p.bf); counts.length = Math.min(counts.length, lvl); }
      counts.length = Math.min(counts.length, lvl + 1);
      b.n = { t: clean(t).slice(0, 20), f: fmt({ ...mark, u: false, s: false, va: 0, bg: undefined, c: p.bc || mark.c, sz: (mark.sz || 18) * (p.bs || 1), ...(p.bf && !/symbol|wingdings|webdings/i.test(p.bf) && { font: p.bf }) }) };
    } else if (line.r.length) counts.length = Math.min(counts.length, lvl);
    const ls = p.ls ? (p.ls[0] ? [1, round(p.ls[1] * scale)] : [0, Math.round((p.ls[1] - less) * 1e3) / 1e3]) : less ? [0, 1 - less] : undefined;
    b.p = M.paras.add(own({
      al: { ctr: 'center', r: 'end', just: 'justify', justLow: 'justify', dist: 'justify', thaiDist: 'justify' }[p.al], // (PowerPoint, unlike Word, means the real right)
      il: p.il || undefined, ir: p.ir || undefined, fi: p.fi || undefined, sb: out.length ? gap(p.sb) : undefined, sa: gap(p.sa), lh: ls, rtl: p.rtl ? 1 : undefined, tabs: p.tabs && p.tabs.length ? p.tabs : undefined, f: fmt(mark),
    }));
    if (p.rtl && (p.al === 'r' || p.al === 'l')) { const q = { ...M.paras.list[b.p] }; if (p.al === 'l') q.al = 'end'; else delete q.al; b.p = M.paras.add(q); }
    out.push(b);
  }
  return out;
}

// ─── PowerPoint ───
class Deck {
  constructor(B) {
    this.B = B;
    this.links = [];
    this.fmts = new Looks(B);
    this.paras = new Looks(B);
    this.cells = new Looks(B);
    this.pics = new Pictures(B);
    this.layers = [];
    this.parts = new Map();
  }
}
Deck.prototype.link = Word.prototype.link;

const KIND = { ctrTitle: 'title', title: 'title', subTitle: 'body', dt: 'dt', ftr: 'ftr', sldNum: 'sldNum' };
const kindOf = (t) => KIND[t] || 'body';
const holder = (x) => { const nv = x.k.find((c) => /^nv\w*Pr$/.test(c.n)); const ph = path(nv, 'nvPr', 'ph'); return ph ? { type: ph.a('type') || 'obj', idx: ph.a('idx') } : null; };
function holders(root) {
  const out = [];
  const see = (x, deep) => { for (const c of x.k) { const h = c.n === 'grpSp' || c.n === 'spTree' ? null : holder(c); if (h) out.push({ ...h, x: c }); else if (deep < 8 && c.n === 'grpSp') see(c, deep + 1); } };
  see(kid(kid(root, 'cSld'), 'spTree') || NOTHING, 0);
  return out;
}

async function slidesModel(B, main) {
  const M = new Deck(B);
  const P = await pointers(B, main);
  const pres = kid(tree(xmlText(await B.part(main)), B), 'presentation');
  if (!pres) return null;
  const sz = kid(pres, 'sldSz');
  const W = Math.min(51206400, Math.max(914400, num(sz?.a('cx'), 9144000)));
  const H = Math.min(51206400, Math.max(914400, num(sz?.a('cy'), 6858000)));
  const ids = kids(kid(pres, 'sldIdLst'), 'sldId').map((x) => P.to.get(x.a(':id')));
  const styles = new Map();
  const ts = typed(P, 'tableStyles');
  if (ts) for (const s of kids(kid(tree(xmlText(await B.part(ts.target)), B), 'tblStyleLst'), 'tblStyle').slice(0, 200)) styles.set(s.a('styleId'), s);
  const said = kid(pres, 'defaultTextStyle');

  // A master or layout, read once: { x: its root, P, T, up: the layout's master, holders, layer }
  const load = async (target, tag, up) => {
    if (!target) return null;
    if (M.parts.has(target)) return M.parts.get(target);
    if (M.parts.size > 400) { B.more = true; return null; }
    const Q = await pointers(B, target);
    const x = kid(tree(xmlText(await B.part(target)), B), tag);
    const o = { x, P: Q, holders: x ? holders(x) : [], up: null };
    M.parts.set(target, o);
    if (!x) return o;
    if (up) {
      const m = await load(typed(Q, 'slideMaster')?.target, 'sldMaster', false);
      o.up = m === o ? null : m; // (one that names itself would go round for ever)
      o.T = tinted(x, o.up?.T);
    } else {
      const th = typed(Q, 'theme');
      const m = kid(x, 'clrMap');
      const map = { ...MAP };
      if (m) for (const k of ['bg1', 'tx1', 'bg2', 'tx2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink']) if (OFFICE[m.a(k)]) map[k] = m.a(k);
      o.T = { theme: readTheme(th ? xmlText(await B.part(th.target)) : '', B), map };
    }
    o.diagrams = await diagrams(B, Q);
    o.layer = M.layers.length;
    M.layers.push([]);
    M.layers[o.layer] = things(o, false);
    return o;
  };
  const tinted = (x, T) => {
    T = T || { theme: readTheme('', B), map: MAP };
    const m = path(x, 'clrMapOvr', 'overrideClrMapping');
    if (!m) return T;
    const map = { ...T.map };
    for (const k of Object.keys(map)) if (OFFICE[m.a(k)]) map[k] = m.a(k);
    return { theme: T.theme, map };
  };
  // What is under a slide's or a layout's placeholder: the one of the same number or kind, then the master's.
  const under = (o, h) => {
    if (!h) return [];
    const out = [];
    const lay = o.up;
    if (!lay) return [];
    const find = (list, byIdx) => (byIdx && h.idx !== undefined && list.find((p) => p.idx === h.idx)) || list.find((p) => p.type === h.type) || list.find((p) => kindOf(p.type) === kindOf(h.type));
    // (A slide's own often says only its number: what kind it is stands in the layout.)
    if (lay.up) { const a = find(lay.holders, true); if (a) out.push(a); if (a && h.type === 'obj') h = a; const m = find(lay.up.holders, false); if (m) out.push(m); } else { const m = find(lay.holders, false); if (m) out.push(m); }
    return out;
  };
  const masterOf = (o) => (o.up ? o.up.up || o.up : o);

  // The shapes of one part, in the order they lie on each other. withHolders: a slide's own; a layout's are only places.
  function things(o, withHolders) {
    const E = { T: o.T, P: o.P, pics: M.pics, B, w: emu(W), h: emu(H), diagrams: o.diagrams };
    const master = masterOf(o);
    const tx = kid(master.x, 'txStyles');
    const words = (h, chain) => (sp, _, style) => {
      const body = kid(sp, 'txBody');
      if (!body) return undefined;
      const kind = h && kindOf(h.type === 'obj' && chain[0] ? chain[0].type : h.type);
      const lists = h ? [levels(said, E), levels(kid(tx, kind === 'title' ? 'titleStyle' : kind === 'body' ? 'bodyStyle' : 'otherStyle'), E)] : [levels(said, E)];
      for (const c of [...chain].reverse()) lists.push(levels(path(c.x, 'txBody', 'lstStyle'), E));
      const c = colourIn(kid(style, 'fontRef'), E.T);
      const ref = kid(style, 'fontRef')?.a('idx');
      const more = Array.from({ length: 9 }, () => ({ p: {}, r: own({ c: c || undefined, font: ref ? face(E.T.theme[ref === 'major' ? 'major' : 'minor'].latin) : undefined }) }));
      lists.push(more, levels(kid(body, 'lstStyle'), E));
      const plain = Array.from({ length: 9 }, () => ({ p: {}, r: own({ c: E.T.theme.colors[E.T.map.tx1], font: face(E.T.theme.minor.latin), fontCs: face(E.T.theme.minor.cs) }) }));
      const k = dmlWords(M, body, E, [plain, ...lists]);
      if (!k.some((b) => b.r.length)) return undefined;
      const look = Object.assign({}, ...[...chain.map((y) => path(y.x, 'txBody', 'bodyPr')).reverse(), kid(body, 'bodyPr')].filter(Boolean).map((b) => bodySaid(b)));
      return { ...bodyLook({ a: (n) => look[n], k: look.fit ? [{ n: 'normAutofit', a: () => undefined, k: NONE }] : NONE }), k };
    };
    E.words = words(null, []);
    const frame = (x, xf) => {
      const at0 = place(kid(x, 'xfrm') || NOTHING) || boxFor(under(o, holder(x)));
      const at = at0 && (xf ? xf(at0) : at0);
      if (!at || !B.take('here') || !B.take('shapes')) return null;
      const box = { x: emu(at.x), y: emu(at.y), w: emu(at.w), h: emu(at.h) };
      const data = path(x, 'graphic', 'graphicData');
      for (const c of data?.k || NONE) {
        const y = c.n === 'AlternateContent' ? choice(c).k[0] || NOTHING : c;
        if (y.n === 'tbl') { const t = slideTable(y, E); return t && { ...box, tbl: t }; }
        if (y.n === 'relIds') { const d = diagram(y, { ...E, words: words(null, []) }, 0); return { ...box, ...(d ? { kids: d.kids } : placeholder('Diagram, can’t be shown here')) }; }
        if (y.n === 'chart') return { ...box, ...(chartOf(y, E, 18) || placeholder('Chart, can’t be shown here')) };
        if (y.n === 'oleObj') { const pic = kid(y, 'pic'); const s = pic && oneShape(pic, E, null); return { ...box, ...(s && s.p !== undefined ? { p: s.p, crop: s.crop } : placeholder('Embedded object, can’t be shown here')) }; }
      }
      return { ...box, ...placeholder(`${/chart/i.test(data?.a('uri') || '') ? 'Chart' : 'Object'}, can’t be shown here`) };
    };
    const list = (nodes, F, deep, xf) => {
      const out = [];
      for (const x of nodes) {
        const h = holder(x);
        if (h && !withHolders) continue;
        if (path(x.k.find((c) => /^nv\w*Pr$/.test(c.n)), 'cNvPr') && /^(1|true)$/.test(path(x.k.find((c) => /^nv\w*Pr$/.test(c.n)), 'cNvPr').a('hidden') || '')) continue;
        if (x.n === 'sp' || x.n === 'cxnSp' || x.n === 'pic') {
          const chain = under(o, h);
          const s = oneShape(x, { ...F, words: words(h, chain) }, xf, h ? { sp: chain.map((c) => kid(c.x, 'spPr')).filter(Boolean), at: boxFor(chain) || anywhere(h, out.length) } : null);
          if (s && s.w !== undefined) out.push(s);
        } else if (x.n === 'graphicFrame') { const s = frame(x, xf); if (s) out.push(s); } else if (x.n === 'grpSp') { const g = groupOf(x, F, xf, deep, list); if (g) out.push(g); } else if (x.n === 'AlternateContent') out.push(...list(choice(x).k, F, deep, xf));
      }
      return out;
    };
    return list(path(o.x, 'cSld', 'spTree')?.k || NONE, E, 0, null);
  }
  const boxFor = (chain) => { for (const c of chain) { const at = place(path(c.x, 'spPr', 'xfrm') || kid(c.x, 'xfrm') || NOTHING); if (at) return at; } return null; };
  // A file without places (some programs leave them out): the title above, the rest below it, so no words are lost.
  const anywhere = (h, i) => (kindOf(h.type) === 'title' ? { x: W * 0.06, y: H * 0.06, w: W * 0.88, h: H * 0.17 } : kindOf(h.type) === 'body' ? { x: W * 0.06, y: H * (i > 1 ? 0.6 : 0.27), w: W * 0.88, h: H * (i > 1 ? 0.35 : 0.63) } : { x: W * 0.8, y: H * 0.92, w: W * 0.16, h: H * 0.06 });

  function slideTable(x, E) {
    const pr = kid(x, 'tblPr');
    const id = textOf(kid(pr, 'tableStyleId'));
    const st = styles.get(id);
    const on = (k) => /^(1|true)$/.test(pr?.a(k) || '');
    const T = E.T;
    const dk = T.theme.colors[T.map.tx1];
    const lt = T.theme.colors[T.map.bg1];
    const part = (k) => {
      const s = kid(st, k);
      if (!s) return null;
      const tx = kid(s, 'tcTxStyle');
      const tc = kid(s, 'tcStyle');
      const bd = {};
      for (const b of kid(tc, 'tcBdr')?.k || NONE) bd[b.n] = borderOf(kid(b, 'ln') || (kid(b, 'lnRef') ? { a: () => undefined, k: [], n: 'ln' } : null), E, kid(b, 'lnRef'));
      const ref = kid(tc, 'fillRef');
      return { r: own({ b: tx?.a('b') === 'on' ? true : undefined, i: tx?.a('i') === 'on' ? true : undefined, c: tx ? colour(tx.k.find((c) => /Clr$/.test(c.n)), T) || undefined : undefined }), bg: fillOf(kid(tc, 'fill'), E)?.c ?? (ref ? colourIn(ref, T) : undefined), bd };
    };
    let look;
    if (st) look = Object.fromEntries(['wholeTbl', 'band1H', 'band2H', 'band1V', 'band2V', 'firstRow', 'lastRow', 'firstCol', 'lastCol'].map((k) => [k, part(k)]));
    else if (/^\{5C22544A-7EE6-4342-B048-85BDC9FD1C3A\}$/i.test(id)) { // the look every new table has, often only named
      const a = T.theme.colors.accent1;
      const light = (n) => written(rgb(a).map((c) => curved(linear(c) * n + 1 - n)));
      const w = [1.33, 'solid', lt];
      const head = { r: { b: true, c: lt }, bg: a, bd: {} };
      look = { wholeTbl: { r: { c: dk }, bg: light(0.2), bd: { left: w, right: w, top: w, bottom: w, insideH: w, insideV: w } }, band1H: { r: {}, bg: light(0.4), bd: {} }, firstRow: { ...head, bd: { bottom: [4, 'solid', lt] } }, lastRow: head, firstCol: head, lastCol: head };
    } else if (/^\{5940675A-B579-460E-94D1-54222C63F5DA\}$/i.test(id)) { const w = [1.33, 'solid', dk]; look = { wholeTbl: { r: {}, bd: { left: w, right: w, top: w, bottom: w, insideH: w, insideV: w } } }; } else look = {};
    const base = [Array.from({ length: 9 }, () => ({ p: {}, r: { c: dk, font: face(T.theme.minor.latin), fontCs: face(T.theme.minor.cs) } })), levels(said, E)];
    const trs = kids(x, 'tr').slice(0, 2000);
    if (kids(x, 'tr').length > 2000) B.more = true;
    const tb = { cols: kids(kid(x, 'tblGrid'), 'gridCol').slice(0, 200).map((c) => emu(num(c.a('w'), 0))), rows: [], rtl: on('rtl') ? 1 : undefined };
    trs.forEach((tr, i) => {
      const row = { h: emu(num(tr.a('h'), 0)) || undefined, c: [] };
      const tcs = kids(tr, 'tc').slice(0, 200);
      if (kids(tr, 'tc').length > 200) B.more = true;
      tcs.forEach((tc, j) => {
        if (/^(1|true)$/.test(tc.a('hMerge') || '') || /^(1|true)$/.test(tc.a('vMerge') || '') || !B.take('here') || !B.take('cells')) return;
        const bi = i - (on('firstRow') ? 1 : 0);
        const conds = [look.wholeTbl, on('bandRow') && bi >= 0 && look[bi % 2 ? 'band2H' : 'band1H'], on('bandCol') && look[j % 2 ? 'band2V' : 'band1V'], on('lastCol') && j === tcs.length - 1 && look.lastCol, on('firstCol') && !j && look.firstCol, on('lastRow') && i === trs.length - 1 && look.lastRow, on('firstRow') && !i && look.firstRow].filter(Boolean);
        const cp = kid(tc, 'tcPr');
        let bg;
        const bd = {};
        const lastR = i === trs.length - 1;
        const lastC = j === tcs.length - 1;
        for (const c of conds) {
          if (c.bg) bg = c.bg;
          const whole = c === look.wholeTbl;
          const at = (k, inner, edge) => { const b = whole && !edge ? c.bd[inner] : c.bd[k]; if (b !== undefined) bd[k] = b; };
          at('top', 'insideH', !i); at('bottom', 'insideH', lastR); at('left', 'insideV', !j); at('right', 'insideV', lastC);
        }
        const mine = fillOf(cp ? { ...cp, k: cp.k.filter((c) => FILLS.has(c.n)) } : null, E);
        if (mine !== undefined) bg = mine && (mine.c || (mine.g && mine.g[0][1]));
        for (const [k, n] of [['top', 'lnT'], ['bottom', 'lnB'], ['left', 'lnL'], ['right', 'lnR']]) { const l = kid(cp, n); if (l) { const b = borderOf(l, E); if (b !== undefined) bd[k] = b; } }
        const m = (k, d) => emu(num(cp?.a(k), d));
        const b4 = ['top', 'right', 'bottom', 'left'].map((k) => bd[k] || 0);
        const cs = Math.min(200, num(tc.a('gridSpan'), 1));
        const rs = Math.min(trs.length - i, num(tc.a('rowSpan'), 1));
        row.c.push(own({
          f: M.cells.add(own({ bg: bg || undefined, bd: b4.some((b) => b) ? b4 : undefined, in: [m('marT', 45720), m('marR', 91440), m('marB', 45720), m('marL', 91440)], va: { ctr: 1, b: 2 }[cp?.a('anchor')], dir: { vert: 1, vert270: 2 }[cp?.a('vert')] })),
          cs: cs > 1 ? cs : undefined, rs: rs > 1 ? rs : undefined, k: dmlWords(M, kid(tc, 'txBody'), E, base, { r: Object.assign({}, ...conds.map((c) => c.r)) }),
        }));
      });
      tb.rows.push(own(row));
    });
    return tb.rows.length ? own(tb) : null;
  }

  // The nearest background: the slide's own, its layout's, its master's.
  const back = (o, T) => {
    for (let at = o; at; at = at.up) {
      const bg = path(at.x, 'cSld', 'bg');
      if (!bg) continue;
      const E = { T, P: at.P, pics: M.pics, B };
      const pr = kid(bg, 'bgPr');
      if (pr) return fillOf(pr, E) || undefined;
      const ref = kid(bg, 'bgRef');
      const ph = colourIn(ref, T);
      const idx = num(ref?.a('idx'), 0);
      const f = idx > 1000 ? T.theme.bgs[idx - 1001] : T.theme.fills[idx - 1];
      return (f && f.n !== 'blipFill' && fillOf(f, E, { ...T, ph })) || (ph ? { c: ph } : undefined);
    }
    return undefined;
  };

  const slides = [];
  for (const r of ids) {
    if (slides.length >= B.max.slides || Date.now() > B.until) { B.more = true; break; }
    const its = r && r.type === 'slide' ? await B.part(r.target) : null;
    const Q = its && (await pointers(B, r.target));
    const x = its && kid(tree(xmlText(its), B), 'sld');
    B.used.here = 0;
    if (!x) { B.more = true; slides.push({ bad: 1, layers: [], shapes: [] }); continue; } // a slide that can't be read keeps its place
    const up = await load(typed(Q, 'slideLayout')?.target, 'sldLayout', true);
    const o = { x, P: Q, up: up && up.x ? up : null, holders: [], diagrams: await diagrams(B, Q) };
    o.T = tinted(x, up?.T);
    const shows = (y) => !/^(0|false)$/.test(y?.a('showMasterSp') ?? '1');
    const layers = [];
    if (o.up && shows(x)) { if (o.up.up && o.up.up.x && shows(o.up.x)) layers.push(o.up.up.layer); layers.push(o.up.layer); }
    slides.push(own({ bg: back(o, o.T) || { c: o.T.theme.colors[o.T.map.bg1] }, layers: layers.filter((i) => i !== undefined && M.layers[i].length), shapes: things(o, true), hidden: /^(0|false)$/.test(x.a('show') || '1') ? 1 : undefined }));
  }
  if (!slides.length) return ids.length ? null : { problem: 'empty' };
  return { kind: 'slides', w: emu(W), h: emu(H), of: ids.length, from: num(pres.a('firstSlideNum'), 1), slides, layers: M.layers, fmts: M.fmts.list, paras: M.paras.list, cells: M.cells.list, links: M.links, kinds: {}, tab: 96, pics: await M.pics.look() };
}
function borderOf(ln, E, ref) {
  if (!ln) return undefined;
  if (!ln.k.length && !ref) return undefined;
  if (kid(ln, 'noFill')) return null;
  const l = lineOf(ln, ref, E);
  return l ? [l.w, l.d === 'dot' ? 'dotted' : l.d === 'dash' ? 'dashed' : 'solid', l.c.slice(0, 7)] : undefined;
}
const BODY = ['lIns', 'tIns', 'rIns', 'bIns', 'anchor', 'anchorCtr', 'wrap', 'vert', 'numCol', 'spcCol'];
function bodySaid(b) {
  const o = {};
  for (const k of BODY) if (b.a(k) !== undefined) o[k] = b.a(k);
  const f = b.k.find((c) => /Autofit$/i.test(c.n));
  if (f) o.fit = f.n === 'normAutofit';
  return o;
}

module.exports = { read, picture, LIMITS, sniff };

async function read(file, { limits } = {}) {
  const R = await open(file);
  try {
    if (!R.size) return { problem: 'empty' };
    const head = await R.at(0, 8);
    let parts;
    let o;
    let cut = false;
    if (head.toString('hex') === OLD_HEAD) { // a file of Office 97 to 2003, or the wrapping of a newer one with a password
      const max = { ...LIMITS, ...limits };
      if (R.size > max.old) return { problem: 'big' };
      const bytes = await R.at(0, R.size);
      o = Old.translate(bytes, { ms: max.ms * 0.6, chars: max.main });
      if (o.problem) return o;
      parts = oldParts(o.parts, Old.blips(bytes));
      cut = o.more;
    } else {
      parts = head.toString('latin1', 0, 2) === 'PK' ? await zipParts(R) : null;
      o = parts && (await ooxml(R, parts));
    }
    if (!o || !['docx', 'pptx'].includes(o.format)) return { problem: 'damaged' };
    const B = new Budget(R, parts, limits);
    B.more = cut;
    const model = await (o.format === 'docx' ? wordModel : slidesModel)(B, o.main);
    if (!model) return { problem: 'damaged' };
    if (model.problem) return model;
    if (B.more) model.more = true;
    return model;
  } finally {
    await R.close();
  }
}
