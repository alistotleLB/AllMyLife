/*
 * The page area of the Documents side: shows one document in a box, as pages in one scrolling column.
 *
 *   const h = LLDocPages.open(box, src, { onPage(n, of), onState(state), onLink(url), zoom, place, page })
 *     src: { kind: 'pdf' | 'picture', url, name }
 *          { kind: 'text', text, name, more }                  more: only the beginning is in it, and the end says so
 *          { kind: 'view', view, name }                        view: what lib/docs.cjs look() gives
 *          { kind: 'office', url, pictures, name, view, words }   Word and PowerPoint: url gives the model (server.js …/view), pictures
 *                                                          the address of one in it; view, words: what is shown when that can't be
 *          { kind: 'none', name, words }                       words: what it is ("Word document")
 *     state: 'loading' (only after 200 ms), 'ready', 'locked', 'damaged', 'empty', 'too-big', 'cant-reach'
 *     onPage: of is 0 while a Word file's pages are still being counted; onKind(kind): it is shown as
 *            'view' or 'none' after all; onCount(n): so many there are in all (0: only part of them can be shown)
 *     zoom: 'fit' or a number (1 is real size); place: what place() gave; page: where to start without one
 *     place() is to be kept as it is: { page, from, at, gap, x, zoom }, page being the one onPage told, and the rest
 *     what lies at the top of the screen: that much of page "from", or so many pixels above it. { page, at, zoom } is
 *     enough too (at: how much of that page is above the screen; below 0, that much of its height is still to come).
 *   h: goTo(n), zoomIn(), zoomOut(), fitWidth(), zoomText(), place(), close()
 *
 *  - Opening another document in the same box closes the one before it, and an answer that comes after that is
 *    dropped: whatever was asked for last is what shows (lesson 2026-12-22-check-late-answers).
 *  - Only the pages near the screen exist. The rest is known by its size alone, so 500 pages scroll like 5.
 *  - A PDF is a stranger's file. pdf.js (public/pdfjs/) reads it in a worker of its own, which ends with the document.
 *    Nothing in it runs, no form can be filled in, and nothing is fetched but the file itself. A web link only tells
 *    the caller (onLink), who asks the person and opens it; without onLink there are no web links.
 *  - The box says in words what is wrong; buttons (Open in its own program) are the caller's.
 */
