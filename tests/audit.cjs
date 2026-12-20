/*
 * What the audit of 20 December 2026 found and 2.13.0 fixed, so it stays fixed: the search finds titles that are in
 * Your library only; "Put it on your timeline…" saves nothing until a choice is made, and uses a layer of your own
 * called Movies; what is lit up comes into view; Delete never leaves Your photos; a wrong year in Settings loses
 * nothing else; the photo viewer keeps the keyboard; and the ⋯ button stays inside a small window.
 *
 *   npm test -- --only audit
 */
'use strict';
const { sleep } = require('./browser.cjs');
function expect(cond, msg) {
  if (!cond) throw new Error(msg);
}

const JPG = '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';

async function check({ withDemo }) {
  await withDemo('audit', async (b, dir) => {
    const fs = require('fs');
    const path = require('path');
    fs.mkdirSync(path.join(dir, 'photos'), { recursive: true });
    for (const f of ['auditpic1', 'auditpic2']) for (const x of ['.jpg', '.thumb.jpg']) fs.writeFileSync(path.join(dir, 'photos', f + x), Buffer.from(JPG, 'base64'));
    const data = () => b.ev('__allmylifeUndo.data()');
    const text = (sel) => b.ev(`(document.querySelector(${JSON.stringify(sel)}) || {}).textContent || ''`);
    const there = (sel) => b.ev(`!!document.querySelector(${JSON.stringify(sel)})`);
    const search = async (q) => {
      await b.ev(`(() => { const s = document.querySelector('#search'); s.focus(); s.select(); return 1; })()`);
      await b.type(q);
      await sleep(250);
    };

    // 1. The search finds a movie that has no date, under its own heading, and Enter opens it in Your library.
    await search('Paper Boats');
    expect(/In your library/.test(await text('#searchResults')) && (await there('#searchResults [data-lib-go]')), `the search for a movie without a date shows “${await text('#searchResults')}”`);
    expect(/Found in Your library, not on the timeline/.test(await text('#filterBar')), `the bar reads “${await text('#filterBar')}”`);
    await b.key('Enter');
    await b.waitFor(`document.querySelector('#libPanel .lib-item.open, .lib-panel .lib-item.open')`, 3000).catch(() => { throw new Error('Enter did not open the movie in Your library'); });
    expect(/Paper Boats/.test(await text('.lib-item.open')) && (await b.ev(`document.querySelector('#search').value`)) === '', 'another row opened, or the search stayed');
    expect(await b.ev(`document.querySelectorAll('#lanes [data-ev][opacity]').length === 0`), 'opening a title without a date faded the timeline');

    // 2. Its date: nothing is saved until a choice is made; then it goes on your own Movies layer, not a second one.
    const start = async () => (await data()).events.find((e) => e.id === 'solo_pb').start;
    await b.click('[data-lib-do="when"]');
    expect((await start()) === '' && (await b.ev(`[...document.querySelectorAll('[role=menuitem]')].map((x) => x.textContent).join('|')`)).includes('The day it came out, 3 Jul 2004'), 'the choices for its date are missing, or it was dated at once');
    await b.ev(`[...document.querySelectorAll('[role=menuitem]')].find((x) => /The day it came out/.test(x.textContent)).click()`);
    await sleep(250);
    const d = await data();
    const movies = d.layers.filter((l) => l.name.toLowerCase() === 'movies');
    const placed = d.events.find((e) => e.id === 'solo_pb');
    expect(placed.start === '2004-07-03' && placed.layerId === 'mine' && movies.length === 1, `it went to ${placed.start} on ${placed.layerId}, with ${movies.length} layers called Movies`);

    // 3. Select, in the library's foot, starts ticking; Cancel ends it.
    await b.click('[data-lib-act="pick"]');
    await b.click('.lib-item .lib-row');
    expect(/1 selected/.test(await text('[data-lib-bar]')), `after Select a click on a row gives “${await text('[data-lib-bar]')}”`);
    await b.click('[data-lib-act="clear"]');
    expect(await b.ev(`document.querySelector('[data-lib-bar]').hidden`), 'Clear left the bar of the ticked rows');
    await b.click('[data-lib-close]');

    // 4. A tag whose memory is far down the layers comes into view.
    await b.ev(`document.querySelector('#lanesWrap').scrollTop = 0`);
    await b.click('#tagsBtn');
    await b.ev(`[...document.querySelectorAll('#popover .lens-pop button')].find((x) => /faraway/.test(x.textContent)).click()`);
    await sleep(900);
    const seen = await b.ev(`(() => { const m = document.querySelector('#lanes [data-ev="last"] .shape'); if (!m) return 'not drawn'; const r = m.getBoundingClientRect(); const w = document.querySelector('#lanesWrap').getBoundingClientRect(); return r.top >= w.top - 1 && r.bottom <= w.bottom + 1 ? 'seen' : 'out of view'; })()`);
    expect(seen === 'seen', `the only memory with the tag is ${seen}`);

    // 5. One selection at a time, and Delete after Clear in Your photos leaves the timeline alone.
    await b.ev(`document.querySelector('#filterBar [data-fb="clear"]').click()`);
    await b.ev(`document.querySelector('#lanesWrap').scrollTop = 0`);
    await sleep(200);
    const n = (await data()).events.length;
    const marks = await b.ev(`[...document.querySelectorAll('#lanes [data-ev] .shape')].map((m) => m.getBoundingClientRect()).filter((r) => r.top > 150 && r.bottom < 700 && r.left > 200 && r.right < 800).slice(0, 2).map((r) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 }))`);
    for (const m of marks) {
      for (const type of ['mousePressed', 'mouseReleased']) await b.cdp('Input.dispatchMouseEvent', { type, x: m.x, y: m.y, button: 'left', clickCount: 1, modifiers: 8 });
      await sleep(120);
    }
    expect(await b.ev(`!document.querySelector('#selBar, .sel-bar').hidden`), 'Shift + click did not pick memories');
    await b.click('#photosBtn');
    await sleep(500);
    await b.click('#phoPanel [data-pho-tick]');
    expect(await b.ev(`document.querySelector('#selBar, .sel-bar').hidden`), 'the memories picked on the timeline stayed picked beside the photos');
    await b.click('[data-pho-act="clear"]');
    await b.key('Delete');
    await b.key('Escape');
    expect((await data()).events.length === n, `Delete in Your photos took ${n - (await data()).events.length} memories off the timeline`);

    // 6. The photo viewer: a dialog that keeps the keyboard, and gives it back.
    await b.ev(`(() => { const p = document.querySelector('#phoPanel'); if (!p || p.hidden) document.querySelector('#photosBtn').click(); return 1; })()`);
    await sleep(500);
    await b.click('#phoPanel .pho-open');
    await b.waitFor(`!document.querySelector('#lightbox').hidden`, 3000);
    for (let i = 0; i < 6; i++) await b.key('Tab');
    expect(await b.ev(`document.querySelector('#lightbox').contains(document.activeElement) && document.querySelector('#lightbox').getAttribute('aria-modal') === 'true'`), 'Tab left the photo viewer for the app behind it');
    await b.key('Escape');
    expect(await b.ev(`document.querySelector('#lightbox').hidden && document.querySelector('#phoPanel').contains(document.activeElement)`), 'closing the viewer did not give the keyboard back to the photo');
    await b.ev(`document.querySelector('[data-pho-close]').click()`);

    // 7. Settings: a start year in the future is refused, and the name changed beside it is still saved.
    const was = (await data()).settings;
    await b.click('#menuBtn');
    await b.click('#menu [data-act="settings"]');
    await b.ev(`(() => { const set = (n, v) => { const i = document.querySelector('#modalCard [name="' + n + '"]'); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); }; set('startYear', '${new Date().getFullYear() + 4}'); set('name', 'Maya O.'); return 1; })()`);
    await sleep(700);
    expect(/can’t start after/.test(await text('#modalCard')), 'a start year in the future was not refused');
    await b.key('Escape');
    await sleep(300);
    const now = (await data()).settings;
    expect(now.name === 'Maya O.' && now.startYear === was.startYear, `after Esc the name is “${now.name}” and the start year ${now.startYear}`);
    expect(await b.ev(`document.querySelectorAll('#lanes [data-ev]').length > 5`), 'the timeline is empty');

    // 8. A small window: every button of the top bar is inside it.
    for (const w of [1100, 1000, 900, 800, 640]) {
      await b.setSize(w, 640);
      await sleep(250);
      const right = await b.ev(`Math.max(...[...document.querySelectorAll('.topbar button')].filter((x) => x.offsetParent).map((x) => x.getBoundingClientRect().right))`);
      expect(right <= w, `in a window ${w} wide a button of the top bar ends at ${Math.round(right)}`);
    }
  }, {
    tweak: (d) => {
      d.layers.push({ id: 'mine', name: 'movies', color: '#c0563f', kind: 'moment' });
      d.titles = [{ id: 'pb', kind: 'movie', title: 'Paper Boats', year: '2004', released: '2004-07-03', ids: { tmdb: '9001' } }];
      d.events.push({ id: 'solo_pb', title: 'Paper Boats', start: '', layerId: 'mine', solo: true, titles: ['pb'] });
      d.events.push({ id: 'last', title: 'The very last row', start: '2020-05-01', layerId: 'mine', tags: ['faraway'] });
      const pic = (id) => ({ id, file: `${id}.jpg`, thumb: `${id}.thumb.jpg`, w: 1, h: 1 });
      const at = d.events.filter((e) => e.start && !(e.photos || []).length).slice(0, 2);
      at.forEach((e, i) => { e.photos = [pic(`auditpic${i + 1}`)]; });
    },
  });
}

