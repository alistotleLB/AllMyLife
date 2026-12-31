/*
 * Documents on memories, and in what the timeline says about them (docs/ARCHITECTURE.md, "Documents on memories").
 * Made-up files and temp folders only.
 *   npm test -- --only docform      a memory's form: adding from the computer and from the library, taking out, what is
 *                                   said, files dropped on it, every kind of form; Undo and Redo
 *   npm test -- --only docformlate  the same with late and failed answers: the form closed, discarded, or its memory
 *                                   deleted meanwhile; the folder asked for
 *   npm test -- --only docfaults   documents (and photos) on their way while a backup is restored, a save is refused, a
 *                                   day empties, another window or a newer change comes in; [ALLMYLIFE_PART=words]
 *   npm test -- --only doccross    uploads, Undo and "Also delete" that cross with something else: a form opened, a backup, Start
 *                                   over, a document put elsewhere; what a form keeps; [ALLMYLIFE_PART=words]
 *   npm test -- --only docsheet     the cards of a memory, a movie and an imported day
 *   npm test -- --only docsearch    the timeline's search, and documents dropped on the timeline
 *   npm test -- --only docwords     what Settings, Help and the ends of jobs say, with documents and without
 *   npm test -- --only docnocopy    a library that can only be looked at: said at the start and at every try
 *   npm test -- --only docmemapp    in the real desktop app: a PDF added to a memory, opened from its card, Undo, Redo,
 *                                   a restart, and documents dropped on the timeline
 */
