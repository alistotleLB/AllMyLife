/*
 * The Facebook backup reader (public/fbimport.js, window.LLFacebook), checked in headless Edge
 * against the made-up backup in tests/fixtures (written by tools/make-fb-fixture.cjs).
 *   node tests/import-reader.cjs
 * Nothing opens on screen, and no real backup is ever read.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const HTML = path.join(__dirname, 'fixtures', 'facebook-html');
const JSON_DIR = path.join(__dirname, 'fixtures', 'facebook-json');
const EXPECTED = path.join(__dirname, 'fixtures', 'facebook-expected.json');
const HOME = 'your_activity_across_facebook/';
const POSTS_PAGE = `${HOME}posts/your_posts__check_ins__photos_and_videos_1.html`;
const OWNER = 'Maya Okafor';

function expect(cond, msg) {
  if (!cond) throw new Error(msg);
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// Every file under a folder: { 'path/with/slashes': Buffer }.
function filesUnder(dir, base = dir, out = {}) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) filesUnder(full, base, out);
    else out[path.relative(base, full).split(path.sep).join('/')] = fs.readFileSync(full);
  }
  return out;
}
const isPage = (p) => /\.(html|json)$/.test(p);

// ───────────────────────────────────────────── other versions of the fixture's pages
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const PRINTED = /(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d\d), (\d{4}) (\d{1,2}):(\d\d):(\d\d)(am|pm)/g;
const two = (n) => String(n).padStart(2, '0');
// Every printed date on a page, written another way.
function redate(html, write) {
  return html.replace(PRINTED, (all, mon, d, y, h, mi, s, ap) => {
    const hour = (+h % 12) + (ap === 'pm' ? 12 : 0);
    return write({ y: +y, mo: MONTHS.indexOf(mon) + 1, d: +d, h: hour, mi, s });
  });
}
const monthName = (locale, mo) => new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2021, mo - 1, 15)));
const FRENCH = (t) => `${t.d} ${monthName('fr', t.mo)} ${t.y} à ${two(t.h)}:${t.mi}:${t.s}`; // 2 mars 2019 à 21:05:30
const GERMAN = (t) => `${two(t.d)}. ${monthName('de', t.mo)} ${t.y} um ${two(t.h)}:${t.mi}:${t.s}`; // 02. März 2019 um 21:05:30
const NUMBERS = (t) => `${two(t.d)}/${two(t.mo)}/${t.y} ${two(t.h)}:${t.mi}:${t.s}`; // 02/03/2019 21:05:30
const stripped = (html) => html.replace(/\s(?:class|role)="[^"]*"/g, '');
// The fixture's titles in another language (still starting with the owner's name).
const OTHER_TITLES = {
  'shared a link.': 'a partagé un lien.',
  'added a new photo.': 'a ajouté une photo.',
  'shared a post.': 'a partagé une publication.',
  'was at Tarkwa Bay.': 'était à Tarkwa Bay.',
  'posted something via QuizApp.': 'a publié quelque chose via QuizApp.',
  'recommends Balogun Bakery.': 'recommande Balogun Bakery.',
  'wrote on Tunde Bello&#039;s profile.': 'a écrit sur le profil de Tunde Bello.',
  "wrote on Tunde Bello's profile.": 'a écrit sur le profil de Tunde Bello.',
};
function retitled(html) {
  let out = html;
  for (const [en, other] of Object.entries(OTHER_TITLES)) out = out.split(`${OWNER} ${en}`).join(`${OWNER} ${other}`);
  return out;
}

// ───────────────────────────────────────────── a page of layouts the fixture does not have
// Hand-written in the export's markup: a tag line, two pictures in one block, an edited stamp, a
// wrapped link, an event, a shortened link in the words, a picture posted twice, and more.
const SRC = (n) => `${HOME}posts/media/your_posts/600000${n}_1015000000000030${n}.jpg`;
const foot = (when, href = 'https://www.facebook.com/dyi/l/?l=x&amp;s=518') => `<div class="_3-94 _a6-o"><a href="${href}"><div class="_a72d">${when}</div></a></div>`;
const item = (title, sections, when, href) => `<div class="_3-95 _a6-g">${title ? `<div class="_2ph_ _a6-h _a6-i">${OWNER} ${title}</div>` : ''}<div class="_2ph_ _a6-p"><div>${sections.join('')}</div></div>${foot(when, href)}</div>`;
const attach = (...blocks) => `<div class="_2pin"><div>${blocks.join('')}</div></div>`;
const text = (...divs) => `<div class="_2pin">${divs.map((d) => `<div>${d}</div>`).join('')}<div></div></div>`;
const deep = (inner) => `<div><div><div><div>${inner}</div></div></div></div>`;
const entry = item; // check() has its own `item` (a media item by id)
const cell = (n, album, caption) => `<a href="${SRC(n)}"><img src="${SRC(n)}" /></a><div>${album}</div><div class="_3-95">${caption}</div>`;
const EXTRA_PAGE = `<html><head><title>Your posts</title></head><body><div><div role="main">${[
  item('', [
    '<div><div class="_a701">You tagged Tunde Bello and Ifeoma Chukwu</div></div>',
    attach(`<div><div class="_a7nf"><div class="_a7ng"><div>${cell(1, 'Timeline photos', 'First of two.')}${cell(2, 'Timeline photos', '')}</div></div></div></div>`),
    text('Two from the picnic.', 'Updated Jun 02, 2019 8:00:00am'),
  ], 'Jun 01, 2019 5:00:00pm'),
  item('', [
    attach(deep('<div><a href="https://l.facebook.com/l.php?u=https%3A%2F%2Fnews.example.org%2Fstory%3Fid%3D7%26fbclid%3DAbCdEf&amp;h=AT0x">A story worth reading</a></div>')),
    text('Read this one.'),
  ], 'Jun 03, 2019 9:00:00am'),
  item('', [attach(deep('<div></div><div>From Sep 5, 2019, 8:00 PM to Sep 5, 2019, 11:00 PM</div><div>Place: <a href="https://www.facebook.com/pages/Freedom-Park/100000000000002">Freedom Park</a> (6.4490, 3.3960)</div>')), text('')], 'Jun 04, 2019 9:00:00am'),
  item('', [text('The timetable is here: <a href="https://transit.example.org/lagos/ferries/2019/summer">transit.example.org/lagos/fer…</a><br />and <a href="https://example.org/notes">my notes</a>.')], 'Jun 05, 2019 9:00:00am'),
  item('', [attach(`<div><div class="_a7nf"><div class="_a7ng"><div>${cell(1, 'Timeline photos', '')}</div></div></div></div>`), text('Posting this one again.')], 'Jun 06, 2019 9:00:00am'),
  item('', [text('https://example.org/one https://example.org/two')], 'Jun 07, 2019 9:00:00am'),
  item('posted something via Facebook for Android.', [text('Sent from the bus.')], 'Jun 08, 2019 9:00:00am'),
  item('', [attach(deep('<div><a href="https://apps.facebook.com/farmgame/gift?x=1">https://apps.facebook.com/farmgame/gift?x=1</a></div>')), text('')], 'Jun 09, 2019 9:00:00am'),
  item('shared a memory.', [attach(`<div><div class="_a7nf"><div class="_a7ng"><div>${cell(3, '', '')}</div></div></div></div>`), text('Three years ago today.')], 'Jun 10, 2019 9:00:00am'),
  item('shared a post.', [attach(deep('<div></div>')), text('')], 'Jun 11, 2019 9:00:00am'),
  item('', ['<div><div class="_a701">You tagged Ifeoma Chukwu</div></div>', text('')], 'Jun 12, 2019 9:00:00am'),
  item('posted something via Facebook for Android.', [attach(deep('<div></div>')), text('Back online.')], 'Jun 13, 2019 9:00:00am', 'https://facebook.example.com/dyi/l/?l=x'),
  item('started a new job.', [attach(deep('<div></div>')), text('')], 'Jun 14, 2019 9:00:00am', 'javascript:alert(1)'),
].join('\n')}</div></div></body></html>`;
// Stickers, as the December 2026 downloads write them: a post of its own, titled "shared a post.".
const sticker = (n) => { const f = `${HOME}posts/media/stickers_used/52950937171${n}.webp`; return attach(deep(`<div><a target="_blank" href="${f}"><img src="${f}" /></a><div></div></div>`)); };
const STICKER_PAGE = `<html><head><title>Your posts</title></head><body><div><div role="main">${[
  item('shared a post.', [sticker(8973), text('')], 'Jun 01, 2019 9:00:00am'),
  item('shared a post.', [sticker(8973), text('')], 'Jun 02, 2019 9:00:00am'),
  item('shared a post.', [sticker(8974), text('Good night, everyone.')], 'Jun 03, 2019 9:00:00am'),
  item('', [attach(`<div><div class="_a7nf"><div class="_a7ng"><div>${cell(1, 'Timeline photos', '')}</div></div></div></div>`), sticker(8975), text('At the lagoon.')], 'Jun 04, 2019 9:00:00am'),
].join('\n')}</div></div></body></html>`;

// ───────────────────────────────────────────── the page side
// Installed once: keeps the fixture's files as Blobs and builds a plain Source (spec 2.1) from them.
const PAGE_SIDE = `(() => {
  const sets = {};
  const blobOf = (b64) => { const bin = atob(b64); const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); return new Blob([bytes]); };
  window.__fb = {
    load(name, files) { sets[name] = new Map(Object.entries(files).map(([p, b64]) => [p, blobOf(b64)])); return sets[name].size; },
    // o: { set, prefix, cut, parts, pages: { path: replacement text }, drop: regex source, opts }
    source(o) {
      const map = new Map();
      for (const [p, blob] of sets[o.set || 'html']) {
        if (o.drop && new RegExp(o.drop).test(p)) continue;
        if (o.cut && !p.startsWith(o.cut)) continue;
        const inside = p.slice((o.cut || '').length);
        // "parts": a backup downloaded in two parts, pages in one folder and media in the other.
        const prefix = o.parts ? (/\\/media\\//.test(p) ? 'facebook-part-2/' : 'facebook-part-1/') : o.prefix || '';
        // "rename": [[from, to]], parts of a path written another way (a folder with an accented name).
        const listed = (o.rename || []).reduce((x, [from, to]) => x.split(from).join(to), prefix + inside);
        map.set(listed, o.pages && o.pages[p] != null ? new Blob([o.pages[p]]) : blob);
      }
      return {
        name: 'fixture',
        list: async () => [...map].map(([path, b]) => ({ path, size: b.size })),
        file: async (p) => map.get(p) || null,
        text: async (p) => { const b = map.get(p); if (!b) throw new Error('that file is gone'); return b.text(); },
      };
    },
    async read(o) {
      const source = this.source(o);
      const progress = [];
      const result = await LLFacebook.read(source, { ...(o.opts || {}), onProgress: (x) => progress.push([x.done, x.total]) });
      // Every file a record points at must be there, with the size the record gives.
      const lost = [];
      for (const m of result.media) if (m.path) { const f = await source.file(m.path); if (!f || f.size !== m.size) lost.push(m.key); }
      return { result, progress, lost };
    },
  };
  return true;
})()`;

async function check() {
  const browser = require('./browser.cjs');
  expect(fs.existsSync(HTML) && fs.existsSync(JSON_DIR) && fs.existsSync(EXPECTED), 'the Facebook fixture is missing: run node tools/make-fb-fixture.cjs');
  const E = JSON.parse(fs.readFileSync(EXPECTED, 'utf8')).reader;
  const html = filesUnder(HTML);
  const json = filesUnder(JSON_DIR);
  const pageText = (p) => html[p].toString('utf8');
  const htmlPages = Object.keys(html).filter(isPage);
  const allPages = (change) => Object.fromEntries(htmlPages.map((p) => [p, change(pageText(p))]));
  const b64 = (files) => Object.fromEntries(Object.entries(files).map(([p, buf]) => [p, buf.toString('base64')]));

  const b = await browser.open({});
  try {
    // The app page loads the reader once index.html names it; until then the test adds it.
    if (!(await b.ev('!!window.LLFacebook'))) {
      await b.ev(`new Promise((done, fail) => { const s = document.createElement('script'); s.src = 'fbimport.js'; s.onload = () => done(true); s.onerror = () => fail(new Error('fbimport.js did not load')); document.head.appendChild(s); })`);
    }
    expect(await b.ev('!!(window.LLFacebook && LLFacebook.read && LLFacebook.parseDate && LLFacebook.categorize)'), 'window.LLFacebook is missing or incomplete');
    await b.ev(PAGE_SIDE);
    await b.ev(`__fb.load('html', ${JSON.stringify(b64(html))})`);
    // The JSON backup: its own pages, plus the HTML fixture's media files.
    const media = Object.fromEntries(Object.entries(html).filter(([p]) => !isPage(p)));
    await b.ev(`__fb.load('json', ${JSON.stringify(b64({ ...json, ...media }))})`);
    const read = (o = {}) => b.ev(`__fb.read(${JSON.stringify(o)})`);
    const warned = (r, code) => (r.report.warnings.find((w) => w.code === code) || { n: 0 }).n;
    const cats = (r) => {
      const n = {};
      for (const p of r.posts) n[p.cat] = (n[p.cat] || 0) + 1;
      return n;
    };

    // ── the categories a screen lists
    const list = await b.ev('LLFacebook.CATEGORIES');
    expect(list.map((c) => c.key).join() === 'photos,status,link,reshare,sticker,checkin,app,review,wall', `the categories are ${list.map((c) => c.key).join()}`);
    expect(list.filter((c) => c.default).map((c) => c.key).join() === 'photos,status,link' && list.every((c) => c.label && c.hint), 'the categories’ defaults, labels or hints are wrong');

    // ── 1. the HTML backup
    const first = await read();
    const r = first.result;
    expect(r.ok === true && r.problem === '' && r.format === 'html', `the HTML backup was not read: ${r.problem}`);
    expect(r.posts.length === E.posts && r.report.merged === E.merged, `expected ${E.posts} posts with ${E.merged} merged, got ${r.posts.length} and ${r.report.merged}`);
    expect(same(cats(r), E.byCategory) || Object.keys(E.byCategory).every((k) => cats(r)[k] === E.byCategory[k]), `posts per category: ${JSON.stringify(cats(r))}`);
    const real = r.posts.filter((p) => p.cat !== 'empty');
    const perDay = {};
    for (const p of real) perDay[p.day] = (perDay[p.day] || 0) + 1;
    expect(real.length === E.importable && same(perDay, E.postsPerDay) && perDay['2019-03-02'] === 3, `posts per day: ${JSON.stringify(perDay)}`);
    E.postList.forEach((want, i) => {
      const got = r.posts[i];
      for (const k of ['time', 'day', 'cat', 'title', 'text']) expect(got[k] === want[k], `post ${want.n}: ${k} is ${JSON.stringify(got[k])}, expected ${JSON.stringify(want[k])}`);
      expect(same(got.media, want.media), `post ${want.n}: its media is ${got.media.join()}, expected ${want.media.join()}`);
      expect(/^fbp-[0-9a-z]+-\d{1,3}$/.test(got.key), `post ${want.n} has the key ${got.key}`);
    });
    const post = (n) => r.posts[E.postList.findIndex((p) => p.n === n)];
    expect(r.posts.filter((p) => p.time === '2019-03-10T18:20:00').length === 1 && post(4).media.length === 2, 'the twin of 10 March was not merged into one post with both photos');
    expect(post(17).text.split('\n').length === 4 && /é.*è.*û/.test(post(17).text) && /[\u0600-\u06ff]/.test(post(17).text), 'the accents, Arabic or line breaks of post 17 were lost');
    expect(post(13).text === '<img src=x onerror="window.__xss=1">' && post(13).links.length === 0 && post(13).item === '', `post 13 was not kept as plain text without its unsafe link: ${JSON.stringify(post(13))}`);
    expect((await b.ev('typeof window.__xss')) === 'undefined', 'markup from the backup ran');
    expect(post(18).media.length === 0 && post(18).cat === 'photos' && r.report.notInBackup === E.notInBackup, 'the video that is only a web address was not counted and left out');
    expect(same(post(2).links, [{ url: 'https://recipes.example.org/party-jollof-for-twelve', label: '' }]) && post(14).links.length === 1, `the links: ${JSON.stringify(post(2).links)}`);
    expect(same(post(7).place, { name: 'Tarkwa Bay', address: 'Tarkwa Bay Beach, Lagos', lat: 6.4012, lon: 3.3946 }), `the place: ${JSON.stringify(post(7).place)}`);
    expect(post(8).item === 'Which Lagos street food are you?', `the named item: ${post(8).item}`);
    expect(post(9).by === 'title' && post(6).by === 'title' && post(1).by === 'layout' && post(3).by === 'layout', 'how a category was decided (title or layout) is wrong');
    expect(post(3).key.endsWith('-330') && post(1).key !== post(13).key, `the key of post 3 is ${post(3).key}`); // (5 % 15) * 60 + 30
    expect(new Set(r.posts.map((p) => p.key)).size === r.posts.length, 'two posts share a key');
    // Each post's date links to the post on Facebook; that address is kept as the post's page.
    expect(r.posts.every((p) => /^https:\/\/www\.facebook\.com\/dyi\/l\/\?l=[a-z0-9]+&s=518$/.test(p.url)), `a post lost its link to Facebook: ${JSON.stringify(r.posts.filter((p) => !/^https:\/\/www\.facebook\.com\/dyi\//.test(p.url)).map((p) => p.url))}`);    expect(same(r.posts.map((p) => p.time), r.posts.map((p) => p.time).sort()) && same(r.media.map((m) => m.time), r.media.map((m) => m.time).sort()), 'posts or media are not in time order');

    expect(r.media.length === E.media && r.media.filter((m) => m.type === 'photo').length === E.photos && r.media.filter((m) => m.type === 'video').length === E.videos, `expected ${E.media} media items, got ${r.media.length}`);
    for (const want of E.mediaList) {
      const got = r.media.find((m) => m.key === want.key);
      expect(got, `${want.id} is missing from the media`);
      expect(got.type === want.type && got.day === want.day && got.time.startsWith(want.day), `${want.id}: ${got.type} on ${got.day}, expected ${want.type} on ${want.day}`);
      expect(!!got.path === want.inBackup && (got.size > 0) === want.inBackup, `${want.id}: its file is ${got.path ? 'found' : 'not found'}`);
      expect(!!got.postKey === want.inPost && (!got.postKey || r.posts.some((p) => p.key === got.postKey && p.media.includes(got.key))), `${want.id}: its post is wrong`);
      expect(got.story === E.stories.includes(want.key), `${want.id}: story is ${got.story}`);
    }
    const item = (id) => r.media.find((m) => m.key === E.mediaList.find((x) => x.id === id).key);
    expect(r.report.missingFiles === E.missingFiles && item('P4').path === '' && !first.lost.length, `missing files: ${r.report.missingFiles}; lost: ${first.lost.join()}`);
    expect(item('P6').taken === '2019-02-27T17:42:10' && item('P6').day === '2019-03-03' && item('P1').taken === null, `P6 was taken ${item('P6').taken} and is on ${item('P6').day}`);
    expect(item('P1').caption === '' && item('P3').caption === 'The ones that made it.' && item('P6').caption === 'Breakfast on the jetty.' && item('V1').caption === '', 'a caption that repeats its post was kept, or another was lost');
    expect(item('P1').album.kind === 'named' && item('P1').album.name === 'Lagos weekend' && item('P3').album.kind === 'mobile' && item('P5').album.kind === 'none' && item('P5').album.key === '' && item('V1').album.kind === 'none', 'the albums of the media are wrong');
    expect(same(r.albums.map((a) => ({ name: a.name, kind: a.kind, count: a.count, description: a.description })), E.albums) && r.albums.every((a) => /^a[0-9a-z]+$/.test(a.key) && a.key === r.media.find((m) => m.album.name === a.name).album.key), `the albums: ${JSON.stringify(r.albums)}`);
    expect(r.report.zone === E.zone && r.report.undated === 0 && r.report.warnings.length === 0, `the report: ${JSON.stringify({ zone: r.report.zone, undated: r.report.undated, warnings: r.report.warnings })}`);
    expect(r.report.pages.length === 6 && r.report.pages.every((p) => p.fastPath && p.entries === p.dated && /^(posts|stories)\//.test(p.path)) && r.report.pages[0].entries === E.entries, `the pages: ${JSON.stringify(r.report.pages)}`);
    expect(same(first.progress[0], [0, 6]) && same(first.progress.pop(), [6, 6]), 'progress was not reported page by page');
    // The pictures are real pictures (the import engine decodes them later).
    const sizes = await b.ev(`(async () => { const s = __fb.source({}); const out = []; for (const f of await s.list()) if (/\\.jpg$|0105$/.test(f.path)) { const i = await createImageBitmap(await s.file(f.path)); out.push(i.width + 'x' + i.height); } return out; })()`);
    expect(sizes.length === 7 && sizes.every((s) => s === '64x48'), `the fixture's pictures do not decode: ${sizes.join()}`);

    // The engine's scan summary of this read, when import.js is loaded, matches the expected file's `scan`
    // (every number both of them hold), so the import test and this one agree on the fixture.
    if (await b.ev('!!(window.LLImport && LLImport.summary)')) {
      const scan = await b.ev(`LLFacebook.read(__fb.source({})).then((x) => LLImport.summary(x))`);
      const differ = [];
      const walk = (want, got, at) => {
        if (want && typeof want === 'object') { for (const k of Object.keys(want)) if (got && typeof got === 'object' && k in got) walk(want[k], got[k], `${at}.${k}`); } else if (want !== got) differ.push(`${at}: expected ${want}, got ${got}`);
      };
      walk(JSON.parse(fs.readFileSync(EXPECTED, 'utf8')).scan, scan, 'scan');
      expect(!differ.length, `facebook-expected.json and the scan summary differ: ${differ.join('; ')}`);
    }

    // ── 4. nothing private, nothing that is not the person's posts
    const leaks = (x) => {
      const all = JSON.stringify(x);
      return ['203.0.113.7', 'Upload IP', OWNER, 'decoy', '10150000000000999', 'Click for video'].filter((s) => all.toLowerCase().includes(s.toLowerCase()));
    };
    expect(!leaks(r).length, `the result holds what it must not: ${leaks(r).join(', ')}`);

    // ── 2. no class names, no roles: the same records, found by layout
    const bare = (await read({ pages: allPages(stripped) })).result;
    expect(bare.ok, `without class names the backup was not read: ${bare.problem}`);
    for (const k of ['posts', 'media', 'albums']) expect(same(bare[k], r[k]), `without class names the ${k} differ: ${JSON.stringify(bare[k].find((x, i) => !same(x, r[k][i])))}`);
    expect(warned(bare, 'fallback-layout') === 6 && bare.report.pages.every((p) => !p.fastPath && p.entries === p.dated) && same(bare.report.pages.map((p) => p.entries), r.report.pages.map((p) => p.entries)), `without class names: ${JSON.stringify(bare.report)}`);
    expect(!leaks(bare).length, `without class names the result holds: ${leaks(bare).join(', ')}`);

    // ── 3. whichever folder was picked
    const unrooted = (x, prefix) => JSON.stringify({ posts: x.posts, media: x.media.map((m) => ({ ...m, path: m.path.replace(prefix, '') })), albums: x.albums });
    const exportRoot = unrooted(r, HOME);
    const parent = await read({ prefix: 'facebook-backup-2020/' });
    const activity = await read({ cut: HOME });
    const parts = await read({ parts: true });
    expect(parent.result.ok && unrooted(parent.result, `facebook-backup-2020/${HOME}`) === exportRoot && !parent.lost.length, 'picking the parent folder gives another result');
    expect(activity.result.ok && unrooted(activity.result, '') === exportRoot && !activity.lost.length, 'picking the activity folder gives another result');
    expect(parts.result.ok && unrooted(parts.result, `facebook-part-2/${HOME}`) === exportRoot && !parts.lost.length, 'a backup in two parts gives another result');

    // ── 5. dates
    const dates = await b.ev(`['Mar 02, 2019 12:00:05am', 'Mar 02, 2019 12:00:05pm', 'Jan 09, 2007 1:02:03am', 'Dec 31, 2019 9:05:30pm', 'Sep 5, 2012, 8:00 PM', 'Feb 30, 2019 1:00:00pm', 'Mar 02, 2019 13:00:00pm', 'Mar 02, 2019', 'hello', ''].map((t) => { const d = LLFacebook.parseDate(t); return d ? d.time : null; })`);
    expect(same(dates, ['2019-03-02T00:00:05', '2019-03-02T12:00:05', '2007-01-09T01:02:03', '2019-12-31T21:05:30', '2012-09-05T20:00:00', null, null, null, null, null]), `parseDate gave ${JSON.stringify(dates)}`);
    expect(same(await b.ev(`LLFacebook.parseDate('Mar 02, 2019 9:05:30pm')`), { time: '2019-03-02T21:05:30', day: '2019-03-02' }), 'parseDate does not give { time, day }');
    for (const [language, write] of [['French', FRENCH], ['German', GERMAN]]) {
      const other = (await read({ pages: allPages((t) => redate(t, write)) })).result;
      expect(other.ok, `${language} dates were not read: ${other.problem}`);
      expect(same(other.posts, r.posts) && same(other.media, r.media), `${language} dates give other posts or media`);
      expect(warned(other, 'locale-dates') === 6 && !warned(other, 'fallback-layout'), `${language} dates: ${JSON.stringify(other.report.warnings)}`);
    }
    const french = (await read({ pages: allPages((t) => stripped(redate(t, FRENCH))) })).result;
    expect(french.ok && same(french.posts, r.posts) && same(french.media, r.media), `French dates without class names were not read: ${french.problem}`);
    const numbers = (await read({ pages: { [POSTS_PAGE]: redate(pageText(POSTS_PAGE), NUMBERS) } })).result;
    expect(numbers.ok && same(numbers.posts, r.posts), `all-number dates were not read: ${numbers.problem}`);
    const undated = (await read({ pages: { [POSTS_PAGE]: pageText(POSTS_PAGE).replace(PRINTED, 'a while ago') } })).result;
    expect(undated.ok === false && undated.problem === 'dates' && !undated.posts.length && !undated.media.length && undated.report.pages[0].dated === 0, `a page with unreadable dates gave ${JSON.stringify({ ok: undated.ok, problem: undated.problem })}`);

    // ── 6. titles in another language: layout still sorts every post
    const foreign = (await read({ pages: { [POSTS_PAGE]: retitled(pageText(POSTS_PAGE)) } })).result;
    const known = list.map((c) => c.key).concat('empty');
    expect(foreign.ok && warned(foreign, 'titles-not-english') > 0 && !warned(r, 'titles-not-english'), `titles in another language: ${JSON.stringify(foreign.report.warnings)}`);
    expect(foreign.posts.every((p) => known.includes(p.cat) && p.by === 'layout') && cats(foreign).photos === E.byCategory.photos, `titles in another language: ${JSON.stringify(cats(foreign))}`);
    const fcat = (n) => foreign.posts[E.postList.findIndex((p) => p.n === n)].cat;
    expect(same([2, 6, 7, 8, 9, 10, 14].map(fcat), ['link', 'reshare', 'checkin', 'app', 'empty', 'status', 'link']), `titles in another language sorted as ${[2, 6, 7, 8, 9, 10, 14].map(fcat).join()}`);
    expect(!leaks(foreign).length && foreign.posts.some((p) => p.title === 'a partagé un lien.'), 'the owner’s name was not cut from titles in another language');

    // ── 7. the JSON backup
    const j = await read({ set: 'json', opts: { timeZone: 'UTC' } });
    const jr = j.result;
    expect(jr.ok && jr.format === 'json' && warned(jr, 'json-unverified') === 6, `the JSON backup was not read: ${jr.problem} ${JSON.stringify(jr.report.warnings)}`);
    expect(jr.posts.length === r.posts.length && jr.report.merged === E.merged && jr.report.missingFiles === E.missingFiles && jr.report.notInBackup === E.notInBackup && !j.lost.length, `the JSON backup gave ${jr.posts.length} posts`);
    jr.posts.forEach((got, i) => {
      for (const k of ['day', 'time', 'cat', 'title', 'text', 'key', 'item']) expect(got[k] === r.posts[i][k], `JSON post ${E.postList[i].n}: ${k} is ${JSON.stringify(got[k])}, in HTML ${JSON.stringify(r.posts[i][k])}`);
      for (const k of ['media', 'links', 'place']) expect(same(got[k], r.posts[i][k]), `JSON post ${E.postList[i].n}: ${k} is ${JSON.stringify(got[k])}, in HTML ${JSON.stringify(r.posts[i][k])}`);
    });
    expect(same(jr.media, r.media) && same(jr.albums, r.albums), `the JSON backup gives other media or albums: ${JSON.stringify(jr.media.find((m, i) => !same(m, r.media[i])))}`);
    expect(!leaks(jr).length && !/Ã|Â|Ø/.test(JSON.stringify(jr.posts)), `the JSON result holds what it must not: ${leaks(jr).join(', ')}`);
    // Another time zone moves the clock, and the day when it crosses midnight, but never the key.
    const far = (await read({ set: 'json', opts: { timeZone: 'Pacific/Kiritimati' } })).result; // UTC+14
    const moved = far.posts.find((p) => p.key === post(3).key);
    expect(far.ok && moved && moved.time === '2019-03-03T11:05:30' && moved.day === '2019-03-03' && same(far.posts.map((p) => p.key).sort(), r.posts.map((p) => p.key).sort()), 'a JSON backup read in another time zone gives other keys or the wrong day');

    // ── 8. not a backup, broken pages, a cancelled read
    const none = (await read({ drop: 'posts/your_posts' })).result;
    expect(none.ok === false && none.problem === 'no-backup' && !none.posts.length && !none.media.length, `a folder with no posts page gave ${JSON.stringify({ ok: none.ok, problem: none.problem })}`);
    const empty = (await read({ drop: '.' })).result;
    expect(empty.ok === false && empty.problem === 'no-backup', 'an empty folder was not refused');
    const brokenJson = (await read({ set: 'json', pages: { [POSTS_PAGE.replace('.html', '.json')]: '[{ "timestamp": 15515' } })).result;
    expect(brokenJson.ok === false && brokenJson.problem === 'unreadable', `broken JSON gave ${brokenJson.problem}`);
    const noLayout = (await read({ pages: { [POSTS_PAGE]: `<html><body><p>${'Words with no entries around them. '.repeat(60)}</p></body></html>` } })).result;
    expect(noLayout.ok === false && noLayout.problem === 'unreadable', `a page with no entries to find gave ${noLayout.problem}`);
    const emptyAlbum = (await read({ pages: { [`${HOME}posts/album/1.html`]: stripped(pageText(`${HOME}posts/album/1.html`)).replace(/<div><div><a href[\s\S]*(?=<\/div><\/div><\/div><\/div><\/div><\/div><\/body>)/, '') } })).result;
    expect(emptyAlbum.ok && emptyAlbum.posts.length === r.posts.length && emptyAlbum.report.pages.find((p) => p.path === 'posts/album/1.html').entries === 0, `an album with no photos stopped the read: ${emptyAlbum.problem}`);
    const cancelled = await b.ev(`(async () => { const c = new AbortController(); c.abort(); try { await LLFacebook.read(__fb.source({}), { signal: c.signal }); return 'read anyway'; } catch (e) { return e.name + ':' + e.aborted; } })()`);
    expect(cancelled === 'AbortError:true', `a cancelled read gave ${cancelled}`);
    const thrown = await b.ev(`LLFacebook.read({ name: 'bad', list: async () => { throw new Error('no'); } }).then((x) => x.ok + ':' + x.problem)`);
    expect(thrown === 'false:unreadable', `a source that fails gave ${thrown}`);

    // ── layouts the fixture does not have
    const x = (await read({ pages: { [POSTS_PAGE]: EXTRA_PAGE } })).result;
    expect(x.ok && x.posts.length === 13, `the page of other layouts was not read: ${x.problem} ${x.posts.length}`);
    const [tagged, wrapped, event, inText, again, bareLinks, viaFacebook, appLink, memory, shareOnly, tagOnly, phoneStatus, lifeEvent] = x.posts;
    expect(tagged.url === 'https://www.facebook.com/dyi/l/?l=x&s=518' && phoneStatus.url === '' && lifeEvent.url === '', `a date's link should be kept only when it goes to facebook.com: ${JSON.stringify([tagged.url, phoneStatus.url, lifeEvent.url])}`);
    expect(tagged.with === 'You tagged Tunde Bello and Ifeoma Chukwu' && tagged.text === 'Two from the picnic.' && tagged.edited === '2019-06-02T08:00:00' && same(tagged.media, ['fbm-10150000000000301', 'fbm-10150000000000302']) && tagged.cat === 'photos', `a tagged post with two pictures and an edit: ${JSON.stringify(tagged)}`);
    const two1 = x.media.find((m) => m.key === 'fbm-10150000000000301');
    expect(two1.caption === 'First of two.' && two1.album.kind === 'timeline' && two1.postKey === tagged.key && two1.path === '' && x.media.find((m) => m.key === 'fbm-10150000000000302').caption === '', `two pictures in one block: ${JSON.stringify(two1)}`);
    expect(same(wrapped.links, [{ url: 'https://news.example.org/story?id=7', label: 'A story worth reading' }]) && wrapped.cat === 'link', `a wrapped link: ${JSON.stringify(wrapped.links)}`);
    expect(same(event.event, { start: '2019-09-05T20:00:00' }) && event.place === null && event.cat === 'reshare' && event.by === 'layout', `an event: ${JSON.stringify(event)}`);
    expect(inText.text === 'The timetable is here: https://transit.example.org/lagos/ferries/2019/summer\nand my notes.' && inText.cat === 'status' && !inText.links.length, `links inside the words: ${JSON.stringify(inText.text)}`);
    expect(again.cat === 'reshare' && again.by === 'layout' && two1.day === '2019-06-01', `a picture posted again: ${again.cat}`);
    expect(tagOnly.with === 'You tagged Ifeoma Chukwu' && tagOnly.text === '' && tagOnly.cat === 'empty', `a tag line with no words: ${JSON.stringify(tagOnly)}`);
    // A title that says nothing, over an empty slot, is a status; a title over an empty slot with no words is nothing.
    expect(phoneStatus.cat === 'status' && lifeEvent.cat === 'empty', `titles over an empty slot sorted as ${phoneStatus.cat} and ${lifeEvent.cat}`);
    expect(bareLinks.cat === 'link' && viaFacebook.cat === 'status' && viaFacebook.title === 'posted something via Facebook for Android.' && appLink.cat === 'app' && memory.cat === 'reshare' && memory.by === 'title' && shareOnly.cat === 'empty', `other layouts sorted as ${x.posts.map((p) => p.cat).join()}`);

    // ── stickers (2.8.2): a kind of their own, off by default, and never loose photos
    const sk = (await read({ pages: { [POSTS_PAGE]: STICKER_PAGE } })).result;
    const stuck = sk.media.filter((m) => m.sticker);
    expect(sk.ok && sk.posts.map((p) => p.cat).join() === 'sticker,sticker,status,photos' && stuck.length === 3 && stuck.every((m) => m.postOnly), `stickers sorted as ${sk.posts.map((p) => p.cat).join()}, ${stuck.length} of them marked`);
    const chosen = (opts) => b.ev(`(() => { const f = LLImport.filter(${JSON.stringify(sk)}, LLImport.options(${JSON.stringify(opts)})); return { posts: f.posts.map((p) => p.cat + ':' + p.media.length).join(), loose: f.media.filter((m) => m.sticker).length }; })()`);
    const off = await chosen({});
    const on = await chosen({ categories: ['photos', 'status', 'link', 'sticker'] });
    const only = await chosen({ categories: ['sticker'] });
    expect(off.posts === 'status:0,photos:1' && on.posts === 'sticker:1,sticker:1,status:1,photos:2' && only.posts === 'sticker:1,sticker:1' && !off.loose && !on.loose && !only.loose, `stickers off, on and alone: ${JSON.stringify([off, on, only])}`);

    // ── cases found in review (each once read wrongly)
    const STORIES = `${HOME}stories/archived_stories.html`;
    const ALBUM0 = `${HOME}posts/album/0.html`;
    // A page cut short, or empty, is unreadable: never half the posts.
    const cutShort = (await read({ pages: { [POSTS_PAGE]: pageText(POSTS_PAGE).slice(0, Math.round(pageText(POSTS_PAGE).length * 0.55)) } })).result;
    const zero = (await read({ pages: { [POSTS_PAGE]: '' } })).result;
    expect(cutShort.problem === 'unreadable' && zero.problem === 'unreadable', `a page cut short gave ${cutShort.problem || 'ok'}, an empty one ${zero.problem || 'ok'}`);
    // A wrapper between [role="main"] and the entries: the entries are still found one by one.
    const wrappedMain = (await read({ pages: allPages((t) => t.replace('role="main">', 'role="main"><div>').replace(/<\/div>(\s*<\/div><\/div><\/div><\/div><\/div><\/div><\/body>)/, '</div></div>$1')) })).result;
    expect(wrappedMain.ok && same(wrappedMain.posts, r.posts) && same(wrappedMain.media, r.media), `a wrapper inside [role="main"] gave ${wrappedMain.problem || `${wrappedMain.posts.length} posts`}`);
    // One undated entry on a small page is left out and counted; it does not refuse the backup.
    const oneUndated = (await read({ pages: { [ALBUM0]: pageText(ALBUM0).replace('Mar 02, 2019 9:05:30pm', 'a while ago') } })).result;
    expect(oneUndated.ok && warned(oneUndated, 'undated-entries') === 1, `one undated entry in an album of two gave ${oneUndated.problem} ${JSON.stringify(oneUndated.report.warnings)}`);
    // All-number dates whose day/month order only another page settles.
    const allNumbers = (await read({ pages: allPages((t) => redate(t, NUMBERS)) })).result;
    expect(allNumbers.ok && same(allNumbers.posts, r.posts) && same(allNumbers.media, r.media), `all-number dates on every page gave ${allNumbers.problem}`);
    // Croatian: an album of October only ("listopada", also a Polish word, for November).
    const hrMonth = (mo) => new Intl.DateTimeFormat('hr', { day: 'numeric', month: 'long', timeZone: 'UTC' }).formatToParts(new Date(Date.UTC(2021, mo - 1, 15))).find((x) => x.type === 'month').value;
    const CROATIAN = (mo) => (t) => `${t.d}. ${hrMonth(mo || t.mo)} ${t.y}. u ${two(t.h)}:${t.mi}:${t.s}`;
    const croatian = (await read({ pages: Object.fromEntries(htmlPages.map((p) => [p, redate(pageText(p), CROATIAN(p === ALBUM0 ? 10 : 0))])) })).result;
    expect(croatian.ok && item('P6') && croatian.media.find((m) => m.key === item('P6').key).taken === '2019-10-27T17:42:10' && same(croatian.posts, r.posts), `Croatian dates: ${croatian.problem} ${JSON.stringify((croatian.media.find((m) => m.key === item('P6').key) || {}).taken)}`);
    // A folder above the backup named like one of its own.
    for (const o of [{ prefix: 'Posts/' }, { prefix: 'Stories/fb/' }, { prefix: 'Messages/', cut: HOME }, { prefix: 'Posts/', cut: HOME }]) {
      const got = await read(o);
      expect(got.result.ok && unrooted(got.result, o.cut ? o.prefix : `${o.prefix}${HOME}`) === exportRoot && !got.lost.length, `a backup inside a folder called “${o.prefix}” gave ${got.result.problem || 'other records'}`);
    }
    // JSON: a file in a folder with an accented name, its address written as Latin-1 mojibake.
    const jsonPages = Object.keys(json).filter(isPage);
    const mojibake = Buffer.from('Été_k3J9aQ', 'utf8').toString('latin1');
    const accented = (await read({ set: 'json', opts: { timeZone: 'UTC' }, rename: [['Lagosweekend_k3J9aQ', 'Été_k3J9aQ']], pages: Object.fromEntries(jsonPages.map((p) => [p, json[p].toString('utf8').split('Lagosweekend_k3J9aQ').join(mojibake)])) })).result;
    const p1 = accented.media.find((m) => m.key === item('P1').key);
    expect(accented.ok && accented.report.missingFiles === E.missingFiles && p1 && p1.path.includes('Été_k3J9aQ'), `a JSON address with an accented folder: ${accented.problem} missing ${accented.report.missingFiles}`);
    // The owner's name and a verb that follows it in other languages.
    const frenchPage = (titles) => `<html><body><div role="main">${titles.map((t, i) => entry(t, [text(`Mot ${i}.`)], `Jul 0${i + 1}, 2019 9:00:00am`)).join('')}</div></body></html>`;
    const fr3 = (await read({ pages: { [POSTS_PAGE]: frenchPage(['a partagé un lien.', 'a ajouté une photo.', 'a mis à jour son statut.']) } })).result;
    const fr1 = (await read({ pages: { [POSTS_PAGE]: frenchPage(['a partagé un lien.']) } })).result;
    expect(same(fr3.posts.map((p) => p.title), ['a partagé un lien.', 'a ajouté une photo.', 'a mis à jour son statut.']) && fr1.posts[0].title === 'a partagé un lien.' && !leaks(fr3).length && !leaks(fr1).length, `French titles: ${JSON.stringify(fr3.posts.map((p) => p.title))} ${JSON.stringify(fr1.posts.map((p) => p.title))}`);
    // A table in a post is never read: not as a tag line, not as a shared item, not as an event.
    const TABLE = '<table><tr><td><div>Taken</div><div><div>Feb 27, 2019 5:42:10pm</div></div></td></tr><tr><td><div>Upload IP address</div><div><div>203.0.113.7</div></div></td></tr></table>';
    const tables = (await read({ pages: { [POSTS_PAGE]: `<html><body><div role="main">${[
      entry('', [`<div>${TABLE}</div>`, text('A table on its own.')], 'Jul 01, 2019 9:00:00am'),
      entry('', [attach(deep(`<div><img src="https://example.org/x.jpg" /></div>${TABLE}`)), text('A table beside a web picture.')], 'Jul 02, 2019 9:00:00am'),
    ].join('')}</div></body></html>` } })).result;
    expect(tables.ok && tables.posts.length === 2 && !leaks(tables).length && tables.posts.every((p) => p.cat === 'status' && !p.with && !p.item && !p.event), `tables in posts: ${JSON.stringify(tables.posts)}`);
    // Without class names: a page with one entry that has no words keeps its picture, and the header is not its body.
    const storiesText = pageText(STORIES);
    const lonePost = (await read({ pages: { [POSTS_PAGE]: stripped(storiesText) } })).result;
    expect(lonePost.ok && lonePost.posts.length === 1 && lonePost.posts[0].cat === 'photos' && lonePost.posts[0].media.length === 1 && !leaks(lonePost).length, `one wordless entry without class names: ${JSON.stringify(lonePost.posts)}`);
    for (const [what, page] of [['without class names', stripped(storiesText)], ['without class names, with line breaks', stripped(storiesText).replace(/></g, '>\n<')]]) {
      const st = (await read({ pages: { [STORIES]: page } })).result;
      expect(st.ok && same(st.media.map((m) => m.story), r.media.map((m) => m.story)), `the stories page ${what}: ${st.problem}`);
    }
    // Many glued addresses then a word: sorted at once (one pattern over it used to take hours).
    const t0 = Date.now();
    const glued = await b.ev(`[LLFacebook.categorize({ text: 'http://a'.repeat(40) + ' x' }).cat, LLFacebook.categorize({ text: 'https://web.archive.org/web/2010/http://example.com/x '.repeat(30) + 'thanks' }).cat, LLFacebook.categorize({ text: 'https://example.org/one https://example.org/two' }).cat]`);
    expect(Date.now() - t0 < 2000 && same(glued, ['status', 'status', 'link']), `glued addresses: ${glued} in ${Date.now() - t0} ms`);

    // A tagged person or page, @[id:type:name], keeps only the name; '\:' in a name is a ':'.
    const mentions = await b.ev(`[LLFacebook.tidy('Lunch with @[100004:2048:Tunde Bello] and @[2001:0:Ndidi\\\\: Books]!'), LLFacebook.tidy('@[55:Ada]'), LLFacebook.tidy('a [link] @[not a tag]')]`);
    expect(same(mentions, ['Lunch with Tunde Bello and Ndidi: Books!', 'Ada', 'a [link] @[not a tag]']), `tagged names: ${JSON.stringify(mentions)}`);

    // ── categorize alone
    const sorted = await b.ev(`[
      { title: 'reviewed Balogun Bakery.', text: 'Lovely bread.' },
      { title: 'added Half of a Yellow Sun to books.' },
      { title: 'marked herself safe during the flood.' },
      { title: 'is in Lagos.', text: 'Home.' },
      { title: 'updated her status.', text: 'Home.', place: { name: 'Lagos' } },
      { text: '', place: { name: 'Lagos' } },
      { title: 'shared a link.' },
      { title: 'shared a memory.' },
      { title: 'shared a video.', links: [{ url: 'https://example.org/v', label: '' }] },
      { title: 'started a new job.', text: 'Wish me luck.', slots: 1 },
      { title: 'updated her status.', text: 'Wish me luck.', slots: 1 },
      { title: 'rated Balogun Bakery.' },
      { title: 'posted something via Farm Game.', text: 'Moo.' },
      { text: 'A day out', media: ['fbm-1'], repeat: true },
      { title: 'Elle a partagé un lien.', text: 'Bonjour', slots: 1 },
      {},
    ].map((p) => LLFacebook.categorize(p)).map((c) => c.cat + '/' + c.by)`);
    expect(same(sorted, ['review/title', 'app/title', 'app/title', 'checkin/title', 'status/layout', 'checkin/layout', 'empty/layout', 'empty/title', 'reshare/title', 'reshare/layout', 'status/layout', 'review/title', 'app/title', 'reshare/layout', 'reshare/layout', 'empty/layout']), `categorize gave ${sorted.join()}`);

    expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ')}`);
  } finally {
    await b.close();
  }
}

module.exports = { check };
if (require.main === module) check().then(() => console.log('ok'), (e) => { console.error(e.message); process.exitCode = 1; });
