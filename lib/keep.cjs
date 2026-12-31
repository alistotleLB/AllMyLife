/*
 * Looking after the photo library's files, as the server sees it: moving Photos and Videos to another folder or
 * drive, its mirror backup, bringing the pictures back from that backup, Check library's full check, and optimizing
 * the photos that are there already. The work itself is lib/keep-engine.cjs's, in a process of its own; what is remembered is lib/library-keep.cjs's.
 * Part of lib/imports.cjs, which answers /api/library/keep… with it: one long job at a time, imports included.
 *
 * The rules: nothing is deleted without the person's yes (the old folder's copies, and those a cancelled move
 * made; the full-size photos optimized ones take the place of); the backup is only ever added to; a move switches
 * only once every file is in the new folder, whole.
 *
 * What the page shows, `job`: { kind: 'move' | 'bring' | 'mirror' | 'check' | 'clear' | 'trim' | 'optimize', phase, done, total, bytes,
 * bytesTotal, secondsLeft, why, result }. phase: 'looking' | 'copying' | 'finishing' | 'removing' | 'deleting' |
 * 'checking' | 'optimizing' | 'stopping' while it works; 'paused' (a move or an optimizing, which goes on where it
 * was), 'stopped', 'done'.
 */
'use strict';
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const F = require('./pvfolder.cjs');
const { createWork } = require('./job-process.cjs');
const { heal, LOG: OPTIMIZED } = require('./keep-optimize.cjs');
const { docWhole } = require('./keep-engine.cjs');

const RELAY = new Set(['keepFiles', 'keepSum', 'keepPrint', 'docsEdited', 'docsKnew', 'keepGone', 'keepNamed', 'importPrints', 'importTaken', 'optimizeSum', 'optimizeFiles', 'optimizeCan', 'optimizeAt', 'optimizeApply', 'optimizeKept', 'optimizeRevert', 'optimizeIts', 'optimizeMeans', 'optimizeOwns', 'optimizeHeld', 'optimizeGone', 'optimizeNow']);
const WORKER = path.join(__dirname, '..', 'electron', 'library-worker.cjs');
const STOPS_WITHIN = 15000;
const QUICK = 64 * 1024; // as in scan.cjs
const IDLE = new Set(['paused', 'stopped', 'done']);
const PAUSES = new Set(['move', 'bring', 'optimize']); // these go on where they were
const MOVING = 'moving.json';
const MIRROR = 'mirror.json';
const newId = () => crypto.randomBytes(12).toString('hex');
const wrong = (message, status = 422) => Object.assign(new Error(message), { status });
const BUSY = {
  move: 'AllMyLife is moving your photos, videos and documents to another folder. Try again when it has finished.',
  bring: 'AllMyLife is bringing your photos, videos and documents back. Try again when it has finished.',
  mirror: 'AllMyLife is backing up your photos, videos and documents. Stop that first, or try again when it has finished.',
  check: 'AllMyLife is checking your photos, videos and documents. Stop that first, or try again when it has finished.',
  optimize: 'AllMyLife is optimizing your photos. Pause that first, or try again when it has finished.',
  clear: 'AllMyLife is deleting the old folder’s copies. Try again when it has finished.',
  trim: 'AllMyLife is deleting full-size photos from your backup. Stop that first, or try again when it has finished.',
};

/*
 * with: what imports.cjs shares: host(), folder(fresh), folderChanged(), offered(token, key), suggested(),
 * others() (why no long job may start now, or nothing), unfinished() (the sources of an import that isn't
 * finished), quiet(fn) (runs fn while nothing writes in Photos and Videos), busyChanged(), edited() (documents were
 * edited in another program: what was seen of them has to be seen again).
 */