'use strict';
const fs = require('fs');
const path = require('path');
const D = require('./library-db.cjs');
const M = require('../tools/make-documents.cjs');
const { expect } = D;
const W = require('./documents-window.cjs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const eq = (a, b, what) => expect(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)} instead of ${JSON.stringify(b)}`);
const q = JSON.stringify;

const TYPES = { pdf: 'application/pdf', jpg: 'image/jpeg', txt: 'text/plain', exe: 'application/x-msdownload', mp4: 'video/mp4' };
const pdf = (text, more = {}) => M.pdf({ pages: [{ lines: [text] }], info: { Subject: text }, ...more });

// The window's page (documents-window.cjs) with the library closed, and what these checks do in a form.
async function onMemories(name, fn, opts = {}) {
  await W.onWindow(name, async (o) => {
    const { b } = o;
    Object.assign(o, {
      // Files of "this computer": __files[name], for the file boxes and for dropping.
      files: async (list) => {
        for (const [n, bytes] of Object.entries(list)) await b.ev(`(() => { const s = atob(${q(Buffer.from(bytes).toString('base64'))}); const a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); (window.__files = window.__files || {})[${q(n)}] = new File([a], ${q(n)}, { type: ${q(TYPES[n.split('.').pop()] || '')}, lastModified: Date.UTC(2020, 1, 3, 10) }); return 1; })()`);
      },
      give: (names, sel = '#popover [data-docs-file]') => b.ev(`(() => { const dt = new DataTransfer(); for (const n of ${q([].concat(names))}) dt.items.add(__files[n]); const i = document.querySelector(${q(sel)}); i.files = dt.files; i.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`),
      drop: (names, sel = '#popover form', type = 'drop') => b.ev(`(() => { const dt = new DataTransfer(); for (const n of ${q([].concat(names))}) dt.items.add(__files[n]); const at = document.querySelector(${q(sel)}); const r = at.getBoundingClientRect(); at.dispatchEvent(new ${type === 'paste' ? `ClipboardEvent('paste', { clipboardData: dt,` : `DragEvent('drop', { dataTransfer: dt, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2,`} bubbles: true, cancelable: true })); return 1; })()`),
      edit: async (id) => {
        await b.ev(`(__allmylifeUndo.edit(${q(id)}), 1)`);
        await o.until(`!document.querySelector('#popover').hidden && document.querySelector('#popover form')`, 'the form did not open');
      },
      add: async () => {
        await b.click('#addBtn');
        await o.until(`document.querySelector('#popover form')`, 'no new form');
      },
      press: (sel) => b.ev(`(document.querySelector(${q(sel)}).click(), 1)`),
      done: () => o.press('#popover [type="submit"]'),
      rows: () => b.ev(`[...document.querySelectorAll('#popover [data-docs-list] li')].map((x) => x.querySelector('b').textContent + ' | ' + x.querySelector('small').textContent)`),
      names: async () => (await o.rows()).map((x) => x.split(' | ')[0]),
      nRows: (n) => o.until(`document.querySelectorAll('#popover [data-docs-list] li[data-doc]').length === ${n} && !document.querySelector('#popover [data-docs-list] .coming')`, `there aren’t ${n} documents in the form`),
      docs: async (id) => (await b.ev(`__allmylifeUndo.docs.of(${q(id)})`)).map((d) => d.name),
      live: (id) => b.ev(`__allmylifeUndo.live().events.find((e) => e.id === ${q(id)}) || null`),
      named: (t) => b.ev(`(__allmylifeUndo.live().events.find((e) => e.title === ${q(t)}) || {}).id || null`),
      menu: () => b.ev(`document.querySelector('#ctxMenu').hidden ? [] : [...document.querySelectorAll('#ctxMenu button')].map((x) => x.textContent.trim())`),
      inMenu: (re) => b.ev(`([...document.querySelectorAll('#ctxMenu button')].find((x) => ${re}.test(x.textContent)).click(), 1)`),
      settled: async () => {
        await b.waitFor('__allmylifeUndo.pics.state().staging === 0', 10000);
        await b.ev('__allmylifeUndo.save()');
      },
      // Everything a saved memory names is in the library on the disk, and nothing waits.
      sound: async (what) => {
        await o.settled();
        const { items } = o.db();
        for (const e of D.savedFile(o.dir).events) for (const id of e.docs || []) expect(items[id] && !items[id].absent, `${what}: the saved timeline names ${id}, which the library hasn’t got`);
      },
    });
    await b.ev(`(LLPhotos.close(), 1)`);
    await fn(o);
  }, opts);
}

// A movie on its own, and an imported day with two posts.
const others = (b) => b.ev(`__allmylifeUndo.change((d) => {
  d.titles = [...(d.titles || []), { id: 'far', kind: 'movie', title: 'Far Shore', year: '2010', ids: {}, byHand: true }];
  d.events.push({ id: 's_far', title: 'Far Shore', start: '2021-02-02', layerId: d.layers.find((l) => l.id === 'l_hobby').id, solo: true, titles: ['far'], notes: '', links: [], people: [], tags: [], related: [], photos: [] });
  d.layers.push({ id: 'l_fb', name: 'Facebook posts', kind: 'moment', color: '#4a6fa5', from: 'facebook:posts' });
  d.events.push({ id: 'fbday', layerId: 'l_fb', title: '', start: '2014-12-02', notes: '', links: [], people: [], tags: [], related: [], photos: [], source: { kind: 'facebook', part: 'posts', day: '2014-12-02' }, posts: [
    { id: 'p1', key: '', time: '2014-12-02T09:00:00', cat: 'status', title: '', text: 'Snow on the pier' },
    { id: 'p2', key: '', time: '2014-12-02T19:20:00', cat: 'status', title: '', text: 'Soup for supper' }] });
}, 'Others')`);

async function form() {
  await onMemories('docform', async (o) => {
    const { b } = o;
    const { jpeg } = require('./optimize-library.cjs');
    await o.files({ 'One.pdf': pdf('One'), 'Two.docx': M.docx({ paras: ['Two'], title: 'Two' }), 'Three.pdf': pdf('Three'), 'Four.pdf': pdf('Four'), 'Scan.jpg': jpeg(41), 'Pic.jpg': jpeg(42), 'Mine.jpg': jpeg(43), 'tool.exe': Buffer.from('MZ no'), 'fake.pdf': Buffer.from('not one'), 'Solo.pdf': pdf('Solo') });
    const evs = await b.ev(`__allmylifeUndo.live().events.filter((e) => e.start && !e.docs && !e.solo && !(e.photos || []).length && !(e.items || []).length).slice(0, 3).map((e) => e.id)`);
    const [A] = evs;
    const n = await o.steps();

    // With none: only a chip. It asks where from; the box of the computer's files takes several, in one step.
    await o.edit(A);
    eq([await o.seen('#popover [data-docs]'), await o.seen('#popover [data-more]')], [false, true], 'a form without documents');
    await b.click('#popover [data-more]');
    await b.click('#popover [data-reveal="docs"]');
    eq(await o.menu(), ['Upload from this computer…', 'Choose from Personal Media Library…'], 'where from');
    await b.key('Escape');
    eq(await o.seen('#popover [data-docs]'), false, 'after closing that');
    await o.give(['One.pdf', 'Two.docx']);
    await o.nRows(2);
    await o.sound('two files');
    eq([await o.names(), await o.docs(A), await o.steps(), await o.seen('#popover [data-reveal="docs"]')], [['One', 'Two'], ['One', 'Two'], n + 1, false], 'two files');
    expect(/PDF/.test((await o.rows())[0]) && /Word/.test((await o.rows())[1]), `the rows say ${q(await o.rows())}`);

    // From the library: its documents as rows, those of the form marked; search, a folder, several at once.
    await b.click('#popover [data-docs-add]');
    await o.inMenu(/Choose from/);
    await o.until(`document.querySelector('#modal .pl-grid.docs .pl-doc')`, 'the documents to choose from are not there');
    eq([await b.ev(`document.querySelectorAll('.pl-doc[aria-disabled]').length`), await o.text('.pl h2'), await b.ev(`document.querySelectorAll('.pl-doc').length`)], [2, 'Choose documents', 12], 'the documents to choose from');
    // A tight box (Ali: "too much negative space"): each year beside its first document, which searching doesn't make smaller.
    const tight = () => b.ev(`(() => { const g = document.querySelector('.pl-grid.docs'), y = (e) => { const r = e.getBoundingClientRect(); return (r.top + r.bottom) / 2; }; return [document.querySelector('.pl-card').offsetWidth <= 580, [...g.querySelectorAll('h3')].every((h) => h.nextElementSibling.matches('.pl-doc') && Math.abs(y(h) - y(h.nextElementSibling)) < 3 && h.scrollWidth <= h.clientWidth), g.offsetHeight]; })()`);
    const box = await tight();
    eq(box.slice(0, 2), [true, true], 'the years beside their documents, in a narrow box');
    await b.ev(`(() => { const i = document.querySelector('[data-pl-q]'); i.value = 'pottery'; i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    await o.until(`document.querySelectorAll('.pl-doc').length === 2`, 'the search in the box');
    eq(await tight(), box, 'the box while searching');
    await b.click(`.pl-doc[data-pl="${o.id('Pottery course')}"]`);
    await b.click(`.pl-doc[data-pl="${o.id('Course notes')}"]`);
    eq(await o.text('[data-pl-go]'), 'Add 2 documents', 'its button');
    await o.press('[data-pl-go]');
    await o.nRows(4);
    await o.sound('from the library');
    const four = await o.docs(A);
    eq([four.slice(0, 2), four.length, await o.steps()], [['One', 'Two'], 4, n + 1], 'from the library, the same step');

    // Taking one out; the file stays in Documents. Then closed and opened again: the same, in the same order.
    await b.click('#popover [data-docs-list] li:nth-child(2) [data-docs-x]');
    eq((await o.names()).length, 3, 'one taken out');
    await o.done();
    await o.edit(A);
    eq([await o.names(), await o.steps()], [[four[0], four[2], four[3]], n + 1], 'opened again');
    // A second look that changes nothing makes no step.
    await o.done();
    eq(await o.steps(), n + 1, 'nothing changed');
    await D.undoPage(b);
    eq(await o.docs(A), [], 'after Undo');
    await D.redoPage(b);
    eq(await o.docs(A), [four[0], four[2], four[3]], 'after Redo');
    await o.sound('after Redo');

    // Dropped on the form: pictures with the photos, documents here, the rest named, in one message.
    await o.edit(A);
    await o.drop(['Pic.jpg', 'Three.pdf', 'tool.exe']);
    await o.nRows(4);
    await o.says(/“tool\.exe” wasn’t added\. AllMyLife keeps photos, videos, and PDF, Office and text files\./);
    await o.until(`document.querySelectorAll('#popover [data-photos] .ph[data-id]').length === 1`, 'the picture is not with the photos');
    // Its name says PDF, its content doesn't: said with the reason. One it has already: said too.
    await o.drop(['fake.pdf', 'Three.pdf']);
    await o.says(/“Three” was here already\. “fake\.pdf” wasn’t added\. AllMyLife can’t keep that kind of file as a document\./);
    await o.nRows(4);
    // A picture picked as a document is a scan, and pasted documents come in as dropped ones do.
    await o.give('Scan.jpg');
    await o.nRows(5);
    expect(/^Scan \| Scan/.test((await o.rows())[4]), `a scan’s row says ${(await o.rows())[4]}`);
    await o.drop('Four.pdf', '#popover form', 'paste');
    await o.nRows(6);
    // One that is a photo of yours goes with the photos.
    await b.ev(`__allmylifeUndo.docs.add([__files['Mine.jpg']], ${q(evs[1])}).then((r) => __allmylifeUndo.docs.moveToPhotos(r.ids))`);
    await o.give('Mine.jpg');
    await o.says(/is one of your photos already, so it’s with the memory’s photos/);
    eq([(await o.names()).length, await b.ev(`document.querySelectorAll('#popover [data-photos] .ph[data-id]').length`)], [6, 2], 'one that is a photo');
    await o.done();
    await o.sound('dropped files');
    eq([(await o.docs(A)).length, await b.ev(`(__allmylifeUndo.pics.shown()[${q(A)}] || { photos: [] }).photos.length`)], [6, 2], 'saved');

    // A new memory with only a document is kept, as one with only notes is.
    await o.add();
    await o.give('Solo.pdf');
    await o.nRows(1);
    await o.press('#popover [data-close]');
    await o.settled();
    const solo = await o.named('Untitled memory');
    eq(await o.docs(solo), ['Solo'], 'only a document');
    await D.undoPage(b);
    eq(await o.live(solo), null, 'and undone');

    // The other forms: a movie's short one (which needs its movie first), and an imported day's; a post holds none.
    await others(b);
    for (const id of ['s_far', 'fbday']) {
      await o.edit(id);
      const k = await o.steps();
      await o.give('One.pdf');
      await o.nRows(1);
      await o.done();
      await o.sound(id);
      eq([await o.docs(id), await o.steps()], [['One'], k + 1], id);
      await o.edit(id);
      await o.press('#popover [data-docs-x]');
      await o.done();
      eq([(await o.live(id)).docs || [], await o.steps()], [[], k + 2], `${id}, taken out`);
    }
    await b.ev(`(__allmylifeUndo.edit('fbday', { post: 'p1' }), 1)`);
    await o.until(`document.querySelector('#popover form')`, 'the post’s form did not open');
    eq(await b.ev(`document.querySelectorAll('#popover [data-docs], #popover [data-reveal="docs"]').length`), 0, 'a post');
    await o.drop('One.pdf');
    await o.says(/“One\.pdf” wasn’t added\. A post holds only photos and videos\./);
  });
}

// The library's or the server's answer comes late, or not at all, while other things happen.
async function late() {
  await onMemories('docformlate', async (o) => {
    const { b } = o;
    const names = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K'];
    await o.files(Object.fromEntries(names.map((n) => [`${n}.pdf`, pdf(n)])));
    const [A, B] = await b.ev(`__allmylifeUndo.live().events.filter((e) => e.start && !e.docs && !e.solo && !(e.photos || []).length && !(e.items || []).length).slice(0, 2).map((e) => e.id)`);
    const shut = () => o.press('#popover [data-close]');
    const UP = '/added\\?side=doc&name/';
    const STAGE = '/library\\/stage/';
    const waits = () => o.until('window.held.length > 0', 'nothing was asked');

    // A file on its way: a row says so. The form is closed: it comes to the memory, and that is said.
    await o.edit(A);
    await o.hold(UP);
    await o.give(['A.pdf', 'B.pdf']);
    await waits();
    eq(await o.rows(), ['A.pdf | Copying…', 'B.pdf | Waiting'], 'while they are copied');
    await shut();
    await o.free();
    await o.says(/Added 2 documents to “/);
    await o.sound('closed meanwhile');
    eq(await o.docs(A), ['A', 'B'], 'closed meanwhile');
    await D.undoPage(b);
    eq(await o.docs(A), [], 'one step');

    // A new memory, closed with nothing in it yet: kept for its document. Discarded: nothing.
    const many = () => b.ev('__allmylifeUndo.live().events.length');
    const n = await many();
    for (const [file, how, more] of [['C.pdf', '[data-close]', 1], ['D.pdf', '[data-del]', 0]]) {
      await o.add();
      await o.hold(UP);
      await o.give(file);
      await waits();
      await o.press(`#popover ${how}`);
      await o.free();
      if (more) await o.says(/Added “C” to “Untitled memory”/);
      else await sleep(700);
      await o.sound(file);
      eq(await many(), n + 1, `${file}, a new memory`);
    }
    eq(await o.docs(await o.named('Untitled memory')), ['C'], 'the one that is kept');

    // Its memory deleted meanwhile: said.
    await o.edit(B);
    await o.hold(UP);
    await o.give('E.pdf');
    await waits();
    await shut();
    await b.ev(`__allmylifeUndo.change((d) => { d.events = d.events.filter((e) => e.id !== ${q(B)}); }, 'Delete it')`);
    await o.free();
    await o.says(/That memory was deleted meanwhile, so nothing was added/);
    await D.undoPage(b);

    // Taken out while the library hasn't answered: it doesn't come back.
    await o.edit(A);
    await o.hold(STAGE);
    await o.give(['F.pdf', 'G.pdf']);
    await waits();
    await o.press('#popover [data-docs-list] li:nth-child(1) [data-docs-x]');
    await o.free();
    await o.sound('taken out meanwhile');
    eq([await o.names(), await o.docs(A)], [['G'], ['G']], 'taken out meanwhile');

    // One that comes to the memory from elsewhere while the form is open joins it, and saving keeps it.
    await b.ev(`__allmylifeUndo.docs.attach(${q(A)}, [${q(o.id('Rental'))}])`);
    await o.give('H.pdf');
    await o.until(`document.querySelectorAll('#popover [data-docs-list] li[data-doc]').length === 3`, 'what came from elsewhere is not in the form');
    await o.sound('from elsewhere');
    eq((await o.docs(A)).length, 3, 'from elsewhere');

    // The library refuses: the row goes again, it says why, and there is no step about nothing.
    const steps = await o.steps();
    const was = await o.live(A);
    await o.done();
    await o.edit(A);
    await o.hold(STAGE, 'now');
    await o.give('I.pdf');
    await o.says(/“I” wasn’t added: AllMyLife can’t reach its save folder/);
    await o.nRows(3);
    await o.free();
    await o.sound('refused');
    eq([await o.steps(), await o.live(A)], [steps, was], 'after a refusal, the memory and Undo');
    // The upload fails: said, the ones after it too, and the form stays as it was. The same file goes in later.
    await o.hold(UP, 'now');
    await o.give(['I.pdf', 'J.pdf']);
    await o.says(/“I\.pdf” wasn’t added\. AllMyLife can’t reach its save folder\. Neither was the one after it\./);
    await o.free();
    await o.nRows(3);
    await o.give('I.pdf');
    await o.nRows(4);
    await o.done();
    await o.sound('at the end');
    eq((await o.docs(A)).pop(), 'I', 'the same file, once it can');
  });

  // No folder yet: it asks, over the form. Cancel leaves the form as it was; the folder chosen, the file comes in.
  await onMemories('docformfolder', async (o) => {
    const { b } = o;
    await o.files({ 'A.pdf': pdf('A') });
    const id = await b.ev(`__allmylifeUndo.live().events.find((e) => e.start && !e.solo).id`);
    await o.edit(id);
    await b.ev(`(() => { const t = document.querySelector('#popover textarea'); t.value = 'Typed before'; t.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    await o.give('A.pdf');
    const asks = () => o.until(`/Where should your documents be kept/.test(document.querySelector('#modal').innerText)`, 'the folder is not asked for');
    await asks();
    await o.press('#modal [data-close]');
    await o.until(`!document.querySelector('#popover [data-reveal="docs"]').hidden && document.querySelector('#popover [data-docs]').hidden`, 'after Cancel the form is not as it was');
    eq([await b.ev(`document.querySelector('#popover textarea').value`), await o.docs(id)], ['Typed before', []], 'after Cancel');
    await o.give('A.pdf');
    await asks();
    const offered = await o.text('#modal [data-dir]');
    expect(path.resolve(offered).startsWith(path.dirname(o.root)), `the folder offered is ${offered}, outside this check’s own`);
    await o.press('#modal [data-use]');
    await o.nRows(1);
    await o.done();
    await o.sound('with a folder');
    eq(await o.docs(id), ['A'], 'with a folder');

    // A month without its year, and the document that makes the memory comes after the form closed: the month is not
    // dropped without a word.
    await o.files({ 'Late عقد 🏠.pdf': pdf('Late month') });
    await o.add();
    await b.ev(`(() => { const m = document.querySelector('#popover [name="sm"]'); m.value = '6'; for (const t of ['input', 'change']) m.dispatchEvent(new Event(t, { bubbles: true })); return 1; })()`);
    await o.hold('/added\\?side=doc&name/');
    await o.give(['Late عقد 🏠.pdf']);
    await o.until('window.held.length >= 1', 'the document was not asked for');
    await o.press('#popover [data-close]');
    await o.free();
    await o.says(/needs a year/);
    await o.settled();
  }, { papers: false, folder: false });
}

// Steps that cross: a restored backup, a refused save, a closed form, another window, and documents on their way.
async function faults() {
  const { restoreHere, says } = require('./library-restore.cjs');
  await onMemories('docfaults', async (o) => {
    const { b } = o;
    const { jpeg } = require('./optimize-library.cjs');
    const NAMES = ['Known', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9', 'P10', 'P11', 'P12'];
    const FILES = { ...Object.fromEntries(NAMES.map((n) => [`${n}.pdf`, pdf(n)])), ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((n) => [`Pic${n}.jpg`, jpeg(60 + n)])), 'Clip.mp4': Buffer.from('no clip'), 'Old.zip': Buffer.from('PK') };
    await o.files(FILES);
    await others(b);
    const [A, B, C, E] = await b.ev(`__allmylifeUndo.live().events.filter((e) => e.start && !e.docs && !e.solo && !e.source && !(e.photos || []).length && !(e.items || []).length).slice(0, 4).map((e) => e.id)`);
    const add = (names, ev) => b.ev(`__allmylifeUndo.docs.add(${q([].concat(names))}.map((n) => __files[n]), ${q(ev)}).then((r) => r.ids)`);
    await add('Known.pdf', B);
    // Two photos of the library, one of them on the timeline: its day has nothing else.
    const [pic1, pic2] = await add(['Pic1.jpg', 'Pic2.jpg'], C);
    await b.ev(`__allmylifeUndo.docs.moveToPhotos(${q([pic1, pic2])}).then(() => 1)`);
    await b.ev(`__allmylifeUndo.change((d) => { d.layers.push({ id: 'l_ph', name: 'Photos', kind: 'moment', color: '#3f7d78' }); d.settings.photosLayer = 'l_ph'; }, 'A layer of photos')`);
    const day = 'photos-2016-05-04';
    await b.ev(`__allmylifeUndo.lib.change('On the timeline', ${q([['set', pic1, 'taken', '2016-05-04'], ['set', pic1, 'taken_from', 'you'], ['set', pic1, 'on_timeline', 1]])})`);
    await o.until(`__allmylifeUndo.live().events.some((e) => e.id === ${q(day)})`, 'the day of the photo');
    await o.settled();
    const zip = (await D.request(b.port, 'GET', '/api/backup.zip')).buf;
    const inLib = () => Object.values(o.db().items).filter((it) => !it.absent).length;
    const LIB = inLib();

    const UP = '/added\\?side=doc&name/';
    const STAGE = '/library\\/stage/';
    const waits = (n = 1) => o.until(`window.held.length >= ${n}`, 'nothing was asked');
    const shut = () => o.press('#popover [data-close]');
    // The server has answered, and the answer waits until o.free(); no: it never comes.
    const holdAnswer = (re, no = false) => b.ev(`(() => { window.realFetch = window.realFetch || window.fetch; window.held = window.held || []; let on = true; const real = window.fetch; window.fetch = (u, x) => { if (!on || !${re}.test(String(u))) return real(u, x); on = ${no}; return real(u, x).then((r) => new Promise((ok, fail) => window.held.push(() => (on = false, ${no} ? fail(new TypeError('Failed to fetch')) : ok(r))))); }; return 1; })()`);
    // Opened again, whatever isn't saved.
    const fresh = async () => {
      let on = true;
      const opened = b.reload().finally(() => (on = false));
      while (on) await b.cdp('Page.handleJavaScriptDialog', { accept: true }).catch(() => sleep(100)); // (the question before leaving)
      await opened;
      await o.ready();
      await o.files(FILES);
    };
    const toastIs = () => b.ev(`(() => { const t = document.querySelector('#toast'); return t.hidden ? null : { text: t.querySelector('span').textContent, button: (t.querySelector('button') || {}).textContent || '' }; })()`);
    // Another window restores the backup, and this one is looked at again.
    const elsewhere = async (fn) => {
      const w = await require('./browser.cjs').open({ port: b.port, dataDir: o.dir, attach: true });
      try {
        await w.waitFor('window.__allmylifeUndo && __allmylifeUndo.lib.state().loaded', 20000);
        await fn(w);
        await w.ev('__allmylifeUndo.save()');
      } finally {
        await w.close();
      }
    };
    const look = () => b.ev(`(document.dispatchEvent(new Event('visibilitychange')), 1)`);
    // This window goes by the backup, on the page and on the disk, and what is changed next is saved.
    const asRestored = async (what) => {
      await o.until(`__allmylifeUndo.lib.state().loaded && !__allmylifeUndo.lib.state().busy`, `${what}: the library`, 15000);
      eq([await o.docs(A), await o.docs(B), ((await o.live(A)).items || []).length + ((await o.live(A)).photos || []).length], [[], ['Known'], 0], `${what}, the memories`);
      eq((await b.ev('__allmylifeUndo.lib.state()')).pending, [], `${what}, what waits`);
      const n = await o.steps();
      await b.ev(`__allmylifeUndo.change((d) => { d.events.find((e) => e.id === ${q(C)}).notes = ${q(what)}; }, 'Afterwards')`);
      await o.sound(what);
      eq([await b.ev(`document.querySelector('#modal').hidden`), D.savedFile(o.dir).events.find((e) => e.id === C).notes, await o.steps(), inLib()], [true, what, n + 1, LIB], `${what}, a change after it`);
    };
    const restore = async () => {
      await restoreHere(b, zip);
      await says(b, /Backup restored/);
    };

    const PARTS = {
      'files being copied when a backup is restored here': async () => {
        await o.edit(A);
        await o.hold(UP);
        await o.give(['P1.pdf', 'P2.pdf']);
        await waits();
        await shut();
        await restore();
        await o.free();
        await o.says(/2 files weren’t added\. A backup was restored meanwhile/);
        await asRestored('two files');
      },
      'the first one copied before it': async () => {
        await o.edit(A);
        await holdAnswer('/added\\?side=doc&name=P3/');
        await o.give(['Known.pdf', 'P3.pdf']);
        await waits();
        await shut();
        await restore();
        await o.free();
        await o.says(/2 files weren’t added\. A backup was restored meanwhile/);
        await asRestored('one it had');
      },
      'the library’s answer, after another window restored': async () => {
        for (const [what, sel, file, no] of [['a document', '[data-docs-file]', 'P4.pdf', false], ['a photo', '[data-file]', 'Pic3.jpg', false], ['a document, no answer', '[data-docs-file]', 'P5.pdf', true], ['a photo, no answer', '[data-file]', 'Pic4.jpg', true]]) {
          await o.edit(A);
          await holdAnswer(STAGE, no);
          await o.give(file, `#popover ${sel}`);
          await waits();
          // A change that waits behind it.
          await b.ev(`__allmylifeUndo.change((d) => { d.events.find((e) => e.id === ${q(B)}).notes = 'Behind'; }, 'Behind it')`);
          await b.ev('__allmylifeUndo.save()'); // (as its timer does a moment later)
          await shut();
          await elsewhere(async (w) => {
            await restoreHere(w, zip);
            await says(w, /Backup restored/, 'the other window');
          });
          await look();
          await o.until(`!(__allmylifeUndo.live().events.find((e) => e.id === ${q(B)}) || { notes: 'Behind' }).notes.includes('Behind') && __allmylifeUndo.lib.state().loaded`, `${what}: the restored timeline`, 15000);
          await o.free();
          await asRestored(what);
          eq(await b.ev('__allmylifeUndo.pics.state().on'), true, `${what}: photos`);
        }
      },
      'a day whose document is on its way': async () => {
        // Its last post deleted while the library hasn't answered, and its last photo gone while it is being copied.
        await o.edit('fbday');
        await b.ev(`__allmylifeUndo.change((d) => { d.events.find((e) => e.id === 'fbday').posts.length = 1; }, 'One post')`);
        await o.hold(STAGE);
        await o.give('P6.pdf');
        await waits();
        await shut();
        await b.ev(`(__allmylifeUndo.card('fbday'), 1)`);
        await o.until(`document.querySelector('[data-ds-post-del]')`, 'the day');
        await o.press('[data-ds-post-del]');
        await o.says(/The day stays for what you added to it/);
        await o.free();
        await o.sound('the last post');
        eq(await o.docs('fbday'), ['P6'], 'the day without posts');
        await o.edit(day);
        await o.hold(UP);
        await o.give('P7.pdf');
        await waits();
        await shut();
        await b.ev(`__allmylifeUndo.lib.change('Off', ${q([['set', pic1, 'on_timeline', 0]])})`);
        await sleep(2500); // (daysSoon)
        await o.free();
        await o.says(/Added “P7” to/);
        await o.sound('the last photo');
        eq(await o.docs(day), ['P7'], 'the day without photos');
        // The same, and the file can't be copied: the day goes.
        await b.ev(`__allmylifeUndo.docs.takeOut(${q(day)}, __allmylifeUndo.live().events.find((e) => e.id === ${q(day)}).docs)`);
        await b.ev(`__allmylifeUndo.lib.change('On again', ${q([['set', pic1, 'on_timeline', 1]])})`);
        await o.until(`__allmylifeUndo.pics.shown()[${q(day)}].photos.length === 1`, 'the photo again');
        await o.edit(day);
        await o.hold(UP, true);
        await o.give('P8.pdf');
        await waits();
        await shut();
        await b.ev(`__allmylifeUndo.lib.change('Off', ${q([['set', pic1, 'on_timeline', 0]])})`);
        await sleep(2500);
        expect(await o.live(day), 'the day went before its file was copied');
        await o.free();
        await o.until(`!__allmylifeUndo.live().events.some((e) => e.id === ${q(day)})`, 'an empty day stays after its file wasn’t copied');
      },
      'Undo in the message is about that document': async () => {
        const has = (ev, n) => o.until(`__allmylifeUndo.docs.of(${q(ev)}).some((d) => d.name === ${q(n)})`, `${n} did not come`);
        await o.edit(A);
        await o.hold(UP);
        await o.give('P9.pdf');
        await waits();
        await shut();
        await o.hold(STAGE);
        await b.ev('(window.held.splice(0).forEach((f) => f()), 1)');
        await o.until(`window.held.length && __allmylifeUndo.pics.state().staging`, 'the library was not asked');
        await b.ev(`__allmylifeUndo.change((d) => { d.events.find((e) => e.id === ${q(B)}).notes = 'Edited meanwhile'; }, 'Edit B')`);
        await o.free();
        await o.says(/Added “P9” to/);
        eq((await toastIs()).button, '', 'the button, with a newer step');
        eq((await b.ev('__allmylifeUndo.labels()')).at(-1), 'Edit B', 'the last step');
        // Several at once, from elsewhere.
        await b.ev(`(document.querySelector('#toast').hidden = true, 1)`);
        await o.hold(STAGE);
        await b.ev(`(window.__add = __allmylifeUndo.docs.add([__files['P10.pdf']], ${q(A)}), 1)`);
        await waits();
        await b.ev(`__allmylifeUndo.change((d) => { d.events.find((e) => e.id === ${q(B)}).notes = 'And again'; }, 'Edit B again')`);
        await o.free();
        await o.says(/Added “P10” to/);
        eq((await toastIs()).button, '', 'the button of the other message');
        // Nothing meanwhile: it is there, and takes that one back.
        await o.edit(A);
        await o.hold(UP);
        await o.give('P11.pdf');
        await waits();
        await shut();
        await o.free();
        await o.says(/Added “P11” to/);
        eq((await toastIs()).button, 'Undo', 'the button');
        await has(A, 'P11');
        await b.click('#toast button');
        await o.until(`!__allmylifeUndo.docs.of(${q(A)}).some((d) => d.name === 'P11')`, 'Undo did not take it out');
        await o.sound('Undo');
        // Its memory deleted while the library is asked: said.
        await o.edit(A);
        await o.hold(UP);
        await o.give('P12.pdf');
        await waits();
        await shut();
        await o.hold(STAGE);
        await b.ev('(window.held.splice(0).forEach((f) => f()), 1)');
        await o.until(`window.held.length && __allmylifeUndo.pics.state().staging`, 'the library was not asked');
        await b.ev(`__allmylifeUndo.change((d) => { d.events = d.events.filter((e) => e.id !== ${q(A)}); }, 'Delete it')`);
        await o.free();
        await o.says(/That memory was deleted meanwhile, so nothing was added/);
        await D.undoPage(b);
        await o.sound('its memory again');
        expect(await o.live(A), 'the memory is not back');
      },
      'a photo picked as a document, for a new memory that was closed': async () => {
        await o.add();
        await o.hold(UP);
        await o.give('Pic2.jpg');
        await waits();
        await shut();
        await o.free();
        await o.says(/Added .* to “Untitled memory”/);
        await o.sound('the photo');
        const id = await o.named('Untitled memory');
        eq((await b.ev(`__allmylifeUndo.pics.shown()[${q(id)}].photos`)).length, 1, 'its photo');
      },
      'a photo moved to Documents in another window': async () => {
        await o.settled();
        await elsewhere(async (w) => {
          await o.edit(E);
          await w.ev(`__allmylifeUndo.docs.moveToDocs([${q(pic1)}]).then(() => 1)`);
        });
        await o.give('Pic1.jpg');
        await o.nRows(1);
        eq([await o.names(), await b.ev(`document.querySelectorAll('#popover [data-photos] .ph[data-id]').length`)], [['Pic1'], 0], 'where it is in the form');
        await o.until(`document.querySelector('#modal [data-keep]')`, 'this window isn’t told of the other one'); // (its next save)
        await fresh();
      },
      'files of every kind dropped on the timeline': async () => {
        await o.drop(['Pic5.jpg', 'P12.pdf', 'Clip.mp4', 'Old.zip'], '#lanesWrap');
        await o.until(`document.querySelector('#modal .ph-import')`, 'the photos’ box');
        const says1 = await o.text('#modal .ph-import');
        expect(/1 document wasn’t added/.test(says1) && /“Clip\.mp4” and “Old\.zip” weren’t added/.test(says1), `the box says “${says1}”`);
        await b.key('Escape');
        await o.drop(['P12.pdf', 'Old.zip'], '#lanesWrap');
        await o.says(/“P12\.pdf”.*“Old\.zip”|“Old\.zip”.*“P12\.pdf”/);
        await o.drop(['Clip.mp4', 'Old.zip'], '#lanesWrap');
        await o.says(/“Clip\.mp4” and “Old\.zip” weren’t added/);
      },
      'words about a document, not saved yet, and a backup': async () => {
        const typed = async (text) => {
          await o.show();
          await o.open('Rental');
          await b.click('#pdNote');
          await b.key('a', { ctrl: true });
          await b.type(text);
          await o.until(`__allmylifePhotos.state().doc.drafts === 1`, 'no draft');
          await b.ev('(LLPhotos.close(), 1)');
          await b.waitFor('!__allmylifeUndo.lib.state().busy', 8000);
          await sleep(200);
          await b.ev(`(document.querySelector('#toast').hidden = true, 1)`);
        };
        const note = () => o.db().items[o.id('Rental')].note;
        // (Its folder has no backup yet, so "Back up everything" would ask where first.)
        const backUp = async () => {
          await o.press('#menu [data-act="export"]');
          await b.ev(`(document.querySelector('[data-backup-more]').open = true, 1)`);
          await b.waitFor(`document.querySelector('[data-backup-only]:not(:disabled)')`, 8000);
          await o.press('#modal [data-backup-only]');
          await o.press('#modal form.settings [type="submit"]');
        };
        await o.hold(STAGE, 'now');
        await typed('In the backup');
        await o.free();
        await backUp();
        await o.says(/Backing up/);
        eq(note(), 'In the backup', 'the note when the backup is made');
        // It can't be saved: Back up now says so, and Start over erases nothing.
        await o.hold(STAGE, 'now');
        await typed('Not in the backup');
        await backUp();
        await o.says(/Backing up.*Not in it: the words you typed about a document/);
        await o.press('#menu [data-act="settings"]');
        await o.press('#modal [data-erase]');
        await o.until(`/Start over with an empty/.test(document.querySelector('#modal').innerText)`, 'Start over');
        const n = await b.ev('__allmylifeUndo.live().events.length');
        await o.press('#modal [data-yes]');
        await o.until(`/words you typed about a document/.test((document.querySelector('[data-erase-msg]') || {}).textContent)`, 'Start over doesn’t say it');
        eq(await b.ev('__allmylifeUndo.live().events.length'), n, 'nothing erased');
        await b.key('Escape');
        await o.free();
        await backUp();
        await o.until(`(__allmylifeUndo.lib.item(${q(o.id('Rental'))}) || {}).note === 'Not in the backup'`, 'the note, once it can');
      },
      'a scan counts as a document in the folder': async () => {
        await add('Pic6.jpg', B);
        await o.settled();
        const { folder } = await b.ev(`fetch('/api/library/keep').then((r) => r.json())`);
        const { DOC_SQL } = require('../lib/library-sides.cjs');
        const db = new (require('node:sqlite').DatabaseSync)(path.join(o.dir, 'library.db'), { readOnly: true });
        const n = db.prepare(`SELECT COUNT(*) n FROM items WHERE ${DOC_SQL} AND absent = 0 AND state != 'gone' AND file LIKE 'pv/%'`).get().n;
        db.close();
        eq(folder.documents, n, 'the documents Settings names');
      },
      // The last one: from here on photos are kept the old way, until the next start.
      'a photo the library refuses, and a document with it': async () => {
        const was = await o.docs(A);
        await o.edit(A);
        await o.hold(UP);
        await o.drop(['Pic7.jpg', 'P8.pdf']);
        await waits();
        await b.ev(`(() => { const real = window.fetch; window.fetch = (u, x) => (/library\\/stage/.test(String(u)) ? Promise.reject(new TypeError('Failed to fetch')) : real(u, x)); window.__back = () => (window.fetch = real); return 1; })()`);
        await o.until('!__allmylifeUndo.pics.state().on && !__allmylifeUndo.lib.state().busy', 'the photo was not refused', 15000);
        await b.ev('(__back(), 1)');
        await o.free();
        await o.nRows(was.length + 1);
        await o.done();
        await o.sound('after the refusal');
        eq([await o.docs(A), D.savedFile(o.dir).events.find((e) => e.id === A).docs.length], [[...was, 'P8'], was.length + 1], 'the document');
        await fresh();
        await o.settled();
        eq([await o.docs(A), await b.ev(`__allmylifeUndo.pics.shown()[${q(A)}].photos.length`)], [[...was, 'P8'], 1], 'after a start');
      },
    };
    const bad = [];
    for (const [name, fn] of Object.entries(PARTS).filter(([n]) => new RegExp(process.env.ALLMYLIFE_PART || '').test(n))) {
      const at = Date.now();
      await Promise.race([fn(), sleep(75000).then(() => { throw new Error('it stopped answering'); })]).catch((err) => bad.push(`${name}: ${err.message}`));
      if (process.env.ALLMYLIFE_SAY) console.log(`      ${name}: ${Date.now() - at} ms ${bad.at(-1)?.startsWith(name) ? bad.at(-1).slice(0, 400) : 'ok'}`);
      await b.ev(`(window.held && (window.holding = null, window.held.splice(0).forEach((f) => f())), window.realFetch && (window.fetch = window.realFetch, window.realFetch = null), 1)`);
      await b.waitFor('!__allmylifeUndo.lib.state().busy', 10000).catch(() => {});
      await b.ev(`(LLPhotos.close(), document.querySelector('#popover').hidden || document.querySelector('#popover [data-close]').click(), document.querySelector('#toast').hidden = true, 1)`);
      if (await b.ev(`!document.querySelector('#modal').hidden`)) await fresh();
    }
    expect(!bad.length, `${bad.length} failed:\n      ${bad.join('\n      ')}`);
  }, { errors: true });
}

// What the audit of 26 Dec 2026 found: uploads, Undo and deleting that cross with something else, and what a form keeps.
async function crossings() {
  const { restoreHere, says, zipOf } = require('./library-restore.cjs');
  await onMemories('doccross', async (o) => {
    const { b } = o;
    const { jpeg } = require('./optimize-library.cjs');
    const { jpgWithTime } = require('./photos.cjs');
    const FILES = { ...Object.fromEntries(['D1', 'D2', 'D3', 'D4', 'D5'].map((n) => [`${n}.pdf`, pdf(n)])), ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [`Pic${n}.jpg`, jpeg(80 + n)])), 'Dated.jpg': jpgWithTime('2015:03:04 10:20:30', jpeg(95)), 'Broken.jpg': Buffer.from('no picture') };
    await o.files(FILES);
    await others(b);
    // 13 games that were played, then completed, with no dates.
    await b.ev(`__allmylifeUndo.change((d) => {
      const solo = (id, t, more) => d.events.push({ id, title: t.title, start: '', layerId: 'l_hobby', solo: true, titles: [t.id], notes: '', links: [], people: [], tags: [], related: [], photos: [], ...more });
      const game = (id, title) => { const t = { id, kind: 'game', title, year: '2015', ids: {}, byHand: true }; d.titles.push(t); return t; };
      for (let i = 0; i < 13; i++) { const t = game('gx' + i, 'Quiet Fields ' + i); solo('gx' + i + 'a', t, { status: 'playing' }); solo('gx' + i + 'b', t, { status: 'completed' }); }
    }, 'Games')`);
    const free = await b.ev(`__allmylifeUndo.live().events.filter((e) => e.start && !e.docs && !e.solo && !e.source && !(e.photos || []).length && !(e.items || []).length).map((e) => e.id)`);
    const next = () => free.shift(); // a memory with nothing in it, for each part
    const add = (names, ev) => b.ev(`__allmylifeUndo.docs.add(${q([].concat(names))}.map((n) => __files[n]), ${q(ev)}).then((r) => r.ids)`);
    const change = (label, ops) => b.ev(`__allmylifeUndo.lib.change(${q(label)}, ${q(ops)})`);
    const photos = async (names, ev) => {
      const ids = await add(names, ev);
      await b.ev(`__allmylifeUndo.docs.moveToPhotos(${q(ids)}).then(() => 1)`);
      await o.settled();
      return ids;
    };
    const UP = '/added\\?(side|name)/';
    const STAGE = '/library\\/stage/';
    const waits = () => o.until('window.held.length > 0', 'nothing was asked');
    const shut = () => o.press('#popover [data-close]');
    const many = () => b.ev('__allmylifeUndo.live().events.length');
    const quiet = () => o.until('!__allmylifeUndo.lib.state().busy && __allmylifeUndo.pics.state().staging === 0', 'it does not end', 15000);
    const pics = async (id) => (await b.ev(`__allmylifeUndo.pics.shown()[${q(id)}]`)).photos.length;
    const type = (sel, text) => b.ev(`(() => { const i = document.querySelector(${q(sel)}); i.focus(); i.value = ${q(text)}; i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    const item = (id) => b.ev(`__allmylifeUndo.lib.item(${q(id)})`);
    // Delete in the memory's form, the box ticked, while the library's answer waits.
    const deleteAlso = async (id) => {
      await o.edit(id);
      await o.press('#popover [data-del]');
      await o.until(`!document.querySelector('#modal').hidden && document.querySelector('#modal [data-also]')`, 'it did not ask');
      await o.press('#modal [data-also]');
      await o.press('#modal [data-yes]');
    };

    const PARTS = {
      'Also delete, and a document put into another memory meanwhile': async () => {
        const [A, B] = [next(), next()];
        const [d1, d2] = await add(['D1.pdf', 'D2.pdf'], A);
        await o.settled();
        await o.hold(STAGE);
        await deleteAlso(A);
        await waits();
        await b.ev(`__allmylifeUndo.docs.attach(${q(B)}, [${q(d1)}])`);
        await o.free();
        await quiet();
        await o.says(/Deleted “.*” and its 1 document/);
        await o.sound('after deleting');
        eq([await o.live(A), await o.docs(B), !!o.db().items[d1].deleted_at, !!o.db().items[d2].deleted_at], [null, ['D1'], false, true], 'the one another memory has stays');
      },
      'Also delete, and a folder still being saved': async () => {
        const A = next();
        const [d3] = await add('D3.pdf', A);
        await o.settled();
        await o.hold(STAGE);
        await b.ev(`(LLPhotos.docs.newFolder({ name: 'Kept', ids: [${q(d3)}] }), 1)`);
        await waits();
        await deleteAlso(A);
        await o.free();
        await quiet();
        await o.sound('after deleting');
        eq([await o.live(A), !!o.db().items[d3].deleted_at], [null, false], 'the one in a folder stays');
      },
      'a form opened during Undo and Redo': async () => {
        const [A, B] = [next(), next()];
        const [d] = await add('D4.pdf', B);
        await o.settled();
        await change('A note', [['set', d, 'note', 'Later']]);
        for (const [how, step] of [['undo', 'undone'], ['redo', 'redone']]) {
          const text = `Typed while it was ${step}`;
          if (how === 'redo') {
            await change('Another note', [['set', d, 'note', 'Later still']]);
            await D.undoPage(b);
          }
          await o.hold(STAGE);
          await b.ev(`(window.__job = Promise.resolve(__allmylifeUndo.${how}()), 1)`);
          await waits();
          await o.edit(A);
          await type('#popover textarea[name="notes"]', text);
          await o.free();
          await b.ev('__job.then(() => 1)');
          await o.says(`/Nothing was ${step}, because a form is open/`);
          await o.done();
          await o.sound(how);
          eq([(await o.live(A)).notes, D.savedFile(o.dir).events.find((e) => e.id === A).notes], [text, text], `what was typed during ${how}`);
        }
        // A card is about the memory as it was: it closes, so that its Edit can't write there.
        await change('A third note', [['set', d, 'note', 'Last']]);
        await o.hold(STAGE);
        await b.ev('(window.__job = Promise.resolve(__allmylifeUndo.undo()), 1)');
        await waits();
        await b.ev(`(__allmylifeUndo.card(${q(A)}), 1)`);
        await o.free();
        await b.ev('__job.then(() => 1)');
        eq([(await item(d)).note, await b.ev(`document.querySelector('#popover').hidden`)], ['Later', true], 'a card open during Undo');
      },
      'a document that waits for a memory deleted meanwhile': async () => {
        const [A, B] = [next(), next()];
        const id = await b.ev(`__allmylifeUndo.docs.addOne(__files['Pic9.jpg']).then((x) => x.id)`); // copied, in no memory yet
        await o.hold(STAGE);
        await b.ev(`(window.__job = __allmylifeUndo.docs.add([__files['D5.pdf']], ${q(B)}), 1)`); // the save it waits behind
        await waits();
        eq(await b.ev(`__allmylifeUndo.docs.attach(${q(A)}, [${q(id)}])`), 1, 'attached');
        await b.ev(`__allmylifeUndo.change((x) => { x.events = x.events.filter((e) => e.id !== ${q(A)}); }, 'Delete it')`);
        await o.free();
        await quiet();
        while (!(await o.live(A))) await D.undoPage(b);
        eq(await b.ev(`__allmylifeUndo.docs.attach(${q(A)}, [${q(id)}])`), 1, 'added again after Undo');
        await o.sound('added again');
        eq((await o.docs(A)).length, 1, 'it is there');
      },
      'a scan put into a post': async () => {
        const B = next();
        await add('Pic1.jpg', B);
        await o.settled();
        await b.ev(`(__allmylifeUndo.edit('fbday', { post: 'p1' }), 1)`);
        await o.until(`document.querySelector('#popover [data-file]')`, 'the post’s form did not open');
        await o.give('Pic1.jpg', '#popover [data-file]');
        await o.says(/Couldn’t add “Pic1\.jpg”: it is in your Documents already, and a post holds only photos and videos/);
        await shut();
        await o.settled();
        const day = await o.live('fbday');
        eq([day.posts.length, day.docs || [], await many()], [2, [], await many()], 'the day of the post');
      },
      'uploads that all fail, for a new memory': async () => {
        const n = await many();
        await o.add();
        // (Its facts are read before anything is sent: the form is closed by then.)
        await o.hold('/library\\/added$/');
        await o.give('Pic2.jpg', '#popover [data-file]');
        await waits();
        await shut();
        await b.ev(`(window.holding = { re: /library.added/, fail: 'now' }, window.held.splice(0).forEach((f) => f()), 1)`);
        await o.says(/Couldn’t add “Pic2\.jpg”/);
        await sleep(300);
        eq(await many(), n, 'no memory for nothing');
      },
      'a cover chosen in the library while another is uploaded': async () => {
        const A = next();
        const [p3, p4] = await photos(['Pic3.jpg', 'Pic4.jpg'], A);
        await b.ev(`(__allmylifeUndo.card(${q(A)}), 1)`);
        await o.press('#popover [data-cover-pick]');
        await o.hold(UP);
        await o.give('Pic5.jpg', '#popover [data-cover-file]');
        await waits();
        await shut();
        await o.show({ side: 'photo' });
        await b.ev(`(__allmylifePhotos.pick([${q(p4)}]), __allmylifePhotos.act('cover'), 1)`);
        const face = () => b.ev(`__allmylifeUndo.picsOf(${q(A)}).face`);
        eq([await face(), p3 !== p4], [p4, true], 'the one chosen');
        await o.free();
        await o.until(`__allmylifeUndo.picsOf(${q(A)}).photos.length === 3`, 'the upload did not come');
        await quiet();
        eq(await face(), p4, 'the one chosen stays');
        // A cover that changes while the form is open stays, too: the upload brings a picture the memory has.
        await b.ev('(LLPhotos.close(), 1)');
        await b.ev(`(__allmylifeUndo.card(${q(A)}), 1)`);
        await o.press('#popover [data-cover-pick]');
        await o.hold(UP);
        await o.give('Pic3.jpg', '#popover [data-cover-file]');
        await waits();
        await o.edit(A);
        await o.free();
        await o.until(`__allmylifeUndo.picsOf(${q(A)}).face === ${q(p3)}`, 'the cover did not change');
        await type('#popover textarea[name="notes"]', 'And some words');
        await o.done();
        await o.sound('after the form');
        eq([await face(), (await o.live(A)).notes], [p3, 'And some words'], 'the cover after saving the form');
      },
      'the date of a scan, cleared': async () => {
        const A = next();
        await o.edit(A);
        await o.give('Dated.jpg', '#popover [data-file]');
        await o.until(`document.querySelectorAll('#popover [data-photos] .ph[data-id]').length === 1`, 'the photo is not there');
        await o.done();
        await o.settled();
        const [id] = (await b.ev(`__allmylifeUndo.picsOf(${q(A)})`)).photos;
        await b.ev(`__allmylifeUndo.docs.moveToDocs([${q(id)}]).then(() => 1)`);
        await b.ev(`__allmylifeUndo.docs.takeOut(${q(A)}, [${q(id)}])`);
        await o.settled();
        await o.show();
        eq((await b.ev(`__allmylifePhotos.doc(${q(id)})`)).t.slice(0, 10), '2015-03-04', 'its date');
        await b.ev(`(__allmylifePhotos.pick([${q(id)}]), __allmylifePhotos.act('date'), 1)`);
        await o.press('[data-clear-date]');
        await o.says(/Cleared the date of 1 document/);
        eq([(await item(id)).time.slice(0, 10), (await b.ev(`__allmylifePhotos.doc(${q(id)})`)).t], ['2015-03-04', null], 'after clearing it');
        await b.ev('(LLPhotos.close(), 1)');
      },
      'emptying Recently deleted, and half an answer': async () => {
        const [id] = await add('Pic6.jpg', next());
        await change('Delete it', [['set', id, 'deleted_at', '2026-12-01T00:00:00.000Z']]);
        await b.ev(`(() => { const real = window.fetch; window.fetch = (u, x) => (/library\\/empty/.test(String(u)) ? ((window.fetch = real), real(u, x).then(() => new Response('{"removed":["a', { status: 200 }))) : real(u, x)); window.__job = LLPhotos.docs.empty(); return 1; })()`);
        await o.until(`document.querySelector('#modal [data-yes]')`, 'it did not ask');
        await o.press('#modal [data-yes]');
        await b.ev('__job.then(() => 1)');
        await o.says(/isn’t sure what was deleted/);
      },
      'a restore that was taken back': async () => {
        const name = 'allmylife-replaced-test-1a2b3c4d.json';
        await b.ev(`(() => { const real = window.fetch; window.__calm = () => { window.fetch = real; }; window.fetch = async (u, x) => { const r = await real(u, x); if (!/api\\/library(\\?|$)/.test(String(u)) || r.status !== 200) return r; const h = new Headers(r.headers); h.set('X-AllMyLife-Replaced', ${q(name)}); return new Response(await r.arrayBuffer(), { status: 200, headers: h }); }; return 1; })()`);
        const said = () => b.ev(`document.querySelector('#modal').hidden ? '' : document.querySelector('#modalCard').textContent`);
        await b.ev('__allmylifeUndo.lib.load(false).then(() => 1)');
        await o.until(`!document.querySelector('#modal').hidden`, 'nothing says that a spare copy was kept');
        expect(/couldn’t be restored/.test(await said()) && (await said()).includes(name), `it says: ${await said()}`);
        await o.press('#modal .btn.primary');
        await b.ev('__allmylifeUndo.lib.load(false).then(() => 1)');
        await sleep(1300);
        eq(await said(), '', 'said a second time');
        await b.ev('(__calm(), 1)');
      },
      'a place with the name of another': async () => {
        const [A, B] = [next(), next()];
        const ids = await photos(['Pic7.jpg', 'Pic8.jpg'], A);
        const at = (id, lat, lon) => [['set', id, 'place', 'Newport'], ['set', id, 'lat', lat], ['set', id, 'lon', lon]];
        await change('Places', [...at(ids[0], 51.58, -2.99), ...at(ids[1], 41.49, -71.31)]);
        await o.show({ side: 'photo' });
        await b.ev(`(__allmylifePhotos.pick(${q(ids)}), __allmylifePhotos.act('tags'), 1)`);
        await o.until(`document.querySelector('#pwTag')`, 'the panel did not open');
        const says1 = async () => {
          await type('#pwTag', 'Newport');
          return b.ev(`[...document.querySelectorAll('.pw-hits [data-hit]')].filter((x) => x.querySelector('span').textContent === 'Newport').map((x) => (x.querySelector('small') || { textContent: '' }).textContent)`);
        };
        await b.ev('__allmylifePhotos.map ? __allmylifePhotos.map() : 1');
        await o.until(`[...document.querySelectorAll('.pw-hits small')].length || 1`, 'the panel');
        let two = [];
        for (let i = 0; i < 40 && !two.some((x) => /United/.test(x)); i++) { two = await says1(); await sleep(150); }
        eq(two.sort(), ['United Kingdom · 2 have a place now', 'United States of America · 2 have a place now'], 'two places of one name');
        // Each is chosen for what it is.
        await b.ev(`([...document.querySelectorAll('.pw-hits [data-hit]')].find((x) => /United States/.test(x.textContent)).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })), [...document.querySelectorAll('.pw-hits [data-hit]')].find((x) => /United States/.test(x.textContent)).click(), 1)`);
        let lats;
        for (let i = 0; i < 40 && String(lats) !== '41.49,41.49'; i++) { await o.settled(); lats = [(await item(ids[0])).lat, (await item(ids[1])).lat]; await sleep(100); }
        eq(lats, [41.49, 41.49], 'the one that was chosen');
        await change('One place', [...at(ids[0], 51.58, -2.99), ...at(ids[1], 51.58, -2.99)]);
        eq(await says1(), ['already on all'], 'one place');
        await b.ev('(LLPhotos.close(), 1)');
        void B;
      },
      'More in your Entertainment Library': async () => {
        await type('#search', 'playing');
        await o.until(`document.querySelector('#searchResults [data-lib-find]')`, 'no More');
        eq(await o.text('#searchResults [data-lib-find]'), 'Show all in your Entertainment Library', 'the others');
        await o.press('#searchResults [data-lib-find]');
        await o.until(`document.querySelectorAll('#libPanel .lib-item').length === 13`, 'the library does not show them all');
        await b.key('Escape');
        await b.key('Escape');
      },
      'the menu of the + during the tour': async () => {
        await b.ev('(__allmylifeTour.start(), 1)');
        await o.until(`__allmylifeTour.step === 'add'`, 'the tour did not start');
        await sleep(400);
        await b.click('#addBtn');
        await o.until(`__allmylifeTour.step === 'title' && document.querySelector('#popover [data-extra="photos"]:not([hidden]) [data-add], #popover [data-reveal="photos"]')`, 'no form');
        await sleep(400);
        const open = async () => {
          await b.click('#popover [data-extra="photos"]:not([hidden]) [data-add], #popover [data-reveal="photos"]');
          eq((await o.menu()).length, 2, 'the menu');
        };
        await open();
        await b.key('Escape');
        eq([(await o.menu()).length, await o.seen('#popover form')], [0, true], 'Esc closes the menu only');
        await open();
        await b.click('#ctxMenu button:nth-of-type(2)');
        await o.until(`!document.querySelector('#modal').hidden && document.querySelector('#modalCard [data-pl-grid]')`, 'the library to choose from did not open');
        await b.key('Escape');
        await b.ev('(__allmylifeTour.stop(), 1)');
        await shut();
      },
      'Start over, and an upload for the timeline before': async () => {
        const erase = async () => {
          await o.press('#menu [data-act="settings"]');
          await o.press('#modal [data-erase]');
          await o.until(`document.querySelector('#modal [data-backup]')`, 'Start over');
          await b.ev(`(document.querySelector('#modal [data-backup]').click(), document.querySelector('#modal [data-yes]').click(), 1)`);
          await o.until(`document.querySelector('#modal').hidden && !__allmylifeUndo.live().events.some((e) => e.solo)`, 'it is not empty', 15000);
        };
        for (const [file, sel] of [['Pic2.jpg', '[data-file]'], ['D1.pdf', '[data-docs-file]']]) {
          await o.add();
          await o.hold(UP);
          await o.give(file, `#popover ${sel}`);
          await waits();
          await shut();
          await erase();
          const n = await many();
          await o.free();
          await o.says(/wasn’t added\. You started over meanwhile\. Try again\./);
          await quiet();
          eq(await many(), n, `${file}: nothing in the empty timeline`);
          await D.undoPage(b);
          await quiet();
        }
      },
      // A backup without a library only takes the timeline's place: undone, redone, or restored in another window.
      'another timeline in the place of this one, and photos for the one before': async () => {
        const A = next();
        await b.ev(`__allmylifeUndo.change((d) => { d.events.find((e) => e.id === ${q(A)}).notes = 'Before'; }, 'A note')`);
        await o.settled();
        const { libraryId, libCommits, keptPhotos, ...bare } = D.savedFile(o.dir);
        const zip = zipOf([['allmylife.json', JSON.stringify({ ...bare, title: 'Bare', events: bare.events.map((e) => (e.id === A ? { ...e, notes: 'Bare' } : e)) })]]);
        const notes = async () => (await o.live(A)).notes;
        const during = async (what, fn, now, refused = true) => {
          await o.edit(A);
          await o.hold(UP);
          await o.give('Pic7.jpg', '#popover [data-file]');
          await waits();
          await shut();
          await fn();
          eq(await notes(), now, `${what}: the timeline`);
          const n = await pics(A);
          await o.free();
          if (refused) await o.says(/“Pic7\.jpg” wasn’t added\. Your timeline was replaced meanwhile\. Try again\./);
          else await o.until(`__allmylifeUndo.pics.shown()[${q(A)}].photos.length === ${n + 1}`, `${what}: the photo wasn’t added`);
          await quiet();
          await o.sound(what);
          eq([await notes(), await pics(A)], [now, refused ? n : n + 1], `${what}: after the upload`);
          await b.ev(`(document.querySelector('#toast').hidden = true, 1)`);
        };
        await b.ev(`__allmylifeUndo.change((d) => { d.events.find((e) => e.id === ${q(A)}).notes = 'Small'; }, 'A small change')`);
        await during('an ordinary Undo', () => D.undoPage(b), 'Before', false);
        await restoreHere(b, zip);
        await says(b, /Backup restored/);
        await quiet();
        await during('the restore undone', () => D.undoPage(b), 'Before');
        await during('…and redone', () => D.redoPage(b), 'Bare');
        await D.undoPage(b);
        await o.settled();
        await during('in another window', async () => {
          const w = await require('./browser.cjs').open({ port: b.port, dataDir: o.dir, attach: true });
          try {
            await w.waitFor('window.__allmylifeUndo && __allmylifeUndo.lib.state().loaded', 20000);
            await restoreHere(w, zip);
            await says(w, /Backup restored/);
            await w.ev('__allmylifeUndo.save()');
          } finally {
            await w.close();
          }
          await b.ev(`(document.dispatchEvent(new Event('visibilitychange')), 1)`);
          await o.until(`__allmylifeUndo.live().events.find((e) => e.id === ${q(A)}).notes === 'Bare'`, 'this window didn’t follow', 15000);
        }, 'Bare');
      },
      // The last one: the timeline is another one after it.
      'a backup restored, and photos for the timeline before': async () => {
        const A = next();
        await photos(['Pic6.jpg'], A);
        const zip = (await D.request(b.port, 'GET', '/api/backup.zip')).buf;
        const was = [await many(), await pics(A)];
        for (const [what, open, sel] of [
          ['a memory’s form', () => o.edit(A), '[data-file]'],
          ['a new memory', () => o.add(), '[data-file]'],
          ['a card’s photo', () => b.ev(`(__allmylifeUndo.card(${q(A)}), document.querySelector('#popover [data-cover-pick]').click(), 1)`), '[data-cover-file]'],
        ]) {
          await open();
          await o.hold(UP);
          await o.give('Pic2.jpg', `#popover ${sel}`);
          await waits();
          await shut();
          await restoreHere(b, zip);
          await says(b, /Backup restored/);
          await o.free();
          await o.says(/“Pic2\.jpg” wasn’t added\. A backup was restored meanwhile\. Try again\./);
          await quiet();
          await o.until('__allmylifeUndo.lib.state().loaded', 'the library', 15000);
          eq([await many(), await pics(A)], was, `${what}: the restored timeline`);
        }
      },
    };
    const bad = [];
    for (const [name, fn] of Object.entries(PARTS).filter(([n]) => new RegExp(process.env.ALLMYLIFE_PART || '').test(n))) {
      const at = Date.now();
      await Promise.race([fn(), sleep(75000).then(() => { throw new Error('it stopped answering'); })]).catch((err) => bad.push(`${name}: ${err.message}`));
      if (process.env.ALLMYLIFE_SAY) console.log(`      ${name}: ${Date.now() - at} ms ${bad.at(-1)?.startsWith(name) ? bad.at(-1).slice(0, 400) : 'ok'}`);
      await b.ev(`(window.held && (window.holding = null, window.held.splice(0).forEach((f) => f())), __allmylifeTour.step && __allmylifeTour.stop(), 1)`);
      await b.waitFor('!__allmylifeUndo.lib.state().busy', 10000).catch(() => {});
      await b.ev(`(LLPhotos.close(), document.querySelector('#modal').hidden || (document.querySelector('#modal [data-close]') || { click() {} }).click(), document.querySelector('#popover').hidden || document.querySelector('#popover [data-close]').click(), document.querySelector('#toast').hidden = true, 1)`);
    }
    expect(!bad.length, `${bad.length} failed:\n      ${bad.join('\n      ')}`);
  }, { errors: true });
}

