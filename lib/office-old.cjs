/*
 * Word and PowerPoint files as Office 97 to 2003 wrote them (.doc, .ppt). They are put into the words of the newer kind
 * (.docx, .pptx), in memory, and lib/office-view.cjs then reads that like any other file: with the same limits, into the
 * same model. Written from Microsoft's published descriptions ([MS-CFB], [MS-DOC], [MS-PPT], [MS-ODRAW]).
 *
 *   translate(bytes, { ms, chars })  -> { format: 'docx' | 'pptx', main, parts: Map(name -> Buffer), more }
 *                                       or { problem: 'locked' | 'old' | 'damaged' | 'empty' }
 *   blips(bytes)(name)               -> the bytes of one picture, by the name a part has (old/<stream>/<where>.<kind>)
 *
 * This file: the small file system inside, the drawings and pictures both kinds share. office-doc.cjs: Word;
 * office-ppt.cjs: PowerPoint.
 *
 * Every file is a stranger's: nothing in it is trusted to be where it says. Every read outside a stream gives 0, every
 * chain is followed once around at most, macros and embedded objects are never looked into, and nothing is fetched.
 */
'use strict';

const HEAD = Buffer.from('d0cf11e0a1b11ae1', 'hex');
const NONE = Buffer.alloc(0);
const u8 = (b, o) => (o >= 0 && o < b.length ? b[o] : 0);
const u16 = (b, o) => (o >= 0 && o + 2 <= b.length ? b.readUInt16LE(o) : 0);
const i16 = (b, o) => (o >= 0 && o + 2 <= b.length ? b.readInt16LE(o) : 0);
const u32 = (b, o) => (o >= 0 && o + 4 <= b.length ? b.readUInt32LE(o) : 0);
const i32 = (b, o) => (o >= 0 && o + 4 <= b.length ? b.readInt32LE(o) : 0);
const wide = (b, o, n) => (o >= 0 && n > 0 && o < b.length ? b.toString('utf16le', o, Math.min(b.length, o + n * 2) & ~0) : '');

