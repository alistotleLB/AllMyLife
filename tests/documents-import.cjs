/*
 * Documents in an import (docs/ARCHITECTURE.md, "Importing": documents). Made-up files and temp folders only, no browser.
 *   npm test -- --only dilist    what the look says of a mixed folder, on both sides, and that exactly that comes in
 *   npm test -- --only disame    the same document or not: twice, here already, on the other side, edited since
 *   npm test -- --only diold     which of the pictures here before the first import are opened: those as long as a chosen one
 *   npm test -- --only dicrash   killed at each step with documents in it, both sides, then continued: byte for byte
 *   npm test -- --only distops   a full drive, a drive that goes away, a file that can't be read, the internet's mark
 *   npm test -- --only dilooks   a document's date, pages and first page: found, late, never, and edited meanwhile
 *   npm test -- --only dilate    a small picture that was being made when a backup was restored
 *   npm test -- --only diroutes  what the page asks about one document, and what may be opened
 *   npm test -- --only difaults  what outside reviews found: files that change sides, edits nobody noticed, links, marks
 *   npm test -- --only dislow    a PDF that is slow to open, or to draw
 *   npm test -- --only diapp     the desktop app: a mixed folder with real first pages, a hostile PDF, opening one
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const D = require('./library-db.cjs');
const A = require('../tools/make-photo-archive.cjs');
const M = require('../tools/make-documents.cjs');
const F = require('../lib/pvfolder.cjs');
const { client: plainClient, library, tree, whole } = require('./library-import.cjs');
const { expect, waitFor, tmpDir, rm } = D;

const eq = (a, b, what) => expect(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)} instead of ${JSON.stringify(b)}`);
const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const photo = (n, date) => A.jpeg({ w: 100 + n, h: 80, ...(date ? { exif: A.tiff({ exif: [[0x9003, 2, date]] }) } : {}) });
// Two long documents that begin alike and are as long: only the end differs.
const long = (end) => Buffer.concat([M.pdf({ pages: [{ lines: [{ t: 'The same first pages' }] }] }), Buffer.alloc(200 * 1024, 32), Buffer.from(end)]);

function client(port) {
  const c = plainClient(port);
  c.look = async (side, ...paths) => {
    await c.ok('POST', '/import/scan', { source: await c.offer({ paths }), side });
    await c.phase('planned');
    return c.ok('GET', '/import/plan');
  };
  return c;
}
// A folder as a person has it: photos, documents, notes a phone left, and what is no document at all.
function mixed(name) {
  const dir = D.seedDir(name);
  const box = tmpDir(`${name}-files`);
  const root = path.join(box, 'Documents'); // (Windows' own is called that)
  const put = (rel, b) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), b);
  };
  fs.mkdirSync(root);
  const docs = M.set(root); // 8
  put('Trip/one.jpg', photo(1, '2021:08:14 09:30:15'));
  put('Trip/two.jpg', photo(2));
  put('Trip/film.webm', fs.readFileSync(path.join(__dirname, 'fixtures', fs.readdirSync(path.join(__dirname, 'fixtures')).find((f) => f.endsWith('.mp4')))));
  put('Trip/one.jpg.txt', 'made by a program');
  put('Trip/The free world.txt', 'The free world is a title, not a video.');
  put('Trip/P1.txt', 'P1 is where the car is parked.');
  put('Trip/places.csv', 'name,lat\nLisbon,38.7\n');
  put('Home/~$speech.docx', 'lock');
  put('Home/macro.docm', M.docx({ paras: ['x'], macro: true }));
  put('Home/photos.zip', M.zip([['a.txt', Buffer.from('a')]]));
  put('Home/broken.docx', Buffer.alloc(3000, 7));
  put('Home/run.js', M.pdf({ pages: [{ lines: [{ t: 'a PDF by another name' }] }] }));
  put('Home/scan.tif', Buffer.concat([Buffer.from('II*\0'), Buffer.alloc(200)]));
  put('Home/deed 1.pdf', long('first'));
  put('Home/deed 2.pdf', long('other'));
  put('Home/deed 2 again.pdf', long('other'));
  return { dir, box, root, put, docs, pv: path.join(box, 'Pictures', 'AllMyLife'), end: () => (rm(dir), rm(box)) };
}
const pairs = (l, kind) => l.live.filter(kind).map((i) => i.file.slice(3)).sort();
const isDoc = (i) => i.kind === 'document' || i.shelf === 'doc';

// ---------- what the look says, and that exactly that comes in ----------
async function list() {
  for (const side of [null, 'doc']) {
    const t = mixed(`dilist${side || ''}`);
    const before = tree(t.root);
    const s = await D.startServer(t.dir);
    try {
      const c = client(s.port);
      await c.folder(t.pv);
      const p = await c.look(side, t.root);
      const why = p.notImported.byReason;
      const f = p.fresh;
      const docs = side ? 18 : 14; // 8 made, two notes, macro, three deeds of which two are the same (and on this side the .csv, the program’s note, two photos)
      eq([p.side, f.photos, f.videos, f.docs.n, f.docs.twice.length], [side, side ? 0 : 2, 1, docs - 1, 1], `${side}: what is new`);
      // Every file is in one line.
      const count = (o) => o.already.length + o.deleted.length + o.twice.length + (o.inPhotos || []).length;
      const system = 1;
      eq(f.photos + f.videos + f.docs.n + count(f) + count(f.docs) + p.sidecars.length + p.waiting.files.length + p.notImported.files.length, Object.keys(before).length, `${side}: the lines together`);
      eq(p.sidecars.map((x) => path.basename(x)), side ? [] : ['one.jpg.txt'], `${side}: a note about a picture`);
      eq([why['system file'], why['another kind of document'], why['damaged, or not what its name says'], why['its name doesn’t fit what is in it'], why['not a photo or video'] || 0], [system, 1, 1, 1, side ? 0 : 1], `${side}: what stays out`);
      eq(p.waiting.byReason, { 'TIFF picture': 1 }, `${side}: a TIFF`);
      eq([p.timeline.days, p.uncertain.length], side ? [0, 0] : [1, 1], `${side}: the days, and the video’s to check`);
      expect(p.docNeed > 0 && p.docNeed < p.need + 1, `${side}: the room ${p.docNeed} of ${p.need}`);
      const r = await c.run({ timeline: true, nameDates: true, optimize: false });
      eq([r.side, r.added, r.videos, r.documents, r.twice, r.failed, r.docsOut], [side, f.photos + f.videos + f.docs.n, 1, f.docs.n, 1, 0, 0], `${side}: what came in`);
      const l = whole(t.dir, t.pv, `${side}: imported`);
      eq(tree(t.root), before, `${side}: the folder as it was`);
      expect(pairs(l, (i) => i.kind === 'document').every((x) => x.startsWith('Documents/Documents/')), `${side}: where the documents went: ${pairs(l, isDoc)}`);
      expect(pairs(l, (i) => !isDoc(i)).every((x) => x.startsWith('Documents (2)/')), `${side}: where the photos went: ${pairs(l, (i) => !isDoc(i))}`);
      expect(l.live.every((i) => sha(i.src_path) === sha(path.join(t.pv, i.file.slice(3)))), `${side}: a copy isn't byte for byte`);
      expect(l.live.filter(isDoc).every((i) => i.on_timeline === 0 && i.name), `${side}: a document on the timeline, or without a name`);
      const by = (n) => l.live.find((i) => path.basename(i.src_path) === n);
      const speech = by('Speech for Grandma’s 80th.docx');
      eq([speech.name, speech.format, speech.pages, speech.taken_from, speech.taken_sure, speech.taken.slice(0, 7)], ['Speech for Grandma’s 80th', 'docx', 2, 'document', 0, '2022-05'], `${side}: a Word file`);
      eq([by('macro.docm').format, path.extname(by('macro.docm').file)], ['docx', '.docm'], `${side}: a file with macros keeps its ending`);
      eq([by('one.jpg').shelf, by('one.jpg').on_timeline], [side, side ? 0 : 1], `${side}: a photo`);
      // Albums and folders side by side; the album is called what the folder is.
      const kinds = Object.values(l.db.albums).filter((a) => !a.absent).map((a) => `${a.kind}:${l.nameOf(a.id)}`).sort();
      eq(kinds.filter((k) => /^import/.test(k)), ['import:Documents', 'import:Documents/Trip'], `${side}: the albums`);
      expect(kinds.includes('doc:Documents') && kinds.includes('doc:Documents/Home') && kinds.includes('doc:Documents/Trip'), `${side}: the folders are ${kinds}`);
      eq((await c.ok('GET', `/import/removal?id=${r.id}`)).documents, f.docs.n, `${side}: how many documents removing it would take`);
      // The same folder again: nothing is new, and nothing comes in.
      const again = await c.look(side, t.root);
      eq([again.fresh.photos, again.fresh.videos, again.fresh.docs.n], [0, 0, 0], `${side}: what is new the second time`);
      const r2 = await c.run({});
      eq([r2.added, r2.already], [0, f.photos + f.videos + f.docs.n + 1], `${side}: the second time`); // (the second copy, too)
      whole(t.dir, t.pv, `${side}: a second time`);
      expect(!s.err(), `the server reported: ${s.err().slice(0, 400)}`);
    } finally {
      await s.stop();
      t.end();
    }
  }
  // Left out: none of them comes in, the photos do, and next time they are left out to begin with.
  const t = mixed('dilistout');
  const s = await D.startServer(t.dir);
  try {
    const c = client(s.port);
    await c.folder(t.pv);
    const p = await c.look(null, t.root);
    expect(!p.docsAsLast, 'documents are left out before anybody said so');
    const r = await c.run({ documents: false });
    eq([r.added, r.documents, r.docsOut], [p.fresh.photos + p.fresh.videos, 0, p.fresh.docs.n + p.fresh.docs.twice.length], 'without documents');
    eq((await c.ok('GET', `/import/files?id=${r.id}&what=documents`)).length, r.docsOut, 'the list of those left out');
    expect(!Object.values(library(t.dir).db.albums).some((a) => a.kind === 'doc') && !fs.existsSync(path.join(t.pv, 'Documents')), 'a folder was made for them');
    const next = await c.look(null, t.root);
    eq([next.docsAsLast, next.fresh.docs.n], [true, p.fresh.docs.n], 'the next time');
    await c.ok('POST', '/import/forget', {});
    expect(!(await c.look('doc', t.root)).docsAsLast, 'left out on the Documents side too');
  } finally {
    await s.stop();
    t.end();
  }
}

// ---------- the same document, or not ----------
async function same() {
  const t = mixed('disame');
  const s = await D.startServer(t.dir);
  const c = client(s.port);
  const only = (name, files) => {
    const dir = path.join(t.box, name);
    fs.mkdirSync(dir, { recursive: true });
    for (const [n, b] of Object.entries(files)) fs.writeFileSync(path.join(dir, n), b);
    return dir;
  };
  const go = async (side, dir, options = {}) => {
    const p = await c.look(side, dir);
    const r = await c.run(options);
    eq(r.added, p.fresh.photos + p.fresh.videos + p.fresh.docs.n, `${path.basename(dir)}: what came in, and what the button said`);
    return { p, r };
  };
  try {
    await c.folder(t.pv);
    await go(null, only('A', { 'deed.pdf': long('first'), 'scan.jpg': photo(9) }));
    // As long, and the same to begin with: another document, and the look says so.
    let x = await go(null, only('B', { 'deed.pdf': long('other'), 'copy.pdf': long('first') }));
    eq([x.p.fresh.docs.n, x.p.fresh.docs.already.length], [1, 1], 'a deed that differs at its end');
    // Edited in another program since: the one that was imported comes in beside it.
    const deed = library(t.dir).live.find((i) => i.file.endsWith('/A/deed.pdf'));
    fs.writeFileSync(path.join(t.pv, deed.file.slice(3)), long('EDITS'));
    x = await go(null, path.join(t.box, 'A'));
    eq([x.p.fresh.docs.n, x.r.added], [1, 1], 'the original of an edited one');
    // A picture that is in Photos already, brought in on the Documents side: it stays there, and is named.
    x = await go('doc', only('C', { 'the scan.jpg': photo(9), 'new.jpg': photo(10) }));
    eq([x.p.fresh.docs.n, x.p.fresh.docs.inPhotos.map((f) => path.basename(f)), x.p.fresh.docs.already], [1, ['the scan.jpg'], []], 'a picture that is in Photos');
    eq([x.r.inPhotos, x.r.already], [1, 0], 'and after the import');
    eq((await c.ok('GET', `/import/files?id=${x.r.id}&what=inphotos`)).map((f) => path.basename(f.path)), ['the scan.jpg'], 'its list');
    const l = library(t.dir);
    const it = l.live.find((i) => i.file.endsWith('/A/scan.jpg'));
    eq([it.shelf, Object.keys(it.albums).map(l.nameOf)], [null, ['A']], 'the picture in Photos');
    // The other way: a scan kept in Documents, in a folder of photos. It joins no album there.
    x = await go(null, only('E', { 'new again.jpg': photo(10) }));
    eq([x.p.fresh.already.length, x.p.fresh.folders, x.p.fresh.photos], [1, [], 0], 'a scan that is in Documents');
    // A smaller copy in Photos is no stand-in for the scan itself.
    const { real } = require('../tools/make-real-photos.cjs');
    const big = only('G', { 'letter.jpg': real({ seed: 5 }) });
    x = await go(null, big, { optimize: true });
    eq(library(t.dir).live.find((i) => /G\/letter/.test(i.file)).opt, 'yes', 'a photo made smaller');
    x = await go('doc', big, { optimize: true });
    eq([x.p.fresh.docs.n, x.r.documents], [1, 1], 'its exact file, for Documents');
    const exact = library(t.dir).live.find((i) => /^pv\/Documents\/G\/letter/.test(i.file));
    eq([exact.shelf, exact.opt, sha(path.join(t.pv, exact.file.slice(3)))], ['doc', null, sha(path.join(big, 'letter.jpg'))], 'the scan');
    // A folder that joins the list later: both know of each other. And one that can't be read is a failure, not a twin.
    const h = only('H', { 'a.pdf': long('joined') });
    const i = only('I', { 'b.pdf': long('joined'), 'c.pdf': long('joinef') });
    let p = await c.look(null, h);
    await c.ok('POST', '/import/scan', { source: await c.offer({ paths: [i] }), add: true });
    await c.phase('planned');
    p = await c.ok('GET', '/import/plan');
    eq([p.fresh.docs.n, p.fresh.docs.twice.length], [2, 1], 'the same document in a folder added later');
    const r = await c.run({});
    eq([r.added, r.twice], [2, 1], 'and once imported');
    expect(!s.err(), `the server reported: ${s.err().slice(0, 400)}`);
  } finally {
    await s.stop();
    t.end();
  }
}

// ---------- the pictures it had before its first import ----------
/*
 * They have no quick key yet, and are as many as a life has. Documents never open one of them; of photos, only those as long
 * as a chosen one are opened (and get their key by it: so the keys tell which). What is found is the same.
 */
