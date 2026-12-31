/*
 * A backup's timeline and its library go in together or not at all: a full drive, a file another program holds, a stop at
 * any step, a second AllMyLife on the folder, late and repeated saves. Two libraries that share nothing but a picture's
 * name: another id, another number of items, other words.
 * Four checks, each with folders and ports of its own, so they can run side by side:
 *   npm test -- --only restoreroom    room, held files, late and repeated saves, what a backup takes and what stays
 *   npm test -- --only restorestops   stops at every step, starts after them, a second AllMyLife, a newer one's library
 *   npm test -- --only restorewindow  in the page: what it says and shows, late saves, Undo and Redo, the desktop's own way
 *   npm test -- --only restorefaults  another file by the same name, the last photo, a change not saved or settled, two windows
 *   npm test -- --only restoreapp     in the real desktop app: Settings, Restore, Undo, Redo, and its next start
 *   AML_RESTORE=held,second npm test -- --only restoreroom     only those steps, whichever check they are in
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const D = require('./library-db.cjs');
const L = require('./library-import.cjs');
const { expect, tmpDir, rm, waitFor } = D;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const eq = (a, b, what) => expect(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)} instead of ${JSON.stringify(b)}`);
const WINDOWS = process.platform === 'win32';
// [title, items, a caption, does the timeline name the library that is there]
const NOW = ['Now', 4, 'Now', true];
const BACKUP = ['Backup', 6, 'In the backup', true];

// Another program holds the file: share is what others may do with it meanwhile ('None', 'ReadWrite', 'Delete'). → end()
async function hold(file, share = 'None', ms = 0) {
  const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$f = [IO.File]::Open('${file.replace(/'/g, "''")}', 'Open', 'Read', '${share}'); [Console]::Out.WriteLine('held'); ${ms ? `Start-Sleep -Milliseconds ${ms}` : '[void][Console]::In.ReadLine()'}; $f.Close()`], { windowsHide: true });
  let out = '';
  let err = '';
  p.stdout.on('data', (d) => (out += d));
  p.stderr.on('data', (d) => (err += d));
  const gone = new Promise((r) => p.once('exit', r));
  await waitFor(() => out.includes('held') || p.exitCode !== null, 'the file was never held', 20000);
  expect(out.includes('held'), `the file couldn't be held: ${err}`);
  return async () => {
    p.stdin.end('\n');
    await gone;
  };
}

// A folder with a life of its own, another one's backup, and what is done with them.
async function box(name, { none = false } = {}) {
  const files = tmpDir(`restore-${name}-files`);
  const fails = path.join(files, 'fails.txt'); // while it is there, its words fail (failing, lib/library-worker.cjs)
  const dir = D.seedDir(`restore-${name}`);
  const o = { files, dir, servers: [], holds: [] };
  o.at = (n) => path.join(dir, n);
  o.has = (n) => fs.existsSync(o.at(n));
  o.fail = (words) => (words ? fs.writeFileSync(fails, words) : fs.rmSync(fails, { force: true }));
  // The server stands still at this step for as long as its word (wait-<step>) is there.
  o.reached = async (step) => {
    await waitFor(() => fs.existsSync(`${fails}.${step}`), `it never came to “${step}”`, 20000);
    fs.rmSync(`${fails}.${step}`);
  };
  // As another AllMyLife's save, at a moment of its own.
  o.put = (tl) => fs.writeFileSync(o.at('allmylife.json'), JSON.stringify(tl));
  o.start = async (env = {}, more = {}) => {
    const s = await D.startServer(dir, { env: { ALLMYLIFE_TEST_SWAP: fails, ...env }, ...more });
    o.servers.push(s);
    if (!more.second) o.s = s;
    return s;
  };
  o.stop = async () => {
    for (const s of o.servers.splice(0)) await s.stop();
  };
  o.hold = async (n, ...how) => {
    const end = await hold(o.at(n), ...how);
    o.holds.push(end);
    return end;
  };
  o.req = (method, p, body, headers = {}, s = o.s) => D.request(s.port, method, p, { ...(body === undefined ? {} : { body: Buffer.isBuffer(body) ? body : JSON.stringify(body) }), headers });
  o.upload = async () => o.req('PUT', '/api/library/restore', o.lib, { 'Content-Type': 'application/octet-stream' });
  o.saved = () => D.savedFile(dir);
  o.stamp = () => String((o.saved() || {}).updatedAt ?? '');
  o.is = () => {
    const t = o.saved();
    let db = null;
    try {
      db = D.readDb(dir);
    } catch {}
    return [t && t.title, db && Object.keys(db.items).length, db && db.items.pa000001.caption, !!(t && db) && t.libraryId === db.meta.libraryId];
  };
  // The save that brings the backup, as its window sends it (again).
  o.begin = async () => {
    const r = JSON.parse((await o.upload()).body);
    o.tl = { ...o.theirs, title: 'Backup', updatedAt: 'backup', libraryId: r.libraryId, libRestore: r.mark, libCommits: [] };
    o.base = o.stamp();
    return o.tl;
  };
  o.send = (tl = o.tl, base = o.base, headers = {}, s = o.s) => D.putTimeline(s.port, tl, base, headers);
  // A window opened now, as the page has it: the timeline and the library it was given, and its save.
  o.window = async (at) => {
    const s = at || o.s;
    const { libRestore, ...t } = JSON.parse((await o.req('GET', '/api/data', undefined, {}, s)).body);
    if (libRestore) t.libRestored = libRestore; // (as the page does)
    const got = await o.req('GET', '/api/library', undefined, {}, s);
    const l = JSON.parse(got.body);
    const on = got.headers['x-allmylife-library'] === 'on';
    const base = String(t.updatedAt ?? '');
    return { on, lib: l, title: t.title, save: (more = {}, headers = {}) => o.send({ ...t, ...(on ? { libraryId: l.libraryId } : {}), ...more }, base, headers, at || o.s) };
  };
  o.library = async (s = o.s) => {
    const r = await o.req('GET', '/api/library', undefined, {}, s);
    const j = JSON.parse(r.body);
    return [r.headers['x-allmylife-library'] || j.state, j.items ? j.items.length : 0];
  };
  o.stage = (id, words, s = o.s) => o.req('POST', '/api/library/stage', { id, pending: [], ops: [['set', 'pa000001', 'caption', words]] }, {}, s);
  // Is an import free to begin (or does it say it is held)?
  o.importFree = async () => {
    const from = path.join(files, 'pictures');
    fs.mkdirSync(from, { recursive: true });
    fs.writeFileSync(path.join(from, 'one.jpg'), 'x');
    const c = L.client(o.s.port);
    const r = await c.api('POST', '/import/scan', { source: await c.offer({ paths: [from] }) });
    if (r.status === 503) return false;
    expect(r.status === 200, `an import can’t begin: ${r.status} ${JSON.stringify(r.json)}`);
    await c.ok('POST', '/import/cancel', {});
    return true;
  };
  // Nothing of a restore is left lying about.
  o.clean = (what) => {
    const left = fs.readdirSync(dir).filter((n) => /restore|before-|upload|\.part$|\.tmp$|damaged/.test(n));
    eq(left, [], `${what}, left in the folder`);
  };
  o.page = async (s, fn, loaded = true) => {
    const b = await require('./browser.cjs').open({ port: s.port, dataDir: dir, attach: true, width: 1280, height: 860 });
    try {
      await b.waitFor(`window.__allmylifeUndo && __allmylifeUndo.lib${loaded ? ' && __allmylifeUndo.lib.state().loaded' : ''}`, 20000);
      await fn(b);
    } finally {
      await b.close();
    }
  };
  o.end = async () => {
    for (const end of o.holds) await end();
    await o.stop();
    rm(dir);
    rm(files);
  };
  try {
    // The backup: another folder's, with two pictures more.
    const other = D.seedDir(`restore-${name}-other`);
    const s = await D.startServer(other);
    try {
      await D.testOp(s.port, 'write', { by: 'bg', items: [{ id: 'pa000001', caption: 'In the backup' }, ...['th000001', 'th000002'].map((id) => ({ id, kind: 'photo', origin: 'memory', file: `photos/${id}.jpg`, state: 'stored' }))] });
      const zip = (await D.request(s.port, 'GET', '/api/backup.zip')).buf;
      o.zip = zip;
      o.lib = D.zipFile(zip, 'library.db');
      o.theirs = JSON.parse(D.zipFile(zip, 'allmylife.json').toString('utf8'));
    } finally {
      await s.stop();
      rm(other);
    }
    await o.start();
    await D.testOp(o.s.port, 'write', { by: 'bg', items: [{ id: 'pa000001', caption: 'Now' }] });
    const first = o.saved();
    const { libraryId } = JSON.parse((await o.req('GET', '/api/library')).body);
    expect((await o.send({ ...first, title: 'Now', updatedAt: 'now', libraryId }, String(first.updatedAt ?? ''))).status === 200, 'the timeline couldn’t be saved');
    if (none) {
      await o.stop();
      fs.rmSync(o.at('allmylife.json'));
      await o.start();
    }
    eq(o.is(), none ? [null, 4, 'Now', false] : NOW, 'before anything');
    return o;
  } catch (err) {
    await o.end();
    throw err;
  }
}
const WORDS = { full: /enough room/, held: /another program/i };
function refused(r, status, words, what) {
  expect(r.status === status && WORDS[words].test(r.body), `${what}: ${r.status} ${r.body.slice(0, 300)}`);
}
// The restore isn't all in place: nothing can be done, whoever asks, and each time it says why.
async function nothingGoes(o, what, words = 'held', s = o.s) {
  const status = words === 'full' ? 507 : 503;
  const files = () => ['allmylife.json', 'undo-history.json'].map((n) => (o.has(n) ? fs.readFileSync(o.at(n), 'utf8') : null)).join();
  const was = files();
  refused(await o.send({ ...o.saved(), libRestore: undefined, title: 'On top', updatedAt: 'on top' }, o.stamp(), {}, s), status, words, `${what}, a save`);
  refused(await o.send({ ...o.saved(), libRestore: undefined, title: 'On top', updatedAt: 'on top' }, 'x', { 'X-AllMyLife-Force': '1' }, s), status, words, `${what}, a forced save`);
  refused(await o.req('POST', '/api/data?base=x', { ...o.saved(), title: 'On top' }, {}, s), status, words, `${what}, a closing window’s save`);
  refused(await o.req('PUT', '/api/history', { stamp: o.stamp(), past: [], future: [] }, {}, s), status, words, `${what}, the Undo steps`);
  refused(await o.req('GET', '/api/backup.zip?check=1', undefined, {}, s), status, words, `${what}, a backup`);
  refused(await o.stage('nogo1', 'No', s), 423, words, `${what}, a change to a photo`);
  refused(await o.req('POST', '/api/library/empty', { ids: ['pa000001'] }, {}, s), 423, words, `${what}, emptying`);
  refused(await o.req('POST', '/api/library/unused', { files: ['pa000001.jpg'] }, {}, s), 423, words, `${what}, deleting`);
  refused(await o.req('PUT', '/api/library/restore', o.lib, { 'Content-Type': 'application/octet-stream' }, s), 423, words, `${what}, another backup`);
  refused(await o.req('POST', '/api/library/keep/check', {}, {}, s), 423, words, `${what}, Check my files`);
  refused(await o.req('POST', '/api/library/import/remove', { id: 'impabcdefgh1' }, {}, s), 423, words, `${what}, removing an import`);
  eq(await o.library(s), ['busy', 0], `${what}, the library`);
  eq(files(), was, `${what}, the files`);
}

// ---------- for the steps in a page ----------
const TOAST = `(document.querySelector('#toast').hidden ? '' : document.querySelector('#toast').innerText)`;
// The memories as the page holds them, in one order of fields, without the moment of saving.
const PAGE = `(() => { const sort = (v) => Array.isArray(v) ? v.map(sort) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sort(v[k])])) : v; return JSON.stringify(sort({ ...__allmylifeUndo.data(), updatedAt: '' })); })()`;
// The page's waiting goes ten times as fast, and its saves are counted.
const HURRY = `(() => { if (window.__saves !== undefined) return; const wait = window.setTimeout; window.setTimeout = (f, ms, ...a) => wait(f, (ms || 0) / 10, ...a); const real = window.fetch; window.__saves = 0; window.fetch = (u, x = {}) => { if (u === 'api/data' && x.method === 'PUT') window.__saves++; return real(u, x); }; })(), 1`;
// The desktop app's picker, for the page's restore only: it offers this file to the server, as electron/main.cjs does.
const DESKTOP = (file) => `(() => {
  const desk = { backup: { get: async () => null, onState() {}, pickRestore: async () => {
    const r = await (await fetch('/api/library/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: ${JSON.stringify(JSON.stringify({ op: 'backup', args: { file } }))} })).json();
    return { token: r.token, name: ${JSON.stringify(path.basename(file))}, modified: Date.now() };
  } }, getUpdateState: async () => null, onUpdateState() {} };
  Object.defineProperty(window, 'allmylifeDesktop', { get: () => (/app\\.js/.test(new Error().stack.split('\\n').slice(2, 3).join()) ? desk : undefined) });
})();`;
const COUNT = `Number(document.querySelector('#photosCount').textContent.replace(/[^0-9]/g, ''))`;
// A backup given the browser's way; and restored, up to its Replace.
async function dropHere(b, zip) {
  await b.ev(`(() => { document.querySelector('#toast').hidden = true; const raw = atob(${JSON.stringify(zip.toString('base64'))}); const u = Uint8Array.from(raw, (c) => c.charCodeAt(0)); const dt = new DataTransfer(); dt.items.add(new File([u], 'AllMyLife backup 2026-12-20.zip', { type: 'application/zip' })); const i = document.querySelector('#importFile'); i.files = dt.files; i.dispatchEvent(new Event('change')); })(), 1`);
}
async function restoreHere(b, zip) {
  await dropHere(b, zip);
  await b.waitFor(`/Replace your timeline/.test(document.querySelector('#modalCard').innerText)`, 15000);
  await b.click('#modal [data-yes]');
}
// The desktop's way, up to its question.
async function pickHere(b, zip, bytes) {
  fs.writeFileSync(zip, bytes);
  await b.ev(`document.querySelector('#toast').hidden = true, document.querySelector('#menu [data-act="settings"]').click(), 1`);
  await b.waitFor(`!!document.querySelector('#modal [data-restore]')`, 10000);
  await b.ev(`document.querySelector('#modal [data-restore]').click(), 1`);
  await b.waitFor(`/Replace your timeline/.test(document.querySelector('#modalCard').innerText)`, 15000);
}
// …and what it says at the end.
async function says(b, words, what = 'the restore') {
  await b.waitFor(`${words}.test(${TOAST})`, 30000).catch(async () => { throw new Error(`${what} never said ${words}, but “${await b.ev(TOAST)}”; the dialog says “${await b.ev(`document.querySelector('#modal').hidden ? '' : document.querySelector('#modalCard').innerText`)}”; ${JSON.stringify(await b.ev('__allmylifeUndo.lib.state()'))}`); });
}
// A .zip of these files, stored: [[name, bytes]].
function zipOf(files) {
  const parts = [];
  const central = [];
  let at = 0;
  for (const [name, bytes, small] of files) { // (small: packed)
    const n = Buffer.from(name);
    const whole = Buffer.from(bytes);
    const d = small ? require('zlib').deflateRawSync(whole) : whole;
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0);
    h.writeUInt16LE(20, 4);
    if (small) h.writeUInt16LE(8, 8);
    h.writeUInt32LE(require('zlib').crc32(whole), 14);
    h.writeUInt32LE(d.length, 18);
    h.writeUInt32LE(whole.length, 22);
    h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    h.copy(c, 6, 4, 28);
    c.writeUInt32LE(at, 42);
    central.push(c, n);
    parts.push(h, n, d);
    at += 30 + n.length + d.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dir, end]);
}
// The server's clock is this file's number of minutes ahead, and its long timers go by it.
function clockFile(o, clock) {
  const tick = path.join(o.files, 'clock.cjs');
  fs.writeFileSync(tick, `const real = Date.now; Date.now = () => { let n = 0; try { n = Number(require('fs').readFileSync(${JSON.stringify(clock)}, 'utf8')); } catch {} return real() + n * 60000; };
    const wait = setTimeout; global.setTimeout = (f, ms, ...a) => { if (!(ms > 600000)) return wait(f, ms, ...a); const due = Date.now() + ms; const t = setInterval(() => { if (Date.now() >= due) (clearInterval(t), f(...a)); }, 50); return t; };`);
  return tick;
}

const STEPS = {
  // No room: found out before anything has changed, and later still.
  async room(o) {
    await o.begin();
    o.fail('ready');
    refused(await o.send(), 507, 'full', 'a restore on a full drive');
    eq([o.is(), o.has('library.restore.db')], [NOW, true], 'after it');
    eq((await (await o.window()).save({ title: 'Edited', updatedAt: 'edited' })).status, 200, 'an ordinary save after it');
    o.fail();
    eq([(await o.send(o.tl, 'edited')).status, o.is()], [200, BACKUP], 'sent again, with room');
    o.clean('with room');
    // Room before the timeline is written, and none after.
    await o.begin();
    o.fail('late');
    refused(await o.send({ ...o.tl, title: 'Again' }), 507, 'full', 'a drive that fills on the way');
    eq(o.is(), BACKUP, 'after that');
  },
  // Its file is held at first, and by the next try the drive is full: that is what it says.
  async heldThenFull(o) {
    await o.begin();
    o.fail('rename');
    refused(await o.send(), 503, 'held', 'a restore whose file is held');
    o.fail('ready');
    refused(await o.send(), 507, 'full', 'sent again on a full drive');
    expect(!/by itself/.test((await o.send()).body), 'it promises to go on by itself');
  },
  // Held: nothing was restored, and everything goes on as before.
  async held(o) {
    await o.begin();
    for (const words of ['rename', 'in']) {
      o.fail(words);
      for (let i = 0; i < 2; i++) {
        refused(await o.send(), 503, 'held', `a restore whose file is held (${words})`);
        eq([o.is(), o.has('library.restore.db')], [NOW, true], 'after it');
      }
      eq(await o.library(), ['on', 4], 'the library');
    }
    // Who asks for the timeline while it is tried is never given the backup's.
    const trying = o.send();
    const seen = [];
    for (let i = 0; i < 12; i++) {
      seen.push(o.window().then((w) => [w.title, w.lib.items.length]));
      await sleep(40);
    }
    refused(await trying, 503, 'held', 'once more');
    eq([...new Set((await Promise.all(seen)).map(String))], ['Now,4'], 'what windows opened meanwhile were given');
    const w = await o.window();
    eq([(await o.stage('ch1', 'Changed')).status, (await w.save({ title: 'Edited', updatedAt: 'edited', libCommits: ['ch1'] })).status, o.is()], [200, 200, ['Edited', 4, 'Changed', true]], 'another window meanwhile');
    eq([(await o.send()).status, o.is()[0]], [409, 'Edited'], 'the restore, once another window has saved');
    expect(await waitFor(() => o.importFree(), 'an import can begin'), 'an import is held');
    o.fail();
    const r = await o.send(o.tl, 'edited');
    eq([r.status, r.status === 200 && JSON.parse(r.body).libSwapped, o.is()], [200, true, BACKUP], 'sent again, once it is free');
    o.clean('once it is free');
    await o.stop();
    await o.start();
    eq([o.is(), await o.library()], [BACKUP, ['on', 6]], 'after a start');
  },
  // A window opened after a restore that failed stages a change: saved, it is there; or the window is told.
  async stagedAfter(o) {
    await o.begin();
    o.fail('rename');
    await o.send();
    const w = await o.window();
    eq((await o.stage('ch1', 'Changed')).status, 200, 'a change after the refused restore');
    o.fail();
    const r = await w.save({ title: 'Edited', updatedAt: 'edited', libCommits: ['ch1'] });
    expect(r.status === 409 || (r.status === 200 && o.is()[2] === 'Changed'), `the change was lost without a word: ${r.status}, “${o.is()[2]}”`);
    await o.stop();
    await o.start();
    eq([(await o.library())[0], o.is()[3]], ['on', true], 'after a start');
  },
  // …and one staged at any moment of the restore's own save.
  async stagedBetween(o) {
    for (let i = 0; i < 14; i++) {
      await o.begin();
      const w = await o.window();
      const id = `between${i}`;
      const title = `Backup ${i}`;
      const saving = o.send({ ...o.tl, title, updatedAt: title });
      await sleep(i * 3);
      const [r, st] = await Promise.all([saving, o.stage(id, `Between ${i}`)]);
      eq([r.status, st.status, o.is()[0]], [200, 200, title], `round ${i}`);
      if (w.title !== title) eq((await w.save({ updatedAt: `x${i}`, libCommits: [id] })).status, 409, `round ${i}, that window’s save`);
      const now = o.saved();
      const f = await o.send({ ...now, libRestore: undefined, updatedAt: `f${i}`, libCommits: [id] }, now.updatedAt);
      expect(f.status === 409 || (f.status === 200 && o.is()[2] === `Between ${i}`), `round ${i}: the change was lost without a word: ${f.status}, “${o.is()[2]}”`);
    }
  },
  // A window that loaded after a failed restore never pairs the timeline with another library's id.
  async rightLibrary(o) {
    const before = await o.window();
    await o.begin();
    o.fail('rename');
    await o.send();
    const w = await o.window();
    o.fail();
    eq([(await w.save({ updatedAt: 'edited' })).status, o.is()[3]], [200, true], 'the save of a window opened after it');
    await o.stop();
    await o.start();
    eq(await o.library(), ['on', 4], 'after a start');
    // A window from before a restore, kept over it: its library isn't here any more.
    await o.begin();
    eq((await o.send()).status, 200, 'the restore');
    const r = await before.save({ updatedAt: 'kept' }, { 'X-AllMyLife-Force': '1' });
    expect(r.status === 409 && /^Library/.test(r.body), `kept over a restore: ${r.status} ${r.body}`);
    eq(o.is(), BACKUP, 'after that');
    // …and once the restore is a while ago.
    eq((await (await o.window()).save({ title: 'Later', updatedAt: 'later' })).status, 200, 'a save after it');
    await o.stop();
    await o.start();
    const again = await before.save({ updatedAt: 'kept' }, { 'X-AllMyLife-Force': '1' });
    expect(again.status === 409 && /^Library/.test(again.body), `kept over a restore, later: ${again.status} ${again.body}`);
  },
  // A stop with the timeline written; at the start the waiting library can't be read, though it could be deleted.
  async startHeld(o) {
    if (!WINDOWS) return;
    for (const share of ['None', 'Delete']) {
      await o.stop();
      await o.start({ ALLMYLIFE_TEST_CRASH: 'swapped' });
      await o.begin();
      await o.send().catch(() => null);
      await o.s.dead;
      eq(o.saved().title, 'Backup', 'the stop');
      const free = await o.hold('library.restore.db', share);
      await o.start();
      expect(o.has('library.restore.db'), `the waiting library was thrown away (${share})`);
      await nothingGoes(o, `held at a start (${share})`);
      await free();
      eq([(await o.window()).lib.items.length, await o.library(), o.is()], [6, ['on', 6], BACKUP], 'the next load');
      eq((await o.send()).status, 200, 'the window that restored it, sending it again');
      o.clean('settled');
      // The same with library.db, which has to go.
      if (share === 'None') {
        await o.stop();
        await o.start({ ALLMYLIFE_TEST_CRASH: 'swapped' });
        await o.begin();
        await o.send({ ...o.tl, title: 'Third', updatedAt: 'third' }).catch(() => null);
        await o.s.dead;
        const f2 = await o.hold('library.db');
        await o.start();
        refused(await o.send({ ...o.tl, title: 'Later', updatedAt: 'later' }, 'third'), 503, 'held', 'library.db held at a start');
        await f2();
        eq([(await o.send({ ...o.saved(), libRestore: undefined, title: 'Later', updatedAt: 'later' }, 'third')).status, o.is()], [200, ['Later', 6, 'In the backup', true]], 'the next save');
      }
    }
  },
  // The timeline can't be read at the start, or is damaged: nobody can say whose the waiting library is.
  async startBlind(o) {
    await o.stop();
    await o.start({ ALLMYLIFE_TEST_CRASH: 'swapped' });
    await o.begin();
    await o.send().catch(() => null);
    await o.s.dead;
    const whole = fs.readFileSync(o.at('allmylife.json'));
    fs.writeFileSync(o.at('allmylife.json'), whole.subarray(0, 100));
    await o.start();
    expect(o.has('library.restore.db'), 'the waiting library was thrown away for a damaged timeline');
    // A backup is the way out, and keeps it too.
    const was = fs.readFileSync(o.at('library.restore.db'));
    eq((await o.upload()).status, 200, 'a backup, over a damaged timeline');
    const kept = fs.readdirSync(o.at('backups')).filter((n) => /^library-waiting-/.test(n));
    expect(kept.length === 1 && fs.readFileSync(o.at(`backups/${kept[0]}`)).equals(was), 'the library that waited wasn’t kept');
    await o.stop();
    fs.writeFileSync(o.at('library.restore.db'), was);
    fs.writeFileSync(o.at('allmylife.json'), whole);
    if (WINDOWS) {
      const free = await o.hold('allmylife.json');
      await o.start();
      expect(o.has('library.restore.db'), 'the waiting library was thrown away for a timeline that is held');
      await free();
    } else await o.start();
    eq([await o.library(), o.is()], [['on', 6], BACKUP], 'once it can be read');
  },
  // A second AllMyLife on the folder.
  async second(o) {
    // It has the library open, so nothing can take its place: nothing is restored, until it is closed.
    const other = await o.start({}, { second: true });
    eq(await o.library(other), ['busy', 4], 'the second one');
    await o.begin();
    if (WINDOWS) {
      refused(await o.send(), 503, 'held', 'a restore with a second AllMyLife open');
      eq(o.is(), NOW, 'after it');
    }
    await other.stop();
    eq([(await o.send()).status, o.is()], [200, BACKUP], 'once that one is closed');
    // A restore stopped halfway: the second one doesn't save over it either.
    await o.stop();
    await o.start({ ALLMYLIFE_TEST_CRASH: 'swapped' });
    await o.begin();
    await o.send({ ...o.tl, title: 'Third', updatedAt: 'third' }).catch(() => null);
    await o.s.dead;
    o.fail('rename');
    await o.start();
    const two = await o.start({}, { second: true });
    await nothingGoes(o, 'the second one', 'held', two);
    await nothingGoes(o, 'the first one');
    o.fail();
    eq([await o.library(), await o.library(two)], [['on', 6], ['busy', 6]], 'once it is free');
    const w = await o.window(two);
    eq([(await w.save({ title: 'From the second', updatedAt: 'second' })).status, o.is()], [200, ['From the second', 6, 'In the backup', true]], 'a save there');
    await o.stop();
    await o.start();
    eq([await o.library(), o.is()[3]], [['on', 6], true], 'after a start');
  },
  // A second one that was open before the first one's restore stopped halfway.
  async secondBefore(o) {
    await o.stop();
    await o.start();
    const two = await o.start({}, { second: true });
    await o.begin();
    await o.s.stop();
    // (As the stop leaves it.)
    fs.writeFileSync(o.at('allmylife.json'), JSON.stringify(o.tl));
    await o.start();
    refused(await o.send({ ...o.tl, libRestore: undefined, title: 'On top', updatedAt: 'top' }, 'backup', {}, two), 503, 'held', 'a save in the one that was open');
    eq([await o.library(), o.is()], [['on', 6], BACKUP], 'the first one goes on: the second has let go of the old library');
  },
  // The restore's save is late: the window has edited on, and its closing save came first.
  async late(o) {
    await o.begin();
    const more = { ...o.tl, title: 'Edited on', updatedAt: 'edited on' };
    eq((await o.req('POST', '/api/data?base=now&base=backup', more)).status, 200, 'the closing window’s save');
    const r = await o.send();
    eq([r.status, o.is()], [409, ['Edited on', 6, 'In the backup', true]], 'the older save, after it');
    // The very same one, sent again as its answer got lost, is done already.
    const again = await o.send(more, 'now');
    eq([again.status, again.status === 200 && JSON.parse(again.body).libSwapped], [200, true], 'the same save again');
    // A later one that still names the restore brings the library changes it carries.
    eq((await o.stage('since1', 'Changed since')).status, 200, 'a change after the restore');
    eq([(await o.send({ ...more, title: 'Later', updatedAt: 'later', libCommits: ['since1'] }, 'edited on')).status, o.is()], [200, ['Later', 6, 'Changed since', true]], 'a later save that still names the restore');
  },
  // A newer AllMyLife's library, waiting for it: read or not at first, this version never changes it.
  async newer(o) {
    await o.stop();
    await o.start({ ALLMYLIFE_TEST_CRASH: 'swapped' });
    await o.begin();
    await o.send().catch(() => null);
    await o.s.dead;
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(o.at('library.restore.db'));
    db.exec("UPDATE meta SET value = '99' WHERE key = 'schema'");
    db.close();
    const was = fs.readFileSync(o.at('library.restore.db'));
    for (const ms of WINDOWS ? [0, 700, 1000, 1400, 1800, 6000] : [0]) {
      const free = ms ? await o.hold('library.restore.db', 'None', ms) : null;
      await o.start();
      if (free) await free();
      const got = await o.library();
      expect(o.has('library.restore.db') && fs.readFileSync(o.at('library.restore.db')).equals(was), `the newer library was changed, or put in place (held for ${ms} ms)`);
      eq(got, ['newer', 6], `held for ${ms} ms`);
      await o.stop();
    }
  },
  // Once it is in, nothing that comes after says otherwise, and imports go on.
  async after(o) {
    const deny = (on) => execFileSync('icacls', [o.at('backups'), on ? '/deny' : '/remove:d', on ? `${process.env.USERNAME}:(RD)` : process.env.USERNAME], { stdio: 'ignore', windowsHide: true });
    await o.begin();
    if (WINDOWS) deny(true);
    else o.fail('list');
    let r;
    try {
      r = await o.send();
    } finally {
      if (WINDOWS) deny(false);
      o.fail();
    }
    eq([r.status, o.is()], [200, BACKUP], 'a restore whose old copies can’t be listed');
    expect(await o.importFree(), 'imports stay held after it');
    // In place, and it can't be opened at once.
    await o.begin();
    o.fail('open');
    eq((await o.send({ ...o.tl, title: 'Again', updatedAt: 'again' })).status, 200, 'a restore whose library can’t be opened at once');
    refused(await o.send({ ...o.tl, libRestore: undefined, title: 'On top', updatedAt: 'top' }, 'again'), 503, 'held', 'a save meanwhile');
    o.fail();
    eq([await o.library(), o.is()], [['on', 6], ['Again', 6, 'In the backup', true]], 'the next load');
    expect(await o.importFree(), 'imports stay held after that');
    // The old one can't be opened again at once.
    await o.begin();
    o.fail('rename open');
    refused(await o.send({ ...o.tl, title: 'No', updatedAt: 'no' }), 503, 'held', 'a restore that is refused, and the old library doesn’t open');
    eq([o.is(), (await o.stage('nogo1', 'No')).status], [['Again', 6, 'In the backup', true], 423], 'after it');
    o.fail();
    eq([(await o.send({ ...o.tl, title: 'Third', updatedAt: 'third' })).status, o.is()[0]], [200, 'Third'], 'the next try');
    expect(await o.importFree(), 'imports stay held at the end');
    o.clean('at the end');
  },
  // The backup's photos stay for as long as a window goes on trying, and while another window puts its own back.
  async photosStay(o) {
    const clock = path.join(o.files, 'clock.txt');
    fs.writeFileSync(clock, '0');
    await o.stop();
    await o.start({}, { tick: clockFile(o, clock) });
    const empties = async () => (await o.req('POST', '/api/library/unused', { files: ['none0001.jpg'] })).status;
    await o.begin();
    o.fail('rename');
    for (const minutes of [0, 14, 28, 42]) {
      fs.writeFileSync(clock, String(minutes));
      await o.send();
      eq(await empties(), 409, `deleting, ${minutes} minutes into it`);
    }
    fs.writeFileSync(clock, '60');
    o.fail();
    for (let i = 0; i < 2; i++) await o.req('POST', '/api/library/restoring');
    await o.begin();
    eq([(await o.send()).status, await empties()], [200, 409], 'one window’s backup is in, the other’s photos are on their way');
    await o.begin();
    eq([(await o.send({ ...o.tl, title: 'Two', updatedAt: 'two' })).status, await empties()], [200, 200], 'both are in');
  },
  // A backup made after a restore that failed holds a timeline and its own library.
  async backup(o) {
    await o.begin();
    o.fail('rename');
    await o.send();
    const z = (await o.req('GET', '/api/backup.zip')).buf;
    fs.mkdirSync(path.join(o.files, 'zip'));
    fs.writeFileSync(path.join(o.files, 'zip', 'library.db'), D.zipFile(z, 'library.db'));
    const t = JSON.parse(D.zipFile(z, 'allmylife.json').toString('utf8'));
    const db = D.readDb(path.join(o.files, 'zip'));
    eq([t.title, Object.keys(db.items).length, t.libraryId === db.meta.libraryId], ['Now', 4, true], 'the backup');
  },
  // Going back fails too: nothing goes until it is settled, by the next load, the next save or a start.
  async noWayBack(o) {
    for (const [words, how] of [['rename back', 'load'], ['in putback', 'save'], ['in back', 'start'], ['late back', 'load']]) {
      await o.begin();
      const title = `Backup, ${words}`;
      const tl = { ...o.tl, title, updatedAt: title };
      const full = words === 'late back';
      o.fail(words);
      refused(await o.send(tl), full ? 507 : 503, full ? 'full' : 'held', words);
      eq(o.saved().title, title, words);
      await nothingGoes(o, words, full ? 'full' : 'held');
      if (how === 'start') {
        await o.stop();
        await o.start();
        await nothingGoes(o, `${words}, after a start`);
      }
      o.fail();
      if (how === 'load') eq(await o.library(), ['on', 6], `${words}, the next load`);
      if (how === 'start') {
        await o.stop();
        await o.start();
      }
      const r = await o.send(tl);
      eq([r.status, o.is(), await o.library()], [200, [title, 6, 'In the backup', true], ['on', 6]], `${words}, its window’s next try`);
      expect(await o.importFree(), `${words}: imports stay held`);
      if (how !== 'start') await o.stop().then(() => o.start());
      o.clean(words);
    }
  },
  // The files really held by another program, as Windows does it.
  async really(o) {
    if (!WINDOWS) return;
    for (const [n, share] of [['library.restore.db', 'None'], ['library.restore.db', 'ReadWrite'], ['library.db', 'ReadWrite'], ['allmylife.json', 'ReadWrite'], ['allmylife.json', 'None']]) {
      await o.begin();
      const free = await o.hold(n, share);
      const r = await o.send();
      refused(r, 503, 'held', `${n} held (${share})`);
      await free();
      eq([o.is(), o.has('library.restore.db'), (await o.library())[0]], [NOW, true, 'on'], `after ${n} held (${share})`);
    }
    // Let go of while it tries: it goes in.
    const free = await o.hold('library.db', 'ReadWrite', 250);
    const r = await o.send();
    await free();
    if (r.status !== 200) eq((await o.send()).status, 200, 'the next try');
    eq(o.is(), BACKUP, 'let go of');
    o.clean('let go of');
  },
  // The timeline is gone, or an empty file: a restore that fails leaves it as it was, and that is never a first start.
  async firstOne(o) {
    const { createHash } = require('crypto');
    const day = () => fs.readdirSync(o.at('backups')).filter((n) => /^allmylife-\d{4}-\d\d-\d\d\.json$/.test(n)).map((n) => fs.readFileSync(o.at(`backups/${n}`), 'utf8')).join();
    const lost = async () => JSON.parse((await o.req('GET', '/api/lost')).body);
    for (const how of ['missing', 'damaged', 'missing']) {
      if (how === 'damaged') fs.writeFileSync(o.at('allmylife.json'), '');
      const daily = day();
      await o.begin();
      const told = { 'X-AllMyLife-Restore': (await lost()).state }; // (the page tries again with what it was told at first)
      expect((await lost()).state === (how === 'missing' ? 'none' : createHash('sha256').update('').digest('hex')), `${how}: the state is ${JSON.stringify(await lost())}`);
      expect((await o.send(o.tl, '')).status === 503, `${how}: a restore by a window that wasn’t told went in`);
      o.fail('rename');
      refused(await o.send(o.tl, '', told), 503, 'held', `${how}: a restore over it`);
      eq([(await lost()).why, (await o.library())[0], (await o.req('GET', '/api/data')).status], [how, 'on', how === 'missing' ? 410 : 200], `${how}, after it`);
      expect((await o.send({ ...o.theirs, events: [], updatedAt: 'blank' }, '')).status === 503 && day() === daily, `${how}: an empty timeline went over the daily copy after it`);
      o.fail();
      eq([(await o.send(o.tl, '', told)).status, o.is()], [200, BACKUP], `${how}, the next try`);
      o.clean(how);
      fs.rmSync(o.at('allmylife.json'));
    }
  },
  // A new folder, with only what this restore brought: that is a first start still when it fails, and after the next try it is in.
  async newFolder(o) {
    await o.stop();
    for (const n of fs.readdirSync(o.dir)) fs.rmSync(o.at(n), { recursive: true, force: true });
    await o.start();
    eq((await o.req('GET', '/api/data')).status, 204, 'a new folder');
    eq((await o.req('PUT', '/api/photos/pb000001.jpg', Buffer.from('made up'), { 'Content-Type': 'image/jpeg' })).status, 200, 'a photo');
    await o.begin();
    o.fail('rename');
    refused(await o.send(o.tl, ''), 503, 'held', 'a restore into it');
    eq([(await o.req('GET', '/api/data')).status, o.has('allmylife.json')], [204, false], 'after it');
    o.fail();
    eq([(await o.send(o.tl, '')).status, o.is()], [200, BACKUP], 'the next try');
    o.clean('a new folder');
  },
  // The waiting library is damaged after the stop: the timeline from before comes back. Without that one, the old library stays.
  async damaged(o) {
    for (const [at, beside] of [['swapped', true], ['swap-half', true], ['swapped', false]]) {
      await o.stop();
      await o.start({ ALLMYLIFE_TEST_CRASH: at });
      await o.begin();
      await o.send().catch(() => null);
      await o.s.dead;
      fs.writeFileSync(o.at('library.restore.db'), 'not a database, and longer than the header of one: '.repeat(20));
      if (!beside) for (const n of fs.readdirSync(o.dir)) if (/before-/.test(n)) fs.rmSync(o.at(n));
      await o.start();
      if (beside) eq([o.is(), await o.library()], [NOW, ['on', 4]], `damaged after a stop at ${at}`);
      else {
        eq([o.saved().title, (await o.library())[0]], ['Backup', 'foreign'], 'damaged, and no timeline from before');
        expect(fs.readdirSync(o.dir).some((n) => /^library\.damaged-/.test(n)), 'the damaged library was thrown away');
      }
    }
  },
  // Stopped at every step: after a start it is all the one or all the other, and nothing is left lying about.
  async stops(o) {
    const kept = path.join(o.files, 'kept');
    await o.stop();
    fs.cpSync(o.dir, kept, { recursive: true });
    for (const [at, words, want] of [
      ['prepared', '', NOW], ['swapped', '', BACKUP], ['swap-ready', '', BACKUP], ['swap-half', '', BACKUP], ['swap-in', '', BACKUP], ['restored', '', BACKUP], ['done', '', BACKUP],
      ['going-back', 'rename', BACKUP], ['gone-back', 'rename', NOW], ['going-back', 'in', BACKUP], ['gone-back', 'in putback', BACKUP], ['gone-back', 'in back', BACKUP],
    ]) {
      const what = `stopped at ${at}${words ? ` (${words})` : ''}`;
      await o.stop();
      o.fail();
      fs.rmSync(o.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      fs.cpSync(kept, o.dir, { recursive: true });
      await o.start({ ALLMYLIFE_TEST_CRASH: at });
      await o.begin();
      o.fail(words);
      const r = await o.send().catch(() => null);
      expect(!r, `${what}: it didn’t stop, and answered ${r && r.status}`);
      await o.s.dead;
      o.fail();
      // Stopped once more on the way.
      if (at === 'swapped') await o.start({ ALLMYLIFE_TEST_CRASH: 'swap-half' }).then(() => { throw new Error('no second stop'); }, (err) => expect(/stopped at start/.test(err.message), err.message));
      await o.start();
      eq([o.is(), await o.library()], [want, ['on', want[1]]], what);
      o.clean(what);
      expect(await o.importFree(), `${what}: imports are held`);
      eq((await (await o.window()).save({ title: 'On', updatedAt: 'on' })).status, 200, `${what}, the next save`);
    }
  },
  // Another AllMyLife saves while a restore is under way: its save stays, whatever becomes of the restore.
  async savedBetween(o) {
    await o.begin();
    o.fail('wait-copied');
    let saving = o.send();
    await o.reached('copied');
    o.put({ ...o.saved(), title: 'Theirs', updatedAt: 'theirs' });
    o.fail();
    let r = await saving;
    eq([r.status, r.body, o.is()], [409, 'Changed in another window', ['Theirs', 4, 'Now', true]], 'saved just before the backup’s timeline is written');
    expect(await o.importFree(), 'imports stay held after it');
    eq([(await o.send(o.tl, 'x', { 'X-AllMyLife-Force': '1' })).status, o.is()], [200, BACKUP], 'kept over it');
    o.clean('kept over it');
    await o.begin();
    o.fail('wait-written rename');
    saving = o.send({ ...o.tl, title: 'Again', updatedAt: 'again' });
    await o.reached('written');
    o.put({ ...o.theirs, title: 'Theirs too', updatedAt: 'theirs too', libraryId: o.tl.libraryId });
    o.fail('rename');
    refused(await saving, 503, 'held', 'saved over the backup’s timeline, and its library can’t go in');
    eq([o.is(), await o.library()], [['Theirs too', 6, 'In the backup', true], ['on', 6]], 'after it');
    o.fail();
    eq((await o.send({ ...o.tl, title: 'Again', updatedAt: 'again' }, 'backup')).status, 409, 'the restore sent again, over that save');
    // A second one makes a backup while the first saves.
    const two = await o.start({}, { second: true });
    o.fail('wait-copying');
    const backup = o.req('GET', '/api/backup.zip?check=1', undefined, {}, two);
    await o.reached('copying');
    eq((await (await o.window()).save({ title: 'On', updatedAt: 'on' })).status, 200, 'a save meanwhile');
    o.fail();
    r = await backup;
    expect(r.status === 503 && /Try again/.test(r.body), `a backup of two moments: ${r.status} ${r.body}`);
    eq((await o.req('GET', '/api/backup.zip?check=1', undefined, {}, two)).status, 200, 'the backup made again');
  },
  // A second one starts, reads the timeline, and the first one's restore stops halfway right then.
  async staleStart(o) {
    await o.stop();
    await o.start({ ALLMYLIFE_TEST_CRASH: 'swapped' });
    await o.begin();
    o.fail('wait-opening');
    const starting = o.start({}, { second: true });
    await o.reached('opening');
    await o.send().catch(() => null);
    await o.s.dead;
    o.fail();
    const two = await starting;
    expect(o.has('library.restore.db') && fs.readdirSync(o.dir).some((n) => /before-/.test(n)), 'the waiting library, or the timeline from before, was thrown away');
    eq([await o.library(two), o.is()], [['on', 6], BACKUP], 'the next load');
  },
  // The waiting library is gone after the stop: back to before. With nothing to go back to, the timeline from before is kept.
  async gone(o) {
    for (const at of ['swapped', 'swap-half', 'nothing']) {
      await o.stop();
      await o.start({ ALLMYLIFE_TEST_CRASH: at === 'nothing' ? 'swap-half' : at });
      await o.begin();
      await o.send().catch(() => null);
      await o.s.dead;
      fs.rmSync(o.at('library.restore.db'));
      if (at === 'nothing') fs.rmSync(o.at(`backups/library-replaced-${o.tl.libRestore}.db`));
      await o.start();
      if (at !== 'nothing') {
        eq([o.is(), await o.library()], [NOW, ['on', 4]], `gone after a stop at ${at}`);
        o.clean(`gone after a stop at ${at}`);
        // The page is told which spare copy was kept, and that one is there.
        const { headers } = await o.req('GET', '/api/library');
        const said = headers['x-allmylife-replaced'] || (headers.get && headers.get('x-allmylife-replaced'));
        expect(/^allmylife-replaced-.*\.json$/.test(said || '') && o.has(`backups/${said}`), `the spare copy that is told: ${said}`);
      } else eq([(await o.library())[0], fs.readdirSync(o.dir).filter((n) => /before-/.test(n)).length], ['missing', 1], 'both libraries gone');
    }
  },
  // An older backup of this same library is restored: a window from before it is never kept over it.
  async sameLibrary(o) {
    const zip = (await o.req('GET', '/api/backup.zip')).buf;
    o.lib = D.zipFile(zip, 'library.db');
    o.theirs = JSON.parse(D.zipFile(zip, 'allmylife.json').toString('utf8'));
    await o.stage('ch1', 'Changed');
    eq((await (await o.window()).save({ title: 'Changed', updatedAt: 'changed', libCommits: ['ch1'] })).status, 200, 'a change after the backup');
    const before = await o.window();
    const force = { 'X-AllMyLife-Force': '1' };
    await o.begin();
    eq([(await o.send()).status, o.is()], [200, ['Backup', 4, 'Now', true]], 'the restore');
    await o.stage('ch2', 'On top');
    const kept = async (what) => {
      const r = await before.save({ title: 'Before', updatedAt: 'before', libCommits: ['ch2'] }, force);
      expect(r.status === 409 && /^Library/.test(r.body), `${what}: ${r.status} ${r.body}`);
      eq(o.is(), ['Backup', 4, 'Now', true], `${what}, after it`);
    };
    await kept('kept over the restore');
    await o.stop();
    await o.start();
    await kept('kept over it after a start');
    // One that has seen it can be kept over a later save.
    eq((await (await o.window()).save({ title: 'Later', updatedAt: 'later' })).status, 200, 'a save after the restore');
    const after = await o.window();
    eq((await (await o.window()).save({ title: 'Other', updatedAt: 'other' })).status, 200, 'another window’s save');
    eq([(await after.save({ title: 'Mine', updatedAt: 'mine' })).status, (await after.save({ title: 'Mine', updatedAt: 'mine' }, force)).status, o.saved().title], [409, 200, 'Mine'], 'a window from after the restore');
    // The window that restored it, its answer lost, edits on and is kept over another's save.
    eq((await o.send({ ...o.tl, title: 'Edited on', updatedAt: 'edited on' }, 'changed', force)).status, 200, 'the window that restored it');
  },
  // A change that was saved, and that the library couldn't settle then, is in the backup, and stays when that one is restored.
  async unsettledChange(o) {
    o.fail('done');
    await o.stage('ch1', 'Changed');
    eq([(await (await o.window()).save({ title: 'Changed', updatedAt: 'changed', libCommits: ['ch1'] })).status, o.is()[2]], [200, 'Changed'], 'the save');
    o.lib = fs.readFileSync(o.at('library.db')); // as a backup had it before that was looked at
    o.theirs = o.saved();
    fs.mkdirSync(path.join(o.files, 'zip'));
    fs.writeFileSync(path.join(o.files, 'zip', 'library.db'), D.zipFile((await o.req('GET', '/api/backup.zip')).buf, 'library.db'));
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(path.join(o.files, 'zip', 'library.db'), { readOnly: true });
    const left = db.prepare('SELECT COUNT(*) n FROM commits').get().n;
    db.close();
    eq([left, D.readDb(path.join(o.files, 'zip')).items.pa000001.caption], [0, 'Changed'], 'what the backup has');
    o.fail();
    await o.stop();
    await o.start({ ALLMYLIFE_TEST_CRASH: 'swapped' });
    await o.begin();
    await o.send({ ...o.tl, libCommits: ['ch1'] }).catch(() => null);
    await o.s.dead;
    await o.start();
    eq(o.is(), ['Backup', 4, 'Changed', true], 'restored at a start');
  },
  // A newer version's library that nobody names is kept when another backup is restored.
  async newerSpared(o) {
    await o.stop();
    const { DatabaseSync } = require('node:sqlite');
    fs.writeFileSync(o.at('library.restore.db'), o.lib);
    const db = new DatabaseSync(o.at('library.restore.db'));
    db.exec("UPDATE meta SET value = '99' WHERE key = 'schema'");
    db.close();
    const was = fs.readFileSync(o.at('library.restore.db'));
    const old = Date.now() / 1000 - 60 * 24 * 3600;
    fs.utimesSync(o.at('library.restore.db'), old, old);
    await o.start();
    await o.begin();
    eq([(await o.send()).status, o.is()], [200, BACKUP], 'the restore');
    expect(fs.readdirSync(o.at('backups')).some((n) => fs.readFileSync(o.at(`backups/${n}`)).equals(was)), 'the newer library is gone');
  },
  // The page of a second AllMyLife: a backup with a library isn't restored by halves.
  async secondPage(o) {
    const two = await o.start({}, { second: true });
    await o.page(two, async (b) => {
      const was = o.is();
      await b.ev('(() => { const real = window.fetch; window.__sent = []; window.fetch = (u, x = {}) => { if (x.method) window.__sent.push(`${x.method} ${u}`); return real(u, x); }; })(), 1');
      await b.ev(`(() => { const raw = atob(${JSON.stringify(o.zip.toString('base64'))}); const u = Uint8Array.from(raw, (c) => c.charCodeAt(0)); const dt = new DataTransfer(); dt.items.add(new File([u], 'AllMyLife backup 2026-12-20.zip', { type: 'application/zip' })); const i = document.querySelector('#importFile'); i.files = dt.files; i.dispatchEvent(new Event('change')); })(), 1`);
      await b.waitFor(`/Replace your timeline/.test(document.querySelector('#modalCard').innerText) || !document.querySelector('#toast').hidden`, 15000);
      const says = await b.ev(`document.querySelector('#toast').hidden ? '' : document.querySelector('#toast').innerText`);
      expect(/another AllMyLife has this folder open/.test(says), `it doesn’t say why: “${says}”`);
      if (process.env.AML_SHOTS) await b.shot(path.join(process.env.AML_SHOTS, 'restore-second.png'));
      eq([await b.ev('window.__sent'), o.is()], [[], was], 'what was sent, and what is there');
    });
  },
  // Another window restores a backup: this one, coming back to it, shows that library and nothing of its old one.
  async otherWindow(o) {
    const { DatabaseSync } = require('node:sqlite');
    const f = path.join(o.files, 'later.db');
    fs.writeFileSync(f, o.lib);
    const db = new DatabaseSync(f);
    db.exec("UPDATE meta SET value = '900' WHERE key = 'rev'"); // (it has seen more changes than this one)
    db.close();
    o.lib = fs.readFileSync(f);
    await o.page(o.s, async (b) => {
      const ids = "['pa000001', 'pa000002', 'th000001', 'th000002']";
      const has = () => b.ev(`(() => { const L = __allmylifeUndo.lib; return [L.state().items, ...${ids}.map((id) => (L.item(id) || {}).by || null)]; })()`);
      eq((await has())[0], 4, 'the window before it');
      await b.ev('__allmylifeUndo.save()');
      await o.begin();
      eq((await o.send()).status, 200, 'the restore');
      await b.ev(`document.dispatchEvent(new Event('visibilitychange')), 1`);
      await b.waitFor('__allmylifeUndo.lib.state().rev >= 900', 15000);
      await sleep(300);
      const { items } = D.readDb(o.dir);
      eq(await has(), [6, ...['pa000001', 'pa000002', 'th000001', 'th000002'].map((id) => items[id].last_by || null)], 'the window after it');
    });
  },
  // A photo library's own words while the restore isn't all in place, in the library's window and for a change.
  async saysWhy(o) {
    for (const [words, why] of [['late back', WORDS.full], ['in back', WORDS.held]]) {
      await o.begin();
      const title = `Backup, ${words}`;
      o.fail(words);
      await o.send({ ...o.tl, title, updatedAt: title });
      eq((await o.library())[0], 'busy', words);
      await o.page(o.s, async (b) => {
        await b.ev('LLPhotos.open(), 1');
        const note = () => b.ev(`document.querySelector('[data-pw-note]').hidden ? '' : document.querySelector('[data-pw-note]').innerText`);
        await b.waitFor(`!document.querySelector('[data-pw-note]').hidden`, 10000);
        expect(why.test(await note()) && /isn’t all in place/.test(await note()) && !/another window|AllMyLife window/.test(await note()), `${words}, the library’s window says “${await note()}”`);
        if (process.env.AML_SHOTS) await b.shot(path.join(process.env.AML_SHOTS, `restore-why-${words.split(' ')[0]}.png`));
        eq(await b.ev(`Promise.resolve(__allmylifeUndo.lib.change('Caption', [['set', 'pa000001', 'caption', 'No']]))`), false, `${words}, a change`);
        expect(why.test(await b.ev(TOAST)), `${words}, a change says “${await b.ev(TOAST)}”`);
        // With no photo in a memory, the middle of the window says it.
        await b.ev('LLPhotos.close(), __allmylifeUndo.hold(true), __allmylifeUndo.change((d) => { for (const e of d.events) { e.photos = []; e.videos = []; delete e.cover; } }, "Empty"), LLPhotos.open(), 1');
        await b.waitFor(`!document.querySelector('[data-pw-empty]').hidden`, 10000);
        const empty = await b.ev(`document.querySelector('[data-pw-empty]').innerText`);
        expect(why.test(empty) && /can’t be opened yet/.test(empty), `${words}, the empty window says “${empty}”`);
        if (process.env.AML_SHOTS) await b.shot(path.join(process.env.AML_SHOTS, `restore-why-${words.split(' ')[0]}-empty.png`));
      }, false);
      o.fail();
      eq(await o.library(), ['on', 6], `${words}, free again`);
    }
  },
  // The drive stays full for longer than the page waits: it says so, tries again at its own pace, takes no change to a photo
  // meanwhile, and once the save lands it goes by the backup's library.
  async lateLanding(o) {
    await o.page(o.s, async (b) => {
      await b.ev('__allmylifeUndo.save()');
      const was = o.is();
      await b.ev(HURRY);
      o.fail('ready');
      await restoreHere(b, o.zip);
      await says(b, /isn’t saved yet/);
      const n = await b.ev('window.__saves');
      expect(n > 1 && n < 40, `${n} saves in that time`);
      const change = (words) => b.ev(`Promise.resolve(__allmylifeUndo.lib.change('Caption', [['set', 'pa000002', 'caption', ${JSON.stringify(words)}]]))`);
      eq(await change('Lost'), false, 'a change to a photo meanwhile');
      eq(o.is(), was, 'before it lands');
      o.fail();
      await b.waitFor('__allmylifeUndo.lib.state().items === 6', 15000).catch(() => { throw new Error('the page never read the library its restore brought'); });
      await b.ev('__allmylifeUndo.save()');
      const lib = D.readDb(o.dir);
      eq([await b.ev('__allmylifeUndo.lib.state().id'), o.saved().libraryId, o.is()[1]], [lib.meta.libraryId, lib.meta.libraryId, 6], 'the library it goes by');
      await waitFor(() => (o.saved().keptPhotos || []).includes('th000001.jpg'), 'the saved timeline names the backup’s photos');
      eq([await change('Since'), await b.ev('__allmylifeUndo.save().then(() => 1)'), D.readDb(o.dir).items.pa000002.caption], [true, 1, 'Since'], 'a change after it');
    });
  },
  // A restore that isn't saved yet keeps to itself: another one, with a library or without, waits for it. When it lands, it
  // says what it would have said at once: here, that a photo couldn't be put back.
  async lateSecond(o) {
    const bare = zipOf([['allmylife.json', JSON.stringify({ ...o.theirs, title: 'Bare', libraryId: undefined })]]);
    // (Its photo can't be written: a folder has its name.)
    const withPhoto = zipOf([['allmylife.json', D.zipFile(o.zip, 'allmylife.json')], ['library.db', D.zipFile(o.zip, 'library.db')], ['photos/th000009.jpg', 'x']]);
    fs.mkdirSync(o.at('photos/th000009.jpg'));
    await o.page(o.s, async (b) => {
      await b.ev('__allmylifeUndo.save()');
      const was = o.is();
      await b.ev(HURRY);
      o.fail('ready');
      await restoreHere(b, withPhoto);
      await says(b, /isn’t saved yet/);
      for (const [zip, what] of [[bare, 'one without a library'], [o.zip, 'one with a library']]) {
        await dropHere(b, zip);
        await says(b, /an earlier restore isn’t saved/, `${what} meanwhile`);
        eq([await b.ev(`document.querySelector('#modal').hidden`), o.is()], [true, was], `${what}: asked about, or done`);
      }
      o.fail();
      await says(b, /Backup restored, but 1 file couldn’t be put back/, 'the first one, once it lands');
      await b.ev('__allmylifeUndo.save()');
      eq(o.is().slice(1), [6, 'In the backup', true], 'after it');
    });
  },
  // The restore is in, and its library can't be read by the page for a while: the old one's photos aren't saved under its
  // name, and the page reads it as soon as it can.
  async readFails(o) {
    await o.page(o.s, async (b) => {
      await b.ev('__allmylifeUndo.save()');
      const old = o.saved().keptPhotos;
      await b.ev(HURRY);
      await b.ev(`(() => { const real = window.fetch; window.__cut = true; window.fetch = (u, x) => window.__cut && /^api\\/library(\\?since|$)/.test(u) ? Promise.reject(new TypeError('Failed to fetch')) : real(u, x); })(), 1`);
      await restoreHere(b, o.zip);
      await says(b, /Backup restored/);
      eq(o.saved().keptPhotos, undefined, `the save that brought it in names photos (the old ones: ${old})`);
      await b.ev(`__allmylifeUndo.change((d) => { d.events[0].title = 'Edited on'; }, 'Rename'), 1`);
      await waitFor(() => o.saved().events.some((e) => e.title === 'Edited on'), 'a save meanwhile', 15000);
      const { meta } = D.readDb(o.dir);
      eq([o.saved().libraryId, o.saved().keptPhotos], [meta.libraryId, undefined], `the library and the photos it names (the old ones: ${old})`);
      eq(await b.ev('[__allmylifeUndo.lib.state().loaded, __allmylifeUndo.lib.state().items]'), [false, 0], 'the old copy still counts');
      await b.ev('window.__cut = false, 1');
      await b.waitFor('__allmylifeUndo.lib.state().loaded && __allmylifeUndo.lib.state().items === 6', 15000).catch(() => { throw new Error('the page never read it'); });
      await waitFor(() => (o.saved().keptPhotos || []).includes('th000001.jpg'), 'its photos in the timeline', 15000);
      // A change made meanwhile left the backup's own words on its pictures; and the next one is as ever.
      eq([await b.ev('__allmylifeUndo.pics.state().on'), D.readDb(o.dir).items.pa000001.caption], [true, 'In the backup'], 'its pictures after it');
    });
  },
  // Without a library: undone before it was saved, it isn't called restored; and the answer to an earlier one's save says
  // nothing of the one that took its place.
  async lateBare(o) {
    const bare = (title) => zipOf([['allmylife.json', JSON.stringify({ ...o.theirs, libraryId: undefined, events: o.theirs.events.map((e, i) => (i ? e : { ...e, title })) })]]);
    const first = () => o.saved().events[0].title;
    await o.page(o.s, async (b) => {
      await b.ev('__allmylifeUndo.save()');
      const was = first();
      await b.ev(HURRY);
      await b.ev('__allmylifeUndo.hold(true)');
      await restoreHere(b, bare('One'));
      await says(b, /isn’t saved yet/, 'the one to undo');
      await b.ev('Promise.resolve(__allmylifeUndo.undo()).then(() => 1)');
      await b.ev('__allmylifeUndo.hold(false)');
      await b.ev('__allmylifeUndo.save()');
      await sleep(300);
      eq([first(), /Backup restored/.test(await b.ev(TOAST))], [was, false], 'one that was undone before it was saved');
      await b.ev(`(() => { const real = window.fetch; let n = 0; window.__go = 0; window.fetch = async (u, x = {}) => { if (u === 'api/data' && x.method === 'PUT') { const me = ++n; while (window.__go < me) await new Promise((r) => setTimeout(r, 50)); } return real(u, x); }; })(), 1`);
      await restoreHere(b, bare('Two'));
      await says(b, /isn’t saved yet/, 'the first of two');
      // (Another one waits until that one is saved: it would take the first one's place unsaid.)
      await dropHere(b, bare('Three'));
      await says(b, /an earlier restore isn’t saved/, 'the second of two');
      await b.ev('window.__go = 99, 1');
      await says(b, /Backup restored/, 'the first one, once it is saved');
      eq(first(), 'Two', 'what is saved then');
      await restoreHere(b, bare('Three'));
      await says(b, /Backup restored/, 'the second one, after it');
      await waitFor(() => first() === 'Three', 'the second one’s save');
    });
  },
  // Undo is offered for the step a restore made. The same backup again makes none; and the photos' number is right at once.
  async sameTwice(o) {
    const bare = zipOf([['allmylife.json', JSON.stringify({ ...o.theirs, libraryId: undefined })]]);
    const button = `(document.querySelector('#toast button') || {}).textContent || ''`;
    await o.page(o.s, async (b) => {
      await b.ev('__allmylifeUndo.save()');
      await restoreHere(b, o.zip);
      await says(b, /Backup restored/);
      eq(await b.ev(button), 'Undo restore', 'after a restore');
      eq(await b.ev(COUNT), await b.ev('__allmylifeUndo.lib.state().items'), 'the number of photos shown');
      await restoreHere(b, bare);
      await says(b, /Backup restored/);
      await b.ev('__allmylifeUndo.save()');
      await restoreHere(b, bare);
      await says(b, /Backup restored/);
      eq(await b.ev(button), '', 'after the same one again');
    });
  },
  // Undo and Redo of a restore that can't be saved: neither says it is done, and both are once they land.
  async lateUndo(o) {
    await o.page(o.s, async (b) => {
      await b.ev('__allmylifeUndo.save()');
      const was = o.is();
      await restoreHere(b, o.zip);
      await says(b, /Backup restored/);
      await b.ev('__allmylifeUndo.save()');
      const is = o.is();
      eq([was[1], is[1]], [4, 6], 'the restore');
      await b.ev(HURRY);
      for (const [what, [, items, caption]] of [['undo', was], ['redo', is]]) {
        o.fail('rename');
        await b.ev(`(document.querySelector('#toast').hidden = true, 1)`);
        const got = await b.ev(`Promise.resolve(__allmylifeUndo.${what}())`);
        const said = await b.ev(TOAST);
        expect(got === false && !/^(Undid|Redid)/.test(said) && /isn’t saved yet/.test(said), `${what}, held: ${got}, “${said}”`);
        o.fail();
        await waitFor(() => o.is()[1] === items && o.is()[3], `${what}, once it is free`, 15000);
        await b.waitFor(`__allmylifeUndo.lib.state().items === ${items} && (__allmylifeUndo.lib.item('pa000001') || {}).caption === ${JSON.stringify(caption)}`, 15000).catch(() => { throw new Error(`${what}: the page doesn’t show the library it brought`); });
        await b.ev('__allmylifeUndo.save()');
        eq(o.is().slice(1), [items, caption, true], `${what}, after it`);
      }
    });
  },
  // An ordinary save that names another library than the one that is open is refused, like a kept one. Who names none, or
  // the one that is wanted while it is missing, is not.
  async otherLibrary(o) {
    const w = await o.window();
    for (const [headers, what] of [[{}, 'an ordinary save'], [{ 'X-AllMyLife-Force': '1' }, 'a kept one']]) {
      const r = await w.save({ title: 'Wrong', updatedAt: 'wrong', libraryId: 'libanother0001' }, headers);
      expect(r.status === 409 && /^Library/.test(r.body), `${what} naming another library: ${r.status} ${r.body}`);
      eq(o.is(), NOW, `${what}, after it`);
    }
    eq((await w.save({ title: 'None', updatedAt: 'none', libraryId: undefined })).status, 200, 'a save that names none (an older version’s)');
    const { libraryId } = w.lib;
    eq((await (await o.window()).save({ title: 'Now', updatedAt: 'now2' })).status, 200, 'one that names it again');
    await o.stop();
    fs.renameSync(o.at('library.db'), path.join(o.files, 'away.db'));
    await o.start();
    eq((await o.library())[0], 'missing', 'its library is gone');
    eq((await (await o.window()).save({ title: 'Missing', updatedAt: 'missing', libraryId })).status, 200, 'a save meanwhile, that names the one that is wanted');
    // The page: its restore is in, and the library can't be opened just then. What it saves next names the backup's.
    await o.stop();
    fs.renameSync(path.join(o.files, 'away.db'), o.at('library.db'));
    await o.start();
    await o.page(o.s, async (b) => {
      o.fail('open');
      await restoreHere(b, o.zip);
      await says(b, /Backup restored/);
      await b.ev(`__allmylifeUndo.change((d) => { d.events[0].title = 'Edited on'; }, 'Rename'), 1`);
      await sleep(400);
      o.fail();
      // Read by nobody first: this very save opens it again.
      await waitFor(() => o.saved().events.some((e) => e.title === 'Edited on'), 'the save after it', 15000);
      const { libraryId: theirs } = D.readDb(o.dir).meta;
      expect(theirs !== libraryId, 'the backup’s library has the same id');
      eq(o.saved().libraryId, theirs, 'the library it names');
    });
    await o.stop();
    await o.start();
    eq((await o.library())[0], 'on', 'after a start');
  },
  // A stop right after the restore, before the page has saved again: the timeline still lists the photos of the library from
  // before. A backup made then takes those of its own library.
  async backupFiles(o) {
    for (const n of ['th000001.jpg', 'th000002.jpg']) fs.writeFileSync(o.at(`photos/${n}`), n);
    await o.stop();
    await o.start({ ALLMYLIFE_TEST_CRASH: 'swapped' });
    await o.begin();
    await o.send({ ...o.tl, keptPhotos: ['pa000001.jpg', 'pa000001.thumb.jpg'] }).catch(() => null);
    await o.s.dead;
    await o.start();
    eq(await o.library(), ['on', 6], 'after the start');
    const z = (await o.req('GET', '/api/backup.zip')).buf;
    eq(['th000001.jpg', 'th000002.jpg'].map((n) => String(D.zipFile(z, `photos/${n}`))), ['th000001.jpg', 'th000002.jpg'], 'what the backup holds of its library’s own photos');
    // (It goes right after the last byte was sent, so the answer can be here first.)
    await waitFor(() => !fs.readdirSync(o.dir).some((n) => /snapshot/.test(n)), 'the copy of the library was left behind', 5000);
  },
  // The library a restore replaced is kept for 30 days from then, however long ago it last changed.
  async replacedKept(o) {
    const days = (n) => new Date(Date.now() - n * 24 * 3600 * 1000);
    const kept = (mark) => o.at(`backups/library-replaced-${mark}.db`);
    await o.begin();
    fs.utimesSync(o.at('library.db'), days(35), days(35));
    eq([(await o.send()).status, o.is()], [200, BACKUP], 'the restore');
    const { libRestore: mark } = o.tl;
    expect(fs.existsSync(kept(mark)), 'the library it replaced is gone, and Undo with it');
    eq((await o.req('POST', '/api/library/restore-from', { replaced: mark })).status, 200, 'what Undo asks for');
    // Another restore the same day keeps it; one the next month throws it away, and keeps its own.
    await o.begin();
    eq([(await o.send({ ...o.tl, title: 'Again', updatedAt: 'again' })).status, fs.existsSync(kept(mark))], [200, true], 'the next one, the same day');
    fs.utimesSync(kept(mark), days(31), days(31));
    await o.begin();
    eq((await o.send({ ...o.tl, title: 'Later', updatedAt: 'later' })).status, 200, 'one a month later');
    eq([fs.existsSync(kept(mark)), fs.existsSync(kept(o.tl.libRestore))], [false, true], 'the two libraries they replaced');
  },
  // Photos can be deleted again once every restore is in or given up: one without a library, one whose file couldn't be
  // read, one that lost to another window.
  async overToo(o) {
    const empties = async () => (await o.req('POST', '/api/library/unused', { files: ['none0001.jpg'] })).status;
    const free = (what) => waitFor(async () => (await empties()) === 200, `${what}: deleting stays off`, 5000);
    const bare = zipOf([['allmylife.json', JSON.stringify({ ...o.theirs, libraryId: undefined })], ['photos/th000009.jpg', 'x']]);
    await o.page(o.s, async (b) => {
      await b.ev('__allmylifeUndo.save()');
      eq(await empties(), 200, 'before anything');
      // Its save can't land yet: the photos are still on their way.
      await b.ev('__allmylifeUndo.hold(true)');
      await b.ev(HURRY);
      await restoreHere(b, bare);
      await says(b, /isn’t saved yet/);
      await dropHere(b, bare);
      await says(b, /an earlier restore isn’t saved/, 'another one before that is saved');
      eq(await empties(), 409, 'a restore without a library that isn’t saved');
      await b.ev('__allmylifeUndo.hold(false)');
      await free('a restore without a library');
      await restoreHere(b, bare);
      await says(b, /Backup restored/);
      await restoreHere(b, o.zip);
      await b.waitFor(`/Backup restored/.test(${TOAST}) && __allmylifeUndo.lib.state().items === 6`, 20000);
      await free('one without a library, then one with');
      await restoreHere(b, zipOf([['allmylife.json', JSON.stringify(o.theirs)], ['library.db', 'not a library']]));
      await says(b, /couldn’t be restored/);
      await free('one whose library can’t be read');
      // It loses to another window's save, and that one is loaded instead.
      await b.ev('__allmylifeUndo.hold(true)');
      await restoreHere(b, bare);
      await says(b, /isn’t saved yet/);
      eq((await (await o.window()).save({ title: 'Theirs', updatedAt: 'theirs' })).status, 200, 'another window’s save');
      await b.ev('__allmylifeUndo.hold(false)');
      await b.waitFor(`!!document.querySelector('#modalCard [data-reload]')`, 10000);
      // (The browser asks whether to leave a page with unsaved changes.)
      await b.ev(`setTimeout(() => document.querySelector('[data-reload]').click(), 0), 1`);
      await waitFor(() => b.cdp('Page.handleJavaScriptDialog', { accept: true }).then(() => true), 'the question before leaving', 5000);
      await b.waitFor('window.__allmylifeUndo && __allmylifeUndo.lib.state().loaded', 20000);
      await free('one that was given up');
      eq(o.is()[0], 'Theirs', 'after it');
    });
  },
  // The desktop's picked file is good until its photos and its library are both back, however long the photos take; the photos
  // are put back once.
  async token(o) {
    const clock = path.join(o.files, 'clock.txt');
    const at = (minutes) => fs.writeFileSync(clock, String(minutes));
    at(0);
    await o.stop();
    await o.start({}, { tick: clockFile(o, clock) });
    const zip = path.join(o.files, 'b.zip');
    fs.writeFileSync(zip, o.zip);
    const offer = async () => (await D.testOp(o.s.port, 'backup', { file: zip })).token;
    const ask = async (t, what) => (await o.req(what === 'timeline' ? 'GET' : 'POST', `/api/restore/${t}/${what}`)).status;
    let t = await offer();
    eq([await ask(t, 'timeline'), await ask(t, 'media'), await ask(t, 'media'), await ask(t, 'library'), await ask(t, 'library'), await ask(t, 'timeline')], [200, 200, 404, 200, 404, 404], 'the photos, the photos again, the library, and all of it again');
    // The photos take three quarters of an hour.
    t = await offer();
    at(20);
    o.fail('wait-copying');
    const busy = o.req('GET', '/api/backup.zip?check=1');
    await o.reached('copying');
    const media = ask(t, 'media');
    await sleep(500);
    at(65);
    await sleep(300);
    o.fail();
    await busy;
    eq(await media, 200, 'photos that take long');
    at(90);
    eq(await ask(t, 'library'), 200, 'the library after them');
    t = await offer();
    eq(await ask(t, 'media'), 200, 'one more');
    await sleep(500); // (the half hour starts just after the answer has gone out)
    at(121);
    await sleep(300); // (this clock's timers look every 50 ms)
    eq(await ask(t, 'library'), 404, 'a library nobody asked for in half an hour');
    t = await offer();
    at(152);
    await sleep(300);
    eq(await ask(t, 'media'), 404, 'a file chosen too long ago');
  },
  /*
   * The way the desktop app restores: its picker offers the file to the server (a stand-in here), and the page's own code does
   * the rest. Everything afterwards is what the backup had: memories, library, files; Undo and Redo go all the way. Then a
   * backup with a library and no photos, and one from before there was a library.
   */
  async desktop(o) {
    const other = D.seedDir('restore-desktop-other', (d, ev) => {
      d.events[1].photos = [{ id: 'q1', file: 'nb000001.jpg', thumb: 'nb000001.thumb.jpg', w: 900, h: 700 }];
      d.events[1].videos = [{ id: 'q2', file: 'vb000001.mp4', poster: 'vb000001.thumb.jpg', w: 640, h: 360, dur: 9, size: 9000000 }];
      ev.title = 'With photos';
    });
    const files = { 'vb000001.mp4': 9000000, 'nb000001.jpg': 70000, 'nb000001.thumb.jpg': 900, 'vb000001.thumb.jpg': 800, 'onlylib001.jpg': 60000, 'onlylib001.thumb.jpg': 700 };
    for (const [n, size] of Object.entries(files)) fs.writeFileSync(path.join(other, 'photos', n), require('crypto').randomBytes(size));
    const old = { ...D.savedFile(other) }; // as 2.13.1 has it: its pictures in the memories, no library
    let all;
    let page;
    const s = await D.startServer(other);
    try {
      await D.testOp(s.port, 'write', { by: 'bg', items: [{ id: 'onlylib001', kind: 'photo', origin: 'import', file: 'photos/onlylib001.jpg', thumb: 'photos/onlylib001.thumb.jpg', state: 'stored', caption: 'In no memory', taken: '2015-06-01T10:00:00' }] });
      await o.page(s, async (b) => {
        eq(await b.ev(`Promise.resolve(__allmylifeUndo.lib.change('Album', [['albumrec', 'alsummer', { name: 'Summer' }], ['album', 'nb000001', 'alsummer', true], ['album', 'onlylib001', 'alsummer', true], ['tag', 'vb000001', 'beach', true], ['set', 'nb000001', 'caption', 'At the beach']]))`), true, 'the backup’s album');
        await b.ev('__allmylifeUndo.save()');
        page = await b.ev(PAGE);
      });
      all = (await D.request(s.port, 'GET', '/api/backup.zip')).buf;
    } finally {
      await s.stop();
    }
    const rows = (dir) => { const { items, albums } = D.readDb(dir); return JSON.stringify({ items, albums }); };
    const theirs = rows(other);
    const wrong = () => Object.keys(files).filter((n) => !(o.has(`photos/${n}`) && fs.readFileSync(o.at(`photos/${n}`)).equals(fs.readFileSync(path.join(other, 'photos', n)))));
    const zip = path.join(o.files, 'AllMyLife backup 2026-12-20.zip');
    try {
      await o.page(o.s, async (b) => {
        await b.cdp('Page.addScriptToEvaluateOnNewDocument', { source: DESKTOP(zip) });
        await b.reload();
        await b.waitFor('window.__allmylifeUndo && __allmylifeUndo.lib.state().loaded', 20000);
        await b.ev('__allmylifeUndo.save()');
        const restore = async (bytes, words) => {
          fs.writeFileSync(zip, bytes);
          await b.ev(`document.querySelector('#toast').hidden = true, document.querySelector('#menu [data-act="settings"]').click(), 1`);
          await b.waitFor(`!!document.querySelector('#modal [data-restore]')`, 10000);
          await b.ev(`document.querySelector('#modal [data-restore]').click(), 1`);
          await b.waitFor(`/Replace your timeline/.test(document.querySelector('#modalCard').innerText)`, 15000);
          await b.click('#modal [data-yes]');
          await says(b, words);
          await b.ev('__allmylifeUndo.save()');
        };
        const is = async (what, want) => {
          await b.ev('__allmylifeUndo.save()');
          const now = [await b.ev(PAGE), rows(o.dir), o.saved().libraryId === D.readDb(o.dir).meta.libraryId];
          for (const [i, n] of ['the memories', 'the library', 'the library it names'].entries()) if (want[i] !== undefined) expect(now[i] === want[i], `${what}, ${n}: ${String(now[i]).slice(0, 700)} instead of ${String(want[i]).slice(0, 700)}`);
        };
        const before = [await b.ev(PAGE), rows(o.dir), true];
        const after = [page, theirs, true];
        const both = async (what, want, was) => {
          for (const [step, w] of [['undo', was], ['redo', want]]) {
            await b.ev(`Promise.resolve(__allmylifeUndo.${step}()).then(() => 1)`);
            await is(`${what}, ${step}`, w);
          }
        };
        await restore(all, /^Backup restored with \d+ photos and 2 videos/);
        await is('the backup', after);
        eq(wrong(), [], 'files that didn’t come back');
        await both('the backup', after, before);
        const free = await o.req('POST', '/api/library/unused', { files: ['none0001.jpg'] });
        eq(free.status, 200, 'deleting, after it');
        // Changed, and restored from one that holds the library and no photos.
        await b.ev(`Promise.resolve(__allmylifeUndo.lib.change('Caption', [['set', 'nb000001', 'caption', 'Changed']], { timeline: (d) => { d.events[0].title = 'Changed'; } })).then(() => 1)`);
        await b.ev('__allmylifeUndo.save()');
        const changed = [await b.ev(PAGE), rows(o.dir), true];
        await restore(zipOf([['allmylife.json', D.zipFile(all, 'allmylife.json')], ['library.db', D.zipFile(all, 'library.db')]]), /^Backup restored/);
        await is('without photos', after);
        await both('without photos', after, changed);
        // From before there was a library: the pictures in its memories, and the library here stays.
        for (const n of Object.keys(files)) if (!/onlylib/.test(n)) fs.rmSync(o.at(`photos/${n}`));
        await restore(zipOf([['allmylife.json', JSON.stringify(old)], ...fs.readdirSync(path.join(other, 'photos')).filter((n) => !/onlylib/.test(n)).map((n) => [`photos/${n}`, fs.readFileSync(path.join(other, 'photos', n))])]), /^Backup restored with \d+ photos and 2 videos/);
        eq(wrong(), [], 'files that didn’t come back from an older backup');
        const shows = (t) => JSON.stringify(JSON.parse(t).events.map((e) => [e.title, (e.photos || []).map((p) => p.file), (e.videos || []).map((v) => v.file)]));
        eq([shows(await b.ev(PAGE)), o.has('library.restore.db'), D.readDb(o.dir).items.onlylib001.caption], [shows(page), false, 'In no memory'], 'an older backup');
        await both('an older backup', [undefined, undefined, true], after.slice(0, 1).concat(undefined, true));
        eq(b.errors, [], 'errors in the page');
      });
      await o.stop();
      await o.start();
      eq((await o.library())[0], 'on', 'after a start');
    } finally {
      rm(other);
    }
  },
  // Undo of a restore, its Redo and a second backup, each held at first.
  async undo(o) {
    await o.begin();
    const one = o.tl;
    eq((await o.send()).status, 200, 'the restore');
    const ours = JSON.parse(fs.readFileSync(path.join(o.files, 'now.json'), 'utf8'));
    let mark = one.libRestore;
    for (const [tl, want] of [[ours, NOW], [one, BACKUP], [ours, NOW]]) {
      const r = await o.req('POST', '/api/library/restore-from', { replaced: mark });
      expect(r.status === 200, `the library it replaced: ${r.status} ${r.body}`);
      ({ mark } = JSON.parse(r.body));
      const was = o.is();
      const next = { ...tl, updatedAt: `step ${mark}`, libraryId: JSON.parse(r.body).libraryId, libRestore: mark };
      o.fail('rename');
      refused(await o.send(next, o.stamp()), 503, 'held', `back to “${want[0]}”, held`);
      eq(o.is(), was, 'after it');
      o.fail();
      eq([(await o.send(next, o.stamp())).status, o.is()], [200, want], `back to “${want[0]}”`);
    }
    await o.begin();
    eq([(await o.send()).status, o.is()], [200, BACKUP], 'a second restore');
    // Forced over another window's save.
    const base = o.stamp();
    const libRestored = o.tl.libRestore; // (this window has that second restore, as the page names it)
    eq((await (await o.window()).save({ title: 'Theirs', updatedAt: 'theirs' })).status, 200, 'another window’s save');
    await o.begin();
    o.tl.libRestored = libRestored;
    eq([(await o.send({ ...o.tl, title: 'Forced', updatedAt: 'forced' }, base)).status, (await o.send({ ...o.tl, title: 'Forced', updatedAt: 'forced' }, base, { 'X-AllMyLife-Force': '1' })).status, o.is()[0]], [409, 200, 'Forced'], 'a forced restore');
  },
  // The backup file is another one by the time it is read again (a sync program put it there): nothing of either is used.
  async fileChanged(o) {
    const zip = path.join(o.files, 'b.zip');
    const other = zipOf([['allmylife.json', JSON.stringify({ ...o.theirs, title: 'Another' })], ['library.db', o.lib], ['photos/th000009.jpg', 'x']]);
    const ask = async (t, what) => o.req(what === 'timeline' ? 'GET' : 'POST', `/api/restore/${t}/${what}`);
    const offer = async () => {
      fs.writeFileSync(zip, o.zip);
      const { token } = await D.testOp(o.s.port, 'backup', { file: zip });
      eq((await ask(token, 'timeline')).status, 200, 'the file that was chosen');
      return token;
    };
    let t = await offer();
    fs.writeFileSync(zip, other);
    for (const what of ['media', 'library', 'timeline']) {
      const r = await ask(t, what);
      expect(r.status === 422 && /changed since you chose it/.test(r.body), `${what} of another file: ${r.status} ${r.body}`);
    }
    eq([o.has('photos/th000009.jpg'), o.has('library.restore.db')], [false, false], 'what came of it');
    // One with the same size and the same time.
    const twin = (title) => zipOf([['allmylife.json', JSON.stringify({ ...o.theirs, title })], ['library.db', o.lib], ['photos/th000009.jpg', title]]);
    const when = new Date('2026-12-20T10:00:00Z');
    const put = (title) => (fs.writeFileSync(zip, twin(title)), fs.utimesSync(zip, when, when));
    put('One');
    t = (await D.testOp(o.s.port, 'backup', { file: zip })).token;
    eq((await ask(t, 'timeline')).status, 200, 'the first of two alike');
    put('Two');
    eq([(await ask(t, 'media')).status, (await ask(t, 'library')).status], [422, 422], 'the second of two alike');
    // …while its library is being read.
    t = await offer();
    eq((await ask(t, 'media')).status, 200, 'its photos');
    o.fail('wait-library');
    const lib = ask(t, 'library');
    await o.reached('library');
    const at = new Date(Date.now() + 60000);
    fs.utimesSync(zip, at, at);
    o.fail();
    const r = await lib;
    expect(r.status === 422 && /changed since you chose it/.test(r.body), `a library read meanwhile: ${r.status} ${r.body}`);
    o.clean('after both');
    // The page: replaced while it asks.
    await o.page(o.s, async (b) => {
      await b.cdp('Page.addScriptToEvaluateOnNewDocument', { source: DESKTOP(zip) });
      await b.reload();
      await b.waitFor('window.__allmylifeUndo && __allmylifeUndo.lib.state().loaded', 20000);
      await b.ev('__allmylifeUndo.save()');
      const was = o.is();
      for (const bytes of [other, zipOf([['allmylife.json', JSON.stringify({ ...o.theirs, title: 'Another' })], ['library.db', o.lib]])]) {
        await pickHere(b, zip, o.zip);
        fs.writeFileSync(zip, bytes);
        await b.click('#modal [data-yes]');
        await says(b, /changed since you chose it/);
        eq(o.is(), was, 'after it');
      }
      eq((await o.req('POST', '/api/library/unused', { files: ['none0001.jpg'] })).status, 200, 'deleting, after it');
      await pickHere(b, zip, o.zip);
      await b.click('#modal [data-yes]');
      await says(b, /^Backup restored/);
      eq(o.is().slice(1), BACKUP.slice(1), 'chosen again');
    });
  },
  // The drive fills up on the very last photo: it is counted as missing.
  async fullAtTheEnd(o) {
    const zip = path.join(o.files, 'b.zip');
    const bytes = zipOf([['allmylife.json', D.zipFile(o.zip, 'allmylife.json')], ['library.db', o.lib], ['photos/th000009.jpg', 'x']]);
    fs.writeFileSync(zip, bytes);
    o.fail('full-th000009.jpg');
    const { token } = await D.testOp(o.s.port, 'backup', { file: zip });
    const lines = (await o.req('POST', `/api/restore/${token}/media`)).body.trim().split('\n');
    eq(JSON.parse(lines.pop()), { error: 'The disk is full', done: 1, total: 1, failed: 1, mended: [], kept: 0 }, 'what the server says');
    await o.page(o.s, async (b) => {
      await b.cdp('Page.addScriptToEvaluateOnNewDocument', { source: DESKTOP(zip) });
      await b.reload();
      await b.waitFor('window.__allmylifeUndo && __allmylifeUndo.lib.state().loaded', 20000);
      await pickHere(b, zip, bytes);
      await b.click('#modal [data-yes]');
      await says(b, /^Backup restored, but 1 file couldn’t be put back/);
    });
  },
  // A photo change that isn't saved yet: the restore waits for another time, and the change lands. Then Undo has it.
  async changeFirst(o) {
    await o.page(o.s, async (b) => {
      await b.ev('__allmylifeUndo.save()');
      const was = o.is();
      await b.ev(HURRY);
      await b.ev('__allmylifeUndo.hold(true)');
      eq(await b.ev(`Promise.resolve(__allmylifeUndo.lib.change('Caption', [['set', 'pa000001', 'caption', 'Just now']]))`), true, 'the change');
      await restoreHere(b, o.zip);
      await says(b, /your last change isn’t saved/);
      eq([o.is(), o.has('library.restore.db')], [was, false], 'after it');
      eq((await o.req('POST', '/api/library/unused', { files: ['none0001.jpg'] })).status, 200, 'deleting, after it');
      await b.ev('__allmylifeUndo.hold(false)');
      await waitFor(() => o.is()[2] === 'Just now', 'the change, saved', 15000);
      await restoreHere(b, o.zip);
      await says(b, /Backup restored/);
      eq(o.is().slice(1), BACKUP.slice(1), 'the restore, once it is');
      await b.ev('Promise.resolve(__allmylifeUndo.undo()).then(() => 1)');
      await b.ev('__allmylifeUndo.save()');
      eq(o.is().slice(1), [4, 'Just now', true], 'undone');
    });
  },
  // …and it clashes with another window's save while the restore waits for it: that is settled first, and nothing is restored.
  async clashFirst(o) {
    await o.page(o.s, async (b) => {
      await b.ev('__allmylifeUndo.save()');
      await b.ev(HURRY);
      for (const zip of [o.zip, zipOf([['allmylife.json', JSON.stringify({ ...o.theirs, title: 'Bare', libraryId: undefined })], ['photos/th000009.jpg', 'x']])]) {
        await b.ev('__allmylifeUndo.hold(true)');
        eq(await b.ev(`Promise.resolve(__allmylifeUndo.lib.change('Caption', [['set', 'pa000001', 'caption', 'Mine']]))`), true, 'the change');
        eq((await (await o.window()).save({ title: 'Theirs', updatedAt: `theirs ${zip.length}` })).status, 200, 'another window’s save');
        // (Its save goes out while the photos are being put back.)
        await b.ev(`(() => { const real = window.fetch; window.fetch = async (u, x) => { if (/restoring/.test(u) && !(x && x.body)) { window.fetch = real; __allmylifeUndo.hold(false); await new Promise((r) => setTimeout(r, 3000)); } return real(u, x); }; })(), 1`);
        await restoreHere(b, zip);
        await b.waitFor(`!!document.querySelector('#modalCard [data-reload]')`, 15000);
        await sleep(1500);
        eq([await b.ev(`!!document.querySelector('#modalCard [data-reload]') && !document.querySelector('#modal').hidden`), o.is()[0], o.is()[1]], [true, 'Theirs', 4], 'after it');
        eq((await o.req('POST', '/api/library/unused', { files: ['none0001.jpg'] })).status, 200, 'deleting, after it');
        await b.ev(`setTimeout(() => document.querySelector('[data-reload]').click(), 0), 1`);
        await waitFor(() => b.cdp('Page.handleJavaScriptDialog', { accept: true }).then(() => true), 'the question before leaving', 5000).catch(() => {});
        await b.waitFor('window.__allmylifeUndo && window.__saves === undefined && __allmylifeUndo.lib.state().loaded', 20000);
        await b.ev(HURRY);
      }
      // …or before the restore asks: an ordinary change, which offers both versions. Nothing asks over that question.
      eq((await (await o.window()).save({ title: 'Theirs too', updatedAt: 'theirs too' })).status, 200, 'another window’s next save');
      await b.ev(`__allmylifeUndo.change((d) => { d.events[0].title = 'Mine'; }, 'Rename'), 1`);
      await b.waitFor(`!!document.querySelector('#modalCard [data-keep]')`, 15000);
      await dropHere(b, o.zip);
      await sleep(2500);
      eq([await b.ev(`!!document.querySelector('#modalCard [data-keep]') && !document.querySelector('#modal').hidden`), o.is()[0]], [true, 'Theirs too'], 'a backup dropped on that question');
      await b.click('#modalCard [data-keep]');
      await b.ev('__allmylifeUndo.save()');
      eq(o.saved().events[0].title, 'Mine', 'this window’s version, kept');
      await restoreHere(b, o.zip);
      await says(b, /Backup restored/);
    });
  },
  // The desktop's: the clash comes while the restore asks, or with a backup that can't be read any more. That question is there
  // to answer, another window's hold on deleting stays, and a restore can be chosen again.
  async clashAsks(o) {
    const zip = path.join(o.files, 'b.zip');
    await o.page(o.s, async (b) => {
      await b.cdp('Page.addScriptToEvaluateOnNewDocument', { source: DESKTOP(zip) });
      await b.reload();
      await b.waitFor('window.__allmylifeUndo && __allmylifeUndo.lib.state().loaded', 20000);
      await b.ev('__allmylifeUndo.save()');
      await b.ev(HURRY);
      const KEEP = `!!document.querySelector('#modalCard [data-keep]') && !document.querySelector('#modal').hidden`;
      const mine = async (n) => {
        await b.ev('__allmylifeUndo.hold(true)');
        await b.ev(`__allmylifeUndo.change((d) => { d.events[0].title = 'Mine ${n}'; }, 'Rename'), 1`);
        eq((await (await o.window()).save({ title: `Theirs ${n}`, updatedAt: `theirs ${n}` })).status, 200, 'another window’s save');
      };
      await mine(1);
      await pickHere(b, zip, o.zip);
      eq((await o.req('POST', '/api/library/restoring')).status, 200, 'another window restores');
      await b.ev('__allmylifeUndo.hold(false)');
      await b.waitFor(KEEP, 15000);
      await sleep(500);
      eq((await o.req('POST', '/api/library/unused', { files: ['none0001.jpg'] })).status, 409, 'deleting, while the other one restores');
      eq((await o.req('POST', '/api/library/restoring', { over: '' })).status, 200, 'the other one is over');
      await b.click('#modalCard [data-keep]');
      await b.ev('__allmylifeUndo.save()');
      eq(o.saved().events[0].title, 'Mine 1', 'kept');
      await mine(2);
      await pickHere(b, zip, o.zip);
      await b.ev(`(() => { const real = window.fetch; window.fetch = async (u, x) => { if (/\\/media$/.test(u)) { window.fetch = real; __allmylifeUndo.hold(false); await new Promise((r) => setTimeout(r, 3000)); } return real(u, x); }; })(), 1`);
      fs.writeFileSync(zip, 'something else');
      await b.click('#modal [data-yes]');
      await sleep(4500);
      eq(await b.ev(KEEP), true, 'the question, after the backup couldn’t be read');
      await b.click('#modalCard [data-keep]');
      await b.ev('__allmylifeUndo.save()');
      await pickHere(b, zip, o.zip);
      await b.click('#modal [data-yes]');
      await says(b, /^Backup restored/);
    });
  },
  // Restored where the library is gone, or damaged: Undo brings the timeline back, and the library stays. What was damaged is
  // kept, and doesn't count as a library to go back to.
  async nothingToReturn(o) {
    for (const how of ['gone', 'damaged']) {
      // (Its pictures are library items first, as in any timeline this version has opened.)
      await o.page(o.s, async (b) => {
        await b.waitFor('__allmylifeUndo.pics.state().on', 20000);
        await b.ev('__allmylifeUndo.save()');
      });
      await o.stop();
      fs.rmSync(o.at('library.db'));
      if (how === 'damaged') fs.writeFileSync(o.at('library.db'), 'not a database, and longer than the header of one: '.repeat(20));
      await o.start();
      eq((await o.library())[0], 'missing', how);
      const kept = () => fs.readdirSync(o.at('backups')).filter((n) => /^library-replaced/.test(n)).length;
      const n = kept();
      await o.page(o.s, async (b) => {
        await b.ev(`__allmylifeUndo.change((d) => { d.events[0].title = 'Before, ${how}'; }, 'Rename'), 1`);
        await b.ev('__allmylifeUndo.save()');
        const was = JSON.stringify(o.saved().events); // (what is saved: while the library is gone, the page can't show its pictures)
        await restoreHere(b, o.zip);
        await says(b, /Backup restored/);
        await b.ev('__allmylifeUndo.save()');
        eq([o.is().slice(1), kept()], [BACKUP.slice(1), n], `${how}: the restore`);
        await b.waitFor('__allmylifeUndo.pics.state().on', 10000).catch(async () => { throw new Error(`${how}: pictures stay off: ${await b.ev('JSON.stringify([__allmylifeUndo.pics.state(), __allmylifeUndo.lib.state()])')}`); });
        eq(await b.ev(`/Undo/.test(${TOAST})`), true, `${how}: its Undo`);
        await b.ev('Promise.resolve(__allmylifeUndo.undo()).then(() => 1)');
        await b.ev('__allmylifeUndo.save()');
        eq([JSON.stringify(o.saved().events) === was, o.is()[1], o.is()[3]], [true, 6, true], `${how}: undone`);
        await b.ev('Promise.resolve(__allmylifeUndo.redo()).then(() => 1)');
        await b.ev('__allmylifeUndo.save()');
        eq([JSON.stringify(o.saved().events) === was, o.is()[1], o.is()[3]], [false, 6, true], `${how}: redone`);
      }, false);
      eq(fs.readdirSync(o.dir).some((x) => /^library\.damaged-/.test(x)), how === 'damaged', `${how}: the damaged one`);
      await o.stop();
      await o.start();
      eq((await o.library())[0], 'on', `${how}: after a start`);
    }
  },
  // The library was only held by another program at the start: it is there all the same, and Undo brings it back.
  async heldAtStart(o) {
    // (With a change that is saved, and not settled in the library yet.)
    o.fail('done');
    await o.stage('ch1', 'Saved');
    eq((await (await o.window()).save({ title: 'Saved', updatedAt: 'saved', libCommits: ['ch1'] })).status, 200, 'the save');
    await o.stop();
    o.fail();
    const end = await hold(o.at('library.db'));
    try {
      await o.start();
      eq((await o.library())[0], 'missing', 'while it is held');
      await o.page(o.s, async (b) => {
        await b.ev('__allmylifeUndo.save()');
        await end();
        await restoreHere(b, o.zip);
        await says(b, /Backup restored/);
        await b.ev('__allmylifeUndo.save()');
        eq(o.is().slice(1), BACKUP.slice(1), 'the restore');
        await b.ev('Promise.resolve(__allmylifeUndo.undo()).then(() => 1)');
        await b.ev('__allmylifeUndo.save()');
        eq(o.is().slice(1), [4, 'Saved', true], 'undone');
      }, false);
    } finally {
      await end();
    }
    // A newer AllMyLife's, held at the start: it is never replaced.
    await o.stop();
    const d = new (require('node:sqlite').DatabaseSync)(o.at('library.db'));
    d.exec("UPDATE meta SET value = '99' WHERE key = 'schema'");
    d.close();
    const was = fs.readFileSync(o.at('library.db'));
    const free = await hold(o.at('library.db'));
    try {
      await o.start();
    } finally {
      await free();
    }
    const r = await o.upload();
    expect(r.status === 423 && /newer AllMyLife/.test(r.body), `a restore over a newer one: ${r.status} ${r.body}`);
    expect(fs.readFileSync(o.at('library.db')).equals(was), 'the newer library was changed');
  },
  // Stopped right after a damaged library went aside: the next start puts it with the damaged ones, not with those for Undo.
  async damagedStop(o) {
    await o.stop();
    fs.writeFileSync(o.at('library.db'), 'not a database, and longer than the header of one: '.repeat(20));
    await o.start({ ALLMYLIFE_TEST_CRASH: 'swap-in' });
    await o.begin();
    await o.send().catch(() => null);
    await o.s.dead;
    const kept = () => fs.readdirSync(o.at('backups')).filter((n) => /^library-replaced/.test(n)).length;
    eq(kept(), 1, 'after the stop');
    await o.start();
    eq([o.is().slice(1), kept(), fs.readdirSync(o.dir).filter((x) => /^library\.damaged-/.test(x)).length], [BACKUP.slice(1), 0, 1], 'after a start');
  },
  // Another window restored a backup, and this one can't read its library: the old one's pictures aren't shown on it.
  async otherReads(o) {
    await o.page(o.s, async (b) => {
      await b.ev('__allmylifeUndo.save()');
      await b.ev(`(() => { const real = window.fetch; window.__cut = true; window.fetch = (u, x) => window.__cut && /^api\\/library(\\?since|$)/.test(u) ? Promise.reject(new TypeError('Failed to fetch')) : real(u, x); })(), 1`);
      await o.begin();
      o.tl.events = o.tl.events.map((e, i) => (i ? e : { ...e, title: 'Theirs' }));
      eq((await o.send()).status, 200, 'the other window’s');
      const back = () => b.ev(`document.dispatchEvent(new Event('visibilitychange')), 1`);
      await back();
      await b.waitFor(`__allmylifeUndo.data().events[0].title === 'Theirs'`, 15000);
      eq(await b.ev('[__allmylifeUndo.lib.state().loaded, __allmylifeUndo.lib.state().items]'), [false, 0], 'what it holds');
      await b.ev('window.__cut = false, 1');
      await back();
      await b.waitFor('__allmylifeUndo.lib.state().loaded && __allmylifeUndo.lib.state().items === 6 && __allmylifeUndo.pics.state().on', 15000);
      // A backup of this same library, and the window that restored it has saved again since.
      await b.ev('window.__cut = true, 1');
      eq((await (await o.window()).save({ title: 'Again', updatedAt: 'again', libRestored: 'rAgain' })).status, 200, 'its next save');
      await back();
      await b.waitFor(`__allmylifeUndo.data().title === 'Again' || !__allmylifeUndo.lib.state().loaded`, 15000);
      eq(await b.ev('[__allmylifeUndo.lib.state().loaded, __allmylifeUndo.lib.state().items]'), [false, 0], 'what it holds of the same library');
    });
  },
  // A change was saved, and couldn't be settled in the library then. Undo of a restore after it still has it.
  async settledFirst(o) {
    o.fail('done');
    await o.stage('ch1', 'Saved');
    const w = await o.window();
    eq([(await w.save({ title: 'Saved', updatedAt: 'saved', libCommits: ['ch1'] })).status, o.is()[2]], [200, 'Saved'], 'the save');
    const mine = o.saved();
    o.fail();
    await o.begin();
    eq([(await o.send()).status, o.is()], [200, BACKUP], 'the restore');
    const { mark, libraryId } = JSON.parse((await o.req('POST', '/api/library/restore-from', { replaced: o.tl.libRestore })).body);
    eq((await o.send({ ...mine, updatedAt: 'undone', libraryId, libRestore: mark, libCommits: [] }, o.stamp())).status, 200, 'its Undo');
    eq(o.is(), ['Saved', 4, 'Saved', true], 'after Undo');
  },
  // Another window restored a backup first: this one's is refused, and there is no keeping it.
  async restoredFirst(o) {
    await o.page(o.s, async (b) => {
      await b.ev('__allmylifeUndo.save()');
      await b.ev('__allmylifeUndo.hold(true)');
      await b.ev(HURRY);
      const base = o.stamp();
      await o.begin();
      eq((await o.send()).status, 200, 'the other window’s');
      let was = o.is();
      await o.begin();
      for (const headers of [{}, { 'X-AllMyLife-Force': '1' }]) {
        const r = await o.send({ ...o.tl, title: 'Mine', updatedAt: 'mine' }, base, headers);
        expect(r.status === 409 && /^Library replaced/.test(r.body), `a restore over it${headers['X-AllMyLife-Force'] ? ', forced' : ''}: ${r.status} ${r.body}`);
      }
      // After a start too, when an ordinary save took the restore's name off the timeline.
      eq((await (await o.window()).save({ title: 'Since', updatedAt: 'since' })).status, 200, 'the other window’s next save');
      const kept = { ...o.saved(), title: 'Kept', updatedAt: 'kept' };
      eq((await (await o.window()).save({ title: 'Later', updatedAt: 'later' })).status, 200, 'one more save');
      const { port } = o.s;
      await o.stop();
      await o.start({}, { port });
      eq(o.s.port, port, 'the port after a start');
      await o.begin();
      const r = await o.send({ ...o.tl, title: 'Mine', updatedAt: 'mine' }, base, { 'X-AllMyLife-Force': '1' });
      expect(r.status === 409 && /^Library replaced/.test(r.body), `a restore over it, forced, after a start: ${r.status} ${r.body}`);
      // Another window's own edit from after that restore is kept over it, start or not.
      eq((await o.send(kept, 'since', { 'X-AllMyLife-Force': '1' })).status, 200, 'an ordinary version from after the restore, kept');
      was = o.is();
      await restoreHere(b, o.zip);
      await says(b, /isn’t saved yet/);
      await b.ev('__allmylifeUndo.hold(false)');
      await b.waitFor(`!!document.querySelector('#modalCard [data-reload]')`, 10000);
      eq(await b.ev(`[!!document.querySelector('#modalCard [data-keep]'), /restored a backup too/.test(document.querySelector('#modalCard').innerText)]`), [false, true], 'what it offers');
      eq(o.is(), was, 'after it');
    });
  },
  // The library is gone when a backup is made: the backup says so, and so does a restore of it somewhere else.
  async noLibrary(o) {
    await o.stop();
    fs.renameSync(o.at('library.db'), path.join(o.files, 'away.db'));
    await o.start();
    eq((await o.library())[0], 'missing', 'its library');
    eq(JSON.parse((await o.req('GET', '/api/backup.zip?check=1')).body).noLibrary, true, 'the check before a backup');
    const bare = (await o.req('GET', '/api/backup.zip')).buf;
    expect(!bare.includes('library.db') || !/library\.db/.test(String(D.zipFile(bare, 'README.txt'))), 'its README names a library that isn’t in it');
    expect(/does not hold your Personal Media Library/.test(String(D.zipFile(bare, 'README.txt'))), 'its README doesn’t say so');
    expect(/documents and their notes would be missing/.test(String(D.zipFile(bare, 'README.txt'))), 'its README doesn’t name the documents');
    const asks = async (b, zip) => {
      await dropHere(b, zip);
      await b.waitFor(`/Replace your timeline/.test(document.querySelector('#modalCard').innerText)`, 15000);
      const words = await b.ev(`document.querySelector('#modalCard').innerText`);
      if (process.env.AML_SHOTS) await sleep(600);
      if (process.env.AML_SHOTS) await b.shot(path.join(process.env.AML_SHOTS, `restore-asks-${/doesn’t have/.test(words)}.png`));
      await b.ev(`document.querySelector('#modal [data-no]').click(), 1`);
      await b.waitFor(`document.querySelector('#modal').hidden`, 5000);
      const lacks = /doesn’t have its Personal Media Library in it/.test(words);
      if (lacks) expect(/albums, tags, some photos, and documents and their notes may be missing/.test(words), `it says “${words}”`);
      return lacks;
    };
    await o.page(o.s, async (b) => {
      eq([await asks(b, bare), await asks(b, o.zip)], [true, false], 'its own backup while the library is gone, and one with a library');
      await b.ev(`document.querySelector('#toast').hidden = true, document.querySelector('#menu [data-act="export"]').click(), 1`);
      await says(b, /Not in it: your Personal Media Library \(albums, tags, some photos, and your documents and their notes\)/, 'the backup');
      if (process.env.AML_SHOTS) await sleep(600).then(() => b.shot(path.join(process.env.AML_SHOTS, 'backup-no-library.png')));
    }, false);
    await o.stop();
    fs.renameSync(path.join(o.files, 'away.db'), o.at('library.db'));
    await o.start();
    const full = JSON.parse((await o.req('GET', '/api/backup.zip?check=1')).body);
    eq(full.noLibrary, undefined, 'the check, with its library');
    await o.page(o.s, async (b) => {
      eq([await asks(b, zipOf([['allmylife.json', JSON.stringify({ ...o.theirs, libraryId: 'libanother0001' })]])), await asks(b, bare), await asks(b, o.zip)], [true, false, false], 'another folder’s without its library, this one’s own, one with it');
    });
  },
  // A restore that went in only when it was tried again is over for deleting, too; and each is counted once.
  async overOnce(o) {
    const empties = async () => (await o.req('POST', '/api/library/unused', { files: ['none0001.jpg'] })).status;
    await o.req('POST', '/api/library/restoring');
    await o.begin();
    o.fail('in back');
    refused(await o.send(), 503, 'held', 'the restore');
    o.fail();
    eq([(await o.send()).status, o.is(), await empties()], [200, BACKUP, 200], 'tried again');
    // Its answer got lost, and another window's restore is on its way by the time it is sent again.
    await o.req('POST', '/api/library/restoring');
    eq([(await o.send()).status, await empties()], [200, 409], 'sent once more');
    await o.req('POST', '/api/library/restoring', { over: '' });
    eq(await empties(), 200, 'both over');
  },
  // One restore at a time in the folder: who has the turn has it until its window, or its AllMyLife, goes.
  async oneTurn(o) {
    const take = (s = o.s) => new Promise((done, no) => {
      const q = require('http').request({ host: '127.0.0.1', port: s.port, method: 'POST', path: '/api/library/restoring?turn', headers: { Host: `localhost:${s.port}` } }, (r) => {
        r.on('error', () => {});
        if (r.statusCode === 200) return done({ status: 200, id: r.headers['x-allmylife-turn'], go: () => q.destroy() });
        let body = '';
        r.on('data', (d) => (body += d));
        r.on('end', () => done({ status: r.statusCode, body }));
      });
      q.on('error', no);
      q.end();
    });
    const zip = path.join(o.files, 'b.zip');
    fs.writeFileSync(zip, o.zip);
    const { token } = await D.testOp(o.s.port, 'backup', { file: zip });
    const kept = JSON.parse((await o.upload()).body).mark; // (one before it, by a window that has gone)
    const mine = await take();
    eq([mine.status, !!mine.id], [200, true], 'the first one');
    const no = await take();
    expect(no.status === 423 && /Another AllMyLife window is restoring a backup/.test(no.body), `a second one: ${no.status} ${no.body}`);
    // Nothing of another one goes in meanwhile, nor is a restore undone; its own does.
    const asks = (headers) => [
      ['PUT', '/api/library/restore', o.lib, { 'Content-Type': 'application/octet-stream' }],
      ['POST', '/api/library/restore-from', { replaced: kept }],
      ['GET', '/api/restore-file/pa000009.jpg?size=1&crc=1'],
      ['PUT', '/api/restore-file/pa000009.jpg?size=1&crc=2212294583', Buffer.from('1'), { 'Content-Type': 'application/octet-stream' }],
      ['POST', `/api/restore/${token}/media`],
      ['POST', `/api/restore/${token}/library`],
    ].map(([m, p, body, h = {}]) => async () => (await o.req(m, p, body, { ...h, ...headers })).status);
    const all = async (headers) => { const out = []; for (const f of asks(headers)) out.push(await f()); return out; };
    eq([await all({}), await all({ 'X-AllMyLife-Turn': 'another' }), o.has('photos/pa000009.jpg')], [Array(6).fill(423), Array(6).fill(423), false], 'others, meanwhile');
    eq(await all({ 'X-AllMyLife-Turn': mine.id }), [200, 404, 200, 200, 200, 200], 'its own');
    // A second AllMyLife with this folder.
    const two = await o.start({}, { second: true });
    eq((await take(two)).status, 423, 'in a second AllMyLife');
    // (…which does no step of one either, and nobody goes on with a turn that is over.)
    const there = async (h) => (await o.req('PUT', '/api/restore-file/pa000008.jpg?size=1&crc=2212294583', Buffer.from('1'), { 'Content-Type': 'application/octet-stream', ...h }, two)).status;
    const undo = async () => (await o.req('POST', '/api/library/restore-from', { replaced: kept }, {}, two)).status;
    eq([await there({}), await there({ 'X-AllMyLife-Turn': mine.id }), await undo(), o.has('photos/pa000008.jpg')], [423, 423, 423, false], 'a step in the second AllMyLife');
    // Nothing is deleted for good for as long as somebody has the turn, however long ago the last step was.
    await o.req('POST', '/api/library/restoring', { over: '' });
    eq((await o.req('POST', '/api/library/unused', { files: ['none0001.jpg'] })).status, 409, 'deleting while somebody has the turn');
    mine.go();
    const next = await waitFor(async () => { const t = await take(two); return t.status === 200 && t; }, 'the turn, once the window that had it has gone', 8000);
    eq((await take()).status, 423, 'in the first AllMyLife, while the second has it');
    // That AllMyLife is killed.
    two.child.kill('SIGKILL');
    await two.dead;
    const last = await waitFor(async () => { const t = await take(); return t.status === 200 && t; }, 'the turn, once the AllMyLife that had it was killed', 8000);
    // Its window goes in the middle, and what it began with it: nothing holds up deleting any more.
    eq((await o.req('PUT', '/api/restore-file/pa000007.jpg?size=1&crc=2212294583', Buffer.from('1'), { 'Content-Type': 'application/octet-stream', 'X-AllMyLife-Turn': last.id })).status, 200, 'a photo');
    const empties = async () => (await o.req('POST', '/api/library/unused', { files: ['none0001.jpg'] })).status;
    eq(await empties(), 409, 'deleting, while it restores');
    last.go();
    await waitFor(async () => (await empties()) === 200, 'deleting, once the window that restored has gone', 3000);
    expect(next.id, 'the second one’s turn');
  },
  // Originals the backup names, and neither it nor the folder has: said before Replace and after it, both ways of restoring, also
  // for one that says nothing of them itself (all of them, before 3.0.0). Not those that are still here, nor small pictures.
  async tellsMissing(o) {
    const life = { ...o.theirs, title: 'Lacking', people: [{ id: 'p1', name: 'Made up', photo: { file: 'pp000001.jpg', thumb: 'pp000001.thumb.jpg' } }] };
    const files = [['allmylife.json', JSON.stringify(life)], ['library.db', o.lib], ['photos/th000001.jpg', 'in it']];
    const held = (n) => fs.writeFileSync(o.at(`photos/${n}`), 'x');
    const video = fs.readdirSync(o.at('photos')).find((n) => /\.mp4$/.test(n));
    fs.rmSync(o.at(`photos/${video}`));
    fs.rmSync(o.at('photos/pa000001.thumb.jpg'));
    const zip = path.join(o.files, 'b.zip');
    const asked = async (b) => b.ev(`document.querySelector('#modalCard').innerText`);
    const ASKS = /2 photos and 1 video won’t come back: they aren’t in this backup or in your memories folder\./;
    const SAYS = /^Backup restored.*2 photos and 1 video are missing: they aren’t in the backup or in your memories folder/;
    const yes = (b) => b.click('#modal [data-yes]');
    await o.page(o.s, async (b) => {
      await dropHere(b, zipOf(files));
      await b.waitFor(`/Replace your timeline/.test(document.querySelector('#modalCard').innerText)`, 15000);
      expect(ASKS.test(await asked(b)), `the question: ${await asked(b)}`);
      if (process.env.AML_SHOTS) await b.shot(path.join(process.env.AML_SHOTS, 'restore-missing-ask.png'));
      await yes(b);
      await says(b, SAYS);
      if (process.env.AML_SHOTS) await b.shot(path.join(process.env.AML_SHOTS, 'restore-missing-done.png'));
      await b.ev('__allmylifeUndo.save()');
      await b.cdp('Page.addScriptToEvaluateOnNewDocument', { source: DESKTOP(zip) });
      await b.reload();
      await b.waitFor('window.__allmylifeUndo && __allmylifeUndo.lib.state().loaded', 20000);
      await pickHere(b, zip, zipOf(files));
      expect(ASKS.test(await asked(b)), `the desktop’s question: ${await asked(b)}`);
      await yes(b);
      await says(b, SAYS, 'the desktop’s');
      await b.ev('__allmylifeUndo.save()');
      // Still in the folder: nothing is missing, and nothing is said.
      for (const n of [video, 'th000002.jpg', 'pp000001.jpg']) held(n);
      await pickHere(b, zip, zipOf(files));
      expect(!/missing|won’t come back/.test(await asked(b)), `with all of them here: ${await asked(b)}`);
      await yes(b);
      await says(b, /^Backup restored with 1 photo(\s*Undo restore)?\s*$/, 'with all of them here');
      // One, by its timeline alone.
      fs.rmSync(o.at('photos/pp000001.jpg'));
      await dropHere(b, zipOf([['allmylife.json', JSON.stringify({ ...life, libraryId: undefined })]]));
      await b.waitFor(`/Replace your timeline/.test(document.querySelector('#modalCard').innerText)`, 15000);
      expect(/1 photo won’t come back: it isn’t/.test(await asked(b)), `one: ${await asked(b)}`);
      await yes(b);
      await says(b, /1 photo is missing: it isn’t in the backup/, 'one');
    });
    // A bare timeline that goes with the library here: its memories name their photos by that one. And what a library's names take.
    const at = (await o.library())[0] === 'on' && JSON.parse((await o.req('GET', '/api/library')).body).libraryId;
    const lacks = async (tl, lib = '') => JSON.parse((await o.req('POST', '/api/restore-lacks', Buffer.concat([Buffer.from(`[]\n${JSON.stringify(tl)}\n`), Buffer.from(lib)]), { 'Content-Type': 'application/octet-stream' })).body);
    const by = { ...o.theirs, libraryId: at, people: [], events: [{ id: 'e1', title: 'By its item', start: '2020', layerId: o.theirs.layers[0].id, items: ['th000001'] }] };
    fs.rmSync(o.at('photos/th000001.jpg'));
    fs.mkdirSync(o.at('photos/th000001.jpg'));
    eq([(await lacks(by)).photos, (await lacks({ ...by, libraryId: 'libanother0001' })).photos], [1, 0], 'by its item');
    expect((await lacks(by, o.lib)).keptBytes > 10, 'what the names of a library’s photos take isn’t said');
    eq(fs.readdirSync(o.dir).filter((n) => /upload/.test(n)), [], 'left in the folder');
  },
  // How big a backup's timeline is once it is saved: with the names of its own library's photos, never of those that are here.
  async itsOwnSize(o) {
    const many = Array.from({ length: 30000 }, (_, i) => `kp${String(i).padStart(30, '0')}`);
    const mb = 1024 * 1024;
    const zipWith = (more, pad) => {
      const t = { ...o.theirs, ...more, title: '' };
      return zipOf([['allmylife.json', JSON.stringify({ ...t, title: 'x'.repeat(pad - Buffer.byteLength(JSON.stringify(t))) }), true], ['library.db', o.lib]]);
    };
    await o.page(o.s, async (b) => {
      await dropHere(b, zipWith({}, 50.5 * mb));
      await says(b, /its timeline is over 50 MB/, 'one that never could be saved');
      for (let i = 0; i < many.length; i += 5000) await D.testOp(o.s.port, 'write', { by: 'bg', items: many.slice(i, i + 5000).map((id) => ({ id, kind: 'photo', origin: 'memory', file: `photos/${id}.jpg`, state: 'stored' })) });
      await b.reload();
      await b.waitFor('window.__allmylifeUndo && __allmylifeUndo.lib.state().loaded', 20000);
      const kept = (await b.ev('(__allmylifeUndo.lib.file().keptPhotos || []).length'));
      expect(kept >= many.length, `the check needs a long list of photos here: ${kept}`);
      // (Its own list of names isn't what is saved either: that is its library's.)
      await dropHere(b, zipWith({ keptPhotos: many.map((id) => `${id}.jpg`) }, 50.5 * mb));
      await b.waitFor(`/Replace your timeline/.test(document.querySelector('#modalCard').innerText)`, 30000).catch(async () => { throw new Error(`a backup that fits is refused: “${await b.ev(TOAST)}”`); });
      // And it really is saved.
      await b.click('#modal [data-yes]');
      await says(b, /^Backup restored/, 'one that fits');
      await b.waitFor(`__allmylifeUndo.save().then(() => !__allmylifeUndo.lib.state().restore)`, 60000);
      const saved = JSON.parse(fs.readFileSync(o.at('allmylife.json'), 'utf8'));
      eq([/^x+$/.test(saved.title), (saved.keptPhotos || []).length < 100], [true, true], 'what is saved');
    });
  },
  // Deleting waits for as long as the photos or the library are being copied, and a quarter of an hour more.
  async longCopy(o) {
    const clock = path.join(o.files, 'clock.txt');
    const at = (minutes) => fs.writeFileSync(clock, String(minutes));
    at(0);
    await o.stop();
    await o.start({}, { tick: clockFile(o, clock) });
    const empties = async () => (await o.req('POST', '/api/library/unused', { files: ['none0001.jpg'] })).status;
    const zip = path.join(o.files, 'b.zip');
    fs.writeFileSync(zip, o.zip);
    const { token } = await D.testOp(o.s.port, 'backup', { file: zip });
    await o.req('POST', '/api/library/restoring');
    eq((await o.req('POST', `/api/restore/${token}/media`)).status, 200, 'the photos');
    o.fail('wait-library');
    const lib = o.req('POST', `/api/restore/${token}/library`);
    await o.reached('library');
    at(20);
    // (Another window's restore begins and is given up meanwhile.)
    await o.req('POST', '/api/library/restoring');
    await o.req('POST', '/api/library/restoring', { over: '' });
    eq(await empties(), 409, 'while its library is copied');
    o.fail();
    eq((await lib).status, 200, 'the library');
    at(34);
    eq(await empties(), 409, 'a while after it');
    at(36);
    eq(await empties(), 200, 'long after it');
    // A photo sent the browser's way, however long it takes.
    await o.req('POST', '/api/library/restoring');
    for (const method of ['GET', 'PUT']) {
      o.fail('wait-file');
      const sent = o.req(method, '/api/restore-file/pa000001.jpg?size=1&crc=1', method === 'PUT' ? Buffer.from('y') : undefined, { 'Content-Type': 'application/octet-stream' });
      sent.catch(() => {});
      await o.reached('file');
      at(method === 'GET' ? 56 : 76);
      eq(await empties(), 409, `while a photo is compared (${method})`);
      o.fail();
      await sent;
      eq(await empties(), 409, `right after it (${method})`);
    }
    await o.req('POST', '/api/library/restoring', { over: '' });
    at(96);
    // Asked whether a photo is still the same (Find duplicates does, all the time): that is no part of a restore.
    await o.req('POST', '/api/library/restoring');
    at(106);
    eq((await o.req('HEAD', '/photos/pa000001.jpg', undefined, { 'X-AllMyLife-Tag': '1' })).status, 200, 'asking for the tag of a photo');
    at(112);
    eq(await empties(), 200, 'long after a restore, with a photo’s tag asked for meanwhile');
    // The browser's way; and one that waits to delete behind it.
    o.fail('wait-prepare');
    const up = o.upload();
    await o.reached('prepare');
    at(120);
    const waits = empties();
    await sleep(500);
    o.fail();
    eq([(await up).status, await waits], [200, 409], 'behind a library that took long to get ready');
  },
};

