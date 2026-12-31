/*
 * Find duplicates: the Duplicates view of the Personal Media Library (docs/mockups/find-duplicates/plan.md,
 * final-list.png, final-compare-2.png, final-compare-picked.png). photos.js starts it once (LLDupes.init(host, kit)) and
 * gives it the middle of the window (.pw-dup) and the line above it while the view shows.
 *
 *  - The check runs in a worker (dupes-worker.js) and starts the first time the view is opened. From then on
 *    (localStorage, allmylife.dupes) new photos are looked at by themselves. Its pairs are a cache; what they mean, which
 *    photos belong together (groups()) and which is best, is worked out here from the library as it is now.
 *  - Videos are checked after the photos, by stills of the same moments (dupes-films.js opens them for the worker). One that
 *    has no sound is never the best while another version has it. Comparing plays both at once.
 *  - Using one version everywhere (merge()): every memory, post, day and album that has another version of the photo has
 *    this one in its place (swapInMemories in app.js), what only the others had is kept on it (mergeOps()), and the others
 *    go to Recently deleted. One Undo step, for one photo or a thousand. First the file of the one that stays is opened
 *    whole (the worker, wholeOf()): a missing or damaged one never takes the place of a good copy.
 *  - "Keep both" is a field of the photo in the library (apart: the ids it is kept beside), so it is in backups and Undo.
 */