async function olds() {
  const N = 3000;
  const name = (i) => `pq${String(i).padStart(6, '0')}`;
  const old = (i) => Buffer.concat([photo(i % 300), Buffer.alloc(70 * 1024 + i, 32)]); // each of its own length
  const dir = D.seedDir('diold', (d, ev) => ev.photos.push(...Array.from({ length: N }, (_, i) => ({ id: `q${i}`, file: `${name(i)}.jpg`, thumb: `${name(i)}.thumb.jpg`, w: 100, h: 80 }))));
  const box = tmpDir('diold-files');
  const pv = path.join(box, 'Pictures', 'AllMyLife');
  const only = (folder, files) => {
    const at = path.join(box, folder);
    fs.mkdirSync(at, { recursive: true });
    for (const [n, b] of Object.entries(files)) fs.writeFileSync(path.join(at, n), b);
    return at;
  };
  for (let i = 0; i < N; i++) {
    fs.writeFileSync(path.join(dir, 'photos', `${name(i)}.jpg`), old(i));
    fs.writeFileSync(path.join(dir, 'photos', `${name(i)}.thumb.jpg`), 'x');
  }
  const s = await D.startServer(dir);
  try {
    const c = client(s.port);
    await c.folder(pv);
    const opened = () => Object.values(D.readDb(dir).items).filter((i) => i.quick_key && String(i.file).startsWith('photos/pq')).map((i) => i.file.slice(7, 15)).sort();
    const papers = only('Papers', Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`letter ${i}.pdf`, M.pdf({ pages: [{ lines: [{ t: `Letter ${i}` }] }] })])));
    for (const side of ['doc', null]) {
      const from = Date.now();
      const p = await c.look(side, papers);
      if (process.env.ALLMYLIFE_TEST_SAY) console.log(`    ${side ? 'Documents' : 'Photos'}: 8 documents beside ${N} old pictures looked at in ${Date.now() - from} ms`);
      eq([p.fresh.docs.n, opened().length], [8, 0], `${side || 'photos'}: documents, and the old pictures opened for them`);
    }
    eq((await c.run({})).added, 8, 'the documents');
    eq(opened(), [], 'the old pictures opened while copying');
    // One is there already, one is only as long as another, one is as long as none: two are opened.
    const other = Buffer.from(old(20));
    other[400] ^= 255;
    const album = only('Album', { 'again.jpg': old(7), 'like.jpg': other, 'new.jpg': Buffer.concat([photo(5), Buffer.alloc(10)]) });
    let p = await c.look(null, album);
    eq([p.fresh.photos, p.fresh.already.length, opened()], [2, 1, [name(7), name(20)]], 'photos, and the old ones opened for them');
    const r = await c.run({});
    eq([r.added, r.already], [2, 1], 'and once imported');
    // A scan for Documents that is in Photos already is named.
    p = await c.look('doc', only('Scans', { 'a scan.jpg': old(33) }));
    eq([p.fresh.docs.n, p.fresh.docs.inPhotos.map((f) => path.basename(f)), opened().length], [0, ['a scan.jpg'], 3], 'a scan that is an old picture');
    // One that grew into an old picture since it was looked at: seen while copying.
    const grows = only('Grows', { 'one.jpg': photo(77), 'two.jpg': photo(78) });
    eq((await c.look(null, grows)).fresh.photos, 2, 'before it grows');
    fs.writeFileSync(path.join(grows, 'one.jpg'), old(44));
    const g = await c.run({});
    eq([g.added, g.already], [1, 1], 'one that has become an old picture');
    // A document that a photo as long took the place of since: that length was never looked for either.
    const swaps = only('Swaps', { 'paper.pdf': Buffer.concat([M.pdf({ pages: [{ lines: [{ t: 'Soon a scan' }] }] }), Buffer.alloc(old(55).length)]).subarray(0, old(55).length) });
    eq((await c.look('doc', swaps)).fresh.docs.n, 1, 'before it is replaced');
    fs.writeFileSync(path.join(swaps, 'paper.pdf'), old(55));
    const w = await c.run({});
    eq(w.added, 0, 'a document that has become an old picture');
    // One added by itself, to a memory, after imports that never looked at its length: it is there already.
    const one = JSON.parse((await D.request(s.port, 'PUT', '/api/library/added?name=again.jpg', { body: old(2990), headers: { 'Content-Type': 'image/jpeg' } })).body);
    eq(one.item.file, `photos/${name(2990)}.jpg`, 'an old picture added by itself');
    expect(!s.err(), `the server reported: ${s.err().slice(0, 400)}`);
  } finally {
    await s.stop();
    rm(dir);
    rm(box);
  }
}

