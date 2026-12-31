/* AllMyLife: the Photos and Videos folder, where an import's copies go (the photo library plan, section 4).
 *
 * Chosen at the first import (Pictures\AllMyLife is suggested) and remembered in the library (meta pvDir,
 * pvId, pvVol). A small mark inside it, .allmylife\folder.json, says whose it is: a folder without the right
 * mark is never written to, so an unplugged drive never gets an empty folder made in its place, and a drive
 * that comes back under another letter is found again.
 *   <folder>\<imported folder>\…            the copies, in the imported folder's own tree
 *   <folder>\Documents\<imported folder>\…  its documents, the same way (a file moved between Photos and Documents stays
 *                                           where it is, so a path says nothing about the side)
 *   <folder>\.allmylife\meta\<import>.jsonl what each file said about itself, and where it was (permanent)
 *   <folder>\.allmylife\sidecars\…          .xmp, .thm, .picasa.ini, kept with their photo (permanent)
 *   <folder>\.allmylife\thumbs\<xx>\<id>.jpg  small pictures (can always be made again)
 * Plain Node, no Electron. Node adds the \\?\ prefix itself, so paths past 260 characters work.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');

const fsp = fs.promises;
const HOME = '.allmylife'; // AllMyLife's own folder inside Photos and Videos
const MARK = path.join(HOME, 'folder.json');
const RESERVED = new Set([HOME, 'added to memories', 'documents']); // names an imported folder never takes
const win = process.platform === 'win32';
const fold = (p) => (win ? p.toLowerCase() : p);

const samePath = (a, b) => fold(path.resolve(a)) === fold(path.resolve(b));
// `child` is inside `parent` (not the folder itself).
function inside(child, parent) {
  const rel = path.relative(fold(path.resolve(parent)), fold(path.resolve(child)));
  return !!rel && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}
const overlaps = (a, b) => samePath(a, b) || inside(a, b) || inside(b, a);
// Where a path really is, through links and junctions; a folder not made yet counts from its nearest parent.
function realOf(p) {
  let at = path.resolve(p);
  const rest = [];
  for (;;) {
    try {
      return path.join(fs.realpathSync.native(at), ...rest);
    } catch {
      const up = path.dirname(at);
      if (up === at) return path.resolve(p);
      rest.unshift(path.basename(at));
      at = up;
    }
  }
}
const reallyOverlap = (a, b) => overlaps(a, b) || overlaps(realOf(a), realOf(b));
const reallyInside = (a, b) => samePath(a, b) || inside(a, b) || samePath(realOf(a), realOf(b)) || inside(realOf(a), realOf(b));

// ─── drives ───
// A drive's serial number, so it is known by its volume and not by its letter. Null when it can't be read.
function volumeOf(p) {
  try {
    const dev = fs.statSync(p, { bigint: true }).dev & 0xffffffffn;
    return dev ? dev.toString(16) : null;
  } catch {
    return null;
  }
}
// The path as it is now: where it was, or the same path on whichever letter that drive has today; else null.
function findOnVolume(p, vol) {
  if (fs.existsSync(p) && (!vol || volumeOf(p) === vol)) return p;
  if (!win || !vol || !/^[a-z]:[\\/]/i.test(p)) return null;
  for (let c = 67; c <= 90; c++) {
    const at = `${String.fromCharCode(c)}:${p.slice(2)}`;
    if (at[0].toLowerCase() !== p[0].toLowerCase() && volumeOf(at) === vol) return at;
  }
  return null;
}
async function freeOn(dir) {
  for (let d = path.resolve(dir); ; d = path.dirname(d)) {
    try {
      const st = await fsp.statfs(d);
      return st.bavail * st.bsize;
    } catch {}
    if (path.dirname(d) === d) return null;
  }
}

// ─── folders a cloud service keeps in step (OneDrive, Dropbox…) ───
const BY_NAME = [[/[\\/]OneDrive( - [^\\/]+)?([\\/]|$)/i, 'OneDrive'], [/[\\/]Dropbox( \([^\\/]+\))?([\\/]|$)/i, 'Dropbox'], [/[\\/](Google Drive|My Drive|GoogleDrive)([\\/]|$)/i, 'Google Drive'], [/[\\/]iCloud ?(Drive|Photos)([\\/]|$)/i, 'iCloud']];
const reg = (key) => new Promise((resolve) => (win ? execFile('reg', ['query', key, '/s'], { windowsHide: true, timeout: 4000, maxBuffer: 4e6 }, (_e, out) => resolve(String(out || ''))) : resolve('')));
let rootsKnown = null;
// [{ dir, name }]: what the environment, Dropbox's own list and Windows' list of synced folders say.
function cloudRoots(env = process.env) {
  const from = async () => {
    const out = [];
    for (const k of ['OneDrive', 'OneDriveConsumer', 'OneDriveCommercial']) if (env[k]) out.push({ dir: env[k], name: 'OneDrive' });
    for (const base of [env.LOCALAPPDATA, env.APPDATA]) {
      if (!base) continue;
      try {
        for (const a of Object.values(JSON.parse(fs.readFileSync(path.join(base, 'Dropbox', 'info.json'), 'utf8')))) if (a && a.path) out.push({ dir: a.path, name: 'Dropbox' });
      } catch {}
    }
    if (env !== process.env) return out; // tests name their own
    const nameOf = (s) => (/onedrive|sharepoint/i.test(s) ? 'OneDrive' : /dropbox/i.test(s) ? 'Dropbox' : /icloud/i.test(s) ? 'iCloud' : /google/i.test(s) ? 'Google Drive' : 'a cloud service');
    const [sync, one] = await Promise.all([reg('HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Explorer\\SyncRootManager'), reg('HKCU\\Software\\SyncEngines\\Providers\\OneDrive')]);
    let key = '';
    for (const line of `${sync}\n${one}`.split(/\r?\n/)) {
      if (/^HKEY_/.test(line)) key = line;
      const m = /^\s+(.+?)\s+REG_(?:EXPAND_)?SZ\s+([A-Za-z]:\\.+?)\s*$/.exec(line);
      if (m && (/\\UserSyncRoots$/i.test(key) || /^MountPoint$/i.test(m[1]))) out.push({ dir: m[2], name: nameOf(key) });
    }
    return out;
  };
  if (env !== process.env) return from();
  return (rootsKnown = rootsKnown || from());
}
// The service that would upload what is put in `dir`, or null.
async function cloudOf(dir, env = process.env) {
  const spots = [path.resolve(dir), realOf(dir)];
  for (const r of await cloudRoots(env)) if (spots.some((s) => samePath(s, r.dir) || inside(s, r.dir))) return r.name;
  for (const [re, name] of BY_NAME) if (spots.some((s) => re.test(s))) return name;
  return null;
}
// The folder to suggest: Pictures\AllMyLife, or one that isn't synced when Pictures is.
// → { dir, avoided: the service that syncs Pictures, or null }
async function suggest({ pictures, home = os.homedir(), env = process.env }) {
  const first = path.join(pictures || path.join(home, 'Pictures'), 'AllMyLife');
  const service = await cloudOf(first, env);
  if (!service) return { dir: first, avoided: null };
  for (const dir of [path.join(home, 'AllMyLife Photos'), path.join(path.parse(path.resolve(home)).root, 'AllMyLife Photos')]) if (!(await cloudOf(dir, env))) return { dir, avoided: service };
  return { dir: first, avoided: null };
}

// ─── choosing the folder ───
function readMark(dir) {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(dir, MARK), 'utf8'));
    return m && typeof m.id === 'string' ? m : null;
  } catch {
    return null;
  }
}
// make: false when it is there already: with its drive gone, making it would begin an empty folder.
function writeMark(dir, { id, libraryId }, { make = true } = {}) {
  if (make) fs.mkdirSync(path.join(dir, HOME), { recursive: true });
  const tmp = path.join(dir, `${MARK}.tmp`);
  fs.writeFileSync(tmp, JSON.stringify({ app: 'AllMyLife', what: 'The Photos and Videos folder of an AllMyLife library. Please leave this folder (.allmylife) here.', id, libraryId, made: new Date().toISOString() }, null, 2));
  fs.renameSync(tmp, path.join(dir, MARK));
}
// The folder the person picked, or an "AllMyLife" folder inside it when it already holds other things.
function resolveTarget(picked) {
  if (readMark(picked) || path.basename(picked).toLowerCase() === 'allmylife') return picked;
  let names = [];
  try {
    names = fs.readdirSync(picked).filter((n) => !/^(desktop\.ini|thumbs\.db|\.ds_store)$/i.test(n));
  } catch {}
  return names.length || path.dirname(path.resolve(picked)) === path.resolve(picked) ? path.join(picked, 'AllMyLife') : picked;
}
// Why a folder can't be the Photos and Videos folder (plain words), or null.
function problemWith(target, { dataDir, appDirs = [], libraryId = null, pvId = null }) {
  for (const d of appDirs) if (d && reallyInside(target, d)) return 'That’s where the AllMyLife app itself is installed, which is replaced on every update. Pick a folder of your own.';
  if (reallyOverlap(target, dataDir)) return 'That folder and your memories folder are one inside the other. Pick a folder somewhere else.';
  try {
    if (!fs.statSync(target).isDirectory()) return 'That isn’t a folder.';
  } catch {}
  const m = readMark(target);
  if (m && m.id !== pvId && m.libraryId !== libraryId) return 'That folder already holds the photos of another AllMyLife library. Pick a different folder.';
  return null;
}
// Why a folder (or files' folder) can't be imported, or null.
function problemWithSource(source, { pvDir, dataDir, files = null }) {
  // Loose files: only where they are matters. A folder must not hold ours either.
  const clash = (ours) => ours && (files ? reallyInside(source, ours) : reallyOverlap(source, ours));
  if (clash(pvDir)) return 'That folder and your Photos and Videos folder are one inside the other, so AllMyLife would copy its own copies. Choose a different folder.';
  if (clash(dataDir)) return 'That folder and your memories folder are one inside the other. Choose a different folder.';
  return null;
}

// ─── staying inside ───
// Where a file of Photos and Videos is, or null for a name that could lead anywhere else (a damaged or made-up library).
// eslint-disable-next-line no-control-regex
const safeRel = (rel) => typeof rel === 'string' && rel.split('/').every((p) => p && !/^\.\.?$|[\\:*?"<>|\u0000-\u001f]|[. ]$/.test(p));
const within = (root, rel) => (safeRel(rel) ? path.join(root, ...rel.split('/')) : null);
// A folder on the way to it is a link or a junction, so the file would really be somewhere else (perhaps among
// the originals). `known`: folders looked at already.
async function linkOnTheWay(root, rel, known = new Set()) {
  let at = root;
  for (const part of rel.split('/').slice(0, -1)) {
    at = path.join(at, part);
    if (known.has(fold(at))) continue;
    const st = await fsp.lstat(at).catch((err) => (err.code === 'ENOENT' ? null : Promise.reject(err)));
    if (!st) return false;
    if (st.isSymbolicLink()) return true;
    known.add(fold(at));
  }
  return false;
}

// A stored file as it is on the disk: { at, st }. null: a bad name, not there, no file, or reached through a link (then it's
// somebody else's). `known`: as for linkOnTheWay.
async function stored(root, rel, known) {
  const at = within(root, rel);
  const st = at && (await fsp.lstat(at).catch(() => null));
  return st && st.isFile() && !(await linkOnTheWay(root, rel, known).catch(() => true)) ? { at, st } : null;
}

// ─── names ───
// One part of a path as Windows can keep it (a file from a Mac or a network drive can end in a dot or a space).
function cleanPart(name) {
  // eslint-disable-next-line no-control-regex
  let s = String(name).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '');
  if (!s) s = '_';
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s)) s = `_${s}`;
  return s;
}
const cleanRel = (rel) => rel.split('/').map(cleanPart).join('/');
/*
 * Gives every file a name of its own: `taken` holds the names in use (any capitals), and what is on the disk is
 * looked at folder by folder. A second IMG_1.jpg becomes "IMG_1 (2).jpg".
 */
