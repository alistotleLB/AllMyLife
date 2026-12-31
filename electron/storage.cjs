'use strict';
/*
 * Where AllMyLife keeps your memories (desktop app).
 * The chosen folder is remembered in <userData>/folder.json; without it, AllMyLife uses
 * <userData>/data. A folder holds allmylife.json, photos/ and backups/.
 * No Electron here, so tests/run.cjs can check it with plain Node.
 */
const fs = require('fs');
const fsp = fs.promises;
const crypto = require('crypto');
const http = require('http');
const net = require('net');
const path = require('path');
const { realOf } = require('../lib/pvfolder.cjs');

const CONFIG = 'folder.json';
const IGNORED = new Set(['desktop.ini', 'thumbs.db', '.ds_store']);

function defaultDir(userData) {
  return path.join(userData, 'data');
}

/*
 * The folder AllMyLife should use.
 *   { dataDir, custom }              the chosen (or standard) folder
 *   hasTimeline                       the chosen folder had a timeline when it was chosen
 *   broken                            folder.json exists but can't be read: don't guess
 */
function readConfig(userData) {
  const file = path.join(userData, CONFIG);
  if (!fs.existsSync(file)) return { dataDir: defaultDir(userData), custom: false };
  try {
    const c = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (c && typeof c.dataDir === 'string' && path.isAbsolute(c.dataDir)) {
      return { dataDir: path.normalize(c.dataDir), custom: true, hasTimeline: !!c.hasTimeline };
    }
  } catch {}
  return { dataDir: defaultDir(userData), custom: true, broken: true };
}

// Written to a temporary file first, so a crash can't leave half a setting behind.
function writeConfig(userData, dataDir) {
  const file = path.join(userData, CONFIG);
  fs.mkdirSync(userData, { recursive: true });
  if (!dataDir || samePath(dataDir, defaultDir(userData))) {
    fs.rmSync(file, { force: true });
    return;
  }
  const body = JSON.stringify({ dataDir: path.normalize(dataDir), hasTimeline: !!timelineInfo(dataDir) || hadTimeline(dataDir), changedAt: new Date().toISOString() }, null, 2);
  const h = fs.openSync(`${file}.tmp`, 'w');
  try {
    fs.writeSync(h, body);
    fs.fsyncSync(h);
  } finally {
    fs.closeSync(h);
  }
  fs.renameSync(`${file}.tmp`, file);
}

// Should AllMyLife refuse to start on this folder? The setting is unreadable, the folder can't be reached, or it held a timeline
// and now there is nothing of AllMyLife in it (another drive under that letter, a cloud folder that isn't synced yet). One that
// only lost its timeline file opens: the page then offers the copies that are there (handleLost, server.js).
function isMissing(cfg) {
  if (!cfg.custom) return false;
  if (cfg.broken || !isFolder(cfg.dataDir)) return true;
  return !!cfg.hasTimeline && !fs.existsSync(path.join(cfg.dataDir, 'allmylife.json')) && !hadTimeline(cfg.dataDir);
}
// Is there something in this folder that only an AllMyLife with a timeline leaves? No more than what lostAs in server.js counts at a start:
// a folder opened because of it must never pass there for a first start.
function hadTimeline(dir) {
  // (What can't be looked into may be one: Windows keeping it back for a moment is no first start either.)
  const has = (look) => {
    try {
      return look();
    } catch (err) {
      return !['ENOENT', 'ENOTDIR'].includes(err.code);
    }
  };
  return has(() => fs.statSync(path.join(dir, 'undo-history.json')).isFile())
    || has(() => fs.readdirSync(path.join(dir, 'backups')).some((n) => /\.json$/i.test(n)))
    || has(() => fs.readdirSync(path.join(dir, 'photos')).some((n) => /^[a-z0-9]{6,40}(\.thumb)?\.(jpe?g|png|webp|gif|avif|bmp|mp4|webm)$/.test(n)))
    || libraryHolds(path.join(dir, 'library.db'));
}
// Is there anything in this library? (As hasItems in lib/library-worker.cjs. No library at all, or none that can be read: no.)
function libraryHolds(file) {
  if (!fs.existsSync(file)) return false;
  let db;
  try {
    db = new (require('node:sqlite').DatabaseSync)(file, { readOnly: true });
    return !!db.prepare('SELECT 1 FROM items LIMIT 1').get();
  } catch {
    return false;
  } finally {
    if (db) db.close();
  }
}

