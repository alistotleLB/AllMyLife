#!/usr/bin/env node
/*
 * The day sheet ("the diary page") for imported social media days, and the platform logos.
 *
 *   node tests/day-sheet.cjs        or   npm test -- --only daysheet
 *
 * Part 1 runs in Node: public/platforms.js picks the right logo, including Twitter → X on 24 July 2023.
 * Part 2 opens the app in headless Edge on a temp data folder with a made-up timeline (Maya Okafor,
 * December 2014): the sheet opens docked beside the timeline, reads the day, steps between days,
 * keeps backup words as plain text, edits and deletes one post (with Undo), repairs older days, and
 * gives way to the usual card for an ordinary memory. Part 3: videos on an ordinary memory (2.4.0).
 * Exports check(), which resolves, or throws an Error with a plain-English message.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const VERSION = require('../package.json').version;
const JPG = path.join(__dirname, 'fixtures', 'facebook-html', 'your_activity_across_facebook', 'posts', 'media', 'Lagosweekend_k3J9aQ', '53400011_10150000000000101.jpg');
const MP4 = path.join(__dirname, 'fixtures', 'facebook-html', 'your_activity_across_facebook', 'posts', 'media', 'videos', '53400018_10150000000000201.mp4');

// A day on the photos layer: gone to first, as zoomed out it is in a stack with the days around it (3.0.0).
async function onPhotos(b, id) {
  const t = `Date.parse(__allmylifeUndo.data().events.find((e) => e.id === '${id}').start)`;
  await b.ev(`(__allmylifeDayLayer.show(${t} - 6 * 864e5, ${t} + 7 * 864e5), 1)`);
  await new Promise((r) => setTimeout(r, 250));
  await b.click(`#lanes [data-ev="${id}"] .shape`);
}
function expect(cond, msg) {
  if (!cond) throw new Error(msg);
}

function logos() {
  const P = require('../public/platforms.js');
  const at = (kind, time) => (P.platform(kind, time) || { name: null }).name;
  expect(at('facebook', '2014-12-13T09:12:00') === 'Facebook', 'a Facebook day did not get the Facebook logo');
  expect(at('instagram', '2016-05-02') === 'Instagram', 'an Instagram day did not get the Instagram logo');
  expect(at('tumblr', '2013-10-06') === 'Tumblr', 'a Tumblr day did not get the Tumblr logo');
  // The rebrand: Twitter up to 23 July 2023, X from 24 July 2023, whatever the time of day.
  expect(at('twitter', '2023-07-23T23:59:59') === 'Twitter', 'a post on 23 July 2023 should show the Twitter bird');
  expect(at('twitter', '2023-07-24T00:00:00') === 'X', 'a post on 24 July 2023 should show X');
  expect(at('twitter', '2023-07-24') === 'X' && at('twitter', '2009-01-01') === 'Twitter' && at('twitter', '2025-11-30T10:00:00') === 'X', 'the Twitter/X date rule is wrong for plain dates');
  expect(at('x', '2014-12-16') === 'Twitter' && at('x', '2024-01-01') === 'X', 'a day saved as "x" should follow the same date rule');
  expect(P.platform('myspace', '2010-01-01') === null && P.platform('__proto__') === null && P.platform('constructor') === null && P.platform(undefined) === null, 'an unknown platform should give no logo');
  const svgs = ['facebook', 'instagram', 'tumblr', ['twitter', '2020-01-01'], ['twitter', '2024-01-01']].map((k) => (Array.isArray(k) ? P.platform(...k) : P.platform(k)).svg);
  expect(svgs.every((s) => /^<svg class="plat-logo" viewBox="0 0 24 24" role="img" aria-label="[A-Za-z]+"><title>[A-Za-z]+<\/title><path d="M[^"]+"\/><\/svg>$/.test(s)), 'a logo is not one small SVG in the 24 × 24 box');
  expect(/^<svg class="plat-logo" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M[^"]+"\/><\/svg>$/.test(P.platform('facebook').icon), 'the logo inside a link should be a plain, hidden SVG (the link names it)');
  expect(new Set(svgs.map((s) => /d="([^"]+)"/.exec(s)[1])).size === 5, 'two platforms share a logo');
  expect(P.kinds().includes('facebook') && P.kinds().includes('twitter'), 'the platform table lost a row');
}

// A made-up timeline, laid out as 1.15.0 lays it out: three Facebook posts days (text posts), the day's
// posts with pictures (on the photos layer), a Facebook photos day, two Twitter days, an ordinary memory,
// and a shared layer where a Facebook day and an Instagram day share 15 December (one mark).
function seed(dir) {
  fs.mkdirSync(path.join(dir, 'photos'), { recursive: true });
  for (const n of ['fbsamplea1', 'fbsampleb2', 'fbsamplec3', 'fbsampled4']) {
    fs.copyFileSync(JPG, path.join(dir, 'photos', `${n}.jpg`));
    fs.copyFileSync(JPG, path.join(dir, 'photos', `${n}.thumb.jpg`));
  }
  fs.copyFileSync(MP4, path.join(dir, 'photos', 'fbsamplev1.mp4'));
  fs.copyFileSync(JPG, path.join(dir, 'photos', 'fbsamplev1.thumb.jpg'));
  const L = (id, name, color) => ({ id, name, icon: '💬', glyph: '', color, kind: 'moment', places: '', size: 32, hidden: false, folded: false, locked: false });
  const ph = (id, cap, album) => ({ id, file: `${id}.jpg`, thumb: `${id}.thumb.jpg`, w: 400, h: 300, cap, time: '2014-12-13T11:40:00', ...(album ? { album } : {}), ...(id === 'fbsampleb2' && !album ? { key: 'fbm-2002' } : {}) });
  const day = (id, layerId, d, kind, part, extra) => ({ id, layerId, title: `A day from ${kind}`, start: d, end: '', photos: [], links: [], notes: '', source: { kind, part, day: d }, ...extra });
  const events = [
    { id: 'e1', layerId: 'l1', title: 'Moving to London', start: '2014-12-14', end: '', photos: [], links: [], notes: '' },
    day('d13', 'fbp', '2014-12-13', 'facebook', 'posts', {
      posts: [
        { id: 'p1', key: 'fbp-sample-1', time: '2014-12-13T09:12:00', cat: 'status', title: '', text: 'I left the kettle out.\n\nTomorrow I leave Lagos for London. <img src=x onerror="window.__pwned=1">', url: 'https://www.facebook.com/dyi/l/?l=sampletoken1&s=518' },
        { id: 'p3', time: '2014-12-13T16:05:00', cat: 'link', title: 'shared a link.', text: 'I wish I’d read this before I packed.', links: [{ url: 'https://www.example.com/moving', label: 'Ten things nobody tells you about moving abroad' }, { url: 'javascript:alert(1)', label: 'bad' }], url: 'javascript:alert(2)' },
      ],
    }),
    // The same date's posts with pictures: a day of its own on the photos layer.
    { ...day('d13p', 'fbm', '2014-12-13', 'facebook', 'posts', {
      photos: [ph('fbsamplea1', 'Goodbye lunch with the Yaba crew'), ph('fbsampleb2', ''), ph('fbsamplec3', '')],
      videos: [{ id: 'fbsamplev1', file: 'fbsamplev1.mp4', poster: 'fbsamplev1.thumb.jpg', w: 640, h: 360, dur: 42, cap: 'Last dance in Surulere' }],
      posts: [
        { id: 'p2', time: '2014-12-13T11:40:00', cat: 'photos', title: '', text: '', photos: ['fbsamplea1', 'fbsampleb2', 'fbsamplec3', 'gone'], with: 'with Tunde Bello and Ifeoma Chukwu', url: 'http://www.facebook.com/not-https' },
        { id: 'p4', time: '2014-12-13T20:30:00', cat: 'photos', title: '', text: '', videos: ['fbsamplev1'] },
      ],
    }), source: { kind: 'facebook', part: 'posts', day: '2014-12-13', pics: true } },
    // A shared layer: Facebook and Instagram on the same date are one mark.
    day('sf15', 'sh', '2014-12-15', 'facebook', 'posts', { posts: [{ id: 'p1', time: '2014-12-15T10:00:00', cat: 'status', title: '', text: 'First morning in Peckham.' }, { id: 'p2', time: '2014-12-15T12:00:00', cat: 'status', title: '', text: 'Found the bus stop.' }] }),
    day('si15', 'sh', '2014-12-15', 'instagram', 'posts', { posts: [{ id: 'p1', time: '2014-12-15T18:00:00', cat: 'status', title: '', text: 'Grey sky, warm tea.' }] }),
    day('d09', 'fbp', '2014-12-09', 'facebook', 'posts', { posts: [{ id: 'p1', time: '2014-12-09T18:02:00', cat: 'status', title: '', text: 'Five days to go.' }] }),
    // A day from an earlier build: a note and details given to the whole day, and a post whose own
    // details need repairing (an unknown color code and person, a messy tag, a link to itself).
    day('d17', 'fbp', '2014-12-17', 'facebook', 'posts', {
      notes: 'Packed the last box.', tags: ['Facebook'], people: ['pp0'],
      posts: [{ id: 'p1', time: '2014-12-17T07:48:00', cat: 'checkin', title: 'was at Peckham Rye Park.', text: 'It is eight degrees.', colorId: 'nope', people: ['ghost', 'pp0'], tags: ['  #Moving   day '], related: ['d09', 'd17', 'ghost'] }],
    }),
    day('m12', 'fbm', '2014-12-12', 'facebook', 'media', { photos: [ph('fbsampled4', 'Balogun market', 'Leaving Lagos'), ph('fbsampleb2', '', 'Leaving Lagos')] }),
    day('tw1', 'tw', '2014-12-16', 'twitter', 'posts', { posts: [{ id: 'p1', time: '2014-12-16T08:10:00', cat: 'status', title: '', text: 'Day two in London.' }] }),
    day('tw2', 'tw', '2023-07-24', 'twitter', 'posts', { posts: [{ id: 'p1', time: '2023-07-24T09:00:00', cat: 'status', title: '', text: 'Same app, new letter.', url: 'https://x.com/sample/status/1' }] }),
  ];
  fs.writeFileSync(path.join(dir, 'allmylife.json'), JSON.stringify({
    app: 'AllMyLife', version: 3, updatedAt: 'seed',
    settings: { name: 'Maya', birth: '1989-04-11', theme: 'light', tourDone: true, seenVersion: VERSION, photoPosts: true },
    layers: [L('l1', 'Events', '#e2a614'), L('fbp', 'Facebook posts', '#5468c4'), L('fbm', 'Facebook photos', '#2aa9c4'), L('tw', 'Twitter posts', '#3a8fc9'), { ...L('sh', 'Social media posts', '#5468c4'), from: 'shared:posts' }],
    colors: [{ id: 'c1', name: 'Family', hex: '#d0453a' }], chapters: [], people: [{ id: 'pp0', name: 'Kemi Ade' }], events,
    removedImports: { posts: ['fbp-old', 'bad key!'], media: 5 },
  }));
}

// Highlights (or lets go of) a color code from ⋯ → Color codes: `id`, or the first one.
async function lightColor(b, id = '') {
  await b.click('#menuBtn');
  await b.click('#menu [data-act="colors"]');
  await b.click(`#popover .lens-pop li[data-id${id ? `="${id}"` : ''}] [data-pick]`);
}
async function sheet() {
  const browser = require('./browser.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-daysheet-'));
  seed(dir);
  const b = await browser.open({ dataDir: dir, width: 1440, height: 900 });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // Clicks something in the sheet after scrolling it into view.
  const tap = async (sel) => {
    await b.ev(`document.querySelector(${JSON.stringify(sel)}).scrollIntoView({ block: 'center' }); 1`);
    await sleep(120);
    await b.click(sel);
  };
  const view = { start: Date.UTC(2014, 10, 27), end: Date.UTC(2015, 0, 4) };
  try {
    await b.ev(`localStorage.setItem('allmylife.view.v1', ${JSON.stringify(JSON.stringify(view))}); 1`);
    await b.reload();
    await b.waitFor(`document.querySelector('#lanes [data-ev="d13"]')`, 10000).catch(() => { throw new Error('the made-up timeline did not load'); });
    const tlBefore = await b.ev(`document.querySelector('#timeline').offsetWidth`);

    // Opening a posts day: the sheet docks on the right, the timeline narrows, a line marks the day.
    await b.click('#lanes [data-ev="d13"] .shape');
    await b.waitFor(`!document.querySelector('#daySheet').hidden`, 4000).catch(() => { throw new Error('clicking an imported day did not open the day sheet'); });
    await sleep(300);
    const s = await b.ev(`(() => {
      const sh = document.querySelector('#daySheet');
      const $$ = (q) => [...sh.querySelectorAll(q)];
      return {
        w: sh.offsetWidth, x: sh.getBoundingClientRect().left, tl: document.querySelector('#timeline').offsetWidth,
        pop: !document.querySelector('#popover').hidden, mark: !!document.querySelector('#lanes .sheet-mark'),
        date: sh.querySelector('#dsDate').textContent, sub: sh.querySelector('.ds-sub').textContent,
        times: $$('.ds-time span').map((e) => e.textContent), kinds: $$('.ds-kind span').map((e) => e.textContent),
        logos: $$('.ds-post .ds-time').map((t) => { const a = t.querySelector('a.plat-link'); return a ? a.getAttribute('aria-label') : t.querySelector('.plat-logo').getAttribute('aria-label'); }),
        postLinks: $$('a.plat-link').map((a) => [a.getAttribute('href'), a.target, a.rel, a.getAttribute('data-label'), !!a.querySelector('title'), a.querySelector('.plat-logo').getAttribute('aria-hidden')]),
        logoSize: $$('.plat-logo').map((e) => e.getBoundingClientRect().width + 'x' + e.getBoundingClientRect().height),
        paras: $$('.ds-body > p:not(.ds-cap):not(.ds-said)').map((e) => e.textContent),
        photos: $$('.ds-ph').length, rows: $$('.ds-row').map((r) => r.children.length).join(','),
        cap: (sh.querySelector('.ds-cap') || {}).textContent,
        links: $$('a.ds-link').map((a) => [a.getAttribute('href'), a.rel, a.target, a.querySelector('.ds-link-t').textContent, (a.querySelector('.ds-link-h') || {}).textContent]),
        len: (sh.querySelector('.ds-len') || {}).textContent, play: (sh.querySelector('.ds-play') || {}).ariaLabel,
        injected: !!sh.querySelector('.ds-body img[src="x"]') || !!window.__pwned,
        font: getComputedStyle(sh.querySelector('.ds-body')).fontFamily, size: parseFloat(getComputedStyle(sh.querySelector('.ds-body')).fontSize),
        prev: sh.querySelector('[data-ds-step="-1"]').disabled, next: sh.querySelector('[data-ds-step="1"]').disabled,
        focus: sh.contains(document.activeElement),
      };
    })()`);
    expect(!s.pop, 'an imported day opened the small card as well as the sheet');
    expect(s.w >= 700 && s.w <= 740 && s.x >= 700, `the sheet should take the right half of a 1440 px window; it is ${s.w} px wide at x ${s.x}`);
    expect(s.tl < tlBefore - 600 && s.tl >= 680, `the timeline should narrow beside the sheet and stay usable (was ${tlBefore} px, now ${s.tl} px)`);
    expect(s.mark, 'no line marks the open day on the timeline');
    expect(s.date === 'Saturday 13 December 2014' && s.sub === '2 posts from Facebook', `the heading reads "${s.date}" / "${s.sub}"`);
    expect(s.times.join('|') === '9:12 am|4:05 pm', `the posts' times in the margin: ${s.times.join(', ')}`);
    expect(s.kinds.join('|') === 'You wrote|A link you shared', `the posts' kinds in the margin: ${s.kinds.join(', ')}`);
    expect(s.logos.join('|') === 'Open in Facebook|Facebook', `each post should show the Facebook logo, a link only where the post has an https page; found ${JSON.stringify(s.logos)}`);
    expect(JSON.stringify(s.postLinks) === JSON.stringify([['https://www.facebook.com/dyi/l/?l=sampletoken1&s=518', '_blank', 'noopener noreferrer', 'Open in Facebook', false, 'true']]), `the logo link to the post: ${JSON.stringify(s.postLinks)}`);
    expect(s.logoSize.every((x) => x === '14x14'), `the logos should all be 14 × 14 px; found ${s.logoSize.join(', ')}`);
    expect(s.paras[0] === 'I left the kettle out.' && s.paras[1].endsWith('<img src=x onerror="window.__pwned=1">') && !s.injected, 'the post words were not shown as plain text, in their paragraphs');
    expect(s.photos === 0 && !s.len, `the text posts' day should hold no pictures (they are on the photos layer): ${s.photos} photos`);
    expect(s.links.length === 1 && s.links[0][0] === 'https://www.example.com/moving' && /noopener/.test(s.links[0][1]) && s.links[0][2] === '_blank' && s.links[0][3] === 'Ten things nobody tells you about moving abroad' && s.links[0][4] === 'example.com', `the link block: ${JSON.stringify(s.links)}`);
    expect(/Sitka|Georgia|serif/.test(s.font) && s.size === 18, `the reading text should be a serif of 18 px; it is ${s.size} px ${s.font}`);
    expect(!s.prev && !s.next && s.focus, 'the day arrows or the focus are wrong on a middle day');

    // Hovering the logo link: the logo takes Facebook's blue and a tooltip says where it goes.
    const restFill = await b.ev(`getComputedStyle(document.querySelector('#daySheet a.plat-link .plat-logo')).fill`);
    await b.hover('#daySheet a.plat-link');
    await sleep(250);
    const hov = await b.ev(`(() => { const a = document.querySelector('#daySheet a.plat-link'); const tip = getComputedStyle(a, '::after'); return [getComputedStyle(a.querySelector('.plat-logo')).fill, tip.content, tip.visibility, tip.opacity]; })()`);
    expect(hov[0] === 'rgb(8, 102, 255)' && restFill !== hov[0], `hovering the logo should colour it Facebook blue; it is ${hov[0]} (at rest ${restFill})`);
    expect(hov[1] === '"Open in Facebook"' && hov[2] === 'visible' && +hov[3] > 0.9, `hovering the logo should show "Open in Facebook": ${JSON.stringify(hov.slice(1))}`);
    await b.hover({ x: 5, y: 5 });

    // The same date's posts with pictures, on the photos layer: photos as one, then two side by side,
    // the caption line, the video with its length.
    await onPhotos(b, 'd13p');
    await sleep(300);
    const p = await b.ev(`(() => {
      const sh = document.querySelector('#daySheet');
      const $$ = (q) => [...sh.querySelectorAll(q)];
      return { date: sh.querySelector('#dsDate').textContent, sub: sh.querySelector('.ds-sub').textContent, times: $$('.ds-time span').map((e) => e.textContent).join('|'), kinds: $$('.ds-kind span').map((e) => e.textContent).join('|'),
        photos: $$('.ds-ph').length, rows: $$('.ds-row').map((r) => r.children.length).join(','), cap: (sh.querySelector('.ds-cap') || {}).textContent,
        len: (sh.querySelector('.ds-len') || {}).textContent, play: (sh.querySelector('.ds-play') || {}).ariaLabel, also: !!sh.querySelector('.ds-also'), edit: !!sh.querySelector('[data-ds-edit]') };
    })()`);
    expect(p.date === 'Saturday 13 December 2014' && p.sub === '2 posts from Facebook' && p.times === '11:40 am|8:30 pm' && p.kinds === 'Photos you posted|A video you posted', `the day of posts with pictures reads ${JSON.stringify(p)}`);
    expect(p.photos === 3 && p.rows === '1,2', `three photos should show as one, then two side by side (a missing one skipped); got ${p.photos} in rows ${p.rows}`);
    expect(p.cap === 'Goodbye lunch with the Yaba crew with Tunde Bello and Ifeoma Chukwu', `the caption line reads "${p.cap}"`);
    expect(p.len === '0:42' && /Play the video, 0:42/.test(p.play), `the video should show its length 0:42; got "${p.len}"`);
    expect(!p.also && !p.edit, `a day alone on its date and layer has no switch, and a posts day no Edit for the whole day: ${JSON.stringify(p)}`);

    // A video plays in place.
    await b.ev(`document.querySelector('#daySheet .ds-page').scrollTop = 99999; 1`);
    await sleep(150);
    await b.click('#daySheet .ds-play');
    expect(await b.ev(`!!document.querySelector('#daySheet .ds-video video[src$="fbsamplev1.mp4"]')`), 'clicking the video still did not put the player in its place');
    await b.click('#lanes [data-ev="d13"] .shape');
    await sleep(200);

    // → and ← step between days on the same layer; the arrow turns off at the last day.
    await b.ev(`document.querySelector('#daySheet .ds-page').focus(); 1`);
    await b.key('ArrowRight');
    await sleep(200);
    let d = await b.ev(`[document.querySelector('#dsDate').textContent, document.querySelector('[data-ds-step="1"]').disabled]`);
    expect(d[0] === 'Wednesday 17 December 2014' && d[1], `→ should go to Wednesday 17 December 2014, the last day; got ${d.join(', ')}`);
    await b.key('ArrowLeft');
    await b.key('ArrowLeft');
    await sleep(200);
    d = await b.ev(`[document.querySelector('#dsDate').textContent, document.querySelector('[data-ds-step="-1"]').disabled]`);
    expect(d[0] === 'Tuesday 9 December 2014' && d[1], `← ← should go to Tuesday 9 December 2014, the first day; got ${d.join(', ')}`);
    await b.click('#daySheet [data-ds-step="1"]');
    expect((await b.ev(`document.querySelector('#dsDate').textContent`)) === 'Saturday 13 December 2014', 'the › button did not go to the next day');

    // A photos day in the same sheet; Twitter before and X after 24 July 2023.
    await onPhotos(b, 'm12');
    const m = await b.ev(`[document.querySelector('#dsDate').textContent, document.querySelector('.ds-sub').textContent, [...document.querySelectorAll('#daySheet .ds-kind span')].map((e) => e.textContent).join('|'), document.querySelectorAll('#daySheet .ds-ph').length]`);
    expect(m[0] === 'Friday 12 December 2014' && m[1] === '2 photos from Facebook' && m[2] === 'Leaving Lagos' && m[3] === 2, `the photos day reads ${JSON.stringify(m)}`);
    await b.click('#lanes [data-ev="tw1"] .shape');
    const t1 = await b.ev(`[document.querySelector('.ds-sub').textContent, document.querySelector('#daySheet .plat-logo').getAttribute('aria-label')]`);
    expect(t1[0] === '1 post from Twitter' && t1[1] === 'Twitter', `a 2014 Twitter day shows ${t1.join(', ')}`);
    await b.click('#daySheet [data-ds-step="1"]');
    await sleep(500);
    const t2 = await b.ev(`[document.querySelector('#dsDate').textContent, document.querySelector('.ds-sub').textContent, document.querySelector('#daySheet a.plat-link').getAttribute('aria-label'), document.querySelector('#daySheet a.plat-link').className]`);
    expect(t2[0] === 'Monday 24 July 2023' && t2[1] === '1 post from X' && t2[2] === 'Open in X' && t2[3] === 'plat-link plat-x', `a Twitter day on 24 July 2023 shows ${t2.join(', ')}`);

    // Esc closes the sheet and the timeline takes its width back.
    await b.ev(`document.querySelector('#daySheet .ds-page').focus(); 1`);
    await b.key('Escape');
    await sleep(200);
    const closed = await b.ev(`[document.querySelector('#daySheet').hidden, document.querySelector('#timeline').offsetWidth, !!document.querySelector('#lanes .sheet-mark')]`);
    expect(closed[0] && closed[1] === tlBefore && !closed[2], `Esc should close the sheet and give the timeline its width back: ${closed.join(', ')}`);
    expect(await b.ev(`document.activeElement && document.activeElement.getAttribute('data-ev') === 'tw2'`), 'after Esc the keyboard should be on the day\'s mark on the timeline');

    // An ordinary memory still opens the usual card, and closes an open sheet.
    await b.ev(`localStorage.setItem('allmylife.view.v1', ${JSON.stringify(JSON.stringify(view))}); 1`);
    await b.reload();
    await b.waitFor(`document.querySelector('#lanes [data-ev="d13"]')`, 8000);
    await b.click('#lanes [data-ev="d13"] .shape');
    await b.click('#lanes [data-ev="e1"] .shape');
    const card = await b.ev(`[!document.querySelector('#popover').hidden && !!document.querySelector('#popover .ev-card'), document.querySelector('#daySheet').hidden]`);
    expect(card[0] && card[1], `an ordinary memory should open its card and close the sheet: ${card.join(', ')}`);
    await b.key('Escape');

    // One mark per date: Facebook and Instagram on 15 December on the shared layer are one mark that
    // names both memories; its tooltip and name list each platform; the sheet switches between them.
    const one = await b.ev(`(() => {
      const gs = [...document.querySelectorAll('#lanes [data-evs~="sf15"], #lanes [data-evs~="si15"], #lanes [data-ev="si15"]')];
      const g = gs[0];
      return { n: new Set(gs).size, ev: g && g.getAttribute('data-ev'), evs: g && g.getAttribute('data-evs'), tip: g && g.getAttribute('data-tip'), aria: g && g.getAttribute('aria-label'), logos: g ? g.querySelectorAll('svg').length : 0 };
    })()`);
    expect(one.n === 1 && one.ev === 'sf15' && one.evs === 'sf15 si15', `two platforms on one date should be one mark naming both: ${JSON.stringify(one)}`);
    expect(one.tip === 'Mon 15 Dec 2014 · Facebook: 2 posts; Instagram: 1 post' && one.aria === 'Monday 15 December 2014, Facebook: 2 posts; Instagram: 1 post, Social media posts layer', `the shared mark should name each platform: ${JSON.stringify(one)}`);
    await b.click('#lanes [data-ev="sf15"] .shape');
    await b.waitFor(`!document.querySelector('#daySheet').hidden`, 4000);
    await sleep(200);
    const sw = () => b.ev(`(() => { const a = document.querySelector('#daySheet .ds-also'); const bs = a ? [...a.querySelectorAll('[data-ds-day]')] : [];
      return { role: a && a.getAttribute('role'), days: bs.map((x) => x.dataset.dsDay + ':' + x.getAttribute('role') + ':' + x.getAttribute('aria-checked')).join('|'), sub: document.querySelector('#daySheet .ds-sub').textContent,
        focus: document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.dsDay || '' : '', mark: !!document.querySelector('#lanes .sheet-mark') }; })()`);
    const sw1 = await sw();
    expect(sw1.role === 'radiogroup' && sw1.days === 'sf15:radio:true|si15:radio:false' && sw1.sub === '2 posts from Facebook', `the sheet of a shared date should open on Facebook with a switch to Instagram: ${JSON.stringify(sw1)}`);
    await b.click('#daySheet [data-ds-day="si15"]');
    await sleep(250);
    const sw2 = await sw();
    expect(sw2.days === 'sf15:radio:false|si15:radio:true' && sw2.sub === '1 post from Instagram' && sw2.focus === 'si15' && sw2.mark, `choosing Instagram in the switch should open its memory and keep the keyboard on the switch: ${JSON.stringify(sw2)}`);
    await b.key('ArrowLeft');
    await sleep(250);
    const sw3 = await sw();
    expect(sw3.days === 'sf15:radio:true|si15:radio:false' && sw3.sub === '2 posts from Facebook' && sw3.focus === 'sf15', `← on the switch should go back to Facebook, the keyboard staying on it: ${JSON.stringify(sw3)}`);
    await b.key('ArrowRight');
    await b.key('ArrowRight');
    await sleep(250);
    const sw4 = await sw();
    expect(sw4.days === 'sf15:radio:true|si15:radio:false' && sw4.focus === 'sf15', `→ → on a switch of two should wrap round to Facebook: ${JSON.stringify(sw4)}`);
    await b.click('#daySheet [data-ds-close]');
    await sleep(200);

    // A day from an earlier build: the loader repaired its post's details, and the day's own
    // details and note still show (the tag and person under the date, the note as yours).
    const d17 = await b.ev(`JSON.stringify([__allmylifeUndo.data().events.find((e) => e.id === 'd17').posts[0], __allmylifeUndo.data().removedImports])`);
    expect(d17 === JSON.stringify([{ id: 'p1', key: '', time: '2014-12-17T07:48:00', cat: 'checkin', title: 'was at Peckham Rye Park.', text: 'It is eight degrees.', people: ['pp0'], tags: ['Moving day'], related: ['d09'] }, { posts: ['fbp-old'], media: [], postMedia: [] }]), `the loader did not repair a post's details or the removed list: ${d17}`);
    await b.click('#lanes [data-ev="d17"] .shape');
    const legacy = await b.ev(`[(document.querySelector('#daySheet .ds-daymeta') || {}).textContent, (document.querySelector('#daySheet .ds-notes') || {}).textContent, !!document.querySelector('#daySheet [data-ds-edit]'), [...document.querySelectorAll('#daySheet .ds-post .ds-meta > *')].map((e) => e.textContent).join('|')]`);
    expect(legacy[0] === 'Kemi Ade#Facebook', `the day's own person and tag should show under the date: "${legacy[0]}"`);
    expect(/Added by you/.test(legacy[1]) && /Packed the last box\./.test(legacy[1]), `the day's own note is not in the sheet: "${legacy[1]}"`);
    expect(!legacy[2], 'a posts day should no longer offer Edit memory for the whole day');
    expect(legacy[3] === 'Kemi Ade|#Moving day|A day from facebook', `the post's own people, tags and linked memory should show under it: "${legacy[3]}"`);

    // Each post has Edit and Delete in its margin.
    await b.click('#lanes [data-ev="d13"] .shape');
    const tools = await b.ev(`[...document.querySelectorAll('#daySheet .ds-post')].map((p) => [...p.querySelectorAll('.ds-tool')].map((t) => t.getAttribute('aria-label')).join('+')).join('|')`);
    expect(tools === 'Edit the 9:12 am post+Delete the 9:12 am post|Edit the 4:05 pm post+Delete the 4:05 pm post', `each post should have Edit and Delete in its margin: ${tools}`);

    // Opening and closing a post's form without changing anything makes no Undo step.
    const steps0 = await b.ev('__allmylifeUndo.steps().past');
    await tap('#daySheet [data-ds-post-edit="p1"]');
    await b.waitFor(`!!document.querySelector('#popover form.details-form')`, 3000);
    await b.key('Escape');
    await sleep(250);
    expect((await b.ev('__allmylifeUndo.steps().past')) === steps0, 'opening and closing Edit post without a change made an Undo step');

    // Edit post: only its pictures and the extra details (its link as a field, the empty ones as "+" chips), for that one post.
    await tap('#daySheet [data-ds-post-edit="p3"]');
    await b.waitFor(`!!document.querySelector('#popover form.details-form')`, 3000).catch(() => { throw new Error('Edit post did not open the post form'); });
    const pf = await b.ev(`(() => { const f = document.querySelector('#popover form'); const vis = (q) => [...f.querySelectorAll(q)].some((e) => e.offsetParent !== null); return {
      h: f.querySelector('h3').textContent, sub: f.querySelector('.form-sub').textContent,
      title: vis('.title-in'), notes: vis('textarea'), dates: vis('.date-row'), kind: vis('[data-add-end]'), layer: vis('[data-layer-btn]'), summary: vis('summary'), own: !!f.querySelector('[data-own-color]'),
      fields: [...f.querySelectorAll('.field > span')].filter((e) => e.offsetParent !== null).map((e) => e.firstChild.textContent.trim()).join('|'),
      chips: [...f.querySelectorAll('[data-reveal]')].map((e) => e.textContent.trim()).join('|'),
      del: f.querySelector('[data-del]').textContent, sheet: !document.querySelector('#daySheet').hidden };
    })()`);
    expect(pf.h === 'Edit post' && /^4:05 pm · 13 Dec 2014 · “I wish I’d read this before I packed\.”$/.test(pf.sub), `the post form's heading reads "${pf.h}" / "${pf.sub}"`);
    expect(!pf.title && !pf.notes && !pf.dates && !pf.kind && !pf.layer && !pf.summary && !pf.own, `the post form should hold no title, notes, dates, kind, layer or fill color: ${JSON.stringify(pf)}`);
    expect(pf.fields === 'Photos and videos|Links' && pf.chips === 'People|Place|Meaning|Tags|Linked memory' && pf.del === 'Delete post' && pf.sheet, `the post form's fields: ${JSON.stringify(pf)}`);
    // A color code, a person and a tag: each shows on that post at once, and only there.
    await tap('#popover [data-more]');
    await tap('#popover [data-reveal="meaning"]');
    await tap('#popover [data-color="c:c1"]');
    await tap('#popover [data-reveal="people"]');
    await tap('#popover [data-chips="people"] input');
    await b.type('Sam Adeyemi');
    await b.key('Enter');
    await b.ev('document.activeElement.blur(), 1'); // the People suggestions close, as when she moves on
    await sleep(250);
    await tap('#popover [data-reveal="tags"]');
    await tap('#popover [data-chips="tags"] input');
    await b.type('goodbye');
    await b.key('Enter');
    await sleep(300);
    const after = await b.ev(`(() => { const p = __allmylifeUndo.data().events.find((e) => e.id === 'd13'); const art = document.querySelector('#daySheet [data-post="p3"]');
      const p3 = p.posts.find((x) => x.id === 'p3');
      return { post: [p3.colorId, p3.people.length, p3.tags.join()], day: [p.colorId, p.people.length, p.tags.length],
        dot: !!art.querySelector('.ds-time .ds-dot'), meta: [...art.querySelectorAll('.ds-meta > *')].map((e) => e.textContent).join('|'),
        others: document.querySelectorAll('#daySheet .ds-post:not([data-post="p3"]) .ds-meta').length, form: !!document.querySelector('#popover form.details-form') }; })()`);
    expect(after.post[0] === 'c1' && after.post[1] === 1 && after.post[2] === 'goodbye' && after.day.join() === ',0,0', `the details should be saved on the post, not the day: ${JSON.stringify(after)}`);
    expect(after.dot && after.meta === 'Family|Sam Adeyemi|#goodbye' && after.others === 0 && after.form, `the post should show its color, person and tag at once (form still open): ${JSON.stringify(after)}`);
    await b.key('Escape');
    await sleep(250);
    // The day counts as having them: the color dot on the timeline, filters, counts and search.
    const agg = await b.ev(`(() => { const mark = (id) => document.querySelector('#lanes [data-ev="' + id + '"]'); return {
      badge: !!mark('d13').querySelector('.code-badge'), people: document.querySelector('#peopleCount').textContent, tags: !document.querySelector('#moreBtn').hidden }; })()`);
    expect(agg.badge && agg.people === '2' && agg.tags, `the day should carry its post's color code and count its people and tags: ${JSON.stringify(agg)}`);
    await lightColor(b, 'c1');
    await sleep(250);
    const lit = await b.ev(`[document.querySelector('#lanes [data-ev="d13"]').getAttribute('opacity'), document.querySelector('#lanes [data-ev="d09"]').getAttribute('opacity'), (document.querySelector('#filterBar .fb-sub') || {}).textContent]`);
    expect(lit[0] === null && lit[1] === '0.16' && lit[2] === '1 memory', `highlighting "Family" should light up the day whose post has it: ${JSON.stringify(lit)}`);
    await lightColor(b, 'c1');
    await b.ev(`(() => { const i = document.querySelector('#search'); i.value = 'Sam Adeyemi'; i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    await sleep(400);
    const found = await b.ev(`[document.querySelector('#lanes [data-ev="d13"]').getAttribute('opacity'), document.querySelector('#lanes [data-ev="d09"]').getAttribute('opacity')]`);
    expect(found[0] === null && found[1] === '0.16', `searching for a post's person should find its day: ${JSON.stringify(found)}`);
    await b.ev(`(() => { const i = document.querySelector('#search'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    // The whole edit is one Undo step, and Redo brings it back.
    await b.ev(`document.querySelector('#daySheet .ds-page').focus(); 1`);
    await b.key('z', { ctrl: true });
    await sleep(300);
    expect(await b.ev(`(() => { const p = __allmylifeUndo.data().events.find((e) => e.id === 'd13').posts.find((x) => x.id === 'p3'); return !p.colorId && !p.people && !p.tags && !document.querySelector('#daySheet [data-post="p3"] .ds-meta'); })()`), 'one Undo should take back the whole post edit');
    await b.key('y', { ctrl: true });
    await sleep(300);
    expect(await b.ev(`__allmylifeUndo.data().events.find((e) => e.id === 'd13').posts.find((x) => x.id === 'p3').colorId === 'c1' && !!document.querySelector('#daySheet [data-post="p3"] .ds-dot')`), 'Redo did not bring the post edit back');

    // Taking a photo off a post: it leaves the post and the day, and its key is remembered.
    await onPhotos(b, 'd13p');
    await sleep(200);
    await tap('#daySheet [data-ds-post-edit="p2"]');
    await b.waitFor(`!!document.querySelector('#popover form.details-form')`, 3000);
    expect((await b.ev(`document.querySelectorAll('#popover .photo-grid .ph[data-id]').length`)) === 3, 'the post form should show that post\'s three photos');
    await b.ev(`document.querySelector('#popover .ph[data-id="fbsampleb2"] [data-remove]').click(); 1`);
    await sleep(300);
    const gone = await b.ev(`(() => { const d = __allmylifeUndo.data(); const ev = d.events.find((e) => e.id === 'd13p'); return [ev.posts[0].photos.join(), ev.photos.map((p) => p.id).join(), JSON.stringify(d.removedImports), document.querySelectorAll('#daySheet [data-post="p2"] .ds-ph').length]; })()`);
    expect(gone[0] === 'fbsamplea1,fbsamplec3' && gone[1] === 'fbsamplea1,fbsamplec3' && gone[2] === JSON.stringify({ posts: ['fbp-old'], media: [], postMedia: ['fbm-2002'] }) && gone[3] === 2, `removing a photo from a post: ${JSON.stringify(gone)}`);
    await b.key('Escape');
    await sleep(200);

    // Delete one post: it goes with its video, a toast offers Undo, and its key is remembered.
    await tap('#daySheet [data-ds-post-del="p4"]');
    await sleep(300);
    const del = await b.ev(`(() => { const d = __allmylifeUndo.data(); const ev = d.events.find((e) => e.id === 'd13p'); return [ev.posts.map((p) => p.id).join(), (ev.videos || []).length, document.querySelector('.ds-sub').textContent, document.querySelectorAll('#daySheet .ds-post').length, (document.querySelector('#toast') || document.body).textContent.includes('Deleted the 8:30 pm post')]; })()`);
    expect(del[0] === 'p2' && del[1] === 0 && del[2] === '1 post from Facebook' && del[3] === 1 && del[4], `deleting the 8:30 pm post: ${JSON.stringify(del)}`);
    await b.click('#lanes [data-ev="d13"] .shape');
    await sleep(200);
    await tap('#daySheet [data-ds-post-del="p1"]');
    await sleep(300);
    expect(await b.ev(`JSON.stringify(__allmylifeUndo.data().removedImports.posts) === '["fbp-old","fbp-sample-1"]'`), 'a deleted post\'s key was not remembered');
    await b.ev(`document.querySelector('#daySheet .ds-page').focus(); 1`);
    await b.key('z', { ctrl: true });
    await sleep(300);
    const back = await b.ev(`[__allmylifeUndo.data().events.find((e) => e.id === 'd13').posts.map((p) => p.id).join(), JSON.stringify(__allmylifeUndo.data().removedImports.posts), document.querySelectorAll('#daySheet .ds-post').length]`);
    expect(back[0] === 'p1,p3' && back[1] === '["fbp-old"]' && back[2] === 2, `Undo should bring the deleted post back and forget its key: ${JSON.stringify(back)}`);
    await b.key('y', { ctrl: true });
    await sleep(300);
    expect(await b.ev(`__allmylifeUndo.data().events.find((e) => e.id === 'd13').posts.map((p) => p.id).join() === 'p3'`), 'Redo did not delete the post again');
    await b.key('z', { ctrl: true });
    await sleep(300);

    // A day another post links to (d17's post links d09) stays when its only post goes, so the link keeps
    // somewhere to point.
    await b.click('#lanes [data-ev="d09"] .shape');
    await tap('#daySheet [data-ds-post-del="p1"]');
    await sleep(300);
    const linked = await b.ev(`(() => { const ev = __allmylifeUndo.data().events.find((e) => e.id === 'd09'); return [!!ev, ev && !ev.posts, (document.querySelector('#toast') || document.body).textContent.includes('The day stays')]; })()`);
    expect(linked.join() === 'true,true,true', `a linked day should stay when its last post goes: ${JSON.stringify(linked)}`);
    await b.ev('__allmylifeUndo.undo(); 1');
    await sleep(300);
    // Deleting the only post of a day takes the day with it (Undo brings it back).
    await b.ev(`__allmylifeUndo.change((d) => { const p = d.events.find((e) => e.id === 'd17').posts[0]; p.related = (p.related || []).filter((x) => x !== 'd09'); }, 'Unlink'); 1`);
    await b.click('#lanes [data-ev="d09"] .shape');
    await tap('#daySheet [data-ds-post-del="p1"]');
    await sleep(300);
    expect(await b.ev(`document.querySelector('#daySheet').hidden && !__allmylifeUndo.data().events.some((e) => e.id === 'd09')`), 'deleting a day\'s only post should remove the day and close the sheet');
    await b.key('z', { ctrl: true });
    await sleep(300);
    expect(await b.ev(`__allmylifeUndo.data().events.some((e) => e.id === 'd09')`), 'Undo did not bring back the day whose only post was deleted');
    await b.ev('__allmylifeUndo.undo(); 1'); // the link back
    await sleep(300);
    // …but not when you gave the day a movie: the day stays, and so does the movie's record.
    await b.ev(`__allmylifeUndo.change((d) => { d.titles.push({ id: 'tt1', kind: 'movie', title: 'Up', year: '2009', ids: {} }); d.events.find((e) => e.id === 'd09').titles = ['tt1']; }, 'Add a movie'); 1`);
    await b.click('#lanes [data-ev="d09"] .shape');
    await tap('#daySheet [data-ds-post-del="p1"]');
    await sleep(300);
    const movie = await b.ev(`(() => { const d = __allmylifeUndo.data(); const ev = d.events.find((e) => e.id === 'd09'); return [!!ev, ev && !ev.posts, ev && (ev.titles || []).join(), d.titles.some((t) => t.id === 'tt1')]; })()`);
    expect(movie.join() === 'true,true,tt1,true', `a day holding a movie should stay when its last post goes: ${JSON.stringify(movie)}`);
    await b.ev('__allmylifeUndo.undo(); __allmylifeUndo.undo(); 1');
    await sleep(300);
    expect(await b.ev(`(() => { const ev = __allmylifeUndo.data().events.find((e) => e.id === 'd09'); return ev.posts.length === 1 && !ev.titles; })()`), 'Undo did not bring back 9 December as it was');

    // Saved and read back: the post's details are still there.
    await sleep(800);
    await b.reload();
    await b.waitFor(`document.querySelector('#lanes [data-ev="d13"]')`, 8000);
    const kept = await b.ev(`(() => { const p = __allmylifeUndo.data().events.find((e) => e.id === 'd13').posts.find((x) => x.id === 'p3'); return [p.colorId, p.tags.join(), (__allmylifeUndo.data().people.find((x) => x.id === p.people[0]) || {}).name]; })()`);
    expect(kept.join('|') === 'c1|goodbye|Sam Adeyemi', `a post's details were lost on saving and reopening: ${kept.join('|')}`);

    // A photos day keeps one button for its pictures and details, for the whole day.
    await onPhotos(b, 'm12');
    await b.click('#daySheet [data-ds-edit]');
    const pd = await b.ev(`[document.querySelector('#popover h3').textContent, document.querySelectorAll('#popover .photo-grid .ph[data-id]').length, !!document.querySelector('#popover [data-color-menu] [data-own-color]'), !document.querySelector('#popover .title-in')]`);
    expect(pd[0] === 'Pictures and details' && pd[1] === 2 && pd[2] && pd[3], `a photos day's form: ${JSON.stringify(pd)}`);
    await b.key('Escape');
    await b.click('#lanes [data-ev="d17"] .shape');

    // Delete in the sheet removes the open day, even when something else was right-clicked on the timeline.
    await b.ev(`document.querySelector('#lanes [data-ev="e1"] .shape').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 300, clientY: 300 })); 1`);
    await sleep(200);
    await b.key('Escape');
    await b.ev(`document.querySelector('#daySheet .ds-page').focus(); 1`);
    await b.key('Delete');
    await sleep(250);
    expect(await b.ev(`document.querySelector('#daySheet').hidden && !__allmylifeUndo.data().events.some((e) => e.id === 'd17') && __allmylifeUndo.data().events.some((e) => e.id === 'e1')`), 'Delete in the sheet should remove the open day (and only it), and close the sheet');
    await b.key('z', { ctrl: true });
    await sleep(250);
    expect(await b.ev(`__allmylifeUndo.data().events.some((e) => e.id === 'd17')`), 'Undo did not bring the deleted day back');

    // Deleting the only post of a day that holds your own note and people keeps the day.
    await b.click('#lanes [data-ev="d17"] .shape');
    await tap('#daySheet [data-ds-post-del="p1"]');
    await sleep(300);
    const kept17 = await b.ev(`(() => { const ev = __allmylifeUndo.data().events.find((e) => e.id === 'd17'); return [!!ev, ev && !ev.posts, ev && ev.notes, !document.querySelector('#daySheet').hidden, (document.querySelector('#daySheet .ds-empty') || {}).textContent || '']; })()`);
    expect(kept17[0] && kept17[1] && kept17[2] === 'Packed the last box.' && kept17[3] && /Nothing from this day is left/.test(kept17[4]), `a day with your own note should stay when its last post goes: ${JSON.stringify(kept17)}`);
    await b.key('z', { ctrl: true });
    await sleep(300);
    expect(await b.ev(`__allmylifeUndo.data().events.find((e) => e.id === 'd17').posts.length === 1`), 'Undo did not bring back the post of 17 December');

    // Edit post moves a post that lost its last picture to the posts day, and back to the photos layer
    // when it gains one, in the same Undo step; the form and the sheet follow the post.
    const where = `(() => { const d = __allmylifeUndo.data(); const at = d.events.filter((e) => (e.posts || []).some((p) => p.time === '2014-12-13T11:40:00'));
      const ev = at[0]; const p = ev && ev.posts.find((x) => x.time === '2014-12-13T11:40:00');
      return { n: at.length, day: ev && ev.id, layer: ev && ev.layerId, pics: !!(ev && ev.source.pics), post: p && p.id, photos: ((p && p.photos) || []).join(), sheet: !document.querySelector('#daySheet').hidden && !!document.querySelector('#daySheet [data-post="' + (p && p.id) + '"]'),
        form: (document.querySelector('#popover form.details-form h3') || {}).textContent || '' }; })()`;
    await onPhotos(b, 'd13p');
    await sleep(200);
    await tap('#daySheet [data-ds-post-edit="p2"]');
    await b.waitFor(`!!document.querySelector('#popover form.details-form')`, 3000);
    const steps1 = await b.ev('__allmylifeUndo.steps().past');
    for (const id of ['fbsamplea1', 'fbsamplec3']) {
      await b.ev(`document.querySelector('#popover .ph[data-id="${id}"] [data-remove]').click(); 1`);
      await sleep(300);
    }
    let w = await b.ev(where);
    expect(w.n === 1 && w.day === 'd13' && w.layer === 'fbp' && !w.pics && w.photos === '' && w.sheet && w.form === 'Edit post', `a post that lost its last photo should move to 13 December's posts day, with the sheet and form on it: ${JSON.stringify(w)}`);
    await b.key('Escape');
    await sleep(250);
    expect((await b.ev('__allmylifeUndo.steps().past')) === steps1 + 1, 'taking the photos off and moving the post should be one Undo step');
    await b.ev(`document.querySelector('#daySheet .ds-page').focus(); 1`);
    await b.key('z', { ctrl: true });
    await sleep(300);
    w = await b.ev(where);
    expect(w.n === 1 && w.day === 'd13p' && w.photos === 'fbsamplea1,fbsamplec3', `Undo should bring the post back to the photos layer with its photos: ${JSON.stringify(w)}`);
    await b.key('y', { ctrl: true });
    await sleep(300);
    w = await b.ev(where);
    expect(w.day === 'd13', `Redo should move the post again: ${JSON.stringify(w)}`);
    // A photo added to it: back to the day of posts with pictures on the photos layer.
    await b.click('#lanes [data-ev="d13"] .shape');
    await sleep(200);
    await tap(`#daySheet [data-ds-post-edit="${w.post}"]`);
    await b.waitFor(`!!document.querySelector('#popover form.details-form')`, 3000);
    await b.ev(`(async () => {
      const c = document.createElement('canvas'); c.width = 64; c.height = 48; c.getContext('2d').fillRect(0, 0, 64, 48);
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.8));
      const t = new DataTransfer(); t.items.add(new File([blob], 'added.jpg', { type: 'image/jpeg' }));
      const i = document.querySelector('#popover [data-file]'); i.files = t.files; i.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
    await b.waitFor(`(() => { const w = ${where}; return w.pics && w.photos; })()`, 8000).catch(async () => { throw new Error(`a post that gained a photo did not move to the photos layer: ${JSON.stringify(await b.ev(where))}`); });
    w = await b.ev(where);
    expect(w.n === 1 && w.layer === 'fbm' && w.sheet && w.form === 'Edit post', `a post that gained a photo should sit on the photos layer's day, with the sheet and form on it: ${JSON.stringify(w)}`);
    await b.key('Escape');
    await sleep(250);

    // Nothing went wrong on the page.
    const errs = b.errors.filter((e) => !/favicon/i.test(e));
    expect(!errs.length, `the page logged errors: ${errs.slice(0, 3).join(' | ')}`);
  } finally {
    await b.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

// Videos on an ordinary memory (2.4.0): the Edit form takes one next to photos, it is saved, the
// timeline shows its still as the thumbnail, the card lists and plays it, and removing it leaves no
// empty "videos" behind.
async function memoryVideos() {
  const browser = require('./browser.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-memvideo-'));
  seed(dir);
  const b = await browser.open({ dataDir: dir, width: 1440, height: 900 });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const saved = () => require('./pics-view.cjs').oldShape(JSON.parse(fs.readFileSync(path.join(dir, 'allmylife.json'), 'utf8')), dir).events.find((e) => e.id === 'e1');
  const waitSaved = async (test, what) => {
    for (let t = 0; t < 80; t++) {
      try {
        if (test(saved())) return;
      } catch {}
      await sleep(100);
    }
    throw new Error(`${what}: ${JSON.stringify(saved())}`);
  };
  try {
    await b.waitFor(`document.querySelector('#lanes [data-ev="e1"]')`, 8000);
    const openForm = async () => {
      await b.click('#lanes [data-ev="e1"] .shape');
      await b.waitFor(`!!document.querySelector('#popover .ev-card [data-edit]')`, 3000);
      await b.click('#popover .ev-card [data-edit]');
      await b.waitFor(`!!document.querySelector('#popover form.ev-form:not(.details-form)')`, 3000);
    };
    await openForm();
    const f = await b.ev(`(() => { const i = document.querySelector('#popover [data-file]'); const a = document.querySelector('#popover [data-add]'); return { label: i.closest('.field').querySelector('span').textContent, accept: i.accept, add: a && a.getAttribute('aria-label') }; })()`);
    expect(f.label === 'Photos and videos' && /video\/mp4/.test(f.accept) && /\.webm/.test(f.accept) && f.add === 'Add photos or videos', `a memory's form should take photos and videos: ${JSON.stringify(f)}`);
    await b.ev(`(async () => {
      const blob = await (await fetch('photos/fbsamplev1.mp4')).blob();
      const t = new DataTransfer(); t.items.add(new File([blob], 'dance.mp4', { type: 'video/mp4' }));
      const i = document.querySelector('#popover [data-file]'); i.files = t.files; i.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
    await b.waitFor(`!!document.querySelector('#popover .ph.vid') && !document.querySelector('#popover .ph.loading')`, 15000).catch(() => { throw new Error('the video never showed in the memory form'); });
    await waitSaved((e) => e.videos && e.videos.length === 1 && /\.mp4$/.test(e.videos[0].file) && /\.thumb\.jpg$/.test(e.videos[0].poster), 'the video was not saved on the memory');
    const v = saved().videos[0];
    expect(fs.existsSync(path.join(dir, 'photos', v.file)) && fs.existsSync(path.join(dir, 'photos', v.poster)), 'the video or its still is not in the photos folder');
    await b.key('Escape');
    await sleep(300);
    // The timeline thumbnail is the video's still (the memory has no photo).
    expect(await b.ev(`[...document.querySelectorAll('#lanes [data-ev="e1"] image')].some((im) => (im.getAttribute('href') || '').includes(${JSON.stringify(v.poster)}))`), 'the timeline should show the video\'s still as the memory\'s thumbnail');
    // The card: the still fills it with a play button, and isn't listed again under the title.
    await b.click('#lanes [data-ev="e1"] .shape');
    await b.waitFor(`!!document.querySelector('#popover .ev-card')`, 3000);
    const card = await b.ev(`(() => { const p = document.querySelector('#popover'); return { hero: (p.querySelector('.card-media img') || {}).src || '', play: !!p.querySelector('.hero-tools [data-peek-video]'), again: !!p.querySelector('.peek-thumb.peek-vid'), player: !!p.querySelector('.card-body [data-peek-video]') }; })()`);
    expect(card.hero.includes(v.poster) && card.play && !card.again && card.player, `the card should show the video once, with a play button: ${JSON.stringify(card)}`);
    // play() is watched, so the check holds even where this browser can't decode the clip (focus alone isn't enough).
    await b.ev(`(() => { window.__played = []; const play = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { window.__played.push(this.getAttribute('src') || ''); return play.call(this); }; return 1; })()`);
    await b.click('#popover .hero-tools [data-peek-video]');
    await b.waitFor(`(() => { const x = document.querySelector('#lightbox:not([hidden]) #lbVid'); return !!x && (!x.paused || x.currentTime > 0 || window.__played.some((s) => s.includes(${JSON.stringify(v.file)}))); })()`, 4000).catch(() => { throw new Error('the card\'s play button did not start the video'); });
    await b.key('Escape'); // the viewer
    await sleep(200);
    await b.key('Escape');
    await sleep(300);
    // Removing it leaves no empty list behind.
    await openForm();
    await b.click('#popover .ph.vid [data-remove]');
    await waitSaved((e) => !('videos' in e), 'removing the only video should leave no "videos" on the memory');
    await b.key('Escape');
    await sleep(300);
    // Discard while a video is still uploading: the memory stays gone when the upload finishes.
    await b.ev(`(() => { const L = window.LLImport; const p = L.poster; L.poster = async (x) => { await new Promise((r) => setTimeout(r, 1500)); L.poster = p; return p(x); }; return 1; })()`);
    await b.click('#addBtn');
    await b.waitFor(`!!document.querySelector('#popover form.ev-form')`, 4000);
    await b.click('#popover .ev-form [name="title"]');
    await b.type('Late video');
    await b.ev(`(async () => {
      const blob = await (await fetch('photos/fbsamplev1.mp4')).blob();
      const t = new DataTransfer(); t.items.add(new File([blob], 'late.mp4', { type: 'video/mp4' }));
      const i = document.querySelector('#popover [data-file]'); i.files = t.files; i.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
    await b.waitFor(`!!document.querySelector('#popover .ph.loading')`, 3000).catch(() => { throw new Error('the slow video upload never started'); });
    await b.click('#popover .ev-form [data-del]');
    await sleep(3500);
    const late = await b.ev(`__allmylifeUndo.data().events.filter((e) => e.title === 'Late video').length`);
    const lateSaved = require('./pics-view.cjs').oldShape(JSON.parse(fs.readFileSync(path.join(dir, 'allmylife.json'), 'utf8')), dir).events.filter((e) => e.title === 'Late video').length;
    expect(!late && !lateSaved, `a memory discarded during a video upload came back when the upload finished (${late} in the app, ${lateSaved} saved)`);
    const errs = b.errors.filter((e) => !/favicon/i.test(e));
    expect(!errs.length, `the page logged errors: ${errs.slice(0, 3).join(' | ')}`);
  } finally {
    await b.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

async function check() {
  logos();
  await sheet();
  await memoryVideos();
}

module.exports = { check, seed };
if (require.main === module) {
  check().then(() => console.log('  ✓ day sheet and platform logos'), (e) => {
    console.error(`  ✗ ${e.message}`);
    process.exit(1);
  });
}
