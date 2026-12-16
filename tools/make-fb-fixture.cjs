/*
 * Writes the made-up Facebook backup the import tests read (spec section 7):
 *   tests/fixtures/facebook-html/…   an HTML export, laid out and marked up like a real one
 *   tests/fixtures/facebook-json/…   the same 18 entries as JSON pages only
 *   tests/fixtures/facebook-expected.json   what a correct read and import give
 *
 *   node tools/make-fb-fixture.cjs [--clip <a small playable .mp4>]
 *
 * Everything here is invented, for the made-up Maya Okafor: no real person's words, names,
 * places, links or pictures. The pictures are drawn by this script (flat colours and shapes).
 * The one file it cannot make is the playable video: it keeps the one already in the fixture,
 * or copies the file given with --clip (a clip recorded from a canvas in headless Edge).
 * Running it again gives the same files, byte for byte.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const FIXTURES = path.join(__dirname, '..', 'tests', 'fixtures');
const HTML = path.join(FIXTURES, 'facebook-html');
const JSON_DIR = path.join(FIXTURES, 'facebook-json');
const HOME = 'your_activity_across_facebook';
const OWNER = 'Maya Okafor';
const UPLOAD_IP = '203.0.113.7'; // a documentation address; the reader must never let it through

// ───────────────────────────────────────────── pictures
// A tiny baseline JPEG writer. It uses fixed-length Huffman codes (legal, and every decoder
// reads them), which keeps it short; the files are a few hundred bytes.
function jpeg(w, h, pixel) {
  const Q = 12;
  const ZIGZAG = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63];
  const dcSymbols = [...Array(12).keys()]; // 4-bit codes
  const acSymbols = [0x00, 0xf0]; // end of block, sixteen zeros; then every run/size pair. 8-bit codes
  for (let run = 0; run < 16; run++) for (let size = 1; size <= 10; size++) acSymbols.push((run << 4) | size);
  const dc = new Map(dcSymbols.map((s, i) => [s, i]));
  const ac = new Map(acSymbols.map((s, i) => [s, i]));

  const planes = [new Float64Array(w * h), new Float64Array(w * h), new Float64Array(w * h)];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b] = pixel(x, y);
      planes[0][y * w + x] = 0.299 * r + 0.587 * g + 0.114 * b;
      planes[1][y * w + x] = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
      planes[2][y * w + x] = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
    }
  }
  const data = [];
  let acc = 0;
  let held = 0;
  const put = (value, bits) => {
    for (let i = bits - 1; i >= 0; i--) {
      acc = (acc << 1) | ((value >> i) & 1);
      if (++held === 8) {
        data.push(acc);
        if (acc === 0xff) data.push(0);
        acc = 0;
        held = 0;
      }
    }
  };
  const sizeOf = (v) => {
    let s = 0;
    for (v = Math.abs(v); v; v >>= 1) s++;
    return s;
  };
  const bitsOf = (v, s) => (v >= 0 ? v : v + (1 << s) - 1);
  const before = [0, 0, 0];
  for (let by = 0; by < h; by += 8) {
    for (let bx = 0; bx < w; bx += 8) {
      for (let c = 0; c < 3; c++) {
        const coef = new Array(64);
        for (let v = 0; v < 8; v++) {
          for (let u = 0; u < 8; u++) {
            let sum = 0;
            for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) sum += (planes[c][(by + y) * w + bx + x] - 128) * Math.cos(((2 * x + 1) * u * Math.PI) / 16) * Math.cos(((2 * y + 1) * v * Math.PI) / 16);
            coef[v * 8 + u] = Math.round((0.25 * (u ? 1 : Math.SQRT1_2) * (v ? 1 : Math.SQRT1_2) * sum) / Q);
          }
        }
        const zz = ZIGZAG.map((i) => coef[i]);
        const diff = zz[0] - before[c];
        before[c] = zz[0];
        let s = sizeOf(diff);
        put(dc.get(s), 4);
        if (s) put(bitsOf(diff, s), s);
        let last = 63;
        while (last > 0 && !zz[last]) last--;
        let run = 0;
        for (let i = 1; i <= last; i++) {
          if (!zz[i]) {
            run++;
            continue;
          }
          for (; run > 15; run -= 16) put(ac.get(0xf0), 8);
          s = sizeOf(zz[i]);
          put(ac.get((run << 4) | s), 8);
          put(bitsOf(zz[i], s), s);
          run = 0;
        }
        if (last < 63) put(ac.get(0x00), 8);
      }
    }
  }
  while (held) put(1, 1);
  const seg = (marker, bytes) => [0xff, marker, (bytes.length + 2) >> 8, (bytes.length + 2) & 255, ...bytes];
  const lengths = (bits, n) => Array.from({ length: 16 }, (_, i) => (i === bits - 1 ? n : 0));
  return Buffer.from([
    0xff, 0xd8,
    ...seg(0xe0, [0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]),
    ...seg(0xdb, [0, ...Array(64).fill(Q)]),
    ...seg(0xc0, [8, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0]),
    ...seg(0xc4, [0x00, ...lengths(4, dcSymbols.length), ...dcSymbols]),
    ...seg(0xc4, [0x10, ...lengths(8, acSymbols.length), ...acSymbols]),
    ...seg(0xda, [3, 1, 0x00, 2, 0x00, 3, 0x00, 0, 63, 0]),
    ...data,
    0xff, 0xd9,
  ]);
}
function png(w, h, pixel) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(pixel(x, y), y * (w * 3 + 1) + 1 + x * 3);
  const chunk = (type, body) => {
    const head = Buffer.alloc(4);
    head.writeUInt32BE(body.length);
    const typed = Buffer.concat([Buffer.from(type, 'latin1'), body]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(typed));
    return Buffer.concat([head, typed, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 2, 0, 0, 0], 8); // 8 bits, RGB
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
// Simple shapes on a flat background, so every picture is different and none shows anything real.
const W = 64;
const H = 48;
const SHAPES = {
  disc: (x, y) => (x - 32) ** 2 + (y - 24) ** 2 < 15 ** 2,
  band: (x, y) => y >= 18 && y < 30,
  bar: (x) => x >= 24 && x < 40,
  corner: (x, y) => x < 32 && y < 24,
  frame: (x, y) => x < 8 || y < 8 || x >= W - 8 || y >= H - 8,
  slope: (x, y) => x * H > y * W,
  cross: (x, y) => (x >= 28 && x < 36) || (y >= 20 && y < 28),
};
const draw = (shape, back, front) => (x, y) => (SHAPES[shape](x, y) ? front : back);
// Bytes that are no picture and no video, the same every run.
function junk(n) {
  const out = Buffer.alloc(n);
  let seed = 20190520;
  for (let i = 0; i < n; i++) {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    out[i] = (seed >>> 16) & 255;
  }
  out.write('not a video ', 0, 'latin1');
  return out;
}

// ───────────────────────────────────────────── the files
// Every name ends in its own made-up number. `file: null` is in the pages but not in the backup.
const MEDIA = {
  P1: { src: 'posts/media/Lagosweekend_k3J9aQ/53400011_10150000000000101.jpg', type: 'photo', make: () => jpeg(W, H, draw('disc', [28, 60, 120], [240, 170, 60])) },
  P2: { src: 'posts/media/Mobileuploads_p7Xw2B/53400013_10150000000000102.jpg', type: 'photo', make: () => jpeg(W, H, draw('band', [40, 130, 70], [245, 215, 80])) },
  P3: { src: 'posts/media/Mobileuploads_p7Xw2B/53400014_10150000000000103.jpg', type: 'photo', make: () => jpeg(W, H, draw('bar', [200, 90, 40], [250, 235, 200])) },
  P4: { src: 'posts/media/your_posts/53400015_10150000000000104.jpg', type: 'photo', make: null },
  P5: { src: 'posts/media/your_posts/53400016_10150000000000105', type: 'photo', make: () => png(W, H, draw('cross', [70, 45, 110], [235, 235, 245])) }, // a PNG with no extension
  P6: { src: 'posts/media/Lagosweekend_k3J9aQ/53400012_10150000000000106.jpg', type: 'photo', make: () => jpeg(W, H, draw('slope', [20, 110, 130], [230, 240, 235])) },
  P7: { src: 'posts/media/your_posts/53400017_10150000000000107.jpg', type: 'photo', make: () => jpeg(W, H, draw('frame', [225, 225, 215], [170, 40, 70])) },
  V1: { src: 'posts/media/videos/53400018_10150000000000201.mp4', type: 'video', make: 'clip' },
  V2: { src: 'posts/media/videos/53400019_10150000000000202', type: 'video', make: 'clip+free' }, // V1 plus an empty box: plays, but is another file. No extension
  V3: { src: 'posts/media/videos/53400020_10150000000000203.mp4', type: 'video', make: () => junk(2048) }, // cannot be played
};
const DECOY = { src: 'messages/inbox/decoy/photos/53400021_10150000000000999.jpg', make: () => jpeg(W, H, draw('corner', [90, 90, 90], [200, 200, 200])) };
const REMOTE_VIDEO = 'https://video.example.invalid/v/t42/clip-770011.mp4';
const at = (id) => `${HOME}/${MEDIA[id].src}`; // how a page names a file: from the export's root

// ───────────────────────────────────────────── the 18 entries (spec section 7)
// when: [month, day, hour, minute, second] in 2019. `cat` is what a correct reader must say.
const WORDS_17 = 'Déjà vu at the café: crème brûlée again, and nobody is surprised.\nمرحبا بكم في المقهى\n\nNaïve question: is it too late for a second coffee?';
const POSTS = [
  { n: 1, when: [3, 2, 9, 15, 0], cat: 'status', text: 'First proper day off in weeks. Coffee on the balcony and nothing planned.' },
  { n: 2, when: [3, 2, 13, 40, 10], cat: 'link', title: 'shared a link.', text: 'Saving this for the next time someone asks how to make party jollof.', link: 'https://recipes.example.org/party-jollof-for-twelve' },
  { n: 3, when: [3, 2, 21, 5, 30], cat: 'photos', title: 'added a new photo.', text: 'Sunset from the ferry back to the island.', media: [{ id: 'P1', album: 'Lagos weekend', caption: 'Sunset from the ferry back to the island.' }] },
  { n: 4, when: [3, 10, 18, 20, 0], cat: 'photos', text: 'Sunday market haul. The mangoes did not survive the walk home.', media: [{ id: 'P2', album: 'Mobile uploads', caption: 'Sunday market haul. The mangoes did not survive the walk home.' }, { id: 'P3', album: 'Mobile uploads', caption: 'The ones that made it.' }] },
  { n: 5, when: [3, 10, 18, 20, 0], cat: null, twinOf: 4, text: 'Sunday market haul. The mangoes did not survive the walk home.' },
  { n: 6, when: [3, 18, 8, 12, 45], cat: 'reshare', title: 'shared a post.', text: 'This is exactly what I was trying to say last week.', emptySlot: true },
  { n: 7, when: [3, 21, 15, 30, 0], cat: 'checkin', title: 'was at Tarkwa Bay.', place: { name: 'Tarkwa Bay', address: 'Tarkwa Bay Beach, Lagos', lat: 6.4012, lon: 3.3946, url: 'https://www.facebook.com/pages/Tarkwa-Bay/100000000000001' } },
  { n: 8, when: [4, 1, 10, 5, 20], cat: 'app', title: 'posted something via QuizApp.', item: { name: 'Which Lagos street food are you?', url: 'https://quizapp.example.invalid/result/88' } },
  { n: 9, when: [4, 5, 12, 0, 5], cat: 'review', title: 'recommends Balogun Bakery.', bare: true },
  { n: 10, when: [4, 9, 7, 45, 0], cat: 'wall', title: "wrote on Tunde Bello's profile.", text: 'Happy birthday, Tunde! Save me a slice of that cake.' },
  { n: 11, when: [4, 14, 16, 10, 30], cat: 'photos', text: 'Trying out the new camera. Colour bars count as art, right?', media: [{ id: 'V1', caption: 'Trying out the new camera. Colour bars count as art, right?' }] },
  { n: 12, when: [4, 20, 11, 11, 11], cat: 'empty' },
  { n: 13, when: [5, 3, 8, 0, 0], cat: 'status', text: '<img src=x onerror="window.__xss=1">', unsafeLink: { href: 'javascript:alert(1)', label: 'Click here for a prize' } },
  { n: 14, when: [5, 3, 19, 30, 0], cat: 'link', title: 'shared a link.', link: 'https://news.example.org/lagos-ferry-timetable-2019' },
  { n: 15, when: [5, 12, 17, 55, 0], cat: 'photos', text: 'Rainy season has started. View from the bus window.', media: [{ id: 'P4' }] },
  { n: 16, when: [5, 20, 21, 20, 0], cat: 'photos', text: 'Second attempt at filming the rain.', media: [{ id: 'V3' }] },
  { n: 17, when: [5, 27, 0, 0, 5], cat: 'photos', text: WORDS_17, media: [{ id: 'P5' }] },
  { n: 18, when: [5, 30, 18, 45, 15], cat: 'photos', text: 'The concert clip, for everyone who asked.', remoteVideo: REMOTE_VIDEO },
];
// The other pages. `taken` is the only table row a reader may use.
const ALBUMS = [
  { n: 0, name: 'Lagos weekend', description: 'Three days by the lagoon.', items: [{ id: 'P1', when: [3, 2, 21, 5, 30], caption: 'Sunset from the ferry back to the island.' }, { id: 'P6', when: [3, 3, 10, 15, 0], caption: 'Breakfast on the jetty.', taken: [2, 27, 17, 42, 10] }] },
  { n: 1, name: 'Mobile uploads', description: '', items: [{ id: 'P2', when: [3, 10, 18, 20, 0], caption: 'Sunday market haul. The mangoes did not survive the walk home.' }] },
];
const UNCATEGORIZED = [{ id: 'P5', when: [5, 27, 0, 0, 5] }, { id: 'P7', when: [4, 25, 14, 30, 0] }];
const VIDEOS = [{ id: 'V1', when: [4, 14, 16, 10, 30] }, { id: 'V2', when: [4, 16, 9, 0, 0] }, { id: 'V3', when: [5, 20, 21, 20, 0] }];
const STORIES = [{ id: 'P7', when: [4, 25, 14, 30, 0] }];

// ───────────────────────────────────────────── times
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const two = (n) => String(n).padStart(2, '0');
const printed = ([mo, d, h, mi, s]) => `${MONTHS[mo - 1]} ${two(d)}, 2019 ${h % 12 || 12}:${two(mi)}:${two(s)}${h < 12 ? 'am' : 'pm'}`; // as Facebook prints it
const dayOf = ([mo, d]) => `2019-${two(mo)}-${two(d)}`;
const timeOf = (w) => `${dayOf(w)}T${two(w[2])}:${two(w[3])}:${two(w[4])}`;
const unix = ([mo, d, h, mi, s]) => Date.UTC(2019, mo - 1, d, h, mi, s) / 1000; // the same clock time, read as UTC

// ───────────────────────────────────────────── HTML pages
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Words as Facebook writes them: line breaks are <br>, right-to-left lines sit in a span.
const words = (text) => text.split('\n').map((line) => (/[\u0600-\u06ff]/.test(line) ? `<span dir="rtl">${esc(line)}</span>` : esc(line))).join('<br />');
// The link under every entry holds a long token that is different each time; it is no id.
let tokens = 0;
const token = () => {
  let out = '';
  let seed = 7919 * ++tokens;
  while (out.length < 48) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    out += seed.toString(36);
  }
  return out.slice(0, 48);
};
const footer = (when) => `<div class="_3-94 _a6-o"><a href="https://www.facebook.com/dyi/l/?l=${token()}&amp;s=518"><div class="_a72d">${printed(when)}</div></a></div>`;
const entry = (title, body, when) => `<div class="_3-95 _a6-g">${title ? `<div class="_2ph_ _a6-h _a6-i">${esc(title)}</div>` : ''}${body}${footer(when)}</div>`;
const sectioned = (sections) => `<div class="_2ph_ _a6-p"><div>${sections.join('')}</div></div>`;
const attachments = (blocks) => `<div class="_2pin"><div>${blocks.join('')}</div></div>`;
const textSection = (html) => `<div class="_2pin"><div>${html}</div><div></div><div></div></div>`;
const nested = (inner) => `<div><div><div><div>${inner}</div></div></div></div>`;
const photoBlock = (src, album, caption) => `<div><div class="_a7nf"><div class="_a7ng"><div><a href="${esc(src)}"><img src="${esc(src)}" class="_a6_o _3-96" /></a><div>${esc(album || '')}</div><div class="_3-95">${esc(caption || '')}</div></div></div></div></div>`;
const videoTag = (src) => `<video src="${esc(src)}" controls="1"><a href="${esc(src)}"><div>Click for video:</div></a></video>`;
const videoBlock = (src, caption) => `<div><div class="_a7nf"><div class="_a7ng"><div>${videoTag(src)}<div></div><div class="_3-95">${esc(caption || '')}</div></div></div></div></div>`;

function postHtml(p) {
  const title = p.title ? `${OWNER} ${p.title}` : '';
  if (p.bare) return entry(title, '', p.when); // a title and nothing else
  const blocks = [];
  for (const m of p.media || []) blocks.push(MEDIA[m.id].type === 'video' ? videoBlock(at(m.id), m.caption) : photoBlock(at(m.id), m.album, m.caption));
  if (p.remoteVideo) blocks.push(videoBlock(p.remoteVideo, ''));
  if (p.link) blocks.push(nested(`<div><a href="${esc(p.link)}">${esc(p.link)}</a></div>`));
  if (p.unsafeLink) blocks.push(nested(`<div><a href="${esc(p.unsafeLink.href)}">${esc(p.unsafeLink.label)}</a></div>`));
  if (p.place) blocks.push(nested(`<div>Place: <a href="${esc(p.place.url)}">${esc(p.place.name)}</a> (${p.place.lat}, ${p.place.lon})</div><div>Address: ${esc(p.place.address)}</div>`));
  if (p.item) blocks.push(nested(`<div>${esc(p.item.name)}${esc(p.item.url)}</div>`));
  if (p.emptySlot) blocks.push(nested('<div></div>'));
  const sections = [];
  if (blocks.length) sections.push(attachments(blocks));
  sections.push(textSection(p.text ? words(p.text) : ''));
  return entry(title, sectioned(sections), p.when);
}
const row = (label, value) => `<tr><td class="_2pin _a6_q"><div class="_a6_r">${label}</div><div><div class="_a6_s">${value}</div></div></td></tr>`;
function mediaHtml(item) {
  const src = at(item.id);
  const rows = (item.taken ? row('Taken', printed(item.taken)) : '') + row('Upload IP address', UPLOAD_IP);
  const media = MEDIA[item.id].type === 'video' ? videoTag(src) : `<a href="${esc(src)}"><img src="${esc(src)}" class="_a6_o _3-96" /></a>`;
  return entry('', `<div class="_2ph_ _a6-p">${media}${item.caption ? `<div class="_3-95">${esc(item.caption)}</div>` : ''}<table class="_a6_p">${rows}</table></div>`, item.when);
}
// A whole page. `depth` is how many folders the page sits below the export's root.
function page(title, depth, description, entries) {
  return `<html><head><meta http-equiv="Content-Type" content="text/html; charset=utf-8" /><base href="${'../'.repeat(depth)}" />`
    + '<style type="text/css">._a6-g{background:#fff;border-radius:8px;margin:12px 0}._a6-h{font-weight:600}._a72d{color:#65676b;font-size:12px}._a70e{font-size:20px}</style>'
    + `<title>${esc(title)}</title></head><body class="_5vb_ _2yq _a7o5"><div class="clearfix _ikh"><div class="_4bl9"><div class="_li"><div class="_3a_u"><div class="_a705">`
    + `<div class="_3-8y _3-95 _a70a"><div class="_a70d"><div class="_a70e">${esc(title)}</div>${description ? `<div class="_a70f">${esc(description)}</div>` : ''}</div>`
    + `<div class="_a70c">Generated by ${OWNER} on Monday, June 1, 2020 at 9:30 AM UTC+00:00</div></div>`
    + `<div class="_a706" role="main">\n${entries.join('\n')}\n</div></div></div></div></div></div></body></html>\n`;
}

// ───────────────────────────────────────────── JSON pages (spec 2.6)
// Facebook writes UTF-8 bytes as if each were one Latin-1 character, and escapes them.
const damaged = (s) => Buffer.from(s, 'utf8').toString('latin1');
const damageAll = (v) => (typeof v === 'string' ? damaged(v) : Array.isArray(v) ? v.map(damageAll) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, damageAll(x)])) : v);
const asJson = (v) => `${JSON.stringify(damageAll(v), null, 2).replace(/[\u0080-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)}\n`;
// One media object. `upload_ip` is there, as in a real export, so the tests can prove it is dropped.
function mediaJson(id, when, { title = '', description = '', taken = null } = {}) {
  const out = { uri: at(id), creation_timestamp: unix(when) };
  if (title) out.title = title;
  if (description) out.description = description;
  const meta = { upload_ip: UPLOAD_IP };
  if (taken) meta.taken_timestamp = unix(taken);
  out.media_metadata = MEDIA[id].type === 'video' ? { video_metadata: { exif_data: [meta] } } : { photo_metadata: { exif_data: [meta] } };
  return out;
}
function postJson(p) {
  const out = { timestamp: unix(p.when) };
  const items = [];
  for (const m of p.media || []) items.push({ media: mediaJson(m.id, p.when, { title: m.album, description: m.caption }) });
  if (p.remoteVideo) items.push({ media: { uri: p.remoteVideo, creation_timestamp: unix(p.when) } });
  if (p.link) items.push({ external_context: { url: p.link } });
  if (p.unsafeLink) items.push({ external_context: { url: p.unsafeLink.href, name: p.unsafeLink.label } });
  if (p.place) items.push({ place: { name: p.place.name, coordinate: { latitude: p.place.lat, longitude: p.place.lon }, address: p.place.address, url: p.place.url } });
  if (p.item) items.push({ name: p.item.name });
  const attachments = items.length ? [{ data: items }] : [];
  if (p.emptySlot) attachments.push({ data: [] });
  if (attachments.length) out.attachments = attachments;
  if (p.text) out.data = [{ post: p.text }];
  if (p.title) out.title = `${OWNER} ${p.title}`;
  return out;
}

// ───────────────────────────────────────────── what a correct read gives
function expected(sizes) {
  const posts = POSTS.filter((p) => !p.twinOf);
  const real = posts.filter((p) => p.cat !== 'empty');
  const byCategory = {};
  for (const p of real) byCategory[p.cat] = (byCategory[p.cat] || 0) + 1;
  const perDay = {};
  for (const p of real) perDay[dayOf(p.when)] = (perDay[dayOf(p.when)] || 0) + 1;
  // Each file's day: its earliest post's, else the day its own page gives.
  const mediaDay = {};
  for (const list of [ALBUMS.flatMap((a) => a.items), UNCATEGORIZED, VIDEOS]) for (const m of list) mediaDay[m.id] = mediaDay[m.id] || dayOf(m.when);
  for (const p of posts) for (const m of p.media || []) mediaDay[m.id] = dayOf(p.when);
  const ids = Object.keys(MEDIA);
  const bytes = (type) => ids.filter((id) => MEDIA[id].type === type).reduce((n, id) => n + (sizes[id] || 0), 0);
  const kinds = (p) => (p.media || []).map((m) => MEDIA[m.id].type);
  const key = (id) => `fbm-${/(\d+)(\.\w+)?$/.exec(MEDIA[id].src)[1]}`;
  const stored = ids.filter((id) => !['P4', 'V3'].includes(id)); // P4 is not in the backup, V3 cannot be played
  return {
    about: 'What a correct read and import of the made-up Facebook backup give. Written by tools/make-fb-fixture.cjs; do not edit by hand.',
    // The reader (tests/import-reader.cjs)
    reader: {
      entries: POSTS.length,
      merged: POSTS.filter((p) => p.twinOf).length,
      posts: posts.length,
      importable: real.length,
      importableDays: Object.keys(perDay).length,
      byCategory: { ...byCategory, empty: posts.length - real.length },
      postsPerDay: perDay,
      missingFiles: 1,
      notInBackup: 1,
      media: ids.length,
      photos: ids.filter((id) => MEDIA[id].type === 'photo').length,
      videos: ids.filter((id) => MEDIA[id].type === 'video').length,
      stories: STORIES.map((s) => key(s.id)),
      zone: '+00:00',
      albums: [{ name: 'Lagos weekend', kind: 'named', count: 2, description: 'Three days by the lagoon.' }, { name: 'Mobile uploads', kind: 'mobile', count: 2, description: '' }],
      postList: posts.map((p) => ({ n: p.n, time: timeOf(p.when), day: dayOf(p.when), cat: p.cat, title: p.title || '', text: p.text || '', media: (p.media || []).map((m) => key(m.id)) })),
      mediaList: ids.map((id) => ({ id, key: key(id), type: MEDIA[id].type, day: mediaDay[id], inBackup: !!MEDIA[id].make, inPost: posts.some((p) => (p.media || []).some((m) => m.id === id)) })),
    },
    // A full import (tests/import-flow.cjs)
    import: {
      posts: real.length,
      postDays: Object.keys(perDay).length,
      photosStored: stored.filter((id) => MEDIA[id].type === 'photo').length,
      videosStored: stored.filter((id) => MEDIA[id].type === 'video').length,
      filesInPhotosFolder: 16, // 6 photos and their thumbnails, 2 videos and their still pictures
      photosFailed: 1,
      videosUnplayable: 1,
      mediaDays: new Set(stored.map((id) => mediaDay[id])).size,
      mediaDaysWithoutStories: new Set(stored.filter((id) => !STORIES.some((s) => s.id === id)).map((id) => mediaDay[id])).size,
      onBothLayers: stored.filter((id) => posts.some((p) => (p.media || []).some((m) => m.id === id))).map(key),
    },
    // The same numbers in the shape of LLImport.summary(), for `__allmylifeImport.scan()`
    scan: {
      ok: true,
      problem: '',
      format: 'html',
      posts: {
        total: posts.length,
        days: Object.keys(perDay).length,
        first: Object.keys(perDay).sort()[0],
        last: Object.keys(perDay).sort().pop(),
        empty: posts.length - real.length,
        byCategory,
        byYear: { 2019: { total: real.length, byCategory } },
        withPhotos: real.filter((p) => kinds(p).includes('photo')).length,
        withVideos: real.filter((p) => kinds(p).includes('video')).length,
      },
      media: {
        photos: { n: ids.filter((id) => MEDIA[id].type === 'photo').length, bytes: bytes('photo') },
        videos: { n: ids.filter((id) => MEDIA[id].type === 'video').length, bytes: bytes('video') },
        stories: STORIES.length,
        days: new Set(Object.values(mediaDay)).size,
        byYear: { 2019: { photos: ids.filter((id) => MEDIA[id].type === 'photo').length, videos: ids.filter((id) => MEDIA[id].type === 'video').length } },
        missingFiles: 1,
        notInBackup: 1,
      },
    },
  };
}

// ───────────────────────────────────────────── writing
function write(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
}
function main() {
  const arg = process.argv.indexOf('--clip');
  const clipFile = path.join(HTML, HOME, MEDIA.V1.src);
  const clipFrom = arg > 0 ? process.argv[arg + 1] : clipFile;
  if (!clipFrom || !fs.existsSync(clipFrom)) throw new Error('The playable test video is missing. Give one with --clip <file.mp4> (a small MP4 that plays in Edge).');
  const clip = fs.readFileSync(clipFrom);
  if (clip.subarray(4, 8).toString('latin1') !== 'ftyp') throw new Error('The file given with --clip is not an MP4.');

  // Start clean, so a file dropped from this script never lingers.
  fs.rmSync(HTML, { recursive: true, force: true });
  fs.rmSync(JSON_DIR, { recursive: true, force: true });

  const sizes = {};
  for (const [id, m] of Object.entries(MEDIA)) {
    if (!m.make) continue;
    const bytes = m.make === 'clip' ? clip : m.make === 'clip+free' ? Buffer.concat([clip, Buffer.from([0, 0, 0, 8, 0x66, 0x72, 0x65, 0x65])]) : m.make();
    sizes[id] = bytes.length;
    write(path.join(HTML, HOME, m.src), bytes);
  }

  const posts = path.join(HOME, 'posts');
  write(path.join(HTML, posts, 'your_posts__check_ins__photos_and_videos_1.html'), page('Your posts', 2, '', POSTS.map(postHtml)));
  for (const a of ALBUMS) write(path.join(HTML, posts, 'album', `${a.n}.html`), page(a.name, 3, a.description, a.items.map(mediaHtml)));
  write(path.join(HTML, posts, 'your_uncategorized_photos.html'), page('Your uncategorized photos', 2, '', UNCATEGORIZED.map(mediaHtml)));
  write(path.join(HTML, posts, 'your_videos.html'), page('Your videos', 2, '', VIDEOS.map(mediaHtml)));
  write(path.join(HTML, HOME, 'stories', 'archived_stories.html'), page('Archived stories', 2, '', STORIES.map((s) => entry('', sectioned([attachments([photoBlock(at(s.id), '', '')]), textSection('')]), s.when))));
  // A decoy: a message with a photo. Nothing under messages/ may ever be read.
  write(path.join(HTML, HOME, DECOY.src), DECOY.make());
  write(path.join(HTML, HOME, 'messages', 'inbox', 'decoy', 'message_1.html'), page('Decoy chat', 4, '', [
    entry('Tunde Bello', sectioned([attachments([photoBlock(`${HOME}/${DECOY.src}`, '', '')]), textSection(words('This message is a decoy. It must never be imported.'))]), [3, 4, 12, 0, 0]),
  ]));

  write(path.join(JSON_DIR, posts, 'your_posts__check_ins__photos_and_videos_1.json'), asJson(POSTS.map(postJson)));
  for (const a of ALBUMS) {
    write(path.join(JSON_DIR, posts, 'album', `${a.n}.json`), asJson({ name: a.name, photos: a.items.map((m) => mediaJson(m.id, m.when, { description: m.caption, taken: m.taken })), cover_photo: mediaJson(a.items[0].id, a.items[0].when), last_modified_timestamp: unix(a.items[0].when), description: a.description }));
  }
  write(path.join(JSON_DIR, posts, 'your_uncategorized_photos.json'), asJson({ other_photos_v2: UNCATEGORIZED.map((m) => mediaJson(m.id, m.when)) }));
  write(path.join(JSON_DIR, posts, 'your_videos.json'), asJson({ videos_v2: VIDEOS.map((m) => mediaJson(m.id, m.when)) }));
  write(path.join(JSON_DIR, HOME, 'stories', 'archived_stories.json'), asJson({ archived_stories_v2: STORIES.map((s) => ({ media: { uri: at(s.id), creation_timestamp: unix(s.when) } })) }));

  write(path.join(FIXTURES, 'facebook-expected.json'), `${JSON.stringify(expected(sizes), null, 2)}\n`);
  console.log(`Wrote the Facebook fixture: ${POSTS.length} entries, ${Object.keys(sizes).length} media files, in ${path.relative(process.cwd(), FIXTURES)}`);
}
main();
