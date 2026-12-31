/*
 * Documents and the timeline: what the page does with them (docs/ARCHITECTURE.md, "Documents in memories"). Headless,
 * made-up files and temp folders only.
 *   npm test -- --only docdata     a memory's documents: kept by the file, two days joined, the search, older Undo histories;
 *                                  and out of everything that means photos
 *   npm test -- --only docmove     200 scans to Documents and back, Undo and Redo, compared with the disk; what stays and
 *                                  why; late and refused answers; another window
 *   npm test -- --only docfolder   folders of documents: made, named, moved, filled, deleted; never mixed with albums
 *   npm test -- --only docdelete   deleting documents, and memories that hold them; Recently deleted, each side its own;
 *                                  Check library
 *   npm test -- --only docstart    Start over with documents and folders
 *   npm test -- --only docattach   adding documents to memories: the folder asked for, every answer and refusal, late and
 *                                  failed ones, Undo, and that the saved timeline never names one the library hasn't got
 *   npm test -- --only docrace     documents added while something else is on its way: the library's answer late or refused, in
 *                                  every order; each change its own Undo step
 *   npm test -- --only docsides    which side the library has something on, and a timeline that says otherwise: another window's
 *                                  version kept, a backup from before a move, Undo, two copies of one day; a post in between
 *   npm test -- --only docfocus    a document changed in its own program: noticed when the window is looked at again
 *   npm test -- --only docaround   "Around this time": what it shows, and what it leaves out
 */
'use strict';
const fs = require('fs');
const path = require('path');
const D = require('./library-db.cjs');
const { expect, tmpDir, rm } = D;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const eq = (a, b, what) => expect(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)} instead of ${JSON.stringify(b)}`);
const HOOKS = { ALLMYLIFE_TEST_HOOKS: '1' };

// The app on a folder of its own. fn(o): { b, dir, box, pv, live(id), item(id), db(), save(), … }
async function onPage(name, fn, { tweak, before = null, env = {}, folder = true, errors = false } = {}) {
  const browser = require('./browser.cjs');
  const I = require('./library-import.cjs');
  const o = { dir: D.seedDir(name, tweak), box: tmpDir(`${name}-files`) };
  o.pv = path.join(o.box, 'Pictures', 'AllMyLife');
  try {
    if (before) before(o.dir);
    o.b = await browser.open({ dataDir: o.dir, env: { ...HOOKS, ...env } });
    const { b } = o;
    o.ready = () => b.waitFor('window.__allmylifeUndo && __allmylifeUndo.lib.state().loaded && __allmylifeUndo.pics.state().on', 20000).catch(() => { throw new Error('the library did not load in the page'); });
    await o.ready();
    if (folder) await I.client(b.port).folder(o.pv);
    o.live = (id) => b.ev(`__allmylifeUndo.live().events.find((e) => e.id === ${JSON.stringify(id)}) || null`);
    o.item = (id) => b.ev(`__allmylifeUndo.lib.item(${JSON.stringify(id)})`);
    o.docs = (id) => b.ev(`__allmylifeUndo.docs.of(${JSON.stringify(id)})`);
    o.steps = () => b.ev('__allmylifeUndo.steps().past');
    o.toast = () => b.ev(`document.querySelector('#toast').hidden ? '' : document.querySelector('#toast').textContent`);
    // The message on screen says this (one with an Undo button stays a moment before the next).
    o.says = (want) => b.waitFor(`${want}.test(document.querySelector('#toast').hidden ? '' : document.querySelector('#toast').textContent)`, 9000).catch(async () => { throw new Error(`it says “${await o.toast()}”, not ${want}`); });
    o.save = async () => {
      await b.waitFor('__allmylifeUndo.pics.state().staging === 0', 10000);
      await b.ev('__allmylifeUndo.save()');
    };
    o.disk = () => D.savedFile(o.dir);
    o.onDisk = (id) => (o.disk().events || []).find((e) => e.id === id);
    o.db = () => D.readDb(o.dir);
    o.change = async (label, ops, timeline) => {
      const ok = await D.libChange(b, label, ops, timeline);
      expect(ok, `“${label}” was refused: ${await o.toast()}`);
      return ok;
    };
    await fn(o);
    if (!errors) expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ').slice(0, 400)}`);
  } finally {
    if (o.b) await o.b.close();
    rm(o.dir);
    rm(o.box);
  }
}
const FIRST = (d) => d.events.find((e) => e.start && e.layerId);

async function data() {
  let ids;
  const day = (id, more) => ({ id, layerId: 'l_days', title: 'Untitled', start: '2020-05-01', end: '', notes: '', links: [], people: [], tags: [], related: [], place: null, photosDay: '2020-05-01', ...more });
  await onPage('docdata', async (o) => {
    const { b } = o;
    // Two photos become documents in the library; then a timeline comes that names them.
    const before = await b.ev('({ n: __allmylifePhotos.state().n, bar: document.querySelector("#photosCount").textContent })');
    eq([(await o.docs(ids[0])).length, before.n.all, before.bar], [0, 4, '4'], 'before one is a document');
    await b.ev(`__allmylifeUndo.lib.change('On the day', [['set', 'pa000003', 'taken', '2020-05-01T10:00:00'], ['set', 'pa000003', 'on_timeline', 1]])`);
    expect(await o.change('A document', [['set', 'pa000001', 'shelf', 'doc'], ['set', 'pa000001', 'name', 'Lease of the flat'], ['set', 'pa000001', 'note', 'Beirut, two years'], ['set', 'pa000003', 'on_timeline', 0], ['set', 'pa000003', 'shelf', 'doc']]), 'they were not moved');
    await o.save();
    await b.stopServer();
    const at = path.join(o.dir, 'allmylife.json');
    const tl = JSON.parse(fs.readFileSync(at, 'utf8'));
    Object.assign(tl.events.find((e) => e.id === ids[0]), { docs: ['pa000001', 'pa000001', '<b>', 7, 'docnotyet'], docOwn: { pa000001: { cap: 'Mine', time: null, junk: 1 }, pa000002: { cap: 'Not here' } } });
    tl.events = tl.events.filter((e) => !e.photosDay);
    tl.events.push(day('d1', { docs: ['pa000003'], docOwn: { pa000003: { cap: 'Three' } }, laterList: ['x'] }), day('d2', { docs: ['pa000002', 'pa000003'], docOwn: { pa000002: { cap: 'Two' }, pa000003: { cap: 'Other' } }, laterList: ['x', 'y'], later: 7 }));
    fs.writeFileSync(at, JSON.stringify(tl));
    await b.startServer();
    await b.reload();
    await o.ready();
    // As loaded: what isn't an id and a repeat go; details stay only for its own documents.
    const e = await o.live(ids[0]);
    eq([e.docs, e.docOwn], [['pa000001', 'docnotyet'], { pa000001: { cap: 'Mine', time: null } }], 'the documents as loaded');
    // Two days of one date: joined, with what only a newer version knows. One that is a photo in the library is among
    // the pictures (docsides).
    const days = (await b.ev('__allmylifeUndo.live().events')).filter((x) => x.photosDay);
    eq(days.map((x) => [x.docs, x.docOwn, x.items, x.itemOwn, x.laterList, x.later]), [[['pa000003'], { pa000003: { cap: 'Three' } }, ['pa000002'], { pa000002: { cap: 'Two' } }, ['x', 'y'], 7]], 'two days of one date');

    // Shown there, and nowhere as pictures.
    const docs = await o.docs(ids[0]);
    eq(docs.map((x) => [x.id, x.name, x.note, x.cap, x.kind, x.file]), [['pa000001', 'Lease of the flat', 'Beirut, two years', 'Mine', 'photo', 'pa000001.jpg']], 'the memory’s documents');
    const after = await b.ev('({ n: __allmylifePhotos.state().n, bar: document.querySelector("#photosCount").textContent, seen: __allmylifePhotos.item("pa000001") })');
    eq([after.n.all, after.n.mem, after.bar, after.seen], [2, before.n.mem - 2, '4', null], 'the Photos side');
    eq((await b.ev(`__allmylifeUndo.pics.shown()`))[ids[1]].photos.map((x) => x.file), ['pa000002.jpg'], 'a memory that held them as pictures');
    // In Recently deleted: not shown, and its place kept.
    await o.change('Delete it', [['set', 'pa000001', 'deleted_at', new Date().toISOString()]]);
    eq([(await o.docs(ids[0])).length, (await o.live(ids[0])).docs], [0, ['pa000001', 'docnotyet']], 'one in Recently deleted');
    await o.change('Restore it', [['set', 'pa000001', 'deleted_at', null]]);
    eq((await o.docs(ids[0])).length, 1, 'restored');

    // The search on the timeline finds a memory by its documents' names, notes and captions.
    for (const [q, n] of [['lease of', 1], ['two years', 1], ['mine', 1], ['no such paper', 0]]) {
      eq((await b.ev(`__allmylifeUndo.docs.finds(${JSON.stringify(q)})`)).filter((x) => x === ids[0]).length, n, `searching for “${q}”`);
    }

    // A picture record of one that is a document now (something held it while it was moved): the memory has it as a document.
    await b.ev(`__allmylifeUndo.change((d) => { const e = d.events.find((x) => x.id === ${JSON.stringify(ids[2])}); e.photos = [{ id: 'late', file: 'pa000003.jpg', thumb: 'pa000003.thumb.jpg', w: 800, h: 600 }]; }, 'A late picture')`);
    await o.save();
    const late = await o.live(ids[2]);
    eq([late.items || [], late.docs], [[], ['pa000003']], 'a late picture of a document');

    // An imported day whose posts all move away stays when it holds a document of yours.
    const left = await b.ev(`(() => {
      const mk = (id, more) => ({ id, layerId: 'l_fb', title: 'Untitled', start: '2018-03-02', end: '', notes: '', links: [], people: [], tags: [], related: [], place: null, source: { kind: 'facebook', part: 'posts', day: '2018-03-0' + id.slice(-1) }, photos: [{ id: 'q' + id, file: 'pa000002.jpg', thumb: 'pa000002.thumb.jpg', w: 1, h: 1 }], cover: null, posts: [{ id: 'p' + id, text: '', photos: ['q' + id] }], ...more });
      const d = { settings: {}, layers: [{ id: 'l_fb', name: 'Facebook', from: 'facebook:posts' }], events: [mk('day1', {}), mk('day2', { docs: ['pa000001'] })] };
      LLImport.sortPhotoPosts(d, 'own', { uid: () => 'u' + Math.random().toString(36).slice(2), now: () => 'now' }, d.events.slice());
      return d.events.filter((x) => /^day/.test(x.id)).map((x) => x.id);
    })()`);
    eq(left, ['day2'], 'the days left after their posts moved');

    // The file, and a start: everything as it was. The history is version 3, and one of version 1 or 2 is still read.
    await o.save();
    eq([o.onDisk(ids[0]).docs, o.onDisk(ids[0]).docOwn], [['pa000001', 'docnotyet'], { pa000001: { cap: 'Mine', time: null } }], 'the documents in the file');
    const n = await o.steps();
    const file = path.join(o.dir, 'undo-history.json');
    const hist = JSON.parse(fs.readFileSync(file, 'utf8'));
    eq([hist.version, hist.past.length], [3, n], 'the history on disk');
    for (const version of [1, 2, 3, 4, 5]) {
      await b.stopServer();
      fs.writeFileSync(file, JSON.stringify({ ...hist, version }));
      await b.startServer();
      await b.reload();
      await o.ready();
      eq(await o.steps(), version < 5 ? n : 0, `the steps read from a history of version ${version}`);
      eq((await o.docs(ids[0])).length, 1, 'the documents after a start');
    }
    const zip = (await D.request(b.port, 'GET', '/api/backup.zip')).buf;
    // A library that couldn't be copied before its update is only looked at: a change and an Undo say why, and nothing moves.
    await b.ev(`(() => { const real = window.fetch; window.fetch = async (u, x) => { const r = await real(u, x); if (!/^api\\/library(\\?|$)/.test(String(u))) return r; const h = new Headers(r.headers); h.set('X-AllMyLife-Library', 'nocopy'); return new Response(JSON.stringify({ ...(await r.json()), why: 'full' }), { status: 200, headers: h }); }; return __allmylifeUndo.lib.load(true); })()`);
    eq([await b.ev('__allmylifeUndo.lib.state().state'), (await o.docs(ids[0])).length], ['nocopy', 1], 'a library that is only looked at');
    eq((await b.ev(`__allmylifeUndo.docs.moveToPhotos(['pa000001'])`)).failed, true, 'moving in one');
    await o.says(/can only be looked at: AllMyLife couldn’t make a copy of it before updating it, because the disk is full/);
    const was = [await o.steps(), o.disk().updatedAt];
    await require('./library-restore.cjs').dropHere(b, zip);
    await o.says(/^That backup can’t be restored yet\. Your Personal Media Library can only be looked at/);
    eq([await o.steps(), o.disk().updatedAt], was, 'a restore over one');
  }, {
    tweak: (d, ev) => {
      const more = d.events.filter((e) => e.start && !e.photos?.length && e !== ev);
      ids = [more[0].id, ev.id, more[1].id];
      d.layers.push({ id: 'l_days', name: 'Photos', color: '#3f7d78', icon: '', kind: 'moment' });
      d.settings.photosLayer = 'l_days';
    },
  });
}

