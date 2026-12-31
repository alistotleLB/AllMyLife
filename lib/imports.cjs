/*
 * Importing, as the server sees it: starts the import's own process (electron/library-worker.cjs), passes its
 * questions on to the library database and the hidden window, keeps what the page shows (one job at a time),
 * and answers /api/library/import… , /pv/… (the files in Photos and Videos) and /looks/… (the hidden window's
 * page and the one file it may read). No file is read or copied here, so the windows never wait for an import.
 *
 * The page never names a path: a folder or files picked in Windows' own windows, or dropped, are offered by the
 * desktop app (offerSource, offerFolder) and the page gets a token for them, good for half an hour.
 */
'use strict';
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const F = require('./pvfolder.cjs');
const { createWork } = require('./job-process.cjs');
const { createOffice } = require('./office.cjs');
const { createKeep } = require('./keep.cjs');
const docs = require('./docs.cjs');
const { whatIs } = require('./filekind.cjs');
const { isDoc } = require('./library-sides.cjs');

const RELAY = new Set(['importPrintsTodo', 'importPrints', 'importQuick', 'importCandidates', 'importTaken', 'importAdded', 'importSources', 'importBegin', 'importDrop', 'importRows', 'importState', 'importTodo', 'importWaitsFor', 'importRedest', 'importFailed', 'importStore', 'importCounts', 'importGet', 'importFinish']);
const ID = /^[a-z0-9]{6,40}$/;
const OFFER_FOR = 30 * 60000;
const STOPS_WITHIN = 15000;
const WORKER = path.join(__dirname, '..', 'electron', 'library-worker.cjs');
const TYPES = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.jpe': 'image/jpeg', '.jfif': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.bmp': 'image/bmp', '.ico': 'image/x-icon', '.jxl': 'image/jxl', '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/mp4', '.qt': 'video/mp4', '.webm': 'video/webm' };
const CHANGED = 'What to import was changed in another window. Look at it again.';
const key = (p) => F.fold(path.resolve(p));
const PDFJS = path.join(__dirname, '..', 'public', 'pdfjs'); // (the hidden window reads PDFs with it, as the page does)
const wrong = (message, status = 422) => Object.assign(new Error(message), { status });

/*
 * createImports({ dataDir, library, inQueue, timelineNames })
 *   inQueue(fn)            runs fn in the server's save queue
 *   timelineNames(ids)     which of these item ids the timeline on disk names
 * setHost({ spawn, look, onBusy, pictures, appDirs, looksDir }): what the desktop app brings. Without one,
 * importing isn't available (the browser version); the files already imported still show.
 */
