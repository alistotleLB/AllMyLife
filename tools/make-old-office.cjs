/*
 * Made-up Word and PowerPoint files of the old kind (.doc, .ppt; 97 to 2003), for the checks (tests/office-pages.cjs) and to
 * look at. Nothing here comes from a real person or company. They are built byte by byte after Microsoft's descriptions.
 *   node tools/make-old-office.cjs <folder>
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { png, logo, photo } = require('./make-office.cjs');

const le = (n, v) => { const b = Buffer.alloc(n); if (n === 1) b[0] = v & 255; else if (n === 2) b.writeUInt16LE(v & 0xffff); else b.writeUInt32LE(v >>> 0); return b; };
const cat = (...a) => Buffer.concat(a.flat(9).filter((x) => x !== undefined && x !== null && x !== '').map((x) => (typeof x === 'number' ? Buffer.from([x & 255]) : x)));
const w2 = (...v) => cat(v.map((x) => le(2, x)));
const w4 = (...v) => cat(v.map((x) => le(4, x)));
const utf = (s) => Buffer.from(s, 'utf16le');

// ─── the small file system around everything ───
function cfb(files) {
  const S = 512;
  const names = Object.keys(files).sort((a, b) => a.length - b.length || (a.toUpperCase() < b.toUpperCase() ? -1 : 1));
  const small = [];
  const mini = [];
  const big = [];
  for (const n of names) {
    const d = files[n];
    if (d.length >= 4096) { big.push([n, d]); continue; }
    const from = small.length / 64 | 0;
    const count = Math.ceil(d.length / 64);
    mini.push([n, d, count ? from : -2]);
    for (let i = 0; i < count; i++) mini.table = [...(mini.table || []), i === count - 1 ? -2 : from + i + 1];
    small.push(...d, ...Buffer.alloc(count * 64 - d.length));
  }
  const parts = [];
  const fat = [];
  const add = (d) => { if (!d.length) return -2; const at = fat.length; const n = Math.ceil(d.length / S); for (let i = 0; i < n; i++) fat.push(i === n - 1 ? -2 : at + i + 1); parts.push(d, Buffer.alloc(n * S - d.length)); return at; };
  const start = new Map(big.map(([n, d]) => [n, add(d)]));
  const smallAt = add(Buffer.from(small));
  const table = mini.table || [];
  const miniAt = add(cat(table.map((v) => le(4, v)), Buffer.alloc((128 - (table.length % 128)) % 128 * 4, 255)));
  const entry = (name, kind, child, right, first, size) => { const b = Buffer.alloc(128); const u = utf(name); u.copy(b); b.writeUInt16LE(u.length + 2, 64); b[66] = kind; b[67] = 1; b.writeInt32LE(-1, 68); b.writeInt32LE(right, 72); b.writeInt32LE(child, 76); b.writeInt32LE(first, 116); b.writeUInt32LE(size, 120); return b; };
  // (the names hang to the right of each other: a tree that leans, which every reader takes)
  const dir = [entry('Root Entry', 5, names.length ? 1 : -1, -1, smallAt, small.length)];
  names.forEach((n, i) => { const m = mini.find((x) => x[0] === n); dir.push(entry(n, 2, -1, i === names.length - 1 ? -1 : i + 2, m ? m[2] : start.get(n), files[n].length)); });
  while (dir.length % 4) dir.push(Buffer.concat([Buffer.alloc(68), Buffer.alloc(12, 255), Buffer.alloc(48)]));
  const dirAt = add(cat(dir));
  let n = 0;
  while (n * 128 < fat.length + n) n++;
  const fatAt = fat.length;
  for (let i = 0; i < n; i++) fat.push(-3);
  while (fat.length % 128) fat.push(-1);
  if (n > 109) throw new Error('too big for this writer');
  const h = Buffer.alloc(512);
  Buffer.from('d0cf11e0a1b11ae1', 'hex').copy(h);
  h.writeUInt16LE(0x3e, 24); h.writeUInt16LE(3, 26); h.writeUInt16LE(0xfffe, 28); h.writeUInt16LE(9, 30); h.writeUInt16LE(6, 32);
  h.writeUInt32LE(n, 44); h.writeInt32LE(dirAt, 48); h.writeUInt32LE(4096, 56); h.writeInt32LE(miniAt, 60); h.writeUInt32LE(Math.ceil(table.length / 128), 64); h.writeInt32LE(-2, 68);
  for (let i = 0; i < 109; i++) h.writeInt32LE(i < n ? fatAt + i : -1, 76 + i * 4);
  return cat(h, parts, fat.map((v) => le(4, v)));
}

// ─── Word ───
const SIZE = [1, 1, 2, 4, 2, 2, 0, 3];
// One change of a look: its number, and its value (a number, or bytes for those that say their own length).
const sp = (op, v) => { const n = SIZE[op >> 13]; if (n) return cat(w2(op), Buffer.isBuffer(v) ? v : le(4, v).subarray(0, n)); return op === 0xd608 ? cat(w2(op, v.length + 1), v) : cat(w2(op), v.length, v); };
const C = { b: sp(0x0835, 1), i: sp(0x0836, 1), u: sp(0x2a3e, 1), color: (hex) => sp(0x6870, Buffer.from(`${hex}00`, 'hex')), size: (pt) => cat(sp(0x4a43, pt * 2), sp(0x4a61, pt * 2)), font: (f) => cat(sp(0x4a4f, f), sp(0x4a51, f)), rtl: sp(0x085a, 1), strike: sp(0x0837, 1), hide: sp(0x083c, 1), gone: sp(0x0800, 1), hl: (n) => sp(0x2a0c, n), up: sp(0x2a48, 1), caps: sp(0x083b, 1), spec: sp(0x0855, 1), style: (i) => sp(0x4a30, i), pic: (at) => cat(sp(0x6a03, at), sp(0x0855, 1)), sym: (f, c) => cat(sp(0x6a09, w2(f, c)), sp(0x0855, 1)) };
const P = {
  jc: (n) => cat(sp(0x2403, n), sp(0x2461, n)), rtl: sp(0x2441, 1), left: (n) => cat(sp(0x840f, n), sp(0x845e, n)), first: (n) => cat(sp(0x8411, n), sp(0x8460, n)), before: (n) => sp(0xa413, n), after: (n) => sp(0xa414, n),
  list: (lfo, lvl = 0) => cat(sp(0x260a, lvl), sp(0x460b, lfo)), line: (n, many = 1) => sp(0x6412, w2(n, many)), tabs: (...t) => sp(0xc60d, cat(0, t.length, t.map((x) => w2(x[0])), t.map((x) => x[1]))),
  cell: (deep = 1) => cat(sp(0x2416, 1), sp(0x6649, deep)), next: sp(0x2406, 1), shade: (hex) => sp(0xc64d, cat(w4(0xff000000), Buffer.from(`${hex}00`, 'hex'), w2(0))), under: sp(0x6426, Buffer.from([12, 1, 6, 1])),
};
const brc = (w = 4, kind = 1, ico = 1) => Buffer.from([w, kind, ico, 0]);
const NOB = Buffer.alloc(4, 255);
// A row's end: its edges in twips, and for each cell { hm, vm, va, bd, shade }.
const row = (at, cells, { deep = 1, head, h, gap = 108, rtl, jc } = {}) => cat(
  P.cell(deep), deep === 1 ? sp(0x2417, 1) : cat(sp(0x244b, 1), sp(0x244c, 1)), jc ? sp(0x5400, jc) : '', sp(0x9602, gap), h ? sp(0x9407, h) : '', head ? sp(0x3404, 1) : '', rtl ? sp(0x560b, 1) : '',
  sp(0xd608, cat(cells.length, at.map((x) => w2(x)), cells.map((c) => cat(w2((c.hm || 0) | ((c.vm || 0) << 5) | ((c.va || 0) << 7)), w2(0), [0, 1, 2, 3].map((i) => (c.bd ? c.bd[i] : brc())))))),
  cells.some((c) => c.shade) ? sp(0xd612, cat(cells.map((c) => (c.shade ? cat(w4(0xff000000), Buffer.from(`${c.shade}00`, 'hex'), w2(0)) : cat(w4(0xff000000, 0xff000000), w2(0)))))) : '',
);
const FONTS = [['Times New Roman', 0x12, 2], ['Symbol', 0x12, 2], ['Arial', 0x22, 2], ['Georgia', 0x12, 2], ['Wingdings', 0x02, 2], ['Courier New', 0x31, 1]];
const STYLES = [ // [name, sti, kind, base, papx, chpx]
  ['Normal', 0, 1, 0xfff, P.after(120), cat(C.size(11), C.font(3))],
  ['heading 1', 1, 1, 0, cat(P.before(240), P.after(80), P.next), cat(C.b, C.size(18), C.font(2), C.color('24405C'))],
  ['heading 2', 2, 1, 0, cat(P.before(160), P.after(60), P.next), cat(C.b, C.i, C.size(13), C.font(2))],
  ...Array.from({ length: 7 }, () => null),
  ['Default Paragraph Font', 65, 2, 0xfff, null, Buffer.alloc(0)],
  ['Strong', 87, 2, 10, null, C.b],
  ['Bold body', 0xffe, 1, 0, Buffer.alloc(0), C.b],
  null, null, null,
];
function sheet(STYLES) {
  const stshi = w2(STYLES.length, 10, 1, 91, 15, 0, 0, 0, 0, 0);
  return cat(w2(stshi.length), stshi, STYLES.map((s) => {
    if (!s) return w2(0);
    const [name, sti, kind, base, papx, chpx] = s;
    const i = STYLES.indexOf(s);
    const even = (b) => cat(w2(b.length), b, b.length & 1 ? 0 : '');
    const std = cat(w2(sti, kind | (base << 4), (kind === 1 ? 2 : 1) | ((kind === 1 ? i : 0xfff) << 4), 0, 0), w2(name.length), utf(name), w2(0), kind === 1 ? cat(even(cat(w2(i), papx)), even(chpx)) : even(chpx));
    std.writeUInt16LE(std.length, 6);
    return cat(w2(std.length), std, std.length & 1 ? 0 : '');
  }));
}
const fonts = () => cat(w2(FONTS.length, 0), FONTS.map(([n, f, chs]) => { const b = cat(f, w2(400), chs === 2 && !/Times|Arial|Georgia/.test(n) ? 2 : 0, 0, Buffer.alloc(34), utf(n), w2(0)); return cat(b.length, b); }));
const level = (from, nfc, text, left, { chpx = Buffer.alloc(0), jc = 0 } = {}) => { const papx = cat(P.left(left), P.first(-360)); const spots = [...text].map((c, i) => (c.charCodeAt(0) < 9 ? i + 1 : 0)).filter(Boolean); return cat(w4(from), nfc, jc, spots, Buffer.alloc(9 - spots.length), 0, w4(0, 0), chpx.length, papx.length, 0, 0, papx, chpx, w2(text.length), utf(text)); };
/*
 * stories: { main, notes, heads, ends, boxes, headBoxes }: lists of paragraphs { r: [[words, look]…], p: look, s: style, end, m: the mark's look }.
 * quick: the text in pieces, in another order in the file than on the page, with deleted words between them, as a quick save leaves it.
 */
