/*
 * PowerPoint files as PowerPoint 97 to 2003 wrote them (.ppt), put into the words of .pptx for lib/office-view.cjs. Part of
 * lib/office-old.cjs (see there). Such a file may hold older versions of its slides, and slides that were deleted: each save
 * could add to the end. So only what the last save's list names is read, never what merely lies in the file. Every colour,
 * size and place is worked out here, from the shape, its master and the file's own defaults, and written with the shape.
 */
'use strict';
const { u8, u16, i16, u32, i32, wide, esc, NS, Rels, rec, recs, find, store, groupOf, shapeOf, flag, ink, fillXml, lineXml, geometryXml, placeXml, cropXml, bodyXml, pictured, words, LINES } = require('./office-old.cjs');

const UNIT = 1587.5; // English Metric Units in one of this file's units (576 an inch)
const MOST = 2000; // slides
const PAGES = [0x03ee, 0x03f0, 0x03f8]; // a slide, a notes page, a master
const cstring = (b, r) => (r ? wide(b, r.o, (r.end - r.o) >> 1).split('\0')[0] : '');
const COUNT = ['alphaLcPeriod', 'alphaUcPeriod', 'arabicParenR', 'arabicPeriod', 'romanLcParenBoth', 'romanLcParenR', 'romanLcPeriod', 'romanUcPeriod', 'alphaLcParenBoth', 'alphaLcParenR', 'alphaUcParenBoth', 'alphaUcParenR', 'arabicParenBoth', 'arabicPlain', 'romanUcParenBoth', 'romanUcParenR'];
COUNT[23] = 'arabic1Minus';
COUNT[24] = 'arabic2Minus';
COUNT[28] = 'arabicDbPlain';
COUNT[29] = 'arabicDbPeriod';

// ─── looks of paragraphs and words ───
// Read at o: { v: what it says, o: where it ends }.
function paraLook(b, o, end) {
  const m = u32(b, o);
  const v = {};
  o += 4;
  const two = (k) => { v[k] = i16(b, o); o += 2; };
  if (m & 15) { const f = u16(b, o); o += 2; for (let i = 0; i < 4; i++) if (m & (1 << i)) v[['bu', 'buf', 'buc', 'bus'][i]] = !!(f & (1 << i)); }
  if (m & 0x80) { v.char = u16(b, o); o += 2; }
  if (m & 0x10) { v.font = u16(b, o); o += 2; }
  if (m & 0x40) two('size');
  if (m & 0x20) { v.color = u32(b, o); o += 4; }
  if (m & 0x800) two('al');
  if (m & 0x1000) two('ls');
  if (m & 0x2000) two('sb');
  if (m & 0x4000) two('sa');
  if (m & 0x100) two('left');
  if (m & 0x400) two('first');
  if (m & 0x8000) o += 2;
  if (m & 0x100000) { const n = u16(b, o); o += 2; v.tabs = tabStops(b, o, Math.min(n, 60)); o += n * 4; }
  if (m & 0x10000) o += 2;
  if (m & 0xe0000) o += 2;
  if (m & 0x200000) two('rtl');
  return { v, o: Math.min(o, end) };
}
const tabStops = (b, o, n) => Array.from({ length: n }, (_, i) => [i16(b, o + i * 4), u16(b, o + 2 + i * 4)]);
function wordLook(b, o, end) {
  const m = u32(b, o);
  const v = {};
  o += 4;
  if (m & 0xffff) { const f = u16(b, o); o += 2; for (const [i, k] of [[0, 'b'], [1, 'i'], [2, 'u']]) if (m & (1 << i)) v[k] = !!(f & (1 << i)); v.nth = (f >> 10) & 15; }
  if (m & 0x10000) { v.f = u16(b, o); o += 2; }
  if (m & 0x200000) o += 2;
  if (m & 0x400000) o += 2;
  if (m & 0x800000) { v.fs = u16(b, o); o += 2; }
  if (m & 0x20000) { v.sz = u16(b, o); o += 2; }
  if (m & 0x40000) { v.color = u32(b, o); o += 4; }
  if (m & 0x80000) { v.up = i16(b, o); o += 2; }
  return { v, o: Math.min(o, end) };
}

