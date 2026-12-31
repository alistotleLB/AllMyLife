/* AllMyLife: importing photos, videos and documents, for the import drawer (window.LLLibImport; importdrawer.js). No screens here: every
 * call asks the server (lib/imports.cjs), and the desktop app opens Windows' own pickers and reads what is
 * dropped. All calls answer a Promise; one refused throws an Error whose message can be shown as it is.
 *
 *   available()                    → true in the desktop app with the library on
 *   pickFolder(side) pickFiles(side)   → { token, names, count } or null (nothing picked). side 'doc': Windows' picker begins in Documents
 *   dropped(dataTransfer.files)    → the same, for files and folders dropped on the window (call it in the drop event)
 *   scan(token, { add, side })     starts the look, for Documents with side 'doc'; watch() tells when job.phase is 'planned'; then plan() → the summary.
 *                                  add: it joins what is planned already. job.adding is set meanwhile; stopAdding() stops
 *                                  only that. job.mark is the plan's; another one: ask for plan() again. job.problem:
 *                                  why nothing was added
 *   choose({ left, remove, mark }) → plan(): left, every folder whose own files stay out (plan.left; paths as in
 *                                  plan.albums); remove, the name of a source that leaves the list
 *   folder()                       → { state: 'none', suggested: { dir, free, avoided } } | { state: 'ok' | 'gone', dir, free, cloud }
 *   pickTarget()                   → { token, dir, free, cloud, problem } or null; useFolder(token), or useFolder() for the suggestion
 *   lookAt(token)                  the same place looked at again (room was made)
 *   start({ optimize, albums, timeline, uncertain, nameDates, documents }, { anyway, mark })   (an Error with .need and .free when there isn't
 *                                  enough room). optimize: JPEG photos are stored smaller; what plan.opt says: { can, photos,
 *                                  bytes, about: what is left of those bytes, need: the room needed then, instead of plan.need }
 *   pause() resume(id) cancel({ remove, look, id }) forget()   look: a look or a plan only, never an import; its id (job.look): only that one
 *   imports() files(id, 'waiting' | 'not' | 'already' | 'deleted' | 'failed' | 'inphotos' | 'documents': those left out) removal(id) → { count, …, mark } remove(id, mark)
 *   watch(fn)                      fn({ available, job, looksLeft }) now and on every change; → a function that stops it
 *   url(file)                      the address of an item's file, thumb or poster ('photos/…' or 'pv/…')
 *
 * job: null, or { phase, id, why, … }. phase: 'prints' { done } (once: the pictures already here) | 'listing'
 * { folders, files } | 'reading' { done, total } | 'comparing' { done, total } (whole files that look the same) | 'planned' { need } | 'preparing' | 'copying' { done, total, bytes,
 * bytesTotal, secondsLeft, failed } | 'pausing' | 'cancelling' | 'paused' | 'done' { added, already, deleted, waiting,
 * notImported, failed, optimized: { photos, was, now, kept } } | 'error' { message }. again: a finished import's failed files are being tried again. why, when paused: 'you' | 'closed' | 'source-gone' | 'dest-gone' |
 * 'disk-full' | 'dest-error' | 'moving' | 'restore' | 'stopped'. Try the failed files again: resume(id). */