function isFolder(dir) {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

function samePath(a, b) {
  return path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
}
function inside(child, parent) {
  const rel = path.relative(path.resolve(parent).toLowerCase(), path.resolve(child).toLowerCase());
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}

// What's in a folder's timeline, or null when it has none. `name`: LifeLine's folders hold lifeline.json.
function timelineInfo(dir, name = 'allmylife.json') {
  const file = path.join(dir, name);
  if (!fs.existsSync(file)) return null;
  try {
    const d = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(d.events)) throw new Error('not a timeline'); // ({}: a damaged one, never an empty one)
    // The photos folder also holds imported videos (each with a .thumb.jpg still) and, for a
    // moment, half-written .tmp uploads: count photos and videos apart, never a still or a .tmp.
    let photos = 0;
    let videos = 0;
    try {
      for (const n of fs.readdirSync(path.join(dir, 'photos'))) {
        if (n.includes('.thumb.') || /\.tmp$/i.test(n)) continue;
        if (/\.(mp4|webm)$/i.test(n)) videos++;
        else photos++;
      }
    } catch {}
    // People count too: since 2.3.0 someone can be added with no memories.
    return { memories: d.events.length, photoDays: d.events.filter((e) => e && e.photosDay).length, people: Array.isArray(d.people) ? d.people.length : 0, updatedAt: d.updatedAt || null, photos, videos, readable: true };
  } catch {
    return { memories: 0, photoDays: 0, people: 0, updatedAt: null, photos: 0, videos: 0, readable: false };
  }
}

// The folder the user picked, or a "AllMyLife" folder inside it when it already holds other things.
function resolveTarget(picked) {
  if (timelineInfo(picked) || fs.existsSync(path.join(picked, RECORD))) return picked;
  if (path.basename(picked).toLowerCase() === 'allmylife') return picked;
  let entries = [];
  try {
    entries = fs.readdirSync(picked).filter((n) => !IGNORED.has(n.toLowerCase()) && !INCOMING.test(n) && n !== LOCK); // (what a stopped copy left)
  } catch {}
  return entries.length ? path.join(picked, 'AllMyLife') : picked;
}

// Why a folder can't be used (plain words), or null when it's fine. `current` is null when
// AllMyLife couldn't find its folder (then only the app's own folder is refused).
function problemWith(target, { current, appDirs = [] }) {
  for (const d of appDirs) if (d && (samePath(target, d) || inside(target, d))) return 'That’s where the AllMyLife app itself is installed, which is replaced on every update. Pick a folder of your own.';
  if (!current) return null;
  if (samePath(target, current)) return 'AllMyLife already saves your memories in that folder.';
  if (inside(target, current)) return 'That folder is inside the one AllMyLife uses now. Pick a folder somewhere else.';
  if (!timelineInfo(target) && hadTimeline(target)) return 'That folder holds memories of another AllMyLife, but the file with their timeline is gone. Pick a different folder, so nothing gets mixed up.';
  if (inside(current, target) && !timelineInfo(target)) return 'That folder holds the one AllMyLife uses now. Pick a different folder.';
  return null;
}

/*
 * Every file in a folder, as paths inside it (half-written .tmp files aside). A folder that is a link (a junction to
 * another drive, say) is followed. keep: which names at the top to look at. whole: a link that leads nowhere, or in
 * circles, is an error (Move must not leave anything behind without saying so); otherwise it is left out.
 */
function listFiles(dir, { keep = () => true, whole = false } = {}) {
  const out = [];
  const walk = (at, rel, links) => {
    for (const e of fs.readdirSync(at, { withFileTypes: true })) {
      if (!rel && !keep(e.name)) continue;
      const full = path.join(at, e.name);
      const name = rel ? path.join(rel, e.name) : e.name;
      let isDir = e.isDirectory();
      let isFile = e.isFile();
      let through = links;
      if (e.isSymbolicLink()) {
        through++;
        try {
          const st = fs.statSync(full);
          isDir = st.isDirectory() && through <= 6;
          isFile = st.isFile();
        } catch {} // a link to nothing
        if (whole && !isDir && !isFile) throw new Error(`“${name}” in your memories folder is a link to a place AllMyLife can’t reach`);
      }
      if (isDir) walk(full, name, through);
      else if (isFile && !e.name.toLowerCase().endsWith('.tmp')) out.push(name);
    }
  };
  walk(dir, '', 0);
  return out;
}

// ---- bringing files into a memories folder ----
// Windows sometimes refuses to move a file for a moment (antivirus, OneDrive): try again for about two seconds.
async function patient(fn) {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (err) {
      if (i >= 8 || !['EPERM', 'EACCES', 'EBUSY'].includes(err.code)) throw err;
      await new Promise((r) => setTimeout(r, 50 * (i + 1)));
    }
  }
}
// Moves a file, over one that is there; also when a folder on the way leads to another drive.
async function shift(a, b) {
  try {
    await patient(() => fsp.rename(a, b));
  } catch (err) {
    if (err.code !== 'EXDEV') throw err;
    await copyWhole(a, b);
    await patient(() => fsp.rm(a, { force: true })).catch(() => {}); // (one copy too many: whoever needs it gone looks)
  }
}
// A copy that is there under its name only once it is whole, and on the disk.
async function copyWhole(a, b) {
  try {
    await fsp.copyFile(a, `${b}.tmp`);
    await flush(`${b}.tmp`);
    if (!(await sameBytes(a, `${b}.tmp`))) throw new Error(`${path.basename(b)} wasn’t copied completely`);
    await patient(() => fsp.rename(`${b}.tmp`, b));
  } catch (err) {
    await fsp.rm(`${b}.tmp`, { force: true }).catch(() => {});
    throw err;
  }
}
// Out of Windows' memory and onto the disk, so a power cut can't take it. (A drive that has no such thing, or a read-only file: as it is.)
async function flush(file) {
  const h = await fsp.open(file, 'r+').catch((err) => (['EPERM', 'EACCES'].includes(err.code) ? null : Promise.reject(err)));
  if (!h) return;
  try {
    await h.sync().catch((err) => (['EPERM', 'EINVAL', 'ENOSYS', 'ENOTSUP'].includes(err.code) ? null : Promise.reject(err)));
  } finally {
    await h.close();
  }
}
async function sameBytes(a, b) {
  const [x, y] = [await fsp.open(a, 'r'), await fsp.open(b, 'r').catch(() => null)];
  try {
    if (!y) return false;
    const [p, q] = [Buffer.allocUnsafe(1 << 20), Buffer.allocUnsafe(1 << 20)];
    for (;;) {
      const [m, n] = [(await x.read(p, 0, p.length, null)).bytesRead, (await y.read(q, 0, q.length, null)).bytesRead];
      if (m !== n || p.compare(q, 0, n, 0, m)) return false;
      if (!m) return true;
    }
  } finally {
    await x.close();
    if (y) await y.close();
  }
}
const TIMELINE = /^allmylife\.json$/i;
const INCOMING = /^allmylife-incoming-\d{4}-\d\d-\d\dT[\d-]+Z$/;
const LOCK = 'library.lock';
const RECORD = 'allmylife-placing.json';