// ---------- killed at each step ----------
async function crashes() {
  const steps = ['planned', 'running', 'tmp:3', 'copied:2', 'linked:3', 'placed:5', 'meta', 'stored', 'stored:2', 'reserved:3'];
  const all = steps.flatMap((x, i) => [[x, null], ...(i % 2 ? [[x, 'doc']] : [])]);
  await Promise.all([0, 1, 2].map(async (lane) => {
    for (const [step, side] of all.filter((_, i) => i % 3 === lane)) {
      const t = mixed(`dicrash-${step.replace(':', '')}${side || ''}`);
      const before = tree(t.root);
      let s = await D.startServer(t.dir, { env: { ALLMYLIFE_TEST_CRASH: `import-${step}`, ALLMYLIFE_TEST_GROUP: '4', ...(step.startsWith('reserved') ? { ALLMYLIFE_TEST_NO_LINKS: '1' } : {}) } });
      try {
        let c = client(s.port);
        await c.folder(t.pv);
        const { fresh: f } = await c.look(side, t.root);
        await c.api('POST', '/import/start', { options: { timeline: true } }).catch(() => {});
        await Promise.race([s.dead, new Promise((_, no) => setTimeout(() => no(new Error('the kill never came')), 40000))]);
        s = await D.startServer(t.dir);
        c = client(s.port);
        const st = await c.status();
        let end;
        if (step === 'planned') {
          eq([st.job, fs.existsSync(path.join(t.pv, 'Documents'))], [null, false], 'half a plan');
          await c.look(side, t.root);
          end = await c.run({ timeline: true });
        } else {
          eq([st.job && st.job.phase, st.job && st.job.why, st.job && st.job.side], ['paused', 'closed', side], 'the import after the stop');
          await c.ok('POST', '/import/continue', { id: st.job.id });
          end = (await c.phase('done')).job;
        }
        eq([end.added, end.documents, end.twice, end.failed], [f.photos + f.videos + f.docs.n, f.docs.n, 1, 0], 'added, documents, twice, failed');
        const l = whole(t.dir, t.pv, 'after continuing');
        expect(!pairs(l, () => true).some((x) => / \(2\)\.[a-z]+$/.test(x)), 'a copy was made twice');
        expect(l.live.every((i) => sha(i.src_path) === i.stored_fp), 'a copy isn’t the original');
        eq([l.live.filter(isDoc).length, l.journal.length], [f.docs.n, 0], 'the documents, and the journal');
        eq(tree(t.root), before, 'the folder as it was');
      } catch (err) {
        throw new Error(`killed at ${step} (${side}): ${err.message}\n${s.err().slice(0, 600)}`);
      } finally {
        await s.stop();
        t.end();
      }
    }
  }));
}

// ---------- drives, files that can't be read, and the internet's mark ----------
const markOf = (f) => {
  try {
    return fs.readFileSync(`${f}:Zone.Identifier`, 'latin1');
  } catch {
    return null;
  }
};
async function stops() {
  const t = mixed('distops');
  const full = path.join(t.box, 'full.txt'); // (see electron/library-worker.cjs)
  const MARK = '[ZoneTransfer]\r\nZoneId=3\r\nHostUrl=about:internet\r\n';
  const contract = path.join(t.root, 'Home', 'Rental contract, Rua das Flores.pdf');
  const was = fs.statSync(contract);
  const ntfs = process.platform === 'win32';
  if (ntfs) {
    fs.writeFileSync(`${contract}:Zone.Identifier`, MARK);
    fs.utimesSync(contract, was.atime, was.mtime);
  }
  const s = await D.startServer(t.dir, { env: { ALLMYLIFE_TEST_FULL: full, ALLMYLIFE_TEST_GROUP: '3' } });
  try {
    const c = client(s.port);
    await c.folder(t.pv);
    const { fresh: f } = await c.look(null, t.root);
    fs.writeFileSync(full, 'tmp:5');
    const { id } = await c.ok('POST', '/import/start', { options: {} });
    let job = (await c.phase(['paused', 'done'])).job;
    eq([job.phase, job.why], ['paused', 'disk-full'], 'a full drive');
    whole(t.dir, t.pv, 'with a full drive');
    fs.rmSync(full);
    fs.renameSync(t.root, `${t.root} gone`);
    await c.ok('POST', '/import/continue', { id });
    eq((await c.phase('paused')).job.why, 'source-gone', 'without the folder');
    fs.renameSync(`${t.root} gone`, t.root);
    // One of them is gone meanwhile, another is no document any more: named, and the rest comes in.
    const left = library(t.dir).journal.filter((j) => j.state === 'planned' && /"k":"document"/.test(j.info) && !/"o":1/.test(j.info)).map((j) => j.rel);
    expect(left.length > 2, `too few are left to try this: ${left}`);
    const at = (rel) => path.join(t.box, rel);
    const lost = left.find((x) => !/Rental/.test(x) && !/deed/.test(x));
    const other = left.find((x) => x !== lost && !/Rental/.test(x) && !/deed/.test(x));
    fs.rmSync(at(lost));
    fs.writeFileSync(at(other), Buffer.alloc(500, 3));
    await c.ok('POST', '/import/continue', { id });
    job = (await c.phase('done')).job;
    eq([job.added, job.failed], [f.photos + f.videos + f.docs.n - 2, 1], 'the rest');
    eq((await c.ok('GET', `/import/files?id=${id}&what=failed`)).map((x) => x.path), [lost], 'the one that is gone');
    const l = whole(t.dir, t.pv, 'after all that');
    if (ntfs) {
      const mine = path.join(t.pv, l.live.find((i) => /Rental/.test(i.file)).file.slice(3));
      eq([markOf(mine), fs.statSync(mine).mtimeMs, fs.statSync(mine).size], [MARK, was.mtimeMs, was.size], 'the mark from the internet, and the file’s own time');
      expect(l.live.every((i) => /Rental/.test(i.file) || markOf(path.join(t.pv, i.file.slice(3))) === null), 'a mark on a file that had none');
      // Added to a memory, with the number its page was told; and nothing but a number is taken.
      const put = async (name, zone) => {
        const r = await D.request(s.port, 'PUT', `/api/library/added?side=doc&name=${name}&modified=1600000000000${zone}`, { body: M.pdf({ pages: [{ lines: [{ t: name }] }] }) });
        expect(r.status === 200, `adding answered ${r.status} ${r.body}`);
        return path.join(t.pv, JSON.parse(r.body).item.file.slice(3));
      };
      const [a, b, x] = [await put('a.pdf', '&zone=3'), await put('b.pdf', ''), await put('x.pdf', '&zone=3%0d%0aZoneId=0')];
      eq([markOf(a), fs.statSync(a).mtimeMs, markOf(b), markOf(x)], ['[ZoneTransfer]\r\nZoneId=3\r\n', 1600000000000, null, null], 'the marks of files added to a memory');
      // Photos and Videos moved: the marks go along.
      const to = path.join(t.box, 'Moved');
      await c.ok('POST', '/keep/move', { folder: await c.offer({ dir: to }) });
      await waitFor(async () => ((await c.ok('GET', '/keep')).job || {}).phase === 'done', 'the move', 30000);
      const dir = library(t.dir).db.meta.pvDir;
      expect(!F.samePath(dir, t.pv), 'the folder didn’t move');
      eq(markOf(path.join(dir, path.relative(t.pv, mine))), MARK, 'the mark after a move');
      eq(await require('../lib/webmark.cjs').carry(mine, path.join(t.box, 'nowhere', 'x.pdf')), false, 'a mark that can’t be written');
    }
    expect(!s.err(), `the server reported: ${s.err().slice(0, 400)}`);
  } finally {
    await s.stop();
    t.end();
  }
}

