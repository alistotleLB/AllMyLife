'use strict';
// A backup past a plain zip's limits (4 GB and 65,535 files): a made-up timeline of 5.3 GB in
// 70,000 photos and 3 videos is saved by `AllMyLife.exe --backup-to` (the uninstaller's way) and
// by Back up now (GET /api/backup.zip), both as ZIP64, and the two list the same files. It is then
// restored the desktop's way (the server reads the file where it is) into an empty folder, and every
// file must come back byte for byte; the page's own reader (readZip in app.js, the browser
// version's way) must find every file in it too. The server's memory stays low throughout. Older
// backups still restore: a plain LifeLine zip (lifeline.json inside) and a bare .json timeline.
// Needs about 17 GB free in the temp folder; everything made here is removed at the end.
// Run alone with: npm test -- --only bigbackup

const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const zlib = require('zlib');

const ROOT = path.join(__dirname, '..');
const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
const GiB = 1024 ** 3;
const PHOTO_PAIRS = 35000; // a photo and its thumbnail each: 70,000 files
const VIDEOS = 3;
const VIDEO_SIZE = Math.round(1.77 * GiB); // under the 2 GB a video may be; 3 of them pass 5 GB
const CHUNK = 8 * 1024 * 1024;

function request(port, method, url, body) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: url, headers: { Host: `localhost:${port}` } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, buf: Buffer.concat(chunks), body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}
// A response streamed into a file (a backup is far too big to hold).
function download(port, url, file) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: url, headers: { Host: `localhost:${port}` } }, (res) => {
      const out = fs.createWriteStream(file);
      res.pipe(out);
      out.on('finish', () => resolve(res.statusCode));
      out.on('error', reject);
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end();
  });
}

// The made-up photos: small, each different. The videos: 8 MB pieces that each carry their own
// number, so a piece in the wrong place can't pass for the right one.
const photoBytes = (name, i) => {
  const b = Buffer.alloc(300 + ((i * 7919) % 1700));
  const tag = Buffer.from(`${name}:${i}:`);
  for (let p = 0; p < b.length; p += tag.length) tag.copy(b, p);
  return b;
};
function writeVideo(file, v) {
  const piece = crypto.randomBytes(CHUNK);
  const fd = fs.openSync(file, 'w');
  try {
    for (let at = 0, n = 0; at < VIDEO_SIZE; at += CHUNK, n++) {
      piece.writeUInt32LE(v, 0);
      piece.writeUInt32LE(n, 4);
      fs.writeSync(fd, piece, 0, Math.min(CHUNK, VIDEO_SIZE - at));
    }
  } finally {
    fs.closeSync(fd);
  }
}

// A .zip's table of contents, read from disk in pieces: plain or ZIP64.
function zipIndex(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const read = (at, len) => {
      const b = Buffer.alloc(len);
      fs.readSync(fd, b, 0, len, at);
      return b;
    };
    const tail = read(size - 22, 22);
    expect(tail.readUInt32LE(0) === 0x06054b50, `${path.basename(file)}: no end record where it should be`);
    const loc = read(size - 42, 20);
    const zip64 = loc.readUInt32LE(0) === 0x07064b50;
    let count = tail.readUInt16LE(10);
    let cdSize = tail.readUInt32LE(12);
    let cdOff = tail.readUInt32LE(16);
    if (zip64) {
      const rec = read(Number(loc.readBigUInt64LE(8)), 56);
      expect(rec.readUInt32LE(0) === 0x06064b50, 'the ZIP64 end record is not where its locator says');
      count = Number(rec.readBigUInt64LE(32));
      cdSize = Number(rec.readBigUInt64LE(40));
      cdOff = Number(rec.readBigUInt64LE(48));
    }
    const cd = read(cdOff, cdSize);
    const out = [];
    let p = 0;
    for (let i = 0; i < count; i++) {
      expect(cd.readUInt32LE(p) === 0x02014b50, 'a damaged table of contents');
      const n = cd.readUInt16LE(p + 28);
      const x = cd.readUInt16LE(p + 30);
      const e = { name: cd.toString('utf8', p + 46, p + 46 + n), crc: cd.readUInt32LE(p + 16), csize: cd.readUInt32LE(p + 20), usize: cd.readUInt32LE(p + 24), at: cd.readUInt32LE(p + 42) };
      for (let q = p + 46 + n; q < p + 46 + n + x; q += 4 + cd.readUInt16LE(q + 2)) {
        if (cd.readUInt16LE(q) !== 1) continue;
        let r = q + 4;
        for (const k of ['usize', 'csize', 'at']) if (e[k] === 0xffffffff) (e[k] = Number(cd.readBigUInt64LE(r))), (r += 8);
      }
      out.push(e);
      p += 46 + n + x + cd.readUInt16LE(p + 32);
    }
    return { size, zip64, count, entries: out, eocdCount: tail.readUInt16LE(10), eocdOff: tail.readUInt32LE(16) };
  } finally {
    fs.closeSync(fd);
  }
}