function word({ stories, lists = [], lfos = [], sections = [], refs = [], endRefs = [], spas = [], drawing, data = Buffer.alloc(0), latin = false, quick = false, evenOdd = false, styles = STYLES, tail }) {
  const order = ['main', 'notes', 'heads', 'ends', 'boxes', 'headBoxes'];
  const paras = [];
  const length = {};
  const starts = {}; // where each paragraph of a story begins, counted in that story
  for (const k of order) {
    const list = stories[k] || [];
    let n = 0;
    starts[k] = [];
    for (const q of list) { starts[k].push(n); const len = q.r.reduce((a, r) => a + r[0].length, 0) + 1; paras.push(q); n += len; }
    length[k] = n;
  }
  if (order.slice(1).some((k) => length[k])) paras.push({ r: [], end: '\r' });
  // The letters in the order of the page, each stretch with its look.
  const runs = [];
  let cp = 0;
  for (const q of paras) {
    const from = cp;
    for (const [t, look] of [...q.r, [q.end || '\r', q.m]]) { runs.push({ cp, t, chpx: look || Buffer.alloc(0) }); cp += t.length; }
    q.from = from; q.to = cp; q.papx = cat(w2(q.s || 0), q.p || '');
  }
  const total = cp;
  const text = runs.map((r) => r.t).join('');
  // Pieces: [from, to, one byte a letter]
  let pieces = [[0, total, latin]];
  if (quick) { const cuts = [0, ...Array.from({ length: 9 }, (_, i) => Math.round((total * (i + 1)) / 10)), total]; pieces = cuts.slice(1).map((c, i) => [cuts[i], c, [...text.slice(cuts[i], c)].every((x) => x.charCodeAt(0) < 128)]); }
  const written = quick ? [...pieces].reverse() : pieces;
  const body = [];
  let fc = 1536;
  const chp = [];
  const pap = [];
  for (const p of written) {
    if (quick) { const junk = utf('DELETED WORDS NOBODY SHOULD SEE '); body.push(junk); chp.push([fc, fc + junk.length, Buffer.alloc(0)]); pap.push([fc, fc + junk.length, w2(0)]); fc += junk.length; }
    const [a, z, one] = p;
    const k = one ? 1 : 2;
    p.fc = fc;
    const t = text.slice(a, z);
    const cp1252 = { '\u2019': 0x92, '\u201c': 0x93, '\u201d': 0x94, '\u2013': 0x96, '\u2026': 0x85, '\u20ac': 0x80 };
    body.push(one ? Buffer.from([...t].map((c) => cp1252[c] || c.charCodeAt(0))) : utf(t));
    for (const r of runs) { const x = Math.max(a, r.cp); const y = Math.min(z, r.cp + r.t.length); if (y > x) chp.push([fc + (x - a) * k, fc + (y - a) * k, r.chpx]); }
    for (const q of paras) { const x = Math.max(a, q.from); const y = Math.min(z, q.to); if (y > x) pap.push([fc + (x - a) * k, fc + (y - a) * k, q.papx]); }
    fc += t.length * k;
    if (fc & 1) { body.push(Buffer.alloc(1)); fc++; }
  }
  const main = [cat(body)];
  let at = fc;
  const pad = (n) => { const z = (n - (at % n)) % n; main.push(Buffer.alloc(z)); at += z; };
  const put = (b) => { const o = at; main.push(b); at += b.length; return o; };
  // Pages of 512 bytes with the looks of the stretches of the file.
  const pages = (list, wide) => {
    pad(512);
    const out = [];
    let page = null;
    const close = () => { if (!page) return; const b = Buffer.alloc(512); const c = page.list.length; page.list.forEach((r, i) => { b.writeUInt32LE(r[0], i * 4); b.writeUInt32LE(r[1], i * 4 + 4); if (r.o) b[(c + 1) * 4 + i * (wide ? 13 : 1)] = r.o / 2; }); for (const [o, d] of page.data) d.copy(b, o); b[511] = c; out.push([page.list[0][0], page.list[c - 1][1], put(b) / 512]); page = null; };
    for (const r of list) {
      const d = wide ? (r[2].length & 1 ? cat((r[2].length + 1) / 2, r[2]) : cat(0, r[2].length / 2, r[2])) : r[2].length ? cat(r[2].length, r[2]) : null;
      const need = () => (page.list.length + 1) * (4 + (wide ? 13 : 1)) + 8;
      for (let k = 0; k < 2; k++) {
        page = page || { list: [], data: [], top: 511 };
        const o = d ? (page.top - d.length) & ~1 : page.top;
        if (o < need()) { close(); continue; }
        const e = [...r];
        if (d) { page.data.push([o, d]); page.top = o; e.o = o; }
        page.list.push(e);
        break;
      }
    }
    close();
    return cat(out.map((x) => w4(x[0])), w4(out[out.length - 1][1]), out.map((x) => w4(x[2])));
  };
  const btChp = pages(chp, false);
  const btPap = pages(pap, true);
  const seps = sections.map((s) => put(cat(w2(s.sep.length), s.sep)));
  // The other stream: its tables one after the other.
  const T = [];
  let t = 0;
  const pairs = Array.from({ length: 93 }, () => [0, 0]);
  const table = (i, b, more) => { pairs[i] = [t, b.length]; T.push(b, more || ''); t += b.length + (more ? more.length : 0); };
  const plc = (cps, list) => cat(cps.map((c) => w4(c)), list);
  table(1, sheet(styles));
  table(12, btChp);
  table(13, btPap);
  table(15, fonts());
  table(33, cat(2, w4(4 + pieces.length * 12), plc([...pieces.map((p) => p[0]), total], pieces.map((p) => cat(w2(0), w4(p[2] ? (p.fc * 2) | 0x40000000 : p.fc), w2(0))))));
  if (sections.length) table(6, plc([0, ...sections.map((s) => s.end ?? length.main)], seps.map((s) => cat(w2(0), w4(s), w2(0), w4(0)))));
  if (stories.heads) table(11, w4(...stories.headAt, length.heads, length.heads + 2));
  const ends = (k) => [...starts[k], length[k]];
  if (refs.length) { table(2, plc([...refs.map((r) => r[0]), length.main], refs.map((r) => w2(r[1])))); table(3, w4(...ends('notes'), length.notes + 1)); }
  if (endRefs.length) { table(46, plc([...endRefs.map((r) => r[0]), length.main], endRefs.map((r) => w2(r[1])))); table(47, w4(...ends('ends'), length.ends + 1)); }
  if (lists.length) {
    table(73, cat(w2(lists.length), lists.map((l) => cat(w4(l.id, l.id), Buffer.alloc(18, 0xff), l.levels.length === 1 ? 1 : 0, 0))), cat(lists.map((l) => l.levels)));
    table(74, cat(w4(lfos.length), lfos.map((f) => cat(w4(f.id, 0, 0), f.levels ? f.levels.length : 0, 0, 0, 0)), lfos.map((f) => cat(w4(0xffffffff), (f.levels || []).map((l) => w4(l.from, l.lvl | 16))))));
  }
  if (spas.length) table(40, plc([...spas.map((s) => s.cp), length.main], spas.map((s) => cat(w4(s.id, ...s.box), w2(((s.x ?? 2) << 1) | ((s.y ?? 2) << 3) | ((s.wrap ?? 2) << 5) | (s.behind ? 0x4000 : 0)), w4(0)))));
  if (stories.boxes) table(56, plc([...ends('boxes'), length.boxes + 1], [...stories.boxes.map((_, i) => cat(w4(1, 0), w2(0), w4(0xffffffff), w4(stories.boxOf[i]), w4(0))), Buffer.alloc(22)]));
  if (drawing) table(50, drawing((b) => put(b)));
  table(31, (() => { const d = Buffer.alloc(500); d[0] = evenOdd ? 1 : 0; d.writeUInt16LE(720, 10); return d; })());
  const fib = Buffer.alloc(1536);
  fib.writeUInt16LE(0xa5ec, 0); fib.writeUInt16LE(0xc1, 2); fib.writeUInt16LE(0x409, 6); fib.writeUInt16LE(0x1200 | (quick ? 0xf4 : 0), 10); fib.writeUInt16LE(0xbf, 12);
  fib.writeUInt32LE(1536, 0x18); fib.writeUInt32LE(fc, 0x1c);
  fib.writeUInt16LE(14, 0x20); fib.writeUInt16LE(22, 0x3e);
  fib.writeUInt32LE(at, 0x40);
  [length.main, length.notes, length.heads, 0, 0, length.ends, length.boxes, length.headBoxes].forEach((n, i) => fib.writeUInt32LE(n, 0x4c + i * 4));
  fib.writeUInt16LE(93, 0x98);
  pairs.forEach(([o, n], i) => { fib.writeUInt32LE(o, 0x9a + i * 8); fib.writeUInt32LE(n, 0x9e + i * 8); });
  const files = { WordDocument: cat(fib, main, Buffer.alloc(Math.max(0, 4096 - at))), '1Table': cat(T, Buffer.alloc(Math.max(0, 4096 - t))) };
  if (data.length) files.Data = cat(data, Buffer.alloc(Math.max(0, 4096 - data.length)));
  return cfb(tail ? tail(files) : files);
}

