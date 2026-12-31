/*
 * Getting around, from the UX review of 29 Dec 2026 (docs/ARCHITECTURE.md, "The bar").
 *   npm test -- --only addsplit    Add memory opens the form at once; only its arrow opens the list
 *   npm test -- --only explore     Explore, and what is left in the ⋯ menu
 *   npm test -- --only areas       one bar in every area: Timeline, People, the two libraries, the Map
 *   npm test -- --only barwords    the bar keeps its words at every size; what doesn't fit is under More
 *   npm test -- --only peoplewin   People fills the window, one person opens beside it
 *   npm test -- --only mapwin      the map fills the window, one place opens beside it; a slow map never opens late
 *   npm test -- --only otdalways   On this day on a day without memories: the nearest days, nearest first
 *   npm test -- --only mapfresh    the map after another window gave a photo its place
 *   npm test -- --only aroundfaults  what the reviews of 30 Dec 2026 found, each on its own (one alone: ALLMYLIFE_FAULT=14)
 */
'use strict';
const { sleep } = require('./browser.cjs');
const { tools } = require('./safekeeping.cjs');
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };
const eq = (got, want, what) => expect(JSON.stringify(got) === JSON.stringify(want), `${what}: ${JSON.stringify(got)} instead of ${JSON.stringify(want)}`);
const q = (x) => JSON.stringify(x);

// What the small menu says: a line each, "—" for a separator, "word>" with its lines for a submenu.
const LINES = (sel) => `[...document.querySelector(${q(sel)}).children].filter((x) => !x.hidden).map((x) => x.tagName === 'HR' ? '—' : (x.matches('.ctx-sub, .menu-sub') ? x.firstElementChild : x).querySelector('span').textContent.trim() + (x.matches('.ctx-sub, .menu-sub') ? '>' + [...x.querySelectorAll('.inner button')].filter((y) => !y.hidden).map((y) => y.querySelector('span').textContent.trim()).join('|') : ''))`;
const BAR = `[...document.querySelectorAll('#lensBar > button')].filter((x) => !x.hidden)`;
// The bar as it is seen: the words of each button, and whether every one is whole and inside the window.
const barNow = (b) => b.ev(`(() => { const bar = document.querySelector('#lensBar').getBoundingClientRect(); const bs = ${BAR}; return {
  words: bs.map((x) => { const l = x.querySelector('.lens-lbl'); return l && l.getClientRects().length ? l.textContent : '(none)'; }),
  cut: bs.filter((x) => { const r = x.getBoundingClientRect(); const l = x.querySelector('.lens-lbl'); return r.left < bar.left - 0.5 || r.right > bar.right + 0.5 || (l && l.scrollWidth > l.clientWidth + 1); }).map((x) => x.textContent.trim()),
  on: bs.filter((x) => x.getAttribute('aria-current') === 'page').map((x) => x.querySelector('.lens-lbl').textContent),
  y: Math.round(bar.top), h: Math.round(bar.height), end: Math.round(innerHeight - bar.bottom) }; })()`);
// Nothing lies over the bar: the point in the middle of each button is the button.
const barFree = (b) => b.ev(`${BAR}.filter((x) => { const r = x.getBoundingClientRect(); const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !x.contains(at); }).map((x) => x.textContent.trim())`);

const check = (name, fn, opts = {}) => ({ withDemo, shots }) => withDemo(name, async (b, dir) => {
  await b.setSize(1400, 900);
  const o = tools(b, shots, name);
  o.lines = (sel) => b.ev(LINES(sel));
  // From the bar, or from More when there is no room for it there.
  o.go = async (area) => {
    if (await o.is(`(() => { const x = document.querySelector('#lensBar [data-area="${area}"]'); return x && !x.hidden; })()`)) return b.click(`#lensBar [data-area="${area}"]`);
    await b.click('#moreBtn');
    await b.click(`#ctxMenu [data-ctx="${area}"]`);
  };
  o.open = () => b.ev(`['peopleWin', 'photosWin', 'libPanel', 'mapWin', 'pplPanel', 'daySheet', 'otdPanel'].filter((x) => { const el = document.getElementById(x); return el && !el.hidden && el.getClientRects().length; })`);
  await fn(b, o, dir);
}, opts);

// ── 6. Add memory
const addSplit = check('addsplit', async (b, o) => {
  const formOpen = `!document.querySelector('#popover').hidden && !!document.querySelector('#popover [name="title"]')`;
  await b.click('#addBtn');
  await o.until(formOpen, 'Add memory didn’t open the form');
  expect(await o.is(`document.querySelector('#ctxMenu').hidden`), 'Add memory opened a menu too');
  await b.key('Escape');
  await o.until(`document.querySelector('#popover').hidden`, 'the form stays');
  await b.click('#addMore');
  eq(await o.lines('#ctxMenu'), ['Movie', 'Series', 'Song', 'Game', '—', 'A list of movies, series or games…'], 'the arrow’s menu');
  eq(await b.ev(`document.querySelector('#addMore').getAttribute('aria-expanded')`), 'true', 'the arrow says it is open');
  await o.shot('arrow');
  await b.key('Escape');
  eq(await b.ev(`[document.activeElement.id, document.querySelector('#addMore').getAttribute('aria-expanded')]`), ['addMore', 'false'], 'Esc gives the keyboard back to the arrow');
  // With the keyboard: Enter on the arrow, ↓ to Series, Enter.
  await b.key('Enter');
  await b.ev(`(document.activeElement.click(), 1)`).catch(() => {});
  if (await o.is(`document.querySelector('#ctxMenu').hidden`)) await b.click('#addMore');
  await b.click('#ctxMenu [data-ctx="series"]');
  await o.until(`!document.querySelector('#popover').hidden && /series/i.test(document.querySelector('#popover').textContent)`, 'Series didn’t open its form');
  await b.key('Escape');
  await sleep(200);
  // Twice at once: one form, nothing added.
  const n = (await o.data()).events.length;
  await b.ev(`(document.querySelector('#addBtn').click(), document.querySelector('#addBtn').click(), 1)`);
  await o.until(formOpen, 'pressed twice');
  await b.key('Escape');
  eq((await o.data()).events.length, n, 'pressed twice adds nothing');
  // The two parts are one button: side by side, the same height, both inside the window, also in a small one.
  for (const [w, h] of [[1400, 900], [900, 640], [640, 520]]) {
    await b.setSize(w, h);
    await sleep(200);
    const r = await b.ev(`(() => { const [a, m] = ['#addBtn', '#addMore'].map((x) => document.querySelector(x).getBoundingClientRect()); return { gap: Math.round(m.left - a.right), same: Math.abs(a.height - m.height) < 1 && Math.abs(a.top - m.top) < 1, wide: m.width >= 24, inside: m.right <= innerWidth && a.left >= 0 }; })()`);
    expect(r.gap >= -1 && r.gap <= 2 && r.same && r.wide && r.inside, `the two parts at ${w}: ${q(r)}`);
  }
});

