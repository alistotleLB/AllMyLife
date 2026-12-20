#!/usr/bin/env node
/*
 * Deleting several items at once from Your library: ticking rows (the tick, a click while some are ticked,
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
  return { d, hosts };
}

async function check({ shots = null } = {}) {
  const browser = require('./browser.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-test-library-'));
  const { d, hosts } = timeline();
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

    // 2. A lit row lets go when the first tick goes in; then a click on a row ticks it.
    await click(row(8));
    expect(await b.ev(`document.querySelector(${JSON.stringify(row(8))}).getAttribute('aria-pressed') === 'true'`), 'a click on a row no longer lights it up');
    await click(tickOf(7));
    expect((await picked()).join() === 'Tiny Orchard' && await b.ev(`document.querySelectorAll('#libPanel .lib-item.on').length === 1`), `one tick picked ${await picked()}, or the lit row stayed lit`);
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
    await b.key('Delete');
    now = await D();
    expect(!now.events.some((e) => e.id === 'solo_7') && two.every((id) => now.events.some((e) => e.id === id)) && (await steps()).length === had + 1, 'Delete on a ticked item also deleted the memories picked on the timeline');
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
