#!/usr/bin/env node
/*
 * Videos on the server, and the read-only import source used while building the Facebook import.
 *
 *   node tests/server-media.cjs
 *
 * Starts its own servers on free ports with temp folders (made-up files only) and removes them.
 * Exports check(), which resolves, or throws an Error with a plain-English message.
 */
'use strict';
const { spawn, fork } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { once } = require('events');

const ROOT = path.join(__dirname, '..');
const SERVER = path.join(ROOT, 'server.js');
const MB = 1024 * 1024;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function expect(cond, msg) {
  if (!cond) throw new Error(msg);
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
  });
}

// One request. `chunked` sends the body without a Content-Length; `end: false` sends only the headers.
function request(port, method, url, { body, headers = {}, chunked, end = true } = {}) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const req = http.request({ host: '127.0.0.1', port, method, path: url, headers: { Host: `localhost:${port}`, ...headers } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        settled = true;
        resolve({ status: res.statusCode, headers: res.headers, buf: Buffer.concat(chunks) });
        if (!end) req.destroy();
      });
    });
    req.on('error', (err) => !settled && reject(err));
    if (chunked) {
      req.write(chunked);
      req.end();
    } else if (!end) req.flushHeaders();
    else req.end(body);
  });
}
const json = (r) => JSON.parse(r.buf.toString('utf8'));

// A made-up MP4 (its first bytes say "ftyp") or WebM (the EBML mark), with random filler.
function fakeMp4(size) {
  const b = crypto.randomBytes(size);
  b.write('ftyp', 4, 'latin1');
  return b;
}
function fakeWebm(size) {
  const b = crypto.randomBytes(size);
  b.writeUInt32BE(0x1a45dfa3, 0);
  return b;
}
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

function serverEnv(port, dataDir, importDir) {
  const env = { ...process.env, ALLMYLIFE_PORT: String(port), ALLMYLIFE_DATA_DIR: dataDir };
  delete env.ALLMYLIFE_IMPORT_DIR;
  if (importDir) env.ALLMYLIFE_IMPORT_DIR = importDir;
  return env;
}
function stopped(child) {
  return new Promise((r) => (child.exitCode !== null || child.signalCode !== null ? r() : child.once('exit', r)));
}

// `node server.js`, the browser version (the only way the import source can be on).
async function startScript(dataDir, importDir) {
  const port = await freePort();
  const child = spawn(process.execPath, [SERVER], { env: serverEnv(port, dataDir, importDir), stdio: 'pipe', windowsHide: true });
  await new Promise((resolve, reject) => {
    child.stdout.on('data', (d) => String(d).includes('AllMyLife is running') && resolve());
    child.on('exit', () => reject(new Error('the server stopped while starting')));
    setTimeout(() => reject(new Error('the server did not start')), 8000);
  });
  return { port, child };
}

// server.js loaded as a module, the way the desktop app loads it, in a child process that can
// report its memory (after a garbage collection) and how long whenIdle() takes.
async function startModule(dir, dataDir, importDir) {
  const script = path.join(dir, 'as-module.cjs');
  fs.writeFileSync(
    script,
    `const srv = require(${JSON.stringify(SERVER)});
srv.start(Number(process.env.ALLMYLIFE_PORT)).then((port) => process.send({ ready: port }));
process.on('message', async (m) => {
  if (m.cmd === 'mem') {
    global.gc();
    global.gc();
    const u = process.memoryUsage();
    process.send({ id: m.id, value: u.heapUsed + u.external });
  } else if (m.cmd === 'idle') {
    const t = Date.now();
    await srv.whenIdle(5000);
    process.send({ id: m.id, value: Date.now() - t });
  }
});
`,
  );
  const child = fork(script, [], {
    env: serverEnv(await freePort(), dataDir, importDir),
    execArgv: ['--expose-gc'],
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    windowsHide: true,
  });
  const port = await new Promise((resolve, reject) => {
    child.on('message', (m) => m.ready && resolve(m.ready));
    child.on('exit', () => reject(new Error('the server (as a module) stopped while starting')));
    setTimeout(() => reject(new Error('the server (as a module) did not start')), 8000);
  });
  let seq = 0;
  const ask = (cmd) =>
    new Promise((resolve) => {
      const id = ++seq;
      const on = (m) => m.id === id && (child.off('message', on), resolve(m.value));
      child.on('message', on);
      child.send({ cmd, id });
    });
  return { port, child, ask };
}

