/*
 * What a very large timeline costs the page. By hand, not in `npm test`.
 *
 *   npx electron tools/bench-page.cjs --data <made-up allmylife.json> [--scale 1,2,4] [--limit-mb 64]
 *
 * For each size (memories copied a few decades earlier, see bench-save.cjs) it starts AllMyLife's
 * server on a temp folder in this (main) process, opens the app in a window and times:
 * load (until the timeline is drawn), one change (commit: Undo snapshot, diff, redraw), Undo,
 * typing in a form (changes in one Undo step), the save's own work in the page (the JSON text and its
 * size), a whole save (with the Undo history), one redraw, the page's memory, and the main process's
 * longest stall meanwhile (the server runs there, as in the desktop app).
 * Never give it your own memories.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, BrowserWindow } = require('electron');
const { monitorEventLoopDelay } = require('perf_hooks');
const { scaled } = require('./bench-save.cjs');

const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : def;
};
const DATA = arg('data', '');
const SCALES = String(arg('scale', '1,2,4')).split(',').map(Number);
const LIMIT_MB = Number(arg('limit-mb', 0));
// --root <folder>: another copy of AllMyLife (server.js, public/, package.json), say from `git archive`, to compare.
const ROOT = path.resolve(arg('root', path.join(__dirname, '..')));
const median = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];

// Keep drawing when the window is covered or the screen is locked: the timings wait for real frames.
for (const sw of ['disable-renderer-backgrounding', 'disable-background-timer-throttling', 'disable-backgrounding-occluded-windows']) app.commandLine.appendSwitch(sw);
app.on('window-all-closed', () => {}); // one window per size: keep going between them
app.whenReady().then(async () => {
  const base = JSON.parse(fs.readFileSync(DATA, 'utf8'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-benchpage-'));
  process.env.ALLMYLIFE_DATA_DIR = dir;
  let file = path.join(ROOT, 'server.js');
  if (LIMIT_MB) {
    const src = fs.readFileSync(file, 'utf8').replace(/const MAX_JSON = [^;]+;/, `const MAX_JSON = ${LIMIT_MB} * 1024 * 1024;`);
    file = path.join(ROOT, `server.bench-${process.pid}.cjs`);
    fs.writeFileSync(file, src);
    process.on('exit', () => fs.rmSync(file, { force: true }));
  }
  const server = require(file);
  const port = 5400 + Math.floor(Math.random() * 500);
  await server.start(port);
  for (const n of SCALES) {
    const d = scaled(base, n);
    d.updatedAt = `bench-${n}`;
    d.settings = { ...(d.settings || {}), tourDone: true, seenVersion: require('../package.json').version };
    fs.writeFileSync(path.join(dir, 'allmylife.json'), JSON.stringify(d));
    fs.rmSync(path.join(dir, 'undo-history.json'), { force: true });
    const win = new BrowserWindow({ width: 1400, height: 900, show: true, webPreferences: { backgroundThrottling: false } });
    win.webContents.on('console-message', (e, level, message) => {
      const msg = typeof e.message === 'string' ? e.message : message;
      if (/error/i.test(String(msg))) console.log(`  page: ${msg}`);
    });
    win.webContents.on('render-process-gone', (_e, d) => console.log(`  page gone: ${d.reason} ${d.exitCode}`));
    win.webContents.on('did-start-navigation', (d) => d.isMainFrame && !d.isSameDocument && console.log(`  page navigates: ${d.url}`));
    const t0 = Date.now();
    for (let i = 0; ; i++) {
      try {
        await win.loadURL(`http://127.0.0.1:${port}/`);
        break;
      } catch (err) {
        if (i > 5) throw err;
        await new Promise((r) => setTimeout(r, 500));
      }
    }
    const js = (code) => win.webContents.executeJavaScript(code, true);
    for (let i = 0; i < 600; i++) {
      if (await js('!!(window.__allmylifeUndo && __allmylifeUndo.data() && __allmylifeUndo.data().events.length > 1 && document.querySelector("#lanes .ev, .ev"))')) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    const load = Date.now() - t0;
    // The main process (which runs the server, as in the desktop app): its longest stall while the page
    // changes, saves and undoes below.
    const loop = monitorEventLoopDelay({ resolution: 5 });
    loop.enable();
    const r = await js(`(async () => {
      const U = window.__allmylifeUndo;
      const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
      await new Promise((r) => setTimeout(r, 1500));
      const out = { change: [], undo: [], json: [], bytes: [], save: [], render: [], frame: [] };
      for (let i = 0; i < 6; i++) {
        let t = performance.now();
        U.change((d) => { d.events[(i * 997) % d.events.length].title = 'Bench ' + i; }, 'Bench', 'bench-' + i);
        out.change.push(performance.now() - t);
        t = performance.now();
        await frame();
        out.frame.push(performance.now() - t);
        t = performance.now();
        await U.save();
        out.save.push(performance.now() - t);
        t = performance.now();
        const s = JSON.stringify(U.data());
        out.json.push(performance.now() - t);
        t = performance.now();
        new Blob([s]).size;
        out.bytes.push(performance.now() - t);
        if (window.__allmylifeDayLayer) out.render.push(__allmylifeDayLayer.renderMs());
      }
      for (let i = 0; i < 4; i++) {
        const t = performance.now();
        U.undo();
        out.undo.push(performance.now() - t);
        await frame();
      }
      // Typing in a form: every key is a change in the same Undo step.
      out.type = [];
      const ev = U.data().events[7];
      for (let i = 0; i < 8; i++) {
        const t = performance.now();
        U.change((d) => { d.events[7].title = 'Typing' + 'x'.repeat(i); }, 'Edit', 'typing');
        out.type.push(performance.now() - t);
        await frame();
      }
      await U.save();
      try { out.heap = [Math.round(performance.memory.usedJSHeapSize / 1048576)]; } catch { out.heap = [0]; }
      return out;
    })()`);
    loop.disable();
    const mainStall = Math.round(loop.max / 1e6);
    const m = (k) => (r[k].length ? median(r[k].slice(1)).toFixed(0) : '–');
    console.log(`${n}×  ${d.events.length} memories: load ${load} ms; change ${m('change')} ms (+ next frame ${m('frame')} ms); typing ${m('type')} ms a key; undo ${m('undo')} ms; save ${m('save')} ms (page's JSON ${m('json')} ms, its size ${m('bytes')} ms); redraw ${m('render')} ms; page memory ${r.heap[0]} MB; main process's longest stall ${mainStall} ms`);
    win.destroy();
    await new Promise((r) => setTimeout(r, 1000));
  }
  fs.rmSync(dir, { recursive: true, force: true });
  app.exit(0);
});