// ─── the small file system in the file ───
// name -> its bytes, of the streams at the top. cut: something of one of them isn't there.
function streams(b) {
  if (b.length < 512 || !b.subarray(0, 8).equals(HEAD)) return null;
  const shift = u16(b, 30);
  if (shift !== 9 && shift !== 12) return null;
  const S = 1 << shift;
  const last = Math.ceil(b.length / S);
  const sector = (n) => (n < last ? b.subarray((n + 1) * S, (n + 2) * S) : NONE);
  const fat = [];
  const seenTable = new Set();
  const table = (n) => { if (n < last && !seenTable.has(n)) { seenTable.add(n); fat.push(sector(n)); } else if (n < 0xfffffffa) fat.push(NONE); };
  for (let i = 0; i < 109; i++) { const n = u32(b, 76 + i * 4); if (n < 0xfffffffa) table(n); }
  const seen = new Set();
  for (let n = u32(b, 68); n < last && !seen.has(n);) {
    seen.add(n);
    const d = sector(n);
    for (let o = 0; o + 4 < S; o += 4) if (u32(d, o) < 0xfffffffa) table(u32(d, o));
    n = d.length === S ? u32(d, S - 4) : 0xfffffffe;
  }
  const per = S / 4;
  const next = (n) => { const t = fat[Math.floor(n / per)]; const o = (n % per) * 4; return t && o + 4 <= t.length ? t.readUInt32LE(o) : 0xfffffffe; };
  const out = { cut: false, all: new Map() };
  // The sectors of a chain; one that comes back to where it was ends there.
  const chain = (first, size = Infinity) => {
    const list = [];
    const been = new Set();
    let got = 0;
    for (let n = first; n < last && !been.has(n) && got < size; n = next(n)) { been.add(n); const s = sector(n); if (!s.length) break; list.push(s); got += s.length; }
    if (size !== Infinity && got < size) out.cut = true;
    return Buffer.concat(list).subarray(0, size === Infinity ? undefined : size);
  };
  const dir = chain(u32(b, 48));
  const entry = (i) => {
    const p = i * 128;
    if (p + 128 > dir.length) return null;
    const n = Math.min(64, Math.max(2, u16(dir, p + 64)));
    return { kind: dir[p + 66], name: dir.toString('utf16le', p, p + n - 2), left: u32(dir, p + 68), right: u32(dir, p + 72), child: u32(dir, p + 76), first: u32(dir, p + 116), size: u32(dir, p + 120) };
  };
  const root = entry(0);
  if (!root || root.kind !== 5) return null;
  let small = null;
  let smallTable = null;
  const read = (e) => {
    if (e.size >= u32(b, 56)) return chain(e.first, Math.min(e.size, b.length));
    small = small || chain(root.first);
    smallTable = smallTable || chain(u32(b, 60));
    const list = [];
    const been = new Set();
    for (let n = e.first; list.length * 64 < e.size && !been.has(n) && (n + 1) * 64 <= small.length; n = n * 4 + 4 <= smallTable.length ? u32(smallTable, n * 4) : 0xfffffffe) { been.add(n); list.push(small.subarray(n * 64, (n + 1) * 64)); }
    if (list.length * 64 < e.size) out.cut = true;
    return Buffer.concat(list).subarray(0, e.size);
  };
  const done = new Set([0]);
  for (const todo = [root.child]; todo.length;) {
    const i = todo.pop();
    if (done.has(i)) continue;
    done.add(i);
    const e = entry(i);
    if (!e || (e.kind !== 1 && e.kind !== 2)) continue;
    if (!out.all.has(e.name)) out.all.set(e.name, e);
    todo.push(e.left, e.right);
  }
  out.has = (n) => out.all.has(n);
  out.get = (n) => { const e = out.all.get(n); if (!e || e.kind !== 2) return NONE; return (e.bytes = e.bytes || read(e)); };
  return out;
}

// ─── what is written: the newer kind's XML ───
const esc = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const NS = 'xmlns:w="w" xmlns:r="r" xmlns:a="a" xmlns:p="p" xmlns:wp="wp" xmlns:pic="pic" xmlns:wps="wps" xmlns:wpg="wpg"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
class Out {
  constructor({ ms = 6000, chars = 40e6 } = {}) { this.parts = new Map(); this.until = Date.now() + ms; this.chars = chars; this.more = false; this.steps = 0; this.names = new Map(); }
  // false: no time or room left; what there is so far counts.
  on(n = 0) {
    this.chars -= n;
    if (this.chars < 0 || (!(++this.steps & 255) && Date.now() > this.until)) { this.chars = Math.min(this.chars, -1); this.more = true; return false; }
    return true;
  }
  part(name, xml) { this.parts.set(name.toLowerCase(), Buffer.isBuffer(xml) ? xml : Buffer.from(xml)); }
  rels(of, list) {
    const cut = of.lastIndexOf('/') + 1;
    this.part(`${of.slice(0, cut)}_rels/${of.slice(cut)}.rels`, `<Relationships>${list.join('')}</Relationships>`);
  }
}
// The relationships of one part, as they are asked for.
class Rels {
  constructor() { this.list = []; this.at = new Map(); }
  add(type, target, outside) {
    const k = `${type}|${target}`;
    if (!this.at.has(k)) { this.at.set(k, `r${this.list.length + 1}`); this.list.push(`<Relationship Id="${this.at.get(k)}" Type="${REL}${type}" Target="${esc(outside ? target : `/${target}`)}"${outside ? ' TargetMode="External"' : ''}/>`); }
    return this.at.get(k);
  }
}