// ---------- a document's date, pages and first page ----------
async function looks() {
  const t = mixed('dilooks');
  // Stands in for the hidden window: does what the file says for each name, and writes down what it was asked.
  const says = path.join(t.box, 'says.json');
  const asked = path.join(t.box, 'asked.txt');
  const mod = path.join(t.box, 'look.cjs');
  fs.writeFileSync(mod, `const fs = require('fs'); const path = require('path');
module.exports = { look: async ({ kind, file, type }) => {
  const n = file ? path.basename(file) : type;
  const say = JSON.parse(fs.readFileSync(${JSON.stringify(says)}, 'utf8'));
  const r = say[n] || (kind === 'pdf' ? say.pdf : { shows: 1, w: 1, h: 1, jpeg: 'SMALL' });
  fs.appendFileSync(${JSON.stringify(asked)}, kind + ' ' + n + '\\n');
  if (r.after) while (!fs.existsSync(r.after)) await new Promise((ok) => setTimeout(ok, 20));
  if (r.never) return null;
  if (r.breaks) throw new Error('it broke');
  return { ...r, jpeg: r.jpeg ? Buffer.from(r.jpeg) : undefined };
} };`);
  const say = (o) => fs.writeFileSync(says, JSON.stringify(o));
  const go = path.join(t.box, 'go');
  const mine = { shows: 1, pages: 4, made: "D:20180903101500+01'00'", jpeg: 'JPEG' };
  say({ pdf: mine, 'First job contract.pdf': { ...mine, after: go }, 'Pottery course certificate.pdf': { never: true }, 'deed 1.pdf': { breaks: true }, 'deed 2 again.pdf': { shows: 1 } });
  let s = await D.startServer(t.dir, { env: { ALLMYLIFE_TEST_LOOKS: mod } });
  try {
    let c = client(s.port);
    await c.folder(t.pv);
    t.put('Home/with a picture.docx', M.docx({ paras: ['x'], pages: 3, thumb: photo(3) }));
    await c.look(null, t.root);
    await c.run({});
    const of = (n) => library(t.dir).live.find((i) => path.basename(i.src_path) === n);
    // The window is still busy with one of them. It is edited meanwhile: what the window then says is about the old one.
    await waitFor(() => fs.existsSync(asked) && /First job/.test(fs.readFileSync(asked, 'utf8')), 'the window to be asked about the slow one', 20000);
    const job = of('First job contract.pdf');
    fs.writeFileSync(path.join(t.pv, job.file.slice(3)), M.pdf({ pages: [{ lines: [{ t: 'Signed' }] }] }));
    await c.ok('POST', '/keep/docs', {});
    say({ pdf: mine, 'First job contract.pdf': { shows: 1, pages: 1, made: 'D:20010101000000Z', jpeg: 'NEW' }, 'deed 2 again.pdf': { shows: 1 }, 'Pottery course certificate.pdf': { never: true }, 'deed 1.pdf': { breaks: true } });
    const seenAt = of('First job contract.pdf');
    expect(seenAt.edited_at && seenAt.shows === null && seenAt.pages === null, `an answer that hasn’t come is written down: ${JSON.stringify(seenAt)}`);
    fs.writeFileSync(go, '');
    await waitFor(() => of('First job contract.pdf').pages === 1, 'the edited one to be read again', 20000);
    const it = of('First job contract.pdf');
    eq([it.taken, it.shows], [null, 1], 'a date is not taken from an edited file');
    await waitFor(async () => (await c.status()).looksLeft === 0, 'only those that wait for the next start to be left, which don’t count', 20000);
    await waitFor(async () => of('Rental contract, Rua das Flores.pdf').shows === 1 && of('with a picture.docx').thumb, 'the others', 20000);
    const lease = of('Rental contract, Rua das Flores.pdf');
    eq([lease.pages, lease.taken, lease.taken_off, lease.taken_from, lease.taken_sure, lease.last_by], [4, '2018-09-03T10:15:00', '+01:00', 'document', 0, lease.origin], 'what a PDF says');
    eq((await D.request(s.port, 'GET', `/${lease.thumb}?v=${lease.edited_at}`)).body, 'JPEG', 'its first page, served');
    // No answer, or a broken window: nothing is written, least of all that it can't be shown; it is asked again at the next start.
    eq([of('Pottery course certificate.pdf').shows, of('deed 1.pdf').shows], [null, null], 'those the window didn’t answer for');
    eq([of('deed 2 again.pdf').shows, of('deed 2 again.pdf').thumb, of('deed 2 again.pdf').pages], [1, null, null], 'one with nothing to say');
    eq([of('Course notes.txt').shows, of('with a picture.docx').pages], [1, 3], 'text, and a Word file');
    expect(!library(t.dir).items.some((i) => i.kind === 'document' && i.shows === 0), 'a document that “can’t be shown”');
    // An edited Word file: its pages are read again.
    const w = of('with a picture.docx');
    fs.writeFileSync(path.join(t.pv, w.file.slice(3)), M.docx({ paras: ['x', 'y'], pages: 7 }));
    await c.ok('POST', '/keep/docs', {});
    await waitFor(() => of('with a picture.docx').pages === 7, 'its new number of pages', 20000);
    eq(of('with a picture.docx').thumb, null, 'the picture of the version before');
    // Opened while the background look is still at it: the pages the viewer counted stay, not the number Word saved in the file.
    const go2 = path.join(t.box, 'go2');
    const times = () => fs.readFileSync(asked, 'utf8').split('picture image/jpeg').length;
    const n = times();
    say({ pdf: mine, 'Pottery course certificate.pdf': { never: true }, 'deed 1.pdf': { breaks: true }, 'image/jpeg': { shows: 1, w: 1, h: 1, jpeg: 'SMALL', after: go2 } });
    fs.writeFileSync(path.join(t.pv, w.file.slice(3)), M.docx({ paras: ['x', 'y', 'z'], pages: 9, thumb: photo(3) }));
    await c.ok('POST', '/keep/docs', {});
    await waitFor(() => times() > n, 'the picture in the Word file to be looked at', 20000);
    await c.ok('POST', `/doc/${w.id}/pages`, { pages: 2, edited_at: of('with a picture.docx').edited_at });
    fs.writeFileSync(go2, '');
    await waitFor(() => of('with a picture.docx').shows === 1, 'the background look', 20000);
    eq([of('with a picture.docx').pages, !!of('with a picture.docx').thumb], [2, true], 'the pages the viewer counted');
    await s.stop();
    say({ pdf: mine });
    s = await D.startServer(t.dir, { env: { ALLMYLIFE_TEST_LOOKS: mod } });
    c = client(s.port);
    await waitFor(() => of('Pottery course certificate.pdf').shows === 1 && of('deed 1.pdf').shows === 1, 'the next start', 20000);
    eq((await c.status()).looksLeft, library(t.dir).live.filter((i) => i.shows === null).length, 'how many are left');
  } finally {
    await s.stop();
    t.end();
  }
}

// ---------- a small picture that was being made when a backup was restored ----------
// (A restore waits ten seconds for one.)
async function lateLook() {
  const { DatabaseSync } = require('node:sqlite');
  const dir = D.seedDir('dilate');
  const box = tmpDir('dilate-files');
  const pv = path.join(box, 'Pictures', 'AllMyLife');
  const [go, asked, mod] = ['go', 'asked.txt', 'look.cjs'].map((n) => path.join(box, n));
  fs.writeFileSync(mod, `const fs = require('fs');
module.exports = { look: async () => {
  const first = !fs.existsSync(${JSON.stringify(asked)});
  fs.appendFileSync(${JSON.stringify(asked)}, 'x');
  if (first) while (!fs.existsSync(${JSON.stringify(go)})) await new Promise((ok) => setTimeout(ok, 20));
  return { shows: 1, w: 1, h: 1, jpeg: Buffer.from(first ? 'EARLIER' : 'RIGHT') };
} };`);
  fs.mkdirSync(path.join(box, 'A'));
  fs.writeFileSync(path.join(box, 'A', 'one.jpg'), photo(1));
  const s = await D.startServer(dir, { env: { ALLMYLIFE_TEST_LOOKS: mod } });
  try {
    const c = client(s.port);
    await c.folder(pv);
    await c.look(null, path.join(box, 'A'));
    await c.run({});
    await waitFor(() => fs.existsSync(asked), 'the window to be asked');
    const file = path.join(box, 'backup.db');
    const raw = new DatabaseSync(path.join(dir, 'library.db'), { readOnly: true });
    raw.prepare('VACUUM INTO ?').run(file);
    raw.close();
    const { id: was } = library(dir).imports[0];
    const q = await c.ok('GET', `/import/removal?id=${was}`);
    const { mark } = JSON.parse((await D.request(s.port, 'POST', '/api/library/restore', { body: fs.readFileSync(file) })).body);
    const tl = D.savedFile(dir);
    const put = await D.putTimeline(s.port, { ...tl, libRestore: mark, updatedAt: '2031-01-01T00:00:00.000Z' }, tl.updatedAt || '');
    expect(put.status === 200, `the restore answered ${put.status} ${put.body}`);
    fs.writeFileSync(go, '');
    const thumb = () => library(dir).live[0].thumb;
    await waitFor(thumb, 'the small picture', 20000);
    await new Promise((r) => setTimeout(r, 500));
    eq([fs.readFileSync(asked, 'utf8'), fs.readFileSync(path.join(pv, thumb().slice(3)), 'utf8')], ['xx', 'RIGHT'], 'the small picture after the restore');
    // A yes to what was asked before the restore was about the other library, though it is the same photo.
    eq([(await c.api('POST', '/import/remove', { id: was, mark: q.mark })).status, library(dir).live.length], [409, 1], 'a yes from before the restore');
    expect(!s.err(), `the server reported: ${s.err().slice(0, 400)}`);
  } finally {
    await s.stop();
    rm(dir);
    rm(box);
  }
}

