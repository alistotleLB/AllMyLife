/*
 * The timeline, its layers and the map, from the UX review of 29 Dec 2026 (docs/ARCHITECTURE.md, "Timeline, layers and the map").
 *   npm test -- --only tlnames     names on the timeline are cut only after whole words
 *                 tlkeys      Tab reaches every chapter and layer, Enter opens it, the menu key its menu; "+" beside Chapters
 *                 layerwin    the layer window: name, icon, color, More
 *                 layermenu   the right-click menu of a layer's name (size, order, fold), and the short one of an empty spot
 *                 chaptint    the chapter colors behind the bars are pale
 *                 tlday       an open day: no thin strips, no line through its picture; the count of the Photos row
 *                 tledges     the Whole life strip's years, AGE, and the bar of picked memories
 *                 maptowns    the map: one tag per town, its exact spots under it, "Find a place"
 *                 mappins     one pin per town from afar, a pin per spot from close by
 *                 mapplaces   typed places that need a pin, and memories without a place: filled in from the map
 *                 mapempty    an empty map says so once, over the map, with the button that helps
 *                 townfaults, mapfaults, listfaults, mapdays, linefaults, seenfaults   what the reviews of these points found
 *                 mapagain, lineagain   what the second review found, each on its own (one alone: ALLMYLIFE_FAULT="words of its name")
 */