/*
 * A folder to itself while files are put into it, in the two ways an AllMyLife has one:
 * theLock: library.lock, which the AllMyLife that opened the folder keeps for as long as it runs (takeLock, lib/library-worker.cjs).
 * thePipe: the pipe each AllMyLife has while it saves the timeline (toItself, server.js; the name is the same). Saves wait for it.
 * Both give back how to let go. One that can't be had for another reason than an AllMyLife (no SQLite, a drive without locks) is
 * done without, as there: what is in the folder is looked at again before anything is changed.
 */
async function theLock(dir) {
  let sqlite;
  try {
    sqlite = require('node:sqlite');
  } catch {
    return () => {};
  }
  const file = path.join(dir, LOCK);
  const had = fs.existsSync(file);
  for (let i = 0; ; i++) {
    let db = null;
    try {
      db = new sqlite.DatabaseSync(file);
      db.exec('PRAGMA busy_timeout = 0; CREATE TABLE IF NOT EXISTS owner(pid INTEGER, started INTEGER)');
      db.exec('BEGIN EXCLUSIVE');
      return async () => {
        db.close();
        if (!had) await fsp.rm(file, { force: true }).catch(() => {}); // (Windows keeps it if another AllMyLife has it open by now)
      };
    } catch (err) {
      if (db) db.close();
      if ((err.errcode & 255) !== 5) return () => {}; // (5: SQLITE_BUSY)
      if (i >= 8) throw Object.assign(new Error('that folder is open in another AllMyLife (its browser version, say). Close that one first'), { code: 'OPEN' });
      await new Promise((r) => setTimeout(r, 50 * (i + 1)));
    }
  }
}
async function thePipe(dir) {
  if (process.platform !== 'win32') return () => {};
  const real = await fsp.realpath(dir).catch(() => dir);
  const name = `\\\\.\\pipe\\allmylife-save-${crypto.createHash('sha256').update(real.toLowerCase()).digest('hex').slice(0, 32)}`;
  const mine = net.createServer((s) => s.destroy());
  const until = Date.now() + 15000;
  for (;;) {
    const err = await new Promise((done) => mine.once('error', done).listen(name, () => done(null)));
    mine.removeAllListeners('error').removeAllListeners('listening').on('error', () => {});
    if (!err) return () => new Promise((r) => mine.close(r));
    if (err.code !== 'EADDRINUSE') return () => {};
    if (Date.now() > until) throw new Error('another AllMyLife is saving in one of the two folders at this moment. Close it, then try again');
    await new Promise((r) => setTimeout(r, 25));
  }
}

/*
 * Putting files in their places takes many steps, and AllMyLife can be stopped at each (a crash, a power cut, an unplugged
 * drive). So before the first of them a record of all of them is on the disk, in the folder itself (allmylife-placing.json):
 *   { version, stamp, back, print, folders, steps: [{ file, comes, size, at, aside }] }
 * file: its name in the folder. comes: a new one takes its place (size, at: its size and time), from allmylife-incoming-<stamp>.
 * aside: where the one that was there goes, or null: there was none. The timeline is the last step (print: its checksum). folders: made for it.
 * What was done is seen from the files, never written down: only `back`, that all of it is being taken back.
 * The new timeline in its place means that everything is: the copy is finished. Anything less goes back (takeBack), and
 * the folder is as it was. Whoever puts files there, or opens the folder, does that first (settle).
 * Between the stop and that, another program (OneDrive, say) can have put files of its own there. So only what is surely one of
 * the new ones is taken away again; anything else that is in the way of a file that goes back is kept beside it in backups/.
 */