// ---------- one document, for the page ----------
async function routes() {
  const t = mixed('diroutes');
  const s = await D.startServer(t.dir);
  try {
    const c = client(s.port);
    await c.folder(t.pv);
    await c.look(null, t.root);
    await c.run({});
    const l = library(t.dir);
    const of = (n) => l.live.find((i) => path.basename(i.src_path) === n);
    const look = async (n) => c.ok('GET', `/doc/${of(n).id}/look`);
    let r = await look('Speech for Grandma’s 80th.docx');
    eq([r.id, r.edited_at, r.format, r.type, r.view.kind, r.view.paras[0].t, r.pages], [of('Speech for Grandma’s 80th.docx').id, null, 'docx', 'view', 'text', 'Speech for Grandma’s 80th', 2], 'a Word file');
    r = await look('Course notes.txt');
    expect(r.type === 'text' && /Kiln opens/.test(r.text) && r.more === false && r.rtl === false, `a text: ${JSON.stringify(r)}`);
    eq((await look('رسالة من جدتي.txt')).rtl, true, 'an Arabic text');
    eq((await look('deed 1.pdf')).type, 'none', 'a PDF');
    const id = of('deed 1.pdf').id;
    eq(await c.ok('POST', `/doc/${id}/pages`, { pages: 12, edited_at: null }), { pages: 12 }, 'the pages the viewer counted');
    const it = library(t.dir).db.items[id];
    eq([it.pages, it.last_by], [12, it.origin], 'which is nobody’s change');
    const old = await c.api('POST', `/doc/${id}/pages`, { pages: 9, edited_at: '2020-01-01T00:00:00.000Z' });
    eq([old.status, old.json.why, library(t.dir).db.items[id].pages], [409, 'edited', 12], 'pages of another version');
    for (const bad of [{ pages: 0 }, { pages: 1.5 }, { pages: '3' }, {}, null]) eq((await c.api('POST', `/doc/${id}/pages`, bad)).status, 400, `pages ${JSON.stringify(bad)}`);
    eq([(await c.api('GET', '/doc/nothing/look')).status, (await c.api('GET', '/doc/nothing/look')).json.why], [404, 'missing'], 'a document that isn’t there');
    eq((await c.api('POST', `/doc/${id}/look`, {})).status, 405, 'the wrong way to ask');
    fs.renameSync(path.join(t.pv, of('Course notes.txt').file.slice(3)), path.join(t.box, 'away.txt'));
    r = await c.api('GET', `/doc/${of('Course notes.txt').id}/look`);
    eq([r.status, r.json.why], [404, 'missing'], 'its file is gone');
    fs.renameSync(t.pv, `${t.pv} gone`);
    r = await c.api('GET', `/doc/${id}/look`);
    eq([r.status, r.json.why], [404, 'away'], 'its drive is gone');
    fs.renameSync(`${t.pv} gone`, t.pv);
    expect(!s.err(), `the server reported: ${s.err().slice(0, 400)}`);
    await s.stop();

    // What may be handed to its own program: by what is in the file, and its ending.
    const { createImports } = require('../lib/imports.cjs');
    const items = {};
    const imports = createImports({ dataDir: t.dir, library: { readable: true, on: true, call: async (op, q) => (op === 'importFolder' ? { dir: t.pv, id: F.readMark(t.pv).id, vol: F.volumeOf(t.pv) } : op === 'importAddedGet' ? items[q.id] || null : null) }, inQueue: (fn) => fn(), timelineNames: () => [] });
    // A PDF past what the page's viewer opens never goes to the hidden window either: it is done, without a picture.
    {
      const asked = [];
      const seen = [];
      let todo = ['big.pdf', 'small.pdf'].map((n, i) => ({ id: `p${i}`, format: 'pdf', file: `pv/${n}`, edited_at: null, stored_fp: n }));
      for (const n of ['big.pdf', 'small.pdf']) fs.writeFileSync(path.join(t.pv, n), 'x');
      const own = createImports({ dataDir: t.dir, library: { readable: true, on: true, call: async (op, q) => { if (op === 'importFolder') return { dir: t.pv, id: F.readMark(t.pv).id, vol: F.volumeOf(t.pv) }; if (op === 'importDocLooksTodo') { const l = todo; todo = []; return l; } if (op === 'importDocSeen') seen.push(q); return op === 'importLooksTodo' ? [] : null; } }, inQueue: (fn) => fn(), timelineNames: () => [] });
      own.setHost({ look: async ({ file }) => { asked.push(path.basename(file)); return { shows: 1, pages: 1 }; } });
      const real = fs.promises.lstat;
      fs.promises.lstat = async (f, ...a) => { const st = await real(f, ...a); if (path.basename(String(f)) === 'big.pdf') st.size = 1024 ** 3 + 1; return st; };
      own.looksSoon();
      await waitFor(() => seen.length === 2, 'both PDFs').finally(() => { fs.promises.lstat = real; });
      eq([asked, seen.map((x) => [x.id, x.pages, x.thumb])], [['small.pdf'], [['p0', null, null], ['p1', 1, null]]], 'a PDF that is too big');
      await own.close();
    }
    // An Office file is read in its own process in the background too, never in this one: it saves the memories. And a file that
    // was still being found when a restore came gives the library that came nothing.
    {
      const { createImports: make } = require('../lib/imports.cjs');
      const docs = require('../lib/docs.cjs');
      const { spawn } = require('../lib/import-host.cjs');
      const seen = [];
      let todo = [{ id: 'word000001', format: 'docx', file: 'pv/w.docx', edited_at: null, stored_fp: 'w' }];
      let pics = [];
      fs.writeFileSync(path.join(t.pv, 'w.docx'), M.docx({ paras: ['x'], pages: 3, thumb: photo(3) }));
      fs.writeFileSync(path.join(t.pv, 'p.jpg'), photo(1));
      const once = (l) => l.splice(0);
      const own = make({ dataDir: t.dir, library: { readable: true, on: true, call: async (op, q) => { if (op === 'importFolder') return { dir: t.pv, id: F.readMark(t.pv).id, vol: F.volumeOf(t.pv) }; if (op === 'importDocLooksTodo') return once(todo); if (op === 'importLooksTodo') return once(pics); if (op === 'importDocSeen') seen.push(q); if (op === 'importSeen') seen.push(...q.rows); return op === 'keepGet' ? {} : op === 'docsStored' ? [] : null; } }, inQueue: (fn) => fn(), timelineNames: () => [] });
      let ends = () => false; // the reader, by what it is asked
      own.setHost({ spawn: (...a) => { const p = spawn(...a); return { ...p, post: (m) => (ends(m) ? p.kill() : p.post(m)) }; }, look: async ({ bytes }) => ({ shows: 1, w: 1, h: 1, jpeg: Buffer.from(bytes ? String(bytes.length) : 'EARLIER') }) });
      const [look, stored] = [docs.look, F.stored];
      const small = (id) => path.join(t.pv, F.HOME, 'thumbs', id.slice(-2), id + '.jpg');
      try {
        docs.look = async () => { throw new Error('read in the server'); };
        own.looksSoon();
        await waitFor(() => seen.length === 1, 'the Word file to be read outside the server', 20000);
        eq([seen[0].pages, fs.readFileSync(small('word000001'), 'utf8')], [3, String(photo(3).length)], 'its pages and its picture');
        await waitFor(() => own.idle(), 'the end of that');
        // One that ends the process each time is tried a few times, and is done then: not again at every start. Ended once
        // only, by something else, it is read after all.
        for (const [id, times, pages, tries] of [['word000002', 9, null, 3], ['word000003', 1, 3, 2]]) {
          let n = 0;
          ends = () => n++ < times;
          todo = [{ id, format: 'docx', file: 'pv/w.docx', edited_at: null, stored_fp: 'w' }];
          own.looksSoon();
          await waitFor(() => seen.some((x) => x.id === id), 'the Word file that ends its reader', 20000);
          eq([seen.pop().pages, n], [pages, tries], `a reader that ended ${times} times`);
          await waitFor(() => own.idle(), 'the end of that');
        }
        let go;
        let asked = false;
        const gate = new Promise((r) => (go = r));
        F.stored = async (...a) => { asked = true; await gate; return stored(...a); };
        pics = [{ id: 'photo00001', kind: 'photo', file: 'pv/p.jpg' }];
        own.looksSoon();
        await waitFor(() => asked, 'the photo to be looked for');
        const opened = own.open();
        await new Promise((r) => setTimeout(r, 100));
        go();
        await opened;
        await waitFor(() => own.idle(), 'the end of the older look', 20000);
        eq([seen.length, fs.existsSync(small('photo00001'))], [1, false], 'a small picture for the library that was there before');
      } finally {
        [docs.look, F.stored] = [look, stored];
        await own.close();
      }
    }
    // Not known just now is not "gone".
    {
      const lib = { readable: true, on: true, call: async (op) => { if (op === 'importFolder') return { dir: t.pv, id: F.readMark(t.pv).id, vol: F.volumeOf(t.pv) }; if (lib.fails) throw Object.assign(new Error('the library is off'), { status: 503 }); return op === 'importAddedGet' ? { id: 'x', state: 'stored', kind: 'document', format: 'pdf', file: 'pv/small.pdf' } : null; } };
      const own = createImports({ dataDir: t.dir, library: lib, inQueue: (fn) => fn(), timelineNames: () => [] });
      const why = () => own.docLook('x').then((r) => r.type, (err) => err.why);
      const real = fs.promises.lstat;
      const said = [await why()];
      fs.promises.lstat = async (f, ...a) => { if (path.basename(String(f)) === 'small.pdf') throw Object.assign(new Error('EPERM'), { code: 'EPERM' }); return real(f, ...a); };
      said.push(await why());
      fs.promises.lstat = real;
      lib.fails = true;
      said.push(await why());
      lib.fails = false;
      lib.readable = false;
      said.push(await why());
      lib.readable = true;
      fs.rmSync(path.join(t.pv, 'small.pdf'));
      said.push(await why());
      eq(said, ['none', 'unreachable', 'unreachable', 'unreachable', 'missing'], 'a file that can’t be asked about just now');
      await own.close();
    }
    const opens = async (name, b, more = { kind: 'document' }) => {
      fs.writeFileSync(path.join(t.pv, name), b);
      items.x = { id: 'x', state: 'stored', file: `pv/${name}`, ...more };
      return imports.docToOpen('x').then((f) => path.basename(f), (err) => err.why);
    };
    const pdf = M.pdf({ pages: [{ lines: [{ t: 'x' }] }] });
    eq([await opens('a.pdf', pdf), await opens('a.docm', M.docx({ paras: ['x'], macro: true })), await opens('a.jpg', photo(1), { kind: 'photo', shelf: 'doc' }), await opens('a.txt', 'words')], ['a.pdf', 'a.docm', 'a.jpg', 'a.txt'], 'what opens');
    for (const [n, b] of [['a.exe', pdf], ['a.js', 'words'], ['a.lnk', photo(1)], ['b.pdf', Buffer.from('MZ and a program')], ['a.html', '<b>x</b>'], ['a.bat', 'echo'], ['c.jpg', Buffer.from('MZ')]]) eq(await opens(n, b), 'not-a-document', `opening ${n}`);
    eq(await opens('v.mp4', pdf, { kind: 'video' }), 'missing', 'a video');
    items.x = { id: 'x', state: 'stored', kind: 'document', file: 'pv/../outside.pdf' };
    fs.writeFileSync(path.join(path.dirname(t.pv), 'outside.pdf'), pdf);
    eq(await imports.docToOpen('x').catch((err) => err.why), 'missing', 'a file outside the folder');
    await imports.close();
  } finally {
    await s.stop();
    t.end();
  }
}

