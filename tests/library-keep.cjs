/*
 * Looking after the photo library (lib/keep-engine.cjs, lib/keep.cjs, server.js): the Photos and Videos folder moved,
 * its mirror backup, the full check, very large changes, and two backups restored at the same moment.
 * Made-up files and temp folders only.
 *   npm test -- --only pvmove       Photos and Videos moved: whole, resumable, cancelled, refused, its old copies, what goes wrong
 *   npm test -- --only pvkill       a kill at each step of a move, then continue or cancel: nothing lost, nothing twice
 *   npm test -- --only pvmirror     the mirror backup only adds, keeps good copies, says what is missing
 *   npm test -- --only pvbring      a restore on an empty profile, the pictures brought back from the mirror
 *   npm test -- --only pvcheck      the full check: changed, missing, unreadable, cancelled, and it changes nothing
 *   npm test -- --only pvprogress   100,000 pictures changed at once: how far it is, in numbers
 *   npm test -- --only pvsettings   the cards in Settings and Check library, pressed like a person (--shots <folder>: pictures)
 *   npm test -- --only pvtruth      what the backup file doesn't hold, the warning before optimizing, results that say what went wrong
 *   npm test -- --only pvways       photos from the first minute: the bar, the quiet line, the tour, the menu; photo days counted and named
 *   npm test -- --only pvsmall      what an import says it added, the number on a day layer's dashed line, the menu in a browser
 *   npm test -- --only restorepages two pages restore two backups at once: the one that lost says so
 *   npm test -- --only restoretwo   two windows restore two backups at once: neither is half-saved, and one is told
 */
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const D = require('./library-db.cjs');
const L = require('./library-import.cjs');
const F = require('../lib/pvfolder.cjs');
const { expect, waitFor, tmpDir, rm } = D;
const eq = (a, b, what) => expect(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)} instead of ${JSON.stringify(b)}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- two backups restored at the same moment ----------
async function restoreTwo() {
  const dir = D.seedDir('restoretwo');
  let s;
  try {
    s = await D.startServer(dir);
    const caption = () => D.readDb(dir).items.pa000001.caption;
    // Two backups' libraries: the same timeline, a caption of their own.
    const lib = async (words) => {
      await D.testOp(s.port, 'write', { by: 'bg', items: [{ id: 'pa000001', caption: words }] });
      const zip = (await D.request(s.port, 'GET', '/api/backup.zip')).buf;
      return D.zipFile(zip, 'library.db');
    };
    const [one, two] = [await lib('Backup one'), await lib('Backup two')];
    await D.testOp(s.port, 'write', { by: 'bg', items: [{ id: 'pa000001', caption: 'Now' }] });
    const upload = async (body) => JSON.parse((await D.request(s.port, 'PUT', '/api/library/restore', { body, headers: { 'Content-Type': 'application/octet-stream' } })).body);
    const was = D.savedFile(dir);
    const base = String(was.updatedAt ?? '');
    const restored = (r, title, at) => ({ ...was, title, updatedAt: at, libraryId: r.libraryId, libRestore: r.mark, libCommits: [] });
    const a = await upload(one);
    const b = await upload(two); // the second window, before the first has saved
    const ra = await D.putTimeline(s.port, restored(a, 'one', '2026-12-22T10:00:00.000Z'), base);
    expect(ra.status === 409 && /^Library/.test(ra.body), `the first window’s backup lost its library, and its timeline was saved without it: ${ra.status} ${ra.body}; the library says “${caption()}”`);
    eq([D.savedFile(dir).updatedAt ?? null, caption()], [was.updatedAt ?? null, 'Now'], 'after the refused save');
    // Forcing it (“Keep this window's version”) can't make up for the library either.
    expect((await D.putTimeline(s.port, restored(a, 'one', '2026-12-22T10:00:00.000Z'), base, { 'X-AllMyLife-Force': '1' })).status === 409, 'forcing it saved the timeline without its library');
    // The second window's goes in, whole; sent again (its answer got lost), it is still fine.
    const second = restored(b, 'two', '2026-12-22T10:01:00.000Z');
    const rb = await D.putTimeline(s.port, second, base);
    expect(rb.status === 200 && JSON.parse(rb.body).libSwapped, `the second window’s backup was refused: ${rb.status} ${rb.body}`);
    eq([D.savedFile(dir).title, caption()], ['two', 'Backup two'], 'the second backup');
    const again = await D.putTimeline(s.port, second, second.updatedAt);
    expect(again.status === 200, `the same save sent again was refused: ${again.status} ${again.body}`);
    // The second backup arriving at any moment of the first one's save: a timeline saved is one with its own library.
    for (let i = 0; i < 16; i++) {
      const x = await upload(one);
      const now = D.savedFile(dir).updatedAt;
      const saving = D.putTimeline(s.port, restored(x, 'one', `2026-12-22T10:02:${String(i).padStart(2, '0')}.000Z`), now);
      await sleep(i);
      const [r1] = await Promise.all([saving, upload(two)]);
      if (r1.status === 200) eq([D.savedFile(dir).title, caption()], ['one', 'Backup one'], `a backup that arrived ${i} ms into the save of another`);
      else expect(r1.status === 409, `round ${i} answered ${r1.status}`);
    }
    // Back to the second one, whole.
    const last = await upload(two);
    expect((await D.putTimeline(s.port, { ...second, libRestore: last.mark }, D.savedFile(dir).updatedAt)).status === 200, 'the second backup, once more');
    second.libRestore = last.mark;
    // Also after a start: the timeline on disk names a backup that went in long ago.
    await s.stop();
    s = await D.startServer(dir);
    expect((await D.putTimeline(s.port, second, second.updatedAt)).status === 200, 'after a start, the save that brought the backup was refused');
    expect((await D.putTimeline(s.port, restored(a, 'one', '2026-12-22T10:03:00.000Z'), second.updatedAt)).status === 409, 'after a start, the lost backup was saved');
  } finally {
    if (s) await s.stop();
    rm(dir);
  }
}

// ---------- the files looked after ----------
// A picture of its own, n bytes more than the archive's.
const picture = (root, n) => Buffer.concat([fs.readFileSync(path.join(root, 'Family/old.bmp')), crypto.randomBytes(n)]);
// An imported archive on a server of its own, and how the page drives lib/keep.cjs.
async function ready(name, { files = 0, env = {} } = {}) {
  const t = L.setting(name);
  const full = path.join(t.box, 'full.txt'); // while it is there: a full drive, or a slow one (electron/library-worker.cjs)
  if (files) {
    fs.mkdirSync(path.join(t.a.root, 'Many'));
    for (let i = 0; i < files; i++) fs.writeFileSync(path.join(t.a.root, 'Many', `clip ${i}.bmp`), picture(t.a.root, 60000 + i));
  }
  const o = { ...t, full, s: await D.startServer(t.dir, { env: { ALLMYLIFE_TEST_FULL: full, ...env } }) };
  o.use = () => {
    o.c = L.client(o.s.port);
    o.keep = (q = '') => o.c.ok('GET', `/keep${q}`);
    o.token = (dir) => o.c.offer({ dir });
    // (A yes names the folder it is about, as the page does.)
    o.post = async (what, body = {}) => {
      const about = what === '/old' ? 'old' : what === '/cancel' ? 'move' : null;
      return o.c.ok('POST', `/keep${what}`, about ? { id: ((await o.keep())[about] || {}).id, ...body } : body);
    };
    o.refused = async (what, body, words) => {
      const r = await o.c.api('POST', what, body);
      expect(r.status >= 400 && r.status < 500 && words.test(r.json.error), `POST ${what} answered ${r.status} ${JSON.stringify(r.json)} instead of ${words}`);
    };
    o.until = async (want, ms = 60000) => {
      let last;
      return waitFor(async () => {
        last = (await o.keep()).job;
        return [].concat(want).includes(last ? last.phase : null) && (last || { phase: null });
      }, `the job to be ${want}`, ms).catch((err) => { throw new Error(`${err.message}; it is ${JSON.stringify(last)} ${o.s.err().slice(0, 300)}`); });
    };
    o.at = (n, what) => waitFor(async () => { const { phase, done } = (await o.keep()).job || {}; return phase !== 'looking' && done >= n; }, what); // (looking counts files too)
  };
  o.use();
  await o.c.folder(t.pv);
  await o.c.plan(t.a.root);
  await o.c.run({});
  o.again = async (more = {}) => {
    await o.s.stop();
    o.s = await D.startServer(t.dir, { env: { ALLMYLIFE_TEST_FULL: full, ...env, ...more } });
    o.use();
  };
  o.finish = async () => {
    await o.s.stop();
    t.end();
  };
  return o;
}
const bytesOf = (dir) => Object.fromEntries(Object.entries(L.tree(dir, (r) => /^\.allmylife\/(folder|moving|mirror)\./.test(r))).map(([k, v]) => [k, v.split(':')[1]]));
const at = (root, rel) => path.join(root, ...rel.split('/'));
const clipsOf = (d) => Object.keys(L.tree(d)).filter((r) => r.endsWith('.bmp'));
const MARK = `${F.HOME}/folder.json`;

