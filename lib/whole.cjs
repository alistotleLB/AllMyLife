/*
 * Which of two files is the good one: a photo or video in photos/, or a backup's copy of the same name that has other bytes?
 * Used when a backup is restored (settleCopy in server.js). Nothing here writes or deletes.
 *
 * judge(here, copy, name) → 'damaged'  the one that is here is damaged and the backup's is better: replace it
 *                           'good'     the one that is here is at least as good: keep it
 *                           'unsure'   both may be good (edited since the backup), or it can't be told: keep it, and say so
 *
 * What tells, strongest first:
 * - The name. An import names a photo by its content (fb + SHA-256, public/import.js mediaId): one that fits its name is
 *   the original. A video's name only covers its size, its first and its last megabyte, unless another one had that name
 *   already: then it is fbv + the SHA-256 of all of it (wholeVideoId there; x2, x3… after it when a damaged one has that), and says as much as a photo's. A photo kept as a JPG copy, one
 *   added by hand and every small picture (.thumb.) have names that prove nothing, so a name that doesn't fit isn't damage.
 * - The file itself (look): cut short, nothing but zeros at its start, no picture in it, a PNG part with a wrong checksum,
 *   a JPEG whose picture data can't be read to its end.
 * - The two side by side (compare), at the same size: a difference in the compressed picture data and nowhere else, which
 *   no edit makes; or bytes that are zeros in one and nothing else that differs (how a drive gives back what it lost).
 *   Zeros alone prove nothing: silence, padding and flat colour are zeros in a healthy file. They count where they can't
 *   be: the other one is the original by its name, or they lie inside H.264 or H.265 video, which never has three in a row.
 * A file never gives way to one that is broken itself, nor to one of a kind not known here; and one of a kind not known
 * here is no damaged one (another program may have saved it).
 * No file date is used: a restored or copied file has a new one, and damage can leave the old one.
 */
'use strict';
const fsp = require('fs').promises;
const crypto = require('crypto');
const zlib = require('zlib');
const MB = 1024 * 1024;
const SECTOR = 512;
const MAX_WHOLE = 64 * MB; // a picture bigger than this isn't read whole
const breathe = () => new Promise((r) => setImmediate(r)); // (the desktop app's server shares its process with the windows)