const incomingOf = (dir, rec) => path.join(dir, `allmylife-incoming-${rec.stamp}`);
// Is the new timeline in its place? (That it isn't among the incoming ones alone doesn't say: something else can have taken it.)
async function finished(dir, rec) {
  const last = rec.steps[rec.steps.length - 1];
  const at = path.join(dir, last.file);
  if (rec.back || fs.existsSync(path.join(incomingOf(dir, rec), last.file)) || !fs.existsSync(at)) return false;
  if ((await printOf(at)) === rec.print) return true;
  // Another one is there: the old one still, or one saved after the new one.
  const kept = last.aside && path.join(dir, last.aside);
  return !kept || (fs.existsSync(kept) && !(await sameBytes(at, kept)));
}
const printOf = async (file) => crypto.createHash('sha256').update(await fsp.readFile(file)).digest('hex');
// Is this file surely the new one of this step? (A move within a drive keeps its time. One whose time was rounded on another drive
// counts as somebody else's, and stays.)
const isNew = (at, s) => {
  const st = fs.statSync(at, { throwIfNoEntry: false });
  return !!st && s.comes && st.isFile() && st.size === s.size && Math.abs(st.mtimeMs - s.at) < 1;
};
async function writeRecord(dir, rec) {
  const file = path.join(dir, RECORD);
  try {
    await fsp.writeFile(`${file}.tmp`, JSON.stringify(rec));
    await flush(`${file}.tmp`);
    await patient(() => fsp.rename(`${file}.tmp`, file));
  } catch (err) {
    await fsp.rm(`${file}.tmp`, { force: true }).catch(() => {});
    throw err;
  }
}
function readRecord(dir) {
  let text;
  try {
    text = fs.readFileSync(path.join(dir, RECORD), 'utf8');
  } catch (err) {
    if (['ENOENT', 'ENOTDIR'].includes(err.code)) return null;
    throw err;
  }
  try {
    const rec = JSON.parse(text);
    // (It says what to delete: nothing outside this folder, whoever wrote it.)
    const ours = (f) => typeof f === 'string' && !path.isAbsolute(f) && inside(path.join(dir, f), dir);
    if (INCOMING.test(`allmylife-incoming-${rec.stamp}`) && rec.folders.every(ours) && rec.steps.every((s) => ours(s.file) && (s.aside === null || ours(s.aside)) && typeof s.comes === 'boolean' && (!s.comes || (Number.isFinite(s.size) && Number.isFinite(s.at)))) && /^[0-9a-f]{64}$/.test(rec.print) && TIMELINE.test(rec.steps[rec.steps.length - 1].file)) return rec;
  } catch {} // (no JSON)
  // Without it nobody knows what is whose, so everything stays exactly as it is.
  throw new Error(`the list of those files (${RECORD}) is damaged. Nothing was deleted: the new files are in the folder “allmylife-incoming-…” in there, and what was there before is in “backups”`);
}
// Everything back to where it was, the timeline first; again after a stop, it goes on where it was. → the steps that couldn't go back
async function takeBack(dir, rec) {
  if (!rec.back) {
    try {
      await writeRecord(dir, { ...rec, back: true });
      rec.back = true;
    } catch {
      if (await finished(dir, rec)) return rec.steps.slice(-1); // stopped halfway, nobody would know: the finished copy stays
    }
  }
  const stuck = [];
  for (const s of [...rec.steps].reverse()) {
    const at = path.join(dir, s.file);
    const kept = s.aside && path.join(dir, s.aside);
    const timeline = TIMELINE.test(s.file);
    try {
      const its = !fs.existsSync(path.join(incomingOf(dir, rec), s.file)) && isNew(at, s) && (!timeline || (await printOf(at)) === rec.print);
      if (!kept) {
        if (its) await patient(() => fsp.rm(at, { force: true })); // (there was none)
      } else if (fs.existsSync(kept)) {
        // (The timeline is copied aside, and the one that was there still is until the new one goes over it. So is a file whose
        // copy to another drive was just done.)
        if (!its && fs.existsSync(at) && !(await sameBytes(at, kept))) await shift(at, besides(kept));
        if (!its && fs.existsSync(at)) await patient(() => fsp.rm(kept, { force: true })).catch(() => {});
        else await shift(kept, at);
      }
      for (const half of [at, kept]) if (half) await fsp.rm(`${half}.tmp`, { force: true }).catch(() => {});
    } catch {
      stuck.push(s);
      if (timeline) break; // everything is in place, and stays for now: half of each would help no one
    }
  }
  return stuck;
}
// A free name beside this file, for one that came from elsewhere.
function besides(file) {
  const { dir, name, ext } = path.parse(file);
  for (let i = 1; ; i++) {
    const f = path.join(dir, `${name}-found${i > 1 ? `-${i}` : ''}${ext}`);
    if (!fs.existsSync(f)) return f;
  }
}
// The record goes last: without it, nobody would know.
async function tidy(dir, rec) {
  await fsp.rm(incomingOf(dir, rec), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {});
  if (rec.back) for (const d of rec.folders) await fsp.rmdir(path.join(dir, d)).catch(() => {}); // (one that holds something stays)
  await patient(() => fsp.rm(path.join(dir, RECORD), { force: true }));
}
async function mend(dir) {
  await fsp.rm(path.join(dir, `${RECORD}.tmp`), { force: true });
  const rec = readRecord(dir);
  if (rec) {
    const letGo = await thePipe(dir); // (one that has the folder without its library could be saving in it)
    try {
      if (!(await finished(dir, rec)) && (await takeBack(dir, rec)).length) throw new Error('another program may be using the files in it');
      if (!isFolder(dir)) throw new Error('it can’t be reached any more');
      await tidy(dir, rec);
    } finally {
      await letGo();
    }
  }
  for (const n of fs.readdirSync(dir)) if (INCOMING.test(n)) await fsp.rm(path.join(dir, n), { recursive: true, force: true }).catch(() => {}); // copies a stop left half done
}
/*
 * Before a folder is opened, or anything goes by what is in it: files that were being put there when AllMyLife stopped are all in
 * or all out again. Throws when that can't be done now, or when another AllMyLife is at it: then the folder mustn't be opened.
 * own: this AllMyLife has it open.
 */