'use strict';
const { sleep } = require('./browser.cjs');
const { tools } = require('./safekeeping.cjs');
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };
const J = JSON.stringify;
const eq = (got, want, what) => expect(J(got) === J(want), `${what}: ${J(got)} instead of ${J(want)}`);
function more(b, o) {
  return Object.assign(o, {
    // (Drawn before the next step: a row that moves would be pressed where it was.)
    change: (js) => b.ev(`(__allmylifeUndo.change((d) => { ${js} }, 'Made for a check'), new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(1)))))`),
    show: async (a, z) => { await b.ev(`(__allmylifeDayLayer.show(${a}, ${z}), 1)`); await sleep(80); },
    // The right mouse button on an element (or a point).
    right: async (at) => {
      const p = typeof at === 'string' ? await b.ev(`(() => { const r = document.querySelector(${J(at)}).getBoundingClientRect(); return { x: r.x + Math.min(40, r.width / 2), y: r.y + r.height / 2 }; })()`) : at;
      await b.hover(p);
      for (const type of ['mousePressed', 'mouseReleased']) await b.cdp('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'right', clickCount: 1 });
      await sleep(150);
      return p;
    },
    menu: () => b.ev(`document.querySelector('#ctxMenu').hidden ? ['(no menu)'] : [...document.querySelectorAll('#ctxMenu > *')].map((x) => x.matches('hr') ? '-' : x.textContent.trim() + (x.disabled ? ' (off)' : ''))`),
    choose: async (label) => {
      const i = await b.ev(`(() => { const x = [...document.querySelectorAll('#ctxMenu button')].find((x) => x.querySelector('span').textContent.trim() === ${J(label)}); return x ? x.dataset.ci : null; })()`);
      expect(i != null, `the menu has no “${label}”: ${J(await o.menu())}`);
      await b.click(`#ctxMenu [data-ci="${i}"]`);
    },
  });
}
const check = (name, fn, opts = {}) => ({ withDemo, shots }) => withDemo(name, async (b, dir) => {
  await b.setSize(1400, 900);
  await fn(b, more(b, tools(b, shots, name)), dir);
}, opts);

const Y = (y, m = 0, d = 1) => Date.UTC(y, m, d);
// A small life of its own: layers, chapters and memories by name.
const LIFE = `
  d.layers = [{ id: 'la', name: 'Work', glyph: 'work', icon: '', color: '#4f86e8', kind: 'period', size: 48 }, { id: 'lb', name: 'Home', glyph: 'home', icon: '', color: '#e8892d', kind: 'period', size: 32 }, { id: 'lh', name: 'Kept away', glyph: 'star', icon: '', color: '#43a85a', kind: 'moment', size: 32, hidden: true }, { id: 'lc', name: 'Events', glyph: 'star', icon: '', color: '#e2a614', kind: 'moment', size: 32 }];
  d.settings.birth = '1984-03-14';
  d.chapters = [{ id: 'c1', name: 'Growing up in Beirut', start: '1984', end: '2002', ongoing: false, color: '#7b62e0', notes: '' }, { id: 'c2', name: 'University', start: '2002', end: '2006', ongoing: false, color: '#2fae84', notes: '' }];`;
const period = (id, layer, title, start, end) => `d.events.push({ id: '${id}', layerId: '${layer}', title: ${J(title)}, start: '${start}', end: '${end}', notes: '', photos: [], links: [] });`;
const moment = (id, layer, title, start) => `d.events.push({ id: '${id}', layerId: '${layer}', title: ${J(title)}, start: '${start}', end: '', notes: '' });`;

// ── 19. Names
const names = check('tlnames', async (b, o) => {
  const T = { n10: 'A long stay just before',
    n1: 'Saturday job at the bakery on the corner of our street, before school and after it',
    n2: 'Barista on weekends at the station kiosk', n3: 'Junior features writer at the evening newspaper', n4: 'Features editor for the weekend magazine',
    n5: 'Our blue-door place by the harbour with the crooked stairs', n6: 'Donaudampfschifffahrtsgesellschaftskapitänswitwenversammlung',
    n7: 'رحلة طويلة إلى الجبل مع العائلة كلها في الصيف وقبل المدرسة مباشرة بقليل', n8: '🎉🎂 Birthday party in the garden with everyone from the old street and both bands', n9: '東京への長い旅と家族の思い出がたくさん詰まった夏休みの日々とその後の話',
  };
  await o.change(`${LIFE} d.events = [];
    ${period('n1', 'la', T.n1, '1999', '2001')} ${period('n2', 'la', T.n2, '2001', '2003')} ${period('n3', 'la', T.n3, '2003', '2005')} ${period('n4', 'la', T.n4, '2005', '2008')}
    ${period('n5', 'la', T.n5, '2017', '2018')} ${period('n6', 'lb', T.n6, '1999', '2000')} ${moment('n7', 'lc', T.n7, '1994-05-05')} ${moment('n8', 'lc', T.n8, '2004-05-05')} ${period('n9', 'lb', T.n9, '2012', '2013')}`);
  // Every name drawn: the whole name, or whole words of it and "…". Nothing hangs over the edges of the timeline.
  const drawn = () => b.ev(`(() => { const w = document.querySelector('#lanes').getBoundingClientRect(); return [...document.querySelectorAll('#lanes [data-ev]')].map((g) => { const t = g.querySelector('text[font-weight="600"], text[font-weight="500"]:not([font-size="11"])'); const r = t && t.getBoundingClientRect(); const s = g.querySelector('.shape').getBoundingClientRect(); return { id: g.dataset.ev, name: t ? t.textContent : '', x: r ? r.x - w.x : 0, r: r ? r.right - w.x : 0, sx: s.x - w.x, sr: s.right - w.x, under: !!r && r.y > s.bottom - 2, full: g.hasAttribute('data-full') }; }); })()`);
  const whole = (n) => {
    if (!n.name || n.name === T[n.id]) return true;
    // (Arabic ends at its left: a mark after the "…" puts it there.)
    if (!/…\u200f?$/.test(n.name) || (n.id === 'n7') !== n.name.endsWith('\u200f')) return false;
    const kept = n.name.replace(/…\u200f?$/, '');
    const next = T[n.id].slice(kept.length);
    return T[n.id].startsWith(kept) && (/^[\s,]/.test(next) || (['n6', 'n9'].includes(n.id) && kept.length >= 5));
  };
  const G = 176;
  let cut = 0;
  for (const [a, z] of [[1996, 2020], [1980, 2026], [1990, 2010], [2000, 2020], [1998, 2003], [2003, 2019], [1994, 2018]]) {
    await o.show(Y(a), Y(z));
    const list = await drawn();
    if (a === 1996) await o.shot('names');
    if (a === 1996) {
      // A small window: no words over each other.
      await b.setSize(700, 620);
      await sleep(500);
      const over = await b.ev(`(() => { const x = [...document.querySelectorAll('#lanes [data-ev] text')].map((e) => ({ r: e.getBoundingClientRect(), s: e.textContent })).filter((e) => e.r.width); const out = []; x.forEach((p, i) => x.slice(i + 1).forEach((q) => { if (p.r.left < q.r.right - 1 && q.r.left < p.r.right - 1 && p.r.top < q.r.bottom - 5 && q.r.top < p.r.bottom - 5) out.push(p.s + ' / ' + q.s); })); return out; })()`);
      eq(over, [], 'words over each other at 700 px');
      await b.setSize(1400, 900);
      await sleep(500);
    }
    const bad = list.filter((n) => !whole(n));
    expect(!bad.length, `${a}–${z}: cut inside a word: ${J(bad.map((n) => n.name))}`);
    const over = list.filter((n) => n.name && (n.r > 1401 || (n.x < G && n.sr < G)));
    expect(!over.length, `${a}–${z}: a name hangs over the edge of the timeline: ${J(over)}`);
    expect(list.every((n) => !n.name || n.name === T[n.id] || !n.full), 'a cut name says it is whole, so pointing at it shows nothing');
    cut += list.filter((n) => /…\u200f?$/.test(n.name)).length;
  }
  expect(cut >= 8, `only ${cut} names were cut: the check proves nothing`);
  // Far out, bars without room for one whole word show none.
  await o.show(Y(1900), Y(2060));
  expect((await drawn()).every(whole), `far out: ${J(await drawn())}`);
  // The bar at the right edge has its name under it when there is room.
  await o.show(Y(1996), Y(2018, 6));
  const last = (await drawn()).find((n) => n.id === 'n5');
  await o.shot('edge');
  expect(last.name.startsWith('Our blue-door place') && last.r <= 1401, `the bar at the right edge says “${last.name}”`);
  await o.change(period('n10', 'la', 'A long stay just before', '2008', '2017'));
  await o.show(Y(1996), Y(2018, 6));
  const low = (await drawn()).find((n) => n.id === 'n5');
  await o.shot('under');
  expect(low.under && low.name.startsWith('Our') && whole(low) && low.r <= 1401, `with another bar right before it, the last one says “${low.name}”${low.under ? '' : ', beside it'}`);
  await o.undo();
  // Resting the mouse on a cut one gives all of it, its dates and age.
  await o.show(Y(1996), Y(2020));
  await b.hover('#lanes [data-ev="n2"] .shape');
  await sleep(700);
  const tip = await b.ev(`document.querySelector('#tooltip').hidden ? '' : document.querySelector('#tooltip').innerText`);
  expect(tip.includes(T.n2) && /2001/.test(tip) && /age/i.test(tip), `pointing at a cut name says “${tip}”`);
  // Chapters too.
  await o.change(`d.chapters.push({ id: 'c3', name: 'Wandering through Mediterranean harbours', start: '2010', end: '2012', ongoing: false, color: '#e05577', notes: '' }, { id: 'c4', name: 'Now', start: '2019', end: '', ongoing: true, color: '#43a85a', notes: '' });`);
  for (const [a, z] of [[1996, 2020], [1980, 2026], [2009, 2016], [1930, 2030]]) {
    await o.show(Y(a), Y(z));
    const ch = await b.ev(`[...document.querySelectorAll('#chapters [data-ch]')].map((g) => ({ id: g.dataset.ch, t: (g.querySelector('text') || {}).textContent || '' }))`);
    const full = { c1: 'Growing up in Beirut', c2: 'University', c3: 'Wandering through Mediterranean harbours', c4: 'Now  →' };
    const bad = ch.filter((c) => c.t && c.t !== full[c.id] && !(c.id === 'c4' && c.t === 'Now') && !(c.t.endsWith('…') && full[c.id].startsWith(`${c.t.slice(0, -1)} `)));
    expect(!bad.length, `${a}–${z}: a chapter's name is cut inside a word: ${J(bad)}`);
  }
  // 10,000 memories: a redraw stays quick.
  await o.change(`for (let i = 0; i < 10000; i++) d.events.push({ id: 'm' + i, layerId: 'lc', title: 'Something small that happened number ' + i, start: (1985 + (i % 38)) + '-' + String(1 + (i % 12)).padStart(2, '0') + '-' + String(1 + (i % 28)).padStart(2, '0'), end: '', notes: '' });`);
  await o.show(Y(1996), Y(2020));
  const ms = await b.ev(`(() => { const t = []; for (let i = 0; i < 9; i++) t.push(__allmylifeDayLayer.renderMs()); return t.sort((a, z) => a - z)[4]; })()`);
  expect(ms < 400, `a redraw with 10,000 memories took ${ms.toFixed(0)} ms`);
});

// ── 20. The keyboard
const HERE = `(() => { const x = document.activeElement; return !x || x === document.body ? '' : x.dataset.ch ? 'chapter ' + x.dataset.ch : x.dataset.layerLabel ? 'layer ' + x.dataset.layerLabel : x.dataset.ev ? 'memory ' + x.dataset.ev : x.hasAttribute('data-ch-new') ? '+ chapter' : x.hasAttribute('data-layer-add') ? '+ layer' : x.id || x.className || x.tagName; })()`;
const keys = check('tlkeys', async (b, o) => {
  await o.change(`${LIFE} d.events = []; ${period('w1', 'la', 'First job', '2003', '2005')} ${period('w2', 'la', 'Second job', '2006', '2009')} ${period('h1', 'lb', 'The flat', '2003', '2009')} ${moment('e1', 'lc', 'Wedding', '2008-06-01')}`);
  await o.show(Y(1982), Y(2012));
  const at = () => b.ev(HERE);
  await b.ev(`(document.querySelector('[data-layer-add]').focus(), 1)`);
  const way = [await at()];
  for (let i = 0; i < 12 && !/layer lc|memory e1/.test(way[way.length - 1]); i++) { await b.key('Tab'); way.push(await at()); }
  if (/layer lc/.test(way[way.length - 1])) { await b.key('Tab'); way.push(await at()); }
  eq(way, ['+ layer', '+ chapter', 'chapter c1', 'chapter c2', 'layer la', 'memory w1', 'memory w2', 'layer lb', 'memory h1', 'layer lc', 'memory e1'], 'what Tab reaches, in order');
  // Each one says what it is, and is ringed.
  const says = await b.ev(`[...document.querySelectorAll('[data-ch-new], [data-ch], [data-layer-label], [data-layer-add]')].map((x) => [x.getAttribute('role'), x.getAttribute('aria-label')])`);
  expect(says.length === 7 && says.every(([r, l]) => r === 'button' && l), `a button without a role or a name: ${J(says)}`);
  await b.key('Tab', { shift: true });
  eq(await at(), 'layer lc', 'Shift+Tab goes back');
  expect(await b.ev(`(() => { const x = document.activeElement; const s = getComputedStyle(x); const r = [x, ...x.querySelectorAll('rect')].some((e) => { const c = getComputedStyle(e); return c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) >= 2 || (e !== x && c.stroke !== 'none' && parseFloat(c.strokeWidth) >= 2); }); return r; })()`), 'nothing shows where the keyboard is');
  await o.shot('layer');
  // Enter opens the layer's window; Esc gives the keyboard back, also after a change that draws everything again.
  await b.key('Enter');
  await o.until(`/Edit layer/.test((document.querySelector('#popover h3') || {}).textContent)`, 'Enter on a layer opens nothing');
  await b.ev(`(document.querySelector('.layer-form [name="name"]').select(), 1)`);
  await b.type('Celebrations');
  await sleep(250);
  await b.key('Escape');
  await sleep(200);
  eq([await at(), await b.ev(`__allmylifeUndo.data().layers.find((l) => l.id === 'lc').name`)], ['layer lc', 'Celebrations'], 'after the layer’s window');
  await b.key(' ');
  await o.until(`/Edit layer/.test((document.querySelector('#popover h3') || {}).textContent)`, 'Space on a layer opens nothing');
  await b.key('Escape');
  await sleep(200);
  // The menu key and Shift+F10: the same menu as the right mouse button.
  for (const [k, m] of [['F10', { shift: true }], ['ContextMenu', {}]]) {
    await b.key(k, m);
    expect((await o.menu()).includes('Edit this layer'), `${k} on a layer gives ${J(await o.menu())}`);
    await b.key('Escape');
    await sleep(150);
    eq(await at(), 'layer lc', `after ${k} and Esc`);
  }
  // A chapter: Enter opens its page, the menu key its menu.
  await b.ev(`(document.querySelector('[data-ch="c2"]').focus(), 1)`);
  await o.shot('chapter');
  await b.key('Enter');
  await o.until(`!document.querySelector('#modal').hidden && /University/.test((document.querySelector('.lk h2') || {}).textContent)`, 'Enter on a chapter opens nothing');
  await b.key('Escape');
  await sleep(200);
  eq(await at(), 'chapter c2', 'after the chapter’s page');
  await b.key('F10', { shift: true });
  expect((await o.menu()).includes('Delete chapter'), `Shift+F10 on a chapter gives ${J(await o.menu())}`);
  await b.key('Escape');
  await sleep(150);
  // "+" beside Chapters: with the keyboard and with the mouse, also in a narrow window, also without chapters.
  await b.ev(`(document.querySelector('[data-ch-new]').focus(), 1)`);
  await b.key('Enter');
  await o.until(`/New chapter/.test((document.querySelector('#popover h3') || {}).textContent)`, 'Enter on the + beside Chapters opens nothing');
  await b.key('Escape');
  await sleep(200);
  eq(await at(), '+ chapter', 'after the new chapter’s window');
  for (const [w, chapters] of [[1400, true], [600, true], [600, false], [1400, false]]) {
    await b.setSize(w, 800);
    if (!chapters) await o.change('d.chapters = [];');
    await sleep(250);
    const plus = await b.ev(`(() => { const x = document.querySelector('[data-ch-new]'); if (!x) return null; const r = x.getBoundingClientRect(); const t = [...document.querySelectorAll('#chapters text')].find((t) => t.textContent === 'CHAPTERS').getBoundingClientRect(); return { gap: r.x - t.right, w: r.width, r: r.right }; })()`);
    expect(plus && plus.gap >= -4 && plus.gap < 24 && plus.w >= 20 && plus.r <= (w < 640 ? 128 : 176), `${w} px, ${chapters ? 'with' : 'without'} chapters: the + beside Chapters is ${J(plus)}`);
    await b.click('[data-ch-new]');
    await o.until(`/New chapter/.test((document.querySelector('#popover h3') || {}).textContent)`, `${w} px: a click on the + opens nothing`);
    await b.key('Escape');
    await sleep(350);
  }
  // Far down a long timeline, what isn't drawn yet is reached too.
  await b.setSize(1400, 700);
  await o.change(`d.events = []; for (let i = 0; i < 3000; i++) d.events.push({ id: 'q' + String(i).padStart(4, '0'), layerId: 'lb', title: 'Same day ' + i, start: '2005-05-05', end: '', notes: '' }); ${moment('z1', 'lc', 'The last one', '2005-05-05')}`);
  await o.show(Y(2000), Y(2010));
  await b.ev(`(document.querySelector('[data-layer-label="lc"]').focus({ preventScroll: true }), 1)`);
  await b.key('Tab', { shift: true });
  expect(/^memory q/.test(await at()), `Shift+Tab from a layer far down goes to “${await at()}”`);
  await b.key('Tab');
  eq(await at(), 'layer lc', 'and Tab goes on to the layer');
});

// ── C3. The layer's window
const win = check('layerwin', async (b, o) => {
  await o.change(`${LIFE} d.layers[0].glyph = 'mountain'; d.events = []; ${period('w1', 'la', 'First job', '2003', '2005')}`);
  await o.show(Y(1982), Y(2012));
  const open = async (id) => { await b.key('Escape'); await b.click(`[data-layer-label="${id}"] .lane-name`); await o.until(`!!document.querySelector('.layer-form')`, 'the window doesn’t open'); await sleep(200); };
  const layer = (id) => b.ev(`__allmylifeUndo.data().layers.find((l) => l.id === '${id}')`);
  const seen = (sel) => b.ev(`[...document.querySelectorAll(${J(`.layer-form ${sel}`)})].filter((x) => x.offsetParent && x.getClientRects().length).length`);
  await open('la');
  await o.shot('window');
  const small = await b.ev(`document.querySelector('#popover').offsetHeight`);
  eq([await seen('[data-glyph]'), await seen('.sw')], [7, 8], 'the icons and the colors at first');
  expect(await b.ev(`document.querySelector('.layer-form [data-glyph="mountain"]').getAttribute('aria-checked') === 'true' && !!document.querySelector('.layer-form [data-glyph="mountain"]').offsetParent`), 'the layer’s own icon isn’t among the first');
  expect(!(await seen('[data-size], [data-size-seg], [data-move], [data-fold-btn], [data-size-all]')), 'size, order or fold are still in the window');
  expect(small < 520, `the window is ${small} px high`);
  // More icons, More colors.
  await b.click('.layer-form [data-more-icons]');
  expect((await seen('[data-glyph]')) === 33 && (await seen('[name="icon"]')) === 1, `More icons shows ${await seen('[data-glyph]')}`);
  await b.click('.layer-form [data-more-colors]');
  expect((await seen('.sw')) === 18, `More colors shows ${await seen('.sw')}`);
  await o.shot('all');
  await b.click('.layer-form [data-glyph="music"]');
  await b.click('.layer-form [data-sw="#3d4451"]');
  await sleep(150);
  let l = await layer('la');
  eq([l.glyph, l.color], ['music', '#3d4451'], 'the icon and color chosen');
  // More: show, lock, and what is usually added.
  expect(!(await seen('[data-show]')), 'More is open from the start');
  await b.click('.layer-form [data-more-layer]');
  await o.shot('more');
  const words = await o.text('.layer-form');
  expect(/Show this layer/.test(words) && /Lock it, so nothing changes by accident/.test(words) && /New memories here are usually/.test(words), `More says: ${words}`);
  await b.click('.layer-form [data-lock]');
  l = await layer('la');
  expect(l.locked === true, 'the switch doesn’t lock the layer');
  await b.click('.layer-form [data-show]');
  l = await layer('la');
  expect(l.hidden === true && !(await b.ev(`document.querySelector('#popover').hidden`)), 'the switch doesn’t hide the layer, or closes the window');
  await b.click('.layer-form [data-show]');
  await b.click('.layer-form [data-lock]');
  l = await layer('la');
  eq([!!l.hidden, !!l.locked, l.size], [false, false, 48], 'both switched back, and its size kept');
  await b.click('.layer-form [data-kind="moment"]');
  eq((await layer('la')).kind, 'moment', 'what is usually added');
  // With the keyboard: Space on a switch.
  await b.ev(`(document.querySelector('.layer-form [data-lock]').focus(), 1)`);
  await b.key(' ');
  expect((await layer('la')).locked === true, 'Space on the switch does nothing');
  // A locked layer opens with that in sight.
  await open('la');
  expect(await seen('[data-lock]'), 'a locked layer doesn’t show that it is locked');
  // An emoji instead of an icon, and a color of your own, are in sight and stay.
  await b.key('Escape');
  await o.change(`Object.assign(d.layers[0], { glyph: '', icon: '🦄', color: '#123456', locked: false });`);
  await open('la');
  await o.shot('emoji');
  expect(await b.ev(`[...document.querySelectorAll('.layer-form .icon-now, .layer-form [data-emoji]')].some((x) => x.offsetParent && x.textContent.includes('🦄')) && [...document.querySelectorAll('.layer-form .sw.on')].some((x) => x.offsetParent && getComputedStyle(x).backgroundColor === 'rgb(18, 52, 86)')`), 'an emoji or a color of its own isn’t shown as the chosen one');
  await b.key('Escape');
  await sleep(150);
  l = await layer('la');
  eq([l.icon, l.color, l.glyph], ['🦄', '#123456', ''], 'opening and closing changed it');
  // A new layer: nothing about showing or locking yet, and Done adds it.
  await b.click('#addLayerRow');
  await b.type('جيران 🌳');
  await b.click('.layer-form [data-more-layer]');
  await o.shot('new');
  await b.click('.layer-form [type="submit"]');
  expect((await b.ev(`__allmylifeUndo.data().layers.map((l) => l.name)`)).includes('جيران 🌳'), 'the new layer wasn’t added');
});

// ── C3 and 31. The right-click menus
const menus = check('layermenu', async (b, o) => {
  await o.change(`${LIFE} d.layers[1].size = 48; d.events = []; ${period('w1', 'la', 'First job', '2003', '2005')} ${period('h1', 'lb', 'The flat', '2003', '2009')} ${moment('e1', 'lc', 'Wedding', '2008-06-01')}`);
  await o.show(Y(1982), Y(2012));
  const layers = () => b.ev(`__allmylifeUndo.data().layers.map((l) => l.id).join(' ')`);
  const size = (id) => b.ev(`(__allmylifeDayLayer.renderMs(), 1) && __allmylifeDayLayer.lanes().find((l) => l.id === '${id}').h`);
  const spot = (id, x = 700) => b.ev(`(() => { const r = document.querySelector('[data-lane="${id}"]').getBoundingClientRect(); return { x: ${x}, y: r.y + r.height / 2 }; })()`);
  // An empty spot: two lines, and the small “+ Home · 1998” is gone.
  await b.hover(await spot('lb', 520));
  expect(await b.ev(`document.querySelector('#laneTag').getAttribute('visibility') === 'visible'`), 'the small “+ …” doesn’t show at all');
  await o.right(await spot('lb', 520));
  await o.shot('spot');
  eq(await o.menu(), ['Add a memory here', 'Start a chapter here'], 'the menu of an empty spot');
  expect(await b.ev(`document.querySelector('#laneTag').getAttribute('visibility') !== 'visible'`), 'the small “+ …” stays behind the menu');
  await b.key('Escape');
  // A layer's name: the whole menu.
  const FULL = ['Edit this layer', '-', 'Smaller', 'Larger', 'Same size for every layer', '-', 'Move up', 'Move down', '-', 'Fold this layer', 'Lock this layer’s memories in place', '-', 'Delete this layer'];
  await o.right('[data-layer-label="lb"] .lane-name');
  await o.shot('name');
  eq(await o.menu(), FULL, 'the menu of a layer’s name');
  expect(await b.ev(`[...document.querySelectorAll('#ctxMenu button.danger')].map((x) => x.textContent.trim()).join() === 'Delete this layer'`), 'only Delete is red');
  // Larger and Smaller: the menu stays, each press shows, one Undo step.
  const s0 = await o.steps();
  const h0 = await size('lb');
  const h = [h0];
  for (let i = 0; i < 3; i++) { await o.choose('Larger'); h.push(await size('lb')); }
  expect(h.every((x, i) => !i || x > h[i - 1]), `Larger three times: ${h}`);
  expect((await o.menu()).length === FULL.length, 'the menu closes after Larger');
  await o.choose('Smaller');
  expect((await size('lb')) < h[3], 'Smaller does nothing');
  eq(await o.steps(), s0 + 1, 'the Undo steps of one menu');
  // Down past the hidden layer: what you see moves; then it is the last one, so Move down is off.
  await o.choose('Move down');
  eq((await layers()).split(' ').filter((x) => x !== 'lh'), ['la', 'lc', 'lb'], 'Move down');
  expect((await o.menu()).includes('Move down (off)') && !(await o.menu()).includes('Move up (off)'), `at the end: ${J(await o.menu())}`);
  expect(await b.ev(`document.querySelector('#ctxMenu').contains(document.activeElement)`), 'the keyboard falls out of the menu when its line goes off');
  await b.key('Escape');
  await o.undo();
  eq([(await layers()).split(' ').filter((x) => x !== 'lh'), (await size('lb')) > h0], [['la', 'lb', 'lc'], true], 'one Undo takes the move back, not the size');
  await o.undo();
  eq(await size('lb'), h0, 'the next Undo takes the size back');
  // The size that is drawn counts, not the one stored: a layer that grew with the window gets smaller, never larger.
  await b.setSize(1400, 1000);
  await o.change(`d.layers.forEach((l) => (l.size = 32));`);
  await sleep(500);
  const grown = await size('la');
  expect(grown > 48, `the layers didn’t grow with the window (${grown})`);
  await o.right('[data-layer-label="la"] .lane-name');
  let was = grown;
  for (let i = 0; i < 12 && !(await o.menu()).includes('Smaller (off)'); i++) {
    await o.choose('Smaller');
    const now = await size('la');
    expect(now < was, `Smaller made it ${now} px from ${was}`);
    was = now;
  }
  expect((await o.menu()).includes('Smaller (off)') && was <= 42, `as small as it goes: ${was}, ${J(await o.menu())}`);
  await o.choose('Same size for every layer');
  await sleep(200);
  const all = await b.ev(`__allmylifeDayLayer.lanes().map((l) => l.h)`);
  expect(new Set(all).size === 1, `Same size for every layer gives ${J(all)}`);
  await o.right('[data-layer-label="la"] .lane-name');
  expect((await o.menu()).includes('Same size for every layer (off)') && (await o.menu()).includes('Move up (off)'), `with one size, on the first layer: ${J(await o.menu())}`);
  for (let i = 0; i < 14 && !(await o.menu()).includes('Larger (off)'); i++) await o.choose('Larger');
  expect((await o.menu()).includes('Larger (off)'), 'Larger never ends');
  // Fold and unfold, lock and unlock.
  await o.choose('Fold this layer');
  eq([await b.ev(`__allmylifeUndo.data().layers[0].folded`), await o.menu()], [true, ['(no menu)']], 'Fold this layer');
  await o.right('[data-layer-label="la"] .lane-name');
  let m = await o.menu();
  expect(m.includes('Unfold this layer') && m.includes('Smaller (off)') && m.includes('Larger (off)'), `a folded layer: ${J(m)}`);
  await o.choose('Lock this layer’s memories in place');
  await o.right('[data-layer-label="la"] .lane-name');
  expect((await o.menu()).includes('Unlock this layer'), 'a locked layer can’t be unlocked');
  await b.key('Escape');
  // The empty spot still does both things.
  await o.right(await spot('lb', 520));
  await o.choose('Start a chapter here');
  await o.until(`/New chapter/.test((document.querySelector('#popover h3') || {}).textContent) && !!document.querySelector('.chapter-form [name="sy"]').value`, 'Start a chapter here opens nothing, or without its year');
  await b.key('Escape');
  await sleep(350);
  await o.right(await spot('lb', 520));
  await o.choose('Add a memory here');
  await o.until(`!!document.querySelector('.ev-form')`, 'Add a memory here opens nothing');
  await b.key('Escape');
  // With one layer there is nothing to match or move.
  await o.change(`d.layers = d.layers.filter((l) => l.id === 'lb'); d.events = d.events.filter((e) => e.layerId === 'lb');`);
  await o.right('[data-layer-label="lb"] .lane-name');
  m = await o.menu();
  expect(['Same size for every layer (off)', 'Move up (off)', 'Move down (off)'].every((x) => m.includes(x)), `the only layer: ${J(m)}`);
});

// ── C7. The chapter colors behind the bars
const tint = check('chaptint', async (b, o) => {
  await o.change(`${LIFE} d.events = []; ${period('w1', 'la', 'First job', '2003', '2005')}`);
  await o.show(Y(1982), Y(2012));
  await o.shot('tint');
  const ops = await b.ev(`[...document.querySelectorAll('#lanes rect')].filter((r) => ['#7b62e0', '#2fae84'].includes(r.getAttribute('fill')) && +r.getAttribute('height') > 60).map((r) => +r.getAttribute('opacity'))`);
  expect(ops.length === 2 && ops.every((x) => x > 0 && x <= 0.035), `the tint behind the bars: ${J(ops)}`);
  const row = await b.ev(`[...document.querySelectorAll('#chapters .ch-shape')].map((r) => +r.getAttribute('fill-opacity'))`);
  expect(row.length === 2 && row.every((x) => x >= 0.26), `the chapters' own row: ${J(row)}`);
});

// ── What group 5 left: an open day beside the photos, and the edges of the timeline
const D = require('./library-db.cjs');
const P = require('./photos-people.cjs').helpers;
const day = check('tlday', async (b, o, dir) => {
  P.more(b, o, dir);
  const items = [];
  for (let i = 0; i < 31; i++) for (let k = 0; k < (i === 14 ? 4 : 1); k++) items.push(P.photo(`td${String(i).padStart(2, '0')}${k}`, `2016-05-${String(i + 1).padStart(2, '0')}`));
  await o.lib();
  await o.change(`${P.PHOTOS_LAYER} d.events = [];`);
  await o.put(items);
  await b.waitFor(`__allmylifeUndo.data().events.filter((e) => e.photosDay).length === 31`, 9000);
  // The row counts what its stacks count: photos and videos, not days.
  await o.show(Y(2016, 0), Y(2016, 11));
    eq(await b.ev(`document.querySelector('[data-layer-label="l_ph"] .lane-count').textContent`), '34', 'the count of the Photos row');
    expect(/34 photos/.test(await b.ev(`document.querySelector('[data-layer-label="l_ph"]').getAttribute('aria-label')`)), 'what a screen reader hears of the row');
  // A day open beside the timeline, at every width and zoom: a day is a picture you can see, or it is in a stack.
  const PICS = `(() => { const w = document.querySelector('#lanesWrap').getBoundingClientRect(); const all = [...document.querySelectorAll('#lanes [data-ev^="photos-"], #lanes [data-dl="l_ph"][data-dlm]')].map((g) => { const r = (g.querySelector('image') || g).getBoundingClientRect(); return { id: g.dataset.ev || 'stack', x: r.x, r: r.right, y: r.y, b: r.bottom }; }).filter((x) => x.x < w.right && x.r > w.x + 176).sort((a, z) => a.x - z.x); return { all, w: w.width, ppd: __allmylifeDayLayer.lanes().find((l) => l.id === 'l_ph').ppd }; })()`;
  const thin = (m) => m.all.map((x, i) => Math.round((m.all[i + 1] ? Math.min(x.r, m.all[i + 1].x) : x.r) - x.x)).filter((x) => x > 2 && x < 24);
  for (const w of [1400, 1100, 900, 760]) {
    await b.setSize(w, 860);
    await o.show(Date.UTC(2016, 4, 6), Date.UTC(2016, 4, 26));
    await b.click({ x: 10, y: 10 });
    await b.ev(`(__allmylifeOnThisDay && 1)`);
    const id = await b.ev(`__allmylifeUndo.data().events.find((e) => e.photosDay === '2016-05-15').id`);
    if (await o.is(`document.querySelector('.day-sheet') && document.querySelector('.day-sheet').hidden`)) {
      await b.click(`#lanes [data-ev="${id}"] image`);
      await o.until(`!document.querySelector('.day-sheet').hidden`, 'the day doesn’t open');
    }
    await sleep(500);
    for (const d of [20, 26, 40, 60]) {
      await o.show(Date.UTC(2016, 4, 15) - d * 432e5, Date.UTC(2016, 4, 15) + d * 432e5);
      const m = await b.ev(PICS);
      expect(m.all.length && !thin(m).length, `${w} px, ${d} days: thin strips beside the open day at ${m.ppd.toFixed(0)} px a day in ${m.w} px: ${J(thin(m))}`);
    }
    if (w === 1400) {
      await o.shot('open');
      await o.show(Date.UTC(2016, 4, 9), Date.UTC(2016, 4, 22));
      await sleep(200);
      await o.shot('open2');
      // The line of the open day doesn't run through its picture.
      const hit = await b.ev(`(() => { const p = document.querySelector('#lanes [data-ev="${id}"] image').getBoundingClientRect(); const marks = [...document.querySelectorAll('#lanes .sheet-mark')].flatMap((l) => { const r = l.getBoundingClientRect(); return [{ x: r.x, y0: r.y, y1: r.bottom }]; }); return { p: [p.x, p.right, p.y, p.bottom], marks, over: marks.some((m) => m.x > p.x && m.x < p.right && m.y0 < p.bottom - 1 && m.y1 > p.y + 1) }; })()`);
      expect(hit.marks.length && !hit.over, `the line of the open day: ${J(hit)}`);
      expect(hit.marks.some((m) => m.x > hit.p[0] && m.x < hit.p[1]), 'the line isn’t at the open day');
    }
  }
}, P.HOOKS);

const edges = check('tledges', async (b, o) => {
  await o.change(`${LIFE} d.events = []; ${period('w1', 'la', 'First job', '2003', '2005')} ${period('w2', 'la', 'Second job', '2006', '2009')} ${moment('e1', 'lc', 'Wedding', '2008-06-01')}`);
  await o.show(Y(2003), Y(2007));
  // The years of the Whole life strip read at 4.5 to 1, also outside the part you see.
  for (const scheme of ['light', 'dark']) {
    await b.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    await sleep(400);
    await o.show(Y(2003), Y(2007));
    const seen = await b.ev(`(() => {
      const svg = document.querySelector('#overview'); const all = [...svg.querySelectorAll('*')];
      const rgb = (s) => { const c = document.createElement('canvas').getContext('2d'); c.fillStyle = s; c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3); };
      const lum = (c) => { const f = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
      const panel = rgb(getComputedStyle(document.documentElement).getPropertyValue('--panel').trim());
      return [...svg.querySelectorAll('text')].filter((t) => /^\\d{4}$/.test(t.textContent)).map((t) => {
        const x = +t.getAttribute('x') + 10; let c = rgb(t.getAttribute('fill'));
        for (const s of ['#ovShadeL', '#ovShadeR']) { const r = svg.querySelector(s); if (all.indexOf(r) > all.indexOf(t) && x >= +r.getAttribute('x') && x <= +r.getAttribute('x') + +r.getAttribute('width')) c = c.map((v, i) => v * 0.4 + panel[i] * 0.6); }
        const [a, z] = [lum(c), lum(panel)]; return { y: t.textContent, k: +((Math.max(a, z) + 0.05) / (Math.min(a, z) + 0.05)).toFixed(2) };
      });
    })()`);
    expect(seen.length > 5 && seen.every((x) => x.k >= 4.5), `${scheme}: the years of the Whole life strip: ${J(seen.filter((x) => x.k < 4.5))}`);
    await o.shot(`strip-${scheme}`);
  }
  await b.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  // AGE never stands there without an age, at any zoom; before you were born it isn't there.
  const age = () => b.ev(`(() => { const t = [...document.querySelectorAll('#axis text')]; const h = t.find((x) => x.textContent === 'AGE'); return { head: !!h, ages: t.filter((x) => x !== h && x.getAttribute('y') === '41' && x.textContent && !x.closest('#cursorTag')).map((x) => x.textContent) }; })()`);
  for (const [a, z, want] of [[Y(2005, 5), Y(2005, 7), '21'], [Y(2005, 0), Y(2005, 1), '20'], [Y(2004, 1), Y(2005, 11), '19'], [Y(1984, 3), Y(1984, 6), '0'], [Y(2003), Y(2015), '19']]) {
    await o.show(a, z);
    const x = await age();
    expect(x.head && x.ages.length && (x.ages[0] === want || (want === '0' && x.ages[0] === 'born')), `${new Date(a).toISOString().slice(0, 7)} – ${new Date(z).toISOString().slice(0, 7)}: ${J(x)}, not ${want}`);
    expect(new Set(x.ages).size === x.ages.length, `an age stands there twice: ${J(x)}`);
  }
  await o.show(Y(2005, 5), Y(2005, 7));
  await o.shot('age');
  await o.show(Y(1975), Y(1975, 6));
  let x = await age();
  expect(!x.head && !x.ages.length, `before the birthday: ${J(x)}`);
  await o.show(Y(1950), Y(1975));
  x = await age();
  expect(!x.head && !x.ages.length, `long before the birthday: ${J(x)}`);
  // The buttons for picked memories cover neither the strip nor the bar under it.
  await o.show(Y(1982), Y(2012));
  for (const [w, h] of [[1400, 900], [700, 620], [420, 700]]) {
    await b.setSize(w, h);
    await o.pick(['w1', 'w2']);
    await sleep(350);
    if (w !== 420) await o.shot(`picked-${w}`);
    const r = await b.ev(`(() => { const a = document.querySelector('#selBar').getBoundingClientRect(); const s = document.querySelector('#overviewWrap').getBoundingClientRect(); return { bottom: a.bottom, top: a.top, strip: s.top, h: a.height }; })()`);
    expect(r.h > 20 && r.bottom <= r.strip && r.top > 0, `${w} px: the buttons for picked memories: ${J(r)}`);
    // A message stands above them.
    await o.right('[data-layer-label="lb"] .lane-name');
    await o.choose('Same size for every layer');
    await sleep(300);
    const m = await b.ev(`(() => { const t = document.querySelector('#toast'); const r = t.getBoundingClientRect(); return { shown: !t.hidden, bottom: r.bottom, bar: document.querySelector('#selBar').getBoundingClientRect().top }; })()`);
    expect(m.shown && m.bottom <= m.bar, `${w} px: a message over the buttons for picked memories: ${J(m)}`);
    await o.undo();
  }
});

// ── 27, 28, C6. The map
const at = (id, title, name, lat, lon, cc, start = '2015-05-01') => `d.events.push({ id: '${id}', layerId: 'lc', title: ${J(title)}, start: '${start}', end: '', notes: '', photos: [], links: []${name ? `, place: { name: ${J(name)}, lat: ${lat}, lon: ${lon}, cc: '${cc}' }` : ''} });`;
const TOWNS = `${LIFE} d.events = [];
  ${at('p1', 'Fado', 'Alfama, Portugal', 38.7121, -9.1301, 'PT')} ${at('p2', 'Tiles', 'Alfama, Portugal', 38.7168, -9.1262, 'PT', '2016-05-02')} ${at('p3', 'Tram 28', 'Alfama, Portugal', 38.7105, -9.1334, 'PT', '2017')}
  ${at('p4', 'Shoes', 'Baixa, Portugal', 38.7102, -9.1373, 'PT')} ${at('p5', 'Summer', 'Lisbon, Portugal', 38.72, -9.13, 'PT', '2018')} ${at('p6', 'Winter', 'lisbon', 38.7251, -9.1498, '', '2019')}
  ${at('p7', 'بيت الجدة', 'بيت تيتا 🏡', 38.7205, -9.141, 'PT', '2020')}
  ${at('u1', 'Flat', 'Hackney, London, United Kingdom', 51.545, -0.0553, 'GB')} ${at('u2', 'Tower', 'London, United Kingdom', 51.51, -0.13, 'GB')} ${at('u3', 'Tennis', 'Wimbledon, United Kingdom', 51.4214, -0.2064, 'GB')}
  ${at('f1', 'Coffee', 'Café de Flore, Paris, France', 48.8541, 2.3326, 'FR')}
  ${at('s1', 'Fair', 'Springfield, United States', 39.8, -89.64, 'US')} ${at('s2', 'Snow', 'Springfield, United States', 42.1, -72.59, 'US')}
  ${at('c1', 'Everywhere', 'Portugal', 39.5, -8, 'PT')} ${at('b1', 'Street art', 'São Paulo, Brazil', -23.55, -46.64, 'BR')} ${at('x1', 'At sea', '0.500, -30.250', 0.5, -30.25, '')}`;
const tags = (sel) => `[...document.querySelectorAll('#mapWin ${sel} [data-key]')].map((x) => [...x.children].map((y) => y.textContent.trim()).filter(Boolean).join(' '))`;
const openTheMap = async (b, o) => {
  await b.click('#lensBar [data-area="map"]');
  await o.until(`!document.querySelector('#mapWin').hidden && !!document.querySelector('#mapWin .m-pins')`, 'the map', 15000);
  await sleep(250);
};
const pickTag = async (b, o, text, sel = '.md-places') => {
  expect(await b.ev(`(() => { const x = [...document.querySelectorAll('#mapWin ${sel} [data-key]')].find((x) => x.textContent.replace(/\\s+/g, ' ').trim().startsWith(${J(text)})); if (x) x.click(); return !!x; })()`), `no tag “${text}”: ${J(await b.ev(tags(sel)))}`);
  await sleep(250);
};
const sideCards = `[...document.querySelectorAll('.map-place .md-card')].map((x) => x.dataset.ev)`;
const lit = `[...document.querySelectorAll('#lanes .ev[data-ev]')].filter((x) => !x.matches('.dim, .dimmed') && !x.closest('.dim')).map((x) => x.dataset.ev).filter((x, i, a) => a.indexOf(x) === i).sort()`;
const findPlace = async (b, text) => {
  await b.ev(`(() => { const x = document.querySelector('#mapWin [data-find]'); x.focus(); x.select(); return 1; })()`);
  await b.key('Delete');
  if (text) await b.type(text);
  await sleep(120);
};

const towns = check('maptowns', async (b, o) => {
  await o.change(TOWNS);
  await openTheMap(b, o);
  const all = await b.ev(tags('.md-places'));
  eq(all.slice(0, 2), ['Lisbon 7', 'London 3'], 'the towns');
  eq(all.slice(2).sort(), ['0.500, -30.250 1', 'Paris 1', 'Portugal 1', 'Springfield, Illinois 1', 'Springfield, Massachusetts 1', 'São Paulo 1'], 'the other towns');
  eq(await b.ev(`document.querySelector('[data-map-total]').textContent`), '8 places', 'how many');
  expect(await o.is(`!document.querySelector('#mapWin .md-spots [data-key]')`), 'spots before a town is picked');
  await o.shot('towns');
  // A town: all of it at the side, its exact spots as tags.
  await pickTag(b, o, 'Lisbon');
  eq(await b.ev(tags('.md-spots')), ['Alfama 3', 'Baixa 1', 'بيت تيتا 🏡 1'], 'the spots in Lisbon');
  expect(/^In Lisbon/.test(await b.ev(`document.querySelector('#mapWin .md-spots').textContent.trim()`)), 'no “In Lisbon”');
  eq(await b.ev(sideCards), ['p1', 'p4', 'p2', 'p3', 'p5', 'p6', 'p7'], 'the memories in Lisbon');
  await o.shot('town');
  await pickTag(b, o, 'Alfama', '.md-spots');
  eq(await b.ev(sideCards), ['p1', 'p2', 'p3'], 'the memories in Alfama');
  expect(/Alfama/.test(await b.ev(`document.querySelector('#mapPlaceTitle').textContent`)), 'the side doesn’t say Alfama');
  expect(/Alfama · 3 of 7 in Lisbon/.test(await b.ev(`document.querySelector('.map-callout').textContent`)), 'the callout doesn’t say Alfama');
  eq(await b.ev(`document.querySelectorAll('#mapWin .md-place[aria-current="true"]').length`), 2, 'the town and its spot are marked');
  await o.shot('spot');
  // A memory and the way back to the spot.
  await b.ev(`(document.querySelector('.map-place .md-card').click(), 1)`);
  await o.until(`document.querySelector('#mapWin').hidden && !!document.querySelector('[data-map-back]')`, 'the way back');
  await b.ev(`(document.querySelector('[data-map-back]').click(), 1)`);
  await o.until(`!!document.querySelector('.map-place .md-card.on')`, 'back at the spot');
  eq(await b.ev(sideCards), ['p1', 'p2', 'p3'], 'back at Alfama');
  // The spot again: the whole town.
  await pickTag(b, o, 'Alfama', '.md-spots');
  eq((await b.ev(sideCards)).length, 7, 'a second click on Alfama');
  // Esc closes the side and gives the keyboard to the town's tag.
  await b.key('Escape');
  await sleep(150);
  expect(await o.is(`document.querySelector('.map-place').hidden && /^Lisbon/.test(document.activeElement.textContent.trim())`), 'Esc on a town');
  // Show on timeline: the town, whatever its spots are called.
  await pickTag(b, o, 'London');
  eq(await b.ev(tags('.md-spots')), ['Hackney 1', 'Wimbledon 1'], 'the spots in London');
  await b.ev(`(document.querySelector('[data-show-tl]').click(), 1)`);
  await o.until(`document.querySelector('#mapWin').hidden`, 'the timeline');
  expect(/London/.test(await b.ev(`document.querySelector('#lensBar, .lens-bar, #filterBar').textContent`)) || /London[^]*3 memories/.test(await b.ev(`document.body.innerText`)), 'the timeline doesn’t say London, 3 memories');
  // “See on the map” in a form: the town's tag and the spot.
  await openTheMap(b, o);
  // Find a place: accents and capitals don't matter; spots and countries are found too.
  await findPlace(b, 'SAO');
  eq(await b.ev(tags('.md-places')), ['São Paulo 1'], 'find “SAO”');
  await findPlace(b, 'portugal');
  eq((await b.ev(tags('.md-places'))).slice(0, 2), ['Portugal 1', 'Lisbon 7'], 'find “portugal”: the country itself, then its towns');
  await findPlace(b, 'alfa');
  eq(await b.ev(tags('.md-places')), ['Alfama, Lisbon 3'], 'find “alfa”');
  await o.shot('find');
  await findPlace(b, 'تيتا');
  eq((await b.ev(tags('.md-places'))).length, 1, 'find an Arabic name');
  await findPlace(b, 'zzz');
  expect(/zzz/.test(await b.ev(`document.querySelector('#mapWin .md-places').textContent`)), 'nothing found says so');
  await findPlace(b, 'baix');
  // What is typed stays through a change from elsewhere, the keyboard too.
  await o.change(at('p8', 'More shoes', 'Baixa, Portugal', 38.7111, -9.1377, 'PT'));
  await o.until(`/2$/.test(document.querySelector('#mapWin .md-places [data-key]').textContent.trim())`, 'a new memory while finding');
  eq(await b.ev(`[document.activeElement.matches('[data-find]'), document.querySelector('[data-find]').value]`), [true, 'baix'], 'the box after a change');
  await b.key('Enter');
  await sleep(250);
  eq(await b.ev(sideCards), ['p4', 'p8'], 'Enter opens the first one found');
  await b.ev(`(document.querySelector('[data-back]').click(), document.querySelector('#mapWin [data-find]').focus(), 1)`);
  await b.key('Escape');
  await sleep(120);
  eq(await b.ev(`[document.querySelector('#mapWin').hidden, document.querySelector('[data-find]').value, document.querySelectorAll('#mapWin .md-places [data-key]').length]`), [false, '', 8], 'Esc in the box empties it first');
  // 10,000 memories in 3,000 spots.
  await o.change(`const T = [[38.72, -9.13], [51.5, -0.12], [48.85, 2.35], [33.89, 35.5], [35.68, 139.69], [-33.87, 151.2]]; d.events = []; for (let i = 0; i < 10000; i++) { const t = T[i % 6]; const s = i % 3000; d.events.push({ id: 'm' + i, layerId: 'lc', title: 'M' + i, start: String(1990 + i % 30), end: '', notes: '', place: { name: 'Spot ' + s, lat: t[0] + (s % 50) / 900, lon: t[1] + (s % 60) / 900, cc: '' } }); }`);
  await sleep(1500);
  const n = await b.ev(`document.querySelectorAll('#mapWin .md-places [data-key]').length`);
  expect(n >= 6 && n <= 120, `the tags of 10,000 memories: ${n}`);
  const ms = await b.ev(`(() => { const t = performance.now(); document.querySelector('#mapWin .md-places [data-key]').click(); return performance.now() - t; })()`);
  expect(ms < 1500, `a town of 10,000 memories took ${Math.round(ms)} ms`);
  await o.shot('many');
});

const pins = check('mappins', async (b, o) => {
  await o.change(TOWNS);
  await openTheMap(b, o);
  const drawn = `[...document.querySelectorAll('#mapWin .m-pin')].map((x) => x.textContent.trim() || '1')`;
  eq((await b.ev(drawn)).length, 8, 'one pin per town from afar');
  await pickTag(b, o, 'London');
  expect(await o.is(`!!document.querySelector('#mapWin .m-pin.on')`), 'the picked town’s pin');
  for (let i = 0; i < 9; i++) await b.ev(`(document.querySelector('[data-mz="in"]').click(), 1)`);
  await sleep(200);
  await o.shot('close');
  const near = await b.ev(`(() => { const s = document.querySelector('.map-svg').getBoundingClientRect(); return [...document.querySelectorAll('#mapWin .m-pin .m-dot')].map((x) => x.getBoundingClientRect()).filter((r) => r.right > s.left && r.left < s.right && r.bottom > s.top && r.top < s.bottom).map((r) => [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)]); })()`);
  eq(near.length, 3, 'London’s spots from close by');
  // A pin of a spot opens the spot.
  const key = await b.ev(`(() => { const x = [...document.querySelectorAll('#mapWin .m-pin')].find((x) => /wimbledon/i.test(x.dataset.pin)); const r = x && x.querySelector('.m-dot').getBoundingClientRect(); return r && { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  expect(key, 'no pin for Wimbledon');
  await b.click(key);
  await sleep(250);
  eq(await b.ev(sideCards), ['u3'], 'the pin of Wimbledon');
  await b.click('[data-mz="fit"]');
  await sleep(200);
  eq((await b.ev(drawn)).length, 8, 'one pin per town again');
});

// Typed names without a spot, and memories without any place.
const HOLES = `${LIFE} d.events = [];
  ${at('p5', 'Summer', 'Lisbon, Portugal', 38.72, -9.13, 'PT', '2018')}
  ${at('h1', 'First school', 'Beirut', null, null, '', '1990')} ${at('h2', 'Last school', 'beirut', null, null, '', '1996')} ${at('h3', 'Sundays', 'بيت تيتا 🏡', null, null, '', '1988')}
  ${at('h4', 'Boat', 'The harbour', null, null, '', '1999')} ${at('w1', 'Nowhere yet', '')} ${at('w2', '', '', 0, 0, '', '')} ${period('w3', 'la', 'A job', '2001', '2004')}`;
const rowsOf = `[...document.querySelectorAll('.map-place [data-row]')].map((x) => x.querySelector('b').textContent.trim())`;
const places = check('mapplaces', async (b, o) => {
  await o.change(HOLES);
  await openTheMap(b, o);
  const said = await b.ev(`document.querySelector('#mapWin .md-notes').innerText.replace(/\\s+/g, ' ')`);
  expect(/3 places need a pin/.test(said) && /Beirut/.test(said) && /Put them on the map/.test(said), `the line about pins: ${said}`);
  expect(/3 memories have no place at all/.test(said) && /Show them/.test(said), `the line about no place: ${said}`);
  await o.shot('lines');
  await b.click('[data-list="pin"]');
  await o.until(`!document.querySelector('.map-place').hidden`, 'the list');
  eq(await b.ev(rowsOf), ['Beirut', 'The harbour', 'بيت تيتا 🏡'], 'places that need a pin');
  expect(/2 memories/.test(await b.ev(`document.querySelector('.map-place [data-row]').innerText`)), 'Beirut’s two memories');
  await o.shot('pins');
  // The name is looked up at once: one click puts both memories on the map; the name stays.
  const before = await o.steps();
  await b.ev(`(document.querySelector('.map-place [data-row] input').focus(), 1)`);
  await o.until(`[...document.querySelectorAll('.map-place [data-row] .chip-sug button')].some((x) => /Lebanon/.test(x.textContent))`, 'Beirut, Lebanon is offered');
  expect(await o.is(`![...document.querySelectorAll('.map-place [data-row] .chip-sug button')].some((x) => /as it is/.test(x.textContent))`), '“as it is” is offered for a place that needs a pin');
  await b.key('Enter');
  await o.until(`document.querySelectorAll('.map-place [data-row]').length === 2`, 'Beirut leaves the list');
  const got = (await o.data()).events.filter((e) => /^h[12]$/.test(e.id)).map((e) => [e.place.name, Math.round(e.place.lat), Math.round(e.place.lon), e.place.cc]);
  eq(got, [['Beirut', 34, 36, 'LB'], ['beirut', 34, 36, 'LB']], 'Beirut on the map');
  expect((await b.ev(tags('.md-places'))).includes('Beirut 2'), `Beirut’s tag: ${J(await b.ev(tags('.md-places')))}`);
  expect(await o.is(`!!document.activeElement.closest('.map-place [data-row]')`), 'the keyboard goes on to the next row');
  await o.undo();
  await o.until(`document.querySelectorAll('.map-place [data-row]').length === 3`, 'Undo');
  eq(await o.steps(), before, 'both memories in one step');
  // On the map itself, for a name no map knows.
  await b.ev(`([...document.querySelectorAll('.map-place [data-row]')].find((x) => /harbour/.test(x.textContent)).querySelector('[data-pick]').click(), 1)`);
  await o.until(`!!document.querySelector('.map-stage.picking .m-land path')`, 'where did it happen?');
  await b.click(`.map-stage.picking .map-svg`);
  await o.until(`!!document.querySelector('[data-pick-use]')`, 'a spot is picked');
  await b.click('[data-pick-use]');
  await o.until(`document.querySelectorAll('.map-place [data-row]').length === 2`, 'the harbour leaves the list');
  const h = (await o.data()).events.find((e) => e.id === 'h4').place;
  expect(h.name === 'The harbour' && h.lat != null, `the harbour: ${J(h)}`);
  // Closing goes back to the button; the other list.
  await b.key('Escape');
  await sleep(150);
  expect(await o.is(`document.querySelector('.map-place').hidden && document.activeElement.matches('[data-list="pin"]')`), 'Esc on the list');
  await b.click('[data-list="none"]');
  await sleep(200);
  eq(await b.ev(rowsOf), ['Nowhere yet', 'A job', 'Untitled'], 'memories without a place');
  await o.shot('none');
  // What is being typed stays through a change from elsewhere.
  await b.ev(`(document.querySelectorAll('.map-place [data-row] input')[1].focus(), 1)`);
  await b.type('Paris');
  await o.change(at('w9', 'Newest', '', 0, 0, '', '2020'));
  await o.until(`document.querySelectorAll('.map-place [data-row]').length === 4`, 'a new memory without a place');
  eq(await b.ev(`[document.activeElement.value, document.activeElement.closest('[data-row]').querySelector('b').textContent.trim()]`), ['Paris', 'A job'], 'what was being typed');
  await o.until(`[...document.querySelectorAll('.map-place .chip-sug:not([hidden]) button')].some((x) => /France/.test(x.textContent))`, 'Paris is offered');
  await b.key('Enter');
  await o.until(`document.querySelectorAll('.map-place [data-row]').length === 3`, 'the job has a place');
  eq((await o.data()).events.find((e) => e.id === 'w3').place.name, 'Paris, France', 'the job’s place');
  // A memory's name opens it, with the way back to the list.
  await b.ev(`(document.querySelector('.map-place [data-row="w1"] [data-ev]').click(), 1)`);
  await o.until(`document.querySelector('#mapWin').hidden && !!document.querySelector('[data-map-back]')`, 'the memory');
  await b.ev(`(document.querySelector('[data-map-back]').click(), 1)`);
  await o.until(`document.querySelectorAll('.map-place [data-row]').length === 3`, 'back at the list');
  // 10,000 of them: drawn in parts.
  await o.change(`for (let i = 0; i < 10000; i++) d.events.push({ id: 'z' + i, layerId: 'lc', title: 'Z' + i, start: '2001', end: '', notes: '' });`);
  await sleep(800);
  const n = await b.ev(`document.querySelectorAll('.map-place [data-row]').length`);
  expect(n >= 20 && n <= 200, `${n} rows of 10,000`);
  await b.ev(`(document.querySelector('.map-place [data-more-rows]').click(), 1)`);
  await sleep(200);
  expect((await b.ev(`document.querySelectorAll('.map-place [data-row]').length`)) > n, 'Show more');
  // Small: the lines under the map stay in their half beside the list, and the list covers the map, with the way back.
  await b.setSize(700, 620);
  await sleep(400);
  eq(await b.ev(`(() => { const d = document.querySelector('#mapWin .map-drawer').getBoundingClientRect(); return [...document.querySelectorAll('#mapWin .md-notes b, #mapWin .md-notes button, #mapWin .md-notes span')].filter((x) => x.getClientRects().length).map((x) => [x.textContent, x.getBoundingClientRect()]).filter(([, r]) => r.right > d.right || r.left < d.left || r.bottom > d.bottom).map(([s]) => s); })()`), [], 'words under the map that leave their half');
  await b.setSize(420, 700);
  await sleep(400);
  await o.shot('small');
});

const empty = check('mapempty', async (b, o) => {
  await o.change(`${LIFE} d.events = []; ${moment('a', 'lc', 'One', '2001')} ${moment('b', 'lc', 'Two', '2002')}`);
  await openTheMap(b, o);
  const words = () => b.ev(`document.querySelector('#mapWin').innerText.replace(/\\s+/g, ' ')`);
  const w = await words();
  eq((w.match(/No places yet/g) || []).length, 1, `“No places yet” once: ${w}`);
  expect(/Places you add to memories appear here\./.test(w), w);
  const box = await b.ev(`(() => { const e = document.querySelector('.map-empty').getBoundingClientRect(); const s = document.querySelector('#mapWin .map-stage').getBoundingClientRect(); return [e.left >= s.left, e.right <= s.right, e.top >= s.top, e.bottom <= s.bottom]; })()`);
  eq(box, [true, true, true, true], 'it stands over the map');
  await o.shot('empty');
  eq(await b.ev(`document.querySelector('.map-empty button').textContent.trim()`), 'Add places to 2 memories', 'its button');
  await b.click('.map-empty button');
  await sleep(200);
  eq(await b.ev(rowsOf), ['Two', 'One'], 'the memories to fill in');
  await o.shot('list');
  await b.ev(`(document.querySelector('.map-place [data-row] input').focus(), 1)`);
  await b.type('Tokyo');
  await o.until(`[...document.querySelectorAll('.map-place .chip-sug:not([hidden]) button')].some((x) => /Japan/.test(x.textContent))`, 'Tokyo');
  await b.key('Enter');
  await o.until(`document.querySelectorAll('#mapWin .m-pin').length === 1 && !document.querySelector('.map-empty')`, 'the first pin');
  // Nothing at all: no button. A choice above the map without places says that, not that there are none.
  await o.change(`d.events = [];`);
  await o.until(`!!document.querySelector('.map-empty')`, 'empty again');
  expect(await o.is(`!document.querySelector('.map-empty button')`), 'a button without memories');
  await o.change(`${at('q', 'Q', 'Lisbon, Portugal', 38.72, -9.13, 'PT')} d.events.push({ id: 'r', layerId: 'la', title: 'R', start: '2001', end: '2002', notes: '' });`);
  await b.ev(`(() => { const s = document.querySelector('.map-scope'); s.value = String([...s.options].findIndex((x) => /Layer: Work/.test(x.textContent))); s.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
  await sleep(250);
  expect(/No places in this choice/.test(await words()), await words());
  for (const [x, y] of [[640, 560], [420, 620]]) {
    await b.setSize(x, y);
    await sleep(350);
    const fits = await b.ev(`(() => { const e = document.querySelector('.map-empty').getBoundingClientRect(); const s = document.querySelector('#mapWin .map-stage').getBoundingClientRect(); return e.top >= s.top && e.bottom <= s.bottom && e.left >= s.left && e.right <= s.right; })()`);
    expect(fits, `${x} px: the words are cut`);
  }
});

// ── What the first review of these points found (30 Dec 2026)
const postsDay = (id, start, posts) => `d.events.push({ id: '${id}', layerId: 'lc', title: 'A day from Facebook', start: '${start}', end: '', notes: '', photos: [], source: { kind: 'facebook', part: 'posts', day: '${start}' }, posts: ${J(posts.map((p, i) => ({ id: `${id}p${i}`, time: `${start}T09:0${i}:00`, text: `Post ${i}`, place: p })))} });`;
const townFaults = check('townfaults', async (b, o) => {
  await o.change(`${LIFE} d.events = [];
    ${at('am', 'Stupa', 'Amarāvati, India', 16.54, 80.52, 'IN')}
    ${at('g1', 'Peaches', 'Georgia', 33.75, -84.39, 'US')} ${at('g2', 'Wine', 'Georgia', 42, 43.5, 'GE')} ${at('l1', 'Cedar City', 'Lebanon', 36.21, -86.29, 'US')} ${at('l2', 'Home', 'Lebanon', 33.9, 35.9, '')}
    ${at('b1', 'Night watch', 'Blue boat', -50.001, -120.001, '')} ${at('b2', 'Storm', 'القارب الأحمر ⛵', -50.003, -120.003, '')} ${at('b3', 'Odd', '', 0, 0, '')}
    ${postsDay('pd', '2014-06-11', [{ name: 'Grandma’s', lat: 38.72, lon: -9.13, cc: 'PT' }, { name: 'مدرسة 🏫', lat: 38.72, lon: -9.13, cc: 'PT' }])}`);
  await openTheMap(b, o);
  // One town of the map's own list has a part of the same name (without accents) in it: the map opened with nothing.
  eq((await b.ev(tags('.md-places'))).sort(), ['Amaravati 1', 'Blue boat 1', 'Georgia 1', 'Georgia, United States of America 1', 'Lebanon 1', 'Lebanon, Tennessee 1', 'Lisbon 1', 'القارب الأحمر ⛵ 1'].sort(), 'the places');
  // Two places of one imported day at the same spot are both there.
  await pickTag(b, o, 'Lisbon');
  eq((await b.ev(tags('.md-spots'))).sort(), ['Grandma’s 1', 'مدرسة 🏫 1'].sort(), 'both places of the day');
  // The state, not the country of its name: at the side, and on the timeline.
  await pickTag(b, o, 'Georgia, United');
  eq(await b.ev(sideCards), ['g1'], 'Georgia in the United States');
  await b.ev(`(document.querySelector('[data-show-tl]').click(), 1)`);
  await o.until(`document.querySelector('#mapWin').hidden`, 'the timeline');
  await sleep(900);
  expect(/1 memory here/.test(await b.ev(`document.querySelector('#filterBar').innerText`)), `the bar says ${await b.ev(`document.querySelector('#filterBar').innerText`)}`);
});

const FLATS = `${LIFE} d.events = [];
  ${at('f1', 'First flat', 'Blue flat, London, United Kingdom', 51.545, -0.1, 'GB')} ${at('f2', 'Second flat', 'Red flat, London, United Kingdom', 51.547, -0.11, 'GB', '2016-05-01')}
  ${at('f3', 'Tennis', 'Wimbledon, United Kingdom', 51.4214, -0.2064, 'GB', '2017')} ${at('f4', 'Fog', 'London, United Kingdom', 51.6, 0.2, 'GB', '2018')}
  ${at('z1', 'Beach', 'Sintra, Portugal', 38.45, -9.6, 'PT')} ${at('u1', 'Somewhere once', 'Oslo, Norway', 59.91, 10.75, 'NO', '')}`;
const mapFaults = check('mapfaults', async (b, o) => {
  await o.change(FLATS);
  await openTheMap(b, o);
  const drawn = `[...document.querySelectorAll('#mapWin .m-pin')].map((x) => { const d = x.querySelector('.m-dot').getBoundingClientRect(); const s = document.querySelector('.map-svg').getBoundingClientRect(); return { n: +(x.textContent.trim() || 1), on: x.classList.contains('on'), x: d.x + d.width / 2, y: d.y + d.height / 2, seen: d.right > s.left && d.left < s.right && d.bottom > s.top && d.top < s.bottom }; })`;
  // A spot picked by its tag: the map goes as close as it takes, so that the pin, its label and the side say the same.
  await pickTag(b, o, 'London');
  await pickTag(b, o, 'Wimbledon', '.md-spots');
  let on = (await b.ev(drawn)).filter((x) => x.on);
  eq(on.map((x) => [x.n, x.seen]), [[1, true]], 'the pin of a spot picked by its tag');
  expect(/Wimbledon, London · 1/.test(await b.ev(`document.querySelector('.map-callout').textContent`)), 'its label');
  // From close by, a pin of two spots counts two and opens those two, not the whole town.
  await pickTag(b, o, 'London');
  await b.ev(`(document.querySelector('.map-zoom [data-mz="in"]').click(), 1)`);
  for (let i = 0; i < 12; i++) await b.ev(`(document.querySelector('.map-zoom [data-mz="in"]').click(), 1)`);
  await sleep(200);
  const near = (await b.ev(drawn)).filter((x) => x.seen);
  eq(near.map((x) => x.n).sort(), [1, 1, 2], 'London from close by');
  expect(near.every((x) => x.on), `the town is picked, and only some of its pins say so: ${J(near)}`);
  expect(await o.is(`document.querySelector('.map-callout').hidden || getComputedStyle(document.querySelector('.map-callout')).visibility === 'hidden'`), 'the label of the town stays in the air when its spots come apart');
  await b.click(near.find((x) => x.n === 2));
  await sleep(250);
  eq(await b.ev(sideCards), ['f1', 'f2'], 'the pin that says 2');
  eq(await b.ev(`document.querySelector('#mapPlaceTitle').innerText.trim()`), 'Blue flat and Red flat, London', 'its name');
  await o.shot('two');
  // The way back from one of them, and the timeline: still those two.
  await b.ev(`(document.querySelector('.map-place .md-card').click(), 1)`);
  await o.until(`document.querySelector('#mapWin').hidden && !!document.querySelector('[data-map-back]')`, 'the way back');
  await b.ev(`(document.querySelector('[data-map-back]').click(), 1)`);
  await o.until(`!!document.querySelector('.map-place .md-card.on')`, 'back at the two');
  eq(await b.ev(sideCards), ['f1', 'f2'], 'back at the two');
  await b.ev(`(document.querySelector('[data-show-tl]').click(), 1)`);
  await o.until(`document.querySelector('#mapWin').hidden`, 'the timeline');
  expect(/2 memories here/.test(await b.ev(`document.querySelector('#filterBar').innerText`)), `the bar says ${await b.ev(`document.querySelector('#filterBar').innerText`)}`);
  // One of the two goes while it is open: the other stays open.
  await openTheMap(b, o);
  await pickTag(b, o, 'London');
  for (let i = 0; i < 12; i++) await b.ev(`(document.querySelector('.map-zoom [data-mz="in"]').click(), 1)`);
  await sleep(200);
  await b.click((await b.ev(drawn)).find((x) => x.seen && x.n === 2));
  await sleep(200);
  await o.change(`d.events = d.events.filter((e) => e.id !== 'f1');`);
  await o.until(`document.querySelectorAll('.map-place .md-card').length === 1`, 'one of the two is deleted');
  eq(await b.ev(sideCards), ['f2'], 'the one that is left');
  await o.undo();
  // Moving the map draws no pin again; choosing something else above it does.
  await b.click('[data-mz="fit"]');
  await sleep(200);
  await b.ev(`(window.firstPin = document.querySelector('#mapWin .m-pin'), 1)`);
  const mid = await b.ev(`(() => { const s = document.querySelector('.map-svg').getBoundingClientRect(); return { x: s.x + s.width * 0.3, y: s.y + s.height * 0.8 }; })()`);
  const x0 = (await b.ev(drawn)).find((x) => x.n > 1).x;
  await b.drag(mid, { x: mid.x + 60, y: mid.y - 10 });
  await sleep(150);
  expect(Math.abs((await b.ev(drawn)).find((x) => x.n > 1).x - x0) > 40, 'the map didn’t move');
  expect(await o.is(`window.firstPin.isConnected`), 'every pin is drawn again while the map moves');
  await b.ev(`(() => { const s = document.querySelector('.map-scope'); s.value = String([...s.options].findIndex((x) => /Layer: Work/.test(x.textContent))); s.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
  await sleep(200);
  eq((await b.ev(drawn)).length, 0, 'the pins of a layer without places');
  await b.ev(`(() => { const s = document.querySelector('.map-scope'); s.value = '0'; s.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
  await sleep(200);
  eq((await b.ev(drawn)).length, 3, 'the pins of the whole life');
  // A spot far from the middle of the town it is named after: from close by the pin stands where you put it.
  const dot = `(() => { const c = document.querySelector('#mapWin .m-pin.on .m-dot'); return [+c.getAttribute('cx'), +c.getAttribute('cy')]; })()`;
  await pickTag(b, o, 'Sintra');
  const far = await b.ev(dot);
  for (let i = 0; i < 12; i++) await b.ev(`(document.querySelector('.map-zoom [data-mz="in"]').click(), 1)`);
  await sleep(200);
  const close = await b.ev(dot);
  expect(Math.hypot(far[0] - close[0], far[1] - close[1]) > 0.5, `the pin stays in the middle of the town: ${J([far, close])}`);
  // Nothing of it on the timeline: no button that shows nothing.
  await pickTag(b, o, 'Oslo');
  expect(await o.is(`!document.querySelector('[data-show-tl]') && /Without a date/.test(document.querySelector('.map-place').innerText)`), '“Show on timeline” for a memory without a date');
  // Find a place in a small window: the keyboard goes into what it opens, and back.
  await b.key('Escape');
  await b.setSize(420, 700);
  await sleep(350);
  await findPlace(b, 'wimb');
  await b.key('Enter');
  await sleep(300);
  expect(await o.is(`document.querySelector('.map-place').contains(document.activeElement)`), 'Enter in “Find a place” loses the keyboard in a small window');
  await b.key('Escape');
  await sleep(200);
  expect(await o.is(`document.querySelector('.map-place').hidden && document.querySelector('#mapWin .map-drawer').contains(document.activeElement)`), 'Esc loses the keyboard');
  // Quick with 10,000 memories at 3,000 spots: moving, and each step of the zoom.
  await b.setSize(1400, 900);
  await o.change(`const T = [[38.72, -9.13], [51.5, -0.12], [48.85, 2.35], [33.89, 35.5], [35.68, 139.69], [-33.87, 151.2]]; d.events = []; for (let i = 0; i < 10000; i++) { const t = T[i % 6]; const s = i % 3000; d.events.push({ id: 'm' + i, layerId: 'lc', title: 'M' + i, start: String(1990 + i % 30), end: '', notes: '', place: { name: 'Spot ' + s, lat: t[0] + (s % 50) / 90, lon: t[1] + (s % 60) / 90, cc: '' } }); }`);
  await sleep(1500);
  await findPlace(b, '');
  await b.click('[data-mz="fit"]');
  await b.ev(`(document.querySelector('#mapWin .md-places [data-key]').click(), 1)`);
  const ms = await b.ev(`(() => { const t = []; const z = document.querySelector('.map-zoom [data-mz="in"]'); for (let i = 0; i < 9; i++) { const t0 = performance.now(); z.click(); t.push(Math.round(performance.now() - t0)); } return t; })()`);
  console.log(`      zoom steps with 10,000 memories: ${ms.join(', ')} ms`);
  expect(Math.max(...ms) < 250, `a step of the zoom takes ${ms} ms`);
});

const listFaults = check('listfaults', async (b, o) => {
  const many = (n) => `for (let i = 0; i < ${n}; i++) d.events.push({ id: 'n' + i, layerId: 'lc', title: 'N' + i, start: String(2010 - i), end: '', notes: '', photos: [], links: [] });`;
  await o.change(`${LIFE} d.events = []; ${at('p', 'Summer', 'Lisbon, Portugal', 38.72, -9.13, 'PT')} ${many(45)} ${at('ud', 'One day, some day', '', 0, 0, '', '')}`);
  await openTheMap(b, o);
  await b.click('[data-list="none"]');
  await sleep(200);
  const here = `(() => { const x = document.activeElement; const r = x && x.closest('.map-place [data-row]'); return r ? [r.dataset.row, x.value ?? x.tagName] : x ? x.id || x.className || x.tagName : ''; })()`;
  // Typing in the last line drawn while a newer memory comes in: the line stays, the words and the keyboard too.
  await b.ev(`(document.querySelector('.map-place [data-row="n39"] input').focus(), 1)`);
  await b.type('Pari');
  await o.change(at('new', 'Newest', '', 0, 0, '', '2020'));
  await o.until(`!!document.querySelector('.map-place [data-row="new"]')`, 'the new memory');
  eq(await b.ev(here), ['n39', 'Pari'], 'what was being typed in the last line');
  // The line the keyboard is on goes (deleted elsewhere): on in the next one.
  await b.ev(`(document.querySelector('.map-place [data-row="n5"] input').focus(), 1)`);
  await o.change(`d.events = d.events.filter((e) => e.id !== 'n5');`);
  await o.until(`!document.querySelector('.map-place [data-row="n5"]')`, 'the line of a deleted memory');
  eq((await b.ev(here))[0], 'n6', 'the keyboard after its line went');
  // Back from a memory past the first forty: at its line.
  await b.ev(`(document.querySelector('.map-place [data-more-rows]').click(), 1)`);
  await b.ev(`(document.querySelector('.map-place [data-row="n44"] [data-ev]').click(), 1)`);
  await o.until(`document.querySelector('#mapWin').hidden && !!document.querySelector('[data-map-back]')`, 'the memory');
  await b.ev(`(document.querySelector('[data-map-back]').click(), 1)`);
  await o.until(`!!document.querySelector('.map-place [data-row="n44"]')`, 'back at line 44');
  await sleep(150);
  eq((await b.ev(here))[0], 'n44', 'the keyboard is on its line');
  // One without a date opens in its form, with the way back too.
  await b.ev(`(document.querySelector('.map-place [data-row="ud"] [data-ev]').click(), 1)`);
  await o.until(`document.querySelector('#mapWin').hidden && !!document.querySelector('.ev-form')`, 'its form');
  await sleep(100);
  await o.shot('form');
  expect(await o.is(`!!document.querySelector('.ev-form [data-map-back]')`), 'no way back to the map from a memory without a date');
  await b.click('.ev-form [data-map-back]');
  await o.until(`!!document.querySelector('.map-place [data-row="ud"]')`, 'back at the list');
  // The memory gets a place elsewhere while the map to pick one is open: what is there stays.
  await b.ev(`(document.querySelector('.map-place [data-row="n0"] [data-pick]').click(), 1)`);
  await o.until(`!!document.querySelector('.map-stage.picking .m-land path')`, 'where did it happen?');
  await b.click(`.map-stage.picking .map-svg`);
  await o.until(`!!document.querySelector('[data-pick-use]')`, 'a spot is picked');
  await o.change(`const e = d.events.find((x) => x.id === 'n0'); e.posts = [{ id: 'q', time: '2010-01-01T09:00:00', text: 'x', place: { name: 'Beirut, Lebanon', lat: 33.89, lon: 35.5, cc: 'LB' } }];`);
  await b.click('[data-pick-use]');
  await sleep(300);
  expect(!(await o.data()).events.find((e) => e.id === 'n0').place, 'a second place for a memory that had got one');
  expect(/has a place already/.test((await o.toast()) || ''), `nothing says so: “${await o.toast()}”`);
  // The last line of a list filled in: the keyboard isn't lost.
  await o.change(`d.events = d.events.filter((e) => e.id === 'p' || e.id === 'n1');`);
  await o.until(`document.querySelectorAll('.map-place [data-row]').length === 1`, 'one line left');
  await b.ev(`(document.querySelector('.map-place [data-row] input').focus(), 1)`);
  await b.type('Tokyo');
  await o.until(`[...document.querySelectorAll('.map-place .chip-sug:not([hidden]) button')].some((x) => /Japan/.test(x.textContent))`, 'Tokyo');
  await b.key('Enter');
  await o.until(`document.querySelector('.map-place').hidden`, 'the list closes');
  await sleep(150);
  expect(await o.is(`document.activeElement !== document.body && document.querySelector('#mapWin').contains(document.activeElement)`), 'the keyboard is lost after the last line');
});

const lineFaults = check('linefaults', async (b, o, dir) => {
  P.more(b, o, dir);
  // AGE and the ages: never one without the other, and never an age without its year, at any place of the window.
  await o.change(`${LIFE} d.events = []; d.chapters = [];`);
  const ruler = () => b.ev(`(() => { const t = [...document.querySelectorAll('#axis text')].filter((x) => !x.closest('#cursorTag')); const h = t.find((x) => x.textContent === 'AGE'); const at = (y) => t.filter((x) => x !== h && x.getAttribute('y') === y && +x.getAttribute('x') > 176).map((x) => [+x.getAttribute('x'), x.textContent]); return { head: !!h, ages: at('41'), years: at('21') }; })()`);
  const DAY = 864e5;
  for (let i = 0; i < 40; i++) {
    await b.ev(`(__allmylifeDayLayer.show(${Y(1983, 9)}, ${Y(1984, 2, 14) + (i - 5) * DAY * 0.4}), 1)`);
    const x = await ruler();
    expect(x.head === x.ages.length > 0, `just before the birthday (${i}): ${J(x)}`);
  }
  for (let i = 0; i < 40; i++) {
    await b.ev(`(__allmylifeDayLayer.show(${Y(1990)}, ${Y(2012) + i * 25 * DAY}), 1)`);
    const x = await ruler();
    expect(x.ages.length > 3 && x.ages.every(([p]) => x.years.some(([q]) => Math.abs(p - q) < 1)), `an age without its year (${i}): ${J(x)}`);
  }
  // Names under bars: whatever the lengths and the edge, no words over each other.
  let seed = 7;
  const rnd = (n) => ((seed = (seed * 16807) % 2147483647) % n);
  const WORDS = 'Our long blue door by the harbour with crooked stairs and رحلة طويلة إلى الجبل a small 🎉 garden'.split(' ');
  let under = 0;
  for (let i = 0; i < 60; i++) {
    let y = 1990;
    const evs = [];
    for (let k = 0; y < 2010; k++) {
      const len = 1 + rnd(4);
      evs.push(period(`r${k}`, 'la', Array.from({ length: 1 + rnd(8) }, (_, j) => WORDS[(k * 3 + j + rnd(3)) % WORDS.length]).join(' '), String(y), String(y + len)));
      y += len;
    }
    await o.change(`d.events = []; ${evs.join(' ')}`);
    await b.ev(`(__allmylifeDayLayer.show(${Y(1988 + rnd(6))}, ${Y(2004 + rnd(5), rnd(12))}), 1)`);
    const over = await b.ev(`(() => { const x = [...document.querySelectorAll('#lanes [data-ev] text')].map((e) => ({ r: e.getBoundingClientRect(), s: e.textContent })).filter((e) => e.r.width); const out = []; x.forEach((p, i) => x.slice(i + 1).forEach((q) => { if (p.r.left < q.r.right - 1 && q.r.left < p.r.right - 1 && p.r.top < q.r.bottom - 5 && q.r.top < p.r.bottom - 5) out.push(p.s + ' / ' + q.s); })); return { out, under: [...document.querySelectorAll('#lanes [data-ev]')].filter((g) => { const t = g.querySelector('text'); return t && t.getBoundingClientRect().y > g.querySelector('.shape').getBoundingClientRect().bottom - 2; }).length }; })()`);
    under += over.under;
    if (over.out.length) await o.shot(`over-${i}`);
    eq(over.out, [], `words over each other, in life ${i}`);
  }
  expect(under > 40, `only ${under} names stood under their bar: the check proves nothing`);
  // The menu of a layer or a chapter closes when the window changes size: the keyboard goes back to where it was.
  for (const [el, item] of [['[data-layer-label="lb"]', 'Edit this layer'], ['[data-ch-new]', 'Add a chapter']]) {
    await b.ev(`(document.querySelector('${el}').focus(), 1)`);
    await b.key('F10', { shift: true });
    expect((await o.menu()).includes(item), `Shift+F10 on ${el} gives ${J(await o.menu())}`);
    await b.setSize(el.includes('layer') ? 1300 : 1400, 860);
    await o.until(`document.querySelector('#ctxMenu').hidden`, 'the menu stays in the air');
    await sleep(150);
    expect(await o.is(`document.activeElement.matches('${el}')`), `the keyboard after the menu of ${el} closed: ${await b.ev(HERE)}`);
  }
  // The line of an open day: not through the picture of a period either. And the open day on its stack, over the others.
  const items = [];
  for (let i = 0; i < 28; i++) for (let k = 0; k < 2; k++) items.push(P.photo(`lf${String(i).padStart(2, '0')}${k}xx`, `2016-05-${String(i + 1).padStart(2, '0')}`));
  await o.lib();
  await o.change(`${P.PHOTOS_LAYER} d.events = [];`);
  await o.put(items);
  await b.waitFor(`__allmylifeUndo.data().events.filter((e) => e.photosDay).length === 28`, 9000);
  await o.change(`d.layers.find((l) => l.id === 'la').size = 60; d.events.push({ id: 'pp', layerId: 'la', title: 'A long trip', start: '2016-05-10', end: '2016-12-20', notes: '', photos: [{ id: 'pp1', file: 'photos/samplelf000xx.webp', thumb: '${'photos/lf000xx.webp'}', w: 4, h: 3 }], links: [] });`);
  const id = (n) => b.ev(`__allmylifeUndo.data().events.find((e) => e.photosDay === '2016-05-${n}').id`);
  const [open, later] = [await id(12), await id(20)];
  await o.show(Date.UTC(2016, 4, 5), Date.UTC(2016, 4, 25));
  await sleep(300);
  await b.click(`#lanes [data-ev="${open}"] image`);
  await o.until(`!document.querySelector('.day-sheet').hidden`, 'the day doesn’t open');
  await o.show(Date.UTC(2016, 0, 1), Date.UTC(2017, 0, 1));
  await sleep(250);
  await o.shot('line');
  const hit = await b.ev(`(() => { const p = document.querySelector('#lanes [data-ev="pp"] image').getBoundingClientRect(); const marks = [...document.querySelectorAll('#lanes .sheet-mark')].map((l) => l.getBoundingClientRect()); return { p: [p.x, p.right, p.y, p.bottom], at: marks[0] && marks[0].x, over: marks.some((m) => m.x > p.x && m.x < p.right && m.y < p.bottom - 1 && m.bottom > p.y + 1) }; })()`);
  expect(hit.at > hit.p[0] && hit.at < hit.p[1], `the line isn’t at the period’s picture: the check proves nothing: ${J(hit)}`);
  expect(!hit.over, `the line of the open day runs through a period’s picture: ${J(hit)}`);
  // (Another day of the same stack is picked too.)
  await o.pick([open, later]);
  await o.show(Date.UTC(2015, 0, 1), Date.UTC(2018, 0, 1));
  await sleep(200);
  const st = await b.ev(`(() => { const r = (x) => { const q = x.getBoundingClientRect(); return [q.x, q.y].map(Math.round); }; const days = [...document.querySelectorAll('#lanes [data-ev^="photos-"]')]; return { last: days.length && days[days.length - 1].dataset.ev, n: days.length, day: r(document.querySelector('#lanes [data-ev="${open}"] image')), stack: r(document.querySelector('#lanes .dl-stack .dl-col2')) }; })()`);
  expect(st.n === 2 && st.last === open, `the open day lies under another day of its stack: ${J(st)}`);
  expect(Math.abs(st.day[0] - st.stack[0]) <= 1 && Math.abs(st.day[1] - st.stack[1]) <= 1, `the open day isn’t exactly on its stack: ${J(st)}`);
}, P.HOOKS);

// A photo day whose place was typed: on the map where its photos were taken, and in the list of places that need a pin.
const dayFaults = check('mapdays', async (b, o, dir) => {
  P.more(b, o, dir);
  await o.lib();
  await o.change(`${P.PHOTOS_LAYER} d.events = [];`);
  await o.put([P.photo('mdayaa1', '2016-05-03', { lat: 38.7121, lon: -9.1301, place: 'Alfama, Portugal' }), P.photo('mdaybb2', '2016-05-09')]);
  await b.waitFor(`__allmylifeUndo.data().events.filter((e) => e.photosDay).length === 2`, 9000);
  await o.change(`for (const e of d.events) e.place = { name: 'بيت الجبل 🏡', lat: null, lon: null, cc: '' };`);
  await openTheMap(b, o);
  eq(await b.ev(tags('.md-places')), ['Lisbon 1'], 'the day whose photos know where they were taken');
  expect(/1 place needs a pin/.test(await b.ev(`document.querySelector('#mapWin .md-notes').innerText`)), `the typed place of photo days: ${await b.ev(`document.querySelector('#mapWin .md-notes').innerText`)}`);
  await b.click('[data-list="pin"]');
  await o.until(`document.querySelectorAll('.map-place [data-row]').length === 1`, 'the list');
  expect(/2 photo days/.test(await b.ev(`document.querySelector('.map-place [data-row]').innerText`)), 'both days');
}, P.HOOKS);
// What was seen in the pictures of these screens: numbers inside their pins, labels at their pins, names as long as there is room.
const seenFaults = check('seenfaults', async (b, o) => {
  const long = 'Junior features writer at the evening newspaper by the harbour';
  await o.change(`${LIFE} d.events = []; ${period('s1', 'la', long, '2001', '2003')} ${moment('s2', 'lc', '🎉 Everyone from the old street and both bands in the garden', '2004-05-05')} ${moment('s3', 'lc', 'رحلة طويلة إلى الجبل مع العائلة كلها في الصيف', '1998-05-05')}`);
  await o.show(Y(1996), Y(2020));
  await o.shot('names');
  const names = await b.ev(`[...document.querySelectorAll('#lanes [data-ev] text')].map((x) => x.textContent)`);
  expect(names.includes(long), `a long name is cut with nothing beside it: ${J(names)}`);
  // Moments and periods of any length with gaps between them: never words over each other, nor over the next memory, nor over the edge.
  let seed = 11;
  let longer = 0;
  const rnd = (n) => ((seed = (seed * 16807) % 2147483647) % n);
  const WORDS = 'Our long blue door by the harbour with crooked stairs and رحلة طويلة إلى الجبل a small 🎉 garden'.split(' ');
  for (let i = 0; i < 40; i++) {
    const evs = [];
    for (let y = 1990, k = 0; y < 2012; k++, y += 1 + rnd(9)) {
      const t = Array.from({ length: 2 + rnd(12) }, (_, j) => WORDS[(k * 3 + j + rnd(3)) % WORDS.length]).join(' ');
      evs.push(rnd(2) ? period(`g${k}`, 'la', t, String(y), String(y + 1)) : moment(`g${k}`, 'la', t, `${y}-05-05`));
    }
    await o.change(`d.events = []; ${evs.join(' ')}`);
    await o.show(Y(1988 + rnd(6)), Y(2006 + rnd(9)));
    const r = await b.ev(`(() => { const x = [...document.querySelectorAll('#lanes [data-ev]')].flatMap((g) => [...g.querySelectorAll('text, .shape')].map((e) => ({ id: g.dataset.ev, w: e.tagName === 'text', r: e.getBoundingClientRect(), s: e.textContent }))).filter((e) => e.r.width); const out = []; for (const p of x) { if (!p.w) continue; if (p.r.left >= innerWidth - 2) continue; if (p.r.right > innerWidth) out.push(p.s + ' / the edge'); for (const q of x) if (p.id !== q.id && p.r.left < q.r.right - 1 && q.r.left < p.r.right - 1 && p.r.top < q.r.bottom - 5 && q.r.top < p.r.bottom - 5) out.push(p.s + ' / ' + (q.s || q.id)); } return { out, longer: x.filter((p) => p.w && p.r.width > 245).length }; })()`);
    if (r.out.length) await o.shot(`over-${i}`);
    eq(r.out, [], `words over something, in life ${i}`);
    longer += r.longer;
  }
  expect(longer > 10, `only ${longer} names went on beside their memory: the check proves nothing`);
  // The year beside the months is the one they begin in, and not said twice when they begin with its January.
  const corner = () => b.ev(`[...document.querySelectorAll('#axis text')].filter((x) => +x.getAttribute('x') < 176).map((x) => x.textContent)`);
  await o.show(Y(2003, 3), Y(2007));
  expect((await corner()).includes('2003'), `beside months that begin in April 2003: ${J(await corner())}`);
  await o.show(Y(2003), Y(2007));
  expect((await corner()).includes('YEAR'), `beside months that begin in January 2003: ${J(await corner())}`);
  // The map: thousands of memories, a spot whose pin holds more than itself, cards without a picture.
  await o.change(`${LIFE} d.layers.find((l) => l.id === 'lb').glyph = ''; d.layers.find((l) => l.id === 'lb').icon = '🏝️'; d.events = Array.from({ length: 10000 }, (_, i) => ({ id: 'q' + i, layerId: i % 2 ? 'lb' : 'lc', title: 'M' + i, start: '2010', end: '', notes: '', photos: [], links: [], place: i < 9994 ? { name: i % 6 ? 'London, United Kingdom' : 'Paris, France', lat: i % 6 ? 51.5 : 48.85, lon: i % 6 ? -0.12 : 2.35, cc: i % 6 ? 'GB' : 'FR' } : { name: i % 2 ? 'Alfama, Lisbon, Portugal' : 'Lisbon, Portugal', lat: i % 2 ? 38.7131 : 38.7167, lon: i % 2 ? -9.13 : -9.1333, cc: 'PT' } }));`);
  await openTheMap(b, o);
  await pickTag(b, o, 'London');
  await o.shot('big');
  const pins = await b.ev(`[...document.querySelectorAll('#mapWin .m-pin')].map((g) => ({ n: g.textContent.trim(), text: g.querySelector('text').getBoundingClientRect().width, dot: g.querySelector('.m-dot').getBoundingClientRect().width }))`);
  expect(pins.some((p) => p.n === '8328') && pins.every((p) => p.text <= p.dot - 5), `a number fills its pin: ${J(pins)}`);
  const gap = () => b.ev(`(() => { const c = document.querySelector('.map-callout').getBoundingClientRect(); const p = document.querySelector('.m-pin.on .m-dot').getBoundingClientRect(); return document.querySelector('.map-callout').classList.contains('below') ? c.top - p.bottom : p.top - c.bottom; })()`);
  expect(Math.abs((await gap()) - 11) < 5, `the label stands ${await gap()} px from its pin`);
  await pickTag(b, o, 'Lisbon');
  await pickTag(b, o, 'Alfama', '.md-spots');
  await o.shot('spot');
  eq(await b.ev(`[document.querySelector('.m-pin.on text').textContent, document.querySelector('.mc-label').textContent]`), ['6', 'Alfama · 3 of 6 in Lisbon'], 'a spot under the pin of its town');
  expect(Math.abs((await gap()) - 11) < 5, `the label of a spot stands ${await gap()} px from its pin`);
  // The layer's own mark where there is no picture, an icon or an emoji.
  const mark = () => b.ev(`[...document.querySelectorAll('.map-place .md-pic.none')].slice(0, 3).map((x) => x.querySelector('svg.md-icon') ? 'icon' : x.textContent.trim())`);
  eq(await mark(), ['🏝️', '🏝️', '🏝️'], 'cards of a layer with an emoji');
  await pickTag(b, o, 'Paris');
  eq(await mark(), ['icon', 'icon', 'icon'], 'cards of a layer with an icon');
});

// ── What the second review found (30 Dec 2026). Every fault is tried, and all that fail are named at once.
const faults = (name, fn, opts) => check(name, async (b, o, dir) => {
  const bad = [];
  let n = 0;
  await fn(b, o, async (what, run) => {
    if (process.env.ALLMYLIFE_FAULT && !what.includes(process.env.ALLMYLIFE_FAULT)) return;
    n++;
    try { await run(); } catch (err) { bad.push(`${what}: ${String(err.message).split('\n')[0].slice(0, 400)}`); }
  }, dir);
  expect(n, `no fault has “${process.env.ALLMYLIFE_FAULT}” in its name`);
  expect(!bad.length, `${bad.length} of ${n} wrong:\n    ${bad.join('\n    ')}`);
}, opts);
const PINS = `[...document.querySelectorAll('#mapWin .m-pin')].map((x) => { const d = x.querySelector('.m-dot').getBoundingClientRect(); const s = document.querySelector('.map-svg').getBoundingClientRect(); return { n: +(x.textContent.trim() || 1), on: x.classList.contains('on'), x: d.x + d.width / 2, y: d.y + d.height / 2, r: d.width / 2, seen: d.right > s.left && d.left < s.right && d.bottom > s.top && d.top < s.bottom }; })`;
const mapAgain = faults('mapagain', async (b, o, one) => {
  // (Each begins with its own memories and the map closed.)
  const life = async (evs) => {
    for (let i = 0; i < 4 && !(await o.is(`document.querySelector('#mapWin').hidden && document.querySelector('#popover').hidden && document.querySelector('#modal').hidden`)); i++) await b.key('Escape'), await sleep(120);
    await b.ev(`(document.querySelector('#filterBar [data-fb="clear"]')?.click(), 1)`);
    await o.change(`${LIFE} d.events = []; ${evs}`);
  };
  const map = async (evs) => (await life(evs), await openTheMap(b, o));
  const callout = () => b.ev(`(() => { const c = document.querySelector('.map-callout'); return c.hidden || getComputedStyle(c).visibility === 'hidden' ? '' : c.textContent; })()`);
  const zoom = async (n) => { for (let i = 0; i < n; i++) await b.ev(`(document.querySelector('.map-zoom [data-mz="in"]').click(), 1)`); await sleep(150); };
  const kb = () => b.ev(`(() => { const x = document.activeElement; const r = x && x.closest('.map-place [data-row]'); return !x || x === document.body ? 'lost' : r ? r.dataset.row : x.matches('[data-more-rows]') ? 'more' : x.className || x.tagName; })()`);

  await one('the name of a town that two countries have', async () => {
    await map(`${at('c1', 'Beach', 'Chuí, Brazil', -33.697, -53.46, 'BR')} ${at('c2', 'Border', 'Chui, Uruguay', -33.6931, -53.46, 'UY')} ${at('c3', 'Typed long ago', 'Chuí, Brazil', -33.699, -53.459, '')}`);
    eq((await b.ev(`[...document.querySelectorAll('#mapWin .md-places [data-key]')].map((x) => x.title + ' ' + x.querySelector('small').textContent)`)).sort(), ['Chui, Uruguay 1', 'Chuí, Brazil 2'], 'the towns');
  });
  await one('a country’s name on a spot in another country', async () => {
    await map(`${at('g1', 'River', 'Georgia', 32.08, -81.09, 'US')} ${at('g2', 'Peaches', 'Georgia', 33.75, -84.39, 'GE')} ${at('g3', 'Wine', 'Georgia', 42, 43.5, 'US')} ${at('g4', 'Tbilisi', 'Georgia', 41.7, 44.8, 'GE')}
      ${at('l1', 'Woods', 'Luxembourg', 49.95, 5.6, 'BE')} ${at('l2', 'Bank', 'Luxembourg', 49.75, 6.1, 'LU')} ${at('h1', 'Sea', 'Croatia', 44.45, 16.4, 'HR')} ${at('t1', 'Hills', 'Tuscany, Italy', 43.32, 11.33, 'IT')} ${at('t2', 'City', 'Tuscany, Italy', 43.77, 11.25, 'IT')}`);
    const all = await b.ev(`Object.fromEntries([...document.querySelectorAll('#mapWin .md-places [data-key]')].map((x) => [x.title, +x.querySelector('small').textContent]))`);
    eq([all['Georgia, United States of America'], all.Georgia, all.Luxembourg, all.Croatia, all['Tuscany, Italy'], Object.keys(all).some((x) => /Savannah/.test(x))], [2, 2, 1, 1, 2, false], `the places ${J(all)}`);
    // Its country put right while the map is open, and taken back.
    await o.change(`d.events.find((e) => e.id === 'l1').place.cc = 'LU'; d.events.find((e) => e.id === 'l1').place.lat = 49.8; d.events.find((e) => e.id === 'l1').place.lon = 6.05;`);
    await sleep(200);
    expect((await b.ev(tags('.md-places'))).includes('Luxembourg 2'), `after the change: ${J(await b.ev(tags('.md-places')))}`);
  });
  await one('only the country code changes', async () => {
    await map(`${at('e1', 'Fog', 'Chui', -33.695, -53.46, 'BR')}`);
    const title = () => b.ev(`document.querySelector('#mapWin .md-places [data-key]').title`);
    eq(await title(), 'Chuí, Brazil', 'at first');
    await o.change(`d.events[0].place.cc = 'UY';`);
    await sleep(200);
    eq(await title(), 'Chui, Uruguay', 'after the change');
    await o.undo();
    await sleep(200);
    eq(await title(), 'Chuí, Brazil', 'after Undo');
  });
  await one('names that differ only by an accent', async () => {
    await map(`${at('n1', 'A', 'Peña', -50.001, -120.001, '')} ${at('n2', 'B', 'Pena', -50.001, -120.001, '')} ${at('n3', 'C', 'عَلم', -48.001, -110.001, '')} ${at('n4', 'D', 'عِلم', -48.001, -110.001, '')} ${at('n5', 'E', 'PEÑA', -50.001, -120.001, '')}`);
    eq((await b.ev(tags('.md-places'))).sort(), ['Pena 1', 'Peña 2', 'عَلم 1', 'عِلم 1'].sort(), 'the places');
    await findPlace(b, 'pena');
    eq((await b.ev(tags('.md-places'))).length, 2, 'both are found without accents');
    await findPlace(b, '');
  });
  await one('two places at one position', async () => {
    await map(`${at('o1', 'Storm', 'Blue boat', -50.001, -120.001, '')} ${at('o2', 'Calm', 'القارب الأحمر ⛵', -50.001, -120.001, '')} ${at('o3', 'Rain', 'Third boat', -50.001, -120.001, '')}`);
    const got = [];
    for (let i = 0; i < 3; i++) {
      await b.click((await b.ev(PINS)).sort((p, q) => p.x - q.x || p.y - q.y)[i]); // (the side that opens makes the map narrower)
      await sleep(200);
      got.push((await b.ev(sideCards)).join());
    }
    await o.shot('boats');
    eq(got.sort(), ['o1', 'o2', 'o3'], 'what their pins open');
  });
  await one('a small pin beside a big one', async () => {
    await map(`for (let i = 0; i < 150; i++) d.events.push({ id: 'b' + i, layerId: 'lc', title: 'B' + i, start: '2010', end: '', notes: '', place: { name: 'Blue flat, London, United Kingdom', lat: 51.5, lon: -0.12, cc: 'GB' } }); ${at('s1', 'Small', 'Red flat, London, United Kingdom', 51.5, 0.05, 'GB')}`);
    await pickTag(b, o, 'London');
    // (As far out as the two are still apart.)
    const wheel = (d) => b.ev(`(() => { const s = document.querySelector('.map-svg'); const r = s.getBoundingClientRect(); s.dispatchEvent(new WheelEvent('wheel', { deltaY: ${d}, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, bubbles: true, cancelable: true })); return document.querySelectorAll('#mapWin .m-pin').length; })()`);
    await zoom(12);
    eq((await b.ev(PINS)).length, 2, 'from close by');
    let n = 2;
    for (let i = 0; i < 400 && n === 2; i++) n = await wheel(6);
    for (let i = 0; i < 40 && n === 1; i++) n = await wheel(-3);
    const [big, small] = (await b.ev(PINS)).sort((p, q) => q.n - p.n);
    const d = Math.hypot(big.x - small.x, big.y - small.y);
    expect(big.n === 150 && small.n === 1 && d > 21 && d < 24.5, `the check proves nothing: ${J([big, small, d])}`);
    await b.click(small);
    await sleep(200);
    eq(await b.ev(sideCards), ['s1'], 'a click in the middle of the small one');
    await b.click(big);
    await sleep(300);
    expect((await b.ev(sideCards)).length === 150, 'a click in the middle of the big one');
    await o.shot('beside');
  });
  await one('a memory of a country far from its middle', async () => {
    await map(`${at('m1', 'River', 'Brazil', -33.2, -53.2, 'BR')} ${at('m2', 'Home', 'Beirut, Lebanon', 33.89, 35.5, 'LB')}`);
    await zoom(9);
    await pickTag(b, o, 'Brazil');
    const on = (await b.ev(PINS)).filter((p) => p.on);
    expect(on.length === 1 && on[0].seen, `picked by its tag, its pin is out of sight: ${J(on)}`);
    const s = await b.ev(`(() => { const r = document.querySelector('.map-svg').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    expect(Math.hypot(on[0].x - s.x, on[0].y - s.y) < 30, `its pin isn’t in the middle: ${J([on[0], s])}`);
  });
  await one('a spot found by its name while the side is closed', async () => {
    const T = [[38.72, -9.13, 'Lisbon, Portugal', 'PT'], [48.85, 2.35, 'Paris, France', 'FR'], [35.68, 139.69, 'Tokyo, Japan', 'JP'], [33.89, 35.5, 'Beirut, Lebanon', 'LB'], [40.71, -74, 'New York, United States of America', 'US'], [52.52, 13.41, 'Berlin, Germany', 'DE'], [41.9, 12.48, 'Rome, Italy', 'IT'], [30.04, 31.24, 'Cairo, Egypt', 'EG']];
    await map(T.map(([la, lo, t, cc], i) => `${at(`a${i}`, 'A', `Corner${i}, ${t}`, la, lo, cc)} ${at(`z${i}`, 'Z', `Market${i}, ${t}`, la, lo + (0.08 + i * 0.02) / Math.cos((la * Math.PI) / 180), cc)}`).join(' '));
    const shared = [];
    for (let i = 0; i < T.length; i++) {
      await findPlace(b, `market${i}`);
      await b.key('Enter');
      await sleep(250);
      const on = (await b.ev(PINS)).filter((p) => p.on);
      if (on.length !== 1 || on[0].n !== 1 || !on[0].seen) shared.push([i, on.map((p) => p.n)]);
      // (Could it have one of its own, from as close as the map goes?)
      if (shared.length && shared[shared.length - 1][0] === i) { await zoom(8); if ((await b.ev(PINS)).some((p) => p.on && p.n > 1)) shared.pop(); }
      await b.ev(`(document.querySelector('.map-place [data-back]').click(), 1)`);
      await b.click('[data-mz="fit"]');
      await sleep(120);
    }
    eq(shared, [], 'spots that share a pin though they have room from closer by');
    await findPlace(b, '');
  });
  await one('a spot across the 180° line from its town', async () => {
    await map(`${at('r1', 'Ice', 'Cabin, Egvekinot, Russia', 66.32, 179.99, 'RU')} ${at('r2', 'Home', 'Beirut, Lebanon', 33.89, 35.5, 'LB')}`);
    await zoom(1);
    await b.click('[data-mz="fit"]');
    await pickTag(b, o, 'Egvekinot');
    await zoom(9);
    const x = await b.ev(`+document.querySelector('#mapWin .m-pin.on .m-dot').getAttribute('cx')`);
    expect(x > 500, `its pin stands at the other end of the map (${x})`);
    expect((await b.ev(PINS)).some((p) => p.on && p.seen), 'and out of sight');
  });
  await one('some spots under one pin, after a change and on the way back', async () => {
    await map(FLATS.replace(`${LIFE} d.events = [];`, ''));
    await pickTag(b, o, 'London');
    await zoom(12);
    await b.click((await b.ev(PINS)).find((x) => x.seen && x.n === 2));
    await sleep(200);
    expect(/Blue flat and Red flat · 2/.test(await callout()) || /Blue flat and Red flat, London · 2/.test(await callout()), `the label at first: “${await callout()}”`);
    // On the timeline: the bar names what is left when one goes.
    await b.ev(`(document.querySelector('[data-show-tl]').click(), 1)`);
    await o.until(`document.querySelector('#mapWin').hidden`, 'the timeline');
    const bar = () => b.ev(`document.querySelector('#filterBar').innerText.replace(/\\s+/g, ' ')`);
    expect(/Blue flat and Red flat, London.*2 memories here/.test(await bar()), `the bar: ${await bar()}`);
    await o.change(`d.events = d.events.filter((e) => e.id !== 'f1');`);
    await sleep(200);
    expect(/Red flat, London.*1 memory here/.test(await bar()) && !/Blue/.test(await bar()), `the bar after one went: ${await bar()}`);
    await o.undo();
    await sleep(200);
    expect(/Blue flat and Red flat, London.*2 memories here/.test(await bar()), `the bar after Undo: ${await bar()}`);
    await openTheMap(b, o);
    await pickTag(b, o, 'London');
    await zoom(12);
    await b.click((await b.ev(PINS)).find((x) => x.seen && x.n === 2));
    await sleep(200);
    await b.ev(`(document.querySelector('.map-place .md-card').click(), 1)`);
    await o.until(`document.querySelector('#mapWin').hidden && !!document.querySelector('[data-map-back]')`, 'the way back');
    await b.ev(`(document.querySelector('[data-map-back]').click(), 1)`);
    await o.until(`!!document.querySelector('.map-place .md-card.on')`, 'back at the two');
    await sleep(150);
    await o.shot('back');
    expect(/Red flat/.test(await callout()), `the label after the way back: “${await callout()}”`);
    await zoom(12);
    await o.change(`d.events = d.events.filter((e) => e.id !== 'f1');`);
    await o.until(`document.querySelectorAll('.map-place .md-card').length === 1`, 'one of the two is deleted');
    await sleep(100);
    expect(/Red flat/.test(await callout()), `the label after one went: “${await callout()}”`);
    await b.click('[data-mz="fit"]');
    await sleep(150);
    expect(/Red flat · 1 of 3 in London/.test(await callout()), `its label under the pin of the town: “${await callout()}”`);
  });
  await one('Back to map, and the question before it taken back', async () => {
    const toForm = async () => {
      await b.click('[data-list="none"]');
      await sleep(150);
      await b.ev(`(document.querySelector('.map-place [data-row="ud"] [data-ev]').click(), 1)`);
      await o.until(`!!document.querySelector('.ev-form [data-map-back]')`, 'its form');
      if (await o.is(`document.querySelector('#popover [data-extra="place"]').hidden`)) await o.press('#popover [data-reveal="place"]');
      await sleep(80);
      await b.ev(`(document.querySelector('#popover [data-place-field] input').focus(), 1)`);
      await b.type('Zzyzx');
      await sleep(200);
      await b.ev(`(document.querySelector('.ev-form [data-map-back]').click(), 1)`);
      await o.until(`!!document.querySelector('#popover [data-ask]')`, 'it asks about what was typed');
    };
    await map(`${at('p', 'Summer', 'Lisbon, Portugal', 38.72, -9.13, 'PT')} ${at('ud', 'One day', '', 0, 0, '', '')}`);
    await toForm();
    await b.key('Escape');
    await sleep(100);
    expect(await o.is(`!document.querySelector('#popover').hidden && !document.querySelector('#popover [data-ask]')`), 'Esc takes the question back');
    await b.ev(`(document.querySelector('.ev-form [data-close]').click(), 1)`);
    await o.until(`!!document.querySelector('#popover [data-ask]')`, 'the × asks too');
    await b.ev(`(document.querySelector('#popover [data-ask-no]').click(), 1)`);
    await o.until(`document.querySelector('#popover').hidden`, 'the form closes');
    await sleep(500);
    expect(await o.is(`document.querySelector('#mapWin').hidden`), 'the map opens though nobody asked for it any more');
    // Answered: the map comes, at the list.
    await openTheMap(b, o);
    await toForm();
    await b.ev(`(document.querySelector('#popover [data-ask-no]').click(), 1)`);
    await o.until(`!document.querySelector('#mapWin').hidden && !!document.querySelector('.map-place [data-row="ud"]')`, 'back at the list once it is answered');
  });
  await one('the keyboard on “Show more” while the list changes', async () => {
    const many = (n) => `for (let i = 0; i < ${n}; i++) d.events.push({ id: 'n' + i, layerId: 'lc', title: 'N' + i, start: String(2010 - i), end: '', notes: '', photos: [], links: [] });`;
    await map(`${at('p', 'Summer', 'Lisbon, Portugal', 38.72, -9.13, 'PT')} ${many(45)}`);
    await b.click('[data-list="none"]');
    await sleep(200);
    await b.ev(`(document.querySelector('.map-place [data-more-rows]').focus(), 1)`);
    await o.change(at('new', 'Newest', '', 0, 0, '', '2020'));
    await o.until(`!!document.querySelector('.map-place [data-row="new"]')`, 'the new memory');
    eq(await kb(), 'more', 'the keyboard after a new memory');
    await o.change(`d.events = d.events.filter((e) => !/^n(1\\d|2\\d)$/.test(e.id));`);
    await o.until(`!document.querySelector('.map-place [data-more-rows]')`, 'nothing more to show');
    expect(/^n/.test(await kb()), `the keyboard after “Show more” went: ${await kb()}`);
  });
  await one('a line that is gone when its map to pick on closes', async () => {
    await map(`${at('p', 'Summer', 'Lisbon, Portugal', 38.72, -9.13, 'PT')} ${at('w1', 'One', '', 0, 0, '', '2012')} ${at('w2', 'Two', '', 0, 0, '', '2011')} ${at('w3', 'Three', '', 0, 0, '', '2010')}`);
    await b.click('[data-list="none"]');
    await sleep(200);
    await b.ev(`(document.querySelector('.map-place [data-row="w2"] [data-pick]').focus(), document.querySelector('.map-place [data-row="w2"] [data-pick]').click(), 1)`);
    await o.until(`!!document.querySelector('.map-stage.picking .m-land path')`, 'where did it happen?');
    await b.click(`.map-stage.picking .map-svg`);
    await o.until(`!!document.querySelector('[data-pick-use]')`, 'a spot is picked');
    await o.change(`d.events = d.events.filter((e) => e.id !== 'w2');`);
    await sleep(200);
    await b.ev(`(document.querySelector('[data-pick-use]').focus(), document.querySelector('[data-pick-use]').click(), 1)`);
    await sleep(300);
    expect(/no longer there/.test((await o.toast()) || ''), `nothing says so: “${await o.toast()}”`);
    eq(await kb(), 'w3', 'the keyboard');
  });
  // (The last one: it reads the timeline from the disk again.)
  await one('a position without a name', async () => {
    await life(`d.events.push({ id: 'q1', layerId: 'lc', title: 'Nameless', start: '2015', end: '', notes: '', photos: [], links: [], place: { name: '', lat: 38.7121, lon: -9.1301, cc: 'PT' } }, { id: 'q2', layerId: 'lc', title: 'Nothing', start: '2015', end: '', notes: '', photos: [], links: [], place: { name: ' ', lat: null, lon: null, cc: '' } });`);
    await b.ev('__allmylifeUndo.save().then(() => 1)');
    await b.ev('(location.reload(), 1)').catch(() => 0);
    await sleep(500);
    await b.waitFor(`window.__allmylifeUndo && __allmylifeUndo.data() && __allmylifeUndo.data().events.length === 2`, 15000);
    const got = await b.ev(`__allmylifeUndo.data().events.map((e) => e.place && [e.place.name, e.place.lat])`);
    eq(got, [['38.712, -9.130', 38.7121], null], 'the places read again');
  });
});

const lineAgain = faults('lineagain', async (b, o, one, dir) => {
  await one('the year beside months that begin in December', async () => {
    await o.change(`${LIFE} d.events = [];`);
    await b.setSize(2400, 900); // (wide: there more than one month passes in the first twentieth)
    await sleep(400);
    const corner = () => b.ev(`[...document.querySelectorAll('#axis text')].filter((x) => +x.getAttribute('x') < 176 && x.getAttribute('y') === '21').map((x) => x.textContent)`);
    const says = [];
    for (const [a, days] of [[Y(2003, 11), 650], [Y(2003, 11, 5), 300], [Y(2003, 10, 20), 90], [Y(2003, 11, 28), 40], [Y(2003, 11, 31), 900], [Y(2004, 0, 2), 500]]) {
      await o.show(a, a + days * 864e5);
      // The first month or day that shows, and its year: January says its own.
      const first = await b.ev(`[...document.querySelectorAll('#axis text')].filter((x) => +x.getAttribute('x') > 176 && x.getAttribute('y') === '21').map((x) => x.textContent)[0]`);
      const c = (await corner()).join();
      const year = /\d{4}/.test(first) ? (c === 'YEAR' ? 'YEAR' : '2003') : /Dec|Nov/.test(first) ? '2003' : '2004';
      if (c !== year) says.push([new Date(a).toISOString().slice(0, 10), days, first, c]);
    }
    await b.setSize(1400, 900);
    await sleep(400);
    eq(says, [], 'the year in the corner');
  });
  await one('10,000 names in one row', async () => {
    await o.change(`${LIFE} d.events = []; for (let i = 0; i < 10000; i++) d.events.push({ id: 'k' + i, layerId: 'lc', title: 'M ' + i, start: new Date(${Y(1760)} + i * 10 * 864e5).toISOString().slice(0, 10), end: '', notes: '' });`);
    await o.show(Y(1790), Y(1790, 3));
    const row = await b.ev(`__allmylifeDayLayer.lanes().find((x) => x.id === 'lc').rows`);
    const ms = await b.ev(`(() => { const t = []; for (let i = 0; i < 5; i++) t.push(__allmylifeDayLayer.renderMs()); return Math.round(t.sort((a, b) => a - b)[2]); })()`);
    console.log(`      a redraw with 10,000 memories in ${row} row(s): ${ms} ms`);
    expect(ms < 90, `a redraw takes ${ms} ms`);
  });
  await o.change(`${LIFE} d.events = [];`);
  P.more(b, o, dir);
  await o.lib();
  await o.change(`${P.PHOTOS_LAYER} d.events = [];`);
  // The first day has one photo, the others three.
  const items = [];
  for (let i = 0; i < 12; i++) for (let k = 0; k < (i ? 3 : 1); k++) items.push(P.photo(`la${String(i).padStart(2, '0')}${k}xx`, `2016-05-${String(i + 1).padStart(2, '0')}`));
  await o.put(items);
  await b.waitFor(`__allmylifeUndo.data().events.filter((e) => e.photosDay).length === 12`, 9000);
  const id = (n) => b.ev(`__allmylifeUndo.data().events.find((e) => e.photosDay === '2016-05-${n}').id`);
  const [open, other] = [await id('01'), await id('06')];
  await one('a photo day under the keyboard, when the window gets narrow', async () => {
    // (Its menu open, or not; from the keyboard, or from the mouse.)
    for (const how of ['keyboard', 'keyboard menu', 'mouse menu']) {
      await o.show(Date.UTC(2016, 3, 28), Date.UTC(2016, 4, 16));
      await sleep(250);
      await b.ev(`(document.querySelector('#lanes [data-ev="${other}"]').focus(), 1)`);
      if (how === 'keyboard menu') await b.key('F10', { shift: true });
      if (how === 'mouse menu') await o.right(`#lanes [data-ev="${other}"] image`);
      expect((await o.is(`document.querySelector('#ctxMenu').hidden`)) === (how === 'keyboard'), `${how}: the menu`);
      await b.setSize(560, 700);
      await sleep(500);
      const r = await b.ev(`(() => { const x = document.activeElement; return { menu: !document.querySelector('#ctxMenu').hidden, on: x === document.body ? 'lost' : x.dataset.ev ? 'the day' : x.dataset.dlm ? 'its stack' : x.id, day: !!document.querySelector('#lanes [data-ev="${other}"]'), mode: __allmylifeDayLayer.lanes().find((l) => l.id === 'l_ph').mode }; })()`);
      await b.setSize(1400, 900);
      await sleep(400);
      console.log(`      ${how}: ${J(r)}`);
      expect(r.mode === 'stacks' && !r.menu, `${how}: the check proves nothing: ${J(r)}`);
      expect(['the day', 'its stack'].includes(r.on), `${how}: the keyboard is ${r.on}`);
    }
  });
  await one('an open day of one photo under a picked one of three', async () => {
    await o.show(Date.UTC(2016, 3, 28), Date.UTC(2016, 4, 16));
    await sleep(250);
    await b.click(`#lanes [data-ev="${open}"] image`);
    await o.until(`!document.querySelector('.day-sheet').hidden`, 'the day doesn’t open');
    await o.pick([open, other]);
    await o.show(Date.UTC(2015, 0, 1), Date.UTC(2018, 0, 1));
    await sleep(250);
    const top = await b.ev(`(() => { const e = document.querySelector('#lanes [data-ev="${open}"] image'); const q = e.getBoundingClientRect(); const over = [...document.querySelectorAll('#lanes image')].filter((x) => { const r = x.getBoundingClientRect(); return r.x < q.x + q.width / 2 && r.right > q.x + q.width / 2 && r.y < q.y + q.height / 2 && r.bottom > q.y + q.height / 2; }); return { n: over.length, own: over[over.length - 1].getAttribute('href') === e.getAttribute('href') }; })()`);
    await o.shot('open');
    expect(top.n > 1 && top.own, `the picture on top isn’t the open day’s: ${J(top)}`);
  });
  await one('a picture dragged over the line of the open day', async () => {
    await o.pick([]);
    if (await o.is(`document.querySelector('.day-sheet').hidden`)) {
      await o.show(Date.UTC(2016, 3, 28), Date.UTC(2016, 4, 16));
      await b.click(`#lanes [data-ev="${open}"] image`);
      await o.until(`!document.querySelector('.day-sheet').hidden`, 'the day doesn’t open');
    }
    await o.change(`d.layers.find((l) => l.id === 'lc').size = 72; d.events.push({ id: 'dp', layerId: 'lc', title: 'Dragged', start: '2016-05-04', end: '', notes: '', photos: [{ id: 'dp1', file: 'photos/la000xx.webp', thumb: 'photos/la000xx.webp', w: 4, h: 3 }], links: [] });`);
    await o.show(Date.UTC(2016, 3, 24), Date.UTC(2016, 4, 12));
    await sleep(250);
    const mid = (s) => b.ev(`(() => { const r = document.querySelector('${s}').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    const from = await mid(`#lanes [data-ev="dp"] image`);
    const to = (await mid('#lanes .sheet-mark')).x;
    const mouse = (type, x) => b.cdp('Input.dispatchMouseEvent', { type, x, y: from.y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
    await mouse('mousePressed', from.x);
    for (const k of [0.1, 0.4, 0.7, 1]) await mouse('mouseMoved', from.x + (to - from.x) * k), await sleep(60);
    await sleep(120);
    const r = await b.ev(`(() => { const p = document.querySelector('#lanes .dragging image')?.getBoundingClientRect(); if (!p) return null; const m = [...document.querySelectorAll('#lanes .sheet-mark')].map((x) => x.getBoundingClientRect()); return { at: m[0].x > p.x && m[0].x < p.right, over: m.some((x) => x.y < p.bottom - 1 && x.bottom > p.y + 1) }; })()`);
    for (const k of [0.6, 0.2, 0]) await mouse('mouseMoved', from.x + (to - from.x) * k), await sleep(40);
    await mouse('mouseReleased', from.x);
    expect(r && r.at, `the picture isn’t at the line: the check proves nothing: ${J(r)}`);
    expect(!r.over, 'the line runs through it');
  });
  await one('a photo day whose photos have a typed place', async () => {
    for (let i = 0; i < 4 && !(await o.is(`document.querySelector('.day-sheet').hidden`)); i++) await b.key('Escape'), await sleep(120);
    await o.put([P.photo('lbaa1xx', '2017-03-03', { place: 'بيت الجبل 🏡' }), P.photo('lbaa2xx', '2017-03-03', { place: 'بيت الجبل 🏡' }), P.photo('lbaa3xx', '2017-03-03', { lat: 38.7121, lon: -9.1301, place: 'Alfama, Portugal' }),
      P.photo('lbbb1xx', '2017-03-05', { place: 'Beirut, Lebanon' }), P.photo('lbbb2xx', '2017-03-05', { lat: 33.89, lon: 35.5, place: 'Beirut, Lebanon' }), P.photo('lbcc1xx', '2017-03-07', { place: 'Nowhere known' })]);
    await b.waitFor(`__allmylifeUndo.data().events.filter((e) => /^2017/.test(e.photosDay || '')).length === 3`, 9000);
    await openTheMap(b, o);
    eq((await b.ev(tags('.md-places'))).sort(), ['Beirut 1', 'Lisbon 1'], 'the days whose photos know where they were taken');
  });
}, P.HOOKS);

// ── What the third review found (30 Dec 2026), the last one.
const mapLast = faults('maplast', async (b, o, one, dir) => {
  const shut = async () => { for (let i = 0; i < 5 && !(await o.is(`document.querySelector('#mapWin').hidden && document.querySelector('#popover').hidden && document.querySelector('#modal').hidden && document.querySelector('.day-sheet').hidden`)); i++) await b.key('Escape'), await sleep(120); };
  const life = async (evs) => {
    await shut();
    await b.ev(`(document.querySelector('#filterBar [data-fb="clear"]')?.click(), 1)`);
    await o.change(`${LIFE} d.events = []; ${evs}`);
  };
  const map = async (evs) => (await life(evs), await openTheMap(b, o));
  const zoom = async (n) => { for (let i = 0; i < n; i++) await b.ev(`(document.querySelector('.map-zoom [data-mz="in"]').click(), 1)`); await sleep(150); };
  const titles = () => b.ev(`Object.fromEntries([...document.querySelectorAll('#mapWin .md-places [data-key]')].map((x) => [x.title, +x.querySelector('small').textContent]))`);
  const bar = () => b.ev(`document.querySelector('#filterBar').hidden ? '' : document.querySelector('#filterBar').innerText.replace(/\\s+/g, ' ')`);
  const onTimeline = async () => (await b.ev(`(document.querySelector('[data-show-tl]').click(), 1)`), await o.until(`document.querySelector('#mapWin').hidden`, 'the timeline'));
  const kb = () => b.ev(`(() => { const x = document.activeElement; const r = x && x.closest('.map-place [data-row]'); return !x || x === document.body ? 'lost' : r ? r.dataset.row : x.dataset.ev || (x.dataset.dlm ? 'a stack' : x.id || x.className || x.tagName); })()`);

  await one('the country that is named, against the distance and the code', async () => {
    await map(`${at('a1', 'Bike', 'Putte, Netherlands', 51.06, 4.63, 'BE')} ${at('a2', 'Fort', 'Heusden, Netherlands', 51.4, 5.2, '')} ${at('a3', 'Coast', 'Chuí, Brazil', -33.6931, -53.46, 'UY')}`);
    const all = await titles();
    eq(Object.keys(all).sort(), ['Chuí, Brazil', 'Heusden, Netherlands', 'Putte, Netherlands'], 'the towns');
  });
  await one('a country’s name with a wrong or an unknown code', async () => {
    await map(`${at('g1', 'Wine', 'Georgia', 41.7, 44.8, 'ZZ')} ${at('g2', 'Bank', 'Luxembourg', 49.7, 6.4, 'BE')} ${at('g3', 'River', 'Georgia', 32.08, -81.09, 'ZZ')}`);
    const all = await titles();
    eq([all.Georgia, all.Luxembourg, all['Georgia, United States of America']], [1, 1, 1], `the places ${J(all)}`);
  });
  await one('a state, far from every town', async () => {
    await map(`${at('d1', 'Bears', 'Alaska', 63.07, -151, 'US')} ${at('d2', 'Port', 'Alaska', 61.2, -149.9, 'US')} ${at('d3', 'Desert', 'Western Australia, Australia', -24, 122, '')} ${at('d4', 'Beach', 'Western Australia, Australia', -31.95, 115.86, 'AU')} ${at('d5', 'Boat', 'Alaska', -50, -120, '')}`);
    eq((await b.ev(tags('.md-places'))).sort(), ['Alaska 1', 'Alaska, United States of America 2', 'Western Australia 2'], 'the places');
  });
  await one('two posts of a day at one spot on a border', async () => {
    await map(`d.events.push({ id: 'po', layerId: 'lc', title: 'A day', start: '2015-05-01', end: '', notes: '', photos: [], links: [], posts: [{ id: 'p1', time: '2015-05-01T09:00:00', text: 'One', place: { name: 'Chui', lat: -33.695, lon: -53.46, cc: 'BR' } }, { id: 'p2', time: '2015-05-01T10:00:00', text: 'Two', place: { name: 'Chui', lat: -33.695, lon: -53.46, cc: 'UY' } }] });`);
    eq(Object.keys(await titles()).sort(), ['Chui, Uruguay', 'Chuí, Brazil'], 'the towns');
  });
  await one('a town whose spots lie across the 180° line, picked from close by', async () => {
    await map(`${at('r1', 'Ice', 'Cabin, Egvekinot, Russia', 66.6, 179.95, 'RU')} ${at('r3', 'Fish', 'Pier, Egvekinot, Russia', 66.05, 179.95, 'RU')} ${at('r2', 'Home', 'Beirut, Lebanon', 33.89, 35.5, 'LB')}`);
    await pickTag(b, o, 'Egvekinot');
    await zoom(12);
    await pickTag(b, o, 'Beirut');
    await pickTag(b, o, 'Egvekinot');
    const pins = await b.ev(PINS);
    expect(pins.some((p) => p.seen), `the map shows none of its pins: ${J(pins)}`);
  });
  await one('one of several places at one position, picked by its tag', async () => {
    await map(Array.from({ length: 9 }, (_, i) => at(`o${i}`, `Day ${i}`, `Boat ${i}`, -50.001, -120.001, '')).join(' '));
    for (const n of [0, 8]) {
      await pickTag(b, o, `Boat ${n}`);
      const d = await b.ev(`(() => { const p = document.querySelector('.m-pin.on .m-dot').getBoundingClientRect(); const s = document.querySelector('.map-svg').getBoundingClientRect(); return Math.round(Math.hypot(p.x + p.width / 2 - s.x - s.width / 2, p.y + p.height / 2 - s.y - s.height / 2)); })()`);
      expect(d < 4, `boat ${n} stands ${d} px from the middle`);
    }
  });
  await one('the words of the filter bar after something was renamed', async () => {
    await map(`${at('w1', 'Fado', 'the blue flat, Lisbon, Portugal', 38.7121, -9.1301, 'PT')} ${at('w2', 'Tiles', 'the blue flat, Lisbon, Portugal', 38.7121, -9.1301, 'PT')} ${at('w3', 'Tea', 'Baixa, Lisbon, Portugal', 38.7102, -9.1373, 'PT')}`);
    await b.ev(`(() => { const s = document.querySelector('.map-scope'); s.value = [...s.options].find((x) => /^Layer: /.test(x.textContent) && s.options.length).value; for (const x of s.options) { s.value = x.value; s.dispatchEvent(new Event('change', { bubbles: true })); if (/^Layer: /.test(x.textContent) && document.querySelectorAll('#mapWin .md-places [data-key]').length) break; } return 1; })()`);
    await sleep(200);
    await pickTag(b, o, 'Lisbon');
    await pickTag(b, o, 'the blue flat', '.md-spots');
    await onTimeline();
    expect(/the blue flat, Lisbon · Layer: /.test(await bar()), `the bar at first: ${await bar()}`);
    await o.change(`d.layers.find((l) => l.id === 'lc').name = 'Big days 🎈'; for (const e of d.events) if (/blue/.test(e.place.name)) e.place.name = 'The Blue Flat, Lisbon, Portugal';`);
    await sleep(200);
    expect(/The Blue Flat, Lisbon · Layer: Big days 🎈/.test(await bar()), `the bar after both were renamed: ${await bar()}`);
  });
  await one('the map to pick on is closed after its line went away', async () => {
    await map(`${at('p', 'Summer', 'Lisbon, Portugal', 38.72, -9.13, 'PT')} ${at('w1', 'One', '', 0, 0, '', '2012')} ${at('w2', 'Two', '', 0, 0, '', '2011')} ${at('w3', 'Three', '', 0, 0, '', '2010')}`);
    await b.click('[data-list="none"]');
    await sleep(200);
    for (const [row, js, next] of [['w1', `d.events.find((e) => e.id === 'w3').notes = 'x';`, 'w1'], ['w2', `d.events = d.events.filter((e) => e.id !== 'w2');`, 'w3']]) {
      await b.ev(`(document.querySelector('.map-place [data-row="${row}"] [data-pick]').focus(), document.querySelector('.map-place [data-row="${row}"] [data-pick]').click(), 1)`);
      await o.until(`!!document.querySelector('.map-stage.picking .m-land path')`, 'where did it happen?');
      await o.change(js);
      await sleep(200);
      await b.key('Escape');
      await o.until(`document.querySelector('#modal').hidden`, 'Esc closes it');
      await sleep(150);
      eq(await kb(), next, `the keyboard, after ${row}`);
    }
  });
  await one('3,000 places far from land', async () => {
    await map(`for (let i = 0; i < 3000; i++) d.events.push({ id: 's' + i, layerId: 'lc', title: 'S' + i, start: '2010', end: '', notes: '', photos: [], links: [], place: { name: 'Buoy ' + i, lat: -58 + (i % 60) * 0.5, lon: -140 + Math.floor(i / 60) * 0.7, cc: '' } });`);
    const ms = await b.ev(`(() => { const s = document.querySelector('.map-scope'); const t = []; for (let i = 0; i < 3; i++) { const a = performance.now(); s.dispatchEvent(new Event('change', { bubbles: true })); t.push(Math.round(performance.now() - a)); } return t; })()`);
    console.log(`      the map drawn again with 3,000 places: ${ms.join(', ')} ms`);
    expect(ms[2] < 600, `the map takes ${ms.join(', ')} ms`);
  });
  await life('');
  P.more(b, o, dir);
  await o.lib();
  await o.change(`${P.PHOTOS_LAYER} d.events = [];`);
  await o.put([P.photo('mlaa1xx', '2017-03-03', { lat: -50.001, lon: -120.001 }), P.photo('mlaa2xx', '2017-03-03', { lat: -50.002, lon: -120.002 }), P.photo('mlbb1xx', '2017-03-05', { lat: 38.7121, lon: -9.1301, place: 'Alfama, Portugal' }), P.photo('mlbb2xx', '2017-03-05', { lat: -51, lon: -120 }), P.photo('mlcc1xx', '2017-03-07')]);
  await b.waitFor(`__allmylifeUndo.data().events.filter((e) => e.photosDay).length === 3`, 9000);
  await one('a photo with coordinates and no place', async () => {
    await openTheMap(b, o);
    eq((await b.ev(tags('.md-places'))).sort(), ['-50.001, -120.001 1', 'Lisbon 1'], 'the days');
    await shut();
  });
  await one('a photo with a place that arrives while that place is lit', async () => {
    await openTheMap(b, o);
    await pickTag(b, o, 'Lisbon');
    await onTimeline();
    expect(/1 photo day here/.test(await bar()), `the bar at first: ${await bar()}`);
    // (As an import does it: written, then read again; nothing on the timeline changes.)
    await D.testOp(b.port, 'write', { by: 'import:few', items: [P.photo('mlcc2xx', '2017-03-07', { lat: 38.7121, lon: -9.1301, place: 'Alfama, Portugal' })] });
    await b.ev('__allmylifeUndo.lib.load(false).then(() => 1)');
    await sleep(400);
    expect(/2 photo days here/.test(await bar()), `the bar after the photo came: ${await bar()}`);
  });
  const day = (n) => b.ev(`__allmylifeUndo.data().events.find((e) => e.photosDay === '2016-05-${n}').id`);
  await life('');
  await o.change(`${P.PHOTOS_LAYER} d.events = [];`);
  const items = [];
  for (let i = 0; i < 12; i++) for (let k = 0; k < (i === 7 ? 1 : 3); k++) items.push(P.photo(`mm${String(i).padStart(2, '0')}${k}xx`, `2016-05-${String(i + 1).padStart(2, '0')}`));
  await o.put(items);
  await b.waitFor(`__allmylifeUndo.data().events.filter((e) => /^2016/.test(e.photosDay || '')).length === 12`, 9000);
  await one('two picked days in one stack', async () => {
    const [early, late] = [await day('06'), await day('08')];
    await o.show(Date.UTC(2016, 3, 28), Date.UTC(2016, 4, 16));
    await sleep(250);
    await o.pick([early, late]);
    await o.show(Date.UTC(2015, 0, 1), Date.UTC(2018, 0, 1));
    await sleep(250);
    const r = await b.ev(`(() => { const e = document.querySelector('#lanes [data-ev="${late}"] image'); const q = e.getBoundingClientRect(); const over = [...document.querySelectorAll('#lanes image')].filter((x) => { const r = x.getBoundingClientRect(); return r.x < q.x + q.width / 2 && r.right > q.x + q.width / 2 && r.y < q.y + q.height / 2 && r.bottom > q.y + q.height / 2; }); const hit = document.elementFromPoint(q.x + q.width / 2, q.y + q.height / 2).closest('[data-ev]'); return { n: over.length, top: over[over.length - 1].getAttribute('href') === e.getAttribute('href'), hit: hit && hit.dataset.ev === ${J(late)} }; })()`);
    await o.shot('picked');
    await o.pick([]);
    expect(r.n > 1 && r.hit, `the check proves nothing: ${J(r)}`);
    expect(r.top, 'the picture on top isn’t the one a click takes');
  });
  await one('a day under the keyboard that goes into a stack out of sight', async () => {
    const lost = [];
    let stacks = 0;
    for (const n of ['07', '08', '12']) for (const len of [60, 90, 130]) for (const from of [0, 0.6]) {
      const id = await day(n);
      const a = Date.UTC(2016, 4, Number(n)) - from * 864e5;
      await o.show(a - 864e5, a + 12 * 864e5);
      await sleep(80);
      await b.ev(`(document.querySelector('#lanes [data-ev="${id}"]').focus(), 1)`);
      await o.show(a, a + len * 864e5);
      await sleep(80);
      const r = await b.ev(`({ mode: __allmylifeDayLayer.lanes().find((l) => l.id === 'l_ph').mode, day: !!document.querySelector('#lanes [data-ev="${id}"]') })`);
      if (r.mode === 'stacks' && !r.day) stacks++;
      if ((await kb()) === 'lost') lost.push(`day ${n}, ${len} days, from ${from}: ${J(r)}`);
    }
    expect(stacks > 2, 'the check proves nothing');
    eq(lost, [], 'the keyboard is lost');
  });
  // (The last one: it reads the timeline from the disk again.)
  await one('two days of one date, and empty coordinates', async () => {
    await life('');
    const pday = (id, date, x) => `d.events.push({ id: '${id}', layerId: 'l_ph', title: 'Untitled', start: '${date}', end: '', notes: '', photos: [], links: [], people: [], tags: [], related: [], place: null, photosDay: '${date}', ...${J(x)} });`;
    await o.change(`${P.PHOTOS_LAYER} ${pday('t1', '2012-03-03', { notes: 'It rained', place: { name: '', lat: -50, lon: -120, cc: '' } })} ${pday('t2', '2012-03-03', { title: 'Market day' })}
      ${pday('t3', '2012-03-05', { notes: 'Sun', place: { name: 'بيت تيتا 🏡', lat: 38.7, lon: -9.1, cc: 'PT' }, coverItem: 'none' })} ${pday('t4', '2012-03-05', { title: 'Picnic', place: { name: 'Elsewhere', lat: 40, lon: 3, cc: '' } })}
      ${pday('t5', '2012-03-07', { notes: 'Wind', place: { name: '', lat: -50, lon: -120, cc: '' } })} ${pday('t6', '2012-03-07', { place: { name: 'The lighthouse', lat: -50.2, lon: -120, cc: '' } })}
      d.events.push({ id: 'e1', layerId: 'lc', title: 'Attic', start: '2015', end: '', notes: '', photos: [], links: [], place: { name: 'Attic', lat: '', lon: ' ', cc: '' } }, { id: 'e2', layerId: 'lc', title: 'Nothing', start: '2015', end: '', notes: '', photos: [], links: [], place: { name: '', lat: ' ', lon: '', cc: '' } });`);
    await b.ev('__allmylifeUndo.save().then(() => 1)');
    await b.ev('(location.reload(), 1)').catch(() => 0);
    await sleep(500);
    await b.waitFor(`window.__allmylifeUndo && __allmylifeUndo.data() && __allmylifeUndo.data().events.some((e) => e.id === 'e1')`, 15000);
    const got = await b.ev(`__allmylifeUndo.data().events.filter((e) => /^2012/.test(e.start)).sort((x, y) => (x.start < y.start ? -1 : 1)).map((e) => [e.title, e.notes, e.place && e.place.name])`);
    eq(got, [['Market day', 'It rained', '-50.000, -120.000'], ['Picnic', 'Sun', 'Elsewhere'], ['Untitled', 'Wind', 'The lighthouse']], 'the days read again');
    eq(await b.ev(`['e1', 'e2'].map((id) => { const p = __allmylifeUndo.data().events.find((e) => e.id === id).place; return p && [p.name, p.lat, p.lon]; })`), [['Attic', null, null], null], 'the empty coordinates');
  });
}, P.HOOKS);

module.exports = { mapLast, mapAgain, lineAgain, names, keys, win, menus, tint, day, edges, towns, pins, places, empty, townFaults, mapFaults, listFaults, lineFaults, dayFaults, seenFaults };
