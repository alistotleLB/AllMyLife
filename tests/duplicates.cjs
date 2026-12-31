/*
 * Find duplicates: the matching, the check in the background, the Duplicates view, comparing, and above all what
 * "Use the best ones everywhere" does to memories, posts, days and albums. Made-up pictures only (public/example).
 *   npm test -- --only dupmatch   which copies match, and that crops, filters, words on a picture and a burst don't
 *   dupmerge   no photo ever leaves a memory, a post, a day or an album; what the others had is kept; one Undo and one
 *              Redo give back exactly what was; Keep both is remembered, after a restart too
 *   duprules   where the versions disagree: date, place, words (LLDupes.mergeOps, and the timeline's half)
 *   dupcheck   the check: stopped half-way and carried on, new photos only, the folder away, changes meanwhile, a
 *              library made by an older version
 *   dupjoin    beside people tags and the older versions: people on both versions, Undo histories of versions 1 to 4, a
 *              library of either test copy from before the join, and a timeline that is replaced meanwhile
 *   dupsure    what the audit of 27 December 2026 found: files that changed or went, before a merge and before its Redo,
 *              one deleted meanwhile, many import keys, photos on two days, what couldn't be opened
 *   dupagreed  a merge is what was agreed to, or nothing: changed in another window, another verdict, a file that went, an edit
 *              during a Redo, a damaged history; and what the library and the limits of the matching say of it
 *   dupfaults  what the look at the speed of 29 December 2026 found: a Redo as strict as it was agreed to, a check given up
 *              while it asks for a video, a video without a tag, a minimized window, the counter
 *   dupview    the list and the comparison: mouse, keys, small windows, the empty and other states [--shots <dir>]
 *   dupspeed   20,000 photos and 2,000 of them in two versions
 *   dupfilms   videos: which copies match, the one with sound stays, both play together, a broken file never takes over
 *              (the videos: tools/make-films.cjs)
 *   dupapp     the same in the desktop app
 */