(function () {
  'use strict';

  const PDFJS = '/pdfjs/';
  const REAL = 96 / 72; // a PDF counts in points; at 100% an A4 page is as wide as on paper
  const STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];
  const FIT_MOST = 4; // a stamp or a small photo isn't blown up further than this to fill the width
  const PIXELS = 16e6; // the most one page's canvas holds (64 MB); past it the page is drawn less sharp, not bigger
  const SIDE = 16000; // and the longest side a canvas takes everywhere
  const TOO_BIG = 1024 ** 3; // pdf.js sets aside the whole file's size in memory
  const FORGET = 30; // pages
  const GAP = 16;
  // Edge lays out no more than 33.5 million pixels, and past 16.7 million it is no longer exact to the pixel.
  const COLUMN = 16e6;
  const PAGE_SIDE = 80000; // the biggest page a PDF should have (14,400 points) at 400% fits
  const PICTURE = 200e6; // pixels: a picture is unpacked as a whole, 4 bytes for each (the biggest phone photos just fit)
  const LATE = 200;
  const SLICE = 12; // ms of cutting a Word file into pages at a time
  const PAGES = 5000; // the most made of one file
  const UNKNOWN = { w: 794, h: 1123 }; // A4

  const NOTES = {
    loading: ['Opening…'],
    locked: ['This PDF has a password', 'Its own program can ask you for it.'],
    damaged: ['This file is damaged', 'Its pages can’t be read. AllMyLife hasn’t changed it.'],
    empty: ['There’s nothing in this file'],
    'too-big': ['This file is too big to show here', 'Its own program can open it.'],
    'cant-reach': ['This file can’t be reached', 'If it’s on another drive, check that the drive is connected.'],
  };

  const shown = new WeakMap(); // box → what is open in it

  const make = (tag, cls, text) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined) el.textContent = text;
    return el;
  };
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const problem = (state) => Object.assign(new Error(state), { state });
  // A canvas keeps its memory until the browser gets round to it, unless it is made small.
  const letGo = (canvas) => { canvas.width = 0; canvas.height = 0; canvas.remove(); };

  let lib = null; // pdf.js, fetched with the first PDF
  function pdfjs() {
    if (!lib) {
      lib = import(`${PDFJS}pdf.min.mjs`);
      lib.catch(() => { lib = null; });
    }
    return lib;
  }

  // Is it there, and how big: a missing file and a broken one need different words. → which version of the file it is
  async function ask(url, signal) {
    let r;
    try {
      r = await fetch(url, { method: 'HEAD', cache: 'no-store', signal });
    } catch {
      throw problem('cant-reach');
    }
    if (r.status === 405 || r.status === 501) return;
    if (!r.ok) throw problem('cant-reach');
    const size = r.headers.get('Content-Length');
    if (size === '0') throw problem('empty');
    if (Number(size) > TOO_BIG) throw problem('too-big');
    return r.headers.get('X-AllMyLife-Tag');
  }

  function open(box, src, opts = {}) {
    const before = shown.get(box);
    if (before) before.close();

    const off = new AbortController(); // every listener and request ends with it
    const { signal } = off;
    const dead = () => signal.aborted;
    const ends = []; // what else has to be let go
    const root = make('div', 'dp');
    const scroll = make('div', 'dp-scroll');
    const note = make('div', 'dp-note');
    scroll.tabIndex = 0;
    scroll.setAttribute('role', 'document');
    scroll.setAttribute('aria-label', src.name || 'Document');
    note.setAttribute('role', 'status');
    note.hidden = true;
    root.append(scroll, note);
    box.replaceChildren(root);

    const start = opts.place && typeof opts.place === 'object' ? opts.place : {};
    let zoom = opts.zoom || start.zoom || 'fit';
    let state = '';
    let column = null; // how this kind is laid out: { goTo, place, scale, rescale, of }
    let told = '';

    function setState(s) {
      if (dead() || s === state) return;
      state = s;
      const [head, more] = NOTES[s] || [];
      note.replaceChildren(...(head ? [make('p', 'dp-note-head', head)] : []), ...(more ? [make('p', '', more)] : []));
      note.className = `dp-note ${s}`;
      note.hidden = s === 'ready';
      scroll.hidden = s !== 'ready' && s !== 'loading';
      if (opts.onState) opts.onState(s);
    }
    const late = setTimeout(() => { if (!state) setState('loading'); }, LATE);
    ends.push(() => clearTimeout(late));
    const page = (n, of) => {
      if (dead() || told === `${n}/${of}`) return;
      told = `${n}/${of}`;
      if (opts.onPage) opts.onPage(n, of);
    };

    const me = {
      root, scroll, signal, dead, ends, page, setState, start, opts, src,
      zoom: () => zoom,
      first: () => clamp(Math.round(start.page || opts.page || 1), 1, 1e6),
    };

    function setZoom(z) {
      if (!column || dead()) { zoom = z; return; }
      column.rescale(() => { zoom = z; });
    }
    function step(way) {
      const now = column ? column.scale() : zoom === 'fit' ? 1 : zoom;
      const to = way > 0 ? STEPS.find((s) => s > now * 1.01) : STEPS.findLast((s) => s < now * 0.99);
      if (to) setZoom(to);
    }
    function close() {
      if (dead()) return;
      off.abort();
      for (const f of ends) { try { f(); } catch {} }
      root.remove();
      if (shown.get(box) === handle) shown.delete(box);
    }

    // The keys work when the pages have the focus, and then go no further: the list beside them has the same keys.
    scroll.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      const by = scroll.clientHeight - 48;
      const to = { PageDown: scroll.scrollTop + by, PageUp: scroll.scrollTop - by, Home: 0, End: scroll.scrollHeight }[e.key];
      if (to !== undefined) { e.preventDefault(); scroll.scrollTop = to; }
      if (to !== undefined || e.key.startsWith('Arrow') || (e.key === ' ' && e.target === scroll)) e.stopPropagation();
    }, { signal });

    const handle = {
      goTo: (n) => { if (column && !dead()) column.goTo(clamp(Math.round(n) || 1, 1, column.of())); },
      zoomIn: () => step(1),
      zoomOut: () => step(-1),
      fitWidth: () => setZoom('fit'),
      zoomText: () => (zoom === 'fit' ? 'Fit width' : `${Math.round((column && !dead() ? column.scale() : zoom) * 100)}%`), // (a very long document stops short of 400%)
      place: () => ({ ...(column && !dead() ? column.place() : { at: 0, ...start, page: me.first() }), zoom }),
      close,
    };
    shown.set(box, handle);

    const kinds = { pdf: openPdf, picture: openPicture, text: openText, view: openView, office: openOffice, none: openNone };
    Promise.resolve()
      .then(() => (dead() ? null : (kinds[src.kind] || openNone)(me, (c) => { column = c; })))
      .then(() => setState('ready'))
      .catch((e) => {
        if (dead()) return;
        clearTimeout(late);
        // Nothing of it is of use any more, the worker least of all.
        for (const f of ends.splice(0)) { try { f(); } catch {} }
        column = null;
        scroll.replaceChildren();
        setState(e.state || 'damaged');
      });
    return handle;
  }

  // ─── pages of a known size, one under the other ───
  /*
   * sizes: [{ w, h }] at 100%. paint(i, node, scale, signal) fills one page and answers when it is there; what it
   * gives back is called when the page is let go. One page is painted at a time, the nearest to the middle first.
   */
  // Not all of the file: said first and in a colour of its own, since a letter that breaks off looks like a whole one.
  function partly(above) {
    if (above && !above.querySelector('.dp-part')) above.prepend(make('strong', 'dp-part', 'Only part of the file is shown'), ' ');
  }
  // word: what a page is called; hint: words above the first; counting(): more pages may still come (then grow()).
  function pageColumn(me, { sizes, paint, word = 'Page', hint = '', partial = false, counting = () => false }) {
    const { scroll, signal, dead } = me;
    const sheet = make('div', 'dp-pages');
    scroll.replaceChildren(sheet);
    const top = hint ? 46 : GAP; // above the first page
    let foot = null;
    const above = hint ? make('p', 'dp-hint over', hint) : null;
    if (above) sheet.append(above);
    if (partial) partly(above);
    const nodes = new Map(); // page → { el, scale (it was painted at), free, bad }
    let tops = [];
    let lefts = [];
    let pad = 0;
    let width = 0; // of the scroller, when it was laid out
    let busy = null; // { i, ac } the page being painted
    let timer = 0;
    let frame = 0;
    // The place that was asked for, for as long as nobody scrolls: { i (its page), t, at, gap, x, y, left }. A short last
    // page can't reach the top, and until every page has been measured, neither may another place.
    let pinned = null;
    let ours = 0; // where the column was last put by this code; anywhere else, somebody scrolled
    let moves = 0;
    let shrink = 1; // below 1, the whole column would be too long
    let firstDone;
    const firstPage = new Promise((r) => { firstDone = r; });

    const wanted = (i) => Math.min(me.zoom() === 'fit' ? clamp((width - 2 * pad) / sizes[i].w, 0.02, FIT_MOST) : me.zoom(), PAGE_SIDE / Math.max(sizes[i].w, sizes[i].h));
    const scaleOf = (i) => wanted(i) * shrink;
    const high = (i) => Math.max(1, Math.round(sizes[i].h * scaleOf(i)));
    const wide = (i) => Math.max(1, Math.round(sizes[i].w * scaleOf(i)));

    function layout() {
      width = scroll.clientWidth;
      pad = width < 520 ? 12 : 24;
      const long = sizes.reduce((sum, s, i) => sum + s.h * wanted(i), 0);
      shrink = Math.min(1, Math.max(1, COLUMN - (GAP + 1) * (sizes.length + 1)) / long);
      let y = top;
      let most = 0;
      tops = sizes.map((_, i) => { const t = y; y += high(i) + GAP; most = Math.max(most, wide(i)); return t; });
      if (foot) { foot.style.top = `${y + 6}px`; y += 40; }
      const all = Math.max(width, most + 2 * pad);
      lefts = sizes.map((_, i) => Math.round((all - wide(i)) / 2));
      sheet.style.width = `${all}px`;
      sheet.style.height = `${y}px`;
      for (const [i, n] of nodes) fit(i, n);
    }
    function fit(i, n) {
      const s = n.el.style;
      s.top = `${tops[i]}px`;
      s.left = `${lefts[i]}px`;
      s.width = `${wide(i)}px`;
      s.height = `${high(i)}px`;
      s.setProperty('--total-scale-factor', scaleOf(i) * REAL); // the words over the page follow by themselves
    }
    // The page at this height of the column (the one after it, in a gap).
    function at(y) {
      let a = 0;
      let b = sizes.length - 1;
      while (a < b) { const m = (a + b) >> 1; if (tops[m] + high(m) <= y) a = m + 1; else b = m; }
      return a;
    }
    // Is what was asked for still what shows? (A taller box can push the end of the column down: nobody scrolled.)
    function asked() {
      const y = scroll.scrollTop;
      if (pinned && Math.abs(y - pinned.y) >= 2 && !(y < pinned.y && y + scroll.clientHeight >= scroll.scrollHeight - 2)) pinned = null;
      return pinned;
    }
    function moved() {
      if (Math.abs(scroll.scrollTop - ours) >= 2) { moves++; ours = scroll.scrollTop; }
      return moves;
    }
    // What is at this height of the screen: so much of a page, or the gap above it; and across, the middle of the screen.
    function spot(dy) {
      const y = scroll.scrollTop + dy;
      const t = at(y);
      const from = y - tops[t];
      return { t, at: Math.max(0, from) / high(t), gap: Math.min(0, from), x: (scroll.scrollLeft + scroll.clientWidth / 2 - lefts[t]) / wide(t) };
    }
    function put(p, dy) {
      scroll.scrollTop = tops[p.t] + p.at * high(p.t) + p.gap - dy; // (a gap keeps its size)
      scroll.scrollLeft = lefts[p.t] + p.x * wide(p.t) - scroll.clientWidth / 2;
      ours = scroll.scrollTop;
    }
    function pin(p) {
      put(p, 0);
      pinned = { ...p, y: scroll.scrollTop, left: scroll.scrollLeft };
    }
    // The place at the top; as it was asked for, where the column can't go there (yet).
    function here() {
      const p = asked();
      if (!p) return spot(0);
      return Math.abs(scroll.scrollLeft - p.left) < 2 ? p : { ...p, x: (scroll.scrollLeft + scroll.clientWidth / 2 - lefts[p.t]) / wide(p.t) };
    }
    // Change the layout, and leave what is at this height of the screen where it is.
    function hold(dy, change) {
      moved();
      const still = asked();
      const p = still ? here() : spot(dy);
      change();
      layout();
      if (still) pin(p); else put(p, dy);
      look();
    }

    function current() {
      if (asked()) return pinned.i;
      if (scroll.scrollTop < 2) return 0;
      if (scroll.scrollTop + scroll.clientHeight >= scroll.scrollHeight - 2) return sizes.length - 1;
      return at(scroll.scrollTop + scroll.clientHeight * 0.4);
    }

    // What is taken away may have the focus (a link on the page): the keys then go on working from the column.
    const keepFocus = (el) => { if (!dead() && el.contains(document.activeElement)) scroll.focus({ preventScroll: true }); };
    function drop(i) {
      const n = nodes.get(i);
      if (!n) return;
      nodes.delete(i);
      if (busy && busy.i === i) busy.ac.abort();
      if (n.free) n.free();
      keepFocus(n.el);
      n.el.remove();
    }
    // Which pages are near enough to be there at all: one screen each way.
    function near(extra) {
      const vh = scroll.clientHeight;
      const from = at(scroll.scrollTop - vh * extra);
      let to = from;
      const end = scroll.scrollTop + vh * (1 + extra);
      while (to + 1 < sizes.length && tops[to + 1] < end) to++;
      return [from, to];
    }
    const label = (i) => `${word} ${i + 1}${counting() ? '' : ` of ${sizes.length}`}`;
    let was = 0;
    function look() {
      if (dead() || !scroll.clientHeight) return;
      const [from, to] = near(1);
      const [keepFrom, keepTo] = near(1.5);
      for (const i of [...nodes.keys()]) if (i < keepFrom || i > keepTo) drop(i);
      for (let i = from; i <= to; i++) {
        if (nodes.has(i)) continue;
        const el = make('div', 'dp-page');
        el.dataset.page = i + 1;
        el.setAttribute('role', 'group');
        el.setAttribute('aria-label', label(i));
        const n = { el, scale: 0, free: null, bad: false, keepFocus };
        nodes.set(i, n);
        fit(i, n);
        // In the order of the pages: a screen reader and the Tab key go by it.
        const after = Math.min(...[...nodes.keys()].filter((k) => k > i));
        sheet.insertBefore(el, after < Infinity ? nodes.get(after).el : foot);
      }
      me.page(current() + 1, counting() ? 0 : sizes.length);
      // Flying past: wait until it slows down, rather than start pages nobody will see.
      const fast = Math.abs(scroll.scrollTop - was) > scroll.clientHeight;
      was = scroll.scrollTop;
      clearTimeout(timer);
      timer = setTimeout(next, fast ? 60 : 0);
    }
    function next() {
      if (dead() || busy) return;
      const mid = scroll.scrollTop + scroll.clientHeight / 2;
      let best = -1;
      let far = Infinity;
      for (const [i, n] of nodes) {
        if (n.bad || n.scale === scaleOf(i) * devicePixelRatio) continue;
        const d = Math.max(0, tops[i] - mid, mid - tops[i] - high(i));
        if (d < far) { far = d; best = i; }
      }
      if (best < 0) return;
      const i = best;
      const n = nodes.get(i);
      const scale = scaleOf(i);
      const ac = new AbortController();
      const mine = { i, ac };
      busy = mine;
      const gone = () => dead() || ac.signal.aborted;
      Promise.resolve()
        .then(() => paint(i, n, scale, gone, ac.signal))
        .then(() => { if (!gone()) { n.scale = scale * devicePixelRatio; n.el.classList.add('drawn'); } }, () => {
          if (gone()) return;
          // One bad page says so, and the others go on.
          n.bad = true;
          n.el.classList.add('drawn');
          if (n.free) { n.free(); n.free = null; }
          n.el.replaceChildren(make('p', 'dp-bad', 'This page can’t be shown'));
        })
        .then(() => {
          if (busy === mine) busy = null;
          if (!gone()) firstDone(n);
          next();
        });
    }

    scroll.addEventListener('scroll', () => {
      moved();
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; look(); });
    }, { signal });
    // The box changes: pages are stretched at once, and drawn again when it holds still.
    let calm = 0;
    const again = () => {
      if (dead() || !scroll.clientWidth) return;
      if (busy) busy.ac.abort();
      hold(0, () => {});
      clearTimeout(timer);
      clearTimeout(calm);
      calm = setTimeout(next, 150);
    };
    const ro = new ResizeObserver(() => { if (scroll.clientWidth !== width) again(); else look(); });
    ro.observe(scroll);
    // Moved to a sharper screen: the box is as big as before, so nothing else tells.
    const watch = () => matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener('change', () => { again(); watch(); }, { once: true, signal });
    watch();

    me.ends.push(() => {
      ro.disconnect();
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      clearTimeout(calm);
      for (const i of [...nodes.keys()]) drop(i);
    });

    // To a page (or a part of it), and across too, if it would be beside the screen: narrow pages stand in the middle
    // of the widest one.
    function goTo(n, part = 0) {
      const i = n - 1;
      const half = scroll.clientWidth / 2 - pad;
      const mid = scroll.scrollLeft + scroll.clientWidth / 2;
      const across = wide(i) <= 2 * half ? 0.5 : clamp((mid - lefts[i]) / wide(i), half / wide(i), 1 - half / wide(i));
      moves++;
      pin({ i, t: i, at: part, gap: part ? 0 : -GAP / 2, x: across });
      look();
    }
    layout();
    const { from, at: part, gap, x } = me.start;
    const i0 = clamp(me.first(), 1, sizes.length);
    const num = (v, or) => (Number.isFinite(v) ? v : or);
    if (Number.isInteger(from)) {
      pin({ i: i0 - 1, t: clamp(from, 1, sizes.length) - 1, at: clamp(num(part, 0), -1, 1), gap: clamp(num(gap, 0), -top, 0), x: num(x, 0.5) });
      look();
    } else if (i0 > 1 || num(part, 0)) goTo(i0, clamp(num(part, 0), -1, 1));
    else { goTo(1); scroll.scrollTop = ours = 0; pinned = null; look(); }

    return {
      firstPage,
      hold,
      goTo,
      moved,
      // More pages under the ones there are; end: these were the last, and what is said under them.
      grow(more, end) {
        hold(0, () => {
          sizes.push(...more);
          if (end) sheet.append((foot = make('p', 'dp-rest over', end)));
          if (end) partly(above);
        });
        if (!counting()) for (const [i, n] of nodes) n.el.setAttribute('aria-label', label(i));
      },
      drawn: () => [...nodes.values()].map((n) => n.el),
      of: () => sizes.length,
      scale: () => scaleOf(current()),
      place() {
        const i = current();
        const p = here();
        return { page: i + 1, from: p.t + 1, at: p.at, gap: p.gap, x: p.x };
      },
      rescale(change) {
        if (busy) busy.ac.abort();
        if (asked() && pinned.at) pinned = null; // only the top of a page stays at the top
        hold(pinned ? 0 : scroll.clientHeight / 2, change);
        clearTimeout(timer);
        clearTimeout(calm);
        calm = setTimeout(next, 120); // (− and + pressed a few times in a row draw once)
      },
    };
  }

  // ─── PDF ───
  async function openPdf(me, use) {
    const { signal, dead } = me;
    const tag = await ask(me.src.url, signal);
    // Every part is of this version: saved anew meanwhile, the parts still missing are refused, until the document is opened again.
    const at = new URL(me.src.url, location.href);
    if (tag) at.searchParams.set('is', tag);
    const P = await pdfjs().catch(() => { throw problem('cant-reach'); });
    if (dead()) return;

    // A worker of its own: a file that keeps it busy for ever is got rid of with it.
    P.GlobalWorkerOptions.workerSrc = `${PDFJS}pdf.worker.min.mjs`;
    const worker = new P.PDFWorker({ verbosity: 0 });
    const here = `${location.origin}${PDFJS}`;
    const task = P.getDocument({
      url: at.href,
      worker,
      verbosity: 0,
      isEvalSupported: false, // (gone from this version, which never builds code; kept for an older or later one)
      enableXfa: false,
      useWasm: false, // the app's policy refuses WebAssembly; decoders/ holds the same in plain script
      wasmUrl: `${here}decoders/`,
      cMapUrl: `${here}cmaps/`,
      cMapPacked: true,
      standardFontDataUrl: `${here}fonts/`,
      useWorkerFetch: true,
      useSystemFonts: true,
      disableAutoFetch: true, // only the parts that are looked at: a scan can be hundreds of MB
      disableStream: true,
      stopAtErrors: false,
    });
    me.ends.push(() => {
      // Asked politely first, so that pdf.js lets go of its fonts too; a worker that doesn't answer is ended anyway.
      const end = () => worker.destroy();
      const t = setTimeout(end, 500);
      task.destroy().catch(() => {}).then(() => { clearTimeout(t); end(); P.TextLayer.cleanup(); });
    });
    let doc;
    try {
      doc = await task.promise;
    } catch (e) {
      const m = String(e && e.message);
      if (e && e.name === 'PasswordException') throw problem('locked');
      if (e && e.name === 'ResponseException') throw problem('cant-reach');
      if (/file is empty/i.test(m)) throw problem('empty');
      if (/allocation|typed array length|array length/i.test(m)) throw problem('too-big');
      throw problem('damaged');
    }
    if (dead()) return;
    if (!doc.numPages) throw problem('empty');

    const sizeOf = (page) => { const v = page.getViewport({ scale: REAL }); return v.width > 0 && v.height > 0 ? { w: v.width, h: v.height } : null; };
    const first = clamp(Number.isInteger(me.start.from) ? me.start.from : me.first(), 1, doc.numPages);
    const known = await doc.getPage(first).then(sizeOf).catch(() => null);
    if (dead()) return;
    // Until its turn comes, every page counts as big as the first one looked at.
    const sizes = Array.from({ length: doc.numPages }, () => known || UNKNOWN);

    // pdf.js keeps what it has read of every page: nearly half a MB each. Now and then it is told to forget it, at a
    // moment when it is doing nothing else, but at the latest after twice as many pages.
    let read = 0;
    let reading = false;
    let drawn = -1; // the page being drawn
    // The words and links of one page at a time: pages that are gone when their turn comes are passed over.
    let turn = Promise.resolve();
    const inTurn = (job) => { turn = turn.then(() => { reading = true; return job(); }).catch(() => {}).then(() => { reading = false; }); };
    async function wordsOf(page, stop) {
      const reader = page.streamTextContent({ disableNormalization: true }).getReader();
      stop.addEventListener('abort', () => reader.cancel(new Error('gone')).catch(() => {}), { once: true });
      const all = { items: [], styles: {}, lang: null };
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return all;
        all.lang ??= value.lang;
        Object.assign(all.styles, value.styles);
        for (const it of value.items) all.items.push(it);
      }
    }
    async function paint(i, n, scale, gone, stop) {
      if (++read > FORGET && (!reading || read > 2 * FORGET)) await doc.cleanup().then(() => { read = 0; }, () => {});
      if (gone()) return;
      const page = await doc.getPage(i + 1);
      if (gone()) return;
      drawn = i;
      const viewport = page.getViewport({ scale: scale * REAL });
      const sharp = Math.min(devicePixelRatio || 1, Math.sqrt(PIXELS / (viewport.width * viewport.height)), SIDE / viewport.width, SIDE / viewport.height);
      const canvas = make('canvas');
      canvas.width = Math.max(1, Math.round(viewport.width * sharp));
      canvas.height = Math.max(1, Math.round(viewport.height * sharp));
      const drawing = page.render({
        canvas,
        viewport,
        transform: [canvas.width / viewport.width, 0, 0, canvas.height / viewport.height, 0, 0],
        annotationMode: P.AnnotationMode.ENABLE, // form values as drawn, never as boxes to fill in
        background: '#fff',
      });
      stop.addEventListener('abort', () => drawing.cancel(), { once: true });
      let lost = false;
      try {
        await drawing.promise;
        lost = missing(page);
      } catch (e) {
        letGo(canvas);
        page.cleanup();
        throw e;
      } finally {
        drawn = -1;
      }
      if (gone()) { letGo(canvas); page.cleanup(); return; }
      if (n.free) n.free();
      const words = make('div', 'dp-text');
      const links = make('div', 'dp-links');
      n.keepFocus(n.el);
      n.el.replaceChildren(canvas, words, links);
      if (lost) n.el.append(make('p', 'dp-lost', 'Part of this page can’t be shown'));
      let layer = null;
      const left = new AbortController();
      // What pdf.js keeps of the page: the unpacked pictures most of all. (Not while it is drawn again: missing() looks there.)
      const forget = () => { if (!dead() && drawn !== i) page.cleanup(); };
      n.free = () => { n.free = null; left.abort(); letGo(canvas); if (layer) layer.cancel(); n.keepFocus(links); words.remove(); links.remove(); forget(); };
      // Words to select and links come after the page is seen; without them it is still the page.
      const over = () => dead() || left.signal.aborted;
      const extras = async () => {
        if (over()) return;
        const content = await wordsOf(page, left.signal);
        if (over()) return;
        words.lang = content.lang || ''; // pdf.js measures in the document's language, which can mean another font
        layer = new P.TextLayer({ textContentSource: { ...content, items: asRead(content.items) }, container: words, viewport });
        await layer.render();
        words.append(make('div', 'dp-end'));
        if (over()) return;
        const notes = await page.getAnnotations({ intent: 'display' });
        if (over()) return;
        for (const a of notes) {
          const el = a.subtype === 'Link' && link(a);
          if (!el) continue;
          const [x1, y1, x2, y2] = P.Util.normalizeRect([...viewport.convertToViewportPoint(a.rect[0], a.rect[1]), ...viewport.convertToViewportPoint(a.rect[2], a.rect[3])]);
          Object.assign(el.style, { left: `${(x1 / viewport.width) * 100}%`, top: `${(y1 / viewport.height) * 100}%`, width: `${((x2 - x1) / viewport.width) * 100}%`, height: `${((y2 - y1) / viewport.height) * 100}%` });
          links.append(el);
        }
      };
      inTurn(() => extras().finally(forget)); // (its canvas stays)
    }

    // pdf.js leaves out a picture it can't read and says nothing: an empty page would pass for the real one. It is
    // still in the page's list of things to draw, though, with nothing behind its name.
    function missing(page) {
      const pictures = new Set([P.OPS.paintImageXObject, P.OPS.paintImageXObjectRepeat]);
      const lost = (id) => [page.objs, page.commonObjs].some((o) => o && o.has(id) && !o.get(id));
      for (const { operatorList: list } of page._intentStates.values()) {
        if (list && list.fnArray.some((fn, k) => pictures.has(fn) && lost(list.argsArray[k][0]))) return true;
      }
      return false;
    }

    // A link goes to a place in the document, or tells the caller about a web address. Everything else is no link.
    function link(a) {
      const web = typeof a.url === 'string' && /^(https?|mailto):/i.test(a.url) ? a.url : '';
      if (!(web && me.opts.onLink) && !a.dest) return null;
      const el = make('button');
      el.type = 'button';
      if (web) el.title = web;
      el.setAttribute('aria-label', web || 'Go to this place in the document');
      el.addEventListener('click', () => { if (web) me.opts.onLink(web); else follow(a.dest).catch(() => {}); });
      return el;
    }
    let followed = 0;
    async function follow(dest) {
      const mine = ++followed;
      const from = column.moved();
      const d = typeof dest === 'string' ? await doc.getDestination(dest) : dest;
      if (!Array.isArray(d)) return;
      const i = Number.isInteger(d[0]) ? d[0] : await doc.getPageIndex(d[0]);
      const page = await doc.getPage(i + 1);
      if (dead() || mine !== followed || from !== column.moved()) return; // somewhere else since: that counts
      const y = d[1] && d[1].name === 'XYZ' ? d[3] : d[1] && /^FitB?H$/.test(d[1].name) ? d[2] : null;
      const v = page.getViewport({ scale: 1 });
      const part = typeof y === 'number' ? v.convertToViewportPoint(0, y)[1] / v.height : 0;
      column.goTo(i + 1, part > 0.02 && part < 1 ? part : 0);
    }

    const column = pageColumn(me, { sizes, paint });
    use(column);
    picking(me, P);
    const seen = await column.firstPage;
    if (dead()) return;
    if (seen.bad && doc.numPages === 1) throw problem('damaged');

    // Now the real size of every page, a few at a time. What is on screen stays put as they come in.
    (async () => {
      let found = [];
      const take = () => {
        const news = found.filter(([i, s]) => s && (Math.abs(s.w - sizes[i].w) > 0.5 || Math.abs(s.h - sizes[i].h) > 0.5));
        found = [];
        if (news.length && !dead()) column.hold(0, () => { for (const [i, s] of news) sizes[i] = s; });
      };
      let last = performance.now();
      for (let i = 0; i < doc.numPages && !dead(); i += 8) {
        const some = Array.from({ length: Math.min(8, doc.numPages - i) }, (_, k) => i + k);
        found.push(...(await Promise.all(some.map((k) => doc.getPage(k + 1).then((p) => [k, sizeOf(p)], () => [k, null])))));
        if (performance.now() - last > 250) { take(); last = performance.now(); }
      }
      take();
    })().catch(() => {});
  }

  /*
   * Arabic and Hebrew lines, in the order they are read. A PDF may place them letter by letter from left to right (Edge,
   * Chrome and Google Docs do), so what is selected and copied would be backwards. Only the order changes: each piece
   * keeps its place on the page. Latin words and numbers inside such a line keep their own direction.
   */
  const isRtl = (t) => /(?=[\p{L}\p{M}])[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/u.test(t);
  const TURNED = { '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '<': '>', '>': '<', '«': '»', '»': '«' };
  const plain = (t) => t.replace(/[\ufb1d-\ufdff\ufe70-\ufefc]+/g, (x) => x.normalize('NFKC')); // the shapes of joined letters, as letters are typed
  function asRead(items) {
    const out = [];
    let line = [];
    const end = () => { for (const it of readLine(line)) out.push(it); line = []; };
    for (const it of items) {
      const last = line.at(-1);
      if (last && it.str && Math.abs(it.transform[5] - last.transform[5]) > 0.6 * (Math.abs(last.transform[3]) || 10)) end();
      line.push(it);
      if (it.hasEOL) end();
    }
    end();
    return out;
  }
  function readLine(line) {
    const level = line.every((it) => !it.str || (Math.abs(it.transform[1]) < 0.01 && Math.abs(it.transform[2]) < 0.01 + Math.abs(it.transform[3])));
    const rtl = line.filter((it) => isRtl(it.str)).length;
    const ltr = line.filter((it) => /\p{L}/u.test(it.str) && !isRtl(it.str)).length;
    if (!level || rtl < 2) return line;
    // Placed from right to left already: that is the reading order.
    let right = 0;
    let left = 0;
    line.forEach((it, i) => { const b = line[i - 1]; if (b && b.str && it.str && it.transform[4] !== b.transform[4]) { if (it.transform[4] > b.transform[4]) right++; else left++; } });
    if (right <= left) return line;
    const eol = line.some((it) => it.hasEOL);
    const kind = line.map(({ str }) => (isRtl(str) ? 'R' : /\p{L}/u.test(str) ? 'L' : /\p{Nd}/u.test(str) ? 'N' : ''));
    // Runs of one direction. What stands between two Latin words, or inside a number, belongs to them.
    const runs = [];
    const add = (rtlRun, i) => { const r = runs.at(-1); if (r && r.rtl === rtlRun) r.at.push(i); else runs.push({ rtl: rtlRun, at: [i] }); };
    const mainly = rtl >= ltr;
    const before = []; // the nearest direction on either side of each piece
    const behind = [];
    for (let i = 0, k = ''; i < line.length; i++) { before[i] = k; k = kind[i] || k; }
    for (let i = line.length - 1, k = ''; i >= 0; i--) { behind[i] = k; k = kind[i] || k; }
    const close = (x) => x === 'L' || x === 'N';
    for (let i = 0; i < line.length; i++) {
      let k = kind[i];
      if (!k) {
        const a = before[i];
        const b = behind[i];
        if (a === 'R' && b === 'R') k = 'R';
        else if (close(a) && close(b) && (a === 'L' || b === 'L' || /^[.,:/]$/.test(line[i].str))) k = 'L';
        else k = mainly ? 'R' : 'L';
      }
      add(k === 'R', i);
    }
    // Single letters of a run become one piece, so that selecting them doesn't show as stripes.
    const order = [];
    for (const r of mainly ? runs.reverse() : runs) {
      let piece = null;
      for (const i of r.rtl ? r.at.reverse() : r.at) {
        const it = line[i];
        if (!r.rtl) { order.push({ ...it, str: it.str.replace(/^([،؛؟.:,!]+)(\d.*)$/, '$2$1'), hasEOL: false }); continue; } // (a comma placed left of a number comes after it)
        const str = plain(TURNED[it.str] || it.str);
        const from = it.transform[4];
        const to = from + it.width;
        if (piece && piece.fontName === it.fontName && Math.abs(piece.height - it.height) < 0.5) {
          const x = Math.min(piece.transform[4], from);
          piece.width = Math.max(piece.transform[4] + piece.width, to) - x;
          piece.transform[4] = x;
          piece.str += str;
        } else {
          piece = { ...it, str, dir: 'rtl', transform: [...it.transform], hasEOL: false };
          order.push(piece);
        }
      }
    }
    if (eol) order[order.length - 1].hasEOL = true;
    return order;
  }

  /*
   * Selecting words: they lie over the page, unseen, each where pdf.js says it is. While the mouse is down, an empty
   * sheet under them (dp-end) catches it between the lines, or the selection would jump to the end of the page.
   */
  function picking({ root, signal }, P) {
    root.addEventListener('pointerdown', (e) => { if (e.target.closest('.dp-text')) root.classList.add('picking'); }, { signal });
    for (const [on, what] of [[window, 'pointerup'], [window, 'blur'], [window, 'pointercancel']]) on.addEventListener(what, () => root.classList.remove('picking'), { signal });
    // Copied as letters are typed: joined letters (ﬁ, and the Arabic shapes some PDFs hold) become plain ones.
    root.addEventListener('copy', (e) => {
      const words = String(getSelection());
      if (!words) return;
      e.clipboardData.setData('text/plain', plain(P.normalizeUnicode(words)).replace(/\0/g, ''));
      e.preventDefault();
      e.stopPropagation();
    }, { signal });
  }

  // ─── a picture, on the same paper ───
  // Edge gives up on a picture of over 536 million pixels as if it were broken. How big a PNG, GIF or JPEG says it is:
  async function pixelsSaid(url, signal) {
    const most = 512 * 1024;
    const r = await fetch(url, { headers: { Range: `bytes=0-${most - 1}` }, signal });
    const reader = r.body.getReader();
    const b = new Uint8Array(most);
    let n = 0;
    while (n < most) {
      const { value, done } = await reader.read();
      if (done) break;
      b.set(value.subarray(0, most - n), n);
      n += value.length;
    }
    reader.cancel().catch(() => {});
    const v = new DataView(b.buffer);
    if (v.getUint32(0) === 0x89504e47) return v.getUint32(16) * v.getUint32(20);
    if (v.getUint32(0) === 0x47494638) return v.getUint16(6, true) * v.getUint16(8, true);
    if (v.getUint16(0) !== 0xffd8) return 0;
    for (let i = 2; i < most - 9 && b[i] === 0xff; i += 2 + v.getUint16(i + 2)) {
      if (b[i + 1] >= 0xc0 && b[i + 1] <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(b[i + 1])) return v.getUint16(i + 5) * v.getUint16(i + 7);
    }
    return 0;
  }
  async function openPicture(me, use) {
    const img = new Image();
    img.className = 'dp-img';
    img.alt = me.src.name || '';
    img.draggable = false;
    me.ends.push(() => { img.onload = img.onerror = null; img.removeAttribute('src'); });
    const ok = await new Promise((done) => {
      img.onload = () => done(true);
      img.onerror = () => done(false);
      me.signal.addEventListener('abort', () => done(false), { once: true });
      img.src = me.src.url;
    });
    if (me.dead()) return;
    if (!ok || !img.naturalWidth) {
      await ask(me.src.url, me.signal);
      throw problem((await pixelsSaid(me.src.url, me.signal).catch(() => 0)) > PICTURE ? 'too-big' : 'damaged');
    }
    // Only its size has been read by now: it is unpacked when it comes on the page.
    if (img.naturalWidth * img.naturalHeight > PICTURE) throw problem('too-big');
    const column = pageColumn(me, {
      sizes: [{ w: img.naturalWidth, h: img.naturalHeight }],
      paint: async (i, n) => { if (img.parentNode !== n.el) n.el.replaceChildren(img); },
    });
    use(column);
    await column.firstPage;
  }

  // ─── words, rows and slides: a sheet as long as what is on it ───
  function flowColumn(me, ...content) {
    const { scroll } = me;
    const sheet = make('div', 'dp-flow');
    sheet.append(...content);
    scroll.replaceChildren(sheet);
    const scale = () => (me.zoom() === 'fit' ? 1 : me.zoom());
    const set = () => { sheet.classList.toggle('fit', me.zoom() === 'fit'); sheet.style.zoom = scale(); };
    const room = () => Math.max(1, scroll.scrollHeight);
    set();
    if (me.start.at) scroll.scrollTop = me.start.at * room();
    me.page(1, 1);
    return {
      goTo: () => { scroll.scrollTop = 0; },
      of: () => 1,
      scale,
      place: () => ({ page: 1, at: scroll.scrollTop / room() }),
      rescale(change) {
        const half = scroll.clientHeight / 2;
        const part = (scroll.scrollTop + half) / room();
        const top = scroll.scrollTop < 2;
        change();
        set();
        scroll.scrollTop = top ? 0 : part * room() - half;
        scroll.scrollLeft = (scroll.scrollWidth - scroll.clientWidth) / 2;
      },
    };
  }
  const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/g;
  const LATIN = /[A-Za-z\u00c0-\u024f\u0370-\u052f]/g;
  const mostlyRtl = (t) => { const s = t.slice(0, 20000); return (s.match(RTL) || []).length > (s.match(LATIN) || []).length; };
  const rest = (words = 'Only the beginning is shown here.') => make('p', 'dp-rest', words);

  async function openText(me, use) {
    const text = String(me.src.text || '').replace(/\r\n?/g, '\n').replace(/^\ufeff/, '');
    if (!text.trim()) throw problem('empty');
    const body = make('div', 'dp-words');
    if (mostlyRtl(text)) body.classList.add('rtl');
    // In pieces, so that a long text only costs what is on screen.
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i += 100) body.append(make('div', '', lines.slice(i, i + 100).join('\n') || ' '));
    use(flowColumn(me, make('div', 'dp-sheet')));
    me.scroll.querySelector('.dp-sheet').append(body, ...(me.src.more ? [rest()] : []));
    if (me.start.at) me.scroll.scrollTop = me.start.at * me.scroll.scrollHeight;
  }

  function paras(list) {
    return (list || []).map((p) => {
      const o = typeof p === 'string' ? { t: p } : p;
      if (o.row) {
        const row = make('div', 'dp-row');
        row.append(...o.row.map((c) => make('span', '', c)));
        row.dir = o.rtl ? 'rtl' : 'ltr';
        return row;
      }
      const el = make('p', [o.h && `dp-h${Math.min(3, o.h)}`, o.b && 'dp-b', o.li && 'dp-li'].filter(Boolean).join(' '), o.t);
      if (o.rtl !== undefined) el.dir = o.rtl ? 'rtl' : 'ltr';
      return el;
    });
  }
  async function openView(me, use) {
    const v = me.src.view;
    if (!v) return openNone(me, use);
    const paper = make('div', `dp-sheet ${v.kind}`);
    paper.dir = v.rtl ? 'rtl' : 'ltr';
    if (v.kind === 'table') {
      if (v.name) paper.append(make('p', 'dp-tab', v.name));
      const table = make('table');
      const cols = Math.max(0, ...(v.rows || []).map((r) => r.length));
      for (const r of v.rows || []) {
        const tr = make('tr');
        for (let i = 0; i < cols; i++) {
          const words = String(r[i] ?? '');
          tr.append(make('td', /^[-+(]?[^\p{L}\d]{0,2}\d[\d.,:/\s-]*[^\p{L}\d]{0,3}$/u.test(words) ? 'n' : '', words));
        }
        table.append(tr);
      }
      paper.append(table);
    } else {
      if (v.kind === 'slide' && v.title) paper.append(make('p', 'dp-h1', v.title));
      paper.append(...paras(v.paras));
    }
    if (v.more) paper.append(rest('Only part of the file is shown here.')); // (its end, or what is hidden in it: the same words as for pages)
    use(flowColumn(me, make('p', 'dp-hint', 'Preview, not the exact page'), paper));
  }

  // ─── Word and PowerPoint: pages made of what the server read in the file ───
  async function openOffice(me, use) {
    const { signal, dead, src, opts } = me;
    // Today's plain preview, whenever there is nothing better.
    const plain = () => { if (opts.onKind) opts.onKind(src.view ? 'view' : 'none'); return (src.view ? openView : openNone)(me, use); };
    let model;
    let tag;
    try {
      const r = await fetch(src.url, { cache: 'no-store', signal });
      if (!r.ok) throw problem('cant-reach');
      tag = r.headers.get('X-AllMyLife-Tag') || '';
      model = await r.json();
    } catch {
      throw problem('cant-reach');
    }
    if (dead()) return;
    if (model.problem === 'locked' || model.problem === 'old') throw problem(model.problem);
    // An old file (.doc, .ppt) has no plain preview to fall back on: what is wrong with it is said.
    if (src.old && ['damaged', 'empty', 'big'].includes(model.problem)) throw problem(model.problem === 'big' ? 'too-big' : model.problem);
    if (model.problem === 'empty') throw problem('empty'); // (the plain preview knows less of what the file hides)
    if (model.problem) return plain();

    const slides = model.kind === 'slides';
    const fault = (e) => console.warn('A part of this document can’t be shown:', e);
    const O = window.LLOfficePages.pages(model, { root: me.root, signal, links: !!opts.onLink, onFault: fault, picUrl: (part) => `${src.pictures}?v=${encodeURIComponent(tag)}&p=${encodeURIComponent(part)}` });
    const pages = [];
    let counting = true;
    let column = null;
    const need = Math.max(me.first(), Number.isInteger(me.start.from) ? me.start.from : 1); // the pages up to where it was left come first
    const cut = O.cut(() => pages.length);
    const begin = () => {
      column = pageColumn(me, {
        sizes: pages.map(({ w, h }) => ({ w, h })),
        word: slides ? 'Slide' : 'Page',
        hint: `Preview, not the exact ${slides ? 'slide' : 'page'}`,
        partial: !!model.more,
        counting: () => counting,
        async paint(i, n) {
          if (n.el.firstChild) return; // (another size: the styles see to it)
          const inner = make('div', 'of-in');
          inner.style.width = `${pages[i].w}px`;
          inner.style.height = `${pages[i].h}px`;
          n.el.append(inner);
          // Pictures are let go with their page, also those still on their way.
          n.free = () => { n.free = null; for (const img of n.el.querySelectorAll('img')) img.removeAttribute('src'); };
          try { pages[i].draw(inner, n.el, i); } catch (e) { fault(e); throw e; }
        },
      });
      use(column);
    };
    const pause = (ms) => new Promise((r) => setTimeout(r, ms));
    // A few milliseconds at a time; the first pages are on the screen while the rest is still being counted.
    let shown;
    const there = new Promise((r) => { shown = r; });
    (async () => {
      let news = [];
      let last = performance.now();
      while (!dead()) {
        // (Nothing has a size while the page area itself isn't on the screen.)
        if (!me.root.getClientRects().length) { await pause(200); continue; }
        const until = performance.now() + SLICE;
        do {
          let r;
          // What can't be laid out ends the pages there: those before it stay.
          try { r = cut.next(); } catch (e) { fault(e); model.more = 1; r = { done: true }; }
          if (!r.done && pages.length >= PAGES) { model.more = 1; cut.return(); r = { done: true }; }
          if (r.done) { counting = false; break; }
          pages.push(r.value);
          news.push({ w: r.value.w, h: r.value.h });
        } while (performance.now() < until);
        if (!pages.length && !counting) return shown(false);
        if (!column && pages.length && (!counting || pages.length >= need)) { begin(); news = []; shown(true); }
        if (column && (!counting || performance.now() - last > 250)) { column.grow(news, counting ? '' : model.more ? 'Only part of the file is shown here.' : ''); news = []; last = performance.now(); }
        if (!counting) { for (const el of column.drawn()) O.counted(el, pages.length); if (opts.onCount) opts.onCount(model.more ? 0 : pages.length); return; }
        await pause(0);
      }
      cut.return();
      shown(false);
    })().catch((e) => { fault(e); shown(!!column); });
    if (!(await there)) return dead() ? undefined : plain();
    const link = (e) => {
      const a = e.target.closest('.of-a');
      if (a && opts.onLink && (e.type === 'click' ? !String(getSelection()) : e.key === 'Enter')) opts.onLink(a.dataset.href);
    };
    me.scroll.addEventListener('click', link, { signal });
    me.scroll.addEventListener('keydown', link, { signal });
    await column.firstPage;
  }

  async function openNone(me, use) {
    const paper = make('div', 'dp-sheet none');
    const icon = make('div', 'dp-none-icon');
    icon.innerHTML = '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M12 5h16l9 9v29H12z"/><path d="M28 5v9h9"/></svg>';
    paper.append(icon, make('p', 'dp-none-name', me.src.name || 'Document'));
    if (me.src.words) paper.append(make('p', 'dp-none-kind', me.src.words));
    use(flowColumn(me, paper));
  }

  window.LLDocPages = { open };
})();
