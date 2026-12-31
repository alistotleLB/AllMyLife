/*
 * Looking back, from the UX review of 29 Dec 2026 (docs/ARCHITECTURE.md, "Looking back").
 *   npm test -- --only lifepage     What was my life like in…: a year, a month, a day; from Explore, the search and the years
 *   npm test -- --only lifehard     the same with nothing saved, Arabic and long names, no birthday, and 10,000 memories
 *   npm test -- --only tripmem      photo days that belong together, offered as one memory
 *   npm test -- --only otdaround    On this day on an empty day: this month in other years, Surprise me
 *   npm test -- --only lookfaults   what the reviews found
 *   npm test -- --only chapterpage  a page for each chapter, opened with a click on it
 */
'use strict';
const { tools } = require('./safekeeping.cjs');
const { more } = require('./photos-people.cjs');
const fs = require('fs');
const path = require('path');
const PICS = fs.readdirSync(path.join(__dirname, '..', 'public', 'example')).filter((f) => /\.webp$/.test(f)).slice(0, 3);
const J = JSON.stringify;
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };
const eq = (got, want, what) => expect(J(got) === J(want), `${what}: ${J(got)} instead of ${J(want)}`);
const shots = process.argv.includes('--shots'); // (then with real pictures)
const check = (name, fn, opts = {}) => ({ withDemo, shots }) => withDemo(name, async (b, dir) => {
  await b.setSize(1400, 900);
  const o = tools(b, shots, name);
  o.change = (js) => b.ev(`(__allmylifeUndo.change((d) => { ${js} }, 'Made for a check'), new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(1)))))`);
  // A row of the page: its label, and what it says, a line each.
  o.rows = () => b.ev(`Object.fromEntries([...document.querySelectorAll('#modalCard .lk-row')].map((r) => [r.querySelector('.lk-k').textContent.trim(), [...r.querySelectorAll('.lk-v > *')].map((x) => (x.querySelector('.lk-av') ? x.querySelector('b') : x).innerText.replace(/\\s+/g, ' ').trim())]))`);
  o.head = () => b.ev(`[(document.querySelector('.lk h2') || {}).innerText || '', (document.querySelector('.lk-age') || {}).innerText || ''].map((x) => x.replace(/\\s+/g, ' ').trim())`);
  o.life = (at) => b.ev(`(__allmylifeLook.life(${J(at)}), new Promise((r) => setTimeout(() => r(1), 60)))`);
  o.shut2 = () => o.is(`document.querySelector('#modal').hidden`);
  // The three pictures of the trip to Tokyo, as real files.
  o.pics = async () => {
    fs.mkdirSync(path.join(dir, 'photos'), { recursive: true });
    ['lkpict01', 'lkpict02', 'lkpict03'].forEach((n, i) => fs.copyFileSync(path.join(__dirname, '..', 'public', 'example', PICS[i]), path.join(dir, 'photos', `${n}.webp`)));
    await o.change(`const e = d.events.find((x) => x.id === 'e2'); e.photos = ${J([pic('lkpict01'), pic('lkpict02'), pic('lkpict03')])}; e.cover = 'lkpict01';`);
  };
  await fn(b, o, dir);
}, opts);

const ev = (id, layerId, title, start, end = '', more = {}) => ({ id, layerId, title, start, end, notes: '', photos: [], links: [], ...more });
const pic = (id) => ({ id, file: `${id}.webp`, thumb: `${id}.webp`, w: 400, h: 300 });
function seed(d) {
  d.settings.birth = '1990-08-10';
  d.layers = [
    { id: 'lc', name: 'Country', icon: '🌍', glyph: 'globe', color: '#4f86e8', kind: 'period', places: 'country' },
    { id: 'lh', name: 'Home', glyph: 'home', color: '#e8892d', kind: 'period' },
    { id: 'lw', name: 'Work', glyph: 'work', color: '#5468c4', kind: 'period' },
    { id: 'ls', name: 'Education', glyph: 'school', color: '#7b62e0', kind: 'period' },
    { id: 'lr', name: 'Relationships', glyph: 'heart', color: '#e05577', kind: 'period' },
    { id: 'le', name: 'Events', glyph: 'star', color: '#e2a614', kind: 'moment' },
    { id: 'lm', name: 'Movies', glyph: 'film', color: '#5468c4', kind: 'moment', holds: 'movie' },
    { id: 'lx', name: 'Hidden', glyph: 'star', color: '#888888', kind: 'moment', hidden: true },
  ];
  d.people = [{ id: 'p1', name: 'Mum' }, { id: 'p2', name: 'Dad' }, { id: 'p3', name: 'Tobi' }, { id: 'p4', name: 'Lena' }];
  d.titles = [{ id: 't1', kind: 'movie', title: 'Saffron', year: '2014' }];
  d.chapters = [
    { id: 'c1', name: 'School years', start: '1996-09', end: '2008-08', color: '#2aa9c4' },
    { id: 'c2', name: 'London years', start: '2008-09', end: '2018-04', color: '#7b62e0' },
  ];
  d.events = [
    ev('a1', 'lc', 'Nigeria', '1990-08', '2008-08'),
    ev('a2', 'lc', 'United Kingdom', '2008-09', '2018-04'),
    ev('h1', 'lh', 'The house in Ibadan', '1990-08', '2008-08', { people: ['p1', 'p2'] }),
    ev('h2', 'lh', 'Flat in Peckham', '2008-09', '2018-04'),
    ev('w1', 'lw', 'Junior reporter, Pulse Magazine', '2013-10', '2018-04'),
    ev('s1', 'ls', 'Queen’s College Ibadan', '2001-09', '2007-07'),
    ev('r1', 'lr', 'Tobi', '2005-01', '', { ongoing: true, people: ['p3'] }),
    ev('e1', 'le', 'Moved to London', '2008-09-14'),
    ev('e2', 'le', 'Cherry blossoms in Tokyo', '2015-04-02', '2015-04-16', { people: ['p1', 'p4'], place: { name: 'Tokyo, Japan', lat: 35.68, lon: 139.69, cc: 'jp' } }),
    ev('e3', 'le', 'Some time that year', '2008'),
    ev('e4', 'lx', 'Hidden thing', '2015-06-01'),
    ev('m1', 'lm', 'Saffron', '2015-05-09', '', { titles: ['t1'], solo: true }),
  ];
}

