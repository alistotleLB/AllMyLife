/*
 * Find duplicates: the check itself, in a worker of its own, so the window never waits for it. dupes.js starts it and
 * gives it the photos of the library; it looks at each one it hasn't seen (its small picture, 640 pixels, which is enough),
 * compares it with every one it has, and remembers both in the browser's own database (IndexedDB), never in the library:
 * all of it can be worked out again. A photo is written down together with its matches, in one go, so a stop at any
 * moment (AllMyLife closed, a power cut) loses at most the last few, and the next check carries on from there.
 * Then the videos, by stills of the same moments: a worker can't open a video, so the window does (dupes-films.js) and sends
 * the pictures here. Of a video only its length, its shape and the hashes of a few stills are kept.
 *   in:  { cmd: 'check', turn, library, photos: [{ id, url, of, moves }], films: [{ id, url, of }], known: [ids] }    photos: those to look at (in Recently
 *        deleted too: one restored later has its matches); of: the file it has now; known: every photo the library has; the newest question wins
 *        { cmd: 'whole', ask, photos: [{ file, small, bytes, px, loose, moves }] }   the one that stays first: do all these files open, is each as large as it
 *                                      was put in the library and the picture its small one shows, and do they still show the same photo? (loose: that it
 *                                      differs a little from the first was said; the others have to be a clear match still. moves: as above)
 *        { cmd: 'whole', ask, clear, films: [{ id, url, bytes, part }] }  the same for videos: the first one plays to its end, and shows what each of
 *                                      the others does (part: that some moments differ was said when they were compared; clear: wholeFilm)
 *        { cmd: 'drop', ask }          that answer isn't waited for any more: what is being read for it stops
 *        { cmd: 'opened', library, job, stamps }   the files of a merge that were opened ahead: written down (dupes.js, ready)
 *        { cmd: 'film', want, got, late }   the window's answer about a video (late: none, because it has been minimized for minutes)
 *   out: { ready, pairs, seen, opened1 }   what is known already, at the start of a check (seen: ids looked at; opened1:
 *                                      [job, stamps] of those opened ahead)
 *        { photos, videos, pairs, seen, lost }  as it goes: photos, videos: [looked at, of how many]; pairs and ids since the last word;
 *                                      lost: looked at before, but it can't be opened now, so it is looked at again another time
 *        { ask, ok }                   the answer about a file
 *        { want, film, at } or { want, sound, secs }   stills of a video at these moments, or its sound (dupes-films.js answers)
 *        { over, turn, unread: [ids], late } finished; unread: couldn't be opened just now, tried again next time (late: some
 *                                      only because the window was minimized)
 *        { stopped, turn, why }        'away' (one after another can't be read: the folder is gone), 'store', 'error'
 */
'use strict';
importScripts('lookalike.js');
const L = self.LLLookalike;
const METHOD = 3; // goes up when lookalike.js sees things differently: everything is looked at again
const FILMS = 3; // the same for videos
const AHEAD = 4; // pictures being opened at the same time
const AHEAD2 = 2; // and videos
const AWAY = 25; // this many in a row that can't be read: the folder may be gone (away() asks)
const OPENED = 30 * 864e5; // for so long what was opened ahead holds, while the files stay the same
const SLOW = 30000; // a picture that takes longer isn't waited for (a drive that hangs)

let db = null;
let turn = 0;
let name = '';
const known = { ids: [], at: new Map(), H: new Uint32Array(0), colour: [], ar: [], flat: [], url: new Map() };
const films = new Map(); // id → { id, secs, ar, H, flat, colour }, of every video that was looked at

