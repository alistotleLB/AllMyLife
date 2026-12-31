/*
 * The photo optimizer: a JPEG becomes an AVIF file of about a seventh of its size that looks nearly the same. The
 * import, pictures added to a memory and "Optimize photos" in Settings all go through here. It only turns bytes into
 * bytes: who reads the original and who writes the result is the caller's business.
 *
 *   const o = createOptimizer();
 *   o.ready()                       → true when its tools (vendor/avif) work on this computer
 *   o.photo(bytes, { signal })      → { bytes, w, h, ms } or { keep: why }: the picture stays the exact copy it is
 *   o.wants(record)                 → true for a file worth trying (LLMediaMeta's record of it)
 *   o.toJpeg(bytes)                 → a JPEG of an optimized photo, for programs that can't open AVIF
 *   o.readable(bytes)               → true when the JPEG opens to its last line, with nothing the reader complains of
 *   estimate({ size, w, h })        → about how many bytes it will take, without looking at the picture
 *   renamed(rel)                    → a photo's name once it is optimized
 *
 * The format, its strength and its ending are SETTINGS; encode() and decode() start the tools. Nothing else knows them.
 *
 * Only a JPEG is optimized. PNG, GIF, WebP, AVIF, BMP and JPEG XL stay as they are: screenshots and drawings would
 * suffer or not shrink, moving pictures could lose their movement, and the newer kinds are small already. So does a
 * JPEG that holds more than one picture (a phone's HDR layer, a motion photo's video, a depth map), one in print
 * colours, a damaged one, one that saves too little, and one where any check below isn't sure.
 *
 * Checked before a result is given back: the original can be read to its last block; the result opens, with the same
 * size and the same way up; it looks the same, block by block; it has the same colour profile. The tags are kept byte
 * for byte: EXIF and XMP as AVIF's own, every other block (IPTC captions, comments, a phone's notes at the end of the
 * file) in a box of ours, KEPT, that LLMediaMeta reads.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const M = require('../public/mediameta.js');

const fsp = fs.promises;

// The strength, chosen by measuring and by eye (docs/plans/photo-library-import.md, section 15). Only here.
// The colours are always 4:2:0. A photo with fewer than `below` pixels gets a gentler one: there the stronger one could be
// seen. guess: how estimate() reckons the size. minSaved: less than this part saved isn't worth it.
const SETTINGS = Object.freeze({
  format: 'avif',
  speed: 6,
  below: 3e6,
  small: Object.freeze({ quality: 60, guess: [0.22, -0.71] }),
  large: Object.freeze({ quality: 50, guess: [0.317, -1.38] }),
  minSaved: 0.1,
});
const strength = (w, h) => (w * h < SETTINGS.below ? SETTINGS.small : SETTINGS.large);
const EXT = `.${SETTINGS.format}`;
const renamed = (rel) => rel.replace(/\.[^./]+$/, '') + EXT;

const MB = 1024 * 1024;
const MAX_BYTES = 200 * MB;
const MAX_PIXELS = 200e6;
const MAX_SIDE = 32768; // the tools refuse longer ones
const MAX_EXTRA = 64 * 1024; // what may follow a picture's end, or stand in its odd blocks, and still be carried along
// Our box in an AVIF file: the JPEG blocks that have no place of their own there.
const KEPT = Buffer.from('a11e5f1ed0c84a7b9c3e6a70656773e0', 'hex');
// Next to app.asar when installed: a program can't be started from inside it.
const BIN = path.join(__dirname, '..', 'vendor', 'avif').replace(/app\.asar(?=[\\/])/, 'app.asar.unpacked');

// How a picture is turned, for each way up a JPEG's tags can say (EXIF Orientation).
const TURNS = { 2: ['--imir', '1'], 3: ['--irot', '2'], 4: ['--imir', '0'], 5: ['--irot', '1', '--imir', '0'], 6: ['--irot', '3'], 7: ['--irot', '3', '--imir', '0'], 8: ['--irot', '1'] };

const latin = (b, s, e) => b.toString('latin1', s, e);

// ─── what a JPEG is made of ───
/*
 * → { w, h, grey, exif, xmp, icc, extra: [blocks], tail } or { no: why it must stay as it is }.
 * extra are whole blocks (marker and length included); tail is what follows the picture's end.
 */
