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
const tmpDir = (name) => fs.mkdtempSync(path.join(os.tmpdir(), `lifeline-import-${name}-`));
const photosIn = (dir) => {
  try {
    return fs.readdirSync(path.join(dir, 'photos'));
  } catch {
    return [];
  }
};
// A small made-up timeline to import into.
function seed(dir) {
  fs.writeFileSync(path.join(dir, 'lifeline.json'), JSON.stringify({
    app: 'LifeLine', version: 2, updatedAt: 'seed',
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
const imported = (b) => b.ev(`__lifelineUndo.data().events.filter((e) => e.source).length`);

// ───────────────────────────────────────────── part 1: the engine alone
// Two days, three posts, two photos drawn on a canvas in the page, and one empty entry that must never come in.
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
  ],
  albums: [{ key: 'a1', name: 'Lagos weekend', kind: 'named', count: 1, description: '' }],
  report: { pages: [], zone: '', merged: 0, missingFiles: 0, notInBackup: 0, undated: 0, warnings: [] },
};

async function part1(browser) {
  const dir = tmpDir('engine');
  seed(dir);
  const b = await browser.open({ dataDir: dir, width: 1400, height: 900 });
  try {
    await b.waitFor(`window.__lifelineImport && window.LLImport && window.__lifelineUndo && document.querySelector('#lanes [data-ev="e1"]')`, 10000).catch(() => { throw new Error('the app or its import part did not load'); });
    // The photos and the sources, made in the page.
    await b.ev(`(async () => {
      const draw = (color, w, h) => new Promise((r) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.fillStyle = color; x.fillRect(0, 0, w, h); x.fillStyle = '#fff'; x.fillRect(4, 4, 10, 10); c.toBlob(r, 'image/jpeg', 0.9); });
      const one = await draw('#c0392b', 64, 48);
      const two = await draw('#2471a3', 48, 64);
      const records = ${JSON.stringify(RECORDS)};
      records.media[0].size = one.size;
      records.media[1].size = two.size;
      const files = { 'export/posts/media/one_1000000001.jpg': one, 'export/posts/media/two_1000000002.jpg': two, 'export/posts/your_posts__check_ins__photos_and_videos_1.html': '<html></html>' };
      const asFiles = Object.entries(files).map(([p, v]) => { const f = new File([v], p.split('/').pop()); Object.defineProperty(f, 'webkitRelativePath', { value: p }); return f; });
      window.__t = { records, src: LLImport.memorySource('test', files), folder: LLImport.folderSource(asFiles) };
      return 1;
    })()`);

    // folderSource and memorySource list the same paths for the same files.
    const lists = await b.ev(`(async () => { const s = (l) => l.map((x) => x.path + ' ' + x.size).sort().join('|'); return [s(await __t.src.list()), s(await __t.folder.list())]; })()`);
    expect(lists[0] === lists[1] && lists[0].split('|').length === 3, `folderSource and memorySource list different files:\n    ${lists[0]}\n    ${lists[1]}`);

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
    expect(f.all[0] === 3 && f.all[1] === 2, `all categories: expected 3 posts and 2 photos, got ${f.all}`);
    expect(f.status[0] === 1 && f.none[0] === 0, `the category filter is wrong: status ${f.status}, none ${f.none}`);
    expect(f.march10[0] === 1 && f.march10[1] === 2, `from 5 March to the end of March: expected 1 post and 2 photos, got ${f.march10}`);
    expect(f.year[0] === 3 && f.before[0] === 2 && f.before[1] === 0, `the date range is wrong: 2019 ${f.year}, up to 9 March ${f.before}`);
    expect(f.bad[2] === 'bad-range', `a range that ends before it starts was not refused: ${f.bad}`);
    expect(f.noMedia[1] === 0 && f.noMedia[0] === 3, `mediaLayer: false still chose photos for the photos layer: ${f.noMedia}`);
    expect(f.range.a === '2014-12-01' && f.range.b === '2014-12-31' && f.feb.b === '2016-02-29', `a month is not widened to its days: ${JSON.stringify(f.range)} ${JSON.stringify(f.feb)}`);

    // dryRun and a bad range change nothing.
    const stepsBefore = await b.ev('__lifelineUndo.steps().past');
    const dry = await b.ev(`__lifelineImport.run(__t.src, { records: __t.records, videos: false, categories: 'all', dryRun: true })`);
    expect(dry.ok && dry.plan.posts === 3 && dry.plan.memories === 3 && dry.plan.photos === 2, `the dry run planned ${JSON.stringify(dry.plan)}`);
    const bad = await b.ev(`__lifelineImport.run(__t.src, { records: __t.records, from: '2019-04', to: '2019-03' })`);
    expect(!bad.ok && bad.reason === 'bad-range', `a bad range gave ${bad.reason}`);
    expect((await imported(b)) === 0 && (await b.ev('__lifelineUndo.steps().past')) === stepsBefore && photosIn(dir).length === 0, 'a dry run or a refused run changed the timeline or copied files');

    // The import.
    const r = await b.ev(`__lifelineImport.run(__t.src, { records: __t.records, videos: false, categories: 'all' })`);
    expect(r.ok && !r.reason, `the import failed: ${r.reason}`);
    expect(r.posts.added === 3 && r.posts.empty === 1 && r.made.postDays === 2 && r.made.mediaDays === 1, `expected 3 posts on 2 days and 1 photos day, got ${JSON.stringify({ posts: r.posts, made: r.made })}`);
    expect(r.photos.copied === 2 && r.photos.failed === 0, `expected 2 photos copied, got ${JSON.stringify(r.photos)}`);
    expect((await b.ev('__lifelineUndo.steps().past')) === stepsBefore + 1, 'the import was not exactly one Undo step');
    const files = photosIn(dir);
    expect(files.length === 4 && files.every((n) => /^fb[0-9a-f]{22}(\.thumb)?\.jpg$/.test(n)), `expected 2 photos and 2 thumbnails named from their content, found ${files.join(', ')}`);
    const d = await b.ev(`(() => { const d = __lifelineUndo.data(); const evs = d.events.filter((e) => e.source); return { evs, layers: d.layers.filter((l) => evs.some((e) => e.layerId === l.id)).map((l) => ({ id: l.id, name: l.name, folded: l.folded })) }; })()`);
    const day = (part, dd) => d.evs.find((e) => e.source.part === part && e.source.day === dd);
    const m2 = day('posts', '2019-03-02');
    const m10 = day('posts', '2019-03-10');
    const media10 = day('media', '2019-03-10');
    expect(m2 && m10 && media10 && d.evs.length === 3, `the memories are not one per day per layer: ${d.evs.map((e) => `${e.source.part} ${e.source.day}`).join(', ')}`);
    expect(d.layers.length === 2 && d.layers.some((l) => l.name === 'Facebook posts' && l.id === m2.layerId) && d.layers.some((l) => l.name === 'Facebook photos' && l.id === media10.layerId), `the layers are wrong: ${JSON.stringify(d.layers)}`);
    expect(d.evs.every((e) => e.tags.join() === 'Facebook' && e.start === e.source.day && !e.end), 'an imported memory lacks its tag or its day');
    expect(m2.posts.length === 2 && m2.posts[0].time < m2.posts[1].time && m2.posts[1].links[0].url === 'https://example.com/story', 'the posts of 2 March are wrong');
    expect(m2.notes === 'Morning walk by the lagoon\n\nWorth a read', `the words were not mirrored into notes: ${JSON.stringify(m2.notes)}`);
    expect(m2.title === 'Morning walk by the lagoon (+1)', `the title is ${JSON.stringify(m2.title)}`);
    expect(m10.photos.length === 2 && m10.posts[0].photos.length === 2 && m10.cover === m10.photos[0].id && m10.posts[0].place.name === 'Tarkwa Bay', 'the photo post lost its photos, cover or place');
    expect(media10.photos.length === 2 && !media10.posts && media10.photos[0].file === m10.photos[0].file, 'the photos day does not hold the same files as the posts day');
    expect(media10.photos.find((p) => p.album === 'Lagos weekend') && media10.photos.find((p) => p.cap === 'The jetty') && media10.photos.every((p) => p.key && p.time), 'the photo extras (key, time, album, caption) are missing');
    expect(!/undefined|null/.test(JSON.stringify(d.evs.map((e) => e.posts || []))), 'a post holds an empty field that should have been left out');

    // Search finds a post's link; the day sheet lists the posts and hides the mirrored notes.
    await openCard(b, m2.id, 'kites');
    const card = await b.ev(`(() => { const p = document.querySelector('#daySheet'); return { posts: p.querySelectorAll('.ds-post').length, notes: p.querySelectorAll('.ds-notes').length, links: [...p.querySelectorAll('.ds-post a.ds-link')].map((a) => a.getAttribute('href')), text: p.querySelector('.ds-page').textContent }; })()`);
    expect(card.posts === 2, `the day sheet shows ${card.posts} posts, not 2`);
    expect(card.notes === 0, 'the day sheet repeats the posts as notes');
    expect(card.links.join() === 'https://example.com/story' && /9:15 am/.test(card.text) && /1:40 pm/.test(card.text), `the posts on the card are wrong: ${JSON.stringify(card)}`);
    await openCard(b, media10.id, media10.title);
    const mcard = await b.ev(`(() => { const p = document.querySelector('#daySheet'); return { sections: p.querySelectorAll('.ds-post').length, heads: [...p.querySelectorAll('.ds-kind span')].map((h) => h.textContent), thumbs: p.querySelectorAll('.ds-page [data-photo]').length }; })()`);
    expect(mcard.sections === 2 && mcard.heads.includes('Lagos weekend') && mcard.thumbs === 2, `the photos day is not grouped by album: ${JSON.stringify(mcard)}`);
    await b.click('#daySheet [data-ds-close]');

    // A second run adds nothing and makes no Undo step.
    const steps1 = await b.ev('__lifelineUndo.steps().past');
    const again = await b.ev(`__lifelineImport.run(__t.src, { records: __t.records, videos: false, categories: 'all' })`);
    expect(again.ok && again.posts.added === 0 && again.posts.already === 3 && again.photos.copied === 0 && again.eventIds.length === 0, `a second run was not empty: ${JSON.stringify({ posts: again.posts, photos: again.photos })}`);
    expect((await b.ev('__lifelineUndo.steps().past')) === steps1 && (await imported(b)) === 3, 'a second run changed the timeline');

    // A run whose posts now know their page on Facebook gives that link to the posts already in (one Undo step).
    const linked = await b.ev(`__lifelineImport.run(__t.src, { records: { ...__t.records, posts: __t.records.posts.map((p, i) => ({ ...p, url: i === 0 ? 'https://www.facebook.com/dyi/l/?l=t1&s=518' : i === 1 ? 'javascript:alert(1)' : '' })) }, videos: false, categories: 'all' })`);
    const urls = await b.ev(`__lifelineUndo.data().events.flatMap((e) => (e.posts || []).map((p) => p.url || ''))`);
    expect(linked.ok && linked.posts.added === 0 && urls.filter(Boolean).join() === 'https://www.facebook.com/dyi/l/?l=t1&s=518' && (await b.ev('__lifelineUndo.steps().past')) === steps1 + 1, `a later run did not add the post's link once: ${JSON.stringify({ urls, posts: linked.posts })}`);
    await b.ev('__lifelineUndo.undo(); 1');
    expect(!(await b.ev(`__lifelineUndo.data().events.some((e) => (e.posts || []).some((p) => p.url))`)), 'Undo did not take the link away again');

    // A post you deleted in the day sheet, or a picture you took off a post, isn't brought back by a
    // later import (the file's removedImports, set here as the sheet sets it); it is counted instead.
    await b.ev(`__lifelineUndo.change((d) => {
      const day = (dd) => d.events.find((e) => e.source && e.source.part === 'posts' && e.source.day === dd);
      const m2 = day('2019-03-02');
      const m10 = day('2019-03-10');
      const post = m2.posts.shift();
      const ph = m10.photos.shift();
      m10.posts[0].photos = m10.posts[0].photos.filter((id) => id !== ph.id);
      d.removedImports = { posts: [post.key], media: [], postMedia: [ph.key] };
    }, 'Delete a post'); 1`);
    const steps2 = await b.ev('__lifelineUndo.steps().past');
    const skip = await b.ev(`__lifelineImport.run(__t.src, { records: __t.records, videos: false, categories: 'all' })`);
    const after = await b.ev(`(() => { const d = __lifelineUndo.data(); const day = (part, dd) => d.events.find((e) => e.source && e.source.part === part && e.source.day === dd);
      return { m2: day('posts', '2019-03-02').posts.length, m10: [day('posts', '2019-03-10').photos.length, day('posts', '2019-03-10').posts[0].photos.length], media: day('media', '2019-03-10').photos.length }; })()`);
    expect(skip.ok && skip.posts.added === 0 && skip.posts.removed === 1 && skip.posts.already === 2 && skip.photos.copied === 0, `a run after deleting a post brought something back: ${JSON.stringify({ posts: skip.posts, photos: skip.photos })}`);
    expect(after.m2 === 1 && after.m10.join() === '1,1' && after.media === 2 && (await b.ev('__lifelineUndo.steps().past')) === steps2, `a deleted post or removed picture came back: ${JSON.stringify(after)}`);
    const pure2 = await b.ev(`LLImport.plan(LLImport.filter(__t.records, { videos: false, categories: 'all' }), LLImport.index(__lifelineUndo.data().events, { posts: [], media: [__lifelineUndo.data().removedImports.media[0]] }))`);
    expect(pure2.removed === 0 && pure2.mediaAlready === 2 && pure2.mediaRemoved === 0, `a picture still on the photos layer should count as already in, not removed: ${JSON.stringify({ removed: pure2.removed, mediaAlready: pure2.mediaAlready, mediaRemoved: pure2.mediaRemoved })}`);
    await b.ev('__lifelineUndo.undo(); 1');
    expect(!(await b.ev('__lifelineUndo.data().removedImports')), 'Undo did not forget the deleted post');

    // Undo removes everything; Redo brings it back.
    await b.ev('__lifelineUndo.undo(); 1');
    expect((await imported(b)) === 0 && !(await b.ev(`__lifelineUndo.data().layers.some((l) => /^Facebook/.test(l.name))`)), 'Undo left part of the import');
    await b.ev('__lifelineUndo.redo(); 1');
    expect((await imported(b)) === 3, 'Redo did not bring the import back');

    // Reopening keeps the posts and the source, and the file says version 3.
    await b.ev('__lifelineUndo.save()');
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'lifeline.json'), 'utf8'));
    expect(saved.version === 3 && saved.events.filter((e) => e.source).length === 3, 'the saved file lacks the import or version 3');
    expect(!('posts' in saved.events.find((e) => e.id === 'e1')) && !('source' in saved.events.find((e) => e.id === 'e1')) && !('videos' in saved.events.find((e) => e.id === 'e1')), 'an ordinary memory gained empty import fields');
    await b.reload();
    await b.waitFor(`window.__lifelineUndo && __lifelineUndo.data()`, 8000);
    const back = await b.ev(`__lifelineUndo.data().events.filter((e) => e.source).map((e) => ({ s: e.source, posts: (e.posts || []).length, photos: e.photos.length }))`);
    expect(back.length === 3 && back.reduce((n, e) => n + e.posts, 0) === 3 && back.every((e) => e.s.kind === 'facebook'), `after reopening: ${JSON.stringify(back)}`);

    // A crafted file is repaired as section 5.1 says.
    await b.stopServer();
    const xss = '"><img src=x onerror="window.__xss=1">';
    fs.writeFileSync(path.join(dir, 'lifeline.json'), JSON.stringify({
      app: 'LifeLine', version: 3, updatedAt: 'crafted',
      settings: { tourDone: true, seenVersion: VERSION },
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
    await b.waitFor(`window.__lifelineUndo && __lifelineUndo.data().events.length === 3`, 8000).catch(() => { throw new Error('the crafted file did not open'); });
    const c = await b.ev(`__lifelineUndo.data().events`);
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
    await b.waitFor(`window.__lifelineImport && window.LLImport && window.__lifelineUndo && document.querySelector('#lanes [data-ev="e1"]')`, 10000).catch(() => { throw new Error('the app or its import part did not load'); });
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
    const first = await b.ev(`__lifelineImport.run(__f.src, { records: __f.twins, categories: 'all' })`);
    expect(first.ok && first.made.postDays === 1 && first.made.mediaDays === 1 && first.photos.copied + first.photos.reused === 2, `the twin pictures: ${JSON.stringify({ ok: first.ok, reason: first.reason, made: first.made, photos: first.photos })}`);
    const twin = await b.ev(`__lifelineUndo.data().events.filter((e) => e.source && e.source.day === '2019-05-01').map((e) => ({ part: e.source.part, photos: e.photos.map((p) => [p.key, ...(p.keys || [])]), post: e.posts ? e.posts[0].photos : null }))`);
    const mediaDay = twin.find((e) => e.part === 'media');
    const postDay = twin.find((e) => e.part === 'posts');
    expect(mediaDay.photos.length === 1 && mediaDay.photos[0].join() === 'fbm-2000000001,fbm-2000000002' && postDay.post.length === 1, `the twin pictures are stored as ${JSON.stringify(twin)}`);
    const steps = await b.ev('__lifelineUndo.steps().past');
    const again = await b.ev(`__lifelineImport.run(__f.src, { records: __f.twins, categories: 'all' })`);
    expect(again.ok && again.extended.days === 0 && again.plan.memories === 0 && (await b.ev('__lifelineUndo.steps().past')) === steps, `a second run of the twin pictures changed something: ${JSON.stringify({ plan: again.plan, extended: again.extended })}`);
    // The keys survive reopening the file.
    await b.ev('__lifelineUndo.save()');
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'lifeline.json'), 'utf8'));
    expect(saved.events.some((e) => e.photos && e.photos.some((p) => (p.keys || []).join() === 'fbm-2000000002')), 'the second number of a picture was not saved');

    // A second run while one is going is 'busy', and cancel still stops the first.
    const busy = await b.ev(`(async () => {
      const a = __lifelineImport.run(__f.slow, { records: __f.photo, categories: 'all' });
      await new Promise((r) => setTimeout(r, 100));
      const second = await __lifelineImport.run(__f.slow, { records: __f.photo, categories: 'all' });
      __lifelineImport.cancel();
      const firstRun = await a;
      return { second: second.reason, cancelled: firstRun.cancelled, ok: firstRun.ok, inTimeline: __lifelineUndo.data().events.some((e) => e.source && e.source.day === '2019-07-01') };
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
      return { est, videos: data.events[0].videos.length, dayFull: made.dayFull, max: LLImport.MAX_DAY_VIDEOS };
    })()`);
    expect(pure.est >= 4000, `the size estimate of 1,000 Arabic letters is ${pure.est} bytes (they take 4,000 in the file)`);
    expect(pure.videos === pure.max && pure.dayFull === 5, `a day with too many videos: ${JSON.stringify(pure)}`);

    // A refused video upload reaches the page with its status, not as "no answer" (0).
    const refused = await b.ev(`(async () => {
      const status = (p) => p.then(() => 200, (e) => e.status);
      const big = new Blob([new Uint8Array(20 * 1024 * 1024)], { type: 'video/mp4' });
      return [await status(LLImport.putVideo('NOT-A-NAME.mp4', big)), await status(LLImport.putVideo('fb0123456789abcdef0123.mp4', big))];
    })()`);
    expect(refused[0] === 400 && refused[1] === 415, `refused video uploads answered ${refused.join(' and ')} (expected 400 and 415)`);
    expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ')}`);

    // With LifeLine's server gone: the copy stops ('server-gone') before any memory is made, and an
    // import with nothing to copy says its memories are not saved ('not-saved') but keeps them.
    await b.stopServer();
    const gone = await b.ev(`__lifelineImport.run(__f.src, { records: __f.photo, categories: 'all' })`);
    expect(!gone.ok && gone.reason === 'server-gone' && !(await b.ev(`__lifelineUndo.data().events.some((e) => e.source && e.source.day === '2019-07-01')`)), `an import with the server gone gave ${JSON.stringify({ ok: gone.ok, reason: gone.reason })}`);
    const unsaved = await b.ev(`__lifelineImport.run(__f.src, { records: __f.words, categories: 'all' })`);
    expect(!unsaved.ok && unsaved.reason === 'not-saved' && unsaved.posts.added === 1 && (await b.ev(`__lifelineUndo.data().events.some((e) => e.source && e.source.day === '2019-06-01')`)), `an import that could not be saved gave ${JSON.stringify({ ok: unsaved.ok, reason: unsaved.reason, added: unsaved.posts.added })}`);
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
  process.env.LIFELINE_IMPORT_DIR = FIXTURE;
  let b;
  try {
    b = await browser.open({ dataDir: dir, width: 1400, height: 900 });
  } finally {
    delete process.env.LIFELINE_IMPORT_DIR;
  }
  const run = (opts) => b.ev(`__lifelineImport.run(null, ${JSON.stringify(opts)})`);
  const undoAll = async () => {
    for (let i = 0; i < 10 && (await imported(b)); i++) await b.ev('__lifelineUndo.undo(); 1');
    expect((await imported(b)) === 0, 'Undo did not take the import away');
  };
  try {
    await b.waitFor(`window.__lifelineImport && window.LLImport && window.LLFacebook && document.querySelector('#lanes [data-ev="e1"]')`, 10000).catch(() => { throw new Error('the app, the reader or the import part did not load'); });

    // The scan matches the expected counts, through the dev source and through picked File objects.
    const scan = await b.ev('__lifelineImport.scan()');
    const want = expected.scan || expected.summary || expected;
    const cmp = sameLeaves(want, scan);
    expect(cmp.n >= 5, `facebook-expected.json and the scan share only ${cmp.n} numbers`);
    expect(!cmp.bad.length, `the scan differs from facebook-expected.json:\n    ${cmp.bad.slice(0, 8).join('\n    ')}`);
    expect(!/203\.0\.113\.7|Upload IP/i.test(JSON.stringify(scan)), 'a private row of the backup reached the scan');
    const viaFiles = await b.ev(`(async () => {
      const dev = await LLImport.devSource();
      const files = [];
      for (const x of await dev.list()) { const f = new File([await dev.file(x.path)], x.path.split('/').pop()); Object.defineProperty(f, 'webkitRelativePath', { value: x.path }); files.push(f); }
      return __lifelineImport.scan(__lifelineImport.source(files));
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
    expect(r.posts.added === 16 && r.made.postDays === 13 && r.made.mediaDays === 7, `expected 16 posts on 13 days and 7 photos days, got ${r.posts.added} posts, ${r.made.postDays} and ${r.made.mediaDays} days`);
    // The photo the backup names but doesn't hold is left out and counted (absent), never tried as a failure.
    expect(r.photos.failed === 0 && r.photos.absent === 1 && r.videos.unplayable === 1 && r.photos.copied === 6 && r.videos.copied === 2, `the files: ${JSON.stringify({ photos: r.photos, videos: r.videos })}`);
    const files = photosIn(dir);
    expect(files.length === 16, `expected 16 files in photos/ (6 photos and their thumbnails, 2 videos and their posters), found ${files.length}: ${files.join(', ')}`);
    expect(files.some((n) => /^fb[0-9a-f]{22}\.png$/.test(n)) && files.filter((n) => /\.mp4$/.test(n)).length === 2 && !files.some((n) => /\.tmp$/.test(n)), `the extensionless PNG and MP4 were not stored with their right extensions: ${files.join(', ')}`);
    const d = await b.ev(`__lifelineUndo.data().events.filter((e) => e.source)`);
    const postsDay = (day) => d.find((e) => e.source.part === 'posts' && e.source.day === day);
    const m2 = postsDay('2019-03-02');
    const a14 = postsDay('2019-04-14');
    expect(m2 && m2.posts.length === 3 && a14 && a14.videos && a14.videos.length === 1, 'the days of 2 March or 14 April are wrong');
    await openCard(b, m2.id, m2.title.slice(0, 20));
    expect((await b.ev(`document.querySelectorAll('#daySheet .ds-post').length`)) === 3, 'the day sheet of 2 March does not show 3 posts');
    await openCard(b, a14.id, a14.title.slice(0, 20));
    expect(await b.ev(`!!document.querySelector('#daySheet .ds-video .ds-play img[src^="photos/"]')`), 'the day sheet of 14 April has no video with a still picture');
    const may3 = postsDay('2019-05-03');
    if (may3) await openCard(b, may3.id, may3.title.slice(0, 12));
    expect(!(await b.ev('window.__xss')) && !(await b.ev(`document.querySelector('[href^="javascript:" i], [src^="javascript:" i]')`)), 'markup from the backup ran or a javascript: address reached the page');
    await b.key('Escape');
    const video = a14.videos[0].file;
    const range = await b.ev(`fetch('photos/${video}', { headers: { Range: 'bytes=0-99' } }).then(async (r) => [r.status, (await r.arrayBuffer()).byteLength])`);
    expect(range[0] === 206 && range[1] === 100, `Range on a stored video gave ${range}`);

    // A second run adds nothing and copies nothing.
    const steps = await b.ev('__lifelineUndo.steps().past');
    const again = await run({ categories: 'all' });
    expect(again.posts.added === 0 && again.photos.copied === 0 && again.videos.copied === 0 && (await b.ev('__lifelineUndo.steps().past')) === steps, `a second run was not empty: ${JSON.stringify({ posts: again.posts, photos: again.photos, videos: again.videos })}`);

    // The backup holds the videos and their posters.
    const zip = await b.ev(`fetch('api/backup.zip').then((r) => r.arrayBuffer()).then((a) => { window.__zip = new File([a], 'LifeLine backup.zip', { type: 'application/zip' }); return [...new TextDecoder('latin1').decode(a).matchAll(/photos\\/fb[0-9a-f]{22}(?:\\.thumb)?\\.(?:mp4|jpg|png)/g)].map((m) => m[0]); })`);
    const stored = files.filter((n) => /\.mp4$/.test(n));
    expect(stored.every((n) => zip.includes(`photos/${n}`) && zip.includes(`photos/${n.replace(/\.mp4$/, '.thumb.jpg')}`)), `the backup lacks a video or its poster: ${[...new Set(zip)].join(', ')}`);
    const check = await b.ev(`fetch('api/backup.zip?check=1').then((r) => r.json())`);
    expect(check.videos === 2, `the backup check counts ${check.videos} videos, not 2`);

    // Restoring that backup puts deleted videos back.
    for (const n of stored) fs.rmSync(path.join(dir, 'photos', n));
    await b.ev(`(() => { const i = document.querySelector('#importFile'); const t = new DataTransfer(); t.items.add(window.__zip); i.files = t.files; i.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
    await b.waitFor(`document.querySelector('#modal [data-yes]')`, 5000).catch(() => { throw new Error('restoring the backup did not ask to replace the timeline'); });
    await b.click('#modal [data-yes]');
    await b.waitFor(`document.querySelector('#modal').hidden && !document.querySelector('[data-prog]')`, 15000);
    for (let i = 0; i < 40 && !stored.every((n) => fs.existsSync(path.join(dir, 'photos', n))); i++) await new Promise((res) => setTimeout(res, 100));
    expect(stored.every((n) => fs.existsSync(path.join(dir, 'photos', n))), 'restoring the backup did not put the videos back');
    await undoAll();

    // Without videos, then with them: the videos join the posts already there.
    await run({ categories: 'all', videos: false });
    expect(!(await b.ev(`__lifelineUndo.data().events.some((e) => (e.videos || []).length)`)), 'videos: false still added videos');
    const withVideos = await run({ categories: 'all' });
    const a14b = await b.ev(`__lifelineUndo.data().events.find((e) => e.source && e.source.part === 'posts' && e.source.day === '2019-04-14')`);
    expect(withVideos.posts.added === 0 && a14b.posts.some((p) => (p.videos || []).length === 1), 'the videos were not added to the posts already there');
    await undoAll();

    // Only April.
    const april = await run({ categories: 'all', from: '2019-04', to: '2019-04' });
    const days = await b.ev(`__lifelineUndo.data().events.filter((e) => e.source).map((e) => e.source.day)`);
    expect(april.ok && days.length && days.every((x) => x.startsWith('2019-04')), `from April to April brought in ${days.join(', ')}`);
    await undoAll();

    // No stories: P7 stays out.
    const noStories = await run({ categories: 'all', stories: false });
    const anyStory = await b.ev(`__lifelineUndo.data().events.some((e) => e.source && e.source.part === 'media' && [...e.photos, ...(e.videos || [])].some((x) => x.story))`);
    expect(noStories.made.mediaDays === 6 && !anyStory, `stories: false still brought in a story (${noStories.made.mediaDays} photos days)`);

    // Undo and Redo.
    const n = await imported(b);
    await b.ev('__lifelineUndo.undo(); 1');
    expect((await imported(b)) === 0, 'Undo left part of the import');
    await b.ev('__lifelineUndo.redo(); 1');
    expect((await imported(b)) === n, 'Redo did not bring the import back');
    await undoAll();

    // Cancel during the video phase: nothing changes and no half-written file is left.
    for (const f of photosIn(dir).filter((x) => /\.mp4$/.test(x))) fs.rmSync(path.join(dir, 'photos', f));
    const before = await b.ev('__lifelineUndo.data().events.length');
    const cancelled = await b.ev(`__lifelineImport.run(null, { categories: 'all', onProgress: (p) => { if (p.phase === 'videos') __lifelineImport.cancel(); } })`);
    expect(cancelled.cancelled && !cancelled.ok, `the cancelled run gave ${JSON.stringify({ ok: cancelled.ok, cancelled: cancelled.cancelled, reason: cancelled.reason })}`);
    expect((await b.ev('__lifelineUndo.data().events.length')) === before && !photosIn(dir).some((x) => /\.tmp$/.test(x)), 'a cancelled import changed the timeline or left a .tmp file');
    expect(!(await b.ev('__lifelineImport.state().running')), 'the import still says it is running');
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
  if (!alone) await part2(browser);
}

module.exports = { check };
if (require.main === module) {
  check({ alone: process.argv.includes('--alone') }).then(() => console.log('ok'), (e) => { console.error(e.message); process.exitCode = 1; });
}
