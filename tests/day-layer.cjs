#!/usr/bin/env node
/*
 * The crowded day layer (Facebook import, Direction C "See it land").
 *
 *   node tests/day-layer.cjs        or   npm test -- --only daylayer   (--shots <dir>: the taller layers)
 *
 * Opens the demo life plus about 4,400 made-up imported days (a posts layer and a photos layer,
 * 2009 – 2019, laid out as 1.15.0 lays them out: text posts on the posts layer, posts with pictures and
 * loose photos on the photos layer) in headless Edge on a temp data folder: each layer is one row; whole life shows month
 * columns (tooltip, click zooms to the month, the Whole life strip draws columns too); a month shows
 * one bead per day (a busy day's number, its label, a video-only day's still, thumbnails on the
 * photos layer); hover gives the day and its counts, click and Enter open the day sheet; search
 * fades days and months; and a redraw stays under 35 ms.
 * Exports check() (resolves, or throws an Error with a plain-English message) and makeDays(), the
 * made-up days (also used by tools/screenshot-shots.cjs inside the page).
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const VERSION = require('../package.json').version;
const JPG = path.join(__dirname, 'fixtures', 'facebook-html', 'your_activity_across_facebook', 'posts', 'media', 'Lagosweekend_k3J9aQ', '53400011_10150000000000101.jpg');
const BUDGET = 35; // ms for one redraw while scrolling or zooming

function expect(cond, msg) {
  if (!cond) throw new Error(msg);
}

// Made-up imported days, the same every time. Plain JS with no outside names, so it can also run in
// the page (screenshot-shots.cjs sends its source). o: { posts: layer id, media: layer id, photo(i) →
// file stem, poster: file stem }.
function makeDays(o) {
  let seed = 7;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (t) => { const d = new Date(t); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
  const words = ['Lagos traffic again', 'Sunday rice with the family', 'New job, new desk', 'Rain on the roof', 'Football at Teslim Balogun', 'Long call with Mum', 'Market day', 'Wedding in Ibadan', 'Back from Accra', 'Coffee with Tolu'];
  const photo = (id, k) => ({ id, file: `${o.photo(k)}.jpg`, thumb: `${o.photo(k)}.thumb.jpg`, w: 400, h: 300 });
  const events = [];
  const day = (id, layerId, d, part, extra) => ({ id, layerId, title: '', start: d, end: '', photos: [], links: [], notes: '', tags: ['Facebook'], source: { kind: 'facebook', part, day: d }, ...extra });
  // A day's posts with pictures (1.15.0): a day of its own on the photos layer, id k<date>.
  const pics = (id, d, extra) => ({ ...day(id, o.media, d, 'posts', extra), source: { kind: 'facebook', part: 'posts', day: d, pics: true } });
  const t0 = Date.UTC(2009, 3, 1);
  const t1 = Date.UTC(2019, 11, 31);
  // Busier years in the middle, as in the mockup.
  const busy = (t) => { const y = new Date(t).getUTCFullYear(); return y >= 2012 && y <= 2015 ? 0.85 : y <= 2010 || y >= 2018 ? 0.35 : 0.6; };
  let pi = 0;
  for (let t = t0; t <= t1; t += 864e5) {
    const d = iso(t);
    const tag = d.replace(/-/g, '');
    if (rnd() < busy(t)) {
      const u = rnd();
      const n = u < 0.4 ? 1 : u < 0.66 ? 2 : u < 0.82 ? 3 : u < 0.975 ? 4 : 5 + Math.floor(rnd() * 5);
      const ph = rnd() < 0.5 ? 0 : 1 + Math.floor(rnd() * 3);
      const photos = [];
      for (let j = 0; j < ph; j++) photos.push(photo(`q${tag}${j}`, pi++));
      const posts = [];
      for (let j = 0; j < n; j++) posts.push({ id: `p${j + 1}`, key: '', time: `${d}T${pad(8 + j % 14)}:${pad((j * 7) % 60)}:00`, cat: 'status', title: '', text: `${words[(j + tag.length + Math.floor(t / 864e5)) % words.length]} (${d})` });
      if (ph) {
        posts[0].photos = photos.map((p) => p.id);
        events.push(pics(`k${tag}`, d, { posts: [posts[0]], photos, cover: photos[0].id }));
      }
      if (posts.length > (ph ? 1 : 0)) events.push(day(`d${tag}`, o.posts, d, 'posts', { posts: ph ? posts.slice(1) : posts }));
    }
    if (rnd() < busy(t) * 0.5) {
      const u = rnd();
      const n = u < 0.35 ? 1 : u < 0.7 ? 2 + Math.floor(rnd() * 3) : 5 + Math.floor(rnd() * 20);
      const photos = [];
      for (let j = 0; j < n; j++) photos.push(photo(`r${tag}${j}`, pi++));
      events.push(day(`m${tag}`, o.media, d, 'media', { photos, cover: photos[0].id }));
    }
  }
  // Fixed days the checks look for: a busy Saturday of text posts with a photos day of its own, a
  // post with only a video (on the photos layer), a busy photos day. Each alone on its date and layer.
  const at = (id) => events.findIndex((e) => e.id === id);
  const put = (ev) => { const i = at(ev.id); if (i >= 0) events[i] = ev; else events.push(ev); };
  const drop = (id) => { const i = at(id); if (i >= 0) events.splice(i, 1); };
  const posts18 = [];
  for (let j = 0; j < 18; j++) posts18.push({ id: `p${j + 1}`, key: '', time: `2014-12-13T${pad(8 + Math.floor(j / 2))}:${pad(j * 3)}:00`, cat: 'status', title: '', text: j ? `Packing box ${j}` : 'Goodbye party in Surulere' });
  const ph3 = [0, 1, 2].map((j) => photo(`r20141213${j}`, j));
  put(day('d20141213', o.posts, '2014-12-13', 'posts', { posts: posts18 }));
  drop('k20141213');
  put(day('m20141213', o.media, '2014-12-13', 'media', { photos: ph3, cover: ph3[0].id }));
  drop('d20141202');
  drop('m20141202');
  put(pics('k20141202', '2014-12-02', {
    posts: [{ id: 'p1', key: '', time: '2014-12-02T19:20:00', cat: 'photos', title: '', text: '', videos: ['fbdlvid1'] }],
    photos: [], videos: [{ id: 'fbdlvid1', file: 'fbdlvid1.mp4', poster: `${o.poster}.thumb.jpg`, w: 640, h: 360, dur: 21 }],
  }));
  const ph12 = [];
  for (let j = 0; j < 12; j++) ph12.push(photo(`r20141210${j}`, j));
  drop('k20141210');
  put(day('m20141210', o.media, '2014-12-10', 'media', { photos: ph12, cover: ph12[0].id }));
  events.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  return events;
}

// Twelve files: the busy day's 12 photos are 12 pictures (from 3.0.0 a file shows once in a memory).
const PHOTO_STEMS = ['fbdlphotoa1', 'fbdlphotob2', 'fbdlphotoc3', 'fbdlphotod4', 'fbdlphotoe5', 'fbdlphotof6', 'fbdlphotog7', 'fbdlphotoh8', 'fbdlphotoi9', 'fbdlphotoj10', 'fbdlphotok11', 'fbdlphotol12'];
function seed(dir) {
  fs.mkdirSync(path.join(dir, 'photos'), { recursive: true });
  for (const n of [...PHOTO_STEMS, 'fbdlposter1']) {
    fs.copyFileSync(JPG, path.join(dir, 'photos', `${n}.jpg`));
    fs.copyFileSync(JPG, path.join(dir, 'photos', `${n}.thumb.jpg`));
  }
  const demo = JSON.parse(fs.readFileSync(path.join(ROOT, 'demo/demo-timeline.json'), 'utf8'));
  demo.settings = { ...demo.settings, theme: 'auto', tourDone: true, seenVersion: VERSION, photoPosts: true };
  const L = (id, name, color, glyph) => ({ id, name, icon: '', glyph, color, kind: 'moment', places: '', size: 32, hidden: false, folded: false, locked: false });
  demo.layers.push(L('fbp', 'Facebook posts', '#5468c4', ''), L('fbm', 'Facebook photos', '#1d7f97', 'camera'));
  const days = makeDays({ posts: 'fbp', media: 'fbm', photo: (i) => PHOTO_STEMS[i % PHOTO_STEMS.length], poster: 'fbdlposter1' });
  // 18 June 2016 on the posts layer: a Facebook day, one of your own memories, then an Instagram day,
  // saved in that order. The two imported days are still one mark.
  const D = '2016-06-18';
  const mixed = [
    { id: 'c2fb', layerId: 'fbp', title: '', start: D, end: '', photos: [], links: [], notes: '', tags: ['Facebook'], source: { kind: 'facebook', part: 'posts', day: D }, posts: [{ id: 'p1', key: '', time: `${D}T09:00:00`, cat: 'status', title: '', text: 'Midsummer on Facebook' }] },
    { id: 'c2own', layerId: 'fbp', title: 'Picnic in the park', start: D, end: '', photos: [], links: [], notes: '', tags: [] },
    { id: 'c2ig', layerId: 'fbp', title: '', start: D, end: '', photos: [], links: [], notes: '', tags: ['Instagram'], source: { kind: 'instagram', part: 'posts', day: D }, posts: [{ id: 'p1', key: '', time: `${D}T10:00:00`, cat: 'post', title: '', text: 'Midsummer on Instagram' }] },
  ];
  demo.events = demo.events.concat(days.filter((e) => !(e.layerId === 'fbp' && e.start === D)), mixed);
  fs.writeFileSync(path.join(dir, 'allmylife.json'), JSON.stringify(demo));
  return days;
}

async function check({ log = true, shots = null } = {}) {
  const browser = require('./browser.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-daylayer-'));
  const days = seed(dir);
  expect(days.length >= 4100 && days.length <= 4700, `the made-up backup should hold about 4,400 imported days; it has ${days.length}`);
  // What December 2014 holds on the posts layer, worked out here.
  const dec = days.filter((e) => e.layerId === 'fbp' && e.start.startsWith('2014-12'));
  const decPosts = dec.reduce((n, e) => n + e.posts.length, 0);
  const b = await browser.open({ dataDir: dir, width: 1440, height: 900 });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const lane = (id) => b.ev(`__allmylifeDayLayer.lanes().find((l) => l.id === '${id}')`);
  const tipText = () => b.ev(`document.querySelector('#tooltip').hidden ? '' : document.querySelector('#tooltip').textContent`);
  const show = (a, z) => b.ev(`__allmylifeDayLayer.show(${a}, ${z})`);
  const K = 2014 * 12 + 11;
  // The imported layers sit under the demo's eight: scroll them into view before pointing at them.
  const into = async (sel) => {
    await b.ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); const w = document.querySelector('#lanesWrap'); const r = el.getBoundingClientRect(), wr = w.getBoundingClientRect(); w.scrollTop += r.top - wr.top - wr.height / 2; return 1; })()`);
    await sleep(200);
    return sel;
  };
  try {
    await b.waitFor(`window.__allmylifeDayLayer && document.querySelectorAll('#lanes [data-ev], #lanes [data-dlm]').length > 20`, 15000).catch(() => { throw new Error('the timeline with the made-up days did not draw'); });

    // ── Whole life: one row per layer, month columns, the strip draws columns too.
    await show(Date.UTC(1988, 0, 1), Date.UTC(2026, 0, 1));
    const whole = await b.ev(`(() => ({
      p: __allmylifeDayLayer.lanes().find((l) => l.id === 'fbp'), m: __allmylifeDayLayer.lanes().find((l) => l.id === 'fbm'),
      cols: document.querySelectorAll('#lanes [data-dl="fbp"]').length, beads: document.querySelectorAll('#lanes [data-ev^="d2"]').length,
      ov: [...document.querySelectorAll('#overview rect')].filter((r) => r.getAttribute('fill') === '#5468c4').length,
      label: (document.querySelector('#lanes [data-dl="fbp"][data-dlm="${K}"]') || {}).getAttribute && document.querySelector('#lanes [data-dl="fbp"][data-dlm="${K}"]').getAttribute('aria-label'),
      tab: (document.querySelector('#lanes [data-dlm]') || {}).tabIndex,
    }))()`);
    expect(whole.p && whole.p.rows === 1 && whole.p.h <= 64 && whole.m && whole.m.rows === 1 && whole.m.h <= 64, `each imported layer should be one row about 64 px high: ${JSON.stringify([whole.p, whole.m])}`);
    expect(whole.p.mode === 'months' && whole.p.ppd < 3, `whole life should show month columns: ${JSON.stringify(whole.p)}`);
    expect(whole.cols >= 100 && whole.beads === 0, `whole life should draw one column per month (${whole.cols}) and no single days (${whole.beads})`);
    expect(whole.ov >= 100, `the Whole life strip should draw the posts layer as month columns; found ${whole.ov}`);
    expect(whole.tab === 0 && /^Dec 2014, \d+ posts on \d+ days on the Facebook posts layer\. Zoom in to this month$/.test(whole.label || ''), `a month column should be a button with a plain name: ${whole.label}`);
    await b.hover(await into(`#lanes [data-dl="fbp"][data-dlm="${K}"]`));
    await sleep(150);
    const mt = await tipText();
    expect(mt === `Dec 2014${decPosts} posts on ${dec.length} days`, `hovering December 2014 should say "Dec 2014 · ${decPosts} posts on ${dec.length} days"; it says "${mt}"`);
    // The photos layer (3.0.0): stacks of pictures with a count, one for a year here, in place of columns.
    expect(whole.m.mode === 'stacks' && (await b.ev(`document.querySelectorAll('#lanes [data-dl="fbm"] image').length`)) >= 5 && !(await b.ev(`document.querySelectorAll('#lanes [data-dl="fbm"] .dl-col').length`)), `the photos layer should show stacks of pictures: ${JSON.stringify(whole.m)}`);
    await show(Date.UTC(2014, 5, 1), Date.UTC(2015, 5, 1)); // a month has the room for a stack of its own
    await b.hover(await into(`#lanes [data-dl="fbm"][data-dlm="m1:${K}"]`));
    await sleep(150);
    // A date with a day of posts with pictures and a photos day is one day (one mark), not two.
    const decM = days.filter((e) => e.layerId === 'fbm' && e.start.startsWith('2014-12'));
    const decDates = new Set(decM.map((e) => e.start)).size;
    // A file twice in one memory shows once (3.0.0: one library item per file); the made-up days reuse a few files.
    const decPh = decM.reduce((n, e) => n + new Set(e.photos.map((p) => p.file)).size, 0);
    expect(decDates < decM.length, 'the made-up December 2014 should have a date with two days on the photos layer');
    expect((await tipText()) === `Dec 2014${decPh} photos and 1 video on ${decDates} days`, `the photos layer's month should say "${decPh} photos and 1 video on ${decDates} days": "${await tipText()}"`);
    await show(Date.UTC(1988, 0, 1), Date.UTC(2026, 0, 1));
    // Imported days on one date are one mark, whatever order they were saved in.
    const c2 = (await b.ev(`__allmylifeDayLayer.marks('fbp')`)).filter((m) => m.some((id) => id.startsWith('c2')));
    expect(c2.length === 2 && c2.some((m) => m.length === 2 && m.includes('c2fb') && m.includes('c2ig')) && c2.some((m) => m.join() === 'c2own'), `18 June 2016 should be one mark for its Facebook and Instagram days and one for the picnic: ${JSON.stringify(c2)}`);

    // Search fades the months that don't match.
    const search = (q) => b.ev(`(() => { const i = document.querySelector('#search'); i.value = ${JSON.stringify(q)}; i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    await search('Goodbye party in Surulere');
    await sleep(400);
    await show(Date.UTC(1988, 0, 1), Date.UTC(2026, 0, 1));
    const faded = await b.ev(`(() => { const g = document.querySelector('#lanes [data-dl="fbp"][data-dlm="${K}"]'); const o = document.querySelector('#lanes [data-dl="fbp"][data-dlm="${K - 1}"]'); return [g.querySelectorAll('rect').length, g.querySelector('.dl-col').getAttribute('opacity'), o.querySelectorAll('rect').length]; })()`);
    expect(faded[0] === 3 && faded[1] === '0.16' && faded[2] === 2, `searching should fade every month and light up the one that matches: ${JSON.stringify(faded)}`);
    await search('');
    await sleep(300);

    // ── Clicking a month zooms to it: one bead per day.
    await b.ev(`document.querySelector('#tooltip').hidden = true; 1`);
    await b.click(await into(`#lanes [data-dl="fbp"][data-dlm="${K}"]`));
    await sleep(900);
    const pm = await lane('fbp');
    const view = await b.ev(`({ ...__allmylifeUndo.data() && {}, s: document.querySelector('#lanes [data-ev="d20141201"], #lanes [data-ev="d20141231"]') ? 1 : 0 })`);
    expect(pm.mode === 'beads' && pm.ppd >= 30 && pm.h <= 64, `clicking a month should zoom to it and show each day: ${JSON.stringify(pm)}`);
    expect(view.s, 'the zoomed view should hold the first or last days of December 2014');
    const beads = await b.ev(`(() => {
      const g = document.querySelector('#lanes [data-ev="d20141213"]');
      const v = document.querySelector('#lanes [data-ev="k20141202"]');
      const r = v && v.querySelector('rect.shape');
      const img = v && v.querySelector('image');
      const labels = [...document.querySelectorAll('#lanes text')].map((t) => t.textContent);
      const m = document.querySelector('#lanes [data-ev="m20141210"]');
      return {
        num: g && [...g.querySelectorAll('text')].map((t) => t.textContent).join(), tab: g && g.getAttribute('tabindex'), aria: g && g.getAttribute('aria-label'),
        small: (() => { const s = document.querySelector('#lanes [data-ev="d20141201"] .shape, #lanes [data-ev="d20141204"] .shape'); return s ? +s.getAttribute('r') : null; })(),
        big: g && +g.querySelector('.shape').getAttribute('r'),
        video: r && [r.getAttribute('width'), r.getAttribute('height')].join('x'), poster: img && img.getAttribute('href'), play: !!(v && v.querySelector('path')),
        label: labels.includes('Sat 13 Dec · 18 posts'),
        thumbs: document.querySelectorAll('#lanes [data-ev^="m2014"] image, #lanes [data-ev^="k2014"] image').length,
        count: m && [...m.querySelectorAll('text')].map((t) => t.textContent).join(),
        size: [...document.querySelectorAll('#lanes text')].filter((t) => t.closest('[data-ev^="d2"], [data-ev^="m2"], [data-ev^="k2"]') || / · \d+ (posts|photos)$/.test(t.textContent)).every((t) => +t.getAttribute('font-size') >= 13),
      };
    })()`);
    expect(beads.num === '18' && beads.big >= 9.5 && beads.tab === '0' && beads.aria === 'Saturday 13 December 2014, 18 posts, Facebook posts layer', `a busy day should be a large bead with its number, reachable by keyboard: ${JSON.stringify(beads)}`);
    expect(+beads.video.split('x')[0] >= 30 && beads.poster === 'photos/fbdlposter1.thumb.jpg' && beads.play, `a post with only a video (on the photos layer) should be a still from the video with a play mark: ${JSON.stringify(beads)}`);
    expect(beads.label, 'the busiest day should be labelled "Sat 13 Dec · 18 posts"');
    expect(beads.thumbs >= 10 && beads.count === '12', `the photos layer should show thumbnails, the busy one with its count: ${JSON.stringify(beads)}`);
    expect(beads.size, 'some text on the day layer is under 13 px');
    // Hover: the day and what it holds.
    await b.hover(await into('#lanes [data-ev="d20141213"] .shape'));
    await sleep(150);
    const bt = await tipText();
    expect(bt === 'Sat 13 Dec 201418 posts', `hovering the busy day should say "Sat 13 Dec 2014 · 18 posts"; it says "${bt}"`);
    // Search fades the days that don't match.
    await search('Goodbye party in Surulere');
    await sleep(400);
    const fd = await b.ev(`[document.querySelector('#lanes [data-ev="d20141213"]').getAttribute('opacity'), document.querySelector('#lanes [data-ev="k20141202"]').getAttribute('opacity')]`);
    expect(fd[0] === null && fd[1] === '0.16', `searching should fade the other days: ${JSON.stringify(fd)}`);
    await search('');
    await sleep(300);
    // Click opens the day sheet; Enter on a day does too.
    await b.click(await into('#lanes [data-ev="d20141213"] .shape'));
    await b.waitFor(`!document.querySelector('#daySheet').hidden`, 4000).catch(() => { throw new Error('clicking a bead did not open the day sheet'); });
    const ds = await b.ev(`[document.querySelector('#dsDate').textContent, document.querySelector('.ds-sub').textContent, !!document.querySelector('#lanes .sheet-mark')]`);
    expect(ds[0] === 'Saturday 13 December 2014' && ds[1] === '18 posts from Facebook' && ds[2], `the day sheet should show the clicked day: ${JSON.stringify(ds)}`);
    await b.ev(`document.querySelector('#daySheet .ds-page').focus(); 1`);
    await b.key('Escape');
    await sleep(250);
    await b.ev(`document.querySelector('#lanes [data-ev="k20141202"]').focus(); 1`);
    await b.key('Enter');
    await b.waitFor(`!document.querySelector('#daySheet').hidden && document.querySelector('#dsDate').textContent === 'Tuesday 2 December 2014'`, 4000).catch(() => { throw new Error('Enter on a day did not open its day sheet'); });
    await b.ev(`document.querySelector('#daySheet .ds-page').focus(); 1`);
    await b.key('Escape');
    await sleep(250);

    // ── Squeezed: at 3 px a day the busy days keep their numbers only where they don't overlap.
    await show(Date.UTC(2013, 0, 1), Date.UTC(2014, 0, 1));
    const sq = await b.ev(`(() => {
      const l = __allmylifeDayLayer.lanes().find((x) => x.id === 'fbp');
      const nums = [...document.querySelectorAll('#lanes .dl-top text')].map((t) => t.getBBox()).sort((a, b) => a.x - b.x);
      let overlap = 0;
      for (let i = 1; i < nums.length; i++) if (nums[i].x < nums[i - 1].x + nums[i - 1].width) overlap++;
      return { l, nums: nums.length, overlap };
    })()`);
    expect(sq.l.mode === 'beads' && sq.l.ppd >= 3 && sq.l.ppd < 4.5, `a year should be just over 3 px a day: ${JSON.stringify(sq.l)}`);
    expect(sq.nums > 0 && !sq.overlap, `busy days' numbers should not overlap when squeezed (${sq.overlap} of ${sq.nums} do)`);

    // ── Keyboard: Enter on a month zooms to it.
    await show(Date.UTC(1988, 0, 1), Date.UTC(2026, 0, 1));
    await b.ev(`document.querySelector('#lanes [data-dl="fbp"][data-dlm="${2013 * 12 + 5}"]').focus(); 1`);
    await b.ev(`__allmylifeDayLayer.renderMs(), 1`); // a redraw keeps the keyboard on the month
    expect(await b.ev(`document.activeElement && document.activeElement.getAttribute('data-dlm') === '${2013 * 12 + 5}'`), 'a redraw took the keyboard off the month column');
    await b.key('Enter');
    await b.waitFor(`__allmylifeDayLayer.lanes().find((x) => x.id === 'fbp').mode === 'beads'`, 4000).catch(() => {});
    await sleep(400);
    const kv = await lane('fbp');
    expect(kv.mode === 'beads' && kv.ppd >= 30, `Enter on a month should zoom to it: ${JSON.stringify(kv)}`);

    // ── Taller: dragging the grip under a day layer's name makes it taller and its thumbnails bigger
    // (one Undo step), a video's still with its play mark; a taller posts layer shows each day's photo.
    await show(Date.UTC(2014, 11, 1), Date.UTC(2015, 0, 1));
    const grip = await b.ev(`(() => { const r = document.querySelector('#lanes [data-resize="fbm"] .grip').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    await b.drag(grip, { x: grip.x, y: grip.y + 120 });
    await sleep(300);
    const tallOf = () => b.ev(`(() => {
      const sizes = (sel) => [...document.querySelectorAll(sel)].map((i) => +i.getAttribute('width'));
      const m = sizes('#lanes [data-ev^="m2014"] image, #lanes [data-ev^="k2014"] image');
      const v = document.querySelector('#lanes [data-ev="k20141202"]');
      return { m: __allmylifeDayLayer.lanes().find((x) => x.id === 'fbm').h, p: __allmylifeDayLayer.lanes().find((x) => x.id === 'fbp').h, max: Math.max(0, ...m), n: m.length,
        posts: sizes('#lanes [data-ev^="d2014"] image').length, busy: !!document.querySelector('#lanes [data-ev="d20141213"] image'),
        video: v && v.querySelector('image') ? +v.querySelector('image').getAttribute('width') : 0, play: !!(v && v.querySelector('path')) };
    })()`);
    const tall = await tallOf();
    if (shots) await b.shot(path.join(shots, 'dl-tall-photos.png'));
    expect(tall.m >= 170 && tall.m <= 200 && tall.p === 64 && tall.n >= 10 && tall.max > 30 && tall.video > 22 && tall.play, `dragging the photos layer's grip down should make it taller with bigger thumbnails and a bigger video still: ${JSON.stringify(tall)}`);
    await b.ev(`__allmylifeUndo.undo()`);
    expect((await tallOf()).m <= 92, 'Undo did not put the photos layer back to its usual height');
    await b.ev(`__allmylifeUndo.change((d) => { d.layers.find((l) => l.id === 'fbp').size = 80; }, 'Resize posts')`);
    await sleep(300); // the redraw comes on the next frame
    const tp = await tallOf();
    if (shots) await b.shot(path.join(shots, 'dl-tall-posts.png'));
    expect(tp.p === 160 && tp.posts >= 3 && tp.busy, `a taller posts layer should show the photo of each day's photos day: ${JSON.stringify(tp)}`);
    // A posts day without a photo of its own shows the photo of that date's photos day.
    const borrow = await b.ev(`(() => {
      const evs = __allmylifeUndo.data().events;
      const day = evs.find((e) => e.layerId === 'fbp' && /^2014-12/.test(e.start) && !e.photos.length && !(e.videos || []).length && evs.some((m) => m.id === 'm' + e.start.replace(/-/g, '')));
      const g = day && document.querySelector('#lanes [data-ev="' + day.id + '"]');
      return { id: day && day.id, img: !!(g && g.querySelector('image')) };
    })()`);
    expect(borrow.id && borrow.img, `a posts day without its own photo should show its photos day's picture: ${JSON.stringify(borrow)}`);
    // An imported day can't be dragged to another date (the drag pans instead).
    const at = await b.ev(`(() => { const r = document.querySelector('#lanes [data-ev="d20141213"]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    await b.drag(at, { x: at.x + 160, y: at.y });
    await sleep(300);
    const kept = await b.ev(`(() => ({ start: __allmylifeUndo.data().events.find((e) => e.id === 'd20141213').start, toast: document.body.textContent.includes('stay on the date they happened') }))()`);
    expect(kept.start === '2014-12-13' && kept.toast, `dragging an imported day should leave its date alone and say why: ${JSON.stringify(kept)}`);
    await b.ev(`__allmylifeUndo.undo()`);

    // ── Speed: redraws while scrolling and zooming, with the demo and the made-up days.
    const times = await b.ev(`(() => {
      const out = [];
      const spans = [[Date.UTC(1988, 0, 1), Date.UTC(2026, 0, 1)], [Date.UTC(2010, 0, 1), Date.UTC(2016, 0, 1)], [Date.UTC(2013, 0, 1), Date.UTC(2014, 0, 1)], [Date.UTC(2014, 8, 1), Date.UTC(2015, 0, 1)], [Date.UTC(2014, 11, 1), Date.UTC(2015, 0, 1)]];
      for (const [a, z] of spans) {
        const step = (z - a) * 0.04;
        for (let i = 0; i < 12; i++) {
          __allmylifeDayLayer.show(a + i * step, z + i * step);
          out.push(__allmylifeDayLayer.renderMs());
        }
      }
      out.sort((x, y) => x - y);
      return { median: out[out.length >> 1], p90: out[Math.floor(out.length * 0.9)], max: out[out.length - 1] };
    })()`);
    if (log) console.log(`    day layer redraw with ${days.length} made-up days: median ${times.median.toFixed(1)} ms, 90th percentile ${times.p90.toFixed(1)} ms, slowest ${times.max.toFixed(1)} ms`);
    expect(times.p90 < BUDGET, `a redraw should take under ${BUDGET} ms; 90% took up to ${times.p90.toFixed(1)} ms (slowest ${times.max.toFixed(1)} ms)`);

    const errs = b.errors.filter((e) => !/favicon/i.test(e));
    expect(!errs.length, `the page logged errors: ${errs.slice(0, 3).join(' | ')}`);
    return times;
  } finally {
    await b.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

module.exports = { check, makeDays, seed };
if (require.main === module) {
  const i = process.argv.indexOf('--shots');
  check({ shots: i > 0 ? path.resolve(process.argv[i + 1]) : null }).then(() => console.log('  ✓ day layer'), (e) => {
    console.error(`  ✗ ${e.message}`);
    process.exit(1);
  });
}