const asked = (r) => new Promise((yes, no) => {
  r.onsuccess = () => yes(r.result);
  r.onerror = () => no(r.error);
});
async function open(library) {
  if (db && name === library) return;
  if (db) db.close();
  const r = indexedDB.open(`allmylife-lookalikes-${library}`, 2);
  r.onupgradeneeded = () => {
    const add = (n, o) => r.result.objectStoreNames.contains(n) || r.result.createObjectStore(n, o);
    add('prints', { keyPath: 'id' });
    add('pairs', { keyPath: ['a', 'b'] });
    add('about');
    add('films', { keyPath: 'id' });
  };
  db = await asked(r);
  name = library;
  db.onversionchange = () => db.close();
}
const written = (tx) => new Promise((yes, no) => {
  tx.oncomplete = () => yes();
  tx.onabort = tx.onerror = () => no(tx.error);
});
function remember(p) {
  const i = known.ids.length;
  if ((i + 1) * L.WORDS > known.H.length) {
    const more = new Uint32Array(Math.max(4096, known.H.length * 2));
    more.set(known.H);
    known.H = more;
  }
  known.H.set(p.h, i * L.WORDS);
  known.ids.push(p.id);
  known.at.set(p.id, i);
  known.colour.push(p.colour);
  known.ar.push(p.ar);
  known.flat.push(p.flat);
}
// What was written down before. ids: every photo the library has (in Recently deleted too): the others are forgotten.
// now: the videos to look at this time; one that isn't among them is compared with nothing, so it is looked at again later.
// of, url: the file each has now, and the address of what is looked at.
async function read(ids, now, of, url, over) {
  Object.assign(known, { ids: [], at: new Map(), H: new Uint32Array(0), colour: [], ar: [], flat: [] });
  films.clear();
  let tx = db.transaction(['prints', 'pairs', 'films', 'about'], 'readwrite');
  const about = tx.objectStore('about');
  const [was, wasFilms] = await Promise.all([asked(about.get('method')), asked(about.get('films'))]);
  if (was !== METHOD) tx.objectStore('prints').clear();
  if (wasFilms !== FILMS) tx.objectStore('films').clear();
  if (was !== METHOD || wasFilms !== FILMS) {
    for (const p of await asked(tx.objectStore('pairs').getAll())) if (p.film ? wasFilms !== FILMS : was !== METHOD) tx.objectStore('pairs').delete([p.a, p.b]);
    about.delete(JOBS);
    about.put(METHOD, 'method');
    about.put(FILMS, 'films');
  }
  await written(tx);
  const stale = await changed(url, over);
  tx = db.transaction(['prints', 'pairs', 'films'], 'readwrite');
  const [prints, pairs, seen] = await Promise.all(['prints', 'pairs', 'films'].map((n) => asked(tx.objectStore(n).getAll())));
  const here = new Set(ids);
  // (Another file since then, by its name and size, or one of a pair by its tag: looked at again.)
  const as = (p) => here.has(p.id) && !stale.has(p.id) && (!of.has(p.id) || of.get(p.id) === p.of);
  for (const p of prints) as(p) ? remember(p) : tx.objectStore('prints').delete(p.id);
  // (One without a tag: nobody would see that its file changed.)
  for (const f of seen) as(f) && f.tag && now.has(f.id) ? films.set(f.id, f) : tx.objectStore('films').delete(f.id);
  // (And matches only of those that needn't be looked at again.)
  const kept = (id) => known.at.has(id) || films.has(id);
  const left = pairs.filter((p) => (kept(p.a) && kept(p.b)) || void tx.objectStore('pairs').delete([p.a, p.b]));
  await written(tx);
  return left;
}
// Of those that match another: the ones whose file isn't the one that was looked at any more (written again by another program).
// One that can't be asked now stays as it is: a merge asks again. (Several of them: the drive is slow or gone, and what is known isn't held up.)
async function changed(url, over) {
  const tx = db.transaction(['prints', 'pairs', 'films']);
  const all = [...new Set((await asked(tx.objectStore('pairs').getAllKeys())).flat())];
  const was = await Promise.all(all.map((id) => Promise.all(['prints', 'films'].map((n) => asked(tx.objectStore(n).get(id))))));
  const out = new Set();
  const list = was.map(([p, f]) => p || f).filter((p) => p && p.tag && url.has(p.id));
  let bad = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let p = list.pop(); p && bad < 6 && !over(); p = list.pop()) {
      const now = await there(url.get(p.id), 5000);
      bad = now ? 0 : bad + 1;
      if (now && now.tag && now.tag !== p.tag) out.add(p.id);
    }
  }));
  return out;
}
// What was opened ahead of a merge: [job, stamps]. (In 'about', each under 'opened <job>': the library's id, then the ids of its photos.)
const JOBS = IDBKeyRange.bound('opened ', 'opened!');
async function readOpened(ids) {
  const store = db.transaction('about', 'readwrite').objectStore('about');
  const [keys, values] = await Promise.all([asked(store.getAllKeys(JOBS)), asked(store.getAll(JOBS))]);
  const here = new Set(ids);
  const there1 = (job) => job.split(' ').slice(1).every((id, i) => here.has(i ? id.slice(1) : id)); // (those that go have a mark before their id: jobKey)
  return keys.map((k, i) => [k.slice(7), values[i]]).filter(([job, v]) => (v.at > Date.now() - OPENED && v.at <= Date.now() && there1(job)) || void store.delete(`opened ${job}`)).map(([job, v]) => [job, v.stamps]);
}

