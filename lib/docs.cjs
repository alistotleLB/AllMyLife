/*
 * Documents: what a file really is, and a first look inside it (docs/plans/documents.md, sections 3 to 5).
 *
 *   identify(file, name)  -> { format, locked? } or null   by what is in it; a name alone never makes a document,
 *                                                           and only decides where the content can't (plain text)
 *   look(file, format)    -> { made?, title?, pages?, locked?, damaged?, thumb?: { type, data }, view? }
 *     view: { kind: 'text', rtl, paras: [{ t, h?, b?, li?, rtl?, row? }], more }     (Word, OpenDocument text)
 *           { kind: 'table', rtl, name, rows: [[…]], more }                          (Excel, OpenDocument sheets; no rows: all of it is hidden)
 *           { kind: 'slide', title, paras, more }                                    (PowerPoint, OpenDocument slides)
 *   readText(file)        -> { text, rtl, more, encoding }                           (plain text files)
 *
 * Every file here is a stranger's: only ever read, each part at most PART bytes once unpacked, no entity but XML's
 * own five is expanded, nothing named inside a file is followed outside it, and a file that lies about itself gives
 * less, never an endless loop. Nothing here writes, runs or opens anything.
 */
'use strict';
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const zlib = require('zlib');

const PART = 2 * 1024 * 1024; // the most read of one part inside a file, unpacked
const DIR = 4 * 1024 * 1024; // and of a zip's table of contents
const ENTRIES = 20000;
const THUMB = 4 * 1024 * 1024;
const TEXT = 2 * 1024 * 1024; // of a text file shown
const PARAS = 80;
const ROWS = 60;
const COLS = 14;

const FAMILY = { pdf: 'pdf', docx: 'word', doc: 'word', odt: 'word', rtf: 'word', xlsx: 'excel', xls: 'excel', ods: 'excel', pptx: 'powerpoint', ppt: 'powerpoint', odp: 'powerpoint', txt: 'text' };
// Files that are only words say nothing about what they are for: a program, a setting and a letter look the same.
// So these names only, and never one that a camera, a phone or Windows leaves beside pictures.
const TEXT_NAMES = new Set(['.txt', '.text', '.md', '.csv']);
// A document keeps its own ending. One that Windows would run, or hand to another program, isn't a document here.
const ENDINGS = {
  pdf: ['.pdf'],
  docx: ['.docx', '.docm', '.dotx', '.dotm'],
  xlsx: ['.xlsx', '.xlsm', '.xltx', '.xltm', '.xlsb'],
  pptx: ['.pptx', '.pptm', '.ppsx', '.ppsm', '.potx', '.potm'],
  doc: ['.doc', '.dot'],
  xls: ['.xls', '.xlt'],
  ppt: ['.ppt', '.pps', '.pot'],
  odt: ['.odt', '.ott'],
  ods: ['.ods', '.ots'],
  odp: ['.odp', '.otp'],
  rtf: ['.rtf', '.doc'],
  txt: [...TEXT_NAMES],
};
const endingFits = (format, name) => !!ENDINGS[format] && ENDINGS[format].includes(path.extname(String(name || '')).toLowerCase());

// ─── reading a file in pieces ───
async function open(file) {
  const fh = await fsp.open(file, 'r');
  const { size } = await fh.stat().catch(async (err) => { await fh.close().catch(() => {}); throw err; });
  return {
    fh,
    size,
    // At most what is there: a short answer means the file ends (or lies about itself).
    async at(pos, len) {
      if (!(pos >= 0) || !(len > 0) || pos >= size) return Buffer.alloc(0);
      const b = Buffer.alloc(Math.min(len, size - pos));
      let n = 0;
      while (n < b.length) {
        const r = await fh.read(b, n, b.length - n, pos + n);
        if (!r.bytesRead) break;
        n += r.bytesRead;
      }
      return b.subarray(0, n);
    },
    close: () => fh.close().catch(() => {}),
  };
}

// ─── zip ───
async function zipParts(R) {
  const tail = await R.at(Math.max(0, R.size - 65557), 65557);
  let e = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tail.readUInt32LE(i) === 0x06054b50) { e = i; break; }
  }
  if (e < 0) return null;
  const count = Math.min(tail.readUInt16LE(e + 10), ENTRIES);
  const len = tail.readUInt32LE(e + 12);
  const off = tail.readUInt32LE(e + 16);
  if (len > DIR || off + len > R.size) return null;
  const cd = await R.at(off, len);
  const parts = new Map();
  for (let i = 0, p = 0; i < count && p + 46 <= cd.length && cd.readUInt32LE(p) === 0x02014b50; i++) {
    const n = cd.readUInt16LE(p + 28);
    const name = cd.toString('utf8', p + 46, p + 46 + n).split('\\').join('/').replace(/^\//, '');
    const part = { flags: cd.readUInt16LE(p + 8), method: cd.readUInt16LE(p + 10), csize: cd.readUInt32LE(p + 20), usize: cd.readUInt32LE(p + 24), at: cd.readUInt32LE(p + 42) };
    if (!parts.has(name.toLowerCase())) parts.set(name.toLowerCase(), part);
    p += 46 + n + cd.readUInt16LE(p + 30) + cd.readUInt16LE(p + 32);
  }
  return parts;
}
// One part, unpacked: at most `max` bytes, the beginning of a longer one. null when it isn't there or can't be read; `cut`
// on what comes back when it is damaged and this is only what was before that.
async function zipPart(R, parts, name, max = PART) {
  const e = parts.get(String(name).toLowerCase());
  if (!e || e.flags & 1 || (e.method !== 0 && e.method !== 8)) return null;
  const h = await R.at(e.at, 30);
  if (h.length < 30 || h.readUInt32LE(0) !== 0x04034b50) return null;
  let pos = e.at + 30 + h.readUInt16LE(26) + h.readUInt16LE(28);
  if (e.method === 0) { const b = await R.at(pos, Math.min(e.csize, max)); if (b.length < Math.min(e.csize, max)) b.cut = true; return b; }
  return new Promise((resolve) => {
    const out = [];
    let got = 0;
    let left = Math.min(e.csize, max * 1.01 + 65536); // (packed is never much longer than unpacked)
    let over = false;
    const z = zlib.createInflateRaw();
    const end = () => {
      if (over) return;
      over = true;
      z.destroy();
      const b = got ? Buffer.concat(out, Math.min(got, max)) : null;
      if (b && got < max && got < e.usize) b.cut = true;
      resolve(b);
    };
    z.on('data', (d) => {
      if (over) return;
      out.push(d);
      got += d.length;
      if (got >= max) end();
    });
    z.on('end', end);
    z.on('error', end); // a damaged end: what came before it is still worth showing
    (async () => {
      while (!over && left > 0) {
        const b = await R.at(pos, Math.min(left, 64 * 1024));
        if (!b.length) break;
        pos += b.length;
        left -= b.length;
        if (!z.write(b)) await new Promise((r) => { const on = () => { z.off('drain', on); z.off('close', on); r(); }; z.on('drain', on); z.on('close', on); });
      }
      if (!over) z.end();
    })().catch(end);
  });
}

