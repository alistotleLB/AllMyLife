/*
 * The import itself (docs/plans/photo-library-foundations.md, section E): looks at the folders, plans, copies
 * the files into Photos and Videos, and records them. A video is always an exact copy; a photo is one too, or, when
 * that was chosen (options.optimize), the smaller file the photo optimizer makes of it (lib/optimizer.cjs), straight
 * from the original: no full copy is made first. Runs in its own process (electron/library-worker.cjs),
 * so neither the windows nor the server ever wait for it; the library database stays with its one owner, which
 * is asked through `db(op, args)` (lib/library-import.cjs). The originals are only ever opened for reading.
 *
 *   const engine = createEngine({ db, emit, look, crash });
 *   await engine.plan({ sources, pv, photosDir, side })   → the summary, as JSON text; the plan stays here. side 'doc': an
 *                                                   import begun in Documents: its pictures are kept there, whole
 *   await engine.start({ id, pv, options })         writes the journal, then copies until done or paused
 *   await engine.resume({ id, pv })                 recovers what a stop left behind, and carries on
 *   await engine.halt(why)                          stops between files (half-written copies go), records, answers
 *   await engine.cancel({ id, pv })                 the same, then forgets what wasn't copied yet
 *   await engine.add({ pv, photosDir, tmp, name, print, modified, side })   one picture added to a memory (see add)
 *
 * The order for each file, so a stop anywhere loses and doubles nothing:
 *   journal row ('planned', with its final name) → temp file made for this import only → fingerprint while
 *   copying → flushed, size checked → put in place under its name, never over another file → its details appended
 *   to the import's metadata file → item, albums and 'stored' in one transaction, up to 200 files at a time.
 * On resuming, this import's temp files are removed; a file already in place that nothing records is kept if it
 * is the source's exact copy (or what the optimizer makes of it: the same photo always gives the same bytes), else
 * left alone and the row gets another name.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const M = require('../public/mediameta.js');
const F = require('./pvfolder.cjs');
const { scan, summarize } = require('./scan.cjs');
const { previewOf, firstOf, sameOf, toDocs } = require('./import-preview.cjs');
const { whatIs } = require('./filekind.cjs');
const webmark = require('./webmark.cjs');
const { placeName } = require('./places.cjs');
const { isDoc } = require('./library-sides.cjs');
const docs = require('./docs.cjs');
const { createOptimizer, estimate, renamed, SETTINGS, EXT } = require('./optimizer.cjs');

const fsp = fs.promises;
const QUICK = 64 * 1024; // as in scan.cjs
const PIECE = 16 * 1024; // of a photo the library has, compared in eight places when a folder is looked at
const CHUNK = 1024 * 1024;
const HALT = new Error('halted');
const ADDED = 'Added to memories'; // (names no import takes: F.RESERVED)
const DOCS = 'Documents';
const KNOWN_END = /\.(jpe?g|jpe|jfif|png|gif|webp|avif|bmp|ico|jxl|mp4|m4v|mov|qt|webm)$/i;
const ENDS = { png: '.png', gif: '.gif', webp: '.webp', avif: '.avif', bmp: '.bmp', ico: '.ico', jxl: '.jxl', webm: '.webm' };
const full = (root, rel) => path.join(root, ...rel.split('/'));
const exists = (p) => fsp.lstat(p).catch((err) => (err.code === 'ENOENT' || err.code === 'ENOTDIR' ? null : Promise.reject(err)));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const quickKey = (size, head) => `${size}:${crypto.createHash('sha256').update(head.subarray(0, QUICK)).digest('hex')}`;
const randomId = () => {
  const abc = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let s = 'L';
  for (const b of crypto.randomBytes(15)) s += abc[b % 36];
  return s;
};
const albumId = (dir) => `alb${crypto.createHash('sha256').update(dir.toLowerCase()).digest('hex').slice(0, 24)}`;
// The folder of documents of the same name: another one than the album, or one import would turn it into the other.
const folderId = (dir) => albumId(dir).replace('alb', 'fld');
const offsetText = (m) => (m == null ? null : `${m < 0 ? '-' : '+'}${String(Math.floor(Math.abs(m) / 60)).padStart(2, '0')}:${String(Math.abs(m) % 60).padStart(2, '0')}`);
// An optimized photo's name (renamed) with its own ending again.
const withEnd = (rel, from) => rel.replace(/\.[^./]+$/, '') + path.posix.extname(from);
const mtimeOf = (st) => Math.trunc(st.mtimeMs);
const near = (a, b) => b != null && Math.abs(a - b) <= 2000; // (exFAT keeps every other second)
// Is a stored photo or video as old as when it was stored, and not one the last full check found damaged? Then a few pieces of it
// are enough. If not, it is read whole.
const asStored = (st, mtime, bad) => !bad && near(st.mtimeMs, mtime);
// The same place on the same drive, whatever letter the drive has today.
// What is on the disk under a name of Photos and Videos; one that would lead out of it is refused.
function spot(root, rel) {
  const at = F.within(root, rel);
  if (!at) throw Object.assign(new Error('bad name'), { code: 'link' });
  return at;
}
const samePlace = (a, volA, b, volB) => !!a && !!b && (volA && volB ? volA === volB && F.fold(a.replace(/^[a-z]:/i, '')) === F.fold(b.replace(/^[a-z]:/i, '')) : F.samePath(a, b));

async function readHead(fh, size) {
  const b = Buffer.allocUnsafe(Math.min(M.HEAD, size));
  let got = 0;
  while (got < b.length) {
    const { bytesRead } = await fh.read(b, got, b.length - got, got);
    if (!bytesRead) break;
    got += bytesRead;
  }
  return b.subarray(0, got);
}
// What a file said about itself, as it goes into the metadata file: blocks of bytes as base64.
const plain = (_k, v) => {
  if (typeof v === 'bigint') return String(v);
  if (v && v.type === 'Buffer' && Array.isArray(v.data)) return { base64: Buffer.from(v.data).toString('base64') };
  if (ArrayBuffer.isView(v)) return { base64: Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString('base64') };
  return v;
};

function createEngine({ db, emit = () => {}, look = null, crash = () => {}, concurrency = 2, group = 200, every = 2000, hardLinks = true, optimizer = createOptimizer() }) {
  // The last plan. A folder of `left` keeps its own files out, not those of the folders in it:
  // { mark, side, parts: [{ source, vol, node, items, links, unreadable }], known, across, left: Set of paths, ms, before }
  let planned = null;
  let running = null; // { id, halt(why), over: Promise }
  let scanning = null; // AbortController
  let starting = null; // { why, over }: the journal is being written; a pause asked for then takes effect right after

  // ─── the first look ───
  // keep: the names of the sources of the last plan that stay; `sources` join them. Until that is done, and when
  // it is stopped, the last plan is still there. tick, files: see choose().
  async function plan({ sources, photosDir, pvDir = null, keep = null, tick = [], files = [], side = null }) {
    const old = keep ? planned : null;
    if (old) side = old.side; // (what joins a list goes where the list goes)
    if (keep && !old) throw Object.assign(new Error('Choose what to import first.'), { status: 409 });
    if (!keep) planned = null;
    const ac = (scanning = new AbortController());
    const vols = sources.map((s) => F.volumeOf(s.root) || '');
    try {
      const s = await scan(sources, { signal: ac.signal, concurrency: 4, side, onProgress: (p) => emit({ ...p, phase: p.phase === 'list' ? 'listing' : 'reading' }) });
      const items = s.items;
      const stop = () => {
        if (ac.signal.aborted) throw Object.assign(new Error('The scan was cancelled.'), { name: 'AbortError' });
      };
      // Only a picture or a video can be one of the pictures AllMyLife had before its first import; and only one as long.
      const sizes = new Set(items.filter((x) => x.status === 'import' && x.kind !== 'document').map((x) => x.size));
      await printStored({ photosDir, sizes, signal: ac.signal });
      // What AllMyLife has already, by quick key.
      const had = new Map(); // quick key -> what the library has under it
      const keys = [...new Set(items.filter((x) => x.status === 'import').map((x) => x.key))];
      for (let i = 0; i < keys.length; i += 500) {
        for (const [key, list] of Object.entries(await db('importQuick', { keys: keys.slice(i, i + 500) }))) had.set(key, list);
        stop();
      }
      if (ac.signal.aborted) throw Object.assign(new Error('The scan was cancelled.'), { name: 'AbortError' }); // the plan there was is the plan
      const top = (p) => p.split('/')[0]; // a source's name is its own
      const parts = sources.map((source, i) => ({ source, vol: vols[i], node: s.albums.children[i], items: [], links: [], unreadable: [] }));
      const named = new Map(parts.map((p) => [p.source.name, p]));
      for (const it of items) parts[it.source].items.push(it);
      for (const x of s.links) named.get(top(x)).links.push(x);
      for (const x of s.unreadable) named.get(top(x.path)).unreadable.push(x);
      const next = { side, parts, known: {}, across: new Set(), left: new Set(), asLast: new Set(), ms: s.ms, before: null };
      // What was left out the last time this very folder was imported stays out, new folders in it too.
      const past = await db('importSources');
      for (const p of parts) {
        const its = p.source.files ? [] : past.filter((b) => !b.loose && samePlace(b.path, b.volume, p.source.root, p.vol));
        const last = its[its.length - 1];
        p.docsOut = side !== 'doc' && !!(its.filter((b) => b.docsOut !== undefined).pop() || {}).docsOut; // (its documents, too)
        const nodes = new Map(); // (by path in any capitals; the first of two that differ only in those)
        if (last && last.left && last.left.length) for (const n of foldersOf(p.node)) if (!nodes.has(F.fold(n.path))) nodes.set(F.fold(n.path), n);
        for (const [rel, whole] of (last && last.left) || []) {
          const node = nodes.get(F.fold(`${p.source.name}${rel}`));
          for (const n of node ? (whole ? foldersOf(node) : [node]) : []) next.left.add(n.path), next.asLast.add(n.path);
        }
      }
      if (ac.signal.aborted) throw Object.assign(new Error('The scan was cancelled.'), { name: 'AbortError' });
      if (old) {
        next.parts = [...old.parts.filter((p) => keep.includes(p.source.name)), ...parts];
        next.known = { ...old.known };
        next.across = new Set(old.across);
        next.before = { ...old, before: null };
        // A folder on the list that is inside a new one: what was left out of it stays left out.
        for (const p of old.parts) {
          const stays = next.parts.includes(p) || (!!p.source.files && parts.some((n) => n.source.files && n.source.name === p.source.name)); // the last: more files of the same folder
          const at = stays ? p.source.name : placeIn(parts, p.source.root);
          // Behind a link, or in a folder Windows keeps closed: what is on the list would be lost.
          if (!stays && (!hasFolder(parts, at || '') || closed(parts, p, at))) throw wrong(`AllMyLife can’t get to “${p.source.name}” through that folder. Take it off the list first, then add the other one.`);
          // (On the list, so wanted: what the last import left out of it doesn't count.)
          if (!stays && !p.source.files) for (const x of next.left) if (F.fold(x) === F.fold(at) || F.fold(x).startsWith(`${F.fold(at)}/`)) next.left.delete(x);
          if (stays) for (const x of old.asLast) if (top(x) === p.source.name) next.asLast.add(x);
          if (stays || !p.source.files) for (const x of old.left) if (top(x) === p.source.name) next.left.add(`${at}${x.slice(p.source.name.length)}`);
        }
      }
      await compare(next, had, { pvDir, dataDir: path.dirname(photosDir), stop });
      for (const dir of tick) canTick(next.parts, dir);
      next.can = await optimizer.ready();
      stop(); // (cancelled meanwhile: the plan there was is the plan)
      planned = next;
      return choose({ tick, files, joined: true }).text;
    } finally {
      if (scanning === ac) scanning = null;
    }
  }
  // The library's files under one key: those on this side first, or the same picture would count as being on the other.
  const ownFirst = (list, side) => [...list].sort((a, b) => (a[0] === 'deleted') - (b[0] === 'deleted') || (a[2] === !!side ? 0 : 1) - (b[2] === !!side ? 0 : 1));
  // A file of the library: its folder, and its name in it.
  const rootOf = (file, { pvDir, dataDir }) => (file.startsWith('pv/') ? [pvDir, file.slice(3)] : [dataDir, file]);
  /*
   * What of this the library has (had), as the copying will find it (twinOf). As soon as either file is on the documents
   * side, they are the same only when all of both is: two versions of a contract, or two scans, can begin alike and be as
   * long. Such a file, and one that begins like another one here that goes to Documents, is read whole, and is known by that
   * from now on (same). So the number on the button is the number that comes in.
   * Of two photos (or videos), the quick key and a few small pieces along both are enough, as long as both files are as old
   * as the library says; the copying looks closer. The library's file must still be whole (standsFor): a good original of a
   * damaged one comes in, as a photo of its own.
   */
  async function compare(next, had, { pvDir, dataDir, stop }) {
    const all = next.parts.flatMap((p) => p.items.filter((it) => it.status === 'import').map((it) => [p, it, toDocs(it, next.side)]));
    const plainDirs = new Set(); // (see linkOnTheWay)
    const looked = new Map(); // the library's files, looked at once each
    // One whose own file has gone is copied again. With its folder away (undefined), the library is believed.
    const its = (file) => {
      const [root, rel] = rootOf(file, { pvDir, dataDir });
      if (!root) return undefined;
      return looked.get(file) || looked.set(file, F.stored(root, rel, plainDirs)).get(file);
    };
    const at = (p, it) => full(p.source.root, it.path.slice(p.source.name.length + 1));
    // The whole fingerprint of a file being brought in, read once. null: it can't be read now.
    const mine = new Map();
    const printOfIt = (p, it) => mine.get(it) || mine.set(it, fingerprint(at(p, it), stop).catch((err) => (err.name === 'AbortError' ? Promise.reject(err) : null))).get(it);
    // Is x (its) still the file that this photo or video gave the library, or would? fh: the photo, open; null: it can't be
    // read now, and the library is believed (the copying will say so).
    const standsFor = async (x, [, , , stored, bytes, src, mtime, from, vol, bad], p, it, fh) => {
      if (!x || !fh) return true;
      const same = near(Date.parse(it.modified), mtime);
      const isIt = async (fp) => [null, fp].includes(await printOfIt(p, it));
      // Made smaller: nothing of it is like the original, so it must be all as it was stored. And this is that original: the
      // very file it came from, untouched, or one with its fingerprint.
      if (src && src !== stored) {
        if ((bytes != null && x.st.size !== bytes) || (stored && (await printAt(x.at, x.st, stop)) !== stored)) return false;
        return (same && samePlace(from, vol, at(p, it), p.vol)) || isIt(src);
      }
      if (x.st.size !== it.size || !(await alike(fh, x.at, it.size, PIECE).catch(() => true))) return false;
      const theirs = asStored(x.st, mtime, bad) && stored ? stored : await printAt(x.at, x.st, stop);
      if (!theirs || (stored && theirs !== stored)) return false;
      // (Between those pieces a photo can be another one: a picture without compression that was touched up. Not a video: too
      // much to read for what can't be.)
      return (same && samePlace(from, vol, at(p, it), p.vol)) || (stored && it.kind === 'video') || isIt(theirs);
    };
    const whole = new Set(); // photos that begin like something kept with the documents
    const seen = all.filter(([, it, doc]) => !doc && !it.same && had.has(it.key));
    let nth = 0;
    await Promise.all(Array.from({ length: 8 }, async () => {
      while (nth < seen.length) {
        const [p, it] = seen[nth++];
        if (nth % 50 === 0) emit({ phase: 'comparing', done: nth, total: seen.length });
        stop();
        let fh;
        try {
          for (const one of ownFirst(had.get(it.key), null)) {
            const [state, file, doc] = one;
            const x = await its(file);
            if (x === null) continue;
            if (doc) {
              whole.add(it);
              break;
            }
            if (fh === undefined) fh = await fsp.open(at(p, it), 'r').catch(() => null);
            if (!(await standsFor(x, one, p, it, fh))) continue;
            it.same = `${it.key}:${file}`;
            next.known[it.same] = state;
            break;
          }
        } finally {
          if (fh) await fh.close().catch(() => {});
        }
      }
    }));
    const times = new Map();
    for (const [, it, doc] of all) if (doc) times.set(it.key, (times.get(it.key) || 0) + 1);
    const todo = all.filter(([, it, doc]) => !it.same && (doc ? had.has(it.key) || (it.size > QUICK && times.get(it.key) > 1) : whole.has(it)));
    const prints = new Map(); // the library's files, read once each
    const printOf = (at) => prints.get(at) || prints.set(at, fingerprint(at, stop)).get(at);
    for (const [i, [p, it, toDoc]] of todo.entries()) {
      if (i % 20 === 0) emit({ phase: 'comparing', done: i, total: todo.length });
      stop();
      const fp = await printOfIt(p, it);
      if (!fp) continue; // (it can't be read now: the copying will say so)
      it.same = `${it.key}:${fp}`;
      for (const one of ownFirst(had.get(it.key) || [], toDoc ? 'doc' : null)) {
        const [state, file, doc, stored] = one;
        const x = await its(file);
        if (x === null) continue;
        if (toDoc || doc) {
          // Its own file, as it is now: one edited in another program since is another document.
          const theirs = !x ? stored : x.st.size === it.size ? await printOf(x.at).catch((err) => (err.name === 'AbortError' ? Promise.reject(err) : null)) : null;
          if (theirs !== fp) continue;
        } else {
          const fh = await fsp.open(at(p, it), 'r').catch(() => null);
          if (!(await standsFor(x, one, p, it, fh).finally(() => fh && fh.close().catch(() => {})))) continue;
        }
        next.known[it.same] = state;
        if (doc !== toDoc) next.across.add(it.same);
        break;
      }
    }
  }
  const wrong = (message) => Object.assign(new Error(message), { status: 422 });
  const hasFolder = (parts, at) => parts.some((p) => foldersOf(p.node).some((n) => F.fold(n.path) === F.fold(at)));
  // Something in this part of the plan could be read when it was looked at by itself, and can't through these.
  function closed(parts, p, at) {
    const k = F.fold(at);
    const before = new Set(p.unreadable.map((x) => F.fold(`${at}${x.path.slice(p.source.name.length)}`)));
    const under = (x) => x === k || (!p.source.files && x.startsWith(`${k}/`));
    return parts.some((n) => n.unreadable.some((x) => under(F.fold(x.path)) && !before.has(F.fold(x.path))));
  }
  // What to say of single files whose folder is on the list, when they don't come in with it; else null.
  function missed({ parts, left }, files) {
    if (!files.length) return null;
    const have = new Set(parts.filter((p) => !p.source.files).flatMap((p) => p.items.map((it) => F.fold(it.path))));
    const out = new Set([...left].map(F.fold));
    const at = (file) => F.fold(placeIn(parts, path.dirname(file)) || '');
    const lost = (list, one, more) => (!list.length ? '' : list.length > 1 ? `${list.length} files weren’t added: ${more}` : `“${path.basename(list[0])}” wasn’t added: ${one}`);
    const isOut = files.filter((x) => out.has(at(x)));
    const isNew = files.filter((x) => !out.has(at(x)) && !have.has(`${at(x)}/${F.fold(path.basename(x))}`));
    return [
      lost(isOut, 'its folder is on the list, but left out. Tick it in “Choose subfolders…”.', 'their folder is on the list, but left out. Tick it in “Choose subfolders…”.'),
      lost(isNew, 'AllMyLife didn’t find it when it looked through its folder. Take that folder off the list, then add it again.', 'AllMyLife didn’t find them when it looked through their folder. Take that folder off the list, then add it again.'),
    ].filter(Boolean).join(' ') || null;
  }
  function canTick(parts, dir) {
    if (!hasFolder(parts, placeIn(parts, dir) || '')) throw wrong(`AllMyLife didn’t find “${path.basename(dir)}” when it looked through the folder around it. Take that one off the list, then add this one.`);
  }
  // The path, as the plan has it, of a folder inside one of these sources.
  function placeIn(parts, dir) {
    const p = parts.find((x) => !x.source.files && (F.samePath(x.source.root, dir) || F.inside(dir, x.source.root)));
    const rel = p && path.relative(p.source.root, dir).split(path.sep).filter(Boolean).join('/');
    return p ? `${p.source.name}${rel ? `/${rel}` : ''}` : null;
  }
  const foldersOf = (node) => [node, ...node.children.flatMap(foldersOf)];
  /*
   * What of the plan comes in → { text: the summary again, changed, missed }. Nothing changed: no text, and the plan
   * keeps its mark.
   *   left   every folder whose own files stay out          keep   the names of the sources that stay on the list
   *   tick   folders (full paths) that come in after all, with everything in them
   *   files  single files from a folder on the list: missed says which of them don't come in
   *   back   the mark of the plan before the last folders joined: that one again
   */
  function choose({ left = null, keep = null, tick = [], files = [], back = null, joined = false }) {
    if (!planned || running || starting) throw Object.assign(new Error('Choose what to import first.'), { status: 409 });
    if (back && planned.mark !== back && planned.before && planned.before.mark === back) planned = planned.before;
    const parts = keep ? planned.parts.filter((p) => keep.includes(p.source.name)) : planned.parts;
    const real = new Set(parts.flatMap((p) => foldersOf(p.node)).map((n) => n.path));
    const all = new Map([...real].map((x) => [F.fold(x), x])); // the same folder in any capitals
    const was = planned.left;
    const now = new Set([...(left || was)].map((x) => (real.has(x) ? x : all.get(F.fold(x)))).filter(Boolean));
    for (const dir of tick) {
      canTick(parts, dir);
      const at = placeIn(parts, dir);
      const k = at && F.fold(at);
      if (k) for (const x of now) if (F.fold(x) === k || F.fold(x).startsWith(`${k}/`)) now.delete(x);
    }
    const changed = now.size !== was.size || [...now].some((x) => !was.has(x));
    const lost = missed({ parts, left: now }, files);
    if (!changed && !joined && !left && !keep && !back) return { text: null, changed, missed: lost };
    // Folders that are only ticked can be stopped too, like those that are looked at first.
    const before = joined ? planned.before : tick.length ? { ...planned, before: null } : null;
    planned = { ...planned, parts, left: now, before, mark: crypto.randomBytes(8).toString('hex') };
    return { text: sum(lost), changed, missed: lost };
  }
  // All there is in these folders, and what of it is left out: { files, bytes, out: its files, names: of the folders,
  // list: source name -> [[path in it, whole: with every folder in it]…] }.
  function leftOut({ parts, left }) {
    const o = { files: 0, bytes: 0, out: 0, names: [], list: Object.create(null) }; // (a folder can be called “constructor”)
    const walk = (n, p) => {
      const all = foldersOf(n);
      const whole = all.every((x) => left.has(x.path));
      if (whole || left.has(n.path)) {
        o.names.push(n.name);
        (o.list[p.source.name] = o.list[p.source.name] || []).push([n.path.slice(p.source.name.length), whole]);
      }
      if (!whole) for (const c of n.children) walk(c, p);
    };
    for (const p of parts) {
      for (const n of foldersOf(p.node)) {
        o.files += n.files;
        o.bytes += n.bytes;
        if (left.has(n.path)) o.out += n.files;
      }
      walk(p.node, p);
    }
    return o;
  }
  // The summary the drawer shows, of what comes in.
  function sum(lost) {
    const { side, parts, known, across, left, asLast, ms, mark, can } = planned;
    const sources = parts.map((p) => p.source);
    const nodes = parts.flatMap((p) => foldersOf(p.node));
    const isFolder = new Set(nodes.map((n) => n.path));
    const out = (p) => left.has(isFolder.has(p) ? p : p.slice(0, p.lastIndexOf('/')));
    const items = parts.flatMap((p, i) => p.items.filter((it) => ((it.source = i), !left.has(it.folder))));
    const s = summarize({
      root: null, ms, items, left, side,
      tree: { name: '', path: '', photos: 0, videos: 0, documents: 0, files: 0, bytes: 0, total: null, children: parts.map((p) => p.node) },
      links: parts.flatMap((p) => p.links).filter((x) => !out(x)),
      unreadable: parts.flatMap((p) => p.unreadable).filter((x) => !out(x.path)),
      folders: nodes.filter((n) => !left.has(n.path)).length - parts.filter((p) => !left.has(p.node.path)).length,
    });
    const seen = new Set();
    const already = { files: 0, bytes: 0, deleted: 0, twice: 0 };
    let need = 0;
    const docs = { need: 0, files: 0 }; // of it, what the documents take
    const opt = { can, photos: 0, bytes: 0, about: 0 }; // the photos the optimizer would take: how many, their size, and about what is left of it
    let nameDays = 0;
    for (const it of items) {
      if (it.status !== 'import') {
        if (it.status === 'sidecar') need += it.size;
        continue;
      }
      if (it.nameDate && !it.taken) nameDays++;
      const same = sameOf(it);
      if (known[same]) {
        already.files++;
        already.bytes += it.size;
        if (known[same] === 'deleted') already.deleted++;
      } else if (seen.has(same)) already.twice++;
      else {
        need += it.size;
        if (it.kind === 'document') {
          docs.need += it.size;
          docs.files++;
        } else if (side !== 'doc' && optimizer.wants(it)) {
          opt.photos++;
          opt.bytes += it.size;
          opt.about += estimate({ size: it.size, w: it.width, h: it.height });
        }
      }
      seen.add(same);
    }
    const room = (n, files = seen.size) => Math.ceil(n * 1.03) + files * 80000;
    // Were they left out the last time these folders were imported?
    const withDocs = parts.filter((p) => p.items.some((it) => it.status === 'import' && it.kind === 'document' && !left.has(it.folder)));
    const docsAsLast = !!withDocs.length && withDocs.every((p) => p.docsOut);
    // About: so a little more is asked for than it should take. A drive that fills up all the same pauses the import.
    opt.need = Math.min(room(need), room(need - opt.bytes + opt.about * 1.15));
    const { items: _items, root: _root, ...rest } = s;
    crash('looked');
    return JSON.stringify({ ...rest, side, mark, missed: lost, left: [...left], asLast: [...left].filter((x) => asLast.has(x)), folder: (({ list, ...o }) => o)(leftOut(planned)), sources: sources.map((x) => ({ name: x.name, path: x.root, loose: !!x.files })), already, fresh: previewOf(items, known, sources, { side, across }), nameDates: nameDays, need: room(need), docNeed: room(docs.need, docs.files), docsAsLast, opt });
  }
  /*
   * Quick keys for the pictures AllMyLife had before its first import (photos/), kept once found. sizes: only for those as
   * long as one of these, for no other one can be the same file; the others aren't even opened. null: for all of them.
   */
  const lengths = new Map(); // an old picture's file -> how long it is: not asked again for every file added to a memory (at worst, a second copy)
  async function printStored({ photosDir, sizes = null, signal, tell = emit }) {
    if (sizes && !sizes.size) return;
    let after = '';
    let done = 0;
    const one = async (x) => {
      const at = path.join(photosDir, x.file.slice(7));
      let fh = null;
      try {
        if (sizes) {
          if (!lengths.has(x.file)) lengths.set(x.file, (await fsp.stat(at)).size);
          if (!sizes.has(lengths.get(x.file))) return null;
        }
        fh = await fsp.open(at, 'r');
        const { size } = await fh.stat();
        const row = { id: x.id, quick_key: quickKey(size, await readHead(fh, size)) };
        tell({ phase: 'prints', done: ++done });
        return row;
      } catch {
        return null; // a picture whose file is missing has nothing to compare
      } finally {
        if (fh) await fh.close().catch(() => {});
      }
    };
    for (;;) {
      const list = await db('importPrintsTodo', { after, limit: 500 });
      if (!list.length) return;
      after = list[list.length - 1].id;
      const rows = [];
      const old = list.filter((x) => x.file.startsWith('photos/'));
      for (let i = 0; i < old.length; i += 16) {
        if (signal.aborted) throw Object.assign(new Error('The scan was cancelled.'), { name: 'AbortError' });
        rows.push(...(await Promise.all(old.slice(i, i + 16).map(one))).filter(Boolean));
      }
      if (rows.length) await db('importPrints', { rows });
    }
  }

  // ─── planning: the journal ───
  function start(args) {
    if (!planned) throw Object.assign(new Error('Choose what to import first.'), { status: 409 });
    if (running || starting) throw Object.assign(new Error('An import is under way.'), { status: 409 });
    if (args.mark && args.mark !== planned.mark) throw Object.assign(new Error('What to import has changed. Look at it again.'), { status: 409 });
    const me = (starting = { why: null, over: null });
    me.over = write(args).then(
      () => {
        starting = null;
        return run({ ...args, why: me.why });
      },
      async (err) => {
        await db('importDrop', { id: args.id }).catch(() => {}); // half a journal is never continued
        starting = null;
        throw err;
      },
    );
    return me.over;
  }
  async function write({ id, pv, options = {} }) {
    // A source nothing comes from isn't part of the import: its drive may go.
    const parts = planned.parts.filter((p) => foldersOf(p.node).some((n) => !planned.left.has(n.path)));
    if (!parts.length) throw Object.assign(new Error('Choose what to import first.'), { status: 409 });
    const sources = parts.map((p) => p.source);
    const vols = parts.map((p) => p.vol);
    const items = parts.flatMap((p, i) => p.items.filter((it) => ((it.source = i), !planned.left.has(it.folder))));
    // Where each source goes: where it went last time, else a folder of its own.
    const before = await db('importSources');
    const names = await db('importTaken');
    const { side } = planned;
    const docsOut = side !== 'doc' && options.documents === false;
    const tops = new Set([...F.RESERVED, ...before.map((s) => s.dest), ...names.map((n) => n.split('/')[0])].map((s) => String(s).toLowerCase()));
    // Its documents go to a folder of the same name in Documents/, whatever its photos' folder is called.
    const docTops = new Set([...before.map((s) => s.docs), ...names.filter((n) => F.fold(n).startsWith(F.fold(`${DOCS}/`))).map((n) => n.split('/')[1])].filter(Boolean).map((s) => String(s).toLowerCase()));
    const nameIn = (used, s) => {
      for (let n = 1; ; n++) {
        const as = F.cleanPart(n > 1 ? `${s.name} (${n})` : s.name);
        if (used.has(as.toLowerCase())) continue;
        used.add(as.toLowerCase());
        return as;
      }
    };
    const list = [];
    // The sources something is read from: the drive of one that only has documents that are left out may be away.
    const reads = new Set(items.filter((it) => it.status === 'sidecar' || (it.status === 'import' && !(docsOut && it.kind === 'document'))).map((it) => it.source));
    for (const [i, s] of sources.entries()) {
      const volume = vols[i];
      if (reads.has(i) && (F.volumeOf(s.root) || '') !== volume) throw Object.assign(new Error('The drive you chose isn’t connected any more. Choose the folder again.'), { status: 409 });
      const its = [...before, ...list].filter((b) => samePlace(b.path, b.volume, s.root, volume));
      const same = its.find((b) => b.dest);
      const dest = same ? same.dest : nameIn(tops, s);
      // (Windows' own Documents folder: its photos can't go to Documents, but their album is called that.)
      const album = same ? same.album : F.RESERVED.has(F.cleanPart(s.name).toLowerCase()) ? F.cleanPart(s.name) : undefined;
      list.push({ name: s.name, path: s.root, volume, dest, album, docs: (its.find((b) => b.docs) || {}).docs || nameIn(docTops, s), docsOut: side === 'doc' ? undefined : docsOut, loose: !!s.files });
    }
    // (side 'doc': an import begun in Documents; its photos are kept there, whole, and nothing of it goes on the timeline)
    const on = side !== 'doc';
    const opt = { albums: options.albums !== false, timeline: on && !!options.timeline, uncertain: on && !!options.uncertain, nameDates: on && !!options.nameDates, optimize: on && !!options.optimize, side: side || undefined, documents: docsOut ? false : undefined };
    if (opt.optimize && !(await optimizer.ready())) throw wrong('AllMyLife can’t optimize photos on this computer. Choose “Exact copies”.');
    const { list: leftList, ...whole } = leftOut(planned);
    for (const s of list) if (leftList[s.name]) s.left = leftList[s.name]; // for the next time (see plan)
    const first = firstOf(items);
    // Two of the same are copied at the same moment, and either may be the one that is kept: the day is the first one's by
    // path, as the preview has it, whatever name the other has. But two photos can begin alike and be as long, and each has
    // its own day then. Which it is, the copying sees (dayIn): alike, those that look the same, by path, each with its day,
    // unless they all have the same day.
    const dayOfThe = (it) => {
      const n = (!toDocs(it, side) && !it.taken && opt.nameDates && it.nameDate) || undefined;
      return { t: opt.timeline && (n || (it.taken && (it.takenSure || it.dayAgrees || opt.uncertain))) ? 1 : undefined, n, d: it.dayAgrees ? 1 : undefined };
    };
    const alikes = new Map(); // sameOf -> its files, by path
    for (const it of items) if (it.status === 'import') alikes.has(sameOf(it)) ? alikes.get(sameOf(it)).push(it) : alikes.set(sameOf(it), [it]);
    const alike = [];
    for (const its of alikes.values()) if (its.length > 1) {
      const l = its.sort((a, b) => (a.path < b.path ? -1 : 1)).map((x) => ({ r: x.path, ...dayOfThe(x) }));
      if (l.some((x) => x.t !== l[0].t || x.n !== l[0].n || x.d !== l[0].d)) alike.push(l);
    }
    await db('importBegin', { id, source: list, info: { options: opt, folder: whole, alike } });
    const namer = F.createNamer(pv.dir, names);
    let rows = [];
    let done = 0;
    const put = async (row) => {
      rows.push(row);
      done++;
      if (rows.length < 1000) return;
      await db('importRows', { id, rows });
      rows = [];
      emit({ phase: 'preparing', done, total: items.length });
    };
    for (const it of items) {
      const src = list[it.source];
      const rest = F.cleanRel(it.path.slice(src.name.length + 1));
      const doc = toDocs(it, side);
      const dest = doc && it.status === 'import' ? `${DOCS}/${src.docs}/${rest}` : `${src.dest}/${rest}`;
      const mtime = Date.parse(it.modified) || 0;
      if (it.status === 'sidecar') {
        const at = await sidecarSpot(pv.dir, `${F.HOME}/sidecars/${dest}`, full(sources[it.source].root, it.path.slice(src.name.length + 1)), it.size, namer);
        await put(at ? [it.path, at, it.size, mtime, JSON.stringify({ k: 'sidecar' })] : [it.path, 'sidecar']);
      } else if (it.status === 'import' && docsOut && it.kind === 'document') await put([it.path, 'docs-out']);
      else if (it.status === 'import') {
        // o: as far as the look can tell nothing new, only an album more: not one of those the button promised.
        const o = planned.known[sameOf(it)] || first.get(sameOf(it)) !== it.path ? 1 : undefined;
        const { t, n, d } = dayOfThe(it);
        // An optimized photo has another ending, and nobody knows its size yet.
        const to = opt.optimize && optimizer.wants(it) ? await namer.unique(renamed(dest)) : await namer.unique(dest, it.size);
        await put([it.path, to, it.size, mtime, JSON.stringify({ k: it.kind, s: doc && it.kind !== 'document' ? 1 : undefined, t, n: n ? 1 : undefined, d, o })]);
      } else await put([it.path, `${it.status === 'waiting' ? 'waiting' : 'not'}:${it.reason || 'could not be read'}`]);
    }
    if (rows.length) await db('importRows', { id, rows });
    crash('planned');
    planned = null;
  }
  // Where a sidecar goes, or null when the very same one is kept already.
  async function sidecarSpot(root, rel, file, size, namer) {
    const cut = rel.length - path.posix.extname(rel).length;
    for (let n = 1; n < 1000; n++) {
      const at = full(root, n > 1 ? `${rel.slice(0, cut)} (${n})${rel.slice(cut)}` : rel);
      const st = await exists(at);
      if (!st) break;
      if (st.size === size && (await fingerprint(at)) === (await fingerprint(file).catch(() => ''))) return null;
    }
    return namer.unique(rel);
  }
  async function fingerprint(file, stop = () => {}) {
    const fh = await fsp.open(file, 'r');
    try {
      const h = crypto.createHash('sha256');
      const b = Buffer.allocUnsafe(CHUNK);
      for (;;) {
        stop();
        const { bytesRead } = await fh.read(b, 0, CHUNK, null);
        if (!bytesRead) return h.digest('hex');
        h.update(b.subarray(0, bytesRead));
      }
    } finally {
      await fh.close().catch(() => {});
    }
  }

  // The same bytes in eight places along both files, the very end included.
  async function alike(fh, at, size, piece = QUICK) {
    const other = await fsp.open(at, 'r').catch(() => null);
    if (!other) return false;
    try {
      const [a, b] = [Buffer.alloc(piece), Buffer.alloc(piece)];
      for (let i = 0; i < 8; i++) {
        const from = Math.round((Math.max(0, size - piece) * i) / 7);
        const [x, y] = await Promise.all([fh.read(a, 0, piece, from), other.read(b, 0, piece, from).catch(() => ({ bytesRead: -1 }))]);
        if (x.bytesRead !== y.bytesRead || a.compare(b, 0, y.bytesRead, 0, x.bytesRead)) return false;
      }
      return true;
    } finally {
      await other.close().catch(() => {});
    }
  }

  /*
   * The whole fingerprint of one of the library's files, read once as long as the file is as it was (size and times): of
   * a thousand scans that begin alike, each would be read a thousand times. null: it can't be read now (another program has
   * it), which says nothing about the file being brought in, so that one is copied.
   */
  const prints = new Map(); // path -> { was, fp }
  async function printAt(at, st, stop) {
    const was = `${st.size}:${st.mtimeMs}:${st.ctimeMs}:${st.ino}`;
    const had = prints.get(at);
    if (had && had.was === was) return had.fp;
    try {
      const fp = await fingerprint(at, stop);
      if (Date.now() - Math.max(st.mtimeMs, st.ctimeMs) > 3000) prints.set(at, { was, fp }); // (written just now, it could change again and keep its time)
      return fp;
    } catch (err) {
      if (err === HALT || err.name === 'AbortError') throw err;
      return null;
    }
  }

  // The first of `list` (items of the library) that is this very file, or null. fp(): the source's whole fingerprint. at: where
  // it is, when all of it was compared.
  // docSide: it is wanted among the documents: a photo that was made smaller is no stand-in for a scan.
  async function twinOf(pv, list, from, fp, stop, docSide = false) {
    for (const x of list) {
      const its = await F.stored(...rootOf(x.file, { pvDir: pv.dir, dataDir: pv.dataDir }));
      if (!its) continue; // its file is gone: a new copy is made
      const { at, st } = its;
      // Two versions of a contract, or two scans, can differ in one word: both are read whole, whatever is written down about them.
      if (docSide || isDoc(x)) {
        if (st.size !== from.size || (await printAt(at, st, stop)) !== (await fp())) continue;
        return { item: x, at, same: x.src_mtime === from.mtime && samePlace(x.src_path, x.src_volume, from.path, from.volume) };
      }
      // An exact copy must still be one (the drive, or another program, may have changed it since), an optimized one as long as it was.
      const exact = !x.src_fp || x.src_fp === x.stored_fp;
      if (st.size !== (exact || x.bytes == null ? (exact ? from.size : st.size) : x.bytes)) continue;
      const still = exact ? (await alike(from.fh, at, from.size)) && (!x.stored_fp || asStored(st, x.src_mtime, x.bad) || (await printAt(at, st, stop)) === x.stored_fp) : !x.stored_fp || (await printAt(at, st, stop)) === x.stored_fp;
      // The very file it came from, untouched since: a few pieces of both are compared, not all of a long video. (An
      // optimized photo has nothing to compare with: all of the source is read, for its fingerprint.)
      if (exact && samePlace(x.src_path, x.src_volume, from.path, from.volume) && x.src_size === from.size && x.src_mtime === from.mtime && still) return { item: x, same: true };
      const mine = await fp();
      if (still && (x.src_fp === mine || x.stored_fp === mine)) return { item: x, same: !exact && x.src_mtime === from.mtime && samePlace(x.src_path, x.src_volume, from.path, from.volume) };
      if (!x.src_fp && !x.stored_fp) {
        const theirs = await printAt(at, st, stop);
        if (!theirs) continue;
        await db('importPrints', { rows: [{ id: x.id, stored_fp: theirs }] });
        if (theirs === mine) return { item: x };
      }
    }
    return null;
  }

  // ─── one picture, or one document, added to a memory ───
  /*
   * `tmp` (a path in Photos and Videos) holds the whole file as the page sent it; print is its fingerprint. A file the
   * library has already is not kept twice: → { id, known: true }. Else it goes under its own name into
   * ADDED/<year>/<month>/ by the date it was taken, or ADDED/No date/: → { id, known: false }. Its item is written first,
   * marked absent, so no file is ever there without one; the memory's Undo step brings it in. One a memory was
   * given before and lost again by an Undo (absent, its file still here) is used again.
   * side 'doc': for the memory's documents. A document (lib/docs.cjs), or a picture, which is then kept with the documents
   * and never made smaller; anything else is refused: → { no: why }. A picture the library has on its other side isn't
   * moved: → elsewhere, that side.
   */
  /*
   * What the optimizer makes of an open photo: { bytes, print, opt: 'yes' }, or { opt: 'no:<why>' } when it stays as it
   * is; src: the original's own bytes and fingerprint, read whole on the way. null: the tools can't be started (it can
   * be tried again later, from Settings).
   */
  async function optimized(fh, st, { signal, stop = () => {} } = {}) {
    if (st.size > 200 * CHUNK) return { opt: 'no:too big' };
    const b = Buffer.allocUnsafe(st.size);
    let n = 0;
    while (n < b.length) {
      stop();
      const { bytesRead } = await fh.read(b, n, Math.min(CHUNK, b.length - n), n);
      if (!bytesRead) break;
      n += bytesRead;
    }
    const src = { bytes: b.subarray(0, n), print: sha(b.subarray(0, n)) };
    crash('optimize');
    try {
      const r = await optimizer.photo(src.bytes, { signal });
      return r.bytes ? { bytes: r.bytes, how: r.how, print: sha(r.bytes), opt: 'yes', src } : { opt: `no:${r.keep}`, src };
    } catch (err) {
      if (!['no-tool', 'slow'].includes(err.code)) throw err;
      return { opt: null, src };
    }
  }
  // For the details file: how the stored file was made, when it isn't the exact copy.
  const how = (r) => (r && r.bytes ? { stored: { as: SETTINGS.format, ...r.how, size: r.bytes.length, sha256: r.print } } : {});
  let printing = null; // the quick keys of all the pictures already here, once per process and after the first one added
  let printed = false;
  let addedMeta = Promise.resolve(); // one line of details after the other
  const adding = new Map(); // quick key -> its turn: the same picture twice goes one after the other
  // zone: the mark its own file had (lib/webmark.cjs), when the page could tell.
  async function add({ pv, photosDir, tmp, name, print, modified, side = null, zone = null }) {
    const id = randomId();
    const doc = side === 'doc';
    const at = spot(pv.dir, tmp);
    let fh = null;
    let free = null;
    try {
      fh = await fsp.open(at, 'r+');
      await fh.sync();
      if (doc) await webmark.mark(at, zone);
      if (modified) await fh.utimes(new Date(modified), new Date(modified));
      const st = await fh.stat();
      const head = await readHead(fh, st.size);
      const key = quickKey(st.size, head);
      const { rec, ...as } = await whatIs(fh, { size: st.size, head, file: at, name, side });
      const is = rec.kind === 'document' && as.status === 'import' ? rec : null;
      if (doc && !is && (as.status !== 'import' || rec.kind !== 'photo')) return { no: as.status === 'import' ? 'video' : as.status === 'waiting' ? 'later' : 'not-a-document' };
      if (!doc && is) throw Object.assign(new Error('That is a document. Add it to the memory’s documents'), { status: 415 });
      if (!is && as.status !== 'import') throw Object.assign(new Error(as.reason || 'AllMyLife can’t store that kind of file'), { status: 415 });
      // A name that doesn't say what it is (a pasted picture's) gets its ending, or no program could show it.
      if (!is && !KNOWN_END.test(name)) name += ENDS[rec.format] || (rec.kind === 'video' ? '.mp4' : '.jpg');
      // The old pictures as long as this one first, for it is waited for; then all of them, so that the next one needn't.
      if (!is && !printed) {
        const all = (sizes) => printStored({ photosDir, sizes, signal: new AbortController().signal, tell: () => {} });
        await all(new Set([st.size])).catch(() => {});
        printing = printing || all(null).then(() => (printed = true), () => (printing = null));
      }
      const given = name;
      while (adding.has(key)) await adding.get(key);
      adding.set(key, new Promise((r) => (free = () => (adding.delete(key), r()))));
      const from = { path: '', volume: null, size: st.size, mtime: mtimeOf(st), fh };
      // (Of its own side first. One an Undo took away is only used again on the side it was added to: made smaller, or not.)
      const all = (await db('importCandidates', { key, added: true })).filter((x) => !x.absent || isDoc(x) === doc);
      const have = await twinOf(pv, [...all.filter((x) => isDoc(x) === doc), ...all.filter((x) => isDoc(x) !== doc)], from, async () => print, () => {}, doc);
      if (have && doc && isDoc(have.item)) await webmark.lend(at, have.at);
      if (have) return { id: have.item.id, known: !have.item.absent, ...(isDoc(have.item) !== doc ? { elsewhere: doc ? 'photos' : 'documents' } : {}) };
      const said = is ? await docs.look(at, is.format).catch(() => ({})) : null;
      const item = { id, kind: is ? 'document' : rec.kind, origin: 'memory', state: 'stored', ...(is ? { format: is.format, pages: said.pages || null, on_timeline: 0, ...dateOf(said) } : details(rec, {}, name)), ...(doc ? { name: plainName(given) } : {}), ...(doc && !is ? { shelf: 'doc' } : {}), bytes: st.size, src_size: st.size, src_mtime: mtimeOf(st), quick_key: key, src_fp: print, stored_fp: print, ...(is ? {} : { shows: 1 }), added_at: new Date().toISOString() };
      // Optimized like an imported one: the smaller file takes the place of the page's in its temp file.
      const small = !doc && optimizer.wants(rec) && (await optimizer.ready()) ? await optimized(fh, st) : null;
      if (small) item.opt = small.opt;
      if (small && small.bytes) {
        for (let w = 0; w < small.bytes.length; ) w += (await fh.write(small.bytes, w, small.bytes.length - w, w)).bytesWritten;
        await fh.truncate(small.bytes.length);
        await fh.sync();
        await fh.utimes(st.atime, st.mtime);
        name = renamed(name);
        Object.assign(item, { bytes: small.bytes.length, stored_fp: small.print });
      }
      const day = /^(\d{4})-(\d\d)/.exec(item.taken || '');
      const want = `${ADDED}/${day ? `${day[1]}/${day[2]}` : 'No date'}/${F.cleanPart(name)}`;
      const line = Buffer.from(`${JSON.stringify({ item: id, from: given, size: st.size, modified: st.mtime.toISOString(), imported: item.added_at, sha256: print, ...how(small), says: is ? { format: is.format, made: said.made, title: said.title, pages: said.pages } : rec }, plain)}\n`);
      item.meta_ref = await (addedMeta = addedMeta.catch(() => {}).then(async () => {
        const rel = `${F.HOME}/meta/added.jsonl`;
        if (await F.linkOnTheWay(pv.dir, rel)) throw Object.assign(new Error('a link'), { code: 'link' });
        await fsp.mkdir(path.dirname(full(pv.dir, rel)), { recursive: true });
        const out = await fsp.open(full(pv.dir, rel), 'a');
        try {
          const { size } = await out.stat();
          await out.appendFile(line);
          return `added:${size}`;
        } finally {
          await out.close().catch(() => {});
        }
      }));
      const names = F.createNamer(pv.dir, await db('importTaken', { under: `${ADDED}/` }));
      let placed = false;
      try {
        while (!placed) {
          names.refresh();
          const dest = await names.unique(want);
          if (await F.linkOnTheWay(pv.dir, dest)) throw Object.assign(new Error('a link'), { code: 'link' });
          await db('importAdded', { id, item: { ...item, file: `pv/${dest}` } });
          crash('added');
          await fsp.mkdir(path.dirname(spot(pv.dir, dest)), { recursive: true });
          if (fh) await fh.close(); // (Windows moves no file that is open)
          fh = null;
          try {
            await place(at, spot(pv.dir, dest));
            placed = true;
          } catch (err) {
            if (err.code !== 'EEXIST') throw err; // someone put a file there meanwhile: another name
          }
        }
      } finally {
        if (!placed) await db('importAdded', { id, item: null }).catch(() => {});
      }
      return { id, known: false };
    } catch (err) {
      if (err.code === 'link') throw Object.assign(new Error('its folder in Photos and Videos is a link to another place'), { status: 409 });
      if (err.code === 'ENOSPC') throw Object.assign(new Error('the drive is full'), { status: 507 });
      throw err;
    } finally {
      if (fh) await fh.close().catch(() => {});
      await fsp.rm(at, { force: true }).catch(() => {});
      if (free) free();
    }
  }

  // ─── copying ───
  const resume = ({ id, pv }) => run({ id, pv, again: true });
  /*
   * Copies what the journal still lists, two files at a time. `adopt`: only settles files a stop left in
   * place without a record (before a cancel); nothing new is copied.
   * → { state: 'done' | 'paused', why }
   */
  function run({ id, pv, again = false, adopt = false, why = null }) {
    if (running) return Promise.reject(Object.assign(new Error('An import is under way.'), { status: 409 }));
    let halted = why;
    let wake;
    const halting = new Promise((r) => (wake = r));
    const ac = new AbortController();
    const me = { id, halt: (w) => ((halted = halted || w), wake(null), ac.abort()) };
    running = me;
    me.over = work().finally(() => {
      running = null;
    });
    return me.over;

    async function work() {
      const imp = await db('importGet', { id });
      if (!imp) throw Object.assign(new Error('That import isn’t there any more.'), { status: 404 });
      const opt = imp.info.options || {};
      const grown = new Map(); // a length no look asked for -> its old pictures, looked at once
      const stop = () => {
        if (halted) throw HALT;
      };
      // The sources as they are today (a drive may be back under another letter).
      const src = imp.sources.map((s) => ({ ...s, now: F.findOnVolume(s.path, s.volume) }));
      const here = () => !!(F.readMark(pv.dir) && F.readMark(pv.dir).id === pv.id);
      if (!here()) halted = 'dest-gone';
      else if (!halted && !adopt && src.some((s) => !s.now)) {
        // (Only documents that were left out, or copied whole: that drive may go.)
        const needs = new Set(await db('importWaitsFor', { id }));
        if (src.some((s) => !s.now && needs.has(s.name))) halted = 'source-gone';
      }
      if (!adopt) await db('importState', { id, state: halted ? 'paused' : 'running', info: { why: halted } });
      if (halted) return { state: 'paused', why: halted };
      crash('running');
      const placed = []; // in place already, but not recorded: settled before anything new is copied
      if (again) await sweep(id, pv, stop, placed).catch((err) => (err === HALT ? null : Promise.reject(err)));

      const c = imp.counts;
      const p = { done: c.stored, total: c.stored + c.planned, bytes: c.storedBytes, bytesTotal: c.storedBytes + c.plannedBytes, news: { ...c.news } };
      const { news } = p; // the new photos and videos: what the person sees counted
      // What became of one file: new or not after all. n: how many of its bytes are counted already.
      let swapped = c.swapped || 0;
      const settle = (row, info, f, n = 0) => {
        if (info.k === 'sidecar') return;
        const isNew = f.why === null;
        const kind = f.item ? f.item.kind : info.k;
        const of = kind === 'video' ? 'videos' : f.item ? isDoc(f.item) && 'documents' : (kind === 'document' || info.s) && 'documents';
        if (isNew) {
          news.done++;
          if (of) news[of]++;
          news.bytes += row.src_size - (info.o ? 0 : n);
        } else if (!info.o) news.bytes -= n;
        // Two of the same, copied at the same moment: either may be the one kept, and it still counts once.
        if (isNew && info.o) return void swapped++;
        if (isNew || info.o) return;
        if (swapped) return void swapped--;
        news.total--;
        news.bytesTotal -= row.src_size;
        if (of) news[`${of}Total`]--;
      };
      const marks = [{ t: Date.now(), b: p.bytes }]; // for the time left, over the last half minute
      let told = 0;
      const tell = (force) => {
        const t = Date.now();
        if (!force && t - told < 250) return;
        told = t;
        if (t - marks[marks.length - 1].t > 1000) marks.push({ t, b: p.bytes });
        while (marks.length > 2 && t - marks[0].t > 30000) marks.shift();
        const secs = (t - marks[0].t) / 1000;
        const rate = secs > 3 ? (p.bytes - marks[0].b) / secs : 0;
        if (!adopt) emit({ phase: 'copying', ...p, secondsLeft: rate > 0 ? Math.max(0, Math.round((p.bytesTotal - p.bytes) / rate)) : null });
      };

      let names = null; // made only when a name turns out to be taken
      const newName = async (rel, dest) => {
        if (!names) names = F.createNamer(pv.dir, await db('importTaken'));
        names.refresh();
        const at = await names.unique(dest);
        await db('importRedest', { id, rel, dest: at });
        return at;
      };
      // Several photos are optimized at once; the exact copies still go two at a time, or a slow drive jumps about.
      const workers = opt.optimize ? Math.max(concurrency, optimizer.lanes + 1) : concurrency;
      let copying = 0;
      const queue = [];
      const copyTurn = async () => {
        if (copying >= concurrency) await new Promise((r) => queue.push(r));
        else copying++;
        return () => (queue.length ? queue.shift()() : copying--);
      };
      const claims = new Map(); // quick key -> its turn: two files that may be the same go one after the other
      const claim = async (key) => {
        while (claims.has(key)) await claims.get(key);
        let free;
        claims.set(key, new Promise((r) => (free = r)));
        return () => (claims.delete(key), free());
      };
      const alikes = new Map(); // a file -> those that look the same, itself among them (see write)
      for (const l of imp.info.alike || []) for (const x of l) alikes.set(x.r, l);
      const leads = new Map(); // one of those -> its fingerprint, read once; of one that was copied, that of the copy
      const leadPrint = (rel) => {
        const s = src.find((x) => rel.startsWith(`${x.name}/`));
        if (!leads.has(rel)) leads.set(rel, s && s.now ? fingerprint(full(s.now, rel.slice(s.name.length + 1)), stop).catch((err) => (err === HALT ? Promise.reject(err) : null)) : null);
        return leads.get(rel);
      };
      // The day a file gets: that of the first before it that is the very same now, else its own.
      const dayIn = async (rel, info, whole) => {
        for (const { r, t, n, d } of alikes.get(rel) || []) {
          if (r === rel) break;
          const fp = await leadPrint(r);
          if (fp && fp === (await whole())) return { ...info, t, n, d };
        }
        return info;
      };
      const fresh = new Map(); // quick key -> new items not recorded yet
      const made = new Set(); // albums made in this run
      const plainDirs = new Set(); // folders of Photos and Videos seen not to be links
      const metaFile = path.join(pv.dir, F.HOME, 'meta', `${id}.jsonl`);
      let pending = [];
      let fails = [];
      let since = 0;
      let storing = Promise.resolve();
      let badWrites = 0;

      // The albums a file's folder needs, outermost first: its source's folder, and each folder down to it.
      // For a document they are folders of documents.
      const albumsOf = (s, rel, docs) => {
        const out = [];
        const idOf = docs ? folderId : albumId;
        const kind = docs ? 'doc' : 'import';
        let dir = (docs && s.docs) || s.dest;
        out.push({ id: idOf(dir), parent: null, name: docs ? dir : s.album || dir, kind });
        for (const part of rel.split('/').slice(1, -1)) {
          const parent = idOf(dir);
          dir += `/${F.cleanPart(part)}`;
          out.push({ id: idOf(dir), parent, name: part, kind });
        }
        return out;
      };
      // Those an item goes into. One the library keeps on the other side than this import brings it to joins none.
      const joins = (s, rel, x) => {
        const docs = toDocs(x, opt.side);
        return opt.albums && !s.loose && isDoc(x) === docs ? albumsOf(s, rel, docs) : null;
      };
      const record = (f) => {
        if (!pending.length) since = Date.now();
        pending.push(f);
        p.done++;
        tell();
        if (pending.length >= group || Date.now() - since > every) flush();
      };
      // One group: its metadata lines on the disk first, then everything about it in one transaction.
      function flush() {
        const batch = pending;
        const failed = fails;
        pending = [];
        fails = [];
        if (!batch.length && !failed.length) return storing;
        storing = storing.then(async () => {
          if (!here()) throw new Error('the folder is gone');
          if (failed.length) await db('importFailed', { id, list: failed });
          if (!batch.length) return;
          const lines = batch.filter((f) => f.meta);
          if (lines.length) {
            await fsp.mkdir(path.dirname(metaFile), { recursive: true });
            const fh = await fsp.open(metaFile, 'a');
            try {
              let at = (await fh.stat()).size;
              const out = [];
              for (const f of lines) {
                const b = Buffer.from(`${JSON.stringify(f.meta, plain)}\n`);
                if (f.item) f.item.meta_ref = `${id}:${at}`;
                at += b.length;
                out.push(b);
              }
              await fh.appendFile(Buffer.concat(out));
              await fh.sync();
            } finally {
              await fh.close().catch(() => {});
            }
          }
          crash('meta');
          const albums = [];
          for (const f of batch) for (const a of f.albums || []) if (!made.has(a.id)) {
            made.add(a.id);
            albums.push(a);
          }
          const { unmade } = await db('importStore', { id, albums, files: batch.map(({ rel, why, item, itemId, back, side, name, onTimeline, nameDate, albums: al }) => ({ rel, why, item, itemId, back, side, name, onTimeline, nameDate, album: al && al.length ? al[al.length - 1].id : null })) });
          for (const x of unmade) made.delete(x); // (what was to be in them moved to the other side meanwhile)
          crash('stored');
          for (const f of batch) if (f.key) {
            const left = (fresh.get(f.key) || []).filter((x) => x !== f.item);
            if (left.length) fresh.set(f.key, left);
            else fresh.delete(f.key);
          }
          emit({ stored: true });
        });
        storing.catch((err) => me.halt(err.code === 'ENOSPC' ? 'disk-full' : here() ? 'stopped' : 'dest-gone'));
        return storing;
      }

      // (One on the side this import brings it to goes first.)
      const twin = async (key, from, fp, doc) => {
        // (Exact copies were chosen: a smaller one that a removed import left in Recently deleted doesn't come back for one.)
        const small = (x) => !opt.optimize && !!x.deleted_at && String(x.last_by).startsWith('removed:') && !!x.src_fp && x.src_fp !== x.stored_fp;
        const all = [...(fresh.get(key) || []), ...(await db('importCandidates', { key })).filter((x) => !small(x))];
        const away = (x) => (isDoc(x) === doc ? 0 : 1);
        return twinOf(pv, all.sort((a, b) => !!a.deleted_at - !!b.deleted_at || away(a) - away(b)), from, fp, stop, doc);
      };

      async function one(row) {
        const s = src.find((x) => row.rel.startsWith(`${x.name}/`));
        const info = JSON.parse(row.info || '{}');
        const fresh1 = info.k !== 'sidecar' && !info.o; // one of the new ones
        const add = (f) => (settle(row, info, f, counted), record(f));
        const inside = row.rel.slice(s.name.length + 1);
        let dest = row.dest;
        // Settling needs the original, to know the file is its copy; without it the file just stays in the folder.
        if (adopt && !(s.now && (await exists(spot(pv.dir, dest)).catch(() => null)))) return;
        if (!s.now) return void me.halt('source-gone');
        const file = full(s.now, inside);
        let side = 'source'; // whose fault an error is
        let fh = null;
        let free = null;
        let counted = 0; // bytes of this file in the progress so far
        const count = (n) => {
          counted += n;
          p.bytes += n;
          if (fresh1) news.bytes += n;
          tell();
        };
        try {
          for (let tries = 1; ; tries++) {
            stop();
            side = 'source';
            // Still the same two drives and folders? Another drive may have taken a letter since the last file.
            if (!here()) return void me.halt('dest-gone');
            if (F.findOnVolume(s.path, s.volume) !== s.now) return void me.halt('source-gone');
            fh = await fsp.open(file, 'r');
            const st = await fh.stat();
            const head = await readHead(fh, st.size);
            const key = quickKey(st.size, head);
            let fp = null;
            const whole = async () => (fp = fp || (await fingerprint(file, stop)));
            let rec = null;
            let kind = info.k;
            if (kind !== 'sidecar') {
              const as = await whatIs(fh, { size: st.size, head, file, name: path.basename(file), side: opt.side });
              rec = as.rec;
              // Changed since it was looked at, and no longer something this version stores.
              if (as.status !== 'import') return add({ rel: row.rel, why: `${as.status === 'waiting' ? 'waiting' : 'not'}:${as.reason}` });
              kind = rec.kind;
              const doc = toDocs(rec, opt.side);
              // A document where the look saw a photo, or the other way: it was never agreed to, and its place is another one.
              if (doc !== (info.k === 'document' || !!info.s)) return add({ rel: row.rel, why: 'not:changed since it was looked at' });
              if (!free) free = await claim(key);
              const from = { path: s.path === s.now ? file : full(s.path, inside), volume: s.volume, size: st.size, mtime: mtimeOf(st), fh };
              // As long as something else than when it was looked at, or a document then: the old pictures of that size weren't.
              if ((st.size !== row.src_size || info.k === 'document') && rec.kind !== 'document') {
                if (!grown.has(st.size)) grown.set(st.size, printStored({ photosDir: path.join(pv.dataDir, 'photos'), sizes: new Set([st.size]), signal: ac.signal, tell: () => {} }));
                await grown.get(st.size).catch((err) => { grown.delete(st.size); stop(); throw err; });
              }
              const day = await dayIn(row.rel, info, whole);
              const have = await twin(key, from, whole, doc);
              if (have) {
                let x = have.item;
                if (doc && isDoc(x)) await webmark.lend(file, have.at);
                p.bytesTotal -= row.src_size;
                p.bytes -= counted;
                const back = !!x.deleted_at && String(x.last_by).startsWith('removed:');
                // Its import was removed, so it comes back where this one puts it.
                const to = back && isDoc(x) !== doc ? { side: doc ? 'doc' : 'photos', name: doc ? plainName(path.basename(file)) : null } : {};
                if (to.side) x = { ...x, shelf: doc ? 'doc' : null };
                // On its way back: a second copy of it finds it here already.
                if (back) fresh.set(key, [{ ...x, deleted_at: null, last_by: `import:${id}` }, ...(fresh.get(key) || [])]);
                const meta = have.same ? null : { item: x.id, ...about(row, from, st, rec, fp) };
                if (x.deleted_at && !back) return add({ rel: row.rel, why: 'deleted', itemId: x.id, meta });
                return add({ rel: row.rel, why: back ? null : 'already', itemId: x.id, back, ...to, onTimeline: !!day.t, nameDate: back ? dayOf(day, M.taken(rec, { name: path.basename(file) })) : null, albums: joins(s, row.rel, x), meta });
              }
              // (A document's pages, and what a PDF says of itself, are read once more afterwards: lib/imports.cjs, docLooks.)
              const said = kind === 'document' ? await docs.look(file, rec.format).catch(() => ({})) : null;
              if (said) Object.assign(rec, { made: said.made, title: said.title, pages: said.pages });
              const its = said ? { format: rec.format, pages: said.pages || null, on_timeline: 0, ...dateOf(said) } : details(rec, day, path.basename(file));
              const item = { id: randomId(), kind, origin: `import:${id}`, state: 'stored', ...its, bytes: st.size, src_path: from.path, src_volume: from.volume || null, src_size: from.size, src_mtime: from.mtime, quick_key: key, added_at: new Date().toISOString(), ...(doc ? { name: plainName(path.basename(file)), ...(kind === 'photo' ? { shelf: 'doc' } : {}) } : {}) };
              // A video is played for a moment first: one this computer can't play waits for a later version.
              if (kind === 'video' && look && !adopt) {
                const r = await Promise.race([halting, look({ id: item.id, kind, file, audio: !!(rec.video && rec.video.audioCodec) })]);
                stop();
                if (r && r.shows === 0) {
                  p.bytesTotal -= row.src_size;
                  return add({ rel: row.rel, why: `waiting:${r.why || 'does not play on this computer'}` });
                }
                if (r) for (const c of ['shows', 'poster', 'w', 'h', 'secs']) if (r[c] != null) item[c] = r[c];
              }
              let small = null;
              if (opt.optimize && optimizer.wants(rec)) {
                small = await optimized(fh, st, { signal: ac.signal, stop }).catch((err) => Promise.reject(err.name === 'AbortError' ? HALT : err));
                stop();
              }
              // Its ending says what it is: the plan's name, or the same with the other ending.
              const end = small && small.bytes ? renamed(dest) : opt.optimize && optimizer.wants(rec) && dest.endsWith(EXT) ? withEnd(dest, F.cleanRel(inside)) : dest;
              if (end !== dest) dest = await newName(row.rel, end);
              const done = small && small.bytes ? null : await copyTurn();
              const got = await put(whole, small && (small.bytes ? small : small.src)).finally(done || (() => {}));
              if (!got) {
                await fh.close();
                fh = null;
                if (tries < 3) continue;
                throw Object.assign(new Error('changed'), { code: 'changed' });
              }
              if (small) item.opt = small.opt;
              Object.assign(item, { file: `pv/${dest}`, src_fp: small && small.src ? small.src.print : got, stored_fp: got, ...(small && small.bytes ? { bytes: small.bytes.length } : {}) });
              if (alikes.has(row.rel)) leads.set(row.rel, item.src_fp);
              const f = { rel: row.rel, why: null, item, key, albums: joins(s, row.rel, item), meta: { item: item.id, ...about(row, from, st, rec, item.src_fp), ...how(small) } };
              if (!fresh.has(key)) fresh.set(key, []);
              fresh.get(key).push(item);
              return add(f);
            }
            if (!(await put(whole))) {
              await fh.close();
              fh = null;
              if (tries < 3) continue;
              throw Object.assign(new Error('changed'), { code: 'changed' });
            }
            return add({ rel: row.rel, why: 'sidecar' });

            // The copy under its own name → its fingerprint, or null when the source changed meanwhile. ready: { bytes,
            // print, src }, what is to be stored, when it is in memory already; else the source is copied as it is.
            async function put(whole, ready = null) {
              const size = ready ? ready.bytes.length : st.size;
              const from = ready && ready.src ? ready.src : ready;
              if (from && from.bytes.length !== st.size) return null; // (it got shorter or longer while it was read)
              side = 'dest';
              let at = spot(pv.dir, dest);
              if (await F.linkOnTheWay(pv.dir, dest, plainDirs)) throw Object.assign(new Error('a link'), { code: 'link' });
              const there = await exists(at);
              if (there) {
                // Left by a stop, or by an older library: ours if it is the exact same file. Never written over.
                if (there.isFile() && there.size === size) {
                  const theirs = await fingerprint(at, stop);
                  side = 'source';
                  if (theirs === (ready ? ready.print : await whole())) {
                    count(st.size);
                    return theirs;
                  }
                  side = 'dest';
                }
                if (adopt) throw HALT;
                dest = await newName(row.rel, dest);
                at = full(pv.dir, dest);
              }
              if (adopt) throw HALT;
              const tmp = full(pv.dir, F.tmpFor(dest, id));
              await fsp.mkdir(path.dirname(at), { recursive: true }).catch((err) => (err.code === 'EEXIST' ? null : Promise.reject(err)));
              await fsp.rm(tmp, { force: true });
              let placed = false;
              try {
                const h = crypto.createHash('sha256');
                const out = await fsp.open(tmp, 'wx'); // never opens a file that is there
                let n = 0;
                try {
                  for (; ready && n < size; ) {
                    stop();
                    n += (await out.write(ready.bytes, n, Math.min(CHUNK, size - n), n)).bytesWritten;
                    crash('tmp');
                  }
                  if (ready) count(st.size);
                  const b = ready ? null : Buffer.allocUnsafe(Math.min(CHUNK, Math.max(1, st.size)));
                  while (b) {
                    stop();
                    side = 'source';
                    const { bytesRead } = await fh.read(b, 0, b.length, n);
                    if (!bytesRead) break;
                    side = 'dest';
                    h.update(b.subarray(0, bytesRead));
                    for (let w = 0; w < bytesRead; ) w += (await out.write(b, w, bytesRead - w, n + w)).bytesWritten;
                    n += bytesRead;
                    count(bytesRead);
                    crash('tmp');
                  }
                  side = 'dest';
                  if (rec && toDocs(rec, opt.side)) await webmark.carry(file, tmp);
                  await out.sync();
                  await out.utimes(st.atime, st.mtime);
                  if ((await out.stat()).size !== n) throw Object.assign(new Error('the copy is not whole'), { code: 'short' });
                } finally {
                  await out.close().catch(() => {});
                }
                side = 'source';
                const now = await fh.stat();
                if (n !== size || now.size !== st.size || now.mtimeMs !== st.mtimeMs) {
                  p.bytes -= counted;
                  if (fresh1) news.bytes -= counted;
                  counted = 0;
                  return null;
                }
                side = 'dest';
                crash('copied');
                for (;;) {
                  try {
                    await place(tmp, at);
                    break;
                  } catch (err) {
                    if (err.code !== 'EEXIST') throw err;
                    dest = await newName(row.rel, dest); // someone put a file there meanwhile
                    at = full(pv.dir, dest);
                    await fsp.mkdir(path.dirname(at), { recursive: true });
                  }
                }
                placed = true;
                badWrites = 0;
                crash('placed');
                return ready ? ready.print : h.digest('hex');
              } finally {
                if (!placed) await fsp.rm(tmp, { force: true }).catch(() => {});
              }
            }
          }
        } catch (err) {
          p.bytes -= counted;
          if (fresh1) news.bytes -= counted;
          if (err === HALT || halted) return;
          const why = await reason(err, side, s);
          if (why.pause) return void me.halt(why.pause);
          fails.push([row.rel, why.fail]);
          p.failed = (p.failed || 0) + 1;
          p.done++;
          p.bytesTotal -= row.src_size;
          tell();
        } finally {
          if (fh) await fh.close().catch(() => {});
          if (free) free();
        }
      }
      // An error is either the drive's (the import pauses, and can go on) or that one file's (it is listed).
      async function reason(err, side, s) {
        if (err.code === 'ENOSPC') return { pause: 'disk-full' };
        if (err.code === 'link') return { fail: 'its folder in Photos and Videos is a link to another place' };
        if (err.status === 423 || err.status === 503) return { pause: 'stopped' };
        if (!here()) return { pause: 'dest-gone' };
        const now = F.findOnVolume(s.path, s.volume);
        if (!now || now !== s.now || !(await fsp.readdir(now).then(() => true, () => false))) return { pause: 'source-gone' };
        if (side === 'dest' && ++badWrites >= 5) return { pause: 'dest-error' };
        const text = { ENOENT: 'it is not there any more', EACCES: 'Windows would not let AllMyLife read it', EPERM: 'Windows would not let AllMyLife read it', EBUSY: 'another program is using it', changed: 'it kept changing while it was copied' };
        return { fail: side === 'dest' ? 'its copy could not be written' : text[err.code] || 'it could not be read' };
      }

      const settled = new Set(placed.map((r) => r.rel));
      let page = [];
      let after = '';
      let end = false;
      let loading = null;
      const next = async () => {
        while (!page.length && !end && !halted) {
          loading = loading || db('importTodo', { id, after, limit: 500 }).then((r) => {
            page = r.filter((x) => !settled.has(x.rel));
            loading = null;
            if (r.length) after = r[r.length - 1].rel;
            else end = true;
          });
          await loading;
        }
        return halted ? null : page.shift() || null;
      };
      let broke = null;
      tell(true);
      const pass = async (take) => {
        await Promise.all(Array.from({ length: workers }, async () => {
          try {
            for (let row; (row = await take()); ) await one(row);
          } catch (err) {
            broke = broke || err;
            me.halt('stopped');
          }
        }));
        await flush().catch((err) => (broke = broke || err));
      };
      // First what a stop left in place: a second copy of the same picture must find it, not be copied beside it.
      if (placed.length) await pass(async () => (halted ? null : placed.shift() || null));
      await pass(next);
      tell(true);
      if (adopt) {
        if (broke) throw broke;
        return { state: 'settled' };
      }
      if (halted || broke) {
        const why = halted || 'stopped';
        if (broke && why === 'stopped') emit({ problem: String(broke.message || broke) });
        await db('importState', { id, state: 'paused', info: { why } }).catch(() => {});
        return { state: 'paused', why };
      }
      await db('importFinish', { id, state: 'done', info: { why: null, finished: new Date().toISOString(), bytes: p.bytes, ...(p.failed ? {} : { alike: undefined }) } }); // (failed: tried again another time)
      return { state: 'done', why: null };
    }
  }
  const place = (tmp, at) => F.place(tmp, at, { hardLinks, crash });
  // This import's half-written copies: only names made for it, only beside files its journal still lists.
  // placed: gets the rows whose file is in place already.
  async function sweep(id, pv, stop = () => {}, placed = []) {
    for (let after = ''; ; ) {
      const rows = await db('importTodo', { id, after, limit: 1000 });
      if (!rows.length) return;
      after = rows[rows.length - 1].rel;
      for (let i = 0; i < rows.length; i += 32) {
        stop();
        await Promise.all(rows.slice(i, i + 32).map(async (r) => {
          const at = F.within(pv.dir, r.dest);
          if (!at) return;
          const tmp = full(pv.dir, F.tmpFor(r.dest, id));
          const half = await exists(tmp).catch(() => null);
          let there = await exists(at).catch(() => null);
          // The empty file that kept the name for this copy (see place).
          if (half && there && there.isFile() && !there.size && r.src_size > 0) {
            await fsp.rm(at, { force: true }).catch(() => {});
            there = null;
          }
          if (half) await fsp.rm(tmp, { force: true }).catch(() => {});
          if (there) placed.push(r);
        }));
      }
    }
  }
  // The date in a file's name, when it is asked for: its own, or that of the same one before it (dayIn).
  const dayOf = (info, t) => (typeof info.n === 'string' ? info.n : info.n ? t.nameDate : null);
  // An item's details, from what the file says about itself (the date rules are LLMediaMeta.taken()'s).
  function details(rec, info, name) {
    const t = M.taken(rec, { name });
    const turned = rec.kind === 'photo' ? rec.orientation >= 5 : rec.video && Math.abs(rec.video.rotation || 0) % 180 === 90;
    const [w, h] = turned ? [rec.height, rec.width] : [rec.width, rec.height];
    const out = { w: w || null, h: h || null, secs: (rec.video && rec.video.duration) || null, on_timeline: info.t ? 1 : 0 };
    if (t.taken) Object.assign(out, { taken: t.taken.replace(/(\.\d{3})\d+$/, '$1'), taken_off: offsetText(t.takenOff), taken_from: t.takenFrom, taken_sure: t.takenSure || info.d ? 1 : 0 });
    else if (dayOf(info, t)) Object.assign(out, { taken: dayOf(info, t), taken_from: 'name', taken_sure: 0 });
    if (rec.lat != null && rec.lon != null) Object.assign(out, { lat: rec.lat, lon: rec.lon, place: placeName(rec.lat, rec.lon), place_from: 'gps' });
    return out;
  }
  // A document's date: when its file says it was made. Never sure: a diploma of 1998 that was scanned in 2022 says 2022.
  // Without one it has none (the file's own times say when it was copied).
  function dateOf({ made }) {
    if (!made) return {};
    const d = new Date(made);
    const n = (v) => String(v).padStart(2, '0');
    return { taken: `${d.getFullYear()}-${n(d.getMonth() + 1)}-${n(d.getDate())}T${n(d.getHours())}:${n(d.getMinutes())}:${n(d.getSeconds())}`, taken_off: offsetText(-d.getTimezoneOffset()), taken_from: 'document', taken_sure: 0 };
  }
  const plainName = (name) => path.parse(name).name.trim().slice(0, 255) || name;
  const about = (row, from, st, rec, fp) => ({ from: row.rel, path: from.path, volume: from.volume || null, size: st.size, created: st.birthtime.toISOString(), modified: st.mtime.toISOString(), imported: new Date().toISOString(), sha256: fp || null, says: rec });

  async function halt(why) {
    if (scanning) scanning.abort();
    if (starting) {
      starting.why = starting.why || why;
      return starting.over.catch(() => null);
    }
    if (!running) return null;
    const me = running;
    me.halt(why);
    return me.over.catch(() => null);
  }
  async function cancel({ id, pv }) {
    await halt('cancel');
    planned = null;
    if (!id) return true;
    if (pv) {
      await sweep(id, pv);
      await run({ id, pv, adopt: true });
    }
    // A finished import whose failed files were tried again is that again: those still not copied stay on its list.
    const imp = await db('importGet', { id });
    const again = !!imp?.info?.finished;
    await db('importFinish', { id, state: again ? 'done' : 'cancelled', info: { why: null, ...(again ? {} : { finished: new Date().toISOString() }) } });
    return true;
  }
  return { plan, choose, start, resume, halt, cancel, add, forget: () => ((planned = null), true), busy: () => !!(running || scanning || starting) };
}

module.exports = { createEngine, albumId };