// A photo's small picture → { grey, tint, colour, flat, ar, px, bytes, tag }, null when it can't be read or opened.
let opened = 0; // small pictures opened for the check (the tests read it)
const FRESH = { merge: true }; // before a merge: not counted
async function look(url, how = {}) {
  if (!how.merge) opened++;
  let pic = null;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(SLOW), cache: 'no-store', ...how }); // (from the disk: the browser keeps a picture for a year)
    if (!r.ok) return null;
    const blob = await r.blob();
    pic = await createImageBitmap(blob); // turned the way its EXIF says
    const k = Math.min(1, 640 / Math.max(pic.width, pic.height));
    const w = Math.max(1, Math.round(pic.width * k));
    const h = Math.max(1, Math.round(pic.height * k));
    const g = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#fff'; // behind a picture with see-through parts, as in the small pictures
    g.fillRect(0, 0, w, h);
    g.imageSmoothingQuality = 'high';
    g.drawImage(pic, 0, 0, w, h);
    return { ...L.print(g.getImageData(0, 0, w, h).data, w, h), ar: pic.width / pic.height, px: pic.width * pic.height, bytes: blob.size, tag: r.headers.get('X-AllMyLife-Tag') };
  } catch {
    return null;
  } finally {
    if (pic) pic.close();
  }
}
/*
 * Before a photo takes the place of its other versions: every one of their files, read from the disk, opens, is as large as
 * the library says, and shows what its small picture does (a file that broke off half-way opens too, grey from there on; one
 * that another program wrote over may be another picture). And they all still show the same photo, the small pictures (what
 * the check compared) and the files.
 */
async function whole({ ask, photos }) {
  const fits = (a, q, loose) => !a.flat && !q.flat && [0, 1, 2, 3].some((turn) => L.shapesFit(a.ar, q.ar, turn) && (loose ? L.verdict({ ...L.compare(a, q, turn), turn }) : !turn && L.verdict(L.compare(a, q)) === 'clear'));
  let best = null;
  for (const { file, small, bytes, px, loose, moves } of photos) {
    const off = merging.get(ask);
    if (!off) return false; // (nobody waits for it any more)
    const read = (ms) => ({ ...FRESH, signal: AbortSignal.any([AbortSignal.timeout(ms), off.signal]) });
    const big = await look(file, read(80000));
    if (!big || big.bytes < bytes || big.px < 0.9 * px) return false; // (broken off, or a smaller picture in its place; one that got words from another program is larger)
    if (moves && (await moving(file)) !== false) return false; // (a sticker that moves, put in its place)
    const p = small && (await look(small, read(SLOW)));
    if (p && !L.itsOwn(big, p)) return false;
    // (The small pictures are what the check compared: as alike as it said then. Without them the files themselves have to be.)
    if (best && (!fits(best.big, big, loose || (best.p && p)) || (best.p && p && !fits(best.p, p, loose)))) return false;
    best = best || { big, p };
  }
  return true;
}
// A WebP or PNG that moves (a sticker): never one of the versions. moves: the file's address, for those. → null: can't be told now.
async function moving(url) {
  try {
    let from = 0;
    let b = null;
    // Those n bytes, null when the file ends before.
    const get = async (at, n) => {
      if (!b || at < from || at + n > from + b.length) {
        const r = await fetch(url, { cache: 'no-store', headers: { Range: `bytes=${at}-${at + 4095}` }, signal: AbortSignal.timeout(SLOW) });
        if (r.status === 416) return null;
        if (!r.ok) throw new Error('unread');
        b = new Uint8Array(await r.arrayBuffer());
        from = r.status === 206 ? at : 0;
      }
      return at + n > from + b.length ? null : b.subarray(at - from, at - from + n);
    };
    const text = (x) => String.fromCharCode(...x);
    const head = await get(0, 16);
    if (!head) return false;
    if (text(head.subarray(8)) === 'WEBPVP8X') return ((await get(20, 1))[0] & 2) > 0;
    if (!text(head).startsWith('\x89PNG')) return false;
    // (A PNG says so in a piece before its picture, but a colour profile or a camera's notes may come first, of any length.)
    for (let at = 8, i = 0; i < 1000; i++) {
      const h = await get(at, 8);
      const kind = h && text(h.subarray(4));
      if (kind === 'acTL') return true;
      if (!h || kind === 'IDAT' || kind === 'IEND') return false;
      at += 12 + new DataView(h.buffer, h.byteOffset, 4).getUint32(0);
    }
    return false;
  } catch {
    return null;
  }
}
// Many in a row can't be read: is it them, or is nothing there any more? A few others, from all over the library, say.
async function away(photos, not) {
  const others = photos.filter((p) => !not.has(p.id));
  const n = Math.min(8, others.length);
  for (let i = 0; i < n; i++) if (await look(others[Math.floor((i * others.length) / n)].url, { cache: 'no-store' })) return false;
  return true;
}
// The last ones looked at closely: a photo often has several candidates.
const near = new Map();
async function closeUp(id) {
  if (near.has(id)) return near.get(id);
  const url = known.url.get(id);
  const p = url ? await look(url) : null;
  if (!p) return null;
  near.set(id, p);
  if (near.size > 48) near.delete(near.keys().next().value);
  return p;
}
// One it may match that can't be opened just now is forgotten: it is looked at again another time, and compared then.
async function matches(id, p, lost) {
  const pairs = [];
  if (p.flat) return pairs;
  const best = new Map();
  for (let turn = 0; turn < 4; turn++) {
    const h = L.hash(p.grey, turn);
    for (let i = 0; i < known.ids.length; i++) {
      if (L.far(known.H, i, h) || known.flat[i] || !L.shapesFit(p.ar, known.ar[i], turn) || L.colourGap(p.colour, known.colour[i], turn) > L.LOOK.colour) continue;
      const b = known.ids[i];
      if (b === id) continue;
      const q = await closeUp(b);
      if (!q) {
        known.flat[i] = true; // (so nothing is compared with it meanwhile)
        known.at.delete(b);
        lost.push(b);
        continue;
      }
      const m = { ...L.compare(p, q, turn), turn };
      if (L.verdict(m) && (!best.has(b) || m.fine > best.get(b).fine)) best.set(b, { a: id, b, ...m });
    }
  }
  return [...best.values()];
}

