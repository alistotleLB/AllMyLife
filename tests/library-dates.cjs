#!/usr/bin/env node
/*
 * Entertainment Library, "Put on timeline" for the ticked titles: Today, Release date (each on its own; asked for when
 * only the year is known, with a Stop), Another date; what is there already, songs and titles with a status stay as they
 * are and are counted; one Undo step; changes made while the dates are asked for; and very many at once. Never goes online.
 *
 *   npm test -- --only libdates            (--shots <dir>: pictures too, light, dark, 700 and 390 wide)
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
const T = [ // id, kind, title, facts, start, more on its memory
  ['a', 'movie', 'Paper Boats', { released: '2003-06-13', year: '2003' }, ''],
  ['b', 'game', 'فيلم العائلة 🎮', { released: '2017-03-03', year: '2017' }, ''],
  ['c', 'series', 'Harbour Street', { year: '2011', ids: { tmdb: 11 } }, ''],
  ['d', 'movie', 'Only a year', { year: '2008' }, ''],
  ['e', 'movie', 'Nothing known', {}, ''],
  ['f', 'movie', 'There already', { released: '1999-01-01', year: '1999' }, '2005-05-05'],
  ['g', 'game', 'Not started', { released: '2020-02-02', year: '2020' }, '', { status: 'unplayed' }],
];
function timeline(many = 0) {
  const d = JSON.parse(fs.readFileSync(path.join(ROOT, 'demo/demo-timeline.json'), 'utf8'));
  d.settings = { ...d.settings, tourDone: true, seenVersion: VERSION };
  const layer = d.layers.find((l) => !l.places && !l.country);
  d.titles = [];
  d.songs = [{ id: 's', title: 'Slow River', artist: 'The Paper Lanterns', album: '', year: '2006', ids: {}, byHand: true }];
  d.events.push({ id: 'e_s', title: 'Slow River', start: '', layerId: layer.id, solo: true, songs: ['s'] });
  const add = ([id, kind, title, facts, start, more]) => {
    d.titles.push({ id, kind, title, ids: {}, byHand: true, ...facts });
    d.events.push({ id: `e_${id}`, title, start, layerId: layer.id, solo: true, titles: [id], ...more });
  };
  if (many) for (let i = 0; i < many; i++) add([`m${i}`, 'movie', `Movie ${i}`, { released: `${1950 + (i % 70)}-0${1 + (i % 9)}-11` }, '']);
  else T.forEach(add);
  return d;
}
async function withLibrary(life, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-test-libdates-'));
  fs.writeFileSync(path.join(dir, 'allmylife.json'), JSON.stringify(life));
  const b = await require('./browser.cjs').open({ dataDir: dir, width: 1400, height: 900 });
  try {
    await b.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }, { name: 'prefers-color-scheme', value: 'light' }] });
    await b.waitFor(`window.__allmylifeUndo && document.querySelectorAll('#lanes [data-ev]').length > 5`, 15000);
    await b.click('#libraryBtn');
    await b.waitFor(`document.querySelector('#libPanel .lib-item')`, 8000);
    const h = {
      evs: async (ids) => (await b.ev(`(() => { const d = __allmylifeUndo.data(); return ${JSON.stringify(ids)}.map((i) => { const e = d.events.find((x) => x.id === 'e_' + i); const l = e && d.layers.find((x) => x.id === e.layerId); return e ? [e.start || '', e.released || '', l && l.holds || ''].join('/') : 'gone'; }); })()`)),
      tick: (ids) => b.ev(`(() => { for (const i of ${JSON.stringify(ids)}) document.querySelector('#libPanel .lib-item:has([data-lib-item="' + (i === 's' ? 's:s' : 't:' + i) + '"]) [data-lib-tick]').click(); return 1; })()`),
      open: async () => {
        expect(await b.ev(`!!document.querySelector('[data-lib-act="dates"]')`), 'the bar over ticked titles has no Put on timeline');
        await b.click('[data-lib-act="dates"]');
        await b.waitFor(`document.querySelector('.ctx-menu:not([hidden]) [data-ctx^="lib-"]')`, 2000).catch(() => { throw new Error('Put on timeline opened no choices'); });
        return b.ev(`[...document.querySelectorAll('[data-ctx^="lib-"]')].map((x) => x.textContent + (x.disabled ? ' (off)' : '')).join(' | ')`);
      },
      choose: (k) => b.click(`[data-ctx="lib-${k}"]`),
      said: () => b.ev(`document.querySelector('#toast').hidden ? '' : document.querySelector('#toast span').textContent`),
      ticked: () => b.ev(`document.querySelectorAll('#libPanel .lib-item.on').length`),
      steps: () => b.ev('__allmylifeUndo.labels().length'),
      undo: () => b.ev('(__allmylifeUndo.undo(), 1)'),
    };
    await fn(b, h);
    expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ')}`);
  } finally {
    await b.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
async function check({ shots = null } = {}) {
  await withLibrary(timeline(), async (b, h) => {
    const shot = async (n) => { if (shots) await b.shot(path.join(shots, `libdates-${n}.png`)); };
    const today = await b.ev(`(() => { const n = new Date(); return [n.getFullYear(), String(n.getMonth() + 1).padStart(2, '0'), String(n.getDate()).padStart(2, '0')].join('-'); })()`);
    const all = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 's'];
    const before = (await h.evs(all)).join();
    const n0 = await h.steps();
    // The dates asked for: answered by the check itself, never online.
    await b.ev(`(window.asked = [], window.hold = null, LLTitles.details = async (kind, id) => { asked.push(kind + id); if (window.hold) await window.hold; return { released: '2011-09-20' }; }, 1)`);

    // 1. Today: one title and several; the one that is there stays; one Undo step.
    await h.tick(['a']);
    let has = await h.open();
    expect(has === 'Today | Release date | Another date…', `the choices read ${has}`);
    await shot('1-menu');
    await h.choose('today');
    expect((await h.evs(['a']))[0] === `${today}//movie`, `Today gave ${await h.evs(['a'])}`);
    expect(/^Put “Paper Boats” on your timeline/.test(await h.said()), `the message reads ${await h.said()}`);
    await h.undo();
    await h.tick(['a', 'b', 'f', 's', 'g']);
    await h.open();
    await h.choose('today');
    expect((await h.evs(['a', 'b', 'f', 's', 'g'])).join() === [`${today}//movie`, `${today}//game`, '2005-05-05//', `${today}//song`, `${today}//game`].join(), `Today for five gave ${await h.evs(['a', 'b', 'f', 's', 'g'])}`);
    expect(/^Put 4 titles on your timeline, .+\. 1 was there already\.$/.test(await h.said()), `the message reads ${await h.said()}`);
    expect(await h.steps() === n0 + 1 && !(await h.ticked()), 'Today for five made more than one Undo step, or left ticks');
    await shot('2-done');
    await b.click('#toast button');
    expect((await h.evs(all)).join() === before, 'Undo did not take all of it back');

    // 2. Release date: each on its own, asked for where only the year is known.
    await h.tick(all);
    await h.open();
    await h.choose('release');
    await b.waitFor(`!document.querySelector('#toast').hidden && /timeline/.test(document.querySelector('#toast span').textContent)`, 4000);
    expect((await h.evs(all)).join() === ['2003-06-13/2003-06-13/movie', '2017-03-03/2017-03-03/game', '2011-09-20/2011-09-20/series', '2008/2008/movie', '//', '2005-05-05//', '//', '//'].join(), `Release date gave ${(await h.evs(all)).join()}`);
    expect(await h.said() === 'Put 4 titles on your timeline, on their release dates. 1 was there already. 2 have no release date. 1 has a status, so give it its own date.', `the message reads ${await h.said()}`);
    expect(await b.ev(`asked.join() === 'series11' && __allmylifeUndo.data().titles.find((t) => t.id === 'c').released === '2011-09-20'`), 'the missing date was not asked for once, or not kept');
    expect(await h.steps() === n0 + 1 && await h.ticked() === 3, 'Release date made more than one Undo step, or the three without one are not ticked still');
    await b.click('[data-lib-act="clear"]');
    await h.undo();
    expect((await h.evs(all)).join() === before, 'Undo did not take the release dates back');

    // 3. While dates are asked for: Stop keeps everything as it was; a title dated or deleted meanwhile is left alone.
    const slow = () => b.ev(`(window.hold = new Promise((r) => { window.go = r; }), 1)`);
    await slow();
    await h.tick(['a', 'c']);
    await h.open();
    await h.choose('release');
    await b.waitFor(`document.querySelector('[data-lib-act="undate"]')`, 2000).catch(() => { throw new Error('nothing says that release dates are being looked up'); });
    await shot('3-asking');
    await b.click('[data-lib-act="undate"]');
    await b.ev('(go(), 1)');
    await b.ev('new Promise((r) => setTimeout(r, 300))');
    expect((await h.evs(all)).join() === before && await h.ticked() === 2, 'Stop still put titles on the timeline, or lost the ticks');
    await slow();
    await h.open();
    await h.choose('release');
    await b.ev(`(__allmylifeUndo.change((x) => { x.events.find((e) => e.id === 'e_c').start = '2012'; x.events = x.events.filter((e) => e.id !== 'e_a'); }, 'Test'), go(), 1)`);
    await b.waitFor(`!document.querySelector('[data-lib-act="undate"]')`, 3000);
    expect((await h.evs(['a', 'c'])).join() === 'gone,2012//', `a title changed meanwhile became ${await h.evs(['a', 'c'])}`);
    await h.undo();
    await b.ev('(window.hold = null, 1)');
    expect((await h.evs(all)).join() === before, 'the timeline is not as before');

    // 4. Another date: one for all, the year is enough; nothing without a year; a wrong year is said.
    await b.key('Escape');
    if (await h.ticked()) await b.click('[data-lib-act="clear"]');
    await h.tick(['a', 'b', 'e']);
    await h.open();
    await h.choose('other');
    await b.waitFor(`document.querySelector('#modal:not([hidden]) [name="wy"]')`, 2000).catch(() => { throw new Error('Another date asked for no date'); });
    expect(await b.ev(`document.activeElement.name`) === 'wy', 'the keyboard is not in the year');
    await shot('4-other');
    const err = () => b.ev(`(() => { const x = document.querySelector('#modal .form-err'); return x.hidden ? '' : x.textContent; })()`);
    await b.click('#modal [data-yes]');
    expect(/year/i.test(await err()), `an empty date says ${await err()}`);
    await b.ev(`(document.querySelector('[name="wy"]').value = '99', 1)`);
    await b.click('#modal [data-yes]');
    expect(/between 1800/.test(await err()) && (await h.evs(all)).join() === before, `the year 99 says ${await err()}`);
    await b.ev(`(() => { const y = document.querySelector('[name="wy"]'); y.value = '1994'; const m = document.querySelector('[name="wm"]'); m.value = '7'; m.dispatchEvent(new Event('change', { bubbles: true })); y.focus(); return 1; })()`);
    for (const type of ['keyDown', 'keyUp']) await b.cdp('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...(type === 'keyDown' ? { text: '\r' } : {}) });
    expect((await h.evs(['a', 'b', 'e'])).join() === '1994-07//movie,1994-07//game,1994-07//movie', `Another date gave ${await h.evs(['a', 'b', 'e'])}`);
    expect(await h.steps() === n0 + 1 && /^Put 3 titles on your timeline, Jul 1994\.$/.test(await h.said()), `the message reads ${await h.said()}`);
    await h.undo();

    // 5. Only what is there already: said, nothing changed. Only songs, or nothing with a release date: no such choice.
    await h.tick(['f']);
    await b.click('[data-lib-act="dates"]');
    await b.hover('#toast'); // (the browser still held the mouse to be on the message since its Undo was clicked: on it and off again)
    await b.hover({ x: 700, y: 330 });
    // (it waits its turn behind the message of the Undo just before)
    await b.waitFor(`/already on your timeline/.test(document.querySelector('#toast span').textContent)`, 9000).catch(() => {});
    expect(/already on your timeline/.test(await h.said()) && await h.steps() === n0, `for one that is there it says ${await h.said()}`);
    await h.tick(['f', 's']);
    has = await h.open();
    expect(has === 'Today | Another date…', `a song offers ${has}`);
    await b.key('Escape');
    await h.tick(['s', 'e']);
    has = await h.open();
    expect(has === 'Today | Release date (off) | Another date…', 'a title without any release date still offers it');
    await b.key('Escape');
    if (shots) {
      await h.tick(['a', 'b']);
      await b.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
      await h.open();
      await h.choose('other');
      await shot('5-dark');
      await b.key('Escape');
      await b.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
      for (const w of [700, 390]) {
        await b.setSize(w, 700);
        await h.open();
        await shot(`6-${w}`);
        expect(await b.ev(`(() => { const x = document.querySelector('.pw-acts'); return x.scrollWidth <= x.clientWidth; })()`), `at ${w} wide a button of the bar is cut off`);
        await h.choose('other');
        await shot(`7-${w}-other`);
        await b.key('Escape');
      }
    }
  });
  // 6. Very many at once, in one step.
  await withLibrary(timeline(3000), async (b, h) => {
    await b.click('[data-lib-act="all"]');
    await h.open();
    const t = Date.now();
    await h.choose('release');
    await b.waitFor(`/^Put 3,000 titles/.test(document.querySelector('#toast span')?.textContent || '')`, 20000).catch(() => { throw new Error('3,000 titles were not put on the timeline'); });
    expect(Date.now() - t < 15000, `3,000 titles took ${Date.now() - t} ms`);
    expect((await h.evs(['m0', 'm2999'])).join() === '1950-01-11/1950-01-11/movie,2009-03-11/2009-03-11/movie', `the first and last are ${await h.evs(['m0', 'm2999'])}`);
    await h.undo();
    expect((await h.evs(['m0', 'm2999'])).join() === '//,//', 'Undo left some of 3,000 on the timeline');
  });
}
module.exports = { check };
if (require.main === module) {
  const i = process.argv.indexOf('--shots');
  check({ shots: i > 0 ? process.argv[i + 1] : null }).then(() => console.log('passed'), (e) => { console.error(e.message); process.exit(1); });
}