// Is there more of it than what came back?
const partly = (b) => !!b && (!!b.cut || b.length >= PART);

// ─── XML, as much of it as is needed ───
function xmlText(b) {
  if (!b) return '';
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  if (b[0] === 0x3c && b[1] === 0) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0 && b[1] === 0x3c) return new TextDecoder('utf-16be').decode(b);
  return new TextDecoder('utf-8').decode(b);
}
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plain = (s) => (s.includes('&') ? s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,4});/gi, (all, k) => {
  if (k[0] !== '#') return ENT[k] || all;
  const n = /^#x/i.test(k) ? parseInt(k.slice(2), 16) : Number(k.slice(1));
  return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n < 0xe000) ? String.fromCodePoint(n) : '';
}) : s);
const local = (n) => n.slice(n.indexOf(':') + 1);
/*
 * Walks the file once: on(name, attr, selfClosed) at a start tag (attr('val') reads one attribute, by its local
 * name), off(name) at an end tag, text(s) for what is between. Names come without their prefix. Any of them
 * returning false ends it. Read by hand and not by one big expression, so a broken file can't make it crawl.
 */
function walk(xml, { on, off, text }) {
  let i = 0;
  const N = xml.length;
  while (i < N) {
    const lt = xml.indexOf('<', i);
    if (lt !== i) {
      const s = xml.slice(i, lt < 0 ? N : lt);
      if (text && text(plain(s)) === false) return;
      if (lt < 0) return;
    }
    if (xml.startsWith('<!--', lt)) {
      const e = xml.indexOf('-->', lt + 4);
      if (e < 0) return;
      i = e + 3;
      continue;
    }
    if (xml.startsWith('<![CDATA[', lt)) {
      const e = xml.indexOf(']]>', lt + 9);
      if (text && text(xml.slice(lt + 9, e < 0 ? N : e)) === false) return;
      if (e < 0) return;
      i = e + 3;
      continue;
    }
    let q = '';
    let e = lt + 1;
    for (; e < N; e++) {
      const c = xml[e];
      if (q) { if (c === q) q = ''; } else if (c === '"' || c === "'") q = c;
      else if (c === '>') break;
    }
    if (e >= N) return; // cut off here
    i = e + 1;
    const c = xml[lt + 1];
    if (c === '!' || c === '?') continue;
    if (c === '/') {
      if (off && off(local(xml.slice(lt + 2, e).trim())) === false) return;
      continue;
    }
    const closed = xml[e - 1] === '/';
    const inside = xml.slice(lt + 1, closed ? e - 1 : e);
    const sp = inside.search(/\s/);
    const name = local(sp < 0 ? inside : inside.slice(0, sp));
    let attrs = null;
    const attr = (k) => {
      if (!attrs) {
        attrs = Object.create(null);
        // One with a prefix is there as ':id' too: <sldId id="256" r:id="rId2"> has both, in any order.
        if (sp >= 0) for (const m of inside.slice(sp).matchAll(/([^\s=]{1,200})\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) { const v = plain(m[2] ?? m[3]); attrs[local(m[1])] = v; if (m[1].includes(':')) attrs[`:${local(m[1])}`] = v; }
      }
      return attrs[k];
    };
    if (on && on(name, attr, closed) === false) return;
    if (closed && off && off(name) === false) return;
  }
}

// ─── Office Open XML: where things are ───
// The files a part points at: id -> { type, target }, targets as names in the zip. Only inside the file.
async function rels(R, parts, of) {
  const dir = of.includes('/') ? of.slice(0, of.lastIndexOf('/') + 1) : '';
  const out = new Map();
  walk(xmlText(await zipPart(R, parts, `${dir}_rels/${of.slice(dir.length)}.rels`)), {
    on(n, a) {
      if (n !== 'Relationship' || /^external$/i.test(a('TargetMode') || '')) return;
      const t = a('Target') || '';
      const at = [];
      for (const s of (t.startsWith('/') ? t.slice(1) : dir + t).split('/')) {
        if (s === '..') at.pop();
        else if (s && s !== '.') at.push(s);
      }
      out.set(a('Id'), { type: String(a('Type') || '').split('/').pop(), target: at.join('/') });
    },
  });
  return out;
}
const ofType = (rs, t) => [...rs.values()].find((r) => r.type === t);
// What the file says its main part is.
async function ooxml(R, parts) {
  if (!parts.has('[content_types].xml')) return null;
  const main = ofType(await rels(R, parts, ''), 'officeDocument');
  if (!main) return null;
  let type = '';
  let byEnding = '';
  const want = `/${main.target}`.toLowerCase();
  walk(xmlText(await zipPart(R, parts, '[content_types].xml')), {
    on(n, a) {
      if (n === 'Override' && String(a('PartName')).toLowerCase() === want) type = a('ContentType') || '';
      else if (n === 'Default' && want.endsWith(`.${String(a('Extension')).toLowerCase()}`)) byEnding = a('ContentType') || '';
    },
  });
  type = (type || byEnding).toLowerCase();
  const format = /wordprocessingml|ms-word\./.test(type) ? 'docx' : /spreadsheetml|ms-excel\./.test(type) ? 'xlsx' : /presentationml|ms-powerpoint\./.test(type) ? 'pptx' : null;
  return format && { format, main: main.target, binary: /binary/.test(type) };
}

// ─── old Office: a small file system in a file ───
const CFB = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
async function cfb(R) {
  const h = await R.at(0, 512);
  if (h.length < 512 || !h.subarray(0, 8).equals(CFB)) return null;
  const shift = h.readUInt16LE(30);
  if (shift !== 9 && shift !== 12) return null;
  const S = 1 << shift;
  const at = (n) => (n + 1) * S;
  const fatSectors = [];
  for (let i = 0; i < 109; i++) {
    const n = h.readUInt32LE(76 + i * 4);
    if (n < 0xfffffffa) fatSectors.push(n);
  }
  // A file over 7 MB (a talk full of pictures) goes on listing its table in sectors of their own.
  for (let n = h.readUInt32LE(68), i = 0; n < 0xfffffffa && i < 600; i++) {
    const b = await R.at(at(n), S);
    if (b.length < S) break;
    for (let o = 0; o < S - 4; o += 4) if (b.readUInt32LE(o) < 0xfffffffa) fatSectors.push(b.readUInt32LE(o));
    n = b.readUInt32LE(S - 4);
  }
  const cache = new Map();
  // The next sector of a chain.
  const next = async (n) => {
    const k = Math.floor(n / (S / 4));
    if (k >= fatSectors.length) return 0xfffffffe;
    if (!cache.has(k)) cache.set(k, await R.at(at(fatSectors[k]), S));
    const b = cache.get(k);
    const o = (n % (S / 4)) * 4;
    return o + 4 <= b.length ? b.readUInt32LE(o) : 0xfffffffe;
  };
  const chain = async (first, most) => {
    const out = [];
    for (let n = first, i = 0; n < 0xfffffffa && i < most; i++, n = await next(n)) {
      const b = await R.at(at(n), S);
      if (!b.length) break;
      out.push(b);
    }
    return Buffer.concat(out);
  };
  const dir = await chain(h.readUInt32LE(48), Math.ceil((256 * 1024) / S));
  // Only what lies at the top: a Word text put inside a sheet has streams of its own, further in.
  const streams = new Map();
  const entry = (i) => {
    const p = i * 128;
    if (p + 128 > dir.length) return null;
    const n = Math.min(64, Math.max(2, dir.readUInt16LE(p + 64)));
    return { kind: dir[p + 66], name: dir.toString('utf16le', p, p + n - 2), left: dir.readUInt32LE(p + 68), right: dir.readUInt32LE(p + 72), child: dir.readUInt32LE(p + 76), first: dir.readUInt32LE(p + 116), size: dir.readUInt32LE(p + 120) };
  };
  const root = entry(0);
  if (!root || root.kind !== 5) return null;
  const seen = new Set([0]);
  for (const todo = [root.child]; todo.length;) {
    const i = todo.pop();
    if (seen.has(i)) continue;
    seen.add(i);
    const e = entry(i);
    if (!e || (e.kind !== 1 && e.kind !== 2)) continue;
    streams.set(e.name, e);
    todo.push(e.left, e.right);
  }
  // A stream's first bytes. Small ones live in a stream of their own, in pieces of 64.
  const read = async (name, max) => {
    const e = streams.get(name);
    if (!e || e.kind !== 2) return null;
    const want = Math.min(e.size, max);
    if (e.size >= h.readUInt32LE(56)) return (await chain(e.first, Math.ceil(want / S))).subarray(0, want);
    const small = await chain(root.first, Math.ceil(PART / S));
    const table = await chain(h.readUInt32LE(60), Math.ceil((256 * 1024) / S));
    const out = [];
    for (let n = e.first, i = 0; n < 0xfffffffa && i * 64 < want && (n + 1) * 64 <= small.length && n * 4 + 4 <= table.length; i++, n = table.readUInt32LE(n * 4)) out.push(small.subarray(n * 64, (n + 1) * 64));
    return Buffer.concat(out).subarray(0, want);
  };
  return { streams, read };
}
// Title, date made and pages from an old Office file ("SummaryInformation").
async function summary(box) {
  const b = await box.read('\u0005SummaryInformation', 64 * 1024).catch(() => null);
  const out = {};
  if (!b || b.length < 56 || b.readUInt16LE(0) !== 0xfffe) return out;
  const base = b.readUInt32LE(44);
  if (base + 8 > b.length) return out;
  const n = Math.min(b.readUInt32LE(base + 4), 200);
  let page = 1252;
  const props = new Map();
  for (let i = 0; i < n && base + 16 + i * 8 <= b.length; i++) props.set(b.readUInt32LE(base + 8 + i * 8), base + b.readUInt32LE(base + 12 + i * 8));
  const at = (id, type, len) => {
    const o = props.get(id);
    return o !== undefined && o + 4 + len <= b.length && b.readUInt32LE(o) === type ? o + 4 : -1;
  };
  let o = at(1, 2, 2);
  if (o >= 0) page = b.readUInt16LE(o);
  o = at(2, 30, 4);
  if (o >= 0) {
    const raw = b.subarray(o + 4, Math.min(o + 4 + b.readUInt32LE(o), b.length));
    let t = '';
    try { t = new TextDecoder(page === 65001 ? 'utf-8' : `windows-${page}`).decode(raw); } catch { t = raw.toString('latin1'); }
    t = t.split('\0')[0].trim();
    if (t) out.title = t.slice(0, 300);
  }
  o = at(12, 64, 8);
  if (o >= 0) {
    const ms = Number(b.readBigUInt64LE(o) / 10000n) - 11644473600000;
    const made = when(ms);
    if (made) out.made = made;
  }
  o = at(14, 3, 4);
  if (o >= 0 && b.readUInt32LE(o) > 0 && b.readUInt32LE(o) < 100000) out.pages = b.readUInt32LE(o);
  return out;
}

// A date a file gives for itself, if it can be true (not 1601, not 1980-01-01 from a program without a clock, not to come).
function when(v) {
  const t = typeof v === 'number' ? v : Date.parse(v);
  if (!Number.isFinite(t) || t < Date.UTC(1981, 0, 1) || t > Date.now() + 2 * 864e5) return null;
  return new Date(t).toISOString();
}

// A PDF's own date (D:20220514180000+03'00'), on its own clock, as an item has it: { taken, taken_off } or null.
function pdfDate(raw) {
  const m = /^(?:D:)?(\d{4})(\d\d)(\d\d)(?:(\d\d)(\d\d)(\d\d)?)?(?:([+-])(\d\d)'?(\d\d)?|(Z))?/.exec(String(raw || '').trim());
  if (!m) return null;
  const [, y, mo, d, h = '00', mi = '00', s = '00', sign, oh, om = '00', z] = m;
  const day = `${y}-${mo}-${d}`;
  const t = new Date(`${day}T${h}:${mi}:${s}Z`);
  if (Number.isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== day || !when(t.getTime())) return null;
  const off = z ? '+00:00' : sign && Number(oh) <= 14 && Number(om) < 60 ? `${sign}${oh}:${om}` : null;
  return { taken: `${day}T${h}:${mi}:${s}`, taken_off: off };
}

// ─── what is it? ───
function looksLikeText(b, whole) {
  if (!b.length) return false;
  if ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff)) return true;
  let odd = 0;
  for (const c of b) {
    if (c === 0) return !!utf16(b);
    if (c < 32 && c !== 9 && c !== 10 && c !== 13 && c !== 12 && !(whole && c === 26)) odd++;
  }
  return odd <= b.length / 500;
}
// UTF-16 without its mark: every other byte nearly always the same small number.
function utf16(b) {
  const n = Math.min(b.length & ~1, 4096);
  if (n < 8) return null;
  const at = [new Map(), new Map()];
  for (let i = 0; i < n; i++) at[i & 1].set(b[i], (at[i & 1].get(b[i]) || 0) + 1);
  const high = (m) => ((m.get(0) || 0) + (m.get(6) || 0)) / (n / 2);
  if (high(at[1]) > 0.8 && high(at[0]) < 0.3) return 'utf-16le';
  if (high(at[0]) > 0.8 && high(at[1]) < 0.3) return 'utf-16be';
  return null;
}
async function identifyOpen(R, name) {
  const head = await R.at(0, 4096);
  const s = head.toString('latin1', 0, 1024);
  if (s.includes('%PDF-')) return { format: 'pdf' }; // (some start with a few stray bytes)
  if (s.startsWith('PK\x03\x04')) {
    const parts = await zipParts(R);
    if (!parts) return null;
    const mime = parts.has('mimetype') ? xmlText(await zipPart(R, parts, 'mimetype', 200)).trim() : '';
    const odf = /^application\/vnd\.oasis\.opendocument\.(text|spreadsheet|presentation)(-template)?$/.exec(mime);
    if (odf) {
      const locked = /encryption-data/.test(xmlText(await zipPart(R, parts, 'META-INF/manifest.xml')));
      return { format: { text: 'odt', spreadsheet: 'ods', presentation: 'odp' }[odf[1]], ...(locked && { locked }) };
    }
    const o = await ooxml(R, parts);
    return o && { format: o.format };
  }
  if (head.subarray(0, 8).equals(CFB)) {
    const box = await cfb(R);
    if (!box) return null;
    const has = (n) => box.streams.has(n);
    if (has('EncryptedPackage')) {
      // A new-style file with a password: what is inside can't be seen, so its name says which.
      const f = ['docx', 'xlsx', 'pptx'].find((k) => endingFits(k, name));
      return f ? { format: f, locked: true } : null;
    }
    if (has('WordDocument')) return { format: 'doc' };
    if (has('Workbook') || has('Book')) return { format: 'xls' };
    if (has('PowerPoint Document')) return { format: 'ppt' };
    return null; // an installer, a mail, Windows' own thumbnails
  }
  if (s.startsWith('{\\rtf')) return { format: 'rtf' };
  if (TEXT_NAMES.has(path.extname(String(name)).toLowerCase()) && looksLikeText(head, head.length === R.size)) return { format: 'txt' };
  return null;
}
// null: not a document, or one whose name says it is something else (a program called letter.pdf.exe).
async function identify(file, name = path.basename(file)) {
  const R = await open(file);
  try {
    const is = await identifyOpen(R, name);
    return is && endingFits(is.format, name) ? is : null;
  } finally {
    await R.close();
  }
}