// ── 18 and I1
const life = check('lifepage', async (b, o) => {
  await o.pics();
  // From Explore, in the place of the scrubber's line.
  await b.click('#exploreBtn');
  eq(await b.ev(`[...document.querySelectorAll('#ctxMenu > button')].map((x) => x.querySelector('span').textContent.trim())`), ['Play your life', 'On this day', 'What was my life like in…', 'Your life in numbers', 'Snapshot', 'A keepsake to share'], 'Explore');
  await b.click('#ctxMenu [data-ctx="life"]');
  await o.until(`!!document.querySelector('#modal:not([hidden]) .lk')`, 'the page didn’t open');
  await b.key('Escape');
  await o.closed('Esc');
  // A month, as drawn.
  await o.life('2008-08');
  eq(await o.head(), ['August 2008', 'Age 17–18'], 'August 2008');
  const m = await o.rows();
  expect(/^The house in Ibadan/.test(m.Home[0]) && m.Home.length === 1, `Home: ${J(m.Home)}`);
  expect(/^Nigeria/.test(m.Country[0]), `Country: ${J(m.Country)}`);
  eq(m.Work, ['Nothing at this moment'], 'Work');
  expect(/^School years.*last month/.test(m.Chapter[0]), `Chapter: ${J(m.Chapter)}`);
  eq(m.People, ['Dad', 'Mum', 'Tobi'].sort(), 'People');
  const around = m['Around then'].join(' / ');
  expect(/Queen’s College Ibadan ended July 2007/.test(around) && /Moved to London 14 September 2008/.test(around), `Around then: ${around}`);
  expect(!/Some time that year/.test(around) && /1 memory is dated only 2008/.test(await o.modal()), `a memory without a month: ${await o.modal()}`);
  await o.shot('month');
  // The arrows and the arrow keys go one step; the date opens three boxes.
  await b.click('[data-lk-step="1"]');
  eq((await o.head())[0], 'September 2008', '›');
  await b.key('ArrowLeft');
  await b.key('ArrowLeft');
  eq((await o.head())[0], 'July 2008', '←');
  await b.click('[data-lk-date]');
  eq(await b.ev(`document.activeElement.name`), 'lky', 'the keyboard is in the year');
  await o.shot('jump');
  await b.ev(`(() => { const f = document.querySelector('.lk-jump'); f.elements.lky.value = '2015'; f.elements.lkm.value = ''; f.requestSubmit(); return 1; })()`);
  // A year.
  eq(await o.head(), ['2015', 'Age 24–25'], '2015');
  const y = await o.rows();
  expect(/^Junior reporter, Pulse Magazine/.test(y.Work[0]), `Work: ${J(y.Work)}`);
  expect(y['That year'].length === 1 && /^Cherry blossoms in Tokyo/.test(y['That year'][0]), `That year: ${J(y['That year'])}`);
  expect(/^Saffron 9 May 2015/.test(y.Watched[0]), `Watched: ${J(y.Watched)}`);
  eq(y.Music, ['Nothing saved for 2015'], 'Music');
  eq(await b.ev(`document.querySelectorAll('.lk-pics button').length`), 3, 'its photos');
  await o.shot('year');
  // A day, 29 February included, and never past today.
  await o.life('2012-02-29');
  eq((await o.head())[0], '29 February 2012', 'a leap day');
  await b.click('[data-lk-step="1"]');
  eq((await o.head())[0], '1 March 2012', 'the day after');
  await o.life('2150');
  eq(await b.ev(`[document.querySelector('.lk h2').innerText.trim(), document.querySelector('[data-lk-step="1"]').disabled]`), [String(new Date().getFullYear()), true], 'the future');
  await o.life('1980');
  eq((await o.head())[1], 'Before you were born', '1980');
  // What it shows opens; a chapter opens over it, and Esc comes back.
  await o.life('2015');
  await b.click('.lk [data-lk-go="ch:c2"]');
  await o.until(`/London years/.test(document.querySelector('.lk h2').textContent)`, 'the chapter’s page');
  await b.key('Escape');
  eq((await o.head())[0], '2015', 'Esc in the chapter');
  await b.click('.lk [data-lk-go="ev:e2"]');
  await o.until(`document.querySelector('#modal').hidden && /Cherry blossoms/.test(document.querySelector('#popover').textContent) && !document.querySelector('#popover').hidden`, 'the memory didn’t open');
  await b.key('Escape');
  // From the search: a year, a month, a day.
  for (const [say, at] of [['2015', '2015'], ['august 2008', 'August 2008'], ['14 sep 2008', '14 September 2008']]) {
    await b.ev(`(() => { const s = document.querySelector('#search'); s.focus(); s.value = ${J(say)}; s.dispatchEvent(new Event('input', { bubbles: true })); return new Promise((r) => setTimeout(() => r(1), 300)); })()`);
    await o.press('#searchResults [data-life-go]');
    await o.until(`!!document.querySelector('#modal:not([hidden]) .lk')`, `${say}: no page`);
    eq((await o.head())[0], at, `from the search: ${say}`);
    await b.key('Escape');
    await b.ev(`(document.querySelector('#searchClear').click(), 1)`);
  }
  eq(await b.ev(`(() => { const s = document.querySelector('#search'); s.value = '2150'; s.dispatchEvent(new Event('input', { bubbles: true })); const r = !!document.querySelector('#searchResults [data-life-go]'); document.querySelector('#searchClear').click(); return r; })()`), false, 'a year still to come');
  // From the years: the card there leads on to the page.
  await b.ev(`(__allmylifeScrub.open('2015-04-10'), 1)`);
  await b.click('#scrubCard [data-scrub-life]');
  await o.until(`!!document.querySelector('#modal:not([hidden]) .lk') && document.querySelector('#scrub').hidden`, 'from the years');
  eq((await o.head())[0], 'April 2015', 'from the years');
}, { tweak: seed });

const hard = check('lifehard', async (b, o) => {
  await o.life('1961');
  expect(/Nothing saved for 1961 yet/.test(await o.modal()), `an empty year: ${await o.modal()}`);
  expect(await o.is(`document.querySelector('.lk [data-lk-at]')`), 'an empty year doesn’t lead to the nearest one with memories');
  await o.shot('empty');
  await b.click('.lk [data-lk-at]');
  eq((await o.head())[0], '1990', 'the nearest year with something');
  await b.key('Escape');
  await o.change(`d.settings.birth = ''; d.events = [
    { id: 'x1', layerId: 'lh', title: 'بيت جدّتي في طرابلس قرب البحر', start: '2001', end: '2003', notes: '', photos: [], people: ['x1p'] },
    { id: 'x2', layerId: 'le', title: ${J('A very long name for one memory that goes on and on '.repeat(5))}, start: '2002-05-05', notes: '', photos: [] },
    { id: 'x3', layerId: 'le', title: '<img src=x onerror=alert(1)> 🎂', start: '2002-06', notes: '', photos: [] }]; d.people.push({ id: 'x1p', name: 'ليلى حدّاد 🎈' });`);
  await o.life('2002');
  const r = await o.rows();
  expect(/بيت جدّتي/.test(r.Home[0]) && r.People[0] === 'ليلى حدّاد 🎈' && r['That year'].length === 2 && r['That year'].some((x) => x.includes('<img src=x')), `awkward names: ${J(r)}`);
  expect(await o.is(`document.querySelector('.lk [data-lk-birth]')`), 'without a birthday it doesn’t ask for one');
  expect(await o.is(`(() => { const c = document.querySelector('.lk'); return c.scrollWidth <= c.clientWidth + 1; })()`), 'a long name runs out of the page');
  await o.shot('awkward');
  await b.key('Escape');
  await o.change(`d.events = Array.from({ length: 10000 }, (_, i) => ({ id: 'n' + i, layerId: 'le', title: 'Memory ' + i, start: '2010-' + String(1 + i % 12).padStart(2, '0'), notes: '', photos: [], people: ['p' + (1 + i % 4)] }));`);
  const ms = await b.ev(`(() => { const t = performance.now(); __allmylifeLook.life('2010'); return performance.now() - t; })()`);
  expect(ms < 600, `a year with 10,000 memories takes ${Math.round(ms)} ms`);
  const n = await b.ev(`document.querySelectorAll('.lk [data-lk-go^="ev:"]').length`);
  expect(n < 40, `${n} memories at once`);
  await b.click('.lk [data-lk-more="evs"]');
  expect(await b.ev(`document.querySelectorAll('.lk [data-lk-go^="ev:"]').length`) > n, 'Show more shows no more');
  await b.key('Escape');
  await o.change('d.events = []; d.chapters = [];');
  await o.life('2010-05');
  expect(/Nothing saved for May 2010 yet/.test(await o.modal()) && !(await o.is(`document.querySelector('.lk [data-lk-at]')`)), 'an empty timeline');
}, { tweak: seed });