class Deck {
  constructor(box, out) {
    this.b = box.get('PowerPoint Document');
    this.user = box.get('Current User');
    this.pictures = box.get('Pictures');
    this.out = out;
    this.room = { n: 60000 };
    this.masters = new Map();
  }
  // ─── the last save, and what it lists ───
  open() {
    const { b, user } = this;
    let at = rec(user, 0)?.t === 0x0ff6 ? u32(user, 16) : -1;
    if (rec(user, 0)?.t === 0x0ff6 && u32(user, 12) === 0xf3d1c4df) return 'locked';
    if (rec(b, at)?.t !== 0x0ff5) { // its own note of where the last save is can't be read: the last one there is
      at = -1;
      let end = 0;
      for (const r of recs(b, 0, b.length)) if (r.t === 0x0ff5) { at = r.o - 8; end = r.end; }
      // A save ends with its entry. With anything behind it there may be a later one, and this one would be out of date.
      if (at < 0 || end !== b.length) return 'damaged';
    } else {
      // A later save behind the one it names: which of the two is the file as it was left can't be told, so neither is shown.
      for (const r of recs(b, rec(b, at).end, b.length)) if (r.t === 0x0ff5) return 'damaged';
    }
    let doc = 0;
    const saves = []; // the newest first
    const been = new Set();
    for (let n = 0; at >= 0; n++) {
      const r = rec(b, at);
      if (n >= 10000 || r?.t !== 0x0ff5) { this.out.more = true; break; }
      if (!n && r.end - r.o >= 32 && u32(b, r.o + 28)) return 'locked';
      doc = doc || u32(b, r.o + 16);
      const where = u32(b, r.o + 12);
      const p = rec(b, where);
      // One list that can't be read whole: what it replaced would come from an older save. So nothing older is asked.
      let whole = p?.t === 0x1772 && !p.cut && !been.has(where) && this.out.on(p.end - p.o);
      been.add(where);
      const own = new Map(); // this save's list: a number -> where its object lies
      let entries = 0;
      for (let o = whole ? p.o : Infinity; o < p?.end;) {
        const v = u32(b, o);
        o += 4;
        if (o + (v >>> 20) * 4 > p.end) { whole = false; break; }
        for (let i = 0; i < v >>> 20; i++, o += 4, entries++) if (!own.has((v & 0xfffff) + i)) own.set((v & 0xfffff) + i, u32(b, o));
      }
      const up = u32(b, r.o + 8);
      const back = up && up < at ? rec(b, up) : null; // the save before
      const from = back?.t === 0x0ff5 ? back.end : 0;
      // No number twice, and every object, a whole one, between the save before and the list: the format demands it. A list that
      // breaks it is no list.
      if (whole && (entries !== own.size || [...own.values()].some((o) => o < from || o >= where || !(rec(b, o)?.t >= 0x03e8)))) { whole = false; own.clear(); }
      saves.push({ own, from, to: Math.min(where, at) });
      if (!whole) { this.out.more = true; if (!n) return 'damaged'; break; }
      if (!up || up >= at) break; // (an earlier save lies further to the front: nothing goes round in circles)
      at = up;
    }
    return this.settle(saves.reverse(), doc) ? '' : 'damaged';
  }
  // The saves one after the other, the oldest first, into this.list: a number -> where its object lies now. A list with a wrong
  // number in it leaves an older object in place, and a wrong number in the document brings back a slide that was deleted. Both
  // show in what the saves say together. An object they contradict is left out, and that is said; false: the document itself is
  // an older one, and with it every slide.
  settle(saves, doc) {
    const { b, out } = this;
    this.list = new Map();
    const pages = new Map(); // where a slide, master or notes page lies -> its save, and its kind with the number of its drawing
    const wrote = new Map(); // that kind and number -> every page that was written with it: { n: its save, o }
    const odd = new Set(); // where a page lies that took the place of one with another drawing
    const names = new Map(); // where a page lies -> what the documents call it
    const refs = (d) => {
      const all = [];
      for (const l of recs(b, d.o, d.end)) if (l.t === 0x0ff0) for (const r of recs(b, l.o, l.end)) if (r.t === 0x03f3) all.push({ kind: l.i, ref: u32(b, r.o), id: u32(b, r.o + 12) });
      return all;
    };
    let named = []; // what the document names
    let last = 0; // where the last document lies, listed or not
    for (const [n, s] of saves.entries()) {
      if (!out.on()) return false;
      const here = new Set(s.own.values());
      for (let o = s.from, r; s.from && o < s.to && out.on() && (r = rec(b, o)); o = r.end) if ((PAGES.includes(r.t) || r.t === 0x03e8) && !here.has(o)) { here.add(o); out.more = true; }
      for (const o of here) {
        const r = rec(b, o);
        if (r?.t === 0x03e8) last = Math.max(last, o);
        if (!r || !PAGES.includes(r.t)) continue;
        const no = find(b, find(b, find(b, r, 0x040c), 0xf002), 0xf008)?.i;
        const key = no ? `${r.t}|${no}` : '';
        pages.set(o, { n, key });
        if (key) wrote.set(key, [...(wrote.get(key) || []), { n, o }]);
      }
      for (const [id, o] of s.own) {
        const was = this.list.get(id);
        if (was !== undefined && pages.get(was)?.key !== pages.get(o)?.key) odd.add(o);
        this.list.set(id, o);
      }
      const d = s.own.has(doc) && this.object(doc, 0x03e8);
      if (d) named = refs(d);
      for (const { kind, ref, id } of named) { const o = this.list.get(ref); names.set(o, (names.get(o) || new Set()).add(`${kind}|${id}`)); }
    }
    this.doc = this.object(doc, 0x03e8);
    if (!this.doc || last > this.list.get(doc)) return false;
    const notes = new Map(named.filter((x) => x.kind === 2).map((x) => [x.id, x.ref]));
    for (const { kind, ref, id } of named) {
      const o = this.list.get(ref);
      const p = pages.get(o);
      if (!p) { if (kind < 3 && ref) out.more = true; continue; }
      // Did a later save write this drawing anew? Then the list says so, or names that page as another slide (nothing forbids two
      // slides one number). One that no document ever named, or that stands where another drawing was, is the newer version of this
      // one under a wrong number: this one is out of date.
      const later = p.key ? wrote.get(p.key).filter((x) => x.n > p.n) : [];
      const old = later.some((x) => !names.has(x.o) || odd.has(x.o));
      const two = names.get(o).size > 1; // the same bytes went by another name: a deleted slide in the place of one, or one slide twice
      if (later.length) out.more = true;
      if (old || two) { out.more = true; this.list.delete(ref); }
      // A slide names its notes, and they name the slide.
      const its = kind === 0 && find(b, rec(b, o), 0x03ef);
      const page = its && u32(b, its.o + 16);
      const link = page && find(b, this.object(notes.get(page), 0x03f0), 0x03f1);
      if (page && !(link && u32(b, link.o) === id)) out.more = true;
    }
    return true;
  }
  object(id, ...types) { const at = this.list.get(id); const r = at === undefined ? null : rec(this.b, at); return r && types.includes(r.t) ? r : null; }

