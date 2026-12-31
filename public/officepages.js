/*
 * Draws what lib/office-view.cjs read from a Word or PowerPoint file. The page area (docpages.js) shows the pages; this
 * makes them.
 *
 *   const O = LLOfficePages.pages(model, { root, picUrl(part), links, signal, onFault(err) })
 *     O.cut(made)   a generator of { w, h, draw(inner, el, i) }, one page at a time; made(): how many there are so far
 *     O.counted(el, n)   "page 1 of …" in the pages already drawn, once all of them are known
 *
 *  - The file is a stranger's. Everything here is made with createElement and textContent; a style is one property set
 *    to a checked number, colour or font name. No HTML, no CSS text and no address from the file is ever used. A link is
 *    words with its address in data-href: docpages.js only tells the caller.
 *  - A Word file is cut into pages in a hidden column (of-m, in root) of the same width; each page then shows its own piece
 *    of that column. Where Word wrote down its own page breaks, those are kept.
 *  - Pictures are only fetched for a page that is drawn, and those of one page have a limit together (ROOM).
 *  - Its looks are under "Word and PowerPoint pages" in styles.css.
 */
(function () {
  'use strict';

  const ROOM = { pixels: 100e6, bytes: 60 * 1024 * 1024 }; // of the pictures on one page, together
  const LOOSE = 1.15; // a page that Word itself ended may be this much longer here than there
  const SVG = 'http://www.w3.org/2000/svg';

  // ─── nothing from the file is used unchecked ───
  const num = (v, or = 0) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(20000, Math.max(-20000, v)) : or);
  const pos = (v, or = 0) => Math.max(0, num(v, or));
  const ink = (v) => (typeof v === 'string' && /^#[0-9a-f]{6}([0-9a-f]{2})?$/.test(v) ? v : '');
  const LINES = new Set(['solid', 'dotted', 'dashed', 'double']);
  const ALIGN = new Set(['center', 'end', 'justify']);
  const face = (v) => String(v || '').replace(/[^\p{L}\p{N} _.&+-]/gu, '').slice(0, 60);
  const at = (list, i) => (Array.isArray(list) && Number.isInteger(i) ? list[i] : undefined);
  const list = (v) => (Array.isArray(v) ? v : []);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const count = (v, a, b) => (Number.isInteger(v) ? clamp(v, a, b) : a); // a place in a list, however long

  const make = (tag, cls, text) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined) el.textContent = text;
    return el;
  };
  const draw = (tag, attrs) => {
    const el = document.createElementNS(SVG, tag);
    for (const k of Object.keys(attrs)) el.setAttribute(k, attrs[k]);
    return el;
  };

  // ─── fonts: what stands in for one that isn't here, and how tall a line of it is ───
  const LIKE = [
    [/^(aptos|segoe|open sans|lato|roboto|source sans|noto sans|inter|gill sans|corbel|candara|tenorite|grandview|seaford|bierstadt|avenir|futura|montserrat|poppins|raleway|nunito|century gothic|tw cen)/i, '"Segoe UI", Calibri, sans-serif'],
    [/^(helvetica|liberation sans|arimo|univers|swiss|freesans|arial)/i, 'Arial, sans-serif'],
    [/^(carlito|calibri)/i, 'Calibri, sans-serif'],
    [/^(times|liberation serif|tinos|nimbus roman|freeserif)/i, '"Times New Roman", serif'],
    [/^(garamond|eb garamond|palatino|book antiqua|baskerville|goudy|perpetua|sabon|bembo|centaur|high tower)/i, '"Palatino Linotype", Georgia, serif'],
    [/^(cambria|caladea|georgia|playfair|merriweather|lora|bookman|century|constantia|rockwell|didot|bodoni|pt serif|noto serif)/i, 'Georgia, Cambria, serif'],
    [/^(courier|consolas|menlo|monaco|source code|liberation mono|cousine|lucida console|andale)/i, 'Consolas, "Courier New", monospace'],
    [/^(traditional arabic|simplified arabic|sakkal|arabic typesetting|amiri|scheherazade|andalus|dubai|cairo|tajawal|almarai)/i, '"Segoe UI", "Times New Roman", serif'],
  ];
  const KINDS = { 1: 'Georgia, "Times New Roman", serif', 2: 'Consolas, "Courier New", monospace', 3: '"Segoe Script", "Segoe Print", cursive' };
  const heights = new Map();
  function family(name, kinds) {
    const n = face(name);
    const like = LIKE.find((l) => l[0].test(n));
    const kind = kinds && Object.prototype.hasOwnProperty.call(kinds, n) ? KINDS[kinds[n]] : undefined;
    return `${n ? `"${n}", ` : ''}${like ? like[1] : kind || '"Segoe UI", sans-serif'}`;
  }
  // How tall one line is for a letter size of 1, as the browser has it for this font.
  function tall(fam) {
    if (heights.has(fam)) return heights.get(fam);
    if (heights.size > 500) heights.clear();
    const t = make('div', '', 'Hg');
    Object.assign(t.style, { position: 'absolute', visibility: 'hidden', fontSize: '200px', lineHeight: 'normal', whiteSpace: 'pre', left: '-9999px', top: '0' });
    t.style.fontFamily = fam;
    document.body.append(t);
    const h = t.getBoundingClientRect().height / 200;
    t.remove();
    const v = h > 0.5 && h < 4 ? h : 1.2;
    heights.set(fam, v);
    return v;
  }

  // ─── the pieces of a page ───
  let ids = 0;
  function maker(model, opts) {
    let room = null; // for the pictures of the page being drawn; none while pages are only measured
    const page = () => { room = { ...ROOM, seen: new Set() }; };
    const spans = new Map();
    // One look of words on lines of one height: made once, then copied.
    function words(f, lh) {
      const key = `${f}/${lh ? lh.join() : ''}`;
      let s = spans.get(key);
      if (!s) {
        const o = at(model.fmts, f) || {};
        s = make('span');
        const y = s.style;
        const size = clamp(num(o.sz, 14), 0.5, 3000);
        const fam = family(o.ff, model.kinds);
        y.fontFamily = fam;
        y.fontSize = `${o.va ? size * 0.65 : size}px`;
        y.lineHeight = o.va ? '0' : line(lh, fam, size);
        if (o.va) { y.verticalAlign = o.va === 1 ? 'super' : 'sub'; }
        if (o.b) y.fontWeight = '700';
        if (o.i) y.fontStyle = 'italic';
        if (o.u || o.s) { y.textDecorationLine = [o.u && 'underline', o.s && 'line-through'].filter(Boolean).join(' '); if (o.u > 1) y.textDecorationStyle = o.u === 2 ? 'dotted' : 'double'; y.textUnderlineOffset = '0.12em'; }
        if (ink(o.c)) y.color = ink(o.c);
        if (ink(o.bg)) y.backgroundColor = ink(o.bg);
        if (o.caps === 1) y.textTransform = 'uppercase'; else if (o.caps === 2) y.fontVariantCaps = 'small-caps';
        if (o.ls) y.letterSpacing = `${clamp(num(o.ls), -size, size * 5)}px`;
        if (o.up) { y.position = 'relative'; y.top = `${-num(o.up)}px`; }
        spans.set(key, s);
      }
      return s.cloneNode(false);
    }
    // lh: [0, times a normal line] | [1, exactly px] | [2, at least px]
    function line(lh, fam, size) {
      const t = tall(fam);
      if (!lh) return String(t);
      if (lh[0] === 1) return `${clamp(num(lh[1]), 1, 3000)}px`;
      if (lh[0] === 2) return `${Math.max(t * size, num(lh[1]))}px`;
      return String(Math.round(t * clamp(num(lh[1], 1), 0.1, 20) * 1000) / 1000);
    }
    const border = (b) => (Array.isArray(b) && LINES.has(b[1]) && ink(b[2]) ? `${clamp(num(b[0]), 0, 30)}px ${b[1]} ${ink(b[2])}` : '');

    /* ctx: { page, of: what "page 3 of 12" says; measuring; outside: a list for what lies on the page itself; ml: the
       column's place from the paper's edge } */
    function para(b, ctx) {
      const f = at(model.paras, b.p) || {};
      const p = make('p', 'of-p');
      const y = p.style;
      const il = num(f.il);
      const fi = num(f.fi);
      if (f.rtl) p.dir = 'rtl'; else p.dir = 'ltr';
      if (ALIGN.has(f.al)) y.textAlign = f.al;
      if (f.al === 'justify' && b.cut) y.textAlignLast = 'justify';
      // (A line beside the words stands outside them, in the margin.)
      const beside = (i) => { const e = f.bd && border(f.bd[i]) ? f.bd[i] : null; return e ? clamp(num(e[0]), 0, 30) + clamp(num(e[3], 1), 0, 31) * 1.333 : 0; };
      const ms = il - beside(f.rtl ? 1 : 3);
      const me = num(f.ir) - beside(f.rtl ? 3 : 1);
      if (ms) y.marginInlineStart = `${ms}px`;
      if (me) y.marginInlineEnd = `${me}px`;
      if (fi && !b.go) y.textIndent = `${fi}px`;
      if (ink(f.bg)) y.backgroundColor = ink(f.bg);
      if (f.bd) ['Top', 'Right', 'Bottom', 'Left'].forEach((k, i) => { const e = border(f.bd[i]); if (e) { y[`border${k}`] = e; y[`padding${k}`] = `${clamp(num(f.bd[i][3], 1), 0, 31) * 1.333}px`; } });
      // The paragraph's own letters are those of its smallest words, so that they never make a line taller.
      const mark = at(model.fmts, f.f) || {};
      let small = clamp(num(mark.sz, 14), 0.5, 3000);
      let fam = family(mark.ff, model.kinds);
      for (const r of list(b.r)) { const o = Array.isArray(r) ? at(model.fmts, r[0]) : r && at(model.fmts, r.f); if (o && !o.va && num(o.sz, 14) < small) { small = num(o.sz, 14); fam = family(o.ff, model.kinds); } }
      y.fontSize = `${small}px`;
      y.fontFamily = fam;
      y.lineHeight = line(f.lh, fam, small);
      let tabs = 0;
      if (b.n) {
        const n = words(b.n.f, f.lh);
        n.classList.add('of-n');
        n.textContent = String(b.n.t);
        const room = Math.max(0, -fi);
        if (b.n.s === 1) n.style.marginInlineEnd = '0.3em';
        else if (b.n.s !== 2) {
          if (room) n.style.minWidth = `${room}px`;
          if (b.n.j === 1 && room) { n.style.minWidth = '0'; n.style.marginInlineStart = `${-room}px`; n.style.minWidth = `${room * 2 - 6}px`; n.style.textAlign = 'end'; n.style.paddingInlineEnd = '6px'; } else if (room) n.style.paddingInlineEnd = '3px';
          n.style.boxSizing = 'border-box';
        }
        p.append(n);
        if (!room && !b.n.s) { const s = words(b.n.f, f.lh); s.classList.add('of-tab'); p.append(s); tabs++; }
      }
      if (b.drop) p.append(first(b.drop, parseFloat(y.lineHeight) * (/px$/.test(y.lineHeight) ? 1 : small)));
      let outside = null;
      for (const r of list(b.r)) {
        if (Array.isArray(r)) {
          const parts = String(r[1]).split('\t');
          parts.forEach((t, i) => {
            if (i) { const s = words(r[0], f.lh); s.classList.add('of-tab'); p.append(s); tabs++; }
            if (!t) return;
            const s = words(r[0], f.lh);
            s.textContent = t;
            const url = at(model.links, r[2]);
            if (url) { s.classList.add('of-a'); s.dataset.href = url; s.title = url; if (opts.links) { s.tabIndex = 0; s.setAttribute('role', 'link'); } }
            p.append(s);
          });
        } else if (r && r.fld) {
          const s = words(r.f, f.lh);
          s.textContent = r.fld === 1 ? String(ctx.page ?? '1') : r.fld === 3 && ctx.part ? String(ctx.part()) : String(ctx.of ?? '1');
          if (r.fld !== 1) { s.classList.add('of-count'); if (r.fld === 3) s.of = ctx.part; }
          p.append(s);
        } else if (r && r.tab !== undefined) {
          const s = words(r.f, f.lh);
          s.classList.add('of-tab');
          s.dataset.to = String(num(r.tab));
          p.append(s);
          tabs++;
        } else if (r && Number.isInteger(r.n)) {
          const s = words(r.f, f.lh);
          s.textContent = typeof r.l === 'string' ? r.l.slice(0, 9) : String(r.n + 1);
          s.classList.add('of-ref');
          s.dataset.n = String(r.n);
          p.append(s);
        } else if (r && r.o) {
          if (r.o.at) { if (!ctx.measuring) (outside = outside || []).push(r.o); } else p.append(inText(r.o, ctx));
        }
      }
      if (!p.lastChild || (p.lastChild.nodeType === 1 && /\n$/.test(p.lastChild.textContent))) p.append(document.createElement('br'));
      if (tabs) p.of = { tabs, f, il, b };
      if (!outside) return p;
      const w = make('div', 'of-wrap');
      w.append(p);
      for (const o of outside) floating(o, w, ctx);
      return w;
    }
    // A big first letter, as many lines tall as it says.
    function first(d, high) {
      const s = make('span');
      const r = list(d.r)[0];
      const o = Array.isArray(r) ? at(model.fmts, r[0]) : null;
      if (!o) return s;
      const w = words(r[0], [1, 1]);
      w.textContent = String(r[1]).trim();
      const size = clamp(num(o.sz, 40), 1, 600);
      const h = Math.max(size * 0.6, clamp(num(d.lines, 3), 1, 10) * high - 2);
      w.style.lineHeight = `${h}px`;
      w.style.height = `${h}px`;
      w.style.display = 'block';
      s.append(w);
      s.style.float = 'inline-start';
      s.style.marginInlineEnd = '0.12em';
      s.style.fontSize = `${size}px`;
      s.style.textIndent = '0';
      return s;
    }
    function sized(el, o) {
      el.style.width = `${pos(o.w)}px`;
      el.style.height = `${pos(o.h)}px`;
      const turn = [o.r && `rotate(${num(o.r)}deg)`].filter(Boolean).join(' ');
      if (turn) el.style.transform = turn;
      return el;
    }
    // A picture or box that stands in the words, or that the words go around.
    function inText(o, ctx) {
      const el = sized(make('span', 'of-o'), o);
      fill(el, o, ctx);
      if (o.fl) {
        el.style.zIndex = '1'; el.style.float = o.fl[0] ? 'right' : 'left';
        el.style.margin = `${pos(o.fl[3])}px ${o.fl[0] ? 0 : pos(o.fl[2])}px 6px ${o.fl[0] ? pos(o.fl[1]) : 0}px`;
      } else if (o.row) {
        el.style.display = 'block';
        el.style.margin = o.row === 'center' ? '4px auto' : o.row === 'right' ? '4px 0 4px auto' : '4px 0';
      }
      return el;
    }
    // What lies on the paper wherever the words are: in front of them, or behind.
    function floating(o, near, ctx) {
      const [xf, x, xa, yf, y, ya, behind] = o.at;
      const g = ctx.paper;
      if (!g) return;
      const el = sized(make('div', 'of-abs'), o);
      fill(el, o, ctx);
      const w = pos(o.w);
      const h = pos(o.h);
      const from = (kind, whole, before, after) => (kind === 'page' ? [0, whole] : /^(left|inside|top)Margin$/.test(kind) ? [0, before] : /^(right|outside|bottom)Margin$/.test(kind) ? [whole - after, after] : [before, whole - before - after]);
      const lay = (a, size, off, al) => (al === 'center' ? a[0] + (a[1] - size) / 2 : /^(right|bottom|outside)$/.test(al) ? a[0] + a[1] - size : al ? a[0] : a[0] + num(off));
      const left = xf === 'column' || xf === 'character' || !xf ? ctx.x + lay([0, ctx.w], w, x, xa) : lay(from(xf, g.w, g.ml, g.mr), w, x, xa);
      if (/^(page|margin|topMargin|bottomMargin|insideMargin|outsideMargin)$/.test(yf)) {
        el.style.left = `${left}px`;
        el.style.top = `${lay(from(yf, g.h, g.mt, g.mb), h, y, ya)}px`;
        ctx.outside(el, behind);
      } else {
        el.style.left = `${left - ctx.x}px`;
        el.style.top = `${lay([0, 0], h, y, ya)}px`;
        el.style.zIndex = behind ? '-1' : '1';
        near.append(el);
      }
    }

    // ─── a shape, a picture, a group, a table on a slide ───
    const no = (text, o) => make('div', `of-no${pos(o.w, 999) > 300 && model.kind === 'slides' ? ' big' : ''}`, text);
    const WHY = { linked: 'Picture kept outside this file', missing: 'This picture is missing', room: 'Too many large pictures on this page to show them all', big: 'This picture is too big to show here', more: 'More pictures than can be shown', unknown: 'Picture that can’t be shown here' };
    function image(o, box, ctx) {
      if (!room || ctx?.measuring) return; // (the room of the last page drawn is still there while the next ones are measured)
      let p = at(model.pics, o.p);
      if (p && !p.no && !room.seen.has(p)) {
        const pixels = Number(p.w) * Number(p.h) || 0;
        const bytes = Number.isFinite(p.bytes) ? Math.max(0, p.bytes) : 0;
        if (pixels > room.pixels || bytes > room.bytes) p = { no: 'room' };
        else { room.pixels -= pixels; room.bytes -= bytes; room.seen.add(p); }
      }
      if (!p || p.no || !opts.picUrl) {
        box.append(no((p && (WHY[p.no] || `${String(p.no).slice(0, 5)} picture, can’t be shown here`)) || WHY.unknown, o));
        return;
      }
      const clip = make('div', 'of-pic');
      const img = make('img');
      img.alt = String(o.alt || '');
      img.decoding = 'async';
      img.draggable = false;
      const c = Array.isArray(o.crop) ? o.crop.map((v) => clamp(num(v), -5, 0.99)) : [0, 0, 0, 0];
      const w = 1 / Math.max(0.005, 1 - c[0] - c[2]);
      const h = 1 / Math.max(0.005, 1 - c[1] - c[3]);
      img.style.width = `${w * 100}%`;
      img.style.height = `${h * 100}%`;
      img.style.left = `${-c[0] * w * 100}%`;
      img.style.top = `${-c[1] * h * 100}%`;
      if (o.o !== undefined) img.style.opacity = String(clamp(num(o.o, 1), 0, 1));
      const mirror = `${o.fh ? 'scaleX(-1) ' : ''}${o.fv ? 'scaleY(-1)' : ''}`.trim();
      if (mirror) clip.style.transform = mirror;
      if (o.g && o.g !== 'rect') {
        const m = Math.min(pos(o.w), pos(o.h));
        if (o.g === 'ellipse') clip.style.borderRadius = '50%';
        else if (o.g === 'roundRect') clip.style.borderRadius = `${m * clamp(num(at(o.adj, 0), 0.16667), 0, 0.5)}px`;
        else { const d = outline(o); if (d) clip.style.clipPath = `path("${d.d}")`; }
      }
      img.addEventListener('error', () => { if (!opts.signal.aborted && clip.isConnected) { clip.remove(); box.append(no(WHY.unknown, o)); } }, { once: true });
      img.src = opts.picUrl(p.part);
      clip.append(img);
      box.append(clip);
    }
    function fill(el, o, ctx) {
      if (o.no !== undefined) { el.append(no(String(o.no), o)); return; }
      if (o.chart) { if (!ctx.measuring) try { window.LLOfficeCharts.draw(el, o, { family: (n) => family(n, model.kinds) }); } catch (e) { el.replaceChildren(no('Chart, can’t be shown here', o)); if (opts.onFault) opts.onFault(e); } return; }
      if (o.kids) { for (const k of o.kids) el.append(thing(k, ctx, o)); return; }
      if (o.tbl) { el.append(table(o.tbl, ctx)); return; }
      if (o.p !== undefined) {
        image(o, el, ctx);
        if (o.l) paint(el, { ...o, f: undefined, g: o.g || 'rect' }, ctx);
        if (o.film) el.append(make('span', 'of-tag', String(o.film)));
        return;
      }
      paint(el, o, ctx);
      if (o.tx) text(el, o, ctx);
    }
    function thing(o, ctx, around) {
      const el = make('div', 'of-abs');
      el.style.left = `${num(o.x)}px`;
      el.style.top = `${num(o.y)}px`;
      sized(el, { ...o, w: o.w ?? around.w, h: o.h ?? around.h });
      if (o.kids && (o.fh || o.fv)) el.style.transform = `${el.style.transform} scale(${o.fh ? -1 : 1}, ${o.fv ? -1 : 1})`;
      fill(el, o, ctx);
      return el;
    }

    // The outline of a shape as a path: { d, open } from numbers alone.
    function outline(o) {
      const w = Math.max(0.01, pos(o.w));
      const h = Math.max(0.01, pos(o.h));
      const m = Math.min(w, h);
      const a = (i, or) => clamp(num(at(o.adj, i), or), -20, 20);
      const n = (v) => Math.round(v * 100) / 100;
      const poly = (...p) => ({ d: `M${p.map((v, i) => n(v * (i % 2 ? h : w))).join(' ').replace(/(\S+ \S+) /g, '$1L')}Z` });
      const abs = (...p) => ({ d: `M${p.map(n).join(' ').replace(/(\S+ \S+) /g, '$1L')}Z` });
      const round = (tl, tr, br, bl) => ({ d: `M${n(tl)} 0H${n(w - tr)}A${n(tr)} ${n(tr)} 0 0 1 ${n(w)} ${n(tr)}V${n(h - br)}A${n(br)} ${n(br)} 0 0 1 ${n(w - br)} ${n(h)}H${n(bl)}A${n(bl)} ${n(bl)} 0 0 1 0 ${n(h - bl)}V${n(tl)}A${n(tl)} ${n(tl)} 0 0 1 ${n(tl)} 0Z` });
      const oval = (rx, ry) => `M${n(w / 2 - rx)} ${n(h / 2)}A${n(rx)} ${n(ry)} 0 1 1 ${n(w / 2 + rx)} ${n(h / 2)}A${n(rx)} ${n(ry)} 0 1 1 ${n(w / 2 - rx)} ${n(h / 2)}Z`;
      const arrow = (long, thick, flip, up) => { // a head as long as `long` of the short side, a shaft as thick as `thick`
        const L = up ? h : w;
        const T = up ? w : h;
        const hd = clamp(long * m, 0, L);
        const s = (T * (1 - clamp(thick, 0, 1))) / 2;
        const p = [[0, s], [L - hd, s], [L - hd, 0], [L, T / 2], [L - hd, T], [L - hd, T - s], [0, T - s]];
        return abs(...p.flatMap(([x, y]) => { const X = flip ? L - x : x; return up ? [y, X] : [X, y]; }));
      };
      switch (o.g) {
        case 'roundRect': { const r = m * clamp(a(0, 0.16667), 0, 0.5); return round(r, r, r, r); }
        case 'pill': return round(m / 2, m / 2, m / 2, m / 2);
        case 'round2SameRect': { const r = m * clamp(a(0, 0.16667), 0, 0.5); const q = m * clamp(a(1, 0), 0, 0.5); return round(r, r, q, q); }
        case 'round1Rect': return round(0, m * clamp(a(0, 0.16667), 0, 0.5), 0, 0);
        case 'snip1Rect': { const s = m * clamp(a(0, 0.16667), 0, 0.5); return abs(0, 0, w - s, 0, w, s, w, h, 0, h); }
        case 'ellipse': return { d: oval(w / 2, h / 2) };
        case 'donut': { const t = m * clamp(a(0, 0.25), 0, 0.5); return { d: oval(w / 2, h / 2) + oval(w / 2 - t, h / 2 - t), hole: 1 }; }
        case 'frame': { const t = m * clamp(a(0, 0.125), 0, 0.5); return { d: `M0 0H${n(w)}V${n(h)}H0ZM${n(t)} ${n(t)}H${n(w - t)}V${n(h - t)}H${n(t)}Z`, hole: 1 }; }
        case 'triangle': return poly(clamp(a(0, 0.5), 0, 1), 0, 1, 1, 0, 1);
        case 'rtTriangle': return poly(0, 0, 1, 1, 0, 1);
        case 'diamond': return poly(0.5, 0, 1, 0.5, 0.5, 1, 0, 0.5);
        case 'parallelogram': { const s = clamp(a(0, 0.25) * m, 0, w); return abs(s, 0, w, 0, w - s, h, 0, h); }
        case 'trapezoid': { const s = clamp(a(0, 0.25) * m, 0, w / 2); return abs(s, 0, w - s, 0, w, h, 0, h); }
        case 'pentagon': return poly(0.5, 0, 1, 0.382, 0.809, 1, 0.191, 1, 0, 0.382);
        case 'hexagon': { const s = clamp(a(0, 0.25) * m, 0, w / 2); return abs(s, 0, w - s, 0, w, h / 2, w - s, h, s, h, 0, h / 2); }
        case 'octagon': { const s = clamp(a(0, 0.29289), 0, 0.5) * m; return abs(s, 0, w - s, 0, w, s, w, h - s, w - s, h, s, h, 0, h - s, 0, s); }
        case 'homePlate': { const s = clamp(a(0, 0.5) * m, 0, w); return abs(0, 0, w - s, 0, w, h / 2, w - s, h, 0, h); }
        case 'chevron': { const s = clamp(a(0, 0.5) * m, 0, w); return abs(0, 0, w - s, 0, w, h / 2, w - s, h, 0, h, s, h / 2); }
        case 'rightArrow': return arrow(a(1, 0.5), a(0, 0.5));
        case 'leftArrow': return arrow(a(1, 0.5), a(0, 0.5), true);
        case 'downArrow': return arrow(a(1, 0.5), a(0, 0.5), false, true);
        case 'upArrow': return arrow(a(1, 0.5), a(0, 0.5), true, true);
        case 'leftRightArrow': { const s = clamp(a(1, 0.5) * m, 0, w / 2); const t = (h * (1 - clamp(a(0, 0.5), 0, 1))) / 2; return abs(0, h / 2, s, 0, s, t, w - s, t, w - s, 0, w, h / 2, w - s, h, w - s, h - t, s, h - t, s, h); }
        case 'plus': { const s = clamp(a(0, 0.25), 0, 0.5) * m; return abs(s, 0, w - s, 0, w - s, s, w, s, w, h - s, w - s, h - s, w - s, h, s, h, s, h - s, 0, h - s, 0, s, s, s); }
        case 'star5': return poly(...Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? 0.2 : 0.525; const t = -Math.PI / 2 + (i * Math.PI) / 5; return [0.5 + r * Math.cos(t), 0.55 + r * Math.sin(t)]; }).flat());
        case 'wedgeRectCallout': case 'wedgeRoundRectCallout': { const x = w / 2 + a(0, -0.20833) * w; const y = h / 2 + a(1, 0.625) * h; const d = y > h ? `L${n(w * 0.42)} ${n(h)}L${n(x)} ${n(y)}L${n(w * 0.17)} ${n(h)}` : ''; return { d: `M0 0H${n(w)}V${n(h)}${d}H0Z` }; }
        case 'heart': return { d: `M${n(w / 2)} ${n(h / 4)}C${n(w * 0.708)} ${n(-h / 3)} ${n(w * 1.52)} ${n(h / 4)} ${n(w / 2)} ${n(h)}C${n(-w * 0.52)} ${n(h / 4)} ${n(w * 0.292)} ${n(-h / 3)} ${n(w / 2)} ${n(h / 4)}Z` };
        case 'teardrop': return { d: `M0 ${n(h / 2)}A${n(w / 2)} ${n(h / 2)} 0 0 1 ${n(w / 2)} 0H${n(w)}V${n(h / 2)}A${n(w / 2)} ${n(h / 2)} 0 0 1 0 ${n(h / 2)}Z` };
        case 'line': return { d: `M0 0L${n(pos(o.w))} ${n(pos(o.h))}`, open: 1 };
        case 'bentConnector2': return { d: `M0 0H${n(w)}V${n(h)}`, open: 1 };
        case 'bentConnector3': { const x = a(0, 0.5) * w; return { d: `M0 0H${n(x)}V${n(h)}H${n(w)}`, open: 1 }; }
        case 'curvedConnector2': return { d: `M0 0Q${n(w)} 0 ${n(w)} ${n(h)}`, open: 1 };
        case 'curvedConnector3': return { d: `M0 0C${n(w / 2)} 0 ${n(w / 2)} ${n(h)} ${n(w)} ${n(h)}`, open: 1 };
        case 'arc': return { d: `M${n(w / 2)} 0A${n(w / 2)} ${n(h / 2)} 0 0 1 ${n(w)} ${n(h / 2)}`, open: 1 };
        case 'leftBracket': { const c = Math.min(w, h) * 0.083; return { d: `M${n(w)} 0Q${n(0)} 0 ${n(0)} ${n(c)}V${n(h - c)}Q${n(0)} ${n(h)} ${n(w)} ${n(h)}`, open: 1 }; }
        case 'rightBracket': { const c = Math.min(w, h) * 0.083; return { d: `M${n(0)} 0Q${n(w)} 0 ${n(w)} ${n(c)}V${n(h - c)}Q${n(w)} ${n(h)} ${n(0)} ${n(h)}`, open: 1 }; }
        case 'leftBrace': { const c = Math.min(w, h) * 0.083; const x = w / 2; return { d: `M${n(w)} 0Q${n(x)} 0 ${n(x)} ${n(c)}V${n(h / 2 - c)}Q${n(x)} ${n(h / 2)} ${n(0)} ${n(h / 2)}Q${n(x)} ${n(h / 2)} ${n(x)} ${n(h / 2 + c)}V${n(h - c)}Q${n(x)} ${n(h)} ${n(w)} ${n(h)}`, open: 1 }; }
        case 'rightBrace': { const c = Math.min(w, h) * 0.083; const x = w / 2; return { d: `M${n(0)} 0Q${n(x)} 0 ${n(x)} ${n(c)}V${n(h / 2 - c)}Q${n(x)} ${n(h / 2)} ${n(w)} ${n(h / 2)}Q${n(x)} ${n(h / 2)} ${n(x)} ${n(h / 2 + c)}V${n(h - c)}Q${n(x)} ${n(h)} ${n(0)} ${n(h)}`, open: 1 }; }
        case 'path': {
          const out = [];
          let X = 0;
          let Y = 0;
          let closed = false;
          const d = list(o.d);
          const need = { M: 2, L: 2, C: 6, Q: 4, Z: 0, A: 4 };
          for (let i = 0; i < d.length;) {
            const k = d[i++];
            if (!(k in need)) return null;
            const v = d.slice(i, i + need[k]).map((x) => num(x, NaN));
            i += need[k];
            if (v.length !== need[k] || v.some(Number.isNaN)) return null;
            if (k === 'A') { // round an ellipse of this size, from one angle on for so many degrees
              const rx = v[0] * w;
              const ry = v[1] * h;
              const s = (v[2] * Math.PI) / 180;
              const e = s + (clamp(v[3], -359.9, 359.9) * Math.PI) / 180;
              X += rx * (Math.cos(e) - Math.cos(s));
              Y += ry * (Math.sin(e) - Math.sin(s));
              out.push(`A${n(rx)} ${n(ry)} 0 ${Math.abs(v[3]) > 180 ? 1 : 0} ${v[3] > 0 ? 1 : 0} ${n(X)} ${n(Y)}`);
            } else {
              const q = v.map((x, j) => x * (j % 2 ? h : w));
              if (q.length) { X = q[q.length - 2]; Y = q[q.length - 1]; } else closed = true;
              out.push(k + q.map(n).join(' '));
            }
          }
          return out.length ? { d: out.join(''), open: closed ? 0 : 2 } : null;
        }
        default: return { d: `M0 0H${n(w)}V${n(h)}H0Z` };
      }
    }
    function paint(el, o, ctx) {
      const f = o.f;
      if (f && f.p !== undefined) { // a picture as the fill
        const c = make('div', 'of-pic');
        const d = o.g && o.g !== 'rect' ? outline(o) : null;
        if (d) c.style.clipPath = `path("${d.d}")`;
        image({ p: f.p, crop: f.crop, o: f.o, w: o.w, h: o.h }, c, ctx);
        el.append(c);
      }
      const l = o.l && ink(o.l.c) ? o.l : null;
      const solid = f && ink(f.c);
      const g = f && Array.isArray(f.g) ? f.g.filter((s) => Array.isArray(s) && ink(s[1])) : null;
      if (!solid && !g && !l) return;
      const d = outline(o);
      if (!d) return;
      const s = draw('svg', { 'aria-hidden': 'true' });
      const mirror = o.fh || o.fv;
      const p = draw('path', { d: d.d, fill: d.open === 1 ? 'none' : solid || 'none' });
      if (d.hole) p.setAttribute('fill-rule', 'evenodd');
      if (mirror) p.setAttribute('transform', `translate(${o.fh ? pos(o.w) : 0} ${o.fv ? pos(o.h) : 0}) scale(${o.fh ? -1 : 1} ${o.fv ? -1 : 1})`);
      const defs = draw('defs', {});
      if (g && g.length > 1 && d.open !== 1) {
        const id = `of-g${++ids}`;
        defs.append(gradient(f, g, id));
        p.setAttribute('fill', `url(#${id})`);
      }
      if (l) {
        const w = clamp(num(l.w, 1), 0.25, 100);
        p.setAttribute('stroke', ink(l.c));
        p.setAttribute('stroke-width', String(w));
        if (l.d) p.setAttribute('stroke-dasharray', l.d === 'dot' ? `${w} ${w * 1.6}` : `${w * 4} ${w * 3}`);
        for (const [k, at2] of [['h', 'start'], ['t', 'end']]) {
          if (!l[k] || !d.open) continue;
          const id = `of-m${++ids}`;
          const m = draw('marker', { id, viewBox: '0 0 10 10', refX: 8, refY: 5, markerWidth: 4, markerHeight: 4, orient: 'auto-start-reverse' });
          m.append(draw('path', { d: 'M0 0L10 5L0 10Z', fill: ink(l.c) }));
          defs.append(m);
          p.setAttribute(`marker-${at2}`, `url(#${id})`);
        }
      }
      if (defs.firstChild) s.append(defs);
      s.append(p);
      el.append(s);
    }
    function gradient(f, g, id) {
      const t = (num(f.a) * Math.PI) / 180;
      const x = Math.cos(t) / 2;
      const y = Math.sin(t) / 2;
      const k = 1 / Math.max(0.5, Math.abs(Math.cos(t)), Math.abs(Math.sin(t)));
      const el = f.r ? draw('radialGradient', { id, cx: 0.5, cy: 0.5, r: 0.71 }) : draw('linearGradient', { id, x1: 0.5 - x * k, y1: 0.5 - y * k, x2: 0.5 + x * k, y2: 0.5 + y * k });
      for (const s of g) el.append(draw('stop', { offset: clamp(num(s[0]), 0, 1), 'stop-color': s[1] }));
      return el;
    }
    // The words in a shape: against its top, middle or bottom, and smaller where the file says they were made to fit.
    function text(el, o, ctx) {
      const t = o.tx;
      const box = make('div', 'of-tx');
      const i = list(t.in).map((v) => clamp(num(v), -500, 2000));
      box.style.padding = `${pos(i[1])}px ${pos(i[2])}px ${pos(i[3])}px ${pos(i[0])}px`;
      box.style.justifyContent = { 1: 'center', 2: 'flex-end' }[t.an] || 'flex-start';
      const inner = make('div');
      if (t.v) { box.style.writingMode = 'vertical-rl'; if (t.v === 2) box.style.transform = 'rotate(180deg)'; box.style.flexDirection = 'row'; box.style.alignItems = 'stretch'; }
      if (t.cols) { inner.style.columnCount = String(clamp(num(t.cols, 1), 1, 6)); inner.style.columnGap = `${pos(t.gap)}px`; inner.style.height = '100%'; inner.style.columnFill = 'auto'; }
      blocks(inner, t.k, ctx);
      if (t.nw) {
        inner.style.whiteSpace = 'pre';
        for (const p of inner.querySelectorAll('.of-p')) p.style.whiteSpace = 'pre';
        const al = inner.querySelector('.of-p')?.style.textAlign;
        inner.style.width = 'max-content';
        inner.style.alignSelf = al === 'center' ? 'center' : al === 'end' ? 'flex-end' : 'flex-start';
      }
      box.append(inner);
      el.append(box);
      if (t.fit && !t.v && !t.cols) (ctx.fits = ctx.fits || []).push([box, inner]);
    }

    function table(t, ctx, rows) {
      const el = make('table', 'of-t');
      const cols = list(t.cols).slice(0, 200).map((c) => pos(c));
      if (cols.length) {
        const total = cols.reduce((a, b) => a + b, 0);
        el.style.tableLayout = 'fixed';
        el.style.width = t.pct ? `${clamp(num(t.pct), 1, 100)}%` : `${total}px`;
        const g = make('colgroup');
        for (const c of cols) { const x = make('col'); x.style.width = t.pct ? `${(c / total) * 100}%` : `${c}px`; g.append(x); }
        el.append(g);
      } else el.style.width = t.pct ? `${clamp(num(t.pct), 1, 100)}%` : 'auto';
      if (t.rtl) el.dir = 'rtl';
      if (t.al === 1) { el.style.marginLeft = 'auto'; el.style.marginRight = 'auto'; } else if (t.al === 2) el.style.marginInlineStart = 'auto'; else if (t.in) el.style.marginInlineStart = `${num(t.in)}px`;
      const body = make('tbody');
      for (const r of rows || list(t.rows)) {
        const tr = make('tr');
        if (r.h) tr.style.height = `${pos(r.h)}px`;
        for (const c of list(r.c)) {
          const f = at(model.cells, c.f) || {};
          const td = make('td');
          if (c.cs) td.colSpan = clamp(num(c.cs, 1), 1, 200);
          if (c.rs) td.rowSpan = clamp(num(c.rs, 1), 1, 5000);
          if (ink(f.bg)) td.style.backgroundColor = ink(f.bg);
          if (f.bd) ['Top', 'Right', 'Bottom', 'Left'].forEach((k, i) => { const e = border(f.bd[i]); if (e) td.style[t.rtl && i % 2 ? `border${i === 1 ? 'Left' : 'Right'}` : `border${k}`] = e; });
          // Two cells of one colour: no hair of paper between them when the page is made smaller.
          const next = r.c[r.c.indexOf(c) + 1];
          if (ink(f.bg) && next && (at(model.cells, next.f) || {}).bg === f.bg && !(f.bd && border(f.bd[1]))) td.style.boxShadow = `${t.rtl ? -1 : 1}px 0 0 ${ink(f.bg)}`;
          if (f.in) td.style.padding = f.in.map((v) => `${pos(v)}px`).join(' ');
          if (f.va) td.style.verticalAlign = f.va === 1 ? 'middle' : 'bottom';
          const inner = f.dir ? make('div') : td;
          if (f.dir) { inner.style.writingMode = 'vertical-rl'; if (f.dir === 2) inner.style.transform = 'rotate(180deg)'; td.append(inner); }
          blocks(inner, c.k, ctx);
          tr.append(td);
        }
        body.append(tr);
      }
      el.append(body);
      return el;
    }

    const gap = (b, k) => (b && !b.tb ? num((at(model.paras, b.p) || {})[k]) : 0);
    // One block with the space above it; the space between two is the first's below and the second's above, together.
    function block(b, prev, ctx, top) {
      const el = b.tb ? table(b.tb, ctx) : para(b, ctx);
      if (b.tb && b.tb.on && prev) el.style.marginTop = '-1px'; // (their edges lie on each other)
      const m = (prev ? gap(prev, 'sa') : 0) + (prev || top ? gap(b, 'sb') : 0);
      if (m) el.style.marginTop = `${m}px`;
      return el;
    }
    function blocks(into, ks, ctx) {
      let prev = null;
      for (const b of list(ks)) { into.append(block(b, prev, ctx, true)); prev = b; }
      const last = gap(prev, 'sa');
      if (last && into.lastChild) into.lastChild.style.marginBottom = `${last}px`;
    }
    return { page, block, blocks, thing, table, paint };
  }

  // ─── tabs: how wide each is depends on what is before and after it ───
  function settleTabs(root, every) {
    const all = root.matches && root.matches('.of-p') ? [root, ...root.querySelectorAll('.of-p')] : root.querySelectorAll('.of-p');
    for (const p of all) {
      if (!p.of) continue;
      const { f, il, b } = p.of;
      const spans = [...p.children].filter((s) => s.classList.contains('of-tab'));
      for (const s of spans) s.style.width = '0';
      if (b.tw && b.tw.length === Math.min(200, spans.length) && !b.r.some((r) => r && r.fld)) { spans.forEach((s, i) => { s.style.width = `${b.tw[i] ?? every}px`; leader(s, b.tl[i]); }); continue; }
      const box = p.getBoundingClientRect();
      const scale = p.offsetWidth ? box.width / p.offsetWidth : 1;
      if (!scale) continue;
      const rtl = f.rtl;
      const from = (r) => (rtl ? box.right - r.right : r.left - box.left) / scale + il;
      const width = p.offsetWidth + il;
      // (Every tab is measured by itself. In a paragraph made of nothing else, the rest are as wide as they usually are.)
      if (spans.length > 200) for (const s of spans.splice(200)) s.style.width = `${every}px`;
      const stops = list(f.tabs).filter((t) => Array.isArray(t)).slice(0, 60);
      b.tw = [];
      b.tl = [];
      spans.forEach((s, i) => {
        const x = from(s.getBoundingClientRect());
        let stop = s.dataset.to !== undefined ? [Number(s.dataset.to) === 2 ? width : Number(s.dataset.to) === 1 ? width / 2 : 0, Number(s.dataset.to), 0] : stops.find((t) => num(t[0]) > x + 0.5);
        if (!stop && f.fi < 0 && x < il - 0.5) stop = [il, 0, 0];
        if (!stop) stop = [(Math.floor((x + 0.5) / every) + 1) * every, 0, 0];
        let w = num(stop[0]) - x;
        if (stop[1]) {
          const r = document.createRange();
          r.setStartAfter(s);
          if (spans[i + 1]) r.setEndBefore(spans[i + 1]); else r.setEndAfter(p.lastChild);
          let after = 0;
          for (const q of r.getClientRects()) after += q.width;
          // (Words inside their span count twice: once for the span, once for the letters.)
          const texts = r.toString();
          if (texts) { let sum = 0; for (let n = s.nextSibling; n && n !== spans[i + 1]; n = n.nextSibling) if (n.getBoundingClientRect) for (const q of n.getClientRects()) sum += q.width; after = sum; }
          after /= scale;
          w = Math.min(num(stop[0]), Math.max(width, num(stop[0]))) - x - (stop[1] === 2 ? after : after / 2);
          if (stop[1] === 2 && num(stop[0]) >= width - 1) w -= 0.6;
        }
        w = clamp(w, 0, 5000);
        s.style.width = `${w}px`;
        leader(s, stop[2]);
        b.tw.push(w);
        b.tl.push(stop[2]);
      });
    }
  }
  const leader = (s, k) => { if (k) { s.style.borderBottom = `1px ${k === 1 ? 'dotted' : k === 3 ? 'dashed' : 'solid'} currentColor`; s.style.height = '0.75em'; } };
  // Words that were made to fit their box, with another font than there: a little smaller until they do.
  function settleFits(ctx) {
    for (const [box, inner] of ctx.fits || []) {
      for (let k = 0.95; k > 0.55 && inner.offsetHeight > box.clientHeight - parseFloat(box.style.paddingTop || 0) * 0.5 + 1; k -= 0.05) inner.style.zoom = String(k);
    }
    ctx.fits = null;
  }

  // Words that lie outside this page's piece of a paragraph or table are there for the layout only: they can't be selected,
  // read out or reached, or a paragraph on two pages would be copied twice. top, bottom: where the piece ends, on the screen.
  function veil(el, top, bottom) {
    const r = document.createRange();
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const all = [];
    while (walk.nextNode()) all.push(walk.currentNode);
    const side = (q) => { const m = (q.top + q.bottom) / 2; return m < top ? -1 : m > bottom ? 1 : 0; };
    const hide = (n) => {
      const s = make('span', 'of-off');
      s.setAttribute('aria-hidden', 'true');
      n.replaceWith(s);
      s.append(n);
    };
    for (const n of all) {
      r.selectNodeContents(n);
      const sides = [...r.getClientRects()].filter((q) => q.height > 0).map(side);
      if (!sides.some((x) => x)) continue;
      const a = n.parentElement.closest('.of-a');
      if (sides.every((x) => x)) { hide(n); if (a) a.removeAttribute('tabindex'); continue; }
      // Which letter is the first on this page, and the first after it. (A letter without a place counts as the next one.)
      const at2 = (i) => { for (let k = i; k < n.length; k++) { r.setStart(n, k); r.setEnd(n, k + 1); const q = r.getClientRects()[0]; if (q && q.height) return side(q); } return 1; };
      const find = (yes) => { let lo = 0; let hi = n.length; while (lo < hi) { const m = (lo + hi) >> 1; if (yes(at2(m))) hi = m; else lo = m + 1; } return lo; };
      const end = sides.includes(1) ? find((x) => x > 0) : n.length;
      const from = sides.includes(-1) ? find((x) => x >= 0) : 0;
      if (end < n.length) hide(n.splitText(end));
      if (from > 0) { n.splitText(from); hide(n); }
    }
  }

  function pages(model, opts) {
    const T = maker(model, opts);
    return {
      cut: (made) => (model.kind === 'slides' ? slidePages(model, T) : wordPages(model, T, opts.root, made)),
      counted(el, n) {
        for (const c of el.querySelectorAll('.of-count')) c.textContent = String(c.of ? c.of() : n);
        for (const c of el.querySelectorAll('.of-count')) settleTabs(c.closest('.of-p'), clamp(num(model.tab, 48), 8, 500));
      },
    };
  }

  // ─── slides ───
  function* slidePages(model, T) {
    const w = clamp(num(model.w, 960), 50, 6000);
    const h = clamp(num(model.h, 540), 50, 6000);
    const start = Number.isInteger(model.from) ? model.from : 1;
    for (const [i, s] of list(model.slides).entries()) {
      yield {
        w, h,
        draw(inner, el) {
          T.page();
          if (s.bad) { inner.append(make('div', 'of-no big', 'This slide can’t be read')); return; }
          const ctx = { page: start + i, of: model.slides.length, x: 0, w };
          inner.style.overflow = 'hidden';
          const back = make('div', 'of-abs');
          back.style.width = `${w}px`;
          back.style.height = `${h}px`;
          T.paint(back, { w, h, f: s.bg, g: 'rect' });
          inner.append(back);
          for (const l of list(s.layers)) for (const o of list(at(model.layers, l))) inner.append(T.thing(o, ctx, { w, h }));
          for (const o of list(s.shapes)) inner.append(T.thing(o, ctx, { w, h }));
          settleTabs(inner, 96);
          settleFits(ctx);
          if (s.hidden) { el.classList.add('of-dim'); el.append(make('span', 'of-hidden', 'Hidden slide')); }
        },
      };
    }
  }

  // ─── Word: from one long text to pages ───
  const ROMAN = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
  function pageNumber(n, how) {
    if (/Roman$/.test(how || '') && n > 0 && n < 5000) { let s = ''; let m = n; for (const [v, t] of ROMAN) while (m >= v) { s += t; m -= v; } return how[0] === 'u' ? s.toUpperCase() : s; }
    if (/Letter$/.test(how || '') && n > 0) { const s = String.fromCharCode(97 + ((n - 1) % 26)).repeat(Math.min(20, Math.ceil(n / 26))); return how[0] === 'u' ? s.toUpperCase() : s; }
    return String(n);
  }
  function* wordPages(model, T, root, made) {
    const M = make('div', 'of-m');
    root.append(M);
    try { yield* wordIn(model, T, M, made); } finally { M.remove(); }
  }
  // M: where everything is measured, out of sight
  function* wordIn(model, T, M, made) {
    const every = clamp(num(model.tab, 48), 8, 500);
    const all = list(model.blocks);
    const ctx0 = { measuring: true, page: '88', of: '88', x: 0, w: 0 };

    // How tall a header, footer or note is at this width.
    const high = new Map();
    const tallOf = (ks, w, key) => {
      if (!high.has(key)) {
        const d = make('div');
        d.style.width = `${w}px`;
        d.style.display = 'flow-root';
        T.blocks(d, ks, ctx0);
        M.replaceChildren(d);
        settleTabs(d, every);
        high.set(key, d.getBoundingClientRect().height);
        M.replaceChildren();
      }
      return high.get(key);
    };

    /*
     * Lays out from block i (dy of it already shown) and says how much fits in `room`:
     * { j, dy, h, why }: up to block j, of which dy is shown too; why: 'end', 'break' or 'full'.
     */
    let origin = 0; // where the last filling began, on the screen
    function fill(i, dy, to, w, room, keepTop) {
      M.replaceChildren();
      M.style.width = `${w}px`;
      const col = make('div');
      col.style.display = 'flow-root';
      M.append(col);
      const els = [];
      let j = i;
      let base = 0;
      const box = (n) => els[n - i].getBoundingClientRect();
      let why = 'end';
      let last = 0;
      while (j < to) {
        let n = 0;
        for (; j < to && n < 8; j++, n++) {
          if (j > i && all[j].brk) { why = 'break'; break; }
          const el = T.block(all[j], j > i ? all[j - 1] : null, ctx0, keepTop);
          col.append(el);
          els.push(el);
          settleTabs(el, every);
          if (all[j].tb && j < to) { j++; break; } // (a table may be long: look after each)
        }
        if (els.length === 0) break;
        if (els.length <= n + 1) base = box(i).top + dy - (keepTop && !dy ? parseFloat(els[0].style.marginTop) || 0 : 0);
        origin = base;
        last = box(i + els.length - 1).bottom - base;
        if (last > room + 0.5 || why === 'break') break;
      }
      // A row Word had at the top of a page.
      for (let n = i; n < i + els.length; n++) {
        if (!all[n].tb) continue;
        const rows = rowsOf(els[n - i]);
        const first = all[n].tb.rows.findIndex((r, x) => r.brk && x && (n > i || rows[x].getBoundingClientRect().top - box(n).top > dy + 1));
        if (first < 0) continue;
        const top = rows[first].getBoundingClientRect().top;
        if (top - base <= room * LOOSE) return { j: n, dy: top - box(n).top, h: top - base, why: 'break', rows: first };
      }
      if (last <= room + 0.5) return { j: i + els.length, dy: 0, h: last, why };
      if (why === 'break' && model.rendered && last <= room * LOOSE) return { j: i + els.length, dy: 0, h: last, why };
      let n = i;
      while (n < i + els.length && box(n).bottom - base <= room + 0.5) n++;
      if (n >= i + els.length) return { j: n, dy: 0, h: last, why };
      const limit = base + room;
      const el = els[n - i];
      const b = all[n];
      const top = box(n).top;
      const whole = { j: n, dy: 0, h: top - base, why: 'full' };
      const done = n === i ? dy : 0; // how much of it was shown before
      if (b.tb) {
        const rows = rowsOf(el);
        let r = rows.length - 1;
        while (r > 0 && rows[r].getBoundingClientRect().top > limit) r--;
        // Row r goes over the edge. Cut above it, unless it is so tall that the page would be left half empty.
        const rt = rows[r].getBoundingClientRect();
        const fitsAbove = rt.top - top > done + 1;
        if (rt.height > room * 0.4 || !fitsAbove) {
          const y = clear(rows[r], limit);
          if (y > Math.max(top + done, rt.top) + 14) return { j: n, dy: y - top, h: y - base, why: 'full', rows: r };
        }
        const heads = b.tb.rows.filter((x) => x.head).length;
        if (fitsAbove && r > heads) return { j: n, dy: rt.top - top, h: rt.top - base, why: 'full', rows: r };
        if (n > i) return whole;
        return { j: n, dy: limit - top, h: room, why: 'full', rows: r };
      }
      const f = model.paras[b.p] || {};
      const lines = linesOf(el).filter((y) => y - top > done + 1);
      let fit = lines.filter((y) => y <= limit + 0.5).length;
      if (lines.length - fit === 1 && lines.length > 1) fit--; // never one line alone on the next page…
      if (fit === 1 && n > i && !done) fit = 0; // …nor on this one
      if (f.kl && n > i) fit = 0;
      if (fit > 0) return { j: n, dy: lines[fit - 1] - top, h: lines[fit - 1] - base, why: 'full' };
      if (n === i) { const y = lines.length ? lines[0] : limit; return { j: n + (y >= box(n).bottom - 1 ? 1 : 0), dy: y >= box(n).bottom - 1 ? 0 : y - top, h: y - base, why: 'full' }; }
      // A heading goes with what it is the heading of.
      let m = n;
      while (m > i + 1 && !all[m - 1].tb && (model.paras[all[m - 1].p] || {}).kn) m--;
      return m > i + 1 || !all[m - 1].tb ? { j: m, dy: 0, h: box(m).top - base, why: 'full' } : whole;
    }
    const rowsOf = (t) => [...t.lastChild.children];
    // The bottoms of the lines in a paragraph.
    function linesOf(el) {
      const r = document.createRange();
      r.selectNodeContents(el);
      const out = [];
      for (const q of [...r.getClientRects()].filter((x) => x.height > 0).sort((a, b) => a.bottom - b.bottom)) {
        const l = out[out.length - 1];
        if (l && q.top < l.bottom - Math.min(q.height, l.height) * 0.4) { l.bottom = Math.max(l.bottom, q.bottom); l.height = Math.max(l.height, q.height); } else out.push({ top: q.top, bottom: q.bottom, height: q.height });
      }
      const end = el.getBoundingClientRect().bottom;
      return out.map((l, i) => (i === out.length - 1 ? end : (l.bottom + out[i + 1].top) / 2));
    }
    // The lowest place above `limit` where no line of words is cut through.
    function clear(el, limit) {
      const r = document.createRange();
      r.selectNodeContents(el);
      const q = [...r.getClientRects()].filter((x) => x.height > 0 && x.height < 200).sort((a, b) => b.bottom - a.bottom);
      let y = limit;
      for (const x of q) if (x.top < y && x.bottom > y) y = x.top;
      return y;
    }

    let page = null;
    let y = 0; // how far down the page's own part is filled
    let number = 0;
    const tally = []; // the pages of each section
    const sections = list(model.sections);
    const box = (s) => ({ w: clamp(num(s.w, 816), 100, 4000), h: clamp(num(s.h, 1056), 100, 4000), mt: num(s.mt, 96), mr: clamp(num(s.mr, 96), 0, 1500), mb: num(s.mb, 96), ml: clamp(num(s.ml, 96), 0, 1500) });
    const start = (s, si, first) => {
      const g = box(s);
      number = first && Number.isInteger(s.no) ? clamp(s.no, 0, 99999) : number + 1;
      if (first && !Number.isInteger(s.no) && ((s.type === 'oddPage' && !(number % 2)) || (s.type === 'evenPage' && number % 2))) number++; // (the page left empty in print is only counted)
      tally[si] = (tally[si] || 0) + 1;
      const pick = (o) => (o ? (first && o.f !== undefined ? o.f : !(number % 2) && o.e !== undefined ? o.e : o.d) : undefined);
      const inner = Math.max(20, g.w - g.ml - g.mr);
      const head = pick(s.head);
      const foot = pick(s.foot);
      const hh = at(model.parts, head) ? tallOf(model.parts[head], inner, `${head}/${inner}`) : 0;
      const fh = at(model.parts, foot) ? tallOf(model.parts[foot], inner, `${foot}/${inner}`) : 0;
      const top = g.mt < 0 ? -g.mt : hh ? Math.max(g.mt, num(s.hd) + hh) : g.mt;
      const bottom = g.mb < 0 ? -g.mb : fh ? Math.max(g.mb, num(s.ft) + fh) : g.mb;
      y = 0;
      return { ...g, s, si, number, head, foot, hh, fh, top, room: Math.max(40, g.h - top - bottom), inner, slices: [], notes: [], nh: 0 };
    };
    const finish = (p) => {
      const over = Math.max(0, y + p.nh - p.room);
      return { w: p.w, h: p.h + over, draw: (inner, el) => drawPage(p, over, inner, el) };
    };
    // The notes named in what was just laid out, as far as this page shows it: a table or paragraph may go on elsewhere.
    const told = new Set();
    const noteRoom = (p, tall) => {
      const got = [];
      for (const e of M.querySelectorAll('.of-ref')) {
        const n = Number(e.dataset.n);
        if (told.has(n) || got.includes(n) || !at(model.notes, n)) continue;
        const q = e.getBoundingClientRect();
        const y = (q.top + q.bottom) / 2 - origin;
        if (y > 0 && y < tall) got.push(n);
      }
      return { got, h: got.reduce((h, n) => h + tallOf(model.notes[n], p.inner, `n${n}/${p.inner}`), 0) };
    };
    const keepNotes = (p, kept) => { if (!kept.got.length) return; p.nh += kept.h + (p.nh ? 0 : 20); p.notes.push(...kept.got); for (const n of kept.got) told.add(n); };

    for (const [si, s] of sections.entries()) {
      const g = box(s);
      const same = page && page.w === g.w && page.h === g.h && page.ml === g.ml && page.mr === g.mr;
      if (page && !(s.type === 'continuous' && same && y < page.room - 30)) { yield finish(page); page = null; }
      if (!page) page = start(s, si, true);
      const n = s.cols ? clamp(num(s.cols.n, 1), 1, 8) : 1;
      const widths = Array.from({ length: n }, (_, c) => {
        if (n === 1) return [0, page.inner];
        if (s.cols.each) { let x = 0; for (let d = 0; d < c; d++) x += pos(s.cols.each[d][0]) + pos(s.cols.each[d][1]); return [x, Math.max(20, pos(s.cols.each[c][0]))]; }
        const gap = pos(s.cols.gap);
        const w = Math.max(20, (page.inner - gap * (n - 1)) / n);
        return [c * (w + gap), w];
      });
      let i = count(s.from, 0, all.length);
      const to = count(s.to, i, all.length);
      let dy = 0;
      let cut = 0; // rows of a table already shown
      let col = 0;
      let top = y; // where this section's part begins on the page
      let low = y;
      let fresh = true; // told to begin here, so the space above counts
      // Columns that end on this page are made equally long, as Word does before a section that goes on below.
      const next = sections[si + 1];
      let even = 0;
      if (n > 1 && next && next.type === 'continuous' && !all.slice(i + 1, to).some((b) => b.brk)) {
        const f = fill(i, 0, to, widths[0][1], page.room * n, true);
        const total = f.h;
        const under = noteRoom(page, total).h;
        if (f.why === 'end' && f.j >= to && total / n < page.room - top - page.nh - (under ? under + 20 : 0) - 20) {
          for (even = total / n; even < total; even += Math.max(6, total / 80)) { let a = i; let d = 0; let c = 0; for (; c < n && a < to; c++) { const q = fill(a, d, to, widths[c][1], even, !c); a = q.j; d = q.dy; } if (a >= to) break; }
        }
      }
      while (i < to) {
        if (s.rtl && n > 1) { /* the first column is the one on the right */ }
        const [cx, cw] = widths[s.rtl ? n - 1 - col : col];
        // Header rows of a table that goes on are shown again.
        const t0 = all[i].tb;
        const heads = t0 && ((dy && cut) || (t0.on && !dy && (!page.slices.length || col))) ? t0.heads || (dy ? t0.rows.filter((r) => r.head) : []) : [];
        let again = 0;
        if (heads.length && heads.length <= 3 && (t0.heads || cut >= heads.length)) { const key = `h${i}/${cw}`; if (!high.has(key)) { M.style.width = `${cw}px`; const t = T.table(all[i].tb, ctx0, heads); M.replaceChildren(t); high.set(key, t.getBoundingClientRect().height); } again = high.get(key); if (again > page.room / 3) again = 0; }
        let room = Math.max(20, (even || page.room - top) - page.nh - again);
        let f = fill(i, dy, to, cw, room, fresh);
        const notes = noteRoom(page, f.h);
        if (notes.h && even) keepNotes(page, notes); // (their room was counted when the columns were made even)
        else if (notes.h) {
          room = Math.max(60, room - notes.h - (page.nh ? 0 : 20));
          f = fill(i, dy, to, cw, room, fresh);
          keepNotes(page, noteRoom(page, f.h));
        }
        if (f.j === i && f.dy <= dy) { f.j = i + 1; f.dy = 0; } // (never stand still)
        // Nothing but a heading's worth of space left: begin on the next page.
        page.slices.push({ x: cx, w: cw, y: top + again, i, dy, j: f.j, end: f.dy, h: f.h, fresh, heads: again ? { i, rows: heads, h: again } : null });
        low = Math.max(low, top + again + f.h);
        y = Math.max(y, low);
        cut = f.j < to && f.dy && all[f.j].tb ? f.rows || 0 : 0;
        i = f.j;
        dy = f.dy;
        if (i >= to) break;
        const why = f.why === 'break' ? all[i].brk || 1 : 0;
        fresh = f.why === 'break' && !dy;
        if ((why === 3 || !why) && col < n - 1) { col++; continue; }
        yield finish(page);
        page = start(s, si, false);
        top = 0;
        low = 0;
        col = 0;
        even = 0;
      }
      y = low;
    }
    if (page && (page.slices.length || !made())) yield finish(page);

    function drawPage(p, over, inner, el) {
      T.page();
      const cuts = [];
      const paper = { w: p.w, h: p.h, ml: p.ml, mr: p.mr, mt: p.mt, mb: p.mb };
      const behind = make('div');
      const front = make('div');
      if (ink(model.bg)) el.style.backgroundColor = ink(model.bg);
      const ctx = { page: pageNumber(p.number, p.s.how), of: made(), part: () => tally[p.si] || 1, paper, x: p.ml, w: p.inner, outside: (x, back) => (back ? behind : front).append(x) };
      inner.style.overflow = 'hidden';
      inner.append(behind);
      if (Array.isArray(p.s.frame)) {
        const b = make('div', 'of-abs');
        const d = p.s.frame[4] ? null : [p.top, p.mr, p.h - p.top - p.room, p.ml];
        ['Top', 'Right', 'Bottom', 'Left'].forEach((side, n) => { const e = p.s.frame[n]; const off = Array.isArray(e) ? num(e[3]) * 1.333 : 0; b.style[side.toLowerCase()] = `${d ? Math.max(0, d[n] - off) : off}px`; if (Array.isArray(e) && LINES.has(e[1]) && ink(e[2])) b.style[`border${side}`] = `${pos(e[0])}px ${e[1]} ${ink(e[2])}`; });
        behind.append(b);
      }
      const strip = (ks, style) => {
        const d = make('div', 'of-cut');
        d.style.left = `${p.ml}px`;
        d.style.width = `${p.inner}px`;
        Object.assign(d.style, style);
        T.blocks(d, ks, ctx);
        inner.append(d);
        return d;
      };
      if (at(model.parts, p.head)) strip(model.parts[p.head], { top: `${num(p.s.hd)}px` });
      if (at(model.parts, p.foot)) strip(model.parts[p.foot], { bottom: `${num(p.s.ft)}px` });
      for (const s of p.slices) {
        const cut = make('div', 'of-cut');
        cut.style.left = `${p.ml + s.x}px`;
        cut.style.top = `${p.top + s.y}px`;
        cut.style.width = `${s.w}px`;
        cut.style.height = `${s.h}px`;
        // Cut only where a paragraph goes on elsewhere: what else sticks out (a picture in the margin) stays whole.
        if (s.dy || s.end) cut.style.clipPath = `inset(${s.dy ? '0' : '-3000px'} -3000px ${s.end ? '0' : '-3000px'} -3000px)`;
        const col = make('div', 'of-col');
        col.style.display = 'flow-root';
        col.style.top = `${-s.dy}px`;
        const c = { ...ctx, x: p.ml + s.x, w: s.w };
        for (let n = s.i; n < s.j + (s.end ? 1 : 0); n++) col.append(T.block(all[n], n > s.i ? all[n - 1] : null, n === s.i && s.dy ? { ...c, outside: () => {} } : c, s.fresh));
        cut.append(col);
        if (s.dy || s.end) cuts.push([cut, col, s]);
        inner.append(cut);
        if (s.heads) {
          const h = make('div', 'of-cut');
          h.style.left = cut.style.left;
          h.style.top = `${p.top + s.y - s.heads.h}px`;
          h.style.width = cut.style.width;
          h.append(T.table(all[s.heads.i].tb, c, s.heads.rows));
          inner.append(h);
        }
        if (p.s.sep && s.x > 0 && !p.s.rtl) { const l = make('div', 'of-abs'); l.style.left = `${p.ml + s.x - pos(p.s.cols.gap) / 2}px`; l.style.top = cut.style.top; l.style.height = cut.style.height; l.style.borderLeft = '1px solid #000000'; behind.append(l); }
      }
      if (p.notes.length) {
        const d = strip([], { bottom: `${p.h - p.top - p.room}px` });
        d.className = 'of-notes';
        for (const n of p.notes) T.blocks(d, model.notes[n], ctx);
      }
      inner.append(front);
      settleTabs(inner, every);
      settleFits(ctx);
      if (over) inner.style.height = `${p.h + over}px`;
      for (const [cut, col, s] of cuts) {
        const q = cut.getBoundingClientRect();
        for (const b of new Set([s.dy && col.firstChild, s.end && col.lastChild])) if (b) veil(b, s.dy ? q.top : -Infinity, s.end ? q.bottom : Infinity);
      }
    }
  }

  window.LLOfficePages = { pages };
})();