// ── 7. Explore and ⋯
const explore = check('explore', async (b, o) => {
  eq(await b.ev(`['snapBtn', 'playBtn', 'otdBtn'].filter((x) => document.getElementById(x))`), [], 'still buttons of their own');
  await b.click('#exploreBtn');
  eq(await o.lines('#ctxMenu'), ['Play your life', 'On this day', 'What was my life like in…', 'Your life in numbers', 'Snapshot', 'A keepsake to share'], 'Explore');
  expect(await o.is(`[...document.querySelectorAll('#ctxMenu > button')].every((x) => x.querySelector('svg'))`), 'a line of Explore has no picture');
  await o.shot('menu');
  await b.click('#exploreBtn');
  expect(await o.is(`document.querySelector('#ctxMenu').hidden`), 'a second press didn’t close Explore');
  const via = async (id, js, what) => {
    await b.click('#exploreBtn');
    await b.click(`#ctxMenu [data-ctx="${id}"]`);
    await o.until(js, `Explore → ${what}`);
  };
  await via('play', `!document.querySelector('#player').hidden`, 'Play your life');
  await b.key('Escape');
  await o.until(`document.querySelector('#player').hidden`, 'the player stays');
  await via('otd', `!document.querySelector('#otdPanel').hidden`, 'On this day');
  await b.key('Escape');
  await via('life', `!!document.querySelector('#modal:not([hidden]) .lk')`, 'What was my life like in…');
  await b.key('Escape');
  await via('stats', `!document.querySelector('#modal').hidden && /numbers/i.test(document.querySelector('#modalCard').textContent)`, 'Your life in numbers');
  await b.key('Escape');
  await via('snap', `!document.querySelector('#modal').hidden && /snapshot/i.test(document.querySelector('#modalCard').textContent)`, 'Snapshot');
  await b.key('Escape');
  await o.closed('Snapshot');
  // From a library: what plays or moves on the timeline closes the library first.
  await o.go('library');
  await o.until(`!document.querySelector('#libPanel').hidden`, 'the Entertainment Library');
  await via('otd', `!document.querySelector('#otdPanel').hidden && document.querySelector('#libPanel').hidden`, 'On this day over a library');
  await b.key('Escape');
  // ⋯: the last change first, then what is left, in the order of the drawing.
  await b.ev(`(__allmylifeUndo.change((d) => { d.events[0].title += ' ✎'; }, 'Edit “مرحبا 🎈”'), 1)`);
  await b.click('#menuBtn');
  const m = await o.lines('#menu');
  eq(m, ['Undo: edit “مرحبا 🎈”', '—', 'Import…>A few photos as memories…|From social media…', 'Color codes…', '—', 'Back up…', 'Settings', '—', 'What can I do?', 'Help>Tips & shortcuts|About AllMyLife'], '⋯');
  await o.shot('dots');
  // Its two submenus: one at a time, and Import's lines lead where they say.
  await b.click('#menu [data-sub="help"]');
  await b.click('#menu [data-sub="import"]');
  eq(await b.ev(`[...document.querySelectorAll('#menu .menu-sub.open > button')].map((x) => x.dataset.sub)`), ['import'], 'two submenus open');
  await o.shot('import');
  await b.click('#menu [data-act="social"]');
  await o.until(`!document.querySelector('#fbDrawer').hidden`, 'From social media…');
  await b.key('Escape');
  // In a low window every line of both menus can be reached.
  await b.setSize(700, 420);
  await sleep(200);
  await b.click('#menuBtn');
  await b.click('#menu [data-sub="help"]');
  await b.ev(`(document.querySelector('#menu [data-act="about"]').scrollIntoView({ block: 'nearest' }), 1)`);
  expect(await o.is(`(() => { const r = document.querySelector('#menu [data-act="about"]').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth; })()`), 'About is out of reach in a low window');
});

