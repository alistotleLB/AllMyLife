/*
 * Writes a LARGE made-up Facebook backup, for stress-testing the import (how 1.8.0 froze for a tester):
 *
 *   npx electron tools/make-fb-stress.cjs --out <folder> [--photos 10000] [--posts 5000] [--videos 100]
 *                                         [--video-mb 12] [--small]
 *
 * It runs inside Electron only to encode real JPEGs (nativeImage): the photos are full-size
 * (up to 2048 px, a few hundred KB each, like Facebook's), so decoding them costs what a real backup's do.
 * --small makes 640 px photos instead (a quick check). Every file is different (a few bytes after the
 * picture's end, which decoders ignore), so none is deduplicated.
 * The videos are the fixture's playable clip, each made unique and padded with an empty `free` box to
 * about --video-mb MB on average.
 *
 * Everything is invented, for the made-up Maya Okafor (the same person as the small fixture): no real
 * person's words, names, places, links or pictures. The pictures are gradients with grain.
 * Laid out like a real HTML export: your_activity_across_facebook/posts/…, album/<n>.html, media/…
 */
'use strict';
const fs = require('fs');
const path = require('path');

const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : def;
};
const OUT = arg('out', '');
if (!OUT) {
  console.error('Give a folder: --out <folder>');
  process.exit(1);
}
const N_PHOTOS = Number(arg('photos', 10000));
const N_POSTS = Number(arg('posts', 5000));
const N_VIDEOS = Number(arg('videos', 100));
const VIDEO_MB = Number(arg('video-mb', 12));
const SMALL = process.argv.includes('--small');
const HOME = 'your_activity_across_facebook';
const OWNER = 'Maya Okafor';
const CLIP = path.join(__dirname, '..', 'tests', 'fixtures', 'facebook-html', HOME, 'posts', 'media', 'videos', '53400018_10150000000000201.mp4');

// A small, repeatable random source.
let seed = 20141213;
const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
const pick = (list) => list[Math.floor(rnd() * list.length)];

// ───────────────────────────────────────────── words (invented)
const OPEN = ['Finally', 'Today', 'This morning', 'Late night', 'Sunday', 'Long week, but', 'Quick update:', 'Not going to lie,', 'Guess what:', 'Small win:'];
const MID = ['the ferry was on time', 'the market had fresh mangoes', 'we tried the new bakery', 'the rain stopped just in time', 'the bus broke down again', 'my sister visited', 'the garden is finally green', 'I ran five kilometres', 'the power came back', 'we painted the kitchen'];
const END = ['and nobody is surprised.', 'which made my day.', 'more soon.', 'photos below.', 'what a week.', 'grateful for small things.', 'never again.', 'worth it.', 'see you all on Friday.', 'coffee helped.'];
const sentence = () => `${pick(OPEN)} ${pick(MID)}, ${pick(END)}`;
const text = () => Array.from({ length: 1 + Math.floor(rnd() * 3) }, sentence).join(' ');