// ─── videos ───
const wants = new Map(); // what the window was asked → { yes: its answer, whole: the merge's question it is for, false: for the check }
let wantNo = 0;
const ask = (what, whole = false) => new Promise((yes) => {
  wants.set(++wantNo, { yes, whole });
  postMessage({ want: wantNo, by: whole || null, turn, ...what });
});
// The window has been minimized for minutes and was given no pictures: that says nothing about the video.
const LATE = new Error('minimized');
// → { secs, ar, prints } at those moments, null when it can't be opened. Throws LATE.
async function stills(url, at, whole) {
  const r = await ask({ film: url, at }, whole);
  if (r === LATE) throw LATE;
  if (!r) return null;
  const prints = r.pics.map((pic) => {
    const g = new OffscreenCanvas(pic.width, pic.height).getContext('2d', { willReadFrequently: true });
    g.drawImage(pic, 0, 0);
    const p = L.print(g.getImageData(0, 0, pic.width, pic.height).data, pic.width, pic.height);
    pic.close();
    return p;
  });
  return { secs: r.secs, ar: r.ar, prints };
}
/*
 * Two videos, still by still (a, b: { url, secs }). Where one doesn't match, the frames around it in the other are tried:
 * (or matches less than well) a copy may run a few frames ahead or behind (ahead: seconds of b), and then the next stills are looked for there first.
 * → { seen: the stills that match, ahead, off: one doesn't (all: how many, and the others are looked at too) },
 *   { bad: 'a' or 'b' } for one that can't be opened, null when it was stopped.
 */
