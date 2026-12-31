/*
 * Memories and the photo library together (3.0.0): what a memory's pictures do to the library, and back.
 *   npm test -- --only memadd        a photo or video added to a memory: the exact file in Photos and Videos, by date
 *                                    taken; one the library has already; before the folder is chosen; its drive away;
 *                                    a stop half-way
 *   memimport     a photo added to a memory while an import is copying: both files arrive, nothing is emptied meanwhile
 *   memdelete     a memory deleted with its photos and videos: only those nothing else has, one Undo step
 *   memstartover  Start over with and without the photo library
 *   memalbums     Facebook's albums as albums of the library: what is here already, and what comes in
 *   memunused     Check library's files used nowhere, deleted: which count, which stay and why, a stop half-way
 *   memrestore    nothing is emptied or deleted while a backup is being put back
 *   memshows      a picture this computer can't show: its mark in the grid, the viewer's message
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const D = require('./library-db.cjs');
const I = require('./library-import.cjs');
const { hands, jpgWithTime } = require('./photos.cjs');
const F = require('../lib/pvfolder.cjs');
const { expect, waitFor, tmpDir, rm } = D;

const HOOKS = { ALLMYLIFE_TEST_HOOKS: '1' };
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const eq = (a, b, what) => expect(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)} instead of ${JSON.stringify(b)}`);
// Every file of the Photos and Videos folder but AllMyLife's own.
function pvFiles(pv, all = false) {
  const out = [];
  const walk = (at) => {
    for (const e of fs.existsSync(path.join(pv, at)) ? fs.readdirSync(path.join(pv, at), { withFileTypes: true }) : []) {
      const rel = at ? `${at}/${e.name}` : e.name;
      if (!all && rel === F.HOME) continue;
      if (e.isDirectory()) walk(rel);
      else out.push(rel);
    }
  };
  walk('');
  return out.sort();
}
const photoFiles = (dir) => (fs.existsSync(path.join(dir, 'photos')) ? fs.readdirSync(path.join(dir, 'photos')).sort() : []);
// Puts files on the page as if picked: names → bytes on the disk of this check, read through the page's own input.
const pick = async (b, sel, files) => {
  const list = files.map(([name, buf, type, at]) => ({ name, type, at: at || 0, data: buf.toString('base64') }));
  await b.ev(`(() => {
    const dt = new DataTransfer();
    for (const f of ${JSON.stringify(list)}) dt.items.add(new File([Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0))], f.name, { type: f.type, ...(f.at ? { lastModified: f.at } : {}) }));
    const i = document.querySelector(${JSON.stringify(sel)});
    if (!i) throw new Error('no place to add files: ${sel}');
    i.files = dt.files;
    i.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
};
const evOf = async (b, id) => (await b.ev('__allmylifeUndo.data()')).events.find((e) => e.id === id);
const items = (dir) => Object.values(D.readDb(dir).items);

// ---------- adding pictures to a memory ----------
async function adding({ withDemo }) {
  const box = tmpDir('memadd-files');
  const pv = path.join(box, 'Pictures', 'AllMyLife');
  const one = jpgWithTime('2020:07:04 18:30:00');
  const bare = fs.readFileSync(path.join(__dirname, 'fixtures', 'facebook-html', 'your_activity_across_facebook', 'posts', 'media', 'Lagosweekend_k3J9aQ', '53400011_10150000000000101.jpg'));
  const clip = fs.readFileSync(path.join(__dirname, 'fixtures', 'plays.mp4'));
  try {
    await withDemo('memadd', async (b, dir) => {
      const h = hands(b);
      const c = I.client(b.port);
      await h.ready();
      const saved = async () => {
        await b.waitFor('__allmylifeUndo.pics.state().staging === 0', 8000);
        await b.ev('__allmylifeUndo.save()');
      };
      const count = async (n, what) => b.waitFor(`(() => { const e = __allmylifeUndo.data().events.find((x) => x.id === 'e43'); return [...(e.photos || []), ...(e.videos || [])].length === ${n} && !document.querySelector('.photo-grid .loading'); })()`, 12000).catch(async () => { throw new Error(`${what}: Porto holds ${JSON.stringify((await evOf(b, 'e43')).photos)}; ${await h.toast()} ${JSON.stringify(await b.ev('({ p: __allmylifeUndo.pics.state(), g: (document.querySelector(".photo-grid") || {}).innerHTML })'))} ${b.errors.join(' ')}`); });
      const form = async () => {
        await b.ev(`(__allmylifeUndo.edit('e43'), 1)`);
        await b.waitFor(`!!document.querySelector('.photo-grid')`, 4000);
      };

      // Before the folder is chosen: photos/, as always.
      await form();
      await pick(b, '#popover [data-file]', [['first.jpg', one, 'image/jpeg']]);
      await count(1, 'a photo before the folder is chosen');
      await saved();
      const old = (await evOf(b, 'e43')).photos[0];
      expect(/^[a-z0-9]+\.jpg$/.test(old.file) && photoFiles(dir).includes(old.file), `before the folder is chosen it went to ${old.file}`);
      await h.shut();

      // Once it is chosen: optimized photos and exact copies of videos under their own names, by the date they were taken.
      await c.folder(pv);
      const two = Buffer.concat([jpgWithTime('2019:05:21 09:00:00'), crypto.randomBytes(64)]);
      const plain = Buffer.concat([bare, crypto.randomBytes(64)]);
      const steps = await h.steps();
      await form();
      const at = Date.UTC(2015, 3, 9, 10);
      await pick(b, '#popover [data-file]', [['IMG 1 (é).jpg', two, 'image/jpeg', at], ['scan.jpg', plain, 'image/jpeg'], ['clip.mp4', clip, 'video/mp4']]);
      await count(4, 'three more once the folder is chosen');
      await saved();
      const files = pvFiles(pv);
      expect(files.includes('Added to memories/2019/05/IMG 1 (é).avif') && files.includes('Added to memories/No date/scan.avif') && files.some((f) => /^Added to memories\/(\d{4}\/\d\d|No date)\/clip\.mp4$/.test(f)) && files.length === 3, `they were stored as ${files.join(', ')}`);
      const file = path.join(pv, 'Added to memories', '2019', '05', 'IMG 1 (é).avif');
      const stored = fs.readFileSync(file);
      expect(stored.length < two.length && Math.abs(fs.statSync(file).mtimeMs - at) < 2000, 'the photo is not smaller, or lost its own date');
      expect(photoFiles(dir).every((n) => n.startsWith(old.id)), 'something went to photos/ as well');
      let it = items(dir).find((x) => x.file === 'pv/Added to memories/2019/05/IMG 1 (é).avif');
      expect(it && it.src_fp === sha(two) && it.opt === 'yes' && !it.absent && it.origin === 'memory' && it.taken.startsWith('2019-05-21T09:00') && it.taken_from === 'exif' && it.stored_fp === sha(stored) && it.quick_key && it.bytes === stored.length && it.shows === 1 && /^pv\/\.allmylife\/thumbs\//.test(it.thumb) && /^added:\d+$/.test(it.meta_ref), `the library says ${JSON.stringify(it)}`);
      const [, from] = it.meta_ref.split(':');
      const lines = fs.readFileSync(path.join(pv, F.HOME, 'meta', 'added.jsonl'));
      const line = JSON.parse(lines.subarray(Number(from), lines.indexOf(10, Number(from))).toString('utf8'));
      eq([line.item, line.from, line.sha256], [it.id, 'IMG 1 (é).jpg', sha(two)], 'its details in the folder');
      const vid = items(dir).find((x) => x.kind === 'video' && x.file.endsWith('/clip.mp4'));
      expect(vid && vid.secs > 1 && vid.poster && vid.bytes === clip.length && !vid.absent, `the video: ${JSON.stringify(vid)}`);
      const shows = await b.ev(`Promise.all([...document.querySelectorAll('.photo-grid img')].map((i) => i.decode().then(() => i.naturalWidth, () => 0)))`);
      expect(shows.length === 4 && shows.every((w) => w > 0), `the form shows ${JSON.stringify(shows)}`);
      expect((await h.steps()) - steps === 1, `adding three pictures took ${(await h.steps()) - steps} Undo steps`);
      const page = await b.ev(`__allmylifeUndo.lib.item('${it.id}')`);
      expect(page && page.taken === it.taken && page.shows === 1 && page.bytes === stored.length, `the page says ${JSON.stringify(page)}`);
      await h.shut();

      // Undo takes them out of the memory and the library; Redo brings them back; the files stay.
      await b.ev('__allmylifeUndo.undo()');
      await count(1, 'after Undo');
      await saved();
      expect(items(dir).find((x) => x.id === it.id).absent === 1 && fs.existsSync(file), 'Undo left the picture in the library, or took its file');
      await b.ev('__allmylifeUndo.redo()');
      await count(4, 'after Redo');
      await saved();
      expect(items(dir).find((x) => x.id === it.id).absent === 0, 'Redo did not bring the picture back');
      // Undone, and added again: the same file, not a second copy.
      await b.ev('__allmylifeUndo.undo()');
      await count(1, 'after Undo again');
      await form();
      await pick(b, '#popover [data-file]', [['IMG 1 (é).jpg', two, 'image/jpeg', at]]);
      await count(2, 'added again after an Undo');
      await saved();
      eq(pvFiles(pv).length, 3, 'files after adding one again');
      expect(items(dir).find((x) => x.id === it.id).absent === 0, 'the picture added again is another one');
      await h.shut();

      // Already in the library, in the folder or in photos/: the memory shows that one, nothing is copied.
      await b.ev(`(__allmylifeUndo.edit('e46'), 1)`);
      await b.waitFor(`!!document.querySelector('.photo-grid')`, 4000);
      const had = (await evOf(b, 'e46')).photos.length;
      await pick(b, '#popover [data-file]', [['renamed.jpg', two, 'image/jpeg'], ['first again.jpg', one, 'image/jpeg']]);
      await b.waitFor(`__allmylifeUndo.data().events.find((x) => x.id === 'e46').photos.length === ${had + 2}`, 12000).catch(async () => { throw new Error(`two the library has: ${await h.toast()}`); });
      await saved();
      eq((await evOf(b, 'e46')).photos.slice(had).map((p) => p.id), [it.id, old.id], 'the pictures the other memory shows');
      eq(pvFiles(pv).length, 3, 'files after adding two the library has');
      await h.shut();

      // In Recently deleted: adding it brings it back, in the same step.
      await b.ev(`__allmylifeUndo.lib.change('Delete it', [['set', '${it.id}', 'deleted_at', '${new Date().toISOString()}']])`);
      await b.waitFor(`__allmylifeUndo.data().events.find((x) => x.id === 'e46').photos.length === ${had + 1}`, 4000);
      await form();
      await pick(b, '#popover [data-file]', [['back.jpg', two, 'image/jpeg']]);
      await b.waitFor(`!__allmylifeUndo.lib.item('${it.id}').deleted_at`, 8000).catch(async () => { throw new Error(`one in Recently deleted stayed there: ${await h.toast()}`); });
      await saved();
      eq(pvFiles(pv).length, 3, 'files after adding a deleted one again');
      await h.shut();

      // Another file of that name gets a number; a folder that is a link takes nothing.
      const three = Buffer.concat([jpgWithTime('2019:05:22 09:00:00'), crypto.randomBytes(64)]);
      const other = async (name, buf) => {
        await form();
        await pick(b, '#popover [data-file]', [[name, buf, 'image/jpeg']]);
        await b.waitFor(`!document.querySelector('.photo-grid .loading')`, 12000);
        await saved();
        const t = await h.toast();
        await h.shut();
        return t;
      };
      await other('IMG 1 (é).jpg', three);
      expect(pvFiles(pv).includes('Added to memories/2019/05/IMG 1 (é) (2).avif') && fs.readFileSync(file).equals(stored), `the second of that name: ${pvFiles(pv).join(', ')}`);
      const away = path.join(box, 'elsewhere');
      fs.mkdirSync(away);
      fs.symlinkSync(away, path.join(pv, 'Added to memories', '2018'), 'junction');
      const said = await other('linked.jpg', Buffer.concat([jpgWithTime('2018:01:02 09:00:00'), crypto.randomBytes(9)]));
      expect(/link to another place/.test(said) && !fs.readdirSync(away).length, `a folder that is a link: ${said}, ${fs.readdirSync(away)}`);
      fs.rmdirSync(path.join(pv, 'Added to memories', '2018'));

      // Its drive away: nothing is stored anywhere else, and it says why.
      fs.renameSync(pv, `${pv}-away`);
      const before = photoFiles(dir);
      const says = await other('away.jpg', Buffer.concat([one, crypto.randomBytes(9)]));
      expect(/Photos and Videos folder can’t be reached\. Connect its drive/.test(says), `with the drive away it says: ${says}`);
      eq(photoFiles(dir), before, 'photos/ with the drive away');
      expect(!fs.existsSync(pv), 'a new folder was begun in the place of the one that is away');
      fs.renameSync(`${pv}-away`, pv);

      // Reloaded: everything is as it was, and the pictures show.
      const was = (await evOf(b, 'e43')).photos.map((p) => p.file);
      await b.reload();
      await h.ready();
      eq((await evOf(b, 'e43')).photos.map((p) => p.file), was, 'Porto after a reload');
      expect(!pvFiles(pv, true).some((f) => f.endsWith(F.TMP_END)), 'a half-received file was left');
    }, { env: HOOKS });

    // Stopped dead with the item written and its file not in place: nothing shows, and nothing half-made stays.
    const dir = D.seedDir('memadd-crash');
    try {
      const s = await D.startServer(dir, { env: { ALLMYLIFE_TEST_CRASH: 'import-added' } });
      await I.client(s.port).folder(path.join(box, 'crash'));
      await D.request(s.port, 'PUT', '/api/library/added?name=a.jpg', { body: one }).catch(() => {});
      await s.dead;
      const s2 = await D.startServer(dir);
      try {
        const r = await D.request(s2.port, 'PUT', '/api/library/added?name=a.jpg', { body: one });
        const got = JSON.parse(r.body);
        expect(r.status === 200 && got.known === false && /^pv\/Added to memories\/2020\/07\/a( \(2\))?\.(jpg|avif)$/.test(got.item.file), `after the stop: ${r.status} ${r.body}`);
        expect(!pvFiles(path.join(box, 'crash'), true).some((f) => f.endsWith(F.TMP_END)) && pvFiles(path.join(box, 'crash')).length === 1, `after the stop the folder holds ${pvFiles(path.join(box, 'crash'), true).join(', ')}`);
        // What can't be a picture isn't kept, and the page is told so it can keep a JPG copy.
        const no = await D.request(s2.port, 'PUT', '/api/library/added?name=a.txt', { body: Buffer.from('hello') });
        expect(no.status === 415 && pvFiles(path.join(box, 'crash')).length === 1, `a text file: ${no.status} ${no.body}`);
      } finally {
        await s2.stop();
      }
    } finally {
      rm(dir);
    }
  } finally {
    rm(box);
  }
}

const JPG = path.join(__dirname, 'fixtures', 'facebook-html', 'your_activity_across_facebook', 'posts', 'media', 'Lagosweekend_k3J9aQ', '53400011_10150000000000101.jpg');
const pic = (id, more = {}) => ({ id, file: `${id}.jpg`, thumb: `${id}.thumb.jpg`, w: 1600, h: 1067, ...more });
const putPics = (dir, ids) => {
  fs.mkdirSync(path.join(dir, 'photos'), { recursive: true });
  for (const id of ids) for (const n of [`${id}.jpg`, `${id}.thumb.jpg`]) fs.copyFileSync(JPG, path.join(dir, 'photos', n));
};
const give = (id, photos) => `Object.assign(d.events.find((e) => e.id === '${id}'), { photos: ${JSON.stringify(photos)}, cover: null })`;
const gone = (b, ids) => b.ev(`${JSON.stringify(ids)}.filter((id) => __allmylifeUndo.lib.item(id).deleted_at)`);
const shot = async (b, shots, name) => {
  if (!shots) return;
  await new Promise((r) => setTimeout(r, 250));
  await b.shot(path.join(shots, `${name}.png`));
};

// ---------- a picture added while an import is copying ----------
async function whileImporting({ withDemo }) {
  const box = tmpDir('memimport-files');
  const pv = path.join(box, 'Pictures', 'AllMyLife');
  // The folder brought in has the very name AllMyLife's own folder for added photos has, and a file of the same name in it.
  const src = path.join(box, 'Added to memories');
  const put = (rel, buf) => (fs.mkdirSync(path.dirname(path.join(src, rel)), { recursive: true }), fs.writeFileSync(path.join(src, rel), buf), buf);
  const jpg = (stamp, n = 64) => Buffer.concat([jpgWithTime(stamp), crypto.randomBytes(n)]);
  const first = put('2019/05/IMG 1.jpg', jpg('2019:05:21 09:00:00'));
  for (let i = 0; i < 40; i++) put(`Middle/big${String(i).padStart(2, '0')}.jpg`, jpg('2018:03:01 10:00:00', 2e6));
  const last = put('Z/last.jpg', jpg('2017:02:03 10:00:00'));
  const originals = I.tree(src);
  const slow = path.join(box, 'slow.txt');
  fs.writeFileSync(slow, 'slow:120'); // a slow drive, while this file is there
  try {
    await withDemo('memimport', async (b, dir) => {
      const h = hands(b);
      const c = I.client(b.port);
      await h.ready();
      await c.folder(pv);
      // One in Recently deleted (since long ago: today's daily copy doesn't hold it back) and one file used nowhere, for what must be refused meanwhile.
      const now = '2026-01-01T10:00:00.000Z';
      fs.mkdirSync(path.join(dir, 'photos'), { recursive: true });
      for (const id of ['mibin001', 'miloose1']) fs.writeFileSync(path.join(dir, 'photos', `${id}.jpg`), 'x');
      await D.testOp(b.port, 'write', { by: 'bg', items: [{ id: 'mibin001', kind: 'photo', origin: 'memory', file: 'photos/mibin001.jpg', deleted_at: now }] });
      const asks = [['/empty', { ids: ['mibin001'] }], ['/unused', { files: ['miloose1.jpg'] }]];
      const refused = async (re, when) => {
        for (const [p, body] of asks) {
          const r = await D.request(b.port, 'POST', `/api/library${p}`, { body: JSON.stringify(body) });
          expect(r.status === 409 && re.test(r.body), `${p} ${when} answered ${r.status} ${r.body}`);
        }
        expect(['mibin001', 'miloose1'].every((id) => fs.existsSync(path.join(dir, 'photos', `${id}.jpg`))), `a file went ${when}`);
      };
      const copying = async (when) => {
        const { job } = await c.status();
        expect(job && job.phase === 'copying' && job.done < job.total, `the import isn't copying ${when}: ${JSON.stringify(job)}`);
      };

      await c.plan(src);
      await c.ok('POST', '/import/start', { options: { timeline: true } });
      const imported = await waitFor(() => items(dir).find((x) => x.file.endsWith('/2019/05/IMG 1.jpg') && !x.absent), 'the first picture to be imported', 30000);
      // Three added to Porto: a new one under a name the import uses too, one it brought already, one it hasn't come to.
      const mine = jpg('2019:05:22 11:00:00');
      await b.ev(`(__allmylifeUndo.edit('e43'), 1)`);
      await b.waitFor(`!!document.querySelector('.photo-grid')`, 4000);
      await copying('when the photos are added');
      await pick(b, '#popover [data-file]', [['IMG 1.jpg', mine, 'image/jpeg'], ['brought already.jpg', first, 'image/jpeg'], ['still to come.jpg', last, 'image/jpeg']]);
      await refused(/an import is under way/, 'while the import copies and photos are added');
      await b.waitFor(`(() => { const e = __allmylifeUndo.data().events.find((x) => x.id === 'e43'); return e.photos.length === 3 && !document.querySelector('.photo-grid .loading'); })()`, 30000).catch(async () => { throw new Error(`Porto holds ${JSON.stringify((await evOf(b, 'e43')).photos)}; ${await h.toast()}`); });
      await b.waitFor('__allmylifeUndo.pics.state().staging === 0', 8000);
      await b.ev('__allmylifeUndo.save()');
      await copying('once the photos are in');
      await refused(/an import is under way/, 'while the import copies');
      await h.shut();
      fs.rmSync(slow);
      const { job } = await c.phase('done');
      eq([job.added, job.already, job.failed], [41, 1, 0], 'the import (the one added to a memory meanwhile is here already)');

      // Every file is there once, exact, and is what the library says; the originals are untouched.
      const at = (rel) => fs.readFileSync(path.join(pv, ...rel.split('/')));
      const lib = items(dir).filter((x) => x.file.startsWith('pv/'));
      eq(lib.map((x) => x.file.slice(3)).sort(), pvFiles(pv), 'the library and the folder');
      expect(lib.every((x) => !x.absent && sha(at(x.file.slice(3))) === x.stored_fp) && new Set(lib.map((x) => x.stored_fp)).size === 43, 'a file is there twice, or is not what the library says');
      for (const [n, b] of [['2019/05/IMG 1', mine], ['2017/02/still to come', last]]) {
        const i = items(dir).find((x) => x.file === `pv/Added to memories/${n}.avif`);

        expect(i && i.src_fp === sha(b) && i.stored_fp === sha(at(`Added to memories/${n}.avif`)), `a photo added meanwhile is not in as an optimized one: ${n}`);
      }
      expect(!imported.file.startsWith('pv/Added to memories/') && at(imported.file.slice(3)).equals(first), `the imported one of that name is ${imported.file}`);
      eq(I.tree(src), originals, 'the originals');
      const ids = lib.filter((x) => [mine, first, last].some((f) => sha(f) === (x.src_fp || x.stored_fp))).map((x) => x.id).sort();
      await b.ev('__allmylifeUndo.lib.load(false)');
      eq((await evOf(b, 'e43')).photos.map((p) => p.id).sort(), ids, 'the pictures Porto shows');

      // A photo still on its way in, with no import: refused as well, and it still arrives.
      const late = jpg('2016:01:02 10:00:00', 4000);
      const http = require('http');
      let up;
      const answer = new Promise((ok, no) => {
        up = http.request({ host: '127.0.0.1', port: b.port, method: 'PUT', path: '/api/library/added?name=late.jpg', headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': late.length } }, (r) => {
          let body = '';
          r.on('data', (x) => (body += x)).on('end', () => ok({ status: r.statusCode, body }));
        }).on('error', no);
      });
      answer.catch(() => {}); // (a check that fails first closes the server on it)
      up.write(late.subarray(0, 2000));
      await waitFor(() => fs.existsSync(path.join(pv, F.HOME, 'adding')) && fs.readdirSync(path.join(pv, F.HOME, 'adding')).length > 0, 'the photo to begin to arrive', 5000);
      await refused(/a photo is being added/, 'while a photo arrives');
      up.end(late.subarray(2000));
      const got = await answer;
      const its = got.status === 200 ? JSON.parse(got.body).item : null;
      const known = its && items(dir).find((x) => x.id === its.id);
      expect(known && known.src_fp === sha(late) && sha(at(its.file.slice(3))) === known.stored_fp, `the photo that was arriving: ${got.status} ${got.body}`);
      const e = await c.ok('POST', '/empty', { ids: ['mibin001'] });
      expect(e.removed.join() === 'mibin001', `emptying once everything is in: ${JSON.stringify(e)}`);
    }, { env: { ...HOOKS, ALLMYLIFE_TEST_GROUP: '3', ALLMYLIFE_TEST_FULL: slow } });
  } finally {
    rm(box);
  }
}

// ---------- deleting a memory with its pictures ----------
async function deleting({ withDemo, shots }) {
  await withDemo('memdelete', async (b, dir) => {
    putPics(dir, ['mdonly1', 'mdonly2', 'mdboth1', 'mdalbum1', 'mdlayer1']);
    const h = hands(b);
    await h.ready();
    await b.ev(`__allmylifeUndo.change((d) => { ${give('e43', [pic('mdonly1'), pic('mdonly2'), pic('mdboth1'), pic('mdalbum1')])}; ${give('e46', [pic('mdboth1')])}; }, 'Pictures')`);
    await h.ready();
    await b.ev(`__allmylifeUndo.lib.change('Album', [['albumrec', 'amd1', { name: 'Trips', parent: null, kind: 'you', import: null, deleted: null }], ['album', 'mdalbum1', 'amd1', true]])`);
    await b.ev('__allmylifeUndo.save()');
    const has = (id) => b.ev(`__allmylifeUndo.live().events.some((e) => e.id === '${id}')`);
    const ask = async (id) => {
      await b.ev(`(__allmylifeUndo.edit('${id}'), 1)`);
      await b.waitFor(`!!document.querySelector('#popover [data-del]')`, 4000);
      await b.ev(`document.querySelector('#popover [data-del]').scrollIntoView({ block: 'center' }), 1`);
      await b.click('#popover [data-del]');
    };
    const n = await h.steps();

    // It asks, unticked, and only about the two nothing else has. Cancel keeps everything.
    await ask('e43');
    await h.modal('/4 photos stay in your Personal Media Library[^]*Also delete the 2 photos that are in no other memory or album[^]*Recently deleted/', 'deleting a memory with pictures');
    expect(!(await b.ev(`document.querySelector('#modal [data-also]').checked`)), 'the box is ticked by itself');
    await shot(b, shots, 'memdelete-ask');
    await b.click('#modal [data-also]');
    await h.modal('/The other 2 photos stay in your Personal Media Library/', 'what stays once the box is ticked');
    await shot(b, shots, 'memdelete-ticked');
    await b.click('#modal [data-close]');
    expect((await has('e43')) && (await h.steps()) === n, 'Cancel deleted it, or made a step');

    // Unticked: the memory goes, its pictures stay.
    await ask('e43');
    await b.click('#modal [data-yes]');
    await b.waitFor(`!__allmylifeUndo.live().events.some((e) => e.id === 'e43')`, 4000);
    eq(await gone(b, ['mdonly1', 'mdonly2', 'mdboth1', 'mdalbum1']), [], 'in Recently deleted with the box unticked');
    await b.ev('__allmylifeUndo.undo()');
    await b.waitFor(`__allmylifeUndo.live().events.some((e) => e.id === 'e43')`, 4000);

    // Ticked: those two go to Recently deleted, in the same step; one Undo brings all of it back.
    await ask('e43');
    await b.click('#modal .pw-check input');
    await b.click('#modal [data-yes]');
    await b.waitFor(`!__allmylifeUndo.live().events.some((e) => e.id === 'e43')`, 4000);
    eq(await gone(b, ['mdonly1', 'mdonly2', 'mdboth1', 'mdalbum1']), ['mdonly1', 'mdonly2'], 'in Recently deleted with the box ticked');
    expect(/Deleted “.*” and its 2 photos/.test(await h.toast()) && (await h.steps()) === n + 1, `it says ${await h.toast()}, ${(await h.steps()) - n} steps`);
    await b.ev('__allmylifeUndo.save()');
    const db = D.readDb(dir).items;
    expect(db.mdonly1.deleted_at && db.mdonly2.deleted_at && !db.mdboth1.deleted_at && fs.existsSync(path.join(dir, 'photos', 'mdonly1.jpg')), 'the library on disk says otherwise, or a file went');
    await b.ev('__allmylifeUndo.undo()');
    await b.waitFor(`__allmylifeUndo.live().events.some((e) => e.id === 'e43')`, 4000);
    eq(await gone(b, ['mdonly1', 'mdonly2']), [], 'in Recently deleted after one Undo');
    eq((await evOf(b, 'e43')).photos.map((p) => p.id), ['mdonly1', 'mdonly2', 'mdboth1', 'mdalbum1'], 'the pictures after Undo');

    // One whose every picture is somewhere else, or with none: gone at once, as ever.
    await ask('e46');
    await b.waitFor(`!__allmylifeUndo.live().events.some((e) => e.id === 'e46')`, 4000).catch(async () => { throw new Error(`a memory whose picture another has: ${await h.text('#modal')}`); });
    await b.ev('__allmylifeUndo.undo()');
    await b.waitFor(`__allmylifeUndo.live().events.some((e) => e.id === 'e46')`, 4000);

    // Both together: the shared one is in no other memory now.
    await b.ev(`(__allmylifeOnThisDay.multi(['e43', 'e46']), 1)`);
    await b.key('Delete');
    await h.modal('/Delete 2 memories\\?[^]*Their pictures stay[^]*Also delete the 3 photos/', 'deleting two memories');
    await b.click('#modal .pw-check input');
    await b.click('#modal [data-yes]');
    await b.waitFor(`!__allmylifeUndo.live().events.some((e) => e.id === 'e43' || e.id === 'e46')`, 4000);
    eq(await gone(b, ['mdonly1', 'mdonly2', 'mdboth1', 'mdalbum1']), ['mdonly1', 'mdonly2', 'mdboth1'], 'in Recently deleted after two memories');
    await b.ev('__allmylifeUndo.undo()');
    await b.waitFor(`__allmylifeUndo.live().events.some((e) => e.id === 'e46')`, 4000);
    eq(await gone(b, ['mdonly1', 'mdonly2', 'mdboth1', 'mdalbum1']), [], 'in Recently deleted after Undo of two');
  }, { env: HOOKS });
}

// ---------- Start over ----------
async function startingOver({ withDemo, shots }) {
  await withDemo('memstartover', async (b, dir) => {
    putPics(dir, ['so1', 'so2', 'so3']);
    const h = hands(b);
    await h.ready();
    const ask = async () => {
      await b.ev(`(document.querySelector('#menu [data-act="settings"]').click(), 1)`);
      await b.waitFor(`document.querySelector('#modal [data-erase]')`, 3000);
      await b.ev(`(document.querySelector('#modal [data-erase]').click(), 1)`);
      await b.waitFor(`!!document.querySelector('#modal [data-backup]')`, 3000);
    };
    const erase = async () => {
      await b.click('#modal [data-backup]');
      await b.click('#modal [data-yes]');
      await b.waitFor(`document.querySelector('#modal').hidden && !__allmylifeUndo.live().events.some((e) => e.id === 'e43')`, 8000);
    };
    const all = ['so1', 'so2', 'so3'];
    // Nothing in the library: no box about it.
    await ask();
    expect(!(await b.ev(`!!document.querySelector('#modal [data-library]')`)), 'the box shows with an empty library');
    await b.key('Escape');
    await b.ev(`__allmylifeUndo.change((d) => { ${give('e43', [pic('so1'), pic('so2')])}; ${give('e46', [pic('so3')])}; }, 'Pictures')`);
    await h.ready();
    await b.ev(`__allmylifeUndo.lib.change('Album', [['albumrec', 'aso1', { name: 'Trips', parent: null, kind: 'you', import: null, deleted: null }], ['album', 'so1', 'aso1', true], ['set', 'so2', 'on_timeline', 1]])`);
    await b.ev('__allmylifeUndo.save()');
    const n = await h.steps();
    const count = await b.ev('__allmylifeUndo.live().events.length');

    await ask();
    await h.modal('/Also remove my Personal Media Library[^]*3 photos go to Recently deleted, and your albums are removed\\. Without this, they stay in your Personal Media Library/', 'Start over');
    expect(!(await b.ev(`document.querySelector('#modal [data-library]').checked`)), 'the library box is ticked by itself');
    await shot(b, shots, 'memstartover-ask');
    await erase();
    eq([await gone(b, all), (await b.ev('__allmylifeUndo.lib.albums()')).filter((a) => a.deleted).length, await h.steps()], [[], 0, n + 1], 'Start over with the box unticked');
    await b.ev('__allmylifeUndo.undo()');
    await b.waitFor(`__allmylifeUndo.live().events.length === ${count}`, 4000);
    expect(await b.ev(`__allmylifeUndo.lib.item('so2').on_timeline === 1`), 'the picture on the Photos layer is not back on it');

    await ask();
    await b.click('#modal [data-library]');
    await erase();
    eq([await gone(b, all), (await b.ev('__allmylifeUndo.lib.albums()')).filter((a) => a.deleted).length, await h.steps()], [all, 1, n + 1], 'Start over with the box ticked');
    expect(/your photos are in Recently deleted/.test(await h.toast()), `it says ${await h.toast()}`);
    // Your photos doesn't say there are none: it says where they are, and leads there.
    await b.ev('__allmylifePhotos.open(), 1');
    await b.waitFor(`/No photos here now\\s*3 photos are in Recently deleted/.test(document.querySelector('[data-pw-empty]').innerText)`, 4000).catch(async () => { throw new Error(`Your photos says “${await b.ev(`document.querySelector('[data-pw-empty]').innerText`)}”`); });
    await shot(b, shots, 'memstartover-photos');
    await b.click('[data-pw-empty] [data-pw-view="deleted"]');
    await b.waitFor(`__allmylifePhotos.state().shown.length === 3`, 4000);
    await b.ev('LLPhotos.close(), 1');
    await b.ev('__allmylifeUndo.save()');
    expect(all.every((id) => D.readDb(dir).items[id].deleted_at && fs.existsSync(path.join(dir, 'photos', `${id}.jpg`))), 'the library on disk says otherwise, or a file went');
    await b.ev('__allmylifeUndo.undo()');
    await b.waitFor(`__allmylifeUndo.live().events.length === ${count}`, 4000);
    eq([await gone(b, all), (await b.ev('__allmylifeUndo.lib.albums()')).filter((a) => a.deleted).length], [[], 0], 'one Undo');
    eq((await evOf(b, 'e43')).photos.map((p) => p.id), ['so1', 'so2'], 'the pictures after Undo');
  }, { env: HOOKS });
}

// ---------- Facebook's albums ----------
async function platformAlbums({ withDemo, shots }) {
  const day = (id, d, photos) => ({ id, layerId: 'l_fb', title: `${photos.length} photos`, start: d, end: '', links: [], notes: '', tags: ['Facebook'], source: { kind: 'facebook', part: 'media', day: d }, photos });
  const tweak = (d) => {
    d.layers.push({ id: 'l_fb', name: 'Facebook photos', color: '#3d6fd9', kind: 'moment', from: 'facebook:media' });
    d.events.push(day('fa1', '2015-07-04', [pic('fbalb001', { key: 'fbm-1', album: 'Summer 2015' }), pic('fbalb002', { key: 'fbm-2', album: 'Summer 2015' }), pic('fbalb003', { key: 'fbm-3' })]));
    d.events.push(day('fa2', '2016-01-02', [pic('fbalb004', { key: 'fbm-4', album: 'Zahlé  &  the Bekaa' })]));
  };
  await withDemo('memalbums', async (b, dir) => {
    putPics(dir, ['fbalb001', 'fbalb002', 'fbalb003', 'fbalb004']);
    const h = hands(b);
    await h.ready();
    const albums = async () => {
      const list = (await b.ev('__allmylifeUndo.lib.albums()')).filter((a) => !a.deleted);
      const of = {};
      const names = new Map(list.map((a) => [a.id, a]));
      for (const a of list) of[(a.parent && names.has(a.parent) ? `${names.get(a.parent).name} › ` : '') + a.name] = [];
      for (const it of items(dir)) for (const id of Object.keys(it.albums)) if (names.has(id) && !it.deleted_at) of[`${names.get(id).parent ? `${names.get(names.get(id).parent).name} › ` : ''}${names.get(id).name}`].push(it.id);
      return of;
    };
    const has = async (want, what) => {
      await h.ready();
      await b.ev('__allmylifeUndo.save()');
      eq(await albums(), want, what);
    };
    // What is here already gets its albums once, as one Undo step.
    await b.waitFor('__allmylifeUndo.lib.albums().length === 3', 8000).catch(async () => { throw new Error(`albums at the start: ${JSON.stringify(await b.ev('__allmylifeUndo.lib.albums()'))}`); });
    const start = { Facebook: [], 'Facebook › Summer 2015': ['fbalb001', 'fbalb002'], 'Facebook › Zahlé & the Bekaa': ['fbalb004'] };
    await has(start, 'the albums made at the start');
    expect((await b.ev('__allmylifeUndo.labels()')).pop() === 'Make albums from Facebook’s', 'making them is no Undo step');
    await h.open();
    await b.click('#photosWin [data-alb-open]');
    await b.click('#photosWin [role="treeitem"][aria-level="2"] .pw-view');
    await b.waitFor(`/Summer 2015/.test(document.querySelector('#photosWin').textContent)`, 5000);
    await shot(b, shots, 'memalbums');
    await b.key('Escape');

    // Undone, they aren't made again at the next start; redone, they are back.
    await b.ev('__allmylifeUndo.undo()');
    await has({}, 'after Undo');
    await b.reload();
    await h.ready();
    await new Promise((r) => setTimeout(r, 2500));
    await has({}, 'opened again after Undo');
    await b.ev('__allmylifeUndo.redo()');
    await has(start, 'after Redo');

    // New ones coming in join in the import's own step: the same album, or a new one under Facebook.
    putPics(dir, ['fbalb005', 'fbalb006']);
    const n = await h.steps();
    await b.ev(`__allmylifeUndo.lib.change('Take one out', [['album', 'fbalb002', Object.keys(__allmylifeUndo.lib.item('fbalb002').albums)[0], false]])`);
    const bring = `__allmylifeUndo.change((d) => { d.events.push(${JSON.stringify(day('fa3', '2015-08-01', [pic('fbalb005', { key: 'fbm-5', album: 'Summer 2015' }), pic('fbalb006', { key: 'fbm-6', album: 'Wedding' })]))}); }, 'Import from Facebook')`;
    await b.ev(bring);
    const later = { Facebook: [], 'Facebook › Summer 2015': ['fbalb001', 'fbalb005'], 'Facebook › Wedding': ['fbalb006'], 'Facebook › Zahlé & the Bekaa': ['fbalb004'] };
    const sorted = (o) => Object.fromEntries(Object.entries(o).sort());
    const is = async (want, what) => {
      await h.ready();
      await b.ev('__allmylifeUndo.save()');
      eq(sorted(await albums()), sorted(want), what);
    };
    await is(later, 'after a new import');
    expect((await h.steps()) === n + 2, 'the import and its albums are not one step');
    await b.ev('__allmylifeUndo.undo()');
    await is({ ...start, 'Facebook › Summer 2015': ['fbalb001'] }, 'after Undo of the import');
    await b.ev('__allmylifeUndo.redo()');
    await is(later, 'after Redo of the import');

    // Imported again with new words for a picture that was here: nothing joins twice, and one taken out stays out.
    await b.ev(`__allmylifeUndo.change((d) => { d.events.find((e) => e.id === 'fa1').photos.find((p) => p.id === 'fbalb002').cap = 'At the beach'; }, 'Import again')`);
    await is(later, 'after an import with nothing new');

    // A renamed album is still the same one; a deleted one comes back only with new pictures of its own.
    await b.ev(`(() => { const L = __allmylifeUndo.lib; const [s, w] = ['Summer 2015', 'Wedding'].map((n) => L.albums().find((a) => a.name === n)); return L.change('Rename and delete', [['albumrec', s.id, { ...s, name: 'Lisbon summer' }], ['albumrec', w.id, { ...w, deleted: '2026-12-22T10:00:00.000Z' }]]); })()`);
    putPics(dir, ['fbalb007']);
    await b.ev(`__allmylifeUndo.change((d) => { d.events.push(${JSON.stringify(day('fa4', '2015-08-02', [pic('fbalb007', { key: 'fbm-7', album: 'Summer 2015' })]))}); }, 'Import more')`);
    await is({ Facebook: [], 'Facebook › Lisbon summer': ['fbalb001', 'fbalb005', 'fbalb007'], 'Facebook › Zahlé & the Bekaa': ['fbalb004'] }, 'a renamed and a deleted album');
  }, { env: HOOKS, tweak });
}

// ---------- can't be shown on this computer ----------
async function unshowable({ withDemo, shots }) {
  await withDemo('memshows', async (b, dir) => {
    putPics(dir, ['msok0001', 'msvid001', 'msno0001']);
    fs.writeFileSync(path.join(dir, 'photos', 'msvid001.mov'), 'x');
    const h = hands(b);
    await h.ready();
    const rec = (id, more) => ['itemrec', id, { kind: 'photo', origin: 'memory', source: null, file: `photos/${id}.jpg`, thumb: `photos/${id}.thumb.jpg`, poster: null, w: 1600, h: 1067, bytes: 1000, secs: null, caption: null, ikey: null, keys: null, album: null, story: null, time: null, taken: '2021-06-05T10:00:00', taken_from: 'exif', ...more }];
    await b.ev(`__allmylifeUndo.lib.change('Seed', ${JSON.stringify([rec('msok0001'), rec('msno0001', { file: 'photos/msno0001.jpg', thumb: null }), rec('msvid001', { kind: 'video', file: 'photos/msvid001.mov', secs: 75 })])})`);
    await b.ev('__allmylifeUndo.save()');
    // As the look at it noted (lib/imports.cjs); a photo with no small picture, and a video with a still but no playback.
    await D.testOp(b.port, 'write', { by: 'bg', items: [{ id: 'msno0001', shows: 0 }, { id: 'msvid001', shows: 0 }, { id: 'msok0001', shows: 1 }] });
    await b.ev('__allmylifeUndo.lib.load(true)');
    await b.waitFor(`__allmylifeUndo.lib.item('msno0001').shows === 0`, 4000);
    await h.open();
    await b.waitFor(`!!document.querySelector('[data-pho="msno0001"]')`, 4000);
    const mark = (id) => b.ev(`(() => { const t = document.querySelector('[data-pho="${id}"]'); const c = t.querySelector('.cant'); return [!!c, c ? c.title : '', c ? c.textContent : '', t.getAttribute('aria-label')]; })()`);
    expect(!(await mark('msok0001'))[0], 'a photo that shows is marked');
    const [p, v] = [await mark('msno0001'), await mark('msvid001')];
    expect(p[0] && /file is damaged/.test(p[1]) && p[2] === 'JPG' && /can’t be opened/.test(p[3]) && v[0] && /can’t play this video/.test(v[1]) && v[2] === '1:15', `the marks: ${JSON.stringify([p, v])}`);
    await shot(b, shots, 'memshows-grid');
    await b.click('[data-pho="msvid001"]');
    await b.waitFor(`!document.querySelector('#lbErr').hidden`, 3000);
    const says = await h.text('#lbErr');
    expect(/This computer can’t play this video.*Its file \(MOV\) is safe\. .*Save copies/.test(says) && (await b.ev(`document.querySelector('#lbVid').hidden && document.querySelector('#lbImg').hidden && !document.querySelector('#lbVid').hasAttribute('src')`)), `the viewer says ${says}`);
    await shot(b, shots, 'memshows-viewer');
    // The next one that shows is shown.
    await b.key('ArrowRight');
    for (let i = 0; i < 3 && (await b.ev(`document.querySelector('#lbImg').hidden`)); i++) await b.key('ArrowRight');
    expect(await b.ev(`document.querySelector('#lbErr').hidden && !document.querySelector('#lbImg').hidden`), 'the message stays on a photo that shows');
    await b.key('Escape');
  }, { env: HOOKS });
}

// ---------- Check library: files used nowhere ----------
const NOW_REST = { ALLMYLIFE_TEST_UNUSED_REST: '0' }; // as if every file had been here longer than a day
async function unused({ withDemo, shots }) {
  const box = tmpDir('memunused-files');
  const pv = path.join(box, 'pv');
  const one = jpgWithTime('2020:07:04 18:30:00');
  const add = async (port, name, buf) => JSON.parse((await D.request(port, 'PUT', `/api/library/added?name=${encodeURIComponent(name)}`, { body: buf })).body);
  const ph = (dir, n) => path.join(dir, 'photos', n);
  const put = (dir, ...names) => names.forEach((n) => fs.writeFileSync(ph(dir, n), 'x'.repeat(100)));
  const listed = async (c) => (await c.ok('GET', '/check')).unused.map((x) => x.name).sort();
  const del = async (c, files) => {
    const r = await c.ok('POST', '/unused', { files });
    return { removed: r.removed.slice().sort(), kept: Object.fromEntries(r.kept.map((k) => [k.name, k.kind])), bytes: r.bytes };
  };
  const dir = D.seedDir('memunused', (d, ev) => (ev.items = ['loosemem1'])); // an id its library doesn't know (a library lost)
  let s;
  try {
    // A library kept from before a restore names one more; its row is gone from the library in use.
    s = await D.startServer(dir);
    await D.testOp(s.port, 'write', { by: 'bg', items: [{ id: 'looselib1', kind: 'photo', origin: 'memory', file: 'photos/looselib1.jpg', deleted_at: new Date().toISOString() }] });
    await s.stop();
    const { DatabaseSync } = require('node:sqlite');
    let db = new DatabaseSync(path.join(dir, 'library.db'));
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    fs.mkdirSync(path.join(dir, 'backups'), { recursive: true });
    db.prepare('VACUUM INTO ?').run(path.join(dir, 'backups', 'library-replaced-rtest.db'));
    db.exec("DELETE FROM items WHERE id = 'looselib1'");
    db.close();
    put(dir, 'loose0001.jpg', 'loose0001.thumb.jpg', 'loosevid1.mp4', 'loosehist1.jpg', 'loosecopy1.jpg', 'loosemem1.jpg', 'looselib1.jpg', 'notes.txt');
    fs.writeFileSync(path.join(dir, 'undo-history.json'), JSON.stringify({ version: 1, stamp: 'x', past: [{ label: 'x', diff: { lib: { ops: [['itemrec', 'i:loosehist1', '', null, { file: 'photos/loosehist1.jpg' }]] } } }], future: [] }));
    // One an Undo step names by its item's id only, whose file has another name.
    put(dir, 'loosename1.jpg');
    db = new DatabaseSync(path.join(dir, 'library.db'));
    db.exec("INSERT INTO items(id, kind, origin, file, state, absent) VALUES('looseother1', 'photo', 'memory', 'photos/loosename1.jpg', 'stored', 1)");
    // An absent one goes, though every timeline lists its file with the library's others (keptPhotos).
    put(dir, 'loosekept1.jpg');
    db.exec("INSERT INTO items(id, kind, origin, file, state, absent) VALUES('loosekept1', 'photo', 'memory', 'photos/loosekept1.jpg', 'stored', 1)");
    // A daily copy of the library that has it absent too keeps nothing by that.
    db.prepare('VACUUM INTO ?').run(path.join(dir, 'x.db'));
    db.close();
    fs.writeFileSync(path.join(dir, 'backups', 'library-2026-12-01.db.gz'), require('zlib').gzipSync(fs.readFileSync(path.join(dir, 'x.db'))));
    fs.rmSync(path.join(dir, 'x.db'));
    const hist = JSON.parse(fs.readFileSync(path.join(dir, 'undo-history.json'), 'utf8'));
    hist.past.push({ label: 'y', diff: { lib: { ops: [['set', 'i:looseother1', 'caption', '', 'x']] } } });
    fs.writeFileSync(path.join(dir, 'undo-history.json'), JSON.stringify(hist));
    fs.writeFileSync(path.join(dir, 'backups', 'allmylife-2026-12-01.json'), JSON.stringify({ updatedAt: 'z', layers: [], events: [{ id: 'e', items: ['loosecopy1'] }], keptPhotos: ['loosekept1.jpg'] }));

    // Stored in the last day: listed, and never deleted.
    s = await D.startServer(dir);
    let c = I.client(s.port);
    eq(await listed(c), ['loose0001.jpg', 'loose0001.thumb.jpg', 'loosekept1.jpg', 'loosevid1.mp4'], 'files used nowhere');
    eq(await del(c, ['loose0001.jpg', 'loose0001.thumb.jpg', 'loosevid1.mp4']), { removed: [], kept: { 'loose0001.jpg': 'recent', 'loose0001.thumb.jpg': 'recent', 'loosevid1.mp4': 'recent' }, bytes: 0 }, 'deleting what came today');
    await s.stop();

    s = await D.startServer(dir, { env: NOW_REST });
    c = I.client(s.port);
    eq((await del(c, ['loosekept1.jpg', 'loosename1.jpg'])).removed, ['loosekept1.jpg'], 'an absent one');
    expect(D.readDb(dir).items.loosekept1.state === 'gone', 'the item of a deleted file is still there');
    await c.folder(pv);
    // Added to a memory and never saved: no memory has them, only an item that shows nowhere.
    const lost = (await add(s.port, 'lost.jpg', one)).item;
    const linked = (await add(s.port, 'linked.jpg', jpgWithTime('2018:01:02 09:00:00'))).item;
    const edited = (await add(s.port, 'edited.jpg', jpgWithTime('2017:01:02 09:00:00'))).item;
    const at = (it) => path.join(pv, ...it.file.slice(3).split('/'));
    const nm = (it) => it.file.slice(3);
    fs.appendFileSync(at(edited), 'edited since');
    fs.writeFileSync(path.join(pv, 'Added to memories', '2020', '07', 'mine.jpg'), 'put there by hand');
    // One in use by a change another window hasn't saved yet.
    const waiting = (await add(s.port, 'waiting.jpg', jpgWithTime('2016:01:02 09:00:00'))).item;
    await c.ok('POST', '/stage', { id: 'cstagedwaits1', pending: [], ops: [['itemrec', waiting.id, { kind: 'photo', origin: 'memory', file: waiting.file }]] });
    const want = ['loose0001.jpg', 'loose0001.thumb.jpg', 'loosevid1.mp4', nm(lost), nm(linked), nm(edited)].sort();
    eq(await listed(c), want, 'files used nowhere, with the folder');

    // Its folder is a link by now (perhaps to the originals), or the file was changed: it stays. A picture without its
    // small one named, and names nobody listed, stay too.
    const real = path.join(box, 'really');
    fs.renameSync(path.dirname(at(linked)), real);
    fs.symlinkSync(real, path.dirname(at(linked)), 'junction');
    let r = await del(c, ['loose0001.jpg', nm(lost), nm(linked), nm(edited), nm(waiting), 'loosehist1.jpg', 'loosecopy1.jpg', 'loosemem1.jpg', 'looselib1.jpg', 'notes.txt', '../allmylife.json', 'Added to memories/2020/07/mine.jpg']);
    eq(r.removed, [nm(lost)], 'deleted');
    eq([r.kept[nm(linked)], r.kept[nm(edited)], r.kept[nm(waiting)], r.kept['loosehist1.jpg'], r.bytes], ['file', 'file', 'used', 'used', lost.bytes], 'what stayed, and why');
    const all = () => [fs.existsSync(at(lost)), fs.existsSync(path.join(real, path.basename(at(linked)))), fs.existsSync(at(edited)), fs.existsSync(at(waiting)), fs.existsSync(path.join(pv, 'Added to memories', '2020', '07', 'mine.jpg')), ...['loose0001.jpg', 'loose0001.thumb.jpg', 'loosevid1.mp4', 'loosehist1.jpg', 'loosecopy1.jpg', 'loosemem1.jpg', 'looselib1.jpg', 'notes.txt'].map((n) => fs.existsSync(ph(dir, n)))];
    eq(all(), [false, ...Array(12).fill(true)], 'the files after the first time');
    expect(fs.existsSync(path.join(dir, 'allmylife.json')) && D.readDb(dir).items[lost.id].state === 'gone', 'the timeline is gone, or the item of the deleted file isn’t');
    // Asked for by a page just now, as an import run again does with a file that is there already: not in the same breath.
    eq((await del(c, ['loose0001.jpg', 'loose0001.thumb.jpg', 'loosevid1.mp4'])).removed, ['loose0001.jpg', 'loose0001.thumb.jpg', 'loosevid1.mp4'], 'deleted the second time');
    eq(await listed(c), [nm(linked), nm(edited)].sort(), 'what is left to list');
    // The same picture added again is a new one.
    const again = await add(s.port, 'lost.jpg', one);
    expect(again.known === false && fs.existsSync(at(again.item)), `added again: ${JSON.stringify(again)}`);
    await s.stop();

    // A day's rest starts again when a page asks for a file ("is it here already?").
    put(dir, 'loose0002.jpg');
    fs.rmdirSync(path.dirname(at(linked)));
    s = await D.startServer(dir, { env: { ALLMYLIFE_TEST_UNUSED_REST: '1500' } });
    await new Promise((r2) => setTimeout(r2, 1800));
    await D.request(s.port, 'HEAD', '/photos/loose0002.jpg');
    eq((await del(I.client(s.port), ['loose0002.jpg'])).kept, { 'loose0002.jpg': 'recent' }, 'one a page just asked for');
    // Asking whether it is still the same file (Find duplicates) doesn't, and says so only of a file that can be opened.
    put(dir, 'loosestmp.jpg');
    await new Promise((r2) => setTimeout(r2, 1800));
    const same = await D.request(s.port, 'HEAD', '/photos/loosestmp.jpg', { headers: { 'X-AllMyLife-Tag': '1' } });
    const st = fs.statSync(ph(dir, 'loosestmp.jpg'), { bigint: true });
    eq([same.status, same.headers['x-allmylife-tag']], [200, `${st.ino}-${st.size}-${st.mtimeNs}`], 'its tag');
    eq((await D.request(s.port, 'HEAD', '/photos/nothere01.jpg', { headers: { 'X-AllMyLife-Tag': '1' } })).status, 404, 'the tag of one that isn’t there');
    eq((await del(I.client(s.port), ['loosestmp.jpg'])).removed, ['loosestmp.jpg'], 'one that was only asked for its tag');
    await s.stop();

    // photos/ itself a link to somewhere else: nothing goes through it.
    fs.renameSync(path.join(dir, 'photos'), path.join(box, 'elsewhere'));
    fs.symlinkSync(path.join(box, 'elsewhere'), path.join(dir, 'photos'), 'junction');
    s = await D.startServer(dir, { env: NOW_REST });
    eq((await del(I.client(s.port), ['loose0002.jpg'])).kept, { 'loose0002.jpg': 'file' }, 'one behind a link');
    await s.stop();
    fs.rmdirSync(path.join(dir, 'photos'));
    fs.renameSync(path.join(box, 'elsewhere'), path.join(dir, 'photos'));

    // A stop with the files set aside puts them back; one after they were marked finishes.
    for (const [step, stays] of [['empty-aside', true], ['empty-gone', false]]) {
      s = await D.startServer(dir, { env: { ...NOW_REST, ALLMYLIFE_TEST_CRASH: step } });
      await D.request(s.port, 'POST', '/api/library/unused', { body: JSON.stringify({ files: ['loose0002.jpg'] }) }).catch(() => {});
      await s.dead;
      expect(!fs.existsSync(ph(dir, 'loose0002.jpg')), `${step}: the stop came too early`);
      s = await D.startServer(dir, { env: NOW_REST });
      await I.client(s.port).ok('GET', '/check');
      expect(fs.existsSync(ph(dir, 'loose0002.jpg')) === stays && !fs.readdirSync(path.join(dir, 'emptying')).length, `${step}: ${stays ? 'the file did not come back' : 'the file is still there'}, or something is left aside`);
      await s.stop();
    }
    s = null;

    // The page: it asks first, deletes, and says so on top of a new check; those of today wait.
    await withDemo('memunused-page', async (b, d2) => {
      const h = hands(b);
      await h.ready();
      const looks = async (re, what) => b.waitFor(`!document.querySelector('#modal').hidden && ${re}.test(document.querySelector('#modal').textContent.replace(/\\s+/g, ' '))`, 8000).catch(async () => { throw new Error(`${what}: ${await h.text('#modal')}`); });
      putPics(d2, ['pgloose01', 'pgloose02']);
      await h.open();
      await b.click('[data-pw-empty] [data-pw-check]');
      await looks('/4 files aren’t used anywhere.*Delete them…/', 'Check library');
      await shot(b, shots, 'memunused-check');
      await b.click('#modal [data-unused]');
      await looks('/Delete 4 files for good\\?.*can’t be undone/', 'the question');
      await shot(b, shots, 'memunused-ask');
      await b.click('#modal [data-no]');
      await looks('/4 files aren’t used anywhere.*Delete them…/', 'after Cancel');
      expect(fs.existsSync(ph(d2, 'pgloose01.jpg')), 'Cancel deleted it');
      await b.click('#modal [data-unused]');
      await looks('/for good/', 'the question');
      await b.click('#modal [data-yes]');
      await looks('/Deleted 4 files.*freed.*No leftover files/', 'after Delete for good');
      await shot(b, shots, 'memunused-done');
      expect(!fs.existsSync(ph(d2, 'pgloose01.jpg')) && !fs.existsSync(ph(d2, 'pgloose02.thumb.jpg')), 'the files are still there');
      // Half an answer: they may be gone, so it doesn't say that nothing was deleted.
      putPics(d2, ['pgloose03']);
      await b.click('#modal [data-again]');
      await looks('/2 files aren’t used anywhere.*Delete them…/', 'checked again');
      await b.ev(`(() => { const real = window.fetch; window.fetch = (u, x) => (String(u).includes('library/unused') ? ((window.fetch = real), real(u, x).then(() => new Response('{"removed":["p', { status: 200 }))) : real(u, x)); return 1; })()`);
      await b.click('#modal [data-unused]');
      await looks('/for good/', 'the question');
      await b.click('#modal [data-yes]');
      await looks('/isn’t sure what was deleted/', 'after half an answer');
      await b.key('Escape');
    }, { env: { ...HOOKS, ...NOW_REST } });
  } finally {
    if (s) await s.stop();
    rm(dir);
    rm(box);
  }
}

// ---------- nothing goes while a backup is being put back ----------
async function whileRestoring() {
  const dir = D.seedDir('memrestore');
  const tmp = tmpDir('memrestore-zip');
  let s;
  try {
    s = await D.startServer(dir, { env: NOW_REST });
    const c = I.client(s.port);
    fs.writeFileSync(path.join(tmp, 'b.zip'), (await D.request(s.port, 'GET', '/api/backup.zip')).buf);
    const now = new Date().toISOString();
    for (const n of ['bin00001.jpg', 'bin00002.jpg', 'loose0003.jpg']) fs.writeFileSync(path.join(dir, 'photos', n), 'x');
    await D.testOp(s.port, 'write', { by: 'bg', items: ['bin00001', 'bin00002'].map((id) => ({ id, kind: 'photo', origin: 'memory', file: `photos/${id}.jpg`, deleted_at: now })) });
    // A picture another window is restoring (not saved yet), and one stored again a moment ago, stay.
    for (const n of ['bin00003.jpg', 'bin00004.jpg']) fs.writeFileSync(path.join(dir, 'photos', n), 'x');
    await D.testOp(s.port, 'write', { by: 'bg', items: ['bin00003', 'bin00004'].map((id) => ({ id, kind: 'photo', origin: 'memory', file: `photos/${id}.jpg`, deleted_at: now })) });
    await c.ok('POST', '/stage', { id: 'crestoring01', pending: [], ops: [['set', 'bin00003', 'deleted_at', null]] });
    await D.request(s.port, 'HEAD', '/photos/bin00004.jpg');
    const held = await c.ok('POST', '/empty', { ids: ['bin00003', 'bin00004'] });
    eq([held.removed, held.kept.map((k) => [k.id, k.kind]).sort()], [[], [['bin00003', 'used'], ['bin00004', 'used']]], 'emptying what another window is about to use');
    const { token } = await D.testOp(s.port, 'backup', { file: path.join(tmp, 'b.zip') });
    const mark = JSON.parse((await D.request(s.port, 'POST', `/api/restore/${token}/library`)).body).mark;
    expect(mark, 'the backup has no library');
    const refused = async (when) => {
      for (const [p, body] of [['/empty', { ids: ['bin00001'] }], ['/unused', { files: ['loose0003.jpg'] }]]) {
        const r = await D.request(s.port, 'POST', `/api/library${p}`, { body: JSON.stringify(body) });
        expect(r.status === 409 && /a backup is being put back/.test(r.body), `${p} ${when} answered ${r.status} ${r.body}`);
      }
      expect(fs.existsSync(path.join(dir, 'photos', 'bin00001.jpg')) && fs.existsSync(path.join(dir, 'photos', 'loose0003.jpg')), `a file went ${when}`);
    };
    await refused('once the backup’s library is here');
    // The photos are back, and the save that brings their timeline and library hasn't come yet.
    const media = await D.request(s.port, 'POST', `/api/restore/${token}/media`);
    expect(media.status === 200, `the photos: ${media.status} ${media.body}`);
    await refused('after the photos were put back');
    // An ordinary save (another window) doesn't end it; the one that carries the backup's library does.
    const tl = D.savedFile(dir);
    let put = await D.putTimeline(s.port, { ...tl, updatedAt: 'other-window' }, tl.updatedAt);
    expect(put.status === 200, `the other window's save: ${put.status} ${put.body}`);
    await refused('after another window saved');
    put = await D.putTimeline(s.port, { ...tl, updatedAt: 'restored', libRestore: mark }, 'other-window');
    expect(put.status === 200, `the restoring save: ${put.status} ${put.body}`);
    await D.testOp(s.port, 'write', { by: 'bg', items: [{ id: 'bin00002', kind: 'photo', origin: 'memory', file: 'photos/bin00002.jpg', deleted_at: now }] });
    const e = await c.ok('POST', '/empty', { ids: ['bin00002'] });
    // (Its file is in the library the restore replaced, but in Recently deleted there too, so that keeps nothing.)
    expect(e.removed.join() === 'bin00002' && !fs.existsSync(path.join(dir, 'photos', 'bin00002.jpg')), `emptying once the backup is back: ${JSON.stringify(e)}`);
    eq((await c.ok('POST', '/unused', { files: ['loose0003.jpg', 'bin00001.jpg'] })).removed, ['loose0003.jpg'], 'files used nowhere once the backup is back (the other is in the library it replaced)');
    // A stop between the restored timeline and its library, with an emptying of this folder unfinished: that goes on, the
    // backup's own list of what to delete is thrown away, and what waits in another Photos and Videos folder keeps waiting.
    await s.stop();
    const { DatabaseSync } = require('node:sqlite');
    const lib = path.join(dir, 'library.db');
    const row = (file, id, state, files, info = null) => {
      const db = new DatabaseSync(file);
      db.prepare("INSERT INTO journal(import_id, rel, state, dest, info) VALUES('empty', ?, ?, ?, ?)").run(id, state, JSON.stringify(files), info);
      return db;
    };
    fs.copyFileSync(lib, path.join(dir, 'library.restore.db'));
    const rdb = row(path.join(dir, 'library.restore.db'), 'theirs01', 'purging', ['photos/theirs01.jpg']);
    rdb.exec("INSERT INTO meta(key, value) VALUES('restoreMark', 'rstopped1') ON CONFLICT(key) DO UPDATE SET value = excluded.value");
    rdb.close();
    row(lib, 'mine0001', 'removing', ['photos/mine0001.jpg']).close();
    row(lib, 'mine0002', 'removing', ['photos/mine0002.jpg']).close();
    row(lib, 'mine0003', 'purging', ['pv/x/mine.jpg'], 'another-folder').close();
    fs.mkdirSync(path.join(dir, 'emptying'), { recursive: true });
    const aside = (id, text) => fs.writeFileSync(path.join(dir, 'emptying', `${id}-0`), text);
    aside('theirs01', 'not yours');
    aside('mine0001', 'back');
    aside('mine0002', 'one way');
    fs.writeFileSync(path.join(dir, 'photos', 'mine0002.jpg'), 'another'); // stored under its name meanwhile, as long, not the same
    fs.writeFileSync(path.join(dir, 'allmylife.json'), JSON.stringify({ ...D.savedFile(dir), libRestore: 'rstopped1' }));
    // Stopped once more in the middle of putting that library in place.
    await D.startServer(dir, { env: { ...NOW_REST, ALLMYLIFE_TEST_CRASH: 'swap-half' } }).then((x) => x.stop(), () => {});
    expect(!fs.existsSync(lib) && fs.existsSync(path.join(dir, 'library.restore.db')), 'the stop did not come between the two libraries');
    s = await D.startServer(dir, { env: NOW_REST });
    await I.client(s.port).ok('GET', '/check');
    const at = (...p) => (fs.existsSync(path.join(dir, ...p)) ? fs.readFileSync(path.join(dir, ...p), 'utf8') : null);
    expect(!fs.existsSync(path.join(dir, 'library.restore.db')), 'the restore was not finished at the start');
    eq([at('photos', 'mine0001.jpg'), at('emptying', 'mine0001-0'), at('emptying', 'mine0002-0'), at('photos', 'mine0002.jpg'), at('emptying', 'theirs01-0')], ['back', null, 'one way', 'another', 'not yours'], 'what was set aside, after the restore');
    const db = new DatabaseSync(lib, { readOnly: true });
    const left = db.prepare("SELECT rel FROM journal WHERE import_id = 'empty' ORDER BY rel").all().map((r) => r.rel);
    db.close();
    eq(left, ['mine0002', 'mine0003'], 'what still waits');
    // The browser version says so before it sends a backup's photos one by one.
    expect((await D.request(s.port, 'POST', '/api/library/restoring')).status === 200, 'the page can’t say it is putting a backup back');
    fs.writeFileSync(path.join(dir, 'photos', 'loose0003.jpg'), 'x');
    await refused('while the browser version puts a backup back');
  } finally {
    if (s) await s.stop();
    rm(dir);
    rm(tmp);
  }
}

module.exports = { adding, whileImporting, deleting, startingOver, platformAlbums, unshowable, unused, whileRestoring };