// ── 8. One bar everywhere
const areas = check('areas', async (b, o) => {
  const names = ['Timeline', 'People', 'Personal Media Library', 'Entertainment Library', 'Map'];
  const at = await barNow(b);
  eq(at.words.slice(0, 5), names, 'the bar');
  eq([at.on, at.cut, at.end], [['Timeline'], [], 0], 'the bar on the timeline');
  const win = { people: 'peopleWin', photos: 'photosWin', library: 'libPanel', map: 'mapWin' };
  await o.shot('timeline');
  // Every area from every other one: the bar at the same spot, one window at a time, and the right name lit.
  const order = ['people', 'map', 'photos', 'library', 'people', 'photos', 'map', 'library', 'map', 'people', 'library', 'photos', 'time'];
  for (const a of order) {
    await o.go(a);
    if (a !== 'time') await o.until(`!document.querySelector('#${win[a]}').hidden`, `${a} didn’t open`);
    await sleep(120);
    const now = await barNow(b);
    eq([now.y, now.h, now.words], [at.y, at.h, at.words], `the bar moved in ${a}`);
    eq(now.on, [names[['time', 'people', 'photos', 'library', 'map'].indexOf(a)]], `lit in ${a}`);
    eq(await barFree(b), [], `something lies over the bar in ${a}`);
    eq(await o.open(), a === 'time' ? [] : [win[a]], `open in ${a}`);
    eq(await b.ev(`document.querySelector('#timeline').inert`), a !== 'time', `the timeline under ${a}`);
    if (a !== 'time') expect(await o.is(`(() => { const r = document.querySelector('#${win[a]}').getBoundingClientRect(); return Math.abs(r.bottom - ${at.y}) <= 1 && r.left <= 1 && r.right >= innerWidth - 1; })()`), `${a} doesn’t fill the window down to the bar`);
  }
  // The area you are in: a press changes nothing, what was typed there stays.
  await o.go('people');
  await b.ev(`(() => { const i = document.querySelector('#peopleWin [data-pp-q]'); i.value = 'a'; i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
  await o.go('people');
  eq(await b.ev(`document.querySelector('#peopleWin [data-pp-q]').value`), 'a', 'a press on the open area');
  // Many presses at once: the last one wins.
  await b.ev(`(['map', 'photos', 'people', 'library', 'map', 'library'].forEach((a) => document.querySelector('#lensBar [data-area="' + a + '"]').click()), 1)`);
  await sleep(1500);
  eq([await o.open(), (await barNow(b)).on], [['libPanel'], ['Entertainment Library']], 'after many presses');
  // P still opens and closes the Personal Media Library, Esc goes back to the timeline.
  await o.go('time');
  await b.key('p');
  await o.until(`!document.querySelector('#photosWin').hidden`, 'P');
  await b.key('Escape');
  await o.until(`document.querySelector('#photosWin').hidden`, 'Esc');
  eq((await barNow(b)).on, ['Timeline'], 'after Esc');
  // A side panel beside the timeline leaves the bar whole; Timeline closes it.
  await b.key('t');
  await o.until(`!document.querySelector('#otdPanel').hidden`, 'T');
  eq([(await barNow(b)).y, await barFree(b)], [at.y, []], 'the bar beside a side panel');
  await o.go('time');
  await o.until(`document.querySelector('#otdPanel').hidden`, 'Timeline leaves the side panel open');
  // The keyboard gets through the bar from an area: → and ← are not needed, Tab is enough.
  await o.go('library');
  await b.ev(`(document.querySelector('#lensBar [data-area="time"]').focus(), 1)`);
  eq(await b.ev(`document.activeElement.dataset.area`), 'time', 'the bar can’t take the keyboard over a library');
  await b.key('Enter');
  await b.ev(`(document.activeElement && document.activeElement.dataset && document.activeElement.dataset.area === 'time' && !document.querySelector('#libPanel').hidden && document.activeElement.click(), 1)`);
  await o.until(`document.querySelector('#libPanel').hidden`, 'Timeline from the keyboard');
  // Several memories picked: their own buttons, and any message, stay above the bar, in a small window too.
  await b.ev(`(__allmylifeOnThisDay.multi(__allmylifeUndo.data().events.slice(0, 3).map((e) => e.id)), 1)`);
  await o.until(`!document.querySelector('#selBar').hidden`, 'nothing says what is picked');
  for (const [w, h] of [[1400, 900], [900, 640]]) {
    await b.setSize(w, h);
    await sleep(250);
    eq(await barFree(b), [], `the buttons for what is picked lie over the bar at ${w}`);
  }
  await o.shot('picked');
  await b.setSize(1400, 900);
}, { tweak: (d) => { d.people.push({ id: 'ga_ar', name: 'ليلى حداد' }, { id: 'ga_em', name: 'Zoë 🎈 Åström-de la Cruz y Villanueva García' }); } });

// ── 9. The words stay
const barWords = check('barwords', async (b, o) => {
  const all = ['Timeline', 'People', 'Personal Media Library', 'Entertainment Library', 'Map'];
  const seen = {};
  for (const panel of [false, true]) {
    if (panel) await b.ev(`(__allmylifeOnThisDay.open(), 1)`);
    for (const w of [1700, 1400, 1200, 1024, 900, 780, 640, 520, 420]) {
      await b.setSize(w, 760);
      await sleep(180);
      const now = await barNow(b);
      expect(!now.words.includes('(none)') && !now.cut.length, `at ${w}${panel ? ' beside a panel' : ''} the bar lost words: ${q(now)}`);
      expect(now.words[0] === 'Timeline', `at ${w} Timeline isn’t the first: ${q(now.words)}`);
      // What isn't in the bar is under More, in its order, with its words and its number.
      const inBar = now.words.filter((x) => x !== 'More');
      if (now.words.includes('More')) {
        await b.click('#moreBtn');
        const more = await o.lines('#ctxMenu');
        eq([...inBar, ...more.filter((x) => x !== '—')].filter((x) => all.includes(x)).sort(), [...all].sort(), `the areas at ${w}`);
        expect(more.includes('Tags') && more.includes('Unplaced'), `Tags and Unplaced aren’t under More at ${w}: ${q(more)}`);
        expect(await o.is(`(() => { const r = document.querySelector('#ctxMenu').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= document.querySelector('#lensBar').getBoundingClientRect().top + 2; })()`), `More’s list lies over the bar or outside the window at ${w}`);
        if (w === 1400) await o.shot(panel ? 'more-panel' : 'more');
        await b.key('Escape');
      } else eq(inBar, all, `no More at ${w}, but not everything is there`);
      seen[`${panel ? 'p' : ''}${w}`] = inBar.length;
    }
  }
  expect(seen[1400] === 5 && seen[640] < 5 && seen.p1400 >= 4, `how many fit: ${q(seen)}`);
  // An area that is under More still says where you are.
  await b.key('Escape');
  await b.setSize(520, 760);
  await sleep(200);
  await o.go('map');
  await o.until(`!document.querySelector('#mapWin').hidden`, 'the map from More');
  eq((await barNow(b)).on, ['More'], 'an area under More');
  await b.click('#moreBtn');
  eq(await b.ev(`[...document.querySelectorAll('#ctxMenu [aria-current="page"]')].map((x) => x.dataset.ctx)`), ['map'], 'lit under More');
  await b.key('Escape');
  await o.go('time');
  await b.setSize(1400, 900);
  await sleep(250); // (More moves with the width)
  // Tags and Unplaced open from More, with the keyboard in them, and give it back to More.
  await b.click('#moreBtn');
  await b.click('#ctxMenu [data-ctx="tags"]');
  await o.until(`!!document.querySelector('#popover .tag-cloud')`, 'Tags');
  await b.key('Escape');
  await o.until(`document.querySelector('#popover').hidden && document.activeElement.id === 'moreBtn'`, 'the keyboard isn’t back on More');
  await b.click('#moreBtn');
  await b.click('#ctxMenu [data-ctx="unplaced"]');
  await o.until(`!!document.querySelector('#popover .unplaced')`, 'Unplaced');
  await b.key('Escape');
  // From a library, Tags and Unplaced show on the timeline: the library closes.
  await o.go('library');
  await b.click('#moreBtn');
  await b.click('#ctxMenu [data-ctx="tags"]');
  await o.until(`document.querySelector('#libPanel').hidden && !!document.querySelector('#popover .tag-cloud')`, 'Tags from a library');
  await b.key('Escape');
  // Nothing for More: no button. Numbers in the thousands change nothing about the words.
  await b.ev(`(__allmylifeUndo.change((d) => { for (const e of d.events) { if (!e.start) e.start = '2020-01-01'; e.tags = []; } }, 'No tags'), 1)`);
  await sleep(200);
  expect(!(await barNow(b)).words.includes('More'), 'More is there with nothing in it');
  await b.ev(`(__allmylifeUndo.change((d) => { for (let i = 0; i < 10000; i++) d.people.push({ id: 'many' + i, name: 'Person ' + i }); }, 'Many people'), 1)`);
  await sleep(500);
  const many = await barNow(b);
  expect(!many.cut.length && !many.words.includes('(none)'), `with 10,000 people: ${q(many)}`);
}, { tweak: (d) => { d.events.push({ id: 'ga_un', layerId: d.layers[0].id, title: 'Some day', start: '', end: '', tags: ['sea'], photos: [], links: [], notes: '' }); } });

// ── 8. People in a window
const LONG = 'Zoë 🎈 Åström-de la Cruz y Villanueva García of the very long names';
const peopleWin = check('peoplewin', async (b, o) => {
  await o.go('people');
  await o.until(`!document.querySelector('#peopleWin').hidden`, 'People');
  eq(await o.open(), ['peopleWin'], 'only the window');
  const n = (await o.data()).people.length;
  eq(await b.ev(`document.querySelectorAll('#peopleWin [data-pp-open]').length`), n, 'everyone is there');
  expect(await o.is(`document.activeElement === document.querySelector('#peopleWin [data-pp-q]')`), 'the keyboard isn’t in the find box');
  await o.shot('list');
  // One person: beside the list, which stays; the timeline under it isn't greyed.
  await b.ev(`(document.querySelector('#peopleWin [data-pp-open="ga_ar"]').click(), 1)`);
  await o.until(`/ليلى/.test(document.querySelector('#pplPanel').textContent)`, 'an Arabic name');
  eq([await o.open(), await b.ev(`document.querySelectorAll('#peopleWin [data-pp-open]').length`)], [['peopleWin', 'pplPanel'], n], 'the list beside the person');
  expect(await o.is(`document.querySelector('#filterBar').hidden`), 'looking at someone greyed the timeline underneath');
  eq(await b.ev(`document.querySelector('#peopleWin [data-pp-open][aria-current="true"]').dataset.ppOpen`), 'ga_ar', 'the open person isn’t marked in the list');
  const who = await b.ev(`(() => { const d = __allmylifeUndo.data(); const c = new Map(); for (const e of d.events) for (const p of e.people || []) if (e.start) c.set(p, (c.get(p) || 0) + 1); return [...c].sort((a, b) => b[1] - a[1])[0][0]; })()`);
  await b.ev(`(document.querySelector('#peopleWin [data-pp-open="${who}"]').click(), 1)`);
  await o.until(`!!document.querySelector('#pplPanel [data-pp-ev]')`, 'their story');
  await o.shot('person');
  // Esc closes the person first, then the window.
  await b.key('Escape');
  await o.until(`document.querySelector('#pplPanel').hidden`, 'Esc on the person');
  eq([await o.open(), await b.ev(`document.activeElement.dataset.ppOpen || ''`)], [['peopleWin'], who], 'after Esc the keyboard is on them in the list');
  // Show on timeline: the window goes, they stay beside the timeline, lit up.
  await b.ev(`(document.querySelector('#peopleWin [data-pp-open="${who}"]').click(), 1)`);
  await b.click('#pplPanel [data-pp-showtl]');
  await o.until(`document.querySelector('#peopleWin').hidden && !document.querySelector('#pplPanel').hidden && !document.querySelector('#filterBar').hidden`, 'Show on timeline');
  eq((await barNow(b)).on, ['Timeline'], 'the bar beside a person');
  await o.shot('beside');
  // A memory of theirs, chosen in the window, opens on the timeline with the person still beside it.
  await b.ev(`(document.querySelector('#pplPanel [data-pp-all]').click(), 1)`);
  await o.until(`!document.querySelector('#peopleWin').hidden`, 'All people');
  await b.ev(`(document.querySelector('#peopleWin [data-pp-open="${who}"]').click(), 1)`);
  await o.until(`!!document.querySelector('#pplPanel [data-pp-ev]')`, 'their story again');
  await b.ev(`(document.querySelector('#pplPanel [data-pp-ev]').click(), 1)`);
  await o.until(`document.querySelector('#peopleWin').hidden && !document.querySelector('#pplPanel').hidden`, 'a memory from their story');
  await o.until(`!document.querySelector('#popover').hidden || !document.querySelector('#daySheet').hidden`, 'its card');
  await b.key('Escape');
  await o.go('people');
  await o.until(`!document.querySelector('#peopleWin').hidden`, 'back to People');
  // Add someone, with a name that is long and full of accents; deleting them closes only the side.
  await b.ev(`(document.querySelector('#pplPanel').hidden || document.querySelector('#pplPanel [data-pp-close]').click(), 1)`);
  await b.click('#peopleWin [data-pp-add]');
  await b.ev(`(() => { const i = document.querySelector('#peopleWin [name="newname"]'); i.value = ${q(LONG)}; i.form.requestSubmit(); return 1; })()`);
  await o.until(`!!document.querySelector('#pplPanel .pp-form')`, 'their form');
  await o.shot('edit');
  await o.undo();
  await o.until(`document.querySelector('#pplPanel').hidden && !document.querySelector('#peopleWin').hidden`, 'someone who is gone stays beside the list');
  // Nobody found, a small window (one person covers the list), and × of the window.
  await b.setSize(700, 620);
  await sleep(200);
  await b.ev(`(document.querySelector('#peopleWin [data-pp-open="${who}"]').click(), 1)`);
  await sleep(200);
  expect(await o.is(`(() => { const p = document.querySelector('#pplPanel').getBoundingClientRect(); const w = document.querySelector('#peopleWin .pw-body').getBoundingClientRect(); return p.left >= w.left - 1 && p.right <= w.right + 1 && p.bottom <= w.bottom + 1 && p.width > 300; })()`), 'one person in a small window');
  await b.click('#pplPanel [data-pp-close]');
  await b.click('#peopleWin [data-win-close]');
  await o.until(`document.querySelector('#peopleWin').hidden`, '×');
  eq(await b.ev(`document.querySelector('#timeline').inert`), false, 'the timeline is asleep after ×');
  await b.setSize(1400, 900);
  // No people at all: says what to do. 10,000 of them: opens within two seconds.
  await b.ev(`(__allmylifeUndo.change((d) => { d.people = []; for (const e of d.events) e.people = []; }, 'No people'), 1)`);
  await o.go('people');
  await o.until(`/No people yet/.test(document.querySelector('#peopleWin').textContent)`, 'no people');
  expect(await o.is(`innerWidth - document.querySelector('#peopleWin [data-win-close]').getBoundingClientRect().right < 40`), 'without people the buttons at the top left their corner');
  await o.shot('empty');
  await o.go('time');
  await b.ev(`(__allmylifeUndo.change((d) => { for (let i = 0; i < 10000; i++) d.people.push({ id: 'many' + i, name: 'Person ' + i }); }, 'Many people'), 1)`);
  const ms = await b.ev(`(async () => { const t = performance.now(); document.querySelector('#lensBar [data-area="people"]').click(); document.querySelector('#peopleWin').getBoundingClientRect(); await new Promise((r) => requestAnimationFrame(() => setTimeout(r))); return Math.round(performance.now() - t); })()`);
  expect(ms < 2000, `People took ${ms} ms with 10,000 people`);
}, { tweak: (d) => { d.people.push({ id: 'ga_ar', name: 'ليلى حداد' }); } });

// ── 8. The map in a window
const mapWin = check('mapwin', async (b, o) => {
  // A slow map: what is chosen meanwhile stays, the map never opens late over it.
  await b.ev(`(() => { const f = window.fetch; window.gaHold = []; window.fetch = (u, ...a) => /map\\//.test(String(u && u.url || u)) ? new Promise((r) => window.gaHold.push(r)).then(() => f(u, ...a)) : f(u, ...a); return 1; })()`);
  await o.go('map');
  await o.until(`!document.querySelector('#mapWin').hidden`, 'the map’s window opens at once');
  await o.go('people');
  await b.ev(`(window.gaHold.splice(0).forEach((r) => r()), 1)`);
  await sleep(1200);
  await b.ev(`(window.gaHold.splice(0).forEach((r) => r()), window.gaHold.push = (r) => r(), 1)`);
  await sleep(1200);
  eq([await o.open(), await b.ev(`document.querySelectorAll('.map-view').length ? 'a map' : 'no map'`)], [['peopleWin'], 'no map'], 'a map that came late');
  await o.go('map');
  await o.until(`document.querySelectorAll('#mapWin .m-pin').length > 0`, 'the pins', 15000);
  eq(await o.open(), ['mapWin'], 'only the map');
  expect(await o.is(`document.querySelector('#modal').hidden`), 'the map is still a dialog');
  await o.shot('places');
  const first = await b.ev(`document.querySelector('#mapWin .md-place').dataset.key`);
  // One place: beside the map. The places stay under it, the picked one marked, and the cards are whole.
  await b.click('#mapWin .md-place');
  await o.until(`document.querySelectorAll('#mapWin .map-place .md-card').length > 1`, 'the place’s memories');
  const st = await b.ev(`(() => { const s = document.querySelector('.map-place').getBoundingClientRect(); const m = document.querySelector('#mapWin .map-stage').getBoundingClientRect(); const c = [...document.querySelectorAll('.map-place .md-card')].slice(0, 2).map((x) => x.getBoundingClientRect()); return { beside: s.left >= m.right - 1 && s.width >= 300 && s.width <= 460, whole: c.every((r) => r.left >= s.left && r.right <= s.right + 0.5), chips: document.querySelectorAll('#mapWin .md-place').length > 1, on: [...document.querySelectorAll('#mapWin .md-place[aria-current="true"]')].map((x) => x.dataset.key) }; })()`);
  eq(st, { beside: true, whole: true, chips: true, on: [first] }, 'a place beside the map');
  await o.shot('place');
  // Another place from under the map swaps the side; Esc closes the side, then the map.
  await b.click('#mapWin .md-place:nth-child(2)');
  await sleep(300);
  expect((await b.ev(`document.querySelector('#mapWin .md-place[aria-current="true"]').dataset.key`)) !== first, 'the second place');
  await b.key('Escape');
  await o.until(`!document.querySelector('#mapWin .map-place') || document.querySelector('#mapWin .map-place').hidden`, 'Esc on a place');
  eq(await o.open(), ['mapWin'], 'Esc closed the map too');
  // Undo and an edit while it is open: the pins follow; a picked place that has gone closes its side.
  await b.ev(`(document.querySelector('#mapWin .md-place[data-key="ga"], #mapWin .md-place').click(), 1)`);
  const key = await b.ev(`document.querySelector('#mapWin .md-place[aria-current="true"]').dataset.key`);
  const pins = await b.ev(`document.querySelectorAll('#mapWin .m-pin').length`);
  await b.ev(`(__allmylifeUndo.change((d) => { const name = document.querySelector('#mapWin .md-place[aria-current="true"] span').textContent; for (const e of d.events) if (e.place && e.place.name.includes(name)) delete e.place; }, 'No place'), 1)`);
  await o.until(`document.querySelectorAll('#mapWin .m-pin').length === ${pins - 1}`, 'the pins after an edit');
  expect(await o.is(`!document.querySelector('#mapWin .map-place') || document.querySelector('#mapWin .map-place').hidden`), 'the side of a place that has gone');
  await o.undo();
  await o.until(`document.querySelectorAll('#mapWin .m-pin').length === ${pins}`, 'the pins after Undo');
  // The keys of the timeline do nothing behind it.
  const v = await b.ev(`document.querySelector('#axis').innerHTML.length`);
  await b.key('ArrowRight');
  await b.key('f');
  eq(await b.ev(`document.querySelector('#axis').innerHTML.length`), v, 'the timeline moved behind the map');
  // A memory: on the timeline, with the way back to the same place.
  await b.ev(`(document.querySelector('#mapWin .md-place[data-key=' + JSON.stringify(${q(key)}) + ']').click(), 1)`);
  await b.ev(`(document.querySelector('.map-place .md-card').click(), 1)`);
  await o.until(`document.querySelector('#mapWin').hidden && !!document.querySelector('[data-map-back]')`, 'the way back');
  await b.ev(`(document.querySelector('[data-map-back]').click(), 1)`);
  await o.until(`!!document.querySelector('.map-place .md-card.on')`, 'back at the place');
  // Small: the place covers the map, its × is in reach, the bar stays.
  await b.setSize(640, 560);
  await sleep(300);
  eq(await barFree(b), [], 'the bar in a small map');
  expect(await o.is(`(() => { const r = document.querySelector('.map-place [data-back]').getBoundingClientRect(); const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return at && !!at.closest('[data-back]'); })()`), '× of the place is out of reach');
  await b.setSize(760, 640); // the side covers part of the map: the pin moves out from under it
  await sleep(300);
  eq(await b.ev(`(() => { const p = document.querySelector('#mapWin .m-pin.on').getBoundingClientRect(); const s = document.querySelector('.map-place').getBoundingClientRect(); const x = p.left + p.width / 2; return x > 0 && x < s.left; })()`), true, 'the picked pin is in sight beside its place in a small window');
  await b.setSize(1400, 900);
  // Choosing a place for a memory is still a small window over its form.
  await o.go('time');
  await b.ev(`(__allmylifeUndo.change((d) => { for (const e of d.events) delete e.place; }, 'No places'), 1)`);
  await o.go('map');
  await o.until(`/No places yet/.test(document.querySelector('#mapWin').textContent)`, 'a map without places');
  await o.shot('empty');
});

// ── 40. On this day, always
const otdAlways = check('otdalways', async (b, o) => {
  const today = await b.ev(`(() => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((x) => String(x).padStart(2, '0')).join('-'); })()`);
  const day = (n) => { const d = new Date(`${today}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const back = (n, years) => `${+day(n).slice(0, 4) - years}${day(n).slice(4)}`;
  const long = (n) => new Date(`${day(n)}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
  // A life with memories one day ago, three days ago and two days ahead, none today.
  await b.ev(`(__allmylifeUndo.change((d) => { const l = d.layers[0].id; const mk = (id, start, title) => ({ id, layerId: l, title, start, end: '', photos: [], links: [], notes: '' }); d.events = [mk('n1', ${q(back(-1, 3))}, 'مرحبا'), mk('n2', ${q(back(-3, 2))}, 'Café 🎈'), mk('n3', ${q(back(-3, 5))}, 'Two'), mk('n4', ${q(back(2, 4))}, 'Soon')]; d.chapters = []; }, 'Few'), 1)`);
  await b.click('#exploreBtn');
  eq(await b.ev(`document.querySelector('#ctxMenu [data-ctx="otd"]').textContent.replace(/\\s+/g, ' ').trim()`), 'On this dayT', 'the line on a day without memories');
  await b.click('#ctxMenu [data-ctx="otd"]');
  await o.until(`!document.querySelector('#otdPanel').hidden`, 'On this day');
  eq(await b.ev(`[...document.querySelectorAll('#otdPanel [data-otd-go]')].map((x) => x.textContent.replace(/\\s+/g, ' ').trim())`), [`Yesterday · ${long(-1)} · 1 memory`, `${long(2)} · 1 memory`, `${long(-3)} · 2 memories`], 'the nearest days, nearest first');
  const text = await o.text('#otdPanel');
  eq(text.match(/Nothing from earlier years/g).length, 1, 'how often it says that nothing is there');
  expect(/Nearest days with memories/.test(text) && /Add a memory for today/.test(text), `the panel says “${text}”`);
  await o.shot('empty');
  // The first day is the way on; from there the day itself is Today.
  await b.click('#otdPanel [data-otd-go]');
  await o.until(`/مرحبا/.test(document.querySelector('#otdPanel').textContent)`, 'yesterday');
  // A day far from today: no "Yesterday" for the day before it.
  await b.ev(`(__allmylifeOnThisDay.open(${q(day(-2).slice(5))}), 1)`);
  await sleep(200);
  const near = await b.ev(`[...document.querySelectorAll('#otdPanel [data-otd-go]')].map((x) => x.textContent.replace(/\\s+/g, ' ').trim())`);
  eq(near.slice(0, 2), [`${long(-3)} · 2 memories`, `Yesterday · ${long(-1)} · 1 memory`], 'the days around another day: as near, the earlier one first');
  await b.key('Escape');
  // With memories today, Explore says how many.
  await b.ev(`(__allmylifeUndo.change((d) => { d.events.push({ id: 'n5', layerId: d.layers[0].id, title: 'Today', start: ${q(back(0, 4))}, end: '', photos: [], links: [], notes: '' }); }, 'One today'), 1)`);
  if (today.slice(5) !== '02-29') {
    await b.click('#exploreBtn');
    eq(await b.ev(`document.querySelector('#ctxMenu [data-ctx="otd"]').textContent.replace(/\\s+/g, ' ').trim()`), 'On this day1T', 'the line on a day with a memory');
    await b.key('Escape');
  }
  // Nothing at all in this life: no list of days, only how to begin.
  await b.ev(`(__allmylifeUndo.change((d) => { d.events = []; }, 'Nothing'), 1)`);
  await b.ev(`(__allmylifeOnThisDay.open(), 1)`);
  await sleep(200);
  eq(await b.ev(`[document.querySelectorAll('#otdPanel [data-otd-go]').length, /Nearest days/.test(document.querySelector('#otdPanel').textContent), !!document.querySelector('#otdPanel [data-otd-add]')]`), [0, false, true], 'an empty life');
});

// ── What Astra and Sol found on 30 Dec 2026, each on its own: one that fails doesn't stop the others.
const aroundFaults = check('aroundfaults', async (b, o) => {
  const bad = [];
  const size = async (w, h) => { await b.setSize(w, h); await sleep(250); }; // (the bar's buttons move with the width)
  const one = process.env.ALLMYLIFE_FAULT; // (one of them alone: ALLMYLIFE_FAULT=14)
  let ran = 0;
  const that = async (name, fn) => {
    if (one && name.split(' ')[0] !== one) return;
    ran++;
    await size(1400, 900);
    try { await fn(); } catch (e) { bad.push(`${name}: ${e.message}`); }
    for (let i = 0; i < 6 && (await o.is(`!document.querySelector('#ctxMenu').hidden || !document.querySelector('#menu').hidden || !document.querySelector('#popover').hidden || !document.querySelector('#modal').hidden`)); i++) await b.key('Escape');
    await b.ev(`(document.querySelector('#lensBar [data-area="time"]').click(), 1)`);
    await b.ev(`(document.querySelector('#lensBar [data-area="time"]').click(), 1)`);
    await b.ev(`(() => { const x = document.querySelector('#filterBar:not([hidden]) [data-fb="clear"], #filterBar:not([hidden]) .x'); if (x) x.click(); document.querySelector('#fitBtn').click(); return 1; })()`);
    await sleep(500);
  };
  const type = async (sel, words) => { await b.ev(`(() => { const i = document.querySelector(${q(sel)}); i.focus(); i.value = ${q(words)}; i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`); };
  const areaIs = (win) => o.until(`!document.querySelector('#${win}').hidden`, `${win} didn’t open`);
  const pins = () => o.until(`document.querySelectorAll('#mapWin .m-pin').length > 0`, 'the pins', 15000);
  const person = async (id) => {
    await o.go('people');
    await areaIs('peopleWin');
    await b.ev(`(document.querySelector('#peopleWin [data-pp-open="${id}"]').click(), 1)`);
    await o.until(`!document.querySelector('#pplPanel').hidden && !!document.querySelector('#pplPanel .pp-page')`, 'their profile');
  };
  // The middle of each of these is that very thing, not something that lies over it.
  const covered = (sel) => b.ev(`[...document.querySelectorAll(${q(sel)})].filter((x) => x.getClientRects().length).filter((x) => { const r = x.getBoundingClientRect(); return ![[r.left + 3, r.top + r.height / 2], [r.right - 3, r.top + r.height / 2]].every(([x1, y1]) => { const at = document.elementFromPoint(x1, y1); return at && x.contains(at); }); }).map((x) => x.textContent.trim() || x.getAttribute('aria-label'))`);

  await that('1 Undo that empties a map whose list of places was scrolled', async () => {
    await b.ev(`(__allmylifeUndo.change((d) => { for (const e of d.events) delete e.place; }, 'No places'), 1)`);
    await b.ev(`(__allmylifeUndo.change((d) => { for (let i = 0; i < 300; i++) d.events.push({ id: 'pl' + i, layerId: d.layers[0].id, title: 'P' + i, start: '2010-01-01', end: '', photos: [], links: [], notes: '', place: { name: 'Town ' + i + ', الشارع', lat: -50 + i / 3, lon: i / 2, cc: '' } }); }, 'Many places'), 1)`);
    await o.go('map');
    await pins();
    await b.ev(`(document.querySelector('#mapWin .md-places').scrollTop = 400, 1)`);
    const f = await b.ev('__allmylifeUndo.steps().future');
    await o.undo();
    await sleep(200);
    eq([await b.ev('__allmylifeUndo.steps().future'), await o.is(`/No places yet/.test(document.querySelector('#mapWin').textContent)`)], [f + 1, true], 'Redo, and the map');
    await o.undo();
  });
  await that('2 a slow profile picture and what is typed meanwhile', async () => {
    await person('ga_ar');
    await b.click('#pplPanel [data-pp-edit]');
    await o.until(`!!document.querySelector('#pplPanel .pp-form')`, 'the form');
    await b.ev(`(async () => { const c = document.createElement('canvas'); c.width = c.height = 40; c.getContext('2d').fillRect(0, 0, 40, 40); const f = await new Promise((r) => c.toBlob((x) => r(new File([x], 'صورة 🎈.png', { type: 'image/png' })))); const real = window.__fetch = window.fetch; const gate = new Promise((r) => (window.__go = r)); window.fetch = async (u, ...a) => { if (/photo/.test(String(u.url || u)) && ((a[0] || {}).method || 'GET') !== 'GET') await gate; return real(u, ...a); }; const d = new DataTransfer(); d.items.add(f); const i = document.querySelector('#pplPanel [data-pp-file]'); i.dataset.kind = 'photo'; i.files = d.files; i.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
    await b.click('#pplPanel [data-pp-done]');
    await b.click('#pplPanel [data-pp-edit]');
    await o.until(`!!document.querySelector('#pplPanel [name="notes"]')`, 'the form again');
    await sleep(200);
    await b.ev(`(window.__keep = document.querySelector('#pplPanel [name="notes"]'), 1)`);
    // A letter every 100 ms, so nothing of it is saved yet when the picture comes.
    await b.ev(`(async () => { const i = window.__keep; i.focus(); window.__go(); window.fetch = window.__fetch; let w = ''; for (const ch of 'met in Beirut, 2009') { w += ch; i.value = w; i.dispatchEvent(new Event('input', { bubbles: true })); await new Promise((r) => setTimeout(r, 100)); } return 1; })()`);
    await sleep(900);
    eq(await b.ev(`(() => { const p = __allmylifeUndo.data().people.find((x) => x.id === 'ga_ar'); return [p.notes, !!p.photo, document.activeElement === window.__keep, !!document.querySelector('#pplPanel [data-pp-photo="photo"] img')]; })()`), ['met in Beirut, 2009', true, true, true], 'the notes, the picture, the keyboard, the picture in the form');
  });
  // Someone whose memories are far apart, with the timeline zoomed in between them.
  await b.ev(`(__allmylifeUndo.change((d) => { const mk = (id, start) => ({ id, layerId: d.layers[1].id, title: 'Far ' + id, start, end: '', photos: [], links: [], notes: '', people: ['ga_far'], place: { name: 'Oslo, Norway', lat: 59.91, lon: 10.75, cc: 'NO' } }); d.people.push({ id: 'ga_far', name: 'Far Away' }); d.events.push(mk('far1', '1991-05-05'), mk('far2', '2025-05-05')); }, 'Far'), 1)`);
  await that('3 a memory from someone’s story, outside what the timeline shows', async () => {
    for (let i = 0; i < 6; i++) await b.click('#zoomIn');
    await sleep(500);
    await person('ga_far');
    await b.ev(`(document.querySelector('#pplPanel [data-pp-ev="far1"]').click(), 1)`);
    await sleep(1500);
    expect(await o.is(`!document.querySelector('#popover').hidden && /Far far1/.test(document.querySelector('#popover').textContent)`), 'its card didn’t open');
  });
  await that('4 another area while the timeline still glides to a memory', async () => {
    for (const [from, sel] of [['people', '#pplPanel [data-pp-ev="far1"]'], ['map', '.map-place .md-card[data-ev="far1"]']]) {
      for (let i = 0; i < 6; i++) await b.click('#zoomIn');
      if (from === 'people') await person('ga_far');
      else {
        await o.go('map');
        await pins();
        await b.ev(`([...document.querySelectorAll('#mapWin .md-place')].find((x) => /Oslo/.test(x.title)).click(), 1)`);
        await o.until(`!!document.querySelector(${q(sel)})`, 'its card at the side');
      }
      await b.ev(`(document.querySelector(${q(sel)}).click(), setTimeout(() => document.querySelector('#lensBar [data-area="library"]').click(), 120), 1)`);
      await sleep(1200);
      eq([await o.open(), await o.is(`document.querySelector('#popover').hidden`)], [['libPanel'], true], `from ${from}: the Entertainment Library, and no card`);
      await o.go('time');
      // On this day and What can I do? are no areas, but take the timeline's place too.
      for (const [name, js, there] of [['On this day', `__allmylifeOnThisDay.open()`, '#otdPanel'], ['What can I do?', `document.querySelector('#menu [data-act="whatcan"]').click()`, '#whatWin']]) {
        for (let i = 0; i < 6; i++) await b.click('#zoomIn');
        await person('ga_far');
        await b.ev(`(document.querySelector('#pplPanel [data-pp-ev="far1"]').click(), setTimeout(() => { ${js}; }, 120), 1)`);
        await sleep(1200);
        eq([await o.is(`!document.querySelector('${there}').hidden`), await o.is(`document.querySelector('#popover').hidden`)], [true, true], `${name} open, and no card`);
        await b.key('Escape');
        await sleep(200);
        await o.go('time');
      }
    }
  });
  await that('5 a name typed under Add person', async () => {
    const val = () => b.ev(`(() => { const f = document.querySelector('#peopleWin [data-pp-addform]'); return f && !f.hidden ? f.elements.newname.value : '(no box)'; })()`);
    await o.go('people');
    await areaIs('peopleWin');
    await b.click('#peopleWin [data-pp-add]');
    await type('#peopleWin [name="newname"]', 'سلمى 🎈');
    await b.click('#peopleWin [data-pp-add]');
    eq(await val(), 'سلمى 🎈', 'Add person pressed again');
    await b.ev(`(document.querySelector('#peopleWin [data-pp-open="ga_ar"]').click(), 1)`);
    await sleep(200);
    eq(await val(), 'سلمى 🎈', 'someone opened meanwhile');
    await o.go('map');
    await o.go('people');
    eq(await val(), 'سلمى 🎈', 'another area and back');
    await sleep(150);
    await b.type(' ');
    await o.go('map');
    await o.go('people');
    await sleep(150);
    await b.type('B');
    eq([await val(), await o.is(`document.activeElement.name === 'newname'`)], ['سلمى 🎈 B', true], 'going on with the name after another area');
    await b.key('Escape');
    eq([await val(), await o.open()], ['(no box)', ['peopleWin']], 'Esc cancels it');
    await o.go('map');
    await o.go('people');
    eq(await val(), '(no box)', 'cancelled for good');
    // Start over is another life: the name was meant for the one before.
    await b.click('#peopleWin [data-pp-add]');
    await b.type('Of the old life');
    await o.go('time');
    await b.ev(`(document.querySelector('#menu [data-act="settings"]').click(), 1)`);
    await o.until(`!!document.querySelector('#modal [data-erase]')`, 'Settings');
    await o.press('#modal [data-erase]');
    await o.until(`!!document.querySelector('#modal [data-backup]')`, 'Start over');
    await b.ev(`(() => { const c = document.querySelector('#modal [data-backup]'); if (c.checked) c.click(); return 1; })()`);
    await o.press('#modal [data-yes]');
    await o.until(`__allmylifeUndo.data().events.length < 5`, 'started over');
    await o.go('people');
    eq(await val(), '(no box)', 'after Start over');
    await o.go('time');
    await o.undo();
    await o.until(`__allmylifeUndo.data().people.some((p) => p.id === 'ga_ar')`, 'undone');
  });
  await that('6 the keyboard behind a panel that covers the list', async () => {
    await size(700, 620);
    await person('ga_ar');
    expect(await o.is(`!!document.querySelector('#peopleWin [data-pp-open]').closest('[inert]')`), 'the list under someone takes the keyboard');
    await size(1400, 900);
    await sleep(250);
    expect(await o.is(`!document.querySelector('#peopleWin [data-pp-open]').closest('[inert]')`), 'the list beside someone is asleep');
    await size(700, 620);
    await sleep(250);
    // Made smaller with the keyboard on something the panel then covers.
    await size(1400, 900);
    await b.ev(`(document.querySelector('#peopleWin [data-pp-open="ga_far"]').focus(), 1)`);
    await size(700, 620);
    await sleep(250);
    expect(await o.is(`document.querySelector('#pplPanel').contains(document.activeElement)`), 'the keyboard is nowhere once the panel covers the list');
    // Typing in the find box shows who it finds.
    await type('#peopleWin [data-pp-q]', 'far');
    await sleep(250);
    eq([await o.open(), await b.ev(`[document.activeElement.matches('[data-pp-q]'), !!document.querySelector('#peopleWin .pw-main').closest('[inert]')]`)], [['peopleWin'], [true, false]], 'finding someone from under a profile');
    await size(600, 620);
    await o.go('map');
    await pins();
    await b.ev(`(document.querySelector('#mapWin .md-place').click(), 1)`);
    await sleep(250);
    expect(await o.is(`!!document.querySelector('#mapWin .md-place').closest('[inert]')`), 'the places under a place take the keyboard');
    await b.key('Escape');
    expect(await o.is(`!document.querySelector('#mapWin .md-place').closest('[inert]')`), 'the places stay asleep');
  });
  await that('7 a color code chosen from the ⋯ menu in an area', async () => {
    for (const a of ['people', 'map', 'library']) {
      await o.go(a);
      await b.click('#menuBtn');
      await b.click('#menu [data-act="colors"]');
      await b.ev(`(document.querySelector('#popover [data-pick]').click(), 1)`);
      await sleep(300);
      eq([await o.open(), await o.is(`document.querySelector('#filterBar').hidden`)], [[], false], `from ${a}`);
      await b.ev(`(document.querySelector('#filterBar .x, #filterBar [data-fb="clear"]').click(), 1)`);
    }
  });
  const enter = async () => { // a real one: it presses the button the keyboard is on
    const k = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 };
    await b.cdp('Input.dispatchKeyEvent', { type: 'keyDown', text: '\r', ...k });
    await b.cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...k });
    await sleep(150);
  };
  const twice = async (x) => {
    await b.click(x);
    expect(await o.is(`!document.querySelector('#ctxMenu').hidden`), `${x} pressed`);
    await b.click(x);
    expect(await o.is(`document.querySelector('#ctxMenu').hidden`), `${x} pressed twice`);
  };
  await that('8 a menu closed by its button, then opened with the keyboard', async () => {
    for (const x of ['#exploreBtn', '#addMore', '#moreBtn']) {
      await b.click(x);
      await b.click(x);
      expect(await o.is(`document.querySelector('#ctxMenu').hidden`), `${x} pressed twice`);
      await enter();
      expect(await o.is(`!document.querySelector('#ctxMenu').hidden`), `${x} with the keyboard`);
      await b.key('Escape');
    }
    // The menus inside the windows and on the bar of picked memories do the same.
    await b.ev(`(__allmylifeUndo.change((d) => { d.titles.push({ id: 'ga_up', kind: 'movie', title: 'Up', year: '2009', ids: {} }); d.events[0].titles = ['ga_up']; }, 'A movie'), 1)`); // (an empty library has no such button)
    await o.go('library');
    await areaIs('libPanel');
    await sleep(400);
    await twice('#libPanel [data-lib-act="add"]');
    await o.go('time');
    await b.ev(`(__allmylifeOnThisDay.multi(__allmylifeUndo.data().events.slice(0, 2).map((e) => e.id)), 1)`);
    await sleep(200);
    for (const k of ['color', 'layer', 'tag']) await twice(`#selBar [data-sb="${k}"]`);
    await b.click('#selBar [data-sb="clear"]');
  });
  await that('9 the keyboard once the map is drawn', async () => {
    await o.go('map');
    await pins();
    await sleep(200);
    expect(await o.is(`document.querySelector('#mapWin').contains(document.activeElement)`), 'it is nowhere');
  });
  await that('10 29 February from the end of the year before', async () => {
    const near = async (day, today) => { await b.ev(`(__allmylifeOnThisDay.open(${q(day)}, ${q(today)}), 1)`); await sleep(200); return b.ev(`[...document.querySelectorAll('#otdPanel [data-otd-go]')].map((x) => x.dataset.otdGo)`); };
    await b.ev(`(__allmylifeUndo.change((d) => { d.events = [{ id: 'leap', layerId: d.layers[0].id, title: 'Leap', start: '2020-02-29', end: '', photos: [], links: [], notes: '' }]; d.chapters = []; }, 'Leap'), 1)`);
    eq([await near('12-31', '2024-12-31'), await near('12-31', '2025-12-31'), await near('03-02', '2024-03-02')], [['2024-02-29'], ['2025-02-28'], ['2024-02-29']], 'the nearest days');
    await b.key('Escape');
    await o.undo();
  });
  await that('12 into a submenu with a slow hand', async () => {
    for (const s of ['import', 'help']) {
      await b.click('#menuBtn');
      await b.hover(`#menu [data-sub="${s}"]`);
      const p = await b.ev(`(() => { const u = document.querySelector('#menu [data-sub="${s}"]').getBoundingClientRect(); const i = document.querySelector('#menu [data-sub="${s}"] + .menu').getBoundingClientRect(); return { from: u.left, to: i.right, y: u.top + u.height / 2 }; })()`);
      expect(p.from - p.to > 0 && p.from - p.to < 20, `where they are: ${q(p)}`);
      for (let x = p.from + 2; x > p.to - 3; x -= 1) await b.hover({ x, y: p.y });
      expect(await o.is(`document.querySelector('#menu [data-sub="${s}"] + .menu').getClientRects().length > 0`), `${s} closed on the way`);
      await b.key('Escape');
      await b.key('Escape');
    }
  });
  await that('13 the window made smaller with a menu open', async () => {
    for (const x of ['#exploreBtn', '#moreBtn']) {
      await b.click(x);
      await size(1100, 700);
      await sleep(300);
      expect(await o.is(`document.querySelector('#ctxMenu').contains(document.activeElement)`), `${x}: its menu is gone, or the keyboard is`);
      const r = await b.ev(`(() => { const m = document.querySelector('#ctxMenu').getBoundingClientRect(); const t = document.querySelector('${x}').getBoundingClientRect(); return { shown: m.width > 0, inside: m.left >= 0 && m.right <= innerWidth - 4 && m.top >= 0 && m.bottom <= innerHeight, gap: Math.round(Math.max(m.top - t.bottom, t.top - m.bottom)) }; })()`);
      expect(!r.shown || (r.inside && r.gap >= 0 && r.gap <= 16), `${x}: ${q(r)}`);
      await b.key('Escape');
      await size(1400, 900);
      await sleep(200);
    }
  });
  await that('14 one place in a small window', async () => {
    for (const [w, h] of [[760, 640], [700, 620], [880, 700]]) {
      await size(w, h);
      await o.go('map');
      await pins();
      await b.ev(`(document.querySelector('#mapWin .md-place').click(), 1)`);
      await sleep(400);
      eq(await covered('#mapWin .map-zoom button'), [], `the map’s buttons at ${w}`);
      expect(await o.is(`[...document.querySelectorAll('#mapWin .md-place')].every((x) => x.getBoundingClientRect().right <= document.querySelector('.map-place').getBoundingClientRect().left)`), `places lie under the panel at ${w}`);
      await o.go('time');
    }
  });
  await that('15 one × at a time where a panel covers its list', async () => {
    const xs = (win) => b.ev(`[...document.querySelectorAll('#${win} .x, #${win} [data-pp-all], #${win} [data-back]')].filter((x) => x.getClientRects().length).map((x) => x.innerText.trim())`);
    await size(700, 620);
    await person('ga_ar');
    eq(await xs('peopleWin'), ['×', 'All people'], 'someone');
    await b.click('#pplPanel [data-pp-all]');
    eq(await o.open(), ['peopleWin'], 'All people');
    await size(600, 620);
    await o.go('map');
    await pins();
    await b.ev(`(document.querySelector('#mapWin .md-place').click(), 1)`);
    await sleep(300);
    eq(await xs('mapWin'), ['×', 'All places'], 'a place');
    await o.shot('narrow-place');
    expect(await o.is(`(() => { const x = document.querySelector('#mapWin .map-place [data-back]'); return x.scrollWidth <= x.clientWidth + 1 && x.querySelector('b').getClientRects().length === 1 && x.querySelector('b').getBoundingClientRect().height < 30; })()`), '“All places” takes two lines or is cut');
    await b.click('#mapWin .map-place [data-back]');
    expect(await o.is(`document.querySelector('#mapWin .map-place').hidden && !document.querySelector('#mapWin').hidden`), 'All places');
  });
  await that('16 the form of someone with a long name', async () => {
    await b.ev(`(__allmylifeUndo.change((d) => { d.people.push({ id: 'ga_long', name: ${q(LONG)} }); }, 'Long'), 1)`);
    await person('ga_long');
    await b.click('#pplPanel [data-pp-edit]');
    await sleep(200);
    expect(await o.is(`(() => { const x = document.querySelector('#pplPanel [data-pp-done]'); return x.getBoundingClientRect().height < 34 && x.scrollWidth <= x.clientWidth + 1; })()`), 'the way back takes two lines or is cut');
  });
  await that('17 a map without places', async () => {
    await b.ev(`(__allmylifeUndo.change((d) => { for (const e of d.events) delete e.place; }, 'No places'), 1)`);
    await o.go('map');
    await o.until(`/No places yet/.test(document.querySelector('#mapWin').textContent)`, 'no places');
    expect(await o.is(`!/click a pin/.test(document.querySelector('#mapWin .map-hint').textContent) || document.querySelector('#mapWin .map-hint').hidden`), 'it says to click a pin');
    eq((await o.text('#mapWin')).match(/Add (a place|one|places)/g).length, 1, 'how often it says to add a place');
    await o.undo();
  });
  await that('19 a snapshot closed and opened again at once', async () => {
    await b.ev(`(window.__drawn = 0, window.__blob = window.__blob || HTMLCanvasElement.prototype.toBlob, HTMLCanvasElement.prototype.toBlob = function (fn, ...a) { return window.__blob.call(this, (x) => { fn(x); window.__drawn++; }, ...a); }, window.__saves = 0, HTMLAnchorElement.prototype.click = function () { if (this.download) window.__saves++; }, 1)`);
    const snap = `(document.querySelector('#exploreBtn').click(), document.querySelector('#ctxMenu [data-ctx="snap"]').click())`;
    await b.ev(`(${snap}, document.querySelector('#modal [data-close]').click(), ${snap}, 1)`);
    await o.until(`!!document.querySelector('#modal [data-dl]:not([disabled])')`, 'the snapshot', 15000);
    await o.until(`window.__drawn > 1`, 'both pictures are drawn', 20000);
    await sleep(300);
    await b.ev(`(document.querySelector('#modal [data-dl]').click(), 1)`);
    eq(await b.ev(`window.__saves`), 1, 'how often it is saved');
  });
  await that('20 Undo in the ⋯ menu, when the same step took in more meanwhile', async () => {
    await b.ev(`(__allmylifeUndo.change((d) => { d.people.find((p) => p.id === 'ga_ar').how = 'At sea'; }, 'Edit ليلى', 'person:x'), 1)`);
    await b.click('#menuBtn');
    await b.ev(`(__allmylifeUndo.change((d) => { d.people.find((p) => p.id === 'ga_ar').phone = '123'; }, 'Add ليلى’s phone', 'person:x'), 1)`);
    await b.click('#menu [data-act="undo"]');
    await sleep(300);
    eq(await b.ev(`(() => { const p = __allmylifeUndo.data().people.find((x) => x.id === 'ga_ar'); return [p.how, p.phone]; })()`), ['At sea', '123'], 'what is still there');
    await o.undo();
  });
  await that('21 the keyboard after a window that Explore opened', async () => {
    await b.click('#exploreBtn');
    await b.click('#ctxMenu [data-ctx="stats"]');
    await o.until(`!document.querySelector('#modal').hidden`, 'Your life in numbers');
    await b.key('Escape');
    await o.closed('Esc');
    eq(await b.ev(`document.activeElement.id`), 'exploreBtn', 'where it is');
  });
  await that('22 More, when the window gets wide enough for everything', async () => {
    await b.ev(`(__allmylifeUndo.change((d) => { for (const e of d.events) { e.tags = []; if (!e.start) e.start = '2020-01-01'; } }, 'No tags'), 1)`);
    await size(600, 760);
    await sleep(250);
    await b.click('#moreBtn');
    await size(1400, 900);
    await sleep(300);
    expect(await o.is(`document.querySelector('#moreBtn').hidden && document.querySelector('#ctxMenu').hidden`), 'its list stays without it');
    await o.undo();
  });
  await that('23 a day with only a chapter’s anniversary', async () => {
    await b.ev(`(__allmylifeUndo.change((d) => { d.events = [{ id: 'near1', layerId: d.layers[0].id, title: 'Near', start: '2015-06-12', end: '', photos: [], links: [], notes: '' }]; d.chapters = [{ id: 'chx', name: 'Beirut', start: '2010-06-10', end: '2012-01-01', color: '#3f7d78' }]; }, 'Chapter'), 1)`);
    await b.ev(`(__allmylifeOnThisDay.open('06-10', '2026-06-10'), 1)`);
    await sleep(250);
    expect(/Beirut/.test(await o.text('#otdPanel')), 'the chapter');
    eq(await b.ev(`[...document.querySelectorAll('#otdPanel [data-otd-go]')].map((x) => x.dataset.otdGo)`), ['2026-06-12'], 'the nearest days');
    await b.key('Escape');
    await o.undo();
  });
  await that('24 the places under the map', async () => {
    for (const [w, h] of [[1400, 900], [700, 620], [1000, 760]]) {
      await size(w, h);
      await o.go('map');
      await pins();
      await sleep(200);
      const r = await b.ev(`(() => { const l = document.querySelector('#mapWin .md-places').getBoundingClientRect(); return [...document.querySelectorAll('#mapWin .md-place')].map((x) => x.getBoundingClientRect()).filter((x) => x.top < l.bottom - 1 && x.bottom > l.bottom + 1).length; })()`);
      eq(r, 0, `cut through at ${w}`);
      await o.go('time');
    }
  });
  expect(ran, `no fault is called ${one}`);
  expect(!bad.length, bad.join('\n      '));
}, { tweak: (d) => { d.people.push({ id: 'ga_ar', name: 'ليلى حداد' }); } });

// A photo's place changed in another window while the map is open: the map follows.
const mapFresh = check('mapfresh', async (b, o) => {
  const D = require('./library-db.cjs');
  await b.waitFor('__allmylifeUndo.lib && __allmylifeUndo.lib.state().loaded', 12000);
  const rec = (place) => ({ id: 'ga000001', kind: 'photo', origin: 'import:few', file: 'photos/ga000001.jpg', state: 'stored', w: 4, h: 3, bytes: 1000, shows: 1, on_timeline: 1, taken: '2012-06-05T10:00:00', taken_from: 'exif', ...place });
  await b.ev(`(__allmylifeUndo.change((d) => { d.events = []; d.layers.unshift({ id: 'l_ph', name: 'Photos', icon: '', color: '#3f7d78', kind: 'moment', size: 100 }); d.settings.photosLayer = 'l_ph'; }, 'Layer'), __allmylifeUndo.save().then(() => 1))`);
  await D.testOp(b.port, 'write', { by: 'import:few', items: [rec({ place: 'Tripoli, Lebanon', lat: 34.43, lon: 35.84 })] });
  const look = () => b.ev(`(document.dispatchEvent(new Event('visibilitychange')), 1)`);
  await b.ev('__allmylifeUndo.lib.load(false)');
  await b.ev(`__allmylifeUndo.lib.change('Caption', [['set', 'ga000001', 'caption', 'Snow']])`); // a change of its own makes the layer's days
  await o.until(`__allmylifeUndo.data().events.some((e) => e.photosDay)`, 'the day of the photo');
  await o.go('map');
  await o.until(`/Tripoli/.test(document.querySelector('#mapWin .map-drawer').textContent)`, 'Tripoli');
  await b.ev('__allmylifeUndo.save().then(() => 1)');
  await D.testOp(b.port, 'write', { by: 'bg', items: [{ id: 'ga000001', place: 'Byblos, Lebanon', lat: 34.12, lon: 35.65 }] });
  await look();
  await o.until(`/Byblos/.test(document.querySelector('#mapWin .map-drawer').textContent)`, 'the map still has the old place', 4000);
  // The keyboard stays on what it was on, and the pins stay in sight.
  const move = (place, lat, lon) => D.testOp(b.port, 'write', { by: 'bg', items: [{ id: 'ga000001', place, lat, lon }] });
  const says = (name) => o.until(`/${name}/.test(document.querySelector('#mapWin .map-drawer').textContent)`, `the map doesn’t say ${name}`, 4000);
  const on = () => b.ev(`(() => { const x = document.activeElement; return ['data-show-tl', 'data-back', 'data-key', 'data-close'].filter((k) => x.hasAttribute(k)).join() || x.tagName; })()`);
  await b.ev(`(document.querySelector('#mapWin .md-place').click(), document.querySelector('#mapWin [data-show-tl]').focus(), 1)`);
  await D.testOp(b.port, 'write', { by: 'bg', items: [{ id: 'ga000001', caption: 'Rain' }] });
  await look();
  await sleep(1200);
  eq(await on(), 'data-show-tl', 'the keyboard after something changed');
  await b.ev(`(document.querySelector('#mapWin .md-place').focus(), 1)`);
  await move('Lima, Peru', -12.05, -77.04);
  await look();
  await says('Lima');
  eq(await on(), 'data-key', 'the keyboard once its place has gone');
  const seen = () => b.ev(`(() => { const m = document.querySelector('#mapWin .map-svg').getBoundingClientRect(); return [...document.querySelectorAll('#mapWin .m-pin .m-dot')].filter((x) => { const r = x.getBoundingClientRect(); return r.left > m.left && r.right < m.right && r.top > m.top && r.bottom < m.bottom; }).length; })()`);
  eq(await seen(), 1, 'pins in sight');
  // An import that ends while the map is open.
  await move('Oslo, Norway', 59.91, 10.75);
  await b.ev(`(LLLibImport.putBack = async () => ({ already: true }), LLImportDrawer.putBack('import:few', 'x').then(() => 1))`);
  await says('Oslo');
}, { env: { ALLMYLIFE_TEST_HOOKS: '1' }, allowErrors: true }); // (the photo's file isn't there)

module.exports = { aroundFaults, mapFresh, addSplit, explore, areas, barWords, peopleWin, mapWin, otdAlways };