const STEPS = Array.from({ length: 2 * L.FILM.shift + 1 }, (_, i) => (i - L.FILM.shift) / 30);
const FEW = STEPS.filter((x) => Math.abs(x) < 0.08); // once it is known how far ahead the other one is
const BESIDE = [-1 / 30, 0, 1 / 30];
async function closeFilms(a, b, parts, { over = () => false, ahead = 0, all = false, sure = all } = {}) {
  const secs = Math.min(a.secs, b.secs);
  const seen = [];
  let off = 0;
  // Before a merge all of them are asked for at once: so each video is opened once, however many merges wait beside it.
  // (One that can't be had fails them all: then one at a time.)
  let single = !all;
  let P = null;
  let Q = null; // { from: the first part it has, ahead, prints }
  const has = (r, i) => !!r && i - r.from < r.prints.length;
  for (let i = 0; i < parts.length; i++) {
    const t = parts[i] * secs;
    const n = single ? i + 1 : parts.length;
    const some = (url, plus) => stills(url, parts.slice(i, n).map((x) => x * secs + plus), all).then((r) => r && { from: i, ahead: plus, prints: r.prints });
    const [p, q] = await Promise.all([has(P, i) ? P : some(a.url, 0), has(Q, i) && Q.ahead === ahead ? Q : some(b.url, ahead)]);
    if (over()) return null;
    if ((!p || !q) && !single) {
      single = true;
      P = Q = null;
      i--;
      continue;
    }
    if (!p || !q) return { bad: (p ? '' : 'a') + (q ? '' : 'b') };
    P = p;
    Q = q;
    let m = L.still(p.prints[i - p.from], q.prints[i - q.from], sure);
    if (!m.v || m.v === 'look') {
      // (In a very short video fewer frames: a scene of a tenth of a second would fit between them.)
      const steps = sure && !all ? FEW.filter((x) => Math.abs(x) < Math.max(0.04, secs * 0.016)).map((x) => x + ahead) : STEPS;
      const r = await stills(b.url, steps.map((x) => t + x), all);
      if (over()) return null;
      if (!r) return { bad: 'b' };
      // (Also the frames beside it in the first one: at another frame rate, not every frame is in both.)
      const near = await stills(a.url, BESIDE.map((x) => t + x), all);
      if (over()) return null;
      if (!near) return { bad: 'a' };
      let best = { gap: Infinity };
      near.prints.forEach((x, k) => r.prints.forEach((y, j) => {
        const gap = L.gap(x, y);
        if (gap < best.gap) best = { gap, x, y, ahead: steps[j] - BESIDE[k] };
      }));
      const now = L.still(best.x, best.y, sure);
      if (m.v && now.v !== 'clear') {
        seen.push({ ...m, at: t });
        if (sure && !all) return { seen, ahead, off }; // (not a clear match any more, whatever the others show)
        continue;
      }
      m = now;
      if (!m.v) {
        off++;
        if (all) continue;
        return { seen, ahead, off };
      }
      if (!sure || all) ahead = best.ahead; // (known already: it doesn't wander off round a scene that is only in one)
    }
    seen.push({ ...m, at: t });
  }
  return { seen, ahead, off };
}
/*
 * Do both begin and end with the same picture? Around a moment the frames beside it are tried too, so another beginning or
 * ending after a picture that stands still would go unseen: here the first and the last frame of each have to be among the
 * other's first and last ones. (Of one that begins a few frames later, the other's first frame may be in neither: then they
 * have to move evenly there, without a cut, and be roughly alike.) → { off }, { bad }, null as closeFilms.
 */
