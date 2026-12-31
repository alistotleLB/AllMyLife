#!/usr/bin/env node
/*
 * The Tumblr import: the reader (public/tmimport.js, window.LLTumblr), the engine's Tumblr layers
 * (import.js), and the import screen in its Tumblr mode (⋯ → Import from social media…, then Tumblr).
 * `--shots <dir>` saves the new screens.
 *
 *   node tests/import-tumblr.cjs
 *
 * Headless Edge on a temp data folder (tests/browser.cjs), fed a small made-up backup written here in
 * the shape of a real one of December 2026: posts.zip with a page per post, and media/. What the real
 * one didn't hold (reblogs, photo and video posts without a picture in the page, drafts, sounds) follows
 * Tumblr's own markup for them as far as it is known. No real memories or backups are touched.
 * Exports check(), which resolves, or throws an Error with a plain-English message.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const VERSION = require('../package.json').version;
function expect(cond, msg) {
  if (!cond) throw new Error(msg);
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ───────────────────────────────────────────── the made-up backup
const page = (body, when, tags = []) => `        <!DOCTYPE HTML>
        <html>
            <head>
                <meta http-equiv="Content-Type" content="text/html; charset=utf-8"/>
                <link rel="stylesheet" type="text/css" href="../style.css"/>
            </head>
            <body>
                ${body}
                                <div id="footer">
                ${when == null ? '' : `<span id="timestamp"> ${when} </span>`}
                 ${tags.map((t) => `<span class="tag">${t}</span>`).join('\n                 ')}
                                </div>
            </body>
        </html>
`;
const CUP = '&#x2615;';
const POSTS = {
  // A text post: a title, a list, a picture in the words, and two tags (one of several words).
  'html/101.html': page(`<h1>First day at the bakery</h1>
                    <p>Up at four.<br/><br/>Flour <strong>everywhere</strong> &amp; I loved it &lt;3</p>
<ul>
<li>two trays of rolls</li>
<li>one burnt thumb</li>
</ul>
<p><figure class="tmblr-full"><img alt="Trays cooling by the window" src="../../media/101_0.jpg"/></figure></p>`, 'March 1st, 2014 12:05am', ['bakery', 'Early Mornings']),
  // A quote (escaped twice, as Tumblr does), with nobody named; one with its source; and one with bold
  // words and a link of its own in it.
  'html/102.html': page('Some see things as they are &amp;lsquo;why&amp;rsquo;?                    <div class="caption">&mdash; </div>', 'March 2nd, 2014 12:30pm'),
  'html/103.html': page('Bread is a slow friend.                    <div class="caption">&mdash; My <a href="https://example.com/gran">grandmother</a></div>', 'March 3rd, 2014 1:00pm'),
  'html/120.html': page('Look at <b>this</b> loaf, &amp;lt;a href=&amp;quot;https://example.com/loaf&amp;quot;&amp;gt;my best&amp;lt;/a&amp;gt; yet. <div class="caption">&mdash; me</div>'.replace(/&amp;(lt|gt|quot);/g, '&$1;'), 'March 3rd, 2014 2:00pm'),
  // A post that quotes another page's footer, and mentions a blog without reblogging it.
  'html/121.html': page('<div id="footer"><span id="timestamp"> May 1st, 2001 1:00am </span></div><p>Thanks <a class="tumblr_blog" href="https://tunde.tumblr.com/">tunde</a></p>', 'March 3rd, 2014 3:00pm'),
  // A video that plays from YouTube.
  'html/104.html': page('<iframe width="500" src="https://www.youtube.com/embed/AbCdEf12345?feature=oembed&amp;origin=http://safe.txmblr.com" title="Kneading &quot;by hand&quot; | Ada"></iframe><div class="caption"><p>My first talk</p> </div>', 'March 4th, 2014 9:30pm', ['talks']),
  // A set of photos whose page names none of them, and one that isn't in the folder.
  'html/105.html': page('<div class="caption"><p>The whole team</p></div>', 'March 5th, 2014 8:00am'),
  'html/106.html': page('<img src="../media/106_0.jpg"/><div class="caption"><p>Gone from the folder</p></div>', 'March 6th, 2014 8:00am'),
  // A picture kept somewhere else on the web, and links in Tumblr's wrappers. Nothing is fetched.
  'html/107.html': page('<p>See <a href="https://t.umblr.com/redirect?z=https%3A%2F%2Fexample.com%2Foven%3Fa%3D1&amp;t=abc">the oven</a> <img src="http://pictures.example.com/oven.jpg"/> <a href="javascript:alert(1)">no</a></p><script>window.__bad = 1</script>', 'March 7th, 2014 8:00am'),
  // An answered question, a reblog, a video in the folder, a sound.
  'html/108.html': page('<strong>\n &lt;a href=&quot;https://tunde.tumblr.com/&quot;&gt;tunde&lt;/a&gt;: </strong>\n What do you bake? </div><p>Rolls, mostly.</p>', 'March 8th, 2014 8:00am'),
  'html/109.html': page('<p><a class="tumblr_blog" href="http://ifeoma.tumblr.com/post/1">ifeoma</a>:</p><blockquote><p>Market day in Lagos</p></blockquote><p>Wish I was there</p>', 'March 9th, 2014 8:00am'),
  'html/110.html': page('<video controls><source src="../../media/110.mp4" type="video/mp4"></video><div class="caption"><p>The mixer</p></div>', 'March 10th, 2014 8:00am'),
  'html/111.html': page('<audio controls src="../../media/111.mp3"></audio><div class="caption"><p>The dough song</p></div>', 'March 11th, 2014 8:00am'),
  // Two posts of the same words, a quarter of an hour apart: both are posts.
  'html/112.html': page(`<p>Tea ${CUP}</p>`, 'March 12th, 2014 8:00am'),
  'html/113.html': page(`<p>Tea ${CUP}</p>`, 'March 12th, 2014 8:15am'),
  // Kept apart by Tumblr (a draft), a message, no date, and one somebody sent.
  // Bold words before a colon inside a quote; a blog mentioned beside words of someone else's; an address too long to keep as a link.
  'html/122.html': page('Listen to <strong>me:</strong> do it. <div class="caption">&mdash; Ada</div>', 'March 12th, 2014 9:00am'),
  'html/123.html': page('<p>My talk with <a class="tumblr_blog" href="https://tunde.tumblr.com/">tunde</a> went well.</p><p>A line I liked:</p><blockquote><p>Knead, rest, repeat</p></blockquote>', 'March 12th, 2014 10:00am'),
  'html/124.html': page(`<img src="https://pictures.example.com/${'a'.repeat(2100)}.jpg"/>`, 'March 12th, 2014 11:00am'),
  'html/drafts/114.html': page('<p>a half-written draft</p>', 'March 13th, 2014 8:00am'),
  'html/messages/117.html': page('<p>a secret message</p>', 'March 13th, 2014 9:00am'),
  'messages/html/118.html': page('<p>another secret</p>', 'March 13th, 2014 9:00am'),
  'html/115.html': page('<p>dateless</p>', null),
  'html/submissions/116.html': page('<strong>\n &lt;a href=&quot;https://tumblrbot.tumblr.com/&quot;&gt;tumblrbot&lt;/a&gt;: </strong> WHAT IS YOUR FAVORITE BREAD? </div>', 'March 14th, 2014 8:00am'),
  'style.css': 'body { margin: 0 }',
  'posts_index.html': '<!doctype html><html><body></body></html>',
};
const MEDIA = { 'media/101_0.jpg': 'photo', 'media/105_1.jpg': 'photo', 'media/105_0.jpg': 'photo', 'media/105_10.jpg': 'photo', 'media/110.mp4': 'bytes', 'media/111.mp3': 'bytes', 'media/9999_0.jpg': 'photo' };

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (b) => {
  let c = 0xffffffff;
  for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
// A zip of these files; zip64: the end record says "look in the ZIP64 one", as past 65,535 posts.
function zipOf(files, { zip64 = false, store = false } = {}) {
  const parts = [];
  const dir = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = Buffer.from(name);
    const raw = Buffer.from(text);
    const z = store ? raw : zlib.deflateRawSync(raw);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0);
    h.writeUInt16LE(store ? 0 : 8, 8);
    h.writeUInt32LE(crc(raw), 14);
    h.writeUInt32LE(z.length, 18);
    h.writeUInt32LE(raw.length, 22);
    h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    h.copy(c, 8, 6, 28);
    c.writeUInt32LE(at, 42);
    parts.push(h, n, z);
    dir.push(c, n);
    at += h.length + n.length + z.length;
  }
  const cd = Buffer.concat(dir);
  const count = Object.keys(files).length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(zip64 ? 0xffff : count, 8);
  end.writeUInt16LE(zip64 ? 0xffff : count, 10);
  end.writeUInt32LE(zip64 ? 0xffffffff : cd.length, 12);
  end.writeUInt32LE(zip64 ? 0xffffffff : at, 16);
  const more = [];
  if (zip64) {
    const r = Buffer.alloc(56);
    r.writeUInt32LE(0x06064b50, 0);
    r.writeBigUInt64LE(44n, 4);
    r.writeBigUInt64LE(BigInt(count), 24);
    r.writeBigUInt64LE(BigInt(count), 32);
    r.writeBigUInt64LE(BigInt(cd.length), 40);
    r.writeBigUInt64LE(BigInt(at), 48);
    const l = Buffer.alloc(20);
    l.writeUInt32LE(0x07064b50, 0);
    l.writeBigUInt64LE(BigInt(at + cd.length), 8);
    l.writeUInt32LE(1, 16);
    more.push(r, l);
  }
  return Buffer.concat([...parts, cd, ...more, end]);
}
const b64 = (b) => b.toString('base64');

// In the page: the backup as File objects (as the folder picker hands them over), under window.__t.
const PAGE_SIDE = `(async () => {
  const bin = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const zips = ${JSON.stringify({ main: b64(zipOf(POSTS)), big: b64(zipOf(POSTS, { zip64: true, store: true })), cut: b64(zipOf(POSTS).subarray(0, 2500)), other: b64(zipOf({ 'readme.txt': 'hello' })) })};
  const photo = (n) => new Promise((res) => { const c = document.createElement('canvas'); c.width = 640; c.height = 480; const g = c.getContext('2d'); g.fillStyle = 'hsl(' + (n * 67) % 360 + ' 45% 55%)'; g.fillRect(0, 0, 640, 480); g.fillStyle = '#fff8'; g.beginPath(); g.arc(120 + n * 70, 240, 90, 0, 7); g.fill(); c.toBlob(res, 'image/jpeg'); });
  const media = {};
  let n = 0;
  for (const [p, k] of Object.entries(${JSON.stringify(MEDIA)})) media[p] = k === 'photo' ? await photo(++n) : new Blob(['not really ' + p]);
  const asFiles = (all, root = 'tumblr-made-up/') => Object.entries(all).map(([p, b]) => { const f = new File([b], p.split('/').pop()); Object.defineProperty(f, 'webkitRelativePath', { value: root + p }); return f; });
  const all = (zip = 'main') => ({ 'posts.zip': bin(zips[zip]), ...media });
  const read = (files, o) => LLTumblr.read(LLImport.folderSource(files), o);
  window.__t = { bin, zips, media, asFiles, all, read, files: (zip) => asFiles(all(zip)), source: () => LLImport.folderSource(asFiles(all())) };
  return n;
})()`;

function seed(dir) {
  fs.writeFileSync(path.join(dir, 'allmylife.json'), JSON.stringify({
    app: 'AllMyLife', version: 3, updatedAt: 'seed',
    settings: { name: 'Sample', birth: '1990-06-01', theme: 'auto', tourDone: true, seenVersion: VERSION },
    layers: [{ id: 'l1', name: 'Events', icon: '⭐', glyph: 'star', color: '#e2a614', kind: 'moment' }],
    events: [{ id: 'e1', layerId: 'l1', title: 'Seed memory', start: '2014-01-05' }],
  }));
}

async function check({ shots = null } = {}) {
  const browser = require('./browser.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-tumblr-'));
  seed(dir);
  const b = await browser.open({ dataDir: dir, width: 1440, height: 900 });
  const text = (sel) => b.ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); return el ? el.textContent.replace(/\\s+/g, ' ').trim() : null; })()`);
  const st = () => b.ev('__allmylifeImportScreen.state()');
  const shot = async (name) => {
    if (!shots) return;
    await browser.sleep(500);
    await b.shot(path.join(shots, `${name}.png`));
  };
  try {
    await b.waitFor(`window.LLTumblr && window.LLImport && window.__allmylifeImportScreen && document.querySelector('#lanes [data-ev="e1"]')`, 10000).catch(() => { throw new Error('the app or the Tumblr reader did not load'); });
    expect((await b.ev(PAGE_SIDE)) === 5, 'the made-up backup was not built in the page');

    // ── the reader
    const r = await b.ev(`__t.read(__t.files()).then((r) => JSON.parse(JSON.stringify(r)))`);
    expect(r.ok && r.report.undated === 1 && r.report.missingFiles === 1 && r.report.notInBackup === 2 && same(r.report.warnings, [{ code: 'no-date', n: 1 }, { code: 'sounds', n: 1 }]), `the made-up backup gave ${r.problem || JSON.stringify(r.report)}`);
    const by = Object.fromEntries(r.posts.map((p) => [p.key, p]));
    expect(same(r.posts.map((p) => p.key), [101, 102, 103, 120, 121, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 122, 123, 124, 114, 116].map((n) => `tb-${n}`)), `posts in time order, without the message and the dateless one: ${r.posts.map((p) => p.key)}`);
    expect(by['tb-101'].time === '2014-03-01T00:05:00' && by['tb-101'].day === '2014-03-01' && by['tb-102'].time === '2014-03-02T12:30:00', `12:05am and 12:30pm: ${by['tb-101'].time} ${by['tb-102'].time}`);
    expect(by['tb-101'].text === 'First day at the bakery\n\nUp at four.\n\nFlour everywhere & I loved it <3\n\n• two trays of rolls\n• one burnt thumb\n\n#bakery #Early Mornings', `a text post's words: ${JSON.stringify(by['tb-101'].text)}`);
    expect(by['tb-102'].text === '“Some see things as they are ‘why’?”', `a quote escaped twice, from nobody named: ${by['tb-102'].text}`);
    expect(by['tb-103'].text === '“Bread is a slow friend.”\n\n— My grandmother' && same(by['tb-103'].links, [{ url: 'https://example.com/gran', label: 'grandmother' }]), `a quote and its source: ${JSON.stringify(by['tb-103'])}`);
    expect(by['tb-120'].text === '“Look at this loaf, my best yet.”\n\n— me' && same(by['tb-120'].links, [{ url: 'https://example.com/loaf', label: 'my best' }]), `a quote with bold words and a link: ${JSON.stringify(by['tb-120'])}`);
    expect(by['tb-121'].cat === 'posts' && by['tb-121'].time === '2014-03-03T15:00:00' && by['tb-114'].cat === 'apart', `a footer and a blog's name in the words, and a draft: ${JSON.stringify([by['tb-121'], by['tb-114'].cat])}`);
    expect(r.media.filter((m) => m.caption).map((m) => `${m.key}:${m.caption}`).join() === 'tm-101_0.jpg:Trays cooling by the window', `picture descriptions: ${r.media.map((m) => m.caption)}`);
    expect(by['tb-104'].text === 'My first talk\n\n#talks' && same(by['tb-104'].links, [{ url: 'https://www.youtube.com/watch?v=AbCdEf12345', label: 'Kneading "by hand" | Ada' }]), `a YouTube video: ${JSON.stringify(by['tb-104'])}`);
    expect(same(by['tb-105'].media, ['tm-105_0.jpg', 'tm-105_1.jpg', 'tm-105_10.jpg']) && same(by['tb-106'].media, ['tm-106_0.jpg']), `photos the page doesn't name, in order, and a missing one: ${JSON.stringify([by['tb-105'].media, by['tb-106'].media])}`);
    expect(by['tb-107'].text === 'See the oven no' && same(by['tb-107'].links.map((l) => l.url).sort(), ['http://pictures.example.com/oven.jpg', 'https://example.com/oven?a=1']) && !by['tb-107'].media.length && !(await b.ev('window.__bad')), `web pictures and wrapped links: ${JSON.stringify(by['tb-107'])}`);
    expect(by['tb-108'].cat === 'posts' && by['tb-108'].text === 'tunde asked: What do you bake?\n\nRolls, mostly.', `an answered question: ${JSON.stringify(by['tb-108'].text)}`);
    expect(by['tb-109'].cat === 'reblog' && by['tb-109'].title === 'Reblogged from @ifeoma' && same(by['tb-109'].links, [{ url: 'http://ifeoma.tumblr.com/post/1', label: 'The post on ifeoma’s blog' }]) && /Market day in Lagos\n\nWish I was there$/.test(by['tb-109'].text), `a reblog: ${JSON.stringify(by['tb-109'])}`);
    expect(by['tb-122'].text === '“Listen to me: do it.”\n\n— Ada' && by['tb-123'].cat === 'posts' && same(by['tb-123'].links, [{ url: 'https://tunde.tumblr.com/', label: 'tunde' }]) && same(by['tb-121'].links, by['tb-123'].links), `bold words in a quote, and a blog mentioned beside a quote: ${JSON.stringify([by['tb-122'], by['tb-123'], by['tb-121'].links])}`);
    expect(/^Picture on the web: https:.{2100,}\.jpg$/.test(by['tb-124'].text) && !by['tb-124'].links.length, `an address too long for a link: ${JSON.stringify(by['tb-124']).slice(0, 200)}`);
    expect(by['tb-116'].cat === 'question' && by['tb-116'].text === 'tumblrbot asked: WHAT IS YOUR FAVORITE BREAD?', `a question nobody answered: ${JSON.stringify(by['tb-116'])}`);
    expect(r.media.length === 6 && r.media.every((m) => m.postOnly) && r.media.find((m) => m.key === 'tm-110.mp4').type === 'video' && !r.media.some((m) => /9999|mp3/.test(m.key)), `the pictures and videos, without the one from a message: ${r.media.map((m) => m.key)}`);
    expect(!JSON.stringify(r).includes('secret'), 'a message was read');

    // Other shapes: a ZIP64 zip, posts.zip already unzipped (alone, or beside it), the older posts/ folder.
    const shapes = await b.ev(`(async () => {
      const pages = ${JSON.stringify(Object.fromEntries(Object.entries(POSTS)))};
      const under = (p) => Object.fromEntries(Object.entries(pages).map(([k, v]) => [p + k, v]));
      const n = async (all, root) => { const r = await __t.read(__t.asFiles(all, root)); return [r.problem, r.posts.length, r.media.filter((m) => m.path).length].join(); };
      return [await n(__t.all('big')), await n({ ...under(''), ...__t.media }), await n({ ...under('posts/'), ...__t.media }), await n({ ...__t.all(), ...under('posts/') }), await n({ 'posts.zip': __t.bin(__t.zips.main) }),
        await n(__t.all('cut')), await n(__t.all('other')), await n({ 'posts.zip': __t.bin(__t.zips.other) }), await n({ 'html/5.html': '<html><body>my own page</body></html>' }), await n({ 'a.txt': 'x' })];
    })()`);
    expect(same(shapes, [',20,5', ',20,5', ',20,5', ',20,5', ',20,0', 'unreadable,0,0', 'no-backup,0,0', 'no-backup,0,0', 'no-backup,0,0', 'no-backup,0,0']), `other shapes of a backup: ${JSON.stringify(shapes)}`);
    const rest = await b.ev(`(async () => {
      const p = (when) => '<html><body><p>x</p><div id="footer"><span id="timestamp"> ' + when + ' </span></div></body></html>';
      const dates = await __t.read(__t.asFiles({ 'html/1.html': p('6 octobre 2013'), 'html/2.html': p('7 octobre 2013'), 'html/3.html': p('May 7th, 2013 1:00pm') }));
      const ctl = new AbortController();
      const stopped = await __t.read(__t.files(), { signal: ctl.signal, onProgress: (q) => q.done && ctl.abort() }).then(() => 'not stopped', (e) => e.name);
      const other = [];
      for (const k of ['LLFacebook', 'LLInstagram', 'LLX']) other.push((await window[k].read(__t.source())).problem);
      return [dates.problem, stopped, other.join(), ['February 30th, 2013 1:00pm', 'May 7th, 2013 13:00pm', 'May 7th, 2013', ''].map(LLTumblr.parseTime).join()];
    })()`);
    expect(same(rest, ['dates', 'AbortError', 'no-backup,no-backup,no-backup', ',,,']), `unknown dates, Cancel, the other readers on a Tumblr backup, impossible dates: ${JSON.stringify(rest)}`);

    // One byte wrong in a page, or a list that says there are fewer files: refused. A good copy beside a
    // bad one wins; a picture missing here but in another part of the download is found by its post's
    // number; a post whose date changed on Tumblr is still the same post; a post like one already in is another.
    const harm = await b.ev(`(async () => {
      const flip = (z, at) => { const u = __t.bin(__t.zips[z]); u[at] ^= 1; return u; };
      const big = __t.bin(__t.zips.big);
      const text = new TextDecoder('latin1').decode(big);
      const one = async (all, root) => { const r = await __t.read(__t.asFiles(all, root)); return r.problem || r.posts.length; };
      const few = __t.bin(__t.zips.main);
      few[few.length - 12] = 3;
      const cutPage = ${JSON.stringify(POSTS['html/112.html'].slice(0, 300))};
      const mixed = await __t.read(__t.asFiles({ ...__t.all(), 'html/112.html': cutPage }));
      const two = await __t.read([...__t.asFiles(__t.all(), 'b/'), ...__t.asFiles({ 'media/106_0.jpg': 'theirs' }, 'a/'), ...__t.asFiles({ 'media/logo.png': 'theirs' }, 'a/')]);
      const p = (w, id) => ({ key: 'tb-' + id, time: w + 'T08:00:00', day: w, cat: 'posts', title: '', text: 'Tea', links: [], media: [] });
      const old = [{ id: 'a', start: '2014-03-12', source: { kind: 'tumblr', part: 'posts', day: '2014-03-12' }, posts: [p('2014-03-12', 1)] }];
      const pl = LLImport.plan({ posts: [p('2014-03-20', 1), p('2014-03-12', 2)], media: [], byKey: new Map() }, LLImport.index(old, null, '', 'tumblr'));
      // The zip's list naming a post's page after another post, a page cut short with no other copy, a
      // picture of the same name in two backups, an older copy's extra picture, a thousand undated
      // drafts first, and a page with a date but no footer.
      const inList = text.lastIndexOf('html/101.html') + 7;
      const post = (id, body, when) => '<html><body>' + body + '<div id="footer">' + (when ? '<span id="timestamp"> May ' + when + 'th, 2013 1:00pm </span>' : '') + '</div></body></html>';
      const logos = await __t.read(__t.asFiles({ 'a/html/1.html': post(1, '<img src="media/logo.png">', 7), 'a/media/logo.png': 'A', 'b/html/2.html': post(2, '<img src="media/logo.png">', 8), 'b/media/logo.png': 'B',
        'a/html/3.html': post(3, 'x', 9), 'a/media/3_0.jpg': 'A', 'b/html/3.html': post(3, 'x', 9), 'b/media/3_0.jpg': 'B', 'b/media/3_1.jpg': 'B' }));
      const drafts = {};
      for (let i = 1; i <= 1001; i++) drafts['html/' + i + '.html'] = post(i, 'x');
      drafts['html/2000.html'] = post(2000, 'x', 7);
      const bare = await __t.read(__t.asFiles({ 'html/7.html': '<html><body><p>x</p><span id="timestamp">May 7th, 2013 1:00pm</span><span class="tag">bread</span></body></html>' }));
      const more = [await one({ 'posts.zip': flip('big', inList), ...__t.media }), await one({ 'html/112.html': cutPage, 'html/7.html': post(7, 'x', 7) }), logos.posts.map((x) => x.media.map((k) => logos.media.find((m) => m.key === k).path.replace(/^tumblr-made-up./, '')).join('+')).join(), await one(drafts), bare.posts.map((x) => x.text).join()];
      return [more, await one({ 'posts.zip': flip('big', text.indexOf('Flour')), ...__t.media }), await one({ 'posts.zip': few, ...__t.media }), mixed.problem || mixed.posts.length, two.media.find((m) => m.key === 'tm-106_0.jpg').path, pl.already, pl.posts.map((x) => x.key).join()];
    })()`);
    expect(same(harm, [['unreadable', 'unreadable', 'a/media/logo.png,b/media/logo.png,a/media/3_0.jpg', 1, 'x\n\n#bread'], 'unreadable', 'unreadable', 20, 'a/media/106_0.jpg', 1, 'tb-2']), `damaged and mixed backups, and a second backup: ${JSON.stringify(harm)}`);

    // A very long post keeps all its words, its tags at the end too, in posts of the same moment. A blog's address too long
    // for a link stays in the words. Pictures whose names say nothing (Arabic) keep their keys when a later backup names them
    // in another order.
    const long = await b.ev(`(async () => {
      const page = (id, body, tag = '') => ({ ['html/' + id + '.html']: '<html><body>' + body + '<div id="footer"><span id="timestamp"> May 7th, 2013 1:00pm </span>' + tag + '</div></body></html>' });
      const words = Array.from({ length: 30000 }, (_, i) => 'word' + i);
      const one = await __t.read(__t.asFiles(page(1, '<p>' + words.join(' ') + '</p>', '<span class="tag">endtag</span>')));
      const plan = LLImport.plan(one, LLImport.index([], null, '', 'tumblr'));
      const far = 'https://ada.tumblr.com/post/1?x=' + 'a'.repeat(2100);
      const re = (await __t.read(__t.asFiles(page(2, '<p><a class="tumblr_blog" href="' + far + '">ada</a>:</p><blockquote><p>Hello</p></blockquote>')))).posts[0];
      const pics = ['\u0635\u0648\u0631\u0629.jpg', '\u0628\u062d\u0631.jpg'];
      const media = Object.fromEntries(pics.map((n) => ['media/' + n, n]));
      const keys = async (names) => { const r = await __t.read(__t.asFiles({ ...page(3, names.map((n) => '<img src="../media/' + n + '">').join('')), ...media })); return Object.fromEntries(r.media.map((m) => [m.path.split('/').pop(), m.key])); };
      const [k1, k2] = [await keys(pics), await keys([...pics].reverse())];
      // Brought in, or taken off its post, in a build that numbered such pictures by their place: which one that was can't be
      // told, for this backup can have another order, so none of them is added. One with a name of its own still is.
      const again = await __t.read(__t.asFiles({ ...page(3, [...pics, '3_7.jpg'].map((n) => '<img src="../media/' + n + '">').join('')), ...media, 'media/3_7.jpg': 'own' }));
      const there = [{ id: 'a', start: '2013-05-07', source: { kind: 'tumblr', part: 'posts', day: '2013-05-07' }, posts: [{ key: 'tb-3', time: '2013-05-07T13:00:00', text: '' }] }];
      const adds = (postMedia, days = there) => { const r = LLImport.plan({ posts: again.posts, media: [], byKey: new Map(again.media.map((m) => [m.key, m])) }, LLImport.index(days, { posts: [], media: [], postMedia }, '', 'tumblr')); return [...r.topUp.flatMap((x) => x.media), ...r.posts.flatMap((x) => x.media)].map((k) => k === k1[pics[0]] ? 'first' : k === k1[pics[1]] ? 'second' : k).join(); };
      const held = [{ ...there[0], photos: [{ id: 'q', key: 'tm-3-0', file: 'q.jpg' }], posts: [{ ...there[0].posts[0], photos: ['q'] }] }];
      const off = [adds(['tm-3-1']), adds(['tm-3-1'], []), adds([], held), adds([k1[pics[1]]]), adds(['tm-4-1'])];
      return { all: one.posts.map((p) => p.text).join(' ').replace(/\\s+/g, ' ') === words.join(' ') + ' #endtag', most: Math.max(...one.posts.map((p) => p.text.length)), posts: one.posts.map((p) => p.key + '|' + p.title + '|' + p.time), planned: plan.posts.length,
        far: [re.cat, re.links.length, re.text.includes(far)], same: pics.map((n) => !!k1[n] && k1[n] === k2[n]), apart: k1[pics[0]] !== k1[pics[1]], off };
    })()`);
    expect(long.all && long.most <= 70000 && same(long.posts, ['tb-1||2013-05-07T13:00:00', ...[2, 3, 4, 5].slice(0, long.posts.length - 1).map((n) => `tb-1-part00${n}|Continued (${n} of ${long.posts.length})|2013-05-07T13:00:00`)]) && long.posts.length > 2 && long.planned === long.posts.length, `a very long post: ${JSON.stringify(long)}`);
    expect(same(long.far, ['reblog', 0, true]), `a blog's address too long for a link: ${JSON.stringify(long.far)}`);
    expect(same(long.off, ['tm-3_7.jpg', 'tm-3_7.jpg', 'tm-3_7.jpg', 'first,tm-3_7.jpg', 'first,second,tm-3_7.jpg']), `a picture taken off its post before its key changed: ${JSON.stringify(long.off)}`);
    expect(same(long.same, [true, true]) && long.apart, `pictures with Arabic names, in another order: ${JSON.stringify(long)}`);

    // ── the screen: ⋯ → Import from social media…, then Tumblr
    await b.click('#menuBtn');
    await b.click('#menu [data-sub="import"]');
    await b.click('#menu [data-act="social"]');
    await b.waitFor(`!document.querySelector('#fbDrawer').hidden && document.querySelector('#fbDrawer [data-fbi="plat"][data-kind="tumblr"]')`, 3000).catch(() => { throw new Error('the drawer has no Tumblr choice'); });
    await shot('tumblr-01-platform');
    await b.click('#fbDrawer [data-fbi="plat"][data-kind="tumblr"]');
    await shot('tumblr-02-tumblr');
    expect((await text('#fbiTitle')) === 'Bring in your Tumblr posts' && /Export/.test(await text('#fbDrawer .fbi-how')) && /posts\.zip and a folder called media/.test(await text('#fbDrawer .fbi-pick')), `the Tumblr drawer's words: ${await text('#fbDrawer .fbi-how')} / ${await text('#fbDrawer .fbi-pick')}`);
    const row = await b.ev(`(() => { const bs = [...document.querySelectorAll('#fbDrawer .fbi-plats button')].map((x) => x.getBoundingClientRect()); return [bs.length, new Set(bs.map((x) => Math.round(x.top))).size]; })()`);
    expect(same(row, [4, 1]), `the four platforms aren't on one line: ${JSON.stringify(row)}`);
    await b.ev(`(() => { const f = new File(['hello'], 'readme.txt'); Object.defineProperty(f, 'webkitRelativePath', { value: 'Holiday notes/readme.txt' }); return __allmylifeImportScreen.files([f]); })()`);
    await b.waitFor(`__allmylifeImportScreen.state().state === 'no-backup'`, 4000);
    expect(/isn’t a Tumblr backup.*posts\.zip/.test(await text('#fbDrawer .fbi-pick')), `a folder that isn't a backup: ${await text('#fbDrawer .fbi-pick')}`);
    await shot('tumblr-03-wrong-folder');
    // A Tumblr backup chosen with Facebook picked is read as Tumblr.
    await b.click('#fbDrawer [data-fbi="plat"][data-kind="facebook"]');
    await b.ev('__allmylifeImportScreen.files(__t.files())');
    await b.waitFor(`__allmylifeImportScreen.state().step === 'choose' && __allmylifeImportScreen.state().calc`, 8000).catch(async () => { throw new Error(`the Tumblr backup was not read: ${JSON.stringify(await st())}`); });
    const kinds = await b.ev(`[...document.querySelectorAll('#fbDrawer .fbi-kind')].map((k) => k.querySelector('.nm').textContent + ':' + k.querySelector('input').checked + ':' + k.querySelector('.n').textContent)`);
    expect((await st()).kind === 'tumblr' && same(kinds, ['Your posts:true:17', 'Sent to you:false:1', 'Reblogs:false:1', 'Not published:false:1']) && (await st()).calc.posts === 17, `the kinds: ${JSON.stringify(kinds)} ${JSON.stringify((await st()).calc)}`);
    const lanes = await text('#lanes');
    expect(lanes.includes('Tumblr posts') && lanes.includes('Tumblr photos'), `the preview layers: ${lanes}`);
    await shot('tumblr-04-choose');

    // Import, Done, the day sheet, a second import, then Undo.
    await b.click('#fbDrawer .fbi-kind:has(input[value="reblog"])');
    await b.click('#fbiGo');
    await b.waitFor(`__allmylifeImportScreen.state().step === 'done'`, 30000).catch(async () => { throw new Error(`the import did not finish: ${JSON.stringify(await st())} ${await text('#fbDrawer .fbi-body')}`); });
    const done = `${await text('#fbiDoneHead')} / ${await text('#fbiDoneLines')}`;
    expect(/^Added 18 posts on 12 days and 4 photos\./.test(done) && /1 post has no date AllMyLife can read, so it was left out/.test(done) && /1 sound file was left out/.test(done) && /1 photo or video wasn’t in the folder/.test(done), `Done says “${done}”`);
    await shot('tumblr-05-done');
    const after = await b.ev(`(() => { const D = __allmylifeUndo.data(); const xs = D.events.filter((e) => e.source && e.source.kind === 'tumblr'); const on = (d) => xs.find((e) => e.start === d) || {}; return { days: xs.length, layers: [...new Set(xs.map((e) => { const l = D.layers.find((x) => x.id === e.layerId); return l.name + '|' + l.from + '|' + l.color; }))].sort(), tea: (on('2014-03-12').posts || []).length, tags: [...new Set(xs.flatMap((e) => e.tags))], first: on('2014-03-01').id, title: on('2014-03-01').title, reblog: on('2014-03-09').id, video: on('2014-03-04').id }; })()`);
    expect(after.days === 12 && same(after.layers, ['Tumblr photos|tumblr:media|#2f7d5b', 'Tumblr posts|tumblr:posts|#7a4fa8']) && after.tea === 5 && same(after.tags, ['Tumblr']) && after.title === 'First day at the bakery', `after the import: ${JSON.stringify(after)}`);
    const again = await b.ev(`__allmylifeImport.run(__t.source(), { kind: 'tumblr', categories: ['posts', 'reblog'], dryRun: true })`);
    expect(again.ok && again.plan.posts === 0 && again.plan.memories === 0, `a second import of the same backup would add: ${JSON.stringify(again.plan)}`);
    // A newer backup with a post on a day already there and one on a new day: two days.
    const newer = await b.ev(`(async () => {
      const post = (when) => '<html><body><p>new</p><div id="footer"><span id="timestamp"> ' + when + ' 8:00pm </span></div></body></html>';
      const r = await __allmylifeImport.run(LLImport.folderSource(__t.asFiles({ 'html/901.html': post('March 12th, 2014'), 'html/902.html': post('April 2nd, 2014') })), { kind: 'tumblr' });
      __allmylifeUndo.undo();
      return [r.ok, r.posts.added, r.posts.days, r.eventIds.length].join();
    })()`);
    expect(newer === 'true,2,2,1', `a newer backup's two posts on two days: ${newer}`);
    await b.ev(`document.querySelector('#fbDrawer [data-fbi="close"]')?.click(), 1`);
    const open = async (id, a, z) => {
      await b.ev(`__allmylifeDayLayer.show(Date.UTC(2014, 1, ${a}), Date.UTC(2014, 2, ${z})), 1`);
      await b.waitFor(`document.querySelector('#lanes [data-ev="${id}"]')`, 4000).catch(() => { throw new Error('an imported day is not on the timeline'); });
      await b.click(`#lanes [data-ev="${id}"]`);
      await b.waitFor(`document.querySelector('#daySheet:not([hidden]) .plat-logo')`, 4000).catch(async () => { throw new Error(`the day sheet did not open: ${await text('#daySheet')}`); });
      return text('#daySheet');
    };
    const s1 = await open(after.first, 20, 12);
    expect(/First day at the bakery/.test(s1) && /two trays of rolls/.test(s1) && /#Early Mornings/.test(s1), `the first post's day sheet: ${s1}`);
    await shot('tumblr-06-sheet');
    const s2 = await open(after.reblog, 25, 16);
    expect(/You reblogged/.test(s2) && /Reblogged from @ifeoma/.test(s2) && /Wish I was there/.test(s2), `the reblog's day sheet: ${s2}`);
    if (shots) {
      await open(after.video, 25, 16);
      await shot('tumblr-07-video');
    }
    await b.key('Escape');
    // A restart keeps it all as it was.
    await browser.sleep(1500);
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'allmylife.json'), 'utf8'));
    expect(saved.events.filter((e) => e.source && e.source.kind === 'tumblr').length === 12, 'the Tumblr days were not saved');
    await b.ev(`__allmylifeUndo.undo()`);
    expect((await b.ev(`__allmylifeUndo.data().events.filter((e) => e.source && e.source.kind === 'tumblr').length`)) === 0, 'Undo did not take the Tumblr import back');
    // A layer of your own that happens to be called "Tumblr posts" stays yours.
    const own = await b.ev(`(async () => {
      __allmylifeUndo.change((d) => { d.layers.push({ id: 'mine', name: 'Tumblr posts', icon: '⭐', glyph: 'star', color: '#e2a614', kind: 'moment' }); d.events.push({ id: 'my1', layerId: 'mine', title: 'Closed my blog', start: '2015-01-05' }); }, 'A layer');
      const r = await __allmylifeImport.run(__t.source(), { kind: 'tumblr' });
      const D = __allmylifeUndo.data();
      return [r.ok, D.events.filter((e) => e.layerId === 'mine').map((e) => e.id).join(), D.layers.find((l) => l.id === 'mine').from || '', D.layers.some((l) => l.from === 'tumblr:posts')];
    })()`);
    expect(same(own, [true, 'my1', '', true]), `a layer of your own called Tumblr posts: ${JSON.stringify(own)}`);
    expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ')}`);
  } finally {
    await b.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

module.exports = { check };
if (require.main === module) {
  const at = process.argv.indexOf('--shots');
  const shots = at > 0 ? path.resolve(process.argv[at + 1]) : null;
  if (shots) fs.mkdirSync(shots, { recursive: true });
  check({ shots }).then(() => console.log('✓ tumblr'), (e) => {
    console.error(`✗ tumblr: ${e.message}`);
    process.exitCode = 1;
  });
}