// Two files the same, byte for byte, read in pieces.
function sameFile(a, b) {
  const sa = fs.statSync(a).size;
  if (sa !== fs.statSync(b).size) return false;
  if (sa <= CHUNK) return fs.readFileSync(a).equals(fs.readFileSync(b));
  const fa = fs.openSync(a, 'r');
  const fb = fs.openSync(b, 'r');
  const ba = Buffer.alloc(CHUNK);
  const bb = Buffer.alloc(CHUNK);
  try {
    for (let at = 0; at < sa; at += CHUNK) {
      const n = fs.readSync(fa, ba, 0, CHUNK, at);
      fs.readSync(fb, bb, 0, CHUNK, at);
      if (!ba.subarray(0, n).equals(bb.subarray(0, n))) return false;
    }
    return true;
  } finally {
    fs.closeSync(fa);
    fs.closeSync(fb);
  }
}

// A plain zip of stored files (an old LifeLine backup looked like this).
function plainZip(files) {
  const parts = [];
  const central = [];
  let at = 0;
  for (const [name, data] of files) {
    const n = Buffer.from(name);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0);
    h.writeUInt16LE(20, 4);
    h.writeUInt32LE(zlib.crc32(data), 14);
    h.writeUInt32LE(data.length, 18);
    h.writeUInt32LE(data.length, 22);
    h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(20, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt32LE(zlib.crc32(data), 16);
    c.writeUInt32LE(data.length, 20);
    c.writeUInt32LE(data.length, 24);
    c.writeUInt16LE(n.length, 28);
    c.writeUInt32LE(at, 42);
    central.push(c, n);
    parts.push(h, n, data);
    at += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, cd, end]);
}