  // ─── what the whole file says ───
  begin() {
    const { b, doc } = this;
    const a = find(b, doc, 0x03e9);
    this.w = Math.max(576, Math.min(32256, a ? i32(b, a.o) : 5760));
    this.h = Math.max(576, Math.min(32256, a ? i32(b, a.o + 4) : 4320));
    this.from = a ? u16(b, a.o + 32) : 1;
    this.bare = !!(a && u8(b, a.o + 37)); // the title slide shows no date, number or footer
    const env = find(b, doc, 0x03f2);
    this.font = [];
    const fonts = find(b, env, 0x07d5);
    if (fonts) for (const r of recs(b, fonts.o, fonts.end)) if (r.t === 0x0fb7 && r.i < 1000) this.font[r.i] = wide(b, r.o, 32).split('\0')[0];
    const pf = find(b, env, 0x0fa5);
    const cf = find(b, env, 0x0fa4);
    this.plain = { p: { left: 0, first: 0, ...(pf && paraLook(b, pf.o, pf.end).v) }, c: { sz: 18, color: 0x01000000, ...(cf && wordLook(b, cf.o, cf.end).v) } };
    this.styles = this.masterStyles(env, {});
    const group = find(b, find(b, doc, 0x040b), 0xf000);
    this.pics = group ? store(b, group, 'q', 'p', this.pictures) : [];
    this.usual = group ? shapeOf(b, group) : { p: new Map(), x: new Map() }; // what goes for every shape
    this.links = new Map();
    const ex = find(b, doc, 0x0409);
    if (ex) for (const r of recs(b, ex.o, ex.end)) if (r.t === 0x0fd7 && this.links.size < 5000) {
      const id = find(b, r, 0x0fd3);
      const url = cstring(b, find(b, r, 0x0fba, 1));
      if (id && url) this.links.set(u32(b, id.o), url);
    }
    this.texts = new Map(); // a slide's number -> the words its outline has
    this.ids = [];
    this.masterIds = new Map();
    for (const r of recs(b, doc.o, doc.end)) {
      if (r.t !== 0x0ff0 || r.i > 1) continue;
      let its = null;
      for (const x of recs(b, r.o, r.end)) {
        if (x.t === 0x03f3) {
          const s = { ref: u32(b, x.o), id: u32(b, x.o + 12), t: [] };
          if (r.i === 1) this.masterIds.set(s.id, s.ref); else { this.ids.push(s); this.texts.set(s.id, s.t); }
          its = [s.t, x.end];
        } else if (its && x.t === 0x0f9f) { its[2] = x.o - 8; its[0].push([x.o - 8, r.end]); }
      }
    }
    this.nines = this.outlineNumbers();
    this.foot = this.footOf([...recs(b, doc.o, doc.end)].find((r) => r.t === 0x0fd9 && r.i === 3));
  }
  masterStyles(box, base) {
    const out = { ...base };
    const { b } = this;
    const at = [];
    if (box) for (const r of recs(b, box.o, box.end)) if (r.t === 0x0fa3 && r.i < 9) at.push(r);
    at.sort((x, y) => [0, 1, 4, 2, 5, 6, 7, 8].indexOf(x.i) - [0, 1, 4, 2, 5, 6, 7, 8].indexOf(y.i));
    for (const r of at) {
      const up = out[r.i] || out[{ 5: 1, 6: 0, 7: 1, 8: 1 }[r.i]] || [];
      const levels = Array.from({ length: 5 }, (_, i) => ({ p: { ...(up[i] || this.plain).p }, c: { ...(up[i] || this.plain).c } }));
      let o = r.o + 2;
      const n = Math.min(5, u16(b, r.o));
      for (let i = 0; i < n && o + 8 <= r.end; i++) {
        let l = i;
        if (r.i >= 5) { l = Math.min(4, u16(b, o)); o += 2; }
        const p = paraLook(b, o, r.end);
        const c = wordLook(b, p.o, r.end);
        o = c.o;
        // What one level says goes for those under it, until they say something else.
        for (let k = l; k < 5; k++) { Object.assign(levels[k].p, p.v); Object.assign(levels[k].c, c.v); }
      }
      out[r.i] = levels;
    }
    return out;
  }
  // Numbered lists came later than the format: they stand apart, under "___PPT9".
  nine(box) {
    const { b } = this;
    const tags = box && find(b, box, 0x1388);
    if (tags) for (const r of recs(b, tags.o, tags.end)) if (r.t === 0x138a && cstring(b, find(b, r, 0x0fba)) === '___PPT9') return find(b, r, 0x138b);
    return null;
  }
  numbersIn(r) {
    const { b } = this;
    const out = [];
    for (let o = r.o; o + 12 <= r.end && out.length < 1000;) {
      const m = u32(b, o);
      o += 4;
      const v = {};
      if (m & 0x800000) o += 2;
      if (m & 0x2000000) { v.on = u16(b, o); o += 2; }
      if (m & 0x1000000) { v.how = u16(b, o); v.from = u16(b, o + 2); o += 4; }
      const c = u32(b, o);
      o += 4 + (c & 0x100000 ? 4 : 0);
      const s = u32(b, o);
      o += 4;
      for (const k of [1, 2, 4, 0x40]) if (s & k) o += 2;
      if (s & 0x20) o += 4;
      if (s & 0x200) { const n = u32(b, o); o += 4 + Math.min(n, 1000) * 4; }
      out.push(v);
    }
    return out;
  }
  outlineNumbers() {
    const { b } = this;
    const out = new Map();
    const all = find(b, this.nine(find(b, this.doc, 0x07d0)), 0x0fae);
    let key = '';
    if (all) for (const r of recs(b, all.o, all.end)) if (r.t === 0x0faf) key = `${u32(b, r.o)}|${r.i}`; else if (r.t === 0x0fac && key) out.set(key, this.numbersIn(r));
    return out;
  }
  footOf(r) {
    const { b } = this;
    const a = find(b, r, 0x0fda);
    if (!a) return null;
    const f = u16(b, a.o + 2);
    return { date: f & 1 && f & 4 ? cstring(b, find(b, r, 0x0fba, 0)) : '', number: !!(f & 8), foot: f & 32 ? cstring(b, find(b, r, 0x0fba, 2)) : '' };
  }