async function move() {
  const o = await ready('pvmove', { files: 30 });
  try {
    const { box, pv, dir } = o;
    fs.mkdirSync(path.join(pv, F.HOME, 'thumbs', 'aa'), { recursive: true });
    fs.writeFileSync(path.join(pv, F.HOME, 'thumbs', 'aa', 'small0aa.jpg'), 'small');
    fs.writeFileSync(path.join(pv, 'the person’s own note.txt'), 'kept');
    const before = L.tree(pv, (r) => r === MARK);
    // Where it can't go.
    const mk = (...p) => (fs.mkdirSync(path.join(box, ...p), { recursive: true }), path.join(box, ...p));
    const to = async (d) => ({ folder: await o.token(d) });
    await o.refused('/keep/move', await to(pv), /already in that folder/);
    await o.refused('/keep/move', await to(mk('Pictures', 'AllMyLife', 'Inside')), /one inside the other/);
    fs.rmdirSync(path.join(pv, 'Inside'));
    await o.refused('/keep/move', await to(path.join(dir, 'x')), /memories folder/);
    fs.writeFileSync(path.join(mk('Full', 'AllMyLife'), 'mine.txt'), 'x');
    await o.refused('/keep/move', await to(path.join(box, 'Full')), /already other files/);
    fs.writeFileSync(path.join(mk('Outer', 'AllMyLife', F.HOME), 'folder.json'), JSON.stringify({ id: 'someone', libraryId: 'else' }));
    await o.refused('/keep/move', await to(path.join(box, 'Outer')), /another AllMyLife library/);
    // The parent of the folder itself (it is in it), and a synced one, which only warns.
    await o.refused('/keep/move', await to(path.join(box, 'Pictures')), /already in that folder/);
    const cloud = await o.post('/look', { what: 'move', ...(await to(mk('OneDrive', 'Photos'))) });
    eq([cloud.cloud, cloud.problem], ['OneDrive', null], 'a synced folder');
    expect(!fs.readdirSync(path.join(box, 'OneDrive', 'Photos')).length, 'looking at a folder wrote in it');

    // Paused in the middle, the server started again, continued. Its path is far past 260 characters.
    const long = path.join(box, 'New drive', ...Array.from({ length: 5 }, (_, i) => `${i} ${'long '.repeat(11)}name`), 'Photos');
    fs.mkdirSync(long, { recursive: true });
    expect(long.length > 300, 'the long path is not long');
    fs.writeFileSync(o.full, 'slow:15');
    await o.post('/move', await to(long));
    await o.at(5, 'five files moved');
    // Nothing else long begins meanwhile, and nothing is deleted.
    await o.refused('/import/scan', { source: await o.c.offer({ paths: [o.a.root] }) }, /moving your photos/);
    await o.refused('/keep/check', {}, /moving your photos/);
    const some = L.library(dir).items[0];
    const e = await D.request(o.s.port, 'POST', '/api/library/empty', { body: JSON.stringify({ ids: [some.id] }) });
    expect(e.status === 409 && /moving your photos/.test(e.body), `emptying during a move answered ${e.status} ${e.body}`);
    await o.post('/stop');
    let j = await o.until('paused');
    expect(j.why === 'you' && j.kind === 'move', `pausing says ${JSON.stringify(j)}`);
    eq(L.tree(pv, (r) => r === MARK), before, 'the old folder after pausing');
    eq((await o.c.ok('GET', '/folder')).dir, pv, 'the folder after pausing');
    await o.again();
    j = (await o.keep()).job;
    eq([j.phase, j.why], ['paused', 'closed'], 'after a start');
    // A file copied already that goes away meanwhile without having been deleted in AllMyLife (a failing drive) stays
    // in the new folder; one that comes is brought.
    const gone = Object.keys(L.tree(long)).find((n) => n.startsWith('Photos Archive/'));
    const was = fs.readFileSync(at(pv, gone));
    const when = fs.statSync(at(pv, gone));
    fs.rmSync(at(pv, gone));
    fs.writeFileSync(at(pv, 'Photos Archive/Many/come later.bmp'), 'later');
    await o.post('/continue');
    j = await o.until(['done', 'paused']);
    expect(j.phase === 'done', `the move ended ${JSON.stringify(j)}`);
    expect(fs.existsSync(at(long, gone)), 'the only copy left of a file was deleted');
    for (const d of [pv, long]) {
      fs.writeFileSync(at(d, gone), was);
      fs.utimesSync(at(d, gone), when.atime, when.mtime);
    }
    const now = L.tree(long, (r) => r === MARK);
    for (const k of Object.keys(before)) eq((now[k] || '').split(':')[1], before[k].split(':')[1], `${k} in the new folder`);
    expect(now['Photos Archive/Many/come later.bmp'], 'a file that came during the move was left behind');
    eq(Object.keys(now).length, Object.keys(before).length + 1, 'the files in the new folder');
    fs.rmSync(at(long, 'Photos Archive/Many/come later.bmp'));
    fs.rmSync(at(long, 'the person’s own note.txt'));
    L.whole(dir, long, 'after the move');
    const f = await o.c.ok('GET', '/folder');
    eq([f.state, f.dir], ['ok', long], 'the folder now');
    expect(!fs.existsSync(path.join(long, F.HOME, 'moving.json')) && !fs.existsSync(path.join(long, F.HOME, 'moving.log')), 'the move left its notes');
    const url = `/pv/${some.file.slice(3).split('/').map(encodeURIComponent).join('/')}`;
    eq((await D.request(o.s.port, 'GET', url)).status, 200, 'a picture from the new folder');

    // The old folder: untouched until the person says so; then only what the new one holds goes.
    const k = await o.keep();
    eq([k.old.dir, k.old.there], [pv, true], 'the old folder');
    eq(Object.keys(L.tree(pv, (r) => r === MARK)).length, Object.keys(before).length + 1, 'the old folder’s files after the move');
    await o.again();
    expect((await o.keep()).old, 'the question about the old folder was forgotten');
    fs.writeFileSync(at(pv, 'Photos Archive/Many/clip 1.bmp'), 'edited in the old folder');
    fs.writeFileSync(at(long, 'Photos Archive/Many/clip 2.bmp'), 'damaged in the new one');
    // A yes given for another folder (another window went on meanwhile) deletes nothing.
    await o.refused('/keep/old', { id: 'another', remove: true }, /changed in another window/);
    await o.refused('/keep/old', { remove: true }, /changed in another window/);
    await o.post('/old', { remove: true });
    j = await o.until('done');
    eq([j.kind, j.result.kept], ['clear', 4], 'deleting the old copies'); // 1, 2, the note, "come later"
    eq(Object.keys(L.tree(pv)).sort(), [MARK, 'Photos Archive/Many/clip 1.bmp', 'Photos Archive/Many/clip 2.bmp', 'Photos Archive/Many/come later.bmp', 'the person’s own note.txt'].sort(), 'what is left of the old folder');
    eq((await o.keep()).old, null, 'the old folder afterwards');
    const two = fs.statSync(at(pv, 'Photos Archive/Many/clip 2.bmp'));
    fs.copyFileSync(at(pv, 'Photos Archive/Many/clip 2.bmp'), at(long, 'Photos Archive/Many/clip 2.bmp'));
    fs.utimesSync(at(long, 'Photos Archive/Many/clip 2.bmp'), two.atime, two.mtime);

    // A full drive pauses it, and cancelling takes away only what the move made.
    const other = mk('Third');
    fs.writeFileSync(o.full, 'tmp:12');
    // Two windows ask at once: one move begins.
    const [folder1, folder2] = [await to(other), await to(mk('Fourth'))];
    const both = await Promise.all([o.c.api('POST', '/keep/move', folder1), o.c.api('POST', '/keep/move', folder2)]);
    eq(both.map((x) => x.status).sort(), [200, 409], 'two moves at once');
    if (both[0].status !== 200) {
      await o.until('paused');
      await o.post('/cancel');
      await waitFor(async () => !(await o.keep()).move, 'the other move to be cancelled');
      fs.writeFileSync(o.full, 'tmp:12');
      await o.post('/move', await to(other));
    }
    j = await o.until('paused');
    eq(j.why, 'full', 'a full drive');
    expect(!Object.keys(L.tree(other)).some((n) => n.endsWith(F.TMP_END)), 'a half-written copy was left');
    fs.writeFileSync(at(other, 'the person’s.txt'), 'theirs');
    const madeOne = Object.keys(L.tree(other)).find((n) => n.startsWith('Photos Archive/'));
    fs.writeFileSync(at(other, madeOne), 'changed by the person');
    // Another file with the very size and date of the move's own; and a log somebody wrote into.
    const twin = Object.keys(L.tree(other)).filter((n) => n.startsWith('Photos Archive/')).find((n) => n !== madeOne);
    const st = fs.statSync(at(other, twin));
    fs.writeFileSync(at(other, twin), Buffer.alloc(st.size, 7));
    fs.utimesSync(at(other, twin), st.atime, st.mtime);
    const outside = path.join(box, 'outside.txt');
    fs.writeFileSync(outside, 'not in the folder');
    const theirs = fs.statSync(at(other, 'the person’s.txt'));
    const logged = (rel, file, more) => `${JSON.stringify({ rel, size: file.size, mtime: file.mtimeMs, ctime: file.ctimeMs, birth: file.birthtimeMs, fp: 'x', ...more })}\n`;
    const moveId = (await o.keep()).move.id;
    fs.appendFileSync(path.join(other, F.HOME, 'moving.log'), logged('../outside.txt', fs.statSync(outside), { move: moveId }) + logged('the person’s.txt', theirs, { move: 'another' }));
    fs.rmSync(o.full);
    await o.refused('/keep/cancel', { id: 'another' }, /changed in another window/);
    await o.post('/continue');
    j = await o.until(['done', 'paused']);
    eq([j.why, j.result.names.map((x) => x.rel).sort()], ['different', [madeOne, twin].sort()], 'files that were changed in the new folder');
    // Files an emptying left aside go back only in this folder: the move waits for that.
    await o.s.stop();
    const { DatabaseSync } = require('node:sqlite');
    const raw = (sql, ...a) => {
      const d = new DatabaseSync(path.join(dir, 'library.db'));
      d.prepare(sql).run(...a);
      d.close();
    };
    const home = F.readMark(long).id;
    fs.renameSync(path.join(long, F.HOME, 'folder.json'), path.join(long, F.HOME, 'away.json')); // (away at the start, so it isn't settled then)
    raw("INSERT INTO journal(import_id, rel, state, dest, info) VALUES('empty', 'p-x', 'aside', '[\"pv/none.jpg\"]', ?)", home);
    o.s = await D.startServer(dir, { env: { ALLMYLIFE_TEST_FULL: o.full } });
    o.use();
    await waitFor(async () => (await o.keep()).move, 'the start');
    fs.renameSync(path.join(long, F.HOME, 'away.json'), path.join(long, F.HOME, 'folder.json'));
    await o.refused('/keep/continue', {}, /still finishing deleting/);
    await o.s.stop();
    raw("DELETE FROM journal WHERE import_id = 'empty'");
    await o.again();
    await o.post('/cancel');
    await waitFor(async () => !(await o.keep()).move, 'the move to be cancelled');
    eq(Object.keys(L.tree(other)).sort(), [madeOne, twin, 'the person’s.txt'].sort(), 'what cancelling left in the new folder');
    eq(fs.readFileSync(outside, 'utf8'), 'not in the folder', 'a file outside it');
    L.whole(dir, long, 'after cancelling');

    // Its drive unplugged in the middle: it pauses, writes nothing there, and goes on.
    const usb = mk('Usb');
    const hide = (d, name) => fs.renameSync(path.join(d, F.HOME, name), path.join(d, F.HOME, 'away.txt'));
    const back = (d, name) => fs.renameSync(path.join(d, F.HOME, 'away.txt'), path.join(d, F.HOME, name));
    fs.writeFileSync(o.full, 'slow:15');
    await o.post('/move', await to(usb));
    await o.at(4, 'four files moved');
    hide(usb, 'moving.json');
    j = await o.until('paused');
    eq(j.why, 'target-gone', 'the new drive unplugged');
    const n = Object.keys(L.tree(usb)).length;
    expect(n < 20, `${n} files were written after the drive was unplugged`);
    await o.post('/continue');
    eq((await o.until('paused')).why, 'target-gone', 'continuing without the drive');
    eq(Object.keys(L.tree(usb)).length, n, 'files written on a drive that isn’t the one');
    back(usb, 'moving.json');
    // The source unplugged: what can't be seen isn't "deleted".
    hide(long, 'folder.json');
    await o.post('/continue');
    eq((await o.until('paused')).why, 'source-gone', 'the old drive unplugged');
    eq(Object.keys(L.tree(usb)).length, n, 'copies made while the old drive was away');
    back(long, 'folder.json');
    // A picture added to a memory while it copies is in the new folder too.
    await o.post('/continue');
    await o.until('copying');
    const mine = Buffer.concat([fs.readFileSync(at(o.a.root, 'Family/dated.png')), Buffer.from('added meanwhile')]);
    const add = await D.request(o.s.port, 'PUT', `/api/library/added?name=${encodeURIComponent('added.png')}`, { body: mine, headers: { 'Content-Type': 'image/png' } });
    expect(add.status === 200, `adding a picture during a move answered ${add.status} ${add.body}`);
    fs.rmSync(o.full);
    j = await o.until(['done', 'paused']);
    expect(j.phase === 'done', `the second move ended ${JSON.stringify(j)}`);
    const added = JSON.parse(add.body).item.file.slice(3);
    expect(fs.existsSync(at(usb, added)) && fs.readFileSync(at(usb, added)).equals(mine), 'a picture added during the move is not in the new folder');
    await o.post('/old', { remove: false });
    expect(!(await o.keep()).old && fs.existsSync(at(long, 'Photos Archive/Many/clip 3.bmp')), 'keeping the old copies did not keep them');
    // Back to the folder it left: its copies are compared, not made again. A different file there is never written over.
    fs.writeFileSync(at(long, 'Photos Archive/Many/clip 5.bmp'), 'something else');
    await o.post('/move', await to(long));
    j = await o.until(['done', 'paused']);
    eq([j.phase, j.why, j.result.different], ['paused', 'different', 1], 'a different file in the way');
    eq(fs.readFileSync(at(long, 'Photos Archive/Many/clip 5.bmp'), 'utf8'), 'something else', 'the file in the way');
    fs.rmSync(at(long, 'Photos Archive/Many/clip 5.bmp'));
    // A picture still on its way in when everything is copied: the switch waits for it, and it comes along.
    const slow = Buffer.concat([mine, Buffer.from('slowly')]);
    const sent = new Promise((ok, no) => {
      const req = http.request({ host: '127.0.0.1', port: o.s.port, method: 'PUT', path: '/api/library/added?name=slow.png', headers: { Host: `localhost:${o.s.port}`, 'Content-Type': 'image/png', 'Content-Length': slow.length } }, (res) => {
        let text = '';
        res.on('data', (x) => (text += x));
        res.on('end', () => ok({ status: res.statusCode, text }));
      });
      req.on('error', no);
      req.write(slow.subarray(0, 40));
      sleep(6000).then(() => req.end(slow.subarray(40)));
    }).catch((err) => ({ status: 0, text: err.message }));
    await waitFor(() => fs.readdirSync(at(usb, `${F.HOME}/adding`)).length > 0, 'the picture on its way');
    await o.post('/continue');
    await sleep(4000);
    eq([(await o.c.ok('GET', '/folder')).dir, (await o.keep()).job.phase !== 'done'], [usb, true], 'the folder while a picture is on its way in');
    const late = await sent;
    expect(late.status === 200, `the picture on its way in answered ${late.status} ${late.text}`);
    j = await o.until(['done', 'paused']);
    expect(fs.existsSync(at(long, JSON.parse(late.text).item.file.slice(3))), 'the picture on its way in was left in the old folder');
    expect(j.phase === 'done' && j.result.files > 30, `going back ended ${JSON.stringify(j)}`);
    eq((await o.c.ok('GET', '/folder')).dir, long, 'the folder after going back');
    expect(!o.s.err(), `the server reported: ${o.s.err().slice(0, 400)}`);
    // Not enough room: said before anything is copied, with how much is missing.
    const freeOn = F.freeOn;
    const E = require('../lib/keep-engine.cjs').createKeeper({ db: async () => null });
    const small = mk('Small');
    F.writeMark(small, { id: 'small', libraryId: 'x' });
    try {
      F.freeOn = async () => 1000;
      const r = await E.move({ from: { dir: long, id: F.readMark(long).id, mark: 'folder.json' }, to: { dir: small, id: 'small', mark: 'folder.json' } });
      eq([r.state, r.why, r.free, r.need > 1000, Object.keys(L.tree(small))], ['stopped', 'full', 1000, true, [MARK]], 'a drive that is too small');
    } finally {
      F.freeOn = freeOn;
    }
    // The old drive changed for another, with the same files, while its copies are being deleted: nothing more goes.
    const [older, newer] = [mk('Was'), mk('Is')];
    for (const [d, id] of [[older, 'was'], [newer, 'is']]) {
      F.writeMark(d, { id, libraryId: 'x' });
      for (const n of [1, 2, 3, 4]) fs.writeFileSync(path.join(d, `${n}.jpg`), `picture ${n}`);
    }
    for (const swapped of [older, newer]) {
      let n = 0;
      const K = require('../lib/keep-engine.cjs').createKeeper({ db: async () => null, crash: (step) => step === 'delete' && ++n === 2 && F.writeMark(swapped, { id: 'another drive', libraryId: 'x' }) });
      const left = Object.keys(L.tree(older)).length;
      const r = await K.clear({ old: { dir: older, id: 'was', mark: 'folder.json' }, now: { dir: newer, id: 'is', mark: 'folder.json' } });
      eq([r.state, r.why, left - Object.keys(L.tree(older)).length], ['stopped', swapped === older ? 'source-gone' : 'target-gone', 1], 'files deleted when a drive was changed for another');
      F.writeMark(older, { id: 'was', libraryId: 'x' });
      fs.writeFileSync(path.join(older, '1.jpg'), 'picture 1');
    }
    // One that changes after it was compared stays, on both sides.
    for (const d of [older, newer]) {
      F.writeMark(d, { id: d === older ? 'was' : 'is', libraryId: 'x' });
      for (const k of [1, 2]) fs.writeFileSync(path.join(d, `${k}.jpg`), `picture ${k}`);
    }
    const edits = require('../lib/keep-engine.cjs').createKeeper({ db: async () => null, crash: (step) => step === 'delete' && fs.writeFileSync(path.join(newer, '1.jpg'), 'edited 1!') });
    await edits.clear({ old: { dir: older, id: 'was', mark: 'folder.json' }, now: { dir: newer, id: 'is', mark: 'folder.json' } });
    expect(fs.existsSync(path.join(older, '1.jpg')), 'the last good copy went, though the new one changed after it was compared');
    // One that comes into the old folder meanwhile stays, and is counted.
    fs.writeFileSync(path.join(newer, '1.jpg'), 'picture 1');
    const adds = require('../lib/keep-engine.cjs').createKeeper({ db: async () => null, crash: (step) => step === 'delete' && fs.writeFileSync(path.join(older, 'late.jpg'), 'put there late') });
    const r2 = await adds.clear({ old: { dir: older, id: 'was', mark: 'folder.json' }, now: { dir: newer, id: 'is', mark: 'folder.json' } });
    eq([r2.state, r2.kept, r2.names, Object.keys(L.tree(older))], ['done', 1, [{ rel: 'late.jpg', why: 'new' }], [MARK, 'late.jpg']], 'a file put in the old folder while its copies were being deleted');
    // One saved again under a name that was deleted: it is still there, so it is counted, and AllMyLife's notes stay with it.
    fs.rmSync(path.join(older, 'late.jpg'));
    for (const n of [1, 2]) fs.writeFileSync(path.join(older, `${n}.jpg`), `picture ${n}`);
    fs.writeFileSync(path.join(newer, '2.jpg'), 'picture 2');
    let nth = 0;
    const saves = require('../lib/keep-engine.cjs').createKeeper({ db: async () => null, crash: (step) => step === 'delete' && ++nth === 2 && fs.writeFileSync(path.join(older, '1.jpg'), 'saved again') });
    const r3 = await saves.clear({ old: { dir: older, id: 'was', mark: 'folder.json' }, now: { dir: newer, id: 'is', mark: 'folder.json' } });
    eq([r3.state, r3.deleted, r3.kept, r3.names, Object.keys(L.tree(older))], ['done', 2, 1, [{ rel: '1.jpg', why: 'new' }], [MARK, '1.jpg']], 'a file saved again under a name that was deleted');
    // One that couldn't go, and that the person has deleted by the end: nothing is left, and nothing is said to be.
    fs.writeFileSync(path.join(older, '1.jpg'), 'another picture');
    fs.writeFileSync(path.join(older, '2.jpg'), 'picture 2');
    const tidies = require('../lib/keep-engine.cjs').createKeeper({ db: async () => null, crash: (step) => step === 'delete' && fs.rmSync(path.join(older, '1.jpg'), { force: true }) });
    const r4 = await tidies.clear({ old: { dir: older, id: 'was', mark: 'folder.json' }, now: { dir: newer, id: 'is', mark: 'folder.json' } });
    eq([r4.state, r4.kept, fs.existsSync(older)], ['done', 0, false], 'a file the person deleted meanwhile');
    // Saved over in the last moment, once everything was compared: while AllMyLife reads whose folder it is, right before the
    // deleting. (Both when old copies go and when a move is cancelled.)
    const promises = fs.promises;
    const readMark = promises.readFile;
    const lateSave = async (mark, file, from, job) => {
      let armed = false;
      let saved = false;
      promises.readFile = async (f, ...a) => {
        const out = await readMark.call(promises, f, ...a);
        if (armed && !saved && String(f) === mark) (saved = true), fs.writeFileSync(file, 'saved in the last moment');
        return out;
      };
      try {
        await job((step) => step === from && (armed = true));
      } finally {
        promises.readFile = readMark;
      }
      expect(saved && fs.readFileSync(file, 'utf8') === 'saved in the last moment', `${file} was ${saved ? 'saved over, and deleted' : 'never saved over, so this shows nothing'}`);
    };
    {
      const [x, y] = [mk('Last was'), mk('Last is')];
      for (const [d, id] of [[x, 'was'], [y, 'is']]) (F.writeMark(d, { id, libraryId: 'x' }), fs.writeFileSync(path.join(d, 'one.jpg'), 'the picture one'));
      await lateSave(path.join(y, F.HOME, 'folder.json'), path.join(x, 'one.jpg'), 'delete', async (crash) => {
        const r = await require('../lib/keep-engine.cjs').createKeeper({ db: async () => null, crash }).clear({ old: { dir: x, id: 'was', mark: 'folder.json' }, now: { dir: y, id: 'is', mark: 'folder.json' } });
        eq([r.deleted, r.kept], [0, 1], 'an old copy saved over in the last moment');
      });
      const [a, b] = [mk('Last from'), mk('Last to')];
      F.writeMark(a, { id: 'a', libraryId: 'x' });
      F.writeMark(b, { id: 'zlast', libraryId: 'x' });
      fs.writeFileSync(path.join(a, 'one.jpg'), 'the picture one');
      const both = { from: { dir: a, id: 'a', mark: 'folder.json' }, to: { dir: b, id: 'zlast', key: 'k', mark: 'folder.json' } };
      await require('../lib/keep-engine.cjs').createKeeper({ db: async () => null }).move(both);
      await lateSave(path.join(b, F.HOME, 'folder.json'), path.join(b, 'one.jpg'), 'read', async (crash) => {
        const r = await require('../lib/keep-engine.cjs').createKeeper({ db: async () => null, crash }).undoMove(both);
        eq([r.removed, r.names], [0, [{ rel: 'one.jpg' }]], 'a copy saved over in the last moment of cancelling');
      });
    }
    // What a move does with its own copies when the old folder changes under it.
    const [a1, b1] = [mk('From'), mk('To')];
    F.writeMark(a1, { id: 'a', libraryId: 'x' });
    F.writeMark(b1, { id: 'b', libraryId: 'x' });
    const words = (d, k) => fs.readFileSync(path.join(d, k), 'utf8');
    for (const k of ['lost', 'deleted', 'cut', 'same', 'edited', 'rotten']) fs.writeFileSync(path.join(a1, `${k}.jpg`), `the picture ${k}`);
    // A sidecar cut short, and a picture that was edited when it was copied and put back since: both versions stay.
    fs.mkdirSync(path.join(a1, F.HOME, 'sidecars'));
    fs.writeFileSync(path.join(a1, F.HOME, 'sidecars', 'one.xmp'), 'the whole sidecar');
    fs.writeFileSync(path.join(a1, 'back.jpg'), 'an edited picture');
    let onRead = null;
    const M = require('../lib/keep-engine.cjs').createKeeper({
      crash: (step, file) => step === 'read' && onRead && onRead(file),
      db: async (op, { file }) => (op === 'keepGone' ? file === 'pv/deleted.jpg' : op === 'keepPrint' ? crypto.createHash('sha256').update(`the picture ${path.basename(file, '.jpg')}`).digest('hex') : null),
    });
    const sides = { from: { dir: a1, id: 'a', mark: 'folder.json' }, to: { dir: b1, id: 'b', key: 'k', mark: 'folder.json' } };
    eq((await M.move(sides)).state, 'done', 'the first look');
    for (const k of ['lost', 'deleted']) fs.rmSync(path.join(a1, `${k}.jpg`));
    fs.writeFileSync(path.join(a1, 'cut.jpg'), 'the pic');
    fs.writeFileSync(path.join(a1, F.HOME, 'sidecars', 'one.xmp'), 'the wh');
    fs.writeFileSync(path.join(a1, 'back.jpg'), 'the picture back');
    eq((await M.move({ ...sides, final: true })).state, 'done', 'the last look');
    const pictures = () => Object.keys(L.tree(b1)).filter((k) => k.endsWith('.jpg')).sort();
    eq([pictures(), words(b1, 'cut (older copy).jpg'), words(b1, 'cut.jpg')], [['back (older copy).jpg', 'back.jpg', 'cut (older copy).jpg', 'cut.jpg', 'edited.jpg', 'lost.jpg', 'rotten.jpg', 'same.jpg'], 'the picture cut', 'the pic'], 'the new folder after the last look');
    eq([words(b1, 'back (older copy).jpg'), words(b1, `${F.HOME}/sidecars/one (older copy).xmp`)], ['an edited picture', 'the whole sidecar'], 'the versions set aside');
    // Saved by another program that puts a new file in the place of the old one, while that is being copied or right after:
    // no switch to the version before. The next look brings it.
    for (const when of ['while', 'after']) {
      const [x, y] = [mk(`Saved ${when}`), mk(`Saved ${when} to`)];
      F.writeMark(x, { id: 'a', libraryId: 'x' });
      F.writeMark(y, { id: 'y', libraryId: 'x' });
      for (const k of ['one', 'two']) fs.writeFileSync(path.join(x, `${k}.txt`), `the letter ${k}`);
      const st1 = fs.statSync(path.join(x, 'one.txt'));
      let n = 0;
      const save = () => {
        fs.writeFileSync(path.join(x, 'one.tmp'), 'the LETTER one'); // (as long and as old as the one before)
        fs.utimesSync(path.join(x, 'one.tmp'), st1.atime, st1.mtime);
        fs.renameSync(path.join(x, 'one.txt'), path.join(box, `was ${when}.txt`)); // (as Word does it: the old one out of the way first)
        fs.renameSync(path.join(x, 'one.tmp'), path.join(x, 'one.txt'));
      };
      const S1 = require('../lib/keep-engine.cjs').createKeeper({ db: async () => null, crash: (step) => step === (when === 'while' ? 'tmp' : 'placed') && ++n === (when === 'while' ? 1 : 2) && save() });
      const both1 = { from: { dir: x, id: 'a', mark: 'folder.json' }, to: { dir: y, id: 'y', key: 'k', mark: 'folder.json' }, final: true };
      const r1 = await S1.move(both1);
      eq([r1.state, r1.why, r1.names], ['stopped', 'failed', [{ rel: 'one.txt', why: 'changed' }]], `a file saved ${when} it was copied`);
      eq([(await S1.move(both1)).state, words(y, 'one.txt')], ['done', 'the LETTER one'], `the next look, after a file was saved ${when} it was copied`);
    }
    // Cancelled: what may be the only copy stays, and so does one that is saved over while it is being compared.
    const old1 = fs.statSync(path.join(b1, 'edited.jpg'));
    await sleep(40); // (a drive's clock ticks every 15 ms or so)
    fs.writeFileSync(path.join(b1, 'edited.jpg'), 'the picture edited');
    fs.utimesSync(path.join(b1, 'edited.jpg'), old1.atime, old1.mtime);
    // (By the file, not by a count of reads: how many come before it differs from run to run.)
    let reads = 0;
    onRead = (file) => path.basename(file) === 'edited.jpg' && ++reads === 1 && fs.writeFileSync(path.join(b1, 'edited.jpg'), 'saved by the person meanwhile');
    // Damaged in the old folder, with its size and date the same: the copy is the good one.
    const old2 = fs.statSync(path.join(a1, 'rotten.jpg'));
    fs.writeFileSync(path.join(a1, 'rotten.jpg'), 'the pictXre rotten');
    fs.utimesSync(path.join(a1, 'rotten.jpg'), old2.atime, old2.mtime);
    const undone = await M.undoMove(sides);
    eq([undone.state, undone.names.map((x) => x.rel).sort(), pictures(), words(b1, 'edited.jpg')], ['done', [`${F.HOME}/sidecars/one (older copy).xmp`, 'back (older copy).jpg', 'cut (older copy).jpg', 'edited.jpg', 'lost.jpg', 'rotten.jpg'], ['back (older copy).jpg', 'cut (older copy).jpg', 'edited.jpg', 'lost.jpg', 'rotten.jpg'], 'saved by the person meanwhile'], 'after cancelling');
    // Saved over at any moment of cancelling: what the person saved stays.
    onRead = null;
    for (let n = 1; n <= 8; n++) {
      const [x, y] = [mk(`From ${n}`), mk(`To ${n}`)];
      F.writeMark(x, { id: 'a', libraryId: 'x' });
      F.writeMark(y, { id: `y${n}`, libraryId: 'x' });
      fs.writeFileSync(path.join(x, 'one.jpg'), 'the picture one');
      const both2 = { from: { dir: x, id: 'a', mark: 'folder.json' }, to: { dir: y, id: `y${n}`, key: 'k', mark: 'folder.json' } };
      await M.move(both2);
      const s1 = fs.statSync(path.join(y, 'one.jpg'));
      await sleep(40); // (a drive's clock ticks every 15 ms or so)
      fs.writeFileSync(path.join(y, 'one.jpg'), 'the picture one'); // (the drive's dates differ now, so its inside is read)
      fs.utimesSync(path.join(y, 'one.jpg'), s1.atime, s1.mtime);
      let k = 0;
      onRead = () => ++k === n && fs.writeFileSync(path.join(y, 'one.jpg'), 'saved meanwhile');
      const end = await M.undoMove(both2);
      onRead = null;
      expect(k < n || end.names.some((y2) => y2.rel === 'one.jpg'), `a file saved at read ${n} of cancelling stayed, and nothing says so`);
      expect(k < n || (fs.existsSync(path.join(y, 'one.jpg')) && words(y, 'one.jpg') === 'saved meanwhile'), `a file saved at read ${n} of cancelling was deleted`);
    }
    // The original deleted, or saved over, at any of those moments: the copy may be the only good one, and stays.
    for (const how of ['deleted', 'saved over']) for (let n = 1; n <= 5; n++) {
      const [x, y] = [mk(`Of ${how} ${n}`), mk(`For ${how} ${n}`)];
      F.writeMark(x, { id: 'a', libraryId: 'x' });
      F.writeMark(y, { id: `z${how}${n}`, libraryId: 'x' });
      fs.writeFileSync(path.join(x, 'one.jpg'), 'the picture one');
      const both3 = { from: { dir: x, id: 'a', mark: 'folder.json' }, to: { dir: y, id: `z${how}${n}`, key: 'k', mark: 'folder.json' } };
      await M.move(both3);
      const s2 = fs.statSync(path.join(y, 'one.jpg'));
      await sleep(40);
      fs.utimesSync(path.join(y, 'one.jpg'), s2.atime, s2.mtime); // (touched since, so its inside is read, twice)
      let k = 0;
      onRead = () => ++k === n && (how === 'deleted' ? fs.rmSync(path.join(x, 'one.jpg')) : fs.writeFileSync(path.join(x, 'one.jpg'), 'another picture'));
      const end = await M.undoMove(both3);
      onRead = null;
      expect(k >= n, `cancelling read only ${k} times, so this proves nothing`);
      expect((end.names.some((y2) => y2.rel === 'one.jpg') && fs.existsSync(path.join(y, 'one.jpg')) && words(y, 'one.jpg') === 'the picture one'), `the original was ${how} at read ${n} of cancelling, and its copy went, or nothing says it stayed`);
    }
    // A folder that isn't there is never begun by the switch.
    let made = true;
    try {
      F.writeMark(path.join(box, 'Nowhere'), { id: 'x', libraryId: 'x' }, { make: false });
    } catch {
      made = false;
    }
    eq([made, fs.existsSync(path.join(box, 'Nowhere'))], [false, false], 'a folder that is not there');
  } finally {
    await o.finish();
  }
}

