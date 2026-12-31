/*
 * Photos and people, from the UX review of 29 Dec 2026 (docs/ARCHITECTURE.md, "Photos and people").
 *   npm test -- --only photosrow   the photos on the timeline: pictures you can recognise, stacks with a count when zoomed out
 *                 libbar      the bar for selected photos, its menus, the right-click menu, and no label over a menu
 *                 libside     the list of views: what is missing something, and More views
 *                 libpeople   People in the library: tagged in photos, and from your memories
 *                 viewmem     Make a memory and Add to a memory in the photo viewer
 *                 daymem      a photo day: Name this day, and Make a memory from this day
 *                 samename    two people with one name, told apart; “Everyone else”
 *                 personwhen  the years beside someone's name
 *                 dayfaults, stackfaults, peoplefaults, datefaults   what the reviews found, each fault by its name
 *                 datetick    Set date says when it also shows a photo on the timeline
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { sleep } = require('./browser.cjs');
const { tools } = require('./safekeeping.cjs');
const D = require('./library-db.cjs');
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };
const eq = (got, want, what) => expect(JSON.stringify(got) === JSON.stringify(want), `${what}: ${JSON.stringify(got)} instead of ${JSON.stringify(want)}`);
const PICS = path.join(__dirname, '../public/example');
const HOOKS = { env: { ALLMYLIFE_TEST_HOOKS: '1' }, allowErrors: true }; // (most of the made-up files aren't there)

const photo = (id, taken, x = {}, f = id.length > 5 ? id : `sample${id}`) => ({ id, kind: 'photo', origin: 'import:few', file: `photos/${f}.webp`, thumb: `photos/${f}.webp`, state: 'stored', w: 4, h: 3, bytes: 1000, shows: 1, on_timeline: taken ? 1 : 0, taken: taken ? `${taken}T10:00:00` : null, taken_from: taken ? 'exif' : null, ...x });
const PHOTOS_LAYER = `d.layers.push({ id: 'l_ph', name: 'Photos', icon: '', glyph: 'camera', color: '#3f7d78', kind: 'moment', size: 32 }); d.settings.photosLayer = 'l_ph';`;
function more(b, o, dir) {
  return Object.assign(o, {
    lib: () => b.waitFor('__allmylifeUndo.lib && __allmylifeUndo.lib.state().loaded', 12000),
    change: (js) => b.ev(`(__allmylifeUndo.change((d) => { ${js} }, 'Made for a check'), 1)`),
    // Made-up things of the library, with a real picture for the first ones.
    put: async (items, real = 40) => {
      const from = fs.readdirSync(PICS).filter((f) => f.endsWith('.webp'));
      fs.mkdirSync(path.join(dir, 'photos'), { recursive: true });
      items.slice(0, real).forEach((it, i) => fs.copyFileSync(path.join(PICS, from[i % from.length]), path.join(dir, it.file)));
      await b.ev('__allmylifeUndo.save().then(() => 1)');
      for (let i = 0; i < items.length; i += 2000) await D.testOp(b.port, 'write', { by: 'import:few', items: items.slice(i, i + 2000) });
      await b.ev('__allmylifeUndo.lib.load(false).then(() => 1)');
      await b.ev(`__allmylifeUndo.lib.change('Caption', [['set', '${items[0].id}', 'caption', 'Made for a check']]).then(() => 1)`); // (a change of its own makes the layer's days)
    },
    show: (a, z) => b.ev(`__allmylifeDayLayer.show(${a}, ${z})`),
  });
}
const check = (name, fn, opts = HOOKS) => ({ withDemo, shots }) => withDemo(name, async (b, dir) => {
  await b.setSize(1400, 900);
  await fn(b, more(b, tools(b, shots, name), dir), dir);
}, opts);

// ── 16. The photos on the timeline
const row = check('photosrow', async (b, o) => {
  const days = [];
  for (let i = 0; i < 9; i++) days.push(`2016-05-${String(5 + i * 2).padStart(2, '0')}`);
  const items = days.flatMap((d, i) => Array.from({ length: i === 2 ? 4 : 1 }, (_, k) => photo(`pr${i}${k}`, d)));
  for (let i = 0; i < 14; i++) items.push(photo(`ps${i}`, `2020-${String((i % 3) + 6).padStart(2, '0')}-${String(3 + i).padStart(2, '0')}`));
  items.push(photo('pt0', '2024-08-09'));
  const total = items.length;
  await o.lib();
  await o.change(`${PHOTOS_LAYER} d.events = [];`);
  await o.put(items);
  await b.waitFor(`__allmylifeUndo.data().events.filter((e) => e.photosDay).length === 24`, 9000);
  const lane = () => b.ev(`__allmylifeDayLayer.lanes().find((l) => l.id === 'l_ph')`);
  const G = `(() => { const w = document.querySelector('#lanes').getBoundingClientRect(); return [...document.querySelectorAll('#lanes [data-ev^="photos-"], #lanes [data-dl="l_ph"]')].map((g) => { const i = g.querySelector('image'); const r = i && i.getBoundingClientRect(); return { stack: !!g.dataset.dlm, w: r ? Math.round(r.width) : 0, x: r ? r.x : -1, r: r ? r.right : -1, n: [...g.querySelectorAll('text')].map((t) => t.textContent).join(), tip: g.dataset.tip, op: g.getAttribute('opacity') }; }).sort((a, z) => a.x - z.x); })()`;
  const apart = (list) => list.every((m, i) => !i || m.x >= list[i - 1].r - 0.5);

  // Zoomed in to days: every day is a picture as high as its row.
  await o.show(Date.UTC(2016, 4, 4), Date.UTC(2016, 4, 16));
  let m = await b.ev(G);
  let l = await lane();
  await o.shot('days');
  expect(m.length >= 6 && m.every((x) => !x.stack && x.w >= 70), `zoomed in to days, each photo day should be a picture you can recognise (70 px or more): ${JSON.stringify(m)}`);
  expect(new Set(m.map((x) => x.w)).size === 1 && apart(m), `the pictures should be equally large and side by side: ${JSON.stringify(m)}`);
  expect(l.h >= 84 && l.h <= 96 && Math.max(...m.map((x) => x.w)) >= l.h - 16, `the pictures should fill their row: ${JSON.stringify([l, m[0]])}`);
  eq(m.map((x) => x.n).filter(Boolean), ['4'], 'only the day with several photos carries a count');

  // Whole life: small stacks with a count, never columns or specks.
  const life = [Date.UTC(2014, 0, 1), Date.UTC(2026, 11, 31)];
  await o.show(...life);
  m = await b.ev(G);
  l = await lane();
  await o.shot('life');
  expect(!(await b.ev(`document.querySelectorAll('#lanes [data-dl="l_ph"] .dl-col').length`)), 'the photos of a whole life are still columns');
  expect(m.length >= 3 && m.length <= 8 && m.every((x) => x.w >= 44) && apart(m) && l.h === 64, `a whole life should show a few stacks of 44 px or more in a row of 64: ${JSON.stringify([l, m])}`);
  eq(m.reduce((n, x) => n + (+x.n || 1), 0), total, 'the counts together are all photos');
  const may = m.find((x) => x.stack && x.n === '12');
  expect(may && /12 photos on 9 days/.test(may.tip), `the stack of May 2016 says what is in it: ${JSON.stringify(may)}`);

  // At every zoom in between: nothing overlaps, nothing is a speck, nothing is lost.
  for (const d of [4000, 2500, 1500, 900, 500, 300, 160, 90, 45, 26]) {
    const mid = Date.UTC(2016, 4, 13);
    await o.show(mid - (d * 864e5) / 2, mid + (d * 864e5) / 2);
    m = (await b.ev(G)).filter((x) => x.w);
    const all = await b.ev(G);
    expect(all.length === m.length && m.length && m.every((x) => x.w >= 40) && apart(m), `with ${d} days across, a photo is a speck or lies over another: ${JSON.stringify(all)}`);
  }

  // In a narrow window, as close as it goes: the days still show (their stack would never open).
  await b.setSize(760, 800);
  await sleep(500); // (how close it goes depends on the width: not before the window has it)
  await o.show(Date.UTC(2016, 4, 4), Date.UTC(2016, 4, 14));
  await sleep(300);
  m = await b.ev(G);
  await o.shot('narrow');
  expect(m.length >= 7 && m.every((x) => !x.stack), `in a narrow window the days can’t be reached: ${JSON.stringify(m)}`);
  await b.setSize(1400, 900);
  await sleep(300);

  // A click on a stack goes to its days; so does Enter.
  const open = async (how) => {
    await o.show(...life);
    await how();
    await b.waitFor(`document.querySelectorAll('#lanes [data-ev^="photos-2016"]').length >= 8`, 5000).catch(() => {});
    await sleep(400);
    m = await b.ev(G);
    expect(m.length >= 8 && m.every((x) => !x.stack), `opening the stack should show its days: ${JSON.stringify(m)}`);
  };
  await open(() => b.click('#lanes [data-dl="l_ph"][data-dlm]'));
  await open(async () => { await b.ev(`(document.querySelector('#lanes [data-dl="l_ph"][data-dlm]').focus(), __allmylifeDayLayer.renderMs(), 1)`); expect(await b.ev(`!!document.activeElement.dataset.dlm`), 'a redraw took the keyboard off the stack'); await b.key('Enter'); });

  // A search fades the stacks without a match; one with some says how many.
  await o.change(`d.events.find((e) => e.photosDay === '2016-05-09').title = 'Cherry picking';`);
  await o.show(...life);
  await b.ev(`(() => { const i = document.querySelector('#search'); i.focus(); i.value = 'cherry'; i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
  await sleep(400);
  await o.show(...life);
  m = await b.ev(G);
  eq([m.filter((x) => !x.op).map((x) => x.n), m.filter((x) => x.op).length], [['4'], m.length - 1], 'only the stack with the found day stays bright, with the number found');
  await b.ev(`(() => { const i = document.querySelector('#search'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);

  // 10,000 photos on 2,500 days: a redraw stays quick.
  const many = [];
  for (let i = 0; i < 10000; i++) many.push(photo(`pm${i}`, new Date(Date.UTC(2010, 0, 1) + (i % 2500) * 2 * 864e5).toISOString().slice(0, 10)));
  await o.put(many, 0);
  await b.waitFor(`__allmylifeUndo.data().events.filter((e) => e.photosDay).length > 2400`, 30000);
  const ms = await b.ev(`(() => { const t = []; for (const d of [5400, 1500, 400, 90, 25]) for (let i = 0; i < 8; i++) { __allmylifeDayLayer.show(Date.UTC(2016, 0, 1 + i * 3) - d * 432e5, Date.UTC(2016, 0, 1 + i * 3) + d * 432e5); t.push(__allmylifeDayLayer.renderMs()); } return t.sort((a, z) => a - z)[Math.floor(t.length * 0.9)]; })()`);
  expect(ms < 35, `a redraw with 10,000 photos took ${ms.toFixed(1)} ms`);
});

// ── The library window: its bar, its menus, its list of views, People, the viewer
const J = JSON.stringify;
const PEOPLE = `d.people.push({ id: 'pdiogo01', name: 'Diogo Ferreira' }, { id: 'pchid001', name: 'Chidinma' }, { id: 'pnobody1', name: 'Never There' });`;
// Nine photos: three in a memory with Diogo and Chidinma, one of a day, three loose (two without a date), an album.
async function library(b, o) {
  await o.lib();
  await o.change(`${PHOTOS_LAYER} ${PEOPLE} d.events = [];`);
  await o.put([photo('phlma001', '2019-07-20'), photo('phlmb001', '2019-07-20'), photo('phlmc001', '2019-07-21'), photo('phlda001', '2020-03-04'), photo('phlle001', '2021-02-02', { on_timeline: 0 }), photo('phlna001', ''), photo('phlnb001', ''), photo('phlnc001', '2018-01-05', { on_timeline: 0 })]);
  await b.waitFor(`__allmylifeUndo.data().events.some((e) => e.photosDay === '2020-03-04')`, 9000);
  await o.change(`d.events.push({ id: 'mlisbon', layerId: d.layers.find((l) => l.name === 'Work').id, kind: 'period', title: 'Lisbon with friends', start: '2019-07-20', end: '2019-07-21', people: ['pdiogo01', 'pchid001'], tags: [], notes: '', items: ['phlma001', 'phlmb001', 'phlmc001'], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });`);
  await b.ev(`__allmylifeUndo.lib.change('Album', [['albumrec', 'albone', { name: 'Ericeira', parent: null, kind: 'you', import: null, deleted: null }], ['album', 'phlda001', 'albone', true]]).then(() => 1)`);
  return win(b, o);
}
const memory = (id, title, items, x = '') => `d.events.push({ id: '${id}', layerId: d.layers.find((l) => l.name === 'Work').id, kind: 'moment', title: ${J(title)}, start: '2016-04-01', people: [], tags: [], notes: '', items: ${items}, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() ${x} });`;
function win(b, o) {
  const w = {
    st: () => b.ev('__allmylifePhotos.state()'),
    open: async (view = 'all') => { await b.ev(`(__allmylifePhotos.open({ view: ${J(view)}, side: '' }), 1)`); await sleep(250); },
    pick: async (ids) => { await b.ev(`(__allmylifePhotos.pick(${J(ids)}), 1)`); await sleep(120); },
    menu: () => b.ev(`document.querySelector('#ctxMenu').hidden ? null : [...document.querySelectorAll('#ctxMenu > *')].map((x) => (x.tagName === 'HR' ? '-' : x.textContent.trim()))`),
    choose: async (label) => { await b.ev(`(() => { const x = [...document.querySelectorAll('#ctxMenu button')].find((y) => y.textContent.trim().startsWith(${J(label)})); if (!x || x.disabled) throw new Error('no ' + ${J(label)} + ' in: ' + document.querySelector('#ctxMenu').textContent); x.click(); return 1; })()`); await sleep(200); },
    bar: () => b.ev(`[...document.querySelectorAll('.pw-bar .pw-acts > button')].filter((x) => !x.hidden).map((x) => x.querySelector('span').firstChild.textContent)`),
    press: async (k) => { await b.click(`.pw-bar [data-act="${k}"]`); await sleep(120); },
    nav: () => b.ev(`[...document.querySelectorAll('.pw-nav [data-pw-views] > *')].map((x) => (x.matches('h3') ? x.textContent.trim() : [...x.querySelectorAll('span, small')].map((y) => y.textContent.trim()).join(' ')))`),
    look: async (id) => { await b.ev(`(__allmylifePhotos.open({ view: 'all', side: '', photo: ${J(id)} }), 1)`); await sleep(300); },
    text: (sel) => b.ev(`(document.querySelector(${J(sel)}) || {}).innerText || ''`),
    toast: () => b.ev(`document.querySelector('#toast').hidden ? '' : document.querySelector('#toast').innerText`),
    data: () => b.ev('__allmylifeUndo.live()'),
    item: (id) => b.ev(`__allmylifeUndo.lib.item(${J(id)})`),
    right: async (at) => { for (const type of ['mousePressed', 'mouseReleased']) await b.cdp('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'right', clickCount: 1 }); },
    dark: async (name) => {
      await b.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
      await sleep(200);
      await o.shot(`${name}-dark`);
      await b.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
      await sleep(80);
    },
  };
  return w;
}

// C2 and 32. Five buttons, the same words in the right-click menu, and no label over a menu.
const bar = check('libbar', async (b, o) => {
  const w = await library(b, o);
  await w.open();
  await w.pick(['phlda001', 'phlle001']);
  eq(await w.bar(), ['Make a memory', 'Add to a memory…', 'Albums', 'Details', 'More'], 'the bar');
  await w.press('albums');
  eq(await w.menu(), ['Add to album…', 'Move to album…', 'New album…'], 'Albums');
  await o.shot('albums');
  await b.key('Escape');
  await w.press('details');
  eq(await w.menu(), ['People and tags', 'Set date', 'Set place'], 'Details');
  await o.shot('details');
  await b.key('Escape');
  expect((await w.st()).sel.length === 2, 'Esc in a menu let go of the picks');
  await w.press('more');
  const more = await w.menu();
  eq(more.map((x) => x.replace(/ \(.*/, '')), ['Place on timeline', 'Use as cover', 'Save copies…', 'Move to Documents', 'Take out of their memories…', '-', 'Delete…'], 'More');
  await o.shot('more');
  await b.key('Escape');
  await w.dark('bar');

  // The right-click menu: the same words, in the same order.
  await w.pick([]);
  await b.ev(`(__allmylifePhotos.reach('phlma001'), 1)`);
  await sleep(150);
  await b.hover('#photosWin [data-pho="phlma001"]');
  await b.waitFor(`!document.querySelector('#tooltip').hidden`, 3000).catch(() => { throw new Error('resting on a photo shows no label any more'); });
  const at = await b.ev(`(() => { const r = document.querySelector('#photosWin [data-pho="phlma001"]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await w.right(at);
  await sleep(200);
  eq(await w.menu(), ['Open', '-', 'Make a memory', 'Add to a memory…', '-', 'Add to album…', 'Move to album…', 'New album…', '-', 'People and tags', 'Set date', 'Set place', '-', 'Take off the timeline', 'Use as the cover of “Lisbon with friends”', 'Save copies…', 'Move to Documents', 'Take out of their memories…', '-', 'Delete…'], 'the right-click menu');
  expect(await b.ev(`document.querySelector('#tooltip').hidden`), 'the label lies over the menu');
  await sleep(700); // (one that was on its way)
  expect(await b.ev(`document.querySelector('#tooltip').hidden`), 'the label came back over the open menu');
  await o.shot('rightclick');
  await b.key('Escape');
  // …also when the menu opens before the label was due.
  await b.hover({ x: 5, y: 300 });
  await sleep(100);
  await b.hover('#photosWin [data-pho="phlda001"]');
  const at2 = await b.ev(`(() => { const r = document.querySelector('#photosWin [data-pho="phlda001"]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await w.right(at2);
  await sleep(800);
  expect(await b.ev(`document.querySelector('#tooltip').hidden`), 'a label that was on its way opened over the menu');
  await b.key('Escape');

  // Everything still works from its new place. In an album: out of it is with the albums.
  await w.open('album:albone');
  await w.pick(['phlda001']);
  await w.press('albums');
  eq(await w.menu(), ['Add to album…', 'Move to album…', 'New album…', 'Remove from “Ericeira”'], 'Albums in an album');
  await w.choose('Remove from');
  await b.waitFor(`/Removed 1 photo from/.test(document.querySelector('#toast').innerText)`, 4000);
  await w.open('all');
  await w.pick(['phlna001', 'phlnb001']);
  await w.press('details');
  await w.choose('Set date');
  eq([(await w.st()).side, await b.ev(`document.querySelector('.pw-bar [data-act="details"]').classList.contains('on')`)], ['date', true], 'Set date opens its panel, and its button says so');
  await b.key('Escape');
  await sleep(150);
  expect((await w.st()).sel.length === 2 && !(await w.st()).side, 'Esc closes the panel first');
  expect(await b.ev(`!!document.activeElement.closest('.pw-bar')`), 'the keyboard doesn’t go back to the bar');
  await w.press('more');
  await w.choose('Delete');
  await b.waitFor(`/Delete 2 photos/.test(document.querySelector('#modal').innerText)`, 3000);
  await b.key('Escape');

  // A narrow window: what doesn't fit is in More, by its own name.
  await b.setSize(640, 700);
  await sleep(250);
  const narrow = await w.bar();
  expect(narrow.includes('More') && narrow.length < 5, `the narrow bar: ${J(narrow)}`);
  expect(await b.ev(`(() => { const x = document.querySelector('.pw-acts'); return x.scrollWidth <= x.clientWidth + 1; })()`), 'the narrow bar is cut off');
  await w.press('more');
  const all = await w.menu();
  for (const x of ['Make a memory', 'Add to a memory…', 'Add to album…', 'Move to album…', 'New album…', 'People and tags', 'Set date', 'Set place', 'Save copies…', 'Delete…']) expect(narrow.includes(x) || all.includes(x), `in a narrow window “${x}” is nowhere: ${J([narrow, all])}`);
  await o.shot('narrow');
  await b.key('Escape');
  await b.setSize(1400, 900);
});

// C1. The list of views.
const side = check('libside', async (b, o) => {
  const w = await library(b, o);
  await w.open();
  eq(await w.nav(), ['All 8', 'Duplicates', 'People 2', 'Places 0', 'Recently deleted 0', 'Missing something', 'No date 2', 'No place 8', 'Not in a memory yet 5', 'Not in any album 7', 'More views'].map((x) => x), 'the views');
  await o.shot('closed');
  await w.dark('closed');
  await b.click('.pw-nav [data-pw-moreviews]');
  await sleep(150);
  const open = await w.nav();
  eq(open.slice(10), ['More views', 'Recently added 3', 'In a memory you made 3', 'Imported photos 8'], 'More views, open: the empty ones (Videos) are not there');
  await o.shot('open');
  // The view that is open never goes from sight.
  await b.click('.pw-nav [data-pw-view="mem"]');
  await sleep(150);
  await b.click('.pw-nav [data-pw-moreviews]');
  await sleep(150);
  eq((await w.nav()).slice(10), ['More views', 'In a memory you made 3'], 'folded, the open view stays');
  await w.open('videos');
  expect((await w.nav()).includes('Videos 0') && await b.ev(`!!document.querySelector('.pw-nav [aria-current="true"]')`), `an empty view that is open has no line: ${J(await w.nav())}`);
  await w.open('all');
  expect(!(await w.nav()).includes('Videos 0'), 'the empty view stays after leaving it');
  // Folded or not is remembered, and the keyboard stays on the button.
  await b.ev(`(document.querySelector('.pw-nav [data-pw-moreviews]').focus(), 1)`);
  await b.ev(`(document.activeElement.click(), 1)`);
  await sleep(150);
  eq(await b.ev(`[document.activeElement.outerHTML.slice(0, 90), document.activeElement.getAttribute('aria-expanded')]`).then((x) => [/data-pw-moreviews/.test(x[0]), x[1]]), [true, 'true'], 'the keyboard on More views');
  await b.ev(`(__allmylifePhotos.close(), 1)`);
  await w.open('all');
  expect((await w.nav()).length > 10, 'More views is closed again');
  // The other side, the same.
  await b.ev(`(__allmylifePhotos.open({ side: 'doc' }), 1)`);
  await sleep(250);
  await o.shot('documents');
  await b.setSize(760, 620);
  await sleep(200);
  await b.ev(`(__allmylifePhotos.open({ side: '', view: 'all' }), 1)`);
  await sleep(200);
  await b.click('[data-pw-nav]');
  await sleep(200);
  await o.shot('small');
});

// 43. People: tagged ones, and those of your memories, clearly apart.
const folk = check('libpeople', async (b, o) => {
  const w = await library(b, o);
  const page = () => b.ev(`[...document.querySelectorAll('[data-pw-people] section')].map((s) => ({ h: s.querySelector('h3').innerText.trim(), who: [...s.querySelectorAll('.pw-who')].map((x) => x.innerText.trim().split('\\n').map((y) => y.trim()).filter((y) => y.length > 2).join(', ')), p: (s.querySelector('p') || {}).innerText || '' }))`);
  await w.open('people');
  let p = await page();
  eq(p.map((x) => x.h), ['Tagged in photos', 'From your memories'], 'the two parts');
  expect(/Nobody yet/.test(p[0].p) && /People and tags/.test(p[0].p) && !p[0].who.length, `the first part: ${J(p[0])}`);
  eq(p[1].who, ['Chidinma, 3 photos', 'Diogo Ferreira, 3 photos'], 'the people of your memories');
  expect(/may not be in the picture/.test(p[1].p), `the hint: ${p[1].p}`);
  eq([(await w.nav())[2], await w.text('.pw-count')], ['People 2', '2 people from your memories'], 'the number beside People is what the page shows');
  await o.shot('none');
  await w.dark('none');
  // One of them: the photos of those memories, and what they are.
  await b.click('[data-pw-with="pdiogo01"]');
  await sleep(200);
  eq([(await w.st()).view, (await w.st()).shown.slice().sort()], ['with:pdiogo01', ['phlma001', 'phlmb001', 'phlmc001']], 'the photos from Diogo’s memories');
  expect(/Diogo Ferreira/.test(await w.text('.pw-strip')) && /may not be in the picture/.test(await w.text('#photosWin')), `what it says: ${await w.text('.pw-strip')}`);
  expect(await b.ev(`document.querySelector('.pw-nav [data-pw-view="people"]').getAttribute('aria-current') === 'true'`), 'People isn’t marked in the list');
  await o.shot('one');
  // Tagged on one: there, and no longer among the memory’s for that photo.
  await b.ev(`__allmylifeUndo.lib.change('Tag', [['person', 'phlma001', 'pdiogo01', true], ['person', 'phlna001', 'pdiogo01', true]]).then(() => 1)`);
  await w.open('people');
  p = await page();
  eq(p.map((x) => x.who), [['Diogo Ferreira, 2 photos'], ['Chidinma, 3 photos', 'Diogo Ferreira, 2 photos']], 'after a tag');
  eq((await w.nav())[2], 'People 2', 'someone in both parts counts once');
  await b.click('[data-pw-face="pdiogo01"]');
  await sleep(200);
  eq((await w.st()).shown.slice().sort(), ['phlma001', 'phlna001'], 'the photos Diogo is tagged on');
  await b.click('.pw-nav [data-pw-view="people"]');
  await sleep(150);
  await b.click('[data-pw-people] [data-pw-view="tagged"]');
  await sleep(150);
  eq((await w.st()).shown.slice().sort(), ['phlma001', 'phlna001'], 'everyone tagged, together');
  // Finding someone; nobody found leads to the whole library.
  await w.open('people');
  await b.click('#photosWin [data-pw-q]');
  await b.type('chid');
  await sleep(350);
  eq((await page()).map((x) => x.who).flat(), ['Chidinma, 3 photos'], 'the search on this page finds people');
  await b.type('zzz');
  await sleep(350);
  expect(/Nobody/.test(await w.text('[data-pw-people]')), `nobody found: ${await w.text('[data-pw-people]')}`);
  await b.ev(`(() => { const q = document.querySelector('[data-pw-q]'); q.value = ''; q.dispatchEvent(new Event('input', { bubbles: true })); q.blur(); return 1; })()`);
  await sleep(300);
  // Deleted meanwhile, and very many people.
  await w.open('with:pchid001');
  await o.change(`d.people = d.people.filter((x) => x.id !== 'pchid001'); for (const e of d.events) if (e.people) e.people = e.people.filter((x) => x !== 'pchid001');`);
  await sleep(300);
  eq((await w.st()).view, 'people', 'someone deleted: back to People');
  await o.change(`for (let i = 0; i < 400; i++) d.people.push({ id: 'pm' + String(i).padStart(5, '0'), name: ['محمد', 'Zoë', 'José', '👩‍🚀 Ana', 'Maximiliana Wolfeschlegelsteinhausen'][i % 5] + ' ' + i }); d.events.find((e) => e.id === 'mlisbon').people.push(...d.people.slice(-400).map((x) => x.id));`);
  await sleep(300);
  eq((await w.nav())[2], 'People 401', 'very many');
  await o.shot('many');
  expect(await b.ev(`(() => { const x = document.querySelector('[data-pw-people]'); return x.scrollWidth <= x.clientWidth + 1; })()`), 'very many people stick out');
  await b.setSize(700, 620);
  await sleep(250);
  await o.shot('small');
  expect(await b.ev(`(() => { const x = document.querySelector('[data-pw-people]'); return x.scrollWidth <= x.clientWidth + 1; })()`), 'in a small window the page sticks out');
  await b.setSize(1400, 900);
  // 10,000 photos in a memory with someone: drawing stays quick.
  const many = [];
  for (let i = 0; i < 10000; i++) many.push(photo(`phlzz${i}`, new Date(Date.UTC(2010, 0, 1) + (i % 2500) * 864e5).toISOString().slice(0, 10), { on_timeline: 0 }));
  await o.put(many, 0);
  await o.change(memory('mmany', 'Ten thousand', `Array.from({ length: 10000 }, (_, i) => 'phlzz' + i)`, `, people: ['pdiogo01']`));
  await w.open('people');
  const t = await b.ev(`(() => { const t = []; for (let i = 0; i < 5; i++) { const x = __allmylifePhotos.timeRender(); t.push(x.index + x.draw); } return t.sort((a, z) => a - z)[2]; })()`);
  expect(t < 400, `People with 10,000 photos took ${Math.round(t)} ms`);
});

// 17. The viewer: the next step after a photo.
const viewer = check('viewmem', async (b, o) => {
  const w = await library(b, o);
  const acts = () => b.ev(`[...document.querySelectorAll('#lbCap .lb-acts button')].map((x) => x.innerText.trim())`);
  await w.look('phlda001');
  eq(await acts(), ['Make a memory', 'Add to a memory…', 'Go to the day', 'More'], 'the buttons under a photo');
  await o.shot('viewer');
  await b.click('#lbCap [data-act="more"]');
  await sleep(150);
  eq(await w.menu(), ['Add to album…', 'People and tags', 'Set date', 'Set place', '-', 'Delete…'], 'its More');
  await o.shot('viewer-more');
  // The keys while the menu is open are the menu's: the photo under it stays.
  await b.key('ArrowRight');
  eq((await w.st()).one, 'phlda001', 'an arrow in the menu went to another photo');
  await b.key('Escape');
  expect((await w.menu()) === null && (await w.st()).one === 'phlda001', 'Esc closes the menu, not the viewer');
  // The photo goes while its menu is open (Undo, another window): the menu is about nothing else then.
  await b.click('#lbCap [data-act="more"]');
  await sleep(120);
  await b.ev(`__allmylifeUndo.lib.change('Gone', [['set', 'phlda001', 'deleted_at', new Date().toISOString()]]).then(() => 1)`);
  await sleep(400);
  expect((await w.menu()) === null, 'the menu of a photo that went is about the next one now');
  await b.ev(`__allmylifeUndo.lib.change('Back', [['set', 'phlda001', 'deleted_at', null]]).then(() => 1)`);
  await sleep(300);
  // A panel from More: Esc closes it, and the keyboard is back at More.
  await w.look('phlle001');
  await b.click('#lbCap [data-act="more"]');
  await w.choose('Set place');
  eq((await w.st()).side, 'place', 'Set place opens its panel');
  await b.key('Escape');
  await sleep(150);
  expect(!(await w.st()).side && (await w.st()).one === 'phlle001' && await b.ev(`document.activeElement.dataset.act === 'more'`), 'Esc closes the panel, and the keyboard goes back to More');
  // Add to a memory: what is picked in the grid stays picked, and the viewer stays open.
  await b.key('Escape');
  await w.pick(['phlna001', 'phlnb001']);
  await b.ev(`(() => { const t = document.querySelector('#photosWin [data-pho="phlnc001"]'); return 1; })()`);
  await w.look('phlnc001');
  await b.click('#lbCap [data-act="addmem"]');
  await b.waitFor(`/Add 1 photo to a memory/.test(document.querySelector('#modal').innerText)`, 3000);
  await b.ev(`([...document.querySelectorAll('#modal [data-ev]')].find((x) => /Lisbon/.test(x.innerText)).click(), 1)`);
  await sleep(400);
  eq([(await w.data()).events.find((e) => e.id === 'mlisbon').items, (await w.st()).one, (await w.st()).sel.slice().sort()], [['phlma001', 'phlmb001', 'phlmc001', 'phlnc001'], 'phlnc001', ['phlna001', 'phlnb001']], 'added, still in the viewer, the picks as they were');
  expect((await acts()).includes('Go to memory'), `the buttons after that: ${J(await acts())}`);
  await b.key('z', { ctrl: true });
  await sleep(300);
  expect(!(await w.data()).events.find((e) => e.id === 'mlisbon').items.includes('phlnc001'), 'Undo in the viewer');
  // Make a memory: the form, with the photo and its day.
  await w.look('phlle001');
  await b.click('#lbCap [data-act="newmem"]');
  await b.waitFor(`!document.querySelector('#popover').hidden`, 3000);
  await sleep(400);
  expect(await b.ev(`document.querySelector('#lightbox').hidden`), 'the viewer lies over the form');
  await o.shot('viewer-form');
  await b.ev(`(() => { const t = document.querySelector('#popover [name="title"]'); t.focus(); t.value = 'أول مرة 🌊'; t.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
  await b.key('Enter', { ctrl: true });
  await sleep(900);
  const made = (await w.data()).events.find((e) => e.title === 'أول مرة 🌊');
  expect(made && made.start === '2021-02-02' && (made.items || []).includes('phlle001'), `the memory: ${J(made)}`);
  eq((await w.st()).sel.slice().sort(), ['phlna001', 'phlnb001'], 'making a memory of the open photo let go of the picks');
  // A small window: nothing cut off.
  await b.setSize(560, 640);
  await w.look('phlda001');
  await o.shot('viewer-small');
  expect(await b.ev(`[...document.querySelectorAll('#lbCap .lb-acts button')].every((x) => { const r = x.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })`), 'in a small window a button is cut off');
});

// 35. Set date says when it also puts a photo on the timeline.
const tick = check('datetick', async (b, o) => {
  const w = await library(b, o);
  const set = async (ids, y, m, d) => {
    await w.pick(ids);
    if ((await w.st()).side !== 'date') await b.ev(`(__allmylifePhotos.act('date'), 1)`);
    await sleep(150);
    await b.ev(`(() => { const f = document.querySelector('[data-pw-side]'); for (const [n, v] of [['pwy', '${y}'], ['pwm', '${m}'], ['pwd', '${d}']]) { const i = f.querySelector('[name="' + n + '"]'); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); } return 1; })()`);
    await sleep(100);
  };
  const box = () => b.ev(`(() => { const x = document.querySelector('[data-pw-side] [data-show]'); return !x || !x.checkVisibility() ? null : [x.innerText.trim().split('\\n')[0], x.querySelector('input').checked]; })()`);
  const ok = async () => { await b.click('[data-pw-side] [data-side-ok]'); await sleep(500); };
  await w.open();
  // No date yet: it would go on its day, and says so.
  await set(['phlna001'], '2019', '9', '7');
  eq(await box(), ['Also show it on the timeline', true], 'the tick for one without a date');
  await o.shot('one');
  await w.dark('one');
  await ok();
  eq([(await w.item('phlna001')).on_timeline, /7 Sep 2019.*on (your|the) timeline/s.test(await w.toast())], [1, true], `done, and said: ${await w.toast()}`);
  await b.key('z', { ctrl: true });
  await sleep(500);
  eq([(await w.item('phlna001')).taken || '', !!(await w.item('phlna001')).on_timeline], ['', false], 'one Undo takes both back');
  // Unticked: only the date.
  await set(['phlna001'], '2019', '9', '7');
  await b.click('[data-pw-side] [data-show] input');
  await ok();
  eq([(await w.item('phlna001')).taken, !!(await w.item('phlna001')).on_timeline, /timeline/.test(await w.toast())], ['2019-09-07', false, false], 'unticked');
  // One you keep off the timeline stays off, unless you say so.
  await set(['phlle001'], '2021', '2', '3');
  eq((await box())[1], false, 'one that has a date and isn’t on the timeline');
  await b.click('[data-pw-side] [data-show] input');
  await ok();
  eq(!!(await w.item('phlle001')).on_timeline, true, 'ticked, it goes on its day');
  // Only a year, one on its day already, one in a memory: no such question.
  await set(['phlnb001'], '2017', '', '');
  eq(await box(), null, 'with only a year');
  await b.key('Escape');
  await set(['phlda001'], '2020', '3', '5');
  eq(await box(), null, 'for one that is on its day');
  await b.key('Escape');
  await set(['phlma001'], '2019', '7', '20');
  eq(await box(), null, 'for one in a memory');
  await b.key('Escape');
  // Several: how many it is about. One went into a memory after the tick was shown: it isn't put on the timeline.
  await set(['phlma001', 'phlnb001', 'phlnc001'], '2016', '4', '1');
  eq((await b.ev(`document.querySelector('[data-pw-side] [data-show]').innerText`)).replace(/\s+/g, ' ').trim(), 'Also show them on the timeline 2 that aren’t there and in no memory', 'for several');
  await o.shot('several');
  await b.key('Escape');
  await set(['phlnb001', 'phlnc001'], '2016', '4', '1');
  await b.ev(`(() => { const x = document.querySelector('[data-pw-side] [data-show] input'); if (!x.checked) x.click(); return 1; })()`);
  await o.change(memory('mnew', 'Meanwhile', `['phlnb001']`));
  await sleep(200);
  await ok();
  eq([!!(await w.item('phlnb001')).on_timeline, !!(await w.item('phlnc001')).on_timeline], [false, true], 'only the loose one goes on the timeline');
  // Without a Photos layer: ticking makes one.
  await o.change(`d.settings.photosLayer = null; d.layers = d.layers.filter((l) => l.id !== 'l_ph'); d.events = d.events.filter((e) => !e.photosDay);`);
  await b.ev(`__allmylifeUndo.lib.change('Loose', [['set', 'phlna001', 'on_timeline', 0]]).then(() => 1)`);
  await set(['phlna001'], '2015', '6', '5');
  eq((await box())[1], false, 'with no photos on the timeline yet it isn’t ticked');
  await b.click('[data-pw-side] [data-show] input');
  await ok();
  await b.waitFor(`__allmylifeUndo.data().events.some((e) => e.photosDay === '2015-06-05')`, 6000).catch(() => { throw new Error('ticked, but no day came'); });
});

// 17. A photo day: its name, and a memory made from it, are in view.
const day = check('daymem', async (b, o) => {
  const w = await library(b, o);
  await o.put([photo('phlqa001', '2023-05-01T09:00:00', { place: 'Hackney, United Kingdom', lat: 51.54, lon: -0.05 }), photo('phlqb001', '2023-05-01T18:00:00', { place: 'Hackney, United Kingdom', lat: 51.54, lon: -0.05 }), photo('phlqc001', '2023-05-02')]);
  await b.waitFor(`__allmylifeUndo.data().events.some((e) => e.photosDay === '2023-05-01')`, 9000);
  const id = 'photos-2023-05-01';
  const ev = () => b.ev(`__allmylifeUndo.live().events.find((e) => e.id === '${id}')`);
  const go = async (x = id) => { await b.ev(`(__allmylifeDayLayer.show(Date.UTC(2023, 3, 20), Date.UTC(2023, 4, 12)), 1)`); await sleep(200); await b.ev(`(() => { const m = document.querySelector('#lanes [data-ev="${x}"]'); if (!m) throw new Error('no mark'); m.focus(); return 1; })()`); await b.key('Enter'); await b.waitFor(`!document.querySelector('#daySheet').hidden`, 3000); await sleep(150); };
  const head = () => b.ev(`document.querySelector('#daySheet .ds-head').innerText.replace(/\\s+/g, ' ').trim()`);
  const buttons = () => b.ev(`[...document.querySelectorAll('#daySheet .ds-acts button')].map((x) => x.innerText.trim())`);
  const steps = () => b.ev('__allmylifeUndo.steps().past');
  const field = `#daySheet [data-ds-namein]`;
  await go();
  eq(await buttons(), ['Name this day', 'Make a memory from this day', 'Edit pictures and details'], 'what a photo day offers');
  await o.shot('day');
  // Naming: in place, one Undo step; Esc leaves it as it was, and the day stays open.
  await b.click('#daySheet [data-ds-name]');
  await b.waitFor(`document.activeElement.matches('${field}')`, 2000).catch(() => { throw new Error('the name can’t be typed at once'); });
  await b.type('Not this');
  await b.key('Escape');
  eq([(await ev()).title, await b.ev(`!!document.querySelector('${field}')`), await b.ev(`document.querySelector('#daySheet').hidden`)], ['Untitled', false, false], 'Esc');
  eq(await b.ev(`document.activeElement.hasAttribute('data-ds-name')`), true, 'Esc: the keyboard goes back to the button');
  const n = await steps();
  await b.click('#daySheet [data-ds-name]');
  await b.type('يوم الحديقة 🌸 Zoë');
  await o.shot('naming');
  // A photo arrives meanwhile: what you typed stays.
  await o.put([photo('phlqd001', '2023-05-01T19:00:00')], 1);
  await b.waitFor(`/3 photos/.test(document.querySelector('#daySheet').innerText)`, 6000);
  eq(await b.ev(`[document.querySelector('${field}').value, document.activeElement.matches('${field}')]`), ['يوم الحديقة 🌸 Zoë', true], 'a photo that arrives while you type');
  await b.click('#daySheet [data-ds-nameform] [type="submit"]');
  await sleep(200);
  eq([(await ev()).title, (await buttons())[0]], ['يوم الحديقة 🌸 Zoë', 'Rename this day'], 'named');
  expect((await head()).includes('يوم الحديقة 🌸 Zoë'), `the sheet doesn’t show the name: ${await head()}`);
  await o.shot('named');
  await w.dark('named');
  await b.key('z', { ctrl: true });
  await sleep(250);
  eq([(await ev()).title, await steps()], ['Untitled', n + 1], 'Undo of the name'); // (the caption of the photo that arrived is a step)
  // Leaving for another day keeps what was typed for the day it was typed on.
  await b.click('#daySheet [data-ds-name]');
  await b.type('Garden day');
  await b.click('#daySheet [data-ds-step="1"]');
  await sleep(200);
  eq([(await ev()).title, await b.ev(`(__allmylifeUndo.live().events.find((e) => e.id === 'photos-2023-05-02') || {}).title`)], ['Garden day', 'Untitled'], 'the arrow while typing');
  await b.click('#daySheet [data-ds-step="-1"]');
  // Emptied: its own words again.
  await b.click('#daySheet [data-ds-name]');
  await b.ev(`(() => { document.querySelector('${field}').value = '  '; document.querySelector('[data-ds-nameform]').requestSubmit(); return 1; })()`);
  await sleep(150);
  eq((await ev()).title, 'Untitled', 'an emptied name');
  // A memory from the day: its photos, date, place, name and what you gave it.
  await o.change(`const e = d.events.find((x) => x.id === '${id}'); e.title = 'Garden day'; e.notes = 'Sunny'; e.people = ['pdiogo01']; e.tags = ['garden'];`);
  await go();
  const before = await b.ev('__allmylifeUndo.live().events.length');
  await b.click('#daySheet [data-ds-make]');
  await b.waitFor(`!document.querySelector('#popover').hidden && !!document.querySelector('#popover [name="title"]')`, 3000);
  await sleep(400);
  eq(await b.ev(`(() => { const f = document.querySelector('#popover form'); return [f.title.value !== undefined && f.querySelector('[name="title"]').value, f.querySelectorAll('.ph-strip img, .form-photos img, [data-photos] img').length > 0]; })()`), ['Garden day', true], 'the form');
  await o.shot('form');
  await b.ev(`([...document.querySelectorAll('#popover button')].find((x) => x.textContent.trim() === 'Done').click(), 1)`);
  await sleep(500);
  const made = await b.ev(`(() => { const e = __allmylifeUndo.live().events.find((x) => x.title === 'Garden day' && !x.photosDay); return e && [e.start, e.items.slice().sort(), e.place && e.place.name, e.people, e.tags, e.notes]; })()`);
  eq(made, ['2023-05-01', ['phlqa001', 'phlqb001', 'phlqd001'], 'Hackney, United Kingdom', ['pdiogo01'], ['garden'], 'Sunny'], 'the memory');
  eq([await b.ev('__allmylifeUndo.live().events.length'), (await ev()).title], [before + 1, 'Garden day'], 'the day stays');
  await b.key('z', { ctrl: true });
  await sleep(250);
  eq(await b.ev('__allmylifeUndo.live().events.length'), before, 'one Undo takes the memory away');
  // A small window, with a long name.
  await o.change(`d.events.find((x) => x.id === '${id}').title = 'The day we planted every single one of the tomatoes, the beans and the very tall sunflowers';`);
  await b.setSize(760, 640);
  await go();
  await o.shot('small');
  expect(await b.ev(`[...document.querySelectorAll('#daySheet .ds-head button')].every((x) => { const r = x.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })`), 'in a small window a button of the day is cut off');
});

// 37 and 42. Two people with one name, told apart by a word or two; the group of everyone without a relationship.
const same = check('samename', async (b, o) => {
  const w = await library(b, o);
  await o.change(`d.people.push({ id: 'psam0001', name: 'Sam', rel: 'friend' }); d.events.find((e) => e.id === 'mlisbon').people.push('psam0001');`);
  const folk = () => b.ev(`__allmylifeUndo.live().people.map((p) => p.name).filter((x) => /^sam( ·|$)/i.test(x))`);
  const steps = () => b.ev('__allmylifeUndo.steps().past');
  const modal = () => b.ev(`document.querySelector('#modal').hidden ? null : document.querySelector('#modal').innerText.replace(/\\s+/g, ' ').trim()`);
  const press = async (label, root = '#modal') => { await b.ev(`(() => { const x = [...document.querySelectorAll('${root} button')].filter((y) => y.offsetParent).find((y) => y.textContent.trim().startsWith(${J(label)})); if (!x) throw new Error('no button ' + ${J(label)} + ' in: ' + document.querySelector('${root}').innerText); x.click(); return 1; })()`); await sleep(200); };
  const fill = (sel, v) => b.ev(`(() => { const x = document.querySelector(${J(sel)}); if (!x) throw new Error('no ' + ${J(sel)}); x.focus(); x.value = ${J(v)}; x.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
  const openPeople = async () => { await b.ev(`(__allmylifePhotos.close(), 1)`); if (await b.ev(`document.querySelector('#peopleWin').hidden`)) await b.click('#peopleBtn'); await b.waitFor(`!document.querySelector('#peopleWin').hidden`, 3000); };
  const rows = () => b.ev(`[...document.querySelectorAll('#peopleWin .pp-row')].map((x) => x.innerText.replace(/\\s+/g, ' ').trim())`);
  const addOne = async (name) => { await b.click('#peopleWin [data-pp-add]'); await fill('#peopleWin [name="newname"]', name); await b.ev(`(document.querySelector('[data-pp-addform]').requestSubmit(), 1)`); await sleep(200); };

  // The People window: everyone without a relationship is "Everyone else"; a second Sam is asked about.
  await openPeople();
  eq(await b.ev(`[...document.querySelectorAll('#peopleWin .pp-group h3 span')].map((x) => x.textContent)`).then((x) => x.slice(-1)), ['Everyone else'], 'the last group');
  const n = await steps();
  await addOne(' sam ');
  expect(/You already have a Sam/.test(await modal()) && /Is this someone else\\?/.test(await modal()), `adding a second Sam: ${await modal()}`);
  await o.shot('ask');
  await b.click('#modal [data-nm="psam0001"]');
  eq([await modal(), await folk(), await steps(), await b.ev(`document.querySelector('#pplTitle').textContent`)], [null, ['Sam'], n, 'Sam'], 'Open Sam');
  await addOne('Sam');
  await press('Add another Sam');
  expect(/a word or two/.test(await modal()), `with nothing to tell them apart: ${await modal()}`);
  await fill('#modal input', 'school');
  await o.shot('ask-filled');
  await press('Add another Sam');
  eq([await folk(), await steps(), await b.ev(`!!document.querySelector('.pp-form')`)], [['Sam', 'Sam · school'], n + 1, true], 'another Sam');
  // In the form: the name and what tells them apart are two boxes; the first Sam gets one as well.
  eq(await b.ev(`[document.querySelector('.pp-form [name="pname"]').value, document.querySelector('.pp-form [name="which"]').value]`), ['Sam', 'school'], 'the boxes');
  await o.shot('form');
  await b.ev(`(document.querySelector('#peopleWin [data-pp-open="psam0001"]').click(), 1)`);
  await sleep(150);
  await b.ev(`(document.querySelector('#peopleWin [data-pp-edit]').click(), 1)`);
  await sleep(150);
  await fill('.pp-form [name="which"]', 'London');
  await sleep(400);
  eq(await folk(), ['Sam · London', 'Sam · school'], 'both named');
  // The same words for both: said, and not saved.
  await fill('.pp-form [name="which"]', 'School');
  await sleep(400);
  expect(/already/.test(await b.ev(`document.querySelector('.pp-form [data-pp-err]').innerText`)), 'two people with exactly the same name');
  eq(await folk(), ['Sam · London', 'Sam · school'], 'the same words for both');
  await fill('.pp-form [name="which"]', 'London');
  await sleep(400);
  await b.ev(`(document.querySelector('.pp-form [data-pp-done]') || document.querySelector('[data-pp-done]')).click()`);
  await sleep(150);
  eq((await rows()).filter((x) => /Sam( ·|$)/.test(x)), ['S Sam · London 1 memory', 'S Sam · school No memories yet'], 'the list');
  await o.shot('list');
  await w.dark('list');
  // Renaming someone into a name that is taken: it says what to do.
  await b.ev(`(document.querySelector('#peopleWin [data-pp-open="pnobody1"]').click(), 1)`);
  await sleep(100);
  await b.ev(`(document.querySelector('#peopleWin [data-pp-edit]').click(), 1)`);
  await sleep(100);
  eq(await b.ev(`document.querySelector('.pp-form [name="which"]').closest('.field').hidden`), true, 'someone with a name of their own has no such box');
  await fill('.pp-form [name="pname"]', 'Chidinma');
  await sleep(400);
  eq([await b.ev(`document.querySelector('.pp-form [name="which"]').closest('.field').hidden`), /tells them apart/.test(await b.ev(`document.querySelector('.pp-form [data-pp-err]').innerText`)), await b.ev(`__allmylifeUndo.live().people.find((p) => p.id === 'pnobody1').name`)], [false, true, 'Never There'], 'a name that is taken');
  await o.shot('taken');
  await fill('.pp-form [name="which"]', 'work 🌍');
  await sleep(400);
  eq(await b.ev(`__allmylifeUndo.live().people.find((p) => p.id === 'pnobody1').name`), 'Chidinma · work 🌍', 'renamed with a word');
  await fill('.pp-form [name="pname"]', 'Never There');
  await fill('.pp-form [name="which"]', '');
  await sleep(400);
  eq(await b.ev(`__allmylifeUndo.live().people.find((p) => p.id === 'pnobody1').name`), 'Never There', 'and back');
  await b.key('Escape');
  await b.key('Escape');
  await b.ev(`(document.querySelector('#peopleWin [data-pp-close], #peopleWin [data-pp-shut], #peopleWin .x') || { click() {} }).click(), 1`);
  await sleep(200);

  // The memory form: typing "Sam" shows both and picks neither by itself; "Add another Sam…" is last.
  const editForm = async () => { await b.ev(`(__allmylifePhotos.close(), 1)`); await b.ev(`(() => { __allmylifeDayLayer.show(Date.UTC(2019, 5, 1), Date.UTC(2019, 8, 1)); return 1; })()`); await sleep(200); await b.key('n'); await b.waitFor(`!document.querySelector('#popover').hidden`, 3000); await fill('#popover [name="title"]', 'Tea'); await b.ev(`(() => { const x = [...document.querySelectorAll('#popover .add-chip')].find((y) => /People/.test(y.textContent)); if (x) x.click(); return 1; })()`); await sleep(150); };
  await editForm();
  const box = '#popover [data-chips="people"] input';
  const sug = () => b.ev(`[...document.querySelectorAll('#popover [data-chips="people"] .chip-sug button')].map((x) => [x.querySelector('span').textContent, x.classList.contains('hi')])`);
  await fill(box, 'sam');
  await sleep(150);
  eq(await sug(), [['Sam · London', false], ['Sam · school', false], ['Sam Whitfield', false], ['Add another Sam…', false]], 'typing Sam');
  await o.shot('pick');
  await b.key('Enter');
  await sleep(100);
  eq([(await sug())[0], await b.ev(`document.querySelectorAll('#popover [data-chips="people"] .chip-tag').length`)], [['Sam · London', true], 0], 'the first Enter only marks one');
  await b.key('ArrowDown');
  await b.key('Enter');
  await sleep(150);
  eq(await b.ev(`[...document.querySelectorAll('#popover [data-chips="people"] .chip-tag')].map((x) => x.firstChild.textContent)`), ['Sam · school'], 'chosen');
  await fill(box, 'Sam');
  await sleep(100);
  await press('Add another Sam…', '#popover');
  expect(/You already have 2 people called Sam/.test(await modal()), `a third Sam: ${await modal()}`);
  await fill('#modal input', 'gym');
  await o.shot('third');
  await press('Add another Sam');
  eq([await b.ev(`document.querySelector('#popover').hidden`), await b.ev(`[...document.querySelectorAll('#popover [data-chips="people"] .chip-tag')].map((x) => x.firstChild.textContent)`)], [false, ['Sam · school', 'Sam · gym']], 'the third is in the memory, and the form is still open');
  // Left in the box on the way out: it asks which.
  await fill(box, 'Sam');
  await press('Done', '#popover');
  expect(/Which Sam\\?/.test(await b.ev(`(document.querySelector('#popover .form-ask') || {}).innerText || ''`)), `leaving with “Sam” typed: ${await b.ev(`document.querySelector('#popover').innerText`)}`);
  await press('Leave out', '#popover');
  await sleep(300);
  eq(await b.ev(`__allmylifeUndo.live().events.find((e) => e.title === 'Tea').people.length`), 2, 'the memory’s people');

  // In the library: typing Sam marks nobody by itself, and another Sam goes on the photo in one step.
  await w.open('all');
  await w.pick(['phlda001']);
  await w.press('details');
  await w.choose('People and tags');
  await fill('#pwTag', 'Sam');
  await sleep(250);
  eq(await b.ev(`[[...document.querySelectorAll('#pwHits [data-hit]')].map((x) => x.querySelector('span:not(.pw-av)').textContent).slice(0, 5).sort(), document.querySelectorAll('#pwHits .hi').length]`), [['Sam Whitfield', 'Sam · London', 'Sam · gym', 'Sam · school', 'Add another Sam…'].sort(), 0], 'typing Sam in the library');
  await o.shot('tag');
  const m = await steps();
  await b.ev(`([...document.querySelectorAll('#pwHits [data-hit]')].find((x) => /another/.test(x.textContent)).click(), 1)`);
  await sleep(200);
  await fill('#modal input', 'neighbour');
  await press('Add another Sam');
  await b.waitFor(`__allmylifeUndo.live().people.some((p) => p.name === 'Sam · neighbour')`, 4000);
  await sleep(300);
  eq([(await folk()).length, await steps()], [4, m + 1], 'another Sam on a photo');
  await b.key('z', { ctrl: true });
  await b.waitFor(`!__allmylifeUndo.live().people.some((p) => p.name === 'Sam · neighbour')`, 4000);
  // Arabic: the same way, and saved and read again as it was.
  await o.change(`d.people.push({ id: 'psamar01', name: 'سامي' });`);
  await openPeople();
  await addOne('سامي');
  await fill('#modal input', 'المدرسة');
  await o.shot('arabic');
  await press('Add another');
  await b.ev('__allmylifeUndo.save().then(() => 1)');
  expect(JSON.stringify(await b.ev(`fetch('/api/data').then((r) => r.json())`)).includes('سامي · المدرسة'), 'not saved');
});

// What stands beside someone's name says when, not two things that don't add up.
const since = check('personwhen', async (b, o) => {
  await library(b, o);
  const y = new Date().getFullYear();
  await o.change(`${memory('msince1', 'First', '[]', `, start: '2013-05-01', people: ['pnobody1']`)}`);
  const says = async (id) => { await b.ev(`(__allmylifePhotos.close(), __allmylifeUndo.filter(null), __allmylifeUndo.filter({ type: 'person', id: '${id}' }), 1)`); await sleep(250); return b.ev(`document.querySelector('#filterBar').innerText.replace(/\\s+/g, ' ')`); };
  let t = await says('pnobody1');
  expect(/in 2013/.test(t) && !/since/.test(t), `one memory, in 2013: ${t}`);
  await o.change(`${memory('msince2', 'Last', '[]', `, start: '2018-05-01', people: ['pnobody1']`)}`);
  t = await says('pnobody1');
  expect(/2013 to 2018/.test(t) && !/5 years|since/.test(t), `memories from 2013 to 2018: ${t}`);
  await o.change(`${memory('msince3', 'Now', '[]', `, start: '${y}-01-01', people: ['pnobody1']`)}`);
  t = await says('pnobody1');
  expect(/since 2013/.test(t) && !/ to /.test(t), `memories until this year: ${t}`);
});

// ── Faults found by the first review of this group (30 Dec 2026), each seen failing here before it was put right.
// Every fault is tried, and all that fail are named at once.
// (ALLMYLIFE_FAULT=words: only the faults with those words in their name.)
const faults = (name, fn) => check(name, async (b, o) => {
  const bad = [];
  let n = 0;
  await fn(b, o, async (what, run) => {
    if (process.env.ALLMYLIFE_FAULT && !what.includes(process.env.ALLMYLIFE_FAULT)) return;
    n++;
    try { await run(); } catch (err) { bad.push(`${what}: ${String(err.message).split('\n')[0].slice(0, 300)}`); }
  });
  expect(n, `no fault has “${process.env.ALLMYLIFE_FAULT}” in its name`);
  expect(!bad.length, `${bad.length} wrong:\n    ${bad.join('\n    ')}`);
});

const dayFaults = faults('dayfaults', async (b, o, one) => {
  await library(b, o);
  await o.put([photo('phlqa001', '2023-05-01', { place: 'Grandma’s garden' }), photo('phlqc001', '2023-05-02')]);
  await b.waitFor(`__allmylifeUndo.data().events.some((e) => e.photosDay === '2023-05-01')`, 9000);
  const id = 'photos-2023-05-01';
  const title = () => b.ev(`(__allmylifeUndo.live().events.find((e) => e.id === '${id}') || { title: null }).title`);
  const undo = () => b.ev('Promise.resolve(__allmylifeUndo.undo()).then(() => 1)').then(() => sleep(250));
  const field = '#daySheet [data-ds-namein]';
  const shut = async () => { await b.ev(`(() => { const x = document.querySelector('#daySheet [data-ds-close]'); if (x && !document.querySelector('#daySheet').hidden) x.click(); return 1; })()`); await sleep(150); };
  const go = async () => {
    await b.ev('(__allmylifePhotos.close(), 1)');
    await b.key('Escape');
    await b.ev(`(__allmylifeDayLayer.show(Date.UTC(2023, 3, 20), Date.UTC(2023, 4, 12)), 1)`);
    await sleep(150);
    await b.ev(`(document.querySelector('#lanes [data-ev="${id}"]').focus(), 1)`);
    await b.key('Enter');
    await b.waitFor(`!document.querySelector('#daySheet').hidden`, 3000);
  };
  const type = (v) => b.ev(`(() => { const o = document.querySelector('#daySheet [data-ds-name]'); if (o) o.click(); const i = document.querySelector('${field}'); i.value = ${J(v)}; i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
  const save = () => b.ev(`(document.querySelector('[data-ds-nameform]').requestSubmit(), 1)`).then(() => sleep(200));
  await one('Undo while the name is open again', async () => {
    await go();
    await type('First name');
    await save();
    await b.click('#daySheet [data-ds-name]');
    await undo();
    eq(await title(), 'Untitled', 'after Undo');
    await shut();
    eq(await title(), 'Untitled', 'after closing the day');
  });
  await one('Undo takes back a name that was being typed, not the step before it', async () => {
    await o.change(`d.events.find((e) => e.id === 'mlisbon').notes = 'step before';`);
    await go();
    await type('Half typed');
    await undo();
    eq([await title(), await b.ev(`__allmylifeUndo.live().events.find((e) => e.id === 'mlisbon').notes`)], ['Untitled', 'step before'], 'after Undo');
    await shut();
    eq(await title(), 'Untitled', 'after closing the day');
  });
  await one('The details form opened while the name is being typed', async () => {
    await go();
    await type('Typed in the sheet');
    await b.ev(`(() => { const m = document.querySelector('#lanes [data-ev="${id}"]').getBoundingClientRect(); window.__at = { x: m.x + m.width / 2, y: m.y + m.height / 2 }; return 1; })()`);
    const at = await b.ev('window.__at');
    for (const t of ['mousePressed', 'mouseReleased']) await b.cdp('Input.dispatchMouseEvent', { type: t, x: at.x, y: at.y, button: 'right', clickCount: 1 });
    await sleep(200);
    await b.ev(`([...document.querySelectorAll('#ctxMenu button')].find((x) => /^Edit/.test(x.textContent.trim())).click(), 1)`);
    await b.waitFor(`!document.querySelector('#popover').hidden && !!document.querySelector('#popover [name="title"]')`, 3000);
    eq(await b.ev(`document.querySelector('#popover [name="title"]').value`), 'Typed in the sheet', 'the form');
    // Emptied in the form: its own words again, as in the sheet.
    await b.ev(`(() => { const i = document.querySelector('#popover [name="title"]'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    await sleep(300);
    await b.ev(`([...document.querySelectorAll('#popover button')].find((x) => x.textContent.trim() === 'Done').click(), 1)`);
    await sleep(300);
    eq(await title(), 'Untitled', 'a name emptied in the form');
    await shut();
    eq(await title(), 'Untitled', 'and after closing the day');
  });
  await o.change(`d.events.find((e) => e.id === '${id}').title = 'Untitled'`);
  await one('A place without a spot on the map', async () => {
    await o.change(`d.events.find((e) => e.id === '${id}').place = { name: 'Grandma’s garden', lat: null, lon: null, cc: '' }`);
    await go();
    await b.click('#daySheet [data-ds-make]');
    await b.waitFor(`!document.querySelector('#popover').hidden && !!document.querySelector('#popover [name="title"]')`, 3000);
    await sleep(300);
    expect(/Grandma’s garden/.test(await b.ev(`document.querySelector('#popover').innerText + [...document.querySelectorAll('#popover input')].map((x) => x.value).join()`)), 'the form lacks the place');
    await b.ev(`([...document.querySelectorAll('#popover button')].find((x) => /^Discard/.test(x.textContent.trim())).click(), 1)`);
    await sleep(200);
    await b.ev(`(() => { const x = [...document.querySelectorAll('#modal button')].find((y) => y.offsetParent && /Discard/.test(y.textContent)); if (x) x.click(); return 1; })()`);
    await sleep(200);
    await o.change(`d.events.find((e) => e.id === '${id}').place = null`);
  });
  await one('The last photo leaves the day while its name is being typed', async () => {
    await go();
    await type('Kept name');
    await b.ev(`__allmylifeUndo.lib.change('Off', [['set', 'phlqa001', 'on_timeline', 0]]).then(() => 1)`);
    await sleep(400);
    await shut();
    eq(await title(), 'Kept name', 'the day');
  });
  await one('Another window changed the timeline while a name was being typed', async () => {
    await b.ev(`__allmylifeUndo.lib.change('On', [['set', 'phlqa001', 'on_timeline', 1]]).then(() => 1)`);
    await sleep(300);
    await go();
    await type('Mine, half typed');
    await b.ev('__allmylifeUndo.save().then(() => 1)');
    await b.ev(`(async () => { const d = await (await fetch('api/data')).json(); d.events.find((e) => e.id === '${id}').title = 'From the other window'; const at = new Date(Date.now() + 1000).toISOString(); const base = d.updatedAt; d.updatedAt = at; const r = await fetch('api/data', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Base': base }, body: JSON.stringify(d) }); window.__put = r.status; document.dispatchEvent(new Event('visibilitychange')); return 1; })()`);
    await sleep(500);
    eq(await b.ev(`(document.querySelector('${field}') || {}).value`), 'Mine, half typed', 'what was typed');
    expect((await title()) !== 'From the other window', 'the timeline was replaced under the name being typed');
    await b.key('Escape');
    await b.ev(`(document.dispatchEvent(new Event('visibilitychange')), 1)`);
    await sleep(500);
    eq(await title(), 'From the other window', 'read in once nothing is typed any more');
  });
  // ── found by the second review
  const reset = async (t = 'Untitled') => { await b.key('Escape'); await shut(); await o.change(`d.events.find((e) => e.id === '${id}').title = ${J(t)}`); };
  const modal = () => b.ev(`document.querySelector('#modal').hidden ? '' : document.querySelector('#modal').innerText.replace(/\\s+/g, ' ').trim()`);
  await one('Closing the app didn’t work, with the box open and nothing typed yet', async () => {
    await reset('Old name');
    await go();
    await b.click('#daySheet [data-ds-name]');
    await b.ev('__allmylifePrepareToClose().then(() => 1)');
    await sleep(200);
    await type('Typed afterwards');
    await save();
    eq(await title(), 'Typed afterwards', 'the name typed after it');
  });
  await one('The day is deleted while its name is being typed', async () => {
    await reset();
    await go();
    await type('Named, then gone');
    const at = await b.ev(`(() => { const m = document.querySelector('#lanes [data-ev="${id}"]').getBoundingClientRect(); return { x: m.x + m.width / 2, y: m.y + m.height / 2 }; })()`);
    for (const t of ['mousePressed', 'mouseReleased']) await b.cdp('Input.dispatchMouseEvent', { type: t, x: at.x, y: at.y, button: 'right', clickCount: 1 });
    await sleep(200);
    const del = `[...document.querySelectorAll('#ctxMenu button')].find((x) => /^(Delete|Take)/.test(x.textContent.trim()))`;
    expect(await b.ev(`!!${del}`), `the menu: ${await b.ev(`document.querySelector('#ctxMenu').innerText.replace(/\\s+/g, ' ')`)}, at ${J(at)}, over ${await b.ev(`document.elementFromPoint(${at.x}, ${at.y}).outerHTML.slice(0, 120)`)}`);
    await b.ev(`(${del}.click(), 1)`);
    await b.waitFor(`!__allmylifeUndo.live().events.some((e) => e.id === '${id}')`, 4000);
    await sleep(200);
    await undo();
    eq(await title(), 'Named, then gone', 'after Undo');
  });
  await one('A name begun while Undo waits for the library', async () => {
    await reset();
    await b.ev(`__allmylifeUndo.lib.change('Off', [['set', 'phlqc001', 'on_timeline', 0]]).then(() => 1)`);
    await go();
    // (In one go: the library may answer before a second message gets here.)
    await b.ev(`(() => { window.__u = Promise.resolve(__allmylifeUndo.undo()); document.querySelector('#daySheet [data-ds-name]').click(); const i = document.querySelector('${field}'); i.value = 'Begun meanwhile'; i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    await b.ev('window.__u.then(() => 1)');
    await sleep(250);
    eq([await b.ev(`(document.querySelector('${field}') || {}).value`), (await b.ev(`__allmylifeUndo.lib.item('phlqc001')`)).on_timeline], ['Begun meanwhile', 0], 'the name, and what Undo was to take back');
    expect(/Nothing was undone/.test(await b.ev(`document.querySelector('#toast').innerText`)), 'nothing says why');
    await shut();
    eq(await title(), 'Begun meanwhile', 'the day');
  });
  await one('Another window changed something else while a name was being typed', async () => {
    await reset();
    await go();
    await type('Mine, not lost');
    await b.ev('__allmylifeUndo.save().then(() => 1)');
    await b.ev(`(async () => { const d = await (await fetch('api/data')).json(); d.events.find((e) => e.id === 'mlisbon').notes = 'From the other window'; const base = d.updatedAt; d.updatedAt = new Date(Date.now() + 1000).toISOString(); await fetch('api/data', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Base': base }, body: JSON.stringify(d) }); document.dispatchEvent(new Event('visibilitychange')); return 1; })()`);
    await sleep(600);
    eq(await b.ev(`(document.querySelector('${field}') || {}).value`), 'Mine, not lost', 'what was typed');
    await save();
    await b.ev('__allmylifeUndo.save().then(() => 1)');
    await sleep(300);
    eq([await modal(), await title(), await b.ev(`fetch('api/data').then((r) => r.json()).then((d) => [d.events.find((e) => e.id === 'mlisbon').notes, d.events.find((e) => e.id === '${id}').title])`)], ['', 'Mine, not lost', ['From the other window', 'Mine, not lost']], 'both changes, without a question');
  });
  await one('A backup is restored while a name is being typed', async () => {
    await reset();
    await b.ev('__allmylifeUndo.save().then(() => 1)');
    await b.ev(`(() => { const d = __allmylifeUndo.lib.file(); delete d.libraryId; window.__backup = new File([JSON.stringify(d)], 'allmylife.json'); return 1; })()`);
    await go();
    await type('Before the backup');
    await b.ev(`(() => { const i = document.querySelector('#importFile'); const t = new DataTransfer(); t.items.add(window.__backup); i.files = t.files; i.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
    await b.waitFor(`document.querySelector('#modal [data-yes]')`, 8000);
    await b.ev(`(document.querySelector('#modal [data-yes]').click(), 1)`);
    await b.waitFor(`__allmylifeUndo.labels().slice(-1)[0] === 'Restore a backup'`, 15000);
    await sleep(500);
    eq(await title(), 'Untitled', 'the backup’s own day');
    await undo();
    await sleep(300);
    eq(await title(), 'Before the backup', 'after Undo');
  });
  // ── found by the third review
  await one('A name begun while the day is on its way out', async () => {
    await reset();
    await go();
    const at = await b.ev(`(() => { const m = document.querySelector('#lanes [data-ev="${id}"]').getBoundingClientRect(); return { x: m.x + m.width / 2, y: m.y + m.height / 2 }; })()`);
    for (const t of ['mousePressed', 'mouseReleased']) await b.cdp('Input.dispatchMouseEvent', { type: t, x: at.x, y: at.y, button: 'right', clickCount: 1 });
    await sleep(200);
    // (In one go: the library may answer before a second message gets here.)
    await b.ev(`(() => { [...document.querySelectorAll('#ctxMenu button')].find((x) => /^(Delete|Take)/.test(x.textContent.trim())).click(); document.querySelector('#daySheet [data-ds-name]').click(); const i = document.querySelector('${field}'); i.value = 'Begun too late 🌸'; i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    await b.waitFor(`!__allmylifeUndo.live().events.some((e) => e.id === '${id}')`, 4000);
    await sleep(200);
    await undo();
    eq(await title(), 'Begun too late 🌸', 'after Undo');
  });
  await one('A name begun while the app is closing', async () => {
    await reset();
    await go();
    await b.ev(`(() => { __allmylifeUndo.lib.change('Slow', [['set', 'phlqc001', 'caption', 'slow']]); window.__c = __allmylifePrepareToClose(); document.querySelector('#daySheet [data-ds-name]').click(); const i = document.querySelector('${field}'); i.value = 'أمّي'; i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    const ok = await b.ev('window.__c');
    const saved = await b.ev(`fetch('api/data').then((r) => r.json()).then((d) => d.events.find((e) => e.id === '${id}').title)`);
    expect(!ok || saved === 'أمّي', `it says the app can close, and the name on disk is ${saved}`);
  });
  await one('Another window restored another life while a name was being typed', async () => {
    await reset();
    await go();
    await type('Typed here');
    await b.ev('__allmylifeUndo.save().then(() => 1)');
    // (What the other window saved: another timeline with another library, without this day.)
    await b.ev(`(() => { const f = window.fetch; window.__f = f; window.__asked = []; window.fetch = async (u, o) => { if (/^api\\/library/.test(u)) window.__asked.push(u); const r = await f(u, o); if (u !== 'api/data' || (o && o.method)) return r; const d = await r.json(); d.libraryId = 'anotherlibrary01'; d.libRestored = 'anotherrestore1'; d.events = []; d.updatedAt = new Date(Date.now() + 5000).toISOString(); return new Response(JSON.stringify(d), { headers: { 'X-AllMyLife-Print': 'other' } }); }; document.dispatchEvent(new Event('visibilitychange')); return 1; })()`);
    await sleep(500);
    const asked = await b.ev('(window.fetch = window.__f, window.__asked)');
    eq([await b.ev(`(document.querySelector('${field}') || {}).value`), asked], ['Typed here', []], 'what was typed, and what was read of the other library for this timeline');
    await shut();
  });
});

const stackFaults = faults('stackfaults', async (b, o, one) => {
  await o.lib();
  await o.change(`${PHOTOS_LAYER} d.events = [];`);
  const items = [];
  for (let i = 0; i < 31; i++) items.push(photo(`psa${i}`, `2016-03-${String(i + 1).padStart(2, '0')}`));
  for (let i = 0; i < 9; i++) items.push(photo(`psb${i}`, '2016-03-20'));
  items.push(photo('psc0', '2016-06-02', {}, 'psc0'));
  await o.put(items);
  await b.waitFor(`__allmylifeUndo.data().events.filter((e) => e.photosDay).length >= 32`, 9000);
  const stacks = () => b.ev(`[...document.querySelectorAll('#lanes [data-dl="l_ph"][data-dlm]')].map((g) => ({ n: [...g.querySelectorAll('text')].map((t) => t.textContent).join(), tip: g.dataset.tip, say: g.getAttribute('aria-label'), img: (g.querySelector('image') || { getAttribute: () => '' }).getAttribute('href'), op: g.getAttribute('opacity') }))`);
  const seek = async (q) => { await b.ev(`(() => { const i = document.querySelector('#search'); i.value = ${J(q)}; i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`); await sleep(400); };
  await one('A stack opens again and again until its days show', async () => {
    await b.setSize(560, 800);
    await sleep(200);
    await o.show(Date.UTC(2015, 0, 1), Date.UTC(2017, 11, 31));
    for (let i = 0; i < 7 && (await stacks()).length; i++) {
      await b.ev(`(() => { const all = [...document.querySelectorAll('#lanes [data-dl="l_ph"][data-dlm]')].filter((g) => { const r = g.getBoundingClientRect(); return r.right > 150 && r.left < innerWidth; }); all[0].focus(); return 1; })()`);
      await b.key('Enter');
      await sleep(600);
    }
    const left = await stacks();
    eq([left.length, await b.ev(`document.querySelectorAll('#lanes [data-ev^="photos-2016-03"]').length > 0`)], [0, true], `stacks still there after 7 times (${J(left.map((x) => x.tip))})`);
    expect(await b.ev(`document.activeElement !== document.body`), 'the keyboard is on nothing');
  });
  await b.setSize(1400, 900);
  await one('A search shows a found day’s picture and says what the number is', async () => {
    await o.change(`d.events.find((e) => e.photosDay === '2016-03-05').title = 'Cherry picking';`);
    await seek('cherry');
    await o.show(Date.UTC(2010, 0, 1), Date.UTC(2020, 11, 31));
    await b.ev('__allmylifeDayLayer.renderMs()');
    const lit = (await stacks()).filter((x) => !x.op);
    const want = await b.ev(`(__allmylifeUndo.lib.item('psa4') || {}).thumb || 'psa4'`);
    eq([lit.length, lit[0] && lit[0].n], [1, '1'], 'the stack that has it');
    expect(lit[0].img.includes(want.split('/').pop()), `it shows ${lit[0].img}, not the found day’s ${want}`);
    expect(/1 photo on 1 day/.test(lit[0].tip) && /1 photo on 1 day/.test(lit[0].say), `it says ${lit[0].tip} and ${lit[0].say}`);
    await seek('');
  });
  await one('A photo day without pictures of its own counts for nothing in a search', async () => {
    await o.change(`d.events.find((e) => e.photosDay === '2016-03-05').title = 'Untitled'; d.events.push({ id: 'photos-2016-03-32', layerId: 'l_ph', kind: 'moment', photosDay: '2016-02-28', title: 'Empty but named', start: '2016-02-28', people: [], tags: ['zz'], notes: '', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });`);
    await o.show(Date.UTC(2010, 0, 1), Date.UTC(2020, 11, 31));
    const all = (await stacks()).reduce((n, x) => n + (+x.n || 0), 0);
    await seek('2016');
    await b.ev('__allmylifeDayLayer.renderMs()');
    const found = (await stacks()).filter((x) => !x.op).reduce((n, x) => n + (+x.n || 0), 0);
    expect(found <= all, `${found} found of ${all}`);
    await seek('');
  });
  await one('Beside an open day the photos can still be recognised', async () => {
    await b.setSize(900, 800);
    await o.show(Date.UTC(2016, 2, 14), Date.UTC(2016, 2, 24));
    await b.ev(`(document.querySelector('#lanes [data-ev="photos-2016-03-20"]').focus(), 1)`);
    await b.key('Enter');
    await sleep(500);
    const small = await b.ev(`[...document.querySelectorAll('#lanes [data-ev^="photos-2016-03"]')].map((g) => { const i = g.querySelector('image'); return i ? Math.round(i.getBoundingClientRect().width) : 0; })`);
    await o.shot('beside');
    expect(small.length && small.every((w) => w >= 28), `a photo beside an open day is a speck: ${J(small)}`);
    await b.key('Escape');
    await b.setSize(1400, 900);
  });
  await one('A picture of some years counts only the photos of those years', async () => {
    const more = [];
    for (let i = 0; i < 5; i++) more.push(photo(`psd${i}`, `1992-0${i + 2}-03`));
    for (let i = 0; i < 2; i++) more.push(photo(`pse${i}`, `1993-0${i + 2}-03`));
    await o.put(more, 0);
    await b.waitFor(`__allmylifeUndo.data().events.some((e) => e.photosDay === '1993-03-03')`, 6000);
    await o.change(`d.settings.startYear = 1993; d.settings.endYear = 2022;`);
    await b.ev(`(() => { const I = window.Image; window.__imgs = []; window.Image = function () { const x = new I(); window.__imgs.push(x); return x; }; window.__image = I; window.__svg = () => (window.__imgs.map((x) => x.src).find((x) => x.startsWith('data:image/svg')) || ''); [...document.querySelectorAll('header button')].find((x) => /^Explore/.test(x.textContent.trim())).click(); return 1; })()`);
    await sleep(150);
    await b.ev(`([...document.querySelectorAll('button')].find((x) => x.offsetParent && /^Snapshot/.test(x.textContent.trim())).click(), 1)`);
    await b.waitFor('window.__svg().length > 100', 8000);
    const tips = await b.ev(`(() => { window.Image = window.__image; const d = new DOMParser().parseFromString(decodeURIComponent(window.__svg().split('utf-8,')[1]), 'image/svg+xml'); return [...d.querySelectorAll('[data-dlm]')].map((g) => [...g.querySelectorAll('text')].map((t) => t.textContent).join()); })()`);
    expect(tips.includes('2') && !tips.includes('7'), `the stacks’ numbers: ${J(tips)}`);
    await b.waitFor(`!document.querySelector('#modal [data-dl]').disabled`, 8000);
    await b.click('#modal [data-close]');
    await o.change(`d.settings.startYear = null; d.settings.endYear = null;`);
  });
  await one('A label of the timeline never lies over an open menu', async () => {
    await o.show(Date.UTC(2016, 2, 14), Date.UTC(2016, 2, 24));
    await sleep(300);
    const at = (d) => b.ev(`(() => { const r = document.querySelector('#lanes [data-ev="photos-2016-03-${d}"]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    const p = await at(16);
    for (const type of ['mousePressed', 'mouseReleased']) await b.cdp('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'right', clickCount: 1 });
    await sleep(200);
    expect(await b.ev(`!document.querySelector('#ctxMenu').hidden`), 'no menu');
    await b.hover(await at(15));
    await sleep(500);
    expect(await b.ev(`document.querySelector('#tooltip').hidden`), 'the label is back over the menu');
    await b.key('Escape');
  });
  // ── found by the second review
  await one('A search shows the found import’s own picture, and opens on the found days', async () => {
    const at = `createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()`;
    await o.put([photo('psf0', '2008-12-09', { on_timeline: 0 }), photo('psf1', '2008-12-09', { on_timeline: 0 }), photo('psf2', '2008-08-20')]);
    await b.waitFor(`__allmylifeUndo.data().events.some((e) => e.photosDay === '2008-08-20')`, 6000);
    await o.change(`const day = (id, kind, items, title) => d.events.push({ id, layerId: 'l_ph', kind: 'moment', title, start: '2008-12-09', people: [], tags: [], notes: '', items, source: { kind, part: 'media', day: '2008-12-09' }, ${at} }); day('imfb', 'facebook', ['psf0'], 'From one'); day('imig', 'instagram', ['psf1'], 'Sunset regatta');`);
    await seek('regatta');
    await o.show(Date.UTC(1990, 0, 1), Date.UTC(2026, 11, 31));
    await b.ev('__allmylifeDayLayer.renderMs()');
    const lit = (await stacks()).filter((x) => !x.op);
    const want = await b.ev(`__allmylifeUndo.lib.item('psf1').thumb`);
    eq([lit.length, lit[0] && lit[0].n], [1, '1'], 'the stack that has it');
    expect(lit[0].img.includes(want.split('/').pop()), `it shows ${lit[0].img}, not ${want}`);
    await b.ev(`(([...document.querySelectorAll('#lanes [data-dl="l_ph"][data-dlm]')].find((g) => !g.getAttribute('opacity'))).focus(), 1)`);
    await b.key('Enter');
    await sleep(700);
    const v = await b.ev('__allmylifeDayLayer.view()');
    expect(v.start < Date.UTC(2008, 11, 9) && v.end > Date.UTC(2008, 11, 10) && v.end - v.start < 90 * 864e5, `it opened on ${new Date(v.start).toISOString()} to ${new Date(v.end).toISOString()}`);
    await seek('');
  });
  await one('A stack with days far apart opens on one of them', async () => {
    await o.put([photo('psg0', '2005-07-02'), photo('psg1', '2005-07-30'), photo('psg2', '2005-10-10')]);
    await b.waitFor(`__allmylifeUndo.data().events.some((e) => e.photosDay === '2005-10-10')`, 6000);
    await b.setSize(900, 800);
    await o.show(Date.UTC(2005, 9, 5), Date.UTC(2005, 9, 20));
    await b.ev(`(document.querySelector('#lanes [data-ev="photos-2005-10-10"]').focus(), 1)`);
    await b.key('Enter');
    await sleep(500);
    await o.show(Date.UTC(2005, 5, 30), Date.UTC(2005, 7, 1));
    const n = (await stacks()).length;
    eq(n, 1, 'one stack of the two days');
    await b.ev(`(document.querySelector('#lanes [data-dl="l_ph"][data-dlm]').focus(), 1)`);
    await b.key('Enter');
    await sleep(700);
    const m = await b.ev(`[...document.querySelectorAll('#lanes [data-ev^="photos-2005-07"], #lanes [data-dl="l_ph"][data-dlm]')].length`);
    expect(m > 0, 'an empty stretch: neither day shows');
    expect(await b.ev(`!!document.activeElement.closest('#lanes [data-ev], #lanes [data-dlm]')`), `the keyboard is on ${await b.ev('document.activeElement.id || document.activeElement.tagName')}`);
    await b.ev(`(document.querySelector('#daySheet [data-ds-close]').click(), 1)`);
    await b.setSize(1400, 900);
  });
  await one('The keyboard stays with its own layer when a stack goes', async () => {
    await o.change(`d.layers.push({ id: 'l_ph2', name: 'More photos', icon: '', glyph: 'camera', color: '#7d3f78', kind: 'moment', size: 32 }); for (let i = 0; i < 6; i++) d.events.push({ id: 'mm' + i, layerId: 'l_ph2', kind: 'moment', title: 'More ' + i, start: '2012-04-0' + (i + 1), people: [], tags: [], notes: '', items: ['psb' + i], source: { kind: 'tumblr', part: 'media', day: '2012-04-0' + (i + 1) }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });`);
    const life = () => o.show(Date.UTC(2000, 0, 1), Date.UTC(2026, 11, 31));
    await life();
    await b.ev(`(document.querySelector('#lanes [data-dl="l_ph"][data-dlm]').focus(), 1)`);
    await b.key('Enter');
    await sleep(700);
    await life();
    await b.ev(`(document.querySelector('#lanes [data-dl="l_ph2"][data-dlm]').focus(), 1)`);
    await o.show(Date.UTC(2012, 2, 28), Date.UTC(2012, 3, 20));
    eq(await b.ev(`(() => { const a = document.activeElement; const g = a.closest('[data-ev], [data-dlm]'); return !g ? a.id || a.tagName : g.dataset.dl || (__allmylifeUndo.live().events.find((e) => e.id === g.dataset.ev) || {}).layerId; })()`), 'l_ph2', 'where the keyboard is');
    await life();
    await b.ev(`(document.querySelector('#lanes [data-dl="l_ph2"][data-dlm]').focus(), 1)`);
    await o.show(Date.UTC(1996, 2, 28), Date.UTC(1996, 3, 20));
    expect(await b.ev(`document.activeElement !== document.body`), 'with nothing left to go to, the keyboard is lost');
    await o.change(`d.layers = d.layers.filter((l) => l.id !== 'l_ph2'); d.events = d.events.filter((e) => e.layerId !== 'l_ph2');`);
  });
  await one('A picture of one year holds that year, and its heading counts it', async () => {
    await o.change(`d.settings.startYear = 1992; d.settings.endYear = 1992; d.settings.birth = '';`);
    await b.ev(`(() => { const I = window.Image; window.__imgs = []; window.Image = function () { const x = new I(); window.__imgs.push(x); return x; }; window.__image = I; window.__svg = () => (window.__imgs.map((x) => x.src).find((x) => x.startsWith('data:image/svg')) || ''); [...document.querySelectorAll('header button')].find((x) => /^Explore/.test(x.textContent.trim())).click(); return 1; })()`);
    await sleep(150);
    await b.ev(`([...document.querySelectorAll('button')].find((x) => x.offsetParent && /^Snapshot/.test(x.textContent.trim())).click(), 1)`);
    await b.waitFor('window.__svg().length > 100', 8000);
    const t = await b.ev(`(() => { window.Image = window.__image; const d = new DOMParser().parseFromString(decodeURIComponent(window.__svg().split('utf-8,')[1]), 'image/svg+xml'); return [...d.querySelectorAll('text')].map((x) => x.textContent); })()`);
    await b.waitFor(`!document.querySelector('#modal [data-dl]').disabled`, 8000);
    await b.click('#modal [data-close]');
    await o.change(`d.settings.startYear = null; d.settings.endYear = null;`);
    const head = t.find((x) => /layers?$/.test(x));
    const n = await b.ev(`__allmylifeUndo.live().events.filter((e) => (e.start || '').startsWith('1992')).length`);
    expect(!t.some((x) => /199[34]/.test(x)), `other years in it: ${J(t.filter((x) => /199\d/.test(x)))}`);
    expect(new RegExp(`· +${n} `).test(head), `${n} days in 1992, and it says ${head}`);
  });
  await one('A chapter’s label never lies over an open menu', async () => {
    await o.change(`d.chapters.push({ id: 'chtip001', name: 'A chapter', start: '2016-01-01', end: '2016-12-31', color: '#3f7d78' });`);
    await o.show(Date.UTC(2016, 2, 14), Date.UTC(2016, 2, 24));
    await sleep(200);
    const at = (sel) => b.ev(`(() => { const r = document.querySelector('${sel}').getBoundingClientRect(); return { x: Math.min(innerWidth - 60, r.x + Math.min(r.width / 2, 500)), y: r.y + r.height / 2 }; })()`);
    const p = await at('#lanes [data-ev="photos-2016-03-16"]');
    for (const type of ['mousePressed', 'mouseReleased']) await b.cdp('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'right', clickCount: 1 });
    await sleep(200);
    expect(await b.ev(`!document.querySelector('#ctxMenu').hidden`), 'no menu');
    const q = { x: 700, y: (await at('#chapters [data-ch="chtip001"]')).y };
    await b.hover(q);
    await sleep(400);
    expect(await b.ev(`document.querySelector('#tooltip').hidden`), 'the chapter’s label shows');
    await b.key('Escape');
  });
  await one('A tall menu with menus beside it, in a low window', async () => {
    await b.setSize(1000, 330);
    await o.show(Date.UTC(2016, 2, 14), Date.UTC(2016, 2, 24));
    await sleep(300);
    await b.ev(`(() => { const g = document.querySelector('#lanes [data-ev="photos-2016-03-16"]'); g.focus(); g.dispatchEvent(new KeyboardEvent('keydown', { key: 'ContextMenu', bubbles: true })); return 1; })()`);
    await sleep(200);
    const r = await b.ev(`(() => { const m = document.querySelector('#ctxMenu'); const q = m.getBoundingClientRect(); const l = [...m.children].filter((x) => x.matches('button')).pop(); l.scrollIntoView({ block: 'nearest' }); const z = l.getBoundingClientRect(); return [q.top >= 0 && q.bottom <= innerHeight, z.top >= 0 && z.bottom <= innerHeight]; })()`);
    eq(r, [true, true], 'the menu, and its last row, are inside the window');
    await b.ev(`(document.querySelector('#ctxMenu .ctx-sub > button').click(), 1)`);
    await sleep(200);
    const s = await b.ev(`(() => { const i = document.querySelector('#ctxMenu .ctx-sub .inner'); const f = i.querySelector('button'); f.scrollIntoView({ block: 'nearest' }); const z = f.getBoundingClientRect(); const e = document.elementFromPoint(z.x + 12, z.y + z.height / 2); return !!e && f.contains(e); })()`);
    eq(s, true, 'the first choice of the menu in it can be clicked');
    await o.shot('tallmenu');
    await b.key('Escape');
    await b.setSize(1400, 900);
  });
  // ── found by the third review
  const snapTexts = async () => {
    await b.ev(`(() => { const I = window.Image; window.__imgs = []; window.Image = function () { const x = new I(); window.__imgs.push(x); return x; }; window.__image = I; window.__svg = () => (window.__imgs.map((x) => x.src).find((x) => x.startsWith('data:image/svg')) || ''); [...document.querySelectorAll('header button')].find((x) => /^Explore/.test(x.textContent.trim())).click(); return 1; })()`);
    await sleep(150);
    await b.ev(`([...document.querySelectorAll('button')].find((x) => x.offsetParent && /^Snapshot/.test(x.textContent.trim())).click(), 1)`);
    await b.waitFor('window.__svg().length > 100', 8000);
    const t = await b.ev(`(() => { window.Image = window.__image; const d = new DOMParser().parseFromString(decodeURIComponent(window.__svg().split('utf-8,')[1]), 'image/svg+xml'); return { all: [...d.querySelectorAll('text')].map((x) => x.textContent), counts: [...d.querySelectorAll('.lane-count')].map((x) => x.textContent) }; })()`);
    await b.waitFor(`!document.querySelector('#modal [data-dl]').disabled`, 8000);
    await b.click('#modal [data-close]');
    return t;
  };
  const mem = (id, layer, title, start, x = '') => `d.events.push({ id: '${id}', layerId: '${layer}', kind: 'moment', title: ${J(title)}, start: '${start}', people: [], tags: [], notes: '', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() ${x} });`;
  await one('A stack of two days opens with both of them in sight', async () => {
    await o.put([photo('psh0', '2003-05-02'), photo('psh1', '2003-05-22')]);
    await b.waitFor(`__allmylifeUndo.data().events.some((e) => e.photosDay === '2003-05-22')`, 6000);
    await o.show(Date.UTC(2002, 0, 1), Date.UTC(2004, 11, 31));
    await b.ev(`(document.querySelector('#lanes [data-dl="l_ph"][data-dlm]').focus(), 1)`);
    await b.key('Enter');
    await sleep(700);
    const v = await b.ev('__allmylifeDayLayer.view()');
    expect(v.start <= Date.UTC(2003, 4, 2) && v.end >= Date.UTC(2003, 4, 22), `it opened on ${new Date(v.start).toISOString().slice(0, 10)} to ${new Date(v.end).toISOString().slice(0, 10)}`);
  });
  await one('The day itself shows the import a search found, and opens it', async () => {
    await seek('regatta');
    await o.show(Date.UTC(2008, 11, 4), Date.UTC(2008, 11, 14));
    await b.ev('__allmylifeDayLayer.renderMs()');
    const want = await b.ev(`__allmylifeUndo.lib.item('psf1').thumb`);
    const g = await b.ev(`(() => { const m = document.querySelector('#lanes [data-evs~="imig"]'); const i = m && m.querySelector('image'); return i ? i.getAttribute('href') : m ? m.outerHTML.slice(0, 200) : 'no mark'; })()`);
    expect(g.includes(want.split('/').pop()), `it shows ${g}, not ${want}`);
    await o.shot('found');
    await b.ev(`(document.querySelector('#lanes [data-evs~="imig"]').focus(), 1)`);
    await b.key('Enter');
    await sleep(500);
    const pics = await b.ev(`[...document.querySelectorAll('#daySheet img')].map((x) => x.getAttribute('src')).join(' ')`);
    expect(pics.includes(want.split('/').pop()), `the day opens with ${pics}`);
    await b.ev(`(document.querySelector('#daySheet [data-ds-close]').click(), 1)`);
    await seek('');
  });
  await one('A stack counts no day outside the years that show', async () => {
    const more = [];
    for (let i = 0; i < 7; i++) more.push(photo(`psi${i}`, `1998-0${i + 2}-03`));
    more.push(photo('psj0', '1999-03-03'), photo('psj1', '1999-09-03'));
    await o.put(more);
    await b.waitFor(`__allmylifeUndo.data().events.some((e) => e.photosDay === '1999-09-03')`, 6000);
    await o.change(`d.settings.startYear = 1999;`);
    await o.show(Date.UTC(1999, 0, 1), Date.UTC(2026, 11, 31));
    await b.ev('__allmylifeDayLayer.renderMs()');
    const all = await stacks();
    await o.change(`d.settings.startYear = null;`);
    expect(all.some((x) => x.n === '2') && !all.some((x) => x.n === '9'), `the stacks: ${J(all.map((x) => x.tip))}`);
  });
  await one('The keyboard stays with a layer whose other months still show', async () => {
    await o.change(`d.layers.push({ id: 'l_po', name: 'Posts', icon: '', glyph: 'camera', color: '#7d3f78', kind: 'moment', size: 32 }); for (let m = 1; m <= 9; m++) for (let i = 1; i <= 4; i++) d.events.push({ id: 'po' + m + i, layerId: 'l_po', kind: 'moment', title: 'Post', start: '2013-0' + m + '-0' + i, people: [], tags: [], notes: '', posts: [{ id: 'q' + m + i, text: 'Hello' }], source: { kind: 'facebook', part: 'posts', day: '2013-0' + m + '-0' + i }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });`);
    await o.show(Date.UTC(2012, 6, 1), Date.UTC(2015, 5, 30));
    eq(await b.ev(`document.querySelectorAll('#lanes [data-dl="l_po"][data-dlm]').length`), 9, 'month columns');
    await b.ev(`(document.querySelector('#lanes [data-dl="l_po"][data-dlm]').focus(), 1)`);
    await o.show(Date.UTC(2013, 3, 1), Date.UTC(2016, 2, 30));
    eq(await b.ev(`(() => { const a = document.activeElement; return a.dataset.dl || a.id || a.tagName; })()`), 'l_po', 'where the keyboard is');
    await o.change(`d.layers = d.layers.filter((l) => l.id !== 'l_po'); d.events = d.events.filter((e) => e.layerId !== 'l_po');`);
  });
  await one('A picture of some years leaves out what lies beside them, and counts what it shows', async () => {
    await o.change(`d.layers.push({ id: 'l_own', name: 'Own', icon: '', glyph: 'camera', color: '#7d3f78', kind: 'moment', size: 32 }, { id: 'l_hid', name: 'Hidden one', icon: '', glyph: 'camera', color: '#7d3f78', kind: 'moment', size: 32, hidden: true }); ${mem('own1', 'l_own', 'The day before', '2020-12-31')} ${mem('own2', 'l_own', 'In the middle', '2021-06-01')} ${mem('hid1', 'l_hid', 'Not to be seen', '2021-06-02')} ${mem('hid2', 'l_hid', 'Nor this', '2021-06-03')} d.settings.startYear = 2021; d.settings.endYear = 2022;`);
    const t = await snapTexts();
    await o.change(`d.settings.startYear = null; d.settings.endYear = null; d.layers = d.layers.filter((l) => !['l_own', 'l_hid'].includes(l.id)); d.events = d.events.filter((e) => !['l_own', 'l_hid'].includes(e.layerId));`);
    const head = t.all.find((x) => /layers?$/.test(x));
    expect(t.all.some((x) => /In the middle/.test(x)) && !t.all.some((x) => /The day before/.test(x)), 'a memory of the year before is in it');
    expect(/· +1 memory/.test(head), `one memory shows, and it says ${head}`);
    expect(!t.counts.some((n) => +n > 1), `the numbers beside the layers: ${J(t.counts)}`);
  });
  await one('A menu that opens in another says whether it is open, and closes with the keyboard', async () => {
    await b.setSize(1000, 330);
    await o.show(Date.UTC(2016, 2, 14), Date.UTC(2016, 2, 24));
    await sleep(300);
    await b.ev(`(() => { const g = document.querySelector('#lanes [data-ev="photos-2016-03-16"]'); g.focus(); g.dispatchEvent(new KeyboardEvent('keydown', { key: 'ContextMenu', bubbles: true })); document.querySelector('#ctxMenu .ctx-sub > button').focus(); return 1; })()`);
    const st = () => b.ev(`(() => { const x = document.querySelector('#ctxMenu .ctx-sub > button'); return [x.getAttribute('aria-expanded'), document.activeElement === x]; })()`);
    const was = await st();
    await b.key('ArrowRight');
    const open = (await st())[0];
    await o.shot('submenu');
    await b.key('ArrowDown');
    await b.key('ArrowLeft');
    eq([was, open, await st()], [['false', true], 'true', ['false', true]], 'closed, opened, and closed again with the keyboard on its line');
    await b.key('Escape');
    await b.setSize(1400, 900);
  });
});

const peopleFaults = faults('peoplefaults', async (b, o, one) => {
  const w = await library(b, o);
  const folk = (re) => b.ev(`__allmylifeUndo.live().people.map((p) => p.name).filter((x) => ${re}.test(x))`);
  const fill = (sel, v) => b.ev(`(() => { const x = document.querySelector(${J(sel)}); if (!x) throw new Error('no ' + ${J(sel)}); x.focus(); x.value = ${J(v)}; x.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
  const modal = () => b.ev(`document.querySelector('#modal').hidden ? null : document.querySelector('#modal').innerText.replace(/\\s+/g, ' ').trim()`);
  await o.change(`d.people.push({ id: 'pjose001', name: 'José · school' }, { id: 'pjose002', name: 'José · work' }, { id: 'pjoanna1', name: 'Joanna' }, { id: 'pzdot001', name: 'Tía  Rosa' }, { id: 'pvideo01', name: 'Only Video' });`);
  await o.put([{ ...photo('phlvid01', '2020-03-04'), kind: 'video', file: 'photos/phlvid01.mp4', people: ['pvideo01'] }], 0);
  await b.ev(`__allmylifeUndo.lib.change('Tags', [['person', 'phlda001', 'pjoanna1', true], ['person', 'phlvid01', 'pvideo01', true]]).then(() => 1)`);
  await w.open();
  await one('Without the accent, two with one name are still two', async () => {
    await w.pick(['phlle001']);
    await b.ev(`(__allmylifePhotos.act('tags'), 1)`);
    await sleep(250);
    await fill('#pwTag', 'Jose');
    await sleep(150);
    eq(await b.ev(`document.querySelectorAll('[data-hits] .hi').length`), 0, 'one of the two is marked by itself');
    await fill('#pwTag', '');
    await b.key('Escape');
    await w.pick([]);
  });
  await one('The same letters written another way are the same name', async () => {
    eq(await b.ev(`(() => { const q = 'José · work'.normalize('NFD'); return [q !== 'José · work', LLPhotos ? 1 : 0]; })()`), [true, 1], 'the letters');
    await b.ev('(__allmylifePhotos.close(), 1)');
    await b.click('#peopleBtn');
    await sleep(200);
    await b.ev(`(document.querySelector('#peopleWin [data-pp-open="pnobody1"]').click(), 1)`);
    await sleep(100);
    await b.ev(`(document.querySelector('#peopleWin [data-pp-edit]').click(), 1)`);
    await sleep(100);
    await fill('.pp-form [name="pname"]', 'Chidinmá'.normalize('NFC'));
    await sleep(350);
    await o.change(`d.people.push({ id: 'pchidnfd', name: ${J('Zoë'.normalize('NFC'))} })`);
    await b.ev(`(document.querySelector('#peopleWin [data-pp-open="pjoanna1"]').click(), 1)`);
    await sleep(100);
    await b.ev(`(document.querySelector('#peopleWin [data-pp-edit]').click(), 1)`);
    await sleep(100);
    await fill('.pp-form [name="pname"]', 'Zoë'.normalize('NFD'));
    await sleep(350);
    eq(await b.ev(`__allmylifeUndo.live().people.find((p) => p.id === 'pjoanna1').name`), 'Joanna', 'a second Zoë without a word that tells them apart');
  });
  await one('Someone’s name is left as it is when something else changes', async () => {
    await b.ev(`(document.querySelector('#peopleWin [data-pp-open="pzdot001"]').click(), 1)`);
    await sleep(100);
    await b.ev(`(document.querySelector('#peopleWin [data-pp-edit]').click(), 1)`);
    await sleep(100);
    await b.ev(`(() => { const x = document.querySelector('.pp-form [name="rel"]'); x.value = 'friend'; x.dispatchEvent(new Event('change', { bubbles: true })); x.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    await sleep(350);
    eq(await b.ev(`(() => { const p = __allmylifeUndo.live().people.find((x) => x.id === 'pzdot001'); return [p.rel, p.name]; })()`), ['friend', 'Tía  Rosa'], 'the name');
  });
  await one('A name cut at its longest never ends in half an emoji', async () => {
    const long = `${'a'.repeat(59)}🌸`;
    await fill('#peopleWin [data-pp-q]', long);
    await sleep(250);
    eq(await b.ev(`document.querySelector('[data-pp-addname]').dataset.ppAddname`), 'a'.repeat(59), 'the name it offers');
    await fill('#peopleWin [data-pp-q]', '');
  });
  await b.key('Escape');
  await b.key('Escape');
  await one('Add a person to a memory: someone else with that name', async () => {
    await b.ev(`(() => { document.querySelector('#peopleWin [data-pp-close], #peopleWin .x')?.click(); __allmylifeDayLayer.show(Date.UTC(2019, 5, 1), Date.UTC(2019, 8, 1)); return 1; })()`);
    await sleep(300);
    const at = await b.ev(`(() => { const r = document.querySelector('#lanes [data-ev="mlisbon"]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    await w.right(at);
    await sleep(200);
    await b.ev(`(() => { const x = [...document.querySelectorAll('#ctxMenu button')].find((y) => y.textContent.trim().startsWith('Add a person')); if (!x) throw new Error(document.querySelector('#ctxMenu').textContent); x.click(); return 1; })()`);
    await sleep(200);
    await fill('#modal input', 'joanna');
    await b.ev(`(document.querySelector('#modal form').requestSubmit(), 1)`);
    await sleep(300);
    expect(/You already have a Joanna/.test((await modal()) || ''), `it says ${await modal()}`);
    eq(await b.ev(`document.querySelector('#modal [data-nm]') === document.activeElement`), true, 'the one you have comes first, with the keyboard on it');
    expect(await b.ev(`[...document.querySelectorAll('#modal button')].some((x) => x.offsetParent && x.textContent.trim() === 'Cancel')`), 'there is no Cancel');
    // Undo while it asks: the answer is for the memory as it is now.
    await b.ev(`(document.querySelector('#modal [data-nm]').click(), 1)`);
    await sleep(200);
    eq((await b.ev(`__allmylifeUndo.live().events.find((e) => e.id === 'mlisbon').people`)).includes('pjoanna1'), true, 'the one chosen');
  });
  await one('Undo while it asks who is meant', async () => {
    await o.change(`d.events.find((e) => e.id === 'mlisbon').notes = 'before';`);
    const at = await b.ev(`(() => { const r = document.querySelector('#lanes [data-ev="mlisbon"]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    await w.right(at);
    await sleep(200);
    await b.ev(`([...document.querySelectorAll('#ctxMenu button')].find((y) => y.textContent.trim().startsWith('Add a person')).click(), 1)`);
    await sleep(150);
    await fill('#modal input', 'chidinma');
    await b.ev(`(document.querySelector('#modal form').requestSubmit(), 1)`);
    await sleep(200);
    await b.ev(`Promise.resolve(__allmylifeUndo.undo()).then(() => 1)`);
    await sleep(200);
    await b.ev(`(() => { const x = [...document.querySelectorAll('#modal [data-nm]')].pop(); window.__who = x && x.dataset.nm; if (x) x.click(); return 1; })()`);
    await sleep(200);
    const who = await b.ev('window.__who');
    const has = await b.ev(`__allmylifeUndo.live().events.find((e) => e.id === 'mlisbon').people`);
    expect(!who || has.includes(who), `the one chosen isn’t in the memory: ${J([who, has])}`);
  });
  await one('Everyone with one name is offered, however many others fit better', async () => {
    await o.change(`d.people.push({ id: 'pann0001', name: 'Ann · quiet' }, { id: 'pann0002', name: 'Ann · loud' }); for (let i = 0; i < 9; i++) d.people.push({ id: 'pannx' + i, name: 'Ann ' + i }); d.events.find((e) => e.id === 'mlisbon').people.push(...Array.from({ length: 9 }, (_, i) => 'pannx' + i), 'pann0002');`);
    await w.open();
    await w.pick(['phlle001']);
    await b.ev(`(__allmylifePhotos.act('tags'), 1)`);
    await sleep(250);
    await fill('#pwTag', 'Ann');
    await sleep(150);
    const hits = await w.text('[data-hits]');
    expect(/quiet/.test(hits) && /loud/.test(hits), `offered: ${hits.replace(/\s+/g, ' ')}`);
    await fill('#pwTag', '');
    await b.key('Escape');
    await w.pick([]);
  });
  await one('A name found on the People page opens that person’s photos', async () => {
    await w.open('people');
    await fill('[data-pw-q]', 'anna');
    await sleep(400);
    await b.ev(`(document.querySelector('[data-pw-face="pjoanna1"]').click(), 1)`);
    await sleep(400);
    eq((await w.st()).shown, ['phlda001'], 'her photos');
    eq(await b.ev(`!!document.activeElement.closest('#photosWin')`), true, 'where the keyboard is');
  });
  await one('The keyboard is somewhere when the page or a person opens', async () => {
    await w.open('people');
    await sleep(200);
    expect(await b.ev(`document.activeElement.offsetParent !== null && !!document.activeElement.closest('#photosWin')`), 'the People page opens with the keyboard on nothing');
    eq(await b.ev(`document.querySelector('[data-pw-q]').placeholder`), 'Find a person', 'the search says what it finds here');
  });
  await one('Someone only on a video', async () => {
    const card = await w.text('[data-pw-face="pvideo01"]');
    expect(/1 video/.test(card) && !/photo/.test(card), `the card says ${card}`);
  });
  await one('Show all brings them a part at a time, and starts over', async () => {
    const n = 700;
    await o.change(`for (let i = 0; i < ${n}; i++) d.people.push({ id: 'pmany' + String(i).padStart(4, '0'), name: 'Nadia ' + i }); d.events.find((e) => e.id === 'mlisbon').people.push(...Array.from({ length: ${n} }, (_, i) => 'pmany' + String(i).padStart(4, '0')));`);
    await w.open('people');
    await b.ev(`(document.querySelector('[data-pw-whoall="lent"]').click(), 1)`);
    await sleep(200);
    const shown = await b.ev(`document.querySelectorAll('[data-pw-with]').length`);
    expect(shown > 130 && shown <= 600, `${shown} drawn at once`);
    for (let i = 0; i < 6 && (await b.ev(`!!document.querySelector('[data-pw-whoall="lent"]')`)); i++) { await b.ev(`(document.querySelector('[data-pw-whoall="lent"]').click(), 1)`); await sleep(150); }
    expect((await b.ev(`document.querySelectorAll('[data-pw-with]').length`)) >= n, 'not everyone can be reached');
    await b.ev('(__allmylifePhotos.close(), 1)');
    await w.open('people');
    expect((await b.ev(`document.querySelectorAll('[data-pw-with]').length`)) <= 140, 'it opens with all of them again');
  });
  // ── found by the second review
  const tags = async (ids) => { await b.ev(`(document.querySelector('#modal').hidden || document.querySelector('#modal [data-close]').click(), 1)`); await w.open(); await w.pick(ids); if ((await w.st()).side !== 'tags') await b.ev(`(__allmylifePhotos.act('tags'), 1)`); await sleep(250); };
  const hit = (label) => b.ev(`(() => { const x = [...document.querySelectorAll('[data-hits] [data-hit]')].find((y) => y.textContent.includes(${J(label)})); if (!x) throw new Error('no ' + ${J(label)} + ' in ' + document.querySelector('[data-hits]').innerText); x.click(); return 1; })()`);
  const meanwhile = (js) => b.ev(`(() => { window.__slow = __allmylifeUndo.lib.change('Slow', [], { timeline: () => { const d = __allmylifeUndo.live(); ${js} } }); return 1; })()`);
  const on = async (x) => (await w.item(x)).people;
  for (const [name, there] of [['Bruno Late', 'Bruno Late'], ['Bruna', 'Bruna · work']])
    await one(`“${there}” appears while “${name}” is being added as somebody new`, async () => {
      await tags(['phlnc001']);
      const before = await on('phlnc001');
      await fill('#pwTag', name);
      await sleep(150);
      await b.ev(`(() => { window.__slow = __allmylifeUndo.lib.change('Slow', [], { timeline: () => __allmylifeUndo.live().people.push({ id: 'plate' + ${name.length}, name: ${J(there)} }) }); [...document.querySelectorAll('[data-hits] [data-hit]')].find((y) => y.textContent.includes('as a new person')).click(); return window.__slow.then(() => 1); })()`);
      await sleep(500);
      expect(/You already have a/.test((await modal()) || ''), `nothing is asked; it says ${await modal()}, on the photo: ${J(await on('phlnc001'))}`);
      eq(await on('phlnc001'), before, 'who is on the photo');
      await b.ev(`(document.querySelector('#modal [data-nm]').click(), 1)`);
      await sleep(400);
      eq((await on('phlnc001')).includes(`plate${name.length}`), true, 'the one chosen');
    });
  await one('The documents are opened while somebody else with a taken name is being added', async () => {
    await tags(['phlnc001']);
    await fill('#pwTag', 'Joanna');
    await sleep(150);
    await hit('Add another');
    await sleep(200);
    await fill('#modal input', 'choir');
    await b.ev(`(() => { window.__slow = __allmylifeUndo.lib.change('Slow', [], { timeline: () => __allmylifeUndo.live().people.push({ id: 'pjchoir1', name: 'Joanna · choir' }) }); document.querySelector('#modal form').requestSubmit(); __allmylifePhotos.open({ side: 'doc' }); return window.__slow.then(() => 1); })()`);
    await sleep(500);
    expect(/called Joanna|have a Joanna/.test((await modal()) || ''), `it says ${await modal()}`);
    await fill('#modal input', 'theatre');
    await b.ev(`(document.querySelector('#modal form').requestSubmit(), 1)`);
    await sleep(500);
    const id = await b.ev(`(__allmylifeUndo.live().people.find((p) => p.name === 'Joanna · theatre') || {}).id || null`);
    expect(id && (await on('phlnc001')).includes(id), `the photo that was picked has ${J(await on('phlnc001'))}, not ${id}`);
  });
  await one('The whole name of someone told apart finds them', async () => {
    await b.ev('(__allmylifePhotos.close(), 1)');
    await tags(['phlle001']);
    await fill('#pwTag', 'José · work');
    await sleep(150);
    expect(await b.ev(`[...document.querySelectorAll('[data-hits] .pw-place:not(.make)')].some((x) => x.textContent.includes('José · work'))`), `offered: ${(await w.text('[data-hits]')).replace(/\s+/g, ' ')}`);
  });
  await one('Everyone who fits comes before “Add another”', async () => {
    await o.change(`d.people.push({ id: 'psam0001', name: 'Sam' }, { id: 'psam0002', name: 'Sam Whitfield' });`);
    await b.ev(`(__allmylifePhotos.close(), __allmylifeUndo.edit ? 1 : 1)`);
    await b.ev(`(__allmylifeDayLayer.show(Date.UTC(2019, 5, 1), Date.UTC(2019, 8, 1)), 1)`);
    await sleep(200);
    await b.ev(`(document.querySelector('#lanes [data-ev="mlisbon"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })), 1)`);
    await sleep(100);
    if (await b.ev(`!document.querySelector('#popover [data-chips="people"]')`)) {
      const at = await b.ev(`(() => { const r = document.querySelector('#lanes [data-ev="mlisbon"]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
      await w.right(at);
      await sleep(200);
      await b.ev(`([...document.querySelectorAll('#ctxMenu button')].find((x) => /^Edit/.test(x.textContent.trim())).click(), 1)`);
      await sleep(400);
    }
    await fill('#popover [data-chips="people"] input', 'Sam');
    await sleep(150);
    const rows = await b.ev(`[...document.querySelectorAll('#sug-people button span')].map((x) => x.textContent)`);
    eq([rows[0], rows[rows.length - 1], rows.includes('Sam Whitfield')], ['Sam', 'Add another Sam…', true], `the list ${J(rows)}`);
  });
  await one('The other spelling of the accents finds someone in the form and in People', async () => {
    const q = 'José'.normalize('NFD');
    await fill('#popover [data-chips="people"] input', `${q} · w`);
    await sleep(150);
    expect((await b.ev(`[...document.querySelectorAll('#sug-people button span')].map((x) => x.textContent)`)).includes('José · work'), 'the form doesn’t find José · work');
    await fill('#popover [data-chips="people"] input', '');
  });
  await one('Enter while a word is still being composed picks nobody', async () => {
    await fill('#popover [data-chips="people"] input', 'Only Video');
    await sleep(100);
    await b.ev(`(document.querySelector('#popover [data-chips="people"] input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true })), 1)`);
    await sleep(100);
    eq(await b.ev(`document.querySelector('#popover [data-chips="people"] input').value`), 'Only Video', 'the box');
    await fill('#popover [data-chips="people"] input', '');
  });
  await one('Away from a list and right back: it stays open', async () => {
    const r = await b.ev(`(async () => { const i = document.querySelector('#popover [data-chips="people"] input'); i.focus(); i.value = 'Ann'; i.dispatchEvent(new Event('input', { bubbles: true })); i.blur(); await new Promise((r) => setTimeout(r, 40)); i.focus(); await new Promise((r) => setTimeout(r, 300)); const open = !document.querySelector('#sug-people').hidden; i.blur(); await new Promise((r) => setTimeout(r, 300)); const gone = i.getAttribute('aria-activedescendant'); i.value = ''; return [open, gone]; })()`);
    eq(r, [true, null], 'open, and nothing pointed at once it is shut');
  });
  await one('The Place box: its list can be read, and has room', async () => {
    await b.setSize(1000, 520);
    await b.ev(`(() => { const x = [...document.querySelectorAll('#popover button')].find((y) => y.offsetParent && /Place$/.test(y.textContent.trim())); if (x) x.click(); return 1; })()`);
    await sleep(300);
    const inp = '#popover .chip-input input[aria-label="Place"]';
    await b.ev(`(document.querySelector(${J(inp)}).focus(), 1)`);
    await sleep(300);
    await b.ev(`(() => { const p = document.querySelector('#popover'); const i = document.querySelector(${J(inp)}); const end = document.querySelector('#popover .pop-actions'); p.scrollTop += i.getBoundingClientRect().bottom - (end ? end.getBoundingClientRect().top : p.getBoundingClientRect().bottom) + 8; return 1; })()`);
    await fill(inp, 'Lisbon');
    await sleep(700);
    await o.shot('placebox');
    const r = await b.ev(`(() => { const i = document.querySelector(${J(inp)}); const l = i.closest('.chip-input').querySelector('.chip-sug'); const p = document.querySelector('#popover').getBoundingClientRect(); const z = l.getBoundingClientRect(); const on = document.getElementById(i.getAttribute('aria-activedescendant') || 'none'); return [i.getAttribute('role'), i.getAttribute('aria-expanded'), l.getAttribute('role'), !!on && l.contains(on), z.bottom <= p.bottom + 1 && z.top >= p.top - 1]; })()`);
    eq(r, ['combobox', 'true', 'listbox', true, true], 'its role, open, the list’s role, the one marked, inside the form');
    await b.setSize(1400, 900);
    await b.key('Escape');
    await b.key('Escape');
  });
  await one('The People window finds a name however its accents are stored', async () => {
    await b.ev(`(document.querySelector('#popover').hidden || [...document.querySelectorAll('#popover button')].find((x) => x.textContent.trim() === 'Done').click(), __allmylifePhotos.close(), 1)`);
    await sleep(200);
    await b.click('#peopleBtn');
    await sleep(250);
    await fill('#peopleWin [data-pp-q]', 'José'.normalize('NFD'));
    await sleep(300);
    const t = await b.ev(`document.querySelector('#peopleWin').innerText`);
    expect(/José · work/.test(t) && !/Nobody called/.test(t), 'nobody is found');
    await fill('#peopleWin [data-pp-q]', '');
    await b.key('Escape');
  });
  await one('Thousands with one name: a part of them at a time', async () => {
    await o.change(`for (let i = 0; i < 5000; i++) d.people.push({ id: 'pzed' + String(i).padStart(5, '0'), name: 'زينب · ' + i });`);
    await tags(['phlle001']);
    const ms = await b.ev(`(() => { const x = document.querySelector('#pwTag'); x.focus(); x.value = 'زينب'; const t = performance.now(); x.dispatchEvent(new Event('input', { bubbles: true })); document.body.offsetHeight; return performance.now() - t; })()`);
    const n = await b.ev(`document.querySelectorAll('[data-hits] [data-hit]').length`);
    expect(n <= 130 && n > 40, `${n} rows drawn, in ${Math.round(ms)} ms`);
    await fill('#pwTag', 'زينب · 4321');
    await sleep(100);
    expect(/4321/.test(await w.text('[data-hits]')), 'the one typed in full isn’t offered');
    await fill('#pwTag', '');
    await b.key('Escape');
    await o.change(`d.people = d.people.filter((p) => !p.id.startsWith('pzed'));`);
  });
  await one('The keyboard after See all, and after Search all your photos', async () => {
    const where = () => b.ev(`document.activeElement.closest('#photosWin') ? 'the window' : document.activeElement.tagName`);
    await w.open('people');
    await b.ev(`(() => { const x = document.querySelector('[data-pw-people] [data-pw-view="tagged"]'); x.focus(); x.click(); return 1; })()`);
    await sleep(250);
    eq(await where(), 'the window', 'after See all');
    await w.open('people');
    await fill('[data-pw-q]', 'zzzz');
    await sleep(400);
    await b.ev(`(() => { const x = document.querySelector('[data-pw-people] [data-pw-view="all"]'); x.focus(); x.click(); return 1; })()`);
    await sleep(250);
    eq(await where(), 'the window', 'after Search all your photos');
    await fill('[data-pw-q]', '');
    await sleep(300);
  });
  // ── found by the third review
  await one('Another of that name appears under a name that is already typed', async () => {
    await o.change(`d.people.push({ id: 'pzsolo01', name: 'Zed Solo' });`);
    await tags(['phlle001']);
    await fill('#pwTag', 'Zed Solo');
    await sleep(150);
    const marked = () => b.ev(`[...document.querySelectorAll('[data-hits] .hi')].map((x) => x.querySelector('span:not([class])') ? x.textContent.trim() : x.textContent.trim())`);
    expect(/Zed Solo/.test((await marked()).join()), `the one of that name isn’t marked: ${J(await marked())}`);
    await o.change(`d.people.push({ id: 'pzsolo02', name: 'Zed Solo · work' });`);
    await sleep(300);
    eq(await marked(), [], 'who Enter takes, with two of that name');
    await b.key('ArrowDown');
    const mine = await marked();
    await o.change(`d.events.find((e) => e.id === 'mlisbon').notes = 'drawn again';`);
    await sleep(300);
    eq(await marked(), mine, 'one chosen with the arrows stays chosen');
    await fill('#pwTag', '');
  });
  const late = async (name, js) => {
    await tags(['phlnc001']);
    await fill('#pwTag', name);
    await sleep(150);
    await b.ev(`(() => { window.__slow = __allmylifeUndo.lib.change('Slow', [], { timeline: () => __allmylifeUndo.live().people.push({ id: 'p' + ${J(name)}.replace(/\\W/g, ''), name: ${J(name)} }) }); [...document.querySelectorAll('[data-hits] [data-hit]')].find((y) => y.textContent.includes('as a new person')).click(); ${js} return window.__slow.then(() => 1); })()`);
    await sleep(700);
  };
  await one('A memory form opened meanwhile stays open, and then it is asked who is meant', async () => {
    await late('Late Form', `__allmylifePhotos.close(); document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', bubbles: true })); const i = document.querySelector('#popover [name="title"]'); if (!i) throw new Error('no form'); i.value = 'Half a mem'; i.dispatchEvent(new Event('input', { bubbles: true }));`);
    eq([await b.ev(`document.querySelector('#popover').hidden ? null : document.querySelector('#popover [name="title"]').value`), await modal()], ['Half a mem', null], 'the form, and no question over it');
    await b.ev(`([...document.querySelectorAll('#popover button')].find((x) => x.offsetParent && x.textContent.trim() === 'Done').click(), 1)`);
    await sleep(700);
    expect(/You already have a Late/.test((await modal()) || ''), `afterwards it asks: ${await modal()}`);
    await b.ev(`(document.querySelector('#modal [data-nm]').click(), 1)`);
    await sleep(400);
    eq((await on('phlnc001')).includes('pLateForm'), true, 'the one chosen');
  });
  await one('Another window of the app is open when it has to ask who is meant', async () => {
    await late('Late Help', `document.querySelector('#menuBtn').click(); document.querySelector('[data-act="help"]').click();`);
    expect(!/You already have/.test((await modal()) || 'You already have'), `Help was replaced by ${await modal()}`);
    await b.ev(`(document.querySelector('#modal [data-close]').click(), 1)`);
    await sleep(700);
    expect(/You already have a Late/.test((await modal()) || ''), `afterwards it asks: ${await modal()}`);
    await b.ev(`(document.querySelector('#modal [data-nm]').click(), 1)`);
    await sleep(400);
    eq((await on('phlnc001')).includes('pLateHelp'), true, 'the one chosen');
  });
  await one('Enter while a word is being composed chooses no place', async () => {
    await tags(['phlle001']);
    await b.ev(`(__allmylifePhotos.act('place'), 1)`);
    await sleep(300);
    await fill('[data-pw-side] [data-q]', 'Lisbon');
    await sleep(900);
    expect(await b.ev(`document.querySelectorAll('#pwPlaces [data-i]').length > 0`), 'no places are offered');
    await b.ev(`(document.querySelector('[data-pw-side] [data-q]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true })), 1)`);
    await sleep(150);
    eq(await b.ev(`document.querySelector('[data-pw-side] [data-side-ok]').disabled`), true, 'nothing is chosen');
    await b.key('Escape');
    await b.ev('(__allmylifePhotos.close(), 1)');
  });
  await one('The search of the timeline finds a name without its accents, and the other way round', async () => {
    await o.change(`d.people.push({ id: 'pmhmd001', name: 'مُحَمَّد' }, { id: 'pzoeb001', name: 'Zoeb' }); d.events.find((e) => e.id === 'mlisbon').people.push('pjose002', 'pmhmd001', 'pzoeb001');`);
    const seek = async (q) => { await b.ev(`(() => { const i = document.querySelector('#search'); i.focus(); i.value = ${J(q)}; i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`); await sleep(500); return b.ev(`(document.querySelector('#searchResults') || { innerText: '' }).innerText.replace(/\\s+/g, ' ')`); };
    for (const [q, who] of [['jose', 'José · work'], ['محمد', 'مُحَمَّد'], ['zoéb', 'Zoeb']]) {
      const t = await seek(q);
      expect(t.includes(who), `“${q}” doesn’t find ${who}: ${t.slice(0, 200)}`);
      if (who === 'José · work') (await o.shot('accents'), await w.dark('accents'));
      expect(t.includes('Lisbon with friends'), `“${q}” doesn’t find the memory with ${who}: ${t.slice(0, 200)}`);
    }
    expect(!/José/.test(await seek('josx')), 'it finds what isn’t there');
    await seek('');
  });
  await one('The Country box of a person: its list has room, and Esc puts it away', async () => {
    await b.setSize(1100, 470);
    await b.click('#peopleBtn');
    await sleep(250);
    await b.ev(`(document.querySelector('#peopleWin [data-pp-open="pjoanna1"]').click(), 1)`);
    await sleep(150);
    await b.ev(`(document.querySelector('#peopleWin [data-pp-edit]').click(), 1)`);
    await sleep(150);
    const inp = '#pplPanel [data-pp-country] input';
    await b.ev(`(() => { const i = document.querySelector(${J(inp)}); i.scrollIntoView({ block: 'end' }); i.focus({ preventScroll: true }); return 1; })()`);
    await fill(inp, 'an');
    await sleep(900);
    await o.shot('country');
    await w.dark('country');
    const r = await b.ev(`(() => { const i = document.querySelector(${J(inp)}); const l = i.closest('.chip-input').querySelector('.chip-sug'); let s = i.parentElement; while (s && !/auto|scroll/.test(getComputedStyle(s).overflowY)) s = s.parentElement; const p = s.getBoundingClientRect(); const z = l.getBoundingClientRect(); return [!l.hidden, z.top >= Math.max(0, p.top) - 1, z.bottom <= Math.min(innerHeight, p.bottom) + 1, Math.round(z.top), Math.round(z.bottom), Math.round(p.top), Math.round(p.bottom)]; })()`);
    expect(r[0] && r[1] && r[2], `the list is cut off: ${J(r)}`);
    await fill(inp, 'Leban');
    await sleep(300);
    await b.key('Escape');
    await b.key('ArrowDown');
    await sleep(100);
    const again = await b.ev(`!document.querySelector(${J(inp)}).closest('.chip-input').querySelector('.chip-sug').hidden`);
    await b.key('Escape');
    await b.key('Enter');
    await sleep(200);
    eq([again, await b.ev(`(document.querySelector(${J(inp)}) || {}).value`)], [true, 'Leban'], 'an arrow opens the list again, and Enter takes nothing from one that is closed');
    await b.setSize(1400, 900);
    await b.key('Escape');
    await b.key('Escape');
    await b.key('Escape');
    await b.key('Escape');
  });
  await one('What the number of people means, and only videos', async () => {
    await w.open();
    await w.pick([]); // (a selection says how many are picked instead)
    await w.open('people');
    await sleep(200);
    expect(/tagged/.test(await w.text('.pw-count')) && /memories/.test(await w.text('.pw-count')), `it says ${await w.text('.pw-count')}`);
    await b.ev(`__allmylifeUndo.lib.change('Only videos', __allmylifeUndo.lib.ids().filter((x) => x !== 'phlvid01').map((x) => ['set', x, 'deleted_at', new Date().toISOString()])).then(() => 1)`);
    await sleep(400);
    await w.open('people');
    await sleep(200);
    const t = await w.text('[data-pw-people]');
    expect(!/photo/i.test(t) && /Tagged in videos/.test(t) && /See the video/.test(t), `with only a video it says ${t.replace(/\s+/g, ' ').slice(0, 200)}`);
  });
  await one('Only videos: the pages behind the People page say so too', async () => {
    await o.change(`d.events.push({ id: 'mvideo01', layerId: d.layers.find((l) => l.name === 'Work').id, kind: 'moment', title: 'Filmed', start: '2020-03-04', people: ['pdiogo01'], tags: [], notes: '', items: ['phlvid01'], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });`);
    await w.open('tagged');
    const t = await w.text('#photosWin .pw-where');
    expect(/Tagged videos/.test(t) && !/Tagged photos/.test(t), `the page of tagged ones says ${t.replace(/\s+/g, ' ').slice(0, 200)}`);
    await w.open('with:pdiogo01');
    await o.shot('videos');
    const h = await w.text('[data-pw-faces]');
    expect(/These videos belong/.test(h) && /in the video/.test(h), `from the memories it says ${h.replace(/\s+/g, ' ').slice(0, 200)}`);
  });
  await one('Ten thousand people, each on a photo: the search and the People window keep up', async () => {
    const n = 10000;
    await b.ev('(__allmylifePhotos.close(), 1)');
    await o.change(`for (let i = 0; i < ${n}; i++) d.people.push({ id: 'pten' + String(i).padStart(5, '0'), name: (i % 3 ? 'Renée ' : 'سَلمى ') + i });`);
    await o.put(Array.from({ length: n }, (_, i) => photo(`pten${String(i).padStart(5, '0')}`, `20${String(i % 25).padStart(2, '0')}-${String((i % 12) + 1).padStart(2, '0')}-${String((i % 28) + 1).padStart(2, '0')}`, { people: [`pten${String(i).padStart(5, '0')}`] })), 0);
    await b.ev(`__allmylifeUndo.lib.change('Tags', Array.from({ length: ${n} }, (_, i) => ['person', 'pten' + String(i).padStart(5, '0'), 'pten' + String(i).padStart(5, '0'), true])).then(() => 1)`);
    await sleep(1500);
    const search = await b.ev(`(() => { const i = document.querySelector('#search'); i.value = 'renee 9998'; i.dispatchEvent(new Event('input', { bubbles: true })); __allmylifeDayLayer.renderMs(); const t = [1, 2, 3].map(() => __allmylifeDayLayer.renderMs()); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); return Math.round(Math.min(...t)); })()`);
    await b.click('#peopleBtn');
    await sleep(1500);
    const typed = await b.ev(`(() => { const i = document.querySelector('#peopleWin [data-pp-q]'); return ['r', 're', 'ren'].map((v) => { const t = performance.now(); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); document.body.offsetHeight; return Math.round(performance.now() - t); }); })()`);
    const rows = await b.ev(`document.querySelectorAll('#peopleWin [data-pp-open]').length`);
    console.log(`    10,000 people: ${search} ms a frame while a search is on, ${typed.join(', ')} ms a letter in People, ${rows} rows`);
    expect(rows <= 301, `${rows} people are drawn at once`);
    await b.ev(`(document.querySelector('#peopleWin [data-pp-more]').click(), 1)`);
    eq(await b.ev(`(() => { const all = [...document.querySelectorAll('#peopleWin [data-pp-open]')]; return [all.length, all.indexOf(document.activeElement)]; })()`), [600, 300], 'after Show 300 more: how many, and where the keyboard is');
    await b.ev(`(document.querySelector('#peopleWin [data-pp-more]').scrollIntoView({ block: 'center' }), 1)`);
    await o.shot('more');
    await b.setSize(560, 640);
    await b.ev(`(document.querySelector('#peopleWin [data-pp-more]').scrollIntoView({ block: 'center' }), 1)`);
    await w.dark('more-small');
    await b.setSize(1400, 900);
    expect(search < 400 && Math.max(...typed) < 400, `${search} ms a frame while a search is on, ${typed.join(', ')} ms a letter in People, ${rows} rows`);
  });
});

const dateFaults = faults('datefaults', async (b, o, one) => {
  const w = await library(b, o);
  const fillDate = (y, m, d) => b.ev(`(() => { const f = document.querySelector('[data-pw-side]'); for (const [n, v] of [['pwy', '${y}'], ['pwm', '${m}'], ['pwd', '${d}']]) { const i = f.querySelector('[name="' + n + '"]'); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); } return 1; })()`);
  const box = () => b.ev(`(() => { const x = document.querySelector('[data-pw-side] [data-show]'); return !x || !x.checkVisibility() ? null : x.querySelector('input').checked; })()`);
  await b.ev(`__allmylifeUndo.lib.change('Only a year', [['set', 'phlna001', 'taken_ym', '2016'], ['set', 'phlna001', 'taken_from', 'you']]).then(() => 1)`);
  await w.open();
  await one('One with only a year isn’t put on the timeline by itself', async () => {
    await w.pick(['phlna001']);
    await b.ev(`(__allmylifePhotos.act('date'), 1)`);
    await sleep(200);
    await fillDate('2016', '4', '3');
    await sleep(100);
    eq(await box(), false, 'the tick');
    await b.key('Escape');
  });
  await one('A panel that is open for one photo isn’t about the next one', async () => {
    const year = () => b.ev(`document.querySelector('[data-pw-side] [name="pwy"]').value`);
    const open = async (ids) => { await w.pick(ids); if ((await w.st()).side !== 'date') await b.ev(`(__allmylifePhotos.act('date'), 1)`); await sleep(200); };
    await open(['phlnc001']);
    eq(await year(), '2018', 'the date of the first');
    await w.pick(['phlnc001', 'phlle001']);
    await sleep(150);
    await w.pick(['phlle001']);
    await sleep(200);
    eq(await year(), '2021', 'the date of the next, where none was typed');
    await open(['phlnb001']);
    await fillDate('2014', '2', '1');
    await b.click('[data-pw-side] [data-show] input');
    await b.click('[data-pw-side] [data-show] input');
    await sleep(100);
    eq(await box(), true, 'ticked by hand');
    await w.pick(['phlle001']);
    await sleep(250);
    eq([await year(), await box()], ['2014', false], 'a typed date stays; the tick was about the one before');
    await b.key('Escape');
  });
  await one('The layer goes while the change waits', async () => {
    await b.ev('(__allmylifePhotos.pick([]), 1)');
    await w.pick(['phlnb001']);
    if ((await w.st()).side !== 'date') await b.ev(`(__allmylifePhotos.act('date'), 1)`);
    await sleep(200);
    await fillDate('2014', '2', '1');
    await sleep(100);
    if (!(await box())) await b.click('[data-pw-side] [data-show] input');
    // (A change to the library is under way, the redo that takes the layer waits for it, and this waits for the redo.)
    await b.ev(`(() => { const layer = () => __allmylifeUndo.live().settings.photosLayer; const a = __allmylifeUndo.lib.change('Slow', [], { timeline: () => { const d = __allmylifeUndo.data(); d.layers = d.layers.filter((l) => l.id !== 'l_ph'); d.events = d.events.filter((e) => !e.photosDay); d.settings.photosLayer = null; } }); window.__had = !!layer(); document.querySelector('[data-pw-side] [data-side-ok]').click(); return Promise.resolve(a).then(() => 1); })()`);
    eq(await b.ev('window.__had'), true, 'the layer was there when Set was pressed');
    await sleep(900);
    if (!(await w.item('phlnb001')).taken) throw new Error(`no date was set: ${await w.toast()} ${J(await w.st())}`);
    eq([(await w.item('phlnb001')).on_timeline, await b.ev(`(() => { const d = __allmylifeUndo.live(); return [!!d.settings.photosLayer, d.events.some((e) => e.photosDay === '2014-02-01')]; })()`)], [1, [true, true]], 'it is on the timeline as promised');
  });
  // ── menus
  await one('Tab in the viewer’s More', async () => {
    await w.look('phlda001');
    await b.ev(`(document.querySelector('#lightbox [data-act="more"]').focus(), document.querySelector('#lightbox [data-act="more"]').click(), 1)`);
    await sleep(150);
    expect((await w.menu()) !== null, 'no menu');
    await b.key('Tab');
    await sleep(100);
    eq(await b.ev(`document.querySelector('#ctxMenu').hidden || document.querySelector('#ctxMenu').contains(document.activeElement)`), true, 'the menu is open and the keyboard is outside it');
    await b.ev(`(() => { if (document.querySelector('#ctxMenu').hidden) document.querySelector('#lightbox [data-act="more"]').click(); document.querySelector('#lightbox [data-lb="close"]').click(); return 1; })()`);
    await sleep(150);
    eq(await w.menu(), null, 'the menu after the viewer closed');
  });
  await one('A long menu in a low window', async () => {
    await b.setSize(900, 480);
    await w.open();
    await b.ev(`(__allmylifePhotos.reach('phlma001'), 1)`);
    await sleep(200);
    const at = await b.ev(`(() => { const r = document.querySelector('#photosWin [data-pho="phlma001"]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + 20 }; })()`);
    await w.right(at);
    await sleep(200);
    const r = await b.ev(`(() => { const m = document.querySelector('#ctxMenu'); const r = m.getBoundingClientRect(); const l = [...m.querySelectorAll('button')].pop(); l.scrollIntoView({ block: 'nearest' }); const q = l.getBoundingClientRect(); return [r.top >= 0 && r.bottom <= innerHeight, q.bottom <= innerHeight && q.top >= 0]; })()`);
    eq(r, [true, true], 'the menu, and its last row, are inside the window');
    await b.key('Escape');
  });
  // ── found by the second review
  await b.setSize(1400, 900);
  const V = (n) => b.ev(`document.querySelector('[data-pw-side] ${n}').value`);
  const about = async (ids) => { await w.pick([]); await w.pick(ids); if ((await w.st()).side !== 'date') await b.ev(`(__allmylifePhotos.act('date'), 1)`); await sleep(200); };
  const time = (v) => b.ev(`(() => { const i = document.querySelector('#pwTime'); i.value = '${v}'; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
  const taken = async (x) => (await w.item(x)).taken;
  const reset = () => b.ev(`__allmylifeUndo.lib.change('Dates', [['set', 'phlnc001', 'taken', '2018-01-05T10:00:00'], ['set', 'phlle001', 'taken', '2021-02-02T10:00:00'], ['set', 'phlnc001', 'taken_ym', null], ['set', 'phlle001', 'taken_ym', null]]).then(() => 1)`);
  await one('Only the time is changed, and then another photo is picked', async () => {
    await reset();
    await b.key('Escape');
    await about(['phlnc001']);
    await time('11:30');
    await w.pick(['phlnc001', 'phlle001']);
    await sleep(200);
    eq([await V('[name="pwy"]'), await V('#pwTime')], ['', '11:30'], 'for the two: no date of the first one, and the time that was typed');
    await b.click('[data-pw-side] [data-side-ok]');
    await sleep(400);
    eq([await taken('phlnc001'), await taken('phlle001')], ['2018-01-05T10:00:00', '2021-02-02T10:00:00'], 'nothing is set without a date');
    await w.pick(['phlle001']);
    await sleep(200);
    eq([await V('[name="pwy"]'), await V('#pwTime')], ['2021', '11:30'], 'for the other one alone');
    await b.click('[data-pw-side] [data-side-ok]');
    await sleep(500);
    expect((await taken('phlle001')).startsWith('2021-02-02T11:30'), `it was set to ${await taken('phlle001')}`);
  });
  await one('Today is pressed, and then another photo is picked', async () => {
    await reset();
    await b.key('Escape');
    await about(['phlnc001']);
    await b.click('[data-pw-side] [data-today="pw"]');
    await w.pick(['phlle001']);
    await sleep(200);
    eq(await V('[name="pwy"]'), String(new Date().getFullYear()), 'the year');
  });
  await one('Undo of a date while its panel is open', async () => {
    await reset();
    await b.ev(`__allmylifeUndo.lib.change('Another date', [['set', 'phlnc001', 'taken', '2009-09-09T10:00:00']]).then(() => 1)`);
    await b.key('Escape');
    await about(['phlnc001']);
    eq(await V('[name="pwy"]'), '2009', 'before');
    await b.ev('Promise.resolve(__allmylifeUndo.undo()).then(() => 1)');
    await sleep(400);
    eq((await w.st()).side, 'date', 'the panel');
    eq(await V('[name="pwy"]'), '2018', 'the date in the panel');
    await time('12:45');
    await b.click('[data-pw-side] [data-side-ok]');
    await sleep(500);
    expect((await taken('phlnc001')).startsWith('2018-01-05T12:45'), `it was set to ${await taken('phlnc001')}`);
    eq((await w.st()).side, null, 'the panel closes');
  });
  await one('A date is set while Undo of a time is still on its way', async () => {
    await reset();
    await b.ev(`__allmylifeUndo.lib.change('Another time', [['set', 'phlnc001', 'taken', '2018-01-05T22:22:00']]).then(() => 1)`);
    await b.key('Escape');
    await about(['phlnc001']);
    await fillDate('2017', '3', '4');
    await b.ev(`(() => { window.__u = Promise.resolve(__allmylifeUndo.undo()); document.querySelector('[data-pw-side] [data-side-ok]').click(); return window.__u.then(() => 1); })()`);
    await sleep(600);
    eq(await taken('phlnc001'), '2017-03-04T10:00:00', 'the time Undo had brought back');
  });
  // ── found by the third review
  const go = (js) => b.ev(`(() => { window.__u = Promise.resolve(__allmylifeUndo.undo()); ${js} document.querySelector('[data-pw-side] [data-side-ok]').click(); return window.__u.then(() => 1); })()`).then(() => sleep(600));
  const shut = async () => { if ((await w.st()).side) await b.key('Escape'); };
  const other = (v, x = 'phlnc001') => b.ev(`__allmylifeUndo.lib.change('Another', [['set', '${x}', 'taken', ${J(v)}]]).then(() => 1)`);
  await one('Only the time is set while Undo of a date is still on its way', async () => {
    await reset();
    await other('2009-09-09T10:00:00');
    await shut();
    await about(['phlnc001']);
    await time('12:45');
    await go('');
    expect((await taken('phlnc001')).startsWith('2018-01-05T12:45'), `it was set to ${await taken('phlnc001')}`);
  });
  await one('A time taken away stays away, whatever Undo brings back', async () => {
    await reset();
    await other('2021-02-02', 'phlle001');
    await shut();
    await about(['phlnc001']);
    await time('');
    await w.pick(['phlle001']);
    await sleep(200);
    await go('');
    eq(await taken('phlle001'), '2021-02-02', 'its date');
  });
  await one('A time typed as it already was is the one that is set', async () => {
    await reset();
    await other('2018-01-05T22:22:00');
    await shut();
    await about(['phlnc001']);
    await time('22:22');
    await go('');
    expect((await taken('phlnc001')).startsWith('2018-01-05T22:22'), `it was set to ${await taken('phlnc001')}`);
  });
  await one('A photo that Undo puts back into Recently deleted keeps its date', async () => {
    await reset();
    await b.ev(`(async () => { await __allmylifeUndo.lib.change('Bin', [['set', 'phlnc001', 'deleted_at', new Date().toISOString()]]); await __allmylifeUndo.lib.change('Back', [['set', 'phlnc001', 'deleted_at', null]]); return 1; })()`);
    await sleep(300);
    await shut();
    await about(['phlnc001']);
    await fillDate('2012', '12', '12');
    await go('');
    const it = await w.item('phlnc001');
    eq([!!it.deleted_at, it.taken], [true, '2018-01-05T10:00:00'], 'deleted, and its date');
    await b.ev(`__allmylifeUndo.lib.change('Back again', [['set', 'phlnc001', 'deleted_at', null]]).then(() => 1)`);
  });
  await one('What is typed while the date is being saved stays', async () => {
    await reset();
    await shut();
    await about(['phlnc001']);
    await fillDate('2017', '3', '4');
    await b.ev(`(() => { document.querySelector('[data-pw-side] [data-side-ok]').click(); const i = document.querySelector('#pwTime'); i.value = '13:15'; i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    await sleep(700);
    eq([await taken('phlnc001'), (await w.st()).side], ['2017-03-04T10:00:00', 'date'], 'the first is saved, and the panel is still there');
    eq(await V('#pwTime'), '13:15', 'the time typed meanwhile');
    await o.shot('typed-on');
    await b.click('[data-pw-side] [data-side-ok]');
    await sleep(500);
    eq([(await taken('phlnc001')).slice(0, 16), (await w.st()).side], ['2017-03-04T13:15', null], 'the second');
  });
  await one('The tick stays when only the order of the picked ones changes', async () => {
    await reset();
    await other('2022-05-05T10:00:00');
    await shut();
    await about(['phlnc001', 'phlle001']);
    await fillDate('2014', '2', '1');
    await sleep(100);
    if (!(await box())) await b.click('[data-pw-side] [data-show] input');
    await b.ev('Promise.resolve(__allmylifeUndo.undo()).then(() => 1)');
    await sleep(400);
    eq(await box(), true, 'ticked by hand');
    await b.key('Escape');
  });
});

module.exports = { more, helpers: { more, photo, PHOTOS_LAYER, HOOKS }, row, bar, side, folk, viewer, tick, day, same, since, dayFaults, stackFaults, peopleFaults, dateFaults };
