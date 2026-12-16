/*
 * How much a save costs AllMyLife's server, at today's size and bigger. By hand, not in `npm test`.
 *
 *   node tools/bench-save.cjs --data <allmylife.json> [--history <undo-history.json>] [--scale 1,2,4]
 *                             [--saves 6] [--limit-mb 64] [--server <another server.js>] [--unclaimed 1]
 *   (or `npx electron` with ELECTRON_RUN_AS_NODE=1, to use the desktop app's own Node)
 *
 * Takes a made-up timeline (for example the one tools/stress-import.cjs leaves in <work>/data), makes it
 * 2×, 4×… as big by copying its memories with new ids, decades earlier each time, then runs the real
 * server.js in a process of its own on a temp folder (as in the desktop app, where it has the main
 * process) and saves it --saves times through PUT /api/data and PUT /api/history, as the page does
 * (compact JSON). In the server's process, "held" is how long its event loop was busy during the request
 * (performance.eventLoopUtilization), "stall" the longest gap in a 1 ms ticker (on Windows the
 * ticker only ticks about every 15 ms, so under about 16 ms means "no stall seen"). Also times the start-up
 * clean-up with 30 daily copies of the biggest one (tidyPhotos; the old photo is named by the middle one).
 * --limit-mb runs a copy of server.js with that limit instead of its own, to try bigger timelines.
 * Never give it your own memories.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { fork } = require('child_process');

const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : def;
};

// A copy of every memory, 25 years earlier each time, with new ids (and new import keys, so nothing merges).
function scaled(base, n) {
  const d = JSON.parse(JSON.stringify(base));
  const extra = [];
  for (let k = 1; k < n; k++) {
    const yrs = 25 * k;
    const shift = (s) => (typeof s === 'string' && /^\d{4}/.test(s) ? String(Number(s.slice(0, 4)) - yrs).padStart(4, '0') + s.slice(4) : s);
    for (const ev of base.events) {
      const e = JSON.parse(JSON.stringify(ev));
      e.id = `${String(e.id).slice(0, 50)}k${k}`;
      e.start = shift(e.start);
      if (e.end) e.end = shift(e.end);
      if (e.source && e.source.day) e.source.day = shift(e.source.day);
      for (const p of [...(e.posts || []), ...(e.photos || [])]) {
        p.id = `${String(p.id).slice(0, 50)}k${k}`;
        if (p.key) p.key += `k${k}`;
      }
      extra.push(e);
    }
  }
  d.events = d.events.concat(extra);
  return d;
}

// A copy of server.js whose limit is limitMb (next to package.json, which it reads), or server.js itself.
// --server <file> runs another version of server.js (say, from `git show <commit>:server.js`) to compare.
function serverFile(limitMb) {
  const file = arg('server', '') ? path.resolve(arg('server', '')) : path.join(__dirname, '..', 'server.js');
  if (!limitMb && !arg('server', '')) return file;
  let src = fs.readFileSync(file, 'utf8');
  if (limitMb) src = src.replace(/const MAX_JSON = [^;]+;/, `const MAX_JSON = ${limitMb} * 1024 * 1024;`);
  if (!/module\.exports = \{[^}]*tidyPhotos/.test(src)) src = src.replace('module.exports = { start,', 'module.exports = { tidyPhotos, start,');
  const copy = path.join(__dirname, '..', `server.bench-${process.pid}.cjs`);
  fs.writeFileSync(copy, src);
  process.on('exit', () => fs.rmSync(copy, { force: true }));
  return copy;
}

// ── the server's own process ──
async function serve() {
  const server = require(serverFile(Number(arg('limit-mb', 0))));
  const port = 4900 + Math.floor(Math.random() * 500);
  await server.start(port);
  let last = process.hrtime.bigint();
  let stall = 0;
  setInterval(() => {
    const now = process.hrtime.bigint();
    const gap = Number(now - last) / 1e6;
    last = now;
    if (gap > stall) stall = gap;
  }, 1);
  let elu = performance.eventLoopUtilization();
  process.on('message', async (m) => {
    if (m === 'mark') {
      stall = 0;
      elu = performance.eventLoopUtilization();
      process.send({ marked: true });
    } else if (m === 'read') process.send({ stall, busy: performance.eventLoopUtilization(elu).active });
    else if (m === 'tidy') {
      const t0 = performance.now();
      stall = 0;
      const out = await server.tidyPhotos();
      process.send({ ms: performance.now() - t0, stall, removed: out.removed });
    }
  });
  process.send({ port });
}

function request(port, method, url, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: url, headers: { Host: `127.0.0.1:${port}`, 'Content-Type': 'application/json', 'Content-Length': body ? body.length : 0, ...headers } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}
const median = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];
const mb = (n) => (n / 1048576).toFixed(1);

async function main() {
  const DATA = arg('data', '');
  const HISTORY = arg('history', '');
  const SCALES = String(arg('scale', '1,2,4')).split(',').map(Number);
  const SAVES = Number(arg('saves', 6));
  if (!DATA) {
    console.error('Give --data <made-up allmylife.json>');
    process.exit(1);
  }
  const base = JSON.parse(fs.readFileSync(DATA, 'utf8'));
  const hist = HISTORY && fs.existsSync(HISTORY) ? JSON.parse(fs.readFileSync(HISTORY, 'utf8')) : null;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-bench-'));
  const child = fork(__filename, ['--serve', '--limit-mb', String(arg('limit-mb', 0)), '--server', arg('server', '')], { env: { ...process.env, ALLMYLIFE_DATA_DIR: dir } });
  const replies = [];
  let wake = null;
  child.on('message', (m) => {
    replies.push(m);
    if (wake) wake();
  });
  const reply = async () => {
    while (!replies.length) await new Promise((r) => (wake = r));
    return replies.shift();
  };
  const ask = async (m) => {
    child.send(m);
    return reply();
  };
  const { port } = await reply();
  const measured = async (fn) => {
    await ask('mark');
    const t0 = performance.now();
    const r = await fn();
    const ms = performance.now() - t0;
    return { r, ms, ...(await ask('read')) };
  };
  for (const n of SCALES) {
    const d = scaled(base, n);
    let stamp = 'bench-0';
    d.updatedAt = stamp;
    fs.writeFileSync(path.join(dir, 'allmylife.json'), JSON.stringify(d)); // the starting file
    const res = { saves: [], hist: [] };
    for (let i = 1; i <= SAVES; i++) {
      const prev = stamp;
      stamp = `bench-${n}-${i}`;
      d.updatedAt = stamp;
      d.events[i % d.events.length].title = `Changed ${i}`;
      const body = Buffer.from(JSON.stringify(d));
      res.sent = body.length;
      const s = await measured(() => request(port, 'PUT', '/api/data', body, { 'X-AllMyLife-Base': prev }));
      if (s.r.status !== 200) throw new Error(`save answered ${s.r.status}: ${s.r.body}`);
      res.saves.push(s);
      if (hist) {
        const hb = Buffer.from(JSON.stringify({ ...hist, stamp }));
        res.histSent = hb.length;
        const h = await measured(() => request(port, 'PUT', '/api/history', hb));
        if (h.r.status !== 200) throw new Error(`history answered ${h.r.status}: ${h.r.body}`);
        res.hist.push(h);
      }
    }
    res.disk = fs.statSync(path.join(dir, 'allmylife.json')).size;
    res.load = await measured(() => request(port, 'GET', '/api/data'));
    const s = res.saves.slice(1); // the first save warms up
    const h = res.hist.slice(1);
    console.log(`${n}×  ${d.events.length} memories, sent ${mb(res.sent)} MB, on disk ${mb(res.disk)} MB`);
    console.log(`    save:    median ${median(s.map((x) => x.ms)).toFixed(0)} ms, longest stall ${Math.max(...s.map((x) => x.stall)).toFixed(0)} ms, held ${median(s.map((x) => x.busy)).toFixed(0)} ms`);
    if (h.length) console.log(`    history: ${mb(res.histSent)} MB, median ${median(h.map((x) => x.ms)).toFixed(0)} ms, longest stall ${Math.max(...h.map((x) => x.stall)).toFixed(0)} ms, held ${median(h.map((x) => x.busy)).toFixed(0)} ms`);
    console.log(`    load:    ${res.load.ms.toFixed(0)} ms, longest stall ${res.load.stall.toFixed(0)} ms`);
  }
  // Start-up clean-up with 30 daily copies of the biggest timeline and one old photo that only the
  // middle copy names, so half of them are read.
  const big = fs.readFileSync(path.join(dir, 'allmylife.json'), 'utf8');
  // --unclaimed N: N old photos (a cancelled import a week ago), all named by that copy only.
  const olds = Array.from({ length: Number(arg('unclaimed', 1)) }, (_, i) => `fbunclaimed${String(i).padStart(13, '0')}.jpg`);
  const bdir = path.join(dir, 'backups');
  for (const f of fs.readdirSync(bdir)) fs.rmSync(path.join(bdir, f));
  for (let i = 1; i <= 30; i++) {
    const text = i === 15 ? big.replace(/"events":\s*\[/, `"events":[{"id":"old","photos":[${olds.map((n) => `{"file":"${n}"}`).join(',')}]},`) : big;
    fs.writeFileSync(path.join(bdir, `allmylife-2026-11-${String(i).padStart(2, '0')}.json`), text);
  }
  const pdir = path.join(dir, 'photos');
  fs.mkdirSync(pdir, { recursive: true });
  const t = new Date(Date.now() - 30 * 86400e3);
  for (const n of olds) {
    fs.writeFileSync(path.join(pdir, n), 'x');
    fs.utimesSync(path.join(pdir, n), t, t);
  }
  const tidy = await ask('tidy');
  console.log(`    start-up clean-up, 30 daily copies of ${mb(big.length)} MB, ${olds.length} old photos: ${tidy.ms.toFixed(0)} ms, longest stall ${tidy.stall.toFixed(0)} ms (removed ${tidy.removed}, should be 0)`);
  child.kill();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

if (require.main !== module) module.exports = { scaled };
else if (process.argv.includes('--serve')) serve();
else main().catch((err) => {
  console.error(err);
  process.exit(1);
});
