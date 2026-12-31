/*
 * "Optimize photos already in AllMyLife" (lib/keep-optimize.cjs, lib/keep.cjs): photos that were imported as exact
 * copies get smaller files in their place. Temp folders and made-up photos only.
 *   npm test -- --only optlibrary   what is replaced and what isn't, the same folder again, Undo, pause, stop, what is refused
 *   npm test -- --only optscans     a scan moved to the photos after the yes stays as it is until the next one; “Continue anyway” for another job
 *   npm test -- --only optkill      a kill at each step, a full drive, a drive that goes away, a file that is in use
 *   npm test -- --only optbacked    a full-size photo only goes when the backup has that very one [--shots <dir>]
 *   npm test -- --only optlast      the new file is lost or damaged at the worst moment; two new files of one photo
 *   npm test -- --only optrestore   an older library put back, the backup drive, bringing back from it, moving
 *   npm test -- --only optolder     2.13.1 opens and saves the folder: nothing of the photos changes
 *   npm test -- --only opttrim      deleting the full-size photos that optimized ones replaced from the backup [--shots <dir>]
 *   npm test -- --only optsettings  the card in Settings, pressed like a person [--shots <dir>]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const D = require('./library-db.cjs');
const I = require('./library-import.cjs');
const A = require('../tools/make-photo-archive.cjs');
const { real } = require('../tools/make-real-photos.cjs');
const F = require('../lib/pvfolder.cjs');
const O = require('../lib/keep-optimize.cjs');
const M = require('../public/mediameta.js');
const { expect, waitFor, tmpDir, rm } = D;

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const eq = (a, b, what) => expect(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)} instead of ${JSON.stringify(b)}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const at = (root, rel) => path.join(root, ...rel.split('/'));
const jpeg = (seed, more = {}) => real({ exif: A.tiff({ ifd0: [[0x010f, 2, 'Made-up'], [0x0112, 3, 6]], exif: [[0x9003, 2, `2019:05:${String(10 + (seed % 18)).padStart(2, '0')} 10:00:00`]] }), seed, ...more });

const SMALLER = ['one.jpg', 'Sub/two.JPEG', 'Sub/three.jpg', 'four.jpg', 'five.jpg'];
const renamed = (f) => f.replace(/\.[^.]+$/, '.avif');
// A folder of made-up photos, imported as exact copies.
async function ready(name, { env = {}, more = 0, big = false } = {}) {
  const dir = D.seedDir(name);
  const box = tmpDir(`${name}-files`);
  const trip = path.join(box, 'Trip');
  const files = Object.fromEntries(SMALLER.map((f, i) => [f, jpeg(i + 1)]));
  for (let i = 0; i < more; i++) files[`more ${i}.jpg`] = jpeg(100 + i, big ? { w: 2400, h: 1600 } : {});
  const exact = { 'small.jpg': real({ seed: 6, w: 48, h: 32, quality: 10 }), 'shot.png': A.png({}), 'clip.mp4': A.movie({ created: A.QT('2020-08-01T10:00:00Z') }) };
  for (const [f, b] of Object.entries({ ...files, ...exact })) {
    fs.mkdirSync(path.dirname(at(trip, f)), { recursive: true });
    fs.writeFileSync(at(trip, f), b);
    fs.utimesSync(at(trip, f), 1.6e9, 1.6e9);
  }
  const full = path.join(box, 'full.txt');
  const o = { dir, box, trip, files, exact, full, pv: path.join(box, 'Pictures', 'AllMyLife') };
  o.start = async (extra = {}) => {
    o.s = await D.startServer(dir, { env: { ALLMYLIFE_TEST_FULL: full, ...env, ...extra } });
    o.c = I.client(o.s.port);
  };
  o.keep = (q = '') => o.c.ok('GET', `/keep${q}`);
  o.token = (d) => o.c.offer({ dir: d });
  // anyway: there is no backup in most of these, and the person was told.
  // (Going on with the job the page shows, as it does.)
  const about = async (what, body) => (what === '/continue' && body.anyway ? { id: ((await o.keep()).optimize.on || {}).from, ...body } : body);
  o.post = async (what, body = { anyway: true }) => o.c.ok('POST', `/keep${what}`, await about(what, body));
  o.refused = async (what, words, body = { anyway: true }) => {
    const r = await o.c.api('POST', `/keep${what}`, await about(what, body));
    expect(r.status >= 400 && r.status < 500 && words.test(r.json.error), `POST ${what} answered ${r.status} ${JSON.stringify(r.json)} instead of ${words}`);
  };
  o.until = async (want, ms = 60000) => {
    let last;
    return waitFor(async () => {
      last = (await o.keep()).job;
      return [].concat(want).includes(last ? last.phase : null) && (last || { phase: null });
    }, `the job to be ${want}`, ms).catch((err) => { throw new Error(`${err.message}; it is ${JSON.stringify(last)} ${o.s.err().slice(0, 300)}`); });
  };
  o.optimize = async () => {
    await o.post('/optimize');
    return o.until(['done', 'paused']);
  };
  o.library = () => I.library(dir);
  o.finish = async () => {
    await o.s.stop();
    rm(dir);
    rm(box);
  };
  await o.start();
  await o.c.folder(o.pv);
  await o.c.plan(trip);
  await o.c.run({});
  return o;
}
// Every photo is there whole: the library and the folder agree, and nothing half-made is left.
async function right(o, what) {
  const l = I.whole(o.dir, o.pv, what);
  const all = Object.keys(o.files);
  eq(Object.keys(l.byFile).sort(), [...all.map(renamed), ...Object.keys(o.exact)].map((f) => `Trip/${f}`).sort(), `${what}: the stored files`);
  for (const f of all) {
    const i = l.byFile[`Trip/${renamed(f)}`];
    const b = fs.readFileSync(at(o.pv, i.file.slice(3)));
    const y = await M.read(b);
    eq([y.format, y.width, y.height, y.orientation, M.taken(y).taken], ['avif', 1200, 800, 6, i.taken], `${what}: ${f} as it is stored`);
    eq([i.src_fp, i.src_size, i.opt, i.was, i.bytes < i.src_size * 0.9], [sha(o.files[f]), o.files[f].length, 'yes', `pv/Trip/${f}`, true], `${what}: what the library knows of ${f}`);
    expect(Math.abs(fs.statSync(at(o.pv, i.file.slice(3))).mtimeMs - 1.6e12) < 2000, `${what}: ${f} lost its date`);
  }
  for (const [f, b] of Object.entries(o.exact)) expect(fs.readFileSync(at(o.pv, `Trip/${f}`)).equals(b), `${what}: ${f} changed`);
  expect(!fs.existsSync(at(o.pv, O.DESK)), `${what}: the folder new files are made in was left`);
  return l;
}
const allWhole = (o, what) => {
  for (const i of o.library().items) expect(sha(fs.readFileSync(at(o.pv, i.file.slice(3)))) === i.stored_fp, `${what}: ${i.file} is not whole`);
};
const clean = async (o, what) => {
  await o.post('/check');
  const { result: r } = await o.until('done');
  eq([r.changed, r.missing, r.unread], [0, 0, 0], `${what}: Check library`);
  await o.post('/seen');
};
// A change made in a window: staged, then landed with a timeline save.
async function change(o, id, ops, by) {
  const { status, json: a } = await o.c.api('POST', '/stage', { id, pending: [], ops, ...(by ? { expect: by } : {}) });
  if (status === 200 && a.ok) {
    const tl = D.savedFile(o.dir);
    const put = await D.putTimeline(o.s.port, { ...tl, updatedAt: `with ${id}`, libCommits: [...(tl.libCommits || []), id] }, String(tl.updatedAt ?? ''));
    expect(put.status === 200, `saving ${id} answered ${put.status} ${put.body}`);
  }
  return a;
}

async function library() {
  const o = await ready('optlibrary');
  try {
    const { pv, trip, files } = o;
    const originals = I.tree(trip);
    let k = await o.keep();
    const bytes = [...Object.values(files), o.exact['small.jpg']].reduce((n, b) => n + b.length, 0);
    eq([k.optimize.photos, k.optimize.bytes, k.optimize.on], [6, bytes, null], 'what can be optimized');
    expect(k.optimize.about < bytes * 0.7, `about ${k.optimize.about} of ${bytes}`);
    const at0 = o.library();
    const [one, two, three, four] = SMALLER.map((f) => at0.byFile[`Trip/${f}`]);

    // One in Recently deleted; one whose file isn't as it was stored; one that is missing.
    await D.testOp(o.s.port, 'write', { by: 'bg', items: [{ id: two.id, caption: 'By the lake' }, { id: three.id, deleted_at: '2026-12-01T00:00:00.000Z' }] });
    const damaged = Buffer.from(files['four.jpg']);
    damaged[damaged.length >> 1] ^= 255;
    fs.writeFileSync(at(pv, 'Trip/four.jpg'), damaged);
    fs.renameSync(at(pv, 'Trip/five.jpg'), path.join(o.box, 'five.jpg'));
    // Something of somebody else's is in the way of the new name.
    fs.writeFileSync(at(pv, 'Trip/one.avif'), 'not ours');
    // Steps made before: one names the file as it was.
    const step = await change(o, 'coptstep001', [['set', one.id, 'caption', 'Before']]);
    expect(step.ok, `the change was refused: ${JSON.stringify(step)}`);

    let j = await o.optimize();
    eq([j.phase, j.result.photos, j.result.kept, j.result.changed, j.result.missing, j.result.failed], ['done', 2, 1, 1, 1, 0], 'optimized, kept, not as stored, missing, failed');
    eq([j.result.changedNames.map((x) => x.file), j.result.missingNames.map((x) => x.file)], [['pv/Trip/four.jpg'], ['pv/Trip/five.jpg']], 'their names');
    let l = o.library();
    eq(l.items.map((i) => i.file.slice(8)).sort(), ['Sub/three.jpg', 'Sub/two.avif', 'clip.mp4', 'five.jpg', 'four.jpg', 'one (2).avif', 'shot.png', 'small.jpg'], 'the files after optimizing');
    eq([j.result.was, j.result.now], [files['one.jpg'].length + files['Sub/two.JPEG'].length, l.byFile['Trip/one (2).avif'].bytes + l.byFile['Trip/Sub/two.avif'].bytes], 'the sizes before and after');
    expect(fs.readFileSync(at(pv, 'Trip/four.jpg')).equals(damaged) && fs.readFileSync(at(pv, 'Trip/one.avif'), 'utf8') === 'not ours' && fs.readFileSync(at(pv, 'Trip/Sub/three.jpg')).equals(files['Sub/three.jpg']), 'a file that should have been left alone was changed');
    expect(!fs.existsSync(at(pv, 'Trip/one.jpg')) && !fs.existsSync(at(pv, 'Trip/Sub/two.JPEG')), 'the full-size files are still there');
    eq([l.byFile['Trip/Sub/two.avif'].caption, l.byFile['Trip/Sub/two.avif'].id], ['By the lake', two.id], 'what was said of the photo');
    eq(l.byFile['Trip/small.jpg'].opt, 'no:small already', 'why the small one stays');
    k = await o.keep();
    eq([k.optimize.photos, k.optimize.on], [2, null], 'what is left to optimize');

    // A window that hasn't heard yet: the old name still shows the photo, and its changes land on the new file.
    const got = await D.request(o.s.port, 'GET', '/pv/Trip/one.jpg');
    eq([got.status, got.headers['content-type']], [200, 'image/avif'], 'the photo by its old name');
    eq((await D.request(o.s.port, 'GET', '/pv/Trip/never.jpg')).status, 404, 'a photo that never was');
    const t = `i:${one.id}`;
    const undo = await change(o, 'coptundo001', step.ops.map(([x, y, f, b, a]) => [x, y, f, a, b]), { [t]: 'coptstep001' });
    expect(undo.ok, `Undo of a step from before was refused: ${JSON.stringify(undo)}`);
    const rec = { kind: 'photo', origin: 'import', file: one.file, w: one.w, h: one.h, bytes: one.bytes, caption: 'From a window that hadn’t heard' };
    const stale = await change(o, 'coptstale01', [['itemrec', one.id, rec]]);
    expect(stale.ok, `a late change was refused: ${JSON.stringify(stale)}`);
    l = o.library();
    eq([l.byFile['Trip/one (2).avif'].caption, l.byFile['Trip/one (2).avif'].id], ['From a window that hadn’t heard', one.id], 'the late change');
    const old = { ...stale.ops[0][4], file: one.file, bytes: one.bytes };
    const away = await change(o, 'coptaway001', [['itemrec', t, '', old, null]], { [t]: 'coptstale01' });
    expect(away.ok, `Undo of adding it was refused: ${JSON.stringify(away)}`);
    const back = await change(o, 'coptback001', [['itemrec', t, '', null, old]], { [t]: 'coptaway001' });
    expect(back.ok, `Redo was refused: ${JSON.stringify(back)}`);
    eq((o.library().byFile['Trip/one (2).avif'] || {}).id, one.id, 'the photo after Undo and Redo');

    // Put right, and back from Recently deleted: the next time does those, and only those.
    fs.writeFileSync(at(pv, 'Trip/four.jpg'), files['four.jpg']);
    fs.renameSync(path.join(o.box, 'five.jpg'), at(pv, 'Trip/five.jpg'));
    await D.testOp(o.s.port, 'write', { by: 'bg', items: [{ id: three.id, deleted_at: null }] });
    // Pressed twice, from two windows.
    const twice = await Promise.all([o.c.api('POST', '/keep/optimize', { anyway: true }), o.c.api('POST', '/keep/optimize', { anyway: true })]);
    eq(twice.map((x) => x.status).sort(), [200, 409], 'two windows starting at once');
    j = await o.until('done');
    eq([j.result.photos, j.result.kept], [3, 0], 'the second run');
    fs.rmSync(at(pv, 'Trip/one.avif'));
    eq(o.library().items.filter((i) => i.opt === 'yes').length, 5, 'all optimized');
    eq((await o.keep()).optimize.photos, 0, 'nothing left to optimize');
    await o.refused('/optimize', /no photos left/);
    await clean(o, 'after optimizing');

    // The same folder again adds nothing, and the originals are as they were.
    await o.c.plan(trip);
    const again = await o.c.run({ optimize: true });
    eq([again.added, again.already], [0, 8], 'importing the same folder again');
    eq(I.tree(trip), originals, 'the originals');
    // A photo added to a memory that is here already, by its original.
    const add = JSON.parse((await D.request(o.s.port, 'PUT', '/api/library/added?name=x.jpg&modified=1', { body: files['one.jpg'], headers: { 'Content-Length': files['one.jpg'].length } })).body);
    eq([add.known, add.item.id], [true, one.id], 'the original added to a memory');

    // Emptied from Recently deleted: its file goes, no other does.
    await D.testOp(o.s.port, 'write', { by: 'bg', items: [{ id: four.id, deleted_at: '2030-01-01T00:00:00.000Z' }] });
    eq((await D.testOp(o.s.port, 'empty', { ids: [four.id] })).removed, [four.id], 'emptying an optimized photo');
    expect(!fs.existsSync(at(pv, 'Trip/four.avif')) && fs.existsSync(at(pv, 'Trip/five.avif')), 'the wrong file went, or none');
    expect(!o.s.err(), `the server reported: ${o.s.err().slice(0, 400)}`);

    // Changed since, at its old size and date: another photo. One whose stored file is damaged is copied again.
    const other = Buffer.from(files['one.jpg']);
    other[other.length - 9000] ^= 1;
    expect(other.length > 80000, 'the made-up photo is too small for this');
    fs.writeFileSync(at(trip, 'one.jpg'), other);
    fs.utimesSync(at(trip, 'one.jpg'), 1.6e9, 1.6e9);
    const five = at(pv, 'Trip/five.avif');
    const whole = fs.readFileSync(five);
    const hurt = Buffer.from(whole);
    hurt[hurt.length >> 1] ^= 255;
    fs.writeFileSync(five, hurt);
    fs.rmSync(at(trip, 'four.jpg'));
    await o.c.plan(trip);
    const more = await o.c.run({ optimize: true });
    eq([more.added, more.already], [2, 5], 'a changed original, and one whose stored file is damaged');
    fs.writeFileSync(five, whole);
    fs.writeFileSync(at(trip, 'four.jpg'), files['four.jpg']);

    // Without the optimizer: nothing happens, and it says so.
    fs.writeFileSync(path.join(trip, 'new.jpg'), jpeg(50));
    await o.c.plan(trip);
    await o.c.run({});
    await o.s.stop();
    await o.start({ ALLMYLIFE_TEST_NO_OPTIMIZER: '1' });
    j = await o.optimize();
    eq([j.phase, j.why], ['paused', 'no-tool'], 'without the optimizer');
    expect(fs.existsSync(at(pv, 'Trip/new.jpg')), 'a photo went without the optimizer');
    await o.post('/optimize/end');
    k = await o.keep();
    eq([k.optimize.on, k.job.phase, k.optimize.photos], [null, 'stopped', 2], 'stopped') // (four.jpg came again: it was emptied);
  } finally {
    await o.finish();
  }

  // Paused, closed, continued; and what may not run meanwhile. What came after the yes stays as it is.
  const p = await ready('optpause', { more: 40 });
  try {
    const some = (n) => waitFor(async () => {
      const { job } = await p.keep();
      return job && (job.phase === 'done' || job.photos >= n);
    }, `${n} photos optimized`);
    const yes = () => p.library().items.filter((i) => i.opt === 'yes').length;
    // Paused before it has begun: nothing happens.
    const wasThere = p.library().byFile['Trip/more 0.jpg'];
    await D.testOp(p.s.port, 'write', { by: 'bg', items: [{ id: wasThere.id, deleted_at: '2026-12-01T00:00:00.000Z' }] });
    await Promise.all([p.post('/optimize'), waitFor(async () => (await p.c.api('POST', '/keep/stop', {})).status === 200 && ((await p.keep()).job || {}).phase === 'paused', 'the pause')]);
    await p.post('/optimize/end');
    await p.post('/optimize');
    await p.refused('/optimize', /is optimizing your photos/);
    await p.refused('/check', /is optimizing your photos/);
    await p.refused('/move', /is optimizing your photos/, { folder: await p.token(path.join(p.box, 'x')) });
    eq((await p.c.api('POST', '/import/scan', { source: await p.c.offer({ paths: [p.trip] }) })).status, 409, 'an import meanwhile');
    await some(2);
    await p.post('/stop');
    let j = await p.until('paused');
    const k = await p.keep();
    eq(j.why, 'you', 'why it is paused');
    const done = yes();
    eq([k.optimize.on.photos, k.optimize.photos + done + k.optimize.on.kept], [done, 45], 'done so far, and what is left');
    expect(done >= 2 && done < 40, `${done} done before the pause`);
    eq(p.library().items.length, 48, 'the photos while it is paused');
    // Back from Recently deleted, or imported, while it is paused: not among those the yes was for.
    await D.testOp(p.s.port, 'write', { by: 'bg', items: [{ id: wasThere.id, deleted_at: null }] });
    fs.mkdirSync(path.join(p.box, 'Later'));
    fs.writeFileSync(path.join(p.box, 'Later', 'later.jpg'), jpeg(77));
    await p.c.plan(path.join(p.box, 'Later'));
    eq((await p.c.run({})).added, 1, 'an import while it is paused');
    await p.s.stop();
    await p.start();
    j = (await p.keep()).job;
    eq([j.kind, j.phase, j.why], ['optimize', 'paused', 'closed'], 'after closing');
    await sleep(500);
    eq(yes(), done, 'it went on by itself');
    await p.post('/continue');
    await some(2);
    await p.s.stop(); // closed in the middle of it
    await p.start();
    eq((await p.keep()).job.phase, 'paused', 'closed while it worked');
    // (Closed just as one took the other's place, about one time in five: its original is still set aside, and in no backup.)
    const cut = fs.existsSync(at(p.pv, O.DESK)) ? fs.readdirSync(at(p.pv, O.DESK)).filter((n) => n.endsWith(O.ASIDE)) : [];
    // Going on without a word needs a backup with every full-size photo that would go: those still in the folder, and one
    // that was set aside when it was cut off. The optimized ones needn't be in it.
    const NOT = /isn’t as it was a moment ago/;
    await p.refused('/continue', NOT, {});
    const drive = path.join(p.box, 'Backup drive');
    fs.mkdirSync(drive);
    await p.post('/mirror', { folder: await p.token(drive) });
    await p.until('done');
    await p.post('/seen');
    const items = p.library().items;
    const todo = items.find((i) => !i.opt && /more \d+\.jpg$/.test(i.file)).file.slice(3);
    fs.renameSync(at(drive, todo), path.join(p.box, 'away.jpg'));
    await p.refused('/continue', NOT, {});
    fs.renameSync(path.join(p.box, 'away.jpg'), at(drive, todo));
    const x = fs.readFileSync(at(p.pv, O.LOG), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).find((l) => l.from && l.to && l.was && !fs.existsSync(at(p.pv, l.from)));
    const aside = at(p.pv, `${O.DESK}/${x.was.fp}.${sha(`${x.from}\n${x.to}`).slice(0, 16)}${O.ASIDE}`);
    fs.mkdirSync(path.dirname(aside), { recursive: true });
    fs.writeFileSync(aside, p.files[path.basename(x.from)] || jpeg(1));
    await p.refused('/continue', NOT, {});
    fs.rmSync(aside);
    fs.rmSync(at(drive, x.to));
    if (cut.length) await p.refused('/continue', NOT, {});
    await p.post('/continue', cut.length ? { anyway: true } : {});
    j = await p.until('done');
    eq([j.result.photos, j.result.kept], [44, 1], 'all of it, over the three runs');
    const later = p.library().byFile['Later/later.jpg'];
    eq([later && later.opt, (await p.keep()).optimize.photos], [null, 2], 'the photo that came later');
    eq(p.library().byFile['Trip/more 0.jpg'].opt, null, 'the photo that was in Recently deleted');
    await D.testOp(p.s.port, 'write', { by: 'bg', items: [{ id: later.id, state: 'gone' }] });
    fs.rmSync(at(p.pv, 'Later'), { recursive: true });
    eq((await p.optimize()).result.photos, 1, 'the next time');
    await right(p, 'after the pauses');
    expect(!p.s.err(), `the server reported: ${p.s.err().slice(0, 400)}`);
  } finally {
    await p.finish();
  }
}
// The yes is said, and the backup is still being looked at: the photos it is for are settled already. lib/keep.cjs with a small
// library of its own, and a process that only answers: what comes meanwhile comes at that very moment.
async function atTheYes() {
  const { DatabaseSync } = require('node:sqlite');
  const F = require('../lib/pvfolder.cjs');
  const box = tmpDir('optscans-yes');
  const db = new DatabaseSync(':memory:');
  try {
    db.exec('CREATE TABLE meta(key TEXT PRIMARY KEY, value); CREATE TABLE items(id TEXT PRIMARY KEY, kind TEXT, state TEXT, file TEXT, shelf TEXT, opt TEXT, absent INTEGER DEFAULT 0, deleted_at TEXT, added_at TEXT, bytes INTEGER, w INTEGER, h INTEGER, stored_fp TEXT)');
    const getMeta = (k) => (db.prepare('SELECT value FROM meta WHERE key = ?').get(k) || { value: null }).value;
    const { reads, writes } = require('../lib/library-keep.cjs')({ db: () => db, tx: (fn) => fn(), bump: () => 1, logChange() {}, pruneLog() {}, getMeta, setMeta: (k, v) => db.prepare('INSERT OR REPLACE INTO meta VALUES(?, ?)').run(k, v), fail: (m) => new Error(m), now: Date.now });
    const add = (id, shelf = null) => db.prepare("INSERT INTO items(id, kind, state, file, shelf, added_at) VALUES(?, 'photo', 'stored', ?, ?, '2026-01-01')").run(id, `pv/${id}.jpg`, shelf);
    for (const n of ['a', 'b']) add(n);
    add('scan', 'doc');
    const [pv, to] = [path.join(box, 'Photos'), path.join(box, 'Backup')];
    F.writeMark(pv, { id: 'pv', libraryId: 'x' });
    fs.mkdirSync(path.join(to, F.HOME), { recursive: true });
    fs.writeFileSync(path.join(to, F.HOME, 'mirror.json'), JSON.stringify({ id: 'backup' }));
    let begun = null;
    const spawn = () => {
      let tell = null;
      return {
        onMessage: (fn) => (tell = fn), onExit() {}, kill() {},
        post({ id, cmd, args }) {
          if (cmd === 'compare') {
            db.exec("UPDATE items SET shelf = NULL WHERE id = 'scan'"); // (from Documents, in another window)
            add('late');
          }
          if (cmd === 'optimize') begun = args;
          setImmediate(() => tell({ id, ok: true, value: cmd === 'compare' ? { state: 'done', missing: 0, jpegs: 0, lost: 0 } : { state: 'stopped', why: 'you' } }));
        },
      };
    };
    const K = require('../lib/keep.cjs').createKeep({
      dataDir: box,
      library: { on: true, call: async (op, args = {}) => (op === 'emptyLeft' ? [] : op === 'keepGet' ? { mirror: { dir: to, id: 'backup', at: '2026-01-02' }, optimizing: JSON.parse(getMeta('optimizing')), files: 3, bytes: 0, edited: null } : (reads[op] || writes[op])(args)) },
      with: { host: () => ({ spawn }), folder: async () => ({ state: 'ok', dir: pv, id: 'pv' }), others: () => null, busyChanged() {}, edited() {} },
    });
    eq(reads.optimizeSum().photos, 2, 'the number the question showed');
    await K.POST['/keep/optimize']({ photos: 2 });
    await waitFor(async () => begun, 'the job to begin');
    eq(reads.optimizeFiles({ before: begun.before }).map((r) => r.id), ['a', 'b'], 'the photos the yes was for');
    K.close();
  } finally {
    db.close();
    rm(box);
  }
}
// Scans moved from Documents to the photos: only one that was there when the person said yes is meant by it.
async function scans() {
  const s = await ready('optscans', { more: 6 });
  try {
    const id = (n) => s.library().items.find((i) => i.src_path.endsWith(`more ${n}.jpg`)).id;
    const [asked, during, unsaved, paused] = [0, 1, 2, 3].map(id);
    await D.testOp(s.s.port, 'write', { by: 'bg', items: [asked, during, unsaved, paused].map((t) => ({ id: t, shelf: 'doc' })) });
    const over = (t) => [['set', t, 'shelf', null]];
    // Moved over while the question was open: it asks again, with the new number.
    const { photos: shown, key } = (await s.keep()).optimize;
    await change(s, 'cscanasked1', over(asked));
    await s.refused('/optimize', /added or removed meanwhile/, { photos: shown, anyway: true });
    eq((await s.keep()).optimize.photos, shown + 1, 'what the question says then');
    // As many as were shown, but not the same ones: one went to the documents as the other came.
    await D.testOp(s.s.port, 'write', { by: 'bg', items: [{ id: id(4), shelf: 'doc' }] });
    eq((await s.keep()).optimize.photos, shown, 'as many as before');
    await s.refused('/optimize', /added or removed meanwhile/, { photos: shown, key, anyway: true });
    await change(s, 'cscanback1', over(id(4)));
    eq((await s.keep()).optimize.photos, shown + 1, 'all of them again');
    // Moved over before the yes, but that change wasn’t saved yet; then while it runs, and while it is paused.
    expect((await s.c.api('POST', '/stage', { id: 'cscanunsaved', pending: [], ops: over(unsaved) })).json.ok, 'the move that isn’t saved');
    fs.writeFileSync(s.full, 'slow:150');
    await s.post('/optimize', { photos: shown + 1, anyway: true });
    await waitFor(async () => ((await s.keep()).job || {}).photos >= 1, 'the first photo', 60000);
    const tl = D.savedFile(s.dir);
    expect((await D.putTimeline(s.s.port, { ...tl, updatedAt: 'with unsaved', libCommits: [...(tl.libCommits || []), 'cscanunsaved'] }, String(tl.updatedAt ?? ''))).status === 200, 'the save of that move');
    await change(s, 'cscanduring1', over(during));
    await s.post('/stop');
    await s.until('paused');
    fs.rmSync(s.full);
    await change(s, 'cscanpaused1', over(paused));
    const now = (t) => s.library().items.find((i) => i.id === t);
    const late = [during, unsaved, paused];
    eq([asked, ...late].map((t) => now(t).shelf), [null, null, null, null], 'all of them are among the photos by now');
    // “Continue anyway” is for the job that was shown: not for one begun since by another window.
    await s.refused('/continue', /changed in another window/, { anyway: true, id: '2026-01-01T00:00:00.000Z' });
    await s.refused('/continue', /changed in another window/, { anyway: true, id: null });
    eq((await s.keep()).job.phase, 'paused', 'after a yes for another one');
    await s.post('/continue');
    let j = await s.until('done', 180000);
    for (const t of late) {
      const i = now(t);
      const f = path.basename(i.src_path);
      eq([i.opt, i.file, fs.readFileSync(at(s.pv, i.file.slice(3))).equals(s.files[f])], [null, `pv/Trip/${f}`, true], `a scan moved over since the yes (${f})`);
    }
    eq([j.result.photos, now(asked).opt], [Object.keys(s.files).length - 3, 'yes'], 'the photos the yes was for');
    // The next yes means them, and nothing that was made smaller already is looked at again.
    const before = Object.fromEntries(s.library().items.filter((i) => i.opt === 'yes').map((i) => [i.id, [i.stored_fp, fs.statSync(at(s.pv, i.file.slice(3))).ino]]));
    eq((await s.keep()).optimize.photos, 3, 'what is left for the next yes');
    j = await s.optimize();
    eq([j.result.photos, (await s.keep()).optimize.photos], [3, 0], 'the next yes');
    for (const i of s.library().items) if (before[i.id]) eq([i.stored_fp, fs.statSync(at(s.pv, i.file.slice(3))).ino], before[i.id], `${i.file} was made smaller twice`);
    await right(s, 'after both');
    await atTheYes();
    expect(!s.s.err(), `the server reported: ${s.s.err().slice(0, 400)}`);
  } finally {
    await s.finish();
  }
}

// ---------- a kill at each step, a full drive, a drive that goes ----------
async function kills() {
  const steps = ['read', 'tmp', 'tmp:3', 'copied', 'copied:2', 'logged', 'logged:3', 'linked:2', 'reserved', 'placed', 'placed:3', 'stored', 'stored:4', 'drop:2', 'aside', 'aside:3', 'dropped', 'dropped:5'];
  await Promise.all([0, 1, 2, 3].map(async (lane) => {
    for (const step of steps.filter((_, i) => i % 4 === lane)) {
      const o = await ready(`optkill-${step.replace(':', '')}`);
      try {
        await o.s.stop();
        await o.start({ ALLMYLIFE_TEST_CRASH: `keep-${step}`, ...(step === 'reserved' ? { ALLMYLIFE_TEST_NO_LINKS: '1' } : {}) });
        await o.c.api('POST', '/keep/optimize', { anyway: true }).catch(() => {});
        await Promise.race([o.s.dead, new Promise((_, no) => setTimeout(() => no(new Error('the kill never came')), 40000))]);
        await o.start();
        // Before anything goes on: every photo is there, and opens.
        eq(o.library().items.length, 8, 'the photos after the kill');
        allWhole(o, 'after the kill');
        eq((await o.keep()).job.why, 'closed', 'how it stands after the kill');
        await o.post('/continue');
        const j = await o.until('done');
        eq([j.result.photos, j.result.kept, j.result.failed, j.result.missing, j.result.changed], [5, 1, 0, 0, 0], 'the counts over both runs');
        await right(o, 'after continuing');
        await clean(o, 'after continuing');
        expect(!o.s.err(), `the server reported: ${o.s.err().slice(0, 400)}`);
      } catch (err) {
        throw new Error(`killed at ${step}: ${err.message}\n${o.s.err().slice(0, 600)}`);
      } finally {
        await o.finish();
      }
    }
  }));
  // Killed while an old file is set aside, which somebody then edits: it is put back, nothing of it is lost.
  // Killed with both files there, and the folder is then a link to somewhere else: nothing there is touched.
  for (const [step, what] of [['aside', 'edited'], ['placed', 'link']]) {
    const x = await ready(`optodd-${what}`);
    try {
      await x.s.stop();
      await x.start({ ALLMYLIFE_TEST_CRASH: `keep-${step}` });
      await x.c.api('POST', '/keep/optimize', { anyway: true }).catch(() => {});
      await x.s.dead;
      const else1 = path.join(x.box, 'Elsewhere');
      if (what === 'link') {
        fs.renameSync(at(x.pv, 'Trip'), else1);
        fs.symlinkSync(else1, at(x.pv, 'Trip'), 'junction');
      } else {
        const aside = fs.readdirSync(at(x.pv, O.DESK)).filter((n) => n.endsWith('.was'));
        eq(aside.length, 1, 'files set aside');
        fs.appendFileSync(at(x.pv, `${O.DESK}/${aside[0]}`), 'edited');
      }
      const had = what === 'link' && I.tree(else1);
      await x.start();
      await x.post('/continue');
      const j = await x.until(['done', 'paused']);
      if (what === 'link') {
        eq(I.tree(else1), had, 'the files behind a link');
        eq([j.result.photos, j.result.failed > 0], [0, true], 'photos behind a link');
      } else {
        eq([j.phase, j.result.photos, j.result.changed], ['done', 4, 1], 'after an edit');
        const kept = SMALLER.map((f) => at(x.pv, `Trip/${f}`)).filter((f) => fs.existsSync(f));
        eq([kept.length, kept.length && fs.readFileSync(kept[0]).subarray(-6).toString()], [1, 'edited'], 'the edited file');
        eq(SMALLER.filter((f) => x.library().byFile[`Trip/${f}`]).length, 1, 'the edited photo in the library');
      }
    } finally {
      await x.finish();
    }
  }
  // Killed, then ended: what is there stays, whole; the next time settles what the kill left.
  const o = await ready('optend');
  try {
    await o.s.stop();
    await o.start({ ALLMYLIFE_TEST_CRASH: 'keep-stored:2' });
    await o.c.api('POST', '/keep/optimize', { anyway: true }).catch(() => {});
    await o.s.dead;
    await o.start();
    await o.post('/optimize/end');
    eq((await o.keep()).optimize.on, null, 'ended after a kill');
    allWhole(o, 'ended after a kill');
    await o.optimize();
    await right(o, 'after starting again');

    // A full drive: it pauses, nothing is lost, and it goes on once there is room.
    const twoDir = path.join(o.box, 'Two');
    fs.mkdirSync(twoDir);
    for (let i = 0; i < 5; i++) fs.writeFileSync(path.join(twoDir, `${i}.jpg`), jpeg(60 + i));
    await o.c.plan(twoDir);
    await o.c.run({});
    fs.writeFileSync(o.full, 'tmp:3');
    let j = await o.optimize();
    eq([j.phase, j.why], ['paused', 'full'], 'a full drive');
    eq((await o.keep()).optimize.on.photos, 2, 'done before the drive was full');
    allWhole(o, 'on the full drive');
    expect(!Object.keys(I.tree(o.pv)).some((f) => f.endsWith(F.TMP_END)), 'a half-made file was left on the full drive');
    fs.rmSync(o.full);
    // The drive is away.
    const mark = at(o.pv, `${F.HOME}/folder.json`);
    fs.renameSync(mark, path.join(o.box, 'mark'));
    await waitFor(async () => (await o.keep()).folder.state === 'gone', 'the folder to be seen as gone');
    await o.refused('/continue', /can’t be reached/);
    fs.renameSync(path.join(o.box, 'mark'), mark);
    // A file another program holds open (Windows won't let it go): the new one is used, and the job waits to remove
    // the old one.
    const held = Object.keys(I.tree(path.join(o.pv, 'Two'))).filter((f) => f.endsWith('.jpg')).map((f) => path.join(o.pv, 'Two', f))[0];
    const letGo = await holdOpen(held);
    try {
      await o.post('/continue');
      j = await o.until(['done', 'paused']);
      eq([j.phase, j.why, (await o.keep()).optimize.on.photos], ['paused', 'in-use', 5], 'after the drive had room, with a file open');
      expect(fs.existsSync(held) && o.library().byFile[path.relative(o.pv, held).split(path.sep).join('/').replace('.jpg', '.avif')], 'the file that is open went, or its new one is not used');
      // Still open: it waits again, and does nothing twice.
      await o.post('/continue');
      j = await o.until(['done', 'paused']);
      eq([j.phase, j.why, (await o.keep()).optimize.on.photos], ['paused', 'in-use', 5], 'continued while it is still open');
    } finally {
      await letGo();
    }
    await o.post('/continue');
    j = await o.until(['done', 'paused']);
    eq([j.phase, j.result && j.result.photos], ['done', 5], 'once it is closed');
    expect(!fs.existsSync(held), 'the old file that was open is still there');
    fs.writeFileSync(path.join(twoDir, 'last.jpg'), jpeg(70));
    await o.c.plan(twoDir);
    await o.c.run({});
    await o.optimize();
    I.whole(o.dir, o.pv, 'at the end');
    await clean(o, 'at the end');
  } finally {
    await o.finish();
  }
}

// Another program holds a file open, so that Windows won't let it be renamed or deleted. → to let it go
async function holdOpen(file) {
  const holder = require('child_process').spawn('powershell', ['-NoProfile', '-Command', `$f=[IO.File]::Open('${file.replace(/'/g, "''")}','Open','Read','Read'); 'open'; [Console]::In.ReadLine() | Out-Null; $f.Close()`], { windowsHide: true });
  const gone = new Promise((ok) => holder.once('exit', ok));
  await new Promise((ok) => holder.stdout.once('data', ok));
  return () => (holder.stdin.end('\n'), gone);
}

// ---------- a new file that is lost or damaged while its photo is being replaced ----------
async function lastLooks() {
  const { createLibrary } = require('../lib/library.cjs');
  const { createKeeper } = require('../lib/keep-engine.cjs');
  const O2 = require('../lib/optimizer.cjs');
  const { createOptimizer } = O2;
  const optimizer = createOptimizer();
  const o = await ready('optlast');
  let L = null;
  try {
    const before = (await D.request(o.s.port, 'GET', '/api/backup.zip')).buf;
    const drive = path.join(o.box, 'Backup drive');
    fs.mkdirSync(drive);
    await o.s.stop();
    // The library and the keeper themselves, to do something at the very moment between two steps.
    L = createLibrary({ dataDir: o.dir });
    await L.open(D.savedFile(o.dir));
    const id = JSON.parse(fs.readFileSync(at(o.pv, `${F.HOME}/folder.json`), 'utf8')).id;
    const pv = { dir: o.pv, id, mark: 'folder.json' };
    const on = (step, fn) => createKeeper({ db: (op, args) => L.call(op, args || {}), optimizer, crash: (s) => { if (s !== step || !fn) return; const once = fn; fn = null; once(); } });
    const items = async () => Object.fromEntries((await L.call('keepFiles', { limit: 200 })).filter((i) => i.file.startsWith('pv/')).map((i) => [i.file.slice(8), i]));
    const newest = () => O.readLog(o.pv).then((r) => r.lines.at(-1));
    const hurt = (f) => { const b = fs.readFileSync(f); b[b.length >> 1] ^= 255; fs.writeFileSync(f, b); };
    const wholeNow = async (what) => { for (const [f, i] of Object.entries(await items())) expect(sha(fs.readFileSync(at(o.pv, `Trip/${f}`))) === i.stored_fp, `${what}: ${f} is not whole`); };

    // Gone, or damaged, right after the old file was set aside: the old one is the photo again, and is done once more.
    for (const [what, fn] of [['gone', (f) => fs.rmSync(f)], ['damaged', hurt]]) {
      let hit = null;
      const last = () => { const b = fs.readFileSync(at(o.pv, O.LOG), 'utf8').trim().split('\n'); return JSON.parse(b.at(-1)); };
      const k = on('aside', () => { hit = last(); fn(at(o.pv, hit.to)); });
      await L.call('keepSet', { key: 'optimizing', value: { from: new Date().toISOString() } });
      await k.optimize({ pv });
      await wholeNow(`${what} at the last moment`);
      eq([Object.keys(await items()).filter((x) => /\.jpe?g$/i.test(x) && x !== 'small.jpg'), fs.existsSync(at(o.pv, hit.from))], [[hit.from.slice(5)], true], `${what} at the last moment: the photo it was`);
      // The name it had stays its own: no other photo gets it, and it may have it back.
      expect((await L.call('importTaken', {})).includes(hit.to), `${what}: its former name is free for another photo`);
      await on('').optimize({ pv });
      eq((await newest()).to, what === 'gone' ? hit.to : hit.to.replace('.avif', ' (2).avif'), `${what}: its name the second time`);
      await wholeNow(`${what}, optimized again`);
      if (what === 'gone') { // the rest is for the second round
        for (const x of (await O.readLog(o.pv)).lines) {
          fs.rmSync(at(o.pv, x.to), { force: true });
          fs.writeFileSync(at(o.pv, x.from), o.files[x.from.slice(5)]);
          await L.call('optimizeRevert', { file: `pv/${x.to}`, was: `pv/${x.from}` });
        }
        // Optimized before the yes, and the full-size one again since: not among those the yes was for.
        const some = Object.values(await items()).find((i) => /one/.test(i.file));
        const all = (await L.call('optimizeFiles', {})).length;
        await L.call('optimizeApply', { rows: [{ from: some.file.slice(3), to: 'Trip/x.avif', fp: 'a'.repeat(64), bytes: 5, was: { fp: some.stored_fp, bytes: some.bytes }, at: '2026-01-01T00:00:00.000Z' }] });
        const { ids, from } = await L.call('optimizeAsk', {}); // (as a yes does)
        await L.call('keepSet', { key: 'optimizing', value: { from }, ids });
        await L.call('optimizeRevert', { file: 'pv/Trip/x.avif', was: some.file });
        eq([(await L.call('optimizeFiles', { before: from })).length, (await L.call('optimizeFiles', {})).length], [all - 1, all], 'a photo that is the full-size one again during a job it wasn’t part of');
        await L.call('keepSet', { key: 'optimizing', value: null });
      }
    }
    // Edited right after its new file got its name, or while that one was looked at: the photo stays the file it is.
    for (const step of ['placed', 'stored', 'drop']) {
      const f = `Trip/edit ${step}.jpg`;
      fs.writeFileSync(at(o.pv, f), jpeg(120));
      const bytes = fs.readFileSync(at(o.pv, f));
      await L.call('write', { by: 'bg', items: [{ id: `Ledit${step}0000000`, kind: 'photo', origin: 'import', file: `pv/${f}`, state: 'stored', bytes: bytes.length, src_size: bytes.length, stored_fp: sha(bytes), src_fp: sha(bytes), w: 1200, h: 800, added_at: new Date().toISOString() }] });
      const r = await on(step, () => fs.writeFileSync(at(o.pv, f), jpeg(121))).optimize({ pv });
      eq([r.photos, r.failed, (await L.call('optimizeNow', { file: `pv/${f}` })).file, fs.readFileSync(at(o.pv, f)).equals(jpeg(121))], [0, 1, `pv/${f}`, true], `edited at ${step}`);
      await L.call('write', { by: 'bg', items: [{ id: `Ledit${step}0000000`, state: 'gone' }] });
      fs.rmSync(at(o.pv, f));
      fs.rmSync(at(o.pv, f.replace('.jpg', '.avif')), { force: true });
    }
    // Half saved by another program at that moment: the new file is all there is of the photo, and is the photo.
    const bytes = jpeg(130);
    const noTable = Buffer.from(bytes); // looks like a JPEG, and doesn't open
    noTable.fill(255, noTable.indexOf(Buffer.from([0xff, 0xc4])) + 5, noTable.indexOf(Buffer.from([0xff, 0xc4])) + 21);
    for (const [n, step, broken] of [[1, 'placed', ''], [2, 'stored', ''], [3, 'aside', ''], [4, 'placed', noTable], [5, 'stored', noTable]]) {
      const f = `Trip/half ${n}.jpg`;
      const id2 = `Lhalf${n}0000000`;
      fs.writeFileSync(at(o.pv, f), bytes);
      await L.call('write', { by: 'bg', items: [{ id: id2, kind: 'photo', origin: 'import', file: `pv/${f}`, state: 'stored', bytes: bytes.length, src_size: bytes.length, stored_fp: sha(bytes), src_fp: sha(bytes), w: 1200, h: 800, added_at: new Date().toISOString() }] });
      const cutShort = () => { const d = at(o.pv, O.DESK); const was = step === 'aside' && fs.readdirSync(d).find((n) => n.endsWith('.was')); fs.writeFileSync(was ? path.join(d, was) : at(o.pv, f), broken); };
      const r = await on(step, cutShort).optimize({ pv });
      const i = (await items())[f.slice(5).replace('.jpg', '.avif')];
      eq([r.photos, r.failed, !!i && sha(fs.readFileSync(at(o.pv, f.replace('.jpg', '.avif')))) === i.stored_fp], [1, 0, true], `half saved at ${step} (${n})`);
      await L.call('write', { by: 'bg', items: [{ id: id2, state: 'gone' }] });
      for (const x of [f, f.replace('.jpg', '.avif')]) fs.rmSync(at(o.pv, x), { force: true });
    }
    // Saved in two goes, or as another file under its name, while the job is at it: the edit is the photo.
    for (const [n, step] of [[1, 'stored'], [2, 'aside']]) {
      const f = `Trip/slowly ${n}.jpg`;
      const id2 = `Lslowly${n}00000`;
      // (With a second part of XMP, for which it would never be optimized. It opens all the same.)
      const plain = jpeg(132);
      const more = Buffer.from('http://ns.adobe.com/xmp/extension/\0' + 'A'.repeat(32) + '\0\0\0\x04\0\0\0\0<x/>', 'latin1');
      const edited = Buffer.concat([plain.subarray(0, 2), Buffer.from([0xff, 0xe1, (more.length + 2) >> 8, (more.length + 2) & 255]), more, plain.subarray(2)]);
      expect(O2.jpegParts(edited).no, 'the made-up edit would be optimized');
      fs.writeFileSync(at(o.pv, f), bytes);
      await L.call('write', { by: 'bg', items: [{ id: id2, kind: 'photo', origin: 'import', file: `pv/${f}`, state: 'stored', bytes: bytes.length, src_size: bytes.length, stored_fp: sha(bytes), src_fp: sha(bytes), w: 1200, h: 800, added_at: new Date().toISOString() }] });
      const save = () => {
        fs.writeFileSync(at(o.pv, f), edited.subarray(0, n === 1 ? 5000 : undefined));
        if (n === 1) setTimeout(() => fs.writeFileSync(at(o.pv, f), edited), 1000);
      };
      const r = await on(step, save).optimize({ pv });
      eq([r.state, r.photos, r.changed, r.failed, (await L.call('optimizeNow', { file: `pv/${f}` })).file, fs.readFileSync(at(o.pv, f)).equals(edited)], ['done', 0, 1, 0, `pv/${f}`, true], `saved ${n === 1 ? 'in two goes' : 'as another file'}`);
      await L.call('write', { by: 'bg', items: [{ id: id2, state: 'gone' }] });
      for (const x of [f, f.replace('.jpg', '.avif')]) fs.rmSync(at(o.pv, x), { force: true });
    }
    // Another program has it to itself from the moment its new file is in use: the job waits. Let go of: it goes on, and
    // what that program saved meanwhile wins.
    for (const [n, ms, edit] of [[1, 1200, false], [2, 1200, true], [3, 6000, false]]) {
      const f = `Trip/alone ${n}.jpg`;
      const id2 = `Lalone${n}000000`;
      const flag = path.join(o.box, `alone${n}`);
      fs.writeFileSync(at(o.pv, f), bytes);
      fs.writeFileSync(`${flag}.jpg`, jpeg(131));
      await L.call('write', { by: 'bg', items: [{ id: id2, kind: 'photo', origin: 'import', file: `pv/${f}`, state: 'stored', bytes: bytes.length, src_size: bytes.length, stored_fp: sha(bytes), src_fp: sha(bytes), w: 1200, h: 800, added_at: new Date().toISOString() }] });
      let closed = null;
      const alone = () => {
        const p = require('child_process').spawn('powershell', ['-NoProfile', '-Command', `$f=[IO.File]::Open('${at(o.pv, f)}','Open','ReadWrite','None'); [IO.File]::WriteAllText('${flag}','x'); Start-Sleep -Milliseconds ${ms}; ${edit ? `$b=[IO.File]::ReadAllBytes('${flag}.jpg'); $f.SetLength(0); $f.Write($b,0,$b.Length);` : ''} $f.Close()`], { windowsHide: true });
        closed = new Promise((ok) => p.once('exit', ok));
        for (const end = Date.now() + 20000; !fs.existsSync(flag) && Date.now() < end; ) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
      };
      let r = await on('stored', alone).optimize({ pv });
      if (n === 3) {
        eq([r.state, r.why, r.photos, fs.existsSync(at(o.pv, f))], ['stopped', 'in-use', 1, true], 'a file that stays open');
        await closed;
        r = await on('').optimize({ pv });
        eq([r.state, r.photos], ['done', 0], 'once it is let go of');
      } else eq([r.state, r.photos, r.changed, r.failed], edit ? ['done', 0, 1, 0] : ['done', 1, 0, 0], `open for a moment${edit ? ', and edited' : ''}`);
      await closed;
      const now = (await L.call('optimizeNow', { file: `pv/${f}` })).file;
      eq([now, fs.existsSync(at(o.pv, f))], [`pv/${edit ? f : f.replace('.jpg', '.avif')}`, edit], `the photo afterwards (${n})`);
      if (edit) expect(fs.readFileSync(at(o.pv, f)).equals(jpeg(131)), 'the edit is lost');
      await L.call('write', { by: 'bg', items: [{ id: id2, state: 'gone' }] });
      for (const x of [f, f.replace('.jpg', '.avif')]) fs.rmSync(at(o.pv, x), { force: true });
    }
    // The rarer moments. put: a stored photo; now(): the file it is, and whether that opens; away: it is gone again.
    const put = async (f, id2, b2 = bytes) => {
      fs.writeFileSync(at(o.pv, f), b2);
      await L.call('write', { by: 'bg', items: [{ id: id2, kind: 'photo', origin: 'import', file: `pv/${f}`, state: 'stored', bytes: b2.length, src_size: b2.length, stored_fp: sha(b2), src_fp: sha(b2), w: 1200, h: 800, added_at: new Date().toISOString() }] });
    };
    const nowIs = async (f) => (await L.call('optimizeNow', { file: `pv/${f}` })).file.slice(3);
    const away = async (f, id2) => {
      await L.call('write', { by: 'bg', items: [{ id: id2, state: 'gone' }] });
      for (const x of [f, f.replace('.jpg', '.avif')]) fs.rmSync(at(o.pv, x), { force: true });
      await L.call('optimizeAt', { at: fs.statSync(at(o.pv, O.LOG)).size });
    };
    const wrap = (readable) => ({ lanes: 1, photo: optimizer.photo, ready: optimizer.ready, wants: optimizer.wants, readable });
    const keeper = (step, fn, opt = optimizer) => createKeeper({ db: (op, args) => L.call(op, args || {}), optimizer: opt, crash: (s) => { if (s !== step || !fn) return; const once = fn; fn = null; once(); } });
    const other = jpeg(133);
    const behind = async () => (await L.call('optimizeAt', {})) < fs.statSync(at(o.pv, O.LOG)).size;
    {
      // Left set aside, and its copy in the backup is another one by now: known, though going on is stopped right after.
      const f = 'Trip/stopped.jpg';
      await put(f, 'Lstopped00000');
      await keeper('aside', () => { throw new Error('cut off'); }).optimize({ pv });
      expect(!fs.existsSync(at(o.pv, f)) && fs.readdirSync(at(o.pv, O.DESK)).some((n) => n.endsWith('.was')), 'the full-size file isn’t set aside');
      const backup = { dir: path.join(o.box, 'Another drive'), id: 'b'.repeat(24), mark: 'mirror.json' };
      for (const [n, b] of [[`${F.HOME}/mirror.json`, JSON.stringify({ id: backup.id })], [f, Buffer.alloc(bytes.length, 7)]]) fs.mkdirSync(path.dirname(at(backup.dir, n)), { recursive: true }), fs.writeFileSync(at(backup.dir, n), b);
      const k = createKeeper({ optimizer, db: async (op, args) => {
        const a = await L.call(op, args || {});
        if (op === 'optimizeRevert') await k.halt('you');
        return a;
      } });
      const r = await k.optimize({ pv, backup });
      eq([r.state, r.why, (r.doubtNames || []).map((x) => x.file), await nowIs(f), fs.readFileSync(at(o.pv, f)).equals(bytes)], ['stopped', 'you', [`pv/${f}`], f, true], 'stopped after it found a copy that differs');
      await away(f, 'Lstopped00000');
    }
    {
      // Edited, and cut short again while the edit was looked at: the new file is the only whole one, and stays.
      const f = 'Trip/cut again.jpg';
      await put(f, 'Lcutagain0000');
      let cut = false;
      const k = keeper('placed', () => fs.writeFileSync(at(o.pv, f), other), wrap(async (b) => {
        const ok = await optimizer.readable(b);
        if (!cut && b.equals(other)) (cut = true), fs.writeFileSync(at(o.pv, f), other.subarray(0, 5000));
        return ok;
      }));
      const r = await k.optimize({ pv });
      eq([cut, r.photos, r.failed, await nowIs(f), fs.existsSync(at(o.pv, f.replace('.jpg', '.avif')))], [true, 1, 0, f.replace('.jpg', '.avif'), true], 'cut short while it was looked at');
      await wholeNow('cut short while it was looked at');
      await away(f, 'Lcutagain0000');
    }
    {
      // Edited while it is set aside, and the full-size one is back under its name: the edit is never written over.
      const f = 'Trip/aside taken.jpg';
      await put(f, 'Lasidetaken00');
      const r = await keeper('aside', () => {
        const d = at(o.pv, O.DESK);
        fs.writeFileSync(path.join(d, fs.readdirSync(d).find((n) => n.endsWith('.was'))), other);
        fs.writeFileSync(at(o.pv, f), bytes);
      }).optimize({ pv });
      eq([r.state, r.photos, r.changed, await nowIs(f), fs.readFileSync(at(o.pv, f)).equals(other)], ['done', 0, 1, f, true], 'an edit set aside whose name was taken');
      await away(f, 'Lasidetaken00');
    }
    {
      // The new file was replaced by somebody while the edit beside it was looked at: theirs is not deleted.
      const f = 'Trip/both edited.jpg';
      await put(f, 'Lbothedited00');
      const theirs = Buffer.from('another program made this');
      let hit = 0;
      const r = await keeper('placed', () => fs.writeFileSync(at(o.pv, f), other), wrap(async (b) => {
        if (b.equals(other) && !hit++) fs.writeFileSync(at(o.pv, f.replace('.jpg', '.avif')), theirs);
        return optimizer.readable(b);
      })).optimize({ pv });
      eq([hit > 0, r.photos, r.changed, await nowIs(f), fs.readFileSync(at(o.pv, f.replace('.jpg', '.avif'))).equals(theirs)], [true, 0, 1, f, true], 'somebody else’s file under the new name');
      await away(f, 'Lbothedited00');
    }
    {
      // The edit opens at one look and is cut short at the next: looked at again, and the new file is the photo.
      const f = 'Trip/twice looked.jpg';
      await put(f, 'Ltwicelooked0');
      let looks = 0;
      const r = await keeper('placed', () => fs.writeFileSync(at(o.pv, f), other), wrap(async (b) => {
        const ok = await optimizer.readable(b);
        if (b.equals(other) && ++looks === 2) fs.writeFileSync(at(o.pv, f), other.subarray(0, 5000));
        return ok;
      })).optimize({ pv });
      eq([looks, r.photos, r.changed, await nowIs(f)], [2, 1, 0, f.replace('.jpg', '.avif')], 'cut short at the second look');
      await wholeNow('cut short at the second look');
      await away(f, 'Ltwicelooked0');
    }
    {
      // Neither opens when the job ends: said, not counted, and the save that ends later is found.
      const f = 'Trip/neither.jpg';
      await put(f, 'Lneither00000');
      const r = await on('stored', () => { fs.writeFileSync(at(o.pv, f), other.subarray(0, 5000)); hurt(at(o.pv, f.replace('.jpg', '.avif'))); }).optimize({ pv });
      eq([r.state, r.photos, r.failed, r.undone.photos, r.undone.was, await behind()], ['done', 0, 1, 1, bytes.length, true], 'neither file opens');
      fs.writeFileSync(at(o.pv, f), other);
      await O.heal({ dir: o.pv, offset: await L.call('optimizeAt', {}), db: (op, args) => L.call(op, args || {}) });
      eq(await nowIs(f), f, 'neither opened, and then the save was finished');
      await away(f, 'Lneither00000');
    }
    {
      // Set aside while it was half saved, and its name was taken: back in its place, the photo is still the new file,
      // and the end of that save is found.
      const f = 'Trip/aside half.jpg';
      await put(f, 'Lasidehalf000');
      const r = await keeper('aside', () => {
        const d = at(o.pv, O.DESK);
        fs.writeFileSync(path.join(d, fs.readdirSync(d).find((n) => n.endsWith('.was'))), other.subarray(0, 5000));
        fs.writeFileSync(at(o.pv, f), bytes);
      }).optimize({ pv });
      eq([r.state, r.photos, r.changed, await nowIs(f), await behind(), fs.statSync(at(o.pv, f)).size], ['done', 1, 0, f.replace('.jpg', '.avif'), true, 5000], 'half an edit set aside whose name was taken');
      fs.writeFileSync(at(o.pv, f), other);
      await O.heal({ dir: o.pv, offset: await L.call('optimizeAt', {}), db: (op, args) => L.call(op, args || {}) });
      eq(await nowIs(f), f, 'half an edit set aside, finished later');
      await away(f, 'Lasidehalf000');
    }
    {
      // Stopped dead while it was set aside, and edited there through a program that still had it open: back in its place.
      const f = 'Trip/aside edited.jpg';
      await put(f, 'Lasideedited0');
      await on('').optimize({ pv });
      const line = (await O.readLog(o.pv)).lines.findLast((x) => x.from === f);
      fs.mkdirSync(at(o.pv, O.DESK), { recursive: true });
      const db3 = (op, args) => L.call(op, args || {});
      const aside = await O.asideFor(o.pv, line);
      fs.writeFileSync(aside, bytes);
      await O.heal({ dir: o.pv, offset: await L.call('optimizeAt', {}), db: db3 });
      eq([await nowIs(f), fs.existsSync(aside)], [f.replace('.jpg', '.avif'), true], 'one set aside that is as it was waits for the job');
      fs.writeFileSync(aside, other);
      await O.heal({ dir: o.pv, offset: await L.call('optimizeAt', {}), db: db3 });
      eq([await nowIs(f), fs.existsSync(aside), fs.readFileSync(at(o.pv, f)).equals(other)], [f, false, true], 'one edited while it was set aside');
      await away(f, 'Lasideedited0');
    }
    // Half saved and held by another program at the very moment the new file got its name: it waits, and the new file
    // is the photo in the end. Never a broken one, with the whole one beside it that nobody knows.
    for (const [n, ms] of [[1, 1200], [2, 7000]]) {
      const f = `Trip/held ${n}.jpg`;
      const id2 = `Lheld${n}0000000`;
      const flag = path.join(o.box, `held${n}`);
      await put(f, id2);
      let closed = null;
      const hold = () => {
        fs.writeFileSync(at(o.pv, f), other.subarray(0, 5000));
        const p = require('child_process').spawn('powershell', ['-NoProfile', '-Command', `$f=[IO.File]::Open('${at(o.pv, f)}','Open','ReadWrite','None'); [IO.File]::WriteAllText('${flag}','x'); Start-Sleep -Milliseconds ${ms}; $f.Close()`], { windowsHide: true });
        closed = new Promise((ok) => p.once('exit', ok));
        for (const end = Date.now() + 20000; !fs.existsSync(flag) && Date.now() < end; ) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
      };
      let r = await keeper('placed', hold).optimize({ pv });
      if (n === 2) {
        eq([r.state, r.why, r.photos, await behind()], ['stopped', 'in-use', 0, true], 'held while it got its name, for long');
        await closed;
        // Also without going on with the job: the library is told of the one that opens.
        await O.heal({ dir: o.pv, offset: await L.call('optimizeAt', {}), db: (op, args) => L.call(op, args || {}) });
        eq([await nowIs(f), await behind()], [f.replace('.jpg', '.avif'), true], 'held for long, looked at later');
        r = await on('').optimize({ pv });
        eq(r.state, 'done', 'once it is let go of');
      } else eq([r.state, r.photos, r.failed], ['done', 1, 0], 'held while it got its name');
      await closed;
      eq(await nowIs(f), f.replace('.jpg', '.avif'), `half saved and held (${n}): the photo`);
      await wholeNow(`half saved and held (${n})`);
      await away(f, id2);
    }
    {
      // A save that takes longer than the job waits: it finishes, stays behind that line, and the edit is found later.
      const f = 'Trip/slow save.jpg';
      await put(f, 'Lslowsave0000');
      const r = await on('stored', () => fs.writeFileSync(at(o.pv, f), other.subarray(0, 5000))).optimize({ pv });
      eq([r.state, r.photos, await behind()], ['done', 1, true], 'a save that isn’t finished when the job is');
      const db2 = (op, args) => L.call(op, args || {});
      await O.heal({ dir: o.pv, offset: await L.call('optimizeAt', {}), db: db2 });
      eq([await nowIs(f), await behind()], [f.replace('.jpg', '.avif'), true], 'while the save isn’t finished');
      fs.writeFileSync(at(o.pv, f), other);
      await O.heal({ dir: o.pv, offset: await L.call('optimizeAt', {}), db: db2 });
      eq(await nowIs(f), f, 'once the save is finished');
      // The library means the new file again, that one is damaged, and the old one was edited: the edit is the photo.
      const line = (await O.readLog(o.pv)).lines.findLast((x) => x.from === f);
      await L.call('optimizeApply', { rows: [line] });
      eq(await nowIs(f), f.replace('.jpg', '.avif'), 'the new file, told again');
      hurt(at(o.pv, line.to));
      await O.heal({ dir: o.pv, offset: line.start, db: db2 });
      eq([await nowIs(f), fs.readFileSync(at(o.pv, f)).equals(other)], [f, true], 'an edit beside a damaged new file');
      await away(f, 'Lslowsave0000');
    }
    // A library from between the two, whose new file is the damaged one: it finds the second.
    const lines = (await O.readLog(o.pv)).lines;
    const second = lines.findLast((x) => / \(2\)/.test(x.to));
    const first = lines.findLast((x) => x.from === second.from && x.to !== second.to);
    const db = (op, args) => L.call(op, args || {});
    const nameOf = async () => (await L.call('optimizeNow', { file: `pv/${second.from}` })).file;
    await L.call('optimizeApply', { rows: [{ ...first, sure: true }] });
    eq(await nameOf(), `pv/${first.to}`, 'the library from between');
    await O.heal({ dir: o.pv, offset: second.start, db });
    eq(await nameOf(), `pv/${second.to}`, 'the library from between, after a look at the log');
    // Neither new file is there for a while: looked for again, and the second one is found.
    await L.call('optimizeApply', { rows: [{ ...first, sure: true }] });
    for (const x of [first, second]) fs.renameSync(at(o.pv, x.to), path.join(o.box, path.basename(x.to)));
    await O.heal({ dir: o.pv, offset: second.start, db });
    eq(await L.call('optimizeAt', {}), second.start, 'how far the log was followed while both are away');
    fs.renameSync(path.join(o.box, path.basename(second.to)), at(o.pv, second.to));
    await O.heal({ dir: o.pv, offset: second.start, db });
    eq([await nameOf(), await L.call('optimizeAt', {})], [`pv/${second.to}`, fs.statSync(at(o.pv, O.LOG)).size], 'the second new file, back');
    // Both are whole: it stays with the last one, however often it looks.
    fs.writeFileSync(at(o.pv, first.to), fs.readFileSync(at(o.pv, second.to)));
    for (let i = 0; i < 3; i++) {
      eq(await O.heal({ dir: o.pv, offset: 0, db }), 0, 'photos told of again');
      eq(await nameOf(), `pv/${second.to}`, 'the photo while both new files are whole');
    }
    fs.renameSync(path.join(o.box, path.basename(first.to)), at(o.pv, first.to));
    // The library means another file of that name than the one that is there: the full-size photo goes only once the
    // library means the one that is, and stays when that one isn't whole.
    const it = Object.values(await items()).find((i) => i.file === `pv/${second.to}`);
    fs.writeFileSync(at(o.pv, second.from), o.files[second.from.slice(5)]);
    await L.call('write', { by: 'bg', items: [{ id: it.id, stored_fp: 'b'.repeat(64) }] });
    const good = fs.readFileSync(at(o.pv, second.to));
    hurt(at(o.pv, second.to));
    await L.call('optimizeAt', { at: 0 });
    await on('').optimize({ pv });
    expect(fs.existsSync(at(o.pv, second.from)), 'a full-size photo went for a file that is not whole');
    fs.writeFileSync(at(o.pv, second.to), good);
    await L.call('optimizeAt', { at: 0 });
    await on('').optimize({ pv });
    eq([fs.existsSync(at(o.pv, second.from)), (await items())[second.to.slice(5)].stored_fp], [false, second.fp], 'the full-size photo, once the library means the new file');
    await wholeNow('after all that');
    await L.close();
    L = null;

    // An older library is put back: of the two new files of that photo it finds the good one.
    const two = (await O.readLog(o.pv)).lines.filter((x) => / \(2\)/.test(x.to)).at(-1);
    const bad = two.to.replace(' (2)', '');
    expect(fs.existsSync(at(o.pv, bad)) && fs.statSync(at(o.pv, bad)).size === two.bytes, 'the damaged file is not there any more');
    await o.start();
    const line = JSON.parse(D.zipFile(before, 'allmylife.json').toString('utf8'));
    const r = JSON.parse((await D.request(o.s.port, 'PUT', '/api/library/restore', { body: D.zipFile(before, 'library.db'), headers: { 'Content-Type': 'application/octet-stream' } })).body);
    await D.putTimeline(o.s.port, { ...line, updatedAt: '2026-12-22T12:00:00.000Z', libraryId: r.libraryId, libRestore: r.mark, libCommits: [] }, String(D.savedFile(o.dir).updatedAt ?? ''));
    await o.keep();
    await waitFor(() => o.library().items.filter((i) => i.opt === 'yes').length === 5, 'the library to find the optimized photos');
    allWhole(o, 'an older library, two new files');

    // The backup has a good first new file and the full-size one, but not the second new file, which the library means.
    await o.post('/mirror', { folder: await o.token(drive) });
    await o.until('done');
    await o.post('/seen');
    fs.rmSync(at(drive, two.to));
    fs.writeFileSync(at(drive, two.from), o.files[two.from.slice(5)]);
    fs.copyFileSync(at(o.pv, two.to), at(drive, bad));
    fs.renameSync(o.pv, `${o.pv} lost`);
    await waitFor(async () => (await o.keep()).folder.state === 'gone', 'the folder to be seen as gone');
    const look = await o.post('/bring/look', { backup: await o.token(drive) });
    const to = path.join(o.box, 'Back');
    fs.mkdirSync(to);
    await o.post('/bring', { backup: await o.token(drive), folder: await o.token(to) });
    const j = await o.until(['done', 'paused']);
    eq([look.missing, j.phase, j.result.lacking, j.result.damaged], [0, 'done', 0, 0], 'brought back without its second new file');
    o.pv = to;
    allWhole(o, 'brought back without its second new file');
    eq(!!o.library().byFile[two.from], true, 'the full-size photo is the photo again');
    expect(!o.s.err(), `the server reported: ${o.s.err().slice(0, 400)}`);
  } finally {
    if (L) await L.close();
    await o.finish();
  }
  // Killed while the old file was set aside, and the new one is then damaged: the old one is back without going on.
  // Killed when both were there, and the old one is then edited: the photo stays that file, and it is said.
  for (const [step, what] of [['aside:2', 'damaged'], ['placed:2', 'edited']]) {
    const x = await ready(`optback-${what}`);
    try {
      await x.s.stop();
      await x.start({ ALLMYLIFE_TEST_CRASH: `keep-${step}` });
      await x.c.api('POST', '/keep/optimize', { anyway: true }).catch(() => {});
      await x.s.dead;
      const last = (await O.readLog(x.pv)).lines.at(-1);
      if (what === 'damaged') fs.writeFileSync(at(x.pv, last.to), fs.readFileSync(at(x.pv, last.to)).fill(1, 900, 1200));
      else fs.writeFileSync(at(x.pv, last.from), jpeg(200));
      await x.start();
      await x.keep();
      if (what === 'damaged') {
        await waitFor(() => x.library().byFile[last.from], 'the photo that was set aside to be back');
        allWhole(x, 'set aside, the new file damaged');
      }
      await x.post('/continue');
      const j = await x.until('done');
      eq([j.result.photos, j.result.changed, j.result.failed], what === 'damaged' ? [5, 0, 0] : [4, 1, 0], `${what} after a kill`);
      if (what === 'edited') expect(x.library().byFile[last.from] && fs.readFileSync(at(x.pv, last.from)).equals(jpeg(200)), 'the edited photo is not in the library any more');
      else allWhole(x, 'set aside, at the end');
    } finally {
      await x.finish();
    }
  }
  // Killed when the library had just been told, and the new file is lost before the next start.
  for (const what of ['gone', 'damaged']) {
    const x = await ready(`optlost-${what}`);
    try {
      await x.s.stop();
      await x.start({ ALLMYLIFE_TEST_CRASH: 'keep-stored:2' });
      await x.c.api('POST', '/keep/optimize', { anyway: true }).catch(() => {});
      await x.s.dead;
      const last = (await O.readLog(x.pv)).lines.at(-1);
      const f = at(x.pv, last.to);
      expect(fs.existsSync(f) && fs.existsSync(at(x.pv, last.from)), 'the kill came at another moment');
      if (what === 'gone') fs.rmSync(f);
      else fs.writeFileSync(f, fs.readFileSync(f).fill(1, 900, 1200));
      await x.start();
      await x.keep();
      await waitFor(() => x.library().byFile[last.from], `the photo whose new file is ${what} to be the full-size one again`);
      allWhole(x, `a new file that is ${what}, before going on`);
      await x.post('/continue');
      const j = await x.until('done');
      eq([j.result.photos, j.result.failed], [5, 0], `a new file that is ${what}`);
      allWhole(x, `a new file that is ${what}, after going on`);
      eq(x.library().items.filter((i) => i.opt === 'yes').length, 5, 'all optimized');
    } finally {
      await x.finish();
    }
  }
}

// ---------- backups, restoring, bringing back, moving ----------
async function restores() {
  const later = Array.from({ length: 40 }, (_, i) => jpeg(60 + i)); // (made first: it takes a while)
  const o = await ready('optrestore');
  try {
    const two = path.join(o.box, 'Two');
    fs.mkdirSync(two);
    later.forEach((b, i) => fs.writeFileSync(path.join(two, `${i}.jpg`), b));
    const restore = async (zip, stamp) => {
      const lib = D.zipFile(zip, 'library.db');
      const line = JSON.parse(D.zipFile(zip, 'allmylife.json').toString('utf8'));
      const r = JSON.parse((await D.request(o.s.port, 'PUT', '/api/library/restore', { body: lib, headers: { 'Content-Type': 'application/octet-stream' } })).body);
      const put = await D.putTimeline(o.s.port, { ...line, updatedAt: stamp, libraryId: r.libraryId, libRestore: r.mark, libCommits: [] }, String(D.savedFile(o.dir).updatedAt ?? ''));
      expect(put.status === 200, `restoring answered ${put.status} ${put.body}`);
    };
    const zipNow = async () => (await D.request(o.s.port, 'GET', '/api/backup.zip')).buf;
    const before = await zipNow();
    // The backup drive has the full-size ones.
    const drive = path.join(o.box, 'Backup drive');
    fs.mkdirSync(drive);
    await o.post('/mirror', { folder: await o.token(drive) });
    await o.until('done');
    await o.post('/seen');
    let j = await o.optimize();
    eq(j.result.photos, 5, 'the photos optimized');
    await o.post('/seen');
    await right(o, 'optimized');
    eq((await o.keep()).mirror.since, 5, 'what the backup lacks after optimizing');
    const after = await zipNow();

    // The library from before put back: every photo is still there, by its new file.
    await restore(before, '2026-12-22T12:00:00.000Z');
    await right(o, 'after an older library was put back');
    eq((await o.keep()).optimize.photos, 1, 'what the older library has left to optimize'); // (the small one, looked at again)
    await clean(o, 'after an older library was put back');
    await o.optimize();
    await o.post('/seen');
    await right(o, 'optimized again');
    // Put back while the photos aren't there: they are looked for again later.
    fs.renameSync(at(o.pv, 'Trip'), path.join(o.box, 'Trip away'));
    await restore(before, '2026-12-22T12:00:30.000Z');
    await o.keep();
    await sleep(500);
    eq(o.library().items.filter((i) => i.opt === 'yes').length, 0, 'photos told of that are not there');
    fs.renameSync(path.join(o.box, 'Trip away'), at(o.pv, 'Trip'));
    await o.s.stop();
    await o.start();
    await o.keep();
    await waitFor(() => o.library().items.filter((i) => i.opt === 'yes').length === 5, 'the photos to be found again');
    await restore(after, '2026-12-22T12:01:00.000Z');
    await right(o, 'after the newer one was put back');

    // The folder is lost: the backup, which has only the full-size ones, is as good.
    const lost = async (n) => {
      fs.renameSync(o.pv, `${o.pv} ${n}`);
      await waitFor(async () => (await o.keep()).folder.state === 'gone', 'the folder to be seen as gone');
    };
    const backTo = async (name) => {
      const l = await o.post('/bring/look', { backup: await o.token(drive) });
      eq(l.missing, 0, `${name}: what the backup lacks`);
      const to = path.join(o.box, name);
      fs.mkdirSync(to);
      await o.post('/bring', { backup: await o.token(drive), folder: await o.token(to) });
      j = await o.until(['done', 'paused']);
      eq([j.phase, j.result.lacking, j.result.damaged], ['done', 0, 0], `${name}: brought back`);
      await o.post('/seen');
      o.pv = to;
    };
    await lost(1);
    await backTo('Back one');
    let l = I.whole(o.dir, o.pv, 'brought back from before');
    eq(Object.keys(l.byFile).sort(), [...SMALLER, ...Object.keys(o.exact)].map((f) => `Trip/${f}`).sort(), 'the full-size photos are the photos again');
    eq(l.byFile['Trip/one.jpg'].opt, null, 'and can be optimized again');
    // A window that still has the optimized one: its change lands on the photo.
    const one = l.byFile['Trip/one.jpg'];
    const stale = await change(o, 'coptback002', [['itemrec', one.id, { kind: 'photo', origin: 'import', file: 'pv/Trip/one.avif', w: one.w, h: one.h, bytes: 5, taken: one.taken, caption: 'Late' }]]);
    expect(stale.ok, `a late change was refused: ${JSON.stringify(stale)}`);
    eq([o.library().byFile['Trip/one.jpg'].caption, o.library().byFile['Trip/one.jpg'].bytes], ['Late', one.bytes], 'the late change');
    await clean(o, 'brought back from before');

    // Optimized again, backed up, lost again: the backup has both, the optimized ones come back, once.
    await o.optimize();
    await o.post('/seen');
    await right(o, 'optimized in the new folder');
    await o.post('/mirror/run');
    j = await o.until('done');
    eq([j.result.failed, (await o.keep()).mirror.since], [0, 0], 'the backup run after optimizing');
    await o.post('/seen');
    expect(fs.existsSync(at(drive, 'Trip/one.jpg')) && fs.existsSync(at(drive, 'Trip/one.avif')), 'the backup lost the full-size photo, or lacks the new one');
    await lost(2);
    await backTo('Back two');
    await right(o, 'brought back after optimizing');
    await clean(o, 'brought back after optimizing');

    // An optimized one is damaged in the backup, which has the full-size one too: that is the photo again.
    const hurt = fs.readFileSync(at(drive, 'Trip/one.avif'));
    hurt[hurt.length >> 1] ^= 255;
    fs.writeFileSync(at(drive, 'Trip/one.avif'), hurt);
    await lost(3);
    await backTo('Back three');
    l = I.whole(o.dir, o.pv, 'brought back with one damaged');
    eq([!!l.byFile['Trip/one.jpg'], !!l.byFile['Trip/four.avif'], l.items.length], [true, true, 8], 'the photo whose optimized file was damaged');
    allWhole(o, 'brought back with one damaged');

    // Moved while it is paused, then continued in the new folder.
    await o.c.plan(two);
    await o.c.run({});
    await o.post('/optimize');
    await waitFor(async () => (((await o.keep()).job || {}).photos || 0) >= 1, 'one photo');
    await o.post('/stop');
    eq((await o.until(['paused', 'done'])).phase, 'paused', 'paused before the move');
    const to = path.join(o.box, 'Moved');
    fs.mkdirSync(to);
    await o.post('/move', { folder: await o.token(to) });
    eq((await o.until(['done', 'paused'])).phase, 'done', 'the move');
    await o.post('/seen');
    await o.refused('/continue', /old folder’s copies/);
    await o.post('/old', { id: (await o.keep()).old.id, remove: true });
    j = await o.until('done');
    eq(j.result.kept || 0, 0, 'old copies that stayed');
    o.pv = to;
    await o.post('/seen');
    await o.post('/continue');
    j = await o.until('done');
    eq(j.result.photos, 41, 'all of them, before and after the move');
    l = I.whole(o.dir, o.pv, 'after the move');
    eq(l.items.filter((i) => i.opt === 'yes').length, 45, 'optimized photos after the move');
    await clean(o, 'after the move');
    expect(!o.s.err(), `the server reported: ${o.s.err().slice(0, 400)}`);
  } finally {
    await o.finish();
  }
}

// ---------- AllMyLife 2.13.1 on a folder with optimized photos ----------
// It has no library: it shows none of these photos, and must neither lose nor change anything of them.
async function older() {
  const o = await ready('optolder');
  try {
    await o.optimize();
    await o.post('/seen');
    const mine = jpeg(90);
    const add = JSON.parse((await D.request(o.s.port, 'PUT', '/api/library/added?name=mine.jpg&modified=1600000000000', { body: mine, headers: { 'Content-Length': mine.length } })).body);
    expect(add.item.file.endsWith('.avif'), `the added photo is ${add.item.file}`);
    const { file, thumb, w, h, bytes } = add.item;
    expect((await change(o, 'coptolder01', [['itemrec', add.item.id, { kind: 'photo', origin: 'memory', file, thumb, w, h, bytes }]])).ok, 'the photo of a memory was refused');
    const line = D.savedFile(o.dir);
    line.events[0].items = [...(line.events[0].items || []), add.item.id];
    expect((await D.putTimeline(o.s.port, { ...line, updatedAt: 'a memory with it' }, line.updatedAt)).status === 200, 'the memory was not saved');
    await o.s.stop();
    const was = [I.tree(o.pv), sha(fs.readFileSync(path.join(o.dir, 'library.db')))];
    // Its server starts, tidies, and saves an edit of its own (from its page, which leaves what it doesn't know).
    const b = await require('./browser.cjs').open({ dataDir: o.dir, root: D.oldRelease() });
    try {
      await b.waitFor('window.__allmylifeUndo && __allmylifeUndo.data().events.length > 0', 15000);
      await b.ev(`__allmylifeUndo.change((d) => { d.events[0].title = 'Renamed in 2.13.1'; }, 'Edit in 2.13.1'); 1`);
      await waitFor(() => D.savedFile(o.dir).events[0].title === 'Renamed in 2.13.1', '2.13.1 to save');
      expect(!b.errors.length, `2.13.1 reported errors: ${b.errors.join(' | ').slice(0, 300)}`);
    } finally {
      await b.close();
    }
    eq([I.tree(o.pv), sha(fs.readFileSync(path.join(o.dir, 'library.db')))], was, 'the photos and the library after 2.13.1');
    expect(D.savedFile(o.dir).events[0].items.includes(add.item.id), '2.13.1 dropped the photo from its memory');
    await o.start();
    eq(o.library().items.length, 9, 'the photos after 2.13.1');
    await clean(o, 'after 2.13.1');
    const got = await D.request(o.s.port, 'GET', `/${file.split('/').map(encodeURIComponent).join('/')}`);
    eq([got.status, got.buf.length], [200, bytes], 'the photo of the memory after 2.13.1');
  } finally {
    await o.finish();
  }
}

// ---------- the card in Settings, pressed like a person ----------
async function settings({ shots } = {}) {
  const K = require('./library-keep.cjs');
  const o = await ready('optsettings', { more: 14, big: true });
  let p;
  try {
    const open = async (dark, width = 1280, height = 860) => {
      if (p) await p.b.close();
      p = await K.pageOn(o, { dark, width, height });
      p.to = (w, h) => p.b.cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
      p.shot = async (name, sel = '[data-keep-cards]') => {
        if (!shots) return;
        await p.b.ev(`(() => { const x = document.querySelector(${JSON.stringify(sel)}); x && x.scrollIntoView({ block: 'center' }); })(), 1`);
        await sleep(300);
        await p.b.shot(path.join(shots, `optset-${name}${dark ? '-dark' : ''}.png`));
      };
    };
    // There is no backup of these: Continue says so every time, and only goes on when that is pressed.
    const goOn = async () => {
      await p.press('goOn');
      await p.asks(/Go on optimizing\? .*There’s no backup of these photos yet.*Continue anyway/, 'the question before going on without a backup');
      await p.h.press('#modalCard [data-yes]');
    };
    await open(false);
    await p.settings();
    await p.says(/Optimize photos already in AllMyLife 20 photos could take about \d+ MB instead of \d+ MB They look almost the same\. The full-size files in AllMyLife are replaced; videos stay as they are\./, 'what can be optimized');
    await p.shot('first');
    await p.to(520, 760);
    await p.shot('first-narrow');
    await p.to(1280, 860);
    // It asks first; Cancel does nothing.
    await p.press('optimize');
    const said = await p.asks(/Optimize 20 photos\? .*then deletes the full-size one.*about \d+ MB is freed.*can’t be undone.*no backup of these photos/, 'the question');
    expect((await p.b.ev(`document.activeElement.innerText`)) === 'Cancel', `“${said}” has the wrong button ready`);
    await p.shot('ask', '#modalCard');
    await p.to(520, 700);
    await p.shot('ask-narrow', '#modalCard');
    await p.to(1280, 860);
    await p.h.press('#modalCard [data-close]');
    await p.says(/Optimize photos already/, 'back in Settings');
    eq((await o.keep()).job, null, 'a job after Cancel');
    // Yes: how far it is; Settings may be closed; a pause.
    fs.writeFileSync(o.full, 'slow:120');
    await p.press('optimize');
    await p.asks(/Optimize 20 photos/, 'the question again');
    await p.h.press('#modalCard [data-yes]');
    await p.says(/Optimizing your photos \d+ of 20 photos/, 'how far it is');
    await waitFor(async () => (((await o.keep()).job || {}).photos || 0) >= 3, 'three photos', 60000);
    await p.shot('running');
    await p.press('stop');
    await p.says(/Optimizing your photos: paused \d+ photos? optimized: under 1 MB instead of \d MB \d+ photos still to do\. Continue/, 'the pause');
    await p.shot('paused');
    // The photos still show in the window that was open all along, by the names it knows.
    const px = await p.b.ev(`new Promise((ok) => { const i = new Image(); i.onload = () => ok(i.naturalWidth); i.onerror = () => ok('no picture'); i.src = LLLibImport.url('pv/Trip/one.jpg'); })`);
    eq(px, 800, 'an optimized photo by its old name');
    // A full drive.
    fs.writeFileSync(o.full, 'tmp:1');
    await goOn();
    await p.says(/The drive is full Free some space/, 'the drive is full');
    await p.shot('full');
    // Closed and opened again (now in the dark): it waits, and says so once.
    fs.rmSync(o.full);
    await p.b.close();
    p = null;
    await o.s.stop();
    await o.start();
    await open(true);
    await waitFor(async () => /Optimizing your photos isn’t finished/.test(await p.h.text('body')), 'the message at the start');
    await p.settings();
    await p.says(/paused when AllMyLife closed/, 'how it waits');
    await p.shot('closed');
    await p.press('optimizeEnd');
    await p.asks(/Stop optimizing\? .*stay so/, 'the question before stopping');
    await p.shot('stop', '#modalCard');
    await p.h.press('#modalCard [data-close]');
    // One isn't as it was stored: the end says so.
    const left = o.library().items.find((i) => /more 13/.test(i.file));
    expect(left && left.file.endsWith('.jpg'), 'nothing left to damage');
    fs.writeFileSync(at(o.pv, left.file.slice(3)), 'not a photo any more');
    await goOn();
    await p.says(/Optimizing has finished 18 photos optimized: \d+ MB instead of \d+ MB\. 1 photo stayed as it was: .* 1 photo isn’t as it was stored, so it was left alone/, 'the end');
    await p.shot('done');
    expect(!(await p.b.ev(`!!document.querySelector('[data-keep-cards] [data-k="optimize"]')`)), 'it offers to optimize a photo it would leave alone');
    fs.writeFileSync(at(o.pv, left.file.slice(3)), o.files['more 13.jpg']);
    // With Settings closed: a message says how it ended, and nothing is left on the card but what it did.
    await p.b.key('Escape');
    await waitFor(async () => (await o.keep()).job === null, 'the result to be let go');
    await p.settings();
    await p.press('optimize');
    await p.asks(/Optimize 1 photo\?/, 'the question for one');
    await p.shot('ask', '#modalCard');
    // It is open in another program: the card says what to do, and goes on once it is closed.
    const letGo = await holdOpen(at(o.pv, left.file.slice(3)));
    try {
      await p.h.press('#modalCard [data-yes]');
      await p.says(/open in another program .*Close the other program, then continue\. 1 photo optimized/, 'a file that is open');
      await p.shot('inuse');
      await p.press('optimizeEnd');
      await p.asks(/Stop optimizing\? .*open in another program stay in your folder/, 'the question before stopping then');
      await p.shot('stopinuse', '#modalCard');
      await p.h.press('#modalCard [data-close]');
    } finally {
      await letGo();
    }
    await goOn();
    await p.says(/Your photos are optimized 1 photo optimized/, 'all of them');
    await p.shot('all');
    await p.b.key('Escape');
    await waitFor(async () => (await o.keep()).job === null, 'the result to be let go');
    await p.settings();
    expect(!/optimize/i.test(await p.cards()), `a card is left: ${await p.cards()}`);
    expect(!p.b.errors.length && !o.s.err(), `errors: ${p.b.errors.join(' | ').slice(0, 300)} ${o.s.err().slice(0, 300)}`);
  } finally {
    if (p) await p.b.close();
    await o.finish();
  }
}

// ---------- the full-size photos in the backup, deleted once the person says so ----------
async function trims({ shots } = {}) {
  const K = require('./library-keep.cjs');
  const o = await ready('opttrim', { more: 3 });
  let p = null;
  try {
    const zip = (await D.request(o.s.port, 'GET', '/api/backup.zip')).buf; // a library from before, for later
    const drive = path.join(o.box, 'Backup drive');
    fs.mkdirSync(drive);
    const inIt = (f) => fs.existsSync(at(drive, `Trip/${f}`));
    const seen = () => waitFor(async () => { const m = (await o.keep('?compare=1')).mirror; return m.missing && { ...m.missing, id: m.id, dir: m.dir }; }, 'the look at the backup', 20000);
    const full = async () => { const m = await seen(); return [m.full, m.fullBytes]; };
    const asked = async () => { const { id, dir, key } = await seen(); return { id, dir, key }; };
    const backUp = async () => { await o.post('/mirror/run'); await o.until('done'); await o.post('/seen'); };
    const trim = async (q) => { await o.post('/mirror/trim', q || await asked()); const j = await o.until(['done', 'stopped']); await o.post('/seen'); return j; };
    await o.refused('/mirror/trim', /no backup/);
    await o.post('/mirror', { folder: await o.token(drive) });
    await o.until('done');
    await o.post('/seen');
    eq(await full(), [0, 0], 'full-size photos to delete before optimizing');
    const early = await asked();
    await o.optimize();
    await o.post('/seen');
    // The backup doesn't have the optimized ones yet: nothing in it can go.
    eq(await full(), [0, 0], 'full-size photos to delete before the backup has the optimized ones');
    eq((await trim()).result.deleted, 0, 'deleted while the backup lacks the optimized ones');
    expect(Object.keys(o.files).every(inIt), 'a full-size photo went while its optimized one was not in the backup');
    await backUp();
    const names = Object.keys(o.files);
    eq(await full(), [8, names.reduce((n, f) => n + o.files[f].length, 0)], 'full-size photos to delete');

    // A yes for another backup, or for other photos than those that were shown.
    await o.refused('/mirror/trim', /changed in another window/, { ...(await asked()), id: 'another' });
    await o.refused('/mirror/trim', /changed in another window/, { ...(await asked()), dir: `${drive} two` });
    const late = await trim(early);
    eq([late.phase, late.why, names.every(inIt)], ['stopped', 'asked', true], 'a yes for other photos');
    // A line of the backup's log that isn't the library's story counts for nothing.
    const log = at(drive, O.LOG);
    const lines = fs.readFileSync(log);
    const one = JSON.parse(lines.toString().split('\n')[0]);
    const clip = o.exact['clip.mp4'];
    fs.appendFileSync(log, `${JSON.stringify({ ...one, from: 'Trip/clip.mp4', was: { fp: sha(clip), bytes: clip.length } })}\n`);
    await sleep(1200);
    await trim(early); // (looked at again)
    eq((await full())[0], 8, 'full-size photos to delete with a strange line in the log');
    fs.writeFileSync(log, lines);

    // Damaged in the backup, damaged here, and another file under a full-size photo's name: those stay.
    const flip = (file) => { const b = fs.readFileSync(file); const t = fs.statSync(file); b[b.length >> 1] ^= 255; fs.writeFileSync(file, b); fs.utimesSync(file, t.atime, t.mtime); };
    // (c: the last one in the log. They are deleted in its order, which is the order they were optimized in, and both kills
    // below have to meet a photo that goes, not the one that stays.)
    const [a, b] = ['one.jpg', 'Sub/two.JPEG'];
    const order = lines.toString().trim().split('\n').map((l) => String(JSON.parse(l).from).slice('Trip/'.length));
    const c = order.filter((f) => names.includes(f) && ![a, b].includes(f)).at(-1);
    const bad = [at(drive, `Trip/${renamed(a)}`), at(o.pv, `Trip/${renamed(b)}`), at(drive, `Trip/${c}`)];
    bad.forEach(flip);
    const pvThen = JSON.stringify(I.tree(o.pv));

    // Killed in the middle: one is gone, the rest is as it was, and nothing goes on by itself.
    await o.s.stop();
    await o.start({ ALLMYLIFE_TEST_CRASH: 'keep-trim:2' });
    await o.post('/mirror/trim', await asked());
    await o.s.dead;
    await o.start();
    await o.keep();
    await sleep(500);
    eq([(await o.keep()).job, names.filter((f) => !inIt(f)).length], [null, 1], 'after a kill');
    // Killed while one was set aside: the next backup puts it back under its name.
    await o.s.stop();
    await o.start({ ALLMYLIFE_TEST_CRASH: 'keep-trim-aside:1' });
    await o.post('/mirror/trim', await asked());
    await o.s.dead;
    await o.start();
    eq(fs.readdirSync(at(drive, O.DESK)).length, 1, 'files set aside after a kill');
    const damaged = bad.map((x) => fs.readFileSync(x));
    await backUp();
    eq([names.filter((f) => !inIt(f)).length, fs.readdirSync(at(drive, O.DESK)).length], [1, 0], 'put back by the next backup');
    bad.forEach((x, i) => expect(fs.readFileSync(x).equals(damaged[i]), `the backup changed ${x}`));
    // The backup's drive isn't there.
    const yes = await asked();
    fs.renameSync(drive, `${drive} away`);
    await o.refused('/mirror/trim', /can’t be reached/, yes);
    fs.renameSync(`${drive} away`, drive);
    const j = await trim();
    eq([j.phase, j.result.deleted, j.result.kept, j.result.names.map((x) => `${x.rel} ${x.why}`).sort()], ['done', 4, 3, [`Trip/${b} optimized`, `Trip/${a} optimized`, `Trip/${c} different`].sort()], 'the full-size photos deleted');
    eq(names.filter(inIt).sort(), [a, b, c].sort(), 'the full-size photos that stay in the backup');
    expect(names.every((f) => inIt(renamed(f))) && Object.entries(o.exact).every(([f, x]) => fs.readFileSync(at(drive, `Trip/${f}`)).equals(x)), 'something else went from the backup');
    eq(JSON.stringify(I.tree(o.pv)), pvThen, 'Photos and Videos');
    bad.forEach(flip); // whole again

    // On the card, like a person: what it says, the question, Cancel, yes, and how it went.
    for (const dark of [false, true]) {
      if (p) await p.b.close();
      p = await K.pageOn(o, { dark, width: 1280, height: 860 });
      const shot = async (name, sel = '[data-backup-row]') => {
        if (!shots) return;
        await p.b.ev(`(() => { const x = document.querySelector(${JSON.stringify(sel)}); x && x.scrollIntoView({ block: 'center' }); })(), 1`);
        await sleep(300);
        await p.b.shot(path.join(shots, `opttrim-${name}${dark ? '-dark' : ''}.png`));
      };
      await p.settings();
      await p.says(/It still has 3 full-size photos \(\d+ MB\) that you’ve since optimized\. Delete the full-size ones…/, 'what the card offers');
      await shot('card');
      await p.press('mirrorTrim');
      const said = await p.asks(/Delete 3 full-size photos from the backup\? .*undamaged, here and in the backup.*can’t be undone/, 'the question');
      expect((await p.b.ev('document.activeElement.innerText')) === 'Cancel', `“${said}” has the wrong button ready`);
      await shot('ask', '#modalCard');
      if (!dark) {
        await p.b.cdp('Emulation.setDeviceMetricsOverride', { width: 520, height: 700, deviceScaleFactor: 1, mobile: false });
        await shot('ask-narrow', '#modalCard');
      }
      await p.h.press('#modalCard [data-close]');
      await p.says(/3 full-size photos/, 'after Cancel');
      if (!dark) await shot('card-narrow');
      expect([a, b, c].every(inIt), 'Cancel deleted something');
    }
    flip(bad[0]);
    await p.press('mirrorTrim');
    await p.h.press('#modalCard [data-yes]');
    await p.says(/2 full-size photos deleted, \d+ MB freed\. 1 full-size photo stays in the backup: AllMyLife couldn’t confirm that it’s safe to delete/, 'how it went');
    if (shots) {
      await p.b.ev("document.querySelector('[data-backup-row]').scrollIntoView({ block: 'center' }), 1");
      await sleep(300);
      await p.b.shot(path.join(shots, 'opttrim-done-dark.png'));
    }
    flip(bad[0]);
    expect(!p.b.errors.length, `errors: ${p.b.errors.join(' | ').slice(0, 300)}`);
    await p.b.close();
    p = null;
    await o.post('/seen');
    eq((await trim()).result.deleted, 1, 'the last one');
    expect(!names.some(inIt) && !fs.existsSync(at(drive, O.DESK)), 'a full-size photo is left');
    await backUp();
    eq([await full(), names.some(inIt)], [[0, 0], false], 'after another backup');

    // The folder is lost, and the library put back is from before the photos were optimized: the backup still has them all.
    const lib = D.zipFile(zip, 'library.db');
    const line = JSON.parse(D.zipFile(zip, 'allmylife.json').toString('utf8'));
    const r = JSON.parse((await D.request(o.s.port, 'PUT', '/api/library/restore', { body: lib, headers: { 'Content-Type': 'application/octet-stream' } })).body);
    fs.renameSync(o.pv, `${o.pv} lost`);
    const put = await D.putTimeline(o.s.port, { ...line, updatedAt: '2026-12-22T12:00:00.000Z', libraryId: r.libraryId, libRestore: r.mark, libCommits: [] }, String(D.savedFile(o.dir).updatedAt ?? ''));
    expect(put.status === 200, `restoring answered ${put.status} ${put.body}`);
    await waitFor(async () => (await o.keep()).folder.state === 'gone', 'the folder to be seen as gone');
    eq((await o.post('/bring/look', { backup: await o.token(drive) })).missing, 0, 'what the backup lacks for the older library');
    const to = path.join(o.box, 'Back');
    fs.mkdirSync(to);
    await o.post('/bring', { backup: await o.token(drive), folder: await o.token(to) });
    const back = await o.until(['done', 'paused']);
    eq([back.phase, back.result.lacking, back.result.damaged], ['done', 0, 0], 'brought back');
    await o.post('/seen');
    o.pv = to;
    await waitFor(async () => (await o.keep(), o.library().items.filter((i) => i.opt === 'yes').length === 8), 'the older library to know the optimized photos');
    await right(o, 'brought back from a backup without the full-size photos');
    await clean(o, 'brought back from a backup without the full-size photos');

    // Optimized twice, and the backup has only the first new file, while the library, which read the whole log, means the
    // second: brought back, the first is the photo again.
    const l0 = o.library().byFile['Trip/five.avif'];
    await backUp();
    await o.s.stop();
    const first = fs.readFileSync(at(drive, 'Trip/five.avif'));
    const x2 = { from: 'Trip/five.jpg', to: 'Trip/five (2).avif', fp: sha(Buffer.from('second')), bytes: 6, was: { fp: l0.src_fp, bytes: l0.src_size }, at: '2026-12-22T13:00:00.000Z' };
    fs.appendFileSync(at(drive, O.LOG), `${JSON.stringify(x2)}\n`);
    const { DatabaseSync } = require('node:sqlite');
    const base = new DatabaseSync(path.join(o.dir, 'library.db'));
    base.prepare('UPDATE items SET file = ?, stored_fp = ?, bytes = ? WHERE id = ?').run(`pv/${x2.to}`, x2.fp, x2.bytes, l0.id);
    base.prepare("UPDATE meta SET value = ? WHERE key = 'pvOpt'").run(String(fs.statSync(at(drive, O.LOG)).size));
    base.close();
    fs.renameSync(o.pv, `${o.pv} lost`);
    await o.start();
    eq((await o.post('/bring/look', { backup: await o.token(drive) })).missing, 0, 'what the backup lacks of one optimized twice');
    const to2 = path.join(o.box, 'Back two');
    fs.mkdirSync(to2);
    await o.post('/bring', { backup: await o.token(drive), folder: await o.token(to2) });
    const back2 = await o.until(['done', 'paused']);
    eq([back2.phase, back2.result.lacking, back2.result.damaged], ['done', 0, 0], 'one optimized twice, brought back');
    await o.post('/seen');
    o.pv = to2;
    const l2 = o.library().items.find((i) => i.id === l0.id);
    eq([l2.file, l2.stored_fp, l2.bytes], ['pv/Trip/five.avif', sha(first), first.length], 'the photo that was optimized twice');
    allWhole(o, 'one optimized twice, brought back');
    expect(!o.s.err(), `the server reported: ${o.s.err().slice(0, 400)}`);
  } finally {
    if (p) await p.b.close();
    await o.finish();
  }
}

// The yes was given because the backup has them all: each full-size photo is compared with its copy there before it goes.
async function backed({ shots } = {}) {
  const K = require('./library-keep.cjs');
  const run = async (o, what, body = {}) => { await o.post(what, body); const j = await o.until(['done', 'paused', 'stopped']); return j; };
  const store = async (o) => {
    const drive = path.join(o.box, 'Backup drive');
    fs.mkdirSync(drive);
    eq((await run(o, '/mirror', { folder: await o.token(drive) })).result.failed, 0, 'the backup');
    await o.post('/seen');
    return drive;
  };
  const NOT = /isn’t as it was a moment ago/;
  // Damaged in the backup, its size and date the same.
  const spoil = (copy) => {
    const st = fs.statSync(copy);
    const bad = fs.readFileSync(copy);
    bad[bad.length >> 1] ^= 255;
    fs.writeFileSync(copy, bad);
    fs.utimesSync(copy, st.atime, st.mtime);
    return bad;
  };
  const o = await ready('optbacked');
  let p = null;
  try {
    const drive = await store(o);
    // Thousands are known already whose copy is another one: this one is remembered too (below).
    await o.s.stop();
    const { DatabaseSync } = require('node:sqlite');
    const base = new DatabaseSync(path.join(o.dir, 'library.db'));
    const known = JSON.parse(base.prepare("SELECT value FROM meta WHERE key = 'mirror'").get().value);
    base.prepare("UPDATE meta SET value = ? WHERE key = 'mirror'").run(JSON.stringify({ ...known, doubt: Array.from({ length: 5000 }, (_, i) => `pv/Gone/${i}.jpg`) }));
    base.close();
    await o.start();
    const [here, copy] = [at(o.pv, 'Trip/one.jpg'), at(drive, 'Trip/one.jpg')];
    const bad = spoil(copy);
    let j = await run(o, '/optimize');
    eq([j.phase, j.result.photos, j.result.doubt, (j.result.doubtNames || []).map((x) => x.file)], ['done', 4, 1, ['pv/Trip/one.jpg']], 'one of which the backup has another file');
    expect(fs.existsSync(here) && fs.readFileSync(here).equals(o.files['one.jpg']), 'the only good full-size photo went');
    for (const dark of [false, true]) {
      if (p) await p.b.close();
      p = await K.pageOn(o, { dark });
      await p.settings();
      await p.says(/1 photo stays full-size, because its copy in the backup isn’t the same\. Back up again, then optimize it\..*1 photo can still be optimized/, 'what the card says of it');
      if (shots) await p.b.ev(`document.querySelector('[data-keep="optimize"]').scrollIntoView({ block: 'center' }), 1`), await sleep(300), await p.b.shot(path.join(shots, `optbacked${dark ? '-dark' : ''}.png`));
    }
    expect(!p.b.errors.length, `errors: ${p.b.errors.join(' | ').slice(0, 300)}`);
    await p.b.close();
    p = null;
    // Known from now on: not backed up, until the next backup has looked inside it.
    await o.refused('/optimize', NOT, {});
    j = await run(o, '/mirror/run');
    eq([j.result.failed, j.result.aside, fs.readFileSync(copy).equals(o.files['one.jpg']), fs.readFileSync(at(drive, 'Trip/one (older copy).jpg')).equals(bad)], [0, 1, true, true], 'the backup put right');
    await o.post('/seen');
    j = await run(o, '/optimize');
    eq([j.result.photos, j.result.doubt], [1, 0], 'once the backup has it');
    await right(o, 'optimized with a backup');
    expect(!o.s.err(), `the server reported: ${o.s.err().slice(0, 300)}`);
  } finally {
    if (p) await p.b.close();
    await o.finish();
  }
  // Killed before the full-size file went, and its copy in the backup is damaged since: going on doesn't delete it.
  for (const step of ['placed', 'stored', 'aside']) {
    const k = await ready(`optbacked-${step}`);
    try {
      const drive = await store(k);
      await k.s.stop();
      await k.start({ ALLMYLIFE_TEST_CRASH: `keep-${step}` });
      await k.c.api('POST', '/keep/optimize', {}).catch(() => {});
      await Promise.race([k.s.dead, sleep(40000).then(() => Promise.reject(new Error('the kill never came')))]);
      const { from } = JSON.parse(fs.readFileSync(at(k.pv, O.LOG), 'utf8').trim().split('\n').pop());
      spoil(at(drive, from));
      await k.start();
      let j = await run(k, '/continue');
      eq([j.phase, j.result.photos, j.result.doubt, j.result.doubtNames.map((x) => x.file)], ['done', 4, 1, [`pv/${from}`]], 'going on');
      const it = k.library().byFile[from];
      expect(it && !it.opt && fs.readFileSync(at(k.pv, from)).equals(k.files[from.slice(5)]) && !fs.existsSync(at(k.pv, renamed(from))), 'the only good full-size photo went, or isn’t the photo any more');
      allWhole(k, 'after going on');
      await k.post('/seen');
      await run(k, '/mirror/run');
      await k.post('/seen');
      j = await run(k, '/optimize');
      eq([j.result.photos, j.result.doubt], [1, 0], 'once the backup has it');
      await right(k, 'after the next backup');
      expect(!k.s.err(), `the server reported: ${k.s.err().slice(0, 300)}`);
    } catch (err) {
      throw new Error(`killed at ${step}: ${err.message}`);
    } finally {
      await k.finish();
    }
  }
  // The backup's drive goes in the middle of it: it waits, and goes on when the drive is back.
  const q = await ready('optbackedaway', { more: 10 });
  try {
    const drive = await store(q);
    fs.writeFileSync(q.full, 'slow:120');
    await q.post('/optimize', {});
    await waitFor(async () => ((await q.keep()).job || {}).photos >= 1, 'the first photo');
    // (A file that is being read there holds its folder for a moment.)
    await waitFor(() => { try { fs.renameSync(drive, `${drive} away`); return true; } catch { return false; } }, 'the drive to go');
    let j = await q.until(['done', 'paused']);
    eq([j.phase, j.why], ['paused', 'backup-gone'], 'the backup went meanwhile');
    fs.rmSync(q.full);
    allWhole(q, 'after the backup went');
    await q.refused('/continue', NOT, {});
    fs.renameSync(`${drive} away`, drive);
    j = await run(q, '/continue');
    eq([j.phase, j.result.doubt], ['done', 0], 'going on with the backup there');
    await right(q, 'after going on');
    expect(!q.s.err(), `the server reported: ${q.s.err().slice(0, 300)}`);
  } finally {
    await q.finish();
  }
}

module.exports = { ready, scans, backed, change, jpeg, trims, library, kills, lastLooks, restores, older, settings };
