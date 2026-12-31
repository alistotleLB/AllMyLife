/*
 * Looking after the photo library's files, the database's part (run by lib/library-worker.cjs): where Photos and
 * Videos is and was, its mirror backup, and what the full check compares. The files are lib/keep-engine.cjs's.
 * What is remembered, each as JSON in meta:
 *   pvMove     a move under way: { dir, id, vol, started, from: null | { dir, vol, id } (a backup it brings back) }
 *   pvOld      the folder the last move left, until the person says what becomes of its copies: { dir, id, vol, at }
 *   mirror     the backup folder: { dir, id, vol, at, failed, changed, unsure, last, docs, left, doubt, named }: every document edited
 *              before docs is in it as it was then, but for left: [files]. doubt: [files] whose copy in it isn't the same;
 *              named: that is all of them (an earlier version only counted some: unsure)
 *   lastCheck  what the last full check found: { at, checked, changed, missing, unread, away }
 *   optimizing the photos already here are being optimized: { from, photos, was, now, kept }: from is when the person
 *              said yes (what came later isn't meant), the rest is what is done so far. Kept until it has finished
 *   pvOpt      how far the library has followed the folder's log of optimized photos (lib/keep-optimize.cjs), in bytes
 *   optNot     pictures that weren't among those the yes was for (in Recently deleted, or kept with the documents then): [ids]
 *   checkBad   the items whose file the last full check found damaged, or couldn't read: [ids]. An import looks closer at those
 */
'use strict';
const fs = require('fs');
const crypto = require('crypto');
const { isDoc, DOC_SQL } = require('./library-sides.cjs');
const { estimate } = require('./optimizer.cjs');
const KEYS = ['pvMove', 'pvOld', 'mirror', 'lastCheck', 'optimizing'];
const STORED = "file IS NOT NULL AND state != 'gone' AND absent = 0";

