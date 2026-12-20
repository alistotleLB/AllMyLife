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

function send(res, status, body, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, {
    'Content-Type': type,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function localDay() {
  const d = new Date();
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
async function writeAtomic(file, data, wantStat = false) {
  const tmp = tmpName(file);
  await fsp.writeFile(tmp, data);
  const st = wantStat ? await fsp.stat(tmp).catch(() => null) : null;
  await swapIn(tmp, file);
  return st;
}
// Moves a finished temp file over `file`; on failure the temp file is removed.
async function swapIn(tmp, file) {
  for (let i = 0; ; i++) {
    try {
      return await fsp.rename(tmp, file);
    } catch (err) {
      if (i >= 8 || !['EPERM', 'EACCES', 'EBUSY'].includes(err.code)) {
        await fsp.rm(tmp, { force: true }).catch(() => {});
        throw err;
      }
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
    // Names need only the plain letters and digits, and whether the file is whole JSON doesn't depend on
    // how its other characters read, so they are looked for in the quicker one-byte reading.
    text = bytes.toString(job.kind === 'names' ? 'latin1' : 'utf8');
  } catch (err) {
    out.missing = err.code === 'ENOENT';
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
  if (job.kind === 'timeline') {
    out.ok = Array.isArray(v.layers) && Array.isArray(v.events);
    out.stamp = String(v.updatedAt ?? '');
  } else if (job.kind === 'history') {
    out.ok = Array.isArray(v.past) && Array.isArray(v.future);
    out.stamp = String(v.stamp);
  } else if (job.kind === 'names') {
    // Every photo or video file name the text holds, as the part before its first dot (a picture and its
    // thumbnail, a video and its still share it). One pass, however many files are being looked for.
    // Found from each ending (".jpg", ".thumb.jpg"…) back over the letters and digits before it: a name is
    // 6 to 40 of them with none just before (much quicker than one pattern for the whole name).
    out.ok = true;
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
  }
  return out;
}
const CHECK_CODE = `const { parentPort } = require('worker_threads');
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
let onDisk = null; // { stamp, mtimeMs, size }
async function currentStamp() {
  let st;
  try {
    st = await fsp.stat(DATA_FILE);
  } catch {
    return null;
  }
  if (onDisk && onDisk.mtimeMs === st.mtimeMs && onDisk.size === st.size) return onDisk.stamp;
  const r = await check({ kind: 'timeline', file: DATA_FILE });
  if (r.stamp === undefined) return null; // not JSON, or not an object: nothing to compare with
  onDisk = { stamp: r.stamp, mtimeMs: st.mtimeMs, size: st.size };
  return r.stamp;
}

async function pruneBackups() {
  const names = (await fsp.readdir(BACKUP_DIR))
    .filter((n) => /^allmylife-\d{4}-\d{2}-\d{2}\.json$/.test(n))
    .sort();
  for (const n of names.slice(0, Math.max(0, names.length - KEEP_BACKUPS))) {
    await fsp.rm(path.join(BACKUP_DIR, n), { force: true });
  }
}

// While the desktop app moves the memories folder, saves and photo uploads are refused.
let frozen = false;
function freeze(on) {
  frozen = !!on;
}

// Saves are queued so two requests can never interleave their writes.
let queue = Promise.resolve();
// bases: the versions this window last saw (usually one). If the file on disk is none of them,
// another window saved since, so the save is refused instead of overwriting.
// buf: the timeline as the page sent it (already checked), stamp: its updatedAt.
function save(buf, stamp, bases, force) {
  const job = queue.then(async () => {
    if (!force && bases.length) {
      const current = await currentStamp();
      if (current !== null && !bases.includes(current)) return 'conflict';
    }
    await fsp.mkdir(BACKUP_DIR, { recursive: true });
    const st = await writeAtomic(DATA_FILE, buf, true);
    onDisk = st ? { stamp, mtimeMs: st.mtimeMs, size: st.size } : null;
    // The timeline is saved. The daily copy is a bonus: if it fails, the save still counts
    // (otherwise the page would retry and trip over its own save as "another window").
    try {
      await writeAtomic(path.join(BACKUP_DIR, `allmylife-${localDay()}.json`), buf);
      await pruneBackups();
    } catch (err) {
      console.error(`  Daily copy not saved: ${err.message}`);
    }
    return 'ok';
  });
  queue = job.catch(() => {});
  return job;
}

async function handleData(req, res, query) {
  if (!fromThisMachine(req)) return send(res, 403, 'Forbidden');

  if (req.method === 'GET') {
    try {
      return send(res, 200, await fsp.readFile(DATA_FILE), MIME['.json']); // the bytes as they are
    } catch (err) {
      if (err.code === 'ENOENT') {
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
    const force = req.headers['x-allmylife-force'] === '1';
    const result = await save(checked.buf, checked.stamp, bases, force);
    if (result === 'conflict') return send(res, 409, 'Changed in another window');
    return send(res, 200, JSON.stringify({ ok: true, savedAt: new Date().toISOString() }), MIME['.json']);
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
  const job = queue.then(async () => {
    const current = await currentStamp();
    if (current === null || current !== checked.stamp) return 'conflict';
    await writeAtomic(HISTORY_FILE, checked.buf);
    return 'ok';
  });
  queue = job.catch(() => {});
  if ((await job) === 'conflict') return send(res, 409, 'The timeline has changed since');
  return send(res, 200, JSON.stringify({ ok: true }), MIME['.json']);
}

// PUT /api/photos/<name> stores one photo (or its thumbnail) in data/photos.
async function handlePhotoUpload(req, res, name) {
  if (!fromThisMachine(req)) return send(res, 403, 'Forbidden');
  if (frozen) return send(res, 503, 'AllMyLife is moving your memories to another folder');
  if (req.method !== 'PUT') return send(res, 405, 'Method not allowed');
  if (!PHOTO_NAME.test(name)) return send(res, 400, 'Bad photo name');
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
    await writeAtomic(path.join(PHOTO_DIR, name), body);
  } catch (err) {
    if (err.code === 'ENOSPC') return send(res, 507, 'The disk is full'); // stops an import, like a video's
    throw err;
  }
  return send(res, 200, JSON.stringify({ ok: true, file: name }), MIME['.json']);
}

// PUT /api/videos/<name> stores one video in data/photos. A video can be up to 2 GB, so the body
// goes straight to disk as it arrives and is never held in memory (readBody would hold all of it).
async function handleVideoUpload(req, res, name) {
  // A refusal is sent once the rest of the body has been read and thrown away: a browser that is
  // still sending when the connection closes sees no answer at all (status 0), and the page could
  // not tell "the disk is full" or "moving" from a crash. A body far bigger than announced, or one
  // that takes too long, gets its connection closed instead.
  // Settles once the answer is sent, so the request still counts as active until then.
  const refuse = (status, msg) =>
    new Promise((resolve) => {
      if (res.headersSent || res.destroyed) return resolve();
      if (req.readableEnded || req.destroyed) return resolve(send(res, status, msg));
      const limit = Math.min(Number(req.headers['content-length']) || 0, MAX_VIDEO) + 1024 * 1024;
      let got = 0;
      const finish = (close) => {
        clearTimeout(timer);
        req.off('data', onData);
        req.off('end', onEnd);
        req.off('close', onClose);
        if (!res.headersSent && !res.destroyed) {
          if (close) res.setHeader('Connection', 'close');
          send(res, status, msg);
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
  if (!fromThisMachine(req)) return refuse(403, 'Forbidden');
  if (frozen) return refuse(503, 'AllMyLife is moving your memories to another folder');
  if (req.method !== 'PUT') return refuse(405, 'Method not allowed');
  if (!VIDEO_NAME.test(name)) return refuse(400, 'Bad video name');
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
    await swapIn(tmp, file); // names are content hashes, so replacing a file of that name changes nothing
  } catch (err) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    if (err.code === 'ENOSPC') return refuse(507, 'The disk is full');
    if (err.status) return refuse(err.status, err.message);
    console.error(err);
    return refuse(500, 'Server error');
  }
  return send(res, 200, JSON.stringify({ ok: true, file: name, size }), MIME['.json']);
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
function receiveVideo(req, tmp, size, name) {
  const need = name.endsWith('.webm') ? 4 : 8;
  return new Promise((resolve, reject) => {
    // The connection may have gone while the folder was being made: its 'close' has then been
    // missed, and waiting for 'end' would wait forever.
    if (req.destroyed) return reject(httpError(400, 'The upload stopped early'));
    const out = fs.createWriteStream(tmp);
    const closed = new Promise((r) => out.once('close', r));
    let got = 0;
    let head = []; // the first chunks, held back until the first bytes have been checked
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
      if (frozen) return fail(httpError(503, 'AllMyLife is moving your memories to another folder'));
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
const README_TXT = (day) =>
  `AllMyLife backup — ${day}\r\n\r\n` +
  'This file holds your whole timeline (allmylife.json) and all your photos and videos (the photos folder).\r\n\r\n' +
  'To restore it: in AllMyLife, open ⋯ → Settings, click Restore from backup… and choose this .zip file.\r\n';

// The photo and video files the timeline still uses (with thumbnails and video posters), or null
// when the timeline can't be read (then every one goes into the backup, to be safe). Files of
// deleted memories stay on disk, so Undo can bring them back, but they never go into a backup.
function mediaInUse(json) {
  let data;
  try {
    data = JSON.parse(json.toString('utf8'));
  } catch {
    return null;
  }
  if (!data || !Array.isArray(data.events)) return null;
  const used = new Set();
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
  // A person's profile picture and header photo (2.3.0).
  for (const p of Array.isArray(data.people) ? data.people : []) {
    for (const ph of [p && p.photo, p && p.cover]) {
      if (ph && typeof ph.file === 'string') used.add(ph.file);
      if (ph && typeof ph.thumb === 'string') used.add(ph.thumb);
    }
  }
  return used;
}

// Photos and videos no memory uses any more: copied by an import that was cancelled or undone, or
// chosen in a form that was never saved. Removed when AllMyLife starts, before any page can upload or
// reuse a file, so nothing is half-way. A file goes only when it is over a week old (an import tried
// again within the week reuses it) and neither the timeline, the Undo history nor any daily copy of
// the timeline names it, so Redo and restoring a daily copy always find their pictures. Anything
// unsure (a file that can't be read or isn't whole) leaves every file where it is.
const TIDY_AGE = 7 * 24 * 3600 * 1000;
async function tidyPhotos(now = Date.now()) {
  const out = { removed: 0, bytes: 0 };
  let names;
  try {
    names = await fsp.readdir(PHOTO_DIR);
  } catch {
    return out; // no photos folder yet
  }
  let old = [];
  // Many at a time: one by one, 20,000 files take about half a second on Windows, at every start.
  const media = names.filter((n) => PHOTO_NAME.test(n) || VIDEO_NAME.test(n));
  for (let i = 0; i < media.length; i += 64) {
    await Promise.all(media.slice(i, i + 64).map(async (n) => {
      try {
        const st = await fsp.stat(path.join(PHOTO_DIR, n));
        // A picture and its thumbnail, or a video and its still, share the part before the first dot.
        if (st.isFile() && now - st.mtimeMs > TIDY_AGE) old.push({ n, id: n.split('.')[0], size: st.size });
      } catch {}
    }));
  }
  if (!old.length) return out;
  // Which of them a file names (in the worker, one pass per file). Any file that can't be read, or
  // isn't a whole JSON file, stops it all. A file missing is fine only for the Undo history.
  const drop = async (file, mayBeMissing) => {
    const r = await check({ kind: 'names', file });
    if (r.missing && mayBeMissing) return;
    if (!r.ok) throw new Error(`${path.basename(file)} can't be read`);
    const named = new Set(r.ids);
    old = old.filter((f) => !named.has(f.id));
  };
  await drop(DATA_FILE, false);
  await drop(HISTORY_FILE, true);
  if (!old.length) return out;
  let copies = [];
  try {
    copies = (await fsp.readdir(BACKUP_DIR)).filter((n) => /\.json$/i.test(n));
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  // One at a time: 30 daily copies of a large timeline can be a few hundred MB together.
  for (const n of copies) {
    if (!old.length) return out;
    await drop(path.join(BACKUP_DIR, n), false);
  }
  for (const f of old) {
    try {
      await fsp.rm(path.join(PHOTO_DIR, f.n));
      out.removed++;
      out.bytes += f.size;
    } catch {}
  }
  return out;
}
// Never stops AllMyLife from starting: a clean-up that fails just leaves the files.
const tidyAtStart = () => tidyPhotos().catch(() => ({ removed: 0, bytes: 0 }));

async function backupContents() {
  const json = await fsp.readFile(DATA_FILE);
  const used = mediaInUse(json);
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
  const sizes = new Map(); // writeZip streams the big ones with these sizes
  for (const n of names) {
    const size = (await fsp.stat(path.join(PHOTO_DIR, n))).size;
    sizes.set(n, size);
    bytes += size + 100;
  }
  const photos = names.filter((n) => PHOTO_NAME.test(n) && !n.includes('.thumb.')).length;
  const videos = names.filter((n) => VIDEO_NAME.test(n)).length;
  return { json, names, sizes, bytes, photos, videos };
}

async function handleBackup(req, res, query) {
  if (!fromThisMachine(req)) return send(res, 403, 'Forbidden');
  if (req.method !== 'GET') return send(res, 405, 'Method not allowed');
  await queue.catch(() => {}); // let a save that's under way finish first
  let c;
  try {
    c = await backupContents();
  } catch (err) {
    if (err.code === 'ENOENT') return send(res, 404, 'Nothing has been saved yet');
    throw err;
  }
  if (query.has('check')) return send(res, 200, JSON.stringify({ ok: true, photos: c.photos, videos: c.videos, bytes: c.bytes }), MIME['.json']);

  const day = localDay();
  const now = new Date();
  const time = `${String(now.getHours()).padStart(2, '0')}.${String(now.getMinutes()).padStart(2, '0')}`; // a dot: Windows file names can't hold a colon
  res.writeHead(200, {
    'Content-Type': 'application/zip',
    'Content-Disposition': `attachment; filename="AllMyLife backup ${day} ${time}.zip"`, // with the time: a second backup that day gets its own name
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  let closed = false;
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
    res.end();
  } catch (err) {
    console.error(`  Backup stopped: ${err.message}`);
    res.destroy();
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
  // A big file (a video) goes in two passes so it is never whole in memory: first its checksum,
  // which the header needs before the bytes, then the header and the bytes. Stored, not compressed.
  const addBigFile = async (name, file, size) => {
    const changed = () => new Error(`${path.basename(file)} changed while it was being backed up`);
    const pieces = () => fs.createReadStream(file, { highWaterMark: 1024 * 1024 });
    let crc = 0;
    let seen = 0;
    for await (const chunk of pieces()) {
      crc = crc32(chunk, crc);
      seen += chunk.length;
    }
    if (seen !== size) throw changed();
    await addEntry(name, crc, size, size, 0, async () => {
      let sent = 0;
      for await (const chunk of pieces()) {
        if ((sent += chunk.length) > size) throw changed();
        await write(chunk);
      }
      if (sent !== size) throw changed();
    });
  };
  {
    await addFile('allmylife.json', c.json, true);
    await addFile('README.txt', Buffer.from(README_TXT(day), 'utf8'), true);
    // Photos and videos are already compressed, so they are stored as they are.
    const ahead = new Map(); // name -> its bytes, being read
    let aheadBytes = 0;
    let next = 0;
    const readAhead = () => {
      while (next < c.names.length && (!ahead.size || (ahead.size < READ_AHEAD && aheadBytes < READ_AHEAD_BYTES))) {
        const n = c.names[next++];
        if (c.sizes.get(n) > STREAM_OVER) continue;
        const bytes = fsp.readFile(path.join(PHOTO_DIR, n));
        bytes.catch(() => {}); // a failed read stops the backup at its turn, below
        ahead.set(n, bytes);
        aheadBytes += c.sizes.get(n);
      }
    };
    for (const n of c.names) {
      const size = c.sizes.get(n);
      if (size > STREAM_OVER) {
        await addBigFile(`photos/${n}`, path.join(PHOTO_DIR, n), size);
        continue;
      }
      readAhead();
      const data = await ahead.get(n);
      ahead.delete(n);
      aheadBytes -= size;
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
// Fails with code 'ENOENT' when nothing has been saved yet.
async function saveBackup(file) {
  await queue.catch(() => {});
  const c = await backupContents();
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

// Opens a regular file for reading: { fh, size }, or null when it is missing or not a file.
async function openFile(file) {
  let fh;
  try {
    fh = await fsp.open(file, 'r');
    const st = await fh.stat();
    if (st.isFile()) return { fh, size: st.size };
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
// seek and Your photos can read a photo's EXIF from its first bytes, and never whole in memory.
async function handleRanged(req, res, name) {
  const f = await openFile(path.join(PHOTO_DIR, name));
  if (!f) return send(res, 404, 'Not found');
  const headers = {
    'Content-Type': MIME[path.extname(name).toLowerCase()] || 'application/octet-stream',
    'Cache-Control': 'private, max-age=31536000, immutable', // names never change
    'X-Content-Type-Options': 'nosniff',
    'Accept-Ranges': 'bytes',
  };
  if (req.headers.range === undefined) return sendFile(req, res, f, 200, headers);
  const r = parseRange(req.headers.range, f.size);
  if (r) return sendFile(req, res, f, 206, { ...headers, 'Content-Range': `bytes ${r.start}-${r.end}/${f.size}` }, r.start, r.end);
  await f.fh.close().catch(() => {});
  res.writeHead(416, { 'Content-Range': `bytes */${f.size}`, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Length': 0 });
  res.end();
}

// GET /photos/<name>
async function handlePhoto(req, res, name) {
  if (!fromThisMachine(req)) return send(res, 403, 'Forbidden');
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
  if (VIDEO_NAME.test(name)) return handleRanged(req, res, name);
  if (!PHOTO_NAME.test(name)) return send(res, 404, 'Not found');
  if (req.headers.range !== undefined) return handleRanged(req, res, name);
  let body;
  try {
    body = await fsp.readFile(path.join(PHOTO_DIR, name));
  } catch {
    return send(res, 404, 'Not found');
  }
  res.writeHead(200, {
    'Content-Type': MIME[path.extname(name).toLowerCase()] || 'application/octet-stream',
    'Cache-Control': 'private, max-age=31536000, immutable', // names never change
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(req.method === 'HEAD' ? undefined : body);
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
// Replace, POST /api/restore/<token>/media puts its photos and videos back. Only a file offered
// here can be read, and the token is random and lasts half an hour.
const RESTORE_FOR = 30 * 60000;
const offered = new Map(); // token -> { file, until }
function offerFile(file) {
  const token = crypto.randomBytes(24).toString('hex');
  offered.set(token, { file, until: Date.now() + RESTORE_FOR });
  setTimeout(() => offered.delete(token), RESTORE_FOR + 1000).unref();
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
  const locAt = size - tailLen + eocd - 20;
  if (locAt >= 0) {
    const loc = await read(locAt, 20);
    if (loc.readUInt32LE(0) === 0x07064b50) {
      const rec = await read(Number(loc.readBigUInt64LE(8)), 56);
      if (rec.readUInt32LE(0) !== 0x06064b50) throw zipFault('the zip file is damaged');
      count = Number(rec.readBigUInt64LE(32));
      cdSize = Number(rec.readBigUInt64LE(40));
      cdOff = Number(rec.readBigUInt64LE(48));
    }
  }
  const cd = await read(cdOff, cdSize);
  const entries = [];
  let p = 0;
  for (let i = 0; i < count && p + 46 <= cd.length; i++) {
    if (cd.readUInt32LE(p) !== 0x02014b50) throw zipFault('the zip file is damaged');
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
  await swapIn(tmp, file);
}

// The backup's timeline and its photos and videos: { zip, entries, media, photos, videos }.
// A .json file is a timeline on its own.
async function openRestore(file) {
  const fh = await fsp.open(file, 'r');
  try {
    const { size } = await fh.stat();
    const head = Buffer.alloc(4);
    await fh.read(head, 0, 4, 0);
    if (head.readUInt32LE(0) !== 0x04034b50 && !/\.zip$/i.test(file)) {
      if (size > 512 * 1024 * 1024) throw zipFault('it’s too big to be a timeline');
      return { json: await fh.readFile(), media: [], photos: 0, videos: 0 };
    }
    const entries = await zipIndex(fh, size);
    // Backups saved before the app was renamed (LifeLine, up to 1.15.0) hold lifeline.json instead.
    const timelineIn = (re) => entries.find((x) => re.test(x.name) && !/(^|\/)backups\//i.test(x.name));
    const je = timelineIn(/(^|\/)allmylife\.json$/i) || timelineIn(/(^|\/)lifeline\.json$/i);
    if (!je) throw zipFault('there’s no timeline inside it');
    if (je.usize > 512 * 1024 * 1024) throw zipFault('its timeline is too big to read');
    const json = await zipRead(fh, je);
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
    return { json, media, photos, videos };
  } finally {
    await fh.close().catch(() => {});
  }
}

// GET /api/restore/<token>/timeline -> { photos, videos, files, timeline }
// POST /api/restore/<token>/media -> one line of JSON per step: { done, total }, then
// { done, total, failed, end: true }, or { error } when it had to stop (a full disk, say).
async function handleRestore(req, res, rest) {
  if (!fromThisMachine(req)) return send(res, 403, 'Forbidden');
  const [token, what] = rest.split('/');
  const o = offered.get(token);
  if (!o || o.until < Date.now()) return send(res, 404, 'Not found');
  if (what === 'timeline') {
    if (req.method !== 'GET') return send(res, 405, 'Method not allowed');
    let r;
    try {
      r = await openRestore(o.file);
      JSON.parse(r.json.toString('utf8'));
    } catch (err) {
      if (err.status) return send(res, err.status, err.message);
      if (err instanceof SyntaxError) return send(res, 422, 'its timeline is damaged');
      if (err.code === 'ENOENT' || err.code === 'EACCES' || err.code === 'EPERM') return send(res, 422, 'AllMyLife couldn’t read it');
      throw err;
    }
    const head = Buffer.from(`{"photos":${r.photos},"videos":${r.videos},"files":${r.media.length},"timeline":`);
    return send(res, 200, Buffer.concat([head, r.json, Buffer.from('}')]), MIME['.json']);
  }
  if (what !== 'media') return send(res, 404, 'Not found');
  if (req.method !== 'POST') return send(res, 405, 'Method not allowed');
  if (frozen) return send(res, 503, 'AllMyLife is moving your memories to another folder');
  offered.delete(token); // the photos are put back once
  let r;
  try {
    r = await openRestore(o.file);
  } catch (err) {
    if (err.status) return send(res, err.status, err.message);
    return send(res, 422, 'AllMyLife couldn’t read it');
  }
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  let gone = false;
  res.on('close', () => (gone = true));
  const total = r.media.length;
  let done = 0;
  let failed = 0;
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
        const dest = path.join(PHOTO_DIR, e.file);
        try {
          const st = await fsp.stat(dest).catch(() => null);
          if (!(st && st.isFile() && st.size > 0)) {
            if (frozen) throw Object.assign(new Error('AllMyLife is moving your memories to another folder'), { stops: true });
            if (e.csize > STREAM_OVER) await zipCopy(dest, e, o.file, await zipDataAt(fh, e));
            else await writeAtomic(dest, await zipRead(fh, e));
          }
        } catch (err) {
          if (err.code === 'ENOSPC') stop = 'The disk is full';
          else if (err.stops) stop = err.message;
          else failed++;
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
  if (stop) say({ error: stop, done, total, failed });
  else say({ done, total, failed, end: true });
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
const listsGone = new Set(); // ids deleted since the server started: a save still on its way doesn't bring one back
const NO_LIST = { id: '', rev: 0, by: '' }; // a damaged file: no list's own, so nothing goes over it until it is deleted (without an id)
async function listHeld() {
  if (listNow !== undefined) return listNow;
  try {
    const f = JSON.parse(await fsp.readFile(LIST_FILE, 'utf8'));
    listNow = typeof f.id === 'string' && f.id ? { id: f.id, rev: Number.isSafeInteger(f.rev) ? f.rev : 0, by: typeof f.by === 'string' ? f.by : '' } : NO_LIST;
  } catch (err) {
    if (err.code && err.code !== 'ENOENT') throw err;
    listNow = err.code ? null : NO_LIST;
  }
  return listNow;
}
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
  const job = queue.then(async () => {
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
      return true;
    }
    if (held ? !current : query.get('start') !== '1' || listsGone.has(id)) return false;
    const next = { id, rev: Math.max(rev, held ? held.rev : 0) + 1, by };
    await writeAtomic(LIST_FILE, Buffer.concat([Buffer.from(`${JSON.stringify(next).slice(0, -1)},"list":`), buf, Buffer.from('}')]));
    listNow = next;
    return true;
  });
  queue = job.catch(() => {});
  if (!(await job)) return send(res, 409, 'Another list, or a newer version of this one, is there');
  return sendJson(res, 200, { ok: true, rev: listNow ? listNow.rev : 0 });
}

let active = 0; // requests still being answered (the desktop app waits for these before quitting)
const server = http.createServer(async (req, res) => {
  // Photo and video requests only read, and a paused video keeps its request open for as long as
  // it stays paused, so they don't count: quitting and moving the folder never wait for them.
  // Song, movie and game searches wait on the internet, so they don't count either.
  const counted = !((req.method === 'GET' || req.method === 'HEAD') && (req.url.startsWith('/photos/') || req.url.startsWith('/api/songs/') || req.url.startsWith('/api/titles/')));
  if (counted) active++;
  try {
    const { pathname, searchParams } = new URL(req.url, 'http://localhost');
    if (pathname === '/api/data') await handleData(req, res, searchParams);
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
    else if (pathname.startsWith('/api/restore/')) await handleRestore(req, res, pathname.slice(13));
    else if (pathname.startsWith('/api/photos/')) await handlePhotoUpload(req, res, pathname.slice(12));
    else if (pathname.startsWith('/api/videos/')) await handleVideoUpload(req, res, pathname.slice(12));
    else if (importRoot && (pathname === '/api/import-src/list' || pathname === '/api/import-src/file')) await handleImportSource(req, res, pathname, searchParams);
    else if (pathname.startsWith('/photos/')) await handlePhoto(req, res, pathname.slice(8));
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
 * `port` upwards and resolve with the port actually used.
 */
async function start(port = PORT, tries = 10) {
  await tidyAtStart();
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
    if (active === 0 || Date.now() > until) return;
    await new Promise((r) => setTimeout(r, 50));
  }
}

module.exports = { changesSince, start, whenIdle, freeze, saveBackup, offerFile, tidyPhotos, setSongCountry, DATA_DIR };

if (require.main === module) runFromCommandLine();

function runFromCommandLine() {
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

  tidyAtStart().then((tidy) => server.listen(PORT, HOST, () => {
    console.log('');
    console.log('  AllMyLife is running');
    if (tidy.removed) console.log(`  Removed ${tidy.removed} unused photos and videos (${Math.round(tidy.bytes / 1048576)} MB)`);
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
    queue.finally(() => process.exit(0));
  }
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