// ---------- JPEG: read as a decoder does, every code of every scan, without making the picture ----------
// → { state: 'broken' | 'weak' | 'whole', media: [from, to] }. weak: nothing wrong was found, but not all of it could be checked.
class Bad extends Error {}
function huffman(b, p, end) {
  const counts = b.subarray(p, p + 16);
  const n = counts.reduce((x, y) => x + y, 0);
  if (p + 16 + n > end || n > 256) throw new Bad('a table');
  const t = { quick: new Uint16Array(512), max: new Int32Array(18).fill(-1), at: new Int32Array(17), values: b.subarray(p + 16, p + 16 + n), next: p + 16 + n };
  let code = 0;
  let k = 0;
  for (let len = 1; len <= 16; len++) {
    t.at[len] = k - code;
    for (let i = 0; i < counts[len - 1]; i++, k++, code++) {
      if (len <= 9) t.quick.fill((len << 8) | t.values[k], code << (9 - len), (code + 1) << (9 - len));
    }
    if (counts[len - 1]) t.max[len] = code - 1;
    if (code > 1 << len) throw new Bad('a table');
    code <<= 1;
  }
  return t;
}
class Bits {
  constructor(b, p) {
    this.b = b;
    this.start(p);
  }
  start(p) {
    this.p = p;
    this.acc = 0;
    this.n = 0;
    this.past = 0; // bits made up after the data ended
  }
  fill(k) {
    const { b } = this;
    while (this.n < k) {
      let v = 0;
      if (this.p >= b.length) this.past += 8;
      else if (b[this.p] !== 0xff) v = b[this.p++];
      else if (b[this.p + 1] === 0) (v = 0xff), (this.p += 2);
      else this.past += 8; // a marker: the data of this part ends here
      this.acc = ((this.acc << 8) | v) >>> 0;
      this.n += 8;
    }
  }
  get(k) {
    if (!k) return 0;
    this.fill(k);
    this.n -= k;
    return (this.acc >>> this.n) & ((1 << k) - 1);
  }
  code(t) {
    this.fill(16);
    const q = t.quick[(this.acc >>> (this.n - 9)) & 511];
    if (q) {
      this.n -= q >> 8;
      return q & 255;
    }
    for (let len = 10; len <= 16; len++) {
      const c = (this.acc >>> (this.n - len)) & ((1 << len) - 1);
      if (c <= t.max[len]) {
        this.n -= len;
        return t.values[c + t.at[len]];
      }
    }
    throw new Bad('a code that isn’t one');
  }
  get short() { return this.past > this.n; } // it used bits that weren't there
  // Whole bytes left before the next marker, which there shouldn't be. (Some cameras fill up with zeros: those count as one.)
  extra() {
    let left = Math.max(0, this.n - this.past) >> 3;
    const { b } = this;
    const from = this.p;
    while (this.p < b.length && !(b[this.p] === 0xff && b[this.p + 1] !== 0)) this.p++;
    const zeros = this.p < b.length && b.subarray(from, this.p).every((x) => !x);
    left += zeros ? Math.min(1, this.p - from) : this.p - from;
    while (b[this.p] === 0xff && b[this.p + 1] === 0xff) this.p++; // (a marker may have more than one)
    return left;
  }
}
async function jpeg(b, halted = () => false) {
  const u16 = (p) => (b[p] << 8) | b[p + 1];
  const tables = { dc: [], ac: [] };
  let frame = null;
  let every = 0; // MCUs between restart markers
  let weak = false;
  let from = -1;
  let p = 2;
  let slept = Date.now();
  const media = () => (from < 0 ? null : [from, p]);
  try {
    for (;;) {
      if (p + 2 > b.length) {
        if (frame && frame.seen === frame.all) return { state: 'weak', media: media() }; // all of the picture is there, only its last mark isn't
        throw new Bad('cut short');
      }
      if (b[p] !== 0xff) throw new Bad('no marker where one belongs');
      const m = b[p + 1];
      if (Date.now() - slept > 8) {
        await breathe();
        stopIf(halted);
        slept = Date.now();
      }
      if (m === 0xff) { p++; continue; }
      if (m === 0xd9) break;
      p += 2;
      if (m === 0x01 || (m >= 0xd0 && m <= 0xd8)) continue;
      const end = p + u16(p);
      if (end > b.length || end < p + 2) throw new Bad('cut short');
      let q = p + 2;
      p = end;
      if (m === 0xc4) {
        while (q < end) {
          const id = b[q];
          const t = huffman(b, q + 1, end);
          (id >> 4 ? tables.ac : tables.dc)[id & 15] = t;
          q = t.next;
        }
      } else if (m === 0xdd) every = u16(q);
      else if (m >= 0xc0 && m <= 0xcf && m !== 0xc8 && m !== 0xcc) {
        if (m > 0xc2 || frame) return ending(b, p); // a rare kind (lossless, arithmetic, several in one)
        frame = shape(b, q, end, m === 0xc2);
        if (!frame) return ending(b, p);
      } else if (m === 0xda) {
        if (!frame) throw new Bad('a scan without a picture');
        if (from < 0) from = end;
        const s = scan(b, q, end, frame, tables);
        const bits = new Bits(b, end);
        let left = every;
        let nth = 0;
        for (let i = 0; i < s.count; i++) {
          if (every && !left) {
            const over = bits.extra();
            if (over > 8 || b[bits.p] !== 0xff || b[bits.p + 1] !== 0xd0 + (nth++ & 7)) throw new Bad('a part is missing');
            if (over) weak = true;
            bits.start(bits.p + 2);
            s.reset();
            left = every;
          }
          left--;
          s.mcu(bits, i);
          if (bits.short) throw new Bad('cut short');
          if (!(i & 1023) && Date.now() - slept > 8) {
            await breathe();
            stopIf(halted);
            slept = Date.now();
          }
        }
        const over = bits.extra();
        if (over > 8) throw new Bad('more than the picture has');
        if (over) weak = true;
        p = bits.p;
      }
    }
    if (!frame || frame.seen !== frame.all) throw new Bad('a part of the picture is missing');
    return { state: weak ? 'weak' : 'whole', media: media() };
  } catch (err) {
    if (err instanceof Bad || err instanceof RangeError) return { state: 'broken', why: err.message, media: null };
    throw err;
  }
}
const ending = (b, p) => ({ state: b.lastIndexOf(Buffer.from([0xff, 0xd9])) > p ? 'weak' : 'broken', media: null });
function shape(b, q, end, progressive) {
  const [h, w, n] = [(b[q + 1] << 8) | b[q + 2], (b[q + 3] << 8) | b[q + 4], b[q + 5]];
  if (!h || !n || n > 4) return null; // (its height comes later: rare)
  if (!w || q + 6 + n * 3 > end) throw new Bad('a size');
  const parts = Array.from({ length: n }, (_, i) => ({ id: b[q + 6 + i * 3], h: b[q + 7 + i * 3] >> 4, v: b[q + 7 + i * 3] & 15 }));
  if (parts.some((c) => !c.h || !c.v || c.h > 4 || c.v > 4)) throw new Bad('a size');
  const H = Math.max(...parts.map((c) => c.h));
  const V = Math.max(...parts.map((c) => c.v));
  const [across, down] = [Math.ceil(w / 8 / H), Math.ceil(h / 8 / V)];
  if (across * down * 64 * H * V > 400e6) return null;
  if (progressive && across * down * parts.reduce((k, c) => k + c.h * c.v, 0) > 8e6) return null; // (8 bytes for each block, below)
  for (const c of parts) {
    c.across = Math.ceil(Math.ceil((w * c.h) / H) / 8);
    c.down = Math.ceil(Math.ceil((h * c.v) / V) / 8);
    c.wide = across * c.h;
    // Which numbers of each block aren't zero so far: a later scan's length depends on it.
    if (progressive) c.set = new Uint32Array(c.wide * down * c.v * 2);
  }
  return { parts, across, down, progressive, seen: 0, all: (1 << n) - 1 };
}
function scan(b, q, end, frame, tables) {
  const n = b[q];
  if (!n || n > 4 || q + 4 + n * 2 > end) throw new Bad('a scan');
  const list = [];
  for (let i = 0; i < n; i++) {
    const at = frame.parts.findIndex((c) => c.id === b[q + 1 + i * 2]);
    if (at < 0) throw new Bad('a scan');
    frame.seen |= 1 << at;
    list.push({ ...frame.parts[at], dc: tables.dc[b[q + 2 + i * 2] >> 4], ac: tables.ac[b[q + 2 + i * 2] & 15] });
  }
  const [ss, se, high] = [b[q + 1 + n * 2], b[q + 2 + n * 2], b[q + 3 + n * 2] >> 4];
  let run = 0; // blocks still to come with nothing new in them
  const needs = (t) => { if (!t) throw new Bad('a table is missing'); return t; };
  const steps = (bits, t, k, last, mark) => {
    while (k <= last) {
      const rs = bits.code(t);
      const s = rs & 15;
      const r = rs >> 4;
      if (!s) {
        if (r === 15) { k += 16; continue; }
        if (mark && r) run = (1 << r) - 1 + bits.get(r);
        else if (r && !mark) throw new Bad('a code that isn’t one');
        return;
      }
      k += r;
      if (k > last) throw new Bad('more than a block has');
      bits.get(s);
      if (mark) mark(k);
      k++;
    }
  };
  const block = !frame.progressive
    ? (bits, c) => {
        const t = bits.code(needs(c.dc));
        if (t > 15) throw new Bad('a code that isn’t one');
        bits.get(t);
        steps(bits, needs(c.ac), 1, 63, null);
      }
    : (bits, c, at) => {
        if (!ss) {
          if (high) return void bits.get(1);
          const t = bits.code(needs(c.dc));
          if (t > 15) throw new Bad('a code that isn’t one');
          return void bits.get(t);
        }
        const i = at * 2;
        const mark = (k) => (c.set[i + (k >> 5)] |= 1 << (k & 31));
        if (!high) return run ? void run-- : steps(bits, needs(c.ac), ss, se, mark);
        const had = (k) => (c.set[i + (k >> 5)] >>> (k & 31)) & 1;
        let k = ss;
        if (!run) {
          for (; k <= se; k++) {
            const rs = bits.code(needs(c.ac));
            const s = rs & 15;
            let r = rs >> 4;
            if (s > 1) throw new Bad('a code that isn’t one');
            if (s) bits.get(1);
            else if (r !== 15) {
              run = (1 << r) + bits.get(r);
              break;
            }
            for (; k <= se; k++) {
              if (had(k)) bits.get(1);
              else if (--r < 0) break;
            }
            if (s) {
              if (k > se) throw new Bad('more than a block has');
              mark(k);
            }
          }
        }
        if (run) {
          for (; k <= se; k++) if (had(k)) bits.get(1);
          run--;
        }
      };
  if (frame.progressive && (ss > se || se > 63 || (ss && n > 1))) throw new Bad('a scan');
  const reset = () => (run = 0);
  if (n === 1) {
    const [c] = list;
    return { count: c.across * c.down, reset, mcu: (bits, i) => block(bits, c, Math.floor(i / c.across) * c.wide + (i % c.across)) };
  }
  return {
    count: frame.across * frame.down,
    reset,
    mcu: (bits, i) => {
      const [x, y] = [i % frame.across, Math.floor(i / frame.across)];
      for (const c of list) for (let v = 0; v < c.v; v++) for (let h = 0; h < c.h; h++) block(bits, c, (y * c.v + v) * c.wide + x * c.h + h);
    },
  };
}