// ─── a first look ───
const ARABIC = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
const LETTER = /\p{L}/u;
function rightToLeft(t) {
  for (const c of t.slice(0, 400)) if (LETTER.test(c)) return ARABIC.test(c);
  return false;
}
const tidy = (t) => t.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[ \u00a0]{2,}/g, (m) => (m.length > 8 ? m.slice(0, 8) : m)).trimEnd();
const rtlOf = (paras) => {
  const said = paras.filter((p) => p.t.trim());
  return said.length > 0 && said.filter((p) => p.rtl).length > said.length / 2;
};

// What a tracked change of the look keeps of the look before: it says nothing of how the words are now.
const WAS = new Set(['rPrChange', 'pPrChange', 'sectPrChange', 'tblPrChange', 'tblPrExChange', 'trPrChange', 'tcPrChange']);
// Which styles of a Word file hide their words ("Hidden" in Word's Font box): says(id) → true, false, or undefined when it says
// nothing of it; first: for a paragraph that names no style.
function hiddenStyles(xml) {
  const all = new Map();
  let its = null;
  let inP = false; // (the look of a paragraph's own mark hides no words)
  let first = false;
  let inFirst = false;
  let was = 0; // how it looked before a tracked change
  walk(xml, {
    on(n, a, closed) {
      if (WAS.has(n)) { if (!closed) was++; return; }
      if (was) return;
      if (n === 'rPrDefault') inFirst = !closed;
      else if (n === 'style') { its = closed ? null : { type: a('type'), on: undefined, up: null, usual: /^(1|true|on)$/.test(a('default') || '') }; if (its) all.set(a('styleId'), its); } else if (n === 'pPr') inP = !closed;
      else if (n === 'basedOn' && its) its.up = a('val');
      else if (n === 'vanish' && !inP) { if (its) its.on = isOn(a); else if (inFirst) first = isOn(a); }
    },
    off(n) { if (WAS.has(n)) was = Math.max(0, was - 1); if (was) return; if (n === 'style') its = null; else if (n === 'pPr') inP = false; else if (n === 'rPrDefault') inFirst = false; },
  });
  const says = (id) => { for (let s = all.get(id), i = 0; s && i < 30; s = all.get(s.up), i++) if (s.on !== undefined) return s.on; };
  const usual = [...all].find(([, s]) => s.type === 'paragraph' && s.usual);
  return { says, first: (usual && says(usual[0])) ?? first };
}
const isOn = (a) => !/^(0|false|off)$/.test(a('val') || '');