async function settle(dir, { own = false } = {}) {
  if (!isFolder(dir)) return;
  const rec = fs.existsSync(path.join(dir, RECORD));
  if (!rec && !fs.readdirSync(dir).some((n) => INCOMING.test(n))) return;
  let letGo = () => {};
  try {
    if (!own) letGo = await theLock(dir);
    await mend(dir);
  } catch (err) {
    if (!rec && err.code === 'OPEN') throw new Error(`Another AllMyLife is putting memories in “${dir}”, or has it open`);
    if (rec) throw new Error(`AllMyLife was stopped while it was putting memories in “${dir}”, and can’t finish that at this moment: ${err.message}`);
  } finally {
    await letGo();
  }
}

/*
 * Brings files into a memories folder all together or not at all. files: [{ src (full path), dst (its name in the
 * folder), size }], the timeline among them. They are first copied into a folder of their own inside it
 * (allmylife-incoming-<time>); only when all are there and whole do they take their places, the timeline last. A file
 * with the same contents that is there already is used as it is. A different one in the way, and those in setAside (what
 * belongs only to the timeline that was there), are kept in backups/: replaced-<time>.json (the timeline),
 * library-replaced-<time>.db (its library) and files-replaced-<time>/ (the rest).
 * No other AllMyLife can open the folder's library meanwhile (own: this one has it), and what is in it may not change.
 * from: the folder it all comes from; nobody saves in either while the files take their places.
 * ready(): asked once the folder is ours. still(): asked before anything takes its place; throws when what was copied has
 * changed meanwhile.
 * commit(): the last step (remembering the new folder); if it fails, all of it goes back too.
 * stopped(): AllMyLife is closing.
 * If anything fails, only what this run made is removed, and what it set aside goes back. When even that doesn't work,
 * the error's .after says what is where.
 */