'use strict';
const fs = require('fs');
const path = require('path');
const D = require('./library-db.cjs');
const { hands } = require('./photos.cjs');
const { expect, readDb } = D;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const eq = (a, b, what) => expect(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)}, not ${JSON.stringify(b)}`);

/*
 * The made-up library: [id, picture, width, what is recorded about it]. best/small pairs of the same picture; a burst;
 * a photo and its cropped, filtered and written-on copies.
 */
const R = (id, src, w, more = {}) => ({ id, src, w, ...more });
const STOCK = [
  R('dutrambig1', 'lisbontram', 1512, { ar: 3 / 4, taken: '2024-03-09T10:20:31', taken_from: 'exif', lat: 38.71, lon: -9.13, place: 'Lisbon, Portugal', place_from: 'exif' }),
  R('dutramsml1', 'lisbontram', 360, { ar: 3 / 4, source: 'facebook', time: '2024-03-09T19:00:00', ikey: 'fb-tram', caption: 'Our tram, finally!' }),
  R('ducapebig1', 'capetown', 2016, { ar: 3 / 2, taken: '2025-04-02T08:15:00', taken_from: 'exif' }),
  R('ducapemid1', 'capetown', 1080, { ar: 3 / 2, source: 'instagram', time: '2025-04-02T18:00:00', ikey: 'ig-cape' }),
  R('ducapesml1', 'capetown', 480, { ar: 3 / 2, source: 'facebook', time: '2025-04-02T18:05:00', ikey: 'fb-cape' }),
  R('dulemonbg1', 'lemontree', 1800, { taken: '2026-03-14T11:00:00', taken_from: 'exif' }),
  R('dulemonsm1', 'lemontree', 480, { source: 'instagram', time: '2026-03-14T20:00:00', ikey: 'ig-lemon' }),
  R('dubookbig1', 'bookfair', 2016, { ar: 3 / 2, taken: '2025-06-08T16:00:00', taken_from: 'exif' }),
  R('dubooksml1', 'bookfair', 480, { ar: 3 / 2, source: 'facebook', time: '2025-06-08T21:00:00', ikey: 'fb-book' }),
  R('dunorthbg1', 'northernlights', 2016, { ar: 3 / 2, taken: '2019-09-06T23:10:00', taken_from: 'exif' }),
  R('dunorthsm1', 'northernlights', 480, { ar: 3 / 2, filter: 'saturate(1.12) brightness(1.06)', source: 'facebook', time: '2019-09-07T09:00:00', ikey: 'fb-north' }),
  // Not duplicates: a burst (the camera's moments differ), a crop, a filter, words on it, and a photo of its own.
  R('duburst001', 'surfericeira', 1200, { taken: '2019-07-14T12:00:01', taken_from: 'exif' }),
  R('duburst002', 'surfericeira', 1200, { taken: '2019-07-14T12:00:02', taken_from: 'exif', shift: 0.002 }),
  R('ducropped1', 'surfericeira', 1000, { crop: 0.1 }),
  R('dukitebig1', 'kites', 1600),
  R('dugreyone1', 'kites', 900, { filter: 'grayscale(1)' }),
  R('dutextone1', 'kites', 900, { text: 'Good morning' }),
  R('dualonepic', 'sundays', 900),
];
// Draws the pictures in the page, uploads them, and puts them in the library.
async function stock(b, list = STOCK) {
  const recs = await b.ev(`(async () => {
    const out = [];
    for (const r of ${JSON.stringify(list)}) {
      const im = await createImageBitmap(await (await fetch('example/' + r.src + '.webp')).blob());
      const W = r.w;
      const ar = r.ar || im.width / im.height;
      const H = Math.round(W / ar);
      const c = new OffscreenCanvas(W, H);
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      if (r.filter) g.filter = r.filter;
      const cut = [Math.min(im.width, im.height * ar), Math.min(im.height, im.width / ar)]; // the part of it with that shape
      const cx = (im.width - cut[0] * (1 - (r.crop || 0))) / 2;
      const cy = (im.height - cut[1] * (1 - (r.crop || 0))) / 2;
      const z = r.shift ? 1.02 : 1;
      g.drawImage(im, cx + im.width * (r.shift || 0), cy, (im.width - 2 * cx) / z, (im.height - 2 * cy) / z, 0, 0, W, H);
      g.filter = 'none';
      if (r.text) { g.font = 'bold ' + H * 0.12 + 'px sans-serif'; g.fillStyle = '#fff'; g.fillText(r.text, W * 0.08, H * 0.5); }
      let pic = c;
      if (r.turn) { pic = new OffscreenCanvas(H, W); const t = pic.getContext('2d'); t.translate(H, 0); t.rotate(Math.PI / 2); t.drawImage(c, 0, 0); }
      const blob = await pic.convertToBlob({ type: 'image/jpeg', quality: r.w < 1500 ? 0.75 : 0.9 });
      const k = Math.min(1, 640 / Math.max(pic.width, pic.height));
      const t = new OffscreenCanvas(Math.round(pic.width * k), Math.round(pic.height * k));
      const tg = t.getContext('2d');
      tg.imageSmoothingQuality = 'high';
      tg.drawImage(await createImageBitmap(blob), 0, 0, t.width, t.height);
      for (const [name, body] of [[r.id + '.jpg', blob], [r.id + '.thumb.jpg', await t.convertToBlob({ type: 'image/jpeg', quality: 0.85 })]]) {
        const a = await fetch('api/photos/' + name, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body });
        if (!a.ok) throw new Error(name + ' was not taken: ' + a.status);
      }
      out.push([r.id, { kind: 'photo', origin: 'import', source: r.source || null, file: 'photos/' + r.id + '.jpg', thumb: 'photos/' + r.id + '.thumb.jpg', poster: null, w: pic.width, h: pic.height, bytes: blob.size, secs: null, caption: r.caption || null, ikey: r.ikey || null, keys: null, album: null, story: null, time: r.time || null, taken: r.taken || null, taken_from: r.taken_from || null }]);
    }
    return out;
  })()`);
  expect(await b.ev(`__allmylifeUndo.lib.change('Made-up photos', ${JSON.stringify(recs.map(([id, r]) => ['itemrec', id, r]))})`), 'the library took no pictures');
  const placed = list.filter((r) => r.place).flatMap((r) => ['lat', 'lon', 'place', 'place_from'].map((f) => ['set', r.id, f, r[f]]));
  if (placed.length) expect(await b.ev(`__allmylifeUndo.lib.change('Places', ${JSON.stringify(placed)})`), 'the library took no places');
}
// The places the pictures are used in: memories, a Facebook and an Instagram layer with days and posts, albums.
async function places(b) {
  await b.ev(`__allmylifeUndo.change((d) => {
    const ev = (id) => d.events.find((e) => e.id === id);
    const put = (id, items, cover, more = {}) => Object.assign(ev(id), { items, coverItem: cover }, more);
    put('e14', ['dutrambig1', 'dualonepic'], 'dutrambig1');
    put('e45', ['ducapebig1'], 'ducapebig1');
    put('e58', ['dubooksml1'], 'dubooksml1');
    put('e42', ['dunorthsm1', 'dunorthbg1'], 'dunorthsm1');
    const base = (id, layerId, start, kind, part) => ({ id, layerId, title: '', start, end: '', notes: '', links: [], people: [], tags: [], related: [], place: null, photos: [], cover: null, source: { kind, part, day: start, ...(part === 'posts' ? { pics: true } : {}) } });
    d.layers.push({ id: 'l_fb', name: 'Facebook photos', color: '#1877f2', icon: '', kind: 'moment', size: 1, from: 'facebook:media' });
    d.layers.push({ id: 'l_ig', name: 'Instagram photos', color: '#c13584', icon: '', kind: 'moment', size: 1, from: 'instagram:media' });
    const post = (id, time, text, items) => ({ id, time, title: '', cat: 'other', text, items, key: 'k' + id });
    d.events.push({ ...base('fb0309', 'l_fb', '2024-03-09', 'facebook', 'posts'), items: ['dutramsml1'], coverItem: 'dutramsml1', posts: [post('p1', '2024-03-09T19:00:00', 'Weekend!', ['dutramsml1'])] });
    d.events.push({ ...base('fb0402', 'l_fb', '2025-04-02', 'facebook', 'posts'), items: ['ducapesml1', 'dualonepic'], coverItem: 'ducapesml1', posts: [post('p2', '2025-04-02T18:05:00', 'Table Mountain', ['ducapesml1', 'dualonepic']), post('p3', '2025-04-02T21:00:00', 'Again, because', ['ducapesml1'])] });
    d.events.push({ ...base('fb0608', 'l_fb', '2025-06-08', 'facebook', 'posts'), items: ['dubooksml1'], posts: [post('p4', '2025-06-08T21:00:00', '', ['dubooksml1'])] });
    d.events.push({ ...base('ig0402', 'l_ig', '2025-04-02', 'instagram', 'media'), items: ['ducapemid1'], coverItem: 'ducapemid1' });
    d.events.push({ ...base('ig0314', 'l_ig', '2026-03-14', 'instagram', 'media'), items: ['dulemonsm1'], coverItem: 'dulemonsm1' });
  }, 'Places')`);
  const album = (id, name, ...ids) => [['albumrec', id, { name, parent: null, kind: 'you', import: null, deleted: null }], ...ids.map((x) => ['album', x, id, true])];
  expect(await b.ev(`__allmylifeUndo.lib.change('Albums', ${JSON.stringify([...album('albLisbon', 'Lisbon', 'dutrambig1'), ...album('albCape', 'Cape Town', 'ducapebig1'), ...album('albFb', 'Best of Facebook', 'dutramsml1', 'ducapesml1', 'dubooksml1'), ['tag', 'dutramsml1', 'tram', true], ['tag', 'dutrambig1', 'lisbon', true]])})`), 'no albums');
  await b.ev('__allmylifeUndo.save()');
}
const dup = (b) => b.ev('__allmylifeDupes.state()');
const groups = (b) => b.ev('__allmylifeDupes.groups()');
const checked = (b, ms = 30000) => b.waitFor(`__allmylifeDupes.state().state === 'done'`, ms).catch(async () => { throw new Error(`the check did not finish: ${JSON.stringify(await dup(b))}`); });
// Opens the Duplicates view, and waits for the check.
async function openView(b, done = true) {
  const h = hands(b);
  await h.ready();
  await h.open();
  await h.view('dupes');
  if (done) await checked(b);
  await sleep(450); // (the screen follows a moment later)
}
/*
 * Everything the app holds: the memories and every photo's record (what one Undo must give back, to the letter).
 * (updatedAt, by and rev say when and by which change something was last written, Undo included.)
 */
// Two of them are the same, or the first thing that differs.
function same(a, b, what, at = '') {
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) same(a[k], b[k], what, `${at}/${(a[k] && a[k].id) || k}`);
  } else if (at.endsWith('/on_timeline') && !a && !b) return; // (0, or not said yet of one that was just added)
  else expect(a === b || JSON.stringify(a) === JSON.stringify(b), `${what}: ${at} is ${JSON.stringify(a)}, not ${JSON.stringify(b)}`);
}
const snap = (b) => b.ev(`(() => { __allmylifeUndo.pics.closeAll(); const flat = (v) => (Array.isArray(v) ? v.map(flat) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).filter((k) => !['updatedAt', 'by', 'rev'].includes(k)).sort().map((k) => [k, flat(v[k])])) : v); return { events: flat(__allmylifeUndo.live().events), items: flat(__allmylifeUndo.lib.ids().map((id) => Object.fromEntries(Object.entries(__allmylifeUndo.lib.item(id)).filter(([, v]) => v != null)))), albums: flat(__allmylifeUndo.lib.albums()) }; })()`);
/*
 * The promise: every memory, post, day and album that had a photo has it still, or the one that took its place, as many
 * pictures as before (two versions of one photo count once), in the same order, with a picture on its front.
 */
function nothingLeft(was, is, to, what) {
  const at = (id) => to[id] || id;
  const live = new Map(is.items.map((x) => [x.id, x]));
  // (A day of the Photos layer works its pictures out: duprules looks at what those show.)
  const places = (s) => s.events.filter((e) => !e.photosDay).flatMap((e) => [[e.id, e.items || []], ...(e.posts || []).map((p) => [`${e.id}/${p.id}`, p.items || []]), [`${e.id} cover`, e.coverItem ? [e.coverItem] : []]]);
  const now = new Map(places(is));
  let n = 0;
  for (const [id, list] of places(was)) {
    const want = [...new Set(list.map(at))];
    n += want.length;
    eq(now.get(id), want, `${what}: the pictures of ${id}`);
    for (const x of want) expect(live.get(x) && !live.get(x).deleted_at, `${what}: ${id} shows ${x}, which is in Recently deleted`);
  }
  eq(is.events.length, was.events.length, `${what}: the number of memories`);
  for (const a of was.albums) {
    const members = (s) => s.items.filter((x) => a.id in x.albums && !x.deleted_at).map((x) => x.id);
    const want = [...new Set(members(was).map(at))].sort();
    n += want.length;
    eq(members(is).sort(), want, `${what}: the photos of the album ${a.name}`);
  }
  return n;
}
// Enter on the focused button (browser.cjs' key() sends no text, which a button waits for).
async function enter(b) {
  const k = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 };
  await b.cdp('Input.dispatchKeyEvent', { type: 'keyDown', text: '\r', ...k });
  await b.cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...k });
  await sleep(300);
}
// A button of a row, brought into sight first.
async function row(b, key, act) {
  const sel = `[data-dup-row="${key}"]`;
  await b.waitFor(`!!document.querySelector('${sel}')`, 4000).catch(() => { throw new Error(`${key} is not in the list`); });
  await b.ev(`(document.querySelector('${sel}').scrollIntoView({ block: 'center' }), 1)`);
  await sleep(120);
  await b.click(`${sel} [data-dup="${act}"]`);
}
const shot = async (b, shots, name) => shots && (await sleep(350), await b.shot(path.join(shots, `${name}.png`)));


// ---------- the matching ----------
async function matching({ withDemo }) {
  await withDemo('dupmatch', async (b) => {
    // Every made-up picture, copied and changed in the page: what the rules make of each.
    const pics = fs.readdirSync(path.join(__dirname, '../public/example')).filter((f) => f.endsWith('.webp'));
    const out = await b.ev(`(async () => {
      const L = LLLookalike;
      const canvas = (w, h) => { const c = new OffscreenCanvas(w, h); const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; return [c, g]; };
      const jpg = async (c, q) => createImageBitmap(await c.convertToBlob({ type: 'image/jpeg', quality: q }));
      const make = async (im, { w = 1400, q = 0.9, filter = '', crop = 0, dx = 0, text = 0, patch = 0, date = 0, dot = 0, dyed = 0, turn = 0 } = {}) => {
        const W = Math.round(w); const H = Math.round((w * im.height) / im.width);
        const [c, g] = canvas(W, H);
        if (filter) g.filter = filter;
        const cx = (im.width * crop) / 2; const cy = (im.height * crop) / 2; const z = dx ? 1 + 2 * dx : 1;
        g.drawImage(im, cx + im.width * dx, cy, (im.width - 2 * cx) / z, (im.height - 2 * cy) / z, 0, 0, W, H);
        g.filter = 'none';
        if (text) { g.font = 'bold ' + H * text + 'px sans-serif'; g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = H * 0.008; g.fillText('Good morning', W * 0.1, H * 0.6); g.strokeText('Good morning', W * 0.1, H * 0.6); }
        if (patch) g.drawImage(im, im.width * 0.1, im.height * 0.1, im.width * patch, im.height * patch, W * 0.5, H * 0.55, W * patch, H * patch);
        // (What the audit found: a camera's date in a corner, a small red dot, words that are only another colour, as bright as what is behind them.)
        if (date) { g.font = H * 0.045 + 'px monospace'; g.fillStyle = '#ff9a3c'; g.fillText('14 07 2019', W * 0.7, H * 0.95); }
        if (dot) { g.fillStyle = '#e01010'; g.beginPath(); g.arc(W * 0.4, H * 0.4, H * 0.03, 0, 7); g.fill(); }
        if (dyed) { g.globalCompositeOperation = 'color'; g.font = 'bold ' + H * 0.12 + 'px sans-serif'; g.fillStyle = '#ff0060'; g.fillText('Good morning', W * 0.1, H * 0.6); g.globalCompositeOperation = 'source-over'; }
        let o = c;
        if (turn) { const [d, t] = canvas(turn % 2 ? H : W, turn % 2 ? W : H); t.translate(d.width / 2, d.height / 2); t.rotate((turn * Math.PI) / 2); t.drawImage(c, -W / 2, -H / 2); o = d; }
        const j = await jpg(o, q); const k = Math.min(1, 640 / Math.max(j.width, j.height));
        const [t, tg] = canvas(Math.round(j.width * k), Math.round(j.height * k)); tg.drawImage(j, 0, 0, t.width, t.height);
        const s = await jpg(t, 0.85); const [z2, zg] = canvas(s.width, s.height); zg.drawImage(s, 0, 0);
        return { ...L.print(zg.getImageData(0, 0, s.width, s.height).data, s.width, s.height), ar: j.width / j.height };
      };
      const verdict = (a, c) => { let best = null; const H = L.hash(c.grey); for (let t = 0; t < 4; t++) { if (L.far(H, 0, L.hash(a.grey, t)) || !L.shapesFit(a.ar, c.ar, t)) continue; const m = { ...L.compare(a, c, t), turn: t }; if (L.verdict(m) && (!best || m.fine > best.fine)) best = m; } return best ? L.verdict(best) + (best.turn || '') : '-'; };
      const kinds = { r1080: { w: 1080, q: 0.8 }, r720: { w: 720, q: 0.7 }, r480: { w: 480, q: 0.6 }, r320: { w: 320, q: 0.5 }, turn1: { turn: 1, w: 720 }, turn2: { turn: 2, w: 720 }, turn3: { turn: 3, w: 720 }, bright: { filter: 'brightness(1.15)' }, sepia: { filter: 'sepia(0.7)' }, grey: { filter: 'grayscale(1)' }, contrast: { filter: 'contrast(1.4)' }, words: { text: 0.14 }, fewwords: { text: 0.06 }, crop3: { crop: 0.03 }, crop10: { crop: 0.1 }, crop25: { crop: 0.25 }, burst1: { dx: 0.006 }, burst2: { dx: 0.015 }, moved: { patch: 0.15 }, date: { date: 1 }, dot: { dot: 1 }, dyed: { dyed: 1 } };
      const base = [];
      const ims = [];
      for (const f of ${JSON.stringify(pics)}) { const im = await createImageBitmap(await (await fetch('example/' + f)).blob()); ims.push(im); base.push(await make(im)); }
      const res = {};
      for (const [k, o] of Object.entries(kinds)) { res[k] = {}; for (let i = 0; i < ims.length; i++) { const v = verdict(await make(ims[i], o), base[i]); res[k][v] = (res[k][v] || 0) + 1; } }
      let cross = 0;
      for (let i = 0; i < base.length; i++) for (let j = 0; j < i; j++) if (verdict(base[i], base[j]) !== '-') cross++;
      return { res, cross, n: ims.length };
    })()`);
    const { res, n } = out;
    if (process.env.DUP_SAY) console.log(res);
    for (const k of ['r1080', 'r720', 'r480', 'r320']) eq(res[k], { clear: n }, `a smaller copy (${k}) is a clear match`);
    for (const k of [1, 2, 3]) eq(res[`turn${k}`], { [`look${k}`]: n }, `a copy turned by ${k} quarters is one to look at`);
    for (const k of ['grey', 'words', 'fewwords', 'crop3', 'crop10', 'crop25', 'burst1', 'burst2', 'moved']) eq(res[k], { '-': n }, `“${k}” is not a copy`);
    for (const k of ['bright', 'sepia', 'contrast', 'date', 'dot', 'dyed']) expect(!res[k].clear, `a changed picture (${k}) counts as a clear copy: ${JSON.stringify(res[k])}`);
    eq(out.cross, 0, 'two different pictures that match');

    // Groups: each with every other one. A chain of look-alikes (a burst) is never one group.
    const g = (pairs, outs = []) => b.ev(`LLLookalike.groups(${JSON.stringify(pairs.map(([a, c, worst = 2, turn = 0]) => ({ a, b: c, fine: 0.97, worst, colour: 1, turn })))}, (a, c) => ${JSON.stringify(outs)}.some((x) => x.includes(a) && x.includes(c))).map((x) => [x.ids.slice().sort().join(''), x.clear])`);
    eq(await g([['a', 'b'], ['b', 'c'], ['a', 'c']]), [['abc', true]], 'three that all match');
    const chain = await g([['a', 'b'], ['b', 'c'], ['c', 'd']]);
    expect(chain.every(([ids]) => ids.length === 2), `a chain became ${JSON.stringify(chain)}`);
    eq(await g([['a', 'b'], ['b', 'c'], ['a', 'c']], [['a', 'c']]).then((x) => x.map(([ids]) => ids.length)), [2], 'two kept apart are not joined by a third');
    eq(await g([['a', 'b', 2, 1]]), [['ab', false]], 'a turned one');
  });
}

// ---------- using one version everywhere ----------
const TO = { dutramsml1: 'dutrambig1', ducapemid1: 'ducapebig1', ducapesml1: 'ducapebig1', dulemonsm1: 'dulemonbg1', dubooksml1: 'dubookbig1' };
const item = (s, id) => s.items.find((x) => x.id === id);
const steps = (b) => b.ev('__allmylifeUndo.steps().past');
const until = (b, js, what, ms = 8000) => b.waitFor(js, ms).catch(async () => { throw new Error(`timed out: ${what} (the message: “${await b.ev(`(document.querySelector('#toast') || {}).textContent || ''`).catch(() => '')}”)`); });
async function merging({ withDemo }) {
  await withDemo('dupmerge', async (b, dir) => {
    const h = hands(b);
    await stock(b);
    await places(b);
    await b.reload(); // (opening a file fills in what a memory lacks)
    await openView(b);
    // What is listed: the copies, not the burst, the crop, the filter or the words.
    const list = await groups(b);
    eq(list.map((g) => [g.ids[0], g.ids.length, g.clear, g.ticked]).sort(), [['dubookbig1', 2, true, true], ['ducapebig1', 3, true, true], ['dulemonbg1', 2, true, true], ['dunorthbg1', 2, false, false], ['dutrambig1', 2, true, true]], 'what the check found');
    eq(await b.ev(`document.querySelector('[data-pw-view="dupes"] small').textContent`), '5', 'the number in the side column');
    const was = await snap(b);
    const n0 = await steps(b);

    // 1. All the ticked ones at once.
    await b.click('[data-dup="merge"]');
    await until(b, `__allmylifeDupes.groups().length === 1 && !__allmylifeDupes.state().merging`, 'the clear ones merged');
    const is = await snap(b);
    expect(nothingLeft(was, is, TO, 'after merging') >= 20, 'the check looked at too few places');
    eq(await steps(b), n0 + 1, 'the Undo steps for four photos');
    for (const id of Object.keys(TO)) expect(item(is, id).deleted_at, `${id} is not in Recently deleted`);
    expect(/^4 photos now show their best version everywhere/.test(await h.toast()), `it says “${await h.toast()}”`);
    // What only the others had: the tag, the album, the words in the post that showed them.
    eq([item(is, 'dutrambig1').tags, Object.keys(item(is, 'dutrambig1').albums).sort(), item(is, 'dutrambig1').taken, item(is, 'dutrambig1').place], [['lisbon', 'tram'], ['albFb', 'albLisbon'], '2024-03-09T10:20:31', 'Lisbon, Portugal'], 'the tram’s tags, albums, date and place');
    const seen = await b.ev(`__allmylifeUndo.data().events.filter((e) => ['fb0309', 'e14', 'ig0402'].includes(e.id)).map((e) => [e.id, (e.photos || []).map((p) => [p.id, p.file, p.cap || '', p.time || '', p.key || ''])])`);
    eq(seen.find((x) => x[0] === 'fb0309')[1][0], ['dutrambig1', 'dutrambig1.jpg', 'Our tram, finally!', '2024-03-09T19:00:00', 'fb-tram'], 'the Facebook post: the best file, with its own words, time and key');
    eq(seen.find((x) => x[0] === 'e14')[1][0].slice(0, 3), ['dutrambig1', 'dutrambig1.jpg', ''], 'the memory that had the best one: as it was');
    eq(seen.find((x) => x[0] === 'ig0402')[1][0][4], 'ig-cape', 'the key Instagram knows it by');
    // On the disk too.
    await b.ev('__allmylifeUndo.save()');
    const db = D.readDb(dir).items;
    const file = JSON.parse(fs.readFileSync(path.join(dir, 'allmylife.json'), 'utf8'));
    expect(Object.keys(TO).every((id) => db[id].deleted_at) && file.events.find((e) => e.id === 'fb0309').items[0] === 'dutrambig1', 'the saved files say otherwise');
    expect(Object.keys(TO).every((id) => fs.existsSync(path.join(dir, 'photos', `${id}.jpg`))), 'a file was deleted');

    // 2. One Undo: everything exactly as it was; Redo; Undo again, after a restart.
    await b.ev('__allmylifeUndo.undo()');
    await until(b, `__allmylifeDupes.groups().length === 5 && !__allmylifeDupes.state().merging`, 'Undo');
    same(await snap(b), was, 'after Undo');
    await b.ev('__allmylifeUndo.redo()');
    await until(b, `__allmylifeDupes.groups().length === 1 && !__allmylifeDupes.state().merging`, 'Redo');
    same(await snap(b), is, 'after Redo');
    await b.ev('__allmylifeUndo.save()');
    await b.reload();
    await h.ready();
    same(await snap(b), is, 'after a restart');
    await b.ev('__allmylifeUndo.undo()');
    await until(b, `!__allmylifeUndo.lib.item('dutramsml1').deleted_at`, 'Undo after a restart');
    same(await snap(b), was, 'after a restart and Undo');

    // 3. A memory with both versions has the photo once; the cover follows.
    await openView(b);
    await row(b, 'dunorthbg1 dunorthsm1', 'open');
    await b.click('[data-dup="mergeone"]');
    await until(b, `!!__allmylifeUndo.lib.item('dunorthsm1').deleted_at`, 'the merge from the comparison');
    let now = await snap(b);
    nothingLeft(was, now, { dunorthsm1: 'dunorthbg1' }, 'two versions in one memory');
    eq(now.events.find((e) => e.id === 'e42').items, ['dunorthbg1'], 'the memory that had both');
    eq(now.events.find((e) => e.id === 'e42').coverItem, 'dunorthbg1', 'its cover');
    await b.ev('__allmylifeUndo.undo()');
    await until(b, `!__allmylifeUndo.lib.item('dunorthsm1').deleted_at`, 'Undo');
    same(await snap(b), was, 'after Undo of one');

    // 4. Another version chosen, and one that stays as it is.
    await until(b, `!!document.querySelector('.pd2-list, .pd2-cmp')`, 'the view');
    if (await b.ev(`!!document.querySelector('.pd2-cmp')`)) await b.key('Escape');
    await row(b, 'ducapebig1 ducapemid1 ducapesml1', 'open');
    await b.click('[data-ver="ducapemid1"] [data-dup="use"]');
    await b.click('[data-ver="ducapesml1"] [data-dup="stay"]');
    expect(/The sharper 2016 × 1344 version goes to Recently deleted/.test(await h.text('.pd2-end')), `the line says “${await h.text('.pd2-end')}”`);
    await b.click('[data-dup="mergeone"]');
    await until(b, `!!__allmylifeUndo.lib.item('ducapebig1').deleted_at`, 'my choice');
    now = await snap(b);
    nothingLeft(was, now, { ducapebig1: 'ducapemid1' }, 'my choice');
    expect(!item(now, 'ducapesml1').deleted_at && !(await groups(b)).some((g) => g.ids.includes('ducapesml1')), 'the one that stays went, or is listed again');
    eq(item(now, 'ducapemid1').taken, '2025-04-02T08:15:00', 'the camera’s date, taken over');
    await b.ev('__allmylifeUndo.undo()');
    await until(b, `!__allmylifeUndo.lib.item('ducapebig1').deleted_at`, 'Undo');
    same(await snap(b), was, 'after Undo of my choice');

    // 5. Keep both: not asked again, after a restart and a new check too; Undo asks again.
    if (await b.ev(`!!document.querySelector('.pd2-cmp')`)) await b.key('Escape');
    await row(b, 'dutrambig1 dutramsml1', 'keepone');
    await until(b, `__allmylifeDupes.groups().length === 4 && !__allmylifeDupes.state().merging`, 'Keep both');
    expect(/Both stay/.test(await h.toast()), `it says “${await h.toast()}”`);
    now = await snap(b);
    nothingLeft(was, now, {}, 'Keep both');
    same(now.events, was.events, 'the memories after Keep both');
    expect(!item(now, 'dutramsml1').deleted_at, 'Keep both deleted one');
    await b.ev('__allmylifeUndo.save()');
    await b.reload();
    await openView(b);
    eq((await groups(b)).length, 4, 'what is listed after a restart');
    await b.ev(`new Promise((r) => { const x = indexedDB.deleteDatabase('allmylife-lookalikes-' + __allmylifeUndo.lib.state().id); x.onsuccess = x.onblocked = () => r(1); })`);
    await b.reload();
    await openView(b);
    eq((await groups(b)).length, 4, 'what is listed when everything was looked at again');
    await b.ev('__allmylifeUndo.undo()');
    await until(b, `__allmylifeDupes.groups().length === 5 && !__allmylifeDupes.state().merging`, 'Undo of Keep both');
    // Keep them all, for the ticked ones.
    await b.click('[data-dup="keep"]');
    await until(b, `__allmylifeDupes.groups().length === 1 && !__allmylifeDupes.state().merging`, 'Keep them all');
    eq((await snap(b)).items.filter((x) => x.deleted_at).length, 0, 'photos in Recently deleted after Keep them all');

    // 6. Restored from Recently deleted after a merge: listed again, nothing else changes.
    await b.ev('__allmylifeUndo.undo()');
    await until(b, `__allmylifeDupes.groups().length === 5 && !__allmylifeDupes.state().merging`, 'Undo');
    await sleep(300); // (right after the last click it counts as a double one)
    await b.click('[data-dup="merge"]');
    await until(b, `__allmylifeDupes.groups().length === 1 && !__allmylifeDupes.state().merging`, 'merged again');
    await b.ev(`__allmylifeUndo.lib.change('Restore', [['set', 'dulemonsm1', 'deleted_at', null]])`);
    await until(b, `__allmylifeDupes.groups().length === 2 && !__allmylifeDupes.state().merging`, 'a restored version is listed again');
  });
}

// ---------- where the versions disagree ----------
async function rules({ withDemo }) {
  await withDemo('duprules', async (b) => {
    // mergeOps(best, others): what is written on the one that stays.
    const run = (keep, gone, held = [], more = []) => b.ev(`(() => {
      const full = (x) => ({ on_timeline: 0, ...x, tags: new Set(x.tags || []), ...(x.people ? { people: new Set(x.people) } : {}), albums: new Map((x.albums || []).map((a) => [a, ['you']])) });
      const r = LLDupes.mergeOps(full(${JSON.stringify({ id: 'k', ...keep })}), ${JSON.stringify(gone.map((x, i) => ({ id: `g${i}`, ...x })))}.map(full), { now: 'N', held: (x) => ${JSON.stringify(held)}.includes(x.id), more: ${JSON.stringify(more)} });
      return { set: Object.fromEntries(r.ops.filter((o) => o[0] === 'set' && o[1] === 'k').map((o) => [o[2], o[3]])), tag: r.ops.filter((o) => o[0] === 'tag').map((o) => o[2]), person: r.ops.filter((o) => o[0] === 'person'), album: r.ops.filter((o) => o[0] === 'album').map((o) => o[2]), gone: r.ops.filter((o) => o[2] === 'deleted_at').map((o) => o[1]), words: r.words, day: r.day, long: r.long };
    })()`);
    const set = async (...a) => (await run(...a)).set;
    const T1 = '2020-01-01T10:00:00';
    const T2 = '2021-02-02T10:00:00';
    // The date: yours, then the camera's, then a guess; between equals the best one's own.
    eq(await set({ taken: T1, taken_from: 'exif' }, [{ taken: T2, taken_from: 'you' }]), { taken: T2, taken_from: 'you' }, 'a date you set on the one that goes');
    eq(await set({ taken: T1, taken_from: 'you' }, [{ taken: T2, taken_from: 'exif' }]), {}, 'a date you set on the best one');
    eq(await set({ taken: T1, taken_from: 'name' }, [{ taken: T2, taken_from: 'exif' }]), { taken: T2, taken_from: 'exif' }, 'a file name’s date against the camera’s');
    eq(await set({ taken: T1, taken_from: 'exif' }, [{ taken: T2, taken_from: 'exif' }]), {}, 'two cameras’ dates');
    eq(await set({}, [{ taken: T2, taken_from: 'post' }]), { taken: T2, taken_from: 'post' }, 'no date on the best one');
    eq(await set({ taken: T1, taken_from: 'exif' }, [{ taken_ym: '2020', taken_from: 'you' }]), {}, 'your “2020” and the camera’s day in 2020');
    eq(await set({ taken: T1, taken_from: 'exif' }, [{ taken_ym: '1998', taken_from: 'you' }]), { taken: null, taken_from: 'you', taken_ym: '1998' }, 'your “1998” against a scanner’s day in 2020');
    eq(await set({ taken: '2022-05-05T10:00:00', taken_from: 'qt-apple' }, [{ taken: T1, taken_from: 'qt-apple' }, { taken_ym: '2020', taken_from: 'you' }]), { taken: T1 }, 'two videos with two days from a camera, and your “2020”');
    // The place, as one: yours first.
    eq(await set({ lat: 1, lon: 2, place: 'A', place_from: 'exif' }, [{ lat: 3, lon: 4, place: 'B', place_from: 'you' }]), { lat: 3, lon: 4, place: 'B', place_from: 'you' }, 'a place you set');
    eq(await set({ lat: 1, lon: 2, place: 'A', place_from: 'you' }, [{ lat: 3, lon: 4, place: 'B', place_from: 'you' }]), {}, 'two places you set');
    eq(await set({}, [{}, { lat: 3, lon: 4, place: 'B', place_from: 'exif' }]), { lat: 3, lon: 4, place: 'B', place_from: 'exif' }, 'a place only another has');
    eq(await set({ place: 'A', place_from: 'post' }, [{ lat: 3, lon: 4, place: 'B', place_from: 'gps' }]), { lat: 3, lon: 4, place: 'B', place_from: 'gps' }, 'the camera’s place against another');
    eq(await set({ place_from: 'you', taken_from: 'you' }, [{ lat: 3, lon: 4, place: 'B', place_from: 'gps', taken: T1, taken_from: 'exif' }]), {}, 'a date and a place you cleared on the best one');
    eq(await set({ lat: 1, lon: 2, place: 'A', place_from: 'gps' }, [{ place_from: 'you' }]), {}, 'a place you cleared on one that goes');
    eq([(await run({ taken: T1, taken_from: 'post', on_timeline: 1 }, [{ taken: T2, taken_from: 'exif' }])).day, (await run({ taken: T1, taken_from: 'exif' }, [{ taken: T2, taken_from: 'post' }])).day], ['2021-02-02', null], 'the day it is on then');
    // Words: never lost. In a memory they stay there; those of one in no memory go under the best one's.
    eq(await set({ caption: 'Mine' }, [{ caption: 'Other' }]), { caption: 'Mine\nOther' }, 'two captions');
    eq(await set({ caption: 'Mine' }, [{ caption: 'Mine' }]), {}, 'the same caption twice');
    eq(await set({ caption: 'Mine' }, [{ caption: 'Other' }], ['g0']), {}, 'the words of one a memory shows');
    eq(await set({ caption: 'Mine' }, [{ caption: 'Other' }], ['g0'], ['A memory’s', 'Mine']), { caption: 'Mine\nA memory’s' }, 'words only a memory has');
    eq((await run({ caption: 'a'.repeat(3000) }, [{ caption: 'b'.repeat(3000) }])).long, true, 'more words than one photo can have');
    eq(await run({ caption: null }, [{ caption: 'Only' }]).then((r) => [r.set, r.words]), [{ caption: 'Only' }, null], 'the only words');
    eq(await run({ tags: ['a'], albums: ['x'] }, [{ tags: ['a', 'b'], albums: ['x', 'y'], on_timeline: 1 }]).then((r) => [r.tag, r.album, r.set, r.gone]), [['b'], ['y'], { on_timeline: 1 }, ['g0']], 'tags, albums, the timeline');
    eq([(await run({ people: ['p1'] }, [{ people: ['p1', 'p2'] }, { people: ['p2', 'p3'] }])).person, (await run({}, [{}])).person], [[['person', 'k', 'p2', true], ['person', 'k', 'p3', true]], []], 'people tagged on the photo itself, in a library that has them');
    // Two dates from the camera that differ: never the same photo.
    const other = (a, c) => b.ev(`LLDupes.otherMoment(${JSON.stringify(a)}, ${JSON.stringify(c)})`);
    eq([await other({ taken: T1, taken_from: 'exif' }, { taken: '2020-01-01T10:00:01', taken_from: 'xmp' }), await other({ taken: T1, taken_from: 'exif' }, { taken: `${T1}.120`, taken_from: 'exif' }), await other({ taken: T1, taken_from: 'exif' }, { taken: T2, taken_from: 'post' })], [true, false, false], 'the camera’s moments');

    // In the app: a photo that one memory shows gets all the words; where several do, each keeps what it showed.
    const h = hands(b);
    const list = [
      R('duwordbig1', 'tiles', 1600, { caption: null }),
      R('duwordsml1', 'tiles', 480, { caption: 'Blue tiles in Graça', time: '2022-05-01T10:00:00' }),
      R('dutwobig01', 'ferry', 1600, { caption: 'On the river', time: '2022-05-02T10:00:00', ikey: 'k-big' }),
      R('dutwosml01', 'ferry', 480, { caption: 'Cacilheiro', time: '2022-05-03T10:00:00', ikey: 'k-small' }),
    ];
    await stock(b, list);
    await b.ev(`__allmylifeUndo.change((d) => { const ev = (id) => d.events.find((e) => e.id === id); Object.assign(ev('e43'), { items: ['duwordbig1', 'dutwobig01', 'dutwosml01'], coverItem: 'dutwosml01' }); Object.assign(ev('e46'), { items: ['dutwosml01'], itemOwn: { dutwosml01: { cap: 'My own words here' } } }); }, 'Places')`);
    await openView(b);
    const was = await snap(b);
    await b.click('[data-dup="merge"]');
    await until(b, `__allmylifeDupes.groups().length === 0 && !__allmylifeDupes.state().merging`, 'the merge');
    const is = await snap(b);
    nothingLeft(was, is, { duwordsml1: 'duwordbig1', dutwosml01: 'dutwobig01' }, 'the words');
    const caps = async () => b.ev(`Object.fromEntries(__allmylifeUndo.data().events.filter((e) => ['e43', 'e46'].includes(e.id)).map((e) => [e.id, e.photos.map((p) => p.cap || '')]))`);
    eq(await caps(), { e43: ['Blue tiles in Graça', 'On the river\nCacilheiro'], e46: ['My own words here'] }, 'the words each memory shows');
    eq([item(is, 'duwordbig1').caption, item(is, 'dutwobig01').caption], ['Blue tiles in Graça', 'On the river'], 'the words in the library');
    const keys = await b.ev(`(() => { const p = __allmylifeUndo.data().events.find((e) => e.id === 'e43').photos[1]; return [p.key, ...(p.keys || [])]; })()`);
    eq(keys.sort(), ['k-big', 'k-small'], 'what an import knows the photo by, in the memory that had both');
    await b.ev('__allmylifeUndo.undo()');
    await until(b, `__allmylifeDupes.groups().length === 2 && !__allmylifeDupes.state().merging`, 'Undo');
    same(await snap(b), was, 'after Undo');
    expect(!/undefined|null/.test(await h.text('[data-pw-dup]')), 'the list shows undefined or null');
  });

  /*
   * What two reviews found (24 Dec 2026): a photo on two days of the timeline; words only a memory has, or that no memory
   * shows; words that a later change of the cover must not take away; Keep both across two merges in one step; too many
   * words; one that was unticked and then got a third version.
   */
  await withDemo('dupkept', async (b, dir) => {
    const h = hands(b);
    await h.ready();
    const day = (d, more = {}) => ({ taken: `${d}T10:00:00`, taken_from: 'exif', ...more });
    await stock(b, [
      R('dudaysbig1', 'capetown', 1600, day('2023-05-01')), R('dudayssml1', 'capetown', 480, { taken: '2023-05-03T09:00:00', taken_from: 'name' }), R('dudayother', 'sundays', 700, day('2023-05-03')),
      R('duownsbig1', 'tiles', 1600), R('duownssml1', 'tiles', 480, { caption: 'Original description' }),
      R('ducovrbig1', 'lisbontram', 1500, { ar: 3 / 4 }), R('ducovrsml1', 'lisbontram', 400, { ar: 3 / 4, caption: 'The 28 tram' }), R('ducovrtwo1', 'kites', 900),
      R('dulongbig2', 'ferry', 1600, { caption: 'a'.repeat(3000) }), R('dulongsml2', 'ferry', 480, { caption: 'b'.repeat(3000) }),
      R('dukeepbiga', 'lemontree', 1600, day('2022-08-01')), R('dukeepsmla', 'lemontree', 480), R('dukeepbigb', 'lemontree', 1500, day('2022-08-02')), R('dukeepsmlb', 'lemontree', 470),
    ]);
    await b.ev(`__allmylifeUndo.change((d) => { d.layers.push({ id: 'l_ph', name: 'Photos', kind: 'moment', color: '#3f7d78' }); d.settings.photosLayer = 'l_ph'; const ev = (id) => d.events.find((e) => e.id === id); Object.assign(ev('e43'), { items: ['duownssml1'], coverItem: 'duownssml1', itemOwn: { duownssml1: { cap: 'My description' } } }); Object.assign(ev('e58'), { items: ['duownssml1'], coverItem: 'duownssml1', itemOwn: { duownssml1: { cap: 'As I saw it' } } }); Object.assign(ev('e46'), { items: ['ducovrbig1', 'ducovrtwo1'], coverItem: 'ducovrbig1' }); }, 'Places')`);
    expect(await b.ev(`__allmylifeUndo.lib.change('On the timeline', ['dudaysbig1', 'dudayssml1', 'dudayother'].map((id) => ['set', id, 'on_timeline', 1]))`), 'not on the timeline');
    const dayOf = (d) => b.ev(`(() => { const e = __allmylifeUndo.live().events.find((x) => x.photosDay === '${d}'); return e ? __allmylifeUndo.pics.shown()[e.id].photos.map((p) => p.file.replace('.jpg', '')) : null; })()`);
    await until(b, `__allmylifeUndo.data().events.filter((e) => e.photosDay).length === 2`, 'the two days');
    await b.ev(`__allmylifeUndo.change((d) => { const e = d.events.find((x) => x.photosDay === '2023-05-03'); e.photos ? (e.cover = 'dudayssml1') : (e.coverItem = 'dudayssml1'); }, 'Cover')`);
    await b.ev('__allmylifeUndo.save()');
    await b.reload(); // (opening a file fills in what a memory lacks)
    await h.ready();
    await openView(b);
    // Two shots of a burst, each with a small copy; the person kept the small ones beside each other.
    expect(await b.ev(`__allmylifeUndo.lib.change('Apart', [['set', 'dukeepsmla', 'apart', '["dukeepsmlb"]']])`), 'apart');
    await sleep(400);
    const g0 = await groups(b);
    eq(g0.filter((g) => /dukeep/.test(g.key)).map((g) => g.ids.length), [2, 2], 'kept apart: ' + JSON.stringify(g0.map((g) => g.key)));
    const pairs = Object.fromEntries(g0.map((g) => [g.ids[1], g.ids[0]]));
    const was = await snap(b);
    await b.click('[data-dup="merge"]');
    await until(b, `!!__allmylifeUndo.lib.item('ducovrsml1').deleted_at`, 'the merge');
    const { dulongsml2: _, ...to } = pairs;
    const is = await snap(b);
    nothingLeft(was, is, to, 'what the reviews found');
    expect(/1 was left as it is/.test(await h.toast()) && !item(is, 'dulongsml2').deleted_at, `too many words for one photo: ${await h.toast()}`);
    eq([await dayOf('2023-05-01'), (await dayOf('2023-05-03')).sort()], [['dudaysbig1'], ['dudayother', 'dudaysbig1']], 'the photo on both its days');
    eq(await b.ev(`__allmylifeUndo.pics.shown()['photos-2023-05-03'].cover`), 'dudaysbig1.jpg', 'the cover of the second day');
    eq([item(is, 'duownsbig1').caption, ...['e43', 'e58'].map((id) => is.events.find((e) => e.id === id).itemOwn.duownsbig1.cap)], ['Original description', 'My description', 'As I saw it'], 'the library’s words, which no memory showed, and the memories’ own');
    eq(item(is, 'ducovrbig1').caption, 'The 28 tram', 'words no memory showed');
    // The ones in their place are kept beside each other now.
    eq(['dukeepbiga', 'dukeepbigb'].map((id) => item(is, id).apart), ['["dukeepbigb","dukeepsmlb"]', '["dukeepbiga","dukeepsmla"]'], 'kept apart after the merge, also from the small ones should they be put back');
    eq((await groups(b)).map((g) => g.key), ['dulongbig2 dulongsml2'], 'what is listed afterwards');
    // An older AllMyLife can't take back a step with a Keep both in it: the file says so.
    await b.ev('__allmylifeUndo.save()');
    eq(JSON.parse(fs.readFileSync(path.join(dir, 'undo-history.json'), 'utf8')).version, 4, 'the version of the history');
    // The list of places knows both days; taken off the timeline, it leaves both.
    eq(await b.ev(`__allmylifeDupes.places('dudaysbig1').filter((x) => /On your timeline/.test(x)).length`), 2, 'the days it says the photo is on');
    await h.view('all');
    await h.pick(['dudaysbig1']);
    await h.act('offline');
    await until(b, `!__allmylifeUndo.lib.item('dudaysbig1').on_timeline`, 'taking it off the timeline');
    await sleep(400);
    eq([await dayOf('2023-05-01'), await dayOf('2023-05-03')], [null, ['dudayother']], 'the days after taking it off the timeline');
    await b.ev('__allmylifeUndo.undo()');
    await until(b, `!!__allmylifeUndo.lib.item('dudaysbig1').on_timeline`, 'Undo');
    await sleep(1700);
    eq([await dayOf('2023-05-01'), (await dayOf('2023-05-03')).sort(), await b.ev(`__allmylifeUndo.pics.shown()['photos-2023-05-03'].cover`)], [['dudaysbig1'], ['dudayother', 'dudaysbig1'], 'dudaysbig1.jpg'], 'the days and the cover after Undo');
    // (The days are made anew, in another order in the file: put as they were, for what is compared below.)
    const order = (x) => ({ ...x, events: [...x.events].sort((p, q) => (p.id < q.id ? -1 : 1)) });
    // A later change of that memory leaves the words alone.
    await b.ev('(__allmylifeUndo.data(), 1)'); // (held the old way, as when its form is open)
    await b.ev(`__allmylifeUndo.change((d) => { d.events.find((x) => x.id === 'e46').cover = 'ducovrtwo1'; }, 'Another cover')`);
    await b.ev('__allmylifeUndo.save()');
    eq(await b.ev(`__allmylifeUndo.lib.item('ducovrbig1').caption`), 'The 28 tram', 'the words after another cover was chosen');
    await b.ev('__allmylifeUndo.undo()');
    await b.ev('__allmylifeUndo.save()'); // (or the page asks before it reloads)
    await b.reload();
    await h.ready();
    same(order(await snap(b)), order(is), 'after a restart');
    await b.ev('__allmylifeUndo.undo()');
    await until(b, `!__allmylifeUndo.lib.item('ducovrsml1').deleted_at`, 'Undo');
    await sleep(1700); // (the days are made again)
    same(order(await snap(b)), order(was), 'after a restart and Undo');
    await b.ev('__allmylifeUndo.redo()');
    await until(b, `!!__allmylifeUndo.lib.item('ducovrsml1').deleted_at`, 'Redo');
    same(order(await snap(b)), order(is), 'after Redo');
    // Words that together are more than a memory keeps with a photo (2,000): that photo is left as it is.
    await b.ev('__allmylifeUndo.undo()');
    await b.ev(`__allmylifeUndo.change((d) => { const ev = (id) => d.events.find((e) => e.id === id); Object.assign(ev('e49'), { items: ['duownsbig1', 'duownssml1'], coverItem: 'duownsbig1', itemOwn: { duownsbig1: { cap: 'c'.repeat(1500) }, duownssml1: { cap: 'd'.repeat(1500) } } }); }, 'Many words')`);
    await b.ev('__allmylifeUndo.save()');
    await openView(b);
    await row(b, 'duownsbig1 duownssml1', 'open');
    await b.click('[data-dup="mergeone"]');
    await until(b, `/too long to keep with one photo/.test(document.querySelector('#toast').textContent)`, 'words that are too long');
    expect(!(await b.ev(`__allmylifeUndo.lib.item('duownssml1').deleted_at`)), 'the words of a memory were cut short');
    await b.key('Escape');
    await b.ev('__allmylifeUndo.undo()');
    await b.ev('__allmylifeUndo.save()');
    // One to look at first (turned), unticked again by hand: when a third version makes a clear pair of it, it stays unticked.
    await b.ev(`(__allmylifeDupes.feed([{ a: 'ducovrbig1', b: 'ducovrsml1', fine: 0.95, worst: 14, colour: 2, turn: 0 }]), 1)`);
    await until(b, `__allmylifeDupes.groups().some((g) => g.ids.includes('ducovrsml1') && !g.clear)`, 'one to look at first');
    await row(b, 'ducovrbig1 ducovrsml1', 'tick');
    await row(b, 'ducovrbig1 ducovrsml1', 'tick');
    await b.ev(`(__allmylifeDupes.feed([{ a: 'ducovrbig1', b: 'ducovrsml1', fine: 0.95, worst: 2, colour: 1, turn: 0 }]), 1)`);
    await until(b, `__allmylifeDupes.groups().some((g) => g.ids.includes('ducovrsml1') && g.clear)`, 'a clear one now');
    eq((await groups(b)).find((g) => g.ids.includes('ducovrsml1')).ticked, false, 'one unticked by hand that became clear');
    await row(b, 'ducovrbig1 ducovrsml1', 'tick');
    // Unticked, and then a third version turns up: it stays unticked.
    await row(b, 'ducovrbig1 ducovrsml1', 'tick');
    await stock(b, [R('ducovrnew1', 'lisbontram', 700, { ar: 3 / 4 })]);
    await until(b, `__allmylifeDupes.groups().some((g) => g.ids.includes('ducovrnew1') && g.ids.length === 3)`, 'the third version', 15000);
    eq((await groups(b)).find((g) => g.ids.includes('ducovrnew1')).ticked, false, 'an unticked photo with a new version');
  });
}

// ---------- beside what else 3.0.0 has ----------
async function joining({ withDemo }) {
  await withDemo('dupjoin', async (b, dir) => {
    const h = hands(b);
    const { DatabaseSync } = require('node:sqlite');
    const sql = (fn) => {
      const db = new DatabaseSync(path.join(dir, 'library.db'));
      try { return fn(db); } finally { db.close(); }
    };
    const history = path.join(dir, 'undo-history.json');
    const restart = async (between) => {
      await b.ev('__allmylifeUndo.save()');
      await b.stopServer();
      await between();
      await b.startServer();
      await b.reload();
      await h.ready();
    };
    const [SAM, NOOR, IDA] = ['psam0001', 'pnoor001', 'pida0001'];
    await stock(b);
    await places(b);
    await b.ev(`__allmylifeUndo.change((d) => { d.people.push(${[[SAM, 'Sam'], [NOOR, 'Noor'], [IDA, 'Ida']].map(([id, name]) => JSON.stringify({ id, name })).join(', ')}); }, 'People')`);
    // Different people on the versions of one photo, some on both, some only on the one that goes.
    const tags = [['dutrambig1', SAM], ['dutrambig1', NOOR], ['dutramsml1', NOOR], ['dutramsml1', IDA], ['ducapesml1', SAM], ['ducapemid1', IDA], ['dualonepic', SAM]];
    expect(await b.ev(`__allmylifeUndo.lib.change('Tag', ${JSON.stringify(tags.map(([id, p]) => ['person', id, p, true]))})`), 'the people were not taken');
    await b.ev('__allmylifeUndo.save()');
    await b.reload();
    await openView(b);
    const who = async (id) => (await b.ev(`__allmylifeUndo.lib.item('${id}').people`)) || [];
    const onDisk = (id) => D.readDb(dir).items[id].people.slice().sort();
    const was = await snap(b);

    // 1. Merged: the one that stays has everyone; the others keep theirs in Recently deleted. Undo and Redo.
    await b.click('[data-dup="merge"]');
    await until(b, `__allmylifeDupes.groups().length === 1 && !__allmylifeDupes.state().merging`, 'the merge');
    const is = await snap(b);
    nothingLeft(was, is, TO, 'with people');
    const merged = [[IDA, NOOR, SAM], [IDA, SAM]];
    eq([await who('dutrambig1'), await who('ducapebig1')], merged, 'the people on the ones that stay');
    eq(await who('dutramsml1'), [IDA, NOOR], 'the people on one that went');
    await b.ev('__allmylifeUndo.save()');
    eq([onDisk('dutrambig1'), onDisk('ducapebig1')], merged, 'on the disk');
    await b.ev('__allmylifeUndo.undo()');
    await until(b, `__allmylifeDupes.groups().length === 5 && !__allmylifeDupes.state().merging`, 'Undo');
    same(await snap(b), was, 'after Undo');
    eq([await who('dutrambig1'), await who('ducapebig1')], [[NOOR, SAM], []], 'the people after Undo');
    await b.ev('__allmylifeUndo.redo()');
    await until(b, `__allmylifeDupes.groups().length === 1 && !__allmylifeDupes.state().merging`, 'Redo');
    same(await snap(b), is, 'after Redo');

    // 2. The history as each older version wrote it (its number; none holds a Keep both): its steps are there, and work.
    eq((await b.ev('__allmylifeUndo.save().then(() => 1)')) && JSON.parse(fs.readFileSync(history, 'utf8')).version, 3, 'the version of a history without a Keep both');
    for (const v of [1, 2, 3, 4]) {
      const past = await steps(b);
      await restart(() => fs.writeFileSync(history, JSON.stringify({ ...JSON.parse(fs.readFileSync(history, 'utf8')), version: v })));
      eq(await steps(b), past, `the steps of a history of version ${v}`);
      await b.ev('__allmylifeUndo.undo()');
      await until(b, `!__allmylifeUndo.lib.item('dutramsml1').deleted_at`, `Undo from version ${v}`);
      same(await snap(b), was, `after Undo from version ${v}`);
      await b.ev('__allmylifeUndo.redo()');
      await until(b, `!!__allmylifeUndo.lib.item('dutramsml1').deleted_at`, `Redo from version ${v}`);
      same(await snap(b), is, `after Redo from version ${v}`);
    }
    await b.ev('__allmylifeUndo.undo()');
    await until(b, `!__allmylifeUndo.lib.item('dutramsml1').deleted_at`, 'Undo');

    // 3. Keep both, with people on them: nothing about them changes, and its Undo is version 4.
    await openView(b);
    await row(b, 'dutrambig1 dutramsml1', 'keepone');
    await until(b, `__allmylifeDupes.groups().length === 4 && !__allmylifeDupes.state().merging`, 'Keep both');
    const kept = await snap(b);
    eq([await who('dutrambig1'), await who('dutramsml1')], [[NOOR, SAM], [IDA, NOOR]], 'the people after Keep both');
    await b.ev('__allmylifeUndo.save()');
    eq(JSON.parse(fs.readFileSync(history, 'utf8')).version, 4, 'the version of a history with a Keep both');

    // 4. A library of the Find duplicates test copy: format 2 with that column, and no people. Copied first, then raised.
    const rows = () => sql((db) => JSON.stringify(['items', 'tags', 'albums', 'album_items'].map((t) => db.prepare(`SELECT * FROM ${t}`).all())));
    let before = '';
    await restart(() => {
      sql((db) => db.exec("DROP TABLE people; UPDATE meta SET value = '2' WHERE key = 'schema'"));
      before = rows();
    });
    expect(rows() === before, 'raising it changed something');
    eq(D.readDb(dir).meta.schema, '3', 'its format now');
    expect(fs.readdirSync(path.join(dir, 'backups')).includes('before-people-tags-library.db'), 'it was not copied first');
    await openView(b);
    expect(!(await groups(b)).some((g) => g.ids.includes('dutramsml1')), 'the two that were kept are listed again');
    expect(await b.ev(`__allmylifeUndo.lib.change('Tag', ${JSON.stringify(tags.map(([id, p]) => ['person', id, p, true]))})`), 'tagging in it');
    same(await snap(b), kept, 'its photos, tagged again');

    // 5. A library of the 3.0.0 test copy: format 3 with people, and not that column.
    await restart(() => {
      sql((db) => db.exec('ALTER TABLE items DROP COLUMN apart'));
      before = rows();
    });
    eq(D.readDb(dir).meta.schema, '3', 'its format');
    expect(rows().replace(/,"apart":null/g, '') === before, 'opening it changed something');
    same((await snap(b)).items, was.items, 'its photos, and the people on them');
    await openView(b);
    await row(b, 'dutrambig1 dutramsml1', 'keepone');
    await until(b, `!__allmylifeDupes.groups().some((g) => g.ids.includes('dutramsml1')) && !__allmylifeDupes.state().merging`, 'Keep both in it');
    await b.ev('__allmylifeUndo.undo()');
    await until(b, `__allmylifeDupes.groups().some((g) => g.ids.includes('dutramsml1'))`, 'Undo of it');
    same((await snap(b)).items, was.items, 'after Undo of Keep both');

    // 6. Another timeline takes the place of this one while the files are opened: what was asked for isn't done to it.
    await b.ev(`(__allmylifeDupes.whole(() => new Promise((r) => setTimeout(() => r(true), 1500))), 1)`);
    await row(b, 'dutrambig1 dutramsml1', 'open');
    await b.click('[data-dup="mergeone"]');
    const old = await b.ev('__allmylifeUndo.lifeNow()');
    await b.ev('(__allmylifeUndo.newTimeline(), 1)');
    expect((await b.ev('__allmylifeUndo.lifeNow()')) !== old, 'the timeline was not replaced');
    await until(b, `!__allmylifeDupes.state().merging`, 'given up');
    await sleep(1800);
    expect(!(await b.ev(`__allmylifeUndo.lib.item('dutramsml1').deleted_at`)), 'a merge asked for before the timeline was replaced');
    await b.ev('(__allmylifeDupes.whole(null), 1)');

    // 7. The message's Undo: while a memory's form is open, or after another step, it takes back nothing else.
    if ((await dup(b)).at) await b.key('Escape');
    await row(b, 'dutrambig1 dutramsml1', 'open');
    await b.click('[data-dup="mergeone"]');
    await until(b, `!!__allmylifeUndo.lib.item('dutramsml1').deleted_at && /Undo/.test(document.querySelector('#toast').textContent)`, 'merged');
    await b.ev(`(window.oldUndo = document.querySelector('#toast button').onclick, __allmylifeUndo.change((d) => { d.events.find((e) => e.id === 'e14').title = 'Another title'; }, 'Title'), window.oldUndo(), 1)`);
    await sleep(600);
    eq(await b.ev(`[__allmylifeUndo.live().events.find((e) => e.id === 'e14').title, !!__allmylifeUndo.lib.item('dutramsml1').deleted_at]`), ['Another title', true], 'the message’s Undo after another step');
  });
}

// ---------- the audit of 27 December 2026: what could go wrong without a word ----------
async function surer({ withDemo, shots }) {
  // 1. The library: one that would stay is deleted before the change is saved (another window, its import removed): nothing goes.
  // A change that is given up is gone at once.
  const os = require('os');
  const alone = fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-dupsure-'));
  const lib = require('../lib/library.cjs').createLibrary({ dataDir: alone });
  try {
    expect((await lib.open({})).state === 'on', 'the library did not open');
    const rec = (id) => ({ id, kind: 'photo', origin: 'import', file: `photos/${id}.jpg`, state: 'stored' });
    await lib.call('write', { by: 'import:t1', items: [rec('dukeep0001'), rec('dugone0001')] });
    const at = '2026-12-27T10:00:00.000Z';
    const go = (id, more = {}) => lib.call('stage', { id, ops: [['set', 'dugone0001', 'deleted_at', at]], sure: { dukeep0001: ['import:t1', []], dugone0001: ['import:t1', []], ...more } });
    const save = (id) => lib.call('prepare', { names: [id], stamp: id, disk: [] }).then(() => lib.call('done', { ids: [id] })).then(() => 'saved', (err) => (err.conflict ? 'refused' : err.message));
    await go('merge00001');
    await lib.call('write', { by: 'import:t1', items: [{ ...rec('dukeep0001'), deleted_at: at }] });
    const is = (id) => readDb(alone).items[id].deleted_at;
    if (!is('dukeep0001')) {
      await lib.call('stage', { id: 'delkeep001', ops: [['set', 'dukeep0001', 'deleted_at', at]] });
      eq(await save('delkeep001'), 'saved', 'deleting it');
    }
    eq([await save('merge00001'), is('dugone0001')], ['refused', null], 'a merge saved after the one that stays was deleted');
    eq((await go('merge00002')).refused, 'changed', 'a merge into a deleted photo');
    await lib.call('stage', { id: 'giveup0001', ops: [['set', 'dugone0001', 'caption', 'x']] });
    // As many import keys as a photo may have.
    const keys = JSON.stringify(Array.from({ length: 200 }, (_, i) => `fb${String(i).padStart(4, '0')}${'k'.repeat(90)}`));
    eq(await lib.call('stage', { id: 'manykeys01', ops: [['itemrec', 'dukeys0001', { ...rec('dukeys0001'), keys }]] }).then((a) => !!a.ok, (err) => err.message), true, 'a photo with 200 import keys');
    await lib.call('unstage', { id: 'manykeys01' });
    const waits = () => { const { DatabaseSync } = require('node:sqlite'); const db = new DatabaseSync(path.join(alone, 'library.db'), { readOnly: true }); try { return db.prepare("SELECT id FROM staged WHERE id = 'giveup0001'").all().length; } finally { db.close(); } };
    eq(waits(), 1, 'a change that waits');
    await lib.call('unstage', { id: 'giveup0001' });
    eq(waits(), 0, 'a change that was given up');
  } finally {
    await lib.close();
    fs.rmSync(alone, { recursive: true, force: true });
  }

  await withDemo('dupsure', async (b, dir) => {
    const h = hands(b);
    const pics = path.join(dir, 'photos');
    const toast = (re, what, ms = 15000) => until(b, `${re}.test(document.querySelector('#toast').textContent)`, what, ms);
    const wholeOf = (...ids) => b.ev(`__allmylifeDupes.wholeOf(${ids.map((x) => JSON.stringify(x)).join(', ')})`);
    // 2. The moment of a burst, sounds, and what the Undo step takes: plain sums.
    const moment = (x, y) => b.ev(`LLDupes.otherMoment({ taken: '2024-05-01T10:00:00${x}', taken_from: 'exif' }, { taken: '2024-05-01T10:00:00${y}', taken_from: 'exif' })`);
    eq([await moment('.1', '.19'), await moment('.10', '.19'), await moment('.1', '.100'), await moment('', '.19'), await moment('.5', '')], [true, true, false, false, false], 'tenths of a second');
    const heard = await b.ev(`(() => {
      let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
      const talk = (n) => { const o = []; let v = 3; for (let i = 0; i < n; i++) { if (i % 4 === 0) v = r() < 0.25 ? 1.6 : 2.6 + r() * 1.1; o.push(v); } return o; };
      const one = talk(1200); const other = talk(1200);
      const same = (f) => LLLookalike.sameSound(Float32Array.from(one), Float32Array.from(one, f));
      return { again: same((v) => v + (r() - 0.5) * 0.12), louder: same((v) => v + 0.2), end: same((v, i) => (i < 1140 ? v : other[i])), silent: same((v, i) => (i < 1140 ? v : 0)), music: same((v) => Math.log10(10 ** v + 10 ** 2.2)), middle: same((v, i) => (i > 500 && i < 540 ? other[i] : v)) };
    })()`);
    eq(heard, { again: true, louder: true, end: false, silent: false, music: false, middle: false }, 'which sounds are the same');

    await h.ready();
    await stock(b, [...STOCK.filter((r) => /^du(tram|cape|book|lemon)/.test(r.id))]);
    await places(b);
    await b.reload(); // (opening a file fills in what a memory lacks)
    await h.ready();
    await openView(b);
    const all = ['dutrambig1 dutramsml1', 'ducapebig1 ducapemid1 ducapesml1', 'dulemonbg1 dulemonsm1', 'dubookbig1 dubooksml1'];
    eq((await groups(b)).map((g) => g.key).sort(), all.slice().sort(), 'the pairs');

    // 3. Before a merge every file is opened, those that would go too, and is as large as the library says.
    const file = (id) => path.join(pics, `${id}.jpg`);
    const other = async (id, bytes, what, ...ask) => {
      const good = fs.readFileSync(file(id));
      bytes ? fs.writeFileSync(file(id), bytes) : fs.rmSync(file(id));
      eq(await wholeOf(...ask), false, what);
      fs.writeFileSync(file(id), good);
    };
    eq(await wholeOf('dubookbig1', 'dubooksml1'), true, 'two good ones');
    await other('dubooksml1', fs.readFileSync(file('ducapesml1')), 'another photo in the file of the one that goes, with its old small picture', 'dubookbig1', 'dubooksml1');
    await other('dubooksml1', null, 'the one that goes isn’t there', 'dubookbig1', 'dubooksml1');
    const best = fs.readFileSync(file('dubookbig1'));
    await other('dubookbig1', best.subarray(0, best.length - 600), 'the best one without its last few bytes', 'dubookbig1', 'dubooksml1');
    // The same picture saved again: smaller than what the library was given; or larger, with words on it that are only another colour.
    const again = async (id, q, date) => Buffer.from(await b.ev(`(async () => {
      const im = await createImageBitmap(await (await fetch('photos/${id}.jpg', { cache: 'no-store' })).blob());
      const c = new OffscreenCanvas(im.width, im.height); const g = c.getContext('2d'); g.drawImage(im, 0, 0);
      if (${date}) { g.globalCompositeOperation = 'color'; g.font = 'bold ' + im.height * 0.08 + 'px sans-serif'; g.fillStyle = '#ff0060'; g.fillText('Good morning', im.width * 0.1, im.height * 0.6); }
      return [...new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: ${q} })).arrayBuffer())];
    })()`));
    await other('dubookbig1', await again('dubookbig1', 0.6, false), 'the best one, saved smaller by another program', 'dubookbig1', 'dubooksml1');
    const written = await again('dubooksml1', 0.98, true);
    expect(written.length > fs.statSync(file('dubooksml1')).size, 'the one with words on it isn’t larger');
    await other('dubooksml1', written, 'the one that goes got words on it', 'dubookbig1', 'dubooksml1');

    // Whether the files are still the same is asked for many photos at once, not one after the other.
    await b.ev('__allmylifeUndo.save()');
    await b.reload();
    await openView(b);
    await until(b, `__allmylifeDupes.ready() >= 4`, 'all of them opened ahead', 30000);
    await b.ev(`(() => {
      const real = window.fetch; const on = new Map(); window.__most = 0;
      window.fetch = async (u, x) => {
        const id = x && x.method === 'HEAD' && (/du(tram|cape|book|lemon)/.exec(u) || [])[1];
        if (!id) return real(u, x);
        on.set(id, (on.get(id) || 0) + 1);
        window.__most = Math.max(window.__most, [...on.values()].filter(Boolean).length);
        await new Promise((r) => setTimeout(r, 60));
        try { return await real(u, x); } finally { on.set(id, on.get(id) - 1); }
      };
      window.__fetchBack = () => (window.fetch = real);
    })(), 1`);
    await b.click('[data-dup="merge"]');
    await until(b, `!!__allmylifeUndo.lib.item('ducapesml1').deleted_at && !__allmylifeDupes.state().merging`, 'merging all', 30000);
    await b.ev('(window.__fetchBack(), 1)');
    eq(await b.ev('window.__most'), 4, 'photos that were asked for at once');
    await b.ev('__allmylifeUndo.undo()');
    await until(b, `!__allmylifeUndo.lib.item('ducapesml1').deleted_at`, 'Undo of all');

    // 4. Redo opens them again: nothing gives way to a file that went meanwhile.
    const was = await snap(b);
    await row(b, 'dubookbig1 dubooksml1', 'open');
    await b.click('[data-dup="mergeone"]');
    const gone = (id) => b.ev(`!!__allmylifeUndo.lib.item('${id}').deleted_at`);
    await until(b, `!!__allmylifeUndo.lib.item('dubooksml1').deleted_at && !__allmylifeDupes.state().merging`, 'the merge', 20000);
    const is = await snap(b);
    await b.ev('__allmylifeUndo.undo()');
    await until(b, `!__allmylifeUndo.lib.item('dubooksml1').deleted_at`, 'Undo');
    same(await snap(b), was, 'after Undo');
    await b.ev('__allmylifeUndo.save()');
    await b.reload(); // (the step knows it after a restart too)
    await h.ready();
    fs.renameSync(file('dubookbig1'), `${file('dubookbig1')}.away`);
    await b.ev('(__allmylifeUndo.redo(), 1)');
    await toast('/can’t be redone just now/', 'Redo with the best one’s file away', 60000);
    eq([await gone('dubooksml1'), await b.ev('__allmylifeUndo.steps().future')], [false, 1], 'after that Redo');
    fs.renameSync(`${file('dubookbig1')}.away`, file('dubookbig1'));
    // While the files are opened, it can be stopped; and closing AllMyLife doesn't wait for them.
    await b.ev(`(__allmylifeDupes.whole(() => new Promise((r) => setTimeout(() => r(true), 25000))), 1)`);
    for (const [stop, what] of [[() => b.click('#toast button'), 'Stop'], [() => b.ev('__allmylifePrepareToClose()'), 'closing']]) {
      await b.ev('(__allmylifeUndo.redo(), 1)');
      await toast('/Making sure the best versions still open…Stop/', `${what}: what a Redo is doing`);
      await shot(b, shots, 'dup-redo');
      await stop();
      await toast('/Stopped. Nothing was changed/', what, 4000);
      eq([await gone('dubooksml1'), await b.ev('__allmylifeUndo.steps().future')], [false, 1], `after ${what}`);
    }
    await b.ev('(__allmylifeDupes.whole(null), 1)');
    await b.ev('(__allmylifeUndo.redo(), 1)');
    await until(b, `!!__allmylifeUndo.lib.item('dubooksml1').deleted_at`, 'Redo with it back', 60000);
    same(await snap(b), is, 'after Redo');

    // 5. “Add to a memory” is open while a merge takes the picked photo away: the version in its place is added.
    await openView(b);
    await b.ev(`(__allmylifeDupes.whole(() => new Promise((r) => setTimeout(() => r(true), 1800))), 1)`);
    await row(b, 'dulemonbg1 dulemonsm1', 'open');
    await b.click('[data-dup="mergeone"]');
    await h.view('all');
    await h.pick(['dulemonsm1']);
    await h.act('addmem');
    await until(b, `!!document.querySelector('.pw-pick-row')`, 'Add to a memory');
    await until(b, `!!__allmylifeUndo.lib.item('dulemonsm1').deleted_at`, 'the merge behind it', 20000);
    const title = await b.ev(`(() => { const r = document.querySelector('.pw-pick-row'); const t = r.textContent; r.click(); return t; })()`);
    await toast('/^Added /', `adding to ${title}`);
    const holders = (id) => b.ev(`__allmylifeUndo.live().events.filter((e) => !e.source && !e.photosDay && (e.items || []).includes('${id}')).length`);
    eq([await holders('dulemonbg1'), await holders('dulemonsm1')], [1, 0], 'which version was added');
    await b.ev('(__allmylifeDupes.whole(null), 1)');

    // 6. Two versions with many import keys keep all of them, after a restart too; and the Undo step was foreseen.
    const keys = (c, n) => Array.from({ length: n }, (_, i) => `fb${c}${String(i).padStart(3, '0')}${'k'.repeat(40)}`);
    await b.ev(`__allmylifeUndo.change((d) => { const e = d.events.find((x) => x.id === 'e49'); Object.assign(e, { items: ['dutrambig1', 'dutramsml1'], coverItem: 'dutrambig1', itemOwn: { dutrambig1: { key: 'fbx1', keys: ${JSON.stringify(keys('a', 40))} }, dutramsml1: { key: 'fbx2', keys: ${JSON.stringify(keys('b', 40))} } } }); }, 'Keys')`);
    await b.ev('__allmylifeUndo.save()');
    await openView(b);
    await row(b, 'dutrambig1 dutramsml1', 'open');
    await b.click('[data-dup="mergeone"]');
    await until(b, `!!__allmylifeUndo.lib.item('dutramsml1').deleted_at && !__allmylifeDupes.state().merging`, 'the merge with keys', 30000);
    const kept = () => b.ev(`(() => { const o = __allmylifeUndo.live().events.find((x) => x.id === 'e49').itemOwn.dutrambig1; return new Set([o.key, ...o.keys]).size; })()`);
    expect((await kept()) >= 82, `${await kept()} of 82 import keys were kept`);
    await b.ev('__allmylifeUndo.save()');
    const step = Buffer.byteLength(JSON.stringify(JSON.parse(fs.readFileSync(path.join(dir, 'undo-history.json'), 'utf8')).past.at(-1)));
    expect(step <= (await dup(b)).weight, `the Undo step takes ${step} bytes, ${Math.round((await dup(b)).weight)} were foreseen`);
    await b.reload();
    await h.ready();
    expect((await kept()) >= 82, `${await kept()} of 82 import keys are left after a restart`);

    // 7. A tag that is called “apart” is no Keep both: AllMyLife 3.0.0 can take that step back.
    await b.ev(`(async () => { while (__allmylifeUndo.steps().past) { const n = __allmylifeUndo.steps().past; await __allmylifeUndo.undo(); for (let i = 0; i < 100 && __allmylifeUndo.steps().past === n; i++) await new Promise((r) => setTimeout(r, 50)); } })()`);
    expect(await b.ev(`__allmylifeUndo.lib.change('Tag', [['tag', 'dualonepic', 'apart', true]].map((o) => [o[0], 'ducapebig1', o[2], o[3]]))`), 'the tag');
    await b.ev('__allmylifeUndo.save()');
    eq(JSON.parse(fs.readFileSync(path.join(dir, 'undo-history.json'), 'utf8')).version, 3, 'the version of a history with a tag called “apart”');
    // A change that no longer fits once the library answered leaves nothing behind.
    eq(await b.ev(`(() => { let n = 0; return __allmylifeUndo.lib.change('No', [['set', 'ducapebig1', 'caption', 'no']], { still: () => n++ < 1 }); })()`), null, 'a change that no longer fits');
    await sleep(500);
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(path.join(dir, 'library.db'), { readOnly: true });
    const left = db.prepare('SELECT count(*) n FROM staged').get().n;
    db.close();
    eq(left, 0, 'staged changes left');
    eq(b.errors.filter((e) => !/Failed to load resource|404/.test(e)), [], 'errors in the page');
  }, { allowErrors: true }); // (files that aren't there)

  await withDemo('dupsure2', async (b, dir) => {
    const h = hands(b);
    const pics = path.join(dir, 'photos');
    await h.ready();
    const day = (d) => ({ taken: `${d}T09:00:00`, taken_from: 'exif' });
    await stock(b, [
      R('dudaysbig1', 'capetown', 1600, { ...day('2023-05-01') }), R('dudayssml1', 'capetown', 480, { taken: '2023-05-03T09:00:00', taken_from: 'name' }),
      R('dustickbg1', 'lemontree', 1400), R('dusticksm1', 'lemontree', 480), R('dubookbig1', 'bookfair', 1600), R('dubooksml1', 'bookfair', 480),
    ]);
    // 8. A sticker that moves, said behind a long text in its file, is no copy of a still of its first frame.
    const png = Buffer.from(await b.ev(`(async () => { const c = new OffscreenCanvas(8, 8); c.getContext('2d').fillRect(0, 0, 8, 8); const u = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer()); return [...u]; })()`));
    const chunk = (kind, data) => Buffer.concat([Buffer.from([0, 0, 0, 0].map((_, i) => (data.length >>> (24 - 8 * i)) & 255)), Buffer.from(kind, 'latin1'), data, Buffer.alloc(4)]);
    const head = 8 + 25; // the mark, and the first piece (IHDR)
    fs.writeFileSync(path.join(pics, 'dustickbg1.png'), Buffer.concat([png.subarray(0, head), chunk('tEXt', Buffer.alloc(9000, 97)), chunk('acTL', Buffer.alloc(8)), png.subarray(head)]));
    // (Still, though its text holds those letters.)
    fs.writeFileSync(path.join(pics, 'dubookbig1.png'), Buffer.concat([png.subarray(0, head), chunk('tEXt', Buffer.from('a comment about acTL')), png.subarray(head)]));
    const recs = await b.ev(`['dustickbg1', 'dubookbig1'].map((id) => { const { tags, people, albums, id: _, ...r } = __allmylifeUndo.lib.item(id); return [id, r]; })`);
    await b.ev('__allmylifeUndo.save()');
    await b.stopServer();
    const { DatabaseSync } = require('node:sqlite');
    const sql = (fn) => { const db = new DatabaseSync(path.join(dir, 'library.db')); try { return fn(db); } finally { db.close(); } };
    eq(recs.length, 2, 'the two');
    sql((db) => { for (const id of ['dustickbg1', 'dubookbig1']) db.prepare('UPDATE items SET file = ? WHERE id = ?').run(`photos/${id}.png`, id); });
    await b.startServer();
    await b.reload();
    await h.ready();
    await openView(b);
    const keysNow = async () => (await groups(b)).map((g) => g.key).sort();
    eq(await keysNow(), ['dubookbig1 dubooksml1', 'dudaysbig1 dudayssml1'], 'with a sticker that moves');

    // 9. Another picture in the file it had (the same name and size in the library): looked at again, and no pair any more.
    await b.ev('__allmylifeUndo.save()');
    const small = path.join(pics, 'dubooksml1.thumb.jpg');
    const good = fs.readFileSync(small);
    fs.copyFileSync(path.join(pics, 'dusticksm1.thumb.jpg'), small);
    await b.reload();
    await openView(b);
    eq(await keysNow(), ['dubooksml1 dusticksm1', 'dudaysbig1 dudayssml1'], 'after another picture took its place: with the one it shows now');
    fs.writeFileSync(small, good);
    await b.reload();
    await openView(b);
    eq(await keysNow(), ['dubookbig1 dubooksml1', 'dudaysbig1 dudayssml1'], 'after it was put back');
    // And one that moves, put in the place of the one that would stay since: seen before a merge.
    const real = Buffer.from(await b.ev(`(async () => { const im = await createImageBitmap(await (await fetch('photos/dubookbig1.jpg')).blob()); const c = new OffscreenCanvas(im.width, im.height); c.getContext('2d').drawImage(im, 0, 0); const u = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 30000) s += String.fromCharCode(...u.subarray(i, i + 30000)); return btoa(s); })()`), 'base64');
    const asPng = path.join(pics, 'dubookbig1.png');
    fs.writeFileSync(asPng, real);
    const wholeBook = () => b.ev(`__allmylifeDupes.wholeOf('dubookbig1', 'dubooksml1')`);
    eq(await wholeBook(), true, 'the picture as a PNG');
    fs.writeFileSync(asPng, Buffer.concat([real.subarray(0, head), chunk('acTL', Buffer.alloc(8)), real.subarray(head)]));
    eq(await wholeBook(), false, 'one that moves, in its place');
    fs.writeFileSync(asPng, real);

    // 10. One that couldn't be opened is tried again when Duplicates is opened, and isn't among those “looked at”.
    await b.ev('__allmylifeUndo.save()');
    await stock(b, [R('dukitebig1', 'kites', 900), R('dukitesml1', 'kites', 480)]);
    const kite = path.join(pics, 'dukitesml1.thumb.jpg');
    fs.renameSync(kite, `${kite}.away`);
    await b.ev('__allmylifeUndo.save()');
    await b.reload();
    await openView(b);
    eq([(await dup(b)).unread, (await keysNow()).includes('dukitebig1 dukitesml1')], [1, false], 'one that isn’t there');
    expect(/tries again when you open Duplicates next/.test(await h.text('[data-dup-foot]')), `it says “${await h.text('[data-dup-foot]')}”`);
    fs.renameSync(`${kite}.away`, kite);
    await h.view('all');
    await openView(b, false);
    await until(b, `__allmylifeDupes.groups().some((g) => g.key === 'dukitebig1 dukitesml1')`, 'tried again when Duplicates is opened', 20000);

    // 11. A photo on two days of the timeline: both know it (search, their names), and it can be taken off, in a memory too.
    await b.ev(`__allmylifeUndo.change((d) => { d.layers.push({ id: 'l_ph', name: 'Photos', kind: 'moment', color: '#3f7d78' }); d.settings.photosLayer = 'l_ph'; }, 'Days')`);
    expect(await b.ev(`__allmylifeUndo.lib.change('On the timeline', [...['dudaysbig1', 'dudayssml1'].map((id) => ['set', id, 'on_timeline', 1]), ['set', 'dudaysbig1', 'lat', -33.9], ['set', 'dudaysbig1', 'lon', 18.4], ['set', 'dudaysbig1', 'place', 'Muizenberg, South Africa'], ['set', 'dudaysbig1', 'place_from', 'exif']])`), 'on the timeline');
    await until(b, `__allmylifeUndo.data().events.filter((e) => e.photosDay).length === 2`, 'the two days');
    await openView(b);
    await row(b, 'dudaysbig1 dudayssml1', 'open');
    await b.click('[data-dup="mergeone"]');
    await until(b, `!!__allmylifeUndo.lib.item('dudayssml1').deleted_at && !__allmylifeDupes.state().merging`, 'the merge', 30000);
    const title = (d) => b.ev(`__allmylifeUndo.dayTitle('photos-${d}')`);
    eq([await title('2023-05-01'), await title('2023-05-03')], ['Photos in Muizenberg', 'Photos in Muizenberg'], 'what the two days are called');
    eq([/Muizenberg, South Africa/.test(await b.ev(`__allmylifeUndo.dayWords('photos-2023-05-01')`)), /Muizenberg, South Africa/.test(await b.ev(`__allmylifeUndo.dayWords('photos-2023-05-03')`))], [true, true], 'what the timeline’s search finds the two days by');
    await b.ev(`__allmylifeUndo.change((d) => { d.events.find((e) => e.id === 'photos-2023-05-01').notes = 'zebrafinch'; d.events.find((e) => e.id === 'photos-2023-05-03').notes = 'quokkas'; d.events.find((e) => e.id === 'e58').items = ['dudaysbig1']; }, 'Words')`);
    const finds = (q) => b.ev(`__allmylifePhotos.words('dudaysbig1').includes('${q}')`);
    eq([await finds('zebrafinch'), await finds('quokkas')], [true, true], 'found by the words of either day');
    // (Taken off its own day before, the other day still holds it.)
    expect(await b.ev(`__allmylifeUndo.lib.change('Off', [['set', 'dudaysbig1', 'on_timeline', 0]])`), 'off its own day');
    await sleep(600);
    expect(await b.ev(`__allmylifeUndo.live().events.some((e) => e.photosDay && (e.items || []).includes('dudaysbig1'))`), 'the other day lost it');
    await h.view('all');
    await h.pick(['dudaysbig1']);
    await h.act('offline');
    await until(b, `!__allmylifeUndo.live().events.some((e) => e.photosDay && (e.items || []).includes('dudaysbig1'))`, 'taken off the timeline while it is in a memory');
    eq(await b.ev(`__allmylifeUndo.live().events.find((e) => e.id === 'e58').items`), ['dudaysbig1'], 'the memory it is in');

    // 12. “What can I do?” offers it, now that there is something to compare.
    await b.ev('(LLPhotos.close(), 1)');
    await b.click('#menuBtn');
    await b.click('#menu [data-act="whatcan"]');
    await b.click('#wcTab1');
    await b.click('#whatWin [data-wc-go="dupes"]');
    await until(b, `!document.querySelector('[data-pw-dup]').hidden`, 'Find duplicates from What can I do?');
    eq(b.errors.filter((e) => !/Failed to load resource|404/.test(e)), [], 'errors in the page');
  }, { allowErrors: true });

  // 13. Videos: the last moments, every one that goes, those that show nothing, and a sound nobody could hear.
  await withDemo('dupsure3', async (b, dir) => {
    const h = hands(b);
    await h.ready();
    await stockFilms(b, dir, [['vistillbg1', 'still'], ['vistillsm1', 'still-small'], ['vistillen1', 'still-end'], ['vicapebig1', 'cape'], ['vicapesml1', 'cape-small'], ['viblack001', 'black'], ['viblack002', 'black']]);
    await openView(b);
    const verdicts = Object.fromEntries((await b.ev('__allmylifeDupes.pairs()')).map((p) => [[p.a, p.b].sort().join(' '), p.v]));
    eq([verdicts['vistillbg1 vistillsm1'], verdicts['vicapebig1 vicapesml1']], ['clear', 'clear'], 'real copies');
    for (const pair of ['vistillbg1 vistillen1', 'vistillen1 vistillsm1']) expect(verdicts[pair] !== 'clear', 'a video whose last few pictures are another one is a clear match');
    expect(!(await groups(b)).some((g) => g.ticked && g.ids.includes('vistillen1')), 'it is ticked');
    const wholeOf = (...ids) => b.ev(`__allmylifeDupes.wholeOf(${ids.map((x) => JSON.stringify(x)).join(', ')})`);
    eq(await wholeOf('vicapebig1', 'vicapesml1'), true, 'a real copy');
    eq(await b.ev(`(__allmylifeDupes.feed([{ a: 'vicapebig1', b: 'vicapesml1', film: true, v: 'clear', sa: 1, sb: 1 }, { a: 'vicapebig1', b: 'vistillsm1', film: true, v: 'clear', sa: 1, sb: 0 }]), __allmylifeDupes.wholeOf('vicapebig1', 'vicapesml1', 'vistillsm1'))`), false, 'the second one that goes is another video');
    eq(await b.ev(`(__allmylifeDupes.feed([{ a: 'viblack001', b: 'viblack002', film: true, v: 'clear', sa: 0, sb: 0 }]), __allmylifeDupes.wholeOf('viblack001', 'viblack002'))`), false, 'two that show nothing at any moment');
    // One without a sound stays, and whether the other has one isn't known: it says so before it is used.
    await b.ev(`(__allmylifeDupes.feed([{ a: 'vistillbg1', b: 'vistillsm1', film: true, v: 'look', why: 'unheard', sa: 0, sb: null }]), 1)`);
    await until(b, `__allmylifeDupes.groups().some((g) => g.ids.includes('vistillsm1'))`, 'the pair');
    await sleep(400);
    await row(b, 'vistillbg1 vistillsm1', 'open');
    // (The one that may have sound is the best one, whatever its size. The person takes the other.)
    eq(await b.ev(`document.querySelectorAll('[data-dup="use"]').length`), 1, 'another one to use');
    await b.click('[data-dup="use"]');
    await until(b, `/It has no sound\\. Whether the other one has any couldn’t be checked/.test(document.querySelector('[data-pw-dup]').textContent)`, 'what it says about the sound', 5000);
    await shot(b, shots, 'dup-unsure-sound');
  }, { allowErrors: true });
}

// ---------- a merge is what was agreed to ----------
async function agreed({ withDemo }) {
  // 1. The library: every version is there, among the photos, and as it was looked at. Asked when the change is made, and when it is saved.
  const os = require('os');
  const alone = fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-dupagreed-'));
  const lib = require('../lib/library.cjs').createLibrary({ dataDir: alone });
  try {
    expect((await lib.open({})).state === 'on', 'the library did not open');
    const rec = (id) => ({ id, kind: 'photo', origin: 'import', file: `photos/${id}.jpg`, state: 'stored' });
    const at = '2026-12-27T10:00:00.000Z';
    const save = (id) => lib.call('prepare', { names: [id], stamp: id, disk: [] }).then(() => lib.call('done', { ids: [id] })).then(() => 'saved', (err) => (err.conflict ? 'refused' : err.message));
    let n = 0;
    const change = async (ops) => { const id = `other${String(++n).padStart(5, '0')}`; await lib.call('stage', { id, ops }); eq(await save(id), 'saved', 'the other window’s change'); };
    const others = {
      nothing: null,
      'words on the one that goes': (k, g) => [['set', g, 'caption', 'New']],
      'a tag on the one that stays': (k) => [['tag', k, 'sea', true]],
      'the one that stays, its adding undone': (k) => [['itemrec', k, null]],
      'the one that goes, its adding undone': (k, g) => [['itemrec', g, null]],
      'the one that stays, moved to Documents': (k) => [['set', k, 'shelf', 'doc']],
      'the one that stays, deleted': (k) => [['set', k, 'deleted_at', at]],
      // (An import leaves what the person changed last theirs, so who changed it last doesn't tell.)
      'the one that goes, put in an album by an import': 'album',
    };
    const joins = (g) => { const { DatabaseSync } = require('node:sqlite'); const db = new DatabaseSync(path.join(alone, 'library.db')); try { db.prepare("INSERT INTO album_items(album_id, item_id, origin) VALUES('albnew0001', ?, 'import:t2')").run(g); } finally { db.close(); } };
    for (const [what, ops] of Object.entries(others)) for (const when of ['before it is made', 'before it is saved']) {
      const [k, g] = [`dk${++n}aaaaaaa`, `dg${n}aaaaaaa`];
      await lib.call('write', { by: 'import:t1', items: [rec(k), rec(g)] });
      const id = `merge${String(n).padStart(5, '0')}`;
      const stage = () => lib.call('stage', { id, ops: [['set', k, 'on_timeline', 0], ['set', g, 'deleted_at', at]], sure: { [k]: ['import:t1', []], [g]: ['import:t1', []] } });
      const other = () => (ops === 'album' ? joins(g) : ops && change(ops(k, g)));
      if (when === 'before it is made') {
        await other();
        eq(!!(await stage()).ok, !ops, `${what}, ${when}`);
        if (!ops) eq(await save(id), 'saved', what);
      } else {
        eq(!!(await stage()).ok, true, `${what}: made`);
        await other();
        eq(await save(id), ops ? 'refused' : 'saved', `${what}, ${when}`);
      }
      eq(!!readDb(alone).items[g].deleted_at, !ops, `${what}, ${when}: the one that goes`);
    }
  } finally {
    await lib.close();
    fs.rmSync(alone, { recursive: true, force: true });
  }

  // 2. The sums: marks on a photo that was made a little lighter too, marks in a part of a video, and words at the end of a sound.
  const L = require('../public/lookalike.js');
  let seed = 11;
  const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const spotsAt = Array.from({ length: 260 }, () => [r() * 320, r() * 320, 4 + r() * 26, 40 + r() * 190, r() * 50]);
  const picture = ({ lighter = 0, mark = 0 } = {}) => {
    const a = new Uint8ClampedArray(320 * 320 * 4);
    for (let y = 0; y < 320; y++) for (let x = 0; x < 320; x++) {
      let v = 120;
      for (const [cx, cy, size, tone] of spotsAt) if (Math.abs(x - cx) < size && Math.abs(y - cy) < size * 0.6) v = tone;
      const on = mark && x >= 150 && x < 150 + mark && y >= 150 && y < 150 + mark;
      const i = (y * 320 + x) * 4;
      a.set(on ? [v + 60, v - 25, v - 40, 255] : [v + lighter, v + lighter, v + lighter, 255], i);
    }
    return { ...L.print(a, 320, 320), ar: 1 };
  };
  const own = picture();
  const says = (p) => { const m = L.compare(own, p); return [m.worst <= 7 && m.colour <= 2, m.worst <= 10 && m.colour <= 3, m.spot > 5 || m.dye > 4]; };
  eq([L.itsOwn(own, picture()), L.itsOwn(own, picture({ lighter: 2.6 }))], [true, true], 'a photo and its own small picture, a little lighter too');
  const marked = [18, 24, 30].map((mark) => picture({ lighter: 2.6, mark })).filter((p) => { const [clear, same] = says(p); return !clear && same; });
  expect(marked.length > 0, 'the check has no marked picture between the two limits');
  for (const p of marked) eq([says(p)[2], L.itsOwn(own, p)], [true, false], 'one with a mark on it, and a little lighter');
  const wide = (p) => ({ ...p, ar: 3 });
  for (const mark of [18, 24, 30]) eq(L.itsOwn(wide(own), wide(picture({ lighter: 2.6, mark }))), false, 'a panorama with a mark on it');
  eq(L.itsOwn(wide(own), wide(picture({ lighter: 2.6 }))), true, 'a panorama and its own small picture');
  const still = (at, odd) => ({ v: 'clear', fine: 0.95, worst: 3, colour: 1, spot: odd ? 9 : 1, dye: 1, at });
  const film = (from, to) => L.filmVerdict([...L.FILM.close, ...L.FILM.more].map((at) => still(at, at >= from && at <= to))).v;
  eq([film(2, 3), film(0.1, 0.4), film(0.5, 0.51)], ['clear', 'look', 'clear'], 'no mark, one in a third of a video, one at one moment');
  const talk = Float32Array.from({ length: 400 }, (_, i) => (i % 4 ? 0 : 1) * r() + 2.6 + Math.sin(i / 3) * 0.5);
  const longer = (m, v) => L.sameSound(talk, Float32Array.from([...talk, ...Array.from({ length: m }, () => v)]));
  eq([longer(15, 1), longer(7, 3), longer(15, 3)], [true, true, false], 'silence after it, a moment more of it, and other words after it');

  await withDemo('dupagreed', async (b, dir) => {
    const h = hands(b);
    const pics = path.join(dir, 'photos');
    const toast = (re, what, ms = 15000) => until(b, `${re}.test(document.querySelector('#toast').textContent)`, what, ms);
    const gone = (id) => b.ev(`!!__allmylifeUndo.lib.item('${id}').deleted_at`);
    const over = (what, ms = 30000) => until(b, `!__allmylifeDupes.state().merging`, what, ms);
    const slowFiles = (ms) => b.ev(`(__allmylifeDupes.whole(${ms ? `() => new Promise((r) => setTimeout(() => r(true), ${ms}))` : 'null'}), 1)`);
    const undone = async (id) => { await b.ev('__allmylifeUndo.undo()'); await until(b, `!__allmylifeUndo.lib.item('${id}').deleted_at`, `Undo (${id})`); await sleep(400); };
    const one = async (key) => { if ((await dup(b)).at) await b.click('[data-dup="back"]'); await row(b, key, 'open'); await b.click('[data-dup="mergeone"]'); };
    await h.ready();
    await stock(b, [...STOCK.filter((x) => /^du(tram|cape|book|lemon)/.test(x.id)), R('duscanned1', 'sundays', 900)]);
    expect(await b.ev(`__allmylifeUndo.lib.change('A scan', [['set', 'duscanned1', 'shelf', 'doc']])`), 'the scan');
    await places(b);
    await b.reload();
    await openView(b);
    const BOOK = 'dubookbig1 dubooksml1';
    const LEMON = 'dulemonbg1 dulemonsm1';

    // 3. Another window wrote about one of them, and this one hasn't heard of it: nothing is done, and it is listed as it is now. Then what it wrote comes along.
    await D.testOp(b.port, 'write', { by: 'import:t9', items: [{ id: 'dulemonsm1', caption: 'From the other window' }] });
    eq(await b.ev(`__allmylifeUndo.lib.item('dulemonsm1').caption`), null, 'what this window knows of it');
    await one(LEMON);
    await toast('/changed meanwhile, so nothing was changed/', 'what is said of it', 30000);
    await over('the refused one');
    eq([await gone('dulemonsm1'), await b.ev(`__allmylifeUndo.lib.item('dulemonsm1').caption`), (await groups(b)).some((g) => g.key === LEMON)], [false, 'From the other window', true], 'after another window’s change');
    await sleep(300);
    await one(LEMON);
    await until(b, `!!__allmylifeUndo.lib.item('dulemonsm1').deleted_at`, 'the merge after another window’s change', 30000);
    await over('that merge');
    const lemon = await b.ev(`[__allmylifeUndo.lib.item('dulemonbg1').caption, ...__allmylifeUndo.live().events.filter((e) => (e.items || []).includes('dulemonbg1')).map((e) => ((e.itemOwn || {}).dulemonbg1 || {}).cap)].filter(Boolean)`);
    eq(lemon, ['From the other window'], 'the other window’s words');

    // 4. An edit while a Redo opens the files: the edit stays, and nothing is done again over it.
    await undone('dulemonsm1');
    await slowFiles(1500);
    await b.ev('(__allmylifeUndo.redo(), 1)');
    await toast('/Making sure the best versions still open/', 'the Redo');
    await b.ev(`(__allmylifeUndo.change((d) => { d.events.find((e) => e.id === 'e14').title = 'Written meanwhile'; }, 'Title'), 1)`);
    await sleep(2500);
    eq([await b.ev(`__allmylifeUndo.live().events.find((e) => e.id === 'e14').title`), await gone('dulemonsm1')], ['Written meanwhile', false], 'an edit during a Redo');
    await slowFiles(0);

    // 5. The check changes its mind about a clear match while it waits: back in the list, unticked. (One that was no clear match before may go on.)
    await openView(b);
    const doubt = (key, more) => b.ev(`(() => { const p = __allmylifeDupes.pairs().find((x) => [x.a, x.b].sort().join(' ') === '${key}'); __allmylifeDupes.takeBack({ ...p, ...${JSON.stringify(more)} }, true); return 1; })()`);
    expect(await b.ev(`__allmylifeUndo.lib.change('Out of its album', [['album', 'dubooksml1', 'albFb', false]])`), 'out of its album');
    const plain = await b.ev(`__allmylifeUndo.lib.item('dubookbig1').by`);
    await slowFiles(1500);
    await one(BOOK);
    await doubt(BOOK, { worst: 15 });
    await over('the merge that was doubted');
    eq([await gone('dubooksml1'), (await groups(b)).find((g) => g.key === BOOK).ticked], [false, false], 'a clear match that became one to look at');
    await one(BOOK);
    await until(b, `!!__allmylifeUndo.lib.item('dubooksml1').deleted_at`, 'one that was said to differ a little', 30000);
    await over('that one');
    // (It got nothing from the other one, and is part of the change all the same: it is the person's choice from then on, not only its import's.)
    expect((await b.ev(`__allmylifeUndo.lib.item('dubookbig1').by`)) !== plain, 'the one that stays isn’t part of the change');
    eq(await b.ev(`__allmylifeUndo.save().then(() => 1)`), 1, 'saving');
    const history = path.join(dir, 'undo-history.json');
    const step = () => JSON.parse(fs.readFileSync(history, 'utf8')).past.at(-1).diff.lib;
    eq([step().best, step().loose], [[['dubookbig1', 'dubooksml1']], ['dubooksml1']], 'what the Undo step knows of it');
    await slowFiles(0);
    await undone('dubooksml1');
    await doubt(BOOK, { worst: 3 });

    // …and of three that go together, a doubt about another pair than the one they were asked about: that wasn't agreed to either.
    const CAPE = 'ducapebig1 ducapemid1 ducapesml1';
    await openView(b);
    await doubt('ducapebig1 ducapemid1', { worst: 15 });
    await slowFiles(1500);
    await one(CAPE);
    await doubt('ducapebig1 ducapesml1', { worst: 15 });
    await over('the merge of three that was doubted');
    eq([await gone('ducapemid1'), await gone('ducapesml1')], [false, false], 'a second pair of three that became one to look at');
    await slowFiles(0);
    await one(CAPE);
    await until(b, `!!__allmylifeUndo.lib.item('ducapesml1').deleted_at`, 'three that were said to differ a little', 30000);
    await over('those three');
    await undone('ducapesml1');
    await doubt('ducapebig1 ducapemid1', { worst: 3 });
    await doubt('ducapebig1 ducapesml1', { worst: 3 });
    await openView(b);

    // 6. A file goes while the change waits for its turn at the library.
    await b.ev(`(() => { const real = window.fetch; window.fetch = async (u, x) => { if (String(u).includes('library/stage')) { window.fetch = real; await new Promise((r) => setTimeout(r, 2500)); } return real(u, x); }; __allmylifeUndo.lib.change('Slow', [['set', 'dutrambig1', 'caption', 'slow']]); })(), 1`);
    await one(BOOK);
    await sleep(1500);
    fs.renameSync(path.join(pics, 'dubookbig1.jpg'), path.join(pics, 'dubookbig1.away'));
    await over('the one whose file went');
    eq(await gone('dubooksml1'), false, 'a merge into a file that went while it waited');
    fs.renameSync(path.join(pics, 'dubookbig1.away'), path.join(pics, 'dubookbig1.jpg'));

    // 7. Stop while the library is asked: nothing is changed, and nothing is left waiting there.
    await b.ev(`(() => { const real = window.fetch; window.fetch = async (u, x) => { const a = await real(u, x); if (String(u).includes('library/stage')) { window.fetch = real; window.__staged = true; await new Promise((r) => setTimeout(r, 3500)); } return a; }; })(), 1`);
    await one(BOOK);
    await until(b, 'window.__staged === true', 'the library being asked');
    await until(b, `!!document.querySelector('[data-dup="stop"]')`, 'Stop, while the library is asked', 2800);
    await b.ev(`(document.querySelector('[data-dup="stop"]').click(), 1)`);
    await over('Stop');
    await sleep(500);
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(path.join(dir, 'library.db'), { readOnly: true });
    const left = db.prepare("SELECT count(*) n FROM staged WHERE id NOT IN (SELECT id FROM commits)").get().n;
    db.close();
    eq([await gone('dubooksml1'), left], [false, 0], 'after Stop while the library was asked');

    // 8. The Undo step of one that many memories show, each with words of its own from then on, is foreseen as large as it is.
    await b.ev(`__allmylifeUndo.change((d) => { const e = d.events.find((x) => x.id === 'e45'); const { photos, videos, cover, noCover, ...bare } = structuredClone(e); for (let i = 0; i < 100; i++) d.events.push({ ...structuredClone(bare), id: 'many' + String(i).padStart(4, '0'), items: ['dubookbig1'], coverItem: 'dubookbig1', itemOwn: undefined }); }, 'Many')`);
    expect(await b.ev(`__allmylifeUndo.lib.change('Words', [['set', 'dubookbig1', 'caption', '${'long words '.repeat(80).trim()}'], ['set', 'dubooksml1', 'caption', 'And these'], ['set', 'dubooksml1', 'note', 'Written in Documents']])`), 'the words');
    await sleep(500);
    await b.ev(`(__allmylifeUndo.change((d) => { const e = d.events.find((x) => x.id === 'e58'); for (const k of ['photos', 'videos', 'cover', 'noCover']) delete e[k]; Object.assign(e, { items: ['ducapesml1'], coverItem: 'ducapesml1' }); d.events = d.events.filter((e) => e.id !== 'fb0608'); }, 'Out of them'), 1)`);
    await openView(b);
    await one(BOOK);
    await until(b, `!!__allmylifeUndo.lib.item('dubooksml1').deleted_at`, 'the merge in many memories', 30000);
    await over('that');
    const foreseen = (await dup(b)).weight;
    await b.ev('__allmylifeUndo.save()');
    const took = Buffer.byteLength(JSON.stringify(JSON.parse(fs.readFileSync(history, 'utf8')).past.at(-1)));
    expect(took > 100 * 800 && took <= foreseen, `the Undo step takes ${took} bytes, ${Math.round(foreseen)} were foreseen`);
    expect(/And these/.test(await b.ev(`__allmylifeUndo.lib.item('dubookbig1').caption`)), 'the words of the other one');
    eq(await b.ev(`__allmylifeUndo.lib.item('dubookbig1').note`), 'Written in Documents', 'the note of the other one');
    // …and what only a memory says with it now is found.
    await b.ev(`(__allmylifeUndo.change((d) => { const e = d.events.find((x) => x.id === 'many0007'); e.photos.find((p) => p.file === 'dubookbig1.jpg').cap = 'Only said here'; }, 'Own words'), 1)`);
    expect(!/Only said here/.test(await b.ev(`__allmylifeUndo.lib.item('dubookbig1').caption`)), 'the library says it too');
    await until(b, `__allmylifePhotos.words('dubookbig1').includes('only said here')`, 'words that are only in a memory', 3000);
    await b.ev('__allmylifeUndo.undo()');
    await sleep(300);

    // 9. A history whose list of what goes for what isn't whole is no history: such a step is never done again unseen.
    await undone('dubooksml1');
    await b.ev('__allmylifeUndo.save()');
    eq(await b.ev('__allmylifeUndo.steps().future'), 2, 'what can be redone'); // (the merge, and the words after it)
    const good = fs.readFileSync(history, 'utf8');
    for (const best of [undefined, [], [['dubookbig1']], [['dubookbig1', 'dulemonsm1']], 'x']) {
      await b.stopServer();
      const all = JSON.parse(good);
      all.future.at(-1).diff.lib.best = best;
      fs.writeFileSync(history, JSON.stringify(all));
      await b.startServer();
      await b.reload();
      await h.ready();
      eq(await b.ev('__allmylifeUndo.steps().future'), 0, `what can be redone with ${JSON.stringify(best)}`);
    }

    // 10. On the timeline by its date, and in a memory: it can be taken off the timeline.
    await b.ev(`__allmylifeUndo.change((d) => { d.layers.push({ id: 'l_ph', name: 'Photos', kind: 'moment', color: '#3f7d78' }); d.settings.photosLayer = 'l_ph'; }, 'Days')`);
    expect(await b.ev(`__allmylifeUndo.lib.change('On the timeline', [['set', 'dutrambig1', 'on_timeline', 1]])`), 'on the timeline');
    await until(b, `__allmylifeUndo.data().events.some((e) => e.photosDay === '2024-03-09')`, 'its day');
    await openView(b);
    await h.view('all');
    await h.pick(['dutrambig1']);
    await h.act('offline');
    await until(b, `!__allmylifeUndo.lib.item('dutrambig1').on_timeline`, 'taken off while it is in a memory');

    // 11. Closing AllMyLife while a Redo opens files and a note about a document is being typed: the Redo stops, the note is saved.
    await h.view('dupes');
    await sleep(400);
    await one(BOOK);
    await until(b, `!!__allmylifeUndo.lib.item('dubooksml1').deleted_at`, 'one more merge', 30000);
    await over('it');
    await undone('dubooksml1');
    await slowFiles(25000);
    await b.ev(`(LLPhotos.open({ side: 'doc' }), __allmylifePhotos.reach('duscanned1'), 1)`);
    await sleep(300);
    await b.click('#pw-duscanned1 .pd-words');
    await until(b, `!!document.querySelector('#pdNote')`, 'the scan');
    await b.ev('(__allmylifeUndo.redo(), 1)');
    await toast('/Making sure the best versions still open/', 'the Redo');
    await b.click('#pdNote');
    await b.type('Blue folder');
    const from = Date.now();
    eq(await b.ev('__allmylifePrepareToClose()'), true, 'closing');
    expect(Date.now() - from < 10000, `closing took ${Date.now() - from} ms`);
    eq([await b.ev(`__allmylifeUndo.lib.item('duscanned1').note`), await gone('dubooksml1')], ['Blue folder', false], 'the note, and the Redo that was stopped');
    await slowFiles(0);
    eq(b.errors.filter((e) => !/Failed to load resource|404/.test(e)), [], 'errors in the page');
  }, { allowErrors: true, env: { ALLMYLIFE_TEST_HOOKS: '1' } });
}

// ---------- the check in the background ----------
async function checking({ withDemo }) {
  await withDemo('dupcheck', async (b, dir) => {
    const h = hands(b);
    await stock(b);
    // (More, all of different shapes, so a check takes a while and finds nothing in them.)
    await stock(b, Array.from({ length: 40 }, (_, i) => R(`dumany${String(i).padStart(4, '0')}`, 'station', 300 + i, { ar: 0.5 * 1.04 ** i })));
    await places(b);
    const pics = path.join(dir, 'photos');
    // Nothing is looked at before the view was opened once.
    await h.ready();
    await h.open();
    await sleep(3500);
    eq([(await dup(b)).state, await b.ev(`document.querySelector('[data-pw-view="dupes"] small')`)], ['', null], 'before the view was opened');

    // 1. Closed half-way: the next check carries on, by itself, and ends the same.
    await h.view('dupes');
    const half = await b.ev(`new Promise((r) => { const t = setInterval(() => { const s = __allmylifeDupes.state(); if (s.done > 0) { clearInterval(t); r(s); } }, 3); })`);
    expect(half.state === 'checking' && half.done < half.total, `the check was over too soon: ${JSON.stringify(half)}`);
    await b.reload();
    await h.ready();
    await until(b, `__allmylifeDupes.state().state !== ''`, 'the check going on after a restart, by itself', 15000);
    await checked(b);
    eq((await groups(b)).length, 5, 'what a check stopped half-way finds');
    const pairs = (await dup(b)).pairs;

    // 2. New photos only: what was looked at isn't fetched again.
    await stock(b, [R('dusunsml01', 'sundays', 420, {})]);
    await until(b, `__allmylifeDupes.groups().length === 6 && !__allmylifeDupes.state().merging`, 'the new photo’s match', 15000);
    eq((await groups(b)).find((g) => g.ids.includes('dusunsml01')).ids, ['dualonepic', 'dusunsml01'], 'the new photo and its other version');
    expect((await dup(b)).pairs === pairs + 1, 'more was compared than the new photo');
    expect((await dup(b)).fetched <= 6, `${(await dup(b)).fetched} small pictures were opened for one new photo`);

    // 3. A photo that can't be read: said, the rest is checked, and it is tried again next time.
    const away = path.join(pics, 'away');
    fs.mkdirSync(away);
    const hide = (ids) => ids.forEach((id) => fs.renameSync(path.join(pics, `${id}.thumb.jpg`), path.join(away, `${id}.thumb.jpg`)));
    const back = () => fs.readdirSync(away).forEach((f) => fs.renameSync(path.join(away, f), path.join(pics, f)));
    await stock(b, [R('dutilebig1', 'tiles', 1200, {}), R('dutilesml1', 'tiles', 420, {})]);
    hide(['dutilesml1']);
    await b.ev('__allmylifeDupes.check()');
    await sleep(200);
    await checked(b);
    eq((await dup(b)).unread, 1, 'photos that couldn’t be opened');
    await openView(b);
    expect(/1 photo couldn’t be opened just now, so it wasn’t compared/.test(await h.text('[data-dup-foot]')), `it says “${await h.text('[data-dup-foot]')}”`);
    back();
    await b.ev('__allmylifeDupes.check()');
    await until(b, `__allmylifeDupes.groups().length === 7 && !__allmylifeDupes.state().merging`, 'tried again');

    // 4. The folder away: the check says so and stops, what was found stays, and Try again carries on.
    const more = Array.from({ length: 30 }, (_, i) => R(`dumore${String(i).padStart(4, '0')}`, 'suitcase', 300 + i, { ar: 0.5 * 1.04 ** i }));
    await stock(b, more);
    hide(more.map((x) => x.id));
    // (Thirty in a row that can't be opened, the others can: no reason to stop.)
    await b.ev('(__allmylifeDupes.check(), 1)');
    await checked(b);
    eq((await dup(b)).unread, 30, 'photos that couldn’t be opened, one after another');
    hide(fs.readdirSync(pics).filter((f) => /\.thumb\.jpg$/.test(f)).map((f) => f.slice(0, -10)));
    await b.ev('(__allmylifeDupes.check(), 1)');
    await until(b, `__allmylifeDupes.state().state === 'stopped'`, 'the check says the photos are away', 20000);
    eq((await dup(b)).why, 'away', 'why it stopped');
    await until(b, `/Your photos can’t be reached[^]*Try again/.test(document.querySelector('[data-dup-state]').textContent)`, 'the list says so');
    back();
    await b.click('[data-dup="again"]');
    await checked(b);
    expect((await groups(b)).length >= 7, 'Try again didn’t find them');

    await b.ev('__allmylifeUndo.save()');
    await b.reload();
    // 5. Late answers: a photo deleted, and the window closed, while the file of the best one is being looked for.
    await openView(b);
    const was = await snap(b);
    const late = async (meanwhile, what) => {
      await openView(b);
      if ((await dup(b)).at) await b.click('[data-dup="back"]');
      await row(b, 'dulemonbg1 dulemonsm1', 'open');
      await b.ev(`(__allmylifeDupes.whole((it) => new Promise((r) => setTimeout(r, 900)).then(() => __allmylifeDupes.wholeOf(it.id))), 1)`);
      await b.click('[data-dup="mergeone"]');
      await b.ev(meanwhile);
      await sleep(1600);
      await b.ev('(__allmylifeDupes.whole(null), 1)');
      expect(!(await dup(b)).merging, `${what}: it is still at it`);
    };
    await late(`__allmylifeUndo.lib.change('Delete', [['set', 'dulemonsm1', 'deleted_at', '2026-12-24T10:00:00Z']])`, 'one deleted meanwhile');
    expect(/nothing was changed/.test(await h.toast()), `it says “${await h.toast()}”`);
    await b.ev('__allmylifeUndo.undo()');
    await until(b, `!__allmylifeUndo.lib.item('dulemonsm1').deleted_at`, 'Undo of the delete');
    same(await snap(b), was, 'nothing else changed');
    // Moved to Documents meanwhile, or given other words: nothing is done with what was worked out before.
    await late(`__allmylifeUndo.lib.change('To Documents', [['set', 'dulemonbg1', 'shelf', 'doc']])`, 'moved to Documents meanwhile');
    expect(/nothing was changed/.test(await h.toast()) && !(await b.ev(`__allmylifeUndo.lib.item('dulemonsm1').deleted_at`)), `a photo gave way to a document: “${await h.toast()}”`);
    await b.ev('__allmylifeUndo.undo()');
    await until(b, `!__allmylifeUndo.lib.item('dulemonbg1').shelf`, 'Undo of the move');
    // Gone on to the next one meanwhile: it stays there.
    await late(`(document.querySelector('[data-dup="prev"]').click(), 1)`, 'another one opened meanwhile');
    await until(b, `!!__allmylifeUndo.lib.item('dulemonsm1').deleted_at`, 'the merge that was asked for');
    expect((await dup(b)).at && !/dulemon/.test((await dup(b)).at), 'the one opened meanwhile was left');
    await b.ev('__allmylifeUndo.undo()');
    await until(b, `!__allmylifeUndo.lib.item('dulemonsm1').deleted_at`, 'Undo');
    if ((await dup(b)).at) await b.key('Escape');
    same(await snap(b), was, 'after what came between');
    await late(`(document.querySelector('[data-dup="mergeone"]').click(), document.querySelector('[data-dup="keepone"]').click(), LLPhotos.close(), 1)`, 'the window closed meanwhile');
    await until(b, `!!__allmylifeUndo.lib.item('dulemonsm1').deleted_at`, 'the merge that was asked for');
    nothingLeft(was, await snap(b), { dulemonsm1: 'dulemonbg1' }, 'the window closed meanwhile');
    await b.ev('__allmylifeUndo.undo()');
    await until(b, `!__allmylifeUndo.lib.item('dulemonsm1').deleted_at`, 'one Undo takes it back');
    same(await snap(b), was, 'after Undo');

    // One after another without waiting for the files: each is done, as its own Undo step. A double click is one click.
    await openView(b);
    if ((await dup(b)).at) await b.click('[data-dup="back"]');
    const steps0 = await steps(b);
    const groups0 = (await groups(b)).length;
    await b.ev(`(__allmylifeDupes.whole(() => new Promise((r) => setTimeout(() => r(true), 900))), 1)`);
    await row(b, 'dutrambig1 dutramsml1', 'open');
    const quick = await b.ev(`(async () => { const go = () => document.querySelector('[data-dup="mergeone"]').click(); const at = [__allmylifeDupes.state().at]; go(); at.push(__allmylifeDupes.state().at); go(); at.push(__allmylifeDupes.state().at); await new Promise((r) => setTimeout(r, 300)); go(); at.push(__allmylifeDupes.state().at); return [at, __allmylifeDupes.groups().length]; })()`);
    expect(quick[0][0] !== quick[0][1] && quick[0][1] === quick[0][2] && quick[0][2] !== quick[0][3] && quick[1] === groups0 - 2, `what was compared after each click: ${JSON.stringify(quick)}`);
    same(await snap(b), was, 'something changed before the files were opened');
    await until(b, `!__allmylifeDupes.state().merging`, 'both of them', 8000);
    eq([(await groups(b)).length, await steps(b)], [groups0 - 2, steps0 + 2], 'groups left, and Undo steps');
    await b.ev('(__allmylifeDupes.whole(null), 1)');
    for (const n of [groups0 - 1, groups0]) await b.ev('__allmylifeUndo.undo()'), await until(b, `__allmylifeDupes.groups().length === ${n}`, 'Undo of one of them');
    same(await snap(b), was, 'after Undo of both');

    // Stop while the change itself is on its way, and a version settled by hand that comes back: unticked, nothing changed.
    await openView(b);
    if ((await dup(b)).at) await b.click('[data-dup="back"]');
    await b.ev(`(__allmylifeDupes.whole(() => new Promise((r) => setTimeout(() => r(true), 700))), 1)`);
    await row(b, 'ducapebig1 ducapemid1 ducapesml1', 'open');
    await b.click('[data-ver="ducapemid1"] [data-dup="use"]');
    await b.click('[data-dup="mergeone"]');
    await until(b, `!!document.querySelector('[data-dup="stop"]')`, 'Stop');
    await b.click('[data-dup="stop"]');
    await until(b, `!__allmylifeDupes.state().merging`, 'stopped');
    same(await snap(b), was, 'after Stop');
    eq((await groups(b)).find((g) => g.ids.includes('ducapebig1')).ticked, false, 'one settled by hand that wasn’t done');
    if ((await dup(b)).at) await b.click('[data-dup="back"]');
    await row(b, 'ducapebig1 ducapemid1 ducapesml1', 'tick');
    // A match that was taken back while the files are opened (the other two still fit each other): nothing is done.
    await row(b, 'ducapebig1 ducapemid1 ducapesml1', 'open');
    await b.click('[data-dup="mergeone"]');
    const taken = await b.ev(`(() => { const all = __allmylifeDupes.pairs().filter((p) => [p.a, p.b].includes('ducapebig1')); window.takenBack = all; for (const p of all) __allmylifeDupes.takeBack(p); return all.length; })()`);
    eq(taken, 2, 'matches of the one that stays');
    await until(b, `!__allmylifeDupes.state().merging`, 'given up', 8000);
    await b.ev('(window.takenBack.forEach((p) => __allmylifeDupes.takeBack(p, true)), 1)');
    same(await snap(b), was, 'a merge whose match was taken back');
    if ((await dup(b)).at) await b.click('[data-dup="back"]');
    // Kept, and stopped before it was saved: not ticked for "use the best one" afterwards.
    await b.ev(`(__allmylifeDupes.hold(true), 1)`);
    await row(b, 'dutrambig1 dutramsml1', 'keepone');
    await until(b, `!!document.querySelector('[data-dup="stop"]')`, 'Stop while the library is busy');
    await b.ev(`(document.querySelector('[data-dup="stop"]').click(), 1)`); // (above the list, which is scrolled)
    await b.ev(`(__allmylifeDupes.hold(false), 1)`);
    await until(b, `!__allmylifeDupes.state().merging`, 'stopped');
    same(await snap(b), was, 'a keep that was stopped');
    eq((await groups(b)).find((g) => g.ids.includes('dutrambig1')).ticked, false, 'one that was to stay as it is');
    await row(b, 'dutrambig1 dutramsml1', 'tick');
    // While a memory is being edited nothing is changed under it; it is done once the form is closed.
    await b.ev(`(() => { const f = document.createElement('form'); f.className = 'ev-form'; f.id = 'heldForm'; f.textContent = 'x'; document.body.append(f); return 1; })()`);
    await row(b, 'dutrambig1 dutramsml1', 'open');
    await b.click('[data-dup="mergeone"]');
    await sleep(1500);
    same(await snap(b), was, 'a merge while a memory is being edited');
    await b.ev(`(document.querySelector('#heldForm').remove(), 1)`);
    await until(b, `!__allmylifeDupes.state().merging && !!__allmylifeUndo.lib.item('dutramsml1').deleted_at`, 'the merge, after the form was closed', 8000);
    await b.ev('__allmylifeUndo.undo()');
    await until(b, `!__allmylifeUndo.lib.item('dutramsml1').deleted_at`, 'Undo of it');
    same(await snap(b), was, 'after Undo of it');
    if ((await dup(b)).at) await b.click('[data-dup="back"]');
    // A backup that is restored while the files are opened: what was asked for before isn't done to it.
    await row(b, 'dutrambig1 dutramsml1', 'open');
    await b.click('[data-dup="mergeone"]');
    await b.ev('(__allmylifeUndo.lib.newLife(), 1)');
    await until(b, `!__allmylifeDupes.state().merging`, 'given up', 8000);
    same(await snap(b), was, 'a merge asked for before a backup was restored');
    await b.ev('(__allmylifeDupes.whole(null), 1)');

    // 6. The best one's file isn't there: nothing gives way to it, alone or among many.
    fs.renameSync(path.join(pics, 'dubookbig1.jpg'), path.join(away, 'dubookbig1.jpg'));
    await openView(b);
    if ((await dup(b)).at) await b.click('[data-dup="back"]');
    await row(b, 'dubookbig1 dubooksml1', 'open');
    await b.click('[data-dup="mergeone"]');
    await until(b, `/Nothing was changed: one of the files can’t be opened/.test(document.querySelector('#toast').textContent)`, 'it says why nothing was changed');
    same(await snap(b), was, 'after a merge that couldn’t be done');
    await b.key('Escape');
    await b.click('[data-dup="merge"]');
    await until(b, `!!__allmylifeUndo.lib.item('ducapesml1').deleted_at`, 'the others merged');
    expect(!(await b.ev(`__allmylifeUndo.lib.item('dubooksml1').deleted_at`)) && /1 was left as it is/.test(await h.toast()), `the one without its file went too, or it isn’t said: ${await h.toast()}`);
    back();
    await b.ev('__allmylifeUndo.undo()');
    await until(b, `!__allmylifeUndo.lib.item('ducapesml1').deleted_at`, 'Undo');
    same(await snap(b), was, 'after Undo of many');
    // The same for a damaged one: broken off half-way (it still opens, grey from there on), or not a picture at all.
    const good = fs.readFileSync(path.join(pics, 'dubookbig1.jpg'));
    for (const [bad, what] of [[good.subarray(0, Math.floor(good.length * 0.45)), 'broken off'], [good.subarray(0, Math.floor(good.length * 0.96)), 'broken off near its end'], [Buffer.alloc(5000, 7), 'not a picture']]) {
      fs.writeFileSync(path.join(pics, 'dubookbig1.jpg'), bad);
      eq([await b.ev(`__allmylifeDupes.wholeOf('dubookbig1')`), await b.ev(`__allmylifeDupes.wholeOf('ducapebig1')`)], [false, true], `a file that is ${what}, and a good one`);
    }
    // Another photo in its place, with that one's own small picture: they fit each other, but not the version that would go.
    const small = fs.readFileSync(path.join(pics, 'dubookbig1.thumb.jpg'));
    for (const end of ['.jpg', '.thumb.jpg']) fs.copyFileSync(path.join(pics, `ducapebig1${end}`), path.join(pics, `dubookbig1${end}`));
    eq([await b.ev(`__allmylifeDupes.wholeOf('dubookbig1', 'dubooksml1')`), await b.ev(`__allmylifeDupes.wholeOf('ducapebig1', 'ducapesml1')`)], [false, true], 'another photo in its place, and a good one');
    const sml = path.join(pics, 'dubooksml1.thumb.jpg');
    const had = fs.existsSync(sml) && fs.readFileSync(sml);
    fs.writeFileSync(sml, Buffer.alloc(500, 7));
    eq(await b.ev(`__allmylifeDupes.wholeOf('dubookbig1', 'dubooksml1')`), false, 'another photo in its place, and the small picture of the other one is damaged');
    if (had) fs.writeFileSync(sml, had);
    else fs.rmSync(sml);
    // Another photo in the place of the third version: it doesn't go for the best one.
    const third = path.join(pics, 'ducapesml1.thumb.jpg');
    const its = fs.existsSync(third) && fs.readFileSync(third);
    fs.writeFileSync(third, small);
    eq(await b.ev(`__allmylifeDupes.wholeOf('ducapebig1', 'ducapemid1', 'ducapesml1')`), false, 'another photo in the place of the third version');
    if (its) fs.writeFileSync(third, its);
    else fs.rmSync(third);
    eq(await b.ev(`__allmylifeDupes.wholeOf('ducapebig1', 'ducapemid1', 'ducapesml1')`), true, 'all three as they were');
    // A small one of itself in its place.
    for (const end of ['.jpg', '.thumb.jpg']) fs.writeFileSync(path.join(pics, `dubookbig1${end}`), small);
    eq(await b.ev(`__allmylifeDupes.wholeOf('dubookbig1', 'dubooksml1')`), false, 'its small picture in its place');
    fs.writeFileSync(path.join(pics, 'dubookbig1.thumb.jpg'), small);
    fs.writeFileSync(path.join(pics, 'dubookbig1.jpg'), Buffer.alloc(5000, 7));
    await openView(b);
    await row(b, 'dubookbig1 dubooksml1', 'open');
    await b.click('[data-dup="mergeone"]');
    await until(b, `/Nothing was changed: one of the files can’t be opened/.test(document.querySelector('#toast').textContent)`, 'a damaged file');
    same(await snap(b), was, 'after a merge with a damaged file');
    fs.writeFileSync(path.join(pics, 'dubookbig1.jpg'), good);
    await b.key('Escape');
    // Many files to open first: it says how far it is, and Stop leaves everything as it was.
    await b.ev(`(__allmylifeDupes.whole(() => new Promise((r) => setTimeout(() => r(true), 700))), 1)`);
    await b.click('[data-dup="merge"]');
    await until(b, `/Making sure the best versions open\\d of \\d/.test(document.querySelector('[data-dup-state]').textContent)`, 'how far it is');
    await b.click('[data-dup="stop"]');
    await until(b, `/Stopped. Nothing was changed/.test(document.querySelector('#toast').textContent)`, 'Stop');
    // A file that was fine, and is gone by the time the last one is looked at: it doesn't win either.
    await b.ev(`(__allmylifeDupes.whole((it) => new Promise((r) => setTimeout(() => r(true), it.id === 'dubookbig1' ? 0 : 2300))), 1)`);
    await b.click('[data-dup="merge"]');
    await sleep(400);
    fs.renameSync(path.join(pics, 'dubookbig1.jpg'), path.join(away, 'dubookbig1.jpg'));
    await until(b, `!!__allmylifeUndo.lib.item('ducapesml1').deleted_at`, 'the merge of the others', 20000);
    expect(!(await b.ev(`__allmylifeUndo.lib.item('dubooksml1').deleted_at`)), 'a file that went meanwhile took a good one’s place');
    fs.renameSync(path.join(away, 'dubookbig1.jpg'), path.join(pics, 'dubookbig1.jpg'));
    await b.ev('__allmylifeUndo.undo()');
    await until(b, `!__allmylifeUndo.lib.item('ducapesml1').deleted_at`, 'Undo');
    await b.ev('(__allmylifeDupes.whole(null), 1)');
    same(await snap(b), was, 'after Stop');

    // 7. Merging while a check runs: neither disturbs the other. (The files written again above are looked at first.)
    await b.ev('(__allmylifeDupes.check(), 1)');
    await sleep(300);
    await checked(b);
    await b.ev('(__allmylifeDupes.check(), 1)');
    await openView(b, false);
    const asked = Object.fromEntries((await groups(b)).filter((g) => g.ticked).flatMap((g) => g.ids.slice(1).map((id) => [id, g.ids[0]])));
    expect(Object.keys(asked).length >= 6, `too few to merge: ${JSON.stringify(asked)}`);
    await b.click('[data-dup="merge"]');
    await until(b, `!!__allmylifeUndo.lib.item('ducapesml1').deleted_at`, 'a merge during a check');
    await checked(b);
    nothingLeft(was, await snap(b), asked, 'a merge during a check');
    await b.ev('__allmylifeUndo.undo()');
    await until(b, `!__allmylifeUndo.lib.item('ducapesml1').deleted_at`, 'Undo');

    // 8. A library made by an older version: it opens, nothing is lost, and Keep both works in it.
    await b.ev('__allmylifeUndo.save()');
    await b.stopServer();
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(path.join(dir, 'library.db'));
    db.exec('ALTER TABLE items DROP COLUMN apart');
    db.close();
    await b.startServer();
    await b.reload();
    await openView(b);
    same((await snap(b)).items, was.items, 'the photos of an older library');
    await row(b, 'dutrambig1 dutramsml1', 'keepone');
    await until(b, `!__allmylifeDupes.groups().some((g) => g.ids.includes('dutramsml1'))`, 'Keep both in an older library');
    await b.ev('__allmylifeUndo.save()');
    expect(Object.values(D.readDb(dir).items).some((x) => x.apart), 'it isn’t on the disk');
    eq(b.errors.filter((e) => !/Failed to load resource|404/.test(e)), [], 'errors in the page');
  }, { allowErrors: true }); // (files that aren't there)
}

/*
 * What the look at the speed of 29 December 2026 found: a Redo that relied on a less strict look at the files, a video of a
 * check that was given up, one whose file couldn't be asked for its tag, a minimized window, and the counter.
 * The worker is the real one; its questions about a file (HEAD) can be made slow, or fail, for one video.
 */
async function faults({ withDemo }) {
  await withDemo('dupfaults', async (b, dir) => {
    const h = hands(b);
    const pics = path.join(dir, 'photos');
    const over = (what, ms = 60000) => until(b, `!__allmylifeDupes.state().merging`, what, ms);
    const gone = (id) => b.ev(`!!__allmylifeUndo.lib.item('${id}').deleted_at`);
    await b.cdp('Page.setBypassCSP', { enabled: true }); // (for the worker below)
    await b.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
      const W = window.Worker;
      window.dupTest = new BroadcastChannel('duptest');
      window.heads = [];
      window.dupTest.onmessage = (e) => window.heads.push(e.data);
      const src = 'const real = self.fetch; const imp = self.importScripts; let mode = {}; const c = new BroadcastChannel("duptest");'
        + 'c.onmessage = (e) => { if (e.data.mode) mode = e.data.mode; };'
        + 'self.fetch = async (u, o = {}) => { if (o.method === "HEAD" && mode.of && String(u).includes(mode.of)) { c.postMessage(String(u)); if (mode.slow) await new Promise((r) => setTimeout(r, mode.slow)); if (mode.fail) throw new TypeError("no answer"); } return real(u, o); };'
        + 'self.importScripts = (...a) => imp(...a.map((x) => new URL(x, "' + location.origin + '/").href));'
        + 'self.importScripts("dupes-worker.js");';
      window.Worker = class { constructor(u, o) { return /dupes-worker/.test(u) ? new W(URL.createObjectURL(new Blob([src], { type: 'text/javascript' }))) : new W(u, o); } };
    })()` });
    await b.reload();
    await h.ready();
    const mode = (m) => b.ev(`(heads.length = 0, dupTest.postMessage({ mode: ${JSON.stringify(m)} }), 1)`);
    const check = async () => { await b.ev('(__allmylifeDupes.check(), 1)'); await sleep(200); await checked(b, 90000); };
    const adds = async (what) => { const s = await dup(b); eq(s.done + s.unread, s.total, `${what}: checked and unread, of all`); return s; };

    // 1. Agreed to as clear, taken back, and then one of them became a little different: the look ahead is a lenient one, the Redo isn't.
    await stock(b, [R('dunorthbg1', 'northernlights', 2016, { ar: 3 / 2 }), R('dunorthsm1', 'northernlights', 480, { ar: 3 / 2 })]);
    await openView(b);
    const NORTH = 'dunorthbg1 dunorthsm1';
    eq((await groups(b)).map((g) => [g.key, g.clear]), [[NORTH, true]], 'a clear match');
    await row(b, NORTH, 'open');
    await b.click('[data-dup="mergeone"]');
    await until(b, `!!__allmylifeUndo.lib.item('dunorthsm1').deleted_at`, 'the merge', 30000);
    await over('the merge');
    await b.ev('__allmylifeUndo.undo()');
    await until(b, `!__allmylifeUndo.lib.item('dunorthsm1').deleted_at`, 'Undo');
    const other = await b.ev(`(async () => {
      const im = await createImageBitmap(await (await fetch('example/northernlights.webp')).blob());
      const c = new OffscreenCanvas(480, 320);
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.filter = 'saturate(1.12) brightness(1.06)';
      const cut = [Math.min(im.width, im.height * 1.5), Math.min(im.height, im.width / 1.5)];
      g.drawImage(im, (im.width - cut[0]) / 2, (im.height - cut[1]) / 2, cut[0], cut[1], 0, 0, 480, 320);
      return [...new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.95 })).arrayBuffer())];
    })()`);
    for (const n of ['dunorthsm1.jpg', 'dunorthsm1.thumb.jpg']) fs.writeFileSync(path.join(pics, n), Buffer.from(other));
    await b.ev('__allmylifeUndo.save()');
    await b.reload(); // (what was opened before is asked again)
    await openView(b);
    eq((await groups(b)).map((g) => [g.key, g.clear]), [[NORTH, false]], 'the match, now one to look at first');
    await until(b, '__allmylifeDupes.ready() >= 1', 'opened ahead', 30000);
    await b.ev('(__allmylifeUndo.redo(), 1)');
    await until(b, `/can’t be redone just now/.test(document.querySelector('#toast').textContent) || !!__allmylifeUndo.lib.item('dunorthsm1').deleted_at`, 'the Redo', 60000);
    eq(await gone('dunorthsm1'), false, 'a Redo of a clear match, with files that aren’t one any more: done all the same');
    // (Said to be one to look at first, it can still be done, and done again.)
    await over('the Redo');
    await openView(b);
    if (!(await dup(b)).at) await row(b, NORTH, 'open');
    await b.click('[data-dup="mergeone"]');
    await until(b, `!!__allmylifeUndo.lib.item('dunorthsm1').deleted_at`, 'the merge that was agreed to as it is', 30000);
    await over('that merge');
    await b.ev('__allmylifeUndo.undo()');
    await until(b, `!__allmylifeUndo.lib.item('dunorthsm1').deleted_at`, 'Undo of it');
    await sleep(400); // (the Undo is still being saved)
    await b.ev(`(document.querySelector('#toast').textContent = '', 1)`);
    await b.ev('(__allmylifeUndo.redo(), 1)');
    await until(b, `!!__allmylifeUndo.lib.item('dunorthsm1').deleted_at`, 'its Redo', 60000);

    // 2. A check that is given up while it asks for a video's file: nobody opens that video for it any more.
    await b.ev(`(() => {
      window.realStills = LLDupeFilms.stills;
      window.firsts = [];
      LLDupeFilms.stills = (url, at, over) => (at || firsts.push(url), realStills(url, at, over));
    })()`);
    await stockFilms(b, dir, [['vicapebig1', 'cape'], ['vicapesml1', 'cape-small']]);
    await checked(b, 90000);
    await until(b, `__allmylifeDupes.groups().some((g) => g.key === 'vicapebig1 vicapesml1')`, 'the two videos', 60000);
    await mode({ of: 'vitram', slow: 2500 });
    await stockFilms(b, dir, [['vitrambig1', 'tram']]);
    await b.ev('(firsts.length = 0, 1)');
    await until(b, `heads.some((u) => u.includes('vitrambig1'))`, 'the question about the file', 30000);
    await b.ev('(__allmylifeDupes.check(), 1)');
    await until(b, `__allmylifeDupes.state().state === 'done'`, 'the next check', 60000);
    eq(await b.ev(`firsts.filter((u) => u.includes('vitrambig1')).length`), 1, 'times the video was opened, for a check given up and the next one');
    await adds('after a check that was given up');

    // 3. A video whose file gives no tag: a change to it would never be seen, so it isn't taken as looked at.
    await mode({ of: 'vitramsml1', fail: true });
    await stockFilms(b, dir, [['vitramsml1', 'tram-small']]);
    await sleep(3500);
    await checked(b, 90000);
    const tags = () => b.ev(`(async () => {
      const name = (await indexedDB.databases()).map((d) => d.name).find((n) => /^allmylife-lookalikes-/.test(n));
      const db = await new Promise((yes) => { const r = indexedDB.open(name); r.onsuccess = () => yes(r.result); });
      const all = await new Promise((yes) => { const r = db.transaction('films').objectStore('films').getAll(); r.onsuccess = () => yes(r.result); });
      db.close();
      return all.map((f) => [f.id, !!f.tag]).sort();
    })()`);
    eq([await tags(), (await dup(b)).unread], [[['vicapebig1', true], ['vicapesml1', true], ['vitrambig1', true]], 1], 'videos taken as looked at, with a tag, and unread');
    await adds('with one that gave no tag');
    await mode({});
    await check();
    expect((await tags()).length === 4 && (await tags()).every(([, t]) => t), `its tag, the next time: ${JSON.stringify(await tags())}`);
    await until(b, `__allmylifeDupes.groups().some((g) => g.key === 'vitrambig1 vitramsml1')`, 'its match', 5000);

    // 4. A minimized window that gives no pictures for two minutes: what was found stays, and it goes on when it is back.
    const of = (id) => b.ev(`__allmylifeDupes.pairs().filter((p) => p.a === '${id}' || p.b === '${id}').length`);
    eq(await of('vicapebig1'), 1, 'matches of the large one before');
    await b.ev(`(() => {
      const now = Date.now.bind(Date);
      let late = 0;
      Date.now = () => now() + late;
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      window.stuck = 0;
      LLDupeFilms.stills = async (url, at, over) => {
        if (!/vicapebig1/.test(url) || !document.hidden || !over) return realStills(url, at, over);
        stuck++;
        late += 130000;
        while (!over()) await new Promise((r) => setTimeout(r, 50));
        return null;
      };
    })()`);
    await stockFilms(b, dir, [['vicapetwo1', 'cape-small']]);
    await until(b, 'stuck > 0', 'the check asked for the large one', 60000);
    await checked(b, 90000);
    eq(await of('vicapebig1'), 1, 'matches of the large one after two minutes in a minimized window');
    eq((await adds('in a minimized window')).unread, 1, 'only the new one is looked at again');
    await b.ev(`(delete document.hidden, document.dispatchEvent(new Event('visibilitychange')), 1)`);
    await until(b, `__allmylifeDupes.groups().some((g) => g.ids.length === 3 && g.ids.includes('vicapetwo1'))`, 'the new one’s matches, once the window is back', 60000);
    await checked(b);
    eq((await adds('once the window is back')).unread, 0, 'unread, once the window is back');

    // 5. One that was looked at before and can't be opened any more: the counter goes back by one.
    await b.ev(`(() => { LLDupeFilms.stills = async (url, at, over) => (/vicapebig1/.test(url) ? null : realStills(url, at, over)); })()`);
    await stockFilms(b, dir, [['vicapethr1', 'cape-small']]);
    await until(b, `__allmylifeDupes.pairs().some((p) => [p.a, p.b].includes('vicapethr1'))`, 'the match of the newest one', 60000);
    await checked(b);
    eq((await adds('with one that can’t be opened any more')).unread, 1, 'unread');
    eq((await dup(b)).videos, [5, 6], 'videos checked, and of how many');
    await b.ev('(LLDupeFilms.stills = realStills, 1)');
    await check();
    await adds('once it opens again');

    // 6. A clear match whose files are still the ones the search compared isn't opened again before a merge. Every other one is.
    // (hold: nothing is opened ahead meanwhile.)
    const opens = (...ids) => b.ev(`(async () => { __allmylifeDupes.hold(true); for (let n = -1; n !== LLDupeFilms.opened(); ) { n = LLDupeFilms.opened(); await new Promise((r) => setTimeout(r, 1500)); LLDupeFilms.rest(); } const was = LLDupeFilms.opened(); const ok = await __allmylifeDupes.wholeOf(${ids.map((x) => `'${x}'`).join(', ')}); const n = LLDupeFilms.opened() - was; __allmylifeDupes.hold(false); return [ok, n]; })()`);
    const again = async (what, want, ...ids) => { const [ok, n] = await opens(...ids); eq([ok, n > 0], [want, true], `${what}: does it fit, and was it opened`); };
    eq(await opens('vicapebig1', 'vicapesml1', 'vicapetwo1'), [true, 0], 'clear and unchanged: does it fit, and videos opened');
    await stockFilms(b, dir, [['vitrammut1', 'tram-mute']]);
    await until(b, `__allmylifeDupes.pairs().some((p) => [p.a, p.b].includes('vitrammut1'))`, 'the match without sound', 60000);
    await checked(b, 90000);
    await again('one to look at first', true, 'vitrambig1', 'vitrammut1');
    // (As large as before, but written again: broken in the middle, and then whole again.)
    const small = path.join(pics, 'vicapesml1.mp4');
    const bytes = fs.readFileSync(small);
    fs.writeFileSync(small, Buffer.concat([bytes.subarray(0, bytes.length >> 1), Buffer.alloc(bytes.length - (bytes.length >> 1))]));
    await again('one that was damaged since', false, 'vicapebig1', 'vicapesml1');
    await again('the damaged one as the one that stays', false, 'vicapesml1', 'vicapebig1');
    fs.writeFileSync(small, bytes);
    await again('one that was written again', true, 'vicapebig1', 'vicapesml1');
    fs.renameSync(small, small + '.away');
    eq((await opens('vicapebig1', 'vicapesml1'))[0], false, 'one that isn’t there');
    fs.renameSync(small + '.away', small);
    // The match was taken back; and its file grew.
    await b.ev(`(window.taken = __allmylifeDupes.pairs().find((p) => [p.a, p.b].sort().join(' ') === 'vicapebig1 vicapetwo1'), __allmylifeDupes.takeBack(taken), 1)`);
    await again('one whose match was taken back', true, 'vicapebig1', 'vicapetwo1');
    await b.ev('(__allmylifeDupes.takeBack(taken, true), 1)');
    eq(await opens('vicapebig1', 'vicapetwo1'), [true, 0], 'its match is back');
    fs.appendFileSync(path.join(pics, 'vicapetwo1.mp4'), 'x');
    eq((await opens('vicapebig1', 'vicapetwo1'))[0], false, 'one that is larger than the library knows');
  });
}