function createNamer(root, taken = []) {
  const used = new Set();
  for (const t of taken) used.add(fold(t));
  const onDisk = new Map(); // folder -> its names
  async function names(dir) {
    const k = fold(dir);
    if (!onDisk.has(k)) {
      let list = [];
      try {
        list = await fsp.readdir(path.join(root, ...dir.split('/')));
      } catch (err) {
        if (err.code !== 'ENOENT') throw err;
      }
      onDisk.set(k, new Set(list.map(fold)));
    }
    return onDisk.get(k);
  }
  return {
    // forget what the disk held (a file appeared meanwhile)
    refresh: () => onDisk.clear(),
    // `size`: a file already there under this name that nothing records, of that very size, doesn't count: it
    // may be the same file (left by a stop, or by a library put back since), which copying finds out.
    async unique(rel, size = null) {
      const cut = rel.lastIndexOf('/');
      const dir = cut < 0 ? '' : rel.slice(0, cut);
      const name = rel.slice(cut + 1);
      const dot = name.lastIndexOf('.');
      const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
      const here = await names(dir);
      for (let n = 1; ; n++) {
        const tail = n > 1 ? ` (${n})${ext}` : ext;
        const as = stem.slice(0, Math.max(1, 255 - tail.length)) + tail; // a name is 255 characters at most
        const full = dir ? `${dir}/${as}` : as;
        if (used.has(fold(full))) continue;
        if (here.has(fold(as))) {
          const st = size === null ? null : await fsp.lstat(path.join(root, ...full.split('/'))).catch(() => null);
          if (!st || !st.isFile() || st.size !== size) continue;
        }
        used.add(fold(full));
        return full;
      }
    },
  };
}
// The half-written copy of `dest`, named for its import, so only an import's own are ever removed.
const TMP_END = '.allmylife-tmp';
function tmpFor(dest, importId) {
  const cut = dest.lastIndexOf('/') + 1;
  let name = `${dest.slice(cut)}.${importId}${TMP_END}`;
  if (name.length > 255) name = `~${crypto.createHash('sha256').update(dest).digest('hex').slice(0, 24)}.${importId}${TMP_END}`;
  return dest.slice(0, cut) + name;
}

