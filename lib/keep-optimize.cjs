/*
 * "Optimize photos already in AllMyLife": each stored photo of Photos and Videos gets a smaller file in its place
 * (lib/optimizer.cjs), once the person has said so. Part of lib/keep-engine.cjs, in the process that looks after the
 * files; lib/keep.cjs starts and stops it, lib/library-keep.cjs keeps the library's side.
 *
 * One photo, step by step: the stored file is read, and must be what the library says it is; the smaller one is made
 * and checked; it is written in .allmylife/optimizing, flushed and read back; a line in the log says what is about to
 * take whose place; it gets its name beside the old one (never over another file); the library is told; the old file
 * goes, if it is still what was read. So at every moment the photo is there, whole, and the log says which file it is.
 *
 * A picture that is moved to Documents while all this goes on is never made smaller: the library is asked as it is told
 * of the new file, and again in the very step in which the old one goes (optimizeGone); then the photo is its full-size file again.
 *
 * The log, .allmylife/meta/optimized.jsonl: { from, to, fp, bytes, was: { fp, bytes }, at } a line. It lies with the
 * files, so it moves with them and goes into their backup; the library remembers how far it has followed it (meta
 * pvOpt). A library put back from an earlier day is behind: heal() tells it which files took whose place since.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const F = require('./pvfolder.cjs');
const { theOptimizer, renamed } = require('./optimizer.cjs');

const fsp = fs.promises;
const LOG = `${F.HOME}/meta/optimized.jsonl`;
const DESK = `${F.HOME}/optimizing`; // where the new files are made
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const full = (root, rel) => path.join(root, ...rel.split('/'));
const there = (file) => fsp.lstat(file).catch((err) => (['ENOENT', 'ENOTDIR'].includes(err.code) ? null : Promise.reject(err)));
// The file is there, as it was written to its last byte, and still the one of that name once it was read.
async function isWhole(file, bytes, fp) {
  const fh = await fsp.open(file, 'r').catch((err) => (['ENOENT', 'ENOTDIR', 'EISDIR'].includes(err.code) ? null : Promise.reject(err)));
  if (!fh) return false;
  try {
    const st = await fh.stat({ bigint: true });
    if (!st.isFile() || st.size !== BigInt(bytes)) return false;
    const h = crypto.createHash('sha256');
    const b = Buffer.allocUnsafe(1024 * 1024);
    for (let r; (r = await fh.read(b, 0, b.length)).bytesRead; ) h.update(b.subarray(0, r.bytesRead));
    if (h.digest('hex') !== fp) return false;
    const now = await fsp.lstat(file, { bigint: true }).catch(() => null);
    return !!now && ['ino', 'dev', 'size', 'mtimeNs', 'ctimeNs'].every((k) => now[k] === st[k]);
  } finally {
    await fh.close();
  }
}
// A photo that was edited, not one whose saving went wrong half-way: it opens to its last line. When that can't be told,
// it doesn't count: the new file stays the photo, and nothing is deleted.
// (Looking takes a while: it must still be that very file afterwards.)
const usable = async (file, optimizer = theOptimizer()) => {
  const was = await facts(file);
  const b = was && (await fsp.readFile(file).catch((err) => (isHeld(err) ? Promise.reject(err) : null)));
  return !!b && (await optimizer.readable(b).catch(() => false)) && (await facts(file)) === was;
};
const facts = async (file) => { const s = await fsp.lstat(file, { bigint: true }).catch(() => null); return s && [s.ino, s.size, s.mtimeNs, s.ctimeNs].join(); };
// Another program holds it, so that Windows doesn't let it be read, renamed or deleted.
const isHeld = (err) => ['EBUSY', 'EPERM', 'EACCES'].includes(err.code);
// Deleted once its bytes were looked at, `last` says yes, and nothing has touched it in between. → was it? go: how, when
// the library must still say so in that very moment (optimizeGone, lib/library-keep.cjs).
async function goneFor(file, bytes, fp, last, go = null) {
  const was = await facts(file);
  if (!was || !(await isWhole(file, bytes, fp)) || !(await last()) || (await facts(file)) !== was) return false;
  if (go) return !!(await go(was));
  await fsp.rm(file);
  return true;
}
const isFp = (x) => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x);
const isSize = (x) => Number.isSafeInteger(x) && x > 0;

// The log's lines from a place in it on: { lines, end }. A line cut short by a stop, or one that makes no sense, is
// passed over: what it was about never happened, or happens again.
async function readLog(dir, from = 0) {
  const b = await fsp.readFile(full(dir, LOG)).catch((err) => (err.code === 'ENOENT' ? Buffer.alloc(0) : Promise.reject(err)));
  const lines = [];
  for (let at = Math.min(from, b.length); at < b.length; ) {
    const cut = b.indexOf(10, at);
    const end = cut < 0 ? b.length : cut + 1;
    try {
      const x = JSON.parse(b.toString('utf8', at, end));
      if (F.within(dir, x.from) && F.within(dir, x.to) && x.from !== x.to && isFp(x.fp) && isSize(x.bytes) && x.was && isFp(x.was.fp) && isSize(x.was.bytes)) lines.push({ from: x.from, to: x.to, fp: x.fp, bytes: x.bytes, was: { fp: x.was.fp, bytes: x.was.bytes }, at: /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(x.at) ? x.at : null, start: at, end });
    } catch {}
    at = end;
  }
  return { lines, end: b.length };
}
// A photo optimized twice (it was its full-size self again in between) has several lines: of those whose new file is
// whole only the last one counts. sure: its new file was read. None is whole: all of them stay.
async function counting(dir, lines) {
  const by = new Map();
  for (const x of lines) by.set(`${x.from}\n${x.was.fp}`, [...(by.get(`${x.from}\n${x.was.fp}`) || []), x]);
  const out = [];
  for (const list of by.values()) {
    let last = null;
    if (list.length > 1) for (const x of [...list].reverse()) if (!last && (await isWhole(full(dir, x.to), x.bytes, x.fp))) last = { ...x, sure: true };
    out.push(...(last ? [last] : list));
  }
  return out.sort((a, b) => a.start - b.start);
}
// The photo of a line whose old file is gone and whose new one isn't there: is another file of it there?
async function lost(dir, db, x, m) {
  if (m.old) return true;
  if (!m.earlier) return false; // nobody means it
  const now = await db('optimizeNow', { file: `pv/${x.from}` });
  return !!now && !(await there(full(dir, now.file.slice(3))));
}
/*
 * What the log says and the library doesn't know: the old file is gone and the new one is there; or the other way
 * round, the library means a new file that isn't there whole, and the old one is. Only looks at the files; nothing is
 * deleted. db(op, args), as everywhere. → how many photos it told the library about.
 */