function jpegParts(b) {
  const no = (why) => ({ no: why });
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return no('not a JPEG');
  const out = { w: 0, h: 0, exif: null, xmp: null, icc: null, extra: [], tail: null };
  const icc = [];
  const previews = []; // where the camera's own small copies stand, after the picture
  let o = 2;
  let ended = false;
  let scans = 0;
  while (o + 2 <= b.length) {
    if (b[o] !== 0xff) return no('damaged');
    const m = b[o + 1];
    if (m === 0xff) {
      o++;
      continue;
    }
    if (m === 0xd9) {
      ended = true;
      o += 2;
      break;
    }
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd8)) {
      o += 2;
      continue;
    }
    if (o + 4 > b.length) break;
    const len = b.readUInt16BE(o + 2);
    if (len < 2 || o + 2 + len > b.length) return no('damaged');
    const s = o + 4;
    const e = o + 2 + len;
    const starts = (id) => latin(b, s, Math.min(e, s + id.length)) === id;
    if (m === 0xda) {
      scans++;
      o = e;
      // The picture itself: to the next marker that isn't part of it.
      for (;;) {
        o = b.indexOf(0xff, o);
        if (o < 0 || o + 1 >= b.length) return no('damaged');
        const x = b[o + 1];
        if (x === 0 || (x >= 0xd0 && x <= 0xd7)) o += 2;
        else if (x === 0xff) o++;
        else break;
      }
      continue;
    }
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      if (out.w) return no('more than one picture');
      if (b[s] !== 8) return no('more than 8 bits');
      out.h = b.readUInt16BE(s + 1);
      out.w = b.readUInt16BE(s + 3);
      if (b[s + 5] !== 1 && b[s + 5] !== 3) return no('print colours');
      out.grey = b[s + 5] === 1;
    } else if (m === 0xe1 && starts('Exif\0')) {
      if (out.exif) return no('two sets of tags');
      out.exif = b.subarray(s + 6, e);
    } else if (m === 0xe1 && starts('http://ns.adobe.com/xap/1.0/\0')) {
      if (out.xmp) return no('two sets of tags');
      out.xmp = b.subarray(s + 29, e);
      if (/hdrgm|HDRGainMap|MotionPhoto|MicroVideo|GContainer|photos\/1\.0\/container|GDepth|GImage/i.test(latin(b, s + 29, e))) return no('more than one picture');
    } else if (m === 0xe1 && starts('http://ns.adobe.com/xmp/extension/\0')) return no('more than one picture');
    else if (m === 0xe2 && starts('ICC_PROFILE\0')) icc[b[s + 12]] = b.subarray(s + 14, e);
    else if (m === 0xe2 && starts('urn:iso:std:iso:ts:21496')) return no('more than one picture');
    else if (m === 0xe2 && starts('MPF\0')) {
      const list = mpf(b, s + 4, e);
      if (!list) return no('more than one picture');
      previews.push(...list);
    } else if ((m === 0xe0 && ((starts('JFIF\0') && !b[s + 7]) || starts('JFXX\0'))) || (m === 0xee && starts('Adobe'))) {
      /* how the JPEG was packed: nothing about the picture (a JFIF block that says its dots per inch is kept) */
    } else if ((m >= 0xe0 && m <= 0xef) || m === 0xfe) out.extra.push(b.subarray(o, e));
    o = e;
  }
  if (!ended || !scans || !out.w || !out.h) return no('damaged');
  // After the end: the camera's small copies may go, a few notes come along, anything bigger may be a picture or a video.
  const rest = [];
  let at = o;
  for (const p of previews.sort((x, y) => x[0] - y[0])) {
    if (p[1] > b.length || p[0] < o) return no('more than one picture');
    if (p[0] > at) rest.push(b.subarray(at, p[0]));
    at = Math.max(at, p[1]);
  }
  rest.push(b.subarray(at));
  const tail = Buffer.concat(rest);
  if (tail.some((x) => x)) out.tail = tail;
  if ((out.tail ? out.tail.length : 0) > MAX_EXTRA) return no('more than one picture');
  if (out.extra.reduce((n, x) => n + x.length, 0) > 16 * MAX_EXTRA) return no('more than one picture');
  const list = icc.filter(Boolean);
  if (list.length) out.icc = Buffer.concat(list);
  return out;
}
// The other pictures a JPEG lists (MPF): [[from, to]] when all are the camera's small copies of it, else null.
function mpf(b, base, end) {
  try {
    const le = latin(b, base, base + 2) === 'II';
    const u16 = (o) => (le ? b.readUInt16LE(o) : b.readUInt16BE(o));
    const u32 = (o) => (le ? b.readUInt32LE(o) : b.readUInt32BE(o));
    const out = [];
    const dir = base + u32(base + 4);
    for (let i = 0; i < u16(dir); i++) {
      const o = dir + 2 + 12 * i;
      if (u16(o) !== 0xb002) continue;
      const size = u32(o + 4);
      const at = base + u32(o + 8);
      if (at + size > end) return null;
      for (let p = at + 16; p + 16 <= at + size; p += 16) {
        const kind = u32(p) & 0xffffff;
        if (kind !== 0x010001 && kind !== 0x010002) return null;
        const from = base + u32(p + 8);
        out.push([from, from + u32(p + 4)]);
      }
    }
    return out;
  } catch {
    return null;
  }
}