// Puts a finished copy under its name, never over a file that is there. NTFS makes a second name for the same
// file, which fails if the name is taken. On a drive that can't (exFAT) an empty file takes the name first,
// which fails the same way, and the copy then replaces that. (hardLinks, crash: the tests'.)
async function place(tmp, at, { hardLinks = true, crash = () => {} } = {}) {
  try {
    if (!hardLinks) throw new Error('no hard links');
    await fsp.link(tmp, at);
  } catch (err) {
    if (err.code === 'EEXIST' || err.code === 'ENOENT' || err.code === 'ENOSPC') throw err;
    await (await fsp.open(at, 'wx')).close();
    crash('reserved');
    try {
      if ((await fsp.stat(at)).size) throw Object.assign(new Error('taken'), { code: 'EEXIST' }); // somebody wrote into it
      await fsp.rename(tmp, at);
    } catch (e) {
      const st = await fsp.lstat(at).catch(() => null);
      if (st && st.size === 0) await fsp.rm(at, { force: true }).catch(() => {});
      throw e;
    }
    return;
  }
  crash('linked');
  await fsp.unlink(tmp);
}

module.exports = { HOME, MARK, RESERVED, TMP_END, fold, samePath, inside, reallyInside, reallyOverlap, realOf, volumeOf, findOnVolume, freeOn, cloudOf, suggest, readMark, writeMark, resolveTarget, problemWith, problemWithSource, cleanPart, cleanRel, within, linkOnTheWay, stored, createNamer, tmpFor, place };
