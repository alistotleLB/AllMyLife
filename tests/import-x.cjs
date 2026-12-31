#!/usr/bin/env node
/*
 * The X (Twitter) import: the reader (public/ximport.js, window.LLX), the engine's X layer
 * (import.js), and the import screen in its X mode (⋯ → Import from social media…, then X).
 * `--shots <dir>` saves the new screens.
 *
 *   node tests/import-x.cjs
 *
 * Headless Edge on a temp data folder (tests/browser.cjs), fed a small made-up X archive written here
 * in the archive's own shape (the account "ada_lagos"; pictures drawn in the page). No real memories
 * or archives are touched. Exports check(), which resolves, or throws an Error with a plain-English message.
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

// ───────────────────────────────────────────── the made-up archive, in X's shape
const ME = '900000001';
const id = (n) => `17000000000000000${String(n).padStart(2, '0')}`;
const photo = (n, tw, k) => ({ type: 'photo', id_str: `18000000000000000${n}`, url: `https://t.co/m${tw}`, media_url_https: `https://pbs.twimg.com/media/GPic${n}.jpg`, expanded_url: `https://x.com/ada_lagos/status/${id(tw)}/photo/${k}` });
const tweet = (n, created, text, extra = {}) => ({
  tweet: {
    id_str: id(n), id: id(n), created_at: created, full_text: text, display_text_range: ['0', String(Array.from(text).length)], lang: 'en', favorite_count: '3', retweet_count: '0',
    entities: { hashtags: [], symbols: [], user_mentions: [], urls: [] }, edit_info: { initial: { editTweetIds: [id(n)], editableUntil: '2024-01-01T00:00:00.000Z', editsRemaining: '5', isEditEligible: false } },
    source: '<a href="https://mobile.twitter.com" rel="nofollow">Twitter Web App</a>', ...extra,
  },
});
const LONG = 'This is a long post about the ferry, the market and everything that happened this week in the city, written in one go because it would not fit in 280 characters. It goes on about the weather, the traffic on Third Mainland Bridge, the new jollof place on Awolowo Road and the friends who came to visit from Abuja for the weekend, and it ends here.';
const TWEETS = [
  // Two photos, an &amp;, a place, and the link to its own pictures (which goes).
  tweet(1, 'Sun Dec 31 23:30:00 +0000 2023', 'First swim of the year at Tarkwa Bay &amp; it was cold https://t.co/m1', {
    coordinates: { type: 'Point', coordinates: ['3.4097', '6.3895'] },
    entities: { hashtags: [], symbols: [], user_mentions: [], urls: [], media: [photo(1, 1, 1)] },
    extended_entities: { media: [photo(1, 1, 1), photo(2, 1, 2)] },
  }),
  // A video: the best of the files the archive kept.
  tweet(2, 'Tue Jul 04 09:05:00 +0000 2023', 'Jollof for twenty https://t.co/m2', {
    extended_entities: { media: [{ type: 'video', id_str: '1800000000000000003', url: 'https://t.co/m2', media_url_https: 'https://pbs.twimg.com/amplify_video_thumb/3/img/thumb3.jpg', video_info: { variants: [
      { bitrate: '288000', content_type: 'video/mp4', url: 'https://video.twimg.com/amplify_video/3/vid/480x270/lowV3.mp4?tag=14' },
      { content_type: 'application/x-mpegURL', url: 'https://video.twimg.com/amplify_video/3/pl/list.m3u8?tag=14' },
      { bitrate: '2176000', content_type: 'video/mp4', url: 'https://video.twimg.com/amplify_video/3/vid/1280x720/highV3.mp4?tag=14' },
    ] } }] },
  }),
  // A thread: a reply to yourself is a post of your own.
  tweet(3, 'Wed Mar 15 13:00:00 +0000 2023', '@ada_lagos and part two of the story', { display_text_range: ['11', '36'], in_reply_to_status_id_str: id(9), in_reply_to_user_id_str: ME, in_reply_to_screen_name: 'ada_lagos' }),
  // A reply to someone else, with a link.
  tweet(4, 'Thu Mar 16 08:00:00 +0000 2023', '@tunde_b Congratulations! Read this: https://t.co/link4', {
    display_text_range: ['9', '55'], in_reply_to_status_id_str: '1600000000000000000', in_reply_to_user_id_str: '900000002', in_reply_to_screen_name: 'tunde_b',
    entities: { hashtags: [], symbols: [], user_mentions: [{ screen_name: 'tunde_b', indices: ['0', '8'] }], urls: [{ url: 'https://t.co/link4', expanded_url: 'https://example.com/news/ferry', display_url: 'example.com/news/ferry' }] },
  }),
  // A repost.
  tweet(5, 'Fri Mar 17 08:00:00 +0000 2023', 'RT @ifeoma_c: Market day in Lagos'),
  // An edited post: two versions, only the latest comes.
  tweet(6, 'Sat Mar 18 08:00:00 +0000 2023', 'Ferry timetable at lst', { edit_info: { initial: { editTweetIds: [id(6), id(7)], editableUntil: '2023-03-18T09:00:00.000Z', editsRemaining: '4', isEditEligible: true } } }),
  tweet(7, 'Sat Mar 18 08:05:00 +0000 2023', 'Ferry timetable at last', { edit_info: { edit: { initialTweetId: id(6), editControlInitial: { editTweetIds: [id(6), id(7)], editableUntil: '2023-03-18T09:00:00.000Z', editsRemaining: '4', isEditEligible: true } } } }),
  // A long post: its whole words are in note-tweet.js.
  tweet(8, 'Fri Jan 05 10:00:00 +0000 2024', `${LONG.slice(0, 270)}… https://t.co/long8`, { entities: { hashtags: [], symbols: [], user_mentions: [], urls: [{ url: 'https://t.co/long8', expanded_url: `https://x.com/i/web/status/${id(8)}`, display_url: 'x.com/i/web/status/1…' }] } }),
  // A photo the folder doesn't hold.
  tweet(9, 'Tue Mar 14 12:00:00 +0000 2023', 'The ferry https://t.co/m9', { extended_entities: { media: [photo(9, 9, 1)] } }),
  // Sent to X by Facebook's "share to Twitter" setting.
  tweet(10, 'Mon Mar 13 12:00:00 +0000 2023', 'Lunch by the lagoon http://fb.me/1abcDEF', { source: '<a href="http://www.facebook.com/twitter" rel="nofollow">Facebook</a>' }),
  // …and by Instagram's.
  tweet(11, 'Sun Mar 12 12:00:00 +0000 2023', 'Sunset at Elegushi https://t.co/ig11', { source: '<a href="http://instagram.com" rel="nofollow">Instagram</a>', entities: { hashtags: [], symbols: [], user_mentions: [], urls: [{ url: 'https://t.co/ig11', expanded_url: 'https://www.instagram.com/p/AbCdEf/', display_url: 'instagram.com/p/AbCdEf/' }] } }),
];
const D = 'data/';
const js = (name, list) => `window.YTD.${name}.part0 = ${JSON.stringify(list, null, 2)}`;
const PAGES = {
  [`${D}tweets.js`]: js('tweets', TWEETS),
  [`${D}manifest.js`]: `window.__THAR_CONFIG = ${JSON.stringify({ userInfo: { accountId: ME, userName: 'ada_lagos', displayName: 'Ada' }, archiveInfo: { isPartialArchive: false } }, null, 2)}`,
  // Holds the email address: never opened while manifest.js is there.
  [`${D}account.js`]: js('account', [{ account: { email: 'ada@example.com', createdVia: 'web', username: 'ada_lagos', accountId: ME, createdAt: '2009-03-28T18:00:00.000Z', accountDisplayName: 'Ada' } }]),
  [`${D}note-tweet.js`]: js('note_tweet', [{ noteTweet: { noteTweetId: '1', createdAt: '2024-01-05T10:00:01.000Z', core: { styletags: [], urls: [], text: LONG, mentions: [], cashtags: [], hashtags: [] } } }]),
  // Never read: messages and likes.
  [`${D}direct-messages.js`]: js('direct_messages', [{ dmConversation: { messages: [{ messageCreate: { text: 'a private message', createdAt: '2024-01-02T09:00:00.000Z' } }] } }]),
  [`${D}like.js`]: js('like', [{ like: { tweetId: '1', fullText: 'someone else’s words' } }]),
  'Your archive.html': '<html><body>Your archive</body></html>',
};
// What each file is made of, in the page: a picture drawn on a canvas, or a few bytes.
const FILES = { [`${D}tweets_media/${id(1)}-GPic1.jpg`]: 'photo', [`${D}tweets_media/${id(1)}-GPic2.jpg`]: 'photo', [`${D}tweets_media/${id(2)}-highV3.mp4`]: 'bytes', [`${D}direct_messages_media/123-dm.jpg`]: 'photo' };
const ROOT = 'twitter-2024-01-26-made-up-sample/';

// In the page: the archive as File objects (as the folder picker hands them over), under window.__x.
const PAGE_SIDE = (pages, files, root) => `(async () => {
  const pages = ${JSON.stringify(pages)};
  const kinds = ${JSON.stringify(files)};
  const photo = (n) => new Promise((res) => { const c = document.createElement('canvas'); c.width = 64; c.height = 48; const g = c.getContext('2d'); g.fillStyle = 'hsl(' + (n * 47) % 360 + ' 60% 50%)'; g.fillRect(0, 0, 64, 48); c.toBlob(res, 'image/jpeg', 0.8); });
  const all = {};
  for (const [p, t] of Object.entries(pages)) all[p] = new Blob([t], { type: 'text/javascript' });
  let n = 0;
  for (const [p, k] of Object.entries(kinds)) all[p] = k === 'photo' ? await photo(++n) : new Blob(['not really ' + p]);
  const asFiles = (prefix, change) => Object.entries(all).map(([p, b]) => { const f = new File([change && change[p] != null ? change[p] : b], p.split('/').pop()); Object.defineProperty(f, 'webkitRelativePath', { value: prefix + p }); return f; });
  window.__x = {
    asFiles,
    source: (prefix = ${JSON.stringify(root)}, change) => LLImport.folderSource(asFiles(prefix, change)),
    read: (o = {}) => LLX.read(window.__x.source(o.prefix, o.change), { timeZone: 'Africa/Lagos', placeName: async (lat, lon) => ({ name: 'Lagos, NG', lat, lon }), ...(o.opts || {}) }),
  };
  return Object.keys(all).length;
})()`;

function seed(dir) {
  fs.writeFileSync(path.join(dir, 'allmylife.json'), JSON.stringify({
    app: 'AllMyLife', version: 3, updatedAt: 'seed',
    settings: { name: 'Sample', birth: '1990-06-01', theme: 'auto', tourDone: true, seenVersion: VERSION },
    layers: [{ id: 'l1', name: 'Events', icon: '⭐', glyph: 'star', color: '#e2a614', kind: 'moment' }, { id: 'lf', name: 'Facebook posts', icon: '💬', glyph: '', color: '#5468c4', kind: 'moment', from: 'facebook:posts' }],
    events: [
      { id: 'e1', layerId: 'l1', title: 'Seed memory', start: '2019-01-05' },
      // A Facebook day on the same date as an X post: the two never share a memory.
      { id: 'f1', layerId: 'lf', title: 'New year', start: '2024-01-01', source: { kind: 'facebook', part: 'posts', day: '2024-01-01' }, posts: [{ id: 'p1', key: 'fbp-x-1', time: '2024-01-01T10:00:00', cat: 'status', title: '', text: 'New year' }], notes: 'New year', photos: [] },
    ],
  }));
}

async function check({ shots = null } = {}) {
  const browser = require('./browser.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-x-'));
  seed(dir);
  const b = await browser.open({ dataDir: dir, width: 1440, height: 900 });
  const text = (sel) => b.ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); return el ? el.textContent.replace(/\\s+/g, ' ').trim() : null; })()`);
  const st = () => b.ev('__allmylifeImportScreen.state()');
  try {
    await b.waitFor(`window.LLX && window.LLImport && window.__allmylifeImportScreen && document.querySelector('#lanes [data-ev="e1"]')`, 10000).catch(() => { throw new Error('the app or the X reader did not load'); });
    expect((await b.ev(PAGE_SIDE(PAGES, FILES, ROOT))) > 8, 'the made-up archive was not built in the page');

    // ── the reader
    const r = await b.ev(`__x.read().then((r) => JSON.parse(JSON.stringify(r)))`);
    expect(r.ok && r.report.pages.length === 1 && r.report.edits === 1 && r.report.longPosts === 1, `the made-up archive gave ${r.problem || JSON.stringify(r.report)}`);
    const by = Object.fromEntries(r.posts.map((p) => [p.key.slice(-2), p]));
    expect(same(r.posts.map((p) => p.key.slice(-2)), ['11', '10', '09', '03', '04', '05', '06', '02', '01', '08']), `posts in time order, one per edited post: ${r.posts.map((p) => p.key)}`);
    expect(same(r.posts.map((p) => p.cat), ['instagram', 'facebook', 'posts', 'posts', 'reply', 'repost', 'posts', 'posts', 'posts', 'posts']), `kinds: a thread is yours, one Facebook or Instagram sent is its own kind, a reply to someone else and a repost aren't: ${r.posts.map((p) => p.cat)}`);
    // UTC into Lagos time, across midnight.
    const swim = by['01'];
    expect(swim.time === '2024-01-01T00:30:00' && swim.day === '2024-01-01' && swim.key === `xp-${id(1)}`, `11:30 PM UTC on 31 December is ${swim.time} in Lagos`);
    expect(swim.text === 'First swim of the year at Tarkwa Bay & it was cold' && swim.media.length === 2 && swim.place && swim.place.name === 'Lagos, NG' && swim.place.lat === 6.3895 && swim.url === `https://x.com/i/web/status/${id(1)}`, `a two-photo post with a place: ${JSON.stringify(swim)}`);
    expect(by['03'].text === 'and part two of the story' && by['03'].title === '', `a thread's words without the name in front: ${JSON.stringify(by['03'])}`);
    expect(by['04'].text === 'Congratulations! Read this:' && by['04'].title === 'Replying to @tunde_b' && same(by['04'].links, [{ url: 'https://example.com/news/ferry', label: '' }]), `a reply with a link: ${JSON.stringify(by['04'])}`);
    expect(by['05'].text === 'Market day in Lagos' && by['05'].title === 'Reposted from @ifeoma_c', `a repost: ${JSON.stringify(by['05'])}`);
    expect(by['06'].text === 'Ferry timetable at last' && by['06'].url.endsWith(id(7)) && by['06'].time === '2023-03-18T09:00:00', `an edited post, latest words, dated when first posted: ${JSON.stringify(by['06'])}`);
    expect(by['08'].text === LONG && same(by['08'].links, []), `a long post's whole words, and no card linking to itself: ${by['08'].text.slice(-40)} ${JSON.stringify(by['08'].links)}`);
    const m = (k) => r.media.find((x) => x.key === k);
    expect(m('xm-180000000000000001').path === `${ROOT}${D}tweets_media/${id(1)}-GPic1.jpg` && m('xm-180000000000000001').postOnly && m('xm-180000000000000001').postKey === swim.key, `a post's photo: ${JSON.stringify(m('xm-180000000000000001'))}`);
    expect(m('xm-1800000000000000003').type === 'video' && m('xm-1800000000000000003').path.endsWith('-highV3.mp4'), `a post's video: ${JSON.stringify(m('xm-1800000000000000003'))}`);
    expect(m('xm-180000000000000009').path === '' && r.report.missingFiles === 1 && by['09'].media[0] === 'xm-180000000000000009', 'a photo the folder lacks is counted as missing, and its post keeps it');
    expect(r.media.length === 4 && !r.media.some((x) => /direct_messages/.test(x.path)), `only the posts' photos and videos are read: ${r.media.map((x) => x.path).join(' | ')}`);
    expect(!/private message|someone else|ada@example/.test(JSON.stringify(r)), 'something from a message, a like or the account reached the records');

    // Problems: no archive, a file cut short, too many posts without a date; and the older archive.
    const problems = await b.ev(`(async () => {
      const t = ${JSON.stringify(PAGES[`${D}tweets.js`])};
      const none = await LLX.read(LLImport.memorySource('x', { 'notes/readme.txt': 'hi', 'data/like.js': 'window.YTD.like.part0 = []' }));
      const cut = await __x.read({ change: { '${D}tweets.js': t.slice(0, 900) } });
      const undated = await __x.read({ change: { '${D}tweets.js': t.replace('Tue Jul 04 09:05:00 +0000 2023', 'yesterday').replace('Thu Mar 16 08:00:00 +0000 2023', 'last week') } });
      const old = await LLX.read(LLImport.memorySource('o', { 'tweets/data/js/tweets/2012_05.js': 'Grailbird.data.tweets_2012_05 = [{ "id_str": "5", "created_at": "2012-05-01 10:00:00 +0000", "text": "Old times &amp; good" }]' }), { timeZone: 'Africa/Lagos' });
      return [none.problem, cut.problem, undated.problem, old.ok && old.posts.length, old.ok && old.posts[0].text, old.ok && old.posts[0].time];
    })()`);
    expect(same(problems, ['no-backup', 'unreadable', 'dates', 1, 'Old times & good', '2012-05-01T11:00:00']), `no archive, a file cut short, undated posts, the older archive: ${JSON.stringify(problems)}`);
    // Two copies in one folder: every post once.
    const twice = await b.ev(`(async () => { const r = await LLX.read(LLImport.folderSource([...__x.asFiles('a/'), ...__x.asFiles('b/')])); return [r.ok, r.posts.length, r.report.merged]; })()`);
    expect(same(twice, [true, 10, 10]), `two copies of the archive: ${JSON.stringify(twice)}`);

    // Review fixes: account.js unopened; a broken entry; a long post with a link early on; the same
    // picture in two posts with only the second's copy; the older archive's pictures; Cancel at the end.
    const fixes = await b.ev(`(async () => {
      const src = __x.source();
      const opened = [];
      const text = src.text.bind(src);
      src.text = (p) => (opened.push(p), text(p));
      const r = await LLX.read(src, { timeZone: 'Africa/Lagos' });
      const t = ${JSON.stringify(PAGES[`${D}tweets.js`])};
      const head = 'window.YTD.tweets.part0 = ';
      const LONG2 = ${JSON.stringify(LONG.replace('This is a long post', 'And another long post'))};
      const list = JSON.parse(t.slice(head.length));
      const tw = (n, created, text, extra) => ({ tweet: { id_str: n, created_at: created, full_text: text, entities: { urls: [] }, ...extra } });
      const more = [...list,
        tw('31', 'Wed Mar 01 08:00:00 +0000 2023', 'Broken one', { extended_entities: { media: {} }, edit_info: { initial: { editTweetIds: '31' } } }),
        tw('32', 'Thu Mar 02 08:00:00 +0000 2023', 'See https://t.co/early1 for the full story of the day we took the ferry to Tarkwa Bay and the long… https://t.co/more32', {}),
        tw('33', 'Fri Mar 03 08:00:00 +0000 2023', 'Shared twice https://t.co/m33', { extended_entities: { media: [{ type: 'photo', id_str: '1899', url: 'https://t.co/m33', media_url_https: 'https://pbs.twimg.com/media/Twice.jpg' }] } }),
        tw('34', 'Sat Mar 04 08:00:00 +0000 2023', 'RT @ada_lagos: Shared twice', { extended_entities: { media: [{ type: 'photo', id_str: '1899', url: 'https://t.co/m34', media_url_https: 'https://pbs.twimg.com/media/Twice.jpg' }] } }),
        // A long reply: the name in front is in the post's text but not in its whole words.
        tw('35', 'Sun Mar 05 08:00:00 +0000 2023', '@tunde_b ' + LONG2.slice(0, 260) + '… https://t.co/more35', { display_text_range: ['9', '290'], in_reply_to_user_id_str: '900000002', in_reply_to_screen_name: 'tunde_b' }),
      ];
      const note = 'See https://t.co/early1 for the full story of the day we took the ferry to Tarkwa Bay and the long ride back, which is far too long for one post of 280 characters, so it carries on here with every detail of the waves, the boat and the people on it, and ends here.';
      const files = { '${D}tweets.js': head + JSON.stringify(more), '${D}manifest.js': ${JSON.stringify(PAGES[`${D}manifest.js`])},
        '${D}note-tweet.js': 'window.YTD.note_tweet.part0 = ' + JSON.stringify([{ noteTweet: { createdAt: '2023-03-02T08:00:01.000Z', core: { text: note, urls: [{ shortUrl: 'https://t.co/early1', expandedUrl: 'https://example.com/ferry' }] } } }, { noteTweet: { createdAt: '2023-03-05T08:00:00.000Z', core: { text: LONG2, urls: [] } } }]),
        // The other made-up pictures aren't in this copy: 4 missing, and Twice.jpg found under the second post.
        '${D}tweets_media/34-twice.jpg': 'x' };
      const r2 = await LLX.read(LLImport.memorySource('m', files), { timeZone: 'Africa/Lagos' });
      const p = (id) => r2.posts.find((x) => x.key === 'xp-' + id);
      const old = await LLX.read(LLImport.memorySource('o', { 'data/js/tweets/2012_05.js': 'Grailbird.data.tweets_2012_05 = [{ "id_str": "5", "created_at": "2012-05-01 10:00:00 +0000", "text": "Old photo http://t.co/x", "entities": { "media": [{ "id_str": "77", "url": "http://t.co/x", "media_url_https": "https://pbs.twimg.com/media/Old.jpg" }] } }, { "id_str": "6", "created_at": "2012-05-02 10:00:00 +0000", "text": "@Tunde_B well done", "in_reply_to_screen_name": "tunde_b", "in_reply_to_user_id_str": "900000002" }, { "id_str": "7", "created_at": "2012-05-03 10:00:00 +0000", "text": "@ada_lagos and more", "in_reply_to_screen_name": "ada_lagos", "in_reply_to_user_id_str": "42" }]', 'data/js/user_details.js': 'var user_details =  { "id" : "42", "screen_name" : "ada_lagos", "full_name" : "Ada" }' }));
      const ctl = new AbortController();
      let stopped = '';
      try {
        await LLX.read(__x.source(), { signal: ctl.signal, onProgress: (q) => q.total && q.done === q.total && ctl.abort() });
        stopped = 'not stopped';
      } catch (e) { stopped = e.name; }
      const tw4 = r.posts.find((x) => x.key.endsWith('${id(4)}'));
      return { opened: opened.filter((x) => /account|manifest/.test(x)).map((x) => x.split('/').pop()), threadOk: r.posts.find((x) => x.key.endsWith('${id(3)}')).cat, ok: r2.ok,
        broken: p(31) && p(31).cat, longReply: p(35) && [p(35).cat, p(35).text === LONG2], long: p(32) && [p(32).text === note.replace('https://t.co/early1', 'https://example.com/ferry'), p(32).links.map((l) => l.url).join()],
        twice: [r2.media.filter((m) => m.key === 'xm-1899').map((m) => m.path.split('/').pop()).join(), r2.report.missingFiles, p(33).media.join(), p(34).media.join()],
        old: [old.ok, old.posts[0].media.length, old.media.length, old.report.notInBackup, old.report.missingFiles, old.posts[1].text, old.posts[1].title, old.posts[2].cat, old.posts[2].text], stopped, reply: tw4.cat };
    })()`);
    expect(same(fixes.opened, ['manifest.js']) && fixes.threadOk === 'posts' && fixes.reply === 'reply', `account.js is opened, or the account is not known from manifest.js: ${JSON.stringify(fixes)}`);
    expect(same(fixes.longReply, ['reply', true]), `a long reply's whole words: ${JSON.stringify(fixes.longReply)}`);
    expect(fixes.ok && fixes.broken === 'posts', `one broken entry stops the archive: ${JSON.stringify(fixes)}`);
    expect(fixes.long && fixes.long[0] && fixes.long[1] === 'https://example.com/ferry', `a long post with a link early on: ${JSON.stringify(fixes.long)}`);
    expect(same(fixes.twice, ['34-twice.jpg', 4, 'xm-1899', 'xm-1899']), `the same picture in two posts: ${JSON.stringify(fixes.twice)}`);
    expect(same(fixes.old, [true, 0, 0, 1, 0, 'well done', 'Replying to @tunde_b', 'posts', 'and more']), `the older archive's pictures are on X's servers, not missing from the folder: ${JSON.stringify(fixes.old)}`);
    expect(fixes.stopped === 'AbortError', `Cancel after the last file was read: ${fixes.stopped}`);

    // Many long and edited posts: each long post's words are cleaned once (not once for every post: half a minute,
    // frozen, for 20,000), the versions are listed once, and the read pauses as it goes, so Cancel is heard.
    const big = await b.ev(`(async () => {
      const at = (i) => Date.UTC(2020, 0, 1) + i * 3600000;
      const words = (i) => 'Number ' + i + ' of many posts about the ferry to Tarkwa Bay. ' + 'And it goes on. '.repeat(20);
      const tweets = [];
      const notes = [];
      for (let i = 0; i < 1200; i++) {
        const long = i >= 1100;
        const tw = { id_str: String(1000 + i), created_at: new Date(at(i)).toISOString(), full_text: long ? words(i).slice(0, 270) + '…' : words(i).slice(0, 60) };
        if (long) notes.push({ noteTweet: { createdAt: new Date(at(i) + 1000).toISOString(), core: { text: words(i), urls: [] } } });
        if (!i) tw.coordinates = { coordinates: [3.4, 6.4] };
        tweets.push({ tweet: tw });
        if (i < 200) {
          tw.edit_info = { initial: { editTweetIds: [tw.id_str, '5' + tw.id_str] } };
          tweets.push({ tweet: { ...tw, id_str: '5' + tw.id_str, full_text: 'Edited ' + i } });
        }
      }
      const src = () => LLImport.memorySource('b', { 'data/tweets.js': 'window.YTD.tweets.part0 = ' + JSON.stringify(tweets), 'data/note-tweet.js': 'window.YTD.note_tweet.part0 = ' + JSON.stringify(notes) });
      let cleaned = 0;
      let walked = 0;
      const { normalize } = String.prototype;
      const { entries } = Map.prototype;
      String.prototype.normalize = function (f) { cleaned++; return normalize.call(this, f); };
      Map.prototype.entries = function () { walked++; return entries.call(this); };
      let r;
      try {
        r = await LLX.read(src(), { timeZone: 'Africa/Lagos' });
      } finally {
        String.prototype.normalize = normalize;
        Map.prototype.entries = entries;
      }
      const ctl = new AbortController();
      const stopped = await LLX.read(src(), { signal: ctl.signal, placeName: async (lat, lon) => (setTimeout(() => ctl.abort(), 0), { name: 'Lagos, NG', lat, lon }) }).then(() => 'not stopped', (e) => e.name);
      return { ok: r.ok, posts: r.posts.length, long: r.report.longPosts, edits: r.report.edits, whole: r.posts.filter((p) => p.text.length > 280).length, edited: r.posts.filter((p) => p.text.startsWith('Edited ')).length, cleaned, walked, stopped };
    })()`);
    expect(big.ok && big.posts === 1200 && big.long === 100 && big.whole === 100 && big.edits === 200 && big.edited === 200, `many long and edited posts: ${JSON.stringify(big)}`);
    expect(big.cleaned < 12000 && big.walked < 50, `long and edited posts are read slowly (words cleaned, lists walked): ${big.cleaned}, ${big.walked}`);
    expect(big.stopped === 'AbortError', `Cancel while the posts are put together: ${big.stopped}`);
    // The long posts' words are looked up by time, not by going through them all: written here in the opposite order.
    // Of two that both fit, the first in the file is still the one taken.
    const lookup = await b.ev(`(async () => {
      const at = (i) => Date.UTC(2021, 0, 1) + i * 3600000;
      const words = (i, end) => 'Number ' + i + ' of many posts about the ferry to Tarkwa Bay. ' + 'And it goes on. '.repeat(20) + end;
      const tweets = [];
      const notes = [];
      const note = (i, late, end) => notes.unshift({ noteTweet: { createdAt: new Date(at(i) + late).toISOString(), core: { text: words(i, end), urls: [] } } });
      for (let i = 0; i < 1500; i++) {
        tweets.push({ tweet: { id_str: String(1000 + i), created_at: new Date(at(i)).toISOString(), full_text: words(i, '').slice(0, 270) + '…' } });
        note(i, i === 7 ? -5000 : 5000, 'end ' + i);
      }
      note(9, 6000, 'too late');
      note(7, 4000, 'first in the file');
      const { find } = Array.prototype;
      let looked = 0;
      Array.prototype.find = function (fn, self) { return find.call(this, (...a) => (looked++, fn.apply(self, a))); };
      let r;
      try {
        r = await LLX.read(LLImport.memorySource('b', { 'data/tweets.js': 'window.YTD.tweets.part0 = ' + JSON.stringify(tweets), 'data/note-tweet.js': 'window.YTD.note_tweet.part0 = ' + JSON.stringify(notes) }), { timeZone: 'Africa/Lagos' });
      } finally {
        Array.prototype.find = find;
      }
      return { looked, long: r.report.longPosts, ends: r.posts.filter((p, i) => !p.text.endsWith('end ' + i)).map((p) => [p.key, p.text.slice(-17)]) };
    })()`);
    expect(lookup.long === 1500 && same(lookup.ends, [['xp-1007', 'first in the file']]), `the words of long posts, by time: ${JSON.stringify(lookup)}`);
    expect(lookup.looked < 50000, `every long post is gone through for every post: ${lookup.looked} looked at`);

    // ── the engine: X's own layers, never a Facebook day; X's posts with pictures on its photos layer (1.15.0)
    const built = await b.ev(`(async () => {
      const rec = await __x.read();
      const data = JSON.parse(JSON.stringify(__allmylifeUndo.data()));
      const f = LLImport.filter(rec, { kind: 'x' });
      const stored = new Map(rec.media.filter((m) => m.path).map((m, i) => [m.key, { kind: m.type === 'video' ? 'video' : 'photo', rec: m.type === 'video' ? { id: 'v' + i, file: 'fb' + i + '.mp4', poster: '', w: 1, h: 1, dur: 1, size: 1 } : { id: 'f' + i, file: 'fb' + i + '.jpg', thumb: '', w: 1, h: 1 } }]));
      let n = 0;
      const made = LLImport.build(data, f, stored, { kind: 'x' }, { uid: () => 'u' + ++n, now: () => '2026-12-14T00:00:00Z' });
      const lay = (id) => data.layers.find((l) => l.id === id);
      const xs = data.events.filter((e) => e.source && e.source.kind === 'x');
      return { cats: [...new Set(f.posts.map((p) => p.cat))].sort(), posts: lay(made.layerIds.posts).name, from: lay(made.layerIds.posts).from, media: made.layerIds.media && [lay(made.layerIds.media).name, lay(made.layerIds.media).from, lay(made.layerIds.media).color].join('|'), media0: f.media.length, layers: data.layers.length, fb: data.events.find((e) => e.id === 'f1').posts.length,
        days: xs.length, tags: [...new Set(xs.flatMap((e) => e.tags))], newYear: xs.filter((e) => e.start === '2024-01-01').map((e) => [e.source.part, e.title, e.posts.length, e.photos.length, !!e.source.pics]),
        // Days on each layer, and whether a posts-layer day has any picture (it must not) or a photos-layer post lacks one.
        per: [...new Set(xs.map((e) => lay(e.layerId).name))].sort().map((nm) => nm + ':' + xs.filter((e) => lay(e.layerId).name === nm).length).join('|'),
        wrong: xs.filter((e) => (LLImport.homeSlot(e.source) === 'posts') === e.posts.some(LLImport.hasPics)).map((e) => e.start) };
    })()`);
    expect(same(built.cats, ['facebook', 'instagram', 'posts', 'reply']) && built.posts === 'X posts' && built.from === 'x:posts' && built.media === 'X photos|x:media|#5b6b3a' && built.media0 === 0 && built.layers === 4 && built.fb === 1 && !built.wrong.length && built.per === 'X photos:2|X posts:7', `X's layer, with reposts left out by default: ${JSON.stringify(built)}`);
    expect(built.days === 9 && same(built.tags, ['X']) && same(built.newYear, [['posts', 'First swim of the year at Tarkwa Bay & it was…', 1, 2, true]]), `the X days: ${JSON.stringify(built)}`);

    // ── the screen: ⋯ → Import from social media…, then X
    const shot = async (name) => {
      if (!shots) return;
      await browser.sleep(500);
      await b.shot(path.join(shots, `${name}.png`));
    };
    await b.click('#menuBtn');
    await b.click('#menu [data-sub="import"]');
    await b.click('#menu [data-act="social"]');
    await b.waitFor(`!document.querySelector('#fbDrawer').hidden && document.querySelector('#fbDrawer [data-fbi="plat"][data-kind="x"]')`, 3000).catch(() => { throw new Error('the drawer has no X choice'); });
    await shot('x-01-platform');
    await b.click('#fbDrawer [data-fbi="plat"][data-kind="x"]');
    await shot('x-02-x');
    const xLogo = await b.ev(`document.querySelector('#fbDrawer [data-fbi="plat"][data-kind="x"] path').getAttribute('d') === new DOMParser().parseFromString(LLPlatforms.platform('x', '2030-01-01').icon, 'image/svg+xml').querySelector('path').getAttribute('d')`);
    expect(xLogo, 'the X button shows the Twitter bird, not X’s logo');
    expect((await text('#fbiTitle')) === 'Bring in your X posts' && /Download an archive of your data/.test(await text('#fbDrawer .fbi-how')) && /twitter-2025/.test(await text('#fbDrawer .fbi-pick')), `the X drawer's words: ${await text('#fbDrawer .fbi-head')} / ${await text('#fbDrawer .fbi-how')}`);
    expect(/Grok chats are never imported/.test(await text('#fbDrawer .fbi-note')), `the privacy line: ${await text('#fbDrawer .fbi-note')}`);
    await b.ev(`(() => { const f = new File(['hello'], 'readme.txt'); Object.defineProperty(f, 'webkitRelativePath', { value: 'Holiday notes/readme.txt' }); return __allmylifeImportScreen.files([f]); })()`);
    await b.waitFor(`__allmylifeImportScreen.state().state === 'no-backup'`, 4000);
    expect(/isn’t an X backup/.test(await text('#fbDrawer .fbi-pick')), `a folder that isn't an archive: ${await text('#fbDrawer .fbi-pick')}`);
    // An X archive chosen in the Facebook drawer is read as X.
    await b.click('#fbDrawer [data-fbi="plat"][data-kind="facebook"]');
    await b.ev(`__allmylifeImportScreen.files(__x.asFiles(${JSON.stringify(ROOT)}))`);
    await b.waitFor(`__allmylifeImportScreen.state().step === 'choose' && __allmylifeImportScreen.state().calc`, 8000).catch(async () => { throw new Error(`the X archive was not read: ${JSON.stringify(await st())}`); });
    const s1 = await st();
    expect(s1.kind === 'x' && (await text('#fbiTitle')) === 'Bring in your X posts', `an X archive in the Facebook drawer: ${JSON.stringify(s1)}`);
    const kinds = await b.ev(`[...document.querySelectorAll('#fbDrawer .fbi-kind')].map((k) => k.querySelector('.nm').textContent + ':' + k.querySelector('input').checked + ':' + k.querySelector('.n').textContent)`);
    // Facebook posts are on the timeline already, so the ones Facebook sent to X start unticked;
    // Instagram's aren't, so the ones it sent start ticked.
    expect(same(kinds, ['Your posts:true:6', 'Shared from Facebook:false:1', 'Shared from Instagram:true:1', 'Replies to others:true:1', 'Reposts:false:1']), `the kinds: ${JSON.stringify(kinds)}`);
    expect(s1.calc.posts === 8 && s1.calc.media === 0, `what will be added: ${JSON.stringify(s1.calc)}`);
    await b.click('#fbDrawer .fbi-kind:has(input[value="facebook"])');
    expect((await st()).calc.posts === 9, `Shared from Facebook ticked: ${JSON.stringify((await st()).calc)}`);
    await b.click('#fbDrawer .fbi-kind:has(input[value="facebook"])');
    expect((await st()).calc.posts === 8, `Shared from Facebook unticked again: ${JSON.stringify((await st()).calc)}`);
    const lanes = await text('#lanes');
    expect(lanes.includes('X posts') && lanes.includes('X photos'), `the preview layers are not X posts and X photos: ${lanes}`);
    const lay0 = await b.ev(`[...document.querySelectorAll('#fbDrawer [data-fbi^="lay-"]')].map((x) => x.textContent + ':' + x.getAttribute('aria-checked')).join('|')`);
    expect(lay0 === 'Own layers:true|Shared with Facebook:false|One layer:false' && /^On X posts and X photos\. Change it any time in Settings\.$/.test(await text('#fbiLayS')), `the layers choice: ${lay0} / ${await text('#fbiLayS')}`);
    // The photos layer counts the posts with photos drawn on it; One layer draws one layer.
    const toAdd = () => b.ev(`[...document.querySelectorAll('#lanes text')].map((t) => t.textContent).filter((t) => / to add$|^Preview$/.test(t))`);
    const add = (await st()).calc.add;
    expect(add.photos > 0 && add.posts + add.photos === 8 && (await toAdd()).join() === `Preview,${add.posts} to add,Preview,${add.photos} to add`, `the preview layers' counts: ${JSON.stringify([await toAdd(), add])}`);
    await b.click('#fbDrawer [data-fbi="lay-one"]');
    expect((await toAdd()).join() === 'Preview,8 to add', `One layer should preview one layer: ${JSON.stringify(await toAdd())}`);
    await b.click('#fbDrawer [data-fbi="lay-own"]');
    await shot('x-03-choose');

    // Import, Done, the day sheet, then Undo takes it all back.
    await b.click('#fbiGo');
    await b.waitFor(`__allmylifeImportScreen.state().step === 'done'`, 30000).catch(async () => { throw new Error(`the import did not finish: ${JSON.stringify(await st())} ${await text('#fbDrawer .fbi-body')}`); });
    const done = await text('#fbiDoneHead');
    expect(done === 'Added 8 posts on 8 days and 2 photos.', `Done says “${done}” / “${await text('#fbiDoneLines')}”`);
    await shot('x-04-done');
    const after = await b.ev(`(() => { const D = __allmylifeUndo.data(); const xs = D.events.filter((e) => e.source && e.source.kind === 'x'); return { days: xs.length, layers: [...new Set(xs.map((e) => D.layers.find((l) => l.id === e.layerId).name))], reply: (xs.find((e) => e.start === '2023-03-16') || {}).id }; })()`);
    expect(after.days === 8 && same(after.layers.sort(), ['X photos', 'X posts']), `after the import: ${JSON.stringify(after)}`);
    const again = await b.ev(`__allmylifeImport.run(__x.source(), { kind: 'x', categories: ['posts', 'instagram', 'reply'], dryRun: true })`);
    expect(again.ok && again.plan.memories === 0 && again.plan.posts === 0, `a second import of the same archive would add: ${JSON.stringify(again.plan)}`);
    await b.ev(`document.querySelector('#fbDrawer [data-fbi="close"]')?.click(), 1`);
    await b.ev(`__allmylifeDayLayer.show(Date.UTC(2023, 2, 10), Date.UTC(2023, 2, 22)), 1`);
    await b.waitFor(`document.querySelector('#lanes [data-ev="${after.reply}"]')`, 4000).catch(() => { throw new Error('the reply\'s day is not on the timeline'); });
    await b.click(`#lanes [data-ev="${after.reply}"]`);
    await b.waitFor(`document.querySelector('#daySheet:not([hidden]) .ds-said')`, 4000).catch(async () => { throw new Error(`the reply's day sheet did not open: ${await text('#daySheet')}`); });
    const sheet = await text('#daySheet');
    expect(/Replying to @tunde_b/.test(sheet) && /You replied/.test(sheet) && /Congratulations!/.test(sheet), `the reply's day sheet: ${sheet}`);
    const logo = await b.ev(`(() => { const a = document.querySelector('#daySheet a.plat-link'); return a ? a.getAttribute('aria-label') + '|' + a.getAttribute('href') : ''; })()`);
    expect(logo === `Open in Twitter|https://x.com/i/web/status/${id(4)}`, `a 2023 post before the rename opens with Twitter's logo: ${logo}`);
    await shot('x-05-sheet');
    await b.key('Escape');
    await b.ev(`__allmylifeUndo.undo()`);
    expect((await b.ev(`__allmylifeUndo.data().events.filter((e) => e.source && e.source.kind === 'x').length`)) === 0, 'Undo did not take the X import back');

    // With no Facebook posts on the timeline (Facebook photos don't count), the ones Facebook sent to X
    // start ticked; with Instagram posts there, Instagram's start unticked and X would share Instagram's layers.
    await b.ev(`__allmylifeUndo.change((d) => {
      const f = d.events.find((e) => e.id === 'f1');
      f.source = { ...f.source, part: 'media' };
      d.layers.push({ id: 'li', name: 'Instagram posts', icon: '💬', glyph: '', color: '#b5386e', kind: 'moment', from: 'instagram:posts' });
      d.events.push({ id: 'i1', layerId: 'li', title: 'Swim', start: '2022-06-01', source: { kind: 'instagram', part: 'posts', day: '2022-06-01' }, posts: [{ id: 'q1', key: 'igp-x-1', time: '2022-06-01T10:00:00', cat: 'photos', title: '', text: 'Swim' }], notes: 'Swim', photos: [] });
    }, 'Change'), 1`);
    await b.ev(`document.querySelector('#fbDrawer [data-fbi="close"]')?.click(), 1`);
    await b.click('#menuBtn');
    await b.click('#menu [data-sub="import"]');
    await b.click('#menu [data-act="social"]');
    await b.waitFor(`document.querySelector('#fbDrawer [data-fbi="plat"][data-kind="x"]')`, 3000);
    await b.click('#fbDrawer [data-fbi="plat"][data-kind="x"]');
    await b.ev(`__allmylifeImportScreen.files(__x.asFiles(${JSON.stringify(ROOT)}))`);
    await b.waitFor(`__allmylifeImportScreen.state().step === 'choose' && __allmylifeImportScreen.state().calc`, 8000).catch(async () => { throw new Error(`the X archive was not read again: ${JSON.stringify(await st())}`); });
    const ticks = await b.ev(`[...document.querySelectorAll('#fbDrawer .fbi-kind input')].map((x) => x.value + ':' + x.checked).join()`);
    expect(ticks === 'posts:true,facebook:true,instagram:false,reply:true,repost:false' && (await st()).calc.posts === 8, `with Facebook photos and Instagram posts on the timeline: ${ticks} ${JSON.stringify((await st()).calc)}`);
    // Facebook has only photos there, so X would share Instagram's posts layer, and says so.
    const shareWith = await b.ev(`[document.querySelector('#fbDrawer [data-fbi="lay-shared"]').textContent, (LLImport.findLayer(__allmylifeUndo.data(), 'x', 'posts', true) || {}).id].join('|')`);
    expect(shareWith === 'Shared with Instagram|li', `the layers choice with Facebook photos and Instagram posts: ${shareWith}`);

    // Done counts what was put on the timeline: two pictures that are the very same file are one photo there.
    await b.ev(`document.querySelector('#fbDrawer [data-fbi="close"]')?.click(), 1`);
    await b.click('#menuBtn');
    await b.click('#menu [data-sub="import"]');
    await b.click('#menu [data-act="social"]');
    await b.waitFor(`document.querySelector('#fbDrawer [data-fbi="plat"][data-kind="x"]')`, 3000);
    await b.click('#fbDrawer [data-fbi="plat"][data-kind="x"]');
    await b.ev(`(() => { const one = __x.asFiles('').find((f) => f.name.endsWith('GPic1.jpg')); return __allmylifeImportScreen.files(__x.asFiles(${JSON.stringify(ROOT)}, { '${D}tweets_media/${id(1)}-GPic2.jpg': one })); })()`);
    await b.waitFor(`__allmylifeImportScreen.state().step === 'choose' && __allmylifeImportScreen.state().calc`, 8000).catch(async () => { throw new Error(`the X archive was not read a third time: ${JSON.stringify(await st())}`); });
    await b.click('#fbiGo');
    await b.waitFor(`__allmylifeImportScreen.state().step === 'done'`, 30000).catch(async () => { throw new Error(`the third import did not finish: ${JSON.stringify(await st())}`); });
    const one = await text('#fbiDoneHead');
    expect(/ and 1 photo\.$/.test(one), `Done, for a picture that is in the archive twice, says “${one}”`);

    expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ')}`);
  } finally {
    await b.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

module.exports = { check, PAGE_SIDE, PAGES, FILES, ROOT };
if (require.main === module) check({ shots: process.argv.includes('--shots') ? path.resolve(process.argv[process.argv.indexOf('--shots') + 1]) : null }).then(() => console.log('ok'), (e) => { console.error(e.message); process.exitCode = 1; });