// ─── drawings, for both ───
const rec = (type, inst, ver, ...body) => { const b = cat(body); return cat(w2((inst << 4) | ver, type), w4(b.length), b); };
const blip = (d) => (d[0] === 0x89 ? rec(0xf01e, 0x6e0, 0, Buffer.alloc(16, 7), 255, d) : rec(0xf01d, 0x46a, 0, Buffer.alloc(16, 8), 255, d));
const fbse = (d, away) => { const b = blip(d); return rec(0xf007, d[0] === 0x89 ? 6 : 5, 2, d[0] === 0x89 ? [6, 6] : [5, 5], Buffer.alloc(16, 7), w2(255), w4(b.length, 1, away ?? 0xffffffff), 0, 0, 0, 0, away === undefined ? b : ''); };
// The looks of a shape: { number: value }; bytes for those that come after the list.
const opt = (o) => { const k = Object.keys(o).map(Number).sort((a, b) => (a & 0x3fff) - (b & 0x3fff)); return rec(0xf00b, k.length, 3, k.map((i) => (Buffer.isBuffer(o[i]) ? cat(w2(i | 0x8000), w4(o[i].length)) : cat(w2(i), w4(o[i])))), k.filter((i) => Buffer.isBuffer(o[i])).map((i) => o[i])); };
const shape = (id, type, props, more = '', flags = 0xa00) => rec(0xf004, 0, 15, rec(0xf00a, type, 2, w4(id, flags)), opt(props), more);
const patriarch = (id) => rec(0xf004, 0, 15, rec(0xf009, 0, 1, w4(0, 0, 0, 0)), rec(0xf00a, 0, 2, w4(id, 5)));
const rgb = (hex) => Buffer.from(`${hex}00`, 'hex').readUInt32LE();
const NOLINE = { 0x1ff: 0x80000 };
const NOFILL = { 0x1bf: 0x100000 };