// A kill (the server and the work at once) at each step of a move: then it goes on, or is cancelled.
async function kills() {
  for (const [step, cancel] of [['keep-tmp:6', false], ['keep-reserved:3', true], ['keep-copied:4', true], ['keep-linked:5', false], ['keep-placed:7', true], ['keep-reserved:3', false]]) {
    const o = await ready('pvkill', { files: 8 });
    try {
      const { pv, dir, box } = o;
      const before = bytesOf(pv);
      const to = path.join(box, 'New');
      fs.mkdirSync(to);
      await o.again({ ALLMYLIFE_TEST_CRASH: step, ...(step.includes('reserved') ? { ALLMYLIFE_TEST_NO_LINKS: '1' } : {}) });
      await o.post('/move', { folder: await o.token(to) }).catch(() => {});
      await Promise.race([o.s.dead, sleep(30000).then(() => { throw new Error(`${step}: it was not killed`); })]);
      eq(bytesOf(pv), before, `${step}: the folder after the kill`);
      await o.again();
      eq((await o.keep()).job.phase, 'paused', `${step}: after the kill`);
      L.whole(dir, pv, step);
      if (cancel) {
        await o.post('/cancel');
        await waitFor(async () => !(await o.keep()).move, 'the move to be cancelled');
        eq(Object.keys(L.tree(to)), [], `${step}: what cancelling left`);
        L.whole(dir, pv, `${step}, cancelled`);
      } else {
        await o.post('/continue');
        const j = await o.until(['done', 'paused']);
        expect(j.phase === 'done', `${step}: it ended ${JSON.stringify(j)}`);
        L.whole(dir, to, `${step}, moved`);
        eq(bytesOf(to), before, `${step}: the new folder`);
        eq(bytesOf(pv), before, `${step}: the old folder`);
      }
    } finally {
      await o.finish();
    }
  }
}