// ---------- what outside reviews found: each by itself, so one run names all that is wrong ----------
async function faults() {
  const wrong = [];
  const check = async (name, fn, env = {}) => {
    const dir = D.seedDir('difaults');
    const box = tmpDir('difaults-files');
    const pv = path.join(box, 'Pictures', 'AllMyLife');
    const only = (folder, files) => {
      const at = path.join(box, folder);
      fs.mkdirSync(at, { recursive: true });
      for (const [n, b] of Object.entries(files)) fs.writeFileSync(path.join(at, n), b);
      return at;
    };
    const t = { dir, box, pv, only, s: null, c: null };
    t.start = async (more = env) => {
      if (t.s) await t.s.stop();
      t.s = await D.startServer(dir, { env: more });
      return (t.c = client(t.s.port));
    };
    t.go = async (side, at, options = {}) => ({ p: await t.c.look(side, ...[].concat(at)), r: await t.c.run(options) });
    t.of = (n) => library(dir).live.find((i) => path.basename(i.src_path) === n);
    t.stored = (it) => path.join(pv, ...it.file.slice(3).split('/'));
    try {
      await t.start();
      await t.c.folder(pv);
      await fn(t);
      expect(!t.s.err(), `the server reported: ${t.s.err().slice(0, 400)}`);
    } catch (err) {
      wrong.push(`${name}: ${err.message}`);
    } finally {
      await t.s.stop();
      rm(dir);
      rm(box);
    }
  };
  const pdf = (text) => M.pdf({ pages: [{ lines: [{ t: text }] }] });
  // Two pictures as long as each other, the same for more than their first 64 KB.
  const scan = (end) => Buffer.concat([photo(20), Buffer.alloc(100 * 1024, 32), Buffer.from(end)]);
  const names = (l) => l.map((x) => path.basename(x.path || x)).sort();

  // Edited in Word a moment ago, and nobody has looked since: neither the question nor the removal takes it.
  await check('an edit nobody noticed yet', async (t) => {
    const { r } = await t.go(null, t.only('A', { 'a.docx': M.docx({ paras: ['a'] }), 'b.docx': M.docx({ paras: ['b'] }), 'c.docx': M.docx({ paras: ['c'] }) }));
    fs.writeFileSync(t.stored(t.of('a.docx')), M.docx({ paras: ['a', 'and what I wrote'] }));
    const q = await t.c.ok('GET', `/import/removal?id=${r.id}`);
    eq([q.count, q.keep.changed], [2, 1], 'what removing it would take');
    fs.writeFileSync(t.stored(t.of('b.docx')), M.docx({ paras: ['b', 'and more'] }));
    const gone = await t.c.ok('POST', '/import/remove', { id: r.id });
    eq([gone.removed, gone.keep.changed, library(t.dir).live.map((i) => path.basename(i.src_path)).sort()], [1, 2, ['a.docx', 'b.docx']], 'what it took');
  });

  // Open in a program that lets nobody else read it, or with its drive away, a document that isn't as it came in can hold
  // what someone wrote: it stays, and the question says so.
  await check('a document that can’t be read when its import is removed', async (t) => {
    const { hold } = require('./library-restore.cjs');
    const { r } = await t.go(null, t.only('A', { 'a.docx': M.docx({ paras: ['a'] }), 'b.docx': M.docx({ paras: ['b'] }), 'one.jpg': photo(1) }));
    const at = t.stored(t.of('a.docx'));
    fs.writeFileSync(at, M.docx({ paras: ['a', 'and what I wrote'] }));
    const end = await hold(at);
    try {
      const q = await t.c.ok('GET', `/import/removal?id=${r.id}`);
      eq([q.count, q.keep.changed, q.keep.unsure], [2, 0, 1], 'the question');
      const gone = await t.c.ok('POST', '/import/remove', { id: r.id, mark: q.mark });
      eq([gone.removed, library(t.dir).live.map((i) => path.basename(i.src_path))], [2, ['a.docx']], 'what went');
      await t.c.ok('POST', '/import/putback', { id: r.id, mark: gone.mark });
    } finally {
      await end();
    }
    eq((await t.c.ok('GET', `/import/removal?id=${r.id}`)).keep.changed, 1, 'once it is closed');
    fs.renameSync(t.pv, `${t.pv} gone`);
    const q = await t.c.ok('GET', `/import/removal?id=${r.id}`);
    eq([q.count, q.keep.changed, q.keep.unsure], [1, 1, 1], 'with their drive away');
    fs.renameSync(`${t.pv} gone`, t.pv);
    // One that was deleted in Explorer has nothing to lose.
    fs.rmSync(t.stored(t.of('b.docx')));
    eq((await t.c.ok('GET', `/import/removal?id=${r.id}`)).keep.unsure, 0, 'one whose file is gone');
  });

  // As long and as old as before, but not the same: some programs put a file's old time back. And one as it came in that
  // nobody can read now can't be told, whatever its size and time say.
  await check('a document whose size and time say nothing', async (t) => {
    const { hold } = require('./library-restore.cjs');
    const { r } = await t.go(null, t.only('A', { 'a.pdf': pdf('one'), 'b.pdf': pdf('two'), 'c.pdf': pdf('six') }));
    const at = t.stored(t.of('a.pdf'));
    const st = fs.statSync(at);
    fs.writeFileSync(at, pdf('new'));
    fs.utimesSync(at, st.atime, st.mtime);
    eq([fs.statSync(at).size, Math.round(fs.statSync(at).mtimeMs)], [st.size, Math.round(st.mtimeMs)], 'what its size and time say');
    const end = await hold(t.stored(t.of('b.pdf')));
    try {
      const q = await t.c.ok('GET', `/import/removal?id=${r.id}`);
      eq([q.count, q.keep.changed, q.keep.unsure], [1, 1, 1], 'the question');
      eq((await t.c.ok('POST', '/import/remove', { id: r.id, mark: q.mark })).removed, 1, 'what went');
    } finally {
      await end();
    }
    eq(library(t.dir).live.map((i) => path.basename(i.src_path)).sort(), ['a.pdf', 'b.pdf'], 'what stays');
  });

  // The library's own copy can't be read (another program has it): the file to import is fine, and comes in.
  await check('a stored copy that can’t be read', async (t) => {
    const { hold } = require('./library-restore.cjs');
    await t.go('doc', t.only('A', { 'a.pdf': pdf('the same') }));
    const at = t.only('B', { 'b.pdf': pdf('the same') });
    const end = await hold(t.stored(t.of('a.pdf')));
    try {
      const { r } = await t.go('doc', at);
      eq([r.added, r.failed], [1, 0], 'while it is held');
    } finally {
      await end();
    }
    const { r } = await t.go('doc', t.only('C', { 'c.pdf': pdf('the same') }));
    eq([r.added, r.already], [0, 1], 'once it isn’t');
  });

  // Taken away with its import, and brought in from the other side: it comes back on the side that was promised.
  await check('back on the other side', async (t) => {
    const at = t.only('A', { 'scan.jpg': photo(9, '2021:08:14 09:30:15'), 'scan again.jpg': photo(9, '2021:08:14 09:30:15') });
    const placeOf = (l) => l.live.map((i) => [i.shelf, i.on_timeline, Object.keys(i.albums).map((a) => `${l.db.albums[a].kind}:${l.nameOf(a)}`)]);
    let x = await t.go(null, at, { timeline: true });
    const id = library(t.dir).live[0].id;
    await t.c.ok('POST', '/import/remove', { id: x.r.id });
    x = await t.go('doc', at);
    let l = whole(t.dir, t.pv, 'from Documents');
    eq([x.p.fresh.docs.n, x.r.added, x.r.documents, x.r.twice, x.r.inPhotos], [1, 1, 1, 1, 0], 'from Documents');
    eq([l.live[0].id, placeOf(l), !!l.live[0].name], [id, [['doc', 0, ['doc:A']]], true], 'a picture that comes back as a document');
    await t.c.ok('POST', '/import/remove', { id: x.r.id });
    x = await t.go(null, at, { timeline: true });
    l = whole(t.dir, t.pv, 'from Photos');
    eq([x.p.fresh.photos, x.r.added, x.r.documents], [1, 1, 0], 'from Photos');
    eq([l.live[0].id, placeOf(l)], [id, [[null, 1, ['import:A']]]], 'a scan that comes back as a photo');
  });

  // Another kind of file by the time it is copied: not what was agreed to, on either side.
  await check('another kind of file since the look', async (t) => {
    const at = t.only('A', { 'scan.pdf': photo(9), 'lease.pdf': pdf('lease'), 'one.jpg': photo(1) });
    await t.c.look(null, at);
    fs.writeFileSync(path.join(at, 'scan.pdf'), pdf('private'));
    let r = await t.c.run({ documents: false });
    let l = whole(t.dir, t.pv, 'without documents');
    eq([l.live.map((i) => path.basename(i.src_path)), r.added, r.docsOut, r.notImported, r.failed], [['one.jpg'], 1, 1, 1, 0], 'a photo that became a document');
    eq(names(await t.c.ok('GET', `/import/files?id=${r.id}&what=not`)), ['scan.pdf'], 'its list');
    await t.c.look(null, at);
    fs.writeFileSync(path.join(at, 'lease.pdf'), photo(12));
    r = await t.c.run({});
    l = whole(t.dir, t.pv, 'with documents');
    eq([l.live.map((i) => path.basename(i.src_path)).sort(), r.added, r.notImported], [['one.jpg', 'scan.pdf'], 1, 1], 'a document that became a photo');
    eq((await t.go(null, at)).r.added, 1, 'the next look brings it in');
  });

  // From Photos, beside scans kept in Documents: only a picture that is the same to its end is here already.
  await check('a scan that begins like another', async (t) => {
    await t.go('doc', t.only('A', { 'a.jpg': scan('first') }));
    let x = await t.go(null, t.only('B', { 'same.jpg': scan('first'), 'other.jpg': scan('other') }));
    eq([x.p.fresh.photos, names(x.p.fresh.already), x.r.added], [1, ['same.jpg'], 1], 'one the same, one not');
    // The kept one was changed in another program: its original isn't here any more.
    await t.go('doc', t.only('C', { 'c.jpg': photo(40) }));
    fs.writeFileSync(t.stored(t.of('c.jpg')), photo(33));
    x = await t.go(null, t.only('C', {}));
    eq([x.p.fresh.photos, x.r.added], [1, 1], 'the original of a scan that was edited');
  });

  // A drive with nothing left to copy may go; one with something left may not.
  const full = path.join(tmpDir('difaults-full'), 'full.txt');
  await check('a drive of documents that were left out', async (t) => {
    const a = t.only('A', { '1.jpg': photo(1), '2.jpg': photo(2), '3.jpg': photo(3) });
    const b = t.only('B', { 'x.pdf': pdf('x'), 'y.pdf': pdf('y') });
    await t.c.look(null, a, b);
    fs.writeFileSync(full, 'tmp:1');
    const { id } = await t.c.ok('POST', '/import/start', { options: { documents: false } });
    eq((await t.c.phase(['paused', 'done'])).job.why, 'disk-full', 'the pause');
    fs.rmSync(full);
    fs.renameSync(b, `${b} gone`);
    fs.renameSync(a, `${a} gone`);
    await t.c.ok('POST', '/import/continue', { id });
    eq((await t.c.phase(['paused', 'done'])).job.why, 'source-gone', 'without the photos’ drive');
    fs.renameSync(`${a} gone`, a);
    await t.c.ok('POST', '/import/continue', { id });
    const { job } = await t.c.phase(['paused', 'done']);
    eq([job.phase, job.added, job.docsOut], ['done', 3, 2], 'without the documents’ drive');
  }, { ALLMYLIFE_TEST_FULL: full, ALLMYLIFE_TEST_GROUP: '1' });
  rm(path.dirname(full));

  // Word's little file beside an open document is small and called like one; anything else is what is in it.
  await check('names that begin with ~$', async (t) => {
    const big = M.docx({ paras: Array.from({ length: 900 }, (_, i) => `Line ${Math.sin(i)}`) });
    expect(big.length > 4096, 'the document is too small to try this');
    const x = await t.go(null, t.only('A', { '~$100.jpg': photo(1), '~$letter.docx': 'lock', '~$real.docx': big }));
    eq([x.p.fresh.photos, x.p.fresh.docs.n, x.p.notImported.byReason, x.r.added], [1, 1, { 'system file': 1 }, 2], 'what comes in');
  });

  // Afterwards, in an import begun in Documents: every file is in one list, as it is in one number.
  await check('the lists of an earlier import', async (t) => {
    await t.go(null, t.only('A', { 'scan.jpg': photo(9), 'lease.pdf': pdf('lease') }));
    const { r } = await t.go('doc', t.only('B', { 'scan.jpg': photo(9), 'lease.pdf': pdf('lease'), 'new.pdf': pdf('new') }));
    const list = async (what) => names(await t.c.ok('GET', `/import/files?id=${r.id}&what=${what}`));
    eq([r.already, await list('already'), r.inPhotos, await list('inphotos')], [1, ['lease.pdf'], 1, ['scan.jpg']], 'here already, and in Photos already');
  });

  // A folder of Photos and Videos that became a link: what is behind it is somebody else's.
  const asked = path.join(tmpDir('difaults-asked'), 'asked.txt');
  const mod = path.join(path.dirname(asked), 'look.cjs');
  fs.writeFileSync(mod, `module.exports = { look: async ({ file }) => { require('fs').appendFileSync(${JSON.stringify(asked)}, (file || 'bytes') + '\\n'); return null; } };`);
  await check('behind a link', async (t) => {
    const files = { 'deed.pdf': pdf('deed'), 'note.docx': M.docx({ paras: ['x'], pages: 3, thumb: photo(3) }), 'one.jpg': photo(1) };
    await t.go(null, t.only('A', files), { albums: false });
    await t.s.stop();
    const read = () => library(t.dir).live.filter((i) => /[\\/]A[\\/]/.test(i.src_path)).map((i) => [i.id, i.shows, i.pages]);
    const known = read();
    for (const [n, at] of ['Documents/A', 'A'].map((x) => path.join(t.pv, ...x.split('/'))).entries()) {
      fs.renameSync(at, path.join(t.box, `outside ${n}`));
      fs.symlinkSync(path.join(t.box, `outside ${n}`), at, 'junction');
    }
    const c = await t.start({ ALLMYLIFE_TEST_LOOKS: mod });
    const x = await c.look(null, t.only('B', files));
    eq([known.length, x.fresh.photos, x.fresh.docs.n], [3, 1, 2], 'what the look says is new');
    eq((await c.run({})).added, 3, 'what comes in');
    await waitFor(() => fs.existsSync(asked) && /[\\/]B[\\/]one\.jpg/.test(fs.readFileSync(asked, 'utf8')) && /[\\/]B[\\/]deed\.pdf/.test(fs.readFileSync(asked, 'utf8')) && t.of('note.docx'), 'the new ones to be looked at', 20000);
    const was = fs.readFileSync(asked, 'utf8').split('\n').filter((f) => /[\\/]A[\\/][^\\/]+$/.test(f));
    eq(was, [], 'files behind the link that were read');
    eq(read(), known, 'what is written down about them');
  });
  rm(path.dirname(asked));

  // The internet's mark, when the file that has it is here already: the copy that is kept gets it, and nothing else of it changes.
  if (process.platform === 'win32') await check('the mark of a second copy', async (t) => {
    const MARK = '[ZoneTransfer]\r\nZoneId=3\r\nHostUrl=about:internet\r\n';
    const [one, two, three, four] = ['one', 'two', 'three', 'four'].map((x) => M.docx({ paras: [x] }));
    const a = t.only('A', { 'one.docx': one, 'two.docx': two, 'three.docx': three, 'four.docx': four });
    fs.writeFileSync(`${path.join(a, 'three.docx')}:Zone.Identifier`, '[ZoneTransfer]\r\nZoneId=2\r\n');
    fs.utimesSync(path.join(a, 'one.docx'), 1600000000.123, 1600000000.123);
    await t.go(null, a);
    const kept = ['one.docx', 'two.docx', 'three.docx', 'four.docx'].map((n) => t.stored(t.of(n)));
    // Saved by another program, its time isn't a whole number of milliseconds and couldn't be put back: no mark then.
    while (fs.statSync(kept[3]).mtimeMs % 1 === 0) fs.writeFileSync(kept[3], four);
    const facts = () => kept.map((f) => [String(fs.statSync(f, { bigint: true }).mtimeNs), sha(f)]);
    const before = facts();
    const b = t.only('B', { 'one.docx': one, 'three.docx': three, 'four.docx': four });
    for (const n of ['one.docx', 'three.docx', 'four.docx']) fs.writeFileSync(`${path.join(b, n)}:Zone.Identifier`, MARK);
    eq((await t.go(null, b)).r.already, 3, 'the same documents');
    const put = await D.request(t.s.port, 'PUT', '/api/library/added?side=doc&name=two.docx&modified=1600000000000&zone=3', { body: two });
    eq([put.status, JSON.parse(put.body).known], [200, true], 'one added to a memory');
    eq(kept.map(markOf), [MARK, '[ZoneTransfer]\r\nZoneId=3\r\n', '[ZoneTransfer]\r\nZoneId=2\r\n', null], 'the marks');
    eq(facts(), before, 'the times and what is in them');
  });

  expect(!wrong.length, `${wrong.length} of them:\n    ${wrong.join('\n    ')}`);
}

