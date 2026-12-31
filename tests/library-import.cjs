/*
 * Importing photos and videos (docs/plans/photo-library-foundations.md, section E and test 10; lib/imports.cjs).
 * Every check uses a temp data folder, a made-up archive (tools/make-photo-archive.cjs) and a temp Photos and
 * Videos folder; the import's process runs as an ordinary Node one (lib/import-host.cjs), except in implooks.
 *   npm test -- --only impfolder   the folder's rules: suggestions, OneDrive, overlaps, names, another drive letter
 *   npm test -- --only impflow     an archive end to end, the same again, a renamed file, Remove this import
 *   npm test -- --only implist     several folders, taking one off, leaving subfolders out: the numbers and what is copied
 *   npm test -- --only impcrash    10. a kill at each step of the journal, then continue: nothing twice, nothing lost
 *   npm test -- --only imppause    pause, continue, cancel (keep, remove), a source or folder that goes away
 *   npm test -- --only impbackup   the backup and its restore, Undo beside an import, emptying Recently deleted
 *   npm test -- --only impempty    imported pictures emptied for good: a normal one, one behind a junction, the drive away
 *   npm test -- --only impremove   Remove this import: its albums come back with a Restore, an Undo, or the folder again
 *   npm test -- --only impguard    what a review found: links in the folder, half a plan, two at once, a restore meanwhile
 *   npm test -- --only impaudit    what an audit found: a paused import removed, what the question showed, dates of names, odd folders
 *   npm test -- --only implooks    the desktop app: picking, small pictures, the playback check, closing meanwhile
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const D = require('./library-db.cjs');
const A = require('../tools/make-photo-archive.cjs');
const F = require('../lib/pvfolder.cjs');
const { expect, waitFor, tmpDir, rm } = D;

const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const eq = (a, b, what) => expect(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)} instead of ${JSON.stringify(b)}`);
// Every file under a folder: { relative path: its time and fingerprint } (links are not followed).
function tree(dir, skip = () => false) {
  const out = {};
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isSymbolicLink() || skip(r)) continue;
      if (e.isDirectory()) walk(path.join(d, e.name), r);
      else out[r] = `${fs.statSync(path.join(d, e.name)).mtimeMs}:${sha(path.join(d, e.name))}`;
    }
  };
  if (fs.existsSync(dir)) walk(dir, '');
  return out;
}
const pvFiles = (pv) => Object.keys(tree(pv, (r) => r === F.HOME)).sort();
// The import, as the drawer drives it.
function client(port) {
  const api = async (method, p, body) => {
    const r = await D.request(port, method, `/api/library${p}`, body === undefined ? {} : { body: JSON.stringify(body) });
    let json = null;
    try {
      json = JSON.parse(r.body);
    } catch {}
    return { status: r.status, json };
  };
  const ok = async (method, p, body) => {
    const r = await api(method, p, body);
    expect(r.status === 200, `${method} ${p} answered ${r.status} ${JSON.stringify(r.json)}`);
    return r.json;
  };
  const c = {
    api,
    ok,
    offer: async (args) => (await D.testOp(port, 'offer', args)).token,
    status: () => ok('GET', '/import'),
    async phase(want, ms = 60000) {
      let last = null;
      const s = await waitFor(async () => {
        last = await c.status();
        return ([].concat(want).includes(last.job ? last.job.phase : null) || (last.job && last.job.phase === 'error')) && last;
      }, `the import to be ${want}`, ms).catch((err) => { throw new Error(`${err.message}; it is ${JSON.stringify(last)}`); });
      expect(!s.job || s.job.phase !== 'error', `the import says ${s.job && s.job.message}`);
      return s;
    },
    async folder(dir) {
      return ok('POST', '/folder', { folder: await c.offer({ dir }) });
    },
    async plan(...paths) {
      await ok('POST', '/import/scan', { source: await c.offer({ paths }) });
      await c.phase('planned');
      return ok('GET', '/import/plan');
    },
    async run(options, want = 'done') {
      const { id } = await ok('POST', '/import/start', { options });
      return { id, ...(await c.phase(want)).job };
    },
  };
  return c;
}
// The library as this file needs it: imported items by file, albums by path, the journal.
function library(dir) {
  const db = D.readDb(dir);
  const { DatabaseSync } = require('node:sqlite');
  const raw = new DatabaseSync(path.join(dir, 'library.db'), { readOnly: true });
  raw.exec('PRAGMA busy_timeout = 3000');
  const journal = raw.prepare("SELECT * FROM journal WHERE import_id != 'empty'").all();
  const imports = raw.prepare('SELECT * FROM imports').all();
  raw.close();
  const items = Object.values(db.items).filter((i) => String(i.file).startsWith('pv/') && !i.absent && i.state !== 'gone');
  const nameOf = (id) => (db.albums[id] ? `${db.albums[id].parent_id ? `${nameOf(db.albums[id].parent_id)}/` : ''}${db.albums[id].name}` : '?');
  const albums = Object.values(db.albums).filter((a) => !a.absent && !a.deleted_at).map((a) => nameOf(a.id)).sort();
  return { db, items, live: items.filter((i) => !i.deleted_at), byFile: Object.fromEntries(items.map((i) => [i.file.slice(3), i])), albums, nameOf, journal, imports };
}
// Everything the library and the folder must agree on after any import, stopped or not.
function whole(dir, pv, what) {
  const l = library(dir);
  eq(l.items.map((i) => i.file.slice(3)).sort(), pvFiles(pv), `${what}: the library and the folder don't hold the same files`);
  expect(!Object.keys(tree(pv)).some((f) => f.endsWith(F.TMP_END)), `${what}: a half-written copy was left`);
  const prints = l.items.map((i) => i.stored_fp);
  expect(new Set(prints).size === prints.length, `${what}: a file is in the library twice`);
  for (const i of l.items) {
    const file = path.join(pv, ...i.file.slice(3).split('/'));
    const optimized = i.opt === 'yes'; // (tests/optimize.cjs)
    expect(sha(file) === i.stored_fp && (i.src_fp !== i.stored_fp) === optimized && optimized === (i.file.endsWith('.avif') && !/\.avif$/i.test(i.src_path)) && fs.statSync(file).size === i.bytes, `${what}: ${i.file} is not what the library says`);
    const [imp, at] = i.meta_ref.split(':');
    const lines = fs.readFileSync(path.join(pv, F.HOME, 'meta', `${imp}.jsonl`));
    const line = JSON.parse(lines.subarray(Number(at), lines.indexOf(10, Number(at))).toString('utf8'));
    expect(line.item === i.id && line.sha256 === i.src_fp && line.says, `${what}: ${i.file}'s details are not where the library says`);
  }
  return l;
}
// A data folder whose photos/ holds one of the archive's pictures already, the archive, and a folder to be made.
function setting(name) {
  const dir = D.seedDir(name);
  const box = tmpDir(`${name}-files`);
  const a = A.make(box);
  fs.copyFileSync(path.join(a.root, 'Family/undated.png'), path.join(dir, 'photos', 'pa000001.jpg'));
  fs.copyFileSync(path.join(a.root, 'Family/old.bmp'), path.join(a.root, 'Travels/RAW/old copy.bmp')); // one picture in two folders
  const good = Object.keys(a.files).filter((k) => a.files[k].status === 'import'); // without the second copy
  return { dir, box, a, good, pv: path.join(box, 'Pictures', 'AllMyLife'), end: () => (rm(dir), rm(box)) };
}

// ---------- the folder's rules ----------
async function folderRules() {
  const box = tmpDir('impfolder');
  try {
    const mk = (...p) => (fs.mkdirSync(path.join(box, ...p), { recursive: true }), path.join(box, ...p));
    const home = mk('home');
    const pictures = mk('home', 'Pictures');
    eq(await F.suggest({ pictures, home, env: {} }), { dir: path.join(pictures, 'AllMyLife'), avoided: null }, 'the usual suggestion');
    const drive = mk('home', 'OneDrive', 'Pictures');
    eq(await F.suggest({ pictures: drive, home, env: { OneDrive: path.join(home, 'OneDrive') } }), { dir: path.join(home, 'AllMyLife Photos'), avoided: 'OneDrive' }, 'the suggestion when OneDrive syncs Pictures');
    const work = mk('home', 'Synced', 'Pictures');
    expect((await F.cloudOf(work, { OneDriveCommercial: path.join(home, 'Synced') })) === 'OneDrive', 'a OneDrive folder with another name was not noticed');
    const dataDir = mk('data');
    const pv = mk('pv');
    const no = (t, o = {}) => F.problemWith(t, { dataDir, libraryId: 'lib1', ...o });
    expect(!no(pv) && no(path.join(dataDir, 'x')) && no(dataDir) && no(box) && no(path.join(pv, 'App', 'x'), { appDirs: [path.join(pv, 'App')] }), 'a folder that overlaps the memories or the app was accepted, or a good one was not');
    F.writeMark(pv, { id: 'one', libraryId: 'other' });
    expect(/another AllMyLife library/.test(no(pv)) && !no(pv, { pvId: 'one' }) && !no(pv, { libraryId: 'other' }), 'another library\'s folder was accepted, or this one\'s was not');
    const src = (s, files = null) => F.problemWithSource(s, { pvDir: pv, dataDir, files });
    expect(src(box) && src(pv) && src(path.join(pv, 'x')) && src(path.join(dataDir, 'photos')) && !src(home) && !src(box, ['a.jpg']) && src(pv, ['a.jpg']), 'an import that overlaps Photos and Videos or the memories was accepted, or a good one was not');
    // Through a junction, too.
    let link = path.join(box, 'link');
    try {
      fs.symlinkSync(pv, link, 'junction');
    } catch {
      link = null;
    }
    if (link) expect(src(link) && no(path.join(link, 'sub'), { dataDir: path.join(pv, 'sub', 'deep') }), 'an overlap through a junction was not noticed');
    eq(['a. ', 'CON.jpg', 'x:y', 'ok.jpg'].map(F.cleanPart), ['a', '_CON.jpg', 'x_y', 'ok.jpg'], 'the names Windows can\'t keep');
    fs.mkdirSync(path.join(pv, 'A'));
    fs.writeFileSync(path.join(pv, 'A', 'img.jpg'), '12345');
    const n = F.createNamer(pv, ['A/Two.JPG']);
    eq([await n.unique('A/IMG.jpg'), await n.unique('a/img.JPG'), await n.unique('A/two.jpg'), await n.unique('A/new.jpg'), await n.unique('A/new.jpg')], ['A/IMG (2).jpg', 'a/img (3).JPG', 'A/two (2).jpg', 'A/new.jpg', 'A/new (2).jpg'], 'the second files of a name');
    expect((await F.createNamer(pv).unique('A/img.jpg', 5)) === 'A/img.jpg' && (await F.createNamer(pv).unique('A/img.jpg', 6)) === 'A/img (2).jpg', 'a file nobody recorded was not given its chance');
    const long = await n.unique(`A/${'x'.repeat(251)}.jpg`);
    expect((await n.unique(long)).length === long.length, 'the second of a very long name is too long');
    const vol = F.volumeOf(box);
    if (process.platform === 'win32' && vol) {
      const other = `Q${box.slice(1)}`;
      expect(F.findOnVolume(other, vol) && F.samePath(F.findOnVolume(other, vol), box), 'a drive that came back under another letter was not found');
      expect(F.findOnVolume(path.join(box, 'nothing here'), vol) === null, 'a folder that is not there was found');
    }
  } finally {
    rm(box);
  }
}

// ---------- an archive end to end ----------
async function flow() {
  const t = setting('impflow');
  const { dir, a, pv, good } = t;
  const before = tree(a.root);
  const outside = tree(a.outside);
  let s = await D.startServer(dir);
  try {
    let c = client(s.port);
    const st = await c.status();
    expect(st.available && st.job === null, `importing is not there at first: ${JSON.stringify(st)}`);
    eq((await c.ok('GET', '/folder')).state, 'none', 'the folder before the first import');
    const plan = await c.plan(a.root);
    expect(!('items' in plan) && plan.totals.files === Object.keys(before).length, `the summary counts ${plan.totals.files} files instead of ${Object.keys(before).length}`);
    eq([plan.already.files, plan.already.twice, plan.sources.map((x) => x.name)], [1, 1, ['Photos Archive']], 'what is in AllMyLife already');
    expect((await c.api('POST', '/import/start', {})).status === 409, 'an import started before the folder was chosen');
    // Not a folder that overlaps the archive, and nothing the page makes up.
    expect((await c.api('POST', '/folder', { folder: await c.offer({ dir: path.join(a.root, 'Family') }) })).status === 422, 'a folder inside the archive was accepted for Photos and Videos');
    expect((await c.api('POST', '/folder', { folder: pv })).status === 404 && (await c.api('POST', '/import/scan', { source: a.root })).status === 404, 'a path named by the page was accepted');
    eq((await c.folder(pv)).state, 'ok', 'the chosen folder');
    // Files in the way: one of another size (known at planning), one of the same size (found when copying).
    fs.mkdirSync(path.join(pv, 'Photos Archive', 'Family'), { recursive: true });
    fs.writeFileSync(path.join(pv, 'Photos Archive', 'Family', 'photo.webp'), 'mine');
    fs.writeFileSync(path.join(pv, 'Photos Archive', 'Family', 'dated.png'), Buffer.alloc(a.files['Family/dated.png'].size, 1));
    const mine = tree(pv, (r) => r === F.HOME);
    const r = await c.run({ timeline: true, nameDates: true });
    eq([r.done, r.total, r.bytes > 0], [good.length + 4, good.length + 4, true], 'files done, of, and bytes at the end');
    eq([r.added, r.already, r.twice, r.failed, r.notImported, r.waiting], [good.length - 1, 1, 1, 0, plan.status.not.files, plan.status.waiting.files], 'added, already there, the same twice, failed, not imported, waiting');
    eq(r.added, plan.fresh.photos + plan.fresh.videos, 'as many as the summary promised');
    const now = tree(pv);
    for (const f of Object.keys(mine)) {
      eq(now[f], mine[f], `a file that was in the folder already changed (${f})`);
      fs.rmSync(path.join(pv, ...f.split('/')));
    }
    let l = whole(dir, pv, 'the first import');
    expect(l.byFile['Photos Archive/Family/photo (2).webp'] && l.byFile['Photos Archive/Family/dated (2).png'], 'a name in use did not get " (2)"');
    for (const i of l.items) expect(sha(i.src_path) === i.stored_fp && Math.abs(fs.statSync(i.src_path).mtimeMs - fs.statSync(path.join(pv, i.file.slice(3))).mtimeMs) < 2, `${i.file} is not its original's exact copy, with its time`);
    eq(tree(a.root), before, 'the archive changed');
    eq(tree(a.outside), outside, 'the folder a junction leads to changed');
    expect(!l.items.some((i) => /outside|Linked/.test(i.file)), 'a junction was followed');
    expect(l.journal.length === 0 && l.imports.length === 1 && l.imports[0].state === 'done', `the journal is not settled: ${JSON.stringify(l.journal).slice(0, 200)}`);
    // Details: a turned photo with everything, a video, dates sure and not, a date from the name, a long path.
    const it = (f) => l.byFile[`Photos Archive/${f}`];
    const p1 = it('Travels/Lisbon 2019/IMG_0001.JPG');
    eq([p1.kind, p1.w, p1.h, p1.taken, p1.taken_off, p1.taken_from, p1.taken_sure, p1.on_timeline, Math.round(p1.lat * 1e4) / 1e4, p1.place_from, p1.origin], ['photo', 3456, 5184, '2019-05-12T14:03:22.45', '+01:00', 'exif', 1, 1, 38.7223, 'gps', `import:${r.id}`], 'the tagged photo');
    expect(/Portugal/.test(p1.place), `the photo's place is ${p1.place}`);
    const v = it('Travels/Lisbon 2019/IMG_0004.MOV');
    eq([v.kind, v.w, v.h, v.secs, v.taken, v.taken_from], ['video', 1080, 1920, 12.5, '2019-05-14T19:00:05', 'qt-apple'], 'the phone video');
    eq([it('Videos/clip.mp4').taken_sure, it('Videos/clip.mp4').on_timeline], [1, 1], 'a video whose day photos agree with');
    eq([it('Family/IMG-20190512-WA0003.jpg').taken, it('Family/IMG-20190512-WA0003.jpg').taken_from], ['2019-05-12', 'name'], 'a date from the file name, asked for');
    eq([it('Family/edited_only.jpg').taken, it('Family/scan_001.jpg').taken, it('Family/scan_001.jpg').on_timeline], [null, null, 0], 'a photo only saved or scanned');
    expect(l.items.some((i) => path.join(pv, i.file).length > 270 && /IMG_LONG/.test(i.file)), 'the file with a very long path is missing');
    // Albums from folders; the picture in two folders is one item in two albums; the one in photos/ joined its album.
    expect(['Photos Archive', 'Photos Archive/Family', 'Photos Archive/Travels', 'Photos Archive/Travels/Lisbon 2019', 'Photos Archive/Travels/RAW', 'Photos Archive/Videos'].every((x) => l.albums.includes(x)), `the albums are ${l.albums.join(', ')}`);
    const bmp = l.items.filter((i) => /old( copy)?\.bmp$/.test(i.file));
    eq([bmp.length, Object.keys(bmp[0].albums).map(l.nameOf).sort()], [1, ['Photos Archive/Family', 'Photos Archive/Travels/RAW']], 'the picture in two folders');
    eq(Object.keys(l.db.items.pa000001.albums).map(l.nameOf), ['Photos Archive/Family'], 'the picture that was in a memory already');
    // Sidecars are kept, and every file left out has its reason.
    expect(['Travels/Lisbon 2019/IMG_0001.xmp', 'Family/.picasa.ini', 'Videos/MVI_0014.THM'].every((f) => fs.existsSync(path.join(pv, F.HOME, 'sidecars', 'Photos Archive', f))), 'a sidecar file was not kept');
    const left = [...(await c.ok('GET', `/import/files?id=${r.id}&what=waiting`)), ...(await c.ok('GET', `/import/files?id=${r.id}&what=not`))];
    expect(left.length === plan.status.not.files + plan.status.waiting.files && left.every((x) => x.why) && left.some((x) => x.path.endsWith('IMG_9999.CR2') && x.why === 'RAW photo'), `the files left out are not all listed: ${JSON.stringify(left).slice(0, 300)}`);
    // Its files are served, and nothing else in or near the folder is.
    const url = (f) => `/pv/${f.split('/').map(encodeURIComponent).join('/')}`;
    const got = await D.request(s.port, 'GET', url(v.file.slice(3)), { headers: { Range: 'bytes=4-7' } });
    eq([got.status, got.body, got.headers['content-type']], [206, 'ftyp', 'video/mp4'], 'a piece of a video');
    eq((await D.request(s.port, 'GET', url(p1.file.slice(3)))).buf.length, p1.bytes, 'a photo');
    for (const bad of ['/pv/.allmylife/folder.json', '/pv/.AllMyLife/folder.json', `/pv/.allmylife/meta/${r.id}.jsonl`, '/pv/..%2f..%2fx', '/pv/Photos%20Archive/..%5c..%5cx', '/pv/Photos%20Archive', '/pv/nothing.jpg', '/pv/a%3ab', '/looks/x/thumbs.html']) {
      const no = await D.request(s.port, 'GET', bad);
      expect(no.status === 404, `${bad} answered ${no.status}`);
    }

    // The same folder again: nothing new, nothing copied.
    const notMeta = (x) => x === `${F.HOME}/meta`;
    const filesBefore = tree(pv, notMeta);
    const again = await c.plan(a.root);
    eq(again.already.files, good.length + 1, 'what the second look finds already here');
    const r2 = await c.run({ timeline: true });
    eq([r2.added, r2.already, r2.failed], [0, good.length + 1, 0], 'the second import');
    eq(tree(pv, notMeta), filesBefore, 'the second import changed the folder');
    eq(whole(dir, pv, 'the second import').items.length, l.items.length, 'the items after it');
    // One file renamed, one changed, one new, as single files picked by hand.
    fs.renameSync(path.join(a.root, 'Family/anim.gif'), path.join(a.root, 'Family/renamed.gif'));
    fs.appendFileSync(path.join(a.root, 'Family/xmp_only.jpg'), 'edited');
    fs.writeFileSync(path.join(a.root, 'Family/new.jpg'), A.jpeg({ w: 33, h: 44 }));
    await c.plan(...['renamed.gif', 'xmp_only.jpg', 'new.jpg'].map((f) => path.join(a.root, 'Family', f)));
    const r3 = await c.run({});
    eq([r3.added, r3.already], [2, 1], 'the renamed, the changed and the new file');
    l = whole(dir, pv, 'the single files');
    expect(l.byFile['Family/new.jpg'] && !Object.keys(l.byFile['Family/new.jpg'].albums).length, 'single files went into an album, or not under their folder\'s name');

    // Remove this import: what only it brought in goes to Recently deleted; what something else uses stays.
    const tl = D.savedFile(dir);
    tl.events[1].items = [p1.id]; // a memory uses it
    const put = await D.putTimeline(s.port, { ...tl, updatedAt: '2030-01-01T00:00:00.000Z' }, tl.updatedAt || '');
    expect(put.status === 200, `the timeline was not saved: ${put.status} ${put.body}`);
    const first = good.length - 1; // the first import's items
    eq((await c.ok('GET', `/import/removal?id=${r3.id}`)).count, 2, 'what removing the single files would take');
    const plan1 = await c.ok('GET', `/import/removal?id=${r.id}`);
    eq([plan1.count, plan1.keep.memory, plan1.keep.import], [0, 1, first - 1], 'what removing the first import would take while the second one has the same files');
    eq((await c.ok('POST', '/import/remove', { id: r2.id })).removed, 0, 'what removing the second import took');
    const gone = await c.ok('POST', '/import/remove', { id: r.id });
    eq([gone.removed, gone.keep], [first - 2, { memory: 1, import: 1, changed: 0, unsure: 0 }], 'what removing the first import took (one is in a memory, one in the single files)');
    l = library(dir);
    eq(l.live.length, 4, 'the pictures left');
    eq([l.db.items.pa000001.deleted_at, Object.keys(l.db.items.pa000001.albums).map(l.nameOf)], [null, ['Photos Archive/Family']], 'a picture that was there before, and its album');
    eq(pvFiles(pv).length, first + 2, 'the files after removing (kept until Recently deleted is emptied)');
    eq(l.albums, ['Photos Archive', 'Photos Archive/Family', 'Photos Archive/Travels', 'Photos Archive/Travels/Lisbon 2019'], 'the albums after removing: those of the pictures that stay');
    // Imported again after a restart: the same items come back, nothing is copied twice.
    await s.stop();
    s = await D.startServer(dir);
    c = client(s.port);
    await c.plan(a.root);
    await c.run({ timeline: true });
    l = whole(dir, pv, 'imported again after removing');
    eq([l.items.length, l.live.length], [first + 2, first + 1], 'the items after importing again (all but the one whose file changed since)');
    expect(l.albums.includes('Photos Archive/Videos'), 'its albums did not come back');
    // One deleted by the person stays deleted.
    await D.testOp(s.port, 'write', { by: 'bg', items: [{ id: p1.id, deleted_at: '2030-01-01T00:00:00.000Z' }] });
    await c.plan(a.root);
    const r5 = await c.run({});
    eq([r5.deleted, !!library(dir).db.items[p1.id].deleted_at], [1, true], 'a photo the person deleted');
    expect(!s.err(), `the server reported: ${s.err().slice(0, 400)}`);
  } finally {
    await s.stop();
    t.end();
  }
}

// ---------- Remove this import, and back again ----------
async function removing() {
  await removedForGood();
  const browser = require('./browser.cjs');
  const t = setting('impremove');
  const { dir, box, a, pv } = t;
  const bmp = fs.readFileSync(path.join(a.root, 'Family/old.bmp'));
  const trip = path.join(box, 'Trip');
  const put = (f) => (fs.mkdirSync(path.dirname(path.join(trip, f)), { recursive: true }), fs.writeFileSync(path.join(trip, f), Buffer.concat([bmp, crypto.randomBytes(16)])));
  const files = ['one.bmp', 'two.bmp', 'Day 1/three.bmp', 'Day 1/four.bmp', 'Day 2/five.bmp'];
  files.forEach(put);
  const b = await browser.open({ dataDir: dir, width: 1400, height: 900, env: { ALLMYLIFE_TEST_HOOKS: '1' } });
  const raw = (sql, ...x) => {
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(path.join(dir, 'library.db'), { readOnly: true });
    db.exec('PRAGMA busy_timeout = 3000');
    try {
      return db.prepare(sql).all(...x);
    } finally {
      db.close();
    }
  };
  // (Whatever order the pictures come in.)
  const flat = (x) => JSON.stringify(x, (_, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v));
  const eq = (x, y, what) => expect(flat(x) === flat(y), `${what}: ${flat(x)} instead of ${flat(y)}`);
  try {
    const c = client(b.port);
    const loaded = () => b.waitFor('window.__allmylifeUndo && __allmylifeUndo.lib && __allmylifeUndo.lib.state().loaded', 12000);
    await loaded();
    const load = () => b.ev('__allmylifeUndo.lib.load(false).then(() => 1)');
    const saved = () => b.ev('__allmylifeUndo.save()');
    const change = async (label, ops) => (await load(), expect(await b.ev(`__allmylifeUndo.lib.change(${JSON.stringify(label)}, ${JSON.stringify(ops)}).then((x) => x !== false)`), `${label} was refused`), await saved());
    const undo = async () => (await b.ev('Promise.resolve(__allmylifeUndo.undo()).then(() => 1)'), await saved());
    const redo = async () => (await b.ev('Promise.resolve(__allmylifeUndo.redo()).then(() => 1)'), await saved());
    const imports = async () => (await c.ok('GET', '/imports')).map((x) => x.state);
    // What the person sees: the live pictures with their albums, and the albums there are.
    const seen = () => {
      const l = library(dir);
      return { pictures: Object.fromEntries(l.live.map((i) => [i.file.slice(8), Object.keys(i.albums).filter((x) => !l.db.albums[x].absent).map(l.nameOf).sort()])), albums: l.albums };
    };
    const it = (f) => library(dir).byFile[`Trip/${f}`].id;
    const album = (name) => Object.keys(library(dir).db.albums).find((x) => library(dir).nameOf(x) === name);
    const back = (...names) => change('Restore', names.map((f) => ['set', it(f), 'deleted_at', null]));
    const remove = (id) => c.ok('POST', '/import/remove', { id });

    await c.folder(pv);
    await c.plan(trip);
    const { id } = await c.run({});
    const first = seen();
    eq(first, { pictures: { 'one.bmp': ['Trip'], 'two.bmp': ['Trip'], 'Day 1/three.bmp': ['Trip/Day 1'], 'Day 1/four.bmp': ['Trip/Day 1'], 'Day 2/five.bmp': ['Trip/Day 2'] }, albums: ['Trip', 'Trip/Day 1', 'Trip/Day 2'] }, 'the import');

    // Removed and undone at once: exactly as it was, who changed what last included.
    const everything = () => JSON.stringify([raw('SELECT id, deleted_at, last_by, origin FROM items ORDER BY id'), raw('SELECT id, parent_id, name, absent, last_by FROM albums ORDER BY id'), raw('SELECT * FROM album_items ORDER BY 1, 2'), raw('SELECT id, state FROM imports')]);
    const asItWas = everything();
    eq((await c.ok('GET', `/import/removal?id=${id}`)).albums, 3, 'the albums the question names');
    const out = await remove(id);
    eq([out.removed, out.albums, seen(), await imports()], [5, 3, { pictures: {}, albums: [] }, ['removed']], 'removed');
    expect((await c.api('POST', '/import/remove', { id })).status === 404, 'an import was removed twice');
    const undone = await c.ok('POST', '/import/putback', { id });
    eq([undone.back, undone.albums, everything() === asItWas, await imports()], [5, 3, true, ['done']], 'put back');
    expect((await c.api('POST', '/import/putback', { id })).status === 404, 'an import that is there was put back');

    // A restart, then only one of them restored: it is in its album, in the same place in the tree, and the import is listed again.
    await remove(id);
    await b.ev('location.reload(), 1').catch(() => {});
    await new Promise((r) => setTimeout(r, 1200));
    await loaded();
    await back('Day 1/three.bmp');
    eq(seen(), { pictures: { 'Day 1/three.bmp': ['Trip/Day 1'] }, albums: ['Trip', 'Trip/Day 1'] }, 'one restored');
    eq(await imports(), ['done'], 'an import with a restored picture');
    await undo();
    eq([seen(), await imports()], [{ pictures: {}, albums: [] }, ['removed']], 'that Restore undone');
    await redo();
    eq(seen(), { pictures: { 'Day 1/three.bmp': ['Trip/Day 1'] }, albums: ['Trip', 'Trip/Day 1'] }, 'and redone');
    await back('one.bmp', 'two.bmp', 'Day 1/four.bmp', 'Day 2/five.bmp');
    eq(seen(), first, 'all restored');
    // Restoring isn't changing: all of it can be removed again. A second removal keeps what the first one knew.
    eq((await c.ok('GET', `/import/removal?id=${id}`)).keep, { memory: 0, import: 0, changed: 0, unsure: 0 }, 'what a second removal keeps');
    await remove(id);
    await back('one.bmp');
    eq((await remove(id)).removed, 1, 'the second time');
    eq([(await c.ok('POST', '/import/putback', { id })).back, seen().pictures], [1, { 'one.bmp': ['Trip'] }], 'Undo takes back the last removal only');
    await remove(id);
    await back(...files);
    eq([seen(), await imports()], [first, ['done']], 'all restored after three removals');

    // Albums the person renamed, moved or filled themselves stay, and the pictures come back into them.
    const day1 = album('Trip/Day 1');
    const day2 = album('Trip/Day 2');
    await change('Rename album', [['albumrec', day2, { parent: null, name: 'Beach', kind: 'import', import: id, deleted: null }]]);
    await change('Add to album', [['album', 'pa000001', day1, true]]);
    eq((await remove(id)).albums, 0, 'albums taken while each holds or leads to something of the person’s');
    let l = library(dir);
    eq([l.albums, Object.keys(l.db.items.pa000001.albums).map(l.nameOf)], [['Beach', 'Trip', 'Trip/Day 1'], ['Trip/Day 1']], 'the albums that stay');
    await c.ok('POST', '/import/putback', { id });
    await change('Take out of album', [['album', 'pa000001', day1, false]]);
    eq([(await remove(id)).albums, library(dir).albums], [2, ['Beach']], 'the renamed one stays');
    await back('Day 2/five.bmp', 'Day 1/three.bmp');
    eq(seen(), { pictures: { 'Day 1/three.bmp': ['Trip/Day 1'], 'Day 2/five.bmp': ['Beach'] }, albums: ['Beach', 'Trip', 'Trip/Day 1'] }, 'into the renamed one');

    // The same folder again: the same pictures, nothing twice, the person's album as they left it.
    await remove(id);
    await c.plan(trip);
    const second = await c.run({});
    eq(second.added, 5, 'imported again after removing');
    eq(seen(), { pictures: { ...first.pictures, 'Day 2/five.bmp': ['Beach'] }, albums: ['Beach', 'Trip', 'Trip/Day 1'] }, 'its albums');
    eq(library(dir).items.length, 5, 'the items');
    eq(await imports(), ['done', 'removed'], 'the two imports');
    expect((await c.api('POST', '/import/putback', { id })).status === 404, 'a removal whose pictures were imported again could be undone');

    // One the person deleted before: restored later, it brings its album back too. A new import leaves it deleted.
    await change('Delete', [['set', it('two.bmp'), 'deleted_at', new Date().toISOString()]]);
    eq((await remove(second.id)).removed, 4, 'without the one deleted by hand');
    eq((await c.ok('POST', '/import/putback', { id: second.id })).back, 4, 'and it stays deleted when that is undone');
    await remove(second.id);
    await c.plan(trip);
    const third = await c.run({});
    eq([third.added, third.deleted], [4, 1], 'a new import after that');
    await remove(third.id);
    await back('two.bmp');
    eq(seen(), { pictures: { 'two.bmp': ['Trip'] }, albums: ['Beach', 'Trip'] }, 'the one deleted by hand, restored');

    // A second import into the same albums: they stay while one of the two holds them.
    put('Day 1/six.bmp');
    await c.plan(path.join(trip));
    const fourth = await c.run({});
    eq([fourth.added, fourth.already], [5, 1], 'with one file more');
    put('Day 1/seven.bmp');
    await c.plan(trip);
    const fifth = await c.run({});
    eq([fifth.added, fifth.already], [1, 7 - 1], 'one more again');
    eq([(await remove(fourth.id)).removed, seen().pictures['Day 1/seven.bmp']], [0, ['Trip/Day 1']], 'what a later import has too stays');
    await remove(fifth.id);
    eq(seen().albums, ['Beach', 'Trip'], 'the albums (one picture was changed by hand)');
    await back('Day 1/seven.bmp');
    eq(seen().pictures['Day 1/seven.bmp'], ['Trip/Day 1'], 'a later import’s picture in an earlier one’s album');

    // One restored, the rest imported again into its album, then the Restore undone: the album stays for the others.
    const pair = path.join(box, 'Pair');
    const same = Buffer.concat([bmp, crypto.randomBytes(16)]);
    fs.mkdirSync(path.join(pair, 'In'), { recursive: true });
    for (const f of ['x.bmp', 'y.bmp']) fs.writeFileSync(path.join(pair, 'In', f), Buffer.concat([bmp, crypto.randomBytes(16)]));
    await c.plan(pair);
    const sixth = await c.run({});
    const pairs = () => { const l = library(dir); return [l.live.filter((i) => /^pv\/Pair/.test(i.file)).map((i) => i.file.slice(8)).sort(), l.albums.filter((x) => /^Pair/.test(x))]; };
    await remove(sixth.id);
    const x = library(dir).byFile['Pair/In/x.bmp'].id;
    await change('Restore', [['set', x, 'deleted_at', null]]);
    await c.plan(pair);
    await c.run({});
    eq(pairs(), [['In/x.bmp', 'In/y.bmp'], ['Pair', 'Pair/In']], 'one restored, the other imported again');
    await load();
    await undo();
    eq(pairs(), [['In/y.bmp'], ['Pair', 'Pair/In']], 'the Restore undone: the album of the other one');
    await redo();
    eq(pairs(), [['In/x.bmp', 'In/y.bmp'], ['Pair', 'Pair/In']], 'and redone');

    // The same with a folder made since inside it: what it is in stays too.
    const nest = path.join(box, 'Nest');
    const bmpTo = (f) => (fs.mkdirSync(path.dirname(path.join(nest, f)), { recursive: true }), fs.writeFileSync(path.join(nest, f), Buffer.concat([bmp, crypto.randomBytes(16)])));
    const nests = () => { const s = seen(); return [Object.keys(s.pictures).length, s.albums.filter((x) => /^Nest/.test(x))]; };
    const others = Object.keys(seen().pictures).length;
    bmpTo('In/x.bmp');
    await c.plan(nest);
    const seventh = await c.run({});
    await remove(seventh.id);
    await change('Restore', [['set', library(dir).byFile['Nest/In/x.bmp'].id, 'deleted_at', null]]);
    bmpTo('In/New/y.bmp');
    await c.plan(nest);
    await c.run({});
    await load();
    await undo();
    eq(nests(), [others + 1, ['Nest', 'Nest/In', 'Nest/In/New']], 'the Restore undone: the folders the new one is in');

    // The same, with the new folder brought in after the Undo was made but before it is saved; then undone and redone
    // before it is saved. The save goes through, and page and library agree.
    for (const [name, moves] of [['Late', ['undo']], ['Both', ['undo', 'redo']], ['None', []], ['Name', ['undo']], ['Same', []], ['Again', ['undo', 'undo', 'redo', 'redo']]]) {
      const root = path.join(box, name);
      const to = (f) => (fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }), fs.writeFileSync(path.join(root, f), Buffer.concat([bmp, crypto.randomBytes(16)])));
      const x = () => library(dir).byFile[`${name}/In/x.bmp`];
      const its = () => seen().albums.filter((n) => n.startsWith(name));
      const onPage = () => b.ev(`__allmylifeUndo.lib.albums().filter((a) => ['${name}', 'In', 'New'].includes(a.name) && !a.deleted).map((a) => a.id).sort()`);
      to('In/x.bmp');
      await c.plan(root);
      await remove((await c.run({})).id);
      const hold = () => b.ev(`window.__fetch = window.fetch, window.fetch = (u, o) => (o && o.method === 'PUT' && String(u).startsWith('api/data') ? new Promise((ok) => (window.__go = ok)).then(() => window.__fetch(u, o)) : window.__fetch(u, o)), 1`);
      if (moves.length) await change('Restore', [['set', x().id, 'deleted_at', null]]);
      const inIn = Object.keys(library(dir).db.albums).find((n) => library(dir).nameOf(n) === `${name}/In`);
      if (name === 'Name' || name === 'Again') {
        const { parent } = await b.ev(`__allmylifeUndo.lib.albums().find((n) => n.id === '${inIn}')`);
        await change('Rename album', [['albumrec', inIn, { parent, name: 'Beach', kind: 'import', import: null, deleted: null }]]);
        if (name === 'Name') await undo();
      }
      await hold();
      // (None: the Restore itself is what isn't saved yet.)
      if (!moves.length) await b.ev(`__allmylifeUndo.lib.change('Restore', ${JSON.stringify([['set', x().id, 'deleted_at', null]])}).then(() => 1)`);
      for (const m of moves) await b.ev(`Promise.resolve(__allmylifeUndo.${m}()).then(() => 1)`);
      to('In/New/y.bmp');
      if (name === 'None') fs.rmSync(path.join(root, 'In/x.bmp'));
      await c.plan(root);
      const more = await c.run({});
      eq(more.added, name === 'Same' ? 2 : 1, 'one more file in a new folder');
      expect(name === 'Same' || (moves.length ? x().deleted_at === null : !!x().deleted_at), 'it was saved already');
      await load();
      await b.ev('window.fetch = window.__fetch, window.__go && window.__go(), 1');
      await saved();
      eq([x().deleted_at === null, its()], [moves.length !== 1, name === 'Again' ? [name, `${name}/Beach`, `${name}/Beach/New`] : [name, `${name}/In`, `${name}/In/New`]], `${moves.join(' and ')}: the folders of what came in meanwhile`);
      const db = library(dir).db.albums;
      const want = Object.keys(db).filter((a) => !db[a].absent && library(dir).nameOf(a).startsWith(name));
      await b.waitFor(`__allmylifeUndo.lib.albums().filter((a) => ${JSON.stringify(want)}.includes(a.id)).length === ${want.length}`, 5000);
      expect((await onPage()).length >= 3, 'the page lost an album');
      if (name === 'Name') {
        await redo();
        await redo();
        eq([x().deleted_at, library(dir).nameOf(inIn)], [null, 'Name/Beach'], 'both redone');
      }
      if (name === 'None' || name === 'Same') {
        await undo();
        eq([!!x().deleted_at, its()], [true, [name, `${name}/In`, `${name}/In/New`]], 'that Restore undone');
      }
      if (name !== 'Late') continue;
      await remove(more.id);
      eq(its(), [], 'an album nobody changed stayed, empty');
      await load();
    }

    // Two restored one by one and both undone at once, before anything is saved: no empty album stays.
    const quick = path.join(box, 'Quick');
    fs.mkdirSync(quick, { recursive: true });
    for (const f of ['x.bmp', 'y.bmp']) fs.writeFileSync(path.join(quick, f), Buffer.concat([bmp, crypto.randomBytes(16)]));
    const quicks = () => { const l = library(dir); return [l.live.filter((i) => /^pv\/Quick/.test(i.file)).map((i) => i.file.slice(9)).sort(), l.albums.filter((x) => /^Quick/.test(x))]; };
    await c.plan(quick);
    const eighth = await c.run({});
    await remove(eighth.id);
    for (const f of ['x', 'y']) await change('Restore', [['set', library(dir).byFile[`Quick/${f}.bmp`].id, 'deleted_at', null]]);
    eq(quicks(), [['x.bmp', 'y.bmp'], ['Quick']], 'both restored');
    await b.ev('Promise.all([__allmylifeUndo.undo(), __allmylifeUndo.undo()]).then(() => 1)');
    await saved();
    eq(quicks(), [[], []], 'both Restores undone at once');

    // Removed, one restored, removed again: each removal has its own Undo.
    await change('Restore', [['set', library(dir).byFile['Quick/x.bmp'].id, 'deleted_at', null]]);
    const { mark } = await remove(eighth.id);
    // (After a restart too, and asked for twice: an answer that got lost never undoes the removal before.)
    await saved();
    b.stopServer();
    await b.startServer();
    await b.reload();
    await loaded();
    eq((await c.ok('POST', '/import/putback', { id: eighth.id, mark })).back, 1, 'the second removal undone');
    eq([(await c.ok('POST', '/import/putback', { id: eighth.id, mark })).already, quicks()], [true, [['x.bmp'], ['Quick']]], 'asked for twice');
    await load();
    await undo();
    eq(quicks(), [[], []], 'then the Restore');
    eq([(await c.ok('POST', '/import/putback', { id: eighth.id })).back, quicks()], [2, [['x.bmp', 'y.bmp'], ['Quick']]], 'then the first removal');
    expect((await c.api('POST', '/import/putback', { id: eighth.id })).status === 404, 'put back a third time');

    // Two of the same file, removed and imported again: one picture, counted once.
    const twins = path.join(box, 'Two of one');
    for (const f of ['1/a.bmp', '2/a.bmp', '3/a.bmp', '4/a.bmp']) {
      fs.mkdirSync(path.join(twins, path.dirname(f)), { recursive: true });
      fs.writeFileSync(path.join(twins, f), same);
    }
    await c.plan(twins);
    const twin1 = await c.run({});
    eq([twin1.added, twin1.twice], [1, 3], 'four of the same file');
    await remove(twin1.id);
    await c.plan(twins);
    const twin2 = await c.run({});
    eq([twin2.added, twin2.twice, twin2.already], [1, 3, 0], 'the four of them after Remove this import');
    eq(library(dir).live.filter((i) => /^pv\/Two of one/.test(i.file)).length, 1, 'the picture they are');

    // A question about one import never cancels another.
    expect((await c.api('POST', '/import/cancel', { remove: true, id: twin1.id })).status === 409, 'an import that is over was cancelled');
  } finally {
    await b.close();
    t.end();
  }
}

// Emptied for good after Remove this import: no album, import or note waits for what is gone.
async function removedForGood() {
  const { dir, a, pv, end } = setting('impgone');
  const s = await D.startServer(dir);
  const rows = (sql) => {
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(path.join(dir, 'library.db'), { readOnly: true });
    db.exec('PRAGMA busy_timeout = 3000');
    try {
      return db.prepare(sql).all();
    } finally {
      db.close();
    }
  };
  try {
    const c = client(s.port);
    await c.folder(pv);
    await c.plan(a.root);
    const { id } = await c.run({});
    const { removed } = await c.ok('POST', '/import/remove', { id });
    const ids = library(dir).items.filter((i) => i.deleted_at).map((i) => i.id);
    eq(ids.length, removed, 'in Recently deleted');
    const one = library(dir).byFile['Photos Archive/Travels/Lisbon 2019/IMG_0001.JPG'].id;
    eq((await c.ok('POST', '/empty', { ids: ids.filter((x) => x !== one) })).removed.length, removed - 1, 'emptied, all but one');
    const waiting = () => rows("SELECT name FROM albums WHERE absent = 1 ORDER BY name").map((x) => x.name);
    eq(waiting().filter((x) => x !== 'Photos Archive'), ['Lisbon 2019', 'Travels'], 'the albums that wait for the one left');
    eq((await c.ok('POST', '/import/putback', { id })).back, 1, 'Undo after most was emptied');
    expect(library(dir).albums.includes('Photos Archive/Travels/Lisbon 2019'), 'its album did not come back');
    await c.ok('POST', '/import/remove', { id });
    eq((await c.ok('POST', '/empty', { ids: [one] })).removed, [one], 'the last one');
    eq((await c.api('POST', '/import/putback', { id })).status, 404, 'Undo once all is gone');
    const left = (table, more = '') => rows(`SELECT COUNT(*) n FROM ${table} ${more}`)[0].n;
    eq([waiting(), left('taken_back'), left('unchanged'), left('import_items'), left('journal'), left('album_items', "WHERE item_id NOT IN (SELECT id FROM items WHERE state != 'gone')")], [[], 0, 0, 0, 0, 0], 'what is left behind');
    expect(!s.err(), `the server reported: ${s.err().slice(0, 400)}`);
  } finally {
    await s.stop();
    end();
  }
}

// ---------- 10. a kill at each step, then continue ----------
// A power cut in the middle of a database write leaves library.db half written with SQLite's journal beside it:
// the library is put right at the next start, never taken for damaged and replaced by an empty one.
async function halfWritten() {
  const { DatabaseSync } = require('node:sqlite');
  const dir = D.seedDir('imphalf');
  try {
    let s = await D.startServer(dir);
    await s.stop();
    const before = D.readDb(dir);
    const file = path.join(dir, 'library.db');
    const db = new DatabaseSync(file);
    db.exec('PRAGMA journal_mode = DELETE; PRAGMA cache_size = 1; PRAGMA cache_spill = 1; BEGIN IMMEDIATE');
    for (let i = 0; i < 300; i++) db.prepare("INSERT INTO items(id, kind, caption) VALUES(?, 'photo', ?)").run(`half${i}`, 'x'.repeat(3000));
    fs.copyFileSync(file, `${file}.cut`);
    fs.copyFileSync(`${file}-journal`, `${file}.cut-journal`);
    db.exec('ROLLBACK');
    db.close();
    expect(fs.statSync(`${file}.cut`).size > fs.statSync(file).size, 'the half-written library was not made');
    fs.renameSync(`${file}.cut`, file);
    fs.renameSync(`${file}.cut-journal`, `${file}-journal`);
    s = await D.startServer(dir);
    await s.stop();
    const after = D.readDb(dir);
    eq([after.meta.libraryId, Object.keys(after.items)], [before.meta.libraryId, Object.keys(before.items)], 'the library after a cut in the middle of a write');
    expect(!fs.readdirSync(dir).some((n) => /damaged/.test(n)), 'a half-written library was taken for damaged');
  } finally {
    rm(dir);
  }
}
async function crashes() {
  await halfWritten();
  const steps = ['planned', 'running', 'tmp', 'tmp:7', 'copied', 'copied:9', 'linked', 'linked:6', 'placed', 'placed:8', 'meta', 'meta:3', 'stored', 'stored:3', 'reserved', 'reserved:6'];
  await Promise.all([0, 1, 2, 3].map(async (lane) => {
    for (const step of steps.filter((_, i) => i % 4 === lane)) {
      const t = setting(`impcrash-${step.replace(':', '')}`);
      const { dir, a, pv, good } = t;
      const before = tree(a.root);
      let s = await D.startServer(dir, { env: { ALLMYLIFE_TEST_CRASH: `import-${step}`, ALLMYLIFE_TEST_GROUP: '4', ...(step.startsWith('reserved') ? { ALLMYLIFE_TEST_NO_LINKS: '1' } : {}) } });
      try {
        let c = client(s.port);
        await c.plan(a.root);
        await c.folder(pv);
        // A stranger's file with a name like our half-written ones: never touched.
        fs.mkdirSync(path.join(pv, 'Photos Archive', 'Family'), { recursive: true });
        const stranger = path.join(pv, 'Photos Archive', 'Family', `old.bmp.someoneelse${F.TMP_END}`);
        fs.writeFileSync(stranger, 'not ours');
        await c.api('POST', '/import/start', { options: { timeline: true } }).catch(() => {});
        await Promise.race([s.dead, new Promise((_, no) => setTimeout(() => no(new Error('the kill never came')), 40000))]);
        s = await D.startServer(dir);
        c = client(s.port);
        const st = await c.status();
        if (step === 'planned') {
          // Its journal was never whole: forgotten, nothing was copied.
          expect(st.job === null && pvFiles(pv).length === 1, 'a plan that was never finished was kept');
          await c.plan(a.root);
          await c.run({ timeline: true });
        } else {
          expect(st.job && st.job.phase === 'paused' && st.job.why === 'closed', `the import is not waiting to be continued: ${JSON.stringify(st)}, ${JSON.stringify(library(dir).imports)}, ${library(dir).journal.length} rows, ${library(dir).items.length} items`);
          await c.ok('POST', '/import/continue', { id: st.job.id });
          const end = (await c.phase('done')).job;
          eq([end.added, end.already, end.twice, end.failed], [good.length - 1, 1, 1, 0], 'added, already, failed after continuing');
        }
        expect(fs.existsSync(stranger), 'a half-written file that was not ours was removed');
        fs.rmSync(stranger);
        const l = whole(dir, pv, 'after continuing');
        eq(l.items.length, good.length - 1, 'the pictures');
        expect(!Object.keys(tree(pv)).some((f) => / \(2\)/.test(f)), `a copy was made twice: ${pvFiles(pv).filter((f) => / \(2\)/.test(f))}`);
        eq(l.journal.length, 0, 'the journal rows left');
        eq(tree(a.root), before, 'the archive as it was');
      } catch (err) {
        throw new Error(`killed at ${step}: ${err.message}\n${s.err().slice(0, 600)}`);
      } finally {
        await s.stop();
        t.end();
      }
    }
  }));
}

// ---------- pausing, cancelling, and folders that go away ----------
async function pauses() {
  const t = setting('imppause');
  const { dir, a, pv, good } = t;
  // Enough to be in the middle of.
  const big = (folder, n) => {
    for (let i = 0; i < n; i++) fs.writeFileSync(path.join(folder, `big${String(i).padStart(2, '0')}.bmp`), Buffer.concat([fs.readFileSync(path.join(a.root, 'Family/old.bmp')), crypto.randomBytes(6e6)]));
  };
  big(path.join(a.root, 'Videos'), 60);
  const all = good.length - 1 + 60;
  const s = await D.startServer(dir, { env: { ALLMYLIFE_TEST_GROUP: '3' } });
  const c = client(s.port);
  const some = (n) => waitFor(() => library(dir).live.length >= n, `${n} pictures`, 30000);
  try {
    await c.folder(pv);
    // A look can be stopped, and forgotten.
    await c.ok('POST', '/import/scan', { source: await c.offer({ paths: [a.root] }) });
    await c.ok('POST', '/import/cancel', {});
    await c.phase(null);
    await c.plan(a.root);
    await c.ok('POST', '/import/start', { options: {} });
    await some(6);
    expect((await c.api('POST', '/import/scan', { source: await c.offer({ paths: [a.root] }) })).status === 409, 'a second import could start during the first');
    const paused = (await c.ok('POST', '/import/pause', {})).job;
    expect(paused.phase === 'paused' && paused.why === 'you' && paused.done < paused.total, `pausing left it ${JSON.stringify(paused)}`);
    let l = whole(dir, pv, 'paused');
    // The archive's drive is unplugged.
    fs.renameSync(a.root, `${a.root} gone`);
    await c.ok('POST', '/import/continue', { id: paused.id });
    eq((await c.phase('paused')).job.why, 'source-gone', 'continuing without the archive');
    fs.renameSync(`${a.root} gone`, a.root);
    // Then the folder's own drive.
    fs.renameSync(pv, `${pv} gone`);
    const refused = await c.api('POST', '/import/continue', { id: paused.id });
    expect(refused.status === 409 && /can’t be reached/.test(refused.json.error), `continuing without the folder answered ${refused.status}`);
    expect(!fs.existsSync(pv), 'an empty folder was made where the missing one should be');
    eq((await D.request(s.port, 'GET', `/pv/${l.items[0].file.slice(3).split('/').map(encodeURIComponent).join('/')}`)).status, 503, 'a picture while its folder is away');
    fs.renameSync(`${pv} gone`, pv);
    // It goes away in the middle of copying (its mark can't be read any more).
    await c.ok('POST', '/import/continue', { id: paused.id });
    await some(l.items.length + 4);
    fs.renameSync(path.join(pv, F.HOME, 'folder.json'), path.join(pv, F.HOME, 'x.json'));
    // (Windows refuses while the import writes in it; its mark is gone, so it stops at the next file.)
    await waitFor(() => {
      try {
        fs.renameSync(path.join(pv, F.HOME, 'meta'), path.join(pv, F.HOME, 'meta-away'));
        return true;
      } catch (err) {
        if (err.code !== 'EPERM' && err.code !== 'EBUSY') throw err;
        return false;
      }
    }, 'the details to be let go');
    fs.writeFileSync(path.join(pv, F.HOME, 'meta'), '');
    const lost = (await c.phase(['paused', 'done'])).job;
    expect(lost.phase === 'paused' && lost.why === 'dest-gone', `without its folder the import is ${JSON.stringify(lost)}`);
    fs.rmSync(path.join(pv, F.HOME, 'meta'));
    fs.renameSync(path.join(pv, F.HOME, 'meta-away'), path.join(pv, F.HOME, 'meta'));
    fs.renameSync(path.join(pv, F.HOME, 'x.json'), path.join(pv, F.HOME, 'folder.json'));
    await c.ok('POST', '/import/continue', { id: paused.id });
    const done = (await c.phase('done')).job;
    eq([done.added, done.failed], [all, 0], 'the import after all that');
    whole(dir, pv, 'continued');
    // Cancelled in the middle, keeping what is done; then again, taking it away.
    const second = path.join(t.box, 'Second');
    fs.mkdirSync(second);
    big(second, 60);
    await c.plan(second);
    await c.ok('POST', '/import/start', { options: {} });
    await some(all + 6);
    await c.ok('POST', '/import/cancel', {});
    expect((await c.status()).job === null, 'a cancelled import is still shown');
    l = whole(dir, pv, 'cancelled');
    const kept = l.live.length - all;
    expect(kept >= 6 && kept < 60 && l.journal.length === 0, `cancelling kept ${kept} pictures and ${l.journal.length} journal rows`);
    await c.plan(second);
    await c.ok('POST', '/import/start', { options: {} });
    await some(all + kept + 6);
    const out = await c.ok('POST', '/import/cancel', { remove: true });
    l = whole(dir, pv, 'cancelled and removed');
    expect(out.removed >= 6 && l.live.length === all + kept, `cancelling and removing left ${l.live.length} pictures instead of ${all + kept}`);
    expect(!s.err(), `the server reported: ${s.err().slice(0, 400)}`);
  } finally {
    await s.stop();
    t.end();
  }
}

// ---------- the backup, Undo and emptying ----------
async function backups() {
  const browser = require('./browser.cjs');
  const t = setting('impbackup');
  const { dir, a, pv } = t;
  const b = await browser.open({ dataDir: dir, width: 1400, height: 900, env: { ALLMYLIFE_TEST_HOOKS: '1' } });
  try {
    const c = client(b.port);
    await b.waitFor('window.__allmylifeUndo && __allmylifeUndo.lib && __allmylifeUndo.lib.state().loaded', 12000);
    const title = () => b.ev('__allmylifeUndo.data().events[1].title');
    const was = await title();
    // A change, then an import: the change can still be undone and redone, and the import stays.
    await b.ev(`__allmylifeUndo.change((d) => { d.events[1].title = 'Before the import'; }, 'Rename'); 1`);
    await b.ev('__allmylifeUndo.save()');
    await c.folder(pv);
    await c.plan(path.join(a.root, 'Family'));
    const r = await c.run({});
    await b.ev('__allmylifeUndo.lib.load(false)');
    eq(await b.ev('__allmylifeUndo.lib.state().items'), 4 + r.added, 'the items the page has after the import');
    const item = library(dir).byFile['Family/dated.png'];
    eq(await b.ev(`__allmylifeUndo.lib.item(${JSON.stringify(item.id)}).file`), item.file, 'the file the page has for a picture');
    await b.ev('Promise.resolve(__allmylifeUndo.undo()).then(() => 1)');
    eq(await title(), was, 'the title after Undo');
    await b.ev('Promise.resolve(__allmylifeUndo.redo()).then(() => 1)');
    eq(await title(), 'Before the import', 'the title after Redo');
    // A caption on an imported picture is a step like any other; a small picture made since doesn't spoil its Undo,
    // and the caption keeps the picture from Remove this import.
    expect(await b.ev(`__allmylifeUndo.lib.change('Caption', [['set', ${JSON.stringify(item.id)}, 'caption', 'Mine now']])`), 'a caption on an imported picture was refused');
    await b.ev('__allmylifeUndo.save()');
    const plan = await c.ok('GET', `/import/removal?id=${r.id}`);
    eq([plan.count, plan.keep.changed], [r.added - 1, 1], 'what removing would take after a caption');
    // The same picture from another folder joins an album: the caption still counts as the last change.
    fs.mkdirSync(path.join(t.box, 'Other'));
    fs.copyFileSync(path.join(a.root, 'Family/dated.png'), path.join(t.box, 'Other', 'same.png'));
    await c.plan(path.join(t.box, 'Other'));
    const other = await c.run({});
    eq([other.added, other.already], [0, 1], 'the same picture from another folder');
    await c.ok('POST', '/import/remove', { id: other.id });
    eq((await c.ok('GET', `/import/removal?id=${r.id}`)).keep.changed, 1, 'a caption forgotten by a later import');
    await D.testOp(b.port, 'importSeen', { rows: [{ id: item.id, shows: 1, thumb: `pv/${F.HOME}/thumbs/aa/${item.id}.jpg` }] });
    await b.ev('__allmylifeUndo.lib.load(false)');
    await b.ev('Promise.resolve(__allmylifeUndo.undo()).then(() => 1)');
    await b.ev('__allmylifeUndo.save()');
    eq([library(dir).db.items[item.id].caption, library(dir).db.items[item.id].shows], [null, 1], 'the caption after Undo, and the small picture');
    // The backup holds the imported pictures' records.
    const zip = await D.request(b.port, 'GET', '/api/backup.zip');
    const inside = path.join(t.box, 'from-zip.db');
    fs.writeFileSync(inside, D.zipFile(zip.buf, 'library.db'));
    const { DatabaseSync } = require('node:sqlite');
    const z = new DatabaseSync(inside, { readOnly: true });
    eq(z.prepare("SELECT COUNT(*) n FROM items WHERE file LIKE 'pv/%'").get().n, r.added, 'the imported pictures in the backup');
    z.close();
    expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ').slice(0, 300)}`);
  } finally {
    await b.close();
  }
  // The library as it was before the import is put back (the files stay): importing again copies nothing twice.
  const s = await D.startServer(dir);
  try {
    const c = client(s.port);
    const l = whole(dir, pv, 'before the restore');
    const db = path.join(t.box, 'before.db');
    const { DatabaseSync } = require('node:sqlite');
    const raw = new DatabaseSync(path.join(dir, 'library.db'), { readOnly: true });
    raw.prepare('VACUUM INTO ?').run(db);
    raw.close();
    const old = new DatabaseSync(db);
    old.exec("DELETE FROM items WHERE file LIKE 'pv/%'; DELETE FROM import_items; DELETE FROM imports; DELETE FROM albums; DELETE FROM album_items; DELETE FROM meta WHERE key LIKE 'pv%';");
    old.close();
    const { mark } = JSON.parse((await D.request(s.port, 'POST', '/api/library/restore', { body: fs.readFileSync(db) })).body);
    const tl = D.savedFile(dir);
    const put = await D.putTimeline(s.port, { ...tl, libRestore: mark, updatedAt: '2031-01-01T00:00:00.000Z' }, tl.updatedAt || '');
    expect(put.status === 200 && !library(dir).items.length, `the restore did not happen: ${put.status} ${put.body}`);
    // Where the files are is not taken back in time: a backup from before the folder (or before it moved) still finds it.
    eq((await c.ok('GET', '/folder')).dir, pv, 'the folder after restoring a library from before it');
    const files = pvFiles(pv);
    await c.plan(path.join(a.root, 'Family'));
    await c.run({});
    eq(pvFiles(pv), files, 'the files after importing again into a restored library');
    const l2 = whole(dir, pv, 'imported into the restored library');
    eq(l2.items.length, l.items.length, 'the items after importing again');
    // Emptying Recently deleted: only the files of what was deleted go, and only when nothing names them.
    const [x, y, z] = l2.live;
    const doc = D.savedFile(dir);
    doc.events[1].items = [y.id];
    await D.putTimeline(s.port, { ...doc, updatedAt: '2031-01-02T00:00:00.000Z' }, doc.updatedAt);
    await D.testOp(s.port, 'write', { by: 'bg', items: [x, y].map((i) => ({ id: i.id, deleted_at: '2030-01-01T00:00:00.000Z' })) });
    fs.renameSync(path.join(pv, F.HOME), path.join(t.box, 'home-away'));
    let e = await D.testOp(s.port, 'empty', { ids: [x.id, y.id, z.id] });
    eq([e.removed.length, e.kept.length], [0, 3], 'emptying while the folder is away');
    fs.renameSync(path.join(t.box, 'home-away'), path.join(pv, F.HOME));
    // The library the restore replaced still names the file, and Undo of the restore would bring it back.
    e = await D.testOp(s.port, 'empty', { ids: [x.id] });
    expect(!e.removed.length && /kept copy/.test(e.kept[0].why), `emptying took a file a replaced library holds: ${JSON.stringify(e)}`);
    for (const n of fs.readdirSync(path.join(dir, 'backups'))) if (/^library-/.test(n)) fs.rmSync(path.join(dir, 'backups', n));
    e = await D.testOp(s.port, 'empty', { ids: [x.id, y.id, z.id] });
    eq(e.removed, [x.id], 'what emptying removed');
    eq(pvFiles(pv), files.filter((f) => f !== x.file.slice(3)), 'the files after emptying');
    // A memory lists y. That alone doesn't keep it (a memory lists its deleted pictures too, hidden): the daily
    // copy of the timeline from before it was deleted does, and without that copy it goes.
    expect(/daily copy of the timeline/.test(e.kept.find((k) => k.id === y.id).why), `why a memory's deleted picture stays: ${JSON.stringify(e.kept)}`);
    for (const n of fs.readdirSync(path.join(dir, 'backups'))) if (/^allmylife-/.test(n)) fs.rmSync(path.join(dir, 'backups', n));
    e = await D.testOp(s.port, 'empty', { ids: [y.id, z.id] });
    eq([e.removed, e.kept.map((k) => k.id)], [[y.id], [z.id]], 'emptying a memory\'s deleted picture that no copy needs');
    eq(pvFiles(pv), files.filter((f) => f !== x.file.slice(3) && f !== y.file.slice(3)), 'the files after emptying that one');
    // Gone for good, then imported again: new copies.
    await c.plan(path.join(a.root, 'Family'));
    eq((await c.run({})).added, 2, 'emptied pictures, imported again');
    expect(!s.err(), `the server reported: ${s.err().slice(0, 400)}`);
  } finally {
    await s.stop();
    t.end();
  }
}

// ---------- emptying imported pictures, through the window ----------
async function emptied({ shots } = {}) {
  const browser = require('./browser.cjs');
  const t = setting('impempty');
  const { dir, box, a, pv } = t;
  const bmp = fs.readFileSync(path.join(a.root, 'Family/old.bmp'));
  const trip = path.join(box, 'Trip');
  const put = (f) => (fs.mkdirSync(path.dirname(path.join(trip, f)), { recursive: true }), fs.writeFileSync(path.join(trip, f), Buffer.concat([bmp, crypto.randomBytes(16)])));
  ['plain.bmp', 'Sub/behind.bmp', 'Sub/other.bmp', 'later.bmp', 'stays.bmp'].forEach(put);
  const originals = tree(trip);
  const b = await browser.open({ dataDir: dir, width: 1400, height: 900, env: { ALLMYLIFE_TEST_HOOKS: '1' } });
  try {
    const c = client(b.port);
    await b.waitFor('window.__allmylifeUndo && __allmylifeUndo.lib && __allmylifeUndo.lib.state().loaded', 12000);
    // A file's own name in a memory's words says nothing about the file.
    await b.ev(`__allmylifeUndo.change((d) => { d.events[1].title = 'plain.bmp'; }, 'Rename'); 1`);
    await b.ev('__allmylifeUndo.save()');
    await c.folder(pv);
    await c.plan(trip);
    eq((await c.run({})).added, 5, 'the pictures brought in');
    await waitFor(async () => (await c.status()).looksLeft === 0 || null, 'the small pictures', 20000).catch(() => {});
    const lib = library(dir);
    const it = (f) => lib.byFile[`Trip/${f}`];
    const file = (f) => path.join(pv, 'Trip', ...f.split('/'));
    const bin = async (...names) => {
      await D.testOp(b.port, 'write', { by: 'bg', items: names.map((f) => ({ id: it(f).id, deleted_at: new Date().toISOString() })) });
      await b.ev('__allmylifeUndo.lib.load(false)');
    };
    const empty = (...names) => c.ok('POST', '/empty', { ids: names.map((f) => it(f).id) });

    // A normal one goes, with its file; one that isn't in Recently deleted doesn't.
    await bin('plain.bmp');
    let e = await empty('plain.bmp', 'stays.bmp');
    eq([e.removed, e.kept.map((k) => k.id)], [[it('plain.bmp').id], [it('stays.bmp').id]], 'emptying a normal one');
    expect(!fs.existsSync(file('plain.bmp')) && fs.existsSync(file('stays.bmp')), 'emptying removed the wrong file, or none');

    // The folder a picture is in became a junction to the originals: the original survives, and it stays listed.
    fs.renameSync(file('Sub'), path.join(box, 'sub-away'));
    fs.symlinkSync(path.join(trip, 'Sub'), file('Sub'), 'junction');
    await bin('Sub/behind.bmp', 'later.bmp');
    e = await empty('Sub/behind.bmp', 'later.bmp');
    eq([e.removed, e.kept.map((k) => k.id)], [[it('later.bmp').id], [it('Sub/behind.bmp').id]], 'emptying one behind a junction beside a normal one');
    expect(/isn’t really in/.test(e.kept[0].why) && !fs.existsSync(file('later.bmp')), `why it stayed: ${e.kept[0].why}`);
    eq(tree(trip), originals, 'the originals after emptying through a junction');
    let ck = await c.ok('GET', '/check');
    expect(!ck.away && ck.files['pv/Trip/stays.bmp'] && !ck.files['pv/Trip/Sub/behind.bmp'] && !Object.keys(ck.files).some((f) => f.includes(`${F.HOME}/meta`)), `what Check library found: ${Object.keys(ck.files).join(', ')}`);
    fs.rmdirSync(file('Sub'));
    fs.renameSync(path.join(box, 'sub-away'), file('Sub'));

    // The drive is away: nothing goes, nothing is called missing, and the window says why.
    fs.renameSync(pv, `${pv}-away`);
    ck = await c.ok('GET', '/check');
    expect(ck.away && !Object.keys(ck.files).some((f) => f.startsWith('pv/')), 'Check library did not notice the drive is away');
    const say = () => b.ev(`(document.querySelector('#modal') || {}).textContent || ''`).then((x) => x.replace(/\s+/g, ' '));
    const says = (re, what) => waitFor(async () => re.test(await say()) || null, what, 8000).catch(async () => { throw new Error(`${what}: ${await say()}`); });
    await b.ev('__allmylifeUndo.lib.load(false)');
    await b.key('p');
    await b.waitFor('__allmylifePhotos.state().open', 4000);
    await b.click('[data-pw-check]');
    await says(/files couldn’t be checked.*Photos and Videos folder can’t be reached/, 'Check library while the drive is away');
    expect(!/missing/.test(await say()), `files on a drive that is away are called missing: ${await say()}`);
    if (shots) await b.shot(path.join(shots, 'photos-10-check-away.png'));
    await b.key('Escape');
    await b.click('[data-pw-view="deleted"]');
    await b.click('[data-pw-empty-bin]');
    await says(/for good\?/, 'the question before emptying');
    await b.click('#modal [data-yes]');
    await says(/Nothing was deleted yet.*Photos and Videos folder can’t be reached/, 'emptying while the drive is away');
    expect(!/daily copy/.test(await say()), `the wrong reason: ${await say()}`);
    if (shots) await b.shot(path.join(shots, 'photos-11-empty-away.png'));
    await b.key('Escape');
    fs.renameSync(`${pv}-away`, pv);
    expect(fs.existsSync(file('Sub/behind.bmp')) && !library(dir).db.items[it('Sub/behind.bmp').id].state.includes('gone'), 'a picture went while its drive was away');

    // Back again: now it goes, and the original is still there.
    e = await empty('Sub/behind.bmp');
    eq(e.removed, [it('Sub/behind.bmp').id], 'emptying once the drive is back');
    eq(pvFiles(pv), ['Trip/Sub/other.bmp', 'Trip/stays.bmp'], 'the files left after that');

    // Another picture took its place, its size and its time the same: it stays.
    const own = [fs.readFileSync(file('Sub/other.bmp')), fs.statSync(file('Sub/other.bmp'))];
    const swap = (bytes) => (fs.writeFileSync(file('Sub/other.bmp'), bytes), fs.utimesSync(file('Sub/other.bmp'), own[1].atime, own[1].mtime));
    const theirs = Buffer.concat([own[0].subarray(0, own[0].length - 16), crypto.randomBytes(16)]);
    swap(theirs);
    await bin('Sub/other.bmp');
    e = await empty('Sub/other.bmp');
    expect(!e.removed.length && /changed since/.test(e.kept[0].why) && fs.readFileSync(file('Sub/other.bmp')).equals(theirs), `another picture in its place, of the same size and time: ${JSON.stringify(e)}`);
    swap(own[0]);

    // Two pictures share a file, and another program has the second one's small picture open: both stay whole.
    const thumb = (n) => path.join(pv, F.HOME, 'thumbs', 'aa', n);
    fs.mkdirSync(path.dirname(thumb('x')), { recursive: true });
    fs.writeFileSync(thumb('twin.jpg'), 'small');
    const one = it('stays.bmp').id;
    await D.testOp(b.port, 'write', { by: 'bg', items: [{ id: 'Ltwin00000000001', kind: 'photo', state: 'stored', file: 'pv/Trip/STAYS.bmp', thumb: `pv/${F.HOME}/thumbs/aa/twin.jpg`, deleted_at: new Date().toISOString() }] });
    await bin('stays.bmp');
    const lock = spawn('powershell', ['-NoProfile', '-Command', `$f = [IO.File]::Open('${thumb('twin.jpg').replace(/'/g, "''")}', 'Open', 'Read', 'None'); 'locked'; [Console]::In.ReadLine() | Out-Null; $f.Close()`], { stdio: 'pipe', windowsHide: true });
    await new Promise((resolve) => lock.stdout.once('data', resolve));
    e = await c.ok('POST', '/empty', { ids: [one, 'Ltwin00000000001'] });
    eq([e.removed, e.kept.map((k) => [k.id, k.kind]).sort()], [[], [[one, 'file'], ['Ltwin00000000001', 'file']].sort()], 'emptying two that share a file, one locked');
    expect(fs.existsSync(file('stays.bmp')) && fs.existsSync(thumb('twin.jpg')), 'a file of a picture that stays was removed');
    const gone = new Promise((resolve) => lock.once('exit', resolve));
    lock.stdin.end('\n');
    await gone;

    // Changed under one of the two: the one without a fingerprint of its own doesn't let it through.
    const both = file('stays.bmp');
    const kept = [fs.readFileSync(both), fs.statSync(both)];
    fs.writeFileSync(both, Buffer.concat([kept[0].subarray(0, kept[0].length - 1), Buffer.from([kept[0][kept[0].length - 1] ^ 1])]));
    fs.utimesSync(both, kept[1].atime, new Date(kept[1].mtimeMs + 1500));
    e = await c.ok('POST', '/empty', { ids: [one, 'Ltwin00000000001'] });
    expect(!e.removed.length && e.kept.every((k) => /changed since/.test(k.why)) && fs.existsSync(both), `two that share a changed file: ${JSON.stringify(e)}`);
    fs.writeFileSync(both, kept[0]);
    fs.utimesSync(both, kept[1].atime, kept[1].mtime);

    // Changed since it was stored (same size, another time): not AllMyLife's copy any more.
    const other = file('Sub/other.bmp');
    const was = fs.readFileSync(other);
    const st = fs.statSync(other);
    fs.writeFileSync(other, Buffer.concat([was.subarray(0, was.length - 1), Buffer.from([was[was.length - 1] ^ 1])]));
    await bin('Sub/other.bmp');
    e = await empty('Sub/other.bmp');
    expect(!e.removed.length && /changed since/.test(e.kept[0].why) && fs.existsSync(other), `a picture changed outside AllMyLife was emptied: ${JSON.stringify(e)}`);
    // The same bytes with another time are still its copy (a drive or a copy program can change the time).
    fs.writeFileSync(other, was);
    expect(Math.abs(fs.statSync(other).mtimeMs - st.mtimeMs) > 2000, 'the test needs another time on the file');
    eq(tree(trip), originals, 'the originals at the end');
  } finally {
    await b.close();
  }

  // Stopped dead with the files set aside: they come back. Once the library marked them gone: they go.
  try {
    const lib = library(dir);
    const at = (f) => lib.byFile[`Trip/${f}`].id;
    const aside = () => fs.readdirSync(path.join(pv, F.HOME, 'emptying'));
    const crash = async (step, ids) => {
      const s = await D.startServer(dir, { env: { ALLMYLIFE_TEST_CRASH: step } });
      await D.testOp(s.port, 'empty', { ids }).then(() => { throw new Error('it did not stop'); }, () => {});
      await s.stop().catch(() => {});
      expect(aside().length > 0, `nothing was set aside at ${step}`);
      const after = await D.startServer(dir);
      await client(after.port).ok('GET', '/check'); // (waits for what the stop left)
      return after;
    };
    let s = await crash('empty-aside', [at('Sub/other.bmp')]);
    try {
      eq([aside(), pvFiles(pv).map((f) => f.toLowerCase()).sort(), library(dir).db.items[at('Sub/other.bmp')].state], [[], ['trip/stays.bmp', 'trip/sub/other.bmp'].sort(), 'stored'], 'after a stop with the files set aside');
    } finally {
      await s.stop();
    }
    // Its name was taken meanwhile: both files stay, however often it is tried, until the name is free again.
    const real = path.join(pv, 'Trip', 'Sub', 'other.bmp');
    const mine = fs.readFileSync(real);
    s = await D.startServer(dir, { env: { ALLMYLIFE_TEST_CRASH: 'empty-aside' } });
    await D.testOp(s.port, 'empty', { ids: [at('Sub/other.bmp')] }).catch(() => {});
    await s.stop().catch(() => {});
    fs.writeFileSync(real, 'another file');
    s = await D.startServer(dir);
    try {
      for (let i = 0; i < 2; i++) {
        const r = await client(s.port).ok('POST', '/empty', { ids: [at('Sub/other.bmp')] });
        eq([r.removed, r.kept[0].kind, fs.readFileSync(real, 'utf8'), aside().length > 0], [[], 'file', 'another file', true], 'emptying again with an earlier one unfinished');
      }
      fs.rmSync(real);
      await client(s.port).ok('GET', '/check');
      expect(fs.readFileSync(real).equals(mine) && !aside().length, 'the file set aside did not come back');
    } finally {
      await s.stop();
    }
    s = await crash('empty-gone', [at('Sub/other.bmp')]);
    try {
      eq([aside(), pvFiles(pv).map((f) => f.toLowerCase()).sort(), library(dir).db.items[at('Sub/other.bmp')].state], [[], ['trip/stays.bmp'], 'gone'], 'after a stop once the picture was marked gone');
      // No import may run meanwhile: it could bring one of them back.
      const c = client(s.port);
      const many = path.join(box, 'Many');
      fs.mkdirSync(many);
      for (let i = 0; i < 60; i++) fs.writeFileSync(path.join(many, `${i}.bmp`), Buffer.concat([bmp, crypto.randomBytes(3e6)]));
      await c.plan(many);
      await c.ok('POST', '/import/start', { options: {} });
      const r = await c.api('POST', '/empty', { ids: [at('stays.bmp')] });
      eq(r.status, 409, 'emptying during an import');
      await c.phase('done');
    } finally {
      await s.stop();
    }
    eq(tree(trip), originals, 'the originals after the stops');
  } finally {
    t.end();
  }
}

// ---------- what a review found ----------
async function guards() {
  const { DatabaseSync } = require('node:sqlite');
  const { createEngine } = require('../lib/import-engine.cjs');
  const t = setting('impguard');
  const { dir, box, a, pv } = t;
  const folderOf = (name, files) => {
    for (const [f, bytes] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(box, name, f)), { recursive: true });
      fs.writeFileSync(path.join(box, name, f), bytes);
    }
    return path.join(box, name);
  };
  const bmp = fs.readFileSync(path.join(a.root, 'Family/old.bmp'));
  const pic = (n = 0) => Buffer.concat([bmp, crypto.randomBytes(16), Buffer.alloc(n, 7)]);
  let s = await D.startServer(dir);
  let c = client(s.port);
  try {
    // A plan that couldn't be written whole is forgotten, never continued as if it were.
    const asked = [];
    const half = createEngine({ db: async (op) => {
      asked.push(op);
      if (op === 'importRows') throw new Error('disk full');
      return op === 'importQuick' ? {} : [];
    } });
    const few = folderOf('Few', { 'x.bmp': pic() });
    await half.plan({ sources: [{ root: few, name: 'Few', files: null }], photosDir: dir });
    const why = await half.start({ id: 'half01', pv: { dir: pv, id: 'x', dataDir: dir } }).then(() => null, (err) => err.message);
    eq([why, asked.includes('importDrop'), asked.includes('importState')], ['disk full', true, false], 'half a plan');

    // Changed at the very end, with the same size and time: another file.
    await c.folder(pv);
    const tail = folderOf('Tail', { 'a.bmp': pic(400000) });
    await c.plan(tail);
    eq((await c.run({})).added, 1, 'a picture');
    const st = fs.statSync(path.join(tail, 'a.bmp'));
    const bytes = fs.readFileSync(path.join(tail, 'a.bmp'));
    bytes[bytes.length - 5] ^= 1;
    fs.writeFileSync(path.join(tail, 'a.bmp'), bytes);
    fs.utimesSync(path.join(tail, 'a.bmp'), st.atime, st.mtime);
    await c.plan(tail);
    eq((await c.run({})).added, 1, 'the same picture, changed at its end');
    const l = whole(dir, pv, 'after the change');
    // A stored copy something else changed since is no copy any more: the photo is brought in again.
    const kept = path.join(pv, 'Tail', 'a (2).bmp');
    expect(l.byFile['Tail/a (2).bmp'], 'the changed picture is not where it should be');
    const good = fs.readFileSync(kept);
    const bad = Buffer.from(good);
    bad.fill(9, bad.length - 1000);
    fs.writeFileSync(kept, bad);
    await c.plan(tail);
    eq((await c.run({})).added, 1, 'a picture whose stored copy was damaged');
    eq(sha(path.join(pv, 'Tail', 'a (3).bmp')), sha(path.join(tail, 'a.bmp')), 'its new copy');
    await D.testOp(s.port, 'write', { by: 'bg', items: [{ id: l.byFile['Tail/a (2).bmp'].id, state: 'gone' }] });
    fs.rmSync(kept);

    // A folder in Photos and Videos that is really a junction back to the originals.
    const linked = folderOf('Linked', { 'Sub/one.bmp': pic(), 'two.bmp': pic() });
    fs.mkdirSync(path.join(pv, 'Linked'));
    fs.symlinkSync(path.join(linked, 'Sub'), path.join(pv, 'Linked', 'Sub'), 'junction');
    await c.plan(linked);
    const r = await c.run({});
    eq([r.added, r.failed], [1, 1], 'a picture whose folder is a junction');
    expect(/link/.test((await c.ok('GET', `/import/files?id=${r.id}&what=failed`))[0].why), 'why it failed');
    await D.testOp(s.port, 'write', { by: 'bg', items: [{ id: 'Ljunction0000001', kind: 'photo', state: 'stored', file: 'pv/Linked/Sub/one.bmp', deleted_at: '2030-01-01T00:00:00.000Z' }] });
    const e = await D.testOp(s.port, 'empty', { ids: ['Ljunction0000001'] });
    expect(!e.removed.length && fs.existsSync(path.join(linked, 'Sub', 'one.bmp')), 'emptying removed an original through a junction');
    await D.testOp(s.port, 'write', { by: 'bg', items: [{ id: 'Ljunction0000001', state: 'gone' }] });
    fs.rmdirSync(path.join(pv, 'Linked', 'Sub'));

    // Stopped dead with the second of two equal pictures in place: continuing keeps that one, and copies none.
    const same = pic(3e6);
    const twins = folderOf('Twins', { 'a.bmp': same, 'b.bmp': same });
    await s.stop();
    s = await D.startServer(dir, { env: { ALLMYLIFE_TEST_CRASH: 'import-tmp' } });
    c = client(s.port);
    await c.plan(twins);
    await c.api('POST', '/import/start', { options: {} }).catch(() => {});
    await s.dead;
    fs.mkdirSync(path.join(pv, 'Twins'), { recursive: true });
    fs.copyFileSync(path.join(twins, 'b.bmp'), path.join(pv, 'Twins', 'b.bmp'));
    s = await D.startServer(dir);
    c = client(s.port);
    const { job } = await c.status();
    const other = await c.api('POST', '/folder', { folder: await c.offer({ dir: path.join(box, 'Elsewhere') }) });
    eq(other.status, 422, 'another folder chosen while an import waits');
    // Remove and Continue at the same moment: one of them, never both.
    const both = await Promise.all([c.api('POST', '/import/remove', { id: 'nothere00' }), c.api('POST', '/import/continue', { id: job.id })]);
    if (both[1].status !== 200) {
      eq(both[1].status, 409, 'continuing while an import is being removed');
      await c.ok('POST', '/import/continue', { id: job.id });
    }
    const end = (await c.phase('done')).job;
    eq([end.added, end.already, end.twice], [1, 0, 1], 'the two equal pictures');
    expect(whole(dir, pv, 'the equal pictures').byFile['Twins/b.bmp'], 'the copy that was in place was not kept');

    // Stopped between two of the same, the second one in first: they count as the one they are.
    const same2 = pic(3e6);
    const swap = folderOf('Swap', { 'a.bmp': same2, 'b.bmp': same2 });
    await s.stop();
    s = await D.startServer(dir, { env: { ALLMYLIFE_TEST_CRASH: 'import-tmp' } });
    c = client(s.port);
    await c.plan(swap);
    await c.api('POST', '/import/start', { options: {} }).catch(() => {});
    await s.dead;
    {
      const { DatabaseSync } = require('node:sqlite');
      const db = new DatabaseSync(path.join(dir, 'library.db'));
      const row = db.prepare(`SELECT import_id, rel FROM journal WHERE state = 'planned' AND info LIKE '%"o":1%' ORDER BY rowid DESC LIMIT 1`).get();
      db.prepare('INSERT OR REPLACE INTO import_items(import_id, rel, item_id, why) VALUES(?, ?, (SELECT id FROM items WHERE deleted_at IS NULL LIMIT 1), NULL)').run(row.import_id, row.rel);
      db.prepare(`UPDATE journal SET state = 'stored', info = '{"o":1}' WHERE import_id = ? AND rel = ?`).run(row.import_id, row.rel);
      db.close();
    }
    s = await D.startServer(dir);
    c = client(s.port);
    const { news } = (await c.status()).job;
    eq([news.done, news.total, news.bytes === news.bytesTotal], [1, 1, true], 'two of the same, one in');
    await c.ok('POST', '/import/cancel', {});

    // Cancelled while its originals are away.
    const many = folderOf('Many', Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`m${i}.bmp`, pic(6e6)])));
    await c.plan(many);
    await c.ok('POST', '/import/start', { options: {} });
    await waitFor(() => fs.existsSync(path.join(pv, 'Many')) && fs.readdirSync(path.join(pv, 'Many')).length > 3, 'some copies');
    await c.ok('POST', '/import/pause', {});
    fs.renameSync(many, `${many} away`);
    await c.ok('POST', '/import/cancel', {});
    eq((await c.status()).job, null, 'the cancelled import');
    fs.renameSync(`${many} away`, many);
    whole(dir, pv, 'cancelled without the originals');

    // A restore in the middle of an import: it stops first, and nothing it copied is lost or doubled.
    const lots = folderOf('Lots', Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`m${i}.bmp`, pic(6e6)])));
    const old = path.join(box, 'old.db');
    const raw = new DatabaseSync(path.join(dir, 'library.db'), { readOnly: true });
    raw.prepare('VACUUM INTO ?').run(old);
    raw.close();
    await c.plan(lots);
    await c.ok('POST', '/import/start', { options: {} });
    await waitFor(async () => {
      const at = (await c.status()).job;
      expect(at.phase !== 'done', 'the import was over before the restore');
      return at.phase === 'copying' && at.done > 3;
    }, 'copying');
    eq((await c.api('POST', '/import/remove', { id: job.id })).status, 409, 'removing one import while another copies');
    const { mark } = JSON.parse((await D.request(s.port, 'POST', '/api/library/restore', { body: fs.readFileSync(old) })).body);
    const tl = D.savedFile(dir);
    const put = await D.putTimeline(s.port, { ...tl, libRestore: mark, updatedAt: '2031-01-01T00:00:00.000Z' }, tl.updatedAt || '');
    eq([put.status, (await c.status()).job], [200, null], 'the restore during an import');
    const some = pvFiles(pv).filter((f) => f.startsWith('Lots/')).length;
    expect(some > 3 && some < 100, `the restore came after ${some} of 100 files`);
    await c.plan(lots);
    await c.run({});
    whole(dir, pv, 'imported again after the restore');
    expect(!pvFiles(pv).some((f) => /Lots\/.* \(2\)/.test(f)), 'a picture was copied twice');
    expect(!s.err(), `the server reported: ${s.err().slice(0, 400)}`);
  } finally {
    await s.stop();
    t.end();
  }
}

// ---------- the desktop app ----------
async function desktopLooks() {
  const dir = tmpDir('implooks');
  try {
    const src = path.join(dir, 'Camera');
    fs.mkdirSync(src);
    const demo = (n) => fs.readFileSync(path.join(__dirname, '..', 'demo', 'photos', n));
    // A real photo a camera held on its side: its pixels lie down, its EXIF says to turn them.
    const exif = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), A.tiff({ ifd0: [[0x0112, 3, 6]], exif: [[0x9003, 2, '2020:08:01 18:00:00']] })]);
    const app1 = Buffer.alloc(4);
    app1.writeUInt16BE(0xffe1, 0);
    app1.writeUInt16BE(exif.length + 2, 2);
    const one = fs.readFileSync(path.join(__dirname, 'fixtures', 'photo.jpg'));
    fs.writeFileSync(path.join(src, 'one.jpg'), Buffer.concat([one.subarray(0, 2), app1, exif, one.subarray(2)]));
    fs.writeFileSync(path.join(src, 'two & three #1.jpg'), demo('bookfair.jpg'));
    fs.copyFileSync(path.join(__dirname, '..', 'build', 'icon.png'), path.join(src, 'icon.png'));
    fs.writeFileSync(path.join(src, 'headers only.webp'), A.webp({ w: 400, h: 300 }));
    const cut = demo('lemontree.jpg');
    fs.writeFileSync(path.join(src, 'cut short.jpg'), cut.subarray(0, cut.indexOf(Buffer.from([0xff, 0xda])) + 400)); // its headers, and next to none of the picture
    for (const v of ['plays.mp4', 'silent.mp4', 'sound-does-not-play.mp4']) fs.copyFileSync(path.join(__dirname, 'fixtures', v), path.join(src, v));
    fs.writeFileSync(path.join(src, 'picture not there.mp4'), A.movie({ created: 0, codec: 'avc1', w: 640, h: 360 }));
    const { real } = require('../tools/make-real-photos.cjs');
    fs.writeFileSync(path.join(src, 'river.jpg'), real({ seed: 3, exif: A.tiff({ ifd0: [[0x0112, 3, 6]] }) }));
    const picks = path.join(dir, 'Copies');
    fs.mkdirSync(picks);
    const more = path.join(dir, 'More');
    fs.mkdirSync(more);
    for (let i = 0; i < 150; i++) fs.writeFileSync(path.join(more, `m${i}.jpg`), Buffer.concat([demo('bookfair.jpg'), crypto.randomBytes(3e6)]));
    const data = path.join(dir, 'data');
    fs.mkdirSync(path.join(data, 'photos'), { recursive: true });
    fs.writeFileSync(path.join(data, 'allmylife.json'), JSON.stringify({ version: 2, updatedAt: 'seed', settings: { seenVersion: require('../package.json').version, tourDone: true }, layers: [{ id: 'l1', name: 'Home', color: '#e8892d', kind: 'period' }], events: [] }));
    const report = path.join(dir, 'report.json');
    const pv = path.join(dir, 'pv', 'AllMyLife');
    const child = spawn(require('electron'), [path.join(__dirname, '..')], { env: { ...process.env, ALLMYLIFE_TEST_QUIET: '1', ALLMYLIFE_DATA_DIR: data, ALLMYLIFE_TEST_REPORT: report, ALLMYLIFE_TEST_IMPORT: src, ALLMYLIFE_TEST_PICK: picks, ALLMYLIFE_TEST_IMPORT_AGAIN: more, ALLMYLIFE_TEST_IMPORT_TO: pv, ELECTRON_ENABLE_LOGGING: '' }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let said = '';
    child.stdout.on('data', (d) => (said += d));
    child.stderr.on('data', (d) => (said += d));
    await new Promise((resolve) => {
      const t = setTimeout(() => (child.kill(), resolve()), 70000);
      child.on('exit', () => (clearTimeout(t), resolve()));
    });
    expect(fs.existsSync(report), `the app wrote no report: ${said.slice(0, 600)}`);
    const r = JSON.parse(fs.readFileSync(report, 'utf8'));
    expect(!r.error, `${r.error} ${said.slice(0, 600)}`);
    const c = r.checks.import;
    if (process.env.ALLMYLIFE_TEST_SAY) console.log(JSON.stringify(c, null, 1), said.slice(0, 1500));
    expect(c.available, 'importing is not there in the desktop app');
    eq(c.picked, { names: ['Camera'], count: 1 }, 'the folder picked');
    expect(/can’t open what was dropped/.test(c.madeUp), `a file the page made up was taken: ${c.madeUp}`);
    eq(c.dropped, ['one.jpg'], 'a dropped file');
    expect(c.suggested.state === 'none' && /AllMyLife/.test(c.suggested.suggested.dir), `the suggested folder: ${JSON.stringify(c.suggested)}`);
    eq([c.target.dir, c.target.problem, c.folder.state, c.folder.dir], [pv, null, 'ok', pv], 'the folder chosen');
    eq([c.awake, c.awakeAfter], [true, false], 'keeping the computer awake during and after');
    // Two videos can't be played here: they wait, with the reason; everything else is in.
    eq(c.waiting.map((x) => [x.path, x.why]), [['Camera/picture not there.mp4', 'does not play on this computer'], ['Camera/sound-does-not-play.mp4', 'its sound does not play on this computer']], 'the videos that wait');
    const of = (n) => c.shown.find((x) => x.file.endsWith(`/${n}`) || x.file.endsWith(`/${n.replace('.jpg', '.avif')}`));
    eq(c.shown.length, 8, 'the pictures and videos imported');
    const lies = [of('one.jpg').w, of('one.jpg').h];
    expect(lies[1] > lies[0], `the turned photo is ${lies}`);
    for (const n of ['one.jpg', 'two & three #1.jpg', 'icon.png', 'plays.mp4', 'silent.mp4', 'river.jpg']) {
      const x = of(n);
      expect(x && x.shows === 1 && x.small && x.full, `${n} has no small picture, or does not show: ${JSON.stringify(x)}`);
      expect(x.full[0] === x.w && x.full[1] === x.h && Math.max(...x.small) <= 640 && Math.abs(x.small[0] / x.small[1] - x.w / x.h) < 0.02, `${n}'s sizes are wrong: ${JSON.stringify(x)}`);
      expect(/^import:/.test(x.last_by), `making its small picture counts as changing ${n}`);
    }
    // Optimized: the app shows AVIF itself, the right way up, and other programs get a JPEG.
    eq([of('river.jpg').file, of('river.jpg').full], ['pv/Camera/river.avif', [800, 1200]], 'the optimized photo in the app');
    eq([c.copies.saved, fs.readdirSync(picks)], [1, ['River.jpg']], 'copies saved of it (its name before the import isn’t one the library knew)');
    const copy = await require('../public/mediameta.js').read(fs.readFileSync(path.join(picks, 'River.jpg')));
    eq([copy.format, copy.width, copy.height], ['jpeg', 800, 1200], 'the copy');
    expect(Math.abs(of('plays.mp4').secs - 2) < 0.2, `the video's length is ${of('plays.mp4').secs}`);
    eq([of('headers only.webp').shows, of('headers only.webp').small], [0, null], 'a photo that can not be shown');
    eq([of('cut short.jpg').shows, of('cut short.jpg').small], [0, null], 'a photo whose file is cut short (never a white picture)');
    eq(c.hidden, { visible: false, others: ['refused', 'refused', 'refused'] }, 'the hidden window');
    eq(c.grant, [206, 206, 404], 'a file given to it, twice, and after its look');
    expect(c.stall < 250, `the app stood still for ${c.stall} ms during the import`);
    // Closed while copying: the rest is offered at the next start, and nothing half-written is left.
    whole(data, pv, 'after closing');
    const l = library(data);
    expect(l.imports.some((i) => i.state === 'paused' && JSON.parse(i.info).why === 'closed') && l.journal.some((j) => j.state === 'planned'), `closing did not pause the import: ${JSON.stringify(l.imports)}`);
  } finally {
    rm(dir);
  }
}

// ---------- the list: several folders, one taken off, subfolders left out ----------
async function sourceList() {
  const t = setting('implist');
  const { dir, a, pv, box } = t;
  const full = path.join(box, 'full.txt'); // (see electron/library-worker.cjs)
  const s = await D.startServer(dir, { env: { ALLMYLIFE_TEST_FULL: full } });
  const c = client(s.port);
  const at = (...x) => path.join(a.root, ...x);
  const add = async (...paths) => {
    const r = await c.api('POST', '/import/scan', { source: await c.offer({ paths }), add: true });
    if (r.status !== 200) return r;
    const { job } = await c.phase('planned');
    return { status: 200, problem: job.problem, plan: await c.ok('GET', '/import/plan') };
  };
  const choose = async (what) => (await c.ok('POST', '/import/choose', what), c.ok('GET', '/import/plan'));
  const names = (p) => p.sources.map((x) => x.name);
  // Everything a plan says, except what is only about how it came to be.
  const says = ({ ms, filesPerSecond, missed, mark, left, albums, sources, ...rest }) => rest;
  const noLinks = (p) => ({ ...p, folder: null, links: [], totals: { ...p.totals, links: 0 } });
  const same = (one, two, what) => {
    const [x, y] = [says(one), says(two)];
    for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) eq(x[k], y[k], `${what}: “${k}”`);
  };
  const before = tree(a.root);
  let p0;
  try {
    await c.folder(pv);
    expect((await add(at('Family'))).status === 409, 'a folder joined a list that isn’t there');
    // One after the other gives the same as both at once.
    const both = await c.plan(at('Family'), at('Videos'));
    const first = await c.plan(at('Family'));
    let r = await add(at('Videos'));
    eq(names(r.plan), ['Family', 'Videos'], 'the list with two folders');
    same(r.plan, both, 'two folders, one after the other');
    // Taken off again.
    same(await choose({ remove: 'Videos' }), first, 'a folder taken off');
    expect((await c.api('POST', '/import/choose', { remove: 'Videos' })).status === 409 && (await c.api('POST', '/import/choose', { remove: 'Family' })).status === 409, 'a folder that is not there, or the last one, was taken off');
    // The same one again, one that isn't there: said, and the list stays.
    r = await add(at('Family'));
    expect(r.status === 422 && /on the list already/.test(r.json.error), `the same folder again: ${JSON.stringify(r)}`);
    r = await add(at('Nowhere'));
    expect(r.status === 422, `a folder that is not there: ${JSON.stringify(r)}`);
    same(await c.ok('GET', '/import/plan'), first, 'after what could not be added');
    eq((await c.status()).job.phase, 'planned', 'the list after what could not be added');
    // Single files join; more of them from one folder are one source.
    await add(at('Travels', 'Lisbon 2019'));
    const [f1, f2] = Object.keys(a.files).filter((k) => /^Videos\/[^/]+$/.test(k)).map((k) => at(...k.split('/')));
    await add(f1);
    r = await add(f1, f2);
    eq([r.plan.sources.length, r.plan.sources.filter((x) => x.loose).length, r.plan.albums.children[2].files], [3, 1, 2], 'single files on the list');
    // A folder around some of them takes their place, and what was left out of them stays left out.
    await c.plan(at('Travels'));
    await choose({ left: ['Travels/RAW'] });
    r = await add(a.root);
    eq([names(r.plan), r.plan.left], [['Photos Archive'], ['Photos Archive/Travels/RAW']], 'a folder around the one on the list');
    // Adding a folder that is in one already, but left out: it comes in.
    r = await add(at('Travels', 'RAW'));
    eq([names(r.plan), r.plan.left], [['Photos Archive'], []], 'a left out folder added');
    same(r.plan, await c.plan(a.root), 'nothing left out any more');

    // The same folder again, in other capitals, never ticks what was left out.
    await choose({ left: ['Photos Archive/Travels/RAW'] });
    r = await add(a.root.toUpperCase());
    expect(r.status === 422, `the same folder in capitals: ${JSON.stringify(r).slice(0, 300)}`);
    eq((await c.ok('GET', '/import/plan')).left, ['Photos Archive/Travels/RAW'], 'what was left out, after the same folder again');
    eq((await c.status()).job.mark, (await c.ok('GET', '/import/plan')).mark, 'the status after the same folder again');
    // A folder that is ticked already: said, and the list can still be imported (it keeps its mark).
    r = await add(at('Family'));
    expect(r.status === 422 && /on the list already/.test(r.json.error), `a ticked folder again: ${JSON.stringify(r).slice(0, 300)}`);
    // A single file of a folder left out: said, also beside something that joins.
    const raw = at('Travels', 'RAW', 'old copy.bmp');
    r = await add(raw);
    expect(r.status === 422 && /old copy\.bmp.*left out/.test(r.json.error), `a file of a folder left out: ${JSON.stringify(r).slice(0, 300)}`);
    const other = path.join(box, 'Other');
    fs.mkdirSync(other);
    fs.copyFileSync(at('Family', 'dated.png'), path.join(other, 'x.png'));
    r = await add(raw, other);
    expect(names(r.plan).length === 2 && /old copy\.bmp.*left out/.test(r.problem || ''), `a file of a folder left out, beside another folder: ${r.problem}`);
    // A file that came after the look, beside something that joins; one that was there says nothing.
    fs.copyFileSync(at('Family', 'dated.png'), path.join(other, 'later.png'));
    r = await add(path.join(other, 'later.png'), path.join(other, 'x.png'));
    expect(r.status === 422 && /“later\.png” wasn’t added: AllMyLife didn’t find it/.test(r.json.error), `a file made after the look: ${JSON.stringify(r).slice(0, 300)}`);
    eq((await c.status()).job.phase, 'planned', 'the list after a file made after the look');
    // A folder that came after the look, and one on the list behind a link: said, and the list stays.
    fs.mkdirSync(path.join(other, 'new'));
    r = await add(path.join(other, 'new'));
    expect(r.status === 422 && /didn’t find “new”/.test(r.json.error), `a folder made after the look: ${JSON.stringify(r).slice(0, 300)}`);
    const around = path.join(box, 'Around');
    fs.mkdirSync(around);
    fs.symlinkSync(other, path.join(around, 'link'), 'junction');
    await c.plan(path.join(around, 'link'));
    r = await add(around);
    expect(/can’t get to “link”/.test(r.problem || '') && names(r.plan).join() === 'link' && r.plan.fresh.photos === 1, `a folder around a link on the list: ${JSON.stringify([r.problem, r.plan && names(r.plan)])}`);
    fs.rmdirSync(path.join(around, 'link'));
    // Changed in another window, or an import begun there: neither is undone from here.
    p0 = await c.plan(at('Family'), at('Videos'));
    await choose({ left: ['Videos'], mark: p0.mark });
    expect((await c.api('POST', '/import/choose', { left: [], mark: p0.mark })).status === 409, 'choices from before a change were taken');
    // Many single files, twice: no long stop.
    const many = path.join(box, 'Many');
    fs.mkdirSync(many);
    const files = Array.from({ length: 3000 }, (_, i) => path.join(many, `${i}.txt`));
    for (const f of files) fs.writeFileSync(f, '');
    await c.plan(...files.slice(0, 2999));
    const t0 = Date.now();
    r = await add(...files);
    expect(r.plan.totals.files === 3000 && Date.now() - t0 < 4000, `3000 files on a list of 2999 took ${Date.now() - t0} ms and gave ${r.plan.totals.files}`);

    // Left out: every number is what it would be if those folders weren't there.
    const twin = path.join(box, 'twin', 'Photos Archive');
    fs.cpSync(a.root, twin, { recursive: true, preserveTimestamps: true, filter: (x) => !fs.lstatSync(x).isSymbolicLink() });
    fs.rmSync(path.join(twin, 'Travels', 'RAW'), { recursive: true });
    fs.rmSync(path.join(twin, 'Videos'), { recursive: true });
    const without = await c.plan(twin);
    await c.plan(a.root);
    const out = ['Photos Archive/Travels/RAW', ...Object.keys(a.files).filter((k) => /^Videos\//.test(k)).map((k) => `Photos Archive/${path.posix.dirname(k)}`), 'Photos Archive/Videos'];
    let p = await choose({ left: [...new Set(out), 'Photos Archive/not a folder'] });
    eq(p.left.slice().sort(), [...new Set(out)].sort(), 'what is left out');
    same(noLinks(p), noLinks(without), 'with folders left out');
    eq([p.folder.files, p.folder.files - p.folder.out, p.folder.names], [Object.keys(before).length, without.totals.files, ['RAW', 'Videos']], 'all there is, less what is left out');
    // Everything left out: nothing to start.
    const every = (n) => [n.path, ...n.children.flatMap(every)];
    p = await choose({ left: every(p.albums.children[0]) });
    eq([p.totals.files, p.fresh.photos + p.fresh.videos], [0, 0], 'with everything left out');
    expect((await c.api('POST', '/import/start', {})).status === 409, 'an import of nothing started');
    eq((await c.status()).job.phase, 'planned', 'after an import of nothing');
    // The page was looking at another plan.
    const old = p.mark;
    p = await choose({ left: [...new Set(out)] });
    expect((await c.api('POST', '/import/start', { mark: old })).status === 409, 'a plan that changed meanwhile was imported');

    // Stopping what is being added leaves the list as it was, whenever it comes.
    // late: the look is held at its last step until the stop is there, so it always comes in time.
    for (const ms of [0, 5, 20, 60, 150, 400, 'late']) {
      if (ms === 'late') fs.writeFileSync(full, 'slow:1500');
      await c.ok('POST', '/import/scan', { source: await c.offer({ paths: [twin] }), add: true });
      await new Promise((ok) => setTimeout(ok, Number(ms) || 0));
      await c.ok('POST', '/import/cancel', { adding: true });
      fs.rmSync(full, { force: true });
      const { job } = await c.phase('planned');
      const now = await c.ok('GET', '/import/plan');
      expect(job.mark === now.mark && !job.adding, `after stopping at ${ms} ms the status is ${JSON.stringify(job)}`);
      if (now.sources.length > 1) {
        expect(ms !== 'late', 'a stop that came in time added it');
        same(await choose({ remove: names(now)[1] }), p, `taken off after ${ms} ms`);
      } else same(now, p, `stopped after ${ms} ms`);
    }

    // The import copies what is ticked and nothing else.
    p = await c.ok('GET', '/import/plan');
    await c.ok('POST', '/import/start', { options: {}, mark: p.mark });
    await c.ok('POST', '/import/cancel', { look: true }); // another window lets go of the list it still shows
    await c.phase('done');
    const l = whole(dir, pv, 'an import with folders left out');
    expect(l.live.length === p.fresh.photos + p.fresh.videos && l.live.length > 5, `${l.live.length} came in instead of ${p.fresh.photos + p.fresh.videos}`);
    expect(!l.items.some((i) => /[\\/](Videos|RAW)[\\/]/.test(i.src_path)) && !l.albums.some((x) => /Videos|RAW/.test(x)), `something left out came in: ${l.items.map((i) => i.src_path)} ${l.albums}`);
    eq(tree(a.root), before, 'the archive changed');
    expect(!s.err(), `the server reported: ${s.err().slice(0, 400)}`);
  } finally {
    await s.stop();
    t.end();
  }
}

// The same list in the engine alone, where the moment of a stop can be chosen and a folder can be closed.
async function listEngine() {
  const box = tmpDir('listengine');
  const { createEngine } = require('../lib/import-engine.cjs');
  const jpg = (...p) => {
    const f = path.join(box, ...p);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, Buffer.concat([A.jpeg({}), crypto.randomBytes(8)]));
  };
  jpg('A', 'one.jpg');
  jpg('A', 'Private', 'two.jpg');
  fs.mkdirSync(path.join(box, 'B'));
  fs.writeFileSync(path.join(box, 'B', 'notes.xmp'), '<x/>');
  const src = (...p) => ({ root: path.join(box, ...p), name: p[p.length - 1], files: null });
  const readdir = fs.promises.readdir;
  try {
    const rows = [];
    const e = createEngine({ db: async (op, q) => (op === 'importRows' ? void rows.push(...q.rows.map((r) => r[0])) : op === 'importQuick' ? {} : []) });
    const plan = async (q) => JSON.parse(await e.plan({ photosDir: box, ...q }));
    await plan({ sources: [src('A')] });
    let p = JSON.parse(e.choose({ left: ['A/Private'] }).text);
    // Stopped at every moment while something without photos joins: the plan stays the one there was.
    let stopped = 0;
    for (let turns = 0; turns < 60; turns++) {
      const run = e.plan({ sources: [src('B')], photosDir: box, keep: ['A'] }).then(() => 'in', (err) => err.name);
      for (let i = 0; i < turns; i++) await new Promise((ok) => setImmediate(ok));
      await e.halt('cancel');
      if ((await run) === 'AbortError') stopped++;
      p = JSON.parse(e.choose({ back: p.mark }).text);
      eq([p.sources.map((x) => x.name), p.left, p.fresh.photos], [['A'], ['A/Private'], 1], `stopped after ${turns} turns`);
    }
    expect(stopped > 0, 'no look was ever stopped');
    // A folder ticked by adding it, then stopped before the answer was used.
    expect(e.choose({ tick: [path.join(box, 'A', 'Private')] }).changed, 'a folder left out did not come in by adding it');
    p = JSON.parse(e.choose({ back: p.mark }).text);
    eq([p.left, p.fresh.photos], [['A/Private'], 1], 'a ticked folder, stopped');
    // A folder around the one on the list, which Windows keeps closed from there: refused, the list stays.
    await plan({ sources: [src('A', 'Private')] });
    for (const shut of [path.join(box, 'A'), path.join(box, 'A', 'Private')]) {
      fs.promises.readdir = (d, o) => (path.resolve(String(d)) === shut ? Promise.reject(Object.assign(new Error('no'), { code: 'EACCES' })) : readdir(d, o));
      const err = await plan({ sources: [src('A')], keep: [] }).then(() => null, (x) => x);
      fs.promises.readdir = readdir;
      expect(err && /can’t get to “Private”/.test(err.message), `a closed folder took the place of one on the list: ${err && err.message}`);
    }
    await plan({ sources: [{ ...src('A', 'Private'), files: [path.join(box, 'A', 'Private', 'two.jpg')] }] });
    fs.promises.readdir = (d, o) => (path.resolve(String(d)) === path.join(box, 'A', 'Private') ? Promise.reject(Object.assign(new Error('no'), { code: 'EACCES' })) : readdir(d, o));
    const err = await plan({ sources: [src('A')], keep: [] }).then(() => null, (x) => x);
    expect(err && /can’t get to “Private”/.test(err.message), 'a closed folder took the place of single files');
  } finally {
    fs.promises.readdir = readdir;
    rm(box);
  }
}

// ---------- what an audit found: each by itself, so one run names all that is wrong ----------
async function audited() {
  const { createEngine } = require('../lib/import-engine.cjs');
  const wrong = [];
  const check = async (name, fn) => {
    const dir = D.seedDir('impaudit');
    const box = tmpDir('impaudit-files');
    const pv = path.join(box, 'Pictures', 'AllMyLife');
    const put = (folder, files) => {
      for (const [n, b] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(box, folder, n)), { recursive: true });
        fs.writeFileSync(path.join(box, folder, n), b);
      }
      return path.join(box, folder);
    };
    const s = await D.startServer(dir);
    try {
      const c = client(s.port);
      await c.folder(pv);
      await fn({ dir, box, pv, put, c, s, write: (items, by) => edit(dir, items, by), of: (n) => library(dir).items.find((i) => path.basename(i.src_path) === n) });
      expect(!s.err(), `the server reported: ${s.err().slice(0, 400)}`);
    } catch (err) {
      wrong.push(`${name}: ${err.message}`);
    } finally {
      await s.stop();
      rm(dir);
      rm(box);
    }
  };
  // What the person changed meanwhile, straight in the library's file.
  const edit = (dir, items, by) => {
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(path.join(dir, 'library.db'));
    try {
      db.exec('PRAGMA busy_timeout = 5000');
      for (const { id, ...set } of items) db.prepare(`UPDATE items SET ${Object.keys(set).map((k) => `${k} = ?`).join(', ')}, last_by = ? WHERE id = ?`).run(...Object.values(set), by, id);
    } finally {
      db.close();
    }
  };
  const pic = (n) => A.jpeg({ w: 100 + n, h: 80 });
  const some = (n, from = 0) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`${from + i}.jpg`, pic(from + i)]));

  // Paused with files still to come: removed, they would be forgotten, and Undo couldn't go on with them.
  await check('a paused import', async ({ dir, c, put }) => {
    await c.plan(put('A', { ...some(6), 'big.jpg': Buffer.concat([pic(50), Buffer.alloc(60 * 1024 * 1024, 7)]) }));
    const { id } = await c.ok('POST', '/import/start', { options: {} });
    await c.ok('POST', '/import/pause', {});
    const { job } = await c.phase('paused');
    const left = library(dir).journal.length;
    expect(left > 0, 'nothing was left to copy, so this shows nothing');
    eq([(await c.api('GET', `/import/removal?id=${id}`)).status, (await c.api('POST', '/import/remove', { id })).status], [409, 409], 'asked to remove it');
    eq([library(dir).journal.length, library(dir).imports[0].state, (await c.status()).job.id], [left, 'paused', job.id], 'the import after that');
    await c.ok('POST', '/import/continue', { id });
    eq((await c.phase('done')).job.added, 7, 'and it goes on');
  });

  // Trying an older import's failed files again while another one is paused: that one would lose its line, with its Continue.
  await check('two at once', async ({ dir, c, put }) => {
    const b = put('B', some(3));
    await c.plan(b);
    fs.rmSync(path.join(b, '1.jpg'));
    const old = await c.run({});
    eq(old.failed, 1, 'the older import');
    fs.writeFileSync(path.join(b, '1.jpg'), pic(1));
    await c.plan(put('A', { ...some(3, 10), 'big.jpg': Buffer.concat([pic(50), Buffer.alloc(60 * 1024 * 1024, 7)]) }));
    const { id } = await c.ok('POST', '/import/start', { options: {} });
    await c.ok('POST', '/import/pause', {});
    await c.phase('paused');
    eq([(await c.api('POST', '/import/continue', { id: old.id })).status, (await c.status()).job.id], [409, id], 'trying the older one again');
    await c.ok('POST', '/import/continue', { id });
    await c.phase('done');
    await c.ok('POST', '/import/continue', { id: old.id });
    eq([(await c.phase('done')).job.failed, library(dir).live.length], [0, 7], 'once it is finished');
  });

  // The library's own file is damaged, and here is a good original: it comes in, as one of its own. The damaged one is left as
  // it is, with what the person gave it: it may be their own edit. Optimized photos too.
  await check('a good original of a damaged copy', async ({ dir, c, put, pv, write }) => {
    const { real } = require('../tools/make-real-photos.cjs');
    const long = (n) => Buffer.concat([pic(n), crypto.randomBytes(3e5)]);
    const names = ['short', 'zeros', 'end', 'gone', 'fine', 'binned'];
    const src = put('D', Object.fromEntries(names.map((n, i) => [`${n}.jpg`, long(i)])));
    await c.plan(src);
    await c.run({});
    const small = put('S', { 'a.jpg': real({ seed: 71 }), 'b.jpg': real({ seed: 72 }), 'c.jpg': real({ seed: 73 }) });
    await c.plan(small);
    const { optimized: o } = await c.run({ optimize: true });
    eq(o && o.photos, 3, 'the optimized photos');
    const at = (f) => path.join(pv, ...f.split('/'));
    const spoil = (f, from, n) => {
      const st = fs.statSync(at(f));
      const fd = fs.openSync(at(f), 'r+');
      fs.writeSync(fd, Buffer.alloc(n), 0, n, from);
      fs.closeSync(fd);
      fs.utimesSync(at(f), st.atime, st.mtime); // (as a failing drive leaves it)
    };
    const again = async () => {
      const a = await c.plan(src, small);
      return [a.fresh.photos, a.already.files];
    };
    eq(await again(), [0, 9], 'the same folders, all of it whole');
    fs.truncateSync(at('D/short.jpg'), 2e5);
    spoil('D/zeros.jpg', 0, 5000);
    spoil('D/end.jpg', fs.statSync(at('D/end.jpg')).size - 5000, 5000);
    fs.rmSync(at('D/gone.jpg'));
    fs.truncateSync(at('S/a.avif'), 900);
    spoil('S/b.avif', 700, 40);
    const items = library(dir).byFile;
    await write([{ id: items['D/short.jpg'].id, note: 'Our house' }], 'me');
    eq(await again(), [6, 3], 'what there is to bring in, and what is here already');
    const was = tree(pv, (r) => r === F.HOME);
    const r = await c.run({ optimize: true });
    eq([r.added, r.already, r.failed], [6, 3, 0], 'as many as it said');
    const l = library(dir);
    for (const f of Object.keys(was)) eq(tree(pv)[f], was[f], `${f}, that was there`);
    eq([l.byFile['D/short.jpg'].id, l.byFile['D/short.jpg'].note], [items['D/short.jpg'].id, 'Our house'], 'the item with the damaged file');
    for (const n of ['short', 'zeros', 'end', 'gone']) expect(l.items.some((i) => path.basename(i.src_path) === `${n}.jpg` && i.id !== items[`D/${n}.jpg`].id && fs.existsSync(at(i.file.slice(3))) && sha(at(i.file.slice(3))) === i.stored_fp && (i.opt === 'yes' || i.stored_fp === sha(path.join(src, `${n}.jpg`)))), `no good copy of ${n}.jpg came in`);
    eq(await again(), [0, 9], 'once more: the good ones are here');
  });

  // Damage, or another photo, where the eight pieces don't look. Seen at once: a file whose time says it was written to, and an
  // original with another time or, for an optimized photo, from another place. What leaves the time as it was: after Check library.
  await check('what differs between the pieces', async ({ dir, box, c, put, pv }) => {
    const { real } = require('../tools/make-real-photos.cjs');
    const size = 600000; // (the pieces begin 83 KB apart, 16 KB each; in the copying 76 KB apart, 64 KB each)
    const long = (n) => Buffer.concat([pic(n), crypto.randomBytes(size)]).subarray(0, size);
    const [from, stored] = [450000, (f) => path.join(pv, ...f.split('/'))];
    const old = 1.6e9;
    for (const n of [16384, 65536]) for (let i = 0; i < 8; i++) expect(Math.abs(Math.round(((size - n) * i) / 7) + n / 2 - from - 4) > n / 2 + 9, 'the spoilt place lies in a piece, so this shows nothing');
    const spoil = (file, t = old) => {
      const fd = fs.openSync(file, 'r+');
      fs.writeSync(fd, Buffer.alloc(9), 0, 9, from);
      fs.closeSync(fd);
      fs.utimesSync(file, t, t);
    };
    const files = Object.fromEntries(['edited', 'rotten', 'fine'].map((n, i) => [`${n}.jpg`, long(i)]));
    const [src, small] = [put('D', files), put('S', { 'a.jpg': real({ seed: 81 }), 'b.jpg': real({ seed: 82 }) })];
    for (const d of [src, small]) for (const n of fs.readdirSync(d)) fs.utimesSync(path.join(d, n), old, old);
    await c.plan(src);
    await c.run({});
    await c.plan(small);
    eq((await c.run({ optimize: true })).optimized.photos, 2, 'the optimized photos');
    const look = async (...d) => {
      const a = await c.plan(...d);
      return [a.fresh.photos, a.already.files];
    };
    eq([await look(src), await look(small)], [[0, 3], [0, 2]], 'the same folders again');
    // Two originals that begin alike and are as long: another one in another place, and the very same one there.
    const other = path.join(box, 'O');
    fs.cpSync(small, other, { recursive: true });
    const b = fs.readFileSync(path.join(other, 'a.jpg'));
    b[b.length - 5] ^= 1;
    fs.writeFileSync(path.join(other, 'a.jpg'), b);
    for (const n of fs.readdirSync(other)) fs.utimesSync(path.join(other, n), old, old);
    eq(await look(other), [1, 1], 'another original that begins like that of an optimized photo');
    eq((await c.run({ optimize: true })).added, 1, 'it comes in');
    // An uncompressed picture touched up in one small place, saved later.
    const later = path.join(box, 'L');
    fs.cpSync(src, later, { recursive: true });
    for (const n of fs.readdirSync(later)) fs.utimesSync(path.join(later, n), old + 5000, old + 5000);
    spoil(path.join(later, 'fine.jpg'), old + 5000);
    eq(await look(later), [1, 2], 'a photo touched up between the pieces');
    // The same, with the time of the first one kept: it lies in another place, so its time says nothing.
    for (const n of fs.readdirSync(later)) fs.utimesSync(path.join(later, n), old, old);
    eq(await look(later), [1, 2], 'a photo touched up between the pieces, as old as the first one');
    // The library's own file: written to by another program, or damaged by its drive without a trace.
    spoil(stored('D/edited.jpg'), old + 9000);
    spoil(stored('D/rotten.jpg'));
    eq(await look(src), [1, 2], 'a stored file that was written to');
    const full = async (changed) => {
      await c.ok('POST', '/keep/check', {});
      await waitFor(async () => ((await c.ok('GET', '/keep')).job || {}).phase === 'done', 'Check library');
      eq((await c.ok('GET', '/keep')).check.changed, changed, 'what Check library finds');
      await c.ok('POST', '/keep/seen', {});
    };
    await full(2);
    eq(await look(src), [2, 1], 'after Check library');
    // Another check while the folder is away can't say anything of its files.
    fs.renameSync(pv, `${pv} away`);
    await full(0);
    fs.renameSync(`${pv} away`, pv);
    eq(await look(src), [2, 1], 'after one with the folder away');
    const r = await c.run({});
    eq([r.added, r.already, r.failed], [2, 1, 0], 'the good originals come in');
    for (const n of ['edited', 'rotten']) expect(library(dir).items.filter((i) => path.basename(i.src_path) === `${n}.jpg`).some((i) => sha(stored(i.file.slice(3))) === sha(path.join(src, `${n}.jpg`))), `no good copy of ${n}.jpg came in`);
    eq(await look(src), [0, 3], 'and are here from then on');
    // The copying sees it too: two of the same, one of them new.
    const more = put('M', { 'new.jpg': pic(77), 'fine.jpg': files['fine.jpg'] });
    fs.utimesSync(path.join(more, 'fine.jpg'), old, old);
    await c.plan(more);
    spoil(stored('D/fine.jpg'), old + 9000);
    const late = await c.run({});
    eq([late.added, late.already], [2, 0], 'a stored file written to between the look and the copying');
  });

  // Trying the failed files again, and stopping that: the import is as finished as it was, and still says what failed.
  await check('a retry that is stopped', async ({ dir, c, put }) => {
    const big = Buffer.concat([pic(50), Buffer.alloc(60 * 1024 * 1024, 7)]);
    const src = put('R', { ...some(3), 'big.jpg': big });
    await c.plan(src);
    for (const n of ['1.jpg', 'big.jpg']) fs.rmSync(path.join(src, n));
    const first = await c.run({});
    eq([first.added, first.failed], [2, 2], 'the import');
    fs.writeFileSync(path.join(src, 'big.jpg'), big);
    const was = library(dir).imports[0];
    for (const how of ['while it copies', 'while it is paused']) {
      await c.ok('POST', '/import/continue', { id: first.id });
      if (how === 'while it is paused') (await c.ok('POST', '/import/pause', {}), await c.phase('paused'));
      await c.ok('POST', '/import/cancel', { id: first.id });
      const { job } = await c.status();
      eq([job && job.id, job && job.phase, job && job.added, job && job.failed, job && job.again], [first.id, 'done', 2, 2, false], `stopped ${how}`);
      eq((await c.ok('GET', `/import/files?id=${first.id}&what=failed`)).map((x) => x.path), ['R/1.jpg', 'R/big.jpg'], `the failed files, stopped ${how}`);
      eq([library(dir).imports[0].state, JSON.parse(library(dir).imports[0].info).finished], ['done', JSON.parse(was.info).finished], `the import, stopped ${how}`);
    }
    fs.writeFileSync(path.join(src, '1.jpg'), pic(1));
    await c.ok('POST', '/import/continue', { id: first.id });
    eq([(await c.phase('done')).job.failed, library(dir).live.length], [0, 4], 'tried once more');
  });

  // The yes is for what the question showed: not for a picture that came back meanwhile, and nothing happens when none is left.
  await check('the question and the answer', async ({ dir, c, put, write, of }) => {
    await c.plan(put('A', some(3)));
    const { id } = await c.run({});
    const [x, y, z] = ['0.jpg', '1.jpg', '2.jpg'].map((n) => of(n).id);
    const gone = '2030-01-01T00:00:00.000Z';
    await write([{ id: x, deleted_at: gone }], `import:${id}`);
    let q = await c.ok('GET', `/import/removal?id=${id}`);
    eq(q.items.slice().sort(), [y, z].sort(), 'what the question shows');
    await write([{ id: x, deleted_at: null }], `import:${id}`);
    eq([(await c.api('POST', '/import/remove', { id, mark: q.mark })).status, library(dir).live.length], [409, 3], 'one that came back meanwhile');
    eq((await c.api('POST', '/import/remove', { id, mark: 'made up' })).status, 409, 'a question nobody asked');
    q = await c.ok('GET', `/import/removal?id=${id}`);
    await write([{ id: x, caption: 'mine' }, { id: y, caption: 'mine' }, { id: z, caption: 'mine' }], 'c1');
    const out = await c.ok('POST', '/import/remove', { id, mark: q.mark });
    eq([out.removed, out.nothing, 'mark' in out, library(dir).imports[0].state], [0, true, false, 'done'], 'all changed meanwhile');
    await write([{ id: x, caption: null }, { id: y, caption: null }], `import:${id}`);
    q = await c.ok('GET', `/import/removal?id=${id}`);
    await write([{ id: y, caption: 'mine' }], 'c2');
    eq((await c.ok('POST', '/import/remove', { id, mark: q.mark })).removed, 1, 'fewer than were shown');
  });
  // So for its albums: one that is empty by now would go too, and wasn't shown. A yes about one import is none about another.
  await check('the albums the question showed', async ({ dir, c, put, write, of }) => {
    await c.plan(put('A', { 'x/0.jpg': pic(0), 'y/1.jpg': pic(1) }));
    const { id } = await c.run({});
    await write([{ id: of('1.jpg').id, caption: 'mine' }], 'c1');
    const q = await c.ok('GET', `/import/removal?id=${id}`);
    eq([q.count, q.albums], [1, 1], 'the question');
    await write([{ id: of('1.jpg').id, deleted_at: '2030-01-01T00:00:00.000Z' }], 'c2');
    eq([(await c.api('POST', '/import/remove', { id, mark: q.mark })).status, library(dir).live.map((i) => path.basename(i.src_path))], [409, ['0.jpg']], 'an album more');
    await c.plan(put('B', { '2.jpg': pic(2) }));
    const other = await c.run({});
    const q2 = await c.ok('GET', `/import/removal?id=${id}`);
    eq((await c.api('POST', '/import/remove', { id: other.id, mark: q2.mark })).status, 409, 'the yes about another import');
    eq((await c.ok('POST', '/import/remove', { id, mark: q2.mark })).albums, 3, 'asked again');
  });
  // Another window's look, begun since: only the one that is named is let go.
  await check('letting go of a look', async ({ c, put }) => {
    await c.plan(put('A', some(1)));
    const { look } = (await c.status()).job;
    await c.plan(put('B', some(1, 5)));
    const now = (await c.status()).job;
    expect(look && now.look && look !== now.look, `two looks are told apart: ${look} ${now.look}`);
    await c.ok('POST', '/import/forget', { look });
    eq((await c.status()).job, now, 'the look that isn’t meant');
    await c.ok('POST', '/import/cancel', { look });
    await c.ok('POST', '/import/cancel', { look, adding: true });
    eq((await c.status()).job, now, 'a look given up that isn’t the one there is');
    // Nor does a folder join it that was meant for the other one.
    const more = { source: await c.offer({ paths: [put('C', some(1, 9))] }), add: true };
    const no = await c.api('POST', '/import/scan', { ...more, look });
    eq([no.status, (no.json || {}).error, (await c.status()).job], [409, 'What to import was changed in another window. Look at it again.', now], 'a folder added to a list that is gone');
    await c.ok('POST', '/import/scan', { ...more, look: now.look });
    await waitFor(async () => { const { job } = await c.status(); return job.phase === 'planned' && job.mark !== now.mark; }, 'the same folder to join the one there is');
    eq([(await c.ok('GET', '/import/plan')).sources.map((x) => x.name), (await c.status()).job.look], [['B', 'C'], now.look], 'the list with it');
    await c.ok('POST', '/import/forget', { look: now.look });
    eq((await c.status()).job, null, 'the one that is');
    // Begun while the one before it is still being let go.
    for (const how of ['cancel', 'forget']) {
      await c.plan(put('A', some(1)));
      const was = (await c.status()).job.look;
      const source = await c.offer({ paths: [put('B', some(1, 5))] });
      const [, next] = await Promise.all([c.ok('POST', `/import/${how}`, { look: was }), c.api('POST', '/import/scan', { source, look: 'abcdef0123456789' })]);
      eq([next.status, ((await c.phase(['planned', null])).job || {}).look], [200, 'abcdef0123456789'], `one begun during a ${how}`);
      await c.ok('POST', '/import/forget', {});
    }
    // The line of an import that is over, dismissed in a window that hasn't heard of the look yet.
    await c.plan(put('A', some(1)));
    const { id } = await c.run({});
    await c.plan(put('B', some(1, 5)));
    await c.ok('POST', '/import/forget', { id });
    eq(((await c.status()).job || {}).phase, 'planned', 'a look begun since the import was over');
  });

  // Restored by the person between the moment the copying found it and the moment that is written down.
  await check('restored meanwhile', async ({ dir, c, s, put, write, of }) => {
    await c.plan(put('A', { ...some(2), 'three.jpg': pic(3) }));
    const { id } = await c.run({ timeline: true });
    await c.ok('POST', '/import/remove', { id });
    const [x, y, z] = ['0.jpg', '1.jpg', 'three.jpg'].map((n) => of(n).id);
    await s.stop();
    const lib = require('../lib/library.cjs').createLibrary({ dataDir: dir });
    try {
      expect((await lib.open({})).state === 'on', 'the library did not open');
      await lib.call('importBegin', { id: 'late01', source: [{ name: 'B', path: 'X:/B', dest: 'B', docs: 'B' }], info: { options: { side: 'doc' } } });
      await lib.call('importRows', { id: 'late01', rows: ['x', 'y', 'z'].map((n) => [`B/${n}`, `B/${n}`, 1, 1, '{"k":"photo","s":1}']) });
      await lib.call('importState', { id: 'late01', state: 'running' });
      await write([{ id: x, deleted_at: null, on_timeline: 1 }], 'mine1');
      await write([{ id: y, deleted_at: '2030-01-01T00:00:00.000Z' }], 'mine2');
      const before = library(dir).db.items[x];
      await lib.call('importStore', { id: 'late01', albums: [{ id: 'fldB', parent: null, name: 'B', kind: 'doc' }], files: [x, y, z].map((itemId, i) => ({ rel: `B/${'xyz'[i]}`, itemId, back: true, side: 'doc', name: 'x', why: null, album: 'fldB' })) });
      const { items } = library(dir).db;
      eq([items[x].shelf, items[x].origin, items[x].on_timeline, items[x].last_by, Object.keys(items[x].albums)], [null, before.origin, 1, 'mine1', Object.keys(before.albums)], 'the restored one is as it was restored');
      eq([!!items[y].deleted_at, items[z].deleted_at, items[z].shelf], [true, null, 'doc'], 'one the person deleted stays deleted, and one still removed comes back');
      const { counts } = await lib.call('importGet', { id: 'late01' });
      eq([counts.added, counts.already + counts.inPhotos, counts.deleted], [1, 1, 1], 'what that import says of them');
    } finally {
      await lib.close();
    }
  });

  // Files with other dates in their names, copied at the same moment: the very same ones get the first one's day, whichever
  // is copied first. slow: whose drive is; on(op, e): what happens as the engine asks the library for that.
  const twins = async ({ box, put, dir }, files, { slow, on = () => {} }) => {
    const at = put('A', files);
    const stored = [];
    const rows = [];
    let e = null;
    let begun = {};
    const db = async (op, q) => {
      await on(op, e, at, q);
      if (op === 'importBegin') begun = q.info;
      if (op === 'importRows') return void rows.push(...q.rows);
      if (op === 'importGet') return { sources: [{ name: 'A', path: at, volume: F.volumeOf(at), dest: 'A', docs: 'A' }], info: begun, counts: { stored: 0, planned: rows.length, storedBytes: 0, plannedBytes: 1, news: {} } };
      if (op === 'importTodo') return q.after ? [] : rows.map(([rel, dest, src_size, src_mtime, info]) => ({ rel, dest, src_size, src_mtime, info }));
      if (op === 'importStore') return void stored.push(...q.files) || { unmade: [] };
      return op === 'importQuick' ? {} : [];
    };
    const open = fs.promises.open;
    fs.promises.open = async (f, ...more) => {
      if (slow.test(String(f)) && String(f).startsWith(at)) await new Promise((r) => setTimeout(r, 700));
      return open(f, ...more);
    };
    try {
      const to = path.join(box, 'to');
      fs.mkdirSync(to);
      F.writeMark(to, { id: 'x', libraryId: 'y' });
      const pv = { dir: to, id: 'x', dataDir: dir };
      e = createEngine({ db });
      const p = JSON.parse(await e.plan({ sources: [{ root: at, name: 'A', files: null }], photosDir: path.join(dir, 'photos') }));
      let { state } = await e.start({ id: 'twins1', pv, options: { timeline: true, nameDates: true } });
      const paused = state === 'paused';
      if (paused) ({ state } = await e.resume({ id: 'twins1', pv }));
      eq(state, 'done', 'the import');
      return { p, paused, begun, items: stored.filter((f) => f.item).map((f) => f.item) };
    } finally {
      fs.promises.open = open;
    }
  };
  const alike = (end = '') => Buffer.concat([pic(1), Buffer.alloc(3e6, 5), Buffer.from(end)]);
  const day = (i) => [i.taken, i.taken_from, i.on_timeline];
  await check('the date of two of the same', async (t) => {
    const { p, items } = await twins(t, { 'a/IMG-20190512-WA0003.jpg': alike(), 'b/IMG-20200101-WA0009.jpg': alike() }, { slow: /WA0003/ });
    eq(p.fresh.named.map((x) => x[1]), ['2019-05-12'], 'the day the look promises');
    expect(/WA0009/.test(items[0].file), 'the first one was copied first after all, so this shows nothing');
    eq(items.map(day), [['2019-05-12', 'name', 1]], 'the day it gets');
  });
  await check('the date of two of the same, paused while it is prepared', async (t) => {
    const { paused, items } = await twins(t, { 'a/IMG-20190512-WA0003.jpg': alike(), 'b/IMG-20200101-WA0009.jpg': alike() }, { slow: /WA0003/, on: (op, e) => void (op === 'importBegin' && e.halt('you')) });
    expect(paused && /WA0009/.test(items[0].file), 'it was not paused, or the first one was copied first, so this shows nothing');
    eq(items.map(day), [['2019-05-12', 'name', 1]], 'the day it gets');
  });
  await check('the date of two of the same behind one that only begins alike', async (t) => {
    const { items } = await twins(t, { 'a/IMG-20180101-WA0001.jpg': alike('x'), 'b/IMG-20190512-WA0003.jpg': alike('y'), 'c/IMG-20200101-WA0009.jpg': alike('y') }, { slow: /WA0003/ });
    expect(items.some((i) => /WA0009/.test(i.file)), 'the third one was not copied before the second, so this shows nothing');
    eq(items.map(day).sort(), [['2018-01-01', 'name', 1], ['2019-05-12', 'name', 1]], 'the days they get');
  });
  // However many lie before it that only begin alike. Where no day differs, none is noted, so none is read for it.
  await check('the date of two of the same behind many that only begin alike', async (t) => {
    const many = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`a/IMG-201801${String(i + 10)}-WA0001.jpg`, alike(String.fromCharCode(97 + i))]));
    const { items, begun } = await twins(t, { ...many, 'b/IMG-20190512-WA0003.jpg': alike('y'), 'c/IMG-20200101-WA0009.jpg': alike('y') }, { slow: /WA0003/ });
    expect(items.some((i) => /WA0009/.test(i.file)), 'the last one was not copied before the one like it, so this shows nothing');
    eq(items.map((i) => i.taken).sort(), [...Array.from({ length: 12 }, (_, i) => `2018-01-${i + 10}`), '2019-05-12'], 'the days they get');
    eq(begun.alike.map((l) => l.length), [14], 'those noted');
  });
  await check('two of the same with one day', async (t) => {
    const { items, begun } = await twins(t, { 'a/IMG-20190512-WA0003.jpg': alike(), 'b/IMG-20190512-WA0009.jpg': alike() }, { slow: /never/ });
    eq([items.map(day), begun.alike], [[['2019-05-12', 'name', 1]], []], 'its day, and what is noted');
  });
  await check('the date of one of the same that was replaced before it was copied', async (t) => {
    const { items } = await twins(t, { 'a/IMG-20190512-WA0003.jpg': alike('x'), 'b/IMG-20200101-WA0009.jpg': alike('x') }, { slow: /never/, on: (op, e, at) => void (op === 'importState' && fs.writeFileSync(path.join(at, 'b', 'IMG-20200101-WA0009.jpg'), alike('y'))) });
    eq(items.map(day).sort(), [['2019-05-12', 'name', 1], ['2020-01-01', 'name', 1]], 'the days they get');
  });

  // As long, and alike for more than their first 64 KB, but not the same: each has the day in its own name.
  await check('the dates of two that only begin alike', async ({ dir, c, put }) => {
    const long = (end) => Buffer.concat([pic(1), Buffer.alloc(2e5, 5), Buffer.from(end)]);
    await c.plan(put('A', { 'a/IMG-20190512-WA0003.jpg': long('x'), 'b/IMG-20200101-WA0009.jpg': long('y'), 'c/IMG-20210101-WA0001.jpg': long('x') }));
    eq((await c.run({ timeline: true, nameDates: true })).added, 2, 'how many came in');
    eq(library(dir).live.map((i) => [i.taken, i.on_timeline]).sort(), [['2019-05-12', 1], ['2020-01-01', 1]], 'their days');
  });

  // Brought in again: a date that was only in the file's name goes by the new name, or by what is asked this time.
  await check('a date from an older name', async ({ dir, c, put, box }) => {
    await c.plan(put('A', { 'IMG-20190512-WA0003.jpg': pic(1), 'IMG-20190513-WA0004.jpg': pic(2) }));
    const { id } = await c.run({ timeline: true, nameDates: true });
    await c.ok('POST', '/import/remove', { id });
    fs.renameSync(path.join(box, 'A', 'IMG-20190512-WA0003.jpg'), path.join(box, 'A', 'IMG-20200101-WA0009.jpg'));
    fs.renameSync(path.join(box, 'A', 'IMG-20190513-WA0004.jpg'), path.join(box, 'A', 'plain.jpg'));
    await c.plan(path.join(box, 'A'));
    await c.run({ timeline: true, nameDates: true });
    eq(library(dir).live.map((i) => [i.taken, i.on_timeline]).sort(), [[null, 0], ['2020-01-01', 1]].sort(), 'their dates');
  });

  // Only what is read needs its drive; a folder can have any name Windows takes.
  await check('a folder that isn’t read, and odd names', async ({ c, put, box }) => {
    const photosOf = put('A', some(2));
    const docsOf = put('Papers', { 'a.txt': 'words' });
    await c.plan(photosOf, docsOf);
    fs.renameSync(docsOf, `${docsOf} away`);
    eq((await c.run({ documents: false })).added, 2, 'with the documents left out, and their folder away');
    const odd = put('constructor', { 'x/1.jpg': pic(20), 'y/2.jpg': pic(21) });
    const proto = put('__proto__', { 'x/3.jpg': pic(22), 'y/4.jpg': pic(23) });
    await c.plan(odd, proto);
    await c.ok('POST', '/import/choose', { left: ['constructor/x', '__proto__/x'] });
    eq((await c.run({})).added, 2, 'with a subfolder of each left out');
    const again = await c.plan(path.join(box, '__proto__'));
    eq(again.left, ['__proto__/x'], 'left out the next time too');
  });

  // A folder joins the list and is taken back while the tools for smaller photos are still being looked for.
  await check('stopped at the last moment', async ({ box, put }) => {
    const [a, b] = [put('A', some(1)), put('B', some(1, 5))];
    let slow = null;
    const e = createEngine({ db: async (op) => (op === 'importQuick' ? {} : []), optimizer: { ready: () => slow || Promise.resolve(false), wants: () => false, lanes: 1 } });
    const p = JSON.parse(await e.plan({ sources: [{ root: a, name: 'A', files: null }], photosDir: box }));
    let go;
    slow = new Promise((r) => (go = r));
    const joining = e.plan({ sources: [{ root: b, name: 'B', files: null }], photosDir: box, keep: ['A'] }).then(() => 'in', (err) => err.name);
    await new Promise((r) => setTimeout(r, 1500));
    await e.halt('cancel');
    const back = JSON.parse(e.choose({ back: p.mark }).text);
    go(false);
    eq(await joining, 'AbortError', 'the folder that was taken back');
    eq(JSON.parse(e.choose({ back: back.mark }).text).sources.map((x) => x.name), ['A'], 'the list');
  });
  expect(!wrong.length, wrong.join('\n      '));
}

module.exports = { audited, removing, sourceList, listEngine, guards, emptied, desktopLooks, folderRules, flow, crashes, pauses, backups, setting, client, library, whole, tree };