// The three cards: a memory's, a movie's, an imported day's.
async function cards() {
  await onMemories('docsheet', async (o) => {
    const { b } = o;
    await others(b);
    const evs = await b.ev(`__allmylifeUndo.live().events.filter((e) => e.start && !e.solo && !e.source && !(e.photos || []).length && !(e.items || []).length).map((e) => ({ id: e.id, notes: !!e.notes }))`);
    const noted = evs.find((e) => e.notes).id;
    const bare = evs.find((e) => !e.notes).id;
    const [rental, budget, speech] = ['Rental', 'Moving', 'Speech'].map(o.id);
    const attach = (ev, ids) => b.ev(`__allmylifeUndo.docs.attach(${q(ev)}, ${q(ids)})`);
    const card = async (id) => {
      await b.ev(`(__allmylifeUndo.card(${q(id)}), 1)`);
      await sleep(250);
    };
    const lines = (sel) => b.ev(`[...document.querySelectorAll('${sel} li:not([hidden]) [data-doc-open]')].map((x) => x.querySelector('b').textContent)`);

    // Only documents: no cover, nothing where a photo would be; the peek counts them, the details list them.
    await attach(bare, [rental]);
    await card(bare);
    eq([await o.text('#popover .peek-count'), await lines('#popover .card-docs'), await b.ev(`document.querySelectorAll('#popover .hero-photo, #popover .card-photos, #popover .peek-thumbs').length`)], ['1 document', ['Rental contract, Rua das Flores'], 0], 'only documents');
    await attach(noted, [budget, speech]);
    await card(noted);
    eq([await o.text('#popover .peek-count'), await b.ev(`document.querySelector('#popover .peek-count').parentElement.classList.contains('peek-text')`)], ['2 documents', true], 'with a note, at the end of its line');
    // A click opens it in the library, on its Documents side.
    await b.click('#popover [data-peek-more]');
    await sleep(600);
    await b.click(`#popover [data-doc-open="${speech}"]`);
    await o.until(`__allmylifePhotos.state().open && __allmylifePhotos.state().docs && __allmylifePhotos.state().doc.id === ${q(speech)}`, 'the click did not open it');
    eq(await b.ev(`document.querySelector('#popover').hidden`), true, 'the card closed');
    await b.ev('(LLPhotos.close(), 1)');
    // One in Recently deleted isn't shown; restored, it is again.
    await b.ev(`__allmylifeUndo.lib.change('Delete it', ${q([['set', budget, 'deleted_at', '2026-12-01T00:00:00.000Z']])})`);
    await card(noted);
    eq([await o.text('#popover .peek-count'), await lines('#popover .card-docs')], ['1 document', ['Speech for Grandma’s 80th']], 'one deleted');
    await D.undoPage(b);
    await card(noted);
    eq((await lines('#popover .card-docs')).length, 2, 'and back');

    // A movie's card and a day's page, which follows a change while it is open.
    await attach('s_far', [rental]);
    await card('s_far');
    eq([await o.text('#popover [data-docs-down]'), await lines('#popover .card-docs')], ['1 document', ['Rental contract, Rua das Flores']], 'a movie’s card');
    await o.press('#popover [data-close]');
    // The same in its Entertainment Library details, which follow a change; a click opens it.
    await b.ev(`(document.querySelector('#libraryBtn').click(), 1)`);
    await o.until(`document.querySelector('[data-lib-item="t:far"]')`, 'the Entertainment Library');
    await o.press('[data-lib-item="t:far"]');
    eq(await lines('.lib-side .lib-docs'), ['Rental contract, Rua das Flores'], 'its details');
    await b.ev(`__allmylifeUndo.lib.change('Rename it', ${q([['set', rental, 'name', 'The lease']])})`);
    await o.until(`/The lease/.test((document.querySelector('.lib-side .lib-docs') || {}).textContent)`, 'its details do not follow a new name');
    await b.key('z', { ctrl: true });
    await o.until(`/Rua das Flores/.test((document.querySelector('.lib-side .lib-docs') || {}).textContent)`, 'its details do not follow Undo');
    await b.click('.lib-side .lib-docs [data-doc-open]');
    await o.until(`__allmylifePhotos.state().open && (__allmylifePhotos.state().doc || {}).id === ${q(rental)}`, 'a click in the details did not open the document');
    await b.ev('(LLPhotos.close(), 1)');
    if (await b.ev(`!document.querySelector('#libPanel').hidden`)) await o.press('#libPanel [data-lib-close]');
    await attach('fbday', [rental]);
    await card('fbday');
    eq(await lines('.ds-docs'), ['Rental contract, Rua das Flores'], 'a day');
    await b.ev(`__allmylifeUndo.lib.change('Rename it', ${q([['set', rental, 'name', 'The flat’s contract']])})`);
    await o.until(`/The flat’s contract/.test((document.querySelector('.ds-docs') || {}).textContent)`, 'the day does not follow a new name');
    // Many: six, and a button for the others.
    const all = o.db().items;
    await attach('fbday', Object.keys(all));
    await o.until(`document.querySelectorAll('.ds-docs [data-doc-open]').length === 10`, 'they are not all there');
    eq((await lines('.ds-docs')).length, 6, 'the first ones');
    eq(await o.text('.ds-docs [data-docs-all]'), 'Show all 10 documents', 'the button');
    await b.click('.ds-docs [data-docs-all]');
    eq((await lines('.ds-docs')).length, 10, 'all');
  });
}

