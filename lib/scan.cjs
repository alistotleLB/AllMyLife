/* AllMyLife: the first look at a folder of photos and videos (the photo library plan, section 5, phase 1).
 *
 * scan(folder, { onProgress, onFile, signal, concurrency, side }) walks the folder and everything under it,
 * reads only the start of each file (public/mediameta.js; a video's headers where they are), and returns
 * the summary the import shows before anything is copied: totals by kind and format, the folder tree with
 * counts (the albums), the days that would go on the timeline, what waits for a later version, what isn't
 * imported and why, uncertain dates, the space needed, and per file a quick key (size + SHA-256 of its
 * first 64 KB) for spotting duplicates.
 *
 * Plain Node, no Electron, so it can run in a utilityProcess. Files are only ever opened for reading.
 * Links and junctions are never followed (they lead elsewhere, or to files already counted); paths past
 * Windows' 260-character limit work (Node adds the \\?\ prefix itself). `onProgress` gets
 * { phase: 'list', folders, files } then { phase: 'read', done, total }, at most four times a second;
 * `signal` (an AbortSignal) stops it between files with an AbortError, after every open file is closed.
 *
 * `folder` can also be a list of sources, [{ root, name, files }] (an import of several folders, or of single
 * files: `files` are full paths, looked at instead of the folder's contents). Every path then starts with its
 * source's name, and `albums` holds one folder per source. Windows' own folders (the Recycle Bin…) and an
 * AllMyLife Photos and Videos folder's own .allmylife are never looked into.
 *
 *   node lib/scan.cjs <folder> [--concurrency 4] [--json <file>]   prints counts only, never file names
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const M = require('../public/mediameta.js');
const { whatIs, isOwner } = require('./filekind.cjs');

const fsp = fs.promises;
const QUICK = 64 * 1024;
const SIDECAR = (name) => /\.(xmp|thm|aae)$/i.test(name) || /^\.?picasa\.ini$/i.test(name);
// (isOwner: what Word leaves beside a file while it is open; .~lock.x.odt#: LibreOffice.)
const SYSTEM = (name, size) => /^(\.ds_store|thumbs\.db|desktop\.ini|ehthumbs(_vista)?\.db|\.localized|\.~lock\..+#)$/i.test(name) || name.startsWith('._') || isOwner(name, size);
// A note a program wrote about one picture (IMG_1.jpg.txt). Only this double ending: Contract.txt beside Contract.jpg is a document.
const NOTE = /^(.+)\.txt$/i;
const NOT_OURS = /^(\$recycle\.bin|system volume information|\.allmylife|\.trashes|\.spotlight-v100|\.fseventsd|@eadir)$/i;

function cancelled() {
  const err = new Error('The scan was cancelled.');
  err.name = 'AbortError';
  return err;
}
const folderNode = (name, rel) => ({ name, path: rel, photos: 0, videos: 0, documents: 0, files: 0, bytes: 0, total: null, children: [] });
const add = (o, k, n = 1) => {
  o[k] = (o[k] || 0) + n;
};
const addFB = (o, k, bytes) => {
  const x = o[k] || (o[k] = { files: 0, bytes: 0 });
  x.files++;
  x.bytes += bytes || 0;
};
const resolution = (w, h) => {
  const s = Math.min(w || 0, h || 0);
  return !s ? 'unknown' : s >= 2160 ? '4K' : s >= 1080 ? '1080p' : s >= 720 ? '720p' : 'SD';
};

async function scan(root, opts = {}) {
  const { onProgress = () => {}, onFile = null, signal = null, side = null } = opts;
  const concurrency = Math.max(1, Math.min(16, opts.concurrency || 4));
  const started = Date.now();
  const many = Array.isArray(root);
  const sources = (many ? root : [{ root }]).map((s) => ({ root: path.resolve(s.root), name: s.name || path.basename(path.resolve(s.root)), files: s.files || null }));
  for (const s of sources) if (!(await fsp.stat(s.root)).isDirectory()) throw new Error('That isn’t a folder.');
  root = many ? null : sources[0].root;
  const stop = () => {
    if (signal && signal.aborted) throw cancelled();
  };
  let lastTick = 0;
  const tick = (p, force) => {
    const now = Date.now();
    if (!force && now - lastTick < 250) return;
    lastTick = now;
    try {
      onProgress({ ...p, ms: now - started });
    } catch {
      /* a listener's mistake never stops the scan */
    }
  };
  let from = sources[0]; // the source being listed
  const rel = (full) => {
    const r = path.relative(from.root, full).split(path.sep).join('/');
    return many ? (r ? `${from.name}/${r}` : from.name) : r;
  };

  // 1. Every file, folder by folder (names sorted, so two scans list them the same way).
  const tree = folderNode(many ? '' : sources[0].name, '');
  const files = [];
  const links = [];
  const unreadable = [];
  let folders = 0;
  async function walk(dir, node) {
    stop();
    let list;
    try {
      list = await fsp.readdir(dir, { withFileTypes: true });
    } catch (err) {
      unreadable.push({ path: rel(dir), reason: 'folder could not be read', code: err.code || null });
      return;
    }
    list.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const d of list) {
      const full = path.join(dir, d.name);
      let isDir = d.isDirectory();
      let isFile = d.isFile();
      if (d.isSymbolicLink()) {
        // A real link or junction is never followed. Other reparse points (a OneDrive file kept online) are
        // ordinary files and folders as far as reading goes.
        let link = true;
        try {
          await fsp.readlink(full);
        } catch {
          link = false;
        }
        if (link) {
          links.push(rel(full));
          continue;
        }
        try {
          const s = await fsp.stat(full);
          isDir = s.isDirectory();
          isFile = s.isFile();
        } catch (err) {
          unreadable.push({ path: rel(full), reason: 'could not be read', code: err.code || null });
          continue;
        }
      }
      if (isDir) {
        if (NOT_OURS.test(d.name)) continue;
        folders++;
        const child = folderNode(d.name, rel(full));
        node.children.push(child);
        await walk(full, child);
      } else if (isFile) {
        files.push({ full, rel: rel(full), name: d.name, node, source: sources.indexOf(from) });
        tick({ phase: 'list', folders, files: files.length });
      }
    }
  }
  for (from of sources) {
    let node = tree;
    if (many) {
      node = folderNode(from.name, from.name);
      tree.children.push(node);
    }
    if (!from.files) {
      await walk(from.root, node);
      continue;
    }
    node.loose = true; // single files: their folder isn't an album
    for (const full of [...from.files].sort()) files.push({ full, rel: rel(full), name: path.basename(full), node, source: sources.indexOf(from) });
  }
  tick({ phase: 'list', folders, files: files.length }, true);

  // 2. The start of each file.
  async function one(f) {
    const it = { path: f.rel, folder: f.node.path, name: f.name, size: 0, modified: null, created: null, kind: 'other', format: null, status: 'not', reason: null, key: null };
    if (many) it.source = f.source;
    let fh = null;
    try {
      fh = await fsp.open(f.full, 'r'); // read only, always
      const st = await fh.stat();
      it.size = st.size;
      it.modified = st.mtime.toISOString(); // the file's own dates: kept as facts, never used as "date taken"
      it.created = st.birthtime.toISOString();
      const head = Buffer.allocUnsafe(Math.min(M.HEAD, st.size));
      const got = head.length ? (await fh.read(head, 0, head.length, 0)).bytesRead : 0;
      const h = head.subarray(0, got);
      it.key = `${st.size}:${crypto.createHash('sha256').update(h.subarray(0, QUICK)).digest('hex')}`;
      if (SYSTEM(f.name, st.size)) return Object.assign(it, { kind: 'system', reason: 'system file' });
      if (SIDECAR(f.name)) return Object.assign(it, { kind: 'sidecar', status: 'sidecar', reason: 'kept with its photo' });
      const { rec, status, reason } = await whatIs(fh, { size: st.size, head: h, file: f.full, name: f.name, side });
      const t = M.taken(rec, { name: f.name });
      Object.assign(it, { kind: rec.kind, format: rec.format, status, reason });
      if (rec.kind === 'photo' || rec.kind === 'video') {
        Object.assign(it, { taken: t.taken, takenOff: t.takenOff, takenFrom: t.takenFrom, takenSure: t.takenSure, nameDate: t.nameDate, scanned: t.scanned, lat: rec.lat, lon: rec.lon, width: rec.width, height: rec.height });
        const ex = (rec.exif && rec.exif.exif) || {};
        const i0 = (rec.exif && rec.exif.ifd0) || {};
        it.facts = {
          exifDate: t.takenFrom === 'exif',
          saved: !t.taken && !t.scanned && !!M.moment(i0.DateTime), // only EXIF DateTime (0x0132): never a date taken
          offset: t.takenOff != null,
          xmp: !!rec.xmp,
          iptc: !!rec.iptc,
          icc: !!rec.icc,
          makerNote: !!ex.MakerNote,
          camera: [rec.make, rec.model].filter(Boolean).join(' ') || null,
        };
        if (rec.video) Object.assign(it, { codec: rec.video.codec, audioCodec: rec.video.audioCodec, duration: rec.video.duration, apple: !!rec.video.appleDate });
      }
      if (rec.errors.length) it.errors = rec.errors;
      if (onFile) {
        try {
          onFile(it, rec);
        } catch {
          /* as for onProgress */
        }
      }
    } catch (err) {
      Object.assign(it, { status: 'not', reason: 'could not be read', error: err.code || err.message });
    } finally {
      if (fh) await fh.close().catch(() => {});
    }
    return it;
  }
  const items = new Array(files.length);
  let next = 0;
  let done = 0;
  async function worker() {
    while (next < files.length) {
      stop();
      const i = next++;
      items[i] = await one(files[i]);
      done++;
      tick({ phase: 'read', done, total: files.length });
    }
  }
  const runs = await Promise.allSettled(Array.from({ length: concurrency }, worker));
  const failed = runs.find((r) => r.status === 'rejected');
  if (failed) throw failed.reason;
  tick({ phase: 'read', done, total: files.length }, true);
  if (side !== 'doc') {
    const media = new Set(items.filter((it) => (it.kind === 'photo' || it.kind === 'video') && it.status !== 'not').map((it) => `${it.source || 0}/${it.path.toLowerCase()}`));
    for (const [i, it] of items.entries()) {
      const of = it.kind === 'document' && !sources[files[i].source].files && NOTE.exec(it.path);
      if (of && media.has(`${it.source || 0}/${of[1].toLowerCase()}`)) Object.assign(it, { kind: 'sidecar', format: null, status: 'sidecar', reason: 'kept with its photo' });
    }
  }
  // Each folder's own files; its totals include its subfolders.
  for (let i = 0; i < items.length; i++) {
    const { node } = files[i];
    node.files++;
    node.bytes += items[i].size;
    if (items[i].kind === 'photo') node.photos++;
    else if (items[i].kind === 'video') node.videos++;
    else if (items[i].kind === 'document') node.documents++;
  }
  return summarize({ root, ms: Date.now() - started, tree, items, links, unreadable, folders, side });
}

