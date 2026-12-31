/*
 * Optimized photos in the library (lib/optimizer.cjs is checked by itself in tests/optimizer.cjs): while importing,
 * when one is added to a memory, and those that are there already, from Settings. Temp folders and made-up photos
 * (tools/make-real-photos.cjs); the import's process is an ordinary Node one.
 *   npm test -- --only optimport   optimized while importing: what is stored, the same folder again, cancel, remove, a memory's
 *   npm test -- --only optdrawer   the import window: the choice, what it says of the room, what it says at the end [--shots <dir>]
 *   npm test -- --only optcrash    a kill at each step and a full drive, then continue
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
const M = require('../public/mediameta.js');
const { expect, waitFor, tmpDir, rm } = D;

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const eq = (a, b, what) => expect(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)} instead of ${JSON.stringify(b)}`);
const day = (d, more = []) => A.tiff({ ifd0: [[0x010f, 2, 'Made-up'], ...more], exif: [[0x9003, 2, `${d} 10:00:00`]] });
const EXT = '.avif';

// A folder of made-up photos: some to optimize, and one of each kind that stays an exact copy.
function photos(dir) {
  const files = {
    'river.jpg': real({ exif: day('2019:05:12', [[0x0112, 3, 6]]), seed: 1 }),
    'NO TAGS.JPG': real({ seed: 2 }),
    'Sub/lake.jpeg': real({ exif: day('2020:01:02'), seed: 3, w: 900, h: 700 }),
    'zoo/again.jpg': null, // the same as river.jpg
    'Sub/hill.jpg': real({ exif: day('2020:01:03'), seed: 4, p3: true }),
    'broken.jpg': (() => { const b = real({ exif: day('2020:01:04'), seed: 5 }); return b.subarray(0, b.length >> 1); })(),
    'small.jpg': real({ seed: 6, w: 48, h: 32, quality: 10 }),
    'shot.png': A.png({ exif: day('2020:01:05') }),
    'anim.gif': Buffer.concat([Buffer.from('GIF89a', 'latin1'), Buffer.from([120, 0, 90, 0]), Buffer.alloc(10), Buffer.from('NETSCAPE2.0', 'latin1'), Buffer.alloc(32, 1)]),
    'clip.mp4': A.movie({ created: A.QT('2020-08-01T10:00:00Z') }),
  };
  files['zoo/again.jpg'] = files['river.jpg'];
  for (const [f, b] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), b);
    fs.utimesSync(path.join(dir, f), 1.6e9, 1.6e9);
  }
  return files;
}
const SMALLER = ['river.jpg', 'NO TAGS.JPG', 'Sub/lake.jpeg', 'Sub/hill.jpg'];
const EXACT = ['broken.jpg', 'small.jpg', 'shot.png', 'anim.gif', 'clip.mp4'];
const renamed = (f) => f.replace(/\.[^.]+$/, EXT);
const NAMES = [...SMALLER.map(renamed), ...EXACT].map((f) => `Trip/${f}`).sort();

function setting(name) {
  const dir = D.seedDir(name);
  const box = tmpDir(`${name}-files`);
  const trip = path.join(box, 'Trip');
  const files = photos(trip);
  return { dir, box, trip, files, pv: path.join(box, 'Pictures', 'AllMyLife'), end: () => (rm(dir), rm(box)) };
}
// What an optimized import of the folder must leave behind.
async function right(t, what) {
  const l = I.whole(t.dir, t.pv, what);
  eq(Object.keys(l.byFile).sort(), NAMES, `${what}: the stored files`);
  for (const f of SMALLER) {
    const i = l.byFile[`Trip/${renamed(f)}`];
    const b = fs.readFileSync(path.join(t.pv, ...i.file.slice(3).split('/')));
    const [x, y] = [await M.read(t.files[f]), await M.read(b)];
    eq([y.format, y.width, y.height, y.orientation || 1, y.exif && y.exif.exif], ['avif', x.width, x.height, x.orientation || 1, x.exif && x.exif.exif], `${what}: ${f} as it is stored`);
    eq([i.src_fp, i.src_size, i.opt, i.bytes < i.src_size * 0.9], [sha(t.files[f]), t.files[f].length, 'yes', true], `${what}: what the library knows of ${f}'s original`);
    expect(Math.abs(fs.statSync(path.join(t.pv, i.file.slice(3))).mtimeMs - 1.6e12) < 2000, `${what}: ${f} lost its date`);
  }
  for (const f of EXACT) expect(fs.readFileSync(path.join(t.pv, 'Trip', f)).equals(t.files[f]), `${what}: ${f} is not an exact copy`);
  eq(['broken.jpg', 'small.jpg', 'shot.png', 'clip.mp4'].map((f) => l.byFile[`Trip/${f}`].opt), ['no:damaged', 'no:small already', null, null], `${what}: why the others stay as they are`);
  return l;
}

async function importing() {
  const t = setting('optimport');
  const { dir, trip, pv, files } = t;
  const before = I.tree(trip);
  const s = await D.startServer(dir);
  try {
    const c = I.client(s.port);
    await c.folder(pv);
    const plan = await c.plan(trip);
    const jpegs = [...SMALLER, 'broken.jpg', 'small.jpg'];
    eq([plan.opt.can, plan.opt.photos, plan.opt.bytes], [true, jpegs.length, jpegs.reduce((n, f) => n + files[f].length, 0)], 'the photos that can be optimized');
    expect(plan.opt.need < plan.need && plan.opt.about < plan.opt.bytes, `optimizing saves no room: ${JSON.stringify([plan.need, plan.opt])}`);
    const r = await c.run({ timeline: true, optimize: true });
    eq([r.added, r.videos, r.twice, r.failed, r.optimized.photos, r.optimized.kept], [9, 1, 1, 0, 4, 2], 'added, videos, twice in the folder, failed, optimized, kept as they were');
    let l = await right(t, 'optimized');
    eq([r.optimized.was, r.optimized.now], [SMALLER.reduce((n, f) => n + files[f].length, 0), SMALLER.reduce((n, f) => n + l.byFile[`Trip/${renamed(f)}`].bytes, 0)], 'the sizes before and after');
    eq(I.tree(trip), before, 'the originals changed');
    const river = l.byFile['Trip/river.avif'];
    eq([river.w, river.h, river.taken, river.on_timeline, Object.keys(river.albums).length], [800, 1200, '2019-05-12T10:00:00', 1, 2], 'the photo that is in two folders');
    const got = await D.request(s.port, 'GET', '/pv/Trip/river.avif');
    eq([got.status, got.headers['content-type'], got.buf.length], [200, 'image/avif', river.bytes], 'the photo as the page gets it');
    // Save copies in a browser: a JPEG, the right way up, with that name.
    const copy = await D.request(s.port, 'GET', `/pv/Trip/river.avif?copy=${encodeURIComponent('2019 By the (río)')}`);
    const its = await M.read(copy.buf);
    eq([copy.status, copy.headers['content-type'], copy.headers['content-disposition'], its.format, its.width, its.height, its.orientation || 1], [200, 'image/jpeg', "attachment; filename*=UTF-8''2019%20By%20the%20%28r%C3%ADo%29.jpg", 'jpeg', 800, 1200, 1], 'a copy of the photo in a browser');
    eq((await D.request(s.port, 'GET', '/pv/Trip/broken.jpg?copy=x')).buf.equals(files['broken.jpg']), true, 'a copy of a photo that was kept as it is');
    // How it was made is written beside what the original said.
    const [imp, at] = river.meta_ref.split(':');
    const text = fs.readFileSync(path.join(pv, F.HOME, 'meta', `${imp}.jsonl`));
    const line = JSON.parse(text.subarray(Number(at), text.indexOf(10, Number(at))));
    eq([line.size, line.sha256, line.stored], [files['river.jpg'].length, river.src_fp, { as: 'avif', quality: 60, speed: 6, size: river.bytes, sha256: river.stored_fp }], 'the details file');

    // The same folder again, optimized or not, a renamed original and a copy elsewhere: nothing new.
    const stored = I.tree(pv, (x) => x === `${F.HOME}/meta`);
    eq((await c.plan(trip)).already.files, 10, 'what the second look finds here already');
    let again = await c.run({ optimize: true });
    eq([again.added, again.already], [0, 10], 'the second import');
    fs.renameSync(path.join(trip, 'Sub/lake.jpeg'), path.join(trip, 'Sub/lake two.jpeg'));
    fs.cpSync(trip, path.join(t.box, 'Copy'), { recursive: true });
    await c.plan(trip, path.join(t.box, 'Copy'));
    again = await c.run({});
    eq([again.added, again.already], [0, 20], 'the renamed photo and the folder copied elsewhere');
    eq(I.tree(pv, (x) => x === `${F.HOME}/meta`), stored, 'the folder after importing again');
    // A stored file that was cut short since isn't taken for the photo: a good one is made beside it.
    const lake = path.join(pv, 'Trip/Sub/lake.avif');
    const good = fs.readFileSync(lake);
    fs.writeFileSync(lake, good.subarray(0, 999));
    await c.plan(trip);
    eq((await c.run({ optimize: true })).added, 1, 'a photo whose stored file was damaged');
    expect(fs.readFileSync(path.join(pv, 'Trip/Sub/lake two.avif')).equals(good), 'the new copy is not the good one');
    fs.rmSync(path.join(pv, 'Trip/Sub/lake two.avif'));
    fs.writeFileSync(lake, good);
    await D.testOp(s.port, 'write', { by: 'bg', items: Object.values(I.library(dir).items).filter((i) => /lake two/.test(i.file)).map((i) => ({ id: i.id, state: 'gone' })) });

    // Its own stored files, brought into another library (another computer): the dates and the way up are still there.
    const rec = await M.read(fs.readFileSync(path.join(pv, 'Trip/river.avif')));
    eq([M.importAs(rec).status, M.taken(rec).taken, rec.orientation], ['import', '2019-05-12T10:00:00', 6], 'a stored file read by itself');

    // A photo added to a memory goes the same way; the one of the import isn't kept twice.
    const add = async (name, b) => JSON.parse((await D.request(s.port, 'PUT', `/api/library/added?name=${encodeURIComponent(name)}&modified=1600000000000`, { body: b, headers: { 'Content-Length': b.length } })).body);
    eq(await add('river copy.jpg', files['river.jpg']).then((x) => [x.known, x.item.id]), [true, river.id], 'an imported photo added to a memory');
    const mine = real({ exif: day('2021:07:08'), seed: 9 });
    const x = await add('mine.jpg', mine);
    eq([x.known, x.item.file, x.item.taken, 'opt' in x.item, x.item.bytes < mine.length * 0.9], [false, 'pv/Added to memories/2021/07/mine.avif', '2021-07-08T10:00:00', false, true], 'a photo added to a memory');
    eq((await M.read(fs.readFileSync(path.join(pv, x.item.file.slice(3))))).format, 'avif', 'its file');
    eq((await add('mine again.jpg', mine)).item.id, x.item.id, 'the same photo added twice');
    eq((await add('cut.jpg', files['broken.jpg'].subarray(0, 9000))).item.file, 'pv/Added to memories/2020/01/cut.jpg', 'a damaged photo added to a memory');

    // Remove this import, the same folder again, and Recently deleted emptied: the same items, and then no file is left.
    const solo = path.join(t.box, 'Solo');
    fs.mkdirSync(solo);
    for (const n of [21, 22]) fs.writeFileSync(path.join(solo, `s${n}.jpg`), real({ seed: n }));
    await c.plan(solo);
    const one = await c.run({ optimize: true });
    const ids = () => I.library(dir).live.filter((i) => i.file.startsWith('pv/Solo/')).map((i) => i.id).sort();
    const had = ids();
    eq([one.optimized.photos, (await c.ok('POST', '/import/remove', { id: one.id })).removed, ids()], [2, 2, []], 'removing the import');
    await c.plan(solo);
    eq([(await c.run({ optimize: true })).added, ids()], [2, had], 'the same folder after removing');
    eq(fs.readdirSync(path.join(pv, 'Solo')).sort(), ['s21.avif', 's22.avif'], 'its files');
    await D.testOp(s.port, 'write', { by: 'bg', items: had.map((x2) => ({ id: x2, deleted_at: '2030-01-01T00:00:00.000Z' })) });
    eq((await D.testOp(s.port, 'empty', { ids: had })).removed.sort(), had, 'emptying them');
    eq(fs.existsSync(path.join(pv, 'Solo')) ? fs.readdirSync(path.join(pv, 'Solo')) : [], [], 'the files after emptying');

    // Removed, and brought in again as exact copies: the smaller ones aren't passed off as those.
    const exact = path.join(t.box, 'Exact');
    fs.mkdirSync(exact);
    fs.writeFileSync(path.join(exact, 'x.jpg'), real({ seed: 31 }));
    const mineNow = () => I.library(dir).live.filter((i) => i.file.startsWith('pv/Exact/')).map((i) => [i.file, i.stored_fp === sha(fs.readFileSync(path.join(exact, 'x.jpg')))]);
    await c.plan(exact);
    await c.ok('POST', '/import/remove', { id: (await c.run({ optimize: true })).id });
    await c.plan(exact);
    const last = await c.run({});
    eq([last.added, mineNow()], [1, [['pv/Exact/x.jpg', true]]], 'exact copies after an optimized import was removed');
    await c.ok('POST', '/import/remove', { id: last.id });
    await c.plan(exact);
    eq([(await c.run({ optimize: true })).added, mineNow().length], [1, 1], 'and once more, optimized');
    expect(!s.err(), `the server reported: ${s.err().slice(0, 400)}`);
  } finally {
    await s.stop();
    t.end();
  }
}

// ---------- a kill at each step, a full drive, a stop in the middle ----------
async function crashes() {
  const steps = ['planned', 'running', 'optimize', 'optimize:4', 'tmp', 'tmp:3', 'copied', 'copied:5', 'linked:2', 'placed', 'placed:3', 'placed:6', 'meta', 'stored', 'stored:2', 'reserved:3'];
  await Promise.all([0, 1, 2, 3].map(async (lane) => {
    for (const step of steps.filter((_, i) => i % 4 === lane)) {
      const t = setting(`optcrash-${step.replace(':', '')}`);
      let s = await D.startServer(t.dir, { env: { ALLMYLIFE_TEST_CRASH: `import-${step}`, ALLMYLIFE_TEST_GROUP: '3', ...(step.startsWith('reserved') ? { ALLMYLIFE_TEST_NO_LINKS: '1' } : {}) } });
      try {
        let c = I.client(s.port);
        await c.plan(t.trip);
        await c.folder(t.pv);
        await c.api('POST', '/import/start', { options: { optimize: true } }).catch(() => {});
        await Promise.race([s.dead, new Promise((_, no) => setTimeout(() => no(new Error('the kill never came')), 40000))]);
        s = await D.startServer(t.dir);
        c = I.client(s.port);
        const st = await c.status();
        if (step === 'planned') {
          await c.plan(t.trip);
          await c.run({ optimize: true });
        } else {
          await c.ok('POST', '/import/continue', { id: st.job.id });
          const end = (await c.phase('done')).job;
          eq([end.added, end.twice, end.failed, end.optimized.photos], [9, 1, 0, 4], 'added, twice, failed, optimized after continuing');
        }
        const l = await right(t, 'after continuing');
        eq(l.journal.length, 0, 'the journal rows left');
      } catch (err) {
        throw new Error(`killed at ${step}: ${err.message}\n${s.err().slice(0, 600)}`);
      } finally {
        await s.stop();
        t.end();
      }
    }
  }));
  // Killed with files in place that nothing records, then cancelled: they are settled, none is left without a record.
  for (const remove of [false, true]) {
    const t = setting('optcancel');
    let s = await D.startServer(t.dir, { env: { ALLMYLIFE_TEST_CRASH: 'import-placed:4' } });
    try {
      let c = I.client(s.port);
      await c.plan(t.trip);
      await c.folder(t.pv);
      await c.api('POST', '/import/start', { options: { optimize: true } }).catch(() => {});
      await s.dead;
      s = await D.startServer(t.dir);
      c = I.client(s.port);
      await c.ok('POST', '/import/cancel', { remove });
      const l = I.whole(t.dir, t.pv, 'cancelled after a kill');
      expect(l.items.length >= 3 && l.items.length < 9 && l.journal.length === 0 && (remove ? !l.live.length : l.live.length === l.items.length), `cancelling left ${l.items.length} pictures, ${l.live.length} of them live`);
    } finally {
      await s.stop();
      t.end();
    }
  }
  // A drive that fills up, at a photo's copy and at the details; then a pause while photos are being optimized.
  const t = setting('optfull');
  const full = path.join(t.box, 'full');
  const s = await D.startServer(t.dir, { env: { ALLMYLIFE_TEST_FULL: full, ALLMYLIFE_TEST_GROUP: '3' } });
  try {
    const c = I.client(s.port);
    await c.folder(t.pv);
    for (let i = 0; i < 40; i++) fs.writeFileSync(path.join(t.trip, `more${String(i).padStart(2, '0')}.jpg`), real({ seed: 100 + (i % 4), w: 1600, h: 1200, exif: day(`2018:01:${String(1 + (i % 28)).padStart(2, '0')}`, [[0x0110, 2, `n${i}`]]) }));
    await c.plan(t.trip);
    fs.writeFileSync(full, 'tmp:3');
    const r = await c.run({ optimize: true }, 'paused');
    eq(r.why, 'disk-full', 'an import on a full drive');
    I.whole(t.dir, t.pv, 'on a full drive');
    fs.writeFileSync(full, 'meta:1');
    await c.ok('POST', '/import/continue', { id: r.id });
    eq((await c.phase('paused')).job.why, 'disk-full', 'continuing while the drive is still full');
    fs.rmSync(full);
    await c.ok('POST', '/import/continue', { id: r.id });
    await waitFor(() => I.library(t.dir).live.length >= 8, 'some photos');
    const from = Date.now();
    const p = (await c.ok('POST', '/import/pause', {})).job;
    expect(p.phase === 'paused' && Date.now() - from < 4000, `pausing took ${Date.now() - from} ms and left it ${JSON.stringify(p)}`);
    expect(p.done < p.total, 'the pause came too late to say anything');
    I.whole(t.dir, t.pv, 'paused');
    await c.ok('POST', '/import/continue', { id: r.id });
    const end = (await c.phase('done')).job;
    eq([end.added, end.twice, end.failed, end.optimized.photos], [49, 1, 0, 44], 'the import after all that');
    I.whole(t.dir, t.pv, 'after all that');
    expect(!s.err(), `the server reported: ${s.err().slice(0, 400)}`);
  } finally {
    await s.stop();
    t.end();
  }
}

// ---------- the import window ----------
async function drawer({ shots } = {}) {
  const UI = require('./import-drawer.cjs');
  const t = setting('optdrawer');
  const { dir, trip, pv } = t;
  fs.mkdirSync(path.dirname(pv), { recursive: true });
  for (let i = 0; i < 9; i++) fs.writeFileSync(path.join(trip, `walk ${i}.jpg`), real({ seed: 30 + i, w: 3000, h: 2000, exif: day(`2019:0${1 + i}:12`) }));
  const env = { ALLMYLIFE_TEST_PICTURES: path.dirname(pv) };
  const wait = require('./browser.cjs').sleep;
  let p = await UI.page(dir, { env });
  let { b, h, next } = p;
  const shot = async (name) => shots && (await wait(500), b.shot(path.join(shots, `${name}.png`)));
  const choose = async () => {
    await next('folder', [trip]);
    await h.open();
    await h.act('folder');
    await h.step('choose');
  };
  const chosen = () => b.ev(`document.querySelector('.pim-store [aria-checked="true"]').innerText`);
  const said = () => h.text('#pimStoreS');
  const room = () => h.text('#importDrawer .fbi-space');
  const see = () => b.ev(`document.querySelector('.pim-store, .pim-stored').scrollIntoView({ block: 'center' }), 1`);
  try {
    await choose();
    eq(await chosen(), 'Smaller copies', 'what is chosen at first');
    expect(/^Optimized for AllMyLife: they look almost the same and take about \d+ MB instead of \d+ MB\. Importing takes longer\. Videos are copied as they are\./.test(await said()) && /^About \d+ MB needed/.test(await room()), `it says ${await said()} / ${await room()}`);
    await shot('opt-choose');
    // Where the files go is in view without scrolling, with every part of the step there.
    const seen = await b.ev(`(() => { const box = document.querySelector('#importDrawer .fbi-body').getBoundingClientRect(); return ['.pim-path', '.pim-where .btn', '.fbi-space', '.pim-store'].map((s) => { const r = document.querySelector('#importDrawer ' + s).getBoundingClientRect(); return r.height > 0 && r.top >= box.top && r.bottom <= box.bottom; }); })()`);
    eq(seen, [true, true, true, true], 'the folder, Change, the room and Photo files in view');
    await see();
    await shot('opt-choose-store');
    // With the keyboard.
    await b.ev(`document.querySelector('[data-k="store-true"]').focus(), 1`);
    await b.key('ArrowRight');
    eq([await chosen(), await b.ev('document.activeElement.dataset.k')], ['Exact copies', 'store-false'], 'the arrow key on the choice');
    expect(/^Your photos and videos are copied as they are, at their full size\.$/.test(await said()) && /^\d+ MB to copy/.test(await room()), `it says ${await said()} / ${await room()}`);
    await shot('opt-choose-exact');
    await b.key('ArrowLeft');
    eq(await chosen(), 'Smaller copies', 'back with the arrow key');
    await b.cdp('Emulation.setDeviceMetricsOverride', { width: 900, height: 620, deviceScaleFactor: 1, mobile: false });
    await see();
    await shot('opt-choose-small');
    await b.cdp('Emulation.setDeviceMetricsOverride', { width: 480, height: 800, deviceScaleFactor: 1, mobile: false });
    await see();
    await shot('opt-choose-narrow');
    await b.cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await h.act('import');
    await h.phase('done');
    await h.until(`/13 photos optimized: \\d+ MB instead of \\d+ MB/.test(document.querySelector('#importStrip').innerText)`, 'the line doesn’t say what was saved');
    await shot('opt-done');
    await h.onLine('seedone');
    await h.step('details');
    expect(/13 photos optimized: \d+ MB instead of \d+ MB/.test(await h.text()) && /3 photos were copied as they were: not JPEGs, or optimizing would save little or lose something 1 photo is damaged and can’t be shown/.test(await h.text()), `the details say ${await h.text()}`);
    await shot('opt-details');
    // The pictures show (the big one is the optimized file itself).
    const f = I.library(dir).byFile['Trip/river.avif'];
    const px = await b.ev(`new Promise((ok) => { const i = new Image(); i.onload = () => ok([i.naturalWidth, i.naturalHeight]); i.onerror = () => ok('no picture'); i.src = LLLibImport.url(${JSON.stringify(f.file)}); })`);
    eq(px, [800, 1200], 'an optimized photo in the page');
    expect(!b.errors.length && !p.s.err(), `errors: ${b.errors.join(' | ').slice(0, 300)} ${p.s.err().slice(0, 300)}`);
  } finally {
    await p.close();
    t.end();
  }
  // A computer where the optimizer can't start.
  const t2 = setting('optnone');
  fs.mkdirSync(path.dirname(t2.pv), { recursive: true });
  p = await UI.page(t2.dir, { env: { ALLMYLIFE_TEST_PICTURES: path.dirname(t2.pv), ALLMYLIFE_TEST_NO_OPTIMIZER: '1' }, dark: true });
  ({ b, h, next } = p);
  try {
    await next('folder', [t2.trip]);
    await h.open();
    await h.act('folder');
    await h.step('choose');
    expect(/couldn’t start on this computer/.test(await said()) && !(await b.ev(`!!document.querySelector('.pim-store')`)), `without the optimizer it says ${await said()}`);
    await see();
    await shot('opt-none-dark');
    await h.act('import');
    await h.phase('done');
    expect(!Object.keys(I.library(t2.dir).byFile).some((x) => x.endsWith(EXT)), 'something was optimized without an optimizer');
    I.whole(t2.dir, t2.pv, 'without the optimizer');
  } finally {
    await p.close();
    t2.end();
  }
}

module.exports = { drawer, importing, crashes, setting, photos, right };
