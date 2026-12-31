/*
 * How documents are kept (docs/ARCHITECTURE.md, "Documents: how they are kept"). Made-up files and temp folders
 * only, and no browser.
 *   npm test -- --only docschema   a library from before documents: copied, then upgraded; stopped, no room, restored
 *   npm test -- --only docrules    photos and documents stay apart, whoever changes them; folders keep their kind
 *   npm test -- --only docimport   the library's part of importing documents: recorded, removed, put back, restored,
 *                                  emptied (not finding them in a folder: an import doesn't do that yet)
 *   npm test -- --only docadd      documents and scans added from a memory: what they are, whole, and what is refused
 *   npm test -- --only docshrink   a picture moved to Documents while photos are made smaller: never one of them
 *   npm test -- --only doctwin     two documents that are nearly the same are two
 *   npm test -- --only docedit     edited in another program: noticed, and Undo, a save and a file in use beside it
 *   npm test -- --only docmirror   the backup, a move, Check library and bringing back, with documents edited meanwhile
 *   npm test -- --only docdamage   damage is never an edit, and never goes over the backup's good file; which version is older;
 *                                  a document that was edited and never reached the backup; a document with an odd name
 *   npm test -- --only docempty    emptying Recently deleted, files used nowhere, Start over, and a stop while adding
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const D = require('./library-db.cjs');
const { expect, tmpDir, rm } = D;

const ROOT = path.join(__dirname, '..');
const eq = (a, b, what) => expect(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)} instead of ${JSON.stringify(b)}`);
const sql = (file, fn, readOnly = true) => {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(file, { readOnly });
  try {
    db.exec('PRAGMA busy_timeout = 3000');
    return fn(db);
  } finally {
    db.close();
  }
};
const get = async (port, p) => {
  const r = await D.request(port, 'GET', `/api/library${p}`);
  return { status: r.status, state: r.headers['x-allmylife-library'], json: JSON.parse(r.body) };
};
// A change made in a window: staged, then landed with a timeline save. → the staged answer
let nth = 0;
async function change(o, ops, { id = `c${++nth}`, expect: by, pending = [] } = {}) {
  const r = await D.request(o.s.port, 'POST', '/api/library/stage', { body: JSON.stringify({ id, pending, ops, ...(by ? { expect: by } : {}) }) });
  if (r.status !== 200) return { status: r.status, error: r.body };
  const a = JSON.parse(r.body);
  if (!a.ok) return a;
  const put = await land(o, [...pending, id]);
  return put.status === 200 ? { ...a, id } : { ...a, id, status: put.status, error: put.body };
}
async function land(o, ids) {
  const tl = D.savedFile(o.dir);
  return D.putTimeline(o.s.port, { ...tl, updatedAt: `with ${ids.join()} ${++nth}`, libCommits: [...(tl.libCommits || []), ...ids] }, String(tl.updatedAt ?? ''));
}
// Undo of a step (its answer), and Redo of that.
const undo = (o, a) => change(o, [...a.ops].reverse().map(([k, t, f, b, x]) => [k, t, f, x, b]), { expect: Object.fromEntries(Object.keys(a.from).map((t) => [t, a.id])) });

// ---------- a library from before documents ----------
// AllMyLife as it was before the library's schema was raised, from git: unpacked once into the temp folder.
function before() {
  const git = (...a) => execFileSync('git', a, { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  const raised = git('log', '-S', 'const SCHEMA = 2;', '--format=%H', '--', 'lib/library-worker.cjs').split('\n').filter(Boolean).pop();
  const want = git('rev-parse', raised ? `${raised}^` : 'HEAD');
  const dir = path.join(os.tmpdir(), `allmylife-schema1-${want.slice(0, 9)}`);
  if (fs.existsSync(path.join(dir, 'whole'))) return dir;
  const tar = path.join(os.tmpdir(), `allmylife-schema1-${process.pid}.tar`);
  execFileSync('git', ['archive', '--format=tar', '-o', tar, want, 'server.js', 'package.json', 'CHANGELOG.md', 'lib', 'public', 'electron'], { cwd: ROOT });
  fs.mkdirSync(dir, { recursive: true });
  const winTar = process.platform === 'win32' && path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'); // (see oldRelease)
  try {
    execFileSync(winTar && fs.existsSync(winTar) ? winTar : 'tar', ['-xf', tar, '-C', dir]);
  } finally {
    fs.rmSync(tar, { force: true });
  }
  expect(/const SCHEMA = 1;/.test(fs.readFileSync(path.join(dir, 'lib/library-worker.cjs'), 'utf8')), 'the older build is not one of schema 1');
  fs.writeFileSync(path.join(dir, 'whole'), '');
  return dir;
}
const NOW = /const SCHEMA = (\d+);/.exec(fs.readFileSync(path.join(ROOT, 'lib/library-worker.cjs'), 'utf8'))[1]; // this version's schema
async function schema() {
  const OLD = before();
  const dir = D.seedDir('docschema');
  const tmp = tmpDir('docschema-files');
  const lib = path.join(dir, 'library.db');
  const copies = () => fs.readdirSync(path.join(dir, 'backups')).filter((n) => n.startsWith('before-3.1.0')).sort();
  const THREE = ['before-3.1.0-allmylife.json', 'before-3.1.0-library.db', 'before-3.1.0-undo-history.json'];
  const about = (file) => sql(file, (d) => ({ schema: d.prepare("SELECT value v FROM meta WHERE key = 'schema'").get().v, cols: d.prepare('PRAGMA table_info(items)').all().some((c) => c.name === 'edited_at'), caption: d.prepare("SELECT caption c FROM items WHERE id = 'pa000001'").get().c }));
  const o = { dir };
  // Back to the folder as the older version left it.
  let kept = null;
  const again = () => {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    fs.cpSync(kept, dir, { recursive: true });
  };
  const start = async (env = {}, root) => (o.s = await D.startServer(dir, { env, ...(root ? { root } : {}) }));
  // A start that is killed on the way.
  const killed = async (at) => {
    const up = await start({ ALLMYLIFE_TEST_CRASH: at }).then(() => true, () => false);
    expect(!up, `a start was not stopped at ${at}`);
  };
  try {
    await start({}, OLD);
    expect((await change(o, [['set', 'pa000001', 'caption', 'From 3.0.0']])).ok, 'the older version refused a caption');
    const zip = (await D.request(o.s.port, 'GET', '/api/backup.zip')).buf;
    fs.writeFileSync(path.join(dir, 'undo-history.json'), '{"version":2,"past":[],"future":[]}');
    await D.testOp(o.s.port, 'setClock', { offset: 24 * 3600 * 1000 });
    expect((await change(o, [['set', 'pa000002', 'caption', 'The day after']])).ok, 'the older version refused a second caption'); // (with a daily copy)
    await o.s.stop();
    eq(about(lib), { schema: '1', cols: false, caption: 'From 3.0.0' }, 'the library of the older version');
    kept = path.join(tmp, 'kept');
    fs.cpSync(dir, kept, { recursive: true });
    const line = fs.readFileSync(path.join(dir, 'allmylife.json'));

    // Copied, and raised.
    await start();
    eq((await get(o.s.port, '')).state, 'on', 'the library after its upgrade');
    eq(copies(), THREE, 'the copies made before the upgrade');
    eq([about(lib), about(path.join(dir, 'backups', THREE[1]))], [{ schema: NOW, cols: true, caption: 'From 3.0.0' }, { schema: '1', cols: false, caption: 'From 3.0.0' }], 'the library, and its copy');
    expect(fs.readFileSync(path.join(dir, 'backups', THREE[0])).equals(line), 'the timeline’s copy is not the timeline');
    const { cols, items } = (await get(o.s.port, '')).json;
    expect(['name', 'pages', 'note', 'format', 'shelf', 'edited_at'].every((c) => cols.includes(c)) && items.length === 4, `the page gets ${cols}`);
    await o.s.stop();
    await start();
    await o.s.stop();
    eq(copies(), THREE, 'the copies after a second start');

    // Stopped after the copies, and in the middle of the upgrade: the next start finishes it, with the same copies.
    for (const at of ['upgrade-copied', 'upgrade-half']) {
      again();
      await killed(at);
      eq([copies(), about(lib)], [THREE, { schema: '1', cols: false, caption: 'From 3.0.0' }], `stopped at ${at}`);
      await start();
      await o.s.stop();
      eq([copies(), about(lib).schema], [THREE, NOW], `the start after ${at}`);
    }

    // Something written between the two that leaves the library's rev as it was: these copies aren't of it, so it gets its own.
    again();
    await killed('upgrade-copied');
    sql(lib, (d) => d.exec("INSERT INTO journal(import_id, rel, state) VALUES('late', 'x', 'planned')"), false);
    await start();
    await o.s.stop();
    const later = copies().find((n) => !THREE.includes(n) && /library\.db$/.test(n));
    expect(later, 'an earlier copy was taken for one of a library that has changed since');
    eq(sql(path.join(dir, 'backups', later), (d) => d.prepare("SELECT COUNT(*) n FROM journal WHERE import_id = 'late'").get().n), 1, 'what the new copy holds');

    // No room for the copies: looked at only, nothing changed; and upgraded once there is room.
    again();
    const bytes = fs.readFileSync(lib);
    await start({ ALLMYLIFE_TEST_NO_COPY: 'undo-history.json' });
    const full = await get(o.s.port, '');
    eq([full.state, full.json.readOnly, full.json.why, full.json.items.length, full.json.items[0][full.json.cols.indexOf('shelf')]], ['nocopy', true, 'full', 4, null], 'the library with no room for its copy');
    const no = await D.request(o.s.port, 'POST', '/api/library/stage', { body: JSON.stringify({ id: 'x1', ops: [['set', 'pa000001', 'caption', 'No']] }) });
    expect(no.status === 423 && /Free some room/.test(no.body), `a change answered ${no.status} ${no.body}`);
    const made = path.join(tmp, 'backup.zip');
    fs.writeFileSync(made, (await D.request(o.s.port, 'GET', '/api/backup.zip')).buf);
    // (Its last changes couldn't be settled before it goes, so Undo of a restore would lack them.) The browser's way, and the desktop's.
    const post = (p, body = {}) => D.request(o.s.port, 'POST', p, { body: JSON.stringify(body) });
    const { token } = JSON.parse((await post('/api/library/test', { op: 'backup', args: { file: made } })).body);
    eq(JSON.parse((await D.request(o.s.port, 'GET', `/api/restore/${token}/timeline`)).body).library, true, 'a backup made with no room for the copy: its library');
    for (const over of [await D.request(o.s.port, 'PUT', '/api/library/restore', { body: bytes }), await post(`/api/restore/${token}/library`)]) {
      expect(over.status === 423 && /can only be looked at/.test(over.body), `a backup’s library over one: ${over.status} ${over.body}`);
    }
    await o.s.stop();
    expect(fs.readFileSync(lib).equals(bytes) && !copies().length, 'a library that was not to be upgraded was changed, or half its copies stayed');
    // Copies of another day: these get names of their own.
    fs.writeFileSync(path.join(dir, 'backups', THREE[0]), '{"from":"another day"}');
    await start();
    await o.s.stop();
    eq([copies().length, fs.readFileSync(path.join(dir, 'backups', THREE[0]), 'utf8'), about(lib).schema], [4, '{"from":"another day"}', NOW], 'copies beside those of another day');

    // A save the older version was stopped in: undone, or settled, by this one.
    for (const at of ['prepared', 'swapped']) {
      again();
      await start({ ALLMYLIFE_TEST_CRASH: at }, OLD);
      const rec = { kind: 'photo', origin: 'memory', file: 'photos/pa000009.jpg', caption: 'New' };
      const a = await D.request(o.s.port, 'POST', '/api/library/stage', { body: JSON.stringify({ id: 'half1', ops: [['itemrec', 'pa000009', rec], ['set', 'pa000001', 'caption', 'Half saved']] }) });
      expect(a.status === 200, `the older version answered ${a.status} ${a.body}`);
      await land(o, ['half1']).catch(() => null);
      await o.s.dead;
      await start();
      const now = D.readDb(dir);
      const there = !!now.items.pa000009 && !now.items.pa000009.absent;
      eq([(await get(o.s.port, '')).state, there, now.items.pa000001.caption, now.commits.length], ['on', at === 'swapped', at === 'swapped' ? 'Half saved' : 'From 3.0.0', 0], `a save of the older version stopped at ${at}`);
      if (at === 'prepared') {
        // The page's save goes out again.
        eq((await land(o, ['half1'])).status, 200, 'the save sent again');
        eq(D.readDb(dir).items.pa000009.caption, 'New', 'the picture of it');
      }
      await o.s.stop();
    }

    // A backup of the older version, and its daily copy, put back in this one.
    again();
    await start();
    const daily = fs.readdirSync(path.join(dir, 'backups')).find((n) => /^library-.*\.db\.gz$/.test(n));
    expect(daily, 'the older version made no daily copy');
    for (const [what, p, body, type] of [['a backup', '/restore', D.zipFile(zip, 'library.db'), 'application/octet-stream'], ['a daily copy', '/restore-from', JSON.stringify({ copy: daily }), 'application/json']]) {
      expect((await change(o, [['set', 'pa000001', 'caption', 'Since']])).ok, 'a caption');
      const r = await D.request(o.s.port, p === '/restore' ? 'PUT' : 'POST', `/api/library${p}`, { body, headers: { 'Content-Type': type } });
      expect(r.status === 200, `${what} answered ${r.status} ${r.body}`);
      const { mark, libraryId } = JSON.parse(r.body);
      const tl = D.savedFile(dir);
      const put = await D.putTimeline(o.s.port, { ...tl, updatedAt: `restored ${mark}`, libraryId, libRestore: mark, libCommits: [] }, tl.updatedAt);
      eq([put.status, about(lib)], [200, { schema: NOW, cols: true, caption: 'From 3.0.0' }], `${what} put back`);
    }
    expect(!o.s.err(), `the server reported: ${o.s.err().slice(0, 300)}`);
  } finally {
    if (o.s) await o.s.stop();
    rm(dir);
    rm(tmp);
  }
}

// ---------- photos and documents stay apart ----------
async function rules() {
  const dir = D.seedDir('docrules');
  const o = { dir };
  const row = (t, id) => sql(path.join(dir, 'library.db'), (d) => d.prepare(`SELECT * FROM ${t} WHERE id = ?`).get(id));
  const inside = () => sql(path.join(dir, 'library.db'), (d) => d.prepare('SELECT album_id a, item_id i FROM album_items ORDER BY a, i').all().map((r) => `${r.a}:${r.i}`));
  const folder = (name, more = {}) => ({ name, kind: 'doc', parent: null, ...more });
  const ok = async (what, ops, opts) => {
    const a = await change(o, ops, opts);
    expect(a.ok && !a.status, `${what} was refused: ${JSON.stringify(a).slice(0, 300)}`);
    return a;
  };
  const no = async (what, ops, why) => {
    for (const list of [ops, [...ops].reverse()]) {
      const before = D.readDb(dir);
      const a = await change(o, list);
      expect(a.status === 409 && why.test(a.error), `${what} answered ${JSON.stringify(a).slice(0, 200)}`);
      eq(D.readDb(dir).meta.rev, before.meta.rev, `the library after ${what}`);
    }
  };
  try {
    o.s = await D.startServer(dir);
    const doc = { kind: 'document', origin: 'import:x', state: 'stored', format: 'pdf', pages: 3 };
    await D.testOp(o.s.port, 'write', { by: 'import:x', items: [{ ...doc, id: 'lease', name: 'Lease', file: 'pv/Papers/Lease.pdf' }, { ...doc, id: 'visa', name: 'Visa', file: 'pv/Papers/Visa.pdf' }, ...['scan', 'beach', 'other'].map((id) => ({ id, kind: 'photo', origin: 'import:x', state: 'stored', file: `pv/P/${id}.jpg`, on_timeline: 1 })), { id: 'film', kind: 'video', origin: 'import:x', state: 'stored', file: 'pv/P/film.mp4' }] });
    await ok('a photo of a post', [['itemrec', 'fbpic', { kind: 'photo', origin: 'memory', source: 'facebook', file: 'photos/fbpic.jpg' }]]);
    // Every platform the social import knows, so that a new one can't be forgotten here.
    const platforms = [...fs.readFileSync(path.join(__dirname, '..', 'public', 'import.js'), 'utf8').matchAll(/^    (\w+): \{ name: '[^']+', reader:/gm)].map((m) => m[1]);
    expect(platforms.length >= 4 && platforms.includes('tumblr'), `the platforms read: ${platforms}`);
    for (const k of platforms) await ok(`a photo of a post from ${k}`, [['itemrec', `post-${k}`, { kind: 'photo', origin: 'memory', source: k, file: `photos/post-${k}.jpg` }]]);
    await ok('folders and albums', [['albumrec', 'papers', folder('Papers')], ['albumrec', 'home', folder('Home', { parent: 'papers' })], ['album', 'lease', 'home', true], ['albumrec', 'trip', { name: 'Trip' }], ['album', 'scan', 'trip', true], ['album', 'beach', 'trip', true]]);
    eq([row('albums', 'papers').kind, row('albums', 'home').parent_id, row('albums', 'trip').kind, inside()], ['doc', 'papers', 'you', ['home:lease', 'trip:beach', 'trip:scan']], 'the folders');

    // Every wrong mix, whichever way round.
    const album = /album of photos/;
    const inFolder = /folder of documents/;
    await no('a document in an album', [['album', 'lease', 'trip', true], ['set', 'lease', 'note', 'x']], album);
    await no('a photo in a folder', [['album', 'beach', 'papers', true], ['set', 'beach', 'caption', 'x']], inFolder);
    await no('a photo moved to Documents and left in its album', [['set', 'scan', 'shelf', 'doc'], ['set', 'scan', 'on_timeline', 0]], album);
    await no('a photo moved to Documents and left on the timeline', [['set', 'scan', 'shelf', 'doc'], ['album', 'scan', 'trip', false]], /on the timeline/);
    await no('a video moved to Documents', [['set', 'film', 'shelf', 'doc']], /Only a photo/);
    await no('a document moved', [['set', 'lease', 'shelf', 'doc']], /Only a photo/);
    await no('a photo of a post moved', [['set', 'fbpic', 'shelf', 'doc']], /stays with its post/);
    for (const k of platforms) await no(`a photo of a post from ${k} moved`, [['set', `post-${k}`, 'shelf', 'doc']], /stays with its post/);
    await no('a document on the timeline', [['set', 'lease', 'on_timeline', 1]], /on the timeline/);
    await no('an album in a folder', [['albumrec', 'trip', { name: 'Trip', parent: 'papers' }]], /in one another/);
    await no('a folder in an album', [['albumrec', 'home', folder('Home', { parent: 'trip' })]], /in one another/);
    await no('a new folder in a new album', [['albumrec', 'n1', { name: 'N' }], ['albumrec', 'n2', folder('M', { parent: 'n1' })]], /in one another/);
    await no('a folder made an album', [['albumrec', 'papers', { name: 'Papers' }]], /can’t become/);
    await no('a photo made a document', [['itemrec', 'fbpic', { kind: 'document', origin: 'memory', file: 'pv/P/x.pdf' }]], /can’t become/);
    for (const [f, v] of [['shelf', 'other'], ['name', ' '], ['pages', 4], ['format', 'docx'], ['edited_at', 'x']]) expect((await change(o, [['set', 'lease', f, v]])).status, `${f} could be set to ${v}`);

    // Moved to Documents in one step, in any order; undone and redone.
    const move = await ok('a photo moved to Documents', [['album', 'scan', 'papers', true], ['set', 'scan', 'shelf', 'doc'], ['set', 'scan', 'on_timeline', 0], ['album', 'scan', 'trip', false], ['set', 'scan', 'name', 'Passport'], ['set', 'scan', 'note', 'Runs out in May']]);
    const is = () => [row('items', 'scan').shelf, row('items', 'scan').on_timeline, row('items', 'scan').name, inside().filter((x) => /scan/.test(x))];
    eq(is(), ['doc', 0, 'Passport', ['papers:scan']], 'the photo moved');
    await no('a moved photo put in an album', [['album', 'scan', 'trip', true]], album);
    await no('a photo moved back and left in a folder', [['set', 'scan', 'shelf', null]], inFolder);
    const undone = await undo(o, move);
    eq(is(), [null, 1, null, ['trip:scan']], 'the photo after Undo');
    await undo(o, undone);
    eq(is(), ['doc', 0, 'Passport', ['papers:scan']], 'the photo after Redo');

    // Two windows, each with a change that is fine by itself: only the first lands.
    const stage = async (id, ops) => expect(JSON.parse((await D.request(o.s.port, 'POST', '/api/library/stage', { body: JSON.stringify({ id, pending: [], ops }) })).body).ok, `${id} was refused`);
    await stage('w1', [['set', 'other', 'shelf', 'doc'], ['set', 'other', 'on_timeline', 0]]);
    await stage('w2', [['album', 'other', 'trip', true]]);
    eq([(await land(o, ['w1'])).status, (await land(o, ['w2'])).status], [200, 409], 'two windows that change one photo');
    eq([row('items', 'other').shelf, inside().filter((x) => /other/.test(x))], ['doc', []], 'the photo two windows changed');

    // A folder renamed, moved, deleted, and each undone and redone: always a folder.
    for (const [what, rec] of [['renamed', folder('House', { parent: 'papers' })], ['moved', folder('Home')], ['deleted', folder('Home', { parent: 'papers', deleted: '2026-12-24T10:00:00.000Z' })]]) {
      const was = row('albums', 'home');
      const a = await ok(`a folder ${what}`, [['albumrec', 'home', rec]]);
      const then = row('albums', 'home');
      const u = await undo(o, a);
      const back = row('albums', 'home');
      eq([back.kind, back.name, back.parent_id, back.deleted_at], ['doc', was.name, was.parent_id, null], `a folder ${what}, after Undo`);
      const re = await undo(o, u);
      const again = row('albums', 'home');
      eq([again.kind, again.name, again.parent_id, again.deleted_at], ['doc', then.name, then.parent_id, then.deleted_at], `a folder ${what}, after Redo`);
      await undo(o, re);
    }
    const made = await ok('a new folder with a document', [['albumrec', 'new', folder('New')], ['album', 'visa', 'new', true]]);
    await undo(o, await undo(o, made));
    eq([row('albums', 'new').kind, row('albums', 'new').absent, inside().includes('new:visa')], ['doc', 0, true], 'a new folder after Undo and Redo');

    // An album made, a photo put in it in another window, the album undone, that photo moved to Documents, and the album
    // redone: it comes back without it, and without the folder made in it meanwhile. Undone, all is as it was.
    const shore = (id) => ({ id, kind: 'photo', origin: 'import:x', state: 'stored', file: `pv/P/${id}.jpg` });
    await D.testOp(o.s.port, 'write', { by: 'import:x', items: [shore('shore'), shore('cliff')] });
    const sea = await ok('an album', [['albumrec', 'sea', { name: 'Sea' }], ['album', 'beach', 'sea', true]]);
    await ok('photos put in it', [['album', 'shore', 'sea', true], ['album', 'cliff', 'sea', true]]);
    const away = await undo(o, sea);
    eq([row('albums', 'sea').absent, inside().filter((x) => /^sea/.test(x))], [1, ['sea:cliff', 'sea:shore']], 'the album after Undo');
    await ok('a photo of it moved to Documents', [['set', 'shore', 'shelf', 'doc']]);
    await ok('a folder in it', [['albumrec', 'deep', folder('Deep', { parent: 'sea' })]]);
    const seaIs = () => [row('albums', 'sea').absent, inside().filter((x) => /^sea/.test(x)), row('albums', 'deep').parent_id];
    const redone = await undo(o, away);
    eq([redone.status, redone.refused, seaIs()], [undefined, undefined, [0, ['sea:beach', 'sea:cliff'], null]], 'the album after Redo');
    const off = await undo(o, redone);
    eq(seaIs(), [1, ['sea:cliff', 'sea:shore'], 'sea'], 'and after Undo again');
    // The other window's move lands between the Redo and its save.
    const by = { expect: Object.fromEntries(Object.keys(off.from).map((t) => [t, off.id])) };
    const ops = [...off.ops].reverse().map(([k, t, f, b, x]) => [k, t, f, x, b]);
    expect(JSON.parse((await D.request(o.s.port, 'POST', '/api/library/stage', { body: JSON.stringify({ id: 'late1', pending: [], ops, ...by }) })).body).ok, 'the second Redo was refused');
    await ok('another photo of it moved', [['set', 'cliff', 'shelf', 'doc']]);
    eq([(await land(o, ['late1'])).status, seaIs()], [200, [0, ['sea:beach'], null]], 'a Redo staged before that move');

    eq((await get(o.s.port, '')).json.items.length, 13 + platforms.length, 'the items');
    expect(!o.s.err(), `the server reported: ${o.s.err().slice(0, 300)}`);
    // Many at once: what is looked up for each is worked out once, not once for each.
    const N = 8000;
    const ids = Array.from({ length: N }, (_, i) => `many${i}`);
    await D.testOp(o.s.port, 'write', { by: 'import:x', items: ids.map((id) => ({ id, kind: 'photo', origin: 'import:x', state: 'stored', file: `pv/P/${id}.jpg`, on_timeline: 0 })) });
    const stageMany = async (id, ops) => JSON.parse((await D.request(o.s.port, 'POST', '/api/library/stage', { body: JSON.stringify({ id, pending: [], ops }) })).body);
    const took = async (id, f, v) => {
      const from = performance.now();
      const a = await stageMany(id, ids.flatMap((x) => [['set', x, f, v], ['album', x, 'home', false], ['album', x, 'papers', false]]));
      expect(a.ok, `${id}: ${JSON.stringify(a).slice(0, 200)}`);
      return performance.now() - from;
    };
    const plain = Math.max(await took('manyname', 'note', 'x'), 200);
    const moved = await took('manymove', 'shelf', 'doc');
    expect(moved < 4 * plain, `${N} photos moved to Documents took ${Math.round(moved)} ms; as large a change of their notes ${Math.round(plain)} ms`);
  } finally {
    if (o.s) await o.s.stop();
    rm(dir);
  }
}

// ---------- what an import records, and Remove this import ----------
// Asked of the library itself, with what an import would tell it: that an import finds the documents of a folder by itself
// is not covered here (it doesn't yet: the next step of docs/plans/documents.md).
async function imported() {
  const dir = tmpDir('docimport');
  const lib = require('../lib/library.cjs').createLibrary({ dataDir: dir });
  const file = path.join(dir, 'library.db');
  const q = (text, ...a) => sql(file, (d) => d.prepare(text).all(...a));
  const change = async (id, ops, by) => {
    const a = await lib.call('stage', { id, ops, ...(by ? { expect: by } : {}) });
    expect(a.ok, `${id} answered ${JSON.stringify(a)}`);
    await lib.call('prepare', { names: [id], stamp: id, disk: [] });
    await lib.call('done', { ids: [id] });
    return { ...a, id };
  };
  const undoing = (id, a) => change(id, [...a.ops].reverse().map(([k, t, f, b, x]) => [k, t, f, x, b]), Object.fromEntries(Object.keys(a.from).map((t) => [t, a.id])));
  const albums = () => q('SELECT id, kind FROM albums WHERE absent = 0 AND deleted_at IS NULL ORDER BY id').map((a) => `${a.id}:${a.kind}`);
  const members = () => q('SELECT album_id a, item_id i FROM album_items ORDER BY a, i').map((m) => `${m.a}:${m.i}`);
  const live = () => q("SELECT id FROM items WHERE deleted_at IS NULL AND absent = 0 AND state != 'gone' ORDER BY id").map((r) => r.id);
  const item = (id, kind, more = {}) => ({ id, kind, origin: 'import:i1', state: 'stored', file: `pv/T/${id}`, bytes: 10, on_timeline: 1, ...more });
  const T = { id: 'albT', parent: null, name: 'T', kind: 'import' };
  const P = { id: 'fldT', parent: null, name: 'T', kind: 'doc' };
  const H = { id: 'fldH', parent: 'fldT', name: 'House', kind: 'doc' };
  const begin = async (id, rels) => {
    await lib.call('importBegin', { id, source: [{ name: 'T', path: 'X:/T', dest: 'T' }], info: { options: {} } });
    await lib.call('importRows', { id, rows: rels.map(([rel, k]) => [rel, rel, 10, 1, JSON.stringify({ k })]) });
    await lib.call('importState', { id, state: 'running' });
  };
  try {
    expect((await lib.open({})).state === 'on', 'the library did not open');
    // Two pictures here already: a scan the person moved to Documents, and one that is still a photo.
    await lib.call('write', { by: 'import:old', items: [item('scan', 'photo', { origin: 'import:old', shelf: 'doc', on_timeline: 0 }), item('seen', 'photo', { origin: 'import:old' })] });
    await begin('i1', [['T/lease', 'document'], ['T/House/deed', 'document'], ['T/beach', 'photo'], ['T/S/scan', 'photo'], ['T/seen', 'photo']]);
    eq((await lib.call('importCounts', { id: 'i1' })).news, { done: 0, total: 5, videos: 0, videosTotal: 0, documents: 0, documentsTotal: 2, bytes: 0, bytesTotal: 50 }, 'what is to come');
    const S = { id: 'albS', parent: 'albT', name: 'S', kind: 'import' };
    const r = await lib.call('importStore', { id: 'i1', albums: [T, P, H, S], files: [
      { rel: 'T/lease', item: item('lease', 'document', { name: 'Lease', format: 'pdf', pages: 2 }), album: 'fldT' },
      { rel: 'T/House/deed', item: item('deed', 'document', { name: 'Deed', format: 'pdf' }), album: 'fldH' },
      { rel: 'T/beach', item: item('beach', 'photo'), album: 'albT' },
      { rel: 'T/S/scan', itemId: 'scan', why: 'already', album: 'albS' },
      { rel: 'T/seen', itemId: 'seen', why: 'already', album: 'albT' },
    ] });
    eq([r.unmade, albums(), members()], [['albS'], ['albT:import', 'fldH:doc', 'fldT:doc'], ['albT:beach', 'albT:seen', 'fldH:deed', 'fldT:lease']], 'albums and folders');
    eq(q("SELECT id, name, format, pages, on_timeline t FROM items WHERE kind = 'document' ORDER BY id"), [{ id: 'deed', name: 'Deed', format: 'pdf', pages: null, t: 0 }, { id: 'lease', name: 'Lease', format: 'pdf', pages: 2, t: 0 }], 'the documents');
    await lib.call('importFinish', { id: 'i1', state: 'done', info: {} });
    const c = await lib.call('importCounts', { id: 'i1' });
    eq([c.added, c.videos, c.documents], [3, 0, 2], 'what it brought');
    eq((await lib.call('importLooksTodo')).map((x) => x.id).sort(), ['beach', 'scan', 'seen'], 'what the window that looks at photos is given');
    eq((await lib.call('importDocLooksTodo')).map((x) => x.id), ['deed', 'lease'], 'the documents still to be read');
    eq(await lib.call('importLooksLeft'), 5, 'how many are left, of both');
    const kept = await lib.call('keepGet');
    eq([kept.files, kept.videos, kept.documents], [5, 0, 3], 'the files in Photos and Videos (the scan is a document there)');

    // Removed: folders and albums go; Undo brings all of it back.
    const all = [albums(), members(), live()];
    const gone = await lib.call('importRemove', { id: 'i1' });
    eq([gone.removed, gone.videos, gone.documents, albums(), live()], [3, 0, 2, ['albT:import'], ['scan', 'seen']], 'what Remove this import takes');
    const back = await lib.call('importPutBack', { id: 'i1', mark: gone.mark });
    eq([back.back, back.documents], [3, 2], 'what its Undo brings back');
    eq([albums(), members(), live()], all, 'the library after its Undo');

    // Removed again, and one document restored: its folders come back, as folders; Undo and Redo of that.
    await lib.call('importRemove', { id: 'i1' });
    const one = await change('r1', [['set', 'deed', 'deleted_at', null]]);
    eq([albums(), live()], [['albT:import', 'fldH:doc', 'fldT:doc'], ['deed', 'scan', 'seen']], 'a document restored');
    const un = await undoing('r2', one);
    eq([albums(), live()], [['albT:import'], ['scan', 'seen']], 'the Undo of a Restore');
    const re = await undoing('r3', un);
    eq([albums(), live()], [['albT:import', 'fldH:doc', 'fldT:doc'], ['deed', 'scan', 'seen']], 'its Redo');
    // An import that makes a folder again meanwhile doesn't spoil that Undo.
    await begin('i2', [['T/lease', 'document']]);
    await lib.call('importStore', { id: 'i2', albums: [P], files: [{ rel: 'T/lease', itemId: 'lease', back: true, onTimeline: true, album: 'fldT' }] });
    eq(q("SELECT on_timeline t FROM items WHERE id = 'lease'")[0].t, 0, 'a document brought in again is on the timeline');
    await undoing('r4', re);
    eq([albums(), live()], [['albT:import', 'fldT:doc'], ['lease', 'scan', 'seen']], 'the Undo of a Restore beside another import');

    // An import and the Undo of Remove this import bring albums back as well: without a photo that was moved meanwhile. A
    // document edited since stays when its import is removed.
    await lib.call('importSetFolder', { dir: 'X:/pv', id: 'pv1', vol: '' });
    const V = (id) => ({ id, parent: null, name: id, kind: 'import' });
    const bring = async (id, files, album) => {
      await begin(id, files.map(([x, kind]) => [`T/${x}`, kind]));
      await lib.call('importStore', { id, albums: [V(album), { ...P, id: `${album}d` }], files: files.map(([x, kind, back]) => ({ rel: `T/${x}`, album: kind === 'document' ? `${album}d` : album, ...(back ? { itemId: x, back: true } : { item: item(x, kind, { origin: `import:${id}`, stored_fp: 'old' }) }) })) });
      await lib.call('importFinish', { id, state: 'done', info: {} });
    };
    const inIt = (album) => [...new Set(members())].filter((m) => m.startsWith(`${album}:`));
    await bring('i5', [['v1', 'photo'], ['v2', 'photo'], ['v3', 'document'], ['v4', 'document']], 'albV');
    eq(await lib.call('docsSeen', { folder: 'pv1', rows: [{ file: 'pv/T/v3', was: 'old', fp: 'new', bytes: 11, mtime: 5, quick: 'q' }] }), { edited: 1 }, 'an edit');
    const five = await lib.call('importRemove', { id: 'i5' });
    eq([five.removed, five.keep.changed, live().filter((x) => /^v/.test(x))], [3, 1, ['v3']], 'Remove this import after an edit');
    const toDocs = (x) => [['set', x, 'on_timeline', 0], ['set', x, 'shelf', 'doc']];
    await change('v2doc', toDocs('v2'));
    await lib.call('importPutBack', { id: 'i5', mark: five.mark });
    eq(inIt('albV'), ['albV:v1'], 'the album its Undo brings back');
    await bring('i6', [['w1', 'photo'], ['w2', 'photo']], 'albW');
    await lib.call('importRemove', { id: 'i6' });
    await change('w2doc', toDocs('w2'));
    const restore = await lib.call('stage', { id: 'w1back', ops: [['set', 'w1', 'deleted_at', null]] });
    eq(restore.ops.map((x) => [x[0], x[1]]), [['set', 'i:w1'], ['albumrec', 'a:albW'], ['album', 'i:w2']], 'what a Restore changes');
    await bring('i7', [['w1', 'photo', true]], 'albW');
    eq(inIt('albW'), ['albW:w1'], 'the album an import brings back');
    await lib.call('prepare', { names: ['w1back'], stamp: 'w1back', disk: [] }).catch((err) => { throw new Error(`the Restore beside that import was refused: ${err.message}`); });
    await lib.call('done', { ids: ['w1back'] });
    eq([inIt('albW'), live().filter((x) => /^w/.test(x))], [['albW:w1'], ['w1']], 'after both');

    // Emptied from Recently deleted: nothing the person wrote about it stays.
    await change('e1', [['set', 'lease', 'note', 'Private'], ['set', 'lease', 'deleted_at', '2026-12-24T10:00:00.000Z']]);
    await lib.call('emptyBegin', { remove: [{ id: 'lease', files: [] }] });
    await lib.call('emptied', { ids: ['lease'] });
    eq(q("SELECT state, name, note, shelf FROM items WHERE id = 'lease'"), [{ state: 'gone', name: null, note: null, shelf: null }], 'a document that was emptied');
  } finally {
    await lib.close();
    rm(dir);
  }
}

// ---------- added from a memory's documents ----------
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const at = (root, rel) => path.join(root, ...rel.split('/'));
async function put(o, name, body, { side = 'doc', modified = 1600000000000 } = {}) {
  const r = await D.request(o.s.port, 'PUT', `/api/library/added?name=${encodeURIComponent(name)}&modified=${modified}${side ? `&side=${side}` : ''}`, { body, headers: { 'Content-Length': body.length } });
  let json = null;
  try {
    json = JSON.parse(r.body);
  } catch {}
  return { status: r.status, ...(json || { text: r.body }) };
}
// An item of a memory as its Undo step has it.
const recOf = (it) => Object.fromEntries(['kind', 'origin', 'file', 'thumb', 'poster', 'w', 'h', 'bytes', 'secs', 'taken', 'taken_from'].map((k) => [k, it[k] ?? null]));
async function added() {
  const I = require('./library-import.cjs');
  const Docs = require('../tools/make-documents.cjs');
  const { jpeg } = require('./optimize-library.cjs');
  const dir = D.seedDir('docadd');
  const box = tmpDir('docadd-files');
  const pv = path.join(box, 'Pictures', 'AllMyLife');
  const o = { dir };
  const ask = async () => JSON.parse((await D.request(o.s.port, 'GET', '/api/library/added?side=doc')).body);
  try {
    // Before the folder is chosen.
    o.s = await D.startServer(dir);
    // The PDF reader's own files: of a type the page takes as a module, and under its security policy like everything else.
    const page = (await D.request(o.s.port, 'GET', '/')).headers['content-security-policy'];
    for (const n of ['pdf.min.mjs', 'pdf.worker.min.mjs']) {
      const r = await D.request(o.s.port, 'GET', `/pdfjs/${n}`);
      eq([r.status, r.headers['content-type'], !!page && r.headers['content-security-policy'] === page], [200, 'text/javascript; charset=utf-8', true], n);
    }
    const docx = Docs.docx({ paras: ['Rent', 'Two years'], title: 'Contract', made: '2019-03-05T12:00:00Z', pages: 3 });
    const early = [await ask(), await put(o, 'Lease.docx', docx)];
    eq([early[0].to, early[0].why, early[1].status, early[1].why], ['none', 'no-folder', 409, 'no-folder'], 'before the folder is chosen');
    await I.client(o.s.port).folder(pv);
    eq(await ask(), { to: 'folder' }, 'once it is chosen');

    const a = await put(o, 'Lease 2019.docx', docx);
    const day = new Date('2019-03-05T12:00:00Z');
    eq([a.known, a.item.kind, a.item.name, a.item.format, a.item.pages, a.item.taken.slice(0, 13), a.item.taken_from, a.item.taken_sure, a.item.absent, a.item.on_timeline], [false, 'document', 'Lease 2019', 'docx', 3, `2019-03-05T${String(day.getHours()).padStart(2, '0')}`, 'document', 0, 1, 0], 'a Word file added');
    eq([a.item.file, fs.readFileSync(at(pv, a.item.file.slice(3))).equals(docx)], ['pv/Added to memories/2019/03/Lease 2019.docx', true], 'where it is');
    expect((await change(o, [['itemrec', a.item.id, recOf(a.item)], ['set', a.item.id, 'note', 'The flat in Beirut']])).ok, 'it couldn’t be made part of a memory');
    const now = D.readDb(dir).items[a.item.id];
    eq([now.absent, now.name, now.format, now.pages, now.note], [0, 'Lease 2019', 'docx', 3, 'The flat in Beirut'], 'the document once a memory has it');
    const twice = await put(o, 'again.docx', docx);
    eq([twice.known, twice.item.id, twice.elsewhere], [true, a.item.id, undefined], 'the same document again');

    const txt = await put(o, 'Recipe.txt', Buffer.from('Two eggs and an onion'));
    const pdf = await put(o, 'Bill.PDF', Docs.pdf({ pages: [{ text: 'A bill' }] }));
    eq([txt.item && txt.item.format, txt.item && txt.item.taken, pdf.item && pdf.item.format, pdf.item && pdf.item.file], ['txt', null, 'pdf', 'pv/Added to memories/No date/Bill.PDF'], 'a text and a PDF');

    // A scan: whole, however big, and kept with the documents. The same picture on the photos' side is made smaller.
    const scan = jpeg(41);
    const s = await put(o, 'Passport.jpg', scan);
    eq([s.item.kind, s.item.shelf, s.item.name, s.item.bytes, fs.readFileSync(at(pv, s.item.file.slice(3))).equals(scan)], ['photo', 'doc', 'Passport', scan.length, true], 'a scan');
    const photo = await put(o, 'beach.jpg', jpeg(42), { side: null });
    expect(photo.item.file.endsWith('.avif') && !photo.item.shelf, 'a photo added as ever is not made smaller, or is on the documents’ side');
    // One an Undo took away (nobody made it part of a memory yet): only used again on its own side.
    const photoAgain = await put(o, 'beach.jpg', jpeg(42));
    expect(photoAgain.item.id !== photo.item.id && photoAgain.item.file.endsWith('.jpg'), 'a scan was given the smaller file of a photo');
    // One the library has as a photo, made smaller: the scan comes in as well, whole.
    const lean = await put(o, 'form.jpg', jpeg(44), { side: null });
    await change(o, [['itemrec', lean.item.id, recOf(lean.item)]]);
    const whole = await put(o, 'form.jpg', jpeg(44));
    eq([whole.known, whole.item.shelf, fs.readFileSync(at(pv, whole.item.file.slice(3))).equals(jpeg(44))], [false, 'doc', true], 'a scan of which there is a smaller photo');
    // One the library has as a photo, exactly: that one, not moved.
    const card = require('../tools/make-photo-archive.cjs').png({ w: 40, h: 30 });
    const third = await put(o, 'card.png', card, { side: null });
    await change(o, [['itemrec', third.item.id, recOf(third.item)]]);
    const there = await put(o, 'card.png', card);
    eq([there.known, there.item.id, there.elsewhere, there.item.shelf], [true, third.item.id, 'photos', null], 'a picture that is among the photos');
    await change(o, [['itemrec', s.item.id, recOf(s.item)]]);
    const back = await put(o, 'Passport.jpg', scan, { side: null });
    eq([back.known, back.item.id, back.elsewhere], [true, s.item.id, 'documents'], 'a photo that is among the documents');

    const no = [];
    for (const [n, b] of [['setup.exe', Buffer.concat([Buffer.from('MZ'), crypto.randomBytes(500)])], ['letter.pdf.exe', Docs.pdf({ pages: [{ text: 'x' }] })], ['film.mp4', require('../tools/make-photo-archive.cjs').movie({})]]) {
      const r = await put(o, n, b);
      no.push([r.status, r.why]);
    }
    eq(no, [[415, 'not-a-document'], [415, 'not-a-document'], [415, 'video']], 'what isn’t a document');
    eq((await put(o, 'Lease.docx', docx, { side: null })).status, 415, 'a document among a memory’s photos');
    // Its folder is a link to another place now: what lies there isn't the library's.
    const year = at(pv, 'Added to memories/2019');
    fs.renameSync(year, path.join(box, '2019'));
    fs.symlinkSync(path.join(box, '2019'), year, 'junction');
    eq((await put(o, 'Lease 2019.docx', docx)).status, 409, 'a document found through a link');
    fs.rmdirSync(year);
    fs.renameSync(path.join(box, '2019'), year);
    expect(!fs.readdirSync(at(pv, '.allmylife/adding')).length, 'half-received files stayed');
    fs.renameSync(pv, `${pv} away`);
    eq([(await ask()).to, (await put(o, 'x.txt', Buffer.from('words'))).why], ['gone', 'folder-away'], 'its drive away');
    expect(!o.s.err(), `the server reported: ${o.s.err().slice(0, 300)}`);
  } finally {
    if (o.s) await o.s.stop();
    rm(dir);
    rm(box);
  }
}

// ---------- never made smaller ----------
async function shrink() {
  const T = require('./optimize-library.cjs');
  const { createLibrary } = require('../lib/library.cjs');
  const { createKeeper } = require('../lib/keep-engine.cjs');
  const { createOptimizer } = require('../lib/optimizer.cjs');
  const F = require('../lib/pvfolder.cjs');
  const O = require('../lib/keep-optimize.cjs');
  const file = (o) => path.join(o.dir, 'library.db');
  const raw = (o, fn) => sql(file(o), fn, false);
  const photos = (o) => sql(file(o), (d) => d.prepare("SELECT id, file, shelf, stored_fp, opt FROM items WHERE file LIKE 'pv/Trip/%' AND src_fp IS NOT NULL ORDER BY id").all()).map((i) => ({ ...i, name: Object.keys(o.files).find((f) => i.file.replace(/\.[^.]+$/, '') === `pv/Trip/${f.replace(/\.[^.]+$/, '')}`) })).filter((i) => i.name);
  // None of them is missing, or has a name nobody gave it.
  const all = (o, what) => {
    const ids = sql(file(o), (d) => d.prepare("SELECT id FROM items WHERE file LIKE 'pv/%' AND state = 'stored' AND absent = 0 ORDER BY id").all().map((r) => r.id));
    o.ids = o.ids || ids;
    eq([photos(o).map((i) => i.name).sort(), ids], [Object.keys(o.files).sort(), o.ids], `${what}: the photos`);
  };
  // Every one that was moved before its full-size file went is that very file, and nothing else of it is there.
  const asBefore = (o, what, gone = []) => {
    all(o, what);
    for (const i of photos(o)) {
      if (gone.includes(i.name)) continue;
      eq([i.file, i.stored_fp, i.opt, sha(fs.readFileSync(at(o.pv, i.file.slice(3))))], [`pv/Trip/${i.name}`, sha(o.files[i.name]), null, sha(o.files[i.name])], `${what}: ${i.name}`);
      expect(!fs.existsSync(at(o.pv, i.file.slice(3).replace(/\.[^.]+$/, '.avif'))), `${what}: a smaller file of ${i.name} stayed`);
    }
  };
  const moving = (id) => [['set', `i:${id}`, 'shelf', null, 'doc']];
  // Moved (staged: not saved yet; saved), all of them, at the very moment between two steps of one photo.
  const move = (o, how) => raw(o, (d) => {
    for (const { id } of photos(o)) {
      if (how === 'saved') d.prepare("UPDATE items SET shelf = 'doc' WHERE id = ?").run(id);
      else d.prepare("INSERT INTO staged(id, created, kind, ops, answer) VALUES(?, ?, 'new', ?, '{}')").run(`m${id}`, Date.now(), JSON.stringify(moving(id)));
    }
  });
  const live = async (steps) => {
    for (const [step, how] of steps) {
      const o = await T.ready(`docshrink-${step}-${how}`);
      all(o, 'before');
      let L = null;
      try {
        await o.s.stop();
        L = createLibrary({ dataDir: o.dir });
        await L.open(D.savedFile(o.dir));
        const id = JSON.parse(fs.readFileSync(at(o.pv, `${F.HOME}/folder.json`), 'utf8')).id;
        let gone = null; // photos whose full-size file had gone by then
        const crash = (s) => {
          if (s !== step || gone) return;
          gone = Object.keys(o.files).filter((f) => !fs.existsSync(at(o.pv, `Trip/${f}`)) && !(fs.readdirSync(at(o.pv, O.DESK)).some((n) => n.startsWith(sha(o.files[f])))));
          move(o, how);
        };
        await L.call('keepSet', { key: 'optimizing', value: { from: new Date().toISOString() } });
        // (asked: between the last look at the files and the going of the full-size one.)
        await createKeeper({ db: (op, args) => (op === 'optimizeGone' && crash('asked'), L.call(op, args || {})), optimizer: createOptimizer(), crash }).optimize({ pv: { dir: o.pv, id, mark: 'folder.json' } });
        eq(gone, step === 'dropped' ? [gone && gone[0]] : [], `${step}, ${how}: gone already`);
        asBefore(o, `moved at ${step}, ${how}`, gone);
        for (const f of gone) eq(photos(o).find((i) => i.name === f).opt, 'yes', 'one that was made smaller before it was moved');
      } finally {
        if (L) await L.close();
        await o.s.stop();
        rm(o.dir);
        rm(o.box);
      }
    }
  };
  // Killed there, moved, and started again: right at once, and still when the job goes on. Undone: made smaller like any.
  const killed = async (steps) => {
    for (const [step, how] of steps) {
      const o = await T.ready(`docshrink-kill-${step}-${how}`);
      all(o, 'before');
      try {
        await o.s.stop();
        await o.start({ ALLMYLIFE_TEST_CRASH: `keep-${step}` });
        await o.c.api('POST', '/keep/optimize', { anyway: true }).catch(() => {});
        await o.s.dead;
        move(o, how === 'undone' ? 'saved' : how);
        if (how === 'undone') raw(o, (d) => d.exec('UPDATE items SET shelf = NULL'));
        await o.start();
        await o.keep();
        await new Promise((r) => setTimeout(r, 1500)); // (what a start settles by itself)
        const what = `killed at ${step}, ${how}`;
        all(o, what);
        if (how !== 'undone') for (const i of photos(o)) eq([i.file, sha(fs.readFileSync(at(o.pv, i.file.slice(3))))], [`pv/Trip/${i.name}`, sha(o.files[i.name])], `${what}, after the start: ${i.name}`);
        await o.post('/continue');
        await o.until('done');
        if (how === 'undone') eq(photos(o).map((i) => i.opt), Array(5).fill('yes'), what);
        else asBefore(o, what);
      } finally {
        await o.finish();
      }
    }
  };
  // The full-size file is gone, and the library is from before: the smaller one is all there is of it, moved or not.
  const older = async () => {
    const o = await T.ready('docshrink-older');
    try {
      await o.s.stop();
      fs.copyFileSync(file(o), path.join(o.box, 'before.db'));
      await o.start();
      await o.optimize();
      // In the backup's full-size photos to delete: not those kept with the documents.
      const L1 = photos(o)[0];
      await o.s.stop();
      const lines = (await O.readLog(o.pv)).lines;
      const x = lines.find((l) => `pv/${l.to}` === L1.file);
      const L = createLibrary({ dataDir: o.dir });
      await L.open(D.savedFile(o.dir));
      eq(await L.call('optimizeOwns', x), true, 'a photo’s full-size file in the backup can go');
      raw(o, (d) => d.prepare("UPDATE items SET shelf = 'doc' WHERE id = ?").run(L1.id));
      eq(await L.call('optimizeOwns', x), false, 'a scan’s full-size file in the backup can go');
      // Asked in the very step in which such a file goes, here and in the backup.
      const aside = at(o.pv, `${O.DESK}/x.was`);
      fs.mkdirSync(path.dirname(aside), { recursive: true });
      const goes = [];
      for (const [shelf, trim] of [['doc', false], ['doc', true], [null, false], [null, true]]) {
        fs.writeFileSync(aside, 'x');
        const s = fs.lstatSync(aside, { bigint: true });
        raw(o, (d) => d.prepare('UPDATE items SET shelf = ? WHERE id = ?').run(shelf, L1.id));
        goes.push([await L.call('optimizeGone', { file: aside, was: [s.ino, s.size, s.mtimeNs, s.ctimeNs].join(), x, trim }), fs.existsSync(aside)]);
      }
      eq(goes, [[false, true], [false, true], [true, false], [true, false]], 'whether a full-size file goes');
      raw(o, (d) => d.prepare("UPDATE items SET shelf = 'doc' WHERE id = ?").run(L1.id));
      // Told of a smaller file for one that is there whole, the library refuses it; for one that isn't, it takes it.
      await L.call('optimizeRevert', { file: `pv/${x.to}`, was: `pv/${x.from}`, fp: x.fp });
      eq([(await L.call('optimizeApply', { rows: [{ ...x, ask: true }] })).photos, (await L.call('optimizeApply', { rows: [{ ...x, sure: true }] })).photos], [0, 1], 'a smaller file for a scan');
      await L.close();
      fs.copyFileSync(path.join(o.box, 'before.db'), file(o));
      raw(o, (d) => d.exec("UPDATE items SET shelf = 'doc' WHERE file LIKE 'pv/Trip/%' AND kind = 'photo'"));
      await o.start();
      await D.waitFor(async () => (await o.keep()) && photos(o).every((i) => i.opt === 'yes'), 'the library to follow the folder');
      for (const i of photos(o)) eq(sha(fs.readFileSync(at(o.pv, i.file.slice(3)))), i.stored_fp, `the only file of ${i.name}`);
      eq((await o.keep()).optimize.photos, 0, 'what can still be made smaller');
    } finally {
      await o.finish();
    }
  };
  await Promise.all([
    live([['tmp', 'staged'], ['logged', 'saved'], ['stored', 'staged'], ['dropped', 'saved']]),
    live([['copied', 'saved'], ['placed', 'staged'], ['stored', 'saved'], ['drop', 'staged'], ['aside', 'saved'], ['aside', 'staged'], ['asked', 'staged'], ['asked', 'saved']]),
    killed([['placed', 'staged'], ['stored', 'saved'], ['stored', 'undone']]),
    killed([['aside', 'staged'], ['placed', 'undone'], ['logged', 'saved']]).then(older),
  ]);
}

// ---------- is it here already? ----------
async function twins() {
  const I = require('./library-import.cjs');
  const dir = D.seedDir('doctwin');
  const box = tmpDir('doctwin-files');
  const pv = path.join(box, 'Pictures', 'AllMyLife');
  const o = { dir };
  try {
    o.s = await D.startServer(dir);
    await I.client(o.s.port).folder(pv);
    // Three megabytes of a contract; the second version has another word between the places a photo is compared at.
    const one = Buffer.from('The tenant pays the rent on the first day of each month. '.repeat(55000));
    const two = Buffer.from(one);
    two.write('landlord', 800000);
    const text = async (name, b) => put(o, name, b);
    const a = await text('Contract.txt', one);
    await change(o, [['itemrec', a.item.id, recOf(a.item)]]);
    const b = await text('Contract.txt', two);
    eq([a.known, b.known, b.item.id !== a.item.id, b.item.file], [false, false, true, 'pv/Added to memories/No date/Contract (2).txt'], 'two versions of one length');
    expect(fs.readFileSync(at(pv, b.item.file.slice(3))).equals(two), 'the second version isn’t whole');
    // Edited since it was stored, at the same length, and nobody has noticed yet: the original isn't here any more, the edited one is.
    const three = Buffer.from(one);
    three.write('guardian', 1500000);
    const where = at(pv, a.item.file.slice(3));
    const { mtime, atime } = fs.statSync(where);
    fs.writeFileSync(where, three);
    fs.utimesSync(where, atime, mtime);
    const c = await text('Contract.txt', one);
    eq([c.known, c.item.id !== a.item.id], [false, true], 'the original of an edited document');
    const d = await text('Contract edited.txt', three);
    eq([d.known, d.item.id], [true, a.item.id], 'the edited one itself');
    expect(!o.s.err(), `the server reported: ${o.s.err().slice(0, 300)}`);
  } finally {
    if (o.s) await o.s.stop();
    rm(dir);
    rm(box);
  }
}

// ---------- edited in another program ----------
// A document of a memory, in a library with its folder chosen: o.doc(name, bytes) adds one, o.edit(item, bytes, ms) saves
// it as Word would, o.look() has AllMyLife look, as its window does when it is looked at again.
async function withDocs(name) {
  const I = require('./library-import.cjs');
  const box = tmpDir(`${name}-files`);
  const o = { dir: D.seedDir(name), box, pv: path.join(box, 'Pictures', 'AllMyLife') };
  o.start = async (env = {}) => {
    o.s = await D.startServer(o.dir, { env });
    o.c = I.client(o.s.port);
  };
  o.doc = async (n, b, more = []) => {
    const a = await put(o, n, b);
    expect(a.status === 200, `${n} was refused: ${JSON.stringify(a)}`);
    a.step = await change(o, [['itemrec', a.item.id, recOf(a.item)], ...more.map(([k, v]) => ['set', a.item.id, k, v])]);
    expect(a.step.ok && !a.step.status, `${n} couldn’t be made part of a memory: ${JSON.stringify(a.step)}`);
    return a;
  };
  o.file = (it) => at(o.pv, it.file.slice(3));
  o.row = (id) => D.readDb(o.dir).items[id];
  o.edit = (it, b, ms) => {
    const was = fs.statSync(o.file(it));
    fs.writeFileSync(o.file(it), b);
    if (ms !== undefined) fs.utimesSync(o.file(it), was.atimeMs / 1000, (was.mtimeMs + ms) / 1000);
  };
  o.look = async () => (await o.c.ok('POST', '/keep/docs', {})).edited;
  o.until = (want, ms = 30000) => {
    let last;
    return D.waitFor(async () => {
      last = (await o.c.ok('GET', '/keep')).job;
      return [].concat(want).includes(last ? last.phase : null) && last;
    }, `the job to be ${want}`, ms).catch((err) => { throw new Error(`${err.message}; it is ${JSON.stringify(last)}`); });
  };
  o.finish = async () => {
    await o.s.stop();
    rm(o.dir);
    rm(box);
  };
  await o.start();
  await o.c.folder(o.pv);
  return o;
}
async function edited() {
  const Docs = require('../tools/make-documents.cjs');
  const o = await withDocs('docedit');
  try {
    const a = await o.doc('Lease.docx', Docs.docx({ paras: ['One'], pages: 2, made: '2019-03-05T12:00:00Z' }), [['note', 'Mine']]);
    const id = a.item.id;
    await D.testOp(o.s.port, 'importSeen', { rows: [{ id, thumb: `pv/.allmylife/thumbs/${id.slice(-2)}/${id}.jpg` }] });
    const was = o.row(id);
    eq([was.pages, !!was.thumb, was.edited_at], [2, true, null], 'before any edit');
    eq(await o.look(), 0, 'documents nobody edited');

    // The very same length, half a second later.
    const other = Buffer.from(fs.readFileSync(o.file(a.item)));
    other[other.length >> 1] ^= 1;
    o.edit(a.item, other, 500);
    eq(await o.look(), 1, 'an edit of the same length');
    let now = o.row(id);
    eq([now.stored_fp, now.src_fp, now.bytes, now.src_size, now.pages, now.thumb, now.last_by, now.note, now.taken], [sha(other), sha(other), other.length, other.length, null, null, was.last_by, 'Mine', was.taken], 'what the library knows after it');
    expect(now.edited_at && now.quick_key === `${other.length}:${sha(other.subarray(0, 65536))}` && now.rev > was.rev, 'the edit isn’t told, or its quick key is wrong');

    // Another file by its name with its size and time, while its viewer reads it part by part: no part of that one is given.
    const url = `/${a.item.file.split('/').map(encodeURIComponent).join('/')}`;
    const { headers } = await D.request(o.s.port, 'HEAD', url);
    const part = async () => (await D.request(o.s.port, 'GET', `${url}?is=${encodeURIComponent(headers['x-allmylife-tag'])}`, { headers: { Range: 'bytes=0-9' } })).status;
    const at1 = o.file(a.item);
    const st1 = fs.statSync(at1);
    eq(await part(), 206, 'a part of the document');
    fs.writeFileSync(`${at1}.new`, fs.readFileSync(at1));
    for (const f of [at1, `${at1}.new`]) fs.utimesSync(f, st1.atimeMs / 1000, st1.mtimeMs / 1000);
    const tag2 = (await D.request(o.s.port, 'HEAD', url)).headers['x-allmylife-tag'];
    headers['x-allmylife-tag'] = tag2;
    fs.renameSync(`${at1}.new`, at1);
    eq(await part(), 412, 'a part of another file by its name');

    // Undo and Redo of adding it, and of its note, after a longer edit: they still fit, and the edit stays.
    const longer = Buffer.concat([other, Buffer.from('more')]);
    o.edit(a.item, longer);
    eq(await o.look(), 1, 'a longer edit');
    const u = await undo(o, a.step);
    expect(u.ok && !u.status, `Undo of adding an edited document answered ${JSON.stringify(u)}`);
    eq(o.row(id).absent, 1, 'the document after Undo');
    const re = await undo(o, u);
    expect(re.ok && !re.status, `Redo answered ${JSON.stringify(re)}`);
    now = o.row(id);
    eq([now.absent, now.bytes, now.stored_fp, now.thumb, now.note], [0, longer.length, sha(longer), null, 'Mine'], 'the document after Redo');

    // Only its time is another one (a drive that rounds them): the same document.
    const early = Date.now() / 1000 - 3600;
    fs.utimesSync(o.file(a.item), early, early);
    const rev = D.readDb(o.dir).meta.rev;
    eq([await o.look(), D.readDb(o.dir).meta.rev, o.row(id).edited_at], [0, rev, now.edited_at], 'the same document with another time');
    expect(Math.abs(o.row(id).src_mtime - fs.statSync(o.file(a.item)).mtimeMs) < 1.1, 'its time isn’t known, so it is read again every time');

    // Saved twice in one moment, on a drive that counts in seconds: the same length and the same time, and still seen.
    await new Promise((r) => setTimeout(r, 3100)); // (AllMyLife looks every three seconds at most: the next look is at once)
    const quick = Date.now() / 1000;
    const saved = (c) => {
      longer[longer.length - 1] = c.charCodeAt(0);
      fs.writeFileSync(o.file(a.item), longer);
      fs.utimesSync(o.file(a.item), quick, quick);
    };
    saved('1');
    eq(await o.look(), 1, 'the first of two saves in one moment');
    saved('2');
    eq([await o.look(), o.row(id).stored_fp], [1, sha(longer)], 'the second of them');

    // In use by a program that lets nobody read it; gone for a moment; its folder away. Left as it was, and found later.
    const held = require('child_process').spawn('powershell', ['-NoProfile', '-Command', `$f=[IO.File]::Open('${o.file(a.item)}','Open','ReadWrite','None'); $f.Seek(0,'End') | Out-Null; $f.WriteByte(7); $f.Flush(); 'open'; [Console]::In.ReadLine() | Out-Null; $f.Close()`], { windowsHide: true });
    await new Promise((r) => held.stdout.once('data', r));
    eq(await o.look(), 0, 'a document that is in use');
    held.stdin.end('\n');
    await new Promise((r) => held.once('exit', r));
    fs.renameSync(o.file(a.item), `${o.file(a.item)}.x`);
    eq([await o.look(), o.row(id).stored_fp], [0, sha(longer)], 'a document that is gone for a moment');
    fs.renameSync(`${o.file(a.item)}.x`, o.file(a.item));
    fs.renameSync(o.pv, `${o.pv} away`);
    eq([await o.look(), o.row(id).stored_fp], [0, sha(longer)], 'documents whose drive is away');
    fs.renameSync(`${o.pv} away`, o.pv);
    await o.s.stop();
    // Noticed at a start by itself.
    await o.start();
    const held7 = fs.readFileSync(o.file(a.item));
    await D.waitFor(() => o.row(id).stored_fp === sha(held7), 'a start to notice the edit');

    // Never the old one from the browser's store.
    const r = await D.request(o.s.port, 'GET', `/${a.item.file.split('/').map(encodeURIComponent).join('/')}`);
    eq([r.status, r.headers['cache-control'], r.buf.equals(held7)], [200, 'no-cache', true], 'the document as the page gets it');
    expect(!o.s.err(), `the server reported: ${o.s.err().slice(0, 300)}`);
  } finally {
    await o.finish();
  }
  // Beside a save under way, and for a folder that is another one by now: asked of the library itself.
  const dir = tmpDir('docedit-lib');
  const lib = require('../lib/library.cjs').createLibrary({ dataDir: dir });
  try {
    await lib.open({});
    await lib.call('importSetFolder', { dir: 'X:/pv', id: 'pv1', vol: '' });
    await lib.call('write', { by: 'import:x', items: [{ id: 'd1', kind: 'document', state: 'stored', file: 'pv/a.docx', stored_fp: 'old', bytes: 1 }] });
    const rows = [{ file: 'pv/a.docx', was: 'old', fp: 'new', bytes: 2, mtime: 5, quick: 'q' }];
    eq(await lib.call('docsSeen', { folder: 'pv2', rows }), { edited: 0 }, 'an edit seen in a folder that is another one by now');
    await lib.call('stage', { id: 's1', ops: [['set', 'd1', 'note', 'x']] });
    await lib.call('prepare', { names: ['s1'], stamp: 's', disk: [] });
    let done = false;
    const seen = lib.call('docsSeen', { folder: 'pv1', rows }).then((r) => ((done = true), r));
    await lib.call('info');
    expect(!done, 'an edit was written in the middle of a save');
    await lib.call('done', { ids: ['s1'] });
    eq(await seen, { edited: 1 }, 'an edit seen during a save');
  } finally {
    await lib.close();
    rm(dir);
  }
}

// ---------- the backup, a move, Check library ----------
async function mirrored() {
  const I = require('./library-import.cjs');
  const o = await withDocs('docmirror');
  const full = path.join(o.box, 'full.txt');
  try {
    await o.s.stop();
    await o.start({ ALLMYLIFE_TEST_FULL: full });
    const text = (word) => Buffer.from(`The ${word} pays the rent. `.repeat(3000));
    const names = ['a', 'b', 'c'];
    const docs = [];
    for (const n of names) docs.push((await o.doc(`${n}.txt`, text(`${n}renter`))).item);
    const [a, b] = docs;
    const drive = path.join(o.box, 'Backup drive');
    fs.mkdirSync(drive);
    const rel = (it) => it.file.slice(3);
    const older = (it) => rel(it).replace('.txt', ' (older copy).txt');
    const post = (what, body = {}) => o.c.ok('POST', `/keep${what}`, body);
    const state = async () => (await o.c.ok('GET', '/keep')).mirror;
    const missing = async () => {
      await new Promise((r) => setTimeout(r, 50));
      await o.c.ok('GET', '/keep?compare=now');
      return (await D.waitFor(async () => { const m = await state(); return m.missing && !m.comparing && m; }, 'what the backup lacks')).missing.files;
    };
    await post('/mirror', { folder: await o.c.offer({ dir: drive }) });
    eq((await o.until('done')).result.failed, 0, 'the first backup');
    const to = (await state()).dir;
    eq([(await state()).since, await missing()], [0, 0], 'after the first backup');

    // Saved in Word: as long as before, half a second later. The backup knows, its drive there or not.
    const first = fs.readFileSync(o.file(a));
    const second = text('aowners');
    expect(second.length === first.length, 'the check’s own edit has another length');
    o.edit(a, second, 500);
    eq(await o.look(), 1, 'the edit');
    eq([(await state()).since, await missing()], [1, 1], 'the backup after an edit');
    fs.renameSync(drive, `${drive} away`);
    await new Promise((r) => setTimeout(r, 4100));
    eq([(await state()).there, (await state()).since], [false, 1], 'its drive away');
    fs.renameSync(`${drive} away`, drive);
    // Word has it open: its own little file beside it isn't anybody's.
    const owner = at(o.pv, rel(a).replace('a.txt', '~$a.docx'));
    fs.writeFileSync(owner, Buffer.alloc(165, 1));
    await post('/mirror/run');
    let r = (await o.until('done')).result;
    eq([r.failed, r.changed, r.copied, r.aside], [0, 0, 1, 1], 'the backup of an edited document');
    eq([fs.readFileSync(at(to, rel(a))).equals(second), fs.readFileSync(at(to, older(a))).equals(first), fs.existsSync(at(to, rel(a).replace('a.txt', '~$a.docx')))], [true, true, false], 'the edited one, the older one, and Word’s own');
    eq([(await state()).since, await missing()], [0, 0], 'after it');
    // A drive that keeps every other second only.
    for (const it of docs) fs.utimesSync(at(to, rel(it)), 1.6e9, fs.statSync(o.file(it)).mtimeMs / 1000 + 1.5);
    await post('/mirror/run');
    r = (await o.until('done')).result;
    eq([r.copied, r.aside, r.changed, await missing()], [0, 0, 0, 0], 'on a drive that rounds times');

    // Being saved as the backup begins, so it can't be read yet; done by the time the backup gets to it: not damaged.
    fs.writeFileSync(full, 'slow:400');
    o.edit(a, Buffer.concat([second, Buffer.alloc(3e6, 32)])); // (this one takes a while, and goes first)
    const holder = require('child_process').spawn('powershell', ['-NoProfile', '-Command', `$f=[IO.File]::Open('${o.file(b)}','Open','ReadWrite','None'); $f.SetLength(500); $f.Flush($true); 'open'; [Console]::In.ReadLine() | Out-Null; $f.Close()`], { windowsHide: true });
    await new Promise((ok) => holder.stdout.once('data', ok));
    await post('/mirror/run');
    await D.waitFor(async () => { const j = (await o.c.ok('GET', '/keep')).job; return j && j.phase === 'copying'; }, 'the copying to begin');
    holder.stdin.end('\n');
    await new Promise((ok) => holder.once('exit', ok));
    fs.rmSync(full);
    r = (await o.until('done')).result;
    eq([r.failed, r.changed, r.changedNames, r.edited], [0, 0, [], 1], 'a document saved while the backup ran');
    eq([o.row(b.id).bytes, (await state()).since], [500, 1], 'what is still to be backed up');
    await post('/mirror/run');
    await o.until('done');
    eq([fs.readFileSync(at(to, rel(b))).length, (await state()).since], [500, 0], 'the backup after that');

    // Check library: an edit nobody has noticed yet is no damage; other bytes with the same size and time are.
    o.edit(docs[2], text('cowners'), 700);
    await post('/check');
    r = (await o.until('done')).result;
    eq([r.changed, r.missing, r.unread, o.row(docs[2].id).stored_fp], [0, 0, 0, sha(text('cowners'))], 'Check library after an edit');
    o.edit(docs[2], text('cthiefs'), 0);
    const exact = fs.statSync(o.file(docs[2])).mtimeMs;
    if (Math.abs(exact - o.row(docs[2].id).src_mtime) > 2) throw new Error('the check couldn’t set a file’s time');
    await post('/check');
    r = (await o.until('done')).result;
    eq(r.changedNames.map((x) => x.file), [docs[2].file], 'Check library after damage');
    o.edit(docs[2], text('cowners'), 0);

    // Saved while the check is reading: no damage either, and noticed right after.
    fs.writeFileSync(full, 'slow:500');
    await post('/check');
    await D.waitFor(async () => { const j = (await o.c.ok('GET', '/keep')).job; return j && !['starting', 'done'].includes(j.phase) && j.done >= 1; }, 'the check to be under way');
    const at0 = docs.map((it) => sha(fs.readFileSync(o.file(it))));
    docs.forEach((it, i) => o.edit(it, Buffer.concat([fs.readFileSync(o.file(it)), Buffer.from(`later ${i}`)])));
    fs.rmSync(full);
    r = (await o.until('done')).result;
    eq([r.changed, r.unread, r.edited >= 1], [0, 0, true], 'documents saved while Check library was reading');
    await D.waitFor(() => docs.every((it, i) => o.row(it.id).stored_fp !== at0[i]), 'the edits to be noticed after the check');

    // Moved to another folder, and saved in Word while that goes on: only the new one is there.
    const next = path.join(o.box, 'New home');
    fs.mkdirSync(next);
    fs.writeFileSync(full, 'slow:150');
    await post('/move', { folder: await o.c.offer({ dir: next }) });
    await D.waitFor(async () => { const j = (await o.c.ok('GET', '/keep')).job; return j && j.phase === 'copying' && j.done >= 2; }, 'two files moved');
    await post('/stop');
    await o.until('paused');
    fs.rmSync(full);
    for (const it of docs) o.edit(it, Buffer.concat([fs.readFileSync(o.file(it)), Buffer.from('more')]));
    await post('/continue');
    const moved = await o.until(['done', 'paused']);
    eq([moved.phase, moved.why], ['done', undefined], 'the move');
    let home = moved.dir;
    eq(Object.keys(I.tree(home)).filter((n) => /older copy/.test(n)), [], 'copies set aside by the move');
    for (const it of docs) eq(sha(fs.readFileSync(at(home, rel(it)))), o.row(it.id).stored_fp, `${it.file} in its new home`);
    await post('/old', { id: (await o.c.ok('GET', '/keep')).old.id });
    // Saved during the very last look, by a program that puts a new file in the place of the old one: it goes round again.
    const third = path.join(o.box, 'Third home');
    fs.mkdirSync(third);
    fs.writeFileSync(full, 'slow:150');
    const here = (it) => at(home, rel(it));
    await post('/move', { folder: await o.c.offer({ dir: third }) });
    await D.waitFor(async () => { const j = (await o.c.ok('GET', '/keep')).job; return j && j.phase === 'copying' && j.done >= 3; }, 'three files moved again'); // (the two edited next are surely past being copied: else the round begins again, and the last look has nothing to do)
    for (const it of [a, b]) fs.appendFileSync(here(it), 'and more'); // (so that the last look takes a while)
    await D.waitFor(async () => (await o.c.ok('GET', '/keep')).job.phase === 'finishing', 'the last look');
    const saved = Buffer.concat([fs.readFileSync(here(docs[2])), Buffer.from('at the last moment')]);
    fs.writeFileSync(path.join(o.box, 'saved.tmp'), saved);
    fs.renameSync(path.join(o.box, 'saved.tmp'), here(docs[2]));
    fs.rmSync(full);
    const last = await o.until(['done', 'paused']);
    home = last.dir;
    eq([last.phase, fs.readFileSync(here(docs[2])).equals(saved), o.row(docs[2].id).stored_fp], ['done', true, sha(saved)], 'a document saved during the last look of a move');
    await post('/old', { id: (await o.c.ok('GET', '/keep')).old.id });

    // The drive with it is lost, and the backup has the documents as they were before: said as that, and taken as they are.
    // (One there is no version of it: only different.)
    fs.writeFileSync(at(to, rel(docs[2])), text('cstrange'));
    fs.renameSync(home, `${home} lost`);
    await new Promise((ok) => setTimeout(ok, 5200));
    const again = path.join(o.box, 'New computer');
    fs.mkdirSync(again);
    await post('/bring', { backup: await o.c.offer({ dir: drive }), folder: await o.c.offer({ dir: again }) });
    r = (await o.until(['done', 'paused'])).result;
    eq([r.lacking, r.damagedNames.map((x) => x.file), r.older, r.another], [0, [docs[2].file], 2, 0], 'what came back');
    const back = (await o.c.ok('GET', '/keep')).folder.dir;
    await D.waitFor(() => docs.every((it) => o.row(it.id).stored_fp === sha(fs.readFileSync(at(back, rel(it))))), 'the library to take the versions that are there');
    expect(!o.s.err(), `the server reported: ${o.s.err().slice(0, 300)}`);
  } finally {
    await o.finish();
  }
}

// ---------- damage, versions, and what the backup lacks ----------
async function damaged() {
  const Docs = require('../tools/make-documents.cjs');
  const { docWhole } = require('../lib/keep-engine.cjs');
  const o = await withDocs('docdamage');
  let p = null;
  const text = (word) => Buffer.from(`The ${word} pays the rent. `.repeat(3000));
  const old = Docs.cfb({ WordDocument: Buffer.alloc(60000, 7), '1Table': Buffer.alloc(20000, 8) });
  const rtf = Buffer.from('{\\rtf1\\ansi A letter that goes on for a while.\\par}\r\n');
  try {
    // Whole, or cut off: every kind that can tell.
    const probe = async (name, b, format) => {
      const file = path.join(o.box, name);
      fs.writeFileSync(file, b);
      return docWhole(file, format);
    };
    const makes = { 'a.pdf': ['pdf', Docs.pdf({ pages: [{ text: 'A bill' }] })], 'a.docx': ['docx', Docs.docx({ paras: ['One'] })], 'a.xlsx': ['xlsx', Docs.xlsx({ sheets: [{ name: 'S', rows: [['1']] }] })], 'a.doc': ['doc', old], 'a.rtf': ['rtf', rtf], 'a.txt': ['txt', text('owner')] };
    for (const [n, [format, b]] of Object.entries(makes)) {
      eq(await probe(n, b, format), format, `${n}, whole`);
      eq([await probe(n, Buffer.alloc(0), format), await probe(n, Buffer.alloc(b.length), format), await probe(n, b, format === 'pdf' ? 'docx' : 'pdf')], [false, false, false], `${n}: empty, all zeros, another kind`);
      if (format !== 'txt') eq(await probe(n, b.subarray(0, Math.floor(b.length * 0.9)), format), false, `${n}, cut off`);
      else eq(await probe(n, Buffer.concat([b, Buffer.alloc(4096)]), format), false, `${n} with an end of zeros`);
    }

    // The end of a PDF: healthy ones of every kind, and cut off at each byte of the last lines.
    const pdf = makes['a.pdf'][1];
    const word = pdf.lastIndexOf('startxref');
    const place = Number(/^startxref\s+(\d+)/.exec(pdf.toString('latin1', word))[1]);
    const added = Buffer.from(`9 0 obj\n<</Kept true>>\nendobj\nxref\n9 1\n${String(pdf.length).padStart(10, '0')} 00000 n \ntrailer\n<</Size 10/Prev ${place}>>\nstartxref\n${pdf.length + 36}\n%%EOF\n`);
    const twice = Buffer.concat([pdf, added]);
    const off = Buffer.from(pdf.toString('latin1').replace(/startxref\s+\d+/, `startxref\n${place + 7}`), 'latin1');
    for (const [what, b] of Object.entries({
      'bytes after its end': Buffer.concat([pdf, Buffer.alloc(900), Buffer.from('<!-- sent by a web page -->\r\n')]),
      'bytes before its start': Buffer.concat([Buffer.from('\r\n\r\nstray\r\n'), pdf]),
      'a place that is slightly off': off,
      'an edit added to it': twice,
      'no last word': pdf.subarray(0, pdf.lastIndexOf('%%EOF')),
    })) eq(await probe('a.pdf', b, 'pdf'), 'pdf', `a PDF with ${what}`);
    for (const n of [0, 5, 9, 10]) eq(await probe('a.pdf', pdf.subarray(0, word + n), 'pdf'), false, `a PDF cut off ${n} bytes into its last startxref`);
    for (const n of [12, 40, added.indexOf('startxref') + 9]) eq(await probe('a.pdf', twice.subarray(0, pdf.length + n), 'pdf'), false, `a PDF cut off ${n} bytes into an edit`);
    // Cut off anywhere from its last table on: only the whole number of the place counts, in all of these.
    const str = pdf.toString('latin1');
    const objs = str.slice(0, place);
    const stream = (n, prev, at0) => `${n} 0 obj\n<</Type/XRef/Size ${n + 1}/W[1 2 1]${prev ? `/Prev ${prev}` : ''}/Root 1 0 R/Length 24>>\nstream\n${'x'.repeat(24)}\nendstream\nendobj\nstartxref\n${at0}\n%%EOF\n`;
    const streamed = `${objs}${stream(20, 0, place)}`;
    const bare = `xref\n0 1\n0000000000 65535 f \ntrailer\n<</Size 10/Root 1 0 R/Prev ${place}>>\nstartxref\n${str.length}\n%%EOF\n`; // an edit with no new pieces
    const ends = { plain: ['', str], stray: ['', `\r\nstray\r\n${str}`], streamed: ['', streamed], 'edited twice': [str, `${str}${bare}`], 'edited twice, streamed': [streamed, `${streamed}${stream(21, place, streamed.length)}`] };
    for (const [what, [before, all]] of Object.entries(ends)) {
      const b = Buffer.from(all, 'latin1');
      const digits = all.lastIndexOf('startxref') + 10;
      const done = digits + /^\d+/.exec(all.slice(digits))[0].length;
      eq([await probe('a.pdf', b, 'pdf'), await probe('a.pdf', b.subarray(0, done), 'pdf'), await probe('a.pdf', b.subarray(0, done + 1), 'pdf')], ['pdf', 'pdf', 'pdf'], `a PDF (${what}): whole, and without its last word`);
      const from = before ? before.length + (what === 'edited twice' ? 2 : 6) : Math.max(0, digits - 200);
      for (let n = from; n < done; n++) eq(await probe('a.pdf', b.subarray(0, n), 'pdf'), false, `a PDF (${what}) cut off at ${n} of ${b.length}`);
    }
    expect(String(place).length > 2, 'the made-up PDF is too short for this');
    // Made for the web: its first lines say how long it is, and its first part has an end of its own, with place 0.
    const webOf = (long, prev) => `%PDF-1.4\n9 0 obj\n<</Linearized 1/L ${String(long).padStart(6)}/H[ 1 2]/O 1/E 9/N 1/T 9>>\nendobj\nxref\n0 1\n0000000000 65535 f \ntrailer\n<</Size 2/Root 1 0 R/Prev ${String(prev).padStart(6)}>>\nstartxref\n0\n%%EOF\n1 0 obj\n<</Type/Catalog>>\nendobj\n`;
    const [first, main] = [webOf(0, 0).indexOf('xref\n'), webOf(0, 0).length];
    const rest = `xref\n1 1\n0000000099 00000 n \ntrailer\n<</Size 2>>\nstartxref\n${first}\n%%EOF\n`;
    const web = Buffer.from(webOf(main + rest.length, main) + rest);
    eq([await probe('a.pdf', web, 'pdf'), await probe('a.pdf', web.subarray(0, -7), 'pdf'), await probe('a.pdf', web.subarray(0, -8), 'pdf'), await probe('a.pdf', web.subarray(0, web.indexOf('%%EOF')), 'pdf')], ['pdf', 'pdf', false, false], 'a PDF made for the web: whole, without its last word, cut off in the number, and only its first part');
    const part = web.indexOf('%%EOF') + 5;
    eq([await probe('a.pdf', web.subarray(0, part), 'pdf'), await probe('a.pdf', web.subarray(0, part + 1), 'pdf')], [false, false], 'only the first part of a PDF made for the web, with its own last word');
    // The same with its length named first, or with place 0 written as ten zeros (its own length goes with that).
    const swapped = Buffer.from(web.toString('latin1').replace(/<<\/Linearized 1(\/L +\d+)/, '<<$1/Linearized 1'), 'latin1');
    const zeros = Buffer.from((webOf(main + 9 + rest.length, main + 9) + rest).replace('startxref\n0\n', 'startxref\n0000000000\n'));
    for (const [what, b] of [['its length named first', swapped], ['a place of ten zeros', zeros]]) {
      const one = b.indexOf('%%EOF') + 5;
      expect(!b.equals(web), `the PDF with ${what} is the same as before`);
      eq([await probe('a.pdf', b, 'pdf'), await probe('a.pdf', b.subarray(0, -7), 'pdf'), await probe('a.pdf', b.subarray(0, one), 'pdf'), await probe('a.pdf', b.subarray(0, one + 1), 'pdf')], ['pdf', 'pdf', false, false], `a PDF made for the web with ${what}: whole, without its last word, and only its first part`);
    }
    // Edited since: a place that is cut off can still name the first table of all.
    const edit = Buffer.concat([web, Buffer.from(`${' '.repeat(first * 10 + 5 - web.length)}xref\n1 1\n0000000099 00000 n \ntrailer\n<</Size 2/Prev ${first}>>\nstartxref\n${first * 10 + 5}\n%%EOF\n`)]);
    eq([await probe('a.pdf', edit, 'pdf'), await probe('a.pdf', edit.subarray(0, -7), 'pdf'), await probe('a.pdf', edit.subarray(0, -8), 'pdf')], ['pdf', 'pdf', false], 'a PDF made for the web and edited: whole, without its last word, and with a place that is cut off');

    // An end without a startxref: not one, wherever it is. With many stray bytes after it, the startxref lies further back.
    eq([await probe('a.pdf', Buffer.from('%PDF-1.4\n%%EOF\n'), 'pdf'), await probe('a.pdf', Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(9000, 65), Buffer.from('\n%%EOF\n')]), 'pdf')], [false, false], 'a PDF with an end and no startxref');
    for (const n of [4070, 4080, 4085, 4090]) eq(await probe('a.pdf', Buffer.concat([pdf, Buffer.alloc(n - 7)]), 'pdf'), 'pdf', `a PDF with ${n - 7} bytes after its end`);

    // An older Office file whose words lie last: cut off in them, or only without the bytes that fill the last piece up.
    const listLast = Docs.cfb({ '1Table': Buffer.alloc(20000, 8), WordDocument: Buffer.alloc(60000, 7) });
    const list = listLast.readUInt32LE(48); // (its list of streams is made last: it changes places with the words)
    const first1 = list - Math.ceil(60000 / 512);
    const wordsLast = Buffer.concat([listLast.subarray(0, (first1 + 1) * 512), listLast.subarray(-512), listLast.subarray((first1 + 1) * 512, -512)]);
    wordsLast.writeUInt32LE(first1, 48);
    for (let n = first1; n <= list; n++) wordsLast.writeUInt32LE(n === first1 || n === list ? 0xfffffffe : n + 1, 512 + n * 4);
    wordsLast.writeUInt32LE(first1 + 1, (first1 + 1) * 512 + 2 * 128 + 116);
    const fill = 512 - (60000 % 512);
    eq([wordsLast.lastIndexOf(7), wordsLast.length], [wordsLast.length - fill - 1, listLast.length], 'where the words of the made-up file end');
    for (const n of [0, 1, 511]) eq(await probe('a.doc', listLast.subarray(0, listLast.length - n), 'doc'), n ? false : 'doc', `an older Office file with ${n} bytes of its list of streams cut off`);
    for (const n of [0, 1, 100, fill]) eq(await probe('a.doc', wordsLast.subarray(0, wordsLast.length - n), 'doc'), 'doc', `an older Office file without the last ${n} of its ${fill} bytes that say nothing`);
    for (const n of [fill + 1, fill + 50, 511, 512]) eq(await probe('a.doc', wordsLast.subarray(0, wordsLast.length - n), 'doc'), false, `an older Office file with ${n} bytes cut off, ${n - fill} of them its words`);

    // An older Office file whose list of tables goes round in a circle: damaged, and said at once.
    const round = Buffer.concat([old, Buffer.alloc(512, 0xff)]);
    const extra = round.length / 512 - 2;
    round.writeUInt32LE(extra, 68);
    round.writeUInt32LE(extra, round.length - 4);
    const began = Date.now();
    eq([await probe('a.doc', round, 'doc'), Date.now() - began < 2000], [false, true], 'an older Office file with a circle in it');

    // An RTF called .doc that Word saves as a real one is an edit, and is that kind from then on; a sheet in its place isn't.
    const mixed = (await o.doc('Mixed.doc', rtf)).item;
    eq(mixed.format, 'rtf', 'an RTF called .doc');
    o.edit(mixed, makes['a.xlsx'][1]);
    eq(await o.look(), 0, 'a sheet in the place of a letter');
    o.edit(mixed, Docs.cfb({ WordDocument: Buffer.alloc(50000, 5) }));
    eq([await o.look(), o.row(mixed.id).format], [1, 'doc'], 'saved by Word as a real .doc');

    // Three that are damaged after they were backed up, and one that was edited.
    const lease = (await o.doc('Lease.docx', makes['a.docx'][1])).item;
    const bill = (await o.doc('Bill.pdf', makes['a.pdf'][1])).item;
    const letter = (await o.doc('Letter.doc', old)).item;
    const notes = (await o.doc('Notes.txt', text('first'))).item;
    const lost = (await o.doc('Lost.txt', text('lost'))).item;
    // (A document's own name can look like the little file Word puts beside one that is open.)
    const odd = (await o.doc('~$Plan.docx', makes['a.docx'][1].length < 4096 ? Docs.docx({ paras: ['Plan'] }) : Buffer.alloc(0))).item;
    const drive = path.join(o.box, 'Backup drive');
    fs.mkdirSync(drive);
    const post = (what, body = {}) => o.c.ok('POST', `/keep${what}`, body);
    const state = async () => (await o.c.ok('GET', '/keep')).mirror;
    const rel = (it) => it.file.slice(3);
    await post('/mirror', { folder: await o.c.offer({ dir: drive }) });
    eq((await o.until('done')).result.failed, 0, 'the first backup');
    const to = (await state()).dir;
    const there = (it, name = rel(it)) => fs.existsSync(at(to, name)) && sha(fs.readFileSync(at(to, name)));
    eq([path.basename(odd.file), there(odd)], ['~$Plan.docx', odd.stored_fp || sha(fs.readFileSync(o.file(odd)))], 'a document whose name looks like Word’s own file');
    const good = new Map([lease, bill, letter].map((it) => [it, there(it)]));
    o.edit(lease, makes['a.docx'][1].subarray(0, 700));
    o.edit(bill, Buffer.from('<html>Your drive needs attention</html>'.repeat(20)));
    o.edit(letter, Buffer.alloc(0));
    o.edit(notes, text('second'));
    o.edit(lost, text('found'));
    eq(await o.look(), 2, 'the edits, beside three damaged files');
    for (const [it, fp] of good) eq([o.row(it.id).stored_fp, o.row(it.id).edited_at], [fp, null], `what the library says of the damaged ${it.file}`);
    await post('/check');
    let r = (await o.until('done')).result;
    eq([r.changedNames.map((x) => x.file).sort(), r.edited], [[...good.keys()].map((it) => it.file).sort(), 0], 'Check library');

    // The backup keeps its good ones. One that was edited and can't be reached any more isn't backed up, however often it runs.
    fs.rmSync(o.file(lost));
    for (const run of ['the backup', 'the backup once more']) {
      // (The second time with a window open: what it says at the end.)
      if (run === 'the backup') await post('/mirror/run');
      else {
        p = await require('./library-keep.cjs').pageOn(o);
        await p.settings();
        const last = (await o.c.ok('GET', '/keep')).job.n;
        await D.waitFor(() => p.b.ev(`!!document.querySelector('[data-k="mirrorRun"]:not(:disabled)')`), 'Back up now');
        await p.b.ev(`document.querySelector('[data-k="mirrorRun"]').click(), document.querySelector('[data-set-tab="you"]').click(), 1`); // (said in a message, as its card isn't showing)
        await D.waitFor(async () => (await o.c.ok('GET', '/keep')).job.n > last, 'that backup to begin');
      }
      r = (await o.until('done')).result;
      eq([r.failed, r.left, r.changedNames.map((x) => `pv/${x.rel}`).sort(), (await state()).since], [0, undefined, [...good.keys()].map((it) => it.file).sort(), 1], run);
      eq(r.edited, 1, `${run}: edited documents that aren’t in it`);
      if (p) await D.waitFor(async () => /is backed up, but 3 files here aren’t as they were stored and 1 edited document isn’t in it yet\./.test(await p.h.toast()), 'the message at the end').catch(async () => { throw new Error(`the backup’s end is said as “${await p.h.toast()}”`); });
      for (const [it, fp] of good) eq(there(it), fp, `${it.file} in it`);
      await new Promise((ok) => setTimeout(ok, 50));
      await o.c.ok('GET', '/keep?compare=now');
      const m = await D.waitFor(async () => { const x = await state(); return x.missing && !x.comparing && x; }, 'what the backup lacks');
      eq(m.missing.files, 4, `what ${run} lacks: the three damaged, and the one that is gone`);
    }
    // It is back: backed up, and nothing is missing.
    fs.writeFileSync(o.file(lost), text('found'));
    await post('/mirror/run');
    await o.until('done');
    eq([(await state()).since, there(lost)], [0, sha(text('found'))], 'the one that is back');

    // Put back to its first version: the backup's is the newer one, and isn't called older. A third version leaves the first one older.
    const names = () => fs.readdirSync(path.dirname(at(to, rel(notes)))).filter((n) => /^Notes/.test(n)).sort();
    eq(names(), ['Notes (older copy).txt', 'Notes.txt'], 'after the edit');
    o.edit(notes, text('first'), 1000);
    eq(await o.look(), 1, 'the first version again');
    await post('/mirror/run');
    r = (await o.until('done')).result;
    eq([r.aside, r.another, r.anotherNames.map((x) => x.rel), names()], [1, 1, [rel(notes)], ['Notes (another version).txt', 'Notes (older copy).txt', 'Notes.txt']], 'the backup after it was put back');
    eq([there(notes), there(notes, rel(notes).replace('.txt', ' (another version).txt'))], [sha(text('first')), sha(text('second'))], 'both versions');
    o.edit(notes, text('third'), 1000);
    eq(await o.look(), 1, 'a third version');
    // Damaged before the backup had it: the one there stays, and the third version is still said to be missing.
    o.edit(notes, text('third').subarray(0, 20));
    fs.appendFileSync(o.file(notes), Buffer.alloc(5000));
    await post('/mirror/run');
    r = (await o.until('done')).result;
    eq([r.changedNames.map((x) => x.rel).includes(rel(notes)), there(notes), names().length, (await state()).since], [true, sha(text('first')), 3, 1], 'an edited document that was damaged before it was backed up');
    fs.writeFileSync(o.file(notes), text('third'));
    // One in the backup that nobody knows: not older, only another.
    fs.writeFileSync(at(to, rel(notes)), text('strange'));
    await post('/mirror/run');
    r = (await o.until('done')).result;
    eq([r.aside, r.another, names().length, there(notes, rel(notes).replace('.txt', ' (another version 2).txt'))], [1, 1, 4, sha(text('strange'))], 'a version nobody knows');
    // Neither of the two is a version anybody has seen: nothing is replaced, and nobody says that the backup's is the good one.
    fs.writeFileSync(at(to, rel(notes)), text('another strange'));
    const cut = Buffer.concat([text('third'), Buffer.alloc(5000)]);
    fs.writeFileSync(o.file(notes), cut);
    await post('/mirror/run');
    r = (await o.until('done')).result;
    eq([r.unsureNames, r.changedNames.map((x) => x.rel).includes(rel(notes)), (await state()).unsure], [[{ rel: rel(notes) }], false, 1], 'two versions nobody knows');
    eq([there(notes), sha(fs.readFileSync(o.file(notes)))], [sha(text('another strange')), sha(cut)], 'both of them');
    // The same with one nobody edited: once its size and date are alike too, it is still looked into, and still said to be missing.
    const [mineNow, theirs] = ['here', 'gone'].map((w) => Buffer.from(`<html>Your drive is ${w}</html>`.repeat(20)));
    fs.writeFileSync(o.file(bill), mineNow);
    fs.writeFileSync(at(to, rel(bill)), theirs);
    fs.utimesSync(at(to, rel(bill)), 1.5e9, 1.5e9);
    for (const time of ['another date', 'the same date', 'the same date, once more']) {
      await post('/mirror/run');
      r = (await o.until('done')).result;
      eq([r.unsureNames.map((x) => x.rel).sort(), (await state()).unsure], [[rel(bill), rel(notes)].sort(), 2], `one nobody edited, with ${time}`);
      const st = fs.statSync(o.file(bill));
      fs.utimesSync(at(to, rel(bill)), st.atime, st.mtime);
      await new Promise((ok) => setTimeout(ok, 50));
      await o.c.ok('GET', '/keep?compare=now');
      const m = await D.waitFor(async () => { const x = await state(); return x.missing && !x.comparing && x; }, 'what the backup lacks');
      eq(m.missing.files, 4, `what the backup lacks, with ${time}: it, the other one, and the two damaged ones`);
    }
    fs.copyFileSync(o.file(bill), at(to, rel(bill)));
    await post('/mirror/run');
    r = (await o.until('done')).result;
    eq(r.unsureNames, [{ rel: rel(notes) }], 'once the two are the same');
    await p.b.key('Escape');
    await p.settings();
    await p.says(/1 document is different here and in the backup, and AllMyLife can’t tell which version is good\. Nothing was replaced: open both and compare\./, 'what the card says of two versions nobody knows');
    // One in doubt whose own file goes: still not backed up, however often it runs, until the backup has the good one.
    const lacks = async (n, what) => {
      await new Promise((ok) => setTimeout(ok, 50));
      await o.c.ok('GET', '/keep?compare=now');
      eq((await D.waitFor(async () => { const x = await state(); return x.missing && !x.comparing && x; }, 'what the backup lacks')).missing.files, n, `what the backup lacks: ${what}`);
    };
    const again = async () => (await post('/mirror/run'), (await o.until(['done', 'stopped'])).result);
    const strange = (ms) => {
      fs.writeFileSync(o.file(bill), mineNow);
      fs.writeFileSync(at(to, rel(bill)), theirs);
      const st = fs.statSync(o.file(bill));
      fs.utimesSync(at(to, rel(bill)), st.atimeMs / 1000, (st.mtimeMs + ms) / 1000);
    };
    strange(60000);
    eq((await again()).unsureNames.length, 2, 'one in doubt once more');
    fs.rmSync(o.file(bill));
    await lacks(4, 'the one in doubt that is gone');
    eq((await again()).apart, 1, 'the one in doubt that is gone');
    const last = (await o.c.ok('GET', '/keep')).job.n;
    await D.waitFor(() => p.b.ev(`!!document.querySelector('[data-k="mirrorRun"]:not(:disabled)')`), 'Back up now');
    await p.b.ev(`document.querySelector('[data-k="mirrorRun"]').click(), document.querySelector('[data-set-tab="you"]').click(), 1`);
    await D.waitFor(async () => (await o.c.ok('GET', '/keep')).job.n > last, 'that backup to begin');
    eq((await o.until('done')).result.apart, 1, 'the one in doubt that is gone, the second time');
    await D.waitFor(async () => /1 file is missing here, with a different copy in the backup/.test(await p.h.toast()), 'the message of one that is gone').catch(async () => { throw new Error(`the backup’s end is said as “${await p.h.toast()}”`); });
    await lacks(4, 'the one that is gone, after more runs');
    fs.writeFileSync(at(to, rel(bill)), makes['a.pdf'][1]);
    eq((await again()).apart, 0, 'once the backup has the good one');
    await lacks(3, 'not the one it has');

    // An earlier version only counted those in doubt: as many are missing, and the next run finds out which.
    const full = path.join(o.box, 'full');
    const earlier = async (its) => {
      await o.s.stop();
      sql(path.join(o.dir, 'library.db'), (d) => {
        const { doubt, named, ...m } = JSON.parse(d.prepare("SELECT value FROM meta WHERE key = 'mirror'").get().value);
        expect(named, 'the backup doesn’t say that it names all of them');
        d.prepare("UPDATE meta SET value = ? WHERE key = 'mirror'").run(JSON.stringify({ ...m, ...its }));
      }, false);
      await o.start({ ALLMYLIFE_TEST_FULL: full });
    };
    strange(0);
    await earlier({ unsure: 9 });
    await lacks(9, 'as many as an earlier version counted');
    eq((await again()).unsureNames.map((x) => x.rel).sort(), [rel(bill), rel(notes)].sort(), 'which they are');
    await lacks(4, 'once they are known');
    // …also where it named as many others (photos), and where it didn't count any.
    for (const its of [{ unsure: 2, doubt: ['pv/Trip/one.jpg', 'pv/Trip/two.jpg'] }, { unsure: 0 }]) {
      await earlier(its);
      eq((await again()).unsureNames.map((x) => x.rel).sort(), [rel(bill), rel(notes)].sort(), `which they are, after ${JSON.stringify(its)}`);
      await lacks(4, 'once they are known again');
    }

    // Stopped after it found one: remembered all the same.
    fs.copyFileSync(o.file(bill), at(to, rel(bill)));
    await again();
    await lacks(3, 'the two are the same');
    strange(60000);
    const zed = await put(o, 'Zed.docx', makes['a.docx'][1]);
    await change(o, [['itemrec', zed.item.id, recOf(zed.item)]]);
    fs.copyFileSync(o.file(zed.item), at(to, rel(zed.item))); // (so that only the record of it is to be copied, and that comes last)
    fs.writeFileSync(full, 'tmp:1');
    await post('/mirror/run');
    r = await o.until(['done', 'stopped']);
    eq([r.phase, r.why], ['stopped', 'full'], 'a backup whose drive fills up');
    fs.rmSync(full);
    await lacks(5, 'the one it found before it stopped, and the record it couldn’t copy');
    // The same with what an earlier version left: those it looked into and found alike aren't called missing.
    await earlier({ unsure: 0 });
    fs.writeFileSync(full, 'tmp:1');
    await post('/mirror/run');
    r = await o.until(['done', 'stopped']);
    eq([r.phase, r.why], ['stopped', 'full'], 'one more whose drive fills up');
    fs.rmSync(full);
    await lacks(5, 'after the first backup of a later version was stopped');
    eq((await again()).unsureNames.length, 2, 'and the one after it, which looks into all of them again');
    await lacks(4, 'after that one');
    // Stopped while it copies the good one over another one there, as long and with another date: that one stays known, and
    // is backed up the next time.
    const other = fs.readFileSync(o.file(zed.item));
    other[other.length >> 1] ^= 1;
    fs.writeFileSync(at(to, rel(zed.item)), other);
    fs.utimesSync(at(to, rel(zed.item)), 1.5e9, 1.5e9);
    fs.writeFileSync(full, 'tmp:1');
    await post('/mirror/run');
    r = await o.until(['done', 'stopped']);
    eq([r.phase, r.why], ['stopped', 'full'], 'a backup whose drive fills up while it replaces one');
    fs.rmSync(full);
    await lacks(5, 'the one it was replacing');
    eq([(await again()).aside, there(zed.item)], [1, sha(fs.readFileSync(o.file(zed.item)))], 'once it could go on');
    await lacks(4, 'once the good one is there');
    expect(!p.b.errors.length, `errors: ${p.b.errors.join(' | ').slice(0, 300)}`);
    fs.writeFileSync(o.file(notes), text('third'));
    // Emptied: nothing about it is kept.
    const lib = path.join(o.dir, 'library.db');
    const kept = (id) => sql(lib, (d) => d.prepare('SELECT COUNT(*) n FROM prints WHERE item_id = ?').get(id).n);
    eq(kept(notes.id), 3, 'the versions it has seen');
    await o.s.stop();
    await o.start();
    await change(o, [['set', notes.id, 'deleted_at', new Date().toISOString()]]);
    await o.c.ok('POST', '/empty', { ids: [notes.id] });
    eq(kept(notes.id), 0, 'after it was emptied');
    expect(!o.s.err(), `the server reported: ${o.s.err().slice(0, 300)}`);
  } finally {
    if (p) await p.b.close();
    await o.finish();
  }
}

// ---------- emptying, files used nowhere, Start over ----------
async function emptied() {
  const Docs = require('../tools/make-documents.cjs');
  const o = await withDocs('docempty');
  const word = (t) => Docs.docx({ paras: [t], pages: 1 });
  const line = path.join(o.dir, 'allmylife.json');
  const NOW = { ALLMYLIFE_TEST_UNUSED_REST: '0' };
  try {
    // Edited in Word, deleted, and emptied before anybody looked: it goes, and only it.
    const a = await o.doc('Old lease.docx', word('Old'));
    const b = await o.doc('New lease.docx', word('New'));
    // (One added in the last minutes is never emptied: the server forgets that with a restart.)
    await o.s.stop();
    await o.start();
    eq(await o.look(), 0, 'documents nobody edited');
    o.edit(a.item, word('Old, with a new line at the end'), 700);
    const del = await change(o, [['set', a.item.id, 'deleted_at', new Date().toISOString()]]);
    expect(del.ok && !del.status, `it couldn’t be deleted: ${JSON.stringify(del)}`);
    const e = await o.c.ok('POST', '/empty', { ids: [a.item.id, b.item.id] });
    eq([e.removed, e.kept.map((k) => k.id)], [[a.item.id], [b.item.id]], `emptying an edited document (${JSON.stringify(e.kept)})`);
    eq([fs.existsSync(o.file(a.item)), fs.existsSync(o.file(b.item)), o.row(a.item.id).state], [false, true, 'gone'], 'the files after it');

    // Saved in Word between the last look at it and its move aside: it stays, with what was saved.
    const w = await o.doc('Letter.docx', word('Letter'));
    await o.s.stop();
    const fails = path.join(o.box, 'fails.txt');
    await o.start({ ALLMYLIFE_TEST_SWAP: fails });
    expect(!(await change(o, [['set', w.item.id, 'deleted_at', new Date().toISOString()]])).status, 'the letter couldn’t be deleted');
    fs.writeFileSync(fails, 'wait-aside');
    const going = o.c.ok('POST', '/empty', { ids: [w.item.id] });
    await D.waitFor(() => fs.existsSync(`${fails}.aside`), 'emptying never came to the letter', 20000);
    const saved = word('Letter, with a line more');
    o.edit(w.item, saved, 900);
    fs.rmSync(fails);
    const stays = await going;
    eq([stays.removed, stays.kept.map((k) => k.why), fs.existsSync(o.file(w.item)) && fs.readFileSync(o.file(w.item)).equals(saved), o.row(w.item.id).state], [[], ['its file was changed since AllMyLife stored it'], true, 'stored'], 'emptying a document that was saved right then');
    // …with its size and its time kept.
    await o.s.stop();
    await o.start({ ALLMYLIFE_TEST_SWAP: fails });
    const like = Buffer.from(saved);
    like[like.length >> 1] ^= 1;
    await o.look();
    fs.writeFileSync(fails, 'wait-aside');
    const second = o.c.ok('POST', '/empty', { ids: [w.item.id] });
    await D.waitFor(() => fs.existsSync(`${fails}.aside`), 'emptying never came to the letter again', 20000);
    o.edit(w.item, like, 0);
    fs.rmSync(fails);
    const kept = await second;
    eq([kept.removed, kept.kept.map((k) => k.why), fs.existsSync(o.file(w.item)) && fs.readFileSync(o.file(w.item)).equals(like)], [[], ['its file was changed since AllMyLife stored it'], true], 'one that looks the same');

    // Start over deletes the folders of documents too, and its Undo brings them back as what they were.
    const folder = { name: 'Contracts', parent: null, kind: 'doc', import: null, deleted: null };
    const made = await change(o, [['albumrec', 'fldstart1', folder], ['album', b.item.id, 'fldstart1', true]]);
    expect(made.ok && !made.status, `the folder: ${JSON.stringify(made)}`);
    const kind = () => { const f = D.readDb(o.dir).albums.fldstart1; return [f.kind, !!f.deleted_at]; };
    const over = await change(o, [['albumrec', 'fldstart1', { ...folder, deleted: new Date().toISOString() }], ['set', b.item.id, 'deleted_at', new Date().toISOString()]]);
    expect(over.ok && !over.status, `starting over: ${JSON.stringify(over)}`);
    eq(kind(), ['doc', true], 'the folder after Start over');
    const back = await undo(o, over);
    expect(back.ok && !back.status, `Undo of it: ${JSON.stringify(back)}`);
    eq([kind(), o.row(b.item.id).deleted_at], [['doc', false], null], 'after its Undo');

    // Added in a form that was cancelled: used nowhere. One a memory names by its id alone is used.
    const lost = (await put(o, 'Cancelled.docx', word('Cancelled'))).item;
    const named = (await put(o, 'Named.docx', word('Named'))).item;
    await o.s.stop();
    const t = JSON.parse(fs.readFileSync(line, 'utf8'));
    t.events[0].docs = [named.id];
    fs.writeFileSync(line, JSON.stringify(t));
    await o.start(NOW);
    const nm = (it) => it.file.slice(3);
    eq((await o.c.ok('GET', '/check')).unused.map((x) => x.name), [nm(lost)], 'documents used nowhere');
    const r = await o.c.ok('POST', '/unused', { files: [nm(lost), nm(named), nm(b.item)] });
    eq([r.removed, fs.existsSync(o.file(lost)), fs.existsSync(o.file(named)), fs.existsSync(o.file(b.item))], [[nm(lost)], false, true, true], 'deleting them');
    const again = await put(o, 'Cancelled.docx', word('Cancelled'));
    eq([again.known, fs.existsSync(o.file(again.item))], [false, true], 'the same one added again');
    await o.s.stop();

    // Stopped dead with the item written and its file not in place: added again it is there once, and nothing half-made stays.
    await o.start({ ALLMYLIFE_TEST_CRASH: 'import-added' });
    const crashed = word('Cut off');
    await put(o, 'Cut.docx', crashed).catch(() => {});
    await o.s.dead;
    await o.start(NOW);
    const cut = await put(o, 'Cut.docx', crashed);
    eq([cut.status, cut.known, fs.readFileSync(o.file(cut.item)).equals(crashed)], [200, false, true], 'added again after the stop');
    const all = fs.readdirSync(o.pv, { recursive: true }).map(String);
    eq([all.filter((n) => /Cut/.test(n)).length, fs.readdirSync(at(o.pv, '.allmylife/adding')).length], [1, 0], 'what the stop left');
    expect(!o.s.err(), `the server reported: ${o.s.err().slice(0, 300)}`);
  } finally {
    await o.finish();
  }
}

module.exports = { schema, rules, imported, added, shrink, twins, edited, mirrored, damaged, emptied };