/*
 * The summary of a look, or of a part of it: lib/import-engine.cjs leaves folders out and asks again. `items` are
 * then only those that stay, and `left` holds the paths of the folders whose own files don't. side 'doc': an import begun in
 * Documents; its pictures go there too, so none of it makes a day on the timeline, and no date has to be looked at.
 */
function summarize({ root, ms, tree, items, links, unreadable, folders, left = new Set(), side = null }) {
  const kinds = {};
  const formats = {};
  const status = {};
  const waitingBy = {};
  const notBy = {};
  const days = new Map();
  const uncertain = [];
  const photos = { files: 0, dated: 0, exif: 0, xmp: 0, digitizedOnly: 0, savedOnly: 0, none: 0, nameDates: 0, nameDateOnly: 0, gps: 0, offset: 0, xmpBlock: 0, iptc: 0, icc: 0, makerNotes: 0, cameras: {}, years: {} };
  const videos = { files: 0, apple: 0, container: 0, none: 0, place: 0, resolution: {}, formats: {} };
  let bytes = 0;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    delete it.dayAgrees; // decided again below: the photos that agreed may be left out now
    bytes += it.size;
    addFB(kinds, it.kind === 'audio' ? 'other' : it.kind, it.size);
    addFB(formats, `${it.kind}/${it.format || 'unknown'}`, it.size);
    addFB(status, it.status, it.size);
    if (it.status === 'waiting') add(waitingBy, it.reason);
    if (it.status === 'not') add(notBy, it.reason);
    if (it.kind === 'photo') {
      const p = photos;
      p.files++;
      if (it.taken) {
        p.dated++;
        add(p.years, it.taken.slice(0, 4));
      }
      if (it.takenFrom === 'exif') p.exif++;
      else if (it.takenFrom === 'xmp') p.xmp++;
      else if (it.scanned) p.digitizedOnly++;
      else if (it.facts && it.facts.saved) p.savedOnly++;
      else p.none++;
      if (it.nameDate) p.nameDates++;
      if (it.nameDate && !it.taken) p.nameDateOnly++;
      if (it.lat != null) p.gps++;
      if (it.facts) {
        if (it.facts.offset) p.offset++;
        if (it.facts.xmp) p.xmpBlock++;
        if (it.facts.iptc) p.iptc++;
        if (it.facts.icc) p.icc++;
        if (it.facts.makerNote) p.makerNotes++;
        if (it.facts.camera) add(p.cameras, it.facts.camera);
      }
    } else if (it.kind === 'video') {
      videos.files++;
      if (it.takenFrom === 'qt-apple') videos.apple++;
      else if (it.takenFrom === 'qt') videos.container++;
      else videos.none++;
      if (it.lat != null) videos.place++;
      add(videos.resolution, resolution(it.width, it.height));
      add(videos.formats, `${it.format}${it.codec ? ` ${it.codec}` : ''}`);
    }
  }
  // The days that would go on the timeline. A video's container time can be the day it was exported, so it
  // is uncertain unless photos taken that same day agree (plan section 2); those join their day.
  const sureDays = new Set(items.filter((it) => it.kind === 'photo' && it.taken && it.takenSure && it.status !== 'not').map((it) => it.taken.slice(0, 10)));
  for (const it of side === 'doc' ? [] : items) {
    if (!(it.kind === 'photo' || it.kind === 'video') || !it.taken || it.status === 'not') continue;
    const d = it.taken.slice(0, 10);
    if (!it.takenSure && it.takenFrom === 'qt' && sureDays.has(d)) it.dayAgrees = true;
    if (!it.takenSure && !it.dayAgrees) {
      uncertain.push({ path: it.path, taken: it.taken, takenFrom: it.takenFrom });
      continue;
    }
    const x = days.get(d) || { day: d, photos: 0, videos: 0, waiting: 0 };
    if (it.status === 'waiting') x.waiting++;
    else if (it.kind === 'photo') x.photos++;
    else x.videos++;
    days.set(d, x);
  }
  // Each folder's totals include its subfolders; a folder with photos or videos is an album, one with documents a folder of them.
  let albums = 0;
  let docFolders = 0;
  const total = (n) => {
    n.total = { photos: n.photos, videos: n.videos, documents: n.documents, files: n.files, bytes: n.bytes };
    for (const c of n.children) {
      const t = total(c);
      for (const k of Object.keys(n.total)) n.total[k] += t[k];
    }
    if (!n.loose && !left.has(n.path)) {
      if (n.videos + (side === 'doc' ? 0 : n.photos)) albums++;
      if (n.documents + (side === 'doc' ? n.photos : 0)) docFolders++;
    }
    return n.total;
  };
  total(tree);
  const dayList = [...days.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
  return {
    root,
    ms,
    filesPerSecond: ms ? Math.round((items.length / ms) * 10000) / 10 : null,
    totals: { files: items.length, bytes, folders, albums, docFolders, links: links.length, unreadable: unreadable.length },
    kinds,
    formats,
    status,
    space: { exactCopies: (status.import || { bytes: 0 }).bytes, waiting: (status.waiting || { bytes: 0 }).bytes },
    photos,
    videos,
    days: dayList,
    timeline: { days: dayList.filter((d) => d.photos + d.videos).length, photos: dayList.reduce((a, d) => a + d.photos, 0), videos: dayList.reduce((a, d) => a + d.videos, 0) },
    waiting: { byReason: waitingBy, files: items.filter((x) => x.status === 'waiting').map((x) => ({ path: x.path, reason: x.reason })) },
    notImported: { byReason: notBy, files: items.filter((x) => x.status === 'not').map((x) => ({ path: x.path, reason: x.reason })) },
    sidecars: items.filter((x) => x.status === 'sidecar').map((x) => x.path),
    uncertain,
    links,
    unreadable,
    albums: tree,
    items,
  };
}

