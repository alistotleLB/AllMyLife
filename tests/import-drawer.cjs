/*
 * Importing photos and videos, as the person sees it: the drawer (public/importdrawer.js).
 * drawer:     from the first folder to Remove this import, in the page, on the made-up archive.
 * drawerlist: the folders on the list: adding, taking off, choosing subfolders, the small window, dark mode.
 * drawerstops: what can go wrong on the way: no room, the folder away, the archive away, a drive that fills up,
 *             pausing, closing, cancelling both ways, files that can't be read, one import at a time.
 * drawercounts: the sum on the Choose step and after, only new ones counted while copying, the folder left out last
 *             time, damaged photos, the word on a backup, what a screen reader hears, and Delete in the panel.
 * drawerdocs: documents: along with the photos of a folder, left out and remembered, and an import begun in Documents;
 * drawerdocslate: whole files compared: it shows, it can be given up, and a file that goes away meanwhile.
 * drawerapp:  the same in the desktop app (its own pickers, processes and hidden window), closed while copying and
 *             opened again. With --built it runs the packed app (release/win-unpacked).
 *
 * drawerways: the one way in with its two choices, and what will be added in one unit.
 *
 *   npm test -- --only drawerways,drawer,drawerlist,drawerstops,drawercounts,drawerdocs,drawerdocslate,drawerapp [--shots <dir>]
 *
 * In the page tests the desktop app's part is a stand-in: `imports.pick()` answers what the test says was picked,
 * offered to the server the way the desktop app does it.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const D = require('./library-db.cjs');
const L = require('./library-import.cjs');
const A = require('../tools/make-photo-archive.cjs');
const B = require('./browser.cjs');
const { expect, waitFor, tmpDir, rm } = D;
const ROOT = path.join(__dirname, '..');
const eq = (a, b, what) => expect(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)} instead of ${JSON.stringify(b)}`);

// The desktop app's `imports`, for the two files that use it only (the rest of the page stays the browser version).
const STUB = `(() => {
  window.__next = {};
  const offer = async (kind) => {
    const x = window.__next[kind];
    if (!x) return null;
    const r = await fetch('api/library/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'offer', args: /^(doc)?(folder|files)$/.test(kind) ? { paths: x } : { dir: x } }) });
    return { token: (await r.json()).token, names: [].concat(x).map((p) => p.split(/[\\\\/]/).pop()), count: [].concat(x).length };
  };
  const desk = { imports: { pick: offer, dropped: () => offer('folder'), showFolder: async () => (window.__shown = (window.__shown || 0) + 1, true) } };
  Object.defineProperty(window, 'allmylifeDesktop', { get: () => (/libimport\\.js|importdrawer\\.js/.test(new Error().stack) ? desk : undefined) });
})()`;

// What the tests do on the drawer, the same in Edge and in the desktop app. b: { ev, waitFor }.
function hands(b) {
  const h = {
    st: () => b.ev('LLImportDrawer.state()'),
    text: (sel = '#importDrawer') => b.ev(`(document.querySelector(${JSON.stringify(sel)}) || { innerText: '' }).innerText.replace(/\\s+/g, ' ').trim()`),
    line: () => h.text('#importStrip:not([hidden])'),
    modal: () => h.text('#modal:not([hidden]) #modalCard'),
    toast: () => h.text('#toast:not([hidden])'),
    until: (cond, what, ms = 15000) => b.waitFor(cond, ms).catch(async () => { throw new Error(`${what}. The drawer: ${JSON.stringify(await h.text())}; the line: ${JSON.stringify(await h.line())}; the dialog: ${JSON.stringify(await h.modal())}; the message: ${JSON.stringify(await h.toast())}`); }),
    // A click the way a person makes it: on something that shows and isn't switched off (in Details: opened first).
    async press(sel, what = sel) {
      await b.ev(`(() => { const x = document.querySelector(${JSON.stringify(sel)}); const d = x && x.closest('details[data-backup-more]'); if (d) d.open = true; return 1; })()`);
      await h.until(`(() => { const x = document.querySelector(${JSON.stringify(sel)}); return x && !x.disabled && x.offsetParent; })()`, `${what} can’t be pressed`);
      await b.ev(`document.querySelector(${JSON.stringify(sel)}).click(), 1`);
    },
    act: (name, where = '#importDrawer') => h.press(`${where} [data-pim="${name}"]`),
    onLine: (name) => h.act(name, '#importStrip'),
    step: (s, ms) => h.until(`LLImportDrawer.state().open && LLImportDrawer.state().step === '${s}'`, `the drawer didn’t come to “${s}”`, ms),
    phase: (p, ms = 60000) => h.until(`(LLImportDrawer.state().job || {}).phase === '${p}'`, `the import isn’t “${p}”`, ms),
    ready: () => h.until(`window.LLImportDrawer && window.__allmylifeUndo && __allmylifeUndo.lib && __allmylifeUndo.lib.state().loaded && document.querySelector('#importDrawer')`, 'the page didn’t start', 30000),
    open: async () => {
      await b.ev('LLLibImport.open().then(() => 1)');
      await h.step('start');
    },
    days: () => b.ev(`(() => { const d = __allmylifeUndo.data(); return d.events.filter((e) => e.photosDay).map((e) => e.photosDay).sort(); })()`),
    toggle: (k) => h.press(`#importDrawer .fbi-tog[data-opt="${k}"]`),
    // The list a "See the list" opens: its title, and its rows; closed again.
    async list(which, where = '#importDrawer') {
      await h.press(`${where} [data-pim="list"][data-list="${which}"]`);
      await h.until(`document.querySelector('.pim-dialog .pim-files')`, `the list “${which}” didn’t open`);
      const r = await b.ev(`({ title: document.querySelector('.pim-dialog h2').innerText.replace(/\\s+/g, ' ').trim(), rows: [...document.querySelectorAll('.pim-files li span')].map((x) => x.innerText || x.title) })`);
      await h.press('.pim-dialog [data-close]');
      return r;
    },
  };
  return h;
}

// A page on a server with the test hooks, with the stand-in in place before the page's scripts run.
async function page(dir, { env = {}, width = 1440, height = 900, dark = false } = {}) {
  const s = await D.startServer(dir, { env });
  let b;
  try {
    b = await B.open({ port: s.port, dataDir: dir, attach: true, width, height, dark });
    await b.cdp('Page.addScriptToEvaluateOnNewDocument', { source: STUB });
    await b.reload();
  } catch (err) {
    if (b) await b.close();
    await s.stop();
    throw err;
  }
  const h = hands(b);
  await h.ready();
  const next = (kind, x) => b.ev(`window.__next[${JSON.stringify(kind)}] = ${JSON.stringify(x)}, 1`);
  return { s, b, h, next, close: async () => { await b.close(); await s.stop(); } };
}

const wait = B.sleep;
const cap = (b, shots) => async (name) => {
  if (!shots) return;
  await wait(500); // the timeline has moved to its new view
  await b.shot(path.join(shots, `${name}.png`));
};
const clean = (b) => expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ').slice(0, 500)}`);
// What the archive's own list says a first import brings in.
function expected(a) {
  const good = Object.entries(a.files).filter(([k, f]) => f.status === 'import' && k !== 'Family/undated.png');
  return { n: good.length, photos: good.filter(([, f]) => f.kind === 'photo').length, videos: good.filter(([, f]) => f.kind === 'video').length };
}

// ---------- from the first folder to Remove this import ----------
async function drawer({ shots } = {}) {
  const t = L.setting('impdrawer');
  const { dir, a, box } = t;
  const pv = path.join(box, 'Pictures', 'AllMyLife'); // the folder it suggests
  fs.mkdirSync(path.dirname(pv), { recursive: true });
  // A video whose only date may be the day it was saved: no photo of that day agrees.
  fs.writeFileSync(path.join(a.root, 'Videos', 'saved later.mp4'), A.movie({ created: A.QT('2017-03-03T10:00:00Z'), codec: 'avc1', w: 1280, h: 720 }));
  const want = expected(a);
  want.n++, want.videos++;
  const p = await page(dir, { env: { ALLMYLIFE_TEST_PICTURES: path.dirname(pv) } });
  const { b, h, next, s } = p;
  const shot = cap(b, shots);
  try {
    // The ⋯ menu leads here too.
    await b.ev(`document.querySelector('#menuBtn').click(), 1`);
    await h.press('#menu [data-sub="import"]', 'Import… in the menu');
    await shot('menu');
    await h.press('#menu [data-act="import-photos"]', 'Import photos and videos… in the menu');
    await h.press('#modalCard [data-way="all"]');
    await h.step('start');
    await b.key('Escape');
    // The Personal Media Library has its Import… button, and it leads here.
    await b.ev('LLPhotos.open(), 1');
    await h.press('#photosWin [data-pw-import]', 'Import… in your Personal Media Library');
    await h.step('start');
    // Over the library, which stays as it is behind; never back on the timeline.
    const lies = () => b.ev(`(() => { const r = document.querySelector('#importDrawer').getBoundingClientRect(); const top = document.elementFromPoint(r.x + r.width / 2, r.y + 30); const beside = document.elementFromPoint(20, innerHeight - 20); return [LLPhotos.isOpen(), !!top.closest('#importDrawer'), beside.id, document.querySelector('.layout').inert, r.height > 200 && r.bottom < innerHeight && r.top > 0].join(); })()`);
    eq(await lies(), 'true,true,drawerDim,true,true', 'where the import opened from the library lies');
    expect(/How it works/i.test(await h.text()) && !/on your timeline/.test(await h.text()), `the first step shows ${await h.text()}`);
    await shot('over-library');
    // P, and Esc, are the import's now: Esc closes it, and the library is still there.
    await b.ev('document.activeElement.blur(), 1');
    await b.key('p');
    expect((await h.st()).open && (await b.ev('LLPhotos.isOpen()')), 'P closed the library under the import');
    await b.key('Escape');
    expect(!(await h.st()).open && (await b.ev(`LLPhotos.isOpen() && !document.querySelector('.layout').inert && document.querySelector('#drawerDim').hidden && !!document.activeElement.closest('#photosWin')`)), 'Esc did not lead back to the library');
    // From a list with a search in it, through a whole choice and Cancel: the same list, the same search.
    await b.ev(`(() => { const q = document.querySelector('[data-pw-q]'); q.value = '2011'; q.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    await h.press('#photosWin [data-pw-import]', 'Import… in your Personal Media Library');
    await h.step('start');
    await next('folder', [a.root]);
    await h.act('folder');
    await h.step('choose');
    eq(await lies(), 'true,true,drawerDim,true,true', 'where the choices lie');
    await shot('over-library-choose');
    await b.click({ x: 20, y: 880 }); // beside it: what took minutes stays
    expect((await h.st()).open, 'a click beside the choices closed them');
    await h.act('close');
    expect(!(await h.st()).open && (await b.ev(`LLPhotos.isOpen() && document.querySelector('[data-pw-q]').value === '2011'`)), 'Cancel did not lead back to the same search in the library');
    await next('folder', null);
    await b.ev('LLPhotos.close(), 1');
    await h.open();
    // Nothing picked: still here. Then the archive.
    await h.act('folder');
    await wait(300);
    expect((await h.st()).step === 'start' && !(await h.st()).msg, 'cancelling the picker changed the first step');
    await next('folder', [a.root]);
    await h.act('folder');
    await h.step('choose');
    const calc = (await h.st()).calc;
    eq([calc.photos, calc.videos], [want.photos, want.videos], 'the new photos and videos');
    const all = await h.text();
    for (const x of ['Will be added', 'Already in your Personal Media Library', 'Same file twice, kept once', 'Can’t be imported yet', 'Won’t be imported', 'Edits and notes, kept with their photos', 'Enough room', 'Your originals won’t be changed or moved']) expect(all.includes(x), `the second step doesn’t say “${x}”: ${all}`);
    expect(all.includes(`Import ${want.photos} photos and ${want.videos} videos`), `the button says otherwise: ${all.slice(-160)}`);
    const shownPath = await b.ev(`document.querySelector('.pim-path').title`);
    expect(path.resolve(shownPath) === path.resolve(pv), `it would copy to ${shownPath}`);
    // Every number has its list, and the lists hold as many.
    for (const [which, n] of [['already', 1], ['twice', 1], ['waiting', null], ['not', null], ['sidecars', null]]) {
      const l = await h.list(which);
      const count = Number(/\d+$/.exec(l.title)[0]);
      expect(l.rows.length === count && (n === null || n === count) && count > 0, `the list “${l.title}” has ${l.rows.length} rows`);
    }
    eq((await h.list('already')).rows, ['Photos Archive/Family/undated.png'], 'what is here already');
    expect((await h.list('albums')).rows[0] === 'Photos Archive', 'the albums don’t start with the folder itself');
    // The Photos layer as it will be, under the real layers; the switches change it.
    const bars = (cls) => b.ev(`document.querySelectorAll('#lanes .${cls}').length`);
    expect((await bars('pim-c-add')) > 3 && (await bars('pim-c-out')) > 0, 'the preview is not on the timeline');
    await shot('choose');
    await h.act('adv');
    const before = (await h.st()).calc;
    await h.toggle('nameDates');
    await h.toggle('uncertain');
    const after = (await h.st()).calc;
    expect(after.onDays > before.onDays && after.days > before.days && after.left === 0, `the advanced switches left ${JSON.stringify([before.onDays, after.onDays, after.left])}`);
    await b.waitFor(`!document.querySelector('#lanes .pim-c-out')`, 3000);
    await shot('choose-advanced');
    await h.toggle('uncertain');
    await h.toggle('timeline');
    await b.waitFor(`!document.querySelector('#lanes .pim-c-add')`, 3000);
    await shot('no-timeline');
    expect(/in your Personal Media Library/.test(await h.text()) && !/on your timeline [0-9]/.test(await h.text()), 'with the timeline off it still counts days');
    await h.toggle('timeline');
    const plan = (await h.st()).calc;
    // Esc doesn't throw away minutes of looking.
    await b.ev(`document.querySelector('#pimTitle').focus(), 1`);
    await b.key('Escape');
    expect((await h.st()).open, 'Esc closed the choices');

    await h.act('import');
    await h.until(`!LLImportDrawer.state().open`, 'the drawer didn’t fold');
    await h.phase('done');
    await h.until(`/Added/.test(document.querySelector('#importStrip').innerText)`, 'the line doesn’t say what was added');
    expect((await h.line()).includes(`Added ${want.photos} photos and ${want.videos} videos`), `the line says ${await h.line()}`);
    const l = L.whole(dir, pv, 'imported from the drawer');
    eq(l.live.length, want.n, 'the pictures in the library');
    expect(l.albums.length > 4 && l.albums.includes('Photos Archive/Travels/Lisbon 2019'), `the albums are ${l.albums}`);
    // The Photos layer is there, with the very days the preview promised.
    await h.until(`__allmylifeUndo.live().events.filter((e) => e.photosDay).length === ${plan.days}`, `the timeline doesn’t have the ${plan.days} days it promised`);
    eq((await h.days())[0], plan.from, 'the first day');
    await shot('done');
    // The details, and the pictures.
    await h.onLine('seedone');
    await h.step('details');
    const det = await h.text();
    expect(det.includes(`On ${plan.days} days of your timeline`) && /Already in your Personal Media Library/i.test(det) && /Can’t be imported yet/.test(det), `the details say ${det}`);
    for (const which of ['already', 'twice', 'not', 'sidecars']) expect((await h.list(which)).rows.length > 0, `the list “${which}” of the finished import is empty`);
    eq((await h.list('waiting')).rows.length, Object.values(a.files).filter((f) => f.status === 'waiting').length, 'the list of what waits');
    await shot('details');
    await h.act('show');
    await h.until(`LLPhotos.isOpen() && document.querySelector('[data-pw-view="imp:${l.imports[0].id}"]')`, 'Show them did not open the import in your Personal Media Library');
    await b.ev('LLPhotos.close(), 1');

    // One picture goes into a memory (not saved yet when Remove is pressed), one gets a caption.
    const [inMemory, captioned] = l.live.filter((i) => i.on_timeline && i.kind === 'photo' && i.taken_from !== 'name').map((i) => i.id); // (the one dated by its name is needed below)
    await b.ev(`__allmylifeUndo.lib.change('Edit caption', [['set', ${JSON.stringify(captioned)}, 'caption', 'Mum’s favourite']])`);
    await b.ev(`(() => { const d = __allmylifeUndo.live(); const e = d.events.find((x) => x.start && !x.photosDay && !(x.items || []).length); e.items = [${JSON.stringify(inMemory)}]; e.title = 'Holds an imported picture'; return 1; })()`);
    await b.ev(`__allmylifeUndo.change(() => {}, 'Add photo'), 1`);

    // The same folder again: nothing new.
    await h.open();
    expect(/Earlier imports/i.test(await h.text()) && (await h.text()).includes(`${want.n} added`), `the first step doesn’t list the import: ${await h.text()}`);
    await shot('start-again');
    await h.act('folder');
    await h.step('choose');
    expect(/Nothing new to bring in/.test(await h.text()) && !(await b.ev(`!!document.querySelector('#importDrawer [data-pim="import"]')`)), `the same folder again shows ${await h.text()}`);
    expect(!(await b.ev(`!!document.querySelector('#importDrawer [data-pim="target"]')`)), 'the folder could be changed though it holds pictures');
    await shot('nothing-new');
    await h.act('again');
    await h.step('start');

    // Remove this import: what goes, what stays and why.
    await h.act('details');
    await h.step('details');
    await h.act('remove');
    await h.until(`/Remove this import/.test(document.querySelector('#modalCard').innerText)`, 'Remove this import… did not ask');
    // Changed your mind, with the keyboard: it is back on the button, not on the timeline behind.
    await b.key('Escape');
    await h.until(`document.querySelector('#modal').hidden && document.activeElement.dataset.pim === 'remove'`, 'the keyboard isn’t back on Remove this import…');
    await h.act('remove');
    await h.until(`/Remove this import/.test(document.querySelector('#modalCard').innerText)`, 'Remove this import… did not ask again');
    const ask = await h.modal();
    expect((([, p, v]) => +p + +v === want.n - 2)(/(\d+) photos and (\d+) videos/.exec(ask) || []) && ask.includes('1 in a memory') && ask.includes('1 changed by you') && /Its \d+ albums go with them/.test(ask), `Remove this import says: ${ask}`);
    await shot('remove');
    await h.press('#modalCard [data-c]');
    await h.until(`/moved to Recently deleted/.test(document.querySelector('#toast').innerText)`, 'removing was not confirmed', 30000);
    let left = L.library(dir);
    eq(left.live.map((i) => i.id).sort(), [inMemory, captioned].sort(), 'what stays after Remove this import');
    // Ctrl + Z right after it takes the removal back, not the change before it: pictures, albums and days.
    const daysOf = (want) => h.until(`__allmylifeUndo.live().events.filter((e) => e.photosDay).length === ${want}`, `the timeline doesn’t have ${want} days`);
    const steps = await b.ev('__allmylifeUndo.steps().past');
    await h.until(`__allmylifeUndo.live().events.filter((e) => e.photosDay).length <= 2`, 'the days of the removed pictures stayed');
    await b.ev('__allmylifeUndo.undo(), 1');
    await h.until(`/put back/.test(document.querySelector('#toast').innerText)`, 'Undo of the removal was not confirmed', 30000);
    left = L.library(dir);
    eq([left.live.length, left.albums, await b.ev('__allmylifeUndo.steps().past')], [want.n, l.albums, steps], 'after Undo: the pictures, the albums, the steps before it');
    eq((await b.ev(`__allmylifeUndo.lib.item(${JSON.stringify(captioned)}).caption`)), 'Mum’s favourite', 'the change before the removal');
    await daysOf(plan.days);
    await h.until(`/Remove this import|Earlier imports/i.test(document.querySelector('#importDrawer').innerText)`, 'the import is not listed again');
    // The same from the message's own button, asked from elsewhere (the Personal Media Library).
    const again1 = async () => {
      await b.ev(`LLImportDrawer.askRemove(${JSON.stringify(l.imports[0].id)}), 1`);
      await h.press('#modalCard [data-c]');
      await h.until(`/moved to Recently deleted/.test(document.querySelector('#toast').innerText)`, 'removing was not confirmed', 30000);
    };
    await again1();
    await h.press('#toast button');
    await h.until(`/put back/.test(document.querySelector('#toast').innerText)`, 'the message’s Undo did nothing', 30000);
    eq(L.library(dir).live.length, want.n, 'after the message’s Undo');
    // A change made since goes first; then the removal; then what came before it.
    // The message’s Undo is gone once Ctrl + Z did it: pressed late, it would take back the change before.
    await again1();
    await b.ev('__allmylifeUndo.undo(), 1');
    await h.until(`/put back/.test(document.querySelector('#toast').innerText) && !document.querySelector('#toast button')`, 'the old Undo is still there after Ctrl + Z', 30000);
    eq([L.library(dir).live.length, await b.ev('__allmylifeUndo.steps().past')], [want.n, steps], 'after Ctrl + Z');
    // It holds after a restart too.
    await again1();
    await b.ev('__allmylifeUndo.save()');
    await b.reload();
    await h.ready();
    await h.until(`__allmylifeUndo.steps().past === ${steps}`, 'the Undo steps didn’t come back');
    await b.ev('__allmylifeUndo.undo(), 1');
    await h.until(`/put back/.test(document.querySelector('#toast').innerText)`, 'after a restart Ctrl + Z undid something older', 30000);
    eq([L.library(dir).live.length, await b.ev('__allmylifeUndo.steps().past')], [want.n, steps], 'after a restart and Ctrl + Z');
    await next('folder', [a.root]);
    await h.open();
    await again1();
    await b.ev(`__allmylifeUndo.change((d) => { d.events.find((e) => e.title === 'Holds an imported picture').title = 'Later'; }, 'Rename'), 1`);
    await b.ev('__allmylifeUndo.undo(), 1');
    await h.until(`/Undid: Rename/.test(document.querySelector('#toast').innerText)`, 'the newest change was not undone first');
    eq(L.library(dir).live.length, 2, 'the removal stays');
    await b.ev('__allmylifeUndo.undo(), 1');
    await h.until(`/put back/.test(document.querySelector('#toast').innerText)`, 'the removal was not undone after that', 30000);
    // Ctrl + Z twice, quickly, after a change to a photo: that change and the removal, never the change before them.
    await again1();
    await b.ev(`__allmylifeUndo.lib.change('Caption', [['set', ${JSON.stringify(L.library(dir).live[0].id)}, 'caption', 'Quick']]).then(() => 1)`);
    await b.ev('Promise.all([__allmylifeUndo.undo(), __allmylifeUndo.undo()]).then(() => 1)');
    eq([L.library(dir).live.length, await b.ev('__allmylifeUndo.steps().past')], [want.n, steps], 'after two quick Ctrl + Z');
    await again1();
    left = L.library(dir);
    await h.until(`__allmylifeUndo.live().events.filter((e) => e.photosDay).length <= 2`, 'the days of the removed pictures stayed');
    // Closed with Cancel: nothing stays behind on the server.
    await h.act('close');
    await h.open();
    await h.act('folder');
    await h.step('choose');
    eq((await h.st()).calc.n, want.n - 2, 'the removed pictures can come in again');
    // Given up while the numbers are on their way: the late answer changes nothing.
    await h.act('again');
    await h.until(`!LLImportDrawer.state().job`, 'Back left the look');
    await b.ev(`window.__plan = LLLibImport.plan, LLLibImport.plan = () => window.__plan().then((x) => new Promise((ok) => setTimeout(() => ok(x), 1200))), 1`);
    await h.act('folder');
    await h.until(`/Adding it all up/.test(document.querySelector('#importDrawer').innerText)`, 'it didn’t add up');
    await h.act('stop');
    await wait(1600);
    expect((await h.st()).step === 'start', 'a plan that was given up came back');
    await b.ev('LLLibImport.plan = window.__plan, 1');
    // In again, now with dates from names; and a picture whose own file has gone is copied again.
    fs.rmSync(path.join(pv, ...left.live.find((i) => i.id === captioned).file.slice(3).split('/')));
    await h.act('folder');
    await h.step('choose');
    eq((await h.st()).calc.n, want.n - 1, 'a picture whose file is gone counts as new');
    await h.act('adv');
    await h.toggle('nameDates');
    await h.act('import');
    await h.phase('done');
    await h.until(`!document.querySelector('#importStrip').hidden`, 'no line at the end');
    const again = L.library(dir).live;
    const wa = again.find((i) => /WA0003/.test(i.file));
    eq([wa.taken, wa.taken_from, wa.on_timeline], ['2019-05-12', 'name', 1], 'the date in its name, the second time');
    await h.until(`__allmylifeUndo.live().events.some((e) => e.photosDay === '2019-05-12')`, 'the day in its name is not on the timeline');
    expect(again.length === want.n + 1, `after bringing them in again there are ${again.length}`);
    await h.open();
    await h.act('folder');
    await h.step('choose');
    await h.act('close');
    await wait(300);
    expect((await b.ev('LLLibImport.status().then((x) => x.job)')) === null, 'Cancel left the plan on the server');
    // The social import in the same place: only one of them shows.
    await h.open();
    await b.ev(`document.querySelector('[data-act="social"]').click(), 1`);
    await h.until(`!document.querySelector('#fbDrawer').hidden && document.querySelector('#importDrawer').hidden`, 'opening the social import left both open');
    await h.open();
    expect(await b.ev(`document.querySelector('#fbDrawer').hidden && document.body.classList.contains('fbi-open')`), 'opening the photo import left the social one open');
    await h.act('close');
    clean(b);
    expect(!s.err(), `the server reported: ${s.err().slice(0, 400)}`);
  } finally {
    await p.close();
    t.end();
  }
}

// ---------- what can go wrong on the way ----------
async function stops({ shots } = {}) {
  const t = L.setting('impstops');
  const { dir, a, box, pv } = t;
  const full = path.join(box, 'full.txt');
  const want = expected(a);
  // Enough to be in the middle of.
  const big = (folder, n, bytes = 5e6) => {
    fs.mkdirSync(folder, { recursive: true });
    for (let i = 0; i < n; i++) fs.writeFileSync(path.join(folder, `big${String(i).padStart(2, '0')}.bmp`), Buffer.concat([fs.readFileSync(path.join(a.root, 'Family/old.bmp')), crypto.randomBytes(bytes)]));
  };
  big(path.join(a.root, 'Videos'), 40);
  const p = await page(dir, { env: { ALLMYLIFE_TEST_GROUP: '3', ALLMYLIFE_TEST_FULL: full, ALLMYLIFE_TEST_PICTURES: path.join(box, 'OneDrive', 'Pictures') } });
  const { b, h, next, s } = p;
  const shot = cap(b, shots);
  const paused = async (re, what) => {
    await h.phase('paused');
    await h.until(`${re}.test(document.querySelector('#importStrip').innerText)`, `${what}: the line says something else`);
  };
  const some = (n) => waitFor(() => L.library(dir).live.length >= n, `${n} pictures`, 30000);
  try {
    // The folder it suggests, when the usual one is OneDrive's; another one; one that can't be.
    await next('folder', [a.root]);
    await h.open();
    await h.act('folder');
    await h.step('choose');
    expect(/OneDrive uploads your Pictures folder/.test(await h.text()), `it doesn’t say why another folder is suggested: ${await h.text()}`);
    await next('target', path.join(a.root, 'Family'));
    await h.act('target');
    await h.until(`document.querySelector('#importDrawer .pim-warn')`, 'a folder inside the archive was taken');
    expect(await b.ev(`document.querySelector('#importDrawer [data-pim="import"]').disabled`), 'Import works with a folder that can’t be used');
    await shot('target-refused');
    await next('target', path.join(box, 'OneDrive', 'Mine'));
    await h.act('target');
    await h.until(`/OneDrive would upload everything/.test(document.querySelector('#importDrawer').innerText)`, 'no word about OneDrive');
    await next('target', pv);
    await h.act('target');
    await h.until(`document.querySelector('.pim-path').title === ${JSON.stringify(pv)} && !document.querySelector('#importDrawer .pim-warn')`, 'the folder chosen is not shown');
    // Too little room: Import waits until there is.
    await b.ev(`window.__lookAt = LLLibImport.lookAt; LLLibImport.lookAt = (t) => window.__lookAt(t).then((x) => ({ ...x, free: 5e6 })), 1`);
    await b.ev(`window.__pickTarget = LLLibImport.pickTarget; LLLibImport.pickTarget = () => window.__pickTarget().then((x) => ({ ...x, free: 5e6 })), 1`);
    await h.act('target');
    await h.until(`/ short/.test(document.querySelector('#importDrawer').innerText)`, 'too little room is not said');
    expect(await b.ev(`document.querySelector('#importDrawer [data-pim="import"]').disabled`), 'Import works without room');
    await shot('no-room');
    await b.ev(`LLLibImport.lookAt = window.__lookAt, LLLibImport.pickTarget = window.__pickTarget, 1`);
    await h.act('refold');
    await h.until(`/Enough room/.test(document.querySelector('#importDrawer').innerText)`, 'Check again did not see the room');

    // The drive fills up while copying; then there is room again.
    fs.writeFileSync(full, 'tmp:20');
    await h.act('import');
    await paused('/drive you’re copying to is full/', 'a full drive');
    let l = L.whole(dir, pv, 'a full drive');
    expect(l.live.length > 0 && l.live.length < want.n + 40, `with the drive full ${l.live.length} are in`);
    await shot('disk-full');
    await h.onLine('continue'); // still full
    await wait(400);
    await paused('/drive you’re copying to is full/', 'still a full drive');
    // One at a time: opening it shows this one instead.
    await b.ev('LLLibImport.open().then(() => 1)');
    expect(!(await h.st()).open && /Continue or cancel this import first/.test(await h.toast()), `a second import: ${await h.toast()}`);
    // The page is loaded again: the import is still there.
    await b.reload();
    await h.ready();
    await paused('/drive you’re copying to is full/', 'after loading the page again');
    // Room for the pictures, but not for their details.
    fs.writeFileSync(full, 'meta:1');
    await h.onLine('continue');
    await wait(400);
    await paused('/drive you’re copying to is full/', 'a drive full for the details');
    l = L.library(dir);
    fs.rmSync(full);
    await h.onLine('continue');
    await some(l.live.length + 4);
    await h.onLine('pause');
    await paused('/^Import paused/', 'Pause');
    L.whole(dir, pv, 'paused from the line');
    await shot('paused');
    // The archive's drive goes away, then the other one.
    fs.renameSync(a.root, `${a.root} gone`);
    await h.onLine('continue');
    await paused('/“Photos Archive” can’t be reached/', 'the archive away');
    await shot('source-gone');
    fs.renameSync(`${a.root} gone`, a.root);
    fs.renameSync(pv, `${pv} gone`);
    await h.onLine('continue');
    await h.until(`/can’t be reached/.test(document.querySelector('#toast').innerText)`, 'continuing without the folder says nothing');
    fs.renameSync(`${pv} gone`, pv);
    // A file that went meanwhile is listed; put back, Try again brings it.
    const lost = path.join(a.root, 'Videos', 'big39.bmp');
    fs.renameSync(lost, path.join(box, 'big39.bmp'));
    await h.onLine('continue');
    await h.phase('done');
    await h.until(`/1 couldn’t be copied/.test(document.querySelector('#importStrip').innerText)`, 'the failed file is not on the line');
    await h.onLine('seedone');
    await h.step('details');
    eq((await h.list('failed')).rows, ['Photos Archive/Videos/big39.bmp'], 'the failed files');
    await shot('failed');
    fs.renameSync(path.join(box, 'big39.bmp'), lost);
    // Tried again and stopped: back at the finished import, with its list.
    fs.writeFileSync(full, 'slow:3000');
    await h.act('retry');
    await h.onLine('cancel');
    await h.until(`/Stop trying/.test(document.querySelector('#modalCard').innerText)`, 'the question about a retry');
    await shot('stop-retry');
    await h.press('#modalCard [data-c="keep"]');
    await h.phase('done');
    await h.until(`/1 couldn’t be copied/.test(document.querySelector('#importStrip').innerText)`, 'after stopping a retry, the failed file is not on the line');
    fs.rmSync(full);
    await h.onLine('seedone');
    await h.step('details');
    eq((await h.list('failed')).rows, ['Photos Archive/Videos/big39.bmp'], 'the failed files, after stopping a retry');
    fs.writeFileSync(full, 'slow:400');
    await h.act('retry');
    await h.onLine('cancel');
    await h.until(`/Stop trying/.test(document.querySelector('#modalCard').innerText)`, 'cancelling a retry asks something else');
    expect(!(await b.ev(`!!document.querySelector('#modalCard [data-c="remove"]')`)), 'cancelling a retry offers to remove the whole import');
    await h.press('#modalCard [data-close]');
    fs.rmSync(full);
    await h.until(`(LLImportDrawer.state().job || {}).phase === 'done' && !LLImportDrawer.state().job.failed`, 'Try again left it out', 30000);
    eq(L.whole(dir, pv, 'after everything').live.length, want.n + 40, 'every file is in');
    await h.onLine('dismiss');
    expect(!(await h.line()), 'Close left the line');

    // What was found can't be fetched: said, and that look is given up here and on the server.
    const second = path.join(box, 'A second folder');
    big(second, 240, 2e6);
    await b.ev(`(() => { const plan = LLLibImport.plan; LLLibImport.plan = () => { LLLibImport.plan = plan; return Promise.reject(new Error('The answer was cut off.')); }; return 1; })()`);
    await next('folder', [second]);
    await h.open();
    await h.act('folder');
    await h.until(`/The answer was cut off/.test(document.querySelector('#importDrawer').innerText)`, 'a plan that can’t be fetched says nothing');
    await h.step('start');
    await h.until(`!LLImportDrawer.state().job`, 'the look that can’t be shown stays');
    clean(b);

    // Its folder away when choosing.
    fs.renameSync(pv, `${pv} gone`);
    await next('folder', [second]);
    await h.open();
    await h.act('folder');
    await h.step('choose');
    expect(/This folder can’t be reached/.test(await h.text()) && (await b.ev(`document.querySelector('#importDrawer [data-pim="import"]').disabled`)), `without the folder it shows ${await h.text()}`);
    await shot('folder-away');
    fs.renameSync(`${pv} gone`, pv);
    await h.act('refold');
    await h.until(`!document.querySelector('#importDrawer [data-pim="import"]').disabled`, 'the folder is back, and Import stays off');
    // Cancelled while copying, keeping what is there; then again, taking it away.
    const n0 = want.n + 40;
    fs.writeFileSync(full, 'slow:15');
    await h.act('import');
    await some(n0 + 4);
    await h.until(`/ min left|under a minute/.test(document.querySelector('#importStrip').innerText)`, 'the time left is not said');
    await shot('copying');
    await h.onLine('cancel');
    await h.until(`/Cancel this import/.test(document.querySelector('#modalCard').innerText)`, 'Cancel… did not ask');
    await shot('cancel');
    await h.press('#modalCard [data-c="keep"]');
    await h.until(`!LLImportDrawer.state().job && /Import cancelled. [0-9]+ photos stay in your Personal Media Library/.test(document.querySelector('#toast').innerText)`, 'cancelling was not confirmed', 30000);
    const kept = L.whole(dir, pv, 'cancelled').live.length;
    expect(kept > n0 && kept < n0 + 240, `cancelling kept ${kept - n0} of 240`);
    await h.open();
    await h.act('folder');
    await h.step('choose');
    eq((await h.st()).calc.n, 240 - (kept - n0), 'what is left to bring in');
    await h.act('import');
    await some(kept + 4);
    await h.onLine('cancel');
    await h.press('#modalCard [data-c="remove"]');
    await h.until(`!LLImportDrawer.state().job && /moved to Recently deleted/.test(document.querySelector('#toast').innerText)`, 'cancelling and removing was not confirmed', 30000);
    eq(L.whole(dir, pv, 'cancelled and removed').live.length, kept, 'what stays after cancelling and removing');
    // All of a folder is here already, but one of the copies is damaged: that one can be imported.
    fs.truncateSync(path.join(pv, 'Photos Archive', 'Videos', 'big39.bmp'), 1000);
    await next('folder', [a.root]);
    await h.open();
    await h.act('folder');
    await h.step('choose');
    eq([(await h.st()).calc.n, (await b.ev(`document.querySelector('#importDrawer [data-pim="import"]').innerText`)).trim()], [1, 'Import 1 photo'], 'with one damaged copy');
    clean(b);
    expect(!s.err(), `the server reported: ${s.err().slice(0, 400)}`);
  } finally {
    await p.close();
    t.end();
  }
}

// ---------- what it counts, says and remembers ----------
async function counts({ shots } = {}) {
  const t = L.setting('impcounts');
  const { dir, box } = t;
  const pv = path.join(box, 'Pictures', 'AllMyLife');
  fs.mkdirSync(path.dirname(pv), { recursive: true });
  const full = path.join(box, 'full.txt');
  const root = path.join(box, 'My archive');
  const put = (rel, buf) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), buf);
    return buf;
  };
  const { real } = require('../tools/make-real-photos.cjs');
  let seed = 0;
  const on = (day, hour) => A.tiff({ ifd0: [[0x010f, 2, 'Canon']], exif: [[0x9003, 2, `${day.replace(/-/g, ':')} ${hour}:00:00`]] });
  const pic = (day, hour = 12) => real({ w: 64, h: 48, seed: ++seed, exif: on(day, hour) });
  for (let i = 0; i < 20; i++) put(`Family/old${i}.jpg`, pic(`2019-05-${10 + i}`));
  const p = await page(dir, { env: { ALLMYLIFE_TEST_GROUP: '2', ALLMYLIFE_TEST_FULL: full, ALLMYLIFE_TEST_PICTURES: path.dirname(pv) } });
  const { b, h, next, s } = p;
  const shot = cap(b, shots);
  const heard = () => b.ev(`window.__said`);
  const bar = () => b.ev(`Number(document.querySelector('#photosCount').textContent.replace(/\\D/g, ''))`);
  const sum = () => b.ev(`[...document.querySelectorAll('#importDrawer .pim-found li')].map((x) => [x.querySelector('.nm').firstChild.textContent || x.querySelector('.nm').textContent, Number(x.querySelector('b').textContent.replace(/\\D/g, ''))])`);
  const adds = async (what) => {
    const all = Number(/(\d+) files/i.exec(await h.text())[1]);
    const rows = await sum();
    eq(rows.reduce((n, [, x]) => n + x, 0), all, `${what}: the lines add up to all the files (${JSON.stringify(rows)})`);
    return rows;
  };
  try {
    await b.ev(`(() => { window.__said = []; const e = document.querySelector('#importSaid'); new MutationObserver(() => e.textContent && window.__said.push(e.textContent)).observe(e, { childList: true, characterData: true, subtree: true }); return 1; })()`);
    const before = await bar();
    await h.open();
    expect(await b.ev(`document.querySelectorAll('#importDrawer ol').length`) === 1, 'the first step has two numbered lists');
    await next('folder', [root]);
    await h.act('folder');
    await h.step('choose');
    await h.act('import');
    await h.phase('done');
    await h.until(`Number(document.querySelector('#photosCount').textContent.replace(/\\D/g, '')) === ${before + 20}`, 'the Photos button doesn’t count what came in, without opening the library');

    // No second copy yet: said, and it leads to the card in Settings.
    await h.until(`/no second copy yet/.test(document.querySelector('#importStrip').innerText)`, 'nothing about a second copy');
    await h.onLine('backup');
    await h.until(`(() => { const x = document.querySelector('#modalCard [data-backup]'); if (!x || document.activeElement !== x) return false; const r = x.getBoundingClientRect(); return r.top > 0 && r.bottom < innerHeight; })()`, 'the card where a backup is chosen didn’t open');
    await b.key('Escape');
    await h.onLine('dismiss');

    // More of it: 12 new, two of those damaged, one twice, a file that can’t be added, and a folder that is left out.
    for (let i = 0; i < 9; i++) put(`Family/new${i}.jpg`, Buffer.concat([pic(`2021-03-${10 + i}`), crypto.randomBytes(2e6)]));
    put('Family/good.jpg', pic('2021-06-01', 12));
    put('Family/bad.jpg', ((x) => x.subarray(0, x.length - 900))(pic('2021-06-01', 9))); // the first of its day
    put('Family/worse.jpg', pic('2021-07-01').subarray(0, 300));
    put('Again/again.jpg', fs.readFileSync(path.join(root, 'Family/good.jpg')));
    put('Family/list.xyz', Buffer.from('no photo and no document'));
    for (let i = 0; i < 5; i++) put(`Downloads/meme${i}.jpg`, pic('2020-01-01'));
    put('Downloads/Deep/meme.jpg', pic('2020-01-02'));
    await h.open();
    await h.act('folder');
    await h.step('choose');
    await adds('everything in');
    await h.press('.pim-src [data-pim="subs"]');
    await h.until(`document.querySelector('.pim-tree input')`, 'the subfolders didn’t open');
    await b.ev(`[...document.querySelectorAll('.pim-tree [data-tick]')].find((x) => x.dataset.tick === 'My archive/Downloads').click(), 1`);
    await h.press('.pim-dialog [data-done]');
    await h.until(`LLImportDrawer.state().left.length === 2`, 'Downloads is not left out');
    await h.until(`/In Downloads, left out/.test(document.querySelector('#importDrawer').innerText)`, 'the folder left out has no line');
    const rows = await adds('with a folder left out');
    eq([rows[0][1], (await h.st()).calc.n], [12, 12], 'what will be added, in the sum and on the button');
    expect(/Import 12 photos/.test(await h.text()), 'the button says another number');
    await shot('sum');
    await h.press('[data-pim="list"][data-list="twice"]');
    await h.until(`/Again.again\\.jpg/.test(document.querySelector('.pim-files').innerText)`, 'the second copy isn’t listed');
    expect(/Same as My archive.(Family.good|Again.again)\.jpg/.test(await h.text('.pim-files')), `the list doesn’t say where the first one is: ${await h.text('.pim-files')}`);
    await h.press('.pim-dialog [data-close]');
    // The explanation of the copies in view at the audit's window size.
    await b.cdp('Emulation.setDeviceMetricsOverride', { width: 1384, height: 861, deviceScaleFactor: 1, mobile: false });
    await wait(200);
    eq(await b.ev(`(() => { const r = document.querySelector('#importDrawer .fbi-body').getBoundingClientRect(); return ['#pimStoreS', '.pim-found li:last-child'].map((q) => { const x = document.querySelector('#importDrawer ' + q).getBoundingClientRect(); return x.top >= r.top && x.bottom <= r.bottom; }); })()`), [true, true], 'the words on the copies, and Won’t be imported, without scrolling');
    await shot('sum-1384');

    // The social import wants this place: asked first.
    await b.ev(`document.querySelector('[data-act="social"]').click(), 1`);
    await h.until(`/Leave this import/.test(document.querySelector('#modalCard').innerText)`, 'opening the social import threw the look away without asking');
    await shot('leave');
    await h.press('#modalCard [data-close]');
    eq([(await h.st()).step, (await h.st()).calc.n], ['choose', 12], 'after staying');

    // Copying: only the new ones, from the first to the last; the same numbers once paused.
    fs.writeFileSync(full, 'slow:150');
    await h.act('import');
    await h.until(`/[1-9] of 12 photos/.test(document.querySelector('#importStrip').innerText)`, 'the line doesn’t count the new ones');
    await h.onLine('cancel');
    await h.until(`/new photos? (has|have) been copied so far/.test(document.querySelector('#modalCard').innerText)`, 'the question doesn’t say how many new ones there are');
    const asked = await h.modal();
    const n = Number(/(\d+) new photo/.exec(asked)[1]);
    expect(n >= 1 && n <= 12, `it asks about ${asked}`);
    await h.until(`Number((/(\\d+) new photo/.exec(document.querySelector('#modalCard').innerText) || [])[1]) > ${n}`, 'the question stays at the first number while copying goes on');
    await h.press('#modalCard [data-close]');
    await h.until(`LLImportDrawer.state().job.news.done > 3`, 'copying stopped');
    await h.onLine('pause');
    const running = await b.ev(`({ ...LLImportDrawer.state().job.news })`);
    await h.phase('paused');
    const paused = (await h.st()).job.news;
    expect(paused.total === 12 && running.total === 12 && paused.bytesTotal === running.bytesTotal && paused.done >= running.done, `pausing changed the numbers from ${JSON.stringify(running)} to ${JSON.stringify(paused)}`);
    fs.rmSync(full);
    await h.onLine('continue');
    await h.phase('done');
    await h.until(`/2 photos are damaged/.test(document.querySelector('#importStrip').innerText)`, 'the damaged photos are not counted apart');
    expect(/Added 12 photos/.test(await h.line()), `at the end the line says ${await h.line()}`);
    const said = await heard();
    expect(said.some((x) => /will be added/.test(x)) && said.some((x) => /^Copied \d+ of 12 photos/.test(x)) && said.some((x) => /^Import finished\. Added 12 photos/.test(x)), `a screen reader heard ${JSON.stringify(said)}`);
    await shot('damaged');
    // The day a damaged photo is first of shows the good one: as soon as it is in, and once the hidden window has looked.
    const day = `__allmylifeUndo.picsOf(__allmylifeUndo.live().events.find((e) => e.photosDay === '2021-06-01').id)`;
    // (The damaged one is listed after the photos that can be shown.)
    const [good, bad] = await b.ev(`${day}.photos`);
    eq(await b.ev(`[${JSON.stringify(good)}, ${JSON.stringify(bad)}].map((id) => /(bad|worse)\\.jpg$/.test(__allmylifeUndo.lib.item(id).file))`), [false, true], 'the damaged photo of the day');
    eq(await b.ev(`${day}.face`), good, 'the face of the day before the hidden window has looked');
    await D.testOp(s.port, 'importSeen', { rows: [{ id: bad, shows: 0 }, { id: good, shows: 1 }] }); // (the desktop app's hidden window says so)
    await b.ev('__allmylifeUndo.lib.load().then(() => 1)');
    expect(await b.ev(`(() => { const d = ${day}; return d.face === d.photos[0] && d.photos[1] === ${JSON.stringify(bad)}; })()`), 'the damaged photo is the face of its day');

    // The details show the same sum.
    await h.onLine('seedone');
    await h.step('details');
    const after = await adds('in the details');
    eq([after[0], after.find((x) => /Downloads/.test(x[0]) || /left out/.test(x[0]))[1]], [['Added', 12], 6], 'what was added, and left out');
    for (const which of await b.ev(`[...document.querySelectorAll('#importDrawer [data-pim="list"]')].map((x) => x.dataset.list)`)) expect((await h.list(which)).rows.length > 0, `the list “${which}” is empty`);
    eq((await h.list('damaged')).rows.map((x) => x.split('/').pop()), ['bad.jpg', 'worse.jpg'], 'the damaged ones');
    await shot('sum-after');

    // The same folder again: Downloads stays out, with a folder that is new in it, and it says so.
    put('Downloads/Newer/meme.jpg', pic('2020-01-03'));
    put('Family/last.jpg', pic('2022-01-01'));
    await h.open();
    await h.act('folder');
    await h.step('choose');
    eq([(await h.st()).calc.n, (await h.st()).left.length], [1, 3], 'one more, with Downloads left out as last time');
    expect(/Downloads left out, as last time/.test(await h.text()), `it doesn’t say so: ${await h.text()}`);
    await shot('as-last-time');
    await h.press('#importDrawer [data-k="sum-subs"]');
    await h.until(`document.querySelector('.pim-tree input')`, 'Change didn’t open the subfolders');
    await h.press('.pim-ticks [data-every="1"]');
    await h.press('.pim-dialog [data-done]');
    await h.until(`LLImportDrawer.state().calc.n === 8`, 'the folder left out last time can’t come in');
    // Single files join the list too.
    const lone = path.join(box, 'lone.jpg');
    fs.writeFileSync(lone, pic('2022-02-02'));
    await next('files', [lone]);
    await h.act('morefiles');
    await h.until(`LLImportDrawer.state().calc && LLImportDrawer.state().calc.n === 9`, 'Add files… added nothing');

    // Delete, with memories picked on the timeline and the keyboard in the import: nothing goes.
    await h.act('close');
    await h.until(`!LLImportDrawer.state().open`, 'Cancel left it open');
    const events = () => b.ev(`__allmylifeUndo.live().events.length`);
    const had = await events();
    const pick = async () => {
      const m = await b.ev(`(() => { const r = [...document.querySelectorAll('#lanes [data-ev] .shape')].map((x) => x.getBoundingClientRect()).find((r) => r.top > 150 && r.bottom < 480 && r.left > 200 && r.right < 1200); return r && { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
      for (const type of ['mousePressed', 'mouseReleased']) await b.cdp('Input.dispatchMouseEvent', { type, x: m.x, y: m.y, button: 'left', clickCount: 1, modifiers: 8 });
      await h.until(`document.querySelector('#selBar') && !document.querySelector('#selBar').hidden`, 'Shift + click did not pick a memory');
    };
    const keys = async (where) => {
      for (const k of ['Delete', 'Backspace']) await b.key(k);
      await wait(150);
      eq([await events(), await h.modal()], [had, ''], `memories left, and what is asked, after Delete ${where}`);
    };
    await b.ev(`document.querySelector('#fitBtn').click(), 1`);
    await wait(900);
    await b.ev(`document.querySelector('#lanesWrap').scrollTop = 0, 1`);
    await wait(300);
    await pick();
    await h.open();
    await b.ev(`document.querySelector('#importDrawer [data-pim="folder"]').focus(), 1`);
    expect(await b.ev(`!document.querySelector('#selBar').hidden`), 'opening the import let go of the picked memory');
    await keys('with the keyboard in the panel');
    await b.ev(`document.querySelector('#importDrawer h2').focus(), 1`);
    await keys('with the keyboard on its title');
    await h.act('folder');
    await h.step('choose');
    await keys('after the panel was drawn again');
    fs.writeFileSync(full, 'slow:200');
    await b.ev(`document.querySelector('#importDrawer [data-pim="import"]').focus(), 1`);
    await h.act('import');
    await h.until(`!LLImportDrawer.state().open && !document.querySelector('#importStrip').hidden`, 'the drawer didn’t fold');
    await keys('right after the panel folded to its line');
    await b.ev(`document.querySelector('#importStrip button').focus(), 1`);
    await keys('with the keyboard in the line');
    fs.rmSync(full, { force: true });
    await h.phase('done');
    clean(b);
    expect(!s.err(), `the server reported: ${s.err().slice(0, 400)}`);
  } finally {
    await p.close();
    t.end();
  }
}

// ---------- in the desktop app ----------
// The app started as a person starts it (its real window, behind the others), driven over the DevTools protocol.
// (ready: false for a start that ends in a question instead of a timeline.)
async function desktop(appPath, env, { ready = true } = {}) {
  const port = await freePort();
  const child = spawn(require('electron'), [appPath, `--remote-debugging-port=${port}`, '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1 , EXCLUDE localhost'], { env: { ...process.env, ALLMYLIFE_TEST_QUIET: '1', ...env } });
  let said = '';
  child.stdout.on('data', (d) => (said += d));
  child.stderr.on('data', (d) => (said += d));
  const gone = new Promise((r) => child.on('exit', r));
  const errors = [];
  try {
    const target = await waitFor(async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page' && /^http:\/\/(localhost|127\.0\.0\.1):\d+\/$/.test(t.url)), 'the app’s window', 30000);
    const cdp = await B.connect(target.webSocketDebuggerUrl, (m) => m.method === 'Runtime.exceptionThrown' && errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
    await cdp('Runtime.enable');
    await cdp('Page.enable');
    const ev = async (expression) => {
      const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    const b = {
      ev, cdp, errors,
      waitFor: (cond, ms) => waitFor(() => ev(`!!(${cond})`).catch(() => false), cond, ms),
      shot: async (file) => fs.writeFileSync(file, Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).data, 'base64')),
      said: () => said,
      gone,
      // The window's ×.
      async quit() {
        ev('window.close()').catch(() => {});
        const out = await Promise.race([gone, wait(20000).then(() => 'still open')]);
        cdp.close();
        expect(out !== 'still open', 'the app did not close');
      },
      kill: () => child.exitCode === null && child.kill(),
    };
    if (ready) await hands(b).ready();
    return b;
  } catch (err) {
    child.kill();
    throw new Error(`${err.message}: ${said.slice(0, 600)}`);
  }
}
const freePort = () => new Promise((ok) => { const s = require('net').createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });

async function drawerApp({ appPath = ROOT, shots } = {}) {
  const box = tmpDir('impapp');
  let b = null;
  try {
    const a = A.make(path.join(box, 'files'));
    // Real pictures, many enough to close the app in the middle of; and a video that plays.
    const real = path.join(a.root, 'Holidays');
    fs.mkdirSync(real);
    const demo = fs.readFileSync(path.join(ROOT, 'demo', 'photos', 'bookfair.jpg'));
    for (let i = 0; i < 150; i++) fs.writeFileSync(path.join(real, `IMG_${String(i).padStart(4, '0')}.jpg`), Buffer.concat([demo, crypto.randomBytes(3e6 + i)]));
    fs.copyFileSync(path.join(__dirname, 'fixtures', 'plays.mp4'), path.join(real, 'plays.mp4'));
    const one = path.join(box, 'one more.png');
    fs.copyFileSync(path.join(ROOT, 'build', 'icon.png'), one);
    const data = path.join(box, 'data');
    fs.mkdirSync(path.join(data, 'photos'), { recursive: true });
    fs.writeFileSync(path.join(data, 'allmylife.json'), JSON.stringify({ version: 2, updatedAt: 'seed', settings: { seenVersion: require('../package.json').version, tourDone: true }, layers: [{ id: 'l1', name: 'Home', color: '#e8892d', kind: 'period' }], events: [{ id: 'e1', layerId: 'l1', title: 'A flat', start: '2012-01-01', end: '2020-01-01' }] }));
    const pv = path.join(box, 'pv', 'AllMyLife');
    fs.mkdirSync(path.dirname(pv));
    const slow = path.join(box, 'slow.txt'); // a slow drive until the app is closed: time to close it in the middle
    fs.writeFileSync(slow, 'slow:20');
    const env = { ALLMYLIFE_DATA_DIR: data, ALLMYLIFE_TEST_IMPORT: a.root, ALLMYLIFE_TEST_IMPORT_TO: pv, ALLMYLIFE_TEST_HOOKS: '1', ALLMYLIFE_TEST_FULL: slow };
    const live = () => L.library(data).live.length;

    b = await desktop(appPath, env);
    let h = hands(b);
    await b.ev('LLPhotos.open(), 1');
    await h.press('#photosWin [data-pw-empty] [data-pw-import]', 'Import… in your Personal Media Library');
    await h.step('start');
    await h.act('folder');
    await h.step('choose', 30000);
    await h.act('target');
    await h.until(`document.querySelector('.pim-path').title === ${JSON.stringify(pv)}`, 'the folder chosen is not shown');
    if (shots) await b.shot(path.join(shots, 'app-choose.png'));
    const { calc } = await h.st();
    await h.act('import');
    await waitFor(() => live() > 8, 'some pictures copied', 60000);
    if (shots) await b.shot(path.join(shots, 'app-copying.png'));
    // Closed in the middle; the next start offers the rest.
    await b.quit();
    L.whole(data, pv, 'after closing');
    const before = live();
    expect(before < calc.n, `closing the app came too late: ${before} of ${calc.n} were copied`);
    expect(L.library(data).imports[0].state === 'paused', 'closing left the import in another state');
    fs.rmSync(slow);
    b = await desktop(appPath, env);
    h = hands(b);
    await h.phase('paused');
    await h.until(`/^Import paused when AllMyLife closed/.test(document.querySelector('#importStrip').innerText)`, 'the next start does not offer the rest');
    if (shots) await b.shot(path.join(shots, 'app-paused.png'));
    await h.onLine('continue');
    await h.phase('done', 90000);
    await h.until(`!LLImportDrawer.state().looks`, 'the small pictures are not finished', 90000);
    await h.until(`/damaged/.test(document.querySelector('#importStrip').innerText)`, 'the photos that can’t be shown are not counted apart');
    const { job } = await h.st();
    const waiting = await b.ev(`LLLibImport.files(${JSON.stringify(job.id)}, 'waiting').then((x) => x.map((f) => f.path))`);
    const l = L.whole(data, pv, 'imported in the app');
    // Videos this computer can't play wait too: the made-up ones are headers only.
    expect(l.live.length === job.added && job.added >= 150 && l.live.some((i) => i.file.endsWith('plays.mp4')), `${job.added} added, ${l.live.length} in the library, ${waiting.length} waiting`);
    const holidays = l.live.filter((i) => /Holidays|IMG_0\d\d\d\.jpg$/.test(i.file) && i.kind === 'photo' && i.thumb);
    expect(holidays.length >= 150, `only ${holidays.length} have a small picture`);
    await h.onLine('showdone');
    await h.until(`LLPhotos.isOpen() && [...document.querySelectorAll('#photosWin img')].filter((i) => i.complete && i.naturalWidth > 1).length > 2`, 'the library does not show them', 20000);
    if (shots) await b.shot(path.join(shots, 'app-photos.png'));
    expect(!(await h.line()), 'the line is still there after Show them');
    // Files dragged from Windows onto the library.
    const at = await b.ev(`(() => { const r = document.querySelector('#photosWin').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    const files = { items: [], files: [one], dragOperationsMask: 1 };
    for (const type of ['dragEnter', 'dragOver']) await b.cdp('Input.dispatchDragEvent', { type, ...at, data: files });
    await h.until(`document.querySelector('#photosWin').classList.contains('pim-over')`, 'dragging files over the library shows nothing');
    if (shots) await b.shot(path.join(shots, 'app-drop.png'));
    await b.cdp('Input.dispatchDragEvent', { type: 'drop', ...at, data: files });
    await h.step('choose', 20000);
    eq([(await h.st()).calc.photos, (await h.st()).calc.videos], [1, 0], 'the dropped file');
    await h.act('import');
    await h.phase('done');
    // The first import is taken back.
    await h.open();
    await h.press(`#importDrawer [data-pim="details"][data-id="${job.id}"]`);
    await h.step('details');
    await h.act('remove');
    await h.press('#modalCard [data-c]');
    await h.until(`/moved to Recently deleted/.test(document.querySelector('#toast').innerText)`, 'removing was not confirmed', 30000);
    eq(L.library(data).live.map((i) => path.basename(i.file)), ['one more.png'], 'what stays');
    expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ').slice(0, 500)}`);
    await b.quit();
    b = null;
  } finally {
    if (b) b.kill();
    await wait(500);
    rm(box);
  }
}

// ---------- the folders on the list ----------
async function folders({ shots } = {}) {
  const t = L.setting('impdrawerlist');
  const { dir, a, box, pv } = t;
  fs.mkdirSync(path.dirname(pv), { recursive: true });
  // A second folder, with a long name and folders in folders.
  const phone = path.join(box, 'Phone backup');
  const long = 'A very long folder name that somebody made for the whole summer by the sea with everyone';
  const photo = (rel, day) => {
    const f = path.join(phone, ...rel.split('/'));
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, Buffer.concat([A.jpeg({ exif: A.tiff({ ifd0: [[0x010f, 2, 'Made-up']], exif: [[0x9003, 2, day]] }) }), crypto.randomBytes(40)]));
  };
  photo('IMG_0001.jpg', '2018:05:01 10:00:00');
  for (const n of ['a', 'b', 'c']) photo(`Camera/${n}.jpg`, '2018:06:01 10:00:00');
  photo(`Camera/${long}/d.jpg`, '2018:07:01 10:00:00');
  for (const n of ['s1', 's2']) photo(`Screenshots/${n}.jpg`, '2018:08:01 10:00:00');
  const p = await page(dir, { env: { ALLMYLIFE_TEST_PICTURES: path.dirname(pv) } });
  const { b, h, next, s } = p;
  const shot = cap(b, shots);
  const st = () => h.st();
  const rows = () => b.ev(`[...document.querySelectorAll('.pim-src li')].map((x) => [x.querySelector('b').innerText, x.querySelector('small').innerText])`);
  const tick = (path) => b.ev(`(() => { const x = [...document.querySelectorAll('.pim-tree [data-tick]')].find((i) => i.dataset.tick === ${JSON.stringify(path)}); x.click(); return 1; })()`);
  const ticks = () => b.ev(`Object.fromEntries([...document.querySelectorAll('.pim-tree [data-tick]')].map((i) => [i.dataset.tick, i.indeterminate ? 'some' : i.checked]))`);
  const settled = (what) => h.until(`(() => { const s = LLImportDrawer.state(); return s.step === 'choose' && !document.querySelector('.pim-src button:disabled'); })()`, what);
  try {
    await h.open();
    await next('folder', [a.root]);
    await h.act('folder');
    await h.step('choose');
    const one = (await st()).calc;
    // A switch the person moved stays as they add more.
    await h.toggle('albums');
    await next('folder', [phone]);
    await h.act('more');
    await h.until(`(LLImportDrawer.state().sources || []).length === 2`, 'the second folder didn’t join');
    await settled('the list with two folders');
    let c = (await st()).calc;
    eq([c.photos, c.videos], [one.photos + 7, one.videos], 'the photos of both folders');
    eq((await rows()).map((r) => r[0]), ['Photos Archive', 'Phone backup'], 'the folders on the list');
    eq((await rows())[1][1], '7 files', 'what the second folder says');
    expect(await b.ev(`document.querySelector('.fbi-tog[data-opt="albums"]').getAttribute('aria-checked') === 'false' || document.querySelector('.fbi-tog[data-opt="albums"]').getAttribute('aria-pressed') === 'false' || !document.querySelector('.fbi-tog[data-opt="albums"]').classList.contains('on')`), 'adding a folder moved a switch back');
    await h.toggle('albums');
    await shot('list-two');
    if (shots) {
      const scheme = (value) => b.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value }] });
      await scheme('dark');
      await shot('list-dark');
      await h.press(`.pim-src [data-pim="subs"][data-name="Photos Archive"]`);
      await h.until(`document.querySelector('.pim-tree input')`, 'no subfolders in dark mode');
      await tick('Photos Archive/Family');
      await shot('subfolders-dark');
      await h.press('.pim-dialog [data-close]');
      await scheme('light');
    }
    // The same folder again: said here, and nothing else changes.
    await h.act('more');
    await h.until(`/on the list already/.test(document.querySelector('#importDrawer').innerText)`, 'the same folder again says nothing');
    eq((await st()).sources.length, 2, 'the list after the same folder again');
    await shot('list-again');

    // Subfolders: all ticked; one off makes its parent half ticked; Cancel changes nothing.
    const subs = `.pim-src [data-pim="subs"][data-name="Phone backup"]`;
    await h.press(subs);
    await h.until(`document.querySelector('.pim-tree input')`, 'the subfolders didn’t open');
    expect(Object.values(await ticks()).every((x) => x === true), `not everything is ticked at first: ${JSON.stringify(await ticks())}`);
    await tick('Phone backup/Screenshots');
    eq([(await ticks())['Phone backup'], (await ticks())['Phone backup/Screenshots']], ['some', false], 'one folder unticked');
    expect(/5 of 7 photos and videos ticked/.test(await h.modal()), `the count says ${await h.modal()}`);
    await shot('subfolders');
    await h.press('.pim-dialog [data-close]');
    eq((await st()).left, [], 'Cancel left something out');
    // By keyboard, and with a folder in a folder; the parent's own photos stay.
    await h.press(subs);
    await h.until(`document.querySelector('.pim-tree input')`, 'the subfolders didn’t open again');
    await b.ev(`[...document.querySelectorAll('.pim-tree [data-tick]')].find((i) => i.dataset.tick === 'Phone backup/Screenshots').focus(), 1`);
    await b.key(' ');
    await wait(100);
    if ((await ticks())['Phone backup/Screenshots']) throw new Error('the space bar doesn’t untick a folder');
    expect(await b.ev(`document.activeElement.dataset.tick === 'Phone backup/Screenshots'`), 'unticking lost the place for the keyboard');
    await tick('Phone backup/Camera');
    eq(Object.entries(await ticks()).filter(([, v]) => v === true).map(([k]) => k), ['=Phone backup'], 'what stays ticked');
    await tick(`Phone backup/Camera/${long}`);
    eq([(await ticks())['Phone backup/Camera'], (await ticks())['=Phone backup/Camera']], ['some', false], 'a folder ticked in one that isn’t');
    await h.press('.pim-dialog [data-done]');
    await h.until(`LLImportDrawer.state().left.length === 2`, 'Done didn’t leave them out');
    await settled('the list with folders left out');
    c = (await st()).calc;
    eq([c.photos, c.videos], [one.photos + 2, one.videos], 'the photos with folders left out');
    eq((await rows())[1][1], '7 files · Camera and Screenshots left out', 'what the row says of it');
    expect(await b.ev(`document.activeElement.matches(${JSON.stringify(subs)})`), 'the keyboard isn’t back on Choose subfolders');
    await shot('list-left-out');
    // Everything of both folders out: no Import, and why.
    for (const name of ['Phone backup', 'Photos Archive']) {
      await h.press(`.pim-src [data-pim="subs"][data-name="${name}"]`);
      await h.press('.pim-ticks [data-every=""]');
      await h.press('.pim-dialog [data-done]');
      await wait(200);
      await settled('the list with nothing ticked');
    }
    await h.until(`/No folders are ticked/.test(document.querySelector('#importDrawer').innerText)`, 'nothing ticked says nothing');
    expect(!(await b.ev(`!!document.querySelector('#importDrawer [data-pim="import"]:not(:disabled)')`)), 'Import works with nothing ticked');
    await shot('list-nothing');
    await h.press(subs);
    await h.press('.pim-ticks [data-every="1"]');
    await h.press('.pim-dialog [data-done]');
    await h.until(`LLImportDrawer.state().calc.photos === 7`, 'ticking all again didn’t bring them back');
    await settled('the list with one folder ticked');

    // Stopped while adding: the list stays.
    const third = path.join(box, 'Third');
    fs.mkdirSync(third);
    fs.writeFileSync(path.join(third, 'x.jpg'), Buffer.concat([A.jpeg({}), crypto.randomBytes(9)]));
    await next('folder', [third]);
    await b.ev(`window.__scan = LLLibImport.scan, LLLibImport.scan = (...x) => new Promise((ok) => setTimeout(ok, 900)).then(() => window.__scan(...x)), 1`);
    await h.act('more');
    await h.until(`document.querySelector('#importDrawer [data-pim="stop"]')`, 'adding can’t be stopped');
    await shot('list-adding');
    await h.act('stop');
    await wait(1800);
    await settled('the list after stopping');
    await b.ev('LLLibImport.scan = window.__scan, 1');
    eq((await st()).sources.slice(0, 2), ['Photos Archive', 'Phone backup'], 'the list after stopping');
    if ((await st()).sources.length > 2) {
      await h.press(`.pim-src [data-pim="drop"][data-name="Third"]`);
      await h.until(`LLImportDrawer.state().sources.length === 2`, 'the third folder stayed');
      await settled('the list without the third');
    }

    // The small window and dark mode.
    await b.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 800, deviceScaleFactor: 1, mobile: false });
    await wait(300);
    expect(await b.ev(`document.documentElement.scrollWidth <= innerWidth + 1`), 'the small window scrolls sideways');
    await b.ev(`document.querySelector('.pim-src').scrollIntoView({ block: 'center' }), 1`);
    await shot('list-small');
    await h.press(subs);
    await h.until(`document.querySelector('.pim-tree input')`, 'no subfolders in the small window');
    await shot('subfolders-small');
    await h.press('.pim-dialog [data-close]');
    await b.cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

    // One taken off, the rest imported.
    await h.press(`.pim-src [data-pim="drop"][data-name="Photos Archive"]`);
    await h.until(`LLImportDrawer.state().sources.length === 1`, 'the folder stayed on the list');
    await settled('the list with one folder');
    await h.act('import');
    await h.phase('done');
    const l = L.whole(dir, pv, 'after a folder was taken off');
    eq([l.live.length, l.items.filter((i) => !i.src_path.startsWith(phone)).length], [7, 0], 'what came in');
    // Taking the last one off leads back to the start.
    await h.open();
    await next('folder', [a.root]);
    await h.act('folder');
    await h.step('choose');
    await h.act('drop');
    await h.step('start');
    clean(b);
    expect(!s.err(), `the server reported: ${s.err().slice(0, 400)}`);
  } finally {
    await p.close();
    t.end();
  }
}

// ---------- documents ----------
async function docs({ shots } = {}) {
  const t = require('./documents-import.cjs').mixed('drawerdocs');
  const pv = path.join(t.box, 'Pictures', 'AllMyLife');
  fs.mkdirSync(path.dirname(pv), { recursive: true });
  const only = path.join(t.box, 'Contracts');
  fs.mkdirSync(only);
  fs.copyFileSync(path.join(t.root, 'Home', 'Rental contract, Rua das Flores.pdf'), path.join(only, 'lease.pdf'));
  const p = await page(t.dir, { env: { ALLMYLIFE_TEST_PICTURES: path.dirname(pv) } });
  const { b, h, next, s } = p;
  const shot = cap(b, shots);
  const button = () => h.text('#importDrawer [data-pim="import"]');
  // Every line of the sum, together: all the files there are.
  const sum = () => b.ev(`[...document.querySelectorAll('.pim-found b')].reduce((a, x) => a + Number(x.innerText.replace(/,/g, '')), 0)`);
  const files = Object.keys(L.tree(t.root)).length;
  const dark = (on) => b.ev(`document.documentElement.dataset.theme = ${JSON.stringify(on ? 'dark' : 'light')}, 1`);
  try {
    // A folder with both, begun in Photos.
    await h.open();
    await next('folder', [t.root]);
    await h.act('folder');
    await h.step('choose');
    eq(await button(), 'Import 2 photos, 1 video and 13 documents', 'the button');
    eq(await sum(), files, 'the lines together');
    const all = await h.text();
    for (const x of ['Bring in the documents too', '13 documents go to Documents', '2 albums and 6 folders of documents', 'Same file twice, kept once', '1 TIFF picture']) expect(all.includes(x), `it doesn’t say “${x}”: ${all}`);
    expect(!/Not photos or videos/.test(all), 'documents are no photos, and it says so');
    const list = await h.list('documents');
    expect(list.rows.length === 13 && list.rows.every((x) => /\.(pdf|docx?|docm|xlsx|pptx|odt|rtf|txt)$/.test(x)), `the documents are ${list.rows}`);
    eq((await h.list('twice')).rows.length, 1, 'the same twice');
    const why = (await h.list('not')).rows;
    expect(why.some((x) => /run\.js/.test(x)) && why.some((x) => /photos\.zip/.test(x)), `what stays out: ${why}`);
    const seen = await b.ev(`(() => { document.querySelector('#importDrawer [data-list="albums"]').click(); return 1; })()`);
    expect(seen, 'no list of albums');
    await h.until(`/Folders in Documents/i.test(document.querySelector('.pim-dialog').innerText)`, 'the folders of documents aren’t in the list');
    await shot('docs-folders');
    await h.press('.pim-dialog [data-close]');
    await shot('docs-both');
    await dark(true);
    await shot('docs-both-dark');
    await dark(false);
    // The ticks count them too.
    await h.press('#importDrawer [data-pim="subs"]');
    expect(/files ticked/.test(await h.modal()), `the ticks say ${await h.modal()}`);
    await h.press('#modal [data-close]');
    // Left out: gone from the button, the room and every other line, and counted in one of their own.
    const room = () => h.text('#importDrawer .fbi-space');
    const roomWith = await room();
    await h.toggle('documents');
    eq(await button(), 'Import 2 photos and 1 video', 'the button without them');
    eq(await sum(), files, 'the lines together without them');
    expect(/Documents, left out/.test(await h.text()) && !/folders? of documents/.test(await h.text()) && (await room()) !== '' && roomWith, 'they are still counted');
    eq((await h.list('docsout')).rows.length, 14, 'the list of those left out');
    await shot('docs-left-out');
    await h.act('import');
    await h.phase('done');
    await h.until(`/Added 2 photos and 1 video/.test(document.querySelector('#importStrip').innerText)`, 'the line');
    await h.onLine('seedone');
    await h.step('details');
    eq(await sum(), files, 'the lines of the details');
    eq((await h.list('docsout')).rows.length, 14, 'the list afterwards');
    await h.act('close');
    // The next time they are left out to begin with. With them the only new ones, the switch stays.
    await h.open();
    await h.act('folder');
    await h.step('choose');
    let now = await h.text();
    expect(/Nothing new to bring in/.test(now) && /As last time/.test(now) && /Only 13 documents are new here/.test(now) && /13 new documents are left out/.test(now) && !/Keep folders/.test(now) && /Bring in the documents too/.test(now), `the second time: ${now}`);
    await shot('docs-only-left-out');
    await h.toggle('documents');
    eq(await button(), 'Import 13 documents', 'switched on again');
    now = await h.text();
    expect(!/timeline/i.test(now.replace(/Copy to.*/, '')) && !/Photo files|with a place|photos? (goes|go) /.test(now), `it speaks of photos: ${now}`);
    await shot('docs-only');
    await h.act('import');
    await h.phase('done');
    await h.until(`/Added 13 documents/.test(document.querySelector('#importStrip').innerText)`, 'the line');
    await shot('docs-line');
    expect(!/photo/i.test((await h.line()).replace(/Photos and Videos/g, '')), `the line says ${await h.line()}`);
    // Taking it back: its folders go with its documents, and no word of a timeline.
    const { id } = (await h.st()).job;
    await b.ev(`LLImportDrawer.askRemove(${JSON.stringify(id)}), 1`);
    await h.until(`document.querySelector('#modalCard [data-c]')`, 'the question before it is taken back');
    now = await h.modal();
    expect(/13 documents \(/.test(now) && /Its 6 folders go with them, and come back if you restore them/.test(now) && !/timeline|album|photo/i.test(now), `the question: ${now}`);
    await h.press('#modalCard [data-close]');
    await h.onLine('dismiss');

    // Begun in Documents: its own pickers and words, and nothing about a timeline.
    await b.ev(`LLLibImport.open({ side: 'doc' }).then(() => 1)`);
    await h.step('start');
    await shot('docside-start');
    expect(/Import documents/.test(await h.text()), `the title: ${await h.text()}`);
    await next('folder', null);
    await next('docfolder', [t.root]);
    await h.act('folder');
    await h.step('choose');
    eq(await button(), 'Import 2 documents', 'the button in Documents'); // the .csv and the program's note; the photos are in Photos
    eq(await sum(), files, 'the lines together in Documents');
    now = await h.text();
    expect(/In Photos already/.test(now) && /Keep folders/.test(now) && !/as albums|Put them on your timeline|Smaller copies|Bring in the documents/.test(now), `in Documents it says ${now}`);
    eq((await h.list('inphotos')).rows.length, 2, 'the pictures in Photos');
    expect(!(await b.ev(`document.querySelector('#lanes .pim-c-add')`)), 'a preview on the timeline');
    await shot('docside-choose');
    await dark(true);
    await shot('docside-choose-dark');
    await dark(false);
    await next('docfiles', [path.join(only, 'lease.pdf')]);
    await h.act('morefiles');
    await h.until(`LLImportDrawer.state().sources && LLImportDrawer.state().sources.length === 2`, 'a file added in Documents');
    eq((await h.st()).side, 'doc', 'the side after adding');
    await h.act('import');
    await h.phase('done');
    await h.until(`/Added 2 documents/.test(document.querySelector('#importStrip').innerText)`, 'the line in Documents');
    // Its details, and taking it back: all of it is documents. (The page has to know them: from public/app.js's part on.)
    await b.ev('__allmylifeUndo.lib.load(false).then(() => 1)');
    if (await b.ev(`!!__allmylifeUndo.lib.item(${JSON.stringify(L.library(t.dir).live.find((i) => i.kind === 'document').id)})`)) {
      await h.onLine('seedone');
      await h.step('details');
      now = await h.text();
      expect(/Added 2 documents/.test(now) && !/removed since|photos? (was|were) copied/.test(now), `the details say ${now}`);
      await shot('docside-details');
      await h.act('remove');
      await h.until(`document.querySelector('#modalCard [data-c]')`, 'the question');
      now = await h.modal();
      expect(/2 documents \(/.test(now) && !/timeline|album|photo/i.test(now), `the question: ${now}`);
      await shot('docside-remove');
      await h.press('#modalCard [data-c]');
      await h.until(`/2 documents moved to Recently deleted/.test(document.querySelector('#toast').innerText)`, 'removing them');
      await h.press('#toast button');
      await h.until(`/2 documents put back/.test(document.querySelector('#toast').innerText)`, 'Undo of that');
      await h.act('close');
    } else await h.onLine('dismiss');
    // A list dropped on the timeline while photos are being chosen: it isn't mixed in with them, where it would be left out.
    await h.open();
    await next('folder', [t.root]);
    await h.act('folder');
    await h.step('choose');
    const before = await b.ev(`JSON.stringify([LLImportDrawer.state().calc, LLImportDrawer.state().sources.length])`);
    const drop = (name) => b.ev(`(() => { const dt = new DataTransfer(); dt.items.add(new File(['a,b'], ${JSON.stringify(name)})); document.querySelector('#lanesWrap').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); return 1; })()`);
    await drop('places.csv');
    await h.until(`/Finish or cancel the import/.test(document.querySelector('#toast').innerText)`, 'what it says of a list dropped meanwhile');
    eq(await b.ev(`JSON.stringify([LLImportDrawer.state().calc, LLImportDrawer.state().sources.length])`), before, 'what was being chosen');
    // Another window, whose drawer is closed, leaves alone what is being chosen here.
    const two = await B.open({ port: s.port, dataDir: t.dir, attach: true, width: 1200, height: 800 });
    try {
      await two.cdp('Page.addScriptToEvaluateOnNewDocument', { source: STUB });
      await two.reload();
      await two.waitFor(`window.LLImportDrawer && (LLImportDrawer.state().job || {}).phase === 'planned'`, 20000);
      await wait(2500);
      eq([(await h.st()).step, ((await L.client(s.port).status()).job || {}).phase], ['choose', 'planned'], 'what is being chosen, with a second window open');
    } finally {
      await two.close();
    }
    // Another window begins again from the start, and this one is loaded again: that plan isn't its own.
    const other = L.client(s.port);
    await other.ok('POST', '/import/forget', {});
    await other.plan(t.root);
    await b.reload();
    await h.ready();
    await wait(2500);
    eq(((await other.status()).job || {}).phase, 'planned', 'another window’s look, after this page was loaded again');
    await other.ok('POST', '/import/forget', {});
    await h.open();
    await next('folder', [t.root]);
    await h.act('folder');
    await h.step('choose');
    // Another window begins another one while a folder to add is being picked here: it doesn't join that one, and what is
    // to be brought in now shows.
    const small = path.join(t.box, 'Small');
    const extra = path.join(t.box, 'Extra');
    for (const [d, name] of [[small, 'one.txt'], [extra, 'two.txt']]) fs.mkdirSync(d, { recursive: true }), fs.writeFileSync(path.join(d, name), `Words of ${name}`);
    await next('folder', [extra]);
    await b.ev(`(() => { const desk = LLLibImport, real = desk.pickFolder; desk.pickFolder = async (...a) => { await new Promise((r) => (window.__picked = r)); desk.pickFolder = real; return real(...a); }; return 1; })()`);
    await h.act('more');
    await other.ok('POST', '/import/forget', {});
    await other.plan(small);
    await wait(4000); // (heard of here: every 3 s)
    await b.ev(`(window.__picked(), 1)`);
    await h.until(`/changed in another window/.test(document.querySelector('#importDrawer').innerText)`, 'a folder added to another window’s list');
    await h.until(`LLImportDrawer.state().sources.join() === 'Small'`, 'the list the other window made');
    eq((await other.ok('GET', '/import/plan')).sources.map((x) => x.name), ['Small'], 'the other window’s list');
    await next('folder', [t.root]);
    // Another window begins another one, and this one is closed before it has heard of that.
    await b.ev(`(() => { const real = window.fetch; window.fetch = (u, o) => (String(u).endsWith('api/library/import') ? new Promise(() => {}) : real(u, o)); return 1; })()`);
    await wait(500);
    await other.plan(t.root);
    await h.act('close');
    await wait(1000);
    eq(((await other.status()).job || {}).phase, 'planned', 'another window’s look, after the older one was closed here');
    await other.ok('POST', '/import/forget', {});
    await b.reload();
    await h.ready();
    await h.open();
    await next('folder', [t.root]);
    await h.act('folder');
    await h.step('choose');
    // The same window, loaded again: nobody waits for that look any more.
    await b.reload();
    await h.ready();
    await waitFor(async () => !(await L.client(s.port).status()).job, 'the look from before the page was loaded again', 15000);
    // Opened without a side it is for Photos again.
    await h.open();
    expect(/Import photos and videos/.test(await h.text()), 'the Photos side still speaks of documents');
    await h.act('close');
    clean(b);
    expect(!s.err(), `the server reported: ${s.err().slice(0, 400)}`);
  } finally {
    await p.close();
    t.end();
  }
}