// ---------- 1. Upload ----------
async function uploads(a, photos) {
  const { port } = a;
  const put = (name, body, type = 'video/mp4', extra = {}) =>
    request(port, 'PUT', `/api/videos/${name}`, { body, headers: { 'Content-Type': type, 'Content-Length': body.length, ...extra } });

  const small = fakeMp4(3000);
  let r = await put('abc123.mp4', small);
  expect(r.status === 200, `a small MP4 upload answered ${r.status}: ${r.buf}`);
  const j = json(r);
  expect(j.ok === true && j.file === 'abc123.mp4' && j.size === 3000, `the upload answer was ${r.buf}`);
  expect(sha(fs.readFileSync(path.join(photos, 'abc123.mp4'))) === sha(small), 'the stored MP4 differs from the one sent');
  r = await put('web001.webm', fakeWebm(2000), 'video/webm');
  expect(r.status === 200, `a WebM upload answered ${r.status}`);
  // The same video again is fine; another one under its name is refused, and the first stays.
  expect((await put('abc123.mp4', small)).status === 200, 'uploading the same video twice was refused');
  for (const other of [fakeMp4(3000), fakeMp4(2000)]) expect((await put('abc123.mp4', other)).status === 409, 'another video under a name in use was not refused with 409');
  expect(sha(fs.readFileSync(path.join(photos, 'abc123.mp4'))) === sha(small), 'another video took the place of the one stored under its name');
  // Several at the same moment (two windows importing): one gets the name, and what is stored is that one.
  for (let i = 0; i < 5; i++) {
    const both = [fakeMp4(400000), fakeMp4(400000)];
    const got = await Promise.all([both[0], both[1], both[0], both[1]].map((x) => put('two001.mp4', x)));
    const won = both.findIndex((x) => sha(x) === sha(fs.readFileSync(path.join(photos, 'two001.mp4'))));
    expect(won >= 0 && got.every((x, k) => x.status === (k % 2 === won ? 200 : 409)), `two videos sent at once under one name answered ${got.map((x) => x.status).join()}, and the stored one is ${won}`);
    fs.rmSync(path.join(photos, 'two001.mp4'));
  }

  // Each refusal, in the order the server checks them.
  expect((await put('abc123.mp4', small, 'video/mp4', { Host: 'evil.example' })).status === 403, 'a foreign host could upload a video');
  expect((await request(port, 'GET', '/api/videos/abc123.mp4')).status === 405, 'GET on the upload address was not refused with 405');
  for (const bad of ['Abc123.mp4', 'abc.mp4', 'abc123.mov', 'abc123.thumb.mp4', '..%2Fabc123.mp4']) {
    r = await put(bad, small);
    expect(r.status === 400, `the bad video name ${bad} answered ${r.status}`);
  }
  expect((await put('abc124.mp4', small, 'image/jpeg')).status === 415, 'a video sent as an image type was not refused with 415');
  const notMp4 = crypto.randomBytes(3000);
  notMp4.write('free', 4, 'latin1');
  expect((await put('abc125.mp4', notMp4)).status === 415, 'an .mp4 whose first bytes are not a video was not refused with 415');
  expect((await put('abc126.webm', fakeMp4(3000), 'video/webm')).status === 415, 'an MP4 named .webm was not refused with 415');
  expect((await put('abc127.mp4', fakeMp4(6))).status === 415, 'a 6-byte "video" was not refused with 415');
  r = await request(port, 'PUT', '/api/videos/abc128.mp4', { chunked: small, headers: { 'Content-Type': 'video/mp4' } });
  expect(r.status === 411, `an upload without Content-Length answered ${r.status}`);
  expect((await put('abc129.mp4', Buffer.alloc(0))).status === 400, 'an empty upload was not refused with 400');
  r = await request(port, 'PUT', '/api/videos/abc130.mp4', { end: false, headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(2 * 1024 ** 3 + 1) } });
  expect(r.status === 413, `an upload announced as over 2 GB answered ${r.status} (it must be refused before any byte arrives)`);

  // A body that stops early: the server must keep nothing.
  const short = await new Promise((resolve) => {
    let out = '';
    const s = net.connect(port, '127.0.0.1', () => {
      s.write(`PUT /api/videos/abc131.mp4 HTTP/1.1\r\nHost: localhost:${port}\r\nContent-Type: video/mp4\r\nContent-Length: 1000\r\n\r\n`);
      s.write(fakeMp4(500));
      s.end();
    });
    s.on('data', (d) => (out += d));
    s.on('close', () => resolve(out));
    s.on('error', () => resolve(out));
  });
  expect(/^HTTP\/1\.1 400/.test(short), `a body shorter than announced answered: ${short.split('\r\n')[0] || 'nothing'}`);
  await sleep(200);

  // 12 MB arrives intact, and the server never holds it in memory.
  const big = fakeMp4(12 * MB);
  const before = await a.ask('mem');
  let during = null;
  const res = await new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, method: 'PUT', path: '/api/videos/big001.mp4', headers: { Host: `localhost:${port}`, 'Content-Type': 'video/mp4', 'Content-Length': big.length } },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, buf: Buffer.concat(chunks) }));
      },
    );
    req.on('error', reject);
    (async () => {
      for (let at = 0; at < big.length; at += 256 * 1024) {
        if (during === null && at >= 10 * MB) {
          await sleep(300); // let the server catch up, then look at its memory mid-upload
          during = await a.ask('mem');
        }
        if (!req.write(big.subarray(at, at + 256 * 1024))) await once(req, 'drain');
      }
      req.end();
    })().catch(reject);
  });
  expect(res.status === 200, `the 12 MB upload answered ${res.status}: ${res.buf}`);
  expect(sha(fs.readFileSync(path.join(photos, 'big001.mp4'))) === sha(big), 'the 12 MB video arrived changed');
  const grew = (during - before) / MB;
  expect(grew < 6, `the server's memory grew by ${grew.toFixed(1)} MB during a 12 MB upload (it should stream to disk)`);

  const left = fs.readdirSync(photos);
  expect(!left.some((n) => n.endsWith('.tmp')), `a temp file was left behind: ${left.join(', ')}`);
  expect(left.sort().join(',') === 'abc123.mp4,big001.mp4,web001.webm', `refused uploads left files behind: ${left.join(', ')}`);
  return { small, big };
}

