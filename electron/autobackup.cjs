'use strict';
/*
 * Automatic backup, the part that remembers and the part that deletes (Settings, Your backup).
 *
 *   <userData>/autobackup.json: per memories folder, how often, where to (when the photos have no backup folder of their
 *   own: lib/keep.cjs's comes first), and every automatic timeline file that was made.
 *
 * Deleting is the dangerous half, so it goes by what was written down when a file was made and by nothing else. A file goes
 * only when all of this is true: AllMyLife made it by itself and wrote it down; it is in that same backup folder (its
 * mark and its volume, not its drive letter, say so); it is still the very same file (name, size, and when it was made and
 * changed); it holds the same life as the newest one (not one from before Start over or a restore, or nobody knows
 * whose); 5 newer ones are really there; and a newer one that stays has every photo and video it has, and at least half
 * as many memories (somebody may have deleted the rest by mistake). Anything else is
 * left alone for good: what a person saved, renamed, copied or changed.
 */
const fs = require('fs');
const path = require('path');

const KEEP = 5;
const EVERY = ['off', 'day', 'week', 'month'];
const NAME = /^AllMyLife automatic backup \d{4}-\d\d-\d\d \d\d\.\d\d( \(\d+\))?\.zip$/;
const SWEEP = 2 * 60000; // a half file that came later than this after its name was written down isn't ours

const str = (x) => typeof x === 'string';
const num = (x) => typeof x === 'number' && Number.isFinite(x);
const isName = (x) => str(x) && NAME.test(x);
// lack: the photos and videos that weren't there when it was made; null: nobody knows, or its library isn't in it.
const lackOf = (x) => (Array.isArray(x) && x.every(str) ? x : null);
const hasAllOf = (x, f) => x.memories * 2 >= f.memories && !!x.lack && (!x.lack.length || (!!f.lack && x.lack.every((n) => f.lack.includes(n))));
const two = (n) => String(n).padStart(2, '0');
const nameFor = (d = new Date()) => `AllMyLife automatic backup ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}.zip`;

