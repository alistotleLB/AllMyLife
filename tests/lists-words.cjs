/*
 * Lists, words and numbers, from the UX review of 29 Dec 2026 (docs/ARCHITECTURE.md, "Lists, words and numbers").
 *   npm test -- --only playwords    Play says how many pictures of a memory it plays, and about how long it all takes
 *   npm test -- --only listsmall    Add a list is a small window whose box grows; it can be looked up or added by name, with or without the setup
 *   npm test -- --only byhand       a movie, series or game can always be added by hand; looking up is set up in the form; nothing typed is lost
 *   npm test -- --only lookupset    Settings: Movie and game lookup, two rows with their steps behind Set up…
 *   npm test -- --only numbers      Your life in numbers: every number with an arrow opens what it counts, and long names wrap
 *   npm test -- --only helptabs     Tips & shortcuts in four tabs of short tips; every hint of before is still there
 *   npm test -- --only handfaults,numfaults,listlate   what the reviews of these points found, each fault on its own
 * (The welcome's second button: welcomeback. “Add by name only” in a list: list.)
 */
'use strict';
const { tools } = require('./safekeeping.cjs');
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };
const D = require('./library-db.cjs');
const J = JSON.stringify;
const eq = (got, want, what) => expect(J(got) === J(want), `${what}: ${J(got)} instead of ${J(want)}`);
const check = (name, fn, opts = {}) => ({ withDemo, shots }) => withDemo(name, async (b, dir) => {
  await b.setSize(1400, 900);
  const o = tools(b, shots, name);
  o.change = (js) => b.ev(`(__allmylifeUndo.change((d) => { ${js} }, 'Made for a check'), new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(1)))))`);
  await fn(b, o, dir);
}, opts);

// ── 44. Play
const play = check('playwords', async (b, o) => {
  const start = async () => {
    await b.click('#exploreBtn');
    await b.ev(`([...document.querySelectorAll('#ctxMenu button')].find((x) => /^Play your life/.test(x.textContent.trim())).click(), 1)`);
    await o.until(`!document.querySelector('#player').hidden`, 'Play did not open');
    if (await o.is(`document.querySelector('[data-pl="toggle"]').getAttribute('aria-label') === 'Pause'`)) await b.key(' ');
  };
  const says = async () => ({ what: await o.text('.pl-what'), count: await o.text('.pl-count'), dots: await b.ev(`document.querySelectorAll('.pl-slide.in .pl-pics i, .pl-slide:last-child .pl-pics i').length`) });
  const go = (k) => b.ev(`(document.querySelector('[data-pl="${k}"]').click(), new Promise((r) => setTimeout(() => r(1), 750)))`);
  const pics = (n, k) => `Array.from({ length: ${n} }, (_, i) => ({ id: '${k}' + i, file: '${k}' + i + '.jpg', thumb: '${k}' + i + '_t.jpg' }))`;
  // 18 pictures, 6 pictures, and none. (Normal speed: 4.2 s for a memory, 3.2 s for each further picture.)
  await o.change(`d.events = [
    { id: 'm1', layerId: d.layers[0].id, title: 'عيد جدّتي 🎂', start: '2001-05-05', end: '', notes: '', photos: ${pics(18, 'pwa')} },
    { id: 'm2', layerId: d.layers[0].id, title: 'Six of them', start: '2002-05-05', end: '', notes: '', photos: ${pics(6, 'pwb')} },
    { id: 'm3', layerId: d.layers[0].id, title: 'No picture', start: '2003-05-05', end: '', notes: '', photos: [] }];`);
  await start();
  await o.shot('eighteen');
  eq(await says(), { what: 'عيد جدّتي 🎂 Plays 6 of 18 pictures', count: '1 of 3 · about 1 minute', dots: 6 }, 'a memory with 18 pictures');
  await go('next');
  eq(await says(), { what: '', count: '2 of 3 · less than a minute left', dots: 6 }, 'one with 6');
  await go('next');
  eq(await says(), { what: '', count: '3 of 3 · less than a minute left', dots: 0 }, 'one without');
  await b.key('Escape');
  // Slower and faster change how long it takes; a very long life is counted in hours, and quickly.
  await o.change(`d.events = Array.from({ length: 191 }, (_, i) => ({ id: 'n' + i, layerId: d.layers[0].id, title: 'Memory ' + i, start: String(1900 + (i % 120)), end: '', notes: '', photos: [] }));`);
  await start();
  eq(await o.text('.pl-count'), '1 of 191 · about 13 minutes', '191 memories');
  await b.click('[data-speed="0.55"]');
  eq(await o.text('.pl-count'), '1 of 191 · about 7 minutes', '191 memories, Fast');
  await b.click('[data-speed="1"]');
  await b.key('Escape');
  await o.change(`d.events = Array.from({ length: 10000 }, (_, i) => ({ id: 'n' + i, layerId: d.layers[0].id, title: 'Memory ' + i, start: String(1900 + (i % 120)), end: '', notes: '', photos: [] }));`);
  await start();
  eq(await o.text('.pl-count'), '1 of 10,000 · about 11 hours 40 minutes', '10,000 memories');
  const ms = await b.ev(`(() => { const n = document.querySelector('[data-pl="next"]'); const a = performance.now(); for (let i = 0; i < 5; i++) n.click(); return (performance.now() - a) / 5; })()`);
  expect(ms < 150, `the next memory takes ${Math.round(ms)} ms with 10,000 of them`);
  await b.key('Escape');
});

// ── C5. Add a list
const list = check('listsmall', async (b, o) => {
  const open = async (kind) => {
    await b.ev(`(LLListUI.open(${J(kind || '')}), 1)`);
    await o.until(`document.querySelector('.lw [data-text]')`, 'the window to add a list did not open');
    await b.ev(`new Promise((r) => setTimeout(() => r(1), 300))`);
  };
  const type = (t) => b.ev(`(() => { const t = document.querySelector('.lw [data-text]'); t.value = ${J(t)}; t.dispatchEvent(new Event('input', { bubbles: true })); return new Promise((r) => setTimeout(() => r(1), 350)); })()`);
  const box = (sel) => b.ev(`(() => { const r = document.querySelector(${J(sel)}).getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top), bottom: Math.round(r.bottom) }; })()`);
  const button = (k) => b.ev(`(() => { const x = document.querySelector('[data-lw="${k}"]'); return x && { says: x.textContent.trim(), off: x.disabled }; })()`);
  const small = async (what) => {
    const card = await box('.modal-card');
    const foot = await box('.lw-go');
    const h = await b.ev('innerHeight');
    expect(card.w <= 600, `${what}: the window is ${card.w} px wide`);
    expect(card.top >= 0 && card.bottom <= h, `${what}: the window runs from ${card.top} to ${card.bottom} in one of ${h}`);
    expect(foot.bottom <= card.bottom, `${what}: the buttons are outside the window`);
    expect(await b.ev(`(() => { const c = document.querySelector('.modal-card'); return c.scrollWidth <= c.clientWidth && document.querySelector('.lw-add').scrollWidth <= document.querySelector('.lw-add').clientWidth; })()`), `${what}: something sticks out at the side`);
    return card;
  };
  await open();
  await o.shot('empty');
  const empty = await small('empty');
  expect(empty.h < 460, `an empty list takes ${empty.h} px of height`);
  expect(!/\b0\b/.test(await o.text('.lw')), `an empty list says “${await o.text('.lw')}”`);
  eq(await button('plain'), { says: 'Add by name only', off: true }, 'by name, nothing chosen');
  eq(await button('start'), { says: 'Look them up', off: true }, 'looking up, nothing chosen');
  const four = (await box('.lw [data-text]')).h;
  await type('عيد جدّتي 🎂\nAmélie\nDune (2021)');
  eq((await o.text('.lw-sum')).replace(/\s+/g, ' '), '3 titles', 'the count');
  expect(/Choose what’s on the list first/.test(await o.text('.lw')), 'it does not say what is missing');
  // Without the setup both ways are there, and the hint says what looking up needs.
  await b.click('.lw [data-kind="film"]');
  eq([await button('plain'), await button('start')], [{ says: 'Add by name only', off: false }, { says: 'Look them up', off: false }], 'without the setup');
  expect((await o.text('.lw')).includes('Looking them up adds covers and details, and needs a one-time setup. Adding by name always works.'), 'the hint about the setup is missing');
  expect(!(await o.is(`!!document.querySelector('.lw-key')`)), 'the setup shows before it is asked for');
  eq(await b.ev(`document.querySelector('.lw h2').textContent`), 'Add a list', 'the heading');
  await o.shot('three');
  eq((await box('.lw [data-text]')).h, four, 'three titles in the box of four lines');
  await type('One');
  eq([(await o.text('.lw-sum')).replace(/\s+/g, ' '), (await button('start')).says], ['1 title', 'Look it up'], 'one title');
  // The box grows with the list, up to the window, and scrolls from there; 10,000 lines are no trouble.
  await type(Array.from({ length: 12 }, (_, i) => 'Movie ' + i).join('\n'));
  expect((await box('.lw [data-text]')).h > four + 100, 'the box did not grow');
  await small('twelve');
  const ms = await b.ev(`(() => { const t = document.querySelector('.lw [data-text]'); t.value = Array.from({ length: 10000 }, (_, i) => 'Movie ' + i).join('\\n'); const a = performance.now(); t.dispatchEvent(new Event('input', { bubbles: true })); document.body.offsetHeight; return performance.now() - a; })()`);
  expect(ms < 1500, `10,000 lines take ${Math.round(ms)} ms`);
  await small('ten thousand');
  await o.shot('ten-thousand');
  for (const [w, h] of [[700, 560], [390, 760]]) {
    await b.setSize(w, h);
    await b.ev(`new Promise((r) => setTimeout(() => r(1), 200))`);
    await small(`ten thousand at ${w} x ${h}`);
    await o.shot(`ten-thousand-${w}`);
  }
  await b.setSize(1400, 900);
  // Look them up: the setup opens here, the list stays, and once the key is accepted it goes on by itself.
  await type('عيد جدّتي 🎂\nAmélie\nDune (2021)');
  await b.click('[data-lw="start"]');
  await o.until(`document.querySelector('.lw-key [data-tk="tmdb"] [data-tk-key]')`, 'the setup did not open');
  expect(await o.is(`document.activeElement.matches('[data-tk-key]')`), 'the keyboard is not in the box for the key');
  eq([await button('plain'), await button('start')], [{ says: 'Add by name only', off: false }, null], 'with the setup open');
  await small('the setup');
  await o.shot('setup');
  await b.ev(`(document.querySelector('[data-tk-key]').value = 'half a key', 1)`);
  await type('Amélie\nDune (2021)');
  eq(await b.ev(`document.querySelector('[data-tk-key]').value`), 'half a key', 'the key while the list changes');
  await b.ev(`(LLTitles.setKey = async () => (await new Promise((r) => setTimeout(r, 300)), { tmdb: true, rawg: false }), document.querySelector('[data-tk-save]').click(), 1)`);
  await o.until(`document.querySelector('.lw').dataset.screen === 'wall'`, 'the list did not go on once the key was accepted');
  eq(await b.ev(`LLListUI.state().list.items.map((x) => x.line)`), ['Amélie', 'Dune'], 'the list that is looked up');
  expect((await box('.modal-card')).w > 1200, 'the list being looked up is not in the full window');
});