// What Codex's review of those fixes found: the same steps again, each as a person would do it.
async function review({ withDemo }) {
  await withDemo('audit2', async (b) => {
    const data = () => b.ev('__allmylifeUndo.data()');
    const text = (sel) => b.ev(`(document.querySelector(${JSON.stringify(sel)}) || {}).textContent || ''`);
    const item = (re) => b.ev(`(() => { const x = [...document.querySelectorAll('[role=menuitem], #ctxMenu [data-ci]')].find((y) => ${re}.test(y.textContent)); if (!x) return 0; const r = x.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    const openRow = async (name) => {
      await b.ev(`(() => { const q = document.querySelector('[data-lib-q]'); q.value = ''; q.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
      await sleep(250);
      await b.ev(`[...document.querySelectorAll('.lib-item .lib-row')].find((r) => r.querySelector('b').textContent === ${JSON.stringify(name)}).click()`);
      await sleep(250);
    };

    // 1. Two memories picked, a library row put on Today with the mouse, then Delete: the two are still there.
    const marks = await b.ev(`[...document.querySelectorAll('#lanes [data-ev] .shape')].map((m) => m.getBoundingClientRect()).filter((r) => r.top > 150 && r.bottom < 700 && r.left > 200 && r.right < 800).slice(0, 2).map((r) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 }))`);
    for (const m of marks) {
      for (const type of ['mousePressed', 'mouseReleased']) await b.cdp('Input.dispatchMouseEvent', { type, x: m.x, y: m.y, button: 'left', clickCount: 1, modifiers: 8 });
      await sleep(120);
    }
    // The day there and the day in Greenwich differ in one of these two places at any hour.
    await b.cdp('Emulation.setTimezoneOverride', { timezoneId: new Date().getUTCHours() >= 11 ? 'Pacific/Kiritimati' : 'Pacific/Pago_Pago' });
    const n = (await data()).events.length;
    await b.click('#libraryBtn');
    await sleep(400);
    await openRow('Paper Boats');
    await b.click('[data-lib-do="when"]');
    await b.click(await item('/^Today/'));
    await b.key('Delete');
    await sleep(150);
    expect((await data()).events.length === n, 'Delete after putting a title on the timeline took memories off it');
    const local = await b.ev(`(() => { const t = new Date(); return [t.getFullYear(), String(t.getMonth() + 1).padStart(2, '0'), String(t.getDate()).padStart(2, '0')].join('-'); })()`);
    const put = (await data()).events.find((e) => e.id === 'solo_pb');
    expect(put.start === local, `Today put it on ${put.start}, and today is ${local}`);
    expect(await b.ev(`document.querySelector('#libPanel').contains(document.activeElement)`), 'the keyboard left the library after the menu');

    // 2. Its date taken away again (Undo) with its row open: nothing stays faded.
    await openRow('Saffron');
    await b.click('[data-lib-do="edit"], .lib-item.open [data-lib-edit]:not([data-lib-do="when"])');
    await b.waitFor(`!document.querySelector('#popover').hidden && document.querySelector('#popover [data-clear-date]')`, 3000);
    await b.click('#popover [data-clear-date]');
    await sleep(500);
    await b.key('Escape');
    await sleep(400);
    expect((await data()).events.find((e) => e.id === 'solo_sf').start === '', 'the date was not taken away');
    const faded = await b.ev(`(() => { const all = [...document.querySelectorAll('#lanes [data-ev]')]; return [all.length, all.filter((x) => Number(getComputedStyle(x).opacity) < 0.9).length]; })()`);
    expect(faded[0] > 5 && faded[1] === 0, `with the date gone, ${faded[1]} of ${faded[0]} memories stay faded`);

    // 3. Select while the find box hides everything.
    await b.ev(`(() => { const q = document.querySelector('[data-lib-q]'); q.value = 'zzzz'; q.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    await sleep(250);
    await b.click('[data-lib-act="pick"]');
    expect(await b.ev(`document.activeElement.dataset.libAct === 'clear'`), 'Select with nothing found left the keyboard nowhere');
    await b.click('[data-lib-act="clear"]');

    // 4. A title in the library and inside a memory is found by the note of its own entry.
    await b.click('[data-lib-close]');
    await b.ev(`(() => { const s = document.querySelector('#search'); s.focus(); s.select(); return 1; })()`);
    await b.type('quincequartz');
    await sleep(300);
    expect(/Found in Your library/.test(await text('#filterBar')) && (await b.ev(`document.querySelectorAll('#searchResults [data-lib-go]').length`)) === 1, `the bar says “${await text('#filterBar')}” and the results “${await text('#searchResults')}”`);
    await b.key('Escape');
    await b.key('Escape');

    // 5. Deleting the layer where undated titles wait, seen nowhere on it, leaves them in Your library.
    const first = (await data()).layers.find((l) => l.id === 'wait');
    const solo = async () => (await data()).events.filter((e) => e.solo && !e.start).length;
    const before = await solo();
    const onIt = (await data()).events.filter((e) => e.layerId === 'wait' && e.solo && !e.start).length;
    expect(first && onIt > 0, 'the test has no undated title waiting on the layer');
    await b.ev(`(() => { const h = [...document.querySelectorAll('#lanesWrap *')].find((x) => x.children.length === 0 && x.textContent.trim() === 'Waiting room'); h.scrollIntoView({ block: 'center' }); const r = h.getBoundingClientRect(); h.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.x + 4, clientY: r.y + 4 })); return 1; })()`);
    await sleep(200);
    await b.click(await item('/Delete this layer/'));
    await sleep(300);
    expect(/has no memories/.test(await text('#modalCard')), `the question reads “${await text('#modalCard')}”`);
    await b.click('#modal [data-yes]');
    await sleep(400);
    expect(!(await data()).layers.some((l) => l.id === 'wait') && (await solo()) === before, `deleting a layer took ${before - (await solo())} titles out of Your library`);
    expect((await data()).events.every((e) => e.layerId !== 'wait'), 'a title still points at the layer that is gone');

    // 6. A birthday year of 0 is a mistake, not "no birthday".
    const birth = (await data()).settings.birth;
    await b.click('#menuBtn');
    await b.click('#menu [data-act="settings"]');
    await b.ev(`(() => { const set = (n, v) => { const i = document.querySelector('#modalCard [name="' + n + '"]'); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); }; set('by', '0'); set('name', 'Maya P.'); return 1; })()`);
    await sleep(700);
    await b.key('Escape');
    await sleep(300);
    const set = (await data()).settings;
    expect(birth && set.birth === birth && set.name === 'Maya P.', `a birthday year of 0 left “${set.birth}”, name “${set.name}”`);

    // What Fable's review found.
    // a. Esc ends Select first; the library stays open.
    await b.click('#libraryBtn');
    await sleep(300);
    await b.click('[data-lib-act="pick"]');
    await b.key('Escape');
    expect(await b.ev(`!document.querySelector('#libPanel').hidden && document.querySelector('[data-lib-bar]').hidden`), 'Esc in Select closed the library, or left Select on');
    await b.click('[data-lib-close]');
    // b. A highlight from before the library opened doesn't come back over a search.
    await b.click('#tagsBtn');
    await b.ev(`[...document.querySelectorAll('#popover .lens-pop button')].find((x) => /probetag/.test(x.textContent)).click()`);
    await sleep(700);
    await b.click('#libraryBtn');
    await sleep(300);
    await b.ev(`(() => { const s = document.querySelector('#search'); s.focus(); s.select(); return 1; })()`);
    await b.type('lisbon');
    await sleep(250);
    await b.ev(`document.querySelector('[data-lib-close]').click()`);
    await sleep(250);
    expect(/^Search: lisbon/.test(await text('#filterBar')), `with the library closed the bar reads “${await text('#filterBar')}”`);
    await b.ev(`document.querySelector('#searchClear').click()`);
    // c. Delete after choosing a person's picture: the picked memories stay.
    await b.ev(`document.querySelector('#lanesWrap').scrollTop = 0`);
    await sleep(200);
    const two = await b.ev(`[...document.querySelectorAll('#lanes [data-ev] .shape')].map((m) => m.getBoundingClientRect()).filter((r) => r.top > 150 && r.bottom < 700 && r.left > 200 && r.right < 800).slice(0, 2).map((r) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 }))`);
    for (const m of two) {
      for (const type of ['mousePressed', 'mouseReleased']) await b.cdp('Input.dispatchMouseEvent', { type, x: m.x, y: m.y, button: 'left', clickCount: 1, modifiers: 8 });
      await sleep(120);
    }
    const all = (await data()).events.length;
    await b.click('#peopleBtn');
    await sleep(400);
    await b.ev(`[...document.querySelectorAll('#pplPanel button')].find((x) => /Probe Person/.test(x.textContent)).click()`);
    await sleep(300);
    await b.click('#pplPanel .pp-spot');
    await b.click('[data-pp-use]');
    await sleep(200);
    expect(await b.ev(`document.querySelector('#pplPanel').contains(document.activeElement)`), 'the keyboard left the profile after its picture was chosen');
    await b.ev('document.activeElement.blur()');
    await b.key('Delete');
    await sleep(150);
    expect((await data()).events.length === all, 'Delete after choosing a picture took memories off the timeline');
    await b.ev(`(() => { const p = document.querySelector('#pplPanel'); [...p.querySelectorAll('button')].find((x) => /close/i.test(x.getAttribute('aria-label') || '')).click(); return 1; })()`);

    // 7. The bar beside an open panel in a narrow window: every button fits.
    await b.setSize(730, 640);
    await b.ev(`document.querySelector('#libraryBtn').click()`);
    await sleep(400);
    const cut = await b.ev(`(() => { const bar = document.querySelector('.lens-bar'); const r = bar.getBoundingClientRect(); return [...bar.querySelectorAll('button')].filter((x) => x.offsetParent && x.getBoundingClientRect().right > r.right + 0.5).map((x) => x.id); })()`);
    expect(!cut.length, `cut off at the end of the bar: ${cut}`);
  }, {
    tweak: (d) => {
      d.layers.unshift({ id: 'wait', name: 'Waiting room', color: '#777788', kind: 'moment' });
      const t = (id, title, year) => ({ id, kind: 'movie', title, year, ids: { tmdb: `9${id.length}${year}` } });
      d.titles = [t('pb', 'Paper Boats', '2004'), t('sf', 'Saffron', '2014'), t('lt', 'The Last Tram', '2019')];
      d.events.push({ id: 'solo_pb', title: 'Paper Boats', start: '', layerId: 'wait', solo: true, titles: ['pb'] });
      d.events.push({ id: 'solo_sf', title: 'Saffron', start: '2015-05-09', layerId: d.layers[1].id, solo: true, titles: ['sf'] });
      d.events.push({ id: 'solo_lt', title: 'The Last Tram', start: '', layerId: 'wait', solo: true, titles: ['lt'], notes: 'quincequartz' });
      d.events.push({ id: 'tram', title: 'A night out', start: '2020-02-02', layerId: d.layers[1].id, titles: ['lt'] });
      d.people.push({ id: 'probe', name: 'Probe Person' });
      d.events.push({ id: 'withprobe', title: 'With Probe', start: '2019-03-03', layerId: d.layers[1].id, people: ['probe'], tags: ['probetag'], photos: [{ id: 'auditpic1', file: 'auditpic1.jpg', thumb: 'auditpic1.thumb.jpg', w: 1, h: 1 }] });
      d.events.push({ id: 'nodate', title: 'Someday', start: '', layerId: d.layers[1].id });
    },
  });
}

module.exports = { check: (o) => Promise.all([check(o), review(o)]) };
