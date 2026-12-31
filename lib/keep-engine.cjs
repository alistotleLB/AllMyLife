/*
 * Looking after the files of Photos and Videos: moving the folder, its mirror backup, and the full check. Runs in
 * a process of its own (electron/library-worker.cjs), so neither the windows nor the server wait for it; what it
 * is allowed to do, and when, is decided by lib/keep.cjs.
 *
 *   const keeper = createKeeper({ db, emit, crash });
 *   await keeper.move({ from, to, final })    copies everything, checks each copy, and never writes over another file
 *   await keeper.undoMove({ from, to })       removes the copies this move made in the new folder (it was cancelled)
 *   await keeper.clear({ old, now })          deletes from the old folder what the new one holds, compared file by file
 *   await keeper.mirror({ from, to })         adds to the backup what it doesn't have yet
 *   await keeper.compare({ from, to })        what the backup doesn't have (nothing is written)
 *   await keeper.trim({ from, to })           deletes from the backup the full-size photos that optimized ones replaced
 *   await keeper.lacks({ from })               how much of the library a backup has, before it is brought back
 *   await keeper.check({ pv, photosDir })     the stored files against the fingerprints in the library
 *   await keeper.optimize({ pv, before })     a smaller file in the place of each photo (lib/keep-optimize.cjs)
 *   keeper.halt(why)                          stops between two pieces of a file; the job answers 'stopped'
 *
 * A folder is { dir, mark, id }: the file in its .allmylife that says whose it is, read again before every file,
 * so an unplugged drive, or another one under its letter, is never written to and never counts as empty.
 * Every job answers { state: 'done' | 'stopped', why, … }: why is 'you' (or what halt was told), 'full',
 * 'source-gone', 'target-gone', 'failed' (files that couldn't be copied), 'different' or 'link'.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const F = require('./pvfolder.cjs');
const webmark = require('./webmark.cjs');
const O = require('./keep-optimize.cjs');
const docs = require('./docs.cjs');
const { isOwner } = require('./filekind.cjs');

const fsp = fs.promises;
const CHUNK = 4 * 1024 * 1024;
const LISTED = 100000; // names kept of what went wrong (the page is sent the first few, and all when it asks); all are counted
/*
 * The files a move has made, a line each time something about one is known: { move, rel, size, mtime } before it is
 * copied, with fp (its fingerprint) before it gets its name, with ctime and birth (as the drive has them) after.
 * src is when the file it was copied from last changed. Only a file that is still exactly that is ever taken for the
 * move's own. The log lies on the drive, so every line is sealed with a key only the library has (to.key).
 */
const LOG = `${F.HOME}/moving.log`;
const SMALL = `${F.HOME}/thumbs/`;
const DETAILS = `${F.HOME}/meta/`; // grow at their end, nothing in them ever changes
// AllMyLife's own notes about one folder, never copied to another.
const OWN = new Set(['folder.json', 'folder.json.tmp', 'moving.json', 'moving.json.tmp', 'moving.log', 'mirror.json', 'mirror.json.tmp', 'emptying', 'adding', 'optimizing'].map((n) => `${F.HOME}/${n}`));

const full = (root, rel) => path.join(root, ...rel.split('/'));
const there = (file) => fsp.lstat(file).catch((err) => (['ENOENT', 'ENOTDIR'].includes(err.code) ? null : Promise.reject(err)));
const seal = (key, line) => crypto.createHmac('sha256', String(key || '')).update(JSON.stringify(line)).digest('hex').slice(0, 24);
/*
 * Is what is in a document's file now still such a document, to its end? A save that was cut off, a failing drive or
 * another program can leave anything there, and that is never taken for an edit. (Damage in the middle that leaves all
 * this as it was isn't seen.) → what it is now, or false. Of the same family is fine: Word saves an RTF called .doc as a real one.
 */
async function docWhole(file, format) {
  const is = await docs.identify(file).catch(() => null);
  if (!is || (format && is.format !== format && docs.FAMILY[is.format] !== docs.FAMILY[format])) return false;
  return (await toItsEnd(file, is)) && is.format;
}
async function toItsEnd(file, is) {
  const fh = await fsp.open(file, 'r');
  try {
    const { size } = await fh.stat();
    const read = async (at, n) => {
      const b = Buffer.alloc(n);
      return b.subarray(0, (await fh.read(b, 0, n, at)).bytesRead);
    };
    const tail = await read(Math.max(0, size - 4096), 4096);
    if (is.format === 'pdf') return await pdfEnds(tail.toString('latin1'), size, read);
    if (is.format === 'rtf') return /\}[\s\0]*$/.test(tail.toString('latin1'));
    if (is.format === 'txt') return size < 16 || tail.subarray(-16).some((c) => c !== 0);
    const h = await read(0, 512);
    if (h.length < 512 || h.readUInt32BE(0) !== 0xd0cf11e0) return true; // (a zip: its table of contents is its end, and was read)
    // The older Office files list their pieces: the last one in use must be there.
    const S = 1 << h.readUInt16LE(30);
    const at = (n) => (n + 1) * S;
    const free = 0xfffffffa;
    const tables = [];
    const been = new Set(); // (a damaged list can go round in circles)
    for (let i = 0; i < 109; i++) if (h.readUInt32LE(76 + i * 4) < free) tables.push(h.readUInt32LE(76 + i * 4));
    for (let n = h.readUInt32LE(68); n < free; ) {
      const b = await read(at(n), S);
      if (b.length < S || been.has(n)) return false;
      been.add(n);
      for (let o = 0; o < S - 4; o += 4) if (b.readUInt32LE(o) < free) tables.push(b.readUInt32LE(o));
      n = b.readUInt32LE(S - 4);
    }
    for (let k = tables.length - 1; k >= 0; k--) {
      const b = await read(at(tables[k]), S);
      if (b.length < S) return false;
      for (let o = S - 4; o >= 0; o -= 4) if (b.readUInt32LE(o) !== 0xffffffff) {
        const n = (k * S + o) / 4;
        return at(n) + S <= size || (at(n) < size && (await pieceHeld(n, size - at(n), { h, S, at, tables, read })));
      }
    }
    return false;
  } finally {
    await fh.close();
  }
}
/*
 * The last piece of an older Office file isn't all there. Some programs leave off the bytes that only fill it up, and such
 * a file is whole: is as much of it there (got) as its stream needs? The pieces of the file's own lists are always whole.
 */
async function pieceHeld(last, got, { h, S, at, tables, read }) {
  const free = 0xfffffffa;
  const parts = new Map();
  const next = async (n) => {
    const k = Math.floor((n * 4) / S);
    if (!parts.has(k)) parts.set(k, k < tables.length ? await read(at(tables[k]), S) : Buffer.alloc(0));
    const b = parts.get(k);
    return ((n * 4) % S) + 4 <= b.length ? b.readUInt32LE((n * 4) % S) : 0xfffffffe;
  };
  // The pieces of a stream before the last one of the file, or null when that isn't one of its own.
  const before = async (first) => {
    const been = new Set(); // (a damaged list can go round in circles)
    for (let n = first; n < free && !been.has(n); n = await next(n)) {
      if (n === last) return [...been];
      been.add(n);
    }
    return null;
  };
  if ((await next(last)) !== 0xfffffffe || (await before(h.readUInt32LE(48))) || (await before(h.readUInt32LE(60)))) return false;
  const been = new Set();
  for (let n = h.readUInt32LE(48); n < free && !been.has(n); n = await next(n)) {
    been.add(n);
    const b = await read(at(n), S);
    for (let o = 0; o + 128 <= b.length; o += 128) {
      const size = b.readUInt32LE(o + 120);
      if (b[o + 66] !== 5 && (b[o + 66] !== 2 || size < h.readUInt32LE(56))) continue; // (small streams lie in the root's)
      const pieces = await before(b.readUInt32LE(o + 116));
      if (pieces) return got >= Math.min(S, size - pieces.length * S);
    }
  }
  return true; // (nothing in the file uses it)
}
/*
 * A PDF ends with "startxref", where its table of contents is, and "%%EOF"; each edit can add another such end. Many
 * good ones have stray bytes after it or a place that is slightly off, so neither counts as damage. Cut off is: a last
 * startxref without its %%EOF, unless the place it names is there (only the last word is missing then), or pieces of the
 * file after the last %%EOF (an edit that was never finished). Where the file ends right behind the number of that place,
 * the number may be cut off too: then it must be exactly where the last table begins.
 * A file made for the web begins with a part that has such an end of its own, with place 0. Its first lines say how long
 * the whole file is (L, in the same piece as Linearized, in any order), so one that stops after that part is known.
 */