// ── 23. Adding by hand, and the lookup
const byhand = check('byhand', async (b, o) => {
  const titles = () => b.ev(`__allmylifeUndo.data().titles.map((t) => [t.kind, t.title, t.year || '', !!t.byHand])`);
  const open = async (kind) => {
    await b.click('#addMore');
    await b.click(`#ctxMenu [data-ctx="${kind}"]`);
    await o.until(`document.querySelector('.item-form [data-media-q]')`, `the form of a ${kind} did not open`);
    await b.ev(`new Promise((r) => setTimeout(() => r(1), 350))`);
  };
  const type = (t) => b.ev(`(() => { const q = document.querySelector('.item-form [data-media-q]'); q.focus(); q.value = ${J(t)}; q.dispatchEvent(new Event('input', { bubbles: true })); return new Promise((r) => setTimeout(() => r(1), 100)); })()`);
  const wait = (ms) => b.ev(`new Promise((r) => setTimeout(() => r(1), ${ms}))`);
  const gone = () => o.until(`document.querySelector('#popover').hidden || !document.querySelector('.item-form')`, 'the form did not close');
  const press = (t) => b.ev(`(() => { const x = [...document.querySelectorAll('.item-form button')].find((y) => y.textContent.trim() === ${J(t)} && y.offsetParent); if (!x) return 0; x.click(); return 1; })()`);
  const before = (await titles()).length;
  const added = async () => (await titles()).slice(before);
  await open('movie');
  const f = await o.text('.item-form .media-field');
  expect(f.includes('Movie title') && f.includes('Add by hand') && f.includes('Look it up…') && f.includes('Looking up pictures and details needs a one-time setup. Adding by hand always works.'), `the form of a movie says “${f}”`);
  await o.shot('movie');
  await press('Add by hand');
  expect((await o.text('.item-form .media-field')).includes('Add its title.'), 'nothing typed: it does not say what is missing');
  // Enter adds what is typed, with the year in brackets; the button does the same.
  await type('عيد الحبّ 🎂 (2021)');
  await b.key('Enter');
  await wait(300);
  eq(await added(), [['movie', 'عيد الحبّ 🎂', '2021', true]], 'Enter');
  await b.click('.item-form [type="submit"]');
  await gone();
  await open('series');
  await type('Amélie (1200)');
  await press('Add by hand');
  await wait(300);
  await b.click('.item-form [type="submit"]');
  await gone();
  eq((await added())[1], ['series', 'Amélie (1200)', '', true], 'a year that can’t be right stays in the name');
  // Typed and not added: whichever way the form closes, it is kept. Discard is the way to throw it away.
  await open('game');
  await type('(2019)');
  await b.click('.item-form [type="submit"]');
  await gone();
  eq((await added())[2], ['game', '(2019)', '', true], 'Done with a title typed');
  await open('movie');
  await type('Left with the cross');
  await b.click('.item-form [data-close]');
  await gone();
  eq((await added())[3], ['movie', 'Left with the cross', '', true], '× with a title typed');
  await open('movie');
  await type('Thrown away');
  await b.click('.item-form [data-del]');
  await gone();
  await open('movie');
  await type('   ');
  await b.click('.item-form [data-close]');
  await gone();
  eq((await added()).length, 4, 'Discard, and only spaces');
  // Look it up…: the setup opens in the form, everything typed stays, and the search goes on by itself.
  await open('movie');
  await b.ev(`(() => { const n = document.querySelector('.item-form [name="notes"]'); n.value = 'With Sam'; n.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
  await type('Dune (2021)');
  await press('Look it up…');
  await o.until(`document.querySelector('.item-form [data-tk="tmdb"] [data-tk-key]')`, 'the setup did not open in the form');
  await o.shot('setup');
  expect(await o.is(`document.activeElement.matches('[data-tk-key]')`), 'the keyboard is not in the box for the key');
  await b.setSize(390, 760);
  await b.ev(`(document.documentElement.dataset.theme = 'dark', new Promise((r) => setTimeout(() => r(1), 300)))`);
  await o.shot('setup-dark-390');
  expect(await b.ev(`(() => { const c = document.querySelector('#popover'); return c.scrollWidth <= c.clientWidth; })()`), 'something sticks out at the side in a small window');
  await b.setSize(1400, 900);
  await b.ev(`(document.documentElement.dataset.theme = 'light', 1)`);
  await b.ev(`(() => {
    window.__asked = [];
    LLTitles.setKey = async () => ({ tmdb: true, rawg: false });
    LLTitles.search = async (t) => (window.__asked.push(t), { movies: [{ kind: 'movie', id: '1', ids: { tmdb: '1' }, title: 'Dune', year: '2021', cover: '' }], series: [], games: [], missing: [], failed: {} });
    document.querySelector('.item-form [data-tk-key]').value = 'made-up-key-made-up-key';
    document.querySelector('.item-form [data-tk-save]').click();
    return 1;
  })()`);
  await o.until(`document.querySelector('.item-form .song-row')`, 'the search did not go on once the key was accepted');
  await o.shot('found');
  eq(await b.ev(`[document.querySelector('.item-form [data-media-q]').value, document.querySelector('.item-form [name="notes"]').value, window.__asked.length]`), ['Dune (2021)', 'With Sam', 1], 'what was typed, after the setup');
  const now = await o.text('.item-form .media-field');
  expect(now.includes('Add by hand') && !now.includes('one-time setup') && !now.includes('Look it up…') && !now.includes('Movie title'), `with the setup done the form says “${now}”`);
  await press('Add by hand');
  await wait(300);
  await b.click('.item-form [type="submit"]');
  await gone();
  eq((await added())[4], ['movie', 'Dune', '2021', true], 'by hand, with the setup done');
  await open('song');
  expect(await o.is(`[...document.querySelectorAll('.item-form button')].some((x) => /by hand/.test(x.textContent) && x.offsetParent)`), 'a song has no “Add by hand” until you search');
  await o.shot('song');
});

const lookupset = check('lookupset', async (b, o) => {
  await b.ev(`(document.querySelector('[data-act="settings"]').click(), 1)`);
  await o.until(`document.querySelector('.settings [data-set-keys]')`, 'Settings did not open');
  await b.ev(`([...document.querySelectorAll('.settings [role="tab"]')].find((x) => /Movie and game lookup/.test(x.textContent)) || { click() {} }).click()`);
  await b.ev(`new Promise((r) => setTimeout(() => r(1), 500))`);
  const says = () => b.ev(`document.querySelector('.settings [data-set-keys]').innerText.replace(/\\s+/g, ' ').trim()`);
  const t = await says();
  expect(t.includes('Movie and game lookup') && t.includes('Optional. Finds covers and details for you. You can always add titles by hand.'), `Settings says “${t}”`);
  expect(/Movies and series ?Not set up ?Set up…/.test(t) && /Games ?Not set up ?Set up…/.test(t), `the rows read “${t}”`);
  expect(!/\bkey\b/i.test(t), `“key” is there before Set up…: “${t}”`);
  await o.shot('rows');
  await b.click('.settings [data-tk-open="rawg"]');
  expect(await o.is(`document.activeElement.matches('[data-tk="rawg"] [data-tk-key]') && document.activeElement.offsetParent`), 'Set up… does not open the steps with the keyboard in the box');
  await o.shot('games');
  await b.setSize(390, 760);
  await b.ev(`(document.documentElement.dataset.theme = 'dark', new Promise((r) => setTimeout(() => r(1), 300)))`);
  await o.shot('games-dark-390');
  expect(await b.ev(`(() => { const c = document.querySelector('.settings [data-tk-host]'); return [...c.querySelectorAll('*')].every((x) => !x.offsetParent || x.getBoundingClientRect().right <= c.getBoundingClientRect().right + 1); })()`), 'something sticks out at the side in a small window');
  await b.setSize(1400, 900);
  await b.ev(`(document.documentElement.dataset.theme = 'light', 1)`);
  await b.ev(`(LLTitles.setKey = async (s, key) => ({ tmdb: false, rawg: !!key }), document.querySelector('[data-tk="rawg"] [data-tk-key]').value = 'made-up-key-made-up-key', document.querySelector('[data-tk="rawg"] [data-tk-save]').click(), 1)`);
  await o.until(`/Games ?Ready ?Change…/.test(document.querySelector('.settings [data-set-keys]').innerText.replace(/\\s+/g, ' '))`, 'a set up lookup does not say Ready');
  await o.shot('ready');
  await b.click('.settings [data-tk-open="rawg"]');
  await b.click('[data-tk="rawg"] [data-tk-remove]');
  await o.until(`/Games ?Not set up ?Set up…/.test(document.querySelector('.settings [data-set-keys]').innerText.replace(/\\s+/g, ' '))`, 'taking it away does not say Not set up');
});

// ── 41. Your life in numbers
const LONG = 'The very long summer in which we drove from Lisbon to Istanbul and back again with Grandma, two dogs and a broken radio';
const numbers = check('numbers', async (b, o) => {
  const pic = (k) => `{ id: '${k}', file: '${k}.jpg', thumb: '${k}_t.jpg' }`;
  const open = async () => {
    await b.click('#exploreBtn');
    await b.click('#ctxMenu [data-ctx="stats"]');
    await o.until(`document.querySelector('#modalCard .stats')`, 'Your life in numbers did not open');
  };
  // Each number: what it says, and whether it can be opened.
  const tiles = () => b.ev(`Object.fromEntries([...document.querySelectorAll('.st-tile, .st-hl')].map((x) => [x.querySelector('span').innerText.trim(), [x.querySelector('b').innerText.trim(), x.querySelector('small').innerText.replace(/\\s+/g, ' ').trim(), x.tagName === 'BUTTON']]))`);
  const press = (name) => b.ev(`(() => { const x = [...document.querySelectorAll('button.st-tile, button.st-hl')].find((y) => y.querySelector('span').innerText.trim() === ${J(name)}); if (!x) throw new Error('${name} can’t be opened'); x.focus(); x.click(); return new Promise((r) => setTimeout(() => r(1), 60)); })()`);
  const list = () => b.ev(`(() => { const l = document.querySelector('.st-list'); return !l || l.hidden ? null : { head: l.querySelector('h3').innerText.trim(), rows: [...l.querySelectorAll('.st-item')].map((x) => x.querySelector('.st-iname').innerText.trim()) }; })()`);
  const cut = () => b.ev(`[...document.querySelectorAll('.stats .st-tile b, .stats .st-tile small, .stats .st-hl b, .stats .st-hl small, .stats .st-name, .stats .st-iname')].filter((x) => x.offsetParent && (x.scrollWidth > x.clientWidth + 1 || x.scrollHeight > x.clientHeight + 2 || x.clientWidth < 60)).map((x) => x.className + ' ' + x.innerText.slice(0, 40))`);
  const shut = async () => { if (await o.is(`!document.querySelector('#modal').hidden`)) await b.click('#modalCard [data-close]'); };

  await o.change(`
    d.settings.birth = '1990-03-04';
    d.layers[1].hidden = true;
    d.people = [{ id: 'p1', name: 'Sam' }, { id: 'p2', name: 'Sam' }, { id: 'p3', name: 'جدّتي نور 🌷' }, { id: 'p4', name: 'Nobody yet' }];
    d.chapters = [{ id: 'c1', name: 'سنوات بيروت', start: '1996', end: '2008', color: '#2fae84' }, { id: 'c2', name: ${J(LONG)}, start: '2009', end: '2012', color: '#4a86e8' }, { id: 'c3', name: 'Lisbon 🌞', start: '2018', end: '', ongoing: true, color: '#e0a020' }];
    const L = d.layers.map((l) => l.id);
    d.events = [
      { id: 'm1', layerId: L[0], title: ${J(LONG)}, start: '2001', end: '2015', notes: '', people: ['p2', 'p3'], photos: [${pic('nua')}, ${pic('nub')}] },
      { id: 'm2', layerId: L[1], title: 'عيد جدّتي 🎂', start: '2019-05-05', end: '', notes: '', people: ['p2'], photos: [${pic('nuc')}] },
      { id: 'm3', layerId: L[0], title: 'Amélie’s café', start: '2019-07-01', end: '', notes: '', people: ['p2', 'p1'], photos: [${pic('nua')}], videos: [${pic('nuv')}] },
      { id: 'm4', layerId: L[0], title: 'When was this?', start: '', end: '', notes: '', people: [], photos: [${pic('nud')}] },
      { id: 'm5', layerId: L[0], title: 'Last one', start: '2020-01-02', end: '', notes: '', people: [], photos: [] }];
    for (const e of d.events) Object.assign(e, { tags: [], links: [], related: [] });`);
  await open();
  await o.shot('all');
  const t = await tiles();
  eq(t.Memories, ['5', '1 still unplaced', true], 'Memories');
  eq(t['Photos on your timeline'], ['3', '4 photos and 1 video in your library', true], 'Photos (one in two memories counts once, a video or an undated memory’s not)');
  eq(t.People, ['3', 'most often Sam', true], 'People');
  eq(t.Chapters && [t.Chapters[0], t.Chapters[2]], ['3', true], 'Chapters');
  eq(t['Longest stretch'].slice(0, 1).concat(t['Longest stretch'][2]), [LONG, true], 'Longest stretch');
  eq([t['In the most memories'][0], t['In the most memories'][2]], ['Sam', true], 'In the most memories');
  eq(t['Busiest year'], ['2019', '2 memories began then · age 29', true], 'Busiest year');
  eq([t['Longest chapter'][0], t['Longest chapter'][2]], ['سنوات بيروت', true], 'Longest chapter');
  eq([t['Most recent memory'][0], t['Most recent memory'][2]], ['Last one', true], 'Most recent memory');
  eq([t['Days lived'][2], t['Weeks lived'][2]], [true, true], 'Days and weeks lived');
  eq(await cut(), [], 'names that are cut off');

  // Days and weeks: down to the weeks, with the keyboard.
  await press('Weeks lived');
  await o.until(`(() => { const s = document.querySelector('.stats').getBoundingClientRect(), h = document.querySelector('[data-st-weeks]').getBoundingClientRect(); return h.top >= s.top - 2 && h.bottom <= s.bottom && document.activeElement === document.querySelector('[data-st-weeks]') })()`, 'Weeks lived does not lead to Your life in weeks');
  // Memories: all of them, newest first, the undated last; back again to the same place and number.
  await press('Memories');
  eq(await list(), { head: '5 memories', rows: ['Last one', 'Amélie’s café', 'عيد جدّتي 🎂', LONG, 'When was this?'] }, 'the memories');
  eq(await cut(), [], 'names in the list that are cut off');
  await o.shot('memories');
  await b.key('Escape');
  eq([await list(), await b.ev(`document.activeElement.querySelector('span').innerText.trim()`)], [null, 'Memories'], 'Esc in the list');
  await press('Memories');
  await b.click('.st-list [data-st-back]');
  eq([await list(), await b.ev(`document.activeElement.querySelector('span').innerText.trim()`)], [null, 'Memories'], 'Back');
  await press('Busiest year');
  eq(await list(), { head: '2 memories began in 2019', rows: ['Amélie’s café', 'عيد جدّتي 🎂'] }, 'the busiest year');
  // A memory on a hidden layer opens too.
  await b.click('.st-item[data-st-go="ev:m2"]');
  await o.closed('a memory chosen in the list');
  await o.until(`/عيد جدّتي/.test(document.querySelector('#popover').innerText)`, 'the memory on a hidden layer did not open');
  await b.key('Escape');
  // People: only those with memories, and of two with one name the right one.
  await open();
  await press('People');
  eq(await list(), { head: '3 people on your timeline', rows: ['Sam', 'Sam', 'جدّتي نور 🌷'] }, 'the people');
  await o.shot('people');
  await b.ev(`(document.querySelectorAll('.st-item')[1].click(), 1)`);
  await o.until(`__allmylifePeople.state().id === 'p1'`, 'the second Sam did not open');
  await b.key('Escape');
  await b.key('Escape');
  await open();
  await press('In the most memories');
  await o.until(`__allmylifePeople.state().id === 'p2'`, 'the person in the most memories did not open');
  await b.key('Escape');
  await b.key('Escape');
  // Chapters: in the order of your life; one opens its page, and that takes the timeline there.
  await open();
  await press('Chapters');
  eq(await list(), { head: '3 chapters', rows: ['سنوات بيروت', LONG, 'Lisbon 🌞'] }, 'the chapters');
  await o.shot('chapters');
  const at = (a, z) => `(() => { const v = __allmylifeDayLayer.view(); return new Date(v.start).getUTCFullYear() === ${a} && new Date(v.end).getUTCFullYear() === ${z}; })()`;
  await b.click('.st-item[data-st-go="chapter:c2"]');
  await b.key('Escape');
  await o.until(`document.querySelector('.st-main')`, 'Esc on the page doesn’t go back to the numbers');
  await press('Chapters');
  await b.click('.st-item[data-st-go="chapter:c2"]');
  await b.click('.lk [data-lk-zoom]');
  await o.until(at(2008, 2013), 'the timeline is not at the chapter');
  await open();
  await press('Longest chapter');
  await b.click('.lk [data-lk-zoom]');
  await o.until(at(1995, 2009), 'the timeline is not at the longest chapter');
  // Photos: the library shows exactly those that are counted.
  await open();
  await press('Photos on your timeline');
  await o.until(`__allmylifePhotos.state().open`, 'the library did not open');
  eq(await b.ev(`[__allmylifePhotos.state().view, [...__allmylifePhotos.state().shown].sort(), document.querySelector('.pw-where').innerText.trim(), document.querySelector('.pw-nav [aria-current="true"]').innerText.replace(/\\s+/g, ' ').trim()]`), ['ontl', ['nua', 'nub', 'nuc'], 'On your timeline', 'On your timeline 3'], 'the photos in the library');
  await o.shot('photos');
  await b.ev(`(__allmylifePhotos.open({ view: 'all', side: '' }), 1)`);
  expect(!(await b.ev(`document.querySelector('.pw-nav').innerText`)).includes('On your timeline'), 'the view stays in the list on the left once you leave it');
  await b.ev(`(__allmylifePhotos.close(), 1)`);
  await open();
  await press('Longest stretch');
  await o.until(`document.querySelector('#popover').innerText.includes('two dogs')`, 'the longest stretch did not open');
  await b.key('Escape');

  // Small windows: nothing cut off, nothing sticks out.
  for (const [w, h, theme] of [[700, 560, 'light'], [390, 760, 'dark']]) {
    await b.setSize(w, h);
    await b.ev(`(document.documentElement.dataset.theme = '${theme}', 1)`);
    await b.ev(`(document.querySelector('#exploreBtn').click(), document.querySelector('#ctxMenu [data-ctx="stats"]').click(), 1)`);
    await o.until(`document.querySelector('#modalCard .stats')`, 'it did not open in a small window');
    const out = `(() => { const c = document.querySelector('.stats'); return c.scrollWidth <= c.clientWidth + 1; })()`;
    eq([await cut(), await b.ev(out)], [[], true], `at ${w} x ${h}`);
    await o.shot(`all-${w}`);
    const words = await b.ev(`(() => { document.querySelector('[data-st-weeks]').scrollIntoView(); return [...document.querySelectorAll('.st-weeks .wk-lbl')].map((x) => x.getBoundingClientRect().height).filter(Boolean); })()`);
    expect(words.length >= 9 && Math.min(...words) >= 11, `the ages above the weeks are ${Math.min(...words)} px high at ${w} x ${h}`);
    eq(await b.ev(`document.querySelectorAll('.st-weeks .wk-now').length`), 1, 'weeks marked as this one');
    await o.shot(`weeks-${w}`);
    await press('Memories');
    eq([await cut(), await b.ev(out)], [[], true], `the list at ${w} x ${h}`);
    await o.shot(`memories-${w}`);
    await shut();
  }
  await b.setSize(1400, 900);
  await b.ev(`(document.documentElement.dataset.theme = 'light', 1)`);

  // Nothing at all: no arrow where nothing is counted, and no error.
  await o.change(`d.settings.birth = ''; d.people = []; d.chapters = []; d.events = [];`);
  await open();
  eq(await tiles(), { Memories: ['0', 'none yet', false], 'Photos on your timeline': ['0', '4 photos and 1 video in your library', false], People: ['0', 'add them to memories', false], Chapters: ['0', 'name the big stretches', false] }, 'with nothing at all');
  await o.shot('nothing');
  await shut();
  // 10,000 memories and 10,000 people: quick, 300 at a time, and the keyboard goes on where the new rows begin.
  await o.change(`d.people = Array.from({ length: 10000 }, (_, i) => ({ id: 'q' + i, name: 'Person ' + i })); d.events = Array.from({ length: 10000 }, (_, i) => ({ id: 'n' + i, layerId: d.layers[0].id, title: 'Memory ' + i, start: String(1900 + (i % 120)), end: '', notes: '', people: ['q' + i], tags: [], links: [], related: [], photos: [] }));`);
  const ms = await b.ev(`(() => { const a = performance.now(); document.querySelector('#exploreBtn').click(); document.querySelector('#ctxMenu [data-ctx="stats"]').click(); document.body.offsetHeight; return performance.now() - a; })()`);
  expect(ms < 2500, `it opens in ${Math.round(ms)} ms with 10,000 memories`);
  for (const name of ['Memories', 'People']) {
    const took = await b.ev(`(() => { const x = [...document.querySelectorAll('button.st-tile')].find((y) => y.querySelector('span').innerText.trim() === '${name}'); const a = performance.now(); x.click(); document.body.offsetHeight; return performance.now() - a; })()`);
    expect(took < 1500, `the list of ${name} takes ${Math.round(took)} ms`);
    eq([(await list()).rows.length, await o.text('.st-list [data-st-more]')], [300, 'Show 300 more'], `10,000 ${name}`);
    await o.press('.st-list [data-st-more]');
    eq([(await list()).rows.length, await b.ev(`[...document.querySelectorAll('.st-item')].indexOf(document.activeElement)`)], [600, 300], `300 more ${name}`);
    await b.click('.st-list [data-st-back]');
  }
  await shut();
});

// ── C4. Tips & shortcuts
const helptabs = check('helptabs', async (b, o) => {
  const open = async () => {
    await b.ev(`(document.querySelector('#menu [data-act="help"]').click(), 1)`);
    await o.until(`!document.querySelector('#modal').hidden && document.querySelector('#modalCard [role="tablist"]')`, 'Tips & shortcuts has no tabs');
    await b.ev(`Promise.all(document.querySelector('#modalCard').getAnimations().map((x) => x.finished)).then(() => 1)`); // (it grows as it opens)
  };
  const seen = () => b.ev(`(() => { const p = [...document.querySelectorAll('#modalCard [role="tabpanel"]')].filter((x) => x.offsetParent); const r = document.querySelector('#modalCard').getBoundingClientRect(); return { on: [...document.querySelectorAll('#modalCard [role="tab"][aria-selected="true"]')].map((x) => x.textContent), open: p.length, h: Math.round(r.height), y: Math.round(r.top), scrolls: p[0].scrollHeight > p[0].clientHeight + 1, wide: p[0].scrollWidth > p[0].clientWidth + 1, says: p[0].innerText.replace(/\\s+/g, ' ').trim(), tips: [...p[0].querySelectorAll('li')].map((x) => x.textContent.replace(/\\s+/g, ' ').trim()) }; })()`);
  const tab = (name) => b.ev(`([...document.querySelectorAll('#modalCard [role="tab"]')].find((x) => x.textContent === '${name}').click(), 1)`);
  await open();
  eq(await b.ev(`[...document.querySelectorAll('#modalCard [role="tab"]')].map((x) => x.textContent)`), ['Adding', 'Finding', 'Importing', 'Shortcuts'], 'the tabs');
  const first = await seen();
  eq([first.on, first.open], [['Adding'], 1], 'it opens on');
  eq(first.tips.slice(0, 3), ['Click anywhere on a layer to add a memory at that point.', 'Only know the year? That’s enough.', 'Can’t remember when? Leave it empty. It waits in Unplaced.'], 'the first tips');
  expect((await o.modal()).includes('What can I do?'), 'the link to What can I do? is gone');
  // Every tab: short tips, one height, no scrolling in a normal window. And what the long page said is still here, where you would look.
  const has = {
    Adding: [/saved as you/, /Drag a memory/, /end of a bar/, /Double-click/, /Right-click/, /several/, /Movies, series, songs and games/, /Chapters/, /People, places and tags/, /same name/, /undo/i],
    Finding: [/Search/, /age 15/, /light/, /bar at the bottom/, /Unplaced/, /Scroll/, /along the years/, /folds/, /Play your life/, /Play these/, /On this day/, /full date/, /Your life in numbers/, /Map/, /without the internet/, /how you met/],
    Importing: [/A few photos/, /its place/, /become one memory/, /From social media/, /before anything is added/, /A list of movies, series or games/, /Personal Media Library/, /People and tags/, /Albums/, /Recently deleted/, /Documents/, /Move to Documents/, /Move to Photos/, /Back up everything/, /Restore from backup/],
    Shortcuts: [/New memory/, /Whole life/, /On this day/, /Zoom in/, /Move between layers/, /Undo/, /Redo/, /Pick several/, /Delete the picked/, /Pause or play/, /Esc/],
  };
  for (const [name, all] of Object.entries(has)) {
    await tab(name);
    const s = await seen();
    eq([s.on, s.open, s.h, s.y, s.scrolls, s.wide], [[name], 1, first.h, first.y, false, false], `the tab ${name}`);
    for (const re of all) expect(re.test(s.says), `${name} says nothing of ${re}: “${s.says}”`);
    const long = s.tips.filter((t) => t.length > 175);
    eq(long, [], `long tips under ${name}`);
    await o.shot(name.toLowerCase());
  }
  // The arrow keys go from tab to tab.
  await b.ev(`(document.querySelector('#modalCard [role="tab"][aria-selected="true"]').focus(), 1)`);
  const after = async (k) => (await b.key(k), b.ev(`[document.activeElement.textContent, document.activeElement.getAttribute('aria-selected')]`));
  eq([await after('ArrowRight'), await after('ArrowRight'), await after('End'), await after('ArrowLeft'), await after('Home')], [['Adding', 'true'], ['Finding', 'true'], ['Shortcuts', 'true'], ['Importing', 'true'], ['Adding', 'true']], 'the arrow keys');
  await b.key('Escape');
  await o.closed('Esc');
  // The desktop app: whole folders too.
  await b.ev(`(window.__was = LLLibImport.open, LLLibImport.open = () => {}, 1)`);
  await open();
  await tab('Importing');
  const d = await seen();
  for (const re of [/A whole collection/, /aren’t changed/, /edited version/, /comes in beside/]) expect(re.test(d.says), `the desktop app’s Importing says nothing of ${re}: “${d.says}”`);
  eq([d.h, d.scrolls, d.tips.filter((t) => t.length > 175)], [first.h, false, []], 'Importing in the desktop app');
  await o.shot('importing-desktop');
  // Small windows: a tab scrolls by itself, the tabs stay in sight, nothing sticks out.
  for (const [w, h, theme] of [[700, 560, 'light'], [390, 760, 'dark']]) {
    await b.setSize(w, h);
    await b.ev(`(document.documentElement.dataset.theme = '${theme}', new Promise((r) => setTimeout(() => r(1), 200)))`);
    for (const name of ['Importing', 'Shortcuts', 'Adding']) {
      await tab(name);
      const s = await seen();
      const fits = await b.ev(`(() => { const c = document.querySelector('#modalCard').getBoundingClientRect(); return c.top >= 0 && c.bottom <= innerHeight && c.right <= innerWidth && [...document.querySelectorAll('#modalCard [role="tab"]')].every((x) => { const r = x.getBoundingClientRect(); return r.left >= c.left && r.right <= c.right && r.top >= c.top; }); })()`);
      eq([s.wide, fits], [false, true], `${name} at ${w} x ${h}`);
      await o.shot(`${name.toLowerCase()}-${w}`);
    }
  }
  await b.ev(`(LLLibImport.open = window.__was, document.documentElement.dataset.theme = 'light', 1)`);
});

// ── What review round 1 of these points found, each fault on its own (ALLMYLIFE_FAULT="words in its name": only that one)
const faults = (name, make, opts) => check(name, async (b, o, dir) => {
  o.dir = dir;
  // Something changed and saved in another window of the same timeline.
  o.elsewhere = async (js) => {
    await b.ev('__allmylifeUndo.save().then(() => 1)');
    const w = await require('./browser.cjs').open({ port: b.port, dataDir: dir, attach: true });
    try {
      await w.waitFor('window.__allmylifeUndo && __allmylifeUndo.lib.state().loaded', 20000);
      await w.ev(`(__allmylifeUndo.change((d) => { ${js} }, 'Made elsewhere'), __allmylifeUndo.save().then(() => 1))`);
    } finally {
      await w.close();
    }
  };
  const bad = [];
  let n = 0;
  const that = async (what, fn) => {
    if (!what.includes(process.env.ALLMYLIFE_FAULT || '')) return;
    n++;
    await fn().catch((e) => bad.push(`${what}: ${e.message}`));
    await b.setSize(1400, 900);
    for (let i = 0; i < 4 && await o.is(`!document.querySelector('#modal').hidden || !document.querySelector('#popover').hidden || !document.querySelector('#player').hidden`); i++) await b.key('Escape');
  };
  o.wait = (ms) => b.ev(`new Promise((r) => setTimeout(() => r(1), ${ms}))`);
  await make(b, o, that);
  expect(n, `no fault is called “${process.env.ALLMYLIFE_FAULT}”`);
  expect(!bad.length, `${bad.length} of ${n}:\n      ${bad.join('\n      ')}`);
}, opts);
const EV = `(x) => ({ layerId: d.layers[0].id, end: '', notes: '', tags: [], links: [], related: [], people: [], photos: [], ...x })`;

const handfaults = faults('handfaults', async (b, o, that) => {
  const names = (list = 'titles') => b.ev(`(__allmylifeUndo.data().${list} || []).map((t) => t.title)`);
  const open = async (kind) => {
    await b.ev(`(document.querySelector('#addMore').click(), document.querySelector('#ctxMenu [data-ctx="${kind}"]').click(), 1)`);
    await o.until(`document.querySelector('.item-form [data-media-q]')`, `the form of a ${kind} did not open`);
    await o.wait(200);
  };
  const type = (t) => b.ev(`(() => { const q = document.querySelector('.item-form [data-media-q]'); q.focus(); q.value = ${J(t)}; q.dispatchEvent(new Event('input', { bubbles: true })); return new Promise((r) => setTimeout(() => r(1), 80)); })()`);
  const press = (sel) => b.ev(`(document.querySelector(${J(sel)}).click(), new Promise((r) => setTimeout(() => r(1), 250)))`);
  const has = async (t, what, list) => expect((await names(list)).includes(t), `${what}: “${t}” is lost`);
  const real = () => b.ev(`(window.__real = { ...LLTitles, songs: LLSongs.search }, window.__put = () => { for (const k of ['keys', 'setKey', 'search', 'details']) LLTitles[k] = window.__real[k]; LLSongs.search = window.__real.songs; }, 1)`);
  await real();
  const FOUND = `{ movies: [{ kind: 'movie', id: '1', title: 'Dune', year: '2021', cover: '' }], series: [], games: [], missing: [], failed: {} }`;

  const solos = () => b.ev(`__allmylifeUndo.data().events.filter((e) => e.solo).length`);
  await that('a title typed just before the answer that the lookup is ready', async () => {
    await b.ev(`(LLTitles.keys = () => new Promise((r) => (window.__late = r)), LLTitles.search = async () => (${FOUND}), 1)`);
    await open('movie');
    await type('Before it was ready');
    await b.ev(`(window.__late({ tmdb: true, rawg: true }), 1)`);
    await o.wait(700);
    await press('.item-form [data-close]');
    await has('Before it was ready', 'closed after the answer');
    await b.reload(); // (as at the start again: nobody knows yet whether it is set up)
    await b.waitFor(`window.__allmylifeUndo && document.querySelector('#addMore')`, 10000);
    await o.wait(600);
    for (let i = 0; i < 3; i++) await b.key('Escape');
    await real();
  });
  await that('a title typed before it is known whether the lookup is set up', async () => {
    await b.ev(`(LLTitles.keys = () => new Promise((r) => (window.__late = r)), 1)`);
    await open('movie');
    await type('Before the answer');
    await press('.item-form [data-close]');
    await b.ev(`(window.__late && window.__late({ tmdb: false, rawg: false }), window.__put(), 1)`);
    await has('Before the answer', 'closed before the answer');
  });
  await that('Esc with a title typed', async () => {
    await open('movie');
    await type('Kept with Esc');
    await b.key('Escape');
    await b.key('Escape');
    await o.wait(200);
    await has('Kept with Esc', 'Esc');
  });
  await that('a title typed before the setup, then closed', async () => {
    await open('movie');
    await type('Before the setup');
    await press('.item-form [data-media-lookup]');
    await b.ev(`(LLTitles.search = async () => (${FOUND}), LLTitles.setKey = async () => ({ tmdb: true, rawg: false }), document.querySelector('.item-form [data-tk-key]').value = 'made-up-key', 1)`);
    await press('.item-form [data-tk-save]');
    await o.wait(300);
    await press('.item-form [data-close]');
    await has('Before the setup', 'closed after the setup');
    // Words typed once the lookup is there are words to search for: closing keeps nothing.
    await b.ev(`(LLTitles.keys = async () => ({ tmdb: true, rawg: false }), 1)`);
    await open('movie');
    await type('only looking');
    await o.wait(600);
    await press('.item-form [data-close]');
    expect(!(await names()).includes('only looking'), 'words searched for were added');
    await b.ev(`(LLTitles.keys = async () => ({ tmdb: false, rawg: false }), 1)`);
  });
  await that('an older answer about the keys after a key was accepted', async () => {
    await b.ev(`(LLTitles.keys = async () => ({ tmdb: false, rawg: false }), 1)`);
    await open('game');
    await b.ev(`(LLTitles.keys = () => new Promise((r) => (window.__late = r)), LLTitles.setKey = async () => ({ tmdb: true, rawg: true }), 1)`);
    await press('.item-form [data-close]');
    await open('movie');
    await type('Arrives late');
    await press('.item-form [data-media-lookup]');
    await b.ev(`(LLTitles.search = async () => (${FOUND}), document.querySelector('.item-form [data-tk-key]').value = 'made-up-key', 1)`);
    await press('.item-form [data-tk-save]');
    await b.ev(`(window.__late && window.__late({ tmdb: false, rawg: false }), 1)`);
    await o.wait(250);
    expect(!(await o.is(`document.querySelector('.item-form [data-media-lookup]')`)), 'the form says the lookup is not set up');
    await press('.item-form [data-del]');
    await b.ev(`(LLTitles.keys = async () => ({ tmdb: false, rawg: false }), 1)`);
  });
  await that('a key taken away elsewhere, then set up again with the same words', async () => {
    await b.ev(`(LLTitles.keys = async () => ({ tmdb: true, rawg: true }), LLTitles.search = async () => ({ movies: [], series: [], games: [], missing: ['tmdb'], failed: {} }), 1)`);
    await open('movie');
    await type('Dune');
    await o.until(`document.querySelector('.item-form [data-media-lookup]')`, 'it does not offer the setup');
    await press('.item-form [data-media-lookup]');
    await b.ev(`(LLTitles.search = async () => (${FOUND}), LLTitles.setKey = async () => (await new Promise((r) => (window.__checked = r)), { tmdb: true, rawg: true }), document.querySelector('.item-form [data-tk-key]').value = 'made-up-key', 1)`);
    await press('.item-form [data-tk-save]');
    const still = await b.ev(`(() => { const k = document.querySelector('.item-form [data-tk-key]'); return k.readOnly || k.disabled; })()`);
    await b.ev(`(window.__checked(), 1)`);
    await o.until(`document.querySelector('.item-form .song-row')`, 'the same words are not searched for again');
    expect(still, 'the key can be changed while it is being checked, and that change is lost');
    await press('.item-form [data-del]');
    await b.ev(`(LLTitles.keys = async () => ({ tmdb: false, rawg: false }), 1)`);
  });
  await that('words searched for, and then the key is gone', async () => {
    await b.ev(`(LLTitles.keys = async () => ({ tmdb: true, rawg: true }), LLTitles.search = async () => ({ movies: [], series: [], games: [], missing: ['tmdb'], failed: {} }), 1)`);
    await open('movie');
    await type('looking for this');
    await o.until(`document.querySelector('.item-form [data-media-lookup]')`, 'it does not offer the setup');
    await press('.item-form [data-close]');
    expect(!(await names()).includes('looking for this'), 'words searched for were added');
    await b.ev(`(LLTitles.keys = async () => ({ tmdb: false, rawg: false }), 1)`);
  });
  await that('Esc in the fields of a song by hand', async () => {
    await b.ev(`(LLSongs.search = async () => [], 1)`);
    await open('song');
    await press('.item-form [data-hand-now]');
    await b.ev(`(document.querySelector('.item-form [data-hand-title]').value = 'Sung by us', document.querySelector('.item-form [data-hand-artist]').value = 'The cousins', document.querySelector('.item-form [data-hand-artist]').focus(), 1)`);
    await b.key('Escape');
    await o.wait(200);
    expect(await o.is(`document.querySelector('#popover').hidden`), 'one Esc does not close it');
    eq(await b.ev(`__allmylifeUndo.data().songs.filter((s) => s.title === 'Sung by us').map((s) => s.artist)`), ['The cousins'], 'the song kept');
  });
  await that('what is in the library already, typed again and closed', async () => {
    await o.change(`const e = ${EV}; d.titles = [{ id: 'm1', kind: 'movie', title: 'No date', year: '', ids: {}, byHand: true }, { id: 'm2', kind: 'movie', title: 'Seen in 2019', year: '', ids: {}, byHand: true }, { id: 'g1', kind: 'game', title: 'No status', year: '', ids: {}, byHand: true }];
      d.songs = [{ id: 's1', title: 'Looked up', artist: 'Fairuz', album: '', year: '1999', length: 200, kind: 'Studio', ids: { apple: '123', isrc: '', musicbrainz: '' } }];
      d.events = d.events.filter((x) => !x.solo).concat([['m1', ''], ['m2', '2019'], ['g1', '']].map(([id, start]) => e({ id: 'e' + id, title: id, solo: true, titles: [id], start })), e({ id: 'es1', title: 'Looked up', solo: true, songs: ['s1'], start: '' }));`);
    const n = await solos();
    const all = () => b.ev(`JSON.stringify([__allmylifeUndo.data().events.filter((e) => e.solo).map((e) => [e.id, e.start, e.status || '', e.notes || '', e.titles || [], e.songs || []]), __allmylifeUndo.data().titles, __allmylifeUndo.data().songs])`);
    const was = await all();
    for (const [kind, t] of [['movie', 'No date'], ['movie', 'seen in 2019'], ['game', 'No status']]) {
      await open(kind);
      await type(t);
      await press('.item-form [data-close]');
      expect(/in your library already/.test(await o.text('#toast')), `${t}: it says “${await o.text('#toast')}”`);
      eq(await solos(), n, `entries after “${t}”`);
    }
    await b.ev(`(LLSongs.search = async () => [], 1)`);
    await open('song');
    await press('.item-form [data-hand-now]');
    await b.ev(`(document.querySelector('.item-form [data-hand-title]').value = 'looked up', document.querySelector('.item-form [data-hand-artist]').value = 'Fairuz', 1)`);
    await press('.item-form [data-close]');
    eq([(await names('songs')).length, await solos()], [1, n], 'songs, and entries, after the song');
    // Done says the same as ×: the one you have opens, and nothing about it changes.
    for (const [kind, t] of [['movie', 'No date'], ['movie', 'seen in 2019'], ['game', 'No status']]) {
      await open(kind);
      await type(t);
      await press('.item-form [type="submit"]');
      await o.wait(150);
      eq(await solos(), n, `entries after “${t}” and Done`);
      expect(/^Edit/.test(await o.text('.item-form h3')), `“${t}” and Done: the one you have does not open`);
      await press('.item-form [data-close]');
    }
    eq(await all(), was, 'what was there');
    // With a date it is another time you saw it.
    await open('movie');
    await press('.item-form [data-add-date]');
    await b.ev(`(() => { const y = document.querySelector('.item-form [name="sy"]'); y.value = '2021'; y.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    await type('Seen in 2019');
    await press('.item-form [data-close]');
    eq(await b.ev(`__allmylifeUndo.data().events.filter((e) => e.solo && e.titles && e.titles[0] === 'm2').map((e) => e.start).sort()`), ['2019', '2021'], 'the dates of the one seen twice');
    eq(await solos(), n + 1, 'entries after a second date');
  });
  await that('Discard after a song was picked with the by-hand form open', async () => {
    await b.ev(`(LLSongs.search = async () => { const v = { id: '77', title: 'Found song', artist: 'Someone', year: '1999', length: 200, cover: '', kind: 'Single', release: { title: 'Found song', year: '1999' } }; return [{ key: 'k', title: 'Found song', artist: 'Someone', year: '1999', best: v, versions: [v] }]; }, 1)`);
    await open('song');
    await type('Half a song');
    await o.until(`document.querySelector('.item-form .song-row')`, 'no song was found');
    await press('.item-form [data-hand-now]');
    await press('.item-form .song-row');
    await press('.item-form [data-del]');
    await o.wait(300);
    eq((await names('songs')).filter((t) => /Half a song/.test(t)), [], 'the song after Discard');
  });
  await that('C++ after C, and by hand what was looked up before', async () => {
    await o.change(`d.titles = [{ id: 'tc', kind: 'game', title: 'C', year: '', ids: {}, byHand: true }, { id: 'tl', kind: 'movie', title: 'Amélie', year: '2001', ids: { tmdb: '194' } }]; for (const id of ['tc', 'tl']) d.events.push((${EV})({ id: 'e' + id, title: id, solo: true, titles: [id], start: '' }));`);
    for (const [kind, t] of [['game', 'C++'], ['movie', 'amélie (2001)'], ['movie', 'Amélie (2020)']]) {
      await open(kind);
      await type(t);
      await press('.item-form [data-hand-now]');
      await press('.item-form [type="submit"]');
    }
    eq(await b.ev(`__allmylifeUndo.data().titles.map((t) => t.title + ' ' + t.year)`), ['C ', 'Amélie 2001', 'C++ ', 'Amélie 2020'], 'the library');
  });
  await that('a game that is in the library already, typed and closed', async () => {
    await o.change(`const e = ${EV}; d.titles = [{ id: 'tg', kind: 'game', title: 'Old game', year: '', ids: {}, byHand: true }]; d.events.push(e({ id: 'og', title: 'Old game', solo: true, titles: ['tg'], start: '2019', status: 'completed' }));`);
    await open('game');
    await type('Old game');
    await press('.item-form [data-close]');
    await o.wait(200);
    expect(/Old game.*in your library already/.test(await o.text('#toast')), `it says “${await o.text('#toast')}”`);
  });
  await that('the library is full', async () => {
    await o.change(`d.titles = Array.from({ length: 20000 }, (_, i) => ({ id: 'f' + i, kind: 'movie', title: 'Full ' + i, year: '', ids: {}, byHand: true })); d.events.push((${EV})({ id: 'full', title: 'All of them', start: '', titles: d.titles.map((t) => t.id) }));`);
    await open('movie');
    await type('One too many');
    await press('.item-form [data-hand-now]');
    const says = await o.text('.item-form');
    expect(!/Added “One/.test(says) && /at most 20,000/.test(says), 'it says “Added” though nothing was');
    eq(await b.ev(`document.querySelector('.item-form [data-media-q]').value`), 'One too many', 'the title typed');
    // Nor is it lost on the way out: the form stays, and AllMyLife too, until you decide.
    for (const [how, out] of [['×', () => press('.item-form [data-close]')], ['Esc', () => b.key('Escape')], ['quitting', () => b.ev(`__allmylifePrepareToClose().then((ok) => (window.__ok = ok, 1))`)]]) {
      await out();
      await o.wait(200);
      eq(await b.ev(`[document.querySelector('#popover').hidden, (document.querySelector('.item-form [data-media-q]') || {}).value]`), [false, 'One too many'], how);
    }
    eq(await b.ev('window.__ok'), false, 'quitting goes on');
    // Nor by what opens something else: N, or the button of a message.
    await b.ev(`(document.querySelector('.item-form [data-del]').focus(), 1)`);
    await b.key('n');
    await o.wait(200);
    eq(await b.ev(`(document.querySelector('.item-form [data-media-q]') || {}).value`), 'One too many', 'N');
    await press('.item-form [data-del]');
    expect(await o.is(`document.querySelector('#popover').hidden`), 'Discard does not close it');
    // With the lookup there, what you asked to add is a title too, though it could not be added.
    await b.ev(`(LLTitles.keys = async () => ({ tmdb: true, rawg: true }), LLTitles.search = async () => ({ movies: [], series: [], games: [], missing: [], failed: {} }), 1)`);
    for (const [how, out] of [['×', () => press('.item-form [data-close]')], ['Esc', () => b.key('Escape')]]) {
      await open('movie');
      await type('Asked for');
      await o.wait(500);
      await press('.item-form [data-hand-now]');
      await b.ev(`(document.querySelector('.item-form [data-media-q]').focus(), 1)`);
      await out();
      await o.wait(200);
      eq(await b.ev(`[document.querySelector('#popover').hidden, (document.querySelector('.item-form [data-media-q]') || {}).value]`), [false, 'Asked for'], `with the lookup, ${how}`);
      await press('.item-form [data-del]');
    }
    await b.ev(`(LLTitles.keys = async () => ({ tmdb: false, rawg: false }), 1)`);
    await o.change(`d.titles = []; d.events = d.events.filter((e) => e.id !== 'full');`);
  });
  await that('without the server', async () => {
    await b.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `window.__f = window.fetch; window.fetch = (u, ...x) => (String(u && u.url || u).includes('api/') ? Promise.reject(new TypeError('no server')) : window.__f(u, ...x));` });
    await b.ev('__allmylifeUndo.save().then(() => 1)'); // (with something unsaved, the browser asks before it reloads)
    await b.reload();
    await b.waitFor(`window.__allmylifeUndo && document.querySelector('#addMore')`, 10000);
    await o.wait(600);
    for (let i = 0; i < 3; i++) await b.key('Escape');
    await b.ev(`(document.querySelector('#addMore').click(), document.querySelector('#ctxMenu [data-ctx="movie"]').click(), 1)`);
    await o.wait(300);
    expect(!(await o.is(`document.querySelector('.item-form [data-media-q]').disabled`)), 'the box for the title is switched off');
    await type('In this browser');
    await b.key('Enter');
    await o.wait(200);
    await has('In this browser', 'by hand in the browser alone');
    expect(!(await o.is(`document.querySelector('.item-form [data-media-lookup]')`)), 'it offers a setup that can’t work');
  });
});