// ---------- the other kinds ----------
const BROKEN = { state: 'broken', media: null };
const WEAK = { state: 'weak', media: null };
const UNKNOWN = { state: 'unknown', media: null };
const LACKS = { ...UNKNOWN, lacks: true }; // not all of its picture is there
const crc = typeof zlib.crc32 === 'function' ? zlib.crc32 : null;
async function pngFile(b) {
  const data = [];
  let odd = !crc;
  let all = null; // how many bytes its picture takes, unpacked
  for (let p = 8; p + 12 <= b.length; ) {
    const len = b.readUInt32BE(p);
    if (p + 12 + len > b.length) return BROKEN;
    const type = b.toString('latin1', p + 4, p + 8);
    if (crc && crc(b.subarray(p + 4, p + 8 + len)) !== b.readUInt32BE(p + 8 + len)) {
      if (!/^[a-z]/.test(type)) return BROKEN;
      odd = true; // (a part a picture can do without)
    }
    if (p === 8 && type === 'CgBI') return UNKNOWN; // (an iPhone app's own kind)
    if (p === 8 && type !== 'IHDR') return BROKEN;
    if (p === 8) all = len === 13 ? pngBytes(b) : null;
    if (type === 'IDAT') data.push(b.subarray(p + 8, p + 8 + len));
    if (type === 'IEND') {
      if (!data.some((x) => x.length)) return BROKEN;
      const got = await unpacks(data);
      if (!got.bytes && got.end) return BROKEN; // (nothing in it)
      if (!all) return UNKNOWN;
      if (got.bytes < all) return LACKS; // (it hasn't all its rows, however it ended: it takes the place of nothing)
      // (All its rows are there and its checksums are right: one with an odd ending was written so.)
      return got.end && !odd ? { state: 'whole', media: null } : WEAK;
    }
    p += 12 + len;
  }
  return BROKEN;
}
// What its first part says: each row and the byte before it, of the whole picture or of the seven an interlaced one comes in. (null: a kind not known here)
function pngBytes(b) {
  const [wide, high, depth, colour, laced] = [b.readUInt32BE(16), b.readUInt32BE(20), b[24], b[25], b[28]];
  const bits = depth * ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colour] || 0);
  const rows = (w, h) => (w > 0 && h > 0 ? h * (1 + Math.ceil((w * bits) / 8)) : 0);
  if (!bits || laced > 1) return null;
  if (!laced) return rows(wide, high);
  return [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]].reduce((n, [x, y, dx, dy]) => n + rows(Math.ceil((wide - x) / dx), Math.ceil((high - y) / dy)), 0);
}
// → { bytes: how many came out, end: up to its end }
const unpacks = (parts) => new Promise((resolve) => {
  let bytes = 0;
  const z = zlib.createInflate({ chunkSize: 256 * 1024 });
  z.on('data', (d) => (bytes += d.length));
  z.on('end', () => resolve({ bytes, end: true }));
  z.on('error', () => resolve({ bytes, end: false }));
  // (What a piece gave is lost when it is the one that fails: so the last four bytes, its checksum, go apart, and the end after them.)
  const last = parts.pop();
  for (const x of [...parts, last.subarray(0, -4)]) z.write(x);
  z.write(last.subarray(-4), () => z.end());
});
function gifFile(b) {
  const table = (f) => (f & 0x80 ? 3 * 2 ** ((f & 7) + 1) : 0);
  let p = 13 + table(b[10]);
  let some = false; // a picture
  const blocks = () => {
    while (p < b.length && b[p]) p += b[p] + 1;
    p++;
  };
  while (p < b.length) {
    if (b[p] === 0x3b) break;
    if (!b[p] && some) {
      p++; // (filled up with zeros)
      continue;
    }
    if (b[p] === 0x21) p += 2;
    else if (b[p] === 0x2c) {
      p += 11 + table(b[p + 9]);
      if (b[p]) some = true; // (one with no bytes shows nothing)
    } else return BROKEN;
    blocks();
  }
  return some && p <= b.length ? WEAK : BROKEN; // (its end mark is often left out)
}
// WebP: its parts, up to one that holds a picture: all its bytes are there, and they begin as such a picture does.
async function webpFile(fh, size) {
  const h = Buffer.alloc(18);
  await fh.read(h, 0, 8, 0);
  const end = h.readUInt32LE(4) + 8;
  if (end > size) return BROKEN;
  for (let p = 12, n = 0; p + 8 <= end; n++) {
    if (n > 10000) return UNKNOWN;
    h.fill(0);
    await fh.read(h, 0, 18, p);
    const type = h.toString('latin1', 0, 4);
    const len = h.readUInt32LE(4);
    if (p + 8 + len > size) return BROKEN;
    if (p + 8 + len > end) return UNKNOWN; // (the two sizes don't agree)
    if (type === 'VP8 ' && len > 10 && h.readUIntBE(11, 3) === 0x9d012a) return WEAK;
    if (type === 'VP8L' && len > 5 && h[8] === 0x2f) return WEAK;
    // (A picture of a moving one has parts of its own, after 16 bytes.)
    p += type === 'ANMF' && len > 16 ? 24 : 8 + len + (len & 1);
  }
  return BROKEN;
}
// BMP: room for all its rows. (The size it gives itself is often wrong, so a kind whose rows have no fixed size isn't judged.)
async function bmpFile(fh, size) {
  const h = Buffer.alloc(34);
  const { bytesRead } = await fh.read(h, 0, 34, 0);
  if (bytesRead < 26) return BROKEN;
  const head = h.readUInt32LE(14);
  if (head !== 12 && bytesRead < 34) return BROKEN;
  const packed = head >= 40 && head !== 64 && { 1: 8, 2: 4 }[h.readUInt32LE(30)];
  if (packed && packed === h.readUInt16LE(28)) return size > MAX_WHOLE ? UNKNOWN : bmpRuns(await read(fh, 0, size), packed);
  if (head !== 12 && (head < 40 || !(head === 64 ? [0] : [0, 3]).includes(h.readUInt32LE(30)))) return UNKNOWN; // (64: OS/2's, with other numbers)
  // (12: the oldest kind, with short numbers.)
  const [wide, high, bits] = head === 12 ? [h.readUInt16LE(18), h.readUInt16LE(20), h.readUInt16LE(24)] : [Math.abs(h.readInt32LE(18)), Math.abs(h.readInt32LE(22)), h.readUInt16LE(28)];
  const row = Math.ceil((wide * bits) / 32) * 4;
  return row && high && h.readUInt32LE(10) + row * high <= size ? WEAK : BROKEN;
}
// …or a packed one (RLE): its runs, up to its end mark or its last row. One that stops before that and doesn't have all the
// bytes it says it has was cut short; any other that isn't understood isn't judged.
function bmpRuns(b, bits) {
  if (b.length < 54) return BROKEN;
  const [wide, high, from] = [b.readInt32LE(18), b.readInt32LE(22), b.readUInt32LE(10)];
  if (wide <= 0 || high <= 0 || from < 54) return UNKNOWN;
  let [x, y, some] = [0, 0, false];
  for (let p = from; p + 2 <= b.length; ) {
    const [n, v] = [b[p], b[p + 1]];
    p += 2;
    if (n) (x += n), (some = true);
    else if (v === 1) return some ? WEAK : UNKNOWN;
    else if (!v) (x = 0), y++;
    else if (v === 2) {
      if (p + 2 > b.length) break;
      (x += b[p]), (y += b[p + 1]), (p += 2);
    } else {
      p += Math.ceil((v * bits) / 16) * 2; // (points as they are, up to an even number of bytes)
      if (p > b.length) break;
      (x += v), (some = true);
    }
    if (x > wide + 1 || y > high) return UNKNOWN; // (an odd row can be rounded up)
    if (some && (y === high || (y === high - 1 && x >= wide))) return WEAK;
  }
  return from + b.readUInt32LE(34) > b.length ? BROKEN : UNKNOWN;
}
// MP4 and AVIF: boxes, one after another to the end of the file. media: the part that holds the pictures themselves;
// moov: the one that says where in it each picture is.
async function boxes(fh, size) {
  const h = Buffer.alloc(16);
  let all = false; // it has the part that says what is in it
  let held = 0; // bytes of pictures and sound
  let media = null;
  let moov = null;
  const end = () => (all && held ? { state: 'weak', media, moov } : BROKEN);
  for (let p = 0, n = 0; p + 8 <= size; n++) {
    if (n > 100000) return all && held ? WEAK : UNKNOWN;
    const { bytesRead } = await fh.read(h, 0, 16, p);
    const type = h.toString('latin1', 4, 8);
    if (bytesRead < 8 || !/^[\x20-\x7e\xa9]{4}$/.test(type)) return end();
    let len = h.readUInt32BE(0);
    if (len === 1) len = bytesRead < 16 ? 0 : Number(h.readBigUInt64BE(8));
    else if (!len) len = size - p;
    if (len < 8 || p + len > size) return ['mdat', 'moov', 'moof', 'meta'].includes(type) ? BROKEN : end(); // (words another program wrote after it, say)
    if (type === 'mdat') {
      media = media ? [media[0], p + len] : [p + 8, p + len];
      held += len - 8;
    }
    if (type === 'moov' || type === 'meta') all = true;
    if (type === 'moov') moov = [p + 8, p + len];
    // (A small AVIF can have its picture in there.)
    if (type === 'meta' && len < MAX_WHOLE) held += (await read(fh, p, len)).indexOf('idat', 0, 'latin1') > 0 ? 1 : 0;
    p += len;
  }
  return end();
}
async function read(fh, at, len) {
  const b = Buffer.alloc(len);
  return b.subarray(0, (await fh.read(b, 0, len, at)).bytesRead);
}
// WebM: its Segment says how long it is, unless it was written live. There has to be a Cluster in it: they hold the pictures.
async function webmFile(fh, size) {
  // A part at p: its id, how long it is (null: it doesn't say) and where it begins.
  const part = async (p) => {
    const h = await read(fh, p, 12);
    const num = (q, mark) => {
      let n = 1;
      while (n <= 8 && !(h[q] & (0x80 >> (n - 1)))) n++;
      if (n > 8 || q + n > h.length) return null;
      let v = BigInt(mark ? h[q] : h[q] & (0xff >> n));
      for (let i = 1; i < n; i++) v = (v << 8n) | BigInt(h[q + i]);
      return { v: !mark && v === (1n << BigInt(7 * n)) - 1n ? null : Number(v), next: q + n };
    };
    const id = num(0, true);
    const len = id && num(id.next, false);
    return len && { id: id.v, len: len.v, at: p + len.next };
  };
  const head = await part(0);
  if (!head || head.len === null) return BROKEN;
  const seg = await part(head.at + head.len);
  if (!seg || seg.id !== 0x18538067 || (seg.len !== null && seg.at + seg.len > size)) return BROKEN;
  const end = seg.len === null ? size : seg.at + seg.len;
  for (let p = seg.at, n = 0; p < end; n++) {
    const x = n < 10000 && (await part(p));
    if (!x) return UNKNOWN; // (no picture came by yet)
    if (x.id === 0x1f43b675) return (x.len === null ? x.at < size : x.len && x.at + x.len <= size) ? WEAK : BROKEN;
    if (x.len === null) return UNKNOWN;
    p = x.at + x.len;
  }
  return BROKEN;
}