function wordView(xml, styles = '') {
  const hides = hiddenStyles(styles);
  const paras = [];
  let more = false;
  let p = null; // the paragraph being read
  let row = null; // a table's row: its cells' words
  let cell = '';
  let deep = 0; // tables inside tables
  let rows = 0; // rows open, one in another
  let marks = false; // in what is said of a row
  let dead = 0; // the row deleted as a whole that is being passed over, by how many rows are open there
  let skip = 0; // deleted words, the old copy of a drawing, and the look before a tracked change
  const skips = (n) => n === 'del' || n === 'moveFrom' || n === 'Fallback' || n === 'instrText' || n === 'sectPr' || WAS.has(n);
  let inText = false;
  let bold = 0;
  let runBold = false;
  let inRun = false;
  let hidden = false; // the run's words are hidden: they aren't shown in Word, and not here
  let hiddenP = false; // by the paragraph's style
  const push = (x) => {
    if (paras.length >= PARAS) { more = true; return false; }
    paras.push(x);
  };
  walk(xml, {
    on(n, a, closed) {
      if (n === 'tr') rows++; // (off takes these back, also for one that is closed at once)
      else if (n === 'trPr') marks = true;
      else if (n === 'del' && marks && !skip && !dead) dead = rows; // (the mark stands before the row's cells)
      if (dead) return;
      if (closed && !skips(n) && !['tab', 'br', 'cr', 'pStyle', 'rStyle', 'numPr', 'b', 'vanish', 'bidi', 'numId', 'noBreakHyphen'].includes(n)) return;
      if (skips(n)) skip++; // (one that is closed at once ends at once, in off)
      if (skip) return;
      if (n === 'tbl') deep++;
      else if (n === 'tr' && deep === 1) row = [];
      else if (n === 'tc' && deep === 1) cell = '';
      else if (n === 'p') { p = { t: '' }; bold = 0; inRun = false; hidden = hiddenP = !!hides.first; } else if (n === 'r') { runBold = false; inRun = true; hidden = hiddenP; } else if (!p) return;
      else if (n === 'rStyle' && inRun) hidden = hides.says(a('val')) ?? hidden;
      else if (n === 'vanish' && inRun) hidden = isOn(a);
      else if (inRun && hidden && n !== 't') return;
      else if (n === 't') inText = true;
      else if (n === 'tab') p.t += '\t';
      else if (n === 'noBreakHyphen') p.t += '-';
      else if (n === 'br' && a('type') === 'page') {
        if (paras.some((x) => x.t.trim()) || p.t.trim()) { if (p.t.trim()) push(finish(p, bold)); more = true; return false; }
      } else if (n === 'br' || n === 'cr') p.t += '\n';
      else if (n === 'b' && !/^(0|false|off)$/.test(a('val') || '')) runBold = true;
      else if (n === 'pStyle') {
        const m = /^(title|heading ?([1-6]))/i.exec(a('val') || '');
        if (m) p.h = m[2] ? Math.min(3, Number(m[2])) : 1;
        hidden = hiddenP = hides.says(a('val')) ?? !!hides.first;
      } else if (n === 'numId' && a('val') !== '0') p.li = true;
      else if (n === 'bidi' && !/^(0|false|off)$/.test(a('val') || '')) p.rtl = true;
    },
    off(n) {
      if (n === 'trPr') marks = false;
      if (n === 'tr') rows--;
      if (dead) {
        if (rows >= dead) return;
        dead = 0;
        if (deep === 1) row = null;
        return;
      }
      if (skips(n)) { skip = Math.max(0, skip - 1); return; }
      if (skip) return;
      if (n === 't') inText = false;
      else if (n === 'r') { inRun = false; hidden = hiddenP; } else if (n === 'p' && p) {
        const done = finish(p, bold);
        p = null;
        if (deep) cell += (cell && done.t ? '\n' : '') + done.t;
        else if (push(done) === false) return false;
      } else if (n === 'tc' && deep === 1 && row) row.push(tidy(cell));
      else if (n === 'tr' && deep === 1 && row) {
        const r = row;
        row = null;
        if (r.some((c) => c) && push({ t: r.join(' '), row: r.slice(0, COLS), rtl: rightToLeft(r.join(' ')) }) === false) return false;
      } else if (n === 'tbl') deep = Math.max(0, deep - 1);
    },
    text(s) {
      if (!inText || !p || skip || hidden) return;
      p.t += s;
      if (runBold) bold += s.length;
      if (p.t.length > 20000) { more = true; push(finish(p, bold)); return false; }
    },
  });
  return textView(paras, more);
}
function finish(p, bold) {
  const t = tidy(p.t);
  const out = { t };
  if (p.h) out.h = p.h;
  else if (bold && bold >= t.trim().length * 0.8) out.b = true;
  if (p.li) out.li = true;
  if (p.rtl || rightToLeft(t)) out.rtl = true;
  return out;
}
function textView(paras, more) {
  while (paras.length && !paras[0].t.trim()) paras.shift();
  while (paras.length && !paras[paras.length - 1].t.trim()) paras.pop();
  return paras.length ? { kind: 'text', rtl: rtlOf(paras), paras, more } : null;
}