const numfaults = faults('numfaults', async (b, o, that) => {
  const open = async () => {
    await b.ev(`(document.querySelector('#exploreBtn').click(), document.querySelector('#ctxMenu [data-ctx="stats"]').click(), 1)`);
    await o.until(`document.querySelector('#modalCard .stats')`, 'Your life in numbers did not open');
  };
  const tile = (name) => b.ev(`(() => { const x = [...document.querySelectorAll('.st-tile, .st-hl')].find((y) => y.querySelector('span').innerText.trim() === ${J(name)}); return x && [x.querySelector('b').innerText.trim(), x.querySelector('small').innerText.trim()]; })()`);
  const press = (name) => b.ev(`(() => { const x = [...document.querySelectorAll('button.st-tile, button.st-hl')].find((y) => y.querySelector('span').innerText.trim() === ${J(name)}); x.focus(); x.click(); return new Promise((r) => setTimeout(() => r(1), 100)); })()`);
  const BASE = `const e = ${EV}; d.settings.birth = '1990-03-04'; d.settings.startYear = null; d.settings.endYear = null; d.people = [{ id: 'p1', name: 'Sam' }, { id: 'p2', name: 'Nour' }]; d.chapters = [{ id: 'c1', name: 'Early', start: '1996', end: '2000', color: '#2fae84' }, { id: 'c2', name: 'Late', start: '2009', end: '2012', color: '#4a86e8' }]; d.events = [e({ id: 'm1', title: 'First', start: '2010-05-05', people: ['p1'] }), e({ id: 'm2', title: 'Second', start: '2011-05-05' }), e({ id: 'm3', title: 'Third', start: '2012-05-05' })];`;
  await that('a birthday still to come', async () => {
    await o.change(`${BASE} d.settings.birth = String(new Date().getFullYear() + 2) + '-05-01';`);
    await open();
    expect(!/[-−]\d/.test(await o.text('.st-tiles')) && !(await tile('Days lived')), `the numbers say “${await o.text('.st-tiles')}”`);
    expect(/still to come/.test(await o.text('.stats')), 'it does not say why the weeks are missing');
  });
  await that('days and weeks lived are full ones, and the weeks run to 90 years', async () => {
    await o.change(BASE);
    await open();
    const days = Math.floor((Date.now() - Date.UTC(1990, 2, 4)) / 864e5);
    eq([(await tile('Days lived'))[0], (await tile('Weeks lived'))[0]], [days, Math.floor(days / 7)].map((n) => n.toLocaleString('en-US')), 'lived');
    eq(await b.ev(`[...document.querySelectorAll('.st-weeks .wk-lbl')].map((x) => x.textContent).filter((x) => /0$/.test(x)).length * 10`), 90, 'years in the weeks');
  });
  await that('the day before a birthday, one week is this one', async () => {
    await o.change(`${BASE} d.settings.birth = '1992-' + new Date(Date.now() + 864e5).toISOString().slice(5, 10);`); // (1992 has a 29 February)
    await open();
    eq(await b.ev(`[document.querySelectorAll('.st-weeks .wk-now').length, document.querySelectorAll('.st-weeks rect').length]`), [1, 90 * 52], 'weeks marked as this one, and squares');
    eq(await b.ev(`[...document.querySelectorAll('.st-weeks rect')].findIndex((x) => x.classList.contains('wk-now')) % 52`), 51, 'which week of the year is marked');
    expect(/No chapter/.test(await o.text('.st-legend')), `the words under the weeks: “${await o.text('.st-legend')}”`);
  });
  await that('videos in the library are said', async () => {
    await o.change(`${BASE} d.events[0].photos = [{ id: 'nfa', file: 'nfa.jpg', thumb: 'nfa_t.jpg' }]; d.events[0].videos = [{ id: 'nfv', file: 'nfv.mp4', thumb: 'nfv_t.jpg' }];`);
    await open();
    eq(await tile('Photos on your timeline'), ['1', '1 photo and 1 video in your library'], 'Photos');
  });
  await that('a chapter outside the years shown', async () => {
    await o.change(`${BASE} d.settings.startYear = 2008;`);
    await open();
    await press('Chapters');
    await b.click('.st-item[data-st-go="chapter:c1"]');
    await o.until(`/Early/.test((document.querySelector('.lk h2') || {}).textContent) && !document.querySelector('.lk [data-lk-zoom]')`, 'it does not open');
  });
  await that('the numbers follow the library while they are open', async () => {
    await b.waitFor('__allmylifeUndo.lib.state().loaded', 12000);
    await o.change(BASE);
    await open();
    const was = (await tile('Photos on your timeline'))[1];
    await press('Memories');
    await b.ev('__allmylifeUndo.save().then(() => 1)');
    await D.testOp(b.port, 'write', { by: 'import:few', items: ['jpg', 'mp4'].map((x) => ({ id: 'nl' + x, kind: x === 'mp4' ? 'video' : 'photo', origin: 'import:few', file: `photos/nl.${x}`, state: 'stored', w: 4, h: 3, bytes: 1000, shows: 1, on_timeline: 0, taken: '2020-03-14T10:00:00', taken_from: 'exif' })) });
    await b.ev('__allmylifeUndo.lib.load(false).then(() => new Promise((r) => setTimeout(() => r(1), 200)))');
    eq([await o.text('.st-listhead h3'), await b.ev(`document.activeElement.matches('[data-st-back]')`)], ['3 memories', true], 'the open list, and the keyboard');
    await b.click('.st-list [data-st-back]');
    const now = (await tile('Photos on your timeline'))[1];
    expect(now !== was && /photos? and \d+ videos? in your library/.test(now), `the number says “${now}”, before “${was}”`);
    eq(await b.ev(`document.activeElement.dataset.stGo`), 'mems', 'the keyboard after Back');
    // On the × in a list: it stays there.
    await press('Memories');
    await b.ev(`(document.querySelector('.stats [data-close]').focus(), 1)`);
    await D.testOp(b.port, 'write', { by: 'import:few', items: [{ id: 'nlx', kind: 'photo', origin: 'import:few', file: 'photos/nlx.jpg', state: 'stored', w: 4, h: 3, bytes: 1000, shows: 1, on_timeline: 0, taken: '2020-03-14T10:00:00', taken_from: 'exif' }] });
    await b.ev('(document.querySelector(".stats").dataset.was = 1, __allmylifeUndo.lib.load(false).then(() => new Promise((r) => setTimeout(() => r(1), 200))))');
    eq(await b.ev(`[document.querySelector('.stats').dataset.was || '', document.activeElement.matches('.stats [data-close]')]`), ['', true], 'drawn again, with the keyboard on the ×');
  });
  await that('a memory added in another window', async () => {
    await b.waitFor('__allmylifeUndo.lib.state().loaded', 12000);
    await o.change(BASE);
    await open();
    await press('Memories');
    await o.elsewhere(`d.events.push((${EV})({ id: 'm9', title: 'From elsewhere', start: '2013-05-05' }));`);
    await b.ev(`(document.dispatchEvent(new Event('visibilitychange')), 1)`);
    await o.until(`document.querySelector('.st-listhead h3')?.innerText.trim() === '4 memories' && /From elsewhere/.test(document.querySelector('.st-list').innerText)`, 'the numbers do not follow');
  });
  await that('the photos from the numbers, with the list of views open in a narrow window', async () => {
    await o.change(`${BASE} d.events[0].photos = [{ id: 'nfa', file: 'nfa.jpg', thumb: 'nfa_t.jpg' }];`);
    await b.setSize(700, 760);
    await b.ev(`(__allmylifePhotos.open({ view: 'all', side: '' }), 1)`);
    await o.until(`__allmylifePhotos.state().shown.length`, 'the library is empty');
    await b.click('[data-pw-nav]');
    expect(await o.is(`document.querySelector('.nav-open')`), 'the list of views did not open');
    await open();
    await press('Photos on your timeline');
    await o.wait(300);
    eq(await b.ev(`[!!document.querySelector('.nav-open'), document.querySelector('[data-pw-nav]').getAttribute('aria-expanded')]`), [false, 'false'], 'the list of views');
    await b.ev(`(__allmylifePhotos.close(), 1)`);
  });
  await that('the keyboard and the weeks stay where they are when the library changes', async () => {
    await b.waitFor('__allmylifeUndo.lib.state().loaded', 12000);
    await o.change(BASE);
    await b.setSize(390, 760);
    await open();
    let k = 0;
    const fresh = async (way) => {
      await b.ev('__allmylifeUndo.save().then(() => 1)');
      await D.testOp(b.port, 'write', { by: 'import:few', items: [{ id: `nk${++k}`, kind: 'photo', origin: 'import:few', file: `photos/nk${k}.jpg`, state: 'stored', w: 4, h: 3, bytes: 1000, shows: 1, on_timeline: 0, taken: '2020-03-14T10:00:00', taken_from: 'exif' }] });
      const was = (await tile('Photos on your timeline'))[1];
      await b.ev(way);
      await o.until(`[...document.querySelectorAll('.st-tile small')].some((x) => /in your library/.test(x.textContent) && x.textContent.trim() !== ${J(was)})`, 'the number does not follow');
    };
    const load = `__allmylifeUndo.lib.load(false).then(() => 1)`;
    for (const sel of ['[data-weeks-by]', '[data-st-weeks]', '.st-tile[data-st-go="weeks"]:nth-child(2)']) {
      await b.ev(`(document.querySelector('.st-weeks').scrollLeft = 120, document.querySelector(${J(sel)}).focus(), 1)`);
      await fresh(load);
      eq(await b.ev(`[document.activeElement === document.querySelector(${J(sel)}), document.querySelector('.st-weeks').scrollLeft]`), [true, 120], `on ${sel}`);
    }
    // Coming back from another window that added photos.
    await fresh(`(window.dispatchEvent(new Event('focus')), document.dispatchEvent(new Event('visibilitychange')), 1)`);
    // The way out stays in sight however far down you are.
    await b.ev(`(document.querySelector('.stats').scrollTop = 600, 1)`);
    expect(await b.ev(`(() => { const r = document.querySelector('.stats [data-close]').getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('[data-close]') != null; })()`), 'the × is out of sight');
  });
  await that('a panel of the library that was open', async () => {
    await o.change(`${BASE} d.events[0].photos = [{ id: 'nfa', file: 'nfa.jpg', thumb: 'nfa_t.jpg' }];`);
    await b.ev(`(__allmylifePhotos.open({ view: 'all', side: '' }), 1)`);
    await o.until(`__allmylifePhotos.state().shown.length`, 'the library is empty');
    await b.ev(`(__allmylifePhotos.pick(['nfa']), __allmylifePhotos.act('date'), 1)`);
    await o.until(`document.querySelector('.pw-side:not([hidden])')`, 'Set date did not open');
    await open();
    await press('Photos on your timeline');
    await o.wait(300);
    eq(await b.ev(`[!!document.querySelector('.pw-side:not([hidden])'), __allmylifePhotos.state().side, __allmylifePhotos.state().sel.length]`), [false, null, 0], 'the panel');
    await b.ev(`(__allmylifePhotos.close(), 1)`);
  });
  await that('the photos after a search in the open library', async () => {
    await o.change(`${BASE} d.events[0].photos = [{ id: 'nfa', file: 'nfa.jpg', thumb: 'nfa_t.jpg' }]; d.events[1].photos = [{ id: 'nfb', file: 'nfb.jpg', thumb: 'nfb_t.jpg' }];`);
    await b.ev(`(__allmylifePhotos.open({ q: 'Second' }), 1)`);
    await o.until(`__allmylifePhotos.state().shown.length === 1`, 'the search in the library');
    await open();
    await press('Photos on your timeline');
    await o.wait(300);
    eq(await b.ev(`[[...__allmylifePhotos.state().shown].sort(), document.querySelector('[data-pw-q]').value]`), [['nfa', 'nfb'], ''], 'the photos');
    await b.ev(`(__allmylifePhotos.close(), 1)`);
  });
  await that('Play counts down within a memory, and stops at six pictures', async () => {
    const pics = `Array.from({ length: 12 }, (_, i) => ({ id: 'pf' + i, file: 'pf' + i + '.jpg', thumb: 'pf' + i + '_t.jpg' }))`;
    await o.change(`${BASE} d.events = Array.from({ length: 7 }, (_, i) => e({ id: 'q' + i, title: 'Q' + i, start: '200' + i, photos: ${pics} }));`);
    await b.ev(`(document.querySelector('#exploreBtn').click(), [...document.querySelectorAll('#ctxMenu button')].find((x) => /^Play your life/.test(x.textContent.trim())).click(), 1)`);
    await o.until(`!document.querySelector('#player').hidden`, 'Play did not open');
    await b.click('[data-speed="0.55"]');
    eq(await o.text('.pl-count'), '1 of 7 · about 1 minute', 'at the start');
    await b.ev(`(document.querySelectorAll('.pl-dot')[6].click(), 1)`);
    await b.ev(`(() => { const t = document.querySelector('.pl-track').getBoundingClientRect(); const d = document.querySelectorAll('.pl-dot')[6].getBoundingClientRect(); document.querySelector('.pl-track').dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: d.left + 1, clientY: t.top + 2 })); return 1; })()`);
    await o.until(`document.querySelectorAll('.pl-slide:last-child .pl-pics i')[4]?.classList.contains('on')`, 'the fifth picture', 15000);
    await o.change(`const x = d.events.find((e) => e.id === 'q6'); x.photos = [...x.photos.slice(5), ...x.photos.slice(0, 5)];`);
    await D.testOp(b.port, 'write', { by: 'import:few', items: [{ id: 'nlplay', kind: 'photo', origin: 'import:few', file: 'photos/nlplay.jpg', state: 'stored', w: 4, h: 3, bytes: 1000, shows: 1, on_timeline: 0, taken: '2020-03-14T10:00:00', taken_from: 'exif' }] });
    await b.ev('__allmylifeUndo.lib.load(false).then(() => new Promise((r) => setTimeout(() => r(1), 100)))'); // (Play is drawn again)
    eq(await b.ev(`document.querySelectorAll('.pl-slide:last-child .pl-pics i').length`), 6, 'dots');
    await o.until(`document.querySelector('.pl-end')`, 'the end', 20000);
    eq([await o.text('.pl-count'), await o.text('.pl-what')], ['7 of 7', ''], 'at the end');
    // And it stays the end: another speed, or the library changing.
    await b.click('[data-speed="1"]');
    eq(await o.text('.pl-count'), '7 of 7', 'at the end, with another speed');
    await D.testOp(b.port, 'write', { by: 'import:few', items: [{ id: 'nlend', kind: 'photo', origin: 'import:few', file: 'photos/nlend.jpg', state: 'stored', w: 4, h: 3, bytes: 1000, shows: 1, on_timeline: 0, taken: '2020-03-14T10:00:00', taken_from: 'exif' }] });
    await b.ev('__allmylifeUndo.lib.load(false).then(() => new Promise((r) => setTimeout(() => r(1), 100)))');
    eq([await o.text('.pl-count'), await o.is(`document.querySelector('.pl-end')`)], ['7 of 7', true], 'at the end, after the library changed');
    await o.elsewhere(`d.events.push((${EV})({ id: 'q8', title: 'Q8', start: '2009' }));`);
    await b.ev(`(document.dispatchEvent(new Event('visibilitychange')), 1)`);
    await o.until(`document.querySelector('.pl-count').innerText.trim() === '8 of 8'`, 'the count at the end does not follow');
    expect(/^8 memories so far/.test(await o.text('.pl-end .pl-notes')), `the end says “${await o.text('.pl-end .pl-notes')}” beside 8 of 8`);
  });
}, { env: { ALLMYLIFE_TEST_HOOKS: '1' }, allowErrors: true }); // (the made-up files aren't there)

