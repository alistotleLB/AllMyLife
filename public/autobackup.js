/* AllMyLife: backing up by itself (window.LLAuto; Settings, Your backup; the desktop app only).
 *
 *   When: once a day, week or month has passed since the last backup, a person's own included, the first time AllMyLife is
 *   open. Looked at every minute. What runs is what "Back up everything" runs: the timeline's file (exportData, app.js) and
 *   the photos' half (keep.js), each only when it is due. Quiet unless something goes wrong; a drive that isn't there is
 *   waited for.
 *   Where: the photos' own backup folder; while there are no photos yet, a folder of its own, which they join later.
 *   How often, where, which files it made and which old ones go: electron/autobackup.cjs.
 */
(function () {
  'use strict';
  const D = window.allmylifeDesktop && window.allmylifeDesktop.backup && window.allmylifeDesktop.backup.auto;
  const MINUTE = 60000;
  const HOUR = 60 * MINUTE;
  const DAY = 24 * HOUR;
  const CHOICES = [['off', 'Off'], ['day', 'Every day'], ['week', 'Every week'], ['month', 'Every month']];
  const LATE = { day: 7 * DAY, week: 28 * DAY, month: 75 * DAY }; // so old that the line under the header says it

  let H = null; // what app.js shares
  let A = null; // the last answer: { every, place }
  let going = null; // one that is under way: { t: its file's ?t=, file, photos: '' | 'going' | 'done' | 'no', since, stopped }
  let notBefore = 0; // it failed, or was stopped: not again until then
  let waits = 0; // …and how long that was, for a clock that is put right meanwhile
  const hold = (until) => ((notBefore = until), (waits = until - clock()));
  let stopped = false; // …and which of the two
  let tries = 0; // how often the photos' half didn't get everything: again after an hour, three times at most
  let said = false; // that it failed was said already
  let looking = false;
  let shift = 0; // tests: days that went by
  let wrong = ''; // what the last press couldn't do

  const clock = () => Date.now() + shift;
  const card = () => H.$('[data-autobackup]', H.modalCard);
  const on = () => !!A && A.every !== 'off';
  const away = () => !!A && !!A.place && !A.place.there; // (another drive can have its letter now: nobody knows what is on it)
  // The start of the day from which the next one is due.
  function after(ms, every) {
    const d = new Date(ms);
    if (every !== 'month') return new Date(d.getFullYear(), d.getMonth(), d.getDate() + (every === 'day' ? 1 : 7)).getTime();
    const last = new Date(d.getFullYear(), d.getMonth() + 2, 0).getDate(); // (31 January: the end of February)
    return new Date(d.getFullYear(), d.getMonth() + 1, Math.min(d.getDate(), last)).getTime();
  }
  // Both halves: when each was last backed up (0: never, or its file has gone). A time still to come was a wrong clock.
  function halves(now = clock()) {
    const was = (ms) => (ms > 0 && ms < now + DAY ? ms : 0);
    const last = H.last();
    const p = window.LLKeep.half();
    return { file: { at: was(last && (!last.gone || away()) ? last.at : 0) }, photos: p && p.files && p.reach ? { at: was(p.at), busy: p.busy, mirror: p.mirror } : null };
  }
  const nextOf = (h) => Math.min(...[h.file, h.photos].filter(Boolean).map((x) => (x.at ? after(x.at, A.every) : 0)));
  // What has to run now, or null. The half that isn't due goes along, unless it was done today.
  function due(now = clock()) {
    const h = halves(now);
    if (!on()) return null;
    if (now < nextOf(h)) return tries && h.photos && now >= notBefore ? { file: false, photos: true, busy: h.photos.busy } : null;
    const today = new Date(now).setHours(0, 0, 0, 0);
    return { file: h.file.at < today, photos: !!h.photos && h.photos.at < today, busy: !!h.photos && h.photos.busy };
  }
  // Nothing worth a backup, or not the moment for one. An empty timeline is never backed up over a full one's files.
  const ready = () => H.ready() && window.LLKeep.known();

  async function look() {
    const got = await D.get().catch(() => null);
    if (got) A = got;
    return !!got;
  }
  async function tick() {
    if (looking) return;
    if (going) {
      // (Nothing said how it ended: it isn't waited for for ever.)
      if (Date.now() - going.since > 3 * MINUTE && !H.busy() && !window.LLKeep.busy()) end();
      return;
    }
    if (!ready()) return;
    looking = true;
    try {
      if (!(await look()) || !on()) return;
      if (notBefore - clock() > waits) notBefore = 0; // (the clock was wrong when it was set)
      await H.ask();
      await window.LLKeep.fresh('there');
      const what = due();
      if (!what || clock() < notBefore || !A.place || !A.place.there || what.busy || H.busy() || window.LLKeep.busy() || going || !ready()) return;
      await run(what);
    } finally {
      looking = false;
      H.refresh();
    }
  }
  async function run({ file, photos }) {
    going = { t: '', file: file ? 'going' : '', photos: photos ? 'going' : '', since: Date.now(), stopped: false };
    H.refresh();
    const mine = going;
    if (photos && mine.photos === 'going') {
      // (No backup of them yet: they join the folder that was chosen before there were any.)
      const token = A.place.mirror ? null : await D.here().catch(() => null);
      const no = !A.place.mirror && !token ? { status: 409 } : await window.LLKeep.runAlone(token);
      if (no && [409, 423, 503].includes(no.status)) return later(); // an import, say
      if (no) {
        wrong = no.message;
        mine.photos = 'no';
      }
    }
    await saveFile(mine);
  }
  async function saveFile(mine) {
    if (going !== mine) return;
    if (mine.file === 'going') {
      const r = await H.file({ begun: (t) => (mine.t = t) }).catch((err) => ({ ok: false, msg: err.message }));
      if (going !== mine) return;
      if (r.later && !mine.photos) return later(); // (its drive went, or your last change isn't saved yet)
      if (!r.ok) {
        mine.file = 'no';
        if (!r.later) sayNot();
      }
    }
    settle();
  }
  function later() {
    going = null;
    stopped = false;
    hold(clock() + 5 * MINUTE);
    H.refresh();
  }
  const settle = () => going && going.file !== 'going' && going.photos !== 'going' && end();
  function end() {
    const { file, photos, stopped: by } = going;
    going = null;
    stopped = by;
    if (photos) tries = photos === 'no' && !by ? tries + 1 : 0;
    const bad = file === 'no' || photos === 'no';
    const tomorrow = new Date(clock()).setHours(24, 0, 0, 0);
    if (by) hold(tomorrow); // the person stopped it
    else if (tries > 3) (tries = 0), hold(tomorrow); // (what is due then goes on; the rest waits for the next one)
    else if (bad) hold(clock() + HOUR);
    else {
      notBefore = 0;
      said = false;
      wrong = '';
    }
    look().then(H.refresh);
  }
  function sayNot() {
    if (said) return;
    said = true;
    if (!shows()) H.toast('The automatic backup wasn’t made.', { label: 'See why', fn: () => H.openSettings('safe') });
  }
  const shows = () => {
    const el = card();
    return !!el && el.getClientRects().length > 0;
  };

  // ─── choosing ───
  const EVERY = { day: 'Every day', week: 'Every week', month: 'Every month' };
  async function choose(every) {
    if (every === A.every) return;
    if (every !== 'off' && !A.place) return A.place === null ? folder(every) : undefined;
    try {
      A = (await D.every(every)) || A;
      wrong = '';
    } catch {
      wrong = 'AllMyLife couldn’t save that. Try again.';
    }
    notBefore = 0;
    H.refresh();
    tick();
  }
  // Asks where. What is chosen gets a whole backup at once.
  async function folder(every, k = `auto-${every}`) {
    const got = await window.LLKeep.autoFolder(k, (at, parts) => `<h2>Back up here automatically?</h2>${at}<p>${EVERY[every]}, while it’s open, AllMyLife saves your timeline here${parts ? ` and copies the ${parts} the backup doesn’t have yet` : ''}. The first backup starts now.</p><p>It keeps the 5 newest timeline files it made by itself and deletes the older ones. Backups you made yourself are never deleted.</p>`);
    wrong = (got && got.wrong) || '';
    if (!got || got.wrong || going) return H.refresh();
    const mine = (going = { t: '', file: 'going', photos: got.photos ? 'going' : '', since: Date.now(), stopped: false });
    const no = got.photos ? await window.LLKeep.runAlone(got.token) : await D.place(got.token).then((r) => (r && r.error ? { message: r.error } : null), (err) => err);
    if (no) {
      going = null;
      wrong = no.message;
      return H.refresh();
    }
    try {
      A = (await D.every(every)) || A;
    } catch {
      going = null; // (what has begun to be copied is an ordinary backup)
      wrong = 'AllMyLife couldn’t save that. Try again.';
      return H.refresh();
    }
    notBefore = 0;
    H.refresh();
    await saveFile(mine);
  }

  // ─── what it says ───
  const dayText = (ms) => new Date(ms).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  function state() {
    if (!on()) return '<p class="set-note">Choose how often, then pick a folder on another drive. AllMyLife does the rest.</p>';
    const { esc, shortPath } = H;
    if (H.empty()) return '<p class="set-note">The first backup is made once there is something to back up.</p>';
    if (A.place === undefined) return '<p class="set-note">Nothing is backed up by itself while your Personal Media Library can’t be opened.</p>';
    if (!A.place) return '<p class="ab-wait"><b>It needs a folder.</b> Nothing is backed up by itself until you choose one.</p><p class="set-note"><button type="button" class="link-btn small" data-k="auto-folder">Choose a folder…</button></p>';
    const now = clock();
    const what = due(now);
    const line = going ? '<p class="set-note">Backing up now. You can go on using AllMyLife.</p>'
      : what && !A.place.there ? '<p class="ab-wait"><b>Waiting for your backup drive.</b> Connect it, and the backup starts by itself.</p>'
        : what && now < notBefore && !stopped ? '<p class="set-note">AllMyLife tries again by itself in a while.</p>'
          : what && now >= notBefore ? '<p class="set-note">The next backup starts in a moment.</p>'
            : `<p class="set-note">Next backup: from ${dayText(Math.max(nextOf(halves(now)), what ? notBefore : 0))}, while AllMyLife is open.</p>`;
    return `${line}<p class="set-note"><span title="${esc(A.place.dir)}">In ${esc(shortPath(A.place.dir, 46))}</span> · <button type="button" class="link-btn small" data-k="auto-folder"${going || H.busy() || window.LLKeep.busy() ? ' disabled' : ''}>Change folder…</button></p>`;
  }
  function html() {
    if (!D || !A) return '';
    const off = going || window.LLKeep.asking();
    return `<div class="ab"><h5 id="setAutoH">Back up automatically</h5><div class="seg" role="group" aria-labelledby="setAutoH">${CHOICES
      .map(([v, t]) => `<button type="button" data-k="auto-${v}" class="${A.every === v ? 'on' : ''}" aria-pressed="${A.every === v}"${off ? ' disabled' : ''}>${t}</button>`)
      .join('')}</div>${wrong ? `<p class="form-err" role="alert">${H.esc(wrong)}</p>` : ''}${state()}</div>`;
  }
  function paint() {
    const el = H && D && card();
    if (!el) return;
    const now = html();
    if (el.shownHtml === now) return;
    const had = el.contains(document.activeElement) ? document.activeElement.dataset.k : el.wants;
    el.innerHTML = now;
    el.shownHtml = now;
    el.wants = '';
    if (!had) return;
    const idle = !document.activeElement || document.activeElement === document.body || document.activeElement === H.modalCard;
    const b = idle && H.$(`[data-k="${had}"]:not(:disabled)`, el);
    if (b) b.focus({ preventScroll: true });
    else if (idle) {
      el.wants = had;
      H.modalCard.focus({ preventScroll: true }); // (never out of the window)
    }
  }
  // "7 weeks": how old, in the words of the line under the header.
  function age(ms) {
    const d = Math.floor(ms / DAY);
    const [n, one] = d < 14 ? [d, 'day'] : d < 63 ? [Math.floor(d / 7), 'week'] : [Math.floor(d / 30.44), 'month'];
    return `${n} ${one}${n === 1 ? '' : 's'}`;
  }
  // The last backup is much older than what was chosen: said under the header, or ''.
  function late(now = clock()) {
    if (!D || !H || !on() || !A.place || going) return '';
    const h = halves(now);
    const ats = [h.file, h.photos].filter((x) => x && x.at).map((x) => x.at);
    const old = ats.length ? now - Math.min(...ats) : 0;
    if (old < LATE[A.every]) return '';
    return `Your last backup is ${age(old)} old.${A.place.there ? '' : ' Connect your backup drive, and it starts by itself.'}`;
  }

  function init(host) {
    H = host;
    if (!D || H.Store.mode !== 'server' || H.example) return;
    H.modalCard.addEventListener('click', (e) => {
      const b = e.target.closest('[data-autobackup] [data-k]');
      if (!b || b.disabled) return;
      const what = b.dataset.k.slice(5);
      if (what === 'folder') folder(A.every, 'auto-folder');
      else choose(what);
    });
    look().then(H.refresh);
    setTimeout(tick, MINUTE); // (not in the way of the start)
    setInterval(tick, MINUTE);
    window.__allmylifeAuto = { tick, look, state: () => ({ A, going, notBefore, tries, late: late() }), again: (ms = 0) => (notBefore = ms), after, age, late: (now) => late(now), shift: (days) => ((shift = days * DAY), H.refresh()) };
  }

  window.LLAuto = {
    init,
    html: () => (D ? '<div data-autobackup></div>' : ''),
    paint,
    // Settings opened: how it stands now (its drive may have come).
    shown: () => D && H && H.Store.mode === 'server' && look().then(H.refresh),
    going: () => !!going,
    on: () => !!D && on(), // (then it says itself what it waits for)
    late,
    waits: () => !!D && on() && away(),
    needsYou: () => !!D && on() && A.place === null,
    // Its own backup file: how it ended → true when that was one of these (then nothing more is said).
    owns: (t) => !!going && !!t && t === going.t,
    fileEnded(how) {
      if (!going || going.file !== 'going') return;
      going.file = how === 'completed' ? 'done' : 'no';
      if (how === 'cancelled') going.stopped = true;
      else if (how !== 'completed') sayNot();
      settle();
    },
    // The photos' half of it ended (keep.js) → true: nothing has to be said.
    photosEnded(ok, why) {
      if (!going || going.photos !== 'going') return null;
      going.photos = ok ? 'done' : 'no';
      if (why === 'you') going.stopped = true;
      const quiet = ok || said || why === 'you';
      if (!ok && why !== 'you') said = true;
      settle();
      return quiet;
    },
    // "Stop backing up here": it has no folder any more.
    async off() {
      if (!D || !on()) return false;
      A = (await D.every('off').catch(() => null)) || A;
      H.refresh();
      return A.every === 'off';
    },
  };
})();