// ---------- 2. Serving ----------
async function serving(a, small) {
  const { port } = a;
  const url = '/photos/abc123.mp4';
  let r = await request(port, 'GET', url);
  expect(r.status === 200 && r.buf.equals(small), `a whole video answered ${r.status} with ${r.buf.length} bytes`);
  expect(r.headers['content-type'] === 'video/mp4' && r.headers['accept-ranges'] === 'bytes' && r.headers['content-length'] === '3000', `a video's headers were ${JSON.stringify(r.headers)}`);
  expect(/immutable/.test(r.headers['cache-control'] || '') && r.headers['x-content-type-options'] === 'nosniff', 'a video lacks the photo caching or nosniff headers');
  const range = async (spec, start, end) => {
    const res = await request(port, 'GET', url, { headers: { Range: spec } });
    expect(res.status === 206, `Range ${spec} answered ${res.status}`);
    expect(res.headers['content-range'] === `bytes ${start}-${end}/3000`, `Range ${spec} gave Content-Range ${res.headers['content-range']}`);
    expect(res.buf.equals(small.subarray(start, end + 1)) && res.headers['content-length'] === String(end - start + 1), `Range ${spec} sent the wrong bytes`);
  };
  await range('bytes=0-99', 0, 99);
  await range('bytes=100-', 100, 2999);
  await range('bytes=-10', 2990, 2999);
  await range('bytes=2990-5000', 2990, 2999);
  for (const bad of ['bytes=3000-', 'bytes=0-1,5-6', 'bytes=5-3', 'items=0-5', 'bytes=-0', 'bytes=-']) {
    r = await request(port, 'GET', url, { headers: { Range: bad } });
    expect(r.status === 416 && r.headers['content-range'] === 'bytes */3000', `Range ${bad} answered ${r.status} ${r.headers['content-range']}`);
  }
  r = await request(port, 'HEAD', url);
  expect(r.status === 200 && r.headers['accept-ranges'] === 'bytes' && r.headers['content-length'] === '3000' && r.buf.length === 0, `HEAD on a video answered ${r.status} ${JSON.stringify(r.headers)}`);
  r = await request(port, 'HEAD', url, { headers: { Range: 'bytes=0-99' } });
  expect(r.status === 206 && r.headers['content-length'] === '100' && r.buf.length === 0, `HEAD with a Range answered ${r.status}`);
  r = await request(port, 'GET', '/photos/web001.webm');
  expect(r.status === 200 && r.headers['content-type'] === 'video/webm', `a WebM answered ${r.status} ${r.headers['content-type']}`);
  expect((await request(port, 'GET', '/photos/nope00.mp4')).status === 404, 'a missing video was not 404');
  expect((await request(port, 'GET', url, { headers: { Host: 'evil.example' } })).status === 403, 'a foreign host could read a video');
  // Photos serve as before.
  const pic = Buffer.from('y'.repeat(50));
  expect((await request(port, 'PUT', '/api/photos/pic001.jpg', { body: pic, headers: { 'Content-Type': 'image/jpeg' } })).status === 200, 'a photo upload failed');
  r = await request(port, 'GET', '/photos/pic001.jpg');
  expect(r.status === 200 && r.buf.equals(pic) && r.headers['content-type'] === 'image/jpeg', `a photo answered ${r.status} ${r.headers['content-type']}`);
  // A photo asked for in a piece (Your photos reads EXIF from the first 128 KB) sends only that piece.
  r = await request(port, 'GET', '/photos/pic001.jpg', { headers: { Range: 'bytes=0-9' } });
  expect(r.status === 206 && r.buf.equals(pic.subarray(0, 10)) && r.headers['content-range'] === 'bytes 0-9/50' && r.headers['content-type'] === 'image/jpeg', `a photo's first 10 bytes answered ${r.status} with ${r.buf.length} bytes`);
  r = await request(port, 'GET', '/photos/pic001.jpg', { headers: { Range: 'bytes=0-131071' } });
  expect(r.status === 206 && r.buf.equals(pic) && r.headers['content-range'] === 'bytes 0-49/50', `a range past a small photo's end answered ${r.status} ${r.headers['content-range']}`);
}