const listlate = faults('listlate', async (b, o, that) => {
  const open = async (kind = 'film') => {
    await b.ev(`(LLListUI.open('${kind}'), 1)`);
    await o.until(`document.querySelector('.lw [data-text]')`, 'the window did not open');
    await o.wait(200);
  };
  const type = (t) => b.ev(`(() => { const x = document.querySelector('.lw [data-text]'); x.value = ${J(t)}; x.dispatchEvent(new Event('input', { bubbles: true })); return new Promise((r) => setTimeout(() => r(1), 300)); })()`);
  const drop = (fail) => b.ev(`(() => { const f = { name: 'slow.txt', size: 10, arrayBuffer: () => new Promise((r, j) => (window.__read = () => ${fail ? `j(new Error('gone'))` : `r(new TextEncoder().encode('From the file').buffer)`})) }; const e = new Event('drop', { bubbles: true, cancelable: true }); e.dataTransfer = { files: [f] }; document.querySelector('.lw-paper').dispatchEvent(e); return 1; })()`);
  const box = () => b.ev(`document.querySelector('.lw [data-text]').value`);
  await that('a file that is read late', async () => {
    await open();
    await drop();
    await type('Typed meanwhile');
    await b.ev(`(window.__read(), 1)`);
    await o.wait(200);
    eq(await box(), 'Typed meanwhile', 'typed while the file was read');
    await drop();
    await b.click('.lw [data-lw="close"]');
    await open();
    await b.ev(`(window.__read(), 1)`);
    await o.wait(200);
    expect((await box()) !== 'From the file', 'the file of a window closed since is in the new one');
    await drop(true);
    await type('Once more');
    await b.ev(`(window.__read(), 1)`);
    await o.wait(200);
    expect(!(await o.is(`document.querySelector('.lw-bad')`)), 'a fault of a file that no longer counts is said');
    await type('');
  });
  await that('titles left out stand out', async () => {
    await open();
    await type(Array.from({ length: 5100 }, (_, i) => 'Movie ' + i).join('\n'));
    const [cut, hint] = await b.ev(`(() => { const all = [...document.querySelectorAll('.lw .lw-note, .lw .lw-cut')]; const c = all.find((x) => /left out/.test(x.textContent)), h = [...document.querySelectorAll('.lw [data-foot] .lw-note')][0]; return [getComputedStyle(c).backgroundColor, getComputedStyle(h).backgroundColor]; })()`);
    expect(cut !== hint, 'what is left out looks like a hint');
    await type('');
  });
  await that('details for the library: the lookup starts once the key is accepted', async () => {
    await o.change(`d.titles = [{ id: 'u1', kind: 'game', title: 'Named only', year: '', ids: {}, byHand: true }]; d.events.push((${EV})({ id: 'ue', title: 'Named only', solo: true, titles: ['u1'], start: '2019' }));`);
    await b.ev(`(LLTitles.setKey = async () => ({ tmdb: true, rawg: true }), LLListUI.upgrade('game'), 1)`);
    await o.until(`document.querySelector('.lw-key [data-tk-key]')`, 'the setup is not there');
    await b.ev(`(document.querySelector('.lw-key [data-tk-key]').value = 'made-up-key', document.querySelector('.lw-key [data-tk-save]').click(), 1)`);
    await o.until(`document.querySelector('.lw').dataset.screen === 'wall'`, 'it waits for another click');
    // A question, in its own search: one button that leaves it as it is, not two.
    await b.ev(`(() => { const s = LLListUI.state(); Object.assign(s.list.items[0], { st: 'ask', asked: true, why: 'similar', opts: [], pick: [] }); s.view.screen = 'ask'; s.view.i = 0; const x = document.createElement('button'); x.dataset.lw = 'none'; document.querySelector('.lw').append(x); x.click(); return new Promise((r) => setTimeout(() => r(1), 200)); })()`);
    const says = await b.ev(`[...document.querySelectorAll('.lw-answers button')].map((x) => x.textContent.trim())`);
    expect(says.length > 1 && new Set(says).size === says.length, `the buttons: ${J(says)}`);
  });
});

module.exports = { play, list, byhand, lookupset, numbers, helptabs, handfaults, numfaults, listlate };
