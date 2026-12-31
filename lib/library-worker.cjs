/*
 * The library database's one owner: a worker thread (lib/library.cjs starts it). Every SQLite call
 * happens here, so the main process (which in the desktop app also keeps the windows responsive) never
 * waits on the disk or on SQLite. Messages: { id, op, args } in, { id, ok, value } or { id, error } out.
 *
 * What lives where (docs/plans/photo-library-foundations.md, sections A and C):
 *   items, tags, people, albums, album_items  the library as every window sees it (committed state)
 *   staged    changes a window asked for, private until a timeline save names them
 *   commits   changes a save applied ('prepared') until the timeline swap is settled
 *   changes   one row per change, so a window can ask "what changed since rev N"
 * Who last changed something is `last_by` (a commit id, 'import:<id>', 'bg' or 'sync'): Undo and Redo
 * only go ahead when it is still the one their step expects, so they never undo someone else's change.
 */
'use strict';
const { parentPort, workerData } = require('worker_threads');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const SIDES = require('./library-sides.cjs');

const DATA_DIR = workerData.dataDir;
const DB_FILE = path.join(DATA_DIR, 'library.db');
const RESTORE_FILE = path.join(DATA_DIR, 'library.restore.db');
const LOCK_FILE = path.join(DATA_DIR, 'library.lock');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const SCHEMA = 3; // 2: documents (planned as 3.1.0, joined 3.0.0). 3: people on photos and documents. Raised only by upgrade(), once copies of what was there are made
const LOG_KEEP = 100000; // change-log rows kept; a window further behind reloads everything
const STAGED_AGE = 24 * 3600 * 1000; // staged changes no save named are dropped after a day
const TEST = process.env.ALLMYLIFE_TEST_HOOKS === '1';

let sqlite = null;
try {
  sqlite = require('node:sqlite');
} catch {
  sqlite = null; // an older Node or Electron: the library is off and the page leaves it alone
}

let db = null; // the open library.db
let lockDb = null; // library.lock, held with an exclusive lock while this server owns the library
let readOnly = false;
let isNewer = false; // the timeline's own library, used by a newer AllMyLife: looked at, never changed or replaced
let spareWaiting = false; // the timeline is damaged, so nobody can say whose the waiting library is: kept, whatever comes
let noRoom = null; // the copies before an upgrade couldn't be made: { why }, and the library is only looked at
let clockOffset = 0; // tests move the clock (daily copies)
let saving = 0; // prepared commits waiting for their timeline swap: background writes wait meanwhile
const heldWrites = []; // background writes that arrived during a save

const now = () => Date.now() + clockOffset;
const localDay = (t = now()) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const randomId = (n = 15) => {
  const abc = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const b = crypto.randomBytes(n);
  let s = '';
  for (let i = 0; i < n; i++) s += abc[b[i] % 36];
  return s;
};

const TABLES = `
CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS items(
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, origin TEXT, file TEXT, thumb TEXT, poster TEXT, state TEXT NOT NULL DEFAULT 'stored',
  w INTEGER, h INTEGER, bytes INTEGER, secs REAL, taken TEXT, taken_off TEXT, taken_from TEXT, taken_sure INTEGER,
  lat REAL, lon REAL, place TEXT, place_from TEXT, caption TEXT, on_timeline INTEGER NOT NULL DEFAULT 0, deleted_at TEXT,
  src_path TEXT, src_volume TEXT, src_size INTEGER, src_mtime INTEGER, src_fp TEXT, stored_fp TEXT, quick_key TEXT, meta_ref TEXT,
  added_at TEXT, rev INTEGER NOT NULL DEFAULT 0, last_by TEXT,
  source TEXT, ikey TEXT, keys TEXT, album TEXT, story INTEGER, time TEXT, absent INTEGER NOT NULL DEFAULT 0, shows INTEGER);
CREATE TABLE IF NOT EXISTS tags(item_id TEXT NOT NULL, tag TEXT NOT NULL, PRIMARY KEY(item_id, tag));
CREATE TABLE IF NOT EXISTS people(item_id TEXT NOT NULL, person_id TEXT NOT NULL, PRIMARY KEY(item_id, person_id));
CREATE TABLE IF NOT EXISTS albums(id TEXT PRIMARY KEY, parent_id TEXT, name TEXT, kind TEXT, import_id TEXT, deleted_at TEXT, absent INTEGER NOT NULL DEFAULT 0, rev INTEGER NOT NULL DEFAULT 0, last_by TEXT);
CREATE TABLE IF NOT EXISTS album_items(album_id TEXT NOT NULL, item_id TEXT NOT NULL, origin TEXT NOT NULL, PRIMARY KEY(album_id, item_id, origin));
CREATE TABLE IF NOT EXISTS imports(id TEXT PRIMARY KEY, created TEXT, source TEXT, state TEXT, info TEXT);
CREATE TABLE IF NOT EXISTS import_items(import_id TEXT NOT NULL, rel TEXT NOT NULL, item_id TEXT, why TEXT, PRIMARY KEY(import_id, rel));
CREATE TABLE IF NOT EXISTS journal(import_id TEXT NOT NULL, rel TEXT NOT NULL, state TEXT, dest TEXT, tmp TEXT, src_size INTEGER, src_mtime INTEGER, src_fp TEXT, info TEXT, PRIMARY KEY(import_id, rel));
CREATE TABLE IF NOT EXISTS taken_back(import_id TEXT NOT NULL, what TEXT NOT NULL, id TEXT NOT NULL, by TEXT, PRIMARY KEY(import_id, what, id));
CREATE TABLE IF NOT EXISTS unchanged(t TEXT NOT NULL, by TEXT NOT NULL, was TEXT NOT NULL, PRIMARY KEY(t, by));
CREATE TABLE IF NOT EXISTS staged(id TEXT PRIMARY KEY, created INTEGER NOT NULL, kind TEXT NOT NULL, ops TEXT NOT NULL, expect TEXT, answer TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS dropped(id TEXT PRIMARY KEY, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS commits(id TEXT PRIMARY KEY, seq INTEGER NOT NULL, state TEXT NOT NULL, file_stamp TEXT, ops TEXT NOT NULL, prev TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS names(file TEXT NOT NULL, item_id TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY(file, item_id));
CREATE TABLE IF NOT EXISTS prints(item_id TEXT NOT NULL, fp TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY(item_id, fp));
CREATE TABLE IF NOT EXISTS changes(rev INTEGER NOT NULL, what TEXT NOT NULL, id TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS items_taken ON items(taken);
CREATE INDEX IF NOT EXISTS items_quick ON items(quick_key);
CREATE INDEX IF NOT EXISTS items_srcfp ON items(src_fp);
CREATE INDEX IF NOT EXISTS items_storedfp ON items(stored_fp);
CREATE INDEX IF NOT EXISTS items_deleted ON items(deleted_at);
CREATE INDEX IF NOT EXISTS items_rev ON items(rev);
CREATE INDEX IF NOT EXISTS items_file ON items(file);
CREATE INDEX IF NOT EXISTS changes_rev ON changes(rev);
CREATE INDEX IF NOT EXISTS album_items_item ON album_items(item_id);
CREATE INDEX IF NOT EXISTS albums_parent ON albums(parent_id);
CREATE INDEX IF NOT EXISTS import_items_item ON import_items(item_id);
CREATE INDEX IF NOT EXISTS taken_back_id ON taken_back(id);
`;

// Columns a window gets, in this order (one array per item keeps 100,000 items small).
const ITEM_COLS = ['id', 'kind', 'origin', 'file', 'thumb', 'poster', 'state', 'w', 'h', 'bytes', 'secs', 'taken', 'taken_off', 'taken_from', 'taken_sure', 'lat', 'lon', 'place', 'place_from', 'caption', 'on_timeline', 'deleted_at', 'added_at', 'rev', 'last_by', 'source', 'ikey', 'keys', 'album', 'story', 'time', 'absent', 'shows', 'taken_ym', 'name', 'pages', 'note', 'format', 'shelf', 'edited_at', 'apart'];
// Columns added after the first library files were made (3.0.0: what a memory's old picture records held, documents, and Find duplicates).
const ADDED_COLS = { source: 'TEXT', ikey: 'TEXT', keys: 'TEXT', album: 'TEXT', story: 'INTEGER', time: 'TEXT', absent: 'INTEGER NOT NULL DEFAULT 0', shows: 'INTEGER', opt: 'TEXT', was: 'TEXT', taken_ym: 'TEXT', name: 'TEXT', pages: 'INTEGER', note: 'TEXT', format: 'TEXT', shelf: 'TEXT', edited_at: 'TEXT', apart: 'TEXT' };
// shows: whether it shows or plays on this computer (1, 0; NULL: not looked at yet). opt: what the photo optimizer said
// (lib/optimizer.cjs): 'yes', 'no:<why it stays an exact copy>', NULL when it wasn't asked. was: the full-size
// file an optimized one took the place of (lib/library-keep.cjs, apply). taken_ym: only the year, or the year and month, is
// known ('1988', '1988-07'); taken is then NULL, so whatever puts a photo on a day (this version or an older one) leaves it be. name, pages, note, format
// (lib/docs.cjs): a document's. shelf: 'doc' for a picture kept with the documents. edited_at: when a change made to a
// document in another program was noticed (docsSeen, lib/library-keep.cjs). apart: the photos (ids, as JSON) that look the same as this one and are kept as well
// ("Keep both" in Find duplicates; public/dupes.js). The table names has every name a picture's file
// had before, and when that ended (opsNow(), below). And the import's own.
const ADDED_ELSEWHERE = { journal: { info: 'TEXT' }, import_items: { why: 'TEXT' }, staged: { stays: 'TEXT' } };
// Fields an Undo step may change ('set'), with the check each value must pass.
const str = (n) => (v) => v === null || (typeof v === 'string' && v.length <= n);
const num = (v) => v === null || (typeof v === 'number' && Number.isFinite(v));
const flag = (v) => v === 0 || v === 1;
const SETTABLE = {
  caption: str(5000),
  taken: (v) => v === null || (typeof v === 'string' && /^\d{4}-\d\d-\d\d(T\d\d:\d\d(:\d\d(\.\d{1,3})?)?)?$/.test(v)),
  taken_off: (v) => v === null || (typeof v === 'string' && /^[+-]\d\d:\d\d$/.test(v)),
  taken_from: str(40),
  taken_sure: (v) => v === null || flag(v),
  taken_ym: (v) => v === null || (typeof v === 'string' && /^\d{4}(-(0[1-9]|1[0-2]))?$/.test(v)),
  lat: (v) => num(v) && (v === null || Math.abs(v) <= 90),
  lon: (v) => num(v) && (v === null || Math.abs(v) <= 180),
  place: str(300),
  place_from: str(40),
  on_timeline: flag,
  deleted_at: str(40),
  name: (v) => v === null || (typeof v === 'string' && !!v.trim() && v.length <= 255),
  note: str(5000),
  shelf: (v) => v === null || v === 'doc',
  apart: (v) => {
    if (v === null) return true;
    try {
      const a = typeof v === 'string' && v.length <= 60000 ? JSON.parse(v) : null;
      return Array.isArray(a) && a.length > 0 && a.every((x) => typeof x === 'string' && ID_OK.test(x));
    } catch {
      return false;
    }
  },
};
// Fields a background reader never overwrites once the person set them (taken_from/place_from 'you').
const YOURS = { taken: 'taken_from', taken_off: 'taken_from', taken_sure: 'taken_from', taken_ym: 'taken_from', taken_from: 'taken_from', lat: 'place_from', lon: 'place_from', place: 'place_from', place_from: 'place_from' };
const ID_OK = /^[A-Za-z0-9_-]{1,64}$/;
/*
 * An item as a whole ('itemrec', 3.0.0): what a picture in a memory is, made or replaced as part of a
 * change (the conversion of a memory's old picture records, an import, a picture added in a form), so
 * Undo takes it back with the rest. null = not there (an item Undo took away stays as a row marked
 * absent, so who changed it last is never lost). Every record has every field, in this order. Nothing may be added to
 * it: steps and changes an older version wrote are compared and put back as they are (a document's own fields stay on
 * its row meanwhile).
 */
