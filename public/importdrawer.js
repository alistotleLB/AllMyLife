/* AllMyLife: bringing in photos, videos and documents (window.LLImportDrawer; LLLibImport.open({ side }) opens it).
 *
 * Direction A of docs/mockups/photo-library-import: a drawer under the timeline in the social import's look.
 *   Scan    choose or drop a folder or files; earlier imports, with what each brought and Remove this import
 *   Choose  Folders (add, take off, choose subfolders) and What we found · How to bring them in · What will be
 *           added, while the timeline shows the Photos
 *           layer as it will be: one hatched column a month, redrawn as the switches change
 *   Copy    the drawer folds to one line (#importStrip): files, GB, time left, Pause, Cancel. The app stays
 *           usable, and the real days appear on the timeline as they are copied
 *   Done    the same line says what came in; See details opens the drawer again
 *
 * Documents (D.side 'doc': the import was begun on that side of the library). There its pictures are kept as documents
 * too, and nothing goes on the timeline. Begun in Photos, a folder's documents come along unless they are switched off;
 * the plan keeps their numbers apart (plan.fresh.docs), so both() and work() put the two together, or leave them out.
 *
 * All the work is public/libimport.js's (nothing here reads or copies a file). What this file keeps: which step
 * shows (D), the switches (D.opt), the plan's numbers (work). While an import runs it reads the library again now
 * and then, makes the Photos layer when the first picture lands on it, and asks for its days (LLPhotos.makeDays).
 * An import is not an Undo step: Remove this import takes it back. The timeline is saved before anything is
 * removed, because what a memory holds stays.
 *
 * app.js hands over what it shares in init(H), and draws preview() under its own layers (computeLayout's
 * opts.preview: { h, draw(L, t) }). Without the desktop app there is nothing to import with: open() isn't defined,
 * and the buttons that call it stay hidden.
 */