async function heal({ dir, offset, db }) {
  // Old files a stop left set aside: back where the new one isn't whole. (One that is back and isn't the photo again is
  // looked at from its line on, however long ago that was.)
  for (const { x, back } of await settleAside({ dir, db })) if (!back) offset = Math.min(offset, x.start);
  const size = ((await there(full(dir, LOG))) || { size: 0 }).size;
  if (size === offset) return 0;
  if (size < offset) return void (await db('optimizeAt', { at: size })) || 0; // the folder's backup, from before the last ones
  const { lines: all, end } = await readLog(dir, offset);
  const lines = await counting(dir, all);
  let n = 0;
  let at = end;
  let rows = [];
  const flush = async () => {
    if (rows.length) n += (await db('optimizeApply', { rows })).photos;
    rows = [];
  };
  for (const x of lines) {
    const [old, now] = [await there(full(dir, x.from)), await there(full(dir, x.to))];
    const m = await db('optimizeMeans', x);
    if (m.now) {
      // Both are there. Edited since, or the new one isn't whole: it is the old one again. Else (a stop between two steps,
      // or an edit that isn't saved to its end yet) it is looked at again later, or going on with the job settles it.
      if (old && ((await again({ dir, db }, x)) || (await kept({ dir, db }, x)))) n++;
      else if (old) at = Math.min(at, x.start);
    } else if (old) {
      if (now) at = Math.min(at, x.start);
      // Stopped before the library was told, and the old one is broken since: the new one is the photo. (Still behind
      // that line: it may be a save that isn't finished.)
      if (now && m.old && (await isWhole(full(dir, x.to), x.bytes, x.fp)) && !(await isWhole(full(dir, x.from), x.was.bytes, x.was.fp).catch(() => true)) && !(await usable(full(dir, x.from)).catch(() => true))) rows.push({ ...x, sure: true });
    }
    // The only new file of a photo that is gone is that photo, damaged or not: Check library says which. In the place of
    // another new file it must be whole.
    else if (now && now.isFile() && now.size === x.bytes && (m.old || (m.earlier && (x.sure || (await isWhole(full(dir, x.to), x.bytes, x.fp)))))) rows.push({ ...x, sure: !!m.earlier });
    else if (await lost(dir, db, x, m)) at = Math.min(at, x.start); // looked for again later
    if (rows.length >= 500) await flush();
  }
  await flush();
  await db('optimizeAt', { at });
  return n;
}