// The timeline's search, and files dropped on the timeline.
async function search() {
  await onMemories('docsearch', async (o) => {
    const { b } = o;
    const type = async (t) => {
      await b.ev(`(() => { const i = document.querySelector('#search'); i.focus(); i.value = ${q(t)}; i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
      await sleep(80);
    };
    const found = () => b.ev(`[...document.querySelectorAll('#searchResults [data-doc-go]')].map((x) => x.querySelector('b').textContent)`);
    // In no memory: only its own section has it.
    await type('rua das');
    eq([await found(), await b.ev(`document.querySelectorAll('#searchResults [data-id]').length`), /Documents/.test(await o.text('#searchResults')), /Nothing found/.test(await o.text('#searchResults'))], [['Rental contract, Rua das Flores'], 0, true, false], 'in no memory');
    await b.key('Enter');
    await o.until(`__allmylifePhotos.state().open && __allmylifePhotos.state().doc.id === ${q(o.id('Rental'))}`, 'Enter did not open it');
    eq(await b.ev(`[document.querySelector('#srDock').hidden, document.querySelectorAll('#searchResults [data-doc-go][aria-current]').length]`), [false, 1], 'the results stay beside it');
    await b.click('#srClose');
    eq(await b.ev(`document.querySelector('#search').value`), '', 'the search is over');
    await b.ev('(LLPhotos.close(), 1)');
    // In one: the memory lights up too. By its note as well; names come before notes. Deleted: not found.
    const ev = await b.ev(`__allmylifeUndo.live().events.find((e) => e.start && !e.solo).id`);
    await b.ev(`__allmylifeUndo.docs.attach(${q(ev)}, [${q(o.id('Rental'))}])`);
    await b.ev(`__allmylifeUndo.lib.change('A note', ${q([['set', o.id('Speech'), 'note', 'Beside the contract']])})`);
    await type('contract');
    eq([await found(), await b.ev(`document.querySelectorAll('#searchResults [data-id="${ev}"]').length`)], [['First job contract', 'Rental contract, Rua das Flores', 'Speech for Grandma’s 80th'], 1], 'in one');
    await b.ev(`__allmylifeUndo.lib.change('Delete it', ${q([['set', o.id('First job'), 'deleted_at', '2026-12-01T00:00:00.000Z']])})`);
    await type('contrac');
    eq((await found()).length, 2, 'one deleted');
    // More than four: the others are looked for in the window.
    await type('letter paper');
    eq(await b.ev(`document.querySelectorAll('#searchResults [data-doc-go]').length`), 4, 'at most four');
    eq(await o.text('#searchResults [data-doc-find]'), 'Show all in your documents', 'the others');
    await b.ev(`(document.querySelector('#searchResults [data-doc-find]').scrollIntoView({ block: 'nearest' }), 1)`); // (the list scrolls)
    await b.click('#searchResults [data-doc-find]');
    await o.until(`__allmylifePhotos.state().docs && __allmylifePhotos.state().shown.length === 15 && document.querySelector('[data-pw-q]').value === 'letter paper'`, 'the same search in the window');
    await b.ev('(LLPhotos.close(), 1)');
    // By a piece of a word, too: what is counted here is there.
    await type('etter pap');
    eq(await o.text('#searchResults [data-doc-find]'), 'Show all in your documents', 'a piece of a word');
    await b.ev(`(document.querySelector('#searchResults [data-doc-find]').click(), 1)`);
    await o.until(`__allmylifePhotos.state().docs && document.querySelector('[data-pw-q]').value === 'etter pap'`, 'the window');
    eq(await b.ev('__allmylifePhotos.state().shown.length'), 15, 'a piece of a word in the window');
    await b.ev('(LLPhotos.close(), 1)');
    await type('zzz nothing');
    expect(/Nothing found/.test(await o.text('#searchResults')), 'nothing found isn’t said');
    await b.key('Escape');

    // Dropped on the timeline, where there is no import (a browser): what they are and where they can go.
    const { jpeg } = require('./optimize-library.cjs');
    await o.files({ 'A.pdf': pdf('A'), 'B.pdf': pdf('B'), 'P.jpg': jpeg(51) });
    await b.ev(`(document.querySelector('#popover').hidden || document.querySelector('#popover [data-close]').click(), 1)`);
    await o.drop(['A.pdf'], '#lanesWrap');
    await o.says(/“A\.pdf” wasn’t added\. Open a memory, choose Edit, and drop it there\./);
    await o.drop(['A.pdf', 'P.jpg', 'B.pdf'], '#lanesWrap');
    await o.until(`/2 documents weren’t added\. They can go in a memory/.test(document.querySelector('#modal .ph-import').innerText)`, 'the photos’ box doesn’t say it');
  }, { more: (root) => {
    for (let i = 1; i <= 15; i++) fs.writeFileSync(path.join(root, `Letter paper ${i}.pdf`), pdf(`Letter ${i}`));
  } });
}

// What Settings, Help and the messages say. The server's answers to the cards are made up here: tests/library-keep.cjs and
// tests/documents-keep.cjs check that it really sends them.
async function words() {
  const fake = (b, job, documents = 12) => b.ev(`(() => {
    const s = { state: 'on', desktop: true, move: null, old: null, check: null, optimize: { photos: 0, on: null }, job: ${q(job)},
      folder: { state: 'ok', dir: 'D:\\\\Pictures', files: 255, videos: 3, documents: ${documents}, bytes: 5e9, deleted: 0, free: 9e10, cloud: null },
      mirror: { id: 'm', dir: 'E:\\\\Backup', there: true, at: '2026-12-01T10:00:00.000Z', failed: 0, changed: 0, last: null, since: 0, missing: { files: 0, bytes: 0, lost: 0, full: 0, jpegs: 0 }, comparing: false } };
    LLLibImport.keep.status = async () => ({ ...s, at: Date.now() });
    LLLibImport.keep.seen = async () => ({ ...s, at: Date.now() });
    return 1; })()`);
  await onMemories('docwords', async (o) => {
    const { b } = o;
    const shut = async () => {
      if (await b.ev(`!document.querySelector('#modal').hidden`)) await b.key('Escape');
      await o.until(`document.querySelector('#modal').hidden`, 'the window stays open');
    };
    const cards = async (job, documents) => {
      await shut();
      await fake(b, job, documents);
      await b.ev(`(document.querySelector('#menu [data-act="settings"]').click(), document.querySelector('[data-set-tab="safe"]').click(), 1)`);
      await o.until(`/255|240|252/.test((document.querySelector('[data-keep="folder"]') || {}).innerText)`, 'no cards');
      await b.ev(`(document.querySelector('[data-backup-holds]').closest('details').open = true, 1)`); // what the file holds is under Details
      await sleep(300);
      return b.ev(`document.querySelector('[data-set-pane="safe"]').innerText.replace(/\\s+/g, ' ')`);
    };
    const has = (text, re, what) => expect(re.test(text), `${what}: “${text}”`);
    const done = (kind, result, n) => ({ n, kind, phase: 'done', why: null, done: 1, total: 1, dir: 'D:\\Pictures', result });
    let t = await cards(null);
    has(t, /240 photos, 3 videos and 12 documents, 4\.7 GB/, 'the folder');
    has(t, /Not in the file: the 240 photos, 3 videos and 12 documents in your Photos and Videos folder/, 'the backup file');
    has(t, /what you delete here stays in the backup.*“\(older copy\)”/, 'the backup of the folder');
    t = await cards(done('bring', { lacking: 0, damaged: 0, older: 2, olderNames: [{ id: 'a', file: 'pv/Lease.docx' }, { id: 'b', file: 'pv/Will.docx' }], another: 1, anotherNames: [{ id: 'c', file: 'pv/Plan.xlsx' }] }, 1));
    has(t, /2 documents came back without your last edits: the backup was made before them/, 'brought back older');
    has(t, /1 document came back in another version than you had/, 'brought back another');
    expect(/Lease\.docx/.test(await b.ev(`document.querySelector('[data-of="olderNames"]').textContent`)), 'which ones isn’t said');
    t = await cards(done('mirror', { failed: 0, changed: 0, another: 1, anotherNames: [{ rel: 'Plan.xlsx' }] }, 2));
    has(t, /1 document was different in the backup, and AllMyLife couldn’t tell which version is older.*“\(another version\)”/, 'another in the backup');
    // Check library, in the window.
    await shut();
    await b.ev(`(LLPhotos.checkLibrary(), 1)`);
    const check = async (result, re, what) => {
      await fake(b, done('check', { checked: 255, first: 0, away: 0, changed: 0, missing: 0, unread: 0, edited: 0, ...result }, 3));
      await o.until(`${re}.test((document.querySelector('.keep-check') || {}).innerText)`, what);
    };
    await check({ edited: 1 }, /1 document was edited in another program[\s\S]*It’s fine[\s\S]*254 files are as stored/, 'one edited meanwhile');
    await check({}, /255 files are as stored/, 'none edited');
    // Without documents nothing speaks of them.
    t = await cards(null, 0);
    has(t, /252 photos and 3 videos/, 'without documents');
    has(t, /photos you delete here stay in the backup/, 'without documents, the backup');
    // (But for the name of that half of the backup, always the same, and the sentence on what the daily copies never hold.)
    expect(!/document/i.test((await b.ev(`document.querySelector('[data-keep-cards]').innerText`)).replace(/Photos, videos and documents|without the photo, video and document files/g, '')), `the cards speak of documents that aren’t there: ${await b.ev(`document.querySelector('[data-keep-cards]').innerText`)}`);
    await shut();
    await b.ev(`(document.querySelector('#menu [data-act="help"]').click(), 1)`);
    await b.ev(`([...document.querySelectorAll('#modal [role="tab"]')].find((x) => x.textContent === 'Importing').click(), 1)`);
    has(await o.text('#modal'), /A document for one memory.*A scan among your photos\?.*Move to Documents.*Move to Photos/, 'Help');
    eq(await o.text('#menu [data-act="import-photos"]'), 'Photos, videos and documents…', 'the menu');
  });
}

// The copy made before the library is updated has no room (ALLMYLIFE_TEST_NO_COPY): it is only looked at.
async function noCopy() {
  await onMemories('docnocopy', async (o) => {
    const { b } = o;
    const { DatabaseSync } = require('node:sqlite');
    const { jpeg } = require('./optimize-library.cjs');
    const ev = await b.ev(`__allmylifeUndo.live().events.find((e) => e.start && !e.solo && !(e.photos || []).length).id`);
    await b.ev(`__allmylifeUndo.docs.attach(${q(ev)}, [${q(o.id('Rental'))}])`);
    await o.settled();
    await sleep(500);
    await b.stopServer();
    const db = new DatabaseSync(path.join(o.dir, 'library.db'));
    db.exec("UPDATE meta SET value = '1' WHERE key = 'schema'"); // as an older AllMyLife left it
    db.close();
    if (!fs.existsSync(path.join(o.dir, 'undo-history.json'))) fs.writeFileSync(path.join(o.dir, 'undo-history.json'), '{"version":2,"past":[],"future":[]}');
    await b.startServer();
    await b.reload();
    await o.until(`window.__allmylifeUndo && __allmylifeUndo.lib.state().state === 'nocopy'`, 'the library is not only looked at');
    await o.until(`/can only be looked at for now.*disk is full.*Free up some space/s.test(document.querySelector('#modal').innerText) && !document.querySelector('#modal').hidden`, 'the start says nothing');
    await o.press('#modal [data-close]');
    // Everything can be looked at.
    await b.ev(`(__allmylifeUndo.card(${q(ev)}), 1)`);
    await sleep(250);
    eq(await o.text('#popover .peek-count'), '1 document', 'the card');
    const before = q(await b.ev('__allmylifeUndo.live().events'));
    const lib = q(o.db().items);
    // A document for a memory: refused, and why; the form stays as it was.
    await o.files({ 'A.pdf': pdf('A'), 'P.jpg': jpeg(51) });
    await o.edit(ev);
    await o.give('A.pdf');
    await o.says(/can only be looked at.*disk is full/);
    eq((await o.names()).length, 1, 'the form');
    await o.done();
    // A change in the window, the same.
    eq(await b.ev(`__allmylifeUndo.lib.change('Rename it', ${q([['set', o.id('Rental'), 'name', 'No']])})`), false, 'a new name');
    await o.says(/can only be looked at.*disk is full/);
    eq([q(await b.ev('__allmylifeUndo.live().events')) === before, q(o.db().items) === lib], [true, true], 'nothing has changed');
    // Settings says it where the folder’s cards are.
    await b.ev(`(document.querySelector('#menu [data-act="settings"]').click(), document.querySelector('[data-set-tab="safe"]').click(), 1)`);
    await o.until(`/can only be looked at for now/.test((document.querySelector('[data-keep="folder"]') || {}).innerText)`, 'Settings says nothing');
  }, { env: { ALLMYLIFE_TEST_NO_COPY: 'undo-history.json' } });
}

async function inTheApp({ shots } = {}) {
  await W.inApp('docmemapp', async (o) => {
    const { b, h } = o;
    const { desktop, hands } = require('./import-drawer.cjs');
    const file = path.join(o.box, 'Letter to keep.pdf');
    fs.writeFileSync(file, pdf('A letter to keep'));
    const until = (x, page = b) => page.waitFor(x, 15000);
    const pick = async (sel, files) => {
      const { root } = await b.cdp('DOM.getDocument', {});
      const { nodeId } = await b.cdp('DOM.querySelector', { nodeId: root.nodeId, selector: sel });
      await b.cdp('DOM.setFileInputFiles', { nodeId, files });
    };
    await b.ev(`(LLPhotos.close(), LLImportDrawer.state().open && document.querySelector('#importDrawer [data-pim="close"]').click(), __allmylifeUndo.lib.load(true).then(() => 1))`);
    const ev = await b.ev(`__allmylifeUndo.live().events.find((e) => e.start && !e.solo && !(e.photos || []).length).id`);
    const names = (page = b) => page.ev(`__allmylifeUndo.docs.of(${q(ev)}).map((d) => d.name)`);
    await b.ev(`(__allmylifeUndo.edit(${q(ev)}), 1)`);
    await pick('#popover [data-docs-file]', [file]);
    await until(`document.querySelectorAll('#popover [data-docs-list] li[data-doc]').length === 1`);
    await b.ev(`(document.querySelector('#popover [type="submit"]').click(), 1)`);
    await until(`__allmylifeUndo.docs.of(${q(ev)}).length === 1 && __allmylifeUndo.pics.state().staging === 0`);
    // The form again: it is there. From the card, its first page is drawn in the library.
    await b.ev(`(__allmylifeUndo.edit(${q(ev)}), 1)`);
    eq(await b.ev(`[...document.querySelectorAll('#popover [data-docs-list] b')].map((x) => x.textContent)`), ['Letter to keep'], 'the form again');
    await b.ev(`(document.querySelector('#popover [data-close]').click(), __allmylifeUndo.card(${q(ev)}), 1)`);
    await h.press('#popover [data-doc-open]');
    await until(`__allmylifePhotos.state().docs && __allmylifePhotos.state().doc.of === 1 && document.querySelector('.pd-box canvas')`);
    await b.ev('(LLPhotos.close(), __allmylifeUndo.undo(), 1)');
    await until(`!__allmylifeUndo.docs.of(${q(ev)}).length`);
    await b.ev('(__allmylifeUndo.redo(), 1)');
    await until(`__allmylifeUndo.docs.of(${q(ev)}).length === 1`);
    await b.ev('__allmylifeUndo.save()');
    // Files for the timeline that are documents: the import opens with them, by their real paths.
    const more = ['New one.pdf', 'New two.pdf', 'Old one.zip'].map((n) => path.join(o.box, n));
    more.forEach((f) => fs.writeFileSync(f, pdf(f)));
    await pick('#photoImportFile', more);
    await until(`LLImportDrawer.state().open && /2 documents/.test(document.querySelector('#importDrawer').innerText)`);
    await until(`/“Old one\\.zip” wasn’t added/.test(document.querySelector('#toast').hidden ? '' : document.querySelector('#toast').textContent)`);
    if (shots) await b.shot(path.join(shots, 'timeline-drop.png'));
    await b.ev(`(document.querySelector('#importDrawer [data-pim="close"]').click(), 1)`);
    // Closed and opened: still there, on the disk and on the page.
    await b.quit();
    const again = await desktop(path.join(__dirname, '..'), { ALLMYLIFE_DATA_DIR: o.dir, ALLMYLIFE_TEST_IMPORT: o.root, ALLMYLIFE_TEST_IMPORT_TO: o.pv, ALLMYLIFE_TEST_HOOKS: '1' });
    try {
      await hands(again).ready();
      await until('__allmylifeUndo.lib.state().loaded', again);
      eq(await names(again), ['Letter to keep'], 'after a restart');
      expect(!again.errors.length, again.errors.join(' | '));
      await again.quit();
    } finally {
      again.kill();
    }
  }, { closed: true });
}

const TESTS = { form, late, faults, crossings, cards, search, words, noCopy, inTheApp };
module.exports = { TESTS, onMemories };
