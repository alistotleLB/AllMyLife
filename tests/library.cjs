#!/usr/bin/env node
/*
 * Your library: rows that open in place (what an open row shows, stars and Undo, More, Edit, Show on timeline,
 * Delete, the timeline staying still, the order of the list), then deleting several at once: ticking rows (the tick, a click while some are ticked,
 * Ctrl and Shift + click, Select all, the Delete key, Esc), what goes and what stays (one on its own goes; a
 * memory that holds one stays, without it, after a question), one Undo step, and what the bar says.
 * Never goes online.
 *
 *   node tests/library.cjs                 or   npm test -- --only library
 *   node tests/library.cjs --shots <dir>   also save pictures (light, dark, a small window)
 *
 * Exports check({ shots }), which resolves, or throws an Error with a plain-English message.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const VERSION = require('../package.json').version;
function expect(cond, msg) {
  if (!cond) throw new Error(msg);
}

// The demo timeline with 14 made-up titles and a song: most on their own, two also inside a memory.
const TITLES = [
  ['movie', 'The Lighthouse Keeper’s Daughter', '1998', '1999-02-12'], ['movie', 'Paper Boats', '2003', '2004-07-03'],
  ['movie', 'A Very Long Way Home from the Other Side of the Mountain and Back Again', '2008', '2009-01-20'],
  ['series', 'Harbour Street', '2011', '2012-10-01'], ['series', 'Night Shift at the Museum Café', '2016', ''],
  ['movie', 'Saffron', '2014', '2015-05-09'], ['movie', 'The Last Tram', '2019', ''],
  ['game', 'Tiny Orchard', '2017', '2018-03-11'], ['game', 'Deep Signal', '2020', '2020-12-26'], ['game', 'Cloud Courier', '2021', ''],
  ['game', 'Moss & Iron', '2022', ''], ['game', 'Little Rail Planner', '2023', ''], ['movie', 'Monsoon Wedding Band', '2012', ''], ['movie', 'Only in a memory', '2010', null],
];
function timeline() {
  const d = JSON.parse(fs.readFileSync(path.join(ROOT, 'demo/demo-timeline.json'), 'utf8'));
  d.settings = { ...d.settings, tourDone: true, seenVersion: VERSION };
  const layer = d.layers.find((l) => !l.places && !l.country) || d.layers[0];
  d.titles = TITLES.map(([kind, title, year], i) => ({ id: `t_${i}`, kind, title, year, ids: {}, byHand: true }));
  d.songs = [{ id: 's_0', title: 'Slow River', artist: 'The Paper Lanterns', album: 'Tide Tables', year: '2006', ids: {}, byHand: true }];
  TITLES.forEach(([, title, , start], i) => {
    if (start != null) d.events.push({ id: `solo_${i}`, title, start, layerId: layer.id, solo: true, titles: [`t_${i}`] });
  });
  const hosts = d.events.filter((e) => e.start && !e.solo && e.layerId === layer.id).slice(0, 2);
  hosts[0].titles = ['t_0', 't_13'];
  hosts[0].songs = ['s_0'];
  hosts[1].titles = ['t_5'];
  // For the open row: a movie seen twice and in a memory too, with a synopsis, a wide picture (blocked here, so it
  // falls back), notes, a rating and five photos; a game on its release date; a span.
  const t1 = d.titles[1];
  Object.assign(t1, { synopsis: 'Two sisters sail a homemade boat down a flooded river. '.repeat(8).trim(), cast: [], cover: 'https://image.tmdb.org/t/p/w185/none.jpg', backdrop: 'https://image.tmdb.org/t/p/w780/none.jpg' });
  const pic = Object.values(JSON.parse(fs.readFileSync(path.join(ROOT, 'demo/photos/index.json'), 'utf8')));
  Object.assign(d.events.find((e) => e.id === 'solo_1'), { rating: 4.5, notes: 'Saw it with Dad.', photos: pic.slice(0, 5).map((p, i) => ({ id: `lp_${i}`, ...p })) });
  d.events.push({ id: 'again_1', title: 'Paper Boats', start: '2019-12-24', layerId: layer.id, solo: true, titles: ['t_1'], rating: 3, notes: 'Again, at home.' });
  const third = d.events.find((e) => e.start && !e.solo && e.layerId !== layer.id && !hosts.includes(e));
  third.titles = ['t_1'];
  Object.assign(d.events.find((e) => e.id === 'solo_7'), { released: '2018-03-11', rating: 2 });
  Object.assign(d.events.find((e) => e.id === 'solo_8'), { start: '2020-03', end: '2020-06' });
  return { d, hosts, third };
}

async function check({ shots = null } = {}) {
  const browser = require('./browser.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-test-library-'));
  const { d, hosts, third } = timeline();
  fs.mkdirSync(path.join(dir, 'photos'));
  for (const f of fs.readdirSync(path.join(ROOT, 'demo/photos'))) if (f.endsWith('.jpg')) fs.copyFileSync(path.join(ROOT, 'demo/photos', f), path.join(dir, 'photos', f));
  fs.writeFileSync(path.join(dir, 'allmylife.json'), JSON.stringify(d));
  const b = await browser.open({ dataDir: dir, width: 1400, height: 900 });
  const shot = async (name) => { if (shots) await b.shot(path.join(shots, `library-${name}.png`)); };
  try {
    await b.cdp('Network.enable');
    await b.cdp('Network.setBlockedURLs', { urls: ['*tmdb.org*', '*rawg.io*', '*mzstatic.com*', '*apple.com*'] });
    await b.waitFor(`window.__allmylifeUndo && document.querySelectorAll('#lanes [data-ev]').length > 5`, 10000);
    await b.click('#menuBtn');
    await b.click('[data-act="library"]');
    await b.waitFor(`document.querySelectorAll('#libPanel .lib-item').length === 15`, 4000).catch(async () => { throw new Error(`Your library shows ${await b.ev(`document.querySelectorAll('#libPanel .lib-item').length`)} of 15 items`); });

    const D = () => b.ev('__allmylifeUndo.data()');
    const steps = () => b.ev('__allmylifeUndo.labels()');
    const row = (i) => `#libPanel [data-lib-item="t:t_${i}"]`;
    const tickOf = (i) => `#libPanel .lib-item:has([data-lib-item="t:t_${i}"]) [data-lib-tick]`;
    const see = (sel) => b.ev(`(document.querySelector(${JSON.stringify(sel)}).scrollIntoView({ block: 'center' }), 1)`);
    const click = async (sel) => { await see(sel); await b.click(sel); };
    // A click with Ctrl or Shift held.
    const clickWith = (sel, mod) => b.ev(`(document.querySelector(${JSON.stringify(sel)}).dispatchEvent(new MouseEvent('click', { bubbles: true, ${mod}: true })), 1)`);
    const picked = () => b.ev(`[...document.querySelectorAll('#libPanel .lib-item.picked')].map((x) => x.querySelector('b').textContent)`);
    const bar = () => b.ev(`(() => { const x = document.querySelector('[data-lib-bar]'); return x.hidden ? null : [x.querySelector('.pho-n').firstChild.textContent, (x.querySelector('small') || {}).textContent || '', [...x.querySelectorAll('button')].map((y) => y.textContent).join('|')].join(' / '); })()`);
    const find = (q) => b.ev(`(() => { const i = document.querySelector('[data-lib-q]'); i.value = ${JSON.stringify(q)}; i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    // Scrolls at once, not smoothly, so a click lands where it was aimed.
    await b.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }, { name: 'prefers-color-scheme', value: 'light' }] });

    // 0. The rows: one line each, the columns under one another, and what each says.
    const rowText = (i) => b.ev(`[...document.querySelectorAll('${row('X')} > *'.replace('X', ${i}))].map((x) => x.matches('[aria-label]') ? x.getAttribute('aria-label') : x.querySelector('small') && x.matches('.lib-when') ? x.firstChild.textContent + '/' + x.querySelector('small').textContent : x.matches('.song-txt') ? [...x.children].map((y) => y.textContent).join('/') : x.matches('.lib-cov') ? '' : x.textContent).filter(Boolean).join(' | ')`);
    const said = [await rowText(1), await rowText(7), await rowText(8), await rowText(13), await rowText(9)];
    expect(said.join(' ; ') === `Movie | Paper Boats/2003 | 4½ out of 5 stars | 3 Jul 2004 ; Game | Tiny Orchard/2017 | 2 out of 5 stars | 11 Mar 2018/Released ; Game | Deep Signal/2020 | Mar–Jun 2020 ; Movie | Only in a memory/2010 | ${said[3].split(' | ')[2]} ; Game | Cloud Courier/2021` && /\/In a memory$/.test(said[3]), `the rows read ${said.join(' ; ')}`);
    const cols = await b.ev(`(() => { const r = [...document.querySelectorAll('#libPanel .lib-row')]; const set = (q, k) => new Set(r.map((x) => x.querySelector(q)).filter(Boolean).map((x) => Math.round(x.getBoundingClientRect()[k]))).size; return { tall: Math.max(...r.map((x) => x.offsetHeight)), kind: set('.lib-kind', 'left'), stars: set('.lib-stars', 'left'), when: set('.lib-when', 'right'), cut: r.some((x) => x.querySelector('.lib-when').scrollWidth > x.querySelector('.lib-when').clientWidth) }; })()`);
    expect(cols.tall <= 46 && cols.kind === 1 && cols.stars === 1 && cols.when === 1 && !cols.cut, `the rows do not line up, or are too tall: ${JSON.stringify(cols)}`);

    // A. A click opens the row where it stands: the timeline doesn't move or blur, its memories light up.
    const where = () => b.ev(`[...document.querySelectorAll('#lanes [data-ev] .shape')].slice(0, 12).map((x) => Math.round(x.getBoundingClientRect().left) + ':' + Math.round(x.getBoundingClientRect().top)).join()`);
    const topOf = (i) => b.ev(`Math.round(document.querySelector(${JSON.stringify(row(i))}).closest('.lib-item').getBoundingClientRect().top)`);
    const isOpen = () => b.ev(`[...document.querySelectorAll('#libPanel .lib-item.open')].map((x) => x.querySelector('b').textContent).join('|')`);
    const was = await where();
    await click(row(1));
    expect(await isOpen() === 'Paper Boats' && await b.ev(`document.querySelector(${JSON.stringify(row(1))}).getAttribute('aria-expanded') === 'true' && document.activeElement === document.querySelector(${JSON.stringify(row(1))})`), 'a click did not open the row, or took the keyboard off it');
    await b.waitFor(`document.querySelectorAll('#lanes [data-ev][opacity="0.16"]').length > 3 && ['solo_1', '${third.id}'].every((id) => { const g = document.querySelector('#lanes [data-ev="' + id + '"]'); return !g || !g.hasAttribute('opacity'); })`, 3000).catch(() => { throw new Error('an open row did not light up its memories'); });
    expect(await where() === was && await b.ev(`document.querySelector('#popover').hidden`), 'opening a row moved the timeline or opened a card');
    await b.waitFor(`document.querySelector('.lib-card.plain')`, 4000).catch(() => { throw new Error('a wide picture that can’t load left an empty top'); });
    const card = await b.ev(`(() => { const c = document.querySelector('.lib-card'); const t = (q) => [...c.querySelectorAll(q)].map((x) => x.textContent.trim()); return { when: t('.lib-date span'), notes: t('.is-notes'), pics: c.querySelectorAll('.lib-pics button').length, plus: t('.peek-plus').join(), mems: t('.ml-mem span'), acts: t('.lib-acts button'), stars: [...c.querySelectorAll('[data-stars]')].map((x) => x.getAttribute('aria-valuenow')) }; })()`);
    expect(/^Watched 3 Jul 2004 · Age \d+$/.test(card.when[0]) && /^Also watched 24 Dec 2019 · Age \d+$/.test(card.when[1]) && card.notes.join('|') === 'Saw it with Dad.|Again, at home.' && card.pics === 4 && card.plus === '+2' && card.mems.join() === third.title && card.acts.join('|') === 'Delete|Show on timeline|Edit' && card.stars.join() === '4.5,3', `the open row shows ${JSON.stringify(card)}`);
    await shot('0-open');
    // More shows the rest of a long synopsis, Less cuts it again.
    const tall = () => b.ev(`document.querySelector('.lib-text .item-syn').clientHeight`);
    const short = await tall();
    await click('[data-lib-full="story"]');
    expect(await tall() > short && await b.ev(`document.activeElement.textContent === 'Less'`), 'More did not show the whole synopsis, or lost the keyboard');
    await click('[data-lib-full="story"]');
    expect(await tall() === short, 'Less did not cut the synopsis again');
    // A photo opens in the viewer.
    await click('.lib-pics [data-pic="1"]');
    await b.waitFor(`!document.querySelector('#lightbox').hidden`, 3000).catch(() => { throw new Error('a photo in an open row did not open'); });
    await b.key('Escape');

    // B. Stars, right in the list: one Undo step each, the keyboard stays, and they still work after an Undo.
    const stars = `#libPanel .lib-item.open .lib-hero [data-stars]`;
    const rating = async () => ((await D()).events.find((e) => e.id === 'solo_1') || {}).rating;
    await b.ev(`(document.querySelector(${JSON.stringify(stars)}).focus(), 1)`);
    await b.key('ArrowLeft');
    expect(await rating() === 4 && (await steps()).pop() === 'Rate “Paper Boats” 4 stars' && await b.ev(`document.activeElement === document.querySelector(${JSON.stringify(stars)})`), 'a star by keyboard was not saved, or the keyboard left the stars');
    await b.ev('(__allmylifeUndo.undo(), 1)');
    expect(await rating() === 4.5 && await b.ev(`document.querySelector(${JSON.stringify(stars)}).getAttribute('aria-valuenow') === '4.5'`), 'Undo did not give the stars back in the open row');
    await b.ev('(__allmylifeUndo.change((x) => { x.events[0].notes = "Test"; }, "Test"), __allmylifeUndo.undo(), 1)');
    await b.ev(`(document.querySelector(${JSON.stringify(stars)}).focus(), 1)`);
    await b.key('ArrowRight');
    expect(await rating() === 5, 'the stars stopped working after an Undo');
    await b.ev('(__allmylifeUndo.undo(), 1)');

    // C. One open at a time, and the clicked row stays under the mouse even when the one above it closes.
    await see(row(8));
    const top8 = await topOf(8);
    const room = await b.ev(`(() => { const p = document.querySelector('.lib-page').getBoundingClientRect(); return Math.round(p.bottom - ${top8}); })()`);
    await b.click(row(8));
    expect(await isOpen() === 'Deep Signal', `two rows are open, or none: ${await isOpen()}`);
    const size8 = await b.ev(`document.querySelector('.lib-item.open').offsetHeight + 44`);
    expect(Math.abs((await topOf(8)) - top8 + Math.max(0, size8 - room)) <= 2, `the clicked row jumped from ${top8} to ${await topOf(8)}`);
    await b.click(row(8));
    expect(await isOpen() === '' && !(await b.ev(`document.querySelectorAll('#lanes [data-ev][opacity="0.16"]').length`)), 'a second click did not close the row');

    // D. Edit opens the short form, for the right time you saw it; closing it gives the keyboard back to the row.
    await click(row(1));
    await click('[data-lib-own="again_1"] [data-lib-do="edit"]');
    await b.waitFor(`document.querySelector('#popover .item-form')`, 3000).catch(() => { throw new Error('Edit did not open the form'); });
    expect(await b.ev(`document.querySelector('.item-form [name="sy"]').value`) === '2019', 'Edit opened the other time you watched it');
    await b.key('Escape');
    expect(await b.ev(`document.querySelector('#popover').hidden && document.activeElement === document.querySelector(${JSON.stringify(row(1))})`), 'closing the form did not give the keyboard back to the row');
    // Show on timeline brings it into view, with no card over it.
    await click('.lib-acts [data-lib-do="show"]');
    await b.waitFor(`(() => { const g = document.querySelector('#lanes [data-ev="solo_1"]'); const w = document.querySelector('#lanesWrap').getBoundingClientRect(); const r = g && g.getBoundingClientRect(); return r && r.top >= w.top - 1 && r.top < w.bottom && r.left > w.left && r.left < w.right; })()`, 3000).catch(() => { throw new Error('Show on timeline did not bring it into view'); });
    expect(await b.ev(`document.querySelector('#popover').hidden`) && await isOpen() === 'Paper Boats', 'Show on timeline opened a card or closed the row');

    // E. Delete in the open row: the question, then all of it goes but the memory; one Undo step.
    const was0 = (await D()).events.length;
    await click('.lib-acts [data-lib-do="del"]');
    await b.click('#modal [data-yes]');
    await b.waitFor(`__allmylifeUndo.data().events.length === ${was0 - 2}`, 3000).catch(() => { throw new Error('Delete in the open row did not delete it'); });
    expect(!('titles' in (await D()).events.find((e) => e.id === third.id)) && await isOpen() === '', 'the memory still holds the deleted movie, or a row stayed open');
    await b.ev('(__allmylifeUndo.undo(), 1)');
    expect((await D()).events.length === was0, 'Undo did not bring the movie back');

    // F. The order: your stars (a heading each), A to Z, and back along your life.
    const heads = () => b.ev(`[...document.querySelectorAll('#libPanel .lib-group h3 span')].map((x) => x.textContent).join('|')`);
    const firstHeads = await heads();
    const sort = (v) => b.ev(`(() => { const s = document.querySelector('[data-lib-sort]'); s.value = '${v}'; s.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
    const names = () => b.ev(`[...document.querySelectorAll('#libPanel .lib-row b')].map((x) => x.textContent)`);
    await sort('stars');
    expect(await heads() === '4½ stars|2 stars|Not rated yet' && (await names())[0] === 'Paper Boats', `by your stars the headings read ${await heads()}`);
    await sort('title');
    expect((await names()).slice(0, 2).join('|') === 'A Very Long Way Home from the Other Side of the Mountain and Back Again|Cloud Courier' && await heads() === '', `A to Z starts ${(await names()).slice(0, 2).join('|')}`);
    await sort('life');
    expect(await heads() === firstHeads, 'the order along your life changed');

    // G. Rated while the list is in the order of your stars: the open row stays under the mouse, with the keyboard on it.
    const n1 = (await steps()).length;
    await sort('stars');
    await click(row(8));
    const at8 = await topOf(8);
    await b.ev(`(document.querySelector(${JSON.stringify(stars)}).focus(), 1)`);
    await b.key('ArrowRight');
    expect(await heads() === '4½ stars|2 stars|½ star|Not rated yet', `with a half star given the headings read ${await heads()}`);
    const went = await b.ev(`(() => { const r = document.activeElement.getBoundingClientRect(); const p = document.querySelector('.lib-page').getBoundingClientRect(); return document.activeElement.matches('[data-stars]') && r.top >= p.top && r.bottom <= p.bottom; })()`);
    expect(went, `rating moved the open row out of sight (from ${at8} to ${await topOf(8)})`);
    await b.ev('(__allmylifeUndo.undo(), 1)');
    await click(row(8));

    // H. An open row dragged onto a memory: it is let go there, though the drop draws that row again.
    await sort('life');
    await click(row(8));
    const letGo = await b.ev(`(() => {
      const r8 = document.querySelector(${JSON.stringify(row(8))});
      const el = document.querySelector('#lanes [data-ev="${hosts[0].id}"]');
      if (!el) return 'the memory is not on screen';
      const o = { bubbles: true, cancelable: true, dataTransfer: new DataTransfer(), clientX: 300, clientY: 300 };
      r8.dispatchEvent(new DragEvent('dragstart', o));
      if (!document.body.classList.contains('lib-dragging')) return 'the drag did not start';
      el.dispatchEvent(new DragEvent('dragover', o));
      el.dispatchEvent(new DragEvent('drop', o));
      r8.dispatchEvent(new DragEvent('dragend', o));
      return r8.isConnected ? 'the open row was not drawn again' : document.body.classList.contains('lib-dragging') ? 'still dragging' : 'ok';
    })()`);
    expect(letGo === 'ok' && (await D()).events.find((e) => e.id === hosts[0].id).titles.includes('t_8'), `dragging an open row onto a memory: ${letGo}`);
    await b.ev('(__allmylifeUndo.undo(), 1)');

    // I. A small window: the open row's buttons all fit in its card.
    await b.setSize(730, 700);
    await see('.lib-acts');
    const out = await b.ev(`(() => { const c = document.querySelector('.lib-card').getBoundingClientRect(); return [...document.querySelectorAll('.lib-acts .btn')].filter((x) => { const r = x.getBoundingClientRect(); return r.left < c.left || r.right > c.right; }).map((x) => x.textContent.trim()).join(); })()`);
    expect(!out, `in a 730-wide window these are cut off: ${out}`);
    await shot('0-narrow');
    await b.setSize(1400, 900);
    await click(row(8));

    // J. Show me, after adding one, opens it and lets the ticks go (Delete there would take the ticked ones).
    await click(tickOf(5));
    await b.click('#addBtn');
    await b.waitFor(`!document.querySelector('#ctxMenu').hidden`, 3000);
    await b.ev(`([...document.querySelectorAll('#ctxMenu [data-ci]')].find((x) => /Game/.test(x.textContent)).click(), 1)`);
    await b.waitFor(`document.querySelector('.item-form [data-media-q]')`, 4000);
    await b.type('zz');
    await b.waitFor(`(() => { const x = document.querySelector('.item-form [data-media-hand-open]'); return x && x.offsetParent !== null; })()`, 6000).catch(() => { throw new Error('the game form has no way to add one by hand'); });
    await b.ev(`(document.querySelector('.item-form [data-media-hand-open]').click(), document.querySelector('[data-hand-title]').value = 'Zz top up', document.querySelector('[data-hand-add]').click(), 1)`);
    await b.waitFor(`__allmylifeUndo.data().titles.some((t) => t.title === 'Zz top up')`, 4000).catch(() => { throw new Error('the game was not added by hand'); });
    await b.ev(`(document.querySelector('.item-form [data-close], .item-form [data-done], .item-form button[type="submit"]').click(), 1)`);
    await b.waitFor(`/Show me/.test(document.querySelector('#toast').textContent)`, 3000).catch(async () => { throw new Error(`after adding a game the message reads ${await b.ev(`document.querySelector('#toast').textContent`)}`); });
    await b.click('#toast button');
    expect(await isOpen() === 'Zz top up' && !(await picked()).length && await bar() === null, `Show me opened ${await isOpen()} with ${(await picked()).length} still ticked`);
    while ((await steps()).length > n1) await b.ev('(__allmylifeUndo.undo(), 1)');

    // K. The order chosen here changes nothing in Your photos, which keeps its chapters and years.
    await sort('title');
    await b.click('#menuBtn');
    await b.click('[data-act="yourphotos"]');
    await b.waitFor(`document.querySelector('.pho-grid')`, 4000);
    const ph = await b.ev(`[...document.querySelectorAll('#photosPanel h3, .pho-page h3')].map((x) => x.textContent.trim())`);
    expect(ph.length && ph.every(Boolean) && !ph.some((x) => /rated/.test(x)), `the headings in Your photos read ${JSON.stringify(ph)}`);
    await b.click('#menuBtn');
    await b.click('[data-act="library"]');
    await b.waitFor(`document.querySelector('#libPanel .lib-item')`, 3000);
    await sort('life');

    const before = await steps();

    // 1. Nothing is ticked: no bar, and Delete on a row removes nothing.
    expect(await bar() === null, 'the bar shows with nothing ticked');
    await b.ev(`(document.querySelector('#libPanel .lib-row').focus(), 1)`);
    await b.key('Delete');
    expect((await steps()).length === before.length, 'Delete on a row with nothing ticked changed the timeline');
    await see(row(7));
    await b.hover(row(7));
    await b.waitFor(`getComputedStyle(document.querySelector(${JSON.stringify(tickOf(7))})).opacity === '1'`, 2000).catch(() => { throw new Error('the tick does not show when the mouse is over a row'); });
    await shot('1-hover');

    // 2. An open row closes when the first tick goes in; then a click on a row ticks it.
    await click(row(8));
    expect(await b.ev(`document.querySelector(${JSON.stringify(row(8))}).getAttribute('aria-expanded') === 'true'`), 'a click on a row no longer opens it');
    await click(tickOf(7));
    expect((await picked()).join() === 'Tiny Orchard' && await b.ev(`document.querySelectorAll('#libPanel .lib-item.on').length === 1`), `one tick picked ${await picked()}, or the open row stayed open`);
    await click(row(8));
    expect(await bar() === '2 selected /  / Delete|Select all|Clear', `with two ticked the bar reads ${await bar()}`);
    expect(await b.ev(`document.querySelector('[data-lib-more]').hidden`), 'Add a list still shows beside the bar');
    await shot('2-picked');
    await b.key('Escape');
    expect(!(await picked()).length && await b.ev(`!document.querySelector('#libPanel').hidden && document.querySelector('[data-lib-bar]').hidden`), 'Esc did not clear the ticks first, or closed the panel');

    // 3. Ctrl + click ticks; Shift + click ticks everything in between.
    const order = await b.ev(`[...document.querySelectorAll('#libPanel .lib-row b')].map((x) => x.textContent)`);
    const at = (n) => `#libPanel [data-lib-item="${'t:t_' + TITLES.findIndex((t) => t[1] === order[n])}"]`;
    const undated = order.indexOf('Cloud Courier');
    await clickWith(at(undated), 'ctrlKey');
    await clickWith(at(undated + 3), 'shiftKey');
    expect((await picked()).join('|') === order.slice(undated, undated + 4).join('|'), `Shift + click ticked ${await picked()}`);
    await b.click('[data-lib-act="clear"]');
    expect(!(await picked()).length, 'Clear left ticks');

    // 4. Games only: Select all ticks what is listed; the rest is counted as not shown from another kind.
    await b.click('[data-lib-kind="game"]');
    await click(tickOf(7));
    await b.click('[data-lib-act="all"]');
    expect(await bar() === '5 selected /  / Delete|Clear', `Select all on Games reads ${await bar()}`);
    await find('moss');
    expect(await bar() === '5 selected / 4 not shown / Delete|Clear', `with a search on, the bar reads ${await bar()}`);
    await shot('3-not-shown');
    await find('');

    // 5. All on their own: gone at once, in one Undo step; Undo brings everything back.
    const n0 = (await D()).events.length;
    await b.click('[data-lib-act="del"]');
    let now = await D();
    expect(await b.ev(`document.querySelector('#modal').hidden`) && now.events.length === n0 - 5 && !now.titles.some((t) => t.kind === 'game'), 'the five games were not deleted at once');
    expect((await steps()).slice(before.length).join() === 'Delete 5 games', `deleting games made the steps ${(await steps()).slice(before.length)}`);
    expect(await b.ev(`document.querySelector('#toast span').textContent`) === 'Deleted 5 games' && await bar() === null, 'the message or the bar is wrong after deleting');
    await shot('4-deleted');
    await b.click('#toast button');
    now = await D();
    expect(now.events.length === n0 && now.titles.filter((t) => t.kind === 'game').length === 5, 'Undo did not bring the games back');
    await b.click('[data-lib-kind="all"]');

    // 6. Some are in memories: asked first. Cancel keeps everything; yes takes them out and keeps the memories.
    for (const i of [0, 5, 6]) await click(tickOf(i));
    await b.key('Delete');
    const q = () => b.ev(`document.querySelector('#modal').hidden ? null : [...document.querySelectorAll('#modal h2, #modal p')].map((x) => x.textContent).join(' ')`);
    expect(await q() === 'Delete 3 movies? 2 of them are also in 2 memories. Those memories stay, without them.', `the question reads: ${await q()}`);
    await shot('5-question');
    await b.click('#modal [data-no]');
    expect((await picked()).length === 3 && (await D()).events.length === n0, 'Cancel lost the ticks or deleted something');
    await b.click('[data-lib-act="del"]');
    await b.click('#modal [data-yes]');
    await b.waitFor(`__allmylifeUndo.data().events.length === ${n0 - 3}`, 3000).catch(() => { throw new Error('the three movies were not deleted'); });
    now = await D();
    const h = hosts.map((x) => now.events.find((e) => e.id === x.id));
    expect(h[0] && h[1] && h[0].titles.join() === 't_13' && h[0].songs.join() === 's_0' && !('titles' in h[1]), `the memories now hold ${JSON.stringify(h.map((e) => e && [e.titles, e.songs]))}`);
    expect(!now.titles.some((t) => ['t_0', 't_5', 't_6'].includes(t.id)), 'a deleted movie kept its record');

    // 7. One movie that is only in a memory, and a song: the words for one.
    await click(tickOf(13));
    await b.click('[data-lib-act="del"]');
    const name = hosts[0].title.length > 40 ? `${hosts[0].title.slice(0, 39)}…` : hosts[0].title;
    expect(await q() === `Delete “Only in a memory”? It’s also in your memory “${name}”. The memory stays, without it.`, `the question for one reads: ${await q()}`);
    await b.click('#modal [data-no]');
    await click('#libPanel .lib-item:has([data-lib-item="s:s_0"]) [data-lib-tick]');
    await b.click('[data-lib-act="del"]');
    expect(/^Delete 2 items\? They’re also in your memory “.*”\. The memory stays, without them\.$/.test(await q()), `the question for a movie and a song reads: ${await q()}`);
    await b.click('#modal [data-no]');

    // 8. Everything: the empty library says where to start; Undo, twice, gives back the first timeline.
    await b.click('[data-lib-act="all"]');
    if (shots) {
      await b.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
      await b.hover({ x: 400, y: 500 });
      await shot('6-dark');
      await b.setSize(1000, 640);
      await shot('7-small-dark');
      await b.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
      await find('tram');
      await shot('8-small');
      await find('');
      await b.setSize(1400, 900);
    }
    await b.click('[data-lib-act="del"]');
    await b.click('#modal [data-yes]');
    await b.waitFor(`document.querySelector('#libPanel .lib-empty')`, 3000).catch(() => { throw new Error('deleting everything did not empty the library'); });
    now = await D();
    expect(await bar() === null && !now.events.some((e) => e.solo) && hosts.every((x) => now.events.some((e) => e.id === x.id)), 'deleting everything left the bar, an item, or removed a memory');
    await shot('9-empty');
    await b.ev('(__allmylifeUndo.undo(), __allmylifeUndo.undo(), 1)');
    now = await D();
    expect(now.events.length === n0 && now.titles.length === 14 && now.events.find((e) => e.id === hosts[0].id).titles.join() === 't_0,t_13', 'Undo did not give everything back');

    // 9. Memories picked on the timeline stay when the Delete key deletes a ticked item; a redraw keeps the keyboard on its row.
    const two = now.events.filter((e) => e.start && !e.solo && !hosts.some((x) => x.id === e.id)).slice(0, 2).map((e) => e.id);
    await b.ev(`(__allmylifeOnThisDay.multi(${JSON.stringify(two)}), 1)`);
    await click(tickOf(7));
    await b.ev(`(__allmylifeUndo.change((x) => { x.titles.find((t) => t.id === 't_8').year = '2021'; }, 'Test'), 1)`);
    expect(await b.ev(`document.activeElement === document.querySelector(${JSON.stringify(tickOf(7))})`), 'a redraw of the list took the keyboard off its tick');
    const had = (await steps()).length;
    // Esc on the bar's own button takes the ticks and that button away: Delete must still not reach the timeline.
    await b.ev(`(document.querySelector('[data-lib-act="clear"]').focus(), 1)`);
    await b.key('Escape');
    expect(await bar() === null && await b.ev(`document.querySelector('#libPanel').contains(document.activeElement)`), 'Esc on Clear left the ticks, or took the keyboard out of the panel');
    await b.key('Delete');
    expect((await steps()).length === had, 'Delete after Esc on the bar deleted the memories picked on the timeline');
    await click(tickOf(7));
    await b.key('Delete');
    now = await D();
    expect(!now.events.some((e) => e.id === 'solo_7') && two.every((id) => now.events.some((e) => e.id === id)) && (await steps()).length === had + 1, 'Delete on a ticked item also deleted the memories picked on the timeline');
    await click(row(8));
    for (const at of [row(8), '#libPanel .lib-item.open [data-stars]', '.lib-acts [data-lib-do="show"]']) {
      await b.ev(`(document.querySelector(${JSON.stringify(at)}).focus(), 1)`);
      await b.key('Delete');
    }
    expect((await steps()).length === had + 1 && two.every((id) => now.events.some((e) => e.id === id)), 'Delete inside an open row deleted something');
    await b.ev(`(__allmylifeUndo.undo(), __allmylifeOnThisDay.multi([]), 1)`);

    // 10. Closing the panel lets the ticks go.
    await click(tickOf(7));
    await b.click('[data-lib-close]');
    await b.click('#menuBtn');
    await b.click('[data-act="library"]');
    await b.waitFor(`document.querySelector('#libPanel .lib-item')`, 3000);
    expect(!(await picked()).length && await bar() === null, 'ticks were still there after closing Your library');
    expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ')}`);
  } finally {
    await b.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

module.exports = { check };
if (require.main === module) {
  const args = process.argv.slice(2);
  const shots = args.includes('--shots') ? path.resolve(args[args.indexOf('--shots') + 1]) : null;
  check({ shots }).then(() => console.log('library: ok'), (e) => { console.error(`library: ${e.message}`); process.exit(1); });
}
