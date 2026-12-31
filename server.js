#!/usr/bin/env node
/*
 * AllMyLife — local server.
 * Serves the app from ./public, saves your timeline to ./data/allmylife.json
 * and keeps your photos in ./data/photos.
 * No dependencies. Listens on this computer only (127.0.0.1).
 *
 *   node server.js          start the server
 *   node server.js --open   start it and open AllMyLife in your browser
 *
 * For building the Facebook import only: with ALLMYLIFE_IMPORT_DIR set to a folder, `node server.js`
 * also lets the page read that folder (never write it). The desktop app never offers this.
 */
'use strict';

const http = require('http');
const net = require('net');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const zlib = require('zlib');
const stream = require('stream');
const { pipeline } = require('stream/promises');
const crypto = require('crypto');
const { exec } = require('child_process');

let PORT = Number(process.env.ALLMYLIFE_PORT) || 4747;
const VERSION = require('./package.json').version; // the one place the version number lives
const HOST = '127.0.0.1';
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = process.env.ALLMYLIFE_DATA_DIR
  ? path.resolve(process.env.ALLMYLIFE_DATA_DIR)
  : path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'allmylife.json');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const PHOTO_DIR = path.join(DATA_DIR, 'photos');
const HISTORY_FILE = path.join(DATA_DIR, 'undo-history.json'); // Undo's steps, so it works after closing
const LIST_FILE = path.join(DATA_DIR, 'list-import.json'); // a list of titles being looked up, so it carries on after closing
// The photo and video library (library.db), owned by a worker thread: lib/library.cjs.
const { createLibrary, notRestored } = require('./lib/library.cjs');
const library = createLibrary({ dataDir: DATA_DIR, version: VERSION });
const { createImports } = require('./lib/imports.cjs');
const { within, linkOnTheWay, place, HOME: PV_HOME } = require('./lib/pvfolder.cjs');
const { judge, look } = require('./lib/whole.cjs');
const { theOptimizer, EXT } = require('./lib/optimizer.cjs');
const imports = createImports({
  dataDir: DATA_DIR,
  library,
  inQueue: (fn) => inTurn(fn),
  timelineNames: async (ids) => {
    if (!ids.length) return [];
    const r = await check({ kind: 'has', is: 'timeline', file: DATA_FILE, words: ids });
    if (r.missing) return [];
    if (!r.ok) throw new Error('your timeline can’t be read, so nothing was removed');
    return r.found;
  },
});
// Tests only: stop the process dead at one step of a save (ALLMYLIFE_TEST_CRASH), as a power cut would.
const TEST_HOOKS = process.env.ALLMYLIFE_TEST_HOOKS === '1';
const crashAt = (step) => {
  if (TEST_HOOKS && process.env.ALLMYLIFE_TEST_CRASH === step) process.kill(process.pid, 'SIGKILL');
};
// …and words in the file ALLMYLIFE_TEST_SWAP names (failing, lib/library-worker.cjs). wait-<step>: it stands still there,
// and says so (a file beside that one), for as long as the word is in it.
const testWord = async (w) => TEST_HOOKS && (await fsp.readFile(process.env.ALLMYLIFE_TEST_SWAP || '', 'utf8').catch(() => '')).split(' ').includes(w);
async function waitAt(step) {
  if (!(await testWord(`wait-${step}`))) return;
  await fsp.writeFile(`${process.env.ALLMYLIFE_TEST_SWAP}.${step}`, '');
  while (await testWord(`wait-${step}`)) await new Promise((r) => setTimeout(r, 20));
}
const KEEP_BACKUPS = 30; // one backup per day, last 30 days
const MAX_JSON = 50 * 1024 * 1024; // the timeline and the Undo history (also in public/import.js and app.js)
const MAX_PHOTO = 40 * 1024 * 1024;
const PHOTO_NAME = /^[a-z0-9]{6,40}(?:\.thumb)?\.(?:jpe?g|png|webp|gif|avif|bmp)$/;
const MAX_VIDEO = 2 * 1024 ** 3;
const VIDEO_NAME = /^[a-z0-9]{6,40}\.(?:mp4|webm)$/; // the same pattern lives in app.js
const OPEN_BROWSER = process.argv.includes('--open');
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.mzstatic.com https://image.tmdb.org https://media.rawg.io", // covers from Apple, TMDB and RAWG, shown while online, never copied
  "font-src 'self' data:",
  "media-src 'self' blob:", // blob: for the still picture taken from a video before it is uploaded
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', // (the PDF reader, public/pdfjs: a page refuses a module of any other type)
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.ico': 'image/x-icon',
};