(function () {
  'use strict';
  const ico = (d) => `<svg viewBox="0 0 20 20" aria-hidden="true">${d}</svg>`;
  const LEFT = ico('<path d="M16 10H4.5M9 5.5 4.5 10 9 14.5"/>');
  const PREV = ico('<path d="m12 5.5-4.5 4.5 4.5 4.5"/>');
  const NEXT = ico('<path d="m8 5.5 4.5 4.5L8 14.5"/>');
  const MINUS = ico('<path d="M5 10h10"/>');
  const SLIDE = ico('<path d="M6.5 6.5 3 10l3.5 3.5M13.5 6.5 17 10l-3.5 3.5M3.5 10h13"/>');
  const DONE = ico('<circle cx="10" cy="10" r="7"/><path d="m6.8 10.3 2.2 2.2 4.2-4.8"/>');
  // Kinds of file that are never one of the versions: a camera's RAW beside its JPEG, and a picture that moves.
  const NEVER = /\.(cr2|cr3|nef|nrw|arw|sr2|srf|raf|orf|rw2|pef|dng|srw|3fr|iiq|x3f|gif)$/i;
  const SOUND = ico('<path d="M3.5 8v4h2.8L10 15.2V4.8L6.3 8zM13 7.5a3.6 3.6 0 0 1 0 5M15.2 5.3a6.7 6.7 0 0 1 0 9.4"/>');
  const PAUSE = ico('<path d="M7 5v10M13 5v10"/>');
  const CAMERA = new Set(['exif', 'xmp', 'gps', 'qt-apple']); // a date or a place the camera wrote
  const ROW = 134; // a row of the list
  const tall = (lines) => 152 + 21 * lines; // and in a narrow window, where its places are under it

  const px = (it) => (it.w || 0) * (it.h || 0);
  const apartOf = (it) => {
    try {
      return it && it.apart ? JSON.parse(it.apart) : [];
    } catch {
      return [];
    }
  };
  const apart = (a, b) => apartOf(a).includes(b.id) || apartOf(b).includes(a.id);
  // Both dates from a camera, and not the same moment: two photos, however alike (a burst).
  function otherMoment(a, b) {
    if (a.kind === 'video') return false; // (every still of them agrees; the date in a video is often the day it was saved)
    if (!a.taken || !b.taken || !CAMERA.has(a.taken_from) || !CAMERA.has(b.taken_from)) return false;
    const [[at, part], [bt, bpart]] = [a, b].map((x) => x.taken.split('.'));
    if (part && bpart) return at !== bt || Number(`0.${part}`) !== Number(`0.${bpart}`); // (one camera writes .1, another .10)
    const n = Math.min(at.length, bt.length);
    return at.slice(0, n) !== bt.slice(0, n);
  }
  // Photos, videos, or both: the word for these. (n of them; of both it is always "photos and videos")
  const isFilm = (it) => it.kind === 'video';
  function noun(items, n = 2) {
    const films = items.filter(isFilm).length;
    return films && films < items.length ? 'photos and videos' : `${films ? 'video' : 'photo'}${n === 1 ? '' : 's'}`;
  }
  // Best first: most pixels, then one with a real date taken, then the larger file.
  const better = (a, b) => px(b) - px(a) || (CAMERA.has(b.taken_from) && !!b.taken) - (CAMERA.has(a.taken_from) && !!a.taken) || (b.bytes || 0) - (a.bytes || 0) || (a.id < b.id ? -1 : 1);

  /*
   * What the photo that stays (keep) takes over from the ones that go (gone), as changes to the library. Nothing it has is
   * lost, and what it lacks it gets:
   *   date    one you set wins, then the camera's own, then one from a file's name or a post; between equals, its own
   *   place   the same: yours, the camera's, another
   *   (a date or a place you cleared on the one that stays, stays cleared)
   *   words   its own; those of one that goes are kept by the memories and posts that showed them (held), and are added
   *           under its own when none did; more: words only a memory has, that belong there too
   *   the note and the name it got in Documents: its own first, those of the others after it
   *   people, tags, albums, the timeline: all of them
   * → { ops, words: its caption before, when that changes, day: the day of the timeline it is on then, long: true when all
   *   those words are more than one photo can have }
   */
  function mergeOps(keep, gone, { now, held = () => false, more = [], albumThere = () => true }) {
    const ops = [];
    const put = (fields, from) => {
      for (const f of fields) if ((keep[f] ?? null) !== (from[f] ?? null)) ops.push(['set', keep.id, f, from[f] ?? null]);
    };
    const best = (rank) => gone.reduce((a, b) => (rank(b) > rank(a) ? b : a), keep);
    const exact = [keep, ...gone].filter((x) => x.taken && CAMERA.has(x.taken_from));
    const years = [keep, ...gone].filter((x) => x.taken_from === 'you' && !x.taken && x.taken_ym).map((x) => x.taken_ym).filter((y) => exact.some((x) => x.taken.startsWith(y)));
    const dated = best((x) => {
      if (x.taken_from === 'you' && (x.taken || x.taken_ym)) return !x.taken && exact.some((y) => y.taken.startsWith(x.taken_ym)) ? 2 : 4; // (only the year: the camera's day in that year says more)
      if (!x.taken) return x.taken_ym ? 1 : x === keep && x.taken_from === 'you' ? 4 : 0;
      // (Two videos can have two days from a camera: the one in the year you set counts.)
      if (CAMERA.has(x.taken_from) && years.length && !years.some((y) => x.taken.startsWith(y))) return 1.5;
      return CAMERA.has(x.taken_from) ? 3 : x.taken_from === 'old' || x.taken_from === 'post' ? 1 : 2;
    });
    if (dated !== keep) put(['taken', 'taken_off', 'taken_from', 'taken_sure', 'taken_ym'], dated);
    const placed = best((x) => (x.lat == null && !x.place ? (x === keep && x.place_from === 'you' ? 3 : 0) : x.place_from === 'you' ? 3 : CAMERA.has(x.place_from) ? 2 : 1));
    if (placed !== keep) put(['lat', 'lon', 'place', 'place_from'], placed);
    const said = [...new Set([...[keep, ...gone.filter((x) => !held(x))].map((x) => x.caption), ...more].filter(Boolean))].join('\n') || null;
    const words = said !== (keep.caption || null);
    if (words) ops.push(['set', keep.id, 'caption', said]);
    // What was written about it in Documents, before it was moved to Photos: its note, and the name it was given there.
    const name = keep.name || (gone.find((x) => x.name) || {}).name || null;
    const note = [...new Set([...[keep, ...gone].map((x) => x.note), ...gone.map((x) => x.name !== name && x.name)].filter(Boolean))].join('\n') || null;
    if (name !== (keep.name || null)) ops.push(['set', keep.id, 'name', name]);
    if (note !== (keep.note || null)) ops.push(['set', keep.id, 'note', note]);
    for (const t of new Set(gone.flatMap((x) => [...x.tags]))) if (!keep.tags.has(t)) ops.push(['tag', keep.id, t, true]);
    // (People tagged on the photo itself: from the version of the library that has them, schema 3.)
    if (keep.people) for (const p of new Set(gone.flatMap((x) => [...(x.people || [])]))) if (!keep.people.has(p)) ops.push(['person', keep.id, p, true]);
    for (const a of new Set(gone.flatMap((x) => [...x.albums.keys()]))) if (!keep.albums.has(a) && albumThere(a)) ops.push(['album', keep.id, a, true]);
    if (!keep.on_timeline && gone.some((x) => x.on_timeline)) ops.push(['set', keep.id, 'on_timeline', 1]);
    for (const x of gone) ops.push(['set', x.id, 'deleted_at', now]);
    const day = dated.taken && (keep.on_timeline || gone.some((x) => x.on_timeline)) ? dated.taken.slice(0, 10) : null;
    return { ops, words: words ? keep.caption || null : undefined, day, long: [said, note].some((x) => !!x && x.length > 5000) };
  }

  function init(host, kit) {
    const { $, $$, esc, clamp, fmtInt, nowIso, S, Lib, Pics, Store, evPics, postsOf, evTitle, fmtD, photoUrl, recOfItem, toast, shortName, isDoc, swapInMemories, daysChanged } = host;
    const { W, el, ICON, index, usable, why, fileUrl, albumPath, undoIt, wordsOf, found, importsOf, many, live, change } = kit;
    const USED = 'allmylife.dupes';
    const D = {
      worker: null, turn: 0, library: null, state: '', // '', 'reading', 'checking', 'done', 'stopped'
      late: false, // some videos wait until the window isn't minimized any more
      why: '', photos: [0, 0], videos: [0, 0], done: 0, total: 0, unread: 0, missed: new Set(), sent: new Set(), films: false, // missed: couldn't be opened; sent: the photos of this check; films: it is at the videos
      pairs: new Map(), seen: new Set(), n: 0, // n goes up with every pair
      off: new Set(), on: new Set(), // the photos of clear ones the person unticked, and the others they ticked (keys)
      bar: [], // the ones the bar speaks of: what its buttons do, they do to these
      sound: new Map(), // video → 1 with sound, 0 without, of those that have another version
      play: { on: false, at: null, hear: 'r' }, // comparing videos: playing, the moment (null: not touched yet), the side heard
      at: null, // the group being compared (its key)
      left: null, choice: null, stay: new Set(), // the version on the left, the one picked instead of the best, the ones that stay as they are
      cut: 0.5, zoom: 1, x: 0, y: 0, // the slider, and the picture under it
      rows: new Map(), blocks: [], place: 0, shown: false, back: null, timer: null, merging: false,
      loose: new Set(), // (reopen)
      files: null, asks: new Map(), bad: new Set(), // files being opened before a merge: how far, the questions, those that can't be
      now: new Map(), // one that went → the one in its place
      queue: [], put: new Set(), atIt: false, went: -1e9, // what was asked for and isn't done yet, and its photos: they are out of the list
      ready: new Map(), saved: new Map(), soon: false, next: {}, // the ones opened ahead, whether it is at it, and where in the list it goes on
    };
    const box = () => $('[data-pw-dup]', el);
    const flagged = () => {
      try {
        return localStorage.getItem(USED) === '1';
      } catch {
        return false;
      }
    };
    // The view exists where the library does (not in the plain browser version).
    const can = () => Store.mode === 'server' && (Lib.loaded || D.shown);

    // ─── the check ───
    const checked = (it) => (it.kind === 'photo' || isFilm(it)) && !it.absent && it.state !== 'gone' && !isDoc(it) && it.shows !== 0 && !!it.file && !NEVER.test(it.file);
    function helper() {
      if (D.worker) return D.worker;
      D.worker = new Worker('dupes-worker.js');
      D.worker.onmessage = (e) => (e.data.want ? film(e.data) : e.data.shut ? window.LLDupeFilms.shut(e.data.shut) : e.data.ask ? answered(e.data.ask, e.data.ok) : heard(e.data));
      D.worker.onerror = (e) => {
        e.preventDefault();
        D.worker.terminate();
        D.worker = null;
        for (const ask of [...D.asks.keys()]) answered(ask, false);
        if (D.state === 'reading' || D.state === 'checking') heard({ turn: D.turn, stopped: true, why: 'error' });
      };
      return D.worker;
    }
    // The worker can't open a video: its stills and its sound are taken here.
    const addr = (f) => new URL(fileUrl(f), location.href).href;
    async function film(m) {
      const to = D.worker;
      // A merge that was stopped; or the check goes on without it: another one began, or the window has been minimized for minutes.
      const until = Date.now() + 120000;
      let late = false;
      const over = m.by ? () => !D.asks.has(m.by) : () => m.turn !== D.turn || (late = late || (document.hidden && Date.now() > until));
      const got = m.film ? await window.LLDupeFilms.stills(m.film, m.at, over) : await window.LLDupeFilms.sound(m.sound, m.secs);
      const pics = (got && got.pics) || [];
      if (D.worker === to) to.postMessage({ cmd: 'film', want: m.want, got, late: late && !got }, pics); // (late: nothing is wrong with the video)
      else for (const p of pics) p.close();
      clearTimeout(D.rest);
      D.rest = setTimeout(window.LLDupeFilms.rest, 5000);
    }
    // Is its file there, and does it open whole? (Its small picture says nothing about that.)
    let askNo = 0;
    // That it differs a little from the one that stays was said: now, or before the merge that is done again.
    const differs = (it, x) => {
      if (D.redoing) return D.loose.has(x.id);
      if (isFilm(it)) return ['part', 'few'].includes((pairOf(it.id, x.id) || {}).why); // (that some moments differ)
      const now = together([it, x]);
      return !!now && !now.clear;
    };
    function wholeOf(it, ...others) {
      return new Promise((yes) => {
        const ask = ++askNo;
        const all = [it, ...others];
        D.asks.set(ask, { yes, timer: setTimeout(() => answered(ask, false), (isFilm(it) ? 90000 : 45000) * Math.max(2, all.length)) });
        const url = addr;
        if (!isFilm(it)) return helper().postMessage({ cmd: 'whole', ask, photos: all.map((x) => ({ file: url(x.file), small: x.thumb && x.thumb !== x.file ? url(x.thumb) : null, bytes: x.bytes || null, px: px(x), loose: x !== it && differs(it, x), moves: /\.(webp|png)$/i.test(x.file) })) });
        // (One that stopped while it was compared isn't trusted. The addresses are new ones, so all of it is read from the disk.)
        if (!others.length || D.bad.has(it.id)) return answered(ask, false);
        // (All of them clear matches, and nobody was told otherwise: then files that are still the same aren't opened again.)
        const g = together(all);
        const clear = !!g && g.clear && !others.some((x) => differs(it, x));
        helper().postMessage({ cmd: 'whole', ask, clear, films: all.map((x) => ({ id: x.id, url: `${url(x.file)}?whole=${ask}-${Date.now()}`, bytes: x.bytes || null, part: x !== it && differs(it, x) })) });
      });
    }
    const pairOf = (a, b) => D.pairs.get(`${a} ${b}`) || D.pairs.get(`${b} ${a}`);
    function answered(ask, ok) {
      const a = D.asks.get(ask);
      if (!a) return;
      D.asks.delete(ask);
      clearTimeout(a.timer);
      if (!ok && D.worker) D.worker.postMessage({ cmd: 'drop', ask }); // (nothing more is opened for it)
      a.yes(ok);
    }
    /*
     * The one that would stay is opened ahead: as soon as the check finds a group, and wherever the person is in the app.
     * First the comparison that is open and the next one, then the selected ones, then the others. A merge then only asks
     * whether the files are still the very same (stamps: their sizes and when they were written; asking opens them, and '-' is one that can't be). ready:
     * job → its files' stamps (a promise of them, while it is opened), null when it didn't open. The worker writes them
     * down, so a restart opens nothing again for 30 days (saved: those it had; they are asked once whether they still hold).
     */
    // (How strictly it was looked at is part of it, ~ or = before each that goes: one that may differ a little says nothing about a clear match.)
    const jobKey = (j) => [Lib.id, j.keep.id, ...j.gone.slice().sort((a, b) => (a.id < b.id ? -1 : 1)).map((x) => (differs(j.keep, x) ? '~' : '=') + x.id)].join(' ');
    const stamp = (file, ms, ...stop) => fetch(fileUrl(file), { method: 'HEAD', cache: 'no-store', headers: { 'X-AllMyLife-Tag': '1' }, signal: AbortSignal.any([AbortSignal.timeout(ms), ...stop]) }).then((r) => (r.ok && r.headers.get('X-AllMyLife-Tag')) || '-', () => '-');
    // (null: the one that would stay isn't there. A slow drive isn't waited for: then the file is opened anew.)
    async function stamps(j, ms = 5000, ...stop) {
      const small = isFilm(j.keep) ? [] : [j.keep, ...j.gone].map((x) => x.thumb).filter(Boolean); // (a photo is compared with these: wholeOf)
      const all1 = [j.keep, ...j.gone];
      const files = [...all1.map((x) => x.file), ...small];
      const all = await Promise.all(files.map((f) => stamp(f, ms, ...stop)));
      return all[0] === '-' ? null : [...all, ...all1.map((x) => `${x.bytes || 0}/${px(x)}`), ...files.map(encodeURIComponent)].join(' '); // (of these very files, as large as the library says)
    }
    const busy = () => D.merging || W.busy || [...document.querySelectorAll('video')].some((v) => !v.paused);
    async function openAhead(j, key) {
      for (let i = 0; i < 2; i++) {
        const was = await stamps(j);
        if (!was || D.stop || was.split(' ').includes('-')) return null;
        if (D.saved.get(key) === was) return was;
        // (Something else began meanwhile, or it is looked at more or less strictly now: later.)
        if (busy() || D.state === 'stopped' || jobKey(j) !== key) return undefined;
        const ok = await wholeOf(j.keep, ...j.gone);
        if (D.stop) return null;
        const now = await stamps(j);
        if (now === was) return ok ? was : null;
      } // (written again meanwhile: once more, and no more than that)
      return null;
    }
    // Before a merge → its files' stamps, null when it doesn't open. (filesWhole asks at the end whether they are still so.)
    // (early: those of which it is only known from before, are put in here.)
    async function opens(j, early) {
      const ready = D.whole === wholeOf && (await Promise.race([D.ready.get(jobKey(j)) || D.saved.get(jobKey(j)), D.halted]));
      if (early && ready && !D.bad.has(j.keep.id)) return early.add(j), ready;
      const { id, life } = Lib;
      const was = D.stop ? null : await stamps(j, 30000, D.halt.signal); // (as they are before it is opened)
      const key = jobKey(j); // (as strictly as it is looked at now)
      if (!was || D.stop || !(await Promise.race([D.whole(j.keep, ...j.gone), D.halted]))) return null;
      if (D.whole !== wholeOf || was.split(' ').includes('-')) return was;
      // (Remembered too: after a Stop, or when one of them can't be done, the others aren't opened again.)
      if (was !== (await stamps(j, 30000, D.halt.signal))) return null; // (one of them was written meanwhile)
      if (id === Lib.id && life === Lib.life) keepReady(key, was);
      return was;
    }
    const anew = (key) => (D.ready.delete(key), (D.next.list = null)); // it is opened again
    function keepReady(key, now) {
      D.ready.set(key, now);
      if (D.worker) D.worker.postMessage({ cmd: 'opened', library: Lib.id, job: key, stamps: now });
    }
    async function ahead() {
      if (D.soon) return;
      D.soon = true;
      for (let next = 400; next; ) {
        // (In a window that is covered or minimized a timer may wait a minute, so there it goes straight on.)
        if (!document.hidden || next >= 400) await new Promise((r) => setTimeout(r, next));
        next = await oneAhead().catch(() => 0);
      }
      D.soon = false;
    }
    // → when to look for the next one, in ms; 0: when something is drawn again.
    async function oneAhead() {
      const { id, life } = Lib;
      if (!Lib.loaded || D.library !== id || !D.worker || D.state === 'stopped' || D.stop || D.whole !== wholeOf) return 0; // (after Stop: when they do something again)
      if (D.redoing) return 500; // (it is looked at as strictly as its merge was: jobKey)
      const here = W.open && kit.at() && D.shown;
      const g = here ? current() : null;
      let j = null;
      if (g) {
        const list = shown();
        const next = list[list.indexOf(g) + 1];
        j = [{ keep: chosen(g), gone: goes(g) }, ...(next ? [one(next)] : [])].find((x) => x.gone.length > 0 && !D.ready.has(jobKey(x)));
      }
      let any = null; // one that isn't selected, when nothing else is left
      // (Those at the start of the list were opened already: it goes on from there.)
      const all = groupsNow();
      if (D.next.list !== all) D.next = { list: all, at: 0 };
      for (const list of j ? [] : here ? [shown(), all] : [all]) {
        for (let i = list === all ? D.next.at : 0; i < list.length; i++) {
          const x = list[i];
          if (D.ready.has((x.job = x.job || jobKey(one(x))))) {
            if (list === all && i === D.next.at) D.next.at++;
            continue;
          }
          if (ticked(x)) {
            j = one(x);
            break;
          }
          any = any || x;
        }
        if (j) break;
      }
      if (!j && any) j = one(any);
      if (!j) return 0;
      if (!usable()) return 5000;
      if (busy()) return 500; // (not beside what they do now)
      const key = jobKey(j);
      const same = () => id === Lib.id && life === Lib.life;
      const job = openAhead(j, key).then((x) => (same() ? x : undefined), () => null); // (another library, or a backup, came meanwhile)
      D.ready.set(key, job);
      const now = await job;
      if (now === undefined) return anew(key), 500;
      if (now && now !== D.saved.get(key)) keepReady(key, now);
      else D.ready.set(key, now); // (null: tried again when it is opened to compare)
      if (now && now === D.saved.get(key)) return 10;
      return here ? 60 : 200;
    }
    function check() {
      if (!Lib.loaded || !Lib.id || Store.mode !== 'server') return;
      helper();
      const photos = [];
      const later = [];
      const films = [];
      const filmsLater = [];
      for (const it of Lib.items.values()) if (!checked(it)) continue;
      else if (isFilm(it)) (it.deleted_at ? filmsLater : films).push({ id: it.id, url: addr(it.file), of: `${it.file} ${it.bytes || ''}` });
      else (it.deleted_at ? later : photos).push({ id: it.id, url: addr(it.thumb || it.file), of: `${it.file} ${it.thumb || ''} ${it.bytes || ''}`, ...(/\.(webp|png)$/i.test(it.file) ? { moves: addr(it.file) } : {}) });
      D.unread = 0;
      D.sent = new Set([...photos, ...later].map((p) => p.id));
      D.films = false;
      if (D.library !== Lib.id) Object.assign(D, { library: Lib.id, pairs: new Map(), seen: new Set(), n: D.n + 1, done: 0, total: photos.length + films.length, off: new Set(), on: new Set() });
      D.state = D.seen.size ? 'checking' : 'reading';
      D.of = noun([...(photos.length || !films.length ? [{}] : []), ...(films.length ? [{ kind: 'video' }] : [])]); // what is being checked
      D.worker.postMessage({ cmd: 'check', turn: ++D.turn, library: Lib.id, photos: [...photos, ...later], films: [...films, ...filmsLater], known: [...Lib.items.keys()] });
      redraw();
    }
    function heard(m) {
      if (m.turn !== D.turn) return;
      if (m.ready) (D.pairs = new Map()), (D.seen = new Set()), D.sound.clear();
      for (const [job, now] of m.opened1 || []) if (!D.ready.has(job)) D.saved.set(job, now);
      if (m.lost && m.lost.length) for (const [k, p] of D.pairs) if (m.lost.includes(p.a) || m.lost.includes(p.b)) D.pairs.delete(k);
      for (const p of m.pairs || []) {
        D.pairs.set(`${p.a} ${p.b}`, p);
        if (p.film) D.sound.set(p.a, p.sa), D.sound.set(p.b, p.sb);
      }
      for (const id of m.seen || []) D.seen.add(id);
      for (const id of m.lost || []) D.seen.delete(id);
      if (m.films) {
        D.films = true;
        if (D.again) (D.again = false), soon(); // (photos that came meanwhile don't wait for the videos)
      }
      if (m.ready || (m.pairs && m.pairs.length) || (m.lost && m.lost.length)) D.n++;
      if (m.photos) {
        Object.assign(D, { photos: m.photos, videos: m.videos, state: 'checking' });
        (D.done = m.photos[0] + m.videos[0]), (D.total = m.photos[1] + m.videos[1]);
      }
      if (m.stopped) (D.state = 'stopped'), (D.why = m.why);
      if ((m.pairs && m.pairs.length) || m.over) ahead();
      if (m.over) (D.state = 'done'), (D.unread = m.unread.length), (D.missed = new Set(m.unread)), (D.fetched = m.opened);
      if (m.over && kit.at()) live(`${D.unread ? `The check is done, but ${fmtInt(D.unread)} couldn’t be opened.` : 'Everything is checked.'} ${groupsNow().length ? `${have(groupsNow())} more than one version.` : D.unread && D.unread >= D.total ? 'Nothing could be compared.' : D.unread ? 'No duplicates among those that opened.' : 'No duplicates.'}`);
      if (m.over) D.late = !!m.late;
      redraw();
      back();
    }
    // Videos that waited for a minimized window: looked at as soon as it is back.
    function back() {
      if (!D.late || document.hidden || D.state !== 'done' || !Lib.loaded || D.library !== Lib.id) return;
      D.late = false;
      check();
    }
    document.addEventListener('visibilitychange', back);
    // New photos, or some that came back: looked at a few seconds after the last change, once this has been used.
    function soon() {
      if (!flagged() && !D.state) return;
      clearTimeout(D.timer);
      D.timer = setTimeout(() => {
        if (!Lib.loaded || D.state === 'reading' || (D.state === 'checking' && D.library === Lib.id) || (D.state === 'stopped' && D.library === Lib.id)) {
          if (D.state !== 'checking' && D.state !== 'reading') return;
          // Videos take minutes: new photos are looked at first, and then the check goes on where it was.
          if (Lib.loaded && D.films) for (const it of Lib.items.values()) if (checked(it) && !isFilm(it) && !it.deleted_at && !D.sent.has(it.id)) return check();
          D.again = true;
          return;
        }
        if (D.library !== Lib.id || !D.state) return check();
        const left = [...Lib.items.values()].filter((it) => checked(it) && !it.deleted_at && !D.seen.has(it.id));
        // (Those that couldn't be opened are tried again only when something else changed.)
        const more = news();
        if (left.some((it) => !D.missed.has(it.id)) || (left.length && more)) check();
      }, 3000);
    }
    let lastLook = 0; // photos in the library when the last check began
    const news = () => {
      const n = Lib.items.size;
      const more = n !== lastLook;
      lastLook = n;
      return more;
    };
    let waiting = false;
    function redraw() {
      if (D.state === 'done' && D.again) {
        D.again = false;
        soon();
      }
      if (waiting || !W.open) return;
      waiting = true;
      setTimeout(() => {
        waiting = false;
        if (!W.open) return;
        kit.renderNav();
        if (kit.at()) (kit.strip(), draw());
      }, 120);
    }

    // ─── which photos belong together ───
    const best1 = (list) => list.map((g) => g.items[0]);
    const have = (list) => `${fmtInt(list.length)} ${noun(best1(list), list.length)} ${list.length === 1 ? 'has' : 'have'}`;
    // A video without sound comes after those with it, however many pixels it has.
    const quiet = (it, items) => D.sound.get(it.id) === 0 && items.some((x) => D.sound.get(x.id) === 1);
    const unsure = (it, items) => D.sound.get(it.id) === 0 && !quiet(it, items) && items.some((x) => D.sound.get(x.id) !== 0); // (one of them may have sound)
    const heard2 = (it) => ({ 1: 0, 0: 2 })[D.sound.get(it.id)] ?? 1; // with sound, not known, without
    let made = null;
    function groupsNow() {
      if (D.library !== Lib.id) made = { gen: -1, list: [], by: new Map() }; // (another library was opened, a backup restored: nothing is known of it yet)
      if (D.library !== Lib.id) return made.list;
      if (made && made.gen === Lib.gen && made.n === D.n && made.items === Lib.items) return made.list;
      const live1 = (id) => {
        const it = Lib.items.get(id);
        return it && checked(it) && !it.deleted_at && !D.put.has(id) ? it : null;
      };
      const pairs = [...D.pairs.values()].filter((p) => live1(p.a) && live1(p.b));
      const list = window.LLLookalike.groups(pairs, (a, b) => apart(live1(a), live1(b)) || otherMoment(live1(a), live1(b))).map((g) => {
        const items = g.ids.map(live1);
        items.sort((a, b) => heard2(a) - heard2(b) || better(a, b));
        return { ...g, items, ids: items.map((x) => x.id), key: items.map((x) => x.id).sort().join(' ') };
      });
      const t = (g) => g.items.map((x) => x.taken || x.time || '').filter(Boolean).sort()[0] || '';
      for (const g of list) g.t = t(g);
      list.sort((a, b) => b.clear - a.clear || (a.t < b.t ? 1 : a.t > b.t ? -1 : a.key < b.key ? -1 : 1));
      made = { gen: Lib.gen, n: D.n, items: Lib.items, list, by: new Map(list.map((g) => [g.key, g])) };
      return list;
    }
    const count = () => (D.library === Lib.id && (D.state === 'done' || groupsNow().length) ? groupsNow().length : null);
    // Those the search leaves: any version that fits it.
    function shown() {
      const words = wordsOf(W.q);
      if (!words.length) return groupsNow();
      const { byId } = index();
      return groupsNow().filter((g) => g.ids.some((id) => byId.has(id) && found(byId.get(id), words)));
    }
    // (By its photos: one that was unticked stays so when the check finds another version of it.)
    const ticked = (g) => (g.clear ? !g.ids.some((id) => D.off.has(id)) : D.on.has(g.key));
    function tick(g, on) {
      if (!g.clear) on ? D.on.add(g.key) : D.on.delete(g.key);
      for (const id of g.ids) on ? D.off.delete(id) : D.off.add(id);
    }
    // Nobody ticked or unticked it any more.
    const untouched = (g) => (D.on.delete(g.key), g.ids.forEach((id) => D.off.delete(id)));
    const size = (it) => `${fmtInt0(it.w)} × ${fmtInt0(it.h)}`;
    const fmtInt0 = (n) => String(n || 0);

    // Where a photo is used: { key: the place, kind, icon, text, more(n): n of them }.
    function places(id) {
      const e = index().byId.get(id);
      if (!e) return [];
      const out = [];
      for (const ev of e.evs) {
        const posts = postsOf(ev).filter((p) => (p.items || []).includes(id));
        const kind = ev.source && ev.source.kind;
        const plat = kind && window.LLPlatforms ? window.LLPlatforms.platform(kind, ev.start || '') : null;
        if (plat && posts.length) for (const p of posts) {
          const on = fmtD(String(p.time || ev.start).slice(0, 10));
          out.push({ key: `${ev.id} ${p.id}`, kind: 'post', icon: plat.icon, text: `${plat.name} post, ${on}`, more: (n) => `${n} ${plat.name} posts, ${on}` });
        }
        else if (plat) out.push({ key: ev.id, kind: 'day', icon: plat.icon, text: `${plat.name} ${noun([e.it || {}])}, ${fmtD(ev.start)}` });
        else out.push({ key: ev.id, kind: 'mem', icon: ICON.mem, text: `Memory: ${evTitle(ev)}` });
      }
      for (const day of e.days || []) out.push({ key: day.id, kind: 'day', icon: ICON.timeline, text: `On your timeline, ${fmtD(day.photosDay)}` });
      const tree = index().tree;
      for (const a of e.it ? e.it.albums.keys() : []) {
        const x = tree.by.get(a);
        if (x) out.push({ key: a, kind: 'album', icon: ICON.folder, text: `Album: ${albumPath(x).join(' › ')}` });
      }
      return out;
    }
    /*
     * The places of these versions, each said once: note says which version is there ("small version": it will change;
     * "2 versions": an album with both), and posts of the same day that say the same are one line ("2 Facebook posts").
     */
    function spots(items, best) {
      const at = new Map();
      for (const it of items) for (const p of places(it.id)) {
        if (!at.has(p.key)) at.set(p.key, { ...p, of: [] });
        at.get(p.key).of.push(it);
      }
      const out = [];
      for (const p of at.values()) {
        const note = !best || (p.of.length === 1 && p.of[0] === best) ? '' : p.of.length > 1 ? `${p.of.length} versions` : px(p.of[0]) < px(best) ? 'small version' : 'other version';
        const same = p.more && out.find((x) => x.more && x.text === p.text && x.note === note);
        same ? same.n++ : out.push({ ...p, note, n: 1 });
      }
      return out.map((p) => ({ icon: p.icon, kind: p.kind, note: p.note, n: p.n, text: p.n > 1 ? p.more(p.n) : p.text }));
    }
    const cameFrom = (it) => {
      const plat = it.source && window.LLPlatforms ? window.LLPlatforms.platform(it.source, it.time || '') : null;
      if (plat) return `From ${plat.name}`;
      const m = /^import:(.+)$/.exec(it.origin || '');
      const im = m && importsOf(index()).find((x) => x.id === m[1]);
      const at = String(it.file || '').startsWith('pv/') ? it.file.slice(3).split('/').slice(0, -1) : [];
      if (im && /^From /.test(im.name)) return `From your folder ${im.name.slice(5)}`;
      return at.length ? `In your folder ${at.join(' › ')}` : it.origin === 'memory' ? 'Added in a memory' : 'In your library';
    };
    const thumb = (it, cls = '') => (isFilm(it) && !it.poster ? `<span class="pd2-nopic${cls ? ` ${cls}` : ''}">${ICON.play}</span>` : `<img src="${esc(fileUrl(it.poster || it.thumb || it.file))}" alt="" decoding="async" draggable="false"${cls ? ` class="${cls}"` : ''}>`);
    const len = (it) => {
      const n = Math.round(it.secs || 0);
      return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
    };
    const WHY = { colour: 'The colours are a little different', spot: 'A small part looks different', turn: 'One of them is turned', quiet: 'One of them has no sound', sound: 'The sound may be different', unheard: 'The sound couldn’t be compared', part: 'Some moments look different', few: 'Too short or too dark to be sure' };
    const keepWord = (g) => (g.ids.length > 2 ? 'Keep all' : 'Keep both');

    // Select all is for the clear matches: the others are ticked one by one, once they have been compared (Ali, 29 Dec 2026).
    const canAll = (list) => list.some((g) => g.clear && !ticked(g));
    const ALL = '<button type="button" class="btn ghost pd2-all" data-dup="all" data-k="all">Select all clear matches</button>';

    // ─── the line above ───
    function strip(node) {
      const g = current();
      if (g) {
        const list = shown();
        const wait = waits();
        const i = list.indexOf(g);
        node.className = 'pw-strip pd2-top';
        node.setAttribute('role', 'toolbar');
        node.setAttribute('aria-label', 'Comparing the versions');
        return kit.put(node, `<button type="button" class="btn ghost" data-dup="back" data-k="back" aria-label="Back to the list">${LEFT}<span>Back to the list</span></button><span class="pd2-steps"><button type="button" class="btn icon ghost" data-dup="prev" data-k="prev" aria-label="The one before" title="The one before"${i > 0 ? '' : ' disabled'}>${PREV}</button><b aria-live="polite">${fmtInt(i + 1)} of ${fmtInt(list.length)}</b><button type="button" class="btn icon ghost" data-dup="next" data-k="next" aria-label="The next one" title="The next one"${i < list.length - 1 ? '' : ' disabled'}>${NEXT}</button></span><span class="pd2-side">${wait ? `<span class="pd2-more" aria-live="off" title="${wait.only ? 'Your library is busy with something else.' : 'AllMyLife makes sure the best version opens before the others go. Keep it open until then.'}">${fmtInt(wait.total - wait.done)} still to ${wait.only ? 'save' : 'check'}</span><button type="button" class="pd2-halt" data-dup="stop" data-k="stop">Stop</button>` : ''}
          <span class="pd2-zoom" role="group" aria-label="Size of the picture"><button type="button" data-dup="out" data-k="out" aria-label="Smaller" title="Smaller">${MINUS}</button><button type="button" data-dup="fit" data-k="fit" title="The whole picture">Fit</button><button type="button" data-dup="in" data-k="in" aria-label="Larger" title="Larger (or turn the mouse wheel)">${ICON.plus}</button></span></span>`);
      }
      node.removeAttribute('role');
      node.removeAttribute('aria-label');
      const list = shown();
      const picks = list.filter(ticked);
      D.bar = picks.map((x) => [x.key, x.ids[0]]);
      if (picks.length && usable()) {
        node.className = 'pw-strip pw-bar pd2-bar';
        return kit.put(node, `<b class="pd2-n" aria-live="polite">${fmtInt(picks.length)} of ${fmtInt(list.length)}<em> ${list.length === 1 ? 'group' : 'groups'} selected</em><span class="pw-how">${W.how || ''}</span></b><button type="button" class="btn primary" data-dup="merge" data-k="merge">Use the best ${picks.length === 1 ? 'one' : 'ones'} everywhere</button><button type="button" class="btn" data-dup="keep" data-k="keep">${picks.length === 1 ? keepWord(picks[0]) : 'Keep them all'}</button><span class="sp"></span>${canAll(list) ? ALL : ''}<button type="button" class="pw-clear" data-dup="none" data-k="none" aria-label="Clear the selection">${ICON.clear}<span>Clear</span></button>`);
      }
      node.className = 'pw-strip';
      const n = list.length;
      kit.put(node, `<h3 class="pw-where"><b>Duplicates</b></h3><p class="pw-count" aria-live="polite">${n ? `${have(list)} more than one version${W.q ? ', of those found' : ''}` : ''}</p><span class="sp"></span>${usable() && canAll(list) ? ALL : ''}`);
    }

    // ─── the list ───
    const narrow = () => box().clientWidth < 860;
    function draw() {
      const node = box();
      if (!node || node.hidden) return;
      node.classList.toggle('narrow', narrow());
      ahead();
      if (D.at && (!current() || (W.q && !shown().includes(current())))) leave(false); // (merged, kept, changed elsewhere; or searched away)
      if (current()) return drawCompare();
      const fresh = !node.querySelector('.pd2-list');
      const back = D.place;
      if (fresh) {
        node.innerHTML = '<div class="pd2-list" tabindex="-1"><div class="pd2-state" data-dup-state></div><p class="pd2-rule"></p><div class="pd2-canvas"></div><p class="pd2-foot" data-dup-foot hidden></p></div>';
        D.rows.clear();
        $('.pd2-list', node).addEventListener('scroll', place, { passive: true });
      }
      const list = shown();
      state(list);
      const under = narrow();
      const blocks = [];
      let y = 0;
      const part = (title, gs, hint = '') => {
        if (!gs.length) return;
        const h1 = hint ? 82 : 58;
        blocks.push({ key: `h:${title}`, y, h: h1, html: `<h4>${title}<small>${fmtInt(gs.length)}</small></h4>${hint ? `<p>${hint}</p>` : ''}` });
        y += h1;
        for (const g of gs) {
          const h = under ? tall(Math.min(4, spots(g.items, g.items[0]).length) + (g.clear ? 0 : 1)) : ROW;
          blocks.push({ key: g.key, y, h, g });
          y += h;
        }
        y += 14;
      };
      part('Clear matches', list.filter((g) => g.clear));
      part('Have a look first', list.filter((g) => !g.clear), usable() ? 'Tick these one by one, after you have compared them.' : '');
      D.blocks = blocks;
      $('.pd2-canvas', node).style.height = `${y}px`;
      if (fresh) $('.pd2-list', node).scrollTop = back; // (it has its height now)
      place();
    }
    // Only the rows near the screen are in the page.
    function place() {
      const sc = $('.pd2-list', box());
      if (!sc) return;
      const canvas = $('.pd2-canvas', sc);
      D.place = sc.scrollTop;
      const top = sc.scrollTop - canvas.offsetTop;
      const want = new Set();
      for (const b of D.blocks) {
        if (b.y + b.h < top - 500 || b.y > top + sc.clientHeight + 500) continue;
        want.add(b.key);
        let n = D.rows.get(b.key);
        if (!n) {
          n = document.createElement('div');
          n.className = b.g ? 'pd2-row' : 'pd2-part';
          if (b.g) n.dataset.dupRow = b.key;
          D.rows.set(b.key, n);
        }
        kit.put(n, b.g ? rowHtml(b.g) : b.html);
        n.style.transform = `translateY(${b.y}px)`;
        n.style.height = `${b.h}px`;
      }
      const held = document.activeElement;
      for (const [k, n] of D.rows) if (!want.has(k)) n.contains(held) && D.blocks.some((b) => b.key === k) ? want.add(k) : (n.remove(), D.rows.delete(k));
      // In the order of the list, so Tab goes from one row to the next.
      let before = null;
      for (const b of D.blocks) {
        const n = want.has(b.key) && D.rows.get(b.key);
        if (!n) continue;
        const next = before ? before.nextSibling : canvas.firstChild;
        if (next !== n && !(n.isConnected && n.contains(held))) canvas.insertBefore(n, next);
        before = n;
      }
    }
    function rowHtml(g) {
      const [best, ...rest] = g.items;
      const where = spots([...rest, best], best).sort((a, b) => !a.note - !b.note); // the ones that change first
      const max = where.length > 4 ? 3 : 4;
      const dims = g.items.length > 4 ? g.items.slice(0, 3) : g.items;
      const off = usable() ? '' : ' disabled';
      const name = where[0] ? where[0].text : size(best);
      return `<button type="button" class="pd2-tick" role="checkbox" aria-checked="${ticked(g)}" data-dup="tick" data-k="tick" aria-label="Use the best one everywhere: ${esc(name)}"${off}><i>${ICON.tick}</i></button>
        <button type="button" class="pd2-pics" data-dup="open" data-k="open" title="Compare" aria-label="Compare the ${g.items.length} versions"><span class="pd2-few n${Math.min(2, rest.length)}">${rest.slice(-2).reverse().map((it) => thumb(it)).join('')}${rest.length > 2 ? `<em>+${rest.length - 2}</em>` : ''}</span><span class="pd2-big">${thumb(best, 'big')}${isFilm(best) ? `<em class="pw-vid">${ICON.play}${len(best)}</em>` : ''}</span></button>
        <span class="pd2-sizes"><b>${size(best)}</b><strong>Best</strong>${dims.slice(1).map((it) => `<span>${size(it)}</span>`).join('')}${dims.length < g.items.length ? `<span>and ${g.items.length - dims.length} more</span>` : ''}</span>
        <span class="pd2-used"><b>${where.length ? 'Used in' : 'Not used anywhere yet'}</b>${where.slice(0, max).map((p) => `<span>${p.icon}<i dir="auto" title="${esc(p.text)}">${esc(p.text)}</i>${p.note ? `<small>· ${p.note}</small>` : ''}</span>`).join('')}${where.length > max ? `<small class="pd2-more">and ${where.length - max} more ${where.length - max === 1 ? 'place' : 'places'}</small>` : ''}${g.clear ? '' : `<small class="pd2-why">${WHY[g.why]}</small>`}</span>
        <span class="pd2-do"><button type="button" class="pd2-keep" data-dup="open" data-k="look" aria-label="Compare: ${esc(name)}">Compare</button><button type="button" class="pd2-keep" data-dup="keepone" data-k="keepone" aria-label="${keepWord(g)}: ${esc(name)}" title="They stay as they are, and you aren’t asked again"${off}>${keepWord(g)}</button></span>`;
    }
    // What is going on, above the list or in its place.
    function state(list) {
      const node = $('[data-dup-state]', box());
      const foot = $('[data-dup-foot]', box());
      const going = D.state === 'checking' || D.state === 'reading';
      const all = groupsNow();
      let html = '';
      let big = false;
      const of1 = () => (D.total === 1 ? (D.of || 'photos').replace(/s$/, '') : D.of || 'photos');
      // Photos and videos are counted apart, each while it is at them: a video takes far longer than a photo.
      const films = D.videos[1] > 0 && (D.films || D.photos[0] === D.photos[1]);
      const [done, total] = films ? D.videos : D.photos;
      const then = films ? 0 : D.videos[1] - D.videos[0];
      const far = `${fmtInt(done)} of ${fmtInt(total)} ${films ? 'video' : 'photo'}${total === 1 ? '' : 's'} checked`;
      const progress = `<div class="pd2-line" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}" aria-label="${films ? 'Videos' : 'Photos'} checked so far"><i style="width:${total ? (100 * done) / total : 0}%"></i></div>`;
      const wait = waits();
      const waiting1 = wait && wait.only ? `<h3>Saved in a moment</h3><p class="pd2-calm">Your library is busy with something else. <button type="button" class="pd2-halt" data-dup="stop" data-k="stop">Stop</button></p>` : wait && `<h3>${wait.total === 1 ? 'Making sure the best version opens' : 'Making sure the best versions open'}</h3><p aria-live="off">${fmtInt(wait.done)} of ${fmtInt(wait.total)}</p><div class="pd2-line"><i style="width:${(100 * wait.done) / wait.total}%"></i></div><p class="pd2-calm">You can carry on. The others go to Recently deleted when this is done, so keep AllMyLife open until then. <button type="button" class="pd2-halt" data-dup="stop" data-k="stop">Stop</button></p>`;
      if (!usable() && !Lib.loaded) (big = true), (html = `<h3>Duplicates can’t be checked just now</h3><p>${esc(why())}</p>`);
      else if (wait && !all.length) (big = true), (html = waiting1);
      else if (D.state === 'stopped') {
        big = !all.length;
        html = `<h3>${D.why === 'away' ? `Your ${D.of || 'photos'} can’t be reached` : 'The check stopped'}</h3><p>${done ? `${far}. ` : ''}${D.why === 'away' ? 'If your Photos and Videos folder is on a drive that isn’t connected, connect it.' : D.why === 'store' ? 'This computer’s disk is full. Free up some space.' : 'Nothing in your library was changed.'} The check goes on from there.</p><button type="button" class="btn primary" data-dup="again" data-k="again">Try again</button>`;
      } else if (going) {
        big = !all.length;
        html = `<h3>Looking for duplicates</h3><p aria-live="off">${D.state === 'reading' || !D.total ? 'Getting started…' : `${far}${then ? `, then ${fmtInt(then)} video${then === 1 ? '' : 's'}` : ''}`}</p>${progress}<p class="pd2-calm">${films && D.photos[1] ? 'The photos are done. Videos take longer. ' : ''}You can keep using AllMyLife meanwhile. If you close it, the check goes on next time.</p>`;
      } else if (D.state === 'done' && !all.length) {
        big = true;
        html = `<span class="pd2-ok">${DONE}</span><h3>${D.unread && D.unread >= D.total ? 'Nothing could be compared' : D.unread ? 'No duplicates among those that opened' : 'No duplicates'}</h3><p>${D.unread && D.unread >= D.total ? '' : D.total ? `AllMyLife looked at ${D.unread ? `${fmtInt(D.total - D.unread)} of ${fmtInt(D.total)}` : D.total === 1 ? 'your' : `all ${fmtInt(D.total)}`} ${of1()}. New ones are checked when they come in.` : 'There are no photos or videos to compare yet. New ones are checked when they come in.'}</p>`;
      } else if (!list.length && W.q) (big = true), (html = `<h3>No duplicates match “${esc(W.q)}”</h3><button type="button" class="btn" data-pw-clear-q>Show all duplicates</button>`);
      if (wait && html !== waiting1) (html += `<div class="pd2-wait">${waiting1}</div>`);
      const rule = $('.pd2-rule', box());
      const go = list.filter(ticked).reduce((n, g) => n + g.ids.length - 1, 0);
      rule.hidden = big || !list.length;
      rule.textContent = `Every post, album and memory keeps its ${noun(best1(list), 1)}. They will all show the best version${go ? `, and the ${go === 1 ? 'other one goes' : `${fmtInt(go)} others go`} to Recently deleted` : ''}.`;
      node.className = `pd2-state${big ? ' big' : going || wait || D.state === 'stopped' ? ' going' : ''}`;
      kit.put(node, html);
      const left = D.state === 'done' ? D.unread : 0;
      foot.hidden = !left;
      foot.textContent = left ? `${fmtInt(left)} ${left === 1 ? of1() === 'photos and videos' ? 'photo or video' : of1().replace(/s$/, '') : of1()} couldn’t be opened just now, so ${left === 1 ? 'it wasn’t' : 'they weren’t'} compared. AllMyLife tries again when you open Duplicates next.` : '';
    }

    // ─── comparing ───
    const current = () => {
      if (!D.at) return null;
      groupsNow();
      return made.by.get(D.at) || null;
    };
    const chosen = (g) => g.items.find((x) => x.id === D.choice) || g.items[0];
    const goes = (g) => g.items.filter((x) => x !== chosen(g) && !D.stay.has(x.id));
    function open(g, focus = true) {
      window.LLDupeFilms.many(false); // (its two videos need a connection each)
      hush();
      D.play = { on: false, at: null, hear: D.play.hear };
      D.at = g.key;
      D.choice = null;
      D.stay = new Set();
      D.left = g.ids[g.ids.length - 1]; // the smallest
      Object.assign(D, { cut: 0.5, zoom: 1, x: 0, y: 0, seenLeft: null });
      for (const id of g.ids) D.bad.delete(id); // (these are tried again)
      for (const [k, v] of D.ready) if (!v && g.ids.every((id) => k.includes(id))) anew(k);
      box().innerHTML = '';
      D.rows.clear();
      kit.strip();
      draw();
      if (focus) setTimeout(() => $('.pd2-grip', box()) && $('.pd2-grip', box()).focus({ preventScroll: true }), 0);
    }
    function leave(redrawn = true) {
      const key = D.at;
      hush();
      D.at = null;
      box().innerHTML = '';
      box().classList.remove('tall');
      kit.strip();
      if (!redrawn) return;
      draw();
      const row = key && D.rows.get(key);
      const b = row && row.querySelector('.pd2-pics');
      if (b) b.focus({ preventScroll: true });
      else $('.pd2-list', box()).focus({ preventScroll: true });
    }
    // How far the left one is turned against the right one, clockwise, in quarters.
    function turnOf(g, l, r) {
      const p = g.pairs.find((x) => (x.a === l && x.b === r) || (x.a === r && x.b === l));
      return !p || !p.turn ? 0 : p.a === l ? (4 - p.turn) % 4 : p.turn;
    }
    function drawCompare() {
      const g = current();
      const node = box();
      D.best = g.ids[0];
      const right = chosen(g);
      if (D.left === right.id || !g.ids.includes(D.left)) D.left = g.ids.filter((x) => x !== right.id).pop();
      const left = g.items.find((x) => x.id === D.left);
      if (!$('.pd2-cmp', node)) {
        node.innerHTML = `<div class="pd2-cmp"><div class="pd2-look"><div class="pd2-view"><div class="pd2-stage" role="group" aria-label="The two versions. When enlarged, the arrow keys move the picture"><div class="pd2-half l"></div><div class="pd2-half r"></div><span class="pd2-tag l"></span><span class="pd2-tag r"></span><div class="pd2-cut"><button type="button" class="pd2-grip" role="slider" aria-label="Where one version ends and the other begins" aria-valuemin="0" aria-valuemax="100" title="Drag to compare">${SLIDE}</button></div></div><div class="pd2-film" hidden></div></div><div class="pd2-cols" role="group" aria-label="The versions"></div></div></div><div class="pd2-end"></div>`;
        stage(node);
      }
      node.classList.toggle('tall', right.w < right.h * 1.15); // it is larger beside its versions than above them
      const img = (it, turn) => isFilm(it) ? `<span data-turn="0">${it.poster ? `<img src="${esc(fileUrl(it.poster))}" alt="" draggable="false">` : ''}<video class="full" src="${esc(fileUrl(it.file))}" muted playsinline preload="auto" disablepictureinpicture aria-label="${it === right ? 'The version that is used' : 'The version it is compared with'}, ${size(it)}"></video></span>` : `<span data-turn="${turn}"><img src="${esc(fileUrl(it.thumb || it.file))}" alt="" draggable="false"><img class="full" src="${esc(fileUrl(it.file))}" alt="${it === right ? 'The version that is used' : 'The version it is compared with'}, ${size(it)}" draggable="false" decoding="async"></span>`;
      // (A video that is only taken off the page plays on: the ones that were there are stopped first.)
      const half = (side, html) => {
        const h = $(`.pd2-half.${side}`, node);
        if (h.pwHtml !== html) for (const v of $$('video', h)) (v.pause(), v.removeAttribute('src'), v.load());
        kit.put(h, html);
      };
      half('l', img(left, turnOf(g, left.id, right.id)));
      half('r', img(right, 0));
      const pair = g.pairs.find((x) => (x.a === left.id && x.b === right.id) || (x.a === right.id && x.b === left.id));
      D.play.ahead = pair && pair.ahead ? (pair.a === right.id ? pair.ahead : -pair.ahead) : 0; // of the left one, in seconds
      filmBar(node, isFilm(right));
      const tag = (it) => `${it === g.items[0] ? 'Best · ' : it.id === D.choice ? 'Your choice · ' : ''}${size(it)}${D.bad.has(it.id) ? ' · can’t be opened' : ''}`;
      $('.pd2-tag.l', node).textContent = tag(left);
      $('.pd2-tag.r', node).textContent = tag(right);
      const two = g.ids.length === 2;
      // The details stand as the pictures above do: what is compared on the left, what is used on the right (last).
      kit.put($('.pd2-cols', node), [...g.items.filter((it) => it !== right).reverse(), right].map((it) => {
        const is = [it === g.items[0] ? '<b class="best">Best</b>' : '', it.id === D.choice ? `<b class="yours">${ICON.tick}Your choice</b>` : '', D.stay.has(it.id) ? '<b>Stays as it is</b>' : it === left ? '<b class="now">Comparing</b>' : ''].filter(Boolean).join('');
        const used = spots([it]);
        const who = `: ${size(it)}, ${esc(cameFrom(it))}`;
        const links = it === right ? '' : `${D.stay.has(it.id) ? '' : `<button type="button" data-dup="use" data-k="use:${esc(it.id)}" aria-label="Use this one instead${who}">Use this one instead</button>`}${two ? '' : `<button type="button" data-dup="stay" data-k="stay:${esc(it.id)}" aria-label="${D.stay.has(it.id) ? 'Replace this one too' : 'Keep this one too'}${who}" title="${D.stay.has(it.id) ? 'It’s replaced like the others' : 'It stays as it is, and only the others are replaced'}">${D.stay.has(it.id) ? 'Replace this one too' : 'Keep this one too'}</button>`}`;
        return `<div class="pd2-col${it === left ? ' on' : ''}${it === right ? ' keeps' : ''}${D.stay.has(it.id) ? ' stays' : ''}" data-ver="${esc(it.id)}"><div class="pd2-ver"><button type="button" class="pd2-thumb" data-dup="see" data-k="see:${esc(it.id)}" aria-pressed="${it === left}"${it === right ? ' disabled' : ' title="Compare this one"'} aria-label="${it === right ? 'Shown on the right' : 'Compare'}: ${size(it)}">${thumb(it)}</button><div><p class="pd2-is">${is}</p><p class="pd2-size">${size(it)}</p><p class="pd2-from" dir="auto">${esc(cameFrom(it))}</p>${D.sound.get(it.id) === 0 ? '<p class="pd2-from">No sound</p>' : D.sound.get(it.id) === 1 && g.items.some((x) => D.sound.get(x.id) === 0) ? '<p class="pd2-from">Has sound</p>' : ''}</div></div><h5>${used.length ? 'Used in' : 'Not used anywhere yet'}</h5>${used.slice(0, 5).map((p) => `<p class="pd2-at">${p.icon}<span dir="auto" title="${esc(p.text)}">${esc(p.text)}</span></p>`).join('')}${used.length > 5 ? `<p class="pd2-at more">and ${used.length - 5} more ${used.length === 6 ? 'place' : 'places'}</p>` : ''}<div class="pd2-links">${usable() ? links : ''}</div></div>`;
      }).join(''));
      const off = goes(g);
      const off1 = usable() && off.length ? '' : ' disabled';
      kit.put($('.pd2-end', node), `<p id="pd2End"${off.some((it) => px(it) > px(right)) || quiet(right, [right, ...off]) || unsure(right, off) ? ' class="loss"' : ''}>${endWords(g).map((x) => `<span>${esc(x)}</span>`).join('')}</p><span><button type="button" class="btn" data-dup="keepone" data-k="keepone"${usable() ? '' : ' disabled'}>${keepWord(g)}</button><button type="button" class="btn primary" data-dup="mergeone" data-k="mergeone" aria-describedby="pd2End"${off1}>${D.choice ? 'Use my choice everywhere' : 'Use the best one everywhere'}</button></span>`);
      paint();
      // The one on the left is in sight among many.
      const on = $('.pd2-col.on', node);
      const cols = $('.pd2-cols', node);
      const last = $('.pd2-col.keeps', node);
      cols.style.scrollPadding = getComputedStyle(cols).flexDirection === 'column' ? `0 0 ${last.offsetHeight}px` : `0 ${last.offsetWidth}px 0 0`;
      if (D.seenLeft !== D.left && on) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      D.seenLeft = D.left;
    }
    // "Both posts and the album stay. They will all show the best version." and what goes.
    function endWords(g) {
      const right = chosen(g);
      const off = goes(g);
      if (!off.length) return ['Every version stays as it is.'];
      const used = [...new Map([right, ...off].flatMap((it) => places(it.id)).map((p) => [p.key, p])).values()];
      const n = (k) => used.filter((p) => p.kind === k).length;
      const some = (k, one, more) => (n(k) ? [n(k) === 1 ? `the ${one}` : n(k) === 2 ? `both ${more}` : `all ${n(k)} ${more}`] : []);
      const list = [...some('post', 'post', 'posts'), ...some('mem', 'memory', 'memories'), ...some('album', 'album', 'albums'), ...some('day', 'day on your timeline', 'days on your timeline')];
      const said = list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}` : list[0];
      const what = D.choice ? 'your choice' : 'the best version';
      const first = said ? `${said[0].toUpperCase()}${said.slice(1)} ${used.length === 1 ? 'stays and will show' : 'stay. They will all show'} ${what}.` : `Your library keeps ${what}.`;
      const heard1 = quiet(right, [right, ...off]);
      if (heard1) return [first, `${off.length === 1 ? 'The version' : 'Every version'} with sound goes to Recently deleted.`];
      if (unsure(right, off)) return [first, `It has no sound. Whether ${off.length === 1 ? 'the other one has any couldn’t be checked, and it goes' : 'the others have any couldn’t be checked, and they go'} to Recently deleted.`];
      const top = off.filter((it) => px(it) > px(right)).sort(better)[0];
      const mute = top && quiet(top, [right, ...off]) ? ' without sound' : '';
      const rest = off.length === 1 ? (top ? '' : px(off[0]) < px(right) ? 'The smaller version goes to Recently deleted.' : 'The other version goes to Recently deleted.') : `The other ${off.length} go to Recently deleted.`;
      return [first, !top ? rest : off.length === 1 ? `The sharper ${size(top)} version${mute} goes to Recently deleted.` : `The sharper ${size(top)} version${mute} and ${off.length === 2 ? 'the other one' : `the other ${off.length - 1}`} go to Recently deleted.`];
    }
    // ─── two videos at once: the right one leads, the left one follows it ───
    const both = () => ['r', 'l'].map((s) => $(`.pd2-half.${s} video`, box())).filter(Boolean);
    const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    // Nothing plays on, or stays open, once the comparison is left.
    function hush() {
      cancelAnimationFrame(D.tick);
      D.play.on = false;
      const node = box();
      if (node) for (const v of $$('video', node)) (v.removeAttribute('src'), v.load());
    }
    // The moment, in both: the left one may run a few frames ahead or behind.
    const leftAt = (t, v) => clamp(t + (D.play.ahead || 0), 0, v.duration || Infinity);
    const first = () => Math.max(0, -(D.play.ahead || 0)); // the first moment that both have
    const goTo = (t) => both().forEach((v, i) => (v.currentTime = i ? leftAt(t, v) : t));
    function filmBar(node, on) {
      const bar = $('.pd2-film', node);
      // One of them can't be played: there is nothing to play side by side, and its size says so.
      if (on && both().length < 2) {
        for (const v of both()) v.pause();
        D.play.on = on = false;
      }
      bar.hidden = !on;
      if (!on) return;
      // One without sound can't be chosen; with none in either there is nothing to choose.
      const mute = { l: D.sound.get(D.left) === 0, r: D.sound.get(chosen(current()).id) === 0 };
      const hear = mute[D.play.hear] ? (mute.l && mute.r ? '' : mute.l ? 'r' : 'l') : D.play.hear;
      const side = (k, name) => `<button type="button" data-film="${k}" data-k="hear:${k}" aria-pressed="${hear === k}"${mute[k] ? ' disabled title="No sound in this one"' : ''}>${name}</button>`;
      const secs = chosen(current()).secs || 0;
      kit.put(bar, `<button type="button" class="btn icon ghost" data-film="play" data-k="play" aria-label="${D.play.on ? 'Pause' : 'Play both'}" title="${D.play.on ? 'Pause' : 'Play both'}">${D.play.on ? PAUSE : ICON.play}</button><input type="range" data-k="when" min="0" max="${secs}" step="any" value="0" aria-label="The moment shown"><span class="pd2-when">0:00 / ${clock(secs)}</span>${mute.l && mute.r ? '' : `<span class="pd2-hear" role="group" aria-label="Which sound you hear" title="Which sound you hear">${SOUND}<span>Sound</span>${side('l', 'Left')}${side('r', 'Right')}${side('', 'Off')}</span>`}`);
      const vs = both();
      const start = D.play.at ?? (secs > 2 ? Math.min(1, secs * 0.25) : 0); // the moment of its small picture
      for (const v of vs) {
        v.muted = !v.closest(`.pd2-half.${hear || 'none'}`);
        if (v.dataset.set) continue;
        v.dataset.set = '1';
        v.addEventListener('loadedmetadata', () => {
          if (!v.isConnected) return;
          const t = D.play.at ?? start;
          v.currentTime = v === both()[0] ? t : leftAt(t, v);
          // (Both begin together.)
          if (D.play.on && both().every((x) => x.readyState >= 1)) for (const x of both()) x.play().catch(() => {});
        }, { once: true });
      }
      if (D.play.at == null) D.play.first = start;
      $('input', bar).oninput = (e) => {
        D.play.at = Number(e.target.value);
        goTo(D.play.at);
        moment();
      };
      moment();
    }
    function moment() {
      const bar = $('.pd2-film', box());
      const [lead, other] = both();
      if (!bar || bar.hidden || !current()) return;
      const secs = (lead && lead.duration) || chosen(current()).secs || 0;
      const t = Math.min(D.play.at ?? D.play.first ?? 0, secs);
      const r = $('input', bar);
      r.max = secs;
      r.value = t;
      r.style.setProperty('--p', `${secs ? (100 * t) / secs : 0}%`);
      r.setAttribute('aria-valuetext', `${clock(t)} of ${clock(secs)}`);
      $('.pd2-when', bar).textContent = `${clock(t)} / ${clock(secs)}`;
      return [lead, other];
    }
    function tick1() {
      cancelAnimationFrame(D.tick);
      const [lead, other] = both();
      if (!D.play.on || !lead) return;
      // (Another version was just chosen: its moment is set once it is open.)
      if ([lead, other].some((v) => v && v.readyState < 1)) return void (D.tick = requestAnimationFrame(tick1));
      D.play.at = lead.currentTime;
      moment();
      if (lead.ended) return playing(false);
      // One that waits for its file: the other waits with it.
      const late = [lead, other].some((v) => v && !v.ended && v.readyState < 3);
      if (late || D.play.wait) for (const v of [lead, other]) if (v && !v.ended && late !== v.paused && (!late || v.readyState >= 3)) late ? v.pause() : v.play().catch(() => {});
      D.play.wait = late;
      if (!late && other && !lead.seeking && !other.seeking && !other.ended) {
        const behind = leftAt(lead.currentTime, other) - other.currentTime;
        if (Math.abs(behind) > 0.3) other.currentTime = leftAt(lead.currentTime, other);
        else other.playbackRate = 1 + clamp(behind, -0.1, 0.1);
      }
      D.tick = requestAnimationFrame(tick1);
    }
    function playing(on) {
      const vs = both();
      const [lead] = vs;
      if (!lead) on = false;
      D.play.on = on;
      if (on) {
        // (From the start the first time, and again after the end.)
        if (D.play.at == null || lead.ended || D.play.at > (lead.duration || 0) - 0.1) goTo(first());
        for (const v of vs) v.play().catch(() => {});
      } else for (const v of vs) (v.pause(), (v.playbackRate = 1));
      if (!on && D.play.at != null) goTo(D.play.at); // (the very same moment in both)
      D.play.wait = false;
      filmBar(box(), true);
      tick1();
    }
    // The picture under the slider: fitted, then enlarged and moved; both halves always together.
    function frame() {
      const st = $('.pd2-stage', box());
      const g = current();
      if (!st || !g) return null;
      const r = chosen(g);
      const W1 = st.clientWidth;
      const H1 = st.clientHeight;
      const k = Math.min(W1 / (r.w || 4), H1 / (r.h || 3));
      return { st, W1, H1, w: (r.w || 4) * k, h: (r.h || 3) * k, most: Math.max(4, 2 / k) };
    }
    function paint() {
      const f = frame();
      if (!f) return;
      D.zoom = clamp(D.zoom, 1, f.most);
      const w = f.w * D.zoom;
      const h = f.h * D.zoom;
      const roomX = Math.max(0, (w - f.W1) / 2);
      const roomY = Math.max(0, (h - f.H1) / 2);
      D.x = clamp(D.x, -roomX, roomX);
      D.y = clamp(D.y, -roomY, roomY);
      const left = (f.W1 - w) / 2 + D.x;
      const top = (f.H1 - h) / 2 + D.y;
      const from = Math.max(0, left);
      const to = Math.min(f.W1, left + w);
      const cut = from + (to - from) * D.cut;
      for (const [half, clip] of [['l', `inset(0 ${f.W1 - cut}px 0 0)`], ['r', `inset(0 0 0 ${cut}px)`]]) {
        const node = $(`.pd2-half.${half}`, f.st);
        node.style.clipPath = clip;
        const pic = node.firstElementChild;
        const turn = Number(pic.dataset.turn);
        const [pw, ph] = turn % 2 ? [h, w] : [w, h];
        Object.assign(pic.style, { width: `${pw}px`, height: `${ph}px`, left: `${left + (w - pw) / 2}px`, top: `${top + (h - ph) / 2}px`, transform: turn ? `rotate(${turn * 90}deg)` : '' });
      }
      const bottom = Math.max(0, f.H1 - (top + h));
      // In a narrow picture they would cover each other: then they stand beside it, or one above the other.
      const [tl, tr] = ['l', 'r'].map((s) => $(`.pd2-tag.${s}`, f.st));
      const tight = tl.offsetWidth + tr.offsetWidth + 30 > to - from;
      const beside = tight && Math.min(from, f.W1 - to) >= Math.max(tl.offsetWidth, tr.offsetWidth) + 10;
      Object.assign(tl.style, { left: `${beside ? from - tl.offsetWidth - 10 : from + 10}px`, bottom: `${bottom + 10 + (tight && !beside ? tl.offsetHeight + 6 : 0)}px` });
      Object.assign(tr.style, { right: `${f.W1 - to + (beside ? -tr.offsetWidth - 10 : 10)}px`, bottom: `${bottom + 10}px` });
      // (its size goes with a half that is slid away)
      $('.pd2-tag.l', f.st).style.opacity = cut - from < 40 ? 0 : 1;
      $('.pd2-tag.r', f.st).style.opacity = to - cut < 40 ? 0 : 1;
      const line = $('.pd2-cut', f.st);
      Object.assign(line.style, { left: `${cut}px`, top: `${Math.max(0, top)}px`, bottom: `${bottom}px` });
      const grip = $('.pd2-grip', f.st);
      grip.setAttribute('aria-valuenow', String(Math.round(D.cut * 100)));
      grip.setAttribute('aria-valuetext', `${Math.round(D.cut * 100)}% ${$('.pd2-tag.l', f.st).textContent}, the rest ${$('.pd2-tag.r', f.st).textContent}`);
      f.st.classList.toggle('zoomed', D.zoom > 1);
      f.st.tabIndex = D.zoom > 1 ? 0 : -1;
      const strip1 = $('.pd2-zoom', el);
      if (strip1) {
        $('[data-dup="out"]', strip1).disabled = D.zoom <= 1;
        $('[data-dup="in"]', strip1).disabled = D.zoom >= f.most - 0.001;
        $('[data-dup="fit"]', strip1).setAttribute('aria-pressed', String(D.zoom === 1));
      }
      Object.assign(D, { from, to });
    }
    // at: the spot of the stage that stays where it is.
    function zoomTo(z, at) {
      const f = frame();
      if (!f) return;
      z = clamp(z, 1, f.most);
      const [ax, ay] = at ? [at.x - f.W1 / 2, at.y - f.H1 / 2] : [0, 0];
      const k = z / D.zoom;
      D.x = ax - (ax - D.x) * k;
      D.y = ay - (ay - D.y) * k;
      D.zoom = z;
      paint();
    }
    function stage(node) {
      const st = $('.pd2-stage', node);
      const grip = $('.pd2-grip', node);
      const at = (e) => {
        const r = st.getBoundingClientRect();
        return { x: e.clientX - r.left, y: e.clientY - r.top };
      };
      let drag = null;
      st.addEventListener('pointerdown', (e) => {
        if (e.button) return;
        const p = at(e);
        const onGrip = !!e.target.closest('.pd2-cut');
        drag = onGrip || D.zoom === 1 ? { cut: true } : { x: D.x - p.x, y: D.y - p.y };
        try {
          st.setPointerCapture(e.pointerId);
        } catch {} // (a made-up pointer in a check)
        if (onGrip) grip.focus({ preventScroll: true });
        e.preventDefault();
        move(e);
      });
      const move = (e) => {
        if (!drag) return;
        const p = at(e);
        if (drag.cut) D.cut = clamp((p.x - D.from) / Math.max(1, D.to - D.from), 0, 1);
        else (D.x = drag.x + p.x), (D.y = drag.y + p.y);
        paint();
      };
      st.addEventListener('pointermove', move);
      for (const n of ['pointerup', 'pointercancel']) st.addEventListener(n, () => (drag = null));
      st.addEventListener('wheel', (e) => {
        e.preventDefault();
        zoomTo(D.zoom * Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0016)), at(e));
      }, { passive: false });
      st.addEventListener('dblclick', (e) => (e.target.closest('.pd2-cut') ? null : zoomTo(D.zoom > 1 ? 1 : 3, at(e))));
      grip.addEventListener('keydown', (e) => {
        const by = { ArrowLeft: -0.02, ArrowDown: -0.02, ArrowRight: 0.02, ArrowUp: 0.02, PageDown: -0.1, PageUp: 0.1 }[e.key];
        if (by) D.cut = clamp(D.cut + by * (e.shiftKey ? 5 : 1), 0, 1);
        else if (e.key === 'Home' || e.key === 'End') D.cut = e.key === 'Home' ? 0 : 1;
        else if (e.key === '+' || e.key === '=') zoomTo(D.zoom * 1.5);
        else if (e.key === '-') zoomTo(D.zoom / 1.5);
        else return;
        e.preventDefault();
        e.stopPropagation(); // the timeline under the window stays where it is
        paint();
      });
      // Videos: play and pause with the space bar, wherever in the comparison; a side's name chooses its sound.
      $('.pd2-look', node).addEventListener('click', (e) => {
        const b = e.target.closest('[data-film]');
        if (!b) return;
        if (b.dataset.film === 'play') return playing(!D.play.on);
        D.play.hear = b.dataset.film;
        filmBar(node, true);
      });
      $('.pd2-look', node).addEventListener('keydown', (e) => {
        if (both().length < 2 || e.ctrlKey || e.altKey || e.metaKey) return;
        const space = e.key === ' ' && (e.target === st || e.target === grip || e.target.matches('input'));
        if (space) (e.preventDefault(), playing(!D.play.on));
        if (space || (e.target.matches('input') && /^(Arrow|Page|Home|End)/.test(e.key))) e.stopPropagation(); // the timeline under the window stays where it is
      });
      st.addEventListener('keydown', (e) => {
        const by = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] }[e.key];
        if (e.target !== st || !by || D.zoom <= 1) return;
        (D.x += by[0]), (D.y += by[1]);
        e.preventDefault();
        e.stopPropagation();
        paint();
      });
      st.addEventListener('error', (e) => {
        // The full file can't be shown: its small picture stays, and its size says so.
        if (!e.target.matches || !e.target.matches('.pd2-half .full')) return;
        D.bad.add(e.target.closest('.l') ? D.left : chosen(current()).id);
        e.target.remove();
        drawCompare();
      }, true);
    }

    // ─── what the buttons do ───
    // jobs: [{ keep, gone, stay }]. One change to the library and the timeline, one Undo step.
    // mine: the one picked by hand (the message says so); valid(): it is still wanted, and about this library.
    async function merge(jobs, mine, valid) {
      if (!usable()) return void toast(why());
      if (D.merging || W.busy || !jobs.length) return;
      D.merging = true;
      D.stop = false;
      D.halt = new AbortController();
      D.halted = new Promise((yes) => D.halt.signal.addEventListener('abort', () => yes(null), { once: true }));
      try {
        const asked = jobs.length;
        const kept = () => jobs.map((j) => j.keep);
        const what = noun(kept());
        const one = / and /.test(what) ? 'of them' : noun(kept(), 1);
        // Nothing gives way to a photo whose file is missing or damaged.
        const whole = await filesWhole(jobs);
        if (!whole || !valid()) return; // (work() says so)
        let lost = 0;
        // (A match that the check took back meanwhile doesn't count any more, nor one whose dates now say they are two photos.)
        const fit = (list) => list.filter((j) => {
          const now = [j.keep, ...j.gone].every(still) && together([j.keep, ...j.gone]);
          return now && j.said && (now.clear || (now.why === j.said.why && now.odd.every((k) => j.said.odd.includes(k)))); // (nobody was asked about a new doubt)
        });
        // Asked once more when it is this change's turn: a file may have gone while it waited for the library.
        const unchanged = async () => {
          const l = jobs.slice();
          await some(l, async (j) => (await stamps(j, 30000, D.halt.signal)) !== whole.get(j.keep.id) && whole.delete(j.keep.id));
          return !D.stop && l.every((j) => whole.has(j.keep.id));
        };
        let r = null;
        for (let i = 0; i < 3 && r === null; i++) {
          while (held() && valid()) await new Promise((yes) => setTimeout(yes, 30)); // (something else in the library)
          if (!valid()) return;
          const there = jobs.filter((j) => whole.has(j.keep.id));
          lost += jobs.length - there.length;
          jobs = fit(there);
          const p = jobs.length ? plan(jobs) : null;
          if (p) jobs = p.jobs;
          if (!jobs.length) return toast(lost === asked ? `Nothing was changed: one of the files can’t be opened just now, or was changed.` : p && p.long ? `Nothing was changed: together, the words on these versions are too long to keep with one ${one}.` : `Those ${what} changed meanwhile, so nothing was changed.`);
          if (p.heavy) return toast('That’s too many at once for one Undo. Untick some, and do it in parts.');
          // Worked out again when something changed while the library was asked.
          r = await change(jobs.length === 1 ? `Use one version of a ${noun(kept(), 1)} everywhere` : `Use the best version of ${fmtInt(jobs.length)} ${noun(kept())} everywhere`, p.ops, { best: jobs.map((j) => [j.keep, ...j.gone].map((x) => x.id)), loose: jobs.flatMap((j) => j.gone.filter((x) => (isFilm(x) ? ['part', 'few'].includes((pairOf(j.keep.id, x.id) || {}).why) : !together([j.keep, x]).clear)).map((x) => x.id)), last: unchanged, timeline: p.timeline, still: () => valid() && !editing() && p.fits() && fit(jobs).length === jobs.length });
        }
        if (r === null && !valid()) return;
        if (r === null) toast(`Those ${what} were just changed, so nothing was done. Try again.`);
        if (!r) return;
        daysChanged();
        for (const { keep, gone } of jobs) for (const x of [keep, ...gone]) D.off.delete(x.id);
        for (const { keep, gone } of jobs) for (const x of gone) D.now.set(x.id, keep.id);
        const left = asked - jobs.length;
        toast(`${jobs.length === 1 ? 'It now shows' : `${fmtInt(jobs.length)} ${noun(kept())} now show`} ${jobs.length === 1 && mine === jobs[0].keep.id ? 'your choice' : jobs.length === 1 ? 'the best version' : 'their best version'} everywhere${left ? `. ${many(left, 'was', 'were')} left as ${left === 1 ? 'it is' : 'they are'}${left === lost ? ': one of the files can’t be opened just now, or was changed' : ''}` : ''}`, undoIt);
        return { left };
      } finally {
        D.merging = false;
      }
    }
    /*
     * What was asked for (run: the change) is done in the background, one after another: its groups (gs) are out of the list
     * at once, and the person goes on. Nothing changes before the files were opened; those that couldn't be done are back in
     * the list, and the message says why. Stop takes back all that isn't done; so does closing AllMyLife.
     */
    function send(gs, run, files = true) { // (files: those to stay are opened first)
      if (!usable() || !gs.length) return;
      const q = { gs, ids: gs.flatMap((g) => g.ids), n: files ? gs.length : 0, at: performance.now(), life: host.lifeNow(), id: Lib.id, run };
      for (const id of q.ids) D.put.add(id);
      D.queue.push(q);
      D.n++;
      if (W.open) kit.renderNav();
      work();
    }
    // Not now: the library is busy, or a memory is being edited (saving it would write its old words over the new ones).
    const editing = () => [...document.querySelectorAll('.ev-form')].some((f) => f.checkVisibility());
    const held = () => W.busy || D.redoing || editing(); // (redoing: the files of a Redo are opened, reopen())
    async function work() {
      if (D.atIt) return;
      D.atIt = true;
      let missed = 0; // couldn't be done, and something else was done after it: its message may not have been seen
      let later = false;
      let failed = 0;
      let made1 = 0; // requests done
      let off = 0; // groups that Stop took back
      // (What takes a moment says so: waitHtml.)
      const beat = setInterval(() => {
        const q = D.queue[0];
        if (q && (q.id !== Lib.id || q.life !== host.lifeNow()) && D.merging && !D.stop) stopFiles(); // (a backup was restored, or the timeline replaced)
        if (W.open && kit.at() && D.queue.length && performance.now() - D.queue[0].at > 600) kit.strip(), current() || draw(); // (the rows too: the bar speaks of what they show)
      }, 300);
      while (D.queue.length) {
        const q = D.queue[0];
        const same = () => q.id === Lib.id && q.life === host.lifeNow() && !q.off; // (what was asked for was about that timeline)
        while (held() && same()) await new Promise((r) => setTimeout(r, 30));
        const here = same();
        const ok = here && (await q.run(same).catch(() => void toast('Something went wrong, so nothing was changed.')));
        if (ok) (later = missed > 0), (missed += ok.left), made1++;
        else if (q.off) off += q.gs.length;
        else (missed += q.gs.length), (later = failed++ > 0 || !here || !same() || later); // (each message takes the place of the one before)
        if (!q.off) D.stop = false;
        // (One that was settled by hand, or was to stay as it is, is back unticked: the best one isn't what they chose.)
        if (!ok && (q.hand || !q.n)) for (const g of q.gs) tick(g, false);
        D.queue.shift();
        D.files = null;
        for (const id of q.ids) D.put.delete(id);
        D.n++;
        if (W.open) kit.renderNav();
        if (W.open && kit.at()) kit.strip(), draw();
      }
      clearInterval(beat);
      D.atIt = false;
      if (off) toast(made1 ? `Stopped. ${many(off, 'is', 'are')} back in the list.` : 'Stopped. Nothing was changed.');
      if (later) toast(`${many(missed, 'was', 'were')} left as ${missed === 1 ? 'it is' : 'they are'}, and ${missed === 1 ? 'is' : 'are'} back in the list.`);
    }
    // Without waiting for a slow drive.
    function stopFiles() {
      D.stop = true;
      if (D.halt) D.halt.abort();
      for (const ask of [...D.asks.keys()]) answered(ask, false);
    }
    const waits = () => {
      if (!D.queue.length || performance.now() - D.queue[0].at < 600) return null;
      const total = D.queue.reduce((n, q) => n + (q.off ? 0 : q.n), 0);
      if (!total) return D.queue.some((q) => !q.off) ? { only: true, total: D.queue.reduce((n, q) => n + q.gs.length, 0), done: 0 } : null; // (nothing to open: the library is busy)
      return { total, done: Math.min(total, D.files ? D.files.done : 0) };
    };
    // How many bytes this takes in the history's file: its text is written there inside other text.
    const enc = new TextEncoder();
    const bytes = (x) => enc.encode(JSON.stringify(JSON.stringify(x))).length;
    // Still the photo it was: here, not deleted, not moved to Documents.
    const still = (x) => Lib.items.get(x.id) === x && checked(x) && !x.deleted_at;
    /*
     * What a merge changes, worked out from everything as it is now: { ops, timeline, fits(): nothing it was worked out
     * from has changed, jobs: those that can be done, long: one was left out for its words, heavy: too much for one step }.
     */
    function plan(jobs) {
      const now = nowIso();
      daysChanged(true); // (every day of the timeline its photos need is there)
      const all = new Set(jobs.flatMap((j) => [j.keep, ...j.gone].map((x) => x.id)));
      swapInMemories(new Map()); // (every memory holds items now)
      const holders = new Map();
      for (const ev of S.data.events) for (const id of new Set(ev.items || [])) if (all.has(id)) holders.set(id, [...(holders.get(id) || []), ev]);
      const at = (x) => holders.get(x.id) || [];
      // The words a memory shows with a photo: its own, or the library's.
      const says = (ev, x) => ((ev.itemOwn && ev.itemOwn[x.id] && 'cap' in ev.itemOwn[x.id] ? ev.itemOwn[x.id].cap : x.caption) || '');
      const ops = [];
      const to = new Map();
      const words = new Map();
      const plain = new Set();
      const days = new Map();
      const done = [];
      let long = false;
      for (const j of jobs) {
        const { keep, gone } = j;
        const vers = [keep, ...gone];
        const evs = [...new Set(vers.flatMap(at))];
        const said = (ev) => [...new Set(vers.filter((x) => (ev.items || []).includes(x.id)).map((x) => says(ev, x)).filter(Boolean))];
        // One memory at most shows it: all the words are the photo's own. More of them: each keeps what it showed.
        const one = evs.length < 2;
        const m = mergeOps(keep, gone, { now, more: one ? evs.flatMap(said) : [], held: (x) => !one && at(x).some((ev) => says(ev, x) === x.caption), albumThere: (a) => Lib.albums.has(a) });
        // (A memory keeps at most 2,000 characters with a photo, the library 5,000. Nothing is cut short.)
        const own = one ? [] : evs.map((ev) => said(ev).join('\n'));
        if (m.long || own.some((x) => x.length > 2000)) {
          long = true;
          continue;
        }
        done.push(j);
        ops.push(...m.ops);
        if (one) plain.add(keep.id);
        else if (m.words !== undefined) words.set(keep.id, m.words);
        for (const x of gone) to.set(x.id, keep.id);
        // A day of the timeline that had one of them keeps it, though the photo's date may be another day's now.
        for (const x of vers) {
          const d = x.on_timeline && x.taken ? x.taken.slice(0, 10) : null;
          if (d && d !== m.day) days.set(d, [...new Set([...(days.get(d) || []), keep.id])]);
        }
      }
      // What was kept beside one that goes is kept beside the one in its place.
      const beside = new Map(done.map((j) => [j.keep.id, new Set([...apartOf(j.keep), ...(j.stay || []).map((x) => x.id)])]));
      const end = (id) => to.get(id) || id;
      for (const it of Lib.items.values()) {
        if (!it.apart) continue;
        for (const id of apartOf(it)) {
          if (to.has(it.id)) beside.get(end(it.id)).add(id).add(end(id));
          if (to.has(id)) beside.get(end(id)).add(it.id).add(end(it.id));
          if (beside.has(it.id)) beside.get(it.id).add(end(id));
        }
      }
      for (const { keep } of done) {
        const ids = beside.get(keep.id);
        // (One that goes stays in it too: it may be put back from Recently deleted.)
        for (const id of [...ids]) if (end(id) === keep.id) ids.delete(id);
        setApart(ops, keep, ids);
      }
      // One that stays and gets nothing is part of the change too: it is the person's choice from now on, not only its import's.
      const has = new Set(ops.map((o) => o[1]));
      for (const { keep } of done) if (!has.has(keep.id)) ops.push(['set', keep.id, 'on_timeline', keep.on_timeline ? 1 : 0]);
      const swap = swapInMemories(to, { words, plain, days });
      const by = done.flatMap((j) => [j.keep, ...j.gone]).map((x) => [x, x.by]);
      const stamp = S.data.updatedAt;
      const fits = () => swap.still() && S.data.updatedAt === stamp && by.every(([x, b]) => still(x) && x.by === b);
      // (At least what the Undo step takes; the history keeps 40 MB. As it is written there: with what it was before, and who changed it last.)
      const later = new Map(done.map((j) => [j.keep.id, { ...j.keep }]));
      for (const [k, id, f, v] of ops) if (k === 'set' && later.has(id)) later.get(id)[f] = v;
      const written = ops.map(([k, id, f, v]) => [k, `i:${id}`, f, k === 'set' ? Lib.items.get(id)[f] ?? null : [], v]);
      D.weight = swap.weight(bytes, later) + 1.05 * bytes(written) + 200 * all.size + 1000;
      return { ops, timeline: swap.timeline, fits, jobs: done, long, heavy: D.weight > 38 * 1024 * 1024 };
    }
    // Does it for each of these, a dozen at a time: a slow drive isn't asked for thousands of files at once.
    async function some(list, does) {
      list = [...list];
      await Promise.all(Array.from({ length: 12 }, async () => {
        for (let j = list.shift(); j && !D.stop; j = list.shift()) await does(j);
      }));
    }
    // → the ids of those whose file opens; null when it was stopped.
    async function filesWhole(jobs) {
      const ok = new Map(); // → the stamps of their files
      const early = new Set();
      const films = jobs.filter((j) => isFilm(j.keep)); // two at a time: each opens two
      const photos = jobs.filter((j) => !isFilm(j.keep));
      let done = 0;
      window.LLDupeFilms.many(films.length > 1 && !D.at);
      await Promise.all([films, films, photos, photos, photos, photos].map(async (q) => {
        for (let j = q.pop(); j && !D.stop; j = q.pop()) {
          const file = await opens(j, early);
          if (file) ok.set(j.keep.id, file);
          else if (D.redoing) stopFiles(); // (one is enough to refuse a Redo)
          done++;
          D.files = { done };
        }
      }));
      window.LLDupeFilms.many(false);
      // Are they still there, and the same? (Those opened ahead weren't asked yet. The others, a while ago: a merge asks about all
      // of them once more when it is its turn (unchanged()), so only a Redo does here.)
      const again = D.stop ? [] : jobs.filter((j) => ok.has(j.keep.id) && (D.redoing || early.has(j)));
      const other = [];
      const holds = async (j) => (await stamps(j, 30000, D.halt.signal)) === ok.get(j.keep.id);
      await some(again, async (j) => {
        if (await holds(j)) return;
        ok.delete(j.keep.id);
        anew(jobKey(j));
        D.saved.delete(jobKey(j));
        if (early.has(j)) other.push(j);
        else if (D.redoing) stopFiles();
      });
      // (Another file since it was opened ahead: opened anew.)
      for (const j of other) {
        const file = !D.stop && (await opens(j));
        if (file) ok.set(j.keep.id, file);
        else if (D.redoing) stopFiles();
      }
      if (other.length && D.redoing) await some(jobs, async (j) => ok.has(j.keep.id) && ((await holds(j)) || ok.delete(j.keep.id))); // (that took a while)
      for (const j of jobs) if (D.bad.has(j.keep.id)) ok.delete(j.keep.id); // (it stopped playing meanwhile)
      return D.stop ? null : ok;
    }
    /*
     * Before the Redo of a merge (sets: [the one that stays, those that go], as ids): do the files of the ones that stay
     * still open? They were opened for the merge, and may be gone or damaged since. loose: those that go of which the person
     * was told that they differ a little; the others must be as alike as they were then. Changes wait for it, so it ends at the first one that doesn't open.
     * → 'ok', 'gone', 'stopped' (stopReopen), or 'busy' (a merge is under way).
     */
    async function reopen(sets, loose = []) {
      const jobs = sets.map((ids) => ids.map((id) => Lib.items.get(id))).map(([keep, ...gone]) => ({ keep, gone }));
      if (!jobs.length || !jobs.every((j) => j.keep && j.gone.length && j.gone.every(Boolean))) return 'gone';
      if (D.merging || D.atIt) return 'busy';
      D.loose = new Set(loose);
      D.merging = D.redoing = true;
      D.stop = D.gaveUp = false;
      D.halt = new AbortController();
      D.halted = new Promise((yes) => D.halt.signal.addEventListener('abort', () => yes(null), { once: true }));
      try {
        const whole = await filesWhole(jobs);
        return D.gaveUp ? 'stopped' : whole && jobs.every((j) => whole.has(j.keep.id)) ? 'ok' : 'gone';
      } finally {
        D.merging = D.redoing = false;
        if (!D.gaveUp) D.stop = false;
        D.files = null;
      }
    }
    const stopReopen = () => void (D.redoing && ((D.gaveUp = true), stopFiles()));
    // The version that shows now: itself, or the one a merge put in its place. (After an Undo it is itself again.)
    function nowOf(id) {
      const gone = (x) => (Lib.items.get(x) || {}).deleted_at;
      for (let i = 0; i < 20 && gone(id) && D.now.has(id); i++) id = D.now.get(id);
      return id;
    }
    D.whole = wholeOf;
    function setApart(ops, it, ids) {
      const v = ids.size ? JSON.stringify([...ids].sort()) : null;
      if (v !== (it.apart || null)) ops.push(['set', it.id, 'apart', v]);
    }
    // Every one of these stays as it is, and they are never listed together again.
    async function keep(groups, valid) {
      if (!usable()) return void toast(why());
      const asked = groups;
      let r = null;
      for (let i = 0; i < 3 && r === null; i++) {
        while (held() && valid()) await new Promise((yes) => setTimeout(yes, 30));
        if (!valid()) return;
        groups = groups.map((g) => ({ ...g, items: g.ids.map((id) => Lib.items.get(id)) })).filter((g) => g.items.every((it) => it && still(it)));
        if (!groups.length) return void toast('Those changed meanwhile, so nothing was done.');
        r = await keepNow(groups, valid);
      }
      if (r === null && valid()) toast('Those were just changed, so nothing was done. Try again.');
      if (!r) return;
      const n = groups.length;
      const what1 = noun(best1(groups), n);
      const left = asked.length - n;
      groups.forEach(untouched);
      for (const g of asked) if (!groups.some((x) => x.key === g.key)) tick(g, false); // (it was to stay as it is)
      toast(`${n > 1 ? `Every version of ${fmtInt(n)} ${what1} stays. You won’t be asked about them again` : `${groups[0].ids.length > 2 ? 'All of them stay' : 'Both stay'}. You won’t be asked about ${groups[0].ids.length > 2 ? 'these' : 'these two'} again`}${left ? `. ${many(left, 'was', 'were')} left, because something about ${left === 1 ? 'it' : 'them'} changed meanwhile` : ''}`, undoIt);
      return { left };
    }
    // (null: something about them changed while the library was asked, so it is worked out again.)
    function keepNow(groups, valid) {
      const ops = [];
      for (const g of groups) g.items.forEach((it, i) => i < g.items.length - 1 && setApart(ops, it, new Set([...apartOf(it), ...g.ids.slice(i + 1)])));
      const n = groups.length;
      const was = groups.flatMap((g) => g.items.map((it) => [it, it.apart]));
      return change(n === 1 ? `${keepWord(groups[0])} versions of a ${noun(best1(groups), 1)}` : `Keep every version of ${fmtInt(n)} ${noun(best1(groups), n)}`, ops, { still: () => valid() && !editing() && was.every(([it, x]) => still(it) && it.apart === x) });
    }
    // One is done: on to the next in the list, or back to the list.
    function doneWith(g, run, files, hand) {
      if (!usable()) return;
      const list = shown();
      const next = list[list.indexOf(g) + 1] || list[list.indexOf(g) - 1] || null;
      const comparing = D.at === g.key;
      const button = !comparing && document.activeElement && document.activeElement.dataset.k;
      send([g], run, files);
      D.queue[D.queue.length - 1].hand = hand;
      groupsNow();
      D.went = performance.now();
      if (comparing && next && made.by.has(next.key)) open(made.by.get(next.key));
      else if (comparing) leave();
      kit.strip();
      draw();
      if (comparing) return;
      const row = next && D.rows.get(next.key); // (its row is gone: the keyboard goes on from the next one)
      const b = (row && button && row.querySelector(`[data-k="${button}"]`)) || $('.pd2-list', box());
      if (b) b.focus({ preventScroll: true });
    }
    const one = (g) => ({ keep: g.items[0], gone: g.items.slice(1) });
    // What the check says of these now, all of them together: { clear, why, odd: the pairs that aren't clear }, or null when they aren't one photo to it.
    function together(items) {
      const pairs = items.flatMap((x, i) => items.slice(i + 1).map((y) => pairOf(x.id, y.id))).filter(Boolean);
      const g = window.LLLookalike.groups(pairs, (a, b) => apart(Lib.items.get(a), Lib.items.get(b)) || otherMoment(Lib.items.get(a), Lib.items.get(b)))[0];
      return g && g.ids.length === items.length ? { clear: g.clear, why: g.why, odd: pairs.filter((p) => (p.film ? p.v : window.LLLookalike.verdict(p)) !== 'clear').map((p) => [p.a, p.b].sort().join(' ')) } : null;
    }
    const asked = (j) => ({ ...j, said: together([j.keep, ...j.gone]) }); // (what is on the screen as they press it)

    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-dup]');
      if (!b || b.disabled || !kit.at()) return;
      const k = b.dataset.dup;
      const row = b.closest('[data-dup-row]');
      groupsNow();
      const g = row ? made.by.get(row.dataset.dupRow) : current();
      // (The check may have found meanwhile that another one is the best: what is on the screen counts.)
      if (g && /^(mergeone|use|stay)$/.test(k) && D.best !== g.ids[0]) return draw();
      const ver = b.closest('[data-ver]') && b.closest('[data-ver]').dataset.ver;
      const again = () => (kit.strip(), draw());
      if (!D.merging) D.stop = false;
      if (k === 'again') return check();
      if (k === 'all') return all();
      if (k === 'none') return shown().forEach((x) => tick(x, false)), again();
      // (Exactly the ones the bar counted: the check may have found more since.)
      const barred = () => D.bar.map(([key, best]) => [made.by.get(key), best]).filter(([x, best]) => x && ticked(x) && x.ids[0] === best).map(([x]) => x);
      if (k === 'stop') return D.queue.forEach((q) => (q.off = true)), stopFiles();
      if (k === 'merge' || k === 'keep') {
        if (performance.now() - D.went < 250) return;
        const gs = barred();
        if (gs.length < D.bar.length) return again(), toast('Some of these just changed, so nothing was done. Have a look, then press it again.');
        D.went = performance.now();
        const jobs = gs.map((x) => asked(one(x)));
        send(gs, (valid) => (k === 'merge' ? merge(jobs, null, valid) : keep(gs, valid)), k === 'merge');
        again();
        if ($('.pd2-list', box())) $('.pd2-list', box()).focus({ preventScroll: true }); // (the bar may be gone)
        return;
      }
      if (k === 'back') return leave();
      if (k === 'in' || k === 'out') return zoomTo(D.zoom * (k === 'in' ? 1.5 : 1 / 1.5));
      if (k === 'fit') return zoomTo(1);
      if (!g) return;
      // (The second click of a double one: the next comparison is already under it, and nobody has seen that one.)
      if (/^(mergeone|keepone|open)$/.test(k) && performance.now() - D.went < 250) return;
      if (k === 'tick') return tick(g, !ticked(g)), again();
      if (k === 'open') return open(g);
      if (k === 'keepone') return doneWith(g, (valid) => keep([g], valid), false);
      if (k === 'prev' || k === 'next') {
        const to = shown()[shown().indexOf(g) + (k === 'next' ? 1 : -1)];
        if (to) open(to, false);
        const same = $(`[data-dup="${k}"]`, el);
        (same && !same.disabled ? same : $('.pd2-grip', box())).focus({ preventScroll: true });
        return;
      }
      if (k === 'see') return (D.left = ver), draw();
      if (k === 'use') {
        const was = chosen(g).id;
        if (ver === D.left && D.play.at != null) D.play.at = Math.max(0, D.play.at + (D.play.ahead || 0)); // (the picture it shows now)
        D.choice = ver === g.ids[0] ? null : ver;
        D.stay.delete(ver);
        D.left = was;
        draw();
        const see = $('[data-dup="mergeone"]', box());
        if (see) see.focus({ preventScroll: true });
        return;
      }
      if (k === 'stay') return D.stay.has(ver) ? D.stay.delete(ver) : D.stay.add(ver), draw();
      if (k === 'mergeone') {
        const job = asked({ keep: chosen(g), gone: goes(g), stay: g.items.filter((x) => D.stay.has(x.id)) });
        const mine = D.choice;
        return doneWith(g, (valid) => merge([job], mine, valid), true, !!mine || job.stay.length > 0);
      }
    });
    // Up and down go from row to row, on the same button of it.
    el.addEventListener('keydown', (e) => {
      // (Enter held down: one press is one group.)
      if (e.repeat && e.key === 'Enter' && e.target.closest && e.target.closest('[data-dup="keepone"], [data-dup="mergeone"]')) return e.preventDefault();
      if (!kit.at() || !/^Arrow(Up|Down)$/.test(e.key) || !e.target.closest) return;
      const row = e.target.closest('.pd2-row');
      if (!row) return;
      e.preventDefault();
      e.stopPropagation();
      const rows = D.blocks.filter((b) => b.g);
      const to = rows[rows.findIndex((b) => b.key === row.dataset.dupRow) + (e.key === 'ArrowDown' ? 1 : -1)];
      if (!to) return;
      const sc = $('.pd2-list', box());
      const top = $('.pd2-canvas', sc).offsetTop + to.y;
      if (top < sc.scrollTop) sc.scrollTop = top - 8;
      else if (top + to.h > sc.scrollTop + sc.clientHeight) sc.scrollTop = top + to.h - sc.clientHeight + 8;
      place();
      const b = $(`[data-k="${e.target.dataset.k || 'open'}"]`, D.rows.get(to.key));
      if (b) b.focus({ preventScroll: true });
    });
    const resized = new ResizeObserver(() => {
      if (!kit.at()) return;
      draw();
    });

    function all() {
      if (current() || !usable()) return;
      const list = shown().filter((g) => g.clear);
      if (!list.length) return live('No clear matches here. The others are ticked one by one.');
      for (const g of list) tick(g, true);
      kit.strip();
      draw();
      const b = $('.pd2-list', box());
      if (b && document.activeElement === document.body) b.focus({ preventScroll: true }); // (its button is gone now)
      live(`${fmtInt(list.length)} clear ${list.length === 1 ? 'match' : 'matches'} selected`);
    }
    // The view shows (on), or another one does.
    function show(on, top) {
      const node = box();
      const was = D.shown;
      D.shown = on;
      el.classList.toggle('dupes', on);
      node.hidden = !on;
      if (!on) {
        if (was) hush(), (D.at = null), (node.innerHTML = ''), node.classList.remove('tall'), D.rows.clear(), resized.disconnect();
        return;
      }
      if (!was || !node.childElementCount) {
        D.place = 0;
        resized.disconnect();
        resized.observe(node);
      }
      if (!was) {
        if (!D.merging) D.stop = false;
        for (const [k, v] of D.ready) if (!v) anew(k); // (tried again)
        D.bad.clear();
        try {
          localStorage.setItem(USED, '1');
        } catch {} // (no storage: it isn't looked for by itself next time)
        if (Lib.loaded && (!D.state || D.library !== Lib.id || (D.state === 'done' && D.unread))) (news(), check()); // (those that couldn't be opened are tried again)
        else soon();
      }
      if (top && $('.pd2-list', node)) $('.pd2-list', node).scrollTop = 0;
      draw();
    }
    function escape() {
      if (!current()) return false;
      leave();
      return true;
    }
    function close() {
      hush();
      D.shown = false;
      D.at = null;
      D.rows.clear();
      resized.disconnect();
      el.classList.remove('dupes');
    }

    window.__allmylifeDupes = {
      state: () => ({ state: D.state, why: D.why, done: D.done, total: D.total, photos: D.photos, videos: D.videos, unread: D.unread, fetched: D.fetched, pairs: D.pairs.size, seen: D.seen.size, at: D.at, left: D.left, choice: D.choice, stay: [...D.stay], cut: D.cut, zoom: D.zoom, x: D.x, y: D.y, merging: D.merging || D.queue.length > 0, weight: D.weight }),
      groups: () => groupsNow().map((g) => ({ key: g.key, ids: g.ids, clear: g.clear, why: g.why, ticked: ticked(g) })),
      pairs: () => [...D.pairs.values()],
      takeBack: (p, back) => (back ? D.pairs.set(`${p.a} ${p.b}`, p) : D.pairs.delete(`${p.a} ${p.b}`), D.n++, 1),
      hold: (on) => (W.busy += on ? 1 : -1), // the library is busy
      check,
      whole: (f) => (D.whole = f || wholeOf), // how a file is opened before a merge
      saved: () => D.saved.size,
      ready: () => [...D.ready.values()].filter((x) => typeof x === 'string').length, // those opened ahead
      places: (id) => places(id).map((x) => x.text),
      wholeOf: (id, ...others) => wholeOf(Lib.items.get(id), ...others.map((x) => Lib.items.get(x))),
      play: () => ({ ...D.play, videos: both().map((v) => ({ t: v.currentTime, muted: v.muted, paused: v.paused, ready: v.readyState })) }),
      // The numbers of the worker's pairs given by hand (speed with thousands of rows).
      feed: (pairs) => {
        clearTimeout(D.timer);
        D.turn++;
        Object.assign(D, { library: Lib.id, state: 'done', pairs: new Map(pairs.map((p) => [`${p.a} ${p.b}`, p])), n: D.n + 1, done: Lib.items.size, total: Lib.items.size });
        for (const p of pairs) if (p.film) D.sound.set(p.a, p.sa), D.sound.set(p.b, p.sb);
        for (const id of Lib.items.keys()) D.seen.add(id);
        redraw();
      },
    };
    return { can, count, strip, show, escape, close, all, soon, reopen, stopReopen, nowOf };
  }

  window.LLDupes = { init, mergeOps, better, otherMoment };
})();
