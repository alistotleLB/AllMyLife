/*
 * The Personal Media Library (3.0.0; "Your photos" in the code): the photo library as a full window (docs/mockups/photo-library-import/plan.md,
 * Direction B). It replaces the 2.7.0 side panel. app.js starts it once with LLPhotos.init(host), where
 * host holds what it shares with the app; everything else about the window is here.
 *
 *  - What it shows: every picture of the library (Lib in app.js), each with the memories that hold it.
 *    A library that can't be used still shows the pictures in memories, and says what's wrong.
 *  - The grid draws only the rows on screen (layout() works out every row, draw() makes the few in view),
 *    from thumbnails, so 100,000 pictures scroll like 100.
 *  - Every change goes through libChange() (or commit() when only memories change): one Undo step each.
 *  - Import: the buttons show when window.LLLibImport exists and call LLLibImport.open(). An import's
 *    own view holds the items whose origin (their own, or in an album) is 'import:<id>'; its name comes from
 *    LLLibImport.imports() ([{ id, created, sources }]). showImport(id) opens it.
 *  - Two sides, Photos and Documents, in the one window (W.docs: Documents shows). Each keeps its own view, search,
 *    order, picks and place while the other shows (swapSide). The header, the line, the sidebar, the list's drawing, the
 *    picks, the keys and the panels here serve both; what only documents have is in documents.js (LLDocs).
 *  - The Duplicates view (Find duplicates) has a list and a comparison of its own in place of the grid: dupes.js (LLDupes).
 */