// While whole files are compared: how far it is shows, it can be given up, and a file that goes away meanwhile is one that
// couldn't be copied, not the end of the look.
async function docsLate() {
  const { dir, box } = L.setting('drawerdocslate');
  const pv = path.join(box, 'Pictures', 'AllMyLife');
  fs.mkdirSync(path.dirname(pv), { recursive: true });
  const src = path.join(box, 'Big');
  fs.mkdirSync(src);
  const pdf = require('../tools/make-documents.cjs').pdf({ pages: [{ lines: [{ t: 'A long one' }] }] });
  const big = (name, size, end) => {
    const fd = fs.openSync(path.join(src, name), 'w');
    fs.writeSync(fd, pdf);
    fs.ftruncateSync(fd, size);
    fs.writeSync(fd, end, size - end.length);
    fs.closeSync(fd);
  };
  // (Mostly nothing: made at once, but read whole.)
  for (const n of ['1', '2', '3']) big(`a${n}.pdf`, 1.2e9, `${n}%%EOF`);
  big('b1.pdf', 3e5, 'x%%EOF');
  big('b2.pdf', 3e5, 'y%%EOF');
  const p = await page(dir, { env: { ALLMYLIFE_TEST_PICTURES: path.dirname(pv) } });
  const { b, h, next, s } = p;
  try {
    await b.ev(`LLLibImport.open({ side: 'doc' }).then(() => 1)`);
    await next('docfolder', [src]);
    await h.act('folder');
    await h.until(`/Comparing files that look the same: \\d+ of 5/.test(document.querySelector('#importDrawer').innerText)`, 'the comparing doesn’t show');
    await h.act('stop');
    await h.step('start');
    await wait(1500);
    expect((await h.st()).step === 'start' && !(await h.st()).msg, 'a look that was given up came back');
    await h.act('folder');
    await h.until(`/Comparing/.test(document.querySelector('#importDrawer').innerText)`, 'the second look');
    fs.rmSync(path.join(src, 'b2.pdf'));
    await h.step('choose', 60000);
    eq((await h.st()).calc.docs, 5, 'the documents');
    clean(b);
    expect(!s.err(), `the server reported: ${s.err().slice(0, 400)}`);
  } finally {
    await p.close();
    rm(dir);
    rm(box);
  }
}

