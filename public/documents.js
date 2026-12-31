/*
 * The Documents side of the Personal Media Library (3.0.0; docs/plans/documents.md, docs/mockups/documents/direction-bc.png).
 * photos.js is the window itself: its header, sidebar, line, picks, keys and panels serve both sides. Here is what only
 * documents have: their rows in the list, the open document's pages (docpages.js) with its details beside them, and
 * "Around this time" under both. photos.js starts it once with LLDocs.init(host, kit); kit is what it shares.
 *
 *  - D.id is the open document, which is not a pick: the arrows and a click open one, a tick picks it. D.on says which
 *    file the pages are of, so a document edited in its own program opens again, at the same place.
 *  - Every wait (what is inside a file, its words when it can't be reached) carries D.turn: an answer that comes after
 *    another document was opened is dropped.
 *  - A name or a note being typed is a draft of its document from the first letter until the library has it: only drafts
 *    are ever saved (libChange, one Undo step each), one save at a time. One that couldn't be saved stays and says so.
 */
(function () {
  'use strict';

  const ico = (d) => `<svg viewBox="0 0 20 20" aria-hidden="true">${d}</svg>`;
  const ICON = {
    minus: ico('<path d="M5 10h10"/>'),
    plus: ico('<path d="M10 5v10M5 10h10"/>'),
    out: ico('<path d="M11.5 3.5h5v5M16.3 3.7 9.5 10.5M8 4.5H4.8a1 1 0 0 0-1 1v9.7a1 1 0 0 0 1 1h9.7a1 1 0 0 0 1-1V12"/>'),
    details: ico('<rect x="3" y="4" width="14" height="12" rx="1.6"/><path d="M12 4v12M13.9 7.2h1.2M13.9 9.6h1.2"/>'),
    back: ico('<path d="M8.5 5 3.8 10l4.7 5M4 10h12.5"/>'),
    pen: ico('<path d="m4 16 .8-3.2 8.6-8.6a1.2 1.2 0 0 1 1.7 0l.7.7a1.2 1.2 0 0 1 0 1.7l-8.6 8.6zM12 5.6 14.4 8"/>'),
    page: '<svg viewBox="0 0 48 60" aria-hidden="true"><path d="M4 2h28l12 12v44H4z"/><path d="M32 2v12h12"/></svg>',
  };
  // What each kind is called on a row.
  const KINDS = { pdf: 'PDF', docx: 'Word', doc: 'Word', odt: 'Word', rtf: 'Word', xlsx: 'Excel', xls: 'Excel', ods: 'Excel', pptx: 'PowerPoint', ppt: 'PowerPoint', odp: 'PowerPoint', txt: 'Text' };
  // Its kind, how long it is and a plain page to stand for it, of a library item or a record of docsOf (app.js): one way
  // to say it here, on the memory cards and in the forms.
  const kindOf = (it) => (it.kind === 'document' ? KINDS[it.format] || 'Document' : 'Scan');
  function pagesOf(it) {
    const k = kindOf(it);
    const n = (one, more) => `${Number(it.pages).toLocaleString()} ${it.pages === 1 ? one : more}`;
    return it.pages && (k === 'PDF' || k === 'Word') ? n('page', 'pages') : it.pages && k === 'PowerPoint' ? n('slide', 'slides') : '';
  }
  const plainOf = (it) => `<span class="pd-plain">${ICON.page}<i>${kindOf(it) === 'PowerPoint' ? 'Slides' : kindOf(it)}</i></span>`; // never a drawing of what may be on it
  const ROW = 64;
  const YEAR = 28;
  // Why its pages can't be shown, and what to do about it. again: worth another try.
  const SAYS = {
    missing: { h: 'Its file isn’t there any more', p: 'It was moved, renamed or deleted outside AllMyLife. Check library looks for files like that.', again: true, check: true },
    away: { h: 'Your Photos and Videos folder can’t be reached', p: 'Connect its drive, then try again. What you wrote about this document is still here.', again: true },
    busy: { h: 'Another program is using this file', p: 'Close it there, then try again.', again: true },
    unreachable: { h: 'This document can’t be reached just now', p: 'If this stays, close AllMyLife and open it again.', again: true },
    locked: { h: 'This document has a password', p: 'Its own program can ask you for it.', open: true },
    damaged: { h: 'This file is damaged', p: 'Its pages can’t be read. AllMyLife hasn’t changed it.', open: true },
    empty: { h: 'There’s nothing in this file', p: 'It has no pages and no words.', open: true },
    old: { h: 'This file is from before Word 97', p: 'AllMyLife can’t read files that old. Its own program may still open it.', open: true },
    'too-big': { h: 'This file is too big to show here', p: 'Its own program can open it.', open: true },
    'cant-show': { h: 'This computer can’t show this picture', p: 'Its file is safe. Another program may open it.', open: true },
  };

  function init(host, kit) {
    const { $, $$, esc, clamp, fmtInt, Store, Lib, docName, toast, fmtD, ageAt, evTitle, eventById, personAvatar, shortName, docsOf, docsPut, attachDocs, nowIso, commit, confirmBox, openEventForm, libChange, libLoad } = host;
    const { W, el, index, usable, put, what, many, undoIt, them, they } = kit;
    const D = { id: null, on: '', turn: 0, h: null, kind: '', page: 0, of: 0, i: 0, view: '', reading: false, peek: false, details: true, naming: false, whole: false, told: 0, want: null, says: '' };
    const places = new Map(); // where each was left, and its zoom, while the window is open
    const drafts = new Map(); // 'note <id>' or 'name <id>' -> what was typed and the library hasn't got yet (see "typed words")
    let pd = null;
    try {
      D.details = localStorage.getItem('allmylife.docDetails') !== 'off';
    } catch {
      /* no storage: shown */
    }
    const wide = matchMedia('(min-width: 1360px)'); // the details have a column of their own
    const both = matchMedia('(min-width: 780px)'); // the list and the pages side by side
    for (const m of [wide, both]) m.addEventListener('change', () => W.open && W.docs && refresh());

    const open1 = () => (D.id && index().byId.get(D.id)) || null;

    // ─── the list ───
    function blocks(mode) {
      const list = W.shown;
      const out = [];
      let y = 0;
      for (let i = 0; i < list.length; ) {
        let g;
        if (mode === 'time') g = kit.yearFrom(i);
        else {
          const label = kit.dayHead(list[i], mode);
          let to = i + 1;
          while (to < list.length && kit.dayHead(list[to], mode) === label) to++;
          g = { label, sub: '', to };
        }
        out.push({ k: 'year', key: `y${g.label}`, y, h: YEAR, label: g.label, sub: g.sub, from: i, to: g.to, first: !i });
        y += YEAR;
        for (; i < g.to; i++, y += ROW) out.push({ k: 'row', key: `r${list[i].id}`, y, h: ROW, ph: ROW, from: i, to: i + 1 });
      }
      return out;
    }
    function row(e) {
      const facts = [kindOf(e.it), pagesOf(e.it)].filter(Boolean);
      const src = e.it.thumb || (e.it.kind !== 'document' && e.it.shows !== 0) ? kit.thumbOf(e) : '';
      return `<div class="pd-row" role="option" id="pw-${esc(e.id)}" data-pho="${esc(e.id)}" aria-selected="false" aria-label="${esc([e.name, ...facts, kit.whenOf(e)].join(', '))}" title="${esc(e.name)}" draggable="true"><span class="pd-thumb">${src ? `<img src="${esc(src)}?v=${encodeURIComponent(e.it.edited_at || '')}" alt="" decoding="async" draggable="false">` : plainOf(e.it)}<span class="pw-tick" data-tick>${kit.ICON.tick}</span></span><span class="pd-words"><b dir="auto">${esc(e.name)}</b><small>${esc(facts.join(' · '))}</small></span></div>`;
    }
    function noThumb(img) {
      const e = index().byId.get(img.closest('.pd-row').dataset.pho);
      if (e) img.outerHTML = plainOf(e.it);
    }
    function markRow(t) {
      const on = t.dataset.pho === D.id;
      t.classList.toggle('open', on);
      if (on) t.setAttribute('aria-current', 'true');
      else t.removeAttribute('aria-current');
    }
    // Nothing in the list: why, and what to do.
    function none(I, box) {
      const imp = kit.canImport() ? '<button type="button" class="btn primary" data-pw-import>Import documents</button>' : '';
      if (!I.n.all && W.view !== 'deleted' && !W.view.startsWith('album:')) {
        if (I.n.deleted) return box('No documents here now', `${what(I.dead)} ${I.n.deleted === 1 ? 'is' : 'are'} in Recently deleted. You can restore ${them(I.n.deleted)} from there.`, '<button type="button" class="btn primary" data-pw-view="deleted">Show Recently deleted</button>');
        return box('No documents yet', 'Contracts, letters, certificates, plans: bring in the papers of your life, and AllMyLife puts them in its order. It copies them; your originals stay as they are.', `${imp}<p class="pw-hint">Is it a photo of a paper? On the Photos side, select it and choose More, then Move to Documents.</p>`);
      }
      const t = {
        recent: ['Nothing added in the last 30 days', 'Documents you add show here first.'],
        mem: ['No documents in memories yet', 'Open one and choose Add to a memory.'],
        nomem: ['Every document is in a memory', 'Documents that no memory uses show here.'],
        nofolder: ['Every document is in a folder', 'Documents that are in no folder show here.'],
        nodate: ['Every document has a date', 'Documents with no date show here, so you can set one.'],
        people: ['No one is tagged yet', 'Open a document, or select some, and choose People and tags.'],
        deleted: ['Recently deleted is empty', 'Documents you delete wait here until you empty it.'],
      }[W.view] || kit.nobody() || ['Nothing here', ''];
      return box(t[0], t[1]);
    }

    // ─── the part beside the list ───
    function build() {
      pd = document.createElement('section');
      pd.className = 'pd';
      pd.hidden = true;
      pd.setAttribute('aria-label', 'The open document');
      pd.innerHTML = `<div class="pd-view">
          <div class="pd-tools" role="toolbar" aria-label="Pages">
            <button type="button" class="btn icon ghost pd-back" data-pd="back" aria-label="Back to the list" title="Back to the list">${ICON.back}</button>
            <span class="pd-page" data-pd-page hidden></span>
            <span class="pd-zoom" data-pd-zoom hidden><button type="button" class="btn icon" data-pd="out" aria-label="Zoom out" title="Zoom out">${ICON.minus}</button><button type="button" class="btn pd-fit" data-pd="fit" title="Fit the page to the width"></button><button type="button" class="btn icon" data-pd="in" aria-label="Zoom in" title="Zoom in">${ICON.plus}</button></span>
            <span class="sp"></span>
            <button type="button" class="btn ghost pd-own" data-pd="own">${ICON.out}<span></span></button>
            <button type="button" class="btn icon ghost" data-pd="details" aria-controls="pdDetails">${ICON.details}</button>
          </div>
          <div class="pd-box" data-pd-box></div>
          <div class="pd-msg" data-pd-msg role="status" hidden></div>
        </div>
        <aside class="pd-details" id="pdDetails" aria-label="Details">
          <div data-d-name></div><div data-d-top></div>
          <div class="pd-f" data-d-notes><h4><label for="pdNote">Your note</label></h4><textarea id="pdNote" rows="2" maxlength="5000" dir="auto" placeholder="What is it, and why did you keep it?"></textarea><p class="pd-hint" data-d-unsaved role="alert" hidden>${unsaved('note')}</p></div>
          <div data-d-end></div>
        </aside>
        <section class="pd-around" aria-labelledby="pdAround"><div class="pd-ar-head" data-ar-head></div><div data-ar></div></section>`;
      $('.pw-body', el).append(pd);
      const own = $('.pd-own', pd);
      const label = desk() ? 'Open in its own program' : 'Save a copy';
      $('span', own).textContent = label;
      own.title = desk() ? `${label}. AllMyLife uses your edited version from then on` : label;
      wire();
      sizes.observe(pd);
    }
    const desk = () => (window.allmylifeDesktop && window.allmylifeDesktop.openDocument ? window.allmylifeDesktop : null);
    function show() {
      if (!pd || !pd.isConnected) build();
    }
    // The other side shows, or the window closes.
    function hide() {
      el.classList.remove('pd-none', 'pd-reading');
      if (!pd || !pd.isConnected) return;
      flush();
      leave();
      D.want = null;
      panelHome(false);
      pd.hidden = true;
    }
    function close() {
      flush();
      leave();
      sizes.disconnect();
      places.clear();
      Object.assign(D, { id: null, i: 0, reading: false, peek: false, naming: false, want: null });
      pd = null;
    }
    // Another library takes the place of the one these were about (a backup restored, here or in another window): what is
    // open, where each was left and every draft go. A box being typed in goes too, so no more letters make a new draft.
    // (One on its way to the library asks once more whether it is still a draft: sending.)
    function forget() {
      drafts.clear();
      clearTimeout(soon);
      clearTimeout(paused);
      if (pd && pd.isConnected) {
        const had = pd.contains(document.activeElement);
        leave();
        const box = noteBox();
        Object.assign(box, { value: '', readOnly: true });
        box.dataset.of = '';
        put($('[data-d-name]', pd), '');
        if (had) kit.list().focus({ preventScroll: true });
      }
      places.clear();
      Object.assign(D, { id: null, i: 0, reading: false, peek: false, naming: false, whole: false, want: null });
    }
    // The panel of the picks or the open document (Tags, Set date) stands where the details are, so nothing moves.
    function panelHome(here) {
      const side = $('[data-pw-side]', el);
      const to = here ? pd : $('.pw-body', el);
      if (side && side.parentNode !== to) to.append(side);
    }

    // After every change, and whenever the list is another one: which document is open, and what is said about it.
    function refresh() {
      if (!pd || !pd.isConnected) return;
      const list = W.shown;
      const byId = index().byId;
      const e = open1();
      const view = `${W.view} ${W.newest}`;
      if (D.view !== view) (D.view = view), (D.i = 0);
      let id = e && !!e.it.deleted_at === (W.view === 'deleted') ? D.id : null;
      const at = id ? list.findIndex((x) => x.id === id) : -1;
      if (at >= 0) D.i = at;
      else if (!W.q) id = null; // (while searching, what is being read stays)
      // Gone from this list: the one that took its place, when there is room for both.
      if (!id && list.length && (both.matches || D.reading)) id = list[Math.min(D.i, list.length - 1)].id;
      const empty = !list.length;
      el.classList.toggle('pd-none', empty);
      pd.hidden = empty;
      panelHome(!empty);
      if (!id) D.reading = false;
      el.classList.toggle('pd-reading', D.reading && !empty);
      if (empty || !id) {
        if (W.solo) kit.closeSide(); // (a panel about the one that left goes with it)
        leave();
        if (!id) D.id = null;
        return;
      }
      if (!W.at && list.some((x) => x.id === id)) W.at = id;
      turnTo(byId.get(id));
    }
    const fileKey = (e) => [e.id, e.it.edited_at || '', e.it.file].join(' ');
    // Opens it, or says again what is known of the one that is open.
    function turnTo(e) {
      if (D.id !== e.id) {
        saveWords();
        leave();
        Object.assign(D, { id: e.id, naming: false, whole: false, want: null });
        if (W.solo && W.side) kit.openPanel(W.side, e.id, false); // the panel goes with it
        $('.pd-details', pd).scrollTop = 0;
      } else if (W.solo && W.solo !== e.id) W.solo = e.id;
      if (D.on !== fileKey(e)) start(e);
      kit.mark();
      details(e);
      around(e);
    }
    // go: the keyboard goes to its pages too.
    function open(id, go = false) {
      clearTimeout(soon);
      const e = index().byId.get(id);
      if (!e || !pd) return;
      W.at = id;
      D.reading = true;
      const i = W.shown.findIndex((x) => x.id === id);
      if (i >= 0) D.i = i;
      el.classList.add('pd-reading');
      turnTo(e);
      if (i >= 0 && both.matches) kit.reach(id);
      if (go || !both.matches) focusPages();
    }
    // The keyboard goes to the pages, or to what can be done when they can't be shown. While they load it waits where it
    // is (D.want), and goes on once they are there (tools), unless it was taken elsewhere meanwhile.
    function focusPages() {
      const to = $('.pd-msg:not([hidden]) button', pd) || (D.says ? null : $('.dp-scroll:not([hidden])', pd));
      if (to) to.focus({ preventScroll: true });
      else if (!both.matches) $('[data-pd="back"]', pd).focus({ preventScroll: true });
      D.want = to ? null : document.activeElement;
    }
    function focusWaiting() {
      if (!D.want) return;
      if (document.activeElement === D.want && W.at === D.id) focusPages();
      else D.want = null;
    }
    // The arrows walk the list; the one they rest on opens.
    let soon = 0;
    function follow(id) {
      clearTimeout(soon);
      if (!both.matches) return;
      soon = setTimeout(() => W.open && W.docs && W.at === id && D.id !== id && open(id), 140);
    }

    // ─── its pages ───
    function keepPlace() {
      // (The plain preview of a Word or PowerPoint file has no pages: where its pages were left is still right.)
      if (D.h && D.id && !(D.paged && D.kind !== 'office' && places.has(D.id))) places.set(D.id, D.h.place());
    }
    function leave() {
      D.turn++;
      D.on = '';
      if (D.asking) D.asking.abort(); // nobody waits for what is inside it any more
      if (!D.h) return;
      keepPlace();
      D.h.close();
      D.h = null;
    }
    async function start(e, again = false) {
      leave();
      const turn = D.turn;
      const mine = () => turn === D.turn && W.open && !!pd;
      const { it, id } = e;
      const { signal } = (D.asking = new AbortController());
      const url = `${kit.fileUrl(it.file)}?v=${encodeURIComponent(it.edited_at || '')}`;
      Object.assign(D, { on: fileKey(e), kind: '', page: 0, of: 0, told: 0 });
      $('[data-pd-box]', pd).replaceChildren();
      say('');
      let src;
      let fileSays = 0; // how many pages a file says it has
      if (it.kind !== 'document') {
        if (it.shows === 0) return say('cant-show'), tools();
        src = { kind: 'picture', url, name: e.name };
      } else if (it.format === 'pdf') src = { kind: 'pdf', url, name: e.name };
      else {
        const late = setTimeout(() => mine() && say('loading'), 200);
        const got = await inside(id, signal);
        clearTimeout(late);
        if (!mine()) return;
        say('');
        if (got.why || got.locked || got.damaged) return say(got.why || (got.locked ? 'locked' : 'damaged')), tools();
        src = got.type === 'text' ? { kind: 'text', text: got.text, name: e.name, more: got.more }
          : ['docx', 'pptx', 'doc', 'ppt'].includes(it.format) ? { kind: 'office', old: !/x$/.test(it.format), url: `api/library/doc/${encodeURIComponent(id)}/view`, pictures: `api/library/doc/${encodeURIComponent(id)}/picture`, view: got.view, name: e.name, words: `${kindOf(e.it)} document. AllMyLife can’t show what is in it.` }
          : got.type === 'view' ? { kind: 'view', view: got.view, name: e.name }
          : { kind: 'none', name: e.name, words: `${kindOf(e.it)} document. AllMyLife can’t show what is in it.` };
        // Of a Word or PowerPoint file the pages shown here are counted, so that the list says the same.
        fileSays = got.pages || 0;
        if (src.kind !== 'office') pagesSeen(e, fileSays, it.edited_at || null);
      }
      D.kind = src.kind;
      D.paged = src.kind === 'office';
      D.h = window.LLDocPages.open($('[data-pd-box]', pd), src, {
        place: places.get(id),
        onPage: (n, of) => {
          if (!mine()) return;
          Object.assign(D, { page: n, of });
          if (src.kind === 'pdf') pagesSeen(e, of, it.edited_at || null);
          tools();
        },
        // Word and PowerPoint: all pages are there (0: not all of them can be shown), or only the plain preview.
        onCount: (n) => mine() && pagesSeen(e, n || fileSays, it.edited_at || null),
        onKind: (kind) => {
          if (!mine()) return;
          D.kind = kind;
          pagesSeen(e, fileSays, it.edited_at || null);
          tools();
        },
        onState: async (s) => {
          if (!mine()) return;
          if (s === 'ready') tools();
          if (s === 'ready' || s === 'loading') return;
          // A file that isn't there and a drive that is away need different words: the server knows which.
          if (s === 'cant-reach') {
            const { why } = await inside(id, signal);
            if (!mine()) return;
            // There after all: the files' own route look at the drive every 5 s, so one that is just back can be a moment late. Once more.
            if (!why && !again) return say('loading'), setTimeout(() => mine() && start(e, true), 5200);
            s = why || 'unreachable';
          }
          say(s);
          tools();
        },
        onLink: askLink,
      });
      tools();
    }
    // What a document shows inside, or { why } it can't.
    async function inside(id, signal) {
      try {
        const r = await fetch(`api/library/doc/${encodeURIComponent(id)}/look`, { cache: 'no-store', signal });
        const d = await r.json();
        return r.ok ? d : { why: SAYS[d.why] ? d.why : 'unreachable' };
      } catch {
        return { why: 'unreachable' };
      }
    }
    // Back in this window: the open one's file may have been moved or deleted meanwhile. No answer is no matter.
    async function stillThere() {
      const e = W.open && W.docs && open1();
      if (!e || D.says) return;
      const { turn } = D;
      const r = await fetch(kit.fileUrl(e.it.file), { method: 'HEAD', cache: 'no-store' }).catch(() => null);
      if (!r || r.ok) return;
      const { why } = await inside(e.id);
      if (turn === D.turn && pd && (why === 'missing' || why === 'away')) (say(why), tools());
    }
    window.addEventListener('focus', stillThere);
    // The library keeps the number of pages, for the row. Told once each time it is opened, until the library has it; not an Undo step.
    async function pagesSeen(e, n, edited) {
      const now = index().byId.get(e.id);
      if (!n || !now || now.it.pages === n || !usable() || D.told === n) return;
      D.told = n;
      try {
        const r = await fetch(`api/library/doc/${encodeURIComponent(e.id)}/pages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pages: n, edited_at: edited }) });
        if (!r.ok) return;
        await libLoad(false);
        window.LLPhotos.refresh();
      } catch {
        /* the next time it is opened */
      }
    }
    // In place of the pages: why they can't be shown, with the way out. '': nothing to say.
    function say(s) {
      D.says = s;
      const node = $('[data-pd-msg]', pd);
      const t = SAYS[s];
      node.hidden = !s;
      if (s === 'loading') return put(node, '<p>Opening…</p>');
      put(node, t ? `<h3>${t.h}</h3><p>${t.p}</p><div class="pw-two">${t.check ? '<button type="button" class="btn primary" data-pw-check data-k="check">Check library</button>' : ''}${t.again ? `<button type="button" class="btn${t.check ? '' : ' primary'}" data-pd="again" data-k="again">Try again</button>` : ''}${t.open ? `<button type="button" class="btn primary" data-pd="own" data-k="own">${ICON.out}${desk() ? 'Open in its own program' : 'Save a copy'}</button>` : ''}</div>` : '');
    }
    function tools() {
      if (!pd) return;
      const bad = !!SAYS[D.says];
      const page = $('[data-pd-page]', pd);
      page.hidden = bad || (!!D.kind && D.kind !== 'pdf' && D.kind !== 'office');
      page.style.visibility = D.of ? '' : 'hidden'; // (what is behind it doesn't jump while the next one opens)
      const inp = $('input', page);
      const word = open1() && kindOf(open1().it) === 'PowerPoint' ? 'Slide' : 'Page';
      if (!D.of || page.hidden) {
        /* nothing to say yet */
      } else if (inp && D.of > 1 && +inp.dataset.of === D.of && page.textContent.startsWith(word)) {
        if (inp !== document.activeElement) inp.value = D.page;
      } else page.innerHTML = D.of === 1 ? `1 ${word.toLowerCase()}` : `<label for="pdPage">${word}</label> <input id="pdPage" type="text" inputmode="numeric" autocomplete="off" maxlength="6" data-of="${D.of}" value="${D.page}" style="width:${String(D.of).length + 2.2}ch" aria-label="${word}, of ${fmtInt(D.of)}"> of ${fmtInt(D.of)}`;
      $('[data-pd-zoom]', pd).hidden = bad || D.kind === 'none';
      if (D.h) $('.pd-fit', pd).textContent = D.h.zoomText();
      $('.pd-tools .pd-own', pd).hidden = bad;
      const shown = detailsShown();
      const b = $('.pd-tools [data-pd="details"]', pd);
      b.setAttribute('aria-expanded', String(shown));
      b.setAttribute('aria-label', 'Details');
      b.title = shown ? 'Hide the details' : 'Show the details';
      b.classList.toggle('on', shown);
      pd.classList.toggle('with-details', shown);
      nameFits();
      focusWaiting();
    }
    const detailsShown = () => (wide.matches ? D.details : D.peek);
    function toggleDetails() {
      if (W.side) return kit.closeSide(); // (a panel stands in their place: they are back)
      if (wide.matches) {
        D.details = !D.details;
        try {
          localStorage.setItem('allmylife.docDetails', D.details ? 'on' : 'off');
        } catch {
          /* no storage: shown again next time */
        }
      } else D.peek = !D.peek;
      saveWords();
      tools();
    }
    async function openOwn() {
      const e = open1();
      if (!e) return;
      if (!desk()) return kit.saveCopies([e]);
      let r;
      try {
        r = await desk().openDocument(e.id);
      } catch {
        r = null;
      }
      if (!r || !r.ok) toast((r && r.error) || 'It couldn’t be opened. Try again.');
    }
    // A link of a document goes anywhere: the whole address first, and only then the browser.
    async function askLink(url) {
      // What is shown is what is opened: the address as the browser reads it, with nothing in it that turns letters around.
      let to = '';
      try { to = new URL(url).href; } catch { /* not an address */ }
      if (/^mailto:/i.test(to)) to = to.split('?')[0]; // (only who it is for: AllMyLife passes on no words written by a file)
      if (!/^https?:\/\//i.test(to) && !/^mailto:[^\s/?#]+@[^\s/?#]+$/i.test(to)) return toast('This link goes to something AllMyLife doesn’t open.');
      if (await confirmBox(/^mailto:/i.test(to) ? 'Write to this address in your mail program?' : 'Open this link in your browser?', to, 'Open link', false)) window.open(to, '_blank', 'noopener');
    }

    // ─── details ───
    // One part of the details: its label, what to do about it at the right, and what it says.
    const part = (label, act, body) => `<div class="pd-f"><h4><span>${label}</span>${act}</h4>${body}</div>`;
    const doIt = (k, words, name = '') => (usable() && W.view !== 'deleted' ? `<button type="button" class="link-btn" data-d="${k}" data-k="d:${k}"${name ? ` aria-label="${name}"` : ''}>${words}</button>` : '');
    function ageWords(e) {
      const a = ageAt(e.t);
      return a == null || a < 0 ? '' : e.ym && e.ym.length === 4 ? `age ${a}–${a + 1}` : `age ${a}`;
    }
    function dateWords(e) {
      if (!e.own && !e.part) return ['No date', e.ev && e.ev.start ? `In the list it goes by “${shortName(evTitle(e.ev))}”, ${fmtD(String(e.ev.start).slice(0, 10))}.` : ''];
      const { it } = e;
      const hint = it.taken_from === 'document' ? 'The day this file was made. The paper itself may say another.'
        : it.taken_from === 'name' ? 'From the file’s name.'
        : it.taken_from === 'you' ? ''
        : it.kind !== 'document' ? 'The day it was scanned or photographed.'
        : it.taken_sure === 0 ? 'From the file, so it may be wrong.' : '';
      return [[kit.whenOf(e), ageWords(e)].filter(Boolean).join(' · '), hint];
    }
    // Who is in its memories without being tagged on the document itself: said apart, and never taken over.
    function others(e) {
      const ppl = kit.memPeople(e);
      if (!ppl.length) return '';
      return `<p class="pd-hint">In the ${e.evs.length === 1 ? 'memory' : 'memories'}: ${ppl.slice(0, 5).map((p) => `<bdi>${esc(p.name)}</bdi>`).join(', ')}${ppl.length > 5 ? ` and ${fmtInt(ppl.length - 5)} more` : ''}</p>`;
    }
    function details(e) {
      const tree = index().tree;
      const { it } = e;
      const typed = drafts.get(`name ${e.id}`);
      if (!D.naming) {
        put($('[data-d-name]', pd), `<div class="pd-name"><h3 dir="auto" id="pdName">${esc(typed ? typed.text : e.name)}</h3>${usable() && W.view !== 'deleted' ? `<button type="button" class="btn icon ghost" data-d="name" data-k="d:name" aria-label="Rename" title="Rename">${ICON.pen}</button>` : ''}</div><button type="button" class="link-btn" data-d="whole" data-k="d:whole" aria-controls="pdName"></button>${typed && typed.failed ? `<p class="pd-hint" role="alert">${unsaved('saveName')}</p>` : ''}`);
        nameFits();
      }
      const [date, hint] = dateWords(e);
      const dated = e.own || !!e.part;
      const folders = [...it.albums.keys()].map((id) => tree.by.get(id)).filter(Boolean);
      const tags = [...it.tags].sort((a, b) => a.localeCompare(b));
      put($('[data-d-top]', pd), part('Date', doIt('date', dated ? 'Change' : 'Set a date', dated ? 'Change the date' : ''), `<p>${esc(date)}</p>${hint ? `<p class="pd-hint">${esc(hint)}</p>` : ''}`)
        + (W.view === 'deleted' && !e.evs.length ? '' : part(e.evs.length > 1 ? 'Memories' : 'Memory', '', e.evs.length ? `<ul class="pd-evs">${e.evs.map((ev) => `<li><button type="button" class="link-btn" data-d-ev="${esc(ev.id)}" data-k="ev:${esc(ev.id)}" title="Show it on the timeline"><span dir="auto">${esc(evTitle(ev))}</span></button></li>`).join('')}</ul>` : '<p class="pd-no">Not in a memory yet</p>')) // (a memory that held a deleted one keeps its place: nothing is said of it here)
        + part(folders.length > 1 ? 'Folders' : 'Folder', doIt('addalb', folders.length ? 'Add' : 'Add to a folder', folders.length ? 'Add to another folder' : ''), folders.length ? `<ul class="pd-evs">${folders.map((x) => `<li><button type="button" class="link-btn" data-pw-view="album:${esc(x.id)}" data-k="f:${esc(x.id)}" title="${esc(kit.albumPath(x).join(' › '))}"><span dir="auto">${esc(x.name)}</span></button></li>`).join('')}</ul>` : '<p class="pd-no">Not in any folder</p>')
        + part('People', doIt('people', e.who.length ? 'Edit' : 'Add people', e.who.length ? 'Edit the people' : ''), (e.who.length ? `<p class="pw-chips">${e.who.map((p) => `<button type="button" class="pd-tag pd-who" data-pw-view="person:${esc(p.id)}" data-k="p:${esc(p.id)}" title="Every document with ${esc(p.name)}">${personAvatar(p, 'pw-av')}<span dir="auto">${esc(p.name)}</span></button>`).join('')}</p>` : '<p class="pd-no">No one tagged</p>') + others(e))
        + part('Place', doIt('place', e.place ? 'Change' : 'Set a place', e.place ? 'Change the place' : ''), e.place ? `<p dir="auto">${esc(kit.placeWords(e) || 'A spot on the map')}</p>${it.place_from === 'you' ? '' : '<p class="pd-hint">Where it was scanned or photographed.</p>'}` : '<p class="pd-no">No place</p>')
        + part('Tags', doIt('tags', tags.length ? 'Edit' : 'Add tags', tags.length ? 'Edit the tags' : ''), tags.length ? `<p class="pw-chips">${tags.map((t) => `<span class="pd-tag" dir="auto">#${esc(t)}</span>`).join('')}</p>` : '<p class="pd-no">No tags</p>'));
      put($('[data-d-end]', pd), !usable() ? '' : W.view === 'deleted' ? '<button type="button" class="btn" data-d="restore" data-k="d:restore">Restore</button>' : `<button type="button" class="btn" data-d="addmem" data-k="d:addmem">${kit.ICON.mem}${e.evs.length ? 'Add to another memory' : 'Add to a memory'}</button>`);
      noteSays(e);
    }
    function rename() {
      const e = open1();
      const node = $('[data-d-name]', pd);
      if (!e || D.naming) return;
      D.naming = true;
      node.pwHtml = null;
      node.innerHTML = `<textarea class="pd-rename" rows="1" maxlength="255" dir="auto" aria-label="New name for ${esc(e.name)}"></textarea>`;
      const box = $('textarea', node);
      box.value = (drafts.get(`name ${e.id}`) || { text: e.name }).text;
      grow(box);
      let done = false;
      const end = async (save) => {
        if (done) return;
        done = true;
        if (!save) drafts.delete(`name ${e.id}`);
        const saved = saveWord('name', e.id);
        const here = () => pd && D.id === e.id && open1();
        if (here()) (D.naming = false), details(open1());
        const b = !save && here() && $('[data-d="name"]', pd);
        if (b) b.focus({ preventScroll: true });
        await saved;
      };
      box.addEventListener('keydown', (k) => {
        if (k.key !== 'Enter' && k.key !== 'Escape') return;
        k.preventDefault();
        k.stopPropagation();
        end(k.key === 'Enter');
      });
      box.addEventListener('input', () => (grow(box), typeWord('name', e.id, box.value)));
      box.addEventListener('blur', () => end(true));
      box.focus();
      box.select();
    }
    function grow(box) {
      box.style.height = 'auto';
      box.style.height = `${box.scrollHeight + 2}px`;
    }
    // A name longer than three lines is cut there, with a button for all of it. (Asked again when the details come back or change their width.)
    function nameFits() {
      const h = $('#pdName', pd);
      const b = $('[data-d="whole"]', pd);
      if (!h || !h.clientHeight) return;
      h.classList.remove('whole');
      b.hidden = h.scrollHeight <= h.clientHeight + 1;
      h.classList.toggle('whole', D.whole && !b.hidden);
      b.textContent = D.whole ? 'Show less' : 'Show the whole name';
      b.setAttribute('aria-expanded', String(D.whole));
    }
    const noteBox = () => pd && $('#pdNote', pd);
    // The box shows what was typed, else the library's note (so an Undo shows in it).
    function noteSays(e) {
      const box = noteBox();
      const draft = drafts.get(`note ${e.id}`);
      box.readOnly = !usable() || W.view === 'deleted';
      const text = draft ? draft.text : e.it.note || '';
      if (box.dataset.of !== e.id || (box.value !== text && box.value.trim() !== text)) box.value = text; // (a space just typed at the end stays)
      box.dataset.of = e.id;
      $('[data-d-notes]', pd).hidden = box.readOnly && !box.value;
      $('[data-d-unsaved]', pd).hidden = !(draft && draft.failed);
      if (box !== document.activeElement) grow(box);
    }

    // ─── typed words: a note, a name ───
    /*
     * From the first letter typed they are a draft { field, id, text, n, failed, saving }; n counts the edits. A draft
     * goes when the library has its last edit. Saved when the box is left, after a pause, when another document opens, and
     * by flush() before the window or AllMyLife closes. Nothing typed: nothing to save, whatever a box shows.
     */
    let paused = 0;
    const unsaved = (k) => `Not saved yet. <button type="button" class="link-btn" data-d="${k}" data-k="d:${k}">Try again</button>`;
    const CLEAN = { note: (t) => t.trim(), name: (t) => t.replace(/\s+/g, ' ').trim() };
    function typeWord(field, id, text) {
      const k = `${field} ${id}`;
      const d = drafts.get(k) || { field, id, n: 0, failed: false, saving: null };
      drafts.set(k, Object.assign(d, { text, n: d.n + 1 }));
    }
    // → true once the library has it (or there is nothing to save).
    function saveWord(field, id) {
      const k = `${field} ${id}`;
      const d = drafts.get(k);
      if (!d) return Promise.resolve(true);
      return (d.saving = d.saving || sending(d).then((ok) => {
        d.saving = null;
        d.failed = !ok;
        if (ok && drafts.get(k) === d) drafts.delete(k);
        if (pd && D.id === id && open1()) details(open1());
        return ok;
      }));
    }
    // Typed on meanwhile: that is saved next.
    async function sending(d) {
      const { field, id } = d;
      for (;;) {
        const it = Lib.items.get(id);
        if (drafts.get(`${field} ${id}`) !== d || (Lib.loaded && (!it || it.absent || it.state === 'gone'))) return true; // given up (Esc), or deleted for good
        const { n } = d;
        const text = CLEAN[field](d.text);
        const was = it && (field === 'name' ? docName(it) : it.note || '');
        if (text !== was && (text || field === 'note')) {
          const label = `“${shortName(it ? docName(it) : 'a document')}”`;
          const still = () => drafts.get(`${field} ${id}`) === d;
          const ok = field === 'name' ? await libChange(`Rename ${label}`, [['set', id, 'name', text]], { still }) : await libChange(`Change the note of ${label}`, [['set', id, 'note', text || null]], { group: `docnote:${id}`, still });
          if (!ok) return false;
          if (field === 'name') toast(`Renamed to “${shortName(text)}”`, undoIt);
        }
        if (d.n === n) return true;
      }
    }
    // Those of the open document.
    function saveWords() {
      clearTimeout(paused);
      return Promise.all([saveWord('note', D.id), saveWord('name', D.id)]);
    }
    // All there are: true when none is left.
    async function flush() {
      clearTimeout(paused);
      return (await Promise.all([...drafts.values()].map((d) => saveWord(d.field, d.id)))).every(Boolean);
    }

    // ─── around this time ───
    function around(e) {
      const head = $('[data-ar-head]', pd);
      const box = $('[data-ar]', pd);
      const width = Math.floor(box.clientWidth);
      if (!width) return;
      const high = el.clientHeight;
      const r = host.aroundTime(e.t, width, { ids: e.evs.map((ev) => ev.id), part: e.ym, rows: high < 700 ? 1 : high < 900 ? 2 : 3 });
      put(head, `<h3 id="pdAround">Around this time</h3>${r && r.more ? `<small>and ${many(r.more, 'more memory', 'more memories')} of these years</small>` : ''}`);
      if (!r) return put(box, `<p class="pd-undated">Set a date to see what was going on then.${doIt('date', 'Set a date')}</p>`);
      put(box, `<div class="pd-ar">${r.svg}</div>`);
    }

    // ─── what can be done with the picked ones ───
    function actions(sel, can, a) {
      const scans = sel.filter((e) => e.it.kind === 'photo').length;
      return [
        { k: 'newmem', label: 'Make a memory', icon: 'memory', on: can, tip: 'A new memory with these in it' },
        { k: 'addmem', label: 'Add to a memory…', icon: 'mem', on: can, tip: 'They stay in the memories they’re in' },
        { k: 'addalb', label: 'Add to folder…', on: can, in: 'albums' },
        { k: 'movealb', label: 'Move to folder…', on: can, in: 'albums' },
        { k: 'newalb', label: 'New folder…', on: can, in: 'albums' },
        ...(a ? [{ k: 'outalb', label: `Remove from “${shortName(a.name)}”`, on: can, in: 'albums' }] : []),
        ...kit.details(can),
        { k: 'tophotos', label: 'Move to Photos', on: can && scans > 0, why: scans ? '' : 'only pictures can', in: 'more' },
        { k: 'copies', label: Store.mode === 'server' ? 'Save copies…' : 'Save copies', on: true, in: 'more' },
        { k: 'outmem', label: 'Take out of their memories…', on: can && sel.some((e) => e.evs.length), in: 'more', danger: true },
        { k: 'delete', label: 'Delete…', on: can, in: 'more', danger: true, last: true },
      ];
    }
    // true: done here; what both sides have is done in photos.js.
    function act(k, sel) {
      const job = { newmem: newMemory, addmem: addToMemory, outmem: takeOut, tophotos: (s) => kit.changeSides(s, false) }[k];
      if (job) job(sel);
      return !!job;
    }
    const names = (sel) => (sel.length === 1 ? `“${shortName(sel[0].name)}”` : what(sel));
    function newMemory(sel) {
      openEventForm(null, { ...kit.datesOf(sel), docs: sel.map((e) => e.id) }, null);
      kit.clearSel(); // done with them: the form has them now
    }
    function addToMemory(sel) {
      const ids = sel.map((e) => e.id);
      const { alone } = W; // (the open one: the picks stay)
      kit.pickMemory({
        title: `Add ${names(sel)} to a memory`, none: 'No memories can take documents yet.',
        can: (ev) => kit.canTake(ev) && !ids.every((id) => (ev.docs || []).includes(id)),
        pick: (ev) => {
          const n = attachDocs(ev.id, ids);
          if (!n) return toast(`“${shortName(evTitle(ev))}” already has ${them(sel.length)}.`);
          if (!alone) kit.clearSel();
          toast(`Added ${sel.length === 1 ? names(sel) : many(n, 'document', 'documents')} to “${shortName(evTitle(ev))}”`, undoIt);
        },
      });
    }
    // Out of every memory they are in, as one Undo step. They stay in Documents.
    async function takeOut(sel) {
      sel = sel.filter((e) => e.evs.length);
      const ids = new Set(sel.map((e) => e.id));
      const evs = [...new Set(sel.flatMap((e) => e.evs))];
      const where = evs.length === 1 ? `“${shortName(evTitle(evs[0]))}”` : many(evs.length, 'memory', 'memories');
      if (!(await confirmBox(`Take ${what(sel)} out of ${where}?`, `${kit.unseen(sel)}${they(sel.length, 'stays', 'stay')} in Documents.`, 'Take out'))) return;
      let n = 0;
      for (const { id } of evs) {
        const ev = eventById(id);
        const had = ev ? docsOf(ev).map((d) => d.id) : [];
        const left = had.filter((x) => !ids.has(x));
        if (left.length === had.length) continue;
        docsPut(ev, left);
        ev.updatedAt = nowIso();
        n++;
      }
      if (!n) return;
      kit.clearSel();
      commit(`Take ${what(sel)} out of ${where}`);
      toast(`Took ${what(sel)} out of ${where}`, undoIt);
    }

    // ─── the pointer and the keyboard ───
    const DO = {
      back: () => ((D.reading = false), el.classList.remove('pd-reading'), saveWords(), kit.list().focus({ preventScroll: true })),
      in: () => zoom('zoomIn'), out: () => zoom('zoomOut'), fit: () => zoom('fitWidth'),
      own: openOwn,
      details: toggleDetails,
      again: () => open1() && start(open1()),
    };
    function zoom(how) {
      if (D.h) (D.h[how](), tools());
    }
    // What the details offer, about the open document, whatever is picked.
    function doOne(k) {
      const e = open1();
      if (!e) return;
      if (k === 'name') return rename();
      if (k === 'whole') return (D.whole = !D.whole), nameFits();
      if (k === 'note' || k === 'saveName') return saveWords();
      if (k === 'people') return (D.from = k), kit.openPanel('tags', e.id);
      if (k === 'tags' || k === 'date' || k === 'place') return (D.from = k), kit.openPanel(k, e.id);
      kit.one(e.id, k);
    }
    function wire() {
      pd.addEventListener('click', (x) => {
        const b = x.target.closest('[data-pd], [data-d], [data-d-ev], [data-around-ev]');
        if (!b) return;
        const { pd: k, d, dEv, aroundEv } = b.dataset;
        if (k) return DO[k]();
        if (d) return doOne(d);
        saveWords();
        host.focusEvent(dEv || aroundEv);
      });
      pd.addEventListener('keydown', (x) => {
        const m = x.target.closest('[data-around-ev]');
        if (m && (x.key === 'Enter' || x.key === ' ')) return x.preventDefault(), saveWords(), host.focusEvent(m.dataset.aroundEv);
        if (x.target.id !== 'pdPage' || x.key !== 'Enter') return;
        x.preventDefault();
        goTo(x.target);
        focusPages();
      });
      pd.addEventListener('change', (x) => x.target.id === 'pdPage' && goTo(x.target));
      pd.addEventListener('focusin', (x) => x.target.id === 'pdPage' && x.target.select());
      const box = noteBox();
      box.addEventListener('input', () => {
        grow(box);
        typeWord('note', box.dataset.of, box.value);
        clearTimeout(paused);
        paused = setTimeout(() => saveWord('note', box.dataset.of), 1200);
      });
      box.addEventListener('blur', () => saveWord('note', box.dataset.of));
    }
    function goTo(inp) {
      const n = parseInt(inp.value, 10);
      if (n && D.h) D.h.goTo(clamp(n, 1, D.of));
      inp.value = n ? clamp(n, 1, D.of) : D.page;
    }
    // Esc, one thing at a time: a page number being typed, the details over the pages, the pages over the list.
    function escape() {
      const a = document.activeElement;
      if (a && a.id === 'pdPage') return (a.value = D.page), focusPages(), true;
      if (a && a === noteBox()) return a.blur(), true;
      if (!wide.matches && D.peek) return (D.peek = false), tools(), true;
      if (!both.matches && D.reading) return DO.back(), true;
      return false;
    }
    let sized = 0;
    const sizes = new ResizeObserver(() => {
      cancelAnimationFrame(sized);
      sized = requestAnimationFrame(() => {
        const e = pd && W.open && W.docs && !pd.hidden && open1();
        if (e) (around(e), tools());
      });
    });
    // A panel about the open document closed: the keyboard goes back to what opened it.
    function panelShut(k, had) {
      const b = had && pd && ($(`[data-d="${D.from || k}"]`, pd) || $(`[data-d="${k}"]`, pd));
      D.from = '';
      if (b) b.focus({ preventScroll: true });
      if (open1() && pd) details(open1());
    }

    return {
      blocks, row, noThumb, markRow, none, show, hide, close, forget, refresh, open, follow, actions, act, escape, panelShut, flush,
      unsaved: () => drafts.size > 0,
      id: () => D.id,
      toList: () => (saveWords(), (D.reading = false)), // (the window draws it)
      peeks: () => !wide.matches && D.peek, // its details lie over the pages
      state: () => ({ id: D.id, kind: D.kind, page: D.page, of: D.of, says: D.says, zoom: D.h ? D.h.zoomText() : '', place: D.h ? D.h.place() : null, reading: D.reading, details: !!pd && detailsShown(), drafts: drafts.size, rows: pd ? $$('.pd-row', el).length : 0 }),
    };
  }

  window.LLDocs = { init, kindOf, pagesOf, plainOf };
})();