// ── I8
const chapter = check('chapterpage', async (b, o) => {
  await o.pics();
  await b.click('#chapters [data-ch="c2"]');
  await o.until(`!!document.querySelector('#modal:not([hidden]) .lk')`, 'a click on a chapter didn’t open its page');
  eq(await o.head(), ['London years', 'September 2008 – April 2018 · age 18–27'], 'its head');
  const r = await o.rows();
  eq([r.People, r.Places], [['Lena', 'Mum', 'Tobi'], ['Tokyo']], 'its people and places');
  eq(await b.ev(`document.querySelectorAll('.lk-pics button').length`), 3, 'its photos');
  await o.shot('page');
  await b.click('.lk [data-lk-zoom]');
  await o.closed('Zoom');
  await b.ev('new Promise((r) => setTimeout(() => r(1), 700))');
  const v = await b.ev(`(() => { const s = document.querySelector('#chapters [data-ch="c2"] rect').getBoundingClientRect(); const w = document.querySelector('#lanesWrap').getBoundingClientRect(); return s.width / w.width; })()`);
  expect(v > 0.5 && v < 1, `the chapter fills ${v} of the timeline`);
  await b.ev(`(document.querySelector('#chapters [data-ch="c2"]').focus(), 1)`);
  await b.key('Enter');
  await b.click('.lk [data-lk-play]');
  await o.until(`!document.querySelector('#player').hidden && document.querySelector('#modal').hidden`, 'Play this chapter');
  await b.key('Escape');
  await b.click('#chapters [data-ch="c2"]');
  await b.click('.lk [data-lk-edit]');
  await o.until(`document.querySelector('.chapter-form [name="name"]') && document.querySelector('.chapter-form [name="name"]').value === 'London years'`, 'Edit');
  await b.key('Escape');
  await b.ev('new Promise((r) => setTimeout(() => r(1), 200))');
  // An empty one, and a photo opened from the page comes back to it.
  await o.change(`d.chapters.push({ id: 'c3', name: 'سنوات بيروت — ${'long '.repeat(14)}', start: '1960', end: '1965', color: '#557799' });`);
  await b.ev(`(__allmylifeLook.chapter('c3'), 1)`);
  expect(/Nothing saved in this chapter yet/.test(await o.modal()) && !(await o.is(`document.querySelector('.lk [data-lk-play]')`)), `an empty chapter: ${await o.modal()}`);
  await o.shot('empty');
  await b.key('Escape');
  await b.ev(`(__allmylifeLook.chapter('c2'), 1)`);
  await b.click('.lk-pics button');
  await o.until(`!document.querySelector('#lightbox').hidden`, 'the photo');
  await b.key('Escape');
  await o.until(`document.querySelector('#lightbox').hidden && !document.querySelector('#modal').hidden`, 'back from the photo');
}, { tweak: seed });

// ── I5
const around = check('otdaround', async (b, o) => {
  const open = (md) => b.ev(`(__allmylifeOnThisDay.open(${J(md)}, '2026-12-29'), new Promise((r) => setTimeout(() => r(1), 80)))`);
  await o.change(`d.events.push({ id: 'z1', layerId: 'le', title: 'Northern lights', start: '2019-12', notes: '', photos: [] }, { id: 'z2', layerId: 'le', title: 'سوق العيد', start: '2012-12-24', notes: '', photos: [] }, { id: 'z3', layerId: 'lx', title: 'Hidden December', start: '2011-12-02', notes: '', photos: [] }, { id: 'z4', layerId: 'le', title: 'This year', start: '2026-12-03', notes: '', photos: [] });`);
  await open('12-29');
  await b.click('#otdPanel [data-otd-look="month"]');
  eq(await b.ev(`[...document.querySelectorAll('#otdPanel .otd-look [data-otd-open]')].map((x) => x.dataset.otdOpen)`), ['z1', 'z2'], 'December in other years, newest first');
  await o.shot('month');
  await b.click('#otdPanel [data-otd-look="any"]');
  const one = () => b.ev(`(document.querySelector('#otdPanel .otd-look [data-otd-open]') || { dataset: {} }).dataset.otdOpen`);
  const seen = [await one()];
  expect(/Surprise from \d{4}/.test(await o.text('#otdPanel .otd-look')), `a surprise says: ${await o.text('#otdPanel .otd-look')}`);
  for (let i = 0; i < 12; i++) { await b.click('#otdPanel [data-otd-look="any"]'); seen.push(await one()); }
  expect(seen.every((x) => x && !['z3', 'z4', 'e4'].includes(x)), `a surprise from a hidden layer or from this year: ${J(seen)}`);
  expect(seen.every((x, i) => !i || x !== seen[i - 1]), `the same twice in a row: ${J(seen)}`);
  await o.shot('surprise');
  // Another day starts afresh; a month without anything has no button for it; nothing at all, neither.
  await b.click('#otdPanel [data-otd-step="1"]');
  expect(!(await o.is(`document.querySelector('#otdPanel .otd-look')`)), 'the surprise stays on the next day');
  await open('02-11');
  eq(await b.ev(`[...document.querySelectorAll('#otdPanel [data-otd-look]')].map((x) => x.dataset.otdLook)`), ['any'], 'February');
  await o.change('d.events = [];');
  await open('02-11');
  eq(await b.ev(`document.querySelectorAll('#otdPanel [data-otd-look]').length`), 0, 'an empty timeline');
}, { tweak: seed });

