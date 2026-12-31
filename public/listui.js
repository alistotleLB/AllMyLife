/* AllMyLife: adding a list of titles to Entertainment Library (window.LLListUI; docs/mockups/title-import/plan.md).
 * A window over the app: paste or choose a list, watch every title being looked up (the wall), pick when
 * it isn't sure (one question at a time), look it all over, then add everything in one Undo step.
 * listimport.js reads the list and matches games, listfilms.js matches movies and series; the server asks RAWG
 * and TMDB (/api/titles/list, names, known, details) and keeps the progress (/api/list-import), so closing
 * AllMyLife loses nothing. Nothing touches the timeline before "Add to library".
 * app.js hands over what it shares in init(). */
(function () {
  'use strict';

  let H = null; // from app.js
  const R = () => window.LLList;
  const WORKERS = 5; // titles looked up at once
  const RETRY = [3, 6, 12, 30, 60]; // seconds before asking again when the service can't be reached

  // What a list can hold. 'film': movies and series on one list, each title looked for in both.
  const KINDS = {
    movie: { chip: 'Movies', of: 'movies', n: ['movie', 'movies'], in: ['movie'], key: 'tmdb', service: 'TMDB', did: 'watch', eg: 'Spirited Away\nDune (2021)\nThe Godfather Part 2\nParasite' },
    series: { chip: 'Series', of: 'series', n: ['series', 'series'], in: ['series'], key: 'tmdb', service: 'TMDB', did: 'watch', eg: 'Breaking Bad\nThe Crown S02\nFriends\nFargo (2014)' },
    film: { chip: 'Movies and series', of: 'movies and series', n: ['title', 'titles'], in: ['movie', 'series'], key: 'tmdb', service: 'TMDB', did: 'watch', eg: 'Movies\nDune (2021)\nSeries\nThe Crown S02' },
    game: { chip: 'Games', of: 'games', n: ['game', 'games'], in: ['game'], key: 'rawg', service: 'RAWG', did: 'play', eg: 'Celeste\nHollow Knight\nGod of War (2018)\nPortal 2' },
  };
  const DATABASE = { tmdb: 'the movie and series database', rawg: 'the games database' };

  // The list, saved as it goes: { version, id, kind, name, upgrade, paused, dates, items }.
  // dates: put them on the timeline too, on their release dates (2.10.0; off unless you say so).
  // kind: one of KINDS. item: { line, year, n, kind?, as?, rec?, st, why, opts, pick, det?, skipped, asked, twin }
  // kind: what a heading in the list says it is; as: what it is added as when it has no match ('movie', 'series');
  // means: the title a misspelled line was read as. det: TMDB's details by id, for the ones picked. A movie's or series' id here is "movie:27205", "series:1396".
  // st: wait · ok (pick: the games) · ask (opts) · none · plain (kept without details) · same (as `twin`)
  let L = null;
  const V = { screen: 'add', filter: '', i: -1, multi: null, search: null, trail: [], single: false, tip: null, text: '', name: '', file: null, problem: '', kind: '', upgrade: null, keys: null, keepFocus: false };
  const run = { on: false, ctrl: null, busy: new Set(), stamps: [], trouble: null, stopped: '', tick: 0, foundAt: 0, lastOk: 0, unsaved: false };
  let mine = false; // this window holds the list (two windows never look up the same one)
  let broken = false; // the kept list couldn't be read just now
  let strange = false; // the kept list is another version's, or damaged: left alone until you say so

  const F = () => window.LLFilms;
  const K = () => KINDS[(L && L.kind) || V.kind] || KINDS.game;
  const films = (kind = (L && L.kind) || V.kind) => kind === 'movie' || kind === 'series' || kind === 'film';
  const parse = (text) => (films(V.kind) ? F() : R()).parse(text);
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const root = () => $('#modalCard .lw');
  const num = (n) => H.fmtInt(n);
  const count = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;
  const some = (n) => count(n, ...K().n); // "12 games", "1 movie"
  // A list of movies with series under a heading: "3 titles", not "3 movies".
  const mixed = (list, kind) => films(kind) && list.some((x) => x.kind && x.kind !== kind);
  const someOf = (n, mix) => (mix ? count(n, 'title', 'titles') : some(n));
  const q = (s) => `“${H.esc(s)}”`;
  const ICON = {
    ok: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m4.5 10.5 3.6 3.6 7.4-8"/></svg>',
    ask: '<b aria-hidden="true">?</b>',
    none: '<b aria-hidden="true">–</b>',
    pad: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.5 7h9a4.5 4.5 0 0 1 4.4 5.5l-.8 3.6a2.4 2.4 0 0 1-4.1 1.1L14 15h-4l-2 2.2a2.4 2.4 0 0 1-4.1-1.1l-.8-3.6A4.5 4.5 0 0 1 7.5 7Z"/><path d="M8 10v3M6.5 11.5h3"/></svg>',
    film: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="3.5" width="16" height="17" rx="2"/><path d="M8 3.5v17M16 3.5v17M4 8h4M4 12h4M4 16h4M16 8h4M16 12h4M16 16h4"/></svg>',
  };
  // RAWG keeps each picture in several sizes: 200 px wide for the wall, 420 for cards. TMDB's posters: 185 and 342.
  const pic = (g, size) => {
    const u = (g && window.LLTitles.coverOf(g.cover)) || '';
    if (/image\.tmdb\.org/.test(u)) return u.replace(/\/t\/p\/w\d+\//, `/t/p/${size === 200 ? 'w185' : 'w342'}/`);
    return size && u ? u.replace('/media/crop/600/400/', `/media/resize/${size}/-/`) : u;
  };
  const noPic = () => `<span class="lw-nopic">${films() ? ICON.film : ICON.pad}</span>`;
  const img = (g, size) => (pic(g, size) && navigator.onLine !== false ? `<img alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" src="${H.esc(pic(g, size))}">` : noPic());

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
  // While titles come in: every 1.5 s, a long list less often (5,000 titles are about 5 MB each time). An answer by hand: at once.
  const pace = () => Math.max(1500, L ? L.items.length * 3 : 0);
  let answers = 0; // given by hand here, and how many of them are in the file
  let safe = 0;
  function save(soon = pace()) {
    if (saveTimer && soon) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = 0;
      put();
    }, soon);
  }
  // One save after another; a failed one is tried again (and the window says so) until it works.
  const ME = Math.random().toString(36).slice(2); // this window: its own save isn't another window's, even if the answer to it got lost
  const revs = new WeakMap(); // a list → the revision it was last read or saved at
  const where = (id, rev) => `/api/list-import?id=${id}&rev=${rev ?? 0}&by=${ME}`;
  // Details can be looked up again later, so they are left out before a list gets too big to keep (the server takes 24 MB).
  const KEEP_MAX = 22 * 1024 * 1024;
  function bodyOf(list) {
    const body = JSON.stringify(list);
    return body.length * 3 < KEEP_MAX || new Blob([body]).size < KEEP_MAX ? body : JSON.stringify({ ...list, items: list.items.map(({ det, ...x }) => x) });
  }
  function put() {
    const list = L;
    if (!list) return saving;
    saving = saving.then(async () => {
      if (L !== list) return; // done with in the meantime
      const was = run.unsaved;
      const given = answers;
      try {
        const r = await fetch(`${where(list.id, revs.get(list))}${revs.has(list) ? '' : '&start=1'}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: bodyOf(list) });
        if (r.status === 409) {
          await r.text();
          if (L === list) taken();
          return;
        }
        if (!r.ok) throw new Error(`the server answered ${r.status}`);
        revs.set(list, (await r.json()).rev);
        if (L === list) {
          run.unsaved = false;
          safe = given;
        }
      } catch {
        if (L === list) {
          run.unsaved = true;
          save(5000);
        }
      }
      if (run.unsaved !== was) tick();
    });
    return saving;
  }
  // The file goes, if it is still this list's; `any` (Start over): whatever is there. One that can't be deleted
  // just now is remembered: the next look at the file deletes it, unless another window has carried it on since.
  const GONE = 'allmylife-list-gone'; // kept over a restart too
  const TRIED = 'allmylife-list-tried';
  const recall = (k) => {
    try {
      const v = JSON.parse(localStorage.getItem(k));
      return Array.isArray(v) ? v : [];
    } catch {
      return [];
    }
  };
  const remember = (k, v) => {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch { /* only until the window closes, then */ }
  };
  const gone = new Map(recall(GONE).filter((x) => Array.isArray(x) && typeof x[0] === 'string')); // a list's id → the revision it was done with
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
          if (r.ok || r.status === 409) return remember(GONE, []);
        } catch { /* try again */ }
        await new Promise((r) => setTimeout(r, 1000));
      }
      remember(GONE, [...gone]);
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
    const all = Promise.resolve(adding).then(() => {
      if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = 0;
        put();
      }
      return saving;
    });
    // false: the newest answers aren't in the file.
    return Promise.race([all.then(() => !L || !run.unsaved), new Promise((r) => setTimeout(() => r(!L && !done), 3000))]);
  };
  // One of a service's answers. From the server a movie's id is TMDB's number; here it says its kind too.
  // A kept game has no kind: '' then, never left out (films() would go by what is chosen in the window).
  const cleanGame = (g) => (films((g && g.kind) || '') ? cleanFilm(g) : g && typeof g === 'object' && /^\d{1,12}$/.test(g.id) && typeof g.title === 'string' && g.title ? { id: String(g.id), slug: typeof g.slug === 'string' ? g.slug : '', title: g.title.slice(0, 200), year: yearOf(g.year), released: window.LLTitles.dayOf(g.released), platforms: (Array.isArray(g.platforms) ? g.platforms : []).filter((p) => typeof p === 'string').slice(0, 12), cover: window.LLTitles.coverOf(g.cover) || '', added: numOf(g.added) } : null);
  const cleanFilm = (g) => {
    const [, of, id] = /^(?:(movie|series):)?(\d{1,12})$/.exec(g.id) || [];
    if (!id || (of && of !== g.kind) || typeof g.title !== 'string' || !g.title || g.kind === 'film') return null;
    return { id: `${g.kind}:${id}`, kind: g.kind, title: g.title.slice(0, 200), ...(typeof g.original === 'string' && g.original ? { original: g.original.slice(0, 200) } : {}), year: yearOf(g.year), released: window.LLTitles.dayOf(g.released), cover: window.LLTitles.coverOf(g.cover) || '', added: numOf(g.added) };
  };
  // TMDB's details of a pick: only what LLTitles.record takes, each the right shape.
  const cleanDet = (d) => {
    if (!d || typeof d !== 'object') return null;
    const out = {};
    for (const k of ['by', 'imdb', 'synopsis', 'backdrop', 'endYear']) if (typeof d[k] === 'string' && d[k]) out[k] = d[k].slice(0, 1500);
    for (const k of ['length', 'seasons']) if (Number.isInteger(d[k]) && d[k] > 0 && d[k] < 2000) out[k] = d[k];
    if (d.ongoing === true) out.ongoing = true;
    out.cast = (Array.isArray(d.cast) ? d.cast : []).filter((x) => typeof x === 'string').slice(0, 20);
    return out;
  };
  const isFilm = (k) => k === 'movie' || k === 'series';
  // Where a line is looked for: the list's kinds, and what its heading says ("Series" on a list of movies).
  const inOf = (it) => [...new Set([...K().in, ...(films() && it && isFilm(it.kind) ? [it.kind] : [])])];
  const numOf = (v) => (typeof v === 'number' || typeof v === 'string' ? Number(v) || 0 : 0); // never an object: it may not become a number
  const yearOf = (v) => ((typeof v === 'string' || typeof v === 'number') && /^\d{4}$/.test(v) ? String(v) : '');
  // A saved list, checked; null when it isn't one.
  function cleanList(d) {
    if (!d || typeof d !== 'object' || d.version !== 1 || typeof d.id !== 'string' || !/^[\w-]{1,60}$/.test(d.id) || !Object.hasOwn(KINDS, d.kind) || !Array.isArray(d.items)) return null;
    const games = (v, own) => (Array.isArray(v) ? v : []).map(cleanGame).filter((g) => g && (films(d.kind) ? KINDS[d.kind].in.includes(g.kind) || g.kind === own : !g.kind)).slice(0, 8);
    const items = d.items.slice(0, R().TITLES).filter((x) => x && typeof x.line === 'string' && x.line.trim()).map((x) => {
      const it = { line: R().clip(x.line), year: yearOf(x.year), n: Math.max(1, Math.min(99, Math.round(numOf(x.n)) || 1)), st: ['ok', 'ask', 'none', 'plain', 'same'].includes(x.st) ? x.st : 'wait', why: typeof x.why === 'string' ? x.why : '', opts: games(x.opts, x.kind), pick: games(x.pick, x.kind) };
      if (typeof x.rec === 'string') it.rec = x.rec;
      if (typeof x.means === 'string' && x.means) it.means = x.means.slice(0, 200);
      if (films(d.kind)) {
        if (isFilm(x.kind)) it.kind = x.kind;
        it.as = isFilm(x.as) ? x.as : d.kind === 'series' ? 'series' : 'movie';
        for (const g of it.pick) {
          const det = x.det && typeof x.det === 'object' && Object.hasOwn(x.det, g.id) && cleanDet(x.det[g.id]);
          if (det) it.det = { ...it.det, [g.id]: det };
        }
      }
      if (x.skipped === true) it.skipped = true;
      if (x.asked === true) it.asked = true;
      if (Number.isInteger(x.twin)) it.twin = x.twin;
      if ((it.st === 'ok' && !it.pick.length) || (it.st === 'ask' && !it.opts.length)) it.st = 'wait';
      return it;
    });
    untwin(items);
    return items.length ? { version: 1, id: d.id, kind: d.kind, name: typeof d.name === 'string' ? d.name.slice(0, 120) : '', upgrade: d.upgrade === true, paused: d.paused === true, ...(d.dates === true ? { dates: true } : {}), items } : null;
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
    strange = false;
    try {
      const r = await fetch('/api/list-import');
      if (r.status === 200) {
        const d = await r.json();
        try {
          L = cleanList(d.list);
        } catch (e) {
          console.error(e);
          L = null;
        }
        if (L) revs.set(L, d.rev);
        else strange = true;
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
  // One question to the server. Waits out a limit or a lost connection for as long as it takes (the window says
  // so); a key that is gone or refused stops the list. null: the service answers others, but not this one.
  // `take(data)`: what is wanted from the answer, or undefined when it isn't there. `once`: not worth waiting for.
  async function call(url, take, signal, once = false) {
    const began = Date.now();
    for (let bad = 0; ; ) {
      while (!once && run.trouble && run.trouble.until > Date.now()) await wait(Math.min(1000, run.trouble.until - Date.now() + 20), signal);
      let res = null;
      let data = null;
      try {
        res = await fetch(url, { signal });
        data = await res.json();
      } catch (e) {
        if (e.name === 'AbortError') throw e;
      }
      const got = res && res.ok && data && !data.missing ? take(data) : undefined;
      if (got !== undefined) {
        run.lastOk = Date.now();
        if (run.trouble) {
          run.trouble = null;
          tick();
        }
        return got;
      }
      const kind = (data && data.error) || 'network';
      if (kind === 'slow') {
        await wait(Math.max(200, Math.min(61000, Number(data.retryIn) || 2000)), signal);
        continue;
      }
      if (once) return null;
      if (data && data.missing) throw Object.assign(new Error('no key'), { stop: 'nokey' });
      if (kind === 'key') throw Object.assign(new Error('key refused'), { stop: 'key' });
      if (kind === 'short') return [];
      if (kind === 'server' && ++bad >= 3 && (run.lastOk > began || bad >= 8)) return null;
      // Five titles fail together when the connection goes: that is one failure, not five.
      if (!run.trouble || run.trouble.until <= Date.now()) {
        const tries = run.trouble ? run.trouble.tries + 1 : 0;
        run.trouble = { kind, tries, until: Date.now() + RETRY[Math.min(tries, RETRY.length - 1)] * 1000 };
        tick();
      }
    }
  }
  const listOf = (k) => (d) => (Array.isArray(d[k]) ? d[k].map(cleanGame).filter(Boolean) : undefined);
  const ask = (term, precise, signal) => call(`/api/titles/list?term=${encodeURIComponent(term)}${precise ? '&precise=1' : ''}`, listOf('games'), signal);
  // The line is this title's own name, give or take a year, a season or a note.
  const isName = (it, g) => F().read(it.line, '').some((r) => F().like(r.t, g.title) === 2);
  const lang = () => `lang=${encodeURIComponent(window.LLTitles.lang())}`;
  const bare = (g) => g.id.split(':').pop();
  const askFilms = (kind, term, year, signal) => call(`/api/titles/list?kind=${kind}&${lang()}&term=${encodeURIComponent(term)}${year ? `&year=${year}` : ''}`, listOf('titles'), signal);
  // The same question is asked once per list: lines share words, and one line is read in several ways.
  const asked = new Map();
  function once(key, get) {
    if (!asked.has(key)) {
      const p = get();
      asked.set(key, p);
      if (asked.size > 3000) asked.delete(asked.keys().next().value);
      const forget = () => { if (asked.get(key) === p) asked.delete(key); }; // not answered: asked again next time
      p.then((v) => v || forget(), forget);
    }
    return asked.get(key);
  }
  let known = null; // the best known titles, once a line needs them (one answer, however many lines wait for it)
  function bestKnown(signal) {
    if (!known) {
      const p = known = call(`/api/titles/known?${lang()}`, listOf('titles'), signal).then((d) => (d && d.length ? d : null));
      const forget = () => { if (known === p) known = null; };
      p.then((d) => d || forget(), forget);
    }
    return known;
  }
  async function find(it, signal) {
    if (films(L.kind)) return findFilm(it, signal);
    let games = await ask(it.line, false, signal);
    if (!games) return { st: 'none', why: 'failed' }; // RAWG had a problem: not the same as "not found"
    let d = R().decide(it, games);
    if (R().doubtful(d)) {
      const more = [await ask(it.line, true, signal)];
      for (const v of R().variants(it.line)) more.push(await ask(v, false, signal));
      games = games.concat(...more.filter(Boolean));
      d = R().decide(it, games);
      if (d.st !== 'ask' && more.includes(null)) return { st: 'none', why: 'failed' }; // half an answer is none: a namesake may be in the other half
    }
    return d;
  }
  async function findFilm(it, signal) {
    let failed = false;
    const or = (v) => {
      if (!v) failed = true;
      return v || [];
    };
    const api = {
      search: async (kind, term, year) => or(await once(`${kind}|${year || ''}|${term}`, () => askFilms(kind, term, year, signal))),
      alts: async (g) => or(await once(g.id, () => call(`/api/titles/names?kind=${g.kind}&id=${bare(g)}`, (x) => (Array.isArray(x.names) ? x.names : undefined), signal))),
      known: async () => or(await bestKnown(signal)),
    };
    const d = await F().find(it, K().in, api);
    // Half an answer is none: the movies came and the series didn't, so a sure one may have a namesake.
    if (failed && d.st !== 'ask') return { st: 'none', why: 'failed' };
    // One that is in your Entertainment Library as a movie, and is found as a series (or the other way round): asked about when
    // there is one of its own kind too.
    if (it.rec && d.st === 'ok' && d.pick.kind !== it.as) {
      const own = await F().find({ ...it, kind: it.as }, K().in, api);
      if (failed) return { st: 'none', why: 'failed' };
      const same = (own.pick ? [own.pick] : own.opts || []).filter((g) => g.added >= 20 && isName(it, g));
      if (same.length) return { st: 'ask', why: 'versions', opts: [d.pick, ...same].slice(0, 5) };
    }
    return d;
  }
  // The details of a movie or series that is picked (length, seasons, synopsis…), so it is whole when it is added.
  // Not waited for when TMDB has trouble: the app looks up what is missing later (`needsDetails`).
  let life = new AbortController(); // ends with the list
  async function fill(it, signal = life.signal) {
    if (!films() || it.st !== 'ok') return;
    for (const g of it.pick) {
      if (it.det && it.det[g.id]) continue;
      const d = await call(`/api/titles/details?list=1&kind=${g.kind}&id=${bare(g)}&${lang()}`, cleanDet, signal, true);
      if (d && it.pick.some((x) => x.id === g.id)) {
        it.det = { ...it.det, [g.id]: d };
        save();
      }
    }
  }
  const fillSoon = (it) => fill(it).catch(() => {}); // after an answer by hand; ended with the list
  function settle(i, d) {
    const it = L.items[i];
    it.why = d.why || '';
    if (d.means) it.means = d.means;
    it.opts = d.opts || [];
    it.pick = d.pick ? [d.pick] : [];
    it.st = d.st;
    // Two lines that came out as one game ("Hades 2" and "Hades II") are asked about.
    if (it.st === 'ok' && it.why !== 'pair') {
      const j = L.items.findIndex((x, n) => n !== i && x.st === 'ok' && x.why !== 'pair' && x.pick.some((g) => g.id === d.pick.id));
      // Movies and series: "The Crown S01" and "The Crown S02" are plainly one series, so that isn't a question.
      const plainly = films() && it.why !== 'spelling' && j >= 0 && L.items[j].why !== 'spelling' && !L.items[j].rec && !it.rec;
      if (j >= 0) Object.assign(it, { st: plainly ? 'same' : 'ask', why: 'same', twin: j, opts: it.pick, pick: [] });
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
          run.stamps.push(Date.now());
          if (run.stamps.length > 60) run.stamps.shift();
          save();
          tile(i);
          tick();
          await fill(list.items[i], signal);
        } catch (e) {
          if (e.name === 'AbortError') return;
          if (e.stop) {
            run.stopped = e.stop;
            run.ctrl.abort();
            return;
          }
          console.error(e); // a fault of ours: this title can be tried again, the rest goes on
          if (L !== list) return;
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
      if (!root()) H.toast(open() ? `Your ${K().of} are looked up. ${count(open(), 'title needs', 'titles need')} a look` : `Your ${K().of} are looked up`, { label: 'Open', fn: showSafe });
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
      return `${run.trouble.kind === 'network' ? `Can’t reach ${K().service}` : `${K().service} is busy`}. Trying again in ${s} s`;
    }
    const s = run.stamps;
    if (s.length < 8) return 'Looking them up…';
    const rate = s.length / Math.max(1, s[s.length - 1] - s[0]);
    const min = tally().wait / rate / 60000;
    return min < 0.8 ? 'less than a minute left' : `about ${count(Math.round(min), 'minute', 'minutes')} left`;
  };

  // ── What would be added ────────────────────────────────────────────────
  // { adds: [{ title, year, g }], updates: [{ rec, title, g }], have, twice }: new games, plain ones that get
  // their details, how many are in your Entertainment Library already, and how many are on this list under another line.
  // `there`: the ones in your Entertainment Library already, [{ rec, g }], for the switch (they may have no date yet).
  function plan(items = L.items, kind = (L && L.kind) || 'game') {
    const D = H.data();
    const held = new Set(D.events.flatMap((e) => e.titles || []));
    const games = (D.titles || []).filter((t) => (films(kind) ? isFilm(t.kind) : t.kind === 'game') && held.has(t.id));
    const out = { adds: [], updates: [], have: 0, twice: 0, there: [] };
    const seen = new Set();
    const isThere = (t, g) => {
      if (!t || seen.has(t.id)) return;
      seen.add(t.id);
      out.there.push({ rec: t.id, g });
    };
    // Names are compared within a kind: the movie Fargo isn't the series. `as`: what a line without a match is.
    const key = (title, k) => `${k}|${R().fullKey(title) || title}`;
    const as = (it) => (films(kind) ? it.as || (kind === 'series' ? 'series' : 'movie') : 'game');
    const kindOf = (g) => (films(kind) ? g.kind : 'game');
    // A movie only because nothing says what it is: a series of that name is the same line then.
    const guess = (it) => kind === 'film' && as(it) === 'movie' && !it.kind && F().kindOf(it.line) !== 'movie';
    const byId = new Map(); // a service's id → the names it is in the library (or this list) under
    const take = (id, k) => {
      if (!byId.has(id)) byId.set(id, new Set());
      byId.get(id).add(k);
    };
    const lib = new Map(); // a name → what the library has by it: [{ id, year, found }]
    const listed = new Map(); // a name → the years this list adds it with ('' for none)
    const put = (map, k, v) => map.set(k, [...(map.get(k) || []), v]);
    const plain = new Map(); // a name → the games there by name only
    for (const t of games) {
      const k = key(t.title, t.kind);
      const id = t.ids && (t.kind === 'game' ? t.ids.rawg : t.ids.tmdb && `${t.kind}:${t.ids.tmdb}`);
      if (id) take(String(id), k);
      else if (t.byHand) put(plain, k, t);
      put(lib, k, { id: t.id, year: t.year || '', found: !!id });
    }
    const libIds = new Set(byId.keys()); // only these count as "there already"
    const near = (a, b) => Math.abs(a - b) <= 1;
    const nameOnly = (it) => it.st !== 'same' && !(it.st === 'ok' && it.pick.length);
    const dated = new Map(); // a name → how many years it is listed with, names only
    for (const it of items) if (nameOnly(it) && it.year && !it.rec) dated.set(key(it.line, as(it)), (dated.get(key(it.line, as(it))) || 0) + 1);
    // In the library already? Two years you wrote yourself are two games, even one apart; the service's may be one off.
    // A game there without a year stands for a dated line, unless the list has several of that name.
    const inLib = (k, year) => (lib.get(k) || []).some((t) => !year || (t.year ? t.year === year || (t.found && near(t.year, year)) : dated.get(k) === 1));
    // The order on the list changes nothing: matches first, then names with a year, then bare names
    // ("Doom" says nothing more than "Doom (1993)" does).
    const wanted = new Map(); // a name → the years its matches are from
    for (const it of items) if (!nameOnly(it) && it.st === 'ok') for (const g of it.pick) put(wanted, key(it.line, kindOf(g)), g.year);
    // A movie by name in the library is for the movie on the list, when there is one, whatever comes first.
    const movies = new Set();
    if (kind === 'film') {
      for (const it of items) {
        if (nameOnly(it) && it.st !== 'same' && as(it) === 'movie' && !guess(it)) movies.add(key(it.line, 'movie'));
        if (it.st === 'ok') for (const g of it.pick) if (g.kind === 'movie') movies.add(key(it.line, 'movie')).add(key(g.title, 'movie'));
      }
    }
    // Picked by hand: does the line say this very title, as typed or as it was read? ("Heat" isn't "Heat: Part Two",
    // "The Room" isn't "Room", "Wonder Woman 1984" isn't "Wonder Woman".)
    const says = (it, g) => F().read(it.line, '').some((r) => !r.note && !r.soft && (!r.year || !g.year || near(r.year, g.year)) && (F().like(r.t, g.title) === 2 || F().like(r.t, g.original) === 2)) || (!!it.means && F().like(it.means, g.title) === 2);
    const order = items.map((it, at) => ({ it, at, turn: !nameOnly(it) ? 0 : it.year ? 1 : 2 })).sort((a, b) => a.turn - b.turn || a.at - b.at);
    for (const { it, at } of order) {
      if (it.st === 'same') {
        out.twice++;
        continue;
      }
      const k = key(it.line, as(it));
      if (nameOnly(it)) {
        if (it.rec) continue; // it stays as it is
        const ks = guess(it) ? [k, key(it.line, 'series')] : [k];
        const at0 = ks.find((x) => inLib(x, it.year));
        if (at0) {
          out.have++;
          const same = lib.get(at0).filter((t) => !it.year || !t.year || t.year === it.year || (t.found && near(t.year, it.year)));
          if (same.length === 1) isThere(games.find((t) => t.id === same[0].id), { year: it.year }); // several of one name: no telling which
        }
        else if (ks.some((x) => (listed.get(x) || []).some((y) => !it.year || y === it.year))) out.twice++;
        else {
          out.adds.push({ title: it.line, year: it.year, g: null, at, kind: as(it) });
          put(listed, k, it.year);
        }
        continue;
      }
      // Details for a game that is there by name: only while it is still that game (an Undo, a restored
      // backup or a change by hand may have come in between), and never a new game instead of it.
      let own = it.rec ? (plain.get(k) || []).find((t) => t.id === it.rec && (t.year || '') === it.year) : null;
      if (it.rec && !own) continue;
      // A movie and a series picked for one that is there by name: the one of its own kind is it, the other one is new.
      const ownKind = films(kind) && it.pick.some((x) => x.kind === as(it)) ? as(it) : '';
      for (const g of it.pick) {
        const what = kindOf(g);
        const title = films(kind) ? R().tidy(g.title) : R().titleFor(it.line, g, it.why);
        const name = key(title, what);
        const there = byId.get(g.id);
        // A shared entry ("Pokémon Red, Blue, Yellow") may be in once under each name.
        if (there && (it.why !== 'pair' || there.has(name))) {
          out[libIds.has(g.id) ? 'have' : 'twice']++;
          if (libIds.has(g.id)) for (const t of games) if (t.ids && `${films(kind) ? `${t.kind}:${t.ids.tmdb}` : t.ids.rawg}` === g.id && (it.why !== 'pair' || key(t.title, what) === name)) isThere(t, g);
          continue;
        }
        take(g.id, name);
        put(listed, name, g.year || '');
        // One there by name gets the details when they are for that name; a line changed to another title leaves it alone.
        // A movie or series may be there under the line as typed ("Intersteller") or under its own name.
        const line = key(it.line, what);
        const same = films(kind) ? !['chosen', 'searched'].includes(it.why) || says(it, g) : it.why === 'pair' || R().alike(it.line, g.title);
        // One there by name as a movie, from a list that didn't say, is found to be a series.
        const other = what === 'series' && guess(it) && it.why !== 'chosen' && it.why !== 'searched';
        const free = (x) => other && !movies.has(x) && x;
        const at1 = it.rec ? k : [same && line, films(kind) && name, free(k), free(key(title, 'movie'))].find((x) => x && R().closest(plain.get(x) || [], g.year, wanted.get(line)));
        const rec = it.rec ? (!ownKind || what === ownKind ? own : null) : at1 ? R().closest(plain.get(at1), g.year, wanted.get(line)) : null;
        if (rec) {
          out.updates.push({ rec: rec.id, title, g, det: it.det && it.det[g.id], kind: what, shared: it.why === 'pair' });
          plain.set(at1, plain.get(at1).filter((t) => t !== rec));
          Object.assign(lib.get(at1).find((t) => t.id === rec.id), { year: g.year || '', found: true }); // it is that one game now
          own = null;
        } else out.adds.push({ title, g, det: it.det && it.det[g.id], at, kind: what, shared: it.why === 'pair' });
      }
    }
    out.adds.sort((a, b) => a.at - b.at);
    return out;
  }
  const recordOf = (x) => (x.g ? { ...window.LLTitles.record({ ...x.g, id: bare(x.g), kind: x.kind }, x.det), title: x.title, ...(x.shared ? { shared: true } : {}) } : window.LLTitles.byHand(x.title, x.kind, x.year));
  // The entries of their own that titles in the library have: a title → [entry].
  const soloOf = (D) => {
    const solo = new Map();
    for (const e of D.events) if (e.solo === true && (e.titles || []).length) solo.set(e.titles[0], [...(solo.get(e.titles[0]) || []), e]);
    return solo;
  };
  // With the switch on: the dates that will be put on the timeline. One without a release date stays in Your
  // library only; one that is there already and has a date keeps it.
  const releaseOf = (x) => window.LLTitles.releaseOf(x.g || x);
  const undated = (solo, id) => (solo.get(id) || []).filter((e) => !e.start && !e.status); // a status without a date never gets the release date
  function datesOf(p) {
    const solo = soloOf(H.data());
    return [...[...p.adds, ...p.updates.filter((u) => undated(solo, u.rec).length)].map(releaseOf), ...moves(p).map((m) => m.day)].filter(Boolean);
  }
  // The ones in your Entertainment Library already, without a date, that the switch puts on the timeline: [{ rec, g, day }].
  function moves(p) {
    const solo = soloOf(H.data());
    const byId = new Map((H.data().titles || []).map((t) => [t.id, t]));
    const filled = new Set(p.updates.map((u) => u.rec)); // those get their date with their details
    const { dayOf, releaseOf: known } = window.LLTitles;
    return p.there.filter((x) => !filled.has(x.rec) && undated(solo, x.rec).length).map((x) => ({ ...x, day: dayOf(x.g.released) || known(byId.get(x.rec)) || known(x.g) })).filter((x) => x.day);
  }
  // Null when it couldn't be done; else the entries that got a date, and how many titles those are.
  function apply(p, label, dates = false) {
    if (H.blocked()) {
      H.toast('Saving is paused, so nothing was added.');
      return null;
    }
    if ((H.data().titles || []).length + p.adds.length > H.TITLES_MAX) {
      H.toast(`A timeline holds at most ${num(H.TITLES_MAX)} movies, series and games.`);
      return null;
    }
    if (!H.fits(new Blob([JSON.stringify([p.adds, p.updates])]).size + p.adds.length * 600)) {
      H.toast('Your timeline is nearly as big as AllMyLife can save, so nothing was added.');
      return null;
    }
    const at = H.nowIso();
    const layers = {};
    const layerOf = (kind) => layers[kind] || (layers[kind] = H.homeLayer(kind));
    const D = H.data();
    D.titles = D.titles || [];
    const byId = new Map(D.titles.map((t) => [t.id, t]));
    const solo = soloOf(D);
    const placed = [];
    const titles = new Set();
    const moved = dates ? moves(p) : []; // before anything changes
    // One with a date shows on its kind's layer: made if there is none, and shown if it was hidden.
    const shownOn = (kind) => {
      layers[kind] = H.homeLayer(kind, true);
      const l = D.layers.find((x) => x.id === layers[kind]);
      if (l && l.hidden) l.hidden = false;
      return layers[kind];
    };
    const bareOnes = []; // TMDB's details didn't come yet
    for (const u of p.updates) {
      const t = byId.get(u.rec);
      if (!t) continue;
      const was = t.title;
      const kind = t.kind;
      delete t.byHand;
      Object.assign(t, recordOf(u));
      if (t.needsDetails) bareOnes.push(t.id);
      for (const e of solo.get(t.id) || []) {
        if (e.title === was) Object.assign(e, { title: t.title, updatedAt: at });
        const had = !!e.status;
        // A series that turns out to be a movie: a movie has no status, so "Completed 2020" is "Watched 2020" from here on.
        if (had && t.kind !== kind) {
          delete e.status;
          e.updatedAt = at;
        }
        const day = dates && !e.start && !had && releaseOf(u);
        if (day) {
          Object.assign(e, { start: day, released: day, layerId: shownOn(t.kind), updatedAt: at });
          placed.push(e.id);
          titles.add(t.id);
          continue;
        }
        // Added by name as a movie, and it turns out to be a series: it goes to that layer, unless it was moved by hand.
        // One with a date shows on its layer, so the new kind's layer is made if there is none.
        if (t.kind === kind) continue;
        const on = D.layers.find((l) => l.id === e.layerId);
        if (e.start ? !on || on.holds !== kind : e.layerId !== layerOf(kind)) continue;
        if (e.start) layers[t.kind] = H.homeLayer(t.kind, true);
        Object.assign(e, { layerId: layerOf(t.kind), updatedAt: at });
      }
    }
    for (const m of moved) {
      const t = byId.get(m.rec);
      if (!t.released && m.g.released) t.released = m.g.released; // one from before 2.10.0
      for (const e of undated(solo, m.rec)) {
        Object.assign(e, { start: m.day, released: m.day, layerId: shownOn(t.kind), updatedAt: at });
        placed.push(e.id);
        titles.add(t.id);
      }
    }
    if (dates) for (const a of p.adds) if (releaseOf(a)) shownOn(a.kind); // first, so the ones without a date wait on it too
    for (const a of p.adds) {
      const day = dates ? releaseOf(a) : '';
      const t = { id: H.uid(), ...recordOf(a) };
      D.titles.push(t);
      if (t.needsDetails) bareOnes.push(t.id);
      const id = H.uid();
      if (day) {
        placed.push(id);
        titles.add(t.id);
      }
      D.events.push({ id, layerId: layerOf(a.kind), approx: false, colorId: null, hex: null, notes: '', photos: [], cover: null, noCover: false, links: [], people: [], tags: [], related: [], place: null, createdAt: at, updatedAt: at, title: t.title, start: day, end: '', ongoing: false, solo: true, titles: [t.id], ...(day ? { released: day } : {}) });
    }
    H.commit(label);
    if (bareOnes.length) H.details(bareOnes); // now, rather than a few at each start
    return { ids: placed, titles: titles.size };
  }
  const changes = (p) => p.adds.length + p.updates.length;
  // What the button does: with the switch on, also for the ones that are only missing their date.
  const todo = (p) => changes(p) + (L && L.dates ? moves(p).length : 0);
  // The ones there by name only get their details: updated, never counted as new.
  const addLabel = (p) => {
    if (!todo(p)) return 'Done';
    if (L && L.upgrade) return `Update ${some(changes(p))}`;
    const [n, up, more] = [p.adds.length, p.updates.length, todo(p) - changes(p)];
    if (!n && !up) return `Put ${num(more)} on timeline`;
    const what = !n ? `Update ${num(up)}` : up ? `Add ${num(n)} and update ${num(up)}` : more ? `Add ${num(n)} new` : `Add ${num(n)} to library${L && L.dates && datesOf(p).length ? ' and timeline' : ''}`;
    return more ? `${what}, and put ${num(more)} on timeline` : what;
  };
  let adding = null; // closing the app waits for it (flush)
  const finish = (p) => adding || (adding = finishNow(p).finally(() => (adding = null)));
  async function finishNow(p) {
    const list = L;
    if (list) {
      // The newest answers go to the file first. That also asks whether the list is still this window's: one that
      // was added or thrown away in another window is never added here as well. Without an answer, nothing is added.
      do await put(); while (L === list && !run.unsaved && safe !== answers); // an answer given meanwhile too
      if (L !== list) return;
      if (run.unsaved) return H.toast('Your list couldn’t be saved just now, so nothing was added yet. Try again in a moment.');
      p = plan();
    }
    add(p);
  }
  function add(p) {
    const up = !!(L && L.upgrade);
    const words = K();
    const kind = (L && L.kind) || V.kind;
    const n = changes(p);
    const other = mixed([...p.adds, ...p.updates], kind);
    const dates = !up && !!L && L.dates === true;
    const moved = dates ? moves(p).length : 0;
    const put = n || moved ? apply(p, up ? `Find details for ${some(n)}` : n ? `Add a list of ${someOf(n, other)}` : `Put ${someOf(moved, films(kind))} on the timeline`, dates) : { ids: [], titles: 0 };
    if (!put) return;
    // The kept list goes only once the timeline with its games is saved: until then it can be added again.
    const list = L;
    // The ones looked up without a match wait behind the others next time (more than one list holds can be plain).
    if (up) remember(TRIED, [...new Set([...recall(TRIED), ...list.items.map((x) => x.rec)])].slice(-H.TITLES_MAX));
    letGo();
    if (list) {
      done = list;
      H.saved().then(() => done === list && clearDone());
    }
    H.closeModal(true);
    if (put.ids.length) H.showDated(put.ids);
    else H.openLibrary(other ? 'all' : kind);
    const on = put.titles;
    const where = !on ? ' to your Entertainment Library' : moved ? ` to your Entertainment Library, and put ${num(on)} on your timeline` : on === n ? ' to your timeline' : `: ${num(on)} on your timeline, ${num(n - on)} in your Entertainment Library only`;
    const have = p.have - moved;
    const extra = have > 0 && !up ? `. ${num(have)} ${have === 1 ? 'was' : 'were'} there already` : '';
    if (!n && moved) H.toast(`Put ${films(kind) ? count(on, 'title', 'titles') : count(on, ...words.n)} on your timeline`, { label: 'Undo', fn: H.undo });
    else if (!n) H.toast(up ? 'Nothing to update' : `These ${words.of} are all in your Entertainment Library already`);
    else {
      const [added, filled] = up ? [0, n] : [p.adds.length, p.updates.length];
      const named = (k) => (other ? count(k, 'title', 'titles') : count(k, ...words.n));
      const placed = on ? `: ${num(on)} on your timeline` : '';
      H.toast(!filled ? `Added ${named(added)}${where}${extra}` : `${added ? `Added ${num(added)} and updated` : 'Updated'} ${named(filled)}${placed}${extra}`, { label: 'Undo', fn: H.undo });
    }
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
    life.abort();
    life = new AbortController();
    L = null;
    asked.clear();
    Object.assign(V, { text: '', name: '', problem: '', file: null, kind: '', upgrade: null, setup: false, screen: 'add' });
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
  // `kind`: what the list holds, when it is known already (the tab of Entertainment Library it was opened from).
  async function openNow({ upgrade = false, kind = '' } = {}) {
    if (H.tour() || H.example()) return;
    if (!H.server()) return H.toast('Adding a list needs AllMyLife started with “Start AllMyLife.cmd”.');
    await ready;
    // The last list is kept until the timeline holding its games is saved: usually a moment.
    for (let k = 0; done && k < 20; k++) await new Promise((r) => setTimeout(r, 200));
    if (done) return H.toast('The list you just added is still being saved. Try again once AllMyLife says Saved.');
    if (!L) {
      await load(); // another window may have left one, or closed since
      if (!mine) return H.toast('Another AllMyLife window is adding a list. Finish it there first.');
      if (broken) return H.toast('Your unfinished list can’t be read right now. Try again in a moment.');
      if (strange) {
        if (!$('#modal').hidden) return;
        if (!(await H.confirmBox('Throw away the unfinished list?', 'There is an unfinished list here that this version of AllMyLife can’t open. It may be from a newer version, or damaged. You can add a new list once it’s gone. Your Entertainment Library stays as it is.', 'Throw it away', true, true))) return;
        await erase(null, true);
        await load();
        if (broken || strange) return H.toast('The unfinished list couldn’t be removed. Try again in a moment.');
      }
      work();
    }
    if (L) {
      if (upgrade && !L.upgrade) H.toast('Finish this list first');
      return show();
    }
    V.screen = 'add';
    reading = null;
    V.kind = KINDS[kind] ? kind : '';
    V.setup = false;
    const plain = upgrade ? plainTitles(V.kind) : [];
    const tried = new Set(plain.length > R().TITLES ? recall(TRIED) : []);
    V.upgrade = upgrade ? [...plain.filter((t) => !tried.has(t.rec)), ...plain.filter((t) => tried.has(t.rec))].slice(0, R().TITLES) : null;
    if (upgrade && ((await H.titleKeys(true)) || {})[K().key]) return start(V.upgrade, '', true);
    show();
  }
  // The ones in your Entertainment Library with only a name: games, or movies and series together (a list of both
  // adds what it doesn't know as movies, so a movie is looked for as either; a series was said to be one).
  const plainTitles = (kind) => {
    const D = H.data();
    const held = new Set(D.events.flatMap((e) => e.titles || []));
    return (D.titles || []).filter((t) => (kind === 'game' ? t.kind === 'game' : isFilm(t.kind)) && t.byHand && held.has(t.id)).map((t) => ({ line: t.title, year: t.year || '', n: 1, rec: t.id, ...(isFilm(t.kind) ? { as: t.kind } : {}), ...(t.kind === 'series' ? { kind: 'series' } : {}) }));
  };
  // What a line is added as when it has no match: what its heading or the line itself says, else the list's kind.
  const named1 = (x) => (films(V.kind) ? { ...x, as: x.as || x.kind || (V.kind === 'film' && F().kindOf(x.line)) || (V.kind === 'series' ? 'series' : 'movie') } : x);
  function start(titles, name, upgrade = false) {
    if (!titles.length) return;
    L = { version: 1, id: H.uid(), kind: V.kind, name, upgrade, paused: false, items: titles.map((t) => ({ ...named1(t), st: 'wait', why: '', opts: [], pick: [] })) };
    Object.assign(V, { screen: 'wall', filter: '', trail: [], i: -1, search: null, multi: null });
    run.stopped = '';
    save(0);
    show();
    work();
  }
  // From a message: never over another window that is open.
  function showSafe() {
    if (H.tour()) return;
    if (!$('#modal').hidden && !root()) return H.toast('Close this window first, then open your list from the top bar.');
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
    // A picture that doesn't come: the plain mark of its kind instead.
    w.addEventListener('error', (e) => {
      if (e.target.tagName === 'IMG') e.target.outerHTML = noPic();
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

  let drawn = -1; // the question on the screen
  function render() {
    const w = root();
    if (!w) return;
    tip(null);
    const was = $('[data-q]', w);
    const typing = was && was === document.activeElement ? { i: drawn, text: was.value, at: was.selectionStart } : null;
    drawn = V.i;
    w.dataset.screen = V.screen;
    w.parentElement.classList.toggle('small', V.screen === 'add'); // the list is typed in a small window, looked up in a full one
    w.dataset.art = films() ? 'poster' : 'wide';
    w.innerHTML = V.screen === 'add' ? addHtml() : `${headHtml()}${V.screen === 'ask' ? askHtml() : wallHtml()}<p class="sr-only" data-live aria-live="polite"></p><div class="lw-tip" hidden></div>`;
    $('h2', w).id = 'modalTitle';
    w.parentElement.setAttribute('aria-labelledby', 'modalTitle');
    if (V.screen === 'add') fillAdd();
    tick();
    size();
    // Redrawn by the answer to a search: what you were typing meanwhile stays.
    const box = typing && V.screen === 'ask' && V.search && typing.i === V.i && $('[data-q]', w);
    if (box) {
      box.value = typing.text;
      box.setSelectionRange(typing.at, typing.at);
    }
    const f = $(V.screen === 'ask' ? (V.search ? '[data-q]' : '.lw-q') : V.screen === 'add' ? '[data-text]' : '.lw-tile[tabindex="0"]', w);
    if (f && !V.keepFocus) f.focus({ preventScroll: true });
    V.keepFocus = false;
  }

  // ── Screen 1: the list ─────────────────────────────────────────────────
  const closeX = (t) => `<button type="button" class="x" data-lw="close" aria-label="${t}" title="${t} (Esc)">×</button>`;
  const heading = (up) => (up ? `${K().of[0].toUpperCase()}${K().of.slice(1)} without details` : L ? `Add a list of ${K().of}` : 'Add a list');
  function addHtml() {
    const up = V.upgrade;
    return `<header class="lw-head"><div class="lw-title"><h2>${heading(up)}</h2>${up ? `<p>${K().of[0].toUpperCase()}${K().of.slice(1)} added by name get their picture and year from ${K().service}.</p>` : ''}</div><span class="sp"></span>${closeX('Close')}</header>
      <div class="lw-add">
        <div class="lw-paper">${up ? '' : `<fieldset class="lw-kinds"><legend>What’s on the list?</legend>${Object.entries(KINDS).map(([k, x]) => `<button type="button" class="chip" data-lw="kind" data-kind="${k}" aria-pressed="${V.kind === k}">${x.chip}</button>`).join('')}</fieldset>`}${up ? `<ul class="lw-names">${up.slice(0, 500).map((t) => `<li dir="auto">${H.esc(t.line)}</li>`).join('')}${up.length > 500 ? `<li><em>and ${num(up.length - 500)} more</em></li>` : ''}</ul>` : `
          <textarea data-text rows="4" spellcheck="false" aria-label="Your list, one title per line" placeholder="${H.esc((KINDS[V.kind] || { eg: 'One title per line' }).eg).replace(/\n/g, '&#10;')}">${H.esc(V.text)}</textarea>
          <div class="lw-file"><span class="lw-sum"></span><span class="lw-from" data-file>${H.esc(V.name)}</span><button type="button" class="link-btn" data-lw="file" title="Or drop a text file on the list">Choose a file…</button><input type="file" accept=".txt,.text,.md,.csv,text/plain" hidden></div>`}
        </div>
        <div class="lw-side" data-side></div>
      </div>`;
  }
  const typed = () => (V.upgrade ? { titles: V.upgrade, lines: V.upgrade.length, repeats: 0, cut: 0 } : parse(V.text));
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
    if (known) V.keys = known;
    V.keysBad = !known; // no answer: the window says so, with Try again
    if (root() === w && V.screen === 'add') side();
  }
  let reading = null; // the file chosen last
  async function readFile(f) {
    reading = f;
    const bad = (m) => {
      V.problem = m;
      if (V.screen === 'add') side();
    };
    const now = () => reading === f && !!root() && V.screen === 'add' && !V.upgrade; // nothing typed, chosen or closed since
    if (f.size > 4 * 1024 * 1024) return bad(`${q(f.name)} is too big for a list of titles.`);
    let raw = '';
    let text = '';
    try {
      raw = R().decode(await f.arrayBuffer()).replace(/^\ufeff/, '');
      text = R().table(raw, films(V.kind));
    } catch (e) {
      if (!now()) return;
      return bad(e.kind === 'document' ? `${q(f.name)} isn’t a plain text file. Open it, copy the titles and paste them here.` : `${q(f.name)} couldn’t be read. Try choosing it again.`);
    }
    if (!now()) return;
    if (!parse(text).lines) return bad(`${q(f.name)} has no titles in it.`);
    Object.assign(V, { text, name: f.name, problem: '', file: { raw, text } });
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
    const x = KINDS[V.kind];
    if (V.kind === 'film' && !V.upgrade) notes.push(p.titles.some((i) => i.kind) ? 'The headings on your list say which are movies and which are series.' : 'Some movies and series share a name. Then you’re asked which one it is. Headings such as “Movies” and “Series” on the list help.');
    else if (films(V.kind) && !V.upgrade && p.titles.some((i) => i.kind && i.kind !== V.kind)) notes.push(`The headings on your list say some are ${V.kind === 'movie' ? 'series' : 'movies'}, so those are looked up as ${V.kind === 'movie' ? 'series' : 'movies'}.`);
    const key = x && V.keys ? !!V.keys[x.key] : undefined; // not known yet, or no kind chosen
    // The key's box keeps what is typed in it while the list changes.
    const box = $('.lw-key', el);
    const sum = $('.lw-sum', root());
    if (sum) sum.innerHTML = p.lines ? `<b>${num(p.lines)}</b> ${p.lines === 1 ? 'title' : 'titles'}` : '';
    const setup = key === false && (V.setup || !!V.upgrade); // the one-time setup, asked for by “Look them up”
    const none = V.keys && !Object.values(KINDS).some((k) => V.keys[k.key]);
    const html = `<div data-top>${V.problem ? `<p class="lw-bad" role="alert">${V.problem}</p>` : ''}${p.cut ? `<p class="lw-cut" role="status"><b>The last ${num(p.cut)} are left out.</b> A list holds ${num(R().TITLES)} titles. Add the rest as a second list.</p>` : ''}${notes.map((n) => `<p class="lw-note">${n}</p>`).join('')}</div>`;
    const foot = `<div class="lw-go">${V.upgrade ? '' : `<button type="button" class="btn" data-lw="plain"${p.lines && x ? '' : ' disabled'}>Add by name only</button>`}
        ${setup ? '' : `<button type="button" class="btn primary" data-lw="start"${p.lines && x && key !== undefined ? '' : ' disabled'}>${p.lines === 1 ? 'Look it up' : 'Look them up'}</button>`}</div>
      <p class="lw-note">${!x && p.lines ? 'Choose what’s on the list first.' : setup ? (V.upgrade ? '' : `Added by name, you can look the ${x.of} up later from your Entertainment Library.`) : key === false || (!x && none) ? 'Looking them up adds covers and details, and needs a one-time setup. Adding by name always works.' : !x ? '' : V.keysBad ? '<span role="alert">AllMyLife couldn’t check whether the search is connected.</span> <button type="button" class="link-btn" data-lw="keys">Try again</button>' : key ? `Each title is sent to ${x.service}, ${DATABASE[x.key]}, to find its picture and year. You see everything before it’s added.` : ''}</p>`;
    if (setup && box) {
      $('[data-top]', el).outerHTML = html;
      $('[data-foot]', el).innerHTML = foot;
      return;
    }
    el.innerHTML = `${html}${setup ? `<div class="lw-key"><h3>Connect ${x.service} for pictures and years?</h3><p>${x.service} is a free ${DATABASE[x.key].slice(4)}. Connect it once, and AllMyLife finds the picture, year and ${x.key === 'rawg' ? 'platforms of each game' : 'details of each title'}.</p>${H.keyPart(x.key, { [x.key]: false })}<p class="lw-note">${H.keyNote(x.key)}</p></div>` : ''}<div data-foot>${foot}</div>`;
    if (!setup) return;
    H.mountKeys($('.lw-key', el));
    // The key was accepted: what “Look them up” was pressed for goes on by itself.
    new MutationObserver((_, o) => {
      if (!$('.lw-key .tk-state.on', el)) return;
      o.disconnect();
      V.keys = { ...V.keys, [x.key]: true };
      const go = V.setup || !!V.upgrade;
      V.setup = false;
      if (go && typed().lines) return start(typed().titles, V.upgrade ? '' : V.name, !!V.upgrade);
      side();
      const b = $('[data-lw="start"]', el);
      if (b && !b.disabled) b.focus();
    }).observe($('.lw-key', el), { childList: true, subtree: true });
  }

  // ── The head: the count, the three groups, what to do next ─────────────
  function headHtml() {
    const g = (k, label) => `<button type="button" class="lw-group ${k}" data-lw="filter" data-k="${k}" aria-pressed="${V.filter === k}"><i>${ICON[k]}</i><b data-n="${k}"></b> ${label}</button>`;
    return `<header class="lw-head"><div class="lw-title"><h2>${heading(L.upgrade)}</h2><p>${L.name ? `${H.esc(L.name)} · ` : ''}${count(total(), 'title', 'titles')}</p></div>
      <div class="lw-count" data-count role="progressbar" aria-label="Titles looked up" aria-valuemin="0" aria-valuemax="${total()}"><b></b><span></span><i><u></u></i></div>
      <div class="lw-groups" role="group" aria-label="Show only">${g('ok', 'matched')}${g('ask', 'need a look')}${g('none', 'not found')}</div>
      <span class="sp"></span><div class="lw-acts" data-acts></div>${closeX(finished() ? 'Close' : 'Close, and keep looking them up')}</header><div class="lw-trouble" data-trouble role="status" hidden></div>
      ${L.upgrade ? '' : '<div class="lw-dates" data-dates hidden><label class="switch"><input type="checkbox" role="switch" data-lw="dates" aria-describedby="lwDates"><span class="switch-ui" aria-hidden="true"></span>Also put them on the timeline, on their release dates</label><p id="lwDates"></p></div>'}`;
  }
  // "480 of 512 have one, from 1985 to 2026. …": what the switch would do, before it is turned on.
  function datesText(days, n) {
    const years = days.map((d) => Number(d.slice(0, 4)));
    const [a, z] = [Math.min(...years), Math.max(...years)];
    const range = a === z ? `from ${a}` : `from ${a} to ${z}`;
    if (n === 1) return `It came out in ${a}.`;
    return days.length === n ? `All ${num(n)} have one, ${range}.` : `${num(days.length)} of ${num(n)} can go there, ${range}. The rest stay in your Entertainment Library.`;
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
    const when = $('[data-dates]', w);
    if (when) when.hidden = true;
    if (t.wait && !run.stopped) acts.push(`<button type="button" class="btn" data-lw="${L.paused ? 'resume' : 'pause'}">${L.paused ? 'Carry on' : 'Pause'}</button>`);
    if (V.screen === 'ask') acts.push(`<button type="button" class="btn" data-lw="wall">See all ${L.kind === 'film' ? 'titles' : K().of}</button>`);
    else if (n) acts.push(`<button type="button" class="btn primary" data-lw="choose">${t.wait ? `Start choosing (${num(n)})` : `Choose for ${count(n, 'title', 'titles')}`}</button>`);
    if (!t.wait && V.screen !== 'ask') {
      const p = plan();
      const days = when ? datesOf(p) : [];
      if (days.length) {
        when.hidden = false;
        $('input', when).checked = L.dates === true;
        $('p', when).textContent = datesText(days, changes(p) + moves(p).length);
      }
      acts.push(`<button type="button" class="btn${n ? '' : ' primary'}" data-lw="add">${addLabel(p)}</button>`);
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
    // Waiting on the service for a while, or paused: the list can be finished without the rest.
    const down = t.wait && !run.stopped && (L.paused ? 'paused' : run.trouble && run.trouble.tries ? `down${run.trouble.kind}` : '');
    const what = (run.stopped && run.unsaved ? 'both' : '') || run.stopped || (run.unsaved ? 'unsaved' : failed ? `failed${failed}` : down || '');
    const rest = `<button type="button" class="btn" data-lw="rest">${L.upgrade ? 'Finish without the rest' : 'Keep the rest by name only'}</button>`;
    tr.hidden = !what;
    if (tr.dataset.what !== what) {
      tr.dataset.what = what;
      const lost = what === 'both' ? '<p role="alert"><b>Your list couldn’t be saved just now.</b> Keep this window open: it’s tried again by itself.</p>' : '';
      tr.innerHTML = lost + (!what ? '' : what === down ? `<p><b>${down === 'paused' ? 'Paused.' : down === 'downnetwork' ? `${K().service} can’t be reached right now.` : `${K().service} is having trouble right now.`}</b> ${down === 'paused' ? 'Carry on whenever you like, or finish with what was found so far.' : 'AllMyLife keeps trying. You can also finish with what was found so far.'}</p>${rest}` : what === 'unsaved' ? '<p><b>Your progress isn’t being kept right now.</b> AllMyLife keeps trying. Leave it open until this message goes.</p>' : failed && !run.stopped ? `<p><b>${K().service} couldn’t answer for ${count(failed, 'title', 'titles')}.</b> Try again, or add ${failed === 1 ? 'it' : 'them'} by name only.</p><button type="button" class="btn" data-lw="retry">Try again</button>` : `<p><b>${K().service} ${run.stopped === 'key' ? 'didn’t accept your key.' : 'isn’t connected any more.'}</b> ${run.stopped === 'key' ? (K().key === 'rawg' ? 'It may have been removed, or this month’s free searches may be used up. ' : 'It may have been removed. You can add a new one in Settings. ') : 'You can add your key again in Settings. '}What was found so far is kept.</p><button type="button" class="btn" data-lw="resume">Try again</button>${rest}`);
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
    const text = run.stopped ? `Looking up ${K().of} stopped` : t.wait ? `${L.paused ? 'Paused' : `Looking up ${K().of}`} · ${num(all - t.wait)} of ${num(all)}` : open() ? `${count(open(), 'title needs', 'titles need')} a look` : `${some(all)} ready to add`;
    if (el.dataset.text === text) return;
    el.dataset.text = text;
    // A narrow window shows the short one; the long one is its name and its tooltip.
    const short = run.stopped ? 'List stopped' : t.wait ? `${num(all - t.wait)} of ${num(all)}` : open() ? count(open(), 'title to check', 'titles to check') : `${num(all)} ready`;
    el.title = text;
    el.setAttribute('aria-label', text);
    el.innerHTML = `<span class="long">${text}</span><span class="short">${short}</span>${t.wait ? `<i><u style="width:${((all - t.wait) / all) * 100}%"></u></i>` : ''}`;
    el.classList.toggle('look', !t.wait && !!open());
  }

  // ── Screen 2: the wall, and the look over ──────────────────────────────
  const said = (it) => (it ? `${it.line}${it.year ? ` (${it.year})` : ''}` : ''); // as on the list
  const nameOf = (it) => (it.st === 'ok' && it.pick.length === 1 ? (films() ? R().tidy(it.pick[0].title) : R().titleFor(it.line, it.pick[0], it.why)) : it.st === 'ok' ? it.line : said(it));
  const kindText = (g) => (films() && g.kind && g.kind !== L.kind ? window.LLTitles.KINDS[g.kind] : '');
  // "Fleabag season 1" adds Fleabag, all of it: said on its picture.
  const oneSeason = (it, g) => g.kind === 'series' && /\b(?:seasons?|saison|temporada|staffel)\b|\bs\d{1,2}\b/i.test(it.line) && !/\bseason\b/i.test(g.title);
  // Which titles Entertainment Library has, kept for a moment: a wall asks it of every picture.
  let libHas = { at: -1e9, ids: new Set() };
  const inLibrary = (g) => {
    if (performance.now() - libHas.at > 1000) {
      const D = H.data();
      const held = new Set(D.events.flatMap((e) => e.titles || []));
      libHas = { at: performance.now(), ids: new Set((D.titles || []).filter((t) => held.has(t.id) && t.ids && t.ids.tmdb).map((t) => `${t.kind}:${t.ids.tmdb}`)) };
    }
    return libHas.ids.has(g.id);
  };
  const stateText = (it, i) => {
    if (films() && it.st === 'ok' && it.pick.length === 1) {
      const g = it.pick[0];
      // What you typed, when the name found is another one: a wrong match shows at a glance.
      return [kindText(g), g.year || 'Year unknown', isName(it, g) && (!it.year || it.year === g.year) ? '' : `you wrote “${said(it)}”`, oneSeason(it, g) ? 'adds the whole series' : '', inLibrary(g) ? 'already in your Entertainment Library' : ''].filter(Boolean).join(' · ');
    }
    const other = it.st === 'ok' && it.year && !it.pick.some((g) => g.year === it.year) ? ` · ${it.year} on your list` : '';
    if (it.st === 'ok') return (it.pick.length > 1 ? `${it.pick.length} versions: ${it.pick.map((g) => g.year || 'no year').join(', ')}` : [R().nameKey(it.pick[0].title) === R().nameKey(nameOf(it)) ? '' : R().tidy(it.pick[0].title), it.pick[0].year || 'Year unknown'].filter(Boolean).join(' · ')) + other;
    return { ask: it.skipped ? (L.upgrade ? 'Stays as it is' : 'Added by name only') : 'Needs a look', none: (it.why === 'failed' ? 'Couldn’t be looked up' : 'Not found online') + (films() && it.as !== L.kind && !L.upgrade ? ` · Name only, as a ${it.as}` : ''), plain: films() && it.as !== L.kind ? `Name only, as a ${it.as}` : 'Name only', same: `Same as “${said(L.items[it.twin])}”`, wait: run.busy.has(i) ? 'Being looked up' : 'Waiting' }[it.st];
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
      <footer class="lw-foot"><p>${finished() ? leftOut() + (L.upgrade ? 'Titles without a match stay as they are.' : 'Titles without a match are added by name only.') + ' Click any title to change it.' : 'You can close this window and keep using AllMyLife. If you close AllMyLife, it carries on next time.'}</p><span class="sp"></span><p>${films() ? 'From <a href="https://www.themoviedb.org" target="_blank" rel="noopener noreferrer">TMDB</a>, which doesn’t endorse or certify AllMyLife' : 'Games from <a href="https://rawg.io" target="_blank" rel="noopener noreferrer">RAWG</a>'}</p><button type="button" class="link-btn" data-lw="discard">Discard this list…</button></footer>`;
  }
  // Why fewer titles are added than are on the list.
  const leftOut = () => {
    const p = plan();
    const why = [p.have ? `${num(p.have)} already in your Entertainment Library` : '', p.twice ? `${num(p.twice)} on the list ${films() ? 'more than once' : 'under two names'}` : ''].filter(Boolean);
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
  // The tiles as large as they can be with all of them in view, down to 38 px wide (posters: 30); then the wall scrolls.
  function size() {
    const el = root() && $('.lw-wall:not(.named)', root());
    if (!el || !el.clientWidth) return;
    const n = el.children.length;
    const W = el.clientWidth - 48;
    const Hh = el.clientHeight - 24;
    const gap = 4;
    const tall = films() ? 1.5 : 2 / 3; // posters stand, games' pictures lie
    let cols = 1;
    let row = 30;
    for (let w = films() ? 104 : 132; w >= (films() ? 30 : 38); w -= 2) {
      cols = Math.max(1, Math.floor((W + gap) / (w + gap)));
      row = ((W + gap) / cols - gap) * tall; // as high as its stretched width asks for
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
    el.innerHTML = last.map((i) => `<li><span class="lw-face">${img(L.items[i].pick[0], 420)}</span><b dir="auto">${H.esc(nameOf(L.items[i]))}</b><small>${H.esc(films() ? stateText(L.items[i], i) : L.items[i].pick[0].year || '')}</small></li>`).join('');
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
    if (it.why === 'failed' && lost(it)) return `${K().service} couldn’t answer for ${q(said(it))}`;
    if (lost(it)) return `No match for ${q(said(it))}`;
    if (V.search) return `Find ${q(said(it))}`;
    if (it.why === 'same') return `Is ${q(said(it))} the same ${films() ? 'one' : 'game'} as ${q(said(L.items[it.twin]))}?`;
    if (it.n > 1) return `${q(said(it))} is on your list ${times(it.n)}. Which did you ${K().did}?`;
    if (!it.asked) return `Is this the right ${q(said(it))}?`;
    const sure = films() ? ['versions', 'year', 'known'].includes(it.why) : it.why !== 'similar';
    return !sure || it.opts.length < 2 ? `Is ${q(said(it))} ${it.opts.length < 2 ? (films() ? 'this one' : 'this game') : 'one of these'}?` : `Which ${q(said(it))} did you ${K().did}?`;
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
      return `<button type="button" class="lw-opt${on ? ' on' : ''}" data-lw="pick" data-id="${g.id}" aria-pressed="${on}"${films() ? ` title="${H.esc(g.title)}"` : ''}><span class="lw-face">${img(g, games.length > 3 ? 420 : 0)}${on ? `<em>${ICON.ok}</em>` : ''}</span><span class="lw-what"><kbd>${k + 1}</kbd><span><b dir="auto">${H.esc(R().tidy(R().unyear(g.title)))}</b><small>${H.esc((films() ? [kindText(g), g.year || 'Year unknown', g.original] : [g.year || 'Year unknown', window.LLTitles.platformsText(g.platforms)]).filter(Boolean).join(' · '))}</small></span></span></button>`;
    }).join('');
    const acts = ['<button type="button" class="btn" data-lw="back">Back</button>'];
    if (it.why === 'same' && !V.search) acts.push(`<button type="button" class="btn primary" data-lw="same">${films() ? 'The same one' : 'Same game'}, add it once</button>`);
    else if (multi) acts.push(`<button type="button" class="btn primary" data-lw="these"${multi.size ? '' : ' disabled'}>${multi.size > 1 ? `Use these ${multi.size}` : 'Use this one'}</button>`);
    else if (games.length > 1 && !V.search) acts.push(`<button type="button" class="btn" data-lw="multi">I ${K().did}ed more than one</button>`);
    if (V.search && L.kind === 'film' && !L.upgrade) for (const k of K().in) acts.push(`<button type="button" class="btn" data-lw="keep" data-as="${k}">Add by name only, as a ${k}</button>`);
    else if (V.search) acts.push(`<button type="button" class="btn" data-lw="keep">${L.upgrade ? 'Leave it as it is' : 'Add by name only'}</button>`);
    else acts.push(`<button type="button" class="btn" data-lw="none">${it.why === 'same' ? `A different ${films() ? 'one' : 'game'}` : 'None of these, search…'}</button>`);
    if (it.st === 'ask' && (!V.search || (L.kind === 'film' && !L.upgrade))) acts.push(`<button type="button" class="btn" data-lw="skip">${L.upgrade ? 'Leave it as it is' : 'Add by name only'}</button>`);
    const hint = multi ? `Pick every version you ${K().did}ed.` : it.st === 'ask' && !L.upgrade ? 'You can still choose until you add the list.' : '';
    return `<div class="lw-ask">
        <p class="lw-at">${at && !V.single ? `${num(at)} of ${num(asked.length)}${finished() ? '' : ' so far'}` : ''}</p>
        <h3 class="lw-q" tabindex="-1" dir="auto">${question(it)}</h3>
        ${V.search ? `<form class="lw-search" role="search"><input type="search" data-q aria-label="Search ${K().service}" value="${H.esc(V.search.q)}" autocomplete="off" spellcheck="false"><button type="submit" class="btn primary">Search ${K().service}</button></form>` : ''}
        ${V.search && !cards ? `<p class="lw-empty" role="status">${V.search.busy ? V.search.slow || 'Searching…' : V.search.bad || (V.search.games ? `No ${K().of} found. Try fewer words.` : `It may be under another name on ${K().service}. Try that, or part of the name.`)}</p>` : `<div class="lw-opts n${Math.min(5, games.length)}" role="group" aria-label="Choices">${cards}</div>`}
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
  let turnedAt = -1e9; // when the question last changed (see onClick)
  function goAsk(i, { single = false, back = false } = {}) {
    turnedAt = performance.now();
    if (aux) aux.abort();
    if (V.screen === 'ask' && !back && V.i >= 0) V.trail.push(V.i);
    const it = L.items[i];
    const many = it.opts.length > 1 && (it.n > 1 || it.pick.length > 1);
    Object.assign(V, { screen: 'ask', i, single, search: lost(it) ? { q: it.line, games: null, busy: false, bad: '' } : null, multi: many ? new Set((it.st === 'ok' ? it.pick : []).map((g) => g.id)) : null });
    render();
    if (it.st === 'ok' && it.opts.length < 2) others(i); // a settled game has no other choices yet
  }
  const lookFor = (it, term, signal) => Promise.all(inOf(it).map(async (k) => (await askFilms(k, term, '', signal)) || []));
  let aux = null; // the open question's own lookup: it ends with the question
  async function others(i) {
    const it = L.items[i];
    aux = new AbortController();
    let more = [];
    try {
      const { signal } = aux;
      more = films() ? F().options(it.line, (await lookFor(it, it.pick[0].title, signal)).flat()) : R().options(it, (await ask(it.line, false, signal)) || []);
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
    answers++;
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
    turnedAt = performance.now();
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
    Object.assign(it, { st: 'ok', pick: games, why: it.why === 'pair' && games.every((g) => it.pick.some((p) => p.id === g.id)) ? 'pair' : V.search ? 'searched' : 'chosen' });
    delete it.skipped;
    fillSoon(it);
    next();
  }
  async function searchFor(text) {
    if (!text.trim()) return;
    const s = { q: text.trim(), busy: true, games: null, bad: '' }; // a new one each time: a slower, older answer finds itself replaced
    V.search = s;
    render();
    try {
      // Movies and series: each kind is a search of its own.
      // `hand=1`: under the search box's own limit, so a list being looked up never uses up its turn.
      const urls = films() ? inOf(L.items[V.i]).map((k) => `/api/titles/list?hand=1&kind=${k}&${lang()}&term=${encodeURIComponent(s.q)}`) : [`/api/titles/list?hand=1&term=${encodeURIComponent(s.q)}`];
      const all = await Promise.all(urls.map(async (u) => {
        for (;;) {
          const r = await fetch(u);
          const d = await r.json();
          if (d.error !== 'slow') return { d, list: r.ok && listOf(films() ? 'titles' : 'games')(d) };
          const ms = Math.max(200, Math.min(61000, Number(d.retryIn) || 2000));
          s.slow = `That’s a lot of searches in a minute. This one goes on in ${Math.ceil(ms / 1000)} s…`;
          if (root() && V.search === s) render();
          await new Promise((x) => setTimeout(x, ms));
          if (!root() || V.search !== s) return { d, list: null }; // nobody waits for it any more
        }
      }));
      const bad = all.find((x) => !x.list);
      if (!bad) {
        const found = all.flatMap((x) => x.list);
        s.games = (films() ? F().sorted(s.q, found) : found).slice(0, 5);
      } else s.bad = bad.d.missing ? `${K().service} isn’t connected any more. Set up the lookup again in Settings.` : bad.d.error === 'key' ? `${K().service} didn’t accept your key. Check it in Settings.` : `${K().service} isn’t answering right now. Try again in a moment.`;
    } catch {
      s.bad = `Couldn’t reach ${K().service}. Check your internet connection.`;
    }
    s.busy = false;
    if (root() && V.search === s) render();
  }

  // ── Clicks and keys ────────────────────────────────────────────────────
  async function onClick(e) {
    // The second click of a double-click lands on the next question (or the list after the last one): it answers nothing.
    if (e.detail > 1 && performance.now() - turnedAt < 600) return;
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
    if (act === 'keys') {
      const known = await H.titleKeys(true);
      if (known) V.keys = known;
      V.keysBad = !known;
      return side();
    }
    const it = L && L.items[V.i];
    if (act === 'close') H.closeModal();
    else if (act === 'file') $('input[type=file]', root()).click();
    else if (act === 'kind') {
      Object.assign(V, { kind: b.dataset.kind, setup: false, keepFocus: true });
      // A file's table is read for the kind that is chosen, unless you have changed what it said.
      if (V.file && V.text === V.file.text) V.text = V.file.text = R().table(V.file.raw, films(V.kind));
      render();
      $(`[data-kind="${V.kind}"]`, root()).focus();
    } else if (act === 'start') {
      const p = typed();
      if (!(V.keys || {})[K().key]) { // the setup first: it opens here, under the list
        V.setup = true;
        side();
        $('[data-tk-key]', root()).focus();
      } else if (p.lines) start(p.titles, V.upgrade ? '' : V.name, !!V.upgrade);
    } else if (act === 'plain') {
      const p = typed();
      if (p.lines) finish(plan(p.titles.map((x) => ({ ...named1(x), st: 'plain', pick: [] })), V.kind));
    } else if (act === 'filter') {
      if (aux) aux.abort();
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
    } else if (act === 'dates') {
      L.dates = b.checked;
      answers++; // kept like an answer
      save(0);
      tick();
    } else if (act === 'choose') {
      V.trail = [];
      const i = L.items.findIndex((x) => x.st === 'ask' && !x.skipped);
      if (i >= 0) goAsk(i);
    } else if (act === 'wall') toWall();
    else if (act === 'add') {
      const n = open();
      if (n) {
        const ok = await H.confirmBox(L.upgrade ? `Update the ${K().of} now?` : 'Add the list now?', L.upgrade ? `${count(n, 'title still needs', 'titles still need')} a look and will stay as ${n === 1 ? 'it is' : 'they are'}.` : `${count(n, 'title still needs', 'titles still need')} a look. ${n === 1 ? 'It’s' : 'They’re'} added by name only, and you can look ${n === 1 ? 'it' : 'them'} up later from your Entertainment Library.`, addLabel(plan()), false);
        if (!ok) return show();
      }
      finish(plan());
    } else if (act === 'discard') {
      const ok = await H.confirmBox('Discard this list?', 'What was found so far is forgotten. Your Entertainment Library and your file stay as they are.', 'Discard list', true, true);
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
      Object.assign(it, { st: 'plain', pick: [] }, b.dataset.as ? { as: b.dataset.as, kind: b.dataset.as } : {});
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
    reading = null; // (a file still being read would take its place)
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
    // Out of sight may be the last this page hears (a browser tab being closed): what is waiting to be saved goes now.
    if (H.server()) document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && saveTimer && save(0));
    ready.then(() => {
      pill();
      work();
      free();
    });
  }

  window.LLListUI = {
    init,
    open: (kind) => openWindow({ kind }), // 'movie', 'series', 'game', or not said
    upgrade: (kind) => openWindow({ upgrade: true, kind: kind === 'game' ? 'game' : 'film' }),
    plain: (kind) => plainTitles(kind), // 'game', or movies and series together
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
    unsaved: () => !!L && answers > safe, // an answer by hand isn't in the file yet
    plan: (items, kind) => plan(items, kind), // and here
    moves: (items, kind) => moves(plan(items, kind)),
    apply: (items, kind) => apply(plan(items, kind), 'Test', false),
    clean: (d) => cleanList(d),
    state: () => ({ list: L, view: V, run }), // the tests look here
  };
})();