// ---------- the hidden window's reading of a PDF, with a stand-in for pdf.js ----------
// Opening it takes too long: nothing is known, so it is asked again. Drawing takes too long: only its picture is missing.
async function slow() {
  const dir = tmpDir('dislow');
  try {
    fs.mkdirSync(path.join(dir, 'pdfjs'));
    fs.copyFileSync(path.join(__dirname, '..', 'electron', 'thumbs.js'), path.join(dir, 'thumbs.cjs'));
    fs.writeFileSync(path.join(dir, 'pdfjs', 'pdf.min.mjs'), `
const never = new Promise(() => {});
const page = { getViewport: () => ({ width: 10, height: 10 }), render: () => ({ promise: never }) };
const doc = { numPages: 3, getMetadata: async () => ({ info: { CreationDate: 'D:2020' } }), getPage: async () => page };
const docs = { opens: never, reads: { ...doc, getMetadata: () => never }, page: { ...doc, getPage: () => never }, draws: doc, broken: { ...doc, getPage: async () => { throw new Error('damaged'); } } };
export const GlobalWorkerOptions = {}, AnnotationMode = {};
export class PDFWorker { destroy() {} }
export const getDocument = ({ url }) => {
  const n = url.split('/').pop();
  const no = (name) => Promise.reject(Object.assign(new Error(name), { name }));
  return { promise: n === 'shut' ? no('PasswordException') : n === 'unread' ? no('ResponseException') : Promise.resolve(docs[n]), destroy: async () => {} };
};`);
    fs.writeFileSync(path.join(dir, 'run.cjs'), `
const real = setTimeout;
globalThis.setTimeout = (fn, ms, ...a) => real(fn, ms / 100, ...a); // (its 20 seconds)
globalThis.window = globalThis;
globalThis.location = { href: 'http://127.0.0.1/x/thumbs.html' };
globalThis.document = { createElement: () => ({}) };
require('./thumbs.cjs');
(async () => {
  const out = {};
  for (const n of ['opens', 'reads', 'page', 'draws', 'broken', 'shut', 'unread']) out[n] = await window.look({ kind: 'pdf', url: n });
  process.stdout.write(JSON.stringify(out), () => process.exit(0));
})();`);
    const said = JSON.parse(require('child_process').execFileSync(process.execPath, [path.join(dir, 'run.cjs')], { timeout: 30000 }).toString());
    const later = { shows: null };
    const known = { shows: 1, pages: 3, made: 'D:2020' };
    eq(said, { opens: later, reads: later, page: later, draws: known, broken: known, shut: { shows: 1 }, unread: later }, 'what is said of a PDF');
  } finally {
    rm(dir);
  }
}