// ── I2
const PHOTOS_LAYER = `d.layers.push({ id: 'l_ph', name: 'Photos', icon: '', glyph: 'camera', color: '#3f7d78', kind: 'moment', size: 32 }); d.settings.photosLayer = 'l_ph';`;
const photo = (id, taken, x = {}) => ({ id, kind: 'photo', origin: 'import:few', file: `photos/${id}.webp`, thumb: `photos/${id}.webp`, state: 'stored', w: 4, h: 3, bytes: 1000, shows: 1, on_timeline: 1, taken: `${taken}T10:00:00`, taken_from: 'exif', ...x });
const trip = check('tripmem', async (b, o, dir) => {
  Object.assign(o, more(b, {}, dir));
  const lib = await b.ev(`typeof __allmylifeLook.trips`);
  eq(lib, 'function', 'the days that belong together');
  const T = (js) => b.ev(`__allmylifeLook.tripsOf(${js})`);
  const days = (from, n, place, each) => J(Array.from({ length: n }, (_, i) => ({ day: new Date(Date.parse(from) + i * 864e5).toISOString().slice(0, 10), place, n: each })));
  const brief = (l) => l.map((x) => [x.start, x.end, x.place, x.n]);
  eq(brief(await T(days('2024-04-03', 4, 'Lisbon, Portugal', 3))), [['2024-04-03', '2024-04-06', 'Lisbon, Portugal', 12]], 'four days in Lisbon');
  eq(brief(await T(days('2024-04-03', 2, 'Lisbon, Portugal', 3))), [], 'too few pictures');
  eq(brief(await T(days('2024-04-03', 60, 'Lisbon, Portugal', 3))), [], 'two months: living there');
  eq(brief(await T(days('2024-04-03', 1, '', 24))), [['2024-04-03', '2024-04-03', '', 24]], 'one full day without a place');
  // Home, where most days are, is no trip; a day without a place between two of one trip belongs to it.
  eq(brief(await T(`${days('2020-01-01', 1, 'Beirut', 9)}.concat(Array.from({ length: 40 }, (_, i) => ({ day: new Date(Date.UTC(2021, 0, 1 + i * 5)).toISOString().slice(0, 10), place: 'Beirut', n: 9 })), [{ day: '2022-05-01', place: 'Tyre', n: 5 }, { day: '2022-05-02', place: '', n: 1 }, { day: '2022-05-03', place: 'Tyre', n: 5 }])`)), [['2022-05-01', '2022-05-03', 'Tyre', 11]], 'home is no trip');
  // With real pictures: offered under Explore, made with everything filled in, and not offered again.
  await o.lib();
  await o.change(`${PHOTOS_LAYER} d.events = [];`);
  const day = (d, k, place, x = {}) => Array.from({ length: k }, (_, i) => photo(`trip${d.replace(/-/g, '')}${i}`, d, { place, ...x }));
  const spot = { lat: 38.72, lon: -9.14 };
  if (shots) for (const [i, d] of ['03', '04', '05', '06'].entries()) for (let k = 0; k < 3; k++) { fs.mkdirSync(path.join(dir, 'photos'), { recursive: true }); fs.copyFileSync(path.join(__dirname, '..', 'public', 'example', PICS[(i + k) % 3]), path.join(dir, 'photos', `trip202404${d}${k}.webp`)); }
  await o.put([...day('2024-04-03', 3, 'Lisbon, Portugal', spot), ...day('2024-04-04', 3, 'Lisbon, Portugal', spot), ...day('2024-04-05', 3, ''), ...day('2024-04-06', 3, 'Lisbon, Portugal', spot), ...day('2022-08-01', 9, 'صور, لبنان'), ...day('2021-01-01', 2, 'Oslo')]);
  await b.waitFor(`__allmylifeUndo.data().events.filter((e) => e.photosDay).length === 6`, 9000);
  const offered = () => b.ev(`__allmylifeLook.trips().map((x) => [x.start, x.n])`);
  eq(await offered(), [['2024-04-03', 12], ['2022-08-01', 9]], 'offered, newest first');
  // From the sheet of one of its days: the whole trip, beside a memory of that day alone. A day by itself has no such button.
  const sheet = async (d) => {
    await b.ev(`(__allmylifeDayLayer.show(Date.parse('${d}') - 3 * 864e5, Date.parse('${d}') + 4 * 864e5), new Promise((r) => setTimeout(() => r(1), 250)))`);
    await b.ev(`(document.querySelector('#lanes [data-ev="photos-${d}"]').focus(), 1)`);
    await b.key('Enter');
    await b.waitFor(`!document.querySelector('#daySheet').hidden && !document.querySelector('#daySheet').textContent.includes('Loading')`, 3000);
    return o.text('[data-ds-trip]');
  };
  eq(await sheet('2022-08-01'), '', 'a day by itself');
  eq(await sheet('2024-04-05'), 'Make a memory from 3–6 April 2024', 'the sheet of a day of the trip');
  await o.shot('sheet');
  await b.click('[data-ds-trip]');
  await b.waitFor(`!document.querySelector('#popover').hidden && !!document.querySelector('#popover [name="title"]')`, 3000);
  eq(await b.ev(`(() => { const f = document.querySelector('#popover'); return [document.querySelector('#daySheet').hidden, ['sd', 'sm', 'sy', 'ed', 'em', 'ey'].map((k) => (f.querySelector('[name="' + k + '"]') || {}).value)]; })()`), [true, ['3', '4', '2024', '6', '4', '2024']], 'the form made from the sheet');
  await b.key('Escape');
  await b.waitFor(`document.querySelector('#popover').hidden`, 3000);
  eq(await b.ev(`__allmylifeUndo.data().events.filter((e) => !e.photosDay).map((e) => [e.start, e.end, (e.items || e.photos || []).length])`), [['2024-04-03', '2024-04-06', 12]], 'closed with Esc, the memory and its pictures are kept');
  await o.undo();
  eq(await offered(), [['2024-04-03', 12], ['2022-08-01', 9]], 'after Undo');
  await b.click('#exploreBtn');
  await b.click('#ctxMenu [data-ctx="trips"]');
  await o.until(`document.querySelector('.lk.trip h2')`, 'no suggestion');
  eq(await o.text('.lk.trip h2'), '12 photos in Lisbon, 3–6 April 2024', 'what it says');
  await o.shot('suggestion');
  await b.click('[data-trip-yes]');
  await b.waitFor(`!document.querySelector('#popover').hidden && !!document.querySelector('#popover [name="title"]')`, 3000);
  await b.ev(`(() => { const t = document.querySelector('#popover [name="title"]'); t.value = 'Lisbon with Mum'; t.dispatchEvent(new Event('input', { bubbles: true })); return new Promise((r) => setTimeout(() => r(1), 400)); })()`);
  await o.shot('form');
  await b.ev(`([...document.querySelectorAll('#popover button')].find((x) => x.textContent.trim() === 'Done').click(), new Promise((r) => setTimeout(() => r(1), 500)))`);
  const made = await b.ev(`(() => { const e = __allmylifeUndo.data().events.find((x) => x.title === 'Lisbon with Mum'); return e && [e.start, e.end, e.place && e.place.name, (e.items || e.photos || []).length]; })()`);
  eq(made, ['2024-04-03', '2024-04-06', 'Lisbon, Portugal', 12], 'the memory');
  eq(await b.ev(`__allmylifeUndo.data().events.filter((e) => e.photosDay).length`), 6, 'the photo days stay');
  // Not this one: gone for good, also after Undo and a new start; without any, Explore says nothing of it.
  await b.ev(`(__allmylifeLook.openTrips(), 1)`);
  eq(await o.text('.lk.trip h2'), '9 photos in صور, 1 August 2022', 'the next one');
  await b.click('[data-trip-no]');
  await o.closed('the last one');
  await o.undo();
  eq(await b.ev(`__allmylifeUndo.data().events.some((x) => x.title === 'Lisbon with Mum')`), false, 'Undo takes the memory back');
  eq(await offered(), [['2024-04-03', 12]], 'after Not this one, and Undo');
  await b.ev(`(async () => { await __allmylifeUndo.save(); location.reload(); })().then(() => 1)`);
  await b.waitFor(`window.__allmylifeLook && window.__allmylifeUndo && __allmylifeUndo.lib.state().loaded`, 12000);
  eq(await offered(), [['2024-04-03', 12]], 'after a new start');
  await b.ev(`(__allmylifeLook.openTrips(), document.querySelector('[data-trip-no]').click(), document.querySelector('#exploreBtn').click(), 1)`);
  eq(await b.ev(`!!document.querySelector('#ctxMenu [data-ctx="trips"]')`), false, 'nothing left to offer');
  await b.key('Escape');
  const ms = await b.ev(`(() => { const l = Array.from({ length: 10000 }, (_, i) => ({ day: new Date(Date.UTC(1990, 0, 1 + i)).toISOString().slice(0, 10), place: 'P' + (i >> 2), n: 4 })); const t = performance.now(); __allmylifeLook.tripsOf(l); return performance.now() - t; })()`);
  expect(ms < 200, `10,000 photo days take ${Math.round(ms)} ms`);
}, { tweak: seed, env: { ALLMYLIFE_TEST_HOOKS: '1' }, allowErrors: true });

