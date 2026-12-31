/* AllMyLife: looking after the imported photos and videos (window.LLKeep).
 *
 *   Settings, Keeping your memories safe: three cards. Where the Photos and Videos folder is, moving it, what to do
 *   with the old copies, and what to do when its drive is away; optimizing the photos that are in it already; and
 *   the backup of its photos and videos. backup() is the one answer to "is that folder backed up?": the backup file’s
 *   card, the messages after a backup and the question before optimizing all say what it says.
 *   Check library (photos.js): the check of what is inside the files, checkInto().
 *
 * All the work is the server's (lib/keep.cjs, through LLLibImport.keep). This file asks how it stands (often while
 * something runs, now and then while a card shows, not at all otherwise), draws it, and asks before anything is
 * copied or deleted. A job goes on when Settings is closed; a message says how it ended.
 */
(function () {
  'use strict';
  const LI = window.LLLibImport;
  const K = LI.keep;
  const { num, pl, size, sizeOf, what, timeLeft } = LI.words;
  const IDLE = new Set(['paused', 'stopped', 'done']);
  const MOVES = new Set(['move', 'bring']);

  let H = null; // what app.js shares
  let st = null; // the last answer
  let timer = null;
  let err = null; // what the last press couldn't do: { at: 'folder' | 'mirror' | 'check', text }
  let doing = false; // a press is being answered (or the card it was made on, while what it needs is looked up)
  let from = null; // where a question was opened: { k: its button, top: how far the page was scrolled }
  let told = ''; // the ended job that was said already
  let saw = 0; // the ended job (its n) whose result has been on screen: it can be let go when that closes
  let checkBox = null; // { el, nameFor }: the full check in Check library

  const card = () => H.$('[data-keep-cards]', H.modalCard);
  const job = () => (st && st.job) || null;
  const runs = (j = job()) => !!j && !IDLE.has(j.phase);
  const checkShows = () => !!checkBox && checkBox.el.isConnected;
  // Really on screen: Settings can be open on another of its pages.
  const visible = (el) => !!el && el.isConnected && el.getClientRects().length > 0;
  // How many of each there are, for all that is counted here: "240 photos, 3 videos and 12 documents".
  const items = (f) => what(f.files - f.videos - (f.documents || 0), f.videos, f.documents);
  // The same without numbers. Documents are named once there are any in the folder.
  const things = () => (st && st.folder && st.folder.documents ? 'photos, videos and documents' : 'photos and videos');
  const path = (p) => H.pathBox(p);
  const FOLDER = 'Photos and Videos folder';
  const btn = (k, label, cls = 'btn', name = '') => `<button type="button" class="${cls}" data-k="${k}"${name ? ` aria-label="${name}"` : ''}${doing ? ' disabled' : ''}>${label}</button>`;
  const link = (k, label) => btn(k, label, 'link-btn');
  const acts = (...b) => (b.some(Boolean) ? `<div class="set-acts">${b.filter(Boolean).join('')}</div>` : '');
  const note = (t) => (t ? `<p class="set-note">${t}</p>` : '');
  const wrongAt = (at) => (err && err.at === at ? `<p class="form-err" role="alert">${H.esc(err.text)}</p>` : '');
  // Names of files something went wrong with: [{ rel | file }], of n. of: what the job's result calls them (the server
  // sends the first ones; "Show all" and "Copy the list" ask for the rest).
  const nameOf = (x) => H.esc(x.rel || x.file);
  const names = (list, n, of, name = nameOf) =>
    list && list.length ? `<details class="keep-list" data-of="${of}"><summary>See the list</summary><ul tabindex="0" aria-label="Files">${list.map((x) => `<li>${name(x)}</li>`).join('')}</ul><p class="keep-list-acts">${n > list.length ? link('listAll', `Show all ${num(n)}`) : ''}${link('listCopy', 'Copy the list')}</p></details>` : '';
  const box = (id, icon, title, body, bad = false) => `<section class="set-card${bad ? ' bad' : ''}" aria-labelledby="keepT-${id}">${icon}<div${bad ? ' role="alert"' : ''}><h4 class="set-card-t" id="keepT-${id}">${title}</h4>${body}</div></section>`;

  // ─── a job under way: its bar and its numbers, filled in without drawing the card again ───
  const bar = '<div class="update-bar set-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" data-k-bar><i></i></div><p class="set-note" data-k-how></p>';
  function how(j) {
    if (j.phase === 'stopping') return 'Finishing the last file…';
    if (j.phase === 'looking') return j.done ? `Looking at the files: ${num(j.done)}` : 'Looking at the files…';
    if (j.phase === 'finishing') return 'Switching to the new folder. This takes a moment.';
    if (j.phase === 'removing' || j.phase === 'deleting') return `${num(j.done)} of ${pl(j.total, 'file', 'files')}`;
    if (j.phase === 'optimizing') return [`${num(j.done)} of ${photosN(j.total)}`, j.saved > 1e6 ? `${size(j.saved)} freed so far` : '', timeLeft(j.secondsLeft)].filter(Boolean).join(' · ');
    return [`${num(j.done)} of ${pl(j.total, 'file', 'files')}`, sizeOf(j.bytes || 0, j.bytesTotal || 0), timeLeft(j.secondsLeft)].filter(Boolean).join(' · ');
  }
  function fill(root) {
    const j = job();
    const b = H.$('[data-k-bar]', root);
    if (!j || !b) return;
    const share = j.phase === 'finishing' ? 1 : j.bytesTotal ? j.bytes / j.bytesTotal : j.total ? j.done / j.total : 0;
    const pc = Math.floor(100 * Math.min(1, share || 0));
    b.firstChild.style.width = `${pc}%`;
    b.setAttribute('aria-valuenow', String(pc));
    b.setAttribute('aria-label', WORK[j.kind] || 'Progress');
    H.$('[data-k-how]', root).textContent = how(j);
  }

  // ─── the folder ───
  const WORK = { move: 'Moving', bring: 'Bringing back', clear: 'Deleting', mirror: 'Backing up', trim: 'Deleting', check: 'Checking', optimize: 'Optimizing' };
  const titleOf = (kind) => ({ move: `Moving your ${things()}`, bring: `Bringing your ${things()} back`, clear: 'Deleting the old copies' })[kind];
  // A move that stopped: what happened, then what to do. safe: said when nothing is wrong with what they have.
  function paused(j, bring) {
    const r = j.result || {};
    const from = bring ? 'The backup' : 'Your Photos and Videos folder';
    const room = r.need && r.free != null ? `It needs ${size(r.need - r.free)} more. ` : '';
    return {
      you: ['Paused', ''],
      closed: ['Paused when AllMyLife closed', ''],
      moving: ['Paused while your memories moved', ''],
      restore: ['Paused while a backup was restored', ''],
      full: ['The new drive is full', `${room}Free some space there, then continue.`],
      'source-gone': [`${from} can’t be reached`, 'Connect its drive, then continue.'],
      'target-gone': ['The new folder can’t be reached', 'Connect its drive, then continue.'],
      failed: [`${pl(r.failed || 0, 'file', 'files')} couldn’t be copied`, `${r.failed === 1 ? 'It may be' : 'They may be'} open in another program. Continue to try again.${names(r.names, r.failed, 'names')}`],
      different: ['The new folder has other files with the same names', `Nothing was written over them. Cancel, then pick an empty folder.${names(r.names, r.different, 'names')}`],
      back: ['Your Photos and Videos folder is there again', 'Nothing has to be brought back. Cancel to go on with that folder.'],
      link: ['The new folder has a shortcut to another place in it', 'Cancel, then pick an empty folder.'],
    }[j.why] || ['It stopped before it finished', 'Try to continue. If it stops again, cancel and pick another folder.'];
  }
  const short = (j) => j.kind === 'bring' && j.phase === 'done' && !!j.result && !!(j.result.lacking || j.result.damaged || j.result.older || j.result.another);
  // Copies a cancelled move left, because they may be the only ones.
  function leftCopies(j) {
    if (!j || !['only', 'kept'].includes(j.why)) return '';
    const r = j.result || {};
    return `<div class="keep-p">${j.why === 'only' ? 'The move was cancelled. The folder the copies were made from can’t be reached, so they may be the only ones. They stay in:' : `The move was cancelled. ${pl(r.kept, 'copy stays', 'copies stay')} in the new folder, because the original is gone or has changed:`}</div>${path(j.dir)}${names(r.names, r.kept, 'names')}`;
  }
  function folderHtml() {
    const { folder: f, move, old, mirror, desktop } = st;
    const j = job();
    const I = H.icons;
    if (j && runs(j) && (MOVES.has(j.kind) || j.kind === 'clear')) {
      const cancel = j.kind === 'clear' ? btn('stop', 'Stop') : ['removing', 'stopping', 'finishing'].includes(j.phase) ? '' : `${btn('stop', 'Pause')}${link('cancel', 'Cancel…')}`;
      const title = j.phase === 'removing' ? 'Cancelling: removing the new copies' : titleOf(j.kind);
      return box('folder', I.folder, title, `${move ? `${note('To')}${path(move.dir)}` : ''}${bar}${MOVES.has(j.kind) && j.phase !== 'removing' ? note('You can go on using AllMyLife.') : ''}${acts(cancel)}${wrongAt('folder')}`);
    }
    if (move) {
      const p = j && MOVES.has(j.kind) && j.phase === 'paused' ? paused(j, move.bring) : ['Paused', ''];
      const calm = !p[1];
      return box('folder', calm ? I.folder : I.warn, calm ? `${titleOf(move.bring ? 'bring' : 'move')}: ${p[0].toLowerCase().replace('allmylife', 'AllMyLife')}` : p[0],
        `${p[1] ? `<div class="keep-p">${p[1]}</div>` : ''}${note('To')}${path(move.dir)}${note(move.bring ? 'The backup isn’t changed.' : 'Until it’s finished, AllMyLife keeps using the folder you have now.')}${desktop ? acts(j && j.why === 'back' ? '' : btn('goOn', 'Continue', 'btn primary'), link('cancel', move.bring ? 'Cancel…' : 'Cancel the move…')) : note('Continue it in the AllMyLife desktop app.')}${wrongAt('folder')}`, !calm);
    }
    if (f.state === 'gone')
      return box('folder', I.warn, 'Your Photos and Videos folder can’t be reached', `${path(f.dir)}<p>${f.files ? `It’s where AllMyLife keeps your ${items(f)}. ` : ''}Connect its drive. If the folder is somewhere else now, choose it.</p>${mirror ? note(`Is it lost? Your backup${mirror.at ? ` from ${H.stampText(mirror.at ? Date.parse(mirror.at) : 0)}` : ''} can bring them back.`) : ''}${desktop ? acts(btn('find', 'Choose the folder…'), link('bring', 'Bring them back from a backup…')) : ''}${leftCopies(j)}${wrongAt('folder')}`, true);
    let more = '';
    if (old) {
      more = `<div class="keep-old"><p>The old copies are still here:</p>${path(old.dir)}${note(old.there ? 'AllMyLife doesn’t use them any more. Delete them to free the space, or keep them as an extra copy.' : 'Connect its drive to delete them.')}${acts(old.there ? btn('oldDelete', 'Delete the old copies…') : '', link('oldKeep', 'Keep them'))}</div>`;
    }
    const kept = j && j.kind === 'clear' && j.result;
    if (kept && kept.kept) more += `<div class="keep-p">${pl(kept.kept, 'file stays', 'files stay')} in the old folder: not in the new one, not the same there, or open in another program.${names(kept.names, kept.kept, 'names')}</div>`;
    else if (kept && j.phase === 'stopped' && j.why !== 'you') more += `<div class="keep-p">Deleting stopped: ${j.why === 'source-gone' ? 'the old folder' : j.why === 'target-gone' ? 'your Photos and Videos folder' : 'one of the folders'} can’t be reached.</div>`;
    const back = j && j.kind === 'bring' && j.phase === 'done' && j.result;
    if (back && back.lacking) more += `<div class="keep-p">${pl(back.lacking, 'file wasn’t', 'files weren’t')} in the backup, so ${back.lacking === 1 ? 'it is' : 'they are'} still missing.${names(back.lackingNames, back.lacking, 'lackingNames')}</div>`;
    if (back && back.damaged) more += `<div class="keep-p">${pl(back.damaged, 'file', 'files')} came back, but ${back.damaged === 1 ? 'isn’t as it was' : 'aren’t as they were'} stored: damaged in the backup.${names(back.damagedNames, back.damaged, 'damagedNames')}</div>`;
    // Documents whose newest version never reached the backup: what came back is whole, but another version.
    if (back && back.older) more += `<div class="keep-p">${pl(back.older, 'document', 'documents')} came back without your last edits: the backup was made before them.${names(back.olderNames, back.older, 'olderNames')}</div>`;
    if (back && back.another) more += `<div class="keep-p">${pl(back.another, 'document', 'documents')} came back in another version than you had: that is the one the backup held.${names(back.anotherNames, back.another, 'anotherNames')}</div>`;
    more += leftCopies(j);
    if (j && j.why === 'left') more += note('The move was cancelled, but the new folder couldn’t be reached. The copies made there are still in it, and you can delete that folder.');
    return box('folder', I.folder, `Your ${FOLDER}`, `${path(f.dir)}${note([f.files ? `${items(f)}, ${size(f.bytes)}` : 'Nothing in it now', f.free != null ? `${size(f.free)} free on this drive` : ''].filter(Boolean).join(' · '))}${note(!f.deleted ? '' : f.deleted === f.files ? 'All of it is in Recently deleted.' : `${num(f.deleted)} of them ${f.deleted === 1 ? 'is' : 'are'} in Recently deleted.`)}${desktop ? acts(btn('show', 'Show in File Explorer'), old ? '' : btn('move', 'Move to another folder…')) : old ? '' : note('Move it in the AllMyLife desktop app.')}${more}${wrongAt('folder')}`);
  }

  // ─── the photos already in it, optimized ───
  const photosN = (n) => pl(n, 'photo', 'photos');
  const saved = (r) => (r && r.photos ? `${photosN(r.photos)} optimized${size(r.now) === size(r.was) ? '' : `: ${size(r.now)} instead of ${size(r.was)}`}` : '');
  const about = (n) => size(n).replace(/^(?!under)/, 'about ');
  function halted(j) {
    return {
      you: ['Paused', ''],
      closed: ['Paused when AllMyLife closed', ''],
      moving: ['Paused while your memories moved', ''],
      restore: ['Paused while a backup was restored', ''],
      full: ['The drive is full', 'Free some space on the drive your photos are on, then continue.'],
      'source-gone': ['Your Photos and Videos folder can’t be reached', 'Connect its drive, then continue.'],
      'backup-gone': ['The backup of these photos can’t be reached', 'Connect its drive, then continue. Each full-size photo is compared with its copy there before it goes.'],
      'in-use': ['Some of the full-size photos are open in another program', 'They are optimized, but the full-size files couldn’t be removed. Close the other program, then continue.'],
      'no-tool': ['The optimizer couldn’t start on this computer', 'Security software may be blocking it. Your photos stay as they are.'],
    }[j ? j.why : 'you'] || ['It stopped before it finished', 'Try to continue.'];
  }
  function optimizeHtml() {
    const { optimize: o, folder: f, move, old, desktop } = st;
    const j = job();
    const I = H.icons;
    const mine = j && j.kind === 'optimize';
    if (mine && runs(j)) return box('optimize', I.photo, 'Optimizing your photos', `${bar}${note('You can go on using AllMyLife.')}${acts(j.phase === 'stopping' ? '' : btn('stop', 'Pause'), j.phase === 'stopping' ? '' : link('optimizeEnd', 'Stop…'))}${wrongAt('optimize')}`);
    if (o.on) {
      const [title, what] = halted(mine ? j : null);
      const wait = move ? 'You can continue once the move is finished.' : old ? 'Decide about the old copies above, then continue.' : runs(j) ? 'You can continue once the other job is done.' : '';
      return box('optimize', what ? I.warn : I.photo, what ? title : `Optimizing your photos: ${title.toLowerCase().replace('allmylife', 'AllMyLife')}`,
        `${what ? `<div class="keep-p">${what}</div>` : ''}${note(saved(o.on))}${note(o.photos ? `${photosN(o.photos)} still to do.` : '')}${note(wait)}${desktop ? acts(wait || f.state !== 'ok' ? '' : btn('goOn', 'Continue', 'btn primary'), link('optimizeEnd', 'Stop…')) : note('Continue it in the AllMyLife desktop app.')}${wrongAt('optimize')}`, !!what);
    }
    const r = mine && ['done', 'stopped'].includes(j.phase) && j.result;
    let more = '';
    if (r) {
      more = note(saved(r) ? `${saved(r)}.` : '') + note(r.kept ? `${photosN(r.kept)} stayed as ${r.kept === 1 ? 'it was' : 'they were'}: optimizing would save little or lose something.` : '');
      if (r.changed) more += `<div class="keep-p">${pl(r.changed, 'photo isn’t', 'photos aren’t')} as ${r.changed === 1 ? 'it was' : 'they were'} stored, so ${r.changed === 1 ? 'it was' : 'they were'} left alone: damaged, or changed by another program.${names(r.changedNames, r.changed, 'changedNames')}</div>`;
      if (r.missing) more += `<div class="keep-p">${pl(r.missing, 'photo is', 'photos are')} missing from your Photos and Videos folder.${names(r.missingNames, r.missing, 'missingNames')}</div>`;
      if (r.doubt) more += `<div class="keep-p">${photosN(r.doubt)} ${r.doubt === 1 ? 'stays' : 'stay'} full-size, because ${r.doubt === 1 ? 'its copy' : 'their copies'} in the backup ${r.doubt === 1 ? 'isn’t' : 'aren’t'} the same. Back up again, then optimize ${r.doubt === 1 ? 'it' : 'them'}.${names(r.doubtNames, r.doubt, 'doubtNames')}</div>`;
      if (r.failed) more += `<div class="keep-p">${photosN(r.failed)} couldn’t be optimized, and ${r.failed === 1 ? 'stays as it was. It may be' : 'stay as they were. They may be'} open in another program.${names(r.failedNames, r.failed, 'failedNames')}</div>`;
    }
    if (!r && (f.state !== 'ok' || !o.photos)) return '';
    // (Those that aren't as they were stored, or are missing, would only be left alone again.)
    const rest = r ? Math.max(0, o.photos - (r.changed || 0) - (r.missing || 0)) : o.photos;
    const busy = !!move || !!old || runs(j);
    const title = j && j.phase === 'stopped' ? 'You stopped optimizing' : r && (r.changed || r.missing || r.failed || r.doubt) ? 'Optimizing has finished' : 'Your photos are optimized';
    if (r && !rest) return box('optimize', I.photo, title, more + wrongAt('optimize'));
    if (r) return box('optimize', I.photo, title, `${more}${note(`${photosN(rest)} can still be optimized.`)}${desktop && f.state === 'ok' ? acts(btn('optimize', 'Optimize…')) : ''}${wrongAt('optimize')}`);
    return box('optimize', I.photo, 'Optimize photos already in AllMyLife', `<p>${photosN(o.photos)} could take ${about(o.about)} instead of ${size(o.bytes)}</p>${note('They look almost the same. The full-size files in AllMyLife are replaced; videos stay as they are.')}${desktop ? acts(`<button type="button" class="btn" data-k="optimize"${doing || busy ? ' disabled' : ''}>Optimize…</button>`) : note('Optimize them in the AllMyLife desktop app.')}${doing === 'optimize' && st.mirror ? '<p class="set-note" role="status">Looking at your backup first…</p>' : ''}${busy ? note(move ? 'You can start once the move is finished.' : old ? 'Decide about the old copies above first.' : 'You can start once the other job is done.') : ''}${wrongAt('optimize')}`);
  }

  // ─── its backup ───
  const STOPPED = {
    full: 'the backup’s drive is full',
    'source-gone': 'your Photos and Videos folder couldn’t be reached',
    'target-gone': 'the backup’s drive couldn’t be reached',
    you: 'you stopped it',
    closed: 'AllMyLife closed',
    moving: 'your memories were being moved',
    restore: 'a backup was being restored',
    link: 'there’s a shortcut to another place in the backup folder',
    asked: 'the backup has changed since you looked. Nothing was deleted',
  };
  // Is the Photos and Videos folder backed up? (The backup file never holds it.) null: nothing is in it. → { state:
  // none | running | unfinished | away | looking | unknown | behind | failed | full, what: '240 photos', text: a sentence }.
  function backup() {
    if (!st || st.state !== 'on' || !st.folder.files) return null;
    const m = st.mirror;
    const miss = m && m.missing;
    const state = !m ? 'none' : runs() && job().kind === 'mirror' ? 'running' : !m.at ? 'unfinished' : !m.there ? 'away' : m.comparing && !miss ? 'looking' : !miss || st.folder.state !== 'ok' ? 'unknown' : miss.files || miss.lost ? 'behind' : m.failed ? 'failed' : 'full';
    const text = {
      none: 'That folder has no backup yet.',
      running: 'That folder is being backed up now.',
      unfinished: 'That folder’s own backup isn’t finished yet.',
      away: `That folder’s own backup is on a drive that isn’t connected${m && m.since ? `, and doesn’t have ${pl(m.since, 'newer file', 'newer files')}` : ''}.`,
      looking: 'That folder has its own backup. AllMyLife is looking for what isn’t in it yet.',
      unknown: 'That folder has its own backup, but AllMyLife can’t compare the two right now.',
      behind: miss && miss.files ? `That folder’s own backup doesn’t have ${pl(miss.files, 'file', 'files')} yet.` : `That folder has its own backup, but ${miss ? pl(miss.lost, 'file is', 'files are') : ''} missing or damaged, there and in the backup.`,
      failed: `That folder has its own backup, but ${pl((m && m.failed) || 0, 'file', 'files')} couldn’t be copied to it last time.`,
      full: 'That folder has its own backup, with nothing missing.',
    }[state];
    return { state, what: items(st.folder), text };
  }
  // Said with a backup file that was just made: it never has what is in that folder.
  function notInFile() {
    const b = backup();
    return b ? `Not in it: the ${b.what} in your ${FOLDER}${b.state === 'full' ? ', which has its own backup' : ''}.` : '';
  }
  // Its line in "Your backup" (backupCardHtml, app.js), with what is wrong or still to come; the rest is under Details.
  const HALF = 'Photos, videos and documents';
  // Something went wrong with it, and only you can put it right.
  function mirrorWrong() {
    const m = st.mirror;
    return !!m && !(runs() && job().kind === 'mirror') && !!(m.failed || m.changed || m.unsure || (m.missing && m.missing.lost) || (m.last && m.last.why !== 'you') || (err && err.run));
  }
  const mirrorBusy = () => !!st && !!st.mirror && runs() && ['mirror', 'trim'].includes(job().kind);
  function mirrorHtml() {
    const { mirror: m, folder: f, desktop } = st;
    const j = job();
    if (mirrorBusy()) return `${H.ybLine('busy', HALF, j.kind === 'trim' ? 'Deleting full-size photos from the backup' : j.phase === 'stopping' ? 'Stopping…' : 'Backing up…')}${bar}${note('You can go on using AllMyLife.')}${acts(j.phase === 'stopping' ? '' : btn('stop', 'Stop', 'btn', j.kind === 'trim' ? 'Stop deleting full-size photos from the backup' : `Stop backing up the ${things()}`))}`;
    if (!m) return f.state === 'ok' && f.files ? `${H.ybLine('none', HALF, 'No backup yet')}${desktop ? '' : note('Choose where in the AllMyLife desktop app.')}${wrongAt('mirror')}` : '';
    const busy = !!st.move || (runs(j) && j.kind !== 'mirror');
    const miss = m.missing;
    // Full-size photos that optimized ones took the place of, and how deleting them went.
    const t = j && !runs(j) && j.kind === 'trim' ? j : null;
    const r = t && t.result;
    let trims = '';
    if (r && r.deleted) trims += note(`${pl(r.deleted, 'full-size photo', 'full-size photos')} deleted, ${size(r.bytes)} freed.`);
    if (t && t.phase === 'stopped' && t.why !== 'you') trims += `<div class="keep-p">Deleting stopped: ${STOPPED[t.why] || 'something went wrong'}.</div>`;
    if (r && r.kept) trims += `<div class="keep-p">${pl(r.kept, 'full-size photo stays', 'full-size photos stay')} in the backup: AllMyLife couldn’t confirm that ${r.kept === 1 ? 'it’s' : 'they’re'} safe to delete.${names(r.names, r.kept, 'names')}</div>`;
    else if (m.there && miss && miss.full) trims += `<div class="keep-p">It still has ${pl(miss.full, 'full-size photo', 'full-size photos')} (${size(miss.fullBytes)}) that you’ve since optimized.${desktop && f.state === 'ok' && !busy && !st.optimize.on ? ` ${link('mirrorTrim', `Delete the full-size ${miss.full === 1 ? 'one' : 'ones'}…`)}` : ''}</div>`;
    const lines = [
      m.last && m.last.why !== 'you' ? `The last try stopped: ${STOPPED[m.last.why] || 'something went wrong'}.` : '',
      !m.there ? `${m.since ? `${num(m.since)} added since then ${m.since === 1 ? 'isn’t' : 'aren’t'} in it. ` : ''}${window.LLAuto && LLAuto.on() ? '' : 'Connect its drive to back up again.'}`
        : miss ? (miss.files ? `${pl(miss.files, 'file isn’t', 'files aren’t')} in it yet (${size(miss.bytes)}).` : '')
          : m.comparing ? 'Looking for what isn’t in it yet…' : '',
      m.there && miss && miss.lost ? `${pl(miss.lost, 'file is', 'files are')} missing or damaged, here and in the backup.` : '',
    ];
    // How the last run went, with the files while its job is still known.
    const ran = j && !runs(j) && j.kind === 'mirror' && j.result ? j.result : {};
    const bad = (t, l) => (l ? `<div class="keep-p">${t}${l}</div>` : note(t));
    const run = [
      m.failed ? bad(`${pl(m.failed, 'file', 'files')} couldn’t be copied last time.`, names(ran.failedNames, m.failed, 'failedNames')) : '',
      m.changed ? bad(`${pl(m.changed, 'file has', 'files have')} changed here since ${m.changed === 1 ? 'it was' : 'they were'} stored. The backup kept the good ${m.changed === 1 ? 'copy' : 'copies'}.`, names(ran.changedNames, m.changed, 'changedNames')) : '',
      m.unsure ? bad(`${pl(m.unsure, 'document is', 'documents are')} different here and in the backup, and AllMyLife can’t tell which version is good. Nothing was replaced: open both and compare.`, names(ran.unsureNames, m.unsure, 'unsureNames')) : '',
      ran.another ? bad(`${pl(ran.another, 'document was', 'documents were')} different in the backup, and AllMyLife couldn’t tell which version is older. The backup kept both: the one it had is now called “(another version)”.`, names(ran.anotherNames, ran.another, 'anotherNames')) : '',
    ].join('');
    const at = m.at ? H.stampText(Date.parse(m.at)) : '';
    const wrong = mirrorWrong();
    return `${H.ybLine(!m.there || !m.at ? 'none' : wrong ? 'bad' : 'ok', HALF, !m.there ? 'Drive not connected' : wrong ? 'Needs attention' : at || 'Not finished yet')}${m.there ? (wrong && at ? note(`Last backup: ${at}.`) : '') : `${note(at ? `Last backup: ${at}.` : 'It isn’t finished yet.')}${path(m.dir)}`}${lines.map(note).join('')}${run}${trims}${busy && m.there && f.state === 'ok' ? note(st.move ? 'You can back them up again once the move is finished.' : 'You can back them up again once the other job is done.') : ''}${wrongAt('mirror')}`;
  }
  // Under Details: where it is, what it does, and the choices few people need.
  function mirrorMore() {
    const { mirror: m, folder: f, desktop } = st;
    if (f.state !== 'ok' && !m) return '';
    const title = `<h5>${HALF}</h5>`;
    if (!m) return f.files ? `${title}${note('AllMyLife copies them file by file into the folder you choose, and checks every copy.')}${desktop ? acts(link('mirror', 'Back up only these…')) : ''}` : '';
    const busy = !!st.move || runs();
    const miss = m.missing;
    return `${title}${path(m.dir)}${note(m.there && miss && !miss.files && !miss.lost && m.at && !m.failed ? 'Nothing is missing from it.' : '')}${note(`Backing up only adds: ${f.documents ? 'what' : 'photos'} you delete here ${f.documents ? 'stays' : 'stay'} in the backup.${f.documents ? ' When you’ve edited a document, the backup keeps the earlier version beside the new one, as “(older copy)”.' : ''}`)}${busy ? '' : acts(m.there && f.state === 'ok' ? link('mirrorRun', 'Back up only these') : '', desktop && f.state === 'ok' ? link('mirror', 'Choose another folder…') : '', link('mirrorForget', 'Stop backing up here'))}`;
  }

  // Draws a place again only when its words changed (a list stays open). The keyboard stays where it was: a button that
  // is switched off while its press is answered gets it back afterwards, unless the person went elsewhere.
  const idle = () => !document.activeElement || document.activeElement === document.body || document.activeElement === H.modalCard;
  function put(el, html) {
    if (el.dataset.was !== html) {
      const now = el.contains(document.activeElement) && document.activeElement.dataset.k;
      if (now) el.dataset.wants = now;
      const open = H.$$('details[open][data-of]', el).map((d) => d.dataset.of);
      el.innerHTML = html;
      for (const of of open) H.$$(`details[data-of="${of}"]`, el).forEach((d) => (d.open = true));
      el.dataset.was = html;
      const at = el.dataset.wants;
      if (at && !idle()) delete el.dataset.wants;
      else if (at) {
        const again = H.$(`[data-k="${at}"]:not(:disabled)`, el) || (doing ? null : H.$('[data-k]:not(:disabled)', el));
        if (again) {
          delete el.dataset.wants;
          again.focus({ preventScroll: true });
        }
      }
    }
    fill(el);
  }
  // A library that couldn't be copied before its update is only looked at (Lib.state 'nocopy'): these cards have nothing
  // to offer then, and this says why.
  const lookOnly = () => box('folder', H.icons.warn, 'Your Personal Media Library can only be looked at for now', `<p>${H.esc(H.libWhy().replace(/^[^:]*: /, ''))}</p>`, true);
  function draw() {
    const el = card();
    if (el) {
      const no = H.Lib.state === 'nocopy';
      const on = st && st.state === 'on' && (st.folder.state !== 'none' || st.move);
      for (const [k, html] of [['folder', folderHtml], ['optimize', optimizeHtml], ['mirror', mirrorHtml], ['mirrorMore', mirrorMore]]) put(H.$(`[data-keep="${k}"]`, el), no ? (k === 'folder' ? lookOnly() : '') : on ? html() : '');
      H.backupHolds();
    }
    // What a card says is only seen when its page is.
    if (visible(el)) {
      const on = !!st && st.state === 'on';
      // What was said at the start is on the cards now.
      if (on && startSaid && ($toast().textContent || '').startsWith(startSaid)) H.hideToast();
      if (on) startSaid = '';
      const j = job();
      if (j && !runs(j) && (['clear', 'optimize', 'trim', 'mirror'].includes(j.kind) || short(j))) saw = j.n;
    }
    if (checkShows()) put(checkBox.el, checkHtml());
    H.flags();
  }

  // ─── the check of what is inside the files ───
  const checkName = (x) => `${H.esc(checkBox.nameFor(x.id))}<small>${H.esc(x.file)}</small>`;
  function checkHtml() {
    const j = job();
    const mine = j && j.kind === 'check';
    const c = st && st.check;
    const line = (cls, icon, h, p) => `<div class="pw-line ${cls}">${icon}<span><b>${h}</b>${p}</span></div>`;
    const start = (label) => `<button type="button" class="btn small" data-k="check"${doing || !st || (runs(j) && !mine) ? ' disabled' : ''}>${label}</button>`;
    const TICK = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m4.5 10.5 3.6 3.5 7.4-8"/></svg>';
    const WARN = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3.6 17.4 16H2.6zM10 8.3v3.6M10 13.9v.2"/></svg>';
    const LOOK = '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="9" cy="9" r="5"/><path d="m12.8 12.8 3.7 3.7"/></svg>';
    const name = checkName;
    if (mine && runs(j)) return line('', LOOK, 'Checking what’s inside the files', `${bar}You can close this window and go on using AllMyLife.${j.phase === 'stopping' ? '' : '<br><button type="button" class="btn small" data-k="stop">Stop</button>'}`);
    if (mine && j.phase === 'stopped') return line(j.why === 'you' ? '' : 'bad', j.why === 'you' ? LOOK : WARN, j.why === 'you' ? 'You stopped the check' : 'The check couldn’t finish', `${j.why === 'source-gone' ? 'Your Photos and Videos folder can’t be reached. Connect its drive, then check again. ' : ''}Nothing was changed.<br>${start('Check inside the files again')}${wrongAt('check')}`);
    if (mine && j.result) {
      if (visible(checkBox.el)) saw = j.n;
      const r = j.result;
      const bad = r.changed + r.missing + r.unread + (r.away || 0);
      const end = `Nothing was changed or deleted.<br>${start('Check inside the files again')}${wrongAt('check')}`;
      const good = r.checked - r.changed - r.first - (r.edited || 0); // really compared, and the same
      return [
        r.changed ? line('bad', WARN, `${pl(r.changed, 'file isn’t', 'files aren’t')} as ${r.changed === 1 ? 'it was' : 'they were'} stored`, `Damaged, or changed by another program. A backup may have the good ${r.changed === 1 ? 'copy' : 'copies'}. If you still have the ${r.changed === 1 ? 'original, import it' : 'originals, import them'} again.${names(r.changedNames, r.changed, 'changedNames', name)}`) : '',
        r.missing ? line('bad', WARN, `${pl(r.missing, 'file is', 'files are')} missing`, names(r.missingNames, r.missing, 'missingNames', name)) : '',
        r.unread ? line('bad', WARN, `${pl(r.unread, 'file', 'files')} couldn’t be read`, `Open in another program, or the drive has a problem.${names(r.unreadNames, r.unread, 'unreadNames', name)}`) : '',
        r.away ? line('bad', WARN, `${pl(r.away, 'file wasn’t', 'files weren’t')} checked`, 'Your Photos and Videos folder can’t be reached. Connect its drive, then check again.') : '',
        r.edited ? line('', LOOK, `${pl(r.edited, 'document was', 'documents were')} edited in another program`, `${r.edited === 1 ? 'It’s' : 'They’re'} fine: AllMyLife uses the edited ${r.edited === 1 ? 'version' : 'versions'} from now on.`) : '',
        !good && !r.first && (bad || r.edited) ? line('', LOOK, 'No other files to compare', end) : line(bad ? '' : 'ok', bad ? LOOK : TICK, !good && r.first ? 'Written down for the next check' : `${pl(good, bad ? 'other file is' : 'file is', bad ? 'other files are' : 'files are')} as stored`, `${r.first ? `${pl(r.first, 'file', 'files')} had nothing to compare with yet. From now on ${r.first === 1 ? 'it does' : 'they do'}.<br>` : ''}${end}`),
      ].join('');
    }
    const badN = c ? c.changed + c.missing + c.unread : 0;
    const last = c ? `<br>Last checked ${H.stampText(Date.parse(c.at))}: ${[badN ? `${pl(badN, 'file', 'files')} with a problem` : c.away ? '' : 'no problems', c.away ? `${pl(c.away, 'file', 'files')} couldn’t be checked` : ''].filter(Boolean).join(', ')}.` : '';
    return line('', LOOK, 'Check what’s inside the files', `Reads every ${st && st.folder && st.folder.documents ? 'photo, video and document' : 'photo and video'} and compares it with how it was stored. A large library can take hours; you can go on using AllMyLife.${last}<br>${start('Check the files')}${runs(j) ? `<br>Another job on your ${things()} is still running.` : ''}${wrongAt('check')}`);
  }
  function checkInto(el, { nameFor }) {
    el.className = 'keep-check';
    checkBox = { el, nameFor };
    draw();
    look();
  }

  // ─── asking, and saying how a job ended ───
  // Settings, on the page with these cards (turned to it when Settings is open on another one).
  const toCards = () => (card() ? H.$('[data-set-tab="safe"]', H.modalCard).click() : H.openSettings('safe'));
  // Did that run of the photos' backup leave nothing out?
  const wholeRun = (j) => {
    const r = j.result || {};
    return j.phase === 'done' && !(r.failed || r.changed || r.unsure || r.apart || r.lost || r.edited || r.added);
  };
  function tell(was) {
    const j = job();
    if (!j || runs(j)) return;
    const key = `${j.kind}:${j.phase}:${j.why}`;
    if (!runs(was) && told === key) return;
    if (!was || !runs(was) || was.kind !== j.kind) return void (told = key);
    told = key;
    const here = visible(card());
    const say = (text) => here || H.toast(text, { label: 'Settings', fn: toCards });
    const seen = () => K.seen(j.n).catch(() => {});
    if (MOVES.has(j.kind)) {
      if (j.phase === 'done') {
        say(j.kind === 'move' ? `Your ${things()} are in their new folder. The old copies are still there.` : short(j) ? `Your ${things()} are back, but ${[j.result.lacking ? `${pl(j.result.lacking, 'file wasn’t', 'files weren’t')} in the backup` : '', j.result.damaged ? `${pl(j.result.damaged, 'file is', 'files are')} damaged` : '', j.result.older || j.result.another ? `${pl((j.result.older || 0) + (j.result.another || 0), 'document is', 'documents are')} in another version` : ''].filter(Boolean).join(' and ')}.` : `Your ${things()} are back.`);
        if (!short(j)) seen(); // (the card says which)
        H.libLoad(false);
      } else if (j.phase === 'paused' && j.why !== 'you') say(`${titleOf(j.kind)} is paused. ${paused(j, j.kind === 'bring')[0]}.`);
    } else if (j.kind === 'mirror') {
      const { failed = 0, changed = 0, another = 0, unsure = 0, apart = 0, lost = 0, edited = 0, added } = j.result || {};
      const whole = wholeRun(j);
      const file = H.photosEnded(whole, j.why);
      if (file === true) return void seen(); // (said together with the timeline's)
      if (j.phase === 'done') say(!whole ? `Your ${FOLDER} is backed up, but ${[failed ? `${pl(failed, 'file', 'files')} couldn’t be copied` : '', changed ? `${pl(changed, 'file here isn’t', 'files here aren’t')} as ${changed === 1 ? 'it was' : 'they were'} stored` : '', unsure ? `${pl(unsure, 'document is', 'documents are')} different here and in the backup` : '', apart ? `${pl(apart, 'file is', 'files are')} missing here, with a different copy in the backup` : '', lost ? `${pl(lost, 'file is', 'files are')} missing or damaged here, and the backup has no good copy` : '', edited ? `${pl(edited, 'edited document isn’t', 'edited documents aren’t')} in it yet` : '', added ? 'what was added meanwhile isn’t in it yet' : ''].filter(Boolean).join(' and ')}.` : `Your ${FOLDER} is backed up.`);
      else if (j.why !== 'you') say(`The backup of your ${FOLDER} stopped: ${STOPPED[j.why] || 'something went wrong'}.${file ? ` ${file}` : ''}`);
      if (file && (here || j.why === 'you')) H.toast(file); // (the card says the rest)
      if (!failed && !changed && !another && !unsure) seen(); // (the card lists them)
    } else if (j.kind === 'clear') {
      if (j.phase === 'done' && !j.result.kept) (H.toast(`Old copies deleted, ${size(j.result.bytes)} freed`), seen());
      else if (j.phase === 'done') say(`Old copies deleted, ${size(j.result.bytes)} freed. ${pl(j.result.kept, 'file stays', 'files stay')} in the old folder.`);
      else if (j.why !== 'you') say(`Deleting the old copies stopped: ${j.why === 'source-gone' ? 'the old folder can’t be reached' : j.why === 'target-gone' ? `your ${FOLDER} can’t be reached` : 'something went wrong'}. The rest are still there.`);
    } else if (j.kind === 'trim') {
      if (j.phase !== 'done') j.why !== 'you' && say(`Deleting full-size photos from the backup stopped: ${STOPPED[j.why] || 'something went wrong'}.`);
      else say(j.result.kept ? `${pl(j.result.deleted, 'full-size photo', 'full-size photos')} deleted from the backup, ${size(j.result.bytes)} freed. ${num(j.result.kept)} ${j.result.kept === 1 ? 'stays' : 'stay'}: AllMyLife couldn’t confirm that ${j.result.kept === 1 ? 'it’s' : 'they’re'} safe to delete.` : `Full-size photos deleted from the backup, ${size(j.result.bytes)} freed`);
    } else if (j.kind === 'optimize') {
      if (j.phase === 'done') {
        const r = j.result;
        const left = (r.changed || 0) + (r.missing || 0) + (r.failed || 0);
        const done = r.photos ? `${photosN(r.photos)} optimized, ${size(r.was - r.now)} freed.` : '';
        const full = r.doubt ? ` ${photosN(r.doubt)} ${r.doubt === 1 ? 'stays' : 'stay'} full-size: the backup’s ${r.doubt === 1 ? 'copy isn’t' : 'copies aren’t'} the same.` : '';
        say(left || full ? `${done || 'Optimizing has finished.'}${left ? ` ${photosN(left)} couldn’t be: missing, damaged or open in another program.` : ''}${full}` : done || 'Your photos stay as they are: optimizing would save little.');
      }
      else if (j.phase === 'paused' && j.why !== 'you') say(`Optimizing your photos is paused. ${halted(j)[0]}.`);
      H.libLoad(false);
    } else if (j.kind === 'check' && !(checkBox && visible(checkBox.el)) && j.why !== 'you') {
      const r = j.result || {};
      const bad = j.phase === 'done' ? r.changed + r.missing + r.unread : 0;
      const away = r.away ? `${pl(r.away, 'file', 'files')} couldn’t be checked: your ${FOLDER} can’t be reached.` : '';
      H.toast(j.phase !== 'done' ? `The check of your ${st.folder.documents ? '' : 'photo '}files couldn’t finish.` : bad ? `Your ${st.folder.documents ? '' : 'photo '}files are checked: ${pl(bad, 'file has', 'files have')} a problem.${away ? ` ${away}` : ''}` : away || `Your ${st.folder.documents ? '' : 'photo '}files are checked: no problems.`, { label: 'See', fn: () => window.LLPhotos.checkLibrary() });
    }
  }
  let asking = null;
  let again = false;
  // An answer about how it stands: used, and an end that comes with it is said. → false: it was asked for before the one
  // that is used now.
  function take(s) {
    if (st && s.at < st.at) return false;
    const was = job();
    st = s;
    tell(was);
    return true;
  }
  async function look(fresh) {
    if (asking) return void (again = true);
    clearTimeout(timer);
    asking = K.status(fresh ? 'fresh' : card() ? '1' : '').catch(() => null); // the next one asks again
    const got = await asking;
    asking = null;
    if (got && take(got)) draw();
    else if (got) again = true; // a press was answered meanwhile
    // A finished job's words go when what showed them has closed.
    if (saw && !card() && !checkShows()) {
      const n = saw;
      saw = 0;
      if (job() && job().n === n && ['done', 'stopped'].includes(job().phase)) {
        const s = await K.seen(n).catch(() => null);
        if (s) take(s);
      }
    }
    clearTimeout(timer);
    if (again) return (again = false), look();
    const shows = !!card() || checkShows();
    if (runs()) timer = setTimeout(() => look(), shows ? 500 : 2000);
    else if (shows || saw) timer = setTimeout(() => look(), st && st.mirror && st.mirror.comparing ? 700 : 3000);
  }
  // A press: its answer, or why not, on the card it was made on.
  async function act(at, fn) {
    if (doing) return;
    doing = true;
    err = null;
    draw();
    try {
      const n = saw;
      const s = await fn();
      if (s && s.state) take(s);
      if (n && job() && job().n !== n) K.seen(n).catch(() => {}); // (its result was on screen until this)
    } catch (e) {
      err = { at, text: e.message };
      if (!card() && !checkShows()) H.toast(e.message);
    } finally {
      doing = false;
      draw();
      look();
    }
  }

  // ─── questions ───
  // Settings again after a question, where it was: as far down its page, with the keyboard on the same button.
  function home() {
    const at = from;
    H.openSettings('safe');
    const pane = H.$('[data-set-pane="safe"]', H.modalCard);
    if (!at || !pane) return;
    const b = H.$(`[data-k="${at.k}"]:not(:disabled)`, pane);
    if (b && b.closest('details')) b.closest('details').open = true; // (before it is scrolled: opened above what is in sight, it moves the page)
    pane.scrollTop = at.top;
    if (b) b.focus({ preventScroll: true });
  }
  // What must be known before a question can be asked (a folder that is picked, what is in it). → it, or null: why not
  // is on the card. An answer that comes once that card has gone (or another page of Settings shows) is dropped: nobody
  // waits for the question any more.
  async function before(at, fn) {
    if (doing) return null;
    const mine = card();
    doing = at;
    err = null;
    draw();
    let v = null;
    let text = '';
    try {
      v = await fn(() => card() === mine && visible(mine));
    } catch (e) {
      text = e.message;
    }
    doing = false;
    const here = card() === mine;
    if (text && here) err = { at, text };
    draw();
    return here && visible(mine) ? v : null;
  }
  // How the backup is now, not how it was: looked at again before full-size photos go, for a few seconds at most.
  // → true, or false when nobody waits for it any more.
  async function backupNow() {
    const s = await before('optimize', async (here) => {
      let now = await K.status('now');
      for (const end = Date.now() + 8000; now.mirror && now.mirror.comparing && Date.now() < end && here(); now = await K.status()) await new Promise((r) => setTimeout(r, 300));
      return now;
    });
    if (s) (take(s), draw());
    return !!s;
  }
  // Why full-size photos may be lost, or '' when the backup has them all. Only JPEGs are optimized, so only those count:
  // no document, video or other file that isn't in the backup keeps anyone from optimizing.
  function risk() {
    const { mirror: m } = st;
    const miss = m && m.missing;
    const b = (m && m.comparing ? { state: 'looking' } : backup()) || { state: 'none' };
    const n = miss ? miss.jpegs : 0;
    return {
      none: 'There’s no backup of these photos yet. To keep the full-size ones, make one first.',
      unfinished: 'The backup of these photos isn’t finished. To keep the full-size ones, finish it first.',
      away: 'The backup of these photos isn’t connected, so AllMyLife can’t tell whether they’re all in it. To keep the full-size ones, connect its drive and back up first.',
      looking: 'AllMyLife is still looking at the backup of these photos, and can’t tell yet whether they’re all in it. To keep the full-size ones, wait until it has finished.',
      unknown: 'AllMyLife couldn’t compare these photos with their backup, so some may not be in it. To keep the full-size ones, back up first.',
      running: 'The backup of these photos isn’t finished. To keep the full-size ones, let it finish first.',
    }[b.state] || (n ? `Your backup doesn’t have ${pl(n, 'full-size photo', 'full-size photos')} yet. To keep every full-size photo, back up first.` : '');
  }
  // A question in place of Settings; whatever is answered, Settings comes back. → 'yes', 'other', or null for Cancel.
  function ask(html, yes, { danger = false, off = false, other = '' } = {}) {
    return new Promise((resolve) => {
      let answer = false;
      const done = (v) => {
        if (answer !== false) return;
        answer = v;
        resolve(v);
      };
      H.openModal(`${html}<div class="modal-actions">${other && yes ? `<button type="button" class="btn" data-other>${other}</button>` : ''}<span class="sp"></span><button type="button" class="btn" data-close>Cancel</button>${yes ? '' : `<button type="button" class="btn primary" data-other>${other}</button>`}${yes ? `<button type="button" class="btn ${danger ? 'danger' : 'primary'}" data-yes${off ? ' disabled' : ''}>${yes}</button>` : ''}</div>`, { onClose: () => (done(null), queueMicrotask(home)) }); // (once the question has closed)
      const on = (sel, v) => {
        const b = H.$(sel, H.modalCard);
        if (b) b.addEventListener('click', () => {
          done(v);
          H.closeModal(true);
          home(); // (also under the window that picks another folder)
        });
      };
      on('[data-yes]', 'yes');
      on('[data-other]', 'other');
      (danger ? H.$('[data-close]', H.modalCard) : H.$('[data-yes]:not(:disabled)', H.modalCard) || H.$('[data-other]', H.modalCard)).focus();
    });
  }
  const place = (p) => `<div class="storage-path">${H.esc(p)}</div>`;
  const warn = (text) => `<p class="set-note keep-warn">${H.icons.warn}<span>${text}</span></p>`;
  // What a place means for what will be copied there: { text, off }.
  function placeNotes(t, kind) {
    const short = kind !== 'mirror' && t.free != null && t.free < t.bytes ? t.bytes - t.free : 0;
    return {
      off: !!short,
      text: [
        short ? `<p class="form-err" role="alert">Not enough room there: ${size(short)} short.</p>` : t.free != null ? `<p class="set-note">${size(t.free)} free there.</p>` : '',
        t.cloud ? warn(`${H.esc(t.cloud)} would upload everything in this folder. A folder outside ${H.esc(t.cloud)} is better.`) : '',
        kind === 'mirror' && t.sameDrive ? warn(`That’s the same drive as your ${st.folder.files ? things() : 'memories'}. If it breaks, both are gone. Another drive is safer.`) : '',
      ].join(''),
    };
  }
  // Picks a folder and asks about it, as often as another one is wanted. → its token, or null.
  async function choose(kind, words, yes, first) {
    for (let token = first; ; token = null) {
      const t = await before(kind === 'mirror' ? 'mirror' : 'folder', async (here) => {
        if (!token) token = await K.pick(kind === 'bring' ? 'move' : kind);
        return token && here() ? K.look(kind, token === 'suggested' ? null : token) : null;
      });
      if (!t) return null;
      const n = placeNotes(t, kind);
      const said = t.problem
        ? await ask(`<h2>Choose another folder</h2>${place(t.dir)}<p role="alert">${H.esc(t.problem)}</p>`, '', { other: 'Choose another folder…' })
        : await ask(words(t) + n.text, yes, { off: n.off, other: 'Choose another folder…' });
      if (said === 'yes') return token;
      if (said !== 'other') return null;
    }
  }
  const all = (t) => `${items(t) || 'everything'} (${size(t.bytes)})`;
  async function listOf(b) {
    const d = b.closest('[data-of]');
    const list = await K.list(d.dataset.of).catch(() => []);
    if (list.length && d.isConnected) return { box: d, list };
    if (d.isConnected) H.toast('That list isn’t there any more.');
    return {};
  }
  let forAll = false; // asked by "Back up everything": the timeline's file goes there too
  const mirrorWords = (t) => `<h2>Back up your ${FOLDER} here?</h2>${place(t.dir)}<p>AllMyLife copies what isn’t there yet and checks every copy. ${forAll ? 'The file of your timeline goes there too. ' : ''}Backing up never deletes anything there. Back up again whenever you’ve added ${st.folder.documents ? 'something, or edited a document' : 'photos'}.</p>`;
  // "Back up everything" (backUpAll, app.js): the photos' half begins here, after what must be asked first.
  // → { photos: it has begun ({ had: the job before it }), beside: the timeline's file can go into the same folder }, or null: called off, nothing begun.
  async function everything() {
    if (H.Store.mode !== 'server') return {};
    if (doing) return null;
    const now = async () => {
      doing = true;
      err = null;
      draw();
      const s = await K.status('there').catch(() => null);
      doing = false;
      if (s) take(s);
      draw();
    };
    for (;;) {
      await now();
      if (!st || st.state !== 'on' || !(st.folder.files || st.mirror)) return {};
      const { mirror: m } = st;
      const can = st.folder.state === 'ok' && st.folder.files > 0 && !st.move && !runs();
      if (m && m.there) {
        const had = job() ? job().n : 0;
        if (can) await act('mirror', K.mirrorRun);
        if (can && err) (err.run = true), draw(); // (it didn't even begin)
        return { photos: can && !err ? { had } : false, beside: true };
      }
      if (!st.desktop || (!m && !can)) return {};
      if (!visible(card())) return H.toast('Nothing is backed up yet. AllMyLife has to ask you something first.', { label: 'Settings', fn: toCards }), null;
      let said = 'other';
      if (m) said = await ask(`<h2>Your backup isn’t connected</h2>${place(m.dir)}<p>Connect its drive, then try again.</p>`, 'Try again', { other: can ? 'Choose another folder…' : '' });
      if (!said) return null;
      if (said === 'yes') continue;
      forAll = true;
      const token = await choose('mirror', mirrorWords, 'Back up here').finally(() => (forAll = false));
      if (!token) return null;
      const had = job() ? job().n : 0;
      await act('mirror', () => K.mirror(token));
      return err ? null : { photos: { had }, beside: true };
    }
  }
  const DO = {
    async move() {
      const token = await choose('move', (t) => `<h2>Move your ${things()} here?</h2>${place(t.dir)}<p>AllMyLife copies ${all(t)}, checks every file, then uses this folder. The copies in the old folder stay until you say what to do with them.</p>`, 'Move here');
      if (token) act('folder', () => K.move(token));
    },
    async bring() {
      let backup = null;
      const b = await before('folder', async () => {
        if (!(st.mirror && st.mirror.there)) {
          backup = await K.pick('backup');
          if (!backup) return null;
        }
        return K.bringLook(backup);
      });
      if (!b) return;
      const token = await choose('bring', (t) => `<h2>Bring your ${things()} back?</h2><p>From the backup in:</p>${place(b.dir)}<p>To:</p>${place(t.dir)}${b.missing ? warn(`This backup doesn’t have everything: ${num(b.missing)} of your ${num(b.total)} ${b.missing === 1 ? 'isn’t' : 'aren’t'} in it. If the drive they were on may still turn up, look for it first.`) : ''}<p>AllMyLife copies ${b.missing ? 'the rest' : all(t)} and checks every file. The backup isn’t changed.</p>`, 'Bring them back', 'suggested');
      if (token) act('folder', () => K.bring({ backup, folder: token === 'suggested' ? null : token }));
    },
    async find() {
      const token = await before('folder', () => K.pick('find'));
      if (!token) return;
      await act('folder', () => K.find(token));
      if (!err) H.libLoad(false);
    },
    show: () => before('folder', async () => {
      if (!(await K.show())) throw new Error(`File Explorer couldn’t open your ${FOLDER}. Is its drive connected?`);
    }),
    async mirror() {
      const token = await choose('mirror', mirrorWords, 'Back up here');
      if (token) act('mirror', () => K.mirror(token));
    },
    async cancel() {
      if (!st.move) return;
      const { bring, id } = st.move;
      const yes = await ask(`<h2>Cancel ${bring ? 'bringing them back' : 'the move'}?</h2><p>${bring ? 'The backup stays as it is.' : `Your ${things()} stay in the folder they’re in now.`} The copies made in the new folder are deleted, except any that may be the only one left.</p>`, bring ? 'Stop and delete the new copies' : 'Cancel the move', { danger: true });
      if (yes === 'yes') act('folder', () => K.cancel(id));
    },
    async oldDelete() {
      const { id } = st.old;
      const yes = await ask(`<h2>Delete the old copies?</h2>${place(st.old.dir)}<p>Each one is compared with the new folder first, and is only deleted when the new copy is the same. This can’t be undone.</p>`, 'Delete the old copies', { danger: true });
      if (yes === 'yes') act('folder', () => K.old(id, true));
    },
    async oldKeep() {
      await act('folder', () => K.old(st.old.id, false));
      if (!err) H.toast('The old copies stay where they are');
    },
    async goOn() {
      if (st.move || !st.optimize.on) return act(st.move ? 'folder' : 'optimize', () => K.goOn());
      // More full-size photos go: does the backup have them all now?
      const id = st.optimize.on.from; // (the one this window shows: another window may have begun another one since)
      if (!(await backupNow())) return;
      const why = risk();
      if (why && (await ask(`<h2>Go on optimizing?</h2><p>AllMyLife goes on deleting full-size photos from your ${FOLDER} once each has its smaller file.</p>${warn(why)}`, 'Continue anyway', { danger: true })) !== 'yes') return;
      act('optimize', () => K.goOn(why ? { anyway: true, id } : {}));
    },
    mirrorRun: () => act('mirror', K.mirrorRun),
    async mirrorForget() {
      await act('mirror', K.mirrorForget);
      if (err) return;
      const auto = await window.LLAuto.off(); // (it backed up into that folder)
      H.toast(`AllMyLife no longer uses that backup${auto ? ', and doesn’t back up by itself any more' : ''}. Its files stay where they are.`);
    },
    async mirrorTrim() {
      const { mirror: m } = st;
      if (!m || !m.missing || !m.missing.full) return;
      const n = m.missing.full;
      const yes = await ask(`<h2>Delete ${pl(n, 'full-size photo', 'full-size photos')} from the backup?</h2>${place(m.dir)}<p>Before each one goes, AllMyLife checks that its optimized photo is undamaged, here and in the backup. ${size(m.missing.fullBytes)} is freed.</p><p><b>This can’t be undone.</b> AllMyLife then has only the optimized ${n === 1 ? 'photo' : 'photos'}. The folder you first imported from isn’t touched.</p>`, 'Delete them', { danger: true });
      if (yes === 'yes') act('mirror', () => K.mirrorTrim(m, m.missing.key));
    },
    async optimize() {
      if (!(await backupNow())) return;
      const { optimize: o, mirror: m } = st;
      if (!o || !o.photos) return draw();
      const why = risk();
      const yes = await ask(`<h2>Optimize ${photosN(o.photos)}?</h2><p>AllMyLife makes a smaller file of each photo, checks it, then deletes the full-size one from your Photos and Videos folder. Your photos look almost the same, and ${about(Math.max(1, o.bytes - o.about))} is freed.</p><p>${o.photos > 2000 ? 'It can take hours. ' : ''}You can go on using AllMyLife meanwhile, and pause it whenever you like.</p><p><b>This can’t be undone.</b>${m && m.at ? ' Full-size photos that are in your backup stay there.' : ''}</p>${why ? warn(why) : ''}`, why ? 'Optimize anyway' : 'Optimize', { danger: true });
      if (yes === 'yes') act('optimize', () => K.optimize({ photos: o.photos, key: o.key, anyway: !!why }));
    },
    async optimizeEnd() {
      const j = job();
      const held = j && j.kind === 'optimize' && j.why === 'in-use' ? ' The full-size files that are open in another program stay in your folder until you optimize again.' : '';
      const yes = await ask(`<h2>Stop optimizing?</h2><p>The photos that are optimized stay so. The others stay as they are, and you can optimize them later.${held}</p>`, 'Stop');
      if (yes === 'yes') act('optimize', K.optimizeEnd);
    },
    check: () => act('check', K.check),
    // All the names of a list, of which the first ones are on the card.
    async listAll(b) {
      const { box: d, list } = await listOf(b);
      if (!list) return;
      const ul = H.$('ul', d);
      const name = d.closest('.keep-check') ? checkName : nameOf;
      ul.innerHTML = list.map((x) => `<li>${name(x)}</li>`).join('');
      b.remove();
      ul.focus({ preventScroll: true });
    },
    async listCopy(b) {
      const { list } = await listOf(b);
      if (!list) return;
      const ok = await navigator.clipboard.writeText(list.map((x) => x.rel || x.file).join('\r\n')).then(() => true, () => false);
      H.toast(ok ? `${pl(list.length, 'file name', 'file names')} copied` : 'The list couldn’t be copied.');
    },
    stop: () => act(checkShows() ? 'check' : job() && job().kind === 'optimize' ? 'optimize' : job() && ['mirror', 'trim'].includes(job().kind) ? 'mirror' : 'folder', K.stop),
  };

  let startSaid = '';
  const $toast = () => document.querySelector('#toast');
  function init(host) {
    H = host;
    if (H.Store.mode !== 'server') return;
    H.modalCard.addEventListener('click', (e) => {
      const b = e.target.closest('[data-k]');
      if (!b || b.disabled || !DO[b.dataset.k]) return;
      const pane = b.closest('[data-set-pane]');
      if (pane) from = { k: b.dataset.k, top: pane.scrollTop };
      DO[b.dataset.k](b);
    });
    // At the start: a move that was interrupted waits for a yes, and is said once.
    if (!H.Lib.ready) return; // the timeline couldn't be read: its own warning is what matters
    H.Lib.ready.then(() => look()).then(() => {
      const j = job();
      if (j && j.phase === 'paused') H.toast(startSaid = j.kind === 'optimize' ? 'Optimizing your photos isn’t finished.' : j.kind === 'bring' ? `Your ${things()} aren’t all back yet.` : `Moving your ${things()} isn’t finished.`, { label: 'Settings', fn: toCards });
    });
  }

  window.LLKeep = {
    init,
    html: () => '<div data-keep="folder"></div><div data-keep="optimize"></div>',
    shown: () => {
      err = null;
      draw();
      if (H.Store.mode === 'server') look('fresh');
    },
    // Settings was turned to these cards' page: how a job ended is seen now.
    turned: () => H && draw(),
    backup,
    everything,
    // Backing up by itself (autobackup.js). half(): what there is to back up and when that was last done; reach: it can be read
    // now, busy: once another job has ended.
    half: () => (st && st.state === 'on' ? { files: st.folder.files, reach: st.folder.state === 'ok', busy: !!st.move || runs(), mirror: !!st.mirror, at: st.mirror && st.mirror.at ? Date.parse(st.mirror.at) : 0 } : null),
    asking: () => !!doing,
    // Its half begins, without a press. token: the folder it goes to, when it has none yet. → null, or why not
    async runAlone(token) {
      try {
        const s = await (token ? K.mirror(token) : K.mirrorRun());
        if (s && s.state) take(s);
        draw();
        look();
        return null;
      } catch (e) {
        return e;
      }
    },
    // Asks which folder. k: the button it was asked by. → { token, photos: they go there too }, { wrong: why not } or null: called off
    async autoFolder(k, words) {
      const pane = H.$('[data-set-pane="safe"]', H.modalCard);
      if (!st || st.state !== 'on' || !pane) return null;
      if (st.folder.state === 'gone') return { wrong: `Your ${FOLDER} can’t be reached. Connect its drive, then try again.` };
      if (st.move || runs()) return { wrong: 'Another job is still running. Try again once it has finished.' };
      const photos = st.folder.state === 'ok' && (st.folder.files > 0 || !!st.mirror);
      from = { k, top: pane.scrollTop };
      const token = await choose('mirror', (t) => words(place(t.dir), photos && st.folder.files ? things() : ''), 'Back up here');
      if (token) return { token, photos };
      const text = err && err.at === 'mirror' ? err.text : '';
      if (text) (err = null), draw();
      return text ? { wrong: text } : null;
    },
    // Its half can't be backed up at this moment: it is being done, or something is being asked.
    busy: () => !!doing || mirrorBusy(),
    // "Back up everything" would have to ask where first, or for the drive.
    mustAsk: () => !!st && st.state === 'on' && st.desktop && (st.mirror ? !st.mirror.there : st.folder.state === 'ok' && st.folder.files > 0),
    known: () => !!st || !H || H.Store.mode !== 'server',
    // How many files have no backup at all, though one can be chosen here.
    // (One that was begun and never got to its end is none yet.)
    // (A first run that could copy none of them made no backup either.)
    unkept: () => (st && st.state === 'on' && st.desktop && !(st.mirror && st.mirror.at && !(st.mirror.failed >= st.folder.files)) && !mirrorBusy() && st.folder.state === 'ok' ? st.folder.files : 0),
    // What is in the folder when that can't be reached (after a restore on another computer, say), in words, or ''.
    away: () => (st && st.state === 'on' && st.folder.state === 'gone' && st.folder.files ? items(st.folder) : ''),
    goFind: () => {
      toCards();
      let tries = 0;
      const find = setInterval(() => {
        const b = H.$('[data-k="bring"]:not(:disabled)', H.modalCard);
        if (!visible(b) && ++tries < 50 && card()) return;
        clearInterval(find);
        if (visible(b)) (b.scrollIntoView({ block: 'center' }), b.focus({ preventScroll: true }));
      }, 100);
    },
    things,
    notInFile,
    // How it stands now, not when it was last asked (a photo may have been imported since).
    // How the run that everything() began ended, when it was over before anybody looked: 'done', 'no' or '' (it still runs).
    ended: ({ had }) => {
      const j = job();
      return !j || runs() || j.kind !== 'mirror' || j.n === had ? '' : wholeRun(j) ? 'done' : 'no';
    },
    // What "Everything is backed up in <folder>" would leave out: ''  when the copy there has all of them.
    // ok: it was just compared (fresh)
    lacks: (folder, ok) => {
      const b = backup();
      const m = st && st.mirror;
      if (!ok) return 'AllMyLife couldn’t check that your photos are all in it.';
      if (!b) return '';
      if (!m || m.dir.toLowerCase() !== String(folder).toLowerCase()) return notInFile();
      const miss = m.missing;
      return b.state === 'full' ? '' : miss && miss.files ? `${pl(miss.files, 'file isn’t', 'files aren’t')} in it yet: back up again.` : miss && miss.lost ? `${pl(miss.lost, 'file is', 'files are')} missing or damaged, here and in the backup.` : 'AllMyLife couldn’t check that your photos are all in it.';
    },
    // ('now': compared anew, and waited for: a big folder takes a while. → whether that is known now)
    fresh: async (compare = '1') => {
      const on = H && H.Store.mode === 'server';
      let s = on ? await K.status(compare).catch(() => null) : null;
      for (const end = Date.now() + 60000; compare === 'now' && s && s.mirror && s.mirror.comparing && Date.now() < end; s = await K.status().catch(() => null)) await new Promise((r) => setTimeout(r, 300));
      if (s && take(s)) draw();
      return !!s && s.state === 'on' && (!s.mirror || !!s.mirror.missing);
    },
    // Something here needs you: the mark on Settings' list.
    needsYou: () => !!st && st.state === 'on' && (mirrorWrong() || (!!st.move || !!st.optimize.on) && !runs() && job()?.why !== 'you' || (st.folder.state === 'gone' && st.folder.files > 0)),
    checkInto,
    state: () => ({ st, err, doing }), // for the checks
  };
})();