async function pdfEnds(tail, size, read) {
  const eof = tail.lastIndexOf('%%EOF');
  const last = tail.lastIndexOf('startxref');
  if (last > eof) {
    const m = /^startxref\s+(\d{1,15})(?!\d)([\r\n\t ]?)/.exec(tail.slice(last));
    if (!m || !Number(m[1])) return false; // (0: the first part of a file made for the web, and no more)
    const place = Number(m[1]);
    if (m[2]) return /^\s*\d+\s+\d+\s+obj\b|(^|\s)xref\s/.test((await read(place, 1100)).toString('latin1')); // (stray bytes before the start push it on, by 1024 at most)
    const stray = Math.max(0, (await read(0, 1024)).indexOf('%PDF-'));
    const word = size - tail.length + last;
    return (await isLastTable(place, word, read)) || (stray > 0 && (await isLastTable(place + stray, word, read)));
  }
  if (eof >= 0 && /^startxref\s+0+\s/.test(tail.slice(last))) {
    const web = /<<[^>]*\/Linearized\b[^>]*/.exec((await read(0, 2048)).toString('latin1'));
    const long = web && /\/L(?:\s|%[^\r\n]*[\r\n])+(\d+)/.exec(web[0]);
    if (long && Number(long[1]) > size) return false;
  }
  // Where the bytes after its end nearly fill what was read, its startxref lies a little further back.
  const from = size - tail.length;
  if (eof >= 0 && last < 0 && !(await read(Math.max(0, from - 1024), Math.min(from, 1024) + 8)).includes('startxref')) return false;
  // (Also one that is cut off in the first word of such a piece.)
  return eof >= 0 && !/(^|\s)(\d+\s+\d+\s+ob?(j\b|$)|xre?$|xref\s*(\d|$)|trailer\s*(<<|$))/.test(tail.slice(eof + 5));
}
// Does a table of contents of a PDF begin right here, with no other between it and that last startxref (at `word`)?
async function isLastTable(at, word, read) {
  const head = (await read(at, 4096)).toString('latin1');
  if (!/^\s*xref\s/.test(head) && !(/^\s*\d+\s+\d+\s+obj\b/.test(head) && /\/Type\s*\/XRef\b/.test(head.split('stream')[0]))) return false;
  const STEP = 1024 * 1024;
  let web = false;
  for (let from = at; from <= word; ) {
    const n = (await read(from, STEP + 8)).indexOf('startxref'); // (8: one that lies across two steps)
    if (n < 0) {
      from += STEP;
      continue;
    }
    const here = from + n;
    if (here === word) return true;
    // (0: a file made for the web, whose end names the table at its start. That one says where the rest of the table is
    // (Prev), and the next such end is the last: after an edit it isn't.)
    if (web || !/^startxref\s+0+\s/.test((await read(here, 40)).toString('latin1'))) return false;
    const back = Math.max(at, here - 4096);
    if (!/\/Prev\s+\d/.test(head.slice(0, here - at) + (await read(back, here - back)).toString('latin1'))) return false;
    web = true;
    from = here + 9;
  }
  return false;
}
// The last look at a file and its deletion, in one go: nothing can be saved there in between. ok(st): may it go? → did it?
function goneIf(file, ok) {
  const st = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!st || !ok(st)) return false;
  fs.rmSync(file);
  return true;
}
const sameTime = (a, b) => Math.abs(a - b) <= 2000; // (exFAT keeps every other second)
class Stop extends Error {
  constructor(why, more = {}) {
    super(why);
    this.why = why;
    this.more = more;
  }
}

