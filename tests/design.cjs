/*
 * What the design audit of 20 December 2026 found and 2.13.1 fixed, so it stays fixed: the timeline never fades with
 * nothing lit up; the ⋯ menu, the highlight bar and the bar under the timeline fit small windows; deleting a title
 * added more than once asks first; keys never delete from the order box; menus give the keyboard back; a layer's name
 * never breaks inside a word; and a slow release date survives an open Edit.
 *
 *   npm test -- --only design [--shots <folder>]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { sleep } = require('./browser.cjs');
const JPG = '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';
function expect(cond, msg) {
  if (!cond) throw new Error(msg);
}

// The demo timeline with made-up titles: one long ago on the last layer, one seen twice, 15 without a date.
const tweak = (d) => {
  const layer = d.layers[0].places || d.layers[0].country ? d.layers[1].id : d.layers[0].id;
  const last = d.layers[d.layers.length - 1].id;
  const t = (id, title, kind = 'movie') => ({ id, kind, title, year: '2010', ids: {}, byHand: true });
  const solo = (id, title, start, extra = {}) => ({ id: `s_${id}`, title, start, layerId: layer, solo: true, titles: [id], ...extra });
  d.titles = [t('far', 'Far Shore'), t('two', 'Glass Orchard'), t('near', 'Near Harbour'), t('game', 'Tiny Orchard', 'game'), { ...t('slow', 'Slow Ferry'), ids: { tmdb: '77' } }];
  d.events.push(solo('far', 'Far Shore', '1991-02-02', { layerId: last }), solo('two', 'Glass Orchard', '2016-03-03', { rating: 4 }), solo('near', 'Near Harbour', '2018-04-04'), solo('game', 'Tiny Orchard', '2017-05-05'), solo('slow', 'Slow Ferry', ''));
  d.events.push({ ...solo('two', 'Glass Orchard', '2019-12-24'), id: 's_two2' });
  d.layers.push({ id: 'l_wait', name: 'Waiting lounge', color: '#777788', kind: 'moment' });
  for (let i = 0; i < 15; i++) {
    d.titles.push(t(`w${i}`, `Lantern ${i}`));
    d.events.push(solo(`w${i}`, `Lantern ${i}`, '', { layerId: 'l_wait' }));
  }
  const withPic = d.events.find((e) => e.start && !e.solo && e.layerId !== d.layers[0].id);
  withPic.photos = ['designpic1', 'designpic2'].map((id) => ({ id, file: `${id}.jpg`, thumb: `${id}.thumb.jpg`, w: 4, h: 3 }));
  withPic.people = [d.people[0].id];
  withPic.videos = [{ id: 'designvid1', file: 'designvid1.mp4', poster: '', dur: 4 }];
  d.events.push({ id: 'someday', title: 'Someday', start: '', layerId: layer });
  d.settings.probe = withPic.id;
};

function tools(b) {
  const text = (sel) => b.ev(`(document.querySelector(${JSON.stringify(sel)}) || {}).textContent || ''`);
  const press = (sel) => b.ev(`(document.querySelector(${JSON.stringify(sel)}).click(), 1)`);
  const row = (id) => `#libPanel [data-lib-item="t:${id}"]`;
  return {
    text, press, row,
    data: () => b.ev('__allmylifeUndo.data()'),
    faded: () => b.ev(`document.querySelectorAll('#lanes [data-ev][opacity]').length`),
    lit: () => b.ev(`document.querySelectorAll('#lanes [data-ev]:not([opacity])').length`),
    library: async () => {
      if (await b.ev(`document.querySelector('#libPanel').hidden`)) await press('#libraryBtn');
      await b.waitFor(`document.querySelector('#libPanel .lib-item, #libPanel.bare')`, 3000);
      await sleep(150);
    },
    open: async (id) => {
      await press(row(id));
      await b.waitFor(`document.querySelector('${row(id)}[aria-expanded="true"]')`, 3000);
      await sleep(150);
    },
    search: async (q) => {
      await b.ev(`(() => { const s = document.querySelector('#search'); s.focus(); s.select(); return 1; })()`);
      await b.type(q);
      await sleep(250);
    },
  };
}

// What lights up, what is deleted, and what a search counts.
async function acting({ withDemo, shots }) {
  await withDemo('design-a', async (b) => {
    const { text, press, row, data, faded, lit, library, open, search } = tools(b);
    const shot = async (name) => { if (shots) await b.shot(path.join(shots, `design-${name}.png`)); };

    // 1. Open details fade nothing on the timeline; Show on timeline closes the window and brings the memory into view.
    await b.setSize(1400, 520);
    await b.ev(`(document.querySelector('#lanesWrap').scrollTop = 0, 1)`);
    await library();
    await open('far');
    expect((await faded()) === 0, `opening a title faded ${await faded()} memories`);
    await press('.lib-side [data-lib-do="show"]');
    await b.waitFor(`(() => { const g = document.querySelector('#lanes [data-ev="s_far"]'); const w = document.querySelector('#lanesWrap').getBoundingClientRect(); const r = g && g.getBoundingClientRect(); return document.querySelector('#libPanel').hidden && !!r && r.bottom > w.top && r.top < w.bottom && r.right > w.left && r.left < w.right; })()`, 4000).catch(() => { throw new Error('Show on timeline did not bring it into view'); });
    await library();
    await b.setSize(1400, 900);

    // 1b. Movies and games without details share one link: it asks which, above the link and inside the window.
    await b.ev("(document.querySelector('[data-lib-add=\"both\"]').focus(), document.activeElement.click(), 1)");
    await sleep(300);
    const ask = await b.ev("(() => { const m = document.querySelector('#ctxMenu'); const r = m.getBoundingClientRect(); return { items: [...m.querySelectorAll('[role=menuitem]')].map((x) => x.textContent.trim()), inside: !m.hidden && r.top >= 0 && r.bottom <= innerHeight && r.right <= innerWidth }; })()");
    await shot('details-choice');
    expect(ask.items.length === 2 && ask.inside, `“Find details” offers ${JSON.stringify(ask)}`);
    await b.key('Escape');
    expect(await b.ev("document.activeElement.dataset.libAdd === 'both'"), 'Esc in the “Find details” choice lost the keyboard');

    // 2. Another view hides the open title: its details close.
    await open('far');
    await press('[data-lib-view="game"]');
    await sleep(200);
    expect(await b.ev(`document.querySelector('.lib-side').hidden && !document.querySelector('.lib-item.open')`), 'the details of a title that another view hides stayed open');
    await press('[data-lib-view="all"]');

    // 3. A search after a title was open counts what it found, and lights that up.
    await open('near');
    await press('[data-lib-close]');
    await search('Glass Orchard');
    expect(/2 memories match/.test(await text('#filterBar')), `after a title was open the search bar reads “${await text('#filterBar')}”`);
    await press('#searchClear');

    // 3b. A long list of results says how many it leaves out.
    await search('a');
    const left = await b.ev("[document.querySelectorAll('#searchResults [data-id]').length, __allmylifeUndo.data().events.length]");
    expect(left[0] === 6 && /Show all \d+/.test(await text('#searchResults')), `6 of more results are listed without saying so (${left})`);
    await b.ev("(document.querySelector('#searchResults').scrollTop = 1e6, 1)");
    await shot('results-left-out');
    await press('#searchClear');
    await library();

    // 4. A title added twice: each time has its own Edit, and Delete asks first.
    await open('two');
    const edits = await b.ev(`[...document.querySelectorAll('.lib-side [data-lib-do="edit"]')].map((x) => x.getAttribute('aria-label'))`);
    expect(edits.length === 2 && new Set(edits).size === 2 && edits.every((x) => /^Edit: Watched/.test(x)), `the Edit buttons of a title seen twice are ${JSON.stringify(edits)}`);
    const n = (await data()).events.length;
    await press('[data-lib-do="del"]');
    await b.waitFor(`!document.querySelector('#modal').hidden`, 3000).catch(() => { throw new Error('a title seen twice was deleted without asking'); });
    expect(/twice/.test(await text('#modalCard')), `the question reads “${await text('#modalCard')}”`);
    await shot('delete-twice');
    await press('[data-no]');
    await sleep(200);
    expect((await data()).events.length === n, 'Cancel deleted it');
    await press('[data-lib-do="del"]');
    await b.waitFor(`document.querySelector('[data-yes]')`, 3000);
    await press('[data-yes]');
    await sleep(300);
    expect((await data()).events.length === n - 2, 'Delete did not take both times');
    await b.ev('(__allmylifeUndo.undo(), 1)');
    await open('near');
    expect((await b.ev(`document.querySelectorAll('.lib-side .lib-acts [data-lib-do="edit"]').length`)) === 1, 'a title seen once lost its Edit button');
    await press(row('near'));

    // 5. Delete in the find box deletes nothing.
    await press(`.lib-item:has([data-lib-item="t:near"]) [data-lib-tick]`);
    await b.ev(`(document.querySelector('[data-lib-q]').focus(), 1)`);
    await b.key('Delete');
    await b.key('Backspace');
    expect((await data()).events.length === n, 'Delete in the find box deleted a ticked title');
    await press('[data-lib-act="clear"]');

    // 6. Half a star is the left half of a star.
    await open('near');
    const rate = async (at) => {
      await b.ev(`(() => { const s = document.querySelector('.lib-side [data-stars]'); const r = s.getBoundingClientRect(); s.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: r.left + r.width * ${at} / 5 })); return 1; })()`);
      await sleep(150);
      const d = await data();
      return d.titles.find((t) => t.id === d.events.find((e) => e.id === 's_near').titles[0]).rating;
    };
    expect((await rate(3.42)) === 3.5 && (await rate(3.6)) === 4, 'a click on the left half of a star does not give half a star');

    // 7. The search: a title's holding layer doesn't count, and the ones that don't fit open in Your library.
    await press('[data-lib-close]');
    await search('Waiting lounge');
    expect((await b.ev(`document.querySelectorAll('#searchResults [data-lib-go]').length`)) === 0, 'a layer’s name found titles that have no date');
    await search('lantern');
    expect(/Show all in your Entertainment Library/.test(await text('#searchResults [data-lib-find]')), `the end of the results reads “${await text('#searchResults [data-lib-find]')}”`);
    await b.ev(`(document.querySelector('[data-lib-find]').scrollIntoView(), 1)`);
    await shot('more-results');
    await press('[data-lib-find]');
    await sleep(300);
    expect((await b.ev(`document.querySelectorAll('#libPanel .lib-item').length`)) === 15 && (await b.ev(`document.querySelector('[data-lib-q]').value`)) === 'lantern', 'the rest of the results did not open in Your library');
    expect((await text('#libPanel .lib-group h3 b')) === 'No date yet', `the undated titles are under “${await text('#libPanel .lib-group h3 b')}”`);

    // 8. The release date comes while Edit is open: closing Edit doesn't lose it.
    await b.ev(`(() => { const i = document.querySelector('[data-lib-q]'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    await b.ev(`(LLTitles.details = () => new Promise((r) => setTimeout(() => r({ released: '2010-06-07' }), 500)), 1)`);
    await open('slow');
    await press('[data-lib-do="when"]');
    await b.ev(`([...document.querySelectorAll('[role=menuitem]')].find((x) => /^Release date/.test(x.textContent)).click(), 1)`);
    await press('.lib-side .lib-acts [data-lib-do="edit"]');
    await b.waitFor(`document.querySelector('#popover .item-form')`, 3000);
    await sleep(900);
    await press('#popover .item-form [type="submit"]');
    await sleep(500);
    const slow = (await data()).events.find((e) => e.id === 's_slow');
    expect(slow.start === '2010-06-07', `a release date that came while Edit was open is “${slow.start}” after closing it`);

    // 8b. A title that gets its first date while its details are open can be shown on the timeline; a date taken away by hand ends a slow lookup.
    await b.ev('(__allmylifeUndo.undo(), 1)');
    await sleep(200);
    expect((await data()).events.find((e) => e.id === 's_slow').start === '' && (await faded()) === 0, 'Undo of the date left it, or left the timeline faded');
    const when = async (re) => {
      await press('[data-lib-do="when"]');
      await b.ev(`([...document.querySelectorAll('[role=menuitem]')].find((x) => ${re}.test(x.textContent)).click(), 1)`);
    };
    await when('/^Today/');
    await press('.lib-side [data-lib-do="show"]');
    await b.waitFor(`(() => { const g = document.querySelector('#lanes [data-ev="s_slow"]'); const w = document.querySelector('#lanesWrap').getBoundingClientRect(); const r = g && g.getBoundingClientRect(); return document.querySelector('#libPanel').hidden && !!r && r.bottom > w.top && r.top < w.bottom && r.right > w.left && r.left < w.right; })()`, 4000).catch(() => { throw new Error('a title dated a moment ago is not shown on the timeline'); });
    await b.ev('(__allmylifeUndo.undo(), 1)');
    await sleep(200);
    await library();
    await open('slow');
    await when('/^Release date/');
    await press('.lib-side .lib-acts [data-lib-do="edit"]');
    await b.waitFor(`document.querySelector('#popover [data-add-date]')`, 3000);
    await press('#popover [data-add-date]');
    await press('#popover [data-dated] [data-today="s"]');
    await sleep(700);
    await press('#popover [data-clear-date]');
    await sleep(700);
    await press('#popover .item-form [type="submit"]');
    await sleep(700);
    const gone = (await data()).events.find((e) => e.id === 's_slow').start;
    expect(gone === '', `a date taken away by hand came back as “${gone}” from a slow lookup`);
    await when('/^Release date/');
    await b.waitFor(`__allmylifeUndo.data().events.find((e) => e.id === 's_slow').start === '2010-06-07'`, 4000);

    // 9. A month without a year: the form says it can't be kept.
    await press('.lib-side .lib-acts [data-lib-do="edit"]');
    await b.waitFor(`document.querySelector('#popover .item-form')`, 3000);
    await b.ev(`(() => { for (const [n, v] of [['sy', ''], ['sd', '']]) { const i = document.querySelector('#popover [name="' + n + '"]'); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); } return 1; })()`);
    await b.waitFor(`/Add the year/.test(document.querySelector('#popover .form-err').textContent)`, 3000).catch(() => { throw new Error('a month without a year says nothing'); });
    await shot('month-no-year');
    await b.key('Escape');
    await sleep(200);
    expect(/needs a year/.test(await text('#toast')), `closing with a month and no year says “${await text('#toast')}”`);
  }, { tweak });
}

// Small windows, the keyboard and pictures.
async function fitting({ withDemo, shots }) {
  await withDemo('design-b', async (b, dir) => {
    fs.mkdirSync(path.join(dir, 'photos'), { recursive: true });
    for (const p of ['designpic1', 'designpic2']) for (const x of ['.jpg', '.thumb.jpg']) fs.writeFileSync(path.join(dir, 'photos', p + x), Buffer.from(JPG, 'base64'));
    const { text, press, data, library, open, search } = tools(b);
    const shot = async (name) => { if (shots) await b.shot(path.join(shots, `design-${name}.png`)); };
    const fits = (sel, inside) => b.ev(`(() => { const r = document.querySelector(${JSON.stringify(inside)}).getBoundingClientRect(); return [...document.querySelectorAll(${JSON.stringify(sel)})].filter((x) => x.offsetParent && x.getClientRects().length && (x.getBoundingClientRect().right > r.right + 0.5 || x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).textOverflow !== 'ellipsis')).map((x) => x.id || x.className || x.textContent); })()`);

    // 1. The ⋯ menu in a low window: all of it can be reached, Help too.
    await b.setSize(911, 512);
    await b.click('#menuBtn');
    const m = await b.ev(`(() => { const r = document.querySelector('#menu').getBoundingClientRect(); return { bottom: r.bottom, h: innerHeight }; })()`);
    expect(m.bottom <= m.h, `the ⋯ menu ends at ${m.bottom} in a window ${m.h} high`);
    await press('#menu [data-sub="help"]');
    await sleep(100);
    const about = await b.ev(`(() => { const x = document.querySelector('#menu [data-act="about"]'); x.scrollIntoView({ block: 'nearest' }); const r = x.getBoundingClientRect(); return x.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); })()`);
    await shot('menu-low');
    expect(about, 'About can’t be reached in a low window');
    await b.key('Escape');
    expect(await b.ev(`document.activeElement.id === 'menuBtn' && document.querySelector('#menu').hidden`), 'Esc in the ⋯ menu lost the keyboard');

    // 2. The highlight bar beside a panel (People): one or two tidy rows, its buttons in the window.
    await b.setSize(1000, 640);
    await press('#peopleBtn');
    await b.waitFor(`document.querySelector('#peopleWin [data-pp-open]')`, 3000);
    await press('#peopleWin [data-pp-open]');
    await press('#pplPanel [data-pp-showtl]');
    await b.waitFor(`document.querySelector('#peopleWin').hidden && !document.querySelector('#pplPanel').hidden`, 3000);
    await search('the');
    const bar = await b.ev(`(() => { const x = document.querySelector('#filterBar'); return { h: x.offsetHeight, hidden: x.hidden }; })()`);
    expect(!bar.hidden && bar.h <= 72, `the highlight bar is ${bar.h} px high`);
    expect(!(await fits('#filterBar > *', '#filterBar')).length, `cut off in the highlight bar: ${await fits('#filterBar > *', '#filterBar')}`);
    await shot('bar-two-rows');
    await press('#searchClear');

    // 3. The bar under the timeline beside a panel: nothing cut off, at any of these widths.
    for (const [w, h] of [[1600, 900], [1440, 900], [1366, 768], [1280, 720], [1100, 700], [1000, 640]]) {
      // (Shown before the window changes: the bar measures itself as it does.)
      await b.ev(`(() => { for (const c of document.querySelectorAll('#lensBar .lens-count')) c.textContent = '1,234'; return 1; })()`);
      await b.setSize(w, h);
      await sleep(120);
      const cut = await fits('#lensBar button', '#lensBar');
      expect(!cut.length, `at ${w} px wide, cut off in the bar under the timeline: ${cut}`);
    }
    await b.setSize(1400, 900);

    // 4. The menu for a date: Esc gives the keyboard back to its button.
    await library();
    await open('slow');
    await b.ev(`(document.querySelector('[data-lib-do="when"]').focus(), document.activeElement.click(), 1)`);
    expect((await b.ev(`document.querySelector('[data-lib-do="when"]').getAttribute('aria-expanded')`)) === 'true', 'the open menu isn’t announced on its button');
    await b.key('Escape');
    expect(await b.ev(`document.activeElement.matches('[data-lib-do="when"][aria-expanded="false"]')`), 'Esc in the date menu lost the keyboard');
    await press('[data-lib-close]');

    // 5. Color codes from ⋯: the keyboard goes in, the one that is on says so, and Esc gives it back.
    await press('#menu [data-act="colors"]');
    expect(await b.ev(`document.querySelector('#popover .lens-pop').contains(document.activeElement) && document.activeElement.getAttribute('aria-pressed') === 'false'`), 'Color codes opened without the keyboard');
    await b.key('Escape');
    expect(await b.ev(`document.activeElement.id === 'menuBtn'`), 'Esc in Color codes lost the keyboard');
    await press('#menu [data-act="colors"]');
    await press('#popover [data-pick]');
    await sleep(700);
    await press('#menu [data-act="colors"]');
    expect((await b.ev(`document.querySelectorAll('#popover [data-pick][aria-pressed="true"]').length`)) === 1, 'the color code that is on isn’t marked');
    await b.key('Escape');
    await press('#filterBar [data-fb="clear"]');

    // 5b. Unplaced, the same way.
    await b.ev(`(document.querySelector('#moreBtn').click(), document.querySelector('#ctxMenu [data-ctx="unplaced"]').click(), 1)`);
    expect(await b.ev(`!!document.querySelector('#popover .lens-pop [data-id]') && document.querySelector('#popover .lens-pop').contains(document.activeElement)`), 'Unplaced opened without the keyboard');
    await b.key('Escape');

    // 6. A result reached with the keyboard has an outline.
    await search('lantern');
    await b.key('ArrowDown');
    expect((await b.ev(`document.activeElement.closest('#searchResults') ? getComputedStyle(document.activeElement).outlineStyle : ''`)) === 'solid', 'a focused search result has no outline');
    await press('#searchClear');

    // 7. Change, in a person's Edit: the photos of your memories together, not only a file.
    const d = await data();
    const ev = d.events.find((e) => e.id === d.settings.probe);
    const who = d.people.find((p) => p.id === ev.people[0]);
    await press('#peopleBtn');
    await sleep(300);
    await b.ev(`([...document.querySelectorAll('#peopleWin button')].find((x) => x.textContent.includes(${JSON.stringify(who.name)})).click(), 1)`);
    await sleep(250);
    await b.ev(`([...document.querySelectorAll('#pplPanel button')].find((x) => /^\\s*Edit/.test(x.textContent)).click(), 1)`);
    await b.waitFor(`document.querySelector('[data-pp-photo="cover"] [data-pp-pick]')`, 3000);
    await press('[data-pp-photo="cover"] [data-pp-pick]');
    expect(/Header photo of/.test(await text('#modalCard')) && (await b.ev(`!!document.querySelector('#modalCard [data-pp-use]')`)), `the header photo can’t be picked from your memories: “${(await text('#modalCard')).slice(0, 200)}”, ${JSON.stringify(who)}, ${JSON.stringify(ev.people)} ${ev.photos.length}`);
    await shot('header-photo');
    await press('#modalCard [data-pp-use]');
    await sleep(250);
    expect((await data()).people.find((p) => p.id === who.id).cover && (await b.ev(`document.querySelector('#modal').hidden && !!document.querySelector('[data-pp-photo="cover"] img')`)), 'the header photo picked was not used');
    await press('#pplPanel [data-pp-close]');
    await press('#peopleWin [data-win-close]');

    // 8. A photo opened from a memory has its videos beside it.
    await b.ev(`(__allmylifeOnThisDay.multi([]), 1)`);
    await search(ev.title);
    await b.ev(`(document.querySelector('#searchResults [data-id="${ev.id}"]').click(), 1)`);
    await b.waitFor(`document.querySelector('#popover [data-photo]')`, 4000);
    await press('#popover [data-photo]');
    await sleep(250);
    const shown = await text('#lightbox');
    expect(new RegExp(`of ${ev.photos.length + 1}\\b`).test(shown), `the viewer shows “${shown.trim().slice(0, 80)}” for ${ev.photos.length} photos and a video`);
    await b.key('Escape');
    await b.key('Escape');
    await b.key('Escape');

    // 9. A narrow timeline: no layer's name breaks inside a word.
    await b.setSize(600, 900);
    await sleep(300);
    await shot('narrow-layers');
    const names = await b.ev(`[...document.querySelectorAll('#lanes .lane-name')].map((x) => [...x.childNodes].map((y) => y.textContent).join(' '))`);
    const layers = (await data()).layers.map((l) => l.name);
    const broken = names.filter((x) => !x.endsWith('…') && !layers.includes(x) && !/^Relation- ships$/.test(x)); // too long for any line: broken with a hyphen
    expect(names.length > 3 && !broken.length, `layer names broken inside a word: ${broken.join(', ')}`);
  }, { tweak });
}

module.exports = { check: (o) => Promise.all([acting(o), fitting(o)]) };