  // ─── words ───
  // Those from o on, up to the next heading: { type, t, look, ruler, signs: place -> kind, links }.
  text(o, end) {
    const { b } = this;
    const out = { type: 4, t: '', signs: new Map(), links: [] };
    let first = true;
    let link = 0;
    for (const r of recs(b, o, end)) {
      if (r.t === 0x0f9f) { if (!first) break; first = false; out.type = u32(b, r.o); }
      if (r.t === 0x03f3) break;
      if (r.t === 0x0fa0) out.t = wide(b, r.o, (r.end - r.o) >> 1); else if (r.t === 0x0fa8) out.t = b.toString('latin1', r.o, r.end); else if (r.t === 0x0fa1) out.look = r; else if (r.t === 0x0fa6) out.ruler = this.ruler(r);
      else if (r.t === 0x0f9e) out.ref = u32(b, r.o); else if (r.t === 0x0fd8) out.signs.set(i32(b, r.o), 'number'); else if (r.t === 0x0ffa) out.signs.set(i32(b, r.o), 'foot'); else if (r.t === 0x0ff9) out.signs.set(i32(b, r.o), 'head');
      else if (r.t === 0x0ff7 || r.t === 0x0ff8 || r.t === 0x1015) out.signs.set(i32(b, r.o), 'date');
      else if (r.t === 0x0ff2 && !r.i) { const a = find(b, r, 0x0ff3); link = a ? u32(b, a.o + 4) : 0; } else if (r.t === 0x0fdf && !r.i) { const url = this.links.get(link); if (url) out.links.push([i32(b, r.o), i32(b, r.o + 4), url]); link = 0; }
    }
    if (!this.out.on(out.t.length + (out.look ? out.look.end - out.look.o : 0))) out.t = '';
    // Links in their order, none over another; and every place where one begins or ends or a sign stands.
    out.links.sort((x, y) => x[0] - y[0]);
    let to = 0;
    out.links = out.links.filter((l) => l[0] >= to && l[1] > l[0] && ((to = l[1]), true));
    out.cuts = [...new Set([...out.links.flatMap((l) => [l[0], l[1]]), ...[...out.signs.keys()].flatMap((k) => [k, k + 1])])].sort((x, y) => x - y);
    return out;
  }
  ruler(r) {
    const { b } = this;
    const m = u32(b, r.o);
    let o = r.o + 4;
    if (m & 2) o += 2;
    if (m & 1) o += 2;
    const v = { left: [], first: [] };
    if (m & 4) { const n = u16(b, o); v.tabs = tabStops(b, o + 2, Math.min(60, n)); o += 2 + n * 4; }
    for (let i = 0; i < 5; i++) { if (m & (8 << i)) { v.left[i] = i16(b, o); o += 2; } if (m & (0x100 << i)) { v.first[i] = i16(b, o); o += 2; } }
    return v;
  }
  color(v, scheme) {
    const i = v >>> 24;
    if (i < 8) return scheme[i] || '000000';
    if (i === 0xfe) return [v, v >>> 8, v >>> 16].map((n) => (n & 255).toString(16).padStart(2, '0')).join('');
    return null;
  }
  runXml(c, S, link) {
    const col = c.color === undefined ? null : this.color(c.color, S.scheme);
    const font = this.font[c.f];
    return `<a:rPr sz="${Math.min(4000, Math.max(1, c.sz || 18)) * 100}" b="${c.b ? 1 : 0}" i="${c.i ? 1 : 0}" u="${c.u ? 'sng' : 'none'}"${c.up ? ` baseline="${c.up * 1000}"` : ''}>${col ? `<a:solidFill><a:srgbClr val="${col}"/></a:solidFill>` : ''}${font ? `<a:latin typeface="${esc(font)}"/><a:cs typeface="${esc(font)}"/>` : ''}${link ? `<a:hlinkClick r:id="${S.rels.add('hyperlink', link, true)}"/>` : ''}</a:rPr>`;
  }
  // The paragraphs of a shape. nines: the numbers of its lists.
  parasXml(t, S, nines) {
    const { b } = this;
    const levels = S.styles[t.type] || S.styles[{ 5: 1, 6: 0, 7: 1, 8: 1 }[t.type] ?? 4] || S.styles[4] || [this.plain];
    const all = t.t.length + 1;
    const ps = [];
    const cs = [];
    if (t.look) {
      let o = t.look.o;
      const { end } = t.look;
      for (let n = 0; n < all && o + 10 <= end;) { const many = u32(b, o); const lvl = Math.min(4, u16(b, o + 4)); const p = paraLook(b, o + 6, end); if (!many) break; ps.push([n, lvl, p.v]); n += many; o = p.o; }
      for (let n = 0; n < all && o + 8 <= end;) { const many = u32(b, o); const c = wordLook(b, o + 4, end); if (!many) break; cs.push([n, c.v]); n += many; o = c.o; }
    }
    if (!ps.length || ps[0][0]) ps.unshift([0, 0, {}]);
    if (!cs.length) cs.push([0, {}]);
    let pi = 0;
    let ci = 0;
    let at = 0;
    let x = '';
    for (const line of t.t.split('\r')) {
      if (!this.out.on(line.length + 300)) break;
      while (pi + 1 < ps.length && ps[pi + 1][0] <= at) pi++;
      while (ci + 1 < cs.length && cs[ci + 1][0] <= at) ci++;
      const [, lvl, own] = ps[pi];
      const base = levels[lvl] || levels[levels.length - 1];
      const p = { ...base.p, ...(t.ruler?.left[lvl] !== undefined && { left: t.ruler.left[lvl] }), ...(t.ruler?.first[lvl] !== undefined && { first: t.ruler.first[lvl] }), ...(t.ruler?.tabs && { tabs: t.ruler.tabs }), ...own };
      const nine = nines?.[cs[ci][1].nth || 0];
      let runs = '';
      const end = at + line.length;
      let n = at;
      for (let k = ci; n < end; k++) {
        const to = k + 1 < cs.length ? Math.min(end, cs[k + 1][0]) : end;
        if (to > n) { runs += this.wordsXml(t, n, to, { ...base.c, ...cs[k][1] }, S); n = to; }
        if (k + 1 >= cs.length) break;
      }
      const c = { ...base.c, ...cs[ci][1] };
      x += `<a:p>${this.paraXml(p, nine, c, S, lvl)}${runs}${this.runXml(c, S).replace(/^<a:rPr/, '<a:endParaRPr').replace(/a:rPr>$/, 'a:endParaRPr>')}</a:p>`;
      at = end + 1;
    }
    return x;
  }
  wordsXml(t, from, to, c, S) {
    // Cut where a link begins or ends, at a line's end and at a sign that stands for something else.
    const first = (list, is) => { let a = 0; let z = list.length; while (a < z) { const m = (a + z) >> 1; if (is(list[m])) z = m; else a = m + 1; } return a; };
    const list = [from, ...t.cuts.slice(first(t.cuts, (k) => k > from), first(t.cuts, (k) => k >= to)), to];
    let x = '';
    for (let i = 0; i + 1 < list.length && this.out.on(200); i++) {
      const a = list[i];
      const sign = t.signs.get(a);
      const link = t.links[first(t.links, (l) => l[1] > a)];
      const pr = this.runXml(c, S, link && link[0] <= a ? link[2] : null);
      if (sign === 'number') { x += `<a:fld type="slidenum">${pr}<a:t>${S.no}</a:t></a:fld>`; continue; }
      const said = sign ? S.foot?.[sign] || '' : t.t.slice(a, list[i + 1]);
      said.split('\v').forEach((w, k) => { if (k) x += `<a:br>${pr}</a:br>`; if (w) x += `<a:r>${pr}<a:t>${esc(w)}</a:t></a:r>`; });
    }
    return x;
  }
  paraXml(p, nine, c, S, lvl) {
    const emu = (v) => Math.round((v || 0) * UNIT);
    const gap = (tag, v) => (v === undefined ? '' : `<a:${tag}>${v < 0 ? `<a:spcPts val="${Math.round(-v * 12.5)}"/>` : `<a:spcPct val="${v * 1000}"/>`}</a:${tag}>`);
    let bu = '<a:buNone/>';
    const numbered = nine && nine.on !== 0 && nine.how !== undefined;
    if (p.bu || numbered) {
      const col = p.buc && p.color !== undefined ? this.color(p.color, S.scheme) : null;
      bu = `${col ? `<a:buClr><a:srgbClr val="${col}"/></a:buClr>` : ''}${p.bus && p.size > 0 ? `<a:buSzPct val="${p.size * 1000}"/>` : ''}`;
      if (numbered) bu += `<a:buAutoNum type="${COUNT[nine.how] || 'arabicPeriod'}" startAt="${nine.from || 1}"/>`;
      else { const f = this.font[p.buf ? p.font : c.fs ?? c.f]; bu += `${f ? `<a:buFont typeface="${esc(f)}"/>` : ''}<a:buChar char="${esc(String.fromCharCode(p.char || 0x2022))}"/>`; }
    }
    const tabs = p.tabs?.length ? `<a:tabLst>${p.tabs.map(([x, k]) => `<a:tab pos="${emu(x)}" algn="${['l', 'ctr', 'r', 'dec'][k] || 'l'}"/>`).join('')}</a:tabLst>` : '';
    return `<a:pPr lvl="${lvl}" marL="${emu(p.left)}" indent="${emu((p.first || 0) - (p.left || 0))}" algn="${['l', 'ctr', 'r', 'just', 'dist', 'thaiDist', 'justLow'][p.al || 0] || 'l'}"${p.rtl ? ' rtl="1"' : ''}>${gap('lnSpc', p.ls || undefined)}${gap('spcBef', p.sb)}${gap('spcAft', p.sa)}${bu}${tabs}</a:pPr>`;
  }

