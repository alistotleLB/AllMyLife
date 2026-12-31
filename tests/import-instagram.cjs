#!/usr/bin/env node
/*
 * The Instagram import: the reader (public/igimport.js, window.LLInstagram), the engine's Instagram
 * layers (import.js), and the import screen in its Instagram mode (⋯ → Import from social media…, then Instagram), and
 * Facebook and Instagram on shared layers. `--shots <dir>` saves the new screens.
 *
 *   node tests/import-instagram.cjs
 *
 * Headless Edge on a temp data folder (tests/browser.cjs), fed a small made-up Instagram backup written
 * here in the export's own markup (the account "ada.lagos"; pictures drawn in the page). No real
 * memories or backups are touched. Exports check(), which resolves, or throws an Error with a plain-English message.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const VERSION = require('../package.json').version;
function expect(cond, msg) {
  if (!cond) throw new Error(msg);
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ───────────────────────────────────────────── the made-up backup, in the export's markup
const box = (...inner) => `<div class="pam _3-95 _2ph- _a6-g uiBoxWhite noborder">${inner.join('')}</div>`;
const cap = (t) => `<div class="_3-95 _2pim _a6-h _a6-i">${t}</div>`;
const when = (t) => `<div class="_3-94 _a6-o">${t}</div>`;
const table = (...rows) => `<table style="table-layout: fixed;">${rows.map(([l, v]) => `<tr><td colspan="2" class="_2pin _a6_q"><div class="_a6-q">${l}</div><div><div class="_a6-q">${v}</div></div></td></tr>`).join('')}</table>`;
const img = (src) => `<div><a target="_blank" href="${src}"><img src="${src}" class="_a6_o _3-96" /></a><div></div></div>`;
const vid = (src) => `<video src="${src}" controls="1" class="_a6_o _3-96"><a target="_blank" href="${src}"><div>Click for video:</div></a></video>`;
const media = (...parts) => `<div class="_3-95 _a6-p">${parts.join('')}</div>`;
const page = (title, entries) => `<html><head><title>${title}</title></head><body class="_5vb_ _2yq _a7o5"><div class="clearfix _ikh"><div class="_4bl9"><div class="_li"><div><table><tr><td><img src="files/Instagram-Logo.png" height="28" alt="Instagram" /></td></tr></table></div><div class="_a705"><div class="_3-8y _3-95 _a70a"><div class="_a70d"><div class="_a70e">${title}</div></div></div><div class="_a706" role="main">${entries.join('')}</div></div></div></div></div></body></html>`;
const DEVICE = ['Device ID', 'android-0a1b2c3d4e5f6789'];
const C = 'your_instagram_activity/content/';
const P1 = 'media/posts/202401/411111111_100000000000001_1000000000000000001_n_17950000000000001.jpg';
const P2 = 'media/posts/202401/411111112_100000000000002_1000000000000000002_n_17950000000000002.webp';
const V1 = 'media/posts/202307/AQOabcVIDEOpost_17950000000000003.mp4';
const GONE = 'media/posts/202303/411111114_100000000000004_1000000000000000004_n_17950000000000004.jpg';
const R1 = 'media/reels/202311/FQIoAkMzLBdAQ164UeuFHxgSZGFzaF9iYXNl_18020000000000005';
const S1 = 'media/stories/202401/422222221_100000000000006_1000000000000000006_n_18030000000000006.jpg';
const S2 = 'media/stories/202401/GBJkYXNoX2Jhc2VsaW5lXzFfdjERAHXoBwA_18030000000000007';
const PR = 'media/profile/201712/24274224_1534724709915716_761658445026820096_n_17910000000000008.jpg';
const PAGES = {
  [`${C}posts_1.html`]: page('Posts', [
    // Printed in Pacific time: 11:30 PM on 31 December is the next morning in Lagos.
    box(cap('First swim of the year at Tarkwa Bay.\nCold but worth it &#064;tunde.bello'), media(img(P1), img(P2), table(DEVICE, ['Latitude', '6.3895'], ['Longitude', '3.4097'], ['Tagged users', 'tunde.bello (Tagged, 0.42, 0.61)'], ['Tagged users', 'ifeoma.c (Tagged, 0.10, 0.20)'])), when('Dec 31, 2023, 11:30 PM')),
    box(media(vid(V1), table(DEVICE, ['Has Camera Metadata', '1'])), when('Jul 4, 2023, 10:05 AM')),
    box(cap('The ferry timetable, at last.'), media(img(GONE)), when('Mar 15, 2023, 2:00 PM')),
    box(when('Feb 1, 2023, 9:00 AM')),
  ]),
  [`${C}reels.html`]: page('Reels', [
    box(cap('Making jollof for twenty'), media(vid(R1), table(['Subtitles', `<a target="_blank" href="${R1}.srt">Subtitles for video</a>`]),
      // The real export nests boxes, with an empty date, inside an "Interest Topics" table.
      table(['Interest Topics', `<div class="pam _3-95 _2ph- _a6-g uiBoxWhite noborder"><div class="_a6-p">Cooking</div>${when('')}</div>`])), when('Nov 24, 2023, 11:03 AM')),
  ]),
  [`${C}stories.html`]: page('Stories', [
    box(cap('Market day'), media(img(S1), table(DEVICE, ['Latitude', '6.4541'], ['Longitude', '3.3947'])), when('Jan 17, 2024, 7:59 AM')),
    box(media(vid(S2)), when('Jan 18, 2024, 4:30 PM')),
    box(media(vid('https://scontent.cdninstagram.com/v/t50/abc.mp4')), when('Jan 20, 2024, 1:00 PM')),
  ]),
  [`${C}profile_photos.html`]: page('Profile photos', [box(media(img(PR)), when('Dec 4, 2017, 9:44 AM'))]),
  // Never read: messages.
  'your_instagram_activity/messages/inbox/kemi_123/message_1.html': page('Kemi', [box(cap('a private message'), media(img('your_instagram_activity/messages/inbox/kemi_123/photos/9_18000000000000999.jpg')), when('Jan 2, 2024, 9:00 AM'))]),
};
// What each file is made of, in the page: a picture drawn on a canvas, or a few bytes.
const FILES = { [P1]: 'photo', [P2]: 'photo', [V1]: 'bytes', [R1]: 'bytes', [`${R1}.srt`]: 'bytes', [S1]: 'photo', [S2]: 'bytes', [PR]: 'photo', 'files/Instagram-Logo.png': 'bytes', 'your_instagram_activity/messages/inbox/kemi_123/photos/9_18000000000000999.jpg': 'photo' };
const ROOT = 'instagram-ada.lagos-2024-01-26-made-up-sample/';

// In the page: the backup as File objects (as the folder picker hands them over), under window.__ig.
const PAGE_SIDE = (pages, files, root) => `(async () => {
  const pages = ${JSON.stringify(pages)};
  const kinds = ${JSON.stringify(files)};
  const photo = (n) => new Promise((res) => { const c = document.createElement('canvas'); c.width = 64; c.height = 48; const g = c.getContext('2d'); g.fillStyle = 'hsl(' + (n * 47) % 360 + ' 60% 50%)'; g.fillRect(0, 0, 64, 48); c.toBlob(res, 'image/jpeg', 0.8); });
  const all = {};
  for (const [p, t] of Object.entries(pages)) all[p] = new Blob([t], { type: 'text/html' });
  let n = 0;
  for (const [p, k] of Object.entries(kinds)) all[p] = k === 'photo' ? await photo(++n) : new Blob(['not really ' + p]);
  const asFiles = (prefix, change) => Object.entries(all).map(([p, b]) => { const f = new File([change && change[p] != null ? change[p] : b], p.split('/').pop()); Object.defineProperty(f, 'webkitRelativePath', { value: prefix + p }); return f; });
  window.__ig = {
    asFiles,
    source: (prefix = ${JSON.stringify(root)}, change) => LLImport.folderSource(asFiles(prefix, change)),
    read: (o = {}) => LLInstagram.read(window.__ig.source(o.prefix, o.change), { timeZone: 'Africa/Lagos', placeName: async (lat, lon) => ({ name: 'Lagos, NG', lat, lon }), ...(o.opts || {}) }),
  };
  return Object.keys(all).length;
})()`;

function seed(dir) {
  fs.writeFileSync(path.join(dir, 'allmylife.json'), JSON.stringify({
    app: 'AllMyLife', version: 3, updatedAt: 'seed',
    settings: { name: 'Sample', birth: '1990-06-01', theme: 'auto', tourDone: true, seenVersion: VERSION },
    layers: [{ id: 'l1', name: 'Events', icon: '⭐', glyph: 'star', color: '#e2a614', kind: 'moment' }, { id: 'lf', name: 'Facebook posts', icon: '💬', glyph: '', color: '#5468c4', kind: 'moment' }],
    events: [
      { id: 'e1', layerId: 'l1', title: 'Seed memory', start: '2019-01-05' },
      // A Facebook day on the same date as an Instagram post: the two never share a memory.
      { id: 'f1', layerId: 'lf', title: 'New year', start: '2024-01-01', source: { kind: 'facebook', part: 'posts', day: '2024-01-01' }, posts: [{ id: 'p1', key: 'fbp-x-1', time: '2024-01-01T10:00:00', cat: 'status', title: '', text: 'New year' }], notes: 'New year', photos: [] },
    ],
  }));
}

async function check({ shots = null } = {}) {
  const browser = require('./browser.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-instagram-'));
  seed(dir);
  const b = await browser.open({ dataDir: dir, width: 1440, height: 900 });
  const text = (sel) => b.ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); return el ? el.textContent.replace(/\\s+/g, ' ').trim() : null; })()`);
  const st = () => b.ev('__allmylifeImportScreen.state()');
  try {
    await b.waitFor(`window.LLInstagram && window.LLImport && window.__allmylifeImportScreen && document.querySelector('#lanes [data-ev="e1"]')`, 10000).catch(() => { throw new Error('the app or the Instagram reader did not load'); });
    expect((await b.ev(PAGE_SIDE(PAGES, FILES, ROOT))) > 10, 'the made-up backup was not built in the page');

    // ── the reader
    const r = await b.ev(`__ig.read().then((r) => JSON.parse(JSON.stringify(r)))`);
    expect(r.ok && r.format === 'html' && r.report.zone === 'America/Los_Angeles', `the made-up backup gave ${r.problem || JSON.stringify(r.report)}`);
    const cats = r.posts.map((p) => p.cat).join();
    expect(cats === 'profile,empty,photos,photos,reels,photos', `posts in time order, by kind: ${cats}`);
    const [profile, empty, ferry, video, reel, swim] = r.posts;
    // Pacific time into Lagos time: across midnight, across a change of clocks.
    expect(swim.time === '2024-01-01T08:30:00' && swim.day === '2024-01-01', `11:30 PM in Pacific time on 31 December is ${swim.time} in Lagos`);
    expect(video.time === '2023-07-04T18:05:00' && ferry.time === '2023-03-15T22:00:00' && reel.time === '2023-11-24T20:03:00' && profile.time === '2017-12-04T18:44:00', `summer and winter times: ${video.time} ${ferry.time} ${reel.time} ${profile.time}`);
    expect(swim.text === 'First swim of the year at Tarkwa Bay.\nCold but worth it @tunde.bello' && swim.media.length === 2 && /^igp-[0-9a-z]+-\d+$/.test(swim.key), `a two-picture post: ${JSON.stringify(swim)}`);
    expect(swim.place && swim.place.name === 'Lagos, NG' && swim.place.lat === 6.3895 && swim.with === 'You tagged tunde.bello and ifeoma.c', `its place and tags: ${JSON.stringify([swim.place, swim.with])}`);
    expect(reel.text === 'Making jollof for twenty' && reel.media.length === 1 && empty.media.length === 0 && video.text === '' && video.cat === 'photos', `a reel, an empty entry and a wordless video: ${JSON.stringify([reel, empty, video].map((p) => [p.cat, p.text, p.media]))}`);
    const m = (k) => r.media.find((x) => x.key === k);
    expect(m('igm-17950000000000001').postOnly && m('igm-17950000000000001').postKey === swim.key && m('igm-17950000000000001').path === ROOT + P1 && m('igm-17950000000000003').type === 'video', `a post's pictures: ${JSON.stringify(m('igm-17950000000000001'))}`);
    expect(m('igm-17950000000000004').path === '' && r.report.missingFiles === 1 && ferry.media[0] === 'igm-17950000000000004', 'a picture the folder lacks is counted as missing, and its post keeps it');
    const stories = r.media.filter((x) => x.story);
    expect(stories.length === 2 && stories[0].caption === 'Market day' && !stories[0].postOnly && stories[1].type === 'video' && stories[1].day === '2024-01-19' && r.report.notInBackup === 1, `stories: ${JSON.stringify(stories)}`);
    expect(r.media.length === 8 && !r.media.some((x) => /messages|Logo|\.srt/.test(x.path)), `only the posts', reels', stories' and profile pictures are read: ${r.media.map((x) => x.path).join(' | ')}`);
    const blob = JSON.stringify(r);
    expect(!/android-|Camera Metadata|Subtitles|Cooking|private message/.test(blob), 'something from a table, a nested box or a message reached the records');

    // Problems: no backup, a page cut short, too many entries without a date.
    const problems = await b.ev(`(async () => {
      const posts = ${JSON.stringify(PAGES[`${C}posts_1.html`])};
      const none = await LLInstagram.read(LLImport.memorySource('x', { 'notes/readme.txt': 'hi', 'media/posts/1_17950000000000001.jpg': 'x' }));
      const cut = await __ig.read({ change: { '${C}posts_1.html': posts.slice(0, 900) } });
      const undated = await __ig.read({ change: { '${C}posts_1.html': posts.replace('Jul 4, 2023, 10:05 AM', 'yesterday').replace('Mar 15, 2023, 2:00 PM', 'last week') } });
      const oneUndated = await __ig.read({ change: { '${C}reels.html': ${JSON.stringify(PAGES[`${C}reels.html`])}.replace('Nov 24, 2023, 11:03 AM', 'soon') } });
      return [none.problem, cut.problem, undated.problem, oneUndated.ok && oneUndated.report.undated, oneUndated.report.warnings.map((w) => w.code).join()];
    })()`);
    expect(same(problems, ['no-backup', 'unreadable', 'dates', 1, 'undated-entries']), `no backup, a page cut short, undated entries: ${JSON.stringify(problems)}`);

    // The same backup twice in one folder (downloaded twice): every post once. Older exports: content/ at the top.
    const twice = await b.ev(`(async () => {
      const files = [...__ig.asFiles('downloads/first/'), ...__ig.asFiles('downloads/second/')];
      const two = await LLInstagram.read(LLImport.folderSource(files), { timeZone: 'Africa/Lagos' });
      const older = await LLInstagram.read(LLImport.folderSource(__ig.asFiles('old/').map((f) => { const p = f.webkitRelativePath.replace('your_instagram_activity/', ''); const g = new File([f], f.name); Object.defineProperty(g, 'webkitRelativePath', { value: p }); return g; })), { timeZone: 'Africa/Lagos' });
      // A partial JSON download (stories only) beside the HTML one: the HTML posts still come.
      const mixed = await LLInstagram.read(LLImport.folderSource([...__ig.asFiles('mixed/'), (() => { const f = new File([JSON.stringify({ ig_stories: [{ uri: '${S1}', creation_timestamp: 1705507140, title: 'Market day' }] })], 'stories.json'); Object.defineProperty(f, 'webkitRelativePath', { value: 'mixed/${C}stories.json' }); return f; })()]), { timeZone: 'Africa/Lagos' });
      return [two.ok, two.posts.length, two.report.merged, older.ok, older.posts.length, older.media.filter((m) => m.path).length, mixed.ok, mixed.posts.length, mixed.media.filter((m) => m.story).length];
    })()`);
    expect(same(twice, [true, 6, 6, true, 6, 7, true, 6, 1]), `two copies of the backup, the older layout, and a partial JSON download: ${JSON.stringify(twice)}`);

    // JSON (the other format): the same post gets the same key, and Latin-1 mojibake is put right.
    const json = await b.ev(`(async () => {
      const t = Date.UTC(2024, 0, 1, 7, 30) / 1000;
      const moji = (s) => String.fromCharCode(...new TextEncoder().encode(s));
      const posts = [{ media: [{ uri: '${P1}', creation_timestamp: t, title: '' }, { uri: '${P2}', creation_timestamp: t, title: '' }], title: moji('First swim of the year at Tarkwa Bay.\\nCold but worth it @tunde.bello'), creation_timestamp: t },
        { media: [{ uri: 'media/posts/202402/5_17950000000000009.jpg', creation_timestamp: t + 86400 * 40, title: moji('Café au lait') }] }];
      const stories = { ig_stories: [{ uri: '${S1}', creation_timestamp: t + 86400 * 16, title: 'Market day' }] };
      const r = await LLInstagram.read(LLImport.memorySource('j', { '${C}posts_1.json': JSON.stringify(posts), '${C}stories.json': JSON.stringify(stories), '${P1}': 'x', '${P2}': 'x', '${S1}': 'x' }), { timeZone: 'Africa/Lagos' });
      return { ok: r.ok, format: r.format, keys: r.posts.map((p) => p.key), times: r.posts.map((p) => p.time), texts: r.posts.map((p) => p.text), stories: r.media.filter((m) => m.story).length, warn: r.report.warnings.map((w) => w.code) };
    })()`);
    expect(json.ok && json.format === 'json' && json.keys[0] === swim.key && json.times[0] === swim.time && json.texts[1] === 'Café au lait' && json.stories === 1 && json.warn.includes('json-unverified'), `the JSON export: ${JSON.stringify(json)}`);

    // A missing picture is never taken from a message folder (also under a dated export folder, in any case); one in the
    // export's media folder under the same name is still found, also when a message has it too. A page in a message folder
    // is no page, and makes that folder no export. A folder called "messages" is never read, the picked one either.
    // A place needs both numbers (a missing one isn't 0).
    const chats = await b.ev(`(async () => {
      const t = Date.UTC(2024, 0, 1, 7, 30) / 1000;
      const one = (n, days, lat, lon) => ({ media: [{ uri: 'media/posts/202401/' + n + '_1795000000000010' + n + '.jpg', creation_timestamp: t + days * 86400, media_metadata: { photo_metadata: { exif_data: [{ latitude: lat, longitude: lon }] } } }], title: 'Post ' + n });
      const posts = JSON.stringify([one(1, 0, null, 3.4), one(2, 1, 6.4, null), one(3, 2, 6.4, 3.4)]);
      const read = async (root) => {
        const r = await LLInstagram.read(LLImport.memorySource('j', {
          [root + '${C}posts_1.json']: posts,
          [root + 'your_instagram_activity/messages/inbox/kemi_1/photos/1_17950000000000101.jpg']: 'x',
          [root + 'your_instagram_activity/messages/inbox/kemi_1/media/posts/202401/2_17950000000000102.jpg']: 'x',
          [root + 'media/other/2_17950000000000102.jpg']: 'x',
          [root + 'MESSAGES/inbox/kemi_1/3_17950000000000103.jpg']: 'x',
          [root + 'your_instagram_activity/messages/inbox/kemi_1/content/posts_2.json']: JSON.stringify([{ ...one(4, 3), title: 'Private' }]),
          [root + 'your_instagram_activity/messages/inbox/kemi_1/content/3_17950000000000103.jpg']: 'x',
        }), { timeZone: 'Africa/Lagos', placeName: async (lat, lon) => ({ name: 'Lagos, NG', lat, lon }) });
        return { problem: r.problem, posts: r.posts.length, paths: r.media.map((m) => m.path.slice(m.path ? root.length : 0)), missing: r.report.missingFiles, places: r.posts.map((p) => (p.place ? p.place.lat : null)) };
      };
      return [await read('instagram-ada-2024-01-26/'), await read(''), await read('messages/instagram-ada-2024-01-26/')];
    })()`);
    const want = { problem: '', posts: 3, paths: ['', 'media/other/2_17950000000000102.jpg', ''], missing: 2, places: [null, null, 6.4] };
    expect(same(chats, [want, want, { problem: 'no-backup', posts: 0, paths: [], missing: 0, places: [] }]), `pictures in message folders, and half a place: ${JSON.stringify(chats)}`);

    // ── the engine: Instagram's own layers, never a Facebook day
    const built = await b.ev(`(async () => {
      const rec = await __ig.read();
      const data = JSON.parse(JSON.stringify(__allmylifeUndo.data()));
      const f = LLImport.filter(rec, { kind: 'instagram', categories: 'all' });
      const stored = new Map(rec.media.filter((m) => m.path).map((m, i) => [m.key, { kind: m.type === 'video' ? 'video' : 'photo', rec: m.type === 'video' ? { id: 'v' + i, file: 'fb' + i + '.mp4', poster: '', w: 1, h: 1, dur: 1, size: 1 } : { id: 'f' + i, file: 'fb' + i + '.jpg', thumb: '', w: 1, h: 1 } }]));
      let n = 0;
      const made = LLImport.build(data, f, stored, { kind: 'instagram' }, { uid: () => 'u' + ++n, now: () => '2026-12-13T00:00:00Z' });
      const lay = (id) => data.layers.find((l) => l.id === id);
      const fb = data.events.find((e) => e.id === 'f1');
      const ig = data.events.filter((e) => e.source && e.source.kind === 'instagram');
      return { media: f.media.map((m) => m.key), posts: made.layerIds.posts && lay(made.layerIds.posts).name, stories: made.layerIds.media && lay(made.layerIds.media).name,
        colors: [lay(made.layerIds.posts).color, lay(made.layerIds.media).color], fbPosts: fb.posts.length, igDays: ig.length, tags: [...new Set(ig.flatMap((e) => e.tags))],
        newYear: ig.filter((e) => e.start === '2024-01-01').map((e) => [e.source.part, e.title, (e.posts || []).length, e.photos.length, !!e.source.pics]), profileTitle: (ig.find((e) => e.start === '2017-12-04') || {}).title,
        // Each day: its date, slot (posts, pics or media) and layer.
        slots: ig.map((e) => e.start + ':' + LLImport.homeSlot(e.source) + ':' + lay(e.layerId).name).sort() };
    })()`);
    expect(same(built.media, ['igm-18030000000000006', 'igm-18030000000000007']), `only stories go on the photos layer by themselves: ${built.media}`);
    expect(built.posts === 'Instagram posts' && built.stories === 'Instagram photos' && built.colors[0] !== '#5468c4' && built.fbPosts === 1 && same(built.tags, ['Instagram']), `the layers: ${JSON.stringify(built)}`);
    expect(same(built.newYear, [['posts', 'First swim of the year at Tarkwa Bay.', 1, 2, true]]) && built.igDays === 7 && built.profileTitle === 'Profile pictures', `the Instagram days: ${JSON.stringify(built)}`);
    // Posts with a stored picture or video sit on the photos layer; the ferry post (its picture is missing) stays on the posts layer.
    expect(same(built.slots, ['2017-12-04:pics:Instagram photos', '2023-03-15:posts:Instagram posts', '2023-07-04:pics:Instagram photos', '2023-11-24:pics:Instagram photos', '2024-01-01:pics:Instagram photos', '2024-01-17:media:Instagram photos', '2024-01-19:media:Instagram photos']), `which layer each Instagram day is on: ${JSON.stringify(built.slots)}`);

    // ── the engine, shared layers: Instagram on Facebook's layers (renamed), each day still its own; then
    // regroup moves them back to layers of their own, and over again, and a re-import adds nothing.
    const shared = await b.ev(`(async () => {
      const rec = await __ig.read();
      const data = JSON.parse(JSON.stringify(__allmylifeUndo.data()));
      const f = LLImport.filter(rec, { kind: 'instagram', categories: 'all' });
      const stored = new Map(rec.media.filter((m) => m.path).map((m, i) => [m.key, { kind: m.type === 'video' ? 'video' : 'photo', rec: m.type === 'video' ? { id: 'v' + i, file: 'fb' + i + '.mp4', poster: '', w: 1, h: 1, dur: 1, size: 1 } : { id: 'f' + i, file: 'fb' + i + '.jpg', thumb: '', w: 1, h: 1 } }]));
      let n = 0;
      const ctx = { uid: () => 's' + ++n, now: () => '2026-12-13T00:00:00Z' };
      const names = () => data.layers.map((l) => l.name).join('|');
      const where = (kind) => [...new Set(data.events.filter((e) => e.source && e.source.kind === kind).map((e) => data.layers.find((l) => l.id === e.layerId).name))].sort().join('|');
      const preview = LLImport.layerNames(data, 'instagram', true);
      const made = LLImport.build(data, f, stored, { kind: 'instagram', shared: true }, ctx);
      const a = { layers: names(), ig: where('instagram'), fb: where('facebook'), posts: made.layerIds.posts, newYear: data.events.filter((e) => e.start === '2024-01-01').length };
      const back = LLImport.regroup(data, false, ctx);
      const b2 = { layers: names(), ig: where('instagram'), fb: where('facebook') };
      const again = LLImport.regroup(data, true, ctx);
      const c = { layers: names(), ig: where('instagram') };
      const re = LLImport.plan(f, LLImport.index(data.events, data.removedImports, '', 'instagram'));
      return { preview, a, back: back.moved.instagram, b2, again: [again.moved.instagram, again.removed], c, re: [re.posts.length, re.media.length] };
    })()`);
    expect(shared.preview.posts === 'Social media posts' && shared.a.layers === 'Events|Social media posts|Social media photos' && shared.a.posts === 'lf' && shared.a.ig === 'Social media photos|Social media posts' && shared.a.fb === 'Social media posts' && shared.a.newYear === 2, `Instagram on shared layers: ${JSON.stringify(shared)}`);
    // Only the ferry day moves: the shared photos layer holds only Instagram's days, so it stays and is renamed.
    expect(shared.back === 1 && shared.b2.layers === 'Events|Facebook posts|Instagram posts|Instagram photos' && shared.b2.ig === 'Instagram photos|Instagram posts' && shared.b2.fb === 'Facebook posts', `back to their own layers: ${JSON.stringify(shared)}`);
    expect(shared.again[0] === 1 && shared.again[1] === 1 && shared.c.layers === 'Events|Social media posts|Social media photos' && shared.re[0] === 0 && shared.re[1] === 0, `shared again, then a re-import: ${JSON.stringify(shared)}`);

    // ── the engine, layers you made yourself: switching never takes their days or removes them, one stray
    // day doesn't hide a platform's layer, a layer only named like another platform's isn't used, and
    // switching marks the imported layers (layer.from).
    const own = await b.ev(`(() => {
      let n = 0;
      const ctx = { uid: () => 'o' + ++n };
      const ev = (id, layerId, kind, part) => ({ id, layerId, ...(kind ? { source: { kind, part, day: '2020-01-01' } } : {}) });
      const days = (p, l, kind, part, k) => Array.from({ length: k }, (_, i) => ev(p + i, l, kind, part));
      const show = (d) => d.layers.map((l) => l.name + ':' + (l.from || '-') + ':' + d.events.filter((e) => e.layerId === l.id).length).join('|');
      const a = { layers: [{ id: 'fp', name: 'Facebook posts', from: 'facebook:posts' }, { id: 'ip', name: 'Instagram posts', from: 'instagram:posts' }, { id: 'tr', name: 'Trips' }],
        events: [...days('f', 'fp', 'facebook', 'posts', 3), ev('i0', 'ip', 'instagram', 'posts'), ev('i1', 'tr', 'instagram', 'posts'), ev('i2', 'tr', 'instagram', 'posts')] };
      LLImport.regroup(a, true, ctx);
      const a1 = show(a);
      LLImport.regroup(a, false, ctx);
      const t = { layers: [{ id: 'sp', name: 'Social media posts' }, { id: 'tv', name: 'Travel' }],
        events: [...days('f', 'sp', 'facebook', 'posts', 5), ...days('i', 'sp', 'instagram', 'posts', 3), ...days('t', 'tv', 'instagram', 'posts', 3), ev('mine', 'tv')] };
      LLImport.regroup(t, false, ctx);
      const stray = { layers: [{ id: 'mf', name: 'My Facebook' }], events: [...days('f', 'mf', 'facebook', 'posts', 4), ev('i0', 'mf', 'instagram', 'posts')] };
      const named = { layers: [{ id: 'fp', name: 'Instagram posts' }], events: days('f', 'fp', 'facebook', 'posts', 3) };
      return { a1, a2: show(a), t: show(t), stray: (LLImport.findLayer(stray, 'facebook', 'posts', false) || {}).id, named: String((LLImport.findLayer(named, 'instagram', 'posts', false) || {}).id) };
    })()`);
    expect(own.a1 === 'Social media posts:shared:posts:4|Trips:-:2' && own.a2 === 'Facebook posts:facebook:posts:3|Instagram posts:instagram:posts:1|Trips:-:2', `a layer of your own keeps its days when switching: ${JSON.stringify(own)}`);
    expect(own.t === 'Facebook posts:facebook:posts:5|Instagram posts:instagram:posts:3|Travel:-:4', `own layers are found by their days, never yours: ${JSON.stringify(own)}`);
    expect(own.stray === 'mf' && own.named === 'undefined', `findLayer: a stray day, a layer only named like another platform's: ${JSON.stringify(own)}`);

    // ── the engine, round trip own → one → shared → own with Facebook and Instagram days (posts days, days
    // of posts with pictures, photos days): each step's layers and counts, nothing lost or doubled, and
    // a dry run counts exactly what the real run then does.
    const trip = await b.ev(`(() => {
      let n = 0;
      const ctx = { uid: () => 'r' + ++n };
      const day = (id, layerId, kind, part, pics) => ({ id, layerId, title: id, start: '2020-01-0' + (id.length % 9 + 1), source: { kind, part, day: '2020-01-01', ...(pics ? { pics: true } : {}) } });
      const data = {
        layers: [{ id: 'l1', name: 'Events' }, { id: 'fp', name: 'Facebook posts', from: 'facebook:posts' }, { id: 'fm', name: 'Facebook photos', from: 'facebook:media' }, { id: 'ip', name: 'Instagram posts', from: 'instagram:posts' }, { id: 'im', name: 'Instagram photos', from: 'instagram:media' }],
        events: [{ id: 'mine', layerId: 'l1', title: 'Mine', start: '2020-01-01' },
          day('f1', 'fp', 'facebook', 'posts'), day('f2', 'fp', 'facebook', 'posts'), day('f3', 'fp', 'facebook', 'posts'),
          day('fx1', 'fm', 'facebook', 'posts', true), day('fx2', 'fm', 'facebook', 'posts', true), day('fm1', 'fm', 'facebook', 'media'), day('fm2', 'fm', 'facebook', 'media'),
          day('i1', 'ip', 'instagram', 'posts'), day('i2', 'ip', 'instagram', 'posts'), day('ix1', 'im', 'instagram', 'posts', true), day('im1', 'im', 'instagram', 'media')],
      };
      const ids = data.events.map((e) => e.id).sort().join();
      const show = () => data.layers.map((l) => l.name + ':' + data.events.filter((e) => e.layerId === l.id).length).join('|');
      // Where each imported day is: its layer's name, by platform and slot.
      const where = () => [...new Set(data.events.filter((e) => e.source).map((e) => e.source.kind + '.' + LLImport.homeSlot(e.source) + '>' + data.layers.find((l) => l.id === e.layerId).name))].sort().join('|');
      const steps = [];
      for (const mode of ['one', 'shared', 'own', 'own']) {
        const dry = LLImport.regroup(data, mode, ctx, true);
        const before = show();
        const dryAgain = show() === before;
        const real = LLImport.regroup(data, mode, ctx);
        const names = data.layers.map((l) => l.name);
        steps.push({ mode, dry: JSON.stringify(dry) === JSON.stringify(real), untouched: dryAgain, real, layers: show(), where: where(), froms: data.layers.map((l) => l.from || '-').join('|'),
          ok: data.events.map((e) => e.id).sort().join() === ids && data.events.every((e) => data.layers.some((l) => l.id === e.layerId)) && new Set(names).size === names.length && new Set(data.layers.map((l) => l.id)).size === names.length });
      }
      return steps;
    })()`);
    const [toOne, toShared, toOwn, ownAgain] = trip;
    expect(trip.every((s) => s.ok && s.dry && s.untouched), `a regroup step lost or doubled a memory or layer, or its dry run differs from the real one: ${JSON.stringify(trip.map((s) => [s.mode, s.ok, s.dry, s.untouched, s.real]))}`);
    expect(toOne.layers === 'Events:1|Social media:11' && toOne.froms === '-|shared:all' && same(toOne.real.moved, { facebook: 3, instagram: 4 }) && toOne.real.removed === 3 && toOne.real.added === 0, `own → one layer: ${JSON.stringify(toOne)}`);
    expect(toShared.layers === 'Events:1|Social media posts:5|Social media photos:6' && toShared.where === 'facebook.media>Social media photos|facebook.pics>Social media photos|facebook.posts>Social media posts|instagram.media>Social media photos|instagram.pics>Social media photos|instagram.posts>Social media posts' && same(toShared.real.moved, { facebook: 4, instagram: 2 }) && toShared.real.added === 1 && toShared.real.removed === 0, `one → shared layers: ${JSON.stringify(toShared)}`);
    expect(toOwn.where === 'facebook.media>Facebook photos|facebook.pics>Facebook photos|facebook.posts>Facebook posts|instagram.media>Instagram photos|instagram.pics>Instagram photos|instagram.posts>Instagram posts' && toOwn.layers.split('|').sort().join('|') === 'Events:1|Facebook photos:4|Facebook posts:3|Instagram photos:2|Instagram posts:2' && same(toOwn.real.moved, { instagram: 4 }) && toOwn.real.added === 2 && toOwn.real.removed === 0, `shared → own layers: ${JSON.stringify(toOwn)}`);
    expect(same(ownAgain.real.moved, {}) && ownAgain.real.added === 0 && ownAgain.real.removed === 0 && ownAgain.real.renamed === 0 && ownAgain.layers === toOwn.layers, `own layers again changed something: ${JSON.stringify(ownAgain)}`);

    // ── the reader: a caption edited on Instagram is the same post, and a date beyond what a date can hold
    // is one undated entry, not an unreadable backup.
    const edits = await b.ev(`(async () => {
      const t = Date.UTC(2024, 0, 1, 7, 30) / 1000;
      const read = (title, extra = []) => LLInstagram.read(LLImport.memorySource('e', { '${C}posts_1.json': JSON.stringify([{ media: [{ uri: '${P1}', creation_timestamp: t, title }] }, ...extra]), '${P1}': 'x' }), { timeZone: 'Africa/Lagos' });
      const a = await read('Tarkwa Bay');
      const b2 = await read('Tarkwa Bay, edited later');
      const bad = await read('Tarkwa Bay', [{ media: [{ uri: 'media/posts/x.jpg', creation_timestamp: 1e16, title: 'x' }] }]);
      return { same: a.posts[0].key === b2.posts[0].key, ok: bad.ok, posts: bad.ok ? bad.posts.length : 0 };
    })()`);
    expect(edits.same && edits.ok && edits.posts === 1, `caption edits and a broken date: ${JSON.stringify(edits)}`);

    // ── the screen: ⋯ → Import from social media…, then Instagram
    const shot = async (name) => {
    if (!shots) return;
    await browser.sleep(500);
    await b.shot(path.join(shots, `${name}.png`));
  };
  const pick = (k) => b.click(`#fbDrawer [data-fbi="plat"][data-kind="${k}"]`);
    await b.click('#menuBtn');
    await b.click('#menu [data-sub="import"]');
    await b.click('#menu [data-act="social"]');
    await b.waitFor(`!document.querySelector('#fbDrawer').hidden && document.querySelector('#fbDrawer [data-fbi="choose"]')`, 3000).catch(() => { throw new Error('⋯ → Import from social media… did not open the drawer'); });
    await shot('ig-01-platform');
    await pick('instagram');
    await shot('ig-02-instagram');
    expect((await text('#fbiTitle')) === 'Bring in your Instagram posts' && /Accounts Center/.test(await text('#fbDrawer .fbi-how')) && /instagram-yourname/.test(await text('#fbDrawer .fbi-pick')), `the Instagram drawer's words: ${await text('#fbDrawer .fbi-head')} / ${await text('#fbDrawer .fbi-how')}`);
    expect(/comments, likes and followers are never imported/.test(await text('#fbDrawer .fbi-note')), `the privacy line: ${await text('#fbDrawer .fbi-note')}`);
    await b.ev(`(() => { const f = new File(['hello'], 'readme.txt'); Object.defineProperty(f, 'webkitRelativePath', { value: 'Holiday notes/readme.txt' }); return __allmylifeImportScreen.files([f]); })()`);
    await b.waitFor(`__allmylifeImportScreen.state().state === 'no-backup'`, 4000);
    expect(/isn’t an Instagram backup/.test(await text('#fbDrawer .fbi-pick')), `a folder that isn't a backup: ${await text('#fbDrawer .fbi-pick')}`);
    // Picking Facebook switches it, and leaves the problem behind.
    await pick('facebook');
    expect((await st()).kind === 'facebook' && (await st()).state === '' && (await text('#fbiTitle')) === 'Bring in your Facebook posts', 'picking Facebook did not switch the drawer');
    // An Instagram backup with a problem, chosen in the Facebook drawer, gets Instagram's words for it.
    await b.ev(`__allmylifeImportScreen.files(__ig.asFiles('broken/', { '${C}posts_1.html': ${JSON.stringify(PAGES[`${C}posts_1.html`].slice(0, 900))} }))`);
    await b.waitFor(`__allmylifeImportScreen.state().state === 'unreadable'`, 6000).catch(async () => { throw new Error(`a cut-short Instagram backup in the Facebook drawer: ${JSON.stringify(await st())}`); });
    expect((await st()).kind === 'instagram' && /Download it again from Instagram/.test(await text('#fbDrawer .fbi-pick')), `its problem: ${await text('#fbDrawer .fbi-pick')}`);
    // Switching platform leaves that problem behind.
    await pick('facebook');
    expect((await st()).kind === 'facebook' && (await st()).state === '' && /Choose the folder you unzipped/.test(await text('#fbDrawer .fbi-pick')), `after switching back: ${JSON.stringify(await st())}`);
    // An Instagram backup chosen in the Facebook drawer is read as Instagram.
    await b.ev(`__allmylifeImportScreen.files(__ig.asFiles(${JSON.stringify(ROOT)}))`);
    await b.waitFor(`__allmylifeImportScreen.state().step === 'choose' && __allmylifeImportScreen.state().calc`, 8000).catch(async () => { throw new Error(`the Instagram backup was not read: ${JSON.stringify(await st())}`); });
    const s1 = await st();
    expect(s1.kind === 'instagram' && (await text('#fbiTitle')) === 'Bring in your Instagram posts', `an Instagram backup in the Facebook drawer: ${JSON.stringify(s1)}`);
    const kinds = await b.ev(`[...document.querySelectorAll('#fbDrawer .fbi-kind')].map((k) => k.querySelector('.nm').textContent + ':' + k.querySelector('input').checked + ':' + k.querySelector('.n').textContent)`);
    expect(same(kinds, ['Photos and videos you posted:true:3', 'Reels and IGTV videos:true:1', 'Profile pictures:true:1', 'Stories:true:2']), `the kinds: ${JSON.stringify(kinds)}`);
    expect(s1.calc.posts === 5 && s1.calc.media === 2 && s1.calc.chosen === 5, `what will be added: ${JSON.stringify(s1.calc)}`);
    const lanes = await text('#lanes');
    expect(lanes.includes('Instagram posts') && lanes.includes('Instagram photos') && !lanes.includes('Instagram stories') && !lanes.includes('Facebook photos'), 'the preview layers are not Instagram posts and Instagram photos');
    // Layers: own by default; shared shows Facebook's layer under its shared name, and says so.
    const layCheck = async () => ({ on: await b.ev(`[...document.querySelectorAll('#fbDrawer [data-fbi^="lay-"]')].map((x) => x.textContent + ':' + x.getAttribute('aria-checked')).join('|')`), hint: await text('#fbiLayS'), lanes: await text('#lanes') });
    const own0 = await layCheck();
    await shot('ig-03-choose-own');
    expect(own0.on === 'Own layers:true|Shared with Facebook:false|One layer:false' && /^On Instagram posts and Instagram photos\. Change it any time in Settings\.$/.test(own0.hint), `the layers choice: ${JSON.stringify(own0)}`);
    await b.click('#fbDrawer [data-fbi="lay-shared"]');
    const sh0 = await layCheck();
    await shot('ig-04-choose-shared');
    expect(sh0.on === 'Own layers:false|Shared with Facebook:true|One layer:false' && /^On Social media posts and Social media photos\./.test(sh0.hint) && sh0.lanes.includes('Social media posts') && !sh0.lanes.includes('Instagram photos'), `shared, before importing: ${JSON.stringify(sh0)}`);
    expect((await b.ev(`__allmylifeUndo.data().settings.socialLayers || 'own'`)) === 'own' && (await b.ev(`__allmylifeUndo.data().layers.map((l) => l.name).join('|')`)) === 'Events|Facebook posts', 'choosing on the screen changed the timeline before Import');
    await b.click('#fbDrawer [data-fbi="lay-own"]');
    // The keyboard: one tab stop, and an arrow picks the other choice without moving the timeline.
    await b.ev(`(window.__leak = 0, document.addEventListener('keydown', (e) => { if (e.key.startsWith('Arrow')) window.__leak++; }), 1)`);
    await b.ev(`document.querySelector('#fbDrawer [data-fbi="lay-own"]').focus(), 1`);
    await b.key('ArrowRight');
    const kb = await b.ev(`({ on: document.querySelector('#fbDrawer [data-fbi="lay-shared"]').getAttribute('aria-checked'), focus: document.activeElement.dataset.fbi, tabs: [...document.querySelectorAll('#fbDrawer [data-fbi^="lay-"]')].map((x) => x.tabIndex).join(',') })`);
    expect(kb.on === 'true' && kb.focus === 'lay-shared' && kb.tabs === '-1,0,-1' && (await b.ev(`window.__leak`)) === 0, `arrow keys on the layers choice: ${JSON.stringify(kb)}`);
    // The arrows cycle through all three: right to One layer, right again round to Own layers, left back to One layer.
    const onNow = () => b.ev(`[...document.querySelectorAll('#fbDrawer [data-fbi^="lay-"]')].filter((x) => x.getAttribute('aria-checked') === 'true').map((x) => x.dataset.fbi + (document.activeElement === x ? '*' : '')).join()`);
    await b.key('ArrowRight');
    const cyc1 = await onNow();
    await b.key('ArrowRight');
    const cyc2 = await onNow();
    await b.key('ArrowLeft');
    const cyc3 = await onNow();
    await b.key('ArrowRight');
    expect(cyc1 === 'lay-one*' && cyc2 === 'lay-own*' && cyc3 === 'lay-one*' && (await onNow()) === 'lay-own*' && (await b.ev(`window.__leak`)) === 0, `the arrows through the three layer choices: ${[cyc1, cyc2, cyc3]}`);
    // Stories off: the stories layer stays out; the posts stay.
    await b.click('#fbDrawer .fbi-kind:has(input[value="stories"])');
    const s2 = await st();
    expect(s2.calc.posts === 5 && s2.calc.media === 0, `Stories unticked: ${JSON.stringify(s2.calc)}`);
    await b.click('#fbDrawer .fbi-kind:has(input[value="stories"])');

    // Import, Done, then Undo takes it all back.
    await b.click('#fbiGo');
    await b.waitFor(`__allmylifeImportScreen.state().step === 'done'`, 30000).catch(async () => { throw new Error(`the import did not finish: ${JSON.stringify(await st())} ${await text('#fbDrawer .fbi-body')}`); });
    const done = await text('#fbiDoneHead');
    // The made-up videos are a few bytes, so they can't be played: counted, never stored.
    expect(done === 'Added 5 posts on 5 days and 4 photos.' && /3 videos can’t be played/.test(await text('#fbiDoneLines')), `Done says “${done}” / “${await text('#fbiDoneLines')}”`);
    const after = await b.ev(`(() => { const D = __allmylifeUndo.data(); const ig = D.events.filter((e) => e.source && e.source.kind === 'instagram'); return { days: ig.length, layers: [...new Set(ig.map((e) => D.layers.find((l) => l.id === e.layerId).name))].sort(), fb: D.events.find((e) => e.id === 'f1').posts.length }; })()`);
    expect(after.days === 6 && same(after.layers, ['Instagram photos', 'Instagram posts']) && after.fb === 1, `after the import: ${JSON.stringify(after)}`);
    await b.click('#fbDrawer [data-fbi="undo"]');
    expect((await b.ev(`__allmylifeUndo.data().events.filter((e) => e.source && e.source.kind === 'instagram').length`)) === 0, 'Undo did not take the Instagram import back');

    // Settings: Facebook and Instagram on shared layers, and back, each one Undo step.
    await b.ev(`__allmylifeUndo.redo()`);
    const lay = () => b.ev(`(() => { const D = __allmylifeUndo.data(); const on = (k) => [...new Set(D.events.filter((e) => e.source && e.source.kind === k).map((e) => D.layers.find((l) => l.id === e.layerId).name))].sort().join('|'); return { set: D.settings.socialLayers || 'own', layers: D.layers.map((l) => l.name).join('|'), ig: on('instagram'), fb: on('facebook') }; })()`);
    const OWN = { set: 'own', layers: 'Events|Facebook posts|Instagram photos|Instagram posts', ig: 'Instagram photos|Instagram posts', fb: 'Facebook posts' };
    expect(same(await lay(), OWN), `after Redo: ${JSON.stringify(await lay())}`);
    const settings = async (v) => {
      await b.click('#menuBtn');
      await b.click('#menu [data-act="settings"]');
      await b.waitFor(`document.querySelector('[data-social-seg]')`, 3000).catch(() => { throw new Error('Settings has no Social media layers row'); });
      await b.click('[data-set-tab="timeline"]');
      await b.ev(`(document.querySelector('[data-social-seg]').scrollIntoView({ block: 'center' }), 1)`);
      await b.click(`[data-social-seg] [data-v="${v}"]`);
    };
    await settings('shared');
    const SHARED = { set: 'shared', layers: 'Events|Social media photos|Social media posts', ig: 'Social media photos|Social media posts', fb: 'Social media posts' };
    expect(same(await lay(), SHARED), `shared in Settings: ${JSON.stringify(await lay())}`);
    await shot('ig-05-settings-shared');
    expect(/^Facebook, Instagram, X and Tumblr share two layers: Social media posts and Social media photos\.$/.test(await text('[data-social-note]')) && /Moved 1 Facebook memory to the shared layers/.test(await text('#toast')), `Settings' words: ${await text('[data-social-note]')} / ${await text('#toast')}`);
    await b.key('Escape');
    await shot('ig-06-timeline-shared');
    await b.ev(`__allmylifeUndo.undo()`);
    expect(same(await lay(), OWN), `Undo of shared layers: ${JSON.stringify(await lay())}`);
    await b.ev(`__allmylifeUndo.redo()`);
    await settings('own');
    const back = await lay();
    // The same layers as before (a new one is made just under the layer it leaves, so the order may differ).
    const sorted = (x) => ({ ...x, layers: x.layers.split('|').sort().join('|') });
    expect(same(sorted(back), sorted(OWN)), `own layers in Settings: ${JSON.stringify(back)}`);
    await b.key('Escape');
    await b.ev(`__allmylifeUndo.undo()`);
    expect(same(await lay(), SHARED), `Undo of own layers: ${JSON.stringify(await lay())}`);
    // An import with the setting shared goes straight onto the shared layers, and adds nothing twice.
    const again = await b.ev(`__allmylifeImport.run(LLImport.folderSource(__ig.asFiles(${JSON.stringify(ROOT)})), { kind: 'instagram', categories: 'all', dryRun: true })`);
    expect(again.ok && again.plan.memories === 0, `a re-import on shared layers: ${JSON.stringify(again.plan)}`);

    expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ')}`);
  } finally {
    await b.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

module.exports = { check, PAGE_SIDE, PAGES, FILES, ROOT };
if (require.main === module) check({ shots: process.argv.includes('--shots') ? path.resolve(process.argv[process.argv.indexOf('--shots') + 1]) : null }).then(() => console.log('ok'), (e) => { console.error(e.message); process.exitCode = 1; });
