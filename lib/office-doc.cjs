/*
 * Word files as Word 97 to 2003 wrote them (.doc), put into the words of .docx for lib/office-view.cjs. Part of
 * lib/office-old.cjs (see there). The text comes first: it is taken through the list of pieces the file keeps, so that a file
 * saved in the quick way of those years has its words in their true order and without what was deleted. How things look is
 * worked out here, styles and all, and written with every word; a look that can't be read leaves the words as they are.
 */
'use strict';
const { u8, u16, i16, u32, i32, wide, esc, NS, Rels, recs, find, BLIP, blipName, store, groupOf, shapeOf, flag, ink, fillXml, lineXml, geometryXml, placeXml, cropXml, bodyXml, pictured, words, LINES } = require('./office-old.cjs');

const NONE = Buffer.alloc(0);
const LATIN = '\u20ac\u0081\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u008d\u017d\u008f\u0090\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u009d\u017e\u0178';
const latin = (b) => b.toString('latin1').replace(/[\u0080-\u009f]/g, (c) => LATIN[c.charCodeAt(0) - 128]);
const ICO = [null, '000000', '0000FF', '00FFFF', '00FF00', 'FF00FF', 'FF0000', 'FFFF00', 'FFFFFF', '000080', '008080', '008000', '800080', '800000', '808000', '808080', 'C0C0C0'];
const MARKER = [null, 'black', 'blue', 'cyan', 'green', 'magenta', 'red', 'yellow', 'white', 'darkBlue', 'darkCyan', 'darkGreen', 'darkMagenta', 'darkRed', 'darkYellow', 'darkGray', 'lightGray'];
const LINE = { 1: 'single', 2: 'words', 3: 'double', 4: 'dotted', 6: 'thick', 7: 'dash', 9: 'dotDash', 10: 'dotDotDash', 11: 'wave', 20: 'dottedHeavy', 23: 'dashedHeavy', 25: 'dashDotHeavy', 26: 'dashDotDotHeavy', 27: 'wavyHeavy', 39: 'dashLong', 43: 'wavyDouble', 55: 'dashLongHeavy' };
const EDGE = [null, 'single', 'thick', 'double', null, 'single', 'dotted', 'dashed', 'dotDash', 'dotDotDash', 'triple', 'thinThickSmallGap', 'thickThinSmallGap', 'thinThickThinSmallGap', 'thinThickMediumGap', 'thickThinMediumGap', 'thinThickThinMediumGap', 'thinThickLargeGap', 'thickThinLargeGap', 'thinThickThinLargeGap', 'wave', 'doubleWave', 'dashSmallGap', 'dashDotStroked', 'threeDEmboss', 'threeDEngrave', 'outset', 'inset'];
const SHADE = [0, 100, 5, 10, 20, 25, 30, 40, 50, 60, 70, 75, 80, 90];
const NUMBER = { 0: 'decimal', 1: 'upperRoman', 2: 'lowerRoman', 3: 'upperLetter', 4: 'lowerLetter', 5: 'ordinal', 6: 'cardinalText', 7: 'ordinalText', 22: 'decimalZero', 23: 'bullet', 45: 'hebrew1', 46: 'arabicAlpha', 47: 'hebrew2', 48: 'arabicAbjad', 255: 'none' };
const hex = (r, g, b) => [r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('').toUpperCase();
const cv = (b, o) => (u8(b, o + 3) === 0xff ? null : hex(u8(b, o), u8(b, o + 1), u8(b, o + 2)));

// ─── one property after the other ───
const SIZE = [1, 1, 2, 4, 2, 2, 0, 3];
let heard = null; // the Out of the file being translated: told when a list of changes is cut short
const short = () => { if (heard) heard.more = true; return false; };
// Calls each(sprm, bytes, where its value begins, how long it is) for a list of changes; false from it ends the list.
// Returns false when the list is cut short: its last change isn't all there. exact: nothing fills it out, so no byte is left.
function changes(b, each, exact) {
  let o = 0;
  while (o + 3 <= b.length) {
    const op = b.readUInt16LE(o);
    o += 2;
    let n = SIZE[op >> 13];
    if (!n) {
      if (op === 0xd608) { n = u16(b, o) - 1; o += 2; } else { n = b[o]; o++; }
      if (op === 0xc615 && n === 255) { const d = u8(b, o); n = 1 + d * 4; n += 1 + u8(b, o + n) * 3; }
    }
    if (n < 0 || o + n > b.length) return short();
    if (each(op, b, o, n) === false) return true;
    o += n;
  }
  for (; o < b.length; o++) if (exact || b[o]) return short(); // (else noughts may fill it out)
  return true;
}
// Is there something behind a list of changes, before what comes next in the file? A change takes 3 bytes, a single one may fill
// up. The lists stand close together, so a list with more of it behind it has probably lost its end; an empty one surely has.
const rest = (b, o, end) => end - o >= 3 && b.subarray(o, end).some((x) => x);
// Could what lies there hide words, or mark them deleted? (Such a change, or a style, which may.)
const hides = (b, o, end) => [0x0800, 0x083c, 0x4a30].some((op) => { const i = b.subarray(o, end).indexOf(Buffer.from([op & 255, op >> 8])); return i >= 0; });
const border = (b, o, size) => {
  if (o + size > b.length) return undefined;
  if (size === 4) { if (u32(b, o) === 0xffffffff) return null; const k = EDGE[u8(b, o + 1)]; return k ? { k, w: Math.max(2, u8(b, o)), c: ICO[u8(b, o + 2)] || null, s: u8(b, o + 3) & 31 } : u8(b, o + 1) ? { k: 'single', w: 4, c: null, s: 0 } : undefined; }
  if (u32(b, o + 4) === 0xffffffff) return null;
  const t = u8(b, o + 5);
  return t ? { k: EDGE[t] || 'single', w: t >= 0x40 ? 8 : Math.max(2, u8(b, o + 4)), c: cv(b, o), s: u8(b, o + 6) & 31 } : null;
};
const mixed = (fore, back, ipat) => {
  if (ipat === 0) return back;
  if (ipat === 0xffff) return null;
  const share = (SHADE[ipat] ?? (ipat >= 35 && ipat <= 62 ? 50 : 25)) / 100;
  const at = (c, d) => [0, 2, 4].map((i) => parseInt((c || d).slice(i, i + 2), 16));
  const f = at(fore, '000000');
  const g = at(back, 'FFFFFF');
  return hex(...f.map((v, i) => Math.round(v * share + g[i] * (1 - share))));
};
const shade80 = (v) => (v === 0xffff ? null : mixed(ICO[v & 31], ICO[(v >> 5) & 31], v >> 10));
const shade = (b, o) => (u16(b, o + 8) === 0xffff ? null : mixed(cv(b, o), cv(b, o + 4), u16(b, o + 8)));

const TOGGLE = { 0x0835: 'b', 0x0836: 'i', 0x0837: 'strike', 0x083a: 'small', 0x083b: 'caps', 0x083c: 'hide', 0x085c: 'bBi', 0x085d: 'iBi', 0x0855: 'spec', 0x0856: 'obj', 0x080a: 'ole', 0x0806: 'data', 0x0800: 'gone', 0x085a: 'rtl', 0x0882: 'cs', 0x2a53: 'twice' };
function charChange(c, base, op, b, o) {
  const k = TOGGLE[op];
  if (k) { const v = u8(b, o); c[k] = v === 0x80 ? !!base[k] : v === 0x81 ? !base[k] : !!v; return; }
  switch (op) {
    case 0x2a3e: c.u = u8(b, o); break;
    case 0x2a42: c.color = ICO[u8(b, o)] || null; break;
    case 0x6870: c.color = cv(b, o); break;
    case 0x4a43: c.hps = u16(b, o); break;
    case 0x4a61: c.hpsBi = u16(b, o); break;
    case 0x4845: c.pos = i16(b, o); break;
    case 0x2a48: c.va = u8(b, o); break;
    case 0x8840: c.space = i16(b, o); break;
    case 0x4a4f: c.f = u16(b, o); break;
    case 0x4a51: c.fo = u16(b, o); break;
    case 0x4a5e: c.fbi = u16(b, o); break;
    case 0x2a0c: c.hl = u8(b, o); break;
    case 0x4866: c.shd = shade80(u16(b, o)); break;
    case 0xca71: c.shd = shade(b, o); break;
    case 0x6a03: c.pic = u32(b, o); break;
    case 0x6a09: c.sym = [u16(b, o), u16(b, o + 2)]; break;
    default:
  }
}
const FLAGP = { 0x2405: 'lines', 0x2406: 'next', 0x2407: 'above', 0x2416: 'inTable', 0x2417: 'ttp', 0x2441: 'rtl', 0x244b: 'cell', 0x244c: 'row', 0x245b: 'autoB', 0x245c: 'autoA', 0x246d: 'close' };
const EDGES = ['top', 'left', 'bottom', 'right', 'between'];
function paraChange(p, op, b, o, n) {
  if (FLAGP[op]) { p[FLAGP[op]] = !!u8(b, o); return; }
  if (op >= 0x6424 && op <= 0x6428) { p.bd = { ...p.bd, [EDGES[op - 0x6424]]: border(b, o, 4) || null }; return; }
  if (op >= 0xc64e && op <= 0xc652) { p.bd = { ...p.bd, [EDGES[op - 0xc64e]]: border(b, o, 8) || null }; return; }
  switch (op) {
    case 0x2403: p.jc = [u8(b, o), 1]; break;
    case 0x2461: p.jc = [u8(b, o), 0]; break;
    case 0x260a: p.lvl = Math.min(8, u8(b, o)); break;
    case 0x460b: p.lfo = i16(b, o); break;
    case 0x840f: p.xl = i16(b, o); break;
    case 0x840e: p.xr = i16(b, o); break;
    case 0x845e: p.il = i16(b, o); break;
    case 0x845d: p.ir = i16(b, o); break;
    case 0x4610: case 0x465f: p.il = Math.max(0, (p.il ?? p.xl ?? 0) + i16(b, o)); break;
    case 0x8411: case 0x8460: p.fi = i16(b, o); break;
    case 0x6412: p.line = [i16(b, o), u16(b, o + 2)]; break;
    case 0xa413: p.sb = u16(b, o); break;
    case 0xa414: p.sa = u16(b, o); break;
    case 0x442c: p.drop = (u16(b, o) & 7) === 1 || (u16(b, o) & 7) === 2 ? (u16(b, o) >> 3) & 31 : 0; break;
    case 0x442d: p.shd = shade80(u16(b, o)); break;
    case 0xc64d: p.shd = shade(b, o); break;
    case 0x6649: p.itap = i32(b, o); break;
    case 0x664a: p.itap = (p.itap || 0) + i32(b, o); break;
    case 0xc60d: case 0xc615: {
      const tabs = new Map(p.tabs);
      const d = Math.min(64, u8(b, o));
      let at = o + 1;
      for (let i = 0; i < d; i++) { const x = i16(b, at + i * 2); const near = op === 0xc615 ? Math.max(25, i16(b, at + (d + i) * 2)) : 0; for (const k of tabs.keys()) if (Math.abs(k - x) <= near) tabs.delete(k); }
      at += d * (op === 0xc615 ? 4 : 2);
      const a = Math.min(64, u8(b, at), Math.floor((o + n - at - 1) / 3));
      for (let i = 0; i < a; i++) tabs.set(i16(b, at + 1 + i * 2), u8(b, at + 1 + a * 2 + i));
      p.tabs = tabs;
      break;
    }
    default:
  }
}
const SIDE = ['top', 'left', 'bottom', 'right'];
const some = (t, first, lim, f) => { for (let i = first; i < Math.min(lim, t.cells.length); i++) f(t.cells[i], i); };
function tableChange(t, op, b, o, n) {
  const move = (by) => { t.at = t.at.map((x) => x + by); };
  switch (op) {
    case 0x5400: t.jc = [u16(b, o), 1]; break;
    case 0x548a: t.jc = [u16(b, o), 0]; break;
    case 0x9601: if (t.at.length) move(i16(b, o) - t.gap - t.at[0]); else t.left = i16(b, o); break;
    case 0x9602: { const g = Math.min(2000, Math.max(0, i16(b, o))); if (t.at.length) move(t.gap - g); t.gap = g; break; }
    case 0x3404: t.head = !!u8(b, o); break;
    case 0x9407: t.h = i16(b, o); break;
    case 0x560b: case 0x5664: t.rtl = !!u16(b, o); break;
    case 0xd605: t.bd = [0, 1, 2, 3, 4, 5].map((i) => border(b, o + i * 4, 4)); break;
    case 0xd613: t.bd = [0, 1, 2, 3, 4, 5].map((i) => border(b, o + i * 8, 8)); break;
    case 0xd608: {
      const c = Math.min(63, u8(b, o));
      if (3 + c * 2 > n + 1) break;
      t.at = Array.from({ length: c + 1 }, (_, i) => i16(b, o + 1 + i * 2));
      t.cells = Array.from({ length: c }, (_, i) => {
        const at = o + 3 + c * 2 + i * 20;
        if (at + 20 > o + n) return { bd: [] };
        const f = u16(b, at);
        return { hm: f & 3, flow: (f >> 2) & 7, vm: (f >> 5) & 3, va: (f >> 7) & 3, bd: [0, 1, 2, 3].map((k) => border(b, at + 4 + k * 4, 4)) };
      });
      break;
    }
    case 0x7621: {
      const first = Math.min(u8(b, o), t.cells.length);
      const many = Math.min(63 - t.cells.length, u8(b, o + 1));
      const w = Math.min(31680, u16(b, o + 2));
      if (many < 1) break;
      if (!t.at.length) t.at = [(t.left || 0) - t.gap];
      const from = t.at[first];
      t.at.splice(first + 1, 0, ...Array.from({ length: many }, (_, i) => from + w * (i + 1)));
      for (let i = first + many + 1; i < t.at.length; i++) t.at[i] += w * many;
      t.cells.splice(first, 0, ...Array.from({ length: many }, () => ({ bd: [] })));
      break;
    }
    case 0x5622: {
      const first = u8(b, o);
      const lim = Math.min(u8(b, o + 1), t.cells.length);
      if (lim <= first) break;
      const gone = t.at[lim] - t.at[first];
      t.at.splice(first + 1, lim - first);
      for (let i = first + 1; i < t.at.length; i++) t.at[i] -= gone;
      t.cells.splice(first, lim - first);
      break;
    }
    case 0x7623: {
      const w = Math.min(31680, u16(b, o + 2));
      for (let i = u8(b, o); i < Math.min(u8(b, o + 1), t.cells.length); i++) { const by = w - (t.at[i + 1] - t.at[i]); for (let j = i + 1; j < t.at.length; j++) t.at[j] += by; }
      break;
    }
    case 0x5624: some(t, u8(b, o), u8(b, o + 1), (c, i) => { c.hm = i === u8(b, o) ? 2 : 1; }); break;
    case 0x5625: some(t, u8(b, o), u8(b, o + 1), (c) => { c.hm = 0; }); break;
    case 0x7629: some(t, u8(b, o), u8(b, o + 1), (c) => { c.flow = u16(b, o + 2); }); break;
    case 0xd62b: some(t, u8(b, o), u8(b, o) + 1, (c) => { c.vm = u8(b, o + 1); }); break;
    case 0xd62c: some(t, u8(b, o), u8(b, o + 1), (c) => { c.va = u8(b, o + 2); }); break;
    case 0xd620: case 0xd62f: { const v = border(b, o + 3, op === 0xd620 ? 4 : 8); some(t, u8(b, o), u8(b, o + 1), (c) => { c.bd = [...c.bd]; for (let k = 0; k < 4; k++) if (u8(b, o + 2) & (1 << k)) c.bd[k] = v || null; }); break; }
    case 0xd61a: case 0xd61b: case 0xd61c: case 0xd61d: { const k = op - 0xd61a; some(t, 0, n >> 2, (c, i) => { if (c.bd[k]) c.bd[k] = { ...c.bd[k], c: cv(b, o + i * 4) }; }); break; }
    case 0xd609: some(t, 0, n >> 1, (c, i) => { if (!c.sure) c.shd = shade80(u16(b, o + i * 2)); }); break;
    case 0xd612: case 0xd616: case 0xd60c: { const from = { 0xd612: 0, 0xd616: 22, 0xd60c: 44 }[op]; some(t, from, from + Math.floor(n / 10), (c, i) => { c.shd = shade(b, o + (i - from) * 10); c.sure = 1; }); break; }
    case 0xd62d: some(t, u8(b, o), u8(b, o + 1), (c) => { c.shd = shade(b, o + 2); }); break;
    case 0xd632: case 0xd634: {
      if (u8(b, o + 3) !== 3) break;
      const w = Math.min(31680, u16(b, o + 4));
      const put = (c) => { c.pad = { ...c.pad }; for (let k = 0; k < 4; k++) if (u8(b, o + 2) & (1 << k)) c.pad[SIDE[k]] = w; };
      if (op === 0xd634) put(t); else some(t, u8(b, o), u8(b, o + 1), put);
      break;
    }
    default:
  }
}
const PRM = { 5: 0x2403, 7: 0x2405, 8: 0x2406, 9: 0x2407, 12: 0x260a, 0x18: 0x2416, 0x19: 0x2417, 0x41: 0x0800, 0x47: 0x0806, 0x4b: 0x080a, 0x4d: 0x2a0c, 0x55: 0x0835, 0x56: 0x0836, 0x57: 0x0837, 0x5a: 0x083a, 0x5b: 0x083b, 0x5c: 0x083c, 0x5e: 0x2a3e, 0x62: 0x2a42, 0x68: 0x2a48, 0x73: 0x2a53, 0x75: 0x0855, 0x76: 0x0856 };

class Doc {
  constructor(box, out, T, own) {
    this.own = own; // how the names of pictures call the stream T
    const W = (this.W = box.get('WordDocument'));
    this.T = T;
    this.D = box.get('Data');
    this.out = out;
    this.pairs = u16(W, 0x98);
    this.ccp = [0x4c, 0x50, 0x54, 0x58, 0x5c, 0x60, 0x64, 0x68].map((o) => Math.max(0, i32(W, o)));
    this.headers = 0;
    this.shapes = new Map();
    this.ctx = { scheme: [], pics: [], page: '<a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill>' };
  }
  // Where one of the tables the file lists lies: its bytes.
  tableAt(i) {
    if (i >= this.pairs) return NONE;
    const o = u32(this.W, 0x9a + i * 8);
    const n = u32(this.W, 0x9e + i * 8);
    return n && o < this.T.length ? this.T.subarray(o, Math.min(this.T.length, o + n)) : NONE;
  }
  // A list of places in the text and, of the same number, small records: { cp: [...], at(i): where the record is, b }.
  places(i, size) {
    const b = this.tableAt(i);
    const n = Math.max(0, Math.floor((b.length - 4) / (4 + size)));
    return { b, n, cp: Array.from({ length: n + 1 }, (_, k) => u32(b, k * 4)), at: (k) => (n + 1) * 4 + k * size };
  }

  // ─── the text ───
  pieces() {
    const b = this.tableAt(33);
    this.prcs = [];
    let o = 0;
    while (b[o] === 1 && o + 3 <= b.length) { const n = Math.max(0, i16(b, o + 1)); this.prcs.push(b.subarray(o + 3, o + 3 + n)); o += 3 + n; }
    if (b[o] !== 2) return false;
    const p = b.subarray(o + 5, Math.min(b.length, o + 5 + u32(b, o + 1)));
    const n = Math.floor((p.length - 4) / 12);
    this.piece = [];
    const text = [];
    let cp = 0;
    const all = this.ccp.reduce((x, y) => x + y, 0) + 1;
    for (let i = 0; i < n; i++) {
      const from = u32(p, i * 4);
      const to = Math.min(u32(p, i * 4 + 4), all);
      const at = (n + 1) * 4 + i * 8;
      if (from !== cp || to < from) { this.out.more = true; break; }
      if (to === from) continue;
      const raw = u32(p, at + 2);
      const one = !!(raw & 0x40000000);
      const fc = one ? (raw & 0x3fffffff) >>> 1 : raw & 0x3fffffff;
      const len = to - from;
      if (!this.out.on(len)) break;
      let t = one ? latin(this.W.subarray(fc, fc + len)) : wide(this.W, fc, len);
      const there = t.length === len;
      if (!there) { this.out.more = true; if (!t.length) break; t = t.slice(0, len); }
      this.piece.push({ from, to: from + t.length, fc, one, prm: u16(p, at + 6) });
      text.push(t);
      cp = from + t.length;
      if (!there) break;
    }
    this.text = text.join('');
    if (cp < all - 1) this.out.more = true;
    // Where fields begin that also end: only those hide what stands before their result.
    this.whole = new Set();
    const ends = [];
    this.ccp.reduce((x, y) => (ends.push(x + y), x + y), 0);
    let open = [];
    let k = 0;
    for (const m of this.text.matchAll(/[\x13-\x15]/g)) {
      while (k < ends.length && m.index >= ends[k]) { k++; open = []; }
      if (m[0] === '\x13') open.push(m.index); else if (open.length) { this.whole.add(open[open.length - 1]); if (m[0] === '\x15') open.pop(); }
    }
    return this.text.length > 0;
  }
  fcOf(cp) {
    let a = 0;
    let z = this.piece.length - 1;
    while (a < z) { const m = (a + z + 1) >> 1; if (this.piece[m].from <= cp) a = m; else z = m - 1; }
    const p = this.piece[a];
    return p ? { p, fc: p.fc + (cp - p.from) * (p.one ? 1 : 2) } : null;
  }

  // ─── which looks belong to which bytes ───
  // { from: [], to: [], at: [] } in order: at is where in the file the list of changes begins, 0 for none.
  runs(i, wide13) {
    const { b, n, at, cp } = this.places(i, 4);
    const r = [];
    const seen = new Set();
    for (let k = 0; k < n && this.out.on(); k++) {
      const page = (u32(b, at(k)) & 0x3fffff) * 512;
      if (seen.has(page)) continue;
      // Words whose looks can't be read may be hidden or deleted ones: they are left out.
      const lost = () => { this.out.more = true; if (!wide13 && cp[k + 1] > cp[k]) r.push([cp[k], cp[k + 1], -1, 0]); };
      if (page + 512 > this.W.length) { lost(); continue; }
      seen.add(page);
      const c = this.W[page + 511];
      const each = wide13 ? 13 : 1;
      if (!c || c * (4 + each) + 4 > 511) { lost(); continue; }
      const begin = wide13 ? [] : [...this.W.subarray(page + (c + 1) * 4, page + (c + 1) * 4 + c)].map((x) => page + x * 2);
      for (let j = 0; j < c; j++) {
        const from = u32(this.W, page + j * 4);
        const to = u32(this.W, page + j * 4 + 4);
        const w = this.W[page + (c + 1) * 4 + j * each] * 2;
        let its = w ? page + w : 0;
        // A look of words that is cut short may have lost what hides them or marks them deleted: like one that can't be read.
        if (!wide13 && its) {
          const many = this.W[its];
          const end = its + 1 + many;
          const next = begin.reduce((a, x) => (x > its && x < a ? x : a), page + 511);
          const over = rest(this.W, end, next);
          if (over) this.out.more = true;
          if (end > page + 511 || (over && (!many || hides(this.W, end, next))) || !changes(this.W.subarray(its + 1, end), () => {}, true)) { this.out.more = true; its = -1; }
        }
        if (to > from) r.push([from, to, its, page + 511]);
      }
    }
    r.sort((x, y) => x[0] - y[0]);
    return r;
  }
  run(list, fc) {
    let a = 0;
    let z = list.length - 1;
    while (a < z) { const m = (a + z + 1) >> 1; if (list[m][0] <= fc) a = m; else z = m - 1; }
    return list[a] && list[a][0] <= fc && fc < list[a][1] ? list[a] : null;
  }

  // ─── fonts, styles and lists ───
  fonts() {
    const b = this.tableAt(15);
    this.font = [];
    let xml = '';
    for (let i = 0, o = 4; i < Math.min(4000, u16(b, 0)) && o < b.length; i++) {
      const n = u8(b, o) + 1;
      const name = wide(b.subarray(0, Math.min(b.length, o + n)), o + 40, 64).split('\0')[0];
      const f = u8(b, o + 1);
      this.font.push(name);
      xml += `<w:font w:name="${esc(name)}"><w:pitch w:val="${(f & 3) === 1 ? 'fixed' : 'variable'}"/><w:family w:val="${['auto', 'roman', 'swiss', 'modern', 'script', 'decorative'][(f >> 4) & 7] || 'auto'}"/></w:font>`;
      o += n;
    }
    return xml;
  }
  sheet() {
    const b = this.tableAt(1);
    const head = u16(b, 0);
    this.style = [];
    this.std = [];
    this.first = { hps: 20, f: u16(b, 2 + 12), fo: u16(b, 2 + 16) };
    if (head >= 20) this.first.fbi = u16(b, 2 + 18);
    const base = u16(b, 4);
    let o = 2 + head;
    for (let i = 0; i < Math.min(4095, u16(b, 2)) && o + 2 <= b.length; i++) {
      const n = u16(b, o);
      const s = b.subarray(o + 2, o + 2 + n);
      o += 2 + n + (n & 1);
      if (n < 10) { this.std.push(null); continue; }
      const kind = u16(s, 2) & 15;
      let at = base + 2 + (u16(s, base) + 1) * 2;
      const upx = [];
      let cut = false;
      let end = at;
      for (let k = 0; k < (u16(s, 4) & 15); k++) { const z = u16(s, at); if (at + 2 + z > s.length) { this.out.more = cut = true; } if (at + 2 > s.length) break; upx.push(s.subarray(at + 2, at + 2 + z)); end = at + 2 + z; at = end + (z & 1); }
      const over = rest(s, end, s.length);
      const chpx = (kind === 1 ? upx[1] : kind === 2 ? upx[0] : 0) || NONE;
      this.std.push({ kind, base: u16(s, 2) >> 4, papx: kind === 1 ? (upx[0] || NONE).subarray(2) : NONE, chpx, over, cut: cut || (over && (!chpx.length || hides(s, end, s.length))) });
    }
    this.off = o !== b.length; // the styles don't end where their table does: one of them is longer or shorter than it says
  }
  // What a style comes to, with those it is built on: { p, c }.
  styled(i, deep = 0) {
    if (this.style[i]) return this.style[i];
    const s = this.std[i];
    if (!s || deep > 30) return { p: {}, c: s && s.kind === 2 ? {} : { ...this.first } };
    this.style[i] = { p: {}, c: s.kind === 2 ? {} : { ...this.first } }; // (one that is built on itself ends here)
    if (s.over) this.out.more = true;
    const up = s.base !== 0xfff && s.base !== i ? this.styled(s.base, deep + 1) : { p: {}, c: s.kind === 2 ? {} : { ...this.first } };
    const p = { ...up.p };
    const c = { ...up.c };
    this.applyPara(p, s.papx);
    changes(s.chpx, (op, b, o) => charChange(c, up.c, op, b, o));
    return (this.style[i] = { p, c });
  }
  applyPara(p, list, t, deep = 0) {
    changes(list, (op, b, o, n) => {
      if (op === 0x6646 || op === 0x646b) {
        const at = u32(b, o);
        if (deep > 4 || at + 2 > this.D.length) return undefined;
        this.applyPara(p, this.D.subarray(at + 2, at + 2 + Math.max(0, i16(this.D, at))), t, deep + 1);
        return false;
      }
      const kind = (op >> 10) & 7;
      if (kind === 1) { paraChange(p, op, b, o, n); if (op === 0x460b || (op === 0x260a && p.lfo > 0)) this.listed(p); } else if (kind === 5 && t) tableChange(t, op, b, o, n);
      return undefined;
    });
  }
  lists() {
    const b = this.tableAt(73);
    this.list = new Map();
    this.lfo = [];
    let nums = '';
    let made = '';
    let o = u32(this.W, 0x9a + 73 * 8) + b.length; // the levels stand behind what the file says is the table's length
    if (!b.length) return '';
    const T = this.T;
    const level = () => {
      if (o + 28 > T.length) return null;
      const c = u8(T, o + 24);
      const p = u8(T, o + 25);
      const f = u8(T, o + 5);
      const l = { from: Math.max(0, i32(T, o)), nfc: u8(T, o + 4), jc: f & 3, legal: f & 4, keeps: f & 8, back: u8(T, o + 26), suff: u8(T, o + 15), papx: T.subarray(o + 28, o + 28 + p), chpx: T.subarray(o + 28 + p, o + 28 + p + c), spots: [...T.subarray(o + 6, o + 15)] };
      o += 28 + p + c;
      l.t = wide(T, o + 2, Math.min(255, u16(T, o)));
      o += 2 + u16(T, o) * 2;
      return l;
    };
    const lvlXml = (l, i) => {
      let t = '';
      if (l.nfc === 23) { t = l.t.slice(0, 1); } else for (let k = 0; k < l.t.length; k++) { const c = l.t.charCodeAt(k); t += c < 9 ? `%${c + 1}` : l.t[k]; }
      const c = {};
      changes(l.chpx, (op, b2, o2) => charChange(c, {}, op, b2, o2));
      return `<w:lvl w:ilvl="${i}"><w:start w:val="${l.from}"/><w:numFmt w:val="${NUMBER[l.nfc] || 'decimal'}"/>${l.keeps ? `<w:lvlRestart w:val="${l.back}"/>` : ''}${l.legal ? '<w:isLgl/>' : ''}<w:suff w:val="${['tab', 'space', 'nothing'][l.suff] || 'tab'}"/><w:lvlText w:val="${esc(t)}"/><w:lvlJc w:val="${['left', 'center', 'right'][l.jc] || 'left'}"/><w:rPr>${this.look(c, {})}</w:rPr></w:lvl>`;
    };
    for (let i = 0; i < Math.min(4000, u16(b, 0)) && 2 + (i + 1) * 28 <= b.length; i++) {
      const at = 2 + i * 28;
      const one = u8(b, at + 26) & 1;
      const l = { id: i, levels: [] };
      for (let k = 0; k < (one ? 1 : 9); k++) { const v = level(); if (!v) break; l.levels.push(v); }
      this.list.set(i32(b, at), l);
      made += `<w:abstractNum w:abstractNumId="${i}">${l.levels.map(lvlXml).join('')}</w:abstractNum>`;
    }
    const f = this.tableAt(74);
    const n = Math.min(4000, u32(f, 0), Math.floor((f.length - 4) / 16));
    let at = 4 + n * 16;
    const back = o;
    for (let i = 0; i < n; i++) {
      const l = this.list.get(i32(f, 4 + i * 16));
      const its = { list: l, levels: [] };
      this.lfo.push(its);
      at += 4;
      let over = '';
      for (let k = 0; k < Math.min(9, u8(f, 4 + i * 16 + 12)) && at + 8 <= f.length; k++) {
        const bits = u32(f, at + 4);
        const lvl = Math.min(8, bits & 15);
        const from = Math.max(0, i32(f, at));
        at += 8;
        let mine = '';
        if (bits & 32) { o = f.byteOffset - T.byteOffset + at; const v = level(); if (!v) break; at = o - (f.byteOffset - T.byteOffset); its.levels[lvl] = v; mine = lvlXml(v, lvl); }
        over += `<w:lvlOverride w:ilvl="${lvl}">${bits & 16 && !(bits & 32) ? `<w:startOverride w:val="${from}"/>` : ''}${mine}</w:lvlOverride>`;
      }
      if (l) nums += `<w:num w:numId="${i + 1}"><w:abstractNumId w:val="${l.id}"/>${over}</w:num>`;
    }
    o = back;
    return made + nums;
  }
  listed(p) {
    const f = p.lfo > 0 && this.lfo ? this.lfo[p.lfo - 1] : null; // (a reference below 0 is one too, that leaves the indents alone)
    const l = f && (f.levels[p.lvl || 0] || f.list?.levels[p.lvl || 0]);
    if (l) changes(l.papx, (op, b, o, n) => { if (((op >> 10) & 7) === 1 && op !== 0x460b && op !== 0x260a) paraChange(p, op, b, o, n); });
  }

  // ─── the look of a word, as .docx says it ───
  // d: what goes without saying.
  look(c, d = this.first) {
    let x = '';
    const f = [['w:ascii', c.f], ['w:hAnsi', c.fo], ['w:cs', c.fbi]].filter(([, v]) => v !== undefined && this.font?.[v]).map(([k, v]) => ` ${k}="${esc(this.font[v])}"`).join('');
    if (f && (c.f !== d.f || c.fo !== d.fo || c.fbi !== d.fbi)) x += `<w:rFonts${f}/>`;
    const on = (k, tag) => { if (c[k] !== undefined && !!c[k] !== !!d[k]) x += c[k] ? `<w:${tag}/>` : `<w:${tag} w:val="0"/>`; };
    on('b', 'b'); on('i', 'i'); on('bBi', 'bCs'); on('iBi', 'iCs'); on('caps', 'caps'); on('small', 'smallCaps'); on('hide', 'vanish'); on('rtl', 'rtl'); on('cs', 'cs');
    if (c.strike || c.twice) x += '<w:strike/>';
    if (c.u !== undefined && c.u !== d.u) x += `<w:u w:val="${LINE[c.u] || (c.u ? 'single' : 'none')}"/>`;
    if (c.color !== undefined && c.color !== d.color) x += `<w:color w:val="${c.color || 'auto'}"/>`;
    if (c.hps && c.hps !== d.hps) x += `<w:sz w:val="${Math.min(3276, c.hps)}"/>`;
    if (c.hpsBi && c.hpsBi !== d.hpsBi) x += `<w:szCs w:val="${Math.min(3276, c.hpsBi)}"/>`;
    if (MARKER[c.hl]) x += `<w:highlight w:val="${MARKER[c.hl]}"/>`;
    if (c.shd) x += `<w:shd w:val="clear" w:color="auto" w:fill="${c.shd}"/>`;
    if (c.va === 1 || c.va === 2) x += `<w:vertAlign w:val="${c.va === 1 ? 'superscript' : 'subscript'}"/>`;
    if (c.space) x += `<w:spacing w:val="${c.space}"/>`;
    if (c.pos) x += `<w:position w:val="${c.pos}"/>`;
    return x;
  }
  // The look at one place in the text, for a paragraph of a style.
  charAt(hit, r, istd) {
    if (r?.[2] === -1) return { gone: true, xml: '' };
    const key = `${istd}|${r ? r[2] : 0}|${hit.p.prm}`;
    let c = this.chars.get(key);
    if (c) return c;
    const base = this.styled(istd).c;
    let from = base;
    let lost = false; // a style for words that is cut short, or gone with a cut: it may have hidden them
    c = { ...base };
    const each = (op, b, o) => {
      if (op === 0x4a30) { // a style for words, on top of the paragraph's
        const kept = {};
        for (const k of ['spec', 'pic', 'obj', 'ole', 'data', 'gone', 'rtl', 'cs']) if (c[k] !== undefined) kept[k] = c[k];
        const chain = [];
        if (this.off && this.std[u16(b, o)]?.kind !== 2) lost = true;
        for (let s = this.std[u16(b, o)]; s && s.kind === 2 && chain.length < 30; s = this.std[s.base]) { chain.unshift(s.chpx); if (s.over) this.out.more = true; if (s.cut) lost = true; }
        c = { ...base };
        for (const x of chain) if (!changes(x, (op2, b2, o2) => charChange(c, base, op2, b2, o2))) lost = true;
        from = { ...c };
        Object.assign(c, kept);
      } else if (op === 0x2a33) c = { ...base, spec: c.spec };
      else if (((op >> 10) & 7) === 2) charChange(c, from, op, b, o);
    };
    if (r && r[2]) { const n = this.W[r[2]]; changes(this.W.subarray(r[2] + 1, Math.min(r[3], r[2] + 1 + n)), each); }
    this.prm(hit.p.prm, each);
    if (lost) { this.out.more = true; c.gone = true; }
    c.xml = this.look(c);
    if (this.chars.size < 50000) this.chars.set(key, c);
    return c;
  }
  prm(v, each) {
    if (!v) return;
    if (v & 1) changes(this.prcs[v >> 1] || NONE, each);
    else if (PRM[(v >> 1) & 127]) { const b = Buffer.from([v >> 8]); each(PRM[(v >> 1) & 127], b, 0, 1); }
  }
  // The paragraph that ends at a place: { p, istd, t: its row }.
  paraAt(cp) {
    const hit = this.fcOf(cp);
    const r = hit && this.run(this.papx, hit.fc);
    const key = `${r ? r[2] : 0}|${hit ? hit.p.prm : 0}`;
    let q = this.paras.get(key);
    if (q) return q;
    let list = NONE;
    let istd = 0;
    if (r && r[2]) {
      const n = this.W[r[2]];
      const at = n ? r[2] + 1 : r[2] + 2;
      const end = at + (n ? n * 2 - 1 : this.W[r[2] + 1] * 2);
      const all = this.W.subarray(at, Math.min(r[3], end));
      if (end > r[3] || all.length < 2) this.out.more = true; // (cut short: a paragraph's look begins with its style)
      istd = u16(all, 0);
      list = all.subarray(2);
    }
    if (!this.std[istd] || this.std[istd].kind !== 1) istd = 0;
    const p = { ...this.styled(istd).p, inTable: false, ttp: false, itap: undefined, cell: false, row: false };
    const t = { at: [], cells: [], gap: 0, bd: [] };
    this.applyPara(p, list, t);
    if (hit) this.prm(hit.p.prm, (op, b, o, n) => { if (((op >> 10) & 7) === 1) paraChange(p, op, b, o, n); });
    q = { p, istd, t };
    if (p.inTable && !(p.itap > 0)) p.itap = 1;
    p.itap = Math.min(40, Math.max(0, p.itap || 0));
    if (this.paras.size < 50000) this.paras.set(key, q);
    return q;
  }

  // ─── paragraphs ───
  paraXml(q, mark, sect = '') {
    const { p } = q;
    const key = `${mark}`;
    if (!sect && q.xml && q.xml[0] === key) return q.xml[1];
    let x = '';
    if (p.next) x += '<w:keepNext/>';
    if (p.lines) x += '<w:keepLines/>';
    if (p.above) x += '<w:pageBreakBefore/>';
    if (p.rtl) x += '<w:bidi/>';
    if (p.close) x += '<w:contextualSpacing/>';
    if (p.drop) x += `<w:framePr w:dropCap="drop" w:lines="${Math.min(10, p.drop)}"/>`;
    const no = Math.abs(p.lfo || 0);
    const listed = no && no < 0x7ff && this.lfo[no - 1]?.list;
    if (listed) x += `<w:numPr><w:ilvl w:val="${p.lvl || 0}"/><w:numId w:val="${no}"/></w:numPr>`;
    const bd = Object.entries(p.bd || {}).filter(([, b]) => b).map(([k, b]) => edgeXml(k, b)).join('');
    if (bd) x += `<w:pBdr>${bd}</w:pBdr>`;
    if (p.shd) x += `<w:shd w:val="clear" w:color="auto" w:fill="${p.shd}"/>`;
    if (p.tabs?.size) x += `<w:tabs>${[...p.tabs].sort((a, b) => a[0] - b[0]).slice(0, 64).map(([at, d]) => `<w:tab w:val="${['left', 'center', 'right', 'decimal', 'bar'][d & 7] || 'left'}" w:pos="${at}"${(d >> 3) & 7 ? ` w:leader="${['', 'dot', 'hyphen', 'underscore', 'heavy', 'middleDot'][(d >> 3) & 7] || 'dot'}"` : ''}/>`).join('')}</w:tabs>`;
    const sp = [p.sb && !p.autoB && ` w:before="${p.sb}"`, p.sa && !p.autoA && ` w:after="${p.sa}"`, p.autoB && ' w:before="280"', p.autoA && ' w:after="280"', p.line && p.line[0] && (p.line[1] ? ` w:line="${Math.abs(p.line[0])}"` : ` w:line="${Math.abs(p.line[0])}" w:lineRule="${p.line[0] < 0 ? 'exact' : 'atLeast'}"`)].filter(Boolean).join('');
    if (sp) x += `<w:spacing${sp}/>`;
    const l = p.il ?? (p.rtl ? p.xr : p.xl) ?? 0;
    const r = p.ir ?? (p.rtl ? p.xl : p.xr) ?? 0;
    if (l || r || p.fi || listed) x += `<w:ind w:left="${l}" w:right="${r}"${p.fi < 0 ? ` w:hanging="${-p.fi}"` : ` w:firstLine="${p.fi || 0}"`}/>`;
    if (p.jc) { let j = p.jc[0]; if (p.jc[1] && p.rtl && (j === 0 || j === 2)) j = 2 - j; if (j) x += `<w:jc w:val="${j === 1 ? 'center' : j === 2 ? 'right' : 'both'}"/>`; }
    x = `<w:pPr>${x}<w:rPr>${mark}</w:rPr>${sect}</w:pPr>`;
    if (!sect) q.xml = [key, x];
    return x;
  }
  // The words from one place to another, with their looks. E: { base: where this story begins, rels, spots: drawings by place, … }
  runXml(from, to, istd, E) {
    let x = '';
    for (let cp = from; cp < to && this.out.on();) {
      const hit = this.fcOf(cp);
      if (!hit) break;
      const r = this.run(this.chpx, hit.fc);
      let end = Math.min(to, hit.p.to);
      if (r) end = Math.min(end, cp + Math.max(1, Math.ceil((r[1] - hit.fc) / (hit.p.one ? 1 : 2))));
      else { const next = this.chpx[this.after(hit.fc)]; if (next) end = Math.min(end, cp + Math.max(1, Math.ceil((next[0] - hit.fc) / (hit.p.one ? 1 : 2)))); }
      // Words no look is listed for may be hidden or deleted ones, like those whose look can't be read (runs).
      if (!r) this.out.more = true;
      const c = r ? this.charAt(hit, r, istd) : { gone: true };
      if (!c.gone) { const inner = this.wordsXml(cp, end, c, E); if (inner) { x += `<w:r><w:rPr>${c.xml}</w:rPr>${inner}</w:r>`; this.out.on(c.xml.length); } }
      cp = end;
    }
    return x;
  }
  after(fc) { let a = 0; let z = this.chpx.length; while (a < z) { const m = (a + z) >> 1; if (this.chpx[m][0] > fc) z = m; else a = m + 1; } return a; }
  wordsXml(from, to, c, E) {
    let x = '';
    let t = '';
    E.open = E.open || []; // the fields that have begun, up to their result: true
    const say = () => { if (t) { this.out.on(t.length); x += E.open.includes(true) ? `<w:instrText>${esc(t)}</w:instrText>` : `<w:t xml:space="preserve">${esc(t)}</w:t>`; t = ''; } };
    for (let i = from; i < to; i++) {
      const n = this.text.charCodeAt(i);
      if (E.marks?.size && E.marks.has(i - E.base)) { say(); x += E.marks.get(i - E.base); E.marks.delete(i - E.base); } // a note whose sign was typed by hand
      if (n >= 32 && !(c.sym && c.spec)) { t += this.text[i]; continue; }
      if (c.sym && c.spec) { say(); x += `<w:sym w:font="${esc(this.font[c.sym[0]] || 'Symbol')}" w:char="${c.sym[1].toString(16).padStart(4, '0')}"/>`; continue; }
      say();
      if (!this.out.on(20)) break;
      if (n === 9) x += '<w:tab/>';
      else if (n === 11 || n === 7 || n === 13) x += '<w:br/>';
      else if (n === 12) x += '<w:br w:type="page"/>';
      else if (n === 14) x += '<w:br w:type="column"/>';
      else if (n === 30) x += '<w:noBreakHyphen/>';
      else if (n === 31) x += '<w:softHyphen/>';
      else if (n === 19) { if (E.open.length < 200) E.open.push(true); if (!this.whole.has(i)) E.loose = true; x += '<w:fldChar w:fldCharType="begin"/>'; } else if (n === 20) { if (E.open.length) E.open[E.open.length - 1] = false; x += '<w:fldChar w:fldCharType="separate"/>'; } else if (n === 21) { E.open.pop(); x += '<w:fldChar w:fldCharType="end"/>'; } else if (c.spec) {
        if (n === 1 && c.pic !== undefined && !c.data && !c.ole) x += this.inline(c.pic, E);
        else if (n === 8) x += this.anchored(i - E.base, E);
        else if (n === 2) x += E.note || this.noteAt(i - E.base, E);
        else if (n === 0) x += '<w:fldChar w:fldCharType="begin"/><w:instrText>PAGE</w:instrText><w:fldChar w:fldCharType="separate"/><w:fldChar w:fldCharType="end"/>';
      }
    }
    say();
    return x;
  }
  noteAt(at, E) { const n = E.refs?.get(at); return n || ''; }

  // Everything from one place to another: paragraphs and tables. sects: where a section ends, to its description.
  story(from, to, E, sects) {
    const list = [];
    const stop = sects ? /[\r\x07\f]/g : /[\r\x07]/g;
    let a = from;
    stop.lastIndex = from;
    for (let m = stop.exec(this.text); m && m.index < to && this.out.on(); m = stop.exec(this.text)) {
      const at = m.index;
      if (m[0] === '\f' && !sects.has(at + 1)) continue;
      if (m[0] === '\r' && !sects?.has(at + 1) && this.joined(at)) continue;
      if (!this.out.on(60)) break;
      list.push([a, at]);
      a = at + 1;
    }
    if (a < Math.min(to, this.text.length)) list.push([a, Math.min(to, this.text.length)]);
    return this.blocks(list.map(([s, e]) => { const q = this.paraAt(Math.min(e, this.text.length - 1)); return { s, e, q, d: q.p.itap, sect: sects?.get(e + 1) }; }), 0, E);
  }
  // The mark at the end of a paragraph was deleted, or is hidden: the next one goes on in the same line.
  joined(at) {
    const hit = this.fcOf(at);
    const r = hit && this.run(this.chpx, hit.fc);
    if (!hit || !r || at + 1 >= this.text.length) return false;
    const q = this.paraAt(at);
    return r[2] !== -1 && !!this.charAt(hit, r, q.istd).gone && this.paraAt(at + 1).p.itap === q.p.itap;
  }
  one(b, E) {
    const hit = this.fcOf(Math.min(b.e, this.text.length - 1));
    const mark = hit ? this.charAt(hit, this.run(this.chpx, hit.fc), b.q.istd).xml : '';
    if (E.loose) { E.open = []; E.loose = false; } // (a field without an end hides nothing after its own paragraph)
    const runs = this.runXml(b.s, b.e, b.q.istd, E);
    const x = `<w:p>${this.paraXml(b.q, mark, b.sect && !b.last ? b.sect : '')}${runs}</w:p>`;
    this.out.on(x.length - runs.length);
    return x;
  }
  blocks(list, depth, E) {
    const out = [];
    for (let i = 0; i < list.length && this.out.on();) {
      if (list[i].d <= depth || depth >= 6) { out.push(this.one(list[i++], E)); continue; }
      let j = i;
      while (j < list.length && list[j].d > depth) j++;
      out.push(this.tables(list.slice(i, j), depth + 1, E));
      i = j;
    }
    return out.join('');
  }
  // Paragraphs that are all in tables of this depth or deeper.
  tables(list, depth, E) {
    const out = [];
    let rows = [];
    let cells = [];
    let cell = [];
    const flush = () => { if (rows.length) out.push(this.table(rows, depth, E)); rows = []; };
    for (const b of list) {
      const mine = b.d === depth;
      if (mine && (depth === 1 ? b.q.p.ttp : b.q.p.row)) {
        if (cell.length) cells.push(cell); // (a cell without its end)
        const t = b.q.t;
        if (this.text.slice(b.s, b.e).trim()) cells.push([b]);
        if (rows.length && (!!rows[0].t.rtl !== !!t.rtl || rows.length >= 5000)) flush();
        if (cells.length) rows.push({ t, cells });
        cells = [];
        cell = [];
        continue;
      }
      cell.push(b);
      if (mine && (depth === 1 ? this.text[b.e] === '\x07' : b.q.p.cell)) { cells.push(cell); cell = []; }
    }
    flush();
    // What no row ever ends: ordinary paragraphs, so that no words are lost.
    const left = [...cells.flat(), ...cell];
    if (left.length) out.push(...left.map((b) => this.one(b, E)));
    return out.join('');
  }
  table(rows, depth, E) {
    // The columns: every edge of every row, those that are all but the same taken together.
    let edges = [];
    for (const r of rows) {
      const n = r.cells.length;
      if (r.t.at.length < 2 || r.t.at.some((x, i) => i && x < r.t.at[i - 1])) r.at = Array.from({ length: n + 1 }, (_, i) => i * Math.floor(9000 / n));
      else { r.at = r.t.at.slice(0, n + 1); while (r.at.length < n + 1) r.at.push(r.at[r.at.length - 1] + 720); }
      edges.push(...r.at);
    }
    edges = [...new Set(edges)].sort((a, b) => a - b);
    let grid;
    for (let near = 12; ; near *= 2) { grid = []; for (const x of edges) if (!grid.length || x - grid[grid.length - 1] > near) grid.push(x); if (grid.length <= 150) break; }
    const col = (x) => { let a = 0; let z = grid.length - 1; while (a < z) { const m = (a + z + 1) >> 1; if (grid[m] <= x) a = m; else z = m - 1; } return a; };
    const top = rows[0].t;
    const empty = (cell) => cell.length === 1 && cell[0].s >= cell[0].e;
    let x = `<w:tbl><w:tblPr>${top.rtl ? '<w:bidiVisual/>' : ''}`;
    let jc = top.jc?.[0] || 0;
    if (top.jc?.[1] && top.rtl && jc !== 1) jc = 2 - jc;
    if (jc === 1 || jc === 2) x += `<w:jc w:val="${jc === 1 ? 'center' : 'right'}"/>`;
    const pad = { top: 0, left: top.gap, bottom: 0, right: top.gap, ...top.pad };
    x += `<w:tblInd w:w="${grid[0]}" w:type="dxa"/><w:tblCellMar>${SIDE.map((k) => `<w:${k} w:w="${pad[k]}" w:type="dxa"/>`).join('')}</w:tblCellMar></w:tblPr><w:tblGrid>${grid.slice(1).map((g, i) => `<w:gridCol w:w="${g - grid[i]}"/>`).join('')}</w:tblGrid>`;
    const out = [x];
    rows.forEach((r, ri) => {
      if (!this.out.on(200)) return;
      const t = r.t;
      const before = col(r.at[0]);
      let row = `<w:tr><w:trPr>${before ? `<w:gridBefore w:val="${before}"/>` : ''}${t.h ? `<w:trHeight w:val="${Math.abs(t.h)}"${t.h < 0 ? ' w:hRule="exact"' : ''}/>` : ''}${t.head ? '<w:tblHeader/>' : ''}</w:trPr>`;
      let last = before;
      for (let i = 0; i < r.cells.length;) {
        const c = t.cells[i] || { bd: [] };
        const its = [...r.cells[i]];
        let j = i + 1;
        // Cells joined with the one before them: one wide cell; should one of them hold words after all, they stay.
        // (Which of its two signs means "the first" differs between Microsoft's description and other programs: the first one is what comes first.)
        while (j < r.cells.length && c.hm && t.cells[j]?.hm && t.cells[j].hm !== c.hm && t.cells[j].hm !== 3) { if (!empty(r.cells[j])) its.push(...r.cells[j]); j++; }
        const to = Math.max(last + 1, col(r.at[j]));
        const span = Math.min(200, to - last);
        last = to;
        const joined = c.vm === 1 && its.every((b) => b.s >= b.e);
        const bd = SIDE.map((k, n) => {
          let b = c.bd[n];
          if (b === undefined && t.bd.length) b = t.bd[n === 0 ? (ri ? 4 : 0) : n === 2 ? (ri === rows.length - 1 ? 2 : 4) : n === 1 ? (i ? 5 : 1) : j >= r.cells.length ? 3 : 5];
          return b ? edgeXml(k, b) : b === null ? `<w:${k} w:val="nil"/>` : '';
        }).join('');
        const own = c.pad || t.pad !== top.pad || t.gap !== top.gap ? `<w:tcMar>${SIDE.map((k) => `<w:${k} w:w="${{ left: t.gap, right: t.gap, top: 0, bottom: 0, ...t.pad, ...c.pad }[k]}" w:type="dxa"/>`).join('')}</w:tcMar>` : '';
        row += `<w:tc><w:tcPr>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ''}${c.vm === 3 ? '<w:vMerge w:val="restart"/>' : joined ? '<w:vMerge/>' : ''}${bd ? `<w:tcBorders>${bd}</w:tcBorders>` : ''}${c.shd ? `<w:shd w:val="clear" w:color="auto" w:fill="${c.shd}"/>` : ''}${own}${c.flow ? `<w:textDirection w:val="${c.flow & 2 ? 'btLr' : 'tbRl'}"/>` : ''}${c.va ? `<w:vAlign w:val="${c.va === 1 ? 'center' : 'bottom'}"/>` : ''}</w:tcPr>`;
        row += `${this.blocks(its, depth, E)}</w:tc>`;
        i = j;
      }
      out.push(row, '</w:tr>');
    });
    out.push('</w:tbl>');
    return out.join('');
  }

  // ─── pictures and drawings ───
  // A picture in the line of words. It is described in the Data stream: its size, a shape, and the picture itself.
  inline(at, E) {
    const D = this.D;
    const all = u32(D, at);
    const head = u16(D, at + 4);
    if (at + 68 > D.length || head < 44 || all < head) return '';
    const mm = u16(D, at + 6);
    const w = Math.round((u16(D, at + 28) * (u16(D, at + 32) || 1000)) / 1000) * 635;
    const h = Math.round((u16(D, at + 30) * (u16(D, at + 34) || 1000)) / 1000) * 635;
    const end = Math.min(D.length, at + all);
    let o = at + head;
    let shape = null;
    let name = '';
    let linked = false;
    if (mm === 0x64 || mm === 0x66) {
      if (mm === 0x66) { linked = true; o += 1 + u8(D, o); }
      for (const r of recs(D, o, end)) {
        if (r.t === 0xf004 && !shape) shape = shapeOf(D, r);
        else if (r.t === 0xf007 && !name) name = blipName('d', D, r.o + 36 + u8(D, r.o + 33)) || '';
        else if (BLIP[r.t] && !name) name = blipName('d', D, r.o - 8) || '';
      }
    }
    if (shape && !name && shape.type !== 75 && !linked) return drawing('inline', w, h, this.shapeXml(shape, [0, 0, w, h], E, 0));
    const id = E.rels.add('image', name || `old/none.${linked ? 'linked' : 'wmf'}`);
    return drawing('inline', w, h, `<pic:pic><pic:blipFill><a:blip r:embed="${id}"/>${shape ? cropXml(shape) : ''}</pic:blipFill><pic:spPr>${placeXml(shape ? { p: shape.p, flags: 0 } : { p: new Map(), flags: 0 }, [0, 0, w, h])}${shape && flag(shape, 0x1ff, 3, false) ? lineXml(shape, { ...this.ctx, rels: E.rels }) : ''}</pic:spPr></pic:pic>`, shape && words(shape, 0x381));
  }
  drawings() {
    const b = this.tableAt(50);
    this.spots = [new Map(), new Map()];
    if (b.length < 8) return;
    const group = [...recs(b, 0, Math.min(b.length, 8 + u32(b, 4)))][0];
    if (group?.t === 0xf000) this.ctx.pics = store(b, group, this.own, 'w', this.W);
    const room = { n: 20000 };
    for (let o = group ? group.end : 0, n = 0; o + 9 <= b.length && n < 2; n++) {
      const d = [...recs(b, o + 1, Math.min(b.length, o + 9 + u32(b, o + 5)))][0];
      if (!d) break;
      const all = find(b, d, 0xf003);
      const g = all && groupOf(b, all, room);
      for (const s of g?.kids || []) this.shapes.set(s.id, s);
      o = d.end;
    }
    if (room.more) this.out.more = true;
    [40, 41].forEach((i, k) => { const p = this.places(i, 26); for (let n = 0; n < p.n; n++) this.spots[k].set(p.cp[n], p.b.subarray(p.at(n), p.at(n) + 26)); });
  }
  anchored(at, E) {
    const f = E.spots?.get(at);
    const s = f && this.shapes.get(u32(f, 0));
    if (!s) return '';
    const [l, t, r, b] = [4, 8, 12, 16].map((o) => Math.max(-40000, Math.min(40000, i32(f, o))) * 635);
    const bits = u16(f, 20);
    const wrap = (bits >> 5) & 15;
    const of = (id, now, list) => list[s.p.get(id) ?? now] || list[now];
    const X = [of(0x390, (bits >> 1) & 3, ['margin', 'page', 'column', 'character']), ['', 'left', 'center', 'right', 'inside', 'outside'][s.p.get(0x38f) || 0]];
    const Y = [of(0x392, (bits >> 3) & 3, ['margin', 'page', 'paragraph', 'line']), ['', 'top', 'center', 'bottom', 'top', 'bottom'][s.p.get(0x391) || 0]];
    const side = (tag, [from, al], off) => `<wp:${tag} relativeFrom="${from}">${al ? `<wp:align>${al}</wp:align>` : `<wp:posOffset>${off}</wp:posOffset>`}</wp:${tag}>`;
    const w = Math.max(0, r - l);
    const h = Math.max(0, b - t);
    const inner = this.shapeXml(s, [0, 0, w, h], E, 0);
    if (!inner) return '';
    const how = { 0: 'wrapSquare', 1: 'wrapTopAndBottom', 2: 'wrapSquare', 3: 'wrapNone', 4: 'wrapTight', 5: 'wrapThrough' }[wrap] || 'wrapNone';
    return drawing('anchor', w, h, inner, words(s, 0x381), `${side('positionH', X, l)}${side('positionV', Y, t)}<wp:${how}/>`, ` distL="${s.p.get(0x384) ?? 114300}" distR="${s.p.get(0x386) ?? 114300}" behindDoc="${bits & 0x4000 || flag(s, 0x3bf, 5, false) ? 1 : 0}"`);
  }
  shapeXml(s, box, E, deep) {
    if (flag(s, 0x3bf, 1, false)) return ''; // hidden
    const ctx = { ...this.ctx, rels: E.rels };
    if (s.kids?.length) {
      const [l, t, r, b] = s.inner || [0, 0, 1, 1];
      const inner = s.kids.map((k) => { const c = k.child; return c ? this.shapeXml(k, [c[0], c[1], c[2] - c[0], c[3] - c[1]], E, deep + 1) : ''; }).join('');
      const tag = deep ? 'wpg:grpSp' : 'wpg:wgp';
      return inner && `<${tag}><wpg:grpSpPr>${placeXml({ ...s, kids: [] }, box, 'a:xfrm', `<a:chOff x="${l}" y="${t}"/><a:chExt cx="${Math.max(1, r - l)}" cy="${Math.max(1, b - t)}"/>`)}</wpg:grpSpPr>${inner}</${tag}>`;
    }
    const pic = pictured(s, ctx);
    const at = placeXml(s, box);
    if (pic !== null) return `<pic:pic><pic:blipFill><a:blip r:embed="${E.rels.add('image', pic || 'old/none.wmf')}"/>${cropXml(s)}</pic:blipFill><pic:spPr>${at}${geometryXml(s.type === 75 ? { ...s, type: 1 } : s)}${lineXml(s, ctx, false)}</pic:spPr></pic:pic>`;
    const art = words(s, 0xc0);
    let text = '';
    if (art) {
      const lines = art.split(/[\r\n\v]+/).slice(0, 500);
      const size = Math.max(8, Math.min(400, Math.round(((box[3] / 12700) * 1.4) / lines.length)));
      const c = flag(s, 0x1bf, 4, true) ? ink(s, 0x181, []) : ink(s, 0x1c0, []);
      const f = words(s, 0xc5);
      text = lines.map((l) => `<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr>${f ? `<w:rFonts w:ascii="${esc(f)}" w:hAnsi="${esc(f)}"/>` : ''}<w:color w:val="${c}"/><w:sz w:val="${size}"/></w:rPr><w:t>${esc(l)}</w:t></w:r></w:p>`).join('');
      return `<wps:wsp><wps:spPr>${at}<a:prstGeom prst="rect"/><a:noFill/><a:ln><a:noFill/></a:ln></wps:spPr><wps:txbx><w:txbxContent>${text}</w:txbxContent></wps:txbx><wps:bodyPr lIns="0" tIns="0" rIns="0" bIns="0" anchor="ctr" wrap="none"/></wps:wsp>`;
    }
    const id = s.p.get(0x80);
    const story = id && E.boxes?.[(id >>> 16) - 1];
    if (story && !E.inBox) {
      if (!story.used) { story.used = true; text = this.story(story.from, story.to, { ...E, base: story.from, inBox: true, spots: null, refs: null, marks: null, open: [], loose: false }, null); }
    }
    return `<wps:wsp><wps:spPr>${at}${geometryXml(s)}${fillXml(s, ctx, !LINES.has(s.type))}${lineXml(s, ctx)}</wps:spPr>${text ? `<wps:txbx><w:txbxContent>${text}</w:txbxContent></wps:txbx>` : ''}${bodyXml(s, 'wps:bodyPr')}</wps:wsp>`;
  }
  // The words of the text boxes: by the number a shape names them by.
  boxes(i, base, story) { const p = this.places(i, 22); return Array.from({ length: p.n }, (_, k) => { const [from, z] = this.within(p.cp[k], p.cp[k + 1], base, story); return { from, to: Math.max(from, z - 1) }; }); }
  // A stretch of one of the file's stories, never beyond its end.
  within(a, z, base, story) { const n = this.ccp[story]; if (a <= n && z <= n + 1) return [base + a, base + Math.min(z, n)]; this.out.more = true; return [base, base]; }

  // ─── sections, headers and footers, notes ───
  sections(E) {
    const p = this.places(6, 12);
    const hdd = this.tableAt(11);
    const base = this.ccp[0] + this.ccp[1];
    const cps = Array.from({ length: Math.floor(hdd.length / 4) }, (_, i) => u32(hdd, i * 4));
    const out = new Map();
    const n = Math.min(p.n, 3000);
    if (n < p.n) this.out.more = true;
    let last = '';
    for (let i = 0; i < n && this.out.on(); i++) {
      const at = u32(p.b, p.at(i) + 2);
      const s = {};
      if (at !== 0xffffffff && at + 2 <= this.W.length) changes(this.W.subarray(at + 2, at + 2 + Math.max(0, i16(this.W, at))), (op, b, o) => {
        const k = { 0x3009: 'kind', 0x300a: 'title', 0x500b: 'cols', 0x900c: 'gap', 0x300e: 'nfc', 0x3011: 'again', 0x501c: 'start', 0x7044: 'start', 0xb01f: 'w', 0xb020: 'h', 0xb021: 'l', 0xb022: 'r', 0x9023: 't', 0x9024: 'b', 0xb025: 'g', 0xb017: 'hd', 0xb018: 'ft', 0x3228: 'rtl', 0x3019: 'sep', 0x3005: 'even' }[op];
        if (k) s[k] = { 1: u8, 2: u16, 4: u16, 5: u16, 0: u8, 3: u32 }[op >> 13](b, o);
        if (op === 0x9023 || op === 0x9024) s[k] = i16(b, o); // (below 0: never moved by a tall header)
        if (op === 0xf203 || op === 0xf204) { s.each = s.each || []; const j = u8(b, o); if (j < 45) { s.each[j] = s.each[j] || [0, 0]; s.each[j][op - 0xf203] = u16(b, o + 1); } }
      });
      let x = '';
      for (const [k, tag, type] of [[0, 'header', 'even'], [1, 'header', 'default'], [2, 'footer', 'even'], [3, 'footer', 'default'], [4, 'header', 'first'], [5, 'footer', 'first']]) {
        if (!(cps[6 + i * 6 + k + 1] > cps[6 + i * 6 + k])) continue;
        const [a, z] = this.within(cps[6 + i * 6 + k], cps[6 + i * 6 + k + 1], base, 2);
        if (z <= a) continue;
        const rels = new Rels();
        const name = `word/${tag}${++this.headers}.xml`;
        const inner = this.story(a, Math.max(a, z - 1), { base, rels, spots: this.spots[1], boxes: E.headBoxes, fields: 0 }, null);
        this.out.part(name, `<w:${tag === 'header' ? 'hdr' : 'ftr'} ${NS}>${inner}</w:${tag === 'header' ? 'hdr' : 'ftr'}>`);
        this.out.rels(name, rels.list);
        x += `<w:${tag}Reference w:type="${type}" r:id="${E.rels.add(tag, name)}"/>`;
      }
      const cols = Math.min(44, (s.cols || 0) + 1);
      const each = s.even === 0 && s.each?.length >= cols ? s.each.slice(0, cols).map((c) => `<w:col w:w="${c?.[0] || 0}" w:space="${c?.[1] || 0}"/>`).join('') : '';
      x += `<w:type w:val="${['continuous', 'nextColumn', 'nextPage', 'evenPage', 'oddPage'][s.kind ?? 2] || 'nextPage'}"/><w:pgSz w:w="${s.w ?? 12240}" w:h="${s.h ?? 15840}"/><w:pgMar w:top="${s.t ?? 1440}" w:right="${s.r ?? 1800}" w:bottom="${s.b ?? 1440}" w:left="${s.l ?? 1800}" w:header="${s.hd ?? 720}" w:footer="${s.ft ?? 720}" w:gutter="${s.g ?? 0}"/>`;
      if (cols > 1) x += `<w:cols w:num="${cols}" w:space="${s.gap ?? 720}"${s.sep ? ' w:sep="1"' : ''}${each ? ' w:equalWidth="0"' : ''}>${each}</w:cols>`;
      if (s.again || s.nfc) x += `<w:pgNumType${s.again ? ` w:start="${s.start ?? 1}"` : ''}${s.nfc ? ` w:fmt="${NUMBER[s.nfc] || 'decimal'}"` : ''}/>`;
      if (s.title) x += '<w:titlePg/>';
      if (s.rtl) x += '<w:bidi/>';
      last = `<w:sectPr>${x}</w:sectPr>`;
      out.set(Math.min(p.cp[i + 1], this.ccp[0]), last);
    }
    return { ends: out, last };
  }
  // Footnotes and endnotes: their words as a part, and where the text names them.
  notes(refAt, txtAt, base, story, tag, E) {
    const r = this.places(refAt, 2);
    const t = this.tableAt(txtAt);
    if (!r.n) return;
    const rels = new Rels();
    const out = [];
    if (r.n > 5000) this.out.more = true;
    for (let i = 0; i < Math.min(r.n, 5000) && this.out.on(); i++) {
      const [a, z] = this.within(u32(t, i * 4), u32(t, i * 4 + 4), base, story);
      if (u16(r.b, r.at(i))) E.refs.set(r.cp[i], `<w:${tag}Reference w:id="${i + 1}"/>`);
      else E.marks.set(r.cp[i], `<w:${tag}Reference w:id="${i + 1}" w:customMarkFollows="1"/>`);
      if (z > a) out.push(`<w:${tag} w:id="${i + 1}">${this.story(a, z, { base, rels, spots: null, fields: 0, note: `<w:${tag}Ref/>` }, null)}</w:${tag}>`);
    }
    const name = `word/${tag}s.xml`;
    this.out.part(name, `<w:${tag}s ${NS}>${out.join('')}</w:${tag}s>`);
    this.out.rels(name, rels.list);
    E.rels.add(`${tag}s`, name);
  }
}
const edgeXml = (k, b) => `<w:${k} w:val="${b.k}" w:sz="${b.w}" w:space="${b.s}" w:color="${b.c || 'auto'}"/>`;
const drawing = (tag, w, h, inner, alt = '', place = '', more = '') => (inner ? `<w:drawing><wp:${tag}${more}>${place}<wp:extent cx="${w}" cy="${h}"/><wp:docPr${alt ? ` descr="${esc(alt)}"` : ''}/><a:graphic><a:graphicData>${inner}</a:graphicData></a:graphic></wp:${tag}></w:drawing>` : '');

function translate(box, out) {
  const W = box.get('WordDocument');
  const ident = u16(W, 0);
  if (ident === 0xa5dc || (ident === 0xa5ec && u16(W, 2) < 0xc1)) return { problem: 'old' };
  if (ident !== 0xa5ec) return { problem: 'damaged' };
  const flags = u16(W, 0x0a);
  if (flags & 0x100) return { problem: 'locked' };
  heard = out;
  const D = new Doc(box, out, box.get(flags & 0x200 ? '1Table' : '0Table'), flags & 0x200 ? 'u' : 't');
  if (!D.T.length || !D.pieces()) return { problem: 'damaged' };
  // A look that can't be read must not take the words with it.
  const care = (f, or) => { try { return f(); } catch { out.more = true; return or; } };
  D.chars = new Map();
  D.paras = new Map();
  D.lfo = [];
  const fontXml = care(() => D.fonts(), '');
  care(() => D.sheet());
  const numXml = care(() => D.lists(), '');
  D.chpx = care(() => D.runs(12, false), []);
  if (!D.chpx.length) return { problem: 'damaged' }; // what is hidden or deleted can't be told from the rest
  D.papx = care(() => D.runs(13, true), []);
  D.spots = [new Map(), new Map()];
  care(() => D.drawings());
  const at = D.ccp.map((_, i) => D.ccp.slice(0, i).reduce((x, y) => x + y, 0)); // where each story begins
  const rels = new Rels();
  const E = { base: 0, rels, spots: D.spots[0], refs: new Map(), marks: new Map(), fields: 0, boxes: D.boxes(56, at[6], 6), headBoxes: D.boxes(58, at[7], 7) };
  const { ends, last } = care(() => D.sections(E), { ends: new Map(), last: '' });
  D.notes(2, 3, at[1], 1, 'footnote', E);
  D.notes(46, 47, at[5], 5, 'endnote', E);
  const end = Math.min(D.ccp[0], D.text.length);
  ends.delete(D.ccp[0]);
  const body = D.story(0, end, E, ends);
  const main = 'word/document.xml';
  out.part(main, `<w:document ${NS}><w:body>${body}${last}</w:body></w:document>`);
  out.part('word/styles.xml', `<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr>${D.look(D.first, {})}</w:rPr></w:rPrDefault></w:docDefaults></w:styles>`);
  out.part('word/fonttable.xml', `<w:fonts ${NS}>${fontXml}</w:fonts>`);
  out.part('word/numbering.xml', `<w:numbering ${NS}>${numXml}</w:numbering>`);
  const dop = D.tableAt(31);
  out.part('word/settings.xml', `<w:settings ${NS}>${u8(dop, 0) & 1 ? '<w:evenAndOddHeaders/>' : ''}<w:defaultTabStop w:val="${u16(dop, 10) || 720}"/><w:compat><w:compatSetting w:name="compatibilityMode" w:val="15"/></w:compat></w:settings>`);
  for (const [t, n] of [['styles', 'styles'], ['fontTable', 'fonttable'], ['numbering', 'numbering'], ['settings', 'settings']]) rels.add(t, `word/${n}.xml`);
  out.rels(main, rels.list);
  return { format: 'docx', main };
}
module.exports = { translate };