(function () {
  'use strict';
  const desk = () => (window.allmylifeDesktop && window.allmylifeDesktop.imports) || null;
  async function ask(method, path, body) {
    const r = await fetch(`api/library${path}`, method === 'GET' ? { cache: 'no-store' } : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
    const text = await r.text();
    let out = null;
    try {
      out = JSON.parse(text);
    } catch {
      /* a plain message */
    }
    if (r.ok) return out;
    throw Object.assign(new Error((out && out.error) || text || 'AllMyLife didn’t answer.'), { status: r.status }, out && out.need ? { need: out.need, free: out.free } : null);
  }
  const post = (path, body) => ask('POST', path, body);
  const q = (o) => `?${new URLSearchParams(o)}`;
  const picked = async (p) => {
    const r = await p;
    if (r && r.error) throw new Error(r.error);
    return r && r.token ? r : null;
  };
  const status = () => ask('GET', '/import');

  // One poll for everyone watching: quick while something is happening, slow otherwise.
  const watchers = new Set();
  let timer = null;
  let last = '';
  const QUIET = new Set(['planned', 'paused', 'done', 'error']);
  async function look() {
    clearTimeout(timer);
    timer = null;
    let s = null;
    try {
      s = await status();
    } catch {
      /* the next one asks again */
    }
    if (!watchers.size) return;
    const text = JSON.stringify(s);
    if (s && text !== last) {
      last = text;
      for (const fn of watchers) fn(s);
    }
    clearTimeout(timer);
    timer = setTimeout(look, s && s.job && !QUIET.has(s.job.phase) ? 400 : 3000);
  }
  // After a call that changes what the job is, those watching hear at once.
  const then = (p) => p.then((v) => {
    last = ''; // also when the answer is the one they had: a retry can end as it began
    if (watchers.size) look();
    return v;
  });
  function watch(fn) {
    watchers.add(fn);
    last = '';
    look();
    return () => {
      watchers.delete(fn);
      if (!watchers.size) clearTimeout(timer);
    };
  }

  // The same words for sizes, counts and time wherever this work shows (importdrawer.js, keep.js).
  const GB = 1024 ** 3;
  const MB = 1024 ** 2;
  const num = (n) => Math.round(Number(n) || 0).toLocaleString('en-GB');
  const pl = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;
  const inGB = (b) => (b >= 100 * GB ? num(b / GB) : (b / GB).toFixed(1));
  const size = (b) => (b >= 1000 * GB ? `${(b / 1024 / GB).toFixed(1)} TB` : b >= GB ? `${inGB(b)} GB` : b >= MB ? `${num(b / MB)} MB` : b > 0 ? 'under 1 MB' : '0 MB');
  // "48.1 of 82.8 GB": one unit for both.
  const sizeOf = (a, b) => (b >= GB ? `${inGB(a)} of ${inGB(b)} GB` : b >= MB ? `${num(a / MB)} of ${size(b)}` : size(b));
  const and = (list) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}` : list[0] || '');
  const what = (photos, videos, docs = 0) => and([photos ? pl(photos, 'photo', 'photos') : '', videos ? pl(videos, 'video', 'videos') : '', docs ? pl(docs, 'document', 'documents') : ''].filter(Boolean));
  function timeLeft(s) {
    if (s == null) return '';
    if (s < 50) return 'under a minute left';
    const m = Math.max(1, Math.round(s / 60));
    if (m < 58) return `about ${m < 10 ? m : Math.round(m / 5) * 5} min left`;
    const tens = Math.round(m / 10);
    return `about ${Math.floor(tens / 6)} h${tens % 6 ? ` ${(tens % 6) * 10} min` : ''} left`;
  }

  // A folder picked for `what` ('move' | 'mirror' | 'backup' | 'find'), or null.
  const pickDir = async (what) => {
    const r = await picked(desk().pick(what));
    return r && r.token;
  };
  // Looking after Photos and Videos (lib/keep.cjs; the screens are keep.js's). Every call answers its status.
  const keep = {
    status: (compare) => ask('GET', `/keep${compare ? `?compare=${compare}` : ''}`), // compare: '1', 'fresh' to look at the backup again, 'now' even if it just did
    list: (of) => ask('GET', `/keep/list?of=${of}`).then((r) => r.names), // all the files a job's result names
    pick: pickDir,
    show: () => desk().showFolder(),
    look: (what, folder) => post('/keep/look', folder ? { what, folder } : { what, suggested: true }),
    bringLook: (backup) => post('/keep/bring/look', backup ? { backup } : {}),
    move: (folder) => post('/keep/move', { folder }),
    bring: ({ backup, folder }) => post('/keep/bring', { ...(backup ? { backup } : {}), ...(folder ? { folder } : { suggested: true }) }),
    old: (id, remove) => post('/keep/old', { id, remove }), // id: of the folder the person was shown
    cancel: (id) => post('/keep/cancel', { id }),
    mirror: (folder) => post('/keep/mirror', { folder }),
    mirrorTrim: ({ id, dir }, key) => post('/keep/mirror/trim', { id, dir, key }), // the backup and the photos the person was shown
    find: (folder) => post('/keep/find', { folder }),
    optimize: (shown) => post('/keep/optimize', shown), // { photos, anyway }: what the person was shown
    goOn: (q) => post('/keep/continue', q), // { anyway: true }: told what the backup doesn't have
    seen: (n) => post('/keep/seen', { n }), // n: the job whose end was shown
  };
  for (const [name, at] of [['mirrorRun', 'mirror/run'], ['mirrorForget', 'mirror/forget'], ['check', 'check'], ['optimizeEnd', 'optimize/end'], ['stop', 'stop']]) keep[name] = () => post(`/keep/${at}`);

  window.LLLibImport = {
    words: { num, pl, and, inGB, size, sizeOf, what, timeLeft },
    keep,
    available: async () => !!desk() && (await status()).available === true && (await status()).state === 'on',
    pickFolder: (side) => picked(desk().pick(side === 'doc' ? 'docfolder' : 'folder')),
    pickFiles: (side) => picked(desk().pick(side === 'doc' ? 'docfiles' : 'files')),
    dropped: (files) => picked(desk().dropped([...files])),
    scan: (token, { add = false, side = null, look } = {}) => then(post('/import/scan', { source: token, add, side, look })), // look: what a new one is to be called (job.look)
    stopAdding: (look) => then(post('/import/cancel', { adding: true, look })),
    choose: (what) => post('/import/choose', what).then(() => ask('GET', '/import/plan')),
    plan: () => ask('GET', '/import/plan'),
    folder: () => ask('GET', '/folder'),
    async pickTarget() {
      const r = await picked(desk().pick('target'));
      return r && { token: r.token, ...(await post('/folder/look', { folder: r.token })) };
    },
    lookAt: (token) => post('/folder/look', { folder: token }),
    useFolder: (token) => post('/folder', token ? { folder: token } : { suggested: true }),
    start: (options, { anyway = false, mark = null } = {}) => then(post('/import/start', { options, anyway, mark })),
    pause: () => then(post('/import/pause')),
    resume: (id) => then(post('/import/continue', { id })),
    cancel: ({ remove = false, look = false, id } = {}) => then(post('/import/cancel', { remove, look, id })),
    forget: ({ look, id } = {}) => then(post('/import/forget', { look, id })), // only that one (job.look, or the id of an import that is over)
    imports: () => ask('GET', '/imports'),
    files: (id, what) => ask('GET', `/import/files${q({ id, what })}`),
    removal: (id) => ask('GET', `/import/removal${q({ id })}`),
    remove: (id, mark) => then(post('/import/remove', { id, mark })), // mark: what the question showed (removal's), and only that goes
    putBack: (id, mark) => then(post('/import/putback', { id, mark })), // Undo of that (mark: which removal, from its answer)
    status,
    watch,
    url: (file) => String(file).split('/').map(encodeURIComponent).join('/'),
    // open({ side }): the import drawer (importdrawer.js), in the desktop app only. side 'doc': for Documents.
  };
})();