// Counts only: never a file or folder name, a place or a camera owner (safe to paste into notes).
function report(s) {
  const gb = (b) => `${(b / 1e9).toFixed(2)} GB`;
  const lines = [];
  lines.push(`${s.totals.files} files, ${gb(s.totals.bytes)}, ${s.totals.folders} folders (${s.totals.albums} with photos or videos), ${s.totals.links} links not followed, ${s.totals.unreadable} unreadable`);
  lines.push(`Time ${(s.ms / 1000).toFixed(1)} s, ${s.filesPerSecond} files a second`);
  lines.push(`Kinds: ${Object.entries(s.kinds).map(([k, v]) => `${k} ${v.files}`).join(', ')}`);
  lines.push(`Formats: ${Object.entries(s.formats).sort((a, b) => b[1].files - a[1].files).map(([k, v]) => `${k} ${v.files}`).join(', ')}`);
  lines.push(`Stored as exact copies now: ${(s.status.import || { files: 0 }).files} (${gb(s.space.exactCopies)}); waiting for a later version: ${(s.status.waiting || { files: 0 }).files} (${gb(s.space.waiting)}); not imported: ${(s.status.not || { files: 0 }).files}; sidecars: ${s.sidecars.length}`);
  const p = s.photos;
  lines.push(`Photos ${p.files}: date taken ${p.dated} (EXIF DateTimeOriginal ${p.exif}, XMP ${p.xmp}); only digitized ${p.digitizedOnly}; only EXIF DateTime ${p.savedOnly}; no date ${p.none}; file names with a date ${p.nameDates} (${p.nameDateOnly} of them undated)`);
  lines.push(`  GPS ${p.gps}, time-zone offset ${p.offset}, XMP ${p.xmpBlock}, IPTC ${p.iptc}, ICC ${p.icc}, maker notes ${p.makerNotes}`);
  lines.push(`  Years: ${Object.entries(p.years).sort().map(([y, n]) => `${y} ${n}`).join(', ')}`);
  const v = s.videos;
  lines.push(`Videos ${v.files}: Apple's date ${v.apple}, container date ${v.container} (${s.items.filter((i) => i.dayAgrees).length} of them on a day with dated photos), no date ${v.none}; place ${v.place}`);
  lines.push(`  Resolution: ${Object.entries(v.resolution).map(([k, n]) => `${k} ${n}`).join(', ')}`);
  lines.push(`  Formats: ${Object.entries(v.formats).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ')}`);
  lines.push(`Waiting: ${Object.entries(s.waiting.byReason).map(([k, n]) => `${k} ${n}`).join(', ') || 'none'}`);
  lines.push(`Not imported: ${Object.entries(s.notImported.byReason).map(([k, n]) => `${k} ${n}`).join(', ') || 'none'}`);
  lines.push(`Timeline: ${s.timeline.days} days (${s.timeline.photos} photos, ${s.timeline.videos} videos); uncertain dates ${s.uncertain.length}`);
  return lines.join('\n');
}

module.exports = { scan, summarize, report };

if (require.main === module) {
  const args = process.argv.slice(2);
  const folder = args.find((a, i) => !a.startsWith('--') && !(i && args[i - 1].startsWith('--')));
  if (!folder) {
    console.error('Usage: node lib/scan.cjs <folder> [--concurrency 4] [--json <file>]');
    process.exit(1);
  }
  const at = (k) => (args.includes(k) ? args[args.indexOf(k) + 1] : null);
  const ac = new AbortController();
  process.on('SIGINT', () => ac.abort());
  scan(folder, {
    concurrency: +at('--concurrency') || 4,
    signal: ac.signal,
    onProgress: (p) => process.stderr.write(`\r${p.phase === 'list' ? `listing: ${p.files} files in ${p.folders} folders` : `reading: ${p.done} of ${p.total}`}   `),
  }).then((s) => {
    process.stderr.write('\n');
    if (at('--json')) fs.writeFileSync(at('--json'), JSON.stringify(s));
    console.log(report(s));
  }, (err) => {
    console.error(`\n${err.name === 'AbortError' ? 'Cancelled.' : err.message}`);
    process.exit(1);
  });
}