async function bringIn(files, to, { from = null, own = false, ready = () => {}, setAside = () => [], onProgress = () => {}, still = () => {}, commit = () => {}, stopped = () => false } = {}) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const incoming = path.join(to, `allmylife-incoming-${stamp}`);
  const asideOf = (f) => {
    if (TIMELINE.test(f)) return path.join('backups', `replaced-${stamp}.json`);
    if (/^library\.db(-journal)?$/i.test(f)) return path.join('backups', `library-replaced-${stamp}${f.slice(7).toLowerCase()}`);
    return path.join('backups', `files-replaced-${stamp}`, f);
  };
  // The folders on the way to this one that aren't there, the deepest first.
  const lacking = (dir) => {
    const missing = [];
    for (let d = path.resolve(dir); !fs.existsSync(d) && path.dirname(d) !== d; d = path.dirname(d)) missing.push(d);
    return missing;
  };
  const goOn = () => {
    if (stopped()) throw new Error('AllMyLife was closed before it was done');
  };
  // What it goes by. (The library of an AllMyLife that has the folder open is its own to change.)
  const there = () => filesWith(to, { keep: (n) => MEMORIES(n) && !(own && /^library/i.test(n)) });
  const total = files.reduce((n, f) => n + f.size, 0);
  const made = lacking(to);
  const held = []; // how to let go of what is held
  const letGo = async () => {
    while (held.length) await held.pop()();
  };
  let rec = null; // from here on, files may have taken their places
  let done = 0;
  try {
    await fsp.mkdir(to, { recursive: true });
    if (!own) held.push(await theLock(to));
    await mend(to);
    ready();
    const before = there();
    const coming = [];
    for (const f of files) {
      goOn();
      const at = path.join(to, f.dst);
      const st = fs.statSync(at, { throwIfNoEntry: false });
      if (st && !st.isFile()) throw new Error(`there is a folder named “${f.dst}” where a file has to go`);
      // (The timeline always comes: that it is in its place says that all is.)
      if (TIMELINE.test(f.dst) || !(st && st.size === f.size && (await sameBytes(f.src, at)))) {
        const part = path.join(incoming, f.dst);
        await fsp.mkdir(path.dirname(part), { recursive: true });
        await fsp.copyFile(f.src, part);
        if (fs.statSync(part).size !== f.size) throw new Error(`${f.dst} wasn’t copied completely`);
        coming.push({ file: f.dst, comes: true, size: f.size, at: 0, aside: st ? asideOf(f.dst) : null });
      }
      done += f.size;
      onProgress(total ? Math.round((done / total) * 100) : 100);
    }
    JSON.parse(await fsp.readFile(path.join(incoming, 'allmylife.json'), 'utf8'));
    for (let i = 0; i < coming.length; i += 16) {
      goOn();
      await Promise.all(coming.slice(i, i + 16).map((c) => flush(path.join(incoming, c.file))));
    }
    for (const c of coming) c.at = fs.statSync(path.join(incoming, c.file)).mtimeMs;
    goOn();
    for (const d of from ? [from, to] : [to]) held.push(await thePipe(d));
    await still();
    unchanged(before, there(), `the folder “${to}”`);
    // From here on the files take their places.
    const steps = [...setAside().map((file) => ({ file, comes: false, size: 0, at: 0, aside: asideOf(file) })), ...coming.sort((a, b) => TIMELINE.test(a.file) - TIMELINE.test(b.file))];
    const dirs = new Set(steps.flatMap((s) => [s.file, s.aside]).filter(Boolean).map((f) => path.dirname(path.join(to, f))));
    const folders = [...new Set([...dirs].flatMap(lacking))].sort((a, b) => b.length - a.length);
    const plan = { version: 1, stamp, back: false, print: await printOf(path.join(incoming, 'allmylife.json')), folders: folders.map((d) => path.relative(to, d)), steps };
    await writeRecord(to, plan);
    rec = plan;
    for (const d of dirs) await fsp.mkdir(d, { recursive: true });
    for (const s of steps) {
      goOn(); // (what is in its place already goes back)
      const at = path.join(to, s.file);
      // The timeline is never missing, not even for a moment: a copy of it is kept, and the new one goes over it.
      if (s.aside && TIMELINE.test(s.file)) await copyWhole(at, path.join(to, s.aside));
      else if (s.aside) {
        await shift(at, path.join(to, s.aside));
        await patient(() => fsp.rm(at, { force: true })); // (from a folder on another drive it was copied)
      }
      if (s.comes) await shift(path.join(incoming, s.file), at);
    }
    await commit();
    await tidy(to, rec).catch(() => {}); // (it is finished, whatever is left of this)
  } catch (err) {
    const why = err.code === 'ENOSPC' ? Object.assign(new Error('the disk filled up'), { code: 'SPACE' }) : err;
    if (rec) {
      const stuck = await takeBack(to, rec);
      const kept = path.join(to, 'backups');
      const lost = stuck.filter((s) => s.aside).map((s) => s.file);
      const stays = stuck.some((s) => TIMELINE.test(s.file));
      if (!isFolder(to)) why.after = `The folder “${to}” can’t be reached any more. When it’s back, choose it again: AllMyLife then puts it right.`;
      else {
        if (stays && rec.back) await writeRecord(to, { ...rec, back: false }).then(() => (rec.back = false), () => {});
        if (stays || !stuck.length) await tidy(to, rec).catch(() => stuck.push(rec.steps[0]));
        if (stays) why.after = `The folder “${to}” now holds a copy of your memories.${lost.length ? ` What was there before is safe in “${kept}”, under names with “replaced-${stamp}”.` : ''}`;
        else if (lost.length) why.after = `Your own memories are as they were, but the folder “${to}” isn’t: ${lost.slice(0, 3).join(', ')}${lost.length > 3 ? ` and ${lost.length - 3} more` : ''} couldn’t be put back. Nothing is lost: look in “${kept}”, under names with “replaced-${stamp}”. AllMyLife tries again when you choose that folder again.`;
        else if (stuck.length) why.after = `Everything that was there before is as it was, but some of the new copies in “${to}” couldn’t be removed again.`;
      }
    } else {
      await fsp.rm(incoming, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {});
      if (fs.existsSync(incoming)) why.after = `Everything that was there before is as it was, but some of the new copies in “${incoming}” couldn’t be removed again.`;
    }
    await letGo();
    for (const d of made) await fsp.rmdir(d).catch(() => {});
    throw why;
  } finally {
    await letGo();
  }
  return { files: files.length, bytes: total };
}

// What moves with the memories, by its path inside the folder.
// library.db (2.14.0) goes with the timeline: the photo library's albums, tags, dates and places.
// library.restore.db: a restore a stop left half done; the next start finishes it, or goes back to the timeline from
// before it, which is kept beside it (allmylife.before-<mark>.json, besideFor in server.js).
// emptying/: files a stop left on their way out; the library's journal, which goes along, says what becomes of them.
const MEMORIES = (f) => /^(allmylife|undo-history|list-import)\.json$/i.test(f) || /^allmylife\.before-[A-Za-z0-9_-]+\.json$/i.test(f) || /^library(\.restore)?\.db$/i.test(f) || /^(photos|backups|emptying)([\\/]|$)/i.test(f);
// Those of them that mean something only beside their own timeline (a list half added to it, its Undo steps, its library
// with SQLite's journal).
const ONLY_ITS = (f) => /^(undo-history|list-import)\.json$/i.test(f) || /^allmylife\.before-[A-Za-z0-9_-]+\.json$/i.test(f) || /^library(\.restore)?\.db(-journal)?$/i.test(f) || /^emptying([\\/]|$)/i.test(f);
const filesWith = (dir, opts) =>
  new Map(listFiles(dir, opts).map((f) => {
    const st = fs.statSync(path.join(dir, f));
    return [f, { size: st.size, at: st.mtimeMs }];
  }));