// ---------- one way in with two choices, and one unit in what will be added (points 33 and 34) ----------
async function ways({ shots } = {}) {
  const { dir, box, end } = L.setting('drawerways');
  const pv = path.join(box, 'Pictures', 'AllMyLife');
  fs.mkdirSync(path.dirname(pv), { recursive: true });
  const root = path.join(box, 'صور العائلة 📷');
  const put = (rel, buf) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), buf); };
  const { real } = require('../tools/make-real-photos.cjs');
  let seed = 40;
  const pic = (day) => real({ w: 64, h: 48, seed: ++seed, exif: day ? A.tiff({ ifd0: [[0x010f, 2, 'Canon']], exif: [[0x9003, 2, `${day.replace(/-/g, ':')} 12:00:00`]] }) : undefined });
  for (let i = 0; i < 6; i++) put(`Été/${i}.jpg`, pic(`${2015 + (i % 3)}-05-1${i % 2}`)); // six photos on fewer days
  for (let i = 0; i < 2; i++) put(`none${i}.jpg`, pic(null));
  put('IMG_20180304.jpg', pic(null)); // a date only in its name
  put('letter.txt', Buffer.from('Dear all'));
  put('plan.txt', Buffer.from('A plan'));
  const p = await page(dir, { env: { ALLMYLIFE_TEST_PICTURES: path.dirname(pv) } });
  const { b, h, next, s } = p;
  const shot = cap(b, shots);
  const menu = async () => {
    await b.ev(`(document.querySelector('#menuBtn').click(), document.querySelector('#menu [data-sub="import"]').click(), 1)`);
    return b.ev(`[...document.querySelectorAll('#menu .inner button')].filter((x) => x.offsetParent && x.closest('.menu-sub').querySelector('[data-sub="import"]')).map((x) => x.textContent.trim())`);
  };
  const adds = () => b.ev(`(() => { const x = [...document.querySelectorAll('#importDrawer .fbi-col')].find((c) => /What will be added/i.test(c.innerText)); const t = (y) => (y ? y.innerText.replace(/\\s+/g, ' ').trim() : ''); return [t(x.querySelector('.pim-when')), t(x.querySelector('.pim-big')), ...[...x.querySelectorAll('.pim-will li')].map(t)]; })()`);
  try {
    // 34: one entry; the two ways side by side, each with what it does.
    eq(await menu(), ['Photos, videos and documents…', 'From social media…'], 'the ways to import in the menu');
    await h.press('#menu [data-act="import-photos"]');
    await h.until(`!document.querySelector('#modal').hidden`, 'no choice between the two');
    const says = await h.modal();
    expect(/^Import photos, videos and documents/.test(says) && /A whole collection Copies folders into your library\. Photos go on the day they were taken; those without a date wait in the library\./.test(says) && /A few photos as memories Photos taken close together become one memory that you can name\./.test(says), `the choice says ${says}`);
    expect(!(await h.st()).open, 'the import opened by itself');
    await wait(150);
    eq(await b.ev(`document.activeElement.dataset.way`), 'all', 'where the keyboard is');
    await shot('ways');
    await b.key('Escape');
    await h.until(`document.querySelector('#modal').hidden`, 'Esc');
    // A few photos: from this computer or from the library, asked right there.
    await menu();
    await h.press('#menu [data-act="import-photos"]');
    await h.press('#modalCard [data-way="few"]');
    await wait(200);
    const asks = await b.ev(`document.querySelector('#ctxMenu').hidden ? [] : [...document.querySelectorAll('#ctxMenu button')].map((x) => x.textContent.trim())`);
    if (asks.length) {
      eq(asks, ['Upload from this computer…', 'Choose from Personal Media Library…'], 'where the few photos are from');
      expect(await b.ev(`(() => { const r = document.querySelector('#ctxMenu').getBoundingClientRect(); return document.elementFromPoint(r.x + 20, r.y + 12).closest('#ctxMenu') !== null; })()`), 'the question lies under the dialog');
      await shot('ways-few');
      await b.key('Escape');
    }
    await b.ev(`(() => { const x = document.querySelector('#modal [data-close]'); if (x && !document.querySelector('#modal').hidden) x.click(); return 1; })()`);
    // A whole collection: the import itself.
    await menu();
    await h.press('#menu [data-act="import-photos"]');
    await h.press('#modalCard [data-way="all"]');
    await h.step('start');
    expect(await b.ev(`document.querySelector('#modal').hidden`), 'the choice stayed open');

    // 33: every line counts files, and together they are what the button brings in.
    // (One photo is on the timeline already, so the preview uses all its colours.)
    await b.ev(`(async () => { const U = __allmylifeUndo; U.change((d) => { d.layers.push({ id: 'l_ph', name: 'Photos', icon: '', glyph: 'camera', color: '#3f7d78', kind: 'moment', size: 32 }); d.settings.photosLayer = 'l_ph'; }, 'Made for a check'); return 1; })()`);
    await D.testOp(b.port, 'write', { by: 'import:few', items: [{ id: 'phlhad01', kind: 'photo', origin: 'import:few', file: 'photos/phlhad01.webp', thumb: 'photos/phlhad01.webp', state: 'stored', w: 4, h: 3, bytes: 1000, shows: 1, on_timeline: 1, taken: '2016-09-09T10:00:00', taken_from: 'exif' }] });
    await b.ev(`__allmylifeUndo.lib.load(false).then(() => 1)`);
    await next('folder', [root]);
    await h.act('folder');
    await h.step('choose');
    await shot('adds');
    eq(await adds(), ['On the timeline: 2015 to 2017', '9 photos and 2 documents will be copied', '6 photos go on their day', '2 photos have no date and wait in the library', '1 photo has a date only in its name and waits in the library', '2 documents go to Documents'], 'what will be added');
    const n = (list) => list.slice(2).reduce((t, x) => t + Number(/^[\d,]+/.exec(x)[0].replace(/,/g, '')), 0);
    eq(n(await adds()), (await h.st()).calc.n, 'the lines together');
    // Every colour the preview uses is named, also where the timeline beside the panel is narrow.
    for (const w of [1500, 780]) {
      await b.setSize(w, 800);
      await new Promise((r) => setTimeout(r, 400));
      const [used, keys] = await b.ev(`(() => { const L = document.querySelector('#lanes'); const n = ['add', 'in', 'out'].filter((x) => L.querySelector('.pim-c-' + x)).length; return [n, [...L.querySelectorAll('rect[width="14"][height="11"] + text')].map((x) => [x.textContent, Math.round(L.getBoundingClientRect().right - x.getBoundingClientRect().right)])]; })()`);
      expect(used === 3 && keys.length === used && keys.every((x) => x[1] >= 0), `${w} wide: ${used} colours, and named are ${JSON.stringify(keys)}`);
      await shot(`key-${w}`);
    }
    await b.setSize(1500, 900);
    await h.act('adv');
    await h.toggle('nameDates');
    eq((await adds()).slice(2), ['7 photos go on their day', '2 photos have no date and wait in the library', '2 documents go to Documents'], 'with the dates in names');
    await h.toggle('timeline');
    eq(await adds(), ['', '9 photos and 2 documents will be copied', '9 photos go in the library, not on the timeline', '2 documents go to Documents'], 'off the timeline');
    await h.toggle('documents');
    eq(await adds(), ['', '9 photos will be copied', 'All go in the library, not on the timeline'], 'without the documents');
    await shot('adds-off');
    clean(b);
    expect(!s.err(), `the server reported: ${s.err().slice(0, 400)}`);
  } finally {
    await p.close();
    end();
  }
}

module.exports = { ways, docs, docsLate, hands, page, STUB, folders, drawer, stops, counts, drawerApp, desktop };
