/*
 * Search and filters, from the UX review of 29 Dec 2026 (docs/ARCHITECTURE.md, "Search and filters").
 *   npm test -- --only searchstay     the results stay beside what they open, of every kind, and in a small window
 *   npm test -- --only searchstayfaults   what the reviews found in that, each on its own (one alone: ALLMYLIFE_FAULT=3)
 *   npm test -- --only searchwords    what the bar says is what was found; nothing fades when nothing on the timeline matches
 *   npm test -- --only searchgroups   people, memories, photos, documents and Entertainment, each under its own name
 *   npm test -- --only searchhidden   a memory of a hidden layer is shown alone; the layer stays hidden
 *   npm test -- --only searchboth     a person and a search side by side, and Play starts with what is left
 *   npm test -- --only searchchapter  a chapter is one result; what is in it isn't counted
 *   npm test -- --only searchmany     Arabic, accents, emoji, nothing, the box in the dark, 10,000 memories and photos
 *   npm test -- --only searchlate     photos and documents that are read after the words were typed
 *   npm test -- --only searchfaults   what the reviews found, each on its own (one alone: ALLMYLIFE_FAULT=3)
 */
'use strict';
const { sleep } = require('./browser.cjs');
const { tools } = require('./safekeeping.cjs');
const D = require('./library-db.cjs');
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };
const eq = (got, want, what) => expect(JSON.stringify(got) === JSON.stringify(want), `${what}: ${JSON.stringify(got)} instead of ${JSON.stringify(want)}`);
const q = (x) => JSON.stringify(x);

