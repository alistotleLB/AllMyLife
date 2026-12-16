'use strict';
/*
 * Where AllMyLife keeps your memories (desktop app).
 * The chosen folder is remembered in <userData>/folder.json; without it, AllMyLife uses
 * <userData>/data. A folder holds allmylife.json, photos/ and backups/.
 * No Electron here, so tests/run.cjs can check it with plain Node.
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');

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
  const body = JSON.stringify({ dataDir: path.normalize(dataDir), hasTimeline: !!timelineInfo(dataDir), changedAt: new Date().toISOString() }, null, 2);
  fs.writeFileSync(`${file}.tmp`, body);
  fs.renameSync(`${file}.tmp`, file);
}

// Should AllMyLife refuse to start on this folder? (gone, or its timeline vanished, or the setting is unreadable)
function isMissing(cfg) {
  if (!cfg.custom) return false;
  if (cfg.broken || !isFolder(cfg.dataDir)) return true;
  return !!cfg.hasTimeline && !fs.existsSync(path.join(cfg.dataDir, 'allmylife.json'));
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

// What's in a folder's timeline, or null when it has none.
function timelineInfo(dir) {
  const file = path.join(dir, 'allmylife.json');
  if (!fs.existsSync(file)) return null;
  try {
    const d = JSON.parse(fs.readFileSync(file, 'utf8'));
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
    return { memories: Array.isArray(d.events) ? d.events.length : 0, updatedAt: d.updatedAt || null, photos, videos, readable: true };
  } catch {
    return { memories: 0, updatedAt: null, photos: 0, videos: 0, readable: false };
  }
}

// The folder the user picked, or a "AllMyLife" folder inside it when it already holds other things.
function resolveTarget(picked) {
  if (timelineInfo(picked)) return picked;
  if (path.basename(picked).toLowerCase() === 'allmylife') return picked;
  let entries = [];
  try {
    entries = fs.readdirSync(picked).filter((n) => !IGNORED.has(n.toLowerCase()));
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
  if (inside(current, target) && !timelineInfo(target)) return 'That folder holds the one AllMyLife uses now. Pick a different folder.';
  return null;
}

function listFiles(dir, base = dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...listFiles(full, base));
    else if (e.isFile() && !e.name.toLowerCase().endsWith('.tmp')) out.push(path.relative(base, full));
  }
  return out;
}

/*
 * Copies photos and backups, then the timeline LAST, and checks every file arrived whole.
 * An interrupted copy therefore never looks like a timeline. keepExisting: don't overwrite
 * backups the target already has (replace mode keeps the other timeline's history).
 */
async function copyData(from, to, { onProgress = () => {}, keepExisting = false } = {}) {
  let files = listFiles(from).filter((f) => /^(allmylife|undo-history)\.json$/i.test(f) || /^(photos|backups)[\\/]/i.test(f));
  if (keepExisting) files = files.filter((f) => !(/^backups[\\/]/i.test(f) && fs.existsSync(path.join(to, f))));
  files.sort((a, b) => (/^allmylife\.json$/i.test(a) ? 1 : 0) - (/^allmylife\.json$/i.test(b) ? 1 : 0));
  const total = files.reduce((n, f) => n + fs.statSync(path.join(from, f)).size, 0);
  let done = 0;
  await fsp.mkdir(to, { recursive: true });
  for (const f of files) {
    const dst = path.join(to, f);
    await fsp.mkdir(path.dirname(dst), { recursive: true });
    await fsp.copyFile(path.join(from, f), dst);
    done += fs.statSync(dst).size;
    onProgress(total ? Math.round((done / total) * 100) : 100);
  }
  for (const f of files) {
    if (fs.statSync(path.join(to, f)).size !== fs.statSync(path.join(from, f)).size) throw new Error(`${f} wasn’t copied completely`);
  }
  JSON.parse(await fsp.readFile(path.join(to, 'allmylife.json'), 'utf8'));
  return { files: files.length, bytes: total };
}

/*
 * mode 'move'    copy everything from `from` to `to` (the old folder keeps its copy)
 * mode 'replace' like move, but `to` already has a timeline: it is kept in to/backups first
 * mode 'use'     copy nothing; just start using `to` (it must have a timeline, unless it's
 *                the standard folder: allowEmpty)
 */
async function switchTo({ from, to, mode, onProgress, allowEmpty = false }) {
  if (mode === 'use') {
    const info = timelineInfo(to);
    if (!info && !allowEmpty) throw new Error('that folder has no AllMyLife timeline any more');
    if (info && !info.readable) throw new Error('the timeline in that folder can’t be read');
    await fsp.mkdir(to, { recursive: true });
    return { files: 0, bytes: 0 };
  }
  // Nothing to move yet (a brand-new AllMyLife): just start using the new folder.
  if (!fs.existsSync(path.join(from, 'allmylife.json'))) {
    if (mode === 'replace') throw new Error('there is no timeline here to replace it with');
    if (isFolder(from) && listFiles(from).length) throw new Error('the current folder can’t be read');
    await fsp.mkdir(to, { recursive: true });
    return { files: 0, bytes: 0 };
  }
  JSON.parse(await fsp.readFile(path.join(from, 'allmylife.json'), 'utf8')); // the source must be readable
  if (mode === 'move' && fs.existsSync(path.join(to, 'allmylife.json'))) throw new Error('a timeline appeared in that folder since you chose it. Choose it again');
  if (mode === 'replace' && fs.existsSync(path.join(to, 'allmylife.json'))) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    await fsp.mkdir(path.join(to, 'backups'), { recursive: true });
    await fsp.copyFile(path.join(to, 'allmylife.json'), path.join(to, 'backups', `replaced-${stamp}.json`));
  }
  return copyData(from, to, { onProgress, keepExisting: mode === 'replace' });
}

module.exports = { CONFIG, defaultDir, readConfig, writeConfig, isMissing, isFolder, timelineInfo, resolveTarget, problemWith, copyData, switchTo, samePath };
