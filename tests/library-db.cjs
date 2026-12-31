/*
 * The photo library's foundations (docs/plans/photo-library-foundations.md, "Tests that prove it" 1 to 9).
 * Every check uses a temp data folder; the browser ones use headless Edge through tests/browser.cjs.
 *   npm test -- --only libundo     1. a change, Undo and Redo spanning both stores, in the app, after a restart too
 *   npm test -- --only libcrash    2. a crash at each step of a save, then start: both stores agree
 *   npm test -- --only libwindows  3. two windows: a staged change is private; a conflict and both answers
 *   npm test -- --only libbeacon   4. the closing beacon carries a library change that survives
 *   npm test -- --only libimport   5. an import changes an item: an older Undo on it is refused, the history kept
 *   npm test -- --only libconvert  6. the one-time conversion of a 2.13.1 timeline: a mismatch saves nothing, re-imports
 *                                     add nothing, 2.13.1 then edits and cleans up the converted folder; nothing is lost
 *   npm test -- --only libforeign  7. a missing or foreign database is never replaced silently
 *   npm test -- --only librestore  8. backup zip and restore round trip, Undo of the restore, a crash mid-restore
 *   npm test -- --only libstall    9. the main process never stalls over 30 ms (bulk change, full load, daily copy)
 * Also run here: the empty-Recently-deleted rule, the read-only clean-up report and the Photos-layer markers.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const VERSION = require('../package.json').version;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function expect(cond, msg) {
  if (!cond) throw new Error(msg);
}
const tmpDir = (name) => fs.mkdtempSync(path.join(os.tmpdir(), `allmylife-test-${name}-`));
const rm = (dir) => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });

// Three photos and a video in memories (files of a few bytes: the library only reads their names here).
const PICS = ['pa000001', 'pa000002', 'pa000003'];
const VID = 'va000001';
function seedTimeline(tweak) {
  const d = JSON.parse(fs.readFileSync(path.join(ROOT, 'demo/demo-timeline.json'), 'utf8'));
  d.settings = { ...d.settings, tourDone: true, seenVersion: VERSION };
  const ev = d.events.find((e) => e.start && e.layerId) || d.events[0];
  ev.photos = PICS.map((id, i) => ({ id: `ph${i}`, file: `${id}.jpg`, thumb: `${id}.thumb.jpg`, w: 800, h: 600 }));
  ev.videos = [{ id: 'vid0', file: `${VID}.mp4`, poster: `${VID}.thumb.jpg`, w: 640, h: 360, dur: 4.5, size: 1234 }];
  if (tweak) tweak(d, ev);
  return d;
}
function seedDir(name, tweak) {
  const dir = tmpDir(name);
  const d = seedTimeline(tweak);
  fs.writeFileSync(path.join(dir, 'allmylife.json'), JSON.stringify(d));
  fs.mkdirSync(path.join(dir, 'photos'), { recursive: true });
  for (const id of PICS) for (const n of [`${id}.jpg`, `${id}.thumb.jpg`]) fs.writeFileSync(path.join(dir, 'photos', n), 'x');
  for (const n of [`${VID}.mp4`, `${VID}.thumb.jpg`]) fs.writeFileSync(path.join(dir, 'photos', n), 'x');
  return dir;
}
// The library on disk, read directly (read-only), for comparing with what the page holds.
function readDb(dir) {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(path.join(dir, 'library.db'), { readOnly: true });
  try {
    db.exec('PRAGMA busy_timeout = 3000');
    const items = {};
    for (const r of db.prepare('SELECT * FROM items ORDER BY id').all()) items[r.id] = { ...r, tags: [], people: [], albums: {} };
    for (const r of db.prepare('SELECT * FROM tags ORDER BY tag').all()) items[r.item_id] && items[r.item_id].tags.push(r.tag);
    if (db.prepare("SELECT 1 x FROM sqlite_master WHERE name = 'people'").get()) for (const r of db.prepare('SELECT * FROM people ORDER BY person_id').all()) items[r.item_id] && items[r.item_id].people.push(r.person_id);
    for (const r of db.prepare('SELECT * FROM album_items ORDER BY origin').all()) {
      const it = items[r.item_id];
      if (it) (it.albums[r.album_id] = it.albums[r.album_id] || []).push(r.origin);
    }
    const albums = Object.fromEntries(db.prepare('SELECT * FROM albums').all().map((r) => [r.id, r]));
    const meta = Object.fromEntries(db.prepare('SELECT key, value FROM meta').all().map((r) => [r.key, r.value]));
    const staged = db.prepare('SELECT id FROM staged').all().map((r) => r.id);
    const commits = db.prepare('SELECT id, state FROM commits').all();
    return { items, albums, meta, staged, commits };
  } finally {
    db.close();
  }
}
const libOf = (it) => (it ? { caption: it.caption ?? null, tags: [...it.tags].sort(), albums: it.albums, by: it.last_by ?? it.by ?? null, taken: it.taken ?? null } : null);
const savedFile = (dir, f = 'allmylife.json') => {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  } catch {
    return null;
  }
};
async function waitFor(test, what, ms = 8000) {
  const end = Date.now() + ms;
  for (;;) {
    let v;
    try {
      v = await test();
    } catch {}
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
    await sleep(100);
  }
}

// The page's state: the timeline (sorted keys, no save stamp) and the library copy's items.
const STATE = `(() => {
  const sort = (v) => Array.isArray(v) ? v.map(sort) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sort(v[k])])) : v;
  const L = __allmylifeUndo.lib;
  const items = ${JSON.stringify([...PICS, VID])}.map((id) => { const it = L.item(id); return it && { caption: it.caption, tags: it.tags, albums: it.albums }; });
  return JSON.stringify(sort({ timeline: { ...__allmylifeUndo.data(), updatedAt: '' }, items }));
})()`;
const LIB_READY = `window.__allmylifeUndo && __allmylifeUndo.lib && __allmylifeUndo.lib.state().loaded && __allmylifeUndo.lib.state().items === 4`;

// The page's items and the database agree (captions, tags, albums, who changed them last).
async function sameAsDb(b, dir, what) {
  await b.ev('__allmylifeUndo.save()');
  const db = readDb(dir);
  for (const id of [...PICS, VID]) {
    const page = await b.ev(`__allmylifeUndo.lib.item(${JSON.stringify(id)})`);
    const a = JSON.stringify(libOf(page));
    const c = JSON.stringify(libOf(db.items[id]));
    expect(a === c, `${what}: the page and the database disagree on ${id}: page ${a}, database ${c}`);
  }
  expect(!db.commits.length, `${what}: commits left unsettled: ${JSON.stringify(db.commits)}`);
  return db;
}

// ---------- 1. Undo spanning both stores ----------
async function undoBoth() {
  const browser = require('./browser.cjs');
  const dir = seedDir('libundo');
  const b = await browser.open({ dataDir: dir, width: 1400, height: 900 });
  try {
    await b.waitFor(LIB_READY, 12000).catch(() => { throw new Error('the library did not load in the page'); });
    const db0 = readDb(dir);
    expect(Object.keys(db0.items).length === 4 && db0.items.pa000001.file === 'photos/pa000001.jpg' && db0.items.va000001.kind === 'video' && db0.items.va000001.secs === 4.5, `the pictures in memories did not become library items: ${JSON.stringify(db0.items).slice(0, 300)}`);
    const state = () => b.ev(STATE);
    const states = [await state()];
    const lib = (label, ops, timeline, group) => b.ev(`__allmylifeUndo.lib.change(${JSON.stringify(label)}, ${JSON.stringify(ops)}, { ${timeline ? `timeline: (d) => { ${timeline} },` : ''} ${group ? `group: ${JSON.stringify(group)}` : ''} })`);
    // 1. Both stores in one step.
    expect(await lib('Caption a photo', [['set', 'pa000001', 'caption', 'At the lake']], 'd.events[0].title = "Lake day";'), 'the first library change was refused');
    states.push(await state());
    // 2. The library alone (an album made and a photo put in it): a real step.
    expect(await lib('Make an album', [['albumrec', 'alsummer', { name: 'Summer' }], ['album', 'pa000002', 'alsummer', true], ['album', 'pa000001', 'alsummer', true]]), 'the album change was refused');
    states.push(await state());
    // 3. The timeline alone.
    await b.ev(`__allmylifeUndo.change((d) => { d.events[1].title = 'Renamed'; }, 'Rename'); 1`);
    states.push(await state());
    // 4. A form typed into: three changes, one step, library and timeline together.
    for (const t of ['B', 'Be', 'Bee']) await lib('Edit a photo', [['set', 'pa000002', 'caption', t]], `d.events[2].title = ${JSON.stringify(t)};`, 'form-x');
    states.push(await state());
    // 5. Tags on several pictures, and a caption the first step set changed again.
    expect(await lib('Tag photos', [['tag', 'pa000001', 'summer', true], ['tag', 'pa000003', 'summer', true], ['tag', VID, 'summer', true], ['set', 'pa000001', 'caption', 'At the lake, later']]), 'the tags were refused');
    states.push(await state());
    const n = states.length - 1;
    const st = await b.ev('__allmylifeUndo.steps()');
    expect(st.past === n, `expected ${n} undo steps, found ${st.past} (${JSON.stringify(await b.ev('__allmylifeUndo.labels()'))})`);
    await sameAsDb(b, dir, 'after five changes');
    const file = savedFile(dir);
    const pageState = await b.ev('__allmylifeUndo.lib.state()');
    expect(file.libraryId === pageState.id && file.libraryId === readDb(dir).meta.libraryId, `the timeline does not name its library: ${file.libraryId} / ${pageState.id}`);
    expect(Array.isArray(file.libCommits) && file.libCommits.length === pageState.commits.length && !pageState.pending.length, `libCommits are not all saved: ${JSON.stringify(file.libCommits)} / ${JSON.stringify(pageState)}`);
    expect(JSON.stringify(file.keptPhotos) === JSON.stringify([...PICS.flatMap((id) => [`${id}.jpg`, `${id}.thumb.jpg`]), `${VID}.mp4`, `${VID}.thumb.jpg`].sort()), `keptPhotos should name every photos/ file the library holds: ${JSON.stringify(file.keptPhotos)}`);
    expect(!('keptPhotos' in (await b.ev('__allmylifeUndo.data()'))), 'keptPhotos found its way into the timeline data (and so into Undo)');
    // Undo everything, step by step: both stores go back each time.
    for (let i = n - 1; i >= 0; i--) {
      await b.ev('Promise.resolve(__allmylifeUndo.undo()).then(() => 1)');
      expect((await state()) === states[i], `undo did not bring back the state before step ${i + 1}`);
    }
    const back = await sameAsDb(b, dir, 'after undoing everything');
    for (const id of PICS) expect(back.items[id].caption === null && !back.items[id].tags.length && !Object.keys(back.items[id].albums).length, `undo left ${id} changed in the database: ${JSON.stringify(libOf(back.items[id]))}`);
    expect(!back.albums.alsummer || back.albums.alsummer.absent === 1, 'undoing the album left the album in the database');
    for (let i = 1; i <= n; i++) {
      await b.ev('Promise.resolve(__allmylifeUndo.redo()).then(() => 1)');
      expect((await state()) === states[i], `redo did not bring back the state after step ${i}`);
    }
    await sameAsDb(b, dir, 'after redoing everything');
    // The history is version 3 now (3.0.0, which reads 1 and 2, starts a fresh one instead of undoing half a step).
    const hist = await waitFor(() => { const h = savedFile(dir, 'undo-history.json'); return h && h.past.length === n && h; }, 'the undo history was not saved');
    expect(hist.version === 3 && hist.past.some((e) => e.diff.lib), `the history should be version 3 with library steps: version ${hist.version}`);
    // Closing AllMyLife and starting it again (the server too): Undo carries on across both stores.
    await b.stopServer();
    await b.startServer();
    await b.reload();
    await b.waitFor(`${LIB_READY} && __allmylifeUndo.steps().past === ${n}`, 12000).catch(() => { throw new Error('Undo or the library was forgotten after a restart'); });
    expect((await state()) === states[n], 'after a restart the page does not show the same timeline and library');
    await b.ev('Promise.resolve(__allmylifeUndo.undo()).then(() => 1)');
    expect((await state()) === states[n - 1], 'undo after a restart did not bring back the right state');
    await b.ev('Promise.resolve(__allmylifeUndo.undo()).then(() => 1)');
    expect((await state()) === states[n - 2], 'a second undo after a restart did not bring back the right state');
    await sameAsDb(b, dir, 'after undoing across a restart');
    await b.ev('Promise.resolve(__allmylifeUndo.redo()).then(() => 1)');
    expect((await state()) === states[n - 1], 'redo after a restart did not work');
    await sameAsDb(b, dir, 'after redoing across a restart');
    expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ').slice(0, 400)}`);
  } finally {
    await b.close();
    rm(dir);
  }
}

// ---------- servers and requests, for the checks that need no page ----------
function request(port, method, p, { body, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const data = body == null ? null : Buffer.isBuffer(body) ? body : Buffer.from(body);
    // (A connection of its own: a kept one is closed by the server while a check is busy for more than 5 s.)
    const req = http.request({ host: '127.0.0.1', port, method, path: p, agent: false, headers: { Host: `localhost:${port}`, ...(data ? { 'Content-Type': 'application/json', 'Content-Length': data.length } : {}), ...headers } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('error', reject); // (cut off in the middle)
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        resolve({ status: res.statusCode, headers: res.headers, buf, body: buf.toString('utf8') });
      });
    });
    req.on('error', reject);
    req.end(data || undefined);
  });
}
const freePort = () => new Promise((resolve) => {
  const s = require('net').createServer();
  s.listen(0, '127.0.0.1', () => {
    const { port } = s.address();
    s.close(() => resolve(port));
  });
});
// A server of its own on folder dir (test hooks on). { port, stop(), dead, out() }
async function startServer(dir, { env = {}, root = ROOT, port, tick = null } = {}) {
  port = port || (await freePort());
  const child = spawn(process.execPath, [...(tick ? ['--require', tick] : []), path.join(root, 'server.js')], { env: { ...process.env, ALLMYLIFE_TEST_HOOKS: '1', ...env, ALLMYLIFE_PORT: String(port), ALLMYLIFE_DATA_DIR: dir }, stdio: 'pipe', windowsHide: true });
  child.stdin.on('error', () => {});
  let out = '';
  let err = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (err += d));
  const dead = new Promise((r) => child.once('exit', r));
  let gone = false;
  dead.then(() => (gone = true));
  const up = await waitFor(() => (gone ? 'stopped' : out.includes('AllMyLife is running') && 'up'), 'the server did not start', 60000);
  if (up === 'stopped') throw new Error(`the server stopped at start: ${out} ${err}`);
  const stop = async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await dead;
  };
  return { child, port, stop, dead, out: () => out, err: () => err, clearErr: () => (err = '') };
}
const putTimeline = (port, d, base, extra = {}) => request(port, 'PUT', '/api/data', { body: JSON.stringify(d), headers: { 'X-AllMyLife-Base': base ?? '', ...extra } });
const stageHttp = async (port, id, ops, more = {}) => JSON.parse((await request(port, 'POST', '/api/library/stage', { body: JSON.stringify({ id, ops, ...more }) })).body);
const testOp = async (port, op, args) => {
  const r = await request(port, 'POST', '/api/library/test', { body: JSON.stringify({ op, args }) });
  expect(r.status === 200, `the test route answered ${r.status} ${r.body}`);
  return JSON.parse(r.body);
};
// One file out of a .zip AllMyLife wrote (stored or deflated).
function zipFile(buf, name) {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  let p = buf.readUInt32LE(eocd + 16);
  for (let i = 0, n = buf.readUInt16LE(eocd + 10); i < n; i++) {
    const nl = buf.readUInt16LE(p + 28);
    const el = buf.readUInt16LE(p + 30);
    const cl = buf.readUInt16LE(p + 32);
    const entry = buf.toString('utf8', p + 46, p + 46 + nl);
    if (entry === name) {
      const method = buf.readUInt16LE(p + 10);
      const size = buf.readUInt32LE(p + 20);
      const at = buf.readUInt32LE(p + 42);
      const start = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28);
      const raw = buf.subarray(start, start + size);
      return method === 8 ? require('zlib').inflateRawSync(raw) : raw;
    }
    p += 46 + nl + el + cl;
  }
  return null;
}
const pageReady = (b, n = 4) => b.waitFor(`window.__allmylifeUndo && __allmylifeUndo.lib && __allmylifeUndo.lib.state().loaded && __allmylifeUndo.lib.state().items === ${n}`, 15000).catch(() => { throw new Error('the library did not load in the page'); });
const libChange = (b, label, ops, timeline) => b.ev(`__allmylifeUndo.lib.change(${JSON.stringify(label)}, ${JSON.stringify(ops)}${timeline ? `, { timeline: (d) => { ${timeline} } }` : ''})`);
const pageItem = (b, id) => b.ev(`__allmylifeUndo.lib.item(${JSON.stringify(id)})`);
const undoPage = (b) => b.ev('Promise.resolve(__allmylifeUndo.undo()).then((x) => x === undefined ? null : x)');
const redoPage = (b) => b.ev('Promise.resolve(__allmylifeUndo.redo()).then((x) => x === undefined ? null : x)');
const toastText = (b) => b.ev(`(document.querySelector('#toast') || {}).textContent || ''`);

// "Load the latest" reloads a page that still has unsaved changes, so the browser asks "Leave site?"
// first (its own box: in the desktop app the window answers it). Clicked here, and that box accepted.
async function loadLatest(b) {
  await b.ev(`setTimeout(() => document.querySelector('[data-reload]').click(), 0); 1`);
  for (let i = 0; i < 50; i++) {
    await sleep(100);
    try {
      await b.cdp('Page.handleJavaScriptDialog', { accept: true });
      break;
    } catch {}
  }
  await sleep(500);
  await b.waitFor('document.readyState === "complete" && !!document.querySelector("#addBtn")', 10000);
}

// ---------- 2. a crash at each step of a save ----------
async function crashSteps() {
  for (const step of ['prepared', 'swapped', 'done']) {
    const dir = seedDir('libcrash');
    let s = await startServer(dir, { env: { ALLMYLIFE_TEST_CRASH: step } });
    try {
      const tl = JSON.parse((await request(s.port, 'GET', '/api/data')).body);
      const libraryId = readDb(dir).meta.libraryId;
      const st = await stageHttp(s.port, 'c1', [['set', 'pa000001', 'caption', 'Before the crash'], ['tag', 'pa000002', 'beach', true]]);
      expect(st.ok, `${step}: the change was not staged: ${JSON.stringify(st)}`);
      const body = { ...tl, updatedAt: 'after-crash', libraryId, libCommits: ['c1'] };
      await putTimeline(s.port, body, tl.updatedAt).catch(() => null); // the server dies on the way
      await s.dead;
      const disk = savedFile(dir);
      expect(disk, `${step}: the timeline on disk can't be read after the crash`);
      const listed = (disk.libCommits || []).includes('c1');
      expect(listed === (step !== 'prepared'), `${step}: the timeline on disk ${listed ? 'lists' : 'does not list'} the change`);
      s = await startServer(dir);
      let db = readDb(dir);
      const applied = (d) => d.items.pa000001.caption === 'Before the crash' && d.items.pa000002.tags.includes('beach');
      const clean = (d) => d.items.pa000001.caption === null && !d.items.pa000002.tags.length;
      expect(!db.commits.length, `${step}: commits left unsettled after the start: ${JSON.stringify(db.commits)}`);
      expect(listed ? applied(db) : clean(db), `${step}: the library and the timeline disagree after the start: caption ${db.items.pa000001.caption}, tags ${db.items.pa000002.tags}`);
      if (!listed) {
        // The page's save goes out again (it never got an answer): the change lands then.
        expect(db.staged.includes('c1'), `${step}: the staged change was dropped by the recovery`);
        const r = await putTimeline(s.port, body, tl.updatedAt);
        expect(r.status === 200, `${step}: saving again after the crash answered ${r.status} ${r.body}`);
        db = readDb(dir);
        expect(applied(db) && !db.commits.length && savedFile(dir).libCommits.includes('c1'), `${step}: saving again did not apply the change`);
      }
      // A second start changes nothing.
      await s.stop();
      s = await startServer(dir);
      const again = readDb(dir);
      expect(JSON.stringify(libOf(again.items.pa000001)) === JSON.stringify(libOf(db.items.pa000001)) && JSON.stringify(libOf(again.items.pa000002)) === JSON.stringify(libOf(db.items.pa000002)), `${step}: a second start changed the library`);
    } finally {
      await s.stop();
      rm(dir);
    }
  }  // A change staged but never saved is dropped at a start once a day old; a save that still names it
  // (a page whose saves failed for a day) is refused, never saved without its library change.
  const dir = seedDir('libcrash-old');
  let s = await startServer(dir);
  try {
    const tl = JSON.parse((await request(s.port, 'GET', '/api/data')).body);
    expect((await stageHttp(s.port, 'old1', [['set', 'pa000003', 'caption', 'Too late']])).ok, 'the change was not staged');
    await s.stop();
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(path.join(dir, 'library.db'));
    db.prepare('UPDATE staged SET created = ?').run(Date.now() - 2 * 24 * 3600 * 1000);
    db.close();
    s = await startServer(dir);
    const r = await putTimeline(s.port, { ...tl, updatedAt: 'late', libCommits: ['old1'] }, tl.updatedAt);
    expect(r.status === 409 && /^Library/.test(r.body), `a save naming a dropped change answered ${r.status} ${r.body}`);
    expect(readDb(dir).items.pa000003.caption === null && savedFile(dir).updatedAt === tl.updatedAt, 'the refused save changed something');
  } finally {
    await s.stop();
    rm(dir);
  }
}

// ---------- 3. two windows ----------
async function twoWindows() {
  const browser = require('./browser.cjs');
  const dir = seedDir('libwindows');
  const a = await browser.open({ dataDir: dir });
  let b;
  try {
    b = await browser.open({ attach: true, port: a.port, dataDir: dir });
    await pageReady(a);
    await pageReady(b);
    // A change staged in one window is private until that window saves.
    await a.ev('__allmylifeUndo.hold(true)');
    expect(await libChange(a, 'Caption a photo', [['set', 'pa000001', 'caption', 'From A']]), 'window A\'s change was refused');
    expect(readDb(dir).items.pa000001.caption === null, 'a staged change reached the library before its save');
    await b.reload();
    await pageReady(b);
    expect(!(await pageItem(b, 'pa000001')).caption, 'window B sees window A\'s unsaved change');
    // B saves first; A's save then finds the timeline changed. Answer 1: keep this window's version.
    await b.ev(`__allmylifeUndo.change((d) => { d.events[1].title = 'From B'; }, 'Rename'); 1`);
    await b.ev('__allmylifeUndo.save()');
    await a.ev('__allmylifeUndo.hold(false)');
    await a.waitFor(`document.querySelector('[data-keep]')`, 8000).catch(() => { throw new Error('window A was not told another window saved first'); });
    await a.click('[data-keep]');
    await waitFor(() => readDb(dir).items.pa000001.caption === 'From A', 'keeping window A\'s version did not save its library change');
    const f1 = savedFile(dir);
    expect(f1.events[1].title !== 'From B' && f1.libCommits.length, 'keeping window A\'s version did not replace B\'s');
    // Answer 2: B, now behind, changes something, is stopped, and loads the latest (A's library change with it).
    await b.ev(`__allmylifeUndo.change((d) => { d.events[2].title = 'B again'; }, 'Rename'); 1`);
    await b.waitFor(`document.querySelector('[data-reload]')`, 8000).catch(() => { throw new Error('window B was not told another window saved first'); });
    await loadLatest(b);
    await pageReady(b);
    expect((await pageItem(b, 'pa000001')).caption === 'From A' && (await b.ev('__allmylifeUndo.data().events[2].title')) !== 'B again', 'loading the latest did not show window A\'s version');
    // Both change the same caption from the same start: the second can't be kept, only reloaded.
    await a.ev('__allmylifeUndo.hold(true)');
    await b.ev('__allmylifeUndo.hold(true)');
    expect((await libChange(a, 'Caption', [['set', 'pa000002', 'caption', 'A2']])) && (await libChange(b, 'Caption', [['set', 'pa000002', 'caption', 'B2']])), 'a caption change was refused');
    await b.ev('__allmylifeUndo.hold(false)');
    await waitFor(() => readDb(dir).items.pa000002.caption === 'B2', 'window B\'s caption was not saved');
    await a.ev('__allmylifeUndo.hold(false)');
    await a.waitFor(`document.querySelector('[data-keep]')`, 8000);
    await a.click('[data-keep]');
    await a.waitFor(`/Your photos were changed/.test(document.body.textContent) && !document.querySelector('[data-keep]') && !!document.querySelector('[data-reload]')`, 8000).catch(() => { throw new Error('the photo conflict was not explained, or still offered to keep this window\'s version'); });
    const db = readDb(dir);
    expect(db.items.pa000002.caption === 'B2' && !db.commits.length, `the photo conflict changed the library: ${db.items.pa000002.caption}`);
    await loadLatest(a);
    await pageReady(a);
    expect((await pageItem(a, 'pa000002')).caption === 'B2', 'after loading the latest, window A does not show B\'s caption');
  } finally {
    if (b) await b.close();
    await a.close();
    rm(dir);
  }
}

// ---------- 4. the closing beacon ----------
async function beacon() {
  const browser = require('./browser.cjs');
  const dir = seedDir('libbeacon');
  const b = await browser.open({ dataDir: dir });
  try {
    await pageReady(b);
    await b.ev('__allmylifeUndo.save()');
    await b.ev('__allmylifeUndo.hold(true)');
    expect(await libChange(b, 'Caption a photo', [['set', 'pa000003', 'caption', 'Sent on closing']]), 'the change was refused');
    const id = (await b.ev('__allmylifeUndo.lib.state()')).pending[0];
    expect(id && readDb(dir).items.pa000003.caption === null, 'the change was saved before closing');
    await b.cdp('Page.navigate', { url: 'about:blank' }); // closing the page: only the beacon carries the change
    await waitFor(() => (savedFile(dir).libCommits || []).includes(id) && readDb(dir).items.pa000003.caption === 'Sent on closing', 'the closing save did not carry the library change');
    expect(!readDb(dir).commits.length, 'the closing save left its library change unsettled');
    await b.reload();
    await pageReady(b);
    expect((await pageItem(b, 'pa000003')).caption === 'Sent on closing', 'the change is not there after opening again');
  } finally {
    await b.close();
    rm(dir);
  }
}

// ---------- 5. an import changes an item: an older Undo on it is refused ----------
async function importRefuses() {
  const browser = require('./browser.cjs');
  const dir = seedDir('libimport');
  const b = await browser.open({ dataDir: dir, env: { ALLMYLIFE_TEST_HOOKS: '1' } });
  try {
    await pageReady(b);
    expect(await libChange(b, 'Tag a photo', [['tag', 'pa000002', 'beach', true]]), 'the tag was refused');
    expect(await libChange(b, 'Caption a photo', [['set', 'pa000001', 'caption', 'Mine']], 'd.events[0].title = "Mine";'), 'the caption was refused');
    await b.ev('__allmylifeUndo.save()');
    // An import (or the background) changes the same photo; the page reads the change.
    await testOp(b.port, 'write', { by: 'import:imp1', items: [{ id: 'pa000001', caption: 'From the import' }] });
    await b.ev('__allmylifeUndo.lib.load(false)');
    expect((await pageItem(b, 'pa000001')).caption === 'From the import', 'the page did not read the import\'s change');
    const before = JSON.stringify(await b.ev('__allmylifeUndo.data()'));
    expect((await undoPage(b)) === false, 'an Undo of a photo an import changed since was not refused');
    expect(/can’t be undone: its photos were changed since/.test(await toastText(b)), `the refusal was not explained: ${await toastText(b)}`);
    expect((await b.ev('__allmylifeUndo.steps()')).past === 2, 'the refusal threw the Undo history away');
    expect(JSON.stringify(await b.ev('__allmylifeUndo.data()')) === before, 'the refused Undo changed the timeline');
    await b.ev('__allmylifeUndo.save()');
    const db = readDb(dir);
    expect(db.items.pa000001.caption === 'From the import' && db.items.pa000001.last_by === 'import:imp1' && db.items.pa000002.tags.includes('beach'), 'the refused Undo changed the library');
    expect(savedFile(dir).events[0].title === 'Mine', 'the refused Undo changed the saved timeline');
    expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ').slice(0, 300)}`);
  } finally {
    await b.close();
    rm(dir);
  }
}

// ---------- AllMyLife 2.13.1, the last version that holds pictures in memories (test 6) ----------
// 2.13.1 as shipped, from git (the v2.13.1 tag, or the commit it names when the tag isn't fetched),
// unpacked once into the temp folder and kept there for the next run.
const OLD_RELEASE = 'fe3da2d'; // "release: 2.13.1"
function oldRelease() {
  const { execFileSync } = require('child_process');
  let want = OLD_RELEASE;
  try {
    want = execFileSync('git', ['rev-parse', '--verify', '-q', 'v2.13.1^{commit}'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || OLD_RELEASE;
  } catch {}
  const dir = path.join(os.tmpdir(), `allmylife-2.13.1-${want.slice(0, 7)}`);
  if (fs.existsSync(path.join(dir, 'server.js')) && fs.existsSync(path.join(dir, 'public', 'app.js'))) return dir;
  const tar = path.join(os.tmpdir(), `allmylife-2.13.1-${process.pid}.tar`);
  execFileSync('git', ['archive', '--format=tar', '-o', tar, want, 'server.js', 'package.json', 'public', 'CHANGELOG.md'], { cwd: ROOT });
  fs.mkdirSync(dir, { recursive: true });
  // Windows' own tar (a GNU tar earlier on the path, Git's, reads "C:" as a host name).
  const winTar = process.platform === 'win32' && path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
  try {
    execFileSync(winTar && fs.existsSync(winTar) ? winTar : 'tar', ['-xf', tar, '-C', dir]);
  } finally {
    fs.rmSync(tar, { force: true });
  }
  expect(JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version === '2.13.1', 'the old build is not 2.13.1');
  return dir;
}
// ---------- 6. the one-time conversion (3.0.0): pictures in memories become library items ----------
// A realistic timeline made by AllMyLife 2.13.1 itself (own memories, one picture in two memories with
// different captions, a cover, a memory that shows no cover, a movie with photos, a video, and
// Facebook, Instagram and X imports with posts and photos days). Then: a forced mismatch saves nothing;
// the real conversion shows every memory exactly as before; each platform's re-import adds nothing and a
// new Facebook post comes in as items with its platform; 2.13.1 opens the converted folder, edits it and
// runs its clean-up, deleting no file; this version reopens it with nothing lost.
const CANON = `(r, kind) => {
  const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const o = kind === 'video'
    ? { file: r.file, poster: r.poster || '', w: n(r.w), h: n(r.h), dur: n(r.dur), size: Number.isSafeInteger(r.size) ? r.size : 0 }
    : { file: r.file, thumb: r.thumb || r.file, w: n(r.w), h: n(r.h) };
  if (r.key) o.key = r.key;
  if (r.time) o.time = r.time;
  if (r.cap) o.cap = r.cap;
  if (r.album) o.album = r.album;
  if (r.story) o.story = true;
  if (Array.isArray(r.keys) && r.keys.length) o.keys = r.keys.slice();
  return o;
}`;
// What each memory of an older (record-shaped) file shows, in the shape __allmylifeUndo.pics.shown() gives.
function shownOld(d) {
  const canon = eval(CANON); // eslint-disable-line no-eval
  const out = {};
  for (const ev of d.events) {
    const photos = (ev.photos || []).map((r) => canon(r, 'photo'));
    const videos = (ev.videos || []).map((r) => canon(r, 'video'));
    const byId = new Map([...(ev.photos || []), ...(ev.videos || [])].map((r) => [String(r.id), r.file]));
    const posts = (ev.posts || []).map((p) => [...(p.photos || []), ...(p.videos || [])].map((id) => byId.get(String(id)) || `?${id}`));
    out[ev.id] = { photos, videos, cover: ev.cover != null ? byId.get(String(ev.cover)) || null : null, noCover: !!ev.noCover, posts };
  }
  return out;
}
function sameShown(a, b, what, skip = []) {
  const ids = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((id) => !skip.includes(id));
  for (const id of ids) {
    const x = JSON.stringify(a[id]);
    const y = JSON.stringify(b[id]);
    expect(x === y, `${what}: memory ${id} shows other pictures:\n    before ${x}\n    after  ${y}`);
  }
}
// One import per platform: records as the readers make them, and the pictures drawn in the page.
const IMPORTS = {
  facebook: {
    files: [['export/posts/media/one_2000000001.jpg', '#c0392b', 64, 48], ['export/posts/media/two_2000000002.jpg', '#2471a3', 48, 64], ['export/photos/three_2000000003.jpg', '#1e8449', 60, 40]],
    records: {
      ok: true, problem: '', format: 'html',
      posts: [
        { key: 'fbp-c1-100', time: '2019-03-10T18:20:00', day: '2019-03-10', cat: 'photos', by: 'layout', title: 'added 2 new photos.', text: 'Sunset at the jetty', links: [], media: ['fbm-2000000001', 'fbm-2000000002'], place: null, item: '', with: '', event: null, edited: null },
        { key: 'fbp-c2-200', time: '2019-03-02T09:15:00', day: '2019-03-02', cat: 'status', by: 'layout', title: '', text: 'Morning walk by the lagoon', links: [], media: [], place: null, item: '', with: '', event: null, edited: null },
      ],
      media: [
        { key: 'fbm-2000000001', type: 'photo', path: 'export/posts/media/one_2000000001.jpg', size: 0, time: '2019-03-10T18:20:00', day: '2019-03-10', taken: null, album: { key: 'a1', name: 'Lagos weekend', kind: 'named' }, caption: '', story: false, postKey: 'fbp-c1-100' },
        { key: 'fbm-2000000002', type: 'photo', path: 'export/posts/media/two_2000000002.jpg', size: 0, time: '2019-03-10T18:20:00', day: '2019-03-10', taken: null, album: { key: '', name: '', kind: 'none' }, caption: 'The jetty', story: false, postKey: 'fbp-c1-100' },
        { key: 'fbm-2000000003', type: 'photo', path: 'export/photos/three_2000000003.jpg', size: 0, time: '2019-03-10T19:00:00', day: '2019-03-10', taken: null, album: { key: 'a1', name: 'Lagos weekend', kind: 'named' }, caption: 'Boats', story: false },
      ],
      albums: [{ key: 'a1', name: 'Lagos weekend', kind: 'named', count: 2, description: '' }],
      report: { pages: [], zone: '', merged: 0, missingFiles: 0, notInBackup: 0, undated: 0, warnings: [] },
    },
  },
  instagram: {
    files: [['media/posts/202206/ig1.jpg', '#8e44ad', 50, 50], ['media/archived_posts/202206/ig2.jpg', '#16a085', 40, 50]],
    records: {
      ok: true, problem: '', format: 'json',
      posts: [{ key: 'igp-c1-0', time: '2022-06-01T10:00:00', day: '2022-06-01', cat: 'photos', by: 'layout', title: '', text: 'Swim at dawn', links: [], media: ['media/posts/202206/ig1.jpg'], place: null, item: '', with: '', event: null, edited: null, url: 'https://www.instagram.com/p/AbC123/' }],
      media: [
        { key: 'media/posts/202206/ig1.jpg', type: 'photo', path: 'media/posts/202206/ig1.jpg', size: 0, time: '2022-06-01T10:00:00', day: '2022-06-01', taken: null, album: { key: '', name: '', kind: 'none' }, caption: '', story: false, postKey: 'igp-c1-0' },
        { key: 'media/archived_posts/202206/ig2.jpg', type: 'photo', path: 'media/archived_posts/202206/ig2.jpg', size: 0, time: '2022-06-03T08:00:00', day: '2022-06-03', taken: null, album: { key: '', name: '', kind: 'none' }, caption: 'Market', story: false },
      ],
      albums: [],
      report: { pages: [], zone: '', merged: 0, missingFiles: 0, notInBackup: 0, undated: 0, warnings: [] },
    },
  },
  x: {
    files: [['data/tweets_media/1500-desk.jpg', '#d35400', 64, 40]],
    records: {
      ok: true, problem: '', format: 'js',
      posts: [{ key: 'xp-1500', time: '2023-01-05T12:00:00', day: '2023-01-05', cat: 'posts', by: 'layout', title: '', text: 'New year, new desk', links: [], media: ['xm-1600'], place: null, item: '', with: '', event: null, edited: null, url: 'https://x.com/someone/status/1500' }],
      media: [{ key: 'xm-1600', type: 'photo', path: 'data/tweets_media/1500-desk.jpg', size: 0, time: '2023-01-05T12:00:00', day: '2023-01-05', taken: null, album: { key: '', name: '', kind: 'none' }, caption: '', story: false, postKey: 'xp-1500' }],
      albums: [],
      report: { pages: [], zone: '', merged: 0, missingFiles: 0, notInBackup: 0, undated: 0, warnings: [] },
    },
  },
};
// Runs one platform's import in the page (any version): the same drawn pictures every time.
function runImportIn(b, kind, extra = null) {
  const imp = JSON.parse(JSON.stringify(IMPORTS[kind]));
  if (extra) {
    imp.files.push(...extra.files);
    imp.records.posts.push(...extra.records.posts);
    imp.records.media.push(...extra.records.media);
  }
  return b.ev(`(async () => {
    const draw = (color, w, h) => new Promise((r) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.fillStyle = color; x.fillRect(0, 0, w, h); x.fillStyle = '#fff'; x.fillRect(4, 4, 10, 10); c.toBlob(r, 'image/jpeg', 0.9); });
    const imp = ${JSON.stringify(imp)};
    const files = {};
    for (const [p, color, w, h] of imp.files) {
      files[p] = await draw(color, w, h);
      const m = imp.records.media.find((x) => x.path === p);
      if (m) m.size = files[p].size;
    }
    const r = await __allmylifeImport.run(LLImport.memorySource('test', files), { kind: ${JSON.stringify(kind)}, records: imp.records, videos: false, categories: 'all' });
    return { ok: r.ok, reason: r.reason || '', added: r.posts.added, made: r.made, extended: r.extended && r.extended.days, problems: r.problems };
  })()`);
}
const sortedJson = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((y) => [y, x[y]])) : x));
const CONVERTED = `window.__allmylifeUndo && __allmylifeUndo.pics && __allmylifeUndo.pics.state().on && __allmylifeUndo.lib.state().loaded && !document.querySelector('.modal-card h2') `;

async function convert() {
  const browser = require('./browser.cjs');
  const OLD = oldRelease();
  const ids = {};
  const dir = seedDir('convert', (d, ev) => {
    ids.own = ev.id;
    ev.photos[0].cap = 'At the lake';
    ev.cover = 'ph1';
    // The same picture in a second memory, with its own caption there.
    const others = d.events.filter((e) => e !== ev && e.start && e.layerId);
    const ev2 = others[0];
    ev2.photos = [{ id: 'ph9', file: 'pa000001.jpg', thumb: 'pa000001.thumb.jpg', w: 800, h: 600, cap: 'Seen from the hill' }];
    ids.twin = ev2.id;
    // A memory that shows no cover, and a movie with a photo of its own.
    const ev3 = others[1];
    ev3.photos = [{ id: 'q1', file: 'pa000003.jpg', thumb: 'pa000003.thumb.jpg', w: 800, h: 600 }];
    ev3.noCover = true;
    ids.noCover = ev3.id;
    d.titles = [{ id: 'pb', kind: 'movie', title: 'Paper Boats', year: '2004', released: '2004-07-03', ids: { tmdb: '9001' } }];
    d.events.push({ id: 'solo_pb', title: 'Paper Boats', start: '2004-07-03', layerId: ev.layerId, solo: true, titles: ['pb'], released: '2004-07-03', photos: [{ id: 'm1', file: 'pa000002.jpg', thumb: 'pa000002.thumb.jpg', w: 800, h: 600, cap: 'The cinema' }], cover: 'm1' });
  });
  const allFiles = () => fs.readdirSync(path.join(dir, 'photos')).sort();
  let b;
  let dirB;
  try {
    // 2.13.1 makes the timeline: the imports of all three platforms.
    b = await browser.open({ dataDir: dir, root: OLD });
    await b.waitFor(`window.__allmylifeImport && window.LLImport && window.__allmylifeUndo && __allmylifeUndo.data().events.length > 0`, 15000);
    for (const kind of Object.keys(IMPORTS)) {
      const r = await runImportIn(b, kind);
      expect(r.ok && r.added > 0, `2.13.1 could not import from ${kind}: ${JSON.stringify(r)}`);
    }
    await b.ev('__allmylifeUndo.save ? __allmylifeUndo.save() : new Promise((r) => setTimeout(r, 1500))');
    await waitFor(() => { const h = savedFile(dir, 'undo-history.json'); return h && h.past.length === 3; }, '2.13.1 did not save its Undo history');
    expect(!b.errors.length, `2.13.1 reported errors: ${b.errors.join(' | ').slice(0, 300)}`);
    await b.close();
    b = null;
    const raw0 = fs.readFileSync(path.join(dir, 'allmylife.json'));
    const hist0 = fs.readFileSync(path.join(dir, 'undo-history.json'));
    const f0 = JSON.parse(raw0);
    const shown0 = shownOld(f0);
    const kinds = new Set(f0.events.filter((e) => e.source && (e.photos || []).length).map((e) => e.source.kind));
    expect(kinds.size === 3, `2.13.1's imports made no photos days for every platform: ${[...kinds]}`);
    const files0 = allFiles();

    // A forced mismatch (a copy of the folder): nothing is saved, the pictures stay as they were and still work.
    dirB = tmpDir('convert-break');
    fs.cpSync(dir, dirB, { recursive: true });
    b = await browser.open({ dataDir: dirB, env: { ALLMYLIFE_TEST_HOOKS: '1', ALLMYLIFE_TEST_BREAK_CONVERT: '1' } });
    await b.waitFor(`document.body && /Your photos are as they were/.test(document.body.textContent)`, 20000).catch(() => { throw new Error('the forced mismatch was not reported'); });
    const st = await b.ev('__allmylifeUndo.pics.state()');
    expect(!st.on && /differs/.test(st.failed), `after a mismatch the pictures were not left as they were: ${JSON.stringify(st)}`);
    sameShown(shown0, await b.ev('__allmylifeUndo.pics.shown()'), 'after a mismatch');
    await b.ev('__allmylifeUndo.save()');
    const fB = savedFile(dirB);
    expect(sortedJson(fB.events) === sortedJson(f0.events), 'a mismatch changed the saved memories');
    const dbB = readDb(dirB);
    expect(Object.values(dbB.items).every((it) => it.last_by === 'sync') && !dbB.commits.length, `a mismatch changed the library: ${JSON.stringify(Object.values(dbB.items).map((it) => [it.id, it.last_by]))}`);
    expect(fs.readFileSync(path.join(dirB, 'backups', 'before-3.0.0-allmylife.json')).equals(raw0), 'the copy before the conversion is not the timeline as it was');
    // The old way still works: a caption changed and saved.
    await b.ev(`__allmylifeUndo.change((d) => { d.events.find((e) => e.id === ${JSON.stringify(ids.own)}).photos[1].cap = 'Changed anyway'; }, 'Caption'); 1`);
    await b.ev('__allmylifeUndo.save()');
    expect(savedFile(dirB).events.find((e) => e.id === ids.own).photos[1].cap === 'Changed anyway', 'after a mismatch a picture could not be changed');
    expect(!b.errors.length, `the page reported errors after a mismatch: ${b.errors.join(' | ').slice(0, 300)}`);
    await b.close();
    b = null;
    rm(dirB);
    dirB = null;

    // The conversion: copies first, every memory shows the same, items carry their platform, history fresh.
    b = await browser.open({ dataDir: dir, env: { ALLMYLIFE_TEST_HOOKS: '1' } });
    await b.waitFor(CONVERTED, 20000).catch(async () => { throw new Error(`the conversion did not finish: ${JSON.stringify(await b.ev('__allmylifeUndo.pics && __allmylifeUndo.pics.state()'))}`); });
    await b.ev('__allmylifeUndo.save()');
    const shown1 = await b.ev('__allmylifeUndo.pics.shown()');
    sameShown(shown0, shown1, 'after the conversion');
    expect(fs.readFileSync(path.join(dir, 'backups', 'before-3.0.0-allmylife.json')).equals(raw0), 'the copy of the timeline before the conversion differs from it');
    expect(fs.readFileSync(path.join(dir, 'backups', 'before-3.0.0-undo-history.json')).equals(hist0), 'the copy of the Undo history before the conversion differs from it');
    expect((await b.ev('__allmylifeUndo.steps()')).past === 0, 'the Undo history did not start fresh');
    const f1 = savedFile(dir);
    const held = f1.events.filter((e) => (e.photos || []).length || (e.videos || []).length || e.cover);
    expect(!held.length, `memories still hold pictures the old way: ${held.map((e) => e.id).join(', ')}`);
    const twin = f1.events.find((e) => e.id === ids.twin);
    expect(twin.items && twin.items[0] === 'pa000001' && f1.events.find((e) => e.id === ids.own).items.includes('pa000001'), 'the picture in two memories is not one item');
    expect(shown1[ids.twin].photos[0].cap === 'Seen from the hill' && shown1[ids.own].photos[0].cap === 'At the lake', 'a memory lost its own caption of a shared picture');
    expect(shown1[ids.noCover].noCover === true && shown1.solo_pb.cover === 'pa000002.jpg' && shown1[ids.own].videos.length === 1, 'a cover choice or the video was lost');
    const db1 = readDb(dir);
    expect(!db1.commits.length, `the conversion left commits unsettled: ${JSON.stringify(db1.commits)}`);
    for (const ev of f0.events) {
      if (!ev.source) continue;
      for (const r of ev.photos || []) {
        const it = db1.items[r.file.split('.')[0]];
        expect(it && it.source === ev.source.kind && it.file === `photos/${r.file}`, `an imported picture does not name its platform: ${r.file} ${JSON.stringify(it && { source: it.source, file: it.file })}`);
      }
    }
    for (const n of files0) expect(Object.values(db1.items).some((it) => [it.file, it.thumb, it.poster].includes(`photos/${n}`)), `no library item names photos/${n}`);
    const kept = new Set(f1.keptPhotos || []);
    for (const n of files0) expect(kept.has(n), `keptPhotos does not name ${n}`);

    // Re-imports from every platform add nothing (their keys are read from the library).
    const state = () => b.ev(`JSON.stringify({ ...__allmylifeUndo.data(), updatedAt: '' })`);
    const s1 = sortedJson(JSON.parse(await state()));
    for (const kind of Object.keys(IMPORTS)) {
      const r = await runImportIn(b, kind);
      expect(r.ok && r.added === 0 && !r.extended, `a re-import from ${kind} added something: ${JSON.stringify(r)}`);
    }
    expect(sortedJson(JSON.parse(await state())) === s1, 'a re-import changed the timeline');
    expect((await b.ev('__allmylifeUndo.steps()')).past === 0, 'a re-import made an Undo step');
    // A new Facebook post with a photo: an item with its platform, in the post, one Undo step for both.
    const extra = {
      files: [['export/posts/media/nine_2000000009.jpg', '#7f8c8d', 52, 52]],
      records: {
        posts: [{ key: 'fbp-c3-300', time: '2019-04-01T11:00:00', day: '2019-04-01', cat: 'photos', by: 'layout', title: 'added a new photo.', text: 'Kites over the beach', links: [], media: ['fbm-2000000009'], place: null, item: '', with: '', event: null, edited: null }],
        media: [{ key: 'fbm-2000000009', type: 'photo', path: 'export/posts/media/nine_2000000009.jpg', size: 0, time: '2019-04-01T11:00:00', day: '2019-04-01', taken: null, album: { key: '', name: '', kind: 'none' }, caption: '', story: false, postKey: 'fbp-c3-300' }],
      },
    };
    const rn = await runImportIn(b, 'facebook', extra);
    expect(rn.ok && rn.added === 1, `the new Facebook post did not come in: ${JSON.stringify(rn)}`);
    await b.ev('__allmylifeUndo.save()');
    expect((await b.ev('__allmylifeUndo.steps()')).past === 1, 'the import is not one Undo step');
    const f2 = savedFile(dir);
    const day = f2.events.find((e) => (e.posts || []).some((p) => p.key === 'fbp-c3-300'));
    const post = day && day.posts.find((p) => p.key === 'fbp-c3-300');
    const newId = day && day.postItems && post && (day.postItems[post.id] || [])[0];
    const db2 = readDb(dir);
    expect(newId && day.items.includes(newId) && !(day.photos || []).length && db2.items[newId] && db2.items[newId].source === 'facebook' && db2.items[newId].ikey === 'fbm-2000000009', `the new post's photo is not a library item of Facebook's: ${JSON.stringify({ day: day && { items: day.items, postItems: day.postItems }, it: newId && db2.items[newId] })}`);
    // Its Undo takes the day away, and Redo brings it back.
    await undoPage(b);
    await b.ev('__allmylifeUndo.save()');
    expect(!(await b.ev(`__allmylifeUndo.data().events.some((e) => e.id === ${JSON.stringify(day.id)})`)), 'Undo did not take the imported day away');
    await redoPage(b);
    await b.ev('__allmylifeUndo.save()');
    const shown2 = await b.ev('__allmylifeUndo.pics.shown()');
    expect(shown2[day.id] && shown2[day.id].posts[0][0] === `${newId}.jpg`, `Redo did not bring the imported photo back: ${JSON.stringify(shown2[day.id])}`);
    expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ').slice(0, 300)}`);
    await b.close();
    b = null;
    const files2 = allFiles();
    const f3 = savedFile(dir);

    // 2.13.1 opens the converted folder and edits it: two memories deleted (one an imported day of posts
    // with photos), a title changed.
    const fbDay = f3.events.find((e) => e.source && e.source.kind === 'facebook' && e.postItems && Object.keys(e.postItems).length && e.id !== day.id);
    expect(fbDay, 'no Facebook day with post pictures to delete');
    b = await browser.open({ dataDir: dir, root: OLD });
    await b.waitFor(`window.__allmylifeUndo && __allmylifeUndo.data().events.length > 0`, 15000);
    await b.ev(`__allmylifeUndo.change((d) => {
      d.events = d.events.filter((e) => e.id !== ${JSON.stringify(ids.noCover)} && e.id !== ${JSON.stringify(fbDay.id)});
      d.events.find((e) => e.id === ${JSON.stringify(ids.own)}).title = 'Renamed in 2.13.1';
    }, 'Edit in 2.13.1'); 1`);
    await b.ev('__allmylifeUndo.save ? __allmylifeUndo.save() : new Promise((r) => setTimeout(r, 1500))');
    await waitFor(() => { const h = savedFile(dir, 'undo-history.json'); return h && h.version === 1 && h.past.length === 1; }, '2.13.1 did not save its own Undo history');
    await b.close();
    b = null;
    const f4 = savedFile(dir);
    for (const k of ['libraryId', 'keptPhotos', 'libCommits']) expect(JSON.stringify(f4[k]) === JSON.stringify(f3[k]), `2.13.1 lost or changed ${k}`);
    for (const e of f3.events) {
      const g = f4.events.find((x) => x.id === e.id);
      if (!g) continue;
      for (const k of ['items', 'coverItem', 'noCoverItem', 'itemOwn', 'postItems']) expect(JSON.stringify(g[k]) === JSON.stringify(e[k]), `2.13.1 lost or changed ${k} of memory ${e.id}`);
    }

    // 2.13.1's clean-up a week later, with only keptPhotos naming the pictures (history and backups put aside).
    const aside = tmpDir('convert-aside');
    fs.renameSync(path.join(dir, 'undo-history.json'), path.join(aside, 'undo-history.json'));
    fs.renameSync(path.join(dir, 'backups'), path.join(aside, 'backups'));
    fs.writeFileSync(path.join(dir, 'photos', 'pz999999.jpg'), 'x');
    const old = (Date.now() - 8 * 24 * 3600 * 1000) / 1000;
    for (const n of allFiles()) fs.utimesSync(path.join(dir, 'photos', n), old, old);
    const s = await startServer(dir, { root: OLD });
    await sleep(300);
    await s.stop();
    const after = allFiles();
    expect(!after.includes('pz999999.jpg'), `2.13.1's clean-up did not run: ${s.out().trim()}`);
    expect(JSON.stringify(after) === JSON.stringify(files2), `2.13.1's clean-up removed pictures: ${files2.filter((n) => !after.includes(n)).join(', ')}`);
    fs.renameSync(path.join(aside, 'undo-history.json'), path.join(dir, 'undo-history.json'));
    fs.rmSync(path.join(dir, 'backups'), { recursive: true, force: true });
    fs.renameSync(path.join(aside, 'backups'), path.join(dir, 'backups'));
    rm(aside);

    // This version again: nothing lost, no second conversion, 2.13.1's step undoable whole.
    b = await browser.open({ dataDir: dir });
    await b.waitFor(CONVERTED, 20000).catch(() => { throw new Error('the converted folder did not open as converted'); });
    const shown3 = await b.ev('__allmylifeUndo.pics.shown()');
    sameShown(shown2, shown3, 'after 2.13.1', [ids.noCover, fbDay.id]);
    expect(!shown3[ids.noCover] && !shown3[fbDay.id], '2.13.1\'s deletion was lost');
    expect(fs.readdirSync(path.join(dir, 'backups')).filter((n) => n.startsWith('before-3.0.0')).length === 2, 'the folder was converted a second time');
    expect((await b.ev('__allmylifeUndo.steps()')).past === 1, `2.13.1's Undo step was not taken up: ${JSON.stringify(await b.ev('__allmylifeUndo.labels()'))}`);
    await undoPage(b);
    const shown4 = await b.ev('__allmylifeUndo.pics.shown()');
    sameShown(shown2, shown4, 'after undoing 2.13.1\'s edit');
    // The day 2.13.1 deleted came back with its posts' pictures, and a re-import still adds nothing.
    await b.ev('__allmylifeUndo.save()');
    const back = savedFile(dir).events.find((e) => e.id === fbDay.id);
    expect(back && JSON.stringify(back.postItems) === JSON.stringify(fbDay.postItems), `the posts' pictures of the day undone back are not as they were: ${JSON.stringify(back && back.postItems)}`);
    const again = await runImportIn(b, 'facebook');
    expect(again.ok && again.added === 0 && !again.extended, `a re-import after the Undo added something: ${JSON.stringify(again)}`);
    expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ').slice(0, 300)}`);
    await b.close();
    b = null;

    // 2.13.1 adds a photo to a converted memory: this version converts that one picture at its next start.
    fs.writeFileSync(path.join(dir, 'photos', 'pb000001.jpg'), 'x');
    fs.writeFileSync(path.join(dir, 'photos', 'pb000001.thumb.jpg'), 'x');
    b = await browser.open({ dataDir: dir, root: OLD });
    await b.waitFor(`window.__allmylifeUndo && __allmylifeUndo.data().events.length > 0`, 15000);
    await b.ev(`__allmylifeUndo.change((d) => {
      const ev = d.events.find((e) => e.id === ${JSON.stringify(ids.own)});
      ev.photos = [...(ev.photos || []), { id: 'nw1', file: 'pb000001.jpg', thumb: 'pb000001.thumb.jpg', w: 640, h: 480, cap: 'Added in 2.13.1' }];
    }, 'Add a photo in 2.13.1'); 1`);
    await b.ev('__allmylifeUndo.save ? __allmylifeUndo.save() : new Promise((r) => setTimeout(r, 1500))');
    await waitFor(() => (savedFile(dir).events.find((e) => e.id === ids.own).photos || []).length === 1, '2.13.1 did not save the photo it added');
    await b.close();
    b = null;
    b = await browser.open({ dataDir: dir });
    await b.waitFor(CONVERTED, 20000).catch(async () => { throw new Error(`the second conversion did not finish: ${JSON.stringify(await b.ev('__allmylifeUndo.pics && __allmylifeUndo.pics.state()'))}`); });
    await b.ev('__allmylifeUndo.save()');
    const shown5 = await b.ev('__allmylifeUndo.pics.shown()');
    const want = shown4[ids.own].photos.concat([{ file: 'pb000001.jpg', thumb: 'pb000001.thumb.jpg', w: 640, h: 480, cap: 'Added in 2.13.1' }]);
    expect(JSON.stringify(shown5[ids.own].photos) === JSON.stringify(want), `the photo 2.13.1 added is not shown after the next conversion: ${JSON.stringify(shown5[ids.own].photos)}`);
    sameShown(shown4, shown5, 'after the second conversion', [ids.own]);
    const f5 = savedFile(dir);
    expect(!(f5.events.find((e) => e.id === ids.own).photos || []).length && f5.events.find((e) => e.id === ids.own).items.includes('pb000001'), 'the photo 2.13.1 added was not converted');
    expect(fs.readdirSync(path.join(dir, 'backups')).filter((n) => n.startsWith('before-3.0.0')).length === 4, 'the second conversion made no copies first');
    expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ').slice(0, 300)}`);
  } finally {
    if (b) await b.close();
    if (dirB) rm(dirB);
    rm(dir);
  }
}

// ---------- 7. a missing or foreign database ----------
async function missingForeign() {
  const browser = require('./browser.cjs');
  const dir = seedDir('libforeign');
  const other = seedDir('libforeign-other');
  let b;
  let s;
  try {
    // A library with a change, and a daily copy of it (the clock moved on a day).
    b = await browser.open({ dataDir: dir, env: { ALLMYLIFE_TEST_HOOKS: '1' } });
    await pageReady(b);
    expect(await libChange(b, 'Caption a photo', [['set', 'pa000001', 'caption', 'In the copy']]), 'the caption was refused');
    await b.ev('__allmylifeUndo.save()');
    await testOp(b.port, 'setClock', { offset: 24 * 3600 * 1000 });
    await testOp(b.port, 'write', { by: 'bg', items: [{ id: 'pa000002', w: 801 }] });
    const copies = await testOp(b.port, 'dailyCopies', {});
    expect(copies.length === 1, `no daily copy of the library: ${JSON.stringify(copies)}`);
    await b.close();
    b = null;
    const f1 = savedFile(dir);

    // Missing: nothing is made in its place; saving keeps the timeline's library fields.
    fs.rmSync(path.join(dir, 'library.db'));
    b = await browser.open({ dataDir: dir });
    await b.waitFor(`window.__allmylifeUndo && __allmylifeUndo.lib.state().state === 'missing'`, 10000).catch(() => { throw new Error('a missing library was not noticed'); });
    await b.ev(`__allmylifeUndo.change((d) => { d.events[0].notes = 'Saved without the library'; }, 'Note'); 1`);
    await b.ev('__allmylifeUndo.save()');
    expect(!fs.existsSync(path.join(dir, 'library.db')), 'a new library was made in place of the missing one');
    const f2 = savedFile(dir);
    expect(f2.events[0].notes === 'Saved without the library' && f2.libraryId === f1.libraryId && JSON.stringify(f2.keptPhotos) === JSON.stringify(f1.keptPhotos) && JSON.stringify(f2.libCommits) === JSON.stringify(f1.libCommits), 'saving without the library lost its fields in the timeline');
    // Its daily copy comes back on request (a restore, swapped in by the next save).
    const r = await request(b.port, 'POST', '/api/library/restore-from', { body: JSON.stringify({ copy: copies[0] }) });
    expect(r.status === 200, `restoring the daily copy answered ${r.status} ${r.body}`);
    const { mark } = JSON.parse(r.body);
    const put = await putTimeline(b.port, { ...f2, updatedAt: 'restored', libRestore: mark }, f2.updatedAt);
    expect(put.status === 200, `the save carrying the restore answered ${put.status}`);
    const db = readDb(dir);
    expect(db.meta.libraryId === f1.libraryId && db.items.pa000001.caption === 'In the copy', 'the daily copy did not come back');
    await b.close();
    b = null;

    // Foreign: another folder's library is left exactly as it is, and never written to.
    fs.rmSync(path.join(dir, 'library.db'));
    s = await startServer(other);
    await s.stop();
    s = null;
    fs.copyFileSync(path.join(other, 'library.db'), path.join(dir, 'library.db'));
    const foreignBytes = fs.readFileSync(path.join(dir, 'library.db'));
    b = await browser.open({ dataDir: dir });
    await b.waitFor(`window.__allmylifeUndo && __allmylifeUndo.lib.state().state === 'foreign'`, 10000).catch(() => { throw new Error('another folder\'s library was not noticed'); });
    await b.ev(`__allmylifeUndo.change((d) => { d.events[0].notes = 'Saved beside a foreign library'; }, 'Note'); 1`);
    await b.ev('__allmylifeUndo.save()');
    await b.close();
    b = null;
    expect(fs.readFileSync(path.join(dir, 'library.db')).equals(foreignBytes), 'another folder\'s library was changed');
    expect(savedFile(dir).libraryId === f1.libraryId, 'the timeline took up another folder\'s library');
    // A file that isn't a library at all is left alone too.
    fs.writeFileSync(path.join(dir, 'library.db'), 'not a database');
    s = await startServer(dir);
    const st = JSON.parse((await request(s.port, 'GET', '/api/library')).body);
    // The timeline's own library isn't there ('missing'); the file is left for the person to look at.
    expect(st.state === 'missing', `a library.db that isn't one gave the state ${st.state}`);
    await s.stop();
    s = null;
    expect(fs.readFileSync(path.join(dir, 'library.db'), 'utf8') === 'not a database', 'a library.db that isn\'t one was changed');
  } finally {
    if (b) await b.close();
    if (s) await s.stop();
    rm(dir);
    rm(other);
  }
}

// ---------- 8. backup and restore ----------
async function restoreRoundTrip() {
  const browser = require('./browser.cjs');
  const dir = seedDir('librestore');
  const tmp = tmpDir('librestore-files');
  let b;
  let s;
  try {
    b = await browser.open({ dataDir: dir });
    await pageReady(b);
    expect(await libChange(b, 'Caption a photo', [['set', 'pa000001', 'caption', 'In the backup']]), 'the caption was refused');
    await b.ev('__allmylifeUndo.save()');
    // The backup holds a library that matches its timeline.
    const zip = (await request(b.port, 'GET', '/api/backup.zip')).buf;
    const libBytes = zipFile(zip, 'library.db');
    expect(libBytes, 'the backup has no library.db');
    const zipTimeline = JSON.parse(zipFile(zip, 'allmylife.json').toString('utf8'));
    fs.mkdirSync(path.join(tmp, 'in-zip'));
    fs.writeFileSync(path.join(tmp, 'in-zip', 'library.db'), libBytes);
    const inZip = readDb(path.join(tmp, 'in-zip'));
    expect(inZip.meta.libraryId === zipTimeline.libraryId && inZip.items.pa000001.caption === 'In the backup' && !inZip.commits.length && !inZip.staged.length, 'the backup\'s library does not match its timeline');
    const zipPath = path.join(tmp, 'AllMyLife backup 2026-12-21.zip');
    fs.writeFileSync(zipPath, zip);
    // Changed after the backup, then the backup restored in the page.
    expect(await libChange(b, 'Caption a photo', [['set', 'pa000001', 'caption', 'After the backup']]), 'the second caption was refused');
    await b.ev('__allmylifeUndo.save()');
    const { root } = await b.cdp('DOM.getDocument', { depth: 1 });
    const { nodeId } = await b.cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '#importFile' });
    await b.cdp('DOM.setFileInputFiles', { nodeId, files: [zipPath] });
    await b.waitFor(`document.querySelector('[data-yes]')`, 10000).catch(() => { throw new Error('restoring did not ask first'); });
    await b.click('[data-yes]');
    await b.waitFor(`/Backup restored/.test((document.querySelector('#toast') || {}).textContent || '')`, 15000).catch(async () => { throw new Error(`the restore did not finish: ${await toastText(b)}`); });
    await b.ev('__allmylifeUndo.save()');
    await waitFor(() => readDb(dir).items.pa000001.caption === 'In the backup', 'the restored library was not swapped in');
    expect((await pageItem(b, 'pa000001')).caption === 'In the backup', 'the page does not show the restored library');
    expect(fs.readdirSync(path.join(dir, 'backups')).some((n) => /^library-replaced-.+\.db$/.test(n)), 'the library the restore replaced was not kept');
    // Undo of the restore brings the replaced library back, and Redo the backup's again.
    await undoPage(b);
    await b.ev('__allmylifeUndo.save()');
    await waitFor(() => readDb(dir).items.pa000001.caption === 'After the backup', 'undoing the restore did not bring the library back');
    expect((await pageItem(b, 'pa000001')).caption === 'After the backup', 'the page does not show the library the undo brought back');
    await redoPage(b);
    await b.ev('__allmylifeUndo.save()');
    await waitFor(() => readDb(dir).items.pa000001.caption === 'In the backup', 'redoing the restore did not swap the backup\'s library in again');
    expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ').slice(0, 300)}`);
    await b.close();
    b = null;

    // A crash after the backup's library arrived, before any timeline named it: the start throws it away.
    const caption = () => readDb(dir).items.pa000001.caption;
    const upload = () => request(s.port, 'PUT', '/api/library/restore', { body: fs.readFileSync(path.join(tmp, 'in-zip', 'library.db')), headers: { 'Content-Type': 'application/octet-stream' } });
    s = await startServer(dir);
    expect((await testOp(s.port, 'write', { by: 'bg', items: [{ id: 'pa000001', caption: 'Changed since' }] })) && caption() === 'Changed since', 'the library could not be changed');
    const put = await upload();
    expect(put.status === 200 && fs.existsSync(path.join(dir, 'library.restore.db')), `the restore was not set up: ${put.status} ${put.body}`);
    s.child.kill('SIGKILL');
    await s.dead;
    s = await startServer(dir);
    expect(!fs.existsSync(path.join(dir, 'library.restore.db')) && caption() === 'Changed since', 'a restore no timeline named was not thrown away at start');
    // A crash after the timeline naming it was written, before the swap: the start finishes it.
    await s.stop();
    s = await startServer(dir, { env: { ALLMYLIFE_TEST_CRASH: 'swapped' } });
    const put2 = await upload();
    const mark2 = put2.status === 200 && JSON.parse(put2.body).mark;
    expect(mark2, `the second restore was not set up: ${put2.status} ${put2.body}`);
    const tl = savedFile(dir);
    await putTimeline(s.port, { ...tl, updatedAt: 'restore-crash', libRestore: mark2 }, tl.updatedAt).catch(() => null);
    await s.dead;
    expect(savedFile(dir).libRestore === mark2 && fs.existsSync(path.join(dir, 'library.restore.db')), 'the crash did not come between the timeline and the swap');
    s = await startServer(dir);
    expect(!fs.existsSync(path.join(dir, 'library.restore.db')) && caption() === 'In the backup', 'a restore the timeline names was not finished at start');
  } finally {
    if (b) await b.close();
    if (s) await s.stop();
    rm(dir);
    rm(tmp);
  }
}

// ---------- 9. the main process never stalls ----------
async function stalls() {
  const dir = tmpDir('libstall');
  const N = 100000;
  // 10,000 memories with ten photos each: 100,000 library items at the first start.
  const d = seedTimeline();
  const base = d.events[0];
  const name = (n) => `pb${String(n).padStart(8, '0')}`;
  d.events = Array.from({ length: N / 10 }, (_, i) => ({ ...base, id: `m${i}`, title: `Day ${i}`, related: [], photos: Array.from({ length: 10 }, (_, j) => ({ id: `p${i}x${j}`, file: `${name(i * 10 + j)}.jpg`, thumb: `${name(i * 10 + j)}.thumb.jpg`, w: 800, h: 600 })), videos: [] }));
  fs.writeFileSync(path.join(dir, 'allmylife.json'), JSON.stringify(d));
  // Notes every gap over 20 ms in the server's own process, and tells them when asked (a line on its input).
  const tick = path.join(dir, 'tick.cjs');
  fs.writeFileSync(tick, "const seen = []; let last = Date.now(); setInterval(() => { const now = Date.now(); if (now - last > 20) seen.push([now - last, now]); last = now; }, 5).unref(); const { PerformanceObserver, performance } = require('perf_hooks'); new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.duration > 8) seen.push([-Math.round(e.duration), Math.round(performance.timeOrigin + e.startTime + e.duration)]); }).observe({ entryTypes: ['gc'] }); process.stdin.on('data', () => process.stderr.write(`stalls ${JSON.stringify(seen)}\\n`));\n");
  const t0 = Date.now();
  const s = await startServer(dir, { tick });
  const startMs = Date.now() - t0;
  const stallsSince = async (from) => {
    s.clearErr();
    s.child.stdin.write('?\n');
    const m = await waitFor(() => s.err().match(/stalls (.*)\n/), 'the server did not say how long it stalled', 5000);
    // Gaps are positive; garbage collections over 8 ms are noted as negative durations (to tell them apart).
    const all = JSON.parse(m[1]).filter(([ms, at]) => at - Math.abs(ms) >= from - 5);
    return { gaps: all.filter(([ms]) => ms > 0).map(([ms]) => ms), gc: all.filter(([ms]) => ms < 0).map(([ms]) => -ms) };
  };
  const results = [];
  // Windows' timers alone sometimes show a 20 to 40 ms gap (the idle baseline catches them), so a phase over
  // 30 ms runs again, up to three times in all: a stall the code makes comes back every time, noise doesn't.
  // Every attempt is reported.
  const measure = async (what, fn) => {
    const tries = [];
    for (let attempt = 0; attempt < 3; attempt++) {
      const from = Date.now();
      await fn(attempt);
      const ms = Date.now() - from;
      await sleep(100);
      const { gaps, gc } = await stallsSince(from);
      tries.push({ ms, worst: Math.max(0, ...gaps), gc: Math.max(0, ...gc) });
      if (tries[attempt].worst < 30) break;
    }
    const last = tries[tries.length - 1];
    results.push({ what, ...last, before: tries.slice(0, -1).map((t) => t.worst) });
  };
  try {
    const items = Object.keys(readDb(dir).items).length;
    expect(items === N, `the first start made ${items} items instead of ${N}`);
    await measure('nothing (the baseline: timer noise)', () => sleep(3000));
    await measure('full load of 100,000 items', async () => {
      const r = await request(s.port, 'GET', '/api/library');
      expect(r.status === 200 && r.buf.length > 1e6, `the full load answered ${r.status} (${r.buf.length} bytes)`);
    });
    const ids = Array.from({ length: 15000 }, (_, i) => name(i * 3));
    const staged = [];
    await measure('15,000-item change staged', async (n) => {
      const st = await stageHttp(s.port, `bulk${n}`, ids.map((id) => ['tag', id, n ? `holiday${n}` : 'holiday', true]));
      expect(st.ok && st.ops.length === 15000, `the bulk change was not staged: ${JSON.stringify(st).slice(0, 200)}`);
      staged.push(`bulk${n}`);
    });
    await measure('saved with a 10 MB timeline', async (n) => {
      const tl = savedFile(dir);
      const r = await putTimeline(s.port, { ...tl, updatedAt: `bulk-save${n}`, libCommits: staged }, tl.updatedAt);
      expect(r.status === 200, `saving the bulk change answered ${r.status} ${r.body}`);
    });
    await measure('changes since the start', async () => {
      const r = await request(s.port, 'GET', '/api/library?since=1');
      expect(r.status === 200, `the changes since answered ${r.status}`);
    });
    await measure('daily copy of 100,000 items', async (n) => {
      await testOp(s.port, 'setClock', { offset: (n + 1) * 24 * 3600 * 1000 });
      await testOp(s.port, 'write', { by: 'bg', items: [{ id: ids[0], w: 801 + n }] });
      expect((await testOp(s.port, 'dailyCopies', {})).length === n + 1, 'no daily copy was made');
    });
    const db = readDb(dir);
    expect(db.items[ids[14999]].tags.includes('holiday') && !db.commits.length, 'the bulk change did not land');
  } finally {
    await s.stop();
  }
  // A start with the library already full (the pictures in memories are checked again, nothing added).
  let againMs;
  try {
    const t1 = Date.now();
    const s2 = await startServer(dir);
    againMs = Date.now() - t1;
    await s2.stop();
  } finally {
    rm(dir);
  }
  const line = `first start ${startMs} ms, next start ${againMs} ms; ` + results.map((r) => `${r.what} ${r.ms} ms (longest stall ${r.worst} ms${r.before.length ? `, after ${r.before.join(' and ')} ms on earlier tries` : ''}${r.gc ? `, longest garbage collection ${r.gc} ms` : ''})`).join('; ');
  console.log(`    libstall: ${line}`);
  for (const r of results) expect(r.worst < 30, `${r.what} held the server's process for ${r.worst} ms in one go (${line})`);
}

// ---------- emptying Recently deleted, as a rule (the window's part is in photos.cjs) ----------
async function emptyRule() {
  // As the app saves it: keptPhotos names every file of the library, and a memory lists a deleted picture
  // by its id (hidden, for Restore). Neither may keep a file; a name in a person's profile does.
  const dir = seedDir('libempty', (d, ev) => {
    d.keptPhotos = ['pz000001.jpg', 'pz000001.thumb.jpg', 'pz000002.jpg', 'pz000004.jpg', 'pz000005.jpg'];
    ev.items = ['pz000001'];
    d.people = [...(d.people || []), { id: 'pers0005', name: 'Ada', photo: { file: 'pz000005.jpg', thumb: 'pz000005.thumb.jpg' } }];
  });
  for (const n of ['pz000001.jpg', 'pz000001.thumb.jpg', 'pz000002.jpg', 'pz000004.jpg', 'pz000005.jpg', 'pz000006.jpg', 'pz000007.jpg', 'pz000008.jpg', 'pz000009.jpg', 'pz000010.jpg']) fs.writeFileSync(path.join(dir, 'photos', n), 'x');
  // Daily copies: one from long before today's deletions, one of a later day (which lists every deleted picture too).
  const copy = (day, more) => (fs.mkdirSync(path.join(dir, 'backups'), { recursive: true }), fs.writeFileSync(path.join(dir, 'backups', `allmylife-${day}.json`), JSON.stringify({ ...seedTimeline(), ...more })));
  copy('2020-01-01', { keptPhotos: ['pz000006.jpg'] });
  copy('2999-01-01', { keptPhotos: ['pz000001.jpg', 'pz000007.jpg'], spare: ['pz000007'] });
  // pz000004 is named by the Undo history only (a step that could bring it back).
  fs.writeFileSync(path.join(dir, 'undo-history.json'), JSON.stringify({ version: 1, stamp: seedTimeline().updatedAt, past: [{ label: 'x', diff: { lists: { events: { ch: [['e', null, '{"photos":[{"file":"pz000004.jpg"}]}', -1, 0]] } } } }], future: [] }));
  const code = `const s = require(${JSON.stringify(path.join(ROOT, 'server.js'))});
s.start(Number(process.env.ALLMYLIFE_PORT)).then(async (port) => {
  const L = s.library;
  const now = new Date().toISOString();
  await L.call('write', { by: 'import:t1', items: [
    { id: 'pz000001', kind: 'photo', origin: 'import', file: 'photos/pz000001.jpg', thumb: 'photos/pz000001.thumb.jpg', deleted_at: now },
    { id: 'pz000002', kind: 'photo', origin: 'import', file: 'photos/pz000002.jpg', deleted_at: now },
    { id: 'pz000003', kind: 'photo', origin: 'import', file: 'photos/pz000002.jpg' },
    { id: 'pz000004', kind: 'photo', origin: 'import', file: 'photos/pz000004.jpg', deleted_at: now },
    { id: 'pz000005', kind: 'photo', origin: 'import', file: 'photos/pz000005.jpg', deleted_at: now },
    { id: 'pz000006', kind: 'photo', origin: 'import', file: 'photos/pz000006.jpg', deleted_at: now },
    { id: 'pz000007', kind: 'photo', origin: 'import', file: 'photos/pz000007.jpg', deleted_at: now },
    { id: 'pz000008', kind: 'photo', origin: 'import', file: 'photos/pz000008.jpg', thumb: 'photos/pz000009.jpg', deleted_at: now },
    { id: 'pz000009', kind: 'photo', origin: 'import', file: 'photos/pz000004.jpg', thumb: 'photos/pz000009.jpg', deleted_at: now },
    { id: 'pa000001', deleted_at: now },
  ] });
  // Today's copy of the library has them in Recently deleted as well (that keeps nothing); one from before has pz000010.
  const fs = require('fs'), zlib = require('zlib'), dir = ${JSON.stringify(dir)};
  const copy = async (day) => {
    await L.call('snapshot', { file: dir + '/x.db' });
    fs.mkdirSync(dir + '/backups', { recursive: true });
    fs.writeFileSync(dir + '/backups/library-' + day + '.db.gz', zlib.gzipSync(fs.readFileSync(dir + '/x.db')));
    fs.rmSync(dir + '/x.db');
  };
  await L.call('write', { by: 'import:t1', items: [{ id: 'pz000010', kind: 'photo', origin: 'import', file: 'photos/pz000010.jpg' }] });
  await copy('2026-01-01');
  await L.call('write', { by: 'import:t1', items: [{ id: 'pz000010', deleted_at: now }] });
  await copy('2026-01-02');
  // A timeline or an Undo history that is damaged but still JSON names nothing: nothing may be emptied by it.
  const damaged = [];
  for (const name of ['allmylife.json', 'undo-history.json']) {
    const whole = fs.readFileSync(dir + '/' + name);
    for (const bad of ['{}', name === 'allmylife.json' ? '{"past":[],"future":[]}' : '{"layers":[],"events":[]}']) {
      fs.writeFileSync(dir + '/' + name, bad);
      const r = await s.emptyDeleted(['pz000001']).catch((err) => ({ removed: [], err: err.message }));
      damaged.push([name, bad, r.removed.length, fs.existsSync(dir + '/photos/pz000001.jpg')]);
    }
    fs.writeFileSync(dir + '/' + name, whole);
  }
  const five = await s.emptyDeleted(['pz000010']);
  const out = await s.emptyDeleted(['pz000001', 'pz000002', 'pz000004', 'pz000005', 'pz000006', 'pz000007', 'pz000008', 'pz000009', 'pa000001', 'pa000002']);
  const again = await s.emptyDeleted(['pz000001']);
  // What a backup would miss: a picture only the library has counts (pz000003's), one in Recently deleted doesn't (pz000006).
  const lacks = async () => (await (await fetch('http://127.0.0.1:' + port + '/api/backup.zip?check=1')).json()).missing;
  const had = await lacks();
  const put = (n, to) => fs.renameSync(dir + '/photos/' + n, dir + '/photos/' + to);
  put('pz000006.jpg', 'six.away');
  const deletedGone = await lacks();
  put('pz000002.jpg', 'two.away');
  const liveGone = await lacks();
  // One an Undo took away doesn't count either; a header photo that only the copy in profiles still names does, and is in the backup.
  await L.call('write', { by: 'import:t1', items: [{ id: 'pz000011', kind: 'photo', origin: 'import', file: 'photos/pz000011.jpg' }] });
  const added = await lacks();
  const undo = await L.call('stage', { id: 'cundo1', ops: [['itemrec', 'pz000011', null]] });
  await L.call('prepare', { names: ['cundo1'] });
  await L.call('done', { ids: ['cundo1'] });
  const undone = await lacks();
  const was = fs.readFileSync(dir + '/allmylife.json');
  const tl = JSON.parse(was);
  tl.profiles = { pers0009: { name: 'Bo', cover: { file: 'pz000012.jpg', thumb: 'pz000012.thumb.jpg' } } };
  fs.writeFileSync(dir + '/allmylife.json', JSON.stringify(tl));
  const profile = await lacks();
  fs.writeFileSync(dir + '/photos/pz000012.jpg', 'x');
  const profileIn = Buffer.from(await (await fetch('http://127.0.0.1:' + port + '/api/backup.zip')).arrayBuffer()).includes('photos/pz000012.jpg');
  fs.writeFileSync(dir + '/allmylife.json', was);
  // Photos that can't be read stop the backup, and its copy of the library doesn't stay behind.
  fs.renameSync(dir + '/photos', dir + '/photos-away');
  fs.writeFileSync(dir + '/photos', 'not a folder');
  const unread = (await fetch('http://127.0.0.1:' + port + '/api/backup.zip?check=1')).status;
  fs.rmSync(dir + '/photos');
  fs.renameSync(dir + '/photos-away', dir + '/photos');
  const leftover = fs.readdirSync(dir).filter((n) => /snapshot/.test(n));
  put('six.away', 'pz000006.jpg');
  put('two.away', 'pz000002.jpg');
  // Added again after emptying: there again; Undo of that takes it away again.
  const rec = { kind: 'photo', file: 'photos/pz000001.jpg' };
  const add = await L.call('stage', { id: 'cadd1', ops: [['itemrec', 'pz000001', rec]] });
  await L.call('prepare', { names: ['cadd1'] });
  await L.call('done', { ids: ['cadd1'] });
  await s.whenIdle(); await s.closeLibrary();
  process.stdout.write('\\nRESULT ' + JSON.stringify({ out, again, five, before: add.ops[0][3], lacks: [had, deletedGone, liveGone], added, undone, profile, profileIn, damaged, unread, leftover }) + '\\n'); process.exit(0);
});`;
  const child = spawn(process.execPath, ['-e', code], { env: { ...process.env, ALLMYLIFE_PORT: String(await freePort()), ALLMYLIFE_DATA_DIR: dir }, stdio: 'pipe', windowsHide: true });
  let text = '';
  child.stdout.on('data', (x) => (text += x));
  child.stderr.on('data', (x) => (text += x));
  await new Promise((r) => child.on('exit', r));
  try {
    const m = text.match(/\nRESULT (.*)\n/);
    expect(m, `emptying gave no answer: ${text.slice(0, 400)}`);
    const { out, again, five, before, lacks, added, undone, profile, profileIn, damaged, unread, leftover } = JSON.parse(m[1]);
    expect(unread >= 500 && !leftover.length, `a backup that can't read the photos: ${unread}, left behind: ${leftover.join(', ')}`);
    expect(damaged.length === 4 && damaged.every((d) => d[2] === 0 && d[3]), `emptying went ahead by a damaged file: ${JSON.stringify(damaged)}`);
    expect(added.photos === lacks[2].photos + 1 && undone.photos === lacks[2].photos, `a picture whose adding was undone still counts as missing: ${JSON.stringify([lacks[2], added, undone])}`);
    expect(profile.photos === undone.photos + 1 && profileIn, `a header photo named only by the copy in profiles: ${JSON.stringify([undone, profile, profileIn])}`);
    expect(lacks[1].photos === lacks[0].photos && lacks[2].photos === lacks[0].photos + 1, `what a backup would miss, then without a deleted picture's file, then without a kept one's too: ${JSON.stringify(lacks)}`);
    expect(!five.removed.length && /copy of the library holds/.test(five.kept[0].why), `a picture a daily copy from before still has was emptied: ${JSON.stringify(five)}`);
    const why = Object.fromEntries(out.kept.map((k) => [k.id, k.why]));
    expect(JSON.stringify(out.removed) === '["pz000001","pz000007"]', `emptying removed ${JSON.stringify(out.removed)} instead of pz000001 and pz000007 (only a later copy lists it): ${JSON.stringify(out.kept)}`);
    expect(/names/.test(why.pz000006 || ''), `a copy from before the deletion did not keep its picture: ${why.pz000006}`);
    expect(/another item uses/.test(why.pz000008 || '') && /names/.test(why.pz000009 || ''), `a file shared with a picture that stays: ${why.pz000008} / ${why.pz000009}`);
    expect(/another item uses/.test(why.pz000002 || '') && /names/.test(why.pz000004 || '') && /names/.test(why.pz000005 || '') && /names/.test(why.pa000001 || '') && /not in Recently deleted/.test(why.pa000002 || ''), `the reasons for keeping are wrong: ${JSON.stringify(why)}`);
    const left = fs.readdirSync(path.join(dir, 'photos'));
    expect(!left.includes('pz000001.jpg') && !left.includes('pz000001.thumb.jpg'), 'the emptied picture\'s files are still there');
    expect(['pz000002.jpg', 'pz000004.jpg', 'pz000005.jpg', 'pz000006.jpg', 'pz000008.jpg', 'pz000009.jpg', 'pa000001.jpg', 'pa000001.thumb.jpg'].every((n) => left.includes(n)), `a file still in use was removed: ${left.join(', ')}`);
    expect(!again.removed.length, 'emptying twice removed something again');
    const db = readDb(dir);
    expect(before === null && db.items.pz000001.state === 'stored' && !db.items.pz000001.deleted_at && db.items.pz000002.state !== 'gone', `an emptied picture added again: ${JSON.stringify([before, db.items.pz000001])}`);
  } finally {
    rm(dir);
  }
}

// ---------- 11. only a year, or a year and month, known ----------
async function yearOnly() {
  const dir = seedDir('libym');
  let s = await startServer(dir);
  try {
    // A library from before: no such column yet. The next start adds it and changes nothing else.
    const was = JSON.stringify(libOf(readDb(dir).items.pa000001));
    await s.stop();
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(path.join(dir, 'library.db'));
    db.exec('ALTER TABLE items DROP COLUMN taken_ym');
    db.close();
    s = await startServer(dir);
    expect(JSON.stringify(libOf(readDb(dir).items.pa000001)) === was, 'a library from before changed when it was opened');
    for (const bad of ['1988-13', '1988-00', '88', '1988-07-20', '', 1988]) {
      const r = await request(s.port, 'POST', '/api/library/stage', { body: JSON.stringify({ id: 'bad', ops: [['set', 'pa000001', 'taken_ym', bad]] }) });
      expect(r.status !== 200 || !JSON.parse(r.body).ok, `the library took ${JSON.stringify(bad)} for a year or month: ${r.status} ${r.body}`);
    }
    const tl = JSON.parse((await request(s.port, 'GET', '/api/data')).body);
    expect((await stageHttp(s.port, 'ym1', [['set', 'pa000001', 'taken', null], ['set', 'pa000001', 'taken_ym', '1988-07'], ['set', 'pa000001', 'taken_from', 'you'], ['set', 'pa000002', 'taken_ym', '1988'], ['set', 'pa000002', 'taken_from', 'you']])).ok, 'a year and month was not taken');
    const r = await putTimeline(s.port, { ...tl, updatedAt: 'ym', libraryId: readDb(dir).meta.libraryId, libCommits: ['ym1'] }, tl.updatedAt);
    expect(r.status === 200, `saving it answered ${r.status} ${r.body}`);
    // What the app reads from the files later never takes the place of what you set.
    await testOp(s.port, 'write', { by: 'bg', items: [{ id: 'pa000001', taken: '2020-01-01T10:00:00', taken_ym: null, taken_from: 'exif', w: 777 }] });
    const it = readDb(dir).items;
    expect(it.pa000001.taken_ym === '1988-07' && it.pa000001.taken === null && it.pa000001.taken_from === 'you' && it.pa000001.w === 777 && it.pa000002.taken_ym === '1988', `the library holds ${JSON.stringify([it.pa000001, it.pa000002])}`);
  } finally {
    await s.stop();
    rm(dir);
  }
}

module.exports = { stageHttp, oldRelease, undoBoth, crashSteps, twoWindows, beacon, importRefuses, convert, missingForeign, restoreRoundTrip, stalls, emptyRule, yearOnly, seedDir, readDb, startServer, request, testOp, putTimeline, savedFile, waitFor, zipFile, undoPage, redoPage, tmpDir, rm, expect, PICS, VID, libChange };