// ---------- moving between the sides ----------
const SCANS = Array.from({ length: 200 }, (_, i) => `scan${String(i).padStart(5, '0')}`);
const rec = (id, more) => ({ id: `r${id}`, file: `${id}.jpg`, thumb: `${id}.thumb.jpg`, w: 800, h: 600, ...more });
const putScans = (dir, ids = SCANS) => {
  for (const id of ids) for (const n of [`${id}.jpg`, `${id}.thumb.jpg`]) fs.writeFileSync(path.join(dir, 'photos', n), `x${id}`);
};
// What the page holds and what is on the disk, as one text each: every item's side, day and albums, every memory's lists.
async function both(o) {
  await o.save();
  const mem = (evs) => evs.filter((e) => e.items || e.docs || e.coverItem).map((e) => [e.id, e.items || [], e.docs || [], e.itemOwn || {}, e.docOwn || {}, e.coverItem || null, !!e.noCoverItem]);
  const item = (it) => [it.id, it.shelf || null, it.on_timeline || 0, it.deleted_at || null, Object.keys(it.albums).sort(), it.caption || null];
  const page = await o.b.ev(`(() => { __allmylifeUndo.pics.closeAll(); const l = __allmylifeUndo.lib; return { evs: JSON.parse(JSON.stringify(__allmylifeUndo.live().events)), items: l.ids().map((id) => l.item(id)) }; })()`);
  const db = o.db();
  const order = (x) => x.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const a = JSON.stringify([mem(page.evs), order(page.items.map(item))]);
  const b = JSON.stringify([mem(o.disk().events), order(Object.values(db.items).map(item))]);
  return { a, b, same: a === b };
}
async function agree(o, what) {
  const x = await both(o);
  if (!x.same) {
    let i = 0;
    while (x.a[i] === x.b[i]) i++;
    throw new Error(`${what}: the page and the disk differ: …${x.a.slice(i - 60, i + 60)}… and …${x.b.slice(i - 60, i + 60)}…`);
  }
  return x.a;
}
// Holds back the page's next request whose address has this in it, until release().
const hold = (b, part) => b.ev(`(() => { const real = window.fetch; window.__held = 0; window.fetch = (u, o) => { if (!String(u).includes(${JSON.stringify(part)})) return real(u, o); window.fetch = real; window.__held = 1; return new Promise((ok) => { window.__release = () => ok(real(u, o)); }); }; return 1; })()`);
// Every such request fails until back().
const failing = (b, part) => b.ev(`(() => { const real = window.fetch; window.fetch = (u, o) => (String(u).includes(${JSON.stringify(part)}) && o && o.method !== 'GET' ? Promise.reject(new TypeError('Failed to fetch')) : real(u, o)); window.__back = () => { window.fetch = real; }; return 1; })()`);
const back = (b) => b.ev('__back(), 1');
const held = (b) => b.waitFor('window.__held === 1', 5000);

async function move() {
  let A;
  let B;
  let C;
  await onPage('docmove', async (o) => {
    const { b } = o;
    const to = (fn, ids) => b.ev(`__allmylifeUndo.docs.${fn}(${JSON.stringify(ids)})`);
    await o.change('Albums', [
      ['albumrec', 'papers1', { name: 'Papers', parent: null, kind: 'you', import: null, deleted: null }], ['albumrec', 'papers2', { name: 'Old', parent: 'papers1', kind: 'you', import: null, deleted: null }],
      ...SCANS.slice(0, 150).map((id) => ['album', id, 'papers1', true]), ...SCANS.slice(100, 180).map((id) => ['album', id, 'papers2', true]),
    ]);
    await o.save();
    await o.change('Place on timeline', SCANS.slice(20, 60).flatMap((id) => [['set', id, 'taken', '2019-06-07T10:00:00'], ['set', id, 'on_timeline', 1]]));
    await b.waitFor(`__allmylifeUndo.live().events.some((e) => e.photosDay === '2019-06-07')`, 8000);
    const own0 = (await o.live(B)).itemOwn;
    expect(own0 && own0[SCANS[110]], `the second caption isn't the memory's own: ${JSON.stringify(own0)}`);
    const before = await agree(o, 'before');
    const n = await o.steps();
    const post = (await o.live(C)).items[0];
    expect(post, 'the post has no picture');

    // 200 scans, a video and a post's picture: one step, and it says what stayed and why.
    const all = [...SCANS, D.VID, post];
    const r = await to('moveToDocs', all);
    eq([r.moved, r.stayed], [200, { video: 1, post: 1, document: 0 }], 'moved and stayed');
    eq(r.text, 'Moved 200 photos to Documents. 1 video stayed: only photos can be documents. 1 photo stayed: it belongs to a post from Facebook, Instagram, X or Tumblr.', 'what it says');
    const moved = await agree(o, 'after the move');
    eq(await o.steps(), n + 1, 'steps');
    let a = await o.live(A);
    eq([a.items || [], a.docs.length, a.coverItem || null, (await o.docs(A)).length], [[], 120, null, 120], 'the first memory');
    let bb = await o.live(B);
    eq([bb.items, bb.docs.length, Object.keys(bb.docOwn), !!bb.itemOwn], [['pa000003'], 100, [SCANS[110]], false], 'the second memory');
    const cap = async (id) => (await o.docs(id)).find((x) => x.id === SCANS[110]).cap;
    eq([await cap(A), await cap(B)], ['First caption', 'Second caption'], 'two captions of one scan');
    await b.waitFor(`!__allmylifeUndo.live().events.some((e) => e.photosDay === '2019-06-07')`, 5000).catch(() => { throw new Error('the day of the Photos layer is still there'); });
    const it = await o.item(SCANS[120]);
    eq([it.shelf, it.albums, it.on_timeline || 0], ['doc', {}, 0], 'one scan');

    // Undo and Redo, several times, always the same as the disk; and after a start.
    for (let i = 0; i < 2; i++) {
      expect((await D.undoPage(b)) !== false, 'Undo was refused');
      eq((await agree(o, 'after Undo')) === before, true, 'Undo brings everything back');
      expect((await D.redoPage(b)) !== false, 'Redo was refused');
      eq((await agree(o, 'after Redo')) === moved, true, 'Redo moves them again');
    }
    await o.save();
    await b.reload();
    await o.ready();
    await D.undoPage(b);
    eq((await agree(o, 'Undo after a start')) === before, true, 'Undo after a start');
    await D.redoPage(b);

    // Back to Photos: last among the memory's pictures, in no album, not on the timeline; a document stays.
    const b2 = await to('moveToPhotos', [SCANS[110], SCANS[5], 'pa000003', 'gone0001']);
    eq([b2.moved, b2.stayed, b2.text], [2, { video: 0, post: 0, document: 0 }, 'Moved 2 documents to Photos. They aren’t in any album or on the timeline yet.'], 'back to Photos');
    a = await o.live(A);
    bb = await o.live(B);
    eq([a.items, a.docs.length, bb.items, Object.keys(bb.itemOwn || {}), !!bb.docOwn], [[SCANS[5], SCANS[110]], 118, ['pa000003', SCANS[110]], [SCANS[110]], false], 'the memories after it');
    eq((await b.ev('__allmylifeUndo.pics.shown()'))[B].photos.map((p) => p.cap || ''), ['', 'Second caption'], 'its own caption as a picture again');
    await agree(o, 'after moving back');
    await D.undoPage(b);
    eq((await agree(o, 'after undoing that')) === moved, true, 'undoing the move back');

    // Nothing to do is no step; again the same is nothing.
    const m = await o.steps();
    eq([(await to('moveToDocs', SCANS.slice(0, 3))).moved, (await to('moveToDocs', [D.VID])).text, await o.steps()], [0, 'Nothing was moved. 1 video stayed: only photos can be documents.', m], 'nothing to move');

    // A folder made since: the Undo that would put the scans back among the photos takes them out of it in the same step… or is refused in words; never half.
    await b.ev(`__allmylifeUndo.lib.change('A folder', [['albumrec', 'fold1', { name: 'Papers', parent: null, kind: 'doc', import: null, deleted: null }], ['album', ${JSON.stringify(SCANS[1])}, 'fold1', true]])`);
    await agree(o, 'a folder');
    await D.undoPage(b);

    // The answer is late: the memory gets another scan and one is deleted meanwhile, and the person asks twice.
    await D.undoPage(b); // (all back in Photos)
    eq((await agree(o, 'all back')) === before, true, 'all back');
    await hold(b, 'library/stage');
    await b.ev(`window.__one = __allmylifeUndo.docs.moveToDocs(${JSON.stringify(SCANS.slice(0, 4))}); window.__two = __allmylifeUndo.docs.moveToDocs(${JSON.stringify(SCANS.slice(2, 6))}); 1`);
    await held(b);
    await b.ev(`__allmylifeUndo.change((d) => { const e = d.events.find((x) => x.id === ${JSON.stringify(B)}); e.photos = [...e.photos, ${JSON.stringify(rec(SCANS[0]))}]; d.events = d.events.filter((x) => x.id !== ${JSON.stringify(C)}); }, 'Meanwhile')`);
    await b.ev('__release()');
    eq(await b.ev('Promise.all([__one, __two]).then((x) => x.map((y) => y.moved))'), [4, 2], 'asked twice, with a late answer');
    a = await o.live(A);
    bb = await o.live(B);
    eq([a.docs, bb.docs, bb.items.includes(SCANS[0]), await o.live(C)], [SCANS.slice(0, 6), [SCANS[0]], false, null], 'the memories after a late answer');
    await agree(o, 'after a late answer');

    // No answer: nothing changes anywhere, and it says so.
    const still = await agree(o, 'before a failed move');
    const s = await o.steps();
    await failing(b, 'library/stage');
    const f = await to('moveToDocs', SCANS.slice(50, 60));
    await back(b);
    eq([f.moved, f.failed, await o.steps()], [0, true, s], 'a move without an answer');
    expect(/That change wasn’t made: AllMyLife can’t reach its save folder/.test(await o.toast()), `it says “${await o.toast()}”`);
    eq((await agree(o, 'after a failed move')) === still, true, 'nothing changed');

    // The library took the change, the save that carries it fails: neither store has it, and the next save brings it to both.
    await failing(b, 'api/data');
    eq((await to('moveToDocs', [SCANS[70]])).moved, 1, 'a move whose save fails');
    await sleep(1500);
    eq([o.db().items[SCANS[70]].shelf || null, o.onDisk(A).items.includes(SCANS[70]), (o.onDisk(A).docs || []).includes(SCANS[70])], [null, true, false], 'the disk, while it can’t be saved');
    await back(b);
    await agree(o, 'once it can be saved');
    eq([o.db().items[SCANS[70]].shelf, o.onDisk(A).docs.includes(SCANS[70])], ['doc', true], 'the disk, once it can be saved');

    // Another window moves a scan back: this one's Undo of its own move is refused, whole and in words.
    const browser = require('./browser.cjs');
    const w = await browser.open({ port: b.port, dataDir: o.dir, attach: true });
    try {
      await w.waitFor('window.__allmylifeUndo && __allmylifeUndo.lib.state().loaded && __allmylifeUndo.pics.state().on', 20000);
      eq((await w.ev(`__allmylifeUndo.docs.moveToPhotos([${JSON.stringify(SCANS[70])}])`)).moved, 1, 'the other window’s move');
      await w.ev('__allmylifeUndo.save()');
    } finally {
      await w.close();
    }
    const disk = JSON.stringify(o.disk());
    const r2 = await D.undoPage(b);
    expect(r2 === false && /can’t be undone/.test(await o.toast()), `the Undo against another window: ${r2}, ${await o.toast()}`);
    eq((o.db().items[SCANS[70]].shelf || null), null, 'the other window’s move stands');
    eq(JSON.stringify(o.disk()) === disk, true, 'the timeline on disk');
  }, {
    folder: false,
    before: (dir) => putScans(dir),
    tweak: (d, ev) => {
      const more = d.events.filter((e) => e.start && !e.photos?.length && e !== ev);
      [A, B, C] = [more[0].id, more[1].id, 'fbday'];
      more[0].photos = SCANS.slice(0, 120).map((id, i) => rec(id, i === 110 ? { cap: 'First caption' } : {}));
      more[0].cover = `r${SCANS[5]}`;
      more[1].photos = [...SCANS.slice(100).map((id, i) => rec(id, i === 10 ? { cap: 'Second caption' } : {})), rec('pa000003')];
      more[1].cover = `r${SCANS[199]}`;
      ev.photos = ev.photos.filter((p) => p.file !== 'pa000002.jpg');
      d.layers.push({ id: 'l_days', name: 'Photos', color: '#3f7d78', icon: '', kind: 'moment' });
      d.settings.photosLayer = 'l_days';
      d.layers.push({ id: 'l_fb', name: 'Facebook', color: '#3f7d78', icon: '', kind: 'moment', from: 'facebook:posts' });
      d.events.push({ id: 'fbday', layerId: 'l_fb', title: 'A day out', start: '2018-03-02', end: '', notes: '', links: [], people: [], tags: [], related: [], place: null, source: { kind: 'facebook', part: 'posts', day: '2018-03-02', pics: true }, photos: [rec('pa000002')], cover: 'rpa000002', posts: [{ id: 'p1', text: 'Hello', photos: ['rpa000002'] }] });
    },
  });
}