const T = (s, ...look) => [s, cat(look)];
const para = (r, p, more) => ({ r: typeof r === 'string' ? [[r]] : r, p: p ? cat(p) : undefined, ...more });
const cell = (r, p, more) => para(r, cat(P.cell(), p || ''), { end: '\x07', ...more });
const ARABIC = '\u0645\u0631\u062d\u0628\u0627 \u0628\u0643\u0645 \u0641\u064a \u0627\u0644\u0648\u0631\u0634\u0629';
// A picture for the line of words: what stands in the Data stream.
const inlinePic = (d, w, h) => { const s = cat(shape(1025, 75, { 0x104: 1, ...NOLINE }), fbse(d)); const head = Buffer.alloc(68); head.writeUInt32LE(68 + s.length, 0); head.writeUInt16LE(68, 4); head.writeUInt16LE(0x64, 6); head.writeUInt16LE(w, 28); head.writeUInt16LE(h, 30); head.writeUInt16LE(1000, 32); head.writeUInt16LE(1000, 34); return cat(head, s); };

function letter(more = {}) {
  const line = brc(6);
  const main = [
    para('Clay Street Studio', '', { s: 1 }),
    para([T('Thank you for asking about our '), T('evening', C.i), T(' courses. The '), T('next one', C.b), T(' begins on '), T('12 January', C.color('9F4A30'), C.b), T(' and costs '), T('\u20ac140', C.u), T('. It isn\u2019t too late'), T(' (it nearly is)', C.hide), T(' REVISED AWAY', C.gone), T('.'), T('\x02', C.spec, C.up)], P.jc(3)),
    para([T('Read more on '), T('\x13', C.spec), T(' HYPERLINK "https://example.com/courses" '), T('\x14', C.spec), T('our page', C.u, C.color('0563C1')), T('\x15', C.spec), T(', or call.'), T('\x02', C.spec, C.up)]),
    para('What you learn', '', { s: 2 }),
    para('Throwing on the wheel', P.list(1)),
    para('Glazing, in two ways', P.list(1)),
    para('dipping', P.list(1, 1)),
    para('brushing', P.list(1, 1)),
    para('Firing', P.list(1)),
    para('An apron', P.list(2)),
    para('A towel', P.list(2)),
    para([T('All of this is bold'), T(', by one style', C.style(11)), T(' or two.')], '', { s: 12 }),
    para(ARABIC, cat(P.rtl, P.jc(0)), { r: [[ARABIC, cat(C.rtl, C.size(13))]] }),
    para('Prices', '', { s: 2 }),
    cell([T('Course', C.b)]), cell([T('Evenings', C.b)]), cell([T('Price', C.b)], P.jc(2)), para('', row([-108, 3500, 6000, 9000], [{ shade: 'F4ECE6' }, { shade: 'F4ECE6' }, { shade: 'F4ECE6' }], { head: 1 }), { end: '\x07' }),
    cell('Beginners'), cell('six'), cell('\u20ac140', P.jc(2)), para('', row([-108, 3500, 6000, 9000], [{ vm: 3, va: 1 }, {}, {}]), { end: '\x07' }),
    cell(''), cell('ten'), cell('\u20ac210', P.jc(2)), para('', row([-108, 3500, 6000, 9000], [{ vm: 1 }, {}, {}]), { end: '\x07' }),
    cell('All of it, with a table of its own:'), cell(''), para('Mon', cat(P.cell(2), sp(0x244b, 1))), para('Tue', cat(P.cell(2), sp(0x244b, 1))), para('', row([0, 1200, 2400], [{}, {}], { deep: 2 })), cell('after it'), para('', row([-108, 3500, 6000, 9000], [{ hm: 2 }, { hm: 1 }, { bd: [line, NOB, line, NOB] }]), { end: '\x07' }),
    para([T('The mark: '), T('\x01', C.pic(0)), T(' and a sign '), T('(', C.sym(4, 0xf04a)), T(' for luck.')], P.before(200)),
    para([T('\x08', C.spec), T('Left'), T('\tmiddle'), T('\tright')], P.tabs([4500, 1], [9000, 2])),
    para('Page two begins here, over two columns.', cat(P.under, P.shade('EAF1EC')), { end: '\f' }),
    para('Wide and in columns.'),
    para('The end.'),
  ];
  const at = (k) => { let n = 0; for (const q of main) { for (const r of q.r) { const i = r[0].indexOf(k); if (i >= 0) return n + i; n += r[0].length; } n++; } return -1; };
  const all = main.map((q) => q.r.map((r) => r[0]).join('') + (q.end || '\r')).join('');
  const sepA = cat(sp(0xb01f, 11906), sp(0xb020, 16838), sp(0xb021, 1304), sp(0xb022, 1304), sp(0x9023, 1304), sp(0x9024, 1304), sp(0x300a, 0));
  const sepB = cat(sp(0xb01f, 16838), sp(0xb020, 11906), sp(0xb021, 1304), sp(0xb022, 1304), sp(0x9023, 1304), sp(0x9024, 1304), sp(0x500b, 1), sp(0x900c, 700), sp(0x3009, 2));
  const heads = [para('\x03', C.spec), para('Clay Street Studio \u2013 courses', P.jc(2)), para('guard'), para([T('Page '), T('\x13', C.spec), T(' PAGE '), T('\x14', C.spec), T('1'), T('\x15', C.spec)], P.jc(1)), para('guard')];
  heads[2] = para(''); heads[4] = para('');
  const len = (q) => q.r.reduce((a, r) => a + r[0].length, 0) + 1;
  const o = heads.map(len);
  const h1 = o[0];
  const f1 = h1 + o[1] + o[2];
  const e = f1 + o[3] + o[4];
  const second = all.indexOf('\x02', at('\x02') + 1);
  return word({
    stories: {
      main, notes: [para([T('\x02', C.spec, C.up), T(' Until the kiln is full.')])], ends: [para([T('\x02', C.spec, C.up), T(' Between nine and five.')])],
      heads, headAt: [0, h1, h1, h1, h1, h1, h1, h1, f1, f1, e, e, e, e, e, e, e, e], boxes: [para([T('A box with '), T('words', C.b), T(' beside the text.')]), para('')].slice(0, 1), boxOf: [2050],
    },
    lists: [{ id: 101, levels: [level(1, 0, '\u0000.', 720), level(1, 4, '\u0001)', 1080), ...Array.from({ length: 7 }, (_, i) => level(1, 0, `${String.fromCharCode(i + 2)}.`, 1440 + i * 360))] }, { id: 102, levels: [level(1, 23, '\uf0b7', 720, { chpx: C.font(1) })] }],
    lfos: [{ id: 101 }, { id: 102 }],
    sections: [{ end: all.indexOf('\f') + 1, sep: sepA }, { sep: sepB }],
    refs: [[at('\x02'), 1]], endRefs: [[second, 1]],
    spas: [{ cp: at('\x08'), id: 2050, box: [6200, 100, 9000, 1100], wrap: 2 }],
    drawing: () => cat(rec(0xf000, 0, 15, rec(0xf006, 0, 0, w4(3074, 2, 3, 1, 1, 3))), 0, rec(0xf002, 0, 15, rec(0xf008, 1, 0, w4(3, 2051)), rec(0xf003, 0, 15, patriarch(2048), shape(2050, 202, { 0x80: 0x10000, 0x181: rgb('FFF4D6'), 0x1c0: rgb('9F4A30'), 0x1cb: 19050 }, cat(rec(0xf010, 0, 0, w4(0)), rec(0xf011, 0, 0, w4(1)), rec(0xf00d, 0, 0, w4(0x10000))))))),
    data: inlinePic(logo(), 1000, 1000), ...more,
  });
}
// The same words without a look, in the older of the two alphabets.
const plain = () => word({ stories: { main: [para('A letter in plain words.'), para('It isn\u2019t long \u2013 \u201creally\u201d \u2026 \u20ac5.')] }, latin: true });