(function () {
  'use strict';

  const ico = (d) => `<svg viewBox="0 0 20 20" aria-hidden="true">${d}</svg>`;
  const ICON = {
    post: ico('<path d="M4.4 3.4h11.2a1.4 1.4 0 0 1 1.4 1.4v7.400a1.4 1.4 0 0 1-1.4 1.4H9.600l-3.800 3v-3H4.400A1.4 1.4 0 0 1 3 12.200V4.800a1.4 1.4 0 0 1 1.4-1.4zM6.400 7h7.200M6.400 10h4.600"/>'),
    all: ico('<rect x="2.8" y="4.5" width="14.4" height="11" rx="2"/><circle cx="7.3" cy="8.4" r="1.4"/><path d="m3.5 14 4.3-3.6 3 2.4 2.4-2 3.3 2.8"/>'),
    dupes: ico('<rect x="2.8" y="3.8" width="10" height="8.4" rx="1.6"/><path d="M15.2 7.6a1.6 1.6 0 0 1 2 1.5v5.5a1.6 1.6 0 0 1-1.6 1.6H8.8a1.6 1.6 0 0 1-1.6-1.5"/>'),
    recent: ico('<circle cx="10" cy="10" r="7"/><path d="M10 5.8V10l2.8 1.8"/>'),
    mem: ico('<path d="M3 6h9M3 10h14M3 14h7"/>'),
    nomem: ico('<path d="M3 6h5M11.5 6H12M3 10h3M9.5 10H17M3 14h7M3.5 17 16.5 3"/>'),
    cant: ico('<circle cx="10" cy="10" r="6.8"/><path d="m5.2 5.2 9.6 9.6"/>'),
    noalb: ico('<path d="M3 6.2A1.2 1.2 0 0 1 4.2 5h3.4l1.6 1.8h6.6A1.2 1.2 0 0 1 17 8v6.3a1.2 1.2 0 0 1-1.2 1.2H4.2A1.2 1.2 0 0 1 3 14.3zM8 11.2h4"/>'),
    nodate: ico('<path d="M3.5 6.5a1 1 0 0 1 1-1h11a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1zM3.5 9h13M7 3.5v3M13 3.5v3M8.4 11.2l3.2 3.2M11.6 11.2l-3.2 3.2"/>'),
    date: ico('<path d="M3.5 6.5a1 1 0 0 1 1-1h11a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1zM3.5 9h13M7 3.5v3M13 3.5v3M10 11.2v3.2"/>'),
    place: ico('<path d="M10 17.2s5.2-4.6 5.2-9a5.2 5.2 0 0 0-10.4 0c0 4.4 5.2 9 5.2 9z"/><circle cx="10" cy="8.2" r="1.9"/>'),
    noplace: ico('<path d="M6 5a5.2 5.2 0 0 1 9.2 3.2c0 1.6-.7 3.3-1.6 4.7M11.9 15.2A22 22 0 0 1 10 17.2s-5.2-4.6-5.2-9c0-.6.1-1.1.3-1.6M3.5 3.5l13 13"/>'),
    videos: ico('<rect x="2.8" y="4.5" width="14.4" height="11" rx="2"/><path d="M8.4 7.6v4.8l4-2.4z" class="fill"/>'),
    imp: ico('<path d="M10 3.5v8.6M6.6 8.9 10 12.3l3.4-3.4M3.5 13.2v2.3a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1v-2.3"/>'),
    bin: ico('<path d="M3.5 5.5h13M8 5.5V4a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.5M5.5 5.5l.8 10.6a1 1 0 0 0 1 .9h5.4a1 1 0 0 0 1-.9l.8-10.6M8.5 8.5v5.5M11.5 8.5v5.5"/>'),
    folder: ico('<path d="M3 6.2A1.2 1.2 0 0 1 4.2 5h3.4l1.6 1.8h6.6A1.2 1.2 0 0 1 17 8v6.3a1.2 1.2 0 0 1-1.2 1.2H4.2A1.2 1.2 0 0 1 3 14.3z"/>'),
    addalb: ico('<path d="M3 6.2A1.2 1.2 0 0 1 4.2 5h3.4l1.6 1.8h6.6A1.2 1.2 0 0 1 17 8v6.3a1.2 1.2 0 0 1-1.2 1.2H4.2A1.2 1.2 0 0 1 3 14.3zM10 9v4.2M7.9 11.1h4.2"/>'),
    movealb: ico('<path d="M3 6.2A1.2 1.2 0 0 1 4.2 5h3.4l1.6 1.8h6.6A1.2 1.2 0 0 1 17 8v6.3a1.2 1.2 0 0 1-1.2 1.2H4.2A1.2 1.2 0 0 1 3 14.3zM7 11.1h5.6M10.8 9.2l1.9 1.9-1.9 1.9"/>'),
    people: ico('<circle cx="7.5" cy="7" r="2.6"/><path d="M2.8 16c0-2.6 2.1-4.4 4.7-4.4s4.7 1.8 4.7 4.4M13.6 4.8a2.3 2.3 0 0 1 0 4.4M14.6 11.8c1.6.4 2.6 1.9 2.6 3.9"/>'),
    tag: ico('<path d="M3.5 4.7v4.6a1.2 1.2 0 0 0 .35.85l6 6a1.2 1.2 0 0 0 1.7 0l4.6-4.6a1.2 1.2 0 0 0 0-1.7l-6-6a1.2 1.2 0 0 0-.85-.35H4.7a1.2 1.2 0 0 0-1.2 1.2z"/><circle cx="7" cy="7" r="1" class="fill"/>'),
    timeline: ico('<path d="M3 6.5h8M6 10h11M3 13.5h7"/><path d="M14.5 3v3.4M12.8 4.7h3.4"/>'),
    offline: ico('<path d="M3 6.5h14M6 10h11M3 13.5h7M12.8 4h3.4"/>'),
    memory: ico('<path d="M3.5 5.5a1.5 1.5 0 0 1 1.5-1.5h10a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 15 16H5a1.5 1.5 0 0 1-1.5-1.5zM10 7.4v5.2M7.4 10h5.2"/>'),
    back: ico('<path d="M4 8.5h8a4 4 0 0 1 0 8H8M7 5.3 3.8 8.5 7 11.7"/>'),
    more: ico('<circle cx="4.5" cy="10" r="1.3" class="fill"/><circle cx="10" cy="10" r="1.3" class="fill"/><circle cx="15.5" cy="10" r="1.3" class="fill"/>'),
    clear: ico('<path d="m5.5 5.5 9 9M14.5 5.5l-9 9"/>'),
    tick: ico('<path d="m5.5 10.5 3 3 6-7"/>'),
    chev: ico('<path d="m8 6 4 4-4 4"/>'),
    plus: ico('<path d="M10 4.5v11M4.5 10h11"/>'),
    order: ico('<path d="M6.5 3.5v13M3.5 13.5l3 3 3-3M13.5 16.5v-13M10.5 6.5l3-3 3 3"/>'),
    find: ico('<circle cx="9" cy="9" r="5.5"/><path d="m13 13 4 4"/>'),
    check: ico('<path d="M10 3 4.5 5v4.6c0 3.4 2.3 5.9 5.5 7.4 3.2-1.5 5.5-4 5.5-7.4V5zM7.4 10l1.9 1.9 3.4-3.8"/>'),
    warn: ico('<path d="M10 3.4 2.9 16h14.2zM10 8.2v3.6M10 13.8v.01"/>'),
    doc: ico('<path d="M5 3.5h6.5L15.5 7.5V16a.8.8 0 0 1-.8.8H5a.8.8 0 0 1-.8-.8V4.3A.8.8 0 0 1 5 3.5zM11.3 3.6v4h4M7 11h6M7 13.7h4"/>'),
    pen: ico('<path d="M4 16l.8-3.4 8.300-8.300a1.500 1.500 0 0 1 2.100 0l.5.5a1.500 1.500 0 0 1 0 2.100L7.400 15.200zM11.800 5.600l2.600 2.600"/>'),
    down: ico('<path d="m6.500 8.500 3.500 3.500 3.500-3.500"/>'),
    menu: ico('<path d="M3.5 5.5h13M3.5 10h13M3.5 14.5h13"/>'),
    play: ico('<path d="M6.5 4.5v11l9-5.5z"/>'),
  };

  function init(host) {
    const {
      $, $$, esc, clamp, fmtInt, uid, nowIso, S, Lib, Pics, Hist, Store, MONTHS_LONG,
      evPics, postPics, postsOf, postSays, evTags, evPeopleIds, eventById, layerById, personById, personByName, namesakes, askNamesake, nameParts, cutTo, personAvatar, peopleOn, extent, ageAt, whenText, whenWith, evTitle, fmtD, evColor,
      isCountryLayer, libOnly, dayHasYours, rememberRemoved, forgetRemoved, showPost, followPosts, settleRemovedPictures, socialMode, mediaKeys, picsOpen, picsCloseAll,
      exampleStop, recOfItem, photoUrl, commit, histSync, undo, redo, libChange, libLoad, libSettled,
      toast, hideToast, openModal, closeModal, modalCard, confirmBox, openCtx, hideCtx, closePopover, hideTooltip, tip, openEventForm, openLightboxList, photoDamaged, focusEvent,
      loadMap, getMap, searchPlaces, nearestPlace, nearestTown, cityOf, loadParts, kmBetween, toMap, fromMap, MAP_W, MAP_H, flagOrText, countryNames, countryAtTime,
      dateInputs, wireDateRow, readDate, allTags, cleanTag, shortName, TIME_OK, PHOTO_NAME, DAY_VIDEOS, daysChanged, isDoc, isFolder, docsOf, docName, libWhy, moveToDocs, moveToPhotos,
    } = host;
    const fits = (re, s) => typeof s === 'string' && re.test(s);
    const DAY = 86400000;
    const el = $('#photosWin');
    const W = {
      open: false, view: 'all', q: '', newest: true, sel: new Set(), anchor: null, at: null, side: null, opener: null,
      shown: [], where: new Map(), blocks: [], height: 0, width: 0, els: new Map(), busy: 0, open2: new Set(), nav: false, hidden: [], over: null,
      docs: false, solo: null, alone: false, top: 0, // solo: the open document, while a panel is about it and not about the picks
    };
    // What the side that isn't showing was looking at: swapped with W's own by swapSide().
    const other = { view: 'all', q: '', newest: true, sel: new Set(), anchor: null, at: null, top: 0 };
    try {
      W.open2 = new Set(JSON.parse(localStorage.getItem('allmylife.albumsOpen') || '[]').filter((x) => typeof x === 'string'));
    } catch {
      /* no storage: the tree opens folded */
    }

    // ─── words ───
    const many = (n, one, more) => `${fmtInt(n)} ${n === 1 ? one : more}`;
    // "12 photos", "1 video", "248 photos and videos": what a set of pictures is called.
    function what(list, n = list.length) {
      if (list.length && list[0].doc) return many(n, 'document', 'documents');
      let v = 0;
      let p = 0;
      for (const e of list) if (e.video ? ++v : ++p) if (v && p) break;
      return v && p ? many(n, 'photo or video', 'photos and videos') : v ? many(n, 'video', 'videos') : many(n, 'photo', 'photos');
    }
    const them = (n) => (n === 1 ? 'it' : 'them');
    const they = (n, verb1, verbN) => (n === 1 ? `It ${verb1}` : `They ${verbN}`);
    // The way Windows counts, as the import and Settings do (1 MB = 1,048,576 bytes); a small file in KB.
    const size = (b) => (b >= 1048576 && window.LLLibImport ? window.LLLibImport.words.size(b) : `${Math.max(1, Math.round(b / 1024))} KB`);
    const dur = (s) => {
      s = Math.round(s || 0);
      return s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : '';
    };
    const undoIt = { label: 'Undo', fn: undo };

    // ─── when an older photo was taken ───
    // Before 2.7.0 a photo kept no time of its own. Only photos in a memory longer than two days need it;
    // their EXIF is read from the stored file, a few at a time after start-up, and kept on this computer
    // (never in the timeline, so there is nothing to save or undo). `.v2` (2.14.0): read again under the
    // library's date rules.
    const PT = { map: null, queue: [], working: false, KEY: 'allmylife.photoTimes.v2', OLD: 'allmylife.photoTimes', MAX: 400, changed: false };
    function times() {
      if (PT.map) return PT.map;
      PT.map = new Map();
      try {
        localStorage.removeItem(PT.OLD);
        const o = JSON.parse(localStorage.getItem(PT.KEY) || '{}');
        if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) if (PHOTO_NAME.test(k) && (v === '' || fits(TIME_OK, v))) PT.map.set(k, v);
      } catch {
        /* no storage: read again next time */
      }
      return PT.map;
    }
    function timesSave() {
      try {
        localStorage.setItem(PT.KEY, JSON.stringify(Object.fromEntries([...times()].slice(-20000))));
      } catch {
        /* full or not allowed: they are read again next time */
      }
    }
    function timesAtStart() {
      const map = times(); // drops the list kept before 2.14.0
      if (Store.mode !== 'server') return;
      const todo = [];
      for (const ev of S.data.events) {
        if (!ev.start || ev.source || ev.photosDay || extent(ev).b - extent(ev).a <= 2 * DAY) continue;
        for (const p of evPics(ev).photos) if (!p.time && !map.has(p.file) && /\.jpe?g$/i.test(p.file)) todo.push(p.file);
      }
      PT.queue = [...new Set(todo)].slice(0, PT.MAX);
      timesWork();
    }
    async function timesWork() {
      if (PT.working) return;
      PT.working = true;
      try {
        while (PT.queue.length) {
          const file = PT.queue.shift();
          let time = '';
          try {
            // The first 128 KB hold a camera's EXIF; the server answers with only that piece.
            const r = await fetch(photoUrl(file), { headers: { Range: 'bytes=0-131071' } });
            if (r.ok || r.status === 206) {
              const meta = host.photoFacts(await window.LLMediaMeta.read(new Uint8Array(await (await r.blob()).slice(0, window.LLMediaMeta.HEAD).arrayBuffer())), file);
              time = (meta && meta.time) || (meta && meta.date ? `${meta.date}T12:00` : '');
            }
          } catch {
            time = '';
          }
          times().set(file, time);
          PT.changed = true;
        }
      } finally {
        PT.working = false;
      }
      if (PT.changed) {
        PT.changed = false;
        timesSave();
        idx = null;
        if (W.open && !W.sel.size) render();
      }
    }

    // ─── the index: every picture once ───
    const TAKEN = /^\d{4}-\d\d-\d\d(T\d\d:\d\d(:\d\d(\.\d{1,3})?)?)?$/;
    const msCache = new Map();
    function ms(s) {
      if (typeof s !== 'string') return NaN;
      let v = msCache.get(s);
      if (v === undefined) {
        v = TAKEN.test(s) ? Date.parse(s.length === 10 ? `${s}T00:00:00Z` : s.length === 16 ? `${s}:00Z` : `${s}Z`) : NaN;
        if (msCache.size > 400000) msCache.clear();
        msCache.set(s, v);
      }
      return v;
    }
    // Only a year ('1988') or a year and month ('1988-07') known: when it starts and ends.
    const YM = /^\d{4}(-\d\d)?$/;
    const ymStart = (s) => Date.UTC(+s.slice(0, 4), s.length > 4 ? s.slice(5) - 1 : 0, 1);
    const ymEnd = (s) => Date.UTC(+s.slice(0, 4), s.length > 4 ? +s.slice(5) : 12, 1) - 1;
    const exactness = (e) => (!e.ym ? 2 : e.ym.length > 4 ? 1 : 0); // at the same moment, the vaguer ones first: they make one group
    const NONE = Object.freeze([]);
    // The people tagged on it, by name. (NONE for nearly every one: no list of its own.)
    let byPerson = null; // the persons by id, made once for each state of the timeline
    const whoOn = (it) => {
      if (!it.people.size) return NONE;
      const key = [S.data.people, S.data.people.length, S.data.updatedAt, Hist.seq];
      if (!byPerson || byPerson.key.some((x, i) => x !== key[i])) byPerson = Object.assign(new Map(S.data.people.map((p) => [p.id, p])), { key });
      const who = peopleOn(it, byPerson);
      return who.length ? who.sort((a, b) => a.name.localeCompare(b.name)) : NONE;
    };
    function countWho(folk, e) {
      for (const p of e.who) (folk.get(p.id) || folk.set(p.id, { p, n: 0 }).get(p.id)).n++;
      return e.who.length > 0;
    }
    // A photo on the timeline: in a memory with a date, or on its day of the Photos layer.
    const onTl = (e) => !e.video && (!!e.days || e.evs.some((v) => !!v.start));
    let idx = null;
    function index() {
      const evs = S.data.events;
      const key = [evs, evs.length, S.data.updatedAt, Hist.seq, Lib.gen, Lib.loaded, S.data.settings.birth];
      if (idx && idx.key.every((x, i) => x === key[i])) return idx;
      const byId = new Map();
      const dead = []; // Recently deleted
      if (Lib.loaded) {
        for (const it of Lib.items.values()) {
          if (it.absent || it.state === 'gone' || isDoc(it)) continue; // (documents: docIndex)
          const e = { id: it.id, it, rec: null, video: it.kind === 'video', evs: NONE, ev: null, day: null, t: Infinity, own: false, part: '', ym: '', src: '', plat: null, who: whoOn(it), w: it.w || 0, h: it.h || 0, hay: null };
          if (it.deleted_at) dead.push(e);
          byId.set(it.id, e);
        }
      }
      // The memories that show each one. A day of the Photos layer only gathers them: not a memory you made.
      const span = spansOf();
      for (const ev of evs) {
        if (ev.photosDay) {
          for (const r of host.dayPics(ev)) {
            const e = byId.get(r.id);
            if (!e) continue;
            e.days = [...(e.days || []), ev]; // (on two when another version of it was on the other: its own day is the one of its date)
            if (!e.day || (e.it.taken || '').startsWith(ev.photosDay)) e.day = ev;
          }
          continue;
        }
        const P = evPics(ev);
        for (const [recs, video] of [[P.photos, false], [P.videos, true]]) {
          for (const r of recs) {
            const id = byId.has(r.id) ? r.id : String(r.file).split('.')[0];
            let e = byId.get(id);
            if (!e) byId.set(id, (e = { id, it: null, rec: r, video, evs: NONE, ev: null, day: null, t: Infinity, own: false, part: '', ym: '', src: '', plat: null, who: NONE, w: r.w || 0, h: r.h || 0, hay: null }));
            if (!e.rec) e.rec = r;
            if (e.evs === NONE) e.evs = [ev];
            else if (!e.evs.includes(ev)) e.evs.push(ev);
          }
        }
      }
      const tree = albumTree();
      const n = { all: 0, recent: 0, mem: 0, nomem: 0, noalb: 0, nodate: 0, noplace: 0, places: 0, people: 0, videos: 0, ontl: 0, deleted: dead.length };
      const folk = new Map(); // someone's id -> { p, n: how many they are tagged on }
      const srcs = new Map();
      const imports = new Map();
      const items = [];
      const old = times();
      const recentFrom = new Date(Date.now() - 30 * DAY).toISOString();
      let i = 0;
      for (const e of byId.values()) {
        const it = e.it;
        dateIt(e, span, old);
        const main = e.ev;
        const kind = (it && it.source) || (main && main.source && main.source.kind);
        if (kind && window.LLPlatforms) {
          e.plat = window.LLPlatforms.platform(kind, (main && main.start) || (it && it.time) || '');
          if (e.plat) e.src = e.plat.key === 'twitter' ? 'x' : e.plat.key;
        }
        e.place = placeOf(e);
        e.city = e.place ? cityOf(e.place) : '';
        e.added = it && it.added_at ? it.added_at : '';
        for (const v of e.evs) if (v.createdAt && (!e.added || v.createdAt < e.added)) e.added = v.createdAt;
        e.n = i++;
        if (it && it.deleted_at) continue;
        items.push(e);
        n.all++;
        if (e.video) n.videos++;
        if (onTl(e)) n.ontl++;
        if (e.evs.length) n.mem++;
        else n.nomem++;
        if (e.t === Infinity) n.nodate++;
        if (e.place) n.places++;
        else n.noplace++;
        if (countWho(folk, e)) n.people++;
        if (e.added >= recentFrom) n.recent++;
        if (e.src) {
          const s = srcs.get(e.src);
          if (s) s.n++;
          else srcs.set(e.src, { n: 1, name: e.src === 'x' ? 'X' : e.plat.name });
        }
        for (const id of importIds(it)) imports.set(id, (imports.get(id) || 0) + 1);
        e.inAlbum = countIn(tree, it);
        if (!e.inAlbum) n.noalb++;
      }
      items.sort(byTime);
      dead.sort(lastDeleted);
      idx = { key, items, dead, byId, n, folk, srcs, imports, tree, recentFrom };
      return idx;
    }
    const byTime = (a, b) => a.t - b.t || exactness(a) - exactness(b) || a.n - b.n;
    const lastDeleted = (a, b) => (a.it.deleted_at < b.it.deleted_at ? 1 : a.it.deleted_at > b.it.deleted_at ? -1 : a.t - b.t || a.n - b.n);
    function spansOf() {
      const spans = new Map();
      return (ev) => {
        let x = spans.get(ev);
        if (!x) spans.set(ev, (x = ev.start ? extent(ev) : { a: NaN, b: NaN }));
        return x;
      };
    }
    // An entry's memory (ev) and time (t, own, part, ym).
    function dateIt(e, span, old) {
      const it = e.it;
      // In two memories, a picture goes by the shorter one: a day out, not the job that year.
      let main = e.evs[0] || null;
      for (let k = 1; k < e.evs.length; k++) {
        const a = span(e.evs[k]);
        const b = span(main);
        if (e.evs[k].start && (!main.start || a.b - a.a < b.b - b.a)) main = e.evs[k];
      }
      e.ev = main;
      // Its own time: the date taken when you set it or its file says it; an older one only when it is
      // inside its memory's dates, or a week from them (further off is a scan's or an edit's).
      // Only its year, or year and month, set (part): that one, and no day of any kind.
      if (it && !it.taken && YM.test(it.taken_ym || '')) e.part = e.ym = it.taken_ym;
      let t = e.part ? ymStart(e.part) : it ? ms(it.taken) : NaN;
      const cleared = !!it && !it.taken && it.taken_from === 'you'; // (you took its date away: no older one takes its place)
      if (!e.part && !cleared && !(Number.isFinite(t) && it && it.taken_from && it.taken_from !== 'old')) {
        if (!Number.isFinite(t)) t = ms((it && it.time) || (e.rec && e.rec.time));
        if (!Number.isFinite(t) && e.rec) t = ms(old.get(e.rec.file));
        if (Number.isFinite(t) && main && !e.evs.some((v) => !v.start || (t >= span(v).a - 7 * DAY && t <= span(v).b + 7 * DAY))) t = NaN;
      }
      e.own = !e.part && Number.isFinite(t);
      if (!Number.isFinite(t) && main && main.start) {
        t = span(main).a;
        if (YM.test(main.start)) e.ym = main.start; // the memory has no day (or month) either
      }
      e.t = Number.isFinite(t) ? t : Infinity;
    }
    // Counts it once in each album (or folder) it is in, and in each one around that. In any at all?
    function countIn(tree, it) {
      const seen = new Set();
      for (const a of it ? it.albums.keys() : []) {
        for (let x = tree.by.get(a); x && !seen.has(x.id); x = x.up) {
          seen.add(x.id);
          x.n++;
        }
      }
      return seen.size > 0;
    }
    /*
     * The same for the Documents side: every document once, as entries of the same shape (doc: true, name: what it is
     * called), so what is done with a selection (delete, restore, folders…) is the same code for both.
     */
    let docIdx = null;
    const undated = (e) => (e.doc ? !e.own && !e.part : e.t === Infinity); // (a paper that only goes by its memory's date still lacks its own)
    function docIndex() {
      const of = index();
      if (docIdx && docIdx.of === of) return docIdx;
      const byId = new Map();
      if (Lib.loaded) {
        for (const it of Lib.items.values()) {
          if (!isDoc(it) || it.absent || it.state === 'gone') continue;
          byId.set(it.id, { id: it.id, it, doc: true, name: docName(it), rec: null, video: false, evs: NONE, ev: null, day: null, t: Infinity, own: false, part: '', ym: '', src: '', plat: null, who: whoOn(it), place: null, city: '', w: it.w || 0, h: it.h || 0, hay: null });
        }
      }
      for (const ev of byId.size ? S.data.events : NONE) {
        for (const d of docsOf(ev)) {
          const e = byId.get(d.id);
          if (e.evs === NONE) e.evs = [ev];
          else e.evs.push(ev);
        }
      }
      const tree = albumTree(true);
      const n = { all: 0, recent: 0, mem: 0, nomem: 0, nofolder: 0, nodate: 0, people: 0, deleted: 0 };
      const folk = new Map();
      const imports = new Map();
      const items = [];
      const dead = [];
      const span = spansOf();
      let i = 0;
      for (const e of byId.values()) {
        dateIt(e, span, times());
        e.added = e.it.added_at || '';
        e.place = placeOf(e, true); // where it is about: only its own, never its memory's
        e.city = e.place ? cityOf(e.place) : '';
        e.n = i++;
        if (e.it.deleted_at) {
          dead.push(e);
          continue;
        }
        items.push(e);
        for (const id of importIds(e.it)) imports.set(id, (imports.get(id) || 0) + 1);
        e.inAlbum = countIn(tree, e.it);
        n.all++;
        n[e.evs.length ? 'mem' : 'nomem']++;
        if (!e.inAlbum) n.nofolder++;
        if (undated(e)) n.nodate++;
        if (countWho(folk, e)) n.people++;
        if (e.added >= of.recentFrom) n.recent++;
      }
      n.deleted = dead.length;
      items.sort(byTime);
      dead.sort(lastDeleted);
      docIdx = { of, items, dead, byId, n, folk, imports, tree, recentFrom: of.recentFrom };
      return docIdx;
    }
    const sideIndex = (docs) => (docs ? docIndex() : index());
    const here = () => sideIndex(W.docs); // the side that shows
    // Where it was taken: its own place, else its memory's. { name, lat, lon, own }
    function placeOf(e, ownOnly = false) {
      const it = e.it;
      if (it && (it.place || it.lat != null)) return { name: it.place || '', lat: it.lat, lon: it.lon, own: true };
      if (ownOnly) return null;
      const p = (e.ev && e.ev.place) || (e.day && e.day.place) || ((e.days || NONE).find((d) => d.place) || {}).place;
      return p && p.name ? { name: p.name, lat: p.lat, lon: p.lon, cc: p.cc, own: false } : null;
    }
    // (cityOf, in app.js, says which city a place is a part of once map/parts.json is here: the library is sorted again then.)
    let citiesAsked = false;
    async function readCities() {
      if (citiesAsked) return;
      citiesAsked = true;
      try {
        await loadParts();
        idx = null;
        if (W.open) render();
      } catch {
        citiesAsked = false; // asked again the next time the window opens
      }
    }
    const town = (name) => name.replace(/, [^,]*$/, '');
    // Its place in full: the part of the city, then the city.
    const placeWords = (e) => (!e.place ? '' : e.city ? `${town(e.place.name)}, ${e.city}` : e.place.name);
    // The albums as a tree: { roots, by: Map(id -> { id, name, up, kids, n, depth }) }. Deleted ones are out;
    // one whose parent is gone (or that would go round in a circle) sits at the top. docs: the folders of documents.
    function albumTree(docs = false) {
      const by = new Map();
      if (Lib.loaded) for (const [id, a] of Lib.albums) if (!a.deleted && isFolder(a) === docs) by.set(id, { id, name: a.name || (docs ? 'Untitled folder' : 'Untitled album'), parent: a.parent, up: null, kids: [], n: 0, depth: 0 });
      const roots = [];
      for (const x of by.values()) {
        const p = x.parent ? by.get(x.parent) : null;
        let loop = !p;
        for (let k = p, i = 0; k && !loop; k = k.parent ? by.get(k.parent) : null) loop = k === x || ++i > 60;
        if (loop) roots.push(x);
        else (x.up = p), p.kids.push(x);
      }
      const order = (list, d) => {
        list.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
        for (const x of list) (x.depth = d), order(x.kids, d + 1);
      };
      order(roots, 0);
      return { roots, by };
    }
    const albumPath = (x) => {
      const out = [];
      for (let k = x; k; k = k.up) out.unshift(k.name);
      return out;
    };
    const albumWithin = (x, out = new Set()) => {
      out.add(x.id);
      for (const k of x.kids) albumWithin(k, out);
      return out;
    };

    // ─── words about one picture ───
    // (A day of the Photos layer has a title of its own only once you name it: "Photos" says nothing about one.)
    const titleOf = (e) => (e.plat ? e.plat.name : e.ev ? e.ev.title : e.day ? [e.day, ...e.days].map((d) => d.title).find((t) => t && t !== 'Untitled') || '' : '');
    function whenOf(e) {
      if (e.part) return fmtD(e.part);
      if (e.own) {
        const s = (e.it && e.it.taken) || (e.it && e.it.time) || (e.rec && (e.rec.time || times().get(e.rec.file))) || '';
        return fmtD(String(s).slice(0, 10));
      }
      return e.ev && e.ev.start ? whenText(e.ev) : 'No date yet';
    }
    const nameOf = (e) => [titleOf(e) || (e.video ? 'Video' : 'Photo'), whenOf(e), placeWords(e), e.video && titleOf(e) ? 'video' : ''].filter(Boolean).join(', ');
    const fileUrl = (f) => (f ? photoUrl(f.startsWith('photos/') ? f.slice(7) : f) : '');
    const thumbOf = (e) => (e.it ? fileUrl(e.it.thumb || e.it.poster || (e.video ? '' : e.it.file)) : photoUrl(e.video ? e.rec.poster || '' : e.rec.thumb || e.rec.file));
    const fileOf = (e) => (e.it && e.it.file ? (e.it.file.startsWith('photos/') ? e.it.file.slice(7) : e.it.file) : e.rec ? e.rec.file : '');
    const recOf = (e) => e.rec || (e.it ? recOfItem(e.it, null) : null);

    // ─── finding ───
    // Every word must fit the start of a word in the picture's text (its caption or post, its memories'
    // titles, places, tags, notes, people and layer, its own place, tags, albums and file name, its
    // platform, the country you lived in then), or its date: a year, a decade (2010s) or a month. Mum, Mom
    // and Mother count as one word, and so on.
    const MONTH_WORDS = MONTHS_LONG.map((m) => m.toLowerCase());
    const SAME = [['mum', 'mom', 'mother', 'mama', 'mummy', 'mommy', 'mam'], ['dad', 'father', 'papa', 'daddy'], ['grandma', 'granny', 'grandmother', 'nana', 'nan'], ['grandpa', 'grandad', 'granddad', 'grandfather'], ['brother', 'bro'], ['sister', 'sis']];
    // (Letters without their marks: é is e, and أحمد is found as احمد, with vowel signs or without. An emoji is a word of its own, in any skin colour.)
    // (One made of several, like 👩‍🚀 or 1️⃣, is one too; the joiner between letters says nothing. # and * in a box get a letter: signs are left out.)
    const EMOJI = /([0-9#*]\u20e3|\p{Extended_Pictographic}[\u{e0020}-\u{e007f}]*(?:\u200d\p{Extended_Pictographic})*|\p{Regional_Indicator}{2})|\u200d/gu;
    const norm = (t) => ` ${String(t || '').normalize('NFD').replace(/[\u0300-\u036f\u064b-\u065f\u0670]/g, '').toLowerCase().replace(/\ufe0f|\p{Emoji_Modifier}/gu, '').replace(EMOJI, (m, e) => (e ? ` ${e.replace('#', 'x').replace('*', 'xx')} ` : '')).replace(/[^\p{L}\p{M}\p{N}\p{Extended_Pictographic}\p{Regional_Indicator}\u200d\u{e0020}-\u{e007f}]+/gu, ' ').trim()} `;
    const evHay = new Map(); // a memory's own words, worked out once per index
    let evHayOf = null;
    function memoryWords(ev) {
      if (evHayOf !== idx) (evHay.clear(), (evHayOf = idx));
      let s = evHay.get(ev);
      if (s === undefined) {
        const parts = [ev.title, evTags(ev).join(' '), ev.notes];
        const layer = layerById(ev.layerId);
        if (layer) parts.push(layer.name);
        if (ev.place) parts.push(ev.place.name, countryNames(ev.place.cc), cityOf(ev.place));
        for (const id of evPeopleIds(ev)) {
          const who = personById(id);
          if (who) parts.push(who.name);
        }
        evHay.set(ev, (s = norm(parts.filter(Boolean).join(' '))));
      }
      return s;
    }
    function hay(e) {
      if (e.hay != null) return e.hay;
      const it = e.it;
      const parts = [it ? it.caption : '', e.rec ? e.rec.cap : '', e.plat ? e.plat.name : '', ...(e.doc ? [e.name, it.note] : [])];
      let mem = '';
      for (const ev of e.evs) {
        mem += memoryWords(ev);
        // What this memory says with it, when that isn't what the library says.
        const own = ev.itemOwn && ev.itemOwn[e.id];
        if (own && own.cap) parts.push(own.cap);
        // The post that shows this picture, on an imported day.
        for (const post of postsOf(ev)) {
          const pp = postPics(ev, post);
          if (pp.photos.includes(e.id) || pp.videos.includes(e.id)) parts.push(post.title, post.text, post.with);
        }
      }
      for (const d of e.days || NONE) mem += memoryWords(d);
      if (it) {
        if (it.place) parts.push(it.place);
        for (const t of it.tags) parts.push(t);
        for (const p of e.who) parts.push(p.name);
        for (const a of it.albums.keys()) {
          const x = sideIndex(e.doc).tree.by.get(a);
          if (x) parts.push(...albumPath(x));
        }
        if (it.album) parts.push(it.album);
        if (it.src_path || it.file) parts.push(String(it.src_path || (it.file.startsWith('pv/') ? it.file : '')).split(/[\\/]/).pop());
      }
      if (e.city) parts.push(e.city);
      // Only a year: the country you lived in then counts when it was the same one all year.
      if (e.t !== Infinity && (!e.ym || countryAtTime(e.t) === countryAtTime(ymEnd(e.ym)))) parts.push(countryAtTime(e.t));
      e.ownHay = norm(parts.filter(Boolean).join(' ')); // (what it says itself: find() puts those first)
      return (e.hay = e.ownHay + mem);
    }
    function dateFits(e, w) {
      if (e.t === Infinity) return false;
      const d = new Date(e.t);
      if (/^\d{4}$/.test(w)) return d.getUTCFullYear() === +w;
      const dec = /^(\d{3})0s$/.exec(w);
      if (dec) return Math.floor(d.getUTCFullYear() / 10) === +dec[1];
      if (w.length < 3 || (e.ym && e.ym.length === 4)) return false; // (no month known)
      const m = MONTH_WORDS.findIndex((x) => x.startsWith(w));
      return m >= 0 && d.getUTCMonth() === m;
    }
    const wordsOf = (q) => Object.assign(norm(q).trim().split(' ').filter(Boolean).map((w) => ({ w, any: (SAME.find((g) => g.includes(w)) || [w]).map((x) => ` ${x}`) })), { all: q.trim().toLowerCase() });
    // A document is also found by any piece of its name or note, as the timeline's search finds it (docsFound in app.js): what that
    // counts is there.
    const inDoc = (e, q) => [e.name, e.it.note, e.it.caption].some((x) => x && x.toLowerCase().includes(q));
    const found = (e, words) => words.every(({ w, any }) => any.some((x) => hay(e).includes(x)) || dateFits(e, w)) || (!!e.doc && inDoc(e, words.all));

    // ─── views ───
    // …and the one these are looked at in: an album's photos, a folder's documents.
    const albumFor = (sel) => (wordsFor(sel).docs === W.docs ? album() : null);
    const album = () => (W.view.startsWith('album:') ? here().tree.by.get(W.view.slice(6)) || null : null);
    // In the order they stand in: first the ones you look things up in, then what is missing something, then the rest,
    // folded away ("More views": the empty ones aren't there at all).
    const VIEWS = [
      ['all', 'All'], ['dupes', 'Duplicates'], ['people', 'People'], ['places', 'Places'], ['deleted', 'Recently deleted'],
      ['nodate', 'No date', 'lack'], ['noplace', 'No place', 'lack'], ['nomem', 'Not in a memory yet', 'lack'], ['noalb', 'Not in any album', 'lack'],
      ['recent', 'Recently added', 'more'], ['mem', 'In a memory you made', 'more'], ['videos', 'Videos', 'more'],
    ];
    const DOC_VIEWS = [
      ['all', 'All'], ['people', 'People'], ['deleted', 'Recently deleted'],
      ['nodate', 'No date', 'lack'], ['nomem', 'Not in a memory yet', 'lack'], ['nofolder', 'Not in any folder', 'lack'],
      ['recent', 'Recently added', 'more'], ['mem', 'In a memory', 'more'],
    ];
    // The imports a picture came with: the one that brought it, and any later one that put it in an album.
    const canImport = () => !!window.LLLibImport && typeof window.LLLibImport.open === 'function';
    function importIds(it) {
      if (!it) return [];
      const out = new Set();
      if (typeof it.origin === 'string' && it.origin.startsWith('import:')) out.add(it.origin.slice(7));
      for (const o of [...it.albums.values()].flat()) if (/^(import:.+|[a-z0-9]{16})$/.test(o)) out.add(o.replace('import:', '')); // (an album has the import's bare id; yours say 'you')
      return [...out];
    }
    let imported = new Map(); // import id -> { created, sources }, as the import engine lists them
    async function readImports() {
      if (!window.LLLibImport || typeof window.LLLibImport.imports !== 'function') return;
      try {
        const list = await window.LLLibImport.imports();
        if (!Array.isArray(list)) return;
        imported = new Map(list.map((x) => [String(x.id), x]));
        if (W.open) render();
      } catch {} // the view keeps its plain name
    }
    const importsOf = (I) => {
      // (One that was taken back can still have a photo here: another import has it too. It is no import any more.)
      const out = [...I.imports].filter(([id]) => (imported.get(id) || {}).state !== 'removed').map(([id, n]) => {
        const im = imported.get(id) || {};
        const from = Array.isArray(im.sources) ? im.sources.filter((x) => typeof x === 'string' && x) : [];
        const day = im.created ? fmtD(String(im.created).slice(0, 10)) : '';
        return { id, n, at: String(im.created || ''), name: from.length ? `From ${from[0]}${from.length > 1 ? ` and ${from.length - 1} more` : ''}` : day ? `Import of ${day}` : W.docs ? 'Imported documents' : 'Imported photos' };
      });
      return out.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
    };
    function viewName(v = W.view) {
      if (v === 'deleted') return 'Recently deleted';
      if (v === 'ontl') return 'On your timeline';
      if (v.startsWith('src:')) return (index().srcs.get(v.slice(4)) || { name: 'Imported' }).name;
      if (v.startsWith('person:') || v.startsWith('with:')) return (personById(v.split(':')[1]) || { name: 'People' }).name;
      if (v === 'tagged') return `Tagged ${kindOf(folkOf(here()).on)[1]}`;
      if (v.startsWith('imp:')) return (importsOf(here()).find((x) => x.id === v.slice(4)) || { name: 'Import' }).name;
      if (v.startsWith('album:')) return (here().tree.by.get(v.slice(6)) || { name: W.docs ? 'Folder' : 'Album' }).name;
      if (W.docs) return (DOC_VIEWS.find(([k]) => k === v) || DOC_VIEWS[0])[1];
      // With days from Facebook, Instagram, X or Tumblr here, a photo in one of those counts as in a memory too.
      if (v === 'mem' && index().srcs.size) return 'In a memory';
      return (VIEWS.find(([k]) => k === v) || VIEWS[0])[1];
    }
    const modeOf = (v = W.view) => (v === 'recent' ? 'added' : v === 'places' ? 'place' : v === 'deleted' ? 'gone' : 'time');
    // The Duplicates view has its own list in place of the grid (dupes.js).
    const inDupes = () => !W.docs && W.view === 'dupes';
    function filtered() {
      const I = here();
      const v = W.view;
      if (inDupes() || v === 'people') return []; // (each has a page of its own)
      let list = v === 'deleted' ? I.dead : I.items;
      const inside = v.startsWith('album:') && I.tree.by.has(v.slice(6)) ? albumWithin(I.tree.by.get(v.slice(6))) : new Set();
      const test = {
        recent: (e) => e.added >= I.recentFrom, mem: (e) => e.evs.length > 0, nomem: (e) => !e.evs.length, noalb: (e) => !e.inAlbum, nofolder: (e) => !e.inAlbum,
        nodate: undated, noplace: (e) => !e.place, places: (e) => !!e.place, tagged: (e) => e.who.length > 0, videos: (e) => e.video, ontl: onTl,
      }[v] || (v.startsWith('src:') ? (e) => e.src === v.slice(4)
        : v.startsWith('person:') ? (e) => e.who.some((p) => p.id === v.slice(7))
        : v.startsWith('with:') ? (e) => memIds(e).has(v.slice(5))
        : v.startsWith('imp:') ? (e) => importIds(e.it).includes(v.slice(4))
        : v.startsWith('album:') ? (e) => !!e.it && [...e.it.albums.keys()].some((a) => inside.has(a)) : null);
      if (test) list = list.filter(test);
      const words = wordsOf(W.q);
      if (words.length) list = list.filter((e) => found(e, words));
      const mode = modeOf();
      if (mode === 'gone') return list;
      if (mode === 'added') return list.slice().sort((a, b) => (a.added < b.added ? 1 : a.added > b.added ? -1 : a.t - b.t || a.n - b.n));
      if (mode === 'place') {
        const names = new Map();
        for (const e of list) names.set(placeKey(e), (names.get(placeKey(e)) || 0) + 1);
        const at = new Map([...names].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k], i) => [k, i]));
        return list.slice().sort((a, b) => at.get(placeKey(a)) - at.get(placeKey(b)) || (W.newest ? b.t - a.t : a.t - b.t) || a.n - b.n);
      }
      return W.newest ? newestFirst(list) : list;
    }
    // Newest first; pictures with no date stay last either way.
    function newestFirst(list) {
      let end = list.length;
      while (end > 0 && list[end - 1].t === Infinity) end--;
      return list.slice(0, end).reverse().concat(list.slice(end));
    }
    // A place with a spot but no name yet goes by its nearest town, looked up once (Places view).
    const spots = new Map();
    const placeKey = (e) => e.city || e.place.name || spots.get(`${e.place.lat.toFixed(1)},${e.place.lon.toFixed(1)}`) || `${e.place.lat.toFixed(1)}, ${e.place.lon.toFixed(1)}`;
    async function nameSpots() {
      const todo = new Map();
      for (const e of index().items) if (e.place && !e.place.name && e.place.lat != null) {
        const k = `${e.place.lat.toFixed(1)},${e.place.lon.toFixed(1)}`;
        if (!spots.has(k)) todo.set(k, e.place);
      }
      if (!todo.size) return;
      for (const [k, p] of [...todo].slice(0, 400)) {
        const near = await nearestPlace(p.lat, p.lon);
        spots.set(k, cityOf(near) || near.name);
      }
      if (W.open && W.view === 'places') render();
    }

    // ─── opening and closing ───
    // side: 'doc' for Documents, '' for Photos; without one, the side a view or a document is on, else the last one
    // looked at. id: the document to open. q: what to look for, in everything on that side. photo: the one to open large
    // over what was found. fresh: open already, it starts anew: no words looked for, nothing picked, no details beside it.
    function openWin({ view, side, id = null, q = '', photo = null, fresh = false } = {}) {
      if (host.tour()) return; // the tour's card would cover it
      closePopover();
      hideTooltip();
      hideCtx();
      host.closeOthers();
      const docs = side === undefined && !view && !id ? W.docs : side === 'doc' || !!id;
      if (docs !== W.docs) (W.open ? setSide : swapSide)(docs);
      if (W.open && docs && !id) Docs.toList(); // (all of them: not the one that was being read over its list)
      if (view || id || q) W.view = view || 'all';
      if (fresh && W.open) {
        clearTimeout(qTimer);
        closeSide();
        W.nav = false;
        navState();
        Object.assign(W, { q: '', sel: new Set(), anchor: null, at: null, side: null, solo: null });
        $('[data-pw-q]', el).value = '';
        sideShows();
      }
      readImports();
      readCities();
      if (!W.open) {
        W.opener = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
        for (const x of [W, other]) Object.assign(x, { q: '', sel: new Set(), anchor: null, at: null, top: 0 });
        W.side = W.solo = null;
        W.nav = false;
        whoAll.tagged = whoAll.lent = WHO_MOST;
        W.els.clear();
        el.innerHTML = `<header class="pw-head">
            <button type="button" class="btn icon pw-navbtn" data-pw-nav aria-expanded="false">${ICON.menu}</button>
            <h2 id="pwTitle">Personal Media Library</h2>
            <div class="pw-sides" role="group" aria-label="What to look at"><button type="button" data-pw-side-of="" aria-pressed="true">Photos <small></small></button><button type="button" data-pw-side-of="doc" aria-pressed="false">Documents <small></small></button></div>
            <div class="song-box pw-find">${ICON.find}<input type="search" data-pw-q autocomplete="off" spellcheck="false"><kbd>/</kbd></div>
            <button type="button" class="btn" data-pw-import hidden>${ICON.imp}<span class="long"></span><span class="short">Import…</span></button>
            <button type="button" class="x" data-pw-close aria-label="Close Personal Media Library" title="Close (Esc)">×</button>
          </header>
          <div class="pw-strip" data-pw-strip></div>
          <div class="pw-faces" data-pw-faces role="group" aria-label="People" hidden></div>
          <div class="pw-note" data-pw-note role="status" hidden></div>
          <div class="pw-body">
            <nav class="pw-nav"><div data-pw-views></div><div data-pw-albums></div><div class="pw-foot"><button type="button" class="pw-view" data-pw-check title="Are all your photos’ and documents’ files there? It only looks.">${ICON.check}<span>Check library</span></button></div></nav>
            <div class="pw-main">
              <div class="pw-stick" data-pw-stick aria-hidden="true" hidden></div>
              <div class="pw-scroll" data-pw-list tabindex="0" role="listbox" aria-multiselectable="true"><div class="pw-canvas" data-pw-canvas></div></div>
              <div class="pw-empty" data-pw-empty hidden></div>
              <div class="pw-dup" data-pw-dup hidden></div>
              <div class="pw-people" data-pw-people hidden></div>
            </div>
            <aside class="pw-side" data-pw-side aria-labelledby="pwSideTitle" hidden></aside>
          </div>
          <p class="sr-only" data-pw-live aria-live="polite"></p>`;
        sizes.observe($('.pw-main', el));
        sideShows();
      }
      W.open = true;
      W.turn = (W.turn || 0) + 1;
      W.waiting = Store.mode === 'server' && !Lib.loaded && !!Lib.ready;
      el.hidden = false;
      host.cover(true);
      host.areas();
      if (!view) notEmpty();
      render({ top: true });
      if (q || (id && (W.q || $('[data-pw-q]', el).value))) setQ(q); // (words typed in here before may not find this one)
      if (id) Docs.open(id);
      if (photo) look(photo);
      const row = $('.pw-nav [aria-current="true"]', el);
      if (row) row.scrollIntoView({ block: 'nearest' });
      list().classList.add('keys'); // the keyboard starts on the first photo, and shows it (until the mouse is used)
      setTimeout(() => W.open && !W.one && (!id || list().offsetParent) && keysTo(), 0); // (a document over its list has the keyboard)
      if (W.waiting) Promise.resolve(Lib.ready).then(() => {
        W.waiting = false;
        if (!W.open) return;
        if (!view && !W.q) notEmpty();
        render();
      });
    }
    // The list left open last time has nothing in it any more: All instead.
    function notEmpty() {
      if (W.view !== 'all' && W.view !== 'people' && !inDupes() && (Lib.loaded || Store.mode !== 'server') && !filtered().length) W.view = 'all';
    }
    /*
     * The other side: what each looks at changes places. An answer still on its way for this side's picks leaves the
     * other's alone (W.turn), and a panel about them closes.
     */
    function swapSide(docs) {
      for (const k of Object.keys(other)) [W[k], other[k]] = [other[k], W[k]];
      W.docs = docs;
    }
    function setSide(docs) {
      if (docs === W.docs) return;
      clearTimeout(qTimer);
      if (W.side) closeSide();
      hideTip();
      W.q = $('[data-pw-q]', el).value.trim(); // (typed a moment ago)
      W.top = list().scrollTop;
      swapSide(docs);
      W.turn++;
      W.nav = false;
      navState();
      for (const node of W.els.values()) node.remove();
      W.els.clear();
      drawnIds.clear();
      W.blocks = [];
      sideShows();
      render({ top: true });
      list().scrollTop = W.top;
      draw();
    }
    // What the window says and shows for the side it is on.
    function sideShows() {
      const d = W.docs;
      el.dataset.side = d ? 'doc' : '';
      el.classList.toggle('docs', d);
      for (const b of $$('[data-pw-side-of]', el)) b.setAttribute('aria-pressed', String((b.dataset.pwSideOf === 'doc') === d));
      const q = $('[data-pw-q]', el);
      q.value = W.q;
      q.placeholder = W.view === 'people' ? 'Find a person' : d ? 'Search names, people, notes, dates' : 'Search people, places, dates';
      q.setAttribute('aria-label', W.view === 'people' ? 'Find a person by name' : d ? 'Search your documents: every word must fit a name, note, tag, folder, memory, person, month or year' : 'Search your library: every word must fit a memory, person, place, tag, album, caption, month or year');
      const imp = d ? 'Import documents' : 'Import photos and videos';
      $('.pw-head [data-pw-import]', el).setAttribute('aria-label', imp);
      $('.pw-head [data-pw-import] .long', el).textContent = imp;
      const views = d ? 'Views and folders' : 'Views and albums';
      Object.assign($('[data-pw-nav]', el), { ariaLabel: views, title: views });
      $('.pw-nav', el).setAttribute('aria-label', views);
      list().setAttribute('aria-label', d ? 'Documents' : 'Photos and videos');
      if (d) Docs.show();
      else Docs.hide();
    }
    function closeWin({ restoreFocus = true } = {}) {
      if (!W.open) return;
      const had = el.contains(document.activeElement) || document.activeElement === document.body;
      Docs.close();
      Dupes.close();
      clearTimeout(qTimer); // (words typed a moment ago aren't looked for in the next window)
      W.open = false;
      W.sel.clear();
      W.side = W.solo = null;
      W.els.clear();
      W.shown = [];
      W.blocks = [];
      sizes.disconnect();
      el.hidden = true;
      el.innerHTML = '';
      hideTip();
      host.cover(false);
      host.areas();
      host.uncovered();
      if (restoreFocus && had) {
        const from = host.backFrom(W.opener);
        const back = from && from.isConnected && !el.contains(from) && from.offsetParent !== null ? from : null;
        (back || host.lanes).focus({ preventScroll: true });
      }
      W.opener = null;
      if (restoreFocus) host.leadBack(); // (Duplicates, opened from What can I do?)
    }
    const list = () => $('[data-pw-list]', el);
    const live = (t) => ($('[data-pw-live]', el).textContent = t);

    // ─── drawing ───
    // Puts html in an element only when it differs from what was put there last; the keyboard stays on the
    // control it was on (by its data-k).
    function put(node, html) {
      if (node.pwHtml === html) return false;
      const a = document.activeElement;
      const k = a && a !== node && node.contains(a) ? a.dataset.k : null;
      node.pwHtml = html;
      node.innerHTML = html;
      if (k) {
        const b = node.querySelector(`[data-k="${CSS.escape(k)}"]`);
        if (b) b.focus({ preventScroll: true });
      }
      return true;
    }
    const usable = () => Lib.state === 'on' && Lib.loaded && Pics.on && !Store.blocked;
    function why() {
      if (usable()) return '';
      if (Store.mode === 'example') return 'In your own timeline you can also sort photos into albums and give them tags, dates and places.';
      if (Store.mode !== 'server') return 'Albums, tags, dates and places for photos need the AllMyLife app. Here you can look at the photos in your memories.';
      if (Store.blocked) return 'Saving is paused, so your photos can’t be changed just now.';
      if (Lib.says) return Lib.says;
      if (Lib.state === 'busy') return 'Your Personal Media Library is open in another AllMyLife window. You can look here; change it there.';
      if (Lib.state === 'newer') return 'A newer AllMyLife has used this library. You can look here; update AllMyLife to change it.';
      if (Lib.state === 'nocopy') return libWhy();
      if (Lib.state === 'on' && Lib.loaded) return 'Your photos couldn’t be moved into your Personal Media Library yet, so albums, tags, dates and places are off. AllMyLife tries again the next time it opens.';
      return 'Your Personal Media Library couldn’t be opened. These are the photos in your memories; albums, tags and dates come back when it opens.';
    }
    function render({ top = false } = {}) {
      if (!W.open) return;
      const I = here();
      if (W.view.startsWith('album:') && !album()) W.view = 'all';
      if (W.view.startsWith('src:') && !I.srcs.has(W.view.slice(4))) W.view = 'all';
      if (/^(person|with):/.test(W.view) && !personById(W.view.split(':')[1])) W.view = 'people'; // (deleted since)
      if (inDupes() && !Dupes.can()) W.view = 'all';
      // Picked pictures that are gone from here (Undo, deleted, restored) are picked no more.
      const dead = W.view === 'deleted';
      for (const id of [...W.sel]) {
        const e = I.byId.get(id);
        if (!e || !!(e.it && e.it.deleted_at) !== dead) W.sel.delete(id);
      }
      W.shown = filtered();
      W.where = null;
      if (W.at && !W.shown.some((e) => e.id === W.at)) W.at = null;
      for (const b of $$('[data-pw-side-of]', el)) $('small', b).textContent = known(I) ? fmtInt(sideIndex(b.dataset.pwSideOf === 'doc').n.all) : '';
      $('.pw-sides', el).hidden = Store.mode !== 'server'; // (documents need the library)
      $('.pw-find', el).hidden = !I.n.all && !I.n.deleted;
      const imp = $('[data-pw-import]', el);
      const bare = (Lib.loaded || Store.mode !== 'server') && !I.n.all && !I.n.deleted && !I.tree.roots.length; // nothing yet: only how to begin
      el.classList.toggle('bare', bare);
      if (bare && W.view !== 'all') W.view = 'all', W.shown = filtered(); // (the last ones were just deleted for good)
      imp.hidden = bare || !canImport();
      renderNav(I);
      const w = W.waiting || (!I.n.all && !Lib.loaded) ? '' : why(); // with nothing to show, the middle of the window says it
      const note = $('[data-pw-note]', el);
      note.hidden = !w;
      put(note, w ? `${ICON.warn}<span>${esc(w)}</span>${Store.mode === 'server' && Lib.state !== 'busy' && Lib.state !== 'newer' && !Lib.loaded ? '<button type="button" class="btn small" data-pw-retry>Try again</button>' : ''}` : '');
      if (W.view === 'places') nameSpots();
      Dupes.show(inDupes(), top);
      strip();
      faces(I);
      peoplePage(top);
      layout(top);
      if (W.docs) Docs.refresh();
      if (W.side) sideRefresh();
      bigRefresh();
    }
    const known = (I) => I.n.all > 0 || Store.mode !== 'server' || Lib.loaded; // the counts are real ones
    // More views, folded or not: remembered on this computer. Folded, the one that is open still shows.
    let moreViews = false;
    try {
      moreViews = localStorage.getItem('allmylife.moreViews') === '1';
    } catch {}
    function foldViews() {
      moreViews = !moreViews;
      try {
        localStorage.setItem('allmylife.moreViews', moreViews ? '1' : '0');
      } catch {}
      renderNav(here());
    }
    function renderNav(I) {
      const on = (v) => W.view === v || (v === 'people' && /^(person:|with:|tagged$)/.test(W.view));
      const row = (v, name, n, icon) => `<button type="button" class="pw-view" data-pw-view="${esc(v)}" data-k="v:${esc(v)}" aria-current="${on(v) ? 'true' : 'false'}"${v.startsWith('imp:') ? ` title="${esc(name)}"` : ''}>${icon}<span>${esc(name)}</span>${known(I) && n != null ? `<small>${fmtInt(n)}</small>` : ''}</button>`;
      const plat = (k) => window.LLPlatforms.platform(k === 'x' ? 'twitter' : k, new Date().toISOString()).icon;
      const icon = { places: 'place', nofolder: 'noalb', deleted: 'bin', all: W.docs ? 'doc' : 'all' };
      const count = (v) => (v === 'dupes' ? Dupes.count() : v === 'people' ? folkOf(I).n : I.n[v]);
      const part = (g) => (W.docs ? DOC_VIEWS : VIEWS).filter(([v, , k = '']) => k === g && (v !== 'dupes' || Dupes.can()) && (I.n.all || v === 'all' || v === 'deleted')).map(([v]) => ({ v, n: count(v), html: row(v, viewName(v), count(v), ICON[icon[v] || v]) }));
      const more = [
        { v: 'ontl', n: 0, html: row('ontl', viewName('ontl'), I.n.ontl, ICON.mem) }, // (only while it is open: Your life in numbers leads here)
        ...part('more'),
        ...importsOf(I).map((x) => ({ v: `imp:${x.id}`, n: x.n, html: `<div class="pw-alb pw-imp" data-imp="${esc(x.id)}">${row(`imp:${x.id}`, x.name, x.n, ICON.imp)}${importActs(x.id).length ? `<button type="button" class="pw-albmore" data-imp-more data-k="m:imp:${esc(x.id)}" aria-haspopup="menu" aria-label="More for ${esc(x.name)}" title="More">${ICON.more}</button>` : ''}</div>` })),
        ...['facebook', 'instagram', 'x', 'tumblr'].filter((k) => !W.docs && I.srcs.has(k)).map((k) => ({ v: `src:${k}`, n: I.srcs.get(k).n, html: row(`src:${k}`, I.srcs.get(k).name, I.srcs.get(k).n, plat(k)) })),
      ].filter((x) => x.n || on(x.v));
      const lack = part('lack');
      const say = (list) => list.map((x) => x.html).join('');
      put($('[data-pw-views]', el), say(part(''))
        + (lack.length ? `<h3 class="pw-navhead">Missing something</h3>${say(lack)}` : '')
        + (more.length ? `<button type="button" class="pw-view pw-morev" data-pw-moreviews data-k="moreviews" aria-expanded="${moreViews}">${ICON.chev}<span>More views</span></button>${say(more.filter((x) => moreViews || on(x.v)))}` : ''));
      const can = usable();
      const G = W.docs ? FOLDER : ALBUM;
      const heading = W.docs ? 'Folders' : 'Albums';
      const rows = [];
      const walk = (x) => {
        const open = W.open2.has(x.id);
        const on = W.view === `album:${x.id}`;
        rows.push(`<div class="pw-alb" role="treeitem" data-alb="${esc(x.id)}" aria-level="${x.depth + 1}" aria-selected="${on}"${x.kids.length ? ` aria-expanded="${open}"` : ''} style="--d:${x.depth}"${can ? ' draggable="true"' : ''}>
          ${x.kids.length ? `<button type="button" class="pw-chev" data-alb-open data-k="o:${esc(x.id)}" tabindex="-1" aria-label="${open ? 'Fold' : 'Unfold'} ${esc(x.name)}">${ICON.chev}</button>` : '<i class="pw-chev"></i>'}
          <button type="button" class="pw-view" data-pw-view="album:${esc(x.id)}" data-k="v:album:${esc(x.id)}" aria-current="${on ? 'true' : 'false'}" title="${esc(x.name)}">${ICON.folder}<span dir="auto">${esc(x.name)}</span><small>${fmtInt(x.n)}</small></button>
          ${can ? `<button type="button" class="pw-albmore" data-alb-more data-k="m:${esc(x.id)}" aria-haspopup="menu" aria-label="More for ${esc(x.name)}" title="More">${ICON.more}</button>` : ''}</div>`);
        if (open) x.kids.forEach(walk);
      };
      I.tree.roots.forEach(walk);
      put($('[data-pw-albums]', el), Lib.loaded ? `<div class="pw-albhead" data-alb-top><h3>${heading}</h3>${can ? `<button type="button" class="btn icon ghost" data-alb-new data-k="albnew" aria-label="New ${G.name}" title="New ${G.name}">${ICON.plus}</button>` : ''}</div>
        ${rows.length ? `<div role="tree" aria-label="${heading}">${rows.join('')}</div>` : `<p class="pw-hint">No ${G.names} yet.${can ? ` Pick some ${G.things} and choose Add to ${G.name}, or make one with +.` : ''}</p>`}` : '');
    }
    // What can be done with an import from its row, as with an album. The import drawer does both (importdrawer.js).
    function importActs(id) {
      const D = window.LLImportDrawer;
      if (!D || !D.ready || !D.ready()) return [];
      return [
        ...(D.details ? [{ label: 'Import details', fn: () => D.details(id) }] : []),
        ...(D.askRemove && usable() ? [{ sep: true }, { label: 'Remove this import…', danger: true, fn: () => D.askRemove(id) }] : []),
      ];
    }
    const importMenu = (row, at) => importActs(row.dataset.imp).length && openCtx(importActs(row.dataset.imp), at);
    // The line over the grid: what is shown, or (while photos are selected) what to do with them. One line
    // of one height either way, so nothing under the pointer moves when the first photo is ticked.
    function strip() {
      const node = $('[data-pw-strip]', el);
      if (inDupes()) return Dupes.strip(node);
      if (W.sel.size) return bar(node);
      node.className = 'pw-strip';
      node.removeAttribute('role');
      const a = album();
      const path = a ? albumPath(a) : [...(/^(person:|with:|tagged$)/.test(W.view) ? ['People'] : []), W.docs && W.view === 'all' ? 'All documents' : viewName()];
      const n = W.shown.length;
      const mode = modeOf();
      const extra = W.view === 'recent' ? 'in the last 30 days' : a && a.kids.length ? `with the ${W.docs ? 'folders' : 'albums'} inside it` : '';
      const held = W.view === 'deleted' ? here().dead.reduce((s, e) => s + (e.it.bytes || 0), 0) : 0;
      put(node, `<h3 class="pw-where" dir="auto">${path.slice(0, -1).map((p) => `<span>${esc(p)} <i aria-hidden="true">›</i> </span>`).join('')}<b>${esc(path[path.length - 1])}</b></h3>
        <p class="pw-count" aria-live="polite">${W.view === 'people' ? esc(folkCount()) : n && (W.q || W.view !== 'all') ? `${esc(what(W.shown))}${W.q ? ' found' : ''}${extra ? ` ${extra}` : ''}${held ? `, ${size(held)}` : ''}` : ''}</p>
        ${W.view === 'deleted' && here().n.deleted ? `<button type="button" class="btn pw-purge" data-pw-empty-bin data-k="emptybin" title="Empty Recently deleted" aria-label="Empty Recently deleted"${usable() ? '' : ' disabled'}>${ICON.bin}<span>Empty Recently deleted</span></button>` : ''}<span class="sp"></span>
        ${n && mode === 'gone' ? `<button type="button" class="btn" data-pw-restore data-k="restore" title="${W.q ? 'Restore the ones found' : 'Restore everything here'}"${usable() ? '' : ' disabled'}>${ICON.back}<b>${W.q ? 'Restore these' : 'Restore all'}</b></button>` : ''}
        ${jumps().length > 2 && (!W.docs || n > 30) ? `<button type="button" class="btn ghost" data-pw-jump data-k="jump" aria-haspopup="dialog" title="${mode === 'place' ? 'Go to a place in this list' : 'Go to a year in this list'}" aria-label="${mode === 'place' ? 'Go to place' : 'Go to year'}">${mode === 'place' ? ICON.place : ICON.date}<span>${mode === 'place' ? 'Go to place' : 'Go to year'}</span></button>` : ''}
        ${n ? '<button type="button" class="btn ghost" data-pw-all data-k="all" title="Select everything here (Ctrl+A)">Select all</button>' : ''}
        ${n && mode !== 'gone' && mode !== 'added' ? `<button type="button" class="btn ghost" data-pw-order data-k="order" title="${W.newest ? 'Show the oldest first' : 'Show the newest first'}" aria-label="${W.newest ? 'Newest first' : 'Oldest first'}">${ICON.order}<span>${W.newest ? 'Newest first' : 'Oldest first'}</span></button>` : ''}`);
    }
    /*
     * People. Two things that are never mixed up: who is tagged on a photo (you said they are in it), and whose
     * memories a photo is in (they may not be in the picture). The page (peoplePage) lists both, each person once in
     * each; `person:<id>` shows the photos someone is tagged on, `with:<id>` those of their memories without a tag.
     */
    // → { tagged, lent: [{ p, n, e: the photo that stands for them }], n: how many people in all }, worked out once per index.
    function folkOf(I) {
      if (I.people) return I.people;
      const by = new Map(S.data.people.map((p) => [p.id, p]));
      const lent = new Map();
      let [n, v] = [0, 0]; // with someone's tag, and how many of those are videos
      const first = new Map(); // someone's first photo with a tag
      const clips = new Map(); // how many of theirs are videos
      for (const e of I.items) {
        if (e.who.length) n++, (v += e.video ? 1 : 0);
        for (const p of e.who) {
          if (!first.has(p.id)) first.set(p.id, e);
          if (e.video) clips.set(p.id, (clips.get(p.id) || 0) + 1);
        }
        for (const id of memIds(e)) {
          const x = lent.get(id);
          if (x) x.n++, (x.v += e.video ? 1 : 0);
          else if (by.has(id)) lent.set(id, { p: by.get(id), n: 1, v: e.video ? 1 : 0, e });
        }
      }
      const most = (list) => list.sort((a, b) => b.n - a.n || a.p.name.localeCompare(b.p.name));
      const tagged = most([...I.folk.values()].map(({ p, n }) => ({ p, n, v: clips.get(p.id) || 0, e: first.get(p.id) })));
      return (I.people = { tagged, lent: most([...lent.values()]), n: new Set([...I.folk.keys(), ...lent.keys()]).size, on: { n, v } });
    }
    const theirs = (x) => (W.docs ? many(x.n, 'document', 'documents') : [x.n > x.v ? many(x.n - x.v, 'photo', 'photos') : '', x.v ? many(x.v, 'video', 'videos') : ''].filter(Boolean).join(', '));
    // The people the page shows: all, or those whose name fits what is typed.
    function folkShown() {
      const F = folkOf(here());
      const fit = (l) => (W.q ? ranked(l, W.q, (x) => x.p.name) : l);
      return { tagged: fit(F.tagged), lent: fit(F.lent) };
    }
    // How many people: the ones with a tag, and the ones only the memories say.
    const folkCount = () => {
      const F = folkShown();
      const n = new Set([...F.tagged, ...F.lent].map((x) => x.p.id)).size;
      if (W.q) return n ? `${many(n, 'person', 'people')} found` : '';
      const [a, b] = [F.tagged.length, F.lent.length];
      return a ? `${many(a, 'person', 'people')} tagged${b ? `, ${fmtInt(b)} from your memories` : ''}` : b ? `${many(b, 'person', 'people')} from your memories` : '';
    };
    // What some of them are, in words: one of them, more of them, and what someone is seen in. v: how many of the n are videos.
    const kindOf = ({ n, v }) => (W.docs ? ['document', 'documents', 'document'] : !v ? ['photo', 'photos', 'picture'] : v >= n ? ['video', 'videos', 'video'] : ['photo or video', 'photos and videos', 'picture']);
    const WHO_MOST = 120; // people shown in each part at first
    const WHO_STEP = 360; // …and then so many more at a time
    const whoAll = { tagged: WHO_MOST, lent: WHO_MOST };
    function peoplePage(top) {
      const node = $('[data-pw-people]', el);
      const on = W.view === 'people' && here().n.all > 0;
      el.classList.toggle('folk', on);
      node.hidden = !on;
      if ($('[data-pw-q]', el).placeholder.startsWith('Find') !== (W.view === 'people')) sideShows();
      if (!on) return (whoAll.tagged = whoAll.lent = WHO_MOST), put(node, '');
      const I = here();
      const F = folkShown();
      const sum = (l) => l.reduce((m, x) => ({ n: m.n + x.n, v: m.v + (x.v || 0) }), { n: 0, v: 0 });
      const videosOnly = !W.docs && I.items.every((e) => e.video);
      const [thing, things] = kindOf({ n: 1, v: videosOnly ? 1 : 0 }); // what this side has
      const [tag1, tags] = I.n.people ? kindOf(folkOf(I).on) : [thing, things];
      const [, lents, seen] = F.lent.length ? kindOf(sum(F.lent)) : [thing, things, ''];
      const card = (x, attr) => {
        const pic = W.docs || !x.e ? '' : thumbOf(x.e);
        return `<button type="button" class="pw-who" ${attr}="${esc(x.p.id)}" data-k="${attr}:${esc(x.p.id)}" title="${esc(x.p.name)}">${W.docs ? '' : `<i class="pw-whopic">${pic ? `<img src="${esc(pic)}" alt="" loading="lazy" draggable="false">` : ''}</i>`}<span class="pw-whoname">${personAvatar(x.p, 'pw-av')}<span><b dir="auto">${esc(x.p.name)}</b><small>${theirs(x)}</small></span></span></button>`;
      };
      const part = (k, attr) => {
        const l = F[k];
        const all = l.length <= whoAll[k] + 12;
        return `<div class="pw-whos">${(all ? l : l.slice(0, whoAll[k])).map((x) => card(x, attr)).join('')}</div>${all ? '' : `<button type="button" class="btn" data-pw-whoall="${k}" data-k="whoall:${k}">Show ${l.length - whoAll[k] <= WHO_STEP + 12 ? `all ${fmtInt(l.length)} people` : `${fmtInt(WHO_STEP)} more of ${fmtInt(l.length)} people`}</button>`}`;
      };
      const none = !F.tagged.length && !F.lent.length;
      put(node, W.q && none ? `<div class="pw-whonone"><h3>Nobody here is called “${esc(W.q)}”</h3><button type="button" class="btn primary" data-pw-view="all">Search all your ${things}</button></div>`
        : `${W.q && !F.tagged.length ? '' : `<section><div class="pw-whohead"><h3>Tagged in ${tags}</h3>${I.n.people && !W.q ? `<button type="button" class="link-btn" data-pw-view="tagged" data-k="v:tagged">See ${I.n.people === 1 ? `the ${tag1}` : `all ${fmtInt(I.n.people)} ${tags}`}</button>` : ''}</div>
          ${F.tagged.length ? part('tagged', 'data-pw-face') : `<p>Nobody yet. Select a ${thing}, then choose Details and People and tags.</p>`}</section>`}
        ${W.q && !F.lent.length ? '' : `<section><div class="pw-whohead"><h3>From your memories</h3></div>
          <p>${F.lent.length ? `These ${lents} belong to a memory with this person. They may not be in the ${seen}.` : F.tagged.length ? `The people of your memories show here when one of their ${things} has no tag for them.` : `People you add to a memory show here, with the ${things} of that memory.`}</p>
          ${F.lent.length ? part('lent', 'data-pw-with') : ''}</section>`}`);
      if (top) node.scrollTop = 0;
    }
    // Over the photos of one person: the others, to go on to, and what these photos are. One line, and a way to find
    // someone when not everyone fits.
    const FACES = 40; // drawn at most
    const lentView = () => W.view.startsWith('with:');
    const facesOf = (I) => (lentView() ? folkOf(I).lent : folkOf(I).tagged);
    function faces(I = here()) {
      const node = $('[data-pw-faces]', el);
      const one = /^(person|with):/.test(W.view) ? W.view.split(':')[1] : '';
      const all = one || W.view === 'tagged' ? facesOf(I) : [];
      node.hidden = !all.length;
      if (!all.length) return put(node, '');
      const attr = lentView() ? 'data-pw-with' : 'data-pw-face';
      const p1 = personById(one);
      const [other, to] = !p1 ? [null] : lentView() ? [folkOf(I).tagged.find((x) => x.p === p1), 'person'] : [folkOf(I).lent.find((x) => x.p === p1), 'with'];
      const also = other ? `<button type="button" class="link-btn" data-pw-view="${to}:${esc(one)}" data-k="also">${to === 'person' ? `Tagged on ${theirs(other)}` : `${theirs(other)} from your memories`}</button>` : '';
      const [, things, seen] = kindOf(all.find((x) => x.p === p1) || { n: 1, v: 0 });
      const hint = lentView() ? `These ${things} belong to a memory with <bdi>${esc(p1 ? p1.name : '')}</bdi>, who may not be in the ${seen}.` : also ? 'Also:' : '';
      put(node, `<div class="pw-faceline"><div class="pw-facerow">${all.slice(0, FACES).map(({ p, n }) => `<button type="button" class="chip" ${attr}="${esc(p.id)}" data-k="face:${esc(p.id)}" aria-pressed="${p.id === one}" title="${esc(p.name)}">${personAvatar(p, 'pw-av')}<span dir="auto">${esc(p.name)}</span><small>${fmtInt(n)}</small></button>`).join('')}</div><button type="button" class="btn ghost" data-pw-findface data-k="findface" aria-haspopup="dialog">All ${fmtInt(all.length)} people</button></div>${hint ? `<p class="pw-facehint">${hint}${also ? ` ${also}` : ''}</p>` : ''}`);
      fitFaces();
    }
    // The one that shows is always in sight: moved to the front when it wouldn't fit where it is.
    function fitFaces() {
      const node = $('[data-pw-faces]', el);
      if (!node || node.hidden) return;
      const row = $('.pw-facerow', node);
      const on = $('[aria-pressed="true"]', row);
      const btns = $$('button', row);
      const find = $('[data-pw-findface]', node);
      find.hidden = facesOf(here()).length <= btns.length;
      const past = () => btns.some((b) => b.offsetTop > row.offsetTop + 4 + (btns[0].offsetTop - row.offsetTop));
      if (past()) find.hidden = false;
      if (on && on.offsetTop > btns[0].offsetTop) row.prepend(on);
      for (const b of $$('button', row)) b.tabIndex = b.offsetTop > row.firstChild.offsetTop ? -1 : 0;
    }
    function findFace() {
      const all = facesOf(here());
      const way = lentView() ? 'with' : 'person';
      pickFrom({
        title: 'Find a person', find: 'Find someone', label: 'People', step: 60,
        hits: (s) => ranked(all, s, (x) => x.p.name),
        row: ({ p, n }) => `<button type="button" role="option" class="pw-pick-row" data-who="${esc(p.id)}">${personAvatar(p, 'pw-av')}<span dir="auto">${esc(p.name)}</span><small>${fmtInt(n)}</small></button>`,
        none: (s) => (s ? `Nobody called “${esc(s)}” is ${way === 'with' ? 'in these memories' : 'tagged here'}.` : ''),
        of: ({ who }) => personById(who), pick: (p) => setView(`${way}:${p.id}`),
      });
    }
    // The years, or the places, of what is shown: { label, n, i: its first photo }, in the order they come.
    function jumps() {
      const mode = modeOf();
      if (mode !== 'time' && mode !== 'place') return [];
      if (W.jumps && W.jumps.of === W.shown) return W.jumps;
      const out = [];
      W.shown.forEach((e, i) => {
        const label = mode === 'place' ? placeKey(e) : e.t === Infinity ? 'No date yet' : String(new Date(e.t).getUTCFullYear());
        const x = out[out.length - 1];
        if (x && x.label === label) x.n++;
        else out.push({ label, n: 1, i });
      });
      out.of = W.shown;
      return (W.jumps = out);
    }
    function jump() {
      const all = jumps();
      const place = modeOf() === 'place';
      pickYear(all, ({ i: from }) => {
        const at = all.of[from];
        const i = placeIn().get(at.id);
        if (i == null) return;
        const head = W.blocks.find((x) => x.k === (place ? 'month' : 'year') && x.from <= i && x.to > i);
        if (head) list().scrollTop = head.y;
        W.at = at.id;
        if (W.docs) Docs.follow(at.id);
        list().classList.add('keys');
        draw();
        list().focus({ preventScroll: true });
      }, place);
    }
    // A dialog with a find box over a list. of(data): what the chosen row stands for, by its data attributes; once the
    // dialog has closed pick() gets it. Nothing (it is gone meanwhile): the dialog stays.
    function pickFrom({ title, find, label, step, hits, row, none, note = '', of, pick }) {
      openModal(`<div class="pw-pick"><div class="snap-head"><h2>${esc(title)}</h2><span class="sp"></span><button type="button" class="x" data-close aria-label="Close">×</button></div>
        <div class="song-box lib-find">${ICON.find}<input type="search" data-q placeholder="${find}" aria-label="${find}" autocomplete="off" spellcheck="false"></div>
        <div class="pw-pick-list" role="listbox" aria-label="${label}" data-rows></div>${note ? `<p class="pw-pick-note">${esc(note)}</p>` : ''}</div>`);
      const rows = $('[data-rows]', modalCard);
      pager($('[data-q]', modalCard), rows, step, hits, row, none);
      rows.addEventListener('click', (e) => {
        const b = e.target.closest('.pw-pick-row:not(.more)');
        const got = b && of(b.dataset);
        if (!got) return;
        closeModal(true);
        pick(got);
      });
    }
    // Go to year (or place), here and in the Entertainment Library. all: [{ label, n (how many), … }]; pick() gets one of them.
    function pickYear(all, pick, place = false) {
      pickFrom({
        title: place ? 'Go to place' : 'Go to year', find: place ? 'Find a place' : 'Type a year', label: place ? 'Places' : 'Years', step: 200,
        hits: (s) => ranked(all, s, (x) => x.label),
        row: (x) => `<button type="button" role="option" class="pw-pick-row" data-at="${all.indexOf(x)}"><span dir="auto">${esc(x.label)}</span><small>${fmtInt(x.n)}</small></button>`,
        none: (s) => (s ? `Nothing here is from “${esc(s)}”.` : ''),
        of: ({ at }) => all[+at], pick,
      });
    }
    // A memory found by name: by its title first, then its place, tags and notes. can(ev): which ones are offered.
    function pickMemory({ title, can, none, note, pick }) {
      const evs = S.data.events.filter(can).map((e) => [e, e.start ? extent(e).a : -Infinity]).sort((a, b) => b[1] - a[1]).map(([e]) => e);
      const text = (e) => `${e.place ? e.place.name || '' : ''} ${evTags(e).join(' ')} ${e.notes || ''}`.toLowerCase();
      pickFrom({
        title, note, find: 'Find a memory', label: 'Memories', step: 60,
        hits: (s) => {
          const byTitle = ranked(evs, s, evTitle);
          const got = new Set(byTitle);
          return byTitle.concat(evs.filter((e) => !got.has(e) && text(e).includes(s.toLowerCase())));
        },
        row: (e) => `<button type="button" role="option" class="pw-pick-row" data-ev="${esc(e.id)}" title="${esc(evTitle(e))}"><i style="background:${evColor(e)}"></i><span dir="auto">${esc(evTitle(e))}</span><small>${esc(whenWith(e))}</small></button>`,
        none: (s) => (s ? `No memory matches “${esc(s)}”.` : none),
        of: ({ ev }) => {
          const now = eventById(ev);
          return now && can(now) ? now : null;
        },
        pick,
      });
    }
    // The ones that fit what was typed, best first: exactly that, beginning with it, a word that does, anywhere in it.
    const same = (a, b) => a.trim().normalize('NFC').toLowerCase() === b.trim().normalize('NFC').toLowerCase();
    // 0: exactly that (José is not Jose), then as near as it comes. s: what was typed, w: norm of it.
    function fitOf(text, w, s) {
      const t = norm(text).trim();
      return !w ? 9 : same(text, s) ? 0 : t === w ? 0.5 : t.startsWith(w) ? 1 : t.includes(` ${w}`) ? 2 : t.includes(w) ? 3 : 9;
    }
    function ranked(all, s, text) {
      const w = norm(s).trim();
      if (!w) return all.slice();
      return all.map((x) => [fitOf(text(x), w, s), x]).filter(([k]) => k < 9).sort((a, b) => a[0] - b[0]).map(([, x]) => x);
    }
    // A long list in a dialog: so many rows, then "Show more". find(typed) → what to show, row(x, i, typed) → its html,
    // none(typed): the words when there's nothing, last(typed): a row after them.
    function pager(q, rows, step, find, row, none, last = () => '') {
      let most = step;
      const draw2 = () => {
        const s = q.value.trim();
        const hits = find(s);
        const html = hits.slice(0, most).map((x, i) => row(x, i, s)).join('') + last(s);
        rows.innerHTML = (html || `<p class="lib-none">${none(s)}</p>`)
          + (hits.length > most ? `<button type="button" class="pw-pick-row more" data-more><span>Show more</span><small>${fmtInt(most)} of ${fmtInt(hits.length)} shown</small></button>` : '');
      };
      draw2();
      q.addEventListener('input', () => ((most = step), draw2()));
      rows.addEventListener('click', (e) => {
        if (!e.target.closest('[data-more]')) return;
        const at = most;
        most += step;
        draw2();
        const b = $$('.pw-pick-row', rows)[at];
        if (b) b.focus();
      });
      listKeys(q, rows, '.pw-pick-row');
      setTimeout(() => q.focus(), 0);
    }
    /*
     * What the selected pictures can do: the one list that the bar, its menus, the right-click menu and the viewer read,
     * so a thing has one name and one place. `in`: the button of the bar it is behind (albums, details, more); without
     * it, it is a button itself.
     */
    function actions(sel) {
      const can = usable();
      if (W.view === 'deleted') return [{ k: 'restore', label: W.docs || !sel.some((e) => fateOf(e) === 'both') ? 'Restore' : sel.length === 1 ? 'Restore both' : 'Restore with posts', icon: 'back', on: can, keep: true }, { k: 'purge', label: 'Delete for good', icon: 'bin', on: can, keep: true }];
      const a = album();
      if (W.docs) return Docs.actions(sel, can, a);
      const placed = sel.filter((e) => onDay(e)).length;
      const could = sel.filter((e) => canPlace(e) || onDay(e)).length;
      const off = could > 0 && !!S.data.settings.photosLayer && placed >= could;
      return [
        { k: 'newmem', label: 'Make a memory', icon: 'memory', on: true, tip: 'A new memory with these in it' },
        { k: 'addmem', label: 'Add to a memory…', icon: 'mem', on: true, tip: 'They stay in the memories they’re in' },
        { k: 'addalb', label: 'Add to album…', on: can, in: 'albums' },
        { k: 'movealb', label: 'Move to album…', on: can, in: 'albums' },
        { k: 'newalb', label: 'New album…', on: can, in: 'albums' },
        ...(a ? [{ k: 'outalb', label: `Remove from “${shortName(a.name)}”`, on: can, in: 'albums' }] : []),
        ...DETAILS(can),
        { k: off ? 'offline' : 'online', label: off ? 'Take off the timeline' : 'Place on timeline', on: can && could > 0, why: could ? '' : whyNot(sel), in: 'more' },
        { k: 'cover', label: 'Use as cover', on: sel.length === 1 && !sel[0].video && !!(sel[0].ev || sel[0].day), in: 'more' },
        { k: 'copies', label: Store.mode === 'server' ? 'Save copies…' : 'Save copies', on: true, in: 'more' },
        { k: 'todocs', label: 'Move to Documents', on: can && sel.some((e) => e.it && !e.video), in: 'more' },
        { k: 'outmem', label: 'Take out of their memories…', on: sel.some((e) => e.evs.length), in: 'more' },
        { k: 'delete', label: 'Delete…', on: can, in: 'more', danger: true, last: true },
      ];
    }
    const DETAILS = (can) => [
      { k: 'tags', label: 'People and tags', on: can, in: 'details' },
      { k: 'date', label: 'Set date', on: can, in: 'details' },
      { k: 'place', label: 'Set place', on: can, in: 'details' },
    ];
    // Why none of these can go on the timeline by themselves, in the few words the button has room for.
    function whyNot(sel) {
      const free = sel.filter((e) => e.it && !e.src && !e.evs.length);
      if (free.length) return free.every((e) => e.part) ? 'needs an exact day' : 'needs a date first';
      return sel.length === 1 ? 'it’s in a memory' : 'they’re in memories';
    }
    const menuLabel = (a) => (a.why && !a.on ? `${a.label} (${a.why})` : a.label);
    const GROUPS = () => [['albums', W.docs ? 'Folders' : 'Albums', 'folder'], ['details', 'Details', 'pen'], ['more', 'More', 'more']];
    function bar(node) {
      const sel = picked();
      const acts = actions(sel);
      const here = sel.length - W.shown.reduce((n, e) => n + (W.sel.has(e.id) ? 1 : 0), 0);
      const panel = W.solo ? null : W.side; // (one about the open document isn't the picks')
      const things = wordsFor(sel).things;
      node.className = 'pw-strip pw-bar';
      node.setAttribute('role', 'toolbar');
      node.setAttribute('aria-label', `Selected ${things}`);
      put(node, `<button type="button" class="pw-n" data-act="clear" data-k="n" title="Clear the selection (Esc)" aria-label="${fmtInt(sel.length)} selected. Clear the selection"><i${!W.shown.length || sel.length - here < W.shown.length ? ' class="some"' : ''}>${ICON.tick}</i><b>${fmtInt(sel.length)} selected</b><span class="pw-how">${W.how || ''}</span></button>${here > 0 ? `<small class="pw-off">${fmtInt(here)} not shown here</small>` : ''}
        <span class="pw-acts">${acts.filter((a) => !a.in).map((a) => `<button type="button" data-act="${a.k}" data-k="a:${a.k}"${a.keep ? ' data-keep' : ''}${a.on ? '' : ' disabled'}${a.tip ? ` title="${esc(a.tip)}"` : ''}>${ICON[a.icon]}<span>${esc(a.label)}</span></button>`).join('')}
        ${GROUPS().filter(([g]) => acts.some((a) => a.in === g)).map(([g, name, icon]) => {
          const on = !!panel && acts.some((a) => a.in === g && a.k === panel);
          return `<button type="button" data-act="${g}" data-k="a:${g}" class="${on ? 'on' : ''}"${g === 'more' ? ' data-keep' : ''}${g === 'more' || acts.some((a) => a.in === g && a.on) ? '' : ' disabled'} aria-haspopup="menu" aria-expanded="false" aria-label="${name} for the selected ${things}">${ICON[icon]}<span>${name}</span>${g === 'more' ? '' : ICON.down}</button>`;
        }).join('')}</span>
        <button type="button" class="pw-clear" data-act="clear" data-k="clear">${ICON.clear}<span>Clear</span></button>`);
      node.classList.toggle('busy', W.busy > 0);
      fitBar(node);
    }
    // Buttons that don't fit go into "More", the last ones first.
    function fitBar(node) {
      const box = $('.pw-acts', node);
      if (!box) return;
      const btns = $$('button', box);
      btns.forEach((b) => (b.hidden = false));
      W.hidden = [];
      const loose = btns.filter((b) => !b.hasAttribute('data-keep')).reverse();
      for (const b of loose) {
        if (box.scrollWidth <= box.clientWidth + 1) break;
        b.hidden = true;
        W.hidden.unshift(b.dataset.act);
      }
    }
    // The rows of a menu, with a line between one group and the next, and before what deletes.
    function menuRows(sel, acts, how = act) {
      const rows = [];
      let was = null;
      for (const a of acts) {
        const g = a.last ? 'last' : a.in || '';
        if (was !== null && g !== was) rows.push({ sep: true });
        was = g;
        const cover = a.k === 'cover' && sel.length;
        rows.push({ id: a.k, label: cover && a.on ? `Use as the cover of “${shortName(titleFor(coverHost(sel[0])))}”` : cover ? 'Use as cover (pick one photo in a memory)' : menuLabel(a), disabled: !a.on, danger: a.danger, fn: () => how(a.k) });
      }
      return rows;
    }
    // What is behind a button of the bar: albums, details, or more (with what the bar has no room for).
    function groupMenu(g, btn) {
      const sel = picked();
      const acts = actions(sel).filter((a) => a.in === g || (g === 'more' && W.hidden.includes(a.in || a.k)));
      const r = btn.getBoundingClientRect();
      openCtx(menuRows(sel, acts), { x: r.left, y: r.bottom + 6, btn });
    }

    // ─── the grid ───
    // layout() cuts the shown pictures into blocks (a year, a month, a row of pictures at their real
    // shapes); draw() keeps only the blocks near the screen on the page.
    const GAP = 8;
    const shape = (e) => (e.w > 0 && e.h > 0 ? clamp(e.w / e.h, 0.45, 3) : e.video ? 16 / 9 : 4 / 3);
    const dayWords = (iso) => {
      const d = String(iso).slice(0, 10);
      const today = new Date().toISOString().slice(0, 10);
      return d === today ? 'today' : d === new Date(Date.now() - DAY).toISOString().slice(0, 10) ? 'yesterday' : fmtD(d);
    };
    function groupOf(e, mode) {
      if (mode === 'added') return `a${e.added.slice(0, 10)}`;
      if (mode === 'gone') return `g${e.it.deleted_at.slice(0, 10)}`;
      if (mode === 'place') return `p${placeKey(e)}`;
      if (e.t === Infinity) return 'none';
      const d = new Date(e.t);
      return d.getUTCFullYear() * 13 + (e.ym && e.ym.length === 4 ? 0 : d.getUTCMonth() + 1); // 0: only the year is known
    }
    // The year the ones from i on are in, with your age in it: { label, sub, to: where it ends }.
    function yearFrom(i) {
      const S2 = W.shown;
      if (S2[i].t === Infinity) return { label: 'No date yet', sub: '', to: S2.length };
      const yr = new Date(S2[i].t).getUTCFullYear();
      const end = W.newest ? Date.UTC(yr, 0, 1) : Date.UTC(yr + 1, 0, 1);
      let to = i + 1;
      while (to < S2.length && S2[to].t !== Infinity && (W.newest ? S2[to].t >= end : S2[to].t < end)) to++;
      const till = (e) => (e.ym ? ymEnd(e.ym) : e.t);
      const a1 = ageAt(Math.min(S2[i].t, S2[to - 1].t));
      const a2 = ageAt(Math.max(till(S2[i]), till(S2[to - 1])));
      return { label: String(yr), sub: a2 == null || a2 < 0 ? '' : a1 === a2 || a1 < 0 ? `age ${a2}` : `age ${a1}–${a2}`, to };
    }
    const dayHead = (e, mode) => (mode === 'added' ? `Added ${dayWords(e.added)}` : `Deleted ${dayWords(e.it.deleted_at)}`);
    function layout(toTop = false) {
      const sc = list();
      const canvas = $('[data-pw-canvas]', el);
      // Kept place: the first picture on screen, and how far down it sits.
      const keep = !toTop && W.blocks.length && sc.scrollTop > 0 ? topPicture() : null;
      W.width = canvas.clientWidth;
      W.blocks = W.docs ? Docs.blocks(modeOf()) : grid(modeOf(), W.width);
      const last = W.blocks[W.blocks.length - 1];
      W.height = last ? last.y + last.h + (W.docs ? 0 : 14) : 0;
      canvas.style.height = `${W.height}px`;
      empty();
      if (toTop) sc.scrollTop = 0;
      else if (keep) {
        const b = blockAt(keep.id);
        if (b) sc.scrollTop = b.y + b.h - keep.left;
      }
      draw();
    }
    function grid(mode, width) {
      const S2 = W.shown;
      const blocks = [];
      const H = width < 520 ? 130 : width < 900 ? 160 : 184;
      let y = 0;
      let year = null;
      for (let i = 0; i < S2.length; ) {
        const g = groupOf(S2[i], mode);
        let j = i + 1;
        while (j < S2.length && groupOf(S2[j], mode) === g) j++;
        if (mode === 'time') {
          const yr = g === 'none' ? 'none' : Math.floor(g / 13);
          if (yr !== year) {
            year = yr;
            const Y = yearFrom(i);
            blocks.push({ k: 'year', key: `y${yr}`, y, h: blocks.length ? 66 : 48, label: Y.label, sub: Y.sub, from: i, to: Y.to, first: !blocks.length });
            y += blocks[blocks.length - 1].h;
          }
        }
        const names = [];
        let more = 0;
        if (mode === 'time' || mode === 'place') {
          for (let k = i; k < j; k++) {
            const e = S2[k];
            const nm = mode === 'place' ? (e.city ? town(e.place.name) : '') : e.plat ? `From ${e.plat.name}` : e.ev ? e.ev.title : '';
            if (!nm || names.includes(nm)) continue;
            if (names.length < (mode === 'place' ? 4 : 2)) names.push(nm);
            else more++;
          }
        }
        const label = mode === 'added' || mode === 'gone' ? dayHead(S2[i], mode) : mode === 'place' ? placeKey(S2[i]) : g === 'none' ? '' : g % 13 ? MONTHS_LONG[(g % 13) - 1] : 'Month not known';
        const sub = mode === 'time' && g === 'none' ? what(S2.slice(i, j)) : mode !== 'time' ? `${fmtInt(j - i)}${names.length > 1 || (names.length && more) ? ` · ${names.join(', ')}${more ? ' and more' : ''}` : ''}` : names.join(more ? ', ' : ' and ') + (more ? ' and more' : '');
        blocks.push({ k: 'month', key: `m${g}`, y, h: 38, label, sub, from: i, to: j, big: mode !== 'time' });
        y += 38;
        // Rows: as many as fit at about H high, stretched to fill the width; the last one keeps its height.
        const room = width;
        for (let a = i; a < j; ) {
          let sum = 0;
          let b = a;
          while (b < j) {
            sum += shape(S2[b++]);
            if (sum * H + GAP * (b - a - 1) >= room) break;
          }
          const full = sum * H + GAP * (b - a - 1) >= room;
          let h = full ? (room - GAP * (b - a - 1)) / sum : H;
          h = Math.round(clamp(h, 60, H * 1.35));
          blocks.push({ k: 'row', key: `r${S2[a].id}`, y, h: h + GAP, ph: h, from: a, to: b, sum, full });
          y += h + GAP;
          a = b;
        }
        y += 14;
        i = j;
      }
      return blocks;
    }
    const placeIn = () => W.where || (W.where = new Map(W.shown.map((e, i) => [e.id, i])));
    // The row a picture is in (by its place in the list).
    function rowOf(i) {
      let lo = 0;
      let hi = W.blocks.length - 1;
      while (lo < hi) {
        const m = (lo + hi) >> 1;
        const b = W.blocks[m];
        if (b.to <= i || (b.k !== 'row' && b.from <= i)) lo = m + 1;
        else hi = m;
      }
      // Headings come before their first row: step on to the row that holds it.
      while (lo < W.blocks.length && !(W.blocks[lo].k === 'row' && W.blocks[lo].to > i)) lo++;
      while (lo > 0 && W.blocks[lo] && W.blocks[lo].from > i) lo--;
      return lo;
    }
    const blockAt = (id) => {
      const i = placeIn().get(id);
      return i == null ? null : W.blocks[rowOf(i)];
    };
    function firstFrom(top) {
      let lo = 0;
      let hi = W.blocks.length;
      while (lo < hi) {
        const m = (lo + hi) >> 1;
        if (W.blocks[m].y + W.blocks[m].h <= top) lo = m + 1;
        else hi = m;
      }
      return lo;
    }
    function topPicture() {
      const top = list().scrollTop;
      for (let i = firstFrom(top); i < W.blocks.length; i++) {
        const b = W.blocks[i];
        if (b.k === 'row') return drawnIds.get(b.key) ? { id: drawnIds.get(b.key), left: b.y + b.h - top } : null;
      }
      return null;
    }
    const drawnIds = new Map(); // row key -> its first picture (the list may have changed since)
    // The words on a photo's tile when there is no picture to put there.
    const noPicture = (e) => (!e.it || e.it.shows !== 0 ? 'No preview' : photoDamaged(fileOf(e), e.video) ? 'Can’t be opened' : `Can’t ${e.video ? 'play' : 'show'} here`);
    function tile(e, x, w, h) {
      // This computer can't show or play it (looked at when it was brought in): its own mark, in place of the play sign.
      const cant = !!e.it && e.it.shows === 0;
      const broken = cant && photoDamaged(fileOf(e), e.video);
      const src = cant && !e.video ? fileUrl(e.it.thumb) : thumbOf(e);
      const logo = e.plat ? `<span class="pw-src" title="From ${esc(e.plat.name)}">${e.plat.icon}</span>` : '';
      const len = e.video ? dur((e.it && e.it.secs) || (e.rec && e.rec.dur)) : '';
      const vid = cant
        ? `<span class="pw-vid cant" title="${broken ? 'This photo’s file is damaged' : `This computer can’t ${e.video ? 'play this video' : 'show this photo'}. Its file is safe.`}">${ICON.cant}${len || (/\.([a-z0-9]{1,5})$/i.exec(fileOf(e) || '') || ['', ''])[1].toUpperCase()}</span>`
        : e.video ? `<span class="pw-vid">${ICON.play}${len}</span>` : '';
      return `<div class="pw-tile" role="option" id="pw-${esc(e.id)}" data-pho="${esc(e.id)}" aria-selected="false" aria-label="${esc(nameOf(e))}${broken ? ', can’t be opened' : cant ? ', can’t be shown on this computer' : ''}${W.view === 'deleted' && fateOf(e) === 'both' ? ', and its post' : ''}" draggable="true" style="left:${x}px;width:${w}px;height:${h}px">${src ? `<img src="${esc(src)}" alt="" decoding="async" draggable="false">` : `<span class="pw-noimg">${noPicture(e)}</span>`}${logo}${postMark(e, w)}${vid}<span class="pw-tick" data-tick>${ICON.tick}</span></div>`;
    }
    // In Recently deleted: its post went with it, and comes back with it.
    const postMark = (e, w) => (W.view === 'deleted' && fateOf(e) === 'both' ? `<span class="pw-post" title="${andPost(e)}">${ICON.post}${w >= 170 ? 'and its post' : ''}</span>` : '');
    function blockHtml(b) {
      if (b.html != null) return b.html;
      if (b.k === 'row' && W.docs) return (b.html = Docs.row(W.shown[b.from]));
      if (b.k === 'year') return (b.html = `<h4 class="pw-year${b.first ? ' first' : ''}"><b>${esc(b.label)}</b>${b.sub ? `<span>· ${esc(b.sub)}</span>` : ''}</h4>`);
      if (b.k === 'month') {
        const nm = b.label === 'Month not known' ? `${new Date(W.shown[b.from].t).getUTCFullYear()} with no month` : b.label || 'No date yet';
        return (b.html = `<h5 class="pw-month${b.big ? ' big' : ''}"><button type="button" class="pw-gtick" data-group="${b.from}" role="checkbox" aria-checked="false" aria-label="Select everything in ${esc(nm)}" title="Select ${esc(nm)}">${ICON.tick}</button>${b.label ? `<b dir="auto">${esc(b.label)}</b>` : ''}${b.sub ? `<span dir="auto">${esc(b.sub)}</span>` : ''}</h5>`);
      }
      const n = b.to - b.from;
      let html = '';
      let x = 0;
      for (let i = b.from; i < b.to; i++) {
        const e = W.shown[i];
        // The last one takes what rounding left over, so the right edge is straight.
        const w = b.full && i === b.to - 1 && b.ph < 60 * 4 && Math.abs(W.width - x - shape(e) * b.ph) < 24 ? W.width - x : Math.min(W.width - x, Math.round(shape(e) * b.ph));
        html += tile(e, x, w, b.ph);
        x += w + GAP;
      }
      void n;
      return (b.html = html);
    }
    let drawing = 0;
    const drawSoon = () => {
      if (!drawing) drawing = requestAnimationFrame(() => ((drawing = 0), W.open && draw()));
    };
    function draw() {
      const sc = list();
      const canvas = $('[data-pw-canvas]', el);
      const top = sc.scrollTop;
      const view = sc.clientHeight;
      const over = Math.max(400, view * 0.7);
      const want = new Set();
      for (let i = firstFrom(top - over); i < W.blocks.length && W.blocks[i].y < top + view + over; i++) {
        const b = W.blocks[i];
        want.add(b.key);
        let node = W.els.get(b.key);
        if (!node) {
          node = document.createElement('div');
          node.className = `pw-block ${b.k}`;
          node.setAttribute('role', 'presentation');
          W.els.set(b.key, node);
          canvas.append(node);
        }
        const html = blockHtml(b);
        if (node.pwHtml !== html) {
          node.pwHtml = html;
          node.innerHTML = html;
        }
        node.pwBlock = b;
        if (b.k === 'row') drawnIds.set(b.key, W.shown[b.from].id);
        const pos = `translateY(${b.y}px)`;
        if (node.style.transform !== pos) node.style.transform = pos;
      }
      for (const [k, node] of W.els) {
        if (want.has(k)) continue;
        node.remove();
        W.els.delete(k);
        drawnIds.delete(k);
      }
      mark();
      stick(top);
    }
    // The year and month at the top stay in sight while their heading is scrolled away.
    function stick(top) {
      const node = $('[data-pw-stick]', el);
      let year = null;
      let month = null;
      const i0 = firstFrom(top);
      for (let i = i0; i >= 0 && W.blocks.length; i--) {
        const b = W.blocks[Math.min(i, W.blocks.length - 1)];
        if (b.k === 'month' && !month && b.y < top) month = b;
        if (b.k === 'year' && b.y < top) {
          year = b;
          break;
        }
        if (b.k === 'year') break;
      }
      const cur = W.blocks[i0];
      const show = !!cur && top > 40 && cur.k === 'row' && (month || year);
      node.hidden = !show;
      if (show) put(node, `${year ? `<b>${esc(year.label)}</b>${year.sub ? `<span>· ${esc(year.sub)}</span>` : ''}` : ''}${month && month.label ? `<em dir="auto">${esc(month.label)}</em>` : ''}`);
    }
    // Which pictures on the page are picked, and the one the keyboard is on.
    function mark() {
      const any = W.sel.size > 0;
      el.classList.toggle('picking', any);
      for (const node of W.els.values()) {
        const b = node.pwBlock;
        if (b.k === 'month') {
          let n = 0;
          if (any) for (let i = b.from; i < b.to; i++) if (W.sel.has(W.shown[i].id)) n++;
          const t = node.querySelector('.pw-gtick');
          t.setAttribute('aria-checked', n === 0 ? 'false' : n === b.to - b.from ? 'true' : 'mixed');
        } else if (b.k === 'row') {
          for (const t of node.children) {
            const on = W.sel.has(t.dataset.pho);
            if (t.classList.contains('on') !== on) (t.classList.toggle('on', on), t.setAttribute('aria-selected', String(on)));
            t.classList.toggle('at', t.dataset.pho === W.at);
            if (W.docs) Docs.markRow(t);
          }
        }
      }
      const sc = list();
      if (W.at && document.getElementById(`pw-${W.at}`)) sc.setAttribute('aria-activedescendant', `pw-${W.at}`);
      else sc.removeAttribute('aria-activedescendant');
    }
    // Nothing to show: what goes here, or how to see something again.
    function empty() {
      const node = $('[data-pw-empty]', el);
      const I = here();
      node.hidden = W.shown.length > 0 || inDupes() || el.classList.contains('folk');
      if (el.classList.contains('folk')) return put(node, '');
      list().classList.toggle('none', !W.shown.length);
      if (W.shown.length) return put(node, '');
      const a = album();
      const failed = Store.mode === 'server' && !Lib.loaded && Lib.state !== 'on';
      const box = (h, p, btn = '') => put(node, `<h3>${h}</h3>${p ? `<p>${p}</p>` : ''}${btn}`);
      if (W.q) {
        // Nothing in this list: how many there are in the whole library.
        const words = wordsOf(W.q);
        const docs = W.docs;
        const n = W.view === 'all' ? 0 : I.items.reduce((k, e) => k + (found(e, words) ? 1 : 0), 0);
        return box(`Nothing matches “${esc(W.q)}”${W.view === 'all' ? '' : ` in “${esc(shortName(viewName()))}”`}`, n ? '' : docs ? 'Every word must fit: a name, a note, a memory, a person, a tag, a folder, a month or a year.' : 'Every word must fit: a person, a place, a memory, a tag, an album, a month or a year.', `<div class="pw-two">${n ? `<button type="button" class="btn primary" data-pw-view="all">Search all ${docs ? 'documents' : 'photos'} (${fmtInt(n)} found)</button>` : ''}<button type="button" class="btn" data-pw-clear-q>${W.view === 'all' ? `Show all ${docs ? 'documents' : 'photos'}` : 'Clear search'}</button></div>`);
      }
      if (!I.n.all && W.view !== 'deleted') {
        const again = '<button type="button" class="btn primary" data-pw-retry>Try again</button>';
        if (W.waiting) return box('Opening your Personal Media Library…', '');
        if (failed && Lib.says) return box('Your Personal Media Library can’t be opened yet', esc(Lib.says), again);
        if (failed && Lib.state === 'busy') return box('Your Personal Media Library is open in another window', 'Close the other AllMyLife window, then try again.', again);
        if (failed && Lib.state === 'newer') return box('A newer AllMyLife has used this library', `Update AllMyLife to see your ${W.docs ? 'documents' : 'photos'} here. They’re safe on this computer.`);
        if (failed) return box('Your Personal Media Library couldn’t be opened', `Your ${W.docs ? 'documents' : 'photos'} are safe on this computer.`, again);
        if (W.docs) return Docs.none(I, box);
        const add = canImport() ? '<button type="button" class="btn" data-pw-import>Import photos and videos</button>' : '<button type="button" class="btn" data-pw-add>Add photos</button>';
        if (I.n.deleted) return box('No photos here now', `${what(I.dead).replace(/^./, (x) => x.toUpperCase())} ${I.n.deleted === 1 ? 'is' : 'are'} in Recently deleted. You can restore ${them(I.n.deleted)} from there.`, `<button type="button" class="btn primary" data-pw-view="deleted">Show Recently deleted</button>${add}`);
        return box('No photos yet', canImport() ? 'Bring in photos and videos from any folder on this computer. AllMyLife copies them and puts them in the order of your life; your originals stay as they are. Photos in your memories show here too.' : 'Every photo and video in your memories shows here, in the order of your life.', `${canImport() ? '<button type="button" class="btn primary" data-pw-import>Import photos and videos</button>' : '<button type="button" class="btn primary" data-pw-add>Add photos</button>'}${Store.mode === 'server' ? '<p class="pw-hint">Photos missing? <button type="button" class="link-btn" data-pw-check>Check library</button></p>' : ''}`);
      }
      if (a) {
        const G = W.docs ? FOLDER : ALBUM;
        return box(`This ${G.name} is empty`, `Drag ${G.things} onto its name, or select ${G.things} and choose Add to ${G.name}.`, `<button type="button" class="btn" data-pw-view="all">Show all ${G.things}</button>`);
      }
      if (W.docs) return Docs.none(I, box);
      const t = {
        recent: ['Nothing added in the last 30 days', 'Photos you add show here first.'],
        mem: ['No photos in memories yet', 'Select some photos and choose Make a memory.'],
        nomem: ['Every photo is in a memory', 'Photos that no memory uses show here.'],
        noalb: ['Every photo is in an album', 'Photos that are in no album show here.'],
        nodate: ['Every photo has a date', 'Photos with no date taken show here, so you can set one.'],
        noplace: ['Every photo has a place', 'Photos with no place show here, so you can set one.'],
        places: ['No places yet', 'Select photos and choose Set place.'],
        tagged: ['No one is tagged yet', 'Open a photo, or select some, and choose People and tags.'],
        videos: ['No videos yet', 'Every video in your library shows here.'],
        deleted: ['Recently deleted is empty', 'Photos you delete wait here until you empty it.'],
      }[W.view] || nobody() || ['Nothing here', ''];
      return box(t[0], t[1]);
    }
    const nobody = () => lentView() ? [`No ${W.docs ? 'documents' : 'photos'} from memories with ${esc(viewName())}`, `Those they are tagged on aren’t shown here.`] : W.view.startsWith('person:') && [`${esc(viewName())} isn’t on any ${W.docs ? 'document' : 'photo'} yet`, `Select some ${W.docs ? 'documents' : 'photos'} and choose People and tags.`];
    const sizes = new ResizeObserver(() => {
      if (!W.open) return;
      const c = $('[data-pw-canvas]', el);
      if (c && c.clientWidth !== W.width) layout();
      else drawSoon();
      const b = $('.pw-bar', el);
      if (b) fitBar(b);
      fitFaces();
    });

    // ─── selecting ───
    // The picked pictures, fresh from the index, in the order shown, then any a filter now hides.
    function picked() {
      const I = here();
      const out = W.shown.filter((e) => W.sel.has(e.id));
      if (out.length < W.sel.size) {
        const have = new Set(out.map((e) => e.id));
        for (const id of W.sel) if (!have.has(id) && I.byId.has(id)) out.push(I.byId.get(id));
      }
      return out;
    }
    function pickChanged() {
      if (W.sel.size) host.unpickTimeline(); // one selection at a time
      if (W.side && !W.one && !W.sel.size !== !!W.solo) closeSide(); // (picks and the open document each have a panel of their own)
      const held = $('[data-pw-strip]', el).contains(document.activeElement);
      strip();
      mark();
      if (W.side) sideRefresh();
      if (held && !$('[data-pw-strip]', el).contains(document.activeElement)) list().focus({ preventScroll: true });
    }
    function toggle(id) {
      if (W.sel.has(id)) W.sel.delete(id);
      else W.sel.add(id);
      W.anchor = id;
      W.at = id;
      pickChanged();
    }
    function range(id) {
      const at = placeIn();
      const a = at.get(W.anchor);
      const b = at.get(id);
      if (a == null || b == null) return toggle(id);
      for (let i = Math.min(a, b); i <= Math.max(a, b); i++) W.sel.add(W.shown[i].id);
      W.at = id;
      pickChanged();
    }
    function selectAll() {
      for (const e of W.shown) W.sel.add(e.id);
      pickChanged();
      live(`${fmtInt(W.sel.size)} selected`);
    }
    function selDone() {
      if (W.open && W.turn === W.asked && !W.askedOne) clearSel(); // (one changed in the big view isn't the picked ones)
    }
    function clearSel() {
      W.sel.clear();
      W.anchor = null;
      pickChanged();
    }
    // ─── the big view ───
    // The app's own viewer (openLightboxList), with what this window knows about a photo: its caption, what can be
    // done with it, and the side panels beside it. W.one is the photo it shows; those actions are about that one.
    // V.ids is what it was opened with, so one that is deleted leaves the list and comes back with Undo.
    const big = $('#lightbox');
    const V = { ids: [], dead: false, box: null, of: null, side: document.createElement('aside') };
    V.side.className = 'pw-side lb-side';
    V.side.setAttribute('aria-labelledby', 'pwSideTitle');
    V.side.hidden = true;
    big.append(V.side);
    // What the panels and actions are about: the one in the big view, else the picked ones.
    const target = () => (W.one ? [index().byId.get(W.one)].filter(Boolean) : W.solo ? [here().byId.get(W.solo)].filter(Boolean) : picked());
    const binName = (e) => (e.it && e.it.deleted_at ? shortName(String(e.it.caption || '').trim()) : ''); // (no memory names it there)
    const bigTitle = (e) => binName(e) || titleOf(e) || placeWords(e) || (e.t === Infinity ? (e.video ? 'Video' : 'Photo') : whenOf(e));
    const bigItem = (e) => ({ id: e.id, file: fileOf(e), video: e.video, poster: e.video ? (e.it && e.it.poster ? e.it.poster.replace(/^photos\//, '') : (e.rec && e.rec.poster) || '') : '', ev: e.ev || e.day || null, get title() { return bigTitle(e); } });
    // keys: the keyboard asked, so on the Documents side it goes on to the pages.
    function look(id, keys = false) {
      if (W.docs) return Docs.open(id, keys);
      const i = placeIn().get(id);
      if (i == null) return;
      if (W.side) closeSide();
      hideTip();
      W.at = W.one = id;
      V.ids = W.shown.map((e) => e.id);
      V.dead = W.view === 'deleted';
      V.of = index();
      V.box = openLightboxList(W.shown.map(bigItem), i, {
        caption: bigCaption,
        step: (it) => {
          W.one = it.id;
          if (W.side) openSide(W.side, false);
        },
        key: bigKey,
        // Back where the viewer was left, not where it was opened.
        onClose: (it) => {
          if (W.side) closeSide();
          W.one = V.box = V.of = null;
          V.ids = [];
          if (it && W.open) reach(it.id);
          // What it was opened from is out of sight (a list of results that was closed since): the keyboard comes to the grid.
          const a = document.activeElement;
          if (W.open && (a === document.body || !a.getClientRects().length)) list().focus({ preventScroll: true });
        },
      });
    }
    function bigCaption(it, i, n) {
      const e = index().byId.get(it.id);
      if (!e) return '';
      const title = bigTitle(e);
      const when = whenOf(e);
      const a = e.t === Infinity ? null : ageAt(e.t);
      const b = e.t === Infinity ? null : ageAt(e.ym ? ymEnd(e.ym) : e.t); // only a year known: "Age 7–8"
      const age = b == null || b < 0 ? '' : a === b || a < 0 ? `Age ${b}` : `Age ${a}–${b}`;
      const place = placeWords(e);
      const facts = [when === title ? '' : when, age, place && !title.includes(town(place)) ? place : '', `${fmtInt(i + 1)} of ${fmtInt(n)}`].filter(Boolean);
      const albs = e.it ? [...e.it.albums.keys()].map((id) => index().tree.by.get(id)).filter(Boolean) : [];
      const tags = e.it ? [...e.it.tags] : [];
      const { who } = e;
      const file = e.it && String(e.it.file).startsWith('pv/') ? e.it.file.split('/').pop() : '';
      const some = (list2, most, one) => list2.slice(0, most).map(one).join(', ') + (list2.length > most ? ` and ${fmtInt(list2.length - most)} more` : '');
      const more = [
        V.dead && fateOf(e) ? `<span>${ICON.post}<i>${{ both: andPost(e), post: 'Goes back into its post', day: 'Goes back on its day' }[fateOf(e)]}</i></span>` : '',
        who.length ? `<span title="${esc(who.map((p) => p.name).join(', '))}">${ICON.people}<i dir="auto">${esc(some(who, 4, (p) => p.name))}</i></span>` : '',
        albs.length ? `<span title="${esc(albs.map((x) => albumPath(x).join(' › ')).join('\n'))}">${ICON.folder}<i dir="auto">${esc(some(albs, 2, (x) => x.name))}</i></span>` : '',
        tags.length ? `<span title="${esc(tags.map((t) => `#${t}`).join(' '))}">${ICON.tag}<i dir="auto">${esc(some(tags, 3, (t) => `#${t}`))}</i></span>` : '',
        file ? `<span title="${esc(e.it.file.slice(3))}">${ICON.all}<i dir="auto">${esc(file)}</i></span>` : '',
      ].join('');
      const acts = actions([e]);
      const btn = (x, primary) => `<button type="button" class="lb-go${primary ? ' primary' : ''}" data-act="${x.k}"${x.on ? '' : ' disabled'}>${ICON[x.icon]}<span>${esc(x.label)}</span></button>`;
      const go = it.ev ? `<button type="button" class="lb-go" data-lb="go">${it.ev.photosDay ? 'Go to the day' : 'Go to memory'}</button>` : '';
      const here1 = V.dead ? go + (usable() ? acts.map((x) => btn(x)).join('') : '')
        : `${acts.filter((x) => !x.in).map((x) => btn(x, x.k === 'newmem')).join('')}${go}${bigActs(e).length ? `<button type="button" class="lb-go${W.side ? ' on' : ''}" data-act="more" aria-haspopup="menu" aria-expanded="false">${ICON.more}<span>More</span></button>` : ''}`;
      return `<div class="lb-about"><b dir="auto">${esc(title)}</b><span class="lb-facts">${facts.map((x) => `<i dir="auto">${esc(x)}</i>`).join(' ')}</span>${more ? `<span class="lb-more">${more}</span>` : ''}</div>
        <div class="lb-acts">${here1}</div>`;
    }
    // Its More: about the photo that was open when it opened, and nothing else (bigRefresh closes it when that one goes).
    const bigActs = (e) => (usable() && e.it ? actions([e]).filter((x) => ['addalb', 'tags', 'date', 'place', 'delete'].includes(x.k)).map((x) => (x.last ? x : { ...x, in: 'one' })) : []);
    function bigMenu(btn) {
      const id = W.one;
      const sel = target();
      if (!sel.length || !btn) return;
      const r = btn.getBoundingClientRect();
      openCtx(menuRows(sel, bigActs(sel[0]), (k) => W.one === id && act(k)), { x: r.left, y: r.top, above: true, btn });
    }
    // After a change: the caption again; one that left the list (deleted, restored) makes way for the next.
    function bigRefresh() {
      if (!W.one || !V.box || V.of === index()) return;
      const I = (V.of = index());
      const here = (id) => {
        const e = I.byId.get(id);
        return !!e && !!(e.it && e.it.deleted_at) === V.dead;
      };
      const ids = V.ids.filter(here);
      if (!ids.length) return hideCtx(), V.box.close();
      let to = W.one;
      if (!here(to)) to = V.ids.slice(V.ids.indexOf(to) + 1).find(here) || ids[ids.length - 1];
      if (to !== W.one) hideCtx(); // (its More was about the one that left)
      V.box.set(ids.map((id) => bigItem(I.byId.get(id))), ids.indexOf(to));
    }
    // Its keys: true, done here; null, left to the box being typed in; false, the viewer's own.
    function bigKey(e) {
      const typing = !!e.target.closest('input, textarea, select');
      if (e.key === 'Escape') return W.side ? (closeSide(), true) : false;
      if ((e.ctrlKey || e.metaKey) && !e.altKey && /^[zy]$/i.test(e.key) && (!typing || !e.target.value)) return (e.key.toLowerCase() === 'y' || e.shiftKey ? redo() : undo()), true;
      if (typing || V.side.contains(e.target) || e.ctrlKey || e.metaKey || e.altKey) return null;
      if (e.key === 'Delete' && usable()) return act(V.dead ? 'purge' : 'delete'), true;
      return false;
    }
    big.addEventListener('click', (e) => {
      if (!W.one) return;
      if (e.target.closest('[data-side-close]')) return leaveSide(e.target);
      const b = e.target.closest('[data-act]');
      if (b) act(b.dataset.act, b);
    });
    // Brings a picture into view and puts the keyboard on it.
    function reach(id) {
      const b = blockAt(id);
      if (!b) return;
      W.at = id;
      const sc = list();
      const head = 46; // the pinned year and month
      if (b.y - head < sc.scrollTop) sc.scrollTop = Math.max(0, b.y - head - (b === W.blocks.find((x) => x.k === 'row') ? 200 : 0));
      else if (b.y + b.h > sc.scrollTop + sc.clientHeight) sc.scrollTop = b.y + b.h - sc.clientHeight + 8;
      draw();
    }

    // ─── changes ───
    const OPS_MAX = 1000000; // what the library takes in one change (lib/library-worker.cjs, stage)
    // One change to the library as one Undo step; the bar says it's working when that takes a moment.
    // opts.most, with ops as a function: how many of them there can be.
    async function change(label, ops, { most, ...opts } = {}) {
      if (W.busy) return false;
      const size = most || ops.length;
      if (size > OPS_MAX) {
        toast(`That’s too many at once. Select fewer than ${fmtInt(Math.floor((OPS_MAX * W.sel.size) / size / 1000) * 1000)} and do it in parts.`);
        return false;
      }
      return working((how) => libChange(label, ops, { ...opts, how }));
    }
    async function working(run) {
      W.busy++;
      W.asked = W.turn;
      W.askedOne = !!(W.one || W.solo || W.alone);
      const say = (text) => {
        W.how = text;
        const b = $('.pw-bar', el);
        if (!b) return;
        b.classList.toggle('busy', !!text);
        $('.pw-how', b).textContent = text;
        fitBar(b);
      };
      const t = setTimeout(() => say(' · working…'), 200);
      try {
        return await run((share) => W.how && say(` · working… ${Math.min(99, Math.floor(share * 100))}%`));
      } finally {
        clearTimeout(t);
        W.busy--;
        say('');
      }
    }
    const inLib = (sel) => sel.filter((e) => e.it);
    const canPlace = (e) => !!e.it && !e.src && e.own && !e.evs.length;
    // On a day of the timeline that holds it for itself (it was put there in the place of another version): also when it is in a memory.
    const heldByDay = (e) => !!e.it && (e.days || NONE).some((d) => (d.items || NONE).includes(e.id));
    // It shows on a day there, also when it is in a memory too.
    const onDay = (e) => heldByDay(e) || (!!e.it && !!e.it.on_timeline && !!e.it.taken);
    const titleFor = (ev) => (ev ? (ev.photosDay ? host.dayTitle(ev) : ev.title) : '');

    async function act(k, btn) {
      if (k === 'clear') return clearSel();
      // The picks' own commands: a panel about the open document closes first, so everything here is about the picks.
      if (W.solo) closeSide();
      const sel = target();
      if (!sel.length || W.busy) return;
      if (k === 'more' && W.one) return bigMenu(btn);
      if (k === 'albums' || k === 'details' || k === 'more') return groupMenu(k, btn);
      if (sel[0].doc && Docs.act(k, sel)) return;
      if (k === 'tags' || k === 'date' || k === 'place') return W.side === k ? closeSide() : openSide(k);
      if (k === 'addalb') return addToAlbum(sel);
      if (k === 'movealb') return moveToAlbum(sel);
      if (k === 'newalb') return newAlbum({ sel });
      if (k === 'outalb') return outOfAlbum(sel);
      if (k === 'online') return placeOnTimeline(sel);
      if (k === 'offline') return offTimeline(sel);
      if (k === 'delete') return remove(sel);
      if (k === 'restore') return restore(sel);
      if (k === 'purge') return emptyBin(sel);
      if (k === 'newmem') return newMemory(sel);
      if (k === 'addmem') return addToMemory(sel);
      if (k === 'cover') return useAsCover(sel[0]);
      if (k === 'copies') return saveCopies(sel);
      if (k === 'todocs') return changeSides(sel, true);
      if (k === 'outmem') return takeOut(sel);
    }

    // ── albums
    // The two sides' words for the same things. An album holds photos, a folder documents, and never the other's.
    const ALBUM = { docs: false, name: 'album', names: 'albums', a: 'an album', things: 'photos', eg: 'Summer in Lisbon' };
    const FOLDER = { docs: true, name: 'folder', names: 'folders', a: 'a folder', things: 'documents', eg: 'House papers' };
    const wordsFor = (sel) => (sel.length && sel[0].doc ? FOLDER : ALBUM);
    // An album or folder as its tree has it, and the words for it. (x: null once it is gone.)
    const nodeOf = (id) => {
      const G = isFolder(Lib.albums.get(id)) ? FOLDER : ALBUM;
      return { G, x: sideIndex(G.docs).tree.by.get(id) || null };
    };
    const albumRec = (id, more = {}) => {
      const a = Lib.albums.get(id);
      return { name: a.name, parent: a.parent || null, kind: a.kind, import: a.import || null, deleted: a.deleted || null, ...more };
    };
    const cleanName = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    const newAlbumOps = (name, parent = null, G = ALBUM) => {
      const id = `a${uid()}`;
      return [id, ['albumrec', id, { name, parent, kind: G.docs ? 'doc' : 'you', import: null, deleted: null }]];
    };
    /*
     * Choosing an album: find it by name, or type a new name to make one. Resolves { id } or { name }, or
     * null when closed. opts: title, note, verb, skip (ids left out), top (offers "Not inside any album"), G (FOLDER:
     * the same for a folder of documents).
     */
    function chooseAlbum({ title, note = '', skip = new Set(), top = false, make = true, G = ALBUM }) {
      const find1 = make ? `Find ${G.a}, or type a new name` : `Find ${G.a}`;
      return new Promise((resolve) => {
        const all = [];
        const walk = (x) => {
          if (skip.has(x.id)) return;
          all.push(x);
          x.kids.forEach(walk);
        };
        sideIndex(G.docs).tree.roots.forEach(walk);
        openModal(`<div class="pw-pick"><div class="snap-head"><h2>${esc(title)}</h2><span class="sp"></span><button type="button" class="x" data-close aria-label="Close">×</button></div>
          <div class="song-box lib-find">${ICON.find}<input type="search" data-q placeholder="${find1}" aria-label="${find1}" autocomplete="off" spellcheck="false" maxlength="120"></div>
          <div class="pw-pick-list" role="listbox" aria-label="${G.docs ? 'Folders' : 'Albums'}" data-rows></div>${note ? `<p class="pw-pick-note">${esc(note)}</p>` : ''}</div>`, { onClose: () => resolve(null) });
        const q = $('[data-q]', modalCard);
        const rows = $('[data-rows]', modalCard);
        let hits = [];
        const find = (s) => {
          const w = norm(s).trim();
          const byName = ranked(all, s, (x) => x.name);
          const got = new Set(byName);
          // Then the ones inside an album that fits.
          hits = byName.concat(w ? all.filter((x) => !got.has(x) && norm(albumPath(x).join(' ')).includes(` ${w}`)) : []).map((x) => ({ id: x.id, x }));
          if (top && !w) hits.unshift({ id: null });
          return hits;
        };
        // The name for a new album, when none has that very name.
        const fresh = (s) => {
          const name = cleanName(s);
          return make && name && !hits.some((h) => h.x && h.x.name.toLowerCase() === name.toLowerCase()) ? name : '';
        };
        pager(q, rows, 200, find, (h, i, s) => (h.x
          ? `<button type="button" role="option" class="pw-pick-row" data-i="${i}" style="--d:${s ? 0 : h.x.depth}" title="${esc(albumPath(h.x).join(' › '))}">${ICON.folder}<span dir="auto">${esc(h.x.name)}</span><small dir="auto">${s && h.x.up ? `in ${esc(albumPath(h.x.up).join(' › '))}` : fmtInt(h.x.n)}</small></button>`
          : `<button type="button" role="option" class="pw-pick-row" data-i="${i}">${ICON.all}<span>Not inside any ${G.name}</span></button>`),
        (s) => (make ? `No ${G.names} yet. Type a name to make the first one.` : s ? `No ${G.name} matches “${esc(s)}”.` : `There’s no other ${G.name} to move it into.`),
        (s) => (fresh(s) ? `<button type="button" role="option" class="pw-pick-row new" data-new>${ICON.plus}<span dir="auto">New ${G.name} “${esc(fresh(s))}”</span></button>` : ''));
        const choose = (h) => {
          closeModal(true);
          resolve(h);
        };
        rows.addEventListener('click', (e) => {
          const b = e.target.closest('[data-i]');
          if (b) choose(hits[+b.dataset.i]);
          else if (e.target.closest('[data-new]')) choose({ name: fresh(q.value) });
        });
      });
    }
    // Enter takes the first row; the arrows walk from the box into the rows and back.
    function listKeys(q, rows, sel) {
      q.addEventListener('keydown', (e) => {
        const first = $(sel, rows);
        if (e.key === 'Enter' && first) (e.preventDefault(), first.click());
        else if (e.key === 'ArrowDown' && first) (e.preventDefault(), first.focus());
      });
      rows.addEventListener('keydown', (e) => {
        const b = e.target.closest(sel);
        if (!b || !['ArrowDown', 'ArrowUp'].includes(e.key)) return;
        e.preventDefault();
        const all = $$(sel, rows);
        const to = all[all.indexOf(b) + (e.key === 'ArrowDown' ? 1 : -1)];
        (to || (e.key === 'ArrowUp' ? q : b)).focus();
      });
    }
    async function addToAlbum(sel, to = null) {
      sel = inLib(sel);
      const G = wordsFor(sel);
      const h = to ? { id: to } : await chooseAlbum({ title: `Add ${what(sel)} to ${G.a}`, note: `${G.docs ? 'Documents' : 'Photos'} can be in as many ${G.names} as you like.`, G });
      if (!h) return;
      const ops = [];
      let id = h.id;
      let name = h.name;
      if (name) {
        const [nid, op] = newAlbumOps(name, null, G);
        id = nid;
        ops.push(op);
      } else name = Lib.albums.get(id).name;
      const fresh = sel.filter((e) => !e.it.albums.has(id));
      if (!fresh.length) return toast(`${what(sel)} ${sel.length === 1 ? 'is' : 'are'} already in “${shortName(name)}”`);
      for (const e of fresh) ops.push(['album', e.id, id, true]);
      if (!(await change(`Add ${what(fresh)} to “${shortName(name)}”`, ops))) return;
      selDone();
      toast(`Added ${what(fresh)} to “${shortName(name)}”`, undoIt);
    }
    async function moveToAlbum(sel, to = null) {
      sel = inLib(sel);
      const G = wordsFor(sel);
      const a = albumFor(sel);
      const from = a ? albumWithin(a) : null;
      const h = to ? { id: to } : await chooseAlbum({ title: `Move ${what(sel)} to ${G.a}`, note: a ? `${they(sel.length, 'leaves', 'leave')} “${a.name}”.` : `${they(sel.length, 'leaves', 'leave')} the ${G.names} ${sel.length === 1 ? 'it’s' : 'they’re'} in now.`, G });
      if (!h) return;
      const ops = [];
      let id = h.id;
      let name = h.name;
      if (name) {
        const [nid, op] = newAlbumOps(name, null, G);
        id = nid;
        ops.push(op);
      } else name = Lib.albums.get(id).name;
      const live2 = sideIndex(G.docs).tree.by;
      const moved = new Set();
      for (const e of sel) {
        if (!e.it.albums.has(id)) (ops.push(['album', e.id, id, true]), moved.add(e));
        for (const x of e.it.albums.keys()) if (x !== id && live2.has(x) && (!from || from.has(x))) (ops.push(['album', e.id, x, false]), moved.add(e));
      }
      if (!moved.size) return toast(`${what(sel)} ${sel.length === 1 ? 'is' : 'are'} already only in “${shortName(name)}”`);
      if (!(await change(`Move ${what([...moved])} to “${shortName(name)}”`, ops))) return;
      selDone();
      toast(`Moved ${what([...moved])} to “${shortName(name)}”`, undoIt);
    }
    async function outOfAlbum(sel, a = albumFor(sel)) {
      if (!a) return;
      const within = albumWithin(a);
      const ops = [];
      const out = new Set();
      for (const e of inLib(sel)) for (const x of e.it.albums.keys()) if (within.has(x)) (ops.push(['album', e.id, x, false]), out.add(e));
      if (!ops.length) return;
      if (!(await change(`Remove ${what([...out])} from “${shortName(a.name)}”`, ops))) return;
      selDone();
      toast(`Removed ${what([...out])} from “${shortName(a.name)}”. ${they(out.size, 'stays', 'stay')} in your library.`, undoIt);
    }
    // A name typed in a small dialog (New album, Rename).
    function askName({ title, value = '', verb, G = ALBUM }) {
      return new Promise((resolve) => {
        openModal(`<h2>${esc(title)}</h2><form data-form><label class="pw-lbl" for="pwName">Name</label><input id="pwName" type="text" value="${esc(value)}" maxlength="120" autocomplete="off" placeholder="e.g. ${G.eg}"><p class="pw-err" data-err role="alert" hidden></p>
          <div class="modal-actions"><span class="sp"></span><button type="button" class="btn" data-close>Cancel</button><button type="submit" class="btn primary">${esc(verb)}</button></div></form>`, { onClose: () => resolve(null) });
        const inp = $('#pwName', modalCard);
        $('[data-form]', modalCard).addEventListener('submit', (e) => {
          e.preventDefault();
          const v = cleanName(inp.value);
          if (!v) {
            const err = $('[data-err]', modalCard);
            err.textContent = 'Type a name first';
            err.hidden = false;
            return inp.focus();
          }
          closeModal(true);
          resolve(v);
        });
        setTimeout(() => (inp.focus(), inp.select()), 0);
      });
    }
    // docs: a folder of documents (also when it is made from documents, or inside a folder). name: known already, not asked.
    async function newAlbum({ sel = [], parent = null, docs = false, name = '' } = {}) {
      const up = parent && nodeOf(parent).x;
      const G = docs || (up && nodeOf(parent).G.docs) ? FOLDER : wordsFor(sel);
      name = cleanName(name) || (await askName({ title: sel.length ? `New ${G.name} from ${what(sel)}` : up ? `New ${G.name} in “${shortName(up.name)}”` : `New ${G.name}`, verb: `Create ${G.name}`, G }));
      if (!name) return;
      const [id, op] = newAlbumOps(name, parent, G);
      const ops = [op, ...inLib(sel).map((e) => ['album', e.id, id, true])];
      if (!(await change(sel.length ? `New ${G.name} “${shortName(name)}” from ${what(sel)}` : `New ${G.name} “${shortName(name)}”`, ops))) return;
      if (parent) unfold(parent, true);
      if (sel.length) selDone();
      render();
      toast(sel.length ? `Made the ${G.name} “${shortName(name)}” with ${what(sel)}` : `Made the ${G.name} “${shortName(name)}”`, undoIt);
    }
    async function moveAlbum(id, parent) {
      const { x, G } = nodeOf(id);
      if (!x || (x.up ? x.up.id : null) === parent || (parent && albumWithin(x).has(parent))) return;
      if (!(await change(`Move the ${G.name} “${shortName(x.name)}”`, [['albumrec', id, albumRec(id, { parent })]]))) return;
      if (parent) unfold(parent, true);
      render();
      toast(parent ? `Moved “${shortName(x.name)}” into “${shortName(Lib.albums.get(parent).name)}”` : `“${shortName(x.name)}” isn’t inside another ${G.name} any more`, undoIt);
    }
    function deleteAlbum(id) {
      const { x, G } = nodeOf(id);
      if (!x) return;
      const I = sideIndex(G.docs);
      const within = albumWithin(x);
      // Those in no album but these: the box offers to delete them too.
      const only = I.items.filter((e) => e.it && [...e.it.albums.keys()].some((a) => within.has(a)) && [...e.it.albums.keys()].every((a) => within.has(a) || !I.tree.by.has(a)));
      const kids = within.size - 1;
      openModal(`<h2>Delete the ${G.name} “${esc(shortName(x.name))}”?</h2>
        <p>${x.n ? `Its ${G.things} stay in your library.` : 'It’s empty.'}${kids ? ` The ${kids === 1 ? G.name : `${fmtInt(kids)} ${G.names}`} inside it ${kids === 1 ? 'goes' : 'go'} too.` : ''}</p>
        ${only.length ? `<label class="pw-check"><input type="checkbox" data-also><span>Also delete the ${esc(what(only))} that ${only.length === 1 ? 'is' : 'are'} in no other ${G.name}<small>${they(only.length, 'goes', 'go')} to Recently deleted${only.some((e) => e.evs.length) ? ', and out of your memories' : ''}.</small></span></label>` : ''}
        <div class="modal-actions"><span class="sp"></span><button type="button" class="btn" data-close>Cancel</button><button type="button" class="btn danger" data-yes>Delete ${G.name}</button></div>`);
      $('[data-yes]', modalCard).addEventListener('click', async () => {
        const also = $('[data-also]', modalCard);
        const both = also && also.checked ? only : [];
        closeModal(true);
        const now = nowIso();
        const ops = [...within].map((a) => ['albumrec', a, albumRec(a, { deleted: now })]);
        const del = both.length ? removal(both, now) : null;
        if (del) ops.push(...del.ops);
        if (!(await change(`Delete the ${G.name} “${shortName(x.name)}”`, ops, del ? { timeline: del.timeline } : undefined))) return;
        toast(`Deleted the ${G.name} “${shortName(x.name)}”${both.length ? ` and ${what(both)}` : ''}`, undoIt);
      });
      $('[data-yes]', modalCard).focus();
    }
    async function renameAlbum(id, row) {
      const { x, G } = nodeOf(id);
      const btn = row && $('.pw-view', row);
      if (!x || !btn) return;
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.className = 'pw-rename';
      inp.value = x.name;
      inp.maxLength = 120;
      inp.setAttribute('aria-label', `New name for ${x.name}`);
      btn.replaceWith(inp);
      row.draggable = false;
      $('[data-pw-albums]', el).pwHtml = null; // the row is drawn again when this is done
      let done = false;
      const end = async (save) => {
        if (done) return;
        done = true;
        if (save) await nameAlbum(id, inp.value);
        if (!W.open) return;
        $('[data-pw-albums]', el).pwHtml = null;
        renderNav(here());
        const b = $(`[data-k="v:album:${CSS.escape(id)}"]`, el);
        if (b) b.focus({ preventScroll: true });
      };
      inp.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') (e.preventDefault(), end(true));
        else if (e.key === 'Escape') (e.preventDefault(), end(false));
      });
      inp.addEventListener('blur', () => end(true));
      inp.focus();
      inp.select();
    }
    async function nameAlbum(id, value) {
      const { x, G } = nodeOf(id);
      const name = cleanName(value);
      if (!x || !name || name === x.name || !(await change(`Rename the ${G.name} “${shortName(x.name)}”`, [['albumrec', id, albumRec(id, { name })]]))) return;
      toast(`Renamed to “${shortName(name)}”`, undoIt);
    }
    function unfold(id, on = !W.open2.has(id)) {
      if (on) for (let k = nodeOf(id).x; k; k = k.up) W.open2.add(k.id);
      else W.open2.delete(id);
      try {
        localStorage.setItem('allmylife.albumsOpen', JSON.stringify([...W.open2].slice(-500)));
      } catch {
        /* no storage: folded again next time */
      }
    }
    function albumMenu(row, at) {
      const id = row.dataset.alb;
      const { x, G } = nodeOf(id);
      if (!x || !usable()) return;
      openCtx([
        { label: 'Rename', key: 'F2', fn: () => renameAlbum(id, $(`[data-alb="${CSS.escape(id)}"]`, el)) },
        { label: `New ${G.name} inside…`, fn: () => newAlbum({ parent: id }) },
        { label: `Move into another ${G.name}…`, fn: async () => {
          const h = await chooseAlbum({ title: `Move “${shortName(x.name)}”`, skip: albumWithin(x), top: !!x.up, make: false, G });
          if (h) moveAlbum(id, h.id);
        } },
        { sep: true },
        { label: `Delete ${G.name}…`, danger: true, fn: () => deleteAlbum(id) },
      ], at);
    }

    // ── deleting, restoring, emptying
    /*
     * Where deleted pictures were (S.data.deletedFrom, one record per imported day): the day, and the posts they were in.
     * Restore puts each back there (putBack), and makes the post or the day again when they went with it.
     *   { id, ev, day, order, pics: { picture: { cover, own } }, posts: [{ p, gone, mark, order }] }
     * order: the deleted pictures and their neighbours, as they stood (of the day, or of the post). p: what finds the post again;
     * all of it, once, for one that showed nothing else and went too (gone). Every picture's id is turned round in it:
     * emptying Recently deleted looks for the ids of its pictures in the Undo history, and one picture restored must not
     * keep the others there.
     */
    const turned = (id) => [...id].reverse().join('');
    const slotOf = (src) => `${src.kind}|${window.LLImport.homeSlot(src)}|${src.day}`;
    const wasIn = () => S.data.deletedFrom || [];
    const deadOf = (r) => Object.keys(r.pics);
    // The part of a list (of turned ids) that says where `dead` stood: them, and who stood beside them.
    const around = (list, dead) => list.filter((x, i) => dead.has(x) || dead.has(list[i - 1]) || dead.has(list[i + 1]));
    // Puts the pictures `back` (turned) into a list of ids, each after the nearest one that stood before it and is there.
    function weave(list, order, back) {
      const have = new Set(list.map(turned));
      const after = new Map();
      const lead = [];
      let last = '';
      for (const x of order) {
        if (have.has(x)) last = x;
        else if (back.has(x)) (last ? after.get(last) || after.set(last, []).get(last) : lead).push(turned(x));
      }
      const first = order.find((x) => have.has(x));
      const out = [];
      for (const id of list) {
        const x = turned(id);
        if (x === first) out.push(...lead);
        out.push(id, ...(after.get(x) || []));
      }
      return first ? out : [...out, ...lead];
    }
    // The records without the pictures that aren't in Recently deleted any more, nor in `but` (Set, of ids).
    function stillGone(list, but = new Set()) {
      const out = [];
      for (const r of list) {
        const all = deadOf(r);
        const left = all.filter((x) => {
          const it = Lib.items.get(turned(x));
          return !!it && !!it.deleted_at && it.state !== 'gone' && !but.has(turned(x));
        });
        if (!left.length) continue;
        if (left.length === all.length) {
          out.push(r);
          continue;
        }
        const dead = new Set(left);
        // (One deleted for good is nobody's neighbour any more: who stood behind it is.)
        const there = (list) => list.filter((x) => dead.has(x) || (Lib.items.has(turned(x)) && Lib.items.get(turned(x)).state !== 'gone'));
        const posts = (r.posts || []).map((q) => ({ ...q, order: around(there(q.order), dead) })).filter((q) => q.order.length);
        const x = { ...r, order: around(there(r.order), dead), pics: Object.fromEntries(left.map((k) => [k, r.pics[k]])), posts };
        if (!posts.length) delete x.posts;
        out.push(x);
      }
      return out;
    }
    // The few posts without a key (from older files) go by the memory they are in and their id there (q.in and q.p.id: both follow
    // them to another day, noteMove in import.js), or else by their time and what they say.
    function markOf(p) {
      let h = 2166136261;
      for (const c of JSON.stringify([p.cat, p.title, p.text, p.item, p.url])) h = Math.imul(h ^ c.codePointAt(0), 16777619);
      return (h >>> 0).toString(36);
    }
    // (A key says what a post says, not its year: the same words on another day have the same one.)
    const postKey = (src, q) => `${src.kind}|${src.day}|${q.p.key || `${q.p.time}|${q.mark}`}`;
    const idKey = (ev, p) => `${ev}|${p.time}|${p.id}`;
    // Of a post that went: two that are alike in everything else are still two.
    const goneKey = (src, q) => (q.p.key ? postKey(src, q) : `${postKey(src, q)}|${q.p.id}`);
    // Before the pictures `ids` leave the day ev. lost: its posts that show any of them; bare: those of them that go too.
    function notePlaces(ev, ids, lost, bare) {
      const out = (ev.items || []).filter((id) => ids.has(id));
      const slot = slotOf(ev.source);
      let r = wasIn().find((x) => slotOf(x.day.source) === slot);
      if (r) S.data.deletedFrom = wasIn().map((x) => (x === r ? (r = { ...r, pics: { ...r.pics }, posts: (r.posts || []).map((q) => ({ ...q })) }) : x));
      else S.data.deletedFrom = [...wasIn(), (r = { id: uid(), order: [], pics: {}, posts: [] })];
      const before = new Set(deadOf(r));
      const now = new Set(out.map(turned));
      r.ev = ev.id;
      r.day = { layerId: ev.layerId, start: ev.start, tags: [...(ev.tags || [])], createdAt: ev.createdAt, source: { ...ev.source } };
      r.order = around(weave(ev.items || [], r.order, before).map(turned), new Set([...before, ...now]));
      for (const id of out) {
        const f = (r.pics[turned(id)] = {});
        if (ev.coverItem === id) f.cover = true;
        const own = { ...((ev.itemOwn || {})[id] || {}) };
        delete own.thumb; // (nothing keeps its own file while it waits; the library's is used)
        delete own.poster;
        if (Object.keys(own).length) f.own = own;
      }
      const seen = new Set();
      for (const p of lost) {
        const { items, ...rest } = p;
        const mark = markOf(p);
        const its = (x, id) => postsOf(eventById(x.in) || {}).some((y) => y.id === id);
        let q = r.posts.find((x) => (p.key ? x.p.key === p.key : !x.gone && !x.p.key && x.in === ev.id && x.p.id === p.id))
          || (p.key ? null : r.posts.find((x) => !x.gone && !x.p.key && x.p.time === p.time && x.mark === mark && !seen.has(x) && !its(x, x.p.id))); // (two that say the same are still two)
        if (!q) r.posts.push((q = { order: [] }));
        seen.add(q);
        const dead = new Set(q.order.filter((x) => before.has(x)));
        const full = weave(items, q.order, dead).map(turned);
        q.p = bare.has(p.id) ? rest : { id: p.id, key: p.key, time: p.time, cat: p.cat };
        if (bare.has(p.id)) q.gone = true;
        else delete q.gone;
        if (!p.key) Object.assign(q, { mark, in: ev.id });
        q.order = around(full, new Set([...dead, ...items.filter((id) => ids.has(id)).map(turned)]));
      }
      // Beside a deleted one of a post, but taken out of that post since: it doesn't come back to it.
      for (const q of r.posts) if (!seen.has(q)) q.order = q.order.filter((x) => !now.has(x));
      if (!r.posts.length) delete r.posts;
    }
    // The posts of imported days as they are now; find(record, its post) → { ev, p }, never another one that only looks like it.
    function postsNow() {
      const by = new Map();
      const ids = new Map(); // the ones without a key, by their id: what they say may have been changed meanwhile
      const own = (r, q) => (q.p.key || q.gone ? undefined : ids.get(idKey(q.in || r.ev, q.p)));
      let taken = null; // the posts that are another record's own
      by.add = (ev, p) => {
        const k = postKey(ev.source, p.key ? { p } : { p, mark: markOf(p) });
        const x = { ev, p };
        (by.get(k) || by.set(k, []).get(k)).push(x);
        if (!p.key) ids.set(idKey(ev.id, p), x);
        return x;
      };
      for (const ev of S.data.events) if (ev.source) for (const p of postsOf(ev)) by.add(ev, p);
      by.find = (r, q) => {
        const hits = by.get(postKey(r.day.source, q)) || [];
        if (q.p.key) return hits[0];
        if (q.gone || own(r, q)) return own(r, q);
        taken = taken || new Set(wasIn().flatMap((x) => (x.posts || []).map((y) => own(x, y))));
        const free = hits.filter((x) => !taken.has(x));
        return free.length === 1 ? free[0] : undefined;
      };
      return by;
    }
    // The posts that went with their pictures, whichever day's record has them: → the whole post.
    const goneNow = () => new Map(wasIn().flatMap((r) => (r.posts || []).filter((q) => q.gone).map((q) => [goneKey(r.day.source, q), q.p])));
    // How a picture in Recently deleted comes back: 'both' (its post went with it, so that is made again), 'post' (into its post),
    // 'day' (to its imported day), or '' (a memory of yours still has its place, or it was in none).
    const fates = new WeakMap();
    const FATES = ['', 'day', 'post', 'both'];
    function fateOf(e) {
      const I = index();
      let m = fates.get(I);
      if (!m) {
        m = new Map();
        if (wasIn().length && window.LLImport) {
          const now = postsNow();
          const gone = goneNow();
          const is = (x, f) => m.set(turned(x), Math.max(f, m.get(turned(x)) || 0));
          for (const r of wasIn()) {
            const alone = new Set(deadOf(r));
            for (const q of r.posts || []) {
              const f = now.find(r, q) ? 2 : gone.has(goneKey(r.day.source, q)) ? 3 : 0;
              for (const x of q.order) if (r.pics[x]) (alone.delete(x), is(x, f));
            }
            for (const x of alone) is(x, 1);
          }
        }
        fates.set(I, m);
      }
      return FATES[m.get(e.id) || 0];
    }
    const andPost = (e) => `${e.video ? 'Video' : 'Picture'} and its post`;
    // The timeline half of restoring these ids: each picture back where it was. Returns { posts: made again, placed: how many are
    // on a day again, full: posts that had no room on their day any more }.
    function putBack(ids, now) {
      const L = window.LLImport;
      const res = { posts: 0, placed: 0, full: 0 };
      const asked = new Set(ids.map(turned));
      const recs = L ? wasIn().map((r) => [r, new Set(deadOf(r).filter((x) => asked.has(x)))]).filter(([, mine]) => mine.size) : [];
      if (recs.length) {
        const posts = postsNow();
        const gone = goneNow();
        const slots = () => {
          const m = new Map();
          for (const ev of S.data.events) if (ev.source && !m.has(slotOf(ev.source))) m.set(slotOf(ev.source), ev);
          return m;
        };
        const days = slots();
        const was = new Map(); // a day that changes → its words and title before
        const adds = []; // [the day, the record, its pictures]
        const sort = new Set(); // days of posts whose posts have pictures again
        const again = new Set(); // days with a post made again: in the order of the day once all are there
        const back = { posts: new Set(), media: new Set(), postMedia: new Set() };
        // Its layer, unless that is another platform's (or part's) by now.
        const layerOf = ({ layerId, source }) => {
          const part = source.part === 'posts' && !source.pics ? 'posts' : 'media';
          const l = layerById(layerId);
          return l && (!l.from || l.from === L.markOf(source.kind, part, socialMode())) ? l : L.layerFor(S.data, source.kind, part, socialMode(), { uid });
        };
        const dayOf = (r) => {
          const { source } = r.day;
          const same = eventById(r.ev);
          if (same && same.source && slotOf(same.source) === slotOf(source)) return same;
          const other = days.get(slotOf(source));
          if (other) return other;
          const ev = {
            id: same ? uid() : r.ev, layerId: layerOf(r.day).id, title: '', start: r.day.start, end: '', ongoing: false, approx: false, locked: false, colorId: null, hex: null, notes: '',
            links: [], people: [], tags: [...r.day.tags], related: [], place: null, createdAt: r.day.createdAt || now, updatedAt: now, source: { ...source },
          };
          S.data.events.push(ev);
          days.set(slotOf(source), ev);
          was.set(ev, { made: true });
          return ev;
        };
        const add = (ev, r, its) => {
          if (!was.has(ev)) was.set(ev, { notes: L.mirror(ev), title: L.autoTitle(ev) });
          adds.push([ev, r, its]);
          // An import may bring it to this side again. (Not to the other: it may have been taken out there on purpose.)
          for (const x of its) for (const k of [...mediaKeys(recOfItem({ ...Lib.items.get(turned(x)), deleted_at: null }, null)), ...mediaKeys(r.pics[x].own)]) back[r.day.source.part === 'posts' ? 'postMedia' : 'media'].add(k);
        };
        for (const [r, mine] of recs) {
          const alone = new Set(mine);
          for (const q of r.posts || []) {
            const its = new Set(q.order.filter((x) => mine.has(x)));
            if (!its.size) continue;
            for (const x of its) alone.delete(x);
            let hit = posts.find(r, q);
            if (!hit) {
              const k = goneKey(r.day.source, q);
              const whole = gone.get(k);
              if (!whole) continue; // you deleted that post yourself since
              const ev = dayOf(r);
              add(ev, r, its); // (its words before the post is on it)
              if (postsOf(ev).length >= L.MAX_DAY_POSTS) {
                res.full++;
                continue;
              }
              const p = { ...whole };
              while (postsOf(ev).some((x) => x.id === p.id)) p.id = `p${uid()}`;
              ev.posts = [...postsOf(ev), p];
              again.add(ev);
              // It is there again: deleted by you from now on, it stays so.
              gone.delete(k);
              S.data.deletedFrom = wasIn().map((x) => ((x.posts || []).some((y) => y.gone && goneKey(x.day.source, y) === k)
                ? { ...x, posts: x.posts.map((y) => (y.gone && goneKey(x.day.source, y) === k ? { p: { id: p.id, key: p.key, time: p.time, cat: p.cat }, ...(y.mark ? { mark: y.mark, in: ev.id } : {}), order: y.order } : y)) } : x));
              hit = posts.add(ev, p);
              if (p.key) back.posts.add(p.key);
              res.posts++;
            } else add(hit.ev, r, its);
            hit.p.items = weave(hit.p.items || [], q.order, its);
            if (L.homeSlot(hit.ev.source) === 'posts' && L.homeSlot(r.day.source) === 'pics') sort.add(hit.ev);
          }
          if (alone.size) add(dayOf(r), r, alone);
        }
        for (const ev of again) ev.posts.sort((a, b) => ((a.time || '') < (b.time || '') ? -1 : (a.time || '') > (b.time || '') ? 1 : 0));
        const placed = new Set();
        for (const [ev, r, its] of adds) {
          const have = new Set(ev.items || []);
          ev.items = weave(ev.items || [], r.order, its);
          for (const x of its) {
            const id = turned(x);
            placed.add(id);
            if (have.has(id)) continue;
            const { own, cover } = r.pics[x];
            if (own) ev.itemOwn = { ...(ev.itemOwn || {}), [id]: { ...own } };
            if (cover && !ev.coverItem && !ev.noCoverItem) ev.coverItem = id;
          }
        }
        for (const [ev, b] of was) {
          if (b.made || ev.notes === b.notes) ev.notes = L.mirror(ev);
          if (b.made || ev.title === b.title) ev.title = L.autoTitle(ev) || ev.title;
          ev.updatedAt = now;
        }
        res.placed = placed.size;
        // Posts with pictures again go back to the platform's day of those, and their pictures to their place on it.
        if (sort.size) {
          L.sortPhotoPosts(S.data, socialMode(), { uid, now: nowIso }, [...sort]);
          picsCloseAll();
          const then = slots();
          for (const [ev, r, its] of adds) {
            const to = sort.has(ev) && then.get(slotOf(r.day.source));
            if (to && to.items && [...its].every((x) => to.items.includes(turned(x)))) to.items = weave(to.items.filter((id) => !its.has(turned(id))), r.order, its);
          }
        }
        picsCloseAll();
        forgetRemoved(back);
      }
      S.data.deletedFrom = stillGone(wasIn(), new Set(ids));
      return res;
    }
    /*
     * The library half and the timeline half of deleting these pictures. A memory you made keeps its
     * (now hidden) link, so Restore puts the picture back in its place. An imported day lets go of it as
     * "Take out" does: its posts, words and title follow, a day left with nothing goes, and a later import
     * won't bring it back. Where it was is kept for Restore (deletedFrom).
     */
    const bareWithout = (p, ids) => (p.items || []).some((id) => ids.has(id)) && !p.items.some((id) => !ids.has(id)) && !(p.photos || []).length && !(p.videos || []).length && !postSays(p);
    // How many posts show nothing but these pictures, so they go with them.
    function postsGoing(sel) {
      const ids = new Set(sel.map((e) => e.id));
      return [...new Set(sel.flatMap((e) => (e.doc ? NONE : e.evs)))].filter((ev) => ev.source).reduce((n, ev) => n + postsOf(ev).filter((p) => bareWithout(p, ids)).length, 0);
    }
    function removal(sel, now) {
      const ids = new Set(sel.map((e) => e.id));
      const L = window.LLImport;
      const days = [];
      // (Days and posts give up their pictures; a document keeps its place in its memories and is only not shown.)
      for (const ev of new Set(sel.flatMap((e) => (e.doc ? NONE : e.evs)))) if (ev.source) days.push({ id: ev.id, m0: L ? L.mirror(ev) : null, t0: L ? L.autoTitle(ev) : null, named: namedDay(ev), keys: new Map([...evPics(ev).photos, ...evPics(ev).videos].filter((r) => ids.has(r.id)).map((r) => [r.id, mediaKeys(r)])) });
      const keysOf = new Map(sel.filter((e) => !e.doc).map((e) => [e.id, mediaKeys(recOf(e))]));
      return {
        ops: sel.map((e) => ['set', e.id, 'deleted_at', now]),
        timeline: days.length ? () => {
          const gone = new Set();
          S.data.deletedFrom = stillGone(wasIn(), ids);
          for (const d of days) {
            const ev = eventById(d.id);
            if (!ev) continue;
            const out = (ev.items || []).filter((id) => ids.has(id));
            const lost = postsOf(ev).filter((p) => (p.items || []).some((id) => ids.has(id)));
            const bareIds = new Set(lost.filter((p) => bareWithout(p, ids)).map((p) => p.id));
            notePlaces(ev, ids, lost, bareIds);
            ev.items = (ev.items || []).filter((id) => !ids.has(id));
            if (ids.has(ev.coverItem)) ev.coverItem = undefined;
            for (const p of lost) {
              p.items = p.items.filter((id) => !ids.has(id));
              if (!p.items.length) delete p.items;
            }
            rememberRemoved(ev.source.part === 'posts' ? 'postMedia' : 'media', out.flatMap((id) => d.keys.get(id) || keysOf.get(id) || [])); // (as this day knows it: another may know it by another key)
            const bare = lost.filter((p) => !(p.items || []).length && !(p.photos || []).length && !(p.videos || []).length && !postSays(p));
            if (bare.length) {
              ev.posts = ev.posts.filter((p) => !bare.includes(p));
              rememberRemoved('posts', bare.map((p) => p.key).filter(Boolean));
              if (!ev.posts.length) delete ev.posts;
            }
            if (L) {
              if (ev.notes === d.m0) ev.notes = L.mirror(ev);
              if (ev.title === d.t0) ev.title = L.autoTitle(ev) || ev.title;
            }
            ev.updatedAt = now;
            // Posts left without pictures go back to the platform's day of posts.
            if (L && L.unsortPhotoPosts && postsOf(ev).some((p) => !L.hasPics(p))) L.unsortPhotoPosts(S.data, socialMode(), { uid, now: nowIso }, [ev]);
            if (S.data.events.includes(ev) && !postsOf(ev).length && !(ev.items || []).length && !evPics(ev).photos.length && !evPics(ev).videos.length && !d.named && !dayHasYours(ev)) gone.add(ev.id);
          }
          if (gone.size) S.data.events = S.data.events.filter((e) => !gone.has(e.id));
          picsCloseAll();
        } : undefined,
      };
    }
    // A title you gave an imported day yourself (not the import's own, nor its count of pictures).
    const namedDay = (ev) => {
      const t = ev.title || '';
      const L = window.LLImport;
      return !!L && !!t && t !== 'Untitled' && t !== 'Photos' && t !== L.autoTitle(ev) && !/^\d+ (photos?|videos?)( · \d+ videos?)?$/.test(t);
    };
    // How many of these can't be seen here: picked before a search, or in another list.
    function unseen(sel) {
      if (W.one || W.solo || !W.open || wordsFor(sel).docs !== W.docs) return ''; // (the window shows the other side)
      const n = sel.reduce((k, e) => k + (placeIn().has(e.id) ? 0 : 1), 0);
      if (!n) return '';
      const where = W.q ? (n === 1 ? 'doesn’t match your search' : 'don’t match your search') : `${n === 1 ? 'isn’t' : 'aren’t'} in ${album() ? `this ${wordsFor(sel).name}` : `“${viewName()}”`}`;
      return `${n === sel.length ? (n === 1 ? 'It' : `All ${fmtInt(n)}`) : `${fmtInt(n)} of them`} ${where}, so you can’t see ${them(n)} here. `;
    }
    async function remove(sel) {
      sel = inLib(sel);
      if (!sel.length) return;
      const evs = new Set(sel.flatMap((e) => e.evs));
      const n = sel.length;
      // A post that shows nothing else goes with its pictures: said before, and Restore brings it back.
      const k = postsGoing(sel);
      const bare = !k ? '' : n === 1 && k === 1 ? ' Its post shows nothing else, so it goes too. Restore brings both back.' : ` ${k === 1 ? 'A post that shows' : `${fmtInt(k)} posts that show`} nothing else ${k === 1 ? 'goes' : 'go'} too. Restore brings ${k === 1 ? 'it' : 'them'} back.`;
      const ok = await confirmBox(`Delete ${what(sel)}?`, `${unseen(sel)}${n > 1 && unseen(sel) ? `All ${fmtInt(n)} go` : they(n, 'goes', 'go')} to Recently deleted, where you can restore ${them(n)} until you empty it.${evs.size ? ` ${they(n, 'also leaves', 'also leave')} ${evs.size === 1 ? `“${shortName(titleFor([...evs][0]))}”` : `the ${fmtInt(evs.size)} memories ${n === 1 ? 'it’s' : 'they’re'} in`}.` : ''}${bare}`, `Delete ${what(sel).replace(/^[\d,.\s]+/, '')}`);
      if (!ok) return;
      sel = inLib(sel.map((e) => index().byId.get(e.id) || e)); // (as they are now: the question can stay open a while)
      const r = removal(sel, nowIso());
      if (!(await change(`Delete ${what(sel)}`, r.ops, { timeline: r.timeline }))) return;
      selDone();
      daysChanged();
      toast(`Moved ${what(sel)}${k ? ` and ${k === 1 ? `${n === 1 ? 'its' : 'a'} post` : `${fmtInt(k)} posts`}` : ''} to Recently deleted`, undoIt);
    }
    async function restore(sel) {
      sel = inLib(sel);
      if (!sel.length) return;
      // Back to where they were; and an import may bring them to their day again.
      // (One whose place is known: only to the side it was on, see putBack.)
      const known = new Set(wasIn().flatMap(deadOf).map(turned));
      const keys = new Set(sel.filter((e) => e.it.source && !known.has(e.id)).flatMap((e) => mediaKeys(recOfItem({ ...e.it, deleted_at: null }, null))));
      const ids = sel.map((e) => e.id);
      let back = { posts: 0, placed: 0, full: 0 };
      const timeline = () => {
        forgetRemoved({ media: keys });
        back = putBack(ids, nowIso());
      };
      if (!(await change(`Restore ${what(sel)}`, sel.map((e) => ['set', e.id, 'deleted_at', null]), { timeline }))) return;
      selDone();
      daysChanged();
      if (back.full) return toast(`Restored ${what(sel)}, but not ${back.full === 1 ? 'a post that went' : `${fmtInt(back.full)} posts that went`} with ${them(sel.length)}: that day already has ${fmtInt(window.LLImport.MAX_DAY_POSTS)} posts.`, undoIt);
      if (sel.length === 1 && back.placed) {
        const home = S.data.events.find((ev) => ev.source && (ev.items || []).includes(ids[0]));
        const post = home && postsOf(home).find((p) => (p.items || []).includes(ids[0]));
        const it = sel[0].video ? 'The video' : 'The picture';
        if (home) return toast(back.posts ? `${it} and its post are back` : post ? `${it} is back in its post` : `${it} is back on its day`, { label: post ? 'Show post' : 'Show day', fn: () => showPost(home.id, post && post.id) });
      }
      toast(`Restored ${what(sel)}${back.posts ? ` and ${back.posts === 1 ? 'a post' : `${fmtInt(back.posts)} posts`}` : ''}`, undoIt);
    }
    // Each side has its own Recently deleted (docs: the documents'), and emptying one leaves the other as it is.
    async function emptyBin(sel = null, docs = false) {
      const all = inLib(sel || sideIndex(docs).dead);
      if (!all.length) return;
      const bytes = all.reduce((s, e) => s + (e.it.bytes || 0), 0);
      const n = all.length;
      const ok = await confirmBox(`Delete ${what(all)} for good?`, `${unseen(all)}This can’t be undone.${bytes ? ` It frees up to ${size(bytes)} on this computer.` : ''} ${n === 1 ? 'If Undo or a daily copy of your memories still uses it, it stays' : 'Any that Undo or a daily copy of your memories still uses stay'} in Recently deleted for now, and you can try again later.`, 'Delete for good', true, true);
      if (!ok) return;
      W.busy++;
      W.asked = W.turn;
      W.askedOne = !!(W.one || W.solo || W.alone);
      if (W.open) strip();
      let r;
      let sent = false;
      try {
        // What the file on disk says decides what may go, so everything up to now is saved first.
        await libSettled();
        if (!(await host.saved())) throw new Error('your last change isn’t saved yet');
        sent = true; // until its whole answer is here
        if (bytes > 5e8) toast(`Deleting ${size(bytes)} for good. AllMyLife checks every file first, so this can take a few minutes.`);
        const res = await fetch('api/library/empty', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: all.map((e) => e.id) }) });
        const why = res.ok ? '' : await res.text();
        if (res.ok) r = await res.json();
        sent = false;
        if (!res.ok) throw new Error(why);
        await libLoad(false).catch(() => {}); // the answer stands; the next look at the library shows it
        // Where those were goes with them, now and not only at the next change.
        const left = stillGone(wasIn());
        if (left.length !== wasIn().length || left.some((x, i) => x !== wasIn()[i])) {
          S.data.deletedFrom = left;
          histSync(); // not an Undo step
          Store.schedule();
        }
      } catch (err) {
        // No answer, or only a part of it: it may have been done, in part or whole.
        if (sent) return toast('AllMyLife can’t reach its save folder, so it isn’t sure what was deleted. Check Recently deleted once it’s back.');
        return toast(`Nothing was deleted: ${err.message}`);
      } finally {
        W.busy--;
        if (W.open) render();
      }
      host.keptChanged();
      const gone = r.removed.length;
      const left = n - gone;
      selDone();
      if (!left) return toast(`Deleted ${what(all)} for good`);
      const by = (kind) => r.kept.filter((k) => k.kind === kind).length;
      const [away, file, shared] = [by('away'), by('file'), by('shared')];
      const used = left - away - file - shared;
      const noun = all[0].doc ? 'document' : 'picture';
      const thing = all[0].doc ? 'document' : 'photo';
      const some = (k, one, more) => (k === left ? '' : `<b>${fmtInt(k)}:</b> `) + (k === 1 ? one : more);
      // (Something else is open by now, or a memory is being written: said beside it, and it stays.)
      if (!document.querySelector('#modal').hidden || !document.querySelector('#popover').hidden) return toast(`${gone ? `${fmtInt(gone)} of ${fmtInt(n)} deleted for good` : 'Nothing was deleted yet'}. The rest stays in Recently deleted for now.`);
      openModal(`<h2>${gone ? `${fmtInt(gone)} of ${fmtInt(n)} deleted for good` : 'Nothing was deleted yet'}</h2>
        <p>${gone ? `${left === 1 ? `One ${noun} stays` : `${fmtInt(left)} ${noun}s stay`}` : `${n === 1 ? `This ${noun} stays` : `These ${fmtInt(n)} ${noun}s stay`}`} in Recently deleted for now.</p>
        ${used ? `<p>${some(used, 'Your Undo history or a daily copy of your memories still uses it.', 'Your Undo history or a daily copy of your memories still uses them.')} AllMyLife keeps about a month of daily copies, so try again after that.</p>` : ''}
        ${away ? `<p>${some(away, '', '')}Your Photos and Videos folder can’t be reached. Connect its drive, then try again.</p>` : ''}
        ${shared ? `<p>${some(shared, `Another ${thing} that stays uses the same file.`, `Other ${thing}s that stay use the same files.`)}</p>` : ''}
        ${file ? `<p>${some(file, 'Its file is open in another program, or it was changed or moved outside AllMyLife. If it’s open, close it there and try again.', 'Their files are open in another program, or they were changed or moved outside AllMyLife. If they’re open, close them there and try again.')}</p>` : ''}
        <div class="modal-actions"><span class="sp"></span><button type="button" class="btn primary" data-close>OK</button></div>`);
    }

    // ── the timeline
    async function placeOnTimeline(sel) {
      const go = sel.filter((e) => canPlace(e) && (!e.it.on_timeline || !S.data.settings.photosLayer));
      const nodate = sel.filter((e) => !e.src && !e.evs.length && !e.own).length;
      if (!go.length) return toast(nodate ? 'Set their date first: the timeline needs an exact day to put them on.' : 'They’re on your timeline already.');
      if (!(await change(`Place ${what(go)} on the timeline`, go.map((e) => ['set', e.id, 'on_timeline', 1]), { timeline: () => host.photosLayer(true) }))) return;
      selDone();
      daysChanged(true);
      const days = new Set(go.map((e) => new Date(e.t).toISOString().slice(0, 10))).size;
      toast(`Placed ${what(go)} on ${many(days, 'day', 'days')} of your timeline${nodate ? `. ${fmtInt(nodate)} ${nodate === 1 ? 'has' : 'have'} no exact day yet` : ''}`, undoIt);
    }
    async function offTimeline(sel) {
      const go = sel.filter((e) => e.it && (e.it.on_timeline || heldByDay(e)));
      if (!go.length) return;
      if (!(await change(`Take ${what(go)} off the timeline`, go.filter((e) => e.it.on_timeline).map((e) => ['set', e.id, 'on_timeline', 0]), { timeline: () => host.takeOffDays(go.map((e) => e.id)) }))) return;
      selDone();
      daysChanged(true);
      toast(`Took ${what(go)} off the timeline. ${they(go.length, 'stays', 'stay')} in your library.`, undoIt);
    }

    // ── memories
    // A memory can take pictures unless it is a country or an imported day (those hold what they brought).
    const canTake = (ev) => !!ev && !ev.source && !ev.photosDay && !isCountryLayer(layerById(ev.layerId));
    // The dates a new memory of these starts and ends on, for the form.
    function datesOf(use) {
      const dated = use.filter((e) => e.t !== Infinity);
      const day = (e) => e.ym || new Date(e.t).toISOString().slice(0, 10); // as exact as it is known: '1988', '1988-07' or a day
      const till = (e) => (e.ym ? ymEnd(e.ym) : e.t);
      let a = dated.length ? day(dated.reduce((m, e) => (e.t < m.t || (e.t === m.t && exactness(e) < exactness(m)) ? e : m))) : '';
      let b = dated.length ? day(dated.reduce((m, e) => (till(e) > till(m) ? e : m))) : '';
      if (b.startsWith(a)) b = a; // all of it within that year or month
      else if (a.startsWith(b)) a = b;
      return { start: a || undefined, end: b && b !== a ? b : undefined, kind: b && b !== a ? 'period' : undefined };
    }
    function newMemory(sel) {
      const use = sel.filter((e) => recOf(e));
      const copy = (e) => ({ ...recOf(e), id: uid() });
      const photos = use.filter((e) => !e.video).map(copy);
      const videos = use.filter((e) => e.video).map(copy);
      // One place for all of them: the memory happened there.
      const pl = use[0] && use[0].place;
      const same = pl && pl.name && pl.lat != null && use.every((e) => e.place && e.place.name === pl.name) ? { name: pl.name, lat: pl.lat, lon: pl.lon, cc: pl.cc || '' } : undefined;
      const big = !!W.one; // (from the viewer: the picks behind it stay)
      if (big) V.box.close();
      openEventForm(null, { ...datesOf(use), photos, videos, place: same }, null);
      if (!big) clearSel(); // done with them: the form has them now
      if (videos.length > DAY_VIDEOS) toast(`${many(videos.length - DAY_VIDEOS, 'video', 'videos')} didn’t fit: a memory holds at most ${fmtInt(DAY_VIDEOS)} videos`);
    }
    // Puts the picked pictures into a memory: { n } added, and { full } videos that didn't fit. It points at
    // the same library pictures: nothing is copied.
    function putInto(ev, sel) {
      const P = evPics(ev);
      const have = new Set([...P.photos, ...P.videos].map((x) => x.file));
      const fresh = sel.filter((e) => recOf(e) && !have.has(recOf(e).file));
      const photos = fresh.filter((e) => !e.video);
      const newVideos = fresh.filter((e) => e.video);
      const videos = newVideos.slice(0, Math.max(0, DAY_VIDEOS - P.videos.length));
      const full = newVideos.length - videos.length;
      if (!photos.length && !videos.length) return { n: 0, full };
      if (Pics.on && fresh.every((e) => e.it)) {
        ev.items = [...new Set([...(ev.items || []), ...photos.map((e) => e.id), ...videos.map((e) => e.id)])];
        if (!ev.solo && !P.noCover && !P.cover && evPics(ev).photos.length) ev.coverItem = evPics(ev).photos[0].id;
      } else {
        picsOpen(ev);
        ev.photos = [...(ev.photos || []), ...photos.map((e) => ({ ...recOf(e), id: uid() }))];
        if (videos.length) ev.videos = [...(ev.videos || []), ...videos.map((e) => ({ ...recOf(e), id: uid() }))];
        if (!ev.solo && !ev.noCover && !(ev.cover && ev.photos.some((p) => p.id === ev.cover)) && ev.photos.length) ev.cover = ev.photos[0].id;
      }
      ev.updatedAt = nowIso();
      return { n: photos.length + videos.length, full, list: [...photos, ...videos] };
    }
    function addDone(ev, sel, big) {
      const r = putInto(ev, sel);
      const most = `a memory holds at most ${fmtInt(DAY_VIDEOS)} videos`;
      if (!r.n) return toast(r.full ? `“${shortName(ev.title)}” has no room for more videos: ${most}.` : `“${shortName(ev.title)}” already has ${them(sel.length)}.`);
      const l = layerById(ev.layerId);
      if (l && !libOnly(ev)) l.hidden = false;
      if (!big) clearSel();
      commit(`Add ${what(r.list)} to “${shortName(ev.title)}”`);
      toast(`Added ${what(r.list)} to “${ev.title}”${r.full ? `. ${many(r.full, 'video', 'videos')} didn’t fit: ${most}` : ''}`, undoIt);
    }
    // "Add to a memory": a dialog that finds a memory by name.
    function addToMemory(sel) {
      const big = !!W.one; // (from the viewer: the picks behind it stay)
      pickMemory({
        title: `Add ${what(sel)} to a memory`, can: canTake, none: 'No memories can take photos yet.', note: 'Photos stay in the memories they’re in now too.',
        // (While it was open, a merge of duplicates may have put another version in the place of one.)
        pick: (ev) => {
          const { byId } = index();
          const now = [...new Set(sel.map((e) => Dupes.nowOf(e.id)))].map((id) => byId.get(id)).filter((e) => e && !(e.it && e.it.deleted_at));
          if (!now.length) return toast(`${sel.length === 1 ? 'It was' : 'They were'} deleted meanwhile, so nothing was added.`);
          addDone(ev, now, big);
        },
      });
    }
    const coverHost = (e) => (e ? e.ev || e.day : null);
    function useAsCover(e) {
      const ev = coverHost(e) && eventById(coverHost(e).id);
      const p = ev && evPics(ev).photos.find((x) => x.id === e.id || x.file === fileOf(e));
      if (!p) return;
      const name = titleFor(ev);
      host.coverChosen(ev.id);
      if (Pics.on) {
        ev.coverItem = e.id;
        delete ev.noCoverItem;
      } else {
        picsOpen(ev);
        ev.cover = p.id;
        ev.noCover = false;
      }
      ev.updatedAt = nowIso();
      clearSel();
      commit(`Change the photo of “${shortName(name)}”`);
      toast(`It’s now the cover of “${name}”`, undoIt);
    }
    async function takeOut(sel) {
      sel = sel.filter((e) => e.evs.length);
      const evs = [...new Set(sel.flatMap((e) => e.evs))];
      const n = sel.length;
      const where = evs.length === 1 ? `“${shortName(evs[0].title)}”` : many(evs.length, 'memory', 'memories');
      const imported = evs.some((e) => e.source);
      const stays = usable();
      const ok = await confirmBox(`Take ${what(sel)} out of ${where}?`, `${unseen(sel)}${they(n, 'leaves', 'leave')} ${evs.length === 1 ? 'that memory' : 'those memories'}${stays ? ` but ${n === 1 ? 'stays' : 'stay'} in your library` : ''}.${imported ? ' A later import won’t bring imported ones back to their day.' : ''}`, 'Take out');
      if (!ok) return;
      const files = new Set(sel.map(fileOf));
      let changed = 0;
      const emptied = new Set(); // imported days left with nothing
      let goneDays = 0; // days of pictures whose last posts went back to the posts day
      for (const e of evs) {
        const ev = eventById(e.id);
        if (!ev || ![...evPics(ev).photos, ...evPics(ev).videos].some((x) => files.has(x.file))) continue;
        const named = namedDay(ev);
        picsOpen(ev);
        const before = [...(ev.photos || []), ...(ev.videos || [])];
        changed++;
        const out = () => {
          ev.photos = (ev.photos || []).filter((p) => !files.has(p.file));
          if (ev.videos) {
            ev.videos = ev.videos.filter((v) => !files.has(v.file));
            if (!ev.videos.length) delete ev.videos;
          }
          if (ev.cover && !ev.photos.some((p) => p.id === ev.cover)) ev.cover = null;
          if (!ev.photos.length) ev.noCover = false;
          const goneIds = new Set(before.filter((x) => files.has(x.file)).map((x) => x.id));
          const lost = postsOf(ev).filter((p) => [...(p.photos || []), ...(p.videos || [])].some((id) => goneIds.has(id)));
          settleRemovedPictures(ev, before);
          // A post that was only these pictures has nothing left to show: it goes, and an import won't bring it back.
          // Only posts that lost pictures just now; a word, title, link, place or person of the post keeps it.
          const bare = lost.filter((p) => !(p.items || []).length && !(p.photos || []).length && !(p.videos || []).length && !postSays(p));
          if (bare.length) {
            ev.posts = ev.posts.filter((p) => !bare.includes(p));
            rememberRemoved('posts', bare.map((p) => p.key).filter(Boolean));
            if (!ev.posts.length) delete ev.posts;
          }
        };
        if (ev.source) followPosts(ev, out); // the day's words and title follow its posts
        else (out(), (ev.updatedAt = nowIso()));
        // Posts left without pictures go back to the platform's day of posts, as an import (and Edit post) does;
        // a day of pictures that has nothing else left goes with them.
        const L = window.LLImport;
        if (ev.source && L && L.unsortPhotoPosts && postsOf(ev).some((p) => !L.hasPics(p))) goneDays += L.unsortPhotoPosts(S.data, socialMode(), { uid, now: nowIso }, [ev]).removed;
        if (!S.data.events.includes(ev)) continue;
        // (Items still named are a kind only a newer AllMyLife knows: the day keeps them.)
        if (ev.source && !postsOf(ev).length && !(ev.items || []).length && !evPics(ev).photos.length && !evPics(ev).videos.length && !named && !dayHasYours(ev)) emptied.add(ev.id);
      }
      if (!changed) return;
      if (emptied.size) S.data.events = S.data.events.filter((e) => !emptied.has(e.id));
      clearSel();
      commit(`Take ${what(sel)} out of ${where}`);
      const g = emptied.size + goneDays;
      toast(`Took ${what(sel)} out of ${where}${g ? `. ${g === 1 ? 'A day' : `${g} days`} had nothing else, so ${g === 1 ? 'it’s' : 'they’re'} gone too` : ''}`, undoIt);
    }
    // Copies of the picked pictures, named by day and memory. The desktop app asks for a folder; the
    // browser version downloads them.
    async function saveCopies(sel) {
      const used = new Map();
      const safe = (s) => String(s).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, sel[0] && sel[0].doc ? 150 : 80) || 'Photo';
      const files = sel.filter(fileOf).map((e) => {
        const ext = (fileOf(e).match(/\.[a-z0-9]+$/i) || ['.jpg'])[0];
        const day = e.t !== Infinity ? e.ym || new Date(e.t).toISOString().slice(0, 10) : '';
        // A document keeps its own name.
        const base = safe(e.doc ? e.name : `${day ? `${day} ` : ''}${titleOf(e) || (e.place && e.place.name) || (e.video ? 'Video' : 'Photo')}`);
        const k = base.toLowerCase();
        const n = (used.get(k) || 0) + 1;
        used.set(k, n);
        return { file: fileOf(e), name: `${base}${n > 1 ? ` ${n}` : ''}${ext}` };
      });
      const desk = window.allmylifeDesktop && window.allmylifeDesktop.photos;
      if (desk) {
        const r = await desk.saveCopies(files);
        if (!r || r.canceled) return;
        if (r.error) return toast(`The copies couldn’t be saved: ${r.error}`);
        toast(`Saved ${many(r.saved, 'copy', 'copies')} to ${shortName(r.folderName || 'the folder')}${r.failed ? ` (${r.failed} couldn’t be copied)` : ''}`, { label: 'Show folder', fn: () => desk.showFolder() });
        return;
      }
      for (const f of files) {
        const a = document.createElement('a');
        // (An optimized photo comes as a JPEG, which every program opens: the server knows which those are.)
        a.href = photoUrl(f.file) + (f.file.startsWith('pv/') ? `?copy=${encodeURIComponent(f.name.replace(/\.[^.]*$/, ''))}` : '');
        a.download = f.name;
        document.body.append(a);
        a.click();
        a.remove();
        await new Promise((r) => setTimeout(r, 150));
      }
    }

    /*
     * To the other side, one or many: app.js says how many went and what stayed, and why. The folder or album they were in
     * stays behind. (An optimized photo is a smaller copy: a paper photographed to be read may be wanted at full size.)
     */
    async function changeSides(sel, toDocs) {
      if (W.busy) return;
      sel = inLib(sel);
      const small = toDocs ? sel.filter((e) => !e.video && /\.avif$/i.test(fileOf(e))).map((e) => e.id) : [];
      const r = await working((how) => (toDocs ? moveToDocs : moveToPhotos)(sel.map((e) => e.id), { how })).catch((err) => ({ moved: 0, text: `Nothing was moved: ${err.message}` }));
      if (r.failed) return; // (said already)
      if (r.moved) (selDone(), daysChanged());
      const n = small.filter((id) => isDoc(Lib.items.get(id))).length;
      toast(`${r.text}${n ? ` ${n === 1 ? (r.moved === 1 ? 'It’s a smaller copy: the full-size original is' : 'One is a smaller copy: its full-size original is') : `${n === r.moved ? 'They’re' : `${fmtInt(n)} are`} smaller copies: the full-size originals are`} where you imported ${them(n)} from.` : ''}`, r.moved ? undoIt : undefined);
    }

    // ─── the side panel: Tags, Set date taken, Set the place ───
    const side = () => (W.one ? V.side : $('[data-pw-side]', el));
    let sideKit = null; // { refresh, apply } of the open one
    let sideFrom = null; // the panel this one was opened from: back to it when done
    function openSide(k, focus = true, from = null) {
      W.side = k;
      sideFrom = from;
      const s = side();
      s.hidden = false;
      const [title, make] = { tags: ['People, place and tags', tagsPanel], date: [W.docs ? 'Set date' : 'Set date taken', datePanel], place: ['Set the place', placePanel] }[k];
      s.innerHTML = `<div class="pw-side-head"><h3 id="pwSideTitle">${title}</h3><button type="button" class="x" data-side-close aria-label="Close ${title}" title="Close (Esc)">×</button></div>${W.one || W.solo ? '' : '<p class="pw-side-n" data-side-n></p>'}<div class="pw-side-body" data-side-body></div>`;
      sideKit = make($('[data-side-body]', s), s);
      sideSays();
      sideRefresh();
      const f = $('[data-first]', s);
      if (f && focus) setTimeout(() => f.isConnected && f.focus(), 0);
    }
    const sideSays = () => (W.one ? V.box && V.box.say() : strip()); // which panel is open, on its button
    function closeSide() {
      if (!W.side) return;
      const had = side().contains(document.activeElement);
      const k = W.side;
      const solo = W.solo;
      W.side = W.solo = sideFrom = null;
      sideKit = null;
      side().hidden = true;
      side().innerHTML = '';
      sideSays();
      if (solo) return Docs.panelShut(k, had);
      const from = W.one ? 'more' : W.hidden.includes('details') ? 'more' : 'details';
      if (had) ($(`[data-act="${from}"]`, W.one ? big : el) || (W.one ? $('.lb-close', big) : list())).focus({ preventScroll: true });
    }
    // Cancel, in a panel opened from another one, goes back to that one; × closes it.
    const leaveSide = (t) => (sideFrom && t.closest('.pw-side-foot') ? openSide(sideFrom) : closeSide());
    // After its change was saved, a panel closes only itself: another may stand there by now, about something else.
    // was: what the panel was about when its change was asked for; the picks may be others by now.
    const about = () => W.one || W.solo || [...W.sel].join();
    const sideDone = (body, was) => body.isConnected && was === about() && (sideFrom ? openSide(sideFrom) : closeSide());
    function sideRefresh() {
      const sel = target();
      const n = $('[data-side-n]', side());
      if (n) n.textContent = `${what(sel)} selected`; // (the big view needs no count)
      if (sideKit) sideKit.refresh(sel);
    }
    const sideFoot = (verb, extra = '') => `<div class="pw-side-foot">${extra}<span class="sp"></span><button type="button" class="btn" data-side-close>Cancel</button><button type="button" class="btn primary" data-side-ok>${verb}</button></div>`;

    // ── people, a place and tags: one box for the three, and a line for each. Every change at once, as an Undo step of its own.
    // The people of the memories (and of the posts) a photo or document is in, who aren't tagged on it: only ever offered.
    function memIds(e) {
      const ids = new Set();
      for (const d of e.days || NONE) for (const id of d.people || NONE) ids.add(id);
      for (const ev of e.evs) {
        for (const id of ev.people || NONE) ids.add(id);
        for (const id of postFolk(ev).get(e.id) || NONE) ids.add(id);
      }
      if (ids.size && e.it) for (const id of e.it.people) ids.delete(id);
      return ids;
    }
    const memPeople = (e) => [...memIds(e)].map(personById).filter(Boolean);
    // What you use, most used first, counted once for each state of the library: stepping through photos asks again and again.
    const used = (k, make) => {
      const I = index();
      return (I.used = I.used || {})[k] || (I.used[k] = make());
    };
    const everything = () => [...index().items, ...docIndex().items];
    // The people of a memory's posts, by the picture they are about.
    function postFolk(ev) {
      const all = used('postFolk', () => new Map());
      if (all.has(ev)) return all.get(ev);
      const m = new Map();
      const posts = postsOf(ev).filter((p) => (p.people || []).length);
      const P = posts.length ? evPics(ev) : { photos: NONE, videos: NONE };
      const files = new Map([...P.photos, ...P.videos].map((x) => [x.id, x.file]));
      for (const post of posts) {
        const pp = postPics(ev, post);
        for (const id of [...pp.photos, ...pp.videos]) {
          // (By the id it has here: an older one goes by its file's name.)
          const k = index().byId.has(id) || !files.has(id) ? id : String(files.get(id)).split('.')[0];
          if (!m.has(k)) m.set(k, []);
          m.get(k).push(...post.people);
        }
      }
      all.set(ev, m);
      return m;
    }
    const usedTags = () => used('tags', () => {
      const m = new Map(allTags());
      for (const e of everything()) if (e.it) for (const t of e.it.tags) m.set(t, (m.get(t) || 0) + 1);
      return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    });
    const usedPeople = () => used('people', () => {
      const m = new Map();
      for (const ev of S.data.events) for (const id of evPeopleIds(ev)) m.set(id, (m.get(id) || 0) + 1);
      for (const e of everything()) for (const p of e.who) m.set(p.id, (m.get(p.id) || 0) + 1);
      return S.data.people.slice().sort((a, b) => (m.get(b.id) || 0) - (m.get(a.id) || 0) || a.name.localeCompare(b.name));
    });
    // (As the map names them: "Lisbon, Portugal". Before the map is loaded any name like it will do.)
    const isTown = (p) => {
      const [, land] = /, ([^,]+)$/.exec(p.name) || [];
      return !!land && (!getMap() || getMap().countries.some((x) => x.name === land && (!p.cc || x.cc === p.cc)));
    };
    const isCountry = (p) => !!getMap() && getMap().countries.some((x) => x.cc === p.cc && x.name === p.name); // (a photo far from any town has its country's name)
    // Two places can have one name. A town's photos lie all over it, so its name is one place; any other name is
    // another place from 1 km away. Of those of one name, `sub` tells them apart (tellApart).
    const usedPlaces = () => used('places', () => {
      const m = new Map(); // name -> [{ p, n, from, to, pins }]
      const loose = []; // a name with no spot on the map
      const add = (p, t) => {
        if (!p || !p.name) return;
        if (p.lat == null) return loose.push([p, t]);
        const near = isCountry(p) ? Infinity : isTown(p) ? 80 : 1;
        const all = m.get(p.name) || m.set(p.name, []).get(p.name);
        let x = all.find((y) => kmBetween(y.p.lat, y.p.lon, p.lat, p.lon) <= near);
        if (!x) all.push((x = { p, n: 0, from: Infinity, to: -Infinity }));
        count(x, t);
      };
      const count = (x, t) => {
        x.n++;
        if (Number.isFinite(t)) (x.from = Math.min(x.from, t)), (x.to = Math.max(x.to, t));
      };
      for (const ev of S.data.events) add(ev.place, ev.start ? extent(ev).a : NaN);
      for (const e of everything()) if (e.place && e.place.own) add(e.place, e.t);
      // (Those go with the one of their name that is used most.)
      for (const [p, t] of loose) {
        const all = m.get(p.name) || m.set(p.name, []).get(p.name);
        if (!all.length) all.push({ p, n: 0, from: Infinity, to: -Infinity });
        count(all.reduce((a, b) => (b.n > a.n ? b : a)), t);
      }
      // (The map says where they are: told apart better once it is loaded.)
      if (!getMap() && [...m.values()].some((all) => all.length > 1)) loadMap().then(() => (delete (index().used || {}).places, sideRefresh()), () => {});
      return [...m.values()].flatMap(tellApart).sort((a, b) => b.n - a.n)
        .map(({ p, sub }) => ({ name: p.name, lat: p.lat ?? null, lon: p.lon ?? null, cc: p.cc || '', sub }));
    });
    const yearsOf = (x) => {
      const [a, b] = [x.from, x.to].map((t) => (Number.isFinite(t) ? new Date(t).getUTCFullYear() : 0));
      return !a ? '' : a === b ? `${a}` : `${a}–${b}`;
    };
    // Of a town: the region it is in. Of any other name: its country, or the town it is near (short: a long one is cut off). Where that doesn't do, the years you used it, then how often.
    function tellApart(all) {
      if (all.length < 2) return all.map((x) => ({ ...x, sub: '' }));
      const differ = (list) => new Set(list).size === all.length;
      const towns = all.map(({ p }) => nearestTown(p.lat, p.lon) || []);
      const ways = [(t) => t[2] || '', (t) => (t[0] ? `near ${t[0]}` : ''), (t) => (t[0] ? `near ${t[0]}, ${t[2]}` : '')];
      const where = isTown(all[0].p) ? towns.map((t) => t[1] || '') : ways.map((f) => towns.map(f)).find((list, i) => i === 2 || differ(list));
      const when = all.map((x, i) => [where[i], yearsOf(x)].filter(Boolean).join(', '));
      const used = all.map((x, i) => [when[i], `used ${many(x.n, 'time', 'times')}`].filter(Boolean).join(', '));
      const spot = all.map(({ p }) => `${p.lat.toFixed(3)}, ${p.lon.toFixed(3)}`);
      const subs = [where, when, used, spot].find(differ) || spot;
      return all.map((x, i) => ({ ...x, sub: subs[i] }));
    }
    const placeOps = (sel, p) => sel.flatMap((e) => [['set', e.id, 'place', p && p.name], ['set', e.id, 'lat', p && p.lat], ['set', e.id, 'lon', p && p.lon], ['set', e.id, 'place_from', 'you']]);
    const pinOf = (it) => `${it.place || ''}|${it.lat ?? ''}|${it.lon ?? ''}`; // (two places can have one name)
    const hasPlace = (e) => !!e.it && (!!e.it.place || e.it.lat != null);
    async function setPlace(sel, p) {
      if (!sel.length || !(await change(p ? `Set the place of ${what(sel)}` : `Clear the place of ${what(sel)}`, placeOps(sel, p)))) return false;
      daysChanged();
      toast(p ? `Set the place of ${what(sel)} to ${p.name}` : `Cleared the place of ${what(sel)}`, undoIt);
      return true;
    }
    // Someone on these, by id, or someone new by name: made in the same Undo step. → false when nothing was changed,
    // null when it is asked who is meant. who.other: somebody else than those of that name, told apart by a word.
    async function tagPerson(who, on = target()) {
      const p = who.id ? personById(who.id) : null;
      if ((who.id && !p) || !on.length) return false; // (deleted since it was offered)
      const name = p ? p.name : cutTo(who.name, 60);
      // Someone of that name is there since: who is meant is asked, for the same pictures, wherever they are by then.
      const taken = () => !p && (who.other ? !!personByName(name) : namesakes(name).length > 0);
      const now = () => on.map((e) => index().byId.get(e.id) || docIndex().byId.get(e.id)).filter(Boolean);
      const ask = () => {
        askNamesake(name, { take: (x) => tagPerson({ id: x.id }, now()), add: (as) => tagPerson({ name: as, other: true }, now()) });
        return null;
      };
      // Asked late, once the library has answered: never over a form or a window opened meanwhile, only when that is closed.
      const inTheWay = () => !$('#modal').hidden || !$('#popover').hidden || !!document.querySelector('[data-ds-namein]');
      const askLate = () => {
        if (!inTheWay()) return ask();
        toast(`Someone called ${shortName(name)} was added meanwhile. You’ll be asked who you mean when this is closed.`);
        const wait = setInterval(() => {
          if (inTheWay()) return;
          clearInterval(wait);
          if (!now().length) return; // (what it was about is gone)
          if (taken()) ask();
          else tagPerson(who, now());
        }, 300);
        return null;
      };
      if (taken()) return ask();
      const sel = inLib(on).filter((e) => !p || !e.it.people.has(p.id));
      if (!sel.length) return toast(p ? `${p.name} is already on ${on.length === 1 ? 'it' : 'all of them'}` : 'These can’t have people'), !!p;
      const id = p ? p.id : uid();
      // (Deleted, or added elsewhere, while the library was being asked: then this is about nobody, or about them.)
      const r = await change(`Add ${name} to ${what(sel)}`, sel.map((e) => ['person', e.id, id, true]), p
        ? { still: () => !!personById(id) }
        : { still: () => !taken(), timeline: (d) => d.people.push({ id, name }) });
      if (r === null && taken()) return askLate();
      if (r) toast(`Added ${shortName(name)} to ${what(sel)}`, undoIt);
      return !!r;
    }
    async function untagPerson(id) {
      const p = personById(id);
      const sel = inLib(target()).filter((e) => e.it.people.has(id));
      if (p && sel.length && (await change(`Take ${p.name} off ${what(sel)}`, sel.map((e) => ['person', e.id, id, false])))) toast(`Took ${shortName(p.name)} off ${what(sel)}`, undoIt);
    }
    const ROWS = 60; // of people, or tags, in the panel
    function tagsPanel(body) {
      const docs = W.docs;
      body.innerHTML = `<div class="song-box pw-placeq">${ICON.plus}<input id="pwTag" type="text" data-first autocomplete="off" spellcheck="false" maxlength="60" aria-label="Add a person, a place or a tag" placeholder="Add a person, place or tag" role="combobox" aria-expanded="false" aria-autocomplete="list" aria-controls="pwHits"></div>
        <div class="pw-places pw-hits" id="pwHits" role="listbox" aria-label="People, places and tags" data-hits hidden></div>
        <div class="pw-lines" data-now></div>`;
      const inp = $('#pwTag', body);
      const box = $('[data-hits]', body);
      const now = $('[data-now]', body);
      let hits = [];
      let hi = 0;
      let byHand = false; // the marked one was chosen with the arrows
      let placeRows = new Map();
      // What the picked ones have: how many of them each person, tag and place is on.
      const tally = (sel) => {
        const T = { people: new Map(), tags: new Map(), places: new Map(), memory: new Map() };
        const add = (m, k) => m.set(k, (m.get(k) || 0) + 1);
        for (const e of sel) {
          if (!e.it) continue;
          for (const p of e.who) add(T.people, p);
          for (const t of e.it.tags) add(T.tags, t);
          if (hasPlace(e)) {
            const k = pinOf(e.it);
            const x = T.places.get(k) || T.places.set(k, { k, p: e.it.place ? { name: e.it.place, lat: e.it.lat ?? null, lon: e.it.lon ?? null } : null, words: placeWords(e) || 'A spot on the map', n: 0 }).get(k);
            x.n++;
          }
          if (sel.length <= 5000) for (const p of memPeople(e)) add(T.memory, p);
        }
        return T;
      };
      const share = (n, all) => (all === 1 ? '' : n === all ? 'on all' : `on ${fmtInt(n)} of ${fmtInt(all)}`);

      // ─ what fits what was typed, in three groups, then ways to use the words as they are
      const search = (again = false) => {
        const keyOf = (o) => o.key || o.label;
        const was = again === true ? hits[hi] : null; // (redrawn: the one marked stays marked)
        if (!was) byHand = false;
        const s = inp.value.trim();
        const onlyTags = s.startsWith('#');
        const sel = target();
        const w = norm(s).trim();
        const T = tally(sel);
        // name(x): what it is called, or the ways it can be.
        const best = (list, name, most) => list.map((x) => [Math.min(...[].concat(name(x)).map((t) => fitOf(t, w, s.replace(/^#/, '')))), x]).filter(([k]) => k < 9).sort((a, b) => a[0] - b[0]).slice(0, most).map(([fit, x]) => ({ fit, x }));
        const sub = (n) => (!n ? '' : n < sel.length ? share(n, sel.length) : sel.length === 1 ? 'already on it' : 'already on all');
        const groups = [];
        const news = []; // ways to use the words as they are, last
        let twins = 0; // how many people have the name that was typed
        if (s && !onlyTags) {
          const exact = namesakes(s);
          const like = namesakes(s, (x) => norm(x).trim()); // (“Jose” finds José too, as the search does)
          twins = exact.length || like.length; // (one written just like that is the one)
          const alike = new Set(like);
          const ppl = best([...new Set([...exact, ...like, ...usedPeople()])], (p) => (alike.has(p) ? [p.name, nameParts(p.name).base] : p.name), clamp(like.length, 4, ROWS)).map(({ fit, x }) => ({ fit, label: x.name, sub: sub(T.people.get(x)) || (T.memory.has(x) ? `in ${sel.length === 1 ? 'its memory' : 'their memories'}` : ''), icon: personAvatar(x, 'pw-av'), who: true, go: () => tagPerson({ id: x.id }) }));
          if (!exact.length) news.push({ label: `Add “${s}” as a new person`, icon: ICON.plus, make: true, go: () => tagPerson({ name: s }) });
          else news.push({ label: `Add another ${shortName(nameParts(exact[0].name).base)}…`, sub: 'someone else', icon: ICON.plus, make: true, go: () => another(s) });
          if (ppl.length) groups.push([like.length > ROWS ? `The ${ROWS} people you use most, of ${fmtInt(like.length)}` : 'People', ppl]);
          const others = sel.filter(hasPlace);
          const at = best(usedPlaces(), (p) => p.name, 4).map(({ fit, x }) => {
            // (Another place of the same name isn't this one: it would be replaced.)
            const same2 = others.filter((e) => e.it.place === x.name && (e.it.lat == null || (e.it.lat === x.lat && e.it.lon === x.lon))).length;
            const now2 = same2 === sel.length ? sub(same2) : others.length ? (sel.length === 1 ? `instead of ${shortName(placeWords(sel[0]) || 'the one it has')}` : `${fmtInt(others.length)} ${others.length === 1 ? 'has' : 'have'} a place now`) : '';
            return { fit, at: others.length ? 'over' : 'free', label: x.name, key: `${x.name}|${x.lat}|${x.lon}`, sub: [x.sub, now2].filter(Boolean).join(' · '), icon: ICON.place, go: () => setPlace(inLib(target()), x) };
          });
          news.push({ label: `Find “${s}” on the map…`, icon: ICON.find, make: true, go: () => findPlace(s) });
          if (at.length) groups.push(['Places', at]);
        }
        if (s) {
          const typed = cleanTag(s);
          const tg = best(usedTags(), ([t]) => t, 4).map(({ fit, x: [t] }) => ({ fit, label: `#${t}`, sub: sub(T.tags.get(t)), icon: ICON.tag, go: () => addTag(t) }));
          if (typed && !usedTags().some(([t]) => t.toLowerCase() === typed.toLowerCase())) news.push({ label: `Add #${typed} as a new tag`, icon: ICON.plus, make: true, tag: true, go: () => addTag(typed) });
          if (tg.length) groups.push(['Tags', tg]);
        }
        if (news.length) groups.push(['New', news]);
        hits = groups.flatMap(([, list]) => list);
        // Enter takes the one marked: what was typed exactly, else what begins that way, else a new tag.
        // Someone or a tag goes before a place, and a place that would replace another is only ever chosen by hand.
        const first = (f) => [(o) => !o.at, (o) => o.at === 'free'].map((ok) => hits.findIndex((o) => o.fit === f && ok(o))).find((i) => i >= 0) ?? -1;
        hi = [first(0), first(0.5), first(1), first(2), hits.findIndex((o) => o.tag), hits.findIndex((o) => !o.make && !o.at)].find((i) => i >= 0) ?? 0;
        if (twins > 1 && hits[hi] && hits[hi].who) hi = -1; // (which one is yours to say)
        // (Another of that name since: the first isn't taken for the one you mean, unless you chose it yourself.)
        const same = was && (byHand || twins < 2 || !was.who) ? hits.findIndex((o) => keyOf(o) === keyOf(was)) : -1;
        if (same >= 0) hi = same;
        else byHand = false;
        let i = -1;
        put(box, groups.map(([name, list]) => `<div role="group" aria-label="${name}"><h4 aria-hidden="true">${name}</h4>${list.map((o) => ((i += 1), `<button type="button" role="option" tabindex="-1" id="pwHit${i}" class="pw-place${o.make ? ' make' : ''}" data-hit="${i}">${o.icon}<span dir="auto">${esc(o.label)}</span><small dir="auto">${esc(o.sub || '')}</small></button>`)).join('')}</div>`).join(''));
        box.hidden = !hits.length;
        now.classList.toggle('typing', !!s);
        inp.setAttribute('aria-expanded', String(!!hits.length));
        markHit();
      };
      const markHit = () => {
        $$('[data-hit]', box).forEach((b, i) => {
          b.classList.toggle('hi', i === hi);
          b.setAttribute('aria-selected', String(i === hi));
          if (i === hi) b.scrollIntoView({ block: 'nearest' });
        });
        if (hits[hi]) inp.setAttribute('aria-activedescendant', `pwHit${hi}`);
        else inp.removeAttribute('aria-activedescendant');
      };
      const take = async (o) => {
        if (!o || W.busy) return;
        const s = inp.value;
        const was = about();
        inp.value = '';
        search();
        const ok = await o.go();
        // Not changed: the words are back, unless something else was typed or opened meanwhile.
        if (ok === false && body.isConnected && !inp.value && was === about()) (inp.value = s), search();
        if (ok !== null && body.isConnected && (body.contains(document.activeElement) || document.activeElement === document.body)) inp.focus();
      };
      // Someone else with a name that is taken: asked what tells them apart, for the ones picked when it was asked.
      const another = (s) => {
        const on = target();
        askNamesake(s, { take: (p) => tagPerson({ id: p.id }, on), add: (name) => tagPerson({ name, other: true }, on) });
        return null;
      };
      const findPlace = (s = '') => {
        openSide('place', true, 'tags');
        const q = $('[data-q]', side());
        if (q && s) (q.value = s), q.dispatchEvent(new Event('input'));
        return null;
      };
      const addTag = async (t) => {
        const sel = inLib(target()).filter((e) => !e.it.tags.has(t));
        if (!sel.length) return toast(`${target().length === 1 ? 'It already has' : 'They all have'} #${t}`), true;
        const ok = await change(`Tag ${what(sel)} #${t}`, sel.map((e) => ['tag', e.id, t, true]));
        if (ok) toast(`Added #${t} to ${what(sel)}`, undoIt);
        return !!ok;
      };
      const dropTag = async (t) => {
        const sel = inLib(target()).filter((e) => e.it.tags.has(t));
        if (sel.length && (await change(`Remove #${t} from ${what(sel)}`, sel.map((e) => ['tag', e.id, t, false])))) toast(`Removed #${t} from ${what(sel)}`, undoIt);
      };

      // ─ what they have, a line for each of the three, with a few to add
      const lines = (sel) => {
        const T = tally(sel);
        placeRows = T.places;
        const all = sel.length;
        const byMost = (m, name) => [...m].sort((a, b) => b[1] - a[1] || name(a[0]).localeCompare(name(b[0])));
        const row = (icon, label, n, k, key, drop, every = 'Add to all') => `<li>${icon}<div><b dir="auto" title="${esc(label)}">${esc(label)}</b><span>${share(n, all)}</span></div>${n < all && every ? `<button type="button" class="link-btn" data-${k}-all="${esc(key)}" data-k="${k}a:${esc(key)}" aria-label="${every}: ${esc(label)}">${every}</button>` : ''}<button type="button" class="x" data-${k}-drop="${esc(key || '')}" data-k="${k}d:${esc(key || '')}" aria-label="${drop} ${esc(label)}${n < all ? ` (on ${fmtInt(n)})` : ''}" title="${drop} ${esc(label)}${all === 1 ? '' : n === all ? `: from all ${fmtInt(n)}` : `: from the ${n === 1 ? 'one that has it' : `${fmtInt(n)} that have it`}`}">×</button></li>`;
        const chip = (k, key, label, icon = '') => `<button type="button" class="chip" data-${k}-put="${esc(key)}" data-k="${k}p:${esc(key)}" title="Add ${esc(label)}">${ICON.plus}${icon}<span dir="auto">${esc(label)}</span></button>`;
        const chips = (list, words = '') => (list.length ? `<div class="pw-more">${words ? `<p>${words}</p>` : ''}<div class="pw-chips">${list.join('')}</div></div>` : '');
        const part = (name, act, html) => `<section aria-label="${name}"><h4><span>${name}</span>${act}</h4>${html}</section>`;

        const folk = byMost(T.people, (p) => p.name);

        const fromMem = byMost(T.memory, (p) => p.name).map(([p]) => p).filter((p) => !T.people.has(p)).slice(0, 6);
        const more = usedPeople().filter((p) => !T.people.has(p) && !fromMem.includes(p)).slice(0, fromMem.length ? 3 : 5);
        const face = (p) => chip('person', p.id, p.name, personAvatar(p, 'pw-av'));
        const nothing = (words) => `<p class="pw-hint">${words}</p>`;
        const rest = (n) => (n > ROWS ? nothing(`and ${fmtInt(n - ROWS)} more. Select fewer to see them all.`) : '');
        const people = (folk.length ? `<ul class="pw-tags">${folk.slice(0, ROWS).map(([p, n]) => row(personAvatar(p, 'pw-av'), p.name, n, 'person', p.id, 'Take off')).join('')}</ul>${rest(folk.length)}` : S.data.people.length ? nothing('No one tagged') : '')
          + chips(fromMem.map(face), `From ${all === 1 ? 'its memory' : 'their memories'}, not tagged here:`)
          + chips(more.map(face), fromMem.length ? 'Other people:' : '')
          + (S.data.people.length ? '' : '<p class="pw-hint">Type a name above to add someone.</p>');

        const places = [...T.places.values()].sort((a, b) => b.n - a.n);
        const e1 = all === 1 ? sel[0] : null;
        const lent = e1 && e1.place && !e1.place.own && e1.place.name; // (its memory's)
        const place = (places.length ? `<ul class="pw-tags">${places.slice(0, 4).map((x) => row(ICON.place, x.words, x.n, 'place', x.k, 'Clear', x.p ? 'Use for all' : '')).join('')}</ul>${places.length > 4 ? `<p class="pw-hint">and ${many(places.length - 4, 'other place', 'other places')}</p>` : ''}` : '')
          + (lent ? `<p class="pw-lent"><span>From its memory:</span> <bdi>${esc(placeWords(e1))}</bdi></p>` : '')
          + (docs ? `<p class="pw-hint">The place ${all === 1 ? 'it’s' : 'they’re'} about. Documents aren’t shown on your map.</p>` : places.length || lent ? '' : nothing('No place'));
        const setIt = `<button type="button" class="link-btn" data-find-place data-k="findplace">${places.length ? 'Change' : 'Set a place'}</button>`;

        const tg = byMost(T.tags, (t) => t);
        const tags = (tg.length ? `<ul class="pw-tags">${tg.slice(0, ROWS).map(([t, n]) => row(ICON.tag, `#${t}`, n, 'tag', t, 'Remove')).join('')}</ul>${rest(tg.length)}` : usedTags().length ? nothing('No tags') : '')
          + chips(usedTags().filter(([t]) => !T.tags.has(t)).slice(0, 6).map(([t]) => chip('tag', t, `#${t}`)))
          + (tg.length || usedTags().length ? '' : '<p class="pw-hint">No tags yet. Type a word above.</p>');
        const held = now.contains(document.activeElement);
        put(now, part('People', '', people) + part('Place', setIt, place) + part('Tags', '', tags));
        if (held && !now.contains(document.activeElement)) inp.focus(); // (its button went with the change)
      };

      inp.addEventListener('input', () => search());
      inp.addEventListener('keydown', (e) => {
        if (e.isComposing) return;
        if (e.key === 'Enter' && hi < 0 && hits.length) (e.preventDefault(), (hi = 0), (byHand = true), markHit());
        else if (e.key === 'Enter') (e.preventDefault(), take(hits[hi]));
        else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && hits.length) {
          e.preventDefault();
          hi = (hi + (e.key === 'ArrowDown' ? 1 : hits.length - (hi < 0 ? 0 : 1))) % hits.length;
          byHand = true;
          markHit();
        } else if (e.key === 'Escape' && inp.value) {
          e.preventDefault();
          e.stopPropagation(); // (first the words, then the panel)
          inp.value = '';
          search();
        }
      });
      box.addEventListener('pointerdown', (e) => e.preventDefault()); // the box keeps the keyboard
      body.addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        const d = b.dataset;
        if (d.hit) take(hits[+d.hit]);
        else if (d.personPut || d.personAll) tagPerson({ id: d.personPut || d.personAll });
        else if (d.personDrop) untagPerson(d.personDrop);
        else if (d.tagPut || d.tagAll) addTag(d.tagPut || d.tagAll);
        else if (d.tagDrop) dropTag(d.tagDrop);
        else if (d.placeAll) setPlace(inLib(target()).filter((x) => pinOf(x.it) !== d.placeAll), placeRows.get(d.placeAll).p);
        else if (d.placeDrop) setPlace(inLib(target()).filter((x) => pinOf(x.it) === d.placeDrop), null);
        else if (b.hasAttribute('data-find-place')) findPlace();
      });
      return { refresh: (sel) => (lines(sel), inp.value && search(true)) };
    }

    // Set date taken: a day, and a time if you like. It wins over anything the file says.
    // Drawn again when others are picked or their dates change under it (Undo): only what was typed stays (kept).
    let kept = null; // { date: { y, m, d } | null, time: '11:30' | null, tick }
    function datePanel(body) {
      const old = kept || {};
      kept = null;
      const sel0 = inLib(target());
      // (In an order of their own: another date moves them about.)
      const idsOf = (sel) => sel.map((e) => e.id).sort().join(' ');
      const datesOf = (sel) => sel.map((e) => (e.it ? `${e.id}|${e.it.taken || ''}|${e.it.taken_ym || ''}|${e.it.taken_off ?? ''}` : '')).sort().join(' ');
      const ids0 = idsOf(target());
      const dates0 = datesOf(target());
      const typed = { date: !!old.date, time: old.time != null }; // by hand
      let going = false; // its own change is on its way
      const docs = !!sel0[0] && !!sel0[0].doc; // a paper has a day, no time, and no day of the timeline
      const e0 = sel0.length === 1 ? sel0[0] : null;
      const has = e0 && e0.own ? new Date(e0.t) : null;
      const part = e0 && e0.part ? e0.part.split('-').map(Number) : null;
      const clock = has && e0.it.taken && e0.it.taken.length > 10 ? e0.it.taken.slice(11, 16) : '';
      body.innerHTML = `<fieldset class="pw-dates"><legend class="pw-lbl">Date</legend>${dateInputs('pw', old.date || (has ? { y: has.getUTCFullYear(), m: has.getUTCMonth() + 1, d: has.getUTCDate() } : part ? { y: part[0], m: part[1] || 0, d: 0 } : null), true)}<p class="pw-hint">Only know the year? That’s enough.</p></fieldset>
        <div data-clock${docs ? ' hidden' : ''}><label class="pw-lbl" for="pwTime">Time (optional)</label><input id="pwTime" type="time" value="${esc(typed.time ? old.time : clock)}"></div>
        <p class="pw-hint" data-part hidden></p>
        <label class="pw-check" data-show hidden><input type="checkbox"><span><b></b><small></small></span></label>
        <p class="pw-err" data-err role="alert" hidden></p><p class="pw-hint" data-facts></p>${sideFoot('Set date', docs ? '<button type="button" class="link-btn" data-clear-date hidden>Clear date</button>' : '')}`;
      wireDateRow(body, 'pw');
      $('[name="pwy"]', body).setAttribute('data-first', '');
      const err = $('[data-err]', body);
      const say = (t) => ((err.textContent = t), (err.hidden = !t));
      // One in no memory can go on its day of the timeline too: asked here, never done without a word. Ticked by itself
      // for those that had no date, where photos are on the timeline already; one you keep off it stays off.
      const canShow = (sel) => (docs ? NONE : sel.filter((e) => canPlace(e) || (e.it && !e.src && !e.evs.length)).filter((e) => !onDay(e) || !S.data.settings.photosLayer));
      let ticked = old.tick ?? null; // what you chose; until then, what fits the picked ones
      const showBox = $('[data-show]', body);
      const tickIt = (sel, half) => {
        const go = half ? NONE : canShow(sel);
        showBox.hidden = !go.length;
        $('b', showBox).textContent = `Also show ${them(sel.length)} on the timeline`;
        $('small', showBox).textContent = go.length === sel.length ? '' : `${fmtInt(go.length)} that ${go.length === 1 ? 'isn’t' : 'aren’t'} there and in no memory`;
        $('input', showBox).checked = ticked === null ? !!S.data.settings.photosLayer && go.every((e) => !e.own && !e.part) : ticked;
      };
      $('input', showBox).addEventListener('input', (e) => (ticked = e.target.checked)); // (before the panel’s own look at every input)
      // Without a day there is no time either, and no day of the timeline to be on.
      const parts = () => {
        const s = readDate(body, 'pw').s || '';
        const half = s.length === 4 || s.length === 7;
        $('[data-clock]', body).hidden = half || docs;
        tickIt(inLib(target()), half);
        const p = $('[data-part]', body);
        p.hidden = !half;
        p.textContent = half ? `${target().length === 1 ? 'It shows' : 'They show'} under ${s.length === 4 ? s : `${MONTHS_LONG[s.slice(5) - 1]} ${s.slice(0, 4)}`} in your library${docs ? '' : ', but not on a day of your timeline'}.` : '';
      };
      const byHand = (e) => {
        if (e.target.closest('.pw-dates')) typed.date = true;
        if (e.target.closest('[data-clock]')) typed.time = true;
      };
      body.addEventListener('input', (e) => (byHand(e), say(''), parts(), sideRefresh()));
      body.addEventListener('change', (e) => (byHand(e), parts(), sideRefresh())); // (Today says only this)
      parts();
      const apply = async () => {
        const r = readDate(body, 'pw');
        if (r.err || !r.s) {
          say(r.err || (r.part ? 'Add the year too: a month or day can’t be kept without it.' : 'Add the year. The month and the day are optional.'));
          return $('[name="pwy"]', body).focus();
        }
        // The time only when it was typed, then exactly that one; without one a picture that knows its time of day keeps it.
        const time = r.s.length === 10 && typed.time && !docs ? $('#pwTime', body).value : null;
        const byDate = typed.date;
        const sel = inLib(target());
        if (!sel.length) return;
        const onLayer = !!S.data.settings.photosLayer;
        const show = r.s.length === 10 && !showBox.hidden && $('input', showBox).checked;
        let left = 0; // off their day of the timeline
        let put1 = new Set(show ? canShow(sel).map((e) => e.id) : []); // onto it
        let said = r.s;
        // All of it is asked for when it is this change's turn: an Undo on its way may bring back another date, or the time one
        // of them keeps, or delete one again. The date shown is only used when it was typed; else each has its own.
        const live = () => sel.map((e) => Lib.items.get(e.id)).filter((it) => it && !it.absent && !it.deleted_at && it.state !== 'gone');
        const dateOf = (it) => (byDate ? r.s : (it.taken || '').slice(0, 10) || it.taken_ym || '');
        const ready = () => live().filter((it) => dateOf(it).length === 10 || (!time && dateOf(it))); // (a time needs a day)
        const make = () => {
          const ops = [];
          left = 0;
          const its = ready();
          if (show) put1 = new Set(canShow(its.map((it) => index().byId.get(it.id)).filter(Boolean)).map((e) => e.id));
          if (its.length) said = dateOf(its[0]);
          for (const it of its) {
            const s = dateOf(it);
            const whole = s.length === 10;
            const had = (it.taken || '').slice(10);
            // (An empty box over several: they keep the times they have, as it says there.)
            const keep = time === null || (time ? had.slice(1, 6) === time : sel.length > 1);
            if (docs) ops.push(['set', it.id, 'taken', whole ? s : null], ['set', it.id, 'taken_ym', whole ? null : s], ['set', it.id, 'taken_off', null]);
            else if (whole) ops.push(['set', it.id, 'taken', s + (keep ? had : time ? `T${time}` : '')], ['set', it.id, 'taken_ym', null]);
            else {
              if (it.taken && it.on_timeline && onLayer) left++;
              ops.push(['set', it.id, 'taken', null], ['set', it.id, 'taken_ym', s]);
            }
            ops.push(['set', it.id, 'taken_from', 'you'], ['set', it.id, 'taken_sure', 1]);
            if (docs) continue;
            if (it.taken_off && (!keep || !whole)) ops.push(['set', it.id, 'taken_off', null]);
            if (put1.has(it.id)) ops.push(['set', it.id, 'on_timeline', 1]);
            // (Put there once, then without a date for a while: unticked, it doesn't come back by itself.)
            else if (whole && it.on_timeline && !it.taken) ops.push(['set', it.id, 'on_timeline', 0]);
          }
          return ops;
        };
        const was = about();
        const inIt = () => JSON.stringify([...$$('.pw-dates input, .pw-dates select, #pwTime', body).map((x) => x.value), ticked]);
        const before = inIt();
        going = true;
        // (The layer is made only when there is none, also when it went while this waited.)
        const ok = await change(`Set the date of ${what(sel)}`, make, { most: sel.length * 6, still: () => ready().length > 0, ...(show ? { timeline: () => put1.size && host.photosLayer(true) } : {}) });
        going = false;
        if (ok === null && !ready().length) toast(live().length ? 'Nothing was set: a time needs a date, and there is none any more.' : `Nothing was set: ${sel.length === 1 ? 'it was' : 'they were'} deleted meanwhile.`);
        if (!ok) return body.isConnected && sideRefresh(); // (what changed under it meanwhile)
        if (body.isConnected && inIt() !== before) sideRefresh(); // (typed on meanwhile: that isn't saved yet, so it stays)
        else sideDone(body, was); // they stay picked: their place or an album may be next
        daysChanged(true);
        toast(`Set the date of ${what(sel)} to ${fmtD(said)}${left ? `. ${left === sel.length ? they(left, 'isn’t', 'aren’t') : `${fmtInt(left)} ${left === 1 ? 'isn’t' : 'aren’t'}`} on a day of your timeline any more` : ''}${put1.size ? `. ${put1.size === sel.length ? they(put1.size, 'is', 'are') : `${fmtInt(put1.size)} ${put1.size === 1 ? 'is' : 'are'}`} on your timeline now` : ''}`, undoIt);
      };
      $('[data-side-ok]', body).addEventListener('click', apply);
      // (From you: so the file's own date doesn't come back by itself.)
      if (docs) $('[data-clear-date]', body).addEventListener('click', async () => {
        const sel = inLib(target()).filter((e) => e.own || e.part);
        const was = about();
        if (!sel.length || !(await change(`Clear the date of ${what(sel)}`, sel.flatMap((e) => [['set', e.id, 'taken', null], ['set', e.id, 'taken_ym', null], ['set', e.id, 'taken_off', null], ['set', e.id, 'taken_from', 'you'], ['set', e.id, 'taken_sure', null]])))) return;
        sideDone(body, was);
        toast(`Cleared the date of ${what(sel)}`, undoIt);
      });
      body.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && e.target.matches('input')) (e.preventDefault(), apply());
      });
      return {
        refresh: (sel) => {
          // Others picked, or another date under it: what stands here is about the ones before, but for what was typed.
          const others = idsOf(sel) !== ids0;
          if (others || (!going && datesOf(sel) !== dates0)) {
            const v = (n) => $(`[name="pw${n}"]`, body).value;
            kept = { date: typed.date ? { y: v('y'), m: Number(v('m')), d: Number(v('d')) } : null, time: typed.time ? $('#pwTime', body).value : null, tick: others ? null : ticked };
            const at = body.contains(document.activeElement) && document.activeElement;
            const sel1 = at && (at.name ? `[name="${at.name}"]` : at.id ? `#${at.id}` : at.matches('[data-side-ok]') ? '[data-side-ok]' : '[data-first]');
            openSide('date', false, sideFrom);
            if (sel1) ($(sel1, side()) || $('[data-first]', side())).focus({ preventScroll: true });
            return;
          }
          const with0 = sel.filter((e) => e.own || e.part).length;
          const clocks = sel.filter((e) => e.it && e.it.taken && e.it.taken.length > 10).length;
          const n = sel.length;
          const facts = n === 1
            ? (with0 ? (docs ? `Its date is ${whenOf(sel[0])} now.` : `Taken ${whenOf(sel[0])} until now.`) : 'It had no date of its own until now.')
            : `${with0 === 0 ? 'None had a date of its own until now.' : with0 === n ? 'They all have a date already, and it will change.' : `${fmtInt(n - with0)} ${n - with0 === 1 ? 'has' : 'have'} no date yet. ${fmtInt(with0)} ${with0 === 1 ? 'has one already, and it' : 'have one already, and it'} will change.`}${clocks && n > 1 && !$('[data-clock]', body).hidden ? ' Leave the time empty to keep the times they have.' : ''}`;
          $('[data-facts]', body).textContent = facts;
          parts();
          if (docs) $('[data-clear-date]', body).hidden = !with0;
        },
      };
    }

    // Set the place: find a town or country, or click the map. The pin shows before anything changes.
    function placePanel(body) {
      let chosen = null; // { name, lat, lon, cc }
      let hits = [];
      let hi = -1;
      body.innerHTML = `<div class="song-box pw-placeq">${ICON.find}<input type="search" data-first data-q aria-label="Find a place" placeholder="A town or country, e.g. Lisbon" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls="pwPlaces"></div>
        <div class="pw-places" id="pwPlaces" role="listbox" aria-label="Places" data-hits></div>
        <div class="pw-map" data-map><p class="pw-hint">Opening the map…</p></div>
        <p class="pw-hint" data-facts></p>${sideFoot('Set place', '<button type="button" class="link-btn" data-clear-place hidden>Clear the place</button>')}`;
      const q = $('[data-q]', body);
      const box = $('[data-hits]', body);
      const ok = $('[data-side-ok]', body);
      ok.disabled = true;
      let map = null;
      const usual = () => usedPlaces().filter((p) => p.lat != null).slice(0, 4).map((p) => ({ place: p, label: p.name, sub: p.sub }));
      const rows = () => {
        const s = q.value.trim();
        if (chosen && s === chosen.name) hits = [{ place: chosen, label: chosen.name, sub: '' }];
        else if (!s) hits = usual();
        else {
          hits = searchPlaces(s).slice(0, 5).map((o) => ({ place: o.place, label: o.place.name.split(',')[0], sub: o.sub }));
          hits.push({ place: { name: s.slice(0, 120), lat: null, lon: null, cc: '' }, label: `Use “${s}” as it is`, sub: 'not on the map', free: true });
        }
        if (hi >= hits.length) hi = -1;
        put(box, `${!s && hits.length ? '<h4>Places you use</h4>' : ''}${hits.map((o, i) => {
          const on = !!chosen && chosen.name === o.place.name && chosen.lat === o.place.lat;
          return `<button type="button" role="option" id="pwPlace${i}" class="pw-place${i === hi ? ' hi' : ''}${on ? ' on' : ''}" data-i="${i}" aria-selected="${hi < 0 ? on : i === hi}">${o.free ? ICON.plus : ICON.place}<span dir="auto">${esc(o.label)}</span><small>${esc(o.sub || '')}</small></button>`;
        }).join('')}`);
        if (hi >= 0) q.setAttribute('aria-activedescendant', `pwPlace${hi}`);
        else q.removeAttribute('aria-activedescendant');
        ok.disabled = !chosen && hi < 0; // (the line the arrows are on counts)
      };
      const choose = (p, typed = true) => {
        chosen = p;
        hi = -1;
        ok.disabled = !p;
        if (p && typed) q.value = p.name;
        rows();
        if (map) map.show(p);
      };
      q.addEventListener('input', () => {
        hi = -1;
        if (chosen) (chosen = null), (ok.disabled = true), map && map.show(null);
        rows();
      });
      q.addEventListener('keydown', (e) => {
        if (e.isComposing) return;
        if (e.key === 'Enter') {
          e.preventDefault();
          if (hi >= 0 || !chosen) return hits.length && choose(hits[Math.max(0, hi)].place);
          return apply();
        }
        if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && hits.length) {
          e.preventDefault();
          hi = (hi + (e.key === 'ArrowDown' ? 1 : hits.length - (hi < 0 ? 0 : 1)) + hits.length) % hits.length;
          rows();
          if (map && !chosen) map.show(hits[hi].place); // where it is, before it's chosen
        }
      });
      box.addEventListener('click', (e) => {
        const b = e.target.closest('[data-i]');
        if (b) choose(hits[+b.dataset.i].place);
      });
      const apply = async () => {
        if (hi >= 0) choose(hits[hi].place);
        if (!chosen) return;
        const was = about();
        if (await setPlace(inLib(target()), chosen)) sideDone(body, was); // they stay picked
      };
      ok.addEventListener('click', apply);
      $('[data-clear-place]', body).addEventListener('click', async () => {
        const was = about();
        if (await setPlace(inLib(target()).filter(hasPlace), null)) sideDone(body, was);
      });
      const sel1 = target();
      const first = sel1[0] && sel1[0].place;
      loadMap().then(() => {
        if (!body.isConnected) return;
        map = smallMap($('[data-map]', body), (p) => choose(p));
        rows();
        // All in one place already: the map starts there.
        if (first && first.lat != null && sel1.every((e) => e.place && e.place.name === first.name)) map.look(first.lat, first.lon, 60);
        if (chosen) map.show(chosen);
      }, () => {
        if (body.isConnected) $('[data-map]', body).innerHTML = '<p class="pw-hint">The map couldn’t be opened. You can still type a place.</p>';
      });
      rows();
      return {
        refresh: (sel) => {
          const own = sel.filter((e) => e.place && e.place.own).length;
          $('[data-clear-place]', body).hidden = !own;
          const n = sel.length;
          $('[data-facts]', body).textContent = own ? (n === 1 ? `It’s at ${placeWords(sel[0]) || 'a spot on the map'} now.` : `${own === n ? 'They all have' : `${fmtInt(own)} ${own === 1 ? 'has' : 'have'}`} a place already, and it will change.`) : '';
        },
      };
    }
    // A small map: the land, the biggest towns in view, one pin. Drag to move, scroll to zoom, click to pin.
    function smallMap(node, onPick) {
      const M = getMap();
      const ratio = () => (node.clientHeight || 260) / (node.clientWidth || 340);
      let view = { x: 0, y: 0, w: MAP_W };
      let pin = null;
      node.innerHTML = `<svg class="map-svg" role="img" aria-label="Map. Click it to set the place"><rect class="m-sea" x="-3000" y="-3000" width="7000" height="7000"/><g class="m-land">${M.countries.map((c) => `<path d="${c.d}"/>`).join('')}</g><g data-over></g></svg>
        <div class="pw-zoom"><button type="button" class="btn icon" data-z="0.5" aria-label="Zoom in" title="Zoom in">${ICON.plus}</button><button type="button" class="btn icon" data-z="2" aria-label="Zoom out" title="Zoom out">${ico('<path d="M5 10h10"/>')}</button></div>`;
      const svg = $('svg', node);
      const over = $('[data-over]', node);
      const set = (v) => {
        const w = clamp(v.w, 5, MAP_W);
        const h = w * ratio();
        view = { w, h, x: clamp(v.x, -w * 0.4, MAP_W - w * 0.6), y: clamp(v.y, -h * 0.4, MAP_H - h * 0.6) };
        svg.setAttribute('viewBox', `${view.x} ${view.y} ${w} ${h}`);
        paint();
      };
      const px = () => view.w / (node.clientWidth || 340); // one real pixel
      function paint() {
        const s = px();
        let html = '';
        // The biggest towns in view that don't sit on each other's names.
        const spots2 = [];
        if (view.w < 420) {
          const [lonA, latA] = fromMap(Math.max(1, view.x), Math.max(1, view.y)) || [-180, 90];
          const [lonB, latB] = fromMap(Math.min(MAP_W - 1, view.x + view.w), Math.min(MAP_H - 1, view.y + view.h)) || [180, -90];
          const [l1, l2] = [Math.min(lonA, lonB) - 5, Math.max(lonA, lonB) + 5];
          const [a1, a2] = [Math.min(latA, latB) - 2, Math.max(latA, latB) + 2];
          for (const q of M.places) {
            if (spots2.length >= 9) break;
            if (q[8] || !(q[4] >= a1 && q[4] <= a2 && q[5] >= l1 && q[5] <= l2)) continue;
            const [X, Y] = toMap(q[5], q[4]);
            if (X < view.x + 8 * s || X > view.x + view.w - 60 * s || Y < view.y + 14 * s || Y > view.y + view.h - 8 * s) continue;
            if (spots2.some((o) => Math.abs(o.Y - Y) < 18 * s && Math.abs(o.X - X) < 88 * s)) continue;
            if (pin && Math.abs(pin.X - X) < 60 * s && Math.abs(pin.Y - Y) < 34 * s) continue;
            spots2.push({ X, Y, name: q[0] });
          }
        }
        for (const o of spots2) html += `<circle class="m-town" cx="${o.X}" cy="${o.Y}" r="${2.2 * s}"/><text class="m-name" x="${o.X + 6 * s}" y="${o.Y + 4 * s}" font-size="${12 * s}" stroke-width="${3 * s}">${esc(o.name)}</text>`;
        if (pin) html += `<g class="m-pinned" transform="translate(${pin.X} ${pin.Y}) scale(${s * 1.7})"><path d="M0 0s-7.4-6.6-7.4-12.6a7.4 7.4 0 0 1 14.8 0C7.4-6.6 0 0 0 0z"/><circle cx="0" cy="-12.6" r="2.7"/></g><text class="m-name on" x="${pin.X}" y="${pin.Y + 17 * s}" font-size="${13 * s}" stroke-width="${3.5 * s}" text-anchor="middle">${esc(pin.name)}</text>`;
        over.innerHTML = html;
      }
      const at = (e) => {
        const r = svg.getBoundingClientRect();
        return [view.x + ((e.clientX - r.left) / r.width) * view.w, view.y + ((e.clientY - r.top) / r.height) * view.h];
      };
      svg.addEventListener('wheel', (e) => {
        e.preventDefault();
        const [X, Y] = at(e);
        const f = e.deltaY > 0 ? 1.25 : 0.8;
        const w = clamp(view.w * f, 5, MAP_W);
        const k = w / view.w;
        set({ x: X - (X - view.x) * k, y: Y - (Y - view.y) * k, w });
      }, { passive: false });
      let drag2 = null;
      svg.addEventListener('pointerdown', (e) => {
        drag2 = { x: e.clientX, y: e.clientY, view: { ...view }, moved: false };
        svg.setPointerCapture(e.pointerId);
      });
      svg.addEventListener('pointermove', (e) => {
        if (!drag2) return;
        const dx = e.clientX - drag2.x;
        const dy = e.clientY - drag2.y;
        if (!drag2.moved && Math.hypot(dx, dy) < 4) return;
        drag2.moved = true;
        svg.classList.add('panning');
        set({ x: drag2.view.x - dx * px(), y: drag2.view.y - dy * px(), w: view.w });
      });
      svg.addEventListener('pointerup', async (e) => {
        const d = drag2;
        drag2 = null;
        svg.classList.remove('panning');
        if (!d || d.moved) return;
        const ll = fromMap(...at(e));
        if (!ll || !Number.isFinite(ll[0]) || Math.abs(ll[1]) > 90 || Math.abs(ll[0]) > 180) return;
        onPick(await nearestPlace(ll[1], ll[0]));
      });
      node.addEventListener('click', (e) => {
        const b = e.target.closest('[data-z]');
        if (!b) return;
        const w = clamp(view.w * +b.dataset.z, 5, MAP_W);
        set({ x: view.x + (view.w - w) / 2, y: view.y + (view.h - w * ratio()) / 2, w });
      });
      const look2 = (lat, lon, w) => {
        const [X, Y] = toMap(lon, lat);
        set({ x: X - w / 2, y: Y - (w * ratio()) / 2, w });
      };
      set({ x: 300, y: 40, w: 420 });
      return {
        look: look2,
        show: (p) => {
          pin = null;
          if (!p || p.lat == null) return paint();
          const [X, Y] = toMap(p.lon, p.lat);
          pin = { X, Y, name: p.name.split(',')[0] };
          // Already in view and close enough: the map stays where it is.
          if (view.w < 90 && X > view.x + view.w * 0.1 && X < view.x + view.w * 0.9 && Y > view.y + view.h * 0.15 && Y < view.y + view.h * 0.9) return paint();
          const country = M.countries.some((c) => c.name === p.name);
          look2(p.lat, p.lon, country ? 110 : 30);
        },
      };
    }

    // ─── Check library ───
    // Are all the files there, is anything unused, does every memory's picture exist? It only looks; files used
    // nowhere can be deleted from its answer, once you say so (deleteUnused). told: a line about that, on top.
    async function checkLibrary({ told = '' } = {}) {
      openModal('<div class="pw-report"><h2>Check library</h2><div data-report><p class="pw-hint" role="status">Checking every photo and video. Large libraries take a few seconds…</p></div><div class="modal-actions"><span class="sp"></span><button type="button" class="btn" data-again hidden>Check again</button><button type="button" class="btn primary" data-close>Close</button></div></div>');
      const box = $('[data-report]', modalCard);
      const again = $('[data-again]', modalCard);
      const run = async () => {
        again.hidden = true;
        let r;
        try {
          await libSettled();
          await host.saved();
          const res = await fetch('api/library/check', { cache: 'no-store' });
          if (!res.ok) throw new Error(await res.text());
          r = await res.json();
        } catch (err) {
          if (!box.isConnected) return;
          box.innerHTML = `<p class="pw-line bad">${ICON.warn}<span><b>The check couldn’t finish</b>${esc(err.message === 'Failed to fetch' ? 'AllMyLife can’t reach its save folder.' : err.message)} Nothing was changed.</span></p>`;
          again.hidden = false;
          return;
        }
        if (!box.isConnected) return;
        const I = index();
        const anyDocs = docIndex().byId.size > 0;
        r.items = 0;
        r.bytes = 0;
        r.missing = [];
        r.unseen = 0; // on a drive that isn't connected
        for (const it of Lib.items.values()) {
          if (it.absent || it.state === 'gone') continue;
          if (r.away && String(it.file).startsWith('pv/')) {
            r.unseen++;
            continue;
          }
          r.items++;
          r.bytes += Math.max(0, r.files[it.file] || 0);
          // An empty file is as good as a missing one.
          for (const f of [it.file, it.thumb, it.poster]) if (f && !r.files[f]) r.missing.push({ id: it.id, file: f });
        }
        // Pictures and documents memories point at that the library doesn't have (by id).
        // (absent: its file was stored, and it never became the library's, or an Undo took it out. One deleted for good isn't lost.)
        const lost = new Map();
        for (const ev of S.data.events) for (const id of [...(ev.items || []), ...(ev.docs || [])]) if ((Lib.items.get(id) || { absent: 1 }).absent) lost.set(ev, (lost.get(ev) || 0) + 1);
        const lostN = [...lost.values()].reduce((a, b) => a + b, 0);
        const line = (good, h, p, more = '') => `<div class="pw-line ${good ? 'ok' : 'bad'}">${good ? ICON.tick : ICON.warn}<span><b>${h}</b>${p}${more}</span></div>`;
        const files = (rows, n) => `<details><summary>See the list</summary><ul>${rows.slice(0, 200).join('')}${n > 200 ? `<li>and ${fmtInt(n - 200)} more</li>` : ''}</ul></details>`;
        const nameFor = (id) => {
          const e = I.byId.get(id) || docIndex().byId.get(id);
          return !e ? 'A picture' : e.doc ? e.name : nameOf(e);
        };
        const recentN = (r.unused || []).filter((x) => x.recent).length;
        const own = (x) => x.name.startsWith('.allmylife/'); // AllMyLife's own small picture of one in the list
        box.innerHTML = [
          told,
          r.unseen ? line(false, `${many(r.unseen, 'file', 'files')} couldn’t be checked`, 'Your Photos and Videos folder can’t be reached. Connect its drive, then check again.') : '',
          r.missing.length
            ? line(false, `${many(r.missing.length, 'file is', 'files are')} missing`, `AllMyLife knows ${them(r.missing.length)}, but ${r.missing.length === 1 ? 'it isn’t' : 'they aren’t'} where AllMyLife keeps ${them(r.missing.length)}.${r.missing.some((x) => x.file.startsWith('photos/')) ? ` A backup may have ${them(r.missing.length)}.` : ''}`, files(r.missing.map((x) => `<li>${esc(nameFor(x.id))}<small>${esc(x.file)}</small></li>`), r.missing.length))
            : line(true, r.items ? `${r.unseen ? 'The other' : 'All'} ${fmtInt(r.items)} ${anyDocs ? 'photos, videos and documents' : 'photos and videos'} have their files` : r.unseen ? 'No other photos or videos' : 'No photos or videos yet', r.items ? `${size(r.bytes)} in all.` : 'There’s nothing to check.'),
          lostN
            ? line(false, `${anyDocs ? many(lostN, 'picture or document', 'pictures and documents') : many(lostN, 'picture', 'pictures')} can’t be found in your library`, `${many(lost.size, 'memory points', 'memories point')} at ${them(lostN)}. Nothing else in ${lost.size === 1 ? 'that memory' : 'those memories'} is affected.`, files([...lost].map(([ev, n]) => `<li>${esc(titleFor(ev))}<small>${fmtInt(n)}</small></li>`), lost.size))
            : line(true, anyDocs ? 'Every memory finds its pictures and documents' : 'Every memory finds its pictures', ''),
          !r.unused
            ? line(false, 'Leftover files couldn’t be looked for', 'A daily copy of your memories can’t be read. Nothing is lost by this.')
            : r.unused.length
            ? line(true, `${many(r.unused.length, 'file isn’t', 'files aren’t')} used anywhere`, `${size(r.unusedBytes)}. Left by an import that was cancelled or undone, or a photo that was chosen but never saved. ${r.unused.length === 1 ? 'It does' : 'They do'} no harm.${recentN ? ` ${recentN === r.unused.length ? (recentN === 1 ? 'It was' : 'They were') : `${fmtInt(recentN)} ${recentN === 1 ? 'was' : 'were'}`} stored in the last day, and can be deleted here tomorrow.` : ''}`, `${files(r.unused.filter((x) => !own(x)).map((x) => `<li>${esc(x.name)}<small>${size(x.size)}</small></li>`), r.unused.filter((x) => !own(x)).length)}${r.canDelete && recentN < r.unused.length ? `<button type="button" class="btn small" data-unused>Delete ${recentN ? `the other ${fmtInt(r.unused.length - recentN)}` : r.unused.length === 1 ? 'it' : 'them'}…</button>` : ''}`)
            : line(true, 'No leftover files', ''),
        ].join('') + (told ? '' : '<p class="pw-hint">This check only looks. It never changes or deletes anything by itself.</p>');
        again.hidden = false;
        const inside = document.createElement('div');
        box.insertBefore(inside, $(':scope > .pw-hint', box));
        LLKeep.checkInto(inside, { nameFor });
        const del = $('[data-unused]', box);
        if (del) del.addEventListener('click', () => deleteUnused(r.unused.filter((x) => !x.recent)));
      };
      again.addEventListener('click', () => {
        told = '';
        box.innerHTML = '<p class="pw-hint" role="status">Checking…</p>';
        run();
      });
      run();
    }
    // The files Check library found used nowhere, deleted for good once you say so. The server looks at each again
    // right before, and leaves any that something uses after all.
    async function deleteUnused(list) {
      const n = list.length;
      const ok = await confirmBox(`Delete ${many(n, 'file', 'files')} for good?`, `${n === 1 ? 'It isn’t' : 'They aren’t'} in any memory or album, your Undo history or a daily copy. ${n === 1 ? 'It is' : 'They are'} removed from this computer (${size(list.reduce((s, x) => s + x.size, 0))}). This can’t be undone. The photos on your phone, camera or other folders aren’t touched.`, 'Delete for good', true, true);
      if (!ok) return checkLibrary();
      if (S.uploads || S.importing) return toast('Photos are still being added. Try again once they’re in.');
      openModal('<div class="pw-report"><h2>Check library</h2><p class="pw-hint" role="status">Deleting…</p></div>', { locked: true });
      const line = (good, h, p) => `<div class="pw-line ${good ? 'ok' : 'bad'}">${good ? ICON.tick : ICON.warn}<span><b>${h}</b>${p}</span></div>`;
      let told;
      let sent = false;
      try {
        // What is on disk says what is used, so everything up to now is saved first.
        await libSettled();
        if (!(await host.saved())) throw new Error('your last change isn’t saved yet');
        sent = true;
        const res = await fetch('api/library/unused', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ files: list.map((x) => x.name) }) });
        const why = res.ok ? '' : await res.text();
        const r = res.ok ? await res.json() : null;
        sent = false; // (its whole answer is here)
        if (!res.ok) throw new Error(why);
        const stuck = r.kept.filter((k) => k.kind === 'file' || k.kind === 'away').length;
        const used = r.kept.length - stuck;
        const more = [used ? `${many(used, 'file', 'files')} ${used === 1 ? 'is' : 'are'} in use after all, so ${used === 1 ? 'it stays' : 'they stay'}.` : '', stuck ? `${many(stuck, 'file', 'files')} couldn’t be deleted: open in another program, changed outside AllMyLife, or on a drive that isn’t connected.` : ''].filter(Boolean).join(' ');
        told = line(!stuck, r.removed.length ? `Deleted ${many(r.removed.length, 'file', 'files')}` : 'Nothing was deleted', `${r.removed.length ? `${size(r.bytes)} freed. ` : ''}${more}`);
      } catch (err) {
        told = sent
          ? line(false, 'AllMyLife can’t reach its save folder', 'It isn’t sure what was deleted. Check again once it’s back.')
          : line(false, 'Nothing was deleted', `${esc(err.message.replace(/^./, (c) => c.toUpperCase()).replace(/\.$/, ''))}.`);
      }
      closeModal(true);
      checkLibrary({ told });
    }

    // ─── the pointer and the keyboard ───
    let qTimer = null;
    // The keyboard goes to what the window shows: the people, the duplicates, or the photos.
    // Nothing in them: the search box.
    const keysTo = () => {
      const q = $('[data-pw-q]', el);
      const to = (W.view === 'people' && $('[data-pw-people] .pw-who', el)) || (inDupes() && $('.pd2-list', el)) || (W.view === 'people' ? q : list());
      to.focus({ preventScroll: true });
      if (document.activeElement !== to) q.focus({ preventScroll: true });
    };
    function setView(v) {
      if (v === W.view) {
        W.nav = false;
        navState();
        return;
      }
      if ((v === 'deleted') !== (W.view === 'deleted') || v === 'dupes') (W.sel.clear(), closeSide());
      W.view = v;
      W.nav = false;
      navState();
      render({ top: true });
      const now = $('.pw-nav [aria-current="true"]', el);
      if (now) now.scrollIntoView({ block: 'nearest' });
    }
    function navState() {
      el.classList.toggle('nav-open', W.nav);
      $('[data-pw-nav]', el).setAttribute('aria-expanded', String(W.nav));
    }
    function setQ(q) {
      clearTimeout(qTimer);
      W.q = q.trim();
      const f = $('[data-pw-q]', el);
      if (f.value.trim() !== W.q) f.value = W.q;
      render({ top: true });
    }
    el.addEventListener('click', (e) => {
      const on = (sel) => e.target.closest(sel);
      if (on('[data-pw-close]')) return closeWin();
      if (on('[data-pw-nav]')) return (W.nav = !W.nav), navState();
      if (on('[data-pw-add]')) return $('#photoImportFile').click();
      if (on('[data-pw-side-of]')) return setSide(on('[data-pw-side-of]').dataset.pwSideOf === 'doc');
      if (on('[data-pw-import]') && Lib.state === 'nocopy') return toast(libWhy());
      if (on('[data-pw-import]')) return canImport() && window.LLLibImport.open(...(W.docs ? [{ side: 'doc' }] : []));
      if (on('[data-pw-check]')) return exampleStop() || checkLibrary();
      if (on('[data-pw-retry]')) return retry(on('[data-pw-retry]'));
      if (on('[data-pw-clear-q]')) return setQ('');
      if (on('[data-pw-all]')) return selectAll();
      if (on('[data-pw-order]')) return (W.newest = !W.newest), render({ top: true });
      if (on('[data-pw-empty-bin]')) return emptyBin(null, W.docs);
      if (on('[data-pw-restore]')) return restore(W.shown);
      if (on('[data-pw-jump]')) return jump();
      const im = on('[data-imp]');
      if (im && on('[data-imp-more]')) {
        const r = on('[data-imp-more]').getBoundingClientRect();
        return importMenu(im, { x: r.left, y: r.bottom + 4 });
      }
      if (on('[data-side-close]')) return leaveSide(e.target);
      const a = on('[data-act]');
      if (a) return act(a.dataset.act, a);
      if (on('[data-alb-new]')) return newAlbum({ docs: W.docs });
      const row = on('[data-alb]');
      if (row && on('[data-alb-open]')) {
        unfold(row.dataset.alb);
        return renderNav(here());
      }
      if (row && on('[data-alb-more]')) {
        const r = on('[data-alb-more]').getBoundingClientRect();
        return albumMenu(row, { x: r.left, y: r.bottom + 4 });
      }
      if (on('[data-pw-moreviews]')) return foldViews();
      const f = on('[data-pw-face], [data-pw-with]');
      if (f) {
        const card = f.matches('.pw-who');
        if (card && W.q) setQ(''); // (it was a person's name that was looked for)
        setView(f.getAttribute('aria-pressed') === 'true' ? 'people' : f.dataset.pwWith ? `with:${f.dataset.pwWith}` : `person:${f.dataset.pwFace}`);
        if (card || W.view === 'people') keysTo(); // (its button went with the page)
        return;
      }
      const wa = on('[data-pw-whoall]');
      if (wa) {
        const from = whoAll[wa.dataset.pwWhoall];
        whoAll[wa.dataset.pwWhoall] += WHO_STEP;
        peoplePage(false);
        const next = $$('.pw-who', $('[data-pw-people]', el)).filter((x) => x.hasAttribute(wa.dataset.pwWhoall === 'lent' ? 'data-pw-with' : 'data-pw-face'))[from];
        return next && next.focus();
      }
      if (on('[data-pw-findface]')) return findFace();
      const v = on('[data-pw-view]');
      if (v) {
        const page = v.closest('[data-pw-people]');
        setView(v.dataset.pwView);
        if (page) keysTo(); // (its button went with the page)
        return;
      }
      const g = on('[data-group]');
      if (g) {
        const b = g.closest('.pw-block').pwBlock;
        const all = W.shown.slice(b.from, b.to);
        const full = all.every((x) => W.sel.has(x.id));
        for (const x of all) full ? W.sel.delete(x.id) : W.sel.add(x.id);
        W.anchor = all[0].id;
        return pickChanged();
      }
      const t = on('[data-pho]');
      if (!t) return;
      const id = t.dataset.pho;
      // Shift + click: everything from the last pick. The tick, Ctrl + click or a click while picking: pick it.
      if (e.shiftKey && W.anchor) return range(id);
      if (on('[data-tick]') || e.ctrlKey || e.metaKey || e.shiftKey || W.sel.size) return toggle(id);
      look(id);
    });
    async function retry(btn) {
      const was = btn.textContent;
      btn.disabled = true;
      btn.textContent = 'Trying…';
      let t;
      try {
        // No answer in 20 seconds counts as a no; the button comes back either way.
        await Promise.race([libLoad(true), new Promise((r) => (t = setTimeout(r, 20000)))]);
      } catch {
        /* said below */
      } finally {
        clearTimeout(t);
        btn.disabled = false;
        btn.textContent = was;
      }
      if (!W.open) return;
      render();
      if (Lib.state === 'on' && Lib.loaded) return;
      if (btn.isConnected) btn.focus({ preventScroll: true });
      toast('It still couldn’t be opened. Close AllMyLife, open it again, and try once more.');
    }
    el.addEventListener('dblclick', (e) => {
      const row = e.target.closest('[data-alb]');
      if (row && usable() && e.target.closest('.pw-view')) renameAlbum(row.dataset.alb, $(`[data-alb="${CSS.escape(row.dataset.alb)}"]`, el));
    });
    el.addEventListener('contextmenu', (e) => {
      const row = e.target.closest('[data-alb]');
      if (row) return e.preventDefault(), albumMenu(row, { x: e.clientX, y: e.clientY });
      const im = e.target.closest('[data-imp]');
      if (im) return e.preventDefault(), importMenu(im, { x: e.clientX, y: e.clientY });
      const t = e.target.closest('[data-pho]');
      if (!t) return;
      e.preventDefault();
      if (!W.sel.has(t.dataset.pho)) (W.sel.clear(), toggle(t.dataset.pho));
      hideTip();
      const sel = picked();
      openCtx([{ label: 'Open', fn: () => look(t.dataset.pho) }, { sep: true }, ...menuRows(sel, actions(sel))], { x: e.clientX, y: e.clientY });
    });
    el.addEventListener('input', (e) => {
      if (!e.target.matches('[data-pw-q]')) return;
      clearTimeout(qTimer);
      qTimer = setTimeout(() => W.open && setQ(e.target.value), 150);
    });
    el.addEventListener('scroll', (e) => {
      if (!e.target.matches || !e.target.matches('[data-pw-list]')) return;
      hideTip();
      drawSoon();
    }, { capture: true, passive: true });
    el.addEventListener('error', (e) => {
      if (!e.target.matches || !e.target.matches('.pw-tile img, .pd-row img')) return;
      if (W.docs) return Docs.noThumb(e.target);
      const s = document.createElement('span');
      s.className = 'pw-noimg';
      const x = index().byId.get(e.target.closest('.pw-tile').dataset.pho);
      s.textContent = x ? noPicture(x) : 'No preview';
      e.target.replaceWith(s);
    }, true);
    // The keyboard comes to the grid: on the photo it was on, else the first one on screen.
    const firstShown = () => {
      const b = W.blocks.slice(firstFrom(list().scrollTop + 1)).find((x) => x.k === 'row');
      return b ? b.from : 0;
    };
    el.addEventListener('focusin', (e) => {
      if (e.target !== list() || !W.shown.length || W.at) return;
      W.at = W.shown[firstShown()].id;
      mark();
    });
    el.addEventListener('pointerdown', () => list() && list().classList.remove('keys'), true);
    el.addEventListener('keydown', (e) => {
      if (e.target === list() && /^(Arrow|Home|End| )/.test(e.key)) list().classList.add('keys');
      // An empty box (after a tag was added, say) has nothing of its own to undo: Ctrl + Z is the last change.
      if ((e.ctrlKey || e.metaKey) && !e.altKey && /^[zy]$/i.test(e.key) && e.target.matches('.pw-side input, .pd input') && !e.target.value) {
        e.preventDefault();
        e.stopPropagation();
        return e.key.toLowerCase() === 'y' || e.shiftKey ? redo() : undo();
      }
      const row = e.target.closest('[data-alb]');
      if (row && e.target.matches('.pw-view')) return albumKeys(e, row);
      if (e.target !== list() || !W.shown.length || e.altKey) return;
      const at = placeIn();
      let i = W.at != null ? at.get(W.at) : -1;
      // Scrolled away since: an arrow goes on from what's on screen.
      if (i >= 0 && e.key.startsWith('Arrow')) {
        const b = W.blocks[rowOf(i)];
        const top = list().scrollTop;
        if (b.y + b.h <= top || b.y >= top + list().clientHeight) i = -1;
      }
      let to = null;
      if (e.key === 'ArrowRight') to = i + 1;
      else if (e.key === 'ArrowLeft') to = i < 0 ? 0 : i - 1;
      else if (e.key === 'Home') to = 0;
      else if (e.key === 'End') to = W.shown.length - 1;
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') to = i < 0 ? 0 : beside(i, e.key === 'ArrowDown' ? 1 : -1);
      else if (e.key === 'Enter' && i >= 0) return e.preventDefault(), look(W.at, true);
      else if (e.key === ' ') {
        e.preventDefault();
        if (i < 0) return;
        return e.shiftKey && W.anchor ? range(W.at) : toggle(W.at);
      }
      if (to == null) return;
      e.preventDefault();
      e.stopPropagation(); // the timeline's own arrows don't move it
      if (i < 0 && e.key.startsWith('Arrow')) to = firstShown();
      const id = W.shown[clamp(to, 0, W.shown.length - 1)].id;
      if (e.shiftKey) {
        if (!W.anchor) W.anchor = W.at || id;
        range(id);
      }
      reach(id);
      if (W.docs) Docs.follow(id);
    });
    // The picture above or below: in the next row, the one under the middle of this one.
    function beside(i, dir) {
      const mid = (b, k) => {
        let x = 0;
        for (let j = b.from; j < k; j++) x += shape(W.shown[j]) * b.ph + GAP;
        return x + (shape(W.shown[k]) * b.ph) / 2;
      };
      let r = rowOf(i);
      const x = mid(W.blocks[r], i);
      do r += dir;
      while (W.blocks[r] && W.blocks[r].k !== 'row');
      const b = W.blocks[r];
      if (!b) return i;
      let best = b.from;
      for (let j = b.from; j < b.to; j++) if (Math.abs(mid(b, j) - x) < Math.abs(mid(b, best) - x)) best = j;
      return best;
    }
    function albumKeys(e, row) {
      const id = row.dataset.alb;
      const x = here().tree.by.get(id);
      if (!x) return;
      const go = (k) => {
        const b = k && $(`[data-k="v:album:${CSS.escape(k)}"]`, el);
        if (b) b.focus();
      };
      const rows = $$('[data-alb]', el).map((r) => r.dataset.alb);
      if (e.key === 'ArrowDown') go(rows[rows.indexOf(id) + 1]);
      else if (e.key === 'ArrowUp') go(rows[rows.indexOf(id) - 1]);
      else if (e.key === 'ArrowRight' && x.kids.length) W.open2.has(id) ? go(x.kids[0].id) : (unfold(id, true), renderNav(here()));
      else if (e.key === 'ArrowLeft') W.open2.has(id) && x.kids.length ? (unfold(id, false), renderNav(here())) : go(x.up && x.up.id);
      else if (e.key === 'F2' && usable()) renameAlbum(id, row);
      else if (e.key === 'Delete' && usable()) deleteAlbum(id);
      else return;
      e.preventDefault();
      e.stopPropagation();
    }

    // Dragging photos onto an album adds them (Shift moves them); dragging an album onto another puts it inside.
    let dragging = null; // { sel } or { alb }
    let dropRow = null;
    const dropOff = () => {
      if (dropRow) dropRow.classList.remove('drop');
      dropRow = null;
      hideTooltip();
    };
    el.addEventListener('dragstart', (e) => {
      const t = e.target.closest && e.target.closest('[data-pho]');
      const row = !t && e.target.closest && e.target.closest('[data-alb]');
      if (!usable() || (!t && !row) || (t && W.view === 'deleted')) return e.preventDefault();
      hideTip();
      if (t) {
        const id = t.dataset.pho;
        dragging = { sel: W.sel.has(id) ? picked() : [here().byId.get(id)].filter(Boolean) };
        e.dataTransfer.effectAllowed = 'copyMove';
        e.dataTransfer.setData('text/x-allmylife-photos', String(dragging.sel.length));
        const img = $('img', t);
        if (img) e.dataTransfer.setDragImage(img, 24, 24);
      } else {
        dragging = { alb: row.dataset.alb };
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/x-allmylife-album', row.dataset.alb);
      }
      el.classList.add('dragging');
    });
    const dragDone = () => {
      dragging = null;
      dropOff();
      el.classList.remove('dragging');
    };
    el.addEventListener('dragend', dragDone);
    el.addEventListener('dragover', (e) => {
      if (!dragging) return;
      const row = e.target.closest('[data-alb]') || (dragging.alb ? e.target.closest('[data-alb-top]') : null);
      const id = row && row.dataset.alb;
      const x = dragging.alb ? here().tree.by.get(dragging.alb) : null;
      if (!row || (x && id && albumWithin(x).has(id))) return dropOff();
      e.preventDefault();
      const move = !!x || e.shiftKey;
      e.dataTransfer.dropEffect = move ? 'move' : 'copy';
      if (dropRow !== row) {
        dropOff();
        dropRow = row;
        row.classList.add('drop');
      }
      const name = id ? shortName(Lib.albums.get(id).name) : '';
      tip.innerHTML = x ? `<b>${id ? `Put it inside “${esc(name)}”` : `Take it out of its ${W.docs ? 'folder' : 'album'}`}</b>` : `<b>${move ? 'Move' : 'Add'} ${esc(what(dragging.sel))} to “${esc(name)}”</b>${move ? '' : '<span>Hold Shift to move</span>'}`;
      tip.dataset.id = '';
      tip.hidden = false;
      const r = tip.getBoundingClientRect();
      tip.style.left = `${clamp(e.clientX + 14, 8, innerWidth - r.width - 8)}px`;
      tip.style.top = `${clamp(e.clientY + 18, 8, innerHeight - r.height - 8)}px`;
    });
    el.addEventListener('drop', (e) => {
      if (!dragging) return;
      const d = dragging;
      const row = dropRow;
      const shift = e.shiftKey;
      dragDone();
      if (!row) return;
      e.preventDefault();
      e.stopPropagation(); // not also a drop of files on the timeline
      const id = row.dataset.alb || null;
      if (d.alb) moveAlbum(d.alb, id);
      else if (shift) moveToAlbum(d.sel, id);
      else addToAlbum(d.sel, id);
    });

    // Resting on a photo says what it is.
    let tipT = 0;
    let tipFor = null;
    function hideTip() {
      clearTimeout(tipT);
      if (tipFor) hideTooltip();
      tipFor = null;
    }
    function showTip(t) {
      const e = W.docs ? null : index().byId.get(t.dataset.pho); // (a document's row says it all)
      if (!e || !W.open || dragging || !document.getElementById('ctxMenu').hidden) return; // (never over a menu)
      const dead = W.view === 'deleted';
      const name = binName(e) || titleOf(e);
      const lines = [name ? whenOf(e) : '', dead && fateOf(e) === 'both' ? andPost(e) : '', e.place && e.place.name && (!e.ev || !e.ev.title.includes(e.place.name)) ? placeWords(e) : '', e.evs.length > 1 ? `In ${fmtInt(e.evs.length)} memories` : ''].filter(Boolean);
      tip.innerHTML = `<b dir="auto">${esc(name || whenOf(e))}</b>${lines.map((x) => `<span dir="auto">${esc(x)}</span>`).join('')}`;
      tip.dataset.id = '';
      tip.hidden = false;
      tipFor = e.id;
      const r = t.getBoundingClientRect();
      const tr = tip.getBoundingClientRect();
      tip.style.left = `${clamp(r.left + r.width / 2 - tr.width / 2, 8, innerWidth - tr.width - 8)}px`;
      tip.style.top = `${r.bottom + 6 + tr.height > innerHeight - 8 ? r.top - tr.height - 6 : r.bottom + 6}px`;
    }
    el.addEventListener('pointerover', (e) => {
      const t = e.target.closest && e.target.closest('[data-pho]');
      if (t && t.dataset.pho === tipFor) return;
      hideTip();
      if (t) tipT = setTimeout(() => t.isConnected && showTip(t), 450);
    });
    el.addEventListener('pointerleave', hideTip);

    // Esc lets go of one thing at a time: the search, the side panel, the views, the picks, the window.
    function escape() {
      const q = $('[data-pw-q]', el);
      if (document.activeElement === q && q.value) return setQ('');
      if (W.side) return closeSide();
      if (W.docs && Docs.escape()) return;
      if (inDupes() && Dupes.escape()) return;
      if (W.nav) return (W.nav = false), navState();
      if (W.sel.size) return clearSel();
      if (W.q) return setQ('');
      closeWin();
    }
    // A key pressed while the window is open and nothing is being typed. True: it was the window's (the
    // timeline under it never moves).
    function key(e) {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        inDupes() ? Dupes.all() : selectAll();
        return true;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return false;
      if (e.key === '/') {
        e.preventDefault();
        const q = $('[data-pw-q]', el);
        q.focus();
        q.select();
        return true;
      }
      if (e.key === 'Delete') {
        // Only from the window itself (or nowhere): not from the top bar or its menu.
        if (document.activeElement !== document.body && !el.contains(document.activeElement)) return true;
        if (W.sel.size && W.view !== 'deleted') act('delete');
        else if (W.sel.size) act('purge');
        return true;
      }
      return /^(Arrow.*|Backspace|[fF+=_-])$/.test(e.key);
    }

    // ─── choosing pictures for something else ───
    /*
     * "Choose from Personal Media Library", wherever a photo can be added: a memory, an item, a card's photo, a
     * person's picture (askPhotoSource in app.js). A dialog over the form or card it was opened from. It lists what is
     * in the library (not Recently deleted) and changes nothing itself: use() gets what was chosen, oldest first, as
     * { rec, video, meta, day, place, url }. o: one (a click chooses it; photos only), videos (offered at all),
     * have (files that are there already: shown, not to choose), title, button, cancel (closed without choosing),
     * prepare(list, wanted) (work before use(), which then gets its answer; the dialog waits, and says so when it fails;
     * wanted(): the dialog is still open).
     * docs: documents instead, as rows; have holds ids then, and so does what use() gets.
     */
    const fitsChoice = (e, videos) => (videos || !e.video) && !!recOf(e);
    const canChoose = (videos = true, docs = false) => (docs ? docIndex().items.length > 0 : index().items.some((e) => fitsChoice(e, videos))); // (the first drawing waited for the library)
    function chosen(e) {
      const rec = Pics.on && e.it ? { ...recOfItem(e.it, null) } : { ...recOf(e), id: uid() };
      // Its day: its own, or its memory's when that is one exact day (never the start of a long one); or the year or month known.
      const v = e.ev;
      const of = v && /^\d{4}-\d\d-\d\d$/.test(v.start || '') && !v.ongoing && (!v.end || v.end === v.start) ? v.start : '';
      const day = e.own ? new Date(e.t).toISOString().slice(0, 10) : e.part || of;
      const p = e.place;
      const own = p && p.own && p.lat != null;
      return {
        rec, video: e.video, day, url: thumbOf(e) || fileUrl(fileOf(e)),
        meta: { date: e.own ? day : '', ...(own ? { lat: p.lat, lon: p.lon } : {}) }, // what the picture itself says
        place: p && p.name && p.lat != null ? { name: p.name, lat: p.lat, lon: p.lon, cc: p.cc || '' } : null,
      };
    }
    function choose({ docs = false, one = false, videos = !one, have = new Set(), title = '', button = '', prepare = null, use, cancel = null }) {
      const STEP = 240; // tiles drawn at a time; more as you scroll near the end
      const C = { view: 'all', q: '', sel: new Set(), list: [], drawn: 0, year: null, at: null, busy: false };
      const kind = docs ? 'documents' : videos ? 'photos and videos' : 'photos';
      const from = () => sideIndex(docs);
      hideToast(true); // a message still up would lie over the dialog's buttons
      openModal(`<div class="pl"><div class="snap-head"><h2>${esc(title || `Choose ${kind}`)}</h2><span class="sp"></span><button type="button" class="x" data-close aria-label="Close">×</button></div>
        <div class="pl-tools"><div class="song-box lib-find">${ICON.find}<input type="search" data-pl-q placeholder="${docs ? 'Search names, notes, people, dates' : 'Search people, places, dates'}" aria-label="Search your Personal Media Library" autocomplete="off" spellcheck="false"></div>
          <select data-pl-view aria-label="Which ${kind} to show"></select></div>
        <div class="pl-grid${one ? ' one' : ''}${docs ? ' docs' : ''}" data-pl-grid role="listbox" aria-label="Your ${kind}"${one ? '' : ' aria-multiselectable="true"'}></div>
        <p class="form-err" data-pl-err role="alert" hidden></p>
        <div class="modal-actions"><span class="pl-n" data-pl-n role="status"></span><span class="sp"></span><button type="button" class="btn" data-close>Cancel</button>${one ? '' : '<button type="button" class="btn primary" data-pl-go disabled>Add</button>'}</div></div>`, { cls: `pl-card${docs ? ' docs' : ''}`, keepPop: true, onClose: cancel });
      const card = $('.pl', modalCard);
      const grid = $('[data-pl-grid]', card);
      const qIn = $('[data-pl-q]', card);
      const go = $('[data-pl-go]', card);
      const err = $('[data-pl-err]', card);
      const all = () => (docs ? from().items : index().items.filter((e) => fitsChoice(e, videos) && !(one && e.it && e.it.shows === 0)));
      const has = (e) => have.has(docs ? e.id : recOf(e).file);
      const tiles = () => $$('[data-pl]', grid);
      function views() {
        const I = from();
        const V = [['all', docs ? 'All documents' : videos ? 'All photos and videos' : 'All photos'], ['recent', 'Recently added'], ['nomem', 'Not in a memory yet'], ...(videos && !docs ? [['videos', 'Videos']] : [])].filter(([k]) => k === 'all' || I.n[k]);
        const albums = [];
        const walk = (x) => {
          if (x.n) albums.push([`album:${x.id}`, `${'\u00a0\u00a0\u00a0'.repeat(x.depth)}${x.name}`]);
          x.kids.forEach(walk);
        };
        I.tree.roots.forEach(walk);
        const opt = ([k, name]) => `<option value="${esc(k)}">${esc(name)}</option>`;
        $('[data-pl-view]', card).innerHTML = V.map(opt).join('') + (albums.length ? `<optgroup label="${docs ? 'Folders' : 'Albums'}">${albums.map(opt).join('')}</optgroup>` : '');
      }
      function look() {
        const I = from();
        let list = all();
        const alb = C.view.startsWith('album:') && I.tree.by.get(C.view.slice(6));
        if (alb) {
          const inside = albumWithin(alb);
          list = list.filter((e) => !!e.it && [...e.it.albums.keys()].some((x) => inside.has(x)));
        } else if (C.view === 'recent') list = list.filter((e) => e.added >= I.recentFrom);
        else if (C.view === 'nomem') list = list.filter((e) => !e.evs.length);
        else if (C.view === 'videos') list = list.filter((e) => e.video);
        const words = wordsOf(C.q);
        if (words.length) list = list.filter((e) => found(e, words));
        C.list = newestFirst(list);
        C.drawn = 0;
        C.year = null;
        C.at = null;
        grid.innerHTML = C.list.length ? '' : `<p class="lib-none">${C.q ? `Nothing here matches “${esc(C.q)}”.` : docs ? 'No documents here yet.' : videos ? 'No photos or videos here yet.' : 'No photos here yet.'}</p>`;
        grid.scrollTop = 0;
        more();
        says();
      }
      function more() {
        const part = C.list.slice(C.drawn, C.drawn + STEP);
        if (!part.length) return;
        const html = part.map((e, k) => {
          const i = C.drawn + k;
          const year = e.t === Infinity ? (docs ? 'No date' : 'No date yet') : String(new Date(e.t).getUTCFullYear());
          const head = year !== C.year ? `<h3>${year}</h3>` : '';
          C.year = year;
          const src = thumbOf(e);
          const there = has(e);
          const name = esc(`${docs ? e.name : nameOf(e)}${there ? ', added already' : ''}`);
          if (docs) return `${head}<button type="button" role="option" class="pl-doc" data-pl="${esc(e.id)}" data-i="${i}" aria-selected="${C.sel.has(e.id)}"${there ? ' aria-disabled="true"' : ''} tabindex="${i ? -1 : 0}" title="${name}">${host.docLine(host.docById(e.id), e.own || e.part ? host.docDay(e.it, e.ev) : '')}${there ? '<span class="pl-in">Added</span>' : `<span class="pw-tick">${ICON.tick}</span>`}</button>`;
          return `${head}<button type="button" role="option" class="pl-tile" data-pl="${esc(e.id)}" data-i="${i}" aria-selected="${C.sel.has(e.id)}"${there ? ' aria-disabled="true"' : ''} tabindex="${i ? -1 : 0}" aria-label="${name}" title="${name}">${src ? `<img src="${esc(src)}" alt="" loading="lazy" decoding="async" draggable="false">` : `<span class="pw-noimg">${e.video ? 'Video' : 'Photo'}</span>`}${there ? '<span class="pl-has">Added</span>' : one ? '' : `<span class="pw-tick">${ICON.tick}</span>`}${e.video && !there ? `<span class="pw-vid">${ICON.play}${dur(e.it ? e.it.secs : e.rec.dur)}</span>` : ''}</button>`;
        }).join('');
        C.drawn += part.length;
        grid.insertAdjacentHTML('beforeend', html);
      }
      // The words at the foot: how many are shown, or how many are chosen (some may not be in the list just now).
      function says() {
        const n = one ? 0 : C.sel.size;
        put($('[data-pl-n]', card), C.busy ? 'Adding…' : n ? `<b>${fmtInt(n)} selected</b><button type="button" class="link-btn" data-pl-clear>Clear</button>` : C.list.length ? esc(what(C.list)) + (one ? '. Click one to use it.' : '') : '');
        if (!go) return;
        go.disabled = !n || C.busy;
        go.textContent = button || (n ? `Add ${what([...C.sel].map((id) => from().byId.get(id)).filter(Boolean))}` : 'Add');
      }
      const mark = () => tiles().forEach((b) => b.setAttribute('aria-selected', String(C.sel.has(b.dataset.pl))));
      const wrong = (text) => ((err.textContent = text), (err.hidden = false));
      async function done() {
        if (C.busy) return;
        // As they are now: one may have been deleted in another window meanwhile.
        const list = all().filter((e) => C.sel.has(e.id) && !has(e)).map(docs ? (e) => e.id : chosen);
        err.hidden = true;
        if (!list.length) {
          C.sel.clear();
          look();
          return wrong('That isn’t in your library any more. Choose another.');
        }
        let r = list;
        if (prepare) {
          C.busy = true;
          card.classList.add('busy');
          says();
          let failed = null;
          try {
            r = await prepare(list, () => card.isConnected);
          } catch (e) {
            failed = e;
          }
          if (!card.isConnected) return; // closed meanwhile: nothing changes
          C.busy = false;
          card.classList.remove('busy');
          if (failed) {
            C.sel.clear();
            mark();
            says();
            return wrong(`That photo couldn’t be added: ${failed.message}.`);
          }
        }
        closeModal(true);
        use(r);
      }
      grid.addEventListener('scroll', () => C.drawn < C.list.length && grid.scrollTop + grid.clientHeight * 2 > grid.scrollHeight && more(), { passive: true });
      grid.addEventListener('click', (e) => {
        const b = e.target.closest('[data-pl]');
        if (!b || C.busy || b.getAttribute('aria-disabled')) return;
        const i = Number(b.dataset.i);
        if (one) {
          C.sel = new Set([b.dataset.pl]);
          return done();
        }
        // Shift + click: all from the last one.
        const on = !C.sel.has(b.dataset.pl);
        const last = e.shiftKey && C.at != null ? C.at : i;
        for (const x of C.list.slice(Math.min(last, i), Math.max(last, i) + 1)) if (!has(x)) on ? C.sel.add(x.id) : C.sel.delete(x.id);
        C.at = i;
        mark();
        says();
      });
      // The arrows go from photo to photo; Enter or Space chooses.
      const reachTile = (b) => {
        if (!b) return;
        tiles().forEach((x) => (x.tabIndex = x === b ? 0 : -1));
        b.focus();
      };
      grid.addEventListener('keydown', (e) => {
        const b = e.target.closest('[data-pl]');
        if (!b || e.ctrlKey || e.metaKey || e.altKey || !/^(Arrow(Left|Right|Up|Down)|Home|End)$/.test(e.key)) return;
        e.preventDefault();
        if (C.drawn - Number(b.dataset.i) < 40) more();
        const T = tiles();
        const i = T.indexOf(b);
        if (e.key === 'Home') return reachTile(T[0]);
        if (e.key === 'End') return reachTile(T[T.length - 1]);
        if (e.key === 'ArrowLeft') return reachTile(T[i - 1]);
        if (e.key === 'ArrowRight') return reachTile(T[i + 1]);
        // The nearest one in the row above or below (a year's heading may be between).
        const step = e.key === 'ArrowDown' ? 1 : -1;
        let best = null;
        for (let k = i + step; T[k]; k += step) {
          const t = T[k];
          if (t.offsetTop === b.offsetTop) continue;
          if (best && t.offsetTop !== best.offsetTop) break;
          if (!best || Math.abs(t.offsetLeft - b.offsetLeft) < Math.abs(best.offsetLeft - b.offsetLeft)) best = t;
        }
        reachTile(best);
      });
      grid.addEventListener('error', (e) => {
        if (e.target.tagName === 'IMG' && !docs) e.target.outerHTML = '<span class="pw-noimg">Can’t be shown</span>';
      }, true);
      let wait = 0;
      const find = () => {
        clearTimeout(wait);
        if (!card.isConnected || C.q === qIn.value.trim()) return;
        C.q = qIn.value.trim();
        look();
      };
      qIn.addEventListener('input', () => {
        clearTimeout(wait);
        wait = setTimeout(find, 120);
      });
      qIn.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowDown') return;
        e.preventDefault();
        find(); // what was just typed, not the list before it
        reachTile(tiles()[0]);
      });
      $('[data-pl-view]', card).addEventListener('change', (e) => {
        C.view = e.target.value;
        look();
      });
      card.addEventListener('click', (e) => {
        if (e.target.closest('[data-pl-go]')) done();
        else if (e.target.closest('[data-pl-clear]') && !C.busy) (C.sel.clear(), mark(), says(), qIn.focus());
      });
      readCities();
      setTimeout(() => card.isConnected && qIn.focus({ preventScroll: true }), 0);
      views();
      look();
      if (docs) grid.style.height = `${grid.offsetHeight}px`; // as tall as all of them need, and no less while searching
    }

    const told = (e) => (e ? { id: e.id, t: e.t === Infinity ? null : new Date(e.t).toISOString(), ev: e.ev && e.ev.id, evs: e.evs.map((v) => v.id), day: e.day && e.day.id, src: e.src, video: e.video, place: e.place && e.place.name, city: e.city, part: e.part, title: bigTitle(e), deleted: !!(e.it && e.it.deleted_at), on: !!(e.it && e.it.on_timeline), who: e.who.map((p) => p.name) } : null);
    window.__allmylifePhotos = {
      open: (o) => openWin(o),
      chosen: (ids) => ids.map((id) => chosen(index().byId.get(id))), // as choose() hands them over
      close: () => closeWin(),
      state: () => ({ open: W.open, view: W.view, shown: W.shown.map((e) => e.id), sel: [...W.sel], total: W.open ? here().items.length : null, docs: W.docs, side: W.side, solo: W.solo, at: W.at, one: W.one || null, busy: W.busy, tiles: el.querySelectorAll('[data-pho]').length, height: W.height, n: here().n, ...(W.docs ? { doc: Docs.state() } : {}) }),
      item: (id) => told(index().byId.get(id)), // photos and videos only
      doc: (id) => told(docIndex().byId.get(id)),
      words: (id) => hay(index().byId.get(id)), // what the search looks through
      pick: (ids) => (W.sel.clear(), ids.forEach((id) => W.sel.add(id)), pickChanged()),
      reach,
      act: (k) => act(k),
      // Reads the dates of older photos now instead of 6 s after start-up, and waits for it.
      readTimes: async (forget = false) => {
        if (forget) (PT.map = new Map()), timesSave();
        timesAtStart();
        while (PT.working) await new Promise((r) => setTimeout(r, 30));
        return [...times()];
      },
      // How long drawing the window takes (ms): the index made again from scratch, then only the grid.
      timeRender: () => {
        idx = null;
        const t0 = performance.now();
        index();
        const t1 = performance.now();
        render();
        void el.offsetHeight; // the layout too
        return { index: t1 - t0, draw: performance.now() - t1 };
      },
      timeScroll: (top) => {
        const t0 = performance.now();
        list().scrollTop = top;
        draw();
        void el.offsetHeight;
        return performance.now() - t0;
      },
    };

    const api = {
      isOpen: () => W.open,
      foundAlone: (q) => W.open && !W.docs && W.view === 'all' && W.q === q && !W.side && !W.nav && !W.sel.size, // the photos found with these words, with nothing over them or picked
      docAlone: () => (W.open && W.docs && !W.side && !W.nav && !W.sel.size && !Docs.peeks() ? Docs.state().id : null), // the document being read, with nothing over it or picked
      checkLibrary: () => checkLibrary(),
      open: openWin,
      close: closeWin,
      // The timeline's search: the photos and videos these words find, as the search in here does, those that say it
      // themselves before those whose memory does; and one of them in a line of its list.
      find: (q) => {
        const words = wordsOf(q);
        if (!words.length) return [];
        const hits = index().items.filter((e) => found(e, words));
        const says = (e) => words.every(({ w, any }) => any.some((x) => e.ownHay.includes(x)) || dateFits(e, w));
        return [...hits.filter(says), ...hits.filter((e) => !says(e))];
      },
      line: (e) => {
        const cap = String((e.it && e.it.caption) || (e.rec && e.rec.cap) || '').trim();
        const when = whenOf(e);
        const mem = e.ev && !e.ev.photosDay ? evTitle(e.ev) : '';
        const who = e.who.map((p) => p.name);
        const names = who.length > 2 ? `${who[0]}, ${who[1]} and ${fmtInt(who.length - 2)} more` : who.join(' and ');
        const sub = [cap ? when : '', mem ? `${cap ? 'in' : 'In'} “${mem}”` : '', names ? `with ${names}` : ''].filter(Boolean).join(', ');
        return { id: e.id, thumb: thumbOf(e), name: cap || [e.place ? town(e.place.name) : '', when].filter(Boolean).join(', '), sub: sub.charAt(0).toUpperCase() + sub.slice(1) };
      },
      canChoose,
      choose,
      toggle: () => (W.open ? closeWin() : openWin()),
      refresh: () => {
        if (W.open) render();
        Dupes.soon(); // (new photos are looked at, once Find duplicates was used)
      },
      // Words being typed about a document (its note, its name): flush() saves them now, true when all are in.
      flush: () => Docs.flush(),
      unsaved: () => Docs.unsaved(),
      // Another library takes the place of the one that is here: nothing kept of its documents may reach it.
      forgetDocs: () => {
        if (W.solo) closeSide(); // (a panel about the open document)
        Docs.forget();
        (W.docs ? W : other).at = null;
      },
      // How many photos and documents the bar's button counts, or photos alone (without working out the whole index).
      count: (photosOnly = false) => {
        if (W.open || !Lib.loaded || !Pics.on) return index().items.length + (photosOnly ? 0 : docIndex().items.length);
        if (count.gen !== Lib.gen) {
          Object.assign(count, { gen: Lib.gen, photos: 0, docs: 0 });
          for (const it of Lib.items.values()) if (!it.absent && it.state !== 'gone' && !it.deleted_at) count[isDoc(it) ? 'docs' : 'photos']++;
        }
        return count.photos + (photosOnly ? 0 : count.docs);
      },
      // How many photos are on the timeline (the view 'ontl'), and how many there are; no videos.
      onTimeline: () => (({ ontl, all, videos }) => ({ on: ontl, all: all - videos, videos }))(index().n),
      // The Photos layer's days follow the library: call it after changing on_timeline or dates outside this window.
      makeDays: () => host.makeDays(),
      picking: () => W.sel.size > 0,
      unpick: () => W.sel.size && clearSel(),
      escape,
      key,
      timesAtStart: () => (timesAtStart(), Dupes.soon()),
      showImport: (id, { side } = {}) => openWin({ view: `imp:${id}`, side: side || '' }),
      showDupes: () => openWin({ view: 'dupes', side: '' }),
      canDupes: () => Dupes.can() && index().n.all > 0,
      reopen: (sets, loose) => Dupes.reopen(sets, loose),
      stopReopen: () => Dupes.stopReopen(),
      showEv: () => {},
      // The Documents side's data and what can be done with it, by id. Each asks first where it does for photos, makes
      // one Undo step and says what happened. (Folders: albums of that side, so move, name and delete take either's id.)
      docs: {
        index: docIndex,
        remove: (ids) => remove(docEntries(ids)),
        restore: (ids) => restore(docEntries(ids)),
        empty: (ids = null) => emptyBin(ids && docEntries(ids), true),
        newFolder: ({ ids = [], parent = null, name = '' } = {}) => newAlbum({ sel: docEntries(ids), parent, name, docs: true }),
        addToFolder: (ids, to = null) => addToAlbum(docEntries(ids), to),
        moveToFolder: (ids, to = null) => moveToAlbum(docEntries(ids), to),
        outOfFolder: (ids, folder) => outOfAlbum(docEntries(ids), nodeOf(folder).x),
        nameFolder: nameAlbum,
        moveFolder: moveAlbum,
        deleteFolder: deleteAlbum,
      },
      pickYear,
      pickMemory,
    };
    const Dupes = window.LLDupes.init(host, { W, el, ICON, index, usable, why, put, fileUrl, thumbOf, albumPath, undoIt, wordsOf, found, importsOf, many, live, change, render, strip, renderNav: () => W.open && renderNav(here()), at: () => W.open && inDupes() });
    const docEntries = (ids) => ids.map((id) => docIndex().byId.get(id)).filter(Boolean);
    const count = { gen: -1, photos: 0, docs: 0 };
    // What documents.js uses of the window (its own words and list are there).
    const Docs = window.LLDocs.init(host, {
      W, el, ICON, index: docIndex, usable, put, what, many, undoIt, list, clearSel, mark, reach, closeSide, pickMemory, canTake, unseen,
      albumPath, whenOf, placeWords, memPeople, nobody, datesOf, fileUrl, thumbOf, yearFrom, dayHead, canImport, changeSides, them, they, saveCopies, details: DETAILS,
      // A panel about the open document, whatever is picked.
      openPanel: (k, id, focus) => ((W.solo = id), openSide(k, focus)),
      // The same things as for the picks, for that one document: the picks stay as they are (alone).
      one: async (id, k) => {
        const sel = docEntries([id]);
        if (!sel.length || W.busy) return;
        W.alone = true;
        try {
          if (!Docs.act(k, sel)) await { addalb: addToAlbum, restore }[k](sel);
        } finally {
          W.alone = false;
        }
      },
    });
    Object.assign(window.LLPhotos, api);
    return api;
  }

  window.LLPhotos = { init };
})();