async function sameEnds(a, b, over) {
  const n = L.FILM.shift;
  const at = (secs) => [...Array.from({ length: n + 1 }, (_, i) => i / 30), ...Array.from({ length: n }, (_, i) => secs - (n - i) / 30 - 0.02), Infinity];
  const [p, q] = await Promise.all([stills(a.url, at(a.secs)), stills(b.url, at(b.secs))]);
  if (over()) return null;
  if (!p || !q) return { bad: (p ? '' : 'a') + (q ? '' : 'b') };
  const moves = (x) => {
    if (L.still(x[0], x[x.length - 1], true).v === 'clear') return false;
    const steps = x.slice(1).map((y, i) => L.gap(x[i], y));
    return Math.max(...steps) * steps.length <= 4 * steps.reduce((t, v) => t + v, 0);
  };
  const found = (f, own, list) => {
    const y = list.reduce((m, x) => (L.gap(f, x) < L.gap(f, m) ? x : m));
    const { v } = L.still(f, y, true);
    return v === 'clear' || v === 'dark' || (moves(own) && L.alike(f, y));
  };
  const both = (x, y) => found(x[0], x.slice(0, n + 1), y.slice(0, n + 1)) && found(x[x.length - 1], x.slice(-n - 1), y.slice(-n - 1));
  return { off: !both(p.prints, q.prints) || !both(q.prints, p.prints) };
}
const sounds = new Map(); // the last ones listened to: url → the window's answer
async function soundOf(f) {
  if (!sounds.has(f.url)) {
    const r = await ask({ sound: f.url, secs: f.secs });
    if (!r) return null;
    sounds.set(f.url, r);
    if (sounds.size > 40) sounds.delete(sounds.keys().next().value);
  }
  return sounds.get(f.url);
}
// The videos one matches. A copy without sound, or with another sound, is one to look at. → null: it can't be opened now.
async function filmMatches(f, url, lost, over) {
  const pairs = [];
  for (const g of [...films.values()]) {
    if (g.id === f.id || !url.has(g.id) || !L.filmsNear(f, g)) continue;
    const A = { url: url.get(f.id), secs: f.secs };
    const B = { url: url.get(g.id), secs: g.secs };
    const r = await closeFilms(A, B, L.FILM.close, { over });
    if (over()) return null;
    let bad = r.bad;
    let m = bad || r.off ? { v: '' } : L.filmVerdict(r.seen);
    if (m.v) m.ahead = r.ahead;
    if (m.v === 'clear') {
      // The same so far: then at many more moments, for a scene that is only in one of them.
      const s = await closeFilms(A, B, L.FILM.more, { over, ahead: r.ahead, sure: true });
      if (over()) return null;
      bad = s.bad;
      if (!bad) m = { ...(s.off ? { ...m, v: 'look', why: 'part' } : L.filmVerdict([...r.seen, ...s.seen])), ahead: r.ahead };
      if (!bad && m.v === 'clear') {
        const e = await sameEnds(A, B, over);
        if (over()) return null;
        bad = e.bad;
        if (e.off) m = { ...m, v: 'look', why: 'part' };
      }
    }
    if (m.v && !bad) {
      const x = await soundOf(A);
      if (over()) return null;
      const y = await soundOf(B);
      if (over()) return null;
      bad = (x ? '' : 'a') + (y ? '' : 'b');
      if (!bad) {
        const why = !!x.none !== !!y.none ? 'quiet' : x.none ? '' : !x.curve || !y.curve ? 'unheard' : L.sameSound(x.curve, y.curve) ? '' : 'sound';
        const has = (s) => (s.none ? 0 : s.curve || s.has ? 1 : null);
        m = { ...m, v: why ? 'look' : m.v, why: m.why === 'part' ? 'part' : why || m.why, sa: has(x), sb: has(y) };
      }
    }
    if (bad && bad.includes('b')) films.delete(g.id), lost.push(g.id);
    if (bad && bad.includes('a')) return null;
    if (bad) continue;
    if (m.v) pairs.push({ a: f.id, b: g.id, film: true, turn: 0, ...m });
  }
  return pairs;
}
const there = (url, ms = SLOW) => fetch(url, { method: 'HEAD', cache: 'no-store', headers: { 'X-AllMyLife-Tag': '1' }, signal: AbortSignal.timeout(ms) }).then((r) => r.ok && { bytes: Number(r.headers.get('Content-Length')) || null, tag: r.headers.get('X-AllMyLife-Tag') }, () => false);
/*
 * Before a video takes the place of its other versions: every file is as large as when it was put in the library (so nothing
 * broke off, and it is the one that was compared), the one that stays plays to its end, and it shows what each of the others
 * does, at other moments than the check looked at. The addresses are new ones, so they are read from the disk again.
 * clear: the check called all of them the same, at 19 moments, at both ends and by their sound. While every file is still
 * the very one it looked at (its tag), that holds, and none is opened again.
 */
// Did the check itself write down that this one and each of the others are a clear match?
async function foundClear(id, others) {
  try {
    const store = db.transaction('pairs').objectStore('pairs');
    const two = await Promise.all(others.map((x) => Promise.all([[id, x], [x, id]].map((key) => asked(store.get(key))))));
    return two.every(([p, q]) => (p || q) && (p || q).film && (p || q).v === 'clear');
  } catch {
    return false;
  }
}
const merging = new Map(); // the questions still waited for → what stops the reading for them
async function wholeFilm({ ask: no, clear, films: [best, ...others] }) {
  const over = () => !merging.has(no);
  if (clear && (await foundClear(best.id, others.map((x) => x.id)))) {
    const same = await Promise.all([best, ...others].map(async ({ id, url, bytes }) => {
      const was = films.get(id);
      const now = was && was.tag && (await there(url));
      return !!now && now.tag === was.tag && (!bytes || now.bytes === bytes);
    }));
    if (over()) return false;
    if (same.every(Boolean)) return true;
  }
  const as = async ({ url, bytes }) => {
    const file = await there(url);
    return file && !over() && (!bytes || file.bytes === bytes); // (its sound isn't compared again, so another size is another file)
  };
  if (!(await as(best))) return false;
  const a = await stills(best.url, [0, Infinity], no); // (Infinity: its last picture)
  if (!a) return false;
  for (const other of others) {
    if (over()) return false;
    const b = (await as(other)) && (await stills(other.url, [0], no));
    if (!b || over() || Math.abs(a.secs - b.secs) > L.FILM.secs) return false;
    let lit = 0;
    // (Black in both at every one of these moments says nothing: then at the ones the check looked at.)
    for (const parts of [L.FILM.last, L.FILM.close]) {
      if (lit) break;
      const r = await closeFilms({ url: best.url, secs: a.secs }, { url: other.url, secs: b.secs }, parts, { over, all: no });
      if (!r || r.bad) return false;
      lit = r.seen.filter((x) => x.v !== 'dark').length;
      if (r.off && !(other.part && lit > r.off)) return false; // (some moments may differ when the person was told so)
    }
    if (!lit) return false;
  }
  return true;
}
// Nothing can be read: is any other video there?
async function awayFilms(list, not) {
  const others = list.filter((p) => !not.has(p.id));
  const n = Math.min(8, others.length);
  for (let i = 0; i < n; i++) if (await there(others[Math.floor((i * others.length) / n)].url)) return false;
  return true;
}

