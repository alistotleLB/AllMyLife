/*
 * A small headless-Edge driver for the UI checks (no window ever opens).
 *   const b = await open({ port, dataDir, width, height, dark });
 * Talks to Edge over the DevTools protocol with Node's built-in WebSocket.
 */
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { launch, stop, guard, findEdge } = require('./edge.cjs');   // starts Edge so that no copy is ever left running

const ROOT = path.join(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function connect(url, onEvent) {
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
      } else if (msg.method) onEvent(msg);
    };
    ws.onerror = () => reject(new Error('could not connect to the headless browser'));
    ws.onopen = () => {
      const send = (method, params = {}) => new Promise((res, rej) => {
        const n = ++id;
        pending.set(n, { res, rej });
        ws.send(JSON.stringify({ id: n, method, params }));
      });
      send.close = () => { try { ws.close(); } catch {} };
      resolve(send);
    };
  });
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = require('net').createServer();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
  });
}
// attach: use the server already running on `port` (a second window on the same memories); root: run
// another copy of AllMyLife's server (an older version, unpacked elsewhere).
async function open({ port, dataDir, width = 1400, height = 900, dark = false, debugPort, env = {}, attach = false, root = ROOT }) {
  // Free ports by default, so a server left running elsewhere never breaks a test.
  port = port || (await freePort());
  debugPort = debugPort || (await freePort());
  findEdge();   // a clear message before anything starts if Edge is missing
  const ownData = !dataDir;
  dataDir = dataDir || fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-ui-data-'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-ui-edge-'));
  const errors = [];
  let server, edge, cdp;

  const close = async () => {
    try { cdp && cdp.close(); } catch {}
    stop(edge);   // Edge and all its helper processes
    try { server && server.kill(); } catch {}
    await sleep(500);
    const dirs = [profile, ...(ownData && !attach ? [dataDir] : [])];
    for (const d of dirs) { try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {} }
  };

  // The test server; the save-warning check stops it and starts it again on the same port.
  async function startServer() {
    if (attach) return;
    server = guard(spawn(process.execPath, [path.join(root, 'server.js')], {
      env: { ...process.env, ...env, ALLMYLIFE_PORT: String(port), ALLMYLIFE_DATA_DIR: dataDir },
      stdio: 'pipe',
      windowsHide: true,
    }));
    const s = server;
    await new Promise((resolve, reject) => {
      s.stdout.on('data', (d) => String(d).includes('AllMyLife is running') && resolve());
      s.on('exit', () => reject(new Error('the test server stopped')));
      setTimeout(() => reject(new Error('the test server did not start')), 8000);
    });
  }
  async function stopServer() {
    const s = server;
    server = null;
    if (!s || s.exitCode !== null) return;
    await new Promise((resolve) => { s.once('exit', resolve); s.kill(); });
  }

  try {
    await startServer();

    edge = launch(['--headless=new', '--disable-gpu', '--hide-scrollbars', '--mute-audio', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${profile}`, `--remote-debugging-port=${debugPort}`, `--window-size=${width},${height}`, 'about:blank']);
    let target;
    // (Up to 45 s: with other projects' tests running, a fresh Edge often needs more than 10.)
    for (const end = Date.now() + 45000; Date.now() < end && !target; ) {
      try {
        target = (await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json()).find((t) => t.type === 'page');
      } catch {}
      if (!target) await sleep(250);
    }
    if (!target) throw new Error('the headless browser did not start');

    cdp = await connect(target.webSocketDebuggerUrl, (msg) => {
      if (msg.method === 'Runtime.exceptionThrown') {
        const d = msg.params.exceptionDetails;
        errors.push(d.exception?.description || d.text);
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        errors.push('console: ' + msg.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
      }
    });
    await cdp('Page.enable');
    await cdp('Runtime.enable');
    const setSize = async (w, h) => {
      await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
    };
    await setSize(width, height);
    await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] });

    const url = `http://localhost:${port}/`;
    const loaded = async () => {
      await cdp('Page.navigate', { url });
      await waitFor('document.readyState === "complete" && !!document.querySelector("#addBtn")', 10000);
    };

    const ev = async (expression) => {
      const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(`${expression.slice(0, 80)}: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`);
      return r.result.value;
    };
    async function waitFor(jsCondition, ms = 5000) {
      const end = Date.now() + ms;
      let last;
      while (Date.now() < end) {
        try { if (await ev(`!!(${jsCondition})`)) return true; } catch (e) { last = e; }
        await sleep(60);
      }
      throw new Error(`timed out waiting for: ${jsCondition}${last ? ` (${last.message})` : ''}`);
    }
    // Real mouse click at the middle of an element, or at {x, y}. click(target, 2) is a double-click,
    // and { count: 2, gap: 400 } a slower one (the second press 400 ms after the first click).
    const click = async (target, opts = 1) => {
      const { count = 1, gap = 0 } = typeof opts === 'number' ? { count: opts } : opts;
      let pt = target;
      if (typeof target === 'string') {
        pt = await ev(`(() => { const el = document.querySelector(${JSON.stringify(target)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
        if (!pt) throw new Error(`not found on screen: ${target}`);
      }
      await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
      for (let n = 1; n <= count; n++) {
        if (n > 1 && gap) await sleep(gap);
        for (const type of ['mousePressed', 'mouseReleased']) {
          await cdp('Input.dispatchMouseEvent', { type, x: pt.x, y: pt.y, button: 'left', clickCount: n });
        }
      }
      await sleep(150);
    };
    // Move the real mouse to the middle of an element, or to {x, y}, without clicking.
    const hover = async (target) => {
      let pt = target;
      if (typeof target === 'string') {
        pt = await ev(`(() => { const el = document.querySelector(${JSON.stringify(target)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
        if (!pt) throw new Error(`not found on screen: ${target}`);
      }
      await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pt.x, y: pt.y });
      await sleep(150);
    };
    const type = async (text) => { await cdp('Input.insertText', { text }); await sleep(100); };
    // A key press, optionally with Ctrl / Shift / Alt held: key('Escape'), key('z', { ctrl: true }), key('Tab', { shift: true }).
    const keyCodes = { Escape: 27, Enter: 13, Tab: 9, Backspace: 8, Delete: 46, ContextMenu: 93, F10: 121, ArrowLeft: 37, ArrowRight: 39, ArrowUp: 38, ArrowDown: 40, ' ': 32, '/': 191, '?': 191, '+': 187, '=': 187, '-': 189 };
    const keyNames = { ' ': 'Space', '/': 'Slash', '?': 'Slash', '+': 'Equal', '=': 'Equal', '-': 'Minus' };
    const key = async (name, mods = {}) => {
      const letter = /^[a-z]$/i.test(name);
      const p = {
        key: name,
        code: letter ? `Key${name.toUpperCase()}` : keyNames[name] || name,
        windowsVirtualKeyCode: letter ? name.toUpperCase().charCodeAt(0) : keyCodes[name] || 0,
        modifiers: (mods.alt ? 1 : 0) | (mods.ctrl ? 2 : 0) | (mods.shift ? 8 : 0),
      };
      await cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...p });
      await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...p });
      await sleep(150);
    };
    // A real mouse drag from one point to another, in small steps, with the left button held.
    const drag = async (from, to, steps = 12) => {
      await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: from.x, y: from.y });
      await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: from.x, y: from.y, button: 'left', buttons: 1, clickCount: 1 });
      for (let i = 1; i <= steps; i++) {
        const x = from.x + ((to.x - from.x) * i) / steps;
        const y = from.y + ((to.y - from.y) * i) / steps;
        await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'left', buttons: 1 });
        await sleep(30);
      }
      await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: to.x, y: to.y, button: 'left', buttons: 0, clickCount: 1 });
      await sleep(200);
    };
    const shot = async (file) => {
      fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
      const { data } = await cdp('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(file, Buffer.from(data, 'base64'));
    };
    const reload = async () => { await loaded(); };

    await loaded();
    return { ev, click, hover, type, key, drag, waitFor, shot, setSize, reload, close, stopServer, startServer, errors, dataDir, port, cdp };
  } catch (err) {
    await close();
    throw err;
  }
}

module.exports = { open, connect, sleep };