// What takes more care: a paragraph whose end was deleted, a field over two paragraphs, a list by its number below 0, a note
// with a sign of its own, and a picture beside the words, which lies in the other stream than its description.
function hard() {
  const main = [
    para('One and', '', { m: C.gone }), para(' two.'),
    para([T('\x13', C.spec), T(' IF 1 = 1 "first')]), para([T('INSTRUCTION" '), T('\x14', C.spec), T('Result'), T('\x15', C.spec), T(' and after.')]),
    para('Counted', P.list(0xffff)),
    para('Starred* and on.'),
    para([T('\x08', C.spec), T('Beside it.')]),
  ];
  const all = main.map((q) => q.r.map((r) => r[0]).join('') + '\r').join('');
  const d = photo('lisbontram');
  return word({
    stories: { main, notes: [para('* A note with a star.')] },
    lists: [{ id: 101, levels: [level(1, 0, '\u0000.', 720)] }], lfos: [{ id: 101 }],
    refs: [[all.indexOf('*'), 0]],
    spas: [{ cp: all.indexOf('\x08'), id: 2050, box: [6200, 100, 9000, 2100], wrap: 2 }],
    drawing: (put) => cat(rec(0xf000, 0, 15, rec(0xf006, 0, 0, w4(3074, 2, 3, 1, 1, 3)), rec(0xf001, 1, 15, fbse(d, put(blip(d))))), 0, rec(0xf002, 0, 15, rec(0xf008, 1, 0, w4(3, 2051)), rec(0xf003, 0, 15, patriarch(2048), shape(2050, 75, { 0x104: 1, ...NOLINE }, cat(rec(0xf010, 0, 0, w4(0)), rec(0xf011, 0, 0, w4(1))))))),
  });
}

