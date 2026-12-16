#!/usr/bin/env node
/*
 * Draws AllMyLife's installer pages and install slides with headless Edge (nothing opens on screen):
 *   tools/installer-slides/pages.html   Welcome, Installing and Finish, buttons, checkbox, progress line
 *   tools/installer-slides/slides.html  the three slides shown while installing
 * Every [data-crop] part is saved as a 24-bit BMP in build/slides/<name>-<scale>.bmp, at 100, 125, 150 and
 * 200% (Windows display scaling). build/slides/layout.nsh gets each part's size and place on its page,
 * per scale, for build/installer.nsh. build/slides/ is not in git: `npm run dist:win` and
 * `npm run publish` run this first.
 *   node tools/installer-slides.cjs [--preview <folder>]   (--preview also saves the full PNGs)
 * The photos in tools/installer-slides/ are made-up people and places (generated images).
 */
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const { decodePng, crop, writeBmp } = require('./installer-art.cjs');

const { launch, stop } = require('../tests/edge.cjs');   // starts Edge so that no copy is ever left running

const ROOT = path.join(__dirname, '..');
const SCALES = [100, 125, 150, 200];
const FILES = ['pages.html', 'slides.html'];
const out = path.join(ROOT, 'build', 'slides');
const pi = process.argv.indexOf('--preview');
const preview = pi > 0 ? path.resolve(process.argv[pi + 1]) : null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Every part: its place in the whole screenshot (for cropping) and on its own page (for the installer).
const PARTS = `[...document.querySelectorAll('[data-crop],[data-pos]')].map((el) => {
  const p = +el.dataset.pad || 0; // room around a button for its hover and press frames
  const b = el.getBoundingClientRect();
  const r = { left: b.left - p, top: b.top - p, width: b.width + 2 * p, height: b.height + 2 * p };
  const page = el.closest('[data-page]').getBoundingClientRect();
  return { name: el.dataset.crop || el.dataset.pos, bmp: !!el.dataset.crop, x: r.left, y: r.top, w: r.width, h: r.height,
    px: r.left - page.left, py: r.top - page.top };
})`;

(async () => {
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  if (preview) fs.mkdirSync(preview, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-slides-'));
  const port = await new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
  const edge = launch(['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', `--user-data-dir=${profile}`,
    `--remote-debugging-port=${port}`, 'about:blank']);
  const layout = ['; Made by tools/installer-slides.cjs - do not edit. LL_<part>_<X|Y|W|H>_<scale>, in pixels on its page.'];
  let count = 0;
  try {
    let target;
    for (let i = 0; i < 40 && !target; i++) {
      try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page'); } catch {}
      if (!target) await sleep(250);
    }
    if (!target) throw new Error('the headless browser did not start');
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let id = 0;
    const waiting = new Map();
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (waiting.has(d.id)) { waiting.get(d.id)(d); waiting.delete(d.id); } };
    const cdp = (method, params = {}) => new Promise((res, rej) => {
      const n = ++id;
      waiting.set(n, (d) => (d.error ? rej(new Error(d.error.message)) : res(d.result)));
      ws.send(JSON.stringify({ id: n, method, params }));
    });
    const ev = async (expression) => (await cdp('Runtime.evaluate', { expression, returnByValue: true })).result.value;

    for (const file of FILES) {
      const url = `file:///${path.join(__dirname, 'installer-slides', file).replace(/\\/g, '/')}`;
      for (const scale of SCALES) {
        const s = scale / 100;
        await cdp('Emulation.setDeviceMetricsOverride', { width: 500, height: 800, deviceScaleFactor: s, mobile: false });
        await cdp('Page.navigate', { url });
        for (let i = 0; i < 100 && !(await ev('document.readyState === "complete" && document.fonts.status === "loaded"')); i++) await sleep(100);
        const size = await ev('({ w: Math.ceil(document.documentElement.scrollWidth), h: Math.ceil(document.documentElement.scrollHeight) })');
        await cdp('Emulation.setDeviceMetricsOverride', { width: size.w, height: size.h, deviceScaleFactor: s, mobile: false });
        await sleep(400);
        const parts = await ev(PARTS);
        const { data } = await cdp('Page.captureScreenshot', { format: 'png' });
        const png = Buffer.from(data, 'base64');
        const img = decodePng(png);
        for (const p of parts) {
          const x = Math.round(p.x * s), y = Math.round(p.y * s), w = Math.round(p.w * s), h = Math.round(p.h * s);
          if (p.bmp) { writeBmp(path.join(out, `${p.name}-${scale}.bmp`), crop(img, x, y, w, h)); count++; }
          const px = Math.round(p.px * s), py = Math.round(p.py * s);
          layout.push(`!define LL_${p.name}_X_${scale} ${px}`, `!define LL_${p.name}_Y_${scale} ${py}`,
            `!define LL_${p.name}_W_${scale} ${w}`, `!define LL_${p.name}_H_${scale} ${h}`);
        }
        if (preview) fs.writeFileSync(path.join(preview, `${path.basename(file, '.html')}-${scale}.png`), png);
      }
    }
    ws.close();
    fs.writeFileSync(path.join(out, 'layout.nsh'), layout.join('\n') + '\n');
    console.log(`  ✓ ${count} installer pictures and layout.nsh saved in build/slides/`);
  } finally {
    stop(edge);   // Edge and all its helper processes
    await sleep(500);
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