function createKeep({ dataDir, library, with: app }) {
  let job = null;
  let held = false;
  let heldFor = null;
  let epoch = 0;
  let missing = null; // the last look at what the backup doesn't have: { files, jpegs, lost, bytes, at }
  let comparing = false;

  const work = createWork({
    // The browser version has no Electron: an ordinary Node process does the same.
    spawn: () => (app.host() || require('./import-host.cjs')).spawn(WORKER, { ...process.env, ALLMYLIFE_WORK: 'keep' }),
    answer: ({ op, args }) => {
      if (!RELAY.has(op)) throw new Error(`not allowed: ${op}`);
      return library.call(op, args);
    },
    onEvent: (e) => {
      if (job && !IDLE.has(job.phase) && job.phase !== 'stopping') job = { ...job, ...e };
    },
  });
  const active = () => !!job && !IDLE.has(job.phase);
  // One thing begins at a time: from the first look until its job is there (or it was refused), nothing else does.
  let starting = false;
  const alone = (fn) => async (q) => {
    if (starting) throw wrong('AllMyLife is just starting something else with your photos, videos and documents. Try again in a moment.', 409);
    starting = true;
    try {
      return await fn(q);
    } finally {
      starting = false;
    }
  };
  let jobs = 0; // each start and each end has a number (n): what the page has shown is that very end
  // Ends that list files and that nobody has seen, when another kind of job began: each comes back once that one's is let go.
  let unseen = [];
  const ended = (j) => !!j && ['done', 'stopped'].includes(j.phase);
  const about = (j) => (['move', 'bring'].includes(j.kind) ? 'move' : j.kind);
  function set(next) {
    if (next && ended(job) && !ended(next) && Object.values(job.result || {}).some((v) => Array.isArray(v) && v.length)) unseen.push(job);
    if (next) unseen = unseen.filter((j) => about(j) !== about(next));
    job = next && { ...next, n: ++jobs };
    app.busyChanged();
  }
  const get = () => library.call('keepGet');
  const put = (key, value, ids) => library.call('keepSet', { key, value, ids });
  const mark = async (dir, name) => {
    try {
      return JSON.parse(await fsp.readFile(path.join(dir, F.HOME, name), 'utf8'));
    } catch {
      return null;
    }
  };
  function writeMark(dir, name, what) {
    fs.mkdirSync(path.join(dir, F.HOME), { recursive: true });
    const at = path.join(dir, F.HOME, name);
    fs.writeFileSync(`${at}.tmp`, JSON.stringify({ app: 'AllMyLife', ...what, made: new Date().toISOString() }, null, 2));
    fs.renameSync(`${at}.tmp`, at);
  }
  // A folder of ours where it is today (its drive may have another letter), or null: its drive isn't connected.
  async function find(x, name) {
    if (!x || !x.dir) return null;
    const ours = async (dir) => ((await mark(dir, name)) || {}).id === x.id;
    if (await ours(x.dir)) return x.dir;
    const at = F.findOnVolume(x.dir, x.vol);
    return at && (await ours(at)) ? at : null;
  }
  // The same for the page, which asks every second: looked at every few seconds only.
  const seen = new Map();
  async function isThere(x, name) {
    const k = `${name}:${x.id}:${x.dir}`;
    if (!seen.has(k) || Date.now() - seen.get(k).at > 4000) seen.set(k, { at: Date.now(), there: !!(await find(x, name)) });
    return seen.get(k).there;
  }

  function free() {
    if (!library.on) throw wrong(library.refusal, 423);
    if (held) throw wrong('AllMyLife is busy with your memories folder. Try again in a moment.', 503);
    if (active()) throw wrong(BUSY[job.kind], 409);
    const other = app.others();
    if (other) throw wrong(other, 409);
  }
  const desktop = () => {
    if (!app.host()) throw wrong('This needs the AllMyLife desktop app.', 409);
  };
  const same = (was) => {
    if (epoch !== was) throw wrong('Another library was brought back meanwhile.', 409);
    if (held) throw wrong('AllMyLife is busy with your memories folder. Try again in a moment.', 503);
  };
  // Follows a job to its end. finish(result) → what the page shows then.
  function follow(kind, run, finish) {
    const now = epoch;
    set({ kind, phase: 'looking', done: 0, total: 0, bytes: 0, bytesTotal: 0 });
    // (Two never look after the same files: what heals the library stops at once now that this job is set.)
    // (Stopped while it waited: it doesn't begin.)
    Promise.resolve(healing).then(() => (epoch !== now || job.phase === 'stopping' ? { state: 'stopped', why: held ? heldFor : 'you' } : run())).then(
      async (r) => {
        if (epoch !== now) return;
        const next = await finish(r);
        missing = null; // (what it said was about the folders as they were)
        if (epoch === now) set(next);
      },
    ).catch((err) => {
      if (epoch !== now) return;
      console.error(`  Photos and Videos: ${err.message}`);
      set({ kind, phase: PAUSES.has(kind) ? 'paused' : 'stopped', why: held ? heldFor : 'trouble' });
    }).finally(() => work.rest());
  }
  const over = (kind, r) => ({ kind, phase: r.state === 'done' ? 'done' : 'stopped', why: r.why || null, result: r });

  // ─── choosing a folder ───
  // What is wrong with a folder for a new home or a backup, in plain words, or null.
  async function problemWith(target, { what, pv, known, libraryId }) {
    const clash = (dir) => !!dir && F.reallyOverlap(target, dir);
    const p = F.problemWith(target, { dataDir, appDirs: (app.host() && app.host().appDirs) || [], libraryId, pvId: pv.id });
    if (p) return p;
    const m = await mark(target, MIRROR);
    if (what === 'mirror') {
      if (clash(pv.dir)) return 'That folder and your Photos and Videos folder are one inside the other. A backup has to be somewhere else.';
      if (m && m.libraryId !== libraryId) return 'That folder already holds the backup of another AllMyLife library. Pick a different folder.';
      if (known.pvOld && clash(known.pvOld.dir)) return 'That’s where your photos, videos and documents were before the move. Decide about the old copies first.';
    } else {
      if (pv.state === 'ok' && F.samePath(target, pv.dir)) return 'Your photos, videos and documents are already in that folder.';
      if (pv.state === 'ok' && clash(pv.dir)) return 'That folder and your Photos and Videos folder are one inside the other. Pick a folder somewhere else.';
      if (m || (known.mirror && clash(known.mirror.dir))) return 'That’s where the backup of your photos, videos and documents is. Pick a different folder.';
    }
    if (known.pvMove && clash(known.pvMove.dir) && what === 'mirror') return 'Your photos, videos and documents are being moved to that folder. Pick a different one.';
    for (const s of await app.unfinished()) if (clash(s)) return 'An import that isn’t finished yet reads from that folder. Finish or cancel it first, or pick a different folder.';
    // Someone else's files are never written among: a folder is empty, or already ours.
    const ours = m || F.readMark(target) || (known.pvMove && ((await mark(target, MOVING)) || {}).id === known.pvMove.id);
    if (!ours) {
      const names = await fsp.readdir(target).catch((err) => (err.code === 'ENOENT' ? [] : null));
      if (!names) return 'AllMyLife can’t open that folder. Pick a different one.';
      if (names.some((n) => !/^(desktop\.ini|thumbs\.db|\.ds_store)$/i.test(n) && n !== F.HOME)) return `There are already other files in ${target}. Pick an empty folder.`;
    }
    return null;
  }
  async function targetFor(what, picked) {
    if (what !== 'mirror') return F.resolveTarget(picked);
    if (await mark(picked, MIRROR)) return picked;
    let names = [];
    try {
      names = fs.readdirSync(picked);
    } catch {}
    return names.length || path.dirname(path.resolve(picked)) === path.resolve(picked) ? path.join(picked, 'AllMyLife backup') : picked;
  }
  async function look(what, q) {
    if (!library.on) throw wrong(library.refusal, 423);
    const picked = q.suggested ? (await app.suggested()).dir : app.offered(q.folder, 'dir');
    const [pv, known, { libraryId }] = [await app.folder(true), await get(), await library.call('info')];
    const dir = await targetFor(what, picked);
    const vol = F.volumeOf(fs.existsSync(dir) ? dir : picked);
    return { dir, free: await F.freeOn(dir), cloud: await F.cloudOf(dir), sameDrive: !!vol && vol === F.volumeOf(pv.dir && pv.state === 'ok' ? pv.dir : dataDir), // (no photos yet: your memories' own drive)
      files: known.files, videos: known.videos, documents: known.documents, bytes: known.bytes, problem: await problemWith(dir, { what, pv, known, libraryId }) };
  }

  // ─── moving, and bringing back from the backup (a move whose source is the backup) ───
  async function begin(kind, q) {
    desktop();
    free();
    const now = epoch;
    const pv = await app.folder(true);
    const known = await get();
    if (known.pvMove) throw wrong('An earlier move isn’t finished. Continue or cancel it first.', 409);
    if (known.pvOld && await find(known.pvOld, 'folder.json')) throw wrong('Decide about the old folder’s copies first.', 409);
    let from = null;
    if (kind === 'bring') {
      if (pv.state === 'ok') throw wrong('Your Photos and Videos folder is there. Nothing has to be brought back.', 409);
      from = await backupAt(q);
    } else {
      if (pv.state === 'none') throw wrong('There are no photos and videos to move yet.', 409);
      if (pv.state === 'gone') throw wrong('Your Photos and Videos folder can’t be reached. Connect its drive, then try again.', 409);
      await settled(pv);
    }
    const t = await look(kind, q);
    if (t.problem) throw wrong(t.problem);
    if (from && F.reallyOverlap(t.dir, from.dir)) throw wrong('That’s where the backup of your photos, videos and documents is. Pick a different folder.');
    const { libraryId } = await library.call('info');
    free();
    same(now);
    const id = newId();
    const made = !fs.existsSync(t.dir);
    try {
      writeMark(t.dir, MOVING, { what: 'AllMyLife is moving photos and videos into this folder. Please leave it as it is until that has finished.', id, libraryId });
    } catch (err) {
      throw wrong(err.code === 'ENOSPC' ? 'That drive is full.' : 'AllMyLife can’t save in that folder. Pick another one.');
    }
    await put('pvMove', { dir: t.dir, id, key: newId(), vol: F.volumeOf(t.dir), started: new Date().toISOString(), made, from });
    run(kind);
  }
  // Files an emptying set aside in this folder can only be put back in this folder.
  async function settled(pv) {
    if ((await library.call('emptyLeft')).some((x) => x.folder === pv.id)) throw wrong('AllMyLife is still finishing deleting photos. Open your Personal Media Library and run Check library, then try again.', 409);
  }
  // The backup the person picked (or the one that is known), or why it can't be used.
  async function backupAt(q) {
    const { libraryId } = await library.call('info');
    const known = (await get()).mirror;
    let dir = q.backup ? app.offered(q.backup, 'dir') : await find(known, MIRROR);
    if (!dir) throw wrong('The backup can’t be reached. Connect its drive, or choose its folder.', 409);
    if (!(await mark(dir, MIRROR)) && (await mark(path.join(dir, 'AllMyLife backup'), MIRROR))) dir = path.join(dir, 'AllMyLife backup');
    const m = await mark(dir, MIRROR);
    if (!m) throw wrong('That isn’t a backup of your photos, videos and documents. Choose the folder AllMyLife made the backup in.');
    if (m.libraryId !== libraryId) throw wrong('That’s the backup of another AllMyLife library.');
    return { dir, id: m.id, vol: F.volumeOf(dir) };
  }
  function run(kind) {
    let from;
    let to;
    let move;
    const start = async () => {
      move = (await get()).pvMove;
      const pv = await app.folder(true);
      const { libraryId } = await library.call('info');
      if (move.from) {
        if (pv.state === 'ok') return { state: 'stopped', why: 'back' }; // the folder itself is there again
        const dir = await find(move.from, MIRROR);
        from = dir && { dir, id: move.from.id, mark: MIRROR };
      } else from = pv.state === 'ok' ? { dir: pv.dir, id: pv.id, mark: 'folder.json' } : null;
      const dir = await find(move, MOVING);
      to = dir && { dir, id: move.id, key: move.key, mark: MOVING };
      if (!from || !to) return { state: 'stopped', why: from ? 'target-gone' : 'source-gone' };
      // (Files that were being saved in that very moment: looked at again, a few times.)
      const round = async (fn) => {
        for (let n = 1; ; n++) {
          await notice(); // (edited meanwhile)
          if (job.phase === 'stopping') return { state: 'stopped', why: 'you' };
          const r = await fn();
          if (n === 3 || r.why !== 'failed' || !r.names.every((x) => x.why === 'changed')) return r;
        }
      };
      const first = await round(() => work.call('move', { from, to }));
      if (first.state !== 'done') return first;
      if (job.phase === 'stopping') return { state: 'stopped', why: 'you' }; // between the two
      // The last look and the switch: whatever adds a picture waits these few seconds.
      const now = epoch;
      return round(() => app.quiet(async () => {
        same(now);
        const { reverts, laters, ...last } = await work.call('move', { from, to, final: true, all: !!move.from });
        if (last.state !== 'done') return last;
        if (move.from && (await app.folder(true)).state === 'ok') return { state: 'stopped', why: 'back' };
        same(now);
        // Still that very folder? Another drive under its letter must not become Photos and Videos.
        if (((await mark(to.dir, MOVING)) || {}).id !== move.id) return { state: 'stopped', why: 'target-gone' };
        F.writeMark(to.dir, { id: move.id, libraryId }, { make: false });
        await library.call('keepMoved', { dir: to.dir, id: move.id, vol: F.volumeOf(to.dir), old: move.from ? null : { dir: pv.dir, id: pv.id, vol: F.volumeOf(pv.dir) }, small: !!move.from, reverts, laters });
        app.folderChanged();
        for (const n of [MOVING, 'moving.log']) await fsp.rm(path.join(to.dir, F.HOME, n), { force: true }).catch(() => {});
        if (move.from) {
          const { mirror: last } = await get();
          const was = last && last.id === from.id ? last : { named: false };
          await put('mirror', { ...was, dir: from.dir, id: from.id, vol: F.volumeOf(from.dir) }); // (another backup than before: nobody knows when it was made, or what differs in it)
        }
        return last;
      }));
    };
    follow(kind, start, (r) => (r.state === 'done' && (r.older || r.another) && notice(), r.state === 'done' ? { kind, phase: 'done', dir: to.dir, result: r } : { kind, phase: 'paused', why: held ? heldFor : r.why, dir: move.dir, result: r }));
  }
  // q.anyway: the person was told what the backup doesn't have, and goes on.
  async function goOn(q = {}) {
    desktop();
    free();
    const { pvMove: move, optimizing } = await get();
    if (!move && optimizing) {
      if (q.anyway) asked(q, { id: optimizing.from }); // (told about this one, not about another that was begun since)
      await readyToOptimize();
      if (!q.anyway) await stillBacked();
      free();
      return runOptimize(!q.anyway);
    }
    if (!move) throw wrong('There is no move to continue.', 404);
    const pv = await app.folder(true);
    if (!move.from && pv.state === 'ok') await settled(pv);
    free();
    run(move.from ? 'bring' : 'move');
  }
  // A yes counts for the folder that was shown with the question: another window may have gone on meanwhile.
  function asked(q, x) {
    if (!q || q.id !== x.id) throw wrong('This changed in another window meanwhile, so nothing was done. Look again, then decide.', 409);
  }
  // The photos stay where they are; the copies this move made go (the person was told so).
  async function cancelMove(q) {
    const now = epoch;
    if (held) throw wrong('AllMyLife is busy with your memories folder. Try again in a moment.', 503);
    const move = (await get()).pvMove;
    if (!move) throw wrong('There is no move to cancel.', 404);
    asked(q, move);
    if (active()) {
      if (!['move', 'bring'].includes(job.kind)) throw wrong(BUSY[job.kind], 409);
      if (job.phase === 'finishing') throw wrong('The move is just finishing. Try again in a moment.', 409);
      await stop('cancel');
      if (active()) throw wrong('The drive is slow to answer, so the move is still stopping. Try again in a moment.', 409); // (never two at work in one folder)
    }
    same(now);
    if (!(await get()).pvMove) throw wrong('The move had just finished.', 409);
    const other = app.others();
    if (other) throw wrong(other, 409);
    const dir = await find(move, MOVING);
    // The folder the copies were made from: with it away, they may be the only ones, so they stay.
    const pv = await app.folder(true);
    const back = move.from && (await find(move.from, MIRROR));
    const from = move.from ? back && { dir: back, id: move.from.id, mark: MIRROR } : pv.state === 'ok' ? { dir: pv.dir, id: pv.id, mark: 'folder.json' } : null;
    follow(move.from ? 'bring' : 'move', async () => {
      if (!dir || !from) return { state: 'done', left: dir ? 'only' : 'left' };
      const r = await work.call('undoMove', { from, to: { dir, id: move.id, key: move.key, mark: MOVING } });
      if (r.state === 'done' && move.made) await fsp.rmdir(dir).catch(() => {}); // (only when it is empty)
      return r;
    }, async (r) => {
      if (r.state !== 'done') return { kind: move.from ? 'bring' : 'move', phase: 'paused', why: held ? heldFor : r.why, dir: move.dir, result: r };
      await put('pvMove', null);
      return r.left || r.kept ? { kind: 'move', phase: 'stopped', why: r.left || 'kept', dir: move.dir, result: r } : null;
    });
  }

  // ─── the old folder ───
  async function old(q) {
    const { pvOld, mirror } = await get();
    if (!pvOld) throw wrong('There is no old folder any more.', 404);
    asked(q, pvOld);
    if (!q.remove) return void (await put('pvOld', null));
    free();
    const pv = await app.folder(true);
    if (pv.state !== 'ok') throw wrong('Your Photos and Videos folder can’t be reached. Connect its drive, then try again.', 409);
    const dir = await find(pvOld, 'folder.json');
    if (!dir) throw wrong('The old folder can’t be reached. Connect its drive, then try again.', 409);
    if (F.reallyOverlap(dir, pv.dir) || (mirror && F.reallyOverlap(dir, mirror.dir))) throw wrong('That folder is in use, so nothing in it was deleted.', 409);
    free();
    follow('clear', () => work.call('clear', { old: { dir, id: pvOld.id, mark: 'folder.json' }, now: { dir: pv.dir, id: pv.id, mark: 'folder.json' } }), async (r) => {
      if (r.state === 'done') await put('pvOld', null);
      return { ...over('clear', r), dir };
    });
  }

  // ─── the mirror backup ───
  async function chooseMirror(q) {
    desktop();
    free();
    const now = epoch;
    const pv = await app.folder(true);
    if (pv.state !== 'ok') throw wrong(pv.state === 'none' ? 'There are no photos and videos to back up yet.' : 'Your Photos and Videos folder can’t be reached. Connect its drive, then try again.', 409);
    const t = await look('mirror', q);
    if (t.problem) throw wrong(t.problem);
    const { libraryId } = await library.call('info');
    free();
    same(now);
    const id = ((await mark(t.dir, MIRROR)) || {}).id || newId();
    try {
      writeMark(t.dir, MIRROR, { what: 'A backup of the photos and videos of an AllMyLife library. Please leave this folder (.allmylife) here.', id, libraryId });
    } catch (err) {
      throw wrong(err.code === 'ENOSPC' ? 'That drive is full.' : 'AllMyLife can’t save in that folder. Pick another one.');
    }
    missing = null;
    const { mirror: was } = await get();
    await put('mirror', { dir: t.dir, id, vol: F.volumeOf(t.dir), ...(was && was.id === id ? { doubt: was.doubt, unsure: was.unsure, named: was.named } : {}) });
    return backUp();
  }
  async function bothSides() {
    const pv = await app.folder(true);
    const { mirror } = await get();
    const dir = await find(mirror, MIRROR);
    return { mirror, from: pv.state === 'ok' ? { dir: pv.dir, id: pv.id, mark: 'folder.json' } : null, to: dir && { dir, id: mirror.id, mark: MIRROR } };
  }
  // named: doubt names every file whose copy there is another one. Without it (an earlier version only counted some of
  // them), each document is looked into, whatever its size and time, until a backup got through them all.
  async function toLookInto(mirror) {
    const out = [];
    for (let after = ''; !mirror.named; ) {
      const rows = await library.call('docsStored', { after, limit: 1000 });
      if (!rows.length) break;
      after = rows[rows.length - 1].id;
      for (const r of rows) out.push(r.file);
    }
    return out;
  }
  async function backUp() {
    free();
    const { mirror, from, to } = await bothSides();
    if (!mirror) throw wrong('Choose where the backup goes first.', 409);
    if (!from) throw wrong('Your Photos and Videos folder can’t be reached. Connect its drive, then try again.', 409);
    if (!to) throw wrong('The backup can’t be reached. Connect its drive, then try again.', 409);
    free();
    const { files } = await get();
    missing = null;
    let at = new Date().toISOString();
    follow('mirror', async () => {
      await notice();
      await new Promise((r) => setTimeout(r, 2)); // (what was just noticed is in this run: edited before it began)
      at = new Date().toISOString();
      const look = await toLookInto(mirror);
      return job.phase === 'stopping' ? { state: 'stopped', why: 'you' } : work.call('mirror', { from, to, docs: mirror.docs || null, left: mirror.left || [], doubt: mirror.doubt || [], look });
    }, async (r) => {
      // Saved in Word while it was copying: not damaged. The next run has them, and this one says that it hasn't (edited).
      if (r.state === 'done') {
        await notice();
        const now = new Set(await library.call('docsEdited', { since: at }));
        const without = (k, those = () => true) => {
          const names = r[`${k}Names`];
          const left = names.filter((x) => !those(x) || !now.has(`pv/${x.rel}`));
          return { [k]: r[k] - (names.length - left.length), [`${k}Names`]: left };
        };
        r = { ...r, ...without('changed'), ...without('unsure'), ...without('failed', (x) => x.why === 'changed') };
        const said = new Set([...r.changedNames, ...r.unsureNames, ...r.failedNames].map((x) => `pv/${x.rel}`));
        r.edited = new Set([...now, ...r.left].filter((f) => !said.has(f))).size;
      }
      const { left: undone = [], doubt = mirror.doubt || [], ...said } = r; // (documents it still lacks: counted, not named to the page)
      r = said;
      const next = { ...mirror, dir: to.dir, vol: F.volumeOf(to.dir) || mirror.vol };
      if (r.state === 'done') Object.assign(next, { at, failed: r.failed, changed: r.changed, unsure: r.unsure, last: null, docs: at, left: undone, doubt, named: !!mirror.named || !r.failed });
      else Object.assign(next, { last: { why: held ? heldFor : r.why, at }, doubt });
      await put('mirror', next);
      return { ...over('mirror', { ...r, added: (await get()).files > files }), ...(held ? { why: heldFor } : {}) };
    });
  }
  // The full-size photos in it that optimized ones took the place of: only when the person asks.
  // q: the backup and the photos (key) they were shown.
  async function trim(q) {
    desktop();
    free();
    const now = epoch;
    const { mirror, from, to } = await bothSides();
    if (!mirror) throw wrong('There is no backup of your photos, videos and documents.', 409);
    asked(q, mirror);
    if (q.dir !== mirror.dir) asked(null, mirror); // (a copy of a backup has the same id)
    if (!from) throw wrong('Your Photos and Videos folder can’t be reached. Connect its drive, then try again.', 409);
    if (!to) throw wrong('The backup can’t be reached. Connect its drive, then try again.', 409);
    if (F.reallyOverlap(from.dir, to.dir)) throw wrong('That folder is in use, so nothing in it was deleted.', 409);
    const { pvMove, optimizing } = await get();
    if (pvMove) throw wrong('Finish or cancel the move of your photos, videos and documents first.', 409);
    if (optimizing) throw wrong('Your photos are still being optimized. Finish or stop that first.', 409);
    free();
    same(now);
    missing = null;
    follow('trim', () => work.call('trim', { from, to, key: q.key }), (r) => ({ ...over('trim', r), ...(held ? { why: heldFor } : {}) }));
  }
  // What the backup doesn't have, found out quietly while the person looks at it.
  // mine: asked by a job that is just starting.
  // of: the library it was about (asOf).
  const asOf = ({ files, bytes, edited }) => `${files}:${bytes}:${edited}`;
  let anew = null; // asked for ('now') while an earlier one was still looking: that one's answer is too old, and it looks once more
  async function compareNow(of, mine) {
    if (comparing || (starting && !mine) || active() || held || app.others() || !library.on) return;
    comparing = true;
    const now = epoch;
    try {
      const { mirror, from, to } = await bothSides();
      if (!from || !to || active()) return;
      const r = await work.call('compare', { from, to, docs: mirror.docs || null, left: mirror.left || [], doubt: mirror.doubt || [] });
      if (epoch === now && !anew && r.state === 'done') missing = { files: Math.max(r.missing, mirror.named ? 0 : mirror.unsure || 0), jpegs: r.jpegs, lost: r.lost, bytes: r.bytes, full: r.full, fullBytes: r.fullBytes, key: r.key, at: Date.now(), of };
    } catch (err) {
      console.error(`  Backup of Photos and Videos: ${err.message}`);
    } finally {
      comparing = false;
      work.rest();
      const next = anew;
      anew = null;
      if (next && epoch === now) compareNow(next);
    }
  }

  // ─── the full check ───
  async function check() {
    free();
    const pv = await app.folder(true);
    free();
    const at = new Date().toISOString();
    follow('check', async () => (await notice(), job.phase === 'stopping') ? { state: 'stopped', why: 'you' } : work.call('check', { pv: pv.state === 'ok' ? { dir: pv.dir, id: pv.id, mark: 'folder.json' } : null, photosDir: path.join(dataDir, 'photos') }), async (r) => {
      if (r.state === 'done') await put('lastCheck', { at, checked: r.checked, changed: r.changed, missing: r.missing, unread: r.unread, away: r.away }, [...r.changedNames, ...r.unreadNames].map((x) => x.id));
      if (r.edited) notice();
      return over('check', r);
    });
  }

  // ─── optimizing the photos that are there already (lib/keep-optimize.cjs) ───
  async function readyToOptimize() {
    desktop();
    free();
    const pv = await app.folder(true);
    if (pv.state !== 'ok') throw wrong(pv.state === 'none' ? 'There are no photos to optimize yet.' : 'Your Photos and Videos folder can’t be reached. Connect its drive, then try again.', 409);
    const known = await get();
    if (known.pvMove) throw wrong('Finish or cancel the move of your photos, videos and documents first.', 409);
    if (known.pvOld) throw wrong('Decide about the old folder’s copies first.', 409);
    await settled(pv);
    return { pv, known };
  }
  // Full-size photos go because the person was told that their backup has them all: is that still so, now?
  // (Only the JPEGs: nothing else is made smaller.)
  async function stillBacked() {
    const known = await get();
    const { mirror } = known;
    const there = !!mirror && !!mirror.at && !!(await find(mirror, MIRROR));
    // (The files themselves, once more: one may have gone from the backup while the question was open.)
    for (let i = 0; comparing && i < 400; i++) await new Promise((r) => setTimeout(r, 25));
    missing = null;
    if (there) await compareNow(asOf(known), true);
    const m = missing;
    if (!m || m.jpegs) throw wrong('Your backup isn’t as it was a moment ago, so nothing was done. Try again to see what’s missing.', 409);
  }
  // q: what the person was shown: { photos: how many, key: which ones (an older page doesn't say), anyway: that their backup may not have them all }.
  async function optimize(q = {}) {
    const now = epoch;
    const { known } = await readyToOptimize();
    if (known.optimizing) throw wrong('Your photos are being optimized already. Continue that.', 409);
    // (Which photos the yes is for is settled here: nothing that comes while the backup is looked at joins them.)
    const { photos, ids, key, from } = await library.call('optimizeAsk', {});
    if (!photos) throw wrong('There are no photos left to optimize.', 409);
    if ((q.photos && q.photos !== photos) || (q.key && q.key !== key)) throw wrong('Photos were added or removed meanwhile, so nothing was done. Try again.', 409);
    if (!q.anyway) await stillBacked();
    free();
    same(now);
    await put('optimizing', { from, photos: 0, was: 0, now: 0, kept: 0 }, ids);
    runOptimize(!q.anyway);
  }
  // backed: the yes counted on the backup having every full-size photo. Each is compared with its copy there before it goes.
  function runOptimize(backed) {
    follow('optimize', async () => {
      const pv = await app.folder(true);
      if (pv.state !== 'ok') return { state: 'stopped', why: 'source-gone' };
      const { optimizing } = await get();
      const { to: backup } = backed ? await bothSides() : { to: null };
      if (backed && !backup) return { state: 'stopped', why: 'backup-gone' };
      if (job.phase === 'stopping') return { state: 'stopped', why: 'you' }; // before it had begun
      return work.call('optimize', { pv: { dir: pv.dir, id: pv.id, mark: 'folder.json' }, before: optimizing.from, backup });
    }, async (r) => {
      const { optimizing, mirror } = await get();
      // The next backup looks inside those, all of them: by name and size they are in it.
      const { doubtNames = [] } = r;
      if (doubtNames.length && mirror) await put('mirror', { ...mirror, doubt: [...new Set([...(mirror.doubt || []), ...doubtNames.map((x) => x.file)])] });
      if (r.state !== 'done') return { kind: 'optimize', phase: 'paused', why: held ? heldFor : r.why };
      await put('optimizing', null);
      const counted = Object.fromEntries(['photos', 'was', 'now'].map((k) => [k, Math.max(0, (optimizing[k] || 0) - ((r.undone || {})[k] || 0))]));
      return { kind: 'optimize', phase: 'done', result: { ...r, ...optimizing, ...counted } };
    });
  }
  // It ends here: what is optimized stays so, the rest stays as it is.
  async function endOptimize() {
    if (active()) {
      if (job.kind !== 'optimize') throw wrong(BUSY[job.kind], 409);
      await stop('you');
      if (active()) throw wrong('It is still finishing the last photos. Try again in a moment.', 409);
    }
    const { optimizing } = await get();
    if (!optimizing) return;
    await put('optimizing', null);
    set({ kind: 'optimize', phase: 'stopped', why: 'you', result: optimizing });
  }
  // What the folder's log knows and the library doesn't (it was put back from an earlier day). Once for a folder, a
  // library and a log as they are.
  let healed = null;
  let healing = null;
  let again = 0;
  let rest = 60000; // twice as long each time nothing has changed, up to an hour
  async function catchUp() {
    if (!library.on || active()) return false;
    const now = epoch;
    const pv = await app.folder();
    if (pv.state !== 'ok') return false;
    const st = await fsp.stat(path.join(pv.dir, ...OPTIMIZED.split('/'))).catch(() => null);
    const size = st ? st.size : 0;
    const k = `${now}:${pv.id}:${size}`;
    if (healed === k || Date.now() < again) return false;
    const n = await heal({ dir: pv.dir, offset: await library.call('optimizeAt', {}), db: (op, args) => {
      if (epoch !== now || active()) throw new Error('something else began');
      return library.call(op, args);
    } });
    // (Some of them aren't there at the moment, neither the old file nor the new one: looked for again in a while.)
    if ((await library.call('optimizeAt', {})) < size) {
      rest = n ? 60000 : Math.min(rest * 2, 3600000);
      again = Date.now() + rest;
    } else healed = k;
    return n > 0;
  }
  const settle = () => (healing = healing || catchUp().catch((err) => ((again = Date.now() + 60000), active() || console.error(`  Optimized photos: ${err.message}`), false)).finally(() => (healing = null)));

  // ─── documents edited in another program ───
  /*
   * A document is opened and saved in Word, and the library must know the new one as its own: else the backup would
   * keep the old one, Check library would call it damaged, and it couldn't be emptied. Size and time first (a time is
   * exact here: a word changed twice in a second counts); what differs is read whole. A file that is held, missing or
   * changing just now is left for the next time.
   * Asked at a start, when the window is looked at again, and before anything that compares files.
   */
  let noticing = null;
  let noticed = 0;
  const notice = () => {
    const mine = (noticing || Promise.resolve()).then(noticeNow).then((n) => (n && app.edited(), n)).catch((err) => (held || console.error(`  Documents: ${err.message}`), 0)).finally(() => {
      noticed = Date.now();
      if (noticing === mine) noticing = null;
    });
    return (noticing = mine);
  };
  async function noticeNow() {
    if (!library.on || held) return 0;
    const now = epoch;
    const pv = await app.folder(true);
    if (pv.state !== 'ok') return 0;
    let edited = 0;
    for (let after = ''; ; ) {
      if (held || epoch !== now) return edited;
      const list = await library.call('docsStored', { after, limit: 64 });
      if (!list.length) return edited;
      after = list[list.length - 1].id;
      const look = await Promise.all(list.map(async (r) => {
        const at = F.within(pv.dir, r.file.slice(3));
        const now = Date.now();
        const st = at && (await fsp.lstat(at).catch(() => null));
        return st && st.isFile() && st.size && (st.size !== r.bytes || r.src_mtime === null || Math.abs(st.mtimeMs - r.src_mtime) > 2) ? { r, at, st, fresh: Math.abs(now - st.mtimeMs) < 3000 } : null;
      }));
      const rows = [];
      for (const x of look.filter(Boolean)) {
        if (held || epoch !== now) return edited;
        const format = !(await F.linkOnTheWay(pv.dir, x.r.file.slice(3))) && (await docWhole(x.at, x.r.format).catch(() => false));
        const is = format && (await readWhole(x.at, x.st).catch(() => null));
        if (is) rows.push({ file: x.r.file, format, was: x.r.stored_fp, bytes: x.st.size, mtime: x.fresh ? null : Math.trunc(x.st.mtimeMs), ...is }); // fresh: saved again in the same moment, it could keep its time (a drive that counts in seconds)
      }
      if (rows.length && epoch === now) edited += (await library.call('docsSeen', { folder: pv.id, rows })).edited;
    }
  }
  // → { fp, quick } (as an import has them), or null when it changed while it was read.
  async function readWhole(at, st) {
    const h = crypto.createHash('sha256');
    const head = [];
    let n = 0;
    for await (const c of fs.createReadStream(at)) {
      h.update(c);
      if (n < QUICK) head.push(c);
      n += c.length;
    }
    const now = await fsp.lstat(at);
    if (n !== st.size || ['size', 'mtimeMs', 'ctimeMs', 'ino'].some((k) => now[k] !== st[k])) return null;
    return { fp: h.digest('hex'), quick: `${st.size}:${crypto.createHash('sha256').update(Buffer.concat(head).subarray(0, QUICK)).digest('hex')}` };
  }
  // The page asks when its window is looked at again: every few seconds at most, and those who ask meanwhile share a look.
  let soon = null;
  const noticeSoon = async () => {
    soon = soon || new Promise((r) => setTimeout(r, Math.max(0, noticed + 3000 - Date.now()))).then(notice).finally(() => (soon = null));
    return { edited: await soon };
  };

  // ─── a folder that moved without AllMyLife (or another drive, another computer) ───
  async function findFolder(q) {
    desktop();
    free();
    const pv = await app.folder(true);
    if (pv.state !== 'gone') throw wrong('Your Photos and Videos folder is there already.', 409);
    const picked = app.offered(q.folder, 'dir');
    const { libraryId } = await library.call('info');
    const dir = [picked, path.join(picked, 'AllMyLife')].find((d) => (F.readMark(d) || {}).libraryId === libraryId || (F.readMark(d) || {}).id === pv.id);
    if (!dir) throw wrong('Your photos, videos and documents aren’t in that folder. Choose the folder AllMyLife kept them in.');
    if (await mark(dir, MIRROR)) throw wrong('That’s the backup of your photos, videos and documents. Use “Bring them back from the backup” instead.');
    await library.call('importSetFolder', { dir, id: F.readMark(dir).id, vol: F.volumeOf(dir) });
    app.folderChanged();
  }

  async function stop(why = 'you') {
    if (!active()) return;
    set({ ...job, phase: 'stopping' });
    if (work.running) await work.call('halt', why).catch(() => {});
    for (let i = 0; active() && i < 400; i++) await new Promise((r) => setTimeout(r, 25));
  }

  // The files something went wrong with can be very many: the page is told the first ones, and all when it asks.
  const FIRST = 200;
  const brief = (j) => j && j.result ? { ...j, result: Object.fromEntries(Object.entries(j.result).map(([k, v]) => [k, Array.isArray(v) ? v.slice(0, FIRST) : v])) } : j;
  const list = (q) => {
    const all = job && job.result && job.result[q.get('of')];
    return { names: Array.isArray(all) ? all : [] };
  };
  let stamp = 0; // when each answer was asked for: the page uses none that is older than the one it has
  async function status(q) {
    const at = (stamp = Math.max(stamp + 1, Date.now()));
    if (!library.on) return { at, state: library.state, job: null };
    const known = await get();
    const { pvMove, pvOld, mirror, lastCheck, optimizing, since, files, videos, documents, bytes, deleted } = known;
    // What it said before no longer holds once photos were stored or emptied; 'fresh' (Settings was opened) looks again,
    // unless it just did; 'now' (before full-size photos go) always does.
    const of = asOf(known);
    const want = q && q.get && q.get('compare');
    if (missing && missing.of !== of) missing = null;
    if (want === 'now') (missing = null), seen.clear(); // (a look that fails must not leave the earlier answer)
    if (want === 'there') seen.clear(); // (before a backup: is its drive there at this moment? Nothing is compared)
    if (want && want !== 'there' && (!missing || (want === 'fresh' && Date.now() - missing.at > 10000) || want === 'now')) comparing && want === 'now' ? (anew = of) : compareNow(of);
    const pv = await app.folder(true);
    if (pv.state === 'ok') settle();
    const optimizes = active() && job.kind === 'optimize';
    return {
      at,
      state: 'on',
      desktop: !!app.host(),
      job: brief(job),
      folder: { state: pv.state, dir: pv.dir, files, videos, documents, bytes, deleted, free: pv.state === 'ok' ? await F.freeOn(pv.dir) : null, cloud: pv.state === 'ok' ? await F.cloudOf(pv.dir) : null },
      move: pvMove ? { id: pvMove.id, dir: pvMove.dir, bring: !!pvMove.from } : null,
      old: pvOld ? { id: pvOld.id, dir: pvOld.dir, there: await isThere(pvOld, 'folder.json') } : null,
      mirror: mirror ? { id: mirror.id, dir: mirror.dir, there: await isThere(mirror, MIRROR), at: mirror.at || null, failed: mirror.failed || 0, changed: mirror.changed || 0, unsure: mirror.unsure || 0, last: mirror.last || null, since, missing, comparing } : null,
      check: lastCheck,
      // What can still be optimized (photos, bytes, about: what those bytes come to), and the job that isn't finished.
      optimize: { ...(optimizes ? {} : await library.call('optimizeSum', {})), on: optimizing },
    };
  }
  const POST = {
    '/keep/look': (q) => look(['mirror', 'bring'].includes(q.what) ? q.what : 'move', q),
    '/keep/move': alone((q) => begin('move', q)),
    '/keep/bring': alone((q) => begin('bring', q)),
    // { dir, total, missing }: how many of the library's pictures it has.
    '/keep/bring/look': alone(async (q) => {
      free();
      const b = await backupAt(q);
      try {
        return { dir: b.dir, ...(await work.call('lacks', { from: { dir: b.dir, id: b.id, mark: MIRROR } })) };
      } catch (err) {
        console.error(`  Backup of Photos and Videos: ${err.message}`);
        throw wrong('AllMyLife couldn’t read that backup. Check its drive, then try again.', 409);
      } finally {
        work.rest(() => !active());
      }
    }),
    '/keep/continue': alone(goOn),
    '/keep/cancel': alone(cancelMove),
    '/keep/old': alone(old),
    '/keep/mirror': alone(chooseMirror),
    '/keep/mirror/run': alone(backUp),
    // It stays as it is, on its drive: AllMyLife only forgets about it.
    '/keep/mirror/forget': alone(async () => {
      free();
      await put('mirror', null);
      missing = null;
    }),
    '/keep/mirror/trim': alone(trim),
    '/keep/check': alone(check),
    '/keep/find': alone(findFolder),
    // Were documents edited meanwhile, in Word say? → { edited: how many }; the library's changes tell which.
    '/keep/docs': noticeSoon,
    '/keep/optimize': alone(optimize),
    '/keep/optimize/end': alone(endOptimize),
    '/keep/stop': () => stop('you'),
    // The page has said how it ended (n: which end; another job may have ended since).
    '/keep/seen': async (q) => {
      if (ended(job) && (!q || !q.n || q.n === job.n)) set(unseen.pop() || null);
      else if (q && q.n) unseen = unseen.filter((j) => j.n !== q.n);
    },
  };
  for (const [k, fn] of Object.entries(POST)) POST[k] = async (q) => {
    // (A newer version's library is only looked at: no job may touch files that it couldn't write down.)
    if (!library.on && !['/keep/stop', '/keep/seen'].includes(k)) throw wrong(library.refusal, 423);
    seen.clear();
    return (await fn(q)) ?? status();
  };

  return {
    GET: { '/keep': status, '/keep/list': list },
    POST,
    active,
    notice,
    // Why an import, or deleting photos, can't begin now (or null).
    busy: () => (active() ? BUSY[job.kind] : starting ? 'AllMyLife is just starting something else with your photos, videos and documents. Try again in a moment.' : null),
    async open() {
      epoch++;
      held = false;
      missing = null;
      unseen = [];
      set(null);
      if (!library.on) return;
      await settle();
      const { pvMove, optimizing } = await get().catch(() => ({}));
      if (pvMove) set({ kind: pvMove.from ? 'bring' : 'move', phase: 'paused', why: 'closed', dir: pvMove.dir });
      else if (optimizing) set({ kind: 'optimize', phase: 'paused', why: 'closed' });
      notice(); // (nobody waits for it)
    },
    // Moving the memories, a restore, closing: whatever runs stops. A move goes on afterwards, or when it is told to.
    async hold(why) {
      held = true;
      heldFor = why;
      const until = Date.now() + STOPS_WITHIN;
      if (starting && !active() && work.running) work.call('halt', why).catch(() => {}); // (reading a backup before it is brought back)
      while (starting && !active() && Date.now() < until) await new Promise((r) => setTimeout(r, 25)); // refused by `held`, or its job is about to be there
      stop(why).catch(() => {});
      while (active() && Date.now() < until) await new Promise((r) => setTimeout(r, 25));
      if (active()) {
        work.stop(); // a drive that no longer answers: every step is made to be cut off
        while (active() && Date.now() < until + 5000) await new Promise((r) => setTimeout(r, 25));
      }
    },
    letGo() {
      held = false;
      if (job && job.phase === 'paused' && ['moving', 'restore'].includes(job.why)) alone(goOn)().catch(() => {});
    },
    close: () => work.stop(),
    // Where the copy of Photos and Videos is now ({ dir, id: what its mark says }), or null when its drive is away (the timeline's
    // backup goes beside it).
    // An automatic backup's folder (electron/main.cjs): the photos' own backup folder when there is one, else the one that was
    // chosen while there were no photos yet (own: { dir, id, vol }). → { dir, id, there, mirror } or null: none was chosen;
    // undefined: not known now
    async backupPlace(own) {
      if (!library.on) return undefined;
      const { mirror } = await get();
      const x = mirror || own;
      if (!x) return null;
      const dir = await find(x, MIRROR);
      return { dir: dir || x.dir, id: x.id, there: !!dir, mirror: !!mirror };
    },
    // Such a folder chosen while there are no photos yet: it gets the mark a backup of them has, so they can join it later.
    async makePlace(q) {
      desktop();
      const t = await look('mirror', q);
      if (t.problem) throw wrong(t.problem);
      const { libraryId } = await library.call('info');
      const id = ((await mark(t.dir, MIRROR)) || {}).id || newId();
      try {
        writeMark(t.dir, MIRROR, { what: 'A backup of the photos and videos of an AllMyLife library. Please leave this folder (.allmylife) here.', id, libraryId });
      } catch (err) {
        throw wrong(err.code === 'ENOSPC' ? 'That drive is full.' : 'AllMyLife can’t save in that folder. Pick another one.');
      }
      return { dir: t.dir, id, vol: F.volumeOf(t.dir) || '' };
    },
    async mirrorDir() {
      if (!library.on) return null;
      const { mirror } = await get();
      const dir = mirror && (await find(mirror, MIRROR));
      return dir ? { dir, id: mirror.id } : null;
    },
    // What a file is called now, for whoever still asks for it by the name it had (or the other way round: a library
    // put back from before). → names inside Photos and Videos
    async namesOf(file) {
      await settle();
      return library.readable ? library.call('optimizeAlias', { file }) : [];
    },
  };
}

module.exports = { createKeep };