// Excel's numbers (it writes no format longer than 255 letters): a date is a count of days, told apart only by how the cell is meant to look.
const DATES = new Set([14, 15, 16, 17, 22, 27, 28, 29, 30, 31, 34, 35, 36, 50, 51, 52, 53, 54, 55, 56, 57, 58]);
function excelNumber(raw, fmt, code, from1904) {
  const v = Number(raw);
  if (raw === '' || !Number.isFinite(v)) return raw;
  // (Each piece ends where the text ends, if nowhere else: gone through once, whatever is in it.)
  const c = (code || '').replace(/"[^"]*(?:"|$)|\[[^\]]*(?:\]|$)|\\./g, '');
  if (DATES.has(fmt) || /[dy]|mmm/i.test(c)) {
    if (v < (from1904 ? 0 : 1) || v > 2958465) return raw; // (counted from 1904, that day itself is 0)
    const d = new Date(Date.UTC(1899, 11, from1904 ? 30 + 1462 : v < 60 ? 31 : 30) + Math.round(v * 86400) * 1000);
    return d.toISOString().slice(0, 10) + (v % 1 && (fmt === 22 || /h/i.test(c)) ? ` ${d.toISOString().slice(11, 16)}` : '');
  }
  const time = excelTime(v, TIMES[fmt] || (code || '').replace(/"[^"]*(?:"|$)|\\./g, ''), c);
  if (time !== null) return time;
  if (fmt === 9 || fmt === 10 || /%/.test(c)) return `${+(v * 100).toFixed(fmt === 9 ? 0 : 2)}%`;
  if (fmt === 2 || fmt === 4 || /0\.00(?!0)/.test(c)) return v.toFixed(2);
  return String(Number.isInteger(v) ? v : +v.toPrecision(15)); // (as many digits as Excel keeps)
}
// A time of day ("18:30"), or how long something took: in [h], [m] or [s] the hours, minutes or seconds go on counting. null: neither.
const TIMES = { 18: 'h:mm', 19: 'h:mm:ss', 20: 'h:mm', 21: 'h:mm:ss', 45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mm:ss.0' };
function excelTime(v, code, bare) {
  const total = (/\[(h+|m+|s+)\]/i.exec(code) || [''])[0].slice(1, 2).toLowerCase();
  if (!total && !/h|:s|s\.0/i.test(bare) && !Object.values(TIMES).includes(code)) return null;
  const part = Math.min(3, (/s\.(0+)/i.exec(code) || ['', ''])[1].length); // of a second
  const n = Math.round(Math.abs(v) * 86400 * 10 ** part);
  const secs = Math.floor(n / 10 ** part);
  const two = (x) => String(x).padStart(2, '0');
  const rest = part ? `.${String(n % 10 ** part).padStart(part, '0')}` : '';
  const ss = /s/i.test(code) ? `:${two(secs % 60)}${rest}` : '';
  const sign = v < 0 && n ? '-' : '';
  if (total === 's') return `${sign}${secs}${rest}`;
  if (total === 'm') return `${sign}${Math.floor(secs / 60)}${ss}`;
  const min = two(Math.floor(secs / 60) % 60);
  if (total === 'h') return `${sign}${Math.floor(secs / 3600)}:${min}${ss}`;
  return `${sign}${/h/i.test(code) ? `${two(Math.floor(secs / 3600) % 24)}:` : ''}${min}${ss}`;
}
const column = (ref) => {
  let n = 0;
  for (const c of String(ref).toUpperCase()) {
    if (c < 'A' || c > 'Z') break;
    n = n * 26 + c.charCodeAt(0) - 64;
    if (n > 20000) return -1;
  }
  return n - 1;
};
const CELL = 500; // letters shown of one
async function excelView(R, parts, main) {
  let more = false; // something isn't here, or not all of it
  const part = async (name) => { const b = await zipPart(R, parts, name); if (partly(b)) more = true; return xmlText(b); };
  const cut = (t) => { const s = tidy(t); if (s.length <= CELL) return s; more = true; return `${s.slice(0, CELL - 1)}…`; };
  const rs = await rels(R, parts, main);
  let sheet = null;
  let from1904 = false;
  let count = 0;
  walk(xmlText(await zipPart(R, parts, main)), {
    on(n, a) {
      if (n === 'workbookPr') from1904 = /^(1|true)$/.test(a('date1904') || '');
      if (n !== 'sheet') return;
      count++;
      const to = rs.get(a('id'));
      if (!sheet && to && to.type === 'worksheet' && !/hidden/i.test(a('state') || '')) sheet = { name: a('name') || '', target: to.target };
    },
  });
  if (!sheet) return null;
  const strings = []; // as they are shown: words that thousands of cells have are tidied once
  // Words that aren't in what was read of the list: the cell isn't empty, and says so.
  const shared = (i) => { const t = i === '' ? '' : strings[Number(i)]; if (t === undefined) more = true; return t ?? '…'; };
  const ss = ofType(rs, 'sharedStrings');
  if (ss) {
    let cur = null;
    let on = false;
    let phonetic = false;
    walk(xmlText(await zipPart(R, parts, ss.target)), { // (cut off: said only when a cell needs what is missing)
      on(n, a, closed) { if (n === 'si') cur = ''; else if (n === 'rPh') phonetic = !closed; else if (n === 't') on = !closed && !phonetic; },
      off(n) { if (n === 'si' && cur !== null) { strings.push(tidy(cur).slice(0, CELL + 1)); cur = null; } else if (n === 'rPh') phonetic = false; else if (n === 't') on = false; },
      text(s) { if (on && cur !== null && cur.length < 4000) cur += s.slice(0, 4000); },
    });
  }
  const codes = new Map();
  const looks = [];
  const st = ofType(rs, 'styles');
  if (st) {
    let cells = false;
    walk(await part(st.target), {
      on(n, a) {
        if (n === 'numFmt') codes.set(Number(a('numFmtId')), (a('formatCode') || '').slice(0, 255));
        else if (n === 'cellXfs') cells = true;
        else if (n === 'xf' && cells) looks.push(Number(a('numFmtId')) || 0);
      },
      off(n) { if (n === 'cellXfs') cells = false; },
    });
  }
  const rows = [];
  let rtl = false;
  let row = null;
  let c = null;
  let take = false;
  const hid = []; // the columns that are hidden
  let gone = false; // the row is hidden
  let next = 0; // the column of a cell that doesn't say
  const yes = (v) => /^(1|true)$/.test(v || '');
  walk(await part(sheet.target), {
    on(n, a, closed) {
      if (n === 'sheetView') rtl = /^(1|true)$/.test(a('rightToLeft') || '');
      else if (n === 'col' && yes(a('hidden'))) { for (let i = Math.max(1, Number(a('min')) || 1); i <= Math.min(COLS, Number(a('max')) || 0); i++) hid[i - 1] = true; }
      else if (n === 'row') { row = []; gone = yes(a('hidden')); next = 0; }
      else if (n === 'c' && row) {
        const col = a('r') ? column(a('r')) : next;
        next = col + 1;
        c = closed ? null : { col, type: a('t') || 'n', fmt: looks[Number(a('s')) || 0] || 0, v: '' };
      }
      else if ((n === 'v' || n === 't') && c) take = !closed;
    },
    off(n) {
      if (n === 'v' || n === 't') take = false;
      else if (n === 'c' && c && row) {
        const v = c.type === 's' ? shared(c.v) : c.type === 'b' ? (c.v === '1' ? 'TRUE' : 'FALSE') : c.type === 'n' ? excelNumber(c.v, c.fmt, codes.get(c.fmt), from1904) : c.v;
        if (c.col >= COLS) more = true;
        else if (hid[c.col]) { if (String(v)) more = true; } // (what is hidden isn't shown, and that is said)
        else if (c.col >= 0) { while (row.length < c.col) row.push(''); row[c.col] = cut(String(v)); }
        c = null;
      } else if (n === 'row' && row) {
        if (row.some((x) => x)) { if (gone) more = true; else rows.push(row.filter((_, i) => !hid[i])); }
        row = null;
        if (rows.length >= ROWS) { more = true; return false; }
      }
    },
    text(s) { if (take && c && c.v.length < 4000) c.v += s.slice(0, 4000); },
  });
  return table(rows, more, count > 1, rtl, sheet.name);
}
// more: something of this sheet isn't shown; others: there are other sheets. One with nothing to show but something hidden says so.
function table(rows, more, others, rtl, name) {
  if (!rows.length) return more ? { kind: 'table', name, rtl: !!rtl, rows, more } : null;
  // Empty columns on the left say nothing in a preview.
  const first = Math.min(...rows.map((r) => r.findIndex((x) => x)).filter((i) => i >= 0));
  const wide = Math.max(...rows.map((r) => r.length)) - first;
  const out = rows.map((r) => Array.from({ length: wide }, (_, i) => r[i + first] || ''));
  return { kind: 'table', name, rtl: rtl || rightToLeft(out.flat().join(' ')), rows: out, more: more || others };
}

async function slideView(R, parts, main) {
  const rs = await rels(R, parts, main);
  const ids = [];
  walk(xmlText(await zipPart(R, parts, main)), { on(n, a) { if (n === 'sldId') ids.push(a(':id')); } });
  const first = ids.map((id) => rs.get(id)).find((r) => r && r.type === 'slide');
  if (!first) return { pages: ids.length || undefined, view: null };
  let title = '';
  const paras = [];
  let shape = null;
  let p = null;
  let on = false;
  let skip = 0;
  const all = await zipPart(R, parts, first.target);
  let more = ids.length > 1 || partly(all);
  walk(xmlText(all), {
    on(n, a, closed) {
      if (n === 'Fallback' && !closed) skip++;
      if (skip) return;
      if (n === 'sp' && !closed) shape = { title: false, drop: false };
      else if (n === 'ph' && shape) {
        shape.title = /title/i.test(a('type') || '');
        shape.drop = /^(sldNum|dt|ftr)$/.test(a('type') || '');
      } else if (n === 'p' && !closed) p = '';
      else if (n === 't') on = !closed;
      else if (n === 'br' && p !== null) p += '\n';
    },
    off(n) {
      if (n === 'Fallback') { skip = Math.max(0, skip - 1); return; }
      if (skip) return;
      if (n === 't') on = false;
      else if (n === 'sp') shape = null;
      else if (n === 'p' && p !== null) {
        const t = tidy(p);
        p = null;
        if (!t.trim() || (shape && shape.drop)) return;
        if (shape && shape.title) title += (title ? ' ' : '') + t;
        else if (paras.length < 30) paras.push({ t, ...(rightToLeft(t) && { rtl: true }) });
        else more = true;
      }
    },
    text(s) { if (on && p !== null && p.length < 5000) p += s; },
  });
  return { pages: ids.length, view: title || paras.length ? { kind: 'slide', title, rtl: rightToLeft(title || paras[0].t), paras, more } : null };
}

function odfView(xml, format) {
  if (format === 'ods') {
    const rows = [];
    let more = false;
    let name = '';
    let tables = 0;
    let row = null;
    let cell = null;
    let rep = 1;
    let rowRep = 1;
    const hid = []; // the columns that are collapsed or filtered away
    let cols = 0; // columns told of so far
    let gone = false; // the row is collapsed or filtered away
    let at = 0; // the column the next cell is in
    let note = 0; // a cell's comment: not its words
    const away = (a) => /^(collapse|filter)$/.test(a('visibility') || '');
    // A cell's words, in each column it stands for that is shown.
    const put = (t) => {
      for (let i = 0; i < rep; i++, at++) {
        if (at >= COLS || hid[at]) { if (t) more = true; } else row.push(t.length > CELL ? `${t.slice(0, CELL - 1)}…` : t);
      }
    };
    walk(xml, {
      on(n, a, closed) {
        if (n === 'annotation' && !closed) note++;
        if (note) return;
        if (n === 'table') { if (++tables > 1) return false; name = a('name') || ''; } else if (n === 'table-column') {
          const many = Number(a('number-columns-repeated')) || 1;
          if (away(a)) for (let i = cols; i < Math.min(COLS, cols + many); i++) hid[i] = true;
          cols += many;
        } else if (n === 'table-row') { row = []; at = 0; gone = away(a); rowRep = Number(a('number-rows-repeated')) || 1; if (closed) row = null; } else if ((n === 'table-cell' || n === 'covered-table-cell') && row) {
          rep = Math.min(Number(a('number-columns-repeated')) || 1, COLS + 1); // (one more than is shown, so that it is said)
          cell = '';
          if (closed) { put(''); cell = null; }
        }
      },
      off(n) {
        if (n === 'annotation') { note = Math.max(0, note - 1); return; }
        if (note) return;
        if ((n === 'table-cell' || n === 'covered-table-cell') && cell !== null && row) {
          const t = tidy(cell);
          if (t.length > CELL) more = true;
          put(t);
          cell = null;
        } else if (n === 'p' && cell) cell += '\n';
        else if (n === 'table-row' && row) {
          if (row.some((x) => x)) { if (gone) more = true; else for (let i = 0; i < Math.min(rowRep, ROWS) && rows.length < ROWS; i++) rows.push(row); }
          row = null;
          if (rows.length >= ROWS) { more = true; return false; }
        }
      },
      text(s) { if (!note && cell !== null && cell.length < 4000 && s.trim()) cell += s; },
    });
    return { view: table(rows, more, tables > 1, false, name) };
  }
  const paras = [];
  let more = false;
  let p = null;
  let skip = 0;
  let pages = 0;
  let body = false;
  walk(xml, {
    on(n, a, closed) {
      if (n === 'body') body = true;
      if (!body) return;
      if ((n === 'tracked-changes' || n === 'notes' || n === 'annotation') && !closed) skip++;
      if (n === 'page') pages++;
      if (skip || (format === 'odp' && pages > 1)) return;
      if (n === 'p' || n === 'h') { p = { t: '' }; if (n === 'h') p.h = Math.min(3, Number(a('outline-level')) || 1); if (closed) { paras.push({ t: '' }); p = null; } } else if (p && n === 's') p.t += ' '.repeat(Math.min(Number(a('c')) || 1, 8));
      else if (p && n === 'tab') p.t += '\t';
      else if (p && n === 'line-break') p.t += '\n';
    },
    off(n) {
      if (n === 'tracked-changes' || n === 'notes' || n === 'annotation') { skip = Math.max(0, skip - 1); return; }
      if ((n === 'p' || n === 'h') && p) {
        if (paras.length >= PARAS) { more = true; if (format === 'odt') return false; } else paras.push(finish(p, 0));
        p = null;
      }
    },
    text(s) { if (p && !skip && p.t.length < 20000) p.t += s.replace(/\s+/g, ' '); },
  });
  if (format === 'odt') return { view: textView(paras, more) };
  const said = paras.filter((x) => x.t.trim());
  return { pages: pages || undefined, view: said.length ? { kind: 'slide', title: said[0].t, rtl: rightToLeft(said[0].t), paras: said.slice(1, 31), more: more || pages > 1 || said.length > 31 } : null };
}

// The picture of the first page some programs leave in the file. Only a picture a page can show, by what it is.
function picture(b) {
  if (!b || b.length < 100) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { type: 'image/jpeg', data: b };
  if (b.readUInt32BE(0) === 0x89504e47) return { type: 'image/png', data: b };
  return null; // (Office for Windows mostly leaves a WMF or EMF, which nothing here can draw)
}
async function said(R, parts, name) {
  const out = {};
  let at = '';
  walk(xmlText(await zipPart(R, parts, name)), {
    on(n, a, closed) {
      at = closed ? '' : n;
      if (n === 'document-statistic' && Number(a('page-count')) > 0) out.pages = Number(a('page-count'));
    },
    off() { at = ''; },
    text(s) {
      if ((at === 'created' || at === 'creation-date') && !out.made) out.made = when(/Z|[+-]\d\d:\d\d$/.test(s.trim()) ? s.trim() : `${s.trim()}Z`);
      else if (at === 'title' && s.trim()) out.title = tidy(s).trim().slice(0, 300);
      else if ((at === 'Pages' || at === 'Slides') && Number(s) > 0 && Number(s) < 100000) out[at] = Number(s);
    },
  });
  return out;
}

async function look(file, format) {
  const R = await open(file);
  const out = {};
  try {
    if (['doc', 'xls', 'ppt'].includes(format)) {
      const box = await cfb(R);
      if (box) Object.assign(out, await summary(box));
      if (format !== 'doc') delete out.pages;
    } else if (['docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp'].includes(format)) {
      const head = await R.at(0, 8);
      const parts = head.toString('latin1', 0, 2) === 'PK' ? await zipParts(R) : null;
      if (!parts) return head.toString('hex') === 'd0cf11e0a1b11ae1' ? { locked: true } : { damaged: true };
      if (format[0] === 'o') {
        const info = await said(R, parts, 'meta.xml');
        if (info.made) out.made = info.made;
        if (info.title) out.title = info.title;
        if (format === 'odt' && info.pages) out.pages = info.pages;
        if (/encryption-data/.test(xmlText(await zipPart(R, parts, 'META-INF/manifest.xml')))) return { ...out, locked: true };
        const thumb = picture(await zipPart(R, parts, 'Thumbnails/thumbnail.png', THUMB));
        if (thumb) out.thumb = thumb;
        const all = await zipPart(R, parts, 'content.xml');
        const v = odfView(xmlText(all), format);
        if (v.pages) out.pages = v.pages;
        if (v.view) out.view = partly(all) ? { ...v.view, more: true } : v.view;
      } else {
        const o = await ooxml(R, parts);
        if (!o) return out;
        const top = await rels(R, parts, '');
        const core = ofType(top, 'core-properties');
        const app = ofType(top, 'extended-properties');
        const info = { ...(core ? await said(R, parts, core.target) : {}) };
        const more = app ? await said(R, parts, app.target) : {};
        if (info.made) out.made = info.made;
        if (info.title) out.title = info.title;
        if (format === 'docx' && more.Pages) out.pages = more.Pages;
        const th = ofType(top, 'thumbnail');
        const thumb = th ? picture(await zipPart(R, parts, th.target, THUMB)) : null;
        if (thumb) out.thumb = thumb;
        let view = null;
        if (format === 'docx') {
          const all = await zipPart(R, parts, o.main);
          const styles = ofType(await rels(R, parts, o.main), 'styles');
          view = wordView(xmlText(all), styles && xmlText(await zipPart(R, parts, styles.target)));
          if (view && partly(all)) view.more = true;
        } else if (format === 'xlsx') view = o.binary ? null : await excelView(R, parts, o.main);
        else {
          const s = await slideView(R, parts, o.main);
          view = s.view;
          if (s.pages) out.pages = s.pages;
        }
        if (view) out.view = view;
      }
    }
    return out;
  } finally {
    await R.close();
  }
}

// ─── plain text ───
function decode(b, cut) {
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return { text: new TextDecoder('utf-8').decode(b), encoding: 'utf-8' };
  const wide = b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : utf16(b);
  if (wide) return { text: new TextDecoder(wide).decode(b.subarray(0, b.length & ~1)), encoding: wide };
  // A file cut off at our limit may end inside a letter: that end is not a fault.
  for (let n = 0; n <= (cut ? 3 : 0); n++) {
    try {
      return { text: new TextDecoder('utf-8', { fatal: true }).decode(b.subarray(0, b.length - n)), encoding: 'utf-8' };
    } catch { /* not UTF-8, or cut off: next */ }
  }
  // An old Windows file. An Arabic word has no plain letter in it; a French or German one nearly always does.
  let high = 0;
  let alone = 0;
  let inWord = 0;
  let mixed = false;
  for (let i = 0; i <= b.length; i++) {
    const c = i < b.length ? b[i] : 32;
    if (c >= 0xc0) inWord++;
    else if ((c | 32) >= 97 && (c | 32) <= 122) mixed = true;
    else if (c < 0x80) {
      high += inWord;
      if (!mixed && inWord > 1) alone += inWord;
      inWord = 0;
      mixed = false;
    }
  }
  const encoding = high && alone > high * 0.6 ? 'windows-1256' : 'windows-1252';
  return { text: new TextDecoder(encoding).decode(b), encoding };
}
async function readText(file, max = TEXT) {
  const R = await open(file);
  try {
    const more = R.size > max;
    const { text, encoding } = decode(await R.at(0, max), more);
    const t = text.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000e-\u001f]/g, '');
    return { text: t, rtl: rightToLeft(t), more, encoding };
  } finally {
    await R.close();
  }
}

module.exports = { pdfDate, identify, look, readText, endingFits, ENDINGS, FAMILY, TEXT_NAMES, inside: { open, zipParts, zipPart, xmlText, walk, ooxml, rightToLeft } }; // inside: for lib/office-view.cjs
