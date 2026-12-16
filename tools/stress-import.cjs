/*
 * Runs a social media import (the drawer reads the folder as Facebook, Instagram or X) in the real desktop app and records how it goes, once a second:
 * memory of every process (app.getAppMetrics), the main process's heap and its longest stall,
 * how long the page takes to answer, the import's step and file number, and any
 * `unresponsive`, `render-process-gone` or `child-process-gone`.
 *
 *   npx electron tools/stress-import.cjs --backup <made-up backup folder> --work <temp folder>
 *        [--minimize-at <s> --minimize-for <s>] [--hide-at <s> --hide-for <s>] [--limit <s>]
 *
 * The memories go to <work>/data (ALLMYLIFE_DATA_DIR), never to your own. The folder is handed to the
 * import screen's folder input through the DevTools protocol, so the page gets real File objects,
 * as when you pick the folder yourself. Writes <work>/stress-log.jsonl and prints a summary.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const { monitorEventLoopDelay } = require('perf_hooks');

const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : def;
};
const BACKUP = path.resolve(arg('backup', ''));
const WORK = path.resolve(arg('work', ''));
const LIMIT = Number(arg('limit', 3600)) * 1000;
const MIN_AT = Number(arg('minimize-at', -1)) * 1000;
const MIN_FOR = Number(arg('minimize-for', 0)) * 1000;
const HIDE_AT = Number(arg('hide-at', -1)) * 1000;
const HIDE_FOR = Number(arg('hide-for', 0)) * 1000;
const NO_THROTTLE = process.argv.includes('--no-throttle'); // the page runs as if looked at, even when covered
const GC_AT_END = process.argv.includes('--gc-at-end'); // after the import: collect the page's garbage, then measure again
if (GC_AT_END) app.commandLine.appendSwitch('js-flags', '--expose-gc');
// --chromium-log: Chromium's own log (all processes) in <work>/chromium.log
if (process.argv.includes('--chromium-log')) {
  app.commandLine.appendSwitch('enable-logging', 'file');
  app.commandLine.appendSwitch('log-file', path.join(path.resolve(arg('work', '')), 'chromium.log'));
}
if (!fs.existsSync(BACKUP) || !WORK) {
  console.error('Give --backup <folder> and --work <folder>');
  process.exit(1);
}
const DATA = path.join(WORK, 'data');
fs.rmSync(WORK, { recursive: true, force: true });
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'allmylife.json'), JSON.stringify({
  app: 'AllMyLife', version: 2, updatedAt: 'seed',
  settings: { name: 'Sample', birth: '1985-06-01', theme: 'auto', tourDone: true, seenVersion: require('../package.json').version },
  layers: [{ id: 'l1', name: 'Events', icon: '⭐', glyph: 'star', color: '#e2a614', kind: 'moment' }],
  events: [{ id: 'e1', layerId: 'l1', title: 'Seed memory', start: '2010-01-05' }],
}));
process.env.ALLMYLIFE_DATA_DIR = DATA;

const LOG = path.join(WORK, 'stress-log.jsonl');
const t0 = Date.now();
const since = () => Math.round((Date.now() - t0) / 100) / 10;
const log = (o) => fs.appendFileSync(LOG, `${JSON.stringify({ t: since(), ...o })}\n`);
const events = [];
const note = (kind, detail) => {
  const e = { kind, ...detail };
  events.push({ t: since(), ...e });
  log({ event: e });
  console.log(`[${since()} s] ${kind} ${JSON.stringify(detail || {})}`);
};

// The main process's longest stall (event-loop delay) per second.
const loop = monitorEventLoopDelay({ resolution: 10 });
loop.enable();
let worstStall = 0;

app.on('child-process-gone', (_e, d) => note('child-process-gone', { type: d.type, reason: d.reason, exitCode: d.exitCode }));
app.on('browser-window-created', (_e, win) => {
  win.on('unresponsive', () => note('unresponsive'));
  win.on('responsive', () => note('responsive'));
  win.webContents.on('render-process-gone', (_e2, d) => note('render-process-gone', { reason: d.reason, exitCode: d.exitCode }));
  win.webContents.once('did-finish-load', () => drive(win).catch((err) => note('harness-error', { message: err.message })));
});

const MB = (kb) => Math.round(kb / 1024);
let last = { phase: '', done: 0, total: 0, step: '', state: '' };
let pinging = false;
let pingMs = 0;
function sample(win) {
  const m = process.memoryUsage();
  const metrics = {};
  for (const p of app.getAppMetrics()) {
    const k = p.type === 'Tab' ? 'renderer' : p.type === 'Browser' ? 'main' : p.type.toLowerCase();
    metrics[k] = Math.max(metrics[k] || 0, MB(p.memory.privateBytes || p.memory.workingSetSize));
  }
  const stall = Math.round(loop.max / 1e6);
  worstStall = Math.max(worstStall, stall);
  loop.reset();
  log({ mainHeapMB: Math.round(m.heapUsed / 1048576), mainRssMB: Math.round(m.rss / 1048576), procMB: metrics, mainStallMs: stall, pagePingMs: pingMs, import: last, visible: win && !win.isDestroyed() ? win.isVisible() && !win.isMinimized() : null });
  if (win && !win.isDestroyed() && !pinging) {
    pinging = true;
    const at = Date.now();
    win.webContents
      .executeJavaScript('(() => { const s = window.__allmylifeImport ? __allmylifeImport.state() : {}; const f = window.__allmylifeImportScreen ? __allmylifeImportScreen.state() : {}; let heap = 0; try { heap = Math.round(performance.memory.usedJSHeapSize / 1048576); } catch {} return { ...s, step: f.step, state: f.state, heapMB: heap, events: window.__allmylifeUndo ? __allmylifeUndo.data().events.length : 0, seen: document.visibilityState }; })()', true)
      .then((s) => {
        last = s;
        pingMs = Date.now() - at;
      })
      .catch(() => {})
      .finally(() => (pinging = false));
  } else if (pinging) pingMs = Date.now() - (sample.pingStart || Date.now());
}

async function drive(win) {
  const js = (code) => win.webContents.executeJavaScript(code, true);
  const waitFor = async (code, ms, what) => {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      if (await js(code).catch(() => false)) return true;
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error(`timed out waiting for ${what}`);
  };
  if (NO_THROTTLE) win.webContents.setBackgroundThrottling(false);
  setInterval(() => sample(win), 1000);
  await waitFor('!!window.__allmylifeImportScreen && !!document.querySelector("#menuBtn")', 30000, 'the app');
  await js(`document.querySelector('#menuBtn').click(); document.querySelector('#menu [data-act="social"]').click(); true`);
  await waitFor(`!document.querySelector('#fbDrawer').hidden`, 5000, 'the import drawer');
  // The folder, as the folder picker hands it over.
  const dbg = win.webContents.debugger;
  dbg.attach('1.3');
  const { root } = await dbg.sendCommand('DOM.getDocument', { depth: 0 });
  const { nodeId } = await dbg.sendCommand('DOM.querySelector', { nodeId: root.nodeId, selector: '#fbFolderInput' });
  const tPick = Date.now();
  await dbg.sendCommand('DOM.setFileInputFiles', { nodeId, files: [BACKUP] });
  dbg.detach();
  note('folder-picked');
  await waitFor(`!!document.querySelector('#fbiGo') && !document.querySelector('#fbiGo').disabled && __allmylifeImportScreen.state().step === 'choose'`, 15 * 60000, 'the choose step');
  note('read', { seconds: Math.round((Date.now() - tPick) / 1000) });
  await new Promise((r) => setTimeout(r, 1500)); // the dry run's count
  const tGo = Date.now();
  await js(`document.querySelector('#fbiGo').click(); true`);
  note('import-started');
  if (MIN_AT >= 0) setTimeout(() => { note('minimize'); win.minimize(); setTimeout(() => { note('restore'); win.restore(); }, MIN_FOR); }, MIN_AT);
  if (HIDE_AT >= 0) setTimeout(() => { note('hide'); win.hide(); setTimeout(() => { note('show'); win.show(); }, HIDE_FOR); }, HIDE_AT);
  for (;;) {
    await new Promise((r) => setTimeout(r, 1000));
    if (win.isDestroyed() || win.webContents.isCrashed()) return finish('crashed');
    if (Date.now() - t0 > LIMIT) return finish('time limit');
    if (last.step === 'done' || (last.step === 'import' && last.state && last.state !== 'running')) {
      note('import-ended', { seconds: Math.round((Date.now() - tGo) / 1000), step: last.step, state: last.state });
      const result = await js('(() => { const r = document.querySelector("#fbiDoneHead"); return r ? r.textContent : document.querySelector("#fbDrawer").innerText.slice(0, 300); })()').catch(() => '');
      note('screen', { text: result });
      await new Promise((r) => setTimeout(r, 4000));
      if (GC_AT_END) {
        const before = app.getAppMetrics().map((p) => `${p.type} ${MB(p.memory.privateBytes || p.memory.workingSetSize)}`).join(', ');
        await js('gc(); gc(); true').catch(() => {});
        await new Promise((r) => setTimeout(r, 4000));
        const after = app.getAppMetrics().map((p) => `${p.type} ${MB(p.memory.privateBytes || p.memory.workingSetSize)}`).join(', ');
        note('gc', { before, after });
      }
      return finish('ended');
    }
  }
}
function finish(how) {
  note('finish', { how, worstMainStallMs: worstStall });
  const lines = fs.readFileSync(LOG, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((l) => l.procMB);
  const peak = {};
  for (const l of lines) for (const [k, v] of Object.entries(l.procMB)) peak[k] = Math.max(peak[k] || 0, v);
  const peakHeap = Math.max(...lines.map((l) => (l.import && l.import.heapMB) || 0));
  const worstPing = Math.max(...lines.map((l) => l.pagePingMs || 0));
  console.log(JSON.stringify({ how, peakProcessMB: peak, peakPageHeapMB: peakHeap, worstMainStallMs: worstStall, worstPagePingMs: worstPing, events }, null, 2));
  setTimeout(() => app.exit(0), 500);
}

require('../electron/main.cjs');