// ───────────────────────────────────────────── HTML, as the small fixture writes it
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const two = (n) => String(n).padStart(2, '0');
const printed = (t) => {
  const d = new Date(t);
  const h = d.getUTCHours();
  return `${MONTHS[d.getUTCMonth()]} ${two(d.getUTCDate())}, ${d.getUTCFullYear()} ${h % 12 || 12}:${two(d.getUTCMinutes())}:${two(d.getUTCSeconds())}${h < 12 ? 'am' : 'pm'}`;
};
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
let tokens = 0;
const token = () => (++tokens).toString(36).padStart(12, 'q') + 'Zx9Lm2Qp7Rt4Vw8Yb3Nc6Hd1Kf5Gj0';
const footer = (t) => `<div class="_3-94 _a6-o"><a href="https://www.facebook.com/dyi/l/?l=${token()}&amp;s=518"><div class="_a72d">${printed(t)}</div></a></div>`;
const entry = (title, body, t) => `<div class="_3-95 _a6-g">${title ? `<div class="_2ph_ _a6-h _a6-i">${esc(title)}</div>` : ''}${body}${footer(t)}</div>`;
const sectioned = (sections) => `<div class="_2ph_ _a6-p"><div>${sections.join('')}</div></div>`;
const attachments = (blocks) => `<div class="_2pin"><div>${blocks.join('')}</div></div>`;
const textSection = (html) => `<div class="_2pin"><div>${html}</div><div></div><div></div></div>`;
const nested = (inner) => `<div><div><div><div>${inner}</div></div></div></div>`;
const photoBlock = (src, album, caption) => `<div><div class="_a7nf"><div class="_a7ng"><div><a href="${esc(src)}"><img src="${esc(src)}" class="_a6_o _3-96" /></a><div>${esc(album || '')}</div><div class="_3-95">${esc(caption || '')}</div></div></div></div></div>`;
const videoTag = (src) => `<video src="${esc(src)}" controls="1"><a href="${esc(src)}"><div>Click for video:</div></a></video>`;
const videoBlock = (src, caption) => `<div><div class="_a7nf"><div class="_a7ng"><div>${videoTag(src)}<div></div><div class="_3-95">${esc(caption || '')}</div></div></div></div></div>`;
const row = (label, value) => `<tr><td class="_2pin _a6_q"><div class="_a6_r">${label}</div><div><div class="_a6_s">${value}</div></div></td></tr>`;
const mediaEntry = (m, t, caption) => entry('', `<div class="_2ph_ _a6-p">${m.video ? videoTag(m.src) : `<a href="${esc(m.src)}"><img src="${esc(m.src)}" class="_a6_o _3-96" /></a>`}${caption ? `<div class="_3-95">${esc(caption)}</div>` : ''}<table class="_a6_p">${row('Upload IP address', '203.0.113.7')}</table></div>`, t);
function page(title, depth, description, entries) {
  return `<html><head><meta http-equiv="Content-Type" content="text/html; charset=utf-8" /><base href="${'../'.repeat(depth)}" />`
    + '<style type="text/css">._a6-g{background:#fff;border-radius:8px;margin:12px 0}</style>'
    + `<title>${esc(title)}</title></head><body class="_5vb_ _2yq _a7o5"><div class="clearfix _ikh"><div class="_4bl9"><div class="_li"><div class="_3a_u"><div class="_a705">`
    + `<div class="_3-8y _3-95 _a70a"><div class="_a70d"><div class="_a70e">${esc(title)}</div>${description ? `<div class="_a70f">${esc(description)}</div>` : ''}</div>`
    + `<div class="_a70c">Generated by ${OWNER} on Monday, June 1, 2020 at 9:30 AM UTC+00:00</div></div>`
    + `<div class="_a706" role="main">\n${entries.join('\n')}\n</div></div></div></div></div></div></body></html>\n`;
}

// ───────────────────────────────────────────── pictures
function bases(nativeImage) {
  const sizes = SMALL ? [[640, 480], [480, 640]] : [[2048, 1536], [1536, 2048], [2048, 1152], [960, 720]];
  const out = [];
  for (let i = 0; i < 24; i++) {
    const [w, h] = sizes[i % sizes.length];
    const buf = Buffer.alloc(w * h * 4);
    const a = [rnd() * 255, rnd() * 255, rnd() * 255];
    const b = [rnd() * 255, rnd() * 255, rnd() * 255];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const k = (x / w + y / h) / 2;
        const o = (y * w + x) * 4;
        const grain = (rnd() - 0.5) * 18;
        buf[o] = Math.max(0, Math.min(255, a[2] + (b[2] - a[2]) * k + grain)); // BGRA
        buf[o + 1] = Math.max(0, Math.min(255, a[1] + (b[1] - a[1]) * k + grain));
        buf[o + 2] = Math.max(0, Math.min(255, a[0] + (b[0] - a[0]) * k + grain));
        buf[o + 3] = 255;
      }
    }
    out.push(nativeImage.createFromBitmap(buf, { width: w, height: h }).toJPEG(85));
  }
  return out;
}
// The same picture with its own bytes after the end marker: another file, the same decoding cost.
const unique = (jpg, n) => Buffer.concat([jpg, Buffer.from(`ALLMYLIFE-STRESS-${n}-${'x'.repeat(16)}`)]);
// The fixture clip, made unique and padded with a `free` box (players skip it).
function video(clip, n) {
  const pad = Math.max(16, Math.round(VIDEO_MB * 1024 * 1024 * (0.3 + rnd() * 1.4)));
  const box = Buffer.alloc(pad);
  box.writeUInt32BE(pad, 0);
  box.write('free', 4, 'latin1');
  box.write(`ALLMYLIFE-STRESS-${n}`, 8, 'latin1');
  return Buffer.concat([clip, box]);
}

function write(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
}

