#!/usr/bin/env node
/*
 * The Facebook import, from records to memories (docs/plans/facebook-import-spec.md, section 8).
 *
 *   node tests/import-flow.cjs --alone     part 1 only: the engine and the saved format, with hand-made
 *                                          records (needs neither the reader nor the new server routes)
 *   node tests/import-flow.cjs             part 1, then part 2: the made-up Maya Okafor fixture, read by
 *                                          fbimport.js through the server's dev source, copied and shown
 *
 * Headless Edge on a temp data folder (tests/browser.cjs); no real memories or backups are touched.
 * Exports check({ alone }), which resolves, or throws an Error with a plain-English message.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const VERSION = require('../package.json').version;
const FIXTURE = path.join(__dirname, 'fixtures', 'facebook-html');
const EXPECTED = path.join(__dirname, 'fixtures', 'facebook-expected.json');

function expect(cond, msg) {
  if (!cond) throw new Error(msg);
}
// A plain (stored, not compressed) .zip of [{ name, data }], made here so a test can hand the app a
// backup in an older layout.
function storedZip(entries) {
  const zlib = require('zlib');
  const parts = [];
  const table = [];
  let at = 0;
  for (const { name, data } of entries) {
    const n = Buffer.from(name);
    const crc = zlib.crc32(data);
    const head = (sig, size) => {
      const h = Buffer.alloc(size);
      h.writeUInt32LE(sig, 0);
      return h;
    };
    const local = head(0x04034b50, 30);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0x21, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(n.length, 26);
    const central = head(0x02014b50, 46);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0x21, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(n.length, 28);
    central.writeUInt32LE(at, 42);
    parts.push(local, n, data);
    table.push(central, n);
    at += 30 + n.length + data.length;
  }
  const dir = Buffer.concat(table);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dir, end]);
}
const tmpDir = (name) => fs.mkdtempSync(path.join(os.tmpdir(), `allmylife-import-${name}-`));
const photosIn = (dir) => {
  try {
    return fs.readdirSync(path.join(dir, 'photos'));
  } catch {
    return [];
  }
};
// A small made-up timeline to import into.
function seed(dir) {
  fs.writeFileSync(path.join(dir, 'allmylife.json'), JSON.stringify({
    app: 'AllMyLife', version: 2, updatedAt: 'seed',
    settings: { name: 'Sample', birth: '1990-06-01', theme: 'auto', tourDone: true, seenVersion: VERSION },
    layers: [{ id: 'l1', name: 'Events', icon: '⭐', glyph: 'star', color: '#e2a614', kind: 'moment' }],
    events: [{ id: 'e1', layerId: 'l1', title: 'Seed memory', start: '2019-01-05' }],
  }));
}
// Opens a memory the way a person would: search for it and pick the result. An imported day opens
// in the day sheet, anything else on its card.
async function openCard(b, id, query) {
  if (await b.ev(`!document.querySelector('#popover').hidden`)) await b.key('Escape');
  if (await b.ev(`!document.querySelector('#daySheet').hidden`)) await b.click('#daySheet [data-ds-close]');
  await b.ev(`(() => { const s = document.querySelector('#search'); s.value = ''; s.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
  await b.click('#search');
  await b.type(query);
  await b.waitFor(`document.querySelector('#searchResults [data-id="${id}"]')`, 4000).catch(() => { throw new Error(`searching for “${query}” did not find the memory`); });
  await b.click(`#searchResults [data-id="${id}"]`);
  await b.waitFor(`(!document.querySelector('#popover').hidden && document.querySelector('#popover .ev-card')) || (!document.querySelector('#daySheet').hidden && document.querySelector('#daySheet .ds-page'))`, 6000).catch(() => { throw new Error(`the card or day sheet of “${query}” did not open`); });
}
const imported = (b) => b.ev(`__allmylifeUndo.data().events.filter((e) => e.source).length`);

// ───────────────────────────────────────────── part 1: the engine alone
// Two days, three posts, four photos drawn on a canvas in the page, and one empty entry that must never come in.
// The photo post's two pictures go with it (onto the photos layer, from 1.15.0); one of them is also in an
// album (as Facebook keeps it) and must not be on the photos day too. Photos 3 and 4 belong to no post.
const RECORDS = {
  ok: true, problem: '', format: 'html',
  posts: [
    { key: 'fbp-t1-900', time: '2019-03-02T09:15:00', day: '2019-03-02', cat: 'status', by: 'layout', title: '', text: 'Morning walk by the lagoon', links: [], media: [], place: null, item: '', with: '', event: null, edited: null },
    { key: 'fbp-t2-610', time: '2019-03-02T13:40:10', day: '2019-03-02', cat: 'link', by: 'title', title: 'shared a link.', text: 'Worth a read', links: [{ url: 'https://example.com/story', label: 'A story about kites' }], media: [], place: null, item: '', with: '', event: null, edited: null },
    { key: 'fbp-t3-300', time: '2019-03-10T18:20:00', day: '2019-03-10', cat: 'photos', by: 'layout', title: 'added 2 new photos.', text: 'Sunset at the jetty\nwith friends', links: [], media: ['fbm-1000000001', 'fbm-1000000002'], place: { name: 'Tarkwa Bay', address: '', lat: 6.4, lon: 3.39 }, item: '', with: '', event: null, edited: null },
    { key: 'fbp-t4-0', time: '2019-03-11T08:00:00', day: '2019-03-11', cat: 'empty', by: 'layout', title: '', text: '', links: [], media: [], place: null, item: '', with: '', event: null, edited: null },
  ],
  media: [
    { key: 'fbm-1000000001', type: 'photo', path: 'export/posts/media/one_1000000001.jpg', size: 0, time: '2019-03-10T18:20:00', day: '2019-03-10', taken: null, album: { key: 'a1', name: 'Lagos weekend', kind: 'named' }, caption: '', story: false, postKey: 'fbp-t3-300' },
    { key: 'fbm-1000000002', type: 'photo', path: 'export/posts/media/two_1000000002.jpg', size: 0, time: '2019-03-10T18:20:00', day: '2019-03-10', taken: null, album: { key: '', name: '', kind: 'none' }, caption: 'The jetty', story: false, postKey: 'fbp-t3-300' },
    { key: 'fbm-1000000003', type: 'photo', path: 'export/photos/three_1000000003.jpg', size: 0, time: '2019-03-10T19:00:00', day: '2019-03-10', taken: null, album: { key: 'a1', name: 'Lagos weekend', kind: 'named' }, caption: '', story: false },
    { key: 'fbm-1000000004', type: 'photo', path: 'export/photos/four_1000000004.jpg', size: 0, time: '2019-03-10T19:30:00', day: '2019-03-10', taken: null, album: { key: '', name: '', kind: 'none' }, caption: 'Boats', story: false },
  ],
  albums: [{ key: 'a1', name: 'Lagos weekend', kind: 'named', count: 2, description: '' }],
  report: { pages: [], zone: '', merged: 0, missingFiles: 0, notInBackup: 0, undated: 0, warnings: [] },
};

async function part1(browser) {
  const dir = tmpDir('engine');
  seed(dir);
  const b = await browser.open({ dataDir: dir, width: 1400, height: 900 });
  try {
    await b.waitFor(`window.__allmylifeImport && window.LLImport && window.__allmylifeUndo && document.querySelector('#lanes [data-ev="e1"]')`, 10000).catch(() => { throw new Error('the app or its import part did not load'); });
    // The photos and the sources, made in the page.
    await b.ev(`(async () => {
      const draw = (color, w, h) => new Promise((r) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.fillStyle = color; x.fillRect(0, 0, w, h); x.fillStyle = '#fff'; x.fillRect(4, 4, 10, 10); c.toBlob(r, 'image/jpeg', 0.9); });
      const one = await draw('#c0392b', 64, 48);
      const two = await draw('#2471a3', 48, 64);
      const three = await draw('#1e8449', 60, 40);
      const four = await draw('#b9770e', 40, 60);
      const records = ${JSON.stringify(RECORDS)};
      [one, two, three, four].forEach((x, i) => (records.media[i].size = x.size));
      const files = { 'export/posts/media/one_1000000001.jpg': one, 'export/posts/media/two_1000000002.jpg': two, 'export/photos/three_1000000003.jpg': three, 'export/photos/four_1000000004.jpg': four, 'export/posts/your_posts__check_ins__photos_and_videos_1.html': '<html></html>' };
      const asFiles = Object.entries(files).map(([p, v]) => { const f = new File([v], p.split('/').pop()); Object.defineProperty(f, 'webkitRelativePath', { value: p }); return f; });
      window.__t = { records, src: LLImport.memorySource('test', files), folder: LLImport.folderSource(asFiles) };
      return 1;
    })()`);

    // folderSource and memorySource list the same paths for the same files.
    const lists = await b.ev(`(async () => { const s = (l) => l.map((x) => x.path + ' ' + x.size).sort().join('|'); return [s(await __t.src.list()), s(await __t.folder.list())]; })()`);
    expect(lists[0] === lists[1] && lists[0].split('|').length === 5, `folderSource and memorySource list different files:\n    ${lists[0]}\n    ${lists[1]}`);

    // Date range and category filters (pure).
    const f = await b.ev(`(() => {
      const r = __t.records;
      const n = (o) => { const x = LLImport.filter(r, o); return [x.posts.length, x.media.length, x.reason]; };
      return {
        all: n({ categories: 'all' }), status: n({ categories: ['status'] }), none: n({ categories: [] }),
        march10: n({ categories: 'all', from: '2019-03-05', to: '2019-03' }), year: n({ categories: 'all', from: '2019', to: '2019' }),
        before: n({ categories: 'all', to: '2019-03-09' }), bad: n({ from: '2019-04', to: '2019-03' }), noMedia: n({ categories: 'all', mediaLayer: false }),
        range: LLImport.dayRange('2014-12', '2014-12'), feb: LLImport.dayRange('2016-02', '2016-02'),
      };
    })()`);
    // A post's pictures go with the post, never also onto the photos day (photo 1 is in an album too).
    expect(f.all[0] === 3 && f.all[1] === 2, `all categories: expected 3 posts and 2 loose photos (the post's own stay with it), got ${f.all}`);
    expect(f.status[0] === 1 && f.none[0] === 0, `the category filter is wrong: status ${f.status}, none ${f.none}`);
    expect(f.march10[0] === 1 && f.march10[1] === 2, `from 5 March to the end of March: expected 1 post and 2 photos, got ${f.march10}`);
    expect(f.year[0] === 3 && f.before[0] === 2 && f.before[1] === 0, `the date range is wrong: 2019 ${f.year}, up to 9 March ${f.before}`);
    expect(f.bad[2] === 'bad-range', `a range that ends before it starts was not refused: ${f.bad}`);
    expect(f.noMedia[1] === 0 && f.noMedia[0] === 3, `mediaLayer: false still chose photos for the photos layer: ${f.noMedia}`);
    expect(f.range.a === '2014-12-01' && f.range.b === '2014-12-31' && f.feb.b === '2016-02-29', `a month is not widened to its days: ${JSON.stringify(f.range)} ${JSON.stringify(f.feb)}`);

    // dryRun and a bad range change nothing.
    const stepsBefore = await b.ev('__allmylifeUndo.steps().past');
    const dry = await b.ev(`__allmylifeImport.run(__t.src, { records: __t.records, videos: false, categories: 'all', dryRun: true })`);
    expect(dry.ok && dry.plan.posts === 3 && dry.plan.memories === 3 && dry.plan.photos === 4, `the dry run planned ${JSON.stringify(dry.plan)}`);
    const pd = await b.ev(`(() => { const p = LLImport.plan(LLImport.filter(__t.records, { videos: false, categories: 'all' }), null); return [p.postDays.size, p.picDays.size, p.mediaDays.size, p.memories]; })()`);
    expect(pd.join() === '1,1,1,3', `the plan should have 1 posts day, 1 day of posts with pictures and 1 photos day (3 memories), got ${pd}`);
    const bad = await b.ev(`__allmylifeImport.run(__t.src, { records: __t.records, from: '2019-04', to: '2019-03' })`);
    expect(!bad.ok && bad.reason === 'bad-range', `a bad range gave ${bad.reason}`);
    expect((await imported(b)) === 0 && (await b.ev('__allmylifeUndo.steps().past')) === stepsBefore && photosIn(dir).length === 0, 'a dry run or a refused run changed the timeline or copied files');

    // The import.
    const r = await b.ev(`__allmylifeImport.run(__t.src, { records: __t.records, videos: false, categories: 'all' })`);
    expect(r.ok && !r.reason, `the import failed: ${r.reason}`);
    // 1 posts day (2 March); on the photos layer, the photo post's day and the photos day (10 March).
    expect(r.posts.added === 3 && r.posts.empty === 1 && r.made.postDays === 1 && r.made.mediaDays === 2, `expected 3 posts, 1 posts day and 2 photos-layer days, got ${JSON.stringify({ posts: r.posts, made: r.made })}`);
    expect(r.photos.copied === 4 && r.photos.failed === 0, `expected 4 photos copied, got ${JSON.stringify(r.photos)}`);
    expect((await b.ev('__allmylifeUndo.steps().past')) === stepsBefore + 1, 'the import was not exactly one Undo step');
    const files = photosIn(dir);
    expect(files.length === 8 && files.every((n) => /^fb[0-9a-f]{22}(\.thumb)?\.jpg$/.test(n)), `expected 4 photos and 4 thumbnails named from their content, found ${files.join(', ')}`);
    const d = await b.ev(`(() => { const d = __allmylifeUndo.data(); const evs = d.events.filter((e) => e.source); return { evs, layers: d.layers.filter((l) => evs.some((e) => e.layerId === l.id)).map((l) => ({ id: l.id, name: l.name, folded: l.folded })) }; })()`);
    const day = (part, dd, pics = false) => d.evs.find((e) => e.source.part === part && e.source.day === dd && !!e.source.pics === pics);
    const m2 = day('posts', '2019-03-02');
    const m10 = day('posts', '2019-03-10', true); // the photo post: a day of posts with pictures
    const media10 = day('media', '2019-03-10');
    expect(m2 && m10 && media10 && d.evs.length === 3 && !day('posts', '2019-03-10') && !day('posts', '2019-03-02', true), `the memories are not one per day per slot: ${d.evs.map((e) => `${e.source.part}${e.source.pics ? '+pics' : ''} ${e.source.day}`).join(', ')}`);
    const fbPosts = d.layers.find((l) => l.name === 'Facebook posts');
    const fbPhotos = d.layers.find((l) => l.name === 'Facebook photos');
    expect(d.layers.length === 2 && fbPosts && fbPhotos && m2.layerId === fbPosts.id && m10.layerId === fbPhotos.id && media10.layerId === fbPhotos.id, `text posts belong on Facebook posts, the photo post and loose photos on Facebook photos: ${JSON.stringify({ layers: d.layers, m2: m2.layerId, m10: m10.layerId, media10: media10.layerId })}`);
    expect(d.evs.every((e) => e.tags.join() === 'Facebook' && e.start === e.source.day && !e.end), 'an imported memory lacks its tag or its day');
    expect(m2.posts.length === 2 && m2.posts.every((p) => !(p.photos || []).length) && m2.posts[0].time < m2.posts[1].time && m2.posts[1].links[0].url === 'https://example.com/story', 'the posts of 2 March are wrong');
    expect(m2.notes === 'Morning walk by the lagoon\n\nWorth a read', `the words were not mirrored into notes: ${JSON.stringify(m2.notes)}`);
    expect(m2.title === 'Morning walk by the lagoon (+1)', `the title is ${JSON.stringify(m2.title)}`);
    expect(m10.photos.length === 2 && m10.posts[0].photos.length === 2 && m10.cover === m10.photos[0].id && m10.posts[0].place.name === 'Tarkwa Bay', 'the photo post lost its photos, cover or place');
    // The photos day holds only the loose photos: the album copy of the post's picture stays with its post.
    expect(media10.photos.length === 2 && !media10.posts && media10.photos.map((p) => p.key).sort().join() === 'fbm-1000000003,fbm-1000000004' && !media10.photos.some((p) => m10.photos.some((q) => q.file === p.file)), `the photos day should hold photos 3 and 4 only: ${JSON.stringify(media10.photos.map((p) => p.key))}`);
    expect(m10.photos.map((p) => p.key).sort().join() === 'fbm-1000000001,fbm-1000000002' && m10.photos.find((p) => p.album === 'Lagos weekend') && m10.photos.find((p) => p.cap === 'The jetty') && media10.photos.find((p) => p.cap === 'Boats') && [...m10.photos, ...media10.photos].every((p) => p.key && p.time), 'the photo extras (key, time, album, caption) are missing');
    expect(!/undefined|null/.test(JSON.stringify(d.evs.map((e) => e.posts || []))), 'a post holds an empty field that should have been left out');

    // Search finds a post's link; the day sheet lists the posts and hides the mirrored notes.
    await openCard(b, m2.id, 'kites');
    const card = await b.ev(`(() => { const p = document.querySelector('#daySheet'); return { posts: p.querySelectorAll('.ds-post').length, notes: p.querySelectorAll('.ds-notes').length, links: [...p.querySelectorAll('.ds-post a.ds-link')].map((a) => a.getAttribute('href')), text: p.querySelector('.ds-page').textContent }; })()`);
    expect(card.posts === 2, `the day sheet shows ${card.posts} posts, not 2`);
    expect(card.notes === 0, 'the day sheet repeats the posts as notes');
    expect(card.links.join() === 'https://example.com/story' && /9:15 am/.test(card.text) && /1:40 pm/.test(card.text), `the posts on the card are wrong: ${JSON.stringify(card)}`);
    // The photos day shares its mark with the day of the photo post (one mark per date and layer); search
    // still opens it (focusEvent finds a memory by data-evs too).
    await openCard(b, media10.id, media10.title);
    const mcard = await b.ev(`(() => { const p = document.querySelector('#daySheet'); return { sections: p.querySelectorAll('.ds-post').length, heads: [...p.querySelectorAll('.ds-kind span')].map((h) => h.textContent), thumbs: p.querySelectorAll('.ds-page [data-photo]').length }; })()`);
    expect(mcard.sections === 2 && mcard.heads.includes('Lagos weekend') && mcard.thumbs === 2, `the photos day is not grouped by album: ${JSON.stringify(mcard)}`);
    await b.click('#daySheet [data-ds-close]');

    // A second run adds nothing and makes no Undo step.
    const steps1 = await b.ev('__allmylifeUndo.steps().past');
    const again = await b.ev(`__allmylifeImport.run(__t.src, { records: __t.records, videos: false, categories: 'all' })`);
    expect(again.ok && again.posts.added === 0 && again.posts.already === 3 && again.photos.copied === 0 && again.eventIds.length === 0 && again.plan.memories === 0 && again.plan.photos === 0, `a second run was not empty: ${JSON.stringify({ posts: again.posts, photos: again.photos, plan: again.plan, ids: again.eventIds })}`);
    expect((await b.ev('__allmylifeUndo.steps().past')) === steps1 && (await imported(b)) === 3, 'a second run changed the timeline');

    // A run whose posts now know their page on Facebook gives that link to the posts already in (one Undo step).
    const linked = await b.ev(`__allmylifeImport.run(__t.src, { records: { ...__t.records, posts: __t.records.posts.map((p, i) => ({ ...p, url: i === 0 ? 'https://www.facebook.com/dyi/l/?l=t1&s=518' : i === 1 ? 'javascript:alert(1)' : '' })) }, videos: false, categories: 'all' })`);
    const urls = await b.ev(`__allmylifeUndo.data().events.flatMap((e) => (e.posts || []).map((p) => p.url || ''))`);
    expect(linked.ok && linked.posts.added === 0 && urls.filter(Boolean).join() === 'https://www.facebook.com/dyi/l/?l=t1&s=518' && (await b.ev('__allmylifeUndo.steps().past')) === steps1 + 1, `a later run did not add the post's link once: ${JSON.stringify({ urls, posts: linked.posts })}`);
    await b.ev('Promise.resolve(__allmylifeUndo.undo()).then(() => 1)');
    expect(!(await b.ev(`__allmylifeUndo.data().events.some((e) => (e.posts || []).some((p) => p.url))`)), 'Undo did not take the link away again');

    // A post you deleted in the day sheet, or a picture you took off a post, isn't brought back by a
    // later import (the file's removedImports, set here as the sheet sets it); it is counted instead.
    await b.ev(`__allmylifeUndo.change((d) => {
      const day = (dd) => d.events.find((e) => e.source && e.source.part === 'posts' && e.source.day === dd); // 10 March: the pics day
      const m2 = day('2019-03-02');
      const m10 = day('2019-03-10');
      const post = m2.posts.shift();
      const ph = m10.photos.shift();
      m10.posts[0].photos = m10.posts[0].photos.filter((id) => id !== ph.id);
      d.removedImports = { posts: [post.key], media: [], postMedia: [ph.key] };
    }, 'Delete a post'); 1`);
    const steps2 = await b.ev('__allmylifeUndo.steps().past');
    const skip = await b.ev(`__allmylifeImport.run(__t.src, { records: __t.records, videos: false, categories: 'all' })`);
    const after = await b.ev(`(() => { const d = __allmylifeUndo.data(); const day = (part, dd) => d.events.find((e) => e.source && e.source.part === part && e.source.day === dd);
      return { m2: day('posts', '2019-03-02').posts.length, m10: [day('posts', '2019-03-10').photos.length, day('posts', '2019-03-10').posts[0].photos.length, !!day('posts', '2019-03-10').source.pics], media: day('media', '2019-03-10').photos.length }; })()`);
    expect(skip.ok && skip.posts.added === 0 && skip.posts.removed === 1 && skip.posts.already === 2 && skip.photos.copied === 0, `a run after deleting a post brought something back: ${JSON.stringify({ posts: skip.posts, photos: skip.photos })}`);
    expect(after.m2 === 1 && after.m10.join() === '1,1,true' && after.media === 2 && (await b.ev('__allmylifeUndo.steps().past')) === steps2, `a deleted post or removed picture came back: ${JSON.stringify(after)}`);
    const pure2 = await b.ev(`LLImport.plan(LLImport.filter(__t.records, { videos: false, categories: 'all' }), LLImport.index(__allmylifeUndo.data().events, { posts: [], media: ['fbm-1000000003'] }))`);
    expect(pure2.removed === 0 && pure2.mediaAlready === 2 && pure2.mediaRemoved === 0, `a picture still on the photos layer should count as already in, not removed: ${JSON.stringify({ removed: pure2.removed, mediaAlready: pure2.mediaAlready, mediaRemoved: pure2.mediaRemoved })}`);
    await b.ev('Promise.resolve(__allmylifeUndo.undo()).then(() => 1)');
    expect(!(await b.ev('__allmylifeUndo.data().removedImports')), 'Undo did not forget the deleted post');

    // Undo removes everything; Redo brings it back.
    await b.ev('Promise.resolve(__allmylifeUndo.undo()).then(() => 1)');
    expect((await imported(b)) === 0 && !(await b.ev(`__allmylifeUndo.data().layers.some((l) => /^Facebook/.test(l.name))`)), 'Undo left part of the import');
    await b.ev('Promise.resolve(__allmylifeUndo.redo()).then(() => 1)');
    expect((await imported(b)) === 3, 'Redo did not bring the import back');

    // Reopening keeps the posts and the source, and the file says version 3.
    await b.ev('__allmylifeUndo.save()');
    const saved = require('./pics-view.cjs').oldShape(JSON.parse(fs.readFileSync(path.join(dir, 'allmylife.json'), 'utf8')), dir);
    expect(saved.version === 3 && saved.events.filter((e) => e.source).length === 3, 'the saved file lacks the import or version 3');
    expect(!('posts' in saved.events.find((e) => e.id === 'e1')) && !('source' in saved.events.find((e) => e.id === 'e1')) && !('videos' in saved.events.find((e) => e.id === 'e1')), 'an ordinary memory gained empty import fields');
    await b.reload();
    await b.waitFor(`window.__allmylifeUndo && __allmylifeUndo.data()`, 8000);
    const back = await b.ev(`__allmylifeUndo.data().events.filter((e) => e.source).map((e) => ({ s: e.source, posts: (e.posts || []).length, photos: e.photos.length }))`);
    expect(back.length === 3 && back.reduce((n, e) => n + e.posts, 0) === 3 && back.every((e) => e.s.kind === 'facebook'), `after reopening: ${JSON.stringify(back)}`);

    // A crafted file is repaired as section 5.1 says.
    await b.stopServer();
    const xss = '"><img src=x onerror="window.__xss=1">';
    fs.writeFileSync(path.join(dir, 'allmylife.json'), JSON.stringify({
      app: 'AllMyLife', version: 3, updatedAt: 'crafted',
      settings: { tourDone: true, seenVersion: VERSION, photoPosts: true }, // posts already sorted: only the repair is checked here
      layers: [{ id: 'l1', name: 'Events', color: '#e2a614', kind: 'moment' }],
      events: [
        {
          id: 'c1', layerId: 'l1', title: 'Crafted', start: '2019-03-02', tags: ['Facebook'],
          source: { kind: 'facebook', part: 'posts', day: '2019-03-02' },
          photos: [{ id: `ph${xss}`, file: 'abcdef0001.jpg', thumb: 'abcdef0001.thumb.jpg', w: 10, h: 10, key: 'bad key', time: 'yesterday', cap: 'c'.repeat(3000), album: 'a'.repeat(200), story: 'yes' }],
          videos: [
            { id: 'v1', file: 'not a video.mp4' },
            { id: `v${xss}`, file: 'abcdef0002.mp4', poster: 'abcdef0002.jpg', w: 99999, h: -4, dur: 1.234, size: -5, story: true },
          ],
          posts: [{
            id: `p${xss}`, key: 'fbp-ok-1', time: '2019-03-02T21:05:30', cat: 'Not A Category', title: 't'.repeat(300), text: 'hello', item: '', with: 7,
            links: [{ url: `https://example.com/${'a'.repeat(3000)}`, label: 'long' }, { url: 'javascript:alert(1)', label: 'bad' }, { url: 'https://ok.example/', label: 'x'.repeat(400) }],
            place: { name: 'Tarkwa Bay', lat: 6.4, lon: 3.39, cc: 'NG' },
            photos: [`ph${xss}`, 'missing', `ph${xss}`], videos: [`v${xss}`, 'v1'],
          }],
        },
        { id: 'c2', layerId: 'l1', title: 'Bad source', start: '2019-03-03', source: { kind: 'Face book', part: 'posts', day: '2019-03-03' } },
        { id: 'c3', layerId: 'l1', title: 'Bad day', start: '2019-03-03', source: { kind: 'facebook', part: 'media', day: '2019-02-30' } },
      ],
    }));
    await b.startServer();
    await b.reload();
    await b.waitFor(`window.__allmylifeUndo && __allmylifeUndo.data().events.length === 3`, 8000).catch(() => { throw new Error('the crafted file did not open'); });
    const c = await b.ev(`__allmylifeUndo.data().events`);
    const c1 = c.find((e) => e.id === 'c1');
    const [ph] = c1.photos;
    const p = c1.posts[0];
    const ID = /^[A-Za-z0-9_-]{1,64}$/;
    expect(ID.test(ph.id) && !('key' in ph) && !('time' in ph) && ph.cap.length === 2000 && ph.album.length === 120 && !('story' in ph), `a photo's extras were not repaired: ${JSON.stringify({ ...ph, cap: ph.cap.length, album: (ph.album || '').length })}`);
    expect(c1.videos.length === 1 && ID.test(c1.videos[0].id) && c1.videos[0].poster === '' && c1.videos[0].w === 20000 && c1.videos[0].h === 0 && c1.videos[0].dur === 1.2 && c1.videos[0].size === 0 && c1.videos[0].story === true, `the videos were not repaired: ${JSON.stringify(c1.videos)}`);
    expect(ID.test(p.id) && p.cat === 'other' && p.title.length === 200 && !('with' in p) && !('item' in p), `the post was not repaired: ${JSON.stringify({ id: p.id, cat: p.cat, title: p.title.length, with: p.with })}`);
    expect(p.links.length === 1 && p.links[0].url === 'https://ok.example/' && p.links[0].label.length === 300, `the post's links were not repaired: ${JSON.stringify(p.links)}`);
    expect(p.place && p.place.cc === 'NG' && p.place.lat === 6.4, `the post's place was not repaired: ${JSON.stringify(p.place)}`);
    expect(p.photos.join() === ph.id && p.videos.join() === c1.videos[0].id, `the post's photos and videos don't point at the memory's own: ${JSON.stringify({ photos: p.photos, videos: p.videos })}`);
    expect(!c.find((e) => e.id === 'c2').source && !c.find((e) => e.id === 'c3').source && c1.source.day === '2019-03-02', 'a bad source was kept');
    expect(!(await b.ev('window.__xss')), 'script hidden in a crafted file ran');
    await openCard(b, 'c1', 'Crafted');
    expect(await b.ev(`document.querySelectorAll('#daySheet .ds-post').length === 1 && !document.querySelector('[href^="javascript:" i]')`), 'the crafted post is not shown safely in the day sheet');
    await b.click('#daySheet [data-ds-close]');
    expect(!(await b.ev('window.__xss')), 'script hidden in a crafted file ran on its card');
    expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ')}`);
  } finally {
    await b.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

// ───────────────────────────────────────────── part 1b: what goes wrong (each once reported wrongly)
async function failures(browser) {
  const dir = tmpDir('failures');
  seed(dir);
  const b = await browser.open({ dataDir: dir, width: 1200, height: 800 });
  try {
    await b.waitFor(`window.__allmylifeImport && window.LLImport && window.__allmylifeUndo && document.querySelector('#lanes [data-ev="e1"]')`, 10000).catch(() => { throw new Error('the app or its import part did not load'); });
    await b.ev(`(async () => {
      const draw = (color) => new Promise((r) => { const c = document.createElement('canvas'); c.width = 40; c.height = 30; const x = c.getContext('2d'); x.fillStyle = color; x.fillRect(0, 0, 40, 30); c.toBlob(r, 'image/jpeg', 0.9); });
      const pic = await draw('#8e44ad');
      const media = (key, path) => ({ key, type: 'photo', path, size: pic.size, time: '2019-05-01T10:00:00', day: '2019-05-01', taken: null, album: { key: '', name: '', kind: 'none' }, caption: '', story: false, postKey: 'fbp-twin-1' });
      const post = (key, day, text, keys) => ({ key, time: day + 'T10:00:00', day, cat: keys.length ? 'photos' : 'status', by: 'layout', title: '', text, links: [], media: keys, place: null, item: '', with: '', event: null, edited: null });
      const report = { pages: [], zone: '', merged: 0, missingFiles: 0, notInBackup: 0, undated: 0, warnings: [] };
      // The same picture twice in a backup, under two Facebook numbers.
      const twins = { ok: true, problem: '', format: 'html', albums: [], report,
        posts: [post('fbp-twin-1', '2019-05-01', 'The same picture twice', ['fbm-2000000001', 'fbm-2000000002'])],
        media: [media('fbm-2000000001', 'x/posts/media/a_2000000001.jpg'), media('fbm-2000000002', 'x/posts/media/b_2000000002.jpg')] };
      const files = { 'x/posts/media/a_2000000001.jpg': pic, 'x/posts/media/b_2000000002.jpg': pic };
      // A source that is slow to hand over its files, so a run can be caught halfway.
      const mem = LLImport.memorySource('t', files);
      const slow = { ...mem, file: (p) => new Promise((r) => setTimeout(() => r(mem.file(p)), 600)) };
      const words = { ok: true, problem: '', format: 'html', albums: [], report, media: [], posts: [post('fbp-words-1', '2019-06-01', 'Only words', [])] };
      const photo = { ...twins, posts: [post('fbp-one-1', '2019-07-01', 'One photo', ['fbm-2000000003'])], media: [{ ...media('fbm-2000000003', 'x/posts/media/a_2000000001.jpg'), day: '2019-07-01', time: '2019-07-01T10:00:00' }] };
      window.__f = { twins, src: mem, slow, words, photo };
      return 1;
    })()`);

    // The same picture under two numbers is stored once, keeps both numbers, and a second run changes nothing.
    const first = await b.ev(`__allmylifeImport.run(__f.src, { records: __f.twins, categories: 'all' })`);
    // The post has pictures: one day of posts with pictures on the photos layer, and no separate photos day.
    expect(first.ok && first.made.postDays === 0 && first.made.mediaDays === 1 && first.photos.copied + first.photos.reused === 2, `the twin pictures: ${JSON.stringify({ ok: first.ok, reason: first.reason, made: first.made, photos: first.photos })}`);
    const twin = await b.ev(`__allmylifeUndo.data().events.filter((e) => e.source && e.source.day === '2019-05-01').map((e) => ({ part: e.source.part, pics: !!e.source.pics, photos: e.photos.map((p) => [p.key, ...(p.keys || [])]), post: e.posts ? e.posts[0].photos : null }))`);
    const postDay = twin.find((e) => e.part === 'posts' && e.pics);
    expect(twin.length === 1 && postDay && postDay.photos.length === 1 && postDay.photos[0].join() === 'fbm-2000000001,fbm-2000000002' && postDay.post.length === 1, `the twin pictures are stored as ${JSON.stringify(twin)}`);
    const steps = await b.ev('__allmylifeUndo.steps().past');
    const again = await b.ev(`__allmylifeImport.run(__f.src, { records: __f.twins, categories: 'all' })`);
    expect(again.ok && again.extended.days === 0 && again.plan.memories === 0 && (await b.ev('__allmylifeUndo.steps().past')) === steps, `a second run of the twin pictures changed something: ${JSON.stringify({ plan: again.plan, extended: again.extended })}`);
    // The keys survive reopening the file.
    await b.ev('__allmylifeUndo.save()');
    const saved = require('./pics-view.cjs').oldShape(JSON.parse(fs.readFileSync(path.join(dir, 'allmylife.json'), 'utf8')), dir);
    expect(saved.events.some((e) => e.photos && e.photos.some((p) => (p.keys || []).join() === 'fbm-2000000002')), 'the second number of a picture was not saved');

    // A second run while one is going is 'busy', and cancel still stops the first.
    const busy = await b.ev(`(async () => {
      const a = __allmylifeImport.run(__f.slow, { records: __f.photo, categories: 'all' });
      await new Promise((r) => setTimeout(r, 100));
      const second = await __allmylifeImport.run(__f.slow, { records: __f.photo, categories: 'all' });
      __allmylifeImport.cancel();
      const firstRun = await a;
      return { second: second.reason, cancelled: firstRun.cancelled, ok: firstRun.ok, inTimeline: __allmylifeUndo.data().events.some((e) => e.source && e.source.day === '2019-07-01') };
    })()`);
    expect(busy.second === 'busy' && busy.cancelled && !busy.ok && !busy.inTimeline, `a second run during an import: ${JSON.stringify(busy)}`);

    // Pure parts: the size estimate counts bytes and words twice; a day keeps at most 200 videos.
    const pure = await b.ev(`(() => {
      const text = '\u0639'.repeat(1000); // Arabic: 2 bytes each in the file
      const est = LLImport.plan({ posts: [{ key: 'k', day: '2019-01-01', text, title: '', links: [], media: [] }], media: [], byKey: new Map() }, null).json;
      const n = LLImport.MAX_DAY_VIDEOS + 5;
      const vids = Array.from({ length: n }, (_, i) => ({ key: 'fbm-' + (3000000000 + i), type: 'video', path: 'v' + i, size: 1, time: '2019-02-02T10:00:00', day: '2019-02-02', album: { kind: 'none' }, caption: '', story: false }));
      const stored = new Map(vids.map((v, i) => [v.key, { kind: 'video', rec: { id: 'v' + i, file: 'fb' + String(i).padStart(22, '0') + '.mp4', poster: '', w: 1, h: 1, dur: 1, size: 1 } }]));
      const data = { layers: [], events: [] };
      let k = 0;
      const made = LLImport.build(data, { posts: [], media: vids, byKey: new Map(vids.map((v) => [v.key, v])) }, stored, { categories: 'all' }, { uid: () => 'id' + ++k, now: () => '2026-01-01T00:00:00.000Z' });
      // What is counted as added is what was put on a memory: not what a full day left out.
      const posts = Array.from({ length: LLImport.MAX_DAY_POSTS + 3 }, (_, i) => ({ key: 'fbp-many-' + i, time: '2019-02-03T10:00:00', day: '2019-02-03', cat: 'photos', title: '', text: '', links: [], media: ['fbm-' + (4000000000 + i)] }));
      const pics = posts.map((p) => ({ key: p.media[0], type: 'photo', path: 'p', size: 1, time: p.time, day: p.day, postKey: p.key }));
      const had = new Map(pics.map((m, i) => [m.key, { kind: 'photo', rec: { id: 'p' + i, file: 'f' + i + '.jpg', thumb: '', w: 1, h: 1 } }]));
      const full = LLImport.build({ layers: [], events: [] }, { posts, media: [], byKey: new Map(pics.map((m) => [m.key, m])) }, had, {}, { uid: () => 'id' + ++k, now: () => '2026-01-01T00:00:00.000Z' });
      return { est, videos: data.events[0].videos.length, dayFull: made.dayFull, max: LLImport.MAX_DAY_VIDEOS, put: [made.made.videos, made.made.photos, full.made.photos, full.dayFull, LLImport.MAX_DAY_POSTS] };
    })()`);
    expect(pure.est >= 4000, `the size estimate of 1,000 Arabic letters is ${pure.est} bytes (they take 4,000 in the file)`);
    expect(pure.videos === pure.max && pure.dayFull === 5, `a day with too many videos: ${JSON.stringify(pure)}`);
    expect(pure.put[0] === pure.max && pure.put[1] === 0 && pure.put[2] === pure.put[4] && pure.put[3] === 3, `the pictures and videos counted as added: ${JSON.stringify(pure.put)}`);

    // A newer download writes the same posts differently (a headline where there was none, a word
    // edited, a link post's picture added): the posts are matched as already in, not added again.
    const twins = await b.ev(`(() => {
      const long = 'We drove up the coast road all the way to the lighthouse and back before the rain came';
      // Facebook writes another address for the same post in every download.
      const at = (n, key) => 'https://www.facebook.com/maya.okafor/l/?l=' + n + key + '&s=518';
      const ev = { id: 'tw', start: '2015-06-01', source: { kind: 'facebook', part: 'posts', day: '2015-06-01' }, videos: [],
        photos: [{ id: 'ph1', key: 'fbm-1000000001' }],
        posts: [
          { key: 'fbp-old1-7', time: '2015-06-01T10:00:07', title: '', text: 'Off to the beach' },
          { key: 'fbp-old2-65', time: '2015-06-01T11:01:05', title: '', text: long + ' (edited)' },
          { key: 'fbp-old3-122', time: '2015-06-01T12:02:02', title: 'shared a link.', text: '', links: [{ url: 'https://example.com/a', label: '' }] },
          { key: 'fbp-old4-183', time: '2015-06-01T13:03:03', title: '', text: 'Sunset', photos: ['ph1'] },
          { key: 'fbp-old5-244', time: '2015-06-01T14:04:04', title: '', text: 'Same words twice' },
        ] };
      const ig = { id: 'ig', start: '2015-06-02', source: { kind: 'instagram', part: 'posts', day: '2015-06-02' }, photos: [], videos: [], posts: [{ key: 'igp-x-305', time: '2015-06-02T15:05:05', text: 'Shared everywhere' }] };
      const post = (key, time, title, text, extra) => ({ key, time, day: time.slice(0, 10), cat: 'status', title, text, links: [], media: [], url: at('second', key), ...extra });
      for (const p of ev.posts) p.url = at('first', p.key);
      const posts = [
        post('fbp-new1-7', '2015-06-01T10:00:07', 'updated his status.', 'Off to the beach'),
        post('fbp-new2-65', '2015-06-01T11:01:05', 'updated his status.', long),
        post('fbp-new3-122', '2015-06-01T12:02:02', 'updated his status.', '', { links: [{ url: 'https://example.com/a' }] }),
        post('fbp-new4-183', '2015-06-01T13:03:03', 'added 2 new photos.', 'Sunset', { media: ['fbm-1000000001', 'fbm-1000000002'] }),
        post('fbp-new5-244', '2015-06-01T14:04:04', 'updated his status.', 'Same words twice'),
        post('fbp-new6-244', '2015-06-01T14:19:04', 'updated his status.', 'Same words twice'),
        post('fbp-new7-7', '2015-06-01T10:15:07', 'updated his status.', 'Something else entirely'),
        post('fbp-new8-305', '2015-06-02T15:05:05', 'updated his status.', 'Shared everywhere'),
        post('fbp-old1-7', '2015-06-01T10:00:07', '', 'Off to the beach'), // matches by key: new1 can't take it
      ];
      const byKey = new Map([['fbm-1000000002', { key: 'fbm-1000000002', type: 'photo', path: 'p2.jpg', size: 1 }]]);
      const p = LLImport.plan({ posts, media: [], byKey }, LLImport.index([ev, ig], null));
      return { added: p.posts.map((x) => x.key).sort(), already: p.already, topUp: p.topUp.map((t) => [t.post.key, t.media]) };
    })()`);
    expect(twins.already === 5 && twins.added.join() === 'fbp-new1-7,fbp-new6-244,fbp-new7-7,fbp-new8-305' && JSON.stringify(twins.topUp) === '[["fbp-old4-183",["fbm-1000000002"]]]',
      `posts written differently by a newer download: ${JSON.stringify(twins)}`);
    // Two different X posts (their own addresses differ) a day apart, same seconds in the quarter hour and
    // the same first 40 letters, are two posts; the same post (same address) is one.
    const xTwins = await b.ev(`(() => {
      const words = 'Watching the match with everyone at the club tonight, what a game';
      const ev = { id: 'xt', start: '2016-03-01', source: { kind: 'x', part: 'posts', day: '2016-03-01' }, photos: [], videos: [],
        posts: [{ key: 'xp-111-65', time: '2016-03-01T20:01:05', title: '', text: words + ' (first)', url: 'https://x.com/i/web/status/111' }] };
      const post = (key, time, text, url) => ({ key, time, day: time.slice(0, 10), cat: 'status', title: '', text, links: [], media: [], url });
      const other = LLImport.plan({ posts: [post('xp-222-65', '2016-03-02T20:16:05', words + ' (second)', 'https://x.com/i/web/status/222')], media: [], byKey: new Map() }, LLImport.index([ev], null));
      const same = LLImport.plan({ posts: [post('xp-111b-65', '2016-03-02T20:16:05', words + ' (first, edited)', 'https://x.com/i/web/status/111')], media: [], byKey: new Map() }, LLImport.index([ev], null));
      return { other: [other.posts.length, other.already], same: [same.posts.length, same.already] };
    })()`);
    expect(xTwins.other.join() === '1,0' && xTwins.same.join() === '0,1', `X posts with their own addresses: ${JSON.stringify(xTwins)}`);

    // A refused video upload reaches the page with its status, not as "no answer" (0).
    const refused = await b.ev(`(async () => {
      const status = (p) => p.then(() => 200, (e) => e.status);
      const big = new Blob([new Uint8Array(20 * 1024 * 1024)], { type: 'video/mp4' });
      return [await status(LLImport.putVideo('NOT-A-NAME.mp4', big)), await status(LLImport.putVideo('fb0123456789abcdef0123.mp4', big))];
    })()`);
    expect(refused[0] === 400 && refused[1] === 415, `refused video uploads answered ${refused.join(' and ')} (expected 400 and 415)`);

    // Two videos of one size with the same first and last megabyte (a damaged copy and its good original) are two
    // files: the second isn't taken for the first, and each is found again as itself. The damaged one comes first.
    const clip = fs.readFileSync(path.join(__dirname, 'fixtures', 'plays.mp4')).toString('base64');
    const twoVideos = await b.ev(`(async () => {
      const MB = 1024 * 1024;
      const base = Uint8Array.from(atob('${clip}'), (c) => c.charCodeAt(0));
      // The clip and an empty ("free") box, 6 MB in all; the damaged one differs by a byte at 4.5 MB.
      const make = (damaged) => { const box = new Uint8Array(6 * MB - base.length); new DataView(box.buffer).setUint32(0, box.length); box.set([0x66, 0x72, 0x65, 0x65], 4); if (damaged) box[4.5 * MB - base.length] = 1; return new Blob([base, box], { type: 'video/mp4' }); };
      const bad = make(true);
      const good = make(false);
      const src = LLImport.memorySource('v', { 'v/bad.mp4': bad, 'v/good.mp4': good });
      const media = (n, path) => ({ key: 'fbm-500000000' + n, type: 'video', path, size: 6 * MB, time: '2019-08-0' + n + 'T10:00:00', day: '2019-08-0' + n, taken: null, album: { key: '', name: '', kind: 'none' }, caption: '', story: false });
      const records = (...m) => ({ ok: true, problem: '', format: 'html', albums: [], posts: [], media: m, report: { pages: [], zone: '', merged: 0, missingFiles: 0, notInBackup: 0, undated: 0, warnings: [] } });
      const run = (...m) => __allmylifeImport.run(src, { records: records(...m), categories: 'all' });
      const first = await run(media(1, 'v/bad.mp4'));
      const second = await run(media(1, 'v/bad.mp4'), media(2, 'v/good.mp4'));
      const third = await run(media(1, 'v/bad.mp4'), media(2, 'v/good.mp4'));
      const files = __allmylifeUndo.data().events.filter((e) => e.source && /^2019-08/.test(e.source.day)).sort((x, y) => x.source.day.localeCompare(y.source.day)).map((e) => (e.videos || []).map((v) => v.file).join());
      const rows = Array.from(await Promise.all(files.map(async (f) => new Uint8Array(await (await fetch('photos/' + f, { cache: 'no-store' })).arrayBuffer())[4.5 * MB])));
      // Copied again (nothing on the timeline to skip them): both are reused, and nothing new is stored.
      const planned = { files: new Map([media(1, 'v/bad.mp4'), media(2, 'v/good.mp4')].map((m) => [m.key, m])) };
      const host = { head: async (n) => (await fetch('photos/' + n, { method: 'HEAD' })).ok, putPhoto: (n, blob, type) => fetch('api/photos/' + n, { method: 'PUT', headers: { 'Content-Type': type }, body: blob }) };
      const again = await LLImport.copy(src, planned, {}, host);
      // A video added by hand is named the same way (app.js asks mediaId), and Cancel stops a comparison.
      const byHand = [await LLImport.mediaId(bad, 'video'), await LLImport.mediaId(good, 'video')];
      const ctl = new AbortController();
      const stop = LLImport.mediaId(good, 'video', { signal: ctl.signal }).then(() => 'not stopped', (e) => (e.aborted ? 'stopped' : e.message));
      ctl.abort();
      return { runs: [first.videos.copied, second.videos.copied, second.videos.reused, third.plan.memories, third.videos.copied], files, rows, again: [again.videos.reused, again.videos.copied, [...again.stored.values()].map((s) => s.rec.file)], byHand, stop: await stop };
    })()`);
    const [badFile, goodFile] = twoVideos.files;
    expect(twoVideos.runs.join() === '1,1,0,0,0' && /^fb[0-9a-f]{22}\.mp4$/.test(badFile) && /^fbv[0-9a-f]{22}\.mp4$/.test(goodFile) && twoVideos.rows.join() === '1,0', `two videos that differ only in the middle: ${JSON.stringify(twoVideos)}`);
    expect(twoVideos.again[0] === 2 && twoVideos.again[1] === 0 && twoVideos.again[2].join() === [badFile, goodFile].join(), `the two videos copied again: ${JSON.stringify(twoVideos.again)}`);
    expect(twoVideos.byHand.join('.mp4,') + '.mp4' === [badFile, goodFile].join() && twoVideos.stop === 'stopped', `naming a video added by hand, and Cancel: ${JSON.stringify([twoVideos.byHand, twoVideos.stop])}`);
    // Two imports at the same moment (two windows) that both find the short name free: each keeps its own video, and
    // copied again both are found. Then the file with the whole-file name is damaged on the disk: the good original is
    // stored beside it, once, and the damaged one stays.
    const race = `(async () => {
      const MB = 1024 * 1024;
      const base = Uint8Array.from(atob('${clip}'), (c) => c.charCodeAt(0));
      const make = (mark) => { const box = new Uint8Array(3 * MB - base.length); new DataView(box.buffer).setUint32(0, box.length); box.set([0x66, 0x72, 0x65, 0x65], 4); box[1.5 * MB - base.length] = mark; return new Blob([base, box], { type: 'video/mp4' }); };
      const src = LLImport.memorySource('v', { 'v/1.mp4': make(1), 'v/2.mp4': make(2) });
      const head = async (n) => (await fetch('photos/' + n, { method: 'HEAD' })).ok;
      const host = { head, putPhoto: (n, blob, type) => fetch('api/photos/' + n, { method: 'PUT', headers: { 'Content-Type': type }, body: blob }) };
      const one = async (n) => { const m = { key: 'v' + n, type: 'video', path: 'v/' + n + '.mp4', size: 3 * MB }; const r = await LLImport.copy(src, { files: new Map([[m.key, m]]) }, {}, host); const { rec } = r.stored.get(m.key); return { n, did: [r.videos.copied, r.videos.reused, r.videos.failed].join(), file: rec.file, still: await head(rec.poster) && rec.poster.split('.')[0] === rec.id, mark: new Uint8Array(await (await fetch('photos/' + rec.file, { cache: 'no-store' })).arrayBuffer())[1.5 * MB] }; };
      const real = window.fetch;
      let asked = 0;
      let go;
      const both = new Promise((r) => (go = r));
      if (window.__hold) window.fetch = async (u, o) => { const r = await real(u, o); if (o && o.method === 'HEAD' && /^photos\\/fb[0-9a-f]{22}\\.mp4$/.test(u)) { if (++asked >= 2) go(); await both; } return r; };
      try { return await Promise.all([one(1), one(2)]); } finally { window.fetch = real; }
    })()`;
    await b.ev('window.__hold = true');
    const atOnce = await b.ev(race);
    await b.ev('window.__hold = false');
    const names = atOnce.map((x) => x.file);
    expect(atOnce.every((x) => x.did === '1,0,0' && x.still && x.mark === x.n) && names.filter((n) => /^fb[0-9a-f]{22}\.mp4$/.test(n)).length === 1 && names.filter((n) => /^fbv[0-9a-f]{22}\.mp4$/.test(n)).length === 1, `two imports at once: ${JSON.stringify(atOnce)}`);
    const later = await b.ev(race);
    expect(later.every((x, i) => x.did === '0,1,0' && x.file === names[i]), `the same two copied again: ${JSON.stringify(later)}`);
    const wholeName = names.find((n) => n.startsWith('fbv'));
    const onDisk = path.join(dir, 'photos', wholeName);
    const spoilt = fs.readFileSync(onDisk);
    spoilt[1.5 * 1024 * 1024 + 9] ^= 0xff;
    fs.writeFileSync(onDisk, spoilt);
    const mended = [await b.ev(race), await b.ev(race)];
    const which = names.indexOf(wholeName);
    expect(mended.map((r) => r[which]).every((x, i) => x.did === (i ? '0,1,0' : '1,0,0') && x.file === wholeName.replace('.', 'x2.') && x.still) && mended.every((r) => r[1 - which].did === '0,1,0') && fs.readFileSync(onDisk).equals(spoilt), `a good video over a damaged one with its whole-file name: ${JSON.stringify(mended)}`);
    expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ')}`);

    // With AllMyLife's server gone: the copy stops ('server-gone') before any memory is made, and an
    // import with nothing to copy says its memories are not saved ('not-saved') but keeps them.
    await b.stopServer();
    const gone = await b.ev(`__allmylifeImport.run(__f.src, { records: __f.photo, categories: 'all' })`);
    expect(!gone.ok && gone.reason === 'server-gone' && !(await b.ev(`__allmylifeUndo.data().events.some((e) => e.source && e.source.day === '2019-07-01')`)), `an import with the server gone gave ${JSON.stringify({ ok: gone.ok, reason: gone.reason })}`);
    const unsaved = await b.ev(`__allmylifeImport.run(__f.src, { records: __f.words, categories: 'all' })`);
    expect(!unsaved.ok && unsaved.reason === 'not-saved' && unsaved.posts.added === 1 && (await b.ev(`__allmylifeUndo.data().events.some((e) => e.source && e.source.day === '2019-06-01')`)), `an import that could not be saved gave ${JSON.stringify({ ok: unsaved.ok, reason: unsaved.reason, added: unsaved.posts.added })}`);
  } finally {
    await b.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

// ───────────────────────────────────────────── part 1c: posts with pictures move to the photos layer (1.15.0)
// A timeline imported before 1.15.0: on 5 January 2020 a posts day holds a text post and a photo post, and
// the photos day of that date holds the same picture (Facebook keeps it in an album too). On 6 January the
// photos day also holds a picture of its own, so it stays.
const PIC = (n) => `fb${String(n).padStart(22, 'a')}`;
function oldStyle() {
  const ph = (n, key) => ({ id: `x${n}`, file: `${PIC(n)}.jpg`, thumb: `${PIC(n)}.thumb.jpg`, w: 40, h: 30, key, time: '2020-01-05T10:00:00' });
  const day = (id, layerId, part, d, extra) => ({ id, layerId, title: '', start: d, notes: '', tags: ['Facebook'], photos: [], source: { kind: 'facebook', part, day: d }, ...extra });
  return {
    layers: [
      { id: 'l1', name: 'Events', icon: '⭐', glyph: 'star', color: '#e2a614', kind: 'moment' },
      { id: 'lp', name: 'Facebook posts', icon: '💬', color: '#3b5998', kind: 'moment', from: 'facebook:posts' },
      { id: 'lm', name: 'Facebook photos', icon: '📷', glyph: 'camera', color: '#6d84b4', kind: 'moment', from: 'facebook:media' },
    ],
    events: [
      { id: 'e1', layerId: 'l1', title: 'Seed memory', start: '2019-01-05' },
      day('p5', 'lp', 'posts', '2020-01-05', {
        photos: [ph(1, 'fbm-5000000001')],
        posts: [
          { id: 'p1', key: 'fbp-old-1', time: '2020-01-05T09:00:00', cat: 'status', title: '', text: 'Just words' },
          { id: 'p2', key: 'fbp-old-2', time: '2020-01-05T10:00:00', cat: 'photos', title: '', text: 'A picture at the lake', photos: ['x1'] },
        ],
      }),
      day('m5', 'lm', 'media', '2020-01-05', { photos: [ph(1, 'fbm-5000000009')] }),
      day('p6', 'lp', 'posts', '2020-01-06', { photos: [ph(2, 'fbm-6000000001')], posts: [{ id: 'p1', key: 'fbp-old-3', time: '2020-01-06T09:00:00', cat: 'photos', title: '', text: 'Snow', photos: ['x2'] }] }),
      day('m6', 'lm', 'media', '2020-01-06', { photos: [ph(2, 'fbm-6000000009'), ph(3, 'fbm-6000000003')] }),
    ],
  };
}

async function photoPosts(browser) {
  const dir = tmpDir('photoposts');
  // (c) The start-up move: an older file (no settings.photoPosts) with posts with pictures on its posts days.
  const old = oldStyle();
  fs.writeFileSync(path.join(dir, 'allmylife.json'), JSON.stringify({
    app: 'AllMyLife', version: 3, updatedAt: 'seed',
    settings: { name: 'Sample', birth: '1990-06-01', theme: 'auto', tourDone: true, seenVersion: VERSION },
    layers: old.layers, events: old.events,
  }));
  const b = await browser.open({ dataDir: dir, width: 1400, height: 900 });
  try {
    await b.waitFor(`window.LLImport && window.__allmylifeUndo && document.querySelector('#lanes [data-ev="e1"]')`, 10000).catch(() => { throw new Error('the app did not load'); });

    // (b) sortPhotoPosts, pure, on the old-style timeline.
    const pure = await b.ev(`(() => {
      const data = ${JSON.stringify(oldStyle())};
      let k = 0;
      const ctx = { uid: () => 'n' + ++k, now: () => '2026-01-01T00:00:00.000Z' };
      const r1 = LLImport.sortPhotoPosts(data, 'own', ctx);
      const snap = JSON.stringify(data);
      const r2 = LLImport.sortPhotoPosts(data, 'own', ctx);
      const day = (id) => data.events.find((e) => e.id === id);
      const pics = (d) => data.events.find((e) => e.source && e.source.pics === true && e.source.day === d);
      const p5 = pics('2020-01-05');
      const p6 = pics('2020-01-06');
      return {
        r1, r2, same: snap === JSON.stringify(data), layers: data.layers.map((l) => l.id).join(),
        text: day('p5') && { posts: day('p5').posts.map((p) => p.key), photos: day('p5').photos.length, layer: day('p5').layerId },
        m5: !!day('m5'), p6gone: !day('p6'), m6: day('m6') && day('m6').photos.map((p) => p.id),
        p5: p5 && { layer: p5.layerId, part: p5.source.part, posts: p5.posts.map((p) => [p.key, (p.photos || []).join()]), photos: p5.photos.map((p) => [p.id, p.key, ...(p.keys || [])].join()), cover: p5.cover, title: p5.title, tags: p5.tags },
        p6: p6 && { layer: p6.layerId, posts: p6.posts.map((p) => p.key), photos: p6.photos.map((p) => p.id) },
        slots: [LLImport.homeSlot(p5.source), LLImport.homeSlot(day('p5').source), LLImport.homeSlot(day('m6').source), LLImport.partOf(p5.source), LLImport.partOf(day('p5').source)].join(),
      };
    })()`);
    expect(pure.r1.posts === 2 && pure.r1.made === 2 && pure.r1.removed === 2 && pure.r1.layers === 0, `sortPhotoPosts should move 2 posts onto 2 new days and remove 2 emptied days: ${JSON.stringify(pure.r1)}`);
    expect(pure.text && pure.text.posts.join() === 'fbp-old-1' && pure.text.photos === 0 && pure.text.layer === 'lp', `the text post should stay alone on its posts day: ${JSON.stringify(pure.text)}`);
    expect(pure.p5 && pure.p5.layer === 'lm' && pure.p5.part === 'posts' && pure.p5.posts.length === 1 && pure.p5.posts[0][0] === 'fbp-old-2' && pure.p5.posts[0][1] === 'x1', `the photo post of 5 January did not move to a pics day on the photos layer: ${JSON.stringify(pure.p5)}`);
    expect(pure.p5.photos.join('|') === 'x1,fbm-5000000001,fbm-5000000009' && pure.p5.cover === 'x1' && /lake/.test(pure.p5.title) && pure.p5.tags.join() === 'Facebook', `the moved picture lacks the photos day's key, its cover, title or tag: ${JSON.stringify(pure.p5)}`);
    expect(!pure.m5 && pure.p6gone && pure.m6 && pure.m6.join() === 'x3' && pure.p6 && pure.p6.photos.join() === 'x2' && pure.p6.layer === 'lm', `emptied days should go, a photos day with a picture of its own should stay with only it: ${JSON.stringify({ m5: pure.m5, p6gone: pure.p6gone, m6: pure.m6, p6: pure.p6 })}`);
    expect(pure.layers === 'l1,lp,lm', `sortPhotoPosts changed the layers: ${pure.layers}`);
    expect(pure.r2.posts === 0 && pure.r2.made === 0 && pure.r2.removed === 0 && pure.same, `a second sortPhotoPosts changed something: ${JSON.stringify(pure.r2)}`);
    expect(pure.slots === 'pics,posts,media,media,posts', `homeSlot / partOf: ${pure.slots}`);

    // (b2) A day you renamed or tagged stays when its posts move; "One layer" never empties a layer of
    // yours; a post whose picture an earlier import put on the photos day (its album) takes it from there.
    const edge = await b.ev(`(() => {
      let k = 0;
      const ctx = { uid: () => 'q' + ++k, now: () => '2026-01-01T00:00:00.000Z' };
      const photo = (id, key) => ({ id, file: id + '.jpg', thumb: id + '.thumb.jpg', w: 4, h: 3, key });
      const day = (id, layerId, part, d, extra) => ({ id, layerId, title: '', start: d, notes: '', photos: [], tags: ['Facebook'], links: [], people: [], related: [], source: { kind: 'facebook', part, day: d }, ...extra });
      // Renamed: its only post has a picture.
      const a = { layers: [{ id: 'lp', name: 'Facebook posts', from: 'facebook:posts' }, { id: 'lm', name: 'Facebook photos', from: 'facebook:media' }],
        events: [day('r', 'lp', 'posts', '2020-02-01', { title: 'Our wedding', photos: [photo('w1', 'fbm-w1')], posts: [{ id: 'p1', key: 'fbp-w', time: '2020-02-01T10:00', cat: 'photos', text: 'Married!', photos: ['w1'] }] })] };
      a.events[0].notes = 'Married!';
      const ra = LLImport.sortPhotoPosts(a, 'own', ctx);
      const kept = a.events.find((e) => e.id === 'r');
      // One layer: Facebook's only day sits on Family, Instagram's two on their layer.
      const o = { layers: [{ id: 'fam', name: 'Family' }, { id: 'ip', name: 'Instagram posts', from: 'instagram:posts' }],
        events: [{ id: 'f1', layerId: 'fam', source: { kind: 'facebook', part: 'posts', day: '2020-03-01' } }, { id: 'i1', layerId: 'ip', source: { kind: 'instagram', part: 'posts', day: '2020-03-02' } }, { id: 'i2', layerId: 'ip', source: { kind: 'instagram', part: 'posts', day: '2020-03-03' } }] };
      LLImport.regroup(o, 'one', ctx);
      // The album first (its post left out), then the post: the picture ends up only with the post.
      const recs = { posts: [{ key: 'fbp-al', time: '2020-04-01T09:00', day: '2020-04-01', cat: 'photos', text: 'Lake day', media: ['fbm-al'] }],
        media: [{ key: 'fbm-al', type: 'photo', path: 'x/al.jpg', size: 9, time: '2020-04-01T09:00', day: '2020-04-01', album: { key: 'a1', name: 'Lake', kind: 'named' } }] };
      const stored = new Map([['fbm-al', { kind: 'photo', rec: { id: 'al1', file: 'al1.jpg', thumb: 'al1.thumb.jpg', w: 4, h: 3 } }]]);
      const d = { layers: [], events: [] };
      LLImport.build(d, LLImport.filter(recs, { categories: [] }), stored, { kind: 'facebook' }, ctx);
      const albumDays = d.events.filter((e) => e.source.part === 'media').length;
      LLImport.build(d, LLImport.filter(recs, { categories: 'all' }), stored, { kind: 'facebook' }, ctx);
      return {
        ra, kept: kept && { title: kept.title, posts: kept.posts.length },
        one: o.layers.map((l) => l.name + ':' + o.events.filter((e) => e.layerId === l.id).length).join('|'),
        albumDays, after: d.events.map((e) => LLImport.homeSlot(e.source) + ':' + (e.photos || []).map((x) => x.id).join()).join('|'),
      };
    })()`);
    expect(edge.ra.posts === 1 && edge.ra.removed === 0 && edge.kept && edge.kept.title === 'Our wedding' && edge.kept.posts === 0, `a renamed day should stay when its post moves: ${JSON.stringify(edge)}`);
    expect(/^Family:1\|/.test(edge.one) && edge.one.split('|').length === 2, `"One layer" took or removed a layer of yours: ${edge.one}`);
    expect(edge.albumDays === 1 && edge.after === 'pics:al1', `a picture already on the photos day should end up only with its post: ${JSON.stringify(edge)}`);

    // (b3) What the move must leave alone, and what it must still do.
    const keep = await b.ev(`(() => {
      let k = 0;
      const ctx = { uid: () => 'z' + ++k, now: () => '2026-01-01T00:00:00.000Z' };
      const photo = (id, key) => ({ id, file: id + '.jpg', thumb: id + '.thumb.jpg', w: 4, h: 3, key });
      const day = (id, layerId, part, d, extra) => ({ id, layerId, title: '', start: d, notes: '', photos: [], tags: ['Facebook'], links: [], people: [], related: [], source: { kind: 'facebook', part, day: d }, ...extra });
      const post = (id, key, d, pics) => ({ id, key, time: d + 'T10:00', cat: 'photos', text: 'Post ' + key, ...(pics ? { photos: pics } : {}) });
      const marked = () => [{ id: 'lp', name: 'Facebook posts', from: 'facebook:posts' }, { id: 'lm', name: 'Facebook photos', from: 'facebook:media' }];
      const out = {};
      // A day holding a movie, or a degree, or that another memory or post links to, stays when its only post moves.
      const a = { layers: marked(), events: [
        day('mv', 'lp', 'posts', '2020-05-01', { titles: ['t1'], photos: [photo('a1')], posts: [post('p1', 'fbp-a1', '2020-05-01', ['a1'])] }),
        day('dg', 'lp', 'posts', '2020-05-02', { degree: 'BA History', photos: [photo('a2')], posts: [post('p1', 'fbp-a2', '2020-05-02', ['a2'])] }),
        day('ln', 'lp', 'posts', '2020-05-03', { photos: [photo('a3')], posts: [post('p1', 'fbp-a3', '2020-05-03', ['a3'])] }),
        day('lq', 'lp', 'posts', '2020-05-04', { photos: [photo('a4')], posts: [post('p1', 'fbp-a4', '2020-05-04', ['a4'])] }),
        { id: 'own', layerId: 'l1', title: 'Graduation', start: '2020-06-01', related: ['ln'] },
        day('tx', 'lp', 'posts', '2020-06-02', { posts: [{ ...post('p1', 'fbp-tx', '2020-06-02'), related: ['lq'] }] }),
      ] };
      out.a = LLImport.sortPhotoPosts(a, 'own', ctx);
      out.aKept = ['mv', 'dg', 'ln', 'lq'].filter((id) => a.events.some((e) => e.id === id)).join();
      // A posts day you put on a layer of yours (Family) keeps its posts there.
      const f = { layers: [...marked(), { id: 'fam', name: 'Family' }], events: [day('fm', 'fam', 'posts', '2020-05-05', { photos: [photo('f1')], posts: [post('p1', 'fbp-f1', '2020-05-05', ['f1'])] })] };
      out.f = LLImport.sortPhotoPosts(f, 'own', ctx);
      out.fDay = f.events.map((e) => e.id + ':' + e.layerId + ':' + (e.posts || []).length).join();
      // A full day of posts with pictures (MAX_DAY_POSTS) takes no more.
      const full = Array.from({ length: LLImport.MAX_DAY_POSTS }, (_, i) => post('p' + i, 'fbp-full-' + i, '2020-05-06', ['b' + i]));
      const m = { layers: marked(), events: [
        day('fl', 'lm', 'posts', '2020-05-06', { photos: full.map((p) => photo(p.photos[0])), posts: full }),
        day('fp', 'lp', 'posts', '2020-05-06', { photos: [photo('c1')], posts: [post('p1', 'fbp-c1', '2020-05-06', ['c1'])] }),
      ] };
      m.events[0].source.pics = true;
      out.m = LLImport.sortPhotoPosts(m, 'own', ctx);
      out.mPosts = m.events.map((e) => e.id + ':' + e.posts.length).join();
      // The same picture on the photos day of the day after (a post matches within a day) stays only with its post.
      const n = { layers: marked(), events: [
        day('np', 'lp', 'posts', '2020-05-07', { photos: [photo('n1', 'fbm-n1')], posts: [post('p1', 'fbp-n1', '2020-05-07', ['n1'])] }),
        day('nm', 'lm', 'media', '2020-05-08', { photos: [photo('n1', 'fbm-n9')] }),
      ] };
      out.n = LLImport.sortPhotoPosts(n, 'own', ctx);
      out.nDays = n.events.map((e) => LLImport.homeSlot(e.source) + ':' + e.photos.map((x) => [x.id, x.key, ...(x.keys || [])].join('/')).join()).join('|');
      // A hand-made file's kind "constructor" is no platform: nothing breaks.
      const c = { layers: marked(), events: [{ ...day('cx', 'lp', 'posts', '2020-05-09', { photos: [photo('x1')], posts: [post('p1', 'fbp-x1', '2020-05-09', ['x1'])] }), source: { kind: 'constructor', part: 'posts', day: '2020-05-09' } }] };
      try {
        out.c = [LLImport.sortPhotoPosts(c, 'own', ctx).posts, LLImport.regroup(c, 'shared', ctx, true).added, (LLImport.findLayer(c, 'constructor', 'posts', 'own') || {}).id, LLImport.platform('constructor').name, LLImport.kindOf('toString')].join();
      } catch (err) {
        out.c = 'threw: ' + err.message;
      }
      // A top-up whose only change is a text post gaining its first picture counts the day it moved to.
      const recs = (withPic) => ({ posts: [{ key: 'fbp-tu', time: '2020-07-01T09:00', day: '2020-07-01', cat: 'photos', text: 'Lake day', media: ['fbm-tu'] }],
        media: [{ key: 'fbm-tu', type: 'photo', path: withPic ? 'x/tu.jpg' : '', size: 9, time: '2020-07-01T09:00', day: '2020-07-01' }] });
      const tu = { layers: [], events: [] };
      LLImport.build(tu, LLImport.filter(recs(false), { categories: 'all' }), new Map(), { kind: 'facebook' }, ctx);
      const t1 = tu.events.map((e) => LLImport.homeSlot(e.source)).join();
      const r = LLImport.build(tu, LLImport.filter(recs(true), { categories: 'all' }), new Map([['fbm-tu', { kind: 'photo', rec: { id: 'tu1', file: 'tu1.jpg', thumb: 'tu1.thumb.jpg', w: 4, h: 3 } }]]), { kind: 'facebook' }, ctx);
      out.tu = { t1, days: r.days, after: tu.events.map((e) => LLImport.homeSlot(e.source) + ':' + e.posts.length).join() };
      // Speed: 12,000 posts days and 12,000 photos days holding the same pictures (all emptied; 1.15.0's
      // first version took seconds).
      const big = { layers: marked(), events: [] };
      for (let i = 0; i < 12000; i++) {
        const d = new Date(Date.UTC(1990, 0, 1) + i * 864e5).toISOString().slice(0, 10);
        big.events.push(day('bp' + i, 'lp', 'posts', d, { photos: [photo('g' + i)], posts: [post('p1', 'fbp-g' + i, d, ['g' + i])] }));
        big.events.push(day('bm' + i, 'lm', 'media', d, { photos: [photo('g' + i)] }));
      }
      const t0 = performance.now();
      out.big = LLImport.sortPhotoPosts(big, 'own', ctx);
      out.bigMs = Math.round(performance.now() - t0);
      out.bigN = big.events.length;
      return out;
    })()`);
    expect(keep.a.posts === 4 && keep.a.removed === 0 && keep.aKept === 'mv,dg,ln,lq', `a day with a movie, a degree, or a link to it should stay: ${JSON.stringify({ a: keep.a, kept: keep.aKept })}`);
    expect(keep.f.posts === 0 && keep.fDay === 'fm:fam:1', `a posts day on a layer of yours should keep its posts: ${JSON.stringify({ f: keep.f, day: keep.fDay })}`);
    expect(keep.m.posts === 0 && keep.mPosts === 'fl:1000,fp:1', `a full day of posts with pictures took another post: ${JSON.stringify({ m: keep.m, posts: keep.mPosts })}`);
    expect(keep.n.posts === 1 && keep.n.removed === 2 && keep.nDays === 'pics:n1/fbm-n1/fbm-n9', `the same picture on the next day's photos day should stay only with its post: ${JSON.stringify({ n: keep.n, days: keep.nDays })}`);
    expect(keep.c === '0,0,lp,Facebook,facebook', `a memory of kind "constructor" broke the import part: ${keep.c}`);
    expect(keep.tu.t1 === 'posts' && keep.tu.days === 1 && keep.tu.after === 'pics:1', `a top-up that only moves a post should count its day: ${JSON.stringify(keep.tu)}`);
    expect(keep.big.posts === 12000 && keep.big.removed === 24000 && keep.bigN === 12000 && keep.bigMs < 800, `moving 12,000 posts days took ${keep.bigMs} ms: ${JSON.stringify(keep.big)} (${keep.bigN} days left)`);

    // (c) What the app did at start-up with the same file.
    await b.waitFor(`__allmylifeUndo.data().settings.photoPosts === true`, 6000).catch(() => { throw new Error('the start-up move did not set settings.photoPosts'); });
    const st = await b.ev(`(() => { const d = __allmylifeUndo.data(); const pics = d.events.filter((e) => e.source && e.source.pics); return { pics: pics.map((e) => [e.source.day, e.layerId, e.posts.map((p) => p.key).join()].join(' ')), p5: (d.events.find((e) => e.id === 'p5') || {}).posts, gone: ['m5', 'p6'].filter((id) => !d.events.some((e) => e.id === id)), steps: __allmylifeUndo.steps().past, toast: document.querySelector('#toast').textContent }; })()`);
    expect(st.pics.join('|') === '2020-01-05 lm fbp-old-2|2020-01-06 lm fbp-old-3' && st.p5.length === 1 && st.gone.join() === 'm5,p6', `the start-up move did not put the photo posts on the photos layer: ${JSON.stringify(st)}`);
    expect(/Posts with photos or videos now sit on the photos layers: 2 posts moved/.test(st.toast) && st.steps === 1, `the start-up move should toast and be one Undo step: ${JSON.stringify({ toast: st.toast, steps: st.steps })}`);
    await b.ev('__allmylifeUndo.save()');
    const saved = require('./pics-view.cjs').oldShape(JSON.parse(fs.readFileSync(path.join(dir, 'allmylife.json'), 'utf8')), dir);
    expect(saved.settings.photoPosts === true && saved.events.filter((e) => e.source && e.source.pics === true).length === 2, 'the saved file lacks settings.photoPosts or source.pics');
    // Reopening runs no second move (no toast, no Undo step, the same days).
    await b.reload();
    await b.waitFor(`window.__allmylifeUndo && __allmylifeUndo.data() && document.querySelector('#lanes [data-ev="e1"]')`, 8000);
    const again = await b.ev(`({ pics: __allmylifeUndo.data().events.filter((e) => e.source && e.source.pics).length, n: __allmylifeUndo.data().events.length, toast: document.querySelector('#toast').hidden ? '' : document.querySelector('#toast').textContent })`);
    expect(again.pics === 2 && again.n === saved.events.length && !/now sit on the photos layers/.test(again.toast), `reopening moved posts again: ${JSON.stringify(again)}`);

    // Undoing the move keeps settings.photoPosts: reopening doesn't move the posts again.
    const undoSteps = await b.ev('__allmylifeUndo.steps().past');
    await b.ev('Promise.resolve(__allmylifeUndo.undo()).then(() => 1)');
    const undone = await b.ev(`({ flag: __allmylifeUndo.data().settings.photoPosts, pics: __allmylifeUndo.data().events.filter((e) => e.source && e.source.pics).length })`);
    expect(undoSteps === 1 && undone.flag === true && undone.pics === 0, `undoing the start-up move: ${JSON.stringify({ undoSteps, ...undone })}`);
    await b.ev('__allmylifeUndo.save()');
    await b.reload();
    await b.waitFor(`window.__allmylifeUndo && __allmylifeUndo.data() && document.querySelector('#lanes [data-ev="e1"]')`, 8000);
    await new Promise((res) => setTimeout(res, 300));
    const third = await b.ev(`({ pics: __allmylifeUndo.data().events.filter((e) => e.source && e.source.pics).length, toast: document.querySelector('#toast').hidden ? '' : document.querySelector('#toast').textContent })`);
    expect(third.pics === 0 && !/now sit on the photos layers/.test(third.toast), `the undone move ran again on reopening: ${JSON.stringify(third)}`);

    // A file AllMyLife 1.14 saved after 1.15 (it drops socialLayers 'one', the one layer's mark and
    // source.pics, and keeps settings it doesn't know): the one layer, its mark and the pics days come back.
    const pic = (id) => ({ id, file: `${PIC(9)}.jpg`, thumb: `${PIC(9)}.thumb.jpg`, w: 40, h: 30 });
    const fbDay = (id, layerId, d, extra) => ({ id, layerId, title: '', start: d, notes: '', tags: ['Facebook'], photos: [], source: { kind: 'facebook', part: 'posts', day: d }, ...extra });
    const reopen = async (file) => {
      fs.writeFileSync(path.join(dir, 'allmylife.json'), JSON.stringify({ app: 'AllMyLife', version: 3, ...file }));
      fs.rmSync(path.join(dir, 'undo-history.json'), { force: true });
      await b.reload();
      await b.waitFor(`window.__allmylifeUndo && __allmylifeUndo.data() && document.querySelector('#lanes [data-ev="e1"]')`, 8000);
      await new Promise((res) => setTimeout(res, 300));
      return b.ev(`(() => { const d = __allmylifeUndo.data(); return { settings: d.settings, layers: d.layers.map((l) => l.id + ':' + (l.from || '')).join(), days: d.events.filter((e) => e.source).map((e) => e.id + ':' + LLImport.homeSlot(e.source)).join(), steps: __allmylifeUndo.steps().past }; })()`);
    };
    const one = await reopen({
      updatedAt: 'from-1.14', settings: { name: 'Sample', tourDone: true, seenVersion: VERSION, photoPosts: true, oneLayer: true },
      layers: [{ id: 'l1', name: 'Events', color: '#e2a614', kind: 'moment' }, { id: 'so', name: 'Social media', color: '#5468c4', kind: 'moment' }],
      events: [
        { id: 'e1', layerId: 'l1', title: 'Seed memory', start: '2019-01-05' },
        fbDay('t7', 'so', '2020-01-07', { posts: [{ id: 'p1', key: 'fbp-t7', time: '2020-01-07T09:00:00', cat: 'status', title: '', text: 'Words' }] }),
        fbDay('q7', 'so', '2020-01-07', { photos: [pic('y1')], posts: [{ id: 'p1', key: 'fbp-q7', time: '2020-01-07T10:00:00', cat: 'photos', title: '', text: 'A picture', photos: ['y1'] }] }),
      ],
    });
    expect(one.settings.socialLayers === 'one' && one.settings.oneLayer === true && one.layers === 'l1:,so:shared:all' && one.days === 't7:posts,q7:pics' && one.steps === 0, `a 1.14 re-save of a one-layer timeline was not repaired: ${JSON.stringify(one)}`);
    // Own layers: a posts day on the photos layer whose posts all have pictures is a pics day again; a
    // hand-made day of kind "constructor" breaks nothing at start-up.
    const own = await reopen({
      updatedAt: 'from-1.14b', settings: { name: 'Sample', tourDone: true, seenVersion: VERSION },
      layers: [{ id: 'l1', name: 'Events', color: '#e2a614', kind: 'moment' }, { id: 'lp', name: 'Facebook posts', color: '#5468c4', kind: 'moment', from: 'facebook:posts' }, { id: 'lm', name: 'Facebook photos', color: '#1d7f97', kind: 'moment', from: 'facebook:media' }],
      events: [
        { id: 'e1', layerId: 'l1', title: 'Seed memory', start: '2019-01-05' },
        fbDay('q8', 'lm', '2020-01-08', { photos: [pic('y2')], posts: [{ id: 'p1', key: 'fbp-q8', time: '2020-01-08T10:00:00', cat: 'photos', title: '', text: 'A picture', photos: ['y2'] }] }),
        { ...fbDay('c9', 'lp', '2020-01-09', { photos: [pic('y3')], posts: [{ id: 'p1', key: 'fbp-c9', time: '2020-01-09T10:00:00', cat: 'photos', title: '', text: 'Made by hand', photos: ['y3'] }] }), source: { kind: 'constructor', part: 'posts', day: '2020-01-09' } },
      ],
    });
    expect(own.days === 'q8:pics,c9:posts' && own.steps === 0 && own.settings.socialLayers === undefined && own.settings.oneLayer === undefined, `a 1.14 re-save on own layers was not repaired, or "constructor" moved: ${JSON.stringify(own)}`);
    expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ')}`);
  } finally {
    await b.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

// ───────────────────────────────────────────── part 2: everything, on the made-up fixture
// Every leaf of `want` that the scan also has must be equal (the expected file may hold more than the scan).
function sameLeaves(want, got, at = 'scan', out = { n: 0, bad: [] }) {
  if (want && typeof want === 'object' && !Array.isArray(want)) {
    for (const k of Object.keys(want)) if (got && typeof got === 'object' && k in got) sameLeaves(want[k], got[k], `${at}.${k}`, out);
  } else {
    out.n++;
    if (JSON.stringify(want) !== JSON.stringify(got)) out.bad.push(`${at}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
  }
  return out;
}

async function part2(browser) {
  expect(fs.existsSync(FIXTURE) && fs.existsSync(EXPECTED), 'the Facebook fixture (tests/fixtures/facebook-html, facebook-expected.json) is missing');
  const expected = JSON.parse(fs.readFileSync(EXPECTED, 'utf8'));
  const dir = tmpDir('full');
  seed(dir);
  process.env.ALLMYLIFE_IMPORT_DIR = FIXTURE;
  let b;
  try {
    b = await browser.open({ dataDir: dir, width: 1400, height: 900 });
  } finally {
    delete process.env.ALLMYLIFE_IMPORT_DIR;
  }
  const run = (opts) => b.ev(`__allmylifeImport.run(null, ${JSON.stringify(opts)})`);
  // Undo of a restore waits for the server to swap the library back (2.14), so each Undo is awaited.
  const undoAll = async () => {
    for (let i = 0; i < 10 && (await imported(b)); i++) await b.ev('Promise.resolve(__allmylifeUndo.undo()).then(() => 1)');
    expect((await imported(b)) === 0, 'Undo did not take the import away');
  };
  try {
    await b.waitFor(`window.__allmylifeImport && window.LLImport && window.LLFacebook && document.querySelector('#lanes [data-ev="e1"]')`, 10000).catch(() => { throw new Error('the app, the reader or the import part did not load'); });

    // The scan matches the expected counts, through the dev source and through picked File objects.
    const scan = await b.ev('__allmylifeImport.scan()');
    const want = expected.scan || expected.summary || expected;
    const cmp = sameLeaves(want, scan);
    expect(cmp.n >= 5, `facebook-expected.json and the scan share only ${cmp.n} numbers`);
    expect(!cmp.bad.length, `the scan differs from facebook-expected.json:\n    ${cmp.bad.slice(0, 8).join('\n    ')}`);
    expect(!/203\.0\.113\.7|Upload IP/i.test(JSON.stringify(scan)), 'a private row of the backup reached the scan');
    const viaFiles = await b.ev(`(async () => {
      const dev = await LLImport.devSource();
      const files = [];
      for (const x of await dev.list()) { const f = new File([await dev.file(x.path)], x.path.split('/').pop()); Object.defineProperty(f, 'webkitRelativePath', { value: x.path }); files.push(f); }
      return __allmylifeImport.scan(__allmylifeImport.source(files));
    })()`);
    expect(JSON.stringify(viaFiles.posts) === JSON.stringify(scan.posts) && JSON.stringify(viaFiles.media) === JSON.stringify(scan.media), 'picked files and the dev source give different scans');

    // What made 1.8.0 quit in a large import (about 8,000 photos): answers from the server left unread, each
    // holding a buffer until the garbage collector comes by. Every answer is now read, and every canvas
    // made for a thumbnail or a video's still is emptied as soon as its picture is made.
    await b.ev(`(() => {
      const answers = (window.__answers = []);
      const f0 = window.fetch;
      window.fetch = function (...a) { return f0.apply(this, a).then((r) => (answers.push({ url: String(a[0]), r }), r)); };
      const canvases = (window.__canvases = []);
      const c0 = Document.prototype.createElement;
      Document.prototype.createElement = function (t, ...rest) { const el = c0.call(this, t, ...rest); if (String(t).toLowerCase() === 'canvas') canvases.push(el); return el; };
      return 1;
    })()`);

    // Everything.
    const r = await run({ categories: 'all' });
    expect(r.ok, `the import failed: ${r.reason}`);
    const left = await b.ev(`({ asked: __answers.length, unread: __answers.filter((x) => /^(api\\/(photos|videos|data|history)|photos\\/)/.test(x.url) && x.r.body && !x.r.bodyUsed).map((x) => x.url), canvases: __canvases.length, full: __canvases.filter((c) => c.width || c.height).length })`);
    expect(left.asked >= 20 && !left.unread.length, `answers left unread after the import: ${JSON.stringify(left.unread.slice(0, 5))} (of ${left.asked})`);
    expect(left.canvases >= 8 && !left.full, `canvases left full after the import: ${left.full} of ${left.canvases}`);
    // 16 posts: those with a stored picture or video sit on 4 days of the photos layer, the rest on 10 posts days; 3 photos days hold pictures in no post.
    expect(r.posts.added === 16 && r.made.postDays === 10 && r.made.mediaDays === 7, `expected 16 posts on 10 posts days and 7 photos-layer days, got ${r.posts.added} posts, ${r.made.postDays} and ${r.made.mediaDays} days`);
    const slots = await b.ev(`(() => { const d = __allmylifeUndo.data(); const evs = d.events.filter((e) => e.source); const lay = (id) => (d.layers.find((l) => l.id === id) || {}).name;
      return { pics: evs.filter((e) => e.source.pics).length, media: evs.filter((e) => e.source.part === 'media').length,
        bad: evs.filter((e) => (e.source.pics ? !(e.posts.every((p) => (p.photos || []).length + (p.videos || []).length) && lay(e.layerId) === 'Facebook photos') : e.source.part === 'posts' ? e.posts.some((p) => (p.photos || []).length + (p.videos || []).length) || lay(e.layerId) !== 'Facebook posts' : lay(e.layerId) !== 'Facebook photos')).map((e) => e.source.day + ' ' + e.source.part) }; })()`);
    expect(slots.pics === 4 && slots.media === 3 && !slots.bad.length, `the fixture's days are not on the right layer for their posts: ${JSON.stringify(slots)}`);
    // The photo the backup names but doesn't hold is left out and counted (absent), never tried as a failure.
    expect(r.photos.failed === 0 && r.photos.absent === 1 && r.videos.unplayable === 1 && r.photos.copied === 6 && r.videos.copied === 2, `the files: ${JSON.stringify({ photos: r.photos, videos: r.videos })}`);
    const files = photosIn(dir);
    expect(files.length === 16, `expected 16 files in photos/ (6 photos and their thumbnails, 2 videos and their posters), found ${files.length}: ${files.join(', ')}`);
    expect(files.some((n) => /^fb[0-9a-f]{22}\.png$/.test(n)) && files.filter((n) => /\.mp4$/.test(n)).length === 2 && !files.some((n) => /\.tmp$/.test(n)), `the extensionless PNG and MP4 were not stored with their right extensions: ${files.join(', ')}`);
    const d = await b.ev(`__allmylifeUndo.data().events.filter((e) => e.source)`);
    const postsDay = (day, pics = false) => d.find((e) => e.source.part === 'posts' && e.source.day === day && !!e.source.pics === pics);
    const m2 = postsDay('2019-03-02');
    const m2p = postsDay('2019-03-02', true);
    const a14 = postsDay('2019-04-14', true);
    // 2 March: two text posts on the posts layer, the photo post on the photos layer; 14 April's video post on the photos layer.
    expect(m2 && m2.posts.length === 2 && m2p && m2p.posts.length === 1 && m2p.photos.length === 1 && a14 && a14.videos && a14.videos.length === 1 && !postsDay('2019-04-14'), 'the days of 2 March or 14 April are wrong: ' + JSON.stringify(d.filter((e) => /2019-03-02|2019-04-14/.test(e.source.day)).map((e) => [e.source, (e.posts || []).length, (e.videos || []).length, e.photos.length])));
    await openCard(b, m2.id, m2.title.slice(0, 20));
    expect((await b.ev(`document.querySelectorAll('#daySheet .ds-post').length`)) === 2, 'the day sheet of 2 March does not show its 2 text posts');
    await openCard(b, a14.id, a14.title.slice(0, 20));
    expect(await b.ev(`!!document.querySelector('#daySheet .ds-video .ds-play img[src^="photos/"]')`), 'the day sheet of 14 April has no video with a still picture');
    const may3 = postsDay('2019-05-03') || postsDay('2019-05-03', true);
    expect(may3, 'the posts of 3 May (with markup in them) are missing');
    if (may3) await openCard(b, may3.id, may3.title.slice(0, 12));
    expect(!(await b.ev('window.__xss')) && !(await b.ev(`document.querySelector('[href^="javascript:" i], [src^="javascript:" i]')`)), 'markup from the backup ran or a javascript: address reached the page');
    await b.key('Escape');
    const video = a14.videos[0].file;
    const range = await b.ev(`fetch('photos/${video}', { headers: { Range: 'bytes=0-99' } }).then(async (r) => [r.status, (await r.arrayBuffer()).byteLength])`);
    expect(range[0] === 206 && range[1] === 100, `Range on a stored video gave ${range}`);

    // A second run adds nothing and copies nothing.
    const steps = await b.ev('__allmylifeUndo.steps().past');
    const again = await run({ categories: 'all' });
    expect(again.posts.added === 0 && again.photos.copied === 0 && again.videos.copied === 0 && (await b.ev('__allmylifeUndo.steps().past')) === steps, `a second run was not empty: ${JSON.stringify({ posts: again.posts, photos: again.photos, videos: again.videos })}`);

    // The backup holds the videos and their posters.
    const zip = await b.ev(`fetch('api/backup.zip').then((r) => r.arrayBuffer()).then((a) => { window.__zip = new File([a], 'AllMyLife backup.zip', { type: 'application/zip' }); return [...new TextDecoder('latin1').decode(a).matchAll(/photos\\/fb[0-9a-f]{22}(?:\\.thumb)?\\.(?:mp4|jpg|png)/g)].map((m) => m[0]); })`);
    const stored = files.filter((n) => /\.mp4$/.test(n));
    expect(stored.every((n) => zip.includes(`photos/${n}`) && zip.includes(`photos/${n.replace(/\.mp4$/, '.thumb.jpg')}`)), `the backup lacks a video or its poster: ${[...new Set(zip)].join(', ')}`);
    const check = await b.ev(`fetch('api/backup.zip?check=1').then((r) => r.json())`);
    expect(check.videos === 2, `the backup check counts ${check.videos} videos, not 2`);

    // Restoring that backup puts a deleted video back, and mends a video and a picture cut short on disk.
    const cutPic = files.find((n) => /^fb[0-9a-f]{22}\.(?:jpg|png)$/.test(n));
    const whole = new Map([...stored, cutPic].map((n) => [n, fs.readFileSync(path.join(dir, 'photos', n))]));
    const isWhole = (n) => fs.existsSync(path.join(dir, 'photos', n)) && fs.readFileSync(path.join(dir, 'photos', n)).equals(whole.get(n));
    fs.rmSync(path.join(dir, 'photos', stored[0]));
    for (const n of [stored[1], cutPic]) fs.writeFileSync(path.join(dir, 'photos', n), whole.get(n).subarray(0, 20));
    const seenSize = (mode) => b.ev(`fetch('photos/${cutPic}', { cache: '${mode}' }).then((r) => r.arrayBuffer()).then((a) => a.byteLength)`);
    expect((await seenSize('reload')) === 20, 'the picture cut short was not loaded'); // the browser now keeps the damaged one
    await b.ev(`(() => { const i = document.querySelector('#importFile'); const t = new DataTransfer(); t.items.add(window.__zip); i.files = t.files; i.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
    await b.waitFor(`document.querySelector('#modal [data-yes]')`, 5000).catch(() => { throw new Error('restoring the backup did not ask to replace the timeline'); });
    await b.ev(`(document.querySelector('#toast').hidden = true, 1)`);
    await b.click('#modal [data-yes]');
    // (Until it is said: before that it isn't finished, and its message would be taken for the next one's.)
    await b.waitFor(`!document.querySelector('#toast').hidden && /Backup restored/.test(document.querySelector('#toast').innerText)`, 15000);
    for (let i = 0; i < 40 && ![...whole.keys()].every(isWhole); i++) await new Promise((res) => setTimeout(res, 100));
    expect(stored.every(isWhole), 'restoring the backup did not put the videos back whole');
    expect(isWhole(cutPic), 'restoring the backup did not mend a picture cut short');
    expect((await seenSize('default')) === whole.get(cutPic).length, 'the page still shows the damaged picture it had kept');

    // A picture damaged inside the backup never replaces what is on disk, even a shorter file.
    fs.writeFileSync(path.join(dir, 'photos', cutPic), whole.get(cutPic).subarray(0, 20));
    const restoreBytes = async (buf) => {
      await b.ev(`(() => { document.querySelector('#toast').hidden = true; const a = Uint8Array.from(atob('${buf.toString('base64')}'), (c) => c.charCodeAt(0)); const i = document.querySelector('#importFile'); const t = new DataTransfer(); t.items.add(new File([a], 'AllMyLife backup.zip', { type: 'application/zip' })); i.files = t.files; i.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
      await b.waitFor(`document.querySelector('#modal [data-yes]')`, 5000);
      await b.click('#modal [data-yes]');
      await b.waitFor(`!document.querySelector('#toast').hidden && /Backup restored/.test(document.querySelector('#toast').innerText)`, 15000);
      return b.ev(`document.querySelector('#toast').innerText`);
    };
    const nowData = Buffer.from(JSON.stringify(await b.ev('__allmylifeUndo.data()')));
    const goodZip = storedZip([{ name: 'allmylife.json', data: nowData }, { name: `photos/${cutPic}`, data: whole.get(cutPic) }]);
    const badZip = Buffer.from(goodZip);
    badZip[badZip.indexOf(whole.get(cutPic)) + 30] ^= 1;
    const saidBad = await restoreBytes(badZip);
    const onDisk = () => fs.readFileSync(path.join(dir, 'photos', cutPic)).length;
    expect(/1 file couldn’t be put back/.test(saidBad) && onDisk() === 20, `a picture damaged in the backup: "${saidBad}", ${onDisk()} bytes on disk`);
    expect(!/couldn’t/.test(await restoreBytes(goodZip)) && isWhole(cutPic), 'the good backup did not mend the picture afterwards');

    // A backup saved by LifeLine (the app's old name, up to 1.15.0) restores too: lifeline.json inside,
    // "LifeLine backup <date>.zip" outside. The two people who used LifeLine move over this way.
    // One memory gets a title only the backup has, so the check below proves the timeline was replaced.
    const oldTimeline = { ...(await b.ev('__allmylifeUndo.data()')), app: 'LifeLine' };
    oldTimeline.events = oldTimeline.events.map((e, i) => (i === 0 ? { ...e, title: 'Only in the LifeLine backup' } : e));
    const oldData = JSON.stringify(oldTimeline);
    const nEvents = oldTimeline.events.length;
    expect(!(await b.ev(`__allmylifeUndo.data().events.some((e) => e.title === 'Only in the LifeLine backup')`)), 'the timeline already held the LifeLine backup\'s marked memory');
    const oldZip = storedZip([{ name: 'lifeline.json', data: Buffer.from(oldData) }, ...stored.map((n) => ({ name: `photos/${n}`, data: fs.readFileSync(path.join(dir, 'photos', n)) }))]);
    for (const n of stored) fs.rmSync(path.join(dir, 'photos', n));
    await b.ev(`(() => { const a = Uint8Array.from(atob('${oldZip.toString('base64')}'), (c) => c.charCodeAt(0)); const i = document.querySelector('#importFile'); const t = new DataTransfer(); t.items.add(new File([a], 'LifeLine backup 2026-12-03.zip', { type: 'application/zip' })); i.files = t.files; i.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
    await b.waitFor(`document.querySelector('#modal [data-yes]')`, 5000).catch(async () => { throw new Error(`a LifeLine backup did not ask to replace the timeline: "${await b.ev(`document.querySelector('#toast').innerText`)}"`); });
    const oldAsk = await b.ev(`document.querySelector('#modal').innerText`);
    expect(/Saved (3 December|December 3,) 2026\./.test(oldAsk) && new RegExp(`backup’s ${nEvents} memor`).test(oldAsk), `restoring a LifeLine backup asked: "${oldAsk}"`);
    await b.click('#modal [data-yes]');
    await b.waitFor(`document.querySelector('#modal').hidden && !document.querySelector('[data-prog]')`, 15000);
    for (let i = 0; i < 40 && !stored.every((n) => fs.existsSync(path.join(dir, 'photos', n))); i++) await new Promise((res) => setTimeout(res, 100));
    expect(stored.every((n) => fs.existsSync(path.join(dir, 'photos', n))), 'restoring a LifeLine backup did not put the videos back');
    const restoredOld = await b.ev(`({ n: __allmylifeUndo.data().events.length, app: __allmylifeUndo.data().app, marked: __allmylifeUndo.data().events.some((e) => e.title === 'Only in the LifeLine backup') })`);
    expect(restoredOld.n === nEvents && restoredOld.app === 'AllMyLife' && restoredOld.marked, `a restored LifeLine backup holds ${JSON.stringify(restoredOld)}, not ${nEvents} memories marked AllMyLife`);
    await undoAll();

    // Without videos, then with them: the videos join the posts already there.
    await run({ categories: 'all', videos: false });
    expect(!(await b.ev(`__allmylifeUndo.data().events.some((e) => (e.videos || []).length)`)), 'videos: false still added videos');
    const withVideos = await run({ categories: 'all' });
    // Without its video the 14 April post was words only (posts layer); with it, it moves to the photos layer.
    const a14b = await b.ev(`__allmylifeUndo.data().events.filter((e) => e.source && e.source.part === 'posts' && e.source.day === '2019-04-14').map((e) => ({ pics: !!e.source.pics, posts: e.posts }))`);
    expect(withVideos.posts.added === 0 && a14b.length === 1 && a14b[0].pics && a14b[0].posts.some((p) => (p.videos || []).length === 1), `the videos were not added to the posts already there (on the photos layer): ${JSON.stringify(a14b)}`);
    // …and that is saved, as one Undo step that puts the post back on the posts layer without its video.
    expect(withVideos.ok && withVideos.histStep, `the import with videos made no Undo step: ${JSON.stringify({ ok: withVideos.ok, reason: withVideos.reason })}`);
    await b.ev('__allmylifeUndo.save()');
    const savedV = require('./pics-view.cjs').oldShape(JSON.parse(fs.readFileSync(path.join(dir, 'allmylife.json'), 'utf8')), dir).events.filter((e) => e.source && e.source.day === '2019-04-14' && e.source.part === 'posts');
    expect(savedV.length === 1 && savedV[0].source.pics === true && (savedV[0].videos || []).length === 1, `the moved video post was not saved: ${JSON.stringify(savedV.map((e) => e.source))}`);
    await b.ev('Promise.resolve(__allmylifeUndo.undo()).then(() => 1)');
    const a14c = await b.ev(`__allmylifeUndo.data().events.filter((e) => e.source && e.source.part === 'posts' && e.source.day === '2019-04-14').map((e) => ({ pics: !!e.source.pics, videos: (e.videos || []).length }))`);
    expect(a14c.length === 1 && !a14c[0].pics && !a14c[0].videos, `Undo did not put the 14 April post back without its video: ${JSON.stringify(a14c)}`);
    await undoAll();

    // Only April.
    const april = await run({ categories: 'all', from: '2019-04', to: '2019-04' });
    const days = await b.ev(`__allmylifeUndo.data().events.filter((e) => e.source).map((e) => e.source.day)`);
    expect(april.ok && days.length && days.every((x) => x.startsWith('2019-04')), `from April to April brought in ${days.join(', ')}`);
    await undoAll();

    // No stories: P7 stays out.
    const noStories = await run({ categories: 'all', stories: false });
    const anyStory = await b.ev(`__allmylifeUndo.data().events.some((e) => e.source && e.source.part === 'media' && [...e.photos, ...(e.videos || [])].some((x) => x.story))`);
    expect(noStories.made.mediaDays === 6 && !anyStory, `stories: false still brought in a story (${noStories.made.mediaDays} photos days)`);

    // Undo and Redo.
    const n = await imported(b);
    await b.ev('Promise.resolve(__allmylifeUndo.undo()).then(() => 1)');
    expect((await imported(b)) === 0, 'Undo left part of the import');
    await b.ev('Promise.resolve(__allmylifeUndo.redo()).then(() => 1)');
    expect((await imported(b)) === n, 'Redo did not bring the import back');
    await undoAll();

    // Cancel during the video phase: nothing changes and no half-written file is left.
    for (const f of photosIn(dir).filter((x) => /\.mp4$/.test(x))) fs.rmSync(path.join(dir, 'photos', f));
    const before = await b.ev('__allmylifeUndo.data().events.length');
    const cancelled = await b.ev(`__allmylifeImport.run(null, { categories: 'all', onProgress: (p) => { if (p.phase === 'videos') __allmylifeImport.cancel(); } })`);
    expect(cancelled.cancelled && !cancelled.ok, `the cancelled run gave ${JSON.stringify({ ok: cancelled.ok, cancelled: cancelled.cancelled, reason: cancelled.reason })}`);
    expect((await b.ev('__allmylifeUndo.data().events.length')) === before && !photosIn(dir).some((x) => /\.tmp$/.test(x)), 'a cancelled import changed the timeline or left a .tmp file');
    expect(!(await b.ev('__allmylifeImport.state().running')), 'the import still says it is running');
    expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ')}`);
  } finally {
    await b.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

async function check({ alone = false } = {}) {
  const browser = require('./browser.cjs');
  await part1(browser);
  await failures(browser);
  await photoPosts(browser);
  if (!alone) await part2(browser);
}

module.exports = { check };
if (require.main === module) {
  check({ alone: process.argv.includes('--alone') }).then(() => console.log('ok'), (e) => { console.error(e.message); process.exitCode = 1; });
}