// ---------- the list and the comparison ----------
async function viewing({ withDemo, shots }) {
  await withDemo('dupview', async (b, dir) => {
    const h = hands(b);
    // No photos at all, then photos without duplicates.
    await h.ready();
    await stock(b, [R('dualonepic', 'sundays', 900), R('dukitebig1', 'kites', 1600)]);
    await openView(b);
    expect(/No duplicates[^]*all 2 photos/.test(await h.text('[data-dup-state]')), `with none it says “${await h.text('[data-dup-state]')}”`);
    await shot(b, shots, 'dup-none');
    // One that can't be opened isn't said to have no duplicates.
    await b.ev('__allmylifeUndo.save()');
    await stock(b, [R('dubookbig1', 'bookfair', 700)]);
    await b.ev('__allmylifeUndo.save()');
    const away = path.join(dir, 'photos', 'dubookbig1.thumb.jpg');
    fs.renameSync(away, `${away}.away`);
    await b.reload();
    await openView(b);
    expect(/No duplicates among those that opened[^]*2 of 3 photos/.test(await h.text('[data-dup-state]')), `with one unread it says “${await h.text('[data-dup-state]')}”`);
    await shot(b, shots, 'dup-unread');
    fs.renameSync(`${away}.away`, away);
    await stock(b);
    await places(b);
    await until(b, `__allmylifeDupes.groups().length === 5 && __allmylifeDupes.state().state === 'done'`, 'the new ones, found by themselves with the view open', 20000);
    await shot(b, shots, 'dup-list');
    await until(b, `!/Looking for duplicates/.test(document.querySelector('[data-pw-dup]').textContent)`, 'the end of the check on the screen');
    const text = await h.text('[data-pw-dup]');
    expect(/Clear matches4/.test(text) && /Have a look first1/.test(text) && /The colours are a little different/.test(text) && /Facebook post, 9 Mar 2024· small version/.test(text) && /Album: Lisbon/.test(text) && !/undefined|null|NaN/.test(text), `the list says: ${text.slice(0, 900)}`);
    // The ticks: one off, all, none; the bar follows, and with nothing ticked it gives way.
    // Select all takes the clear matches only; the others are ticked one by one, by hand.
    const n = () => h.text('.pd2-n');
    const ofRow = (key) => b.ev(`__allmylifeDupes.groups().filter((g) => g.ticked).map((g) => g.key).includes(${JSON.stringify(key)})`);
    const unsure = await b.ev(`__allmylifeDupes.groups().filter((g) => !g.clear).map((g) => g.key)`);
    eq(unsure.length, 1, 'to look at first');
    expect(/Have a look first1Tick these one by one, after you have compared them\./.test(text), 'nothing says how to tick the uncertain ones');
    eq(await n(), '4 of 5 groups selected', 'ticked at first');
    expect(!(await b.ev(`!!document.querySelector('.pw-strip [data-dup="all"]')`)), 'Select all shows while every clear one is ticked');
    await b.click('.pd2-row [data-dup="tick"]');
    eq(await n(), '3 of 5 groups selected', 'one unticked');
    eq(await h.text('[data-dup="all"]'), 'Select all clear matches', 'the button');
    await b.click('[data-dup="all"]');
    eq([await n(), await ofRow(unsure[0])], ['4 of 5 groups selected', false], 'Select all clear matches');
    // One of them ticked by hand stays so.
    await row(b, unsure[0], 'tick');
    eq(await n(), '5 of 5 groups selected', 'the uncertain one, ticked by hand');
    await b.click('.pd2-row [data-dup="tick"]');
    await b.key('a', { ctrl: true });
    eq([await n(), await ofRow(unsure[0])], ['5 of 5 groups selected', true], 'Ctrl+A with an uncertain one ticked by hand');
    await b.key('a', { ctrl: true });
    eq(await n(), '5 of 5 groups selected', 'Ctrl+A again unticks nothing');
    await b.click('[data-dup="none"]');
    expect(await b.ev(`!document.querySelector('.pd2-bar') && !!document.querySelector('.pw-strip [data-dup="all"]') && !document.querySelector('.pd2-row [aria-checked="true"]')`), 'Clear leaves the bar or a tick');
    await shot(b, shots, 'dup-cleared');
    await b.key('a', { ctrl: true });
    eq([await n(), await ofRow(unsure[0])], ['4 of 5 groups selected', false], 'Ctrl+A');
    // The search: only matching ones, and only they are merged.
    await b.ev(`(() => { const f = document.querySelector('[data-pw-q]'); f.value = 'alfama'; f.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await until(b, `document.querySelectorAll('.pd2-row').length === 1`, 'the search');
    eq(await n(), '1 of 1 group selected', 'selected while searching');
    await b.ev(`(() => { const f = document.querySelector('[data-pw-q]'); f.value = 'zzzz'; f.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await until(b, `/No duplicates match “zzzz”/.test(document.querySelector('[data-dup-state]').textContent)`, 'nothing found');
    await b.click('[data-dup-state] [data-pw-clear-q]');
    await until(b, `document.querySelectorAll('.pd2-row').length >= 5`, 'the search cleared');

    // The keys: down the rows, Enter opens, the arrows move the slider, Esc goes back to the same row.
    await b.ev(`(document.querySelector('.pd2-row [data-dup="open"]').focus(), 1)`);
    await b.key('ArrowDown');
    await b.key('ArrowDown');
    const on = () => b.ev(`(document.activeElement.closest('[data-dup-row]') || { dataset: {} }).dataset.dupRow || document.activeElement.className`);
    eq(await on(), 'ducapebig1 ducapemid1 ducapesml1', 'two rows down');
    await enter(b);
    let s = await dup(b);
    eq([s.at, s.left, await on()], ['ducapebig1 ducapemid1 ducapesml1', 'ducapesml1', 'pd2-grip'], 'Enter opens the comparison with the smallest, the slider in hand');
    await b.key('ArrowRight');
    await b.key('ArrowRight');
    expect(Math.abs((await dup(b)).cut - 0.54) < 0.001, `the slider is at ${(await dup(b)).cut}`);
    await b.key('Home');
    eq((await dup(b)).cut, 0, 'Home');
    await b.key('End');
    await shot(b, shots, 'dup-compare-end');
    // The slider by mouse; the zoom by wheel around the pointer, both halves the same; drag moves it.
    const box = await b.ev(`(() => { const r = document.querySelector('.pd2-stage').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
    const grip = await b.ev(`(() => { const r = document.querySelector('.pd2-grip').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    await b.drag(grip, { x: box.x + box.w / 2, y: grip.y });
    expect(Math.abs((await dup(b)).cut - 0.5) < 0.02, `dragged to the middle, it is at ${(await dup(b)).cut}`);
    await shot(b, shots, 'dup-compare');
    await b.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: box.x + box.w * 0.4, y: box.y + box.h * 0.4, deltaX: 0, deltaY: -600 });
    await sleep(200);
    const halves = () => b.ev(`[...document.querySelectorAll('.pd2-half > span')].map((n) => { const r = n.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join(); })`);
    s = await dup(b);
    expect(s.zoom > 2, `the wheel zoomed to ${s.zoom}`);
    let hv = await halves();
    eq(hv[0], hv[1], 'both halves, zoomed');
    await b.drag({ x: box.x + box.w * 0.3, y: box.y + box.h * 0.3 }, { x: box.x + box.w * 0.3 - 60, y: box.y + box.h * 0.3 + 40 });
    const s2 = await dup(b);
    expect(Math.round(s2.x - s.x) === -60 && Math.round(s2.y - s.y) === 40, `dragged by ${s2.x - s.x}, ${s2.y - s.y}`);
    hv = await halves();
    eq(hv[0], hv[1], 'both halves, moved');
    await shot(b, shots, 'dup-compare-zoom');
    await b.ev(`(document.querySelector('.pd2-stage').focus(), 1)`);
    await b.key('ArrowRight');
    expect(Math.round((await dup(b)).x - s2.x) === -60 && (await dup(b)).cut === s2.cut, 'the arrow keys don’t move the enlarged photo');
    await b.click('[data-dup="fit"]');
    eq((await dup(b)).zoom, 1, 'Fit');
    // The details stand as the pictures do: the compared one on the left, the one that is used on the right.
    const cols = () => b.ev(`[...document.querySelectorAll('.pd2-col')].map((x) => [x.dataset.ver, Math.round(x.getBoundingClientRect().x)]).sort((x, y) => x[1] - y[1]).map((x) => x[0])`);
    eq(await cols(), ['ducapesml1', 'ducapemid1', 'ducapebig1'], 'the details, from left to right');
    // Another one on the left; another one chosen, and back.
    await b.click('[data-ver="ducapemid1"] [data-dup="see"]');
    eq([(await dup(b)).left, await cols()], ['ducapemid1', ['ducapesml1', 'ducapemid1', 'ducapebig1']], 'the version on the left');
    await b.click('[data-ver="ducapemid1"] [data-dup="use"]');
    s = await dup(b);
    eq(await cols(), ['ducapesml1', 'ducapebig1', 'ducapemid1'], 'the details once another one is chosen');
    eq([s.choice, s.left, await h.text('[data-dup="mergeone"]'), await h.text('[data-ver="ducapebig1"] .pd2-is'), await h.text('[data-ver="ducapemid1"] .pd2-is')], ['ducapemid1', 'ducapebig1', 'Use my choice everywhere', 'BestComparing', 'Your choice'], 'Use this one instead');
    await shot(b, shots, 'dup-compare-picked');
    await b.click('[data-ver="ducapebig1"] [data-dup="use"]');
    s = await dup(b);
    eq([s.choice, await h.text('[data-dup="mergeone"]')], [null, 'Use the best one everywhere'], 'back to the best one');
    // Keep this one too on all of them: nothing to do any more.
    await b.click('[data-ver="ducapemid1"] [data-dup="stay"]');
    await b.click('[data-ver="ducapesml1"] [data-dup="stay"]');
    expect(await b.ev(`document.querySelector('[data-dup="mergeone"]').disabled && document.querySelector('.pd2-end').textContent.includes('Every version stays')`), 'everything stays, and the button still works');
    // Next, before, and Esc back to the row it came from.
    await b.click('[data-dup="next"]');
    eq((await dup(b)).at, 'dutrambig1 dutramsml1', 'next');
    await shot(b, shots, 'dup-compare-tall');
    await b.click('[data-dup="next"]');
    expect(await b.ev(`document.querySelector('[data-dup="next"]').disabled`), 'there is a next after the last');
    await b.click('[data-dup="prev"]');
    await b.key('Escape');
    eq([(await dup(b)).at, await on(), (await h.st()).open], [null, 'dutrambig1 dutramsml1', true], 'Esc');
    // Small windows: nothing is cut off, or over something else.
    for (const [w, hh] of [[1000, 640], [760, 700], [480, 720]]) {
      await b.setSize(w, hh);
      await sleep(300);
      expect(await b.ev(`document.querySelector('.pd2-list').scrollWidth <= document.querySelector('.pd2-list').clientWidth + 1`), `the list is wider than a window of ${w}`);
      const over = await b.ev(`(() => { const bad = []; for (const r of document.querySelectorAll('.pd2-row')) { const k = [...r.children].map((c) => c.getBoundingClientRect()).filter((c) => c.width); const rr = r.getBoundingClientRect(); k.forEach((x, i) => { if (x.bottom > rr.bottom + 1 || x.right > rr.right + 1) bad.push('out ' + i); k.forEach((y, j) => { if (j > i && x.left < y.right - 1 && y.left < x.right - 1 && x.top < y.bottom - 1 && y.top < x.bottom - 1) bad.push(i + ' over ' + j); }); }); } return bad.slice(0, 4); })()`);
      expect(await b.ev(`(() => { const r = document.querySelector('.pw-strip'); return r.scrollWidth <= r.clientWidth + 1; })()`), `the bar is wider than a window of ${w}`);
      eq(over, [], `the parts of a row in a window of ${w} × ${hh}`);
      await shot(b, shots, `dup-list-${w}`);
      // With one unticked, the button for the clear ones is there too.
      await b.ev(`(document.querySelector('.pd2-list').scrollTop = 0, 1)`);
      await b.click('.pd2-row [data-dup="tick"]');
      expect(await b.ev(`(() => { const r = document.querySelector('.pw-strip'); return r.scrollWidth <= r.clientWidth + 1 && [...r.children].every((x) => x.getBoundingClientRect().right <= innerWidth); })()`), `the bar with Select all clear matches is wider than a window of ${w}`);
      await shot(b, shots, `dup-one-off-${w}`);
      await b.click('.pd2-row [data-dup="tick"]');
      await b.ev(`(document.querySelector('.pd2-list').scrollTop = 0, 1)`);
      await row(b, 'ducapebig1 ducapemid1 ducapesml1', 'open');
      await sleep(250);
      const fit = await b.ev(`(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); const st = r('.pd2-stage'); const e = r('[data-dup="mergeone"]'); return [st.height > 120, e.right <= innerWidth && e.bottom <= innerHeight, r('.pd2-cols').bottom <= r('.pd2-end').top + 1]; })()`);
      eq(fit, [true, true, true], `the comparison in a window of ${w} × ${hh}: the photo has room, the button is in sight, the columns end above it`);
      // The one that is used is in sight on the right (or below), wherever the others are scrolled to.
      const kept = () => b.ev(`(() => { const c = document.querySelector('.pd2-cols'); const q = c.getBoundingClientRect(); const k = document.querySelector('.pd2-col.keeps').getBoundingClientRect(); const over = document.querySelector('.pd2-col.on').getBoundingClientRect().x < k.x; return [k.left >= q.left && k.right <= q.right + 1, over]; })()`);
      eq(await kept(), [true, true], `the version that is used, in a window of ${w}`);
      await b.ev(`(document.querySelector('.pd2-cols').scrollLeft = 0, 1)`);
      eq((await kept())[0], true, `the version that is used, the others scrolled to the start, in a window of ${w}`);
      await b.ev(`(document.querySelector('.pd2-cols').scrollLeft = 9999, 1)`);
      eq((await kept())[0], true, `the version that is used, the others scrolled to the end, in a window of ${w}`);
      await shot(b, shots, `dup-compare-${w}`);
      await b.key('Escape');
    }
    // Far down the list, and back from the comparison: the same place, the same button.
    await b.setSize(1000, 520);
    await sleep(250);
    await row(b, 'dunorthbg1 dunorthsm1', 'open');
    await b.key('Escape');
    eq([await b.ev(`document.querySelector('.pd2-list').scrollTop > 100`), await on()], [true, 'dunorthbg1 dunorthsm1'], 'where the list is after the comparison');
    // Searched for something else while comparing: the list, with what was found.
    await row(b, 'dunorthbg1 dunorthsm1', 'open');
    await b.ev(`(() => { const f = document.querySelector('[data-pw-q]'); f.value = 'alfama'; f.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await until(b, `!__allmylifeDupes.state().at && document.querySelectorAll('.pd2-row').length === 1`, 'a search while comparing');
    await b.ev(`(() => { const f = document.querySelector('[data-pw-q]'); f.value = ''; f.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await b.setSize(1400, 900);
    await until(b, `document.querySelectorAll('.pd2-row').length >= 5`, 'the whole list');
    // Merged from the comparison: on to the next one, and back in the list after the last.
    await row(b, 'dutrambig1 dutramsml1', 'open');
    await b.click('[data-dup="mergeone"]');
    await until(b, `__allmylifeDupes.state().at === 'dunorthbg1 dunorthsm1'`, 'the next one after a merge');
    await sleep(300); // (a click right after the last one counts as a double click)
    await b.click('[data-dup="keepone"]');
    await until(b, `__allmylifeDupes.state().at === 'ducapebig1 ducapemid1 ducapesml1'`, 'the one before, after the last');
    // Undo with Ctrl+Z while comparing.
    await b.key('z', { ctrl: true });
    await until(b, `__allmylifeDupes.groups().length === 4 && !__allmylifeDupes.state().merging`, 'Ctrl+Z');
    // Other views are as before, and the grid is back.
    await h.view('all');
    expect(await b.ev(`document.querySelector('[data-pw-dup]').hidden && document.querySelectorAll('#photosWin [data-pho]').length > 5 && getComputedStyle(document.querySelector('[data-pw-list]')).display !== 'none'`), 'the grid isn’t back');
  });
  // What it says while it checks, when it stops, and with hard content: long names, six versions, a turned copy.
  await withDemo('dupstates', async (b) => {
    const h = hands(b);
    await h.ready();
    const list = [
      R('dulongbig1', 'grandmaparty', 2016, { ar: 3 / 2 }), R('dulongsml1', 'grandmaparty', 480, { ar: 3 / 2, source: 'facebook', time: '2024-01-01T10:00:00' }),
      ...[1920, 1600, 1080, 720, 480, 320].map((w, i) => R(`dusixone${i}0`, 'marrakeshlane', w, { ar: 3 / 4 })),
      R('duturnbig1', 'dayofthedead', 1800, { ar: 3 / 2 }), R('duturnsml1', 'dayofthedead', 480, { ar: 3 / 2, turn: 1 }),
    ];
    await stock(b, list);
    await b.ev(`__allmylifeUndo.change((d) => { const ev = (id) => d.events.find((e) => e.id === id); Object.assign(ev('e46'), { title: 'The long weekend when Grandma Folake turned eighty and everybody she ever taught at the school in Ibadan came to sing for her', items: ['dulongsml1'], coverItem: 'dulongsml1' }); }, 'Long')`);
    await b.ev(`__allmylifeUndo.lib.change('Album', [['albumrec', 'albLong', { name: 'Everything from the big family reunion that Uncle Femi asked me to keep for him', parent: null, kind: 'you', import: null, deleted: null }], ['album', 'dulongbig1', 'albLong', true]])`);
    // A worker that says what this check wants.
    await b.ev(`(() => { const W = window.Worker; window.__w = null; window.Worker = class { constructor(...a) { window.__w = this; window.__real = () => { window.Worker = W; }; } postMessage(m) { if (m.cmd !== 'check') return; this.turn = m.turn; this.asked = m; } terminate() {} say(m) { this.onmessage({ data: { turn: this.turn, ...m } }); } }; })()`);
    await openView(b, false);
    const says = (re, what) => until(b, `${re}.test(document.querySelector('[data-dup-state]').textContent)`, what, 3000);
    await says('/Looking for duplicates[^]*Getting started/', 'getting started');
    await b.ev(`(__w.say({ ready: true, pairs: [], seen: [], photos: [0, 2517], videos: [0, 0] }), __w.say({ photos: [1240, 2517], videos: [0, 0], pairs: [], seen: [] }), 1)`);
    await says('/1,240 of 2,517 photos checked/', 'the progress');
    await shot(b, shots, 'dup-checking');
    const pair = (a, c, turn = 0, worst = 2) => ({ a, b: c, fine: 0.97, worst, colour: 1, turn });
    const six = list.filter((x) => x.id.startsWith('dusix')).map((x) => x.id);
    const pairs = [pair('dulongbig1', 'dulongsml1'), ...six.flatMap((a, i) => six.slice(i + 1).map((c) => pair(a, c))), pair('duturnsml1', 'duturnbig1', 1)];
    await b.ev(`(__w.say({ photos: [1800, 2517], videos: [0, 0], pairs: ${JSON.stringify(pairs)}, seen: ${JSON.stringify(list.map((x) => x.id))} }), 1)`);
    await until(b, `document.querySelectorAll('.pd2-row').length === 3`, 'what is found shows while it checks');
    await says('/1,800 of 2,517 photos checked/', 'the progress above the list');
    await shot(b, shots, 'dup-checking-list');
    // A turned copy stands upright in the comparison, and both halves lie on each other.
    await row(b, 'duturnbig1 duturnsml1', 'open');
    await sleep(300);
    const turned = await b.ev(`(() => { const r = (s) => { const x = document.querySelector(s).getBoundingClientRect(); return [x.x, x.y, x.width, x.height].map(Math.round); }; return [r('.pd2-half.l > span'), r('.pd2-half.r > span'), document.querySelector('.pd2-half.l > span').dataset.turn]; })()`);
    eq(turned[0], turned[1], 'a turned copy over the best one');
    const alike = await b.ev(`(async () => { const px = async (s) => { const el = document.querySelector(s + ' .full'); await el.decode(); const t = Number(el.parentElement.dataset.turn); const c = new OffscreenCanvas(24, 16); const g = c.getContext('2d'); g.translate(12, 8); g.rotate((t * Math.PI) / 2); t % 2 ? g.drawImage(el, -8, -12, 16, 24) : g.drawImage(el, -12, -8, 24, 16); return g.getImageData(0, 0, 24, 16).data; }; const [a, c] = [await px('.pd2-half.l'), await px('.pd2-half.r')]; let d = 0; for (let i = 0; i < a.length; i++) d += Math.abs(a[i] - c[i]); return d / a.length; })()`);
    expect(alike < 6, `the turned copy is shown the wrong way round (they differ by ${alike.toFixed(1)})`);
    await shot(b, shots, 'dup-compare-turned');
    await b.key('Escape');
    await row(b, six.slice().sort().join(' '), 'open');
    await sleep(300);
    await shot(b, shots, 'dup-compare-six');
    await b.key('Escape');
    // "What can I do?" opens it too, and closing it leads back there.
    await b.ev(`__allmylifePhotos.close(), document.querySelector('#menu [data-act="whatcan"]').click(), 1`);
    await b.ev(`document.querySelector('#wcTab1').click(), 1`);
    await b.click('#whatWin [data-wc-go="dupes"]');
    await until(b, `__allmylifePhotos.state().view === 'dupes' && document.querySelectorAll('.pd2-row').length === 3 && document.querySelector('.pd2-list').contains(document.activeElement)`, 'Find duplicates from What can I do?');
    await b.key('Escape');
    await until(b, `LLWhatCan.isOpen() && LLWhatCan.state().at === 'photos'`, 'back to What can I do?');
    await b.ev(`document.querySelector('#whatWin [data-wc-go="dupes"]').click(), 1`);
    // Photos and videos are counted apart, each while it is looked at: a video takes much longer.
    const line = () => b.ev(`parseFloat(document.querySelector('[data-dup-state] .pd2-line i').style.width)`);
    await b.ev(`(__w.say({ photos: [1800, 2517], videos: [10, 1090] }), 1)`);
    await says('/1,800 of 2,517 photos checked, then 1,080 videos/', 'the photos, and what comes then');
    eq(Math.round(await line()), 72, 'the line, at the photos');
    await shot(b, shots, 'dup-checking-both');
    if (shots) await b.setSize(480, 900), await shot(b, shots, 'dup-checking-both-480'), await b.setSize(1400, 900);
    await b.ev(`(__w.say({ photos: [2517, 2517], videos: [10, 1090] }), __w.say({ films: true }), __w.say({ photos: [2517, 2517], videos: [327, 1090] }), 1)`);
    await says('/^Looking for duplicates327 of 1,090 videos checkedThe photos are done[.] Videos take longer/', 'the videos');
    eq(Math.round(await line()), 30, 'the line, at the videos');
    await shot(b, shots, 'dup-checking-videos');
    await b.ev(`(__w.say({ stopped: true, why: 'error' }), 1)`);
    await says('/The check stopped327 of 1,090 videos checked[.]/', 'stopped at the videos');
    await shot(b, shots, 'dup-stopped-videos');
    await b.click('[data-dup="again"]');
    await b.ev(`(__w.say({ ready: true, pairs: ${JSON.stringify(pairs)}, seen: [], photos: [0, 0], videos: [0, 1] }), 1)`);
    await says('/0 of 1 video checked/', 'one video');
    await b.ev(`(__w.say({ photos: [1800, 2517], videos: [0, 0] }), 1)`);
    // Stopped.
    await b.ev(`(__w.say({ stopped: true, why: 'away' }), 1)`);
    await says('/Your photos can’t be reached[^]*1,800 of 2,517 photos checked[^]*Try again/', 'stopped');
    await shot(b, shots, 'dup-stopped');
    await b.click('[data-dup="again"]');
    await says('/Looking for duplicates|Getting started/', 'Try again');
    await b.ev(`(__w.say({ stopped: true, why: 'error' }), 1)`);
    await says('/The check stopped[^]*Nothing in your library was changed/', 'an error');
  });
}

// ---------- many ----------
// ---------- videos ----------
const FILMS = path.join(__dirname, 'fixtures', 'films');
// [id, the video, its size, what is recorded about it]: put in the library as an import does, with a small picture.
async function stockFilms(b, dir, list) {
  fs.mkdirSync(path.join(dir, 'photos'), { recursive: true });
  for (const [id, file] of list) fs.copyFileSync(path.join(FILMS, `${file}.mp4`), path.join(dir, 'photos', `${id}.mp4`));
  await b.ev(`(async () => {
    const ops = [];
    for (const [id, bytes, more] of ${JSON.stringify(list.map(([id, file, more = {}]) => [id, fs.statSync(path.join(FILMS, `${file}.mp4`)).size, more]))}) {
      const v = document.createElement('video');
      await new Promise((yes, no) => { v.onloadedmetadata = yes; v.onerror = () => no(new Error(id + ' can’t be played')); v.src = 'photos/' + id + '.mp4'; });
      const { pics: [pic] } = await LLDupeFilms.stills(new URL('photos/' + id + '.mp4', location.href).href, [1]);
      const c = new OffscreenCanvas(pic.width, pic.height);
      c.getContext('2d').drawImage(pic, 0, 0);
      await fetch('api/photos/' + id + '.thumb.jpg', { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: await c.convertToBlob({ type: 'image/jpeg', quality: 0.85 }) });
      ops.push(['itemrec', id, { kind: 'video', origin: 'import', source: null, file: 'photos/' + id + '.mp4', thumb: null, poster: 'photos/' + id + '.thumb.jpg', w: v.videoWidth, h: v.videoHeight, bytes, secs: Math.round(v.duration * 10) / 10, time: null, taken: null, taken_from: null, caption: null, ikey: null, ...more }]);
      v.removeAttribute('src');
      v.load();
    }
    if (!(await __allmylifeUndo.lib.change('Made-up videos', ops))) throw new Error('the library took no videos');
    LLDupeFilms.rest();
  })()`);
}
async function filming({ withDemo, shots }) {
  await withDemo('dupfilms', async (b, dir) => {
    const h = hands(b);
    const pics = path.join(dir, 'photos');
    await h.ready();
    await stockFilms(b, dir, [
      ['vitrambig1', 'tram', { source: 'facebook', time: '2024-03-09T19:00:00', ikey: 'fb-vtram' }],
      ['vitramsml1', 'tram-small', { source: 'instagram', time: '2024-03-09T18:00:00', ikey: 'ig-vtram', caption: 'The 28, at last' }],
      ['vitramwrd1', 'tram-words'], ['vitramltr1', 'tram-later'],
      ['vicapebig1', 'cape'], ['vicapesml1', 'cape-small'],
    ]);
    await b.ev(`__allmylifeUndo.change((d) => {
      const put = (id, items) => Object.assign(d.events.find((e) => e.id === id), { items });
      put('e14', ['vitramsml1']);
      put('e45', ['vitrambig1', 'vicapesml1']);
    }, 'Places')`);
    await b.ev('__allmylifeUndo.save()');

    // 1. Only videos: the copies, not one with something written over it, nor another part of it.
    await openView(b);
    const ids = async () => (await groups(b)).map((g) => [g.ids, g.clear, g.why]).sort();
    eq(await ids(), [[['vicapebig1', 'vicapesml1'], true, ''], [['vitrambig1', 'vitramsml1'], true, '']], 'the videos that are the same');
    eq(await b.ev('__allmylifeDupes.pairs().length'), 2, 'pairs, whatever the list makes of them');
    const says = await h.text('[data-pw-dup]');
    expect(/keeps its video\./.test(says) && !/photo/.test(says), `with videos only it says “${says}”`);
    // Each is opened ahead of a merge as soon as it is found, also when the person is somewhere else in the app.
    const ahead = (n, what) => until(b, `__allmylifeDupes.ready() >= ${n}`, what, 20000);
    await b.ev('(LLPhotos.close(), 1)');
    // With photos too, after a restart: what was looked at isn't opened again.
    await stock(b, STOCK.filter((r) => /^du(tram|lemon)/.test(r.id)));
    await until(b, `__allmylifeDupes.groups().length === 4 && __allmylifeDupes.state().state === 'done'`, 'photos beside the videos', 20000);
    await ahead(4, 'all of them opened ahead, with Photos closed');
    await b.ev('__allmylifeUndo.save()');
    await b.reload();
    await openView(b);
    eq([(await groups(b)).length, await b.ev('LLDupeFilms.opened()')], [4, 0], 'after a restart: groups, and videos opened again');
    await ahead(4, 'after a restart: those opened ahead before');
    eq([await b.ev('__allmylifeDupes.saved()'), await b.ev('LLDupeFilms.opened()')], [4, 0], 'after a restart: written down, and videos opened again');
    // One written again while AllMyLife was closed: that one is looked at and compared anew, and the two are opened before a merge. The others aren't.
    await b.ev('__allmylifeUndo.save()');
    fs.utimesSync(path.join(pics, 'vitrambig1.mp4'), new Date(), new Date());
    await b.reload();
    await openView(b);
    // (In a window that is covered by another one, or minimized, it goes on.)
    await b.ev(`(Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }), 1)`);
    await ahead(4, 'after a restart, with one written again');
    await b.ev('(delete document.hidden, 1)');
    // (It and the videos it may be a copy of, never none; the two that nothing happened to stay shut.)
    expect((await b.ev('LLDupeFilms.opened()')) >= 2 && (await b.ev('LLDupeFilms.opened()')) <= 5, `${await b.ev('LLDupeFilms.opened()')} videos opened for the one that was written again`);
    await b.click('[data-dup="none"]');
    expect(/4 photos and videos have more than one version/.test(await h.text('.pw-strip')), `it says “${await h.text('.pw-strip')}”`);
    await shot(b, shots, 'dup-films-list');

    // 2. Comparing: both play together, one of them is heard, and nothing plays on afterwards.
    await row(b, 'vitrambig1 vitramsml1', 'open');
    const play = () => b.ev('__allmylifeDupes.play()');
    await until(b, `__allmylifeDupes.play().videos.length === 2 && __allmylifeDupes.play().videos.every((v) => v.ready >= 2 && v.t > 0.9 && v.paused)`, 'both videos, at the moment of their small pictures');
    await shot(b, shots, 'dup-films-compare');
    await b.click('[data-film="play"]');
    await until(b, `__allmylifeDupes.play().videos.every((v) => v.t > 1 && !v.paused)`, 'both playing');
    await sleep(600);
    const apart = (x) => Math.abs(x.videos[0].t + (x.ahead || 0) - x.videos[1].t); // (a copy may run a few frames ahead)
    let p = await play();
    expect(apart(p) < 0.15 && Math.abs(p.ahead || 0) < 0.3, `they are ${apart(p)} s apart: ${JSON.stringify(p)}`);
    eq(p.videos.map((v) => v.muted), [false, true], 'heard: the right one');
    await b.click('[data-film="l"]');
    eq((await play()).videos.map((v) => v.muted), [true, false], 'heard: the left one');
    await b.click('[data-film=""]');
    eq((await play()).videos.map((v) => v.muted), [true, true], 'no sound');
    await b.ev(`(document.querySelector('.pd2-grip').focus(), 1)`);
    await b.key(' ');
    await sleep(250);
    p = await play();
    expect(!p.on && p.videos.every((v) => v.paused) && apart(p) < 0.05, `the space bar: ${JSON.stringify(p)}`);
    await b.ev(`(() => { const r = document.querySelector('.pd2-film input'); r.value = 4; r.dispatchEvent(new Event('input')); })()`);
    await until(b, `__allmylifeDupes.play().videos.every((v) => Math.abs(v.t - 4) < 0.3)`, 'both at the moment that was chosen');
    // Played to its end, and again from the start.
    await b.click('[data-film="play"]');
    await until(b, `!__allmylifeDupes.play().on && __allmylifeDupes.play().at > 5.8`, 'the end', 8000);
    await b.click('[data-film="play"]');
    await until(b, `__allmylifeDupes.play().on && __allmylifeDupes.play().at < 2`, 'from the start again');
    await b.ev(`(window.vids = [...document.querySelectorAll('.pd2-half video')], 1)`);
    await b.click('[data-dup="back"]');
    const quietNow = `window.vids.every((v) => v.paused && !v.getAttribute('src') && v.networkState === 0)`;
    expect(await b.ev(quietNow), 'a video plays on after the comparison');
    // Another comparison: one click plays (not two of them, that undo each other).
    await row(b, 'vicapebig1 vicapesml1', 'open');
    await until(b, `__allmylifeDupes.play().videos.length === 2 && __allmylifeDupes.play().videos.every((v) => v.ready >= 3)`, 'the second comparison');
    await b.click('[data-film="play"]');
    await sleep(400);
    expect((await play()).on, 'one click on Play in the second comparison');
    // The other one chosen while they play: the players that were there stop.
    await b.ev(`(window.vids = [...document.querySelectorAll('.pd2-half video')], 1)`);
    await b.ev(`(() => { const r = document.querySelector('.pd2-film input'); r.value = 3; r.oninput({ target: r }); })()`);
    await until(b, `__allmylifeDupes.play().videos.every((v) => !v.paused && v.t > 3.05)`, 'playing on from the third second', 5000);
    const at1 = (await play()).at;
    await b.click('[data-ver="vicapesml1"] [data-dup="use"]');
    await until(b, `__allmylifeDupes.play().on && __allmylifeDupes.play().videos.length === 2 && __allmylifeDupes.play().videos.every((v) => !v.paused && v.t > ${at1} + 0.1)`, 'they play on from where they were', 2500); // (from the start it would take three seconds)
    expect(await b.ev(`window.vids.every((v) => !v.isConnected) && ${quietNow}`), 'a video that was replaced plays on');
    // One that can't be played: no buttons that would do nothing.
    await b.ev(`(document.querySelector('.pd2-half.l video').dispatchEvent(new Event('error')), 1)`);
    expect(await b.ev(`document.querySelector('.pd2-film').hidden && __allmylifeDupes.play().on === false`), 'Play is still offered for one video that can’t be played');
    await b.click('[data-dup="back"]');

    // 3. A best one that broke off half-way never takes the place of the good one.
    const best = path.join(pics, 'vitrambig1.mp4');
    const good = fs.readFileSync(best);
    fs.writeFileSync(best, good.subarray(0, Math.round(good.length * 0.5)));
    const before = await snap(b);
    await row(b, 'vitrambig1 vitramsml1', 'open');
    await b.click('[data-dup="mergeone"]');
    await until(b, `/Nothing was changed: one of the files can’t be opened/.test(document.body.textContent)`, 'a broken best one is refused', 60000);
    same(before, await snap(b), 'a refused merge changed something');
    await b.click('[data-dup="back"]');
    // Only its last bit missing: it still plays, nearly to the end.
    fs.writeFileSync(best, good.subarray(0, good.length - 400));
    eq(await b.ev(`__allmylifeDupes.wholeOf('vitrambig1', 'vitramsml1')`), false, 'a best one without its last bit');
    fs.rmSync(best);
    eq(await b.ev(`__allmylifeDupes.wholeOf('vitrambig1', 'vitramsml1')`), false, 'a best one that isn’t there');
    fs.writeFileSync(best, good);
    await row(b, 'vitrambig1 vitramsml1', 'open'); // (it couldn't be played while it was broken: it is tried again)
    await b.click('[data-dup="back"]');
    // One of those that would go isn't there: nobody can say whether it is the same video.
    fs.renameSync(path.join(pics, 'vicapesml1.mp4'), path.join(pics, 'away.mp4'));
    eq(await b.ev(`(LLDupeFilms.rest(), __allmylifeDupes.wholeOf('vitrambig1', 'vicapesml1', 'vitramsml1'))`), false, 'a sound one, and one of the others isn’t there');
    fs.renameSync(path.join(pics, 'away.mp4'), path.join(pics, 'vicapesml1.mp4'));
    eq(await b.ev(`__allmylifeDupes.wholeOf('vitrambig1', 'vicapesml1')`), false, 'one compared with another video');

    // Broken after it was opened, while others were still being opened.
    const bad = Buffer.from(good);
    bad.fill(0, Math.round(good.length * 0.4));
    await b.ev(`(__allmylifeDupes.whole(async () => (await new Promise((yes) => setTimeout(yes, 2300)), true)), document.querySelector('#toast').textContent = '', 1)`);
    await row(b, 'vitrambig1 vitramsml1', 'open');
    await b.click('[data-dup="mergeone"]');
    await until(b, `!!document.querySelector('.pd2-halt')`, 'what it waits for, and Stop', 2000);
    fs.writeFileSync(best, bad); // (as large as it was)
    await until(b, `/can’t be opened/.test(document.querySelector('#toast').textContent)`, 'a best one that broke meanwhile', 10000);
    same(before, await snap(b), 'a best one that broke meanwhile was used');
    fs.writeFileSync(best, good);
    if ((await dup(b)).at) await b.click('[data-dup="back"]');
    await row(b, 'vitrambig1 vitramsml1', 'open'); // (it is back in the list)
    await b.click('[data-dup="mergeone"]');
    expect((await dup(b)).at && !/vitram/.test((await dup(b)).at) && !(await groups(b)).some((g) => g.ids.includes('vitrambig1')), 'the button waited for the file');
    await until(b, `!!document.querySelector('.pd2-halt')`, 'Stop again', 2000);
    await b.click('.pd2-halt');
    await until(b, `/Stopped/.test(document.querySelector('#toast').textContent)`, 'stopped', 5000);
    same(before, await snap(b), 'after Stop');
    await b.ev('(__allmylifeDupes.whole(null), 1)');
    const rested = await b.ev('LLDupeFilms.opened()');
    await sleep(1500);
    eq(await b.ev('LLDupeFilms.opened()'), rested, 'videos opened after Stop');
    await b.click('[data-dup="back"]');

    // Opened ahead, while the person looks: then a merge opens nothing any more. Unless the file is another one by then.
    await b.reload();
    await openView(b);
    await ahead(4, 'the ones opened ahead');
    fs.writeFileSync(best, bad);
    await b.ev(`(document.querySelector('#toast').textContent = '', 1)`);
    await row(b, 'vitrambig1 vitramsml1', 'open');
    await b.click('[data-dup="mergeone"]');
    await until(b, `/can’t be opened/.test(document.querySelector('#toast').textContent)`, 'one that broke after it was opened ahead', 60000);
    same(before, await snap(b), 'one that broke after it was opened ahead was used');
    fs.writeFileSync(best, good);
    await b.click('[data-dup="back"]');
    await b.cdp('Network.clearBrowserCache'); // (the player keeps what it read of the broken one)
    await b.reload();
    await openView(b);
    await ahead(4, 'the good file is opened ahead again');
    const quick = await b.ev('LLDupeFilms.opened()');
    await row(b, 'vicapebig1 vicapesml1', 'open');
    await b.click('[data-dup="mergeone"]');
    await until(b, `!!__allmylifeUndo.lib.item('vicapesml1').deleted_at`, 'one opened ahead, merged');
    await until(b, `!__allmylifeDupes.state().merging`, 'still at it', 500);
    expect((await b.ev('LLDupeFilms.opened()')) - quick <= 0, 'it was opened again for the merge');
    await b.ev('__allmylifeUndo.undo()');
    await until(b, `__allmylifeDupes.groups().length === 4 && !__allmylifeDupes.state().merging`, 'Undo of that');
    same(before, await snap(b), 'after Undo of that');
    if ((await dup(b)).at) await b.click('[data-dup="back"]');

    // 4. Used everywhere: the memories have it, its words are kept, and one Undo gives everything back.
    const was = await snap(b);
    await row(b, 'vitrambig1 vitramsml1', 'open');
    await b.click('[data-dup="mergeone"]');
    await until(b, `__allmylifeDupes.groups().length === 3 && !__allmylifeDupes.state().merging`, 'the videos merged', 20000);
    if ((await dup(b)).at) await b.click('[data-dup="back"]');
    const now = await snap(b);
    const ev = (s, id) => s.events.find((e) => e.id === id).items;
    eq([ev(now, 'e14'), ev(now, 'e45')], [['vitrambig1'], ['vitrambig1', 'vicapesml1']], 'the memories');
    expect(!!item(now, 'vitramsml1').deleted_at && !item(now, 'vitrambig1').deleted_at, 'the smaller one is not in Recently deleted');
    const e14 = now.events.find((e) => e.id === 'e14');
    expect(/The 28, at last/.test(JSON.stringify([e14.itemOwn, item(now, 'vitrambig1').caption])), `the words went: ${JSON.stringify(e14)}`);
    await b.ev('__allmylifeUndo.undo()');
    await until(b, `__allmylifeDupes.groups().length === 4 && !__allmylifeDupes.state().merging`, 'Undo');
    same(was, await snap(b), 'after Undo');

    // 5. One without sound, though it has more pixels, and one with another sound: to look at first, and never the best.
    await stockFilms(b, dir, [['vitrammut1', 'tram-mute']]);
    await until(b, `__allmylifeDupes.groups().some((g) => g.ids.includes('vitrammut1'))`, 'the one without sound', 30000);
    const g = (await groups(b)).find((x) => x.ids.includes('vitrammut1'));
    eq([g.ids, g.clear, g.why], [['vitrambig1', 'vitramsml1', 'vitrammut1'], false, 'quiet'], 'without sound');
    await checked(b);
    await sleep(300);
    await row(b, [...g.ids].sort().join(' '), 'open');
    expect(/No sound/.test(await h.text('[data-ver="vitrammut1"]')) && !/No sound/.test(await h.text('[data-ver="vitrambig1"]')), 'which one has no sound isn’t said');
    await shot(b, shots, 'dup-films-quiet');
    eq(await b.ev(`document.querySelector('[data-film="l"]').disabled`), true, 'the sound of the one that has none');
    await b.click('[data-ver="vitrammut1"] [data-dup="use"]');
    expect(/Every version with sound goes to Recently deleted/.test(await h.text('#pd2End')), `choosing the silent one says “${await h.text('#pd2End')}”`);
    await b.click('[data-dup="back"]');
    await stockFilms(b, dir, [['vicapemus1', 'tram-music']]);
    await until(b, `__allmylifeDupes.pairs().filter((p) => [p.a, p.b].includes('vicapemus1')).length === 3`, 'the one with another sound', 30000);
    await checked(b);
    const with1 = async (id) => Object.fromEntries((await b.ev('__allmylifeDupes.pairs()')).filter((p) => [p.a, p.b].includes(id)).map((p) => [p.a === id ? p.b : p.a, `${p.v} ${p.why}`]).sort());
    eq(await with1('vicapemus1'), { vitrambig1: 'look sound', vitrammut1: 'look quiet', vitramsml1: 'look sound' }, 'another sound');
    // A title card for half a second in one of them: never a clear match.
    await stockFilms(b, dir, [['vitramscn1', 'tram-scene']]);
    await until(b, `__allmylifeDupes.pairs().some((p) => [p.a, p.b].includes('vitramscn1'))`, 'the one with a title card', 30000);
    await checked(b);
    eq((await with1('vitramscn1')).vitrambig1, 'look part', 'half a second that is only in one');
    // What can be said about a sound. (vitramodd1: one that nothing understands)
    fs.writeFileSync(path.join(pics, 'vitramodd1.mp4'), Buffer.from(good.toString('latin1').replace(/mp4a|esds/g, 'xxxx'), 'latin1'));
    const heard = await b.ev(`(async () => {
      const at = (id) => new URL('photos/' + id + '.mp4', location.href).href;
      const a = await LLDupeFilms.sound(at('vitramodd1'), 6);
      const c = (await LLDupeFilms.sound(at('vitrambig1'), 6)).curve;
      return [a, await LLDupeFilms.sound(at('vitrammut1'), 6), await LLDupeFilms.sound(at('vitrammut1'), 999), await LLDupeFilms.sound(at('vitrambig1'), 999), await LLDupeFilms.sound(at('nothere'), 6), LLLookalike.sameSound(c, c), LLLookalike.sameSound(c, c.subarray(0, 60))];
    })()`);
    eq(heard, [{ unheard: true, has: true }, { none: true }, { none: true }, { unheard: true, has: true }, null, true, false], 'a sound that isn’t understood, none, none in a long one, one in a long one, no file, the same, one that ends half-way');

    // 6. A video whose answer doesn't come (a minimized window): new photos don't wait for it, nor does the next check, and
    //    the window can be closed meanwhile.
    await b.ev(`(() => {
      window.realStills = LLDupeFilms.stills;
      window.held = [];
      LLDupeFilms.stills = (url, at) => (!at && /vicapenew1/.test(url) ? new Promise((yes) => held.push(() => window.realStills(url, at).then(yes))) : window.realStills(url, at));
    })()`);
    await stockFilms(b, dir, [['vicapenew1', 'cape-small']]);
    await until(b, 'held.length > 0', 'the check asked for the new video', 15000);
    const before6 = await b.ev(`LLPhotos.close(), 1`);
    await openView(b, false);
    await stock(b, STOCK.filter((r) => /^du(cape)/.test(r.id)));
    await until(b, `__allmylifeDupes.groups().some((g) => g.ids.includes('ducapebig1'))`, 'photos that came while a video was waited for', 20000);
    expect(!(await groups(b)).some((g) => g.ids.includes('vicapenew1')) && before6 === 1, 'the video was looked at already: this proves nothing');
    await b.ev(`(LLDupeFilms.stills = window.realStills, __allmylifeDupes.check(), 1)`);
    await until(b, `__allmylifeDupes.groups().some((g) => g.ids.includes('vicapenew1') && g.ids.length === 3)`, 'the video, once it can be opened', 20000);
    await checked(b);
    await b.ev('(held.forEach((f) => f()), 1)'); // the late answers: nobody waits for them any more
    await sleep(1500);
    eq([(await dup(b)).state, (await groups(b)).filter((g) => g.ids.includes('vicapenew1')).length], ['done', 1], 'after the late answers');

    // A video that has to be looked at again: its matches of before don't count until then, on the screen and for good.
    await b.ev(`(async () => {
      const name = (await indexedDB.databases()).map((d) => d.name).find((n) => /^allmylife-lookalikes-/.test(n));
      const db = await new Promise((yes) => { const r = indexedDB.open(name); r.onsuccess = () => yes(r.result); });
      const tx = db.transaction(['films', 'pairs'], 'readwrite');
      tx.objectStore('films').delete('vicapenew1');
      tx.objectStore('pairs').put({ a: 'vicapenew1', b: 'vitramltr1', film: true, turn: 0, v: 'clear', why: '', fine: 1, worst: 0, colour: 0, sa: 1, sb: 1 });
      await new Promise((yes) => (tx.oncomplete = yes));
      db.close();
      LLDupeFilms.stills = async (url, at) => (/vicapenew1/.test(url) ? null : window.realStills(url, at));
      __allmylifeDupes.check();
    })()`);
    const of1 = `__allmylifeDupes.pairs().filter((p) => p.a === 'vicapenew1' || p.b === 'vicapenew1').map((p) => (p.a === 'vicapenew1' ? p.b : p.a)).sort()`;
    await checked(b);
    eq([await b.ev(of1), (await dup(b)).unread], [[], 1], 'the matches of a video that can’t be opened any more');
    await b.ev('(LLDupeFilms.stills = window.realStills, __allmylifeDupes.check(), 1)');
    await checked(b);
    eq(await b.ev(of1), ['vicapebig1', 'vicapesml1'], 'its matches once it can be opened');
    // One that was looked at before, and can't be opened when another is compared with it: gone at once, and after a restart.
    const of2 = `__allmylifeDupes.pairs().filter((p) => p.a === 'vicapebig1' || p.b === 'vicapebig1').length`;
    eq(await b.ev(of2), 2, 'the matches of the large one before');
    await b.ev(`(() => {
      LLDupeFilms.stills = async (url, at) => (/vicapebig1/.test(url) ? null : window.realStills(url, at));
    })()`);
    await stockFilms(b, dir, [['vicapetwo1', 'cape-small']]);
    await until(b, `__allmylifeDupes.pairs().some((p) => [p.a, p.b].includes('vicapetwo1'))`, 'the match of the new one', 30000);
    await checked(b);
    eq(await b.ev(of2), 0, 'the matches of one that can’t be opened when another is compared with it');
    await b.ev('(LLDupeFilms.stills = window.realStills, __allmylifeDupes.check(), 1)');
    await checked(b);
    eq(await b.ev(of2), 3, 'its matches once it can be opened again');
    const wrong = `__allmylifeDupes.pairs().some((p) => p.a === 'vicapenew1' && p.b === 'vitramltr1')`;
    // Many asked for at once: three open at most, and every one is answered.
    const many = await b.ev(`(async () => {
      LLDupeFilms.rest();
      const at = (id) => new URL('photos/' + id + '.mp4', location.href).href;
      let most = 0;
      const t = setInterval(() => (most = Math.max(most, LLDupeFilms.open())), 1);
      const ids = ['vitrambig1', 'vitramsml1', 'vicapebig1', 'vitrambig1', 'nothere111', 'vicapesml1', 'vitramltr1', 'vitrambig1', 'vitramwrd1', 'nothere111', 'vicapebig1'];
      const got = await Promise.all(ids.map((id) => LLDupeFilms.stills(at(id), [0, 1])));
      clearInterval(t);
      got.forEach((g) => g && g.pics.forEach((x) => x.close()));
      return [got.map((g) => (g ? g.pics.length : 0)).join(''), most];
    })()`);
    eq(many, ['22220222202', 3], 'eleven at once: stills of each, and the most that were open');
    // The same video begun five frames later (known from how it was made): found, played side by side with that much between
    // them, and accepted before a merge.
    await stockFilms(b, dir, [['vitramlat1', 'tram-late']]);
    await until(b, `__allmylifeDupes.pairs().some((p) => [p.a, p.b].sort().join() === 'vitrambig1,vitramlat1')`, 'the one begun later', 90000); // (compared with nine others: under 30 s on a PC that isn’t busy)
    await checked(b);
    const late = (await b.ev('__allmylifeDupes.pairs()')).find((p) => [p.a, p.b].sort().join() === 'vitrambig1,vitramlat1');
    const by = late.a === 'vitramlat1' ? late.ahead : -late.ahead;
    expect(Math.abs(by - 1 / 6) < 0.05, `it runs ${by} s ahead, not 0.167: ${JSON.stringify(late)}`);
    eq(await b.ev(`__allmylifeDupes.wholeOf('vitrambig1', 'vitramlat1')`), true, 'begun later, before a merge');
    const lateKey = (await groups(b)).find((x) => x.ids.includes('vitramlat1')).key;
    if (lateKey.includes('vitrambig1')) {
      await sleep(300);
      await row(b, lateKey, 'open');
      await until(b, `__allmylifeDupes.play().videos.length === 2 && __allmylifeDupes.play().videos.every((v) => v.ready >= 3)`, 'the comparison with the one begun later', 8000);
      await b.ev(`(document.querySelector('[data-ver="vitramlat1"]').scrollIntoView({ block: 'center' }), 1)`);
      await sleep(200);
      await b.click('[data-ver="vitramlat1"] [data-dup="see"]');
      await until(b, `__allmylifeDupes.state().left === 'vitramlat1' && __allmylifeDupes.play().videos.length === 2 && __allmylifeDupes.play().videos.every((v) => v.ready >= 3)`, 'the one begun later beside the best one');
      await b.click('[data-film="play"]');
      await sleep(1500);
      const [r1, l1] = (await play()).videos;
      expect(Math.abs(l1.t - r1.t + 1 / 6) < 0.1, `beside each other they are ${l1.t - r1.t} s apart, not -0.167`);
      await b.click('[data-dup="back"]');
    } else throw new Error('the one begun later isn’t in the group of the best one, so its side by side wasn’t checked: ' + JSON.stringify(await groups(b)));
    await until(b, 'LLDupeFilms.open() === 0', 'the videos of the check are let go', 12000);
    await b.reload();
    await openView(b);
    eq(await b.ev(wrong), false, 'the old match after a restart');

    // 7. Held upright, and both silent: a clear match, beside its versions.
    await stockFilms(b, dir, [['vitallbig1', 'tall'], ['vitallsml1', 'tall-small']]);
    await until(b, `__allmylifeDupes.groups().some((g) => g.ids.join() === 'vitallbig1,vitallsml1' && g.clear)`, 'two silent copies', 90000);
    await checked(b);
    await sleep(300);
    await row(b, 'vitallbig1 vitallsml1', 'open');
    const spot = await b.ev(`(() => { const [a, c, d] = ['.pd2-stage', '.pd2-cols', '.pd2-film'].map((x) => document.querySelector(x).getBoundingClientRect()); return [a.right <= c.left + 1, d.top >= a.bottom, d.right <= c.left + 1, a.height > 300]; })()`);
    eq(spot, [true, true, true, true], 'an upright video: left of its versions, the buttons under it, large enough');
    eq(await b.ev(`document.querySelectorAll('.pd2-hear').length`), 0, 'a choice of sound where there is none');
    await shot(b, shots, 'dup-films-tall');
    await b.setSize(640, 720);
    await sleep(400);
    expect(await b.ev(`(() => { const [l, r] = ['l', 'r'].map((s) => document.querySelector('.pd2-tag.' + s).getBoundingClientRect()); return l.right <= r.left || l.bottom <= r.top; })()`), 'the sizes cover each other on a narrow picture');
    await shot(b, shots, 'dup-films-tall-narrow');
    await b.setSize(1400, 900);
    await b.click('[data-dup="back"]');

    // 8. Small windows: only to look at.
    if (shots) {
      await row(b, 'vicapebig1 vicapenew1 vicapesml1', 'open');
      for (const [w, hh, name] of [[1000, 700, 'mid'], [640, 720, 'narrow']]) {
        await b.setSize(w, hh);
        await shot(b, shots, `dup-films-${name}`);
      }
    }
  });
}

async function speed({ withDemo }) {
  const N = Number(process.env.AML_PHOTOS) || 20000;
  const G = N / 10;
  await withDemo('dupspeed', async (b, dir) => {
    const h = hands(b);
    await h.ready();
    // Every tenth photo has a small copy in an imported day (20 to a day).
    for (let from = 0; from < N; from += 5000) {
      const ok = await b.ev(`(() => { const ops = []; for (let i = ${from}; i < ${from + 5000}; i++) { const small = i % 10 === 1; const id = 'pq' + (1000000 + i); ops.push(['itemrec', id, { kind: 'photo', origin: 'import', source: small ? 'facebook' : null, file: 'photos/' + id + '.jpg', thumb: 'photos/' + id + '.thumb.jpg', poster: null, w: small ? 720 : 4000, h: small ? 540 : 3000, bytes: 1000, secs: null, caption: small ? 'Words ' + i : null, ikey: small ? 'k' + i : null, keys: null, album: null, story: null, time: null, taken: small ? null : new Date(Date.UTC(2004, 0, 1) + i * 3e7).toISOString().slice(0, 19), taken_from: small ? null : 'exif' }]); } return __allmylifeUndo.lib.change('Many', ops); })()`);
      expect(ok, `the library took no pictures: ${await h.toast()}`);
      await b.ev('__allmylifeUndo.save()');
    }
    await b.ev(`__allmylifeUndo.change((d) => {
      d.layers.push({ id: 'l_fb', name: 'Facebook photos', color: '#1877f2', icon: '', kind: 'moment', size: 1, from: 'facebook:media' });
      for (let g = 0; g < ${G}; g += 20) { const day = new Date(Date.UTC(2006, 0, 1) + (g / 20) * 864e5).toISOString().slice(0, 10); d.events.push({ id: 'fbd' + g, layerId: 'l_fb', title: '', start: day, end: '', notes: '', links: [], people: [], tags: [], related: [], place: null, cover: null, items: Array.from({ length: 20 }, (_, i) => 'pq' + (1000000 + (g + i) * 10 + 1)), itemOwn: Object.fromEntries(Array.from({ length: 20 }, (_, i) => ['pq' + (1000000 + (g + i) * 10 + 1), { cap: 'صورة من رحلة طويلة إلى البحر “' + (g + i) + '”' }])), source: { kind: 'facebook', part: 'media', day } }); }
    }, 'Days')`);
    await b.ev('__allmylifeUndo.save()');
    // (The files of those that match are there, a byte each: a merge asks for every one.)
    fs.mkdirSync(path.join(dir, 'photos'), { recursive: true });
    for (let i = 0; i < N; i += 10) for (const k of [0, 1]) fs.writeFileSync(path.join(dir, 'photos', `pq${1000000 + i + k}.jpg`), 'x');
    await b.ev(`(() => { __allmylifeDupes.whole(async () => true); window.Worker = class { postMessage() {} terminate() {} }; })()`);
    await openView(b, false);
    await b.ev(`(__allmylifeDupes.feed(Array.from({ length: ${G} }, (_, i) => ({ a: 'pq' + (1000000 + i * 10), b: 'pq' + (1000000 + i * 10 + 1), fine: 0.97, worst: 2, colour: 1, turn: 0 }))), 1)`);
    await until(b, `document.querySelectorAll('.pd2-row').length > 3`, 'the list');
    const t = await b.ev(`(() => { const out = {}; let t0 = performance.now(); __allmylifeUndo.lib.item; __allmylifeDupes.groups(); out.groups = performance.now() - t0; const sc = document.querySelector('.pd2-list'); let worst = 0; for (let i = 1; i <= 10; i++) { t0 = performance.now(); sc.scrollTop = (sc.scrollHeight * i) / 11; sc.dispatchEvent(new Event('scroll')); sc.getBoundingClientRect(); worst = Math.max(worst, performance.now() - t0); } out.scroll = worst; out.rows = document.querySelectorAll('.pd2-row').length; t0 = performance.now(); document.querySelector('.pd2-row [data-dup="tick"]').click(); out.tick = performance.now() - t0; document.querySelector('.pd2-row [data-dup="tick"]').click(); return out; })()`);
    expect(t.rows < 30, `the list drew ${t.rows} rows`);
    const was = await snap(b);
    const merge = await b.ev(`(async () => { const t0 = performance.now(); let gap = 0; let last = t0; const beat = setInterval(() => { const n = performance.now(); gap = Math.max(gap, n - last); last = n; }, 5); document.querySelector('[data-dup="merge"]').click(); while (__allmylifeDupes.state().merging) await new Promise((r) => setTimeout(r, 20)); clearInterval(beat); return [performance.now() - t0, gap]; })()`);
    const is = await snap(b);
    const to = Object.fromEntries(Array.from({ length: G }, (_, i) => [`pq${1000000 + i * 10 + 1}`, `pq${1000000 + i * 10}`]));
    nothingLeft(was, is, to, 'many at once');
    await b.ev('__allmylifeUndo.save()');
    // What it takes in the history was foreseen, and it is there after a restart.
    const kept = JSON.parse(fs.readFileSync(path.join(dir, 'undo-history.json'), 'utf8')).past;
    const real = Buffer.byteLength(JSON.stringify(kept.at(-1)));
    const { weight } = await dup(b);
    expect(real <= weight && weight < real * 3, `the Undo step takes ${real} bytes, ${Math.round(weight)} were foreseen`);
    const undo = await b.ev(`(async () => { const t0 = performance.now(); __allmylifeUndo.undo(); while (__allmylifeDupes.groups().length !== ${G}) await new Promise((r) => setTimeout(r, 20)); return performance.now() - t0; })()`);
    same(await snap(b), was, 'one Undo of many');
    console.log(`    dupspeed: ${N} photos, ${G} of them twice: groups ${Math.round(t.groups)} ms, scroll ${Math.round(t.scroll)} ms, a tick ${Math.round(t.tick)} ms, merge all ${Math.round(merge[0])} ms (longest hold ${Math.round(merge[1])} ms), Undo ${Math.round(undo)} ms`);
    // (The merge goes on behind the list, which mustn't stand still meanwhile. The same code took 4.9 to 7.2 s for it on 28 Dec 2026.)
    if (N <= 20000) expect(t.groups < 400 && t.scroll < 80 && t.tick < 150 && merge[0] < 12000 && merge[1] < 300 && undo < 5000, 'Duplicates is slow with 20,000 photos (see the line above)');
  }, { allowErrors: true }); // the pictures can't be shown
}

// ---------- the desktop app ----------
/*
 * Made-up files imported from a folder into Photos and Videos, one photo in two sizes, checked, used in a memory, merged,
 * undone, merged again; the app closed and opened: it stays so, and nothing is looked at twice.
 */
async function desktopApp({ appPath, shots } = {}) {
  const { desktop } = require('./import-drawer.cjs');
  const dir = D.tmpDir('dupapp');
  const box = D.tmpDir('dupapp-files');
  const root = path.join(box, 'Trips');
  const pv = path.join(box, 'Pictures', 'AllMyLife');
  const demo = JSON.parse(fs.readFileSync(path.join(__dirname, '../demo/demo-timeline.json'), 'utf8'));
  demo.settings = { ...demo.settings, tourDone: true, seenVersion: require('../package.json').version };
  fs.writeFileSync(path.join(dir, 'allmylife.json'), JSON.stringify(demo));
  fs.mkdirSync(root);
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const env = { ALLMYLIFE_DATA_DIR: dir, ALLMYLIFE_TEST_IMPORT: root, ALLMYLIFE_TEST_IMPORT_TO: pv, ALLMYLIFE_TEST_HOOKS: '1' };
  const start = async () => {
    const b = await desktop(appPath, env);
    await b.cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    // A real click in the middle of it, and Esc.
    b.click = async (sel) => {
      const at = await b.ev(`(() => { const x = document.querySelector(${JSON.stringify(sel)}); if (!x) return null; const r = x.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
      expect(at, `${sel} is not there`);
      for (const type of ['mousePressed', 'mouseReleased']) await b.cdp('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 });
      await sleep(200);
    };
    b.key = async (key) => {
      for (const type of ['keyDown', 'keyUp']) await b.cdp('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: 27 });
      await sleep(200);
    };
    return b;
  };
  let b = null;
  try {
    b = await start();
    const files = await b.ev(`(async () => { const out = {}; for (const [name, src, w] of [['table-mountain', 'capetown', 1800], ['table-mountain small', 'capetown', 480], ['tram', 'lisbontram', 1400], ['tram small', 'lisbontram', 400], ['kites', 'kites', 900]]) {
      const im = await createImageBitmap(await (await fetch('example/' + src + '.webp')).blob()); const c = new OffscreenCanvas(w, Math.round((w * im.height) / im.width)); const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, c.width, c.height);
      const u = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.85 })).arrayBuffer()); let t = ''; for (let i = 0; i < u.length; i += 8192) t += String.fromCharCode(...u.subarray(i, i + 8192)); out[name] = btoa(t); } return out; })()`);
    for (const [name, data] of Object.entries(files)) fs.writeFileSync(path.join(root, `${name}.jpg`), Buffer.from(data, 'base64'));
    let h = hands(b);
    const I = require('./import-drawer.cjs').hands(b);
    await b.ev('LLLibImport.open({}).then(() => 1)');
    await I.step('start');
    await I.act('folder');
    await I.step('choose', 30000);
    await I.act('target');
    await I.until(`document.querySelector('.pim-path').title === ${JSON.stringify(pv)}`, 'the folder chosen is not shown');
    await I.act('import');
    await I.phase('done');
    const items = () => Object.values(D.readDb(dir).items).filter((i) => String(i.file).startsWith('pv/'));
    const id = (name) => items().find((i) => path.basename(i.src_path) === `${name}.jpg`).id;
    eq(items().length, 5, 'the photos that came in');
    await b.ev('(LLLibImport.close && LLLibImport.close(), __allmylifeUndo.lib.load(true).then(() => 1))');
    const [big, small, tram, tramSmall] = ['table-mountain', 'table-mountain small', 'tram', 'tram small'].map(id);
    await b.ev(`__allmylifeUndo.change((d) => { const e = d.events.find((x) => x.id === 'e45'); e.items = ['${small}']; e.coverItem = '${small}'; }, 'Used')`);
    await b.ev('__allmylifeUndo.save()');
    await b.ev(`(LLPhotos.open({ view: 'dupes', side: '' }), 1)`);
    await checked(b, 60000);
    await until(b, `document.querySelectorAll('.pd2-row').length === 2 && document.querySelectorAll('.pd2-row [aria-checked="true"]').length === 2`, 'both in the list, ticked');
    await sleep(500);
    if (shots) await b.shot(path.join(shots, 'app-dup-list.png'));
    const pair = [big, small].sort().join(' ');
    await b.click(`[data-dup-row="${pair}"] [data-dup="open"]`);
    await until(b, `[...document.querySelectorAll('.pd2-half .full')].length === 2 && [...document.querySelectorAll('.pd2-half .full')].every((x) => x.complete && x.naturalWidth)`, 'both versions large');
    await sleep(300);
    if (shots) await b.shot(path.join(shots, 'app-dup-compare.png'));
    await b.key('Escape');
    const memory = () => b.ev(`(() => { const e = __allmylifeUndo.data().events.find((x) => x.id === 'e45'); return [e.photos.map((p) => p.id), e.cover]; })()`);
    const gone = () => { const all = D.readDb(dir).items; return [small, tramSmall].map((x) => !!all[x].deleted_at); };
    const merge = async () => {
      await b.click('.pd2-bar [data-dup="merge"]');
      await until(b, `document.querySelectorAll('.pd2-row').length === 0 && !document.querySelector('#toast').hidden && /Undo/.test(document.querySelector('#toast').textContent)`, 'merged');
      eq(await memory(), [[big], big], 'the memory after merging');
      await b.ev('__allmylifeUndo.save()');
      eq(gone(), [true, true], 'the small ones in Recently deleted');
    };
    await merge();
    await b.click('#toast button');
    await until(b, `document.querySelectorAll('.pd2-row').length === 2`, 'Undo');
    eq(await memory(), [[small], small], 'the memory after Undo');
    await b.ev('__allmylifeUndo.save()');
    eq(gone(), [false, false], 'after Undo');
    await merge();
    expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ').slice(0, 500)}`);
    await b.quit();
    // The next start.
    b = await start();
    h = hands(b);
    await h.ready();
    eq(await memory(), [[big], big], 'the memory after a restart');
    await b.ev(`(LLPhotos.open({ view: 'dupes', side: '' }), 1)`);
    await checked(b, 30000);
    await until(b, `/No duplicates/.test(document.querySelector('[data-dup-state]').textContent)`, 'nothing found again');
    for (const x of items()) expect(fs.existsSync(path.join(pv, x.file.slice(3))) || x.deleted_at, `the file of ${x.src_path} is gone`);
    expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ').slice(0, 500)}`);
    await b.quit();
    b = null;
  } finally {
    if (b) b.kill();
    await sleep(500);
    D.rm(dir);
    D.rm(box);
  }
}

module.exports = { agreed, surer, filming, stockFilms, matching, desktopApp, merging, rules, joining, checking, faults, viewing, speed, stock, places, STOCK, R, openView, checked, groups, dup, snap, nothingLeft, shot, row };
