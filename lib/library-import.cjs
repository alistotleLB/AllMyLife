/*
 * The import's part of the library database (docs/plans/photo-library-foundations.md, section E), run by
 * the library's one owner, lib/library-worker.cjs. Only plain database work: the files are the engine's
 * (lib/import-engine.cjs), and nothing here is an Undo step (an import's Undo is Remove this import).
 *
 *   imports       one row per import: state planning → running ↔ paused → done | cancelled | removed;
 *                 source: [{ name, path, volume, dest, docs, loose… }], info: { options, totals, why }
 *   journal       what is still to do: 'planned' rows (dest decided, nothing recorded yet; info.e when it
 *                 failed), 'stored' once the file is in place and its item recorded, in one transaction
 *   import_items  every file of the import: its item, or `why` it has none (or had one already):
 *                 null new here · 'already' · 'deleted' (in Recently deleted) · 'sidecar' ·
 *                 'waiting:<reason>' · 'not:<reason>' · 'docs-out' (a document, and those were left out)
 *   taken_back    what Remove this import did, so Undo and Restore put it all back: 'item' and 'album' rows, what
 *                 went (by: who had changed it last before), 'stay', the import's items that stayed, and 'before',
 *                 items an earlier removal of the same import took. A second removal keeps the first one's rows as
 *                 '1:item' and so on, for its own Undo after this one's
 *   unchanged     a commit that only deleted a picture or brought it back: who changed it last before that (was).
 *                 So a picture that was restored doesn't count as changed by the person (whoOf)
 *
 * Remove this import never touches who is in which album: a deleted picture keeps its albums, like one deleted by
 * hand. The import's own albums that show nothing any more are set aside (absent, last_by 'removed:<id>'), names,
 * places and all, and come back with the first of their pictures (albumsBack), with an Undo (putBack), or with the
 * folder imported again (store). An import counts as removed until a picture of its own is back (holds).
 */
'use strict';
const { isDoc, fits, isFolder, DOC_SQL, PHOTO_SQL } = require('./library-sides.cjs');

const ID = /^[A-Za-z0-9_-]{1,40}$/;
const LIVE = "state != 'gone' AND absent = 0";
// Stored for a memory, but in none that is saved: its step isn't made yet, was undone, or never came (addition()).
const WAITING = "state != 'gone' AND absent = 1 AND origin = 'memory' AND file LIKE 'pv/Added to memories/%'";