async function check(m) {
  const mine = m.turn;
  opened = 0;
  const over = () => mine !== turn;
  if (over()) return; // (it waited, and a newer question came)
  await open(m.library);
  const list = [...m.photos, ...m.films];
  const of = new Map(list.map((p) => [p.id, p.of]));
  const pairs = await read(m.known, new Set(m.films.map((p) => p.id)), of, new Map(list.map((p) => [p.id, p.url])), over);
  const opened1 = await readOpened(m.known).catch(() => []); // (only a cache)
  if (over()) return;
  sounds.clear();
  known.url = new Map(m.photos.map((p) => [p.id, p.url]));
  near.clear();
  const todo = m.photos.filter((p) => !known.at.has(p.id));
  const todoFilms = m.films.filter((p) => !films.has(p.id));
  // Always counted from what is known: one that is lost isn't among them any more.
  const counted = () => ({ photos: [m.photos.filter((p) => known.at.has(p.id)).length, m.photos.length], videos: [films.size, m.films.length] });
  postMessage({ turn: mine, ready: true, pairs, opened1, seen: [...known.ids, ...films.keys()], ...counted() });
  const looks = new Map();
  const unread = [];
  const again = new Set(); // every one of `lost`
  let batch = [];
  let found = [];
  let lost = [];
  let row = 0; // that couldn't be read, one after another
  let said = performance.now();
  const say = async () => {
    if (batch.length || lost.length) {
      const tx = db.transaction(['prints', 'pairs', 'films'], 'readwrite');
      // (One that can't be opened any more takes its matches with it: they are found again when it can.)
      const no = new Set(lost);
      found = found.filter((p) => !no.has(p.a) && !no.has(p.b));
      if (lost.length) for (const [a, b] of await asked(tx.objectStore('pairs').getAllKeys())) if (no.has(a) || no.has(b)) tx.objectStore('pairs').delete([a, b]);
      for (const p of batch) tx.objectStore(p.H ? 'films' : 'prints').put(p);
      for (const p of found) tx.objectStore('pairs').put(p);
      for (const id of lost) for (const n of ['prints', 'films']) tx.objectStore(n).delete(id);
      await written(tx);
    }
    if (!over()) postMessage({ turn: mine, ...counted(), pairs: found, seen: batch.map((p) => p.id), lost });
    batch = [];
    found = [];
    lost = [];
    said = performance.now();
  };
  for (let i = 0; i < todo.length; i++) {
    for (let j = i; j < Math.min(todo.length, i + AHEAD); j++) if (!looks.has(j)) looks.set(j, look(todo[j].url));
    const { id, moves } = todo[i];
    let p = await looks.get(i);
    looks.delete(i);
    if (over()) return;
    const moved = p && moves ? await moving(moves) : false;
    if (moved) p.flat = true; // (written down, and compared with nothing)
    if (moved === null) p = null;
    const got = p && (await matches(id, p, lost));
    for (const x of lost) again.add(x);
    if (over()) return void (await say()); // (what can't be opened any more is written down first)
    if (!got) {
      unread.push(id);
      if (++row >= AWAY) {
        if ((await away(m.photos, new Set(unread))) && (!m.films.length || (await awayFilms(m.films, new Set())))) {
          if (over()) return;
          await say();
          return postMessage({ turn: mine, stopped: true, why: 'away' });
        }
        if (over()) return;
        row = 0;
      }
      continue;
    }
    row = 0;
    const print = { id, of: of.get(id), tag: p.tag, h: L.hash(p.grey), colour: p.colour, ar: p.ar, flat: p.flat };
    remember(print);
    near.set(id, p);
    if (near.size > 48) near.delete(near.keys().next().value);
    batch.push(print);
    found.push(...got);
    if (performance.now() - said > 400 || batch.length >= 200) await say();
  }
  await say();
  // The videos. (The window hears of it: new photos don't wait for the end of these.)
  if (!over() && todoFilms.length) postMessage({ turn: mine, films: true });
  const url = new Map(m.films.map((p) => [p.id, p.url]));
  // (Its tag from before it is opened: one written meanwhile is looked at again. Without one it is tried another time.)
  const lookAt = async (u) => {
    const now = await there(u);
    if (over() || !now || !now.tag) return null; // (over: nothing is asked in the name of the check that came after)
    const r = await stills(u).catch(late);
    return r === LATE ? r : r && { ...r, tag: now.tag };
  };
  const late = (e) => {
    if (e !== LATE) throw e;
    return LATE;
  };
  let waited = false; // some have to be looked at when the window is back
  looks.clear();
  row = 0;
  for (let i = 0; i < todoFilms.length; i++) {
    if (over()) return;
    for (let j = i; j < Math.min(todoFilms.length, i + AHEAD2); j++) if (!looks.has(j)) looks.set(j, lookAt(todoFilms[j].url));
    const { id } = todoFilms[i];
    const r = await looks.get(i);
    looks.delete(i);
    if (over()) return;
    let f = null;
    let got = null;
    if (r && r !== LATE) {
      f = { id, of: of.get(id), tag: r.tag, secs: r.secs, ar: r.ar, H: new Uint32Array(r.prints.length * L.WORDS), flat: r.prints.map((p) => p.flat), colour: r.prints.map((p) => p.colour) };
      r.prints.forEach((p, k) => f.H.set(L.hash(p.grey), k * L.WORDS));
      got = await filmMatches(f, url, lost, over).catch(late); // (LATE: those it was compared with keep what they have)
      for (const x of lost) again.add(x);
      if (over()) return void (await say());
    }
    if (r === LATE || got === LATE) {
      waited = true;
      got = null;
    }
    if (!got) {
      unread.push(id);
      // (One this computer can't play is only that. Many whose file isn't there: the folder is gone.)
      if (await there(todoFilms[i].url)) row = 0;
      else if (++row >= AWAY) {
        if ((await awayFilms(m.films, new Set(unread))) && (!m.photos.length || (await away(m.photos, new Set(unread))))) {
          if (over()) return;
          await say();
          return postMessage({ turn: mine, stopped: true, why: 'away' });
        }
        row = 0;
      }
      if (over()) return;
      continue;
    }
    row = 0;
    films.set(id, f);
    batch.push(f);
    found.push(...got);
    await say();
  }
  await say();
  if (!over()) postMessage({ turn: mine, over: true, opened, late: waited, unread: [...new Set([...unread, ...again])] });
}