// Only answer requests addressed to this machine (blocks DNS-rebinding tricks).
let ALLOWED_HOSTS = new Set();
function setPort(p) {
  PORT = p;
  ALLOWED_HOSTS = new Set([`localhost:${p}`, `127.0.0.1:${p}`, `[::1]:${p}`]);
}
setPort(PORT);
function fromThisMachine(req) {
  if (!ALLOWED_HOSTS.has(req.headers.host)) return false;
  const origin = req.headers.origin;
  return !origin || ALLOWED_HOSTS.has(origin.replace(/^https?:\/\//, ''));
}

// The desktop app gives its server a secret at each start (start), and its own windows carry it as a cookie (electron/main.cjs):
// any other program on this computer, another Windows account's too, reaches this address, and gets nothing without it.
// null: the browser version, and tests that start the server by themselves. Never log it, or put it in an address or a file.
let secret = null;
const SECRET_COOKIE = 'allmylife-secret';
function hasSecret(req) {
  if (secret === null) return true;
  const is = Buffer.from(secret);
  return String(req.headers.cookie || '').split(/;\s*/).some((c) => {
    const its = Buffer.from(c.startsWith(`${SECRET_COOKIE}=`) ? c.slice(SECRET_COOKIE.length + 1) : '');
    return its.length === is.length && crypto.timingSafeEqual(its, is);
  });
}

function send(res, status, body, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, {
    'Content-Type': type,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function localDay(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error('Too large'), { status: 413 }));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

// Writes the whole file next to the old one, then swaps it in, so a crash never leaves half a file.
// Windows sometimes refuses the swap for a moment (antivirus, OneDrive, the file being read):
// try again for about two seconds, then fail, so the page shows the problem and saves again later.
let tmpSeq = 0;
const tmpName = (file) => `${file}.${process.pid}-${++tmpSeq}.tmp`; // its own, so two writes never share one
// Gives the written file's stat (time and size) when asked: the swap keeps them.
// flush: the temp file reaches the disk before the swap (the timeline, whose save also settles library changes).
// still(): asked last thing before each try to take the place of the one there: is that still the one it goes over?
async function writeAtomic(file, data, wantStat = false, flush = false, still = null) {
  const tmp = tmpName(file);
  if (flush) {
    try {
      await writeFlushed(tmp, data);
    } catch (err) {
      await fsp.rm(tmp, { force: true }).catch(() => {}); // (a full drive isn't filled with one more each time)
      throw err;
    }
  } else {
    try {
      await fsp.writeFile(tmp, data);
    } catch (err) {
      await fsp.rm(tmp, { force: true }).catch(() => {});
      throw err;
    }
  }
  const st = wantStat ? await fsp.stat(tmp, { bigint: true }).catch(() => null) : null;
  await swapIn(tmp, file, still && (async () => {
    if (!(await still())) throw Object.assign(new Error('it was saved by another AllMyLife meanwhile'), { conflict: true });
  }));
  return st;
}
async function writeFlushed(file, data) {
  const fh = await fsp.open(file, 'w');
  try {
    await fh.writeFile(data);
    await fh.sync();
  } finally {
    await fh.close();
  }
}
// Moves a finished temp file over `file`; on failure the temp file is removed.
async function swapIn(tmp, file, still = null) {
  try {
    await patient(async () => {
      if (still) await still(); // (looked at again before each try)
      await fsp.rename(tmp, file);
    });
  } catch (err) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
}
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

// ─── Checking JSON away from the main process ───
// Reading a large timeline as JSON takes time (about 100 ms for 30 MB), and in the desktop app this
// server runs in the main process, which also keeps every window responsive. So the server never
// turns a timeline or an Undo history into objects itself: `checkJob` reads them in a worker thread
// and answers only what the server needs to know (is it whole, which version is it, which photo and
// video names it holds). The bytes a page sent are written as they came: the page sends compact JSON.
// Without a worker (it couldn't start or stopped), the same function runs here.
function checkJob(job) {
  const fs = require('fs');
  const out = { ok: false };
  let text = '';
  try {
    const bytes = job.buf ? (Buffer.isBuffer(job.buf) ? job.buf : Buffer.from(job.buf)) : fs.readFileSync(job.file);
    if (['timeline', 'history', 'print'].includes(job.kind)) out.print = require('crypto').createHash('sha256').update(bytes).digest('hex');
    if (job.kind === 'print') return out; // (which bytes these are, and nothing else)
    // Names need only the plain letters and digits, and whether the file is whole JSON doesn't depend on
    // how its other characters read, so they are looked for in the quicker one-byte reading.
    text = bytes.toString(job.kind === 'names' ? 'latin1' : 'utf8');
  } catch (err) {
    out.missing = err.code === 'ENOENT';
    out.unread = !out.missing;
    out.code = err.code;
    return out;
  }
  let v;
  try {
    v = JSON.parse(text);
  } catch {
    return out; // not whole JSON
  }
  out.json = true;
  if (!v || typeof v !== 'object') return out;
  // A damaged file can still be JSON ("{}"): one that is neither a timeline nor an Undo history names nothing, so
  // looking for names in it must not come out as "nothing is used". job.is: which of the two it has to be ('history'), so
  // one saved in the other's place doesn't pass either.
  const timeline = Array.isArray(v.layers) && Array.isArray(v.events);
  const history = Array.isArray(v.past) && Array.isArray(v.future);
  const ours = job.is === 'history' ? history : job.is === 'timeline' ? timeline : timeline || history;
  if (job.kind === 'timeline') {
    out.ok = Array.isArray(v.layers) && Array.isArray(v.events);
    out.holds = Array.isArray(v.events); // (what the page needs to open it: normalize)
    out.blank = v.startedEmpty === true && out.ok && !v.events.length; // (handleLost)
    out.memories = out.holds ? v.events.length : 0;
    if (job.media && out.holds) out.media = mediaInUse(v);
    out.stamp = String(v.updatedAt ?? '');
    // The library's part of the file (2.14.0): which library it belongs to, the library changes its saves
    // carried (older versions keep this list as it is), and a restore waiting for this timeline.
    const idOk = (x) => typeof x === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(x);
    // (All of them: one that is left out here is never applied, and the page would take it for saved.)
    out.libCommits = Array.isArray(v.libCommits) ? v.libCommits.filter(idOk) : [];
    out.libraryId = idOk(v.libraryId) ? v.libraryId : null;
    out.libRestore = idOk(v.libRestore) ? v.libRestore : null;
    out.libRestored = idOk(v.libRestored) ? v.libRestored : null;
    out.timelineId = idOk(v.timelineId) ? v.timelineId : null;
  } else if (job.kind === 'history') {
    out.ok = Array.isArray(v.past) && Array.isArray(v.future);
    out.stamp = String(v.stamp);
    out.of = typeof v.print === 'string' ? v.print : ''; // the checksum of the timeline it goes with ('': written by an older version)
  } else if (job.kind === 'names') {
    // Every photo or video file name the text holds, as the part before its first dot (a picture and its
    // thumbnail, a video and its still share it). One pass, however many files are being looked for.
    // Found from each ending (".jpg", ".thumb.jpg"…) back over the letters and digits before it: a name is
    // 6 to 40 of them with none just before (much quicker than one pattern for the whole name).
    out.ok = ours;
    const ids = new Set();
    const ends = /\.(?:jpe?g|png|webp|gif|avif|bmp|mp4|webm)(?![a-z0-9])/g;
    const plain = (c) => (c >= 97 && c <= 122) || (c >= 48 && c <= 57);
    for (let m; (m = ends.exec(text)); ) {
      let e = m.index;
      if (text.endsWith('.thumb', e)) e -= 6;
      let b = e;
      while (b > 0 && e - b <= 40 && plain(text.charCodeAt(b - 1))) b--;
      if (e - b >= 6 && e - b <= 40) ids.add(text.slice(b, e));
    }
    out.ids = [...ids];
  } else if (job.kind === 'has') {
    // Which of job.words the text holds (emptying Recently deleted: does anything still name an item?).
    // ownWords: looked for without keptPhotos, which names every file the library has, the one being emptied too.
    out.ok = ours;
    // Many plain names (an import's thousands): the names in the text are listed once, not looked for one by one.
    const holds = (list) => {
      const words = (list || []).filter((w) => typeof w === 'string' && w);
      const plain = words.length > 50 && words.every((w) => /^[A-Za-z0-9_.-]+$/.test(w));
      const held = plain && new Set([...(text.match(/[A-Za-z0-9_-]+/g) || []), ...(text.match(/[A-Za-z0-9_.-]+/g) || [])]);
      return words.filter((w) => (plain ? held.has(w) : text.includes(w)));
    };
    out.found = holds(job.words);
    if (job.ownWords && job.ownWords.length) {
      if ('keptPhotos' in v) {
        delete v.keptPhotos;
        text = JSON.stringify(v);
      }
      out.found = out.found.concat(holds(job.ownWords));
    }
  }
  return out;
}
const CHECK_CODE = `const { parentPort } = require('worker_threads');
const mediaInUse = ${mediaInUse.toString()};
const checkJob = ${checkJob.toString()};
parentPort.on('message', (job) => {
  let out;
  try {
    out = checkJob(job);
  } catch (err) {
    out = { ok: false, error: String(err && err.message) };
  }
  out.id = job.id;
  // The bytes go back to the server, which writes them.
  if (job.buf) parentPort.postMessage({ ...out, buf: job.buf }, [job.buf]);
  else parentPort.postMessage(out);
});`;
let checker = null;
let checkSeq = 0;
const checking = new Map();
function checkerFailed(err) {
  checker = false; // from now on, here
  for (const [, c] of checking) c.reject(err);
  checking.clear();
}
function startChecker() {
  if (checker !== null) return checker;
  try {
    const { Worker } = require('worker_threads');
    checker = new Worker(CHECK_CODE, { eval: true });
    checker.unref(); // never keeps AllMyLife from closing
    checker.on('message', (out) => {
      const c = checking.get(out.id);
      if (!c) return;
      checking.delete(out.id);
      if (!checking.size) checker.unref();
      c.resolve(out);
    });
    checker.on('error', checkerFailed);
    checker.on('exit', () => checkerFailed(new Error('the checker stopped')));
  } catch {
    checker = false;
  }
  return checker;
}
// check({ kind, buf }) or check({ kind, file }). With buf, the answer's .buf is the same bytes again
// (they travel to the worker and back without being copied; the Buffer given is left empty).
function check(job) {
  const w = startChecker();
  if (!w) return Promise.resolve({ ...checkJob(job), buf: job.buf });
  let msg = job;
  if (job.buf) {
    let b = job.buf;
    // A small Buffer shares its memory with others (Node's pool): send a copy with memory of its own.
    if (b.byteOffset !== 0 || b.buffer.byteLength !== b.length) b = new Uint8Array(b);
    msg = { ...job, buf: b.buffer };
  }
  return new Promise((resolve, reject) => {
    const id = ++checkSeq;
    checking.set(id, { resolve: (out) => resolve(out.buf ? { ...out, buf: Buffer.from(out.buf) } : out), reject });
    w.ref();
    w.postMessage({ ...msg, id }, msg.buf ? [msg.buf] : []);
  }).catch(() => {
    // The worker went away mid-job: the bytes it held went with it, so this only retries file jobs.
    if (job.buf) throw new Error('The check stopped');
    return checkJob(job);
  });
}

// The version (updatedAt) of allmylife.json on disk, or null when there is none or it can't be read.
// Kept from the last save or read; read again only when the file is not the one this server last saw.
let onDisk = null; // { is, print, stamp, libCommits, libraryId, libRestore, libRestored, timelineId } (is: thisFile, print: of its bytes)
let last = null; // the last timeline this server saw or saved, { stamp, print }: known still once the file is gone
// With its checksum and the library's part of the file (its libCommits).
async function currentDisk() {
  const d = await lookAtDisk();
  return d.stamp === undefined ? null : d;
}
// …or, when it can't be compared with: { print } alone. print: 'none', there is none; 'unread', the drive can't read it.
// Throws while another program holds it: what is there then isn't known.
async function lookAtDisk() {
  const held = (code) => ['EPERM', 'EACCES', 'EBUSY'].includes(code);
  let st;
  try {
    st = await fsp.stat(DATA_FILE, { bigint: true });
  } catch (err) {
    if (held(err.code)) throw err;
    return { print: err.code === 'ENOENT' ? 'none' : 'unread' };
  }
  const is = thisFile(st); // (another program can keep the size and the time)
  if (onDisk && onDisk.is === is) return onDisk;
  const r = await check({ kind: 'timeline', file: DATA_FILE });
  if (held(r.code)) throw Object.assign(new Error(`${r.code}: the timeline can’t be read`), { code: r.code });
  if (!r.holds) return { print: r.print || (r.missing ? 'none' : 'unread') }; // not a timeline (cut short, null, {}): nothing to compare with
  onDisk = { is, ...diskPart(r) };
  thereIsOne(r);
  return onDisk;
}
const diskPart = (r) => ({ print: r.print, stamp: r.stamp, libCommits: r.libCommits || [], libraryId: r.libraryId || null, libRestore: r.libRestore || null, libRestored: r.libRestored || null, timelineId: r.timelineId || null, blank: !!r.blank });

/*
 * No timeline to open, though there was one (allmylife.json was moved or deleted by something else, or holds something that is
 * no timeline: null, {}, half a file). That is never a first start: an empty timeline saved then would take the place of
 * today's daily copy, which can be all there is. So the page is told (410), and the person chooses: the newest good copy, an
 * empty timeline (handleLost), or a backup (save).
 * The one rule: while it is lost, nothing is put in its place but by a choice that names what was there when it was offered
 * (state: the checksum of the damaged file's bytes, or 'none'), and first keepLost() keeps what is left. Is it another state
 * by then, the choice is over: another window or a sync program came first. Only a window that has the last version there was
 * (wasLast) goes on without being asked: nothing older can take its place that way.
 */
// seen: what lookAtDisk found. → 'missing', 'damaged', or '': there is one, there never was, or it can't be read just now.
// Looked for anew each time: another AllMyLife can have saved a timeline here since, and that one be gone.
async function lostAs(seen) {
  if (seen.stamp !== undefined || seen.print === 'unread') return '';
  if (seen.print !== 'none') return 'damaged';
  const copies = await copiesThere();
  if (fresh && fresh.empty) return copies === fresh.copies ? '' : 'missing';
  if (last || copies || (await otherPhotos()) || (await otherItems())) return 'missing';
  fresh = fresh || { photos: new Set() };
  return '';
}
// There is no timeline, and that is right: there never was one, or a restore that wasn't to be went back to that (empty: over the copies there were then).
// photos: what was stored here since (a restored backup's come before its timeline).
let fresh = null;
const ours = (name) => fresh && !fresh.empty && fresh.photos.add(name);
function thereIsOne({ stamp, print }) {
  fresh = null;
  last = { stamp, print };
}
// Is this version ({ stamp, print }) one of those that a window goes by (bases)? The stamp alone doesn't say: a program that changes
// the file can leave it, and so does a save of library changes only. The window knows the bytes of the first (print). The second (a
// closing page's) is of a save it had no answer to: those bytes are known here.
const goesBy = (bases, print, v) => bases.some((b, i) => b === v.stamp && (i ? !wrote || wrote.stamp !== b || wrote.print === v.print : !print || print === v.print));
// What only somebody who had a timeline has: copies of it, an Undo history, photos, or a library with something in it.
// (A folder that can't be looked into may have one: that isn't a first start either.)
const namesIn = (dir) => fsp.readdir(dir).catch((err) => (err.code === 'ENOENT' ? [] : null));
async function copiesThere() {
  const names = await namesIn(BACKUP_DIR);
  if (!names) return 'unread';
  const is = (file) => fsp.stat(file, { bigint: true }).then((st) => `${path.basename(file)} ${fileIs(st)}`, (err) => (err.code === 'ENOENT' ? '' : `${path.basename(file)} unread`));
  return (await Promise.all([...names.filter((n) => /\.json$/i.test(n)).sort().map((n) => path.join(BACKUP_DIR, n)), HISTORY_FILE].map(is))).filter(Boolean).join('\n');
}
async function otherPhotos() {
  const names = await namesIn(PHOTO_DIR);
  return !names || names.some((n) => (PHOTO_NAME.test(n) || VIDEO_NAME.test(n)) && !(fresh && fresh.photos.has(n)));
}
// (Empty when it was first looked into, and nobody else can add to it while it is open here: what is in it came since, by an import.)
const otherItems = async () => !(fresh && library.on) && library.call('hasItems').catch(() => fs.existsSync(path.join(DATA_DIR, 'library.db')));
const DAILY = /^allmylife-(\d{4})-(\d\d)-(\d\d)\.json$/i;
// Was one of these versions (a window's bases) the last there was? Every save leaves its daily copy, whoever made it; one that
// is from before what this server saw last says nothing.
async function wasLast(bases, print) {
  const name = ((await namesIn(BACKUP_DIR)) || []).filter((n) => DAILY.test(n)).sort().pop();
  const r = name ? await check({ kind: 'timeline', file: path.join(BACKUP_DIR, name) }) : null;
  const v = r && !(last && Date.parse(r.stamp) < Date.parse(last.stamp)) ? r.ok && r : last;
  return !!v && goesBy(bases, print, v);
}
const HISTORY_COPY = /-undo-history\.json$/i; // in backups/: a copy of the Undo history, not of the timeline
// The copy in backups/ that was saved last, of those that are whole and have memories in them (or else, of all whole ones).
// → { name, print, at, memories } or null. at: when its timeline was saved, by what is in it: a file's own time and name say little
// (a kept or replaced one can be newer than the last daily one, and a sync program puts one there with a time of its own).
async function newestCopy() {
  const names = (await fsp.readdir(BACKUP_DIR).catch(() => [])).filter((n) => /\.json$/i.test(n) && !HISTORY_COPY.test(n));
  names.sort((a, b) => DAILY.test(b) - DAILY.test(a) || (a < b ? 1 : -1)); // (of two that are the same, the daily one)
  let best = null;
  let blank = null;
  for (const name of names) {
    const r = await check({ kind: 'timeline', file: path.join(BACKUP_DIR, name) });
    if (!r.ok) continue;
    const at = Date.parse(r.stamp) || (await fsp.stat(path.join(BACKUP_DIR, name)).then((st) => st.mtimeMs, () => 0));
    const copy = { name, print: r.print, at, memories: r.memories };
    if (r.memories) best = best && best.at >= copy.at ? best : copy;
    else blank = blank && blank.at >= copy.at ? blank : copy;
  }
  return best || blank;
}
// Before anything takes the place of a timeline that couldn't be opened: what is left of it is kept in backups/, never pruned, or
// nothing is done. The file itself, today's copy and the Undo history (another timeline's would be written over them).
// Asked again after a save that failed, it keeps the same ones under the same names. rest: false, only the file itself (the window
// that goes on has the last version, and its Undo history).
async function keepLost(seen, { rest = true } = {}) {
  const day = localDay();
  const damaged = (is) => path.join(BACKUP_DIR, `allmylife-damaged-${day}-${is}.txt`);
  // (One the drive can't read gets its second name if it can: a drive that can't do that either never bars the way out.)
  if (seen.print === 'unread') await fsp.stat(DATA_FILE).then((st) => secondName(DATA_FILE, damaged(`unread-${Math.floor(st.mtimeMs)}`))).catch(() => {});
  else if (seen.print !== 'none') await secondName(DATA_FILE, damaged(seen.print.slice(0, 8)));
  if (!rest) return;
  await keepToday();
  const h = await check({ kind: 'history', file: HISTORY_FILE });
  if (h.missing) return;
  if (!h.print) throw httpError(503, 'The file with your Undo steps (undo-history.json) can’t be read at this moment. Try again.');
  await secondName(HISTORY_FILE, path.join(BACKUP_DIR, `before-recovery-${day}-${h.print.slice(0, 8)}-undo-history.${h.ok ? 'json' : 'txt'}`));
}
// Today's daily copy gets a second name, for when what is saved next has nothing to do with it. Never pruned.
async function keepToday() {
  const day = localDay();
  const file = path.join(BACKUP_DIR, `allmylife-${day}.json`);
  const r = await check({ kind: 'timeline', file });
  if (r.missing) return;
  if (!r.print) throw httpError(503, 'Today’s copy of your memories (in the backups folder) can’t be read at this moment. Try again.');
  await secondName(file, path.join(BACKUP_DIR, `allmylife-${day}-kept-${r.print.slice(0, 8)}.${r.ok ? 'json' : 'txt'}`)); // (.txt: what looks through the copies would stop at a damaged one)
}
// (A second name for the same file takes no room.)
async function secondName(file, kept) {
  if (fs.existsSync(kept)) return;
  await fsp.mkdir(BACKUP_DIR, { recursive: true });
  await fsp.link(file, kept).catch(async () => writeAtomic(kept, await fsp.readFile(file), false, true));
}
// GET /api/lost -> { why: 'missing' | 'damaged' | '', state, copy: { name, print, at, memories } | null }
// POST /api/lost { state, use: <name>, print }: that copy (these bytes) becomes the timeline again, byte for byte, so its Undo history and library go on
// with it; { state, empty: true }: the person starts with an empty one, which is there from then on (startedEmpty: the page is answered
// as at a first start, and a window that still has the old one finds another in its place). What was there stays in backups/ (keepLost). The page then
// loads anew. 409: it isn't as it was when that was offered (state).
async function handleLost(req, res) {
  if (!fromThisMachine(req)) return send(res, 403, 'Forbidden');
  if (req.method === 'GET') {
    const seen = await seenForSure();
    const why = await lostAs(seen);
    return sendJson(res, 200, { why, state: why ? seen.print : '', copy: why ? await newestCopy() : null });
  }
  if (req.method !== 'POST') return send(res, 405, 'Method not allowed');
  if (frozen) return send(res, 503, 'AllMyLife is moving your memories to another folder');
  let q;
  try {
    q = JSON.parse((await readBody(req, 4096)).toString('utf8')) || {};
  } catch {
    q = {};
  }
  // (Any name in that folder: a sync program calls its own “allmylife-2026-12-26 (conflicted copy).json”.)
  const use = typeof q.use === 'string' && /\.json$/i.test(q.use) && !/[\\/:]/.test(q.use) ? q.use : '';
  if (!use && q.empty !== true) return send(res, 400, 'Bad request');
  if (!(await hasTurn(req))) return send(res, 423, OTHER_RESTORE);
  const started = Buffer.from(JSON.stringify({ app: 'AllMyLife', version: 2, startedEmpty: true, layers: [], events: [], updatedAt: new Date().toISOString() }));
  try {
    await inTurn(async () => {
      await toItself(async () => {
        const seen = await seenForSure();
        if (seen.print === 'unread') throw cantRead();
        const changed = Object.assign(new Error('it isn’t as it was'), { conflict: true });
        if (!(await lostAs(seen)) || q.state !== seen.print) throw changed; // (another window chose already, or the file is back)
        const buf = use ? await fsp.readFile(path.join(BACKUP_DIR, use)).catch((err) => Promise.reject(err.code === 'ENOENT' ? httpError(404, 'That copy is gone') : err)) : started;
        const t = await check({ kind: 'timeline', buf });
        if (!t.ok) throw httpError(422, 'That copy is damaged');
        if (use && q.print !== t.print) throw httpError(409, 'That copy isn’t the one you were shown any more. Look at it again.');
        await keepLost(seen);
        // (The copy that was offered stays for good: thirty days of the empty one would push it out of the daily copies.)
        const offered = use ? null : await newestCopy();
        if (offered && DAILY.test(offered.name)) await secondName(path.join(BACKUP_DIR, offered.name), path.join(BACKUP_DIR, offered.name.replace(/\.json$/i, `-kept-${offered.print.slice(0, 8)}.json`)));
        await writeTimeline(t.buf, t.stamp, t, true, () => sameDisk(seen));
        if (!use) await fsp.rm(HISTORY_FILE, { force: true }); // (kept, and no part of the empty one)
      });
      await openLibrary({ again: true }); // (it was opened without knowing whose it is)
      await imports.open().catch((err) => console.error(`  Import: ${err.message}`));
    });
  } catch (err) {
    if (err.conflict) return send(res, 409, 'The file with your memories changed at that moment. Try again.');
    if (err.code === 'ENOSPC') return send(res, 507, 'The drive with your memories is full. Free some room, then try again.');
    if (err.status) return send(res, err.status, err.message);
    throw err;
  }
  return sendJson(res, 200, { ok: true });
}

async function pruneBackups() {
  const names = (await fsp.readdir(BACKUP_DIR))
    .filter((n) => DAILY.test(n))
    .sort();
  for (const n of names.slice(0, Math.max(0, names.length - KEEP_BACKUPS))) {
    await fsp.rm(path.join(BACKUP_DIR, n), { force: true });
  }
}

// While the desktop app moves the memories folder, saves and photo uploads are refused.
let frozen = false;
function freeze(on) {
  frozen = !!on;
  if (on) imports.hold('moving'); // an import pauses (whenIdle waits for it), and goes on if nothing moved
  else imports.letGo();
}

/*
 * Two AllMyLifes can have one folder open (the desktop app and the browser version, say). From looking at the timeline that is
 * there to writing over it, each has it to itself: a pipe of the folder's own name, which only one can have, and which
 * Windows takes away with its AllMyLife however that one ends. (A program that knows nothing of it is what `still` is for.)
 * A pipe that can't be made at all, for whatever reason, is tried for a moment; then it goes on without. That is the safer
 * of the two: `still` finds everything saved up to the last look, right before the swap, while refusing would keep
 * every save of this computer from ever reaching the disk.
 */
let pipe = null;
let toOurselves = false; // (all of it runs in the save queue, or before the first request: whoever asks meanwhile is inside it)
async function toItself(fn) {
  if (process.platform !== 'win32' || toOurselves) return fn();
  if (!pipe) {
    const dir = await fsp.realpath(DATA_DIR).catch(() => DATA_DIR);
    pipe = `\\\\.\\pipe\\allmylife-save-${crypto.createHash('sha256').update(dir.toLowerCase()).digest('hex').slice(0, 32)}`;
  }
  const mine = net.createServer((s) => s.destroy());
  mine.on('error', () => {}); // (once it is there, nobody has to reach it)
  const make = async () => {
    if (await testWord('pipe')) return Object.assign(new Error('EACCES: no pipe'), { code: 'EACCES' });
    return new Promise((done) => {
      const end = (err) => {
        mine.off('error', end).off('listening', made);
        done(err);
      };
      const made = () => end(null);
      mine.once('error', end).once('listening', made).listen(pipe);
    });
  };
  const until = Date.now() + 15000;
  let without = 0; // when to stop trying to make one
  for (;;) {
    const err = await make();
    if (!err) break;
    if (err.code !== 'EADDRINUSE') {
      without = without || Date.now() + 1000;
      if (Date.now() > without) {
        console.error(`  Saving without the pipe: ${err.message}`);
        break;
      }
    } else if (Date.now() > until) throw Object.assign(new Error('Another AllMyLife is saving your memories at this moment. Try again.'), { status: 503 });
    await new Promise((r) => setTimeout(r, 25));
  }
  toOurselves = true;
  try {
    return await fn();
  } finally {
    toOurselves = false;
    if (mine.listening) await new Promise((r) => mine.close(r));
  }
}

// Saves are queued so two requests can never interleave their writes.
let queue = Promise.resolve();
// bases: the versions this window last saw (usually one). If the file on disk is none of them,
// another window saved since, so the save is refused instead of overwriting.
// buf: the timeline as the page sent it (already checked), stamp: its updatedAt, lib: what checkJob read
// from it ({ libCommits, libraryId, libRestore, libRestored }).
//
// With the library (docs/plans/photo-library-foundations.md, C.3): the library changes the body names
// (libCommits) are applied in the library's worker and recorded 'prepared' before the timeline is
// written; once the timeline (flushed to disk first) is swapped in, they are 'done'. A crash in between
// is settled by recovery: done if the timeline on disk lists them, else undone. Answers 'ok',
// 'conflict' (another window saved first), { lost } (so it did, and that timeline is lost: lost names the state), 'library' (a library change no longer fits: someone
// changed the same thing first), 'restore' (the backup's library this timeline goes with isn't waiting
// any more: another window restored a backup after it) or 'swapped' (saved, and a backup's library went in with it).
// A forced save skips only the 'conflict' check. choice: the state that a person chose to put this in the place of (lostAs; or
// 'unread', a timeline the drive can't read). Only a save with one goes over such a state, and it goes over no other.
// own: what the window says of this save. print: of the bytes of the first of bases (a program that changes the file can leave its
// stamp); pending: how many of libCommits, the last ones, are changes that no save has carried yet (null: a page from before 3.0.0's fix).
function save(buf, stamp, bases, force, lib = {}, choice = '', { print = '', pending = null } = {}) {
  return inTurn(() => toItself(async () => {
    if (choice === 'unread') onDisk = null; // (what was seen of it before is no answer to whether it can be read now)
    const seen = await seenForSure(); // the one this save goes over, and no other
    const disk = seen.stamp === undefined ? null : seen;
    const lost = await lostAs(seen);
    const again = !!choice && seen.print === lib.print; // (in already: the same save, sent again because its answer got lost)
    if (choice && choice !== seen.print && !again) return lost ? { lost: seen.print } : 'conflict';
    if (!choice) {
      // Whose version is there isn't known, and it may be whole.
      if (seen.print === 'unread') throw cantRead();
      // A window that never had the timeline holds an empty one; one that is behind holds an older one than the last daily copy.
      if (lost && !bases.some(Boolean)) throw httpError(503, 'The file with your memories (allmylife.json) is missing or damaged. Close AllMyLife and open it again to choose what to do.');
      if (lost && !(await wasLast(bases, print))) return { lost: seen.print };
    }
    let restore = null;
    // First: keeping this window's version (force) couldn't bring its backup's library back, so it isn't offered.
    // (Over a newer AllMyLife's library nothing goes in here: the name of the one it was putting in is only kept for it.)
    if (lib.libRestore && library.state !== 'newer') {
      const at = await library.call('restoreState').catch(() => ({ held: true }));
      if (at.waiting === lib.libRestore) restore = lib.libRestore;
      else if (at.last === lib.libRestore) {
        // Already in: the same save, sent again because its answer got lost.
        if (disk && disk.stamp === stamp && buf.equals(await fsp.readFile(DATA_FILE))) return 'swapped';
      } else if (at.held) {
        restBegins(); // (its photos stay for the next try)
        throw notRestored(503);
      } else return 'restore';
    }
    if (again) return 'ok';
    if (!force && !choice && bases.length) {
      if (disk && !goesBy(bases, print, disk)) return restore && overRestore(disk, bases, lib, restore) ? 'restore' : 'conflict';
    }
    // Another window restored a backup since this one last read: kept over it, Undo of this one would bring back the timeline
    // this window had with the library of that backup.
    if (force && restore && disk && overRestore(disk, bases, lib, restore)) return 'restore';
    // (Kept over another window's restore, this timeline would name the library that one replaced.)
    // An ordinary save too: the version it goes by can be the right one, and the library it names an older one's.
    if (!restore && library.on && lib.libraryId && lib.libraryId !== library.info.libraryId) return 'library';
    // (…or, a restore of an older backup of this same library, what that one brought back. The window that restored it names it.)
    if (force && !lib.libRestore && disk && overRestore(disk, bases, lib)) return 'library';
    // Its library changes can't go along while the library can't be reached, or when it doesn't name them all: then it isn't saved, and
    // the page sends them again.
    const ids = lib.libCommits || [];
    const news = pending === null ? (disk && !force ? ids.filter((id) => !disk.libCommits.includes(id)) : []) : pending ? ids.slice(-pending) : [];
    if (!restore && (library.on ? pending > ids.length : pending || news.length)) throw httpError(503, 'Your Personal Media Library can’t be opened at this moment, and your last changes belong in it.');
    // A backup in the place of a timeline that couldn't be opened, or of one that this window had: what is left of that one first.
    if (lost || choice) await keepLost(seen, { rest: !!choice || !!lib.libRestore });
    if (restore) {
      if (!(await putBackup(restore, buf, stamp, lib, seen))) return 'conflict';
    } else {
      let applied = [];
      if (library.on && lib.libCommits && lib.libCommits.length) {
        try {
          applied = (await library.call('prepare', { names: lib.libCommits, stamp, disk: disk && disk.libCommits, news: pending === null ? [] : news })).applied; // (no timeline there: which changes were saved, nobody can say yet)
        } catch (err) {
          if (err.conflict) return 'library';
          throw err;
        }
      }
      crashAt('prepared');
      try {
        await fsp.mkdir(BACKUP_DIR, { recursive: true });
        await waitAt('saving');
        await writeTimeline(buf, stamp, lib, applied.length > 0, () => sameDisk(seen));
      } catch (err) {
        if (applied.length) await library.call('abort', { ids: applied }).catch(() => {});
        if (err.conflict) return 'conflict';
        throw err;
      }
      crashAt('swapped');
      if (applied.length) {
        // Settling never fails the save: recovery settles it later against the timeline on disk.
        await library.call('done', { ids: applied }).catch((err) => console.error(`  Library: ${err.message}`));
        imports.looksSoon(); // (a document added to this memory is the library's from now on)
      }
    }
    crashAt('done');
    // The timeline is saved. The daily copy is a bonus: if it fails, the save still counts
    // (otherwise the page would retry and trip over its own save as "another window").
    try {
      await writeAtomic(path.join(BACKUP_DIR, `allmylife-${localDay()}.json`), buf);
      await pruneBackups();
    } catch (err) {
      console.error(`  Daily copy not saved: ${err.message}`);
    }
    syncSoon();
    return restore ? 'swapped' : 'ok';
  }));
}
// Is what is on disk still what lookAtDisk found, byte for byte?
// (Can't it be read now, though it could a moment ago? Then nobody knows, and it is no other window's save.)
const sameDisk = async (seen) => {
  const { print } = await lookAtDisk();
  if (print === 'unread' && seen.print !== 'unread') throw cantRead();
  return print === seen.print;
};
const cantRead = () => Object.assign(new Error('The drive can’t read the file with your memories (allmylife.json) at this moment.'), { status: 503 });
// Held by another program for longer than a moment: what this save would go over isn't known, so it waits (the page sends it again).
const seenForSure = () => patient(lookAtDisk).catch(() => {
  throw Object.assign(new Error('Another program is using the file with your memories.'), { status: 503 });
});
// Does a window that goes by these versions know nothing yet of the last backup restored here?
// Every timeline names the last restore it comes after (libRestored; the save that swaps one in: libRestore), so this holds
// after a start too, and an ordinary save of another window is never taken for a restore.
const lastRestoreOf = (t) => t.libRestore || t.libRestored || null;
const overRestore = (disk, bases, lib, restore = null) => bases.length > 0 && !bases.includes(disk.stamp) && lastRestoreOf(disk) !== (restore ? lib.libRestored || null : lastRestoreOf(lib));
async function writeTimeline(buf, stamp, lib, flush, still) {
  const st = await writeAtomic(DATA_FILE, buf, true, flush, still);
  // (The swap changes its ctime; and another program can have put its own there since.)
  const now = st && (await fsp.stat(DATA_FILE, { bigint: true }).catch(() => null));
  onDisk = now && unchanged(now) === unchanged(st) ? { is: thisFile(now), ...diskPart({ ...lib, stamp }) } : null;
  wrote = { stamp, print: lib.print };
  thereIsOne(wrote);
}
let wrote = null; // the last timeline this server wrote: { stamp, print }, whatever became of the file since

/*
 * A backup's timeline and its library, together or not at all. All that takes room is done first; then the timeline
 * that is there is kept beside it (allmylife.before-<mark>.json, flushed; NONE_BEFORE: there was none), the backup's is
 * written, and its library goes in. If that can't be done, the timeline from before is renamed back, which needs no
 * room, and the save is refused: nothing has changed, and the backup's library waits for that window to try again.
 * Only when going back fails too, or AllMyLife stops in between, the timeline on disk names a library that isn't in:
 * library.unsettled, and settle() below.
 */
const besideFor = (mark) => path.join(DATA_DIR, `allmylife.before-${mark}.json`);
const NONE_BEFORE = Buffer.from('There was no timeline here before the restore.');
const timelineBytes = () => fsp.readFile(DATA_FILE).catch((err) => (err.code === 'ENOENT' ? NONE_BEFORE : Promise.reject(err)));
let began = null; // the folder was a new one before the restore of this file beside it: { beside }
let turning = false; // under way: whoever asks for the timeline or the library waits for how it ends
// disk: what lookAtDisk found, which it was agreed to go over. → false: another AllMyLife saved the timeline meanwhile, so nothing was done.
async function putBackup(mark, buf, stamp, lib, disk) {
  const beside = besideFor(mark);
  began = fresh && { beside };
  await imports.hold('restore'); // an import belongs to the library that is about to be replaced
  // Refused: nothing has changed, an import goes on, and the backup's photos stay a while for the next try.
  const refuse = (err) => {
    console.error(`  The backup wasn’t restored: ${err.message || err.why}`);
    restBegins();
    if (!library.unsettled && !frozen) imports.letGo();
    return notRestored(err.full || err.status === 507 || ['ENOSPC', 'EDQUOT'].includes(err.code) ? 507 : err.status);
  };
  turning = true;
  try {
    try {
      await waitAt('agreed');
      await library.call('restoreReady', { mark, disk: disk.libCommits });
      await fsp.mkdir(BACKUP_DIR, { recursive: true });
      const blind = disk.print === 'unread'; // the drive can't read the one that is there: it is kept by a second name, unread
      const was = blind ? null : await timelineBytes();
      if (!(await sameDisk(disk))) throw Object.assign(new Error('it was saved by another AllMyLife meanwhile'), { conflict: true });
      if (blind) await fsp.link(DATA_FILE, beside);
      else await writeFlushed(beside, was);
      crashAt('prepared');
      await waitAt('copied');
      await writeTimeline(buf, stamp, lib, true, () => sameDisk(disk));
    } catch (err) {
      await fsp.rm(beside, { force: true }).catch(() => {});
      const no = refuse(err);
      if (err.conflict) return false;
      throw no;
    }
    crashAt('swapped');
    await waitAt('written');
    const r = await library.call('swapIn', { mark, libCommits: lib.libCommits || [] }).catch((err) => ({ swapped: false, back: false, why: err.message }));
    if (r.swapped && r.opened) {
      library.state = 'on';
      library.info = { state: 'on', libraryId: r.libraryId, rev: r.rev, schema: r.schema, readOnly: false };
    } else {
      crashAt('going-back');
      let gone = false;
      if (!r.swapped && r.back) {
        await goBack(beside, lib.print).then(() => (gone = true), (err) => console.error(`  The timeline from before the restore couldn’t be put back: ${err.message}`));
      }
      crashAt('gone-back');
      // As it was; or else (it couldn't go back, or the library isn't open) it is settled now, or by the next save or load.
      if (!gone || !r.opened) await openLibrary({ again: true });
      if (gone) throw refuse(r);
      if (!r.swapped && library.unsettled) throw unsettled();
      if (!r.swapped && (await timelineNow()).libRestore !== mark) throw refuse(r); // (its library turned out damaged)
    }
    crashAt('restored');
    // It is in: nothing from here on may say that it isn't.
    landed(mark);
    if (!library.unsettled) await imports.open().catch((err) => console.error(`  Import: ${err.message}`));
    if (library.on) await fsp.rm(beside, { force: true }).catch(() => {}); // (one that stays is harmless, and goes at a start)
    return true;
  } finally {
    turning = false;
  }
}
// over: only over the timeline with this print, the one the restore wrote (another AllMyLife may have saved over it since).
async function goBack(beside, over) {
  if (await testWord('back')) throw new Error('EBUSY: resource busy or locked, rename'); // (failing, lib/library-worker.cjs)
  await waitAt('return');
  const still = async () => { if (!(await sameDisk({ print: over }))) throw new Error('another AllMyLife has saved it since'); };
  const was = await fsp.readFile(beside).catch(() => null); // (one the drive can't read is a timeline)
  if (!was || !NONE_BEFORE.equals(was)) await patient(() => still().then(() => fsp.rename(beside, DATA_FILE)));
  else {
    await patient(() => still().then(() => fsp.rm(DATA_FILE, { force: true })));
    await fsp.rm(beside, { force: true }).catch(() => {});
    // As it was: lost, by what is left of it (lostAs), or else a new folder, whatever this restore left in it.
    fresh = began && began.beside === beside ? { empty: true, copies: await copiesThere() } : null;
  }
  onDisk = null;
}
// Going back later, at a start or at a next try, somebody can have saved the timeline that gives way: it is kept in backups/.
// → its name, for the page to say so (replacedAs).
let replacedAs = '';
async function keepReplaced(mark, print) {
  const name = `allmylife-replaced-${mark}-${print.slice(0, 8)}.json`;
  const kept = path.join(BACKUP_DIR, name);
  await secondName(DATA_FILE, kept);
  return name;
}

/*
 * One after another, and the one check for a restore that isn't all in place (library.unsettled): whatever saves,
 * deletes, backs up or restores comes through here. First it is tried again; if it still can't be, nothing is done.
 */
function inTurn(fn) {
  const job = queue.then(settle).then(fn);
  queue = job.catch(() => {});
  return job;
}
const unsettled = () => Object.assign(new Error(library.refusal), { status: library.unsettled === 'full' ? 507 : 503 });
async function settle() {
  // Its worker ended by itself (out of memory, say): started again, or whatever is saved next would go without its library changes.
  if (library.stopped) {
    await openLibrary({ again: 'stopped' });
    if (library.on) {
      await imports.open().catch((err) => console.error(`  Import: ${err.message}`));
      settleSoon();
    }
  }
  if (!library.unsettled) {
    if (library.state !== 'busy') return;
    // Another AllMyLife's folder: is it that one's restore that isn't in place?
    const disk = (await currentDisk().catch(() => null)) || (await timelineNow());
    if (!(disk.libRestore || disk.unread) || !(await library.call('waits', { tl: { libRestore: disk.libRestore, unread: disk.unread, back: wayBack(disk.libRestore) } }))) return;
  }
  await openLibrary({ again: true });
  if (library.unsettled) throw unsettled();
  await imports.open().catch((err) => console.error(`  Import: ${err.message}`));
  settleSoon();
}
// Before the timeline or the library is read: a restore under way ends first, and one that isn't in place is tried again.
const settled = () => (turning || library.state === 'busy' || library.stopped ? inTurn(() => {}).catch(() => {}) : null);

// A backup's library, ready to go in with its timeline. In the same queue: one that arrived between a save's look at
// the waiting library and its swap would take its place, and that save's timeline would be left without its own.
const prepareRestore = (what) => inTurn(async () => {
  await waitAt('prepare');
  // Held by another program at the start, and there after all: opened now, so that its last changes are settled before Undo
  // needs them, and a newer AllMyLife's is seen for what it is.
  if (library.state === 'missing' && (await library.call('isBack'))) await openLibrary({ again: true });
  const r = await library.call('prepareRestore', what);
  if (what.keep && !turn) quiet.add(r.mark);
  return r;
});

// ─── the library ───
const wayBack = (mark) => !!mark && fs.existsSync(besideFor(mark));
// What the timeline on disk says of its library; {}: there is none; or why it can't say. back: the one from before a
// restore is still beside it.
async function timelineNow() {
  const r = await check({ kind: 'timeline', file: DATA_FILE }).catch(() => ({ unread: true }));
  if (r.ok) return { print: r.print, libraryId: r.libraryId, libCommits: r.libCommits, libRestore: r.libRestore, back: wayBack(r.libRestore) };
  if (r.missing) return (await lostAs({ print: 'none' })) ? { damaged: true } : {}; // (gone: whose the library is, nobody can say)
  return r.unread ? { unread: true } : { damaged: true };
}
// Opened at start, for the timeline on disk: recovery, a restore left half done, and the pictures
// already in memories become items (only new ones after the first start). Never stops AllMyLife
// from starting: a library that can't open is just off.
// again: it is running, and what couldn't be opened or put in place is tried once more.
async function openLibrary({ sync = true, again = false } = {}) {
  await library.lock().catch(() => {}); // first: what the timeline says is only acted on by the AllMyLife that has the folder
  let tl = await timelineNow();
  try {
    await waitAt('opening');
    await library.open(tl, again);
    if (library.unsettled === 'damaged') await toItself(async () => {
      // (Read again now that no other AllMyLife can save: one can have, since.)
      const { print } = tl;
      tl = await timelineNow();
      if (tl.print !== print) await library.open(tl, true);
      if (library.unsettled !== 'damaged') return;
      // The backup's library never can go in (damaged, or gone): the timeline from before comes back, or else the library from before stays.
      const beside = besideFor(tl.libRestore);
      if (fs.existsSync(beside)) {
        const name = await keepReplaced(tl.libRestore, tl.print);
        await library.call('oldBack', { mark: tl.libRestore });
        await goBack(beside, tl.print).then(() => (replacedAs = name), (err) => console.error(`  The timeline from before the restore couldn’t be put back: ${err.message}`));
      } else await library.call('setAside');
      tl = await timelineNow();
      await library.open(tl, true);
    });
    // What restores left beside the timeline goes, once the library that is open is the timeline's own.
    if (library.on && !tl.unread && !tl.damaged && (!tl.libRestore || (await library.call('restoreState')).last === tl.libRestore)) {
      if (tl.libRestore) {
        landed(tl.libRestore); // (one that went in only now)
      }
      for (const n of await fsp.readdir(DATA_DIR)) if (/^allmylife\.before-[A-Za-z0-9_-]+\.json$/.test(n)) await fsp.rm(path.join(DATA_DIR, n), { force: true }).catch(() => {});
    }
    if (library.on && sync) await library.call('sync', { file: DATA_FILE });
  } catch (err) {
    if (err.code === 'ENOSPC' && library.unsettled) library.info.restore = 'full'; // (so it says what helps: free some room)
    console.error(`  Library: ${err.message}`);
  }
  return library.state;
}
// New pictures in memories become items a few seconds after a save (in the worker; never in the way).
let syncTimer = null;
function syncSoon() {
  if (!library.on) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    if (frozen || !library.on) return;
    queue = queue.then(() => library.call('sync', { file: DATA_FILE })).catch(() => {});
  }, 3000);
  syncTimer.unref();
}

async function handleData(req, res, query) {
  if (!fromThisMachine(req)) return send(res, 403, 'Forbidden');

  if (req.method === 'GET') {
    // ?which: only which timeline it is, not the whole of it (another one took its place: a backup, Start over).
    if (query.has('which')) return sendJson(res, 200, { timelineId: ((await currentDisk().catch(() => null)) || {}).timelineId });
    await settled();
    try {
      const read = async () => check({ kind: 'print', buf: await fsp.readFile(DATA_FILE) });
      const { buf, print } = await read().catch((err) => (err.code ? Promise.reject(err) : read())); // (the checker's thread ended: here, then)
      // The person started with an empty one (handleLost): for the page, as at a first start.
      const disk = await currentDisk().catch(() => null);
      if (disk && disk.blank && disk.print === print) {
        res.writeHead(204, { 'Cache-Control': 'no-store', 'X-AllMyLife-Print': print, 'X-AllMyLife-Base': disk.stamp });
        return res.end();
      }
      res.setHeader('X-AllMyLife-Print', print); // (the page's next save names it: the version it goes over)
      return send(res, 200, buf, MIME['.json']); // the bytes as they are
    } catch (err) {
      if (err.code === 'ENOENT') {
        if (await lostAs(await seenForSure())) return send(res, 410, 'Your timeline file (allmylife.json) is missing');
        res.writeHead(204, { 'Cache-Control': 'no-store' });
        return res.end();
      }
      throw err;
    }
  }

  // PUT is the normal save; POST is the last-moment save a closing page sends (sendBeacon).
  if (req.method === 'PUT' || req.method === 'POST') {
    if (frozen) return send(res, 503, 'AllMyLife is moving your memories to another folder');
    if (!String(req.headers['content-type'] || '').includes('application/json')) {
      return send(res, 415, 'Expected JSON');
    }
    let checked;
    try {
      checked = await check({ kind: 'timeline', buf: await readBody(req, MAX_JSON) });
    } catch (err) {
      if (err.status) return send(res, err.status, err.message);
      throw err;
    }
    if (!checked.json) return send(res, 400, 'Invalid JSON');
    if (!checked.ok) return send(res, 400, 'Not an AllMyLife timeline');
    const header = req.headers['x-allmylife-base'];
    const bases = header !== undefined ? [String(header)] : query.getAll('base');
    const force = (req.headers['x-allmylife-force'] || query.get('force')) === '1';
    const pending = req.headers['x-allmylife-pending'] ?? query.get('pending');
    const own = { print: String(req.headers['x-allmylife-print'] || query.get('print') || ''), pending: /^\d{1,9}$/.test(pending || '') ? Number(pending) : null };
    // What the person chose to put it in the place of. ('1': an older page's, which knew only of one that can't be read.)
    const choice = String(req.headers['x-allmylife-restore'] || query.get('restore') || '').replace(/^1$/, 'unread');
    let result;
    try {
      result = await save(checked.buf, checked.stamp, bases, force, checked, choice, own);
    } catch (err) {
      if ([503, 507].includes(err.status)) return send(res, err.status, err.message); // (the page shows these words)
      throw err;
    }
    if (result.lost) res.setHeader('X-AllMyLife-Lost', result.lost); // (for this window's version to be kept all the same)
    if (result === 'conflict' || result.lost) return send(res, 409, 'Changed in another window');
    if (result === 'library') return send(res, 409, 'Library changed in another window');
    if (result === 'restore') return send(res, 409, 'Library replaced: another window restored a backup');
    return send(res, 200, JSON.stringify({ ok: true, savedAt: new Date().toISOString(), print: checked.print, ...(result === 'swapped' ? { libSwapped: true } : {}) }), MIME['.json']);
  }

  return send(res, 405, 'Method not allowed');
}

// GET/PUT /api/history: the page's Undo steps. They belong to one saved version of the timeline
// (the page checks that), so this only keeps the file.
async function handleHistory(req, res) {
  if (!fromThisMachine(req)) return send(res, 403, 'Forbidden');
  if (req.method === 'GET') {
    try {
      return send(res, 200, await fsp.readFile(HISTORY_FILE, 'utf8'), MIME['.json']);
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
      res.writeHead(204, { 'Cache-Control': 'no-store' });
      return res.end();
    }
  }
  if (req.method !== 'PUT' && req.method !== 'POST') return send(res, 405, 'Method not allowed');
  if (frozen) return send(res, 503, 'AllMyLife is moving your memories to another folder');
  if (!String(req.headers['content-type'] || '').includes('application/json')) return send(res, 415, 'Expected JSON');
  let checked;
  try {
    checked = await check({ kind: 'history', buf: await readBody(req, MAX_JSON) });
  } catch (err) {
    return send(res, err.status || 400, err.status ? err.message : 'Not an undo history');
  }
  if (!checked.ok) return send(res, 400, 'Not an undo history');
  // In the save queue, and only for the timeline as it is on disk: a late write from a window
  // that has fallen behind never replaces the history of a newer version.
  // (By its bytes too, when it names them: a program that changes the timeline can leave its stamp.)
  // Another AllMyLife on the same folder waits for it (toItself), and the timeline is looked at again right before the swap.
  const job = inTurn(() => toItself(async () => {
    const current = await currentDisk().catch(() => null);
    if (!current || current.stamp !== checked.stamp || (checked.of && checked.of !== current.print)) return 'conflict';
    await writeAtomic(HISTORY_FILE, checked.buf, false, false, () => sameDisk(current));
    return 'ok';
  })).catch((err) => {
    if (err.conflict) return 'conflict';
    if (![503, 507].includes(err.status)) throw err;
    return err;
  });
  const result = await job;
  if (result instanceof Error) return send(res, result.status, result.message);
  if (result === 'conflict') return send(res, 409, 'The timeline has changed since');
  return send(res, 200, JSON.stringify({ ok: true }), MIME['.json']);
}

/*
 * The library (docs/plans/photo-library-foundations.md):
 *   GET  /api/library[?since=<rev>]   everything, or what changed after a rev (JSON straight from the worker);
 *                                     when the library isn't usable: { state, wanted?, copies?, says? } (says: a restored
 *                                     backup isn't all in place, and why, in words the page shows)
 *   POST /api/library/stage           { id, pending, ops, expect?, sure? }: a change waiting for its timeline save
 *   POST /api/library/unstage         { id }: that change won't be saved after all
 *   PUT  /api/library/restore         a library file (the browser version's restore): { mark, libraryId }
 *   POST /api/library/restore-from    { replaced: <mark> } (Undo of a restore) or { copy: <daily copy name> }
 *   GET  /api/library/check           what is in the photo folders, and files nothing uses (Check library)
 *   POST /api/library/unused          { files: [names the check listed] }: deletes those still used nowhere:
 *                                     { removed: [names], bytes, kept: [{ name, why, kind }] }
 *   POST /api/library/empty           { ids }: files of items in Recently deleted, where nothing else needs
 *                                     them: { removed, kept: [{ id, why }] }
 *   POST /api/library/restoring       a backup is about to be put back: nothing is emptied or deleted meanwhile;
 *                                     { over: <mark or ''> }: it was given up, or is in and had no library
 *   GET  /api/library/doc/<id>/look   what a document shows inside, for its page: { id, edited_at, format, type: 'view' | 'text' |
 *                                     'none', view?, text?, rtl?, more?, pages?, locked? }; else { error, why: 'missing' | 'away' | 'busy' }
 *   GET  /api/library/doc/<id>/view   the pages of a Word or PowerPoint file (lib/office-view.cjs), as a model that public/officepages.js
 *                                     draws, its tag in X-AllMyLife-Tag; or { problem }: the plain preview takes its place
 *   GET  /api/library/doc/<id>/picture?v=<tag>&p=<name>   one picture inside it; 409 when the file was edited since
 *   POST /api/library/doc/<id>/pages  { pages, edited_at }: the pages its viewer counted, while edited_at is still the
 *                                     document's (else 409, why 'edited'). Not an Undo step
 *   POST /api/library/before-convert  copies of the timeline and its Undo history in backups, before the
 *                                     page converts its pictures into items (3.0.0): { ok, files }
 */
// The timeline and its Undo history as they are, kept in backups before the pictures become library items
// (backups/before-3.0.0-allmylife.json and -undo-history.json; a later conversion, of pictures an older
// version added, gets copies with the time in their names). Never pruned. In the save queue.
async function beforeConvertCopies() {
  await fsp.mkdir(BACKUP_DIR, { recursive: true });
  let tag = 'before-3.0.0';
  if (fs.existsSync(path.join(BACKUP_DIR, `${tag}-allmylife.json`))) tag = `before-3.0.0-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  const out = [];
  for (const [from, name] of [[DATA_FILE, 'allmylife.json'], [HISTORY_FILE, 'undo-history.json']]) {
    let buf;
    try {
      buf = await fsp.readFile(from);
    } catch (err) {
      if (err.code === 'ENOENT') continue;
      throw err;
    }
    await writeAtomic(path.join(BACKUP_DIR, `${tag}-${name}`), buf, false, true);
    out.push(`${tag}-${name}`);
  }
  return out;
}
// Whoever goes on to another document doesn't leave a reading behind. → null: they have
async function whileWaiting(res, read) {
  const left = new AbortController();
  res.on('close', () => left.abort());
  try {
    return { r: await read(left.signal) };
  } catch (err) {
    if (err.name !== 'AbortError') throw err;
    res.destroy();
    return null;
  }
}
// The pages of a Word or PowerPoint file, or one picture in it.
async function documentPages(req, res, id, its) {
  const got = await whileWaiting(res, (signal) => imports.docView(id, signal, its));
  if (!got) return;
  const { r } = got;
  if (r === 'edited') return send(res, 409, 'The document was changed since.');
  if (its && !r) return send(res, 404, 'Not found');
  if (r.problem) return sendJson(res, 200, { problem: r.problem });
  const head = { 'Content-Type': its ? r.type : MIME['.json'], 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  if (its) head['Cache-Control'] = 'private, max-age=3600'; // (its address names this very version of the file)
  else head['X-AllMyLife-Tag'] = r.tag;
  res.writeHead(200, head);
  res.end(its ? r.data : r.json);
}
async function handleLibrary(req, res, rest, query) {
  if (!fromThisMachine(req)) return send(res, 403, 'Forbidden');
  if (library.stopped) await settled();
  if (rest === '' && req.method === 'GET') {
    await settled();
    if (replacedAs) res.setHeader('X-AllMyLife-Replaced', replacedAs); // (said once: replacedTimeline in app.js)
    if (!library.readable) return sendJson(res, 200, { ...(library.info || {}), state: library.state, ...(library.unsettled ? { says: library.refusal } : {}) });
    const since = query.has('since') ? Number(query.get('since')) : null;
    const bytes = await library.call('load', { since: Number.isInteger(since) ? since : null });
    res.writeHead(200, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-AllMyLife-Library': library.state });
    return res.end(bytes);
  }
  // How far a very large change is (the page asks while it waits for /stage).
  if (rest === '/progress' && req.method === 'GET') {
    const p = library.progress;
    return sendJson(res, 200, p && p.id === query.get('id') ? { done: p.done, total: p.total } : {});
  }
  if (rest === '/check' && req.method === 'GET') {
    try {
      settleSoon();
      await queue;
      return sendJson(res, 200, await checkLibrary());
    } catch (err) {
      return send(res, 500, `the photos folder can’t be read (${err.code || err.message})`);
    }
  }
  if (rest === '/added' || rest === '/added/small') return handleAdded(req, res, rest, query);
  const doc = /^\/doc\/([A-Za-z0-9_-]{1,64})\/(look|view|picture|pages)$/.exec(rest);
  if (doc) {
    if (req.method !== (doc[2] === 'pages' ? 'POST' : 'GET')) return send(res, 405, 'Method not allowed');
    try {
      if (doc[2] === 'look') {
        const got = await whileWaiting(res, (signal) => imports.docLook(doc[1], signal));
        return got ? sendJson(res, 200, got.r) : undefined;
      }
      if (doc[2] === 'view' || doc[2] === 'picture') return await documentPages(req, res, doc[1], doc[2] === 'picture' ? { tag: query.get('v') || '', part: query.get('p') || '' } : undefined);
      return sendJson(res, 200, await imports.docPages(doc[1], JSON.parse((await readBody(req, 4096)).toString('utf8') || '{}') || {}));
    } catch (err) {
      if (!err.status && !(err instanceof SyntaxError)) console.error(err);
      return sendJson(res, err.status || (err instanceof SyntaxError ? 400 : 500), { error: err.status ? err.message : 'Bad request', why: err.why || 'other' });
    }
  }
  if (imports.owns(rest)) {
    try {
      const body = req.method === 'POST' ? JSON.parse((await readBody(req, rest === '/import/choose' ? MAX_JSON : 65536)).toString('utf8') || '{}') : null;
      const out = await imports.answer(req.method, rest, query, body);
      return out.text === undefined ? sendJson(res, 200, out.json) : send(res, 200, out.text, MIME['.json']);
    } catch (err) {
      if (err instanceof SyntaxError) return send(res, 400, 'Bad request');
      if (err.need) return sendJson(res, err.status, { error: err.message, need: err.need, free: err.free });
      if (!err.status) console.error(err);
      return sendJson(res, err.status || 500, { error: err.message });
    }
  }
  if (req.method !== 'POST' && req.method !== 'PUT') return send(res, 405, 'Method not allowed');
  if (frozen) return send(res, 503, 'AllMyLife is moving your memories to another folder');
  if (rest === '/empty') {
    if (req.method !== 'POST') return send(res, 405, 'Method not allowed');
    if (!library.on) return send(res, 423, library.refusal);
    let ids;
    try {
      ids = JSON.parse((await readBody(req, MAX_JSON)).toString('utf8')).ids;
    } catch {
      ids = null;
    }
    if (!Array.isArray(ids) || !ids.length || !ids.every((x) => typeof x === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(x))) return send(res, 400, 'Bad request');
    try {
      return sendJson(res, 200, await emptyDeleted([...new Set(ids)]));
    } catch (err) {
      return send(res, err.status || 500, err.message);
    }
  }
  if (rest === '/unused') {
    if (req.method !== 'POST') return send(res, 405, 'Method not allowed');
    if (!library.on) return send(res, 423, library.refusal);
    let files;
    try {
      files = JSON.parse((await readBody(req, MAX_JSON)).toString('utf8')).files;
    } catch {
      files = null;
    }
    if (!Array.isArray(files) || !files.length || !files.every((x) => typeof x === 'string' && x.length <= 1000)) return send(res, 400, 'Bad request');
    try {
      return sendJson(res, 200, await deleteUnused(files));
    } catch (err) {
      return send(res, err.status || 500, err.message);
    }
  }
  if (rest === '/stage') {
    if (!library.on) return send(res, 423, library.refusal);
    let body;
    try {
      body = await readBody(req, MAX_JSON);
    } catch (err) {
      return send(res, err.status || 400, err.message);
    }
    try {
      // Read and answered in the worker: a 15,000-picture change is never parsed here.
      const out = await library.call('stageText', { text: body.toString('utf8') });
      return send(res, 200, out, MIME['.json']);
    } catch (err) {
      return send(res, err.status && err.status < 500 ? err.status : 500, err.message);
    }
  }
  if (rest === '/unstage') {
    if (!library.on) return send(res, 423, library.refusal);
    try {
      await library.call('unstage', JSON.parse((await readBody(req, 4096)).toString('utf8')));
      return send(res, 200, 'ok');
    } catch (err) {
      return send(res, err.status && err.status < 500 ? err.status : 500, err.message);
    }
  }
  if (rest === '/restoring') {
    // A page is about to put a backup back (the browser version its photos one by one, before its library), or is done.
    if (query.has('turn')) return takeTurn(res);
    let over = null;
    try {
      ({ over = null } = JSON.parse((await readBody(req, 4096)).toString('utf8') || '{}') || {});
    } catch {
      return send(res, 400, 'Bad request');
    }
    if (typeof over === 'string') landed(over);
    else {
      restBegins();
      begun++;
    }
    return sendJson(res, 200, {});
  }
  if (rest === '/before-convert') {
    if (!library.on) return send(res, 423, library.refusal);
    let files;
    try {
      files = await inTurn(beforeConvertCopies);
    } catch (err) {
      return send(res, err.status || 500, err.message);
    }
    return sendJson(res, 200, { ok: true, files, ...(TEST_HOOKS && process.env.ALLMYLIFE_TEST_BREAK_CONVERT === '1' ? { breakCheck: true } : {}) });
  }
  // Tests only (ALLMYLIFE_TEST_HOOKS=1): a write as an import or the background makes it (no route reaches
  // one yet), the worker's clock moved on (the daily copy), and the library as plain rows.
  if (TEST_HOOKS && rest === '/test') {
    let q;
    try {
      q = JSON.parse((await readBody(req, MAX_JSON)).toString('utf8'));
    } catch {
      return send(res, 400, 'Bad request');
    }
    if (!q || !['write', 'setClock', 'dump', 'dailyCopies', 'importSeen', 'offer', 'empty', 'backup', 'die'].includes(q.op)) return send(res, 400, 'Bad request');
    try {
      // What the desktop app does for a folder picked or dropped, and what Empty Recently deleted will call.
      if (q.op === 'offer') return sendJson(res, 200, { token: q.args.dir ? imports.offerFolder(q.args.dir) : imports.offerSource(q.args.paths) });
      if (q.op === 'backup') return sendJson(res, 200, { token: offerFile(q.args.file) });
      if (q.op === 'empty') return sendJson(res, 200, await emptyDeleted(q.args.ids));
      return sendJson(res, 200, (await library.call(q.op, q.args || {})) ?? null);
    } catch (err) {
      return send(res, err.status || 500, err.message);
    }
  }
  if (rest === '/restore' || rest === '/restore-from') {
    if (!(await hasTurn(req))) return refuser(req, res)(423, OTHER_RESTORE);
    if (!['on', 'missing', 'foreign', 'newer'].includes(library.state)) return send(res, 423, library.refusal);
    let file;
    let keep = false;
    let gz = false;
    if (rest === '/restore') {
      file = uploadName();
      try {
        await whilePutting(async () => fsp.writeFile(file, await readBody(req, 4 * 1024 ** 3)));
      } catch (err) {
        await fsp.rm(file, { force: true }).catch(() => {});
        return send(res, err.status || 400, err.message);
      }
    } else {
      let q;
      try {
        q = JSON.parse((await readBody(req, 4096)).toString('utf8'));
      } catch {
        return send(res, 400, 'Bad request');
      }
      keep = true;
      if (q && typeof q.replaced === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(q.replaced)) file = path.join(BACKUP_DIR, `library-replaced-${q.replaced}.db`);
      else if (q && typeof q.copy === 'string' && /^library-\d{4}-\d\d-\d\d\.db\.gz$/.test(q.copy)) (file = path.join(BACKUP_DIR, q.copy)), (gz = true);
      else return send(res, 400, 'Bad request');
      if (!fs.existsSync(file)) return send(res, 404, 'That copy of the library is gone');
    }
    try {
      return sendJson(res, 200, await whilePutting(() => prepareRestore({ file, gz, keep })));
    } catch (err) {
      return send(res, err.status || 500, err.message);
    } finally {
      if (!keep) await fsp.rm(file, { force: true }).catch(() => {});
    }
  }
  return send(res, 404, 'Not found');
}

// A newer AllMyLife's library may have a better file by this name (optimized, say): that one stays.
const newerHas = async (name) => library.newer && !!(await fsp.stat(path.join(PHOTO_DIR, name)).catch(() => null));

// PUT /api/photos/<name> stores one photo (or its thumbnail) in data/photos.
async function handlePhotoUpload(req, res, name) {
  if (!fromThisMachine(req)) return send(res, 403, 'Forbidden');
  if (frozen) return send(res, 503, 'AllMyLife is moving your memories to another folder');
  if (req.method !== 'PUT') return send(res, 405, 'Method not allowed');
  if (!PHOTO_NAME.test(name)) return send(res, 400, 'Bad photo name');
  ours(name);
  noteUse(name, CLAIM_REST);
  stillRestoring();
  if (!String(req.headers['content-type'] || '').startsWith('image/')) return send(res, 415, 'Expected an image');
  let body;
  try {
    body = await readBody(req, MAX_PHOTO);
  } catch (err) {
    return send(res, err.status || 400, err.message);
  }
  if (!body.length) return send(res, 400, 'Empty file');
  try {
    await fsp.mkdir(PHOTO_DIR, { recursive: true });
    if (!(await newerHas(name))) await writeAtomic(path.join(PHOTO_DIR, name), body);
  } catch (err) {
    if (err.code === 'ENOSPC') return send(res, 507, 'The disk is full'); // stops an import, like a video's
    throw err;
  }
  return send(res, 200, JSON.stringify({ ok: true, file: name }), MIME['.json']);
}

// PUT /api/videos/<name> stores one video in data/photos, never over another one: 409 when a video with other bytes has
// the name (two imports can find it free at the same moment; the page then takes its next name). A video can be up to
// 2 GB, so the body goes straight to disk as it arrives and is never held in memory (readBody would hold all of it).
async function handleVideoUpload(req, res, name) {
  const refuse = refuser(req, res);
  if (!fromThisMachine(req)) return refuse(403, 'Forbidden');
  if (frozen) return refuse(503, 'AllMyLife is moving your memories to another folder');
  if (req.method !== 'PUT') return refuse(405, 'Method not allowed');
  if (!VIDEO_NAME.test(name)) return refuse(400, 'Bad video name');
  ours(name);
  noteUse(name, CLAIM_REST);
  stillRestoring();
  if (!String(req.headers['content-type'] || '').startsWith('video/')) return refuse(415, 'Expected a video');
  const declared = req.headers['content-length'];
  if (!/^\d+$/.test(declared || '')) return refuse(411, 'The size of the video is needed (Content-Length)');
  const size = Number(declared);
  if (size === 0) return refuse(400, 'Empty file');
  if (size > MAX_VIDEO) return refuse(413, 'Too large');
  const file = path.join(PHOTO_DIR, name);
  const tmp = tmpName(file);
  try {
    await fsp.mkdir(PHOTO_DIR, { recursive: true });
    await receiveVideo(req, tmp, size, name);
    if (frozen) throw httpError(503, 'AllMyLife is moving your memories to another folder');
    try {
      await patient(() => place(tmp, file)); // in one step: free, or taken
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      if (!(await sameBytes(tmp, file).catch(() => false))) throw httpError(409, 'Another video has this name');
      await fsp.rm(tmp, { force: true });
    }
  } catch (err) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    if (err.code === 'ENOSPC') return refuse(507, 'The disk is full');
    if (err.status) return refuse(err.status, err.message);
    console.error(err);
    return refuse(500, 'Server error');
  }
  return send(res, 200, JSON.stringify({ ok: true, file: name, size }), MIME['.json']);
}
// PUT /api/library/added?name=…&modified=…[&side=doc[&zone=3]]: a photo or video added to a memory, the exact file, into Photos and
// Videos (lib/imports.cjs, addPicture); GET says where such a file goes. PUT /api/library/added/small?id=…: its small picture.
async function handleAdded(req, res, rest, query) {
  // side=doc: for a memory's documents. Those refusals are { error, why }: the page asks for the folder, say, by the why.
  const side = query.get('side') === 'doc' ? 'doc' : null;
  const refuser1 = refuser(req, res);
  const refuse = (status, error, why = { 413: 'too-large', 507: 'full', 503: 'busy' }[status] || 'other') => (side ? refuser1(status, JSON.stringify({ error, why }), MIME['.json']) : refuser1(status, error));
  if (req.method === 'GET' && rest === '/added') return sendJson(res, 200, await imports.addedTo(side));
  if (req.method !== 'PUT') return refuse(405, 'Method not allowed');
  if (frozen) return refuse(503, 'AllMyLife is moving your memories to another folder');
  try {
    if (rest === '/added/small') return sendJson(res, 200, await imports.addSmall({ id: query.get('id') || '', jpeg: await readBody(req, MAX_PHOTO) }));
    const name = (query.get('name') || '').split(/[\\/]/).pop();
    const size = /^\d{1,15}$/.test(req.headers['content-length'] || '') ? Number(req.headers['content-length']) : 0;
    if (!name || name.length > 255 || !size) return refuse(400, 'Bad request');
    if (size > MAX_VIDEO) return refuse(413, 'it is too large');
    const modified = Number(query.get('modified'));
    const zone = /^[0-4]$/.test(query.get('zone') || '') ? Number(query.get('zone')) : null; // (its file came from the internet: lib/webmark.cjs)
    const receive = async (file, halted) => {
      const hash = crypto.createHash('sha256');
      await receiveVideo(req, file, size, null, { hash, halted });
      return hash.digest('hex');
    };
    const added = await imports.addPicture({ name, modified: Number.isFinite(modified) && modified > 0 && modified < 8e12 ? modified : null, side, zone, receive });
    noteUse(added.item.id, UNUSED_REST);
    return sendJson(res, 200, added);
  } catch (err) {
    if (err.code === 'ENOSPC') return refuse(507, 'the drive is full');
    if (!err.status) console.error(err);
    return refuse(err.status || 500, err.status ? err.message : 'it couldn’t be saved', err.why);
  }
}
function refuser(req, res) {
  // A refusal is sent once the rest of the body has been read and thrown away: a browser that is
  // still sending when the connection closes sees no answer at all (status 0), and the page could
  // not tell "the disk is full" or "moving" from a crash. A body far bigger than announced, or one
  // that takes too long, gets its connection closed instead.
  // Settles once the answer is sent, so the request still counts as active until then.
  return (status, msg, type) =>
    new Promise((resolve) => {
      if (res.headersSent || res.destroyed) return resolve();
      if (req.readableEnded || req.destroyed) return resolve(send(res, status, msg, type));
      const limit = Math.min(Number(req.headers['content-length']) || 0, MAX_VIDEO) + 1024 * 1024;
      let got = 0;
      const finish = (close) => {
        clearTimeout(timer);
        req.off('data', onData);
        req.off('end', onEnd);
        req.off('close', onClose);
        if (!res.headersSent && !res.destroyed) {
          if (close) res.setHeader('Connection', 'close');
          send(res, status, msg, type);
        }
        resolve();
      };
      const onData = (c) => {
        got += c.length;
        if (got > limit) finish(true);
      };
      const onEnd = () => finish(false);
      const onClose = () => finish(true); // the browser gave up: nobody is left to answer
      const timer = setTimeout(() => finish(true), 15000);
      req.on('data', onData);
      req.on('end', onEnd);
      req.on('close', onClose);
      req.resume();
    });
}

const httpError = (status, message) => Object.assign(new Error(message), { status });

// True when the first bytes are those of the kind of video the name promises.
function startsLikeVideo(head, name) {
  if (name.endsWith('.webm')) return head.length >= 4 && head.readUInt32BE(0) === 0x1a45dfa3; // EBML
  return head.length >= 8 && head.toString('latin1', 4, 8) === 'ftyp'; // MP4
}

// Streams the request body into tmp, pausing the request while the disk catches up. Rejects with
// an error carrying `status` when the body is not what was announced, or the disk's own error.
// Settles only after the file is closed, so the caller can always remove it.
// name null: any file (its first bytes aren't looked at). hash is fed as the bytes arrive; halted() stops it.
function receiveVideo(req, tmp, size, name, { hash = null, halted = () => false } = {}) {
  const need = name && name.endsWith('.webm') ? 4 : 8;
  return new Promise((resolve, reject) => {
    // The connection may have gone while the folder was being made: its 'close' has then been
    // missed, and waiting for 'end' would wait forever.
    if (req.destroyed) return reject(httpError(400, 'The upload stopped early'));
    const out = fs.createWriteStream(tmp);
    const closed = new Promise((r) => out.once('close', r));
    let got = 0;
    let head = name ? [] : null; // the first chunks, held back until the first bytes have been checked
    let done = false;
    const fail = (err) => {
      if (done) return;
      done = true;
      req.off('data', onData);
      req.off('end', onEnd);
      req.resume(); // throw the rest away; the refusal is sent once it has all arrived
      out.destroy();
      closed.then(() => reject(err));
    };
    const onData = (chunk) => {
      got += chunk.length;
      if (got > size) return fail(httpError(413, 'More bytes than announced'));
      if (frozen || halted()) return fail(httpError(503, 'AllMyLife is moving your memories to another folder'));
      if (hash) hash.update(chunk);
      if (head) {
        head.push(chunk);
        const start = Buffer.concat(head);
        if (start.length < need) return;
        head = null;
        if (!startsLikeVideo(start, name)) return fail(httpError(415, 'Not a video'));
        chunk = start;
      }
      if (!out.write(chunk)) {
        req.pause();
        out.once('drain', () => req.resume());
      }
    };
    const onEnd = () => {
      if (done) return;
      if (got !== size) return fail(httpError(400, 'The video did not arrive whole'));
      if (head) return fail(httpError(415, 'Not a video')); // shorter than its first bytes
      done = true;
      out.end();
      closed.then(() => (out.errored ? reject(out.errored) : resolve()));
    };
    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', () => fail(httpError(400, 'The upload stopped early')));
    // 'end' always comes before 'close', so a close with no end means the body never finished.
    req.on('close', () => fail(httpError(400, 'The upload stopped early')));
    out.on('error', fail); // ENOSPC and the like
  });
}

// ── GET /api/backup.zip: the whole timeline and every photo and video, in one file.
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
// A running checksum: crc32(more, crc32(first)) is the checksum of first + more, so a big video
// can be checked in pieces. Node's own zlib.crc32 is much faster on videos; older Node lacks it.
function crc32Js(buf, crc = 0) {
  let c = (crc ^ 0xffffffff) >>> 0;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
const crc32 = typeof zlib.crc32 === 'function' ? (buf, crc = 0) => zlib.crc32(buf, crc) : crc32Js;
const STREAM_OVER = 8 * 1024 * 1024; // bigger files go into a backup in pieces, never whole in memory
// A backup reads this many photos ahead, up to this much memory. Windows' antivirus checks a file when
// the app first opens it (3 to 8 ms each); one at a time, 70,000 files waited 10 minutes for that.
const READ_AHEAD = 8;
const READ_AHEAD_BYTES = 32 * 1024 * 1024;
// A plain zip tops out at 4 GB and 65,535 files; past either, the backup adds ZIP64 records (as
// Windows, 7-Zip and macOS read them), so a timeline of any size fits in one file.
const ZIP32 = 0xffffffff;
const README_TXT = (day, noLibrary, missing, noTimeline) =>
  noTimeline
  ? `AllMyLife photos without a timeline — ${day}\r\n\r\n` +
    'Your timeline can’t be restored from this file: the file it was in (allmylife.json) was damaged when this one was made. It is in here as it was.\r\n\r\n' +
    'The photos folder holds every photo and video that was in your memories folder.\r\n\r\n' +
    'To get your timeline back, start AllMyLife: it offers the newest good copy it has. Or restore an older backup.\r\n'
  : `AllMyLife backup — ${day}\r\n\r\n` +
  (noLibrary
    ? 'This file holds your whole timeline (allmylife.json), and the photos and videos kept with your memories (the photos folder).\r\n\r\nIt does not hold your Personal Media Library, which could not be opened when this backup was made: albums, tags, some photos, and documents and their notes would be missing after a restore.\r\n\r\n'
    : 'This file holds your whole timeline (allmylife.json), your albums (library.db), and the photos and videos kept with your memories (the photos folder).\r\n\r\n') +
  (missing && missing.photos + missing.videos
    ? `Missing from your memories folder when this backup was made, so not in this file: photos: ${missing.photos}, videos: ${missing.videos}.\r\n\r\n`
    : '') +
  'It does not hold what is in your Photos and Videos folder. That folder has a backup of its own: in AllMyLife, open ⋯ → Settings → Keeping your memories safe.\r\n\r\n' +
  'To restore it: in AllMyLife, open ⋯ → Settings, click Restore from backup… and choose this .zip file.\r\n';

// The photo and video files the timeline still uses (with thumbnails and video posters): { used, shown }. When the timeline
// can't be read nobody asks (then every one goes into the backup, to be safe). Files of deleted memories stay on disk, so Undo
// can bring them back, but they never go into a backup. Runs in the checker thread (checkJob): nothing from outside it.
function mediaInUse(data) {
  const used = new Set();
  const items = data.events.flatMap((ev) => (ev ? [ev.items, ...Object.values(ev.postItems || {})].flat() : [])).filter((x) => typeof x === 'string');
  for (const ev of data.events) {
    for (const p of Array.isArray(ev && ev.photos) ? ev.photos : []) {
      if (p && typeof p.file === 'string') used.add(p.file);
      if (p && typeof p.thumb === 'string') used.add(p.thumb);
    }
    for (const v of Array.isArray(ev && ev.videos) ? ev.videos : []) {
      if (v && typeof v.file === 'string') used.add(v.file);
      if (v && typeof v.poster === 'string') used.add(v.poster);
    }
  }
  // A person's profile picture and header photo (2.3.0), and their copy in `profiles`: all that is left of them after an
  // AllMyLife from before 2.3.0 saved the timeline (the page fills them in from there).
  const profiles = data.profiles && typeof data.profiles === 'object' ? Object.values(data.profiles) : [];
  for (const p of [...(Array.isArray(data.people) ? data.people : []), ...profiles]) {
    for (const ph of [p && p.photo, p && p.cover]) {
      if (ph && typeof ph.file === 'string') used.add(ph.file);
      if (ph && typeof ph.thumb === 'string') used.add(ph.thumb);
    }
  }
  const shown = [...used]; // what the timeline itself shows
  // Pictures the library keeps that no memory uses (2.14.0): they go into the backup too.
  for (const n of Array.isArray(data.keptPhotos) ? data.keptPhotos : []) if (typeof n === 'string') used.add(n);
  return { used: [...used], shown, items }; // items: what its memories and their posts hold as the library's
}

// Photos and videos nothing uses any more (copied by an import that was cancelled or undone, or chosen in
// a form that was never saved), as a list for Check library. From 2.14.0 nothing is ever deleted in the
// background (Ali, 21 Dec 2026): this only reports. A file counts as unused when neither the timeline,
// the Undo history, any daily copy (of the timeline or the library), a change on its way nor the library names
// it. Anything unsure (a file that can't be read or isn't whole) reports nothing. Of the Photos and Videos folder
// only what AllMyLife added there for a memory and knows by its item: a file nobody knows is never listed.
// → { unused: [{ name, size, recent }], bytes, groups: [{ id, files, sizes, recent, … }] }: a picture and its small
// one, or a video and its still, are one group. recent: stored in the last day, so perhaps still on its way
// into a memory (a form that is open, an import under way): it is listed, and never deleted.
// lately: the pictures a page asked for, stored or got as "here already", and when. A file is stored once and used
// again by its name (an import run once more, a photo added again after an Undo), so its age alone doesn't say.
const lately = new Map(); // id (the name's part before the first dot, or the item's) -> when
const claimed = new Map(); // the same, only those a page is about to use (not those it merely shows) -> until when
const noteUse = (name, claim = 0) => {
  const id = String(name).split('.')[0];
  lately.set(id, Date.now());
  if (claim) claimed.set(id, Date.now() + claim);
};
// For emptying: something was stored under its name, or asked whether it is here, a moment ago (an import in another
// window), or it was added again in the last day (perhaps in a form that is still open).
const CLAIM_REST = 10 * 60 * 1000;
const claimedNow = (x) => [x.id, ...x.files.filter((f) => f.startsWith('photos/')).map((f) => f.slice(7).split('.')[0])].some((id) => Date.now() < (claimed.get(id) || 0));
const UNUSED_REST = TEST_HOOKS && process.env.ALLMYLIFE_TEST_UNUSED_REST ? Number(process.env.ALLMYLIFE_TEST_UNUSED_REST) : 24 * 3600 * 1000;
async function tidyPhotos() {
  const out = { unused: [], bytes: 0, groups: [] };
  let names = [];
  try {
    names = await fsp.readdir(PHOTO_DIR);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err; // (no photos folder yet)
  }
  const groups = new Map(); // id -> { id, files: ['photos/…' | 'pv/…'], sizes, at, … }
  const add = (id, file, st, row = null) => {
    if (!groups.has(id)) groups.set(id, { id, files: [], sizes: [], at: 0, bytes: null, mtime: null, print: null });
    const g = groups.get(id);
    if (row) Object.assign(g, { kind: row.kind, bytes: row.bytes, mtime: row.mtime, print: row.print, at: Math.max(g.at, Date.parse(row.added) || 0) });
    g.files.push(file);
    g.sizes.push(st.size);
    g.at = Math.max(g.at, st.birthtimeMs || 0, st.ctimeMs || 0); // when it came here, whatever date it carries
  };
  // Many at a time: one by one, 20,000 files take about half a second on Windows.
  const media = names.filter((n) => PHOTO_NAME.test(n) || VIDEO_NAME.test(n)).sort();
  for (let i = 0; i < media.length; i += 64) {
    const part = media.slice(i, i + 64);
    const sts = await Promise.all(part.map((n) => fsp.lstat(path.join(PHOTO_DIR, n)).catch(() => null)));
    // A picture and its thumbnail, or a video and its still, share the part before the first dot.
    for (const [k, n] of part.entries()) if (sts[k] && sts[k].isFile()) add(n.split('.')[0], `photos/${n}`, sts[k]);
  }
  if (library.on) {
    const look = await library.call('unusedLook', { stems: [...groups.keys()] });
    for (const id of look.held) groups.delete(id);
    const pv = look.rows.some((r) => r.files.some((f) => f.startsWith('pv/'))) ? await imports.folder(true) : null;
    for (const r of look.rows) {
      if (!r.files[0].startsWith('pv/')) {
        // In photos/: found by its name already. An Undo step may name it by its item's id only.
        for (const f of r.files) {
          const g = f.startsWith('photos/') && groups.get(f.slice(7).split('.')[0]);
          if (g && g.id !== r.id) (g.also = g.also || []).push(r.id);
        }
        continue;
      }
      if (pv.state !== 'ok' || groups.has(r.id)) continue;
      const first = within(pv.dir, r.files[0].slice(3)) && (await there(within(pv.dir, r.files[0].slice(3))));
      if (!first || !first.isFile()) continue;
      for (const f of r.files) {
        const st = await there(placeOf(pv, f) || pv.dir);
        if (st && st.isFile()) add(r.id, f, st, r);
      }
    }
    if (groups.size && look.copies.includes('*')) throw new Error('a daily copy of the library can’t be read');
    const inCopies = new Set(look.copies);
    for (const g of [...groups.values()]) if (g.files.some((f) => inCopies.has(f.toLowerCase()))) groups.delete(g.id);
  }
  const drop = async (file, mayBeMissing) => {
    if (!groups.size) return;
    // By the part before the first dot: a memory names a picture by that alone, an old one by its file.
    // (keptPhotos lists every file of the library, the ones of an item that is absent too: with the library asked above, it says nothing more.)
    const words = [...groups.values()].flatMap((g) => [g.id, ...(g.also || [])]);
    const r = await check({ kind: 'has', is: file === HISTORY_FILE || HISTORY_COPY.test(file) ? 'history' : 'timeline', file, ...(library.on ? { ownWords: words } : { words }) });
    if (r.missing && mayBeMissing) return;
    if (!r.ok) throw new Error(`${path.basename(file)} can't be read`);
    const found = new Set(r.found);
    for (const g of [...groups.values()]) if ([g.id, ...(g.also || [])].some((w) => found.has(w))) groups.delete(g.id);
  };
  await drop(DATA_FILE, false);
  await drop(HISTORY_FILE, true);
  let copies = [];
  try {
    copies = (await fsp.readdir(BACKUP_DIR)).filter((n) => /\.json$/i.test(n));
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  // One at a time: 30 daily copies of a large timeline can be a few hundred MB together.
  for (const n of copies) await drop(path.join(BACKUP_DIR, n), false);
  for (const g of groups.values()) {
    g.recent = Date.now() - Math.max(g.at, lately.get(g.id) || 0) < UNUSED_REST;
    for (const [i, f] of g.files.entries()) {
      out.unused.push({ name: f.replace(/^(photos|pv)\//, ''), size: g.sizes[i], ...(g.recent ? { recent: true } : {}) });
      out.bytes += g.sizes[i];
    }
    out.groups.push(g);
  }
  return out;
}

// Check library's look at the folders (Personal Media Library): { files: { 'photos/<name>': size }, unused, unusedBytes }.
// The page compares it with the library it holds. unused is null when that couldn't be worked out.
// away: the Photos and Videos folder can't be reached (its drive isn't connected), so its files weren't looked at.
// [what a file's path starts with, the folder it means]; of AllMyLife's own folder in Photos and Videos only the small pictures.
const libraryFolders = (pv) => [['photos', PHOTO_DIR], ...(pv.state === 'ok' ? [['pv', pv.dir]] : [])];
const ownInPv = (prefix, rel) => prefix === 'pv' && rel.startsWith(`${PV_HOME}/`) && !`${rel}/`.startsWith(`${PV_HOME}/thumbs/`);
async function checkLibrary() {
  const files = {};
  const pv = await imports.folder(true);
  const away = pv.state === 'gone';
  for (const [prefix, root] of libraryFolders(pv)) {
    const dirs = [''];
    while (dirs.length) {
      const at = dirs.pop();
      let list;
      try {
        list = await fsp.readdir(path.join(root, at), { withFileTypes: true });
      } catch (err) {
        if (err.code === 'ENOENT') continue; // no folder: none of its files are there
        throw err;
      }
      const names = [];
      for (const d of list) {
        const rel = at ? `${at}/${d.name}` : d.name;
        if (ownInPv(prefix, rel)) continue;
        if (d.isDirectory()) dirs.push(rel);
        else if (d.isFile()) names.push(rel);
      }
      for (let i = 0; i < names.length; i += 64) {
        await Promise.all(names.slice(i, i + 64).map(async (n) => {
          try {
            files[`${prefix}/${n}`] = (await fsp.stat(path.join(root, n))).size;
          } catch (err) {
            if (err.code !== 'ENOENT') files[`${prefix}/${n}`] = -1; // there, but it can't be looked at
          }
        }));
      }
    }
  }
  try {
    const t = await tidyPhotos();
    return { files, away, unused: t.unused, unusedBytes: t.bytes, canDelete: library.on };
  } catch {
    return { files, away, unused: null, unusedBytes: 0 };
  }
}

/*
 * Emptying Recently deleted (docs/plans/photo-library-foundations.md, F): a picture's files are removed
 * only when no other item, no memory, no Undo step and no daily copy (of the timeline or the library)
 * names it, checked in the save queue. The files are first set aside (setAside), so a stop or a locked file
 * anywhere on the way puts them back, and only go once the library has marked the pictures gone. A file in Photos and Videos goes
 * only while that folder is there, and never through a link or a junction (it would be an original). Only ever
 * started by the person (Personal Media Library, Recently deleted). A memory of the timeline itself may still list
 * the item by its id (hidden while it is deleted, so Restore puts it back): only a file's name there keeps
 * it, such as a person's profile picture. The same goes for a daily copy made on a later day than the
 * deletion: every new copy lists the deleted picture too, so only the copies from before (about a month of
 * them) can keep it. Returns { removed: [ids], kept: [{ id, why, kind }] }, kind: 'used' (Undo or a copy names it),
 * 'shared' (a picture that stays uses its file), 'away' (Photos and Videos can't be reached) or 'file' (its file can't go: locked, changed, a link).
 */
// Where a picture's files wait while it is being emptied: on the drive they are on, under short names.
const setAside = (pv, id, i, f) => (f.startsWith('pv/') ? path.join(pv.dir, PV_HOME, 'emptying', `${id}-${i}`) : path.join(DATA_DIR, 'emptying', `${id}-${i}`));
const placeOf = (pv, f) => (f.startsWith('pv/') ? within(pv.dir, f.slice(3)) : path.join(DATA_DIR, f));
const onPv = (x) => x.files.some((f) => f.startsWith('pv/'));
const there = (file) => fsp.lstat(file).catch((err) => (err.code === 'ENOENT' ? null : Promise.reject(err)));
// Sets a file aside. One that isn't there is fine; one that is there and can't be moved, or a place that is taken, is not.
async function moveAside(from, to) {
  if (await there(to)) throw new Error('an earlier copy of it is still set aside');
  try {
    await fsp.rename(from, to);
  } catch (err) {
    if (err.code !== 'ENOENT' || (await there(from))) throw err;
  }
}
async function sameBytes(a, b) {
  const [x, y] = [await there(a), await there(b)];
  if (!x || !y || !x.isFile() || !y.isFile() || x.size !== y.size) return false;
  const print = async (file) => {
    const h = crypto.createHash('sha256');
    for await (const c of fs.createReadStream(file)) h.update(c);
    return h.digest('hex');
  };
  return (await print(a)) === (await print(b));
}
// Puts back what was set aside for a picture that stays. A name taken meanwhile is left alone. True when nothing is left aside.
async function putBack(pv, x) {
  let whole = true;
  for (const [i, f] of x.files.entries()) {
    try {
      const aside = setAside(pv, x.id, i, f);
      if (!(await there(aside))) continue;
      const now = await there(placeOf(pv, f));
      // (A name in photos/ is one picture's alone: stored again meanwhile, the one aside is a second copy.)
      if (now && f.startsWith('photos/') && (await sameBytes(aside, placeOf(pv, f)))) await fsp.rm(aside);
      else if (now) whole = false;
      else await fsp.rename(aside, placeOf(pv, f));
    } catch {
      whole = false;
    }
  }
  return whole;
}
async function purge(pv, x) {
  try {
    for (const [i, f] of x.files.entries()) await fsp.rm(setAside(pv, x.id, i, f), { force: true });
    return true;
  } catch {
    return false; // another time (settleEmptying)
  }
}
// What a stop in the middle of emptying left (in the save queue): files set aside go back, or go for good when
// their picture is marked gone. One on a drive that isn't there waits for it. Returns the ids still waiting.
async function settleEmptying(pv) {
  if (!library.on) return new Set();
  const left = await library.call('emptyLeft');
  const ids = [];
  for (const x of left) if ((!onPv(x) || (pv.state === 'ok' && x.folder === pv.id)) && (await (x.gone ? purge : putBack)(pv, x))) ids.push(x);
  const done = await sure(pv, ids);
  if (done.length) await library.call('emptyDone', { ids: done });
  return new Set(left.map((x) => x.id).filter((id) => !done.includes(id)));
}
// The ids of those whose folder is still the same one: with the drive gone, "it isn't there" proves nothing.
async function sure(pv, list) {
  const now = list.some(onPv) ? await imports.folder(true) : pv;
  return list.filter((x) => !onPv(x) || (now.state === 'ok' && now.dir === pv.dir && now.id === pv.id)).map((x) => x.id);
}
const settleSoon = () => {
  queue = queue.then(async () => settleEmptying(await imports.folder(true))).catch((err) => console.error(`  Emptying: ${err.message}`));
};
// A backup is being put back: its photos are looked for in photos/ before its library is there to name them.
let restoring = 0; // until when
let putting = 0; // photos or a library being copied out of a backup right now, however long that takes
const RESTORE_REST = 15 * 60 * 1000; // from the last thing it did; the save that brings the backup ends it
let begun = 0; // how many pages said they are putting one back (/restoring), and aren't done
const quiet = new Set(); // the marks of restores no page said so for (a daily copy)
const restBegins = () => {
  if (!putting && Date.now() >= restoring) begun = 0;
  restoring = Math.max(restoring, Date.now() + RESTORE_REST);
};
async function whilePutting(fn) {
  const its = turn;
  putting++;
  restBegins();
  try {
    return await fn();
  } finally {
    if (its === turn) restBegins(); // what comes next has as long again (nothing does when its window has gone)
    putting--;
    if (!begun && its !== turn) restoring = 0;
  }
}
const isRestoring = () => putting > 0 || !!turn || Date.now() < restoring;
// The backup with this mark ('': one without a library) is in, or was given up. (Another window's may still be on its
// way, its photos first.) Each mark once: its save can be answered twice, or its library go in by itself (settle).
const ended = new Set();
function landed(mark) {
  if (mark) {
    if (ended.has(mark)) return;
    ended.add(mark);
  }
  if (quiet.delete(mark)) return void (begun || (restoring = 0));
  if (turn) turn.over = true;
  oneLess();
}
function oneLess() {
  begun = Math.max(0, begun - 1);
  if (!begun) restoring = 0;
}
/*
 * One restore at a time in this folder: from Replace until its backup is in or given up, a window has the turn, and no
 * other window can put anything of a backup back (nor Undo a restore). The turn is the answer to POST /api/library/restoring?turn:
 * it stays open, so it ends with its window however that one goes. For another AllMyLife with this folder open there is a
 * pipe of the folder's name, as for saving (toItself), which Windows takes away with this one.
 */
let turn = null; // { id, over: its backup is in, or was given up }
const OTHER_RESTORE = 'Another AllMyLife window is restoring a backup. Wait until it is done, or close that window. Then try again.';
// May this request do a step of a restore? The window with the turn, and nobody else; and while nobody has it here, another
// AllMyLife can.
const hasTurn = async (req) => {
  const its = req.headers['x-allmylife-turn'];
  if (turn || its) return !!turn && its === turn.id;
  return folderToItself().then((p) => (p ? new Promise((r) => p.close(() => r(true))) : true), () => false);
};
async function takeTurn(res) {
  for (let i = 0; turn && i < 10; i++) await new Promise((r) => setTimeout(r, 50)); // (the last one's end can be on its way)
  if (turn) return send(res, 423, OTHER_RESTORE);
  const mine = (turn = { id: crypto.randomBytes(12).toString('hex') });
  let held = null; // the pipe
  const end = () => {
    if (turn === mine) turn = null;
    if (mine.over === false) oneLess(); // its window has gone: nothing more comes of it
    mine.over = true;
    if (held) held.close();
    held = null;
  };
  res.on('close', end);
  // (A window that went away can still be at its last file.)
  for (let i = 0; putting && i < 100 && !res.destroyed; i++) await new Promise((r) => setTimeout(r, 100));
  const free = !putting && (await folderToItself().then((p) => ((held = p), true), () => false));
  if (!free || res.destroyed) {
    end();
    return res.destroyed ? undefined : send(res, 423, OTHER_RESTORE);
  }
  restBegins();
  begun++;
  mine.over = false;
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-AllMyLife-Turn': mine.id });
  res.flushHeaders();
}
// → the pipe, or null when none can be made here (it goes on without: the turn holds for this AllMyLife's own windows).
// Throws when another AllMyLife has it.
async function folderToItself() {
  if (process.platform !== 'win32') return null;
  const dir = await fsp.realpath(DATA_DIR).catch(() => DATA_DIR);
  const p = net.createServer((s) => s.destroy());
  p.unref();
  return new Promise((done, no) => {
    p.on('error', (err) => (err.code === 'EADDRINUSE' ? no(err) : done(null)));
    p.listen(`\\\\.\\pipe\\allmylife-restore-${crypto.createHash('sha256').update(dir.toLowerCase()).digest('hex').slice(0, 32)}`, () => done(p));
  });
}

const stillRestoring = () => void (isRestoring() && restBegins()); // (the browser version sends its photos one by one)

// (A document edited since it was stored is still the one to delete: noticed first.)
const emptyDeleted = (ids) => imports.alone(async () => {
  await imports.notice();
  // (Which will go is found out twice: here, holding up no save, for what to read; and in the queue, where it counts.)
  const pv = library.on ? await imports.folder(true) : null;
  return emptyNow(ids, await readBefore(pv ? (await emptyPlan(ids, pv).catch(() => ({ remove: [] }))).remove : []));
});
// Photos and videos are read whole before the save queue is taken (a long video holds up no save): file → { is, print }.
// While `is` (its number, size and times) stays the same, it is the file that was read (changed).
const fileFacts = (st) => [st.ino, st.size, st.mtimeNs, st.ctimeNs].join();
const factsOf = (file) => fsp.lstat(file, { bigint: true }).then((st) => (st.isFile() ? st : null), () => null);
const printFile = async (file) => {
  const h = crypto.createHash('sha256');
  for await (const c of fs.createReadStream(file, { highWaterMark: 1024 * 1024 })) h.update(c);
  return h.digest('hex');
};
async function readBefore(list) {
  const read = new Map();
  const pv = list.some(onPv) ? await imports.folder(true) : null;
  if (!pv || pv.state !== 'ok') return read;
  for (const x of list) {
    const f = x.files[0];
    if (x.kind === 'document' || !f || !f.startsWith('pv/') || read.has(f) || (await stuck(pv, x))) continue;
    const file = placeOf(pv, f);
    try {
      const st = await factsOf(file);
      if (!st || (x.bytes !== null && Number(st.size) !== x.bytes)) continue; // (not the one stored: changed says so)
      const print = await printFile(file);
      const now = await factsOf(file);
      if (now && fileFacts(now) === fileFacts(st)) read.set(f, { is: fileFacts(st), print });
    } catch {} // (read again when its turn comes, and it says why it can't be)
  }
  return read;
}
// In the save queue, and only while nothing is being moved or put back: fn(pv, waiting), waiting = the ids an earlier
// emptying isn't finished with.
function deleting(fn) {
  if (!library.on) throw Object.assign(new Error('the library is off'), { status: 503 });
  return inTurn(async () => {
    if (frozen) throw Object.assign(new Error('AllMyLife is moving your memories to another folder'), { status: 503 });
    if (isRestoring()) throw Object.assign(new Error('a backup is being put back. Try again in a few minutes'), { status: 409 });
    if (!library.on) throw Object.assign(new Error('the library is off'), { status: 503 });
    const pv = await imports.folder(true);
    return fn(pv, await settleEmptying(pv)); // (never planned again before they are settled)
  });
}
// Why a picture's files can't be removed now, and what kind of reason, or null. Through a link or a junction it would be
// somebody's original. known: folders looked at already.
async function stuck(pv, x, known = new Set()) {
  for (const f of x.files) {
    if (f.startsWith('photos/')) {
      if (!inside(path.resolve(DATA_DIR, f), PHOTO_DIR) || (await linkOnTheWay(DATA_DIR, f, known))) return ['its file isn’t really in the photos folder', 'file'];
    } else if (!f.startsWith('pv/')) return ['its file isn’t in a folder of AllMyLife', 'file'];
    else if (pv.state !== 'ok') return ['the Photos and Videos folder can’t be reached', 'away'];
    else if (!within(pv.dir, f.slice(3)) || (await linkOnTheWay(pv.dir, f.slice(3), known))) return ['its file isn’t really in the Photos and Videos folder', 'file'];
  }
  return null;
}
// What can go of these, and what stays and why. → { remove, keep }
async function emptyPlan(ids, pv) {
  const known = new Set();
  // The words that still name an item: its id and its files' names, in the timeline, the history and every daily copy.
  const rows = (await library.call('emptyPlan', { ids, named: [] })).remove;
  // (A file in Photos and Videos is only ever named by its item's id: its own name can be any word.)
  const filesOf = (list) => [...new Set(list.flatMap((x) => x.files.filter((f) => f.startsWith('photos/')).map((f) => path.basename(f))))];
  const wordsOf = (list) => [...new Set([...list.map((x) => x.id), ...filesOf(list)])];
  const deleted = new Map(rows.map((x) => [x.id, localDay(new Date(x.deletedAt))]));
  const found = new Set();
  let copies = [];
  try {
    copies = (await fsp.readdir(BACKUP_DIR)).filter((n) => /^allmylife-.*\.json$/i.test(n)).map((n) => path.join(BACKUP_DIR, n));
  } catch (err) {
    if (err.code !== 'ENOENT') throw new Error('the daily copies can’t be read');
  }
  for (const file of [DATA_FILE, HISTORY_FILE, ...copies]) {
    const day = (/allmylife-(\d{4}-\d\d-\d\d)\.json$/i.exec(file) || [])[1] || '';
    const before = (x) => file !== DATA_FILE && !(day > deleted.get(x.id)); // written before it was deleted (or that day)
    const words = wordsOf(rows.filter(before));
    const r = await check({ kind: 'has', is: file === HISTORY_FILE ? 'history' : 'timeline', file, words, ownWords: filesOf(rows.filter((x) => !before(x))) });
    if (r.missing && file === HISTORY_FILE) continue;
    if (!r.ok) throw new Error(`${path.basename(file)} can’t be read`);
    for (const w of r.found) found.add(w);
  }
  // Asked again without the ones that can't go, until nothing changes: a file two deleted pictures share
  // stays when one of them does.
  const keep = [];
  for (let ask = ids; ; ) {
    const p = await library.call('emptyPlan', { ids: ask, named: [...found] });
    keep.push(...p.keep.map((k) => ({ ...k, kind: /^another item/.test(k.why) ? 'shared' : 'used' })));
    const remove = [];
    for (const x of p.remove) {
      const no = (await stuck(pv, x, known)) || (claimedNow(x) ? ['it is used again', 'used'] : null);
      x.still = () => !claimedNow(x);
      if (no) keep.push({ id: x.id, why: no[0], kind: no[1] });
      else remove.push(x);
    }
    if (remove.length === p.remove.length || !remove.length) return { remove, keep };
    ask = remove.map((x) => x.id);
  }
}
async function emptyNow(asked, read) {
  return deleting(async (pv, waiting) => {
    const p = await emptyPlan(asked.filter((id) => !waiting.has(id)), pv);
    const kept = [...p.keep, ...asked.filter((id) => waiting.has(id)).map((id) => ({ id, why: 'an earlier emptying isn’t finished', kind: 'file' }))];
    if (!p.remove.length) return { removed: [], kept };
    // Pictures that share a file go together or not at all.
    const groups = [];
    const byFile = new Map();
    for (const x of p.remove) {
      const mine = new Set(x.files.map((f) => byFile.get(f.toLowerCase())).filter(Boolean));
      const g = { all: [x] };
      for (const o of mine) {
        g.all.push(...o.all);
        groups.splice(groups.indexOf(o), 1);
      }
      groups.push(g);
      for (const y of g.all) for (const f of y.files) byFile.set(f.toLowerCase(), g);
    }
    const removed = await takeAway(pv, groups.map((g) => g.all), kept, 'emptied', read);
    return { removed: removed.map((x) => x.id), kept };
  });
}
/*
 * Removes the files of `groups` (lists of { id, files, … }; one's go together or not at all) for good, in the save
 * queue: written in the journal, set aside, then `gone` (the library's op) marks them, and only then they go. A stop
 * anywhere is settled at the next start or the next time (settleEmptying). What stays is added to `kept` with
 * why. read: what readBefore read of them. → those removed.
 */
async function takeAway(pv, groups, kept, gone, read) {
  await library.call('emptyBegin', { remove: groups.flat().map(({ id, files }) => ({ id, files })), folder: pv.id });
  await fsp.mkdir(path.join(DATA_DIR, 'emptying'), { recursive: true });
  let aside = []; // groups
  const settled = []; // nothing of theirs is aside any more
  for (const all of groups) {
    const known = new Map(); // x → the file that was looked at whole: its number, size and time (a move changes only the time it was changed)
    try {
      for (const x of all) {
        const by = printOf(x, all);
        const no = (await stuck(pv, x)) || (await changed(pv, { files: x.files, kind: x.kind, print: by.print, bytes: by.bytes }, { read, known, x })) || (x.still && !x.still() ? ['it is used again', 'used'] : null);
        if (no) throw Object.assign(new Error(no[0]), { kind: no[1] });
      }
      for (const x of all) {
        // (Not made with the folders above it: with the drive gone, that would begin an empty folder.)
        if (onPv(x)) await fsp.mkdir(path.join(pv.dir, PV_HOME, 'emptying')).catch((err) => (err.code === 'EEXIST' ? null : Promise.reject(err)));
        await waitAt('aside');
        for (const [i, f] of x.files.entries()) await moveAside(placeOf(pv, f), setAside(pv, x.id, i, f));
      }
      // Looked at once more where nobody else writes: another program can have saved it between the look above and its move.
      for (const x of all) {
        const by = printOf(x, all);
        const no = await changed(pv, { files: x.files, kind: x.kind, print: by.print, bytes: by.bytes }, { at: setAside(pv, x.id, 0, x.files[0] || ''), known, x });
        if (no) throw Object.assign(new Error(no[0]), { kind: no[1] });
      }
      aside.push(all);
    } catch (err) {
      for (const x of all) if (await putBack(pv, x)) settled.push(x);
      for (const x of all) kept.push({ id: x.id, why: err.code ? `its file can’t be removed (${err.code})` : err.message, kind: err.kind || 'file' });
    }
    crashAt('empty-aside');
  }
  // The drive went away, or came back as another one: what is aside there waits for settleEmptying.
  const now = aside.some((g) => g.some(onPv)) ? await imports.folder(true) : pv;
  if (now.state !== pv.state || now.dir !== pv.dir || now.id !== pv.id) {
    for (const x of aside.filter((g) => g.some(onPv)).flat()) kept.push({ id: x.id, why: 'the Photos and Videos folder can’t be reached', kind: 'away' });
    aside = aside.filter((g) => !g.some(onPv));
  }
  // Asked for between the look above and its move: whoever was told "it is here" gets it back. (From here on the answer is no.)
  for (const g of aside.filter((l) => l.some((x) => x.still && !x.still()))) {
    for (const x of g) {
      if (await putBack(pv, x)) settled.push(x);
      kept.push({ id: x.id, why: 'it is used again', kind: 'used' });
    }
    aside.splice(aside.indexOf(g), 1);
  }
  aside = aside.flat();
  try {
    if (aside.length) await library.call(gone, { ids: aside.flatMap((x) => [x.id, ...(x.also || [])]) }); // (also: absent items its files belong to)
  } catch (err) {
    // It may have been written all the same: the journal says which, now or at the next start.
    await settleEmptying(pv).catch(() => {});
    throw err;
  }
  crashAt('empty-gone');
  for (const x of aside) if (await purge(pv, x)) settled.push(x);
  // (What can't be settled now stays in the journal, for the next start or the next time.)
  const done = await sure(pv, settled);
  if (done.length) await library.call('emptyDone', { ids: done }).catch((err) => console.error(`  Emptying: ${err.message}`));
  return aside;
}

/*
 * Check library's "Delete them": the files it listed (names) that are still used nowhere when they are looked at again, right
 * here in the save queue, where nothing can change in between. A picture goes with its small one or not at
 * all; one stored in the last day stays (it may be on its way into a memory). Only ever started by the person.
 */
const deleteUnused = (names) => imports.alone(async () => {
  const began = Date.now();
  const asked = new Set(names);
  const read = await readBefore((await tidyPhotos()).groups.filter((g) => g.files.every((f) => asked.has(bareName(f)))));
  return deleting((pv, waiting) => unusedNow(pv, waiting, asked, began, read));
});
const bareName = (f) => f.replace(/^(photos|pv)\//, '');
async function unusedNow(pv, waiting, asked, began, read) {
  const name = bareName;
  const now = (await tidyPhotos()).groups;
  const go = now.filter((g) => !g.recent && !waiting.has(g.id) && g.files.every((f) => asked.has(name(f))));
  for (const g of go) g.still = () => !((lately.get(g.id) || 0) >= began);
  const kept = [];
  const stay = [];
  const removed = go.length ? await takeAway(pv, go.map((g) => [g]), stay, 'unusedGone', read) : [];
  const by = new Map(now.map((g) => [g.id, g]));
  for (const k of stay) for (const f of by.get(k.id).files) kept.push({ name: name(f), why: k.why, kind: k.kind });
  const seen = new Set([...removed.flatMap((g) => g.files.map(name)), ...kept.map((k) => k.name)]);
  const left = new Map(now.flatMap((g) => g.files.map((f) => [name(f), g])));
  for (const n of asked) {
    if (seen.has(n)) continue;
    const g = left.get(n);
    if (g) kept.push({ name: n, ...(g.recent ? { why: 'it was stored in the last day', kind: 'recent' } : { why: 'it isn’t settled yet', kind: 'file' }) });
    else kept.push({ name: n, why: 'it is used now, or it is gone already', kind: 'used' });
  }
  return { removed: removed.flatMap((g) => g.files.map(name)), bytes: removed.reduce((n, g) => n + g.sizes.reduce((a, b) => a + b, 0), 0), kept };
}

// (One without a fingerprint goes by that of another here with the same file.)
const printOf = (x, all) => (x.print ? x : all.find((y) => y.print && y.files[0].toLowerCase() === x.files[0].toLowerCase()) || x);
// An imported picture's file that isn't the one AllMyLife stored: edited since, or another file under its name.
// Its size says so, or its fingerprint: size and time can both stay the same. Read whole beforehand (readBefore) it isn't
// read again while it is that very file. at: where it is now, set aside, the last look before it goes for good (a document is read then).
async function changed(pv, x, { at = null, read = new Map(), known = new Map(), x: of = x } = {}) {
  // Of Photos and Videos only its own file, and small pictures AllMyLife made; every file stored there has a fingerprint.
  if (x.files.slice(1).some((n) => n.startsWith('pv/') && !n.startsWith(`pv/${PV_HOME}/thumbs/`))) return ['one of its files isn’t AllMyLife’s own', 'file'];
  const f = x.files[0];
  if (!f || !f.startsWith('pv/')) return null;
  if (!x.print) return ['its file can’t be told from another one', 'file'];
  const file = at || placeOf(pv, f);
  const st = await fsp.lstat(file, { bigint: true }).catch((err) => (err.code === 'ENOENT' ? null : Promise.reject(err)));
  if (!st) return null;
  const no = ['its file was changed since AllMyLife stored it', 'file'];
  if (!st.isFile() || (x.bytes !== null && Number(st.size) !== x.bytes)) return no;
  const same = [st.ino, st.size, st.mtimeNs].join();
  if (at && x.kind !== 'document' && known.get(of) === same) return null;
  if (!at && x.kind === 'document') return null; // (read where nobody else writes, a moment later)
  const was = !at && read.get(f);
  if ((was && was.is === fileFacts(st) ? was.print : await printFile(file)) !== x.print) return no;
  known.set(of, same);
  return null;
}

// The timeline and a snapshot of the library's committed state, taken together in the save queue, so a
// backup's library always matches its timeline. The snapshot is a file (removed after the backup).
async function backupContents() {
  const { json, media, libFile, kept, live, noLibrary, noTimeline, life, memories } = await inTurn(async () => {
    // Everything below goes by these very bytes, whatever is saved over them meanwhile.
    const { buf: json, ...its } = await check({ kind: 'timeline', media: true, buf: await fsp.readFile(DATA_FILE).catch(async (err) => {
      if (err.code === 'ENOENT' && (await lostAs(await seenForSure()))) throw httpError(503, 'Your timeline file (allmylife.json) is missing, so there is no timeline to back up. Close AllMyLife and open it again to choose what to do.');
      throw err;
    }) });
    let libFile = null;
    let kept = [];
    let live = [];
    // Its library is gone, or is another one's: the backup is made all the same, and says that it isn't in there.
    let noLibrary = !library.readable && !!its.libraryId;
    if (library.readable) {
      libFile = path.join(DATA_DIR, `library.snapshot-${process.pid}-${++tmpSeq}.db`);
      try {
        await waitAt('copying');
        const disk = library.on && (await currentDisk().catch(() => null));
        // (A change that is saved, and couldn't be settled then. Still can't it be, the backup is made all the same.)
        if (disk) await library.call('prepare', { disk: disk.libCommits }).catch((err) => console.error(`  Library: ${err.message}`));
        await library.call('snapshot', { file: libFile });
        // What isn't settled in the copy all the same (this one only reads the library, say) is, by the timeline that goes with it:
        // once restored, nothing says any more which of its changes were saved.
        if (its.holds) {
          await library.call('settleCopy', { file: libFile, settled: its.libCommits }).catch((err) => {
            if (!library.newer) throw err;
            console.error(`  Library: ${err.message}`); // (a kind of change this version doesn't know)
          });
        }
        let libraryId;
        ({ all: kept, live, libraryId } = await library.call('photoNames', { file: libFile }));
        // Another AllMyLife that has this folder open, or a program that knows nothing of it, doesn't wait for this one: are the
        // two still of one moment?
        if (library.state === 'busy') await settle();
        if (!(await patient(() => sameDisk(its)))) throw Object.assign(new Error('Another program was saving your memories at that moment. Try again.'), { status: 503 });
        // Another timeline's library (a second AllMyLife takes the one that is there as it is): it doesn't go along.
        if (its.libraryId && its.libraryId !== libraryId) {
          await fsp.rm(libFile, { force: true }).catch(() => {});
          noLibrary = true;
          libFile = null;
          kept = [];
          live = [];
        }
      } catch (err) {
        await fsp.rm(libFile, { force: true }).catch(() => {});
        if (err.status === 503 || err.status === 507) throw err;
        throw Object.assign(new Error(`the library can’t be copied (${err.message})`), { code: 'ELIB' });
      }
    }
    // life: whose it is, for what an automatic backup may delete. (One that never took another's place has no id: Start over,
    // a restore and their Undo give one, newTimeline in app.js.)
    // (Cut short, null, {}: the photos are saved all the same, every one of them, and it is said that the timeline can't come back.)
    return { json, media: its.media, libFile, kept, live, noLibrary, noTimeline: !its.holds, life: its.timelineId || `first ${its.libraryId || ''}`, memories: its.memories || 0 };
  });
  try {
    const used = media ? new Set(media.used) : null;
    if (used) used.shown = new Set(media.shown);
    // What its own library names goes along, whatever the timeline's keptPhotos says (after a restore that was stopped it
    // can still be the old library's).
    if (used) for (const n of kept) used.add(n);
    let names = [];
    try {
      names = (await fsp.readdir(PHOTO_DIR))
        .filter((n) => (PHOTO_NAME.test(n) || VIDEO_NAME.test(n)) && (!used || used.has(n)))
        .sort();
    } catch (err) {
      // No photos folder: nothing was ever added. One that can't be read stops the backup, or it would miss them all.
      if (err.code !== 'ENOENT') throw Object.assign(new Error(`the photos folder can’t be read (${err.code})`), { code: err.code });
    }
    let bytes = json.length;
    const libSize = libFile ? (await fsp.stat(libFile)).size : 0;
    bytes += libSize;
    const sizes = new Map(); // writeZip streams the big ones with these sizes
    // …and packs these very files, and no other: what thisFile() goes by, as three numbers each in the order of names (as
    // texts, those of 70,000 files took 70 MB more for as long as the backup is made).
    const which = new BigUint64Array(names.length * 3);
    let kth = 0;
    for (const n of names) {
      const st = await fsp.stat(path.join(PHOTO_DIR, n), { bigint: true });
      const size = Number(st.size);
      if (!size) continue; // (nothing is left of it: missing, and nothing to restore)
      sizes.set(n, size);
      which.set([st.ino, st.mtimeNs, st.ctimeNs], 3 * kth++);
      bytes += size + 100;
    }
    names = names.filter((n) => sizes.has(n));
    const count = (list) => ({ photos: list.filter((n) => PHOTO_NAME.test(n) && !n.includes('.thumb.')).length, videos: list.filter((n) => VIDEO_NAME.test(n)).length });
    // What should be in it but isn't in the folder any more (thumbnails and stills aside): the page says so. What was
    // deleted isn't looked for, and what is in Photos and Videos has its own backup.
    const lost = [...new Set([...(used ? used.shown : []), ...live])].filter((n) => !sizes.has(n)).sort();
    const missing = count(lost);
    const lack = lost.length > 200 ? [`${lost.length} ${crypto.createHash('sha1').update(lost.join('\n')).digest('hex')}`] : lost; // which, to compare two backups by
    const counted = (i) => ({
      is: (st) => Number(st.size) === sizes.get(names[i]) && BigInt.asUintN(64, st.ino) === which[3 * i] && BigInt.asUintN(64, st.mtimeNs) === which[3 * i + 1],
      touched: which[3 * i + 2],
    });
    return { json, names, sizes, counted, bytes, ...count(names), missing, lack, libFile, libSize, noLibrary, noTimeline, life, memories };
  } catch (err) {
    if (libFile) await fsp.rm(libFile, { force: true }).catch(() => {}); // nobody else would
    throw err;
  }
}

// ?t= of a backup that was asked for -> what isn't in it ({ missing, noLibrary }), and, once it ended, whole: did all of it go out?
// If not: left, whoever asked went away (cancelled, or their drive is full), or why, in words for the page (when there are any).
const made = new Map();
async function handleBackup(req, res, query) {
  if (!fromThisMachine(req)) return send(res, 403, 'Forbidden');
  if (req.method !== 'GET') return send(res, 405, 'Method not allowed');
  if (query.has('made')) { // (it can still be on its way; &end: how it ended is waited for too)
    const its = () => made.get(query.get('made'));
    for (let i = 0; i < 100 && !(its() && (!query.has('end') || 'whole' in its())) && !res.destroyed; i++) await new Promise((r) => setTimeout(r, 100));
    return sendJson(res, 200, its() || null);
  }
  const tell = (x) => {
    const t = query.get('t');
    if (!t) return;
    made.set(t, { ...made.get(t), ...x });
    if (made.size > 20) made.delete(made.keys().next().value);
  };
  await queue.catch(() => {}); // let a save that's under way finish first
  let c;
  try {
    c = await backupContents();
  } catch (err) {
    tell({ whole: false, ...([503, 507].includes(err.status) ? { why: err.message } : {}) }); // (there is no such file)
    if (err.code === 'ENOENT') return send(res, 404, 'Nothing has been saved yet');
    if ([503, 507].includes(err.status)) return send(res, err.status, err.message);
    throw err;
  }
  if (query.has('check')) {
    if (c.libFile) await fsp.rm(c.libFile, { force: true }).catch(() => {});
    return send(res, 200, JSON.stringify({ ok: true, photos: c.photos, videos: c.videos, bytes: c.bytes, missing: c.missing, ...(c.noLibrary ? { noLibrary: true } : {}), ...(c.noTimeline ? { noTimeline: true } : {}) }), MIME['.json']);
  }
  await waitAt('zip');
  // ?lacks=2: the person agreed to a backup without 2 originals (Start over, which erases next). More have
  // gone since, or its library can't be opened any more: no backup, so nothing is erased.
  if (query.has('lacks') && (c.noTimeline || c.noLibrary || c.missing.photos + c.missing.videos > Number(query.get('lacks')))) {
    if (c.libFile) await fsp.rm(c.libFile, { force: true }).catch(() => {});
    tell({ whole: false });
    return send(res, 409, c.noTimeline ? 'The timeline can’t be read any more' : c.noLibrary ? 'The library can’t be opened any more' : 'More photos are missing than a moment ago');
  }
  // What this very file holds, for the page to say (?made=): something can have gone since its check.
  tell({ missing: c.missing, noLibrary: c.noLibrary, life: c.life, memories: c.memories, lack: c.lack, ...(c.noTimeline ? { noTimeline: true } : {}) });

  const day = localDay();
  const now = new Date();
  const time = `${String(now.getHours()).padStart(2, '0')}.${String(now.getMinutes()).padStart(2, '0')}`; // a dot: Windows file names can't hold a colon
  res.writeHead(200, {
    'Content-Type': 'application/zip',
    'Content-Disposition': `attachment; filename="${c.noTimeline ? 'AllMyLife photos only' : 'AllMyLife backup'} ${day} ${time}.zip"`, // with the time: a second backup that day gets its own name
    // ("photos only": the desktop app notes what is named "backup" as your last one)
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  const { socket } = res;
  let closed = res.destroyed; // (gone already, while it was got ready: nothing would say so any more)
  res.on('close', () => (closed = true));
  const write = (buf) =>
    new Promise((resolve, reject) => {
      if (closed) return reject(new Error('the download was cancelled'));
      if (res.write(buf)) return resolve();
      // A video goes out in many pieces, so each wait removes its own listeners again (no pile-up).
      const onDrain = () => (res.off('close', onClose), resolve());
      const onClose = () => (res.off('drain', onDrain), reject(new Error('the download was cancelled')));
      res.once('drain', onDrain);
      res.once('close', onClose);
    });
  try {
    await writeZip(c, day, write);
    // The last of it has to go out too.
    await new Promise((resolve, reject) => {
      const no = () => reject(new Error('the download was cancelled'));
      if (closed) return no();
      res.once('finish', () => (socket.destroyed ? no() : resolve()));
      res.once('close', no);
      res.end();
    });
    tell({ whole: true });
  } catch (err) {
    console.error(`  Backup stopped: ${err.message}`);
    tell({ whole: false, ...(closed ? { left: true } : err.changed ? { why: `the file ${err.message}` } : {}) });
    res.destroy();
  } finally {
    if (c.libFile) await fsp.rm(c.libFile, { force: true }).catch(() => {});
  }
}

// Writes a backup .zip of c (from backupContents) through write(buf), which returns a promise.
async function writeZip(c, day, rawWrite) {
  let offset = 0;
  const write = (buf) => {
    offset += buf.length;
    return rawWrite(buf);
  };
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const central = [];
  // One entry: its local header, then writeBody() writes its bytes.
  const addEntry = async (name, crc, csize, usize, method, writeBody) => {
    const nameBuf = Buffer.from(name, 'utf8');
    const entry = { nameBuf, crc, csize, usize, method, at: offset };
    // A file of 4 GB or more gives its sizes in a ZIP64 extra field (then both, in the local header).
    const big = usize >= ZIP32 || csize >= ZIP32;
    const h = Buffer.alloc(big ? 50 : 30);
    h.writeUInt32LE(0x04034b50, 0);
    h.writeUInt16LE(big ? 45 : 20, 4);
    h.writeUInt16LE(0x0800, 6); // names are UTF-8
    h.writeUInt16LE(entry.method, 8);
    h.writeUInt16LE(dosTime, 10);
    h.writeUInt16LE(dosDate, 12);
    h.writeUInt32LE(entry.crc, 14);
    h.writeUInt32LE(big ? ZIP32 : entry.csize, 18);
    h.writeUInt32LE(big ? ZIP32 : entry.usize, 22);
    h.writeUInt16LE(nameBuf.length, 26);
    if (big) {
      h.writeUInt16LE(20, 28);
      h.writeUInt16LE(1, 30);
      h.writeUInt16LE(16, 32);
      h.writeBigUInt64LE(BigInt(usize), 34);
      h.writeBigUInt64LE(BigInt(csize), 42);
    }
    await write(h.subarray(0, 30));
    await write(nameBuf);
    if (big) await write(h.subarray(30));
    await writeBody();
    central.push(entry);
  };
  const addFile = (name, data, deflate) => {
    const body = deflate ? zlib.deflateRawSync(data) : data;
    return addEntry(name, crc32(data), body.length, data.length, deflate ? 8 : 0, () => write(body));
  };
  const changed = (file) => Object.assign(new Error(`${path.basename(file)} changed while it was being backed up`), { changed: true });
  // Reads with one handle from first to last (a restore can put another file in its place meanwhile), and only the file that
  // was counted. (Not closed by a stream: one that is given up in the middle closes it too, and by then the number can be another file's.)
  // its (counted, in backupContents): null for the library's copy, which nobody else knows of. use(fh, same, steady): same() throws
  // when it isn't that file any more; steady(read) reads until nothing touched it from before the reading to its end. Something can
  // have written over it in place, with its size and its time: what goes in is never half the one and half the other. (Only
  // marked by another program, it is read once more, and that is all.)
  const withFile = async (file, its, use) => {
    const fh = await fsp.open(file, 'r');
    const same = async () => {
      const st = its && (await fh.stat({ bigint: true }));
      if (st && !its.is(st)) throw changed(file);
      return st ? BigInt.asUintN(64, st.ctimeNs) : null;
    };
    const steady = async (read) => {
      for (let i = 0, was = its && its.touched; i < 5; i++) {
        const got = await read();
        const now = await same();
        if (now === was) return got;
        was = now;
      }
      throw changed(file);
    };
    try {
      return await use(fh, same, steady);
    } finally {
      await fh.close().catch(() => {});
    }
  };
  // A big file (a video) goes in two passes so it is never whole in memory: first its checksum,
  // which the header needs before the bytes, then the header and the bytes. Stored, not compressed.
  const addBigFile = (name, file, size, its = null) => withFile(file, its, async (fh, same, steady) => {
    // use(piece) for each piece; → the checksum
    const pieces = async (use) => {
      let crc = 0;
      let buf = null;
      for (let at = 0; at < size; ) {
        if (!buf || use) buf = Buffer.allocUnsafe(Math.min(1024 * 1024, size - at)); // (one that was sent may still be on its way)
        const { bytesRead } = await fh.read(buf, 0, Math.min(buf.length, size - at), at);
        if (!bytesRead) throw changed(file);
        const piece = buf.subarray(0, bytesRead);
        crc = crc32(piece, crc);
        at += bytesRead;
        if (use) await use(piece);
      }
      return crc;
    };
    const crc = await steady(() => pieces(null));
    await waitAt(`zip-${path.basename(name)}`);
    await addEntry(name, crc, size, size, 0, async () => {
      if ((await pieces(write)) !== crc) throw changed(file);
      await same();
    });
  });
  {
    await addFile('allmylife.json', c.json, true);
    await addFile('README.txt', Buffer.from(README_TXT(day, c.noLibrary, c.missing, c.noTimeline), 'utf8'), true);
    // The library (2.14.0), as it was committed when the timeline above was read. Streamed, stored.
    if (c.libFile) await addBigFile('library.db', c.libFile, c.libSize);
    // Photos and videos are already compressed, so they are stored as they are.
    const ahead = new Map(); // name -> its bytes, being read
    let aheadBytes = 0;
    let next = 0;
    const readAhead = () => {
      while (next < c.names.length && (!ahead.size || (ahead.size < READ_AHEAD && aheadBytes < READ_AHEAD_BYTES))) {
        const its = c.counted(next);
        const n = c.names[next++];
        const size = c.sizes.get(n);
        if (size > STREAM_OVER) continue;
        const bytes = withFile(path.join(PHOTO_DIR, n), its, (fh, same, steady) => steady(async () => {
          const data = Buffer.allocUnsafe(size);
          let at = 0;
          for (let r; at < size && (r = await fh.read(data, at, size - at, at)).bytesRead; ) at += r.bytesRead;
          return data.subarray(0, at);
        }));
        bytes.catch(() => {}); // a failed read stops the backup at its turn, below
        ahead.set(n, bytes);
        aheadBytes += size;
      }
    };
    for (const [i, n] of c.names.entries()) {
      const size = c.sizes.get(n);
      if (size > STREAM_OVER) {
        await addBigFile(`photos/${n}`, path.join(PHOTO_DIR, n), size, c.counted(i));
        continue;
      }
      readAhead();
      const data = await ahead.get(n);
      ahead.delete(n);
      aheadBytes -= size;
      if (data.length !== size) throw changed(n);
      await addFile(`photos/${n}`, data, false);
    }
    // The table of contents, in pieces of about 1 MB (70,000 entries are a few MB).
    const cdStart = offset;
    let pending = [];
    let pendingLen = 0;
    for (const e of central) {
      // Sizes or a place past 4 GB go in a ZIP64 extra field, in this order, and read 0xffffffff here.
      const wide = [e.usize, e.csize, e.at].filter((v) => v >= ZIP32);
      const h = Buffer.alloc(46 + e.nameBuf.length + (wide.length ? 4 + wide.length * 8 : 0));
      h.writeUInt32LE(0x02014b50, 0);
      h.writeUInt16LE(wide.length ? 45 : 20, 4);
      h.writeUInt16LE(wide.length ? 45 : 20, 6);
      h.writeUInt16LE(0x0800, 8);
      h.writeUInt16LE(e.method, 10);
      h.writeUInt16LE(dosTime, 12);
      h.writeUInt16LE(dosDate, 14);
      h.writeUInt32LE(e.crc, 16);
      h.writeUInt32LE(Math.min(e.csize, ZIP32), 20);
      h.writeUInt32LE(Math.min(e.usize, ZIP32), 24);
      h.writeUInt16LE(e.nameBuf.length, 28);
      h.writeUInt16LE(wide.length ? 4 + wide.length * 8 : 0, 30);
      h.writeUInt32LE(Math.min(e.at, ZIP32), 42);
      e.nameBuf.copy(h, 46);
      if (wide.length) {
        let q = 46 + e.nameBuf.length;
        h.writeUInt16LE(1, q);
        h.writeUInt16LE(wide.length * 8, q + 2);
        for (const v of wide) h.writeBigUInt64LE(BigInt(v), (q += 8) - 4);
      }
      pending.push(h);
      pendingLen += h.length;
      if (pendingLen > 1024 * 1024) {
        await write(Buffer.concat(pending));
        pending = [];
        pendingLen = 0;
      }
    }
    if (pending.length) await write(Buffer.concat(pending));
    const cdSize = offset - cdStart;
    const wideEnd = central.length >= 0xffff || cdSize >= ZIP32 || cdStart >= ZIP32;
    if (wideEnd) {
      // ZIP64 end of central directory record, then its locator.
      const rec = Buffer.alloc(56 + 20);
      rec.writeUInt32LE(0x06064b50, 0);
      rec.writeBigUInt64LE(44n, 4);
      rec.writeUInt16LE(45, 12);
      rec.writeUInt16LE(45, 14);
      rec.writeBigUInt64LE(BigInt(central.length), 24);
      rec.writeBigUInt64LE(BigInt(central.length), 32);
      rec.writeBigUInt64LE(BigInt(cdSize), 40);
      rec.writeBigUInt64LE(BigInt(cdStart), 48);
      rec.writeUInt32LE(0x07064b50, 56);
      rec.writeBigUInt64LE(BigInt(offset), 64);
      rec.writeUInt32LE(1, 72);
      await write(rec);
    }
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(Math.min(central.length, 0xffff), 8);
    end.writeUInt16LE(Math.min(central.length, 0xffff), 10);
    end.writeUInt32LE(Math.min(cdSize, ZIP32), 12);
    end.writeUInt32LE(Math.min(cdStart, ZIP32), 16);
    await write(end);
  }
}

// Saves a backup .zip to a file: `AllMyLife.exe --backup-to <file>` (the uninstaller uses it).
// Fails with code 'ENOENT' when nothing has been saved yet. → what isn't in it: { missing: { photos, videos }, noLibrary,
// noTimeline } (noTimeline: the file holds the photos, and no timeline can be restored from it).
async function saveBackup(file) {
  await queue.catch(() => {});
  // `--backup-to` runs without start(): the library is opened just for this (read-only when the app owns it).
  const opened = library.state === 'closed';
  if (opened) await openLibrary({ sync: false });
  let c;
  try {
    c = await backupContents();
  } catch (err) {
    if (opened) await library.close();
    throw err;
  }
  try {
    await saveZipTo(file, c);
    return { missing: c.missing, noLibrary: c.noLibrary, noTimeline: c.noTimeline };
  } finally {
    if (c.libFile) await fsp.rm(c.libFile, { force: true }).catch(() => {});
    if (opened) await library.close();
  }
}
async function saveZipTo(file, c) {
  const part = `${file}.part`;
  const out = fs.createWriteStream(part, { highWaterMark: 1024 * 1024 });
  let failed = null;
  out.on('error', (err) => (failed = failed || err));
  // Waits only when 1 MB is queued: a wait for each small piece would queue behind the photos being read.
  const write = (buf) =>
    new Promise((resolve, reject) => {
      if (failed) return reject(failed);
      if (out.write(buf)) return resolve();
      const onDrain = () => (out.off('error', onError), resolve());
      const onError = (err) => (out.off('drain', onDrain), reject(err));
      out.once('drain', onDrain);
      out.once('error', onError);
    });
  try {
    await writeZip(c, localDay(), write);
    // Saved only once the file is closed without an error: a drive can still refuse the last of it then.
    if (failed) throw failed;
    const closed = new Promise((resolve) => out.once('close', resolve));
    out.end();
    await closed;
    if (failed) throw failed;
    await fsp.rename(part, file);
  } catch (err) {
    out.destroy();
    if (!out.closed) await new Promise((r) => out.once('close', r)); // Windows can't delete an open file
    await fsp.rm(part, { force: true }).catch(() => {}); // the reason it failed matters more
    throw err;
  }
}

// What changed after version `since`, up to and including `upTo`, newest first: [{ version, items }],
// from the text of CHANGELOG.md ("## 1.2.0 (date)" headings, "- Name: what it does" lines). Without a
// `since`, only upTo's own section. The desktop app reads a newer version's CHANGELOG.md with it too.
const VERSION_OK = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
function changesSince(text, since, upTo) {
  const num = (v) => v.split('.').reduce((n, x) => n * 10000 + Number(x), 0);
  if (!VERSION_OK.test(upTo)) return [];
  const from = VERSION_OK.test(since || '') ? num(since) : null;
  const all = [];
  for (const l of String(text).split(/\r?\n/)) {
    const h = l.match(/^## (\d{1,4}\.\d{1,4}\.\d{1,4})(?:\s|$)/);
    if (h) all.push({ version: h[1], items: [] });
    else if (l.startsWith('## ')) all.push({ version: '', items: [] });
    else if (l.startsWith('- ') && all.length) all[all.length - 1].items.push(l.slice(2).trim());
  }
  return all
    .filter((c) => c.version && c.items.length && (from === null ? c.version === upTo : num(c.version) > from && num(c.version) <= num(upTo)))
    .sort((a, b) => num(b.version) - num(a.version));
}
// GET /api/whats-new?since=1.2.0 -> { version, changes }: every version after 1.2.0 up to this one;
// only this version's without since.
async function handleWhatsNew(req, res, query) {
  if (!fromThisMachine(req)) return send(res, 403, 'Forbidden');
  let changes = [];
  try {
    changes = changesSince(await fsp.readFile(path.join(__dirname, 'CHANGELOG.md'), 'utf8'), query.get('since'), VERSION);
  } catch {}
  send(res, 200, JSON.stringify({ version: VERSION, changes }), MIME['.json']);
}

// Opens a regular file for reading: { fh, size, tag (another one once the file was written again) }, or null when it is missing or not a file.
async function openFile(file) {
  let fh;
  try {
    fh = await fsp.open(file, 'r');
    const st = await fh.stat({ bigint: true });
    if (st.isFile()) return { fh, size: Number(st.size), tag: unchanged(st).replace(/ /g, '-') };
  } catch {}
  if (fh) await fh.close().catch(() => {});
  return null;
}

// Answers with bytes start..end of a file from openFile (only the headers for HEAD), a piece at a
// time, and closes the file in every case. A closed connection stops the reading.
async function sendFile(req, res, f, status, headers, start = 0, end = f.size - 1) {
  res.writeHead(status, { ...headers, 'Content-Length': end - start + 1 });
  if (req.method === 'HEAD' || end < start) {
    await f.fh.close().catch(() => {});
    return res.end();
  }
  await pipeline(f.fh.createReadStream({ start, end }), res).catch(() => {}); // a cancelled download is normal
}

// One range from a Range header ('bytes=a-b', 'bytes=a-' or 'bytes=-n'), or null when it is
// malformed, asks for several ranges, or starts past the end.
function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header).trim());
  if (!m || (!m[1] && !m[2])) return null;
  let start;
  let end = size - 1;
  if (!m[1]) {
    const n = Number(m[2]); // the last n bytes
    if (!n) return null;
    start = Math.max(0, size - n);
  } else {
    start = Number(m[1]);
    if (m[2]) end = Math.min(Number(m[2]), size - 1);
  }
  if (!Number.isSafeInteger(start) || start >= size || end < start) return null;
  return { start, end };
}

// GET/HEAD /photos/<video>, or a photo asked for in a piece: in pieces (Range), so the player can
// seek and the Personal Media Library can read a photo's EXIF from its first bytes, and never whole in memory.
function handleRanged(req, res, name) {
  return sendRanged(req, res, path.join(PHOTO_DIR, name), {
    'Content-Type': MIME[path.extname(name).toLowerCase()] || 'application/octet-stream',
    'Cache-Control': 'private, max-age=31536000, immutable', // names never change
  });
}
// is: only while the file is still the one with this tag. A PDF is read a part at a time, and parts of two versions make neither.
async function sendRanged(req, res, file, more, is = null) {
  const f = await openFile(file);
  if (!f) return send(res, 404, 'Not found');
  if (is && is !== f.tag) {
    await f.fh.close().catch(() => {});
    return send(res, 412, 'This file was changed');
  }
  const headers = { ...more, 'X-AllMyLife-Tag': f.tag, 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes' };
  if (req.headers.range === undefined) return sendFile(req, res, f, 200, headers);
  const r = parseRange(req.headers.range, f.size);
  if (r) return sendFile(req, res, f, 206, { ...headers, 'Content-Range': `bytes ${r.start}-${r.end}/${f.size}` }, r.start, r.end);
  await f.fh.close().catch(() => {});
  res.writeHead(416, { 'Content-Range': `bytes */${f.size}`, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Length': 0 });
  res.end();
}

// GET/HEAD /pv/<path>: a file in the Photos and Videos folder; /looks/…: the hidden window's page and its file.
async function handleImported(req, res, pathname) {
  if (!fromThisMachine(req)) return send(res, 403, 'Forbidden');
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
  let f;
  try {
    f = pathname.startsWith('/pv/') ? await imports.pvFile(pathname.slice(4)) : imports.looksFile(pathname.slice(7));
  } catch (err) {
    return send(res, err.status || 500, err.status ? err.message : 'Server error');
  }
  if (!f) return send(res, 404, 'Not found');
  // Save copies in a browser (?copy=<name>): an optimized photo as a JPEG, which every program opens.
  const copy = req.method === 'GET' && pathname.startsWith('/pv/') && new URL(req.url, 'http://localhost').searchParams.get('copy');
  const now = copy && (await imports.nowOf(decodeURIComponent(pathname.slice(1))).catch(() => null));
  if (now && now.ours) f = await imports.pvFile(now.file.slice(3).split('/').map(encodeURIComponent).join('/')).catch(() => f);
  if (now && now.ours && f.file.endsWith(EXT)) {
    const jpeg = await fsp.readFile(f.file).then((b) => theOptimizer().toJpeg(b)).catch(() => null);
    if (!jpeg) return send(res, 500, 'The copy could not be made');
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': jpeg.length, 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(`${copy}.jpg`).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    return res.end(jpeg);
  }
  return sendRanged(req, res, f.file, f.headers, new URL(req.url, 'http://localhost').searchParams.get('is'));
}

// GET /photos/<name>
async function handlePhoto(req, res, name) {
  if (!fromThisMachine(req)) return send(res, 403, 'Forbidden');
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
  // (Find duplicates asks for a file's tag, whether it is still the same: that uses nothing, and the file is opened for it.)
  const asks = req.method === 'HEAD' && !!req.headers['x-allmylife-tag'];
  if (!asks && (VIDEO_NAME.test(name) || PHOTO_NAME.test(name))) noteUse(name, req.method === 'HEAD' ? CLAIM_REST : 0); // (asked for: something shows it; HEAD: "is it here already?")
  if (req.method === 'HEAD' && !asks) stillRestoring();
  if (VIDEO_NAME.test(name)) return handleRanged(req, res, name);
  if (!PHOTO_NAME.test(name)) return send(res, 404, 'Not found');
  if (asks || req.headers.range !== undefined) return handleRanged(req, res, name);
  let body;
  let head = {};
  try {
    // (HEAD only asks whether it is there: thousands of them before a merge of duplicates, so nothing is read)
    if (req.method === 'HEAD') {
      const st = await fsp.stat(path.join(PHOTO_DIR, name));
      if (!st.isFile()) return send(res, 404, 'Not found');
      head = { 'Content-Length': st.size };
    } else {
      const f = await openFile(path.join(PHOTO_DIR, name));
      if (!f) return send(res, 404, 'Not found');
      body = await f.fh.readFile().finally(() => f.fh.close().catch(() => {}));
      head = { 'X-AllMyLife-Tag': f.tag }; // (Find duplicates keeps it with what it saw)
    }
  } catch {
    return send(res, 404, 'Not found');
  }
  res.writeHead(200, {
    'Content-Type': MIME[path.extname(name).toLowerCase()] || 'application/octet-stream',
    ...head,
    'Cache-Control': 'private, max-age=31536000, immutable', // names never change
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

async function handleStatic(req, res, pathname) {
  if (!fromThisMachine(req)) return send(res, 403, 'Forbidden');
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    return send(res, 400, 'Bad request');
  }
  if (rel === '/') rel = '/index.html';
  const file = path.resolve(PUBLIC_DIR, `.${rel}`);
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return send(res, 403, 'Forbidden');
  let body;
  try {
    body = await fsp.readFile(file);
  } catch {
    return send(res, 404, 'Not found');
  }
  res.writeHead(200, {
    'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    // Only AllMyLife's own files may run or be fetched, so text hidden in a shared timeline can never run as code.
    'Content-Security-Policy': CSP,
  });
  res.end(req.method === 'HEAD' ? undefined : body);
}

// GET /api/where -> { dataDir, free }: free is the bytes free on the memories folder's disk (null
// when it can't be read), so the page can warn before copying in a big import.
async function handleWhere(req, res) {
  if (!fromThisMachine(req)) return send(res, 403, 'Forbidden');
  let free = null;
  if (typeof fsp.statfs === 'function') {
    // The folder may not exist yet on a fresh install: its nearest existing parent is on the same disk.
    for (let d = DATA_DIR; ; d = path.dirname(d)) {
      try {
        const st = await fsp.statfs(d);
        free = st.bavail * st.bsize;
        break;
      } catch {}
      if (path.dirname(d) === d) break;
    }
  }
  send(res, 200, JSON.stringify({ dataDir: DATA_DIR, free }), MIME['.json']);
}

// ── The dev import source, read-only: GET /api/import-src/list and GET|HEAD /api/import-src/file?p=.
// Only for building the Facebook import: it exists only when this file is run directly
// (`node server.js`) with ALLMYLIFE_IMPORT_DIR naming a folder. The desktop app loads this file as
// a module, so it can never offer it. Nothing here ever writes to that folder, and every path is
// checked to stay inside it, even through links.
let importRoot = null; // { dir, real }, set by runFromCommandLine
const IMPORT_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'same-origin',
};
// Windows paths ignore case: the same folder can be spelled with a small or capital drive letter.
const samePathCase = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);
const inside = (file, root) => samePathCase(file).startsWith(samePathCase(root.endsWith(path.sep) ? root : root + path.sep));

// Every regular file under dir, as { p: 'a/b.html', s: bytes }. Links and junctions are not followed.
async function listImportFiles(dir, rel, out) {
  let names;
  try {
    names = await fsp.readdir(dir);
  } catch {
    return; // a folder Windows won't let us read is left out
  }
  await Promise.all(
    names.map(async (n) => {
      let st;
      try {
        st = await fsp.lstat(path.join(dir, n));
      } catch {
        return;
      }
      if (st.isSymbolicLink()) return;
      const p = rel ? `${rel}/${n}` : n;
      if (st.isDirectory()) await listImportFiles(path.join(dir, n), p, out);
      else if (st.isFile()) out.push({ p, s: st.size });
    }),
  );
  return out;
}

async function handleImportSource(req, res, pathname, query) {
  const refuse = (status, msg) => {
    res.writeHead(status, { ...IMPORT_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(msg);
  };
  if (!fromThisMachine(req)) return refuse(403, 'Forbidden');
  if (req.headers['sec-fetch-site'] === 'cross-site') return refuse(403, 'Forbidden');
  const list = pathname === '/api/import-src/list';
  if (req.method !== 'GET' && (list || req.method !== 'HEAD')) return refuse(405, 'Method not allowed');
  if (list) {
    const files = (await listImportFiles(importRoot.dir, '', [])) || [];
    files.sort((a, b) => (a.p < b.p ? -1 : a.p > b.p ? 1 : 0));
    res.writeHead(200, { ...IMPORT_HEADERS, 'Content-Type': MIME['.json'] });
    return res.end(JSON.stringify(files));
  }
  const p = query.get('p');
  if (!p || p.includes('\0') || path.isAbsolute(p) || path.win32.isAbsolute(p) || /^[a-zA-Z]:/.test(p) || /^[\\/]{2}/.test(p)) {
    return refuse(400, 'Bad path');
  }
  const file = path.resolve(importRoot.dir, p);
  if (!inside(file, importRoot.dir)) return refuse(404, 'Not found');
  let real;
  try {
    real = await fsp.realpath(file);
  } catch {
    return refuse(404, 'Not found');
  }
  if (!inside(real, importRoot.real)) return refuse(404, 'Not found'); // a link that leads out
  const f = await openFile(real);
  if (!f) return refuse(404, 'Not found');
  return sendFile(req, res, f, 200, { ...IMPORT_HEADERS, 'Content-Type': 'application/octet-stream' });
}

// A backup file the user picked in the desktop app's Open window (Restore from backup…). The server
// reads it where it is, so a backup of any size never has to be copied into the page: the page
// asks GET /api/restore/<token>/timeline for the timeline inside it, and once the user says
// Replace, POST /api/restore/<token>/media puts its photos and videos back, once, and then
// POST /api/restore/<token>/library its library. Only a file offered here can be read; the token is random, and lasts
// until both are done, or half an hour from when it was offered or its photos were all back.
const RESTORE_FOR = 30 * 60000;
const offered = new Map(); // token -> { file, print, index, until, media, library } (print, index: fileIs() and its list of files when it was first read; media, library: done)
function offerFile(file) {
  const token = crypto.randomBytes(24).toString('hex');
  const o = { file, until: Date.now() + RESTORE_FOR, media: false, library: false };
  offered.set(token, o);
  const look = (ms) => setTimeout(() => (o.until < Date.now() ? offered.delete(token) : look(Math.min(o.until - Date.now(), RESTORE_FOR))), ms + 1000).unref();
  look(RESTORE_FOR);
  return token;
}

// The table of contents of a .zip on disk: plain, or ZIP64 for one past 4 GB or 65,535 files.
const zipFault = (msg) => Object.assign(new Error(msg), { status: 422 });
async function zipIndex(fh, size) {
  const read = async (at, len) => {
    const b = Buffer.alloc(len);
    if (at < 0 || at + len > size || (await fh.read(b, 0, len, at)).bytesRead !== len) throw zipFault('the zip file is damaged');
    return b;
  };
  const tailLen = Math.min(size, 65557);
  const tail = await read(size - tailLen, tailLen);
  let eocd = -1;
  for (let i = tailLen - 22; i >= 0; i--) {
    if (tail.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw zipFault('it isn’t a zip file');
  let count = tail.readUInt16LE(eocd + 10);
  let cdSize = tail.readUInt32LE(eocd + 12);
  let cdOff = tail.readUInt32LE(eocd + 16);
  let endAt = size - tailLen + eocd; // where the end record starts, and so where the list ends
  let wide = false;
  if (endAt >= 20) {
    const loc = await read(endAt - 20, 20);
    if (loc.readUInt32LE(0) === 0x07064b50) {
      endAt = Number(loc.readBigUInt64LE(8));
      wide = true;
      const rec = await read(endAt, 56);
      if (rec.readUInt32LE(0) !== 0x06064b50) throw zipFault('the zip file is damaged');
      count = Number(rec.readBigUInt64LE(32));
      cdSize = Number(rec.readBigUInt64LE(40));
      cdOff = Number(rec.readBigUInt64LE(48));
    }
  }
  // All of it, up to the end record: a list that says it is shorter than it is leaves files out, and nobody would know
  // (readZip in app.js: the same). Only a signature may follow the files, in what the list counts as its own or after it.
  const cut = zipFault('its list of files is damaged, so some of the photos and videos in it can’t be found');
  const signed = async (at) => {
    if (at === endAt) return true;
    const s = at + 6 <= endAt && (await read(at, 6));
    return !!s && s.readUInt32LE(0) === 0x05054b50 && at + 6 + s.readUInt16LE(4) === endAt;
  };
  if (!(await signed(cdOff + cdSize))) throw cut;
  const cd = await read(cdOff, cdSize);
  const entries = [];
  let p = 0;
  while (p + 46 <= cd.length && cd.readUInt32LE(p) === 0x02014b50) {
    const nlen = cd.readUInt16LE(p + 28);
    const xlen = cd.readUInt16LE(p + 30);
    const e = {
      method: cd.readUInt16LE(p + 10),
      crc: cd.readUInt32LE(p + 16),
      csize: cd.readUInt32LE(p + 20),
      usize: cd.readUInt32LE(p + 24),
      lho: cd.readUInt32LE(p + 42),
      name: cd.toString('utf8', p + 46, p + 46 + nlen).split('\\').join('/'),
    };
    zip64Sizes(cd, p + 46 + nlen, xlen, e);
    entries.push(e);
    p += 46 + nlen + xlen + cd.readUInt16LE(p + 32);
  }
  // (A program that knows no ZIP64 counts on from 0 after 65,535 files.)
  if ((wide ? entries.length : entries.length % 0x10000) !== count || !(p === cd.length || (await signed(cdOff + p)))) throw cut;
  return entries;
}
// Values that read 0xffffffff are in the ZIP64 extra field (id 1), in this order.
function zip64Sizes(buf, at, len, e) {
  for (let q = at; q + 4 <= at + len; q += 4 + buf.readUInt16LE(q + 2)) {
    if (buf.readUInt16LE(q) !== 1) continue;
    let r = q + 4;
    const stop = Math.min(r + buf.readUInt16LE(q + 2), buf.length);
    for (const k of ['usize', 'csize', 'lho']) {
      if (e[k] === ZIP32 && r + 8 <= stop) {
        e[k] = Number(buf.readBigUInt64LE(r));
        r += 8;
      }
    }
    return;
  }
}
// Where an entry's bytes start: after its local header, name and extra field.
async function zipDataAt(fh, e) {
  const h = Buffer.alloc(30);
  if ((await fh.read(h, 0, 30, e.lho)).bytesRead !== 30 || h.readUInt32LE(0) !== 0x04034b50) throw zipFault('the zip file is damaged');
  return e.lho + 30 + h.readUInt16LE(26) + h.readUInt16LE(28);
}
// A small entry, whole, checked against its checksum.
async function zipRead(fh, e) {
  if (e.method !== 0 && e.method !== 8) throw zipFault('it uses a kind of compression AllMyLife can’t read');
  const at = await zipDataAt(fh, e);
  const raw = Buffer.alloc(e.csize);
  if ((await fh.read(raw, 0, e.csize, at)).bytesRead !== e.csize) throw zipFault('the zip file is damaged');
  const data = e.method === 8 ? zlib.inflateRawSync(raw, { maxOutputLength: Math.max(1, e.usize) }) : raw;
  if (data.length !== e.usize || crc32(data) !== e.crc) throw zipFault('the zip file is damaged');
  return data;
}
// A big entry (a video), streamed into `file` and checked on the way: never whole in memory.
async function zipCopy(file, e, zipFile, dataAt) {
  const tmp = tmpName(file);
  await zipOut(tmp, e, zipFile, dataAt);
  await swapIn(tmp, file);
}
async function zipOut(tmp, e, zipFile, dataAt) {
  let crc = 0;
  let size = 0;
  const check = new stream.Transform({
    transform(chunk, _enc, done) {
      crc = crc32(chunk, crc);
      size += chunk.length;
      done(size > e.usize ? zipFault('the zip file is damaged') : null, chunk);
    },
  });
  const parts = [fs.createReadStream(zipFile, { start: dataAt, end: dataAt + e.csize - 1, highWaterMark: 1024 * 1024 })];
  if (e.method === 8) parts.push(zlib.createInflateRaw());
  try {
    await stream.promises.pipeline(...parts, check, fs.createWriteStream(tmp));
    if (size !== e.usize || crc !== e.crc) throw zipFault('the zip file is damaged');
  } catch (err) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
}

/*
 * One photo or video of a backup, put back (both ways of restoring). e: { file, usize, crc }, its name, size and checksum
 * in the backup; make(tmp) writes the backup's copy to tmp, checked against them, or throws. What is there already is read
 * and compared by size, then by checksum: a damaged file is replaced, never a good one (lib/whole.cjs says which is which).
 * → 'same' it is there, byte for byte; 'new' it wasn't there; 'mended' the damaged one was replaced; 'good' the one that is
 *   there is the better one; 'kept' it is another one, and stays: edited since, or nothing tells which is good.
 * Throws when it couldn't be done; then what was there is still there. At any stop there is the old file or the new one:
 * the copy is written beside it, checked, flushed, then takes its name.
 */
const oneJudge = { last: Promise.resolve() }; // one pair at a time: up to two whole pictures in memory
async function settleCopy(e, make, halted = () => false) {
  ours(e.file);
  const dest = path.join(PHOTO_DIR, e.file);
  const there = async () => {
    const st = await fsp.stat(dest, { bigint: true }).catch((err) => {
      if (err.code === 'ENOENT') return null;
      throw err; // (it is there, and can't be looked at)
    });
    if (st && !st.isFile()) throw new Error('something else has its name');
    return st;
  };
  const was = await there();
  if (was && was.size && (await sameCopy(dest, Number(was.size), e, halted))) return 'same';
  if (!e.usize) throw zipFault('the backup’s own copy is empty');
  if (await testWord(`full-${e.file}`)) throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
  const tmp = tmpName(dest);
  const free = () => { if (frozen) throw Object.assign(new Error('AllMyLife is moving your memories to another folder'), { stops: true }); };
  free();
  try {
    await make(tmp);
    if (was && was.size) {
      const turn = oneJudge.last.then(() => judge(dest, tmp, e.file, halted));
      oneJudge.last = turn.catch(() => {});
      const which = await turn;
      if (which === 'good') return 'good';
      if (which !== 'damaged') return e.file.includes('.thumb.') ? 'good' : 'kept'; // (a small picture is made again now and then)
    }
    if (was && library.newer) throw httpError(423, 'A newer AllMyLife has used this folder'); // (its files are left alone, an empty one too)
    // (An empty file whose copy is damaged too, or lacks a part of its picture: put back, but nothing was made good.)
    const its = was && !was.size ? await look(tmp, e.file, halted) : null;
    const mends = was && !(its && (its.state === 'broken' || its.lacks));
    if (was) {
      const fh = await fsp.open(tmp, 'r+');
      await fh.sync().finally(() => fh.close());
      await waitAt('mend');
    }
    await swapIn(tmp, dest, async () => {
      free();
      let now = await there();
      // Gone: some programs take the old one away and put another in its place a moment later.
      for (let i = 0; was && !now && i < 10; i++) {
        await new Promise((r) => setTimeout(r, 100));
        now = await there();
      }
      if (now && (!was || thisFile(now) !== thisFile(was))) throw Object.assign(new Error('something else wrote it meanwhile'), { another: true });
    });
    return mends ? 'mended' : 'new';
  } catch (err) {
    if (err.another) return 'kept';
    throw err;
  } finally {
    await fsp.rm(tmp, { force: true }).catch(() => {});
  }
}
// The very same file, and nothing written to it since: a copy put in its place can have its size and its date.
const thisFile = (st) => `${unchanged(st)} ${st.ctimeNs}`;
// …where being renamed, or marked by another program (as backed up, say), isn't a change.
const unchanged = (st) => `${st.ino} ${st.size} ${st.mtimeNs}`;
// At the start: half-written copies that AllMyLife was stopped in the middle of, in photos/, beside the timeline and in
// backups/. Only names it gives itself (tmpName), an hour old, and not another running AllMyLife's.
async function clearCopies() {
  const json = (n) => /^[\w.-]+\.json$/.test(n);
  for (const [dir, ours] of [[PHOTO_DIR, (n) => PHOTO_NAME.test(n) || VIDEO_NAME.test(n)], [DATA_DIR, json], [BACKUP_DIR, json]]) {
    for (const n of await fsp.readdir(dir).catch(() => [])) {
      const m = /^(.+)\.(\d+)-\d+\.tmp$/.exec(n);
      if (!m || !ours(m[1]) || (Number(m[2]) !== process.pid && runs(Number(m[2])))) continue;
      const file = path.join(dir, n);
      const st = await fsp.lstat(file).catch(() => null);
      if (st && st.isFile() && Date.now() - st.mtimeMs > 3600 * 1000) await fsp.rm(file, { force: true }).catch(() => {});
    }
  }
}
function runs(pid) {
  try {
    process.kill(pid, 0); // (asks only)
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}
// Read in pieces, and only when the size is the same. A part the drive can't read isn't the same.
async function sameCopy(file, size, e, halted) {
  if (size !== e.usize) return false;
  const fh = await patient(() => fsp.open(file, 'r'));
  try {
    const buf = Buffer.allocUnsafe(Math.min(size, 1024 * 1024));
    let crc = 0;
    for (let at = 0; at < size; ) {
      if (halted()) throw new Error('stopped');
      const { bytesRead } = await fh.read(buf, 0, Math.min(buf.length, size - at), at);
      if (!bytesRead) return false;
      crc = crc32(buf.subarray(0, bytesRead), crc);
      at += bytesRead;
    }
    return crc === e.crc;
  } catch (err) {
    if (err.code === 'EIO') return false;
    throw err;
  } finally {
    await fh.close().catch(() => {});
  }
}

// The browser version's way, one file at a time (the page reads the .zip; the server never sees it):
// GET /api/restore-file/<name>?size=…&crc=… -> { same }: is it here already, byte for byte?
// PUT the same address, the backup's copy as the body -> { did } (settleCopy).
async function handleRestoreFile(req, res, name, query) {
  const refuse = refuser(req, res);
  if (!fromThisMachine(req) || req.headers['sec-fetch-site'] === 'cross-site') return refuse(403, 'Forbidden');
  if (frozen) return refuse(503, 'AllMyLife is moving your memories to another folder');
  if (req.method !== 'GET' && req.method !== 'PUT') return refuse(405, 'Method not allowed');
  const e = { file: name, usize: Number(query.get('size')), crc: Number(query.get('crc')) };
  if (!PHOTO_NAME.test(name) && !VIDEO_NAME.test(name)) return refuse(400, 'Bad name');
  if (!(await hasTurn(req))) return refuse(423, OTHER_RESTORE);
  if (![e.usize, e.crc].every((n) => Number.isSafeInteger(n) && n >= 0) || !query.get('size') || !query.get('crc')) return refuse(400, 'Bad request');
  noteUse(name, CLAIM_REST);
  // (Comparing a long video can take longer than the quiet minutes that end a restore.)
  return whilePutting(() => putFile(req, res, e, refuse));
}
async function putFile(req, res, e, refuse) {
  const name = e.file;
  const halted = () => res.destroyed;
  try {
    await waitAt('file');
    if (req.method === 'GET') {
      const st = await fsp.stat(path.join(PHOTO_DIR, name)).catch(() => null);
      return sendJson(res, 200, { same: !!(st && st.isFile() && st.size && (await sameCopy(path.join(PHOTO_DIR, name), st.size, e, () => res.destroyed))) });
    }
    if (e.usize > (VIDEO_NAME.test(name) ? MAX_VIDEO : MAX_PHOTO)) return refuse(413, 'Too large');
    if (!String(req.headers['content-type'] || '').startsWith('application/octet-stream')) return refuse(415, 'Expected a file');
    await fsp.mkdir(PHOTO_DIR, { recursive: true });
    const did = await settleCopy(e, async (tmp) => {
      let crc = 0;
      await receiveVideo(req, tmp, e.usize, null, { hash: { update: (c) => (crc = crc32(c, crc)) } });
      if (crc !== e.crc) throw zipFault('the backup’s own copy is damaged');
    }, halted);
    noteUse(name, CLAIM_REST);
    return refuse(200, JSON.stringify({ did }), MIME['.json']); // (once the rest of the body is read, if it wasn't needed)
  } catch (err) {
    if (err.code === 'ENOSPC') return refuse(507, 'The disk is full');
    if (err.stops) return refuse(503, err.message);
    if (!err.status) console.error(err);
    return refuse(err.status || 500, err.status ? err.message : 'It couldn’t be put back');
  }
}

// The file is read in steps (its timeline, once you say Replace its photos, then its library), each time from the start.
// Changed or replaced in between (a sync program, say), it could be another backup: then nothing more of it is used.
const fileIs = (st) => `${st.size} ${st.mtimeNs}`;
async function sameFile(o, st = null) {
  const is = fileIs(st || (await fsp.stat(o.file, { bigint: true }).catch(() => { throw zipFault('AllMyLife couldn’t read it'); })));
  if (o.print === undefined) o.print = is;
  if (is !== o.print) throw otherFile();
}
const otherFile = () => Object.assign(zipFault('the file changed since you chose it. Choose it again'), { changed: true });
// The backup's timeline and its photos and videos: { zip, entries, media, photos, videos }.
// A .json file is a timeline on its own.
// A timeline over the limit could never be saved here: said before anything of it is put back (the page looks too). One written
// with spaces and line breaks counts without them, and without the names of its photos: those are of its library then (the page
// counts what they take now).
function canBeSaved(json) {
  const saved = () => Buffer.byteLength(JSON.stringify({ ...JSON.parse(json.toString('utf8')), keptPhotos: undefined }));
  if (json.length > MAX_JSON && saved() > MAX_JSON) throw zipFault('its timeline is over 50 MB, which is more than AllMyLife can save');
  return json;
}
async function openRestore(o) {
  const { file } = o;
  const fh = await fsp.open(file, 'r');
  try {
    const st = await fh.stat({ bigint: true });
    await sameFile(o, st);
    const size = Number(st.size);
    const head = Buffer.alloc(4);
    await fh.read(head, 0, 4, 0);
    if (head.readUInt32LE(0) !== 0x04034b50 && !/\.zip$/i.test(file)) {
      if (size > 512 * 1024 * 1024) throw zipFault('it’s too big to be a timeline');
      return { json: canBeSaved(await fh.readFile()), media: [], photos: 0, videos: 0 };
    }
    const entries = await zipIndex(fh, size);
    // (Two backups can have one size and one time. Not one list of names, places and checksums.)
    let index = 0;
    for (const x of entries) index = crc32(Buffer.from(`${x.name}|${x.crc}|${x.usize}|${x.lho}\n`), index);
    if (o.index === undefined) o.index = index;
    if (index !== o.index) throw otherFile();
    // Backups saved before the app was renamed (LifeLine, up to 1.15.0) hold lifeline.json instead.
    const timelineIn = (re) => entries.find((x) => re.test(x.name) && !/(^|\/)backups\//i.test(x.name));
    const je = timelineIn(/(^|\/)allmylife\.json$/i) || timelineIn(/(^|\/)lifeline\.json$/i);
    if (!je) throw zipFault('there’s no timeline inside it');
    if (je.usize > 512 * 1024 * 1024) throw zipFault('its timeline is too big to read');
    const json = canBeSaved(await zipRead(fh, je));
    const seen = new Set();
    const media = [];
    for (const x of entries) {
      const m = /(?:^|\/)photos\/([^/]+)$/.exec(x.name);
      if (!m || seen.has(m[1]) || !(PHOTO_NAME.test(m[1]) || VIDEO_NAME.test(m[1]))) continue;
      seen.add(m[1]);
      media.push({ ...x, file: m[1] });
    }
    const videos = media.filter((x) => VIDEO_NAME.test(x.file)).length;
    const photos = media.filter((x) => !x.file.includes('.thumb.') && !VIDEO_NAME.test(x.file)).length;
    // The library (2.14.0): beside the timeline, never one from a backups folder inside.
    const lib = entries.find((x) => /(^|\/)library\.db$/i.test(x.name) && !/(^|\/)backups\//i.test(x.name)) || null;
    return { json, media, photos, videos, lib };
  } finally {
    await fh.close().catch(() => {});
  }
}

/*
 * What a backup names, and neither it nor photos/ has: { photos, videos } (thumbnails and stills aside, as in backupContents).
 * keptBytes: how much the names of all its library's photos take in the timeline once that library is in (keptPhotos).
 * Worked out here for every backup, so also for one that was made while they were missing by a version that didn't say so.
 * json: its timeline; held: the names of the photos and videos in it; libFile: a copy of its library, or null.
 * (A library that can't be read says nothing here: with it the backup isn't restored at all. A bare timeline that goes with the
 * library that is open here: what its memories hold is looked up in that one.)
 */
async function lacking(json, held, libFile) {
  const { media, libraryId } = await check({ kind: 'timeline', media: true, buf: json });
  const its = libFile ? { file: libFile } : library.on && libraryId && media && libraryId === library.info.libraryId ? { ids: media.items } : null;
  const { live, all, unsure } = (its && (await library.call('photoNames', its).catch(() => ({ live: [], unsure: true })))) || { live: [] };
  const inIt = new Set(held);
  const names = [...new Set([...(media ? media.shown : []), ...live])].filter((n) => !inIt.has(n) && (PHOTO_NAME.test(n) || VIDEO_NAME.test(n)) && !n.includes('.thumb.'));
  const here = await Promise.all(names.map((n) => fsp.stat(path.join(PHOTO_DIR, n)).then((st) => st.isFile() && st.size > 0, () => false)));
  const gone = names.filter((n, i) => !here[i]);
  const videos = gone.filter((n) => VIDEO_NAME.test(n)).length;
  return { photos: gone.length - videos, videos, ...(unsure ? { unsure } : {}), ...(libFile && all ? { keptBytes: Buffer.byteLength(JSON.stringify(all)) } : {}) };
}
// POST /api/restore-lacks: the same for the browser version, whose page reads the .zip itself. Its body: held as JSON, a line
// break, the timeline as JSON, a line break, and the library if there is one.
async function handleRestoreLacks(req, res) {
  if (!fromThisMachine(req) || req.headers['sec-fetch-site'] === 'cross-site') return send(res, 403, 'Forbidden');
  if (req.method !== 'POST') return send(res, 405, 'Method not allowed');
  let up = null;
  try {
    const body = await readBody(req, 4 * 1024 ** 3);
    const a = body.indexOf(10);
    const b = body.indexOf(10, a + 1);
    const held = a > 0 && b > 0 && JSON.parse(body.toString('utf8', 0, a));
    if (!Array.isArray(held)) return send(res, 400, 'Bad request');
    if (b + 1 < body.length) await fsp.writeFile((up = uploadName()), body.subarray(b + 1));
    const says = await lacking(Buffer.from(body.subarray(a + 1, b)), held, up).finally(() => up && fsp.rm(up, { force: true }).catch(() => {}));
    return sendJson(res, 200, says);
  } catch (err) {
    if (up) await fsp.rm(up, { force: true }).catch(() => {}); // (half written)
    return send(res, err.status || (err instanceof SyntaxError ? 400 : 500), 'It couldn’t be looked at');
  }
}
const uploadName = () => path.join(DATA_DIR, `library.upload-${process.pid}-${++tmpSeq}`);

// GET /api/restore/<token>/timeline -> { photos, videos, files, library, missing, timeline } (missing: lacking)
// POST /api/restore/<token>/media -> one line of JSON per step: { done, total }, then
// { done, total, failed, mended, kept, end: true }, or { error } when it had to stop (a full disk, say; changed: the file isn't
// the one that was chosen any more, so nothing of it may be used). Once. mended: the names of the damaged files that were
// replaced; kept: how many are another file than the backup's and were left (settleCopy).
// POST /api/restore/<token>/library -> { mark, libraryId }, or { mark: null } when it has none.
async function handleRestore(req, res, rest) {
  if (!fromThisMachine(req)) return send(res, 403, 'Forbidden');
  const [token, what] = rest.split('/');
  const o = offered.get(token);
  if (!o || o.until < Date.now()) return send(res, 404, 'Not found');
  if (what === 'timeline') {
    if (req.method !== 'GET') return send(res, 405, 'Method not allowed');
    let r;
    try {
      r = await openRestore(o);
      JSON.parse(r.json.toString('utf8'));
    } catch (err) {
      if (err.status) return send(res, err.status, err.message);
      if (err instanceof SyntaxError) return send(res, 422, 'its timeline is damaged');
      if (err.code === 'ENOENT' || err.code === 'EACCES' || err.code === 'EPERM') return send(res, 422, 'AllMyLife couldn’t read it');
      throw err;
    }
    const up = r.lib && !frozen ? uploadName() : null;
    let missing;
    try {
      if (up) {
        const fh = await fsp.open(o.file, 'r');
        await zipDataAt(fh, r.lib).then((at) => zipOut(up, r.lib, o.file, at)).catch(() => {}).finally(() => fh.close());
      }
      missing = await lacking(Buffer.from(r.json), r.media.map((x) => x.file), up);
    } finally {
      if (up) await fsp.rm(up, { force: true }).catch(() => {});
    }
    const head = Buffer.from(`{"photos":${r.photos},"videos":${r.videos},"files":${r.media.length},"library":${!!r.lib},"missing":${JSON.stringify(missing)},"timeline":`);
    return send(res, 200, Buffer.concat([head, r.json, Buffer.from('}')]), MIME['.json']);
  }
  if (what === 'library') {
    // The backup's library becomes library.restore.db, swapped in by the save that carries its mark.
    if (req.method !== 'POST') return send(res, 405, 'Method not allowed');
    if (!(await hasTurn(req))) return send(res, 423, OTHER_RESTORE);
    if (frozen) return send(res, 503, 'AllMyLife is moving your memories to another folder');
    let r;
    try {
      r = await openRestore(o);
    } catch (err) {
      return send(res, err.status || 422, err.status ? err.message : 'AllMyLife couldn’t read it');
    }
    const done = () => {
      o.library = true;
      if (o.media) offered.delete(token);
    };
    if (!r.lib) return done(), sendJson(res, 200, { mark: null });
    const up = uploadName();
    let ready;
    try {
      ready = await whilePutting(async () => {
        const fh = await fsp.open(o.file, 'r');
        try {
          await waitAt('library');
          await zipCopy(up, r.lib, o.file, await zipDataAt(fh, r.lib));
        } finally {
          await fh.close().catch(() => {});
        }
        await sameFile(o);
        // (Deleting that waits in the queue behind it finds the hold still on.)
        return prepareRestore({ file: up }).catch((err) => { throw Object.assign(err, { status: err.status || 500 }); });
      });
      done();
      return sendJson(res, 200, ready);
    } catch (err) {
      await fsp.rm(up, { force: true }).catch(() => {});
      return send(res, err.status || 422, err.status ? err.message : 'its library couldn’t be read');
    } finally {
      await fsp.rm(up, { force: true }).catch(() => {});
    }
  }
  if (what !== 'media') return send(res, 404, 'Not found');
  if (o.media) return send(res, 404, 'Not found'); // the photos are put back once
  if (req.method !== 'POST') return send(res, 405, 'Method not allowed');
  if (!(await hasTurn(req))) return send(res, 423, OTHER_RESTORE);
  if (frozen) return send(res, 503, 'AllMyLife is moving your memories to another folder');
  o.media = true;
  o.until = Infinity; // (however long it takes: its library comes after it)
  try {
    // (The save that brings its timeline and library comes next.)
    return await whilePutting(async () => {
      await queue.catch(() => {}); // an emptying under way ends first
      return restoreMedia(o, res);
    });
  } finally {
    o.until = Date.now() + RESTORE_FOR;
    if (o.library) offered.delete(token);
  }
}
async function restoreMedia(o, res) {
  let r;
  try {
    r = await openRestore(o);
  } catch (err) {
    if (err.status) return send(res, err.status, err.message);
    return send(res, 422, 'AllMyLife couldn’t read it');
  }
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  let gone = res.destroyed;
  res.on('close', () => (gone = true));
  const total = r.media.length;
  let done = 0;
  let failed = 0;
  let kept = 0;
  const mended = [];
  let told = 0;
  const say = (o) => res.write(`${JSON.stringify(o)}\n`);
  say({ done, total });
  let stop = null;
  const fh = await fsp.open(o.file, 'r');
  try {
    await fsp.mkdir(PHOTO_DIR, { recursive: true });
    let next = 0;
    // A few at a time: one by one, many small photos are slow on Windows.
    const worker = async () => {
      while (!stop && !gone && next < total) {
        const e = r.media[next++];
        try {
          const did = await settleCopy(e, async (tmp) => {
            if (Math.max(e.csize, e.usize) > STREAM_OVER) await zipOut(tmp, e, o.file, await zipDataAt(fh, e));
            else await fsp.writeFile(tmp, await zipRead(fh, e));
          }, () => gone);
          if (did === 'mended') mended.push(e.file);
          else if (did === 'kept') kept++;
        } catch (err) {
          failed++; // the one that stops it all too: it wasn't put back
          if (err.code === 'ENOSPC') stop = 'The disk is full';
          else if (err.stops) stop = err.message;
        }
        done++;
        if (Date.now() - told > 150) {
          told = Date.now();
          say({ done, total });
        }
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
  } finally {
    await fh.close().catch(() => {});
  }
  if (gone) return;
  const other = await sameFile(o).then(() => null, (err) => err);
  if (other && other.changed) say({ error: other.message, changed: true, done, total, failed, mended, kept });
  else if (stop) say({ error: stop, done, total, failed, mended, kept });
  else say({ done, total, failed, mended, kept, end: true });
  res.end();
}

// ---------- songs: Apple's song search and MusicBrainz, passed through ----------
// The page may only talk to this server (CSP connect-src 'self'), so searches go through here. Only
// the typed words (and the store's country) leave the computer, never anything from the timeline.
// Apple allows about 20 searches a minute per computer; MusicBrainz one request a second, and asks
// for a User-Agent that names the app. ALLMYLIFE_SONGS_API points both at a stub for the tests
// (`<base>/search` and `<base>/ws/2/recording`), so the tests never go online.
const SONGS_API = String(process.env.ALLMYLIFE_SONGS_API || '').replace(/\/+$/, '');
const APPLE_SEARCH = SONGS_API ? `${SONGS_API}/search` : 'https://itunes.apple.com/search';
const MB_RECORDING = SONGS_API ? `${SONGS_API}/ws/2/recording` : 'https://musicbrainz.org/ws/2/recording';
const MB_AGENT = `AllMyLife/${VERSION} ( https://github.com/alistotleLB/AllMyLife )`;
const APPLE_PER_MINUTE = Number(process.env.ALLMYLIFE_SONGS_PER_MINUTE) || 18;
const MB_GAP = SONGS_API ? 50 : 1100;
const SONG_FIELDS = ['kind', 'trackId', 'trackName', 'artistName', 'artistId', 'collectionName', 'collectionArtistName', 'collectionId', 'trackTimeMillis', 'releaseDate', 'artworkUrl100', 'trackViewUrl'];
const appleStamps = [];
let songCountry = ''; // the desktop app sets the computer's region (setSongCountry)
function setSongCountry(cc) {
  songCountry = /^[A-Za-z]{2}$/.test(cc || '') ? cc.toUpperCase() : '';
}
const sendJson = (res, status, obj) => send(res, status, JSON.stringify(obj), MIME['.json']);
const songFail = (kind) => Object.assign(new Error(kind), { kind });

// Fetches within `ms` (the body too). A refused or cut connection, or no answer in time, is 'network'.
// `again`: a connection that was cut is tried once more (a kept-alive connection may have gone stale),
// after `before()`, which counts it against the limits; it returns false when there's no room.
async function songFetch(url, ms, headers = {}, again = null) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json', ...headers } });
    const text = r.ok ? await r.text() : '';
    return { status: r.status, ok: r.ok, text, retryAfter: Number(r.headers.get('retry-after')) || 0 };
  } catch {
    if (again && !ctrl.signal.aborted) {
      clearTimeout(timer);
      if (await again()) return songFetch(url, ms, headers, null);
    }
    throw songFail('network');
  } finally {
    clearTimeout(timer);
  }
}

// Only AllMyLife's own page may ask: another site's link or picture pointing here gets nothing. Browsers
// say where a request came from (Sec-Fetch-Site); one too old to say must show AllMyLife's page as the referrer.
const songCaller = (req) => {
  if (!fromThisMachine(req)) return false;
  const site = req.headers['sec-fetch-site'];
  if (site) return site === 'same-origin';
  try {
    return ALLOWED_HOSTS.has(new URL(req.headers.referer).host);
  } catch {
    return false;
  }
};
async function handleSongSearch(req, res, query) {
  if (!songCaller(req)) return send(res, 403, 'Forbidden');
  if (req.method !== 'GET') return send(res, 405, 'Method not allowed');
  const term = String(query.get('term') || '').trim().replace(/\s+/g, ' ').slice(0, 200);
  if (term.length < 2) return sendJson(res, 400, { error: 'short' });
  const asked = String(query.get('country') || '').toUpperCase();
  let country = songCountry || (/^[A-Z]{2}$/.test(asked) ? asked : 'US');
  for (let tries = 0; ; tries++) {
    // Stay under Apple's limit: when the last minute already had enough searches, say when there's room.
    const now = Date.now();
    while (appleStamps.length && now - appleStamps[0] > 60000) appleStamps.shift();
    if (appleStamps.length >= APPLE_PER_MINUTE) return sendJson(res, 429, { error: 'slow', retryIn: 60000 - (now - appleStamps[0]) + 50 });
    appleStamps.push(now);
    // A second try after a cut connection counts as a search too, and only when there's room.
    const again = async () => {
      const t = Date.now();
      while (appleStamps.length && t - appleStamps[0] > 60000) appleStamps.shift();
      if (appleStamps.length >= APPLE_PER_MINUTE) return false;
      appleStamps.push(t);
      return true;
    };
    let r;
    try {
      r = await songFetch(`${APPLE_SEARCH}?media=music&entity=song&limit=50&country=${country}&term=${encodeURIComponent(term)}`, 8000, {}, again);
    } catch {
      return sendJson(res, 502, { error: 'network' });
    }
    if (r.status === 403 || r.status === 429 || r.status === 503) return sendJson(res, 503, { error: 'busy' });
    // A region Apple has no store for: search the US store instead.
    if (r.status === 400 && country !== 'US' && !tries) {
      country = 'US';
      continue;
    }
    if (!r.ok) return sendJson(res, 502, { error: 'server' });
    let data;
    try {
      data = JSON.parse(r.text);
    } catch {
      return sendJson(res, 502, { error: 'server' });
    }
    const results = (Array.isArray(data && data.results) ? data.results : [])
      .filter((t) => t && t.kind === 'song' && typeof t.trackName === 'string')
      .slice(0, 50)
      .map((t) => Object.fromEntries(SONG_FIELDS.filter((k) => t[k] != null && typeof t[k] !== 'object').map((k) => [k, t[k]])));
    return sendJson(res, 200, { country, results });
  }
}

// MusicBrainz: one request at a time, at least MB_GAP apart, whichever window asks.
let mbLast = 0;
let mbChain = Promise.resolve();
let mbWaiting = 0;
const MB_QUEUE = 12; // requests waiting their turn; past it MusicBrainz counts as busy
async function mbTurn() {
  const gap = mbLast + MB_GAP - Date.now();
  if (gap > 0) await new Promise((r) => setTimeout(r, gap));
  mbLast = Date.now();
  return true;
}
function mbGet(url) {
  if (mbWaiting >= MB_QUEUE) return Promise.reject(songFail('busy'));
  mbWaiting++;
  const run = mbChain.then(async () => {
    await mbTurn();
    let r = await songFetch(url, 10000, { 'User-Agent': MB_AGENT }, mbTurn);
    // MusicBrainz often says "busy, try again in a second" for every app at once: wait as it asks
    // (at most 5 s), twice, before the lookup counts as busy.
    for (let i = 0; i < 2 && (r.status === 503 || r.status === 429); i++) {
      await new Promise((ok) => setTimeout(ok, Math.min(5000, Math.max(MB_GAP, r.retryAfter * 1000))));
      mbLast = Date.now();
      r = await songFetch(url, 10000, { 'User-Agent': MB_AGENT }, mbTurn);
    }
    if (r.status === 503 || r.status === 429) throw songFail('busy');
    if (!r.ok) throw songFail('server');
    try {
      return JSON.parse(r.text);
    } catch {
      throw songFail('server');
    }
  });
  mbChain = run.catch(() => {});
  return run.finally(() => mbWaiting--);
}
const ISRC_OK = /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/;
const MBID_OK = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const mbPhrase = (s) => `"${String(s).replace(/(["\\])/g, '\\$1')}"`;
// The ISRC (the song's international code) and MusicBrainz ID of a song found on Apple. MusicBrainz
// holds hundreds of recordings of a famous song (live, compilations, mixes) and its search doesn't
// return ISRCs, so it is asked for recordings within 3 s of Apple's length that have an ISRC
// (`isrc:*`): the exact title and artist first, then, since spellings differ between services
// ("Nasini" and "Nassini"), every word with fuzzy matching. Videos, and live, demo, remix… recordings
// when Apple's title isn't one, are left out; the same album name, then the closest length, comes
// first. Without any recording that has an ISRC, the closest recording still gives the MusicBrainz ID.
// Usually 2 requests: the search, and the recording for its ISRCs.
const MB_OTHER = /\b(live|demo|remix|mix|instrumental|karaoke|acoustic|edit|version|session|rehearsal|cover)\b/i;
// The kinds songs.js gives a version that isn't the usual studio recording, and how MusicBrainz says so.
const MB_KINDS = {
  Live: /\b(live|concert|unplugged)\b/i,
  Acoustic: /\b(acoustic|unplugged)\b/i,
  Remix: /\b(remix|mix|dub|rework)\b/i,
  Demo: /\b(demo|rehearsal|outtake)\b/i,
  Instrumental: /\b(instrumental|karaoke)\b/i,
  'Radio edit': /\b(edit|radio)\b/i,
};
async function findSongIds(song) {
  const album = song.album.toLowerCase().replace(/ - (single|ep)$/, '');
  // A live, acoustic, remix… version (its kind, or its title, says so): such recordings are allowed, and
  // one of the same kind comes before a studio recording of the same length.
  const kindRe = Object.hasOwn(MB_KINDS, song.kind) ? MB_KINDS[song.kind] : null;
  const other = !!kindRe || MB_OTHER.test(song.title);
  const sameKind = (r) => (kindRe && kindRe.test(String(r.disambiguation || '')) ? 1 : 0);
  const dur = song.length ? ` AND dur:[${Math.max(0, song.length - 3000)} TO ${song.length + 3000}]` : '';
  const words = (s) => s.split(/\s+/).filter(Boolean).map((w) => `${w.replace(/([+\-&|!(){}[\]^"~*?:\\/])/g, '\\$1')}~`).join(' AND ');
  const exact = `recording:${mbPhrase(song.title)} AND artist:${mbPhrase(song.artist)}`;
  const fuzzy = `recording:(${words(song.title)}) AND artist:(${words(song.artist)})`;
  const candidates = async (q) => {
    const data = await mbGet(`${MB_RECORDING}?fmt=json&limit=25&query=${encodeURIComponent(q)}`);
    const recs = (Array.isArray(data && data.recordings) ? data.recordings : []).filter(
      (r) => r && MBID_OK.test(r.id) && r.score >= 70 && !r.video && (other || !MB_OTHER.test(String(r.disambiguation || ''))) &&
        (!song.length || !r.length || Math.abs(r.length - song.length) <= 3000)
    );
    const onAlbum = (r) => ((r.releases || []).some((x) => x && String(x.title || '').toLowerCase() === album) ? 1 : 0);
    const off = (r) => (song.length && r.length ? Math.abs(r.length - song.length) : 3001);
    return recs.sort((a, b) => onAlbum(b) - onAlbum(a) || sameKind(b) - sameKind(a) || off(a) - off(b) || b.score - a.score);
  };
  let near = await candidates(`${exact}${dur} AND isrc:*`);
  if (!near.length) near = await candidates(`${fuzzy}${dur} AND isrc:*`);
  for (const r of near.slice(0, 2)) {
    const full = await mbGet(`${MB_RECORDING}/${encodeURIComponent(r.id)}?inc=isrcs&fmt=json`);
    const isrc = (Array.isArray(full && full.isrcs) ? full.isrcs : []).find((x) => ISRC_OK.test(x));
    if (isrc) return { musicbrainz: r.id, isrc };
  }
  if (!near.length) near = await candidates(`${exact}${dur}`);
  return { musicbrainz: near.length ? near[0].id : '', isrc: '' };
}
async function handleSongIds(req, res, query) {
  if (!songCaller(req)) return send(res, 403, 'Forbidden');
  if (req.method !== 'GET') return send(res, 405, 'Method not allowed');
  const text = (k) => String(query.get(k) || '').trim().replace(/\s+/g, ' ').slice(0, 200);
  const song = { title: text('title'), artist: text('artist'), album: text('album'), kind: text('kind'), length: Math.max(0, Math.min(36e6, Number(query.get('length')) || 0)) };
  if (!song.title || !song.artist) return sendJson(res, 400, { error: 'short' });
  try {
    return sendJson(res, 200, await findSongIds(song));
  } catch (err) {
    return sendJson(res, err.kind === 'busy' ? 503 : 502, { error: err.kind === 'busy' || err.kind === 'network' ? err.kind : 'server' });
  }
}

// ---------- movies, series and games: TMDB and RAWG, passed through ----------
// Each person's own free keys (docs/mockups/library/plan.md): kept in KEYS_FILE, which the desktop app
// puts in its own settings folder, never in the memories folder, the timeline or a backup. The page
// only learns whether a key is set. Only the typed words (and the key) leave the computer.
// ALLMYLIFE_TITLES_API points both services at a stub for the tests (`<base>/tmdb/3/…`, `<base>/rawg/api/…`).
const TITLES_API = String(process.env.ALLMYLIFE_TITLES_API || '').replace(/\/+$/, '');
const TMDB_BASE = TITLES_API ? `${TITLES_API}/tmdb/3` : 'https://api.themoviedb.org/3';
const RAWG_BASE = TITLES_API ? `${TITLES_API}/rawg/api` : 'https://api.rawg.io/api';
const KEYS_FILE = process.env.ALLMYLIFE_KEYS_FILE ? path.resolve(process.env.ALLMYLIFE_KEYS_FILE) : path.join(DATA_DIR, 'search-keys.json');
const TITLES_PER_MINUTE = Number(process.env.ALLMYLIFE_TITLES_PER_MINUTE) || 40;
const TITLE_SERVICES = ['tmdb', 'rawg'];
const KEY_OK = /^[A-Za-z0-9._-]{16,1200}$/;
const titleStamps = [];
let keysCache = null;
async function readKeys() {
  if (keysCache) return keysCache;
  let k = {};
  try {
    k = JSON.parse(await fsp.readFile(KEYS_FILE, 'utf8'));
  } catch {
    /* none yet, or unreadable: no keys */
  }
  keysCache = Object.fromEntries(TITLE_SERVICES.filter((s) => k && typeof k[s] === 'string' && KEY_OK.test(k[s])).map((s) => [s, k[s]]));
  return keysCache;
}
async function writeKeys(keys) {
  await fsp.mkdir(path.dirname(KEYS_FILE), { recursive: true });
  await writeAtomic(KEYS_FILE, Buffer.from(JSON.stringify(keys)));
  keysCache = keys;
}
// Changes one service's key (an empty key removes it) in the keys as they are now, one change at a
// time: a save that waited on its service never puts back what another save changed meanwhile.
let keysQueue = Promise.resolve();
function changeKey(service, key) {
  const run = keysQueue.then(async () => {
    const next = { ...(await readKeys()) };
    if (key) next[service] = key;
    else delete next[service];
    await writeKeys(next);
    return next;
  });
  keysQueue = run.catch(() => {});
  return run;
}
// TMDB takes either its short API key (in the address) or its long read access token (a header).
function tmdbAsk(key, pathAndQuery) {
  const bearer = key.length > 60;
  const url = `${TMDB_BASE}${pathAndQuery}${bearer ? '' : `${pathAndQuery.includes('?') ? '&' : '?'}api_key=${encodeURIComponent(key)}`}`;
  return songFetch(url, 8000, bearer ? { Authorization: `Bearer ${key}` } : {});
}
const rawgAsk = (key, p, q = '') => songFetch(`${RAWG_BASE}${p}?key=${encodeURIComponent(key)}${q}`, 8000);
// A service's answer: its parsed JSON, or a failure kind (key refused, busy, unreachable, other).
async function titleCall(fn) {
  let r;
  try {
    r = await fn();
  } catch {
    return { fail: 'network' };
  }
  if (r.status === 401 || r.status === 403) return { fail: 'key' };
  if (r.status === 429 || r.status === 503) return { fail: 'busy' };
  if (!r.ok) return { fail: 'server' };
  try {
    return { data: JSON.parse(r.text) };
  } catch {
    return { fail: 'server' };
  }
}
const yearOf = (d) => (/^\d{4}/.test(String(d || '')) ? String(d).slice(0, 4) : '');
// The whole day something came out, for putting it on the timeline there: '2018-04-20', or '' when it isn't known.
const dayOf = (d) => (typeof d === 'string' && /^(1[89]|2[01])\d\d-\d\d-\d\d$/.test(d) && new Date(`${d}T00:00:00Z`).toJSON()?.startsWith(d) ? d : '');
const textField = (v, n = 200) => (typeof v === 'string' ? v.slice(0, n) : '');
const tmdbPoster = (p) => (typeof p === 'string' && /^\/[A-Za-z0-9_-]+\.(?:jpe?g|png)$/.test(p) ? `https://image.tmdb.org/t/p/w185${p}` : '');
// A movie's or series' wide picture (for the card of one added on its own).
const tmdbBackdrop = (p) => (typeof p === 'string' && /^\/[A-Za-z0-9_-]+\.(?:jpe?g|png)$/.test(p) ? `https://image.tmdb.org/t/p/w780${p}` : '');
// TMDB's overview, as the card's synopsis.
const CAST_MAX = 10; // main cast names kept with a movie or series, for search
const synopsisOf = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 1500) : '');
const rawgPicture = (u) => (typeof u === 'string' && /^https:\/\/media\.rawg\.io\/media\/[^\s"'<>]+$/.test(u) ? u.replace('/media/games/', '/media/crop/600/400/games/').replace('/media/screenshots/', '/media/crop/600/400/screenshots/') : '');
function tmdbResult(t) {
  if (!t || (t.media_type !== 'movie' && t.media_type !== 'tv') || !Number.isInteger(t.id)) return null;
  const movie = t.media_type === 'movie';
  const title = textField(movie ? t.title : t.name);
  if (!title) return null;
  const original = textField(movie ? t.original_title : t.original_name);
  return { kind: movie ? 'movie' : 'series', id: String(t.id), title, ...(original && original !== title ? { original } : {}), year: yearOf(movie ? t.release_date : t.first_air_date), released: dayOf(movie ? t.release_date : t.first_air_date), cover: tmdbPoster(t.poster_path), synopsis: synopsisOf(t.overview), backdrop: tmdbBackdrop(t.backdrop_path) };
}
function rawgResult(g) {
  if (!g || !Number.isInteger(g.id) || !textField(g.name)) return null;
  const platforms = (Array.isArray(g.platforms) ? g.platforms : []).map((p) => p && p.platform && textField(p.platform.name, 40)).filter(Boolean).slice(0, 12);
  return { kind: 'game', id: String(g.id), slug: /^[a-z0-9-]{1,120}$/.test(g.slug || '') ? g.slug : '', title: textField(g.name), year: yearOf(g.released), released: dayOf(g.released), platforms, cover: rawgPicture(g.background_image) };
}
// Room under AllMyLife's own limit for `n` more calls this minute (a search asks both services).
function titleRoom(n) {
  const now = Date.now();
  while (titleStamps.length && now - titleStamps[0] > 60000) titleStamps.shift();
  if (titleStamps.length + n > TITLES_PER_MINUTE) return 60000 - (now - titleStamps[0]) + 50;
  for (let i = 0; i < n; i++) titleStamps.push(now);
  return 0;
}
const tmdbLang = (l) => (/^[a-z]{2}(-[A-Z]{2})?$/.test(l || '') ? l : 'en-US');

async function handleTitleSearch(req, res, query) {
  if (!songCaller(req)) return send(res, 403, 'Forbidden');
  if (req.method !== 'GET') return send(res, 405, 'Method not allowed');
  const term = String(query.get('term') || '').trim().replace(/\s+/g, ' ').slice(0, 200);
  if (term.length < 2) return sendJson(res, 400, { error: 'short' });
  const keys = await readKeys();
  // `only` asks one service (the form's Movies, Series or Games tab), so a slow other one never holds it up.
  const want = TITLE_SERVICES.includes(query.get('only')) ? [query.get('only')] : TITLE_SERVICES;
  const asks = want.filter((s) => keys[s]);
  // `kind` with only=tmdb (the Movies or Series tab): TMDB's movie or TV search, so people and the
  // other kind never take the places; All asks its search of everything.
  const tmdbKind = want.length === 1 && want[0] === 'tmdb' && ['movie', 'tv'].includes(query.get('kind')) ? query.get('kind') : '';
  if (!asks.length) return sendJson(res, 200, { movies: [], series: [], games: [], missing: want, failed: {} });
  const wait = titleRoom(asks.length);
  if (wait) return sendJson(res, 429, { error: 'slow', retryIn: wait });
  const [tm, rg] = await Promise.all([
    asks.includes('tmdb') ? titleCall(() => tmdbAsk(keys.tmdb, `/search/${tmdbKind || 'multi'}?query=${encodeURIComponent(term)}&include_adult=false&page=1&language=${tmdbLang(query.get('lang'))}`)) : null,
    asks.includes('rawg') ? titleCall(() => rawgAsk(keys.rawg, '/games', `&page_size=6&search=${encodeURIComponent(term)}`)) : null,
  ]);
  const failed = {};
  const out = { movies: [], series: [], games: [] };
  if (tm && tm.fail) failed.tmdb = tm.fail;
  else if (tm) {
    // The movie and TV searches don't say what each result is: it is the kind that was asked for.
    const list = (Array.isArray(tm.data && tm.data.results) ? tm.data.results : []).map((t) => tmdbResult(tmdbKind && t && typeof t === 'object' ? { ...t, media_type: tmdbKind } : t)).filter(Boolean);
    out.movies = list.filter((x) => x.kind === 'movie').slice(0, 6);
    out.series = list.filter((x) => x.kind === 'series').slice(0, 6);
  }
  if (rg && rg.fail) failed.rawg = rg.fail;
  else if (rg) out.games = (Array.isArray(rg.data && rg.data.results) ? rg.data.results : []).map(rawgResult).filter(Boolean).slice(0, 6);
  return sendJson(res, 200, { ...out, missing: want.filter((s) => !keys[s]), failed });
}

// A movie's or series' details once it is picked: director or creators, length or seasons, last year,
// the synopsis, the wide picture, the main cast (for search only) and the day it came out (a series: its very
// first episode). A game's (kind=game): its release date, for one added before AllMyLife kept it.
async function handleTitleDetails(req, res, query) {
  if (!songCaller(req)) return send(res, 403, 'Forbidden');
  if (req.method !== 'GET') return send(res, 405, 'Method not allowed');
  const kind = query.get('kind');
  const id = String(query.get('id') || '');
  if (!['movie', 'series', 'game'].includes(kind) || !/^\d{1,12}$/.test(id)) return sendJson(res, 400, { error: 'short' });
  const keys = await readKeys();
  if (kind === 'game') {
    if (!keys.rawg) return sendJson(res, 200, { missing: ['rawg'] });
    if (titleRoom(1)) return sendJson(res, 429, { error: 'slow', retryIn: 60000 });
    const g = await titleCall(() => rawgAsk(keys.rawg, `/games/${id}`));
    if (g.fail) return sendJson(res, g.fail === 'busy' ? 503 : 502, { error: g.fail });
    return sendJson(res, 200, { released: dayOf(g.data && g.data.released) });
  }
  if (!keys.tmdb) return sendJson(res, 200, { missing: ['tmdb'] });
  // list=1: for a list of titles (listui.js), under its own limit and with the synopsis in the language asked for.
  const ofList = query.get('list') === '1';
  const wait = ofList ? listRoom('tmdb') : titleRoom(1) && 60000;
  if (wait) return sendJson(res, 429, { error: 'slow', retryIn: wait });
  const lang = ofList ? `&language=${tmdbLang(query.get('lang'))}` : '';
  const r = await titleCall(() => tmdbAsk(keys.tmdb, `${kind === 'movie' ? `/movie/${id}?append_to_response=credits` : `/tv/${id}?append_to_response=aggregate_credits`}${lang}`));
  if (r.fail) return sendJson(res, r.fail === 'busy' ? 503 : 502, { error: r.fail });
  const d = r.data || {};
  const names = (list, n) => (Array.isArray(list) ? list : []).map((p) => p && textField(p.name, 80)).filter(Boolean).slice(0, n);
  // The main cast (TMDB's billing order), kept for search only.
  const castOf = (c) => names([...(c && Array.isArray(c.cast) ? c.cast : [])].filter((p) => p && typeof p === 'object').sort((a, b) => (Number.isFinite(a.order) ? a.order : 999) - (Number.isFinite(b.order) ? b.order : 999)), CAST_MAX);
  if (kind === 'movie') {
    const crew = d.credits && Array.isArray(d.credits.crew) ? d.credits.crew : [];
    return sendJson(res, 200, {
      by: names(crew.filter((c) => c && c.job === 'Director'), 2).join(', '),
      length: Number.isInteger(d.runtime) && d.runtime > 0 && d.runtime < 2000 ? d.runtime : 0,
      imdb: /^tt\d{1,12}$/.test(d.imdb_id || '') ? d.imdb_id : '',
      synopsis: synopsisOf(d.overview),
      backdrop: tmdbBackdrop(d.backdrop_path),
      cast: castOf(d.credits),
      released: dayOf(d.release_date),
    });
  }
  return sendJson(res, 200, {
    by: names(d.created_by, 2).join(', '),
    seasons: Number.isInteger(d.number_of_seasons) && d.number_of_seasons > 0 && d.number_of_seasons < 1000 ? d.number_of_seasons : 0,
    endYear: d.in_production === false ? yearOf(d.last_air_date) : '',
    ongoing: d.in_production === true,
    synopsis: synopsisOf(d.overview),
    backdrop: tmdbBackdrop(d.backdrop_path),
    cast: castOf(d.aggregate_credits),
    released: dayOf(d.first_air_date),
  });
}

// GET: which keys are set (never the keys). PUT { service, key }: a key is tried once before it is
// kept (refused: 400 'key'; can't tell: 502 with the reason); an empty key removes it.
async function handleTitleKeys(req, res) {
  if (!songCaller(req)) return send(res, 403, 'Forbidden');
  const keys = await readKeys();
  if (req.method === 'GET') return sendJson(res, 200, Object.fromEntries(TITLE_SERVICES.map((s) => [s, !!keys[s]])));
  if (req.method !== 'PUT') return send(res, 405, 'Method not allowed');
  let body;
  try {
    body = JSON.parse((await readBody(req, 8192)).toString('utf8'));
  } catch {
    return sendJson(res, 400, { error: 'bad' });
  }
  const service = body && body.service;
  const key = String((body && body.key) || '').trim();
  if (!TITLE_SERVICES.includes(service)) return sendJson(res, 400, { error: 'bad' });
  if (key) {
    if (!KEY_OK.test(key)) return sendJson(res, 400, { error: 'key' });
    if (titleRoom(1)) return sendJson(res, 429, { error: 'slow', retryIn: 60000 });
    const r = await titleCall(() => (service === 'tmdb' ? tmdbAsk(key, '/configuration') : rawgAsk(key, '/platforms/lists/parents', '&page_size=1')));
    if (r.fail === 'key') return sendJson(res, 400, { error: 'key' });
    if (r.fail) return sendJson(res, r.fail === 'busy' ? 503 : 502, { error: r.fail });
  }
  let next;
  try {
    next = await changeKey(service, key);
  } catch {
    return sendJson(res, 500, { error: 'save' });
  }
  return sendJson(res, 200, Object.fromEntries(TITLE_SERVICES.map((s) => [s, !!next[s]])));
}

// A list of titles (listui.js) asks for hundreds in a row: its own limits, apart from the search box's.
// RAWG took 6 a second without trouble, TMDB 10 at once (19 Dec 2026).
const LIST_PER_MINUTE = { rawg: Number(process.env.ALLMYLIFE_LIST_PER_MINUTE) || 360, tmdb: Number(process.env.ALLMYLIFE_LIST_PER_MINUTE) || 1200 };
const listStamps = { rawg: [], tmdb: [] };
function listRoom(service) {
  const stamps = listStamps[service];
  const now = Date.now();
  while (stamps.length && now - stamps[0] > 60000) stamps.shift();
  if (stamps.length >= LIST_PER_MINUTE[service]) return 60000 - (now - stamps[0]) + 50;
  stamps.push(now);
  return 0;
}
const votes = (n) => (Number.isInteger(n) && n > 0 ? n : 0);
const listFail = (res, fail) => sendJson(res, fail === 'busy' ? 503 : 502, { error: fail });
// GET /api/titles/list?term= : what a service has by a title, with how many people know each (`added`), which
// tells a known one from its namesakes. RAWG's first 20 games (&precise=1), or with &kind=movie or series,
// TMDB's first 20 of that kind (&year=, &lang=). &hand=1: typed by hand, so under the search box's limit.
async function handleTitleList(req, res, query) {
  if (!songCaller(req)) return send(res, 403, 'Forbidden');
  if (req.method !== 'GET') return send(res, 405, 'Method not allowed');
  const term = String(query.get('term') || '').trim().replace(/\s+/g, ' ').slice(0, 200).replace(/\p{Surrogate}/gu, '');
  if (term.length < 1) return sendJson(res, 400, { error: 'short' });
  const kind = ['movie', 'series'].includes(query.get('kind')) ? query.get('kind') : '';
  const service = kind ? 'tmdb' : 'rawg';
  const keys = await readKeys();
  if (!keys[service]) return sendJson(res, 200, { missing: [service] });
  const wait = query.get('hand') === '1' ? titleRoom(1) : listRoom(service);
  if (wait) return sendJson(res, 429, { error: 'slow', retryIn: wait });
  const year = /^\d{4}$/.test(query.get('year') || '') ? query.get('year') : '';
  const r = await titleCall(() => (kind
    ? tmdbAsk(keys.tmdb, `/search/${kind === 'movie' ? 'movie' : 'tv'}?query=${encodeURIComponent(term)}&include_adult=false&page=1&language=${tmdbLang(query.get('lang'))}${year ? `&${kind === 'movie' ? 'primary_release_year' : 'first_air_date_year'}=${year}` : ''}`)
    : rawgAsk(keys.rawg, '/games', `&page_size=20&search=${encodeURIComponent(term)}${query.get('precise') === '1' ? '&search_precise=true' : ''}`)));
  if (r.fail) return listFail(res, r.fail);
  if (!Array.isArray(r.data && r.data.results)) return sendJson(res, 502, { error: 'server' });
  if (kind) return sendJson(res, 200, { titles: r.data.results.map((t) => listTitle(t, kind)).filter(Boolean).slice(0, 20) });
  const games = r.data.results.map((g) => {
    const x = rawgResult(g);
    return x && { ...x, added: votes(g.added) };
  }).filter(Boolean).slice(0, 20);
  return sendJson(res, 200, { games });
}
// A movie or series for a list: what tells it from the others. Its synopsis and the rest come with its details.
function listTitle(t, kind) {
  const x = tmdbResult(t && typeof t === 'object' ? { ...t, media_type: kind === 'movie' ? 'movie' : 'tv' } : null);
  return x && { kind, id: x.id, title: x.title, ...(x.original ? { original: x.original } : {}), year: x.year, released: x.released, cover: x.cover, added: votes(t.vote_count) };
}
// GET /api/titles/names?kind=&id= : a movie's or series' other names ("Marvel's Daredevil" is Daredevil too).
async function handleTitleNames(req, res, query) {
  if (!songCaller(req)) return send(res, 403, 'Forbidden');
  if (req.method !== 'GET') return send(res, 405, 'Method not allowed');
  const kind = query.get('kind');
  const id = String(query.get('id') || '');
  if ((kind !== 'movie' && kind !== 'series') || !/^\d{1,12}$/.test(id)) return sendJson(res, 400, { error: 'short' });
  const keys = await readKeys();
  if (!keys.tmdb) return sendJson(res, 200, { missing: ['tmdb'] });
  const wait = listRoom('tmdb');
  if (wait) return sendJson(res, 429, { error: 'slow', retryIn: wait });
  const r = await titleCall(() => tmdbAsk(keys.tmdb, `/${kind === 'movie' ? 'movie' : 'tv'}/${id}/alternative_titles`));
  if (r.fail) return listFail(res, r.fail);
  const list = r.data && (kind === 'movie' ? r.data.titles : r.data.results);
  if (!Array.isArray(list)) return sendJson(res, 502, { error: 'server' }); // no answer isn't "no other names"
  return sendJson(res, 200, { names: list.map((x) => x && textField(x.title)).filter(Boolean).slice(0, 200) });
}
// GET /api/titles/known?lang= : the best known movies (3,000) and series (2,000) and the top rated ones, for lines
// spelled wrong or typed as initials: TMDB finds nothing for those. About 300 questions and 10 to 15 s, the first
// time a list needs it; kept in memory for a day. A page that doesn't come is left out; several are a failure,
// so a lost connection never leaves a short list in use.
const KNOWN_PAGES = [['movie', 'discover', 150], ['movie', 'top', 25], ['series', 'discover', 100], ['series', 'top', 25]];
const KNOWN_KEEP = 24 * 3600 * 1000;
let knownTitles = null; // { key, lang, at, ready }
async function readKnown(key, lang) {
  const page = (kind, list, n) => {
    const of = kind === 'movie' ? 'movie' : 'tv';
    return titleCall(() => tmdbAsk(key, list === 'top' ? `/${of}/top_rated?language=${lang}&page=${n}` : `/discover/${of}?sort_by=vote_count.desc&include_adult=false&language=${lang}&page=${n}`));
  };
  const out = new Map();
  let fail = '';
  let missed = 0;
  const take = (kind, r) => {
    if (r.fail) {
      fail = r.fail;
      missed++;
    }
    for (const t of (r.data && Array.isArray(r.data.results) ? r.data.results : [])) {
      const x = listTitle(t, kind);
      if (x) out.set(`${kind}:${x.id}`, x);
    }
  };
  const jobs = [];
  await Promise.all(KNOWN_PAGES.map(async ([kind, list, most]) => {
    const r = await page(kind, list, 1);
    if (r.fail) missed += 5; // and all its other pages
    take(kind, r);
    const pages = Math.min(most, votes(r.data && r.data.total_pages));
    for (let n = 2; n <= pages; n++) jobs.push([kind, list, n]);
  }));
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (jobs.length && fail !== 'key' && missed <= 5) {
      const [kind, list, n] = jobs.shift();
      let r = await page(kind, list, n);
      if (r.fail) {
        await new Promise((x) => setTimeout(x, 1000));
        r = await page(kind, list, n);
      }
      take(kind, r);
    }
  }));
  if (!out.size || fail === 'key' || missed > 5) throw Object.assign(new Error('no known titles'), { fail: fail || 'server' });
  return [...out.values()];
}
async function handleTitleKnown(req, res, query) {
  if (!songCaller(req)) return send(res, 403, 'Forbidden');
  if (req.method !== 'GET') return send(res, 405, 'Method not allowed');
  const keys = await readKeys();
  if (!keys.tmdb) return sendJson(res, 200, { missing: ['tmdb'] });
  const lang = tmdbLang(query.get('lang'));
  if (!knownTitles || knownTitles.key !== keys.tmdb || knownTitles.lang !== lang || Date.now() - knownTitles.at > KNOWN_KEEP) {
    const mine = { key: keys.tmdb, lang, at: Date.now(), ready: readKnown(keys.tmdb, lang) };
    knownTitles = mine;
    mine.ready.catch(() => {
      if (knownTitles === mine) knownTitles = null; // asked again next time
    });
  }
  try {
    return sendJson(res, 200, { titles: await knownTitles.ready });
  } catch (err) {
    return listFail(res, err.fail || 'server');
  }
}

// GET/PUT/DELETE /api/list-import: the list of titles being looked up, as the page wrote it (the page checks
// it when it reads it back). Not part of the timeline, Undo or a backup.
// Every list has an id, and a revision that goes up with each save: a window that has fallen behind (the
// list was finished, thrown away or carried on in another one) gets 409 instead of bringing it back.
// The window that saved last (`by`) may be behind by its own save, when the answer to it got lost.
// PUT ?id=&rev=&by= (&start=1 for a new list) · DELETE ?id=&rev=&by= (its own list) or without an id (Start over: any list).
const LIST_MAX = 24 * 1024 * 1024; // 5,000 movies with their details are about 5 MB; the page leaves details out before this
// The file: { id, rev, by, list }, or the bare list (a file from before 2.9.0 was finished; its revision is 0).
let listNow; // { id, rev, by } of the file, null without one; undefined until read
let listIs = ''; // which file that was (thisFile): another AllMyLife with this folder open can have written its own since
const listsGone = new Set(); // ids deleted since the server started: a save still on its way doesn't bring one back
const NO_LIST = { id: '', rev: 0, by: '' }; // a damaged file: no list's own, so nothing goes over it until it is deleted (without an id)
async function listHeld() {
  const is = await listFile();
  if (listNow !== undefined && is === listIs) return listNow;
  listIs = is;
  listNow = undefined;
  try {
    const f = JSON.parse(await fsp.readFile(LIST_FILE, 'utf8'));
    listNow = typeof f.id === 'string' && f.id ? { id: f.id, rev: Number.isSafeInteger(f.rev) ? f.rev : 0, by: typeof f.by === 'string' ? f.by : '' } : NO_LIST;
  } catch (err) {
    if (err.code && err.code !== 'ENOENT') throw err;
    listNow = err.code ? null : NO_LIST;
  }
  return listNow;
}
const listFile = () => fsp.stat(LIST_FILE, { bigint: true }).then(thisFile, (err) => (err.code === 'ENOENT' ? '' : Promise.reject(err)));
async function handleListImport(req, res, query) {
  if (!fromThisMachine(req)) return send(res, 403, 'Forbidden');
  const id = String(query.get('id') || '');
  if (req.method === 'GET') {
    const read = queue.then(async () => {
      const held = await listHeld();
      return held && { rev: held.rev, damaged: held === NO_LIST, text: await fsp.readFile(LIST_FILE, 'utf8') };
    });
    queue = read.catch(() => {}); // a file that can't be read holds up nothing else
    const got = await read;
    if (got) {
      let f = null;
      try {
        f = JSON.parse(got.text);
      } catch {
        /* damaged: the page says so and offers to throw it away */
      }
      return sendJson(res, 200, { rev: got.rev, list: got.damaged ? null : f && (f.list || f) });
    }
    res.writeHead(204, { 'Cache-Control': 'no-store' });
    return res.end();
  }
  if (req.method !== 'PUT' && req.method !== 'DELETE') return send(res, 405, 'Method not allowed');
  if (frozen) return send(res, 503, 'AllMyLife is moving your memories to another folder');
  let buf = null;
  if (req.method === 'PUT') {
    if (!/^[\w-]{1,60}$/.test(id)) return send(res, 400, 'Which list?');
    if (!String(req.headers['content-type'] || '').includes('application/json')) return send(res, 415, 'Expected JSON');
    try {
      buf = await readBody(req, LIST_MAX);
    } catch (err) {
      return send(res, err.status || 400, err.message);
    }
    if (buf[0] !== 0x7b || buf[buf.length - 1] !== 0x7d) return send(res, 400, 'Not a list');
  }
  const rev = Math.max(0, Number(query.get('rev')) || 0);
  const by = String(query.get('by') || '').slice(0, 40);
  // (Another AllMyLife with this folder open waits meanwhile: from looking at the list to writing over it, this one has it to itself.)
  const job = queue.then(() => toItself(async () => {
    const held = await listHeld().catch((err) => {
      if (buf || id) throw err;
      return null; // Start over deletes a file it can't read too
    });
    const current = held && held.id === id && (held.rev === rev || (!!by && held.by === by));
    if (!buf) {
      if (id && held && !current) return false;
      await fsp.rm(LIST_FILE, { force: true });
      if (held) listsGone.add(held.id);
      if (id) listsGone.add(id);
      listNow = null;
      listIs = '';
      return true;
    }
    if (held ? !current : query.get('start') !== '1' || listsGone.has(id)) return false;
    const next = { id, rev: Math.max(rev, held ? held.rev : 0) + 1, by };
    await writeAtomic(LIST_FILE, Buffer.concat([Buffer.from(`${JSON.stringify(next).slice(0, -1)},"list":`), buf, Buffer.from('}')]));
    listNow = next;
    listIs = await listFile();
    return true;
  }));
  queue = job.catch(() => {});
  if (!(await job)) return send(res, 409, 'Another list, or a newer version of this one, is there');
  return sendJson(res, 200, { ok: true, rev: listNow ? listNow.rev : 0 });
}

let active = 0; // requests still being answered (the desktop app waits for these before quitting)
const server = http.createServer(async (req, res) => {
  if (!hasSecret(req)) return send(res, 403, 'Forbidden');
  // Photo and video requests only read, and a paused video keeps its request open for as long as
  // it stays paused, so they don't count: quitting and moving the folder never wait for them.
  // Song, movie and game searches wait on the internet, so they don't count either.
  const counted = !((req.method === 'GET' || req.method === 'HEAD') && (req.url.startsWith('/photos/') || req.url.startsWith('/pv/') || req.url.startsWith('/looks/') || /^\/api\/library\/doc\/[^/]+\/(view|picture)/.test(req.url) || req.url.startsWith('/api/songs/') || req.url.startsWith('/api/titles/')));
  if (counted) active++;
  try {
    const { pathname, searchParams } = new URL(req.url, 'http://localhost');
    if (pathname === '/api/data') await handleData(req, res, searchParams);
    else if (pathname === '/api/lost') await handleLost(req, res);
    else if (pathname === '/api/version') fromThisMachine(req) ? send(res, 200, JSON.stringify({ version: VERSION }), 'application/json; charset=utf-8') : send(res, 403, 'Forbidden');
    else if (pathname === '/api/where') await handleWhere(req, res);
    else if (pathname === '/api/whats-new') await handleWhatsNew(req, res, searchParams);
    else if (pathname === '/api/history') await handleHistory(req, res);
    else if (pathname === '/api/songs/search') await handleSongSearch(req, res, searchParams);
    else if (pathname === '/api/songs/ids') await handleSongIds(req, res, searchParams);
    else if (pathname === '/api/titles/search') await handleTitleSearch(req, res, searchParams);
    else if (pathname === '/api/titles/list') await handleTitleList(req, res, searchParams);
    else if (pathname === '/api/titles/names') await handleTitleNames(req, res, searchParams);
    else if (pathname === '/api/titles/known') await handleTitleKnown(req, res, searchParams);
    else if (pathname === '/api/list-import') await handleListImport(req, res, searchParams);
    else if (pathname === '/api/titles/details') await handleTitleDetails(req, res, searchParams);
    else if (pathname === '/api/titles/keys') await handleTitleKeys(req, res);
    else if (pathname === '/api/backup.zip') await handleBackup(req, res, searchParams);
    else if (pathname === '/api/restore-lacks') await handleRestoreLacks(req, res);
    else if (pathname.startsWith('/api/restore-file/')) await handleRestoreFile(req, res, pathname.slice(18), new URL(req.url, 'http://localhost').searchParams);
    else if (pathname.startsWith('/api/restore/')) await handleRestore(req, res, pathname.slice(13));
    else if (pathname === '/api/library' || pathname.startsWith('/api/library/')) await handleLibrary(req, res, pathname.slice(12), searchParams);
    else if (pathname.startsWith('/api/photos/')) await handlePhotoUpload(req, res, pathname.slice(12));
    else if (pathname.startsWith('/api/videos/')) await handleVideoUpload(req, res, pathname.slice(12));
    else if (importRoot && (pathname === '/api/import-src/list' || pathname === '/api/import-src/file')) await handleImportSource(req, res, pathname, searchParams);
    else if (pathname.startsWith('/photos/')) await handlePhoto(req, res, pathname.slice(8));
    else if (pathname.startsWith('/pv/') || pathname.startsWith('/looks/')) await handleImported(req, res, pathname);
    else await handleStatic(req, res, pathname);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) send(res, 500, 'Server error');
    else res.end();
  } finally {
    if (counted) active--;
  }
});

/*
 * Used by the desktop app (electron/main.cjs): start on the first free port from
 * `port` upwards and resolve with the port actually used. needs: the secret every request must carry (hasSecret).
 */
async function start(port = PORT, tries = 10, needs = null) {
  secret = needs;
  clearCopies();
  await openLibrary();
  await imports.open();
  settleSoon();
  return new Promise((resolve, reject) => {
    const attempt = (p, left) => {
      setPort(p);
      const onError = (err) => {
        server.off('listening', onListening);
        if (err.code === 'EADDRINUSE' && left > 1) attempt(p + 1, left - 1);
        else reject(err);
      };
      const onListening = () => {
        server.off('error', onError);
        resolve(p);
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(p, HOST);
    };
    attempt(port, tries);
  });
}

// Resolves once every save has reached the disk and no request is in flight (max `ms`).
async function whenIdle(ms = 5000) {
  const until = Date.now() + ms;
  for (;;) {
    await queue;
    if ((active === 0 && library.idle() && imports.idle()) || Date.now() > until) return;
    await new Promise((r) => setTimeout(r, 50));
  }
}

// Closing: the library lets go of its lock (the desktop app calls this after whenIdle, before quitting).
const closeLibrary = () => imports.close().then(() => library.close());

module.exports = { changesSince, start, whenIdle, freeze, saveBackup, offerFile, tidyPhotos, emptyDeleted, deleteUnused, closeLibrary, library, imports, setSongCountry, SECRET_COOKIE, DATA_DIR };

if (require.main === module) runFromCommandLine();

async function runFromCommandLine() {
  const importDir = process.env.ALLMYLIFE_IMPORT_DIR;
  if (importDir) {
    try {
      const dir = path.resolve(importDir);
      // .native, like fsp.realpath for each file: both give the spelling on disk.
      if (fs.statSync(dir).isDirectory()) importRoot = { dir, real: fs.realpathSync.native(dir) };
    } catch {}
    if (!importRoot) console.error(`  ALLMYLIFE_IMPORT_DIR is not a folder, so the import source is off: ${importDir}`);
  }

  function openBrowser() {
    const url = `http://localhost:${PORT}/`;
    const cmd =
      process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
    exec(cmd, () => {});
  }

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.log(`\n  AllMyLife is already running at http://localhost:${PORT}/\n`);
      if (OPEN_BROWSER) openBrowser();
      setTimeout(() => process.exit(0), 1500);
    } else {
      console.error(err);
      process.exit(1);
    }
  });

  // Importing needs the desktop app; the tests run its process as an ordinary Node one.
  if (TEST_HOOKS) imports.setHost(require('./lib/import-host.cjs').forTests());
  // Files that a move was putting in this folder when AllMyLife stopped: all in, or all out again, before anything is opened here.
  try {
    const { settle } = require('./electron/storage.cjs');
    if (settle) await settle(DATA_DIR);
  } catch (err) {
    console.error(`\n  AllMyLife can’t start now. ${err.message}\n  Close any other AllMyLife that is open, then start it again.\n`);
    process.exit(1);
  }
  clearCopies();
  openLibrary().then(async (lib) => (await imports.open(), settleSoon(), lib)).then((lib) => server.listen(PORT, HOST, () => {
    console.log('');
    console.log('  AllMyLife is running');
    if (lib !== 'on') console.log(`  Library: ${lib}`);
    console.log(`  Open:   http://localhost:${PORT}/`);
    console.log(`  Saving: ${DATA_FILE}`);
    console.log(`  Photos: ${PHOTO_DIR}`);
    if (importRoot) console.log(`  Import source (read-only): ${importRoot.dir}`);
    console.log('');
    console.log('  Keep this window open while you use AllMyLife. Close it to stop.');
    console.log('');
    if (OPEN_BROWSER) openBrowser();
  }));

  function shutdown() {
    queue.finally(closeLibrary).finally(() => process.exit(0));
  }
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