  // ─── shapes ───
  // What a shape doesn't say itself, from another: its master's, or what goes for all.
  under(s, m) {
    if (!m) return;
    for (const [k, v] of m.p) {
      if (!s.p.has(k)) s.p.set(k, v);
      else if ((k & 0x3f) === 0x3f) { const was = s.p.get(k); const open = (v >>> 16) & ~(was >>> 16) & 0xffff; s.p.set(k, (was | (open << 16) | (v & open)) >>> 0); }
    }
    for (const [k, v] of m.x) if (!s.x.has(k)) s.x.set(k, v);
  }
  // A slide's or master's shapes and what is behind them: { shapes, back, all: by number }.
  drawing(page) {
    const { b } = this;
    const dg = find(b, find(b, page, 0x040c), 0xf002);
    const out = { shapes: [], back: null, all: new Map() };
    if (!dg) return out;
    for (const r of recs(b, dg.o, dg.end)) {
      if (r.t === 0xf003) out.shapes = groupOf(b, r, this.room)?.kids || [];
      else if (r.t === 0xf004) { const s = shapeOf(b, r); if (s.flags & 0x400) out.back = s; }
    }
    if (this.room.more) this.out.more = true;
    const see = (l) => { for (const s of l) { out.all.set(s.id, s); if (s.kids) see(s.kids); } };
    see(out.shapes);
    return out;
  }
  // What a shape stands for: 7 the date, 8 the slide's number, 9 the footer, 1 to 26 a title, words, a picture …
  holds(s) {
    const { b } = this;
    if (!s.data) return 0;
    const a = find(b, s.data, 0x0bc3);
    const r = a ? u8(b, a.o + 4) : 0;
    const h = r ? null : find(b, s.data, 0x0420);
    return r || (h ? u8(b, h.o) : 0);
  }
  wordsOf(s, S) {
    if (!s.box) return null;
    let t = this.text(s.box.o, s.box.end);
    let nines = null;
    if (t.ref !== undefined && !t.t) {
      const at = this.texts.get(S.id)?.[t.ref];
      if (!at) { this.out.more = true; return null; }
      t = { ...this.text(...at), ...(t.ruler && { ruler: t.ruler }), ...(t.links.length && { links: t.links }) };
      nines = this.nines.get(`${S.id}|${s.box && find(this.b, s.box, 0x0f9e) ? u32(this.b, find(this.b, s.box, 0x0f9e).o) : 0}`);
    }
    const n = this.nine(s.data);
    const own = n && find(this.b, n, 0x0fac);
    return t.t ? { t, nines: own ? this.numbersIn(own) : nines } : null;
  }
  shapeXml(s, S, box) {
    if (!box) {
      const c = s.client;
      const { b } = this;
      if (c && c.end - c.o >= 16) box = [i32(b, c.o + 4), i32(b, c.o), i32(b, c.o + 8) - i32(b, c.o + 4), i32(b, c.o + 12) - i32(b, c.o)];
      else if (c && c.end - c.o >= 8) box = [i16(b, c.o + 2), i16(b, c.o), i16(b, c.o + 4) - i16(b, c.o + 2), i16(b, c.o + 6) - i16(b, c.o)];
      else return '';
      box = box.map((v) => v * UNIT);
    }
    if (!this.out.on(300)) return '';
    if (s.kids?.length) {
      if (flag(s, 0x3bf, 1, false)) return '';
      const [l, t, r, b] = s.inner || [0, 0, 1, 1];
      const inner = s.kids.map((k) => { const c = k.child; return c ? this.shapeXml(k, S, [c[0], c[1], c[2] - c[0], c[3] - c[1]]) : ''; }).join('');
      return `<p:grpSp><p:grpSpPr>${placeXml({ ...s, kids: [] }, box, 'a:xfrm', `<a:chOff x="${l}" y="${t}"/><a:chExt cx="${Math.max(1, r - l)}" cy="${Math.max(1, b - t)}"/>`)}</p:grpSpPr>${inner}</p:grpSp>`;
    }
    this.under(s, S.up?.get(s.p.get(0x301)));
    this.under(s, this.usual);
    if (flag(s, 0x3bf, 1, false)) return '';
    const ctx = { scheme: S.scheme, pics: this.pics, rels: S.rels, page: S.back };
    const at = placeXml(s, box);
    const pic = pictured(s, ctx);
    if (pic !== null) return `<p:pic><p:blipFill><a:blip r:embed="${S.rels.add('image', pic || 'old/none.wmf')}"/>${cropXml(s)}</p:blipFill><p:spPr>${at}${geometryXml(s.type === 75 ? { ...s, type: 1 } : s)}${lineXml(s, ctx, false)}</p:spPr></p:pic>`;
    const art = words(s, 0xc0);
    if (art) {
      const lines = art.split(/[\r\n\v]+/).slice(0, 500);
      const size = Math.max(4, Math.min(400, Math.round((((s.child ? 200000 * lines.length : box[3]) / 12700) * 0.7) / lines.length)));
      const f = words(s, 0xc5);
      const c = flag(s, 0x1bf, 4, true) ? ink(s, 0x181, S.scheme) : ink(s, 0x1c0, S.scheme);
      return `<p:sp><p:spPr>${at}<a:prstGeom prst="rect"/><a:noFill/></p:spPr><p:txBody><a:bodyPr lIns="0" tIns="0" rIns="0" bIns="0" anchor="ctr" wrap="none"/>${lines.map((l) => `<a:p><a:pPr algn="ctr"/><a:r><a:rPr sz="${size * 100}"><a:solidFill><a:srgbClr val="${c}"/></a:solidFill>${f ? `<a:latin typeface="${esc(f)}"/>` : ''}</a:rPr><a:t>${esc(l)}</a:t></a:r></a:p>`).join('')}</p:txBody></p:sp>`;
    }
    const w = this.wordsOf(s, S);
    if (!w && this.holds(s)) return ''; // a place nobody put anything in
    const text = w ? `<p:txBody>${bodyXml(s, 'a:bodyPr')}${this.parasXml(w.t, S, w.nines)}</p:txBody>` : '';
    return `<p:sp><p:spPr>${at}${geometryXml(s)}${fillXml(s, ctx, !LINES.has(s.type))}${lineXml(s, ctx)}</p:spPr>${text}</p:sp>`;
  }
  scheme(page, or) {
    const { b } = this;
    const r = find(b, page, 0x07f0, 1);
    return r && r.end - r.o >= 32 ? Array.from({ length: 8 }, (_, i) => [0, 1, 2].map((k) => u8(b, r.o + i * 4 + k).toString(16).padStart(2, '0')).join('')) : or || ['ffffff', '000000', '808080', '000000', '00cc99', '3333cc', 'ccccff', 'b2b2b2'];
  }