// The name an old file has while it is set aside: what is in it, and which line of the log it belongs to.
const ASIDE = '.was';
const asideName = (x, n = 0) => `${x.was.fp}.${sha(`${x.from}\n${x.to}`).slice(0, 16)}${n ? `.${n}` : ''}${ASIDE}`;
// Where it goes: never over one that is there already (it may be an edit whose name was taken when it was to go back).
async function asideFor(dir, x) {
  for (let n = 0; ; n++) {
    const at = path.join(full(dir, DESK), asideName(x, n));
    if (!(await there(at))) return at;
  }
}
const asideLine = (lines, name) => {
  const plain = name.replace(/^([0-9a-f]{64}\.[0-9a-f]{16})\.\d+(\.was)$/, '$1$2');
  return lines.findLast((x) => asideName(x) === plain);
};

/*
 * Old files set aside by drop() when it was stopped. The new one isn't whole, or the library doesn't mean it: back in
 * their place, and the photo is the old one again. finish: else they go, if they are what the log says (only the job
 * the person said yes to deletes), and backed(x) says so. → { x: the line, back: the photo is that file again, doubt:
 * because it isn't backed up } of those that didn't go and aren't just waiting for the job: without back, their line isn't settled.
 */
async function settleAside({ dir, db, hardLinks = true, finish = false, backed = async () => true }) {
  const names = (await fsp.readdir(full(dir, DESK)).catch(() => [])).filter((n) => n.endsWith(ASIDE));
  const out = [];
  if (!names.length) return out;
  const { lines } = await readLog(dir);
  for (const n of names) {
    const at = path.join(full(dir, DESK), n);
    const x = asideLine(lines, n);
    if (!x) continue; // (not one of ours)
    if ((await F.linkOnTheWay(dir, `${DESK}/${n}`)) || (await F.linkOnTheWay(dir, x.from)) || (await F.linkOnTheWay(dir, x.to))) continue;
    const good = () => isWhole(full(dir, x.to), x.bytes, x.fp);
    let only = false; // the backup doesn't have it
    const safe = async () => !(only = !(await backed(x)));
    if ((await db('optimizeMeans', x)).now && (await good()) && !(await held(db, x))) {
      if (!finish && (await isWhole(at, x.was.bytes, x.was.fp))) continue; // (edited while it lay here: back too)
      if (finish && (await safe()) && (await goneFor(at, x.was.bytes, x.was.fp, async () => (await good()) && safe(), (was) => db('optimizeGone', { file: at, was, x })))) continue;
    }
    const how = await putBack({ dir, db, hardLinks }, at, x).catch((err) => (err.code === 'ENOENT' ? null : Promise.reject(err))); // (null: somebody else just did)
    if (how === null) continue;
    const doubt = how === 'there' && only && (await fullAgain({ dir, db }, x));
    out.push({ x, doubt, back: doubt || how === 'back' || (how === 'there' && (await kept({ dir, db }, x))) });
  }
  return out;
}
// → '': another file has its name now. It stays set aside, and is looked at again the next time. 'back': the photo is that
// file again. 'there': it is in its place, and the photo is still the new one.
async function putBack({ dir, db, hardLinks, optimizer }, at, x) {
  const to = full(dir, x.from);
  for (;;) {
    try {
      await F.place(at, to, { hardLinks });
      break;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      if (await isWhole(to, x.was.bytes, x.was.fp)) {
        if (!(await isWhole(at, x.was.bytes, x.was.fp))) return '';
        await fsp.rm(at); // it is there already
        break;
      }
      const st = await there(to);
      if (st && (!st.isFile() || st.size)) return '';
      await fsp.rm(to, { force: true }); // an empty one: a stop between keeping the name and giving it to the file
    }
  }
  return (await again({ dir, db, optimizer }, x)) ? 'back' : 'there';
}
// Both files of a photo, and the new one isn't whole, or the old one was edited since: the photo is the old one again.
// (Not for one that doesn't open: then the new one is all there is of it.) → was it?
async function again({ dir, db, optimizer }, x) {
  if (!(await db('optimizeMeans', x)).now || !(await there(full(dir, x.from)))) return false;
  const [now, was] = [await isWhole(full(dir, x.to), x.bytes, x.fp), await isWhole(full(dir, x.from), x.was.bytes, x.was.fp)];
  if (now && was) return false; // the job goes on with it
  if (!was && !(await usable(full(dir, x.from), optimizer))) return false;
  return (await db('optimizeRevert', { file: `pv/${x.to}`, was: `pv/${x.from}`, fp: x.fp })).photos > 0;
}