// Two AllMyLifes, and a program that knows nothing of either, saving at any moment: the one that is there is never written over.
Object.assign(STEPS, {
  async oneAtATime(o) {
    const theirs = (n) => ({ ...o.saved(), title: `Theirs ${n}`, updatedAt: `theirs ${n}` });
    const is = (n) => [`Theirs ${n}`, 4, 'Now', true];
    // Between the look at the timeline and the copy that is kept of it.
    await o.begin();
    o.fail('wait-agreed');
    let saving = o.send();
    await o.reached('agreed');
    o.put(theirs(1));
    o.fail();
    eq([(await saving).status, o.is()], [409, is(1)], 'saved right after a restore’s look at it');
    // An ordinary save, too.
    o.fail('wait-saving');
    saving = o.send({ ...o.saved(), title: 'Mine', updatedAt: 'mine' }, 'theirs 1');
    await o.reached('saving');
    o.put(theirs(2));
    o.fail();
    eq([(await saving).status, o.is()], [409, is(2)], 'saved right before an ordinary save');
    if (WINDOWS) {
      // Held for a moment, so its rename is tried again; saved in between.
      let free = await o.hold('allmylife.json', 'ReadWrite');
      saving = o.send({ ...o.saved(), title: 'Mine', updatedAt: 'mine' }, 'theirs 2');
      await sleep(300);
      o.put(theirs(3));
      await free();
      eq([(await saving).status, o.is()], [409, is(3)], 'saved between two tries');
      await o.begin();
      free = await o.hold('allmylife.json', 'ReadWrite');
      saving = o.send();
      await sleep(400);
      o.put(theirs(4));
      await free();
      eq([(await saving).status, o.is()], [409, is(4)], 'saved between two tries of a restore');
    }
    // A second AllMyLife waits until the first has saved, and then hears that it was changed.
    const two = await o.start({ ALLMYLIFE_TEST_SWAP: '' }, { second: true });
    const now = o.saved();
    const base = o.stamp();
    o.fail('wait-saving');
    const first = o.send({ ...now, title: 'First', updatedAt: 'first' }, base);
    await o.reached('saving');
    let done = false;
    const second = o.send({ ...now, title: 'Second', updatedAt: 'second' }, base, {}, two).finally(() => (done = true));
    for (const x of [first, second]) x.catch(() => {}); // (when the check below fails, they end with the server)
    await sleep(700);
    eq([done, o.has('photos')], [false, true], 'the second one’s save, while the first saves');
    o.fail();
    eq([(await first).status, (await second).status, o.is()[0]], [200, 409, 'First'], 'both saves');
    expect(!/MaxListeners/.test(two.err()), `waiting left something behind: ${two.err().slice(0, 300)}`);
    // One that is killed in the middle holds nobody up.
    o.fail('wait-saving');
    o.send({ ...now, title: 'Third', updatedAt: 'third' }, 'first').catch(() => {});
    await o.reached('saving');
    o.s.child.kill('SIGKILL');
    await o.s.dead;
    o.fail();
    eq([(await o.send({ ...now, title: 'Fourth', updatedAt: 'fourth' }, 'first', {}, two)).status, o.is()[0]], [200, 'Fourth'], 'after the first one was killed');
  },
  // Another program puts a timeline there that looks the same (its version, size and time), or holds the one that is there.
  async looksTheSame(o) {
    const putAs = (tl) => {
      const st = fs.statSync(o.at('allmylife.json'));
      o.put(tl);
      eq(fs.statSync(o.at('allmylife.json')).size, st.size, 'its size');
      fs.utimesSync(o.at('allmylife.json'), st.atimeMs / 1000, st.mtimeMs / 1000);
    };
    const other = (n) => ({ ...o.saved(), title: `Nov${n}` });
    const first = await o.send({ ...o.saved(), title: 'Old1', updatedAt: 'one' }, 'now');
    eq(first.status, 200, 'a save');
    // Between two tries of an ordinary save, and of a restore.
    if (WINDOWS) for (const restore of [false, true]) {
      if (restore) await o.begin();
      const free = await o.hold('allmylife.json', 'ReadWrite');
      const saving = restore ? o.send() : o.send({ ...o.saved(), title: 'Mine', updatedAt: 'mine' }, 'one');
      await sleep(400);
      putAs(other(restore ? 2 : 1));
      await free();
      eq([(await saving).status, o.is()[0]], [409, restore ? 'Nov2' : 'Nov1'], `put there between two tries${restore ? ' of a restore' : ''}`);
    }
    // After the look at it, before the swap.
    o.fail('wait-saving');
    let saving = o.send({ ...o.saved(), title: 'Mine', updatedAt: 'mine' }, 'one');
    await o.reached('saving');
    putAs(other(3));
    o.fail();
    eq([(await saving).status, o.is()[0]], [409, 'Nov3'], 'put there right before the save');
    eq((await o.send({ ...o.saved(), title: 'Mine', updatedAt: 'mine' }, 'one')).status, 200, 'the next save');
    // Held so that nobody can read it: what is there isn't known, so nothing goes over it; and the save goes through once it is free.
    if (WINDOWS) {
      putAs(other(4));
      const held = o.saved();
      const free = await o.hold('allmylife.json', 'None');
      const r = await o.send({ ...held, title: 'Late', updatedAt: 'late' }, 'another');
      expect(r.status === 503 && /Another program is using the file with your memories/.test(r.body), `a save while it is held: ${r.status} ${r.body}`);
      await free();
      eq([(await o.send({ ...o.saved(), title: 'Late', updatedAt: 'late' }, 'another')).status, o.is()[0]], [409, 'Nov4'], 'over a version it doesn’t know');
      eq([(await o.send({ ...o.saved(), title: 'Late', updatedAt: 'late' }, 'mine')).status, o.is()[0]], [200, 'Late'], 'once it is free');
    }
    // No pipe can be made here at all: it saves all the same, and still never over what somebody else saved.
    o.fail('pipe');
    eq([(await o.send({ ...o.saved(), title: 'Pipeless', updatedAt: 'pipeless' }, WINDOWS ? 'late' : 'mine')).status, o.is()[0]], [200, 'Pipeless'], 'without the pipe');
    o.fail('pipe wait-saving');
    saving = o.send({ ...o.saved(), title: 'Mine', updatedAt: 'mine' }, 'pipeless');
    await o.reached('saving');
    o.put({ ...o.saved(), title: 'Theirs', updatedAt: 'theirs' });
    o.fail('pipe');
    eq([(await saving).status, o.is()[0]], [409, 'Theirs'], 'saved by another one, without the pipe');
  },
  // At a start the timeline from before a restore comes back; another program saves right then: its timeline stays.
  async savedOverReturn(o) {
    await o.stop();
    await o.start({ ALLMYLIFE_TEST_CRASH: 'swapped' });
    await o.begin();
    await o.send().catch(() => null);
    await o.s.dead;
    fs.writeFileSync(o.at('library.restore.db'), 'not a database, and longer than the header of one: '.repeat(20));
    const { libRestore, ...tl } = o.saved();
    o.fail('wait-return');
    const starting = o.start();
    await o.reached('return');
    o.put({ ...tl, title: 'Theirs' });
    o.fail();
    await starting;
    eq(o.saved().title, 'Theirs', 'the timeline saved while it started');
  },
  // …or before a start, by one that keeps what it doesn't know: it goes back all the same, and the one it goes over is kept.
  async savedOverStop(o) {
    await o.stop();
    await o.start({ ALLMYLIFE_TEST_CRASH: 'swapped' });
    await o.begin();
    await o.send().catch(() => null);
    await o.s.dead;
    fs.writeFileSync(o.at('library.restore.db'), 'not a database, and longer than the header of one: '.repeat(20));
    o.put({ ...o.saved(), title: 'Theirs' });
    // On a drive that is full, and where a file can't have a second name, it waits for room, and says so.
    const full = path.join(o.files, 'full.txt');
    const tick = path.join(o.files, 'full.cjs');
    fs.writeFileSync(full, '');
    fs.writeFileSync(tick, `const fs = require('fs'); const { link, open } = fs.promises; const no = (code) => Object.assign(new Error(code), { code });
      fs.promises.link = async (...a) => { if (fs.existsSync(${JSON.stringify(full)})) throw no('ENOTSUP'); return link(...a); };
      fs.promises.open = async (f, ...a) => { const fh = await open(f, ...a); if (/allmylife-replaced-/.test(String(f)) && fs.existsSync(${JSON.stringify(full)})) fh.writeFile = async () => { throw no('ENOSPC'); }; return fh; };`);
    await o.start({}, { tick });
    const no = await o.send({ ...o.saved(), libRestore: undefined, updatedAt: 'full' }, o.saved().updatedAt);
    expect(no.status === 507 && /Free some room/.test(no.body), `a save meanwhile: ${no.status} ${no.body}`);
    eq([o.saved().title, fs.readdirSync(o.at('backups')).filter((n) => /replaced/.test(n))], ['Theirs', []], 'on a full drive');
    fs.rmSync(full);
    await o.send({ ...o.saved(), libRestore: undefined, updatedAt: 'room' }, 'none of these');
    eq([o.is(), await o.library()], [NOW, ['on', 4]], 'once there is room');
    const kept = fs.readdirSync(o.at('backups')).filter((n) => /^allmylife-replaced-/.test(n));
    eq(kept.map((n) => JSON.parse(fs.readFileSync(o.at(`backups/${n}`), 'utf8')).title), ['Theirs'], 'the timeline it went over');
  },
  // The drive can't read the timeline that is there: nobody knows whose version it is, so only a backup takes its place.
  async driveFails(o) {
    const bad = path.join(o.files, 'bad.txt');
    const tick = path.join(o.files, 'drive.cjs');
    fs.writeFileSync(tick, `const fs = require('fs'); const { readFileSync } = fs; fs.readFileSync = (f, ...a) => { if (/allmylife\\.json$/.test(String(f)) && fs.existsSync(${JSON.stringify(bad)})) throw Object.assign(new Error('EIO: i/o error, read'), { code: 'EIO' }); return readFileSync(f, ...a); };
      const { readFile } = fs.promises; fs.promises.readFile = async (f, ...a) => { if (/allmylife\\.json$/.test(String(f)) && fs.existsSync(${JSON.stringify(bad)})) throw Object.assign(new Error('EIO: i/o error, read'), { code: 'EIO' }); return readFile(f, ...a); };`);
    await o.stop();
    await o.start({}, { tick });
    o.put({ ...o.saved(), title: 'Theirs', updatedAt: 'theirs' });
    const mine = { ...o.saved(), title: 'Mine', updatedAt: 'mine' };
    fs.writeFileSync(bad, '');
    const r = await o.send(mine, 'now');
    expect(r.status === 503 && /^The drive can’t read the file with your memories/.test(r.body), `a save over one that can’t be read: ${r.status} ${r.body}`);
    eq(o.saved().title, 'Theirs', 'the timeline that is there');
    fs.rmSync(bad);
    eq((await o.send(mine, 'now')).status, 409, 'once it can be read');
    fs.writeFileSync(bad, '');
    fs.utimesSync(o.at('allmylife.json'), 1.6e9, 1.6e9); // (looked at again)
    const kept = await o.send(mine, '', { 'X-AllMyLife-Force': '1' });
    eq([kept.status, o.saved().title], [503, 'Theirs'], 'this window’s version kept over it');
    eq([(await o.send(mine, '', { 'X-AllMyLife-Force': '1', 'X-AllMyLife-Restore': '1' })).status, o.saved().title], [200, 'Mine'], 'a backup in its place');
    fs.rmSync(bad);
    // It could be read a moment ago, and now it can't: that is no other window's save.
    for (const force of [{}, { 'X-AllMyLife-Force': '1' }]) {
      o.fail('wait-saving');
      const saving = o.send({ ...mine, title: 'Later', updatedAt: 'later' }, 'mine', force);
      await o.reached('saving');
      fs.writeFileSync(bad, '');
      fs.utimesSync(o.at('allmylife.json'), 1.6e9, 1.6e9);
      o.fail();
      const late = await saving;
      expect(late.status === 503 && /^The drive can’t read the file with your memories/.test(late.body), `it fails right before the swap: ${late.status} ${late.body}`);
      eq([o.saved().title, fs.readdirSync(o.dir).filter((n) => /\.tmp$/.test(n))], ['Mine', []], 'the timeline after it');
      fs.rmSync(bad);
    }
    // In the page: another window's version, kept over; and a backup, once the timeline couldn't be read at all.
    const title = () => o.saved().title;
    await o.page(o.s, async (b) => {
      o.put({ ...o.saved(), title: 'Theirs', updatedAt: 'theirs' });
      await b.ev(`__allmylifeUndo.change((d) => { d.title = 'This window'; }), 1`);
      await b.waitFor(`!!document.querySelector('#modalCard [data-keep]')`, 15000);
      fs.writeFileSync(bad, '');
      fs.utimesSync(o.at('allmylife.json'), 1.5e9, 1.5e9);
      await b.click('#modalCard [data-keep]');
      await b.waitFor(`/The drive can’t read the file/.test(document.body.innerHTML)`, 15000);
      eq(title(), 'Theirs', 'kept over one that can’t be read');
      fs.rmSync(bad);
      await waitFor(() => title() === 'This window', 'kept, once it can be read', 15000);
    });
    fs.writeFileSync(bad, '');
    await o.page(o.s, async (b) => {
      await b.waitFor(`/Your timeline couldn’t be opened/.test(document.body.innerText)`, 15000);
      await restoreHere(b, zipOf([['allmylife.json', JSON.stringify({ ...o.theirs, title: 'Bare', libraryId: undefined })]]));
      await waitFor(() => title() === 'Bare', 'a backup restored over one that can’t be read', 15000);
      await says(b, /Backup restored/);
    }, false);
    fs.rmSync(bad);
    // One that has a library too: the timeline that can't be read is kept by name until it is in.
    fs.writeFileSync(bad, '');
    fs.utimesSync(o.at('allmylife.json'), 1.4e9, 1.4e9);
    await o.begin();
    const whole = await o.send(undefined, '', { 'X-AllMyLife-Force': '1', 'X-AllMyLife-Restore': '1' });
    fs.rmSync(bad);
    eq([whole.status, title(), (await o.library())[0], fs.readdirSync(o.dir).filter((n) => /before-/.test(n))], [200, 'Backup', 'on', []], `a backup with its library, over one that can’t be read (${whole.body})`);
  },
  // A newer AllMyLife's library beside a timeline that names another: nothing takes its place, nor that of its files.
  async newerForeign(o) {
    await o.stop();
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(o.at('library.db'));
    db.exec("UPDATE meta SET value = '99' WHERE key = 'schema'; UPDATE meta SET value = 'libanother0001' WHERE key = 'libraryId'");
    db.close();
    const was = fs.readFileSync(o.at('library.db'));
    fs.writeFileSync(o.at('photos/th000001.jpg'), '');
    const cut = fs.readFileSync(path.join(__dirname, '..', 'demo', 'photos', 'bookfair.jpg'));
    fs.writeFileSync(o.at('photos/th000002.jpg'), cut.subarray(0, 9000));
    const zip = zipOf([['allmylife.json', JSON.stringify(o.theirs)], ['library.db', o.lib], ...['th000001.jpg', 'th000002.jpg'].map((n) => [`photos/${n}`, cut])]);
    for (const second of [false, true]) {
      const first = second && (await o.start());
      const s = await o.start({}, { second });
      eq((await o.library(s))[0], second ? 'busy' : 'foreign', 'its library');
      const r = await o.req('PUT', '/api/library/restore', o.lib, { 'Content-Type': 'application/octet-stream' }, s);
      expect(r.status === 423 && (second || /newer AllMyLife/.test(r.body)), `a backup’s library: ${r.status} ${r.body}`);
      fs.writeFileSync(path.join(o.files, 'b.zip'), zip);
      const { token } = await D.testOp(s.port, 'backup', { file: path.join(o.files, 'b.zip') });
      const end = JSON.parse((await o.req('POST', `/api/restore/${token}/media`, undefined, {}, s)).body.trim().split('\n').pop());
      eq([end.failed, end.mended, fs.statSync(o.at('photos/th000001.jpg')).size, fs.statSync(o.at('photos/th000002.jpg')).size], [2, [], 0, 9000], 'its files');
      expect(fs.readFileSync(o.at('library.db')).equals(was), 'the newer library was changed');
      if (first) await first.stop();
      await s.stop();
      o.servers.splice(0);
    }
  },
  // A change to a photo that is still under way when a backup without a library is restored: it isn't in the backup's timeline.
  async midChange(o) {
    const bare = zipOf([['allmylife.json', JSON.stringify({ ...o.theirs, title: 'Bare', libraryId: undefined })]]);
    await o.page(o.s, async (b) => {
      await b.ev('__allmylifeUndo.save()');
      const { title } = o.saved();
      await b.ev(`(() => { const real = window.fetch; window.fetch = (u, x) => /library\\/stage/.test(u) && !window.__held ? new Promise((r) => (window.__held = r)).then(() => real(u, x)) : real(u, x); })(), 1`);
      await b.ev(`void __allmylifeUndo.lib.change('Caption', [['set', 'pa000001', 'caption', 'Under way']], { timeline: (d) => { d.events[0].notes = 'Under way'; } }), 1`);
      await b.waitFor('!!window.__held', 10000);
      await restoreHere(b, bare);
      await sleep(600);
      eq(await b.ev('__allmylifeUndo.data().title'), title, 'the timeline while the change is under way');
      await b.ev('window.__held(), 1');
      await says(b, /Backup restored/);
      await b.ev('__allmylifeUndo.save()');
      const t = o.saved();
      eq([t.title, t.events.some((e) => e.notes === 'Under way')], ['Bare', false], 'after both');
      await b.ev('Promise.resolve(__allmylifeUndo.undo()).then(() => __allmylifeUndo.save())');
      await waitFor(() => o.saved().title === title, 'the Undo', 15000);
      eq([o.saved().events[0].notes, D.readDb(o.dir).items.pa000001.caption], ['Under way', 'Under way'], 'after the Undo');
    });
  },
  // Someone's picture that is still on its way when a backup with the same person is restored: it was for the timeline before.
  async lateProfile(o) {
    const who = { id: 'pers0001', name: 'Hannah Cole' };
    const bare = zipOf([['allmylife.json', JSON.stringify({ ...o.theirs, title: 'Bare', libraryId: undefined, people: [who] })]]);
    await o.page(o.s, async (b) => {
      await b.ev(`__allmylifeUndo.change((d) => { d.people = [${JSON.stringify(who)}]; }), 1`);
      await b.ev('__allmylifeUndo.save()');
      await b.ev(`(() => { const real = window.fetch; window.fetch = (u, x) => /^api\\/photos/.test(u) && !window.__held ? new Promise((r) => (window.__held = r)).then(() => real(u, x)) : real(u, x); })(), 1`);
      await b.ev(`document.querySelector('#peopleBtn').click(), 1`);
      await b.ev(`document.querySelector('#peopleWin [data-pp-open="pers0001"]').click(), 1`);
      await b.click('#pplPanel [data-pp-edit]');
      await b.ev(`(async () => { const c = document.createElement('canvas'); c.width = c.height = 40; c.getContext('2d').fillRect(0, 0, 40, 40); const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg')); const dt = new DataTransfer(); dt.items.add(new File([blob], 'hannah.jpg', { type: 'image/jpeg' })); const i = document.querySelector('.pp-form [data-pp-file]'); i.dataset.kind = 'photo'; i.files = dt.files; i.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
      await b.waitFor('!!window.__held', 10000);
      await b.click('#pplPanel [data-pp-close]');
      await restoreHere(b, bare);
      await says(b, /Backup restored/);
      await b.ev('window.__held(), 1');
      await says(b, /“hannah\.jpg” wasn’t added\. A backup was restored meanwhile/, 'the picture');
      eq(await b.ev('__allmylifeUndo.data().people'), [who], 'the person in the backup’s timeline');
    });
  },
  // One that can't be saved for now isn't carried into a backup without a library either.
  async changeStays(o) {
    const good = fs.readFileSync(path.join(__dirname, '..', 'demo', 'photos', 'bookfair.jpg'));
    fs.writeFileSync(o.at('photos/cutshort1.jpg'), good.subarray(0, 9000));
    const bare = zipOf([['allmylife.json', JSON.stringify({ ...o.theirs, title: 'Bare', libraryId: undefined })], ['photos/cutshort1.jpg', good]]);
    await o.page(o.s, async (b) => {
      await b.ev('__allmylifeUndo.save()');
      const { title } = o.saved();
      await b.ev(HURRY);
      await b.ev('__allmylifeUndo.hold(true)');
      eq(await b.ev(`Promise.resolve(__allmylifeUndo.lib.change('Caption', [['set', 'pa000001', 'caption', 'Just now']]))`), true, 'the change');
      await restoreHere(b, bare);
      await says(b, /your last change isn’t saved.* But 1 damaged file was replaced\./);
      eq(await b.ev('__allmylifeUndo.data().title'), title, 'the timeline after it');
      eq((await o.req('POST', '/api/library/unused', { files: ['none0001.jpg'] })).status, 200, 'deleting, after it');
      await b.ev('__allmylifeUndo.hold(false)');
      await waitFor(() => D.readDb(o.dir).items.pa000001.caption === 'Just now', 'the change, saved', 15000);
      await restoreHere(b, bare);
      await says(b, /Backup restored/);
      await b.ev('__allmylifeUndo.save()');
      eq(o.saved().title, 'Bare', 'the restore, once it is');
    });
  },
  // The backup's library can't be opened for a while after it went in: the window reads it by itself once it can be.
  async heldAfter(o) {
    await o.page(o.s, async (b) => {
      await b.ev('__allmylifeUndo.save()');
      o.fail('open');
      await restoreHere(b, o.zip);
      await says(b, /Backup restored/);
      await b.ev('__allmylifeUndo.save()');
      await sleep(1500);
      const state = () => b.ev('[__allmylifeUndo.lib.state().loaded, __allmylifeUndo.lib.state().items]');
      eq(await state(), [false, 0], 'while it can’t be opened');
      o.fail();
      await waitFor(async () => (await state())[1] === 6, 'the window to read it', 15000);
      await waitFor(() => (o.saved().keptPhotos || []).includes('th000001.jpg'), 'its photos in the timeline', 15000);
    });
  },
  // A download that is given up in the middle of a video closes its file once (closed again, the number can be another file's by then).
  async zipCancelled(o) {
    const log = path.join(o.files, 'closed.txt');
    const tick = path.join(o.files, 'closes.cjs');
    fs.writeFileSync(tick, `const fs = require('fs'); const log = (w) => fs.appendFileSync(${JSON.stringify(log)}, w + '\\n');
      const { open } = fs.promises; const { open: rawOpen, close: rawClose } = fs; const its = new Set(); // numbers last given to a handle
      fs.promises.open = async (...a) => { const fh = await open(...a); its.add(fh.fd); const { close } = fh; fh.close = () => (log('by its owner'), close.call(fh)); return fh; };
      fs.open = (...a) => { const done = a.pop(); rawOpen(...a, (err, fd) => (its.delete(fd), done(err, fd))); };
      fs.close = (fd, ...a) => { if (its.has(fd)) log('by somebody else'); return rawClose(fd, ...a); };`);
    // …and one given up before it begins is given up too, with its copy of the library.
    o.fail('wait-copying');
    const early = require('http').get({ host: '127.0.0.1', port: o.s.port, path: '/api/backup.zip?t=70', headers: { Host: `localhost:${o.s.port}` } });
    early.on('error', () => {});
    await o.reached('copying');
    early.destroy();
    await sleep(200);
    o.fail();
    const { life, memories, lack, ...ended } = JSON.parse((await o.req('GET', '/api/backup.zip?made=70&end=1')).body); // (the first three: whose it is, for the automatic backup)
    eq([ended, typeof life, memories > 0, lack], [{ missing: { photos: 0, videos: 0 }, noLibrary: false, whole: false, left: true }, 'string', true, []], 'how it ended');
    await waitFor(() => !fs.readdirSync(o.dir).some((n) => /snapshot/.test(n)), 'its copy of the library stayed', 10000);
    await o.stop();
    const video = fs.readdirSync(o.at('photos')).find((n) => /\.mp4$/.test(n));
    fs.writeFileSync(o.at(`photos/${video}`), Buffer.alloc(60 * 1024 * 1024, 7));
    await o.start({}, { tick });
    await new Promise((resolve, reject) => {
      const req = require('http').get({ host: '127.0.0.1', port: o.s.port, path: '/api/backup.zip', headers: { Host: `localhost:${o.s.port}` } }, (res) => {
        let n = 0;
        res.on('data', (d) => { if ((n += d.length) > 20 * 1024 * 1024) (req.destroy(), resolve()); });
        res.on('error', () => {});
      });
      req.on('error', reject);
    });
    await waitFor(() => /Backup stopped/.test(o.s.err()), 'the backup never stopped', 10000);
    await sleep(300);
    eq([...new Set(fs.readFileSync(log, 'utf8').trim().split('\n'))], ['by its owner'], 'who closed its files');
  },
  // What the page says of a backup file: what that very file lacks, and that its library isn't in it.
  async backupSaid(o) {
    const settings = async (b) => {
      await b.ev(`document.querySelector('#toast').hidden = true, document.querySelector('#menu [data-act="settings"]').click(), 1`);
      await b.waitFor(`!!document.querySelector('#modal [data-backup-row] [data-backup]:not(:disabled)')`, 10000);
      await b.ev(`document.querySelector('#modal [data-backup-more]').open = true, 1`);
    };
    const row = `document.querySelector('#modal [data-backup-row]').innerText.replace(/\\s+/g, ' ')`;
    // Links aren't followed but fetched; the look before the file still found everything.
    const early = `(() => { const real = window.fetch; window.fetch = async (u, x) => { const r = await real(u, x); if (!/check=1/.test(u) || window.__late) return r; return new Response(JSON.stringify({ ...(await r.json()), missing: { photos: 0, videos: 0 }, noLibrary: false }), { status: 200 }); }; HTMLAnchorElement.prototype.click = function () { window.__got = real(this.href).then((r) => r.blob()).then(() => window.__done && window.__done(this.href)); }; })(), 1`;
    fs.renameSync(o.at('photos/pa000001.jpg'), path.join(o.files, 'away.jpg'));
    await o.page(o.s, async (b) => {
      await b.ev(early);
      await settings(b);
      await b.ev(`document.querySelector('#modal [data-backup-row] [data-backup]').click(), 1`);
      await says(b, /Not in it: 1 photo missing/, 'a backup in the browser');
      await b.waitFor(`/1 photo is missing/.test(${row})`, 10000);
      // The desktop app hears it when the file is there.
      await b.cdp('Page.addScriptToEvaluateOnNewDocument', { source: DESKTOP('x.zip').replace('onState() {}', `show() {}, onState(f) { window.__done = (url) => f({ last: { at: Date.now(), folder: 'X:/' }, failed: null, done: { outcome: 'completed', folder: 'X:/', url } }); }`) });
      await b.reload();
      await b.waitFor('window.__allmylifeUndo && __allmylifeUndo.lib.state().loaded && !!window.__done', 20000);
      await b.ev(early);
      await settings(b);
      await b.ev(`document.querySelector('#modal [data-backup-row] [data-backup]').click(), 1`);
      await says(b, /^Backup saved in .*Not in it: 1 photo missing/, 'a backup in the desktop app');
      expect(/1 photo is missing/.test(await b.ev(row)), `Settings says “${await b.ev(row)}”`);
    });
    fs.renameSync(path.join(o.files, 'away.jpg'), o.at('photos/pa000001.jpg'));
    // The look before it is one thing, the file another, and it is known late: said again as it is, and the last one asked for
    // is what Settings goes by. (Each: what the look found, what the file holds, the message at first and in the end.)
    await o.page(o.s, async (b) => {
      const none = { photos: 0, videos: 0 };
      const gone = { photos: 2, videos: 0 };
      await b.ev(`(() => { const real = window.fetch; window.__made = {}; const say = (x) => new Response(JSON.stringify(x), { status: 200 });
        window.fetch = async (u, x) => /check=1/.test(u) ? say({ ok: true, photos: 1, videos: 0, bytes: 9, ...window.__look }) : /made=/.test(u) ? new Promise((r) => { const t = /made=(\\d+)/.exec(u)[1]; (window.__asked = window.__asked || []).includes(t) || window.__asked.push(t); window.__made[t] = (y) => r(say(y)); }) : real(u, x);
        HTMLAnchorElement.prototype.click = function () {}; })(), 1`);
      await settings(b);
      const go = async (look) => {
        await b.waitFor(`!!document.querySelector('#modal [data-backup-row] [data-backup]:not(:disabled)')`, 10000); // (pressed twice at once is once)
        const n = await b.ev(`(window.__look = ${JSON.stringify(look)}, document.querySelector('#toast').hidden = true, document.querySelector('#modal [data-backup-row] [data-backup]').click(), (window.__asked || []).length)`);
        await b.waitFor(`(window.__asked || []).length === ${n + 1}`, 10000);
        return b.ev(`window.__asked[${n}]`);
      };
      const last = () => b.ev(`Number(localStorage.getItem('allmylife.lastBackup'))`);
      const answer = (t, x) => b.ev(`(window.__made[${t}](${JSON.stringify(x)}), 1)`);
      const toast = () => b.ev(`document.querySelector('#toast').innerText`);
      let t = await go({ missing: none });
      await says(b, /Backing up/);
      expect(!/missing/.test(await toast()), `at first it says “${await toast()}”`);
      await answer(t, null); // (the server gives up after 10 s, and is asked again)
      await sleep(200);
      await answer(t, { missing: gone, noLibrary: true });
      await says(b, /Backing up .*2 photos missing.*Personal Media Library/);
      t = await go({ missing: none, noLibrary: true });
      await says(b, /Backing up .*Personal Media Library/);
      await answer(t, { missing: none, noLibrary: false });
      await b.waitFor(`!/Personal Media Library \\(/.test(document.querySelector('#toast').innerText)`, 10000);
      const [first, second] = [await go({ missing: none }), await go({ missing: none })];
      await answer(second, { missing: { photos: 1, videos: 0 } });
      await sleep(300);
      await answer(second, { missing: { photos: 1, videos: 0 }, whole: true }); // (asked how it ended)
      await b.waitFor(`/1 photo is missing/.test(${row})`, 10000);
      await answer(first, { missing: gone, noLibrary: true });
      await sleep(400);
      expect(/1 photo is missing/.test(await b.ev(row)), `after the older answer, Settings says “${await b.ev(row)}”`);
      // What the last one that was made doesn't hold stays there to read, though a new one would have it.
      expect(!/Not in that one/.test(await b.ev(row)), 'Settings speaks of a file that isn’t made yet');
      const before = await last();
      await sleep(20);
      await answer(first, { missing: gone, noLibrary: true, whole: true }); // (asked for first, there last)
      await b.waitFor(`/Timeline ?today at .*Not in that one: your Personal Media Library .*couldn’t be opened.*In the file: your timeline, people/.test(${row})`, 10000).catch(async () => { throw new Error(`after one without its library, Settings says “${await b.ev(row)}”`); });
      expect(before > Number(second) && (await last()) > before, `“Last backup” went from ${before} to ${await last()}`);
      if (process.env.AML_SHOTS) await b.ev(`document.querySelector('#modal [data-set-tab="safe"]').click(), 1`), await sleep(300), await b.shot(path.join(process.env.AML_SHOTS, 'backup-last-without.png'));
    });
    // In the browser "Last backup" is the last one all of which went out, and one that fails says so.
    await o.page(o.s, async (b) => {
      const at = () => b.ev(`localStorage.getItem('allmylife.lastBackup')`);
      const click = `document.querySelector('#toast').hidden = true, document.querySelector('#modal [data-backup-row] [data-backup]').click(), 1`;
      await b.ev(`localStorage.setItem('allmylife.lastBackup', '1000'), HTMLAnchorElement.prototype.click = function () { fetch(this.href).then((r) => r.blob()).catch(() => {}); }, 1`);
      await settings(b);
      o.fail('wait-zip-library.db');
      await b.ev(click);
      await o.reached('zip-library.db');
      await says(b, /Backing up/, 'a backup that is being made');
      const had = fs.readFileSync(o.at('photos/pa000001.jpg'));
      fs.writeFileSync(o.at('photos/pa000001.jpg'), `${had}, and more`);
      eq(await at(), '1000', 'the last backup while one is being made');
      o.fail();
      await says(b, /^The backup wasn’t made: the file pa000001\.jpg changed while it was being backed up\.$/, 'a backup that failed');
      eq([await at(), /The backup wasn’t made\..*Last good backup: /.test(await b.ev(row))], ['1000', true], `after it; Settings says “${await b.ev(row)}”`);
      if (process.env.AML_SHOTS) await b.ev(`document.querySelector('#modal [data-set-tab="safe"]').click(), 1`), await sleep(300), await b.shot(path.join(process.env.AML_SHOTS, 'backup-failed.png'));
      fs.writeFileSync(o.at('photos/pa000001.jpg'), had);
      await b.ev(click);
      await waitFor(async () => Number(await at()) > Date.now() - 60000, 'the last backup, once it is made', 15000);
      await b.waitFor(`/Timeline ?today at/.test(${row})`, 5000);
    });
    // Start over, and the library can't be opened any more once the backup is made: refused, and that is what it says.
    await o.page(o.s, async (b) => {
      await b.ev(`(() => { const real = window.fetch; window.fetch = async (u, x) => { if (/lacks=/.test(u)) return (window.__late = true), new Response('no', { status: 409 }); const r = await real(u, x); return /check=1/.test(u) && window.__late ? new Response(JSON.stringify({ ...(await r.json()), noLibrary: true }), { status: 200 }) : r; }; })(), 1`);
      await settings(b);
      await b.ev(`document.querySelector('#modal [data-erase]').click(), 1`);
      await b.waitFor(`!!document.querySelector('#modal [data-yes]')`, 10000);
      await b.ev(`document.querySelector('#modal [data-yes]').click(), 1`);
      await b.waitFor(`!document.querySelector('#modal [data-erase-msg]').hidden`, 10000);
      const said = await b.ev(`document.querySelector('#modal [data-erase-msg]').textContent`);
      expect(/^Your Personal Media Library can’t be opened.*Nothing was erased\.$/.test(said), `Start over says “${said}”`);
    });
    // A second AllMyLife that has another timeline's library open: the file is made without it, and Settings says so.
    await o.stop();
    const was = o.saved();
    o.put({ ...was, libraryId: 'libanother0001', libCommits: [] });
    await o.start();
    const other = await o.start({}, { second: true });
    await o.page(other, async (b) => {
      await b.waitFor(`__allmylifeUndo.lib.state().state === 'busy'`, 10000);
      await settings(b);
      const t = await b.ev(row);
      expect(/Not in the file: your Personal Media Library/.test(t), `with another library, Settings says “${t}”`);
    }, false);
    await other.stop();
    await o.stop();
    o.put(was);
    // Its library is gone: Settings promises no albums.
    fs.rmSync(o.at('library.db'));
    await o.start();
    await o.page(o.s, async (b) => {
      await b.waitFor(`__allmylifeUndo.lib.state().state === 'missing'`, 10000);
      await settings(b);
      const t = await b.ev(row);
      expect(/In the file: your timeline and people, and the photos kept with your memories\. Not in the file: your Personal Media Library/.test(t), `Settings says “${t}”`);
      if (process.env.AML_SHOTS) await b.ev(`document.querySelector('#modal [data-set-tab="safe"]').click(), 1`), await sleep(300), await b.shot(path.join(process.env.AML_SHOTS, 'backup-nolibrary.png'));
    }, false);
    // Nor does a second one, which hears only that another has the folder.
    const beside = await o.start({}, { second: true });
    await o.page(beside, async (b) => {
      await b.waitFor(`__allmylifeUndo.lib.state().state === 'busy'`, 10000);
      await settings(b);
      const t = await b.ev(row);
      expect(/Not in the file: your Personal Media Library/.test(t), `in a second one, Settings says “${t}”`);
    }, false);
  },
  // What a backup holds goes together, and is whole; what isn't in it is said.
  async backupWhole(o) {
    const zip = async (s = o.s, q = '') => (await o.req('GET', `/api/backup.zip${q}`, undefined, {}, s)).buf;
    const check = async (s = o.s) => JSON.parse((await o.req('GET', '/api/backup.zip?check=1', undefined, {}, s)).body);
    // Made by a second one, which can't settle a change the first has saved.
    o.fail('done');
    await o.stage('ch1', 'Changed');
    eq((await (await o.window()).save({ title: 'Changed', updatedAt: 'changed', libCommits: ['ch1'] })).status, 200, 'the save');
    const two = await o.start({}, { second: true });
    const there = path.join(o.files, 'zip');
    fs.mkdirSync(there);
    fs.writeFileSync(path.join(there, 'library.db'), D.zipFile(await zip(two), 'library.db'));
    const got = D.readDb(there);
    eq([got.commits.length, got.items.pa000001.caption, D.readDb(o.dir).commits.length], [0, 'Changed', 1], 'a saved change in the second one’s backup, and in the library itself');
    expect(!fs.readdirSync(o.dir).some((n) => /snapshot/.test(n)) && !(o.has('backups') && fs.readdirSync(o.at('backups')).some((n) => /\.db/.test(n))), 'something of the copy was left behind');
    o.fail();
    await two.stop();
    // An original with nothing left in it is missing.
    fs.writeFileSync(o.at('photos/pa000001.jpg'), '');
    eq((await check()).missing, { photos: 1, videos: 0 }, 'an empty original');
    eq([D.zipFile(await zip(), 'photos/pa000001.jpg'), (await o.req('GET', '/api/backup.zip?lacks=0')).status], [null, 409], 'in the file');
    fs.writeFileSync(o.at('photos/pa000001.jpg'), 'x');
    // Cut short after the files were counted: that backup is never finished.
    o.fail('wait-zip-library.db');
    let making = zip(o.s, '?t=71').then(() => 'finished', () => 'stopped');
    await o.reached('zip-library.db');
    fs.writeFileSync(o.at('photos/pa000001.jpg'), '');
    o.fail();
    eq(await making, 'stopped', 'a photo cut short meanwhile');
    const ended = JSON.parse((await o.req('GET', '/api/backup.zip?made=71&end=1')).body);
    eq([ended.whole, ended.left, ended.why], [false, undefined, 'the file pa000001.jpg changed while it was being backed up'], 'what is said of it');
    fs.writeFileSync(o.at('photos/pa000001.jpg'), 'x');
    // A video replaced between its checksum and its bytes: the one that was counted is in the file.
    const film = Buffer.alloc(9 * 1024 * 1024, 7);
    const video = fs.readdirSync(o.at('photos')).find((n) => /\.mp4$/.test(n));
    fs.writeFileSync(o.at(`photos/${video}`), film);
    o.fail(`wait-zip-${video}`);
    making = zip(o.s, '?t=77');
    await o.reached(`zip-${video}`);
    fs.renameSync(o.at(`photos/${video}`), path.join(o.files, 'old.mp4'));
    fs.writeFileSync(o.at(`photos/${video}`), Buffer.alloc(film.length, 8));
    o.fail();
    expect(D.zipFile(await making, `photos/${video}`).equals(film), 'the video in the backup isn’t the one its checksum is of');
    // Written over in the same place, with its size and its time: that backup is never finished. Nor with a photo that
    // took the place of the one that was counted.
    const inPlace = (n, bytes) => {
      const st = fs.statSync(o.at(`photos/${n}`), { bigint: true });
      const fd = fs.openSync(o.at(`photos/${n}`), 'r+');
      fs.writeSync(fd, bytes, 0, bytes.length, 0);
      fs.futimesSync(fd, Number(st.atimeMs) / 1000, Number(st.mtimeMs) / 1000);
      fs.closeSync(fd);
    };
    // (Its time is a whole number of milliseconds, so that it can be given back exactly.)
    fs.utimesSync(o.at(`photos/${video}`), 1.6e9, 1.6e9);
    o.fail(`wait-zip-${video}`);
    making = zip().then(() => 'finished', () => 'stopped');
    await o.reached(`zip-${video}`);
    inPlace(video, Buffer.alloc(film.length, 9));
    eq(fs.statSync(o.at(`photos/${video}`)).mtimeMs, 1.6e12, 'its time');
    o.fail();
    eq(await making, 'stopped', 'a video written over meanwhile');
    fs.utimesSync(o.at('photos/pa000001.jpg'), 1.6e9, 1.6e9);
    fs.writeFileSync(path.join(o.files, 'y.jpg'), 'y');
    fs.utimesSync(path.join(o.files, 'y.jpg'), 1.6e9, 1.6e9);
    o.fail('wait-zip-library.db');
    making = zip().then(() => 'finished', () => 'stopped');
    await o.reached('zip-library.db');
    fs.renameSync(path.join(o.files, 'y.jpg'), o.at('photos/pa000001.jpg'));
    o.fail();
    eq(await making, 'stopped', 'another photo by its name');
    // Only marked by another program (a sync or backup program does): it goes in all the same.
    fs.writeFileSync(o.at('photos/pa000001.jpg'), Buffer.alloc(200000, 1));
    for (const n of ['pa000001.jpg', video]) fs.utimesSync(o.at(`photos/${n}`), 1.6e9, 1.6e9);
    o.fail('wait-zip-library.db');
    making = zip();
    await o.reached('zip-library.db');
    for (const n of ['pa000001.jpg', video]) fs.utimesSync(o.at(`photos/${n}`), 1.6e9, 1.6e9);
    o.fail();
    eq(D.zipFile(await making, 'photos/pa000001.jpg').length, 200000, 'a photo that was marked');
    // Another program saves the timeline while the library is copied: never the one's timeline with the other's library.
    o.fail('wait-copying');
    making = o.req('GET', '/api/backup.zip?check=1');
    await o.reached('copying');
    o.put({ ...o.saved(), title: 'Theirs', updatedAt: 'theirs', libraryId: 'libanother0001' });
    o.fail();
    const two2 = await making;
    expect(two2.status === 503 && /Try again/.test(two2.body), `a backup of two moments: ${two2.status} ${two2.body}`);
    // What that very file lacks can be asked for.
    const { life, memories, lack, ...rest77 } = JSON.parse((await o.req('GET', '/api/backup.zip?made=77')).body);
    eq([rest77, typeof life, memories > 0, lack], [{ missing: { photos: 0, videos: 0 }, noLibrary: false, whole: true }, 'string', true, []], 'what isn’t in it, and how it ended');
    // Written over in the same place while it is read, with its size and its time: never half the one and half the other.
    const now = path.join(o.files, 'now.txt');
    const tick = path.join(o.files, 'torn.cjs');
    fs.writeFileSync(tick, `const fs = require('fs'); const { open } = fs.promises;
      const over = (f) => { if (!fs.existsSync(${JSON.stringify(now)})) return false; fs.rmSync(${JSON.stringify(now)}); const fd = fs.openSync(f, 'r+'); fs.writeSync(fd, Buffer.alloc(200000, 2), 0, 200000, 0); fs.futimesSync(fd, 1.6e9, 1.6e9); fs.closeSync(fd); return true; };
      fs.promises.open = async (f, ...a) => { const fh = await open(f, ...a); if (!/pa000001\\.jpg$/.test(String(f))) return fh; const { read, readFile } = fh;
        fh.read = async (b, ...x) => { const r = await read.call(fh, b, ...x); if (over(f)) b.fill(2, 100000); return r; };
        fh.readFile = async (...x) => { const b = await readFile.apply(fh, x); if (over(f)) b.fill(2, 100000); return b; }; return fh; };`);
    await o.stop();
    await o.start({}, { tick });
    fs.writeFileSync(now, '');
    const photo = D.zipFile(await zip(), 'photos/pa000001.jpg');
    expect(!fs.existsSync(now) && photo.equals(Buffer.alloc(200000, 2)), `a photo written over while it was read: ${photo[0]} and ${photo[199999]}`);
    // Another timeline's library, which a second one opens as it is: it isn't in the backup, and Start over doesn't take that one.
    await o.stop();
    o.put({ ...o.saved(), libraryId: 'libanother0001', libCommits: [] });
    await o.start();
    const other = await o.start({}, { second: true });
    for (const s of [o.s, other]) {
      eq([(await check(s)).noLibrary, D.zipFile(await zip(s), 'library.db'), (await o.req('GET', '/api/backup.zip?lacks=9', undefined, {}, s)).status], [true, null, 409], `another library, ${s === other ? 'the second one' : 'the first one'}`);
    }
  },
});

// Which check a step is in; all others: restoreroom.
const PARTS = {
  restorestops: ['savedOverReturn', 'savedOverStop', 'startHeld', 'startBlind', 'second', 'secondBefore', 'newer', 'damaged', 'stops', 'staleStart', 'gone', 'newerSpared'],
  restorewindow: ['secondPage', 'otherWindow', 'saysWhy', 'lateLanding', 'lateSecond', 'readFails', 'lateBare', 'sameTwice', 'lateUndo', 'otherLibrary', 'overToo', 'midChange', 'lateProfile', 'changeStays', 'heldAfter', 'backupSaid', 'desktop'],
  restorefaults: ['fileChanged', 'fullAtTheEnd', 'changeFirst', 'clashFirst', 'clashAsks', 'nothingToReturn', 'heldAtStart', 'oneAtATime', 'looksTheSame', 'driveFails', 'newerForeign', 'backupWhole', 'zipCancelled', 'damagedStop', 'otherReads', 'settledFirst', 'restoredFirst', 'noLibrary', 'overOnce', 'longCopy', 'oneTurn', 'tellsMissing', 'itsOwnSize'],
};
async function check(part) {
  const only = process.env.AML_RESTORE ? process.env.AML_RESTORE.split(',') : null;
  const parted = Object.values(PARTS).flat();
  expect(parted.every((n) => STEPS[n]) && new Set(parted).size === parted.length, 'a check names a step that isn’t there, or one twice');
  const names = Object.keys(STEPS).filter((n) => (only ? only.includes(n) : PARTS[part] ? PARTS[part].includes(n) : part === 'restoreroom' && !parted.includes(n)));
  expect(names.length && (!only || only.length === names.length), `no such step; there are: ${Object.keys(STEPS).join(', ')}`);
  const wrong = [];
  for (const n of names) {
    const o = await box(n, { none: n === 'firstOne' });
    if (n === 'undo') fs.copyFileSync(o.at('allmylife.json'), path.join(o.files, 'now.json'));
    try {
      await STEPS[n](o);
    } catch (err) {
      wrong.push(`${n}: ${err.message}`);
    } finally {
      await o.end().catch((err) => wrong.push(`${n}, at its end: ${err.message}`));
    }
  }
  expect(!wrong.length, wrong.join('\n      '));
}

// In the desktop app itself, as a person does it: Settings → Restore from a backup… (the file named here instead of an Open
// window), Replace, Undo and Redo, then the app closed and opened again. A picture of each in `shots`.
async function app({ appPath, shots } = {}) {
  const { desktop } = require('./import-drawer.cjs');
  const o = await box('app');
  let b = null;
  try {
    const jpg = fs.readFileSync(path.join(__dirname, '..', 'demo', 'photos', 'bookfair.jpg'));
    const names = ['th000001.jpg', 'th000001.thumb.jpg', 'th000002.jpg', 'th000002.thumb.jpg'];
    const settings = (t) => ({ ...t, settings: { ...t.settings, seenVersion: require('../package.json').version, tourDone: true } });
    const zip = path.join(o.files, 'AllMyLife backup 2026-12-20.zip');
    fs.writeFileSync(zip, zipOf([['allmylife.json', JSON.stringify(settings({ ...o.theirs, title: 'Backup' }))], ['library.db', o.lib], ...names.map((n) => [`photos/${n}`, jpg])]));
    await o.stop();
    o.put(settings(o.saved()));
    const env = { ALLMYLIFE_DATA_DIR: o.dir, ALLMYLIFE_TEST_RESTORE_FROM: zip };
    const shot = async (n) => shots && b.shot(path.join(shots, `restore-${n}.png`));
    // On the disk, and in the window. (Not the caption: the window gives a memory's photo the memory's own.)
    const three = ([title, n, , named]) => [title, n, named];
    const is = async (want, what) => {
      await b.ev('__allmylifeUndo.save().then(() => 1)');
      await waitFor(() => JSON.stringify(three(o.is())) === JSON.stringify(three(want)), `${what}: ${JSON.stringify(three(want))}`, 20000).catch((err) => { throw new Error(`${err.message}, but ${JSON.stringify(three(o.is()))}`); });
      await b.waitFor(`__allmylifeUndo.lib.state().loaded && __allmylifeUndo.lib.state().id === ${JSON.stringify(o.saved().libraryId)} && ${COUNT} === ${want[1]}`, 15000).catch(async () => { throw new Error(`${what}, in the window: ${JSON.stringify(await b.ev('__allmylifeUndo.lib.state()'))}, ${await b.ev(COUNT)} photos shown`); });
    };
    b = await desktop(appPath, env);
    await is(NOW, 'before anything');
    await b.ev(`document.querySelector('#menu [data-act="settings"]').click(), 1`);
    await b.waitFor(`!!document.querySelector('#modal [data-restore]')`, 10000);
    await b.ev(`document.querySelector('#modal [data-restore]').click(), 1`);
    await b.waitFor(`/Replace your timeline/.test(document.querySelector('#modalCard').innerText)`, 15000);
    await shot('ask');
    await b.ev(`document.querySelector('#modal [data-yes]').click(), 1`);
    await says(b, /^Backup restored with/);
    await shot('done');
    await is(BACKUP, 'the restore');
    eq(names.filter((n) => !o.has(`photos/${n}`) || !fs.readFileSync(o.at(`photos/${n}`)).equals(jpg)), [], 'photos that didn’t come back');
    await b.ev(`document.querySelector('#toast button').click(), 1`);
    await says(b, /^Undid/, 'Undo');
    await is(NOW, 'its Undo');
    await shot('undone');
    await b.ev(`document.querySelector('#toast button').click(), 1`);
    await says(b, /^Redid/, 'Redo');
    await is(BACKUP, 'its Redo');
    eq(b.errors, [], 'errors in the window');
    await b.quit();
    b = null;
    eq(three(o.is()), three(BACKUP), 'after closing');
    b = await desktop(appPath, env);
    await is(BACKUP, 'the next start');
    await b.ev('Promise.resolve(LLPhotos.open()).then(() => 1)');
    await sleep(1500);
    await shot('photos');
    eq(b.errors, [], 'errors at the next start');
    await b.quit();
    b = null;
  } finally {
    if (b) b.kill(), await sleep(1000);
    await o.end();
  }
}

module.exports = { check, app, box, hold, zipOf, dropHere, restoreHere, pickHere, says, DESKTOP, eq };