// ─── records: PowerPoint's own and those of drawings are made alike ───
const rec = (b, o) => (o >= 0 && o + 8 <= b.length ? { v: b[o] & 15, i: b.readUInt16LE(o) >> 4, t: b.readUInt16LE(o + 2), o: o + 8, end: Math.min(b.length, o + 8 + b.readUInt32LE(o + 4)), cut: o + 8 + b.readUInt32LE(o + 4) > b.length } : null);
let heard = null; // the Out of the file being translated: told when a record is cut off, or when there are too many
function* recs(b, o, end) {
  for (let n = 0; o + 8 <= end; n++) {
    const r = n < 2e5 ? rec(b, o) : null;
    if (!r) { if (heard) heard.more = true; return; }
    if (r.end > end) { r.end = end; r.cut = true; }
    if (r.cut && heard) heard.more = true;
    yield r;
    o = r.end;
  }
}
const find = (b, r, t, i) => { if (r) for (const x of recs(b, r.o, r.end)) if (x.t === t && (i === undefined || x.i === i)) return x; return null; };

// ─── pictures ───
const BLIP = { 0xf01a: 'emf', 0xf01b: 'wmf', 0xf01c: 'pict', 0xf01d: 'jpg', 0xf01e: 'png', 0xf01f: 'dib', 0xf029: 'tif', 0xf02a: 'jpg' };
// A picture's part: its name says where it lies, so that it is only read when somebody looks at it.
const blipName = (from, b, o) => { const r = rec(b, o); return r && BLIP[r.t] ? `old/${from}/${o}.${BLIP[r.t]}` : null; };
function blip(b, o) {
  const r = rec(b, o);
  const kind = r && BLIP[r.t];
  if (!kind) return null;
  if (kind === 'emf') { const e = Buffer.alloc(48); e[0] = 1; e.write(' EMF', 40, 'latin1'); return e; } // (only its kind is told: it can't be shown)
  if (kind === 'wmf' || kind === 'pict') return Buffer.alloc(48);
  const d = b.subarray(r.o + (r.i & 1 ? 33 : 17), r.end);
  if (kind !== 'dib') return d;
  if (d.length > 64 * 1048576) return Buffer.alloc(48); // (more than is ever shown)
  // A picture as Windows has it in memory: the head a file has is put before it.
  const size = u32(d, 0);
  const bits = size === 12 ? u16(d, 10) : u16(d, 14);
  const used = size === 12 ? 0 : u32(d, 32);
  const table = bits <= 8 ? (used && used <= 256 ? used : 1 << bits) * (size === 12 ? 3 : 4) : size === 40 && u32(d, 16) === 3 ? 12 : 0;
  const h = Buffer.alloc(14);
  h.write('BM', 0, 'latin1');
  h.writeUInt32LE(14 + d.length, 2);
  h.writeUInt32LE((14 + size + table) >>> 0, 10);
  return Buffer.concat([h, d]);
}
const FROM = { d: 'Data', w: 'WordDocument', p: 'Pictures', q: 'PowerPoint Document', t: '0Table', u: '1Table' };
// name -> the bytes of that picture, or null.
function blips(bytes) {
  let box;
  return (name) => {
    const m = /^old\/([dwpqtu])\/(\d{1,10})\.[a-z]{3,4}$/.exec(name);
    if (!m) return null;
    if (box === undefined) box = streams(bytes);
    return box ? blip(box.get(FROM[m[1]]), Number(m[2])) : null;
  };
}
// The drawing group's store of pictures: a list, by the number shapes name them by. b, own: the stream the store is in;
// from, stream: the one most of the pictures lie in.
function store(b, group, own, from, stream) {
  const out = [];
  const s = find(b, group, 0xf001);
  if (s) for (const x of recs(b, s.o, s.end)) {
    if (out.length >= 5000) { if (heard) heard.more = true; break; }
    if (x.t === 0xf007) {
      const at = x.o + 36 + u8(b, x.o + 33);
      const away = u32(b, x.o + 28);
      out.push((at + 8 <= x.end && blipName(own, b, at)) || (away !== 0xffffffff && blipName(from, stream, away)) || null);
    } else out.push(BLIP[x.t] ? blipName(own, b, x.o - 8) : null);
  }
  return out;
}

