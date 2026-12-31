#!/usr/bin/env node
/*
 * README screenshots, taken with headless Edge (nothing opens on screen).
 *   node tools/screenshots.cjs            all shots into docs/img/
 *   node tools/screenshots.cjs --only map one shot (or several: --only a,b)
 *   node tools/screenshots.cjs --out <dir>  every shot, plus the check-only screens, into <dir>
 * Uses the fictional demo life in demo/demo-timeline.json, never your own data.
 */
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const outArg = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : null;
const OUT = outArg ? path.resolve(outArg) : path.join(ROOT, 'docs', 'img');
// Free ports picked per run, so two runs at once (say, from two worktrees) never drive each other's page.
let PORT = 4795;
let DEBUG_PORT = 9335;
const freePort = () => new Promise((resolve, reject) => {
  const srv = require('net').createServer();
  srv.unref();
  srv.on('error', reject);
  srv.listen(0, '127.0.0.1', () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
});
const { launch, stop, guard } = require('../tests/edge.cjs');   // starts Edge so that no copy is ever left running
const W = 1600;
const H = 960;
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Each shot: a name, optional dark mode, and the steps that set the screen up.
const SHOTS = require('./screenshot-shots.cjs');

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  PORT = await freePort();
  DEBUG_PORT = await freePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-shots-'));
  // Made-up photos for the demo life (demo/photos; index.json says which memory each belongs to).
  const PICS = path.join(ROOT, 'demo', 'photos');
  const pics = JSON.parse(fs.readFileSync(path.join(PICS, 'index.json'), 'utf8'));
  const demo = JSON.parse(fs.readFileSync(path.join(ROOT, 'demo', 'demo-timeline.json'), 'utf8'));
  for (const e of demo.events) if (pics[e.id]) { e.photos = [{ id: `ph_${e.id}`, ...pics[e.id] }]; e.cover = `ph_${e.id}`; }
  fs.mkdirSync(path.join(dataDir, 'photos'), { recursive: true });
  for (const f of fs.readdirSync(PICS)) if (f.endsWith('.jpg')) fs.copyFileSync(path.join(PICS, f), path.join(dataDir, 'photos', f));
  fs.writeFileSync(path.join(dataDir, 'allmylife.json'), JSON.stringify(demo)); // (photos without a timeline: "Your timeline file is missing")
  const server = guard(spawn(process.execPath, [path.join(ROOT, 'server.js')], {
    // The made-up Facebook backup (Maya Okafor) is the import source for the day sheet screens.
    env: { ...process.env, ALLMYLIFE_PORT: String(PORT), ALLMYLIFE_DATA_DIR: dataDir, ALLMYLIFE_IMPORT_DIR: path.join(ROOT, 'tests', 'fixtures', 'facebook-html') },
    stdio: 'ignore',
    windowsHide: true,
  }));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-edge-'));
  const edge = launch(['--headless=new', '--disable-gpu', '--hide-scrollbars', '--mute-audio', '--no-first-run', `--user-data-dir=${profile}`, `--remote-debugging-port=${DEBUG_PORT}`, `--window-size=${W},${H}`, 'about:blank']);
  try {
    await sleep(1500);
    let target;
    for (let i = 0; i < 20 && !target; i++) {
      try {
        target = (await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json`)).json()).find((t) => t.type === 'page');
      } catch {
        await sleep(300);
      }
    }
    const cdp = await connect(target.webSocketDebuggerUrl);
    await cdp('Page.enable');
    await cdp('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
    const ev = async (expression) => {
      const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(`${expression.slice(0, 80)}: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`);
      return r.result.value;
    };
    const click = async (selector, opts = {}) => {
      const box = await ev(`(() => { const el = ${typeof selector === 'string' ? `document.querySelector(${JSON.stringify(selector)})` : selector.js}; if (!el) return null; el.scrollIntoView?.({block:'nearest'}); const r = el.getBoundingClientRect(); return { x: r.x + r.width * ${opts.fx ?? 0.5}, y: r.y + r.height / 2 }; })()`);
      if (!box) throw new Error(`not found: ${selector.js || selector}`);
      for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
        await cdp('Input.dispatchMouseEvent', { type, x: box.x, y: box.y, button: 'left', clickCount: opts.double ? 2 : 1 });
      }
      await sleep(opts.wait ?? 400);
    };
    const key = async (k) => {
      await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: k, text: k.length === 1 ? k : undefined });
      await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: k });
      await sleep(400);
    };
    const tools = { ev, click, key, sleep, cdp };

    for (const shot of SHOTS) {
      if (only && !only.split(',').includes(shot.name)) continue;
      if (shot.check && !outArg) continue; // check-only screens never go into the README
      // Fresh copy of the demo life for every shot.
      await fetch(`http://127.0.0.1:${PORT}/api/data`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Host: `localhost:${PORT}`, 'x-allmylife-force': '1' },
        body: JSON.stringify(demo),
      });
      await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: shot.dark ? 'dark' : 'light' }] });
      await cdp('Emulation.setDeviceMetricsOverride', { width: shot.small ? 1100 : W, height: shot.small ? 700 : H, deviceScaleFactor: 1, mobile: false });
      await cdp('Page.navigate', { url: `http://localhost:${PORT}/` });
      await sleep(2000);
      await ev(`localStorage.clear(); 1`);
      await cdp('Page.navigate', { url: `http://localhost:${PORT}/` });
      await sleep(2200);
      // The line "Your life has no backup yet" is closed first, as someone would.
      await ev(`(() => { const x = [...document.querySelectorAll('button')].find((b) => b.offsetParent && /no backup yet/.test((b.parentElement || {}).textContent || '') && !b.textContent.includes('Back up')); if (x) x.click(); return 1; })()`);
      await sleep(300);
      await shot.steps(tools);
      await sleep(shot.settle ?? 700);
      const { data } = await cdp('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(OUT, `${shot.name}.png`), Buffer.from(data, 'base64'));
      console.log(`  ✓ ${shot.name}`);
    }
  } finally {
    stop(edge);   // Edge and all its helper processes
    server.kill();
    await sleep(500);
    for (const d of [profile, dataDir]) { try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {} }
  }
}

function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    let id = 0;
    const pending = new Map();
    ws.onmessage = (m) => {
      const msg = JSON.parse(m.data);
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        msg.error ? rej(new Error(msg.error.message)) : res(msg.result);
      }
    };
    ws.onerror = reject;
    ws.onopen = () =>
      resolve((method, params = {}) => new Promise((res, rej) => {
        const n = ++id;
        pending.set(n, { res, rej });
        ws.send(JSON.stringify({ id: n, method, params }));
      }));
  });
}

main().then(
  () => process.exit(0), // the DevTools socket would otherwise keep Node running
  (err) => {
    console.error(err);
    process.exit(1);
  }
);