// Nothing may be added or changed while it is copied: another AllMyLife saving there would leave a timeline without its photos,
// and one saving where it goes would have its timeline mixed with this one's files.
function unchanged(before, now, where = 'the folder it copies from') {
  if (now.size === before.size && [...before].every(([f, a]) => now.has(f) && now.get(f).size === a.size && now.get(f).at === a.at)) return;
  throw new Error(`something in ${where} changed meanwhile. Close any other AllMyLife that is open, then try again`);
}

// Copies photos, backups, the library and the timeline. The backups the other folder already has stay as they are.
async function copyData(from, to, { keepExisting = false, ...opts } = {}) {
  const look = () => {
    // SQLite's journal is there only while the library is being changed, or when that was cut off: a copy without it could be damaged.
    if (fs.readdirSync(from).some((n) => /^library(\.restore)?\.db-(journal|wal)$/i.test(n))) throw new Error('your Personal Media Library was being changed when AllMyLife last stopped, and that has to be put right first. Close AllMyLife, open it again, then try once more');
    return filesWith(from, { keep: MEMORIES, whole: true });
  };
  const before = look();
  const list = [...before.keys()].filter((f) => !(keepExisting && /^backups[\\/]/i.test(f) && fs.existsSync(path.join(to, f))));
  const coming = new Set(list.map((f) => f.toLowerCase()));
  return bringIn(list.map((f) => ({ src: path.join(from, f), dst: f, size: before.get(f).size })), to, {
    ...opts,
    from,
    setAside: () => listFiles(to, { keep: ONLY_ITS }).filter((f) => !coming.has(f.toLowerCase())),
    still: () => unchanged(before, look()),
  });
}

/*
 * mode 'move'    copy everything from `from` to `to` (the old folder keeps its copy)
 * mode 'replace' like move, but `to` already has a timeline: it is kept in to/backups
 * mode 'use'     copy nothing; just start using `to` (it must have a timeline, unless it's
 *                the standard folder: allowEmpty; lost: or one whose timeline file is gone or damaged, which the page
 *                then helps with)
 * commit: remembers the new folder, as the last step of it. After a failure the folder is as it was, or the error says
 * what is where (.after, bringIn).
 */
async function switchTo({ from, to, mode, onProgress, allowEmpty = false, lost = false, commit = () => {}, stopped }) {
  if (mode === 'use') {
    await settle(to);
    const info = timelineInfo(to);
    if (!info && !allowEmpty && !(lost && hadTimeline(to))) throw new Error('that folder has no AllMyLife timeline any more');
    if (info && !info.readable && !lost) throw new Error('the timeline in that folder can’t be read');
    await fsp.mkdir(to, { recursive: true });
    await commit();
    return { files: 0, bytes: 0 };
  }
  if (!isFolder(from)) throw new Error('the folder with your memories can’t be reached. If it’s on a USB drive or a network drive, connect it, then try again');
  // Nothing to move yet (a brand-new AllMyLife: its folder is there, with nothing in it): just start using the new folder.
  if (!fs.existsSync(path.join(from, 'allmylife.json'))) {
    if (mode === 'replace') throw new Error('there is no timeline here to replace it with');
    if (listFiles(from).length) throw new Error('the current folder can’t be read');
    await settle(to);
    await fsp.mkdir(to, { recursive: true });
    await commit();
    return { files: 0, bytes: 0 };
  }
  if (!timelineInfo(from).readable) throw new Error('the file with your timeline can’t be read');
  const ready = () => {
    if (mode === 'move' && fs.existsSync(path.join(to, 'allmylife.json'))) throw new Error('a timeline appeared in that folder since you chose it. Choose it again');
    if (mode === 'move' && hadTimeline(to)) throw new Error('it holds memories of another AllMyLife, and the file with their timeline is gone');
  };
  await settle(to); // (first: what is asked next goes by the files that are there)
  ready();
  return copyData(from, to, { onProgress, commit, stopped, ready, keepExisting: mode === 'replace' });
}

/*
 * Is one of these folders open in another AllMyLife? The one that opened it first has its lock (theLock above; for the folder in
 * use, server.library.state). A browser version (node server.js) that opened it later hasn't, but answers on its own port and
 * says which folder it has. Moving waits until it is closed: it would go on saving in the old folder.
 */