// ---------- folders, deleting, starting over ----------
const modal = (b) => b.ev(`document.querySelector('#modal').hidden ? '' : document.querySelector('#modalCard, #modal .modal-card, #modal').innerText.replace(/\\s+/g, ' ')`);
const asks = async (b, want, what) => {
  await b.waitFor(`!document.querySelector('#modal').hidden`, 5000).catch(() => { throw new Error(`${what}: it didn't ask`); });
  const text = await modal(b);
  expect(want.test(text), `${what}: it says “${text}”`);
};
// Starts it in the page without waiting (it asks something first); done() waits for the end.
const begin = (b, code) => b.ev(`window.__job = Promise.resolve(${code}); 1`);
const done = (b) => b.ev('__job.then(() => 1)');
// Three scans in Documents: two in memory A, one of them in B too, the third in none.
async function onDocs(name, fn, more = {}) {
  const ids = {};
  const S3 = SCANS.slice(0, 3);
  await onPage(name, async (o) => {
    await o.save();
    eq((await o.b.ev(`__allmylifeUndo.docs.moveToDocs(${JSON.stringify(S3)})`)).moved, 3, 'the scans moved');
    await o.b.ev(`__allmylifeUndo.change((d) => { const e = d.events.find((x) => x.id === ${JSON.stringify(ids.A)}); e.docs = e.docs.filter((x) => x !== ${JSON.stringify(S3[2])}); }, 'Take one out')`);
    await agree(o, 'at first');
    await fn(o, ids, S3);
  }, {
    folder: false,
    before: (dir) => putScans(dir, S3),
    tweak: (d, ev) => {
      const [a, b] = d.events.filter((e) => e.start && !e.photos?.length && e !== ev);
      Object.assign(ids, { A: a.id, B: b.id, P: ev.id });
      a.title = 'The flat';
      a.photos = S3.map((id) => rec(id));
      b.photos = [rec(S3[1])];
    },
    ...more,
  });
}

async function folders() {
  await onDocs('docfolder', async (o, ids, S3) => {
    const { b } = o;
    const D1 = (code) => b.ev(`LLPhotos.docs.${code}`);
    const tree = () => b.ev(`(() => { const out = []; const walk = (x) => { out.push([x.name, x.n, x.up ? x.up.name : '']); x.kids.forEach(walk); }; LLPhotos.docs.index().tree.roots.forEach(walk); return out; })()`);
    const idOf = async (name) => (await b.ev('__allmylifeUndo.lib.albums()')).find((a) => a.name === name && !a.deleted).id;
    const n = await o.steps();
    // Asked for a name, and with one.
    await begin(b, 'LLPhotos.docs.newFolder()');
    await asks(b, /New folder.*Create folder/, 'a new folder');
    await b.ev(`document.querySelector('#modal [data-name], #modal input[type="text"], #modal input').value = 'House'; document.querySelector('#modal input').dispatchEvent(new Event('input', { bubbles: true })); 1`);
    await b.ev(`(document.querySelector('#modal [type="submit"], #modal .btn.primary').click(), 1)`);
    await done(b);
    const house = await idOf('House');
    await D1(`newFolder({ parent: '${house}', name: 'Lease', ids: ${JSON.stringify(S3.slice(0, 2))} })`);
    expect(/Made the folder “Lease” with 2 documents/.test(await o.toast()), `it says “${await o.toast()}”`);
    await D1(`newFolder({ name: 'Work' })`);
    const work = await idOf('Work');
    const lease = await idOf('Lease');
    eq([await tree(), await o.steps(), (await b.ev('__allmylifeUndo.lib.albums()')).map((a) => a.kind)], [[['House', 2, ''], ['Lease', 2, 'House'], ['Work', 0, '']], n + 3, ['doc', 'doc', 'doc']], 'the folders');
    await agree(o, 'the folders');
    // The Photos side has none of them.
    eq(await b.ev(`__allmylifePhotos.state().n.noalb === __allmylifePhotos.state().n.all`), true, 'the photos’ albums');

    await D1(`addToFolder(${JSON.stringify(S3)}, '${work}')`);
    await D1(`outOfFolder(${JSON.stringify([S3[0]])}, '${work}')`);
    await D1(`moveToFolder(${JSON.stringify([S3[2]])}, '${lease}')`);
    eq(await tree(), [['House', 3, ''], ['Lease', 3, 'House'], ['Work', 1, '']], 'added, taken out and moved');
    await D1(`nameFolder('${work}', 'Jobs')`);
    await D1(`moveFolder('${work}', '${house}')`);
    eq(await tree(), [['House', 3, ''], ['Jobs', 1, 'House'], ['Lease', 3, 'House']], 'named and moved');
    // The chooser speaks of folders and lists only them.
    await o.change('An album', [['albumrec', 'photoalb', { name: 'Trips', parent: null, kind: 'you', import: null, deleted: null }], ['album', 'pa000001', 'photoalb', true]]);
    await begin(b, `LLPhotos.docs.addToFolder(${JSON.stringify([S3[0]])})`);
    await asks(b, /Add 1 document to a folder.*House.*Jobs.*Lease.*Documents can be in as many folders as you like/, 'the chooser');
    expect(!/Trips|album/i.test(await modal(b)), `the chooser shows albums: ${await modal(b)}`);
    await b.ev(`(document.querySelector('#modal [data-close]').click(), 1)`);
    await done(b);
    // A scan in a folder moved to Photos leaves its folders; Undo puts it back in them. An Undo never mixes the sides.
    const before = await agree(o, 'before Move to Photos');
    eq((await b.ev(`__allmylifeUndo.docs.moveToPhotos([${JSON.stringify(S3[0])}])`)).moved, 1, 'moved to Photos');
    eq((await o.item(S3[0])).albums, {}, 'its folders');
    await D.undoPage(b);
    eq((await agree(o, 'after Undo')) === before, true, 'Undo of the move');

    // Deleting a folder with the documents that are in no other one.
    const s = await o.steps();
    await begin(b, `LLPhotos.docs.deleteFolder('${lease}')`);
    await asks(b, /Delete the folder “Lease”\? Its documents stay in your library\. Also delete the 2 documents that are in no other folder They go to Recently deleted, and out of your memories\./, 'deleting a folder');
    await b.ev(`(document.querySelector('#modal [data-also]').click(), document.querySelector('#modal [data-yes]').click(), 1)`);
    await b.waitFor(`__allmylifeUndo.steps().past === ${s + 1}`, 5000);
    expect(/Deleted the folder “Lease” and 2 documents/.test(await o.toast()), `it says “${await o.toast()}”`);
    eq([await tree(), (await o.docs(ids.A)).map((d) => d.id), (await o.live(ids.A)).docs], [[['House', 1, ''], ['Jobs', 1, 'House']], [S3[1]], S3.slice(0, 2)], 'after deleting it');
    await agree(o, 'after deleting a folder');
    await D.undoPage(b);
    eq((await agree(o, 'after undoing that')) === before, true, 'Undo of deleting a folder');
    // No answer: nothing changes.
    await failing(b, 'library/stage');
    await D1(`newFolder({ name: 'Never' })`);
    await back(b);
    eq((await agree(o, 'after a failed one')) === before, true, 'a folder that couldn’t be made');
  });
}