async function mirror() {
  const o = await ready('pvmirror', { files: 12 });
  try {
    const { pv, box, dir } = o;
    fs.mkdirSync(path.join(pv, F.HOME, 'thumbs', 'aa'), { recursive: true });
    fs.writeFileSync(path.join(pv, F.HOME, 'thumbs', 'aa', 'small0aa.jpg'), 'small');
    const drive = path.join(box, 'Backup drive');
    fs.mkdirSync(drive);
    fs.writeFileSync(path.join(drive, 'something.txt'), 'theirs');
    await o.refused('/keep/mirror', { folder: await o.token(pv) }, /one inside the other/);
    const look = await o.post('/look', { what: 'mirror', folder: await o.token(drive) });
    const to = path.join(drive, 'AllMyLife backup');
    eq([look.dir, look.sameDrive, look.problem], [to, true, null], 'the look at the backup drive');
    await o.post('/mirror', { folder: await o.token(drive) });
    let j = await o.until(['done', 'stopped']);
    expect(j.phase === 'done' && j.result.failed === 0, `the backup ended ${JSON.stringify(j)}`);
    const all = bytesOf(pv);
    const kept = bytesOf(to);
    expect(!Object.keys(kept).some((k) => k.includes('/thumbs/')) && Object.keys(kept).some((k) => k.startsWith(`${F.HOME}/meta/`)), 'the backup holds small pictures, or not the details');
    eq(kept, Object.fromEntries(Object.entries(all).filter(([k]) => !k.includes('/thumbs/'))), 'the backup');
    let m = (await o.keep('?compare=1')).mirror;
    expect(m.at && m.there && m.since === 0, `the backup says ${JSON.stringify(m)}`);
    m = await waitFor(async () => {
      const x = (await o.keep()).mirror;
      return x.missing && x;
    }, 'what is missing');
    eq(m.missing.files, 0, 'missing after a backup');

    // More pictures come; one is deleted here; the backup's copy of one is damaged, another is damaged here.
    const more = path.join(box, 'More');
    fs.mkdirSync(more);
    for (let i = 0; i < 3; i++) fs.writeFileSync(path.join(more, `new ${i}.bmp`), picture(o.a.root, 5000 + i));
    await o.c.plan(more);
    await o.c.run({});
    m = (await o.keep()).mirror;
    eq(m.since, 3, 'added since the backup');
    fs.rmSync(at(pv, 'Photos Archive/Many/clip 0.bmp'));
    const good1 = fs.readFileSync(at(pv, 'Photos Archive/Many/clip 1.bmp'));
    const good2 = fs.readFileSync(at(pv, 'Photos Archive/Many/clip 2.bmp'));
    fs.writeFileSync(at(to, 'Photos Archive/Many/clip 1.bmp'), 'damaged in the backup');
    fs.writeFileSync(at(pv, 'Photos Archive/Many/clip 2.bmp'), 'damaged here');
    // Unplugged: it says so, still knows what is missing, and writes nothing.
    fs.renameSync(drive, `${drive} away`);
    await sleep(4100); // (whether it is there is looked at every 4 s)
    m = (await o.keep()).mirror;
    eq([m.there, m.since], [false, 3], 'the backup drive unplugged');
    await o.refused('/keep/mirror/run', {}, /can’t be reached/);
    expect(!fs.existsSync(drive), 'an empty folder was made where the backup should be');
    fs.renameSync(`${drive} away`, drive);
    // Stopped half-way (a full drive), then again.
    fs.writeFileSync(o.full, 'tmp:2');
    await o.post('/mirror/run');
    j = await o.until(['done', 'stopped']);
    eq([j.phase, j.why], ['stopped', 'full'], 'a full backup drive');
    eq((await o.keep()).mirror.last.why, 'full', 'what is remembered of it');
    fs.rmSync(o.full);
    await o.post('/mirror/run');
    j = await o.until(['done', 'stopped']);
    eq([j.phase, j.result.changed, j.result.changedNames.map((x) => x.rel)], ['done', 1, ['Photos Archive/Many/clip 2.bmp']], 'the second backup');
    expect(fs.readFileSync(at(to, 'Photos Archive/Many/clip 1.bmp')).equals(good1) && fs.readFileSync(at(to, 'Photos Archive/Many/clip 1 (older copy).bmp'), 'utf8') === 'damaged in the backup', 'the backup’s damaged copy was not put right beside itself');
    expect(fs.readFileSync(at(to, 'Photos Archive/Many/clip 2.bmp')).equals(good2), 'the backup’s good copy was written over by a damaged one');
    expect(fs.existsSync(at(to, 'Photos Archive/Many/clip 0.bmp')) && [0, 1, 2].every((i) => fs.existsSync(at(to, `More/new ${i}.bmp`))), 'the backup lost a file, or has not the new ones');
    eq(fs.readFileSync(path.join(drive, 'something.txt'), 'utf8'), 'theirs', 'the person’s own file on the drive');
    // Gone here: lost when the backup's copy is cut short or gone too, not when it is whole there (clip 0).
    const lost = async (what) => {
      await sleep(50);
      await o.keep('?compare=now');
      const { missing: x } = await waitFor(async () => { const y = (await o.keep()).mirror; return y.missing && !y.comparing && y; }, what);
      return [x.files, x.lost];
    };
    const [five, six] = [5, 6].map((n) => `Photos Archive/Many/clip ${n}.bmp`);
    const was = await lost('what is missing before');
    eq(was[1], 0, 'lost, with one that only the backup has');
    fs.truncateSync(at(to, five), 100);
    eq(await lost('what is missing with a short copy'), [was[0] + 1, 0], 'cut short in the backup, and whole here');
    fs.rmSync(at(pv, five));
    eq(await lost('what is missing with only a short copy'), [was[0], 1], 'cut short in the backup, and gone here');
    fs.rmSync(at(pv, six));
    fs.rmSync(at(to, six));
    eq(await lost('what is missing with none'), [was[0], 2], 'gone in both');
    const seven = 'Photos Archive/Many/clip 7.bmp';
    for (const d of [pv, to]) fs.truncateSync(at(d, seven), 100);
    eq(await lost('what is missing with two short ones'), [was[0], 3], 'cut short in both');
    // Moving into the backup is refused.
    await o.refused('/keep/move', { folder: await o.token(to) }, /where the backup/);
    await o.post('/mirror/forget');
    expect(!(await o.keep()).mirror && fs.existsSync(at(to, 'Photos Archive/Many/clip 1.bmp')), 'forgetting the backup touched it');
    // Chosen again by its own folder, or by the one around it.
    for (const d of [to, drive]) eq((await o.post('/look', { what: 'mirror', folder: await o.token(d) })).dir, to, 'the backup chosen again');
    expect(L.library(dir).items.length > 12, 'the library lost items');
    expect(!o.s.err(), `the server reported: ${o.s.err().slice(0, 400)}`);
  } finally {
    await o.finish();
  }
}

// The computer is lost: a new, empty AllMyLife, its zip backup restored, the pictures brought back from the mirror.
async function bring() {
  const o = await ready('pvbring', { files: 6 });
  const fresh = tmpDir('pvbring-new');
  try {
    const { box, pv, dir } = o;
    const drive = path.join(box, 'Backup drive');
    fs.mkdirSync(drive);
    await o.post('/mirror', { folder: await o.token(drive) });
    await o.until('done');
    const item = L.library(dir).live.find((i) => i.kind === 'photo');
    await D.testOp(o.s.port, 'importSeen', { rows: [{ id: item.id, shows: 1, thumb: `pv/${F.HOME}/thumbs/aa/${item.id}.jpg` }] });
    const zip = (await D.request(o.s.port, 'GET', '/api/backup.zip')).buf;
    const lib = D.zipFile(zip, 'library.db');
    const line = JSON.parse(D.zipFile(zip, 'allmylife.json').toString('utf8'));
    await o.s.stop();
    // The old computer, its Photos and Videos and the originals are gone.
    fs.renameSync(pv, `${pv} lost`);
    fs.renameSync(o.a.root, `${o.a.root} lost`);
    o.s = await D.startServer(fresh, { env: { ALLMYLIFE_TEST_FULL: o.full } });
    o.use();
    const r = JSON.parse((await D.request(o.s.port, 'PUT', '/api/library/restore', { body: lib, headers: { 'Content-Type': 'application/octet-stream' } })).body);
    const put = await D.putTimeline(o.s.port, { ...line, updatedAt: '2026-12-22T12:00:00.000Z', libraryId: r.libraryId, libRestore: r.mark, libCommits: [] }, '');
    expect(put.status === 200, `restoring answered ${put.status} ${put.body}`);
    let k = await o.keep();
    eq([k.folder.state, k.mirror.dir], ['gone', drive], 'after the restore');
    // The wrong folders are refused; the backup's own, or the one around it, does.
    await o.refused('/keep/find', { folder: await o.token(drive) }, /aren’t in that folder/);
    await o.refused('/keep/bring', { backup: await o.token(box), folder: await o.token(box) }, /isn’t a backup/);
    const to = path.join(box, 'New computer');
    fs.mkdirSync(to);
    // The backup lacks one, and another is damaged in it (its size and date the same): both are said.
    const clip = (n) => at(drive, `Photos Archive/Many/clip ${n}.bmp`);
    const good = fs.readFileSync(clip(2));
    const st = fs.statSync(clip(2));
    fs.renameSync(clip(1), path.join(box, 'clip 1.bmp'));
    fs.writeFileSync(clip(2), Buffer.alloc(good.length, 9));
    fs.utimesSync(clip(2), st.atime, st.mtime);
    const l = await o.c.ok('POST', '/keep/bring/look', { backup: await o.token(drive) });
    eq([l.dir, l.missing, l.total > 10], [drive, 1, true], 'what the backup lacks, before');
    // The folder itself comes back meanwhile: nothing is switched.
    const half = path.join(box, 'Half');
    fs.mkdirSync(half);
    fs.writeFileSync(o.full, 'slow:20');
    await o.post('/bring', { backup: await o.token(drive), folder: await o.token(half) });
    await o.at(2, 'two files brought back');
    fs.renameSync(`${pv} lost`, pv);
    fs.rmSync(o.full);
    let j = await o.until(['done', 'paused']);
    eq([j.phase, j.why], ['paused', 'back'], 'the folder is there again');
    eq((await o.keep()).folder.dir, pv, 'the folder that came back');
    await o.post('/cancel');
    await waitFor(async () => !(await o.keep()).move, 'bringing back to be cancelled');
    eq(Object.keys(L.tree(half)), [], 'what cancelling left');
    fs.renameSync(pv, `${pv} lost`);
    await sleep(5200); // (the folder is looked at every five seconds)
    await o.post('/bring', { backup: await o.token(drive), folder: await o.token(to) });
    j = await o.until(['done', 'paused']);
    eq([j.phase, j.result.lackingNames.map((x) => x.file), j.result.damagedNames.map((x) => x.file)], ['done', ['pv/Photos Archive/Many/clip 1.bmp'], ['pv/Photos Archive/Many/clip 2.bmp']], 'what did not come back whole');
    for (const d of [drive, to]) {
      fs.copyFileSync(path.join(box, 'clip 1.bmp'), at(d, 'Photos Archive/Many/clip 1.bmp'));
      fs.writeFileSync(at(d, 'Photos Archive/Many/clip 2.bmp'), good);
      for (const n of [1, 2]) fs.utimesSync(at(d, `Photos Archive/Many/clip ${n}.bmp`), st.atime, st.mtime);
    }
    expect(j.phase === 'done' && j.kind === 'bring', `bringing back ended ${JSON.stringify(j)}`);
    k = await o.keep();
    eq([k.folder.state, k.folder.dir, k.old, k.mirror.there], ['ok', to, null, true], 'after bringing back');
    L.whole(fresh, to, 'brought back');
    const now = L.library(fresh).db.items[item.id];
    eq([now.thumb, now.shows], [null, null], 'a small picture to be made again');
    const check = JSON.parse((await D.request(o.s.port, 'GET', '/api/library/check')).body);
    expect(L.library(fresh).items.every((i) => check.files[i.file] === i.bytes), 'Check library misses files');
    await o.post('/check');
    const c = await o.until(['done', 'stopped']);
    eq([c.phase, c.result.changed, c.result.missingNames.filter((x) => !x.file.startsWith('photos/'))], ['done', 0, []], 'the full check afterwards');
    // Backed up again, from the new folder: nothing to copy.
    await o.post('/mirror/run');
    eq((await o.until(['done', 'stopped'])).result.copied, 0, 'files copied to the backup they came from');
  } finally {
    await o.finish();
    rm(fresh);
  }
}