const stopIf = (halted) => { if (halted()) throw Object.assign(new Error('stopped'), { halted: true }); };
// fn(piece, where it starts) for each piece of a file; the piece is reused.
async function pieces(fh, from, to, fn, halted) {
  const buf = Buffer.allocUnsafe(Math.min(MB, Math.max(1, to - from)));
  for (let p = from; p < to; ) {
    stopIf(halted);
    const { bytesRead } = await fh.read(buf, 0, Math.min(buf.length, to - p), p);
    if (!bytesRead) return p;
    fn(buf.subarray(0, bytesRead), p);
    p += bytesRead;
  }
  return to;
}
// A video named from all of it: `size|`, then the hash of each piece of it (PIECE in public/import.js).
const WHOLE_VIDEO = /^fbv([0-9a-f]{22})(?:x\d)?\.(?:mp4|webm)$/;
const PIECE = 4 * MB;
// Does it fit the name an import gave it? (null: its name doesn't say)
async function fits(fh, size, name, halted) {
  const v = WHOLE_VIDEO.exec(name);
  if (v) {
    const all = crypto.createHash('sha256').update(`${size}|`);
    for (let at = 0; at < size; at += PIECE) {
      const h = crypto.createHash('sha256');
      await pieces(fh, at, Math.min(at + PIECE, size), (c) => h.update(c), halted);
      all.update(h.digest());
    }
    return all.digest('hex').slice(0, 22) === v[1];
  }
  const m = /^fb([0-9a-f]{22})\.(\w+)$/.exec(name);
  if (!m) return null;
  const h = crypto.createHash('sha256');
  const add = (c) => h.update(c);
  if (/^(mp4|webm)$/.test(m[2])) {
    h.update(`${size}|`);
    await pieces(fh, 0, Math.min(MB, size), add, halted);
    await pieces(fh, Math.max(0, size - MB), size, add, halted);
  } else await pieces(fh, 0, size, add, halted);
  return h.digest('hex').slice(0, 22) === m[1];
}
// → { size, named: true | false | null, state: 'broken' | 'unknown' | 'weak' | 'whole', lacks, media, moov }. A drive that can't read a part of it (EIO): broken.
async function look(file, name, halted) {
  const fh = await fsp.open(file, 'r');
  try {
    const { size } = await fh.stat();
    try {
      const h = Buffer.alloc(32);
      await fh.read(h, 0, 32, 0);
      const is = (at, text) => h.toString('latin1', at, at + text.length) === text;
      const named = await fits(fh, size, name, halted);
      let r;
      if (h[0] === 0xff && h[1] === 0xd8) r = size > MAX_WHOLE ? WEAK : await jpeg(await fh.readFile(), halted);
      else if (['ftyp', 'free', 'skip', 'wide', 'mdat', 'moov'].some((t) => is(4, t))) r = await boxes(fh, size);
      else if (h.readUInt32BE(0) === 0x1a45dfa3) r = await webmFile(fh, size);
      else if (is(0, 'RIFF') && is(8, 'WEBP')) r = await webpFile(fh, size);
      else if (is(0, 'BM')) r = await bmpFile(fh, size);
      else {
        const kind = (h.readUInt32BE(0) === 0x89504e47 && pngFile) || (is(0, 'GIF8') && gifFile);
        // (Another program can have saved a TIFF, a JPEG XL, an SVG or a PSD under its name. None begins with a sector of zeros.)
        if (!kind) r = (await read(fh, 0, SECTOR)).every((x) => !x) ? BROKEN : UNKNOWN;
        // (One that is too big to be read whole: a PNG at least has its end.)
        else if (size > MAX_WHOLE) r = kind !== pngFile || (await read(fh, Math.max(0, size - 65536), 65536)).includes('IEND\xae\x42\x60\x82', 0, 'latin1') ? WEAK : BROKEN;
        else r = await kind(await fh.readFile());
      }
      return { size, named, raw: is(0, 'BM'), ...r };
    } catch (err) {
      if (err.code !== 'EIO') throw err;
      return { size, named: false, ...BROKEN };
    }
  } finally {
    await fh.close().catch(() => {});
  }
}
// → { zeroed: [here, copy], they differ only in bytes that are zeros in this one, whole sectors among them; places: where
//     those sectors are; media, beside: they differ in the pictures themselves, and in what is around them; ends: only in
//     the first and last megabyte }. `media` is where the pictures are (null: anywhere). Both of one size.
async function compare(here, copy, media, halted) {
  const a = await fsp.open(here, 'r');
  try {
    const b = await fsp.open(copy, 'r');
    try {
      const size = Math.min((await a.stat()).size, (await b.stat()).size);
      const [from, to] = media || [0, size];
      const only = [true, true];
      const places = [[], []];
      const out = { media: false, beside: false, ends: true };
      const other = Buffer.allocUnsafe(MB);
      const none = Buffer.alloc(SECTOR);
      for (let p = 0; p < size; p += MB) {
        stopIf(halted);
        const n = Math.min(MB, size - p);
        const mine = Buffer.allocUnsafe(n);
        if ((await a.read(mine, 0, n, p)).bytesRead !== n || (await b.read(other, 0, n, p)).bytesRead !== n) throw new Error('it changed while it was read');
        if (mine.equals(other.subarray(0, n))) continue;
        for (let i = 0; i < n; i += SECTOR) {
          const [x, y] = [mine.subarray(i, Math.min(n, i + SECTOR)), other.subarray(i, Math.min(n, i + SECTOR))];
          if (x.equals(y)) continue;
          const [f, t] = [Math.min(Math.max(from - p - i, 0), x.length), Math.max(0, Math.min(to - p - i, x.length))];
          if (t > f && !x.subarray(f, t).equals(y.subarray(f, t))) out.media = true;
          if (!x.subarray(0, f).equals(y.subarray(0, f)) || !x.subarray(Math.max(t, f)).equals(y.subarray(Math.max(t, f)))) out.beside = true;
          for (let k = 0; k < x.length; k++) {
            if (x[k] === y[k]) continue;
            if (x[k]) only[0] = false;
            if (y[k]) only[1] = false;
            if (p + i + k >= MB && p + i + k < size - MB) out.ends = false;
            if (!only[0] && !only[1] && !out.ends) break;
          }
          if (x.equals(none) && places[0].length < 5000) places[0].push(p + i);
          else if (y.equals(none) && places[1].length < 5000) places[1].push(p + i);
        }
      }
      return { ...out, places, zeroed: [0, 1].map((k) => only[k] && places[k].length > 0) };
    } finally {
      await b.close().catch(() => {});
    }
  } finally {
    await a.close().catch(() => {});
  }
}