async function main() {
  const { app, nativeImage } = require('electron');
  await app.whenReady();
  const t0 = Date.now();
  fs.rmSync(OUT, { recursive: true, force: true });
  const root = path.join(OUT, HOME);
  const pics = bases(nativeImage);
  const clip = fs.readFileSync(CLIP);
  let fileNo = 53500000;
  let bytes = 0;
  const newPhoto = (folder) => {
    const n = ++fileNo;
    const rel = `posts/media/${folder}/${n}_10150000${String(n).padStart(8, "0")}.jpg`;
    const data = unique(pics[n % pics.length], n);
    bytes += data.length;
    write(path.join(root, rel), data);
    return { src: `${HOME}/${rel}` };
  };
  const newVideo = () => {
    const n = ++fileNo;
    const rel = `posts/media/videos/${n}_10150000${String(n).padStart(8, "0")}.mp4`;
    const data = video(clip, n);
    bytes += data.length;
    write(path.join(root, rel), data);
    return { src: `${HOME}/${rel}`, video: true };
  };

  // Posts from 2010 to 2019, about two a day on the days that have any.
  const START = Date.UTC(2010, 0, 1);
  const SPAN = Date.UTC(2020, 0, 1) - START;
  const times = Array.from({ length: N_POSTS }, () => START + Math.floor(rnd() * SPAN / 1000) * 1000).sort((x, y) => y - x); // newest first, as Facebook lists them
  const postPhotos = Math.round(N_PHOTOS * 0.3);
  const postVideos = Math.round(N_VIDEOS * 0.6);
  let photosLeft = postPhotos;
  let videosLeft = postVideos;
  const posts = [];
  for (let i = 0; i < N_POSTS; i++) {
    const t = times[i];
    const media = [];
    const left = N_POSTS - i;
    if (photosLeft > 0 && rnd() < Math.min(1, (photosLeft / left) / 2.5)) {
      const k = Math.min(photosLeft, 1 + Math.floor(rnd() * 4));
      for (let j = 0; j < k; j++) media.push(newPhoto('Mobileuploads_p7Xw2B'));
      photosLeft -= k;
    }
    if (videosLeft > 0 && rnd() < videosLeft / left) {
      media.push(newVideo());
      videosLeft--;
    }
    const words = text();
    const blocks = media.map((m) => (m.video ? videoBlock(m.src, words) : photoBlock(m.src, 'Mobile uploads', rnd() < 0.5 ? words : '')));
    if (!media.length && rnd() < 0.2) blocks.push(nested(`<div><a href="https://news.example.org/story-${i}">https://news.example.org/story-${i}</a></div>`));
    const sections = [];
    if (blocks.length) sections.push(attachments(blocks));
    sections.push(textSection(esc(words)));
    const title = media.length ? `${OWNER} added ${media.length} new photos.` : blocks.length ? `${OWNER} shared a link.` : '';
    posts.push(entry(title, sectioned(sections), t));
  }
  // One posts page per 2,000, as larger exports are split.
  for (let p = 0; p * 2000 < posts.length; p++) write(path.join(root, 'posts', `your_posts__check_ins__photos_and_videos_${p + 1}.html`), page('Your posts', 2, '', posts.slice(p * 2000, p * 2000 + 2000)));

  // The rest of the photos in albums of up to 500, with uncategorized ones; the rest of the videos.
  const rest = N_PHOTOS - postPhotos;
  const uncategorized = Math.round(rest * 0.1);
  let albumNo = 0;
  for (let left = rest - uncategorized; left > 0; left -= 500, albumNo++) {
    const name = `Album ${albumNo + 1}`;
    const items = [];
    for (let j = 0; j < Math.min(500, left); j++) items.push(mediaEntry(newPhoto(`Album${albumNo + 1}_a${albumNo}Qz`), START + Math.floor(rnd() * SPAN / 1000) * 1000, rnd() < 0.3 ? sentence() : ''));
    write(path.join(root, 'posts', 'album', `${albumNo}.html`), page(name, 3, 'Made-up album for a stress test.', items));
  }
  const unc = [];
  for (let j = 0; j < uncategorized; j++) unc.push(mediaEntry(newPhoto('your_posts'), START + Math.floor(rnd() * SPAN / 1000) * 1000, ''));
  write(path.join(root, 'posts', 'your_uncategorized_photos.html'), page('Your uncategorized photos', 2, '', unc));
  const vids = [];
  for (let j = 0; j < N_VIDEOS - postVideos; j++) vids.push(mediaEntry(newVideo(), START + Math.floor(rnd() * SPAN / 1000) * 1000, ''));
  write(path.join(root, 'posts', 'your_videos.html'), page('Your videos', 2, '', vids));

  console.log(`Wrote a made-up backup in ${OUT}: ${N_POSTS} posts, ${N_PHOTOS} photos, ${N_VIDEOS} videos, ${(bytes / 1024 ** 3).toFixed(2)} GB of media, in ${Math.round((Date.now() - t0) / 1000)} s`);
  app.quit();
}
main().catch((err) => {
  console.error(err);
  process.exit(1);
});