let job = Promise.resolve();
onmessage = ({ data: m }) => {
  if (m.cmd === 'film') {
    const w = wants.get(m.want);
    wants.delete(m.want);
    return void (w ? w.yes(m.late ? LATE : m.got) : m.got && m.got.pics && m.got.pics.forEach((p) => p.close()));
  }
  if (m.cmd === 'opened') {
    try {
      if (db && name === m.library) db.transaction('about', 'readwrite').objectStore('about').put({ stamps: m.stamps, at: Date.now() }, `opened ${m.job}`);
    } catch {} // (only a cache)
    return;
  }
  if (m.cmd === 'drop') return void (merging.has(m.ask) && merging.get(m.ask).abort(), merging.delete(m.ask));
  if (m.cmd === 'whole') merging.set(m.ask, new AbortController());
  if (m.cmd === 'whole') return void (m.films ? wholeFilm(m) : whole(m)).finally(() => (merging.delete(m.ask), m.films && postMessage({ shut: m.films.map((f) => f.url) }))).then((ok) => postMessage({ ask: m.ask, ok }), () => postMessage({ ask: m.ask, ok: false }));
  turn = m.turn; // whatever runs stops at its next step
  for (const [n, w] of [...wants]) if (!w.whole) wants.delete(n), w.yes(null); // (and waits for nothing: a hidden window answers late)
  // One at a time, and one window at a time: another AllMyLife window's check is waited for, and what it found is read.
  job = job.then(() => (m.turn === turn ? navigator.locks.request(`allmylife-lookalikes-${m.library}`, () => check(m)) : null)).catch((e) => {
    if (m.turn === turn) postMessage({ turn: m.turn, stopped: true, why: e && e.name === 'QuotaExceededError' ? 'store' : 'error', text: String((e && e.message) || e).slice(0, 200) });
  });
};