// ── What the reviews found, each fault by its name (ALLMYLIFE_FAULT="words in its name" runs it alone).
const day0 = (n) => new Date(Date.now() + n * 864e5 - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const FAULTS = {
  'a photo that is only in the library opens large': async (b, o) => {
    await o.put([photo('lonely01', '2016-03-04', { on_timeline: 0 })]);
    await o.life('2016');
    await b.click('.lk-pics button');
    await o.until(`!document.querySelector('#lightbox').hidden && /4 Mar(ch)? 2016/.test(document.querySelector('#lbCap').textContent)`, 'the photo doesn’t open');
    await b.key('Escape');
    await b.waitFor(`document.querySelector('#lightbox').hidden`, 2000);
    eq(await b.ev(`document.activeElement.dataset.lkPic`), '0', 'the keyboard after the photo');
  },
  'a suggestion whose pictures went meanwhile is shown again, not made': async (b, o) => {
    await o.trip3();
    await b.ev(`(__allmylifeLook.openTrips(), 1)`);
    await o.change(`d.events.push({ id: 'took1', layerId: 'le', title: 'Took some', start: '2001-01-01', notes: '', photos: [], items: ['fault202404030'] });`);
    eq([await o.text('.lk.trip h2'), /have changed/.test(await o.toast())], ['11 photos in Lisbon, 3–6 April 2024', true], 'the suggestion as it is now');
    await b.click('[data-trip-yes]');
    await b.waitFor(`!document.querySelector('#popover').hidden`, 3000);
    await b.key('Escape');
    await b.ev('new Promise((r) => setTimeout(() => r(1), 300))');
    eq(await b.ev(`__allmylifeUndo.data().events.filter((e) => e.start === '2024-04-03' && !e.photosDay).map((e) => (e.items || e.photos || []).length)`), [11], 'the memory');
  },
  'the sheet of a day names the trip as it is now': async (b, o) => {
    await o.trip3();
    await b.ev(`(__allmylifeDayLayer.show(Date.UTC(2024, 3, 2), Date.UTC(2024, 3, 10)), new Promise((r) => setTimeout(() => r(1), 250)))`);
    await b.ev(`(document.querySelector('#lanes [data-ev="photos-2024-04-06"]').focus(), 1)`);
    await b.key('Enter');
    await o.until(`document.querySelector('[data-ds-trip]')`, 'no button');
    await o.change(`d.events.push({ id: 'took2', layerId: 'le', title: 'Took a day', start: '2001-01-01', notes: '', photos: [], items: ['fault202404030', 'fault202404031', 'fault202404032'] });`);
    eq(await o.text('[data-ds-trip]'), 'Make a memory from 4–6 April 2024', 'the button');
  },
  'an open page follows a change': async (b, o) => {
    await b.ev(`(__allmylifeLook.chapter('c2'), 1)`);
    await o.change(`d.chapters.find((c) => c.id === 'c2').name = 'The London time';`);
    eq((await o.head())[0], 'The London time', 'the page');
    await o.change(`d.chapters = d.chapters.filter((c) => c.id !== 'c2');`);
    await o.closed('its chapter is gone');
  },
  'a stop in another town parts two trips': async (b) => {
    const d = (day, place, n) => ({ day, place, n });
    eq((await b.ev(`__allmylifeLook.tripsOf(${J([d('2024-05-01', 'Tyre', 9), d('2024-05-02', 'Sidon', 0), d('2024-05-03', 'Tyre', 9)])})`)).length, 2, 'trips');
  },
  'an appointment on the same day doesn’t hide a trip, a memory of it does': async (b, o) => {
    await o.trip3();
    const n = () => b.ev(`__allmylifeLook.trips().length`);
    await o.change(`d.events.push({ id: 'dent1', layerId: 'le', title: 'Dentist', start: '2022-08-01', notes: '', photos: [] });`);
    eq(await n(), 2, 'with an appointment');
    await o.change(`d.events.push({ id: 'dent2', layerId: 'le', title: 'Lisbon', start: '2024-04-03', end: '2024-04-06', notes: '', photos: [] });`);
    eq(await n(), 1, 'with a memory of those days');
  },
  'a trip turned down stays so when an earlier day joins it': async (b, o) => {
    await o.trip3();
    await b.ev(`(__allmylifeLook.openTrips(), document.querySelector('[data-trip-no]').click(), document.querySelector('#modal [data-close]').click(), 1)`);
    await o.put([photo('fault202404020', '2024-04-02', { place: 'Lisbon, Portugal' })]);
    await b.waitFor(`__allmylifeUndo.data().events.some((e) => e.photosDay === '2024-04-02')`, 9000);
    eq(await b.ev(`__allmylifeLook.trips().map((t) => t.start)`), ['2022-08-01'], 'offered');
  },
  'what is still to come is not history': async (b, o) => {
    const t = day0(2);
    await o.change(`d.events = [{ id: 'fut1', layerId: 'le', title: 'An appointment', start: '${t}', notes: '', photos: [] }]; d.chapters = [];`);
    await o.life(t.slice(0, 4) === day0(0).slice(0, 4) ? t.slice(0, 4) : '2150');
    expect(!/An appointment/.test(await o.modal()), `the page: ${await o.modal()}`);
  },
  'a chapter still going on counts today’s birthday': async (b, o) => {
    const t = day0(0);
    await o.change(`d.settings.birth = '${+t.slice(0, 4) - 30}${t.slice(4)}'; d.chapters.push({ id: 'c9', name: 'Now', start: '${+t.slice(0, 4) - 5}-01', ongoing: true, color: '#557799' });`);
    await b.ev(`(__allmylifeLook.chapter('c9'), 1)`);
    expect(/–30$/.test((await o.head())[1]), `its age: ${(await o.head())[1]}`);
  },
  'a chapter with only a country is not empty': async (b, o) => {
    await o.change(`d.events = d.events.filter((e) => e.id === 'a1'); d.chapters = d.chapters.slice(0, 1);`);
    await b.ev(`(__allmylifeLook.chapter('c1'), 1)`);
    expect(!/Nothing saved/.test(await o.modal()) && /Nigeria/.test(await o.modal()), `the page: ${await o.modal()}`);
  },
  'a memory known only by a year on the edge of a chapter isn’t put in it': async (b, o) => {
    await b.ev(`(__allmylifeLook.chapter('c2'), 1)`);
    expect(!(await o.rows()).Memories.some((x) => /Some time that year/.test(x)) && /1 memory is dated only by its year or month/.test(await o.modal()), `the page: ${await o.modal()}`);
  },
  'unplayed is not played, a release is not watched, a moment at work is work': async (b, o) => {
    await o.change(`d.titles.push({ id: 't2', kind: 'game', title: 'Unopened', year: '2010' }, { id: 't3', kind: 'movie', title: 'Only released', year: '2010' });
      d.events = [{ id: 'g1', layerId: 'lm', title: 'Unopened', start: '2010-02-02', status: 'unplayed', titles: ['t2'], solo: true, notes: '', photos: [] }, { id: 'g2', layerId: 'lm', title: 'Only released', start: '2010-03-03', released: '2010-03-03', titles: ['t3'], solo: true, notes: '', photos: [] }, { id: 'g3', layerId: 'lw', title: 'Won an award', start: '2010-04-04', notes: '', photos: [] }];`);
    await o.life('2010');
    const r = await o.rows();
    eq([r.Played, r.Watched, r.Work], [undefined, ['Nothing saved for 2010'], ['Won an award 4 April 2010']], 'the page');
  },
  'photos of a hidden layer stay hidden': async (b, o) => {
    await o.put([photo('hidden01', '2017-03-04', { on_timeline: 0 })]);
    await o.change(`d.events.push({ id: 'hid1', layerId: 'lx', title: 'Hidden', start: '2017-03-04', notes: '', photos: [], items: ['hidden01'] });`);
    await o.life('2017');
    eq(await b.ev(`document.querySelectorAll('.lk-pics button').length`), 0, 'photos');
  },
  'two towns of one name are two, and all 230 places can be shown': async (b, o) => {
    await o.change(`d.events = [['Springfield, Illinois', 39.78, -89.65], ['Springfield, Missouri', 37.21, -93.29]].map(([name, lat, lon], i) => ({ id: 'sp' + i, layerId: 'le', title: 'S' + i, start: '2010-01-0' + (i + 1), notes: '', photos: [], place: { name, lat, lon, cc: 'us' } })).concat(Array.from({ length: 228 }, (_, i) => ({ id: 'q' + i, layerId: 'le', title: 'Q' + i, start: '2011-01-02', notes: '', photos: [], place: { name: 'Village ' + i } })));`);
    await b.ev(`(__allmylifeLook.chapter('c2'), 1)`);
    for (let i = 0; i < 4; i++) await b.ev(`((document.querySelector('.lk [data-lk-more="places"]') || { click() {} }).click(), 1)`);
    const r = (await o.rows()).Places;
    eq([r.length, r.filter((x) => /^Springfield/.test(x)).length], [230, 2], 'places');
  },
  'a surprise goes when its layer is hidden': async (b, o) => {
    await o.change(`d.events = [{ id: 'su1', layerId: 'le', title: 'Gone', start: '2010-07-07', notes: '', photos: [] }, { id: 'su2', layerId: 'lw', title: 'Stays', start: '2011-08-08', notes: '', photos: [] }, { id: 'su3', layerId: 'le', title: 'Trip', start: '2012-01-30', end: '2012-02-03', notes: '', photos: [] }];`);
    await b.ev(`(__allmylifeOnThisDay.open('02-11', '2026-12-29'), 1)`);
    await b.click('#otdPanel [data-otd-look="month"]');
    eq(await b.ev(`[...document.querySelectorAll('#otdPanel .otd-look [data-otd-open]')].map((x) => x.dataset.otdOpen)`), ['su3'], 'a trip into February');
    for (let i = 0; i < 40 && !/Gone/.test(await o.text('#otdPanel .otd-look')); i++) await b.click('#otdPanel [data-otd-look="any"]');
    await o.change(`d.layers.find((l) => l.id === 'le').hidden = true;`);
    expect(!/Gone/.test(await o.text('#otdPanel')), 'it still shows');
  },
  'Shift+Tab stays in the page, and Back finds the list in the numbers': async (b, o) => {
    await o.life('2015');
    await b.key('Tab', { shift: true });
    expect(await o.is(`document.querySelector('#modalCard').contains(document.activeElement) && document.activeElement.matches('button')`), 'the keyboard left the page');
    await b.key('Escape');
    await b.click('#exploreBtn');
    await b.click('#ctxMenu [data-ctx="stats"]');
    await b.ev(`([...document.querySelectorAll('.stats [data-st-go]')].find((x) => x.dataset.stGo === 'chapters').click(), 1)`);
    await b.click('.stats [data-st-go="chapter:c2"]');
    await b.click('[data-lk-back]');
    expect(await o.is(`document.querySelector('.stats [data-st-back]')`), 'Back leads to the top of the numbers');
  },
  // Review round 2.
  '2: undoing a restore leaves behind what was turned down after it': async (b, o) => {
    await o.trip3();
    const n = await b.ev(`__allmylifeLook.trips().length`);
    await b.ev(`(__allmylifeUndo.change((d) => { d.events.push({ id: 'rst1', layerId: 'le', title: 'From the backup', start: '2001-01-01', notes: '', photos: [] }); }, 'Restore a backup'), __allmylifeLook.openTrips(), document.querySelector('[data-trip-no]').click(), 1)`);
    eq(await b.ev(`__allmylifeLook.trips().length`), n - 1, 'turned down');
    await o.undo();
    eq(await b.ev(`__allmylifeLook.trips().length`), n, 'in the timeline of before');
  },
  '2: another picture of the same number is seen too': async (b, o) => {
    await o.trip3();
    const take = (id) => o.change(`d.events = d.events.filter((e) => e.id !== 'took3'); d.events.push({ id: 'took3', layerId: 'le', title: 'Took one', start: '2001-01-01', notes: '', photos: [], items: ['${id}'] });`);
    await take('fault202404040');
    await b.ev(`(__allmylifeLook.openTrips(), document.querySelector('.lk.trip').dataset.old = '1', 1)`);
    const says = await o.text('.lk.trip h2');
    await take('fault202404041');
    eq([await o.is(`document.querySelector('.lk.trip').dataset.old`), await o.text('.lk.trip h2')], [false, says], 'drawn again, with as many pictures');
  },
  '2: a suggestion follows another window': async (b, o) => {
    await o.trip3();
    await b.ev(`(__allmylifeLook.openTrips(), 1)`);
    const says = await o.text('.lk.trip h2');
    await o.elsewhere(`d.events.push({ id: 'took4', layerId: 'le', title: 'Took elsewhere', start: '2001-01-01', notes: '', photos: [], items: ['fault202404030'] });`);
    await b.ev(`(window.dispatchEvent(new Event('focus')), document.dispatchEvent(new Event('visibilitychange')), 1)`);
    await o.until(`(document.querySelector('.lk.trip h2') || { textContent: '' }).textContent.replace(/\\s+/g, ' ').trim() === ${J(says.replace(/^\d+/, (n) => n - 1))}`, 'it still shows what was there before');
  },
  '2: photos of an undated memory on a hidden layer stay hidden': async (b, o) => {
    await o.put([photo('hidden02', '2019-03-04', { on_timeline: 0 })]);
    await o.change(`d.events.push({ id: 'hid2', layerId: 'lx', title: 'Hidden', start: '', notes: '', photos: [], items: ['hidden02'] });`);
    await o.life('2019');
    eq(await b.ev(`document.querySelectorAll('.lk-pics button').length`), 0, 'photos');
  },
  '2: the open photo goes when its layer is hidden': async (b, o) => {
    await o.put([photo('viewed01', '2015-04-03', { on_timeline: 0 })]);
    await o.change(`d.events.push({ id: 'vw1', layerId: 'le', title: 'Viewed', start: '2015-04-03', notes: '', photos: [], items: ['viewed01'] });`);
    await b.ev(`(__allmylifeLook.life('2015-04-03'), 1)`);
    await b.click('.lk-pics button');
    await o.until(`!document.querySelector('#lightbox').hidden`, 'the photo');
    await o.change(`d.layers.find((l) => l.id === 'le').hidden = true;`);
    expect(await b.ev(`document.querySelector('#lightbox').hidden`), 'it is still open');
  },
  '2: York is not New York, and the two Springfields have different labels': async (b, o) => {
    await o.change(`${PHOTOS_LAYER} d.events = [{ id: 'ny1', layerId: 'le', title: 'In New York', start: '2023-08-01', notes: '', photos: [], place: { name: 'New York, United States' } }];`);
    await o.put(Array.from({ length: 9 }, (_, i) => photo(`yorkpic${i}`, '2023-08-01', { place: 'York, United Kingdom' })));
    await b.waitFor(`__allmylifeUndo.data().events.some((e) => e.photosDay === '2023-08-01')`, 9000);
    eq(await b.ev(`__allmylifeLook.trips().filter((t) => /^York/.test(t.place)).length`), 1, 'the trip to York');
    await o.change(`d.events = ['Springfield, Illinois', 'Springfield, Missouri'].map((name, i) => ({ id: 'sf' + i, layerId: 'le', title: 'S' + i, start: '2010-01-0' + (i + 1), notes: '', photos: [], place: { name } }));`);
    await b.ev(`(__allmylifeLook.chapter('c2'), 1)`);
    eq((await o.rows()).Places, ['Springfield, Illinois', 'Springfield, Missouri'], 'typed towns');
  },
  '2: a trip over New Year is not from another January, one across a whole February is': async (b, o) => {
    const month = async (md) => { await b.ev(`(__allmylifeOnThisDay.open('${md}', '2026-12-29'), 1)`); if (await o.is(`document.querySelector('#otdPanel [data-otd-look="month"]')`)) await b.click('#otdPanel [data-otd-look="month"]'); return b.ev(`[...document.querySelectorAll('#otdPanel .otd-look [data-otd-open]')].map((x) => x.dataset.otdOpen)`); };
    await o.change(`d.events = [{ id: 'nye', layerId: 'le', title: 'New Year', start: '2025-12-30', end: '2026-01-03', notes: '', photos: [] }, { id: 'feb', layerId: 'le', title: 'All February', start: '2023-01-31', end: '2023-03-01', notes: '', photos: [] }];`);
    eq([await month('01-15'), await month('02-11')], [['feb'], ['feb']], 'January and February');
  },
  '2: the last Show more of the places keeps the keyboard there': async (b, o) => {
    await o.change(`d.events = Array.from({ length: 40 }, (_, i) => ({ id: 'pl' + i, layerId: 'le', title: 'P' + i, start: '2010-01-02', notes: '', photos: [], place: { name: 'Village ' + i } }));`);
    await b.ev(`(__allmylifeLook.chapter('c2'), 1)`);
    for (let i = 0; i < 9 && await o.is(`document.querySelector('[data-lk-more="places"]')`); i++) await b.ev(`(document.querySelector('[data-lk-more="places"]').focus(), document.activeElement.click(), 1)`);
    expect(await o.is(`document.activeElement.closest('.lk-row')`), 'it left the row');
  },
  '2: what was watched for days from its release on is watched': async (b, o) => {
    await o.change(`d.events = [{ id: 'rl1', layerId: 'lm', title: 'Saffron', start: '2014-03-03', end: '2014-03-09', released: '2014-03-03', titles: ['t1'], solo: true, notes: '', photos: [] }];`);
    await o.life('2014');
    expect(/^Saffron/.test((await o.rows()).Watched[0]), `Watched: ${J((await o.rows()).Watched)}`);
  },
  '2: a change leaves the keyboard on its button': async (b, o) => {
    await b.ev(`(__allmylifeLook.chapter('c2'), document.querySelector('[data-lk-edit]').focus(), 1)`);
    await o.change(`d.chapters.find((c) => c.id === 'c2').name = 'London again';`);
    expect(await o.is(`document.activeElement.matches('[data-lk-edit]')`), 'it left Edit');
  },
  '2: the date boxes closed again, the page is up to date': async (b, o) => {
    await o.life('2015');
    await b.click('[data-lk-date]');
    await o.change(`d.events.push({ id: 'late1', layerId: 'le', title: 'Came later', start: '2015-10-10', notes: '', photos: [] });`);
    await b.click('[data-lk-date]');
    expect(/Came later/.test(await o.modal()), 'it is not there');
  },
  '2: turned down in Explore, the open day no longer offers it, also without a place': async (b, o) => {
    await o.change(`${PHOTOS_LAYER} d.events = [];`);
    await o.put(Array.from({ length: 21 }, (_, i) => photo(`noplace${i}`, i < 10 ? '2018-04-04' : '2018-04-05')));
    await b.waitFor(`__allmylifeLook.trips().some((t) => t.start === '2018-04-04')`, 9000);
    await o.change(`d.settings.noMemory = __allmylifeLook.trips().filter((t) => t.start !== '2018-04-04').map((t) => t.start + '|' + t.place);`);
    await b.ev(`(__allmylifeDayLayer.show(Date.UTC(2018, 3, 2), Date.UTC(2018, 3, 9)), new Promise((r) => setTimeout(() => r(1), 250)))`);
    await b.ev(`(document.querySelector('#lanes [data-ev="photos-2018-04-04"]').focus(), 1)`);
    await b.key('Enter');
    await o.until(`document.querySelector('[data-ds-trip]')`, 'no button');
    await b.ev(`(__allmylifeLook.openTrips(), document.querySelector('[data-trip-no]').click(), 1)`);
    expect(!(await o.is(`document.querySelector('[data-ds-trip]')`)), 'the day still offers it');
    await o.put(Array.from({ length: 9 }, (_, i) => photo(`placed0${i}`, '2018-04-03', { place: 'Porto, Portugal' })));
    await b.waitFor(`__allmylifeUndo.data().events.some((e) => e.photosDay === '2018-04-03')`, 9000);
    eq(await b.ev(`__allmylifeLook.trips().filter((t) => t.start.startsWith('2018')).length`), 0, 'offered again with a place');
  },
  '2: with a clock of its own: later this year, just after midnight, and a page left open overnight': async (b, o) => {
    const clock = (t) => b.ev(`(() => { const D = window.realDate = window.realDate || Date; window.shift = ${t === null ? 0 : `new D(${t}).getTime() - D.now()`}; if (!D.shifted) { D.shifted = 1; window.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(D.now() + window.shift); } static now() { return D.now() + window.shift; } }; } return 1; })()`);
    try {
      await clock('2026, 5, 10, 0, 30');
      await o.change(`d.events = [{ id: 'cl1', layerId: 'le', title: 'An appointment', start: '2026-06-25', notes: '', photos: [] }, { id: 'cl2', layerId: 'lw', title: 'The job', start: '2020', ongoing: true, notes: '', photos: [] }]; d.chapters = [{ id: 'c8', name: 'These days', start: '2020', ongoing: true, color: '#557799' }];`);
      await o.life('2026');
      expect(!/An appointment/.test(await o.modal()), 'what is still to come shows');
      await o.life('2026-06-10');
      const r = await o.rows();
      expect(/^The job/.test((r.Work || [''])[0]) && /^These days/.test((r.Chapter || [''])[0]), `today, half past midnight: ${J(r)}`);
      await o.change(`d.events.push({ id: 'cl3', layerId: 'le', title: 'Half past midnight', start: '2026-06-10', notes: '', photos: [] });`);
      await b.ev(`(__allmylifeLook.chapter('c8'), document.querySelector('[data-lk-play]').click(), 1)`);
      await o.until(`document.querySelector('#player') && !document.querySelector('#player').hidden`, 'Play');
      expect(/1 of 2\b/.test(await o.text('#player')), `Play leaves out today: ${await o.text('#player')}`);
      await b.key('Escape');
      await o.life('2026-06-10');
      await clock('2026, 5, 11, 0, 30');
      await b.ev(`(window.dispatchEvent(new Event('focus')), new Promise((r) => setTimeout(() => r(1), 300)))`);
      eq(await b.ev(`document.querySelector('[data-lk-step="1"]').disabled`), false, 'the next day, the arrow');
    } finally { await clock(null); }
  },
};
const faults = check('lookfaults', async (b, o, dir) => {
  Object.assign(o, more(b, {}, dir), { change: o.change });
  o.elsewhere = async (js) => {
    await b.ev('__allmylifeUndo.save().then(() => 1)');
    const w = await require('./browser.cjs').open({ port: b.port, dataDir: dir, attach: true });
    try {
      await w.waitFor('window.__allmylifeUndo && __allmylifeUndo.lib.state().loaded', 20000);
      await w.ev(`(__allmylifeUndo.change((d) => { ${js} }, 'Made elsewhere'), __allmylifeUndo.save().then(() => 1))`);
    } finally { await w.close(); }
  };
  o.trip3 = async () => {
    await o.change(`${PHOTOS_LAYER} d.events = [];`);
    const set = (d, k, place) => Array.from({ length: k }, (_, i) => photo(`fault${d.replace(/-/g, '')}${i}`, d, { place }));
    await o.put([...set('2024-04-03', 3, 'Lisbon, Portugal'), ...set('2024-04-04', 3, 'Lisbon, Portugal'), ...set('2024-04-05', 3, 'Lisbon, Portugal'), ...set('2024-04-06', 3, 'Lisbon, Portugal'), ...set('2022-08-01', 9, 'Tyre, Lebanon')]);
    await b.waitFor(`__allmylifeLook.trips().length === 2`, 9000);
  };
  await o.lib();
  const start = JSON.stringify(await b.ev('__allmylifeUndo.data()'));
  const want = process.env.ALLMYLIFE_FAULT;
  const run = Object.entries(FAULTS).filter(([k]) => !want || k.includes(want));
  expect(run.length, `no fault is called “${want}”`);
  const bad = [];
  for (const [k, f] of run) {
    await b.ev(`(() => { for (let i = 0; i < 3 && !document.querySelector('#modal').hidden; i++) document.querySelector('#modal [data-close]').click(); if (!document.querySelector('#otdPanel').hidden) document.querySelector('[data-otd-close]').click(); const x = document.querySelector('#daySheet [data-ds-close]'); if (x && !document.querySelector('#daySheet').hidden) x.click(); return 1; })()`);
    await o.change(`const was = ${start}; for (const k of ['events', 'layers', 'chapters', 'people', 'titles', 'settings']) d[k] = was[k];`);
    try { await f(b, o); } catch (e) { bad.push(`${k}: ${String(e.message).slice(0, 300)}`); }
    await b.key('Escape');
    await b.key('Escape');
  }
  expect(!bad.length, `${bad.length} of ${run.length}\n    · ${bad.join('\n    · ')}`);
}, { tweak: seed, env: { ALLMYLIFE_TEST_HOOKS: '1' }, allowErrors: true });

module.exports = { life, hard, chapter, around, trip, faults };