async function check() {
  const o = await ready('pvcheck', { files: 12 });
  try {
    const { pv, dir } = o;
    const db = D.readDb(dir);
    for (const i of Object.values(db.items)) if (i.file.startsWith('photos/') && !fs.existsSync(path.join(dir, i.file))) fs.writeFileSync(path.join(dir, i.file), `made up ${i.id}`);
    await o.post('/check');
    let j = await o.until(['done', 'stopped']);
    eq([j.phase, j.result.changed, j.result.missing, j.result.unread], ['done', 0, 0, 0], 'a whole library');
    const n = j.result.checked;
    eq([n, (await o.keep()).check.checked], [Object.values(db.items).filter((i) => !i.absent && i.state !== 'gone').length, n], 'the files checked');
    // One bit in a file whose size and date stay the same; one gone; one that can't be opened.
    const hit = at(pv, 'Photos Archive/Many/clip 3.bmp');
    const st = fs.statSync(hit);
    const b = fs.readFileSync(hit);
    b[1000] ^= 1;
    fs.writeFileSync(hit, b);
    fs.utimesSync(hit, st.atime, st.mtime);
    for (const i of [4, 5]) fs.renameSync(at(pv, `Photos Archive/Many/clip ${i}.bmp`), at(o.box, `clip ${i}.bmp`));
    fs.mkdirSync(at(pv, 'Photos Archive/Many/clip 5.bmp'));
    const broken = [L.tree(pv), L.tree(path.join(dir, 'photos'))];
    await o.post('/check');
    j = await o.until(['done', 'stopped']);
    eq([j.result.changedNames, j.result.missingNames, j.result.unreadNames].map((x) => x.map((y) => y.file)), [['pv/Photos Archive/Many/clip 3.bmp'], ['pv/Photos Archive/Many/clip 4.bmp'], ['pv/Photos Archive/Many/clip 5.bmp']], 'what the check found');
    eq([L.tree(pv), L.tree(path.join(dir, 'photos'))], broken, 'the files after a check');
    // Cancelled: it says so, and the last whole check is still the one remembered.
    const last = (await o.keep()).check;
    fs.writeFileSync(o.full, 'slow:40');
    await o.post('/check');
    await o.at(2, 'two files checked');
    await o.post('/stop');
    j = await o.until('stopped');
    eq([j.why, (await o.keep()).check], ['you', last], 'a cancelled check');
    // The drive goes away: that isn't a thousand missing pictures.
    await o.post('/check');
    await o.at(2, 'two files checked');
    const hide = (a, z) => waitFor(() => {
      try {
        fs.renameSync(a, z);
        return true;
      } catch {
        return false; // (Windows: a file in it is open)
      }
    }, 'the folder to be let go');
    fs.renameSync(path.join(pv, F.HOME, 'folder.json'), path.join(pv, F.HOME, 'away.txt'));
    for (const e of fs.readdirSync(pv)) if (e !== F.HOME) await hide(path.join(pv, e), path.join(o.box, `away ${e}`));
    j = await o.until(['done', 'stopped']);
    eq([j.phase, j.why], ['stopped', 'source-gone'], 'the drive unplugged during a check');
    fs.rmSync(o.full);
    await o.post('/check');
    j = await o.until(['done', 'stopped']);
    expect(j.phase === 'done' && j.result.away > 12 && !j.result.missing, `with the drive away the check says ${JSON.stringify(j.result)}`);
    expect(!o.s.err(), `the server reported: ${o.s.err().slice(0, 400)}`);
  } finally {
    await o.finish();
  }
}

// ---------- a very large change ----------
// 100,000 pictures deleted at once, and put back: how far it is, in numbers that move, and how long it takes.
async function large({ withDemo, shots }) {
  const N = Number(process.env.AML_PHOTOS) || 100000;
  await withDemo('pvprogress', async (b) => {
    await b.waitFor('window.__allmylifeUndo && __allmylifeUndo.lib && __allmylifeUndo.lib.state().loaded', 12000);
    const items = Array.from({ length: N }, (_, i) => ({ id: `many${1000000 + i}`, kind: 'photo', origin: 'import:many', file: `pv/Many/${i}.jpg`, state: 'stored', w: 4, h: 3, bytes: 1000, shows: 1, taken: new Date(Date.UTC(2004, 0, 1) + i * 6e6).toISOString().slice(0, 19), taken_from: 'exif' }));
    for (let i = 0; i < N; i += 20000) await D.testOp(b.port, 'write', { by: 'import:many', items: items.slice(i, i + 20000) });
    await b.ev('__allmylifeUndo.lib.load(true)');
    await b.ev('__allmylifePhotos.open(), 1');
    await b.waitFor(`__allmylifePhotos.state().shown.length >= ${N}`, 20000);
    await b.ev(`(() => { window.__said = []; window.__gap = 0; let t = performance.now(); setInterval(() => { const n = performance.now(); window.__gap = Math.max(window.__gap, n - t); t = n; const x = document.querySelector('.pw-bar.busy .pw-how'); const s = x && x.textContent; if (s && __said[__said.length - 1] !== s) __said.push(s); }, 20); })(), 1`);
    await b.key('a', { ctrl: true });
    await b.waitFor(`__allmylifePhotos.state().sel.length >= ${N}`, 10000);
    await b.click('.pw-bar [data-act="more"]');
    await b.click('#ctxMenu [data-ctx="delete"]');
    await b.waitFor(`!!document.querySelector('#modal [data-yes]')`, 5000);
    const t0 = Date.now();
    await b.click('#modal [data-yes]');
    if (shots) {
      await b.waitFor(`/\\d+%/.test((document.querySelector('.pw-bar.busy .pw-how') || {}).textContent || '')`, 20000);
      await b.shot(path.join(shots, 'photos-large-change.png'));
    }
    await b.waitFor(`!document.querySelector('.pw-bar.busy') && __allmylifePhotos.state().shown.length < ${N}`, 60000);
    const made = Date.now() - t0;
    await b.ev('__allmylifeUndo.save()');
    const saved = Date.now() - t0;
    const said = await b.ev('__said');
    console.log(`    pvprogress: ${N} pictures deleted in ${made} ms, saved in ${saved} ms; it said ${said.join(' | ')}; the page stood still ${Math.round(await b.ev('__gap'))} ms at most`);
    expect(Object.values(D.readDb(b.dataDir || b.dir).items).filter((i) => i.deleted_at).length >= N, 'they are not deleted on disk');
    const at = said.map((x) => Number((/(\d+)%/.exec(x) || [])[1])).filter((x) => x >= 0);
    expect(at.length >= 2 && at.every((x, i) => !i || x >= at[i - 1]), `the progress said ${JSON.stringify(said)}`);
  }, { env: { ALLMYLIFE_TEST_HOOKS: '1' }, allowErrors: true }); // the pictures' files aren't there
}