// ---------- the desktop app ----------
// A PDF of one page that would take a lifetime to draw: a few megabytes that unpack to hundreds.
function bomb() {
  const page = require('zlib').deflateSync(Buffer.alloc(300e6, '0 0 m 600 800 l S 600 0 m 0 800 l S\n'), { level: 1 });
  const out = [Buffer.from('%PDF-1.7\n')];
  const at = [];
  const put = (b) => out.push(Buffer.from(b));
  const obj = (n, body, stream) => {
    at[n] = out.reduce((a, b) => a + b.length, 0);
    put(`${n} 0 obj\n${body}\n`);
    if (stream) put('stream\n'), put(stream), put('\nendstream\n');
    put('endobj\n');
  };
  obj(1, '<< /Type /Catalog /Pages 2 0 R /OpenAction << /S /JavaScript /JS (app.alert\\("x"\\)) >> >>');
  obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Contents 4 0 R >>');
  obj(4, `<< /Length ${page.length} /Filter /FlateDecode >>`, page);
  const x = out.reduce((a, b) => a + b.length, 0);
  put(`xref\n0 5\n0000000000 65535 f \n${[1, 2, 3, 4].map((n) => `${String(at[n]).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`);
  return Buffer.concat(out);
}
async function desktopApp({ appPath, shots } = {}) {
  const { desktop, hands } = require('./import-drawer.cjs');
  const t = mixed('diapp');
  t.put('Home/with a picture.docx', M.docx({ paras: ['x'], pages: 3, thumb: fs.readFileSync(path.join(__dirname, 'fixtures', 'photo.jpg')) }));
  t.put('Home/0 never ends.pdf', bomb());
  t.put('Home/needs a password.pdf', M.pdf({ password: 'x', pages: [{ lines: [{ t: 'private' }] }] }));
  t.put('Home/cut short.pdf', long('x').subarray(0, 300));
  fs.writeFileSync(path.join(t.dir, 'allmylife.json'), JSON.stringify({ version: 2, updatedAt: 'seed', settings: { seenVersion: require('../package.json').version, tourDone: true }, layers: [{ id: 'l1', name: 'Home', color: '#e8892d', kind: 'period' }], events: [] }));
  let b = null;
  try {
    b = await desktop(appPath || path.join(__dirname, '..'), { ALLMYLIFE_DATA_DIR: t.dir, ALLMYLIFE_TEST_IMPORT: t.root, ALLMYLIFE_TEST_IMPORT_TO: t.pv, ALLMYLIFE_TEST_HOOKS: '1' });
    const h = hands(b);
    await b.ev(`LLLibImport.open({ side: 'doc' }).then(() => 1)`);
    await h.step('start');
    await h.act('folder');
    await h.step('choose', 30000);
    await h.act('target');
    await h.until(`document.querySelector('.pim-path').title === ${JSON.stringify(t.pv)}`, 'the folder chosen is not shown');
    if (shots) await b.shot(path.join(shots, 'app-docs-choose.png'));
    const { calc } = await h.st();
    // Its video goes to Photos, and nothing goes on the timeline: no preview of that.
    eq([calc.videos, calc.days, calc.first, await b.ev(`document.querySelectorAll('#lanes [class^=pim-c]').length`)], [1, 0, null, 0], 'the video in a folder of documents');
    expect(/The video goes to Photos, not to Documents/.test(await h.text()), `it says ${await h.text()}`);
    await h.act('import');
    await h.phase('done');
    const l = () => library(t.dir);
    const of = (n) => l().live.find((i) => path.basename(i.src_path) === n);
    const { job } = await h.st();
    eq([job.added, job.documents, job.failed], [calc.n, calc.docs, 0], 'what came in');
    // The first pages are made behind the scenes, and one that never ends holds up nobody for long.
    const bad = (i) => /never ends|cut short/.test(i.src_path);
    await waitFor(() => l().live.filter((i) => i.kind === 'document' && !bad(i)).every((i) => i.shows === 1), 'the documents to be read', 120000);
    whole(t.dir, t.pv, 'imported in the app');
    expect((await b.ev('1 + 1')) === 2, 'the app stands still');
    const lease = of('Rental contract, Rua das Flores.pdf');
    expect(lease.pages > 0 && lease.taken && lease.taken_from === 'document' && lease.taken_sure === 0 && lease.thumb, `the lease: ${JSON.stringify(lease)}`);
    for (const i of l().live.filter((x) => x.format === 'pdf' && !bad(x) && !/password/.test(x.src_path))) expect(i.thumb && i.pages > 0, `no first page of ${i.src_path}`);
    const shut = of('needs a password.pdf');
    eq([shut.shows, shut.pages, shut.thumb], [1, null, null], 'one with a password');
    expect(of('with a picture.docx').thumb && !of('macro.docm').thumb, 'the pictures Office files hold');
    expect(!l().live.some((i) => i.kind === 'document' && i.shows === 0) && !of('0 never ends.pdf').thumb, 'a document that “can’t be shown”');
    const size = await b.ev(`new Promise((ok) => { const i = new Image(); i.onload = () => ok([i.naturalWidth, i.naturalHeight]); i.onerror = () => ok(null); i.src = LLLibImport.url(${JSON.stringify(lease.thumb)}) + '?v=1'; })`);
    expect(size && Math.max(...size) <= 640 && size[1] > size[0], `its first page is ${size}`);
    if (shots) for (const i of l().live.filter((x) => x.kind === 'document' && x.thumb)) fs.copyFileSync(path.join(t.pv, i.thumb.slice(3)), path.join(shots, `page-${path.basename(i.src_path)}.jpg`));
    // Opened in its own program: which file that is, the app says; the page can't name one.
    const opened = await b.ev(`allmylifeDesktop.openDocument(${JSON.stringify(lease.id)})`);
    eq([opened.ok, F.samePath(opened.file, path.join(t.pv, lease.file.slice(3)))], [true, true], 'the document opened');
    const film = l().live.find((i) => i.kind === 'video');
    for (const id of [film ? film.id : 'none', 'nothing', '..\\\\x', 5]) expect((await b.ev(`allmylifeDesktop.openDocument(${JSON.stringify(id)})`)).error, `opening ${id}`);
    expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ').slice(0, 500)}`);
    await b.quit();
    b = null;
  } finally {
    if (b) b.kill();
    await new Promise((ok) => setTimeout(ok, 500));
    t.end();
  }
}

module.exports = { list, same, olds, crashes, stops, looks, lateLook, routes, faults, slow, desktopApp, mixed };