function createImports({ dataDir, library, inQueue, timelineNames }) {
  let host = null;
  let job = null; // what the page shows
  let plan = null; // { text, sources, side, need, mark }: mark is another one after every change
  let choosing = false; // what of it comes in is being changed
  let held = false; // moving the memories, restoring, closing: nothing starts
  let heldFor = null;
  let holding = Promise.resolve(); // over once the import has really stopped
  let removing = false;
  let epoch = 0; // which library this is: another one after a restore
  let awake = false;

  // ─── the process ───
  const work = createWork({
    spawn: () => host.spawn(WORKER, { ...process.env, ALLMYLIFE_IMPORT_LOOKS: host.look ? '1' : '' }),
    answer: ({ kind, op, args }) => {
      if (kind === 'look') return look(args);
      if (!RELAY.has(op)) throw new Error(`not allowed: ${op}`);
      return library.call(op, args);
    },
    onEvent,
    onGone: () => (plan = null),
  });
  const { call } = work;
  const office = createOffice({ spawn: (file, env) => (host ? host.spawn : require('./import-host.cjs').spawn)(file, env) });
  // Another one for what is read in the background (readDoc): a document the person opens never waits behind that.
  const officeLater = createOffice({ spawn: (file, env) => host.spawn(file, env) });
  const rest = () => work.rest(() => !plan);
  function onEvent(e) {
    if (e.stored) return looksSoon();
    if (e.problem) return console.error(`  Import: ${e.problem}`);
    if (job && !['pausing', 'cancelling', 'paused', 'done', 'planned'].includes(job.phase)) job = { ...job, ...e };
  }
  const ACTIVE = new Set(['prints', 'listing', 'reading', 'comparing', 'preparing', 'copying', 'pausing', 'cancelling']);
  const importing = () => !!job && ACTIVE.has(job.phase);
  function set(next) {
    job = next;
    busyChanged();
  }
  // The computer stays awake while an import works, or the files are being moved, backed up or checked.
  function busyChanged() {
    const on = importing() || keep.active();
    if (on === awake) return;
    awake = on;
    if (host && host.onBusy) host.onBusy(on);
  }

  // ─── looking after the files (lib/keep.cjs): one long job at a time, this one or an import ───
  const keep = createKeep({
    dataDir,
    library,
    with: {
      host: () => host,
      folder: (fresh) => folder(fresh),
      edited: () => looksSoon(),
      folderChanged: () => {
        pvSeen = { at: 0, value: null };
        sweptAdds = null;
        tried.clear();
        looksSoon();
      },
      offered: (token, key) => offered(token, key),
      suggested: () => suggested(),
      others: () => (importing() ? 'An import is under way. Pause it, or wait until it has finished.' : removing ? 'AllMyLife is removing photos. Try again in a moment.' : null),
      unfinished: async () => {
        const imp = job && job.phase === 'paused' ? await library.call('importGet', { id: job.id }) : null;
        return [...(imp ? imp.sources : []).filter((s) => !s.loose).map((s) => F.findOnVolume(s.path, s.volume) || s.path), ...(plan ? plan.sources.filter((s) => !s.files).map((s) => s.root) : [])];
      },
      quiet,
      busyChanged,
    },
  });
  // The Photos and Videos folder is about to be another one: whatever adds a picture or a small picture waits.
  let still = null;
  let writing = 0;
  async function quiet(fn) {
    let over;
    still = new Promise((r) => (over = r));
    try {
      while (adding || writing) await new Promise((r) => setTimeout(r, 25));
      return await fn();
    } finally {
      still = null;
      over();
    }
  }

  // ─── Photos and Videos ───
  let pvSeen = { at: 0, value: null };
  // { state: 'none' | 'ok' | 'gone', dir, id }: 'gone' when its drive isn't connected, or its mark isn't there.
  async function folder(fresh = false) {
    if (!fresh && pvSeen.value && Date.now() - pvSeen.at < 5000) return pvSeen.value;
    let value = { state: 'none', dir: null, id: null };
    const f = library.readable ? await library.call('importFolder').catch(() => null) : null;
    if (f && f.dir) {
      const ours = async (dir) => {
        try {
          return JSON.parse(await fsp.readFile(path.join(dir, F.MARK), 'utf8')).id === f.id;
        } catch {
          return false;
        }
      };
      let dir = (await ours(f.dir)) ? f.dir : null;
      if (!dir) {
        const at = F.findOnVolume(f.dir, f.vol);
        if (at && at !== f.dir && (await ours(at))) {
          dir = at; // the same drive under another letter
          if (library.on) await library.call('importSetFolder', { dir, id: f.id, vol: f.vol });
        }
      }
      value = { state: dir ? 'ok' : 'gone', dir: dir || f.dir, id: f.id };
    }
    pvSeen = { at: Date.now(), value };
    return value;
  }
  const pvFor = async () => {
    const f = await folder(true);
    if (f.state === 'none') throw wrong('Choose where AllMyLife keeps your photos and videos first.', 409);
    if (f.state === 'gone') throw wrong('Your Photos and Videos folder can’t be reached. Connect its drive, then try again.', 409);
    return { dir: f.dir, id: f.id, dataDir };
  };

  // ─── what the desktop app offers ───
  const offers = new Map();
  function offer(what) {
    const token = crypto.randomBytes(24).toString('hex');
    offers.set(token, what);
    setTimeout(() => offers.delete(token), OFFER_FOR).unref();
    return token;
  }
  const offerSource = (paths) => offer({ paths: paths.map((p) => path.resolve(p)) });
  const offerFolder = (dir) => offer({ dir: path.resolve(dir) });
  const offered = (token, key) => {
    const o = typeof token === 'string' ? offers.get(token) : null;
    if (!o || !o[key]) throw wrong('Choose the folder again.', 404);
    return o[key];
  };
  /*
   * Folders and single files, joining the sources there are → { scan, keep, tick, skipped }: sources ({ root, name,
   * files }) to look at; those there already that stay as they are; folders inside one of these, which only have to be
   * ticked; single files that are in one of them.
   */
  async function sourcesOf(paths, have = []) {
    // One of these folders holds that one. By name, folder by folder upwards: thousands can be picked at once.
    const above = (set, p) => {
      for (let d = key(p); ; d = path.dirname(d)) {
        if (d !== key(p) && set.has(d)) return true;
        if (path.dirname(d) === d) return false;
      }
    };
    const holds = (set, p) => set.has(key(p)) || above(set, p);
    const dirs = new Map(); // key -> path
    const loose = new Map(); // key of a folder -> { root, files: Map }
    for (const p of paths) {
      const st = await fsp.stat(p).catch(() => null);
      if (!st) throw wrong('AllMyLife can’t open that. Is the drive plugged in?');
      if (st.isDirectory()) {
        if (!dirs.has(key(p))) dirs.set(key(p), p);
        continue;
      }
      const root = path.dirname(p);
      if (!loose.has(key(root))) loose.set(key(root), { root, files: new Map() });
      loose.get(key(root)).files.set(key(p), p);
    }
    const listed = new Set(have.filter((h) => !h.files).map((h) => key(h.root)));
    const all = [...dirs.values()].filter((d) => !above(dirs, d) && !listed.has(key(d))); // the same one again: nothing to do
    const tick = all.filter((r) => above(listed, r));
    const roots = all.filter((r) => !above(listed, r));
    const rooted = new Set(roots.map(key));
    let keep = have.filter((h) => !holds(rooted, h.root));
    const out = roots.map((root) => ({ root, files: null }));
    const skipped = [];
    for (const { root, files } of loose.values()) {
      if (holds(rooted, root)) continue;
      if (holds(listed, root)) {
        skipped.push(...files.values());
        continue;
      }
      const same = keep.find((h) => h.files && F.samePath(h.root, root)); // more files of one folder: one source
      const there = new Set(same ? same.files.map(key) : []);
      const more = [...files.values()].filter((f) => !there.has(key(f)));
      if (!more.length) continue;
      if (same) keep = keep.filter((h) => h !== same);
      out.push(same ? { ...same, files: [...same.files, ...more] } : { root, files: more });
    }
    const used = new Set(keep.map((s) => s.name.toLowerCase()));
    for (const s of out) {
      if (s.name && !used.has(s.name.toLowerCase())) {
        used.add(s.name.toLowerCase());
        continue;
      }
      const base = F.cleanPart(path.basename(s.root) || `Drive ${s.root.replace(/[^a-z0-9]/gi, '')}`);
      for (let n = 1; ; n++) {
        s.name = n > 1 ? `${base} (${n})` : base;
        if (!used.has(s.name.toLowerCase())) break;
      }
      used.add(s.name.toLowerCase());
    }
    return { scan: out, keep, tick, skipped };
  }
  async function checkSources(sources, pvDir) {
    for (const s of sources) {
      const p = F.problemWithSource(s.root, { pvDir, dataDir, files: s.files });
      if (p) throw wrong(p);
    }
  }

  // ─── the steps ───
  const free = () => {
    if (!host) throw wrong('Importing needs the AllMyLife desktop app.', 409);
    if (!library.on) throw wrong(library.refusal, 423);
    if (held) throw wrong('AllMyLife is busy with your memories folder. Try again in a moment.', 503);
    if (importing()) throw wrong('An import is under way.', 409);
    if (choosing) throw wrong('AllMyLife is still adding up what you chose. Try again in a moment.', 409);
    if (removing) throw wrong('AllMyLife is removing photos. Try again in a moment.', 409);
    if (keep.busy()) throw wrong(keep.busy(), 409);
  };
  let scans = 0; // counts them, so one that was cancelled can't come back
  let lookId = null; // which look the plan began with, the same while more joins it: the page lets go only of its own (forget)
  function take(text, sources) {
    const { side, need, docNeed, opt, mark, left, totals, missed } = JSON.parse(text);
    plan = { text, sources, side, need, docNeed, optNeed: opt.need, mark, none: !!left.length && !totals.files };
    set({ phase: 'planned', need, mark, look: lookId, ...(missed ? { problem: missed } : {}) }); // missed: what was not added
  }
  // add: what is offered joins the plan there is, on its side. Stopped or gone wrong, that plan is still there.
  // side 'doc': an import begun in Documents. look: the page's own name for a new one, so it can give it up before this answers;
  // with add, which one it means to add to.
  async function scan({ source, add = false, side = null, look: named = null }) {
    free();
    const before = job && job.phase === 'paused' ? job : null;
    if (before) throw wrong('An earlier import isn’t finished. Continue or cancel it first.', 409);
    if (add && plan && named && named !== lookId) throw wrong(CHANGED, 409);
    const paths = offered(source, 'paths');
    const had = add ? plan : null;
    if (add && !had) throw wrong('Choose what to import first.', 409);
    if (!had) lookId = /^[0-9a-f]{16}$/.test(String(named)) ? named : crypto.randomBytes(8).toString('hex');
    set({ phase: 'listing', look: lookId, ...(had ? { adding: true } : {}) });
    if (!had) plan = null;
    // problem: why nothing was added
    const back = (problem) => (had && plan === had ? set({ phase: 'planned', need: had.need, mark: had.mark, look: lookId, ...(problem ? { problem } : {}) }) : set(null));
    const mine = ++scans;
    const over = () => mine !== scans; // cancelled meanwhile (a slow drive can take long to answer)
    try {
      const next = await sourcesOf(paths, had ? had.sources : []);
      const f = await folder(true);
      await checkSources(next.scan, f.dir);
      if (over()) return;
      if (had && plan !== had) throw wrong('Choose the folder again.', 409); // its process stopped
      if (had && !next.scan.length) {
        const r = await call('choose', { tick: next.tick, files: next.skipped });
        if (over()) return;
        if (!r.changed) throw wrong(r.missed || `${paths.length > 1 ? 'Those are' : 'That is'} on the list already.`);
        return void take(r.text, had.sources);
      }
      call('plan', { sources: next.scan, photosDir: path.join(dataDir, 'photos'), pvDir: f.state === 'ok' ? f.dir : null, side: side === 'doc' ? 'doc' : null, ...(had ? { keep: next.keep.map((s) => s.name), tick: next.tick, files: next.skipped } : {}) }).then(
        (text) => over() || take(text, [...next.keep, ...next.scan]),
        (err) => {
          if (over()) return;
          if (err.name === 'AbortError') back();
          else if (had && plan === had) back(err.message);
          else set({ phase: 'error', look: lookId, message: err.message });
          rest();
        },
      );
    } catch (err) {
      if (over()) return;
      back();
      throw err;
    }
  }
  // left: every folder whose own files stay out. remove: the name of a source that leaves the list. mark: as for begin().
  async function chooseWhat({ left = null, remove = null, mark = null }) {
    free();
    if (!plan) throw wrong('Choose what to import first.', 409);
    if (left && !(Array.isArray(left) && left.every((x) => typeof x === 'string'))) throw wrong('Bad request', 400);
    if (mark && plan.mark !== mark) throw wrong(CHANGED, 409);
    const had = plan;
    const sources = had.sources.filter((s) => s.name !== remove);
    if (!sources.length || (remove !== null && sources.length === had.sources.length)) throw wrong('That folder isn’t on the list.', 409);
    choosing = true;
    try {
      const { text } = await call('choose', { left, keep: remove === null ? null : sources.map((s) => s.name) });
      if (plan !== had) throw wrong('Choose what to import first.', 409); // given up meanwhile
      take(text, sources);
    } finally {
      choosing = false;
    }
  }
  // mark: of the plan the person was looking at
  async function begin({ options = {}, anyway = false, mark = null }) {
    free();
    const same = () => {
      if (!plan) throw wrong('Choose what to import first.', 409);
      if (plan.none) throw wrong('Every folder is left out.', 409);
      if (mark && plan.mark !== mark) throw wrong(CHANGED, 409);
    };
    same();
    const now = epoch;
    const pv = await pvFor();
    same();
    await checkSources(plan.sources, pv.dir);
    const room = await F.freeOn(pv.dir);
    sameLibrary(now);
    same();
    const need = (options.optimize && plan.side !== 'doc' ? plan.optNeed : plan.need) - (options.documents === false && plan.side !== 'doc' ? plan.docNeed : 0);
    if (!anyway && room !== null && room < need) throw Object.assign(wrong('There isn’t enough room on that drive.', 507), { need, free: room });
    free(); // again: a second click meanwhile
    const id = `${Date.now().toString(36)}${crypto.randomBytes(4).toString('hex')}`;
    const agreed = plan.mark;
    plan = null;
    follow(id, call('start', { id, pv, options, mark: agreed }), 'preparing');
    return id;
  }
  async function resume({ id }) {
    free();
    if (!ID.test(String(id))) throw wrong('Bad request', 400);
    // (One import at a time, as for a new one: this one's line would take the place of the paused one's, with its Continue.)
    const other = () => {
      if (job && job.phase === 'paused' && job.id !== id) throw wrong('An earlier import isn’t finished. Continue or cancel it first.', 409);
    };
    other();
    const now = epoch;
    const pv = await pvFor();
    const imp = await library.call('importGet', { id });
    if (!imp || !['paused', 'done', 'running'].includes(imp.state)) throw wrong('That import isn’t there any more.', 404);
    // The folder or a link may have changed since it was planned.
    await checkSources(imp.sources.map((s) => ({ root: F.findOnVolume(s.path, s.volume) || s.path, files: s.loose ? [] : null })), pv.dir);
    free();
    other();
    sameLibrary(now);
    plan = null;
    follow(id, call('resume', { id, pv }), 'copying', !!imp.info.finished);
  }
  const sameLibrary = (was) => {
    if (epoch !== was) throw wrong('Another library was brought back meanwhile.', 409);
  };
  // Follows a run to its end, and says how it ended.
  // again: a finished import's failed files are tried again.
  function follow(id, run, phase, again = false) {
    const now = epoch;
    set({ id, phase, done: 0, total: 0, again });
    run.then(
      (r) => epoch === now && ended(id, r.state, r.why),
      async (err) => {
        console.error(`  Import: ${err.message}`);
        if (epoch !== now) return;
        const imp = await library.call('importGet', { id }).catch(() => null);
        if (!imp || imp.state === 'planning') {
          // The plan was never whole: forgotten, nothing was copied.
          await library.call('importDrop', { id }).catch(() => {});
          set({ phase: 'error', look: lookId, message: err.status === 409 ? err.message : 'AllMyLife couldn’t prepare the import. Nothing was copied.' });
          return rest();
        }
        const why = held ? heldFor : 'stopped';
        await library.call('importState', { id, state: 'paused', info: { why } }).catch(() => {});
        await ended(id, 'paused', why);
      },
    );
  }
  const shown = (imp, state, why) => (imp ? { id: imp.id, phase: state, why: why || null, sources: imp.sources.map((s) => s.name), again: !!imp.info.finished && imp.state !== 'done', ...summary(imp) } : null);
  async function ended(id, state, why) {
    if (job && job.phase === 'cancelling') return;
    set(shown(await library.call('importGet', { id }).catch(() => null), state, why));
    looksSoon();
    rest();
  }
  // A finished import's journal is gone (all but what failed): its files are counted from what became of them.
  // docsOut: documents that were left out. inPhotos: pictures of an import begun in Documents that are in Photos already.
  const summary = ({ counts: c, info, state }) => ({ side: (info.options || {}).side || null, docsOut: c['docs-out'], inPhotos: c.inPhotos, ...(state === 'done' || state === 'cancelled' ? { done: c.added + c.already + c.inPhotos + c.twice + c.deleted + c.sidecars, total: c.added + c.already + c.inPhotos + c.twice + c.deleted + c.sidecars + c.failed, bytes: info.bytes || 0, bytesTotal: info.bytes || 0 } : { done: c.stored, total: c.stored + c.planned, bytes: c.storedBytes, bytesTotal: c.storedBytes + c.plannedBytes, news: c.news }), added: c.added, videos: c.videos, documents: c.documents, already: c.already, twice: c.twice, damaged: c.damaged, sidecars: c.sidecars, deleted: c.deleted, waiting: c.waiting, notImported: c.not, failed: c.failed, optimized: c.optimized });
  async function pause(why = 'you') {
    if (!job || !ACTIVE.has(job.phase) || job.phase === 'cancelling') return;
    if (['prints', 'listing', 'reading', 'comparing'].includes(job.phase)) {
      if (work.running) await call('halt', why).catch(() => {});
      return;
    }
    set({ ...job, phase: 'pausing' });
    if (work.running) await call('halt', why).catch(() => {});
    for (let i = 0; job && job.phase === 'pausing' && i < 200; i++) await new Promise((r) => setTimeout(r, 25));
  }
  // adding: only the look at what was to join the plan stops; the plan stays.
  // id: the import the person was asked about; another one that began since goes on.
  // look: only a look or a plan; an import that another window started meanwhile goes on. Its id (job.look): only that one.
  async function cancel({ remove = false, adding: join = false, look = false, id: asked = null }) {
    const other = typeof look === 'string' && !!job && job.look !== look; // another window's, begun since
    if (join) {
      if (!job || !job.adding || !plan || other) return null; // it had finished: what it added is on the list
      const had = plan;
      const mine = ++scans;
      if (work.running) await call('halt', 'cancel').catch(() => {});
      // The look may have ended just before that: the plan there was is taken again.
      const r = await call('choose', { back: had.mark }).catch(() => null);
      if (mine !== scans || !job || !job.adding) return null;
      if (r && plan === had) take(r.text, had.sources);
      else (plan = null), set(null);
      return null;
    }
    if (asked && (!job || job.id !== asked)) throw wrong('That import is over already.', 409);
    if (!job || (look && job.id) || other) return null;
    if (held) throw wrong('AllMyLife is busy with your memories folder. Try again in a moment.', 503);
    if (job.phase === 'cancelling') throw wrong('The import is being cancelled.', 409);
    if (!job.id) {
      // Only a look so far: nothing was planned or copied.
      const its = job.look;
      scans++;
      if (work.running) await call('halt', 'cancel').catch(() => {});
      return forget({ look: its });
    }
    const { id } = job;
    if (job.phase === 'done') throw wrong('That import is finished.', 409);
    if (removing) throw wrong('That import is being removed.', 409);
    set({ ...job, phase: 'cancelling' });
    const now = epoch;
    try {
      const f = await folder(true);
      // A restore or a move that began meanwhile goes first; the import waits, paused.
      sameLibrary(now);
      if (held) throw wrong('AllMyLife is busy with your memories folder. Try again in a moment.', 503);
      await call('cancel', { id, pv: f.state === 'ok' ? { dir: f.dir, id: f.id, dataDir } : null });
      // (Its documents are read before the save queue has to wait for it: docsNow.)
      if (remove) await planOf(id).catch(() => {});
      sameLibrary(now);
      const out = remove ? await removeImport({ id }) : null;
      // (Only its failed files were tried again: it is a finished import once more, with those that are left.)
      const imp = remove ? null : await library.call('importGet', { id });
      sameLibrary(now);
      set(imp && imp.state === 'done' ? shown(imp, 'done') : null);
      looksSoon();
      return out;
    } catch (err) {
      const imp = await library.call('importGet', { id }).catch(() => null);
      if (epoch === now) set(imp && imp.state !== 'paused' ? null : { id, phase: 'paused', why: held ? heldFor : 'stopped' });
      throw err;
    } finally {
      rest();
    }
  }
  // look, or id of an import that is over: only that one; another window may have begun another since, also while this waits.
  async function forget({ look: its = null, id = null } = {}) {
    const [look, over] = job ? [job.look, job.id] : [];
    if ((its && look !== its) || (id && over !== id)) return null;
    if (importing() && job.id) throw wrong('An import is under way.', 409);
    plan = null;
    if (work.running) await call('forget').catch(() => {});
    if (job && job.look === look && job.id === over && job.phase !== 'paused') set(null);
    rest();
    return null;
  }

  // ─── Remove this import ───
  const namedOf = async (id) => timelineNames(await library.call('importRemoveIds', { id }));
  /*
   * A document edited since it came in stays, and it may have been edited just now. docs: those a removal would take
   * ({ id, file, stored_fp }) → { edited, unsure }: the ids of those that aren't the file the library
   * knows, and of those that can't be read to see that (another program has it, its drive is away): they stay too. Only
   * these are looked at, for it is asked in the save queue: what the question read is not read again while the file is as it
   * was (readAs). The first time each is read whole: a program can put the old time back on what it wrote, a moment after it
   * came in too. One that isn't there any more has nothing to lose.
   */
  const readAs = new Map(); // a document's id -> { was, fp }
  async function docsNow(docs) {
    const edited = [];
    const unsure = [];
    const f = docs.length ? await folder(true) : null;
    for (const x of docs) {
      const at = f.state === 'ok' ? F.within(f.dir, x.file.slice(3)) : null;
      const look = () => fsp.lstat(at);
      try {
        if (!at) throw new Error('its folder is away');
        const st = await look();
        if (!st.isFile() || (await F.linkOnTheWay(f.dir, x.file.slice(3)))) throw new Error('not its own file');
        await (await fsp.open(at, 'r')).close(); // (another program may let nobody read it, whatever its size and time say)
        const was = `${x.file} ${st.size} ${st.mtimeMs} ${st.ctimeMs} ${st.ino}`;
        let fp = (readAs.get(x.id) || {}).was === was ? readAs.get(x.id).fp : null;
        if (!fp) {
          const h = crypto.createHash('sha256');
          for await (const c of fs.createReadStream(at)) h.update(c);
          const now = await look();
          if (now.size !== st.size || now.mtimeMs !== st.mtimeMs || now.ctimeMs !== st.ctimeMs || now.ino !== st.ino) throw new Error('still changing');
          fp = h.digest('hex');
          if (Date.now() - Math.max(st.mtimeMs, st.ctimeMs) > 3000) readAs.set(x.id, { was, fp }); // (written just now, it could change again and keep its time)
        }
        if (fp !== x.stored_fp) edited.push(x.id);
      } catch (err) {
        if (err.code !== 'ENOENT' || (await folder(true)).state !== 'ok') unsure.push(x.id);
      }
    }
    return { edited, unsure };
  }
  const planOf = async (id) => {
    const used = await namedOf(id);
    const { docs } = await library.call('importRemovePlan', { id, used });
    return { id, used, ...(await docsNow(docs)) };
  };
  // What each question showed: only that goes when the answer is yes (mark), and never something that came back meanwhile.
  const asked = new Map();
  async function removal({ id }) {
    if (!ID.test(String(id))) throw wrong('Bad request', 400);
    const now = epoch;
    await keep.notice();
    const p = await library.call('importRemovePlan', await planOf(id));
    sameLibrary(now);
    const mark = crypto.randomBytes(8).toString('hex');
    asked.set(mark, { id, go: p.go, albums: p.albums });
    if (asked.size > 8) asked.delete(asked.keys().next().value);
    return { count: p.go.length, videos: p.videos, documents: p.documents, bytes: p.bytes, items: p.go, keep: p.keep, albums: p.albums.length, mark };
  }
  const removeImport = ({ id, mark = null }) => aside(id, async () => {
    const yes = mark === null ? null : asked.get(mark); // (kept here: more questions meanwhile push it out)
    if (mark !== null && !(yes && yes.id === id)) throw wrong('What this would remove may have changed meanwhile, so nothing was removed. Try again.', 409);
    const what = await planOf(id);
    if (held) throw wrong('AllMyLife is busy with your memories folder. Try again in a moment.', 503); // (it may not have seen them all)
    const out = await library.call('importRemove', { ...what, agreed: yes && yes.go, agreedAlbums: yes && yes.albums });
    asked.delete(mark);
    return out;
  });
  // Undo of that: the photos, their albums and the import itself are as they were (lib/library-import.cjs, putBack).
  const putBack = ({ id, mark }) => aside(id, () => library.call('importPutBack', { id, mark: typeof mark === 'string' ? mark : null }));
  function aside(id, fn) {
    if (!ID.test(String(id))) return Promise.reject(wrong('Bad request', 400));
    if (!library.on) return Promise.reject(wrong(library.refusal, 423));
    if (importing() && !(job.id === id && job.phase === 'cancelling')) return Promise.reject(wrong(job.id === id ? 'Cancel the import first.' : 'An import is under way.', 409));
    if (held) return Promise.reject(wrong('AllMyLife is busy with your memories folder. Try again in a moment.', 503));
    if (removing) return Promise.reject(wrong('AllMyLife is removing photos. Try again in a moment.', 409));
    // Until it is over, nothing can continue or start; a restore meanwhile puts another library here.
    removing = true;
    const now = epoch;
    // In the save queue, so what the memories hold can't change between looking and removing.
    return inQueue(async () => {
      sameLibrary(now);
      const r = await fn();
      if (job && job.id === id && job.phase !== 'cancelling' && !r.nothing) set(null);
      return r;
    }).finally(() => (removing = false));
  }

  // Emptying Recently deleted: an import could bring one of those pictures back meanwhile, so none runs or starts.
  async function alone(fn) {
    if (importing()) throw wrong('an import is under way. Pause it, or wait until it has finished', 409);
    if (removing) throw wrong('an import is being removed. Try again in a moment', 409);
    if (adding) throw wrong('a photo is being added. Try again in a moment', 409);
    if (keep.busy()) throw wrong(keep.busy().slice(0, -1), 409);
    removing = true;
    try {
      return await fn();
    } finally {
      removing = false;
    }
  }

  // ─── a picture added to a memory ───
  // Where it goes: Photos and Videos once that folder is chosen; photos/ before that, and in the browser version. A
  // document (side 'doc') needs the folder: → to 'none', with why, as a refusal has it (NO_DOC).
  let adding = 0; // under way: a move, a restore or an emptying waits for them, or refuses
  let sweptAdds = null; // half-received files of an earlier run are gone from this folder
  async function addedTo(side = null) {
    if (side === 'doc') {
      const no = await noDocs();
      return no ? { to: no.why === 'folder-away' ? 'gone' : 'none', why: no.why, message: no.message } : { to: 'folder' };
    }
    if (!host || !library.on) return { to: 'photos' };
    const { state } = await folder(true);
    return state === 'none' ? { to: 'photos' } : state === 'gone' ? { to: 'gone', message: 'your Photos and Videos folder can’t be reached. Connect its drive, then try again' } : { to: 'folder' };
  }
  const NO_DOC = {
    desktop: ['Documents are added in the AllMyLife desktop app.', 409],
    'no-folder': ['Choose where AllMyLife keeps your photos, videos and documents first.', 409],
    'folder-away': ['Your Photos and Videos folder can’t be reached. Connect its drive, then try again.', 409],
    video: ['That’s a video. Add it to the memory’s photos and videos instead.', 415],
    later: ['AllMyLife can’t show that kind of picture yet.', 415],
    'not-a-document': ['AllMyLife can’t keep that kind of file as a document.', 415],
  };
  const noDoc = (why) => Object.assign(wrong(...NO_DOC[why]), { why });
  // Why no document can be added now, or null.
  async function noDocs() {
    if (!library.on) return Object.assign(wrong(library.refusal, 423), { why: 'library' });
    if (!host) return noDoc('desktop');
    const { state } = await folder(true);
    return state === 'none' ? noDoc('no-folder') : state === 'gone' ? noDoc('folder-away') : null;
  }
  // receive(file, halted) writes the picture as it arrives and answers its fingerprint. → { item, known }: known, the
  // library has that very file already, and nothing was kept twice. elsewhere: 'photos' or 'documents', when that one is
  // on the other side than it was added to: it stays there, and the page asks.
  // zone: the number in the mark its file has from the internet (lib/webmark.cjs), when the page could ask.
  async function addPicture({ name, modified, side = null, zone = null, receive }) {
    const no = side === 'doc' ? await noDocs() : null;
    if (no) throw no;
    if (!host || !library.on) throw wrong('The library can’t take it.', 409);
    if (held) throw wrong('AllMyLife is busy with your memories folder. Try again in a moment.', 503);
    if (removing) throw wrong('AllMyLife is removing photos. Try again in a moment.', 409);
    while (still) await still;
    const now = epoch;
    adding++;
    try {
      const pv = await pvFor();
      const dir = `${F.HOME}/adding`;
      const tmp = `${dir}/${crypto.randomBytes(12).toString('hex')}${F.TMP_END}`;
      const at = F.within(pv.dir, tmp);
      if (await F.linkOnTheWay(pv.dir, tmp)) throw wrong('its folder in Photos and Videos is a link to another place', 409);
      if (sweptAdds !== pv.dir) {
        for (const n of await fsp.readdir(path.dirname(at)).catch(() => [])) if (/^[0-9a-f]{24}\./.test(n) && n.endsWith(F.TMP_END)) await fsp.rm(path.join(path.dirname(at), n), { force: true }).catch(() => {});
        sweptAdds = pv.dir;
      }
      try {
        await fsp.mkdir(path.dirname(at), { recursive: true });
        const print = await receive(at, () => held);
        if (held) throw wrong('AllMyLife is busy with your memories folder. Try again in a moment.', 503);
        sameLibrary(now);
        const r = await call('add', { pv, photosDir: path.join(dataDir, 'photos'), tmp, name, print, modified, side, zone });
        if (r.no) throw noDoc(r.no);
        return { ...(r.elsewhere ? { elsewhere: r.elsewhere } : {}), item: forMemory(await library.call('importAddedGet', { id: r.id })), known: r.known };
      } finally {
        await fsp.rm(at, { force: true }).catch(() => {});
      }
    } finally {
      adding--;
      rest();
    }
  }
  const forMemory = ({ src_path, src_volume, src_size, src_mtime, src_fp, stored_fp, quick_key, meta_ref, last_by, rev, opt, was, ...item }) => item;
  // The small picture the page made of it (a photo's, or a video's still), for one that has none.
  async function addSmall({ id, jpeg }) {
    const now = epoch;
    const it = library.on && /^[A-Za-z0-9]{6,40}$/.test(id) ? await library.call('importAddedGet', { id }) : null;
    const col = it && it.kind === 'video' ? 'poster' : 'thumb';
    if (!it || !String(it.file).startsWith('pv/') || it[col]) throw wrong('Not found', 404);
    const file = await writeSmall(id, jpeg, now);
    await library.call('importSmall', { id, col, file });
    return { file };
  }

  // ─── choosing the folder ───
  async function lookAt(dir) {
    const now = await folder(true);
    const info = await library.call('info');
    const target = F.resolveTarget(dir);
    let problem = F.problemWith(target, { dataDir, appDirs: (host && host.appDirs) || [], libraryId: info.libraryId, pvId: now.id });
    const mark = F.readMark(target);
    const same = !!mark && mark.id === now.id;
    if (!problem && !same && now.state !== 'none' && !(now.state === 'ok' && F.samePath(now.dir, target)) && (await library.call('importFolderUsed'))) problem = `AllMyLife already keeps your photos and videos in ${now.dir}. ${now.state === 'gone' ? 'Connect its drive, or find the folder in Settings.' : 'You can move them in Settings.'}`;
    if (!problem && plan) for (const s of plan.sources) problem = problem || F.problemWithSource(s.root, { pvDir: target, dataDir, files: s.files });
    return { dir: target, free: await F.freeOn(target), cloud: await F.cloudOf(target), problem, mark };
  }
  const suggested = () => F.suggest({ pictures: host && host.pictures ? host.pictures() : undefined });
  const picked = async (q) => (q.suggested ? (await suggested()).dir : offered(q.folder, 'dir'));
  async function choose(q) {
    free();
    const t = await lookAt(await picked(q));
    if (t.problem) throw wrong(t.problem);
    const { libraryId } = await library.call('info');
    const id = t.mark ? t.mark.id : crypto.randomBytes(12).toString('hex');
    try {
      await fsp.mkdir(t.dir, { recursive: true });
      F.writeMark(t.dir, { id, libraryId });
    } catch (err) {
      throw wrong(err.code === 'ENOSPC' ? 'That drive is full.' : 'AllMyLife can’t save in that folder. Pick another one.');
    }
    await library.call('importSetFolder', { dir: t.dir, id, vol: F.volumeOf(t.dir) });
    return folderInfo();
  }
  async function folderInfo() {
    const f = await folder(true);
    if (f.state !== 'none') return { state: f.state, dir: f.dir, free: f.state === 'ok' ? await F.freeOn(f.dir) : null, cloud: f.state === 'ok' ? await F.cloudOf(f.dir) : null };
    const s = await suggested();
    return { state: 'none', suggested: { dir: s.dir, free: await F.freeOn(s.dir), avoided: s.avoided } };
  }

  // ─── small pictures ───
  // was: the library it was asked for (epoch). Another one since: it is written nowhere (late).
  async function writeSmall(id, jpeg, was) {
    while (still) await still;
    writing++;
    try {
      const rel = `${F.HOME}/thumbs/${id.slice(-2)}/${id}.jpg`;
      const at = path.join((await pvFor()).dir, ...rel.split('/'));
      const same = () => {
        if (late(was)) throw wrong('AllMyLife is busy with your memories folder. Try again in a moment.', 503);
      };
      same();
      await fsp.mkdir(path.dirname(at), { recursive: true });
      const tmp = `${at}.${crypto.randomBytes(4).toString('hex')}.tmp`;
      try {
        await fsp.writeFile(tmp, jpeg);
        same();
        await fsp.rename(tmp, at);
      } catch (err) {
        await fsp.rm(tmp, { force: true }).catch(() => {});
        throw err;
      }
      return `pv/${rel}`;
    } finally {
      writing--;
    }
  }
  // A restore doesn't wait for ever for a file that is still being looked at (hold), and the library it brings back can have
  // the same item with its own small picture: what comes after that is written nowhere.
  const late = (was) => held || epoch !== was;
  // Has the hidden window look at one file: does it show or play here, how big is it, and a small picture of it.
  // now: the library it is asked for; a restore can have come since the asking began.
  async function look({ id, kind, file, audio }, now = epoch) {
    if (!host || !host.look) return null;
    const f = await folder();
    if (f.state !== 'ok') return null;
    let r;
    try {
      r = await host.look({ id, kind, file, audio: !!audio });
    } catch {
      return null; // not known; looked at again another time
    }
    if (!r || r.shows == null || late(now)) return null;
    const out = { shows: r.shows, why: r.why, w: r.w || null, h: r.h || null, secs: r.secs || null };
    if (r.jpeg && r.jpeg.length) {
      try {
        out[kind === 'video' ? 'poster' : 'thumb'] = await writeSmall(id, r.jpeg, now);
      } catch {
        return null;
      }
    }
    return out;
  }
  // What a document says that the import couldn't read, or not in time: → for docSeen (lib/library-import.cjs), or null when
  // it couldn't be told now. A PDF is read in the hidden window: pdf.js knows every kind of them, and one made to do harm
  // meets a closed window there, and never the import. Of an Office file: its pages, and the picture some programs put in it.
  const PDF_MOST = 1024 ** 3; // as in the page's viewer (TOO_BIG in public/docpages.js): pdf.js sets aside the whole file's size in memory
  async function readDoc({ id, format, file, size }, now) {
    if (format === 'pdf') {
      if (size > PDF_MOST) return { pages: null, thumb: null }; // (done: it has no picture)
      const r = host.look && (await host.look({ id, kind: 'pdf', file }));
      if (!r || r.shows == null || late(now)) return null;
      return { pages: r.pages || null, made: docs.pdfDate(r.made), thumb: r.jpeg && r.jpeg.length ? await writeSmall(id, r.jpeg, now) : null };
    }
    // (In a process of its own, as when the page opens it: a workbook can take long, and the server saves the memories too.)
    // One that ended the process gets two more chances now, for that can have had another cause; then it is done, or it would
    // end it again at every start.
    let said;
    for (let i = 0; i < 3 && (!said || said.ended); i++) {
      said = await officeLater.look(file, format, undefined, true);
      if (said.late || late(now)) return null;
    }
    const r = said.thumb && host.look ? await host.look({ id, kind: 'picture', bytes: Buffer.from(said.thumb.data), type: said.thumb.type }) : null;
    if (late(now)) return null;
    return { pages: said.pages || null, thumb: r && r.jpeg && r.jpeg.length ? await writeSmall(id, r.jpeg, now) : null };
  }
  async function docLooks() {
    const now = epoch;
    for (let after = ''; !held; ) {
      const f = await folder();
      if (f.state !== 'ok') return;
      const list = await library.call('importDocLooksTodo', { after, limit: 24 });
      if (!list.length) return;
      after = list[list.length - 1].id;
      for (const x of list) {
        const as = `${x.id} ${x.edited_at}`; // (edited since: another chance)
        if (held) return;
        if (tried.has(as)) continue;
        const its = await F.stored(f.dir, x.file.slice(3));
        const r = its && (await readDoc({ ...x, file: its.at, size: its.st.size }, now).catch(() => null));
        if (epoch !== now) return void (more = true); // another library since: it begins again
        if (r) await library.call('importDocSeen', { id: x.id, fp: x.stored_fp, ...r });
        else if (!held) tried.add(as);
      }
    }
  }
  let looking = null;
  let more = false;
  const tried = new Set(); // no answer in this run (a file that took too long): not asked again until the next start
  function looksSoon() {
    more = true;
    if (looking || held || !host || !library.on) return;
    looking = looks().catch((err) => console.error(`  Small pictures: ${err.message}`)).finally(() => {
      looking = null;
      if (more && !held) setTimeout(looksSoon, 1000).unref();
    });
  }
  async function looks() {
    const now = epoch;
    while (more && !held) {
      more = false;
      for (let after = ''; !held && host.look; ) {
        const f = await folder();
        if (f.state !== 'ok') return;
        const list = await library.call('importLooksTodo', { after, limit: 24 });
        if (!list.length) break;
        after = list[list.length - 1].id;
        const todo = list.filter((x) => !tried.has(x.id));
        const rows = [];
        await Promise.all([0, 1].map(async () => {
          for (let x; !held && (x = todo.shift()); ) {
            const its = await F.stored(f.dir, x.file.slice(3));
            const r = its && (await look({ id: x.id, kind: x.kind, file: its.at }, now));
            if (epoch !== now) return;
            if (r) rows.push({ id: x.id, ...r });
            else if (!held) tried.add(x.id);
          }
        }));
        if (epoch !== now) return void (more = true);
        if (rows.length) await library.call('importSeen', { rows });
        // One that can't be shown: the line that says what came in says so too.
        if (rows.some((r) => !r.shows) && job && job.phase === 'done') {
          const imp = await library.call('importGet', { id: job.id });
          if (imp && job && job.phase === 'done' && job.id === imp.id) job = { ...job, ...summary(imp) };
        }
      }
      await docLooks();
    }
  }

  // ─── one document, for the page (GET and POST /api/library/doc/<id>/…) and to open it ───
  // → { it, file }: the item, and its file as it is on the disk. Else an error with why: 'missing', 'away' (its drive), or
  // 'unreachable' (Windows or the library didn't say).
  async function docFile(id) {
    const gone = (why) => Object.assign(wrong(why === 'away' ? 'The drive with this file isn’t connected.' : 'This file isn’t there any more.', 404), { why });
    // Not known just now is not "gone": the person would look for a file that is where it was.
    const unknown = () => Object.assign(wrong('This document can’t be reached just now.', 503), { why: 'unreachable' });
    if (!library.readable) throw unknown();
    const it = await library.call('importAddedGet', { id }).catch((err) => { if (err.status === 400) return null; throw unknown(); });
    if (!it || it.state === 'gone' || !it.file || !(isDoc(it) || it.kind === 'photo')) throw gone('missing');
    const own = it.file.startsWith('pv/');
    const f = own ? await folder(true) : null;
    if (own && f.state !== 'ok') throw gone('away');
    const [root, rel] = own ? [f.dir, it.file.slice(3)] : [dataDir, it.file];
    const its = await F.stored(root, rel);
    if (!its) {
      if (own && (await folder(true)).state !== 'ok') throw gone('away');
      const at = F.within(root, rel);
      const no = at && (await fsp.lstat(at).then(() => null, (err) => err.code));
      throw no && !['ENOENT', 'ENOTDIR'].includes(no) ? unknown() : gone('missing');
    }
    return { it, file: its.at };
  }
  // An Office file is read in the process for them: a workbook can take long, and the server saves the memories too.
  async function docLook(id, signal) {
    const { it, file } = await docFile(id);
    const out = { id: it.id, edited_at: it.edited_at, format: it.format || null, type: 'none' };
    if (it.kind !== 'document' || it.format === 'pdf') return out;
    try {
      if (it.format === 'txt') return { ...out, type: 'text', ...(({ text, rtl, more }) => ({ text, rtl, more: !!more }))(await docs.readText(file)) };
      const said = await office.look(file, it.format, signal);
      const pages = said.pages || it.pages;
      return { ...out, ...(said.view ? { type: 'view', view: said.view, more: !!said.view.more } : {}), ...(pages ? { pages } : {}), ...(said.locked ? { locked: true } : {}), ...(said.damaged ? { damaged: true } : {}) };
    } catch (err) {
      if (err.name === 'AbortError') throw err;
      if (err.code === 'ENOENT') await docFile(id); // (it went meanwhile: says so)
      throw Object.assign(wrong('This file can’t be read just now. Another program may be using it.', 503), { why: 'busy' });
    }
  }
  // The pages of a Word or PowerPoint file, close to how they look (lib/office.cjs): { problem } or { tag, json }.
  // part: one picture in it, for the page that has the view with this tag.
  async function docView(id, signal, { tag, part } = {}) {
    const { it, file } = await docFile(id);
    if (it.kind !== 'document' || !['docx', 'pptx', 'doc', 'ppt'].includes(it.format)) throw wrong('Not a Word or PowerPoint file', 415);
    try {
      return await (part === undefined ? office.view(file, signal) : office.picture(file, tag, part, signal));
    } catch (err) {
      if (err.name === 'AbortError') throw err;
      if (err.code === 'ENOENT') await docFile(id); // (it went meanwhile: says so)
      throw Object.assign(wrong('This file can’t be read just now. Another program may be using it.', 503), { why: 'busy' });
    }
  }
  async function docPages(id, { pages, edited_at: at = null }) {
    if (!Number.isInteger(pages) || pages < 1 || pages > 100000 || !(at === null || typeof at === 'string')) throw wrong('Bad request', 400);
    if (!library.on) throw wrong(library.refusal, 423);
    const r = await library.call('docPages', { id, pages, edited_at: at });
    if (!r) throw Object.assign(wrong('The document was changed since.', 409), { why: 'edited' });
    return r;
  }
  // The file to hand to its own program: only a document or a picture, by what is in it now and by its ending. Windows goes by the ending
  // alone, so one that fits what the file is can never start a program.
  const PICTURE = { jpeg: ['.jpg', '.jpeg', '.jpe', '.jfif'], png: ['.png'], gif: ['.gif'], webp: ['.webp'], avif: ['.avif'], bmp: ['.bmp'], ico: ['.ico'], jxl: ['.jxl'] };
  async function docToOpen(id) {
    const { file } = await docFile(id);
    const no = Object.assign(wrong('AllMyLife only opens documents and pictures.', 415), { why: 'not-a-document' });
    let is;
    const fh = await fsp.open(file, 'r').catch(() => { throw Object.assign(wrong('This file can’t be read just now. Another program may be using it.', 503), { why: 'busy' }); });
    try {
      const { size } = await fh.stat();
      const b = Buffer.alloc(Math.min(size, 128 * 1024));
      const { bytesRead } = await fh.read(b, 0, b.length, 0);
      is = await whatIs(fh, { size, head: b.subarray(0, bytesRead), file, name: path.basename(file), side: 'doc' });
    } finally {
      await fh.close().catch(() => {});
    }
    const ends = is.status !== 'import' ? null : is.rec.kind === 'document' ? docs.ENDINGS[is.rec.format] : PICTURE[is.rec.format];
    if (!ends || !ends.includes(path.extname(file).toLowerCase())) throw no;
    return file;
  }

  // ─── the hidden window's page, and the one file each look may read ───
  const page = crypto.randomBytes(24).toString('hex');
  const grants = new Map();
  const grant = (file) => {
    const token = crypto.randomBytes(24).toString('hex');
    grants.set(token, file);
    return { url: `/looks/${page}/file/${token}`, end: () => grants.delete(token) };
  };

  // ─── answering ───
  async function status() {
    if (!host || !library.on) return { available: !!host, state: library.state, job: null };
    // Only what is being worked on: not those that wait for the next start, nor any while the folder is away.
    const looksLeft = host.look && (await folder()).state === 'ok' ? await library.call('importLooksLeft', { tried: [...tried] }) : 0;
    return { available: true, state: 'on', job, looksLeft };
  }
  const forPage = (i) => ({ id: i.id, created: i.created, finished: i.info.finished || null, state: i.state, why: i.info.why || null, sources: i.sources.map((s) => s.name), loose: i.sources.some((s) => s.loose), folder: i.info.folder || null, counts: summary(i) });
  const GET = {
    '/import': status,
    '/import/files': (q) => library.call('importFiles', { id: q.get('id') || '', what: q.get('what') || '' }),
    '/import/removal': (q) => removal({ id: q.get('id') || '' }),
    '/imports': async () => (await library.call('importList')).map(forPage),
    '/folder': folderInfo,
    ...keep.GET,
  };
  const POST = {
    '/import/scan': scan,
    '/import/choose': chooseWhat,
    '/import/start': async (q) => ({ id: await begin(q) }),
    '/import/pause': () => pause('you'),
    '/import/continue': resume,
    '/import/cancel': cancel,
    '/import/forget': forget,
    '/import/remove': removeImport,
    '/import/putback': putBack,
    '/folder/look': async (q) => {
      const { mark, ...t } = await lookAt(await picked(q));
      return t;
    },
    '/folder': choose,
    ...keep.POST,
  };
  const owns = (rest) => Object.hasOwn(GET, rest) || Object.hasOwn(POST, rest) || rest === '/import/plan';
  // → { json } or { text } (JSON as it is); throws { status, message }.
  async function answer(method, rest, query, body) {
    if (rest === '/import/plan' && method === 'GET') {
      if (!plan) throw wrong('Nothing has been looked at yet.', 404);
      return { text: plan.text };
    }
    if (method === 'GET' && Object.hasOwn(GET, rest)) return { json: (await GET[rest](query)) ?? null };
    if (method !== 'POST' || !Object.hasOwn(POST, rest)) throw wrong('Method not allowed', 405);
    const out = await POST[rest](body || {});
    return { json: out ?? (await status()) };
  }

  // The file behind /pv/<path>, or an error with its status. Only what is really inside Photos and Videos, and
  // of AllMyLife's own folder there only the small pictures.
  async function pvFile(pathname) {
    let parts;
    try {
      parts = pathname.split('/').map(decodeURIComponent);
    } catch {
      throw wrong('Bad request', 400);
    }
    // eslint-disable-next-line no-control-regex
    if (!parts.length || parts.some((p) => !p || p === '.' || p === '..' || /[\\/:*?"<>|\u0000-\u001f]|[. ]$/.test(p))) throw wrong('Not found', 404);
    const small = /^thumbs\/[a-z0-9]{2}\/[A-Za-z0-9]{6,40}\.jpg$/.test(parts.slice(1).join('/'));
    if (parts[0].toLowerCase() === F.HOME && !small) throw wrong('Not found', 404);
    const f = await folder();
    if (f.state === 'none') throw wrong('Not found', 404);
    if (f.state === 'gone') throw wrong('The Photos and Videos folder can’t be reached', 503);
    let file = path.join(f.dir, ...parts);
    let real;
    // Optimized since the page read the library: the file it asks for has another name now.
    const renamed = async () => {
      if (small) throw wrong('Not found', 404);
      for (const x of await keep.namesOf(`pv/${parts.join('/')}`)) {
        const at = x.startsWith('pv/') && F.within(f.dir, x.slice(3));
        const its = at && (await fsp.realpath(at).catch(() => null));
        if (its) return (file = at), its;
      }
      throw wrong('Not found', 404);
    };
    try {
      real = await fsp.realpath(file).catch(renamed);
    } catch {
      pvSeen.at = 0; // is the folder itself still there?
      if ((await folder()).state === 'gone') throw wrong('The Photos and Videos folder can’t be reached', 503);
      throw wrong('Not found', 404);
    }
    if (!F.inside(real, await fsp.realpath(f.dir))) throw wrong('Not found', 404);
    const type = TYPES[path.extname(file).toLowerCase()];
    // (A document can be edited at any moment: asked for anew each time. Its small picture is asked for with ?v=<edited_at>.)
    return { file: real, headers: { 'Content-Type': type || 'application/octet-stream', 'Cache-Control': small ? 'private, max-age=31536000, immutable' : type ? 'private, max-age=3600' : 'no-cache', ...(type ? {} : { 'Content-Security-Policy': 'sandbox' }) } };
  }
  // /looks/<page>/<what>: the hidden window's own page, its scripts, and the granted files.
  const CLOSED = "default-src 'none'; script-src 'self'; connect-src 'self'; img-src 'self' blob:; media-src 'self'";
  function looksFile(rest) {
    const [key, what, token, ...deeper] = rest.split('/');
    if (key !== page || !host || !host.looksDir) return null;
    if (what === 'thumbs.html') return { file: path.join(host.looksDir, 'thumbs.html'), headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': CLOSED } };
    // pdf.js, its worker, letters and decoders.
    if (what === 'pdfjs') {
      const name = [token, ...deeper].join('/');
      if (!/^((cmaps|decoders|fonts)\/)?[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(name)) return null;
      return { file: path.join(PDFJS, name), headers: { 'Content-Type': /\.m?js$/.test(name) ? 'text/javascript; charset=utf-8' : 'application/octet-stream', 'Cache-Control': 'no-store', 'Content-Security-Policy': CLOSED } };
    }
    if (what === 'thumbs.js') return { file: path.join(host.looksDir, 'thumbs.js'), headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' } };
    const file = what === 'file' ? grants.get(token) : null;
    return file ? { file, headers: { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' } } : null;
  }

  // ─── with the rest of the app ───
  // At start, and after a restored library took the old one's place: an import a stop interrupted shows as paused.
  async function open() {
    pvSeen = { at: 0, value: null };
    tried.clear();
    asked.clear(); // a yes from before is about the other library
    epoch++;
    held = false;
    set(null);
    await keep.open();
    if (!library.on) return;
    const imp = await library.call('importOpen').catch((err) => console.error(`  Import: ${err.message}`));
    if (imp && host) set({ id: imp.id, phase: 'paused', why: imp.info.why || 'closed', sources: imp.sources.map((s) => s.name), again: !!imp.info.finished && imp.state !== 'done', ...summary(imp) });
    looksSoon();
  }
  // Moving the memories, restoring, closing: the import stops between files and nothing new starts.
  // One that doesn't stop in time (a drive that no longer answers) is stopped dead: the journal is made for that.
  function hold(why) {
    held = true;
    heldFor = why;
    holding = (async () => {
      const wait = async (busy, ms) => {
        for (const until = Date.now() + ms; busy() && Date.now() < until; ) await new Promise((r) => setTimeout(r, 25));
      };
      const active = () => adding > 0 || (importing() && !(removing && job.phase === 'cancelling')); // (its removal waits in the save queue, behind the restore)
      pause(why).catch(() => {});
      const keeping = keep.hold(why);
      await wait(active, STOPS_WITHIN);
      if (active()) {
        work.stop();
        await wait(active, 5000);
      }
      await keeping;
      await wait(() => looking, 10000);
    })();
    return holding;
  }
  // The move or the restore didn't happen: an import it paused goes on by itself.
  async function letGo() {
    const mine = holding;
    await mine;
    if (holding !== mine) return; // held again meanwhile
    held = false;
    keep.letGo();
    if (job && job.phase === 'paused' && ['moving', 'restore'].includes(job.why)) resume({ id: job.id }).catch(() => {});
    looksSoon();
  }
  async function close() {
    await hold('closed');
    work.stop();
    office.stop();
    officeLater.stop();
    keep.close();
  }
  return {
    setHost: (h) => (host = h), open, hold, letGo, close, offerSource, offerFolder, grant, page: () => `/looks/${page}/thumbs.html`,
    owns, answer, nowOf: (file) => library.call('optimizeNow', { file }), pvFile, looksFile, docLook, docView, docPages, docToOpen, looksSoon, alone, addedTo, addPicture, addSmall, idle: () => !adding && !importing() && !keep.active() && !looking, notice: keep.notice, mirrorDir: keep.mirrorDir, backupPlace: keep.backupPlace, makePlace: keep.makePlace, folder, look, status,
  };
}

module.exports = { createImports };