// ---------- zeros where there can't be any: inside the pictures of an MP4 ----------
const kids = (b, from, to) => {
  const out = [];
  for (let p = from; p + 8 <= to; ) {
    const len = b.readUInt32BE(p);
    if (len < 8 || p + len > to) break;
    out.push({ type: b.toString('latin1', p + 4, p + 8), at: p + 8, end: p + len });
    p += len;
  }
  return out;
};
// The pictures of its H.264 and H.265 video that one of these places is in: [{ at, len, wide }], wide: how many bytes give
// the length of each part of one.
function picturesAt(b, places) {
  const inside = (x, ...names) => names.reduce((is, name) => is && kids(b, is.at, is.end).find((k) => k.type === name), x);
  const out = [];
  for (const trak of kids(b, 0, b.length).filter((x) => x.type === 'trak')) {
    const hdlr = inside(trak, 'mdia', 'hdlr');
    const table = inside(trak, 'mdia', 'minf', 'stbl');
    if (!hdlr || !table || b.toString('latin1', hdlr.at + 8, hdlr.at + 12) !== 'vide') continue;
    const [stsd, stsz, stsc, stco, co64] = ['stsd', 'stsz', 'stsc', 'stco', 'co64'].map((t) => inside(table, t));
    if (!stsd || !stsz || !stsc || !(stco || co64)) continue;
    const kinds = kids(b, stsd.at + 8, stsd.end);
    if (kinds.length !== 1 || !/^(avc|hvc|hev)[13]$/.test(kinds[0].type)) continue;
    const set = kids(b, kinds[0].at + 78, kinds[0].end).find((x) => x.type === 'avcC' || x.type === 'hvcC');
    if (!set) continue;
    const wide = (b[set.at + (set.type === 'avcC' ? 4 : 21)] & 3) + 1;
    const one = b.readUInt32BE(stsz.at + 4);
    const many = b.readUInt32BE(stsz.at + 8);
    const spots = stco || co64;
    const chunks = b.readUInt32BE(spots.at + 4);
    const runs = b.readUInt32BE(stsc.at + 4);
    let next = 0; // the picture that comes now
    for (let c = 0, r = 0, w = 0; c < chunks && next < many; c++) {
      while (r + 1 < runs && b.readUInt32BE(stsc.at + 8 + (r + 1) * 12) <= c + 1) r++;
      let at = stco ? b.readUInt32BE(stco.at + 8 + c * 4) : Number(b.readBigUInt64BE(co64.at + 8 + c * 8));
      if (c && at < out.last) w = 0; // (not in the order they come in)
      for (let i = b.readUInt32BE(stsc.at + 8 + r * 12 + 4); i > 0 && next < many; i--, next++) {
        const len = one || b.readUInt32BE(stsz.at + 12 + next * 4);
        while (w < places.length && places[w] + SECTOR <= at) w++;
        if (w < places.length && places[w] < at + len) out.push({ at, len, wide });
        at += len;
      }
      out.last = at;
    }
  }
  return out;
}
const ZEROS = Buffer.alloc(3);
// Is there a picture in `bad` with zeros that no video has, where `good` has it as it should be?
async function zerosInVideo(bad, good, moov, places, halted) {
  if (!moov || moov[1] - moov[0] > MAX_WHOLE) return false;
  const a = await fsp.open(bad, 'r');
  try {
    const b = await fsp.open(good, 'r');
    try {
      let list = [];
      try {
        list = picturesAt(await read(b, moov[0], moov[1] - moov[0]), places);
      } catch (err) {
        if (!(err instanceof RangeError)) throw err; // (a table that isn't what it says)
      }
      for (const { at, len, wide } of list.slice(0, 500)) {
        stopIf(halted);
        if (len > MAX_WHOLE) continue;
        const [x, y] = [await read(a, at, len), await read(b, at, len)];
        if (x.length !== len || y.length !== len) continue;
        const parts = [];
        let p = 0;
        while (p + wide < len) {
          const n = y.readUIntBE(p, wide);
          if (!n) break;
          parts.push([p, p + wide, p + wide + n]);
          p += wide + n;
        }
        if (p !== len) continue;
        // (Zeros at the end of a part are only filling.)
        const cannot = (z, f, t) => {
          let k = z.subarray(f, t).indexOf(ZEROS);
          if (k < 0) return false;
          while (f + k < t && !z[f + k]) k++;
          return f + k < t;
        };
        if (parts.some(([l, f, t]) => x.readUIntBE(l, wide) !== t - f || (cannot(x, f, t) && !cannot(y, f, t)))) return true;
      }
      return false;
    } finally {
      await b.close().catch(() => {});
    }
  } finally {
    await a.close().catch(() => {});
  }
}