const TEXT = `(x) => x.textContent.replace(/\\s+/g, ' ').trim()`;
function more(b, o) {
  return Object.assign(o, {
    type: async (t) => {
      await b.ev(`(() => { const i = document.querySelector('#search'); i.focus(); i.value = ${q(t)}; i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
      await sleep(120);
    },
    // The results as they are read: each heading, and under it a line per button.
    found: () => b.ev(`(() => { const box = document.querySelector('#searchResults'); if (box.hidden) return null; const T = ${TEXT}; const out = {}; let at = ''; for (const x of box.children) { if (x.matches('.sr-h')) out[(at = T(x))] = []; else (out[at] = out[at] || []).push(T(x)); } return out; })()`),
    heads: async () => Object.keys((await o.found()) || {}).filter(Boolean),
    bar: () => b.ev(`(() => { const f = document.querySelector('#filterBar'); return f.hidden ? '' : (${TEXT})(f); })()`),
    says: () => b.ev(`(() => { const x = document.querySelector('#filterBar:not([hidden]) .fb-sub'); return x ? (${TEXT})(x) : ''; })()`),
    chips: () => b.ev(`[...document.querySelectorAll('#filterBar:not([hidden]) .fb-chip')].map(${TEXT})`),
    // Which memories are drawn, and which of them are faded.
    lit: () => b.ev(`[...document.querySelectorAll('#lanes [data-ev]:not([opacity])')].map((x) => x.dataset.ev).sort()`),
    faded: () => b.ev(`document.querySelectorAll('#lanes [data-ev][opacity]').length`),
    drawn: (id) => b.ev(`!!document.querySelector('#lanes [data-ev="${id}"]')`),
    peek: () => b.ev(`(() => { const x = document.querySelector('#peekBar'); return x && !x.hidden ? (${TEXT})(x) : ''; })()`),
    whole: async () => { await b.ev(`(document.querySelector('#fitBtn').click(), 1)`); await sleep(500); },
    change: (js) => b.ev(`(__allmylifeUndo.change((d) => { ${js} }, 'Made for a check'), 1)`),
    menu: () => b.ev(`[...document.querySelectorAll('#ctxMenu button')].map((x) => x.querySelector('span').textContent.trim())`),
    explore: async () => { await b.click('#exploreBtn'); return o.menu(); },
    count: async () => (await o.text('#player .pl-count')).split(' · ')[0], // “1 of 3”, without how long it takes
    playing: () => o.until(`!document.querySelector('#player').hidden`, 'Play didn’t start'),
    lib: () => b.waitFor('__allmylifeUndo.lib && __allmylifeUndo.lib.state().loaded', 12000),
    // Made-up things of the library: written by the server, read again by the page.
    put: async (items) => {
      await b.ev('__allmylifeUndo.save().then(() => 1)');
      for (let i = 0; i < items.length; i += 2000) await D.testOp(b.port, 'write', { by: 'import:few', items: items.slice(i, i + 2000) });
      await b.ev('__allmylifeUndo.lib.load(false).then(() => 1)');
    },
  });
}
const photo = (id, x = {}) => ({ id, kind: 'photo', origin: 'import:few', file: `photos/${id}.jpg`, state: 'stored', w: 4, h: 3, bytes: 1000, shows: 1, on_timeline: 0, taken: '2020-03-14T10:00:00', taken_from: 'exif', ...x });
const doc = (id, name, x = {}) => ({ id, kind: 'document', format: 'pdf', origin: 'import:few', name, file: `pv/Papers/${name}.pdf`, state: 'stored', bytes: 1000, pages: 6, taken: '2014-06-01', taken_from: 'you', ...x });
const HOOKS = { env: { ALLMYLIFE_TEST_HOOKS: '1' }, allowErrors: true }; // (the made-up files aren't there)
const check = (name, fn, opts = {}) => ({ withDemo, shots }) => withDemo(name, async (b, dir) => {
  await b.setSize(1400, 900);
  await fn(b, more(b, tools(b, shots, name)), dir);
}, opts);

// ── 10. What was found
const words = check('searchwords', async (b, o) => {
  await o.lib();
  await o.put([doc('dc000001', 'First job contract'), doc('dc000002', 'Rental contract, Rua das Flores', { pages: 12, taken: '2018-09-03' })]);
  await o.whole();
  // Only documents: said, and the timeline stays as it is.
  await o.type('contract');
  eq([await o.says(), await o.faded()], ['2 documents found', 0], 'only documents match');
  expect(!/No memories match/.test(await o.text('#searchResults')), 'the list says that nothing matches');
  expect(!(await o.is(`document.querySelector('#filterBar [data-fb="fit"], #filterBar [data-fb="play"]')`)), 'there is nothing to show or play');
  await o.shot('docs');
  await o.type('first job');
  eq(await o.says(), '1 document found', 'one');
  // Nothing at all.
  await o.type('zzqq nothing');
  eq([await o.says(), await o.faded(), /Nothing found for “zzqq nothing”/.test(await o.text('#searchResults'))], ['Nothing found', 0, true], 'nothing');
  await o.shot('nothing');
  // A memory without a date, and one in a hidden layer: neither is on the timeline.
  await o.change(`d.events.push({ id: 'sw_no', layerId: 'l_home', title: 'Quokka picnic', start: '', notes: '', links: [], people: [], tags: [], photos: [] }); d.layers.find((l) => l.id === 'l_edu').hidden = true; d.events.find((e) => e.id === 'e20').notes += ' wombat';`);
  await o.type('quokka');
  eq([await o.says(), await o.faded()], ['1 memory without a date found', 0], 'without a date');
  await o.type('wombat');
  eq([await o.says(), await o.faded()], ['1 memory in a hidden layer found', 0], 'in a hidden layer');
  await o.change(`d.events.find((e) => e.id === 'e39').notes += ' wombat';`);
  await o.type('wombat');
  eq([await o.says(), await o.lit()], ['1 memory matches · the rest are faded · 1 more in a hidden layer', ['e39']], 'one of the two on the timeline');
  // Hiding that one's layer while the words stand: nothing is faded any more.
  await o.change(`d.layers.find((l) => l.id === 'l_travel').hidden = true;`);
  await sleep(150);
  eq([await o.says(), await o.faded()], ['2 memories in hidden layers found', 0], 'both hidden');
  // A time in which nothing happened: offered to go to, and its page; nothing faded.
  await o.type('1931');
  eq([(await o.found())[''].length, await o.faded()], [2, 0], 'an empty year');
}, HOOKS);

// ── 11. Groups
const groups = check('searchgroups', async (b, o) => {
  await o.lib();
  eq(await b.ev(`[document.querySelector('#search').placeholder, document.querySelector('#search').getAttribute('aria-label')]`), ['Search your life', 'Search your life'], 'the empty box');
  await o.change(`d.people.find((p) => p.id === 'p4').rel = 'friend'; const e = d.events.find((x) => x.id === 'e46'); e.items = [...(e.items || []), 'sg000001'];
    d.titles = [...(d.titles || []), { id: 'far', kind: 'movie', title: 'Chidinma’s Shore', year: '2010', ids: {}, byHand: true }];
    d.events.push({ id: 'sg_far', title: 'Chidinma’s Shore', start: '', layerId: 'l_hobby', solo: true, titles: ['far'], notes: '', links: [], people: [], tags: [], related: [], photos: [] });`);
  await o.put([photo('sg000001', { place: 'Sintra, Portugal', lat: 38.8, lon: -9.38, people: ['p4'] }), photo('sg000002', { taken: '2021-05-06T10:00:00', caption: 'Chidinma at the lake' }), photo('sg000003', { kind: 'video', file: 'photos/sg000003.mp4', people: ['p4'], taken: '2019-02-01T10:00:00' }), doc('sg000004', 'Letter to Chidinma')]);
  await b.ev(`__allmylifeUndo.lib.change('Tag', [['person', 'sg000001', 'p4', true], ['person', 'sg000003', 'p4', true]])`);
  await o.type('Chidinma');
  eq(await o.heads(), ['People', 'Memories', 'Photos and videos', 'Documents', 'Entertainment'], 'the groups');
  const f = await o.found();
  expect(/Chidinma ?Friend · 4 memories ?Open page$/.test(f.People[0]) && f.People.length === 1, `the person: ${q(f.People)}`);
  eq([f.Memories.length, f.Documents.length, f.Entertainment.length], [4, 1, 1], 'how many of each');
  expect(f['Photos and videos'].some((x) => /^Sintra, 14 Mar(ch)? 2020 ?In “Surprise 30th in Sintra”, with Chidinma ?Photo$/.test(x)), `the photo in a memory: ${q(f['Photos and videos'])}`);
  expect(f['Photos and videos'].some((x) => /^Chidinma at the lake ?6 May 2021 ?Photo$/.test(x)), `the loose photo: ${q(f['Photos and videos'])}`);
  expect(f['Photos and videos'].some((x) => /Video$/.test(x)), `the video: ${q(f['Photos and videos'])}`);
  // (For the picture: something to see where the made-up photos have no file.)
  await b.ev(`(() => { document.querySelectorAll('#searchResults img').forEach((x, i) => { const c = document.createElement('canvas'); c.width = c.height = 68; const g = c.getContext('2d'); const l = g.createLinearGradient(0, 0, 0, 68); [['#7db4e6', '#d9c08a'], ['#f0a868', '#5b6fa8'], ['#8fc7a8', '#3f6f8f']][i % 3].forEach((k, j) => l.addColorStop(j, k)); g.fillStyle = l; g.fillRect(0, 0, 68, 68); x.src = c.toDataURL(); }); return 1; })()`);
  await o.shot('groups');
  // The arrows walk through all of it, and back to the box.
  const n = await b.ev(`document.querySelectorAll('#searchResults button').length`);
  await b.key('ArrowDown');
  for (let i = 1; i < n; i++) await b.key('ArrowDown');
  expect(await o.is(`document.activeElement === [...document.querySelectorAll('#searchResults button')].pop()`), 'the arrows don’t reach the last one');
  for (let i = 0; i < n; i++) await b.key('ArrowUp');
  eq(await b.ev('document.activeElement.id'), 'search', 'back in the box');
  // Her page.
  await b.ev(`([...document.querySelectorAll('#searchResults button')].find((x) => /Open page/.test(x.textContent)).click(), 1)`);
  await o.until(`!document.querySelector('#peopleWin').hidden && /Chidinma/.test(document.querySelector('#pplPanel').textContent)`, 'her page didn’t open');
  eq(await b.ev(`[document.querySelector('#search').value, document.querySelector('#searchResults').hidden]`), ['Chidinma', false], 'the results stay beside her page');
  await b.click('#srClose');
  eq(await b.ev(`document.querySelector('#search').value`), '', 'the search is over');
  await b.key('Escape');
  await b.key('Escape');
  await o.until(`document.querySelector('#peopleWin').hidden`, 'People stays');
  // Enter opens the first one, the one that is marked.
  await o.type('Chidinma');
  expect(await o.is(`document.querySelectorAll('#searchResults .hot').length === 1 && document.querySelector('#searchResults button').matches('.hot')`), 'what Enter opens isn’t marked');
  await b.key('Enter');
  await o.until(`!document.querySelector('#peopleWin').hidden`, 'Enter');
  await b.key('Escape');
  await b.key('Escape');
  // A photo: seen at once, large; closing it leaves you in the library, at what was found.
  await o.type('Chidinma at the lake');
  await b.ev(`(document.querySelector('#searchResults [data-pic-go]').click(), 1)`);
  await o.until(`!document.querySelector('#lightbox').hidden && /6 May 2021/.test(document.querySelector('#lbCap').textContent)`, 'the photo didn’t open');
  await sleep(200);
  expect(await o.is(`document.querySelector('#lightbox').contains(document.activeElement)`), 'the keyboard isn’t in the photo');
  await b.key('Escape');
  eq(await b.ev(`[__allmylifePhotos.state().open, __allmylifePhotos.state().shown.length, document.querySelector('[data-pw-q]').value]`), [true, 1, 'Chidinma at the lake'], 'after closing it');
  await b.ev(`(LLPhotos.close(), 1)`);
  // Many: a few of each, and the way to all. The list grows where it is and the keyboard goes on in it.
  await o.type('london');
  const some = (await o.found()).Memories;
  expect(some.length <= 7 && /^Show all \d+$/.test(some[some.length - 1]), `too many: ${q(some)}`);
  const all = +/\d+/.exec(some[some.length - 1])[0];
  await o.shot('some');
  await b.ev(`(document.querySelector('#searchResults [data-sr-all="mem"]').focus(), document.querySelector('#searchResults [data-sr-all="mem"]').click(), 1)`);
  eq([(await o.found()).Memories.length, await o.is(`document.activeElement.matches('#searchResults [data-id]')`)], [all, true], 'all of them');
  await o.type('londo');
  expect((await o.found()).Memories.length <= 7, 'other words start small again');
  // Names that begin with it come first.
  await o.type('sintra');
  expect(/^Surprise 30th in Sintra/.test((await o.found()).Memories[0]), 'the name goes before the notes');
  // Photo days aren't memories.
  await o.change(`d.settings.photosLayer = 'l_ph'; d.layers.unshift({ id: 'l_ph', name: 'Photos', icon: '', color: '#3f7d78', kind: 'moment', size: 100 });`);
  await o.put([photo('sg000005', { on_timeline: 1, caption: 'Narwhal', taken: '2012-06-05T10:00:00' })]);
  await b.ev(`__allmylifeUndo.lib.change('Tag', [['set', 'sg000005', 'place', 'Nuuk']])`);
  await o.until(`__allmylifeUndo.data().events.some((e) => e.photosDay)`, 'the day of the photo');
  await o.type('narwhal');
  eq([await o.heads(), await o.says()], [['Photos and videos'], '1 photo day matches · the rest are faded'], 'a photo and its day');
}, HOOKS);

// ── 12. A hidden layer
const hidden = check('searchhidden', async (b, o) => {
  await o.change(`d.layers.find((l) => l.id === 'l_edu').hidden = true;`);
  const steps = await o.steps();
  const isHidden = () => b.ev(`__allmylifeUndo.data().layers.find((l) => l.id === 'l_edu').hidden`);
  const row = () => b.ev(`[...document.querySelectorAll('#lanes [data-ev]')].map((x) => x.dataset.ev).filter((id) => __allmylifeUndo.data().events.find((e) => e.id === id).layerId === 'l_edu')`);
  await o.type('Queen');
  await b.ev(`(document.querySelector('#searchResults [data-id="e18"]').click(), 1)`);
  await o.until(`document.querySelector('#popover .ev-card')`, 'its card');
  eq([await isHidden(), await o.steps(), await row()], [true, steps, ['e18']], 'only this memory, and nothing changed');
  eq(await o.peek(), 'Education is hidden. Only this memory is shown.Show the whole layer×', 'what is said');
  await b.key('Escape');
  await o.shot('alone');
  // In a small window the words stay there too.
  await b.setSize(700, 620);
  await sleep(300);
  const pk = await b.ev(`(() => { const t = document.querySelector('#peekBar .pk-t'); const x = document.querySelector('#peekBar .x').getBoundingClientRect(); return [t.clientWidth >= t.scrollWidth, innerWidth - x.right < 40]; })()`);
  eq(pk, [true, true], 'the words and the × in a small window');
  await b.setSize(1400, 900);
  await sleep(300);
  // Its label says so, and offers the layer; nothing else can be put in it.
  eq(await b.ev(`[!!document.querySelector('#lanes [data-hide="l_edu"]'), !!document.querySelector('#lanes [data-unhide="l_edu"]'), !!document.querySelector('#lanes [data-fold="l_edu"]')]`), [false, true, false], 'the buttons of its label');
  const at = await b.ev(`(() => { const r = document.querySelector('#lanes [data-layer-label="l_edu"] rect').getBoundingClientRect(); const w = document.querySelector('#lanesWrap').getBoundingClientRect(); const m = document.querySelector('#lanes [data-ev="e18"]').getBoundingClientRect(); return { x: m.right + 200 < w.right - 20 ? w.right - 30 : w.left + 200, y: r.top + r.height / 2 }; })()`);
  await b.ev(`(() => { const w = document.elementFromPoint(${at.x}, ${at.y}); for (const t of ['pointerdown', 'pointerup']) w.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, clientX: ${at.x}, clientY: ${at.y}, button: 0, pointerId: 1, isPrimary: true })); return 1; })()`);
  await sleep(500);
  expect(await o.is(`document.querySelector('#popover').hidden`), 'a click beside it starts a new memory in the hidden layer');
  // Editing it keeps the layer hidden.
  await b.ev(`(__allmylifeUndo.edit('e18'), 1)`);
  await o.until(`document.querySelector('#popover [name="title"]')`, 'the form');
  await b.ev(`(() => { const t = document.querySelector('#popover [name="title"]'); t.value = 'Queen’s College'; t.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#popover [type="submit"]').click(); return 1; })()`);
  await o.until(`__allmylifeUndo.data().events.find((e) => e.id === 'e18').title === 'Queen’s College'`, 'the edit');
  eq([await isHidden(), await row()], [true, ['e18']], 'after an edit');
  // Another memory of the layer takes its place; one of a layer you see ends it.
  await o.type('Journalism');
  await b.ev(`(document.querySelector('#searchResults [data-id="e20"]').click(), 1)`);
  await o.until(`document.querySelector('#popover .ev-card')`, 'the other card');
  eq([await isHidden(), await row()], [true, ['e20']], 'the other one');
  await b.key('Escape');
  await b.ev(`(document.querySelector('#peekBar [data-peek="end"]').click(), 1)`);
  await sleep(150);
  eq([await o.peek(), await row(), await isHidden()], ['', [], true], 'its ×');
  await o.type('Journalism');
  await b.ev(`(document.querySelector('#searchResults [data-id="e20"]').click(), 1)`);
  await o.until(`document.querySelector('#popover .ev-card')`, 'once more');
  await b.key('Escape');
  await b.key('Escape'); // (the search)
  eq([await b.ev(`document.querySelector('#search').value`), await row()], ['', ['e20']], 'Esc ends the search first');
  await b.key('Escape');
  await sleep(150);
  eq([await o.peek(), await row()], ['', []], 'then this');
  // The whole layer: one step, which Undo takes back.
  await o.type('Journalism');
  await b.ev(`(document.querySelector('#searchResults [data-id="e20"]').click(), 1)`);
  await o.until(`document.querySelector('#popover .ev-card')`, 'and again');
  await b.key('Escape');
  await b.key('Escape');
  const s2 = await o.steps();
  await b.ev(`(document.querySelector('#peekBar [data-peek="all"]').click(), 1)`);
  await sleep(200);
  eq([await isHidden(), (await row()).length > 1, await o.peek(), (await o.steps()) - s2], [false, true, '', 1], 'the whole layer');
  await o.undo();
  await sleep(200);
  eq([await isHidden(), await row(), await o.peek()], [true, [], ''], 'Undo hides all of it again');
  // Nothing of it is in the saved file, and it isn't in a snapshot.
  expect(!/peek/i.test(JSON.stringify(await o.data())), 'it is saved with the timeline');
  // Folded, and a layer of days.
  await o.change(`const l = d.layers.find((x) => x.id === 'l_edu'); l.folded = true;`);
  await o.type('Journalism');
  await b.ev(`(document.querySelector('#searchResults [data-id="e20"]').click(), 1)`);
  await o.until(`document.querySelector('#popover .ev-card')`, 'folded');
  expect(await b.ev(`document.querySelector('#lanes [data-ev="e20"] text') !== null`), 'its name isn’t there when the layer was folded');
});

// ── 13. Side by side
const both = check('searchboth', async (b, o) => {
  await o.whole();
  await b.click('#peopleBtn');
  await o.press('#peopleWin [data-pp-open="p5"]');
  await o.until(`!document.querySelector('#pplPanel').hidden`, 'Sam');
  await o.press('#pplPanel [data-pp-showtl]').catch(async () => { throw new Error(`the panel: ${await o.text('#pplPanel')}`); });
  await sleep(700);
  await b.key('Escape'); // the panel; Sam stays lit
  await o.whole();
  expect(/^Sam Whitfield/.test(await o.bar()), `Sam isn’t lit up: ${await o.bar()}`);
  const sam = await o.lit();
  await o.shot('one');
  await o.type('Hackney');
  eq([await o.chips(), await o.says(), await o.lit()], [['Sam Whitfield×', 'Hackney×'], '1 memory has both', ['e13']], 'Sam and Hackney');
  await o.type('London');
  const two = await o.lit();
  expect(two.length > 1 && two.every((id) => sam.includes(id)), `Sam and London light up ${q(two)}`);
  eq(await o.says(), `${two.length} memories have both`, 'how many');
  eq((await o.found())['Memories with Sam Whitfield'].filter((x) => !/^\d+ more/.test(x)).length, two.length, 'the list has the same ones');
  expect(/^\d+ more without Sam Whitfield$/.test(await o.text('#searchResults [data-sr-alone]')), 'the others aren’t mentioned');
  await b.ev(`(document.querySelector('#searchResults').hidden = true, 1)`);
  await o.shot('both');
  // Beside a panel, in a small window: two rows, nothing cut off but a long name, the way out at the end.
  for (const w of [1000, 700, 520]) {
    await b.setSize(w, 640);
    await sleep(250);
    const r = await b.ev(`(() => { const f = document.querySelector('#filterBar'); const c = f.querySelector('[data-fb="clear"]').getBoundingClientRect(); return [f.offsetHeight <= 72, f.getBoundingClientRect().right - c.right < 24, f.scrollWidth <= f.clientWidth]; })()`);
    eq(r, [true, true, true], `the bar in a window of ${w}`);
  }
  await b.setSize(1400, 900);
  await sleep(250);
  // Play: these first, the whole life beside it.
  eq(await o.text('#filterBar [data-fb="play"]'), `▶ Play these ${two.length}`, 'the button');
  await o.press('#filterBar [data-fb="play"]');
  await o.playing();
  eq([await o.count(), await b.ev(`document.querySelector('.pl-scope').selectedOptions[0].textContent`)], [`1 of ${two.length}`, 'Only Sam Whitfield · London'], 'Play');
  await b.ev(`(() => { const s = document.querySelector('.pl-scope'); s.value = '0'; s.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
  expect(+/of (\d+)/.exec(await o.count())[1] > 30, 'the whole life in Play');
  await b.ev(`(() => { const s = document.querySelector('.pl-scope'); s.value = [...s.options].find((x) => /^Only/.test(x.textContent)).value; s.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
  eq(await o.count(), `1 of ${two.length}`, 'and back');
  await b.key('Escape');
  await sleep(500);
  eq((await o.explore()).slice(0, 2), [`Play these ${two.length}`, 'Play your whole life'], 'Explore');
  await o.shot('explore');
  await sleep(400);
  if (await o.is(`document.querySelector('#ctxMenu').hidden`)) await o.explore(); // (the other views closed it)
  await b.click('#ctxMenu [data-ctx="play"]');
  await o.playing();
  eq(await o.count(), `1 of ${two.length}`, 'Play from Explore');
  await b.key('Escape');
  await sleep(500);
  await o.explore();
  await b.click('#ctxMenu [data-ctx="playall"]');
  await o.playing();
  expect(+/of (\d+)/.exec(await o.count())[1] > 30, 'the whole life from Explore');
  await b.key('Escape');
  await sleep(500);
  // Each label takes away its own; Clear all takes both.
  await o.press('#filterBar [data-fb="nofilter"]');
  expect((await o.chips()).length === 0 && /^Search: London/.test(await o.bar()), `without Sam: ${await o.bar()}`);
  eq((await o.explore())[0], await o.text('#filterBar [data-fb="play"]').then((x) => x.slice(2)), 'Play with a search alone');
  await b.key('Escape');
  await b.ev(`(__allmylifeUndo.edit && 1)`);
  await b.click('#lanes [data-ev="e13"] .shape');
  await o.until(`document.querySelector('#popover .ev-card')`, 'a card');
  await o.press('#popover [data-person="p5"]');
  await sleep(300);
  eq((await o.chips()).length, 2, 'Sam chosen on a card, over the search');
  await o.press('#filterBar [data-fb="nosearch"]');
  expect((await o.chips()).length === 0 && /^Sam Whitfield/.test(await o.bar()) && (await b.ev(`document.querySelector('#search').value`)) === '', 'without the search');
  await o.type('London');
  await o.press('#filterBar [data-fb="clear"]');
  await sleep(150);
  eq([await o.bar(), await o.faded(), await b.ev(`document.querySelector('#search').value`)], ['', 0, ''], 'Clear all');
  eq((await o.explore())[0], 'Play your life', 'Explore with nothing chosen');
  await b.key('Escape');
  // Nothing has both: said, and Sam stays lit.
  await o.press('#peopleBtn');
  await o.press('#peopleWin [data-pp-open="p5"]');
  await o.press('#pplPanel [data-pp-showtl]');
  await sleep(700);
  await b.key('Escape');
  await o.whole();
  await o.type('choir');
  eq([await o.says(), await o.lit()], ['No memory has both', sam], 'nothing has both');
  expect(!(await o.is(`document.querySelector('#filterBar [data-fb-more] button')`)), 'more matches are offered though nothing has both');
  await o.shot('neither');
  // Esc: the words first, then Sam.
  await b.key('Escape');
  expect(/^Sam Whitfield/.test(await o.bar()), 'Esc took Sam too');
  await b.key('Escape');
  eq(await o.bar(), '', 'the second Esc');
});

// ── 26. A chapter
const chapter = check('searchchapter', async (b, o) => {
  await o.whole();
  await o.type('ca');
  const f = await o.found();
  expect(/^Early career ?Oct 2013 – Apr 2018 ?Open chapter$/.test((f.Chapters || [])[0] || ''), `the chapter: ${q(f)}`);
  eq(await b.ev(`document.querySelector('#searchResults [data-ch-go] mark').textContent`), 'ca', 'the letters that match');
  expect(/^Cape Town for Tobi's wedding/.test(f.Memories[0]), `the first memory: ${q(f.Memories)}`);
  const lit = await o.lit();
  for (const id of ['e26', 'e27', 'e18', 'e19']) expect(!lit.includes(id), `${id} counts as a match, for its chapter or its layer (Education)`);
  await o.shot('ca');
  // Its own name in full still finds a layer's memories.
  await o.type('education');
  expect((await o.lit()).includes('e18'), 'a layer’s whole name finds nothing');
  // Opened: its page, and from there the timeline goes there, with nothing faded.
  await o.type('Early career');
  await b.key('Enter');
  await o.until(`!!document.querySelector('#modal:not([hidden]) .lk')`, 'no page of the chapter');
  await b.click('.lk [data-lk-zoom]');
  await sleep(700);
  const v = await b.ev(`(() => { const s = document.querySelector('#chapters [data-ch="ch3"] rect').getBoundingClientRect(); const w = document.querySelector('#lanesWrap').getBoundingClientRect(); return s.width / w.width; })()`);
  expect(v > 0.5 && v < 1, `the chapter fills ${v} of the timeline`);
  eq([await o.faded(), await o.says(), await b.ev(`document.querySelector('#searchResults').hidden`)], [0, '1 chapter found', false], 'in the chapter');
  await b.ev(`(document.querySelector('#srClose').click(), document.querySelector('#searchClear').click(), 1)`);
  eq(await o.bar(), '', 'the search is over');
});

// ── Awkward words, many things, the dark
const many = check('searchmany', async (b, o) => {
  await o.lib();
  await o.change(`d.people.push({ id: 'sm_ar', name: 'ليلى حدّاد' }, { id: 'sm_ac', name: 'José Ñandú 🎈' }); d.chapters.push({ id: 'sm_ch', name: 'سنوات بيروت', start: '1960', end: '1965', color: '#557799' });
    d.events.push({ id: 'sm_1', layerId: 'l_home', title: 'عيد ميلاد ليلى 🎂', start: '1961-05-04', notes: '', links: [], people: ['sm_ar'], tags: [], photos: [] }, { id: 'sm_2', layerId: 'l_home', title: 'İstanbul <b>& more</b>', start: '1962-05-04', notes: '', links: [], people: [], tags: [], photos: [] });`);
  await o.type('ليلى');
  eq([(await o.found()).People.length, (await o.found()).Memories.length], [1, 1], 'Arabic');
  await o.shot('arabic');
  await o.type('بيروت');
  eq((await o.found()).Chapters.length, 1, 'an Arabic chapter');
  await o.type('josé');
  eq((await o.found()).People.length, 1, 'an accent');
  await o.type('🎂');
  eq((await o.found()).Memories.length, 1, 'an emoji');
  await o.type('stanbul');
  expect(/^İstanbul <b>& more<\/b>/.test((await o.found()).Memories[0]), `signs in a name: ${q(await o.found())}`);
  for (const t of ['   ', '#', '<', '"', '\\', '(']) {
    await o.type(t);
    expect(!t.trim() ? (await o.found()) === null && (await o.bar()) === '' : (await o.found()) !== null, `“${t}”`);
  }
  await o.type('x'.repeat(4000));
  eq(await o.says(), 'Nothing found', 'a very long search');
  // The words of the empty box can be read, light and dark.
  await b.key('Escape');
  for (const scheme of ['light', 'dark']) {
    await b.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    await sleep(200);
    const c = await b.ev(`(() => { const i = document.querySelector('#search'); const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); const px = (over, c, a = 1) => { cv.globalAlpha = 1; cv.fillStyle = over; cv.fillRect(0, 0, 1, 1); if (c) (cv.globalAlpha = a), (cv.fillStyle = c), cv.fillRect(0, 0, 1, 1); return [...cv.getImageData(0, 0, 1, 1).data].slice(0, 3); }; const L = (p) => { const [r, g, b] = p.map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; }; const s = getComputedStyle(i, '::placeholder'); const bg = getComputedStyle(i).backgroundColor; const [x, y] = [L(px(bg)), L(px(bg, s.color, +s.opacity))].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); })()`);
    console.log(`     the empty box, ${scheme}: ${c.toFixed(1)} to 1`);
    expect(c >= 4.5, `the words in the empty box are too faint when ${scheme}: ${c.toFixed(2)} to 1`);
    await o.shot(`empty-${scheme}`);
  }
  await b.cdp('Emulation.setEmulatedMedia', { features: [] });
  // 10,000 memories and 10,000 photos.
  await o.change(`for (let i = 0; i < 10000; i++) d.events.push({ id: 'mm' + i, layerId: 'l_travel', title: (i % 2 ? 'Otter walk ' : 'Rainy day ') + i, start: (1950 + (i % 70)) + '-0' + (1 + (i % 9)) + '-1' + (i % 9), notes: 'by the river', links: [], people: i % 3 ? [] : ['p5'], tags: [], photos: [] });`);
  await o.put(Array.from({ length: 10000 }, (_, i) => photo(`mp${String(i).padStart(6, '0')}`, { caption: i % 2 ? 'Otter' : 'Rain', taken: `${1960 + (i % 60)}-05-0${1 + (i % 9)}T10:00:00` })));
  await sleep(500);
  const time = (t) => b.ev(`(() => { const i = document.querySelector('#search'); i.focus(); i.value = ${q(t)}; const t0 = performance.now(); i.dispatchEvent(new Event('input', { bubbles: true })); return Math.round(performance.now() - t0); })()`);
  const ms = [];
  for (const t of ['o', 'ot', 'ott', 'otte', 'otter']) ms.push(await time(t)), await sleep(300);
  console.log(`     each letter with 10,000 memories and 10,000 photos: ${ms.join(', ')} ms`);
  expect(Math.max(...ms.slice(1)) < 700, `a letter takes ${ms.join(', ')} ms`);
  const f = await o.found();
  expect(f.Memories.length < 10 && f['Photos and videos'].length < 10, 'the list is as long as what was found');
  await o.type('otter walk');
  eq(await o.says(), '5,000 memories match · the rest are faded', 'the bar');
  await b.ev(`(document.querySelector('#searchResults [data-sr-all="mem"]').click(), 1)`);
  const n = (await o.found()).Memories;
  expect(n.length <= 210 && /^Show \d+ more/.test(n[n.length - 1]), `more of them: ${n.length}, “${n[n.length - 1]}”`);
}, HOOKS);

// ── Read later
const late = check('searchlate', async (b, o) => {
  await o.lib();
  // The library is asked for again and answers late: its things come into the open list by themselves.
  await b.ev(`__allmylifeUndo.save().then(() => 1)`);
  await D.testOp(b.port, 'write', { by: 'import:few', items: [doc('sl000001', 'Axolotl papers'), photo('sl000002', { caption: 'Axolotl' })] });
  await o.type('axolotl');
  eq(await o.says(), 'Nothing found', 'before it is read');
  await b.ev('__allmylifeUndo.lib.load(false).then(() => 1)');
  await o.until(`/1 photo and 1 document found/.test(document.querySelector('#filterBar').textContent)`, 'what was read later isn’t in the bar', 3000);
  eq(await o.heads(), ['Photos and videos', 'Documents'], 'what was read later isn’t in the list');
  // Cleared before the answer: nothing opens again.
  await D.testOp(b.port, 'write', { by: 'import:few', items: [doc('sl000003', 'Axolotl again')] });
  await o.type('axolotl');
  await b.key('Escape');
  await b.ev('__allmylifeUndo.lib.load(false).then(() => 1)');
  await sleep(400);
  eq([await o.found(), await o.bar()], [null, ''], 'a late answer to a search that is over');
  // Deleted elsewhere while the list is open: a press on it says so or does nothing, it never fails.
  await o.type('axolotl');
  await b.ev(`__allmylifeUndo.lib.change('Delete it', [['set', 'sl000002', 'deleted_at', '2026-12-01T00:00:00.000Z']])`);
  await sleep(300);
  eq(await o.heads(), ['Documents'], 'one deleted while the list is open');
}, HOOKS);

// ── What Astra and Sol found on 30 Dec 2026, each on its own: one that fails doesn't stop the others.
const faults = check('searchfaults', async (b, o) => {
  await o.lib();
  const bad = [];
  const one = process.env.ALLMYLIFE_FAULT; // (only some of them: ALLMYLIFE_FAULT=3 or 3,7)
  let ran = 0;
  const birth = await b.ev('__allmylifeUndo.data().settings.birth');
  const that = async (name, fn) => {
    if (one && !one.split(',').includes(name.split(' ')[0])) return;
    ran++;
    try { await fn(); } catch (e) { bad.push(`${name}: ${e.message}`); }
    for (let i = 0; i < 9 && (await o.is(`['#player', '#lightbox', '#ctxMenu', '#menu', '#popover', '#modal', '#otdPanel', '#daySheet', '#photosWin', '#libPanel', '#filterBar', '#peekBar'].some((x) => { const el = document.querySelector(x); return el && !el.hidden; }) || !!document.querySelector('#search').value`)); i++) await b.key('Escape');
    await o.change(`for (const l of d.layers) l.hidden = false; delete d.settings.startYear; delete d.settings.endYear; d.settings.birth = ${q(birth)};`);
    await o.whole();
  };
  const hide = (id) => o.change(`d.layers.find((l) => l.id === '${id}').hidden = true;`);
  const isHidden = (id) => b.ev(`__allmylifeUndo.data().layers.find((l) => l.id === '${id}').hidden === true`);
  const row = () => b.ev(`[...document.querySelectorAll('#lanes [data-ev]')].map((x) => x.dataset.ev).filter((id) => { const d = __allmylifeUndo.data(); const e = d.events.find((x) => x.id === id); return d.layers.find((l) => l.id === e.layerId).hidden; })`);
  const card = () => o.until(`document.querySelector('#popover .ev-card')`, 'its card');
  const open = async (words, id) => { await o.type(words); await b.ev(`(document.querySelector('#searchResults [data-id="${id}"]').click(), 1)`); };
  const press = (sel, x = {}) => b.ev(`(() => { const el = document.querySelector(${q(sel)}); const r = el.getBoundingClientRect(); const at = { bubbles: true, cancelable: true, clientX: r.left + Math.min(8, r.width / 2), clientY: r.top + r.height / 2, button: 0, pointerId: 1, isPrimary: true, ...${q(x)} }; for (const t of ['pointerdown', 'pointerup']) el.dispatchEvent(new PointerEvent(t, at)); return 1; })()`);
  const focused = () => b.ev(`(() => { const a = document.activeElement; return a === document.body ? 'nowhere' : a.id || a.dataset.fb || a.tagName; })()`);
  // Another window saves a changed timeline; this one is looked at again.
  const elsewhere = async (js) => {
    await b.ev('__allmylifeUndo.save().then(() => 1)');
    await b.ev(`(async () => { const r = await fetch('/api/data'); const d = await r.json(); const base = d.updatedAt; ${js} d.updatedAt = new Date(Date.now() + 1000).toISOString(); const a = await fetch('/api/data', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-AllMyLife-Base': base }, body: JSON.stringify(d) }); if (!a.ok) throw new Error('not saved: ' + a.status); document.dispatchEvent(new Event('visibilitychange')); return 1; })()`);
    await sleep(600);
  };

  await that('1 Delete after a hidden memory went from sight', async () => {
    await hide('l_edu');
    await open('Queen', 'e18');
    await card();
    await b.ev(`(document.querySelector('#popover [data-zoom]').click(), 1)`);
    await sleep(700);
    await b.ev(`(document.querySelector('#peekBar [data-peek="end"]').click(), 1)`);
    await sleep(150);
    await b.key('Delete');
    await sleep(200);
    expect(await o.has('e18'), 'a memory nobody sees was deleted');
    // Picked with Ctrl, too.
    await open('Queen', 'e18');
    await card();
    await b.key('Escape');
    await press('#lanes [data-ev="e18"] .shape', { ctrlKey: true });
    await sleep(150);
    expect(await o.is(`!document.querySelector('#selBar').hidden`), 'it wasn’t picked');
    await b.ev(`(document.querySelector('#peekBar [data-peek="end"]').click(), 1)`);
    await sleep(150);
    expect(await o.is(`document.querySelector('#selBar').hidden`), 'it stays picked while nobody sees it');
  });
  await that('2 a memory outside the years shown', async () => {
    await o.change(`d.settings.startYear = 2012; d.events.push({ id: 'sf_old', layerId: 'l_home', title: 'Pangolin parade', start: '1999-05-04', notes: '', links: [], people: [], tags: [], photos: [] });`);
    await o.type('pangolin');
    eq([await o.says(), await o.faded()], ['1 memory outside the years shown found', 0], 'what is said');
    await b.key('Enter');
    await card();
    expect(/Pangolin parade/.test(await o.text('#popover')), 'another card');
    await b.key('Escape');
    await o.change(`d.events = d.events.filter((e) => e.id !== 'sf_old');`);
  });
  await that('3 Play while another window changes the timeline', async () => {
    await o.change(`for (const i of [1, 2, 3]) d.events.push({ id: 'sf_p' + i, layerId: 'l_home', title: 'Ibex ' + i, start: '201' + i + '-05-04', notes: '', links: [], people: [], tags: [], photos: [] });`);
    await o.type('ibex');
    await b.ev(`(document.querySelector('#filterBar [data-fb="play"]').click(), 1)`);
    await o.playing();
    eq(await o.count(), '1 of 3', 'before');
    await elsewhere(`d.events = d.events.filter((e) => e.id !== 'sf_p2');`);
    eq(await o.count(), '1 of 2', 'one was deleted elsewhere');
    await elsewhere(`d.events = d.events.filter((e) => !/^sf_p/.test(e.id));`);
    expect(await o.is(`document.querySelector('#player').hidden`), 'it plays what is gone');
  });
  await that('4 another memory ends the one shown alone', async () => {
    await hide('l_edu');
    await open('Queen', 'e18');
    await card();
    await b.key('Escape');
    await b.key('Escape');
    eq(await row(), ['e18'], 'shown alone');
    await press('#lanes [data-ev="e39"] .shape');
    await card();
    eq([await row(), await o.peek()], [[], ''], 'after a click on another');
    await b.key('Escape');
    // One without a date, from the search.
    await o.change(`d.events.push({ id: 'sf_no', layerId: 'l_home', title: 'Quokka picnic', start: '', notes: '', links: [], people: [], tags: [], photos: [] });`);
    await open('Queen', 'e18');
    await card();
    await b.key('Escape');
    await open('quokka', 'sf_no');
    await o.until(`document.querySelector('#popover form')`, 'its form');
    eq(await row(), [], 'after one without a date');
    await b.key('Escape');
    await o.change(`d.events = d.events.filter((e) => e.id !== 'sf_no');`);
  });
  await that('5 the days of a hidden layer', async () => {
    await o.change(`d.layers.push({ id: 'l_fb', name: 'Facebook days', color: '#4466cc', hidden: true }); for (const i of [1, 2]) d.events.push({ id: 'sf_d' + i, layerId: 'l_fb', title: 'Posts', start: '2015-03-0' + i, source: { kind: 'facebook', part: 'posts', day: '2015-03-0' + i }, posts: [{ id: 'x' + i, t: '2015-03-0' + i + 'T10:00:00', title: '', text: 'Narwhal ' + i }], notes: '', links: [], people: [], tags: [], photos: [] });`);
    await open('narwhal 1', 'sf_d1');
    await o.until(`document.querySelector('#daySheet:not([hidden]), .day-sheet:not([hidden])')`, 'the day');
    eq(await row(), ['sf_d1'], 'the first day');
    await b.ev(`(document.querySelector('[data-ds-step="1"]').click(), 1)`);
    await sleep(500);
    eq(await row(), ['sf_d2'], 'the next day');
    await o.change(`d.events = d.events.filter((e) => e.layerId !== 'l_fb'); d.layers = d.layers.filter((l) => l.id !== 'l_fb');`);
  });
  await that('6 the notes of a movie without a date in a hidden layer', async () => {
    await o.change(`d.layers.push({ id: 'l_mov', name: 'Movies', color: '#4466cc', holds: 'movie', hidden: true }); d.titles = [...(d.titles || []), { id: 'sf_t', kind: 'movie', title: 'Okapi Nights', year: '2010', ids: {}, byHand: true }]; d.events.push({ id: 'sf_m', title: 'Okapi Nights', start: '', layerId: 'l_mov', solo: true, titles: ['sf_t'], notes: '', links: [], people: [], tags: [], related: [], photos: [] });`);
    await b.ev(`(__allmylifeUndo.edit('sf_m'), 1)`);
    await o.until(`document.querySelector('#popover [name="notes"]')`, 'the form');
    await b.ev(`(() => { const t = document.querySelector('#popover [name="notes"]'); t.value = 'Seen twice'; t.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#popover [type="submit"]').click(); return 1; })()`);
    await o.until(`__allmylifeUndo.data().events.find((e) => e.id === 'sf_m').notes === 'Seen twice'`, 'the edit');
    const still = await isHidden('l_mov');
    await o.change(`d.events = d.events.filter((e) => e.layerId !== 'l_mov'); d.layers = d.layers.filter((l) => l.id !== 'l_mov');`);
    expect(still, 'its layer is shown');
  });
  await that('7 a photo dropped after an edit in a hidden layer', async () => {
    await hide('l_edu');
    await b.ev(`(__allmylifeUndo.edit('e18'), 1)`);
    await o.until(`document.querySelector('#popover [name="title"]')`, 'the form');
    await b.ev(`(() => { const t = document.querySelector('#popover [name="title"]'); t.value = 'Queen’s College!'; t.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#popover [type="submit"]').click(); return 1; })()`);
    await o.until(`__allmylifeUndo.data().events.find((e) => e.id === 'e18').title === 'Queen’s College!'`, 'the edit');
    // (dropped on the row of that one memory)
    await b.ev(`(async () => { const c = document.createElement('canvas'); c.width = c.height = 40; c.getContext('2d').fillRect(0, 0, 40, 40); const f = new File([await new Promise((r) => c.toBlob(r, 'image/jpeg'))], 'a.jpg', { type: 'image/jpeg' }); const d = new DataTransfer(); d.items.add(f); const m = document.querySelector('#lanes [data-ev="e18"]').getBoundingClientRect(); document.querySelector('#lanesWrap').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: d, clientX: m.left + 5, clientY: m.top + 5 })); return 1; })()`);
    await o.until(`!!document.querySelector('.ph-import [data-go]')`, 'the box for the photo', 8000);
    const lay = await b.ev(`(() => { const x = document.querySelector('.ph-import select, .ph-import .dd-btn'); return x.matches('select') ? x.selectedOptions[0].textContent : x.textContent; })()`);
    expect(!/Education/.test(lay), `it goes to the hidden layer: ${lay}`);
  });
  await that('8 a photo added to a memory of a hidden layer', async () => {
    await o.change(`d.events.push({ id: 'sf_day', layerId: 'l_edu', title: 'Prize giving', start: '2014-06-07', notes: '', links: [], people: [], tags: [], photos: [] }); d.layers.find((l) => l.id === 'l_edu').hidden = true;`);
    await b.ev(`(async () => { const c = document.createElement('canvas'); c.width = c.height = 40; c.getContext('2d').fillRect(0, 0, 40, 40); const j = new Uint8Array(await (await new Promise((r) => c.toBlob(r, 'image/jpeg'))).arrayBuffer());
      // An EXIF block with the day it was taken.
      const s = '2014:06:07 12:00:00\\0'; const t = [0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x87, 0x69, 0, 4, 0, 0, 0, 1, 0, 0, 0, 26, 0, 0, 0, 0, 0, 1, 0x90, 0x03, 0, 2, 0, 0, 0, 20, 0, 0, 0, 44, 0, 0, 0, 0, ...[...s].map((x) => x.charCodeAt(0))];
      const e = [0x45, 0x78, 0x69, 0x66, 0, 0, ...t]; const n = e.length + 2; const f = new File([j.slice(0, 2), new Uint8Array([0xff, 0xe1, n >> 8, n & 255, ...e]), j.slice(2)], 'prize.jpg', { type: 'image/jpeg' });
      const d = new DataTransfer(); d.items.add(f); const w = document.querySelector('#lanesWrap'); const r = w.getBoundingClientRect(); w.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: d, clientX: r.left + 400, clientY: r.top + 20 })); return 1; })()`);
    await o.until(`!!document.querySelector('.ph-import [data-go]')`, 'the box for the photo', 8000);
    expect(/Prize giving/.test(await o.text('.ph-import')), `that memory isn’t offered: ${await o.text('.ph-import')}`);
    await b.click('.ph-import [data-go]');
    await o.until(`/Added/.test(document.querySelector('#toast').textContent)`, 'it wasn’t added', 8000);
    const st = [await isHidden('l_edu'), await row()];
    await b.key('Escape');
    await o.change(`d.events = d.events.filter((e) => e.id !== 'sf_day');`);
    eq(st, [true, ['sf_day']], 'after it was added');
  });
  await that('9 moved to the layer it is in', async () => {
    await hide('l_edu');
    await open('Queen', 'e18');
    await card();
    await b.key('Escape');
    const steps = await o.steps();
    await b.ev(`(() => { const el = document.querySelector('#lanes [data-ev="e18"] .shape'); const r = el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 5, clientY: r.top + 5, button: 2 })); return 1; })()`);
    await b.ev(`([...document.querySelectorAll('#ctxMenu button')].find((x) => /Move to layer/.test(x.textContent)).click(), 1)`);
    await sleep(100);
    await b.ev(`([...document.querySelectorAll('#ctxMenu button')].find((x) => /Education/.test(x.textContent)).click(), 1)`);
    await sleep(200);
    eq([await isHidden('l_edu'), (await o.steps()) - steps], [true, 0], 'nothing moved');
  });
  await that('10 Enter in an empty box', async () => {
    await o.type('Queen');
    await o.type('');
    await b.key('Enter');
    await sleep(900);
    expect(await o.is(`document.querySelector('#popover').hidden`), 'an old result opened');
  });
  await that('11 an age, and another birthday', async () => {
    await o.type('age 15');
    const was = await o.says();
    const go = () => b.ev(`(() => { document.querySelector('#search').focus(); return document.querySelector('#searchResults [data-go] .w').textContent; })()`);
    const w1 = await go();
    await o.change(`d.settings.birth = '1970-01-01';`);
    await sleep(150);
    const [now, w2] = [await o.says(), await go()];
    expect(w1 !== w2 && was !== now, `it stays at the old one: ${w1} / ${w2}, ${was} / ${now}`);
    await o.undo();
    await sleep(150);
    eq([await o.says(), await go()], [was, w1], 'after Undo');
  });
  await that('12 emoji', async () => {
    await o.put([photo('sf000001', { caption: 'Trip with 🎂' }), photo('sf000002', { caption: 'Trip to the lake' }), photo('sf000003', { caption: 'Party🎈🎈' }), photo('sf000004', { caption: 'All ❤️' })]);
    await o.change(`d.people.push({ id: 'sf_pp', name: 'Party🎈' });`);
    await o.type('🎂');
    eq((await o.found())['Photos and videos'].length, 1, 'an emoji alone');
    await o.type('trip 🎂');
    eq((await o.found())['Photos and videos'].length, 1, 'a word and an emoji');
    await o.type('🎈');
    const f = await o.found();
    eq([(f['Photos and videos'] || []).length, (f.People || []).length], [1, 1], 'stuck to a word');
    await o.type('❤');
    eq((await o.found())['Photos and videos'].length, 1, 'a heart, typed the short way');
    await o.change(`d.people = d.people.filter((p) => p.id !== 'sf_pp');`);
  });
  await that('13 someone who is only in days of photos', async () => {
    await o.change(`d.people.push({ id: 'sf_who', name: 'Zebedee' }); d.layers.push({ id: 'l_pd', name: 'Photo days', color: '#4466cc' }); d.events.push({ id: 'sf_pd', layerId: 'l_pd', title: '', start: '2016-02-03', photosDay: true, people: ['sf_who'], notes: '', links: [], tags: [], photos: [] });`);
    await o.type('zebedee');
    const f = await o.found();
    await o.change(`d.people = d.people.filter((p) => p.id !== 'sf_who'); d.events = d.events.filter((e) => e.id !== 'sf_pd'); d.layers = d.layers.filter((l) => l.id !== 'l_pd');`);
    eq(f.People, ['ZZebedee1 photo dayOpen page'], 'what is said');
  });
  await that('14 where the keyboard is', async () => {
    await o.type('Queen');
    await b.ev(`(document.querySelector('#filterBar [data-fb="play"]').focus(), 1)`);
    await b.ev('__allmylifeUndo.lib.load(false).then(() => 1)');
    await o.change(`d.settings.name = 'Maya O.';`);
    await sleep(200);
    eq(await focused(), 'play', 'after the bar was drawn again');
    await b.ev(`(document.activeElement.click(), 1)`);
    await o.playing();
    await o.change(`d.settings.name = 'Maya Okafor';`);
    await b.key('Escape');
    await sleep(200);
    eq(await focused(), 'play', 'after Play');
    await b.ev(`(document.querySelector('#filterBar [data-fb="clear"]').focus(), document.activeElement.click(), 1)`);
    await sleep(100);
    eq(await focused(), 'lanes', 'after the × of the bar');
    await o.type('Lisbon years');
    await b.key('Enter');
    await sleep(200);
    await b.click('.lk [data-lk-zoom]');
    await sleep(700);
    eq(await focused(), 'lanes', 'after a chapter');
    await o.type('2014');
    await b.key('Enter');
    await sleep(700);
    eq(await focused(), 'lanes', 'after a year');
  });
  await that('15 a library that can’t be read', async () => {
    await b.ev(`(async () => { const real = window.fetch; window.fetch = async (u, ...a) => (/api\\/library(\\?|$)/.test(String(u)) ? new Response(JSON.stringify({ state: 'off' }), { headers: { 'Content-Type': 'application/json' } }) : real(u, ...a)); await __allmylifeUndo.lib.load(true); window.fetch = real; return 1; })()`);
    await o.type('zzqq nothing');
    const [says, list] = [await o.says(), await o.text('#searchResults')];
    await b.ev('__allmylifeUndo.lib.load(true).then(() => 1)');
    await sleep(200);
    eq(says, 'Nothing found, but your photos and documents couldn’t be looked through', 'the bar');
    expect(/couldn’t be read just now/.test(list), `the list: ${list}`);
  });
  await that('16 a number: the first row is what Enter opens', async () => {
    await o.change(`d.events.find((e) => e.id === 'e39').notes += ' Room 32.';`);
    await o.type('32');
    const r = await b.ev(`(() => { const all = [...document.querySelectorAll('#searchResults button')]; return [all[0].matches('.hot'), !!all[0].dataset.id, all.some((x) => x.dataset.go === 'age')]; })()`);
    eq(r, [true, true, true], 'the memory first and marked, the age offered too');
  });
  await that('17 beside a person: documents alone', async () => {
    await o.put([doc('sf00000a', 'Aardvark lease'), doc('sf00000b', 'Aardvark bill')]);
    await b.click('#peopleBtn');
    await o.press('#peopleWin [data-pp-open="p5"]');
    await o.until(`!document.querySelector('#pplPanel').hidden`, 'Sam');
    await o.press('#pplPanel [data-pp-showtl]');
    await sleep(700);
    await b.key('Escape'); // the panel; Sam stays lit
    await o.type('aardvark');
    eq(await o.says(), 'No memory has both · 2 documents found', 'the bar');
  });
  await that('18 “Show all” of the documents names no number', async () => {
    // (Their window finds them by their date and more, too: 5 here could be 7 there.)
    await o.put([1, 2, 3, 4, 5].map((i) => doc(`sf0000c${i}`, `Lease 2019 no ${i}`)).concat([doc('sf0000d1', 'Something else', { taken: '2019-03-03' })]));
    await o.type('2019');
    eq(await o.text('#searchResults [data-doc-find]'), 'Show all in your documents', 'the button');
  });
  await that('19 On this day over an open list', async () => {
    await o.type('Queen');
    await b.key('ArrowDown');
    await b.key('t');
    await o.until(`!document.querySelector('#otdPanel').hidden`, 'On this day');
    expect(await o.is(`document.querySelector('#searchResults').hidden`), 'the list stays open over it');
  });
  await that('20 why a memory was found', async () => {
    await o.change(`d.events.find((e) => e.id === 'e39').notes += ' We saw a capybara by the river, and it saw us.';`);
    await o.type('capybara');
    expect(/We saw a capybara by the river/.test((await o.found()).Memories[0]), `its note: ${q((await o.found()).Memories)}`);
    await o.type('Chidinma');
    expect((await o.found()).Memories.every((x) => /Chidinma/.test(x)), `with whom: ${q((await o.found()).Memories)}`);
    await o.put([doc('sf0000e1', 'Capybara permit')]);
    await o.type('capybara');
    expect(await o.is(`/Capybara/.test((document.querySelector('#searchResults .sr-doc mark') || {}).textContent)`), 'the letters in a document’s name aren’t marked');
  });
  await that('21 one match: the words of the bar', async () => {
    await b.setSize(1400, 620);
    await o.type('capybara');
    await b.ev(`(document.querySelector('#lanesWrap').scrollTop = 0, 1)`);
    await sleep(200);
    const t = await o.bar();
    await b.setSize(1400, 900);
    expect(!/More matches|them all/.test(t) && /Show it/.test(t), `the bar: ${t}`);
  });
  await that('22 a hidden memory opened in a small window', async () => {
    await b.setSize(700, 620);
    await sleep(300);
    await hide('l_edu');
    await open('Queen', 'e18');
    await card();
    await b.key('Escape');
    await sleep(200);
    const seen = await b.ev(`(() => { const m = document.querySelector('#lanes [data-ev="e18"] .shape').getBoundingClientRect(); const w = document.querySelector('#lanesWrap').getBoundingClientRect(); return m.top >= w.top && m.bottom <= w.bottom; })()`);
    await b.setSize(1400, 900);
    expect(seen, 'it is out of sight');
  });
  await that('23 dragged out of the year that was typed', async () => {
    await o.change(`d.events.push({ id: 'sf_drag', layerId: 'l_home', title: 'Moved the piano', start: '2031-06-15', notes: '', links: [], people: [], tags: [], photos: [] }); d.settings.endYear = 2034;`);
    await o.whole();
    await o.type('2031');
    expect((await o.faded()) > 0, 'nothing is faded');
    await b.ev(`(document.querySelector('#searchResults').hidden = true, 1)`);
    const at = await b.ev(`(() => { const r = document.querySelector('#lanes [data-ev="sf_drag"] .shape').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    const mouse = (type, x) => b.cdp('Input.dispatchMouseEvent', { type, x, y: at.y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
    await mouse('mousePressed', at.x);
    for (const d of [5, 20, 60, 120, 180]) await mouse('mouseMoved', at.x - d), await sleep(60);
    await sleep(200);
    const n = await o.faded();
    await mouse('mouseReleased', at.x - 180);
    await sleep(200);
    await o.change(`d.events = d.events.filter((e) => e.id !== 'sf_drag');`);
    eq(n, 0, 'the rest stays faded while nothing matches');
  });
  // ── and what they found in those corrections
  await that('24 Delete after its layer was hidden, or Undo hid it', async () => {
    await press('#lanes [data-ev="e18"] .shape', { ctrlKey: true });
    await sleep(150);
    expect(await o.is(`!document.querySelector('#selBar').hidden`), 'it wasn’t picked');
    await hide('l_edu');
    await sleep(150);
    expect(await o.is(`document.querySelector('#selBar').hidden`), 'it stays picked in a layer that was hidden');
    await open('Queen', 'e18');
    await card();
    await b.key('Escape');
    await press('#lanes [data-ev="e18"] .shape', { ctrlKey: true });
    await b.ev(`(document.querySelector('#peekBar [data-peek="all"]').click(), 1)`);
    await sleep(150);
    await o.undo();
    await sleep(200);
    await b.key('Delete');
    await sleep(200);
    expect(await o.has('e18') && (await o.is(`document.querySelector('#modal').hidden`)), 'Delete reaches it after Undo');
  });
  await that('25 a card from outside the years shown', async () => {
    await o.change(`d.settings.startYear = 2012; d.events.push({ id: 'sf_old', layerId: 'l_edu', title: 'Pangolin parade', start: '1999-05-04', notes: '', links: [], people: [], tags: [], photos: [] });`);
    await o.type('pangolin');
    await b.key('Enter');
    await card();
    expect(!(await o.is(`document.querySelector('#popover [data-zoom]')`)), 'it offers Zoom in, which can’t show it');
    await b.key('Escape');
    await b.key('Delete');
    await sleep(200);
    expect(await o.has('sf_old'), 'Delete took it after its card was closed');
    // In a hidden layer as well: no row for what can't be drawn.
    await hide('l_edu');
    await open('pangolin', 'sf_old');
    await card();
    const pk = await o.peek();
    await b.key('Escape');
    await o.change(`d.events = d.events.filter((e) => e.id !== 'sf_old');`);
    eq(pk, '', 'the line under the layers');
  });
  await that('26 Play: its chapter is gone, another birthday, a photo less', async () => {
    await o.change(`d.chapters.push({ id: 'sf_ch', name: 'Zebra years', color: '#4466cc', start: '2014-01-01', end: '2015-12-31' });`);
    await o.type('ibex');
    await o.change(`d.events.push({ id: 'sf_pp1', layerId: 'l_home', title: 'Ibex', start: '2011-05-04', notes: '', links: [], people: [], tags: [], photos: [] });`);
    await b.ev(`(document.querySelector('#filterBar [data-fb="play"]').click(), 1)`);
    await o.playing();
    await b.ev(`(() => { const x = document.querySelector('#player .pl-scope'); x.value = [...x.options].find((p) => /Zebra years/.test(p.textContent)).value; x.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
    await sleep(200);
    await elsewhere(`d.chapters = d.chapters.filter((c) => c.id !== 'sf_ch');`);
    expect(await o.is(`document.querySelector('#player').hidden`), `it goes on with ${await o.count()}`);
    await o.change(`d.events = d.events.filter((e) => e.id !== 'sf_pp1');`);
    await o.type('age 15');
    await b.ev(`(document.querySelector('#filterBar [data-fb="play"]').click(), 1)`);
    await o.playing();
    const n = +(await o.count()).split(' of ')[1];
    await elsewhere(`d.settings.birth = '1984-01-01';`);
    const m = (await o.is(`document.querySelector('#player').hidden`)) ? 0 : +(await o.count()).split(' of ')[1];
    const now = await b.ev(`__allmylifeUndo.data().events.filter((e) => e.start && e.start.slice(0, 4) <= '1999' && (e.ongoing || (e.end || e.start).slice(0, 4) >= '1999')).length`);
    eq(m, now, `with another birthday (it was ${n})`);
  });
  await that('27 the bar while the only match is dragged away', async () => {
    await o.change(`d.events.push({ id: 'sf_drag', layerId: 'l_home', title: 'Moved the piano', start: '2031-06-15', notes: '', links: [], people: [], tags: [], photos: [] }); d.settings.endYear = 2034;`);
    await o.whole();
    await o.type('2031');
    await b.ev(`(document.querySelector('#searchResults').hidden = true, 1)`);
    const at = await b.ev(`(() => { const r = document.querySelector('#lanes [data-ev="sf_drag"] .shape').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    const mouse = (type, x) => b.cdp('Input.dispatchMouseEvent', { type, x, y: at.y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
    await mouse('mousePressed', at.x);
    for (const d of [5, 20, 60, 120, 180]) await mouse('mouseMoved', at.x - d), await sleep(60);
    await sleep(200);
    const t = await o.says();
    for (const d of [120, 60, 20, 0]) await mouse('mouseMoved', at.x - d), await sleep(60);
    await sleep(200);
    const back = await o.says();
    await mouse('mouseReleased', at.x);
    await sleep(200);
    await o.change(`d.events = d.events.filter((e) => e.id !== 'sf_drag');`);
    eq([t, back], ['Nothing found', '1 memory matches · the rest are faded'], 'the bar, away and back');
  });
  await that('28 a form ends the one shown alone too', async () => {
    await hide('l_edu');
    await open('Queen', 'e18');
    await card();
    await b.key('Escape');
    await b.ev(`(__allmylifeUndo.edit('e39'), 1)`);
    await o.until(`document.querySelector('#popover [name="title"]')`, 'the form');
    await sleep(150);
    eq(await o.peek(), '', 'the line under the layers');
  });
  await that('29 Esc in the search gives the keyboard to the timeline', async () => {
    await o.type('Queen');
    await b.key('Escape');
    await sleep(100);
    eq(await focused(), 'lanes', 'from the box');
    await o.type('Queen');
    await b.key('ArrowDown');
    await b.key('Escape');
    await sleep(100);
    eq(await focused(), 'lanes', 'from a result');
  });
  await that('30 the first row, beside a person who isn’t in it', async () => {
    await o.put([doc('sf00000f', 'Wallaby lease')]);
    await o.change(`d.events.find((e) => e.id === 'e18').notes += ' A wallaby.';`);
    await b.click('#peopleBtn');
    await o.press('#peopleWin [data-pp-open="p5"]');
    await o.until(`!document.querySelector('#pplPanel').hidden`, 'Sam');
    await o.press('#pplPanel [data-pp-showtl]');
    await sleep(700);
    await b.key('Escape');
    await o.type('wallaby');
    expect(await o.is(`document.querySelector('#searchResults .sr-doc')`), `no document: ${q(await o.found())}`);
    eq(await b.ev(`(() => { const all = [...document.querySelectorAll('#searchResults button')]; return [all[0].matches('.hot'), all[0].matches('.sr-doc'), all[all.length - 1].matches('[data-sr-alone]')]; })()`), [true, true, true], 'the document first and marked, the ones without Sam last');
    expect(await b.ev(`getComputedStyle(document.querySelector('#searchResults .hot .w'), '::after').content.includes('↵')`), '↵ isn’t there');
  });
  await that('31 why, for everything a search looks at', async () => {
    await o.change(`d.titles = [...(d.titles || []), { id: 'sf_c', kind: 'movie', title: 'Marsh', year: '2010', by: 'Numbat Films', cast: ['Bilby Jones'], ids: {}, byHand: true }]; const e = d.events.find((x) => x.id === 'e39'); e.titles = [...(e.titles || []), 'sf_c']; e.links = [{ label: 'Echidna album', url: 'https://example.com/a' }];`);
    for (const [t, re] of [['bilby', /Bilby Jones/], ['numbat', /Numbat Films/], ['echidna', /Echidna album/]]) {
      await o.type(t);
      expect(re.test((await o.found()).Memories[0]), `${t}: ${q((await o.found()).Memories)}`);
    }
    await o.type('Education');
    expect((await o.found()).Memories.every((x) => /Education|^Show all/.test(x)), `a layer: ${q((await o.found()).Memories)}`);
  });
  await that('32 emoji made of several', async () => {
    await o.put([photo('sf000011', { caption: 'Room1️⃣' }), photo('sf000012', { caption: 'A 👩 and a 🚀' }), photo('sf000013', { caption: '👩‍🚀 at work' })]);
    await o.change(`d.people.push({ id: 'sf_h', name: 'Ana ❤' }); d.events.find((e) => e.id === 'e39').notes += ' With ❤ and tea.';`);
    await o.type('1️⃣');
    eq(((await o.found())['Photos and videos'] || []).length, 1, 'a number in a box');
    await o.type('👩‍🚀');
    eq(((await o.found())['Photos and videos'] || []).length, 1, 'an astronaut');
    await o.type('❤️');
    const f = await o.found();
    await o.change(`d.people = d.people.filter((p) => p.id !== 'sf_h');`);
    eq([(f.People || []).length, (f.Memories || []).length], [1, 1], 'a heart, typed the long way');
  });
  await that('33 a restore that waits for room on the disk', async () => {
    await b.ev(`(async () => { const real = window.fetch; window.fetch = async (u, ...a) => (/api\\/library(\\?|$)/.test(String(u)) ? new Response(JSON.stringify({ state: 'off', says: 'There is no room for the restored library.' }), { headers: { 'Content-Type': 'application/json' } }) : real(u, ...a)); await __allmylifeUndo.lib.load(true); window.fetch = real; return 1; })()`);
    await o.type('zzqq nothing');
    const list = await o.text('#searchResults');
    await b.ev('__allmylifeUndo.lib.load(true).then(() => 1)');
    await sleep(200);
    expect(/There is no room for the restored library/.test(list) && !/still being read/.test(list), `the list: ${list}`);
  });
  await that('34 Play takes in a document that comes later', async () => {
    await o.change(`for (const i of [1, 2]) d.events.push({ id: 'sf_q' + i, layerId: 'l_home', title: i === 1 ? 'Gecko one' : 'Second', start: '201' + i + '-05-04', notes: '', links: [], people: [], tags: [], photos: [], items: i === 2 ? ['sf00000g'] : [] });`);
    await b.ev('__allmylifeUndo.save().then(() => 1)');
    await o.type('gecko');
    await b.ev(`(document.querySelector('#filterBar [data-fb="play"]').click(), 1)`);
    await o.playing();
    const before = await o.count();
    await o.put([doc('sf00000g', 'Gecko papers')]);
    await sleep(300);
    const after = await o.count();
    await b.key('Escape');
    await o.change(`d.events = d.events.filter((e) => !/^sf_q/.test(e.id));`);
    eq([before, after], ['1 of 1', '1 of 2'], 'what it plays');
  });
  // ── and in the corrections of those
  await that('35 Delete in the day sheet, with memories picked behind it', async () => {
    const day = await b.ev(`(() => { const t = new Date(); return '2015-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); })()`); // (On this day has it)
    await o.change(`d.layers.push({ id: 'l_fb', name: 'Facebook days', color: '#4466cc' }); d.events.push({ id: 'sf_d1', layerId: 'l_fb', title: 'Posts', start: '${day}', source: { kind: 'facebook', part: 'posts', day: '${day}' }, posts: [{ id: 'x1', t: '${day}T10:00:00', title: '', text: 'Narwhal' }], notes: '', links: [], people: [], tags: [], photos: [] });`);
    for (const id of ['e39']) await press(`#lanes [data-ev="${id}"] .shape`, { ctrlKey: true });
    await b.key('t');
    await o.until(`!document.querySelector('#otdPanel').hidden`, 'On this day');
    await o.until(`document.querySelector('#otdPanel [data-otd-open="sf_d1"]')`, 'the day in On this day');
    await b.ev(`(document.querySelector('#otdPanel [data-otd-open="sf_d1"]').click(), 1)`);
    await o.until(`document.querySelector('#daySheet:not([hidden])')`, 'the day');
    expect(await o.is(`!document.querySelector('#selBar').hidden`), 'they are no longer picked');
    await b.ev(`(document.querySelector('#daySheet button').focus(), 1)`);
    await b.key('Delete');
    await sleep(250);
    const left = [await o.has('e39'), await o.has('sf_d1')];
    await o.change(`d.events = d.events.filter((e) => e.layerId !== 'l_fb'); d.layers = d.layers.filter((l) => l.id !== 'l_fb');`);
    eq(left, [true, false], 'the one picked, and the day');
  });
  await that('36 Play a place within a chapter that is deleted elsewhere', async () => {
    await o.change(`d.chapters.push({ id: 'sf_ch', name: 'Zebra years', color: '#4466cc', start: '2014-01-01', end: '2015-12-31' }); for (const y of [2011, 2015]) d.events.push({ id: 'sf_pl' + y, layerId: 'l_home', title: 'Tapir ' + y, start: y + '-05-04', place: { name: 'Tapirville', lat: 0.5, lon: -30.25, cc: '' }, notes: '', links: [], people: [], tags: [], photos: [] });`);
    const f = await b.ev(`(() => { __allmylifeUndo.filter({ type: 'place', id: '@0.50,-30.25|tapirville', name: 'Tapirville', within: { chapter: 'sf_ch' }, withinLabel: 'Zebra years' }); return document.querySelector('#filterBar [data-fb="play"]').textContent; })()`);
    expect(/this memory/.test(f), `before: ${f}`);
    await b.ev(`(document.querySelector('#filterBar [data-fb="play"]').click(), 1)`);
    await o.playing();
    await elsewhere(`d.chapters = d.chapters.filter((c) => c.id !== 'sf_ch');`);
    const t = (await o.is(`document.querySelector('#player').hidden`)) ? 'closed' : await o.count();
    await b.key('Escape');
    await o.change(`d.events = d.events.filter((e) => !/^sf_pl/.test(e.id));`);
    eq(t, 'closed', 'Play');
  });
  await that('37 Play takes in a new day of photos', async () => {
    await o.change(`d.layers.push({ id: 'l_ph', name: 'Photos', icon: '', color: '#3f7d78', kind: 'moment', size: 100 }); d.settings.photosLayer = 'l_ph';`);
    await o.explore();
    await b.ev(`([...document.querySelectorAll('#ctxMenu button')].find((x) => /Play your life/.test(x.textContent)).click(), 1)`);
    await o.playing();
    const n = +(await o.count()).split(' of ')[1];
    await o.put([photo('sf000021', { taken: '2016-07-09T10:00:00', on_timeline: 1 })]);
    await o.until(`__allmylifeUndo.data().events.some((e) => e.photosDay === '2016-07-09')`, 'the day isn’t made');
    await sleep(200);
    const m = +(await o.count()).split(' of ')[1];
    await b.key('Escape');
    await b.ev(`__allmylifeUndo.lib.change('Take it off', [['set', 'sf000021', 'deleted_at', '2026-12-01T00:00:00.000Z']])`);
    await o.change(`d.events = d.events.filter((e) => e.layerId !== 'l_ph'); d.layers = d.layers.filter((l) => l.id !== 'l_ph'); delete d.settings.photosLayer;`);
    eq(m, n + 1, 'how many it plays');
  });
  await that('38 Play’s years and list, when another memory moves', async () => {
    await o.change(`for (const i of [1, 2]) d.events.push({ id: 'sf_p' + i, layerId: 'l_home', title: 'Ibex ' + i, start: '201' + i + '-05-04', notes: '', links: [], people: [], tags: [], photos: [] }); d.chapters.push({ id: 'sf_ch', name: 'Zebra years', color: '#4466cc', start: '2014-01-01', end: '2015-12-31' });`);
    await o.type('ibex');
    await b.ev(`(document.querySelector('#filterBar [data-fb="play"]').click(), 1)`);
    await o.playing();
    await b.ev(`(document.querySelector('#player [data-pl="toggle"]').click(), 1)`);
    const paused = () => b.ev(`document.querySelector('#player [data-pl="toggle"]').getAttribute('aria-label')`);
    const was = await paused();
    await elsewhere(`d.events.find((e) => e.id === 'sf_p2').start = '2019-05-04'; d.chapters.find((c) => c.id === 'sf_ch').name = 'Okapi years';`);
    const got = [await o.text('#player .pl-years'), await o.is(`[...document.querySelectorAll('#player .pl-scope option')].some((x) => /Okapi years/.test(x.textContent))`), (await paused()) === was];
    await b.key('Escape');
    await o.change(`d.events = d.events.filter((e) => !/^sf_p/.test(e.id)); d.chapters = d.chapters.filter((c) => c.id !== 'sf_ch');`);
    eq(got, ['20112019', true, true], 'the years, the list, and still paused');
  });
  await that('39 the bar while a memory is dragged to another layer', async () => {
    await o.change(`d.layers.unshift({ id: 'sf_l1', name: 'Zorilla', color: '#4466cc' }, { id: 'sf_l2', name: 'Quagga', color: '#66aa44' }); for (const [id, l] of [['sf_g1', 'sf_l1'], ['sf_g2', 'sf_l2']]) d.events.push({ id, layerId: l, title: 'Piano ' + id, start: '2010-01-01', end: '2013-01-01', notes: '', links: [], people: [], tags: [], photos: [] });`);
    await o.whole();
    await o.type('zorilla');
    await b.ev(`(document.querySelector('#searchResults').hidden = true, 1)`);
    await b.ev(`(document.querySelector('#lanesWrap').scrollTop = 0, 1)`);
    await sleep(150);
    const mid = (id) => b.ev(`(() => { const r = document.querySelector('#lanes [data-ev="${id}"] .shape').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    const [a, z] = [await mid('sf_g1'), await mid('sf_g2')];
    const mouse = (type, y) => b.cdp('Input.dispatchMouseEvent', { type, x: a.x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
    const before = await o.says();
    await mouse('mousePressed', a.y);
    for (const k of [0.1, 0.3, 0.6, 1]) await mouse('mouseMoved', a.y + (z.y - a.y) * k), await sleep(80);
    await sleep(200);
    const t = await o.says();
    for (const k of [0.6, 0.3, 0]) await mouse('mouseMoved', a.y + (z.y - a.y) * k), await sleep(80);
    await mouse('mouseReleased', a.y);
    await sleep(200);
    await o.change(`d.events = d.events.filter((e) => !/^sf_g/.test(e.id)); d.layers = d.layers.filter((l) => !/^sf_l/.test(l.id));`);
    eq([before, t], ['1 memory matches · the rest are faded', 'Nothing found'], 'the bar');
  });
  await that('40 Play from a bar that is gone', async () => {
    await o.change(`d.events.find((e) => e.id === 'e39').tags = [...(d.events.find((e) => e.id === 'e39').tags || []), 'zorse'];`);
    await b.ev(`(__allmylifeUndo.filter({ type: 'tag', id: 'zorse' }), document.querySelector('#filterBar [data-fb="play"]').focus(), document.querySelector('#filterBar [data-fb="play"]').click(), 1)`);
    await o.playing();
    await elsewhere(`const e = d.events.find((x) => x.id === 'e39'); e.tags = e.tags.filter((t) => t !== 'zorse');`);
    if (!(await o.is(`document.querySelector('#player').hidden`))) await b.key('Escape');
    await sleep(150);
    eq(await focused(), 'lanes', 'the keyboard');
  });
  await that('41 Undo under the keyboard on the bar of what is picked', async () => {
    const pickBoth = async (ids) => {
      await hide('l_edu');
      await open('Queen', 'e18');
      await card();
      await b.key('Escape');
      await b.key('Escape');
      await b.ev(`(document.querySelector('#peekBar [data-peek="all"]').click(), 1)`);
      await sleep(150);
      for (const id of ids) await press(`#lanes [data-ev="${id}"] .shape`, { ctrlKey: true });
      await b.ev(`(document.querySelector('#selBar [data-sb="tag"]').focus(), 1)`);
      await b.ev('(__allmylifeUndo.undo(), 1)');
      await sleep(250);
    };
    await pickBoth(['e18']);
    eq([await o.is(`document.querySelector('#selBar').hidden`), await focused()], [true, 'lanes'], 'none left');
    await o.change(`for (const l of d.layers) l.hidden = false;`);
    await pickBoth(['e39', 'e18']);
    eq(await b.ev(`document.activeElement.dataset.sb || 'lost'`), 'tag', 'one left');
  });
  await that('42 Esc in the search, over a day that is open', async () => {
    await o.change(`d.layers.push({ id: 'l_fb', name: 'Facebook days', color: '#4466cc' }); d.events.push({ id: 'sf_d1', layerId: 'l_fb', title: 'Posts', start: '2015-03-01', source: { kind: 'facebook', part: 'posts', day: '2015-03-01' }, posts: [{ id: 'x1', t: '2015-03-01T10:00:00', title: '', text: 'Narwhal' }], notes: '', links: [], people: [], tags: [], photos: [] });`);
    await open('narwhal', 'sf_d1');
    await o.until(`document.querySelector('#daySheet:not([hidden])')`, 'the day');
    await o.type('Queen');
    await b.key('Escape');
    await sleep(100);
    const got = await b.ev(`[document.querySelector('#search').value, !document.querySelector('#daySheet').hidden]`);
    await b.key('Escape');
    await o.change(`d.events = d.events.filter((e) => e.layerId !== 'l_fb'); d.layers = d.layers.filter((l) => l.id !== 'l_fb');`);
    eq(got, ['', true], 'the search, and the day still open');
  });
  await that('43 a title edited in the Entertainment Library', async () => {
    await o.change(`d.layers.push({ id: 'l_mov', name: 'Movies', color: '#4466cc', holds: 'movie' }); d.titles = [...(d.titles || []), { id: 'sf_t', kind: 'movie', title: 'Okapi Nights', year: '2010', ids: {}, byHand: true }]; d.events.push({ id: 'sf_m', title: 'Okapi Nights', start: '2012-03-04', layerId: 'l_mov', solo: true, titles: ['sf_t'], notes: '', links: [], people: [], tags: [], related: [], photos: [] });`);
    await hide('l_edu');
    await open('Queen', 'e18');
    await card();
    await b.key('Escape');
    await b.key('Escape');
    expect(await o.peek(), 'it isn’t shown alone');
    await b.ev(`(document.querySelector('[data-area="library"]').click(), 1)`);
    await o.until(`document.querySelector('#libPanel:not([hidden]) .lib-row')`, 'the library');
    await b.ev(`([...document.querySelectorAll('#libPanel .lib-row')].find((x) => /Okapi/.test(x.closest('.lib-item').textContent + x.getAttribute('aria-label'))).click(), 1)`);
    await o.until(`document.querySelector('[data-lib-edit="sf_m"]')`, 'its details');
    await b.ev(`(document.querySelector('[data-lib-edit="sf_m"]').click(), 1)`);
    await o.until(`document.querySelector('#popover:not([hidden]) form')`, 'its form');
    const t = await o.peek();
    await b.key('Escape');
    await b.key('Escape');
    await o.change(`d.events = d.events.filter((e) => e.layerId !== 'l_mov'); d.layers = d.layers.filter((l) => l.id !== 'l_mov');`);
    eq(t, '', 'the line under the layers');
  });
  await that('44 hearts everywhere, and words across two fields', async () => {
    await o.put([doc('sf000031', 'Lease ❤ signed')]);
    await o.change(`d.layers.push({ id: 'l_h', name: '❤', color: '#cc4466' }); d.events.push({ id: 'sf_h1', layerId: 'l_h', title: 'Numbat', start: '2012-05-04', notes: '', links: [], people: [], tags: [], photos: [] }, { id: 'sf_h2', layerId: 'l_home', title: 'Tenrec', start: '2013-05-04', notes: 'We said ❤ and left', links: [{ label: 'Our dik dik', url: 'example.com/a' }], people: [], tags: [], photos: [] });`);
    await o.type('❤️');
    const f = await o.found();
    await o.type('dik example');
    const g = await o.found();
    await o.change(`d.events = d.events.filter((e) => !/^sf_h/.test(e.id)); d.layers = d.layers.filter((l) => l.id !== 'l_h');`);
    eq([(f.Documents || []).length, (f.Memories || []).some((x) => /Numbat.*In the layer ❤/.test(x)), (f.Memories || []).some((x) => /Tenrec.*We said ❤ and left/.test(x))], [1, true, true], `a heart: ${q(f)}`);
    expect(/Our dik dik example\.com/.test((g.Memories || [])[0]), `two fields: ${q(g)}`);
  });
  await that('45 # and * in a box, and two flags', async () => {
    const [eng, sco] = ['gbeng', 'gbsct'].map((t) => `🏴${[...t].map((c) => String.fromCodePoint(0xe0000 + c.charCodeAt(0))).join('')}\u{e007f}`);
    await o.put([photo('sf000041', { caption: 'Key #️⃣' }), photo('sf000042', { caption: 'Key *️⃣' }), photo('sf000043', { caption: `Match ${eng}` }), photo('sf000044', { caption: `Match ${sco}` })]);
    const n = [];
    for (const t of ['#️⃣', '*️⃣', eng, sco]) {
      await o.type(t);
      n.push(((await o.found())['Photos and videos'] || []).length);
    }
    eq(n, [1, 1, 1, 1], 'how many each finds');
  });
  if (!ran) bad.push(`no fault is called ${one}`);
  expect(!bad.length, `${bad.length} of ${ran}:\n  ${bad.join('\n  ')}`);
}, HOOKS);

// ── The results stay while you look at one after the other (Ali, 30 Dec 2026)
const stay = check('searchstay', async (b, o) => {
  await o.lib();
  await o.change(`d.titles = [...(d.titles || []), { id: 'far', kind: 'movie', title: 'Chidinma’s Shore', year: '2010', ids: {}, byHand: true }];
    d.events.push({ id: 'ss_far', title: 'Chidinma’s Shore', start: '', layerId: 'l_hobby', solo: true, titles: ['far'], notes: '', links: [], people: [], tags: [], related: [], photos: [] },
      { id: 'ss_day', layerId: 'l_home', title: 'Posts', start: '2015-06-07', source: { kind: 'facebook', part: 'posts', day: '2015-06-07' }, posts: [{ id: 'ssp1', t: '2015-06-07T10:00:00', title: '', text: 'Chidinma came by' }], notes: '', links: [], people: [], tags: [], photos: [] },
      { id: 'ss_none', title: 'Chidinma, one day', start: '', layerId: 'l_home', notes: '', links: [], people: [], tags: [], related: [], photos: [] });`);
  await o.put([photo('ss000001', { taken: '2021-05-06T10:00:00', caption: 'Chidinma at the lake' }), photo('ss000002', { taken: '2022-05-06T10:00:00', caption: 'Chidinma in the snow' }), doc('ss000003', 'Letter to Chidinma'), doc('ss000004', 'Lease of Chidinma')]);
  const rows = (attr) => b.ev(`[...document.querySelectorAll('#searchResults [${attr}]')].map((x) => x.getAttribute('${attr}'))`);
  const press = async (sel) => { await b.ev(`(document.querySelector(${q(sel)}).scrollIntoView({ block: 'nearest' }), 1)`); await b.click(sel); await sleep(700); };
  // The list is in sight, the row is marked, and nothing that is open lies over it.
  const beside = async (what, sel, open) => {
    await o.until(`(() => { const x = document.querySelector(${q(open)}); return x && !x.hidden && x.offsetWidth > 0; })()`, `${what} didn’t open`);
    const r = await b.ev(`(() => { const L = document.querySelector('#searchResults'); const l = L.getBoundingClientRect(); const x = document.querySelector(${q(open)}).getBoundingClientRect(); const row = document.querySelector(${q(sel)}); const m = row && row.getBoundingClientRect(); return [!L.hidden && l.width > 200 && l.height > 200, [...L.querySelectorAll('[aria-current]')].length === 1 && row.matches('[aria-current]'), !!m && row.contains(document.elementFromPoint(m.left + 60, m.top + m.height / 2)), x.right <= innerWidth + 1 && (${q(open)} === '#lightbox' || x.left >= l.right - 1)]; })()`);
    eq(r, [true, true, true, true], `${what}: the list is there, its row is marked, it can be pressed, nothing overlaps`);
  };
  await o.type('Chidinma');
  const mem = (await rows('data-id')).filter((id) => !/^ss_/.test(id));
  const at = (id) => `#searchResults [data-id="${id}"]`;
  await press(at(mem[0]));
  await beside('a memory', at(mem[0]), '#popover');
  const first = await o.text('#popover h3');
  await o.shot('memory');
  await press(at(mem[1]));
  await beside('the next memory', at(mem[1]), '#popover');
  expect((await o.text('#popover h3')) !== first, 'the card is still the first one’s');
  // Every other kind, one straight after the other.
  const who = '#searchResults [data-ppl-go]';
  await press(who);
  await beside('a person', who, '#peopleWin');
  expect(await o.is(`document.querySelector('#popover').hidden && /Chidinma/.test(document.querySelector('#pplPanel').textContent)`), 'not her page, or the card is still there');
  await o.shot('person');
  const pics = await rows('data-pic-go');
  for (const [i, id] of ['ss000001', 'ss000002'].entries()) {
    expect(pics.includes(id), `the photo ${id} isn’t listed: ${pics}`);
    await press(`#searchResults [data-pic-go="${id}"]`);
    await beside('a photo', `#searchResults [data-pic-go="${id}"]`, '#lightbox');
    expect((await o.text('#lbCap')).includes(['6 May 2021', '6 May 2022'][i]), `the wrong photo: ${await o.text('#lbCap')}`);
  }
  await o.shot('photo');
  for (const id of ['ss000003', 'ss000004']) {
    await press(`#searchResults [data-doc-go="${id}"]`);
    await beside('a document', `#searchResults [data-doc-go="${id}"]`, '#photosWin');
    expect(await o.is(`document.querySelector('#lightbox').hidden`), 'the photo is still over it');
  }
  await o.shot('document');
  const film = '#searchResults [data-lib-go]';
  await press(film);
  await beside('a movie', film, '#libPanel');
  await o.shot('movie');
  await press(at('ss_none'));
  await beside('a memory without a date', at('ss_none'), '#popover');
  expect(await o.is(`document.querySelector('#libPanel').hidden`), 'the library is still open');
  // A day with posts opens as a page of its own; Esc leads back to its row.
  await press(at('ss_day'));
  await beside('a day', at('ss_day'), '#daySheet');
  await o.shot('day');
  await b.key('Escape');
  await sleep(200);
  eq(await b.ev(`[document.querySelector('#daySheet').hidden, document.activeElement.dataset.id]`), [true, 'ss_day'], 'after the day');
  // The keyboard: Esc closes what is open and is back on its row, the arrows and Enter go on from there.
  await press(at(mem[0]));
  await beside('a memory again', at(mem[0]), '#popover');
  await b.key('Escape');
  await sleep(150);
  eq(await b.ev(`[document.querySelector('#popover').hidden, document.querySelector('#searchResults').hidden, document.activeElement.dataset.id || document.activeElement.id]`), [true, false, mem[0]], 'after Esc');
  await b.key('ArrowDown');
  await b.ev(`(document.activeElement.click(), 1)`); // (what Enter does on a button; a made-up key press doesn’t)
  await sleep(700);
  await beside('the next one with Enter', at(mem[1]), '#popover');
  // Twice at once: the last one counts.
  await b.ev(`(document.querySelector(${q(at(mem[0]))}).click(), document.querySelector(${q(at(mem[2]))}).click(), 1)`);
  await sleep(900);
  await beside('two at once', at(mem[2]), '#popover');
  await b.key('Escape');
  // What is open is deleted: the list goes on without it.
  await o.change(`d.events = d.events.filter((e) => e.id !== '${mem[2]}');`);
  expect(await o.is(`!document.querySelector('#searchResults').hidden && !document.querySelector(${q(at(mem[2]))}) && !document.querySelector('#searchResults [aria-current]')`), 'after it was deleted');
  // Other words, in the same place; a time.
  await o.type('sintra');
  eq(await b.ev(`[document.querySelector('#srTitle').textContent, document.querySelectorAll('#searchResults [aria-current]').length, document.querySelectorAll('#searchResults .hot').length]`), ['Results for “sintra”', 0, 1], 'other words');
  await o.type('2011');
  await press('#searchResults [data-go]');
  expect(await o.is(`!document.querySelector('#searchResults').hidden`), 'a time takes the list away');
  // The × : the list goes, what was found stays lit. Its box brings it back, where it was at first.
  await o.type('Chidinma');
  await press(at(mem[0]));
  await beside('a memory again', at(mem[0]), '#popover');
  await b.key('Escape');
  await press('#srClose');
  eq(await b.ev(`[document.querySelector('#searchResults').hidden, document.querySelector('#srDock').hidden, document.querySelector('#search').value, document.querySelector('#filterBar').hidden, document.querySelector('.stage').getBoundingClientRect().left]`), [true, true, 'Chidinma', false, 0], 'after the ×');
  await b.ev(`(document.activeElement.blur(), document.querySelector('#search').focus(), 1)`);
  expect(await o.is(`!document.querySelector('#searchResults').hidden && !!document.querySelector('.search #searchResults')`), 'the box doesn’t bring it back');
  // Over a library its × ends the search; going somewhere else by yourself takes the list away.
  await press(who);
  await press('#srClose');
  eq(await b.ev(`[document.querySelector('#peopleWin').hidden, document.querySelector('#srDock').hidden, document.querySelector('#search').value]`), [false, true, ''], 'the × over People');
  await b.key('Escape');
  await b.key('Escape');
  await o.type('Chidinma');
  await press(who);
  await press('#mapBtn');
  eq(await b.ev(`[document.querySelector('#mapWin').hidden, document.querySelector('#srDock').hidden, document.querySelector('#searchResults').hidden]`), [false, true, true], 'the map');
  await b.key('Escape');
  await b.ev(`(document.querySelector('#searchClear').click(), 1)`);
  // Esc with nothing open ends the search.
  await o.type('Chidinma');
  await press(at(mem[0]));
  await beside('a memory again', at(mem[0]), '#popover');
  await b.key('Escape');
  await b.key('Escape');
  eq(await b.ev(`[document.querySelector('#srDock').hidden, document.querySelector('#search').value]`), [true, ''], 'Esc twice');
  // Both widths beside the list, light and dark, and a small window: a strip leads back.
  for (const scheme of ['dark', 'light']) {
    await b.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    await b.setSize(1210, 760);
    await o.type('Chidinma');
    for (const [k, sel, open] of [['memory', at(mem[1]), '#popover'], ['person', who, '#peopleWin'], ['document', '#searchResults [data-doc-go]', '#photosWin'], ['movie', film, '#libPanel'], ['photo', '#searchResults [data-pic-go="ss000001"]', '#lightbox']]) {
      await press(sel);
      await beside(`${k} at 1210`, sel, open);
      if (scheme === 'dark') await o.shot(`${k}-1210-dark`);
    }
    await b.key('Escape');
    await b.key('Escape');
    await b.key('Escape');
    await b.setSize(1400, 900);
  }
  for (const [w, h] of [[900, 700], [480, 760]]) {
    await b.setSize(w, h);
    await o.type('Chidinma');
    for (const [k, sel, open] of [['memory', at(mem[1]), '#popover'], ['day', at('ss_day'), '#daySheet'], ['person', who, '#peopleWin'], ['movie', film, '#libPanel']]) {
      await press(sel);
      await o.shot(`${k}-${w}`);
      await o.until(`(() => { const x = document.querySelector('${open}'); const s = document.querySelector('#srBack').getBoundingClientRect(); return !x.hidden && s.height > 0 && x.getBoundingClientRect().top >= s.bottom - 2; })()`, `${k} at ${w}: no way back, or it is covered`);
      await b.click('#srBack');
      await sleep(250);
      eq(await b.ev(`(() => { const r = document.querySelector('#searchResults [aria-current]').getBoundingClientRect(); return [document.querySelector('#popover').hidden, r.height > 0, document.activeElement === document.querySelector('#searchResults [aria-current]')]; })()`), [true, true, true], `back in the list at ${w}`);
    }
    await o.shot(`list-${w}`);
    await b.key('Escape');
    eq(await b.ev(`[document.querySelector('#libPanel').hidden, document.querySelector('#srDock').hidden]`), [true, false], `Esc in the list at ${w}: the movie under it goes`);
    await b.key('Escape');
    eq(await b.ev(`document.querySelector('#srDock').hidden`), true, `Esc again at ${w}`);
    for (let i = 0; i < 3; i++) await b.key('Escape');
  }
}, HOOKS);

// What the reviews of 30 Dec 2026 found in it, each on its own.
const stayfaults = check('searchstayfaults', async (b, o) => {
  await o.lib();
  await o.change(`d.titles = [...(d.titles || []), { id: 'far', kind: 'movie', title: 'Chidinma’s Shore', year: '2010', ids: {}, byHand: true }, { id: 'near', kind: 'movie', title: 'Something else', year: '2012', ids: {}, byHand: true }];
    d.chapters.push({ id: 'ss_ch', name: 'Chidinma’s years', start: '2003', end: '2006', ongoing: false, color: '#4f86e8', notes: '' });
    d.events.push({ id: 'ss_far', title: 'Chidinma’s Shore', start: '', layerId: 'l_hobby', solo: true, titles: ['far'], notes: '', links: [], people: [], tags: [], related: [], photos: [] },
      { id: 'ss_near', title: 'Something else', start: '', layerId: 'l_hobby', solo: true, titles: ['near'], notes: '', links: [], people: [], tags: [], related: [], photos: [] },
      { id: 'ss_day', layerId: 'l_home', title: 'Posts', start: '2015-06-07', source: { kind: 'facebook', part: 'posts', day: '2015-06-07' }, posts: [{ id: 'ssp1', t: '2015-06-07T10:00:00', title: '', text: 'Chidinma came by' }], notes: '', links: [], people: [], tags: [], photos: [] },
      { id: 'ss_none', title: 'Chidinma, one day', start: '', layerId: 'l_home', notes: '', links: [], people: [], tags: [], related: [], photos: [] },
      { id: 'ss_with', title: 'Chidinma, some day', start: '', layerId: 'l_home', notes: '', links: [], people: ['p4'], tags: [], related: [], photos: [{ id: 'sspic1', file: 'sspic1.jpg', thumb: 'sspic1.thumb.jpg', w: 4, h: 3 }] });`);
  await o.put([photo('ss000001', { taken: '2021-05-06T10:00:00', caption: 'Chidinma at the lake' }), photo('ss000002', { taken: '2022-05-06T10:00:00', caption: 'Chidinma in the snow' }),
    ...['Letter to Chidinma', 'Lease of Chidinma', 'Chidinma one', 'Chidinma two', 'Chidinma three', 'Chidinma four'].map((n, i) => doc(`ss00001${i}`, n))]);
  const bad = [];
  const one = process.env.ALLMYLIFE_FAULT;
  let ran = 0;
  const row = (attr, id) => `#searchResults [${attr}${id ? `="${id}"` : ''}]`;
  const who = row('data-ppl-go');
  const film = row('data-lib-go');
  const pic = (n) => row('data-pic-go', `ss00000${n}`);
  const day = row('data-id', 'ss_day');
  const undated = row('data-id', 'ss_none');
  const press = async (sel, ms = 700) => {
    expect(await o.is(`document.querySelector(${q(sel)})`), `${sel} isn’t there`);
    await b.ev(`(document.querySelector(${q(sel)}).scrollIntoView({ block: 'nearest' }), 1)`);
    await b.click(sel);
    await sleep(ms);
  };
  const shut = (sel) => b.ev(`document.querySelector(${q(sel)}).hidden`);
  const on = () => b.ev(`(() => { const a = document.activeElement; return a === document.body ? 'nowhere' : document.querySelector('#searchResults').contains(a) ? 'row ' + Object.values(a.dataset)[0] : a.id || Object.values(a.dataset)[0] || a.className.baseVal || a.className || a.tagName; })()`);
  const focus = (sel) => b.ev(`(document.querySelector(${q(sel)}).focus(), 1)`);
  const dated = async () => (await b.ev(`[...document.querySelectorAll('#searchResults [data-id]')].map((x) => x.dataset.id)`)).filter((id) => !/^ss_/.test(id));
  // What lies on top in the middle of something.
  const top = (sel, inside) => b.ev(`(() => { const r = document.querySelector(${q(sel)}).getBoundingClientRect(); const x = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return r.height > 0 && !!x && !!x.closest(${q(inside)}); })()`);
  const reset = async () => {
    for (let i = 0; i < 9; i++) {
      if (await o.is(`document.querySelector('#popover [data-ask-no]')`)) await b.ev(`(document.querySelector('#popover [data-ask-no]').click(), 1)`);
      await b.key('Escape');
    }
    await b.ev(`(document.querySelector('#searchClear').click(), document.activeElement.blur(), 1)`);
    await b.setSize(1400, 900);
    await o.whole();
  };
  const that = async (name, fn, words = 'Chidinma') => {
    if (one && !one.split(',').includes(name.split(' ')[0])) return;
    ran++;
    try { if (words) await o.type(words); await fn(); } catch (e) { bad.push(`${name}: ${e.message}`); }
    await reset();
  };
  const typed = () => b.ev(`(() => { const i = document.querySelector('#popover [data-link-url]'); i.value = 'not a link'; i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);

  await that('1 Delete in the list', async () => {
    const [m] = await dated();
    await press(day);
    await focus(row('data-id', m));
    await b.key('Delete');
    await sleep(200);
    expect(await o.has('ss_day'), 'the open day was deleted');
    await b.key('Escape');
    await b.ev(`(__allmylifeOnThisDay.multi(${q([m, 'ss_day'])}), 1)`);
    await focus(day);
    await b.key('Backspace');
    await sleep(200);
    expect((await o.has('ss_day')) && (await shut('#modal')), 'the picked ones were deleted, or it asks to');
    await b.ev(`(__allmylifeOnThisDay.multi([]), 1)`);
  });
  await that('2 a memory without a date, right after another', async () => {
    const [m] = await dated();
    await b.ev(`(document.querySelector(${q(row('data-id', m))}).click(), document.querySelector(${q(undated)}).click(), 1)`);
    await sleep(900);
    expect(await o.is(`document.querySelector('#popover form') && document.querySelector('#popover .title-in').value === 'Chidinma, one day'`), 'the first one’s card took its place');
  });
  await that('3 Show all, over an open photo', async () => {
    await press(pic(1));
    await press(row('data-doc-find'));
    eq([await shut('#lightbox'), await shut('#photosWin'), await shut('#srDock')], [true, false, true], 'viewer, library, list');
  });
  for (const [k, sel, win] of [['a person', who, '#peopleWin'], ['a movie', film, '#libPanel'], ['a document', row('data-doc-go', 'ss000012'), '#photosWin']]) {
    await that(`4 Esc from ${k}`, async () => {
      await press(sel);
      const id = await b.ev(`Object.values(document.querySelector(${q(sel)}).dataset)[0]`);
      expect(!(await shut(win)), 'it didn’t open');
      await b.key('Escape');
      await sleep(250);
      eq([await shut(win), await shut('#srDock'), await on()], [true, false, `row ${id}`], 'window, list, keyboard');
      await b.key('Escape');
      eq([await shut('#srDock'), await b.ev(`document.querySelector('#search').value`)], [true, ''], 'the next Esc');
    });
  }
  await that('4 Esc from a photo', async () => {
    await press(pic(1));
    await b.key('Escape');
    await sleep(250);
    eq([await shut('#lightbox'), await on()], [true, 'row ss000001'], 'viewer, keyboard');
    await b.key('Escape');
    await sleep(200);
    eq([await shut('#photosWin'), await shut('#srDock'), await on()], [true, false, 'row ss000001'], 'library, list, keyboard');
    await b.key('Escape');
    expect(await shut('#srDock'), 'the search stays');
  });
  await that('4 Esc from someone else, gone to from there', async () => {
    await press(who);
    await b.ev(`(document.querySelector('#peopleWin [data-pp-close]').click(), 1)`);
    await sleep(200);
    eq([await shut('#peopleWin'), await shut('#srDock')], [false, false], 'everyone, beside the list');
  });
  await that('5 Esc in a small window', async () => {
    const [m] = await dated();
    await b.setSize(900, 700);
    for (const [sel, open] of [[row('data-id', m), '#popover'], [day, '#daySheet'], [who, '#peopleWin']]) {
      await press(sel);
      await b.key('Escape');
      await sleep(250);
      eq([await shut(open), await on()], [true, 'srBack'], open);
      await b.click('#srBack');
      await sleep(200);
    }
  });
  await that('6 the × of the list, with a card and a form open', async () => {
    const [m] = await dated();
    await press(row('data-id', m));
    await press('#srClose');
    eq([await shut('#srDock'), await shut('#popover'), await b.ev(`document.querySelector('#popover').contains(document.activeElement)`)], [true, false, true], 'list, card, keyboard in the card');
    await b.key('Escape');
    await o.type('Chidinma ');
    await press(undated);
    await typed();
    await press('#srClose');
    eq([await shut('#srDock'), await shut('#popover'), await o.is(`document.querySelector('#popover [data-ask]')`)], [true, false, false], 'list, form, question');
  });
  await that('7 Timeline, from a result', async () => {
    await press(who);
    await press('#lensBar [data-area="time"]');
    eq([await shut('#peopleWin'), await shut('#srDock')], [true, true], 'People, list');
  });
  await that('8 a chapter and a time, after a day', async () => {
    await press(day);
    await press(row('data-ch-go'));
    await press('.lk [data-lk-zoom]');
    eq([await shut('#daySheet'), await shut('#srDock')], [true, false], 'the day, the list');
    await press(day);
    await o.type('2011');
    await press(row('data-go'));
    expect(await shut('#daySheet'), 'the day stays before the time');
    await b.setSize(900, 700);
    await o.type('2012');
    await press(row('data-go'));
    expect(await o.is(`document.querySelector('#srDock').classList.contains('folded')`), 'in a small window the list lies over the time');
  });
  await that('9 Go to age', async () => {
    const [m] = await dated();
    await press(row('data-id', m));
    await b.key('Escape');
    await o.type('32');
    await press('#searchResults [data-go="age"]');
    eq(await b.ev(`[document.querySelector('#search').value, document.querySelector('#srTitle').textContent, !!document.querySelector('#searchResults [data-go="age"]')]`), ['age 32', 'Results for “age 32”', false], 'the box, the name of the list, its row');
  });
  await that('10 a photo in a small window', async () => {
    for (const [w, h] of [[900, 700], [480, 760]]) {
      await b.setSize(w, h);
      await press(pic(1));
      expect(await top('#srBack', '#srBack'), `the way back is covered at ${w}`);
      expect(await top('.lb-close', '.lb-close'), `the × of the photo is covered at ${w}`);
      await o.shot(`photo-${w}`);
      await b.click('#srBack');
      await sleep(250);
      eq([await shut('#lightbox'), await on(), await top(pic(1), '#searchResults')], [true, 'row ss000001', true], `back at ${w}`);
    }
  });
  await that('11 the keyboard, from a photo to the list', async () => {
    await press(pic(1));
    expect((await b.ev(`document.querySelector('#lightbox').getAttribute('aria-modal')`)) !== 'true', 'a screen reader is told there is nothing else');
    let got = false;
    for (let i = 0; i < 40 && !got; i++) {
      await b.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
      await b.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
      got = await b.ev(`document.querySelector('#srDock').contains(document.activeElement)`);
    }
    expect(got, 'Tab never gets there');
    await focus(pic(1));
    await b.key('ArrowDown');
    eq(await on(), 'row ss000002', 'the arrow down');
    await b.key('Delete');
    await sleep(300);
    eq([await shut('#lightbox'), await o.is(`document.querySelector(${q(pic(1))}) && document.querySelector(${q(pic(2))})`)], [false, true], 'Delete in the list');
  });
  await that('12 what the list covers in a small window', async () => {
    await b.setSize(900, 700);
    for (const [sel, open] of [[who, '#peopleWin'], [day, '#daySheet']]) {
      await press(sel);
      eq(await b.ev(`getComputedStyle(document.querySelector('${open}')).visibility`), 'visible', `${open} beside the strip`);
      await b.click('#srBack');
      await sleep(200);
      eq(await b.ev(`getComputedStyle(document.querySelector('${open}')).visibility`), 'hidden', `${open} can be reached under the list`);
    }
  });
  await that('13 a document, after other words were typed in the library', async () => {
    await press(row('data-doc-go', 'ss000013'));
    await b.ev(`(() => { const i = document.querySelector('#photosWin [data-pw-q]'); i.focus(); i.value = 'zzqq'; i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    await sleep(600);
    await press(row('data-doc-go', 'ss000014'));
    const r = await b.ev(`(() => { const s = __allmylifePhotos.state(); const x = document.querySelector('#photosWin .pd-details'); return [s.doc.id, !!x && x.offsetWidth > 0]; })()`);
    eq(r, ['ss000014', true], 'which one is open, is it in sight');
  });
  await that('14 an import over the library', async () => {
    await press(row('data-doc-go', 'ss000013'));
    const r = await b.ev(`(() => { const dim = document.querySelector('#drawerDim'); document.body.classList.add('drawer-over'); dim.hidden = false; const at = document.querySelector('#srDock').getBoundingClientRect(); const z = (x) => +getComputedStyle(x).zIndex; const under = z(document.querySelector('#srDock')) < z(dim) && document.elementFromPoint(at.left + 100, at.top + 200) === dim; document.body.classList.remove('drawer-over'); dim.hidden = true; return under; })()`);
    expect(r, 'the list lies over it');
  });
  await that('15 a question on the way to another result', async () => {
    await press(undated);
    await typed();
    await press(who);
    expect(await o.is(`document.querySelector('#popover [data-ask]')`), 'nothing is asked');
    await b.ev(`(document.querySelector('#popover [data-ask-no]').click(), 1)`);
    await sleep(600);
    eq([await shut('#popover'), await shut('#peopleWin')], [true, false], 'the form, her page');
    // Taken back: a later way out goes nowhere else.
    await press(undated);
    await typed();
    await press(who);
    await b.key('Escape');
    await b.key('Escape');
    await b.ev(`(document.querySelector('#popover [data-ask-no]').click(), 1)`);
    await sleep(600);
    eq([await shut('#popover'), await shut('#peopleWin')], [true, true], 'taken back: the form, her page');
  });
  await that('16 a form that is dragged', async () => {
    await press(undated);
    const at = await b.ev(`(() => { const r = document.querySelector('#popover .pop-head').getBoundingClientRect(); return { x: r.left + 60, y: r.top + 8 }; })()`);
    await b.drag(at, { x: 90, y: at.y });
    expect((await b.ev(`document.querySelector('#popover').getBoundingClientRect().left`)) >= 340, 'it lies over the list');
  });
  await that('17 the row under the keyboard is gone', async () => {
    await press(who);
    await focus(undated);
    await o.change(`d.events = d.events.filter((e) => e.id !== 'ss_none');`);
    await sleep(200);
    expect(await b.ev(`document.querySelector('#searchResults').contains(document.activeElement)`), `the keyboard is on ${await on()}`);
    await b.ev('(__allmylifeUndo.undo(), 1)');
    await sleep(200);
  });
  await that('18 the arrows of the photo viewer', async () => {
    await press(pic(1));
    await focus('.lb-close');
    await b.key('ArrowRight');
    await sleep(200);
    const at = await b.ev(`__allmylifePhotos.state().one`);
    eq(await b.ev(`document.querySelector('#searchResults [aria-current]').dataset.picGo`), at, 'the marked row');
    expect(at !== 'ss000001', 'it didn’t go on');
  });
  await that('19 a window made smaller with the keyboard in the list', async () => {
    await press(who);
    await focus(who);
    await b.setSize(900, 700);
    await sleep(200);
    eq(await on(), 'srBack', 'the keyboard');
  });
  await that('20 the strip says what was searched for', async () => {
    await b.setSize(900, 700);
    await press(who);
    expect(await o.is(`/Chidinma/.test(document.querySelector('#srDock header').innerText)`), 'it doesn’t');
  });
  await that('21 room for a movie at 1210', async () => {
    await b.setSize(1210, 760);
    await press(film);
    await o.shot('movie-1210');
    expect((await b.ev(`document.querySelector('#libPanel .pw-main').getBoundingClientRect().width`)) > 400, 'its shelf is squeezed');
  });
  await that('22 the tour', async () => {
    await press(who);
    await b.ev(`(__allmylifeTour.start(), 1)`);
    await sleep(500);
    const r = await shut('#srDock');
    await b.ev(`(__allmylifeTour.stop(), 1)`);
    await sleep(300);
    expect(r, 'the list stays beside the tour');
  });
  // ── the second review
  const asked = () => o.is(`document.querySelector('#popover [data-ask]')`);
  const leaveOut = async () => { await b.ev(`(document.querySelector('#popover [data-ask-no]').click(), 1)`); await sleep(700); };
  const withHer = row('data-id', 'ss_with');
  await that('23 the picks of a library, from the list', async () => {
    await press(film);
    await focus(film);
    await b.key('a', { ctrl: true });
    expect(await o.is(`!document.querySelector('#libPanel .lib-item.picked, #libPanel [aria-selected="true"]')`), 'Ctrl+A in the list picks the library');
    await b.ev(`(document.activeElement.blur(), document.querySelector('#libPanel [data-lib-list], #libPanel .pw-scroll').focus(), 1)`);
    await b.key('a', { ctrl: true });
    await b.click('#srTitle');
    await b.key('Delete');
    await sleep(300);
    expect((await o.has('ss_near')) && (await o.has('ss_far')) && (await shut('#modal')), 'the picked titles were deleted, or it asks to');
  });
  await that('24 more without them, over a form', async () => {
    await press(who);
    await press('#pplPanel [data-pp-showtl]');
    await o.type('Chidinma');
    await press(withHer);
    await typed();
    await press(row('data-sr-alone'));
    expect(await asked(), 'the link that was typed is gone, unasked');
    await leaveOut();
    expect((await shut('#popover')) && !(await o.is(`document.querySelector('#searchResults [data-sr-alone]')`)), 'it doesn’t go on');
  });
  await that('25 a question with a photo over it', async () => {
    await press(withHer);
    await typed();
    await b.ev(`(document.querySelector('#popover [data-view]').click(), 1)`);
    await sleep(200);
    expect(!(await shut('#lightbox')), 'no photo opened');
    await press(who);
    eq([await shut('#lightbox'), await asked()], [true, true], 'the photo is closed, it asks');
  });
  await that('26 Close list, while it asks', async () => {
    await press(undated);
    await typed();
    await press(who);
    await press('#srClose');
    await leaveOut();
    eq([await shut('#popover'), await shut('#srDock'), await shut('#peopleWin')], [true, true, true], 'form, list, her page');
  });
  await that('27 a time, all of them, and the strip, after a question', async () => {
    await press(undated);
    await typed();
    await o.type('2011');
    await press(row('data-go'));
    expect(await asked(), 'a time doesn’t ask');
    await leaveOut();
    eq(await b.ev(`document.querySelector('#searchResults [data-go]').getAttribute('aria-current')`), 'true', 'the time');
    await o.type('Chidinma');
    await press(undated);
    await typed();
    await press(row('data-doc-find'));
    await leaveOut();
    eq([await shut('#photosWin'), await shut('#srDock')], [false, true], 'all documents');
    await reset();
    await b.setSize(900, 700);
    await o.type('Chidinma');
    await press(undated);
    await typed();
    await press('#srBack');
    await leaveOut();
    expect(await o.is(`!document.querySelector('#srDock').classList.contains('folded')`), 'the strip doesn’t lead back');
  });
  await that('28 a photo with Enter, from the box', async () => {
    await o.type('lake');
    await b.key('Enter');
    await sleep(700);
    expect(!(await shut('#lightbox')), 'it didn’t open');
    await b.key('Escape');
    await sleep(200);
    eq([await shut('#lightbox'), await on()], [true, 'row ss000001'], 'viewer, keyboard');
    await b.key('Escape');
    await sleep(200);
    eq([await shut('#photosWin'), await shut('#srDock')], [true, false], 'library, list');
  }, '');
  await that('29 Esc and the strip before it is there', async () => {
    const [m] = await dated();
    await b.ev(`(document.querySelector(${q(row('data-id', m))}).focus(), document.querySelector(${q(row('data-id', m))}).click(), 1)`);
    await b.ev(`(document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })), 1)`);
    await sleep(900);
    eq([await shut('#srDock'), await shut('#popover')], [true, true], 'the list, a late card');
    await o.type('Chidinma');
    await b.setSize(900, 700);
    await b.ev(`(document.querySelector(${q(row('data-id', m))}).click(), document.querySelector('#srBack').click(), 1)`);
    await sleep(900);
    expect(await shut('#popover'), 'a late card over the list');
    await b.setSize(1400, 900);
    await b.ev(`(document.querySelector(${q(row('data-id', m))}).click(), document.querySelector('#lensBar [data-area="time"]').click(), 1)`);
    await sleep(900);
    expect(await shut('#popover'), 'a late card after Timeline');
  });
  await that('30 a memory without a date, after a day', async () => {
    await press(day);
    await press(undated);
    expect(await shut('#daySheet'), 'the day is still there');
  });
  await that('31 Esc with something open over a document', async () => {
    await b.setSize(900, 700);
    await press(row('data-doc-go', 'ss000012'));
    await b.ev(`(document.querySelector('#photosWin [data-pd="details"]').click(), 1)`);
    await sleep(200);
    await b.key('Escape');
    expect(!(await shut('#photosWin')), 'the library went with its details');
    await b.ev(`(document.querySelector('#photosWin [data-pw-nav]').click(), document.querySelector('#photosWin [data-pw-nav]').focus(), 1)`);
    await sleep(200);
    await b.key('Escape');
    expect(!(await shut('#photosWin')), 'the library went with its views');
  });
  await that('32 a document in a small window', async () => {
    await b.setSize(700, 700);
    await press(row('data-doc-go', 'ss000012'));
    expect(!(await o.is(`document.activeElement.matches('[data-pw-q]')`)), 'the keyboard is in the search of the library');
    await b.key('Escape');
    await sleep(200);
    eq([await shut('#photosWin'), await on()], [true, 'srBack'], 'Esc');
    await b.click('#srBack');
    await sleep(200);
    await press(row('data-doc-go', 'ss000012'));
    await press('#srClose');
    expect(await o.is(`document.querySelector('#photosWin').contains(document.activeElement) && document.activeElement.offsetParent`), `after Close list: ${await on()}`);
  });
  await that('33 Close list, with a card and its photo open', async () => {
    await o.change(`d.events.find((e) => e.id === 'ss_with').start = '2016-02-03';`);
    await press(withHer);
    await b.ev(`(document.querySelector('#popover [data-photo]').click(), 1)`);
    await sleep(200);
    await press('#srClose');
    expect(await b.ev(`document.querySelector('#lightbox').contains(document.activeElement)`), 'the keyboard is behind the photo');
    await o.change(`d.events.find((e) => e.id === 'ss_with').start = '';`);
  });
  await that('34 Esc right after typing in a form', async () => {
    await press(undated);
    await b.ev(`(() => { const i = document.querySelector('#popover .title-in'); i.focus(); i.value = 'Chidinma, one fine day'; i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    await b.key('Escape');
    await sleep(300);
    eq([await shut('#popover'), await on()], [true, 'row ss_none'], 'form, keyboard');
  });
  await that('35 the strip goes: the second Esc, a wider window', async () => {
    await b.setSize(900, 700);
    await press(who);
    await b.key('Escape');
    await b.setSize(1400, 900);
    await sleep(250);
    eq(await on(), 'row p4', 'made wider');
    await b.setSize(900, 700);
    await sleep(250);
    await b.key('Escape');
    await sleep(200);
    eq([await shut('#srDock'), await o.is(`document.activeElement !== document.body`)], [true, true], 'after the last Esc: list, keyboard');
  });
  await that('36 words typed in the library just before', async () => {
    await press(row('data-doc-go', 'ss000013'));
    await b.ev(`(() => { const i = document.querySelector('#photosWin [data-pw-q]'); i.value = 'zzqq'; i.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector(${q(row('data-doc-go', 'ss000014'))}).click(); return 1; })()`);
    await sleep(900);
    expect(await o.is(`(document.querySelector('#photosWin .pd-details') || {}).offsetWidth > 0 && document.querySelector('#photosWin [data-pw-q]').value === ''`), 'the document is out of sight');
  });
  await that('37 what else lies under the list in a small window', async () => {
    await b.setSize(900, 700);
    await press(row('data-doc-go', 'ss000012'));
    await b.ev(`(document.querySelector('#photosWin [data-pw-nav]').click(), 1)`);
    await b.click('#srBack');
    await sleep(200);
    eq(await b.ev(`getComputedStyle(document.querySelector('#photosWin .pw-nav')).visibility`), 'hidden', 'the views of the library');
    await b.key('Escape');
    await b.ev(`(__allmylifeOnThisDay.multi(${q(await dated())}), 1)`);
    await sleep(200);
    eq(await b.ev(`(() => { const x = document.querySelector('#selBar'); return x.hidden || getComputedStyle(x).visibility === 'hidden'; })()`), true, 'the bar of what is picked');
    await b.ev(`(__allmylifeOnThisDay.multi([]), 1)`);
  });
  await that('38 the arrow up, on the first row beside a photo', async () => {
    await press(pic(1));
    await b.ev(`(document.querySelector('#searchResults button').focus(), 1)`);
    await b.key('ArrowUp');
    expect(await b.ev(`document.querySelector('#srDock').contains(document.activeElement)`), `the keyboard is on ${await on()}`);
  });
  await that('39 on to a photo that isn’t listed', async () => {
    await o.put([3, 4, 5, 6].map((n) => photo(`ss00000${n}`, { taken: `201${n}-05-06T10:00:00`, caption: `Chidinma no. ${n}` })));
    await o.type('Chidinma ');
    await o.type('Chidinma');
    await press('#searchResults [data-pic-go]');
    await focus('.lb-close');
    let off = null;
    for (let i = 0; i < 6 && !off; i++) {
      await b.key('ArrowRight');
      const at = await b.ev(`__allmylifePhotos.state().one`);
      if (!(await o.is(`document.querySelector('#searchResults [data-pic-go="${at}"]')`))) off = at;
    }
    expect(off, 'all of them are listed');
    expect(await o.is(`!document.querySelector('#searchResults [aria-current]')`), 'another one is marked');
    await b.key('Escape');
    await sleep(200);
    expect(await b.ev(`document.querySelector('#srDock').contains(document.activeElement)`), `the keyboard is on ${await on()}`);
  });
  await that('40 a tall form in a low window', async () => {
    await b.setSize(900, 480);
    await press(undated);
    expect(await top('#srBack', '#srBack'), 'it lies over the strip');
  });
  // ── the third review
  const pick = (ids) => b.ev(`(__allmylifeOnThisDay.multi(${q(ids)}), 1)`);
  await o.put([photo('ss000021', { taken: '2021-05-06T10:00:00', caption: 'A heron' }), photo('ss000022', { taken: '2022-05-06T10:00:00', caption: 'A heron, again' })]);
  const heron = (n) => row('data-pic-go', `ss00002${n}`);
  const link = (sel) => b.ev(`(document.querySelector(${q(sel)}).click(), 1)`);
  await that('41 Delete after a click on a heading, beside a photo', async () => {
    await press(heron(2));
    for (const sel of ['#srTitle', '#searchResults .sr-h']) {
      await b.click(sel);
      await b.key('Delete');
      await sleep(300);
      eq([await shut('#lightbox'), await shut('#modal')], [false, true], `after ${sel}: the viewer, a question`);
    }
    // A click in the viewer: its own keys again.
    await b.click('#lbCap .lb-about');
    await b.key('ArrowRight');
    await sleep(200);
    expect((await b.ev(`__allmylifePhotos.state().one`)) !== 'ss000022', 'its arrows are dead after a click in it');
    await b.key('Delete');
    await sleep(300);
    expect(!(await shut('#modal')), 'its own Delete is dead after a click in it');
    await b.key('Escape');
  }, 'heron');
  await that('42 Delete after a click on a heading under the search box', async () => {
    const [m] = await dated();
    await pick([m]);
    await o.type('Chidinma ');
    await b.click('#searchResults [data-sr-h="mem"]');
    await b.key('Delete');
    await sleep(300);
    expect((await o.has(m)) && (await shut('#modal')), 'the picked memory was deleted');
    await pick([]);
  });
  await that('43 Esc from the search box, before the card is there', async () => {
    await o.change(`d.events.push({ id: 'ss_glide', title: 'Zanzibar once', start: '2009-02-03', layerId: 'l_home', notes: '', links: [], people: [], tags: [], related: [], photos: [] });`);
    await o.type('Zanzibar once');
    await b.ev(`(() => { const i = document.querySelector('#search'); i.focus(); for (const key of ['Enter', 'Escape']) i.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); return 1; })()`);
    await sleep(900);
    eq([await b.ev(`document.querySelector('#search').value`), await shut('#srDock'), await shut('#popover')], ['', true, true], 'the box, the list, a late card');
    await o.type('Zanzibar once');
    await b.ev(`(() => { const i = document.querySelector('#search'); i.focus(); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); document.querySelector('#searchClear').click(); return 1; })()`);
    await sleep(900);
    expect(await shut('#popover'), 'a late card after the × of the box');
  }, '');
  await that('44 a time, with a photo over the form', async () => {
    await o.change(`d.events.find((e) => e.id === 'ss_with').title = 'Somewhere in 2011';`);
    await o.type('2011');
    await press(withHer);
    await typed();
    await link('#popover [data-view]');
    await sleep(200);
    expect(!(await shut('#lightbox')), 'no photo opened');
    await press(row('data-go'));
    eq([await shut('#lightbox'), await asked()], [true, true], 'the photo is closed, it asks');
  }, '');
  await o.change(`d.events.find((e) => e.id === 'ss_with').title = 'Chidinma, some day';`);
  await that('45 all documents, after one in a small window', async () => {
    await b.setSize(700, 700);
    await press(row('data-doc-go', 'ss000012'));
    await b.click('#srBack');
    await sleep(200);
    await press(row('data-doc-find'));
    eq([await shut('#photosWin'), await b.ev(`document.querySelector('#photosWin [data-pw-list]').offsetWidth > 0`)], [false, true], 'the library, its list');
  });
  await that('46 Esc from the list, after more was done in the library', async () => {
    await press(row('data-doc-go', 'ss000012'));
    await b.ev(`(document.querySelector('#photosWin [data-pw-list]').focus(), 1)`);
    await b.key('a', { ctrl: true });
    const picked = () => b.ev(`document.querySelectorAll('#photosWin [aria-selected="true"]').length`);
    expect((await picked()) > 1, 'nothing was picked');
    await focus(row('data-doc-go', 'ss000012'));
    await b.key('Escape');
    await sleep(250);
    eq([await shut('#photosWin'), await picked(), await on()], [false, 0, 'row ss000012'], 'the first Esc: library, picks, keyboard');
    await b.key('Escape');
    await sleep(250);
    eq([await shut('#photosWin'), await shut('#srDock'), await on()], [true, false, 'row ss000012'], 'the second: library, list, keyboard');
    await press(film);
    await b.click('#libPanel [data-lib-item="t:near"]');
    await sleep(300);
    await focus(film);
    await b.key('Escape');
    await sleep(250);
    eq([await shut('#libPanel'), await shut('#srDock')], [false, false], 'another title: Entertainment, list');
    expect(await b.ev(`document.querySelector('#srDock').contains(document.activeElement)`), `the keyboard is on ${await on()}`);
  });
  await that('47 more of the list, while it asks', async () => {
    await o.change(`for (let i = 1; i < 9; i++) d.events.push({ id: 'ssq' + i, title: 'A quokka, no. ' + i, start: '200' + i + '-02-03', layerId: 'l_home', notes: '', links: [], people: [], tags: [], related: [], photos: [] });
      d.events.push({ id: 'ssq0', title: 'Quokka', start: '', layerId: 'l_home', notes: '', links: [], people: [], tags: [], related: [], photos: [] });`);
    await o.type('quokka');
    await press(row('data-id', 'ssq0'));
    await typed();
    await press(row('data-id', 'ssq2'));
    expect(await asked(), 'nothing is asked');
    await press('#searchResults [data-sr-all]');
    await leaveOut();
    await sleep(600);
    eq([await shut('#popover'), await shut('#srDock')], [true, false], 'the form and the card of the one before, the list');
  }, '');
  await that('48 other words, while it asks', async () => {
    await o.type('2011');
    await o.change(`d.events.find((e) => e.id === 'ss_none').title = 'Chidinma in 2011';`);
    await press(undated);
    await typed();
    await press(row('data-go'));
    expect(await asked(), 'nothing is asked');
    await o.type('2012');
    await leaveOut();
    eq([await shut('#popover'), await o.is(`document.querySelector('#searchResults [data-go][aria-current]')`)], [true, false], 'the form; it went to another year');
  }, '');
  await o.change(`d.events.find((e) => e.id === 'ss_none').title = 'Chidinma, one day';`);
  await that('49 the photo that is open is deleted', async () => {
    await press(heron(2));
    await focus('.lb-close');
    await b.key('Delete');
    await sleep(300);
    expect(!(await shut('#modal')), 'it doesn’t ask');
    await b.ev(`([...document.querySelectorAll('#modal button')].find((x) => /^(Delete|Move)/.test(x.textContent.trim())).click(), 1)`);
    await sleep(900);
    const at = await b.ev(`__allmylifePhotos.state().one`);
    eq(at, 'ss000021', 'the photo after it');
    eq(await b.ev(`(document.querySelector('#searchResults [aria-current]') || { dataset: {} }).dataset.picGo`), at, 'the marked row');
    await b.key('Escape');
    await sleep(200);
    eq(await on(), `row ${at}`, 'the keyboard');
    await b.ev('(__allmylifeUndo.undo(), 1)');
    await o.until(`document.querySelector(${q(heron(2))})`, 'Undo didn’t bring it back');
  }, 'heron');
  await that('50 words typed in a library that was closed since', async () => {
    await press(row('data-doc-go', 'ss000013'));
    await b.ev(`(() => { const i = document.querySelector('#photosWin [data-pw-q]'); i.value = 'zzqq'; i.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector(${q(who)}).click(); document.querySelector(${q(row('data-doc-go', 'ss000014'))}).click(); return 1; })()`);
    await sleep(900);
    expect(await o.is(`(document.querySelector('#photosWin .pd-details') || {}).offsetWidth > 0 && document.querySelector('#photosWin [data-pw-q]').value === '' && document.querySelectorAll('#photosWin .pd-row').length > 1`), 'the old words are looked for');
  });
  await that('51 the keyboard after an answer', async () => {
    await press(undated);
    await link('#popover [data-reveal="links"]');
    await typed();
    await b.key('Escape');
    await sleep(300);
    expect(await asked(), 'nothing is asked');
    await o.shot('asks');
    await b.click('#popover [data-ask-no]');
    await sleep(400);
    eq([await shut('#popover'), await on()], [true, 'row ss_none'], 'form, keyboard');
    // Named otherwise, so it isn't in the list any more.
    await press(undated);
    await b.ev(`(() => { const i = document.querySelector('#popover .title-in'); i.focus(); i.value = 'Someone else'; i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    await b.key('Escape');
    await sleep(400);
    expect(await o.is(`document.querySelector('#popover').hidden && !document.querySelector(${q(undated)})`), 'it is still open or listed');
    expect(await b.ev(`document.querySelector('#srDock').contains(document.activeElement)`), `the keyboard is on ${await on()}`);
    await o.change(`d.events.find((e) => e.id === 'ss_none').title = 'Chidinma, one day';`);
  });
  await that('52 the arrow up on the first row, beside a photo of a memory', async () => {
    await press(withHer);
    await link('#popover [data-view]');
    await sleep(200);
    await b.ev(`(document.querySelector('#searchResults button').focus(), 1)`);
    await b.key('ArrowUp');
    expect(await b.ev(`document.querySelector('#srDock').contains(document.activeElement)`), `the keyboard is on ${await on()}, behind the photo`);
    await b.key('Escape');
    await b.key('Escape');
    await sleep(200);
    await b.ev(`(document.querySelector('#searchResults button').focus(), 1)`);
    await b.key('ArrowUp');
    eq(await on(), 'search', 'with nothing over it, up to the box');
  });
  await that('53 Close list beside a photo, then Esc', async () => {
    await press(heron(1));
    await press('#srClose');
    expect(!(await shut('#lightbox')), 'the photo went too');
    await b.key('Escape');
    await sleep(300);
    eq([await shut('#lightbox'), await shut('#photosWin'), await b.ev(`document.querySelector('#photosWin').contains(document.activeElement) && document.activeElement.offsetWidth > 0`)], [true, false, true], `viewer, library, keyboard in it (${await on()})`);
  }, 'heron');
  await that('54 a chapter opened with the keyboard, beside the list', async () => {
    const [m] = await dated();
    await press(row('data-id', m));
    await b.key('Escape');
    await sleep(200);
    await b.ev(`(document.querySelector('#timeline [data-ch]').focus(), 1)`);
    const c = await b.ev(`document.activeElement.dataset.ch`);
    await b.key('Enter');
    await sleep(300);
    expect(await o.is(`document.querySelector('#modal:not([hidden]) .lk')`), 'its page didn’t open');
    await b.key('Escape');
    await sleep(300);
    eq(await b.ev(`document.activeElement.dataset.ch || ''`), c, `the keyboard (${await on()})`);
  });
  if (!ran) bad.push(`no fault is called ${one}`);
  expect(!bad.length, `${bad.length} of ${ran}:\n  ${bad.join('\n  ')}`);
}, HOOKS);

module.exports = { stay, stayfaults, words, groups, hidden, both, chapter, many, late, faults };