// Kept with the documents by now (optimizeHeld, lib/library-keep.cjs).
const held = (db, x) => db('optimizeHeld', { file: `pv/${x.to}` });
// Then, as long as its full-size file is there, whole, it is that file again, and the smaller one goes. → was it?
const kept = async (on, x) => (await held(on.db, x)) && fullAgain(on, x);
async function fullAgain({ dir, db }, x) {
  if (!(await isWhole(full(dir, x.from), x.was.bytes, x.was.fp))) return false;
  if (!(await db('optimizeRevert', { file: `pv/${x.to}`, was: `pv/${x.from}`, fp: x.fp })).photos) return false;
  await unwantedIn({ dir, db }, x).catch((err) => (isHeld(err) ? false : Promise.reject(err)));
  return true;
}
// A new file nobody wants: gone, unless somebody else's file is there by now, or `also` says no. → was it?
const unwantedIn = ({ dir, db }, x, also = async () => true) => goneFor(full(dir, x.to), x.bytes, x.fp, async () => !(await db('keepNamed', { file: `pv/${x.to}` })) && also());

// share: what the other jobs use too (lib/keep-engine.cjs).
function createOptimize({ db, crash, hardLinks, optimizer = theOptimizer(), share }) {
  const { Stop, ours, still, print, noLink, trouble, progress, note, stop, onHalt } = share;
  async function noDesk(pv) {
    const halves = (await fsp.readdir(full(pv.dir, DESK)).catch(() => [])).filter((n) => n.endsWith(F.TMP_END));
    for (const n of halves) await fsp.rm(path.join(full(pv.dir, DESK), n), { force: true });
    return halves.length > 0;
  }
  const here = (pv) => ({ dir: pv.dir, db, hardLinks, optimizer });
  const whole = async (pv, rel, bytes, fp) => { // (isWhole, but it can be stopped)
    const st = await there(full(pv.dir, rel));
    return !!st && st.isFile() && st.size === bytes && (await print(full(pv.dir, rel))) === fp;
  };
  // The old file, once the library names the new one: gone, unless something has touched it since. It is set aside
  // first and looked at there, so what is deleted is what was looked at. → '' when it is settled,
  // 'later': it is still to go, 'back': the photo is the old file again (edited since, or the new one is lost), 'half': it was
  // edited and doesn't open, perhaps because it is still being saved, 'doubt': the photo is the old file again, because
  // backed(x) says that the backup doesn't have it. That is asked every time before one goes, however it was left.
  const drop = (pv, x, backed) => dropNow(pv, x, backed).catch((err) => (isHeld(err) ? 'later' : Promise.reject(err)));
  async function dropNow(pv, x, backed) {
    await noLink(pv.dir, x.from, new Set());
    await noLink(pv.dir, x.to, new Set());
    const at = full(pv.dir, x.from);
    if (!(await there(at))) return '';
    // Only when the library means the new one, and nothing the old one.
    if ((await db('keepNamed', { file: `pv/${x.from}` })) || !(await db('optimizeMeans', x)).now) return '';
    const back = async () => ((await again(here(pv), x)) ? 'back' : (await there(at)) ? 'half' : '');
    if (!(await whole(pv, x.from, x.was.bytes, x.was.fp)) || !(await whole(pv, x.to, x.bytes, x.fp))) return back();
    if (await kept(here(pv), x)) return 'back';
    if (!(await backed(x))) return (await fullAgain(here(pv), x)) ? 'doubt' : 'later';
    await still(pv, 'source-gone');
    crash('drop');
    const aside = await asideFor(pv.dir, x);
    try {
      await fsp.rename(at, aside);
    } catch {
      return 'later'; // open in another program: the next run tries again
    }
    crash('aside');
    // The last look at the new file, and at the backup, is the last thing before the old one goes.
    try {
      if (await goneFor(aside, x.was.bytes, x.was.fp, async () => (await isWhole(full(pv.dir, x.to), x.bytes, x.fp)) && backed(x), (was) => db('optimizeGone', { file: aside, was, x }))) return (await there(at)) ? 'half' : ''; // (saved anew under that name meanwhile: looked at again)
    } catch {
      /* it can't be read or deleted now */
    }
    if (!(await putBack(here(pv), aside, x))) return 'later'; // edited, or the new one lost, in that very moment
    if (await kept(here(pv), x)) return 'back'; // (or moved to Documents)
    return (await db('optimizeMeans', x)).now ? 'later' : 'back';
  }

  // A line of the log, wherever it was left. → as drop(), or 'stays': the photo is the file it was, edited, or moved to
  // Documents, before the library was told of the new one; 'lost': neither file is there now. reserved: an empty new file is ours (F.place).
  const settle = (pv, x, backed, reserved) => settleNow(pv, x, backed, reserved).catch((err) => (isHeld(err) ? 'later' : Promise.reject(err)));
  async function settleNow(pv, x, backed, reserved = false) {
    if (!(await ours(pv))) throw new Stop('source-gone');
    await noLink(pv.dir, x.from, new Set());
    await noLink(pv.dir, x.to, new Set());
    const now = await there(full(pv.dir, x.to));
    const old = await there(full(pv.dir, x.from));
    if (reserved && now && now.isFile() && !now.size) await fsp.rm(full(pv.dir, x.to), { force: true });
    if (!now || !(await whole(pv, x.to, x.bytes, x.fp))) {
      // (The library means a damaged new file, and the old one doesn't open either, or not yet.)
      if (old) return (await again(here(pv), x)) ? 'back' : (await db('optimizeMeans', x)).now ? 'half' : '';
      return (await lost(pv.dir, db, x, await db('optimizeMeans', x))) ? 'lost' : '';
    }
    const m = await db('optimizeMeans', x);
    if (!m.now) {
      if (!m.old && !m.earlier) return ''; // nobody means it
      const own = !!old && (await whole(pv, x.from, x.was.bytes, x.was.fp));
      if (old && !own && (await usable(full(pv.dir, x.from), optimizer))) return 'stays';
      if (own && m.old && !(await backed(x))) {
        await unwanted(pv, x);
        return 'doubt';
      }
      const { photos } = await db('optimizeApply', { rows: [{ ...x, sure: true, ask: own }] });
      if (!photos && own && m.old) {
        await unwanted(pv, x);
        return 'stays';
      }
    }
    return drop(pv, x, backed);
  }

  const unwanted = (pv, x, also) => unwantedIn(here(pv), x, also);

  // Is the backup's copy that very file, to its last byte? (That it has one of the same name and size says little.)
  // read: those read earlier in this run, as they were then; one that nothing has touched since isn't read again.
  async function inBackup(backup, read, rel, fp, bytes) {
    try {
      await noLink(backup.dir, rel, new Set());
      const was = await facts(full(backup.dir, rel));
      if (was && read.get(rel) === `${fp} ${was}`) return true;
      read.delete(rel);
      if (was && (await whole(backup, rel, bytes, fp)) && (await facts(full(backup.dir, rel))) === was) return !!read.set(rel, `${fp} ${was}`);
    } catch (err) {
      if (err instanceof Stop) throw err;
    }
    if (!(await ours(backup))) throw new Stop('backup-gone');
    return false;
  }

  // before: only what was in the library when the person said yes. backup: the yes was given because it has the full-size
  // photos, so one that it hasn't, whole, stays as it is (doubt). null: the person was told that it may lack some.
  // However it is stopped, the photos whose copy in the backup turned out to be another one go with the answer (doubtNames).
  return async function optimize(args) {
    const differs = new Set();
    try {
      return await optimizeNow({ ...args, differs });
    } catch (err) {
      if (err instanceof Stop) err.more.doubtNames = [...differs].map((rel) => ({ id: null, file: `pv/${rel}` }));
      throw err;
    }
  };
  async function optimizeNow({ pv, before = null, backup = null, differs }) {
    if (!(await ours(pv))) throw new Stop('source-gone');
    if (!(await optimizer.ready())) throw new Stop('no-tool');
    const read = new Map();
    const backed = async (x) => !backup || (await inBackup(backup, read, x.from, x.was.fp, x.was.bytes)) || (differs.add(x.from), false);
    const doubt = note(Infinity); // (all of them: the next backup must look inside each)
    const doubted = new Set();
    const inDoubt = (id, file) => void (doubted.has(file) || (doubted.add(file), doubt.add({ id, file })));
    const known = new Set();
    for (const rel of [`${DESK}/x`, LOG]) await noLink(pv.dir, rel, known);
    const logged = await there(full(pv.dir, LOG));
    if (logged && !logged.isFile()) throw new Error('its log is not a file');
    await fsp.mkdir(full(pv.dir, DESK), { recursive: true });
    await fsp.mkdir(path.dirname(full(pv.dir, LOG)), { recursive: true });
    const half = await noDesk(pv);
    const asides = await settleAside({ ...here(pv), finish: true, backed });
    // What an earlier run was stopped in the middle of.
    const { lines: all, end } = await readLog(pv.dir, await db('optimizeAt', {}));
    const lines = await counting(pv.dir, all);
    let settled = end; // everything in the log before this place is done with
    let behind = false; // it stays behind for another reason than a file in use
    const inUse = []; // files another program holds open: { x: the line, r: the photo, when this run made it }
    for (const { x, back, doubt: only } of asides) {
      if (!back && x.start < settled) (settled = x.start), (behind = true);
      if (only) inDoubt(null, `pv/${x.from}`);
    }
    for (const x of lines) {
      stop();
      const wait = () => (settled = Math.min(settled, x.start));
      const later = () => (wait(), (behind = true));
      try {
        // (Stopped between keeping the name and giving it to the file: only the last line can be that one.)
        const how = await settle(pv, x, backed, half && x.start === all[all.length - 1].start);
        if (['later', 'half'].includes(how)) wait(), inUse.push({ x });
        else if (how === 'lost') later();
        else if (how === 'doubt') inDoubt(null, `pv/${x.from}`);
      } catch (err) {
        await trouble(err, pv, pv); // (the drive's trouble stops the job)
        later();
      }
    }

    const sum = await db('optimizeSum', { before });
    const bar = progress('optimizing', sum.photos, sum.bytes);
    const [missing, changed, failed] = [note(), note(), note()];
    const out = { photos: 0, was: 0, now: 0, kept: 0, doubtNames: doubt.names };
    const namer = F.createNamer(pv.dir, await db('importTaken'));
    const ac = new AbortController();
    const off = onHalt(() => ac.abort());
    const log = await fsp.open(full(pv.dir, LOG), 'a');
    let size = (await log.stat()).size;
    let torn = false; // its last line was cut short: the next one starts on a line of its own
    if (size) {
      const last = Buffer.alloc(1);
      const fh = await fsp.open(full(pv.dir, LOG), 'r');
      await fh.read(last, 0, 1, size - 1).finally(() => fh.close());
      torn = last[0] !== 10;
    }
    // A whole line, on the disk, or an error: nothing is replaced that the log doesn't tell of.
    async function tellLog(x) {
      const b = Buffer.from(`${torn ? '\n' : ''}${JSON.stringify(x)}\n`);
      torn = true;
      for (let w = 0; w < b.length; ) {
        const { bytesWritten } = await log.write(b, w, b.length - w);
        if (!bytesWritten) throw Object.assign(new Error('the log could not be written'), { code: 'ENOSPC' });
        size += bytesWritten;
        w += bytesWritten;
      }
      await log.datasync();
      torn = false;
    }
    let open = settled < end; // a line is still to be settled: the library stays behind it
    if (!open) settled = size;
    let kept = [];
    const tellKept = async () => {
      const rows = kept;
      kept = [];
      if (rows.length) await db('optimizeKept', { rows });
    };
    // One photo at a time takes its place, however many are being made.
    let line = Promise.resolve();
    const inTurn = (fn) => {
      const mine = line.then(fn);
      line = mine.catch(() => {});
      return mine;
    };
    async function replace(r, rel, st, was, made) {
      stop();
      if (!(await ours(pv))) throw new Stop('source-gone');
      const tmp = path.join(full(pv.dir, DESK), `${crypto.randomBytes(8).toString('hex')}${F.TMP_END}`);
      const fp = sha(made);
      try {
        const fh = await fsp.open(tmp, 'wx');
        try {
          crash('tmp');
          for (let w = 0; w < made.length; ) w += (await fh.write(made, w, made.length - w, w)).bytesWritten;
          await fh.sync();
          await fh.utimes(st.atimeMs / 1000, st.mtimeMs / 1000);
        } finally {
          await fh.close();
        }
        if ((await print(tmp)) !== fp) throw Object.assign(new Error('the new file isn’t as it was written'), { code: 'short' });
        crash('copied');
        const now = await there(full(pv.dir, rel));
        if (!now || now.size !== st.size || now.mtimeMs !== st.mtimeMs || now.ctimeMs !== st.ctimeMs) throw Object.assign(new Error('it changed meanwhile'), { code: 'changed' });
        for (;;) {
          // (The name it had when it was optimized before, or a free one.)
          const own = renamed(rel);
          const to = !(await there(full(pv.dir, own))) && (await db('optimizeIts', { file: `pv/${own}`, by: `pv/${rel}` })) ? own : await namer.unique(own);
          const x = { from: rel, to, fp, bytes: made.length, was: { fp: was, bytes: st.size }, at: new Date().toISOString() };
          const start = size;
          await noLink(pv.dir, to, new Set());
          await tellLog(x);
          // From here on the log says something the library may not know: until it is settled, the library stays behind it.
          const pending = () => {
            open = true;
            settled = Math.min(settled, start);
          };
          let placed = false;
          try {
            crash('logged');
            try {
              await F.place(tmp, full(pv.dir, to), { hardLinks, crash });
            } catch (err) {
              if (err.code !== 'EEXIST') throw err;
              namer.refresh(); // somebody took that name meanwhile
              continue;
            }
            placed = true;
            crash('placed');
            // Edited while the new one got its name: the photo stays that file. (Gone, or half saved: the new one is all
            // there is of it, so it goes on.)
            const its = await there(full(pv.dir, rel));
            if (its && (its.size !== st.size || its.mtimeMs !== st.mtimeMs || its.ctimeMs !== st.ctimeMs) && (await usable(full(pv.dir, rel), optimizer))) {
              if (await unwanted(pv, x, () => usable(full(pv.dir, rel), optimizer))) throw Object.assign(new Error('it changed meanwhile'), { code: 'changed' });
              pending(); // one of the two has changed again: looked at once more when the others are done
              return void inUse.push({ x, r });
            }
            // Its name too is on the disk before the library says it, and before the old one goes (a power cut).
            const made1 = await fsp.open(full(pv.dir, to), 'r+');
            await made1.sync().finally(() => made1.close());
            const { photos } = await db('optimizeApply', { rows: [{ ...x, ask: true }], at: open ? undefined : settled });
            crash('stored');
            // The library doesn't mean that photo any more, or it is kept with the documents now: it stays as it was, and the new file isn't wanted.
            if (!photos) {
              await unwanted(pv, x);
              throw Object.assign(new Error('it changed meanwhile'), { code: 'changed' });
            }
            const gone = await drop(pv, x, backed);
            if (gone === 'later' || gone === 'half') {
              pending();
              inUse.push({ x, r });
            } else if (!open) settled = size;
            crash('dropped');
            if (gone === 'back') throw Object.assign(new Error('it changed meanwhile'), { code: 'changed' });
            if (gone === 'doubt') throw Object.assign(new Error('the backup doesn’t have it any more'), { code: 'doubt' });
            return;
          } catch (err) {
            if (['changed', 'doubt'].includes(err.code)) throw err; // (settled: it is the file it was)
            pending();
            // Another program holds one of the two: tried again when the others are done.
            if (placed && isHeld(err)) return void inUse.push({ x, r });
            behind = true;
            throw err;
          }
        }
      } finally {
        await fsp.rm(tmp, { force: true }).catch(() => {});
      }
    }
    async function one(r) {
      const rel = r.file.slice(3);
      let done = r.bytes || 0;
      try {
        stop();
        const at = F.within(pv.dir, rel);
        if (!at) return void missing.add({ id: r.id, file: r.file });
        await noLink(pv.dir, rel, new Set());
        const st = await there(at);
        if (!st || !st.isFile()) {
          if (!(await ours(pv))) throw new Stop('source-gone');
          return void missing.add({ id: r.id, file: r.file });
        }
        crash('read');
        const b = await fsp.readFile(at).catch((err) => Promise.reject(Object.assign(err, { side: 'source' })));
        const was = sha(b);
        // Never in the place of a file that isn't the one that was stored: Check library says what is wrong with it.
        if (r.stored_fp && was !== r.stored_fp) return void changed.add({ id: r.id, file: r.file });
        const made = await optimizer.photo(b, { signal: ac.signal });
        if (!made.bytes) {
          out.kept++;
          kept.push({ file: r.file, why: made.keep });
          if (kept.length >= 50) await tellKept();
          return;
        }
        if (!(await backed({ from: rel, was: { fp: was, bytes: b.length } }))) return void inDoubt(r.id, r.file);
        await inTurn(() => replace(r, rel, st, was, made.bytes));
        out.photos++;
        out.was += b.length;
        out.now += made.bytes.length;
      } catch (err) {
        if (err.code === 'doubt') return void inDoubt(r.id, r.file);
        done = 0;
        if (err.name === 'AbortError') throw new Stop(share.why() || 'you');
        if (err.code === 'no-tool') throw new Stop('no-tool');
        const why = await trouble(err, pv, pv);
        failed.add({ id: r.id, file: r.file, why });
      } finally {
        bar.p.photos = out.photos;
        bar.p.saved = out.was - out.now;
        bar.read(done);
        bar.file();
      }
    }
    try {
      let rows = [];
      let after = '';
      let over = false;
      let asked = null;
      // (Several ask at once: the library is asked once.)
      const next = async () => {
        while (!rows.length && !over) {
          asked = asked || db('optimizeFiles', { after, limit: 200, before }).then((more) => {
            asked = null;
            rows.push(...more);
            if (more.length) after = more[more.length - 1].file;
            else over = true;
          });
          await asked;
        }
        return rows.shift();
      };
      let wrong = null;
      await Promise.all(Array.from({ length: optimizer.lanes + 1 }, async () => {
        try {
          for (let r; !wrong && (r = await next()); ) await one(r);
        } catch (err) {
          wrong = wrong || err; // the others finish the photo they are at, or stop with it
          ac.abort();
        }
      }));
      if (wrong) throw wrong;
      // Often it was only for a moment.
      const mine = new Map(inUse.filter((u) => u.r).map((u) => [`${u.x.from}\n${u.x.to}`, u.r]));
      // undone: what the library has counted as optimized, and isn't (neither of its files opens).
      const undone = { photos: 0, was: 0, now: 0 };
      out.undone = undone;
      const notDone = (x) => {
        if (!mine.delete(`${x.from}\n${x.to}`)) return;
        out.photos--;
        out.was -= x.was.bytes;
        out.now -= x.bytes;
      };
      // Edited by the program that had it open: it is that file again.
      const edited = (x) => {
        changed.add({ id: (mine.get(`${x.from}\n${x.to}`) || { id: null }).id, file: `pv/${x.from}` });
        notDone(x);
      };
      const onlyHere = (x) => {
        inDoubt((mine.get(`${x.from}\n${x.to}`) || { id: null }).id, `pv/${x.from}`);
        notDone(x);
      };
      const neither = async (u) => {
        if ((u.r || (before && u.x.at >= before)) && (await db('optimizeMeans', u.x)).now) undone.photos++, (undone.was += u.x.was.bytes), (undone.now += u.x.bytes);
        notDone(u.x);
      };
      const waited = inUse.length > 0;
      for (let i = 0; inUse.length && i < 6; i++) {
        await new Promise((ok) => setTimeout(ok, 500));
        stop();
        for (const u of inUse.splice(0)) {
          let gone = await settle(pv, u.x, backed);
          // The edit is the photo, and the new file isn't wanted, as long as the edit still opens.
          let cleared = true;
          if (gone === 'stays' && u.r) cleared = await unwanted(pv, u.x, () => usable(full(pv.dir, u.x.from), optimizer)).catch(() => false) || !(await there(full(pv.dir, u.x.to)));
          if (!cleared && i < 5) gone = 'later';
          if (gone === 'later' || (gone === 'half' && i < 5)) inUse.push(u);
          // Still doesn't open: the new file is the photo. But it may be a slow save, so the library stays behind this
          // line, and the next look at the log (heal) or run finds the edit once it is whole.
          else if (gone === 'half') {
            behind = true;
            if (!(await whole(pv, u.x.to, u.x.bytes, u.x.fp))) failed.add({ id: u.r ? u.r.id : null, file: `pv/${u.x.from}`, why: 'changed' });
            else continue;
            await neither(u);
          }
          else if (gone === 'back') edited(u.x);
          else if (gone === 'doubt') onlyHere(u.x);
          else if (gone === 'stays') {
            edited(u.x);
            if (!cleared) behind = true;
          } else if (gone === 'lost') {
            behind = true;
            missing.add({ id: u.r ? u.r.id : null, file: `pv/${u.x.from}` });
            await neither(u);
          } else if (u.r && !(await db('optimizeMeans', u.x)).now) edited(u.x); // settled, and not by the new file
        }
      }
      // An edit that was set aside while another file had its name: back, now that the name is free.
      if (waited) for (const { x, back, doubt: only } of await settleAside({ ...here(pv), finish: true, backed })) {
        if (only) onlyHere(x);
        else if (back) edited(x);
        else (settled = Math.min(settled, x.start)), (behind = true);
      }
      for (const u of inUse) if (!(await db('optimizeMeans', u.x)).now) notDone(u.x);
      if (!behind && !inUse.length) settled = size;
      // Their new files are in use already; the job waits, so that the old ones don't stay for good.
      if (inUse.length) throw new Stop('in-use');
    } catch (err) {
      if (err instanceof Stop) Object.assign(err.more, out);
      throw err;
    } finally {
      off();
      await line;
      await tellKept().catch(() => {});
      await log.close().catch(() => {});
      await db('optimizeAt', { at: settled }).catch(() => {});
      await fsp.rmdir(full(pv.dir, DESK)).catch(() => {});
    }
    bar.tell(true);
    return { ...out, doubt: doubt.count, missing: missing.count, missingNames: missing.names, changed: changed.count, changedNames: changed.names, failed: failed.count, failedNames: failed.names };
  }
}

module.exports = { goneFor, createOptimize, heal, settleAside, readLog, LOG, ASIDE, asideFor, asideLine, DESK };