async function deleting() {
  await onDocs('docdelete', async (o, ids, S3) => {
    const { b } = o;
    const index = () => b.ev(`(() => { const x = LLPhotos.docs.index(); return [x.n.all, x.n.mem, x.n.nomem, x.n.deleted]; })()`);
    const before = await agree(o, 'before');
    eq(await index(), [3, 2, 1, 0], 'the counts');
    // Deleting documents: asked, one step, out of the memories and back with Undo, their places kept.
    await begin(b, `LLPhotos.docs.remove(${JSON.stringify(S3.slice(0, 2))})`);
    await asks(b, /Delete 2 documents\? They go to Recently deleted, where you can restore them until you empty it\. They also leave the 2 memories they’re in\..*Delete documents/, 'deleting two');
    await b.ev(`(document.querySelector('#modal [data-yes]').click(), 1)`);
    await done(b);
    eq([await index(), (await o.docs(ids.A)).length, (await o.live(ids.A)).docs, await o.toast()], [[1, 0, 1, 2], 0, S3.slice(0, 2), 'Moved 2 documents to Recently deletedUndo'], 'after deleting');
    await agree(o, 'after deleting');
    // The Photos side's Recently deleted doesn't have them, and emptying it leaves them.
    eq(await b.ev('__allmylifePhotos.state().n.deleted'), 0, 'the photos’ Recently deleted');
    await b.ev(`LLPhotos.docs.restore(${JSON.stringify([S3[0]])}).then(() => 1)`);
    eq((await o.docs(ids.A)).map((d) => d.id), [S3[0]], 'one restored');
    await D.undoPage(b);
    await D.undoPage(b);
    eq((await agree(o, 'after Undo')) === before, true, 'Undo of deleting');

    // A memory goes: the document only it has is offered, the one another memory has isn't; words with a picture too.
    const goes = async (id, want, also) => {
      await b.ev(`(__allmylifeUndo.edit(${JSON.stringify(id)}), 1)`);
      await b.waitFor(`!!document.querySelector('#popover [data-del]')`, 5000);
      await b.ev(`(document.querySelector('#popover [data-del]').click(), 1)`);
      await asks(b, want, 'deleting a memory');
      if (also !== undefined) await b.ev(`(() => { const x = document.querySelector('#modal input[type=checkbox]'); if (x.checked !== ${also}) x.click(); document.querySelector('#modal [data-yes]').click(); return 1; })()`);
    };
    await goes(ids.A, /1 document .*in no other memory or folder/, true);
    await b.waitFor(`!__allmylifeUndo.live().events.some((e) => e.id === ${JSON.stringify(ids.A)})`, 5000);
    eq([!!(await o.item(S3[0])).deleted_at, !!(await o.item(S3[1])).deleted_at, (await o.docs(ids.B)).length], [true, false, 1], 'with the box ticked');
    await agree(o, 'after deleting a memory');
    await D.undoPage(b);
    eq((await agree(o, 'after undoing that')) === before, true, 'Undo of deleting a memory');

    // Emptying one side for good leaves the other.
    await o.change('Delete a photo', [['set', 'pa000003', 'deleted_at', '2026-12-01T00:00:00.000Z'], ['set', S3[2], 'deleted_at', '2026-12-01T00:00:00.000Z']]);
    eq([await index(), await b.ev('__allmylifePhotos.state().n.deleted')], [[2, 2, 0, 1], 1], 'both sides’ Recently deleted');
    await begin(b, 'LLPhotos.docs.empty()');
    await asks(b, /Delete 1 document for good\?/, 'emptying');
    await b.ev(`(document.querySelector('#modal [data-yes]').click(), 1)`);
    await done(b);
    // (Undo still uses it, so it stays: said in the words for a document.)
    await asks(b, /This document stays in Recently deleted for now/, 'what emptying says');
    await b.ev(`(document.querySelector('#modal [data-close]').click(), 1)`);
    eq([(await o.item('pa000003')).state === 'gone', !!(await o.item('pa000003')).deleted_at], [false, true], 'the photo in its own Recently deleted');
    // The answer comes while a memory is being written: said beside it, and the form stays.
    await b.ev(`(() => { const real = window.fetch; window.fetch = async (u, x) => { const r = await real(u, x); if (/library\\/empty/.test(String(u))) await new Promise((res) => (window.__late = res)); return r; }; return 1; })()`);
    await begin(b, 'LLPhotos.docs.empty()');
    await asks(b, /Delete 1 document for good\?/, 'emptying again');
    await b.ev(`(document.querySelector('#modal [data-yes]').click(), 1)`);
    await b.waitFor('!!window.__late', 15000);
    await b.ev(`(__allmylifePhotos.close(), __allmylifeUndo.edit(${JSON.stringify(ids.B)}), 1)`);
    await b.waitFor(`!!document.querySelector('#popover [data-del]')`, 5000);
    await b.ev('(window.__late(), 1)');
    await done(b);
    eq(await b.ev(`[!document.querySelector('#popover').hidden && !!document.querySelector('#popover [data-del]'), document.querySelector('#modal').hidden, /stays in Recently deleted for now/.test(document.querySelector('#toast').textContent)]`), [true, true, true], 'a late answer about what was deleted for good, over the form of a memory');
    await b.ev(`(document.querySelector('#popover [data-cancel], #popover [data-x], #popover .x').click(), 1)`);

    // Check library names a document a memory has and the library hasn't, and counts them.
    await b.ev(`__allmylifeUndo.change((d) => { const e = d.events.find((x) => x.id === ${JSON.stringify(ids.B)}); e.docs = [...(e.docs || []), 'notinlib1']; }, 'One it hasn’t got')`);
    await b.ev('LLPhotos.open(), 1');
    await b.waitFor(`!!document.querySelector('[data-pw-check]')`, 5000);
    await b.ev(`(document.querySelector('[data-pw-check]').click(), 1)`);
    await b.waitFor(`/files/.test(document.querySelector('#modal [data-report]').innerText) && !/Checking/.test(document.querySelector('#modal [data-report]').innerText)`, 15000);
    await asks(b, /photos, videos and documents have their files.*1 picture or document can’t be found in your library/, 'Check library');
  });
}

async function starting() {
  await onDocs('docstart', async (o, ids, S3) => {
    const { b } = o;
    await b.ev(`LLPhotos.docs.newFolder({ name: 'House', ids: ${JSON.stringify([S3[0]])} }).then(() => 1)`);
    const before = await agree(o, 'before');
    await b.ev(`(document.querySelector('#menu [data-act="settings"]').click(), 1)`);
    await b.waitFor(`document.querySelector('#modal [data-erase]')`, 5000);
    await b.ev(`(document.querySelector('#modal [data-erase]').click(), 1)`);
    await b.waitFor(`!!document.querySelector('#modal [data-backup]')`, 5000);
    await asks(b, /Your 3 photos, 1 video and 3 documents go to Recently deleted, and your folders are removed\. Without this, they stay in your Personal Media Library\./, 'Start over');
    await b.ev(`(document.querySelector('#modal [data-backup]').click(), document.querySelector('#modal [data-library]').click(), document.querySelector('#modal [data-yes]').click(), 1)`);
    await b.waitFor(`document.querySelector('#modal').hidden && !__allmylifeUndo.live().events.some((e) => e.id === ${JSON.stringify(ids.A)})`, 10000);
    expect(/your photos and documents are in Recently deleted/.test(await o.toast()), `it says “${await o.toast()}”`);
    await agree(o, 'after Start over');
    eq(Object.values(o.db().items).every((it) => it.deleted_at), true, 'everything in Recently deleted');
    eq(Object.values(o.db().albums).every((a) => a.deleted_at), true, 'the folders');
    await D.undoPage(b);
    eq((await agree(o, 'after Undo')) === before, true, 'one Undo');
  });
}