function createKeeper({ db, emit = () => {}, crash = () => {}, hardLinks = true, optimizer }) {
  let halted = null; // why the running job must stop
  const halts = new Set(); // what must hear of it at once
  let comparing = null; // the light look at the backup, dropped as soon as something else begins

  const stop = () => {
    if (halted) throw new Stop(halted);
  };
  // Is this still the same folder?
  async function ours({ dir, mark, id }) {
    try {
      return JSON.parse(await fsp.readFile(path.join(dir, F.HOME, mark), 'utf8')).id === id;
    } catch {
      return false;
    }
  }
  // Asked right before anything is deleted: the drive may have been changed for another since the last file.
  const still = async (folder, why) => {
    if (!(await ours(folder))) throw new Stop(why);
  };
  async function print(file, { check = stop, only = Infinity, tell = () => {} } = {}) {
    const h = crypto.createHash('sha256');
    const fh = await fsp.open(file, 'r');
    try {
      const b = Buffer.allocUnsafe(CHUNK);
      for (let n = 0; n < only; ) {
        check();
        crash('read', file);
        const { bytesRead } = await fh.read(b, 0, Math.min(b.length, only - n), n);
        if (!bytesRead) break;
        h.update(b.subarray(0, bytesRead));
        n += bytesRead;
        tell(bytesRead);
      }
    } finally {
      await fh.close().catch(() => {});
    }
    return h.digest('hex');
  }
  // The files of a folder, by name in small letters: { rel, size, mtime }. Links aren't followed; they are counted.
  async function list(folder, { small = true, check = stop, tell = () => {} } = {}) {
    const files = new Map();
    const halves = []; // copies a stop left half-made
    let links = 0;
    const dirs = [''];
    while (dirs.length) {
      check();
      const at = dirs.pop();
      const entries = await fsp.readdir(full(folder.dir, at), { withFileTypes: true }).catch(async (err) => {
        if (err.code === 'ENOENT' && at) return []; // gone since its parent was read
        throw (await ours(folder)) ? err : new Stop('gone');
      });
      const names = [];
      for (const e of entries) {
        const rel = at ? `${at}/${e.name}` : e.name;
        if (e.name.endsWith(F.TMP_END) && !OWN.has(at.toLowerCase())) halves.push(rel);
        else if (OWN.has(rel.toLowerCase()) || (!small && `${rel}/`.toLowerCase().startsWith(SMALL))) continue;
        else if (e.isSymbolicLink()) links++;
        else if (e.isDirectory()) dirs.push(rel);
        else if (e.isFile()) names.push(rel);
      }
      for (let i = 0; i < names.length; i += 64) {
        check();
        await Promise.all(names.slice(i, i + 64).map(async (rel) => {
          const st = await there(full(folder.dir, rel));
          // (Word's own little files are left out, unless the library says one is a file of its own: a name alone never does it.)
          if (st && (!isOwner(path.basename(rel), st.size) || (await db('keepNamed', { file: `pv/${rel}` })))) files.set(F.fold(rel), { rel, size: st.size, mtime: st.mtimeMs, atime: st.atimeMs, ctime: st.ctimeMs, birth: st.birthtimeMs, ino: st.ino });
        }));
        tell(files.size);
      }
    }
    if (!(await ours(folder))) throw new Stop('gone'); // what couldn't be seen must not count as not there
    return { files, links, halves };
  }

  // Those of this very job go (their names say whose they are); another's are left to it. So does an empty file
  // that kept the name for one of them (F.place).
  async function sweep(to, have, todo) {
    const mine = new Set(have.halves.filter((rel) => rel.endsWith(`.${to.id}${F.TMP_END}`)).map(F.fold));
    if (!mine.size) return;
    for (const f of todo) {
      const k = F.fold(f.rel);
      if (!mine.has(F.fold(F.tmpFor(f.rel, to.id))) || !f.size || !have.files.has(k) || have.files.get(k).size) continue;
      await still(to, 'target-gone');
      if (goneIf(full(to.dir, f.rel), (st) => st.isFile() && !st.size)) have.files.delete(k);
    }
    for (const rel of have.halves) {
      if (!mine.has(F.fold(rel))) continue;
      await still(to, 'target-gone');
      await fsp.rm(full(to.dir, rel), { force: true }).catch(() => {});
    }
  }

  // ─── how far ───
  function progress(phase, total, bytesTotal) {
    const p = { phase, done: 0, total, bytes: 0, bytesTotal };
    let worked = 0; // bytes really read or written, not those that were there already
    const began = Date.now();
    let said = 0;
    const tell = (now = false) => {
      if (!now && Date.now() - said < 200) return;
      said = Date.now();
      const secs = (Date.now() - began) / 1000;
      emit({ ...p, bytes: Math.min(p.bytes, p.bytesTotal), secondsLeft: worked && secs > 3 ? Math.round(((p.bytesTotal - p.bytes) * secs) / worked) : null });
    };
    tell(true);
    return {
      p,
      tell,
      read: (n) => {
        p.bytes += n;
        worked += n;
        tell();
      },
      skip: (n) => {
        p.bytes += n;
        tell();
      },
      file: () => {
        p.done++;
        tell();
      },
    };
  }
  const looking = () => {
    let said = 0;
    emit({ phase: 'looking', done: 0, total: 0, bytes: 0, bytesTotal: 0, secondsLeft: null });
    return (n) => {
      if (Date.now() - said < 200) return;
      said = Date.now();
      emit({ phase: 'looking', done: n });
    };
  };
  const note = (most = LISTED) => {
    const names = [];
    let count = 0;
    return { add: (x) => ++count <= most && names.push(x), get count() { return count; }, names };
  };

  // ─── one file ───
  // A whole, checked copy beside where it goes: written, flushed, and read back. → its fingerprint.
  async function copy(src, tmp, st, tell) {
    const h = crypto.createHash('sha256');
    const from = await fsp.open(src, 'r').catch((err) => Promise.reject(Object.assign(err, { side: 'source' })));
    try {
      const out = await fsp.open(tmp, 'wx');
      let n = 0;
      try {
        const b = Buffer.allocUnsafe(Math.min(CHUNK, Math.max(1, st.size)));
        for (;;) {
          stop();
          const { bytesRead } = await from.read(b, 0, b.length, n).catch((err) => Promise.reject(Object.assign(err, { side: 'source' })));
          if (!bytesRead) break;
          h.update(b.subarray(0, bytesRead));
          for (let w = 0; w < bytesRead; ) w += (await out.write(b, w, bytesRead - w, n + w)).bytesWritten;
          n += bytesRead;
          tell(bytesRead);
          crash('tmp');
        }
        await webmark.carry(src, tmp);
        await out.sync();
        await out.utimes(st.atime / 1000, st.mtime / 1000);
      } finally {
        await out.close().catch(() => {});
      }
      const now = await from.stat();
      if (n !== st.size || now.size !== st.size || now.mtimeMs !== st.mtime) throw Object.assign(new Error('it changed while it was being copied'), { code: 'changed', side: 'source' });
      // A program that saves by putting a new file in the place of the old one leaves the open one as it was.
      const [own, named] = [await from.stat({ bigint: true }), await fsp.lstat(src, { bigint: true }).catch(() => null)];
      if (!named || ['ino', 'dev', 'size', 'mtimeNs'].some((k) => named[k] !== own[k])) throw Object.assign(new Error('another file took its place while it was being copied'), { code: 'changed', side: 'source' });
    } finally {
      await from.close().catch(() => {});
    }
    const fp = h.digest('hex');
    if ((await print(tmp)) !== fp) throw Object.assign(new Error('the copy isn’t the same as the file'), { code: 'short' });
    return fp;
  }
  // What went wrong with one file: the drive's trouble stops the job, the file's own is noted.
  async function trouble(err, from, to) {
    if (err instanceof Stop) throw err;
    if (to && !(await ours(to))) throw new Stop('target-gone');
    if (from && !(await ours(from))) throw new Stop('source-gone');
    if (['ENOSPC', 'EDQUOT'].includes(err.code)) throw new Stop('full');
    return err.code === 'link' ? 'link' : err.code === 'changed' ? 'changed' : err.side === 'source' ? 'read' : 'write';
  }
  async function noLink(root, rel, known) {
    if (await F.linkOnTheWay(root, rel, known)) throw Object.assign(new Error('a link'), { code: 'link' });
  }

  /*
   * Copies `todo` from one folder to the other, one after another. each(f, have) says what to do with a file whose
   * name is taken there: 'there' (nothing), 'replace', 'aside' (the one there keeps its place under another name:
   * "older copy"), 'another' (the same, but it isn't known to be older) or 'skip'. tellLog(f, more): before the first byte, once its fingerprint is known, and once it is in its place.
   */
  async function carry({ from, to, todo, tag, each, tellLog = async () => {}, bar }) {
    const failed = note();
    const known = new Set();
    const out = { copied: 0, bytes: 0, aside: 0, failed };
    for (const f of todo) {
      stop();
      const before = bar.p.bytes;
      let whole = false;
      const at = full(to.dir, f.rel);
      const tmp = full(to.dir, F.tmpFor(f.rel, tag));
      try {
        if (!(await ours(to))) throw new Stop('target-gone');
        await noLink(to.dir, f.rel, known);
        const have = await there(at);
        const how = have ? await each(f, have, at) : 'new';
        if (how !== 'there' && how !== 'skip') {
          await tellLog(f);
          await fsp.mkdir(path.dirname(at), { recursive: true });
          await fsp.rm(tmp, { force: true });
          bar.p.bytes = before;
          const fp = await copy(full(from.dir, f.rel), tmp, f, bar.read);
          crash('copied');
          await tellLog(f, { fp });
          if (how === 'aside' || how === 'another') {
            const name = await freeName(at, how === 'another' ? 'another version' : 'older copy');
            await tellLog(f, { aside: `${f.rel.slice(0, f.rel.lastIndexOf('/') + 1)}${path.basename(name)}` });
            await F.place(at, name, { hardLinks });
            out.aside++;
          }
          if (how === 'replace') {
            // Looked at before the copying, which can take long: written over only if nobody touched it since.
            const now = await there(at);
            if (now && !unchanged(factsOf(now), factsOf(have))) throw Object.assign(new Error('it changed meanwhile'), { code: 'changed' });
            await fsp.rename(tmp, at);
          }
          else await F.place(tmp, at, { hardLinks, crash });
          crash('placed');
          await tellLog(f, { fp, at });
          out.copied++;
          out.bytes += f.size;
        }
        whole = true;
      } catch (err) {
        await fsp.rm(tmp, { force: true }).catch(() => {});
        // Gone from the source since it was listed: deleted there by the person, so there is nothing to copy.
        if (err.code === 'ENOENT' && err.side === 'source' && (await ours(from))) whole = true;
        else failed.add({ rel: f.rel, why: await trouble(err, from, to) });
      }
      bar.p.bytes = before + (whole ? f.size : 0);
      if (!whole) bar.p.bytesTotal -= f.size;
      bar.file();
    }
    return out;
  }
  // "IMG_1 (older copy).jpg", or the next one that is free.
  async function freeName(at, words) {
    const ext = path.extname(at);
    const stem = path.basename(at, ext);
    for (let n = 1; ; n++) {
      const tail = ` (${words}${n > 1 ? ` ${n}` : ''})${ext}`;
      const to = path.join(path.dirname(at), stem.slice(0, 255 - tail.length) + tail);
      if (!(await there(to))) return to;
    }
  }
  const alike = async (a, b, bar) => (await print(a, { tell: (n) => bar.read(n / 2) })) === (await print(b, { tell: (n) => bar.read(n / 2) }));
  // Is what is there the beginning of the file as it is now? (A record that has grown since.)
  const grownFrom = async (f, have, at, from) => f.rel.toLowerCase().startsWith(DETAILS) && have.size < f.size && (await print(at)) === (await print(full(from.dir, f.rel), { only: have.size }));

  // Before anything is copied: is there room for it? A little is left free, so the drive isn't filled to the brim.
  async function room(to, need) {
    if (!need) return;
    const free = await F.freeOn(to.dir);
    if (free !== null && free < need + 50e6) throw new Stop('full', { need, free });
  }
  // The end of every job: 'done', or what stopped it.
  async function run(job) {
    if (comparing) comparing.off = true;
    halted = null;
    try {
      return { state: 'done', ...(await job()) };
    } catch (err) {
      if (err instanceof Stop) return { state: 'stopped', why: err.why, ...err.more };
      throw err;
    }
  }
  const gone = (why) => (err) => Promise.reject(err instanceof Stop && err.why === 'gone' ? new Stop(why) : err);

  // ─── moving ───
  // What this move has made so far, by name.
  async function made(to) {
    const out = new Map();
    out.asides = new Set(); // the copies set aside, by the name they got
    const text = await fsp.readFile(full(to.dir, LOG), 'utf8').catch((err) => (err.code === 'ENOENT' ? '' : Promise.reject(err)));
    for (const line of text.split('\n')) {
      try {
        const { seal: by, ...x } = JSON.parse(line);
        if (by !== seal(to.key, x) || x.move !== to.id || !F.within(to.dir, x.rel) || OWN.has(x.rel.toLowerCase())) continue;
        if (x.aside) {
          if (F.within(to.dir, x.aside)) out.asides.add(x.aside);
          continue;
        }
        // Until its replacement is in its place, the copy made before it is still the move's own (last).
        const was = out.get(F.fold(x.rel));
        const last = x.ctime !== undefined || !was ? null : was.ctime !== undefined ? was : was.last;
        out.set(F.fold(x.rel), { ...x, last });
      } catch {} // the last line, cut short by a stop
    }
    return out;
  }
  // Untouched since the move put it there, as far as the drive knows.
  const untouched = (x, h) => !!x && !!x.fp && x.ctime !== undefined && h.size === x.size && sameTime(h.mtime, x.mtime) && h.ctime === x.ctime && h.birth === x.birth;
  const isMade = async (x, have, at) => (await isIt(x, have, at)) || (!!x && !!x.last && isIt(x.last, have, at));
  const isIt = async (x, have, at) => !!x && !!x.fp && have.isFile() && have.size === x.size && sameTime(have.mtimeMs, x.mtime)
    && (untouched(x, { size: have.size, mtime: have.mtimeMs, ctime: have.ctimeMs, birth: have.birthtimeMs }) || (await print(at)) === x.fp);

  // Documents that were edited in another program, by name: another size or time isn't needed to look inside them.
  const editedDocs = async (since, left) => new Map((await db('docsEdited', { since, left }) || []).map((f) => [F.fold(f.slice(3)), f]));

  // final: the last look, while nothing else writes in the folder: what came meanwhile is copied too, and copies
  // of files deleted since go.
  const compared = new Map(); // files that were in the new folder already and are the same: { f, h }, for the last look
  let comparedFor = null;
  const unchanged = (a, b) => a.size === b.size && a.mtime === b.mtime && a.ctime === b.ctime && a.ino === b.ino; // (ino: another file in its place, on a drive that counts in seconds)
  const factsOf = (st) => ({ size: st.size, mtime: st.mtimeMs, ctime: st.ctimeMs, ino: st.ino });
  const move = ({ from, to, final = false, all: whole = false }) => run(async () => {
    const tell = looking();
    await wholeAgain(from);
    const { files, links } = await list(from, { tell }).catch(gone('source-gone'));
    if (!(await ours(to))) throw new Stop('target-gone');
    if (from.mark === 'mirror.json') (await withoutReplaced(from, files), await withoutTimelines(files));
    const mine = await made(to);
    const have = await list(to).catch(gone('target-gone'));
    if (comparedFor !== to.id) (compared.clear(), (comparedFor = to.id));
    const isThere = (f) => {
      const h = have.files.get(F.fold(f.rel));
      const m = mine.get(F.fold(f.rel));
      if (!h) return false;
      const c = compared.get(F.fold(f.rel));
      if (c && unchanged(c.f, f) && unchanged(c.h, h)) return true; // looked inside both, earlier in this run
      return !!m && m.size === f.size && m.mtime === f.mtime && m.src === f.ctime && untouched(m, h); // copied and checked before
    };
    const all = [...files.values()];
    const todo = all.filter((f) => !isThere(f));
    await sweep(to, have, todo);
    await room(to, todo.reduce((n, f) => n + (have.files.has(F.fold(f.rel)) ? 0 : f.size), 0));
    const bar = progress(final ? 'finishing' : 'copying', all.length, all.reduce((n, f) => n + f.size, 0));
    bar.p.done = all.length - todo.length;
    bar.p.bytes = bar.p.bytesTotal - todo.reduce((n, f) => n + f.size, 0);
    const different = note();
    const edited = from.mark === 'folder.json' ? await editedDocs() : new Map();
    const log = todo.length ? await fsp.open(full(to.dir, LOG), 'a') : null;
    let out;
    try {
      out = await carry({
        from, to, todo, tag: to.id, bar,
        tellLog: async (f, { fp, at, aside } = {}) => {
          const st = at && (await there(at));
          const line = JSON.parse(JSON.stringify({ move: to.id, rel: f.rel, size: f.size, mtime: f.mtime, src: f.ctime, fp, aside, ...(st ? { ctime: st.ctimeMs, birth: st.birthtimeMs } : {}) }));
          await log.write(`${JSON.stringify({ ...line, seal: seal(to.key, line) })}\n`);
          if (!fp || aside) await log.datasync(); // on the disk before the file is, so a cancelled move knows what is its own
        },
        each: async (f, h, at) => {
          if (h.isFile() && h.size === f.size && (await alike(at, full(from.dir, f.rel), bar))) {
            compared.set(F.fold(f.rel), { f, h: factsOf(h) });
            return 'there';
          }
          if (await isMade(mine.get(F.fold(f.rel)), h, at)) {
            // A document saved in Word while it was copied, and noticed since: the library says which one is wanted.
            if (edited.has(F.fold(f.rel)) && (await db('keepPrint', { file: `pv/${f.rel}` })) === (await print(full(from.dir, f.rel)))) return 'replace';
            // Its own, and the file has changed since: edited, put back as it was, or damaged. Nobody can tell which of
            // the two is wanted, so both are kept. (Not for a small picture, or a record that only grew.)
            return F.fold(f.rel).startsWith(SMALL) || (await grownFrom(f, h, at, from)) ? 'replace' : 'aside';
          }
          if (h.isFile() && (f.rel.toLowerCase().startsWith(SMALL) || (await grownFrom(f, h, at, from)))) return 'replace';
          different.add({ rel: f.rel });
          return 'skip';
        },
      });
    } finally {
      if (log) await log.close().catch(() => {});
    }
    if (different.count) throw new Stop('different', { different: different.count, names: different.names });
    if (out.failed.count) throw new Stop('failed', { failed: out.failed.count, names: out.failed.names });
    if (final) {
      const known = new Set();
      // One that isn't in the old folder any more: only what the person deleted goes. A file a failing drive lost stays.
      for (const [k, x] of mine) if (!files.has(k) && (k.startsWith(SMALL) || (await db('keepGone', { file: `pv/${x.rel}` })))) await removeMade(to, x, known);
      // Saved in another program while this look went on: the new folder has it as it was before, so there is no switch yet.
      if (from.mark === 'folder.json') {
        const { files: now } = await list(from, { small: false }).catch(gone('source-gone'));
        const late = note();
        for (const [k, f] of files) if (!k.startsWith(SMALL) && !now.has(k)) late.add({ rel: f.rel, why: 'changed' });
        for (const [k, f] of now) if (!files.has(k) || !unchanged(files.get(k), f)) late.add({ rel: f.rel, why: 'changed' });
        if (late.count) throw new Stop('failed', { failed: late.count, names: late.names });
      }
    }
    bar.tell(true);
    return { files: all.length, bytes: bar.p.bytesTotal, copied: out.copied, links, ...(whole ? await against(to) : {}) };
  });
  // Before the folder is copied: a photo that a stop left set aside, with no whole new file, is back in its place.
  const wholeAgain = async (from) => (from.mark === 'folder.json' && (await ours(from)) ? O.settleAside({ dir: from.dir, db, hardLinks }) : null);
  // A backup keeps the full-size photos that optimized ones took the place of: those aren't brought back, unless the
  // library still means one of them, or the backup doesn't have the very one it means now, whole.
  const sound = new Map(); // files of a backup that were looked inside: { ctime, size, ok }
  async function isSound(from, f, fp) {
    const k = `${from.id}/${fp}/${F.fold(f.rel)}`;
    const x = sound.get(k);
    if (x && x.ctime === f.ctime && x.size === f.size) return x.ok;
    const ok = (await print(full(from.dir, f.rel)).catch((err) => (err instanceof Stop ? Promise.reject(err) : ''))) === fp;
    sound.set(k, { ctime: f.ctime, size: f.size, ok });
    return ok;
  }
  async function withoutReplaced(from, files) {
    for (const x of (await O.readLog(from.dir)).lines) {
      const [old, now] = [files.get(F.fold(x.from)), files.get(F.fold(x.to))];
      if (!old || !now || old.size !== x.was.bytes || now.size !== x.bytes || (await db('keepNamed', { file: `pv/${x.from}` })) || !(await db('optimizeMeans', x)).now) continue;
      if (await isSound(from, now, x.fp)) files.delete(F.fold(x.from));
      else if (await isSound(from, old, x.was.fp)) files.delete(F.fold(x.to)); // damaged there: the full-size one comes back
    }
  }
  // The timeline's own backups lie in that folder too ("Back up everything"): they aren't photos, and don't come along.
  async function withoutTimelines(files) {
    for (const [k, f] of files) if (/^AllMyLife (backup|photos only) [^/]*\.(zip|json)$/i.test(f.rel) && !(await db('keepNamed', { file: `pv/${f.rel}` }))) files.delete(k);
  }
  // What the log of a folder says was made of a library's photo: r => its lines. heal() gives the library the one that is there.
  async function laterFiles(folder) {
    const by = new Map();
    for (const x of (await O.readLog(folder.dir)).lines) {
      const k = `pv/${x.from}\n${x.was.fp}`;
      by.set(k, [...(by.get(k) || []), x]);
    }
    return (r) => [...(by.get(`${r.file}\n${r.stored_fp}`) || []), ...(by.get(`${r.was}\n${r.src_fp}`) || [])];
  }
  // The full-size photo an optimized one took the place of, where the optimized one is missing or damaged (a backup from
  // before): it can be the photo again (optimizeRevert). → is it there, whole?
  async function wasIt(root, r, known) {
    if (!r.was || !r.was.startsWith('pv/') || !r.src_fp) return false;
    const at = F.within(root, r.was.slice(3));
    const st = at && !(await F.linkOnTheWay(root, r.was.slice(3), known)) && (await there(at));
    return !!st && st.isFile() && st.size === r.src_size && (await print(at)) === r.src_fp;
  }

  // What the library has and this folder doesn't, or holds another file for (a backup that never got to the end, or
  // was damaged): said, so "they are back" is only said of what is. reverts, laters: for the switch (keepMoved), not before it.
  async function against(to) {
    const mine = await made(to);
    const { files } = await list(to).catch(gone('target-gone'));
    // older: a document as it was before an edit AllMyLife noticed; another: as it was before it was put back to an earlier version.
    const [lacking, damaged, older, another] = [note(), note(), note(), note()];
    const known = new Set();
    const reverts = [];
    const laters = new Map(); // lines of the log whose optimized file is here, whole, for a photo that means another one
    const next = await laterFiles(to);
    const thenOne = async (r) => {
      for (const x of next(r)) {
        const f1 = files.get(F.fold(x.to));
        if (f1 && f1.size === x.bytes && (await print(full(to.dir, f1.rel))) === x.fp) return laters.set(`${x.from}\n${x.to}\n${x.fp}`, { ...x, sure: true });
      }
      return false;
    };
    const wasOne = async (r) => (await wasIt(to.dir, r, known)) && reverts.push({ file: r.file, was: r.was });
    await eachStored(stop, async (r) => {
      const have = files.get(F.fold(r.file.slice(3)));
      if (!have) return (await wasOne(r)) || (await thenOne(r)) || lacking.add({ id: r.id, file: r.file });
      if (!r.stored_fp) return;
      const x = mine.get(F.fold(r.file.slice(3)));
      const fp = untouched(x, have) ? x.fp : await print(full(to.dir, have.rel));
      if (fp === r.stored_fp || (await wasOne(r))) return;
      const k = r.kind === 'document' && (await db('docsKnew', { file: r.file, fp }));
      ({ older, newer: another }[k && k.is] || damaged).add({ id: r.id, file: r.file });
    });
    return { reverts, laters: [...laters.values()], lacking: lacking.count, lackingNames: lacking.names, damaged: damaged.count, damagedNames: damaged.names, older: older.count, olderNames: older.names, another: another.count, anotherNames: another.names };
  }
  async function eachStored(check, fn) {
    for (let after = ''; ; ) {
      check();
      const rows = await db('keepFiles', { after, limit: 200, pv: true });
      if (!rows.length) return;
      after = rows[rows.length - 1].id;
      for (const r of rows) if (r.file.startsWith('pv/')) await fn(r);
    }
  }
  // Is a stored file not in this folder (files, as listed; next: laterFiles of it), by name and size?
  const lacked = (r, files, next) => {
    const h = files.get(F.fold(r.file.slice(3)));
    if (h && (!r.bytes || h.size === r.bytes)) return false;
    const before = r.was && r.was.startsWith('pv/') && files.get(F.fold(r.was.slice(3))); // from before it was optimized: as good
    // It was optimized after this library was saved: the folder's log says so, and the library is told.
    return !(before && before.size === r.src_size) && !next(r).some((x) => (files.get(F.fold(x.to)) || {}).size === x.bytes);
  };
  // Before a backup is brought back: how much of the library is in it, by name and size.
  async function lacks({ from }) {
    if (comparing) comparing.off = true;
    const mine = (comparing = { off: false });
    const check = () => {
      if (mine.off) throw new Stop('dropped');
    };
    const { files } = await list(from, { small: false, check });
    const next = await laterFiles(from);
    const missing = note();
    let total = 0;
    await eachStored(check, async (r) => {
      total++;
      if (lacked(r, files, next)) missing.add({ id: r.id, file: r.file });
    });
    return { total, missing: missing.count };
  }
  // last: asked in the very moment it goes, for reading the copy can take long. Can it still go?
  async function removeMade(to, x, known, last = () => true) {
    if (await F.linkOnTheWay(to.dir, x.rel, known)) return false;
    const at = full(to.dir, x.rel);
    const tmp = full(to.dir, F.tmpFor(x.rel, to.id));
    const half = await there(tmp);
    const have = await there(at);
    const own = !!have && ((await isMade(x, have, at)) || (!!half && have.isFile() && !have.size)); // (empty: it kept the name, see F.place)
    stop();
    await still(to, 'target-gone');
    if (half) await fsp.rm(tmp, { force: true }).catch(() => {});
    return own && goneIf(at, (st) => unchanged(factsOf(st), factsOf(have)) && last());
  }
  // Empty folders that held `rels`, from the innermost out (only ever empty ones: rmdir refuses the others).
  async function tidyDirs(root, rels) {
    const dirs = new Set();
    for (const rel of rels) for (let d = path.posix.dirname(rel); d !== '.'; d = path.posix.dirname(d)) dirs.add(d);
    for (const d of [...dirs].sort((a, b) => b.length - a.length)) await fsp.rmdir(full(root, d)).catch(() => {});
  }
  // Can this copy go: is what it was made from still there, the same inside (or did the person delete it)? → no: null; yes:
  // what says so once more, right before it goes.
  async function spare(from, to, x) {
    const k = F.fold(x.rel);
    const [src, at] = [full(from.dir, x.rel), full(to.dir, x.rel)];
    const have = await there(at);
    const yes = () => true;
    if (!have || !have.size || k.startsWith(SMALL)) return yes;
    try {
      const st = await there(src);
      await still(from, 'source-gone');
      if (!st) return (await db('keepGone', { file: `pv/${x.rel}` })) ? yes : null;
      if (!st.isFile() || (st.size !== have.size && !(k.startsWith(DETAILS) && st.size > have.size))) return null;
      const h = { ...factsOf(have), birth: have.birthtimeMs };
      const mine = [x, x.last].find((m) => untouched(m, h));
      const same = (await print(src, { only: have.size })) === (mine ? mine.fp : await print(at));
      await still(from, 'source-gone');
      const asIs = () => {
        try {
          return unchanged(factsOf(fs.lstatSync(src)), factsOf(st));
        } catch {
          return false; // (gone, or its drive is: the copy stays)
        }
      };
      return same && asIs() ? asIs : null; // (reading it can take long)
    } catch (err) {
      if (err instanceof Stop) throw err;
      await still(from, 'source-gone');
      return null; // a file its drive can't read any more: the copy is the good one
    }
  }
  const undoMove = ({ from, to }) => run(async () => {
    if (!(await ours(to))) throw new Stop('target-gone');
    const kept = note();
    const all = await made(to);
    const mine = [...all.values()];
    const { asides } = all;
    const bar = progress('removing', mine.length, 0);
    const known = new Set();
    let removed = 0;
    for (const x of mine) {
      const last = await spare(from, to, x);
      if (!last) kept.add({ rel: x.rel });
      else if (await removeMade(to, x, known, last)) removed++;
      // (Saved over while it was compared, or its original was: it stayed, so it is named like the others.)
      else if (!F.fold(x.rel).startsWith(SMALL) && ((await there(full(to.dir, x.rel)).catch(() => null)) || { isFile: () => false }).isFile()) kept.add({ rel: x.rel });
      bar.file();
    }
    // (Set aside when the file had changed: the move's copies too, though under a name of their own.)
    for (const rel of asides) if (await there(full(to.dir, rel)).catch(() => null)) kept.add({ rel });
    await still(to, 'target-gone');
    await fsp.rm(full(to.dir, LOG), { force: true });
    await fsp.rm(path.join(to.dir, F.HOME, to.mark), { force: true });
    await tidyDirs(to.dir, [...mine.map((x) => x.rel), LOG]);
    return { removed, kept: kept.count, names: kept.names };
  });

  // ─── the old folder, once the person has said its copies may go ───
  const clear = ({ old, now }) => run(async () => {
    const { files } = await list(old, { tell: looking() }).catch(gone('source-gone'));
    const all = [...files.values()];
    const bar = progress('deleting', all.length, all.reduce((n, f) => n + f.size * 2, 0));
    const why = new Map(); // of those that couldn't go
    const known = new Set();
    const knownNow = new Set();
    let deleted = 0;
    let bytes = 0;
    for (const f of all) {
      stop();
      const at = full(old.dir, f.rel);
      const twin = full(now.dir, f.rel);
      const before = bar.p.bytes;
      try {
        if (!(await ours(now))) throw new Stop('target-gone');
        await noLink(old.dir, f.rel, known);
        await noLink(now.dir, f.rel, knownNow);
        const t = await there(twin);
        const own = await there(at);
        if (!own) continue; // gone meanwhile
        const small = f.rel.toLowerCase().startsWith(SMALL);
        const same = !!t && t.isFile() && (small || (t.size === f.size && (await print(twin, { tell: bar.read })) === (await print(at, { tell: bar.read }))) || (f.rel.toLowerCase().startsWith(DETAILS) && t.size > f.size && (await print(twin, { only: f.size })) === (await print(at))));
        if (!same) why.set(F.fold(f.rel), t ? 'different' : 'missing');
        else {
          crash('delete');
          // Comparing takes long with a video: neither may have changed since.
          stop();
          await still(old, 'source-gone');
          await still(now, 'target-gone');
          const asWas = (st, was) => !!st && unchanged(factsOf(st), factsOf(was));
          if (!goneIf(at, (st) => asWas(st, own) && asWas(fs.lstatSync(twin, { throwIfNoEntry: false }), t))) throw Object.assign(new Error('it changed meanwhile'), { code: 'changed' });
          deleted++;
          bytes += f.size;
        }
      } catch (err) {
        if (err.code !== 'ENOENT' || !(await ours(old))) why.set(F.fold(f.rel), (await trouble(err, old, now)) === 'link' ? 'link' : 'locked');
      }
      bar.p.bytes = before + f.size * 2;
      bar.file();
    }
    await still(old, 'source-gone');
    await tidyDirs(old.dir, all.map((f) => f.rel));
    // What is really there now is what is said, also what came meanwhile, under a name that was deleted too. (Behind a link: not
    // to be seen from here, and still the person's.)
    const { files: left } = await list(old).catch(gone('source-gone'));
    const stay = note();
    for (const [k, f] of files) if (left.has(k) || why.get(k) === 'link') stay.add({ rel: f.rel, why: why.get(k) || 'new' });
    for (const [k, f] of left) if (!files.has(k)) stay.add({ rel: f.rel, why: 'new' });
    if (!stay.count) {
      // Nothing of the person's is left in it: AllMyLife's own notes go last.
      for (const d of ['adding', 'emptying']) await fsp.rmdir(path.join(old.dir, F.HOME, d)).catch(() => {});
      for (const n of ['moving.log', 'moving.json', 'folder.json']) await fsp.rm(path.join(old.dir, F.HOME, n), { force: true }).catch(() => {});
      await fsp.rmdir(path.join(old.dir, F.HOME)).catch(() => {});
      await fsp.rmdir(old.dir).catch(() => {}); // (only when it is empty)
    }
    return { deleted, bytes, kept: stay.count, names: stay.names };
  });

  // ─── the mirror backup ───
  // docs, left: when it last had every document as it was then, but for these (an edit can leave a file's size as it was, and its time nearly).
  // doubt: files of which the backup's copy turned out to be another one, though it may have the same size.
  // look: files nobody says that of, to be looked into all the same (see mirror.named, lib/keep.cjs).
  const missingFrom = async (from, to, check, tell, since, left, doubt, look = []) => {
    const edited = await editedDocs(since, left);
    const inside = new Set([...edited.keys(), ...[...doubt, ...look].map((f) => F.fold(f.slice(3)))]); // (to be looked into, whatever its size)
    const a = await list(from, { small: false, check, tell }).catch(gone('source-gone'));
    const b = await list(to, { check }).catch(gone('target-gone'));
    const todo = [...a.files.values()].filter((f) => {
      const h = b.files.get(F.fold(f.rel));
      return !h || h.size !== f.size || !sameTime(h.mtime, f.mtime) || inside.has(F.fold(f.rel));
    });
    return { all: a.files, have: b.files, todo, there: b, edited, inside };
  };
  const mirror = ({ from, to, docs: since = null, left = [], doubt = [], look = [] }) => {
    const settled = new Set(); // the backup has the good one of these, or nobody doubts which it is
    const differs = new Set(); // it has another one of these, as far as this run got
    // (Stopped: those it found are known all the same, and those known before, until the good one is there.)
    return run(() => mirrorNow({ from, to, since, left, doubt, look, settled, differs }).catch((err) => {
      if (err instanceof Stop) err.more.doubt = [...new Set([...doubt.filter((f) => !settled.has(F.fold(f.slice(3)))), ...differs])];
      throw err;
    }));
  };
  async function mirrorNow({ from, to, since, left, doubt, look, settled, differs }) {
    await wholeAgain(from);
    await asidesBack(to);
    const { all, have, todo, there: seen } = await missingFrom(from, to, stop, looking(), since, left, doubt, look);
    await sweep(to, seen, todo);
    await room(to, todo.reduce((n, f) => n + f.size - ((have.get(F.fold(f.rel)) || { size: 0 }).size === f.size ? f.size : 0), 0));
    const bar = progress('copying', all.size, [...all.values()].reduce((n, f) => n + f.size, 0));
    bar.p.done = all.size - todo.length;
    bar.p.bytes = bar.p.bytesTotal - todo.reduce((n, f) => n + f.size, 0);
    const [changed, another, unsure] = [note(), note(), note()];
    const has = new Map(); // what the backup has of a file by now, where that was looked at or written: its fingerprint
    const settle = (f) => (settled.add(F.fold(f.rel)), differs.delete(`pv/${f.rel}`));
    const out = await carry({
      from, to, todo, tag: to.id, bar,
      tellLog: async (f, { fp, at } = {}) => at && (has.set(F.fold(f.rel), fp), settle(f)),
      each: async (f, h, at) => {
        if (!h.isFile()) throw Object.assign(new Error('taken'), { code: 'taken' });
        const half = { tell: (n) => bar.read(n / 2) };
        const theirs = await print(at, half);
        const mine = await print(full(from.dir, f.rel), half);
        has.set(F.fold(f.rel), theirs);
        if (theirs === mine) {
          settle(f);
          return 'there';
        }
        if (await grownFrom(f, h, at, from)) return 'replace';
        differs.add(`pv/${f.rel}`);
        // Two different files of the same name: the library knows which one was stored. The backup's good copy is
        // never lost, whichever it is.
        const stored = (await db('keepPrint', { file: `pv/${f.rel}` })) || null;
        if (stored && stored === theirs) {
          settle(f);
          changed.add({ rel: f.rel });
          return 'skip';
        }
        // A document here that isn't the one the library knows (damaged, or not noticed yet) never takes the place of one
        // there. One that takes it leaves the other its own name: older, or only another (it was put back since).
        // unsure: nobody has ever seen the one there either, so nothing says which of the two is good.
        const known = await db('docsKnew', { file: `pv/${f.rel}`, fp: theirs });
        if (known && stored && stored !== mine) {
          if (known.is) settle(f);
          (known.is ? changed : unsure).add({ rel: f.rel });
          return 'skip';
        }
        if (!known || known.is === 'older') return 'aside';
        another.add({ rel: f.rel });
        return 'another';
      },
    });
    // Edited, and what the library knows of it isn't there: still to be backed up, whatever this run got to.
    const lacking = [];
    for (const [k, file] of await editedDocs(since, left)) if (!has.has(k) || has.get(k) !== (await db('keepPrint', { file }))) lacking.push(file);
    const again = new Set(out.failed.names.map((x) => `pv/${x.rel}`));
    // Not settled: looked into again the next time, and until then the backup lacks something.
    const open = new Set(differs);
    const known = new Set(doubt);
    let apart = 0; // gone from here, and what the backup has isn't the stored one
    for (const f of new Set([...doubt, ...look])) {
      if (open.has(f) || settled.has(F.fold(f.slice(3)))) continue;
      // (One that couldn't be looked into stays what it was: in doubt, or not.)
      if (again.has(f) || out.failed.count > LISTED) known.has(f) && open.add(f);
      else if (await stillApart(to, have, f)) {
        open.add(f);
        if (!lacking.includes(f)) apart++; // (those are counted already)
      }
    }
    // The library's own that neither folder has as it was stored: there was nothing to copy, so it isn't backed up.
    let lost = 0;
    const { files: after } = await list(to, { small: false, check: stop }).catch(gone('target-gone'));
    const next = await laterFiles(to);
    const told = new Set([...lacking, ...open].map((f) => F.fold(f.slice(3))));
    await eachStored(stop, (r) => {
      if (!told.has(F.fold(r.file.slice(3))) && lacked(r, after, next) && lacked(r, all, next)) lost++;
    });
    bar.tell(true);
    return { left: lacking, doubt: [...open], apart, lost, unsure: unsure.count, unsureNames: unsure.names, another: another.count, anotherNames: another.names, files: all.size, copied: out.copied, bytes: out.bytes, aside: out.aside, failed: out.failed.count, failedNames: out.failed.names, changed: changed.count, changedNames: changed.names };
  }
  // A file in doubt that isn't here any more, though the library still means it: is the backup's another one than was stored?
  async function stillApart(to, have, file) {
    const h = have.get(F.fold(file.slice(3)));
    if (!h || !(await db('keepNamed', { file }))) return false;
    const stored = await db('keepPrint', { file });
    const theirs = await print(full(to.dir, h.rel)).catch((err) => (err instanceof Stop ? Promise.reject(err) : null));
    await still(to, 'target-gone');
    return !stored || theirs !== stored;
  }
  // The full-size photos in a backup that it no longer needs: its own log says which optimized one took their place, that
  // one is there too, and the library tells the same story. Only names and sizes; trim() looks inside.
  // → { lines: of the log, key: says which they are }
  async function replacedIn(to, files, check) {
    const names = new Set(); // whatever a picture of the library means, in small letters
    await eachStored(check, (r) => names.add(F.fold(r.file.slice(3))));
    const out = new Map();
    for (const x of (await O.readLog(to.dir)).lines) {
      check();
      const [old, now] = [files.get(F.fold(x.from)), files.get(F.fold(x.to))];
      if (!old || !now || old.size !== x.was.bytes || now.size !== x.bytes) continue;
      if (!names.has(F.fold(x.from)) && (await unneeded(x))) out.set(F.fold(x.from), x);
    }
    const lines = [...out.values()];
    return { lines, key: crypto.createHash('sha256').update(JSON.stringify(lines.map((x) => [x.from, x.was.fp, x.fp]).sort())).digest('hex') };
  }
  const unneeded = async (x) => (await db('optimizeOwns', x)) && !(await db('keepNamed', { file: `pv/${x.from}` }));
  // One set aside by a trim that was cut off: back under its name, unless something else has that now.
  async function asidesBack(to) {
    const names = (await fsp.readdir(full(to.dir, O.DESK)).catch(() => [])).filter((n) => n.endsWith(O.ASIDE));
    if (!names.length) return;
    const { lines } = await O.readLog(to.dir);
    for (const n of names) {
      const x = O.asideLine(lines, n);
      if (x) await asideBack(to, x, n).catch((err) => (err instanceof Stop ? Promise.reject(err) : null));
    }
  }
  async function asideBack(to, x, name) {
    for (const rel of [`${O.DESK}/${name}`, x.from]) await noLink(to.dir, rel, new Set());
    await still(to, 'target-gone');
    await F.place(full(to.dir, `${O.DESK}/${name}`), full(to.dir, x.from), { hardLinks });
  }
  // Those go, once the person has said so: each only when its optimized one is whole, here and in the backup. key: the
  // very photos they were asked about.
  const trim = ({ from, to, key }) => run(async () => {
    const { files } = await list(to, { small: false, tell: looking() }).catch(gone('target-gone'));
    const { lines: todo, key: now } = await replacedIn(to, files, stop);
    if (now !== key) throw new Stop('asked');
    await asidesBack(to); // (those are asked about the next time)
    const bar = progress('deleting', todo.length, todo.reduce((n, x) => n + x.was.bytes + x.bytes * 2, 0));
    const stay = note();
    const [known, knownTo] = [new Set(), new Set()];
    let deleted = 0;
    let bytes = 0;
    for (const x of todo) {
      stop();
      const before = bar.p.bytes;
      const [mine, theirs, old] = [full(from.dir, x.to), full(to.dir, x.to), full(to.dir, x.from)];
      const facts = () => Promise.all([mine, theirs].map(there));
      try {
        if (!(await ours(from))) throw new Stop('source-gone');
        await noLink(from.dir, x.to, known);
        for (const rel of [x.to, x.from, `${O.DESK}/x`]) await noLink(to.dir, rel, knownTo);
        const was = await facts();
        const own = await there(old);
        if (own) {
          const good = async (file, st, size, fp) => !!st && st.isFile() && st.size === size && (await print(file, { tell: bar.read })) === fp;
          if (!(await good(mine, was[0], x.bytes, x.fp)) || !(await good(theirs, was[1], x.bytes, x.fp))) stay.add({ rel: x.from, why: 'optimized' });
          else if (!own.isFile() || own.size !== x.was.bytes) stay.add({ rel: x.from, why: 'different' });
          else {
            crash('trim');
            stop();
            await still(to, 'target-gone');
            const aside = await O.asideFor(to.dir, x);
            // Set aside first: what is looked at last is what goes, also when somebody saves under its name right now.
            await fsp.mkdir(path.dirname(aside), { recursive: true });
            await fsp.rename(old, aside);
            crash('trim-aside');
            let went = false;
            try {
              went = await O.goneFor(aside, x.was.bytes, x.was.fp, async () => {
                const last = await facts();
                if (last.some((st, i) => !st || !unchanged(factsOf(st), factsOf(was[i]))) || !(await unneeded(x))) return false;
                stop();
                await still(from, 'source-gone');
                await still(to, 'target-gone');
                return true;
              }, (now) => db('optimizeGone', { file: aside, was: now, x, trim: true }));
              if (went) {
                deleted++;
                bytes += x.was.bytes;
              } else stay.add({ rel: x.from, why: 'different' }); // not the photo it was (somebody's file), or something changed
            } finally {
              if (!went) await asideBack(to, x, path.basename(aside)).catch(() => {}); // (its drive is away, or its name is taken: asidesBack, another time)
            }
          }
        }
      } catch (err) {
        stay.add({ rel: x.from, why: await trouble(err, from, to) });
      }
      bar.p.bytes = before + x.was.bytes + x.bytes * 2;
      bar.file();
    }
    await still(to, 'target-gone');
    await fsp.rmdir(full(to.dir, O.DESK)).catch(() => {}); // (only when it is empty)
    bar.tell(true);
    return { deleted, bytes, kept: stay.count, names: stay.names };
  });
  async function compare({ from, to, docs: since = null, left = [], doubt = [] }) {
    if (comparing) comparing.off = true;
    const mine = (comparing = { off: false });
    try {
      const check = () => {
        if (mine.off) throw new Stop('dropped');
      };
      const { all, have, todo, edited, inside } = await missingFrom(from, to, check, undefined, since, left, doubt);
      // Same name and size, another date: as good as there (the next run looks inside). Not for an edited document, or one in doubt.
      const missing = todo.filter((f) => inside.has(F.fold(f.rel)) || (have.get(F.fold(f.rel)) || {}).size !== f.size);
      // (Edited, and its file isn't here any more: the backup has an earlier one at most.)
      // (The same for one in doubt, as long as the library means it.)
      const gone = new Set([...edited.keys()].filter((k) => !all.has(k) && have.has(k)));
      for (const f of doubt) {
        check();
        const k = F.fold(f.slice(3));
        if (!all.has(k) && have.has(k) && !gone.has(k) && (await db('keepNamed', { file: f }))) gone.add(k);
      }
      const away = gone.size;
      // The library's own that neither folder has as it was stored: gone here, or cut short, and the backup's is no better.
      // (Where the two differ, it is among the missing already.)
      let lost = 0;
      const counted = new Set(missing.map((f) => F.fold(f.rel)));
      const next = await laterFiles(to);
      await eachStored(check, (r) => {
        const k = F.fold(r.file.slice(3));
        if (!counted.has(k) && !gone.has(k) && lacked(r, have, next)) lost++;
      });
      // Full-size photos an optimizing that was cut off had set aside: it deletes them when it goes on.
      let aside = 0;
      const names = (await fsp.readdir(full(from.dir, O.DESK)).catch(() => [])).filter((n) => n.endsWith(O.ASIDE));
      const { lines } = names.length ? await O.readLog(from.dir) : { lines: [] };
      for (const n of names) {
        const x = O.asideLine(lines, n);
        if (x && (have.get(F.fold(x.from)) || {}).size !== x.was.bytes) aside++;
      }
      const { lines: old, key } = await replacedIn(to, have, check);
      // Those that optimizing would take: no document's, none in Recently deleted, none that stays as it is.
      let jpegs = aside;
      for (const f of missing) if (/\.(jpe?g|jpe|jfif)$/i.test(f.rel)) {
        check();
        if (await db('optimizeCan', { file: `pv/${f.rel}` })) jpegs++;
      }
      return { state: 'done', key, full: old.length, fullBytes: old.reduce((n, x) => n + x.was.bytes, 0), files: all.size, missing: missing.length + away, jpegs, lost, bytes: missing.reduce((n, f) => n + f.size, 0) };
    } catch (err) {
      if (err instanceof Stop) return { state: 'stopped', why: err.why };
      throw err;
    } finally {
      if (comparing === mine) comparing = null;
    }
  }

  // ─── the full check ───
  // pv: Photos and Videos, or null when it can't be reached (its files are then counted as not looked at).
  const check = ({ pv, photosDir }) => run(async () => {
    const sum = await db('keepSum', { pv: !!pv });
    const bar = progress('checking', sum.files, sum.bytes);
    const [changed, missing, unread] = [note(), note(), note()];
    let edited = 0; // documents saved while it was looking: the library is told right after (notice, lib/keep.cjs)
    let first = 0; // had no fingerprint yet: written down now, compared from the next check on
    let checked = 0;
    for (let after = ''; ; ) {
      const rows = await db('keepFiles', { after, limit: 200, pv: !!pv });
      if (!rows.length) break;
      after = rows[rows.length - 1].id;
      const fresh = [];
      for (const r of rows) {
        stop();
        const before = bar.p.bytes;
        const inPv = r.file.startsWith('pv/');
        const again = async () => inPv && (await wasIt(pv.dir, r, new Set())) && (await db('optimizeRevert', { file: r.file, was: r.was })).photos > 0;
        const file = inPv ? F.within(pv.dir, r.file.slice(3)) : F.within(photosDir, r.file.slice(7));
        try {
          if (!file) throw Object.assign(new Error('a bad name'), { code: 'name' });
          const fp = await print(file, { tell: bar.read });
          checked++;
          if (!r.stored_fp) fresh.push({ id: r.id, stored_fp: fp });
          else if (fp !== r.stored_fp && !(await again())) {
            const st = r.kind === 'document' && (await there(file));
            if (st && (st.size !== r.bytes || r.src_mtime === null || Math.abs(st.mtimeMs - r.src_mtime) > 2) && (await docWhole(file, r.format).catch(() => false))) edited++;
            else changed.add({ id: r.id, file: r.file });
          }
        } catch (err) {
          if (err instanceof Stop) throw err;
          if (inPv && !(await ours(pv))) throw new Stop('source-gone');
          if (err.code === 'ENOENT' && (await again())) checked++;
          else (['ENOENT', 'ENOTDIR'].includes(err.code) ? missing : unread).add({ id: r.id, file: r.file });
        }
        bar.p.bytes = before + (r.bytes || 0);
        bar.file();
      }
      if (fresh.length) first += await db('importPrints', { rows: fresh });
    }
    bar.tell(true);
    return { checked, first, edited, away: sum.away, changed: changed.count, changedNames: changed.names, missing: missing.count, missingNames: missing.names, unread: unread.count, unreadNames: unread.names };
  });

  const optimize = O.createOptimize({
    db, crash, hardLinks, optimizer,
    share: { Stop, ours, still, print, noLink, trouble, progress, note, stop, why: () => halted, onHalt: (fn) => (halts.add(fn), () => halts.delete(fn)) },
  });

  return {
    move, undoMove, clear, mirror, trim, compare, check, lacks, optimize: (args) => run(() => optimize(args)),
    halt: async (why) => {
      halted = why || 'you';
      for (const fn of halts) fn();
      if (comparing) comparing.off = true;
      return true;
    },
  };
}

module.exports = { createKeeper, docWhole };