function createAutoBackup({ file, samePath }) {
  const readOne = (x) => {
    if (!x || !str(x.dir)) return null;
    const to = x.to && str(x.to.dir) && str(x.to.id) && x.to.id ? { dir: x.to.dir, id: x.to.id, vol: str(x.to.vol) ? x.to.vol : '' } : null;
    const making = x.making && isName(x.making.name) && str(x.making.id) && x.making.id && num(x.making.at) ? { name: x.making.name, id: x.making.id, at: x.making.at } : null;
    const files = (Array.isArray(x.files) ? x.files : []).filter((f) => f && isName(f.name) && str(f.id) && f.id && num(f.at) && num(f.size) && num(f.mtime) && num(f.born) && num(f.memories))
      .filter((f, i, those) => those.findIndex((x) => x.name === f.name && x.id === f.id) === i)
      .map((f) => ({ name: f.name, id: f.id, at: f.at, size: f.size, mtime: f.mtime, born: f.born, life: str(f.life) ? f.life : '', lack: lackOf(f.lack), memories: f.memories }));
    return { dir: x.dir, every: EVERY.includes(x.every) ? x.every : 'off', to, making, files };
  };
  let all = [];
  try {
    const got = JSON.parse(fs.readFileSync(file, 'utf8'));
    all = (Array.isArray(got.folders) ? got.folders : []).map(readOne).filter(Boolean);
  } catch {}
  // → false when it couldn't be written down.
  function save() {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(`${file}.tmp`, JSON.stringify({ folders: all }, null, 2));
      fs.renameSync(`${file}.tmp`, file);
      return true;
    } catch {
      return false;
    }
  }
  const of = (dir) => all.find((x) => samePath(x.dir, dir)) || { dir, every: 'off', to: null, making: null, files: [] };
  function put(dir, change) {
    const next = { ...of(dir), ...change };
    const before = all;
    all = [next, ...all.filter((x) => !samePath(x.dir, dir))].slice(0, 20);
    if (save()) return true;
    all = before; // (never on now and off after closing)
    return false;
  }

  const statOf = (at) => {
    try {
      const s = fs.lstatSync(at);
      return s.isFile() ? s : null; // (a link is not the file that was made)
    } catch {
      return null;
    }
  };
  const near = (a, b) => Math.abs(a - b) <= 2500 || Math.abs(Math.abs(a - b) - 3600000) <= 2500;
  // Still the file that was written down? (A drive in the old FAT format can show its times an hour off after the clocks change.)
  function same(f, dir) {
    const s = statOf(path.join(dir, f.name));
    return !!s && s.size === f.size && near(s.mtimeMs, f.mtime) && near(s.birthtimeMs, f.born);
  }

  // A file is about to be made (written down first: what a power cut leaves half done is known to be ours).
  const begin = (dir, { name, id, now = Date.now() }) => put(dir, { making: { name, id, at: now } });
  const ended = (dir) => (of(dir).making ? put(dir, { making: null }) : true);
  // A .zip ends with its list of contents. Without that it was cut off, and holds nothing anybody can open.
  function whole(at) {
    const fd = fs.openSync(at, 'r');
    try {
      const { size } = fs.fstatSync(fd);
      const end = Buffer.alloc(22);
      return size >= 22 && fs.readSync(fd, end, 0, 22, size - 22) === 22 && end.readUInt32LE(0) === 0x06054b50 && end.readUInt16LE(20) === 0;
    } finally {
      fs.closeSync(fd);
    }
  }
  // What is left of one that was cut off (the app killed, the power gone): it has the name that was written down before it
  // began, and no end. One that has its end was finished in that very moment: it stays, and is never deleted.
  function sweep(dir, place) {
    const { making } = of(dir);
    if (!making || !place || making.id !== place.id) return;
    const at = path.join(place.dir, making.name);
    try {
      const s = statOf(at);
      if (s && Math.abs(s.birthtimeMs - making.at) < SWEEP && !whole(at)) fs.unlinkSync(at);
    } catch {
      return; // (another time)
    }
    put(dir, { making: null });
  }
  // It is there, whole. → false when it couldn't be written down (then it is never deleted either).
  // s: what the file was in the moment it was done (looked up since: what it holds)
  function made(dir, { file: at, id, life, lack, memories = 0, now = Date.now(), s = statOf(at) }) {
    const name = path.basename(at);
    if (!s || !id || !NAME.test(name)) return ended(dir), false;
    const files = of(dir).files.filter((f) => !(f.id === id && f.name === name));
    return put(dir, { making: null, files: [{ name, id, at: now, size: s.size, mtime: s.mtimeMs, born: s.birthtimeMs, life: life || '', lack: lackOf(lack), memories }, ...files].slice(0, 500) });
  }
  // The older automatic files go. place: { dir, id } as found just now; isIt(): is that still that very folder?
  // → the names of those that went
  function prune(dir, place, isIt = () => true) {
    const rec = of(dir);
    if (!place || !place.id || !isIt()) return [];
    const here = rec.files.filter((f) => f.id === place.id);
    const ours = here.filter((f) => same(f, place.dir)); // (as made() wrote them down, the newest first: a clock can have been wrong)
    // What isn't the same file any more (or isn't there) is the person's business from now on.
    const left = here.filter((f) => !ours.includes(f)).map((f) => f.name);
    const forget = new Set(left);
    const gone = [];
    const newest = ours[0];
    if (newest && newest.life) {
      const life = ours.filter((f) => f.life === newest.life);
      const stay = life.slice(0, KEEP);
      for (const f of life.slice(KEEP)) {
        if (!stay.some((x) => hasAllOf(x, f))) {
          stay.push(f); // it holds what no newer one does
          continue;
        }
        if (!isIt() || !stay.every((x) => same(x, place.dir)) || !same(f, place.dir)) break;
        try {
          fs.unlinkSync(path.join(place.dir, f.name));
          gone.push(f.name);
          forget.add(f.name);
        } catch {} // (open in another program: another time)
      }
    }
    if (forget.size) put(dir, { files: rec.files.filter((f) => !(f.id === place.id && forget.has(f.name))) });
    return gone;
  }
  // The memories folder moved: the same life, somewhere else. What was known of the folder it went to is gone with it.
  function moved(from, to) {
    const mine = all.find((x) => samePath(x.dir, from));
    all = [...(mine ? [{ ...mine, dir: to }] : []), ...all.filter((x) => !samePath(x.dir, from) && !samePath(x.dir, to))];
    save();
  }
  return { of, put, begin, ended, sweep, made, prune, moved, statOf };
}

module.exports = { createAutoBackup, nameFor, NAME, EVERY, KEEP };