module.exports = function keepOps({ db, tx, bump, logChange, pruneLog, getMeta, setMeta, fail, now }) {
  const one = (sql, ...a) => db().prepare(sql).get(...a);
  const all = (sql, ...a) => db().prepare(sql).all(...a);
  const run = (sql, ...a) => db().prepare(sql).run(...a);
  const forget = (key) => run('DELETE FROM meta WHERE key = ?', key);
  const get1 = (key) => {
    try {
      return JSON.parse(getMeta(key)) || null;
    } catch {
      return null;
    }
  };
  const get = () => {
    const out = {};
    for (const k of KEYS) out[k] = get1(k);
    // Added, optimized, or edited in another program, since the backup last ran: what it can't have, known even while its drive is away.
    out.since = out.mirror ? one(`SELECT COUNT(*) n FROM items WHERE ${STORED} AND file LIKE 'pv/%' AND (? IS NULL OR added_at >= ? OR (opt = 'yes' AND EXISTS (SELECT 1 FROM names n WHERE n.item_id = items.id AND n.file = items.was AND n.at >= ?)))`, ...Array(3).fill(out.mirror.at || null)).n + (out.mirror.at ? docsEdited({ since: out.mirror.docs || null, left: out.mirror.left || [], added: out.mirror.at }).length : 0) : 0;
    out.edited = one("SELECT MAX(edited_at) at FROM items WHERE kind = 'document'").at; // (another one: a document was edited since)
    out.pvOpt = at();
    out.bytes = one(`SELECT COALESCE(SUM(bytes), 0) n FROM items WHERE ${STORED} AND file LIKE 'pv/%'`).n;
    out.files = one(`SELECT COUNT(*) n FROM items WHERE ${STORED} AND file LIKE 'pv/%'`).n;
    out.videos = one(`SELECT COUNT(*) n FROM items WHERE ${STORED} AND file LIKE 'pv/%' AND kind = 'video'`).n;
    out.documents = one(`SELECT COUNT(*) n FROM items WHERE ${STORED} AND file LIKE 'pv/%' AND ${DOC_SQL}`).n; // (scans too)
    // Of those, in Recently deleted: their files are still there.
    out.deleted = one(`SELECT COUNT(*) n FROM items WHERE ${STORED} AND file LIKE 'pv/%' AND deleted_at IS NOT NULL`).n;
    return out;
  };
  const at = () => Number(getMeta('pvOpt') || 0);
  const put = (key, value) => (value == null ? forget(key) : setMeta(key, JSON.stringify(value)));
  // ids: with optimizing, the photos the yes was for (optimizeAsk); with lastCheck, those of checkBad.
  const set = ({ key, value, ids = [] }) => tx(() => {
    if (!KEYS.includes(key)) throw fail('bad setting');
    put(key, value);
    if (key === 'optimizing') put('optNot', value && all(`SELECT id FROM items WHERE ${EVER} AND id NOT IN (SELECT value FROM json_each(?))`, JSON.stringify(ids)).map((r) => r.id));
    // (Files it couldn't get to, their folder being away: what an earlier one said of them still counts.)
    if (key === 'lastCheck') put('checkBad', value && value.away ? [...new Set([...(get1('checkBad') || []), ...ids])] : ids);
    return true;
  });
  // reverts: photos of which only the full-size file is in the new folder (revert(), below). laters: lines of the log whose optimized
  // file is there, whole, for photos that mean another one (apply()).
  // The switch: from here on, Photos and Videos is the new folder. old: the one it was, whose copies are still there.
  // small: they are to be made again (a backup doesn't hold them).
  const moved = ({ dir, id, vol, old = null, small = false, reverts = [], laters = [] }) => tx(() => {
    setMeta('pvDir', dir);
    setMeta('pvId', id);
    setMeta('pvVol', vol || '');
    put('pvOld', old && { ...old, at: new Date(now()).toISOString() });
    forget('pvMove');
    for (const x of reverts) back(x, bump());
    if (laters.length) applyRows({ rows: laters });
    if (small) {
      setMeta('logFrom', bump()); // (nearly every picture: the windows read the whole library again)
      run("UPDATE items SET thumb = NULL, poster = NULL, shows = NULL WHERE file LIKE 'pv/%' AND (thumb LIKE 'pv/.allmylife/%' OR poster LIKE 'pv/.allmylife/%')");
    }
    return true;
  });

  // ─── the full check ───
  const which = (pv) => (pv ? '' : " AND file NOT LIKE 'pv/%'");
  const files = ({ after = '', limit = 200, pv = true }) => all(`SELECT id, kind, format, file, src_mtime, stored_fp, bytes, was, src_fp, src_size FROM items WHERE ${STORED}${which(pv)} AND id > ? ORDER BY id LIMIT ?`, after, limit);
  const sum = ({ pv = true }) => ({ ...one(`SELECT COUNT(*) files, COALESCE(SUM(bytes), 0) bytes FROM items WHERE ${STORED}${which(pv)}`), away: pv ? 0 : one(`SELECT COUNT(*) n FROM items WHERE ${STORED} AND file LIKE 'pv/%'`).n });
  const print = ({ file }) => (one("SELECT stored_fp f FROM items WHERE file = ? AND stored_fp IS NOT NULL AND state != 'gone' LIMIT 1", file) || { f: null }).f;

  // ─── documents edited in another program (notice, lib/keep.cjs) ───
  const docsStored = ({ after = '', limit = 64 }) => all(`SELECT id, file, format, bytes, src_mtime, stored_fp FROM items WHERE ${STORED} AND kind = 'document' AND file LIKE 'pv/%' AND id > ? ORDER BY id LIMIT ?`, after, limit);
  // Those edited since then (null: ever), and those of left; added: only those that were there by then.
  const docsEdited = ({ since = null, left = [], added = null } = {}) => all(`SELECT DISTINCT file FROM items WHERE ${STORED} AND kind = 'document' AND file LIKE 'pv/%' AND edited_at IS NOT NULL AND (? IS NULL OR edited_at >= ? OR file IN (SELECT value FROM json_each(?))) AND (? IS NULL OR added_at < ?)`, since, since, JSON.stringify(left), added, added).map((r) => r.file);
  // What a document has been, as often as AllMyLife noticed: its fingerprints in the order they were first seen (prints).
  const remember = (id, fp) => fp && run('INSERT OR IGNORE INTO prints(item_id, fp, n) VALUES(?, ?, (SELECT COALESCE(MAX(n), 0) + 1 FROM prints WHERE item_id = ?))', id, fp, id);
  // Is that fingerprint one of the document's of this file? → null: no document's file. is: 'now', 'older', 'newer' (it
  // was put back to an earlier version since), or null: never seen.
  const docsKnew = ({ file, fp }) => {
    const it = one("SELECT id, stored_fp f FROM items WHERE file = ? AND kind = 'document' AND state != 'gone' LIMIT 1", file);
    if (!it) return null;
    const n = (x) => (one('SELECT n FROM prints WHERE item_id = ? AND fp = ?', it.id, x) || { n: null }).n;
    const [then, today] = [n(fp), n(it.f)];
    return { is: fp === it.f ? 'now' : then === null || today === null ? null : then < today ? 'older' : 'newer' };
  };
  /*
   * rows: [{ file, was, fp, bytes, mtime, quick, format }]: what is in a document's file now, and the fingerprint it had. (mtime null: it was saved just now, so it is looked at once more.) It is an
   * exact copy of itself again, so nothing else has to know that it was edited. Nobody's change in the library: who
   * changed it last stays, and Undo steps stay good (itemNow, lib/library-worker.cjs). What was seen of the old one
   * (its pages, its first page) goes, and is read again (docLooksTodo, lib/library-import.cjs). folder: where they were read; another one by now says nothing about this one.
   */
  const docsSeen = ({ folder, rows }) => tx(() => {
    if (getMeta('pvId') !== folder) return { edited: 0 };
    let edited = 0;
    let r = null;
    for (const x of rows) {
      const its = all("SELECT id FROM items WHERE file = ? AND kind = 'document' AND stored_fp IS ? AND state != 'gone'", x.file, x.was ?? null);
      for (const { id } of its) {
        if (x.fp === x.was) {
          run('UPDATE items SET src_mtime = ? WHERE id = ?', x.mtime, id); // (a drive that rounds times)
          continue;
        }
        if (r === null) r = bump();
        remember(id, x.was);
        remember(id, x.fp);
        run('UPDATE items SET bytes = ?, stored_fp = ?, src_fp = ?, src_size = ?, src_mtime = ?, quick_key = ?, edited_at = ?, pages = NULL, thumb = NULL, shows = NULL, format = COALESCE(?, format) WHERE id = ?', x.bytes, x.fp, x.fp, x.bytes, x.mtime, x.quick, new Date(now()).toISOString(), x.format ?? null, id);
        logChange(r, 'item', id);
        edited++;
      }
    }
    if (r !== null) pruneLog();
    return { edited };
  });

  // Deleted for good by the person (Recently deleted was emptied), and no other picture has that file.
  const gone = ({ file }) => !!one("SELECT 1 x FROM items WHERE file = ? AND state = 'gone'", file) && !one("SELECT 1 x FROM items WHERE file = ? AND state != 'gone'", file);

  // Any picture that means this very file.
  const named = ({ file }) => !!one("SELECT 1 x FROM items WHERE file = ? AND state != 'gone'", file);

  // ─── photos already here, optimized (lib/keep-optimize.cjs) ───
  // JPEGs that are exact copies and that the optimizer hasn't looked at. Not those in Recently deleted, and never one
  // on the documents side: what is kept there is never made smaller. Several
  // pictures can share a file: it counts once.
  const JPEG = ['jpg', 'jpeg', 'jpe', 'jfif'].map((x) => `file LIKE '%.${x}'`).join(' OR ');
  const EVER = `file LIKE 'pv/%' AND file NOT LIKE 'pv/.allmylife/%' AND kind = 'photo' AND opt IS NULL AND (${JPEG})`;
  const CAN = `${EVER} AND shelf IS NULL`;
  const HERE = `absent = 0 AND state = 'stored' AND deleted_at IS NULL`;
  // before: when the person said yes. Only what was there at that moment, among the photos and not in Recently deleted: a
  // scan moved over since wasn't in the number that was shown, and stays as it is until the next yes.
  const TODO = `${CAN} AND ${HERE} AND (? IS NULL OR (COALESCE(added_at, '') <= ? AND id NOT IN (SELECT value FROM json_each(COALESCE((SELECT value FROM meta WHERE key = 'optNot'), '[]')))))`;
  // Is a picture that means this file kept with the documents, or about to be (moved, and that change not saved yet)?
  // Asked in the very transaction that would make it smaller, and before its full-size file goes.
  const held = ({ file }) => {
    const its = all("SELECT id, kind, shelf FROM items WHERE file = ? AND state != 'gone'", file);
    if (!its.length || its.some(isDoc)) return its.length > 0;
    const ids = new Set(its.map((it) => `i:${it.id}`));
    return all("SELECT ops FROM staged WHERE ops LIKE '%\"shelf\"%' AND id NOT IN (SELECT id FROM commits)").some((r) => JSON.parse(r.ops).some(([k, t, f, , a]) => k === 'set' && f === 'shelf' && a === 'doc' && ids.has(t)));
  };
  // Which photos those are, in a word: the page gives it back with the yes, so that a yes for these is never one for others.
  const the = (ids) => crypto.createHash('sha256').update(ids.sort().join('\n')).digest('hex').slice(0, 24);
  let summed = { key: null };
  // → { photos, bytes, about: what those bytes come to, key: which ones }
  const todoSum = ({ before = null } = {}) => {
    const key = `${getMeta('libraryId')}:${getMeta('rev')}:${before}`;
    if (summed.key !== key) {
      const out = { photos: 0, bytes: 0, about: 0, key: the(all(`SELECT id FROM items WHERE ${TODO}`, before, before).map((r) => r.id)) };
      for (const r of db().prepare(`SELECT bytes, w, h FROM items WHERE ${TODO} GROUP BY file`).iterate(before, before)) {
        out.photos++;
        out.bytes += r.bytes || 0;
        out.about += estimate({ size: r.bytes || 0, w: r.w, h: r.h });
      }
      summed = { key, out };
    }
    return summed.out;
  };
  // What a yes is for, in one go: how many photos, which items, and from when.
  const ask = () => {
    const its = all(`SELECT id, file FROM items WHERE ${TODO}`, null, null);
    const ids = its.map((r) => r.id);
    return { photos: new Set(its.map((r) => r.file)).size, ids, key: the(ids), from: new Date(now()).toISOString() };
  };
  const todoFiles = ({ after = '', limit = 200, before = null }) => all(`SELECT MIN(id) id, file, bytes, stored_fp FROM items WHERE ${TODO} AND file > ? GROUP BY file ORDER BY file LIMIT ?`, before, before, after, limit);
  const can = ({ file }) => !!one(`SELECT 1 x FROM items WHERE file = ? COLLATE NOCASE AND ${CAN} AND ${HERE}`, file);
  const setAt = ({ at: n }) => {
    if (n === undefined) return at();
    if (n !== at()) setMeta('pvOpt', n);
    return n;
  };
  const named1 = (file, id, when) => run('INSERT INTO names(file, item_id, at) VALUES(?, ?, ?) ON CONFLICT(file, item_id) DO UPDATE SET at = excluded.at', file, id, when || new Date(now()).toISOString());
  // What the job has done so far, kept with it (a stop loses nothing of it).
  const did = (more) => {
    const o = get1('optimizing');
    if (o) put('optimizing', { ...o, ...Object.fromEntries(Object.entries(more).map(([k, n]) => [k, (o[k] || 0) + n])) });
  };
  // What the library has of a line of the log. now: the very file it says is new; old: the very one it took the place
  // of; earlier: another new file made of that same photo before (it was its full-size self again in between).
  const EARLIER = "was = ? AND src_fp = ? AND opt = 'yes' AND state != 'gone' AND NOT (file = ? AND stored_fp = ?)";
  const earlier = (x) => [`pv/${x.from}`, x.was.fp, `pv/${x.to}`, x.fp];
  const means = (x) => ({
    now: !!one("SELECT 1 x FROM items WHERE file = ? AND stored_fp = ? AND state != 'gone'", `pv/${x.to}`, x.fp),
    old: !!one("SELECT 1 x FROM items WHERE file = ? AND (stored_fp IS NULL OR stored_fp = ?) AND state != 'gone'", `pv/${x.from}`, x.was.fp),
    earlier: !!one(`SELECT 1 x FROM items WHERE ${EARLIER}`, ...earlier(x)),
  });
  // Is it a picture's own story, all of it: this new file, made of that very old one? (Before the old one is deleted from
  // the backup: the log there is only a file.) Never one kept with the documents: that may be its only full-size copy.
  const owns = (x) => !held({ file: `pv/${x.to}` }) && !!one("SELECT 1 x FROM items WHERE file = ? AND stored_fp = ? AND was = ? AND src_fp = ? AND src_size = ? AND opt = 'yes' AND state != 'gone'", `pv/${x.to}`, x.fp, `pv/${x.from}`, x.was.fp, x.was.bytes);
  // A full-size file that was set aside goes for good: asked and done here in one go, so that no move to Documents can
  // come in between. was: what it was when it was looked at (facts, lib/keep-optimize.cjs). trim: it is the backup's. → did it?
  const optimizeGone = ({ file, was, x, trim = false }) => {
    if (!/[\\/]\.allmylife[\\/]optimizing[\\/][^\\/]+\.was$/.test(file)) throw fail('bad file');
    try {
      const s = fs.lstatSync(file, { bigint: true });
      if ([s.ino, s.size, s.mtimeNs, s.ctimeNs].join() !== was || named({ file: `pv/${x.from}` }) || !(trim ? owns(x) : means(x).now && !held({ file: `pv/${x.to}` }))) return false;
      fs.rmSync(file);
      return true;
    } catch {
      return false; // (in use: it is put back, and looked at another time)
    }
  };
  // Photos whose smaller file took the place of the stored one: rows as in the log. Only a picture that is still that
  // very file. ask: its full-size file is there, so one kept with the documents stays that file. Who changed it last stays: it isn't a change of the person's, and an import can still be removed.
  const apply = (q) => tx(() => applyRows(q));
  const applyRows = ({ rows, at: n }) => {
    const r = bump();
    let photos = 0;
    let again = 0;
    for (const x of rows) {
      const before = photos;
      if (x.ask && held({ file: `pv/${x.from}` })) continue;
      // (sure: the new file was read and is whole. Then it also takes the place of an earlier new file of that photo.)
      for (const it of x.sure ? all(`SELECT id, file FROM items WHERE ${EARLIER}`, ...earlier(x)) : []) {
        run('UPDATE items SET file = ?, bytes = ?, stored_fp = ? WHERE id = ?', `pv/${x.to}`, x.bytes, x.fp, it.id);
        named1(it.file, it.id);
        logChange(r, 'item', it.id);
        again++;
      }
      for (const it of all("SELECT id FROM items WHERE file = ? AND state != 'gone' AND (stored_fp IS NULL OR stored_fp = ?)", `pv/${x.from}`, x.was.fp)) {
        run("UPDATE items SET file = ?, was = file, bytes = ?, stored_fp = ?, src_fp = COALESCE(src_fp, ?), src_size = COALESCE(src_size, ?), opt = 'yes' WHERE id = ?", `pv/${x.to}`, x.bytes, x.fp, x.was.fp, x.was.bytes, it.id);
        named1(`pv/${x.from}`, it.id, x.at);
        logChange(r, 'item', it.id);
        photos++;
      }
      if (photos > before) did({ photos: 1, was: x.was.bytes, now: x.bytes });
    }
    if (n !== undefined) setAt({ at: n });
    pruneLog();
    return { photos: photos + again };
  };
  // Looked at, and staying as they are: why.
  const keptAsIs = ({ rows }) => tx(() => {
    for (const x of rows) run("UPDATE items SET opt = ? WHERE file = ? AND opt IS NULL", `no:${x.why}`, x.file);
    did({ kept: rows.length });
    setMeta('rev', Number(getMeta('rev') || 0) + 1); // (nothing a window shows, but the sums above change)
    return true;
  });
  // The optimized file isn't there and the one it replaced is (a backup from before was brought back). One that was
  // optimized before the job that waits to go on isn't among those its yes was for.
  const back = ({ file, was, fp = null }, r) => {
    let photos = 0;
    const from = (get1('optimizing') || {}).from;
    for (const it of all("SELECT id, bytes, src_size FROM items WHERE file = ? AND was = ? AND src_fp IS NOT NULL AND state != 'gone' AND (? IS NULL OR stored_fp = ?)", file, was, fp, fp)) {
      const then = from && one('SELECT at FROM names WHERE file = ? AND item_id = ?', was, it.id);
      if (then && !(then.at >= from)) put('optNot', [...new Set([...(get1('optNot') || []), it.id])]);
      else if (then && !photos) did({ photos: -1, was: -it.src_size, now: -it.bytes }); // (one the job had counted)
      run('UPDATE items SET file = was, was = NULL, opt = NULL, stored_fp = src_fp, bytes = src_size WHERE id = ?', it.id);
      named1(file, it.id);
      logChange(r, 'item', it.id);
      photos++;
    }
    return { photos };
  };
  const revert = (x) => tx(() => back(x, bump()));
  // What a picture's file is now, asked for by any name it had, and whether the optimizer made it. null: nobody's.
  const nowOf = ({ file }) => {
    const it = one("SELECT file, opt FROM items WHERE file = ? AND state != 'gone' LIMIT 1", file) || one("SELECT i.file, i.opt FROM names n JOIN items i ON i.id = n.item_id WHERE n.file = ? AND i.state != 'gone' LIMIT 1", file);
    return it ? { file: it.file, ours: it.opt === 'yes' } : null;
  };
  // A file by the name it had, or has now (whoever still asks for the other one). → [other names]
  const alias = ({ file }) => all("SELECT DISTINCT i.file f FROM names n JOIN items i ON i.id = n.item_id WHERE n.file = ? AND i.state != 'gone' UNION SELECT n.file FROM names n JOIN items i ON i.id = n.item_id WHERE i.file = ? AND i.state != 'gone'", file, file).map((r) => r.f).filter((f) => f !== file);

  // The picture of this file (by) had that name once, and no other picture has, had or is to get it: it can have it again.
  const its = ({ file, by }) => !!one("SELECT 1 x FROM names n JOIN items i ON i.id = n.item_id WHERE n.file = ? AND i.file = ? AND i.state != 'gone'", file, by)
    && !one("SELECT 1 x FROM items WHERE file = ? COLLATE NOCASE AND state != 'gone' UNION SELECT 1 FROM names n JOIN items i ON i.id = n.item_id WHERE n.file = ? COLLATE NOCASE AND i.file != ? AND i.state != 'gone' UNION SELECT 1 FROM journal WHERE import_id != 'empty' AND 'pv/' || dest = ? COLLATE NOCASE", file, file, by, file);

  return {
    reads: { docsStored, docsEdited, docsKnew, optimizeIts: its, keepNamed: named, optimizeSum: todoSum, optimizeAsk: ask, optimizeFiles: todoFiles, optimizeCan: can, optimizeAlias: alias, optimizeNow: nowOf, optimizeMeans: means, optimizeOwns: owns, optimizeHeld: held, optimizeGone, keepGone: gone, keepGet: get, keepFiles: files, keepSum: sum, keepPrint: print },
    writes: { docsSeen, keepSet: set, keepMoved: moved, optimizeAt: (q) => (q.at === undefined ? at() : tx(() => setAt(q))), optimizeApply: apply, optimizeKept: keptAsIs, optimizeRevert: revert },
  };
};
module.exports.CARRIED = ['pvDir', 'pvId', 'pvVol', 'optNot', 'checkBad', ...KEYS];