// ─── shapes ───
const SHAPE = { 1: 'rect', 2: 'roundRect', 3: 'ellipse', 4: 'diamond', 5: 'triangle', 6: 'rtTriangle', 7: 'parallelogram', 8: 'trapezoid', 9: 'hexagon', 10: 'octagon', 11: 'plus', 12: 'star5', 13: 'rightArrow', 15: 'homePlate', 16: 'cube', 19: 'arc', 20: 'line', 21: 'plaque', 22: 'can', 23: 'donut', 32: 'straightConnector1', 33: 'bentConnector2', 34: 'bentConnector3', 35: 'bentConnector4', 36: 'bentConnector5', 37: 'curvedConnector2', 38: 'curvedConnector3', 39: 'curvedConnector4', 40: 'curvedConnector5', 53: 'ribbon', 54: 'ribbon2', 55: 'chevron', 56: 'pentagon', 57: 'noSmoking', 58: 'star8', 59: 'star16', 60: 'star32', 61: 'wedgeRectCallout', 62: 'wedgeRoundRectCallout', 63: 'wedgeEllipseCallout', 64: 'wave', 65: 'foldedCorner', 66: 'leftArrow', 67: 'downArrow', 68: 'upArrow', 69: 'leftRightArrow', 70: 'upDownArrow', 71: 'irregularSeal1', 72: 'irregularSeal2', 73: 'lightningBolt', 74: 'heart', 76: 'quadArrow', 84: 'bevel', 85: 'leftBracket', 86: 'rightBracket', 87: 'leftBrace', 88: 'rightBrace', 89: 'leftUpArrow', 90: 'bentUpArrow', 91: 'bentArrow', 92: 'star24', 93: 'stripedRightArrow', 94: 'notchedRightArrow', 95: 'blockArc', 96: 'smileyFace', 97: 'verticalScroll', 98: 'horizontalScroll', 99: 'circularArrow', 101: 'uturnArrow', 106: 'cloudCallout', 107: 'ellipseRibbon', 108: 'ellipseRibbon2', 109: 'flowChartProcess', 110: 'flowChartDecision', 111: 'flowChartInputOutput', 112: 'flowChartPredefinedProcess', 113: 'flowChartInternalStorage', 114: 'flowChartDocument', 115: 'flowChartMultidocument', 116: 'flowChartTerminator', 117: 'flowChartPreparation', 118: 'flowChartManualInput', 119: 'flowChartManualOperation', 120: 'flowChartConnector', 121: 'flowChartPunchedCard', 122: 'flowChartPunchedTape', 123: 'flowChartSummingJunction', 124: 'flowChartOr', 125: 'flowChartCollate', 126: 'flowChartSort', 127: 'flowChartExtract', 128: 'flowChartMerge', 130: 'flowChartOnlineStorage', 131: 'flowChartMagneticTape', 132: 'flowChartMagneticDisk', 133: 'flowChartMagneticDrum', 134: 'flowChartDisplay', 135: 'flowChartDelay', 176: 'flowChartAlternateProcess', 177: 'flowChartOffpageConnector', 183: 'sun', 184: 'moon', 185: 'bracketPair', 186: 'bracePair', 187: 'star4', 188: 'doubleWave', 202: 'rect' };
const LINES = new Set([19, 20, 32, 33, 34, 35, 36, 37, 38, 39, 40, 85, 86, 87, 88, 185, 186]); // nothing inside them to fill
/*
 * One shape's container: { id, type, flags, p: Map(property -> number), x: Map(property -> its bytes), child, client, box, data,
 * kids: of a group }. Properties of the same number: the first one read counts (its own, then the lesser lists).
 */