// ─── PowerPoint ───
const box = (type, inst, ...body) => rec(type, inst, 15, ...body);
const atom = (type, inst, ...body) => rec(type, inst, 0, ...body);
// The looks of a stretch: { bu, char, font, size, color, al, ls, sb, sa, left, first, rtl } and { b, i, u, nth, f, sz, color, up }.
const pf = (o) => {
  const m = (o.bu !== undefined ? 1 : 0) | (o.font !== undefined ? 0x12 : 0) | (o.color !== undefined ? 0x24 : 0) | (o.size !== undefined ? 0x48 : 0) | (o.char ? 0x80 : 0) | (o.al !== undefined ? 0x800 : 0) | (o.ls ? 0x1000 : 0) | (o.sb !== undefined ? 0x2000 : 0) | (o.sa !== undefined ? 0x4000 : 0) | (o.left !== undefined ? 0x100 : 0) | (o.first !== undefined ? 0x400 : 0) | (o.rtl ? 0x200000 : 0);
  return cat(w4(m), m & 15 ? w2((o.bu ? 1 : 0) | (m & 2) | (m & 4) | (m & 8)) : '', o.char ? w2(o.char) : '', o.font !== undefined ? w2(o.font) : '', o.size !== undefined ? w2(o.size) : '', o.color !== undefined ? w4(o.color) : '', ...['al', 'ls', 'sb', 'sa', 'left', 'first'].map((k) => (o[k] || (o[k] === 0 && k !== 'ls') ? w2(o[k]) : '')), o.rtl ? w2(1) : '');
};
const cf = (o) => {
  const st = ['b', 'i', 'u'].reduce((a, k, i) => a | (o[k] !== undefined ? 1 << i : 0), 0) | (o.nth !== undefined ? 0x400 : 0);
  return cat(w4(st | (o.f !== undefined ? 0x10000 : 0) | (o.sz ? 0x20000 : 0) | (o.color !== undefined ? 0x40000 : 0) | (o.up ? 0x80000 : 0)), st ? w2((o.b ? 1 : 0) | (o.i ? 2 : 0) | (o.u ? 4 : 0) | ((o.nth || 0) << 10)) : '', o.f !== undefined ? w2(o.f) : '', o.sz ? w2(o.sz) : '', o.color !== undefined ? w4(o.color) : '', o.up ? w2(o.up) : '');
};
const SCHEME = (i) => (i << 24) >>> 0;
const RGB = (hex) => (0xfe000000 + rgb(hex)) >>> 0;
// Words of one shape: paragraphs { r: [[words, look]…], p: look, l: level }.
const words = (type, paras, more = '') => {
  const t = paras.map((q) => q.r.map((r) => r[0]).join('')).join('\r');
  const wide = [...t].some((c) => c.charCodeAt(0) > 255);
  const ps = paras.map((q) => cat(w4(q.r.reduce((a, r) => a + r[0].length, 0) + 1), w2(q.l || 0), pf(q.p || {})));
  const cs = paras.map((q) => q.r.map((r, i) => cat(w4(r[0].length + (i === q.r.length - 1 ? 1 : 0)), cf(r[1] || {}))));
  return cat(atom(0x0f9f, 0, w4(type)), wide ? atom(0x0fa0, 0, utf(t)) : atom(0x0fa8, 0, Buffer.from(t, 'latin1')), atom(0x0fa1, 0, ps, cs), more);
};
const line = (r, p, l) => ({ r: typeof r === 'string' ? [[r, {}]] : r, p, l });
const anchor8 = ([x, y, w, h]) => atom(0xf010, 0, w2(y, x, x + w, y + h));
const sp4 = (id, type, at, props = {}, { t, ph, data = '', flags = 0xa00 } = {}) => shape(id, type, props, cat(anchor8(at), ph || data ? box(0xf011, 0, ph ? atom(0x0bc3, 0, w4(ph[1] ?? 0), ph[0], 0, w2(0)) : '', data) : '', t ? box(0xf00d, 0, t) : ''), flags);
const group4 = (id, at, inner, kids, flags = 0x201) => rec(0xf003, 0, 15, rec(0xf004, 0, 15, rec(0xf009, 0, 1, w4(inner[0], inner[1], inner[0] + inner[2], inner[1] + inner[3])), rec(0xf00a, 0, 2, w4(id, flags)), anchor8(at)), kids);
const kid4 = (id, type, [x, y, w, h], props, t) => shape(id, type, props, cat(atom(0xf00f, 0, w4(x, y, x + w, y + h)), t ? box(0xf00d, 0, t) : ''), 0xa02);
const page = (n, shapes, back) => box(0x040c, 0, box(0xf002, 0, rec(0xf008, n, 0, w4(shapes.length + 1, n * 1024 + 900)), rec(0xf003, 0, 15, patriarch(n * 1024), shapes), shape(n * 1024 + 999, 1, back || { 0x180: 0, 0x181: 0x08000000, 0x1bf: 0x100010, ...NOLINE }, '', 0xc00)));
const nine = (...r) => box(0x1388, 0, box(0x138a, 0, atom(0x0fba, 0, utf('___PPT9')), atom(0x138b, 0, r)));
const colours = (...c) => atom(0x07f0, 1, c.map((h) => Buffer.from(`${h}00`, 'hex')));
const INK = ['FFFDF8', '2B2B2B', '8A8172', '24405C', 'E9DCC3', 'E08A3C', '1F6FB2', '4F8A8B'];

/*
 * saves: one after the other, each { put: { number: record }, doc }: what a save adds to the end. A number put again is the newer one.
 */
