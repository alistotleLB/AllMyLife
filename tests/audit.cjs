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
    expect(/Entertainment/.test(await text('#searchResults')) && (await there('#searchResults [data-lib-go]')), `the search for a movie without a date shows “${await text('#searchResults')}”`);
    expect(/Found in your Entertainment Library, not on the timeline/.test(await text('#filterBar')), `the bar reads “${await text('#filterBar')}”`);
    await b.key('Enter');
    await b.waitFor(`document.querySelector('#libPanel .lib-item.open')`, 3000).catch(() => { throw new Error('Enter did not open the movie in Your library'); });
    expect(/Paper Boats/.test(await text('.lib-item.open')) && (await there('#srDock:not([hidden]) [data-lib-go][aria-current]')), 'another row opened, or the results went');
    await b.click('#srClose'); // (over a library that ends the search)
    expect((await b.ev(`document.querySelector('#search').value`)) === '', 'the search stayed');
    expect(await b.ev(`document.querySelectorAll('#lanes [data-ev][opacity]').length === 0`), 'opening a title without a date faded the timeline');

    // 2. Its date: nothing is saved until a choice is made; then it goes on your own Movies layer, not a second one.
    const start = async () => (await data()).events.find((e) => e.id === 'solo_pb').start;
    await b.click('[data-lib-do="when"]');
    expect((await start()) === '' && (await b.ev(`[...document.querySelectorAll('[role=menuitem]')].map((x) => x.textContent).join('|')`)).includes('Release date, 3 Jul 2004'), 'the choices for its date are missing, or it was dated at once');
    await b.ev(`[...document.querySelectorAll('[role=menuitem]')].find((x) => /^Release date/.test(x.textContent)).click()`);
    await sleep(250);
    const d = await data();
    const movies = d.layers.filter((l) => l.name.toLowerCase() === 'movies');
    const placed = d.events.find((e) => e.id === 'solo_pb');
    expect(placed.start === '2004-07-03' && placed.layerId === 'mine' && movies.length === 1, `it went to ${placed.start} on ${placed.layerId}, with ${movies.length} layers called Movies`);

    // 3. One tick, and the bar says so; Clear ends it.
    await b.click('.lib-item [data-lib-tick]');
    expect(/1 selected/.test(await text('[data-lib-bar]')), `with one ticked the bar reads “${await text('[data-lib-bar]')}”`);
    await b.click('[data-lib-act="clear"]');
    expect(await b.ev(`!document.querySelector('[data-lib-bar]').matches('.pw-bar')`), 'Clear left the bar of the ticked titles');
    await b.click('[data-lib-close]');

    // 4. A tag whose memory is far down the layers comes into view.
    await b.ev(`document.querySelector('#lanesWrap').scrollTop = 0`);
    await b.click('#moreBtn');
    await b.click('#ctxMenu [data-ctx="tags"]');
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
    await b.hover('#photosWin [data-pho]');
    await b.click('#photosWin [data-pho] .pw-tick');
    expect(await b.ev(`document.querySelector('#selBar, .sel-bar').hidden`), 'the memories picked on the timeline stayed picked beside the photos');
    await b.click('.pw-bar .pw-clear');
    await b.key('Delete');
    await b.key('Escape');
    expect((await data()).events.length === n, `Delete in Your photos took ${n - (await data()).events.length} memories off the timeline`);

    // 6. The photo viewer: a dialog that keeps the keyboard, and gives it back.
    await b.ev(`(() => { const p = document.querySelector('#photosWin'); if (p.hidden) document.querySelector('#photosBtn').click(); return 1; })()`);
    await sleep(500);
    await b.click('#photosWin [data-pho]');
    await b.waitFor(`!document.querySelector('#lightbox').hidden`, 3000);
    for (let i = 0; i < 6; i++) await b.key('Tab');
    expect(await b.ev(`document.querySelector('#lightbox').contains(document.activeElement) && document.querySelector('#lightbox').getAttribute('aria-modal') === 'true'`), 'Tab left the photo viewer for the app behind it');
    await b.key('Escape');
    expect(await b.ev(`document.querySelector('#lightbox').hidden && document.querySelector('#photosWin').contains(document.activeElement)`), 'closing the viewer did not give the keyboard back to the photo');
    await b.ev(`document.querySelector('[data-pw-close]').click()`);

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

    // 2. Its date taken away again (Undo) with its details open: nothing on the timeline is faded.
    await openRow('Saffron');
    await b.click('.lib-side .lib-acts [data-lib-do="edit"]');
    await b.waitFor(`!document.querySelector('#popover').hidden && document.querySelector('#popover [data-clear-date]')`, 3000);
    await b.click('#popover [data-clear-date]');
    await sleep(500);
    await b.key('Escape');
    await sleep(400);
    expect((await data()).events.find((e) => e.id === 'solo_sf').start === '', 'the date was not taken away');
    const faded = await b.ev(`(() => { const all = [...document.querySelectorAll('#lanes [data-ev]')]; return [all.length, all.filter((x) => Number(getComputedStyle(x).opacity) < 0.9).length]; })()`);
    expect(faded[0] > 5 && faded[1] === 0, `with the date gone, ${faded[1]} of ${faded[0]} memories stay faded`);

    // 3. A search that finds nothing: its button clears it, and the keyboard is on a title again.
    await b.ev(`(() => { const q = document.querySelector('[data-lib-q]'); q.value = 'zzzz'; q.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    await sleep(250);
    await b.click('[data-lib-act="unfind"]');
    expect(await b.ev(`document.activeElement.matches('.lib-row') && document.querySelector('[data-lib-q]').value === ''`), 'Clear the search left the keyboard nowhere, or the search');

    // 4. A title in the library and inside a memory is found by the note of its own entry.
    await b.click('[data-lib-close]');
    await b.ev(`(() => { const s = document.querySelector('#search'); s.focus(); s.select(); return 1; })()`);
    await b.type('quincequartz');
    await sleep(300);
    expect(/Found in your Entertainment Library/.test(await text('#filterBar')) && (await b.ev(`document.querySelectorAll('#searchResults [data-lib-go]').length`)) === 1, `the bar says “${await text('#filterBar')}” and the results “${await text('#searchResults')}”`);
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
    // a. Esc lets the ticks go first; the library stays open.
    await b.click('#libraryBtn');
    await sleep(300);
    await b.click('.lib-item [data-lib-tick]');
    await b.key('Escape');
    expect(await b.ev(`!document.querySelector('#libPanel').hidden && !document.querySelector('[data-lib-bar]').matches('.pw-bar')`), 'Esc with a tick closed the library, or left the tick');
    await b.click('[data-lib-close]');
    // b. A search after the library was open over a highlight: both are there, side by side.
    await b.click('#moreBtn');
    await b.click('#ctxMenu [data-ctx="tags"]');
    await b.ev(`[...document.querySelectorAll('#popover .lens-pop button')].find((x) => /probetag/.test(x.textContent)).click()`);
    await sleep(700);
    await b.click('#libraryBtn');
    await sleep(300);
    await b.click('[data-lib-close]');
    await sleep(250);
    await b.ev(`(() => { const s = document.querySelector('#search'); s.focus(); s.select(); return 1; })()`);
    await b.type('lisbon');
    await sleep(250);
    expect(/^#probetag.*lisbon.*Clear all$/.test((await text('#filterBar')).replace(/\s+/g, ' ').trim()), `after the library the bar reads “${await text('#filterBar')}”`);
    await b.ev(`document.querySelector('#filterBar [data-fb="clear"]').click()`);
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
    await b.ev(`[...document.querySelectorAll('#peopleWin button')].find((x) => /Probe Person/.test(x.textContent)).click()`);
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
    await b.ev(`document.querySelector('#peopleBtn').click()`);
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

/*
 * What the audit of 27 December 2026 found on the timeline, in the forms and on the map (docs/ux-audit/2026-12-27-technical-audit).
 *
 *   npm test -- --only auditforms,auditdrag,auditimport,auditload,auditmap,auditspeed
 */
const tools = (b) => ({
  event: (id) => b.ev(`__allmylifeUndo.data().events.find((e) => e.id === ${JSON.stringify(id)}) || null`),
  named: (title) => b.ev(`__allmylifeUndo.data().events.find((e) => e.title === ${JSON.stringify(title)}) || null`),
  text: (sel) => b.ev(`(document.querySelector(${JSON.stringify(sel)}) || {}).textContent || ''`),
  toast: () => b.ev(`document.querySelector('#toast').hidden ? '' : document.querySelector('#toast').textContent`),
  // Types into a box of the open form as a person would, without waiting for it to be saved.
  fill: (name, value) => b.ev(`(() => { const i = document.querySelector('#popover form [name="${name}"]'); i.value = ${JSON.stringify(String(value))}; i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`),
  edit: async (id, preset) => {
    await b.ev(`(__allmylifeUndo.edit(${JSON.stringify(id)}${preset ? `, ${JSON.stringify(preset)}` : ''}), 1)`);
    await sleep(350); // (a click outside closes it only after 300 ms)
  },
});

// A date that can't be right loses nothing else (T-A16), "I was born" and the birthday stay one date (S-A28), a post's
// links (S-A32), and the last year (V8).
async function forms({ withDemo }) {
  await withDemo('auditforms', async (b) => {
    const { event, named, text, toast, fill, edit } = tools(b);
    const outside = () => b.ev(`(document.querySelector('.topbar').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })), 1)`);

    // 1. Every way of closing it: what was typed after the impossible date is kept, the date stays, and it is said.
    const ways = {
      'a click outside': outside,
      Esc: () => b.key('Escape'),
      'the ×': () => b.ev(`(document.querySelector('#popover form [data-close]').click(), 1)`),
      'opening another memory': () => b.ev(`(__allmylifeUndo.edit('au_other'), 1)`),
      'closing AllMyLife': () => b.ev(`__allmylifePrepareToClose()`),
    };
    let n = 0;
    for (const [way, close] of Object.entries(ways)) {
      const words = `Typed after the date, ${++n}`;
      await edit('au_plain');
      await fill('sy', n % 2 ? 2500 : 12);
      await sleep(900); // the year is looked at
      expect(/between 1800 and 2199/.test(await text('#popover .form-err')), `an impossible year isn’t said in the form: “${await text('#popover .form-err')}”`);
      await fill('notes', words);
      await close();
      await sleep(150);
      const e = await event('au_plain');
      expect(e.notes === words && e.start === '2015-04', `closed by ${way}: the notes are “${e.notes}” and the date ${e.start}`);
      const said = await toast();
      expect(/^Saved “A plain day” without the date you typed\. Years need/.test(said), `closed by ${way} it says “${said}”`);
      await b.ev(`(document.querySelector('#popover form [data-close]')?.click(), 1)`);
    }
    // An end before the start: the whole span stays. Done keeps the form open, and the right date is saved.
    await edit('au_span');
    await fill('ey', 2001);
    await fill('notes', 'A span');
    await b.ev(`(document.querySelector('#popover form').requestSubmit(), 1)`);
    await sleep(150);
    let e = await event('au_span');
    expect((await text('#popover .form-err')) === 'The end date is before the start date.' && e.notes === 'A span' && e.start === '2010' && e.end === '2012', `Done with the end before the start: ${JSON.stringify([e.start, e.end, e.notes])}`);
    await fill('ey', 2014);
    await b.ev(`(document.querySelector('#popover form').requestSubmit(), 1)`);
    await sleep(150);
    e = await event('au_span');
    expect(e.end === '2014' && (await b.ev(`document.querySelector('#popover').hidden`)), `the right end was saved as ${e.end}`);
    // A new memory with only a wrong date waits in Unplaced; with a wrong end it keeps its start.
    const fresh = async (title, set) => {
      await b.click('#addBtn');
      await b.waitFor(`document.querySelector('#popover form [name="title"]')`, 4000);
      for (const [k, v] of set) await fill(k, v);
      await fill('title', title);
      await sleep(250);
      await b.key('Escape');
      await sleep(150);
      return named(title);
    };
    e = await fresh('Far away', [['sy', 3000], ['notes', 'kept']]);
    expect(e && e.start === '' && e.notes === 'kept' && /so it’s in Unplaced/.test(await toast()), `a new memory with an impossible year: ${JSON.stringify(e && [e.start, e.notes])}, “${await toast()}”`);
    await b.click('#addBtn');
    await b.waitFor(`document.querySelector('#popover [data-add-end]')`, 4000);
    await b.ev(`(document.querySelector('#popover [data-add-end]').click(), 1)`);
    for (const [k, v] of [['sy', 2012], ['ey', 2010], ['title', 'Backwards']]) await fill(k, v);
    await sleep(350);
    await b.key('Escape');
    await sleep(150);
    e = await named('Backwards');
    expect(e && e.start === '2012' && !e.end, `a new memory that ends before it starts: ${JSON.stringify(e && [e.start, e.end])}`);
    // The form of a movie on its own.
    await edit('au_movie');
    await fill('sy', 2600);
    await fill('notes', 'We cried');
    await b.key('Escape');
    await sleep(150);
    e = await event('au_movie');
    expect(e.notes === 'We cried' && e.start === '2016-02-03' && /without the date you typed/.test(await toast()), `a movie’s form with an impossible year: ${JSON.stringify([e.start, e.notes])}, “${await toast()}”`);

    // A game with two statuses: one removed while the other's year is wrong waits for that year; the notes don't.
    await edit('au_g1');
    await b.ev(`(() => { const row = (name) => [...document.querySelectorAll('#popover .st-row')].find((x) => x.querySelector('b').textContent === name); const y = row('Completed').querySelector('input'); y.value = 20; y.dispatchEvent(new Event('input', { bubbles: true })); row('Playing').querySelector('[data-st-del]').click(); return 1; })()`);
    await fill('notes', 'Every evening');
    await b.ev(`(document.querySelector('#popover form').requestSubmit(), 1)`);
    await sleep(150);
    e = await event('au_g1');
    expect(e.notes === 'Every evening' && e.status === 'playing' && e.start === '2021-01-02' && (await event('au_g2')).start === '2021-03', `a status removed beside a wrong year: ${JSON.stringify([e.notes, e.status, e.start])}`);
    await b.ev(`(() => { const y = document.querySelector('#popover .st-row input'); y.value = 2022; y.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#popover form').requestSubmit(); return 1; })()`);
    await sleep(150);
    e = await event('au_g1');
    expect(e.notes === 'Every evening' && e.status === 'completed' && e.start === '2022-03' && !(await event('au_g2')), `with the year right, the status left is ${JSON.stringify([e.notes, e.status, e.start])}`);

    // 2. The last year is 2199, as the timeline; a date in 2200 from before stays, and its form still saves.
    await edit('au_plain');
    await fill('sy', 2200);
    await b.key('Escape');
    await sleep(150);
    expect((await event('au_plain')).start === '2015-04', 'a date in 2200 was accepted, where the timeline ends');
    await edit('au_far');
    await fill('notes', 'still there');
    await sleep(500);
    expect((await text('#popover .form-err')) === '', `the form of a memory in 2200 says “${await text('#popover .form-err')}”`);
    await b.key('Escape');
    e = await event('au_far');
    expect(e.start === '2200' && e.notes === 'still there', `a memory saved in 2200 became ${JSON.stringify([e.start, e.notes])}`);

    // 3. "I was born" changed in its form, its year emptied on the way: the birthday follows, and one Undo brings back both.
    const born = async () => [(await event('au_born')).start, await b.ev('__allmylifeUndo.data().settings.birth')].join(' ');
    const was = await born();
    expect(was === '1990-05-03 1990-05-03', `the check starts from ${was}`);
    const steps = await b.ev('__allmylifeUndo.steps().past');
    await edit('au_born');
    await fill('sy', '');
    await sleep(900);
    expect((await born()) === ' 1990-05-03', `“I was born” without a date: ${await born()}`);
    await fill('sy', 1988);
    await b.key('Escape');
    await sleep(150);
    // (its month and day stay in their boxes while the year is empty)
    expect((await born()) === '1988-05-03 1988-05-03', `after the form the memory and the birthday are ${await born()}`);
    expect((await b.ev('__allmylifeUndo.steps().past')) === steps + 1, 'the memory and the birthday became two Undo steps');
    await b.ev('(__allmylifeUndo.undo(), 1)');
    await sleep(200);
    expect((await born()) === was, `Undo left ${await born()}`);
    // Another memory's date never touches it.
    await edit('au_plain');
    await fill('sy', 2016);
    await b.key('Escape');
    expect((await b.ev('__allmylifeUndo.data().settings.birth')) === '1990-05-03', 'another memory’s date changed the birthday');

    // 4. A post's links: the eleventh, and one that is too long, are refused with the reason, not lost later.
    const link = async (url) => {
      await b.ev(`(() => { document.querySelector('#popover [data-link-url]').value = ${JSON.stringify(url)}; document.querySelector('#popover [data-link-add]').click(); return 1; })()`);
      await sleep(80);
      return { said: await text('#popover .form-err'), shown: await b.ev(`document.querySelectorAll('#popover [data-links] li').length`) };
    };
    await edit('au_day', { post: 'aup1' });
    let l = await link(`https://example.com/${'x'.repeat(2050)}`);
    expect(l.shown === 9 && /too long/.test(l.said), `a link that is too long: ${JSON.stringify(l)}`);
    l = await link('https://example.com/ten');
    expect(l.shown === 10 && !l.said, `the tenth link: ${JSON.stringify(l)}`);
    l = await link('https://example.com/eleven');
    expect(l.shown === 10 && /^A post can hold 10 links/.test(l.said), `the eleventh link: ${JSON.stringify(l)}`);
    await b.key('Escape'); // …and it is still in its box: asked about as the form closes
    await sleep(150);
    expect(/^This link can’t be added A post can hold 10 links/.test(await text('#popover [data-ask]')), `closing with the eleventh typed says “${await text('#popover [data-ask]')}”`);
    await b.ev(`(document.querySelector('#popover [data-ask-no]').click(), 1)`);
    await sleep(150);
    expect((await event('au_day')).posts[0].links.length === 10 && (await b.ev(`document.querySelector('#popover').hidden`)), 'leaving the eleventh link out did not close the form with ten');

    // 5. A chapter's form, closed every way: the same, in the same words.
    const quiet = () => b.ev(`(document.querySelector('#toast').hidden = true, 1)`);
    const chapter = (name) => b.ev(`__allmylifeUndo.data().chapters.find((c) => ${name ? `c.name === ${JSON.stringify(name)}` : "c.id === 'au_c'"}) || null`);
    const menuOn = async (sel, label) => {
      await b.ev(`(() => { const x = document.querySelector(${JSON.stringify(sel)}); const r = x.getBoundingClientRect(); x.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + 5 })); [...document.querySelectorAll('#ctxMenu [data-ci]')].find((i) => i.textContent.startsWith(${JSON.stringify(label)})).click(); return 1; })()`);
      await sleep(350);
    };
    const editChapter = () => menuOn('[data-ch="au_c"]', 'Edit');
    for (const [way, close] of Object.entries({ ...ways, 'Zoom in': () => b.ev(`(document.querySelector('#popover form [data-zoom]').click(), 1)`) })) {
      const words = `What it was about, ${++n}`;
      await quiet();
      await editChapter();
      await fill(n % 2 ? 'sy' : 'ey', n % 3 ? 2500 : 12);
      await sleep(900);
      expect(/between 1800 and 2199/.test(await text('#popover .form-err')), `a chapter’s form with an impossible year says “${await text('#popover .form-err')}”`);
      await fill('notes', words);
      await close();
      await sleep(150);
      const c = await chapter();
      expect(c.notes === words && c.start === '2001' && c.end === '2005', `a chapter closed by ${way}: ${JSON.stringify([c.notes, c.start, c.end])}`);
      expect(/^Saved “Lagos years” without the date you typed\. Years need/.test(await toast()), `a chapter closed by ${way} says “${await toast()}”`);
      await b.ev(`(document.querySelector('#popover form [data-close]')?.click(), 1)`);
    }
    // Done keeps it open; an end before the start, a start taken out, and a month without a year.
    await editChapter();
    await fill('ey', 1999);
    await fill('notes', 'Backwards');
    await b.ev(`(document.querySelector('#popover form').requestSubmit(), 1)`);
    await sleep(150);
    let c = await chapter();
    expect((await text('#popover .form-err')) === 'The end is before the start.' && c.notes === 'Backwards' && c.end === '2005', `Done with a chapter’s end before its start: ${JSON.stringify([c.notes, c.start, c.end])}`);
    await fill('ey', 2006);
    await b.ev(`(document.querySelector('#popover form').requestSubmit(), 1)`);
    await sleep(150);
    expect((await chapter()).end === '2006' && (await b.ev(`document.querySelector('#popover').hidden`)), 'the right end of a chapter was not saved');
    await quiet();
    await editChapter();
    await fill('sy', '');
    await fill('notes', 'No start');
    await b.key('Escape');
    await sleep(150);
    c = await chapter();
    expect(c.start === '2001' && c.notes === 'No start' && /^“Lagos years” keeps the dates it had/.test(await toast()), `a chapter without its start: ${JSON.stringify([c.notes, c.start])}, “${await toast()}”`);
    await quiet();
    await editChapter();
    await fill('name', '');
    await b.key('Escape');
    await sleep(150);
    expect((await chapter()).name === 'Lagos years' && /A chapter needs a name\.$/.test(await toast()), `a chapter without a name says “${await toast()}”`);
    // A new one can't be without a start: it says so, and opens again with what was typed.
    const startChapter = () => menuOn('#chapters', 'Start a chapter');
    await quiet();
    await startChapter();
    for (const [k, v] of [['sy', 3000], ['name', 'Far ahead'], ['notes', 'All of this']]) await fill(k, v);
    await b.key('Escape');
    await sleep(150);
    expect(!(await chapter('Far ahead')) && /^Your chapter “Far ahead” wasn’t added\. Years need/.test(await toast()), `a new chapter with an impossible year says “${await toast()}”`);
    await b.ev(`(document.querySelector('#toast button').click(), 1)`);
    await sleep(350);
    await fill('sy', 2012);
    await b.key('Escape');
    await sleep(150);
    c = await chapter('Far ahead');
    expect(c && c.start === '2012' && c.notes === 'All of this', `opened again, the new chapter became ${JSON.stringify(c)}`);
    // …with only its end wrong it is added, from its start.
    await quiet();
    await startChapter();
    for (const [k, v] of [['sy', 2015], ['ey', 2010], ['name', 'Turned round'], ['notes', 'Kept']]) await fill(k, v);
    await b.key('Escape');
    await sleep(150);
    c = await chapter('Turned round');
    expect(c && c.start.startsWith('2015') && !c.end && c.notes === 'Kept' && /^Saved “Turned round” without the date/.test(await toast()), `a new chapter that ends before it starts: ${JSON.stringify(c)}, “${await toast()}”`);

    // 6. A person's page: the day you met, however it is left.
    const nadia = () => b.ev(`__allmylifeUndo.data().people.find((p) => p.id === 'au_p')`);
    const panel = {
      Done: () => b.ev(`(document.querySelector('#pplPanel .pp-form-end [data-pp-done]').click(), 1)`), // (it is below the fold)
      Back: () => b.ev(`(document.querySelector('#pplPanel .pp-back, #pplPanel [data-pp-done]').click(), 1)`),
      'the ×': () => b.click('#pplPanel [data-pp-close]'),
      Esc: () => b.key('Escape'),
      'opening the library': () => b.ev(`(document.querySelector('#libraryBtn').click(), 1)`),
      'closing AllMyLife': () => b.ev(`__allmylifePrepareToClose()`),
    };
    for (const [way, close] of Object.entries(panel)) {
      const words = `Met again, ${++n}`;
      await b.ev(`(() => { if (document.querySelector('#pplPanel').hidden) document.querySelector('#peopleBtn').click(); document.querySelector('#pplPanel [data-pp-all]')?.click(); document.querySelector('#peopleWin [data-pp-open="au_p"]')?.click(); document.querySelector('#pplPanel [data-pp-edit]')?.click(); return 1; })()`);
      await b.waitFor(`document.querySelector('#pplPanel .pp-form')`, 3000);
      await quiet();
      await b.ev(`(() => { const f = document.querySelector('.pp-form'); for (const [k, v] of [['my', '2500'], ['notes', ${JSON.stringify(words)}]]) { const i = f.querySelector('[name="' + k + '"]'); i.focus(); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); } return 1; })()`);
      await close();
      await sleep(200);
      const p = await nadia();
      expect(p.notes === words && p.met === '2003-09', `a person left by ${way}: ${JSON.stringify([p.notes, p.met])}`);
      expect(/^Saved “Nadia Rahman” without the date you typed\. Years need/.test(await toast()), `a person left by ${way} says “${await toast()}”`);
      if (way === 'closing AllMyLife') await b.ev(`(() => { const i = document.querySelector('.pp-form [name="my"]'); if (i) i.value = '2003'; return 1; })()`);
    }

    // 7. Settings: a birthday that can't be right stays as it was, the name typed after it is saved, and closing says so.
    await quiet();
    await b.ev(`(document.querySelector('#menu [data-act="settings"]').click(), 1)`);
    await b.waitFor(`document.querySelector('#modal [name="by"]')`, 4000);
    await b.ev(`(() => { for (const [k, v] of [['by', '2500'], ['name', 'Maya O.']]) { const i = document.querySelector('#modal [name="' + k + '"]'); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); } return 1; })()`);
    await b.key('Escape');
    await sleep(200);
    const st = await b.ev('__allmylifeUndo.data().settings');
    expect(st.name === 'Maya O.' && st.birth === '1990-05-03' && /^Your birthday stayed as it was/.test(await toast()), `Settings with an impossible birthday: ${JSON.stringify([st.name, st.birth])}, “${await toast()}”`);
  }, {
    tweak: (d) => {
      const lay = d.layers.find((l) => l.kind === 'moment' && !l.places).id;
      const ev = (id, title, start, x = {}) => ({ id, layerId: lay, title, start, ...x });
      d.settings.birth = '1990-05-03';
      d.settings.photoPosts = true;
      d.chapters = [{ id: 'au_c', name: 'Lagos years', start: '2001', end: '2005', ongoing: false, color: '#4f86e8', notes: '' }];
      d.people.push({ id: 'au_p', name: 'Nadia Rahman', met: '2003-09' });
      d.events = d.events.filter((e) => e.title !== 'I was born');
      d.titles = [{ id: 'au_t', kind: 'movie', title: 'Saffron', year: '2014', ids: { tmdb: '9777' } }, { id: 'au_g', kind: 'game', title: 'Tin Orchard', year: '2020', ids: { rawg: '9779' } }];
      d.events.push(ev('au_plain', 'A plain day', '2015-04'), ev('au_other', 'Another day', '2016-04'), ev('au_span', 'A long one', '2010', { end: '2012' }), ev('au_far', 'Far', '2200'),
        ev('au_born', 'I was born', '1990-05-03'), ev('au_movie', 'Saffron', '2016-02-03', { solo: true, titles: ['au_t'] }),
        ev('au_g1', 'Tin Orchard', '2021-01-02', { solo: true, titles: ['au_g'], status: 'playing', notes: 'Mine' }), ev('au_g2', 'Tin Orchard', '2021-03', { solo: true, titles: ['au_g'], status: 'completed' }),
        ev('au_day', 'A day from Facebook', '2014-06-11', { source: { kind: 'facebook', part: 'posts', day: '2014-06-11' }, posts: [{ id: 'aup1', time: '2014-06-11T09:00:00', text: 'Hello', links: Array.from({ length: 9 }, (_, i) => ({ url: `https://example.com/${i}`, label: '' })) }] }));
    },
  });
}

