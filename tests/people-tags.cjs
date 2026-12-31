/*
 * People, and a place, tagged on photos and documents (docs/ARCHITECTURE.md, "People on photos and documents").
 *   npm test -- --only tagkeep   in the library: a change, a crash, an older library raised, a backup put back
 *   npm test -- --only tagundo   in the app: Undo and Redo, a new person, deleting one, a timeline without them
 *   npm test -- --only tagpanel  the panel and the People view with photos: the one box, several at once, names in other
 *                                scripts, long names, many people [--shots <dir>]
 *   npm test -- --only tagdocs   the same with documents, their details, moving sides, late answers [--shots <dir>]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const D = require('./library-db.cjs');

const { expect } = D;
const eq = (got, want, what) => expect(JSON.stringify(got) === JSON.stringify(want), `${what}: ${JSON.stringify(got)} instead of ${JSON.stringify(want)}`);
const SAM = 'psam0001';
const people = (dir, id) => D.readDb(dir).items[id].people;

// ---------- how they are kept ----------
async function kept() {
  const dir = D.seedDir('tagkeep', (d) => d.people.push({ id: SAM, name: 'Sam' }));
  let s = null;
  let n = 0;
  const stage = async (ops, more = {}) => {
    const r = await D.request(s.port, 'POST', '/api/library/stage', { body: JSON.stringify({ id: `t${++n}`, ops, ...more }) });
    return { id: `t${n}`, status: r.status, ...(r.status === 200 ? JSON.parse(r.body) : { error: r.body }) };
  };
  const land = async (id) => {
    const tl = D.savedFile(dir);
    return D.putTimeline(s.port, { ...tl, updatedAt: `after ${id}`, libraryId: D.readDb(dir).meta.libraryId, libCommits: [id] }, tl.updatedAt);
  };
  const { DatabaseSync } = require('node:sqlite');
  const raw = (fn) => {
    const db = new DatabaseSync(path.join(dir, 'library.db'));
    try { return fn(db); } finally { db.close(); }
  };
  try {
    s = await D.startServer(dir);
    // Tagged and taken off, once each; what the page gets, whole and as news.
    const a = await stage([['person', 'pa000001', SAM, true], ['person', 'pa000001', SAM, true], ['person', 'va000001', SAM, true]]);
    expect(a.ok, `tagging a person was refused: ${a.error}`);
    eq(people(dir, 'pa000001'), [], 'before the save');
    const rev = D.readDb(dir).meta.rev;
    eq((await land(a.id)).status, 200, 'the save');
    eq([people(dir, 'pa000001'), people(dir, 'va000001'), people(dir, 'pa000002')], [[SAM], [SAM], []], 'after the save');
    const whole = JSON.parse((await D.request(s.port, 'GET', '/api/library')).body);
    eq(whole.people, [['pa000001', SAM], ['va000001', SAM]], 'the whole library as the page gets it');
    const news = JSON.parse((await D.request(s.port, 'GET', `/api/library?since=${rev}`)).body);
    eq([news.full, news.people.length], [false, 2], 'the news');
    // Undo: exactly what it expects, and refused once someone else changed that photo.
    const back = a.ops.slice().reverse().map(([k, t, f, b, x]) => [k, t, f, x, b]);
    const by = { 'i:pa000001': a.id, 'i:va000001': a.id };
    const other = await stage([['set', 'va000001', 'caption', 'Elsewhere']]);
    await land(other.id);
    eq((await stage(back, { expect: by })).refused, 'changed', 'an Undo after another change');
    const undo = await stage(back.filter((o) => o[1] === 'i:pa000001'), { expect: by });
    expect(undo.ok, `the Undo was refused: ${JSON.stringify(undo)}`);
    await land(undo.id);
    eq(people(dir, 'pa000001'), [], 'after the Undo');
    // What isn't a person's id, or a yes or no, is never kept.
    for (const bad of [['person', 'pa000001', '', true], ['person', 'pa000001', 'a b', true], ['person', 'pa000001', '<b>', true], ['person', 'pa000001', 'x'.repeat(65), true], ['person', 'pa000001', SAM, 1], ['person', 'pa000001', null, true], ['person', 'nobody01', SAM, true]]) {
      expect(!(await stage([bad])).ok, `the library took ${JSON.stringify(bad)}`);
    }
    expect(!(await stage([['person', 'a:pa000001', SAM, false, true]], { expect: {} })).ok, 'an album took a person');

    // They stay on a photo that changes sides, and through Recently deleted.
    for (const ops of [[['person', 'pa000002', SAM, true], ['set', 'pa000002', 'place', 'Sintra, Portugal'], ['set', 'pa000002', 'shelf', 'doc']], [['set', 'pa000002', 'shelf', null]], [['set', 'pa000002', 'deleted_at', '2026-12-24T10:00:00Z']], [['set', 'pa000002', 'deleted_at', null]]]) {
      const x = await stage(ops);
      expect(x.ok, `${JSON.stringify(ops)} was refused: ${x.error}`);
      eq((await land(x.id)).status, 200, `saving ${JSON.stringify(ops)}`);
      const it = D.readDb(dir).items.pa000002;
      eq([it.people, it.place], [[SAM], 'Sintra, Portugal'], `after ${JSON.stringify(ops)}`);
    }

    // A backup, and that backup put back over a library where they were taken off.
    const zip = D.zipFile((await D.request(s.port, 'GET', '/api/backup.zip')).buf, 'library.db');
    const off = await stage([['person', 'pa000002', SAM, false]]);
    await land(off.id);
    const put = await D.request(s.port, 'PUT', '/api/library/restore', { body: zip, headers: { 'Content-Type': 'application/octet-stream' } });
    eq(put.status, 200, 'the backup');
    const { mark, libraryId } = JSON.parse(put.body);
    const tl = D.savedFile(dir);
    eq((await D.putTimeline(s.port, { ...tl, updatedAt: 'restored', libraryId, libRestore: mark, libCommits: [] }, tl.updatedAt)).status, 200, 'its save');
    eq(people(dir, 'pa000002'), [SAM], 'the backup put back');
    await s.stop();

    // A save that is stopped: both stores have it, or neither.
    for (const at of ['prepared', 'swapped']) {
      s = await D.startServer(dir, { env: { ALLMYLIFE_TEST_CRASH: at } });
      const c = await stage([['person', 'pa000003', SAM, true]]);
      expect(c.ok, `staging before the stop: ${c.error}`);
      await land(c.id).catch(() => null);
      await s.dead;
      s = await D.startServer(dir);
      eq(people(dir, 'pa000003'), at === 'swapped' ? [SAM] : [], `a save stopped at ${at}`);
      await s.stop();
    }

    // A library from before people (schema 2): copied first, then raised, with everything in it as it was.
    raw((db) => db.exec("DROP TABLE people; UPDATE meta SET value = '2' WHERE key = 'schema'; INSERT INTO tags(item_id, tag) VALUES('pa000001', 'lake')"));
    const rows = () => raw((db) => JSON.stringify([db.prepare('SELECT * FROM items ORDER BY id').all(), db.prepare('SELECT * FROM tags').all(), db.prepare('SELECT * FROM albums').all()]));
    const was = rows();
    s = await D.startServer(dir);
    const got = JSON.parse((await D.request(s.port, 'GET', '/api/library')).body);
    eq([got.items.length, got.people], [4, []], 'an older library, opened');
    expect(rows() === was, 'raising the library changed something in it');
    const copies = () => fs.readdirSync(path.join(dir, 'backups')).filter((f) => f.startsWith('before-people-tags')).sort();
    eq(copies().slice(0, 2), ['before-people-tags-allmylife.json', 'before-people-tags-library.db'], 'the copies from before');
    const t = await stage([['person', 'pa000001', SAM, true]]);
    await land(t.id);
    eq(people(dir, 'pa000001'), [SAM], 'tagging in it');
    await s.stop();
    const made = copies().length;
    s = await D.startServer(dir);
    eq([copies().length, people(dir, 'pa000001')], [made, [SAM]], 'the start after that');
    expect(!s.err(), `the server reported: ${s.err().slice(0, 300)}`);
  } finally {
    if (s) await s.stop();
    D.rm(dir);
  }
}

// ---------- in the app ----------
async function undone() {
  const dir = D.seedDir('tagundo', (d, ev) => {
    d.people.push({ id: SAM, name: 'Sam' });
    ev.people = [...(ev.people || []), SAM];
    d.settings.hintsDone = true;
  });
  const b = await require('./browser.cjs').open({ dataDir: dir, width: 1400, height: 900 });
  const item = (id) => b.ev(`__allmylifeUndo.lib.item('${id}')`);
  const tl = () => b.ev('__allmylifeUndo.data()');
  const who = async (id) => (await item(id)).people;
  const save = () => b.ev('__allmylifeUndo.save()');
  try {
    await b.waitFor(`window.__allmylifeUndo && __allmylifeUndo.lib.state().loaded && __allmylifeUndo.lib.state().items === 4`, 15000);
    // Someone new, added with the tag: one step, both ways.
    expect(await D.libChange(b, 'Tag with Noor', [['person', 'pa000001', 'pnoor001', true], ['person', 'pa000002', SAM, true], ['person', 'pa000003', SAM, true]], "d.people.push({ id: 'pnoor001', name: 'Noor' })"), 'tagging was refused');
    const noor = async () => (await tl()).people.some((p) => p.name === 'Noor');
    for (const [go, want] of [['undo', [[], [], false]], ['redo', [['pnoor001'], [SAM], true]]]) {
      await b.ev(`Promise.resolve(__allmylifeUndo.${go}()).then(() => 1)`);
      eq([await who('pa000001'), await who('pa000002'), await noor()], want, go);
      await save();
      eq([people(dir, 'pa000001'), people(dir, 'pa000002')], want.slice(0, 2), `${go}, on disk`);
    }
    // Kept over a new start, Undo history included (its steps are checked as it is read).
    const steps = await b.ev('__allmylifeUndo.steps().past');
    await b.stopServer();
    await b.startServer();
    await b.reload();
    await b.waitFor(`window.__allmylifeUndo && __allmylifeUndo.lib.state().loaded && __allmylifeUndo.steps().past === ${steps}`, 15000).catch(() => { throw new Error('the Undo history with people in it was not read again'); });
    eq(await who('pa000003'), [SAM], 'after a new start');

    // Deleting Sam, from the People panel: off the memory and the photos in one step, and Undo brings both back.
    const withSam = (await tl()).events.filter((e) => (e.people || []).includes(SAM)).length;
    eq(withSam, 1, 'memories with Sam');
    await b.click('#peopleBtn');
    await b.waitFor(`!!document.querySelector('[data-pp-open="${SAM}"]')`, 3000);
    await b.ev(`document.querySelector('[data-pp-open="${SAM}"]').click()`);
    await b.ev(`document.querySelector('[data-pp-edit]').click()`);
    await b.waitFor(`/In 1 memory and on 2 photos\\. Deleting Sam/.test(document.querySelector('#pplPanel').textContent)`, 3000).catch(async () => { throw new Error(`Edit says ${await b.ev(`[...document.querySelectorAll('#pplPanel .hint')].pop().textContent`)}`); });
    await b.ev(`document.querySelector('[data-pp-del]').click()`);
    await b.waitFor(`/Delete Sam\\?\\s*Sam is taken off 1 memory and 2 photos\\. All of those stay as they are\\./.test(document.querySelector('#modalCard').textContent)`, 3000).catch(async () => { throw new Error(`the question says ${await b.ev(`document.querySelector('#modalCard').textContent`)}`); });
    await b.click('#modal [data-yes]');
    await b.waitFor(`/Deleted Sam and took them off 1 memory and 2 photos/.test(document.querySelector('#toast').textContent)`, 5000).catch(async () => { throw new Error(`deleting said ${await D.savedFile(dir) && await b.ev(`document.querySelector('#toast').textContent`)}`); });
    eq([(await tl()).people.some((p) => p.id === SAM), (await tl()).events.some((e) => (e.people || []).includes(SAM)), await who('pa000002'), await who('pa000003')], [false, false, [], []], 'Sam, deleted');
    eq(await b.ev('__allmylifeUndo.steps().past'), steps + 1, 'the steps deleting took');
    await save();
    eq(people(dir, 'pa000002'), [], 'Sam, deleted, on disk');
    await b.ev('Promise.resolve(__allmylifeUndo.undo()).then(() => 1)');
    eq([(await tl()).people.some((p) => p.id === SAM), (await tl()).events.filter((e) => (e.people || []).includes(SAM)).length, await who('pa000002'), await who('pa000003')], [true, 1, [SAM], [SAM]], 'Sam, brought back');
    await save();

    // A timeline without Sam (an older one put back): no nameless tag, in the counts either, and Sam's come back with Sam.
    await b.ev(`(__allmylifeUndo.change((d) => { d.people = d.people.filter((p) => p.id !== '${SAM}'); for (const e of d.events) e.people = (e.people || []).filter((x) => x !== '${SAM}'); }, 'An older timeline'), 1)`);
    eq(await who('pa000002'), [SAM], 'the library’s half');
    eq(await b.ev(`__allmylifePhotos.item('pa000002').who`), [], 'who the window shows');
    await b.ev('Promise.resolve(__allmylifeUndo.undo()).then(() => 1)');
    eq(await b.ev(`__allmylifePhotos.item('pa000002').who`), ['Sam'], 'who the window shows, with Sam back');
    expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ').slice(0, 400)}`);
  } finally {
    await b.close();
    D.rm(dir);
  }
}

// ---------- in the window ----------
const LONG = 'Maximiliana Oluwaseun Featherstonehaugh-Okonkwo de Albuquerque';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
// What both sides' checks do with the box and its lines.
const panelHands = (b, h) => {
  const p = {
    lines: () => b.ev(`Object.fromEntries([...document.querySelectorAll('.pw-lines section')].map((s) => [s.getAttribute('aria-label'), [...s.querySelectorAll('.pw-tags li')].map((l) => (l.querySelector('b').textContent + ' ' + l.querySelector('span:not(.pw-av)').textContent).trim())]))`),
    chips: () => b.ev(`[...document.querySelectorAll('.pw-lines [aria-label="People"] .pw-more')].map((m) => (m.querySelector('p') ? m.querySelector('p').textContent : '') + [...m.querySelectorAll('.chip span:not(.pw-av)')].map((x) => x.textContent).join('|'))`),
    hits: () => b.ev(`[...document.querySelectorAll('.pw-hits [data-hit]')].map((x) => (x.classList.contains('hi') ? '> ' : '') + x.querySelector('span:not(.pw-av)').textContent)`),
    box: () => b.ev(`document.querySelector('#pwTag').value`),
    type: async (s) => {
      await b.ev(`(() => { const i = document.querySelector('#pwTag'); i.focus(); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
      await b.type(s);
    },
    // One change: one Undo step more, and the box ready for the next.
    step: async (what, go) => {
      const n = await h.steps();
      await go();
      await b.waitFor(`__allmylifeUndo.steps().past === ${n + 1}`, 5000).catch(async () => { throw new Error(`${what}: ${(await h.steps()) - n} Undo steps; it says “${await h.toast()}”`); });
      await b.ev('__allmylifeUndo.lib.idle()');
    },
    enter: (s) => p.step(`${s} and Enter`, async () => (await p.type(s), await b.key('Enter'))),
    who: async (id) => (await h.seen(id)).who.sort(),
    undo: () => b.ev('Promise.resolve(__allmylifeUndo.undo()).then(() => 1)'),
  };
  return p;
};
const wide = (b) => b.ev(`(() => { const r = document.querySelector('.pw-side').getBoundingClientRect(); return [...document.querySelectorAll('.pw-side *')].filter((x) => { const q = x.getBoundingClientRect(); return q.width && !x.closest('svg') && (q.right > r.right + 1 || q.left < r.left - 1); }).map((x) => x.outerHTML.slice(0, 90)); })()`);

async function panel({ withDemo, shots }) {
  const { hands, seed, writePictures } = require('./photos.cjs');
  await withDemo('tagpanel', async (b, dir) => {
    writePictures(dir);
    const h = hands(b);
    const p = panelHands(b, h);
    const shot = (name) => (shots ? b.shot(path.join(shots, `${name}.png`)) : null);
    await h.ready();
    await h.open();

    // One photo: whoever is in its memory is offered, and not taken over.
    await h.pick(['phsintra1']);
    await h.act('tags');
    await b.waitFor(`document.activeElement.id === 'pwTag'`, 2000);
    eq(await p.lines(), { People: [], Place: [], Tags: [] }, 'nothing tagged yet');
    expect(/^From its memory, not tagged here:Chidinma$/.test((await p.chips())[0]), `offered: ${J(await p.chips())}`);
    eq(await p.who('phsintra1'), [], 'the memory’s people are not on the photo');
    await shot('tag-photo-empty');
    await p.enter('priya');
    eq([await p.who('phsintra1'), await b.ev('document.activeElement.id'), await p.box()], [['Priya Nair'], 'pwTag', ''], 'someone by the start of their name');
    expect(/^Added Priya Nair to 1 photo/.test(await h.toast()), `it says ${await h.toast()}`);
    await p.step('the memory’s Chidinma', () => b.click('.pw-lines [data-person-put]'));
    eq(await p.who('phsintra1'), ['Chidinma', 'Priya Nair'], 'taken from its memory by a click');

    // The box: the groups, what is marked, Esc for the words before the panel, # for tags only.
    await p.type('Porto');
    eq((await p.hits()).filter((x) => !/new person/.test(x)), ['> Porto, Portugal', 'Find “Porto” on the map…', 'Add #Porto as a new tag'], 'a place by its name, then what can be made of the words');
    await shot('tag-photo-typing');
    await b.key('Enter');
    await b.waitFor(`(__allmylifePhotos.item('phsintra1').place || '').startsWith('Porto')`, 3000);
    await p.type('Accra');
    expect(!/^> Accra/.test((await p.hits()).join('\n')) && !(await p.hits()).some((x) => /^> Accra/.test(x)), `a place that would replace another is marked: ${J(await p.hits())}`);
    await b.key('Escape');
    eq([await p.box(), (await h.st()).side], ['', 'tags'], 'Esc clears the words first');
    await p.type('#priya');
    eq(await p.hits(), ['> Add #priya as a new tag'], '# is for tags');
    await p.type('Coimbra');
    await b.ev(`([...document.querySelectorAll('.pw-hits [data-hit]')].find((x) => /on the map/.test(x.textContent)).click(), 1)`);
    await b.waitFor(`__allmylifePhotos.state().side === 'place'`, 2000);
    eq(await b.ev(`document.querySelector('.pw-side [data-q]').value`), 'Coimbra', 'the words go along to the map');
    await b.click('.pw-side-foot [data-side-close]');
    eq((await h.st()).side, 'tags', 'Cancel goes back to the panel it came from');

    // Several at once: who is on some of them, on all of them with a click, off again.
    await h.pick(['phsintra1', 'phsintra2', 'phporto1']);
    eq((await p.lines()).People, ['Chidinma on 1 of 3', 'Priya Nair on 1 of 3'], 'on some');
    await shot('tag-photos-mixed');
    await p.step('Add to all', () => b.click('.pw-lines [aria-label="People"] li:nth-child(2) [data-person-all]'));
    eq([(await p.lines()).People, await p.who('phporto1')], [['Priya Nair on all', 'Chidinma on 1 of 3'], ['Priya Nair']], 'on all');
    await p.step('Take off', () => b.click('.pw-lines [aria-label="People"] li:nth-child(2) [data-person-drop]'));
    eq((await p.lines()).People, ['Priya Nair on all'], 'taken off');
    eq(await b.ev('document.activeElement.id'), 'pwTag', 'the keyboard, once its button is gone');

    // The line the arrows are on stays marked when the panel is drawn again.
    await p.type('o');
    await b.key('ArrowDown');
    const marked = (await p.hits()).find((x) => x.startsWith('> '));
    await b.ev(`(__allmylifeUndo.change((d) => { d.settings.touched = 1; }, 'Elsewhere'), 1)`);
    await wait(150);
    eq((await p.hits()).find((x) => x.startsWith('> ')), marked, 'the marked line');
    await b.key('Escape');
    // Names that differ in an accent, or in a vowel sign, are different people.
    for (const name of ['José', 'किरण']) {
      await p.type(name);
      eq((await p.hits()).find((x) => x.startsWith('> ')), `> ${name}`, 'marked for the exact name');
    }
    await b.key('Escape');
    // Two places of one name: each a line of its own, and “Use for all” takes the pin of its line.
    await b.ev(`__allmylifeUndo.lib.change('Pins', [['phsintra1', 10], ['phsintra2', 20]].flatMap(([id, x]) => [['set', id, 'place', 'Springfield'], ['set', id, 'lat', x], ['set', id, 'lon', x], ['set', id, 'place_from', 'you']]))`);
    eq((await p.lines()).Place, ['Springfield on 1 of 3', 'Springfield on 1 of 3'], 'two of one name');
    const pin = await b.ev(`document.querySelector('.pw-lines [aria-label="Place"] li:nth-child(2) [data-place-all]').dataset.placeAll`);
    await p.step('Use for all', () => b.click('.pw-lines [aria-label="Place"] li:nth-child(2) [data-place-all]'));
    eq((await Promise.all(['phsintra1', 'phsintra2', 'phporto1'].map((x) => h.item(x)))).map((x) => `${x.place}|${x.lat}|${x.lon}`), [pin, pin, pin], 'the pin of that line');

    // Someone new: made and tagged in one step. An Arabic name is found without its marks; a long one fits.
    await p.step('a new person', async () => {
      await p.type('مُحَمَّد');
      await b.ev(`([...document.querySelectorAll('.pw-hits [data-hit]')].find((x) => /as a new person/.test(x.textContent)).click(), 1)`);
    });
    eq((await h.data()).people.filter((x) => x.name === 'مُحَمَّد').length, 1, 'the new person');
    await p.undo();
    eq([(await h.data()).people.some((x) => x.name === 'مُحَمَّد'), (await p.lines()).People], [false, ['Priya Nair on all']], 'Undo takes both back');
    await b.ev('Promise.resolve(__allmylifeUndo.redo()).then(() => 1)');
    await p.type('محمد');
    expect((await p.hits()).some((x) => x.endsWith('مُحَمَّد')), `without its marks: ${J(await p.hits())}`);
    await p.enter('Maximiliana'); // (someone with a very long name)
    eq((await p.lines()).People.length, 3, 'three people on all');
    for (const w of [1400, 1000, 740]) {
      await b.setSize(w, 900);
      await wait(150);
      eq(await wide(b), [], `at ${w}, what sticks out of the panel`);
      await shot(`tag-photos-names-${w}`);
    }
    await b.setSize(1400, 900);

    // Finding: by name in the search, and in the People view, each photo once.
    await h.pick([]);
    await b.click('#photosWin [data-pw-q]');
    await b.type('محمد');
    await b.waitFor('__allmylifePhotos.state().shown.length === 3', 3000).catch(async () => { throw new Error(`the search shows ${J((await h.st()).shown)}`); });
    await b.ev(`(() => { const q = document.querySelector('[data-pw-q]'); q.value = ''; q.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    await wait(300);
    await h.view('people');
    eq([await b.ev(`document.querySelectorAll('[data-pw-people] [data-pw-face]').length`), (await h.st()).n.people], [(await h.st()).n.people, (await h.st()).n.people], 'the People page');
    await shot('people-view');
    await b.ev(`([...document.querySelectorAll('[data-pw-face]')].find((x) => /Priya/.test(x.textContent)).click(), 1)`);
    await b.waitFor(`__allmylifePhotos.state().view.startsWith('person:')`, 2000);
    expect(/Priya Nair/.test(await h.text('.pw-strip')), `the line says ${await h.text('.pw-strip')}`);
    eq((await h.st()).shown.length, 3, 'the photos of one person');
    await shot('people-view-one');
    // Their profile says so, and leads there.
    const priya = (await h.data()).people.find((x) => x.name === 'Priya Nair').id;
    await b.ev('(LLPhotos.close && LLPhotos.close(), __allmylifePhotos.close(), 1)');
    await b.click('#peopleBtn');
    await b.waitFor(`!!document.querySelector('[data-pp-open="${priya}"]')`, 3000);
    await b.ev(`document.querySelector('[data-pp-open="${priya}"]').click()`);
    await b.waitFor(`/Tagged on 3 photos/.test(document.querySelector('.pp-tagged').textContent)`, 3000);
    await wait(300);
    await shot('people-profile');
    await b.click('[data-pp-tagged]');
    await b.waitFor(`__allmylifePhotos.state().open && __allmylifePhotos.state().view === 'person:${priya}'`, 3000);
    // Renamed: everywhere at once.
    await b.ev(`(__allmylifeUndo.change((d) => { d.people.find((x) => x.id === '${priya}').name = 'Priya Shah'; }, 'Rename'), 1)`);
    eq(await p.who('phporto1').then((x) => x.includes('Priya Shah')), true, 'renamed');
    expect(/Priya Shah/.test(await h.text('.pw-strip')), 'the line keeps the old name');

    // Very many people: one line of them, the rest behind a search.
    await b.ev(`(async () => { const ids = Array.from({ length: 40 }, (_, i) => 'pmany' + String(i).padStart(3, '0')); await __allmylifeUndo.lib.change('Many', ids.flatMap((id, i) => [['person', 'phaccra1', id, true], ...(i % 2 ? [['person', 'phaccra2', id, true]] : [])]), { timeline: (d) => d.people.push(...ids.map((id, i) => ({ id, name: 'Person ' + (i + 1) }))) }); return 1; })()`);
    await h.view('people');
    await b.ev(`([...document.querySelectorAll('[data-pw-face]')].find((x) => /Person 3/.test(x.textContent)).click(), 1)`);
    await wait(200);
    const row = await b.ev(`(() => { const r = document.querySelector('.pw-facerow').getBoundingClientRect(); const all = [...document.querySelectorAll('[data-pw-face]')].filter((x) => x.checkVisibility() && x.getBoundingClientRect().top < r.bottom); return { h: Math.round(r.height), out: all.filter((x) => x.getBoundingClientRect().right > r.right + 1).length, find: !!document.querySelector('[data-pw-findface]:not([hidden])') }; })()`);
    expect(row.h <= 44 && !row.out && row.find, `the line of many people: ${J(row)}`);
    await shot('people-view-many');
    await h.pick(['phaccra1']);
    await h.act('tags');
    await wait(200);
    eq(await wide(b), [], 'with 40 people, what sticks out');
    await shot('tag-photo-many');
  }, { tweak: (d) => (seed(d), d.people.push({ id: 'plong001', name: LONG }, { id: 'pjose001', name: 'Jose' }, { id: 'pjose002', name: 'José' }, { id: 'pkar0001', name: 'करण' }, { id: 'pkir0001', name: 'किरण' })) });
}

async function documents({ shots }) {
  const { onWindow } = require('./documents-window.cjs');
  await onWindow('tagdocs', async (o) => {
    const { b } = o;
    const h = { ...o.h, seen: (id) => b.ev(`__allmylifePhotos.doc(${J(id)})`) }; // a document, not a photo
    const p = panelHands(b, h);
    const shot = (name) => (shots ? b.shot(path.join(shots, `${name}.png`)) : null);
    const part = (n) => b.ev(`([...document.querySelectorAll('.pd-details h4, .pd-details h3, .pd-f')].map((x) => x.closest('.pd-f') || x.parentElement).find((x) => x.textContent.trim().startsWith(${J(n)})) || {}).textContent || ''`);
    await o.show();
    await o.open('Rental');
    const R = o.id('Rental');
    expect(/No one tagged/.test(await part('People')) && /No place/.test(await part('Place')), `its details: ${await part('People')} / ${await part('Place')}`);
    await shot('doc-empty');
    // Its people, from the details; the keyboard goes back there.
    await b.click('.pd-details [data-d="people"]');
    await b.waitFor(`document.activeElement.id === 'pwTag'`, 3000);
    await shot('doc-panel');
    await p.enter('chidinma');
    await p.enter('diogo');
    eq(await p.who(R), ['Chidinma', 'Diogo Ferreira'], 'on the document');
    await p.enter('Porto');
    eq((await h.seen(R)).place.startsWith('Porto'), true, 'its place');
    await p.enter('#housing');
    await shot('doc-panel-filled');
    await b.click('[data-side-close]');
    await o.until(`document.activeElement.dataset.d === 'people'`, 'the keyboard goes back to People');
    expect(/Chidinma.*Diogo Ferreira/.test(await part('People')) && /Porto/.test(await part('Place')) && /housing/.test(await part('Tags')), `its details: ${await part('People')} / ${await part('Place')} / ${await part('Tags')}`);
    await shot('doc-filled');
    // A document's place says where it is about: not on the map, in the Places view or on a day of the timeline.
    eq(await b.ev(`JSON.stringify((__allmylifeUndo.data().events || []).filter((e) => JSON.stringify(e).includes(${J(R)})))`), '[]', 'the timeline knows nothing of it');
    // The place, from its own line.
    await b.click('.pd-details [data-d="place"]');
    await o.until(`__allmylifePhotos.state().side === 'place'`, 'the place panel');
    await b.click('.pw-side [data-side-close]');
    await o.until(`document.activeElement.dataset.d === 'place'`, 'the keyboard goes back to Place');

    // Several: on some, on all; the search and the People view find them.
    await o.tick('First job');
    await o.tick('Rental');
    await h.act('tags');
    eq(await p.lines(), { People: ['Chidinma on 1 of 2', 'Diogo Ferreira on 1 of 2'], Place: [`${(await p.lines()).Place[0]}`], Tags: ['#housing on 1 of 2'] }, 'two documents');
    await shot('docs-mixed');
    await p.step('Add to all', () => b.click('.pw-lines [data-person-all]'));
    eq((await p.lines()).People[0], 'Chidinma on all', 'on both');
    await b.click('.pw-side [data-side-close]');
    await h.pick([]);
    await b.click('#photosWin [data-pw-q]');
    await b.type('chidinma');
    await o.until('__allmylifePhotos.state().shown.length === 2', 'the search finds who is tagged');
    await b.ev(`(() => { const q = document.querySelector('[data-pw-q]'); q.value = ''; q.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    await wait(300);
    await o.open('Rental');
    await b.click('.pd-who');
    await o.until(`__allmylifePhotos.state().view.startsWith('person:') && __allmylifePhotos.state().shown.length === 2`, 'a name leads to everything of theirs');
    await shot('docs-person');

    // Late: the library answers after Diogo was deleted (nobody nameless is tagged), and after the panel went elsewhere.
    const diogo = (await h.data()).people.find((x) => x.name === 'Diogo Ferreira').id;
    await b.ev(`(LLPhotos.open({ side: 'doc', view: 'all' }), 1)`);
    await o.open('First job');
    await b.click('.pd-details [data-d="people"]');
    await b.waitFor(`document.activeElement.id === 'pwTag'`, 3000);
    await o.hold('/api\\/library\\/stage/');
    await p.type('diogo');
    await b.key('Enter');
    await o.until('window.held.length === 1', 'the tag is not on its way');
    await b.ev(`(__allmylifeUndo.change((d) => { d.people = d.people.filter((x) => x.id !== '${diogo}'); }, 'Without Diogo'), 1)`);
    await o.free();
    await b.ev('__allmylifeUndo.lib.idle()');
    await wait(200);
    eq([(await o.item('First job')).people.includes(diogo), await p.who(o.id('First job'))], [false, ['Chidinma']], 'someone deleted meanwhile');
    // Late: deleted while a tag is on its way there. It is taken off with the others.
    const priya = (await h.data()).people.find((x) => x.name === 'Priya Nair').id;
    await b.waitFor(`document.activeElement.id === 'pwTag'`, 3000);
    await o.hold('/api\\/library\\/stage/');
    await p.type('priya');
    await b.key('Enter');
    await o.until('window.held.length === 1', 'the tag is not on its way');
    await b.click('#peopleBtn').catch(() => {});
    await b.ev(`(LLPhotos.close && LLPhotos.close(), __allmylifePhotos.close(), document.querySelector('#pplPanel').hidden && document.querySelector('#peopleBtn').click(), 1)`);
    await b.ev(`(document.querySelector('[data-pp-open="${priya}"]').click(), document.querySelector('[data-pp-edit]').click(), document.querySelector('[data-pp-del]').click(), document.querySelector('#modal [data-yes]').click(), 1)`);
    await o.free();
    await b.waitFor(`!__allmylifeUndo.data().people.some((x) => x.id === '${priya}')`, 5000);
    await b.ev('__allmylifeUndo.lib.idle()');
    eq((await o.item('First job')).people.includes(priya), false, 'deleted while the tag was on its way');
    // Late: someone new for one document, added elsewhere meanwhile, and another document is open by then.
    await o.show({ side: 'doc', view: 'all' });
    await o.open('First job');
    await b.click('.pd-details [data-d="people"]');
    await b.waitFor(`document.activeElement.id === 'pwTag'`, 3000);
    await o.hold('/api\\/library\\/stage/');
    await p.type('Ines');
    await b.ev(`([...document.querySelectorAll('.pw-hits [data-hit]')].find((x) => /as a new person/.test(x.textContent)).click(), 1)`);
    await o.until('window.held.length === 1', 'the new person is not on their way');
    await b.ev(`(__allmylifeUndo.change((d) => { d.people.push({ id: 'pines001', name: 'Ines' }); }, 'Ines, elsewhere'), 1)`);
    await o.open('Speech');
    await o.free();
    await b.ev('__allmylifeUndo.lib.idle()');
    await wait(300);
    await b.ev('__allmylifeUndo.lib.idle()');
    // Someone of that name is there by now: who is meant is asked (since 30 Dec), and it is still about the first document.
    await b.waitFor(`!!document.querySelector('#modal:not([hidden]) [data-nm="pines001"]')`, 5000).catch(() => { throw new Error('it is not asked which Ines is meant'); });
    await b.click('#modal [data-nm="pines001"]');
    await wait(300);
    await b.ev('__allmylifeUndo.lib.idle()');
    eq([(await o.item('First job')).people.includes('pines001'), (await o.item('Speech')).people], [true, []], 'the one it was asked for');
    await o.open('First job');
    // A change that fails: the words are back, and nothing is tagged.
    await o.hold('/api\\/library\\/stage/', 'now');
    await p.type('Zuleika');
    await b.ev(`([...document.querySelectorAll('.pw-hits [data-hit]')].find((x) => /as a new person/.test(x.textContent)).click(), 1)`);
    await b.waitFor(`document.querySelector('#pwTag').value === 'Zuleika'`, 5000).catch(async () => { throw new Error(`the words did not come back: “${await p.box()}”, “${await o.toast()}”`); });
    await o.free();
    eq((await h.data()).people.some((x) => x.name === 'Zuleika'), false, 'someone new whose tag was not saved');
    await b.key('Escape');

    // The last name off, in that person's own list: the document leaves it, and its panel goes too.
    await b.ev(`(LLPhotos.open({ side: 'doc', view: 'person:pines001' }), 1)`);
    await o.until(`__allmylifePhotos.state().shown.length === 1 && __allmylifePhotos.state().doc.id === ${J(o.id('First job'))}`, 'the list of Ines');
    if (!(await h.st()).side) await b.click('.pd-details [data-d="people"]');
    await wait(100);
    await p.step('Ines off', () => b.click('.pw-lines [data-person-drop="pines001"]'));
    await wait(200);
    eq([(await h.st()).shown.length, (await h.st()).side, (await h.st()).solo], [0, null, null], 'the panel of a document that left the list');
    await b.ev(`(LLPhotos.open({ side: 'doc', view: 'all' }), 1)`);
    await o.open('Rental');
    await b.click('.pd-details [data-d="people"]');

    // Moved to Photos and back, deleted and brought back: people and place stay.
    const keep = async (what) => eq([(await p.who(R)).includes('Chidinma'), (await o.item('Rental')).place.startsWith('Porto')], [true, true], what);
    for (const w of [1440, 1000, 740]) {
      await b.setSize(w, 900);
      await wait(200);
      await shot(`doc-panel-${w}`);
      eq(await wide(b), [], `at ${w}, what sticks out of the panel`);
    }
    await b.setSize(1440, 900);
    await b.click('.pw-side [data-side-close]');
    await b.ev(`__allmylifeUndo.lib.change('Delete', [['set', '${R}', 'deleted_at', '2026-12-24T10:00:00.000Z']])`);
    await keep('in Recently deleted');
    await b.ev(`__allmylifeUndo.lib.change('Restore', [['set', '${R}', 'deleted_at', null]])`);
    await keep('restored');
    expect(!b.errors.some((x) => !/Failed to fetch/.test(x)), `the page reported errors: ${b.errors.join(' | ').slice(0, 500)}`);
  }, { errors: true }); // (one save fails on purpose)
}

module.exports = { kept, undone, panel, documents };