// ---------- adding documents to memories ----------
const M = require('../tools/make-documents.cjs');
// Files of "this computer", as the page gets them from a file box: __files[name].
const files = async (b, list) => {
  for (const [name, bytes] of Object.entries(list)) await b.ev(`(() => { const s = atob(${JSON.stringify(Buffer.from(bytes).toString('base64'))}); const a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); (window.__files = window.__files || {})[${JSON.stringify(name)}] = new File([a], ${JSON.stringify(name)}, { lastModified: Date.UTC(2020, 1, 3, 10) }); return 1; })()`);
};
async function attaching() {
  const I = require('./library-import.cjs');
  const { jpeg } = require('./optimize-library.cjs');
  let A;
  let B;
  await onPage('docattach', async (o) => {
    const { b } = o;
    const pdf = (text) => M.pdf({ pages: [{ lines: [text] }], info: { Subject: text } });
    const all = { 'Lease.docx': M.docx({ paras: ['Lease of the flat'], title: 'Lease' }), 'Report.pdf': pdf('Report'), 'Late.pdf': pdf('Late'), 'Lost.pdf': pdf('Lost'), 'Gone.pdf': pdf('Gone'), 'Form.pdf': pdf('Form'), 'Never.pdf': pdf('Never'), 'Scan.jpg': jpeg(31), 'Photo.jpg': jpeg(32), 'Twice.jpg': jpeg(33), 'tool.exe': Buffer.from('MZ not a document at all') };
    await files(b, all);
    const add = (names, ev) => b.ev(`__allmylifeUndo.docs.add(${JSON.stringify([].concat(names))}.map((n) => __files[n]), ${JSON.stringify(ev)})`);
    const names = async (ev) => (await o.docs(ev)).map((d) => d.name);
    // Every id a saved memory names is in the library on the disk, and not absent.
    const sound = async (what) => {
      await o.save();
      const { items } = o.db();
      for (const e of o.disk().events) for (const id of [...(e.docs || []), ...(e.items || [])]) expect(items[id] && !items[id].absent, `${what}: the saved timeline names ${id}, which the library hasn't got`);
      return agreeAll(o, what);
    };
    const agreeAll = async (x, what) => {
      const { a, b: disk } = await both(x);
      // (A file added and in no memory is on the disk only.)
      const absent = new Set(Object.values(x.db().items).filter((i) => i.absent).map((i) => i.id));
      const cut = (s) => JSON.stringify(JSON.parse(s).map((l) => l.filter((i) => !absent.has(i[0]))));
      eq(cut(a) === cut(disk), true, `${what}: the page and the disk`);
    };
    const n = await o.steps();

    // No folder yet: it asks. Cancel adds nothing; another folder can be chosen; one that won't do says why.
    await begin(b, `__allmylifeUndo.docs.add([__files['Lease.docx']], ${JSON.stringify(A)}).then((r) => (window.__got = r))`);
    await asks(b, /Where should your documents be kept\?.*AllMyLife.*Cancel Use this folder/, 'no folder');
    await b.ev(`(document.querySelector('#modal [data-close]').click(), 1)`);
    await done(b);
    eq([await b.ev('__got.cancelled'), await o.steps(), (await o.docs(A)).length], [true, n, 0], 'after Cancel');
    await begin(b, `__allmylifeUndo.docs.add([__files['Lease.docx']], ${JSON.stringify(A)}).then((r) => (window.__got = r))`);
    await asks(b, /Where should/, 'no folder, again');
    const pick = async (dir) => b.ev(`LLLibImport.pickTarget = async () => ({ token: ${JSON.stringify(await I.client(b.port).offer({ dir }))}, dir: ${JSON.stringify(dir)}, ...(${JSON.stringify(dir)}.includes('Bad') ? { problem: 'That folder can’t be used.' } : {}) }); 1`);
    await pick(path.join(o.box, 'Bad'));
    await b.ev(`(document.querySelector('#modal [data-other]').click(), 1)`);
    await b.waitFor(`/can’t be used/.test(document.querySelector('#modal [data-err]').textContent) && document.querySelector('#modal [data-use]').disabled`, 5000);
    await pick(o.pv);
    await b.ev(`(document.querySelector('#modal [data-other]').click(), 1)`);
    await b.waitFor(`!document.querySelector('#modal [data-use]').disabled && document.querySelector('#modal [data-dir]').textContent === ${JSON.stringify(o.pv)}`, 5000);
    await b.ev(`(document.querySelector('#modal [data-use]').click(), 1)`);
    await done(b);
    eq([await names(A), await o.steps(), await b.ev(`document.querySelector('#modal').hidden`)], [['Lease'], n + 1, true], 'the first document');
    await o.says(/Added “Lease” to “The flat”\./);
    await sound('the first document');
    const lease = (await o.live(A)).docs[0];
    eq([o.db().items[lease].kind, fs.existsSync(path.join(o.pv, o.db().items[lease].file.replace(/^pv\//, '')))], ['document', true], 'on the disk');

    // Several at once, one step; what can't be a document is said, with the reason.
    await add(['Report.pdf', 'tool.exe', 'Scan.jpg'], A);
    eq([await names(A), await o.steps()], [['Lease', 'Report', 'Scan'], n + 2], 'three files');
    await o.says(/Added 1 photo and|Added 2 documents to “The flat”\. “tool\.exe” wasn’t added\. AllMyLife can’t keep that kind of file as a document\./);
    const scan = await o.item((await o.live(A)).docs[2]);
    eq([scan.kind, scan.shelf, !!scan.thumb], ['photo', 'doc', true], 'the scan');
    await sound('three files');
    // Undo and Redo, also after a start.
    await D.undoPage(b);
    eq(await names(A), ['Lease'], 'after Undo');
    await sound('after Undo');
    await b.reload();
    await o.ready();
    await D.redoPage(b);
    eq(await names(A), ['Lease', 'Report', 'Scan'], 'Redo after a start');
    await sound('after Redo');
    await files(b, all);

    // The same file again: the library's own is used; in this memory already: said.
    const count = Object.keys(o.db().items).length;
    await add('Lease.docx', B);
    eq([await names(B), (await o.live(B)).docs, Object.keys(o.db().items).length], [['Lease'], [lease], count], 'a file it has already');
    const s = await o.steps();
    await add('Lease.docx', B);
    eq(await o.steps(), s, 'the same again');
    await o.says(/already has that document/);
    // In Recently deleted: it comes back.
    await o.change('Delete it', [['set', lease, 'deleted_at', new Date().toISOString()]]);
    eq([(await names(A)).length, (await names(B)).length], [2, 0], 'deleted');
    await add('Lease.docx', B);
    eq([await names(A), await names(B)], [['Lease', 'Report', 'Scan'], ['Lease']], 'back from Recently deleted, in its places');
    await sound('back from Recently deleted');

    // One of the photos already: with the memory's photos, and it says so. And a document added as a photo.
    // (Added as a photo it would be kept smaller, and that is no stand-in for the exact file.)
    await add('Photo.jpg', A);
    await b.ev(`__allmylifeUndo.docs.moveToPhotos([${JSON.stringify((await o.live(A)).docs.at(-1))}])`);
    await o.save();
    await add('Photo.jpg', B);
    eq([(await b.ev('__allmylifeUndo.pics.shown()'))[B].photos.length, (await names(B)).length], [1, 1], 'a document that is a photo');
    await o.says(/“Photo” is one of your photos already, so it’s with the memory’s photos/);
    const asPhoto = await b.ev(`__allmylifeUndo.docs.addPicture(__files['Scan.jpg'])`);
    await b.ev(`__allmylifeUndo.change((d) => { const e = d.events.find((x) => x.id === ${JSON.stringify(B)}); e.photos = [...(e.photos || []), ${JSON.stringify(asPhoto)}]; }, 'A photo that is a document')`);
    await sound('a photo that is a document');
    eq([await names(B), (await o.live(B)).items.length], [['Lease', 'Scan'], 1], 'a photo that is a document');

    // A form: its list is put with the rest of what was typed, in the form's own step; a cancelled one leaves the file unused.
    const form = await b.ev(`__allmylifeUndo.docs.addOne(__files['Form.pdf'])`);
    eq([form.name, form.known, (await b.ev(`__allmylifeUndo.docs.byId(${JSON.stringify(form.id)})`)).name, await o.item(form.id)], ['Form', false, 'Form', null], 'added for a form');
    await o.save();
    eq([o.db().items[form.id].absent, (o.onDisk(B).docs || []).includes(form.id)], [1, false], 'not in any memory yet');
    const k = await o.steps();
    await b.ev(`__allmylifeUndo.docs.put(${JSON.stringify(B)}, [${JSON.stringify(form.id)}, ${JSON.stringify(lease)}], 'Edit it')`);
    await sound('a form’s list');
    eq([await names(B), await o.steps()], [['Form', 'Lease'], k + 1], 'the form’s list, in its order');
    await D.undoPage(b);
    eq(await names(B), ['Lease', 'Scan'], 'the form undone');
    await sound('the form undone');

    // Late: another memory's change, an Undo asked for and a second file come before the library's answer.
    await hold(b, 'library/stage');
    await b.ev(`window.__one = __allmylifeUndo.docs.add([__files['Late.pdf']], ${JSON.stringify(A)}); 1`);
    await held(b);
    await b.ev(`__allmylifeUndo.save()`);
    eq((o.onDisk(A).docs || []).length, 3, 'the saved memory while the library hasn’t answered');
    await b.ev(`window.__two = __allmylifeUndo.docs.add([__files['Report.pdf']], ${JSON.stringify(B)}); 1`);
    await sleep(500);
    await b.ev('__release()');
    eq(await b.ev('Promise.all([__one, __two]).then((x) => x.map((y) => [y.ids.length, y.failed.length]))'), [[1, 0], [1, 0]], 'what a late answer gives');
    await sound('a late answer');
    eq([await names(A), await names(B)], [['Lease', 'Report', 'Scan', 'Late'], ['Lease', 'Scan', 'Report']], 'after a late answer');
    // The memory is deleted while its file is on the way.
    await o.change('A memory of its own', [['set', lease, 'note', 'n']], `d.events.push({ ...JSON.parse(JSON.stringify(d.events.find((x) => x.id === ${JSON.stringify(A)}))), id: 'shortlived', docs: undefined, items: undefined, title: 'Short' })`);
    await hold(b, 'added?side=doc&name');
    await b.ev(`window.__one = __allmylifeUndo.docs.add([__files['Gone.pdf']], 'shortlived'); 1`);
    await held(b);
    await b.ev(`__allmylifeUndo.change((d) => { d.events = d.events.filter((e) => e.id !== 'shortlived'); }, 'Delete it')`);
    const s2 = await o.steps();
    await b.ev('__release()');
    await b.ev('__one.then(() => 1)');
    eq(await o.steps(), s2, 'a memory deleted meanwhile');
    await o.says(/That memory was deleted meanwhile, so nothing was added/);
    await sound('a memory deleted meanwhile');

    // The library doesn't take it: the memory stays as it was, it says which one and why, and pictures aren't affected.
    await failing(b, 'library/stage');
    await add('Lost.pdf', A);
    await b.ev('__allmylifeUndo.lib.idle()');
    await b.waitFor(`/“Lost” wasn’t added/.test(document.querySelector('#toast').textContent)`, 8000).catch(async () => { throw new Error(`it says “${await o.toast()}”`); });
    await back(b);
    eq([(await names(A)).length, await b.ev('__allmylifeUndo.pics.state().on')], [4, true], 'refused by the library');
    await sound('refused by the library');
    await add('Lost.pdf', A);
    eq((await names(A)).pop(), 'Lost', 'the same file again, once it can');
    await sound('the same file again');
    // The server doesn't answer the upload: said, nothing added.
    await failing(b, 'added?side=doc');
    await add(['Never.pdf', 'Form.pdf'], A);
    await back(b);
    await o.says(/“Never” wasn’t added\. AllMyLife can’t reach its save folder\. Neither was the one after it\.|“Never\.pdf” wasn’t added\. AllMyLife can’t reach its save folder\. Neither was the one after it\./);
    // The folder's drive isn't there.
    fs.renameSync(o.pv, `${o.pv}-away`);
    await add('Never.pdf', A);
    fs.renameSync(`${o.pv}-away`, o.pv);
    await o.says(/Your Photos and Videos folder can’t be reached\. Connect its drive, then try again\./);

    // A photo of a form whose file was one of the documents when it was added, and that was undone since: nobody has it
    // as a document any more, so it is a photo.
    await add('Twice.jpg', A);
    const twice = (await o.live(A)).docs.at(-1);
    await o.save();
    const again = await b.ev(`__allmylifeUndo.docs.addPicture(__files['Twice.jpg'])`);
    eq(again.id, twice, 'the file added as a photo, too');
    await D.undoPage(b);
    await b.ev(`__allmylifeUndo.change((d) => { const e = d.events.find((x) => x.id === ${JSON.stringify(A)}); e.photos = [...(e.photos || []), ${JSON.stringify(again)}]; }, 'As a photo')`);
    await sound('a document undone, then a photo');
    eq([(await o.item(twice)).shelf || null, (await o.live(A)).items.includes(twice), (await o.live(A)).docs.includes(twice)], [null, true, false], 'a document undone, then a photo');

    // Taken out of a memory: in Documents still.
    const report = (await o.docs(A)).find((d) => d.name === 'Report').id;
    eq(await b.ev(`__allmylifeUndo.docs.takeOut(${JSON.stringify(A)}, [${JSON.stringify(report)}])`), 1, 'taken out');
    eq([(await names(A)).includes('Report'), !!(await o.item(report)).deleted_at, (await names(B)).includes('Report')], [false, false, true], 'after taking it out');
    await b.ev(`__allmylifeUndo.docs.attach(${JSON.stringify(A)}, [${JSON.stringify(report)}, 'nosuchdoc'])`);
    eq((await names(A)).pop(), 'Report', 'attached from the library');
    await sound('at the end');
  }, {
    folder: false,
    tweak: (d, ev) => {
      const [a, x] = d.events.filter((e) => e.start && !e.photos?.length && e !== ev);
      [A, B] = [a.id, x.id];
      a.title = 'The flat';
    },
  });
}

// Runs every part, and names all that failed.
async function parts(list) {
  const bad = [];
  for (const [name, fn] of Object.entries(list)) {
    let late;
    const tooLong = new Promise((_, no) => (late = setTimeout(() => no(new Error('no end after a minute')), 60000)));
    await Promise.race([fn(), tooLong]).catch((err) => bad.push(`${name}: ${err.message}`));
    clearTimeout(late);
  }
  expect(!bad.length, bad.join('\n      '));
}
// Another window on the same memories.
async function otherWindow(o, fn) {
  const w = await require('./browser.cjs').open({ port: o.b.port, dataDir: o.dir, attach: true });
  try {
    await w.waitFor('window.__allmylifeUndo && __allmylifeUndo.lib.state().loaded && __allmylifeUndo.pics.state().on', 20000);
    await fn(w);
  } finally {
    await w.close();
  }
}
const rename = (b, id, title) => b.ev(`__allmylifeUndo.change((d) => { d.events.find((x) => x.id === ${JSON.stringify(id)}).title = ${JSON.stringify(title)}; }, ${JSON.stringify(`Rename to ${title}`)})`);

// ---------- added while something else is on its way ----------
async function racing() {
  const E = [];
  await onPage('docrace', async (o) => {
    const { b } = o;
    const NAMES = ['Old', 'Seen', 'First', 'Shared', 'Deleted', 'Undone', 'Own', 'Mine', 'New', 'More', 'No1', 'No2', 'Again', 'Taken'];
    await files(b, Object.fromEntries(NAMES.map((n) => [`${n}.pdf`, M.pdf({ pages: [{ lines: [n] }], info: { Subject: n } })])));
    await files(b, { 'Pic.jpg': require('./optimize-library.cjs').jpeg(41) });
    const J = JSON.stringify;
    const add = (list, ev) => b.ev(`__allmylifeUndo.docs.add(${J([].concat(list))}.map((n) => __files[n + '.pdf']), ${J(ev)})`);
    const one = async (n) => (await b.ev(`__allmylifeUndo.docs.addOne(__files['${n}.pdf'])`)).id; // stored, in no memory yet
    const attach = (ev, ids) => b.ev(`__allmylifeUndo.docs.attach(${J(ev)}, ${J([].concat(ids))})`);
    const names = async (ev) => (await o.docs(ev)).map((d) => d.name);
    const title = async (ev) => (await o.live(ev)).title;
    const labels = async (n) => (await b.ev('__allmylifeUndo.labels()')).slice(-n);
    // Every request with this in its address waits until go(true), or fails from go(false) on until back().
    const wait = (part) => b.ev(`(() => { const real = window.fetch; window.__held = 0; const gate = new Promise((ok) => (window.__go = ok)); window.fetch = (u, x) => (String(u).includes(${J(part)}) ? ((window.__held = 1), gate.then((yes) => { if (!yes) throw new TypeError('Failed to fetch'); return real(u, x); })) : real(u, x)); window.__back = () => { window.fetch = real; }; return 1; })()`);
    const go = async (yes = true) => {
      await b.ev(`__go(${yes}), 1`);
      await b.waitFor('!__allmylifeUndo.lib.state().busy', 15000);
      await back(b);
    };
    const sound = async (what) => {
      await o.save();
      const { items } = o.db();
      const live = await b.ev('__allmylifeUndo.live().events');
      for (const [where, evs] of [['saved', o.disk().events], ['shown', live]]) for (const e of evs) for (const id of e.docs || []) expect(items[id] && !items[id].absent, `${what}: the ${where} timeline names ${id}, which the library hasn’t got`);
      eq(o.disk().events.map((e) => [e.id, e.title, e.docs || []]), live.map((e) => [e.id, e.title, e.docs || []]), `${what}: the page and the disk`);
    };
    const old = await one('Old');
    await attach(E[9], old);
    await sound('at first');

    await parts({
      'a second window between the two saves': async () => {
        await wait('library/stage');
        await b.ev(`(window.__one = __allmylifeUndo.docs.add([__files['Seen.pdf']], ${J(E[0])}), 1)`);
        await held(b);
        await b.ev('__allmylifeUndo.save()'); // (as its timer does a moment later)
        await otherWindow(o, async (w) => {
          await go();
          await b.ev('__one.then(() => 1)');
          await sound('the late answer');
          await rename(w, E[1], 'From the other window');
          await w.waitFor(`!!document.querySelector('[data-keep]')`, 8000).catch(() => { throw new Error('the other window was not told') });
          eq((o.onDisk(E[0]).docs || []).length, 1, 'the document in the saved memory');
        });
      },
      'two for one memory': async () => {
        await wait('library/stage');
        const first = await one('First');
        await attach(E[2], first);
        await held(b);
        await attach(E[2], old);
        await go();
        eq(await names(E[2]), ['First', 'Old'], 'both of them');
        await sound('two for one memory');
        await D.undoPage(b);
        eq(await names(E[2]), ['First'], 'one Undo');
        await D.undoPage(b);
        eq(await names(E[2]), [], 'two');
      },
      'taken out again before the answer': async () => {
        await wait('library/stage');
        const id = await one('Taken');
        await attach(E[2], [id, old]);
        await held(b);
        eq(await b.ev(`__allmylifeUndo.docs.takeOut(${J(E[2])}, [${J(id)}])`), 1, 'taken out');
        await go();
        eq(await names(E[2]), ['Old'], 'the memory');
        await sound('taken out again');
      },
      'one file for two memories, refused': async () => {
        await wait('library/stage');
        const id = await one('Shared');
        await attach(E[3], id);
        await held(b);
        await attach(E[4], id);
        await go(false);
        eq([await names(E[3]), await names(E[4])], [[], []], 'refused');
        await sound('refused for two memories');
        await attach(E[3], id);
        await attach(E[4], id);
        await b.waitFor('!__allmylifeUndo.lib.state().busy', 15000);
        eq([await names(E[3]), await names(E[4])], [['Shared'], ['Shared']], 'asked again');
        await sound('asked again');
      },
      'one file for two memories, the first refused': async () => {
        await b.ev(`(() => { const real = window.fetch; let n = 0; window.__held = 0; window.fetch = (u, x) => { if (!String(u).includes('library/stage') || ++n > 3) return real(u, x); window.__held = 1; return Promise.reject(new TypeError('Failed to fetch')); }; window.__back = () => { window.fetch = real; }; return 1; })()`);
        const id = await one('Again');
        await attach(E[5], id);
        await attach(E[6], id);
        await b.waitFor('!__allmylifeUndo.lib.state().busy', 15000);
        await back(b);
        eq([await names(E[5]), await names(E[6])], [[], ['Again']], 'the second');
        await sound('the first refused');
      },
      'one in Recently deleted, then another': async () => {
        await add('Deleted', E[7]);
        const id = (await o.live(E[7])).docs[0];
        await o.change('Delete it', [['set', id, 'deleted_at', new Date().toISOString()]]);
        await attach(E[7], old);
        await o.change('Restore it', [['set', id, 'deleted_at', null]]);
        eq(await names(E[7]), ['Deleted', 'Old'], 'restored');
        // Refused on its way back from there: its place stays.
        await o.change('Delete it again', [['set', id, 'deleted_at', new Date().toISOString()]]);
        await failing(b, 'library/stage');
        await attach(E[7], id);
        await b.waitFor('!__allmylifeUndo.lib.state().busy', 15000);
        await back(b);
        eq((await o.live(E[7])).docs, [id, old], 'its place');
        await sound('one in Recently deleted');
      },
      'an Undo on its way': async () => {
        await o.change('A note', [['set', old, 'note', 'n']]);
        await o.save();
        await wait('library/stage');
        await b.ev('(__allmylifeUndo.undo(), 1)');
        await held(b);
        const id = await one('Undone');
        await attach(E[8], id);
        await go();
        eq(await names(E[8]), ['Undone'], 'the document added meanwhile');
        await sound('an Undo on its way');
        await D.undoPage(b);
        eq(await names(E[8]), [], 'undone');
        await sound('undone');
      },
      'a commit behind it, then Undo': async () => {
        // The Undo asked for comes after both, in the order they were made.
        await wait('library/stage');
        await attach(E[8], await one('More'));
        await held(b);
        await rename(b, E[10], 'Behind');
        await attach(E[9], await one('Mine'));
        await b.ev('(__allmylifeUndo.undo(), 1)');
        await go();
        eq([await names(E[8]), await title(E[10]), await names(E[9]), await labels(1)], [['More'], 'Behind', ['Old'], ['Rename to Behind']], `only the last is undone (${await o.toast()})`);
        await sound('a commit behind it');
      },
      'each change its own step': async () => {
        const was = [await title(E[10]), await title(E[11])];
        const n = await o.steps();
        await wait('library/stage');
        await attach(E[10], await one('Own'));
        await held(b);
        await rename(b, E[11], 'One');
        await rename(b, E[10], 'Two');
        await go();
        const all = async (what) => {
          eq([await names(E[10]), await title(E[11]), await title(E[10]), await o.steps()], [['Own'], 'One', 'Two', n + 3], what);
          await sound(what);
        };
        await all('all three');
        const down = [];
        for (let i = 0; i < 3; i++) {
          await D.undoPage(b);
          down.push([(await names(E[10])).length, await title(E[11]), await title(E[10])]);
          await sound(`Undo ${i + 1}`);
        }
        eq(down, [[1, 'One', was[0]], [1, was[1], was[0]], [0, was[1], was[0]]], 'undone one by one');
        for (let i = 0; i < 3; i++) await D.redoPage(b);
        await all('and again');
      },
      'a picture on its way': async () => {
        const was = await title(E[1]);
        const pic = await b.ev(`__allmylifeUndo.docs.addPicture(__files['Pic.jpg'])`);
        await wait('library/stage');
        await b.ev(`__allmylifeUndo.change((d) => { const e = d.events.find((x) => x.id === ${J(E[0])}); e.photos = [...(e.photos || []), ${J(pic)}]; }, 'A picture')`);
        await held(b);
        await rename(b, E[1], 'Beside');
        await rename(b, E[0], 'With it');
        await go();
        const now = async () => [((await o.live(E[0])).items || []).length, await title(E[0]), await title(E[1])];
        eq([await now(), await labels(3)], [[1, 'With it', 'Beside'], ['A picture', 'Rename to Beside', 'Rename to With it']], 'all three');
        await sound('a picture on its way');
        const down = [];
        for (let i = 0; i < 3; i++) await D.undoPage(b), down.push(await now());
        eq(down, [[1, 'Memory 0', 'Beside'], [1, 'Memory 0', was], [0, 'Memory 0', was]], 'undone one by one');
        await sound('the picture undone');
      },
      'what it says': async () => {
        const t = await title(E[9]);
        const have = (await o.live(E[9])).docs;
        const r = await add(['Old', 'New'], E[9]);
        const id = (await o.live(E[9])).docs.at(-1);
        eq([r.ids, r.failed], [[...have.slice(0, 1), id], []], 'one it has, and a new one');
        await o.says(new RegExp(`Added “New” to “${t}”\\. “Old” was there already\\.`));
        await failing(b, 'library/stage');
        const no = await add(['Old', 'No1', 'No2'], E[9]);
        await back(b);
        eq([no.ids, no.failed.map((x) => x.name)], [[old], ['No1', 'No2']], 'two refused');
        expect(/save folder/.test(no.failed[0].why), `the reason: ${no.failed[0].why}`);
        await o.says(/2 files weren’t added\. AllMyLife can’t reach its save folder\./);
        const only = await add(['No1'], E[9]);
        eq([only.ids.length, only.failed], [1, []], 'one of them again');
        await sound('what it says');
      },
    });
  }, {
    tweak: (d, ev) => {
      const base = d.events.find((e) => e.start && !e.photos?.length && e !== ev);
      for (let i = 0; i < 12; i++) {
        E[i] = `race${i}`;
        d.events.push({ ...JSON.parse(JSON.stringify(base)), id: E[i], title: `Memory ${i}`, related: [] });
      }
    },
  });
}

// ---------- which side the library has it on ----------
async function sides() {
  const S4 = SCANS.slice(0, 4);
  let A;
  let B;
  await onPage('docsides', async (o) => {
    const { b } = o;
    const J = JSON.stringify;
    const lists = (e) => [e.items || [], e.docs || [], Object.keys(e.itemOwn || {}), Object.keys(e.docOwn || {}), e.coverItem || null];
    const caps = async () => (await o.docs(B)).map((d) => [d.id, d.cap]);
    await o.save();
    const backup = fs.readFileSync(path.join(o.dir, 'allmylife.json'), 'utf8');
    const want = [[S4[1]], [S4[0]], [], [S4[0]], null];
    await parts({
      'another window’s version is kept': async () => {
        await otherWindow(o, async (w) => {
          eq((await b.ev(`__allmylifeUndo.docs.moveToDocs([${J(S4[0])}])`)).moved, 1, 'moved');
          await o.save();
          eq(lists(o.onDisk(B)), want, 'after the move');
          await rename(w, A, 'From the other window');
          await w.waitFor(`!!document.querySelector('[data-keep]')`, 8000);
          await w.ev(`(document.querySelector('[data-keep]').click(), 1)`);
          await w.waitFor(`document.querySelector('#modal').hidden && __allmylifeUndo.lib.state().pending.length === 0`, 5000);
          for (let i = 0; i < 80 && o.onDisk(A).title !== 'From the other window'; i++) await sleep(100);
          eq([o.onDisk(A).title, lists(o.onDisk(B))], ['From the other window', want], 'the version that was kept');
          // Its Undo goes back to before the move was known: the library still says which side.
          await D.undoPage(w);
          await w.ev('__allmylifeUndo.save()');
          eq(lists(o.onDisk(B)), want, 'after its Undo');
        });
        await b.reload();
        await o.ready();
        eq(await caps(), [[S4[0], 'Second caption']], 'after a start');
      },
      'an Undo step from before': async () => {
        // (The history of a window that had it as a picture when its steps were made.)
        await b.ev(`__allmylifeUndo.change((d) => { d.events.find((x) => x.id === ${J(B)}).notes = 'n'; }, 'A note')`);
        await b.ev(`(() => { const s = __allmylifeUndo.history().past.at(-1).diff.lists.events; for (const c of s.ch) for (const i of [1, 2]) { const e = JSON.parse(c[i]); if (e.id !== ${J(B)}) continue; e.items = [...e.docs, ...(e.items || [])]; e.itemOwn = e.docOwn; delete e.docs; delete e.docOwn; c[i] = JSON.stringify(e); } return 1; })()`);
        await D.undoPage(b);
        eq([(await o.live(B)).notes, await caps()], ['', [[S4[0], 'Second caption']]], 'undone');
        await D.redoPage(b);
        eq([(await o.live(B)).notes, await caps()], ['n', [[S4[0], 'Second caption']]], 'and again');
        await agree(o, 'an Undo step from before');
      },
      'a backup from before the move': async () => {
        await b.ev(`(() => { const i = document.querySelector('#importFile'); const d = new DataTransfer(); d.items.add(new File([${J(backup)}], 'allmylife.json')); i.files = d.files; i.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
        await asks(b, /Replace your timeline with this backup\?/, 'the backup');
        await b.ev(`(document.querySelector('#modal [data-yes]').click(), 1)`);
        await o.says(/Backup restored/);
        await agree(o, 'the backup');
        eq([await caps(), lists(o.onDisk(B))], [[[S4[0], 'Second caption']], want], 'its memory');
        await D.undoPage(b);
        eq([(await o.live(B)).notes, await caps()], ['n', [[S4[0], 'Second caption']]], 'the backup undone');
        await agree(o, 'the backup undone');
      },
      'two copies of one day': async () => {
        await o.save();
        await b.stopServer();
        const file = path.join(o.dir, 'allmylife.json');
        const d = JSON.parse(fs.readFileSync(file, 'utf8'));
        const day = (id, more) => ({ id, layerId: 'l_days', title: 'Untitled', start: '2020-05-01', end: '', notes: '', links: [], people: [], tags: [], related: [], place: null, photosDay: '2020-05-01', ...more });
        d.events.push(day('d1', { items: [S4[0]], notes: 'x' }), day('d2', { docs: [S4[0]], docOwn: { [S4[0]]: { cap: 'On the day' } } }));
        fs.writeFileSync(file, JSON.stringify(d));
        await b.startServer();
        await b.reload();
        await o.ready();
        eq(lists(await o.live('d1')), [[], [S4[0]], [], [S4[0]], null], 'the day');
        eq((await o.docs('d1')).map((x) => x.cap), ['On the day'], 'its caption');
        await rename(b, A, 'Saved again');
        await agree(o, 'two copies of one day');
      },
      'a post gets the photo while it is moved': async () => {
        const n = await o.steps();
        await hold(b, 'library/stage');
        await b.ev(`(window.__one = __allmylifeUndo.docs.moveToDocs(${J([S4[2], S4[3]])}), 1)`);
        await held(b);
        await b.ev(`__allmylifeUndo.change((d) => { const e = d.events.find((x) => x.id === 'fbday'); e.photos = [...e.photos, ${J(rec(S4[2]))}]; e.posts[0].photos = [...e.posts[0].photos, 'r${S4[2]}']; }, 'Into the post')`);
        await b.ev('__release()');
        const r = await b.ev('__one');
        eq([r.moved, r.stayed.post], [1, 1], 'moved and stayed');
        const e = await o.live('fbday');
        eq([e.posts[0].items.includes(S4[2]), e.items.includes(S4[2]), (await o.item(S4[2])).shelf || null, (await o.item(S4[3])).shelf], [true, true, null, 'doc'], 'the post');
        eq(await o.steps(), n + 2, 'steps');
        await agree(o, 'a post gets the photo');
      },
      'Check library': async () => {
        // One that was stored and never kept: a memory that names it all the same has nothing to show.
        await files(b, { 'Never.pdf': M.pdf({ pages: [{ lines: ['Never'] }] }) });
        const id = (await b.ev(`__allmylifeUndo.docs.addOne(__files['Never.pdf'])`)).id;
        await b.reload();
        await o.ready();
        eq((await o.item(id)).absent, 1, 'not the library’s');
        await b.ev(`__allmylifeUndo.change((d) => { d.events.find((x) => x.id === ${J(A)}).docs = [${J(id)}]; }, 'A broken one')`);
        await o.change('In Recently deleted', [['set', S4[0], 'deleted_at', new Date().toISOString()]]);
        await b.ev('LLPhotos.open(), 1');
        await b.waitFor(`!!document.querySelector('[data-pw-check]')`, 5000);
        await b.ev(`(document.querySelector('[data-pw-check]').click(), 1)`);
        await b.waitFor(`/files/.test(document.querySelector('#modal [data-report]').innerText) && !/Checking/.test(document.querySelector('#modal [data-report]').innerText)`, 15000);
        await asks(b, /1 picture or document can’t be found in your library/, 'what it says');
      },
    });
  }, {
    before: (dir) => putScans(dir, S4),
    tweak: (d, ev) => {
      const more = d.events.filter((e) => e.start && !e.photos?.length && e !== ev);
      [A, B] = [more[0].id, more[1].id];
      more[0].photos = [rec(S4[0], { cap: 'First caption' })];
      more[1].photos = [rec(S4[0], { cap: 'Second caption' }), rec(S4[1])];
      more[1].notes = '';
      ev.photos = [rec(S4[2]), rec(S4[3])];
      ev.cover = null;
      d.layers.push({ id: 'l_days', name: 'Photos', color: '#3f7d78', icon: '', kind: 'moment' });
      d.settings.photosLayer = 'l_days';
      d.layers.push({ id: 'l_fb', name: 'Facebook', color: '#3f7d78', icon: '', kind: 'moment', from: 'facebook:posts' });
      d.events.push({ id: 'fbday', layerId: 'l_fb', title: 'A day out', start: '2018-03-02', end: '', notes: '', links: [], people: [], tags: [], related: [], place: null, source: { kind: 'facebook', part: 'posts', day: '2018-03-02', pics: true }, photos: [rec('pa000002')], cover: 'rpa000002', posts: [{ id: 'p1', text: 'Hello', photos: ['rpa000002'] }] });
    },
  });
}

// ---------- changed in its own program ----------
async function looking() {
  let A;
  await onPage('docfocus', async (o) => {
    const { b } = o;
    await b.ev(`(() => { const real = window.fetch; window.__asked = 0; window.fetch = (u, x) => { if (String(u).includes('keep/docs')) window.__asked++; return real(u, x); }; return 1; })()`);
    const focus = () => b.ev(`(window.dispatchEvent(new Event('focus')), 1)`);
    const asked = () => b.ev('__asked');
    await focus();
    await sleep(500);
    eq(await asked(), 0, 'asked without documents');
    const version = (n) => M.pdf({ pages: Array.from({ length: n }, (_, i) => ({ lines: [`Page ${i + 1} of ${n}`] })) });
    await files(b, { 'Letter.pdf': version(1) });
    await b.ev(`__allmylifeUndo.docs.add([__files['Letter.pdf']], ${JSON.stringify(A)}).then(() => 1)`);
    await o.save();
    const id = (await o.live(A)).docs[0];
    const at = path.join(o.pv, (await o.item(id)).file.replace(/^pv\//, ''));
    const steps = await o.steps();
    const edit = (n) => {
      fs.writeFileSync(at, version(n));
      const now = new Date(Date.now() + n * 2000);
      fs.utimesSync(at, now, now);
      return fs.statSync(at).size;
    };
    // Looked at again: the new size and the moment of the change are in the page, and it is no Undo step.
    let size = edit(2);
    await focus();
    await b.waitFor(`__allmylifeUndo.lib.item('${id}').bytes === ${size}`, 12000).catch(() => { throw new Error('the change was not noticed'); });
    const first = (await o.docs(A))[0];
    eq([!!first.edited_at, !!first.pages, await o.steps()], [true, false, steps], 'after the first change');
    // The answer is late: looked at several times meanwhile asks once; a change of the person's in between stays.
    size = edit(3);
    const n = await asked();
    await hold(b, 'keep/docs');
    await focus();
    await held(b);
    await focus();
    await focus();
    await o.change('A note', [['set', id, 'note', 'Signed']]);
    await b.ev('__release()');
    await b.waitFor(`__allmylifeUndo.lib.item('${id}').bytes === ${size}`, 12000);
    // (Looked at again meanwhile, however often: asked once more when the answer is there.)
    await b.waitFor(`__asked === ${n + 2}`, 5000).catch(() => {});
    eq([(await o.docs(A))[0].note, await asked(), (await o.docs(A))[0].edited_at > first.edited_at], ['Signed', n + 2, true], 'a late answer');
    await agree(o, 'after a late answer');
    await D.undoPage(b);
    eq([(await o.docs(A))[0].note || null, (await o.docs(A))[0].bytes], [null, size], 'Undo of the note leaves the changed file');
    // Saved again after the server passed it, and looked at while its answer is still on the way: that is noticed as well.
    await b.ev(`(() => { const real = window.fetch; window.__late = 0; window.fetch = (u, x) => { if (!String(u).includes('keep/docs')) return real(u, x); window.fetch = real; return real(u, x).then((r) => { window.__late = 1; return new Promise((ok) => { window.__go = () => ok(r); }); }); }; return 1; })()`);
    await focus();
    await b.waitFor('window.__late === 1', 12000);
    size = edit(6);
    await focus();
    await b.ev('(__go(), 1)');
    await b.waitFor(`__allmylifeUndo.lib.item('${id}').bytes === ${size}`, 12000).catch(() => { throw new Error('a change saved while the server was looking was not noticed'); });
    // No answer: nothing is said and nothing breaks; the next look notices it.
    size = edit(4);
    await failing(b, 'keep/docs');
    await focus();
    await sleep(500);
    await back(b);
    await focus();
    await b.waitFor(`__allmylifeUndo.lib.item('${id}').bytes === ${size}`, 12000);
    // The server noticed it, and its answer got lost: the next look says nothing new, and the page reads it all the same.
    size = edit(5);
    await b.ev(`(() => { const real = window.fetch; window.__lost = 0; window.fetch = (u, x) => real(u, x).then((r) => { if (!String(u).includes('keep/docs')) return r; window.fetch = real; window.__lost = 1; throw new TypeError('Failed to fetch'); }); return 1; })()`);
    await focus();
    await b.waitFor('window.__lost === 1', 12000);
    expect((await o.docs(A))[0].bytes !== size, 'the page knows the change already');
    await focus();
    await b.waitFor(`__allmylifeUndo.lib.item('${id}').bytes === ${size}`, 12000).catch(() => { throw new Error('a change whose answer got lost was never read') });
  }, {
    tweak: (d, ev) => (A = d.events.find((e) => e.start && !e.photos?.length && e !== ev).id),
  });
}

// ---------- Around this time ----------
async function around() {
  const mk = (id, start, end, more) => ({ id, layerId: 'l_a', title: id, start, end: end || '', notes: '', links: [], people: [], tags: [], related: [], place: null, ...more });
  await onPage('docaround', async (o) => {
    const { b } = o;
    const at = (t, w, opts) => b.ev(`__allmylifeUndo.docs.around(${t}, ${w}, ${JSON.stringify(opts || {})})`);
    const t = Date.UTC(2015, 5, 15);
    const r = await at(t, 800, { ids: ['mine', 'farmine', 'hiddenmine'], rows: 8 });
    eq(r.items.map((x) => x.id).sort(), ['bold', 'hiddenmine', 'job', 'mine', 'near'].sort(), 'what it shows');
    eq([r.items.slice(0, 2).map((x) => [x.id, x.own]).sort(), r.outside, r.more], [[['hiddenmine', true], ['mine', true]], ['farmine'], 0], 'the document’s own first');
    eq(r.chapters.map((c) => [c.id, c.row]), [['c1', 0], ['c2', 1]], 'the chapters');
    const mid = (r.range.start + r.range.end) / 2;
    eq([Math.abs(mid - t) < 2, r.items.find((x) => x.id === 'job').x0, r.items.find((x) => x.id === 'near').when], [true, 0, '20 Jun 2015'], 'the middle, one that began before, a date');
    expect(!/<b>/.test(r.svg) && /2014/.test(r.svg) && /class="ar-when" x1="400"/.test(r.svg), 'the drawing: names, years, the moment');
    // Nothing overlaps: drawn for real, every name and shape of a row beside the next, all inside.
    for (const w of [260, 420, 800]) {
      const bad = await b.ev(`(() => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;left:0;top:0;z-index:9999'; d.innerHTML = __allmylifeUndo.docs.around(${t}, ${w}, { ids: ['mine'], rows: 3 }).svg; document.body.append(d); const box = d.firstChild.getBoundingClientRect(); const g = [...d.querySelectorAll('[data-around-ev]')].map((x) => x.getBoundingClientRect()); const out = []; g.forEach((p, i) => { if (p.left < box.left - 6 || p.right > box.right + 6 || p.bottom > box.bottom + 1) out.push('outside ' + i); g.forEach((q, k) => { if (k > i && Math.abs(p.top - q.top) < 8 && p.left < q.right && q.left < p.right) out.push(i + ' over ' + k); }); }); d.remove(); return { out, n: g.length }; })()`);
      expect(!bad.out.length && bad.n > 0, `${w} px wide: ${bad.out.join(', ')} (${bad.n} memories)`);
    }
    // No room for all: how many more there are, and its own always there.
    const few = await at(t, 300, { ids: ['mine'], rows: 1 });
    eq([few.items[0].id, few.items.length + few.more], ['mine', 4], 'one row');
    // Only a year, or a month: a band of that length, in the middle.
    const y = await at('null', 800, { part: '2015' });
    expect(/<rect class="ar-when"/.test(y.svg) && Math.abs((y.range.start + y.range.end) / 2 - Date.UTC(2015, 6, 2, 12)) < 1000, 'only the year');
    const m = await at('null', 800, { part: '2015-12' });
    expect(Math.abs((m.range.start + m.range.end) / 2 - Date.UTC(2015, 11, 16, 12)) < 1000, 'only the month');
    // Without a date: nothing. In years without anything: an empty one, no error.
    eq([await at('NaN', 800), await at('Infinity', 800)], [null, null], 'without a date');
    const none = await at(Date.UTC(1950, 0, 1), 800);
    eq([none.items, none.chapters, none.more], [[], [], 0], 'years without anything');
  }, {
    folder: false,
    tweak: (d) => {
      d.layers = [{ id: 'l_a', name: 'Life', color: '#3f7d78', icon: '', kind: 'both' }, { id: 'l_h', name: 'Hidden', color: '#884422', icon: '', kind: 'both', hidden: true }, { id: 'l_c', name: 'Countries', color: '#884422', icon: '', kind: 'both', places: 'country' }];
      d.chapters = [{ id: 'c1', name: 'Studies', start: '2010-01-01', end: '2014-06-01', color: '#aa5500' }, { id: 'c2', name: 'Beirut', start: '2014-01-01', end: '2020-01-01', color: '#0055aa' }, { id: 'c3', name: 'Later', start: '2021-01-01', end: '2023-01-01', color: '#0055aa' }];
      d.people = [];
      d.events = [
        mk('job', '2009-01-01', '2016-01-01'), mk('near', '2015-06-20'), mk('mine', '2014-02-01'), mk('farmine', '2001-02-01'), mk('hiddenmine', '2016-02-01', '', { layerId: 'l_h' }), mk('bold', '2016-03-01', '', { title: '<b>bold' }),
        mk('hidden', '2015-06-01', '', { layerId: 'l_h' }), mk('country', '2012-01-01', '2020-01-01', { layerId: 'l_c' }), mk('faraway', '2019-01-01'), mk('nodate', ''),
        mk('fb', '2015-06-02', '', { source: { kind: 'facebook', part: 'posts', day: '2015-06-02' }, posts: [{ id: 'p', text: 'x' }] }),
      ];
    },
  });
}

module.exports = { data, move, folders, deleting, starting, attaching, racing, sides, looking, around };