async function judge(here, copy, name, halted = () => false) {
  const mine = await look(here, name, halted);
  const theirs = await look(copy, name, halted);
  const video = /\.(mp4|webm)$/.test(name) && !WHOLE_VIDEO.test(name); // (one whose name says nothing of its middle)
  if (!video && mine.named) return 'good';
  const [bad, worse] = [mine.state === 'broken', theirs.state === 'broken'];
  if (bad && worse) return 'unsure'; // (neither is any good; the one that is here stays)
  if (worse) return 'good';
  if (bad) return theirs.state === 'unknown' ? 'unsure' : 'damaged';
  if (mine.size !== theirs.size) {
    // Only its very end is missing, or there is more after it: anything else that was cut short is broken.
    if (mine.state === theirs.state) return 'unsure';
    if (theirs.state === 'whole' && mine.size < theirs.size) return (await starts(here, copy, mine.size, halted)) ? 'damaged' : 'unsure';
    if (mine.state === 'whole' && theirs.size < mine.size) return (await starts(copy, here, theirs.size, halted)) ? 'good' : 'unsure';
    return 'unsure';
  }
  const { zeroed, places, media, beside, ends } = await compare(here, copy, theirs.media, halted);
  // (Zeros can be a real picture in a kind that isn't compressed, or in one that was read to its end.)
  if (zeroed[0] && mine.state === 'weak' && ((!video && theirs.named && !mine.raw) || (await zerosInVideo(here, copy, theirs.moov, places[0], halted)))) return 'damaged';
  if (zeroed[1] && (await zerosInVideo(copy, here, mine.moov, places[1], halted))) return 'good';
  // Other bytes in the compressed pictures and nowhere else: damage in one of the two, not an edit. In which one: only the
  // other can be read to its very end, or fits its name (a video's says nothing of its middle).
  if (theirs.media && media && !beside) {
    if (mine.state !== theirs.state) return theirs.state === 'whole' ? 'damaged' : 'good';
    if (theirs.named && !mine.named && (!video || ends)) return 'damaged';
  }
  if (mine.named && !theirs.named && ends) return 'good';
  return 'unsure';
}
// Is the one the first `size` bytes of the other?
async function starts(one, other, size, halted) {
  const a = await fsp.open(one, 'r');
  try {
    const b = await fsp.open(other, 'r');
    try {
      const [x, y] = [Buffer.allocUnsafe(MB), Buffer.allocUnsafe(MB)];
      for (let p = 0; p < size; p += MB) {
        stopIf(halted);
        const n = Math.min(MB, size - p);
        if ((await a.read(x, 0, n, p)).bytesRead !== n || (await b.read(y, 0, n, p)).bytesRead !== n || !x.subarray(0, n).equals(y.subarray(0, n))) return false;
      }
      return true;
    } finally {
      await b.close().catch(() => {});
    }
  } finally {
    await a.close().catch(() => {});
  }
}
module.exports = { judge, look, jpeg };
