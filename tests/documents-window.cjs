/*
 * The Documents side of the Personal Media Library (public/documents.js; docs/ARCHITECTURE.md, "The Documents side").
 * Made-up files and temp folders only.
 *   npm test -- --only docwindow     the two sides of one window: the switch, what each keeps, counts, search, Esc, the
 *                                    empty side, what an import opens
 *   npm test -- --only doclist       the list: years and ages, rows, views and folders, the keyboard, picking, sizes
 *   npm test -- --only docspeed      5,000 documents: drawing, scrolling, finding, opening (AML_DOCS=20000 for more)
 *   npm test -- --only docpagearea   the pages: numbers, keys, zoom, places kept, links, what can't be shown; late and
 *                                    failed answers
 *   npm test -- --only docdetails    beside and under the pages: name, date, tags, note, memories, Around this time
 *   npm test -- --only docbar        what is done with the picked ones, and moving between the sides, each with Undo
 *   npm test -- --only docnotes      a note and a name being typed: kept until they are saved, late and failed saves, Undo,
 *                                    quitting at once
 *   npm test -- --only doclate       what comes late or from elsewhere: a save for a document that was left, another window,
 *                                    a file moved in Explorer, pages still loading; the picks beside a panel of the open one
 *   npm test -- --only docrestore    a backup restored, here or in another window: nothing kept of the old library's
 *                                    documents reaches the restored one, however late the answers; Undo brings all back
 *   npm test -- --only docapp        the same window in the real desktop app [--shots <dir>]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const D = require('./library-db.cjs');
const M = require('../tools/make-documents.cjs');
const { expect, tmpDir, rm } = D;
const ROOT = path.join(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const eq = (a, b, what) => expect(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)} instead of ${JSON.stringify(b)}`);


// ─── in a browser ───
// Maya's demo life with her papers in it (those made by M.set and M.papers, and what `more` puts beside them), the
// window open on its Documents side. fn(o): { b, dir, pv, id(name), row(name), st(), … }
async function onWindow(name, fn, { more = null, papers = true, folder = true, env = {}, errors = false } = {}) {
  const browser = require('./browser.cjs');
  const { client } = require('./library-import.cjs');
  const { hands } = require('./photos.cjs');
  const dir = tmpDir(name);
  const box = tmpDir(`${name}-files`);
  const root = path.join(box, 'Documents');
  const pv = path.join(box, 'Pictures', 'AllMyLife');
  demoLife(dir);
  fs.mkdirSync(root);
  if (papers) (M.set(root), M.papers(root));
  if (more) more(root);
  let b = null;
  try {
    b = await browser.open({ dataDir: dir, width: 1440, height: 900, dark: process.env.ALLMYLIFE_TEST_DARK === '1', env: { ALLMYLIFE_TEST_HOOKS: '1', ALLMYLIFE_TEST_PICTURES: path.dirname(pv), ...env } });
    const ready = () => b.waitFor('window.__allmylifeUndo && __allmylifeUndo.lib.state().loaded && window.__allmylifePhotos', 20000);
    await ready();
    const c = client(b.port);
    if (folder) await c.folder(pv);
    if (fs.readdirSync(root).length) {
      await c.ok('POST', '/import/scan', { source: await c.offer({ paths: [root] }), side: 'doc' });
      await c.phase('planned');
      await c.run({});
      await b.reload();
      await ready();
    }
    const items = Object.values(D.readDb(dir).items);
    const o = {
      b, dir, pv, root, ready, h: hands(b), db: () => D.readDb(dir),
      id: (n) => {
        const it = items.find((i) => path.basename(i.src_path || '').startsWith(n));
        if (!it) throw new Error(`no document “${n}”`);
        return it.id;
      },
      st: () => b.ev('__allmylifePhotos.state()'),
      doc: async () => (await o.st()).doc,
      text: (sel) => b.ev(`(document.querySelector(${JSON.stringify(sel)}) || { innerText: '(not there)' }).innerText.replace(/\\s+/g, ' ').trim()`),
      seen: (sel) => b.ev(`(() => { const x = document.querySelector(${JSON.stringify(sel)}); return !!x && x.checkVisibility({ visibilityProperty: true }); })()`),
      until: (cond, what, ms = 8000) => b.waitFor(cond, ms).catch(async () => { throw new Error(`${what}: ${JSON.stringify(await o.st()).slice(0, 700)}; the pages say “${(await o.text('#photosWin .pd-view')).slice(0, 200)}”; the message “${await o.toast()}”`); }),
      toast: () => b.ev(`document.querySelector('#toast').hidden ? '' : document.querySelector('#toast').textContent`),
      says: (re) => o.until(`${re}.test(document.querySelector('#toast').hidden ? '' : document.querySelector('#toast').textContent)`, `it doesn’t say ${re}`),
      steps: () => b.ev('__allmylifeUndo.steps().past'),
      // The dates the desktop app reads in the PDFs, which a browser doesn't.
      dates: () => b.ev(`__allmylifeUndo.lib.change('Dates', ${JSON.stringify([['Rental', '2018-09-03'], ['First job', '2014-06-01'], ['Pottery course', '2023-05-06']].flatMap(([n, d]) => [['set', o.id(n), 'taken', d], ['set', o.id(n), 'taken_from', 'document'], ['set', o.id(n), 'taken_sure', 0]]))})`),
      item: (n) => b.ev(`__allmylifeUndo.lib.item(${JSON.stringify(o.id(n))})`),
      row: (n, sub = '') => `#pw-${o.id(n)}${sub}`,
      // A click on its row, wherever it is in the list, and its document is open.
      open: async (n) => {
        await b.ev(`(__allmylifePhotos.reach(${JSON.stringify(o.id(n))}), 1)`);
        await sleep(80);
        await b.click(o.row(n, ' .pd-words'));
        await o.until(`__allmylifePhotos.state().doc.id === ${JSON.stringify(o.id(n))}`, `“${n}” did not open`);
      },
      tick: async (n) => {
        await b.ev(`(__allmylifePhotos.reach(${JSON.stringify(o.id(n))}), 1)`);
        await sleep(80);
        await b.hover(o.row(n));
        await b.click(o.row(n, ' [data-tick]'));
      },
      show: async (args = { side: 'doc' }) => {
        await b.ev(`(LLPhotos.open(${JSON.stringify(args)}), 1)`);
        await o.until('__allmylifePhotos.state().open', 'the window did not open');
        await sleep(150);
      },
      // Answers of the server to what matches re wait until o.free(), then fail when `fail` is set ('now': fail at once).
      hold: (re, fail = false) => b.ev(`(() => { if (!window.realFetch) { window.realFetch = window.fetch; window.held = []; window.fetch = (u, ...a) => { const h = window.holding; const url = String((u && u.url) || u); if (!h || !h.re.test(url)) return window.realFetch(u, ...a); if (h.fail === 'now') return Promise.reject(new TypeError('Failed to fetch')); return new Promise((ok, no) => window.held.push(() => (h.fail ? no(new TypeError('Failed to fetch')) : window.realFetch(u, ...a).then(ok, no)))); }; } window.holding = { re: ${re}, fail: ${JSON.stringify(fail)} }; return 1; })()`),
      free: () => b.ev('(() => { window.holding = null; const n = window.held.length; window.held.splice(0).forEach((f) => f()); return n; })()'),
      pages: () => o.until(`document.querySelector('#photosWin .dp-scroll') && !__allmylifePhotos.state().doc.says && __allmylifePhotos.state().doc.kind`, 'its pages are not there'),
    };
    await fn(o);
    if (!errors) expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ').slice(0, 500)}`);
  } finally {
    if (b) await b.close();
    rm(dir);
    rm(box);
  }
}
function demoLife(dir) {
  const demo = JSON.parse(fs.readFileSync(path.join(ROOT, 'demo/demo-timeline.json'), 'utf8'));
  demo.settings = { ...demo.settings, tourDone: true, seenVersion: require('../package.json').version };
  fs.writeFileSync(path.join(dir, 'allmylife.json'), JSON.stringify(demo));
}

async function windowed() {
  await onWindow('docwindow', async (o) => {
    const { b, st } = o;
    // The button counts both sides; the window opens on Photos, whose switch says how many each has.
    expect((await o.text('#photosCount')) === '10', `the button says ${await o.text('#photosCount')}`);
    await o.show({});
    eq([(await st()).docs, await o.text('.pw-sides'), await b.ev('document.querySelector("#photosWin").dataset.side')], [false, 'Photos 0 Documents 10', ''], 'the Photos side');
    await b.click('.pw-sides [data-pw-side-of="doc"]');
    let s = await st();
    eq([s.docs, s.total, s.view, await b.ev('document.querySelector("#photosWin").dataset.side'), await o.text('.pw-strip h3, .pw-strip b')], [true, 10, 'all', 'doc', 'All documents'], 'the Documents side');
    eq(await b.ev(`[...document.querySelectorAll('.pw-sides button')].map((x) => x.getAttribute('aria-pressed'))`), ['false', 'true'], 'the switch');
    expect(s.doc.id === s.shown[0], 'the newest document is not open');

    // Each side keeps its view, search, order, picks and open document.
    await b.click('#photosWin [data-pw-view="nomem"]');
    await b.click('#photosWin [data-pw-q]');
    await b.type('contract');
    await o.until('__allmylifePhotos.state().shown.length === 2', 'the search for “contract”');
    await o.open('Rental');
    await o.tick('First job');
    await b.click('.pw-sides [data-pw-side-of=""]');
    s = await st();
    eq([s.docs, s.view, s.sel, await b.ev('document.querySelector("[data-pw-q]").value'), await o.seen('.pd')], [false, 'all', [], '', false], 'the Photos side is its own');
    await b.click('.pw-sides [data-pw-side-of="doc"]');
    s = await st();
    eq([s.view, s.shown.length, await b.ev('document.querySelector("[data-pw-q]").value'), s.doc.id, s.sel], ['nomem', 2, 'contract', o.id('Rental'), [o.id('First job')]], 'the Documents side comes back as it was');

    // Esc, one thing at a time; the window opens on the side it was left on, and on Photos after a start.
    await b.ev('(document.activeElement.blur(), 1)');
    for (let i = 0; i < 6 && (await st()).open; i++) await b.key('Escape');
    expect(!(await st()).open, 'Esc does not close the window');
    await o.show({});
    expect((await st()).docs, 'the window forgot the side');
    await b.ev('(__allmylifePhotos.close(), 1)');
    await b.reload();
    await o.ready();
    await o.show({});
    expect(!(await st()).docs, 'after a start it opens on Photos');

    // What an import opens; and a search with no match says how to go on.
    const imp = await b.ev(`LLLibImport.imports().then((l) => l[0].id)`);
    await b.ev(`(LLPhotos.close(), LLPhotos.showImport(${JSON.stringify(imp)}, { side: 'doc' }), 1)`);
    s = await st();
    eq([s.open, s.docs, s.shown.length, s.view.startsWith('imp:')], [true, true, 10, true], 'the documents of an import');
    await b.click('#photosWin [data-pw-q]');
    await b.type('zebra');
    await o.until('!__allmylifePhotos.state().shown.length', 'a search for nothing');
    expect(/Nothing matches “zebra”/.test(await o.text('[data-pw-empty]')) && !(await o.seen('.pd')), `nothing found: ${await o.text('[data-pw-empty]')}`);
    await b.click('[data-pw-clear-q]');
    await o.until('__allmylifePhotos.state().shown.length === 10', 'cleared');
  });
  // Nothing in it yet.
  await onWindow('docnone', async (o) => {
    await o.show();
    expect(/No documents yet/.test(await o.text('[data-pw-empty]')) && !(await o.seen('.pd')), `an empty side: ${await o.text('[data-pw-empty]')}`);
  }, { papers: false });
}

async function listed() {
  const LONG = `Letter from the landlord about the keys, the lift, the bins and everything else ${'that nobody reads '.repeat(5)}`.trim();
  await onWindow('doclist', async (o) => {
    const { b, st, h } = o;
    await b.ev(`__allmylifeUndo.lib.change('Dates', [['set', '${o.id('University')}', 'taken', '2011-07-14'], ['set', '${o.id('University')}', 'taken_from', 'you'], ['set', '${o.id('Course notes')}', 'name', ${JSON.stringify(LONG)}]])`);
    await o.dates();
    await o.show();
    // Newest first under years with the age then; those with no date last.
    const heads = await b.ev(`[...document.querySelectorAll('#photosWin .pw-year')].map((x) => x.textContent.replace(/\\s+/g, ' ').trim())`);
    eq(heads.slice(0, 5), ['2024· age 33', '2023· age 33', '2022· age 32', '2019· age 29', '2018· age 28'], 'the years');
    expect(heads[heads.length - 1] === 'No date yet', `the last heading is ${heads[heads.length - 1]}`);
    eq([await o.text(o.row('Rental', ' small')), await o.text(o.row('Moving budget', ' small')), await o.text(o.row('Portfolio', ' small'))], ['PDF', 'Excel', 'PowerPoint · 3 slides'], 'what a row says');
    const rows = await b.ev(`(() => { const v = document.querySelector('.pw-scroll').getBoundingClientRect(); return [...document.querySelectorAll('.pd-row')].map((x) => x.getBoundingClientRect()).filter((r) => r.top >= v.top - 1 && r.bottom <= v.bottom + 1).length; })()`);
    expect(rows >= 6, `only ${rows} rows show at once with a year for each`);
    // Nothing of a row leaves it, however long its name.
    const out = await b.ev(`(__allmylifePhotos.reach(${JSON.stringify(o.id('Course notes'))}), [...document.querySelectorAll('.pd-row')].filter((r) => { const a = r.getBoundingClientRect(); return [...r.querySelectorAll('b, small, .pd-thumb')].some((x) => { const z = x.getBoundingClientRect(); return z.top < a.top || z.bottom > a.bottom || z.right > a.right; }); }).map((x) => x.textContent))`);
    eq(out, [], 'rows that spill');

    // The views, and folders with those inside them.
    const n = (await st()).n;
    eq([n.all, n.recent, n.mem, n.nomem, n.nofolder, n.deleted], [10, 10, 0, 10, 0, 0], 'the counts');
    const folders = await b.ev(`Object.values(${JSON.stringify(Object.fromEntries(Object.entries(o.db().albums)))}).filter((a) => a.kind === 'doc').map((a) => a.name).sort()`);
    eq(folders, ['Documents', 'Family', 'Home', 'Pottery', 'Work'], 'the folders');
    const home = Object.values(o.db().albums).find((a) => a.name === 'Home').id;
    await b.ev(`(LLPhotos.open({ side: 'doc', view: 'album:${home}' }), 1)`);
    eq([(await st()).shown.length, (await st()).doc.id === (await st()).shown[0]], [2, true], 'the folder Home');
    await h.view('all');

    // The arrows walk the list and what they rest on opens; Enter goes to its pages; the tick, Ctrl and Shift pick.
    await b.click(o.row('Moving budget', ' .pd-words'));
    await b.key('ArrowDown');
    await o.until(`__allmylifePhotos.state().doc.id === ${JSON.stringify(o.id('Pottery course'))}`, 'the arrow opened nothing');
    eq([(await st()).sel.length, await b.ev(`document.activeElement.classList.contains('pw-scroll')`)], [0, true], 'the keyboard stays in the list');
    expect(await b.ev(`getComputedStyle(document.querySelector('.pd-row.at')).outlineStyle === 'solid'`), 'the row the keyboard is on doesn’t show it');
    await o.pages();
    await b.key('Enter');
    await o.until(`document.activeElement.classList.contains('dp-scroll')`, 'Enter does not go to the pages');
    await o.tick('Rental');
    await o.tick('First job');
    eq((await st()).sel.sort(), [o.id('Rental'), o.id('First job')].sort(), 'two ticked');
    eq((await st()).doc.id, o.id('Pottery course'), 'picking opens nothing');
    await b.ev(`(document.querySelector('.pw-scroll').focus(), 1)`);
    await b.key('Escape');
    eq((await st()).sel, [], 'Esc lets them go');

    // Every control has a name; the row says what it is.
    const mute = await b.ev(`[...document.querySelectorAll('#photosWin button, #photosWin input, #photosWin textarea')].filter((x) => x.checkVisibility() && !(x.getAttribute('aria-label') || x.textContent.trim() || (x.labels && x.labels.length))).map((x) => x.outerHTML.slice(0, 120))`);
    eq(mute, [], 'controls with no name');
    expect(/^First job contract, PDF, 1 Jun 2014/.test(await b.ev(`document.querySelector('${o.row('First job')}').getAttribute('aria-label')`)), 'a row’s name');

    // Narrower: the details fold, then the sidebar, then the list and the pages take turns.
    const parts = async () => [await o.seen('.pw-nav'), await o.seen('.pw-main'), await o.seen('.pd-view'), await o.seen('.pd-details')];
    eq(await parts(), [true, true, true, true], 'at 1440');
    await b.setSize(1200, 800);
    await sleep(300);
    eq(await parts(), [true, true, true, false], 'at 1200');
    await b.click('[data-pd="details"]');
    eq(await parts(), [true, true, true, true], 'the details over the pages');
    await b.key('Escape');
    eq(await parts(), [true, true, true, false], 'Esc puts them away');
    await b.setSize(1000, 700);
    await sleep(300);
    eq(await parts(), [false, true, true, false], 'at 1000');
    await b.setSize(740, 700);
    await sleep(300);
    if (await o.seen('.pd-view')) await b.click('[data-pd="back"]');
    eq(await parts(), [false, true, false, false], 'the list at 740');
    await b.click(o.row('Moving budget', ' .pd-words'));
    eq(await parts(), [false, false, true, false], 'the pages at 740');
    await b.click('[data-pd="back"]');
    eq(await parts(), [false, true, false, false], 'and back');
    const wide = await b.ev(`document.documentElement.scrollWidth - innerWidth`);
    expect(wide <= 0, `the window is ${wide} px too wide`);
  });
}

async function speed() {
  const N = Number(process.env.AML_DOCS) || 5000;
  await onWindow('docspeed', async (o) => {
    const { b, st } = o;
    const kinds = ['pdf', 'docx', 'xlsx', 'txt'];
    for (let from = 0; from < N; from += 2500) {
      const ok = await b.ev(`__allmylifeUndo.lib.change('Many', (() => { const ops = []; for (let i = ${from}; i < ${Math.min(N, from + 2500)}; i++) { const id = 'dq' + (1000000 + i); ops.push(['itemrec', id, { kind: 'document', file: 'pv/Documents/Paper number ' + i + (i % 50 ? '' : ' about the garden') + '.' + ${JSON.stringify(kinds)}[i % 4], taken: new Date(Date.UTC(1995, 0, 1) + i * ${Math.round((28 * 365 * 864e5) / N)}).toISOString().slice(0, 19), taken_from: 'document' }]); } return ops; })())`);
      expect(ok, `the library took no documents: ${await o.toast()}`);
      await b.ev('__allmylifeUndo.save()');
    }
    await o.show();
    await sleep(500);
    const s = await st();
    expect(s.shown.length === N && s.doc.rows < 60, `it drew ${s.doc.rows} rows of ${s.shown.length}`);
    const t = await b.ev('(__allmylifePhotos.timeRender(), __allmylifePhotos.timeRender())');
    let scroll = 0;
    for (let i = 1; i <= 8; i++) scroll = Math.max(scroll, await b.ev(`__allmylifePhotos.timeScroll(${Math.round((s.height * i) / 9)})`));
    const found = await b.ev(`(async () => { const t0 = performance.now(); const f = document.querySelector('[data-pw-q]'); f.value = 'garden'; f.dispatchEvent(new Event('input', { bubbles: true })); while (__allmylifePhotos.state().shown.length !== ${Math.ceil(N / 50)}) await new Promise((r) => setTimeout(r, 5)); return performance.now() - t0; })()`);
    const step = await b.ev(`(() => { const t0 = performance.now(); __allmylifePhotos.reach(__allmylifePhotos.state().shown[40]); document.querySelector('.pd-row').click(); void document.body.offsetHeight; return performance.now() - t0; })()`);
    console.log(`    docspeed: ${N} documents: index ${Math.round(t.index)} ms, draw ${Math.round(t.draw)} ms, scroll ${Math.round(scroll)} ms, find ${Math.round(found)} ms, open ${Math.round(step)} ms`);
    if (N <= 5000) expect(t.index < 250 && t.draw < 120 && scroll < 40 && found < 600 && step < 250, 'the Documents side is slow with 5,000 documents (see the line above)');
  }, { papers: false, errors: true }); // their files aren't there
}

// 20 pages of about 220 KB each that hardly pack, so that a page is only fetched when it is looked at.
const versions = (v) => { let n = 7; const some = () => { let t = ''; while (t.length < 90) t += (n = (n * 48271) % 2147483647).toString(36); return t; }; return M.pdf({ pages: Array.from({ length: 20 }, (_, i) => ({ lines: [`VERSION ${v} page ${i + 1}`, ...Array.from({ length: 3500 }, () => ({ t: some(), at: [-900, -900] }))] })) }); };
async function pageArea() {
  await onWindow('docpagearea', async (o) => {
    const { b } = o;
    const says = () => o.text('[data-pd-msg]');
    const inp = () => b.ev(`(document.querySelector('#pdPage') || {}).value`);
    await o.show();
    await o.open('Rental');
    await o.until('__allmylifePhotos.state().doc.of === 12', 'its 12 pages');
    eq(await o.text('[data-pd-page]'), 'Page of 12', 'the number of pages');
    // The library is told how many it has: on the row, on disk, and no Undo step.
    const steps = await o.steps();
    await o.until(`/12 pages/.test(document.querySelector('${o.row('Rental', ' small')}').textContent)`, 'the row does not say 12 pages');
    eq([o.db().items[o.id('Rental')].pages, await o.steps()], [12, steps], 'the pages stored');

    // To a page by its number, by the keys, and by scrolling; a number that isn't there goes to the nearest.
    await b.click('#pdPage');
    await b.type('7');
    await b.key('Enter');
    await o.until('__allmylifePhotos.state().doc.page === 7', 'page 7');
    expect(await b.ev(`document.activeElement.classList.contains('dp-scroll')`), 'the keyboard goes to the pages');
    await b.key('End');
    await o.until('__allmylifePhotos.state().doc.page === 12', 'End');
    eq(await inp(), '12', 'the box follows');
    await b.key('Home');
    await o.until('__allmylifePhotos.state().doc.page === 1', 'Home');
    await b.key('PageDown');
    await b.key('PageDown');
    await o.until('__allmylifePhotos.state().doc.page > 1', 'Page Down');
    await b.click('#pdPage');
    await b.type('99');
    await b.key('Enter');
    await o.until('__allmylifePhotos.state().doc.page === 12', 'page 99 of 12');

    // Zoom; each document keeps its place and zoom while the window is open.
    await b.click('[data-pd="in"]');
    const zoom = (await o.doc()).zoom;
    expect(/%$/.test(zoom), `zoomed in it says ${zoom}`);
    await o.open('First job');
    await o.until('__allmylifePhotos.state().doc.of === 6', 'its 6 pages');
    eq([(await o.doc()).zoom, (await o.doc()).page], ['Fit width', 1], 'another document starts at its own');
    await o.open('Rental');
    await o.until('__allmylifePhotos.state().doc.page === 12', 'the place it was left at');
    eq((await o.doc()).zoom, zoom, 'and its zoom');
    await b.click('[data-pd="fit"]');
    eq((await o.doc()).zoom, 'Fit width', 'the width again');

    // Saved anew by another program while it is open: the parts still missing are never taken from the other version.
    const file = path.join(o.pv, o.db().items[o.id('two versions')].file.slice(3));
    await o.open('two versions');
    await o.until(`__allmylifePhotos.state().doc.of === 20 && /VERSION C/.test(document.querySelector('.pd-box .dp-text').textContent)`, 'its first page');
    await sleep(500);
    fs.writeFileSync(file, versions('D'));
    fs.utimesSync(file, new Date(), new Date(Date.now() + 5000));
    await b.ev(`(document.querySelector('.pd-box .dp-scroll').focus(), 1)`);
    await b.key('End');
    await o.until(`/can’t be shown|VERSION/.test((document.querySelector('.pd-box .dp-page[data-page="20"]') || {}).textContent || '')`, 'the last page');
    eq(await b.ev(`document.querySelector('.pd-box .dp-page[data-page="20"]').textContent`), 'This page can’t be shown', 'a page of the other version');
    await o.open('First job');
    await o.until('__allmylifePhotos.state().doc.of === 6', 'another document');
    await o.open('two versions');
    await o.until(`/VERSION D/.test((document.querySelector('.pd-box .dp-text') || {}).textContent || '')`, 'opened again it is the new one');

    // Word, plain text and a scan.
    await o.open('Speech');
    await o.until(`/Preview, not the exact page/.test(document.querySelector('.pd-box').textContent) && /blue teapot/.test(document.querySelector('.pd-box').textContent)`, 'the speech');
    eq([await o.text('[data-pd-page]'), (await o.doc()).kind], ['1 page', 'office'], 'a Word file has pages, too'); // (the rest: officearea)
    await o.open('Letter from');
    await o.until(`document.querySelector('.pd-box .dp-img') && document.querySelector('.pd-box .dp-img').naturalWidth === 1000`, 'the scan');

    // A late look never shows under another document's name, whichever comes first; and one that was left is called off.
    await o.hold('/doc\\/.*\\/look/');
    await b.ev(`(() => { const real = window.fetch; window.looks = []; window.fetch = (u, x) => { if (/\\/look$/.test(String(u))) window.looks.push((x || {}).signal); return real(u, x); }; return 1; })()`);
    await o.open('Course notes');
    await o.until(`/Opening/.test(document.querySelector('[data-pd-msg]').textContent)`, 'it says that it is opening');
    await o.open('Portfolio');
    await o.open('Letter from');
    eq(await b.ev('window.looks.map((s) => !!s && s.aborted)'), [true, true], 'the looks nobody waits for');
    expect((await o.free()) >= 2, 'nothing was held back');
    await sleep(500);
    eq([await b.ev(`!!document.querySelector('.pd-box .dp-img')`), await b.ev(`/Week 1|Drawing cities/.test(document.querySelector('.pd-box').textContent)`), (await o.doc()).kind], [true, false, 'picture'], 'after the late answers');
    // …nor a late PDF.
    await o.hold(`/First job contract|First%20job/`);
    await o.open('First job');
    await o.open('Speech');
    await o.free();
    await sleep(500);
    eq([(await o.doc()).kind, (await o.doc()).of, await b.ev(`/blue teapot/.test(document.querySelector('.pd-box').textContent)`)], ['office', 1, true], 'after a late PDF');
    // …nor when the window closed or went to the other side meanwhile.
    await o.hold('/doc\\/.*\\/look/');
    await o.open('Course notes');
    await b.click('.pw-sides [data-pw-side-of=""]');
    await o.free();
    await sleep(300);
    expect(!(await o.seen('.pd')) && !(await b.ev(`/Week 1/.test(document.querySelector('.pd-box').textContent)`)), 'a late answer on the Photos side');
    await b.click('.pw-sides [data-pw-side-of="doc"]');
    await o.until(`/Week 1/.test(document.querySelector('.pd-box').textContent)`, 'it opens when the side is back');

    // An answer that fails says so, and Try again brings it.
    await o.hold('/doc\\/.*\\/look/', true);
    await o.open('Portfolio');
    await sleep(100);
    await o.free();
    await o.until(`/can’t be reached just now/.test(document.querySelector('[data-pd-msg]').textContent)`, 'a failed answer');
    expect(!(await o.seen('[data-pd-zoom]')) && !(await o.seen('.pd-tools .pd-own')), 'controls for pages that aren’t there');
    await b.click('[data-pd-msg] [data-pd="again"]');
    await o.until(`/Drawing cities/.test(document.querySelector('.pd-box').textContent)`, 'Try again');

    // What can't be shown says why, with the way out.
    await o.open('needs a password');
    await o.until(`/has a password/.test(document.querySelector('[data-pd-msg]').textContent)`, 'a password');
    expect(await o.seen('[data-pd-msg] [data-pd="own"]'), 'no way out of a password');
    await o.open('cut short');
    await o.until(`/damaged/.test(document.querySelector('[data-pd-msg]').textContent)`, 'a damaged file');
    await o.open('nothing in it');
    await o.until(`/nothing in this file/.test(document.querySelector('[data-pd-msg]').textContent)`, 'an empty file');
    const gone = path.join(o.pv, (await o.item('Pottery course')).file.slice(3));
    fs.renameSync(gone, `${gone}.away`);
    await o.open('Pottery course');
    await o.until(`/isn’t there any more/.test(document.querySelector('[data-pd-msg]').textContent)`, 'a file that is gone');
    eq(await b.ev(`[...document.querySelectorAll('[data-pd-msg] button')].map((x) => [x.textContent, x.classList.contains('primary')])`), [['Check library', true], ['Try again', false]], 'the ways out of one that is gone');
    fs.renameSync(`${gone}.away`, gone);
    await b.click('[data-pd-msg] [data-pd="again"]');
    await o.until('__allmylifePhotos.state().doc.of === 1', 'back again');
    fs.renameSync(o.pv, `${o.pv}-off`);
    await o.open('First job');
    await o.until(`/Photos and Videos folder can’t be reached/.test(document.querySelector('[data-pd-msg]').textContent)`, 'the folder is away');
    fs.renameSync(`${o.pv}-off`, o.pv);
    await b.click('[data-pd-msg] [data-pd="again"]');
    await o.until('__allmylifePhotos.state().doc.of === 6', 'the folder is back', 12000);

    // A web link asks first, with its whole address.
    await o.open('with a link');
    await o.until('__allmylifePhotos.state().doc.of === 1', 'the one with a link');
    await b.ev('(window.opened = [], window.open = (...a) => (window.opened.push(a[0]), null), 1)');
    await o.until(`document.querySelector('.pd-box .dp-links button')`, 'the link on its page');
    await b.ev(`(document.querySelector('.pd-box .dp-links button').click(), 1)`);
    await o.until(`/https:\\/\\/example\\.org\\/a\\/long\\/way\\?to=go/.test(document.querySelector('#modal').textContent)`, 'the whole address');
    eq(await b.ev('window.opened'), [], 'opened before the answer');
    await b.key('Escape');
    await sleep(200);
    eq(await b.ev('window.opened'), [], 'opened after a no');
    await b.ev(`(document.querySelector('.pd-box .dp-links button').click(), 1)`);
    await o.until(`!document.querySelector('#modal').hidden`, 'it asks again');
    await b.ev(`([...document.querySelectorAll('#modal button')].find((x) => /Open link/.test(x.textContent)).click(), 1)`);
    await o.until('window.opened.length === 1', 'opened after a yes');
  }, {
    errors: true, // the browser's own lines about answers that failed on purpose
    more: (root) => {
      const put = (n, x) => fs.writeFileSync(path.join(root, n), x);
      const long = M.pdf({ pages: [{ lines: ['A page that is cut off'] }] });
      put('needs a password.pdf', M.pdf({ password: 'x', pages: [{ lines: ['private'] }] }));
      put('cut short.pdf', long.subarray(0, 300));
      put('nothing in it.txt', ' ');
      put('two versions.pdf', versions('C'));
      put('with a link.pdf', M.pdf({ link: 'https://example.org/a/long/way?to=go', pages: [{ lines: ['A link'] }] }));
    },
  });
}

async function detailed() {
  await onWindow('docdetails', async (o) => {
    const { b, st } = o;
    await o.dates();
    const top = () => o.text('[data-d-top]');
    await o.show();
    await o.open('Rental');
    expect(/3 Sep 2018 · age 28 The day this file was made/.test(await top()), `a date from the file: ${await top()}`);

    // A new name: Enter keeps it, Esc doesn't, and it is one Undo step.
    const rename = async (name, key) => {
      await b.click('[data-d="name"]');
      await b.key('a', { ctrl: true });
      await b.type(name);
      await b.key(key);
    };
    await rename('Not this', 'Escape');
    eq(await o.text('[data-d-name] h3'), 'Rental contract, Rua das Flores', 'after Esc');
    const steps = await o.steps();
    await rename('The lease', 'Enter');
    await o.until(`document.querySelector('[data-d-name] h3').textContent === 'The lease' && document.querySelector('${o.row('Rental', ' b')}').textContent === 'The lease'`, 'the new name');
    eq(await o.steps(), steps + 1, 'the name is one step');

    // The date, corrected: sure from now on.
    await b.click('[data-d="date"]');
    await o.until(`__allmylifePhotos.state().side === 'date' && !document.querySelector('[data-pw-side]').hidden`, 'the date panel');
    expect(!(await o.seen('.pd-details')), 'the details and the panel at the same place');
    await b.click('[data-side-close]');
    await o.until(`document.activeElement.dataset.d === 'date'`, 'the keyboard goes back to Change');
    // Its tags.
    await b.click('[data-d="tags"]');
    await o.until(`document.activeElement.closest('[data-pw-side]')`, 'the tags panel');
    await b.type('#lisbon'); // (without the # it is the place of that name)
    await b.key('Enter');
    await o.until(`(__allmylifeUndo.lib.item('${o.id('Rental')}').tags || []).includes('lisbon')`, 'the tag');
    // The panel goes with the document that is opened next.
    await o.open('First job');
    eq([(await st()).side, (await st()).solo], ['tags', o.id('First job')], 'the panel of the next one');
    await b.click('[data-side-close]');

    // Your note is saved when it is left, also by opening another; one that can't be saved is kept and says so.
    const note = async (n) => (await o.item(n)).note || '';
    await b.ev(`(document.querySelector('#pdNote').scrollIntoView({ block: 'center' }), 1)`);
    await b.click('#pdNote');
    const typed = await o.steps();
    await b.type('My first');
    await o.until(`(__allmylifeUndo.lib.item('${o.id('First job')}').note || '') === 'My first'`, 'a pause saves nothing');
    await b.type(' real job');
    expect(await b.ev(`document.activeElement.id === 'pdNote'`), 'saving took the keyboard away');
    await o.open('Rental');
    await sleep(400);
    eq([await note('First job'), await note('Rental'), await b.ev(`document.querySelector('#pdNote').value`)], ['My first real job', '', ''], 'the note went to its own document');
    eq(await o.steps(), typed + 1, 'a note is one step');
    await o.hold('/api\\/library\\/stage/', 'now'); // (asked three times before it gives up)
    await b.ev(`(document.querySelector('#pdNote').scrollIntoView({ block: 'center' }), 1)`);
    await b.click('#pdNote');
    await b.type('Kept in the blue folder');
    await b.ev('(document.activeElement.blur(), 1)');
    await o.open('First job'); // while it is on its way
    await sleep(2500);
    await o.open('Rental');
    await o.until(`!document.querySelector('[data-d-unsaved]').hidden`, 'a note that wasn’t saved says nothing');
    eq([await b.ev(`document.querySelector('#pdNote').value`), await note('Rental')], ['Kept in the blue folder', ''], 'the words of a note that wasn’t saved');
    await o.free();
    await b.ev(`(document.querySelector('[data-d="note"]').scrollIntoView({ block: 'center' }), 1)`);
    await b.click('[data-d="note"]');
    await o.until(`__allmylifeUndo.lib.item('${o.id('Rental')}').note === 'Kept in the blue folder' && document.querySelector('[data-d-unsaved]').hidden`, 'the note, tried again');

    // A memory: added here, shown under the pages, and a click goes to it.
    await b.ev(`(__allmylifeUndo.docs.attach('e74', [${JSON.stringify(o.id('Rental'))}]), 1)`);
    await o.until(`document.querySelector('[data-d-ev="e74"]')`, 'its memory');
    const bold = await b.ev(`[...document.querySelectorAll('.pd-ar .ar-ev.own')].map((x) => x.dataset.aroundEv)`);
    eq(bold, ['e74'], 'its own memory in Around this time');
    const cover = await b.ev(`(() => { const s = document.querySelector('.pd-ar svg').getBoundingClientRect(); const t = [...document.querySelectorAll('.pd-ar text')].map((x) => x.getBoundingClientRect()); let n = 0; t.forEach((p, i) => { if (p.left < s.left - 1 || p.right > s.right + 1) n++; t.forEach((q, k) => { if (k > i && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 3 && Math.min(p.right, q.right) - Math.max(p.left, q.left) > 0) n++; }); }); return n; })()`);
    eq(cover, 0, 'words over each other in Around this time');
    const crossed = `(() => { const w = document.querySelector('.pd-ar .ar-when').getBoundingClientRect(); return [...document.querySelectorAll('.pd-ar .ar-ev text')].filter((x) => x.getBoundingClientRect().top < w.bottom - 2).map((x) => x.textContent); })()`;
    eq(await b.ev(crossed), [], 'names the document’s line runs through');
    // Without a date: a way to set one, and its date there brings the years.
    await o.open('Course notes');
    expect(/Set a date to see what was going on then/.test(await o.text('.pd-around')), `without a date: ${await o.text('.pd-around')}`);
    expect(/Date Set a date No date/.test(await top()), `the date of one without: ${await top()}`);
    await b.click('.pd-around [data-d="date"]');
    await o.until(`__allmylifePhotos.state().side === 'date'`, 'the date panel from below');
    await b.click('[data-pw-side] input');
    await b.type('2023');
    await b.ev(`([...document.querySelectorAll('[data-pw-side] button')].find((x) => x.textContent.trim() === 'Set date').click(), 1)`);
    await o.until(`document.querySelector('.pd-ar svg') && /2023/.test(document.querySelector('[data-d-top]').textContent)`, 'its years');
    // One in a memory, without a date of its own: the list goes by the memory's, and the details say so.
    await b.ev(`(__allmylifeUndo.docs.attach('e65', [${JSON.stringify(o.id('رسالة'))}]), 1)`);
    await o.open('رسالة');
    expect(/No date In the list it goes by “Grandma's 80th”, 9 Apr 2022/.test(await top()), `by its memory: ${await top()}`);
    eq([(await st()).n.nodate, await o.text('[data-pw-view="nodate"] small')], [3, '3'], 'No date counts it, and the two scans');

    // A very long name: three lines, and all of it when asked; a short one has no such button.
    const LONG = `Letter from the landlord ${'about the keys and the lift and the bins '.repeat(5)}`.trim();
    const lines = () => b.ev(`Math.round(document.querySelector('[data-d-name] h3').getBoundingClientRect().height / 27)`);
    expect(!(await o.seen('[data-d="whole"]')), 'a short name offers more of it');
    await b.ev(`__allmylifeUndo.lib.change('Name', [['set', '${o.id('Moving budget')}', 'name', ${JSON.stringify(LONG)}]])`);
    await o.open('Moving budget');
    eq([await lines(), await o.text('[data-d="whole"]')], [3, 'Show the whole name'], 'a long name');
    await b.click('[data-d="whole"]');
    expect((await lines()) > 5 && (await o.text('[data-d="whole"]')) === 'Show less', `the whole name takes ${await lines()} lines`);
    eq(await b.ev(`document.activeElement.dataset.d`), 'whole', 'the keyboard stays on the button');
    await o.open('Rental');
    await o.open('Moving budget');
    eq(await lines(), 3, 'opened again');

    // Hidden details stay hidden, also after a start.
    await b.click('[data-pd="details"]');
    expect(!(await o.seen('.pd-details')), 'the details did not go');
    await b.reload();
    await o.ready();
    await o.show();
    expect(!(await o.seen('.pd-details')), 'the details came back by themselves');
    await b.click('[data-pd="details"]');
    expect(await o.seen('.pd-details'), 'the details do not come back');
    // A click on a memory: the library goes, the memory is on the timeline.
    await o.open('Rental');
    await b.click('[data-d-ev="e74"]');
    await o.until('!__allmylifePhotos.state().open', 'the library is still over the timeline');
  }, { errors: true });
}

async function bar({ shots } = {}) {
  await onWindow('docbar', async (o) => {
    const { b, st, h } = o;
    await o.dates();
    const undo = () => b.ev(`(document.querySelector('#toast button').click(), 1)`);
    const live = (id) => b.ev(`__allmylifeUndo.live().events.find((e) => e.id === ${JSON.stringify(id)}) || null`);
    await o.show();
    // Make a memory: its form has their dates and names, and the memory holds them; one Undo step.
    await o.tick('Rental');
    await o.tick('Speech');
    if (shots) {
      const shot = async (name) => (await sleep(400), b.shot(path.join(shots, `docbar-${name}.png`)));
      await shot('picked');
      await b.cdp('Emulation.setDeviceMetricsOverride', { width: 760, height: 700, deviceScaleFactor: 1, mobile: false });
      await shot('picked-small');
      await b.cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    }
    // In a view that has none of them, the box says there are some, not that everything here is picked.
    await b.ev(`(document.querySelector('[data-pw-view="people"]').click(), 1)`);
    await o.until(`!!document.querySelector('.pw-bar .pw-n i.some')`, 'the box of a selection that isn’t here');
    if (shots) await b.shot(path.join(shots, 'docbar-people.png'));
    await b.ev(`(document.querySelector('[data-pw-view="all"]').click(), 1)`);
    await o.until(`document.querySelectorAll('.pw-bar .pw-n').length === 1 && /2 selected/.test(document.querySelector('.pw-bar').textContent) && !/not shown/.test(document.querySelector('.pw-bar').textContent)`, 'back at all');
    await h.act('newmem');
    await o.until(`/Documents/.test(document.querySelector('#popover').textContent) && /Rental contract/.test(document.querySelector('#popover').textContent)`, 'the form with their names');
    eq((await st()).sel, [], 'the form has them now');
    await b.type('Papers of the flat');
    await b.key('Escape');
    await sleep(400);
    const made = await b.ev(`__allmylifeUndo.live().events.find((e) => e.title === 'Papers of the flat')`);
    eq([(made.docs || []).slice().sort(), made.start], [[o.id('Rental'), o.id('Speech')].sort(), '2018-09-03'], 'the new memory');
    await sleep(600);
    // Add to a memory, one that has one of them already.
    await o.show();
    await o.tick('Rental');
    await o.tick('First job');
    await h.act('addmem');
    await o.until(`!document.querySelector('#modal').hidden`, 'which memory');
    await b.type('Papers of the flat');
    await sleep(300);
    await b.key('Enter');
    await o.says('/Added 1 document to “Papers of the flat”/');
    eq((await live(made.id)).docs.length, 3, 'added once');
    await undo();
    await o.until(`__allmylifeUndo.live().events.find((e) => e.id === '${made.id}').docs.length === 2`, 'Undo');
    // Take out of their memories: they stay in Documents.
    await b.ev('(__allmylifePhotos.pick([]), 1)');
    await o.tick('Rental');
    await h.act('outmem');
    await h.modal('/stays in Documents/', 'taking out');
    await b.ev(`([...document.querySelectorAll('#modal button')].find((x) => x.textContent.trim() === 'Take out').click(), 1)`);
    await o.until(`__allmylifeUndo.live().events.find((e) => e.id === '${made.id}').docs.length === 1`, 'taken out');
    eq((await st()).n.all, 10, 'it is still in Documents');

    // Delete and Undo; the open one that goes gives its place to the next.
    await o.open('First job');
    await o.tick('First job');
    await h.act('delete');
    if (await b.ev(`!document.querySelector('#modal').hidden`)) await b.ev(`([...document.querySelectorAll('#modal button')].find((x) => /^Delete/.test(x.textContent.trim())).click(), 1)`);
    await o.until('__allmylifePhotos.state().n.all === 9', 'deleted');
    expect((await o.doc()).id && (await o.doc()).id !== o.id('First job'), 'the deleted one is still open');
    await undo();
    await o.until('__allmylifePhotos.state().n.all === 10', 'Undo of a delete');

    // What the details offer is about the open one alone, whatever is picked, and leaves the picks.
    await b.ev('(__allmylifePhotos.pick([]), 1)');
    await o.open('Pottery course');
    await o.tick('Speech');
    await b.click('.pd-details [data-d="addalb"]');
    await o.until(`!document.querySelector('#modal').hidden`, 'which folder');
    await b.type('Family');
    await sleep(300);
    await b.key('Enter');
    await o.until(`document.querySelectorAll('.pd-details [data-pw-view^="album:"]').length === 2`, 'the second folder');
    eq((await st()).sel, [o.id('Speech')], 'the picks after something for the open one');

    // To Photos: only pictures can, what stays is said, and Undo brings it back. Then the other way.
    await b.ev('(__allmylifePhotos.pick([]), 1)');
    await o.tick('Letter from');
    await o.tick('Speech');
    await h.act('tophotos');
    await o.until('__allmylifePhotos.state().n.all === 9', 'the scan did not move');
    const said = await o.toast();
    expect(/1 /.test(said) || /Moved/.test(said), `after moving: ${said}`);
    eq(await b.ev(`document.querySelector('.pw-sides').textContent.replace(/\\s+/g, ' ').trim()`), 'Photos 1Documents 9', 'the counts of both sides');
    await undo();
    await o.until('__allmylifePhotos.state().n.all === 10', 'Undo of a move');
    await b.ev(`__allmylifeUndo.docs.moveToPhotos([${JSON.stringify(o.id('Letter from'))}])`);
    await b.click('.pw-sides [data-pw-side-of=""]');
    await o.until('__allmylifePhotos.state().shown.length === 1', 'the scan among the photos');
    await b.ev(`(__allmylifePhotos.pick([${JSON.stringify(o.id('Letter from'))}]), 1)`);
    await h.act('todocs');
    await o.until('__allmylifePhotos.state().shown.length === 0', 'moved to Documents');
    expect(/Document/.test(await o.toast()), `it says ${await o.toast()}`);
    expect(!(await b.ev(`document.querySelector('#photosBtn').hidden`)), 'the button went with the last photo');
    // The button counts both sides, also when only documents are left.
    eq(await b.ev(`document.querySelector('#photosCount').textContent`), '10', 'the button with only documents');
  });
}

// Each part runs, also after one that failed; what failed is told together. (ALLMYLIFE_PART: only those with this in their name.)
async function parts(o, all) {
  const bad = [];
  for (const [name, fn] of Object.entries(all).filter(([n]) => n.includes(process.env.ALLMYLIFE_PART || ''))) {
    try {
      await fn();
    } catch (err) {
      bad.push(`${name}: ${err.message}`);
    }
    await o.b.ev('(window.held && (window.holding = null, window.held.splice(0).forEach((f) => f())), 1)');
    await o.b.waitFor('!__allmylifeUndo.lib.state().busy', 8000).catch(() => {});
    if (await o.b.ev(`!document.querySelector('#modal').hidden`)) await o.b.key('Escape');
    await o.b.ev(`(document.activeElement.blur(), LLPhotos.close(), 1)`);
    await o.b.waitFor('!__allmylifeUndo.lib.state().busy', 8000).catch(() => {});
    await o.show();
  }
  expect(!bad.length, `${bad.length} failed:\n      ${bad.join('\n      ')}`);
}

async function words() {
  await onWindow('docnotes', async (o) => {
    const { b } = o;
    const note = async (n) => (await o.item(n)).note || '';
    const box = () => b.ev(`document.querySelector('#pdNote').value`);
    const noted = (n, text) => o.until(`(__allmylifeUndo.lib.item('${o.id(n)}').note || '') === ${JSON.stringify(text)} && !__allmylifeUndo.lib.state().busy`, `the note of “${n}” is not “${text}”`);
    const typeNote = async (text) => {
      await b.ev(`(document.querySelector('#pdNote').scrollIntoView({ block: 'center' }), 1)`);
      await b.click('#pdNote');
      await b.key('a', { ctrl: true });
      await b.type(text);
    };
    const rename = async (name) => {
      await b.ev(`(document.querySelector('[data-d="name"]').scrollIntoView({ block: 'nearest' }), 1)`); // (typeNote scrolled down to the note)
      await b.click('[data-d="name"]');
      await b.key('a', { ctrl: true });
      await b.type(name);
    };
    const quit = () => b.ev('__allmylifePrepareToClose()');
    await o.show();
    await parts(o, {
      'a note undone while the photos show stays undone': async () => {
        await o.open('Rental');
        await typeNote('Signed in the kitchen');
        await b.ev('(document.activeElement.blur(), 1)');
        await noted('Rental', 'Signed in the kitchen');
        await b.click('.pw-sides [data-pw-side-of=""]');
        await D.undoPage(b);
        await noted('Rental', '');
        const steps = await o.steps();
        await b.ev('(LLPhotos.close(), 1)');
        await sleep(600);
        eq([await note('Rental'), await o.steps()], ['', steps], 'closing the library wrote the note again');
      },
      'words typed while the save is on its way win, also when they are the old ones': async () => {
        await o.open('First job');
        await o.hold('/api\\/library\\/stage/');
        await typeNote('Draft');
        await o.until('window.held.length === 1', 'a pause saves nothing');
        await b.key('a', { ctrl: true });
        await b.key('Backspace');
        eq(await box(), '', 'emptied');
        await o.free();
        await sleep(300);
        eq(await box(), '', 'the late save put the old words back');
        await noted('First job', '');
        eq(await b.ev(`document.activeElement.id`), 'pdNote', 'the keyboard');
      },
      'a space at the end stays while typing goes on': async () => {
        await o.open('First job');
        await typeNote('My ');
        await noted('First job', 'My');
        await b.type('desk');
        eq(await box(), 'My desk', 'the words');
        await noted('First job', 'My desk');
      },
      'quitting right after typing keeps the note and the name': async () => {
        await o.open('Speech');
        await typeNote('For Ana');
        eq([await quit(), o.db().items[o.id('Speech')].note], [true, 'For Ana'], 'the note at once');
        await rename('Speech for Ana');
        eq([await quit(), o.db().items[o.id('Speech')].name], [true, 'Speech for Ana'], 'the name being typed');
      },
      'words typed on while the app is closing are saved too': async () => {
        await o.open('Speech');
        await typeNote('For Rui');
        await o.hold('/api\\/(undo|history)/'); // the last thing closing waits for: the Undo steps
        await b.ev('(window.closing = __allmylifePrepareToClose().then((ok) => (window.closed1 = ok)), 1)');
        await o.until('window.held.length === 1', 'closing doesn’t save the Undo steps');
        eq(o.db().items[o.id('Speech')].note, 'For Rui', 'the first words');
        await b.type(' and Marta');
        await o.free();
        await o.until('window.closed1 !== undefined', 'closing never ended');
        eq([await b.ev('window.closed1'), o.db().items[o.id('Speech')].note], [true, 'For Rui and Marta'], 'it closed without the last words');
      },
      'quitting while nothing can be saved says so, and keeps the words': async () => {
        await o.open('Moving budget');
        await o.hold('/api\\/library\\/stage/', 'now');
        await typeNote('Too much');
        eq(await quit(), false, 'it quit without the note');
        await o.says('/aren’t saved yet/'); // (after a message with an Undo, which stays a moment)
        const warns = `(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; })()`;
        eq([await box(), await b.ev(warns)], ['Too much', true], 'the words, and the browser’s own question');
        await o.free();
        eq([await quit(), o.db().items[o.id('Moving budget')].note], [true, 'Too much'], 'the next time');
        eq(await b.ev(warns), false, 'it still asks');
      },
      'a name that couldn’t be saved is kept, with a way to try again': async () => {
        await b.waitFor(`document.querySelector('#toast').hidden`, 9000).catch(() => {}); // (the message of the step before can lie over a row)
        await o.open('Pottery course');
        const was = await o.text('[data-d-name] h3');
        await o.hold('/api\\/library\\/stage/', 'now');
        await rename('Clay on Thursdays');
        await b.key('Enter');
        await o.until(`document.querySelector('[data-d-name] [data-d="saveName"]')`, 'no way to try again');
        eq(await o.text('[data-d-name] h3'), 'Clay on Thursdays', 'the name typed');
        await o.open('Moving budget');
        await o.open('Pottery course');
        expect(/^Clay on Thursdays.*Not saved yet/.test(await o.text('[data-d-name]')), `back at it: ${await o.text('[data-d-name]')}`);
        await o.free();
        await b.click('[data-d-name] [data-d="saveName"]');
        await o.until(`document.querySelector('${o.row('Pottery course', ' b')}').textContent === 'Clay on Thursdays' && !document.querySelector('[data-d="saveName"]')`, 'tried again');
        // Esc gives up a name that isn't saved.
        await o.hold('/api\\/library\\/stage/', 'now');
        await rename('Not this one');
        await b.key('Enter');
        await o.until(`document.querySelector('[data-d-name] [data-d="saveName"]')`, 'the second time');
        await b.click('[data-d="name"]');
        await b.key('Escape');
        eq([await o.text('[data-d-name]'), was !== 'Clay on Thursdays'], ['Clay on Thursdays', true], 'after Esc');
      },
    });
  }, { errors: true });
}

async function late() {
  await onWindow('doclate', async (o) => {
    const { b, st, h } = o;
    const J = JSON.stringify;
    const idle = () => b.waitFor('!__allmylifeUndo.lib.state().busy', 8000);
    const scrolling = `document.activeElement.classList.contains('dp-scroll')`;
    await o.show();
    await parts(o, {
      'a number of pages the library didn’t take is told again the next time': async () => {
        const id = o.id('First job');
        await b.ev(`(() => { const real = window.fetch; window.told = 0; window.fetch = (u, x) => { if (!String(u).includes('/pages')) return real(u, x); window.told++; return window.refuse ? Promise.resolve(new Response('no', { status: 500 })) : real(u, x); }; window.refuse = true; return 1; })()`);
        expect(!(await o.item('First job')).pages, 'its pages are known already');
        await o.open('First job');
        await o.until('__allmylifePhotos.state().doc.of === 6 && window.told === 1', 'its pages');
        await b.ev(`(document.querySelector('.dp-scroll').focus(), 1)`);
        await b.key('End');
        await o.until('__allmylifePhotos.state().doc.page === 6', 'the last page');
        eq(await b.ev('window.told'), 1, 'told again for every page');
        await b.ev('(window.refuse = false, 1)');
        await o.open('Rental');
        await o.open('First job');
        await o.until(`__allmylifeUndo.lib.item('${id}').pages === 6`, 'the library never learned it');
      },
      'the bar is about the picks, whatever panel the open one has': async () => {
        await o.open('Rental');
        await o.tick('Speech');
        const tags = async () => {
          await b.click('.pd-details [data-d="tags"]');
          await o.until(`__allmylifePhotos.state().solo === ${J(o.id('Rental'))}`, 'the panel of the open one');
        };
        await tags();
        await h.act('delete');
        await o.until(`!document.querySelector('#modal').hidden`, 'it does not ask');
        await b.ev(`([...document.querySelectorAll('#modal button')].find((x) => /^Delete/.test(x.textContent.trim())).click(), 1)`);
        await o.until('__allmylifePhotos.state().n.all === 9', 'nothing was deleted');
        eq([!!(await o.item('Speech')).deleted_at, !!(await o.item('Rental')).deleted_at, (await st()).sel], [true, false, []], 'which one');
        await D.undoPage(b);
        await o.open('Rental');
        await o.tick('Speech');
        await tags();
        eq(await b.ev(`document.querySelector('.pw-bar [data-act="details"]').className`), '', 'the bar’s own Details');
        await h.act('tags');
        eq([(await st()).side, (await st()).solo, /1 document selected/.test(await o.text('[data-side-n]'))], ['tags', null, true], 'Tags of the picks');
      },
      'a late save leaves the panel of another document': async () => {
        await o.open('Rental');
        await b.click('.pd-details [data-d="date"]');
        await b.ev(`(() => { const y = document.querySelector('[data-pw-side] [name="pwy"]'); y.value = '2020'; y.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
        await o.hold('/api\\/library\\/stage/');
        await b.click('[data-side-ok]');
        await o.until('window.held.length === 1', 'the date is not on its way');
        await o.open('First job');
        await b.click('[data-side-close]');
        await b.click('.pd-details [data-d="tags"]');
        await b.click('#pwTag');
        await b.type('desk');
        await o.free();
        await idle();
        await sleep(200);
        eq([(await o.item('Rental')).taken_ym || String((await o.item('Rental')).taken).slice(0, 4), (await st()).side, await b.ev(`(document.querySelector('#pwTag') || {}).value`)], ['2020', 'tags', 'desk'], 'the panel and what was typed in it');
      },
      'Enter goes to the pages once they are there': async () => {
        const enter = async (n, fail = false) => {
          await o.open('Rental');
          await b.ev(`(document.querySelector('.pw-scroll').focus(), 1)`);
          await o.hold('/doc\\/.*\\/look/', fail);
          await o.open(n);
          await b.ev(`(document.querySelector('.pw-scroll').focus(), 1)`);
          await b.key('Enter');
        };
        await enter('Speech');
        expect(await b.ev(`document.activeElement.classList.contains('pw-scroll')`), 'the keyboard waits in the list');
        await o.free();
        await o.until(scrolling, 'the keyboard did not go to the pages');
        // Gone elsewhere meanwhile: it stays there.
        await enter('Course notes');
        await b.click('#photosWin [data-pw-q]');
        await o.free();
        await o.until(`/Week 1/.test(document.querySelector('.pd-box').textContent)`, 'the notes');
        expect(!(await b.ev(scrolling)), 'the keyboard was taken from the search');
        // No answer: to Try again.
        await enter('Portfolio', true);
        await o.free();
        await o.until(`document.activeElement.dataset.pd === 'again'`, 'the keyboard did not go to Try again');
      },
      'a file moved outside AllMyLife is noticed when the window is looked at again': async () => {
        const look = () => b.ev(`(window.dispatchEvent(new Event('focus')), 1)`);
        const gone = (yes = true) => o.until(`${yes ? '' : '!'}/isn’t there any more/.test(document.querySelector('[data-pd-msg]').textContent)`, 'the file that is gone');
        await o.open('Speech');
        await o.until(`/blue teapot/.test(document.querySelector('.pd-box').textContent)`, 'the speech');
        const at = path.join(o.pv, (await o.item('Speech')).file.slice(3));
        await look();
        await sleep(400);
        eq((await o.doc()).says, '', 'one that is there');
        fs.renameSync(at, `${at}.away`);
        try {
          await o.hold('/Speech|\\/look/', true); // no answer: nothing is said
          await look();
          await sleep(200);
          await o.free();
          await sleep(300);
          eq((await o.doc()).says, '', 'without an answer');
          await o.hold('/Speech/'); // late: another one is open by then
          await look();
          await sleep(200);
          await o.open('Rental');
          await o.free();
          await sleep(500);
          eq((await o.doc()).says, '', 'a late answer about the one before');
          await b.ev('(LLPhotos.close(), 1)');
          fs.renameSync(`${at}.away`, at);
          await o.show();
          await o.open('Speech');
          await o.until(`/blue teapot/.test(document.querySelector('.pd-box').textContent)`, 'the speech again');
          fs.renameSync(at, `${at}.away`);
          await look();
          await gone();
        } finally {
          if (fs.existsSync(`${at}.away`)) fs.renameSync(`${at}.away`, at);
        }
        await b.click('[data-pd-msg] [data-pd="again"]');
        await o.until(`/blue teapot/.test(document.querySelector('.pd-box').textContent)`, 'back');
      },
      'what another window changed shows here': async () => {
        await o.open('Letter from');
        const w = await require('./browser.cjs').open({ port: b.port, dataDir: o.dir, attach: true });
        try {
          await w.waitFor('window.__allmylifeUndo && __allmylifeUndo.lib.state().loaded', 20000);
          await b.ev('__allmylifeUndo.save()');
          await w.ev('__allmylifeUndo.lib.load(true).then(() => 1)');
          await w.ev(`__allmylifeUndo.lib.change('Delete', [['set', ${J(o.id('Letter from'))}, 'deleted_at', '2026-01-01T00:00:00.000Z']])`);
          await w.ev('__allmylifeUndo.save()');
        } finally {
          await w.close();
        }
        await o.hold('/api\\/library\\?since/'); // the library's answer comes after the timeline's
        await b.ev(`(document.dispatchEvent(new Event('visibilitychange')), 1)`);
        await o.until('window.held.length', 'nothing was asked');
        await sleep(200);
        await o.free();
        await o.until(`__allmylifePhotos.state().shown.length === 9 && __allmylifePhotos.state().doc.id !== ${J(o.id('Letter from'))} && document.querySelector('#photosCount').textContent === '9'`, 'the old list and count');
      },
    });
  }, { errors: true });
}

// A backup from before the notes, the names and the folder. What was typed since, or is on its way, is about the library
// that goes: none of it may be in the restored one.
async function restored() {
  const { restoreHere, says } = require('./library-restore.cjs');
  const box = tmpDir('docrestore-fails');
  const fails = path.join(box, 'fails.txt'); // (failing, lib/library-worker.cjs)
  try {
    await onWindow('docrestore', async (o) => {
      const { b, st } = o;
      const J = JSON.stringify;
      const save = () => b.ev('__allmylifeUndo.save()');
      const inLib = (sql) => {
        const db = new (require('node:sqlite').DatabaseSync)(path.join(o.dir, 'library.db'), { readOnly: true });
        try {
          return db.prepare(sql).all();
        } finally {
          db.close();
        }
      };
      // On the disk: a note, a name, and who is in which folder.
      const is = () => {
        const { items } = o.db();
        return [items[o.id('Rental')].note, items[o.id('Speech')].name, inLib("SELECT a.name, count(*) n FROM albums a JOIN album_items m ON m.album_id = a.id WHERE a.kind = 'doc' AND a.import_id IS NULL AND a.absent = 0 AND a.deleted_at IS NULL GROUP BY a.id").map((x) => `${x.name} ${x.n}`)];
      };
      await save();
      const BACKUP = is();
      eq([BACKUP[0], BACKUP[2]], [null, []], 'the backup');
      const zip = (await D.request(b.port, 'GET', '/api/backup.zip')).buf;
      const NOW = ['Since the backup', 'Speech since', ['Homes 2']];
      // What the backup doesn't have. The last of it is saved, but not settled in the library yet (restoreReady).
      const since = async () => {
        if (!is()[2].length) await b.ev(`LLPhotos.docs.newFolder({ ids: ${J([o.id('Rental'), o.id('First job')])}, name: 'Homes' }).then(() => 1)`);
        await save();
        fs.writeFileSync(fails, 'done');
        await b.ev(`__allmylifeUndo.lib.change('Since', ${J([['set', o.id('Rental'), 'note', NOW[0]], ['set', o.id('Speech'), 'name', NOW[1]]])})`);
        await save();
        fs.rmSync(fails);
        eq([is(), inLib("SELECT id FROM commits WHERE state = 'prepared'").length], [NOW, 1], 'since the backup');
      };
      // stage: a change ('fail', 'late'); lib: the library being read ('fail', 'late'). Late: until go().
      await b.ev(`(() => { const real = window.fetch; window.net = { stage: '', lib: '', held: [] };
        window.fetch = (u, x) => { const url = String(u); const how = url.includes('api/library/stage') ? net.stage : /api\\/library(\\?|$)/.test(url) ? net.lib : '';
          if (how === 'fail') return Promise.reject(new TypeError('Failed to fetch'));
          return how === 'late' ? real(u, x).then((r) => new Promise((ok) => net.held.push(() => ok(r)))) : real(u, x); }; return 1; })()`);
      const net = (stage, lib) => b.ev(`(Object.assign(net, { stage: '${stage}', lib: '${lib}' }), 1)`);
      const go = () => b.ev('(Object.assign(net, { stage: "", lib: "" }), net.held.splice(0).forEach((f) => f()), 1)');
      const typeNote = async (text) => {
        await b.ev(`(document.querySelector('#pdNote').scrollIntoView({ block: 'center' }), 1)`);
        await b.click('#pdNote');
        await b.key('a', { ctrl: true });
        await b.type(text);
      };
      const drafts = (n) => o.until(`__allmylifePhotos.state().doc.drafts === ${n}`, `not ${n} drafts`, 15000);
      // Nothing of the old library's documents is kept or shown as open, whatever is typed next.
      const nothing = async (what) => {
        await b.type('x');
        const d = await o.doc();
        eq([d.drafts, d.id, await b.ev(`document.querySelectorAll('.pd-box > *').length`), await b.ev(`document.querySelector('#pdNote').value`), (await st()).side], [0, null, 0, '', null], what);
      };
      const back = async (what) => {
        await o.until(`__allmylifeUndo.lib.state().loaded && __allmylifePhotos.state().shown.length === 10`, `${what}: the list of the backup`, 15000);
        eq([await b.ev('__allmylifePrepareToClose()'), is(), await b.ev(`document.querySelector('#modal').hidden`)], [true, BACKUP, true], what);
      };
      // Another window restores the backup, and this one is looked at again.
      const elsewhere = async () => {
        const w = await require('./browser.cjs').open({ port: b.port, dataDir: o.dir, attach: true });
        try {
          await w.waitFor('window.__allmylifeUndo && __allmylifeUndo.lib.state().loaded', 20000);
          await restoreHere(w, zip);
          await says(w, /Backup restored/, 'the other window');
          await w.ev('__allmylifeUndo.save()');
        } finally {
          await w.close();
        }
        eq(is(), BACKUP, 'after the other window');
      };
      const look = () => b.ev(`(document.dispatchEvent(new Event('visibilitychange')), 1)`);

      await o.show();
      await parts(o, {
        'here, the library read late': async () => {
          await since();
          await o.open('Rental');
          await o.pages();
          await b.waitFor('__allmylifePhotos.state().doc.of === 12', 15000);
          await b.click('#pdPage');
          await b.type('7');
          await b.key('Enter');
          await o.until('__allmylifePhotos.state().doc.page === 7', 'page 7');
          const added = await b.ev(`__allmylifeUndo.docs.addOne(new File(['A paper added in a form'], 'Added.txt')).then((d) => d.id)`);
          eq(await b.ev(`__allmylifeUndo.docs.byId(${J(added)}).name`), 'Added', 'one just added');
          await net('fail', '');
          await typeNote('Not in the backup');
          await o.open('First job');
          await typeNote('Nor this');
          await o.open('Rental');
          await o.until('__allmylifePhotos.state().doc.page === 7', 'its place');
          await drafts(2);
          await b.waitFor('!__allmylifeUndo.lib.state().busy', 8000);
          await net('fail', 'late');
          await restoreHere(b, zip);
          await b.waitFor('net.held.length && !__allmylifeUndo.lib.state().loaded', 20000);
          await nothing('before the library is read');
          eq(await b.ev(`__allmylifeUndo.docs.byId(${J(added)})`), null, 'the one just added');
          await o.until('!__allmylifePhotos.state().shown.length', 'the old list');
          await nothing('with the old list gone');
          await go();
          await says(b, /Backup restored/);
          await back('the restore');
          await o.open('First job');
          await o.open('Rental');
          await o.pages();
          eq([await b.ev(`document.querySelector('#pdNote').value`), (await o.doc()).page], ['', 1], 'the open one, from its start');
          await D.undoPage(b);
          await save();
          eq(is(), NOW, 'undone');
          await D.redoPage(b);
          await save();
          eq(is(), BACKUP, 'redone');
        },
        'in another window, while a name is being typed': async () => {
          await since();
          await o.open('First job');
          await net('fail', '');
          await typeNote('Not in the backup');
          await o.open('Rental');
          await drafts(1);
          await b.click('[data-d="name"]');
          await b.key('a', { ctrl: true });
          await b.type('Half a na');
          await drafts(2);
          await elsewhere();
          await net('', 'late');
          await look();
          await b.waitFor('net.held.length && !__allmylifeUndo.lib.state().loaded', 15000);
          await nothing('before the library is read');
          await go();
          await back('the other window’s restore');
        },
        'in another window, and the library can’t be read at first': async () => {
          await since();
          await o.open('Rental');
          await b.click('.pd-details [data-d="tags"]');
          await o.until(`__allmylifePhotos.state().side === 'tags'`, 'the panel');
          await elsewhere();
          await net('', 'fail');
          await look();
          await b.waitFor('!__allmylifeUndo.lib.state().loaded', 15000);
          await sleep(300);
          await nothing('without an answer');
          await go();
          await look();
          await back('read at last');
        },
        'in another window, with a note on its way': async () => {
          await since();
          await o.open('Rental');
          await net('late', '');
          await typeNote('On its way');
          await b.waitFor('net.held.length', 8000);
          await elsewhere();
          await look();
          await o.until(`(__allmylifeUndo.lib.item(${J(o.id('Rental'))}) || {}).note === null && __allmylifePhotos.state().shown.length === 10`, 'the backup’s library', 15000);
          await go();
          await b.waitFor('!__allmylifeUndo.lib.state().busy', 8000);
          eq((await o.doc()).drafts, 0, 'the late answer');
          await back('after it');
        },
      });
    }, { errors: true, env: { ALLMYLIFE_TEST_SWAP: fails } });
  } finally {
    rm(box);
  }
}

// ─── in the real desktop app ───
// Maya's demo life with her papers in it, brought in through the import as a person does. fn(o): { b, h, id(name), … }
// closed: fn closes the app itself.
async function inApp(name, fn, { appPath = ROOT, more = null, closed = false } = {}) {
  const { desktop, hands } = require('./import-drawer.cjs');
  const dir = tmpDir(name);
  const box = tmpDir(`${name}-files`);
  const root = path.join(box, 'Documents');
  const pv = path.join(box, 'Pictures', 'AllMyLife');
  demoLife(dir);
  M.set(root);
  M.papers(root);
  if (more) more(root);
  let b = null;
  try {
    b = await desktop(appPath, { ALLMYLIFE_DATA_DIR: dir, ALLMYLIFE_TEST_IMPORT: root, ALLMYLIFE_TEST_IMPORT_TO: pv, ALLMYLIFE_TEST_HOOKS: '1' });
    const h = hands(b);
    await b.ev(`LLLibImport.open({ side: 'doc' }).then(() => 1)`);
    await h.step('start');
    await h.act('folder');
    await h.step('choose', 30000);
    await h.act('target');
    await h.until(`document.querySelector('.pim-path').title === ${JSON.stringify(pv)}`, 'the folder chosen is not shown');
    await h.act('import');
    await h.phase('done');
    const items = () => Object.values(D.readDb(dir).items).filter((i) => String(i.file).startsWith('pv/') && !i.absent && i.state !== 'gone');
    await D.waitFor(() => items().every((i) => i.shows === 1), 'the first pages to be made', 120000);
    const o = {
      b, h, dir, box, root, pv, items,
      id: (n) => (items().find((i) => path.basename(i.src_path).startsWith(n)) || { id: `(no ${n})` }).id,
      size: (w, hh) => b.cdp('Emulation.setDeviceMetricsOverride', { width: w, height: hh, deviceScaleFactor: 1, mobile: false }),
      dark: (on) => b.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: on ? 'dark' : 'light' }] }),
    };
    await fn(o);
    expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ').slice(0, 500)}`);
    if (!closed) await b.quit();
    b = null;
  } finally {
    if (b) b.kill();
    await sleep(500);
    rm(dir);
    rm(box);
  }
}


async function desktopApp({ appPath, shots } = {}) {
  await inApp('docapp', async (o) => {
    const { b, h, id } = o;
    const press = (sel) => h.press(sel);
    const st = () => b.ev('__allmylifePhotos.state()');
    if (shots) fs.mkdirSync(shots, { recursive: true });
    await o.size(1440, 900);
    // The import's own button opens this side, with what came in.
    await press('#importStrip [data-pim="show"], #importDrawer [data-pim="show"]').catch(() => b.ev(`(LLPhotos.open({ side: 'doc' }), 1)`));
    await b.waitFor('__allmylifePhotos.state().open && __allmylifePhotos.state().docs', 8000);
    await b.ev('(LLPhotos.close(), __allmylifeUndo.lib.load(true).then(() => 1))');
    await b.ev(`(LLPhotos.open({ side: 'doc', view: 'all', id: ${JSON.stringify(id('Rental'))} }), 1)`);
    await b.waitFor('__allmylifePhotos.state().doc.of === 12', 15000);
    // Its first page is really drawn, and stands on its row.
    await b.waitFor(`(() => { const c = document.querySelector('.pd-box canvas'); return c && c.width > 100 && [...c.getContext('2d').getImageData(0, 0, c.width, Math.min(c.height, 400)).data].some((v, i) => i % 4 < 3 && v < 90); })()`, 15000);
    expect(await b.ev(`(() => { const i = document.querySelector('#pw-${id('Rental')} img'); return !!i && i.naturalHeight > i.naturalWidth; })()`), 'no first page on its row');
    if (shots) await b.shot(path.join(shots, 'app-documents.png'));
    // In its own program: which file, the app says.
    const r = await b.ev(`allmylifeDesktop.openDocument(${JSON.stringify(id('Rental'))})`);
    expect(r.ok && /Rental contract/.test(r.file), `opening it: ${JSON.stringify(r)}`);
    await press('.pd-tools .pd-own');
    await sleep(500);
    expect(!/couldn’t/.test(await h.toast()), `it says ${await h.toast()}`);
    fs.renameSync(r.file, `${r.file}.away`);
    await press('.pd-tools .pd-own');
    await b.waitFor(`!document.querySelector('#toast').hidden && document.querySelector('#toast').textContent.length > 5`, 5000);
    fs.renameSync(`${r.file}.away`, r.file);
    // A scan to Photos, back, and Undo.
    const sides = async () => [await b.ev(`document.querySelector('[data-pw-side-of=""] small').textContent`), await b.ev(`document.querySelector('[data-pw-side-of="doc"] small').textContent`)].map(Number);
    const n = await sides();
    await b.ev(`(__allmylifePhotos.pick([${JSON.stringify(id('Letter'))}]), __allmylifePhotos.act('tophotos'), 1)`);
    await b.waitFor(`document.querySelector('[data-pw-side-of=""] small').textContent === '${n[0] + 1}'`, 15000);
    await press('[data-pw-side-of=""]');
    await b.ev(`(__allmylifePhotos.pick([${JSON.stringify(id('Letter'))}]), __allmylifePhotos.act('todocs'), 1)`);
    await b.waitFor(`document.querySelector('[data-pw-side-of="doc"] small').textContent === '${n[1]}'`, 15000);
    await b.waitFor(`/Undo/.test(document.querySelector('#toast').textContent) && !document.querySelector('#toast').hidden`, 5000);
    await press('#toast button');
    await b.waitFor(`document.querySelector('[data-pw-side-of=""] small').textContent === '${n[0] + 1}'`, 15000);
    expect((await st()).open, 'the window closed');
  }, { appPath });
}

module.exports = { onWindow, inApp, windowed, listed, speed, pageArea, detailed, bar, words, late, restored, desktopApp };