  // ─── masters and slides ───
  master(id) {
    if (this.masters.has(id)) return this.masters.get(id);
    this.masters.set(id, null);
    const page = this.object(this.masterIds.get(id), 0x03f8, 0x03ee);
    if (!page) return null;
    const { b } = this;
    const a = find(b, page, 0x03ef);
    const flags = a ? u16(b, a.o + 20) : 7;
    const up = page.t === 0x03ee && a ? this.master(u32(b, a.o + 12)) : null; // the master of title slides stands on another
    const m = { ...this.drawing(page), page, parts: new Map(), on: up && flags & 1 ? up : null };
    m.scheme = up && flags & 2 ? up.scheme : this.scheme(page, up?.scheme);
    m.styles = this.masterStyles(page, up ? up.styles : this.styles);
    if (up && flags & 4) m.back = up.back;
    this.masters.set(id, m);
    return m;
  }
  backXml(s, S) {
    if (!s) return '';
    if (!s.whole) { this.under(s, this.usual); s.whole = true; }
    const x = fillXml(s, { scheme: S.scheme, pics: this.pics, rels: S.rels });
    return x === '<a:noFill/>' ? '' : `<p:bg><p:bgPr>${x}</p:bgPr></p:bg>`;
  }
  // The master as a part, with the colours of the slide that uses it. -> the name of the layout that stands between them.
  masterPart(m, scheme) {
    const key = scheme.join('');
    if (m.parts.has(key)) return m.parts.get(key);
    const n = (this.made = (this.made || 0) + 1);
    const rels = new Rels();
    const S = { scheme, rels, styles: m.styles, up: null, no: '', foot: null, id: -1 };
    const its = (x) => (x.on ? its(x.on) : '') + x.shapes.map((s) => (this.holds(s) ? '' : this.shapeXml(copy(s), S))).join('');
    const name = `ppt/slidemasters/slidemaster${n}.xml`;
    this.out.part(name, `<p:sldMaster ${NS}><p:cSld>${this.backXml(m.back, S)}<p:spTree>${its(m)}</p:spTree></p:cSld><p:clrMap/></p:sldMaster>`);
    const c = (k, v) => `<a:${k}><a:srgbClr val="${v}"/></a:${k}>`;
    this.out.part(`ppt/theme/theme${n}.xml`, `<a:theme ${NS}><a:themeElements><a:clrScheme>${c('dk1', scheme[1])}${c('lt1', scheme[0])}${c('dk2', scheme[3])}${c('lt2', scheme[2])}${c('accent1', scheme[4])}${c('accent2', scheme[5])}${c('accent3', scheme[6])}${c('accent4', scheme[7])}${c('accent5', scheme[4])}${c('accent6', scheme[5])}${c('hlink', scheme[6])}${c('folHlink', scheme[7])}</a:clrScheme></a:themeElements></a:theme>`);
    rels.add('theme', `ppt/theme/theme${n}.xml`);
    this.out.rels(name, rels.list);
    const layout = `ppt/slidelayouts/slidelayout${n}.xml`;
    const mid = new Rels();
    mid.add('slideMaster', name);
    this.out.part(layout, `<p:sldLayout ${NS}><p:cSld><p:spTree/></p:cSld></p:sldLayout>`);
    this.out.rels(layout, mid.list);
    m.parts.set(key, layout);
    return layout;
  }
  slide(s, i) {
    const { b } = this;
    const page = this.object(s.ref, 0x03ee);
    if (!page || page.cut) this.out.more = true;
    if (!page) return null;
    const a = find(b, page, 0x03ef);
    const flags = a ? u16(b, a.o + 20) : 7;
    const its = this.master(a ? u32(b, a.o + 12) : 0);
    if (!its) this.out.more = true;
    const m = its || { shapes: [], all: new Map(), parts: new Map(), scheme: this.scheme(null), styles: this.styles, back: null };
    const d = this.drawing(page);
    const scheme = flags & 2 ? m.scheme : this.scheme(page, m.scheme);
    const rels = new Rels();
    const foot = this.footOf([...recs(b, page.o, page.end)].find((r) => r.t === 0x0fd9)) || this.foot;
    const S = { scheme, rels, styles: m.styles, up: m.all, no: this.from + i, foot, id: s.id };
    const own = new Set(d.shapes.filter((k) => this.holds(k) && this.wordsOf(k, S)).map((k) => this.holds(k)));
    let x = d.shapes.map((k) => this.shapeXml(k, S)).join('');
    // The date, the footer and the number: kept in the master, shown when the slide says so.
    if (foot && flags & 1 && !(this.bare && a && u32(b, a.o) === 0)) {
      const from = (y) => { const l = y.shapes.filter((k) => [7, 8, 9].includes(this.holds(k))); return l.length || !y.on ? l : from(y.on); };
      for (const k of from(m)) { const h = this.holds(k); if (!own.has(h) && foot[{ 7: 'date', 8: 'number', 9: 'foot' }[h]]) x += this.shapeXml(copy(k), S); }
    }
    const show = find(b, page, 0x03f9);
    const back = flags & 4 ? '' : this.backXml(d.back, S) || `<p:bg><p:bgPr><a:solidFill><a:srgbClr val="${scheme[0]}"/></a:solidFill></p:bgPr></p:bg>`;
    rels.add('slideLayout', this.masterPart(m, scheme));
    const name = `ppt/slides/slide${i + 1}.xml`;
    this.out.part(name, `<p:sld ${NS}${show && u16(b, show.o + 10) & 4 ? ' show="0"' : ''}${flags & 1 ? '' : ' showMasterSp="0"'}><p:cSld>${back}<p:spTree>${x}</p:spTree></p:cSld></p:sld>`);
    this.out.rels(name, rels.list);
    return name;
  }
}
const copy = (s) => ({ ...s, p: new Map(s.p), x: new Map(s.x), ...(s.kids && { kids: s.kids.map(copy) }) });

function translate(box, out) {
  const D = new Deck(box, out);
  const bad = D.open();
  if (bad) return { problem: bad };
  D.begin();
  if (!D.ids.length) return { problem: 'empty' };
  const rels = new Rels();
  const ids = [];
  D.ids.forEach((s, i) => {
    if (i >= MOST || !out.on()) { out.more = true; return; }
    let name = null;
    try { name = D.slide(s, i); } catch { out.more = true; } // one that can't be read keeps its place
    ids.push(`<p:sldId r:id="${rels.add('slide', name || `ppt/slides/bad${i}.xml`)}"/>`);
  });
  const main = 'ppt/presentation.xml';
  out.part(main, `<p:presentation ${NS} firstSlideNum="${D.from}"><p:sldIdLst>${ids.join('')}</p:sldIdLst><p:sldSz cx="${Math.round(D.w * UNIT)}" cy="${Math.round(D.h * UNIT)}"/></p:presentation>`);
  out.rels(main, rels.list);
  return { format: 'pptx', main };
}
module.exports = { translate };