// ---------- 3. A paused video never holds up quitting ----------
async function idle(a) {
  const { port } = a;
  const hold = http.request({ host: '127.0.0.1', port, method: 'GET', path: '/photos/big001.mp4', headers: { Host: `localhost:${port}` } });
  hold.on('error', () => {});
  hold.end();
  const [res] = await once(hold, 'response'); // never read: the player is paused
  try {
    expect(res.statusCode === 200, `the held video answered ${res.statusCode}`);
    await sleep(200);
    const save = await request(port, 'PUT', '/api/data', { body: JSON.stringify({ updatedAt: 'idle', layers: [], events: [] }), headers: { 'Content-Type': 'application/json', 'x-allmylife-force': '1' } });
    expect(save.status === 200, `a save during a paused video answered ${save.status}`);
    const ms = await a.ask('idle');
    expect(ms < 1000, `whenIdle() waited ${ms} ms for a paused video (quitting would be delayed)`);
  } finally {
    hold.destroy();
  }
}

// ---------- 4. The page's rules and /api/where ----------
async function pageAndWhere(a, dataDir) {
  const r = await request(a.port, 'GET', '/');
  const csp = r.headers['content-security-policy'] || '';
  expect(csp.includes("media-src 'self' blob:") && csp.includes("script-src 'self'"), `the page's CSP is: ${csp}`);
  const w = json(await request(a.port, 'GET', '/api/where'));
  expect(w.dataDir === dataDir, `/api/where gave dataDir ${w.dataDir}`);
  expect(w.free === null || (Number.isFinite(w.free) && w.free >= 0), `/api/where gave free = ${w.free}`);
  expect((await request(a.port, 'GET', '/api/where', { headers: { Host: 'evil.example' } })).status === 403, '/api/where answered a foreign host');
}

