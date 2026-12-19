/* AllMyLife: adding a list of titles to Your library (window.LLListUI; docs/mockups/title-import/plan.md).
 * A window over the app: paste or choose a list, watch every title being looked up (the wall), pick when
 * it isn't sure (one question at a time), look it all over, then add everything in one Undo step.
 * listimport.js reads and matches; the server asks RAWG (/api/titles/list) and keeps the progress
 * (/api/list-import), so closing AllMyLife loses nothing. Nothing touches the timeline before "Add to library".
 * app.js hands over what it shares in init(). */
(function () {
  'use strict';

  let H = null; // from app.js
  const R = () => window.LLList;
  const WORKERS = 5; // titles looked up at once
  const RETRY = [3, 6, 12, 30, 60]; // seconds before asking again when RAWG can't be reached

  // The list, saved as it goes: { version, id, kind, name, upgrade, paused, items }.
  // item: { line, year, n, rec?, st, why, opts, pick, skipped, asked, twin }
  // st: wait · ok (pick: the games) · ask (opts) · none · plain (kept without details) · same (as `twin`)
  let L = null;
  const V = { screen: 'add', filter: '', i: -1, multi: null, search: null, trail: [], single: false, tip: null, text: '', name: '', problem: '', upgrade: null, key: undefined, keepFocus: false };
  const run = { on: false, ctrl: null, busy: new Set(), stamps: [], trouble: null, stopped: '', tick: 0, foundAt: 0, lastOk: 0, unsaved: false };
  let mine = false; // this window holds the list (two windows never look up the same one)
  let broken = false; // the kept list couldn't be read just now

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const root = () => $('#modalCard .lw');
  const num = (n) => H.fmtInt(n);
  const count = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;
  const q = (s) => `“${H.esc(s)}”`;
  const ICON = {
    ok: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m4.5 10.5 3.6 3.6 7.4-8"/></svg>',
    ask: '<b aria-hidden="true">?</b>',
    none: '<b aria-hidden="true">–</b>',
    pad: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.5 7h9a4.5 4.5 0 0 1 4.4 5.5l-.8 3.6a2.4 2.4 0 0 1-4.1 1.1L14 15h-4l-2 2.2a2.4 2.4 0 0 1-4.1-1.1l-.8-3.6A4.5 4.5 0 0 1 7.5 7Z"/><path d="M8 10v3M6.5 11.5h3"/></svg>',
  };
  // RAWG keeps each picture in several sizes: 200 px wide for the wall, 420 for cards.
  const pic = (g, size) => {
    const u = (g && window.LLTitles.coverOf(g.cover)) || '';
    return size && u ? u.replace('/media/crop/600/400/', `/media/resize/${size}/-/`) : u;
  };
  const noPic = `<span class="lw-nopic">${ICON.pad}</span>`;
  const img = (g, size) => (pic(g, size) && navigator.onLine !== false ? `<img alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" src="${H.esc(pic(g, size))}">` : noPic);

  // ── Counting ───────────────────────────────────────────────────────────
  // Titles, not lines: one listed twice counts once (the first screen says how many are).
  const lines = (f) => L.items.filter(f).length;
  const total = () => L.items.length;
  const tally = () => ({ wait: lines((x) => x.st === 'wait'), ok: lines((x) => x.st === 'ok' || x.st === 'same'), ask: lines((x) => x.st === 'ask'), none: lines((x) => x.st === 'none' || x.st === 'plain') });
  const open = () => L.items.filter((x) => x.st === 'ask' && !x.skipped).length;
  const finished = () => !!L && !L.items.some((x) => x.st === 'wait');
  const group = (it) => (it.st === 'same' ? 'ok' : it.st === 'plain' ? 'none' : it.st);
  const lost = (it) => (it.st === 'none' || it.st === 'plain') && !it.opts.length;

  // ── Keeping the progress ───────────────────────────────────────────────
  let saveTimer = 0;
  let saving = Promise.resolve();
  function save(soon = 1500) {
    if (saveTimer && soon) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = 0;
      put();
    }, soon);
  }
  // One save after another; a failed one is tried again (and the window says so) until it works.
  // `last`: the list is done with here, but its newest answers must still reach the file.
  const ME = Math.random().toString(36).slice(2); // this window: its own save isn't another window's, even if the answer to it got lost
  const revs = new WeakMap(); // a list → the revision it was last read or saved at
  const where = (id, rev) => `/api/list-import?id=${id}&rev=${rev ?? 0}&by=${ME}`;
  function put(last = false) {
    const list = L;
    if (!list) return saving;
    saving = saving.then(async () => {
      const was = run.unsaved;
      // The last save goes on until it works, or until the timeline with the games is saved and it isn't needed.
      for (let k = 0; L === list || (last && (k < 4 || done === list)); k++) {
        try {
          const r = await fetch(`${where(list.id, revs.get(list))}${revs.has(list) ? '' : '&start=1'}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(list) });
          if (r.status === 409) {
            await r.text();
            if (L === list) taken();
            return;
          }
          if (!r.ok) throw new Error(`the server answered ${r.status}`);
          revs.set(list, (await r.json()).rev);
          if (L === list) run.unsaved = false;
          break;
        } catch {
          if (L === list) {
            run.unsaved = true;
            save(5000);
            break;
          }
          await new Promise((r) => setTimeout(r, Math.min(5000, 1000 * (k + 1))));
        }
      }
      if (run.unsaved !== was) tick();
    });
    return saving;
  }
  // The file goes, if it is still this list's; `any` (Start over): whatever is there. One that can't be deleted
  // just now is remembered: the next look at the file deletes it, unless another window has carried it on since.
  const gone = new Map(); // a list's id → the revision it was done with
  function erase(list, any = false) {
    saving = saving.then(async () => {
      if (list) gone.set(list.id, revs.get(list) ?? 0);
      for (let k = 0; k < 3; k++) {
        try {
          const r = await fetch(any || !list ? '/api/list-import' : where(list.id, revs.get(list)), { method: 'DELETE' });
          await r.text();
          if (r.status === 409) {
            gone.delete(list.id);
            H.toast('That list was carried on in another window, so it’s kept there.');
          }
          if (r.ok || r.status === 409) return;
        } catch { /* try again */ }
        await new Promise((r) => setTimeout(r, 1000));
      }
    });
    return saving;
  }
  // Finished, thrown away or carried on in another window: this one lets go of it.
  function taken() {
    const open = !!root();
    letGo();
    if (open) H.closeModal(true);
    H.toast('This list was finished, removed or opened in another window.');
  }
  // The app is closing: what is on its way arrives first.
  const flush = () => {
    if (done && H.clean()) clearDone();
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = 0;
      put();
    }
    // false: the newest answers aren't in the file.
    return Promise.race([saving.then(() => !L || !run.unsaved), new Promise((r) => setTimeout(() => r(!L && !done), 3000))]);
  };
  const cleanGame = (g) => (g && typeof g === 'object' && /^\d{1,12}$/.test(g.id) && typeof g.title === 'string' && g.title ? { id: String(g.id), slug: typeof g.slug === 'string' ? g.slug : '', title: g.title.slice(0, 200), year: /^\d{4}$/.test(g.year) ? String(g.year) : '', platforms: (Array.isArray(g.platforms) ? g.platforms : []).filter((p) => typeof p === 'string').slice(0, 12), cover: window.LLTitles.coverOf(g.cover) || '', added: Number(g.added) || 0 } : null);
  // A saved list, checked; null when it isn't one.
  function cleanList(d) {
    if (!d || typeof d !== 'object' || d.version !== 1 || typeof d.id !== 'string' || !/^[\w-]{1,60}$/.test(d.id) || d.kind !== 'game' || !Array.isArray(d.items)) return null;
    const games = (v) => (Array.isArray(v) ? v : []).map(cleanGame).filter(Boolean).slice(0, 8);
    const items = d.items.slice(0, R().TITLES).filter((x) => x && typeof x.line === 'string' && x.line.trim()).map((x) => {
      const it = { line: R().clip(x.line), year: /^\d{4}$/.test(x.year) ? String(x.year) : '', n: Math.max(1, Math.min(99, Math.round(Number(x.n)) || 1)), st: ['ok', 'ask', 'none', 'plain', 'same'].includes(x.st) ? x.st : 'wait', why: typeof x.why === 'string' ? x.why : '', opts: games(x.opts), pick: games(x.pick) };
      if (typeof x.rec === 'string') it.rec = x.rec;
      if (x.skipped === true) it.skipped = true;
      if (x.asked === true) it.asked = true;
      if (Number.isInteger(x.twin)) it.twin = x.twin;
      if ((it.st === 'ok' && !it.pick.length) || (it.st === 'ask' && !it.opts.length)) it.st = 'wait';
      return it;
    });
    untwin(items);
    return items.length ? { version: 1, id: d.id, kind: 'game', name: typeof d.name === 'string' ? d.name.slice(0, 120) : '', upgrade: d.upgrade === true, paused: d.paused === true, items } : null;
  }
  // A line marked the same as another one stays so only while the other one is that game; else it counts on its own.
  function untwin(items) {
    for (const it of items) {
      if (it.st !== 'same') continue;
      const t = items[it.twin];
      const g = it.opts[0];
      if (g && t && t !== it && t.st === 'ok' && t.pick.some((x) => x.id === g.id)) continue;
      Object.assign(it, g ? { st: 'ok', why: 'name', pick: [g] } : { st: 'wait' });
    }
  }
  // One window at a time holds the list. Without locks (an old browser) it just goes ahead.
  // It is held while there is a list, or its window is open; then another window may have one.
  let unlock = null;
  let opening = false;
  const free = () => Promise.resolve().then(() => saving).then(() => {
    if (L || done || opening || root() || !unlock) return;
    unlock();
    unlock = null;
    mine = false;
  });
  const claim = () => new Promise((resolve) => {
    if (mine || !navigator.locks) return resolve((mine = true));
    navigator.locks.request('allmylife-list', { ifAvailable: true }, (lock) => {
      resolve((mine = !!lock));
      return lock ? new Promise((r) => { unlock = r; }) : null;
    }).catch(() => resolve((mine = true)));
  });
  async function load() {
    if (!(await claim())) return;
    await saving; // the last list's file may still be on its way out
    broken = false;
    try {
      const r = await fetch('/api/list-import');
      if (r.status === 200) {
        const d = await r.json();
        L = cleanList(d.list);
        if (L) revs.set(L, d.rev);
        else erase(); // not a list this version can use
        if (L && gone.has(L.id)) {
          // Done with here, only its file couldn't be deleted. The server knows whether it is still the same.
          const x = await fetch(where(L.id, gone.get(L.id)), { method: 'DELETE' });
          await x.text();
          if (x.status === 409) gone.delete(L.id); // carried on in another window
          else L = null;
          if (!x.ok && x.status !== 409) throw new Error(`the server answered ${x.status}`);
        }
      } else if (r.status !== 204) throw new Error(`the server answered ${r.status}`);
    } catch {
      if (L && gone.has(L.id)) L = null;
      broken = true;
    }
  }

  // ── Looking them up ────────────────────────────────────────────────────
  const wait = (ms, signal) => new Promise((resolve, reject) => {
    const stop = () => {
      clearTimeout(t);
      reject(new DOMException('Stopped', 'AbortError'));
    };
    const t = setTimeout(() => {
      signal.removeEventListener('abort', stop);
      resolve();
    }, ms);
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop, { once: true });
  });
  // One search. Waits out a limit or a lost connection for as long as it takes (the window says so);
  // a key that is gone or refused stops the list. null: RAWG answers others, but not this one.
  async function ask(term, precise, signal) {
    const began = Date.now();
    const url = `/api/titles/list?term=${encodeURIComponent(term)}${precise ? '&precise=1' : ''}`; // outside the retries: they are for the connection
    for (let bad = 0; ; ) {
      while (run.trouble && run.trouble.until > Date.now()) await wait(Math.min(1000, run.trouble.until - Date.now() + 20), signal);
      let res = null;
      let data = null;
      try {
        res = await fetch(url, { signal });
        data = await res.json();
      } catch (e) {
        if (e.name === 'AbortError') throw e;
      }
      if (res && res.ok && data && Array.isArray(data.games)) {
        run.lastOk = Date.now();
        if (run.trouble) {
          run.trouble = null;
          tick();
        }
        return data.games.map(cleanGame).filter(Boolean);
      }
      if (data && data.missing) throw Object.assign(new Error('no key'), { stop: 'nokey' });
      const kind = (data && data.error) || 'network';
      if (kind === 'key') throw Object.assign(new Error('key refused'), { stop: 'key' });
      if (kind === 'short') return [];
      if (kind === 'slow') {
        await wait(Math.max(200, Math.min(61000, Number(data.retryIn) || 2000)), signal);
        continue;
      }
      if (kind === 'server' && ++bad >= 3 && (run.lastOk > began || bad >= 8)) return null;
      // Five titles fail together when the connection goes: that is one failure, not five.
      if (!run.trouble || run.trouble.until <= Date.now()) {
        const tries = run.trouble ? run.trouble.tries + 1 : 0;
        run.trouble = { kind, tries, until: Date.now() + RETRY[Math.min(tries, RETRY.length - 1)] * 1000 };
        tick();
      }
    }
  }
  async function find(it, signal) {
    let games = await ask(it.line, false, signal);
    if (!games) return { st: 'none', why: 'failed' }; // RAWG had a problem: not the same as "not found"
    let d = R().decide(it, games);
    if (R().doubtful(d)) {
      const more = [await ask(it.line, true, signal)];
      for (const v of R().variants(it.line)) more.push(await ask(v, false, signal));
      games = games.concat(...more.filter(Boolean));
      d = R().decide(it, games);
      if (d.st === 'none' && more.includes(null)) return { st: 'none', why: 'failed' };
    }
    return d;
  }
  function settle(i, d) {
    const it = L.items[i];
    it.why = d.why || '';
    it.opts = d.opts || [];
    it.pick = d.pick ? [d.pick] : [];
    it.st = d.st;
    // Two lines that came out as one game ("Hades 2" and "Hades II") are asked about.
    if (it.st === 'ok' && it.why !== 'pair') {
      const j = L.items.findIndex((x, n) => n !== i && x.st === 'ok' && x.why !== 'pair' && x.pick.some((g) => g.id === d.pick.id));
      if (j >= 0) Object.assign(it, { st: 'ask', why: 'same', twin: j, opts: it.pick, pick: [] });
    }
    if (it.st === 'ask') it.asked = true;
  }
  async function work() {
    if (run.on || !L || L.paused || finished()) return;
    run.on = true;
    run.stopped = '';
    run.trouble = null;
    run.stamps = [];
    run.ctrl = new AbortController();
    const { signal } = run.ctrl;
    const list = L;
    tick();
    const worker = async () => {
      for (;;) {
        const i = list.items.findIndex((x, n) => x.st === 'wait' && !run.busy.has(n));
        if (i < 0 || signal.aborted || L !== list) return;
        run.busy.add(i);
        tile(i);
        try {
          const d = await find(list.items[i], signal);
          if (signal.aborted || L !== list) return;
          if (list.items[i].st !== 'wait') continue; // answered by hand meanwhile
          settle(i, d);
          run.stamps.push({ t: Date.now(), n: 1 });
          if (run.stamps.length > 60) run.stamps.shift();
          save();
        } catch (e) {
          if (e.name === 'AbortError') return;
          if (e.stop) {
            run.stopped = e.stop;
            run.ctrl.abort();
            return;
          }
          console.error(e); // a fault of ours: this title can be tried again, the rest goes on
          settle(i, { st: 'none', why: 'failed' });
        } finally {
          run.busy.delete(i);
          if (L === list) {
            tile(i);
            tick();
          }
        }
      }
    };
    await Promise.all(Array.from({ length: WORKERS }, worker));
    run.on = false;
    run.busy.clear();
    if (L !== list) return work(); // another list was started while this one let go
    save(0);
    if (finished()) {
      if (!root()) H.toast(open() ? `Your games are looked up. ${count(open(), 'title needs', 'titles need')} a look` : 'Your games are looked up', { label: 'Open', fn: showSafe });
      else if (V.screen === 'wall') redraw();
      say(`All ${num(total())} titles looked up. ${count(open(), 'needs', 'need')} a look.`);
    } else if (!list.paused && !run.stopped) return work(); // Pause, then Carry on, before the last ones let go
    tick();
  }
  function pause(on) {
    L.paused = on;
    if (on && run.ctrl) run.ctrl.abort();
    run.stopped = '';
    save(0);
    tick();
    if (!on) work();
  }
  const leftText = () => {
    if (run.stopped) return 'Stopped';
    if (L.paused) return 'Paused';
    if (run.trouble) {
      const s = Math.max(1, Math.ceil((run.trouble.until - Date.now()) / 1000));
      return `${run.trouble.kind === 'network' ? 'Can’t reach RAWG' : 'RAWG is busy'}. Trying again in ${s} s`;
    }
    const s = run.stamps;
    if (s.length < 8) return 'Looking them up…';
    const rate = s.reduce((n, x) => n + x.n, 0) / Math.max(1, s[s.length - 1].t - s[0].t);
    const min = tally().wait / rate / 60000;
    return min < 0.8 ? 'less than a minute left' : `about ${count(Math.round(min), 'minute', 'minutes')} left`;
  };

  // ── What would be added ────────────────────────────────────────────────
  // { adds: [{ title, year, g }], updates: [{ rec, title, g }], have, twice }: new games, plain ones that get
  // their details, how many are in Your library already, and how many are on this list under another line.
  function plan(items = L.items) {
    const D = H.data();
    const held = new Set(D.events.flatMap((e) => e.titles || []));
    const games = (D.titles || []).filter((t) => t.kind === 'game' && held.has(t.id));
    const out = { adds: [], updates: [], have: 0, twice: 0 };
    const key = R().fullKey;
    const byId = new Map(); // a RAWG game → the names it is in the library (or this list) under
    const take = (id, title) => {
      if (!byId.has(id)) byId.set(id, new Set());
      byId.get(id).add(key(title));
    };
    const lib = new Map(); // a name → what the library has by it: [{ year, rawg }]
    const listed = new Map(); // a name → the years this list adds it with ('' for none)
    const put = (map, k, v) => map.set(k, [...(map.get(k) || []), v]);
    const plain = new Map(); // a name → the games there by name only
    for (const t of games) {
      const rawg = !!(t.ids && t.ids.rawg);
      if (rawg) take(String(t.ids.rawg), t.title);
      else if (t.byHand) put(plain, key(t.title), t);
      put(lib, key(t.title), { id: t.id, year: t.year || '', rawg });
    }
    const libIds = new Set(byId.keys()); // only these count as "there already"
    const near = (a, b) => Math.abs(a - b) <= 1;
    const nameOnly = (it) => it.st !== 'same' && !(it.st === 'ok' && it.pick.length);
    const dated = new Map(); // a name → how many years it is listed with, names only
    for (const it of items) if (nameOnly(it) && it.year && !it.rec) dated.set(key(it.line), (dated.get(key(it.line)) || 0) + 1);
    // In the library already? Two years you wrote yourself are two games, even one apart; RAWG's may be one off.
    // A game there without a year stands for a dated line, unless the list has several of that name.
    const inLib = (k, year) => (lib.get(k) || []).some((t) => !year || (t.year ? t.year === year || (t.rawg && near(t.year, year)) : dated.get(k) === 1));
    // The order on the list changes nothing: matches first, then names with a year, then bare names
    // ("Doom" says nothing more than "Doom (1993)" does).
    const wanted = new Map(); // a name → the years its matches are from
    for (const it of items) if (!nameOnly(it) && it.st === 'ok') for (const g of it.pick) put(wanted, key(it.line), g.year);
    const order = items.map((it, at) => ({ it, at, turn: !nameOnly(it) ? 0 : it.year ? 1 : 2 })).sort((a, b) => a.turn - b.turn || a.at - b.at);
    for (const { it, at } of order) {
      if (it.st === 'same') {
        out.twice++;
        continue;
      }
      const k = key(it.line);
      if (nameOnly(it)) {
        if (it.rec) continue; // it stays as it is
        if (inLib(k, it.year)) out.have++;
        else if ((listed.get(k) || []).some((y) => !it.year || y === it.year)) out.twice++;
        else {
          out.adds.push({ title: it.line, year: it.year, g: null, at });
          put(listed, k, it.year);
        }
        continue;
      }
      // Details for a game that is there by name: only while it is still that game (an Undo, a restored
      // backup or a change by hand may have come in between), and never a new game instead of it.
      let own = it.rec ? (plain.get(k) || []).find((t) => t.id === it.rec && (t.year || '') === it.year) : null;
      if (it.rec && !own) continue;
      for (const g of it.pick) {
        const title = R().titleFor(it.line, g, it.why);
        const there = byId.get(g.id);
        // A shared entry ("Pokémon Red, Blue, Yellow") may be in once under each name.
        if (there && (it.why !== 'pair' || there.has(key(title)))) {
          out[libIds.has(g.id) ? 'have' : 'twice']++;
          continue;
        }
        take(g.id, title);
        put(listed, key(title), g.year || '');
        // A game there by name gets the details when they are for that name; a line changed to another game leaves it alone.
        const rec = it.rec ? own : it.why === 'pair' || R().alike(it.line, g.title) ? R().closest(plain.get(k) || [], g.year, wanted.get(k)) : null;
        if (rec) {
          out.updates.push({ rec: rec.id, title, g });
          plain.set(k, plain.get(k).filter((t) => t !== rec));
          Object.assign(lib.get(k).find((t) => t.id === rec.id), { year: g.year || '', rawg: true }); // it is that one game now
          own = null;
        } else out.adds.push({ title, g, at });
      }
    }
    out.adds.sort((a, b) => a.at - b.at);
    return out;
  }
  const recordOf = (x) => (x.g ? { ...window.LLTitles.record({ ...x.g, kind: 'game' }), title: x.title } : window.LLTitles.byHand(x.title, 'game', x.year));
  function apply(p, label) {
    if (H.blocked()) {
      H.toast('Saving is paused, so nothing was added.');
      return false;
    }
    if ((H.data().titles || []).length + p.adds.length > H.TITLES_MAX) {
      H.toast(`A timeline holds at most ${num(H.TITLES_MAX)} movies, series and games.`);
      return false;
    }
    if (!H.fits(new Blob([JSON.stringify(p.adds)]).size + p.adds.length * 600)) {
      H.toast('Your timeline is nearly as big as AllMyLife can save, so nothing was added.');
      return false;
    }
    const at = H.nowIso();
    const layerId = p.adds.length ? H.homeLayer('game') : '';
    const D = H.data();
    D.titles = D.titles || [];
    const byId = new Map(D.titles.map((t) => [t.id, t]));
    for (const u of p.updates) {
      const t = byId.get(u.rec);
      if (!t) continue;
      const was = t.title;
      delete t.byHand;
      Object.assign(t, recordOf(u));
      for (const e of D.events) if (e.solo === true && (e.titles || [])[0] === t.id && e.title === was) Object.assign(e, { title: t.title, updatedAt: at });
    }
    for (const a of p.adds) {
      const t = { id: H.uid(), ...recordOf(a) };
      D.titles.push(t);
      D.events.push({ id: H.uid(), layerId, approx: false, colorId: null, hex: null, notes: '', photos: [], cover: null, noCover: false, links: [], people: [], tags: [], related: [], place: null, createdAt: at, updatedAt: at, title: t.title, start: '', end: '', ongoing: false, solo: true, titles: [t.id] });
    }
    H.commit(label);
    return true;
  }
  const changes = (p) => p.adds.length + p.updates.length;
  const addLabel = (p) => (L && L.upgrade ? `Update ${count(changes(p), 'game', 'games')}` : `Add ${num(changes(p))} to library`);
  function finish(p) {
    const up = !!(L && L.upgrade);
    const n = changes(p);
    if (n && !apply(p, up ? `Look up ${count(n, 'game', 'games')}` : `Add a list of ${count(n, 'game', 'games')}`)) return;
    // The kept list goes only once the timeline with its games is saved: until then it can be added again.
    const list = L;
    if (list) put(true);
    letGo();
    if (list) {
      done = list;
      H.saved().then(() => done === list && clearDone());
    }
    H.closeModal(true);
    H.openLibrary('game');
    const extra = p.have && !up ? `. ${num(p.have)} ${p.have === 1 ? 'was' : 'were'} there already` : '';
    if (!n) H.toast(up ? 'Nothing to update' : 'These games are all in Your library already');
    else H.toast(up ? `Updated ${count(n, 'game', 'games')}` : `Added ${count(n, 'game', 'games')} to Your library${extra}`, { label: 'Undo', fn: H.undo });
  }
  let done = null; // a list that is added, its file kept until the timeline is saved
  function clearDone() {
    if (done) erase(done);
    done = null;
    free();
  }
  // Thrown away.
  function drop() {
    const list = L;
    letGo();
    if (list) erase(list);
  }
  function letGo() {
    if (aux) aux.abort();
    if (run.ctrl) run.ctrl.abort();
    L = null;
    Object.assign(V, { text: '', name: '', problem: '', upgrade: null, screen: 'add' });
    run.stopped = '';
    clearTimeout(saveTimer);
    saveTimer = 0;
    run.unsaved = false;
    pill();
    free();
  }

  // ── The window ─────────────────────────────────────────────────────────
  async function openWindow(how) {
    opening = true;
    try {
      await openNow(how);
    } finally {
      opening = false;
      free();
    }
  }
  async function openNow({ upgrade = false } = {}) {
    if (H.tour()) return;
    if (!H.server()) return H.toast('Adding a list needs AllMyLife started with “Start AllMyLife.cmd”.');
    await ready;
    // The last list is kept until the timeline holding its games is saved: usually a moment.
    for (let k = 0; done && k < 20; k++) await new Promise((r) => setTimeout(r, 200));
    if (done) return H.toast('The games you just added are still being saved. Try again once AllMyLife says Saved.');
    if (!L) {
      await load(); // another window may have left one, or closed since
      if (!mine) return H.toast('Another AllMyLife window is adding a list. Finish it there first.');
      if (broken) return H.toast('Your unfinished list can’t be read right now. Try again in a moment.');
      work();
    }
    if (L) {
      if (upgrade && !L.upgrade) H.toast('Finish this list first');
      return show();
    }
    V.screen = 'add';
    V.upgrade = upgrade ? plainGames() : null;
    if (upgrade && ((await H.titleKeys(true)) || {}).rawg) return start(V.upgrade, '', true);
    show();
  }
  const plainGames = () => {
    const D = H.data();
    const held = new Set(D.events.flatMap((e) => e.titles || []));
    return (D.titles || []).filter((t) => t.kind === 'game' && t.byHand && held.has(t.id)).slice(0, R().TITLES).map((t) => ({ line: t.title, year: t.year || '', n: 1, rec: t.id }));
  };
  function start(titles, name, upgrade = false) {
    if (!titles.length) return;
    L = { version: 1, id: H.uid(), kind: 'game', name, upgrade, paused: false, items: titles.map((t) => ({ ...t, st: 'wait', why: '', opts: [], pick: [] })) };
    Object.assign(V, { screen: 'wall', filter: '', trail: [], i: -1, search: null, multi: null });
    run.stopped = '';
    save(0);
    show();
    work();
  }
  // From a message: never over another window that is open.
  function showSafe() {
    if (!$('#modal').hidden && !root()) return H.toast('Close this window first, then open your games from the top bar.');
    if (L) show();
  }
  function show() {
    if (L && V.screen === 'add') V.screen = 'wall';
    if (!L) V.screen = 'add';
    H.openModal('<div class="lw"></div>', { cls: 'list-card', onClose: () => {
      if (aux) aux.abort();
      pill();
      free();
    } });
    const w = root();
    w.addEventListener('click', onClick);
    w.addEventListener('keydown', onKey);
    w.addEventListener('input', onInput);
    w.addEventListener('submit', onSubmit);
    w.addEventListener('pointerover', (e) => tip(e.target.closest('.lw-tile')));
    w.addEventListener('pointerleave', () => tip(null));
    w.addEventListener('focusin', (e) => tip(e.target.matches('.lw-tile:focus-visible') ? e.target : null));
    w.addEventListener('scroll', () => tip(null), true);
    // A picture that doesn't come: the plain game mark instead.
    w.addEventListener('error', (e) => {
      if (e.target.tagName === 'IMG') e.target.outerHTML = noPic;
    }, true);
    new ResizeObserver((_, o) => {
      if (w.isConnected) return size();
      o.disconnect(); // another window took its place, without closing it
      pill();
      free();
    }).observe(w);
    render();
    pill();
  }
  const say = (t) => {
    const el = root() && $('[data-live]', root());
    if (el) el.textContent = t;
  };

  function render() {
    const w = root();
    if (!w) return;
    tip(null);
    w.dataset.screen = V.screen;
    w.innerHTML = V.screen === 'add' ? addHtml() : `${headHtml()}${V.screen === 'ask' ? askHtml() : wallHtml()}<p class="sr-only" data-live aria-live="polite"></p><div class="lw-tip" hidden></div>`;
    $('h2', w).id = 'modalTitle';
    w.parentElement.setAttribute('aria-labelledby', 'modalTitle');
    if (V.screen === 'add') fillAdd();
    tick();
    size();
    const f = $(V.screen === 'ask' ? (V.search ? '[data-q]' : '.lw-q') : V.screen === 'add' ? '[data-text]' : '.lw-tile[tabindex="0"]', w);
    if (f && !V.keepFocus) f.focus({ preventScroll: true });
    V.keepFocus = false;
  }

  // ── Screen 1: the list ─────────────────────────────────────────────────
  const closeX = (t) => `<button type="button" class="x" data-lw="close" aria-label="${t}" title="${t} (Esc)">×</button>`;
  function addHtml() {
    const up = V.upgrade;
    return `<header class="lw-head"><div class="lw-title"><h2>${up ? 'Games without details' : 'Add a list of games'}</h2><p>${up ? 'Games added by name get their picture and release year from RAWG.' : 'A text file or a pasted list, one title per line.'}</p></div><span class="sp"></span>${closeX('Close')}</header>
      <div class="lw-add">
        <div class="lw-paper">${up ? `<ul class="lw-names">${up.slice(0, 500).map((t) => `<li dir="auto">${H.esc(t.line)}</li>`).join('')}</ul>` : `
          <textarea data-text spellcheck="false" aria-label="Your list, one title per line" placeholder="Celeste&#10;Hollow Knight&#10;God of War (2018)&#10;Portal 2">${H.esc(V.text)}</textarea>
          <div class="lw-file"><button type="button" class="btn" data-lw="file">Choose a file…</button><span data-file>${V.name ? H.esc(V.name) : 'or drop one here'}</span><input type="file" accept=".txt,.text,.md,.csv,text/plain" hidden></div>`}
        </div>
        <div class="lw-side" data-side></div>
      </div>`;
  }
  const typed = () => (V.upgrade ? { titles: V.upgrade, lines: V.upgrade.length, repeats: 0, cut: 0 } : R().parse(V.text));
  async function fillAdd() {
    side();
    const w = root();
    const paper = $('.lw-paper', w);
    const file = $('input[type=file]', w);
    if (file) {
      file.addEventListener('change', () => {
        const f = file.files[0];
        if (f) readFile(f);
        file.value = '';
      });
      for (const t of ['dragenter', 'dragover']) {
        paper.addEventListener(t, (e) => {
          e.preventDefault();
          e.stopPropagation();
          paper.classList.add('over');
        });
      }
      paper.addEventListener('dragleave', (e) => {
        if (!paper.contains(e.relatedTarget)) paper.classList.remove('over');
      });
      paper.addEventListener('drop', (e) => {
        const f = e.dataTransfer.files[0];
        paper.classList.remove('over');
        if (!f) return; // dragged text goes into the box by itself
        e.preventDefault();
        e.stopPropagation();
        readFile(f);
      });
    }
    const known = await H.titleKeys(true);
    if (known) V.key = !!known.rawg;
    if (root() === w && V.screen === 'add') side();
  }
  async function readFile(f) {
    const bad = (m) => {
      V.problem = m;
      if (V.screen === 'add') side();
    };
    if (f.size > 4 * 1024 * 1024) return bad(`${q(f.name)} is too big for a list of titles.`);
    let text = '';
    try {
      text = R().decode(await f.arrayBuffer()).replace(/^\ufeff/, '');
    } catch (e) {
      return bad(e.kind === 'document' ? `${q(f.name)} isn’t a plain text file. Open it, copy the titles and paste them here.` : `${q(f.name)} couldn’t be read. Try choosing it again.`);
    }
    if (!root() || V.screen !== 'add') return;
    if (!R().parse(text).lines) return bad(`${q(f.name)} has no titles in it.`);
    Object.assign(V, { text, name: f.name, problem: '' });
    $('[data-text]', root()).value = text;
    $('[data-file]', root()).textContent = f.name;
    side();
  }
  function side() {
    const el = root() && $('[data-side]', root());
    if (!el) return;
    const p = typed();
    const notes = [];
    if (p.repeats) notes.push(`${count(p.repeats, 'title is', 'titles are')} listed more than once, so there are ${num(p.titles.length)} different ones. You’ll be asked if a repeat is another version.`);
    if (p.cut) notes.push(`A list holds ${num(R().TITLES)} titles. The last ${num(p.cut)} are left out.`);
    // The key's box keeps what is typed in it while the list changes.
    const box = $('.lw-key', el);
    const html = `<div data-top><div class="lw-sum"><b>${num(p.lines)}</b><span>${p.lines === 1 ? 'title' : 'titles'}</span></div>
      ${V.problem ? `<p class="lw-bad" role="alert">${V.problem}</p>` : ''}${notes.map((n) => `<p class="lw-note">${n}</p>`).join('')}</div>`;
    const foot = `<div class="lw-go">${V.key === false ? '' : `<button type="button" class="btn primary big" data-lw="start"${p.lines && V.key ? '' : ' disabled'}>${p.lines ? `Look up ${count(p.titles.length, 'game', 'games')}` : 'Look up the games'}</button>`}
        ${V.upgrade ? '' : `<button type="button" class="${V.key === false ? 'btn big' : 'link-btn'}" data-lw="plain"${p.lines ? '' : ' disabled'}>Add as a plain list</button>`}</div>
      <p class="lw-note">${V.key === false ? (V.upgrade ? '' : 'A plain list has names only. You can look the games up later from Your library.') : V.key ? 'Each title is sent to RAWG, the games database, to find its picture and year. You see everything before it’s added.' : ''}</p>`;
    if (V.key === false && box) {
      $('[data-top]', el).outerHTML = html;
      $('[data-foot]', el).innerHTML = foot;
      return;
    }
    el.innerHTML = `${html}${V.key === false ? `<div class="lw-key"><h3>Connect RAWG for pictures and years?</h3><p>RAWG is a free games database. Connect it once, and AllMyLife finds the picture, year and platforms of each game.</p>${H.keyPart('rawg', { rawg: false })}<p class="lw-note">${H.KEY_NOTE}</p></div>` : ''}<div data-foot>${foot}</div>`;
    if (V.key !== false) return;
    H.mountKeys($('.lw-key', el));
    // The key was accepted: the window moves on to "Look up".
    new MutationObserver((_, o) => {
      if (!$('.lw-key .tk-state.on', el)) return;
      o.disconnect();
      V.key = true;
      side();
      const b = $('[data-lw="start"]', el);
      if (b && !b.disabled) b.focus();
    }).observe($('.lw-key', el), { childList: true, subtree: true });
  }

  // ── The head: the count, the three groups, what to do next ─────────────
  function headHtml() {
    const g = (k, label) => `<button type="button" class="lw-group ${k}" data-lw="filter" data-k="${k}" aria-pressed="${V.filter === k}"><i>${ICON[k]}</i><b data-n="${k}"></b> ${label}</button>`;
    return `<header class="lw-head"><div class="lw-title"><h2>${L.upgrade ? 'Games without details' : 'Add a list of games'}</h2><p>${L.name ? `${H.esc(L.name)} · ` : ''}${count(total(), 'title', 'titles')}</p></div>
      <div class="lw-count" data-count role="progressbar" aria-label="Titles looked up" aria-valuemin="0" aria-valuemax="${total()}"><b></b><span></span><i><u></u></i></div>
      <div class="lw-groups" role="group" aria-label="Show only">${g('ok', 'matched')}${g('ask', 'need a look')}${g('none', 'not found')}</div>
      <span class="sp"></span><div class="lw-acts" data-acts></div>${closeX(finished() ? 'Close' : 'Close, and keep looking them up')}</header><div class="lw-trouble" data-trouble role="status" hidden></div>`;
  }
  // Everything that changes as titles come in. Cheap: called for each result.
  function tick() {
    if (!run.tick && L && !finished()) {
      run.tick = setInterval(() => {
        if (L && !finished()) return tick();
        clearInterval(run.tick);
        run.tick = 0;
      }, 1000);
    }
    pill();
    const w = root();
    if (!w || !L || V.screen === 'add' || !$('[data-count]', w)) return;
    const t = tally();
    const all = total();
    const done = all - t.wait;
    for (const k of ['ok', 'ask', 'none']) $(`[data-n="${k}"]`, w).textContent = num(t[k]);
    const c = $('[data-count]', w);
    c.hidden = !t.wait;
    c.setAttribute('aria-valuenow', done);
    $('b', c).textContent = `${num(done)} of ${num(all)}`;
    $('span', c).textContent = t.wait ? leftText() : '';
    $('u', c).style.width = `${(done / all) * 100}%`;
    // The buttons, only when they change (a click must never land on one being replaced).
    const n = open();
    const acts = [];
    if (t.wait && !run.stopped) acts.push(`<button type="button" class="btn" data-lw="${L.paused ? 'resume' : 'pause'}">${L.paused ? 'Carry on' : 'Pause'}</button>`);
    if (V.screen === 'ask') acts.push('<button type="button" class="btn" data-lw="wall">See all games</button>');
    else if (n) acts.push(`<button type="button" class="btn primary" data-lw="choose">${t.wait ? `Start choosing (${num(n)})` : `Choose for ${count(n, 'title', 'titles')}`}</button>`);
    if (!t.wait && V.screen !== 'ask') {
      const p = plan();
      acts.push(`<button type="button" class="btn${n ? '' : ' primary'}" data-lw="add">${changes(p) || L.upgrade ? addLabel(p) : 'Done'}</button>`);
    }
    const a = $('[data-acts]', w);
    const html = acts.join('');
    if (a.dataset.html !== html) {
      const had = a.contains(document.activeElement) && document.activeElement.dataset.lw;
      a.innerHTML = html;
      a.dataset.html = html;
      if (had) ($(`[data-lw="${had}"]`, a) || $('button:last-child', a) || w).focus({ preventScroll: true });
    }
    const tr = $('[data-trouble]', w);
    const failed = t.wait ? 0 : lines((x) => x.why === 'failed' && x.st === 'none');
    // Waiting on RAWG for a while, or paused: the list can be finished without the rest.
    const down = t.wait && !run.stopped && (L.paused ? 'paused' : run.trouble && run.trouble.tries ? `down${run.trouble.kind}` : '');
    const what = run.stopped || (run.unsaved ? 'unsaved' : failed ? `failed${failed}` : down || '');
    const rest = `<button type="button" class="btn" data-lw="rest">${L.upgrade ? 'Finish without the rest' : 'Keep the rest by name only'}</button>`;
    tr.hidden = !what;
    if (tr.dataset.what !== what) {
      tr.dataset.what = what;
      tr.innerHTML = !what ? '' : what === down ? `<p><b>${down === 'paused' ? 'Paused.' : down === 'downnetwork' ? 'RAWG can’t be reached right now.' : 'RAWG is having trouble right now.'}</b> ${down === 'paused' ? 'Carry on whenever you like, or finish with what was found so far.' : 'AllMyLife keeps trying. You can also finish with what was found so far.'}</p>${rest}` : what === 'unsaved' ? '<p><b>Your progress isn’t being kept right now.</b> AllMyLife keeps trying. Leave it open until this message goes.</p>' : failed && !run.stopped ? `<p><b>RAWG couldn’t answer for ${count(failed, 'title', 'titles')}.</b> Try again, or add ${failed === 1 ? 'it' : 'them'} by name only.</p><button type="button" class="btn" data-lw="retry">Try again</button>` : `<p><b>${run.stopped === 'key' ? 'RAWG didn’t accept your key.' : 'RAWG isn’t connected any more.'}</b> ${run.stopped === 'key' ? 'It may have been removed, or this month’s free searches may be used up. ' : 'You can add your key again in Settings. '}What was found so far is kept.</p><button type="button" class="btn" data-lw="resume">Try again</button>${rest}`;
    }
    if (V.screen === 'wall') found();
    if (V.screen === 'ask') strip();
  }
  // The small bar over the timeline while the window is closed.
  function pill() {
    const el = $('#listPill');
    if (!el) return;
    el.hidden = !L || !!root();
    if (el.hidden) return;
    const t = tally();
    const all = total();
    const text = run.stopped ? 'Looking up games stopped' : t.wait ? `${L.paused ? 'Paused' : 'Looking up games'} · ${num(all - t.wait)} of ${num(all)}` : open() ? `${count(open(), 'game needs', 'games need')} a look` : `${count(all, 'game', 'games')} ready to add`;
    if (el.dataset.text === text) return;
    el.dataset.text = text;
    el.innerHTML = `<span>${text}</span>${t.wait ? `<i><u style="width:${((all - t.wait) / all) * 100}%"></u></i>` : ''}`;
    el.classList.toggle('look', !t.wait && !!open());
  }

  // ── Screen 2: the wall, and the look over ──────────────────────────────
  const said = (it) => (it ? `${it.line}${it.year ? ` (${it.year})` : ''}` : ''); // as on the list
  const nameOf = (it) => (it.st === 'ok' && it.pick.length === 1 ? R().titleFor(it.line, it.pick[0], it.why) : it.st === 'ok' ? it.line : said(it));
  const stateText = (it, i) => {
    const other = it.st === 'ok' && it.year && !it.pick.some((g) => g.year === it.year) ? ` · ${it.year} on your list` : '';
    if (it.st === 'ok') return (it.pick.length > 1 ? `${it.pick.length} versions: ${it.pick.map((g) => g.year || 'no year').join(', ')}` : [R().nameKey(it.pick[0].title) === R().nameKey(nameOf(it)) ? '' : R().tidy(it.pick[0].title), it.pick[0].year || 'Year unknown'].filter(Boolean).join(' · ')) + other;
    return { ask: it.skipped ? 'Skipped' : 'Needs a look', none: it.why === 'failed' ? 'Couldn’t be looked up' : 'Not found', plain: 'Name only', same: `Same as “${said(L.items[it.twin])}”`, wait: run.busy.has(i) ? 'Being looked up' : 'Waiting' }[it.st];
  };
  const tileIn = (it, i, nm) => {
    const face = it.st === 'ok' ? img(it.pick[0], nm ? 420 : 200) : it.st === 'wait' ? '' : `<em>${ICON[group(it)]}</em>`;
    return nm ? `<span class="lw-face">${face}</span><b dir="auto">${H.esc(nameOf(it))}</b><small>${H.esc(stateText(it, i))}</small>` : face;
  };
  const tileCls = (it, i) => `lw-tile ${group(it)}${run.busy.has(i) ? ' now' : ''}`;
  // The wall while they come in; with names once they're all in, or for one group.
  const named = () => finished() || !!V.filter;
  const shown = () => L.items.map((it, i) => i).filter((i) => !V.filter || group(L.items[i]) === V.filter);
  function wallHtml() {
    const ids = shown();
    const nm = named();
    const empty = { ok: finished() ? 'Nothing matched.' : 'Nothing matched yet.', ask: finished() ? 'Nothing left to choose.' : 'Nothing needs a look so far.', none: finished() ? 'Everything was found.' : 'Everything was found so far.' }[V.filter];
    return `<div class="lw-wall${nm ? ' named' : ''}" role="group" aria-label="Your titles">${ids.map((i, k) => `<button type="button" class="${tileCls(L.items[i], i)}" data-i="${i}" tabindex="${k ? -1 : 0}" aria-label="${H.esc(`${nameOf(L.items[i])}. ${stateText(L.items[i], i)}`)}">${tileIn(L.items[i], i, nm)}</button>`).join('') || `<p class="lw-empty">${empty}</p>`}</div>
      ${nm ? '' : '<section class="lw-found" aria-label="Just found"><h3>Just found</h3><ul data-found></ul></section>'}
      <footer class="lw-foot"><p>${finished() ? leftOut() + (L.upgrade ? 'Games without a match stay as they are. Click any game to change it.' : 'Games without a match are added by name only. Click any game to change it.') : 'You can close this window and keep using AllMyLife. If you close AllMyLife, it carries on next time.'}</p><span class="sp"></span><p>Games from <a href="https://rawg.io" target="_blank" rel="noopener noreferrer">RAWG</a></p><button type="button" class="link-btn" data-lw="discard">Discard this list…</button></footer>`;
  }
  // Why fewer games are added than are on the list.
  const leftOut = () => {
    const p = plan();
    const why = [p.have ? `${num(p.have)} already in Your library` : '', p.twice ? `${num(p.twice)} on the list under two names` : ''].filter(Boolean);
    return why.length && !L.upgrade ? `Not added again: ${why.join(', ')}. ` : '';
  };
  function tile(i) {
    const w = root();
    if (!w || !L || !L.items[i] || V.screen !== 'wall') return;
    const it = L.items[i];
    const el = $(`.lw-tile[data-i="${i}"]`, w);
    if (!el) {
      if (V.filter && group(it) === V.filter) regroup();
      return;
    }
    el.className = tileCls(it, i);
    el.innerHTML = tileIn(it, i, !!el.closest('.named'));
    el.setAttribute('aria-label', `${nameOf(it)}. ${stateText(it, i)}`);
    if (V.tip === el) tip(el);
  }
  // A group being looked at grows as titles come in: at most once a second, keeping the place.
  let regroupTimer = 0;
  function regroup() {
    if (regroupTimer) return;
    regroupTimer = setTimeout(() => {
      regroupTimer = 0;
      if (L && root() && V.screen === 'wall' && V.filter) redraw();
    }, 1000);
  }
  // The wall drawn again, with the scrolling and the keyboard where they were.
  function redraw() {
    const y = $('.lw-wall', root()).scrollTop;
    const a = document.activeElement;
    const sel = a && root().contains(a) ? (a.dataset.i ? `.lw-tile[data-i="${a.dataset.i}"]` : a.dataset.k ? `[data-k="${a.dataset.k}"]` : a.dataset.lw ? `[data-lw="${a.dataset.lw}"]` : '') : '';
    V.keepFocus = true;
    render();
    $('.lw-wall', root()).scrollTop = y;
    const back = sel && ($(sel, root()) || $('[data-acts] button:last-child', root()));
    if (back) back.focus({ preventScroll: true });
  }
  // The tiles as large as they can be with all of them in view, down to 38 px wide; then the wall scrolls.
  function size() {
    const el = root() && $('.lw-wall:not(.named)', root());
    if (!el || !el.clientWidth) return;
    const n = el.children.length;
    const W = el.clientWidth - 48;
    const Hh = el.clientHeight - 24;
    const gap = 4;
    let cols = 1;
    let row = 30;
    for (let w = 132; w >= 38; w -= 2) {
      cols = Math.max(1, Math.floor((W + gap) / (w + gap)));
      row = (((W + gap) / cols - gap) * 2) / 3; // as high as its stretched width asks for
      if (Math.ceil(n / cols) * (row + gap) - gap <= Hh) break;
    }
    el.style.setProperty('--cols', cols);
    el.style.setProperty('--row', `${Math.floor(row)}px`);
  }
  // The six newest, changing every 2 s however fast they come.
  function found() {
    const el = $('[data-found]', root());
    if (!el || (Date.now() - run.foundAt < 1900 && el.children.length)) return;
    const last = [];
    for (let i = L.items.length - 1; i >= 0 && last.length < 6; i--) if (L.items[i].st === 'ok' && L.items[i].pick.length === 1) last.unshift(i);
    const k = last.join();
    if (el.dataset.k === k) return;
    run.foundAt = Date.now();
    el.dataset.k = k;
    el.innerHTML = last.map((i) => `<li><span class="lw-face">${img(L.items[i].pick[0], 420)}</span><b dir="auto">${H.esc(nameOf(L.items[i]))}</b><small>${H.esc(L.items[i].pick[0].year || '')}</small></li>`).join('');
  }
  function tip(el) {
    const w = root();
    const t = w && $('.lw-tip', w);
    V.tip = el;
    if (!t) return;
    t.hidden = !el || !!el.closest('.named');
    if (t.hidden) return;
    const i = Number(el.dataset.i);
    t.innerHTML = `<b dir="auto">${H.esc(nameOf(L.items[i]))}</b><span>${H.esc(stateText(L.items[i], i))}</span>`;
    const a = el.getBoundingClientRect();
    const b = w.getBoundingClientRect();
    const x = Math.max(8, Math.min(b.width - t.offsetWidth - 8, a.left - b.left + a.width / 2 - t.offsetWidth / 2));
    const above = a.top - b.top - t.offsetHeight - 6;
    t.style.left = `${x}px`;
    t.style.top = `${above > 4 ? above : a.bottom - b.top + 6}px`;
  }

  // ── Screen 3: one question ─────────────────────────────────────────────
  const times = (n) => (n === 2 ? 'twice' : `${n} times`);
  const question = (it) => {
    if (V.search && V.search.games && V.search.games.length) return `Which one is ${q(said(it))}?`;
    if (it.why === 'failed' && lost(it)) return `RAWG couldn’t answer for ${q(said(it))}`;
    if (lost(it)) return `No match for ${q(said(it))}`;
    if (V.search) return `Find ${q(said(it))}`;
    if (it.why === 'same') return `Is ${q(said(it))} the same game as ${q(said(L.items[it.twin]))}?`;
    if (it.n > 1) return `${q(said(it))} is on your list ${times(it.n)}. Which did you play?`;
    if (!it.asked) return `Is this the right ${q(said(it))}?`;
    return it.why === 'similar' || it.opts.length < 2 ? `Is ${q(said(it))} ${it.opts.length < 2 ? 'this game' : 'one of these'}?` : `Which ${q(said(it))} did you play?`;
  };
  const optList = (it) => (V.search ? V.search.games || [] : it.opts.length ? it.opts : it.pick);
  function askHtml() {
    const it = L.items[V.i];
    const games = optList(it);
    const asked = L.items.filter((x) => x.asked);
    const at = asked.indexOf(it) + 1;
    const multi = V.search ? null : V.multi;
    const cards = games.map((g, k) => {
      const on = multi ? multi.has(g.id) : !V.search && it.st === 'ok' && it.pick.some((x) => x.id === g.id);
      return `<button type="button" class="lw-opt${on ? ' on' : ''}" data-lw="pick" data-id="${g.id}" aria-pressed="${on}"><span class="lw-face">${img(g, games.length > 3 ? 420 : 0)}${on ? `<em>${ICON.ok}</em>` : ''}</span><span class="lw-what"><kbd>${k + 1}</kbd><span><b dir="auto">${H.esc(R().tidy(R().unyear(g.title)))}</b><small>${H.esc([g.year || 'Year unknown', window.LLTitles.platformsText(g.platforms)].filter(Boolean).join(' · '))}</small></span></span></button>`;
    }).join('');
    const acts = ['<button type="button" class="btn" data-lw="back">Back</button>'];
    if (it.why === 'same' && !V.search) acts.push('<button type="button" class="btn primary" data-lw="same">Same game, add it once</button>');
    else if (multi) acts.push(`<button type="button" class="btn primary" data-lw="these"${multi.size ? '' : ' disabled'}>${multi.size > 1 ? `Use these ${multi.size}` : 'Use this one'}</button>`);
    else if (games.length > 1 && !V.search) acts.push('<button type="button" class="btn" data-lw="multi">I played more than one</button>');
    if (V.search) acts.push('<button type="button" class="btn" data-lw="keep">Keep the name only</button>');
    else acts.push(`<button type="button" class="btn" data-lw="none">${it.why === 'same' ? 'A different game' : 'None of these, search…'}</button>`);
    if (it.st === 'ask') acts.push('<button type="button" class="btn" data-lw="skip">Skip for now</button>');
    const hint = multi ? 'Pick every version you played.' : it.st === 'ask' && !L.upgrade ? 'You can come back to a skipped title. If you don’t, it’s added by name only.' : '';
    return `<div class="lw-ask">
        <p class="lw-at">${at && !V.single ? `${num(at)} of ${num(asked.length)}${finished() ? '' : ' so far'}` : ''}</p>
        <h3 class="lw-q" tabindex="-1" dir="auto">${question(it)}</h3>
        ${V.search ? `<form class="lw-search" role="search"><input type="search" data-q aria-label="Search RAWG" value="${H.esc(V.search.q)}" autocomplete="off" spellcheck="false"><button type="submit" class="btn primary">Search RAWG</button></form>` : ''}
        ${V.search && !cards ? `<p class="lw-empty" role="status">${V.search.busy ? 'Searching…' : V.search.bad || (V.search.games ? 'No games found. Try fewer words.' : 'It may be under another name on RAWG. Try that, or part of the name.')}</p>` : `<div class="lw-opts n${Math.min(5, games.length)}" role="group" aria-label="Choices">${cards}</div>`}
        <div class="lw-answers">${acts.join('')}</div>
        <p class="lw-hint">${hint}</p>
      </div>
      <div class="lw-strip" data-strip aria-hidden="true"></div>`;
  }
  // The whole list as one strip: a mark per title, the open question marked.
  function strip() {
    const el = $('[data-strip]', root());
    if (!el) return;
    const n = L.items.length;
    const d = { wait: '', ok: '', none: '', ask: '' };
    const w = 1000 / n;
    const b = (w * (n > 300 ? 0.7 : 0.8)).toFixed(2);
    L.items.forEach((it, i) => {
      const g = group(it);
      const h = g === 'ask' ? 26 : g === 'ok' ? 16 : g === 'none' ? 10 : 4;
      d[g] += `M${(i * w).toFixed(2)} ${30 - h}h${b}V30h-${b}z`;
    });
    el.innerHTML = `<div><svg viewBox="0 0 1000 30" preserveAspectRatio="none">${Object.entries(d).map(([k, x]) => (x ? `<path class="${k}" d="${x}"/>` : '')).join('')}</svg><i style="left:${((V.i + 0.5) / n) * 100}%"></i></div>`;
  }
  function goAsk(i, { single = false, back = false } = {}) {
    if (aux) aux.abort();
    if (V.screen === 'ask' && !back && V.i >= 0) V.trail.push(V.i);
    const it = L.items[i];
    const many = it.opts.length > 1 && (it.n > 1 || it.pick.length > 1);
    Object.assign(V, { screen: 'ask', i, single, search: lost(it) ? { q: it.line, games: null, busy: false, bad: '' } : null, multi: many ? new Set((it.st === 'ok' ? it.pick : []).map((g) => g.id)) : null });
    render();
    if (it.st === 'ok' && it.opts.length < 2) others(i); // a settled game has no other choices yet
  }
  let aux = null; // the open question's own lookup: it ends with the question
  async function others(i) {
    const it = L.items[i];
    aux = new AbortController();
    let more = [];
    try {
      more = R().options(it, (await ask(it.line, false, aux.signal)) || []);
    } catch {
      return; // the one it has still shows, and "None of these" searches
    }
    it.opts = [...it.pick, ...more.filter((g) => !it.pick.some((p) => p.id === g.id))].slice(0, 5);
    save();
    if (!L || L.items[i] !== it || V.screen !== 'ask' || V.i !== i || V.search || !root()) return;
    const a = document.activeElement;
    const act = a && a.dataset && root().contains(a) ? a.dataset.lw : '';
    V.keepFocus = !!act;
    render();
    const el = act && $(`[data-lw="${act}"]`, root());
    if (el) el.focus({ preventScroll: true });
  }
  // After an answer: the next open question after this one, then any before it; none left: the wall.
  function next() {
    untwin(L.items);
    save(0);
    if (V.single) return toWall();
    const n = L.items.length;
    for (let k = 1; k < n; k++) {
      const x = L.items[(V.i + k) % n];
      if (x.st === 'ask' && !x.skipped) return goAsk((V.i + k) % n);
    }
    toWall();
  }
  function toWall() {
    if (aux) aux.abort();
    const i = V.i;
    Object.assign(V, { screen: 'wall', trail: [], search: null, multi: null, single: false, keepFocus: true });
    render();
    const el = $(`.lw-tile[data-i="${i}"]`, root()) || $('.lw-tile', root());
    if (!el) return $('.lw-group', root()).focus();
    roam(el);
    el.scrollIntoView({ block: 'center' });
    tip(null);
  }
  function answer(games) {
    const it = L.items[V.i];
    if (V.search || !it.opts.length) it.opts = [...games, ...it.opts.filter((o) => !games.some((g) => g.id === o.id))].slice(0, 5);
    Object.assign(it, { st: 'ok', pick: games, why: it.why === 'pair' && games.every((g) => it.pick.some((p) => p.id === g.id)) ? 'pair' : 'chosen' });
    delete it.skipped;
    next();
  }
  async function searchFor(text) {
    if (!text.trim()) return;
    const s = { q: text.trim(), busy: true, games: null, bad: '' }; // a new one each time: a slower, older answer finds itself replaced
    V.search = s;
    render();
    try {
      const r = await fetch(`/api/titles/list?term=${encodeURIComponent(s.q)}`);
      const d = await r.json();
      if (r.ok && Array.isArray(d.games)) s.games = d.games.map(cleanGame).filter(Boolean).slice(0, 5);
      else s.bad = d.missing ? 'RAWG isn’t connected any more. Add your key in Settings.' : d.error === 'key' ? 'RAWG didn’t accept your key. Check it in Settings.' : 'RAWG isn’t answering right now. Try again in a moment.';
    } catch {
      s.bad = 'Couldn’t reach RAWG. Check your internet connection.';
    }
    s.busy = false;
    if (root() && V.search === s) render();
  }

  // ── Clicks and keys ────────────────────────────────────────────────────
  async function onClick(e) {
    const t = e.target.closest('.lw-tile');
    if (t) {
      const i = Number(t.dataset.i);
      const it = L.items[i];
      if (it.st === 'wait') return;
      V.trail = [];
      return goAsk(i, { single: it.st !== 'ask' });
    }
    const b = e.target.closest('[data-lw]');
    if (!b || b.disabled) return;
    const act = b.dataset.lw;
    const it = L && L.items[V.i];
    if (act === 'close') H.closeModal();
    else if (act === 'file') $('input[type=file]', root()).click();
    else if (act === 'start') {
      const p = typed();
      if (p.lines) start(p.titles, V.upgrade ? '' : V.name, !!V.upgrade);
    } else if (act === 'plain') {
      const p = typed();
      if (p.lines) finish(plan(p.titles.map((x) => ({ ...x, st: 'plain', pick: [] }))));
    } else if (act === 'filter') {
      V.filter = V.filter === b.dataset.k && V.screen === 'wall' ? '' : b.dataset.k;
      Object.assign(V, { screen: 'wall', search: null, multi: null, keepFocus: true });
      render();
      $(`[data-k="${b.dataset.k}"]`, root()).focus();
    } else if (act === 'pause') pause(true);
    else if (act === 'resume') pause(false);
    else if (act === 'retry') {
      for (const x of L.items) if (x.why === 'failed' && x.st === 'none') Object.assign(x, { st: 'wait', why: '' });
      Object.assign(V, { screen: 'wall', search: null, multi: null });
      render();
      work();
    } else if (act === 'rest') {
      for (const x of L.items) if (x.st === 'wait') x.st = 'plain';
      if (run.ctrl) run.ctrl.abort();
      Object.assign(run, { stopped: '', trouble: null });
      L.paused = false;
      save(0);
      render();
    } else if (act === 'choose') {
      V.trail = [];
      const i = L.items.findIndex((x) => x.st === 'ask' && !x.skipped);
      if (i >= 0) goAsk(i);
    } else if (act === 'wall') toWall();
    else if (act === 'add') {
      const n = open();
      if (n) {
        const ok = await H.confirmBox(L.upgrade ? 'Update the games now?' : 'Add the list now?', L.upgrade ? `${count(n, 'title still needs', 'titles still need')} a look and will stay as ${n === 1 ? 'it is' : 'they are'}.` : `${count(n, 'title still needs', 'titles still need')} a look. ${n === 1 ? 'It’s' : 'They’re'} added by name only, and you can look ${n === 1 ? 'it' : 'them'} up later from Your library.`, addLabel(plan()), false);
        if (!ok) return show();
      }
      finish(plan());
    } else if (act === 'discard') {
      const ok = await H.confirmBox('Discard this list?', 'What was found so far is forgotten. Your library and your file stay as they are.', 'Discard list');
      if (!ok) return show();
      drop();
    } else if (act === 'back') {
      if (V.search && !lost(it)) {
        V.search = null;
        render();
      } else if (V.trail.length) goAsk(V.trail.pop(), { back: true });
      else toWall();
    } else if (act === 'multi') {
      V.multi = new Set((it.st === 'ok' ? it.pick : []).map((g) => g.id));
      render();
    } else if (act === 'pick') {
      const g = optList(it).find((x) => x.id === b.dataset.id);
      if (!g) return;
      if (!V.search && it.why === 'same') {
        it.st = 'same';
        return next();
      }
      if (!V.multi || V.search) return answer([g]);
      if (!V.multi.delete(g.id)) V.multi.add(g.id);
      V.keepFocus = true;
      render();
      $(`.lw-opt[data-id="${g.id}"]`, root()).focus({ preventScroll: true });
    } else if (act === 'these') answer(optList(it).filter((g) => V.multi.has(g.id)));
    else if (act === 'same') {
      it.st = 'same';
      next();
    } else if (act === 'none') {
      V.search = { q: it.line, games: null, busy: false, bad: '' };
      render();
      $('[data-q]', root()).select();
    } else if (act === 'keep') {
      Object.assign(it, { st: 'plain', pick: [] });
      delete it.skipped;
      next();
    } else if (act === 'skip') {
      it.skipped = true;
      next();
    }
  }
  const roam = (el) => {
    $$('.lw-tile[tabindex="0"]', root()).forEach((x) => { x.tabIndex = -1; });
    el.tabIndex = 0;
    el.focus({ preventScroll: true });
  };
  function onKey(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (V.screen === 'ask' && /^[1-5]$/.test(e.key) && !e.repeat && !e.target.matches('input')) {
      const b = $$('.lw-opt', root())[Number(e.key) - 1];
      if (b) {
        e.preventDefault();
        b.click();
      }
      return;
    }
    const t = e.target.closest('.lw-tile');
    if (!t) return;
    const all = $$('.lw-tile', root());
    const i = all.indexOf(t);
    const cols = Math.max(1, all.filter((x) => x.offsetTop === all[0].offsetTop).length);
    const to = { ArrowRight: i + 1, ArrowLeft: i - 1, ArrowDown: i + cols, ArrowUp: i - cols, Home: 0, End: all.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    if (!all[to]) return;
    all[to].scrollIntoView({ block: 'nearest' });
    roam(all[to]);
  }
  let typing = 0;
  function onInput(e) {
    if (!e.target.matches('[data-text]')) return;
    V.text = e.target.value;
    V.problem = '';
    clearTimeout(typing);
    typing = setTimeout(side, 200);
  }
  function onSubmit(e) {
    if (!e.target.matches('.lw-search')) return;
    e.preventDefault();
    searchFor($('[data-q]', e.target).value);
  }

  let ready = Promise.resolve();
  function init(host) {
    H = host;
    const el = $('#listPill');
    if (el) el.addEventListener('click', () => openWindow());
    ready = H.server() ? load() : Promise.resolve();
    ready.then(() => {
      pill();
      work();
      free();
    });
  }

  window.LLListUI = {
    init,
    open: () => openWindow(),
    upgrade: () => openWindow({ upgrade: true }),
    plainGames,
    // Start over: any list goes, another window's too (its next save is refused).
    forget: () => {
      const list = L || done;
      letGo();
      done = null;
      ready.then(() => {
        letGo();
        if (H.server()) erase(list, true);
      });
    },
    flush,
    plan: (items) => plan(items), // and here
    state: () => ({ list: L, view: V, run }), // the tests look here
  };
})();