const FILE_OK = (v) => v === null || (typeof v === 'string' && /^(photos|pv)\/[^\\:*?"<>|]{1,2000}$/.test(v) && !/(^|\/)\.\.?(\/|$)|\/\/|[. ](\/|$)/.test(v)); // (one spelling per file: Windows reads "a//b" and "a. " as "a/b" and "a")
const ITEMREC = {
  kind: (v) => v === 'photo' || v === 'video' || v === 'document',
  origin: str(40),
  source: (v) => v === null || (typeof v === 'string' && /^[a-z]{1,20}$/.test(v)),
  file: (v) => v !== null && FILE_OK(v),
  thumb: FILE_OK,
  poster: FILE_OK,
  w: num,
  h: num,
  bytes: (v) => v === null || (Number.isSafeInteger(v) && v >= 0),
  secs: num,
  caption: str(5000),
  ikey: (v) => v === null || (typeof v === 'string' && /^[A-Za-z0-9:._-]{1,96}$/.test(v)),
  keys: (v) => {
    if (v === null) return true;
    if (typeof v !== 'string' || v.length > 25000) return false; // (200 of them)
    try {
      const a = JSON.parse(v);
      return Array.isArray(a) && a.every((k) => typeof k === 'string' && /^[A-Za-z0-9:._-]{1,96}$/.test(k));
    } catch {
      return false;
    }
  },
  album: str(200),
  story: (v) => v === null || v === 1,
  time: (v) => v === null || (typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?$/.test(v)),
  taken: SETTABLE.taken,
  taken_from: str(40),
};
const ITEMREC_COLS = Object.keys(ITEMREC);
// A whole item as sent: every field checked, in ITEMREC's order (null where it has none), or throws.
function itemrecOf(v) {
  if (v === null) return null;
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw fail('bad item');
  const out = {};
  for (const c of ITEMREC_COLS) {
    const x = v[c] === undefined ? null : v[c];
    if (!ITEMREC[c](x)) throw fail(`bad item ${c}`);
    out[c] = x;
  }
  return out;
}
const TAG_OK = (t) => typeof t === 'string' && t.trim() && t.length <= 80;

function fail(message, status = 400) {
  return Object.assign(new Error(message), { status });
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const { CARRIED } = require('./library-keep.cjs');

// ─── opening ───
function getMeta(key, d = db) {
  const r = d.prepare('SELECT value FROM meta WHERE key = ?').get(key);
  return r ? r.value : null;
}
const setMeta = (key, value) => db.prepare('INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, String(value));
const rev = () => Number(getMeta('rev') || 0);

// One writer per memories folder: library.lock is a tiny SQLite file this server keeps an exclusive
// lock on while it owns the library. The operating system lets go of it if the process dies, so a
// crash never leaves a stale lock, and a reused process number can't fool it (a pid alone could).
let refused = false; // another AllMyLife had it when lock() asked, before the timeline was read: open() doesn't take it after all
function lock() {
  if (!sqlite) return false;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  refused = !lockDb && !takeLock();
  return !refused;
}
function takeLock() {
  try {
    lockDb = new sqlite.DatabaseSync(LOCK_FILE);
    lockDb.exec('PRAGMA busy_timeout = 0; CREATE TABLE IF NOT EXISTS owner(pid INTEGER, started INTEGER)');
    lockDb.exec('BEGIN EXCLUSIVE');
    lockDb.exec('DELETE FROM owner');
    lockDb.prepare('INSERT INTO owner(pid, started) VALUES(?, ?)').run(process.pid, Date.now());
    return true; // the transaction stays open: the lock is held until close()
  } catch {
    try { lockDb && lockDb.close(); } catch {}
    lockDb = null;
    return false;
  }
}
function openDb(file, ro) {
  const d = new sqlite.DatabaseSync(file, ro ? { readOnly: true } : {});
  d.exec(`PRAGMA busy_timeout = 5000; ${ro ? '' : 'PRAGMA journal_mode = DELETE; PRAGMA synchronous = FULL; PRAGMA foreign_keys = OFF;'}`);
  return d;
}
const isThere = (file) => {
  try {
    fs.lstatSync(file);
    return true;
  } catch (err) {
    return err.code !== 'ENOENT'; // (one that can't be looked at is there)
  }
};
const nap = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
// Tried again for a while: a virus scanner often holds a file for a moment.
function patient(fn, times = 5, ms = 100) {
  for (let n = 1; ; n++) {
    try {
      return fn();
    } catch (err) {
      if (n >= times) throw err;
      nap(ms);
    }
  }
}
// What a file is: a library ({ schema, … }), null (something else, or damaged), or an error: it can't be read just now
// (another program holds it, say), and that says nothing about what it is.
function isLibrary(file) {
  let d = null;
  // Held by another program: found out at once. (SQLite goes on trying for a second and a half, each time.)
  try {
    fs.closeSync(fs.openSync(file, 'r'));
  } catch (err) {
    throw fail(`${path.basename(file)} can’t be read just now (${err.message})`, 503);
  }
  // Stopped in the middle of a write (a power cut), SQLite leaves its -journal beside the file and puts the
  // file right the next time it is opened to write. Opened only to read, it can't be read at all, and would
  // pass for damaged: so it is put right first.
  if (lockDb && fs.existsSync(`${file}-journal`)) {
    try {
      d = new sqlite.DatabaseSync(file); // (as it is: it may be a newer version's)
      d.exec('PRAGMA busy_timeout = 5000');
      getMeta('schema', d);
    } catch {
      // read below: it says what it is
    } finally {
      try { d && d.close(); } catch {}
      d = null;
    }
  }
  try {
    d = openDb(file, true);
    const schema = Number(getMeta('schema', d));
    const id = getMeta('libraryId', d);
    return schema >= 1 && id ? { schema, libraryId: id, restoreMark: getMeta('restoreMark', d), readyFor: getMeta('journalFor', d), lastRestore: getMeta('lastRestore', d) } : null;
  } catch (err) {
    if ([1, 11, 26].includes(err.errcode & 255)) return null; // (no such table, damaged, not a database)
    throw fail(`${path.basename(file)} can’t be read just now (${err.message})`, 503);
  } finally {
    try { d && d.close(); } catch {}
  }
}
function addColumns(d) {
  const have = new Set(d.prepare('PRAGMA table_info(items)').all().map((r) => r.name));
  for (const [c, type] of Object.entries(ADDED_COLS)) if (!have.has(c)) d.exec(`ALTER TABLE items ADD COLUMN ${c} ${type}`);
  for (const [t, cols] of Object.entries(ADDED_ELSEWHERE)) {
    const has = new Set(d.prepare(`PRAGMA table_info(${t})`).all().map((r) => r.name));
    for (const [c, type] of Object.entries(cols)) if (!has.has(c)) d.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${type}`);
  }
  // Pictures with no small picture yet (lib/library-import.cjs, UNSEEN).
  d.exec("CREATE INDEX IF NOT EXISTS items_looks ON items(id) WHERE shows IS NULL AND state = 'stored' AND substr(file, 1, 3) = 'pv/' AND absent = 0 AND deleted_at IS NULL");
  // And documents not read yet (UNREAD).
  d.exec("CREATE INDEX IF NOT EXISTS items_doclooks ON items(id) WHERE kind = 'document' AND shows IS NULL AND state = 'stored' AND substr(file, 1, 3) = 'pv/' AND absent = 0 AND deleted_at IS NULL");
}
// Tables, columns and the schema this version writes, all at once or not at all: a stop, or a full drive, leaves the
// library as it was. The one place the schema is raised (at a start, and for a backup's library in swapIn).
function upgrade(d) {
  d.exec('BEGIN IMMEDIATE');
  try {
    if (d.prepare("SELECT 1 x FROM sqlite_master WHERE type = 'table' AND name = 'meta'").get() && Number(getMeta('schema', d)) > SCHEMA) throw fail('a newer AllMyLife made this library', 422);
    d.exec(TABLES);
    addColumns(d);
    crashAt('upgrade-half');
    d.prepare("INSERT INTO meta(key, value) VALUES('schema', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value WHERE value != excluded.value").run(String(SCHEMA));
    d.exec('COMMIT');
  } catch (err) {
    try { d.exec('ROLLBACK'); } catch {}
    throw err;
  }
}
const crashAt = (at) => TEST && process.env.ALLMYLIFE_TEST_CRASH === at && process.kill(process.pid, 'SIGKILL');
/*
 * Before the schema is raised for the first time, the library, the timeline and its Undo history as they are go to
 * backups/before-3.1.0-… (from before documents) or before-people-tags-… (from before people on photos): an older
 * AllMyLife only looks at a library from here on. Never pruned. have: isLibrary().
 * A start that was stopped after them finds them again; copies of another day keep their names, and these get the
 * time in theirs. → the copies this call made, for when the upgrade fails after all.
 */
function copiesBefore(have) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const beside = ['allmylife.json', 'undo-history.json'].filter((n) => fs.existsSync(path.join(DATA_DIR, n)));
  const as = (tag, n) => path.join(BACKUP_DIR, `${tag}-${n}`);
  // Everything in a library, whatever it was that changed: not every write raises its rev.
  const inside = (file) => {
    const d = openDb(file, true);
    try {
      const h = crypto.createHash('sha256');
      const add = (row) => h.update(JSON.stringify(Object.values(row).map((v) => (v instanceof Uint8Array ? ['b', Buffer.from(v).toString('hex')] : [typeof v, String(v)]))));
      for (const t of d.prepare('SELECT type, name, sql FROM sqlite_master ORDER BY type, name').all()) {
        add(t);
        if (t.type !== 'table') continue;
        const rows = d.prepare(`SELECT * FROM "${t.name.replace(/"/g, '""')}" NOT INDEXED`);
        rows.setReadBigInts(true);
        for (const row of rows.iterate()) add(row);
      }
      return h.digest('hex');
    } finally {
      d.close();
    }
  };
  const same = (file, n) => {
    if (n !== 'library.db') return fs.readFileSync(file).equals(fs.readFileSync(path.join(DATA_DIR, n)));
    try {
      const was = isLibrary(file);
      return !!was && was.libraryId === have.libraryId && was.schema === have.schema && inside(file) === inside(DB_FILE);
    } catch {
      return false; // (a damaged one)
    }
  };
  const first = have.schema < 2 ? 'before-3.1.0' : 'before-people-tags';
  let tag = first;
  if (['library.db', 'allmylife.json', 'undo-history.json'].some((n) => fs.existsSync(as(tag, n)) && !(beside.concat('library.db').includes(n) && same(as(tag, n), n)))) tag = `${first}-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  const made = [];
  try {
    for (const n of ['library.db', ...beside]) {
      const out = as(tag, n);
      if (fs.existsSync(out)) continue;
      if (TEST && process.env.ALLMYLIFE_TEST_NO_COPY === n) throw Object.assign(new Error('no space left on device'), { code: 'ENOSPC' });
      const part = `${out}.part`;
      fs.rmSync(part, { force: true });
      made.push(part);
      if (n === 'library.db') {
        const d = openDb(DB_FILE, true);
        try {
          d.prepare('VACUUM INTO ?').run(part);
        } finally {
          d.close();
        }
      } else fs.copyFileSync(path.join(DATA_DIR, n), part);
      const fd = fs.openSync(part, 'r+');
      try {
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      fs.renameSync(part, out);
      made.push(out);
    }
  } catch (err) {
    drop(made);
    throw err;
  }
  return made;
}
const isFull = (err) => ['ENOSPC', 'EDQUOT'].includes(err.code) || (err.errcode & 255) === 13; // (13: SQLITE_FULL)
const drop = (files) => {
  for (const f of files) try { fs.rmSync(f, { force: true }); } catch {}
};
// Copied, then raised. → null, or why it couldn't be: then nothing in the library has changed.
function raise(have) {
  let made = [];
  let d = null;
  try {
    made = copiesBefore(have);
    crashAt('upgrade-copied');
    d = openDb(DB_FILE, false);
    upgrade(d);
    return null;
  } catch (err) {
    drop(made); // (the next start makes them again: a full drive isn't filled with one more each time)
    console.error(`  Library: the copies before its upgrade couldn’t be made (${err.message})`);
    return isFull(err) ? 'full' : 'error';
  } finally {
    try { d && d.close(); } catch {}
  }
}
function create() {
  db = openDb(DB_FILE, false);
  upgrade(db);
  if (!getMeta('libraryId')) {
    db.exec('BEGIN');
    setMeta('libraryId', `lib${randomId(16)}`);
    setMeta('rev', 0);
    setMeta('logFrom', 0);
    setMeta('lastDay', localDay());
    db.exec('COMMIT');
  }
  setMeta('writtenBy', workerData.version || '');
}

/*
 * Opens the library for the timeline on disk. tl: { libraryId, libCommits, libRestore } read from allmylife.json (by
 * the server's checker; back: the timeline from before that restore is still there), or { unread } (it can't be read
 * just now) or { damaged }. Never builds a fresh database for a timeline that names a library (section A): then the
 * state is 'missing' or 'foreign' and nothing is written.
 *
 * A timeline that names a backup's library which waits to go in (a restore stopped halfway): it goes in first. If it
 * can't, nothing is opened, by this AllMyLife or a second one: { state: 'busy', restore } with why, 'held' (a file can't
 * be read or moved just now), 'full', or 'damaged' (it never can: the server goes back to the timeline from before).
 * again: asked once more while AllMyLife runs, for what couldn't be opened then. ('stopped': the worker before this one ended by
 * itself. What waits to go in is still waited for, and a library that can't be opened is off.)
 */
const notNow = (restore) => {
  letDb();
  return { state: 'busy', restore };
};
function letDb() {
  try { db && db.close(); } catch {}
  db = null;
  readOnly = isNewer = false;
  noRoom = null;
}
function open({ tl, again = false }) {
  if (!sqlite) return { state: 'off', why: 'this version of Node has no built-in SQLite' };
  fs.mkdirSync(DATA_DIR, { recursive: true });
  letDb();
  spareWaiting = !!tl.damaged;
  let w = waits(tl);
  if (!lockDb && (refused || !takeLock())) {
    // Another AllMyLife owns this folder: read-only, if there is a library at all.
    if (w) return notNow('held');
    readOnly = true;
    if (!isThere(DB_FILE)) return { state: 'busy' };
    db = openDb(DB_FILE, true);
    return { state: 'busy', ...info() };
  }
  for (let n = 0; w && w.held && !tl.unread && n < (again ? 2 : 10); n++) {
    nap(200);
    w = waits(tl);
  }
  try {
    if (w && w.schema > SCHEMA) return newer(RESTORE_FILE);
    if (w && !w.schema) return notNow(w.held ? 'held' : 'damaged');
    if (w) {
      const r = swapIn(tl.libRestore, tl.libCommits);
      if (!r.swapped) return notNow(r.full ? 'full' : 'held');
    } else if (isThere(RESTORE_FILE) && !tl.damaged && !again) {
      // Nobody waits for it, at a start. (A newer AllMyLife's is its own to throw away; one that can't be read now goes another time.)
      try {
        const r = isLibrary(RESTORE_FILE);
        if (!r || !(r.schema > SCHEMA)) fs.rmSync(RESTORE_FILE, { force: true });
      } catch {}
    }
    return openOwn(tl, again || !!w);
  } catch (err) {
    if (!w && again !== true) throw err;
    console.error(`  Library: ${err.message}`);
    return notNow(isFull(err) ? 'full' : 'held');
  }
}
// Does the timeline on disk name a library that waits to go in, or could it? → null (no), what isLibrary() says of it,
// { held } (it can't be told just now) or {} (it is damaged; or gone, and what was there before the restore still is).
const keptAs = (mark) => path.join(BACKUP_DIR, `library-replaced-${mark}.db`);
function waits(tl) {
  if (!(tl.libRestore || tl.unread)) return null;
  const there = isThere(RESTORE_FILE);
  if (!there && !(tl.back && (isThere(DB_FILE) || isThere(keptAs(tl.libRestore))))) return null;
  if (tl.unread) return { held: true };
  let r = null;
  let held = false;
  try {
    if (there) r = isLibrary(RESTORE_FILE);
  } catch {
    held = true;
  }
  if (r) return r.restoreMark === tl.libRestore ? r : null;
  try {
    const is = db ? { lastRestore: getMeta('lastRestore') } : isThere(DB_FILE) && isLibrary(DB_FILE);
    if (is && is.lastRestore === tl.libRestore) return null; // in already: this is another one
  } catch {
    return { held: true };
  }
  return { held };
}
// again: this library was open, or went in, a moment ago: when its file can't be read, it isn't missing.
function openOwn(tl, again) {
  if (db) letDb();
  if (failing('open')) throw new Error('unable to open database file');
  let have = null;
  if (isThere(DB_FILE)) {
    try {
      have = patient(() => isLibrary(DB_FILE));
    } catch (err) {
      if (again || !tl.libraryId) throw err;
    }
  } else if (tl.damaged && isThere(RESTORE_FILE)) return { state: 'missing', wanted: null, found: null, copies: dailyCopies() }; // (a restore stopped halfway, maybe: nothing is made in its place)
  if (tl.libraryId && (!have || have.libraryId !== tl.libraryId)) {
    // Never replaced silently: the screens offer the newest daily copy, or finding the old folder.
    if (have) {
      db = openDb(DB_FILE, true);
      readOnly = true;
      isNewer = have.schema > SCHEMA; // (a restore doesn't take its place either)
    }
    return { state: have ? 'foreign' : 'missing', wanted: tl.libraryId, found: have ? have.libraryId : null, copies: dailyCopies(), newer: isNewer };
  }
  if (isThere(DB_FILE) && !have) {
    // Something is there that isn't a library (damaged): kept aside, never overwritten.
    fs.renameSync(DB_FILE, path.join(DATA_DIR, `library.damaged-${Date.now()}.db`));
  }
  if (have && have.schema > SCHEMA) return newer(DB_FILE); // before anything opens it to write
  const why = have && have.schema < SCHEMA ? raise(have) : null;
  if (why) {
    // Looked at as it is, by its older columns; the next start tries again.
    db = openDb(DB_FILE, true);
    readOnly = true;
    noRoom = { why };
    return { state: 'nocopy', why, ...info() };
  }
  create();
  // (Which changes were saved, only the timeline says. While it can't be read, or is lost, they wait as they are: for the next save
  // over it, or the copy the person takes.)
  const settled = tl.damaged || tl.unread ? null : recover(tl.libCommits || []);
  dropOldStaged();
  try {
    damagedAside(); // (a stop can come between a restore and this)
  } catch (err) {
    console.error(`  Library: ${err.message}`);
  }
  return { state: 'on', recovered: settled, ...info() };
}
// Has anything ever been in it? Also asked before it is opened (otherItems, server.js).
function hasItems() {
  const any = (d) => !!d.prepare('SELECT 1 x FROM items LIMIT 1').get();
  if (db) return any(db);
  if (!sqlite || !isThere(DB_FILE)) return false;
  const d = openDb(DB_FILE, true);
  try {
    return any(d);
  } finally {
    d.close();
  }
}
// A newer AllMyLife used this library: it is read, and nothing in it is changed.
function newer(file) {
  db = openDb(file, true);
  readOnly = isNewer = true;
  return { state: 'newer', ...info() };
}
function info() {
  const schema = Number(getMeta('schema'));
  return { libraryId: getMeta('libraryId'), rev: rev(), schema, readOnly, newer: schema > SCHEMA };
}
function close() {
  letDb();
  if (lockDb) {
    try { lockDb.exec('ROLLBACK'); } catch {}
    try { lockDb.close(); } catch {}
    lockDb = null;
  }
  return true;
}

// ─── writing ───
// One change-log row per thing changed, and the item's own rev. Returns the new rev.
function bump() {
  const r = rev() + 1;
  setMeta('rev', r);
  return r;
}
function logChange(r, what, id) {
  sql('INSERT INTO changes(rev, what, id) VALUES(?, ?, ?)').run(r, what, id);
  if (what === 'item') sql('UPDATE items SET rev = ? WHERE id = ?').run(r, id);
  else sql('UPDATE albums SET rev = ? WHERE id = ?').run(r, id);
}
function pruneLog() {
  const n = db.prepare('SELECT COUNT(*) n FROM changes').get().n;
  if (n <= LOG_KEEP * 1.5) return;
  const cut = db.prepare('SELECT rev FROM changes ORDER BY rev DESC LIMIT 1 OFFSET ?').get(LOG_KEEP).rev;
  db.prepare('DELETE FROM changes WHERE rev <= ?').run(cut);
  setMeta('logFrom', cut);
}
function tx(fn) {
  if (readOnly || !db) throw fail('The library is open in another AllMyLife, or it couldn’t be opened', 423);
  dailyCopyIfNewDay();
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch {}
    throw err;
  }
}

// A statement used once per picture of a change: prepared once, not a hundred thousand times.
let ready = { db: null, by: new Map() };
function sql(text) {
  if (ready.db !== db) ready = { db, by: new Map() };
  let q = ready.by.get(text);
  if (!q) ready.by.set(text, (q = db.prepare(text)));
  return q;
}
// The value an op works on, as it is in the database now.
function current(k, t, f) {
  const id = t.slice(2);
  if (k === 'set') {
    const r = sql(`SELECT ${f} v FROM items WHERE id = ?`).get(id);
    if (!r) throw fail(`no item ${id}`);
    return r.v ?? null;
  }
  if (k === 'tag') return !!sql('SELECT 1 x FROM tags WHERE item_id = ? AND tag = ?').get(id, f);
  if (k === 'person') return !!sql('SELECT 1 x FROM people WHERE item_id = ? AND person_id = ?').get(id, f);
  if (k === 'album') return sql('SELECT origin FROM album_items WHERE album_id = ? AND item_id = ? ORDER BY origin').all(f, id).map((r) => r.origin);
  if (k === 'itemrec') {
    const r = sql(`SELECT ${ITEMREC_COLS.join(', ')}, absent, state FROM items WHERE id = ?`).get(id);
    if (!r || r.absent || r.state === 'gone') return null; // (gone: emptied from Recently deleted)
    const out = {};
    for (const c of ITEMREC_COLS) out[c] = r[c] ?? null;
    return out;
  }
  if (k === 'albumrec') {
    // An album that an Undo took away stays as a row marked absent, so who changed it last is never lost.
    const r = sql('SELECT parent_id, name, kind, import_id, deleted_at, absent FROM albums WHERE id = ?').get(id);
    return r && !r.absent ? { parent: r.parent_id ?? null, name: r.name ?? '', kind: r.kind ?? 'you', import: r.import_id ?? null, deleted: r.deleted_at ?? null } : null;
  }
  throw fail(`unknown change ${k}`);
}
function lastBy(t) {
  const r = sql(`SELECT last_by FROM ${t[0] === 'i' ? 'items' : 'albums'} WHERE id = ?`).get(t.slice(2));
  return r ? r.last_by ?? null : null;
}
function put(k, t, f, v) {
  const id = t.slice(2);
  if (k === 'set') sql(`UPDATE items SET ${f} = ? WHERE id = ?`).run(v, id);
  else if (k === 'tag') {
    if (v) sql('INSERT OR IGNORE INTO tags(item_id, tag) VALUES(?, ?)').run(id, f);
    else sql('DELETE FROM tags WHERE item_id = ? AND tag = ?').run(id, f);
  } else if (k === 'person') {
    if (v) sql('INSERT OR IGNORE INTO people(item_id, person_id) VALUES(?, ?)').run(id, f);
    else sql('DELETE FROM people WHERE item_id = ? AND person_id = ?').run(id, f);
  } else if (k === 'album') {
    sql('DELETE FROM album_items WHERE album_id = ? AND item_id = ?').run(f, id);
    for (const o of v) sql('INSERT INTO album_items(album_id, item_id, origin) VALUES(?, ?, ?)').run(f, id, o);
  } else if (k === 'itemrec') {
    if (v === null) sql('UPDATE items SET absent = 1 WHERE id = ?').run(id);
    else {
      const cols = ITEMREC_COLS;
      sql(`INSERT INTO items(id, ${cols.join(', ')}, state, added_at, absent) VALUES(?, ${cols.map(() => '?').join(', ')}, 'stored', ?, 0) ON CONFLICT(id) DO UPDATE SET ${cols.map((c) => `${c} = excluded.${c}`).join(', ')}, deleted_at = CASE WHEN items.state = 'gone' THEN NULL ELSE items.deleted_at END, state = 'stored', absent = 0`).run(id, ...cols.map((c) => v[c]), new Date(now()).toISOString());
    }
  } else if (k === 'albumrec') {
    if (v === null) sql('INSERT INTO albums(id, absent) VALUES(?, 1) ON CONFLICT(id) DO UPDATE SET absent = 1').run(id);
    else sql('INSERT INTO albums(id, parent_id, name, kind, import_id, deleted_at, absent) VALUES(?, ?, ?, ?, ?, ?, 0) ON CONFLICT(id) DO UPDATE SET parent_id = excluded.parent_id, name = excluded.name, kind = excluded.kind, import_id = excluded.import_id, deleted_at = excluded.deleted_at, absent = 0').run(id, v.parent, v.name, v.kind, v.import, v.deleted);
  }
}
const setBy = (t, by) => sql(`UPDATE ${t[0] === 'i' ? 'items' : 'albums'} SET last_by = ? WHERE id = ?`).run(by, t.slice(2));

// A whole item as an Undo step, a change on its way or a window that hasn't heard yet has it: optimized since, its
// file is another one (or the full-size one again), and naming the old one would lose the photo. Everything else in it stays as it says.
function itemNow(t, v) {
  if (!v) return v;
  const r = sql('SELECT i.file, i.bytes FROM names n JOIN items i ON i.id = n.item_id WHERE n.item_id = ? AND n.file = ? AND i.file != n.file').get(t.slice(2), v.file);
  if (r) return { ...v, file: r.file, bytes: r.bytes };
  // A document edited in another program since is still the one that was added (docsSeen, lib/library-keep.cjs).
  const d = v.kind === 'document' && sql("SELECT bytes, thumb, poster, taken, taken_from, absent, edited_at FROM items WHERE id = ? AND kind = 'document' AND file = ? AND state != 'gone'").get(t.slice(2), v.file);
  if (!d) return v;
  const small = (c) => (d.absent && !d.edited_at ? d[c] ?? v[c] : d[c] ?? null);
  // (Its date is read in its file a moment after it was added: docSeen, lib/library-import.cjs.)
  const dated = !v.taken && !v.taken_from && d.taken_from === 'document' ? { taken: d.taken, taken_from: d.taken_from } : {};
  return { ...v, bytes: d.bytes ?? null, thumb: small('thumb'), poster: small('poster'), ...dated };
}
const opsNow = (text) => JSON.parse(text).map((op) => (op[0] === 'itemrec' ? [op[0], op[1], op[2], itemNow(op[1], op[3]), itemNow(op[1], op[4])] : op));

// A wanted change as the page sends it -> [k, t, f, wanted] after checking it, or an error.
function wanted(op) {
  if (!Array.isArray(op)) throw fail('bad change');
  const [k, a, b, c] = op;
  if (k === 'set') {
    if (!ID_OK.test(a) || !Object.hasOwn(SETTABLE, b) || !SETTABLE[b](c)) throw fail(`bad change of ${b}`);
    return [k, `i:${a}`, b, c];
  }
  if (k === 'tag') {
    if (!ID_OK.test(a) || !TAG_OK(b) || typeof c !== 'boolean') throw fail('bad tag change');
    return [k, `i:${a}`, b.trim(), c];
  }
  if (k === 'person') {
    // Someone of the timeline's people, by id: their name and the rest are only there.
    if (!ID_OK.test(a) || typeof b !== 'string' || !ID_OK.test(b) || typeof c !== 'boolean') throw fail('bad person change');
    return [k, `i:${a}`, b, c];
  }
  if (k === 'album') {
    if (!ID_OK.test(a) || !ID_OK.test(b) || typeof c !== 'boolean') throw fail('bad album change');
    return [k, `i:${a}`, b, c];
  }
  if (k === 'itemrec') {
    // ['itemrec', item, { kind, file, ... } | null]
    if (!ID_OK.test(a)) throw fail('bad item');
    return [k, `i:${a}`, '', itemNow(`i:${a}`, itemrecOf(b === undefined ? null : b))];
  }
  if (k === 'albumrec') {
    // ['albumrec', album, { name, parent, kind, import, deleted } | null]
    const c = b === undefined ? null : b;
    if (!ID_OK.test(a)) throw fail('bad album');
    if (c !== null) {
      if (!c || typeof c !== 'object' || typeof c.name !== 'string' || c.name.length > 200) throw fail('bad album');
      if (c.parent != null && !ID_OK.test(c.parent)) throw fail('bad album parent');
      return [k, `a:${a}`, '', { parent: c.parent ?? null, name: c.name, kind: c.kind === 'import' || c.kind === 'doc' ? c.kind : 'you', import: typeof c.import === 'string' ? c.import : null, deleted: typeof c.deleted === 'string' ? c.deleted : null }];
    }
    return [k, `a:${a}`, '', null];
  }
  throw fail('unknown change');
}
// An op of an Undo or Redo: [k, t, f, expected now, wanted], checked as a whole.
function checked(op) {
  if (!Array.isArray(op) || op.length !== 5 || typeof op[1] !== 'string' || !/^[ia]:[A-Za-z0-9_-]{1,64}$/.test(op[1])) throw fail('bad change');
  const [k, t, f, b, a] = op;
  if (k === 'set' && !(Object.hasOwn(SETTABLE, f) && SETTABLE[f](a) && SETTABLE[f](b))) throw fail('bad change');
  if (k === 'tag' && !(TAG_OK(f) && typeof a === 'boolean' && typeof b === 'boolean')) throw fail('bad change');
  if (k === 'person' && !(t[0] === 'i' && ID_OK.test(f) && typeof a === 'boolean' && typeof b === 'boolean')) throw fail('bad change');
  if (k === 'album' && !(ID_OK.test(f) && Array.isArray(a) && Array.isArray(b) && [...a, ...b].every((o) => typeof o === 'string' && o.length <= 80))) throw fail('bad change');
  if (k === 'albumrec' && t[0] !== 'a') throw fail('bad change');
  if (k === 'itemrec') {
    if (t[0] !== 'i') throw fail('bad change');
    return [k, t, '', itemNow(t, itemrecOf(b)), itemNow(t, itemrecOf(a))];
  }
  if (!['set', 'tag', 'person', 'album', 'albumrec', 'itemrec'].includes(k)) throw fail('bad change');
  return op;
}

// An import's album that a Restore brings back, or its Undo sets aside. An import can do either meanwhile, so
// neither ever stops a change or a save. (A folder of documents has a kind of its own, whoever made it.)
const madeByImport = (r) => !!r && (r.kind === 'import' || (r.kind === 'doc' && !!r.import));
const thereAlready = ([k, , , b, a], is) => k === 'albumrec' && b === null && madeByImport(a) && madeByImport(is);
const setsAside = ([k, , , b, a]) => k === 'albumrec' && a === null && madeByImport(b);
// (Made anew by another import of the same folder, it is still that album.)
function asItIs(op, is) {
  const [k, t, f, b, a] = op;
  if (k !== 'albumrec' || !madeByImport(b) || !is || is.import === b.import || !same({ ...is, import: b.import }, b)) return op;
  return [k, t, f, is, a && a.import === b.import ? { ...a, import: is.import } : a];
}
// The ops of a staged change as they fit now: without the photos an import brought back too, and the albums that
// are there already, that aren't any more, or that show something an import brought since.
function fitting(all, undo) {
  const at = new Map(); // what an earlier op of the same change makes of it
  const ops = [];
  let changed = false;
  const comes = new Set(all.filter((o) => o[0] === 'albumrec' && o[3] === null && o[4]).map((o) => o[1].slice(2)));
  for (const asked of all) {
    const [k, t, f, b, a] = asked;
    // Taken out of an album that comes back (strays), and an import that brought it back first did the same.
    if (k === 'album' && !a.length && b.length && comes.has(f) && !current(k, t, f).length) {
      changed = true;
      continue;
    }
    if (k === 'set' && f === 'deleted_at' && a === null && b !== null && !at.has(t) && sql('SELECT 1 x FROM items WHERE id = ? AND deleted_at IS NULL').get(t.slice(2))) {
      changed = true;
      continue;
    }
    if (k !== 'albumrec') {
      if (f === 'deleted_at') at.set(t, a);
      ops.push(asked);
      continue;
    }
    const is = at.has(t) ? at.get(t) : current(k, t, f);
    const op = asItIs(asked, is);
    if (op !== asked) changed = true;
    if (thereAlready(op, is) || (undo && setsAside(op) && !same(is, op[3]))) {
      changed = true;
      at.set(t, is);
      continue;
    }
    at.set(t, op[4]);
    ops.push(op);
  }
  const its = new Map((undo ? ops.filter(setsAside) : []).map((o) => [o[1].slice(2), o]));
  if (its.size) {
    const next = new Map(ops.map((o) => [`${o[0]}|${o[1]}|${o[2]}`, o[4]]));
    const now = (k, t, f) => (next.has(`${k}|${t}|${f}`) ? next.get(`${k}|${t}|${f}`) : current(k, t, f));
    const keep = IMPORT_INSIDE.albumsKept({ albums: [...its.keys()], parentOf: (x) => its.get(x)[3].parent, now, more: [], others: [] });
    if (keep.size) return ops.filter((o) => !(setsAside(o) && keep.has(o[1].slice(2))));
  }
  return changed ? ops : all;
}

// A picture, an album and who is in it as they will be: over, or else the library.
function asIn(over) {
  const item = (t) => {
    const row = sql('SELECT kind, shelf, on_timeline, source FROM items WHERE id = ?').get(t.slice(2));
    const rec = over.get(`itemrec|${t}|`);
    if (!row && !rec) return null;
    const is = { ...row, ...(rec ? { kind: rec.kind, source: rec.source } : {}) };
    for (const f of ['shelf', 'on_timeline']) if (over.has(`set|${t}|${f}`)) is[f] = over.get(`set|${t}|${f}`);
    return is;
  };
  const album = (id) => {
    if (over.has(`albumrec|a:${id}|`)) return over.get(`albumrec|a:${id}|`);
    return sql('SELECT kind, parent_id parent FROM albums WHERE id = ? AND absent = 0').get(id) || null;
  };
  const isIn = (t, id) => (over.has(`album|${t}|${id}`) ? over.get(`album|${t}|${id}`).length > 0 : !!sql('SELECT 1 x FROM album_items WHERE album_id = ? AND item_id = ?').get(id, t.slice(2)));
  return { item, album, isIn };
}
/*
 * Photos and documents stay apart (lib/library-sides.cjs), looked at in the library as a change leaves it, so its ops
 * may come in any order: only documents and pictures moved to them are in folders, and nothing else is; an album and a
 * folder are never in one another, nor turned into one another; nothing on the documents side is on the timeline; only a
 * picture can be moved there, and never one of a post. over: what the change makes of things, by `k|t|f`, where it
 * isn't in the library yet. → null, or { target, why }. Asked at the stage, and again as it lands: two windows can each
 * make a change that is fine by itself.
 */
function mixes(ops, over = new Map()) {
  const { item, album, isIn } = asIn(over);
  const apart = (is, id) => {
    const a = album(id);
    return !a || SIDES.fits(is, a) ? null : SIDES.isDoc(is) ? 'A document can’t be in an album of photos.' : 'A photo can’t be in a folder of documents. Move it to Documents first.';
  };
  let named = null; // an item -> the albums this change says something of, worked out once
  const albumsOf = (t) => {
    if (!named) {
      named = new Map();
      for (const o of ops) if (o[0] === 'album') named.has(o[1]) ? named.get(o[1]).push(o[2]) : named.set(o[1], [o[2]]);
    }
    return named.get(t) || [];
  };
  for (const [k, t, f, , a] of ops) {
    let why = null;
    if (k === 'albumrec' && a) {
      const was = sql('SELECT kind FROM albums WHERE id = ?').get(t.slice(2));
      const up = a.parent && album(a.parent);
      if (was && was.kind && SIDES.isFolder(was) !== SIDES.isFolder(a)) why = 'A folder of documents can’t become an album, or an album a folder.';
      else if (up && !SIDES.nests(a, up)) why = 'Folders of documents and albums of photos can’t be in one another.';
    } else if (k === 'itemrec' && a) {
      const was = sql('SELECT kind FROM items WHERE id = ?').get(t.slice(2));
      if (was && was.kind !== a.kind && (was.kind === 'document' || a.kind === 'document')) why = 'A photo can’t become a document, or a document a photo.';
    } else if (k === 'album' && a.length) {
      const is = isIn(t, f) && item(t); // (taken out again later in the same change)
      if (is) why = apart(is, f);
    } else if (k === 'set' && f === 'on_timeline' && a) {
      const is = item(t);
      if (is && is.on_timeline && SIDES.isDoc(is)) why = 'A document can’t be on the timeline by itself.';
    } else if (k === 'set' && f === 'shelf') {
      const is = item(t);
      if (!is) continue;
      if (is.shelf && is.kind !== 'photo') why = 'Only a photo can be moved to Documents.';
      else if (is.shelf && SIDES.POSTS.has(is.source)) why = 'A photo of a post stays with its post.';
      else if (is.shelf && is.on_timeline) why = 'A document can’t be on the timeline by itself.';
      else {
        const ids = new Set(sql('SELECT DISTINCT album_id id FROM album_items WHERE item_id = ?').all(t.slice(2)).map((r) => r.id));
        for (const id of albumsOf(t)) ids.add(id);
        for (const id of ids) if (!why && isIn(t, id)) why = apart(is, id);
      }
    }
    if (why) return { target: t, why };
  }
  return null;
}

/*
 * An album that comes back (an Undo, a Redo, a Restore) still knows who was in it, and some may have changed sides while
 * it was away: a picture moved to Documents, say. Those are taken out of it by the same change, so its Undo puts them
 * back where they were; an album inside it that can't be there any more stands by itself. → those ops
 */
function strays(ops, over = new Map()) {
  const { item, isIn } = asIn(over);
  const valueOf = (k, t, f) => (over.has(`${k}|${t}|${f}`) ? over.get(`${k}|${t}|${f}`) : current(k, t, f));
  const out = [];
  const asked = new Set(ops.filter((o) => o[0] === 'album' && o[4].length).map((o) => `${o[1]}|${o[2]}`)); // (put in by this very change: mixes says no)
  for (const [k, album, , b, a] of ops) {
    if (k !== 'albumrec' || b !== null || !a) continue;
    const id = album.slice(2);
    for (const m of sql('SELECT DISTINCT item_id i FROM album_items WHERE album_id = ?').all(id)) {
      const t = `i:${m.i}`;
      const is = !asked.has(`${t}|${id}`) && isIn(t, id) && item(t);
      if (is && !SIDES.fits(is, a)) out.push(['album', t, id, valueOf('album', t, id), []]);
    }
    for (const c of sql('SELECT id FROM albums WHERE parent_id = ? AND absent = 0').all(id)) {
      const rec = valueOf('albumrec', `a:${c.id}`, '');
      if (rec && rec.parent === id && !SIDES.nests(rec, a)) out.push(['albumrec', `a:${c.id}`, '', rec, { ...rec, parent: null }]);
    }
  }
  return out;
}

/*
 * Stage: { id, pending: [ids], ops, expect?, sure? } -> { ok, ops: [[k, t, f, before, after]], from: { target: last_by } }
 * or { refused }. Nothing anyone can see changes: the answer becomes the page's Undo step, and the change
 * is applied only when a timeline save names it (prepare). `pending` are this window's own earlier
 * commits not saved yet, in order: the answer reads the library as it will be once they land, so a quick
 * second change, or an Undo right after a change, works before the save. Asking again with the same id
 * gives the same answer (a lost answer is retried safely).
 * sure, of a merge of duplicates: { id of each version: [who changed it last, the albums it is in (null: not asked)], as the page
 * saw it }. When one of them isn't among the photos any more, or was changed or put in another album since (an import leaves what
 * the person changed last theirs), it is refused: here, and again when it is saved.
 */
const MAX_OPS = 1000000; // Set the place on 100,000 pictures is 400,000
const holds = (sure, valueOf, byOf) => Object.entries(sure).every(([id, v]) => {
  const [by, albums] = Array.isArray(v) ? v : [v]; // (a merge staged by an earlier 3.0.0)
  const t = `i:${id}`;
  if (albums && !sql('SELECT DISTINCT album_id a FROM album_items WHERE item_id = ?').all(id).every(({ a }) => albums.includes(a) || !valueOf('album', t, a).length)) return false;
  return valueOf('itemrec', t, '') && !valueOf('set', t, 'deleted_at') && !valueOf('set', t, 'shelf') && (byOf(t) ?? null) === by;
});
// (In one transaction: read one by one, every value would open and close the file again.)
const stage = (args) => tx(() => stageNow(args));
// How far a very large change is, for whoever asks (server.js, /api/library/progress).
const tell = (id, done, total) => done % 2000 || parentPort.postMessage({ progress: { id, done, total } });
function stageNow({ id, pending = [], ops, expect = null, sure = null }) {
  if (!ID_OK.test(String(id)) || (sure && !Object.entries(sure).every(([x, v]) => ID_OK.test(x) && Array.isArray(v) && (v[0] === null || typeof v[0] === 'string') && (v[1] === null || Array.isArray(v[1])))) || !Array.isArray(ops) || !ops.length || ops.length > MAX_OPS || !Array.isArray(pending)) throw fail('bad stage');
  const again = db.prepare('SELECT answer FROM staged WHERE id = ?').get(id);
  if (again) return JSON.parse(again.answer);
  // The library as it will be once this window's pending commits land: values and who changed them last.
  const over = new Map(); // `${k}|${t}|${f}` -> value
  const overBy = new Map(); // target -> by
  for (const pid of pending) {
    const row = db.prepare('SELECT ops FROM staged WHERE id = ? AND id NOT IN (SELECT id FROM commits)').get(String(pid));
    if (!row) continue; // already applied, or dropped
    for (const [k, t, f, , a] of opsNow(row.ops)) {
      over.set(`${k}|${t}|${f}`, a);
      overBy.set(t, String(pid));
    }
  }
  const valueOf = (k, t, f) => {
    const key = `${k}|${t}|${f}`;
    return over.has(key) ? over.get(key) : current(k, t, f);
  };
  const byOf = (t) => (overBy.has(t) ? overBy.get(t) : lastBy(t));
  if (sure && !holds(sure, valueOf, byOf)) return { refused: 'changed' };
  const out = [];
  const from = {};
  if (expect) {
    // Undo or Redo: every value and every "last changed by" must be exactly what the step expects.
    for (const asked of ops.map(checked)) {
      tell(id, out.length, ops.length);
      const [k, t, f] = asked;
      const is = valueOf(k, t, f);
      const op = asItIs(asked, is);
      const b = op[3];
      if (thereAlready(op, is)) continue; // (an Undo left it there: albumsKept)
      if (!Object.hasOwn(from, t)) {
        if (byOf(t) !== (expect[t] ?? null) && !(setsAside(op) && same(is, b))) return { refused: 'changed', target: t };
        from[t] = expect[t] ?? null;
      }
      if (!same(is, b)) return { refused: 'changed', target: t };
      out.push(op);
      over.set(`${k}|${t}|${f}`, op[4]);
    }
  } else {
    for (const op of ops.map(wanted)) {
      tell(id, out.length, ops.length);
      const [k, t, f, w] = op;
      if (!Object.hasOwn(from, t)) {
        if (k !== 'albumrec' && k !== 'itemrec' && !sql('SELECT 1 x FROM items WHERE id = ?').get(t.slice(2))) throw fail(`no item ${t.slice(2)}`);
        from[t] = byOf(t);
      }
      const b = valueOf(k, t, f);
      let a = w;
      if (k === 'album') a = w ? [...new Set([...b, 'you'])].sort() : [];
      out.push([k, t, f, b, a]);
      over.set(`${k}|${t}|${f}`, a);
    }
  }
  const aside = expect ? out.filter(([k, , , b, a]) => k === 'albumrec' && a === null && madeByImport(b)).map((o) => o[1].slice(2)) : [];
  if (aside.length) {
    const were = new Map(out.filter((o) => o[0] === 'albumrec').map((o) => [o[1].slice(2), o[3]]));
    const more = [...over].filter(([k, v]) => k.startsWith('album|') && v.length).map(([k]) => [k.split('|')[2], k.split('|')[1].slice(2)]);
    const others = [...over].filter(([k, v]) => k.startsWith('albumrec|') && v).map(([k]) => k.split('|')[1].slice(2));
    const keep = IMPORT_INSIDE.albumsKept({ albums: aside, parentOf: (x) => (were.get(x) || {}).parent, now: valueOf, more, others });
    for (let i = out.length - 1; i >= 0; i--) if (out[i][0] === 'albumrec' && out[i][4] === null && keep.has(out[i][1].slice(2))) delete from[out.splice(i, 1)[0][1]];
  }
  // Restored pictures bring back the albums that Remove this import set aside with them (lib/library-import.cjs).
  const restored = out.filter(([k, , f, b, a]) => k === 'set' && f === 'deleted_at' && b !== null && a === null).map((o) => o[1].slice(2));
  for (const [album, rec] of restored.length ? IMPORT_INSIDE.albumsBack({ items: restored, here: (x) => valueOf('albumrec', `a:${x}`, '') }) : []) {
    const t = `a:${album}`;
    if (!Object.hasOwn(from, t)) from[t] = byOf(t);
    if (expect) expect = { ...expect, [t]: from[t] };
    out.push(['albumrec', t, '', null, rec]);
    over.set(`albumrec|${t}|`, rec);
  }
  for (const op of strays(out, over)) {
    const [k, t, f] = op;
    if (!Object.hasOwn(from, t)) from[t] = byOf(t);
    if (expect) expect = { ...expect, [t]: from[t] };
    out.push(op);
    over.set(`${k}|${t}|${f}`, op[4]);
  }
  const mixed = mixes(out, over);
  if (mixed && expect) return { refused: 'mixed', target: mixed.target };
  if (mixed) throw fail(mixed.why, 409);
  const answer = { ok: true, ops: out, from };
  db.prepare('INSERT INTO staged(id, created, kind, ops, expect, answer, stays) VALUES(?, ?, ?, ?, ?, ?, ?)').run(id, now(), expect ? 'check' : 'new', JSON.stringify(out), expect ? JSON.stringify(expect) : null, JSON.stringify(answer), sure ? JSON.stringify(sure) : null);
  return answer;
}

/*
 * In the save queue, before the timeline is written: settles older prepared commits against the timeline
 * on disk (disk = its libCommits), then applies, in the order the body lists them, the staged commits it
 * names that aren't applied yet, all in one transaction, and records them 'prepared'. A change that no
 * longer fits (someone else changed the same thing first) refuses the whole save: { conflict }. So does one of `news` (those that
 * no save has carried yet) that nothing is known of here. disk: null, there is no timeline to settle anything by.
 */
function prepare({ names = [], stamp = '', disk = null, news = [] }) {
  if (!db || readOnly) return { applied: [] };
  if (disk) recover(disk);
  const todo = [];
  for (const id of names) {
    if (typeof id !== 'string' || !ID_OK.test(id)) continue;
    const row = db.prepare('SELECT id, kind, ops, expect, stays FROM staged WHERE id = ? AND id NOT IN (SELECT id FROM commits)').get(id);
    if (row) todo.push(row);
    else if (news.includes(id) && !(disk || []).includes(id) && !db.prepare('SELECT 1 x FROM commits WHERE id = ?').get(id)) throw Object.assign(fail('unknown'), { conflict: id });
    // Dropped unsaved (a day old at a start, or left behind by a restore): the save can't carry it, so it is
    // refused (the page offers Load the latest) rather than saved without its library change.
    // (One the timeline on disk lists was saved; its library may have been replaced since.)
    else if (!(disk || []).includes(id) && db.prepare('SELECT 1 x FROM dropped WHERE id = ?').get(id)) throw Object.assign(fail('dropped'), { conflict: id });
  }
  if (!todo.length) return { applied: [] };
  const out = tx(() => {
    let seq = Number(db.prepare('SELECT MAX(seq) m FROM commits').get().m || 0);
    const r = bump();
    const touched = new Set();
    for (const row of todo) {
      const all = opsNow(row.ops);
      const expect = row.expect ? JSON.parse(row.expect) : null;
      // (Changed, deleted or moved since, in another window or with its import: what goes would be in no memory any more.)
      if (row.stays && !holds(JSON.parse(row.stays), current, lastBy)) throw Object.assign(fail('changed'), { conflict: row.id });
      let ops = fitting(all, !!expect);
      const prev = {};
      for (const [, t] of ops) if (!Object.hasOwn(prev, t)) prev[t] = lastBy(t);
      const aside = new Set(ops.filter(setsAside).map((o) => o[1]));
      if (expect) for (const t of Object.keys(prev)) if (prev[t] !== (expect[t] ?? null) && !aside.has(t)) throw Object.assign(fail('changed'), { conflict: row.id });
      for (const [k, t, f, b, a] of ops) {
        if (k !== 'albumrec' && k !== 'itemrec' && t[0] === 'i' && !sql('SELECT 1 x FROM items WHERE id = ?').get(t.slice(2))) throw Object.assign(fail('gone'), { conflict: row.id });
        if (!same(current(k, t, f), b)) throw Object.assign(fail('changed'), { conflict: row.id });
        put(k, t, f, a);
      }
      // (Another window moved a picture since this was staged.)
      const more = strays(ops);
      for (const [k, t, f, , a] of more) {
        if (!Object.hasOwn(prev, t)) prev[t] = lastBy(t);
        put(k, t, f, a);
      }
      if (more.length) ops = [...ops, ...more];
      if (mixes(ops)) throw Object.assign(fail('mixed'), { conflict: row.id });
      // An album (or a photo) left as it is counts as this change's all the same (the page's steps expect that), unless a person
      // changed it elsewhere; and the page reads it again (libLanded).
      const had = new Set(ops.map((o) => o[1]));
      const left = ops === all ? [] : [...new Set(all.map((o) => o[1]))].filter((t) => !had.has(t));
      for (const t of left) {
        touched.add(t);
        const by = lastBy(t);
        if ((expect && by === expect[t]) || IMPORT_INSIDE.whoOf(t, by)) prev[t] = by;
      }
      for (const t of Object.keys(prev)) {
        setBy(t, row.id);
        touched.add(t);
      }
      IMPORT_INSIDE.carry({ id: row.id, ops, prev, again: !!expect, left });
      db.prepare('INSERT INTO commits(id, seq, state, file_stamp, ops, prev) VALUES(?, ?, ?, ?, ?, ?)').run(row.id, ++seq, 'prepared', String(stamp), ops === all ? row.ops : JSON.stringify(ops), JSON.stringify(prev));
    }
    for (const t of touched) logChange(r, t[0] === 'i' ? 'item' : 'album', t.slice(2));
    return { applied: todo.map((x) => x.id), rev: r };
  });
  saving++; // only once it is really in the library: a refused one is never settled
  return out;
}
// After the timeline swap: the commits are settled (their staged rows go too).
function done({ ids = [] }) {
  if (!db || readOnly) return true;
  // Whatever happens, the writes that wait go on: the timeline on disk settles these commits at the next save.
  try {
    if (failing('done')) throw new Error('database or disk is full');
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const id of ids) {
        db.prepare('DELETE FROM commits WHERE id = ?').run(id);
        db.prepare('DELETE FROM staged WHERE id = ?').run(id);
      }
      db.exec('COMMIT');
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch {}
      throw err;
    }
  } finally {
    release();
  }
  return true;
}
// The timeline couldn't be written: undo what prepare applied (the page saves again later).
function abort({ ids = [] }) {
  try {
    return recover([], ids);
  } finally {
    release();
  }
}
function release() {
  saving = 0;
  while (heldWrites.length && !saving) {
    const job = heldWrites.shift();
    try { job.resolve(job.run()); } catch (err) { job.reject(err); }
  }
}

/*
 * Recovery (section C.4): a prepared commit is done if the timeline on disk lists it (`settled`), else it
 * is undone, newest first, each change put back only where the thing is still that commit's. Its staged
 * row stays, so the page's next save applies it again. `only` limits it to those ids (abort).
 */
function recover(settled, only = null) {
  if (!db || readOnly) return { done: 0, undone: 0 };
  const listed = new Set((settled || []).map(String));
  const rows = db.prepare("SELECT id, ops, prev FROM commits WHERE state = 'prepared' ORDER BY seq DESC").all().filter((r) => !only || only.includes(r.id));
  if (!rows.length) return { done: 0, undone: 0 };
  let doneN = 0;
  let undone = 0;
  tx(() => {
    let r = null;
    for (const row of rows) {
      if (listed.has(row.id)) {
        db.prepare('DELETE FROM commits WHERE id = ?').run(row.id);
        db.prepare('DELETE FROM staged WHERE id = ?').run(row.id);
        doneN++;
        continue;
      }
      const ops = opsNow(row.ops);
      const prev = JSON.parse(row.prev);
      const mine = new Set(Object.keys(prev).filter((t) => lastBy(t) === row.id));
      for (let i = ops.length - 1; i >= 0; i--) {
        const [k, t, f, b] = ops[i];
        if (mine.has(t)) put(k, t, f, b);
      }
      if (r === null) r = bump();
      for (const t of mine) {
        setBy(t, prev[t]);
        logChange(r, t[0] === 'i' ? 'item' : 'album', t.slice(2));
      }
      db.prepare('DELETE FROM commits WHERE id = ?').run(row.id);
      undone++;
    }
  });
  return { done: doneN, undone };
}
// A change that won't be saved after all. (One a save has already named is settled by that.)
function unstage({ id }) {
  if (!db || readOnly || !ID_OK.test(String(id))) return true;
  return tx(() => {
    if (!db.prepare('DELETE FROM staged WHERE id = ? AND id NOT IN (SELECT id FROM commits)').run(id).changes) return true;
    db.prepare('INSERT OR IGNORE INTO dropped(id, at) VALUES(?, ?)').run(id, now());
    return true;
  });
}
function dropOldStaged() {
  if (!db || readOnly) return;
  const cut = now() - STAGED_AGE;
  db.exec('BEGIN');
  try {
    db.prepare('INSERT OR IGNORE INTO dropped(id, at) SELECT id, ? FROM staged WHERE created < ? AND id NOT IN (SELECT id FROM commits)').run(now(), cut);
    db.prepare('DELETE FROM staged WHERE created < ? AND id NOT IN (SELECT id FROM commits)').run(cut);
    db.prepare('DELETE FROM dropped WHERE at < ?').run(now() - 30 * STAGED_AGE);
    db.exec('COMMIT');
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch {}
    throw err;
  }
}

/*
 * Writes that are not Undo steps (section C.5): an import adding items, details read in the background,
 * thumbnails. { by: 'import:<id>' | 'bg', items: [{ id, ...fields }], tags: [[item, tag]], albums: [...],
 * members: [[album, item, origin]] }. A background reader ('bg') never overwrites what the person set.
 * While a save waits for its timeline swap, these wait too (so a crash can't tangle the two).
 */
const WRITABLE = ['kind', 'origin', 'file', 'thumb', 'poster', 'state', 'w', 'h', 'bytes', 'secs', 'taken', 'taken_off', 'taken_from', 'taken_sure', 'lat', 'lon', 'place', 'place_from', 'caption', 'on_timeline', 'deleted_at', 'src_path', 'src_volume', 'src_size', 'src_mtime', 'src_fp', 'stored_fp', 'quick_key', 'meta_ref', 'added_at', 'shows', 'opt', 'name', 'pages', 'note', 'format', 'shelf'];
// Runs a background write now, or once the save under way has settled.
const later = (fn) => (args) => {
  if (!saving) return fn(args);
  return new Promise((resolve, reject) => heldWrites.push({ run: () => fn(args), resolve, reject }));
};
const writeLater = later((args) => write(args));
function write({ by, items = [], tags = [], albums = [], members = [] }) {
  if (typeof by !== 'string' || !/^(import:[A-Za-z0-9_-]{1,64}|bg|sync)$/.test(by)) throw fail('bad writer');
  return tx(() => {
    const r = bump();
    let n = 0;
    for (const it of items) {
      if (!it || !ID_OK.test(String(it.id))) continue;
      const have = db.prepare('SELECT taken_from, place_from FROM items WHERE id = ?').get(it.id);
      const cols = WRITABLE.filter((c) => Object.hasOwn(it, c) && !(by === 'bg' && have && YOURS[c] && have[YOURS[c]] === 'you'));
      if (!have) {
        if (!it.kind) continue;
        db.prepare(`INSERT INTO items(id, ${cols.join(', ')}, last_by) VALUES(?, ${cols.map(() => '?').join(', ')}, ?)`).run(it.id, ...cols.map((c) => it[c] ?? null), by);
      } else if (cols.length) {
        db.prepare(`UPDATE items SET ${cols.map((c) => `${c} = ?`).join(', ')}, last_by = ? WHERE id = ?`).run(...cols.map((c) => it[c] ?? null), by, it.id);
      } else continue;
      logChange(r, 'item', it.id);
      n++;
    }
    for (const [item, tag] of tags) {
      db.prepare('INSERT OR IGNORE INTO tags(item_id, tag) VALUES(?, ?)').run(item, tag);
      setBy(`i:${item}`, by);
      logChange(r, 'item', item);
    }
    for (const a of albums) {
      db.prepare('INSERT INTO albums(id, parent_id, name, kind, import_id, last_by) VALUES(?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING').run(a.id, a.parent ?? null, a.name, a.kind || 'import', a.import ?? null, by);
      logChange(r, 'album', a.id);
    }
    for (const [album, item, origin] of members) {
      db.prepare('INSERT OR IGNORE INTO album_items(album_id, item_id, origin) VALUES(?, ?, ?)').run(album, item, origin);
      setBy(`i:${item}`, by);
      logChange(r, 'item', item);
    }
    pruneLog();
    return { rev: r, items: n };
  });
}

/*
 * The pictures already in memories become library items at the first start, and new ones at every
 * start after (section 11): id = file name before its first dot, details only, nothing written to the
 * timeline. The timeline file is read here, in the worker.
 */
function sync({ file }) {
  if (!db || readOnly) return { added: 0 };
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return { added: 0 };
  }
  if (!data || !Array.isArray(data.events)) return { added: 0 };
  const found = new Map();
  const PHOTO = /^[a-z0-9]{6,40}\.(?:jpe?g|png|webp|gif|avif|bmp)$/;
  const VIDEO = /^[a-z0-9]{6,40}\.(?:mp4|webm)$/;
  const THUMB = /^[a-z0-9]{6,40}\.thumb\.(?:jpe?g|png|webp|gif|avif|bmp)$/;
  for (const ev of data.events) {
    if (!ev || typeof ev !== 'object') continue;
    const origin = ev.source && typeof ev.source.kind === 'string' && /^[a-z]{1,20}$/.test(ev.source.kind) ? ev.source.kind : 'memory';
    const posts = Array.isArray(ev.posts) ? ev.posts : [];
    const postOf = (pid, key) => posts.find((p) => p && Array.isArray(p[key]) && p[key].includes(pid));
    for (const p of Array.isArray(ev.photos) ? ev.photos : []) {
      if (!p || !PHOTO.test(p.file)) continue;
      const id = p.file.split('.')[0];
      if (found.has(id)) continue;
      const post = postOf(p.id, 'photos');
      found.set(id, { id, kind: 'photo', origin, file: `photos/${p.file}`, thumb: THUMB.test(p.thumb) ? `photos/${p.thumb}` : null, w: Number.isFinite(p.w) ? p.w : null, h: Number.isFinite(p.h) ? p.h : null, ...postTime(post) });
    }
    for (const v of Array.isArray(ev.videos) ? ev.videos : []) {
      if (!v || !VIDEO.test(v.file)) continue;
      const id = v.file.split('.')[0];
      if (found.has(id)) continue;
      const post = postOf(v.id, 'videos');
      found.set(id, { id, kind: 'video', origin, file: `photos/${v.file}`, poster: THUMB.test(v.poster) ? `photos/${v.poster}` : null, w: Number.isFinite(v.w) ? v.w : null, h: Number.isFinite(v.h) ? v.h : null, secs: Number.isFinite(v.dur) ? v.dur : null, bytes: Number.isSafeInteger(v.size) ? v.size : null, ...postTime(post) });
    }
  }
  const have = new Set(db.prepare('SELECT id FROM items').all().map((r) => r.id));
  const fresh = [...found.values()].filter((it) => !have.has(it.id)).map((it) => ({ ...it, state: 'stored', added_at: new Date(now()).toISOString() }));
  if (!fresh.length) return { added: 0 };
  write({ by: 'sync', items: fresh });
  return { added: fresh.length };
}
// A social picture's date is its post's time (section 12), marked as such.
function postTime(post) {
  if (!post || typeof post.time !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(post.time)) return {};
  return { taken: post.time.slice(0, 19), taken_from: 'post' };
}

// ─── reading ───
// Everything (since = null or older than the change log), or what changed after rev `since`.
// Answered as JSON bytes, sent to the page as they are.
function load({ since = null }) {
  if (!db) return Buffer.from(JSON.stringify({ state: 'off' }));
  const now = rev();
  const logFrom = Number(getMeta('logFrom') || 0);
  const head = { libraryId: getMeta('libraryId'), restored: getMeta('lastRestore'), rev: now, readOnly, cols: ITEM_COLS, ...(noRoom || {}) };
  // A library opened read-only (another AllMyLife's, an older or a newer one) may lack columns added since: null.
  const have = new Set(db.prepare('PRAGMA table_info(items)').all().map((r) => r.name));
  const sel = `SELECT ${ITEM_COLS.map((c) => (!have.has(c) ? `NULL AS ${c}` : c === 'shows' && have.has('opt') ? "COALESCE(shows, CASE WHEN opt = 'no:damaged' THEN 0 END) AS shows" : c)).join(', ')} FROM items`;
  const row = (r) => ITEM_COLS.map((c) => r[c] ?? null);
  const peopled = !!db.prepare("SELECT 1 x FROM sqlite_master WHERE type = 'table' AND name = 'people'").get(); // (nor the table of people)
  if (since === null || !Number.isInteger(since) || since < logFrom || since > now) {
    const items = db.prepare(sel).all().map(row);
    const tags = db.prepare('SELECT item_id, tag FROM tags').all().map((r) => [r.item_id, r.tag]);
    const people = peopled ? db.prepare('SELECT item_id, person_id FROM people').all().map((r) => [r.item_id, r.person_id]) : [];
    const albums = db.prepare('SELECT id, parent_id, name, kind, import_id, deleted_at, rev, last_by FROM albums WHERE absent = 0').all().map((r) => [r.id, r.parent_id ?? null, r.name ?? '', r.kind ?? 'you', r.import_id ?? null, r.deleted_at ?? null, r.rev, r.last_by ?? null]);
    const members = db.prepare('SELECT album_id, item_id, origin FROM album_items').all().map((r) => [r.album_id, r.item_id, r.origin]);
    return Buffer.from(JSON.stringify({ ...head, full: true, items, tags, people, albums, members }));
  }
  const ch = db.prepare('SELECT DISTINCT what, id FROM changes WHERE rev > ?').all(since);
  const itemIds = ch.filter((c) => c.what === 'item').map((c) => c.id);
  const albumIds = ch.filter((c) => c.what === 'album').map((c) => c.id);
  const items = [];
  const tags = [];
  const people = [];
  const members = [];
  for (const id of itemIds) {
    const r = db.prepare(`${sel} WHERE id = ?`).get(id);
    if (!r) continue;
    items.push(row(r));
    for (const t of db.prepare('SELECT tag FROM tags WHERE item_id = ?').all(id)) tags.push([id, t.tag]);
    if (peopled) for (const p of db.prepare('SELECT person_id FROM people WHERE item_id = ?').all(id)) people.push([id, p.person_id]);
    for (const m of db.prepare('SELECT album_id, origin FROM album_items WHERE item_id = ?').all(id)) members.push([m.album_id, id, m.origin]);
  }
  const albums = [];
  for (const id of albumIds) {
    const r = db.prepare('SELECT id, parent_id, name, kind, import_id, deleted_at, rev, last_by, absent FROM albums WHERE id = ?').get(id);
    albums.push(r && !r.absent ? [r.id, r.parent_id ?? null, r.name ?? '', r.kind ?? 'you', r.import_id ?? null, r.deleted_at ?? null, r.rev, r.last_by ?? null] : [id, null]);
  }
  return Buffer.from(JSON.stringify({ ...head, full: false, since, items, tags, people, albums, members }));
}
// Every photos/ file name an item holds in this copy of the library (a backup's).
// all: every file in photos/ that it knows. live: the pictures and videos themselves,
// without what is in Recently deleted or was undone (absent).
// ids: instead, of the library that is open here, live are those of these items (gone from it: none).
function photoNames({ file, ids = null }) {
  const out = new Set();
  const live = new Set();
  if (ids) {
    const get = db.prepare("SELECT file FROM items WHERE id = ? AND state != 'gone'");
    for (const id of ids) {
      const r = get.get(id);
      if (r && typeof r.file === 'string' && r.file.startsWith('photos/')) live.add(r.file.slice(7));
    }
    return { live: [...live] };
  }
  const d = openDb(file, true);
  let libraryId = null;
  try {
    libraryId = getMeta('libraryId', d);
    for (const r of d.prepare("SELECT file, thumb, poster, deleted_at, absent FROM items WHERE state != 'gone'").all()) {
      if (!r.deleted_at && !r.absent && typeof r.file === 'string' && r.file.startsWith('photos/')) live.add(r.file.slice(7));
      for (const f of [r.file, r.thumb, r.poster]) if (typeof f === 'string' && f.startsWith('photos/')) out.add(f.slice(7));
    }
  } finally {
    d.close();
  }
  return { all: [...out], live: [...live], libraryId };
}

// ─── copies, snapshots and restore (section G) ───
// A copy of the committed library: written to `file` (VACUUM INTO gives a clean, compact file).
function snapshot({ file }) {
  if (!db) throw fail('no library');
  fs.rmSync(file, { force: true });
  db.prepare('VACUUM INTO ?').run(file);
  return { bytes: fs.statSync(file).size };
}
// Settles a snapshot by the timeline it goes with (settled: its libCommits), as recover() does the library itself.
let onCopy = false;
function settleCopy({ file, settled }) {
  const was = [db, readOnly];
  const d = openDb(file, false);
  try {
    [db, readOnly, onCopy] = [d, false, true];
    return recover(settled);
  } finally {
    [db, readOnly] = was;
    onCopy = false;
    d.close();
  }
}
// Before the first write of a new day: yesterday's (the last change's day) library, gzipped, beside
// that day's allmylife-<day>.json. Pruned in pairs with the timeline's copies.
function dailyCopyIfNewDay() {
  if (!db || readOnly || onCopy) return;
  const today = localDay();
  const last = getMeta('lastDay');
  if (!last || last >= today) {
    if (!last) setMeta('lastDay', today);
    return;
  }
  try {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const tmp = path.join(BACKUP_DIR, `library-${last}.db.part`);
    snapshot({ file: tmp });
    const gz = zlib.gzipSync(fs.readFileSync(tmp), { level: 6 });
    fs.rmSync(tmp, { force: true });
    const out = path.join(BACKUP_DIR, `library-${last}.db.gz`);
    const part = `${out}.part`;
    fs.writeFileSync(part, gz);
    fs.renameSync(part, out);
    pruneCopies();
  } catch (err) {
    // A copy that fails never stops the change (like the timeline's daily copy).
    if (TEST) parentPort.postMessage({ log: `daily copy failed: ${err.message}` });
  }
  setMeta('lastDay', today);
}
function dailyCopies() {
  try {
    return fs.readdirSync(BACKUP_DIR).filter((n) => /^library-\d{4}-\d\d-\d\d\.db\.gz$/.test(n)).sort().reverse();
  } catch {
    return [];
  }
}
// The library's copies go with the timeline's: none older than the oldest timeline copy kept.
function pruneCopies() {
  let days = [];
  try {
    days = fs.readdirSync(BACKUP_DIR).filter((n) => /^allmylife-\d{4}-\d\d-\d\d\.json$/.test(n)).map((n) => n.slice(10, 20)).sort();
  } catch {}
  const copies = dailyCopies();
  const oldest = days[0];
  for (const n of copies.slice(30)) fs.rmSync(path.join(BACKUP_DIR, n), { force: true });
  if (oldest) for (const n of copies) if (n.slice(8, 18) < oldest) fs.rmSync(path.join(BACKUP_DIR, n), { force: true });
  return true;
}

/*
 * Restore, step 1: a library from a backup (a .db file, or a daily copy's .db.gz) becomes
 * library.restore.db, with a mark. It is swapped in only once a timeline save carries the same mark
 * (libRestore): at that save, or at the next start if AllMyLife stopped between the two.
 */
function prepareRestore({ file, gz = false, keep = false }) {
  if (!lockDb) throw fail('The library is open in another AllMyLife', 423);
  // (Undo couldn't bring it back here, so it is never replaced.)
  if (isNewer) throw fail('a newer AllMyLife has used your Personal Media Library. Update AllMyLife, then restore it', 423);
  // (Nor could the changes its timeline names be settled in it first: restoreReady.)
  if (noRoom) throw fail('your Personal Media Library can only be looked at until AllMyLife has made a copy of it. Close AllMyLife and open it again, then restore the backup', 423);
  // One that waits there: a newer AllMyLife's is kept (it may be the only one), and any, while nobody can say whose it is.
  const waiting = isThere(RESTORE_FILE) ? patient(() => isLibrary(RESTORE_FILE)) : null;
  const spare = isThere(RESTORE_FILE) && (spareWaiting || (!!waiting && waiting.schema > SCHEMA));
  const tmp = `${RESTORE_FILE}.part`;
  fs.rmSync(tmp, { force: true });
  if (gz) fs.writeFileSync(tmp, zlib.gunzipSync(fs.readFileSync(file)));
  else fs.copyFileSync(file, tmp);
  if (!keep && !gz && file.endsWith('.upload')) fs.rmSync(file, { force: true });
  const lib = patient(() => isLibrary(tmp));
  if (!lib) {
    fs.rmSync(tmp, { force: true });
    throw fail('that isn’t an AllMyLife library', 422);
  }
  if (lib.schema > SCHEMA) {
    fs.rmSync(tmp, { force: true });
    throw fail('it was made with a newer AllMyLife. Update AllMyLife, then restore it', 422);
  }
  const mark = `r${randomId(12)}`;
  const d = openDb(tmp, false);
  try {
    d.exec('BEGIN');
    d.prepare("INSERT INTO meta(key, value) VALUES('restoreMark', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(mark);
    d.exec('COMMIT');
  } finally {
    d.close();
  }
  if (spare) {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    rename(RESTORE_FILE, path.join(BACKUP_DIR, `library-waiting-${Date.now()}.db`));
  }
  rename(tmp, RESTORE_FILE);
  return { mark, libraryId: lib.libraryId, has: !!db }; // has: there is a library for Undo to go back to
}
// It was missing when it was opened: is there one now? (One that is held just now can't be told: it is asked again later.)
const isBack = () => !db && isThere(DB_FILE) && !!patient(() => isLibrary(DB_FILE));
/*
 * Restore, step 2, once the timeline with the mark is on disk: the current library is kept as
 * backups/library-replaced-<mark>.db (Undo of the restore brings it back), the restored one takes its
 * place, and recovery runs on it against its timeline.
 * → { swapped: true, opened }  it is in, whatever happens after (opened: and open; if not, open() is asked again), or
 *   { swapped: false, back, opened, full, why }  it isn't. back: the library that was there is in its place, and
 *   opened: open as it was. If it isn't back, only this swap can go on (open() does it).
 */
function swapIn(mark, libCommits = []) {
  if (isNewer) return { swapped: false, back: true, opened: true, why: 'a newer AllMyLife has used this library' };
  const kept = keptAs(mark);
  try {
    if (failing('late')) throw Object.assign(new Error('database or disk is full'), { errcode: 13 });
    makeReady(mark); // once more: what happened since goes along (a change staged meanwhile, say)
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
  } catch (err) {
    return { swapped: false, back: true, opened: true, full: isFull(err), why: err.message };
  }
  crashAt('swap-ready');
  const was = db ? { readOnly } : null;
  letDb();
  const there = isThere(DB_FILE);
  try {
    if (there) {
      rename(DB_FILE, kept, 'rename');
      // Kept from today, not from its last change (dropOldReplaced).
      try { fs.utimesSync(kept, new Date(now()), new Date(now())); } catch {}
    }
    // (A damaged one can leave its journal, and SQLite would put that into the library that comes in its place.)
    if (isThere(`${DB_FILE}-journal`)) rename(`${DB_FILE}-journal`, `${kept}-journal`);
    crashAt('swap-half');
    rename(RESTORE_FILE, DB_FILE, 'in');
  } catch (err) {
    let back = true;
    try {
      if (there && !isThere(DB_FILE)) rename(kept, DB_FILE, 'putback');
      if (was) db = patient(() => openAgain(was.readOnly));
    } catch {
      back = isThere(DB_FILE) || !there;
    }
    return { swapped: false, back, opened: !!db || !was, full: isFull(err), why: err.message };
  }
  crashAt('swap-in');
  // It is in: nothing from here on may say that it isn't.
  try {
    db = patient(() => openAgain(false));
  } catch (err) {
    return { swapped: true, opened: false, why: err.message };
  }
  // (What can't be settled now is at the next save, or start.)
  for (const step of [
    () => db.prepare("DELETE FROM meta WHERE key IN ('restoreMark', 'journalFor')").run(),
    () => recover(libCommits),
    () => damagedAside(),
    () => dropOldReplaced(kept),
  ]) {
    try {
      step();
    } catch (err) {
      console.error(`  Library: ${err.message}`);
    }
  }
  return { swapped: true, opened: true, ...info() };
}
// Undo can't bring back what isn't a library any more, and as a kept copy it would keep every photo from being deleted for good
// (libraryCopyNames): it is kept with the other damaged ones.
function damagedAside() {
  if (!isThere(BACKUP_DIR)) return;
  for (const n of fs.readdirSync(BACKUP_DIR)) {
    if (!/^library-replaced-.+\.db$/.test(n)) continue;
    const kept = path.join(BACKUP_DIR, n);
    try {
      if (isLibrary(kept)) continue;
    } catch {
      continue; // held just now: another time
    }
    const aside = path.join(DATA_DIR, `library.damaged-${Date.now()}-${randomId(4)}.db`);
    rename(kept, aside);
    if (isThere(`${kept}-journal`)) rename(`${kept}-journal`, `${aside}-journal`);
  }
}
function openAgain(ro) {
  if (failing('open')) throw new Error('unable to open database file');
  const d = openDb(DB_FILE, ro);
  try {
    getMeta('schema', d);
  } catch (err) {
    d.close();
    throw err;
  }
  readOnly = ro;
  return d;
}
// A step "restore" keeps its replaced library for Undo; those replaced over 30 days ago go, never the one just replaced.
function dropOldReplaced(kept) {
  if (failing('list')) throw new Error('EIO: i/o error, scandir');
  for (const n of fs.readdirSync(BACKUP_DIR)) {
    try {
      if (/^library-replaced-.+\.db$/.test(n) && path.join(BACKUP_DIR, n) !== kept && fs.statSync(path.join(BACKUP_DIR, n)).mtimeMs < now() - 30 * 24 * 3600 * 1000) fs.rmSync(path.join(BACKUP_DIR, n), { force: true });
    } catch {} // another time
  }
}
// The restored library never can go in, and the timeline from before is coming back: so does the library a stop left aside.
function oldBack({ mark }) {
  const kept = keptAs(mark);
  if (!isThere(DB_FILE) && isThere(kept)) rename(kept, DB_FILE);
  return true;
}
// …or there is no timeline from before: the damaged one is kept, out of the way.
const setAside = () => (rename(RESTORE_FILE, path.join(DATA_DIR, `library.damaged-${Date.now()}.db`)), true);
// Tests only: what fails while a file is there (its words).
const failing = (what) => TEST && process.env.ALLMYLIFE_TEST_SWAP && fs.existsSync(process.env.ALLMYLIFE_TEST_SWAP) && fs.readFileSync(process.env.ALLMYLIFE_TEST_SWAP, 'utf8').split(' ').includes(what);
const rename = (from, to, what = '') => patient(() => {
  if (what && failing(what)) throw Object.assign(new Error('EBUSY: resource busy or locked, rename'), { code: 'EBUSY' });
  fs.renameSync(from, to);
});
/*
 * Everything the waiting library needs before it can be the library here, and all that takes room: asked for before the
 * timeline that names it is written, so a full drive leaves both as they were. Throws when it can't be: 507 (no room),
 * 422 (a newer AllMyLife's) or 503 (not now).
 */
function restoreReady({ mark, disk = null }) {
  if (isNewer) throw fail('a newer AllMyLife has used this library', 422);
  try {
    if (failing('ready')) throw Object.assign(new Error('database or disk is full'), { errcode: 13 });
    // The library that goes is settled by its own timeline (disk: its libCommits). When Undo brings it back, nothing says any
    // more which of its changes were saved. (Too damaged to be: a backup is the way out.)
    if (disk) try {
      recover(disk);
    } catch (err) {
      if (![11, 26].includes(err.errcode & 255)) throw err;
    }
    makeReady(mark);
  } catch (err) {
    throw fail(err.message, isFull(err) ? 507 : err.status === 422 ? 422 : 503);
  }
  return true;
}
function makeReady(mark) {
  const r = patient(() => isLibrary(RESTORE_FILE));
  if (!r || r.restoreMark !== mark) throw fail('the backup’s library can’t be read', 503);
  if (r.schema > SCHEMA) throw fail('a newer AllMyLife made the backup’s library', 422);
  // What an emptying here isn't finished with: its files are still set aside in this folder.
  // (At a start the old library isn't open yet.)
  let left = [];
  let unsaved = []; // changes staged here: the backup's library never heard of them
  let where = null; // the same library, from an earlier day: its files are where they are now, not where they were then
  const old = db || (isThere(DB_FILE) && patient(() => isLibrary(DB_FILE)) ? openDb(DB_FILE, true) : null);
  try {
    if (old) left = old.prepare("SELECT * FROM journal WHERE import_id = 'empty'").all();
    if (old) unsaved = old.prepare('SELECT id FROM staged UNION SELECT id FROM dropped').all();
    if (old && getMeta('libraryId', old) === r.libraryId && getMeta('pvDir', old)) where = CARRIED.map((k) => [k, getMeta(k, old)]);
  } catch (err) {
    if (![11, 26].includes(err.errcode & 255)) throw err; // (one too damaged to read is being replaced; anything else: not now)
  } finally {
    if (old && old !== db) old.close();
  }
  // Before the backup's library takes its place: it never says what to delete here, only this folder's own emptying goes on.
  const next = openDb(RESTORE_FILE, false);
  try {
    upgrade(next); // (a backup from before documents)
    next.exec('BEGIN IMMEDIATE');
    // Not over again after a stop between the two renames: the old library isn't there to ask any more.
    if (old || r.readyFor !== mark) {
      next.prepare("DELETE FROM journal WHERE import_id = 'empty'").run();
      for (const x of left) next.prepare("INSERT INTO journal(import_id, rel, state, dest, info) VALUES('empty', ?, ?, ?, ?)").run(x.rel, x.state, x.dest, x.info ?? null);
      // (Another library's: a move it had begun, or an old folder it had left, are none of this computer's.)
      for (const [k, v] of where || [['pvMove', null], ['pvOld', null]]) {
        if (v === null) next.prepare('DELETE FROM meta WHERE key = ?').run(k);
        else next.prepare('INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, v);
      }
      next.prepare("INSERT INTO meta(key, value) VALUES('journalFor', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(mark);
    }
    // Other windows' unsaved changes belonged to the old library, and the backup's to a day gone by: remembered as
    // dropped (see prepare).
    for (const x of unsaved) next.prepare('INSERT OR IGNORE INTO dropped(id, at) VALUES(?, ?)').run(x.id, now());
    next.prepare('INSERT OR IGNORE INTO dropped(id, at) SELECT id, ? FROM staged').run(now());
    next.prepare('DELETE FROM staged').run();
    for (const [k, v] of [['lastRestore', mark], ['lastDay', localDay()]]) next.prepare('INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, v);
    next.exec('COMMIT');
  } finally {
    next.close();
  }
}
// The restored library waiting for its save, and the one that went in last (by their marks). held: one is there, and
// can't be read just now.
function restoreState() {
  let r = null;
  let held = false;
  try {
    r = isThere(RESTORE_FILE) ? patient(() => isLibrary(RESTORE_FILE)) : null;
  } catch {
    held = true;
  }
  return { held, waiting: r ? r.restoreMark : null, last: db ? getMeta('lastRestore') : null };
}

/*
 * Emptying Recently deleted (section F), the rule: a deleted item's file is removed only when no other
 * item, no Undo step (history), no daily copy of the timeline (copies) and no daily copy of the library
 * names it. `named`: file names (without folder) the history and the timeline's copies name, found by
 * the server's checker. Returns { remove: [{ id, files }], keep: [{ id, why }] }.
 */
function emptyPlan({ ids, named = [] }) {
  const namedSet = new Set(named);
  const keep = [];
  const inCopies = withNow(libraryCopyNames());
  const staged = stagedNames();
  const get = db.prepare('SELECT id, kind, file, thumb, poster, state, deleted_at, absent, bytes, src_mtime, stored_fp FROM items WHERE id = ?');
  // Who uses each file (Windows takes any capitals for the same file).
  const users = new Map();
  for (const it of db.prepare("SELECT id, file, thumb, poster FROM items WHERE state != 'gone'").iterate())
    for (const f of [it.file, it.thumb, it.poster]) if (typeof f === 'string') {
      const k = f.toLowerCase();
      if (!users.has(k)) users.set(k, new Set());
      users.get(k).add(it.id);
    }
  const asked = new Set(ids);
  const going = new Map();
  for (const id of ids) {
    const it = get.get(id);
    // (absent: an Undo took away the step that added it, and Redo would bring it back.)
    if (!it || it.absent || it.state === 'gone' || !it.deleted_at) {
      keep.push({ id, why: 'not in Recently deleted' });
      continue;
    }
    const files = [...new Set([it.file, it.thumb, it.poster].filter((f) => typeof f === 'string'))];
    let why = '';
    for (const f of files) {
      if ([...users.get(f.toLowerCase())].some((o) => !asked.has(o))) why = `another item uses ${f}`;
      else if (namedSet.has(id) || (f.startsWith('photos/') && (namedSet.has(path.basename(f)) || namedSet.has(path.basename(f).split('.')[0])))) why = `a memory, an Undo step or a daily copy of the timeline names ${f}`;
      else if (staged.has(id.toLowerCase()) || staged.has(f.toLowerCase())) why = 'a change that isn’t saved yet names it';
      else if (inCopies.has('*')) why = 'a kept copy of the library can’t be read';
      else if (inCopies.has(f.toLowerCase())) why = `a kept copy of the library holds ${f}`;
      if (why) break;
    }
    if (why) keep.push({ id, why });
    else going.set(id, { id, kind: it.kind, files, deletedAt: it.deleted_at, bytes: it.bytes, mtime: it.src_mtime, print: it.stored_fp });
  }
  // A file two of them share stays when one of them does, and so on until nothing changes.
  for (let changed = true; changed; ) {
    changed = false;
    for (const x of going.values()) {
      const f = x.files.find((n) => [...users.get(n.toLowerCase())].some((o) => !going.has(o)));
      if (!f) continue;
      keep.push({ id: x.id, why: `another item uses ${f}` });
      going.delete(x.id);
      changed = true;
    }
  }
  return { remove: [...going.values()], keep };
}
// A photo optimized since goes by its old name in a copy, or in a change on its way: that keeps the new file too.
function withNow(names) {
  const out = new Set(names);
  for (const r of db.prepare("SELECT i.file, n.file was FROM names n JOIN items i ON i.id = n.item_id WHERE i.state != 'gone'").iterate()) if (names.has(r.was.toLowerCase())) out.add(r.file.toLowerCase());
  return out;
}
// Every file the daily copies of the library still hold, in small letters (each copy unzipped and read here;
// remembered until the copies change).
// all: the ones in Recently deleted there too (Check library's files used nowhere: no picture of theirs is known here).
// One marked absent there was in no memory of that day either, so it keeps nothing.
let copyNames = null; // { sig, names, all }
function libraryCopyNames({ all = false } = {}) {
  let list = [];
  try {
    // The libraries a restore replaced count too: Undo of the restore brings them back.
    list = fs.readdirSync(BACKUP_DIR).filter((n) => /^library-(\d{4}-\d\d-\d\d\.db\.gz|replaced-.+\.db)$/.test(n));
  } catch (err) {
    if (err.code !== 'ENOENT') return new Set(['*']); // can't be listed: they could name anything
  }
  let sig = null;
  try {
    sig = list.map((n) => { const st = fs.statSync(path.join(BACKUP_DIR, n)); return `${n}:${st.size}:${st.mtimeMs}`; }).join('|');
  } catch {}
  if (sig !== null && copyNames && copyNames.sig === sig) return all ? copyNames.all : copyNames.names;
  const out = new Set();
  const whole = new Set();
  for (const n of list) {
    const tmp = path.join(DATA_DIR, `library.check-${randomId(6)}.db`);
    try {
      if (n.endsWith('.gz')) fs.writeFileSync(tmp, zlib.gunzipSync(fs.readFileSync(path.join(BACKUP_DIR, n))));
      else fs.copyFileSync(path.join(BACKUP_DIR, n), tmp);
      const d = openDb(tmp, true);
      try {
        // One in Recently deleted there too doesn't keep its file: every new daily copy lists it again, so it
        // could never be emptied. A copy from before it was deleted does.
        const known = d.prepare('PRAGMA table_info(items)').all().some((c) => c.name === 'absent'); // (not in a copy from 2.14.0)
        for (const r of d.prepare(`SELECT file, thumb, poster, deleted_at FROM items WHERE state != 'gone'${known ? ' AND absent = 0' : ''}`).iterate()) for (const f of [r.file, r.thumb, r.poster]) if (f) {
          whole.add(f.toLowerCase());
          if (!r.deleted_at) out.add(f.toLowerCase());
        }
      } finally {
        d.close();
      }
    } catch {
      // A copy that can't be read could still name anything: keep everything.
      out.add('*');
      whole.add('*');
    } finally {
      fs.rmSync(tmp, { force: true });
    }
  }
  copyNames = sig !== null && !out.has('*') ? { sig, names: out, all: whole } : null;
  return all ? whole : out;
}
// Every item and file that changes staged and not saved yet name (another window's, say), in small letters; of a
// file in photos/ also the part of its name before the first dot.
function stagedNames() {
  const out = new Set();
  const walk = (v) => {
    if (typeof v === 'string') {
      const s = v.toLowerCase();
      out.add(s);
      if (s.startsWith('i:')) out.add(s.slice(2));
      if (s.startsWith('photos/')) out.add(s.slice(7).split('.')[0]);
    } else if (v && typeof v === 'object') for (const x of Object.values(v)) walk(x);
  };
  for (const r of db.prepare('SELECT ops FROM staged WHERE id NOT IN (SELECT id FROM commits)').iterate()) walk(JSON.parse(r.ops));
  return withNow(out);
}
// Asked once more in the same transaction that marks a picture gone: a change can be staged at any moment.
function notStaged(ids) {
  const staged = stagedNames();
  for (const id of ids) {
    const r = db.prepare('SELECT file, thumb, poster FROM items WHERE id = ?').get(id) || {};
    if ([id, r.file, r.thumb, r.poster].some((x) => typeof x === 'string' && staged.has(x.toLowerCase()))) throw fail('a change that isn’t saved yet uses one of them. Try again in a moment', 409);
  }
}
/*
 * What the library says about files Check library finds used nowhere (server.js, tidyPhotos). An item that is
 * absent is a picture of a step that was undone or never saved: in no memory, shown nowhere, so its files count
 * as used nowhere once nothing else names it. (An import's own items are never among them.)
 *   unusedLook({ stems }) → { rows: [{ id, kind, files, bytes, mtime, print, added }]  those absent items,
 *                             held: [stems]    names in photos/ another item, or a change on its way, holds,
 *                             copies: [files]  what the library's daily copies hold, in small letters ('*': one can't be read) }
 */
const ABSENT = "state != 'gone' AND absent = 1 AND (origin IS NULL OR origin NOT LIKE 'import:%') AND (file LIKE 'photos/%' OR file LIKE 'pv/Added to memories/%')";
function unusedLook({ stems = [] }) {
  const filesOf = (r) => [...new Set([r.file, r.thumb, r.poster].filter((f) => typeof f === 'string'))];
  const used = new Set();
  for (const r of db.prepare(`SELECT file, thumb, poster FROM items WHERE state != 'gone' AND NOT (${ABSENT})`).iterate()) for (const f of filesOf(r)) used.add(f.toLowerCase());
  const staged = stagedNames();
  const rows = [];
  for (const r of db.prepare(`SELECT id, kind, file, thumb, poster, bytes, src_mtime, stored_fp, added_at FROM items WHERE ${ABSENT}`).iterate()) {
    const files = filesOf(r);
    if (staged.has(r.id.toLowerCase()) || files.some((f) => used.has(f.toLowerCase()) || staged.has(f.toLowerCase()))) for (const f of files) used.add(f.toLowerCase());
    else rows.push({ id: r.id, kind: r.kind, files, bytes: r.bytes, mtime: r.src_mtime, print: r.stored_fp, added: r.added_at });
  }
  const names = new Set([...used].filter((f) => f.startsWith('photos/')).map((f) => f.slice(7).split('.')[0]));
  const ids = new Set(db.prepare(`SELECT id FROM items WHERE state != 'gone' AND NOT (${ABSENT})`).all().map((r) => r.id.toLowerCase()));
  return { rows, held: stems.filter((s) => [names, ids, staged].some((x) => x.has(s.toLowerCase()))), copies: [...withNow(libraryCopyNames({ all: true }))] };
}
// Their files are set aside (emptyBegin wrote them in the journal): from here on they go for good. Refused, as a
// whole, when one of them is a picture of the library after all.
function unusedGone({ ids }) {
  return tx(() => {
    notStaged(ids);
    for (const id of ids) {
      const it = db.prepare(`SELECT (${ABSENT}) ok, state FROM items WHERE id = ?`).get(id);
      if (it && it.state !== 'gone' && !it.ok) throw fail(`${id} is in the library now`, 409);
      db.prepare("UPDATE items SET state = 'gone' WHERE id = ?").run(id);
      db.prepare("UPDATE journal SET state = 'purging' WHERE import_id = 'empty' AND rel = ?").run(id);
    }
    return true;
  });
}
/*
 * The removal, step by step (server.js, emptyDeleted): emptyBegin writes it in the journal ('removing', with the
 * files' names); the files are set aside; emptied marks the items 'gone' ('purging'); the files set aside go;
 * emptyDone forgets it. emptyLeft lists what a stop left: not gone yet → the files go back; gone → they go.
 */
// folder: which Photos and Videos (its id); what is aside in it is only ever settled there.
function emptyBegin({ remove, folder = null }) {
  return tx(() => {
    for (const x of remove) db.prepare("INSERT OR REPLACE INTO journal(import_id, rel, state, dest, info) VALUES('empty', ?, 'removing', ?, ?)").run(x.id, JSON.stringify(x.files), folder);
    return true;
  });
}
function emptied({ ids }) {
  return tx(() => {
    notStaged(ids);
    const r = bump();
    for (const id of ids) {
      if (!db.prepare("UPDATE items SET state = 'gone', last_by = 'bg', name = NULL, note = NULL, shelf = NULL WHERE id = ? AND deleted_at IS NOT NULL AND state != 'gone'").run(id).changes) throw fail(`${id} is not in Recently deleted any more`, 409);
      db.prepare("UPDATE journal SET state = 'purging' WHERE import_id = 'empty' AND rel = ?").run(id);
      logChange(r, 'item', id);
    }
    IMPORT_INSIDE.forget({ ids });
    return { rev: r };
  });
}
const emptyDone = ({ ids }) => tx(() => {
  for (const id of ids) db.prepare("DELETE FROM journal WHERE import_id = 'empty' AND rel = ?").run(id);
  return true;
});
const emptyLeft = () => db.prepare("SELECT rel, state, dest, info FROM journal WHERE import_id = 'empty'").all().map((r) => ({ id: r.rel, gone: r.state === 'purging', files: JSON.parse(r.dest), folder: r.info }));

// The import's journal, folder and removal (lib/library-import.cjs); its writes wait while a save settles.
const { inside: IMPORT_INSIDE, ...IMPORT_OPS } = require('./library-import.cjs')({ db: () => db, tx, bump, logChange, pruneLog, getMeta, setMeta, fail, now, canWrite: () => !!db && !readOnly, columns: WRITABLE });
const IMPORT_READS = ['importFolder', 'importFolderUsed', 'importPrintsTodo', 'importQuick', 'importCandidates', 'importTaken', 'importAddedGet', 'importSources', 'importTodo', 'importWaitsFor', 'importCounts', 'importGet', 'importList', 'importFiles', 'importLooksTodo', 'importDocLooksTodo', 'importLooksLeft', 'importRemoveIds', 'importRemovePlan'];
for (const k of Object.keys(IMPORT_OPS)) if (!IMPORT_READS.includes(k)) IMPORT_OPS[k] = later(IMPORT_OPS[k]);
// Where the files are kept, their backup and the full check (lib/library-keep.cjs).
const KEEP = require('./library-keep.cjs')({ db: () => db, tx, bump, logChange, pruneLog, getMeta, setMeta, fail, now });
const KEEP_OPS = { ...KEEP.reads, ...Object.fromEntries(Object.entries(KEEP.writes).map(([k, fn]) => [k, later(fn)])) };

const OPS = {
  ...IMPORT_OPS,
  ...KEEP_OPS,
  lock, open, close, stage, unstage, stageText: ({ text }) => Buffer.from(JSON.stringify(stage(JSON.parse(text)))), prepare, done, abort, recover: ({ settled }) => recover(settled), write: writeLater, sync, load, photoNames, snapshot, settleCopy,
  dailyCopies, pruneCopies, prepareRestore, isBack, restoreReady, swapIn: ({ mark, libCommits }) => swapIn(mark, libCommits), restoreState, waits: ({ tl }) => waits(tl), oldBack, setAside, info: () => (db ? info() : { libraryId: null }),
  emptyPlan, emptyBegin, emptied, emptyDone, emptyLeft, unusedLook, unusedGone,
  hasItems,
  // Tests only: the worker ends, as it would out of memory.
  die: () => {
    if (!TEST) throw fail('not allowed');
    process.exit(1);
  },
  setClock: ({ offset }) => {
    if (!TEST) throw fail('not allowed');
    clockOffset = Number(offset) || 0;
    return true;
  },
  // Tests only: the library as plain rows, to compare.
  dump: () => (db ? { items: db.prepare('SELECT * FROM items ORDER BY id').all(), tags: db.prepare('SELECT * FROM tags ORDER BY item_id, tag').all(), people: db.prepare('SELECT * FROM people ORDER BY item_id, person_id').all(), staged: db.prepare('SELECT id FROM staged').all().map((r) => r.id), commits: db.prepare('SELECT id, state FROM commits').all(), meta: Object.fromEntries(db.prepare('SELECT key, value FROM meta').all().map((r) => [r.key, r.value])) } : null),
};

parentPort.on('message', async ({ id, op, args }) => {
  try {
    if (!Object.hasOwn(OPS, op)) throw fail(`unknown ${op}`);
    let value = await OPS[op](args || {});
    if (Buffer.isBuffer(value)) {
      const ab = value.buffer.slice(value.byteOffset, value.byteOffset + value.length);
      parentPort.postMessage({ id, ok: true, bytes: ab }, [ab]);
      return;
    }
    parentPort.postMessage({ id, ok: true, value });
  } catch (err) {
    parentPort.postMessage({ id, ok: false, error: err.message, status: err.status || 500, conflict: err.conflict || null });
  }
});