// ---------- 6. Backups ----------
// Reads a whole zip and checks every entry against its own headers and checksum.
function readZip(buf) {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  expect(eocd >= 0, 'the backup is not a .zip file');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = new Map();
  for (let i = 0; i < count; i++) {
    expect(buf.readUInt32LE(p) === 0x02014b50, 'the backup has a damaged table of contents');
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const csize = buf.readUInt32LE(p + 20);
    const usize = buf.readUInt32LE(p + 24);
    const n = buf.readUInt16LE(p + 28);
    const name = buf.subarray(p + 46, p + 46 + n).toString('utf8');
    const at = buf.readUInt32LE(p + 42);
    expect(buf.readUInt32LE(at) === 0x04034b50, `${name}: no local header where the table says`);
    expect(buf.readUInt32LE(at + 14) === crc && buf.readUInt32LE(at + 18) === csize && buf.readUInt32LE(at + 22) === usize, `${name}: its local header disagrees with the table`);
    const start = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28);
    const raw = buf.subarray(start, start + csize);
    const data = method === 8 ? zlib.inflateRawSync(raw) : raw;
    expect(data.length === usize && zlib.crc32(data) === crc, `${name}: its bytes do not match its size or checksum`);
    out.set(name, { method, data });
    p += 46 + n + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return out;
}

async function backup(a) {
  const { port } = a;
  const put = (kind, name, body, type) => request(port, 'PUT', `/api/${kind}/${name}`, { body, headers: { 'Content-Type': type, 'Content-Length': body.length } });
  const used = fakeMp4(9 * MB); // over 8 MB, so it goes in by the streamed path
  expect((await put('videos', 'used01.mp4', used, 'video/mp4')).status === 200, 'the 9 MB video was not stored');
  expect((await put('videos', 'unused1.mp4', fakeMp4(4000), 'video/mp4')).status === 200, 'a small video was not stored');
  for (const n of ['used01.thumb.jpg', 'keep01.jpg', 'keep01.thumb.jpg', 'gone01.jpg']) {
    expect((await put('photos', n, Buffer.from(`${n} `.repeat(20)), 'image/jpeg')).status === 200, `photo ${n} was not stored`);
  }
  const timeline = {
    updatedAt: 'bk',
    layers: [],
    events: [
      { id: 'e1', photos: [{ id: 'p1', file: 'keep01.jpg', thumb: 'keep01.thumb.jpg' }] },
      { id: 'e2', photos: [], videos: [{ id: 'v1', file: 'used01.mp4', poster: 'used01.thumb.jpg' }] },
    ],
  };
  expect((await request(port, 'PUT', '/api/data', { body: JSON.stringify(timeline), headers: { 'Content-Type': 'application/json', 'x-allmylife-force': '1' } })).status === 200, 'the timeline with a video was not saved');

  const c = json(await request(port, 'GET', '/api/backup.zip?check=1'));
  expect(c.ok === true && c.photos === 1 && c.videos === 1 && c.bytes > 9 * MB, `?check answered ${JSON.stringify(c)}`);
  const r = await request(port, 'GET', '/api/backup.zip');
  expect(r.status === 200 && r.headers['content-type'] === 'application/zip', `the backup answered ${r.status}`);
  const zip = readZip(r.buf);
  const names = [...zip.keys()].join(', ');
  expect(names === 'allmylife.json, README.txt, library.db, photos/keep01.jpg, photos/keep01.thumb.jpg, photos/used01.mp4, photos/used01.thumb.jpg', `the backup holds: ${names}`);
  const v = zip.get('photos/used01.mp4');
  expect(v.method === 0 && v.data.equals(used), 'the 9 MB video in the backup is compressed or changed');
  expect(zip.get('README.txt').data.toString('utf8').includes('photos and videos'), 'the README does not mention videos');
  expect(JSON.parse(zip.get('allmylife.json').data.toString('utf8')).updatedAt === 'bk', 'the backup holds the wrong timeline');
}