// ---------- the screens ----------
// The page on a server that is already running, with the stand-in for the desktop app's pickers.
async function pageOn(o, { width = 1280, height = 860, dark = false } = {}) {
  const B = require('./browser.cjs');
  const { STUB, hands } = require('./import-drawer.cjs');
  const b = await B.open({ port: o.s.port, dataDir: o.dir, attach: true, width, height, dark });
  await b.cdp('Page.addScriptToEvaluateOnNewDocument', { source: STUB });
  await b.reload();
  const h = hands(b);
  await h.ready();
  const p = {
    b, h,
    next: (kind, x) => b.ev(`window.__next[${JSON.stringify(kind)}] = ${JSON.stringify(x)}, 1`),
    // (with the Details of "Your backup" open: a look at everything the cards say)
    details: () => b.ev(`document.querySelectorAll('[data-backup-more]').forEach((x) => (x.open = true)), 1`),
    cards: async () => (await p.details(), h.text('[data-keep-cards]')),
    says: (re, what, ms = 20000) => waitFor(async () => re.test(await p.cards()), what, ms).catch(async () => { throw new Error(`${what}: the cards say “${await p.cards()}”; the dialog “${await h.modal()}”; ${JSON.stringify(await b.ev('LLKeep.state()')).slice(0, 900)}`); }),
    press: (k, where = '[data-keep-cards]') => h.press(`${where} [data-k="${k}"]`),
    asks: async (re, what) => {
      await waitFor(async () => re.test(await h.modal()) && !(await b.ev(`!!document.querySelector('#modalCard form.settings')`)), what).catch(async () => { throw new Error(`${what}: “${await h.modal()}”`); });
      return h.modal();
    },
    async settings() {
      await b.ev(`document.querySelector('#menu [data-act="settings"]').click(), 1`);
      await b.ev(`document.querySelector('[data-set-tab="safe"]').click(), 1`);
      await p.says(/Photos and Videos folder/, 'the cards in Settings');
    },
  };
  return p;
}
async function settings({ shots } = {}) {
  const pictures = tmpDir('pvsettings-pictures'); // never the real Pictures folder
  const o = await ready('pvsettings', { files: 30, env: { ALLMYLIFE_TEST_PICTURES: pictures } });
  const dark = process.env.ALLMYLIFE_TEST_DARK === '1';
  const size = (process.env.ALLMYLIFE_TEST_SIZE || '1280x860').split('x').map(Number);
  let p;
  try {
    const { box, pv } = o;
    const mk = (...q) => (fs.mkdirSync(path.join(box, ...q), { recursive: true }), path.join(box, ...q));
    p = await pageOn(o, { dark, width: size[0], height: size[1] });
    const { b, h, next, press, says, asks } = p;
    // The card asked about, in the middle of its page.
    const shot = async (name, sel = '[data-keep-cards]') => {
      if (!shots) return;
      await b.ev(`(() => { const x = document.querySelector(${JSON.stringify(sel)}); x && x.scrollIntoView({ block: 'center' }); })(), 1`);
      await sleep(250);
      await b.shot(path.join(shots, `keep-${name}.png`));
    };
    await p.settings();
    await says(/Photos, videos and documents No backup yet .*Back up everything .*Your Photos and Videos folder .*\d+ photos and \d+ videos?, .*free on this drive/, 'the folder and no backup');
    await shot('first');
    // ─── the backup ───
    await press('mirror'); // nothing picked
    await sleep(300);
    expect(/No backup yet/.test(await p.cards()) && !(await b.ev('LLKeep.state().err')), 'cancelling the picker did something');
    await next('mirror', path.join(pv, 'Inside'));
    mk('Pictures', 'AllMyLife', 'Inside');
    await press('mirror');
    await asks(/one inside the other/, 'a backup inside the folder was not refused');
    expect(!(await b.ev(`!!document.querySelector('#modalCard [data-yes]')`)), 'a folder that can’t be used can be used');
    await shot('mirror-refused', '#modalCard');
    const usb = mk('Backup drive');
    await next('mirror', usb);
    await h.press('#modalCard [data-other]');
    await asks(/same drive as your photos and videos/, 'the same drive isn’t said');
    await shot('mirror-ask', '#modalCard');
    fs.rmdirSync(path.join(pv, 'Inside'));
    fs.writeFileSync(o.full, 'slow:40');
    await h.press('#modalCard [data-yes]');
    await says(/Photos, videos and documents Backing up….*\d+ of \d+ files · .* of .* MB/, 'the backup’s progress');
    await shot('mirror-running');
    fs.rmSync(o.full);
    await says(/Photos, videos and documents today at .*Nothing is missing from it/, 'the backup is done');
    await shot('mirror-done');
    // ─── moving ───
    const there = mk('A new drive', 'Family archive of the Okafor and Lindqvist families', 'Everything from 1974 until now', 'Photos');
    await next('move', there);
    await press('move');
    await asks(/Move your photos and videos here\? .*Okafor.*\d+ photos and \d+ video.*free there/, 'the question before a move');
    await shot('move-ask', '#modalCard');
    fs.writeFileSync(o.full, 'slow:60');
    await h.press('#modalCard [data-yes]');
    await says(/Moving your photos and videos .*\d+ of \d+ files/, 'the move’s progress');
    await o.at(4, 'four files moved');
    await shot('move-running');
    // Settings can be closed; the move goes on. Then it is paused.
    await b.key('Escape');
    await p.settings();
    await press('stop');
    await says(/Moving your photos and videos: paused .*Continue/, 'the pause');
    await shot('move-paused');
    // Cancel asks; Back leaves it; Continue finishes it.
    await press('cancel');
    await asks(/Cancel the move\?/, 'the question before cancelling');
    await h.press('#modalCard [data-close]');
    fs.renameSync(there, `${there} away`);
    await press('goOn');
    await says(/The new folder can’t be reached Connect its drive, then continue/, 'the new drive is missing');
    await shot('move-drive-missing');
    fs.renameSync(`${there} away`, there);
    fs.writeFileSync(o.full, 'tmp:1');
    await press('goOn');
    await says(/The new drive is full/, 'the new drive is full');
    fs.rmSync(o.full);
    // Cancelled with the old drive away: the copies may be the only ones, so they stay, and it says where.
    fs.renameSync(pv, `${pv} away`);
    await press('cancel');
    await h.press('#modalCard [data-yes]');
    await says(/can’t be reached .*The move was cancelled\. .*may be the only ones\. They stay in: .*Photos/, 'the copies that stay', 40000);
    expect(Object.keys(L.tree(there)).filter((n) => n.startsWith('Photos Archive')).length >= 1, `the only copies were deleted: ${Object.keys(L.tree(there))}`);
    await b.ev(`document.querySelector('[data-keep-cards] .keep-p').scrollIntoView({ block: 'center' }), 1`);
    await shot('move-only-copies');
    fs.renameSync(`${pv} away`, pv);
    for (const n of fs.readdirSync(there)) fs.rmSync(path.join(there, n), { recursive: true });
    await says(/Your Photos and Videos folder .*Move to another folder/, 'the old drive is back', 40000);
    await next('move', there);
    await press('move');
    await h.press('#modalCard [data-yes]');
    await says(/Your Photos and Videos folder .*The old copies are still here/, 'the move is done');
    const clipsIn = clipsOf;
    expect(clipsIn(pv).length >= 30, 'the old copies went without a yes');
    await shot('move-done');
    await press('oldDelete');
    await asks(/Delete the old copies\? .*can’t be undone/, 'the question before deleting');
    expect(await b.ev(`document.activeElement.matches('[data-close]')`), 'Cancel isn’t the one the keyboard is on');
    await shot('old-ask', '#modalCard');
    await h.press('#modalCard [data-yes]');
    await waitFor(() => !fs.existsSync(pv) || !clipsIn(pv).length, 'the old copies to go');
    await waitFor(async () => /Old copies deleted, .* freed/.test(await h.toast()), 'the message that they went');
    await says(/^(?!.*old copies)/i, 'the old folder is still spoken of');
    // ─── its drive away, and back from the backup ───
    const now = (await o.keep()).folder.dir;
    await b.key('Escape');
    fs.renameSync(now, `${now} away`);
    await p.settings();
    await says(/Your Photos and Videos folder can’t be reached .*Bring them back/, 'the folder is away', 40000);
    expect(!(await b.ev(`document.querySelector('[data-set-flag="safe"]').hidden`)), 'Settings’ list doesn’t say it needs attention');
    await shot('gone');
    // The backup never got one of them: said before, and after.
    const store = (await o.keep()).mirror.dir;
    const short = clipsIn(store)[5];
    fs.renameSync(at(store, short), path.join(o.box, 'short.bmp'));
    await press('bring');
    await asks(/Bring your photos and videos back\? From the backup in: .*To: .*doesn’t have everything: 1 of your 48 isn’t in it/, 'the question before bringing them back');
    await shot('bring-ask', '#modalCard');
    await next('move', mk('Third'));
    await h.press('#modalCard [data-other]');
    await asks(/To: .*Third/, 'another folder to bring them back to');
    await h.press('#modalCard [data-yes]');
    await says(/Your Photos and Videos folder .*Third.*1 file wasn’t in the backup, so it is still missing/, 'they are back, but one');
    await says(/1 file is missing or damaged, here and in the backup\./, 'the backup lacks what the library lacks');
    await b.ev(`document.querySelector('[data-keep-cards] .keep-p').scrollIntoView({ block: 'center' }), 1`);
    await shot('bring-short');
    for (const d of [store, (await o.keep()).folder.dir]) fs.copyFileSync(path.join(o.box, 'short.bmp'), at(d, short));
    // ─── the backup's drive away ───
    const kept = (await o.keep()).mirror.dir;
    fs.renameSync(kept, `${kept} away`);
    await sleep(4500);
    await says(/Drive not connected Last backup: today .*Connect its drive to back up again/, 'the backup is away', 40000);
    expect(!(await b.ev(`!!document.querySelector('[data-k="mirrorRun"]')`)), 'it offers to back up to a drive that is away');
    await shot('mirror-gone');
    fs.renameSync(`${kept} away`, kept);
    await b.key('Escape');
    // ─── Check library: what is inside the files ───
    const third = (await o.keep()).folder.dir;
    const clips = clipsIn(third);
    const hurt = at(third, clips[3]);
    const bytes = fs.readFileSync(hurt);
    bytes[bytes.length - 9] ^= 255;
    fs.writeFileSync(hurt, bytes);
    await b.ev('LLPhotos.checkLibrary(), 1');
    const report = () => h.text('.keep-check');
    const reads = (re, what) => waitFor(async () => re.test(await report()), what).catch(async () => { throw new Error(`${what}: “${await report()}”`); });
    await reads(/Check what’s inside the files .*Check the files/, 'the full check is offered');
    await shot('check-offer', '.keep-check');
    fs.writeFileSync(o.full, 'slow:60');
    await press('check', '.keep-check');
    await reads(/Checking what’s inside the files .*\d+ of \d+ files/, 'the check’s progress');
    await shot('check-running', '.keep-check');
    await press('stop', '.keep-check');
    await reads(/You stopped the check/, 'the check stopped');
    fs.rmSync(o.full);
    await press('check', '.keep-check');
    await reads(/1 file isn’t as it was stored Damaged, or changed by another program\. A backup may have the good copy\. If you still have the original, import it again\./, 'the damaged file');
    await reads(/48 other files are as stored.*3 files had nothing to compare with yet/, 'the files that were really compared');
    await b.ev(`document.querySelector('.keep-check details').open = true, 1`);
    await shot('check-report', '.keep-check');
    expect(fs.existsSync(hurt), 'the check removed the damaged file');
    expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ').slice(0, 500)}`);
  } finally {
    if (p) await p.b.close();
    await o.finish();
    rm(pictures);
  }
}