// The server, started in a child process with its own data folder. It offers the given files as
// the desktop's Open window would (offerFile), and says how much memory it has used at most.
function startServer(dataDir, port, offer = []) {
  const script = `
    const s = require(${JSON.stringify(path.join(ROOT, 'server.js'))});
    let max = 0;
    setInterval(() => (max = Math.max(max, process.memoryUsage().rss)), 100);
    process.stdin.on('data', (d) => String(d).includes('rss') && console.log('RSS ' + Math.max(max, process.memoryUsage().rss)));
    s.start(${port}, 1).then(() => console.log('READY ' + JSON.stringify(${JSON.stringify(offer)}.map((f) => s.offerFile(f)))));`;
  const child = spawn(process.execPath, ['-e', script], { env: { ...process.env, ALLMYLIFE_DATA_DIR: dataDir }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  let out = '';
  const ready = new Promise((resolve, reject) => {
    child.stdout.on('data', (d) => {
      out += String(d);
      const m = /READY (.*)\n/.exec(out);
      if (m) resolve(JSON.parse(m[1]));
    });
    child.on('exit', () => reject(new Error(`the server stopped: ${out}`)));
    setTimeout(() => reject(new Error('the server did not start')), 15000);
  });
  const rss = () =>
    new Promise((resolve) => {
      const from = out.length;
      const look = setInterval(() => {
        const m = /RSS (\d+)/.exec(out.slice(from));
        if (m) clearInterval(look), resolve(Number(m[1]));
      }, 20);
      child.stdin.write('rss\n');
    });
  return { child, ready, rss };
}

// The desktop's restore: the timeline, then the photos and videos as one line of JSON per step.
async function restore(port, token) {
  const t = await request(port, 'GET', `/api/restore/${token}/timeline`);
  expect(t.status === 200, `the restore's timeline answered ${t.status}: ${t.body.slice(0, 200)}`);
  const info = JSON.parse(t.body);
  const m = await request(port, 'POST', `/api/restore/${token}/media`);
  expect(m.status === 200, `putting the photos back answered ${m.status}: ${m.body.slice(0, 200)}`);
  const lines = m.body.trim().split('\n').map((l) => JSON.parse(l));
  return { info, lines, last: lines[lines.length - 1] };
}

// A piece of a file on disk that acts as a Blob for readZip. (Node's own fs.openAsBlob gets the size
// of a file past 4 GB wrong: 5 GiB reads as 1 GiB. A browser's File does not.)
class FileRange {
  constructor(file, start, end) {
    Object.assign(this, { file, start, end });
  }
  get size() {
    return this.end - this.start;
  }
  slice(a = 0, b = this.size) {
    const at = (v) => Math.max(0, Math.min(this.size, v < 0 ? this.size + v : v));
    return new FileRange(this.file, this.start + at(a), this.start + Math.max(at(a), at(b)));
  }
  async arrayBuffer() {
    const b = Buffer.alloc(this.size);
    const fd = fs.openSync(this.file, 'r');
    try {
      fs.readSync(fd, b, 0, b.length, this.start);
    } finally {
      fs.closeSync(fd);
    }
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
  }
  async text() {
    return Buffer.from(await this.arrayBuffer()).toString('utf8');
  }
  stream() {
    if (!this.size) return new Blob([]).stream();
    return require('stream').Readable.toWeb(fs.createReadStream(this.file, { start: this.start, end: this.end - 1, highWaterMark: CHUNK }));
  }
}

// The page's own zip reader (app.js), run here on the backup file as a Blob read from disk.
async function pageReadZip() {
  const src = fs.readFileSync(path.join(ROOT, 'public', 'app.js'), 'utf8');
  const start = src.indexOf('  async function readZip(file) {');
  const close = /\r?\n  \}\r?\n/g;
  close.lastIndex = start;
  const m = start >= 0 && close.exec(src);
  expect(m, 'readZip was not found in app.js');
  // eslint-disable-next-line no-new-func
  return new Function(`${src.slice(start, m.index + m[0].length)}\nreturn readZip;`)();
}

async function check() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-test-bigbackup-'));
  const servers = [];
  const took = {};
  let t = Date.now();
  const lap = (k) => ((took[k] = Math.round((Date.now() - t) / 1000)), (t = Date.now()));
  try {
    // ---- the made-up timeline: 700 memories with 50 photos each, and 3 videos ----
    const data = path.join(root, 'life', 'data');
    const photos = path.join(data, 'photos');
    fs.mkdirSync(photos, { recursive: true });
    const events = [];
    // The videos' names come first in the zip, so the photos after them start past 4 GB in it.
    const videoNames = Array.from({ length: VIDEOS }, (_, v) => `aavideo${v}.mp4`);
    events.push({ id: 'vids', layerId: 'l_life', title: 'Videos', start: '2020-01-01', end: '', photos: [], videos: videoNames.map((file, v) => ({ id: `v${v}`, file })), links: [], notes: '' });
    for (let e = 0; e < PHOTO_PAIRS / 50; e++) {
      const list = [];
      for (let k = 0; k < 50; k++) {
        const i = e * 50 + k;
        const id = `p${String(i).padStart(6, '0')}`;
        list.push({ id, file: `${id}.jpg`, thumb: `${id}.thumb.jpg`, w: 4, h: 3 });
      }
      events.push({ id: `e${e}`, layerId: 'l_life', title: `Memory ${e}`, start: `${2000 + (e % 25)}-01-01`, end: '', photos: list, links: [], notes: '' });
    }
    const timeline = JSON.stringify({ version: 1, layers: [{ id: 'l_life', name: 'Life' }], events });
    fs.writeFileSync(path.join(data, 'allmylife.json'), timeline);
    for (let i = 0; i < PHOTO_PAIRS; i++) {
      const id = `p${String(i).padStart(6, '0')}`;
      fs.writeFileSync(path.join(photos, `${id}.jpg`), photoBytes(`${id}.jpg`, i));
      fs.writeFileSync(path.join(photos, `${id}.thumb.jpg`), photoBytes(`${id}.thumb.jpg`, i).subarray(0, 200));
    }
    videoNames.forEach((n, v) => writeVideo(path.join(photos, n), v));
    const files = fs.readdirSync(photos).sort();
    const total = files.reduce((n, f) => n + fs.statSync(path.join(photos, f)).size, 0);
    lap('make');
    expect(files.length === PHOTO_PAIRS * 2 + VIDEOS && total > 5 * GiB, `made ${files.length} files, ${(total / GiB).toFixed(2)} GiB`);

    // ---- the uninstaller's way: AllMyLife.exe --backup-to ----
    const exeZip = path.join(root, 'From the exe.zip');
    const electronExe = require('electron');
    const code = await new Promise((resolve) => {
      const child = spawn(electronExe, [ROOT, '--backup-to', exeZip], { env: { ...process.env, ALLMYLIFE_TEST_QUIET: '1', ALLMYLIFE_DATA_DIR: data }, stdio: 'ignore', windowsHide: true });
      const t = setTimeout(() => (child.kill(), resolve('timed out')), 5 * 60e3);
      child.on('exit', (c) => (clearTimeout(t), resolve(c)));
    });
    expect(code === 0, `--backup-to ended with ${code} instead of 0 for a ${(total / GiB).toFixed(1)} GB timeline`);
    expect(fs.existsSync(exeZip) && !fs.existsSync(`${exeZip}.part`), '--backup-to did not leave a finished .zip');
    lap('exe');
    const z = zipIndex(exeZip);
    expect(z.zip64 && z.count === files.length + 2 && z.eocdCount === 0xffff && z.eocdOff === 0xffffffff, `the backup is not a ZIP64 file of ${files.length + 2} entries: ${JSON.stringify({ zip64: z.zip64, count: z.count, eocdCount: z.eocdCount })}`);
    const late = z.entries.find((e) => e.name === 'photos/p000000.jpg');
    expect(late && late.at > 4 * GiB, 'the first photo does not start past 4 GB in the backup, so ZIP64 places were not tried');
    expect(z.entries.filter((e) => e.name.startsWith('photos/')).map((e) => e.name.slice(7)).join('|') === files.join('|'), 'the backup does not hold exactly the timeline’s photos and videos');

    // ---- Back up now: the same file through GET /api/backup.zip, with the server's memory ----
    const port = 4851;
    const own = startServer(data, port);
    servers.push(own.child);
    await own.ready;
    const chk = JSON.parse((await request(port, 'GET', '/api/backup.zip?check=1')).body);
    expect(chk.ok === true && chk.photos === PHOTO_PAIRS && chk.videos === VIDEOS && chk.bytes > 5 * GiB, `Back up now's check: ${JSON.stringify(chk)}`);
    const menuZip = path.join(root, 'From the menu.zip');
    expect((await download(port, '/api/backup.zip', menuZip)) === 200, 'Back up now did not answer 200');
    const listing = (x) => x.entries.map((e) => `${e.name} ${e.crc} ${e.usize}`).join('\n');
    const zm = zipIndex(menuZip);
    expect(listing(zm) === listing(z), 'Back up now and --backup-to saved different files');
    const backupRss = await own.rss();
    expect(backupRss < 400 * 1024 ** 2, `the server used ${Math.round(backupRss / 1024 ** 2)} MB making a 5 GB backup`);
    own.child.kill();
    fs.rmSync(menuZip, { force: true });
    lap('menu');

    // ---- the desktop's Restore from backup… into an empty folder: every file, byte for byte ----
    const lifelineZip = path.join(root, 'LifeLine backup 2026-11-01.zip');
    const oldTimeline = JSON.stringify({ version: 1, layers: [{ id: 'l_old', name: 'Old' }], events: [{ id: 'o1', layerId: 'l_old', title: 'From LifeLine', start: '2010-05-05', end: '', photos: [{ id: 'q1', file: 'old111.jpg', thumb: 'old111.thumb.jpg' }], links: [], notes: '' }] });
    fs.writeFileSync(lifelineZip, plainZip([['lifeline.json', Buffer.from(oldTimeline)], ['photos/old111.jpg', Buffer.from('old photo')], ['photos/old111.thumb.jpg', Buffer.from('old thumb')]]));
    const bareJson = path.join(root, 'timeline.json');
    fs.writeFileSync(bareJson, oldTimeline);
    const back = path.join(root, 'restored', 'data');
    fs.mkdirSync(back, { recursive: true });
    const rport = 4852;
    const rs = startServer(back, rport, [exeZip, lifelineZip, bareJson, path.join(root, 'From the menu.zip')]);
    servers.push(rs.child);
    const [tBig, tOld, tJson, tGone] = await rs.ready;
    const big = await restore(rport, tBig);
    expect(big.info.photos === PHOTO_PAIRS && big.info.videos === VIDEOS && big.info.files === files.length, `the restore counted ${JSON.stringify({ photos: big.info.photos, videos: big.info.videos, files: big.info.files })}`);
    expect(JSON.stringify(big.info.timeline) === timeline, 'the restored timeline is not the one backed up');
    expect(big.last.end && big.last.failed === 0 && big.last.done === files.length && big.lines.length > 2, `putting the photos back ended with ${JSON.stringify(big.last)} after ${big.lines.length} lines`);
    const restoreRss = await rs.rss();
    expect(restoreRss < 400 * 1024 ** 2, `the server used ${Math.round(restoreRss / 1024 ** 2)} MB restoring a 5 GB backup`);
    lap('restore');
    const got = fs.readdirSync(path.join(back, 'photos')).sort();
    expect(got.join('|') === files.join('|'), `restored ${got.length} files instead of ${files.length}`);
    for (const f of files) expect(sameFile(path.join(photos, f), path.join(back, 'photos', f)), `${f} did not come back byte for byte`);
    // Again: everything is already there, so nothing is written and nothing fails.
    const again = startServer(back, 4853, [exeZip]);
    servers.push(again.child);
    const [tAgain] = await again.ready;
    const a2 = await restore(4853, tAgain);
    expect(a2.last.end && a2.last.failed === 0, `restoring the same backup again: ${JSON.stringify(a2.last)}`);
    again.child.kill();
    // A plain LifeLine zip and a bare timeline still restore; a token works for one restore only.
    const old = await restore(rport, tOld);
    expect(old.info.timeline.events[0].title === 'From LifeLine' && old.info.photos === 1 && old.last.end && old.last.failed === 0, `a LifeLine backup: ${JSON.stringify({ info: old.info.photos, last: old.last })}`);
    expect(fs.readFileSync(path.join(back, 'photos', 'old111.jpg'), 'utf8') === 'old photo', 'a LifeLine backup’s photo did not come back');
    const js = await restore(rport, tJson);
    expect(js.info.timeline.events[0].id === 'o1' && js.info.files === 0 && js.last.end, `a bare .json timeline: ${JSON.stringify(js.last)}`);
    expect((await request(rport, 'POST', `/api/restore/${tOld}/media`)).status === 404, 'a restore token worked twice');
    const gone = await request(rport, 'GET', `/api/restore/${tGone}/timeline`);
    expect(gone.status === 422 && /couldn’t read it/.test(gone.body), `a backup file that is gone: ${gone.status} ${gone.body}`);
    rs.child.kill();
    lap('compare');

    // ---- the browser version's reader (readZip in app.js) on the same file ----
    const readZip = await pageReadZip();
    const zip = await readZip(new FileRange(exeZip, 0, fs.statSync(exeZip).size));
    expect(zip.entries.length === files.length + 2, `the page's reader found ${zip.entries.length} entries`);
    const je = zip.entries.find((e) => e.name === 'allmylife.json');
    expect(je && (await new Response((await zip.blobOf(je)).stream()).text()) === timeline, 'the page’s reader did not read the timeline back');
    const byName = new Map(zip.entries.map((e) => [e.name, e]));
    const hash = async (b) => {
      const h = crypto.createHash('sha256');
      for await (const c of b.stream()) h.update(c);
      return h.digest('hex');
    };
    const fileHash = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
    for (const n of videoNames) {
      const b = await zip.blobOf(byName.get(`photos/${n}`));
      const h = crypto.createHash('sha256');
      for await (const c of fs.createReadStream(path.join(photos, n), { highWaterMark: CHUNK })) h.update(c);
      expect(b.size === VIDEO_SIZE && (await hash(b)) === h.digest('hex'), `the page's reader did not read ${n} back`);
    }
    for (let i = 0; i < files.length; i += 997) {
      const f = files[i];
      expect((await hash(await zip.blobOf(byName.get(`photos/${f}`)))) === fileHash(path.join(photos, f)), `the page's reader did not read ${f} back`);
    }
    lap('page');
    const r = { gb: +(total / GiB).toFixed(2), files: files.length, seconds: took, backupMB: Math.round(backupRss / 1024 ** 2), restoreMB: Math.round(restoreRss / 1024 ** 2) };
    console.log(`    bigbackup: ${JSON.stringify(r)}`);
    return r;
  } finally {
    for (const c of servers) c.kill();
    await new Promise((r) => setTimeout(r, 300));
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
}

module.exports = { check };
if (require.main === module) check().then(() => console.log('ok'), (err) => (console.error(err), process.exit(1)));