// ---------- 5. The dev import source ----------
function makeImportFolder(root) {
  const src = path.join(root, 'src');
  const files = { 'a.txt': Buffer.from('hello'), 'café.txt': Buffer.from('accents'), 'sub/b.bin': crypto.randomBytes(5000), 'sub/deep/c.html': Buffer.from('<p>Maya Okafor</p>') };
  for (const [p, b] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(src, p)), { recursive: true });
    fs.writeFileSync(path.join(src, p), b);
  }
  fs.writeFileSync(path.join(root, 'outside.txt'), 'not yours');
  fs.mkdirSync(path.join(root, 'elsewhere'));
  fs.writeFileSync(path.join(root, 'elsewhere', 'x.txt'), 'not yours either');
  let linked = true;
  try {
    fs.symlinkSync(path.join(root, 'elsewhere'), path.join(src, 'link'), 'junction'); // junctions need no admin rights
  } catch {
    linked = false;
  }
  return { src, files, linked };
}

async function importSource(root, folder) {
  // Off unless server.js is run directly with the variable set.
  const off = async (port, how) => {
    for (const u of ['/api/import-src/list', '/api/import-src/file?p=a.txt']) {
      const r = await request(port, 'GET', u);
      expect(r.status === 404, `${how}, ${u} answered ${r.status} (it should not exist)`);
    }
  };
  const plain = await startScript(path.join(root, 'data-plain'));
  try {
    await off(plain.port, 'without ALLMYLIFE_IMPORT_DIR');
  } finally {
    plain.child.kill();
    await stopped(plain.child);
  }

  const b = await startScript(path.join(root, 'data-import'), folder.src);
  try {
    const { port } = b;
    const get = (u, headers) => request(port, 'GET', u, { headers });
    let r = await get('/api/import-src/list');
    expect(r.status === 200, `the import list answered ${r.status}`);
    expect(r.headers['cache-control'] === 'no-store' && r.headers['x-content-type-options'] === 'nosniff' && r.headers['cross-origin-resource-policy'] === 'same-origin', `the import list's headers were ${JSON.stringify(r.headers)}`);
    const listed = json(r).map((f) => `${f.p}:${f.s}`).sort().join(' ');
    const expected = Object.entries(folder.files).map(([p, b]) => `${p}:${b.length}`).sort().join(' ');
    expect(listed === expected, `the import list was ${listed}, expected ${expected}`);

    for (const [p, body] of Object.entries(folder.files)) {
      r = await get(`/api/import-src/file?p=${encodeURIComponent(p)}`);
      expect(r.status === 200 && r.buf.equals(body), `${p} answered ${r.status} with ${r.buf.length} bytes`);
      expect(r.headers['content-type'] === 'application/octet-stream' && r.headers['content-length'] === String(body.length), `${p} had headers ${JSON.stringify(r.headers)}`);
      expect(r.headers['cache-control'] === 'no-store' && r.headers['cross-origin-resource-policy'] === 'same-origin', `${p} lacks no-store or the same-origin rule`);
    }
    r = await request(port, 'HEAD', '/api/import-src/file?p=sub%2Fb.bin');
    expect(r.status === 200 && r.headers['content-length'] === '5000' && r.buf.length === 0, `HEAD on an import file answered ${r.status}`);

    const refused = {
      '../outside.txt': 404,
      '%2e%2e/outside.txt': 404,
      'sub/../../outside.txt': 404,
      '../package.json': 404,
      sub: 404,
      'nothing.txt': 404,
      [path.join(folder.src, 'a.txt')]: 400,
      '/a.txt': 400,
      'C:a.txt': 400,
      'c:/a.txt': 400,
      '\\\\server\\share\\a.txt': 400,
      'a.txt\0': 400,
      '': 400,
    };
    if (folder.linked) refused['link/x.txt'] = 404;
    for (const [p, want] of Object.entries(refused)) {
      // '%2e%2e' is sent as typed, so the server decodes it to '..' itself.
      const q = p.startsWith('%2e') ? p : encodeURIComponent(p);
      r = await get(`/api/import-src/file?p=${q}`);
      expect(r.status === want, `the import path ${JSON.stringify(p)} answered ${r.status}, expected ${want}`);
    }
    expect((await get('/api/import-src/file')).status === 400, 'an import file request without a path was not refused');
    expect((await get('/api/import-src/list', { 'Sec-Fetch-Site': 'cross-site' })).status === 403, 'a cross-site request read the import list');
    expect((await get('/api/import-src/file?p=a.txt', { 'Sec-Fetch-Site': 'cross-site' })).status === 403, 'a cross-site request read an import file');
    expect((await get('/api/import-src/list', { Origin: 'http://evil.example' })).status === 403, 'a foreign page read the import list');
    expect((await get('/api/import-src/file?p=a.txt', { Origin: 'http://evil.example' })).status === 403, 'a foreign page read an import file');
    expect((await get('/api/import-src/list', { Host: 'evil.example' })).status === 403, 'a foreign host read the import list');
    for (const [m, u] of [['PUT', 'list'], ['POST', 'list'], ['HEAD', 'list'], ['PUT', 'file?p=a.txt'], ['DELETE', 'file?p=a.txt']]) {
      r = await request(port, m, `/api/import-src/${u}`, { body: m === 'HEAD' ? undefined : 'x' });
      expect(r.status === 405, `${m} /api/import-src/${u} answered ${r.status}`);
    }
    expect(fs.readFileSync(path.join(folder.src, 'a.txt'), 'utf8') === 'hello', 'the import folder was changed');
  } finally {
    b.child.kill();
    await stopped(b.child);
  }
}

async function check() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-test-media-'));
  const dataDir = path.join(root, 'data');
  fs.mkdirSync(dataDir);
  const folder = makeImportFolder(root);
  let a;
  try {
    // Loaded as a module (as the desktop app does), even with the import variable set.
    a = await startModule(root, dataDir, folder.src);
    const { small } = await uploads(a, path.join(dataDir, 'photos'));
    await serving(a, small);
    await idle(a);
    await pageAndWhere(a, dataDir);
    for (const u of ['/api/import-src/list', '/api/import-src/file?p=a.txt']) {
      const r = await request(a.port, 'GET', u);
      expect(r.status === 404, `as a module (the desktop app), ${u} answered ${r.status}; the import source must not exist there`);
    }
    await backup(a);
    await importSource(root, folder);
  } finally {
    if (a) {
      a.child.kill();
      await stopped(a.child);
    }
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

module.exports = { check };

if (require.main === module) check().then(() => console.log('ok'), (e) => { console.error(e.message); process.exitCode = 1; });