// ---------- "are my photos backed up?" ----------
// The Backup file card says what the file doesn't hold; optimizing warns unless the photos' own backup is whole, new and
// connected; a check says what it couldn't reach; a result counts as seen only on its own page; a cancelled folder
// window comes back to the same place in Settings.
async function truth({ shots } = {}) {
  const pictures = tmpDir('pvtruth-pictures');
  const o = await ready('pvtruth', { files: 6, env: { ALLMYLIFE_TEST_PICTURES: pictures } });
  const size = (process.env.ALLMYLIFE_TEST_SIZE || '1280x860').split('x').map(Number);
  let p;
  try {
    const { box, pv } = o;
    p = await pageOn(o, { dark: process.env.ALLMYLIFE_TEST_DARK === '1', width: size[0], height: size[1] });
    const { b, h, next, press, says } = p;
    const shot = async (name, sel) => {
      if (!shots) return;
      if (sel) await b.ev(`document.querySelector(${JSON.stringify(sel)}).scrollIntoView({ block: 'center' }), 1`);
      await sleep(250);
      await b.shot(path.join(shots, `truth-${name}.png`));
    };
    const clipsIn = clipsOf;
    const card = async () => (await p.details(), h.text('[data-backup-row]'));
    const file = async (re, what) => waitFor(async () => re.test(await card()), what).catch(async () => { throw new Error(`${what}: the Backup file card says “${await card()}”`); });
    // What "Optimize…" asks, then Cancel.
    const optimizeAsks = async () => {
      await press('optimize');
      await waitFor(async () => /This can’t be undone/.test(await h.modal()), 'the question before optimizing', 15000).catch(async () => { throw new Error(`no question before optimizing: “${await h.modal()}”`); });
      const t = await h.modal();
      return t;
    };
    const cancel = async () => {
      await h.press('#modalCard [data-close]');
      await waitFor(() => b.ev(`!!document.querySelector('#modalCard form.settings')`), 'Settings to come back');
    };
    await p.settings();
    // 1. No backup.
    await file(/In the file: your timeline, people and albums, and the photos kept with your memories\. Not in the file: the \d+ photos and \d+ videos? in your Photos and Videos folder\. That folder has no backup yet\./, 'what the backup file doesn’t hold');
    await shot('none', '[data-backup-row]');
    expect(/There’s no backup of these photos yet/.test(await optimizeAsks()), `optimizing with no backup says: ${await h.modal()}`);
    await shot('optimize-none');
    await cancel();
    // 2. The second window is cancelled: the same place in Settings, with the keyboard on the button.
    const place = () => b.ev(`(() => { const x = document.querySelector('[data-set-pane="safe"]'); return { shown: !!x && !x.hidden && !!x.offsetParent, top: x ? Math.round(x.scrollTop) : -1, on: (document.activeElement.dataset || {}).k || document.activeElement.tagName }; })()`);
    await next('mirror', path.join(box, 'Backup drive'));
    fs.mkdirSync(path.join(box, 'Backup drive'));
    await b.ev(`document.querySelector('[data-keep-cards] [data-k="mirror"]').scrollIntoView({ block: 'center' }), 1`);
    await b.cdp('Emulation.setDeviceMetricsOverride', { width: size[0], height: 480, deviceScaleFactor: 1, mobile: false }); // (a low window: it has to scroll)
    await p.details();
    await b.ev(`document.querySelector('[data-keep-cards] [data-k="mirror"]').scrollIntoView({ block: 'center' }), 1`);
    const was = await place();
    expect(was.top > 0, 'the backup’s card needs no scrolling: this proves nothing');
    await press('mirror');
    await waitFor(async () => !!(await b.ev(`!!document.querySelector('#modalCard [data-yes]')`)), 'the question about the folder');
    await next('mirror', null); // the picker, closed with Cancel
    await h.press('#modalCard [data-other]');
    await waitFor(async () => (await place()).shown, 'Settings after the second folder window was cancelled').catch(async () => { throw new Error(`after the second folder window was cancelled the dialog says “${await h.modal()}”`); });
    const now = await place();
    expect(Math.abs(now.top - was.top) < 60 && now.on === 'mirror', `Settings came back somewhere else: ${JSON.stringify([was, now])}`);
    await b.cdp('Emulation.setDeviceMetricsOverride', { width: size[0], height: size[1], deviceScaleFactor: 1, mobile: false });
    // 3. A whole backup: no warning, and nothing "missing" said.
    await next('mirror', path.join(box, 'Backup drive'));
    await press('mirror');
    await h.press('#modalCard [data-yes]');
    await says(/Photos, videos and documents today .*Nothing is missing from it/, 'the backup', 40000);
    await file(/That folder has its own backup, with nothing missing/, 'the file’s card with a whole backup');
    const whole = await optimizeAsks();
    expect(!(await b.ev(`!!document.querySelector('#modalCard .keep-warn')`)) && /Cancel Optimize$/.test(whole), `with a whole backup optimizing still warns: ${whole}`);
    // Its drive goes while that question is open: nothing is optimized on the strength of it.
    fs.renameSync(path.join(box, 'Backup drive'), path.join(box, 'Backup drive away'));
    await h.press('#modalCard [data-yes]');
    await says(/Your backup isn’t as it was a moment ago, so nothing was done/, 'the backup went while the question was open');
    expect(!(await o.keep()).optimize.on, 'optimizing began without the backup it was agreed to with');
    fs.renameSync(path.join(box, 'Backup drive away'), path.join(box, 'Backup drive'));
    // The same when only one photo goes from it.
    const { mirror: { dir: store } } = await o.keep();
    const jpegs = Object.keys(L.tree(store)).filter((r) => /\.jpe?g$/i.test(r) && !r.includes(`${F.HOME}/`));
    expect(jpegs.length >= 2, `the backup has ${jpegs.length} JPEGs: this proves nothing`);
    const [one] = jpegs;
    const kept = fs.readFileSync(at(store, one));
    const { atime, mtime } = fs.statSync(at(store, one));
    await optimizeAsks();
    fs.rmSync(at(store, one));
    await h.press('#modalCard [data-yes]');
    await waitFor(async () => (await b.ev(`(document.querySelector('[data-keep="optimize"]') || {}).textContent || ''`)).includes('isn’t as it was a moment ago'), 'one photo went from the backup while the question was open');
    expect(!(await o.keep()).optimize.on, 'optimizing began though the backup had lost a photo');
    await shot('changed', '[data-keep="optimize"]');
    fs.writeFileSync(at(store, one), kept);
    fs.utimesSync(at(store, one), atime, mtime);
    // 4. Photos that came later, while the page wasn't looking: asked again before the question.
    // Only JPEGs are optimized: other files that aren't in the backup are its card's business, not this question's.
    const other = clipsIn(store)[0];
    fs.renameSync(at(store, other), path.join(box, 'gone other'));
    const calm = await optimizeAsks();
    expect(!(await b.ev(`!!document.querySelector('#modalCard .keep-warn')`)) && /Cancel Optimize$/.test(calm), `with a file missing from the backup that is never optimized, optimizing warns: ${calm}`);
    await cancel();
    await says(/1 file isn’t in it yet/, 'the card of a backup without that file');
    fs.renameSync(path.join(box, 'gone other'), at(store, other));
    const some = jpegs.slice(0, 2);
    for (const f of some) fs.renameSync(at(store, f), path.join(box, `gone ${path.basename(f)}`));
    const behind = await optimizeAsks();
    expect(/Your backup doesn’t have 2 full-size photos yet/.test(behind), `with two photos missing from the backup optimizing says: ${behind}`);
    await cancel();
    await says(/2 files aren’t in it yet/, 'the card of a backup that is behind');
    // One of the two is in Recently deleted: it is never optimized, so it doesn't count.
    const binned = async (deleted_at) => D.testOp(o.s.port, 'write', { by: 'bg', items: [{ id: L.library(o.dir).byFile[some[0]].id, deleted_at }] });
    await binned(new Date().toISOString());
    const fewer = await optimizeAsks();
    expect(/Your backup doesn’t have 1 full-size photo yet/.test(fewer), `with one of them in Recently deleted optimizing says: ${fewer}`);
    await cancel();
    await binned(null);
    await shot('behind', '[data-keep="mirror"]');
    for (const f of some) fs.renameSync(path.join(box, `gone ${path.basename(f)}`), at(store, f));
    // 5. Its drive is away.
    const root = path.join(box, 'Backup drive');
    fs.renameSync(root, `${root} away`);
    const away = await optimizeAsks();
    expect(/isn’t connected.*connect its drive and back up first/.test(away), `with the backup’s drive away optimizing says: ${away}`);
    await shot('optimize-away');
    await cancel();
    await file(/own backup is on a drive that isn’t connected/, 'the file’s card with the drive away');
    await shot('away', '[data-keep="mirror"]');
    fs.renameSync(`${root} away`, root);
    // 6. The answer comes after Settings was closed: no question out of nowhere.
    await b.ev(`(() => { const real = window.fetch; window.__calls = 0; window.fetch = async (u, x) => { if (/library\\/keep\\?/.test(String(u))) { window.__calls++; await new Promise((r) => setTimeout(r, 1200)); } return real(u, x); }; window.__real = real; })(), 1`);
    await press('optimize');
    await waitFor(() => b.ev('window.__calls > 0'), 'the question to the server');
    await b.key('Escape');
    await sleep(2500);
    expect(!(await h.modal()), `an answer that came after Settings was closed opened: ${await h.modal()}`);
    await b.ev('window.fetch = window.__real, 1');
    // …or while another page of Settings shows.
    await p.settings();
    await b.ev(`(() => { window.__calls = 0; window.fetch = async (u, x) => { if (/library\\/keep\\?/.test(String(u))) { window.__calls++; await new Promise((r) => setTimeout(r, 1200)); } return window.__real(u, x); }; })(), 1`);
    await press('optimize');
    await waitFor(() => b.ev('window.__calls > 0'), 'the question to the server');
    await b.ev(`document.querySelector('[data-set-tab="you"]').click(), 1`);
    await sleep(2500);
    expect(await b.ev(`!!document.querySelector('#modalCard form.settings')`), `the question took the place of another page of Settings: ${await h.modal()}`);
    await b.ev('window.fetch = window.__real, 1');
    await b.ev(`document.querySelector('[data-set-tab="safe"]').click(), 1`);
    await press('show');
    await waitFor(() => b.ev('window.__shown === 1'), 'Show in File Explorer').catch(async () => { throw new Error(`Show in File Explorer: ${await p.cards()}`); });
    await b.key('Escape');
    // 7. A check that couldn't reach the folder says so, in the message and in Settings.
    fs.renameSync(pv, `${pv} away`);
    await b.ev('LLPhotos.checkLibrary(), 1');
    await waitFor(async () => /Check the files|Check inside/.test(await h.text('.keep-check')), 'the check is offered');
    await press('check', '.keep-check');
    await h.press('#modalCard [data-close]');
    const said = /^\d+ files couldn’t be checked: your Photos and Videos folder can’t be reached/;
    await waitFor(async () => said.test(await h.toast()), 'the message of a check that couldn’t reach files', 30000).catch(async () => { throw new Error(`the check’s message says “${await h.toast()}”`); });
    await shot('check-message');
    fs.renameSync(`${pv} away`, pv);
    await sleep(500);
    await b.ev('LLPhotos.checkLibrary(), 1'); // the result, seen now; then what is remembered of it
    await waitFor(async () => /24 files weren’t checked .*can’t be reached/.test(await h.text('.keep-check')), 'the check’s result');
    await h.press('#modalCard [data-close]');
    await waitFor(async () => !(await o.keep()).job, 'the result to count as seen');
    await b.ev('LLPhotos.checkLibrary(), 1');
    await waitFor(async () => /Last checked .*couldn’t be checked/.test(await h.text('.keep-check')), 'the last check’s line').catch(async () => { throw new Error(`the last check’s line: “${await h.text('.keep-check')}”`); });
    await shot('last-check', '.keep-check');
    await h.press('#modalCard [data-close]');
    await p.settings();
    // 8. A backup that ends while another page of Settings is showing is still said, and what went wrong stays on its
    // card until that has been seen: one file can't be copied (a folder of its name is in the way).
    const [lost, stuck] = clipsIn(store);
    for (const f of [lost, stuck]) fs.rmSync(at(store, f));
    fs.mkdirSync(at(store, stuck));
    fs.writeFileSync(o.full, 'slow:60');
    await press('mirrorRun');
    await b.ev(`document.querySelector('[data-set-tab="you"]').click(), 1`);
    await waitFor(async () => /Photos and Videos folder is backed up, but 1 file couldn’t be copied/.test(await h.toast()), 'the backup’s end, said while another page of Settings shows', 40000).catch(async () => { throw new Error(`nothing said how the backup ended: “${await h.toast()}”`); });
    fs.rmSync(o.full);
    await sleep(4000); // (the page asks again meanwhile)
    expect(((await o.keep()).job || {}).kind === 'mirror', 'the result was let go before anyone saw it');
    // Another job comes and goes before anyone looked: the list is still there afterwards.
    await o.post('/check');
    await waitFor(async () => { const j = (await o.keep()).job; return j && j.kind === 'check' && j.phase === 'done'; }, 'the check');
    await o.post('/seen');
    await b.ev(`document.querySelector('[data-set-tab="safe"]').click(), 1`);
    await says(/1 file couldn’t be copied last time\..*See the list/, 'the file that couldn’t be copied');
    await optimizeAsks();
    expect(!(await b.ev(`!!document.querySelector('#modalCard .keep-warn')`)), `with a file that couldn’t be backed up, but is never optimized, optimizing says: ${await h.modal()}`);
    await cancel();
    expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ').slice(0, 500)}`);
  } finally {
    if (p) await p.b.close();
    await o.finish();
    rm(pictures);
  }
}

// ---------- the way in, and what the days are called ----------
// From the first minute: Photos in the bar, the quiet line, What can I do? after the tour, the menu. Then with days of the Photos
// layer: counted apart from memories, and named the same everywhere.
async function wayIn({ shots } = {}) {
  const dir = tmpDir('pvways');
  const size = (process.env.ALLMYLIFE_TEST_SIZE || '1384x861').split('x').map(Number);
  const s = await D.startServer(dir);
  let b;
  try {
    const B = require('./browser.cjs');
    const { STUB, hands } = require('./import-drawer.cjs');
    b = await B.open({ port: s.port, dataDir: dir, attach: true, width: size[0], height: size[1], dark: process.env.ALLMYLIFE_TEST_DARK === '1' });
    await b.cdp('Page.addScriptToEvaluateOnNewDocument', { source: STUB });
    await b.reload();
    const h = hands(b);
    await h.ready();
    const shot = async (name) => {
      if (!shots) return;
      await sleep(350);
      await b.shot(path.join(shots, `way-${name}.png`));
    };
    const shows = (sel) => b.ev(`(() => { const x = document.querySelector(${JSON.stringify(sel)}); return !!x && !!x.offsetParent; })()`);
    const step = (n) => h.until(`!document.querySelector('#tour').hidden && document.querySelector('#tour').dataset.step === '${n}'`, `the tour’s step “${n}”`);
    // 1. The tour, to its last step.
    if (await shows('#modalCard [data-skip]')) await h.press('#modalCard [data-skip]'); // (the first page may have saved the new timeline: no Welcome then)
    else await b.ev('__allmylifeTour.start(), 1');
    await step('add');
    expect(!(await shows('#photosHint')), 'the line about photos shows during the tour');
    await b.click('#addBtn');
    await step('title');
    await b.click('.ev-form [name="title"]');
    await b.type('Our first flat');
    await b.click('[data-tour="next"]');
    await step('year');
    await b.click('.ev-form .yr');
    await b.type('1999');
    await b.click('[data-tour="next"]');
    await step('done');
    await b.click('.ev-form button[type="submit"]');
    await step('memory');
    await b.click('[data-tour="next"]');
    // What can I do? follows, on photos: its button opens the import, over it.
    await h.until(`LLWhatCan.isOpen() && LLWhatCan.state().at === 'photos'`, 'What can I do? after the tour');
    await sleep(250);
    await shot('tour');
    await h.press('[data-wc-go="import"]');
    await h.step('start');
    await b.key('Escape');
    await h.until(`!LLImportDrawer.state().open && LLWhatCan.isOpen()`, 'What can I do? after its import was closed');
    expect(await b.ev(`document.activeElement.dataset.wcGo === 'import'`), 'the keyboard isn’t back on the import button');
    await b.key('Escape');
    // 2. The line and the button.
    await h.until(`!!document.querySelector('#photosHint').offsetParent`, 'the line about photos');
    expect(await shows('#photosBtn') && (await h.text('#photosCount')) === '', 'Photos isn’t in the bar on a timeline without photos');
    const fits = () => b.ev(`(() => { const r = document.querySelector('#photosHint').getBoundingClientRect(); const w = document.querySelector('#photosHint').parentElement.getBoundingClientRect(); const l = [...document.querySelectorAll('.lens-bar > *')].filter((x) => x.offsetParent).map((x) => x.getBoundingClientRect()); return { in: (r.bottom <= w.bottom + 1 || innerHeight < 700) && r.left >= w.left && r.right <= w.right, bar: l.every((x) => x.right <= innerWidth + 1) }; })()`);
    const f = await fits();
    expect(f.in && f.bar, `the line or the bar doesn’t fit: ${JSON.stringify(f)}`);
    if (size[1] < 700) await b.ev(`document.querySelector('#photosHint').scrollIntoView({ block: 'end' }), 1`); // (under the layers, which scroll in a low window)
    await shot('hint');
    // The bar's long names: shown as long as they fit, with everything in it and big numbers; else the last ones go into More, never cut off.
    const bar = async (w, all) => {
      await b.cdp('Emulation.setDeviceMetricsOverride', { width: w, height: size[1], deviceScaleFactor: 1, mobile: false });
      if (all) await b.ev(`for (const c of document.querySelectorAll('#lensBar .lens-count')) c.textContent = '12,345';`);
      await b.cdp('Emulation.setDeviceMetricsOverride', { width: w - 1, height: size[1], deviceScaleFactor: 1, mobile: false });
      await sleep(250);
      const r = await b.ev(`(() => { const x = document.querySelector('#lensBar'); return { over: x.scrollWidth - x.clientWidth, names: [...x.querySelectorAll('button:not([hidden]) .lens-lbl')].every((y) => y.offsetWidth > 20), more: !document.querySelector('#moreBtn').hidden }; })()`);
      if (all) await shot(`bar-${w}`);
      return r;
    };
    eq([await bar(900), await bar(1384, true), await bar(900, true), await bar(660, true)], [{ over: 0, names: true, more: false }, { over: 0, names: true, more: false }, { over: 0, names: true, more: false }, { over: 0, names: true, more: true }], 'the bar’s names at 900 with four buttons, then with all of them at 1384, 900 and 660');
    await b.cdp('Emulation.setDeviceMetricsOverride', { width: size[0], height: size[1], deviceScaleFactor: 1, mobile: false });
    await b.ev('__allmylifeUndo.lib.load(false)');
    await b.ev(`for (const c of document.querySelectorAll('#lensBar .lens-count')) c.textContent = ''; 1`);
    await b.ev(`(document.querySelector('#menuBtn').click(), document.querySelector('#menu [data-sub="import"]').click(), 1)`);
    const items = await b.ev(`[...document.querySelectorAll('#menu [role="menuitem"]')].filter((x) => x.offsetParent).map((x) => x.textContent.trim())`);
    const [a1, a2] = [items.indexOf('Photos, videos and documents…'), items.indexOf('From social media…')];
    expect(a1 >= 0 && a2 === a1 + 1 && !items.some((x) => /^Your (library|photos)|Movies & music/.test(x)), `the menu: ${items.join(' | ')}`);
    await shot('menu');
    await b.key('Escape');
    await h.press('#photosHint [data-hint-import]');
    await h.step('start');
    await sleep(400);
    expect(!(await shows('#photosHint')), 'the line about photos shows beside the import it opens');
    await b.key('Escape');
    await h.until(`!LLImportDrawer.state().open && !!document.querySelector('#photosHint').offsetParent`, 'the line after the import was closed');
    // Closed for good: not after Undo, nor on the next start.
    await h.press('#photosHint [data-hint-close]');
    expect(!(await shows('#photosHint')), 'the line’s × does nothing');
    await b.ev(`document.activeElement.blur(), 1`);
    await b.key('z', { ctrl: true });
    await sleep(300);
    expect(!(await shows('#photosHint')), 'Undo brought the line back');
    await waitFor(() => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'allmylife.json'), 'utf8')).settings.photosHint === false; } catch { return false; } }, 'the closed line to be saved');
    await b.reload();
    await h.ready();
    await sleep(500);
    expect(!(await shows('#photosHint')), 'the line came back on the next start');
    // Forgotten, with a photo: gone by itself.
    await b.ev(`__allmylifeUndo.change((d) => { delete d.settings.photosHint; d.settings.name = 'Mira'; d.events = d.events.filter((e) => e.source || e.title === 'Our first flat'); d.layers.unshift({ id: 'l_ph', name: 'Photos', icon: '', color: '#3f7d78', kind: 'moment', size: 100 }); d.settings.photosLayer = 'l_ph'; const l = d.layers.find((x) => x.kind === 'moment' && x.id !== 'l_ph'); d.events.push({ id: 'm1', layerId: l.id, title: 'A walk in Sintra', kind: 'moment', start: '2012-06-20', end: '' }, { id: 'm2', layerId: l.id, title: 'Moved house', kind: 'moment', start: '2013-02-20', end: '' }); }, 'Set'), 1`);
    const mems = await b.ev(`__allmylifeUndo.data().events.filter((e) => !e.photosDay).length`);
    const rec = (id, taken) => ({ id, kind: 'photo', origin: 'import:ways', file: `photos/${id}.jpg`, state: 'stored', w: 4, h: 3, bytes: 1000, shows: 1, on_timeline: 1, taken, taken_from: 'exif', place: 'Sintra', lat: 38.79, lon: -9.39 });
    await D.testOp(s.port, 'write', { by: 'import:ways', items: [rec('way00001', '2012-06-05T10:00:00'), rec('way00002', '2012-07-09T10:00:00'), rec('way00003', '2014-01-09T10:00:00')] });
    await b.ev('__allmylifeUndo.lib.load(false)');
    await b.ev(`__allmylifeUndo.lib.change('Caption', [['set', 'way00003', 'caption', 'Snow']])`);
    await h.until(`__allmylifeUndo.data().events.filter((e) => e.photosDay).length === 3`, 'three photo days', 10000);
    await h.until(`!document.querySelector('#photosHint').offsetParent && document.querySelector('#photosCount').textContent === '3'`, 'the line gone, and the number, with photos');
    // 3. Counted apart.
    const life = () => b.ev(`document.querySelector('#lifeTitle').textContent`);
    expect((await life()) === `Mira’s life · ${mems} memories · 3 photo days`, `the top bar says “${await life()}”`);
    await shot('days');
    const search = async (q) => {
      await b.ev(`(() => { const x = document.querySelector('#search'); x.value = ${JSON.stringify(q)}; x.dispatchEvent(new Event('input', { bubbles: true })); })(), 1`);
      await sleep(400);
    };
    await search('sintra');
    expect(/1 memory and 3 photo days match/.test(await h.text('#filterBar')), `the search bar says “${await h.text('#filterBar')}”`);
    const found = await h.text('#searchResults');
    expect(/Sintra, 5 Jun 2012 Photo/.test(found) && !/Untitled/.test(found), `the results: ${found}`);
    await shot('search');
    await search('');
    await b.ev(`(document.querySelector('#exploreBtn').click(), document.querySelector('#ctxMenu [data-ctx="stats"]').click(), 1)`);
    await h.until(`/Memories/i.test(document.querySelector('#modalCard').innerText)`, 'Your life in numbers');
    const stats = await h.modal();
    expect(new RegExp(`Memories ${mems} and 3 photo days`, 'i').test(stats) && !/Untitled/.test(stats), `Your life in numbers: ${stats}`);
    await shot('numbers');
    await b.key('Escape');
    // No photo day, one memory: nothing about photo days, and "memory".
    await b.ev(`__allmylifeUndo.change((d) => { d.events = d.events.filter((e) => e.id === 'm1'); delete d.settings.photosLayer; d.layers = d.layers.filter((l) => l.id !== 'l_ph'); }, 'One'), 1`);
    await sleep(300);
    expect((await life()) === 'Mira’s life · 1 memory', `with one memory the top bar says “${await life()}”`);
    await b.ev(`(document.querySelector('#menu [data-act="help"]').click(), [...document.querySelectorAll('#modalCard [role="tab"]')].find((x) => x.textContent === 'Importing').click(), 1)`);
    const tips = await h.modal();
    expect(/Photos, videos and documents….*A whole collection.*A few photos as memories.*Albums.*Recently deleted/.test(tips) && !/all your photos in one file|Add photos\)/.test(tips), `Tips: ${tips.slice(0, 1500)}`);
    await shot('tips');
    expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ').slice(0, 500)}`);
  } finally {
    if (b) await b.close();
    await s.stop();
    rm(dir);
  }
}