function shapeOf(b, r) {
  const s = { id: 0, type: 0, flags: 0, p: new Map(), x: new Map(), at: r.o };
  for (const x of recs(b, r.o, r.end)) {
    if (x.t === 0xf00a) { s.type = x.i; s.id = u32(b, x.o); s.flags = u32(b, x.o + 4); } else if (x.t === 0xf009) s.inner = [0, 4, 8, 12].map((o) => i32(b, x.o + o));
    else if (x.t === 0xf00b || x.t === 0xf121 || x.t === 0xf122) {
      let far = x.o + x.i * 6;
      for (let i = 0, o = x.o; i < x.i && o + 6 <= x.end; i++, o += 6) {
        const id = u16(b, o);
        const v = u32(b, o + 2);
        const key = id & 0x3fff;
        if (id & 0x8000) { if (!s.x.has(key) && far < x.end) s.x.set(key, b.subarray(far, Math.min(x.end, far + v))); far += v; }
        if ((key & 0x3f) === 0x3f && s.p.has(key)) { const was = s.p.get(key); s.p.set(key, (was | (v & ~(((was >>> 16) & 0xffff) | 0xffff0000) & 0xffff) | (v & 0xffff0000)) >>> 0); } else if (!s.p.has(key)) s.p.set(key, v);
      }
    } else if (x.t === 0xf00f) s.child = [0, 4, 8, 12].map((o) => i32(b, x.o + o));
    else if (x.t === 0xf010) s.client = x;
    else if (x.t === 0xf00d) s.box = x;
    else if (x.t === 0xf011) s.data = x;
  }
  return s;
}
// The shapes in a group's container, the group's own first: { ...shape, kids }.
function groupOf(b, r, room, deep = 0) {
  let me = null;
  const kids = [];
  for (const x of recs(b, r.o, r.end)) {
    if (--room.n < 0) { room.more = true; break; }
    if (x.t === 0xf004) { const s = shapeOf(b, x); if (!me) me = s; else if (!(s.flags & 8)) kids.push(s); } else if (x.t === 0xf003) { if (deep < 9) { const g = groupOf(b, x, room, deep + 1); if (g) kids.push(g); } else room.more = true; }
  }
  if (!me || me.flags & 8) return null; // (deleted, with all that is in it)
  me.kids = kids;
  return me;
}
// Yes or no: such properties come many in one number, with a second bit that says whether the first one counts.
const flag = (s, id, bit, or) => { const v = s.p.get(id); return v !== undefined && v & (0x10000 << bit) ? !!(v & (1 << bit)) : or; };
const hex2 = (n) => Math.min(255, Math.max(0, Math.round(n))).toString(16).padStart(2, '0');
const SYSTEM = { 0: 'c0c0c0', 1: '000000', 2: '000080', 3: '808080', 4: 'c0c0c0', 5: 'ffffff', 6: '000000', 7: '000000', 8: '000000', 9: 'ffffff', 10: 'c0c0c0', 11: 'c0c0c0', 12: '808080', 13: '000080', 14: 'ffffff', 15: 'c0c0c0', 16: '808080', 17: '808080', 18: '000000', 20: 'ffffff', 21: '000000', 22: 'c0c0c0', 23: '000000', 24: 'ffffe1' };
const FALLBACK = { 0x181: 0xffffff, 0x183: 0xffffff, 0x1c0: 0, 0x1c2: 0xffffff };
function ink(s, id, scheme, deep = 0) {
  const v = s.p.get(id) ?? FALLBACK[id];
  if (v === undefined) return '000000';
  const how = v >>> 24;
  if (how & 8) return scheme[v & 7] || '000000';
  if (how & 0x10) {
    const n = v & 0xff;
    const from = { 0xf0: 0x181, 0xf1: 0x1c0, 0xf2: 0x1c0, 0xf3: 0x201, 0xf4: id, 0xf5: 0x183, 0xf6: 0x1c2, 0xf7: 0x181 }[n];
    let c = from && from !== id && deep < 3 ? ink(s, from, scheme, deep + 1) : SYSTEM[n] || 'ffffff';
    const by = ((v >>> 16) & 0xff) / 255;
    const rgb = [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16));
    const kind = (v >>> 8) & 15;
    if (kind === 1) c = rgb.map((x) => hex2(x * by)).join('');
    else if (kind === 2) c = rgb.map((x) => hex2(255 - (255 - x) * by)).join('');
    return c;
  }
  return hex2(v & 255) + hex2((v >>> 8) & 255) + hex2((v >>> 16) & 255);
}
const solid = (c, a) => `<a:solidFill><a:srgbClr val="${c}">${a !== undefined && a < 0.996 ? `<a:alpha val="${Math.round(a * 1e5)}"/>` : ''}</a:srgbClr></a:solidFill>`;
const part16 = (v) => (v === undefined ? undefined : Math.min(1, Math.max(0, v / 65536)));
// ctx: { scheme: colours by number, pics: names by number, rels, page }
function fillXml(s, ctx, or = true) {
  if (!flag(s, 0x1bf, 4, or)) return '<a:noFill/>';
  const how = s.p.get(0x180) || 0;
  const a = part16(s.p.get(0x182));
  if (how === 2 || how === 3 || how === 1) {
    const name = ctx.pics[(s.p.get(0x186) || 0) - 1];
    if (name && how !== 1) return `<a:blipFill><a:blip r:embed="${ctx.rels.add('image', name)}"/>${how === 2 ? '<a:tile/>' : '<a:stretch/>'}</a:blipFill>`;
    return solid(ink(s, how === 1 ? 0x183 : 0x181, ctx.scheme), a);
  }
  if (how >= 4 && how <= 8) {
    const one = ink(s, 0x181, ctx.scheme);
    const two = ink(s, 0x183, ctx.scheme);
    let stops = [[0, one], [100000, two]];
    const many = s.x.get(0x197);
    if (many && many.length >= 14) {
      const list = [];
      for (let i = 0, o = 6; i < Math.min(20, u16(many, 0)) && o + 8 <= many.length; i++, o += 8) list.push([Math.round(Math.min(65536, u32(many, o + 4)) / 0.65536), ink({ p: new Map([[1, u32(many, o)]]) }, 1, ctx.scheme)]);
      if (list.length > 1) stops = list;
    }
    const focus = ((s.p.get(0x18c) || 0) | 0) % 101;
    let angle = -(((s.p.get(0x18b) || 0) | 0) / 65536);
    if (focus === 0 && s.p.get(0x18c) !== undefined) stops = stops.map(([p, c]) => [100000 - p, c]).reverse();
    else if (Math.abs(focus) < 100 && focus !== 0) { const m = Math.abs(focus) * 1000; const [f, l] = focus > 0 ? [stops[0][1], stops[stops.length - 1][1]] : [stops[stops.length - 1][1], stops[0][1]]; stops = [[0, f], [m, l], [100000, f]]; }
    angle = (((angle + 90) % 360) + 360) % 360;
    const gs = stops.map(([p, c]) => `<a:gs pos="${p}"><a:srgbClr val="${c}"/></a:gs>`).join('');
    return `<a:gradFill><a:gsLst>${gs}</a:gsLst>${how === 5 || how === 6 ? '<a:path/>' : `<a:lin ang="${Math.round(angle * 60000)}"/>`}</a:gradFill>`;
  }
  return how === 9 ? ctx.page || '<a:noFill/>' : solid(ink(s, 0x181, ctx.scheme), a);
}
const DASHES = { 1: 'sysDash', 2: 'sysDot', 3: 'sysDashDot', 4: 'sysDashDotDot', 5: 'dot', 6: 'dash', 7: 'lgDash', 8: 'dashDot', 9: 'lgDashDot', 10: 'lgDashDotDot' };
const ENDS = { 1: 'triangle', 2: 'stealth', 3: 'diamond', 4: 'oval', 5: 'arrow' };
function lineXml(s, ctx, or = true) {
  if (!flag(s, 0x1ff, 3, or)) return '<a:ln><a:noFill/></a:ln>';
  const end = (id, n) => { const k = ENDS[s.p.get(id)]; return k ? `<a:${n} type="${k}"/>` : ''; };
  const dash = DASHES[s.p.get(0x1ce)];
  return `<a:ln w="${Math.min(20116800, s.p.get(0x1cb) ?? 9525)}">${solid(ink(s, 0x1c0, ctx.scheme), part16(s.p.get(0x1c1)))}${dash ? `<a:prstDash val="${dash}"/>` : ''}${end(0x1d0, 'headEnd')}${end(0x1d1, 'tailEnd')}</a:ln>`;
}
function pathXml(s) {
  const pts = s.x.get(0x145);
  if (!pts || pts.length < 6) return null;
  const n = Math.min(4000, u16(pts, 0));
  const each = u16(pts, 4) === 0xfff0 ? 4 : u16(pts, 4);
  if (each !== 4 && each !== 8) return null;
  const at = (i) => { const o = 6 + i * each; return each === 4 ? [i16(pts, o), i16(pts, o + 2)] : [i32(pts, o), i32(pts, o + 4)]; };
  const l = (s.p.get(0x140) ?? 0) | 0;
  const t = (s.p.get(0x141) ?? 0) | 0;
  const w = ((s.p.get(0x142) ?? 21600) | 0) - l;
  const h = ((s.p.get(0x143) ?? 21600) | 0) - t;
  if (w <= 0 || h <= 0) return null;
  let i = 0;
  let bad = false;
  const pt = () => { if (i >= n) { bad = true; return ''; } const [x, y] = at(i++); if (Math.abs(x) > 0x7ffffff0) bad = true; return `<a:pt x="${x - l}" y="${y - t}"/>`; }; // (points that are formulas: not known)
  let d = '';
  const seg = s.x.get(0x146);
  if (seg && seg.length > 8) {
    const size = u16(seg, 4) || 2;
    for (let k = 0; k < Math.min(4000, u16(seg, 0)) && !bad; k++) {
      const v = u16(seg, 6 + k * size);
      const kind = v >> 13;
      const many = v & 0x1fff;
      if (kind === 0) for (let j = 0; j < (many || 1) && !bad; j++) d += `<a:lnTo>${pt()}</a:lnTo>`;
      else if (kind === 1) for (let j = 0; j < (many || 1) && !bad; j++) d += `<a:cubicBezTo>${pt()}${pt()}${pt()}</a:cubicBezTo>`;
      else if (kind === 2) d += `<a:moveTo>${pt()}</a:moveTo>`;
      else if (kind === 3) d += '<a:close/>';
      else if (kind === 5 && (v >> 8 & 31) !== 10 && (v >> 8 & 31) !== 11) bad = true; // (arcs by angles)
    }
  } else {
    d = `<a:moveTo>${pt()}</a:moveTo>`;
    while (i < n && !bad) d += `<a:lnTo>${pt()}</a:lnTo>`;
  }
  return bad || !d ? null : `<a:custGeom><a:pathLst><a:path w="${w}" h="${h}">${d}</a:path></a:pathLst></a:custGeom>`;
}
function geometryXml(s) {
  if (s.type === 0 || s.type === 100) return pathXml(s) || '<a:prstGeom prst="rect"/>';
  const name = SHAPE[s.type] || 'rect';
  const adj = s.p.get(0x147);
  if (s.type >= 61 && s.type <= 63) return `<a:prstGeom prst="${name}"><a:avLst>${[[0x147, 1400], [0x148, 25920]].map(([k, d], i) => `<a:gd name="adj${i + 1}" fmla="val ${Math.round(((((s.p.get(k) ?? d) | 0) - 10800) / 21600) * 1e5)}"/>`).join('')}</a:avLst></a:prstGeom>`; // where a balloon points
  return `<a:prstGeom prst="${name}">${s.type === 2 && adj !== undefined ? `<a:avLst><a:gd name="adj" fmla="val ${Math.round((Math.min(10800, adj) / 21600) * 1e5)}"/></a:avLst>` : ''}</a:prstGeom>`;
}
// box: [x, y, w, h] in English Metric Units, as the file has it: for a shape turned on its side, of what it takes up then.
function placeXml(s, [x, y, w, h], tag = 'a:xfrm', inner = '') {
  const turn = (((((s.p.get(4) || 0) | 0) / 65536) % 360) + 360) % 360;
  if (!s.kids && ((turn >= 45 && turn < 135) || (turn >= 225 && turn < 315))) { const cx = x + w / 2; const cy = y + h / 2; [w, h] = [h, w]; x = cx - w / 2; y = cy - h / 2; }
  const n = (v) => Math.round(Math.max(-1e9, Math.min(1e9, v)));
  return `<${tag}${turn ? ` rot="${Math.round(turn * 60000)}"` : ''}${s.flags & 0x40 ? ' flipH="1"' : ''}${s.flags & 0x80 ? ' flipV="1"' : ''}><a:off x="${n(x)}" y="${n(y)}"/><a:ext cx="${n(Math.max(0, w))}" cy="${n(Math.max(0, h))}"/>${inner}</${tag}>`;
}
const cropXml = (s) => {
  const c = [['l', 0x102], ['t', 0x100], ['r', 0x103], ['b', 0x101]].map(([k, id]) => [k, Math.round((((s.p.get(id) || 0) | 0) / 65536) * 1e5)]).filter(([, v]) => v);
  return c.length ? `<a:srcRect ${c.map(([k, v]) => `${k}="${v}"`).join(' ')}/>` : '';
};
// The picture a shape shows, or null. (An embedded object shows one too: how it last looked.)
const pictured = (s, ctx) => { const n = s.p.get(0x104); return n && n <= ctx.pics.length ? ctx.pics[n - 1] || '' : n && (s.type === 75 || s.type === 201) ? '' : null; };
const words = (s, id) => { const x = s.x.get(id); return x ? x.toString('utf16le').split('\0')[0] : ''; };
const inset = (s, wide2 = 91440, high = 45720) => [['lIns', 0x81, wide2], ['tIns', 0x82, high], ['rIns', 0x83, wide2], ['bIns', 0x84, high]].map(([k, id, d]) => `${k}="${Math.min(2e6, s.p.get(id) ?? d)}"`).join(' ');
const bodyXml = (s, tag) => {
  const a = s.p.get(0x87) || 0;
  const flow = { 1: 'vert', 2: 'vert270', 3: 'vert', 5: 'vert' }[s.p.get(0x88)];
  return `<${tag} ${inset(s)} anchor="${['t', 'ctr', 'b', 't', 'ctr', 'b'][a] || 't'}"${a > 2 && a < 6 ? ' anchorCtr="1"' : ''}${s.p.get(0x85) === 2 ? ' wrap="none"' : ''}${flow ? ` vert="${flow}"` : ''}/>`;
};

function translate(bytes, limits) {
  const box = streams(bytes);
  if (!box) return { problem: 'damaged' };
  const out = new Out(limits);
  let r;
  heard = out;
  try {
    if (box.has('WordDocument')) r = require('./office-doc.cjs').translate(box, out);
    else if (box.has('PowerPoint Document')) r = require('./office-ppt.cjs').translate(box, out);
    else return { problem: box.has('EncryptedPackage') ? 'locked' : 'damaged' };
  } finally {
    heard = null;
  }
  if (r.problem) return r;
  return { ...r, parts: out.parts, more: out.more || box.cut };
}

module.exports = { translate, blips, streams, u8, u16, i16, u32, i32, wide, esc, NS, Rels, rec, recs, find, blip, blipName, store, shapeOf, groupOf, flag, ink, fillXml, lineXml, geometryXml, placeXml, cropXml, bodyXml, pictured, words, BLIP, SHAPE, LINES };