(function () {
  'use strict';
  const LI = window.LLLibImport;
  const can = !!(LI && window.allmylifeDesktop && window.allmylifeDesktop.imports);
  const ico = (d) => `<svg viewBox="0 0 20 20" aria-hidden="true">${d}</svg>`;
  const PHOTOS = '<rect x="2.8" y="4.5" width="14.4" height="11" rx="2"/><circle cx="7.3" cy="8.4" r="1.4"/><path d="m3.5 14 4.3-3.6 3 2.4 2.4-2 3.3 2.8"/>';
  const IC = {
    folder: ico('<path d="M2.8 6A1.2 1.2 0 0 1 4 4.8h3.6l1.7 1.9H16A1.2 1.2 0 0 1 17.2 7.9v6.3a1.2 1.2 0 0 1-1.2 1.2H4a1.2 1.2 0 0 1-1.2-1.2z"/>'),
    photos: ico(PHOTOS),
    day: ico('<rect x="3.2" y="4.6" width="13.6" height="11.8" rx="1.6"/><path d="M3.2 8.4h13.6M6.8 3v3M13.2 3v3"/>'),
    doc: ico('<path d="M5.5 3h6L15 6.5V17H5.5zM11.5 3v3.5H15M7.8 10h5M7.8 13h5"/>'),
    lock: ico('<rect x="4.5" y="9" width="11" height="7.5" rx="1.5"/><path d="M7 9V6.8a3 3 0 0 1 6 0V9"/>'),
    warn: ico('<path d="M10 3.6 17.4 16H2.6zM10 8.3v3.6M10 13.9v.2"/>'),
    down: ico('<path d="M10 3.8v9.4M6.2 9.6 10 13.4l3.8-3.8M4.5 16.2h11"/>'),
    tick: '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.4 6.3 4.9 8.7 9.7 3.5"/></svg>',
    more: '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="m4.5 3 3 3-3 3"/></svg>',
    close: ico('<path d="M5 5l10 10M15 5 5 15"/>'),
    plus: ico('<path d="M10 4.5v11M4.5 10h11"/>'),
  };
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const DAY = 864e5;
  const { num, pl, and, inGB, size, sizeOf, what, timeLeft } = LI ? LI.words : {};
  const midCut = (s, max) => (s.length <= max ? s : `${s.slice(0, Math.ceil((max - 1) / 2))}…${s.slice(s.length - Math.floor((max - 1) / 2))}`);
  const dayText = (d) => `${+d.slice(8, 10)} ${MON[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}`;
  const monthOf = (day) => +day.slice(0, 4) * 12 + +day.slice(5, 7) - 1;
  const monthMs = (k) => Date.UTC(Math.floor(k / 12), k % 12, 1);
  const namesOf = (list) => (!list || !list.length ? '' : list.length === 1 ? list[0] : `${list[0]} and ${list.length - 1} more`);

  // Why an import is paused: what happened, then what to do.
  const PAUSED = {
    you: () => ['Import paused', ''],
    closed: () => ['Import paused when AllMyLife closed', ''],
    'source-gone': (n) => [`${n ? `“${midCut(n, 60)}”` : 'The folder you’re importing'} can’t be reached`, 'Connect its drive, then continue.'],
    'dest-gone': () => ['Your Photos and Videos folder can’t be reached', 'Connect its drive, then continue.'],
    'disk-full': () => ['The drive you’re copying to is full', 'Free some space, then continue.'],
    'dest-error': () => ['AllMyLife can’t write to your Photos and Videos folder', 'Check its drive, then continue.'],
    moving: () => ['Import paused while your memories moved', ''],
    restore: () => ['Import paused while a backup was restored', ''],
    stopped: () => ['The import stopped before it finished', 'What’s copied so far is safe.'],
  };
  const pausedText = (j) => (PAUSED[j.why] || PAUSED.stopped)(namesOf(j.sources));
  const CALM = new Set(['you', 'closed', 'moving', 'restore']); // nothing to put right first
  const RUNS = new Set(['preparing', 'copying', 'pausing', 'cancelling']);
  const LOOKS = new Set(['prints', 'listing', 'reading', 'comparing']);
  const freshOpt = () => ({ optimize: true, albums: true, timeline: true, uncertain: false, nameDates: false, documents: true });
  const isDoc = (it) => it.kind === 'document' || it.shelf === 'doc';

  let H = null; // what app.js shares
  let el = null; // the drawer
  let line = null; // the one line
  let said = null; // for screen readers: a change of state, never every number
  const D = {
    open: false, side: null,
    job: null, looks: 0, state: 'on', heard: false,
    names: '', // what is being looked at
    plan: null, its: null, asking: null, // the summary; which look it is of (the job's look); the request for it
    fold: null, pick: null, // Photos and Videos: as it is, and another place chosen but not used yet
    opt: freshOpt(), adv: false,
    calc: null,
    earlier: [], look: null, // the import whose details show
    msg: '', busy: '', back: null, // the view before the preview
    backup: null, // what was imported has a backup; null: not known
  };
  const looking = () => !!D.job && LOOKS.has(D.job.phase);

  // ─── the numbers ───
  const forDocs = () => (D.plan ? D.plan.side : D.side) === 'doc';
  // Its documents come in: always on the Documents side, elsewhere as long as their switch is on.
  const docsIn = () => forDocs() || D.opt.documents;
  const docsOf = () => { // every document in the folders, new or not
    const d = D.plan.fresh.docs;
    return [...d.list, ...d.already, ...d.deleted, ...d.twice.map(([x]) => x)];
  };
  // One of the plan's lists ('already', 'twice', 'deleted'), with the documents' own when they come in.
  const both = (k) => [...D.plan.fresh[k], ...(docsIn() ? D.plan.fresh.docs[k] : [])];
  function work() {
    const f = D.plan.fresh;
    const o = D.opt;
    const docs = docsIn() ? f.docs.n : 0;
    const media = f.photos + f.videos; // what can have a day
    const c = { photos: f.photos, videos: f.videos, docs, media, n: media + docs, onDays: 0, days: 0, dated: 0, from: null, to: null };
    const months = new Map(); // month -> [on the layer already, will be added, left off]
    const at = (day) => {
      const k = monthOf(day);
      if (!months.has(k)) months.set(k, [0, 0, 0]);
      return months.get(k);
    };
    const days = forDocs() ? [] : f.days; // (nothing goes on the timeline from there, its videos neither)
    for (const [day, sure, check, named] of days) {
      const on = sure + (o.uncertain ? check : 0) + (o.nameDates ? named : 0);
      c.dated += sure + check + (o.nameDates ? named : 0);
      const m = at(day);
      m[1] += on;
      m[2] += sure + check + named - on;
      if (!on) continue;
      c.days++;
      c.onDays += on;
      if (!c.from) c.from = day;
      c.to = day;
    }
    c.first = days.length ? days[0][0] : null;
    c.last = days.length ? days[days.length - 1][0] : null;
    for (const [day, list] of H.dayItems()) if (/^\d{4}-\d\d-\d\d$/.test(day)) at(day)[0] += list.length;
    const all = [...months];
    c.months = all.sort((a, b) => a[0] - b[0]);
    c.max = Math.max(1, ...all.map(([, m]) => m[0] + m[1] + m[2]));
    c.left = all.reduce((a, [, m]) => a + m[2], 0);
    c.had = all.some(([, m]) => m[0]);
    c.busy = null;
    for (const [k, m] of all) if (m[1] && (!c.busy || m[1] > c.busy.n)) c.busy = { k, n: m[1], top: m[0] + m[1] + m[2] };
    D.calc = c;
    H.requestRender();
  }
  const place = () => D.pick || (D.fold && (D.fold.state === 'none' ? D.fold.suggested : D.fold)) || null;
  // Photos are made smaller only where there are some, and where the optimizer runs.
  const optimizes = () => !forDocs() && D.opt.optimize && D.plan.opt.can && D.plan.opt.photos > 0;
  const lessNeed = () => (docsIn() ? 0 : D.plan.docNeed);
  const needed = () => (optimizes() ? D.plan.opt.need : D.plan.need) - lessNeed();
  const short = () => {
    const p = place();
    return p && p.free != null && D.plan && p.free < needed() ? needed() - p.free : 0;
  };
  const gone = () => !!D.fold && D.fold.state === 'gone';
  // Photos and Videos can be somewhere else only while it holds nothing.
  const canMove = () => !!D.fold && (D.fold.state === 'none' || ![...H.Lib.items.values()].some((it) => String(it.file || '').startsWith('pv/')));

  // ─── drawing ───
  // Puts html in only when it differs, and keeps the keyboard and the scrolling where they were.
  function put(node, html) {
    if (node.pimHtml === html) return;
    const a = node.contains(document.activeElement) ? document.activeElement : null;
    const k = a && a !== node ? a.dataset.k : null;
    const was = H.$('.fbi-body', node);
    const y = was ? was.scrollTop : 0;
    node.pimHtml = html;
    node.innerHTML = html;
    const b = k && node.querySelector(`[data-k="${CSS.escape(k)}"]`);
    if (b && !b.disabled) b.focus({ preventScroll: true });
    else if (a && a !== node) (H.$('#pimTitle', node) || node).focus({ preventScroll: true }); // still here, not on the timeline behind it
    const now = H.$('.fbi-body', node);
    if (now && y) now.scrollTop = y;
  }
  const btn = (act, label, { cls = '', icon = '', off = false } = {}) => `<button type="button" class="btn${cls ? ` ${cls}` : ''}" data-pim="${act}" data-k="${act}"${off ? ' disabled' : ''}>${icon}<span>${label}</span></button>`;
  const link = (act, label, more = '') => `<button type="button" class="link-btn pim-link" data-pim="${act}" data-k="${act}${more.replace(/[^\w-]/g, '')}"${more}>${label}</button>`;
  const seeList = (list, of, more = '') => link('list', 'See the list', ` data-list="${list}"${more} aria-label="See the list: ${of}"`);
  function head(title, sub) {
    const now = D.plan && !looking() && !D.asking ? 1 : 0;
    const steps = ['Scan', 'Choose', 'Copy', 'Done'].map((s, i) => `<li class="fbi-step${i < now ? ' done' : i === now ? ' now' : ''}"${i === now ? ' aria-current="step"' : ''}><i>${i < now ? IC.tick : i + 1}</i>${s}</li>`).join('<li class="fbi-link" aria-hidden="true"></li>');
    return `<div class="fbi-head"><span class="fbi-icon">${IC.folder}</span><div class="fbi-titles"><h2 class="fbi-title" id="pimTitle" tabindex="-1">${title}</h2><div class="fbi-sub">${sub}</div></div>${D.look ? '' : `<ol class="fbi-steps" aria-label="Steps">${steps}</ol>`}</div>`;
  }
  // The foot: what went wrong, or why Import is off (its reason may be scrolled out of sight), or the promise.
  const foot = (html, why = '') => {
    const bad = D.msg || why;
    return `<div class="fbi-foot">${bad ? `<span class="fbi-note pim-bad"${D.msg ? ' role="alert"' : ''}>${IC.warn}<span>${H.esc(bad)}</span></span>` : `<span class="fbi-note">${IC.lock}<span>${D.look ? 'Your originals weren’t changed or moved.' : 'Your originals won’t be changed or moved.'}</span></span>`}<span class="sp"></span>${html}</div>`;
  };
  const warning = (html) => `<p class="pim-warn">${IC.warn}<span>${html}</span></p>`;

  function draw() {
    if (D.open) {
      const scans = looking() || (!D.look && (D.asking || (!D.plan && D.job && D.job.phase === 'planned')));
      put(el, D.look ? detailsHtml() : scans ? scanningHtml() : D.plan ? chooseHtml() : startHtml());
      if (!D.look && scans) fillScan();
      const tall = !!D.plan && !D.look; // the other steps are as tall as what they say
      if (el.classList.contains('tall') !== tall) {
        el.classList.toggle('tall', tall);
        H.requestRender();
      }
    }
    drawLine();
  }

  // Scan: pick or drop, and what came in before.
  function noLibrary() {
    if (H.Store.blocked) return 'Saving is paused, so nothing can be imported now.';
    if (D.state === 'on') return '';
    if (D.state === 'busy' && H.Lib.says) return H.Lib.says; // (a restored backup isn't all in place)
    if (D.state === 'busy') return 'Your Personal Media Library is open in another AllMyLife window. Import from there.';
    if (D.state === 'newer') return 'A newer AllMyLife has used your Personal Media Library. Update AllMyLife to import into it.';
    return 'Your Personal Media Library couldn’t be opened, so nothing can be imported. Close AllMyLife and open it again.';
  }
  const titleText = () => (forDocs() ? 'Import documents' : 'Import photos and videos');
  function startHtml() {
    const no = noLibrary();
    const past = D.earlier.filter((x) => x.state !== 'removed' && !(x.state === 'cancelled' && !x.counts.added));
    const rows = past.map((x) => {
      const bad = x.state === 'done' && x.counts.failed ? ` · <b>${num(x.counts.failed)} couldn’t be copied</b>` : '';
      const name = H.esc(namesOf(x.sources) || 'An import');
      return `<li><b class="pim-ell" title="${H.esc((x.sources || []).join(', '))}">${name}</b><span class="pim-when">${dayText(x.created)} · ${x.state === 'cancelled' ? 'cancelled, ' : ''}${num(x.counts.added)} added${bad}</span>${link('details', 'See details', ` data-id="${H.esc(x.id)}" aria-label="See details: ${name}, ${dayText(x.created)}"`)}</li>`;
    }).join('');
    const right = past.length
      ? `<h3>Earlier imports</h3><ul class="pim-past">${rows}</ul>`
      : '<h3>How it works</h3><dl class="pim-how"><dt>Scan</dt><dd>AllMyLife looks through the folder and every folder inside it.</dd><dt>Choose</dt><dd>You see what it found' + (forDocs() || window.LLPhotos.isOpen() ? '' : ' and how it will look on your timeline') + ', and decide how it comes in.</dd><dt>Copy</dt><dd>AllMyLife makes its own copies. You can go on using it meanwhile.</dd></dl>';
    return `${head(titleText(), 'From this computer, an external drive or a memory card')}
      <div class="fbi-body"><div class="fbi-pane"><div class="fbi-pick">${no ? `<p class="fbi-msg">${H.esc(no)}</p>` : `<p class="fbi-msg">Drop folders here, or choose one. You can add more after.</p><div class="pim-row">${btn('folder', 'Choose folder…', { cls: 'primary', icon: IC.folder, off: !!D.busy })}${btn('files', 'Choose files…', { off: !!D.busy })}</div>`}</div><div>${right}</div></div></div>
      ${foot(btn('close', 'Close'))}`;
  }
  const scanningHtml = () => `${head(forDocs() ? 'Looking through your files' : 'Looking through your photos and videos', '<span data-f="sub"></span>')}
      <div class="fbi-body"><div class="fbi-pane one"><div><p class="fbi-msg" data-f="phase"></p><p class="fbi-text">Nothing is copied or changed yet.</p><div class="fbi-progress" data-f="bar"><b></b></div></div></div></div>
      ${foot(btn('stop', D.plan ? 'Don’t add it' : 'Cancel'))}`;
  const scanText = (j) => (j.phase === 'reading' && j.total ? `Looked at ${num(j.done)} of ${num(j.total)} files` : j.phase === 'comparing' ? `Comparing files that look the same: ${num(j.done)} of ${num(j.total)}` : j.phase === 'prints' ? `Checking the pictures you have already: ${num(j.done)}` : j.phase === 'listing' && j.files ? `Found ${pl(j.files, 'file', 'files')} in ${pl(j.folders || 0, 'folder', 'folders')}` : j.phase === 'planned' || D.asking ? 'Adding it all up' : 'Opening the folder');
  function fillScan() {
    const j = D.job || {};
    const f = (k) => H.$(`[data-f="${k}"]`, el);
    f('sub').textContent = D.names || 'The folder you chose';
    const total = (j.phase === 'reading' || j.phase === 'comparing') && j.total ? j.total : 0;
    f('phase').textContent = scanText(j);
    f('bar').classList.toggle('busy', !total);
    f('bar').firstChild.style.width = total ? `${((100 * j.done) / total).toFixed(1)}%` : '';
  }

  // Choose: the three columns.
  function kindsText(by) {
    const g = { vid: 0, raw: 0, heic: 0, tiff: 0, pic: 0 };
    for (const [r, n] of Object.entries(by)) g[/RAW/.test(r) ? 'raw' : /HEIC/.test(r) ? 'heic' : /^TIFF picture/.test(r) ? 'tiff' : /picture/.test(r) ? 'pic' : 'vid'] += n;
    return [g.vid && pl(g.vid, 'video in an older format', 'videos in older formats'), g.raw && pl(g.raw, 'RAW photo', 'RAW photos'), g.heic && pl(g.heic, 'HEIC photo', 'HEIC photos'), g.tiff && pl(g.tiff, 'TIFF picture', 'TIFF pictures'), g.pic && pl(g.pic, 'other picture', 'other pictures')].filter(Boolean).join(', ');
  }
  function notText(by) {
    let bad = 0;
    let other = 0;
    for (const [r, n] of Object.entries(by)) /damaged|could not be read|empty/.test(r) ? (bad += n) : (other += n);
    return !bad ? 'Not photos, videos or documents' : [other && `${pl(other, 'other file', 'other files')}`, pl(bad, 'damaged file', 'damaged files')].filter(Boolean).join(', ');
  }
  // The folders on the list: what comes in from each, and what is left out.
  const treeOf = (i) => D.plan.albums.children[i];
  const foldersIn = (n) => [n, ...n.children.flatMap(foldersIn)];
  const isIn = (left) => (n) => !left.has(n.path);
  const sumOf = (list) => list.reduce((a, n) => ((a.photos += n.photos), (a.videos += n.videos), (a.documents += n.documents), a), { photos: 0, videos: 0, documents: 0 });
  // The names of the folders left out, a whole branch by its top folder.
  const leftIn = (n, left) => {
    const whole = foldersIn(n).every((x) => left.has(x.path));
    return whole ? [n.name] : [...(left.has(n.path) ? [n.name] : []), ...n.children.flatMap((c) => leftIn(c, left))];
  };
  const outNames = (names, max = 30) => (names.length === 1 ? midCut(names[0], max) : names.length === 2 && names.join('').length < max ? names.join(' and ') : pl(names.length, 'folder', 'folders'));
  function sourcesHtml() {
    const left = new Set(D.plan.left);
    const rows = D.plan.sources.map((s, i) => {
      const all = foldersIn(treeOf(i));
      const on = all.filter(isIn(left));
      const out = all.filter((n) => left.has(n.path));
      const name = H.esc(s.name);
      // The files are counted under it, once; with several on the list, each says how many of those are its own.
      const again = out.length && out.every((n) => D.plan.asLast.includes(n.path)) ? ', as last time' : '';
      const leftSay = !on.length ? `Everything in it is left out${again}` : out.length ? `${H.esc(outNames(leftIn(treeOf(i), left), 34))} left out${again}` : '';
      const say = [D.plan.sources.length > 1 ? pl(all.reduce((a, n) => a + n.files, 0), 'file', 'files') : '', leftSay].filter(Boolean).join(' · ') || (s.loose ? pl(treeOf(i).files, 'file', 'files') : all.length > 1 ? `With the ${pl(all.length - 1, 'folder', 'folders')} in it` : 'The whole folder');
      const data = ` data-name="${name}"`;
      return `<li><b class="pim-ell" title="${H.esc(s.path)}">${s.loose ? `Files from ${name}` : name}</b><small>${say}</small><span class="pim-does">${all.length > 1 ? `<button type="button" class="link-btn pim-link" data-pim="subs" data-k="subs-${name}"${data} aria-label="Choose subfolders of ${name}"${D.busy ? ' disabled' : ''}>Choose subfolders…</button>` : ''}<button type="button" class="btn icon ghost pim-off-list" data-pim="drop" data-k="drop-${name}"${data} title="Take it off the list" aria-label="Take ${name} off the list"${D.busy ? ' disabled' : ''}>${IC.close}</button></span></li>`;
    }).join('');
    return `<ul class="pim-src">${rows}</ul>`;
  }
  /*
   * One sum: every file in the folders, each in one line, and what will be added (or was) is one of the lines. x: the
   * numbers; list(which, label): the link beside one; out: { n, names }. What isn't a file counted is said under it.
   */
  function sumHtml(x, { first, list, change = '', docsAgain = '' }) {
    const row = (n, label, sub = '', more = '', cls = '') => (n ? `<li class="${cls}"><span class="nm">${cls === 'in' ? IC.tick : ''}${label}${sub ? `<small>${sub}</small>` : ''}</span><b>${num(n)}</b>${more || '<i></i>'}</li>` : '');
    const listed = (n, label, which, sub, cls) => row(n, label, sub, list(which, label), cls);
    const out = x.out && x.out.n ? row(x.out.n, `<span title="${H.esc(x.out.names.join(', '))}">In ${H.esc(x.out.names.length > 1 && outNames(x.out.names).startsWith(String(x.out.names.length)) ? `the ${num(x.out.names.length)} folders you left out` : `${outNames(x.out.names)}, left out`)}</span>`, '', change) : '';
    return `<ul class="pim-found">${row(x.added, first, '', '', 'in')}${
      listed(x.already, 'Already in your Personal Media Library', 'already')}${
      listed(x.inPhotos, 'In Photos already', 'inphotos', 'Pictures that stay there')}${
      listed(x.twice, 'Same file twice, kept once', 'twice')}${
      listed(x.deleted, 'Deleted by you before', 'deleted')}${
      listed(x.docsOut, 'Documents, left out', 'docsout', docsAgain)}${out}${
      listed(x.failed, 'Couldn’t be copied', 'failed', '', 'warn')}${
      listed(x.waiting, 'Can’t be imported yet', 'waiting', x.kinds)}${
      listed(x.not, 'Won’t be imported', 'not', x.why)}${
      listed(x.sidecars, 'Edits and notes, kept with their photos', 'sidecars')}</ul>`;
  }
  const whole = (n, loose, many) => `${pl(n, 'file', 'files')} ${loose ? 'to look at' : many ? 'in these folders' : 'in this folder'}`;
  function foundHtml() {
    const p = D.plan;
    const f = p.fresh;
    const out = p.sources.map((s, i) => leftIn(treeOf(i), new Set(p.left))).flat();
    const one = p.sources.find((s, i) => foldersIn(treeOf(i)).some((n) => p.left.includes(n.path)));
    const missed = [p.unreadable.length && `<li class="warn"><span>${pl(p.unreadable.length, 'folder or file couldn’t be opened, so it isn’t counted', 'folders or files couldn’t be opened, so they aren’t counted')}. ${seeList('unreadable', 'couldn’t be opened')}</span></li>`,
      p.links.length && `<li><span>${pl(p.links.length, 'shortcut to another place wasn’t', 'shortcuts to other places weren’t')} followed. ${seeList('links', 'shortcuts')}</span></li>`].filter(Boolean).join('');
    return `${sumHtml({ added: D.calc.n, already: both('already').length, inPhotos: f.docs.inPhotos.length, twice: both('twice').length, deleted: both('deleted').length, docsOut: docsIn() ? 0 : docsOf().length, out: { n: p.folder.out, names: out }, waiting: p.waiting.files.length, kinds: kindsText(p.waiting.byReason), not: p.notImported.files.length, why: notText(p.notImported.byReason), sidecars: p.sidecars.length }, {
      first: 'Will be added', list: seeList, docsAgain: p.docsAsLast ? 'As last time' : '', change: one ? `<button type="button" class="link-btn pim-link" data-pim="subs" data-k="sum-subs" data-name="${H.esc(one.name)}" aria-label="Change what is left out"${D.busy ? ' disabled' : ''}>Change</button>` : '' })}${missed ? `<ul class="pim-missed">${missed}</ul>` : ''}`;
  }
  const toggle = (k, label, sub) => `<div class="fbi-swrow"><button type="button" class="fbi-tog" role="switch" data-pim="toggle" data-opt="${k}" data-k="t-${k}" aria-checked="${!!D.opt[k]}" aria-labelledby="pimT-${k}" aria-describedby="pimS-${k}"></button><div><div class="t" id="pimT-${k}" data-pim="toggle" data-opt="${k}">${label}</div><div class="s" id="pimS-${k}">${sub}</div></div></div>`;
  function toHtml() {
    if (!D.fold) return '';
    const path = (dir) => `<p class="pim-path" title="${H.esc(dir)}">${H.esc(midCut(dir, 38))}</p>`;
    if (gone()) return `${path(D.fold.dir)}${warning('This folder can’t be reached. Connect its drive, then try again.')}${btn('refold', 'Try again', { cls: 'pim-small', off: !!D.busy })}`;
    const p = place();
    let note = '';
    if (D.pick && D.pick.problem) note = warning(H.esc(D.pick.problem));
    else if (p.cloud) note = warning(`${H.esc(p.cloud)} would upload everything in this folder. A folder outside ${H.esc(p.cloud)} is better.`);
    else if (!D.pick && D.fold.state === 'none' && D.fold.suggested.avoided) note = `<p class="fbi-hint">${H.esc(D.fold.suggested.avoided)} uploads your Pictures folder, so this one is outside it.</p>`;
    return `${path(p.dir)}${note}`;
  }
  // How the photos are stored. Videos are always exact copies, and it says so.
  function storeHtml() {
    const o = D.plan.opt;
    if (forDocs() || !o.photos) return '';
    const on = D.opt.optimize;
    const exact = [D.plan.fresh.videos && 'videos', D.calc.docs && 'documents'].filter(Boolean).join(' and ');
    const video = exact ? ` ${exact[0].toUpperCase()}${exact.slice(1)} are copied as they are.` : '';
    const room = o.bytes - o.about > 10e6 ? `about ${size(o.about)} instead of ${size(o.bytes)}` : 'less room';
    const say = !o.can ? 'Photos are copied as they are. AllMyLife’s optimizer couldn’t start on this computer.'
      : on ? `Optimized for AllMyLife: they look almost the same and take ${room}. Importing takes longer.${video}` : `Your ${and(['photos', D.plan.fresh.videos && 'videos', D.calc.docs && 'documents'].filter(Boolean))} are copied as they are, at their full size.`;
    const one = (v, label) => `<button type="button" role="radio" data-pim="store" data-optimize="${v}" data-k="store-${v}" class="${on === v ? 'on' : ''}" aria-checked="${on === v}" tabindex="${on === v ? 0 : -1}">${label}</button>`;
    return `<div class="fbi-sep tight"></div><div class="fbi-ch"><h3 id="pimStore">Photo files</h3></div>${o.can ? `<div class="seg pim-store" role="radiogroup" aria-labelledby="pimStore" aria-describedby="pimStoreS">${one(true, 'Smaller copies')}${one(false, 'Exact copies')}</div>` : ''}<p class="pim-stored" id="pimStoreS">${say}</p>`;
  }
  function howHtml() {
    const f = D.plan.fresh;
    const albums = albumFolders().length;
    const folders = docsIn() ? albumTree(f.docs.folders).length : 0;
    const see = link('list', 'See them', ` data-list="albums" aria-label="See the ${albums ? 'albums' : 'folders'}"`);
    const keep = !albums && !folders ? '' : toggle('albums', albums && !forDocs() ? 'Keep folders as albums' : 'Keep folders', `${and([albums && pl(albums, 'album', 'albums'), folders && pl(folders, albums ? 'folder of documents' : 'folder', albums ? 'folders of documents' : 'folders')].filter(Boolean))}, named after your folders. ${see}`);
    if (forDocs()) {
      // What a folder of documents has besides them, and where that goes.
      const has = sumOf(D.plan.albums.children.flatMap(foldersIn).filter(isIn(new Set(D.plan.left))));
      const say = [has.photos && 'Pictures are kept with your documents, as they are.', f.videos && `${f.videos === 1 ? 'The video goes' : 'Videos go'} to Photos, not to Documents.`].filter(Boolean).join(' ');
      return `${keep}${say ? `<div class="fbi-sep tight"></div><div class="fbi-ch"><h3>Pictures and videos</h3></div><p class="pim-stored">${say}</p>` : ''}`;
    }
    const all = docsOf().length;
    const docs = !all ? '' : toggle('documents', 'Bring in the documents too', f.docs.n ? `${D.opt.documents ? `${pl(f.docs.n, 'document goes', 'documents go')} to Documents.` : `${pl(f.docs.n, 'new document is', 'new documents are')} left out.`} ${seeList('documents', 'the documents')}` : 'You have all of them already, or deleted them before.');
    if (!f.photos && !f.videos) return `${docs}${D.calc.n ? keep : ''}`; // nothing that could have a day
    const adv = [];
    if (f.named.length) adv.push(toggle('nameDates', 'Use dates in file names', `${pl(f.named.length, 'file has', 'files have')} a date only in the name. ${seeList('named', 'a date only in the name')}`));
    if (f.check.length && D.opt.timeline) adv.push(toggle('uncertain', 'Include dates to check', `${pl(f.check.length, 'video has a date', 'videos have dates')} that may be when it was saved, not filmed. ${seeList('check', 'dates to check')}`));
    return `${docs}${keep}${toggle('timeline', 'Put them on your timeline', 'One photo day for each date.')}${storeHtml()}
      ${adv.length ? `<div class="fbi-sep tight"></div><button type="button" class="pim-adv" data-pim="adv" data-k="adv" aria-expanded="${D.adv}">${IC.more}Advanced</button>${D.adv ? adv.join('') : ''}` : ''}`;
  }
  const allOut = () => !D.plan.totals.files && !!D.plan.left.length;
  function addHtml() {
    const c = D.calc;
    const f = D.plan.fresh;
    if (!c.n) {
      if (allOut()) return '<div class="fbi-empty">No folders are ticked<small>Use “Choose subfolders…” to tick the ones you want, or add another folder.</small></div>';
      const why = !docsIn() && f.docs.n ? `Only ${pl(f.docs.n, 'document is', 'documents are')} new here. To add ${f.docs.n === 1 ? 'it' : 'them'}, turn on “Bring in the documents too”.`
        : f.docs.inPhotos.length ? 'The pictures here are in Photos already. To keep one with your documents, select it in Photos and choose Move to Documents.'
        : both('already').length + both('twice').length ? `${forDocs() ? 'Everything' : 'Every photo and video'} ${D.plan.left.length ? 'in the folders you ticked' : 'here'} that AllMyLife can import is in your Personal Media Library already.`
        : both('deleted').length ? 'You deleted these before. To have them back, open Recently deleted in your Personal Media Library.'
          : D.plan.waiting.files.length ? 'This version of AllMyLife can’t import these kinds of files yet.' : 'AllMyLife found no photos, videos or documents here.';
      return `<div class="fbi-empty">Nothing new to bring in<small>${why}</small></div>`;
    }
    const years = c.from && (c.from.slice(0, 4) === c.to.slice(0, 4) ? c.from.slice(0, 4) : `${c.from.slice(0, 4)} to ${c.to.slice(0, 4)}`);
    const tl = D.opt.timeline && c.days;
    const p = place();
    const lack = short();
    let space = '';
    if (p && !gone()) {
      const pct = p.free ? Math.min(100, (100 * needed()) / p.free) : 100;
      space = `<div class="fbi-space${lack ? ' short' : ''}"><span>${optimizes() ? `About ${size(needed())} needed`.replace('About under', 'Under') : `${size(needed())} to copy`}${p.free == null ? '' : ` · ${size(p.free)} free`}</span><span class="ok">${lack ? `${size(lack)} short` : p.free == null ? '' : `${IC.tick}Enough room`}</span><div class="bar" aria-hidden="true"><b style="width:${pct.toFixed(1)}%"></b></div></div>`;
      if (lack) space += `<div class="pim-lack">${warning(`Free some space on that drive${canMove() ? ', or copy to another one' : ''}.`)}${btn('refold', 'Check again', { cls: 'pim-small', off: !!D.busy })}</div>`;
    }
    // One unit, files: how many are copied, then where each of them goes. The lines together are the number in the headline.
    const unsure = D.opt.uncertain ? 0 : f.check.length;
    const named = D.opt.nameDates ? 0 : f.named.length;
    const none = c.media - c.onDays - unsure - named;
    // (which of a group are videos isn't known here)
    const thing = c.photos && c.videos ? ['photo or video', 'photos or videos'] : c.videos ? ['video', 'videos'] : ['photo', 'photos'];
    const line = (n, icon, [one, many], does, do_) => n > 0 && { n, html: (all) => `<li>${icon}<span><b>${all ? (n === 1 ? 'It' : 'All') : pl(n, one, many)}</b> ${n === 1 ? does : do_}</span></li>` };
    const lines = (forDocs() || !D.opt.timeline
      ? [line(c.media, IC.photos, thing, 'goes in the library, not on the timeline', 'go in the library, not on the timeline')]
      : [
        line(c.onDays, IC.day, thing, 'goes on its day', 'go on their day'),
        line(none, IC.photos, thing, 'has no date and waits in the library', 'have no date and wait in the library'),
        line(unsure, IC.photos, ['video', 'videos'], 'has a date that may be wrong and waits in the library', 'have a date that may be wrong and wait in the library'),
        line(named, IC.photos, thing, 'has a date only in its name and waits in the library', 'have a date only in their name and wait in the library'),
      ]).concat(line(c.docs, IC.doc, ['document', 'documents'], 'goes to Documents', 'go to Documents')).filter(Boolean);
    const more = !forDocs() && D.opt.timeline && (unsure || named) && !D.adv ? `<p class="pim-off">${link('adv', 'See the options for dates', ' data-from="note"')}</p>` : '';
    // Where they go, right above the room there is.
    const to = `<div class="fbi-ch pim-toh pim-where"><h3>Copy to</h3>${canMove() && !gone() ? btn('target', 'Change…', { cls: 'pim-small', off: !!D.busy }) : ''}</div>${toHtml()}`;
    return `${tl ? `<p class="pim-when">On the timeline: ${years}</p>` : ''}<p class="pim-big">${what(c.photos, c.videos, c.docs)} will be copied</p><ul class="pim-will">${lines.map((x) => x.html(lines.length === 1)).join('')}</ul>${more}${to}${space}`;
  }
  function chooseHtml() {
    const p = D.plan;
    const c = D.calc;
    const src = p.sources;
    const where = `${midCut(src[0].path, src.length > 1 ? 44 : 60)}${src.length > 1 ? ` and ${num(src.length - 1)} more` : ''}`;
    const sub = `<b title="${H.esc(src.map((s) => s.path).join('\n'))}">${H.esc(where)}</b> · ${size(p.folder.bytes)}`;
    const ok = c.n && D.fold && !gone() && !short() && !(D.pick && D.pick.problem) && !D.busy;
    const col = (title, html, first = '') => `<div class="fbi-col">${first}${html ? `<div class="fbi-ch"><h3>${title}</h3></div>${html}` : ''}</div>`;
    const list = `<div class="fbi-ch pim-toh pim-first"><h3>${src.some((s) => s.loose) ? 'Folders and files' : src.length > 1 ? 'Folders' : 'Folder'}</h3><span class="pim-adds">${btn('more', 'Add folder…', { cls: 'pim-small', icon: IC.plus, off: !!D.busy })}${btn('morefiles', 'Add files…', { cls: 'pim-small', off: !!D.busy })}</span></div>${sourcesHtml()}${allOut() ? '' : '<div class="fbi-sep tight"></div>'}`;
    const how = c.n || (!docsIn() && p.fresh.docs.n) ? howHtml() : ''; // (with only documents, switched off: the switch stays)
    return `${head(titleText(), sub)}
      <div class="fbi-body"><div class="fbi-cols${how ? '' : ' pim-two'}">${col(whole(p.folder.files, src.every((s) => s.loose), src.length > 1), allOut() ? '' : foundHtml(), list)}${how ? col('How to bring them in', how) : ''}${col('What will be added', addHtml())}</div></div>
      ${foot(c.n ? `${btn('again', 'Back', { cls: 'ghost', off: D.busy === 'start' })}${btn('close', 'Cancel', { off: D.busy === 'start' })}${btn('import', `Import ${what(c.photos, c.videos, c.docs)}`, { cls: 'primary', icon: IC.down, off: !ok })}` : `${btn('close', 'Close')}${allOut() ? '' : btn('again', 'Choose another folder', { cls: 'primary', icon: IC.folder })}`, !c.n ? '' : gone() ? 'Your Photos and Videos folder can’t be reached.' : D.pick && D.pick.problem ? 'Choose another folder to copy to.' : short() ? `Not enough room: ${size(short())} short.` : '')}`;
  }

  // Done, and each earlier import: what came in, what didn't and why.
  const optimizedText = (o) => (o && o.photos ? `${pl(o.photos, 'photo', 'photos')} optimized${size(o.now) === size(o.was) ? '' : `: ${size(o.now)} instead of ${size(o.was)}`}` : '');
  const damagedText = (n) => (n ? `${num(n)} ${n === 1 ? 'photo is' : 'photos are'} damaged and can’t be shown` : '');
  // "12 photos, 2 videos and 9 documents", of n files altogether.
  const whatOf = (n, { videos = 0, documents = 0 }) => what(n - videos - documents, videos, documents);
  function detailsHtml() {
    const x = D.look;
    const c = x.counts;
    const list = (which, text) => seeList(which, text, ` data-id="${H.esc(x.id)}"`);
    const lines = [];
    const o = c.optimized;
    if (o && o.photos) lines.push(`<li class="in">${optimizedText(o)}</li>`);
    const exact = o && (o.photos || o.kept) ? c.added - c.videos - c.documents - o.photos - c.damaged : 0; // (a damaged one has its own line)
    if (exact > 0) lines.push(`<li>${pl(exact, 'photo was', 'photos were')} copied as ${exact === 1 ? 'it was' : 'they were'}: not ${exact === 1 ? 'a JPEG' : 'JPEGs'}, or optimizing would save little or lose something</li>`);
    if (c.damaged) lines.push(`<li class="warn">${damagedText(c.damaged)}. ${list('damaged', 'damaged photos')}</li>`);
    const here = [...H.Lib.items.values()].filter((it) => it.origin === `import:${x.id}` && !it.deleted_at && !it.absent);
    const days = new Set(here.filter((it) => it.on_timeline && it.taken).map((it) => it.taken.slice(0, 10))).size;
    const n = c.added;
    const added = whatOf(n, c) || 'nothing';
    const top = x.state === 'cancelled' ? `Cancelled after ${added}` : n ? `Added ${added}` : 'Nothing new was added';
    const extra = [days ? `On ${pl(days, 'day', 'days')} of your timeline` : '', here.length < n ? `${num(n - here.length)} removed since` : ''].filter(Boolean).join(' · ');
    // The same sum as before the import; a cancelled one never got to all of the files.
    const w = x.folder && x.state === 'done' ? x.folder : null;
    const sum = sumHtml({ ...c, not: c.notImported, out: w && { n: w.out, names: w.names } }, { first: 'Added', list });
    return `${head(H.esc(midCut(namesOf(x.sources) || 'Your import', 60)), `Imported ${dayText(x.created)}`)}
      <div class="fbi-body"><div class="fbi-pane"><div><p class="fbi-done-big">${top}</p>${extra ? `<p class="fbi-text">${extra}</p>` : ''}${lines.length ? `<ul class="fbi-lines">${lines.join('')}</ul>` : ''}${here.length ? noBackup(c.documents) : ''}${x.state === 'done' && c.failed && !noLibrary() ? btn('retry', `Try ${pl(c.failed, 'file', 'files')} again`, { cls: 'pim-gap', off: !!D.busy }) : ''}</div><div><h3>${w ? whole(w.files, x.loose, x.sources.length > 1) : 'What became of the files'}</h3>${sum}</div></div></div>
      ${foot(`${here.length && !noLibrary() ? btn('remove', 'Remove this import…', { cls: 'ghost danger', off: !!D.busy }) : ''}${btn('close', 'Close')}${here.length ? btn('show', 'Show them', { cls: 'primary' }) : ''}`)}`;
  }
  // As long as what was imported has no backup of its own (Settings): said after every import, never once there is one.
  const noBackup = (docs) => (D.backup === false ? `<p class="pim-nob">These ${docs ? 'files' : 'photos'} have no second copy yet. ${link('backup', 'Choose where to keep one…')}</p>` : '');
  function askBackup() {
    LI.keep.status().then((s) => {
      D.backup = !!s.mirror || !s.folder || s.folder.state !== 'ok';
      draw();
    }).catch(() => {});
  }

  // "28 of 38 photos and videos · 12 of 98 MB": only what is new, as on the button that started it.
  function newsText(n, bytes) {
    if (!n || !n.total) return '';
    const total = Math.max(n.total, n.done);
    const all = whatOf(total, { videos: n.videosTotal, documents: n.documentsTotal });
    const mixed = /,| and /.test(all.replace(/\d,\d/g, '')); // more than one kind: one number for all of them
    return `${num(n.done)} of ${mixed ? `${num(total)} ${and([total > n.videosTotal + n.documentsTotal && 'photos', n.videosTotal && 'videos', n.documentsTotal && 'documents'].filter(Boolean))}` : all}${bytes && n.bytesTotal ? ` · ${sizeOf(Math.min(n.bytes, n.bytesTotal), n.bytesTotal)}` : ''}`;
  }
  // The one line: copying, paused, done.
  function drawLine() {
    const j = D.job;
    const on = !!j && !D.open && (RUNS.has(j.phase) || j.phase === 'paused' || j.phase === 'done');
    if (line.hidden === on) {
      line.hidden = !on;
      H.requestRender();
    }
    if (!on) return;
    const why = j.phase === 'paused' ? pausedText(j) : null;
    const bad = !!why && !CALM.has(j.why);
    const done = j.phase === 'done';
    const btns = done
      ? `${btn('seedone', 'See details', { cls: j.added ? 'ghost' : '' })}${j.added ? btn('showdone', 'Show them', { cls: 'primary' }) : ''}<button type="button" class="btn icon ghost" data-pim="dismiss" data-k="dismiss" title="Close" aria-label="Close">${IC.close}</button>`
      : why ? `${btn('cancel', 'Cancel…', { off: !!D.busy })}${btn('continue', 'Continue import', { cls: 'primary', off: !!D.busy })}`
        : `${btn('pause', 'Pause', { off: j.phase !== 'copying' || !!D.busy })}${btn('cancel', 'Cancel…', { off: j.phase !== 'copying' || !!D.busy })}`;
    put(line, `<span class="pim-ic${bad ? ' bad' : done ? ' ok' : ''}">${bad ? IC.warn : done ? IC.tick : IC.photos}</span><div class="pim-say"><b data-f="head"${why ? ` title="${H.esc((j.sources || []).join(', '))}"` : ''}></b><span data-f="text"></span>${done && j.added ? noBackup(j.documents) : ''}</div>${done ? '' : '<div class="fbi-progress" data-f="bar" aria-hidden="true"><b></b></div>'}<div class="pim-btns">${btns}</div>`);
    const f = (k) => H.$(`[data-f="${k}"]`, line);
    const say = (h, parts) => {
      const t = parts.filter(Boolean).join(' · ').replace(/\. · /, '. ');
      if (f('head').textContent !== h) f('head').textContent = h;
      if (f('text').textContent !== t) f('text').textContent = t;
    };
    const damaged = done ? damagedText(j.damaged) : '';
    const failed = j.failed ? `${num(j.failed)} couldn’t be copied` : '';
    const smaller = done ? optimizedText(j.optimized) : '';
    if (done) return say(j.added ? `Added ${whatOf(j.added, j)}` : 'Nothing new was added', [smaller, damaged, failed, D.looks ? `Making small pictures: ${num(D.looks)} to go` : '']);
    const n = j.news;
    const count = newsText(n, true);
    if (j.phase === 'preparing') say('Getting ready to copy', []);
    else if (j.phase === 'copying') say('Copying', [count, !n ? '' : n.done < n.total ? timeLeft(j.secondsLeft) : j.done < j.total ? 'Checking the files that are here already' : '', failed]);
    else if (why) say(why[0], [why[1], count, failed]);
    else say(j.phase === 'pausing' ? 'Pausing' : 'Cancelling', ['Finishing the last files']);
    const share = j.phase === 'preparing' || !n ? 0 : n.bytesTotal ? n.bytes / n.bytesTotal : n.total ? n.done / n.total : j.total ? j.done / j.total : 0;
    f('bar').firstChild.style.width = `${(100 * Math.min(1, share)).toFixed(1)}%`;
  }

  // ─── the preview on the timeline ───
  const LANE = 150;
  const KEYS = 30;
  function preview() {
    if (!D.open || !D.plan || D.look || !D.calc || !D.calc.n || !D.opt.timeline || !D.calc.first || window.innerWidth <= 720 || H.covered()) return null;
    return { h: LANE + KEYS, draw: drawPreview };
  }
  function drawPreview(L, t) {
    const { r1, textW, fit, FONT, esc } = H;
    const c = D.calc;
    const { g, width: W, xOf } = L;
    const y = L.preview.y;
    const yK = y + LANE;
    const base = yK - 10;
    const k1 = (LANE - 42) / c.max;
    const F13 = `600 13px ${FONT}`;
    const R13 = `400 13px ${FONT}`;
    const halo = `paint-order="stroke" stroke="${t.lane}" stroke-width="3" stroke-linejoin="round"`;
    const fill = L.lanes.length % 2 ? t.laneAlt : t.lane;
    const q = ['<defs><pattern id="pimH" patternUnits="userSpaceOnUse" width="3.4" height="3.4" patternTransform="rotate(45)"><rect width="3.4" height="3.4" style="fill:var(--preview)" opacity="0.26"/><rect width="1.25" height="3.4" style="fill:var(--preview)"/></pattern>' +
      '<pattern id="pimHs" patternUnits="userSpaceOnUse" width="4" height="4" patternTransform="rotate(45)"><rect width="4" height="4" style="fill:var(--preview)" opacity="0.14"/><rect width="1.2" height="4" style="fill:var(--preview)" opacity="0.3"/></pattern></defs>'];
    q.push(`<rect x="0" y="${y}" width="${W}" height="${LANE}" fill="${fill}"/><rect x="${g}" y="${y}" width="${W - g}" height="${LANE}" style="fill:var(--preview)" opacity="0.035"/>`);
    for (const tk of L.ticks) {
      const x = Math.round(xOf(tk.t)) + 0.5;
      if (x > g && x < W) q.push(`<line x1="${x}" x2="${x}" y1="${y}" y2="${yK}" stroke="${tk.major ? t.gridMajor : t.grid}"/>`);
    }
    q.push('<g clip-path="url(#clipL)" pointer-events="none">');
    const by = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000, 10000].find((s) => c.max / s <= 3) || 50000;
    const axis = [];
    for (let v = by; v <= c.max; v += by) {
      const yy = r1(base - v * k1);
      q.push(`<line x1="${g}" x2="${W}" y1="${yy}" y2="${yy}" stroke="${t.gridMajor}" stroke-dasharray="2 4"/>`);
      axis.push(`<text x="${W - 6}" y="${r1(yy + 4.5)}" font-size="13" text-anchor="end" fill="${t.faint}" ${halo}>${num(v)}</text>`);
    }
    // One column a month: what is on the layer already, then what comes in, then what is left off.
    for (const [k, [ink, add, grey]] of c.months) {
      const x0 = xOf(monthMs(k));
      const x1 = xOf(monthMs(k + 1));
      if (x1 < g || x0 > W) continue;
      const gap = x1 - x0 > 6 ? 1.5 : x1 - x0 > 3 ? 0.6 : 0;
      const w = r1(Math.max(1.2, x1 - x0 - gap));
      const x = r1(x0 + gap / 2);
      let top = base;
      const bar = (n, cls, style, cap) => {
        if (!n) return;
        const h = Math.max(1.5, n * k1);
        top -= h;
        q.push(`<rect class="${cls}" x="${x}" y="${r1(top)}" width="${w}" height="${r1(h)}" ${style}/>${cap ? `<rect x="${x}" y="${r1(top)}" width="${w}" height="1.5" style="fill:${cap}"/>` : ''}`);
      };
      bar(ink, 'pim-c-in', 'style="fill:var(--preview-ink)"');
      bar(add, 'pim-c-add', 'fill="url(#pimH)"', 'var(--preview-line)');
      bar(grey, 'pim-c-out', 'style="fill:var(--not-coming)"', 'var(--not-coming-cap)');
    }
    q.push(...axis, `<line x1="${g}" x2="${W}" y1="${base + 0.5}" y2="${base + 0.5}" stroke="${t.gridMajor}"/>`);
    // The month with the most to add, once.
    if (c.busy) {
      const x = (xOf(monthMs(c.busy.k)) + xOf(monthMs(c.busy.k + 1))) / 2;
      const top = base - c.busy.top * k1;
      if (x > g && x < W) {
        const label = `${MON[c.busy.k % 12]} ${Math.floor(c.busy.k / 12)}: ${num(c.busy.n)}`;
        const right = x + 30 + textW(label, F13) < W - 46;
        const ty = y + 19;
        q.push(`<line x1="${r1(x)}" x2="${r1(right ? x + 26 : x - 26)}" y1="${r1(top - 3)}" y2="${ty - 4}" stroke="${t.text}"/><circle cx="${r1(x)}" cy="${r1(top - 3)}" r="2" fill="${t.text}"/><text x="${r1(right ? x + 30 : x - 30)}" y="${ty}" font-size="13" font-weight="600" fill="${t.text}" text-anchor="${right ? 'start' : 'end'}" ${halo}>${label}</text>`);
      }
    }
    q.push('</g>');
    // The layer's name, the Preview pill and how many come in.
    const cy = y + 26;
    const layer = H.photosLayer();
    q.push(`<rect x="0" y="${y}" width="${g}" height="${LANE}" fill="${fill}"/><rect x="0" y="${y + 1}" width="4" height="${LANE - 1}" fill="url(#pimH)"/>`);
    q.push(`<g transform="translate(16 ${cy - 10})" fill="none" style="stroke:var(--preview-ink)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${PHOTOS}</g>`);
    q.push(`<text x="44" y="${cy + 5}" font-size="14" font-weight="600" fill="${t.text}">${esc(fit(layer ? layer.name : 'Photos', g - 52, `600 14px ${FONT}`))}</text>`);
    q.push(`<rect x="44.5" y="${cy + 14.5}" width="64" height="21" rx="10.5" fill="url(#pimHs)" style="stroke:var(--preview-line)"/><text x="76.5" y="${cy + 29.5}" font-size="13" font-weight="700" text-anchor="middle" style="fill:var(--preview-ink)">Preview</text>`);
    q.push(`<text x="44" y="${cy + 54}" font-size="13" fill="${t.muted}">${esc(fit(`${num(c.onDays)} for the timeline`, g - 52, R13))}</text>`);
    q.push(`<line x1="0" x2="${W}" y1="${y + 0.5}" y2="${y + 0.5}" stroke="${t.border}"/><line x1="${g - 0.5}" x2="${g - 0.5}" y1="${y}" y2="${yK}" stroke="${t.border}"/>`);
    // What the colours mean; only the ones in use.
    q.push(`<rect x="0" y="${yK}" width="${W}" height="${KEYS}" style="fill:var(--panel-2)"/><line x1="0" x2="${W}" y1="${yK + 0.5}" y2="${yK + 0.5}" stroke="${t.border}"/>`);
    // (Every colour that is in use is named: in fewer words where the full ones don't fit.)
    let kx = g;
    const keys = [['fill="url(#pimH)" style="stroke:var(--preview-line)"', 'Goes on the timeline', 'Timeline']];
    if (c.had) keys.push(['style="fill:var(--preview-ink)"', 'On your Photos layer already', 'There already']);
    if (c.left) keys.push(['style="fill:var(--not-coming);stroke:var(--not-coming-cap)"', 'Only in the library: the date isn’t sure', 'Library only']);
    const wide = (i) => keys.reduce((n, k) => n + 20 + textW(k[i], R13), g + 24 * (keys.length - 1));
    const brief = wide(1) > W - 8 ? 2 : 1;
    const gap = Math.min(24, Math.max(8, 24 + (W - 8 - wide(brief)) / Math.max(1, keys.length - 1)));
    for (const k of keys) {
      const [attrs, label] = [k[0], k[brief]];
      const lw = textW(label, R13);
      q.push(`<rect x="${r1(kx)}" y="${yK + 9.5}" width="14" height="11" rx="2" ${attrs}/><text x="${r1(kx + 20)}" y="${yK + 19.5}" font-size="13" fill="${t.muted}">${label}</text>`);
      kx += 20 + lw + gap;
    }
    const one = 'One column is one month';
    if (kx + textW(one, R13) < W - 12) q.push(`<text x="${W - 12}" y="${yK + 19.5}" font-size="13" fill="${t.muted}" text-anchor="end">${one}</text>`);
    return q.join('');
  }

  // ─── lists ───
  // The folders that become albums, outermost first, as the copying makes them: [depth, name, files directly in it].
  function albumTree(folders) {
    const n = new Map();
    for (const [dir, files] of folders) {
      const parts = dir.split('/');
      for (let i = 1; i <= parts.length; i++) {
        const at = parts.slice(0, i).join('/');
        n.set(at, (n.get(at) || 0) + (i === parts.length ? files : 0));
      }
    }
    return [...n].sort((a, b) => (`${a[0]}/` < `${b[0]}/` ? -1 : 1)).map(([dir, files]) => [dir.split('/').length - 1, dir.split('/').pop(), files]);
  }
  // In an import for Documents only new videos make albums.
  const albumFolders = () => (forDocs() && !D.plan.fresh.videos ? [] : albumTree(D.plan.fresh.folders));
  const REASONS = {
    'its name doesn’t fit what is in it': 'The name doesn’t fit what’s inside', 'another kind of document': 'Other kinds of documents, and ZIP files', 'not a photo or video': 'Other kinds of files',
    'sound only': 'Sound only', 'empty file': 'Empty files', document: 'Documents', 'system file': 'System files', 'Mac system file': 'Mac system files', 'Photoshop file': 'Photoshop files',
    'could not be read': 'Couldn’t be read', 'folder could not be read': 'Folders that couldn’t be opened',
    'damaged, or not what its name says': 'Damaged, or not what the name says', 'damaged video (no picture found)': 'Damaged videos (no picture found)',
    'changed since it was looked at': 'Changed after AllMyLife looked at it. Import the folder again to add it',
    'does not play on this computer': 'Videos that don’t play on this computer', 'its sound does not play on this computer': 'Videos whose sound doesn’t play on this computer',
  };
  const reasonText = (r) => REASONS[r] || r.charAt(0).toUpperCase() + r.slice(1);
  // which -> [title, intro, the plan's rows]; a row is [path, reason, note].
  const LISTS = {
    waiting: ['Can’t be imported yet', 'AllMyLife can’t import these kinds yet. When a later version can, import the folder again: only what’s missing is copied.', (p) => p.waiting.files.map((x) => [x.path, reasonText(x.reason)])],
    not: ['Won’t be imported', '', (p) => [...p.notImported.files.map((x) => [x.path, reasonText(x.reason)])]],
    unreadable: ['Couldn’t be opened', 'Windows didn’t let AllMyLife look at these, so what’s inside isn’t counted.', (p) => p.unreadable.map((x) => [x.path, reasonText(x.reason)])],
    failed: ['Couldn’t be copied', 'Your originals are still where they were.'],
    already: ['Already in your Personal Media Library', 'They aren’t copied again. With “Keep folders as albums” on, they join their folder’s album.', () => both('already').map((x) => [x])],
    inphotos: ['In Photos already', 'These pictures are in Photos, so they aren’t copied again. To keep one with your documents, select it in Photos and choose Move to Documents.', (p) => p.fresh.docs.inPhotos.map((x) => [x])],
    documents: ['New documents', 'With “Bring in the documents too” on, they go to Documents.', (p) => p.fresh.docs.list.map((x) => [x])],
    docsout: ['Documents, left out', 'To add them, turn on “Bring in the documents too”.', () => docsOf().sort().map((x) => [x])],
    twice: ['Same file twice, kept once', 'Each of these is the same as another file here. AllMyLife keeps one, and it’s in the album of each folder.', () => both('twice').map(([x, twin]) => [x, '', '', twin])],
    links: ['Shortcuts to other places', 'AllMyLife doesn’t follow these. To import what they lead to, add that folder.', (p) => p.links.map((x) => [x])],
    damaged: ['Damaged photos', 'These files were copied as they are, but they can’t be shown. Look for a better copy of them.'],
    deleted: ['Deleted by you before', 'To have them back, open Recently deleted in your Personal Media Library.', () => both('deleted').map((x) => [x])],
    sidecars: ['Edits and notes, kept with their photos', 'Small files from other photo apps. AllMyLife keeps a copy of each.', (p) => p.sidecars.map((x) => [x])],
    check: ['Dates to check', 'These videos only say when the file was saved. That can be the day it was filmed, or years later.', (p) => p.fresh.check.map(([x, d]) => [x, '', dayText(d)])],
    named: ['A date only in the file name', '', (p) => p.fresh.named.map(([x, d]) => [x, '', dayText(d)])],
  };
  async function showList(which, id) {
    if (which === 'albums') {
      const albums = albumFolders();
      const folders = docsIn() ? albumTree(D.plan.fresh.docs.folders) : [];
      const rows = (list) => `<ul class="pim-files">${list.slice(0, 1000).map(([d, name, n]) => `<li style="padding-left:${Math.min(d, 10) * 18}px"><span title="${H.esc(name)}">${H.esc(name)}</span>${n ? `<b>${num(n)}</b>` : ''}</li>`).join('')}</ul>${list.length > 1000 ? `<p class="hint">And ${num(list.length - 1000)} more</p>` : ''}`;
      const title = [albums.length && pl(albums.length, 'album', 'albums'), folders.length && pl(folders.length, 'folder', 'folders')].filter(Boolean).join(' and ');
      if (!albums.length) return dialog(title, 'Each folder of yours becomes a folder in Documents, inside the one it’s in.', rows(folders));
      return dialog(title, `Each folder becomes an album, inside the album of the folder it’s in.${folders.length ? ' Its documents go to a folder of the same name in Documents.' : ''}`, folders.length ? `<h3>Albums in Photos</h3>${rows(albums)}<h3>Folders in Documents</h3>${rows(folders)}` : rows(albums));
    }
    let [title, intro, fromPlan] = LISTS[which];
    let rows;
    if (id) {
      rows = (await LI.files(id, which === 'docsout' ? 'documents' : which)).map((x) => [x.path, ['failed', 'waiting', 'not'].includes(which) ? reasonText(x.why || '') : '', '', x.twin]);
      if (which === 'not') title = 'Not imported';
      if (which === 'docsout') intro = 'To add them, import the folder again and turn on “Bring in the documents too”.';
      if (which === 'already') intro = 'They were in your Personal Media Library before this import, so they weren’t copied again.';
    } else rows = fromPlan(D.plan);
    const groups = new Map();
    for (const r of rows) groups.has(r[1]) ? groups.get(r[1]).push(r) : groups.set(r[1], [r]);
    const CAP = 300; // rows on screen a group; the saved list has them all
    const html = [...groups].sort((a, b) => b[1].length - a[1].length).map(([g, list]) => `${groups.size > 1 ? `<details><summary>${H.esc(g)} <span class="pim-n">${num(list.length)}</span></summary>` : g ? `<h3>${H.esc(g)}</h3>` : ''}<ul class="pim-files">${list.slice(0, CAP).map(([x, , note, twin]) => `<li><span title="${H.esc(x)}">${H.esc(x)}${twin ? `<small>Same as ${H.esc(twin)}</small>` : ''}</span>${note ? `<b>${note}</b>` : ''}</li>`).join('')}</ul>${list.length > CAP ? `<p class="hint">And ${num(list.length - CAP)} more. Save the list to see them all.</p>` : ''}${groups.size > 1 ? '</details>' : ''}`).join('');
    dialog(`${title} <span class="pim-n">${num(rows.length)}</span>`, intro, html, () => `${title}: ${num(rows.length)}\r\n\r\n${rows.map(([x, g, note, twin]) => [x, g, note, twin && `Same as ${twin}`].filter(Boolean).join('\t')).join('\r\n')}\r\n`, title);
  }
  function dialog(title, intro, html, text = null, name = '') {
    ask(`<h2>${title}</h2>${intro ? `<p>${H.esc(intro)}</p>` : ''}<div class="pim-scroll" tabindex="0" aria-label="The list">${html}</div><div class="modal-actions">${text ? '<button type="button" class="btn" data-save>Save list…</button>' : ''}<span class="sp"></span><button type="button" class="btn primary" data-close>Close</button></div>`, { cls: 'pim-dialog' });
    const b = H.$('[data-save]', H.modalCard);
    if (b) b.addEventListener('click', () => {
      const url = URL.createObjectURL(new Blob(['\ufeff', text()], { type: 'text/plain' }));
      Object.assign(document.createElement('a'), { href: url, download: `${name.replace(/[^\p{L}\p{N} ]/gu, '')}.txt` }).click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    });
    H.$('[data-close]', H.modalCard).focus({ preventScroll: true });
  }

  // ─── what the job does to the page ───
  let turn = 0; // goes up when a look is started or given up: an answer to an earlier one is dropped
  let syncing = Promise.resolve();
  let syncAt = 0;
  let layerFor = null; // the import whose Photos layer was made: an Undo of that isn't fought
  // Reads the library again and lets what arrived land on the timeline.
  function sync(id = null) {
    syncAt = Date.now();
    return (syncing = syncing.then(async () => {
      if ((await H.libLoad(false)) !== 'on' || H.Store.blocked) return;
      if (id && layerFor !== id && !H.photosLayer() && [...H.Lib.items.values()].some((it) => it.on_timeline && it.taken && !it.deleted_at && it.origin === `import:${id}`)) {
        layerFor = id;
        H.photosLayer(true);
        H.commit('Add the Photos layer');
      }
      window.LLPhotos.makeDays();
      window.LLPhotos.refresh();
      H.refreshMap(); // (a place given to a photo of a day that was there already)
      H.barCounts();
    }).catch(() => {}));
  }
  // Said out loud now and then, not every number: each quarter of the way, or half a minute; a file that fails, at once.
  let told = { key: '', part: 0, at: 0, failed: 0 };
  function tellAbout(j) {
    const key = `${j.id || ''}${LOOKS.has(j.phase) ? j.phase : 'copy'}`;
    if (told.key !== key) told = { key, part: 0, at: Date.now(), failed: j.failed || 0 };
    const [n, of] = LOOKS.has(j.phase) ? [j.done || 0, j.total || 0] : j.news ? [j.news.done, j.news.total] : [0, 0];
    const part = of ? Math.floor((4 * n) / of) : 0;
    const failed = j.failed || 0;
    if (part <= told.part && failed <= told.failed && Date.now() - told.at < 30000) return;
    const text = LOOKS.has(j.phase) ? scanText(j) : newsText(j.news, false) && `Copied ${newsText(j.news, false)}`;
    told = { key, part, at: Date.now(), failed };
    if (text || failed) said.textContent = [text, failed ? `${pl(failed, 'file', 'files')} couldn’t be copied` : ''].filter(Boolean).join('. ') + '.';
  }
  // Which look was asked for here (the job's look): known after the page was loaded again too, and in no other window. By its
  // id, for another window can have begun another one since.
  const LOOKED = {
    here: '',
    is(id) {
      let its = this.here;
      try {
        its = its || sessionStorage.getItem('allmylife.look');
      } catch {}
      return !!id && its === id;
    },
    set(id) {
      this.here = id;
      try {
        id ? sessionStorage.setItem('allmylife.look', id) : sessionStorage.removeItem('allmylife.look');
      } catch {}
    },
  };
  function heard(s) {
    const was = D.job;
    const j = s.job;
    const looks = s.looksLeft || 0;
    const looksOver = D.looks && !looks;
    const first = !D.heard;
    Object.assign(D, { job: j, looks, state: s.state || 'off', heard: true });
    if (j && j.phase === 'planned') {
      if (D.plan && D.plan.mark === j.mark) D.its = j.look;
      // A look nobody waits for any more (the page was loaded again) is let go, but never another window's.
      if (!D.open) LOOKED.is(j.look) && (LOOKED.set(''), LI.forget({ look: j.look }).catch(() => {}));
      else if (!D.plan || (D.plan.mark !== j.mark && !D.busy)) loadPlan();
      else if (j.problem) D.msg = `${j.problem.replace(/\.$/, '')}.`; // what was to be added
    } else if (j && j.phase === 'error') {
      D.msg = `${String(j.message || 'The folder couldn’t be read').replace(/\.$/, '')}.`;
      D.plan = null;
      D.job = null;
      LOOKED.set('');
      LI.forget({ look: j.look }).catch(() => {});
      if (!D.open) show();
      past();
    } else if (D.plan && !D.busy && (!j || RUNS.has(j.phase))) D.plan = null; // started or let go in another window
    const ran = !!was && RUNS.has(was.phase);
    if (was && was.id && (!j || j.id !== was.id) && H.$('.pim-ask', H.modalCard)) H.closeModal(true); // cancelled in another window: the question was about that one
    const runs = !!j && RUNS.has(j.phase);
    if (ran && !runs) {
      if (H.$('.pim-ask', H.modalCard) && !(j && j.phase === 'paused')) H.closeModal(true); // nothing left to cancel
      sync(was.id || (j && j.id));
      if (j && j.phase === 'done' && j.added) askBackup();
      said.textContent = !j ? '' : j.phase === 'paused' ? pausedText(j).filter(Boolean).join('. ') : j.phase === 'done' ? `Import finished. ${[j.added ? `Added ${whatOf(j.added, j)}` : 'Nothing new was added', j.failed ? `${pl(j.failed, 'file', 'files')} couldn’t be copied` : ''].filter(Boolean).join('. ')}.` : '';
    } else if (runs) {
      if (!ran) said.textContent = j.side === 'doc' ? 'Copying your documents.' : 'Copying your photos and videos.';
      else tellAbout(j);
      if (D.asks && H.$('.pim-asks [data-now]', document)) D.asks();
      if (Date.now() - syncAt > 10000) sync(j.id);
    } else if (looksOver || (looks && Date.now() - syncAt > 10000)) sync(j && j.id);
    else if (first && j && j.id) {
      sync(j.id);
      if (j.phase === 'done') askBackup();
    }
    if (looking()) tellAbout(j);
    draw();
    rest();
  }
  // Nothing under way and nothing showing: the questions to the server stop, until the drawer opens again.
  let stopWatch = null;
  function follow() {
    if (!stopWatch) stopWatch = LI.watch(heard);
  }
  function rest() {
    if (!stopWatch || !D.heard || D.job || D.looks || D.open || D.busy) return;
    stopWatch();
    stopWatch = null;
  }
  function loadPlan() {
    if (D.asking) return;
    const mine = turn;
    const over = () => mine !== turn || !D.open;
    let its = (D.job && D.job.look) || null; // whose plan it is
    D.asking = (async () => {
      try {
        const [plan, fold] = await Promise.all([LI.plan(), LI.folder()]);
        if (over()) return;
        // (Another window's can have come in between: the look is that of this very plan, or nobody's yet.)
        its = D.job && D.job.mark === plan.mark ? D.job.look : null;
        // More on the list: what was chosen so far stays.
        const had = !!D.plan;
        const problem = (D.job && D.job.problem) || '';
        Object.assign(D, { plan, its, fold, side: plan.side || null, msg: problem || (had ? D.msg : '') }, had ? null : { pick: null, adv: false, opt: { ...freshOpt(), documents: !plan.docsAsLast } });
        if (D.pick) await lookAgain();
        if (over()) return;
        work();
        said.textContent = D.calc.n ? `${what(D.calc.photos, D.calc.videos, D.calc.docs)} will be added. Choose how to bring them in.` : 'Nothing new to bring in.';
        // The whole time these pictures cover, in view, and the preview (under your layers) with it.
        if (!had) requestAnimationFrame(() => H.$('#lanesWrap').scrollTo({ top: 1e6 }));
        const c = D.calc;
        if (c.n && c.first && !H.covered()) {
          D.back = D.back || { ...H.S.view };
          const [a, b] = [Date.parse(c.first), Date.parse(c.last) + DAY];
          const pad = Math.max((b - a) * 0.04, 60 * DAY);
          H.animateTo({ start: a - pad, end: b + pad });
        }
      } catch (err) {
        if (over()) return;
        D.msg = err.message;
        D.job = null;
        LOOKED.set('');
        LI.forget({ look: its }).catch(() => {});
      } finally {
        if (mine === turn) {
          D.asking = null;
          draw();
          focusTitle();
        }
      }
    })();
  }

  // ─── opening and closing ───
  const focusTitle = () => {
    const h = H.$('#pimTitle', el);
    if (h && D.open && H.$('#modal').hidden) h.focus({ preventScroll: true });
  };
  function show() {
    const fb = H.$('#fbDrawer');
    if (!fb.hidden) {
      const b = H.$('[data-fbi="close"]', fb);
      if (b) b.click();
      if (!fb.hidden) return H.toast('Finish or cancel the social media import first.'), false;
    }
    D.open = true;
    el.hidden = false;
    H.placeDrawer(); // docked under the timeline, or over the library it was opened from
    follow();
    draw();
    H.requestRender();
    return true;
  }
  function hide({ back = true } = {}) {
    if (!D.open) return;
    const had = el.contains(document.activeElement) || document.body.classList.contains('drawer-over'); // (over a library nothing else can have the keyboard)
    const view = D.back;
    turn++;
    D.asking = null;
    Object.assign(D, { open: false, plan: null, calc: null, look: null, pick: null, msg: '', back: null });
    el.hidden = true;
    el.pimHtml = '';
    el.innerHTML = '';
    el.classList.remove('drop-on');
    H.placeDrawer();
    if (back && view) H.animateTo(view);
    H.requestRender();
    draw();
    if (had) ((!line.hidden && (H.$('button:not([disabled])', line) || line)) || (window.LLPhotos.isOpen() && H.$('#photosWin [data-pw-import]:not([hidden])')) || H.$('#whatWin [data-wc-go="import"]') || H.$('#menuBtn')).focus({ preventScroll: true });
    rest();
  }
  // Opens on the first step. One import at a time: with one under way, its line is what there is to see.
  // still: whether the screen that asked still waits for it (an answer from the app can come after the user moved on).
  async function open({ side = null, still = () => true } = {}) {
    if (!H) return;
    follow();
    const s = await LI.status().catch(() => null);
    if (!still()) return;
    if (s) Object.assign(D, { job: s.job, state: s.state || 'off', looks: s.looksLeft || 0 });
    const j = D.job;
    if (j && (RUNS.has(j.phase) || j.phase === 'paused')) {
      if (D.open) hide();
      draw();
      line.classList.remove('nudge');
      void line.offsetWidth;
      line.classList.add('nudge');
      const b = H.$('.btn.primary:not([disabled]), button:not([disabled])', line);
      if (b) b.focus({ preventScroll: true });
      return H.toast(j.phase === 'paused' ? 'Continue or cancel this import first.' : 'One import at a time. This one is still copying.');
    }
    if (D.open && (D.plan || looking())) return focusTitle();
    if (j && j.phase === 'done') {
      await LI.forget({ id: j.id }).catch(() => {});
      D.job = null;
    }
    if (!still()) return;
    Object.assign(D, { look: null, plan: null, msg: '', side: side === 'doc' ? 'doc' : null });
    if (!show()) return;
    focusTitle();
    await past();
  }
  async function past() {
    D.earlier = await LI.imports().catch(() => D.earlier);
    draw();
  }
  // One of the earlier imports, by its id; null when it isn't there any more.
  async function importOf(id) {
    D.earlier = await LI.imports().catch(() => D.earlier);
    const x = D.earlier.find((y) => y.id === id && y.state !== 'removed') || null;
    if (!x) H.toast('That import isn’t there any more.');
    return x;
  }
  // From elsewhere (the Personal Media Library): what one import brought in, and the question before it is taken back.
  async function details(id) {
    if (!el) return;
    if (D.open && (D.plan || looking() || D.busy)) return H.toast('Finish or cancel the import you’re choosing first.');
    const x = await importOf(id);
    if (!x) return;
    D.look = x;
    askBackup();
    if (!show()) return void (D.look = null);
    focusTitle();
  }
  async function removeById(id) {
    if (!el) return;
    const x = await importOf(id);
    if (x) askRemove(x);
  }
  // Back to the first step.
  function toStart() {
    const view = D.back;
    turn++;
    letGo();
    Object.assign(D, { asking: null, plan: null, calc: null, job: null, msg: '', back: null });
    if (view) H.animateTo(view);
    H.requestRender();
    draw();
    focusTitle();
    past();
  }

  // ─── what the buttons do ───
  // One thing at a time; what goes wrong is said where you are looking.
  async function run(name, fn) {
    if (D.busy) return;
    D.busy = name;
    D.msg = '';
    draw();
    try {
      await fn();
    } catch (err) {
      if (D.open) D.msg = err.message;
      else H.toast(err.message);
    } finally {
      D.busy = '';
      // Another window's plan took this one's place meanwhile (heard, which waits while something is being done here).
      if (D.open && D.plan && D.job && D.job.phase === 'planned' && D.job.mark !== D.plan.mark) loadPlan();
      draw();
      rest();
    }
  }
  // What is picked or dropped joins the list, when there is one.
  const look = (get) => run('pick', async () => {
    const r = await get();
    if (!r) return;
    const mine = ++turn;
    const add = !!D.plan;
    const was = D.job;
    const its = add ? D.its : [...crypto.getRandomValues(new Uint8Array(8))].map((n) => n.toString(16).padStart(2, '0')).join('');
    Object.assign(D, { names: namesOf(r.names), look: null, asking: null, job: { phase: 'listing', look: its } });
    draw();
    const s = await LI.scan(r.token, { add, side: D.side, look: its }).catch((err) => {
      if (mine !== turn) return;
      if (!add) LOOKED.set('');
      D.job = !add ? null : D.job && D.job.phase === 'planned' ? D.job : was; // (planned: heard of since, another window's)
      throw err;
    });
    if (mine === turn && s && s.job) LOOKED.set(s.job.look || '');
  });
  // The place to copy to, looked at again: a folder that came or went can be what was wrong with it.
  const lookAgain = async () => {
    const r = D.pick;
    const now = await LI.lookAt(r.token).catch(() => null);
    if (now && D.pick === r) D.pick = { ...r, ...now };
  };
  // Other folders of the plan come in: every number and the preview follow.
  const change = (how) => run('list', async () => {
    const mine = turn;
    const plan = await LI.choose(how);
    if (mine !== turn || !D.open) return;
    D.plan = plan;
    if (D.job) D.job = { ...D.job, mark: plan.mark };
    if (D.pick) await lookAgain();
    if (mine === turn && D.plan) work();
  });
  function stopAdding() {
    turn++;
    D.asking = null;
    D.job = { phase: 'planned', mark: D.plan.mark, look: D.its };
    LI.stopAdding(D.its).catch(() => {});
    draw();
    focusTitle();
  }
  // Which subfolders come in: ticks in a window of their own; nothing changes before Done.
  function askFolders(name) {
    const { mark } = D.plan;
    const root = treeOf(D.plan.sources.findIndex((s) => s.name === name));
    const all = foldersIn(root);
    const others = D.plan.left.filter((x) => !all.some((n) => n.path === x));
    const left = new Set(D.plan.left.filter((x) => !others.includes(x)));
    const was = [...left].sort().join('\n');
    const shown = new Set(all.length <= 40 ? all.map((n) => n.path) : [root.path]); // unfolded
    const at = new Map(all.map((n) => [n.path, n]));
    const docs = docsIn();
    const count = (x) => x.photos + x.videos + (docs ? x.documents : 0);
    const total = sumOf(all);
    const state = (list) => {
      const on = list.filter(isIn(left)).length;
      return on === list.length ? 'on' : on ? 'some' : 'off';
    };
    const box = (key, label, n, st) => `<label><input type="checkbox" data-tick="${H.esc(key)}" data-k="tick-${H.esc(key)}"${st === 'on' ? ' checked' : ''}${st === 'some' ? ' data-some' : ''}><span>${label}</span></label><b>${n}</b>`;
    const row = (n) => {
      const open = shown.has(n.path);
      const own = count(n);
      const list = foldersIn(n);
      const st = state(list);
      const on = sumOf(list.filter(isIn(left)));
      const name = H.esc(n.name);
      const fold = n.children.length ? `<button type="button" class="pim-fold" data-fold="${H.esc(n.path)}" data-k="fold-${H.esc(n.path)}" aria-expanded="${open}" aria-label="Folders in ${name}">${IC.more}</button>` : '<i></i>';
      // A folder's own photos have a tick of their own when it has folders too.
      const inside = !n.children.length || !open ? '' : `<ul>${own ? `<li><div class="pim-node own"><i></i>${box(`=${n.path}`, 'Directly in this folder', num(own), state([n]))}</div></li>` : ''}${n.children.map(row).join('')}</ul>`;
      return `<li><div class="pim-node">${fold}${box(n.path, name, st === 'some' ? `${num(count(on))} of ${num(count(n.total))}` : num(count(n.total)), st)}</div>${inside}</li>`;
    };
    ask(`<h2>Choose subfolders</h2><p>Untick what you don’t want to bring in. Nothing happens to the folders themselves.</p>
      <div class="pim-ticks"><button type="button" class="link-btn pim-link" data-every="1">Tick all</button><button type="button" class="link-btn pim-link" data-every="">Untick all</button><span class="sp"></span><span data-sum role="status"></span></div>
      <div class="pim-scroll pim-tree"></div><div class="modal-actions"><span class="sp"></span><button type="button" class="btn" data-close>Cancel</button><button type="button" class="btn primary" data-done>Done</button></div>`, { cls: 'pim-dialog' });
    const tree = H.$('.pim-tree', H.modalCard);
    const paint = () => {
      const k = tree.contains(document.activeElement) ? document.activeElement.dataset.k : null;
      const y = tree.scrollTop;
      tree.innerHTML = `<ul>${row(root)}</ul>`;
      for (const x of H.$$('[data-some]', tree)) x.indeterminate = true;
      tree.scrollTop = y;
      const b = k && H.$(`[data-k="${CSS.escape(k)}"]`, tree);
      if (b) b.focus({ preventScroll: true });
      const n = sumOf(all.filter(isIn(left)));
      H.$('[data-sum]', H.modalCard).textContent = `${num(count(n))} of ${total.documents && docs ? pl(count(total), 'file', 'files') : pl(count(total), 'photo or video', 'photos and videos')} ticked`;
    };
    const set = (list, on) => {
      for (const n of list) on ? left.delete(n.path) : left.add(n.path);
      paint();
    };
    tree.addEventListener('change', (e) => {
      const key = e.target.dataset.tick;
      if (key) set(key[0] === '=' && !at.has(key) ? [at.get(key.slice(1))] : foldersIn(at.get(key)), e.target.checked);
    });
    tree.addEventListener('click', (e) => {
      const b = e.target.closest('[data-fold]');
      if (!b) return;
      shown.has(b.dataset.fold) ? shown.delete(b.dataset.fold) : shown.add(b.dataset.fold);
      paint();
    });
    H.$$('[data-every]', H.modalCard).forEach((b) => b.addEventListener('click', () => set(all, !!b.dataset.every)));
    H.$('[data-close]', H.modalCard).addEventListener('click', () => H.closeModal(true));
    H.$('[data-done]', H.modalCard).addEventListener('click', () => {
      H.closeModal(true);
      if ([...left].sort().join('\n') !== was) change({ left: [...others, ...left], mark }).then(() => focusOn(`subs-${name}`));
    });
    paint();
    H.$('input', tree).focus({ preventScroll: true });
  }
  const focusOn = (k) => {
    const b = D.open && H.$('#modal').hidden && el.querySelector(`[data-k="${CSS.escape(k)}"]`);
    if (b && !b.disabled) b.focus({ preventScroll: true });
  };
  // A look, or a plan: nothing was copied. Only the one that shows here: another window may have begun another since.
  const letGo = () => {
    const its = D.plan ? D.its : D.job && D.job.look;
    LOOKED.set('');
    if (its) LI.cancel({ look: its }).catch(() => {});
  };
  async function start() {
    if (D.pick || D.fold.state === 'none') {
      await LI.useFolder(D.pick ? D.pick.token : undefined);
      D.fold = await LI.folder();
      D.pick = null;
    }
    let id = null;
    try {
      ({ id } = await LI.start({ ...D.opt, optimize: optimizes() }, { mark: D.plan.mark }));
    } catch (err) {
      if (!err.need) throw err;
      (optimizes() ? D.plan.opt : D.plan).need = err.need + lessNeed(); // the room went meanwhile: the third column says so
      D.fold = { ...D.fold, free: err.free };
      return;
    }
    LOOKED.set('');
    syncAt = Date.now();
    if (!D.job || D.job.phase === 'planned') D.job = { id, phase: 'preparing', done: 0, total: 0 };
    hide({ back: false }); // stay where the days will land
  }
  const saveFirst = async () => {
    if (await H.saved()) return true;
    H.toast('Your timeline couldn’t be saved, so nothing was removed. Try again once it’s saved.');
    return false;
  };
  const movedText = (n, of) => `${whatOf(n, of)} moved to Recently deleted.`;
  // The albums of what an import brought: called folders when it was only documents.
  const albumWord = (n, { documents = 0 }, albums, the) => `${the}${documents === n ? (albums === 1 ? 'folder' : 'folders') : documents ? (albums === 1 ? 'album' : 'albums and folders') : albums === 1 ? 'album' : 'albums'}`;
  // What it says after photos of an import went to Recently deleted: Undo, or Ctrl + Z, brings them back with their
  // albums and their days.
  function removed(id, { mark }, text) {
    H.undoBeside(id, mark);
    H.toast(text, { label: 'Undo', fn: H.undo });
  }
  async function putBack(id, mark) {
    // What was undone just before (a Restore, say) lands first, or only part of it would come back.
    if (!(await H.saved())) {
      H.toast('Your timeline couldn’t be saved, so nothing was put back. Try again once it’s saved.');
      return false;
    }
    try {
      const r = await LI.putBack(id, mark);
      await sync();
      if (D.open) await past();
      H.toast(r.already ? 'That import is back already.' : `${whatOf(r.back, r)} put back${r.albums ? `, with ${albumWord(r.back, r, r.albums, 'the ')}` : ''}.`);
      return true;
    } catch (err) {
      H.toast(err.message);
      return err.status === 404;
    }
  }
  // A question or a list over the import. Closed again, the keyboard goes back to the button it came from (k), which may
  // have been drawn anew meanwhile; never to the timeline behind.
  function ask(html, opts = {}, k = (document.activeElement && document.activeElement.dataset.k) || '') {
    H.openModal(html, { ...opts, onClose: () => setTimeout(() => {
      const a = document.activeElement;
      const n = D.open ? el : line;
      if (n.hidden || H.covered() || (a && a !== document.body) || !H.$('#modal').hidden) return;
      const b = k && n.querySelector(`[data-k="${CSS.escape(k)}"]`);
      (b && !b.disabled ? b : H.$('#pimTitle', n) || n).focus({ preventScroll: true });
    }, 0) });
  }
  function askCancel() {
    const j = D.job;
    if (!j || !j.id) return;
    // Trying a finished import's failed files again: what came in before is no part of this question.
    if (j.again) {
      ask(`<h2>Stop trying these files again?</h2><p>Everything brought in so far stays, and so does the list of files that couldn’t be copied: you can try them again later. Your originals stay where they are.</p>
        <div class="modal-actions pim-ask"><span class="sp"></span><button type="button" class="btn" data-close>${j.phase === 'paused' ? 'Go back' : 'Keep trying'}</button><button type="button" class="btn danger" data-c="keep">Stop trying</button></div>`);
    } else {
      // Copying goes on while this is asked, so it keeps saying what is true.
      ask(`<h2>Cancel this import?</h2><p data-now></p><div class="modal-actions pim-ask"><button type="button" class="btn" data-c="keep"></button><button type="button" class="btn danger" data-c="remove">Cancel and remove copies</button><span class="sp"></span><button type="button" class="btn" data-close>${j.phase === 'paused' ? 'Go back' : 'Keep importing'}</button></div>`, { cls: 'pim-asks' }, 'cancel');
      const say = () => {
        const n = (D.job && D.job.news) || { done: 0, videos: 0, documents: 0, documentsTotal: 0 };
        const f = (s) => H.$(s, H.modalCard);
        const keep = f('[data-c="keep"]');
        const text = n.done ? `${whatOf(n.done, n).replace(/^([\d,]+) /, '$1 new ')} ${n.done === 1 ? 'has' : 'have'} been copied so far. Keep ${n.done === 1 ? 'it, or move it' : 'them, or move them'} to Recently deleted? Your originals stay where they are.` : `No new ${n.documentsTotal ? 'files' : 'photos or videos'} have been copied yet. Your originals stay where they are.`;
        if (f('[data-now]').textContent !== text) f('[data-now]').textContent = text;
        keep.textContent = n.done ? 'Cancel and keep copies' : 'Cancel import';
        keep.classList.toggle('danger', !n.done);
        f('[data-c="remove"]').hidden = !n.done;
      };
      say();
      D.asks = say;
    }
    H.$('[data-close]', H.modalCard).focus();
    H.$$('[data-c]', H.modalCard).forEach((b) => b.addEventListener('click', () => {
      const remove = b.dataset.c === 'remove';
      H.closeModal(true);
      run('cancel', async () => {
        if (remove && !(await saveFirst())) return;
        const r = await LI.cancel({ remove, id: j.id });
        if (!j.again) D.job = null; // (else it is the finished import again: heard)
        await sync(j.id);
        const kept = [...H.Lib.items.values()].filter((it) => it.origin === `import:${j.id}` && !it.deleted_at); // copying went on while this was asked
        const of = { videos: kept.filter((it) => it.kind === 'video').length, documents: kept.filter(isDoc).length };
        if (r && r.removed) return removed(j.id, r, `Import cancelled. ${movedText(r.removed, r)}`);
        H.toast(j.again ? 'Stopped. Everything brought in so far stays.' : !kept.length ? 'Import cancelled. Nothing new was added.' : !remove ? `Import cancelled. ${whatOf(kept.length, of)} ${kept.length === 1 ? 'stays' : 'stay'} in your Personal Media Library.` : 'Import cancelled. There was nothing to remove.');
      });
    }));
  }
  function askRemove(x) {
    run('removal', async () => {
      if (!(await saveFirst())) return;
      const r = await LI.removal(x.id);
      const k = r.keep;
      const stay = [[k.memory, 'in a memory'], [k.import, 'also brought in by another import'], [k.changed, 'changed by you'], [k.unsure, 'couldn’t be checked for changes just now']].filter(([n]) => n).map(([n, why]) => `<li class="in">${num(n)} ${why}</li>`).join('');
      const go = r.count > 0;
      ask(`<h2>${go ? 'Remove this import?' : 'Nothing to remove'}</h2><p>${go ? `<b>${whatOf(r.count, r)}</b> (${size(r.bytes)}) will move to Recently deleted${r.documents === r.count ? '' : ' and leave your timeline'}.${r.albums ? ` Its ${r.albums === 1 ? '' : `${num(r.albums)} `}${albumWord(r.count, r, r.albums, '')} ${r.albums === 1 ? 'goes' : 'go'} with them, and ${r.albums === 1 ? 'comes' : 'come'} back if you restore ${r.documents ? 'them' : 'the photos'}.` : ''} Your originals aren’t touched.` : k.unsure && !k.memory && !k.import && !k.changed ? 'AllMyLife can’t read these documents just now, so it can’t see whether you changed them. Close the programs that have them open, and connect the drive they’re on.' : 'What’s left of this import is used somewhere else.'}</p>${stay ? `<p class="pim-stay">These stay in AllMyLife:</p><ul class="fbi-lines">${stay}</ul>` : ''}${go ? '<p>To get the space back, empty Recently deleted in your Personal Media Library.</p>' : ''}
        <div class="modal-actions"><span class="sp"></span><button type="button" class="btn${go ? '' : ' primary'}" data-close>${go ? 'Cancel' : 'Close'}</button>${go ? '<button type="button" class="btn danger" data-c>Remove import</button>' : ''}</div>`, {}, 'remove');
      H.$('[data-close]', H.modalCard).focus();
      const yes = H.$('[data-c]', H.modalCard);
      if (yes) yes.addEventListener('click', () => {
        H.closeModal(true);
        run('remove', async () => {
          if (!(await saveFirst())) return;
          const out = await LI.remove(x.id, r.mark);
          if (out.nothing) {
            // (What was left of it was changed, or put in a memory, while this was asked.)
            await past();
            return H.toast('Nothing was removed: what’s left of this import was changed meanwhile, or can’t be read just now.');
          }
          if (D.job && D.job.id === x.id) D.job = null;
          D.look = null;
          await sync();
          await past();
          focusTitle();
          removed(x.id, out, movedText(out.removed, out));
        });
      });
    });
  }
  // On the side where they are: Documents, when it brought nothing else.
  const showThem = (id, { added, documents }) => {
    hide({ back: false });
    window.LLPhotos.showImport(id, { side: added && added === documents ? 'doc' : null });
  };
  function dismiss() {
    LI.forget({ id: D.job && D.job.id }).catch(() => {});
    D.job = null;
    draw();
    rest();
  }
  const ACTS = {
    folder: () => look(() => LI.pickFolder(D.side)),
    files: () => look(() => LI.pickFiles(D.side)),
    more: () => look(() => LI.pickFolder(D.side)),
    morefiles: () => look(() => LI.pickFiles(D.side)),
    subs: (b) => askFolders(b.dataset.name),
    drop: (b) => (D.plan.sources.length > 1 ? change({ remove: b.dataset.name, mark: D.plan.mark }).then(() => focusOn('more')) : toStart()),
    close: () => {
      if (D.plan) {
        letGo();
        D.job = null;
      }
      hide();
    },
    again: toStart,
    stop: () => (D.plan ? stopAdding() : toStart()),
    toggle: (b) => {
      D.opt[b.dataset.opt] = !D.opt[b.dataset.opt];
      if (!D.opt.timeline) D.opt.uncertain = false;
      work();
      draw();
    },
    store: (b) => {
      D.opt.optimize = b.dataset.optimize === 'true';
      draw();
    },
    adv: () => {
      D.adv = !D.adv;
      draw();
      const b = H.$('.pim-adv', el);
      if (D.adv && b) {
        b.scrollIntoView({ block: 'nearest' });
        b.nextElementSibling.scrollIntoView({ block: 'nearest' });
        b.focus({ preventScroll: true });
      }
    },
    target: () => run('pick', async () => {
      const r = await LI.pickTarget();
      if (!r) return;
      D.pick = r;
      draw();
      const w = H.$('.pim-toh ~ .pim-warn', el);
      if (w) w.scrollIntoView({ block: 'nearest' });
    }),
    refold: () => run('fold', async () => {
      D.fold = await LI.folder();
      if (D.pick) D.pick = { ...D.pick, ...(await LI.lookAt(D.pick.token)) };
    }),
    import: () => run('start', start),
    list: (b) => showList(b.dataset.list, b.dataset.id).catch((err) => H.toast(err.message)),
    details: (b) => {
      D.look = D.earlier.find((x) => x.id === b.dataset.id) || null;
      askBackup();
      draw();
      focusTitle();
    },
    remove: () => askRemove(D.look),
    show: () => showThem(D.look.id, D.look.counts),
    retry: () => run('retry', async () => {
      await LI.resume(D.look.id);
      D.job = { id: D.look.id, phase: 'copying', done: 0, total: 0, again: true };
      hide({ back: false });
    }),
    pause: () => run('pause', LI.pause),
    continue: () => run('continue', () => LI.resume(D.job.id)),
    cancel: askCancel,
    seedone: async () => {
      const { id } = D.job;
      await past();
      D.look = D.earlier.find((x) => x.id === id) || null;
      if (D.look && show()) focusTitle();
      else D.look = null;
    },
    showdone: () => {
      const j = D.job;
      dismiss(); // it has said what it had to; Earlier imports has the rest
      showThem(j.id, j);
    },
    // Settings, at the card where the second copy of what was imported is chosen.
    backup: () => {
      if (D.open) hide();
      H.openSettings('safe');
      let tries = 0;
      const find = setInterval(() => {
        const b = H.$('[data-backup]', H.modalCard);
        if (!b && ++tries < 50 && !H.$('#modal').hidden) return;
        clearInterval(find);
        if (!b) return;
        b.scrollIntoView({ block: 'center' });
        b.focus({ preventScroll: true });
      }, 100);
    },
    dismiss,
  };
  // The other import wants this place, and minutes of looking would be lost: asked first. Copying isn't touched by it.
  const choosing = () => D.open && (!!D.plan || looking());
  function askLeave(go) {
    ask(`<h2>Leave this import?</h2><p>What AllMyLife found, and what you chose, is forgotten. Nothing has been copied, and your originals stay where they are.</p>
      <div class="modal-actions"><span class="sp"></span><button type="button" class="btn" data-close>Stay here</button><button type="button" class="btn danger" data-c>Leave it</button></div>`);
    H.$('[data-close]', H.modalCard).focus();
    H.$('[data-close]', H.modalCard).addEventListener('click', () => H.closeModal(true));
    H.$('[data-c]', H.modalCard).addEventListener('click', () => {
      H.closeModal(true);
      letGo();
      D.job = null;
      hide();
      go();
    });
  }

  // ─── dropping ───
  // Files and folders from Windows, on the drawer or on the Personal Media Library: for the side of it that is showing.
  const fromWindows = (e) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  function takeDrops(node, cls, ready, mark = node) {
    node.addEventListener('dragover', (e) => {
      if (!fromWindows(e) || !ready()) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = 'copy';
      mark.classList.add(cls);
    }, true);
    node.addEventListener('dragleave', (e) => node.contains(e.relatedTarget) || mark.classList.remove(cls));
    node.addEventListener('drop', (e) => {
      mark.classList.remove(cls);
      if (!fromWindows(e) || !ready()) return;
      e.preventDefault();
      e.stopPropagation();
      const got = LI.dropped(e.dataTransfer.files); // now: the files are gone after this event
      got.catch(() => {});
      const go = () => D.open && look(() => got);
      D.open ? go() : open({ side: node.dataset.side }).then(go);
    }, true);
  }

  const escape = () => !D.plan && !looking() && !D.busy && ACTS.close();

  function init(host) {
    H = host;
    if (!can) return;
    H.r1 = (v) => Math.round(v * 10) / 10;
    el = Object.assign(document.createElement('section'), { id: 'importDrawer', className: 'fb-drawer fbi pim', hidden: true });
    el.setAttribute('aria-labelledby', 'pimTitle');
    line = Object.assign(document.createElement('section'), { id: 'importStrip', className: 'pim-line', hidden: true, tabIndex: -1 }); // (it takes the keyboard while its buttons are off)
    line.setAttribute('aria-label', 'Import');
    said = Object.assign(document.createElement('p'), { className: 'sr-only', id: 'importSaid' });
    said.setAttribute('role', 'status');
    const fb = H.$('#fbDrawer');
    fb.after(el, line, said);
    for (const n of [el, line]) n.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pim]');
      if (b && !b.disabled) ACTS[b.dataset.pim](b);
    });
    // Esc closes the first step and the details. A look or a choice takes minutes to make again: only Cancel ends it.
    el.addEventListener('keydown', (e) => {
      const r = e.target.closest('.pim-store [role="radio"]');
      if (r && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
        e.preventDefault();
        e.stopPropagation(); // (the timeline moves with the arrows too)
        ACTS.store(H.$('[aria-checked="false"]', r.parentNode));
        return focusOn(`store-${D.opt.optimize}`);
      }
      if (e.key !== 'Escape' || !H.$('#modal').hidden) return;
      e.preventDefault();
      e.stopPropagation();
      escape();
    });
    const takes = () => D.open && !D.look && !D.busy && !D.asking && !noLibrary() && !looking();
    takeDrops(el, 'drop-on', takes);
    takeDrops(H.$('#drawerDim'), 'drop-on', takes, el); // beside it, over the library
    takeDrops(H.$('#photosWin'), 'pim-over', () => D.state === 'on' && !D.busy);
    // The social media import uses the same place: opening it closes this one.
    new MutationObserver(() => {
      if (fb.hidden || !D.open) return;
      if (D.plan || looking()) letGo();
      hide();
    }).observe(fb, { attributes: true, attributeFilter: ['hidden'] });
    // Settings closed: a backup may have been set up there.
    new MutationObserver(() => H.$('#modal').hidden && D.backup === false && askBackup()).observe(H.$('#modal'), { attributes: true, attributeFilter: ['hidden'] });
    follow();
  }

  window.LLImportDrawer = {
    init,
    preview: () => (el ? preview() : null),
    ready: () => !!el, // (in a browser there is no drawer)
    details,
    askRemove: removeById,
    putBack,
    choosing,
    askLeave,
    escape,
    // For the checks: where it is.
    state: () => ({ open: D.open, sources: D.plan && D.plan.sources.map((s) => s.name), left: D.plan && D.plan.left, side: D.side, step: D.look ? 'details' : looking() ? 'scan' : D.plan ? 'choose' : 'start', job: D.job, looks: D.looks, calc: D.calc, busy: D.busy, msg: D.msg }),
  };
  if (can) LI.open = open;
})();