// ─── the tags in an AVIF file ───
const box = (type, ...data) => {
  const body = Buffer.concat(data);
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length + 8, 0);
  head.write(type, 4, 'latin1');
  return Buffer.concat([head, body]);
};
// The blocks that have no place of their own in an AVIF file: each as it stood, in a box of ours at the end; what
// followed the picture's end comes last, behind an end marker.
const keptBox = ({ extra, tail }) => (extra.length || tail ? box('uuid', KEPT, ...extra, ...(tail ? [Buffer.from([0xff, 0xd9]), tail] : [])) : Buffer.alloc(0));
// The JPEG the tool made of an AVIF file, with those blocks and that tail too. turned: the picture had to be turned and
// is now, so XMP mustn't turn it again.
function withTags(jpeg, avif, turned) {
  let at = 2;
  let from = 2;
  let tail = Buffer.alloc(0);
  while (at + 4 <= jpeg.length && jpeg[at] === 0xff && jpeg[at + 1] >= 0xe0 && jpeg[at + 1] <= 0xef) {
    const end = at + 2 + jpeg.readUInt16BE(at + 2);
    if (turned && latin(jpeg, at + 4, at + 33) === 'http://ns.adobe.com/xap/1.0/\0') jpeg.write(latin(jpeg, at + 33, end).replace(/(tiff:Orientation\s*(?:=\s*["']|>))[2-8]/g, '$11'), at + 33, 'latin1');
    at = end;
  }
  const add = [];
  for (let o = 0; o + 8 <= avif.length; ) {
    const size = avif.readUInt32BE(o);
    if (size < 8 || o + size > avif.length) break;
    if (latin(avif, o + 4, o + 8) === 'uuid' && avif.subarray(o + 8, o + 24).equals(KEPT)) {
      const d = avif.subarray(o + 24, o + size);
      let p = 0;
      for (; p + 4 <= d.length && d[p] === 0xff && d[p + 1] !== 0xd9; p += 2 + d.readUInt16BE(p + 2)) add.push(d.subarray(p, p + 2 + d.readUInt16BE(p + 2)));
      if (d[p + 1] === 0xd9) tail = d.subarray(p + 2);
    }
    o += size;
  }
  // The first block of the JPEG says its dots per inch: the photo's own takes its place.
  const jfif = add.findIndex((b) => b[1] === 0xe0 && latin(b, 4, 9) === 'JFIF\0');
  const first = jfif < 0 ? Buffer.alloc(0) : add.splice(jfif, 1)[0];
  if (first.length && jpeg[3] === 0xe0) from = 4 + jpeg.readUInt16BE(4);
  return Buffer.concat([jpeg.subarray(0, 2), first, jpeg.subarray(from, at), ...add, jpeg.subarray(at), tail]);
}

// ─── the checks ───
// A picture as the tool writes it (Y4M, 8 bits): { w, h, planes: [{ w, h, d }] }: its light, then its two colours.
function y4m(b) {
  const end = b.indexOf(10);
  const head = latin(b, 0, Math.max(0, end)).split(' ');
  if (head[0] !== 'YUV4MPEG2') return null;
  const says = (k) => (head.find((x) => x[0] === k) || '').slice(1);
  const [w, h, c] = [+says('W'), +says('H'), says('C')];
  let o = b.indexOf(10, end + 1) + 1; // behind the line FRAME
  const sizes = /^mono$/.test(c) ? [[w, h]] : /^420(jpeg|mpeg2|paldv)?$/.test(c) ? [[w, h], [(w + 1) >> 1, (h + 1) >> 1], [(w + 1) >> 1, (h + 1) >> 1]] : null;
  if (!sizes || !o || b.length !== o + sizes.reduce((n, [x, y]) => n + x * y, 0)) return null;
  return { w, h, planes: sizes.map(([x, y]) => ({ w: x, h: y, d: b.subarray(o, (o += x * y)) })) };
}
// The same picture? A few levels of noise may differ, never a whole block's light or colour, nor what is in it. The error
// inside a block (32 x 32, root mean square) is 17 at most for pure noise, 14 for strong grain, 13 for leaves and 10 for
// text, at quality 50 (10, 9, 8 and 6 at quality 60): measured on made-up photos. → '' or what is wrong.
function differs(a, b) {
  if (!a || !b) return 'the result does not open';
  if (a.w !== b.w || a.h !== b.h || a.planes.length !== b.planes.length) return 'the result has another size';
  const B = 16; // a block is 2 x 2 of these, and there is one at each: a fault can't hide on the line between two
  let worst = 0;
  let noise = 0;
  let inside = 0;
  a.planes.forEach(({ w, h, d: x }, n) => {
    const y = b.planes[n].d;
    const bw = Math.ceil(w / B);
    let squares = 0;
    // Of each part of a row: the differences, their squares, its dots.
    let last = null;
    for (let top = 0; top < h; top += B) {
      const row = { sum: new Int32Array(bw), odd: new Int32Array(bw), area: new Int32Array(bw) };
      const rows = Math.min(B, h - top);
      for (let r = 0; r < rows; r++) {
        for (let c = 0, i = (top + r) * w; c < w; c++, i++) {
          const d = x[i] - y[i];
          row.sum[c >> 4] += d;
          row.odd[c >> 4] += d * d;
        }
      }
      for (let k = 0; k < bw; k++) {
        row.area[k] = rows * Math.min(B, w - k * B);
        squares += row.odd[k];
      }
      if (last || h <= B) {
        for (let k = 0; k < Math.max(1, bw - 1); k++) {
          const of = (what) => row[what][k] + (k + 1 < bw ? row[what][k + 1] : 0) + (last ? last[what][k] + (k + 1 < bw ? last[what][k + 1] : 0) : 0);
          const area = of('area');
          if (area < 128) continue; // a sliver of a picture says little: its few dots may be one sharp line
          worst = Math.max(worst, Math.abs(of('sum')) / area);
          inside = Math.max(inside, Math.sqrt(of('odd') / area));
        }
      }
      last = row;
    }
    noise = Math.max(noise, Math.sqrt(squares / x.length));
  });
  return worst > 24 || inside > 28 || noise > 20 ? 'the result looks different' : '';
}

// About how many bytes an optimized JPEG takes: fitted to the 543 photos of the second test, whose total it gives to
// within 6%, the small and the large ones each. One photo can be half or twice that, so it is only for totals.
function estimate({ size, w, h }) {
  if (!size || !w || !h) return Math.round((size || 0) * 0.15);
  const bits = (8 * size) / (w * h);
  const [power, plus] = strength(w, h).guess;
  return Math.round(Math.min(size, (Math.exp(power * Math.log(bits) + plus) * w * h) / 8));
}

// The tools read and write files: a folder of this process in the computer's own temp folder. The names in it are plain,
// and the tools are started inside it, so no letter of a person's name can be in their way.
const DESK = 'allmylife-photos-';
const desk = {
  dir: path.join(os.tmpdir(), `${DESK}${process.pid}`),
  n: 0,
  next: () => (desk.n++).toString(36),
  open: () => (desk.swept = desk.swept || desk.sweep()).then(() => fsp.mkdir(desk.dir, { recursive: true })),
  // What a process that was killed left there goes: they are somebody's photos.
  async sweep() {
    for (const n of await fsp.readdir(os.tmpdir()).catch(() => [])) {
      const pid = n.startsWith(DESK) && Number(n.slice(DESK.length));
      if (!pid) continue;
      try {
        if (pid !== process.pid) process.kill(pid, 0); // (only asks whether it runs)
        else throw new Error('an old one');
      } catch (err) {
        if (err.code !== 'EPERM') await fsp.rm(path.join(os.tmpdir(), n), { recursive: true, force: true }).catch(() => {});
      }
    }
    process.once('exit', () => fs.rmSync(desk.dir, { recursive: true, force: true }));
  },
};
const noRoom = (err) => Object.assign(err || new Error('no room for the tools'), { code: 'slow' }); // another time, too

function createOptimizer({ bin = BIN, cores = os.cpus().length, memory = os.totalmem(), limit: most = 5 * 60000, compare = differs } = {}) {
  const threads = String(Math.max(1, Math.min(4, Math.floor(cores / 2))));
  // How many at once: a good part of the computer stays free for its owner, and big pictures take turns.
  const lanes = Math.max(1, Math.min(6, Math.floor(cores / 4)));
  const roomy = Math.max(30, Math.min(300, memory / MB / 200)); // megapixels in the works together
  let busy = 0;
  let pixels = 0;
  const waiting = [];
  const free = (mp) => busy < lanes && (!busy || pixels + mp <= roomy);
  async function turn(mp, signal) {
    if (waiting.length || !free(mp)) await new Promise((resolve, reject) => {
      const me = { mp, go: resolve };
      waiting.push(me);
      if (signal) signal.addEventListener('abort', () => {
        const i = waiting.indexOf(me);
        if (i < 0) return;
        waiting.splice(i, 1);
        reject(stopped());
        next();
      }, { once: true });
    });
    else (busy++, (pixels += mp));
    return () => {
      busy--;
      pixels -= mp;
      next();
    };
  }
  function next() {
    while (waiting.length && free(waiting[0].mp)) {
      const w = waiting.shift();
      busy++;
      pixels += w.mp;
      w.go();
    }
  }
  const stopped = () => Object.assign(new Error('stopped'), { name: 'AbortError' });

  // One of the tools, in the folder for its files: → { ok, says: what it complained of }. An error when it can't be
  // started ('no-tool'), or isn't done within `limit` ms ('slow').
  function tool(name, args, { input = null, signal, limit = most } = {}) {
    return new Promise((resolve, reject) => {
      if (signal && signal.aborted) return reject(stopped());
      const p = spawn(path.join(bin, `${name}.exe`), args, { cwd: desk.dir, windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
      let slow = false;
      let says = '';
      const kill = () => p.kill();
      const timer = setTimeout(() => ((slow = true), kill()), limit);
      const off = () => (clearTimeout(timer), signal && signal.removeEventListener('abort', kill));
      if (signal) signal.addEventListener('abort', kill, { once: true });
      p.stderr.on('data', (b) => (says = (says + b).slice(0, 4000)));
      p.on('error', (err) => (off(), reject(Object.assign(err, { code: 'no-tool' }))));
      p.on('spawn', () => {
        try {
          os.setPriority(p.pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
        } catch {
          /* it runs all the same */
        }
      });
      p.on('close', (code) => {
        off();
        if (signal && signal.aborted) return reject(stopped());
        if (slow) return reject(Object.assign(new Error('it took too long'), { code: 'slow' })); // (it hung, or the computer slept: another time)
        resolve({ ok: code === 0, says });
      });
      p.stdin.on('error', () => {}); // it stopped reading: its exit code says why
      p.stdin.end(input);
    });
  }
  // fn(name) → names of its own for a job's files in that folder; they are gone when it is done.
  async function withFiles(fn) {
    await desk.open();
    const mine = [];
    const id = desk.next();
    try {
      return await fn((end) => (mine.push(`${id}-${mine.length}${end}`), mine[mine.length - 1]));
    } finally {
      await Promise.all(mine.map((n) => fsp.rm(path.join(desk.dir, n), { force: true }).catch(() => {})));
    }
  }
  const save = (name, b) => fsp.writeFile(path.join(desk.dir, name), b).catch((err) => Promise.reject(noRoom(err)));
  const load = async (r, name) => {
    const b = r.ok ? await fsp.readFile(path.join(desk.dir, name)).catch(() => null) : null;
    if (b && b.length) return b;
    // No answer because the drive for its files is full says nothing about the photo.
    const s = await fsp.statfs(desk.dir).catch(() => null);
    if (s && s.bavail * s.bsize < 300 * MB) throw noRoom();
    return null;
  };

  // ─── the encoder: the only place that knows which format it is ───
  // A JPEG → { bytes (or null), says }. tags: { exif, xmp, turn }, written as they are.
  const encode = (jpeg, { grey, quality, speed }, tags, opts) => withFiles(async (name) => {
    const to = name(EXT);
    const args = ['--stdin', '--input-format', 'jpeg', '-q', String(quality), '-s', String(speed), '-y', grey ? '400' : '420', '-j', threads, '--ignore-exif', '--ignore-xmp'];
    for (const k of ['exif', 'xmp']) {
      if (!tags[k]) continue;
      args.push(`--${k}`, name(`.${k}`));
      await save(args[args.length - 1], tags[k]);
    }
    args.push(...(TURNS[tags.turn] || []), '-o', to);
    const r = await tool('avifenc', args, { ...opts, input: jpeg });
    return { bytes: await load(r, to), says: r.says };
  });
  // Such a file → another kind of file: its bytes, or null.
  const decode = (bytes, end, opts) => withFiles(async (name) => {
    const [from, to] = [name(EXT), name(end)];
    await save(from, bytes);
    return load(await tool('avifdec', ['-j', threads, ...(end === '.jpg' ? ['-q', '95'] : []), from, to], opts), to);
  });

  // What both files say of themselves: size, the way up, and the tags.
  const says = async (b) => {
    const r = await M.read(b);
    return JSON.stringify([r.width, r.height, r.orientation || 1, r.exif, r.xmp, r.iptc, r.errors]);
  };
  const pixelsOf = async (bytes, opts) => y4m((await decode(bytes, '.y4m', opts)) || Buffer.alloc(0));

  const limitOf = (p) => most * (1 + (p.w * p.h) / 15e6); // (20 s more for each megapixel: a slow, busy computer)
  // Without loss. What the JPEG reader complains of then is a damaged photo.
  const exactly = (bytes, p, opts) => encode(bytes, { grey: p.grey, quality: 100, speed: 10 }, {}, opts)
    .then((r) => ({ bytes: r.bytes, good: !!r.bytes && !/corrupt|premature|extraneous|bogus|invalid/i.test(r.says) }));
  async function readable(bytes, { signal } = {}) {
    const p = jpegParts(bytes);
    if (['not a JPEG', 'damaged'].includes(p.no) || bytes.length > MAX_BYTES) return false;
    const { w = 6000, h = 4000 } = p; // (not known of one that would be kept as it is for another reason)
    const done = await turn((w * h) / 1e6, signal);
    try {
      return (await exactly(bytes, p, { signal, limit: limitOf({ w, h }) })).good;
    } finally {
      done();
    }
  }

  async function photo(bytes, { signal } = {}) {
    const from = performance.now();
    if (bytes.length > MAX_BYTES) return { keep: 'too big' };
    const p = jpegParts(bytes);
    if (p.no) return { keep: p.no };
    if (p.w * p.h > MAX_PIXELS || Math.max(p.w, p.h) > MAX_SIDE) return { keep: 'too big' };
    if (p.icc && latin(p.icc, 36, 40) !== 'acsp') return { keep: 'damaged' }; // not a colour profile
    const done = await turn((p.w * p.h) / 1e6, signal);
    try {
      const opts = { signal, limit: limitOf(p) };
      const its = await M.read(bytes);
      const how = { quality: strength(p.w, p.h).quality, speed: SETTINGS.speed };
      // Also without loss, to compare with.
      const [exact, small] = await Promise.all([
        exactly(bytes, p, opts),
        encode(bytes, { grey: p.grey, ...how }, { exif: p.exif, xmp: p.xmp, turn: its.orientation || 1 }, opts),
      ]);
      if (!exact.good) return { keep: 'damaged' };
      if (!small.bytes) return { keep: 'could not be optimized' };
      const made = Buffer.concat([small.bytes, keptBox(p)]);
      if (made.length > bytes.length * (1 - SETTINGS.minSaved)) return { keep: 'small already' };
      if ((await says(made)) !== (await says(bytes))) return { keep: 'its tags could not be kept' };
      const icc = (await M.read(made, { raw: true })).rawIcc;
      if (p.icc ? !icc || p.icc.compare(icc) : icc) return { keep: 'its colours could not be kept' };
      const [now, was] = await Promise.all([pixelsOf(made, opts), pixelsOf(exact.bytes, opts)]);
      const wrong = compare(now, was);
      if (wrong) return { keep: wrong };
      return { bytes: made, how, w: p.w, h: p.h, ms: Math.round(performance.now() - from) };
    } finally {
      done();
    }
  }

  let works = null;
  const ready = () => (works = works || tries().catch(() => false).then((ok) => (ok || (works = null), ok)));
  async function tries() {
    const opts = { limit: Math.min(most, 60000) };
    const { bytes } = await encode(TINY, { quality: 50, speed: 10 }, {}, opts);
    return !!bytes && !!(await pixelsOf(bytes, opts));
  }

  // A JPEG for everyone, turned the right way up, with the tags the file has.
  async function toJpeg(bytes, { signal } = {}) {
    const done = await turn(24, signal);
    try {
      const made = await decode(bytes, '.jpg', { signal });
      return made && withTags(made, bytes, ((await M.read(bytes)).orientation || 1) > 1);
    } finally {
      done();
    }
  }

  return { photo, readable, ready, toJpeg, lanes, wants: (rec) => !!rec && rec.kind === 'photo' && rec.format === 'jpeg' };
}
// One for a whole process: what runs at once is counted in it.
let one = null;
const theOptimizer = () => (one = one || createOptimizer());
// The smallest JPEG there is, to see that the tools run.
const TINY = Buffer.from('/9j/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==', 'base64');

module.exports = { createOptimizer, theOptimizer, estimate, jpegParts, differs, y4m, renamed, SETTINGS, EXT, KEPT, BIN };