// ---------- small things ----------
async function small({ withDemo, shots }) {
  await withDemo('pvsmall', async (b) => {
    await b.waitFor('window.__allmylifeUndo && __allmylifeUndo.lib && __allmylifeUndo.lib.state().loaded', 12000);
    // Importing needs the desktop app: a browser's menu doesn't offer it.
    expect(await b.ev(`document.querySelector('#menu [data-act="import-photos"]').hidden`), 'the browser’s menu offers an import it can’t do');
    // Two photos in one month: their stack says how many, inside its own picture.
    const rec = (id, taken) => ({ id, kind: 'photo', origin: 'import:few', file: `photos/${id}.jpg`, state: 'stored', w: 4, h: 3, bytes: 1000, shows: 1, on_timeline: 1, taken, taken_from: 'exif' });
    await D.testOp(b.port, 'write', { by: 'import:few', items: [rec('few00001', '2012-06-05T10:00:00'), rec('few00002', '2012-06-09T10:00:00'), rec('few00003', '2014-01-09T10:00:00')] });
    await b.ev(`(__allmylifeUndo.change((d) => { d.layers.unshift({ id: 'l_ph', name: 'Photos', icon: '', color: '#3f7d78', kind: 'moment', size: 100 }); d.settings.photosLayer = 'l_ph'; }, 'Layer'), 1)`);
    await b.ev('__allmylifeUndo.lib.load(false)');
    await b.ev(`__allmylifeUndo.lib.change('Caption', [['set', 'few00003', 'caption', 'Snow']])`); // a change of its own makes the layer's days
    await b.waitFor(`document.querySelectorAll('#lanes [data-dl="l_ph"][data-dlm]').length > 0`, 8000).catch(() => { throw new Error('the Photos layer has no stack'); });
    const at = await b.ev(`(() => { const r = (x) => x.getBoundingClientRect(); const m = document.querySelector('#lanes [data-dl="l_ph"][data-dlm]'); const t = [...m.querySelectorAll('text')].find((x) => /^\\d+$/.test(x.textContent.trim())); return { n: t && t.textContent.trim(), in: !!t && r(t).top >= r(m).top - 1 && r(t).bottom <= r(m).bottom + 1 }; })()`);
    expect(at.n && at.in, `the number of a stack: ${JSON.stringify(at)}`);
    if (shots) {
      await b.ev(`document.querySelector('#lanes [data-dl="l_ph"][data-dlm]').scrollIntoView({ block: 'center' }), 1`);
      await sleep(300);
      await b.shot(path.join(shots, 'keep-day-layer.png'));
    }
  }, { env: { ALLMYLIFE_TEST_HOOKS: '1' }, allowErrors: true }); // the pictures' files aren't there
  // What an import of photos only says it added, of one video, of both.
  const t = L.setting('pvsmall-added');
  const s = await D.startServer(t.dir);
  try {
    const c = L.client(s.port);
    await c.folder(t.pv);
    const only = path.join(t.box, 'Only photos');
    fs.mkdirSync(only);
    for (let i = 0; i < 3; i++) fs.writeFileSync(path.join(only, `p${i}.bmp`), picture(t.a.root, 100 + i));
    await c.plan(only);
    await c.run({});
    const said = (await c.ok('GET', '/import')).job;
    eq([said.added, said.videos], [3, 0], 'photos only');
  } finally {
    await s.stop();
    t.end();
  }
}

// ---------- two pages restore two backups ----------
async function restorePages({ shots } = {}) {
  const B = require('./browser.cjs');
  const dir = D.seedDir('restorepages');
  let s;
  const pages = [];
  try {
    s = await D.startServer(dir);
    const caption = () => D.readDb(dir).items.pa000001.caption;
    const zip = async (words) => {
      await D.testOp(s.port, 'write', { by: 'bg', items: [{ id: 'pa000001', caption: words }] });
      return (await D.request(s.port, 'GET', '/api/backup.zip')).buf.toString('base64');
    };
    const [one, two] = [await zip('Backup one'), await zip('Backup two')];
    await D.testOp(s.port, 'write', { by: 'bg', items: [{ id: 'pa000001', caption: 'Now' }] });
    for (let i = 0; i < 2; i++) {
      const b = await B.open({ port: s.port, dataDir: dir, attach: true, width: 1280, height: 860 });
      pages.push(b);
      await b.waitFor('window.__allmylifeUndo && __allmylifeUndo.lib && __allmylifeUndo.lib.state().loaded', 20000);
    }
    const [a, b] = pages;
    // The first window has sent its library when the second starts: its save waits until that one is done.
    await a.ev(`(() => { const real = window.fetch; let sent = false; window.__go = null; window.fetch = async (u, o = {}) => {
      if (sent && !window.__went && o.method === 'PUT') { await new Promise((r) => (window.__go = r)); window.__went = true; }
      const r = await real(u, o);
      if (/library\\/restore$/.test(u) && o.method === 'PUT') sent = true;
      return r;
    }; })(), 1`);
    const restore = async (p, b64) => {
      await p.ev(`(() => { const raw = atob(${JSON.stringify(b64)}); const u = Uint8Array.from(raw, (c) => c.charCodeAt(0)); const dt = new DataTransfer(); dt.items.add(new File([u], 'AllMyLife backup 2026-12-20.zip', { type: 'application/zip' })); const i = document.querySelector('#importFile'); i.files = dt.files; i.dispatchEvent(new Event('change')); })(), 1`);
      await p.waitFor(`/Replace your timeline/.test(document.querySelector('#modalCard').innerText)`, 15000);
      await p.click('#modal [data-yes]');
    };
    await restore(a, one);
    await a.waitFor('!!window.__go', 20000).catch(() => { throw new Error('the first window never came to its save'); });
    const says = (p) => p.ev(`document.querySelector('#toast').hidden ? '' : document.querySelector('#toast').innerText`);
    const sayIt = (p, words, what) => p.waitFor(`!document.querySelector('#toast').hidden && ${words}.test(document.querySelector('#toast').innerText)`, 15000).catch(async () => { throw new Error(`${what}: “${await says(p)}”, and the dialog “${await p.ev(`document.querySelector('#modal').hidden ? '' : document.querySelector('#modalCard').innerText`)}”`); });
    const was = caption();
    await restore(b, two);
    await sayIt(b, /Another AllMyLife window is restoring a backup/, 'the second window, while the first restores');
    if (shots) await b.shot(path.join(shots, 'keep-restore-second.png'));
    eq([caption(), await b.ev('__allmylifeUndo.lib.state().restore')], [was, null], 'after the second window’s try');
    await a.ev('window.__go(), 1');
    await sayIt(a, /^Backup restored/, 'the first window');
    await waitFor(() => caption() === 'Backup one', 'the first window’s backup');
    // It is over: the other window can (once it has the latest). It goes away in the middle of that: the first one can again.
    const latest = async (p) => {
      await p.reload();
      await p.waitFor('window.__allmylifeUndo && __allmylifeUndo.lib && __allmylifeUndo.lib.state().loaded', 20000);
      await p.ev('__allmylifeUndo.save()');
    };
    await latest(b);
    await b.ev(`(() => { const real = window.fetch; window.fetch = (u, o = {}) => (/restore-file/.test(u) ? new Promise(() => { window.__stuck = true; }) : real(u, o)); })(), 1`);
    await restore(b, two);
    await b.waitFor('window.__stuck', 15000).catch(async () => { throw new Error(`the second window can’t restore after the first: “${await says(b)}”`); });
    await latest(a);
    await restore(a, two);
    await sayIt(a, /Another AllMyLife window is restoring a backup/, 'the first window, while the second restores');
    pages.splice(1, 1);
    await b.close();
    await restore(a, two);
    await sayIt(a, /^Backup restored/, 'the first window, once the other one went away in the middle of it');
    await waitFor(() => caption() === 'Backup two', 'its backup');
    eq(fs.existsSync(path.join(dir, 'library.restore.db')), false, 'the backup’s library, left behind');
  } finally {
    for (const p of pages) await p.close();
    if (s) await s.stop();
    rm(dir);
  }
}

module.exports = { ready, bytesOf, pageOn, small, truth, wayIn, restorePages, settings, large, restoreTwo, move, kills, mirror, bring, check };