function deckFile(saves, pics, { user = true, lock = false } = {}) {
  const parts = [];
  let at = 0;
  let last = 0;
  const add = (b) => { const o = at; parts.push(b); at += b.length; return o; };
  for (const s of saves) {
    const where = Object.entries(s.put).map(([n, b]) => [Number(n), add(b)]).sort((x, y) => x[0] - y[0]);
    const dir = add(atom(0x1772, 0, where.map(([n, o]) => cat(w4((n | (1 << 20)) >>> 0), w4(o)))));
    last = add(atom(0x0ff5, 0, w4(256, 0x03000000, last, dir, 1, 40), w2(1, 0)));
  }
  const files = { 'PowerPoint Document': cat(parts), 'Current User': atom(0x0ff6, 0, w4(20, lock ? 0xf3d1c4df : 0xe391c05f, user ? last : 0x7fffffff), w2(4, 1012), 3, 0, w2(0), Buffer.from('Maya'), w4(8), utf('Maya')) };
  if (pics.length) files.Pictures = cat(pics.map(blip));
  return cfb(files);
}
// third: a third save, of the document alone. notes: every slide has its notes, and the second save brings a new slide, which
// gets the number of the deleted one (as PowerPoint does it: the sample file of [MS-PPT], part 3).
function talk(o = {}) {
  const pics = [photo('lisbontram'), logo([36, 64, 92])];
  let away = 0;
  const bstore = box(0xf001, pics.length, pics.map((d) => { const x = fbse(d, away); away += blip(d).length; return x; }));
  const level4 = (p, c) => cat(pf(p), cf(c));
  const titles = atom(0x0fa3, 0, w2(1), level4({ al: 0, ls: 90, sb: 0, left: 0, first: 0 }, { sz: 40, f: 1, color: SCHEME(3), b: true }));
  const bodies = atom(0x0fa3, 1, w2(3), level4({ bu: 1, char: 0x2022, al: 0, ls: 100, sb: 20, left: 216, first: 0 }, { sz: 28, f: 0, color: SCHEME(1) }), level4({ bu: 1, char: 0x2013, left: 468, first: 288 }, { sz: 22 }), level4({ left: 720, first: 576 }, { sz: 18 }));
  const others = atom(0x0fa3, 4, w2(1), level4({ al: 0, ls: 100, left: 0, first: 0 }, { sz: 18, f: 0, color: SCHEME(1) }));
  const env = box(0x03f2, 0, box(0x07d5, 0, ['Arial', 'Georgia', 'Wingdings'].map((n, i) => atom(0x0fb7, i, utf(n.padEnd(32, '\0')), 0, 0, 4, 0x22))), others);
  const foot = atom(0x0fd8, 0, w4(0));
  const master = box(0x03f8, 0, rec(0x03ef, 0, 2, w4(1), [1, 2, 7, 9, 8, 0, 0, 0], w4(0, 0), w2(0, 0)), titles, bodies, others,
    page(1, [
      sp4(1025, 1, [288, 200, 5184, 700], { 0x87: 1, ...NOFILL, ...NOLINE }, { ph: [1], t: words(0, [line('Click to edit the title')]) }),
      sp4(1026, 1, [288, 1000, 5184, 2800], { ...NOFILL, ...NOLINE }, { ph: [2, 1], t: words(1, [line('Click to edit the text')]) }),
      sp4(1027, 1, [288, 3950, 1300, 280], { ...NOFILL, ...NOLINE }, { ph: [7, 2], t: words(4, [line([['*', { sz: 12 }]])], atom(0x0ff8, 0, w4(0))) }),
      sp4(1028, 1, [1950, 3950, 1860, 280], { ...NOFILL, ...NOLINE }, { ph: [9, 3], t: words(4, [line([['*', { sz: 12 }]], { al: 1 })], atom(0x0ffa, 0, w4(0))) }),
      sp4(1029, 1, [4172, 3950, 1300, 280], { ...NOFILL, ...NOLINE }, { ph: [8, 4], t: words(4, [line([['*', { sz: 12 }]], { al: 2 })], foot) }),
      sp4(1030, 1, [0, 0, 120, 4320], { 0x181: 0x08000005, ...NOLINE }),
    ]), colours(...INK));
  const slideOf = (n, geom, shapes, { flags = 7, back, more = '', hidden, foot: f = true, scheme = INK, notes = 0 } = {}) => box(0x03ee, 0, rec(0x03ef, 0, 2, w4(geom), Buffer.alloc(8), w4(0x80000000, o.notes ? notes || n + 510 : 0), w2(flags, 0)), atom(0x03f9, 0, w4(0, 0), 0, 0, w2(hidden ? 4 : 0), 0, Buffer.alloc(3)), box(0x0fd9, 0, atom(0x0fda, 0, w2(0, f ? 0x2d : 0)), f ? cat(atom(0x0fba, 0, utf('May 2004')), atom(0x0fba, 2, utf('Seven days in Lisbon'))) : ''), page(n, shapes, back), colours(...scheme), more);
  const text = (type, paras, more) => words(type, paras, more);
  const inherit = { 0x301: 1025 };
  const first = slideOf(2, 0, [
    sp4(2050, 1, [500, 1300, 4760, 900], { 0x87: 4, ...NOFILL, ...NOLINE }, { ph: [15], t: text(6, [line([['Seven days in Lisbon', { color: RGB('FFFFFF'), sz: 48 }]], { al: 1 })]) }),
    sp4(2051, 1, [900, 2300, 3960, 600], { ...NOFILL, ...NOLINE }, { ph: [16, 1], t: text(5, [line([['A talk for the reading group', { color: RGB('FFF1D6'), i: true, sz: 24 }]], { bu: 0, al: 1, left: 0 })]) }),
  ], { flags: 0, back: { 0x180: 7, 0x181: rgb('24405C'), 0x183: rgb('E08A3C'), 0x18b: 0, 0x18c: 100, 0x1bf: 0x100010, ...NOLINE }, foot: false });
  const plan = [line('Trams, and how to miss them'), line('Up the hill', {}, 1), line('And down again', {}, 1), line([['Lunch at ', {}], ['two', { b: true, color: SCHEME(5) }], [', never at noon', {}]])];
  const second = (words2) => slideOf(3, 1, [
    sp4(3074, 1, [288, 200, 5184, 700], inherit, { ph: [13], t: atom(0x0f9e, 0, w4(0)) }),
    sp4(3075, 1, [288, 1000, 2700, 2800], { ...NOFILL, ...NOLINE }, { ph: [14, 1], t: words2 }),
    sp4(3076, 75, [3150, 1050, 2200, 1650], { 0x104: 1, ...NOLINE }),
    sp4(3077, 61, [3300, 2900, 2000, 700], { 0x181: 0x08000004, 0x1c0: 0x08000005, 0x1cb: 19050 }, { t: text(4, [line([['Ask for the 28', { sz: 16 }], ['\u000band wait', { sz: 14, i: true }]], { al: 1 })]) }),
  ]);
  const third = slideOf(4, 7, [
    sp4(4098, 1, [288, 200, 5184, 700], inherit, { ph: [13], t: text(0, [line('In numbers')]) }),
    group4(4099, [600, 1100, 4200, 1500], [0, 0, 4200, 1500], [
      ...[['Day', 'Steps', 'Trams'], ['Monday', '14,200', '3'], ['Tuesday', '9,800', '7']].flatMap((r, i) => r.map((t, j) => kid4(4100 + i * 3 + j, 1, [j * 1400, i * 500, 1400, 500], { 0x87: 1, 0x181: i ? 0x08000000 : 0x08000003, 0x1c0: 0x08000002 }, text(4, [line([[t, { sz: 16, b: !i, color: i ? SCHEME(1) : SCHEME(0) }]])])))),
    ]),
    sp4(4120, 1, [600, 2750, 2300, 1100], { ...NOFILL, ...NOLINE }, { t: text(4, [line([['Pack', { nth: 0 }]]), line([['Walk', { nth: 0 }]], {}, 1), line([['Rest', { nth: 0 }]])]), data: nine(atom(0x0fac, 0, w4(0x3000000), w2(1, 3, 1), w4(0, 0))) }),
    sp4(4121, 1, [3000, 2750, 2300, 600], { ...NOFILL, ...NOLINE }, { t: text(4, [line([[ARABIC, { sz: 20 }]], { rtl: 1, al: 2 })]) }),
    sp4(4122, 1, [3000, 3400, 2300, 400], { ...NOFILL, ...NOLINE }, { t: text(4, [line([['The map', { u: true, color: SCHEME(6) }]])], cat(box(0x0ff2, 0, atom(0x0ff3, 0, w4(0, 1), 4, 0, 0, 8, 0, 0, 0, 0)), atom(0x0fdf, 0, w4(0, 7)))) }),
    group4(4130, [600, 1100, 4200, 1500], [0, 0, 4200, 1500], [kid4(4131, 1, [0, 0, 900, 300], {}, text(4, [line('A GROUP THAT WAS DELETED')]))], 0x209),
    sp4(4123, 136, [4500, 60, 1000, 300], { 0x181: rgb('E08A3C'), ...NOLINE, 0xc0: utf('28 trams\0'), 0xc5: utf('Georgia\0') }),
  ]);
  const hidden = slideOf(5, 7, [sp4(5122, 1, [288, 200, 5184, 700], inherit, { ph: [13], t: text(0, [line('Only if there is time')]) })], { hidden: true });
  const gone = slideOf(6, 7, [sp4(6146, 1, [288, 200, 5184, 700], inherit, { ph: [13], t: text(0, [line('A SLIDE THAT WAS DELETED')]) })]);
  // Notes: the page of the slide with drawing n is number n + 10, with id n + 510.
  const NOTED = [[2, 256], [3, 257], [4, 258], [5, 259], [6, 260]];
  const noteOf = (n, id) => box(0x03f0, 0, rec(0x03f1, 0, 1, w4(id), w2(0, 0)), page(n + 10, [sp4((n + 10) * 1024 + 2, 1, [288, 200, 5184, 700], {}, { t: text(2, [line(`Notes ${n}`)]) })]), colours(...INK));
  const more = slideOf(7, 7, [sp4(7170, 1, [288, 200, 5184, 700], inherit, { ph: [13], t: text(0, [line('One more, brought later')]) })]);
  const persist = (ref, id, n) => atom(0x03f3, 0, w4(ref, 4, n, id, 0));
  const doc = (list, noted = NOTED) => box(0x03e8, 0, rec(0x03e9, 0, 1, w4(5760, 4320, 4320, 5760, 1, 2, 0, 0), w2(1, 0), 0, 1, 0, 1), box(0x0409, 0, atom(0x040a, 0, w4(1)), box(0x0fd7, 0, atom(0x0fd3, 0, w4(1)), atom(0x0fba, 0, utf('The map')), atom(0x0fba, 1, utf('https://example.com/map')))), env, box(0x040b, 0, box(0xf000, 0, rec(0xf006, 0, 0, w4(8192, 2, 30, 6, 1, 100)), bstore)), box(0x0ff0, 1, persist(2, 0x80000000, 0)), box(0x0ff0, 0, list), o.notes ? box(0x0ff0, 2, noted.map(([n]) => persist(n + 10, n + 510, 0))) : '', atom(0x03ea, 0));
  const listed = (extra) => [persist(3, 256, 0), persist(4, 257, 2), text(0, [line('What to do, and in what order')]), extra ? persist(7, 260, 0) : '', persist(5, 258, 0), persist(6, 259, 0)];
  const saves = [
    { put: { 1: doc(listed(true)), 2: master, 3: first, 4: second(text(1, [line('OLD WORDS, SINCE REPLACED')])), 5: third, 6: hidden, 7: gone } },
    { put: { 1: doc(listed(false)), 4: second(text(1, plan)) } },
  ];
  if (o.notes) {
    for (const [n, id] of NOTED) saves[0].put[n + 10] = noteOf(n, id);
    Object.assign(saves[1].put, { 1: doc([...listed(false), persist(20, 260, 0)], [...NOTED.slice(0, 4), [7, 260]]), 17: noteOf(7, 260), 20: more });
  }
  if (o.third) saves.push({ put: { 1: saves[1].put[1] } });
  return deckFile(saves, pics, o);
}

module.exports = { cfb, word, letter, plain, hard, para, cell, row, T, C, P, sp, brc, rec, shape, opt, blip, fbse, patriarch, rgb, cat, w2, w4, utf, level, ARABIC, NOLINE, NOFILL, png, photo, talk, deckFile, words, line, box, atom };
const all = () => ({ 'letter.doc': letter(), 'quick.doc': letter({ quick: true }), 'plain.doc': plain(), 'hard.doc': hard(), 'talk.ppt': talk() });
module.exports.all = all;

if (require.main === module) {
  const dir = path.resolve(process.argv[2] || path.join(require('os').tmpdir(), 'allmylife-old-office'));
  fs.mkdirSync(dir, { recursive: true });
  for (const [n, b] of Object.entries(all())) { fs.writeFileSync(path.join(dir, n), b); console.log(`${n}  ${(b.length / 1024).toFixed(0)} KB`); }
}