async function openElsewhere(dirs, ports = [4747]) {
  for (const port of ports) {
    const its = await new Promise((resolve) => {
      const req = http.get({ host: '127.0.0.1', port, path: '/api/where', headers: { Host: `127.0.0.1:${port}` }, timeout: 3000 }, (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (d) => (text.length < 1e5 ? (text += d) : req.destroy()));
        res.on('end', () => {
          try {
            resolve(JSON.parse(text).dataDir);
          } catch {
            resolve(null); // another program
          }
        });
        res.on('error', () => {}).on('close', () => resolve(null));
      });
      req.on('timeout', () => req.destroy());
      req.on('error', () => resolve(null));
    });
    if (typeof its === 'string' && dirs.some((d) => samePath(realOf(d), realOf(its)))) return true;
  }
  return false;
}

/*
 * Coming from LifeLine (the app's name up to 1.15.0). Updating LifeLine installs AllMyLife and
 * removes the LifeLine app, but never its memories folder: <appData>/LifeLine/data, or the folder its
 * folder.json names. That folder, left as it was, is the backup; AllMyLife copies from it once, on its
 * first start. `lifelineUserData` is <appData>/LifeLine.
 *   null                                      LifeLine never saved a timeline on this computer
 *   { dir, missing: true }                    its chosen folder can't be reached (dir null: folder.json unreadable)
 *   { dir, memories, photos, videos, readable }
 */
function lifelineFolder(lifelineUserData) {
  if (!isFolder(lifelineUserData)) return null;
  const cfg = readConfig(lifelineUserData);
  if (cfg.broken) return { dir: null, missing: true };
  if (cfg.custom && !isFolder(cfg.dataDir)) return { dir: cfg.dataDir, missing: true };
  const info = timelineInfo(cfg.dataDir, 'lifeline.json');
  if (!info) return cfg.custom && cfg.hasTimeline ? { dir: cfg.dataDir, missing: true } : null;
  return { dir: cfg.dataDir, ...info };
}

// The free space on the drive that holds `dir` (or its nearest folder that exists), in bytes; null if unknown.
function freeSpace(dir) {
  let d = path.resolve(dir);
  while (!fs.existsSync(d) && path.dirname(d) !== d) d = path.dirname(d);
  try {
    const s = fs.statfsSync(d);
    return s.bavail * s.bsize;
  } catch {
    return null;
  }
}

/*
 * Copies LifeLine's timeline, Undo history, photos, videos and daily copies into AllMyLife's folder,
 * under AllMyLife's names (lifeline.json -> allmylife.json, backups/lifeline-<day>.json ->
 * backups/allmylife-<day>.json). LifeLine's folder is only read. AllMyLife's folder may hold an empty
 * timeline (opened once, or after Start over) with files of its own: any of those in the way is kept in backups/.
 * All of it goes in or nothing does (bringIn), and the error says why. own: it is this AllMyLife that has the folder open.
 */
async function copyFromLifeLine(from, to, { onProgress = () => {}, free = freeSpace, own = false, stopped } = {}) {
  if (samePath(from, to) || inside(to, from) || inside(from, to)) throw new Error('LifeLine and AllMyLife use the same folder');
  const ready = () => {
    const mine = timelineInfo(to);
    if (mine && (mine.memories > 0 || mine.people > 0 || !mine.readable)) throw new Error('AllMyLife already has a timeline');
    if (!mine && hadTimeline(to)) throw new Error('AllMyLife had a timeline of its own, and its file is missing');
  };
  await settle(to, { own });
  ready();
  if (!(timelineInfo(from, 'lifeline.json') || {}).readable) throw new Error('LifeLine’s timeline file can’t be read');
  const rename = (f) => (/^lifeline\.json$/i.test(f) ? 'allmylife.json' : f.replace(/^(backups[\\/])lifeline-(\d{4}-\d{2}-\d{2}\.json)$/i, '$1allmylife-$2'));
  const look = () => filesWith(from, { keep: (n) => /^((lifeline|undo-history)\.json|photos|backups)$/i.test(n) });
  const before = look();
  const files = [...before].map(([f, { size }]) => ({ src: path.join(from, f), dst: rename(f), size }));
  const total = files.reduce((n, f) => n + f.size, 0);
  const room = free(to);
  const spare = 200 * 1024 * 1024; // room left over for Windows and new photos
  if (room != null && room < total + spare) {
    const gb = (n) => (n / 1024 ** 3).toFixed(1);
    throw Object.assign(new Error(`there isn’t enough free space on this computer: it needs ${gb(total + spare)} GB and has ${gb(room)} GB`), { code: 'SPACE' });
  }
  return bringIn(files, to, { onProgress, own, ready, stopped, still: () => unchanged(before, look()) });
}

// How `--backup-to` ends (main.cjs), from what server.saveBackup says isn't in the file:
// { missing: { photos, videos }, noLibrary, noTimeline }. The uninstaller says it in words (build/installer.nsh).
function backupCode(r) {
  if (r && r.noTimeline) return 6;
  return r && (r.noLibrary || (r.missing && r.missing.photos + r.missing.videos > 0)) ? 5 : 0;
}

module.exports = { backupCode, listFiles, lifelineFolder, copyFromLifeLine, freeSpace, CONFIG, defaultDir, readConfig, writeConfig, isMissing, isFolder, hadTimeline, settle, timelineInfo, resolveTarget, problemWith, copyData, switchTo, openElsewhere, samePath };