module.exports = function importOps({ db, tx, bump, logChange, pruneLog, getMeta, setMeta, fail, now, canWrite, columns }) {
  const one = (sql, ...a) => db().prepare(sql).get(...a);
  const all = (sql, ...a) => db().prepare(sql).all(...a);
  const run = (sql, ...a) => db().prepare(sql).run(...a);
  const read = (s, d) => {
    try {
      return s ? JSON.parse(s) : d;
    } catch {
      return d;
    }
  };
  // Who changed a thing last ('i:<item>' or 'a:<album>'), not counting that it was deleted and restored; null: a person.
  const NOBODY = /^(import:|removed:|bg$|sync$)/;
  const whoOf = (t, by) => (NOBODY.test(String(by)) ? by : (one('SELECT was FROM unchanged WHERE t = ? AND by = ?', t, String(by)) || { was: null }).was);
  const WHO = "COALESCE((SELECT u.was FROM unchanged u WHERE u.t = 'i:' || i.id AND u.by = i.last_by), i.last_by)";
  // A removed import (m) that has this picture (i) all the same: it was restored since.
  const HOLDS = "(EXISTS (SELECT 1 FROM taken_back t WHERE t.import_id = m.id AND t.what IN ('item', 'before') AND t.id = i.id) OR (i.origin = 'import:' || m.id AND NOT EXISTS (SELECT 1 FROM taken_back t WHERE t.import_id = m.id AND t.what = 'stay' AND t.id = i.id)))";
  const idOk = (id) => {
    if (typeof id !== 'string' || !ID.test(id)) throw fail('bad import');
    return id;
  };

  // ─── the Photos and Videos folder ───
  const folder = () => (db() ? { dir: getMeta('pvDir'), id: getMeta('pvId'), vol: getMeta('pvVol') } : { dir: null, id: null, vol: null });
  const setFolder = ({ dir, id, vol }) => tx(() => {
    setMeta('pvDir', dir);
    setMeta('pvId', id);
    setMeta('pvVol', vol || '');
    return folder();
  });
  // Files in it, or an unfinished import whose copies go there.
  const folderUsed = () => one(`SELECT (SELECT COUNT(*) FROM items WHERE file LIKE 'pv/%' AND ${LIVE}) + (SELECT COUNT(*) FROM imports WHERE state IN ('running', 'paused')) n`).n;

  // ─── fingerprints ───
  // Stored files with no quick key yet (the pictures already in photos/, before the first import).
  const printsTodo = ({ after = '', limit = 500 }) => all(`SELECT id, file FROM items WHERE quick_key IS NULL AND file IS NOT NULL AND ${LIVE} AND id > ? ORDER BY id LIMIT ?`, after, limit);
  // Facts about files, never shown: who changed an item last stays as it was, so no Undo step is spoiled.
  const prints = ({ rows }) => tx(() => {
    for (const r of rows) run('UPDATE items SET quick_key = COALESCE(?, quick_key), stored_fp = COALESCE(?, stored_fp) WHERE id = ?', r.quick_key ?? null, r.stored_fp ?? null, r.id);
    return rows.length;
  });
  // Which quick keys the library has: { key: 'live' | 'deleted' }. What a removed import brought doesn't count.
  // key -> [['live' | 'deleted', file, on the documents side?, its fingerprint, its size, its original's fingerprint, time, path and
  // volume, bad]…]; the engine looks whether those files are still there, and whole. bad: the last full check found it damaged.
  const BAD = "i.id IN (SELECT value FROM json_each(COALESCE((SELECT value FROM meta WHERE key = 'checkBad'), '[]'))) bad";
  const quick = ({ keys }) => {
    const out = {};
    for (const k of keys) for (const r of all(`SELECT i.file, i.kind, i.shelf, i.stored_fp, i.bytes, i.src_fp, i.src_mtime, i.src_path, i.src_volume, i.deleted_at, ${WHO} last_by, ${BAD} FROM items i WHERE quick_key = ? AND ${LIVE} ORDER BY deleted_at IS NOT NULL`, k)) {
      if (r.deleted_at && String(r.last_by).startsWith('removed:')) continue;
      (out[k] = out[k] || []).push([r.deleted_at ? 'deleted' : 'live', r.file, isDoc(r), r.stored_fp, r.bytes, r.src_fp, r.src_mtime, r.src_path, r.src_volume, !!r.bad]);
    }
    return out;
  };
  // The items that may be this very file (the engine compares whole fingerprints); one not deleted comes first.
  // added: those added to a memory and taken back by an Undo too (absent, their files still there), last.
  const candidates = ({ key, added = false }) => all(`SELECT id, kind, shelf, file, bytes, stored_fp, src_fp, src_path, src_volume, src_size, src_mtime, deleted_at, ${WHO} last_by, absent, ${BAD} FROM items i WHERE quick_key = ? AND ${added ? `(${LIVE} OR (${WAITING}))` : LIVE} ORDER BY absent, deleted_at IS NOT NULL, id`, key);

  // ─── a picture added to a memory ───
  // Its item before any memory names it: absent, so it shows nowhere; the memory's own Undo step makes it one of
  // the library ('itemrec'). null: it couldn't be put in place after all.
  const addition = ({ id, item }) => tx(() => {
    const was = one('SELECT absent, last_by FROM items WHERE id = ?', idOk(id));
    if (was && (!was.absent || was.last_by)) throw fail('that picture is there already', 409);
    run('DELETE FROM items WHERE id = ?', id);
    if (!item) return true;
    const cols = columns.filter((c) => c !== 'id' && item[c] !== undefined);
    run(`INSERT INTO items(id, ${cols.join(', ')}, absent) VALUES(?, ${cols.map(() => '?').join(', ')}, 1)`, id, ...cols.map((c) => item[c]));
    return true;
  });
  const small = ({ id, col, file }) => run(`UPDATE items SET ${col === 'poster' ? 'poster' : 'thumb'} = ? WHERE id = ?`, file, idOk(id)).changes;
  const added = ({ id }) => one('SELECT * FROM items WHERE id = ?', idOk(id)) || null;

  // ─── planning ───
  // Every name in use in Photos and Videos: what items hold and what other imports planned.
  // And every name a stored file once had: a window that read the library before may still ask for it.
  // under: only those in this folder of it (nothing an import plans goes into 'Added to memories').
  const taken = ({ under = '' } = {}) => [...all("SELECT file f FROM items WHERE substr(file, 1, ?) = ? AND state != 'gone'", under.length + 3, `pv/${under}`).map((r) => r.f.slice(3)), ...all("SELECT n.file f FROM names n JOIN items i ON i.id = n.item_id WHERE substr(n.file, 1, ?) = ? AND i.state != 'gone'", under.length + 3, `pv/${under}`).map((r) => r.f.slice(3)), ...(under ? [] : all("SELECT dest f FROM journal WHERE import_id != 'empty' AND dest IS NOT NULL AND import_id NOT IN (SELECT id FROM imports WHERE state = 'removed')").map((r) => r.f))];
  const sources = () => all("SELECT source FROM imports WHERE state != 'planning' ORDER BY created").flatMap((r) => read(r.source, []));
  const begin = ({ id, source, info }) => tx(() => {
    run("INSERT INTO imports(id, created, source, state, info) VALUES(?, ?, ?, 'planning', ?)", idOk(id), new Date(now()).toISOString(), JSON.stringify(source), JSON.stringify(info || {}));
    return true;
  });
  // One whose plan couldn't be written whole: nothing was copied for it.
  const drop = ({ id }) => tx(() => {
    if (!one("SELECT 1 x FROM imports WHERE id = ? AND state = 'planning'", id)) return false;
    for (const t of ['journal', 'import_items']) run(`DELETE FROM ${t} WHERE import_id = ?`, id);
    run('DELETE FROM imports WHERE id = ?', id);
    return true;
  });
  // rows: [rel, dest, size, mtime, info] to copy, or [rel, why] for a file that isn't brought in.
  const rows = ({ id, rows: list }) => tx(() => {
    for (const r of list) {
      if (r.length === 2) run('INSERT OR REPLACE INTO import_items(import_id, rel, why) VALUES(?, ?, ?)', id, r[0], r[1]);
      else run("INSERT OR REPLACE INTO journal(import_id, rel, state, dest, src_size, src_mtime, info) VALUES(?, ?, 'planned', ?, ?, ?, ?)", id, r[0], r[1], r[2], r[3], r[4]);
    }
    return list.length;
  });
  function setState({ id, state, info }) {
    return tx(() => {
      const r = one('SELECT info FROM imports WHERE id = ?', idOk(id));
      if (!r) throw fail('no such import', 404);
      run("DELETE FROM taken_back WHERE import_id = ? AND EXISTS (SELECT 1 FROM imports WHERE id = import_id AND state = 'removed')", id); // back, and going on
      run('UPDATE imports SET state = ?, info = ? WHERE id = ?', state, JSON.stringify({ ...read(r.info, {}), ...(info || {}) }), id);
      return true;
    });
  }

  // ─── copying ───
  const todo = ({ id, after = '', limit = 500 }) => all("SELECT rel, dest, src_size, src_mtime, info FROM journal WHERE import_id = ? AND state = 'planned' AND rel > ? ORDER BY rel LIMIT ?", id, after, limit);
  // The names of the folders something is still to be copied from (one that failed is: it can be tried again).
  const waitsFor = ({ id }) => all("SELECT DISTINCT substr(rel, 1, instr(rel, '/') - 1) name FROM journal WHERE import_id = ? AND state = 'planned'", id).map((r) => r.name);
  const redest = ({ id, rel, dest }) => tx(() => (run('UPDATE journal SET dest = ? WHERE import_id = ? AND rel = ?', dest, id, rel), true));
  const failed = ({ id, list }) => tx(() => {
    for (const [rel, e] of list) {
      const r = one('SELECT info FROM journal WHERE import_id = ? AND rel = ?', id, rel);
      if (r) run('UPDATE journal SET info = ? WHERE import_id = ? AND rel = ?', JSON.stringify({ ...read(r.info, {}), e }), id, rel);
    }
    return true;
  });
  /*
   * One group: files whose copies are in place (or that need none), recorded together or not at all.
   * files: [{ rel, why, item (a new item's fields) | itemId (one the library has), back, side, name, album }]
   * albums: the folders' albums those files need, parents first: [{ id, parent, name, kind }] (kind 'doc': a folder of
   * documents). An album that was deleted since comes back, as part of this import; one renamed or moved keeps its new
   * name and place. A file whose item is on the other side by now (moved to Documents, say) joins none, and an album
   * only such files were for isn't made: → unmade, their ids.
   */
  const store = ({ id, files, albums = [] }) => tx(() => {
    const by = `import:${id}`;
    const imp = one('SELECT state FROM imports WHERE id = ?', id);
    if (!imp || imp.state === 'removed') throw fail('no such import', 404);
    // Restored, or deleted by hand, since the copying found it among what a removed import took: it stays as the person has it.
    files = files.map((f) => {
      const it = f.back && one(`SELECT i.deleted_at, ${WHO} who FROM items i WHERE i.id = ?`, f.itemId);
      if (!it || (it.deleted_at && String(it.who).startsWith('removed:'))) return f;
      return { ...f, back: false, side: undefined, why: it.deleted_at ? 'deleted' : 'already', album: it.deleted_at ? null : f.album };
    });
    const r = bump();
    const touched = new Set();
    const kindOf = (a) => (albums.find((x) => x.id === a) || one('SELECT kind FROM albums WHERE id = ?', a) || {}).kind;
    // One that comes back on the other side than it was on (side: 'doc' or 'photos'): first of all, so the rest sees it where it
    // is now. It leaves every album (or folder) of the side it was on. (Its day on the timeline: below.)
    for (const f of files) if (f.back && f.side) {
      run('UPDATE items SET shelf = ?, name = COALESCE(name, ?) WHERE id = ?', f.side === 'doc' ? 'doc' : null, f.name ?? null, f.itemId);
      run(`DELETE FROM album_items WHERE item_id = ? AND album_id IN (SELECT id FROM albums WHERE kind ${f.side === 'doc' ? '!=' : '='} 'doc')`, f.itemId);
    }
    const joins = new Map(); // file -> the album it goes into
    const want = new Set();
    const fresh = new Map(files.filter((f) => f.item).map((f) => [f.item.id, f.item])); // (a second copy of one that comes in with it)
    for (const f of files) {
      const it = f.album && (f.item || fresh.get(f.itemId) || one('SELECT kind, shelf FROM items WHERE id = ?', f.itemId));
      if (!it || !fits(it, { kind: kindOf(f.album) })) continue;
      joins.set(f, f.album);
      for (let a = f.album; a && !want.has(a); a = (albums.find((x) => x.id === a) || {}).parent) want.add(a);
    }
    const again = [];
    for (const a of albums) {
      if (!want.has(a.id)) continue;
      const have = one('SELECT deleted_at, absent FROM albums WHERE id = ?', a.id);
      if (have && !have.deleted_at && !have.absent) continue;
      run("INSERT INTO albums(id, parent_id, name, kind, import_id, last_by) VALUES(?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET parent_id = excluded.parent_id, name = excluded.name, import_id = excluded.import_id, last_by = excluded.last_by, deleted_at = NULL, absent = 0", a.id, a.parent ?? null, a.name, a.kind === 'doc' ? 'doc' : 'import', id, by);
      logChange(r, 'album', a.id);
      if (have) again.push(a.id);
    }
    outOfPlace(r, again);
    for (const f of files) {
      let item = f.itemId || null;
      if (f.item) {
        item = f.item.id;
        const cols = columns.filter((c) => Object.hasOwn(f.item, c));
        run(`INSERT INTO items(id, ${cols.join(', ')}, last_by) VALUES(?, ${cols.map(() => '?').join(', ')}, ?)`, item, ...cols.map((c) => (c === 'on_timeline' && isDoc(f.item) ? 0 : f.item[c] ?? null)), by);
        touched.add(item);
      } else if (f.back) {
        // Taken away by Remove this import, and brought in again: the same item, back in the library.
        run('UPDATE items SET deleted_at = NULL, origin = ?, on_timeline = ?, last_by = ? WHERE id = ?', by, f.onTimeline && !isDoc(one('SELECT kind, shelf FROM items WHERE id = ?', item)) ? 1 : 0, by, item);
        // A date that was only read from a file's name goes by what is asked for this time.
        run("UPDATE items SET taken = NULL, taken_off = NULL, taken_from = NULL, taken_sure = 0 WHERE id = ? AND taken_from = 'name'", item);
        if (f.nameDate) run("UPDATE items SET taken = ?, taken_from = 'name', taken_sure = 0 WHERE id = ? AND taken IS NULL AND taken_ym IS NULL", f.nameDate, item);
        // Of the albums set aside with it, only those this import makes again.
        run('DELETE FROM album_items WHERE item_id = ? AND album_id IN (SELECT id FROM albums WHERE absent = 1)', item);
        run('DELETE FROM taken_back WHERE id = ?', item);
        touched.add(item);
      }
      const album = joins.get(f);
      if (item && album) {
        const had = one('SELECT 1 x FROM album_items WHERE album_id = ? AND item_id = ?', album, item);
        run('INSERT OR IGNORE INTO album_items(album_id, item_id, origin) VALUES(?, ?, ?)', album, item, id);
        if (!had) {
          // What the person changed last stays theirs: Remove this import keeps it, and their Undo still works.
          run("UPDATE items SET last_by = ? WHERE id = ? AND (last_by IS NULL OR last_by IN ('bg', 'sync') OR last_by LIKE 'import:%' OR last_by LIKE 'removed:%')", by, item);
          touched.add(item);
        }
      }
      run('INSERT OR REPLACE INTO import_items(import_id, rel, item_id, why) VALUES(?, ?, ?, ?)', id, f.rel, item, f.why ?? null);
      // (o stays with a second copy that came in before the first one: counts)
      run(`UPDATE journal SET state = 'stored', info = CASE WHEN ? AND info LIKE '%"o":1%' THEN '{"o":1}' END WHERE import_id = ? AND rel = ?`, f.why == null ? 1 : 0, id, f.rel);
    }
    for (const t of touched) logChange(r, 'item', t);
    pruneLog();
    return { rev: r, unmade: albums.map((a) => a.id).filter((a) => !want.has(a)) };
  });
  // These albums are back: a picture in one that has changed sides since, or an album in it of the other kind, is taken out (as strays does, lib/library-worker.cjs).
  const outOfPlace = (r, ids) => {
    for (const id of ids) {
      const doc = isFolder(one('SELECT kind FROM albums WHERE id = ?', id));
      for (const { i } of all(`SELECT DISTINCT m.item_id i FROM album_items m JOIN items ON items.id = m.item_id WHERE m.album_id = ? AND ${doc ? PHOTO_SQL : DOC_SQL}`, id)) {
        run('DELETE FROM album_items WHERE album_id = ? AND item_id = ?', id, i);
        logChange(r, 'item', i);
      }
      for (const a of all(`SELECT id FROM albums WHERE parent_id = ? AND absent = 0 AND kind ${doc ? '!=' : '='} 'doc'`, id)) {
        run('UPDATE albums SET parent_id = NULL WHERE id = ?', a.id);
        logChange(r, 'album', a.id);
      }
    }
  };
  const TWIN = 'EXISTS (SELECT 1 FROM import_items o WHERE o.import_id = ii.import_id AND o.item_id = ii.item_id AND o.why IS NULL)';
  // A photo this computer can't show: the hidden window tried (shows; the page has it too), or the optimizer did.
  const DAMAGED = "i.kind = 'photo' AND (i.shows = 0 OR (i.opt = 'no:damaged' AND i.shows IS NULL))";
  const IN_PHOTOS = `ii.why = 'already' AND i.kind = 'photo' AND i.shelf IS NULL AND NOT ${TWIN}`;
  const begunInDocs = (id) => (read((one('SELECT info FROM imports WHERE id = ?', id) || {}).info, {}).options || {}).side === 'doc';
  // Where an import stands: files and bytes planned and done, and what became of them.
  const COUNTS = ['added', 'already', 'deleted', 'sidecars', 'waiting', 'not', 'docs-out'];
  // What went to Documents: a document, or a picture of an import begun there (in the journal: s).
  const DOC = "(i.kind = 'document' OR i.shelf IS 'doc')";
  function counts({ id }) {
    const j = Object.fromEntries(all('SELECT state, COUNT(*) n, SUM(src_size) b FROM journal WHERE import_id = ? GROUP BY state', id).map((r) => [r.state, r]));
    const out = { planned: j.planned ? j.planned.n : 0, plannedBytes: (j.planned && j.planned.b) || 0, stored: j.stored ? j.stored.n : 0, storedBytes: (j.stored && j.stored.b) || 0, failed: one("SELECT COUNT(*) n FROM journal WHERE import_id = ? AND state = 'planned' AND info LIKE '%\"e\":%'", id).n };
    // The new photos and videos among them: brought in so far, and those still to come (o: the look found them here
    // already, or twice). Files no import is needed for are never counted with them.
    const n = one(`SELECT COUNT(*) n, SUM(i.kind = 'video') v, SUM(${DOC}) d, SUM(j.src_size) b FROM journal j JOIN import_items ii ON ii.import_id = j.import_id AND ii.rel = j.rel JOIN items i ON i.id = ii.item_id WHERE j.import_id = ? AND j.state = 'stored' AND ii.why IS NULL`, id);
    const t = one(`SELECT COUNT(*) n, SUM(info LIKE '%"k":"video"%') v, SUM(info LIKE '%"k":"document"%' OR info LIKE '%"s":1%') d, SUM(src_size) b FROM journal WHERE import_id = ? AND state = 'planned' AND info NOT LIKE '%"o":1%' AND info NOT LIKE '%"k":"sidecar"%'`, id);
    // Stopped between two of the same, the second one in first: the other is still to come, and brings nothing new.
    const s = one(`SELECT COUNT(*) n, SUM(i.kind = 'video') v, SUM(${DOC}) d, SUM(j.src_size) b FROM journal j JOIN import_items ii ON ii.import_id = j.import_id AND ii.rel = j.rel JOIN items i ON i.id = ii.item_id WHERE j.import_id = ? AND j.state = 'stored' AND j.info = '{"o":1}' AND ii.why IS NULL AND EXISTS (SELECT 1 FROM journal p WHERE p.import_id = j.import_id AND p.state = 'planned' AND p.src_size = j.src_size AND p.info NOT LIKE '%"o":1%')`, id);
    out.swapped = s.n;
    out.news = { done: n.n, total: n.n + t.n - s.n, videos: n.v || 0, videosTotal: (n.v || 0) + (t.v || 0) - (s.v || 0), documents: n.d || 0, documentsTotal: (n.d || 0) + (t.d || 0) - (s.d || 0), bytes: n.b || 0, bytesTotal: (n.b || 0) + (t.b || 0) - (s.b || 0) };
    for (const k of COUNTS) out[k] = 0;
    for (const r of all("SELECT CASE WHEN why IS NULL THEN 'added' WHEN why = 'sidecar' THEN 'sidecars' WHEN why LIKE 'waiting:%' THEN 'waiting' WHEN why LIKE 'not:%' THEN 'not' ELSE why END k, COUNT(*) n FROM import_items WHERE import_id = ? GROUP BY k", id)) out[r.k] = r.n;
    // Of those that were here already: the second copies of a file this very import brought in.
    out.twice = one(`SELECT COUNT(*) n FROM import_items ii WHERE ii.import_id = ? AND ii.why = 'already' AND ${TWIN}`, id).n;
    out.already -= out.twice;
    out.damaged = one(`SELECT COUNT(*) n FROM import_items ii JOIN items i ON i.id = ii.item_id WHERE ii.import_id = ? AND ii.why IS NULL AND ${DAMAGED}`, id).n; // of those added
    // Of those added. (What is neither is a photo.)
    for (const [k, is] of [['videos', "i.kind = 'video'"], ['documents', DOC]]) out[k] = one(`SELECT COUNT(*) n FROM import_items ii JOIN items i ON i.id = ii.item_id WHERE ii.import_id = ? AND ii.why IS NULL AND ${is}`, id).n;
    // An import begun in Documents: of those here already, the pictures that are in Photos, and stay there.
    out.inPhotos = begunInDocs(id) ? one(`SELECT COUNT(*) n FROM import_items ii JOIN items i ON i.id = ii.item_id WHERE ii.import_id = ? AND ${IN_PHOTOS}`, id).n : 0;
    out.already -= out.inPhotos;
    // The photos optimized, what their originals take and what they take here; and those that were tried and stay exact copies.
    const o = one("SELECT COUNT(*) n, SUM(i.src_size) was, SUM(i.bytes) now FROM import_items ii JOIN items i ON i.id = ii.item_id WHERE ii.import_id = ? AND ii.why IS NULL AND i.opt = 'yes'", id);
    out.optimized = { photos: o.n, was: o.was || 0, now: o.now || 0, kept: one("SELECT COUNT(*) n FROM import_items ii JOIN items i ON i.id = ii.item_id WHERE ii.import_id = ? AND ii.why IS NULL AND i.opt LIKE 'no:%'", id).n };
    return out;
  }
  // Removed, but one of its pictures was restored since: it is what it was before.
  const back = (id) => !!one(`SELECT 1 x FROM imports m JOIN import_items ii ON ii.import_id = m.id JOIN items i ON i.id = ii.item_id WHERE m.id = ? AND i.deleted_at IS NULL AND i.${LIVE.replace('absent', 'i.absent')} AND ${HOLDS} LIMIT 1`, id);
  const stateOf = (r) => (r.state === 'removed' && back(r.id) ? read(r.info, {}).was || 'done' : r.state);
  const describe = (r) => ({ id: r.id, created: r.created, state: stateOf(r), sources: read(r.source, []), info: read(r.info, {}), counts: counts({ id: r.id }) });
  const get = ({ id }) => {
    const r = one('SELECT * FROM imports WHERE id = ?', idOk(id));
    return r ? describe(r) : null;
  };
  const list = () => all("SELECT * FROM imports WHERE state != 'planning' ORDER BY created DESC").map(describe);
  // At start: an import whose plan was never whole is forgotten (nothing was copied); one under way is paused.
  function open() {
    if (!db()) return null;
    if (canWrite()) tx(() => {
      for (const r of all("SELECT id FROM imports WHERE state = 'planning'")) for (const t of ['journal', 'import_items']) run(`DELETE FROM ${t} WHERE import_id = ?`, r.id);
      run("DELETE FROM imports WHERE state = 'planning'");
      // Only what a thing's last change says is ever asked (whoOf), or will be once a removal is undone.
      if (!one('SELECT 1 x FROM commits LIMIT 1')) run("DELETE FROM unchanged WHERE by IS NOT CASE substr(t, 1, 1) WHEN 'i' THEN (SELECT last_by FROM items WHERE id = substr(t, 3)) ELSE (SELECT last_by FROM albums WHERE id = substr(t, 3)) END AND NOT EXISTS (SELECT 1 FROM taken_back b WHERE b.id = substr(unchanged.t, 3) AND b.by = unchanged.by)");
      for (const r of all("SELECT id, info FROM imports WHERE state = 'running'")) run("UPDATE imports SET state = 'paused', info = ? WHERE id = ?", JSON.stringify({ ...read(r.info, {}), why: 'closed' }), r.id);
      return true;
    });
    const r = one("SELECT * FROM imports WHERE state = 'paused' ORDER BY created DESC LIMIT 1");
    return r ? describe(r) : null;
  }
  // Everything planned is stored (or failed, and kept for Try again), or the import was cancelled.
  const finish = ({ id, state, info }) => {
    setState({ id, state, info });
    return tx(() => {
      run(`DELETE FROM journal WHERE import_id = ? ${state === 'cancelled' ? '' : "AND state = 'stored'"}`, id);
      return true;
    });
  };
  // The files of an import that were left out or that it already had, each with why. Each is in one list, as counts has it in one number.
  function files({ id, what }) {
    if (what === 'failed') return all("SELECT rel path, info FROM journal WHERE import_id = ? AND state = 'planned' ORDER BY rel", id).map((r) => ({ path: r.path, why: read(r.info, {}).e || null })).filter((r) => r.why);
    if (what === 'twice') return all(`SELECT rel path, item_id item, (SELECT o.rel FROM import_items o WHERE o.import_id = ii.import_id AND o.item_id = ii.item_id AND o.why IS NULL LIMIT 1) twin FROM import_items ii WHERE import_id = ? AND why = 'already' AND ${TWIN} ORDER BY rel`, id);
    if (what === 'damaged') return all(`SELECT ii.rel path, ii.item_id item FROM import_items ii JOIN items i ON i.id = ii.item_id WHERE ii.import_id = ? AND ii.why IS NULL AND ${DAMAGED} ORDER BY ii.rel`, id);
    if (what === 'inphotos') return all(`SELECT ii.rel path, ii.item_id item FROM import_items ii JOIN items i ON i.id = ii.item_id WHERE ii.import_id = ? AND ${IN_PHOTOS} ORDER BY ii.rel`, id);
    const like = { waiting: 'waiting:%', not: 'not:%', already: 'already', deleted: 'deleted', sidecars: 'sidecar', documents: 'docs-out' }[what];
    if (!like) throw fail('bad list');
    const others = new Set(what === 'already' && begunInDocs(id) ? files({ id, what: 'inphotos' }).map((r) => r.path) : []);
    return all(`SELECT rel path, why, item_id item FROM import_items ii WHERE import_id = ? AND why LIKE ? ${what === 'already' ? `AND NOT ${TWIN}` : ''} ORDER BY rel`, id, like).filter((r) => !others.has(r.path)).map((r) => ({ path: r.path, why: r.why.replace(/^(waiting|not):/, ''), item: r.item || undefined }));
  }

  // ─── small pictures, and what the window found out ───
  // The condition of the index items_looks, word for word, so 100,000 seen pictures cost nothing here.
  const UNSEEN = "shows IS NULL AND state = 'stored' AND substr(file, 1, 3) = 'pv/' AND absent = 0 AND deleted_at IS NULL";
  // (A document isn't looked at with them: docLooksTodo.)
  const looksTodo = ({ after = '', limit = 60 }) => all(`SELECT id, kind, file FROM items INDEXED BY items_looks WHERE ${UNSEEN} AND kind != 'document' AND id > ? ORDER BY id LIMIT ?`, after, limit);
  // Documents with something still to be read: a PDF's date, pages and first page, what an Office file says of itself. New
  // ones, and those edited since (docsSeen, lib/library-keep.cjs). shows is 1 once that is done, whatever came of it: a document
  // is never one that can't be shown. The condition of items_doclooks, word for word.
  const UNREAD = `kind = 'document' AND ${UNSEEN}`;
  const docLooksTodo = ({ after = '', limit = 24 }) => all(`SELECT id, format, file, taken, taken_from, edited_at, stored_fp FROM items INDEXED BY items_doclooks WHERE ${UNREAD} AND id > ? ORDER BY id LIMIT ?`, after, limit);
  // tried: those that gave no answer and wait for the next start (lib/imports.cjs), which nobody is working on: '<id>', or '<id> <edited_at>' for a document.
  const looksLeft = ({ tried = [] } = {}) => one(`SELECT COUNT(*) n FROM items INDEXED BY items_looks WHERE ${UNSEEN} AND kind != 'document'`).n + one(`SELECT COUNT(*) n FROM items INDEXED BY items_doclooks WHERE ${UNREAD}`).n
    - (tried.length ? one(`SELECT COUNT(*) n FROM items WHERE ${UNSEEN} AND CASE kind WHEN 'document' THEN id || ' ' || COALESCE(edited_at, 'null') ELSE id END IN (SELECT value FROM json_each(?))`, JSON.stringify(tried)).n : 0);
  // Like the fingerprints: a small picture or a size found is nobody's change, so Undo steps stay good.
  const SEEN = ['shows', 'thumb', 'poster', 'w', 'h', 'secs', 'pages'];
  const seen = ({ rows: list }) => tx(() => {
    const r = bump();
    for (const x of list) {
      const cols = SEEN.filter((c) => x[c] != null);
      if (!cols.length || !run(`UPDATE items SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, ...cols.map((c) => x[c]), x.id).changes) continue;
      logChange(r, 'item', x.id);
    }
    pruneLog();
    return { rev: r };
  });

  /*
   * What was read in a document: { id, fp (of the file that was read), pages, thumb, made: { taken, taken_off } }. Edited
   * meanwhile, it says nothing about the file there is now. A date is only filled in where there is none, and only the first
   * time: one the person took away (taken_from 'you'), or a document that never had one, stays as it is after an edit. Pages too:
   * those the viewer counted meanwhile (docPages) are the ones the person saw.
   */
  const docSeen = ({ id, fp, pages = null, thumb = null, made = null }) => tx(() => {
    const it = one("SELECT taken, taken_ym, taken_from, edited_at FROM items WHERE id = ? AND kind = 'document' AND stored_fp IS ? AND shows IS NULL", idOk(id), fp ?? null);
    if (!it) return null;
    const r = bump();
    run('UPDATE items SET shows = 1, pages = COALESCE(pages, ?), thumb = COALESCE(?, thumb) WHERE id = ?', pages, thumb, id);
    if (made && !it.taken && !it.taken_ym && !it.taken_from && !it.edited_at) run("UPDATE items SET taken = ?, taken_off = ?, taken_from = 'document', taken_sure = 0 WHERE id = ?", made.taken, made.taken_off ?? null, id);
    logChange(r, 'item', id);
    pruneLog();
    return { rev: r };
  });
  // The pages the viewer counted, while it is still the version it counted. Nobody's change, like all of this. → null: edited since
  const docPages = ({ id, pages, edited_at: at = null }) => tx(() => {
    const it = one("SELECT pages FROM items WHERE id = ? AND kind = 'document' AND state != 'gone' AND edited_at IS ?", id, at);
    if (!it) return null;
    if (it.pages !== pages) {
      run('UPDATE items SET pages = ? WHERE id = ?', pages, id);
      logChange(bump(), 'item', id);
      pruneLog();
    }
    return { pages };
  });

  // ─── Remove this import ───
  /*
   * What goes: the items this import brought (or that an import removed earlier did), unless another import
   * has them too, a memory shows them (`used`: ids the timeline names), or someone changed them since (a document also in
   * another program: what the person wrote in it isn't in the import's source). `edited`: documents whose file isn't the one
   * known here, `unsure`: those that can't be read to see that (docsNow, lib/imports.cjs). docs: the documents to look at for it.
   */
  const FROM = `FROM import_items ii JOIN items i ON i.id = ii.item_id WHERE ii.import_id = ? AND i.${LIVE.replace('absent', 'i.absent')} AND (i.origin = 'import:' || ii.import_id OR EXISTS (SELECT 1 FROM imports m WHERE m.state = 'removed' AND i.origin = 'import:' || m.id))`;
  const removeIds = ({ id }) => all(`SELECT DISTINCT i.id ${FROM}`, idOk(id)).map((r) => r.id);
  function removePlan({ id, used = [], edited = [], unsure = [] }) {
    // What is still to be copied would be forgotten, and no Undo brings that back.
    if ((one('SELECT state FROM imports WHERE id = ?', idOk(id)) || {}).state === 'paused') throw fail('That import isn’t finished. Continue or cancel it first.', 409);
    const inMemory = new Set(used);
    const isEdited = new Set(edited);
    const isUnsure = new Set(unsure);
    const docs = [];
    const go = [];
    const stay = [];
    const keep = { memory: 0, import: 0, changed: 0, unsure: 0 };
    let bytes = 0;
    let videos = 0;
    let documents = 0;
    for (const r of all(`SELECT DISTINCT i.id, i.kind, i.shelf, i.file, i.bytes, i.stored_fp, ${WHO} who, i.deleted_at, i.edited_at, EXISTS (SELECT 1 FROM import_items o JOIN imports m ON m.id = o.import_id WHERE o.item_id = i.id AND o.import_id != ii.import_id AND (m.state != 'removed' OR ${HOLDS})) other ${FROM}`, idOk(id))) {
      if (r.deleted_at) continue;
      const why = inMemory.has(r.id) ? 'memory' : r.other ? 'import' : !NOBODY.test(String(r.who)) || r.edited_at || isEdited.has(r.id) ? 'changed' : isUnsure.has(r.id) ? 'unsure' : null;
      if (why) {
        keep[why]++;
        stay.push(r.id);
        continue;
      }
      go.push(r.id);
      bytes += r.bytes || 0;
      if (r.kind === 'video') videos++;
      if (isDoc(r)) documents++;
      if (r.kind === 'document' && String(r.file).startsWith('pv/')) docs.push({ id: r.id, file: r.file, stored_fp: r.stored_fp });
    }
    return { go, stay, docs, bytes, videos, documents, keep, albums: emptyWithout(id, go) };
  }
  // The albums made from an import's folders that nobody changed and that show nothing once these pictures are gone.
  function emptyWithout(id, go) {
    const gone = new Set(go);
    const up = new Map();
    const its = [];
    const stays = new Set();
    const keepUp = (a) => {
      for (; a && !stays.has(a); a = up.get(a)) stays.add(a);
    };
    const list = all("SELECT a.id, a.parent_id p, a.last_by, (a.import_id = ? OR EXISTS (SELECT 1 FROM imports m WHERE m.id = a.import_id AND m.state = 'removed')) its FROM albums a WHERE a.absent = 0 AND a.deleted_at IS NULL", id);
    for (const a of list) up.set(a.id, a.p);
    for (const a of list) if (a.its && /^(import|removed):/.test(String(whoOf(`a:${a.id}`, a.last_by)))) its.push(a.id);
      else keepUp(a.id);
    for (const m of db().prepare(`SELECT m.album_id a, m.item_id i FROM album_items m JOIN items i ON i.id = m.item_id WHERE i.deleted_at IS NULL AND i.${LIVE.replace('absent', 'i.absent')}`).iterate()) if (!gone.has(m.i)) keepUp(m.a);
    return its.filter((a) => !stays.has(a));
  }
  // agreed, agreedAlbums: the ids the person was shown; when others would go too (one was restored meanwhile), nothing does.
  const remove = ({ id, used = [], edited = [], unsure = [], agreed = null, agreedAlbums = null }) => {
    const imp = one('SELECT id, state, info FROM imports WHERE id = ?', idOk(id));
    const state = imp && stateOf(imp);
    if (!imp || state === 'removed') throw fail('That import isn’t there any more.', 404);
    if (state === 'running' || state === 'planning') throw fail('That import is under way.', 409);
    const p = removePlan({ id, used, edited, unsure });
    const shown = agreed && new Set(agreed);
    const shownAlbums = agreedAlbums && new Set(agreedAlbums);
    const more = (list, had) => !!had && list.some((x) => !had.has(x));
    if (more(p.go, shown) || more(p.albums, shownAlbums)) throw fail('What this would remove has changed meanwhile, so nothing was removed. Try again.', 409);
    // All of what was shown stays after all: so do the import, its files and what failed.
    if (shown && !p.go.length) return { nothing: true, removed: 0, videos: 0, documents: 0, bytes: 0, keep: p.keep, albums: 0 };
    return tx(() => {
      const r = bump();
      const by = `removed:${id}`;
      const at = new Date(now()).toISOString();
      if (one("SELECT 1 x FROM taken_back WHERE import_id = ? AND what = 'item' LIMIT 1", id)) run("INSERT INTO taken_back(import_id, what, id, by) SELECT import_id, ? || ':' || what, id, by FROM taken_back WHERE import_id = ? AND what NOT LIKE '%:%'", String(layers(id) + 1), id);
      run("DELETE FROM taken_back WHERE import_id = ? AND what NOT LIKE '%:%' AND what NOT IN ('item', 'before')", id);
      run("UPDATE OR REPLACE taken_back SET what = 'before' WHERE import_id = ? AND what = 'item'", id);
      const note = (what, x, was = null) => {
        if (what !== 'album') run("DELETE FROM taken_back WHERE import_id = ? AND what = 'before' AND id = ?", id, x);
        run('INSERT INTO taken_back(import_id, what, id, by) VALUES(?, ?, ?, ?)', id, what, x, was);
      };
      for (const x of p.stay) note('stay', x);
      for (const x of p.go) {
        note('item', x, one('SELECT last_by b FROM items WHERE id = ?', x).b);
        run('UPDATE items SET deleted_at = ?, last_by = ? WHERE id = ?', at, by, x);
        logChange(r, 'item', x);
      }
      for (const x of p.albums) {
        note('album', x, one('SELECT last_by b FROM albums WHERE id = ?', x).b);
        run('UPDATE albums SET absent = 1, last_by = ? WHERE id = ?', by, x);
        logChange(r, 'album', x);
      }
      // What it brought in stays written down for a Restore; what failed, for its Try again.
      if (state !== 'done') run('DELETE FROM journal WHERE import_id = ?', id);
      run("UPDATE imports SET state = 'removed', info = ? WHERE id = ?", JSON.stringify({ ...read(imp.info, {}), was: state === 'done' ? 'done' : 'cancelled', marks: [...marksOf(imp).slice(0, layers(id)), String(r)] }), id);
      tidy();
      pruneLog();
      return { removed: p.go.length, videos: p.videos, documents: p.documents, bytes: p.bytes, keep: p.keep, albums: p.albums.length, mark: String(r), rev: r };
    });
  };
  // How many removals of it before this one can still be undone, and the last of those on top again (false: none).
  const layers = (id) => one('SELECT MAX(CAST(what AS INTEGER)) n FROM taken_back WHERE import_id = ?', id).n || 0;
  // info.marks: one per removal that can be undone, so an Undo asked for twice never undoes the one before.
  const marksOf = (imp) => read(imp.info, {}).marks || [];
  function lastLayer(id) {
    const n = layers(id);
    const info = read(one('SELECT info FROM imports WHERE id = ?', id).info, {});
    run('UPDATE imports SET info = ? WHERE id = ?', JSON.stringify({ ...info, marks: n ? (info.marks || []).slice(0, -1) : [] }), id);
    if (!n) return false;
    run("DELETE FROM taken_back WHERE import_id = ? AND what NOT LIKE '%:%'", id);
    run("UPDATE taken_back SET what = substr(what, instr(what, ':') + 1) WHERE import_id = ? AND CAST(what AS INTEGER) = ?", id, n);
    return true;
  }
  // Undo of that: what it took and nobody touched since is as it was, albums and all.
  const putBack = ({ id, mark = null }) => {
    const by = `removed:${idOk(id)}`;
    const it = mark && one('SELECT info FROM imports WHERE id = ?', id);
    if (it && !marksOf(it).includes(mark)) return { back: 0, videos: 0, documents: 0, albums: 0, already: true };
    if (it && marksOf(it).pop() !== mark) throw fail('That import was removed again since, so this can’t be undone.', 404);
    const imp = one("SELECT info FROM imports WHERE id = ? AND state = 'removed'", id);
    const items = imp ? all(`SELECT i.id, i.kind, i.shelf, t.by FROM taken_back t JOIN items i ON i.id = t.id WHERE t.import_id = ? AND t.what = 'item' AND ${WHO} = ? AND i.deleted_at IS NOT NULL AND i.${LIVE.replace('absent', 'i.absent')}`, id, by) : [];
    if (!items.length && imp) tx(() => lastLayer(id));
    if (!items.length) throw fail('Those photos aren’t in Recently deleted any more, so the import can’t be put back.', 404);
    return tx(() => {
      const r = bump();
      const albums = all("SELECT a.id, a.last_by, t.by FROM taken_back t JOIN albums a ON a.id = t.id WHERE t.import_id = ? AND t.what = 'album' AND a.absent = 1", id).filter((x) => whoOf(`a:${x.id}`, x.last_by) === by);
      for (const x of albums) {
        run('UPDATE albums SET absent = 0, last_by = ? WHERE id = ?', x.by, x.id);
        logChange(r, 'album', x.id);
      }
      outOfPlace(r, albums.map((x) => x.id));
      for (const x of items) {
        run('UPDATE items SET deleted_at = NULL, last_by = ? WHERE id = ?', x.by, x.id);
        logChange(r, 'item', x.id);
      }
      if (!lastLayer(id)) {
        run('DELETE FROM taken_back WHERE import_id = ?', id);
        run('UPDATE imports SET state = ? WHERE id = ?', read(imp.info, {}).was || 'done', id);
      }
      pruneLog();
      return { back: items.length, videos: items.filter((x) => x.kind === 'video').length, documents: items.filter(isDoc).length, albums: albums.length, rev: r };
    });
  };

  // ─── what the library's own changes ask of it (lib/library-worker.cjs) ───
  /*
   * These pictures are restored: the albums that were set aside with them, [[id, record]…], the outer ones first.
   * here(id): the album as the change being made has it, null when it isn't there.
   */
  // An Undo of a Restore sets the import's albums aside again, but not one that shows other pictures by now, or has an
  // album in it (the folder was imported again): of `albums`, those that stay, with the ones they are in.
  // now(k, t, f): the library once the change is in (this window's unsaved ones too); more: [album, item]… not in it yet.
  function albumsKept({ albums, parentOf, now, more, others }) {
    const its = new Set(albums);
    const keep = new Set();
    const up = (id) => {
      const seen = new Set();
      for (let a = id; a && !seen.has(a) && !keep.has(a); a = its.has(a) ? parentOf(a) : (now('albumrec', `a:${a}`, '') || {}).parent) {
        seen.add(a);
        if (its.has(a)) keep.add(a);
      }
    };
    const shows = (x, id) => {
      const there = !!one('SELECT 1 x FROM items WHERE id = ?', x);
      return now('album', `i:${x}`, id).length > 0 && now('itemrec', `i:${x}`, '') !== null && !(there && now('set', `i:${x}`, 'deleted_at'));
    };
    for (const id of albums) if (!keep.has(id) && (more.some(([a, x]) => a === id && shows(x, id)) || all('SELECT DISTINCT item_id i FROM album_items WHERE album_id = ?', id).some(({ i }) => shows(i, id)))) up(id);
    for (const id of new Set([...others, ...all('SELECT id FROM albums WHERE absent = 0').map((r) => r.id)])) {
      const rec = its.has(id) ? null : now('albumrec', `a:${id}`, '');
      if (rec && !rec.deleted) up(id);
    }
    return keep;
  }
  function albumsBack({ items, here }) {
    const seen = new Set();
    const out = [];
    const want = (id) => {
      if (!id || seen.has(id)) return;
      seen.add(id);
      const a = one('SELECT parent_id, name, kind, import_id, last_by FROM albums WHERE id = ?', id);
      if (!a || here(id) !== null || !String(whoOf(`a:${id}`, a.last_by)).startsWith('removed:')) return;
      want(a.parent_id);
      out.push([id, { parent: a.parent_id ?? null, name: a.name ?? '', kind: a.kind ?? 'you', import: a.import_id ?? null, deleted: null }]);
    };
    for (const x of items) for (const m of all('SELECT DISTINCT album_id a FROM album_items WHERE item_id = ?', x)) want(m.a);
    return out;
  }
  /*
   * A change was made (commit id; ops [kind, target, field, before, after]; prev: who had changed each thing last):
   * what it only deleted or brought back is still nobody's change. again: an Undo or a Redo. A picture deleted by
   * the person is no longer one that Remove this import took, so an import leaves it where it is.
   * left: albums and photos it was about that stay as they are.
   */
  function carry({ id, ops, prev, again, left = [] }) {
    const only = new Map();
    for (const op of ops) only.set(op[1], !only.has(op[1]) && (op[0] === 'set' ? op[2] === 'deleted_at' : op[0] === 'albumrec' && (op[3] === null) !== (op[4] === null)) ? op : null);
    for (const [t, op] of only) {
      const was = op && whoOf(t, prev[t]);
      if (was) run('INSERT OR REPLACE INTO unchanged(t, by, was) VALUES(?, ?, ?)', t, id, op[0] === 'set' && op[4] !== null && !again ? 'bg' : was);
    }
    for (const t of left) if (prev[t] && whoOf(t, prev[t])) run('INSERT OR REPLACE INTO unchanged(t, by, was) VALUES(?, ?, ?)', t, id, whoOf(t, prev[t]));
  }
  // These pictures are gone for good: nothing about them is kept, nor an album or an import that waited only for them.
  function forget({ ids }) {
    const lost = new Set(); // the albums they were in
    for (const x of ids) {
      for (const m of all('SELECT album_id a FROM album_items WHERE item_id = ?', x)) lost.add(m.a);
      run('DELETE FROM album_items WHERE item_id = ?', x);
      run("DELETE FROM taken_back WHERE id = ? AND what NOT LIKE '%album'", x);
      run('DELETE FROM unchanged WHERE t = ?', `i:${x}`);
      run('DELETE FROM prints WHERE item_id = ?', x);
    }
    tidy(lost);
  }
  function tidy(lost = new Set()) {
    for (let more = true; more; ) {
      more = false;
      for (const a of all('SELECT id, parent_id, last_by FROM albums a WHERE absent = 1 AND NOT EXISTS (SELECT 1 FROM album_items m WHERE m.album_id = a.id) AND NOT EXISTS (SELECT 1 FROM albums c WHERE c.parent_id = a.id)')) {
        // (One that was empty already, with no picture to bring it back, waits for an Undo as long as its import can be put back.)
        if (!String(whoOf(`a:${a.id}`, a.last_by)).startsWith('removed:') || (!lost.has(a.id) && one("SELECT 1 x FROM taken_back a JOIN taken_back i ON i.import_id = a.import_id AND i.what LIKE '%item' WHERE a.what LIKE '%album' AND a.id = ? LIMIT 1", a.id))) continue;
        lost.add(a.parent_id);
        run('DELETE FROM albums WHERE id = ?', a.id);
        run("DELETE FROM taken_back WHERE id = ? AND what LIKE '%album'", a.id);
        run('DELETE FROM unchanged WHERE t = ?', `a:${a.id}`);
        more = true;
      }
    }
    for (const m of all(`SELECT id FROM imports m WHERE state = 'removed' AND NOT EXISTS (SELECT 1 FROM import_items ii JOIN items i ON i.id = ii.item_id WHERE ii.import_id = m.id AND i.${LIVE.replace('absent', 'i.absent')} AND ${HOLDS})`)) for (const t of ['import_items', 'journal']) run(`DELETE FROM ${t} WHERE import_id = ?`, m.id);
  }

  return {
    importFolder: folder, importSetFolder: setFolder, importFolderUsed: folderUsed, importPrintsTodo: printsTodo, importPrints: prints, importQuick: quick, importCandidates: candidates, importTaken: taken, importAdded: addition, importAddedGet: added, importSmall: small, importSources: sources,
    importBegin: begin, importDrop: drop, importRows: rows, importState: setState, importTodo: todo, importWaitsFor: waitsFor, importRedest: redest, importFailed: failed, importStore: store, importCounts: counts, importGet: get, importList: list, importOpen: open, importFinish: finish, importFiles: files,
    importLooksTodo: looksTodo, importDocLooksTodo: docLooksTodo, importDocSeen: docSeen, docPages, importLooksLeft: looksLeft, importSeen: seen, importRemoveIds: removeIds, importRemovePlan: removePlan, importRemove: remove, importPutBack: putBack,
    inside: { albumsBack, albumsKept, carry, forget, whoOf }, // not for a message from outside
  };
};