// No save, backup or Undo step holds a half-dragged date (T-A17): moving one, several or an end; ended by letting go, Esc,
// the window losing focus or AllMyLife closing. And a group's drag takes the birthday along (S-A28).
async function dragging({ withDemo }) {
  await withDemo('auditdrag', async (b, dir) => {
    const { event } = tools(b);
    const onDisk = () => JSON.parse(require('fs').readFileSync(require('path').join(dir, 'allmylife.json'), 'utf8'));
    const saved = (id) => onDisk().events.find((e) => e.id === id);
    const label = (t) => `Renamed ${t}`;
    const at = (id, edge) => b.ev(`(() => { const r = document.querySelector('#lanes [data-ev="${id}"] .shape').getBoundingClientRect(); return { x: ${edge ? 'r.right - 3' : 'r.left + r.width / 2'}, y: r.top + r.height / 2 }; })()`);
    const mouse = (type, p, x = {}) => b.cdp('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...x });
    const seenSaves = () => b.ev('window.__puts.length');
    await b.ev(`(() => { window.__puts = []; const f = window.fetch; window.fetch = (u, o) => { if (o && o.method === 'PUT' && String(u).startsWith('api/data')) window.__puts.push(JSON.parse(o.body).events.filter((e) => /^ad_/.test(e.id)).map((e) => [e.id, e.start, e.end || '', e.title].join(' ')).join('|')); return f(u, o); }; return 1; })()`);

    // One drag with a change and a save asked for in the middle of it. end: how it ends. Gives the dates before, in it and after.
    const run = async (id, t, end, { edge = false, others = [], left = false } = {}) => {
      const ids = [id, ...others];
      const dates = async () => (await Promise.all(ids.map(event))).map((e) => `${e.start}–${e.end || ''}`).join(' ');
      const disk = () => ids.map(saved).map((e) => `${e.start}–${e.end || ''}`).join(' ');
      await b.ev('__allmylifeUndo.save()');
      const before = await dates();
      expect(disk() === before, `${t}: the check starts with ${disk()} on disk, ${before} on screen`);
      const p = await at(id, edge);
      await mouse('mouseMoved', p, { buttons: 0, button: 'none' });
      await mouse('mousePressed', p);
      for (let i = 1; i <= 8; i++) await mouse('mouseMoved', { x: p.x + i * 15, y: p.y });
      const during = await dates();
      expect(during !== before, `${t}: the drag moved nothing`);
      const n = await seenSaves();
      await b.ev(`(__allmylifeUndo.change((d) => { d.events.find((e) => e.id === 'ad_note').title = ${JSON.stringify(label(t))}; }, 'Rename'), 1)`);
      await sleep(400);
      expect((await seenSaves()) === n, `${t}: a save went out in the middle of the drag: ${await b.ev('window.__puts[window.__puts.length - 1]')}`);
      expect((await b.ev(`JSON.stringify(__allmylifeUndo.history().past.slice(-1)[0].diff)`)).includes(ids[0]) === false, `${t}: the Undo step of another change holds the half-dragged memory`);
      const file = await b.ev(`__allmylifeUndo.lib.file().events.filter((e) => ${JSON.stringify(ids)}.includes(e.id)).map((e) => [e.id, e.start + '–' + (e.end || '')])`);
      expect(ids.map((x) => file.find((y) => y[0] === x)[1]).join(' ') === before, `${t}: a backup made during the drag would hold ${file}`);
      await end({ x: p.x + 120, y: p.y }, () => ids.map(saved));
      await sleep(500);
      await mouse('mouseReleased', { x: p.x + 120, y: p.y });
      const after = await dates();
      if (!left) await b.waitFor(`document.querySelector('#savePill').classList.contains('saved')`, 10000).catch(async () => { throw new Error(`${t}: nothing was saved after the drag: ${await b.ev(`document.querySelector('#savePill').title`)}`); });
      expect(disk() === after && saved('ad_note').title === label(t), `${t}: on disk ${disk()} and “${saved('ad_note').title}”, on screen ${after}`);
      return { before, during, after };
    };
    const esc = () => b.key('Escape');
    const letGo = (p) => mouse('mouseReleased', p);

    let r = await run('ad_one', 'Esc', esc);
    expect(r.after === r.before, `Esc left it at ${r.after}, not ${r.before}`);
    r = await run('ad_one', 'another window', () => b.ev(`(window.dispatchEvent(new Event('blur')), 1)`));
    expect(r.after === r.before, `losing focus left it at ${r.after}`);
    r = await run('ad_one', 'an end', esc, { edge: true });
    expect(r.after === r.before, `Esc left the end at ${r.after}`);
    r = await run('ad_one', 'letting go', letGo);
    expect(r.after !== r.before, 'letting go did not move it');
    await b.ev('(__allmylifeUndo.undo(), 1)'); // the move only: the rename made during it is the step before
    await sleep(200);
    expect(`${(await event('ad_one')).start}–${(await event('ad_one')).end}` === r.before && (await event('ad_note')).title === label('letting go'), 'Undo after the drag took back something else');

    // Closing during a drag: what is handed over holds the date from before it.
    r = await run('ad_one', 'closing', async (p, now) => {
      const [was] = now();
      await b.ev(`(window.dispatchEvent(new Event('pagehide')), 1)`);
      await sleep(400);
      const [e] = now();
      expect(saved('ad_note').title === label('closing') && e.start === was.start && e.end === was.end, `closing during a drag saved ${e.start}–${e.end}`);
      await esc();
    }, { left: true }); // (the page is gone by then, so its Saved chip is not told)
    // …and the desktop app's own question waits for the drag's end, then says all is saved.
    r = await run('ad_one', 'closing the app', async (p) => {
      await b.ev(`(window.__closing = __allmylifePrepareToClose(), 1)`);
      await sleep(200);
      await letGo(p);
      expect((await b.ev('window.__closing')) === true, 'AllMyLife could not close after a drag');
    });

    // Several at once, "I was born" among them.
    for (const id of ['ad_one', 'ad_two', 'ad_born']) {
      const p = await at(id);
      for (const type of ['mousePressed', 'mouseReleased']) await mouse(type, p, { modifiers: 8 });
      await sleep(120);
    }
    r = await run('ad_one', 'several, Esc', esc, { others: ['ad_two', 'ad_born'] });
    expect(r.after === r.before, `Esc left the group at ${r.after}`);
    const birth = () => b.ev('__allmylifeUndo.data().settings.birth');
    const wasBorn = await birth();
    r = await run('ad_one', 'several', letGo, { others: ['ad_two', 'ad_born'] });
    expect(r.after !== r.before && (await birth()) !== wasBorn && (await birth()) === (await event('ad_born')).start, `moving “I was born” with others: it is ${(await event('ad_born')).start}, the birthday ${await birth()}`);
    await b.ev('(__allmylifeUndo.undo(), 1)');
    await sleep(200);
    expect((await birth()) === wasBorn && (await event('ad_born')).start === wasBorn, 'one Undo did not bring back both the memory and the birthday');
  }, {
    tweak: (d) => {
      d.layers = [{ id: 'ad', name: 'Dragged', color: '#4f86e8', kind: 'period' }];
      d.settings.birth = '1994-02-01';
      d.chapters = [];
      const ev = (id, title, start, end = '') => ({ id, layerId: 'ad', title, start, end });
      d.events = [ev('ad_one', 'One', '2000-01', '2006-12'), ev('ad_two', 'Two', '2008-01', '2012-12'), ev('ad_born', 'I was born', '1994-02-01'), ev('ad_note', 'Note', '1991-01'), ev('ad_a', 'A', '1990-01'), ev('ad_b', 'B', '2020-01'), ev('ad_c', 'C', '2015-01')];
    },
  });
}

// A social import whose timeline is replaced while it copies adds nothing and says so (S-A18); Undo on Done takes back the
// import's own step or isn't there (T-A18).
async function importing() {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-test-auditimport-'));
  fs.writeFileSync(path.join(dir, 'allmylife.json'), JSON.stringify({
    app: 'AllMyLife', version: 2, updatedAt: 'seed', settings: { name: 'Sample', birth: '', theme: 'auto', tourDone: true, seenVersion: require('../package.json').version },
    layers: [{ id: 'l1', name: 'Events', color: '#e2a614', kind: 'moment' }], events: [{ id: 'e1', layerId: 'l1', title: 'Seed memory', start: '2010-01-05' }],
  }));
  const b = await require('./browser.cjs').open({ dataDir: dir, env: { ALLMYLIFE_IMPORT_DIR: path.join(__dirname, 'fixtures', 'facebook-html') } });
  try {
    const { event, text } = tools(b);
    const state = () => b.ev('__allmylifeImportScreen.state()');
    const imported = () => b.ev(`__allmylifeUndo.data().events.filter((e) => e.source).length`);
    const layers = () => b.ev(`__allmylifeUndo.data().layers.map((l) => l.name).join()`);
    const slow = (ms) => b.cdp('Network.emulateNetworkConditions', { offline: false, latency: ms, downloadThroughput: -1, uploadThroughput: -1 });
    await b.waitFor(`window.__allmylifeImportScreen && window.LLFacebook && document.querySelector('#lanes [data-ev="e1"]')`, 10000);
    await b.click('#menuBtn');
    await b.click('#menu [data-sub="import"]');
    await b.click('#menu [data-act="social"]');
    await b.waitFor(`document.querySelector('#fbDrawer [data-fbi="plat"]')`, 4000);
    await b.click('#fbDrawer [data-fbi="plat"][data-kind="facebook"]');
    await b.ev(`(async () => { const dev = await LLImport.devSource(); const files = []; for (const x of await dev.list()) { const f = new File([await dev.file(x.path)], x.path.split('/').pop()); Object.defineProperty(f, 'webkitRelativePath', { value: 'facebook-maya/' + x.path }); files.push(f); } return __allmylifeImportScreen.files(files); })()`);
    const ready = () => b.waitFor(`__allmylifeImportScreen.state().step === 'choose' && !document.querySelector('#fbiGo').disabled`, 8000);
    await ready();

    // 1. Start over, for real, while the files are being copied.
    const hold = () => b.ev(`(() => { window.__copying = false; const copy = LLImport.copy; LLImport.copy = async (...a) => { window.__copying = true; await new Promise((go) => (window.__copyNow = go)); LLImport.copy = copy; return copy(...a); }; return 1; })()`);
    const ended = () => b.waitFor(`['replaced', 'failed'].includes(__allmylifeImportScreen.state().state) || __allmylifeImportScreen.state().step === 'done'`, 20000);
    await hold();
    await b.click('#fbiGo');
    await b.waitFor('window.__copying', 15000);
    await b.ev(`(document.querySelector('#menu [data-act="settings"]').click(), 1)`);
    await b.waitFor(`document.querySelector('#modal [data-erase]')`, 4000);
    await b.ev(`(document.querySelector('#modal [data-erase]').click(), 1)`);
    await b.waitFor(`document.querySelector('#modal [data-yes]')`, 4000);
    await b.ev(`(() => { const c = document.querySelector('#modal [data-backup]'); if (c && c.checked) c.click(); document.querySelector('#modal [data-yes]').click(); return 1; })()`);
    await b.waitFor(`!__allmylifeUndo.data().events.some((e) => e.id === 'e1')`, 8000);
    const fresh = await layers();
    await b.ev('(window.__copyNow(), 1)');
    await ended();
    expect((await state()).state === 'replaced' && (await imported()) === 0 && (await layers()) === fresh, `an import after Start over: ${JSON.stringify({ state: (await state()).state, posts: await imported(), layers: await layers() })}`);
    expect(/Your timeline was replaced during the import\./.test(await text('#fbDrawer')) && /Nothing from this import was added/.test(await text('#fbDrawer')), `the drawer says “${await text('#fbDrawer .fbi-pane')}”`);
    expect((await b.ev('__allmylifeUndo.labels()')).slice(-1)[0] === 'Start over', 'the import left an Undo step');
    await b.ev('(__allmylifeUndo.undo(), 1)');
    await b.waitFor(`__allmylifeUndo.data().events.some((e) => e.id === 'e1')`, 4000);

    // 1b. The same with a backup restored through Restore from backup: a whole one, with its library, and a bare timeline file.
    const label = async () => (await b.ev('__allmylifeUndo.labels()')).slice(-1)[0];
    for (const [what, make] of [['a backup', `fetch('api/backup.zip').then((r) => r.blob()).then((x) => new File([x], 'AllMyLife backup.zip', { type: 'application/zip' }))`], ['a timeline file', `new File([JSON.stringify(__allmylifeUndo.lib.file())], 'allmylife.json')`]]) {
      await b.click('#fbDrawer [data-fbi="again"]');
      await ready();
      await b.ev('__allmylifeUndo.save()');
      await b.ev(`(async () => { window.__backup = await ${make}; return 1; })()`);
      await b.ev(`(__allmylifeUndo.change((d) => { d.events.find((e) => e.id === 'e1').title = 'After the backup'; }, 'Rename'), 1)`);
      await b.ev('__allmylifeUndo.save()');
      const own = await layers();
      await hold();
      await b.click('#fbiGo');
      await b.waitFor('window.__copying', 15000);
      await b.ev(`(() => { const i = document.querySelector('#importFile'); const t = new DataTransfer(); t.items.add(window.__backup); i.files = t.files; i.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
      await b.waitFor(`document.querySelector('#modal [data-yes]')`, 8000).catch(() => { throw new Error(`restoring ${what} during an import did not ask`); });
      await b.ev(`(document.querySelector('#modal [data-yes]').click(), 1)`);
      await b.waitFor(`__allmylifeUndo.data().events.find((e) => e.id === 'e1').title === 'Seed memory'`, 15000).catch(() => { throw new Error(`${what} was not restored`); });
      await b.ev('(window.__copyNow(), 1)');
      await ended();
      expect((await state()).state === 'replaced' && (await imported()) === 0 && (await layers()) === own, `an import after ${what} was restored: ${JSON.stringify({ state: (await state()).state, posts: await imported(), layers: await layers() })}`);
      expect(/Your timeline was replaced during the import\./.test(await text('#fbDrawer')), `after ${what} was restored the drawer says “${await text('#fbDrawer .fbi-pane')}”`);
      await b.waitFor(`document.querySelector('#savePill').classList.contains('saved')`, 15000);
      const disk = JSON.parse(fs.readFileSync(path.join(dir, 'allmylife.json'), 'utf8'));
      expect((await label()) === 'Restore a backup' && disk.events.length === 1 && disk.events[0].title === 'Seed memory', `after ${what} was restored: the last step is “${await label()}”, on disk ${disk.events.map((e) => e.title)}`);
      await b.ev('(__allmylifeUndo.undo(), 1)');
      await b.waitFor(`__allmylifeUndo.data().events.find((e) => e.id === 'e1').title === 'After the backup'`, 15000).catch(() => { throw new Error(`Undo did not take back restoring ${what}`); });
      await b.ev('(__allmylifeUndo.undo(), 1)');
      await b.waitFor(`__allmylifeUndo.data().events.find((e) => e.id === 'e1').title === 'Seed memory'`, 5000);
    }

    // 1c. In another window, which this one doesn't notice by itself: found while the files are copied, before they all are.
    await b.click('#fbDrawer [data-fbi="again"]');
    await ready();
    await b.ev('__allmylifeUndo.save()');
    await b.ev(`(() => { window.__sent = 0; const copy = LLImport.copy; LLImport.copy = (src, plan, o, host) => { LLImport.copy = copy; window.__copying = true; const slowly = {}; for (const k of Object.keys(host)) slowly[k] = async (...a) => { window.__sent++; await new Promise((r) => setTimeout(r, 1500)); return host[k](...a); }; return copy(src, plan, o, slowly); }; window.__copying = false; return 1; })()`);
    await b.click('#fbiGo');
    await b.waitFor('window.__copying', 15000);
    const file = path.join(dir, 'allmylife.json');
    const other = { ...JSON.parse(fs.readFileSync(file, 'utf8')), updatedAt: 'theirs' };
    const put = (tl, base) => b.ev(`fetch('/api/data', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-AllMyLife-Base': ${JSON.stringify(base)} }, body: ${JSON.stringify(JSON.stringify(tl))} }).then((r) => r.status)`);
    expect((await put({ ...other, timelineId: 'another0001' }, JSON.parse(fs.readFileSync(file, 'utf8')).updatedAt)) === 200, 'the other window could not save');
    await ended();
    const sent = await b.ev('window.__sent');
    expect((await state()).state === 'replaced' && (await imported()) === 0, `an import whose timeline another window replaced: ${JSON.stringify({ state: (await state()).state, posts: await imported() })}`);
    const all = await b.ev(`(async () => { const L = LLImport; return (await __allmylifeImport.run(null, { dryRun: true })).plan; })()`);
    expect(sent < all.photos + all.videos, `it copied everything first: ${sent} of ${JSON.stringify(all)}`);
    await b.waitFor(`__allmylifeUndo.lib.file().timelineId === 'another0001'`, 8000).catch(() => { throw new Error('the window still shows the timeline that gave way'); });
    // Only changed there, it is the same timeline: the import goes on. (The clash of the two saves is asked about at its end, as ever.)
    await b.click('#fbDrawer [data-fbi="again"]');
    await ready();
    expect((await b.ev(`fetch('api/data?which').then((r) => r.json())`)).timelineId === 'another0001', 'which timeline it is can’t be asked');

    // 2. A change made while the import's pictures are on their way to the library: Done never offers to undo that instead.
    await b.ev(`(() => { const t = setInterval(() => { if (!__allmylifeUndo.data().events.some((e) => e.source)) return; clearInterval(t); __allmylifeUndo.change((d) => { d.events.find((e) => e.id === 'e1').title = 'Edited while saving'; }, 'Edit'); window.__edited = __allmylifeUndo.labels().slice(-1)[0]; }, 1); return 1; })()`);
    await slow(300);
    await b.click('#fbiGo');
    await b.waitFor(`__allmylifeImportScreen.state().step === 'done'`, 60000);
    await slow(0);
    await b.ev('__allmylifeUndo.save()');
    const labels = (await b.ev('__allmylifeUndo.labels()')).slice(-2);
    expect(/^Import \d+ days from Facebook$/.test(labels[0]) && labels[1] === 'Edit' && !/^Import/.test(await b.ev('window.__edited')), `the check needs the edit to wait behind the import: ${labels}`);
    expect(!(await state()).undo && (await b.ev(`document.querySelector('#fbDrawer [data-fbi="undo"]').hidden`)), 'Done offers to undo the edit made after the import');
    await b.ev('(__allmylifeUndo.undo(), 1)');
    await sleep(300);
    expect((await event('e1')).title === 'Seed memory' && (await imported()) > 0 && (await state()).undo, 'with that edit undone, Done should offer the import’s own Undo');
    await b.click('#fbDrawer [data-fbi="undo"]');
    await b.waitFor(`!__allmylifeUndo.data().events.some((e) => e.source)`, 5000).catch(() => { throw new Error('Undo on Done did not take the import back'); });
    expect((await event('e1')).title === 'Seed memory', 'Undo on Done changed another memory');
    expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ').slice(0, 400)}`);
  } finally {
    await b.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

// Two photo days of one date become one with everything both had, and links lead to it (S-A27, T-A23); photos without any
// layer (T-A26).
async function loading({ withDemo }) {
  await withDemo('auditload', async (b) => {
    const { event, toast } = tools(b);
    const e = await event('al_keep');
    expect(e && !(await event('al_drop')) && !(await event('al_third')), 'the three days of one date did not become one');
    expect((e.songs || []).join() === 'al_s1,al_s2' && (e.titles || []).join() === 'al_t1', `the day that stayed has the songs ${e.songs} and the titles ${e.titles}`);
    expect((await event('al_link')).related.join() === 'al_keep', `a link to the day that went leads to “${(await event('al_link')).related}”`);
    expect(((await event('al_post')).posts[0].related || []).join() === 'al_keep', `a post’s link leads to “${(await event('al_post')).posts[0].related}”`);
    expect(e.related.join() === 'al_link', `the day links to “${e.related}”`);
    await b.ev(`(__allmylifeUndo.change(() => {}, 'Anything'), __allmylifeUndo.change((d) => { d.events.find((x) => x.id === 'al_link').title = 'Linked'; }, 'Rename'), 1)`);
    expect((await b.ev(`__allmylifeUndo.data().songs.map((s) => s.id).sort().join()`)) === 'al_s1,al_s2', 'a song of the day that went was dropped at the next change');

    // No layer at all: photos say what to do first, and nothing is locked.
    await b.ev(`(__allmylifeUndo.change((d) => { d.events = []; d.layers = []; }, 'Delete every layer'), 1)`);
    await b.ev(`(async () => { const c = document.createElement('canvas'); c.width = 64; c.height = 48; c.getContext('2d').fillRect(8, 8, 30, 30); const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg')); const dt = new DataTransfer(); dt.items.add(new File([blob], 'one.jpg', { type: 'image/jpeg' })); const i = document.querySelector('#photoImportFile'); i.files = dt.files; i.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
    await sleep(800);
    const go = await b.ev(`!!document.querySelector('.ph-import [data-go]')`);
    if (go) {
      await b.click('.ph-import [data-go]');
      await sleep(1500);
    }
    expect((await b.ev(`document.querySelector('#modal').hidden`)) && (await toast()) === 'Add a layer first.', `photos without a layer: ${(await b.ev(`document.querySelector('#modal').hidden`)) ? 'nothing open' : 'a dialog is left open'}, “${await toast()}”`);
  }, {
    allowErrors: false,
    tweak: (d) => {
      const lay = d.layers[0].id;
      d.settings.photoPosts = true;
      d.settings.photosLayer = 'al_photos';
      d.layers.push({ id: 'al_photos', name: 'Photos', color: '#557799', kind: 'moment' });
      const song = (id, title) => ({ id, title, artist: 'Someone', album: '', ids: {} });
      d.songs = [song('al_s1', 'First'), song('al_s2', 'Second')];
      d.titles = [{ id: 'al_t1', kind: 'movie', title: 'Saffron', year: '2014', ids: { tmdb: '9778' } }];
      const day = (id, x) => ({ id, layerId: 'al_photos', title: 'Untitled', start: '2015-05-09', photosDay: '2015-05-09', ...x });
      d.events.push(day('al_drop', { songs: ['al_s2'], related: ['al_link'] }), day('al_third', { titles: ['al_t1'] }), day('al_keep', { title: 'My own words', notes: 'Mine', songs: ['al_s1'], related: ['al_drop'] }),
        { id: 'al_link', layerId: lay, title: 'Links to it', start: '2015-06-01', related: ['al_drop', 'al_third'] },
        { id: 'al_post', layerId: lay, title: 'A day from Facebook', start: '2015-06-02', source: { kind: 'facebook', part: 'posts', day: '2015-06-02' }, posts: [{ id: 'alp1', time: '2015-06-02T09:00:00', text: 'Hello', related: ['al_third'] }] });
    },
  });
}

// "See on the map" from a post opens that post's place, and its day's page leads back there (S-A30); the count of memories
// without a place follows the choice above the map (S-A31).
async function mapped({ withDemo }) {
  await withDemo('auditmap', async (b) => {
    const { text, edit } = tools(b);
    const place = () => b.ev(`(document.querySelector('.map-place:not([hidden]) .md-head h3') || {}).textContent || ''`);
    await b.ev(`(document.querySelector('#mapBtn').click(), 1)`);
    await b.waitFor(`document.querySelector('.map-drawer .md-place')`, 8000);
    const pick = (label) => b.ev(`(() => { const s = document.querySelector('.map-scope'); s.value = [...s.options].find((o) => o.textContent === ${JSON.stringify(label)}).value; s.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
    const all = await text('.md-notes');
    await pick('Layer: Two without');
    const two = await text('.md-notes');
    expect(/^2 memories have no place at all/.test(two), `a layer with two memories without a place says “${two}”`);
    await pick('Your whole life');
    expect((await text('.md-notes')) === all && !/^2 /.test(all), `the whole life says “${await text('.md-notes')}”`);
    await b.ev(`(document.querySelector('#mapWin [data-close]').click(), 1)`);
    await sleep(300);

    await edit('am_day', { post: 'amp2' });
    await b.ev(`(document.querySelector('#popover [data-place-field] [data-see]').click(), 1)`);
    await b.waitFor(`document.querySelector('.md-card.on')`, 8000).catch(() => { throw new Error('“See on the map” did not mark the memory on the map'); });
    expect(/^Porto/.test((await place()).trim()), `“See on the map” from the post in Porto opened ${await place()}`);
    // Its card, the day's page, and back.
    await b.ev(`(document.querySelector('.md-card[data-ev="am_day"]').click(), 1)`);
    await b.waitFor(`document.querySelector('#daySheet [data-ds-map]')`, 6000).catch(() => { throw new Error('the day’s page opened from the map has no way back to it'); });
    await b.click('#daySheet [data-ds-map]');
    await b.waitFor(`document.querySelector('.md-card.on')`, 8000);
    expect(/^Porto/.test((await place()).trim()) && (await b.ev(`document.querySelector('#daySheet').hidden`)), `the way back opened ${await place()}`);
    await b.key('Escape');
    // Opened any other way, the page has no such button.
    await b.ev(`(__allmylifeUndo.card('am_day'), 1)`);
    await sleep(200);
    expect(await b.ev(`!document.querySelector('#daySheet').hidden && !document.querySelector('[data-ds-map]')`), 'a day’s page not opened from the map offers to go back to it');
    await b.key('Escape');
  }, {
    tweak: (d) => {
      const at = (name, lat, lon) => ({ name, lat, lon, cc: 'PT' });
      d.settings.photoPosts = true;
      d.layers.push({ id: 'am', name: 'Two without', color: '#c0563f', kind: 'moment' }, { id: 'am_fb', name: 'Facebook posts', color: '#6b7fd7', kind: 'moment' });
      const lisbon = d.events.find((e) => e.place && /Lisbon/.test(e.place.name)).place; // the place with the most memories
      d.events.push({ id: 'am_1', layerId: 'am', title: 'No place', start: '2015-01-01' }, { id: 'am_2', layerId: 'am', title: 'None here', start: '2015-02-01' }, { id: 'am_3', layerId: 'am', title: 'Placed', start: '2015-03-01', place: at('Braga', 41.55, -8.43) },
        { id: 'am_day', layerId: 'am_fb', title: 'A day from Facebook', start: '2014-06-11', source: { kind: 'facebook', part: 'posts', day: '2014-06-11' }, posts: [{ id: 'amp1', time: '2014-06-11T09:00:00', text: 'Morning', place: { ...lisbon } }, { id: 'amp2', time: '2014-06-11T19:00:00', text: 'Evening', place: at('Porto', 41.15, -8.61) }] });
    },
  });
}

// The work that grew with the square of the timeline, or was done three times (S-A29, T-A30a, T-A30c). Counted, not timed, so
// a busy computer changes nothing.
async function speed({ withDemo }) {
  await withDemo('auditspeed', async (b) => {
    // One letter in the search asks each memory once: the list, the bar and the timeline share the answer. (Counted on one that
    // isn't found: a result in the list is read again for the line that says where the word was, but only the few on screen.)
    const asked = await b.ev(`(async () => {
      const e = __allmylifeUndo.live().events.find((x) => x.id === 'as_other');
      let n = 0; const notes = e.notes;
      Object.defineProperty(e, 'notes', { configurable: true, enumerable: true, get() { n++; return notes; }, set() {} });
      const s = document.querySelector('#search'); s.focus(); s.value = 'marmalade'; s.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      Object.defineProperty(e, 'notes', { configurable: true, enumerable: true, writable: true, value: notes });
      return n;
    })()`);
    expect(asked === 1, `one search looked into a memory ${asked} times`);
    const found = () => b.ev(`[document.querySelectorAll('#searchResults [data-id]').length, document.querySelector('#filterBar .fb-sub').textContent].join(' ')`);
    expect(/^1 1 memory matches/.test(await found()), `“marmalade” finds: ${await found()}`);
    // …and a change while the search is on is seen at once.
    await b.ev(`(__allmylifeUndo.change((d) => { d.events.find((x) => x.id === 'as_0').notes = 'marmalade too'; }, 'Edit'), 1)`);
    expect(/^2 2 memories match/.test(await found()), `after a change “marmalade” finds: ${await found()}`);
    await b.ev(`(__allmylifeUndo.undo(), 1)`);
    expect(/^1 1 memory matches/.test(await found()), `after Undo “marmalade” finds: ${await found()}`);
    await b.ev(`(document.querySelector('#searchClear').click(), 1)`);

    // A crowded layer: one ordering for the captions, not one each. None runs into the next on its row.
    const drawn = await b.ev(`(async () => {
      const sort = Array.prototype.sort; let n = 0;
      Array.prototype.sort = function (...a) { n++; return sort.apply(this, a); };
      window.dispatchEvent(new Event('resize')); document.querySelector('#search').dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      Array.prototype.sort = sort;
      return n;
    })()`);
    expect(drawn < 100, `one drawing of 600 periods on a layer put things in order ${drawn} times`);

    // Undo of a change to everything doesn't look each memory up in the whole list.
    await b.waitFor('!__allmylifeUndo.flash().length', 5000); // the glow of the Undo above
    await b.ev(`(__allmylifeUndo.change((d) => { for (const e of d.events) if (/^as_/.test(e.id)) e.notes = 'all of them'; }, 'Everything'), 1)`);
    const looked = await b.ev(`(() => { const find = Array.prototype.find; let n = 0; Array.prototype.find = function (...a) { if (this === __allmylifeUndo.live().events) n++; return find.apply(this, a); }; __allmylifeUndo.undo(); Array.prototype.find = find; return n; })()`);
    expect(looked < 100, `Undo of a change to 600 memories searched the timeline ${looked} times`);
    expect((await b.ev('__allmylifeUndo.flash().length')) === 0, 'Undo of a large change lit up memories');
    await b.ev(`(__allmylifeUndo.change((d) => { for (const e of d.events) if (/^as_[1-9]$/.test(e.id)) e.notes = 'nine'; }, 'Nine'), __allmylifeUndo.undo(), 1)`);
    expect((await b.ev('__allmylifeUndo.flash().sort().join()')) === 'as_1,as_2,as_3,as_4,as_5,as_6,as_7,as_8,as_9', `Undo of nine changes lit up ${await b.ev('__allmylifeUndo.flash().join()')}`);
  }, {
    tweak: (d) => {
      d.layers.push({ id: 'as', name: 'Crowded', color: '#4f86e8', kind: 'period' });
      const day = (n) => new Date(Date.UTC(1995, 0, 1 + n * 15)).toISOString().slice(0, 10);
      for (let i = 0; i < 600; i++) d.events.push({ id: `as_${i}`, layerId: 'as', title: `Period number ${i}`, start: day(i), end: day(i + 1), notes: '' });
      d.events.push({ id: 'as_find', layerId: 'as', title: 'Breakfast', start: '1994-01-01', notes: 'marmalade' }, { id: 'as_other', layerId: 'as', title: 'Supper', start: '1994-02-01', notes: 'soup' });
    },
  });
}

module.exports = { check: (o) => Promise.all([check(o), review(o)]), forms, dragging, importing, loading, mapped, speed };
