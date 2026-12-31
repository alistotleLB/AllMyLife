'use strict';
/*
 * AllMyLife desktop app.
 * Starts the same local server the browser version uses (server.js) inside the app,
 * then shows it in a window. Memories live in %APPDATA%\AllMyLife\data, or in the folder
 * the user chose in Settings (electron/storage.cjs).
 */
const { app, BrowserWindow, Menu, shell, ipcMain, screen, dialog, nativeTheme, net, session, utilityProcess, powerSaveBlocker } = require('electron');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const quiet = require('./quiet.cjs');
const storage = require('./storage.cjs');
const { createAutoBackup, nameFor: autoName, EVERY } = require('./autobackup.cjs');
const health = require('./health.cjs');
const { reallyOverlap, within: pvWithin, linkOnTheWay: pvLink, volumeOf } = require('../lib/pvfolder.cjs');
const { theOptimizer, EXT: OPTIMIZED } = require('../lib/optimizer.cjs');
const docs = require('../lib/docs.cjs');
const webmark = require('../lib/webmark.cjs');

const TEST_REPORT = !app.isPackaged ? process.env.ALLMYLIFE_TEST_REPORT : null;
const DESKTOP_PORT = 4767; // the browser version uses 4747, so both can run at once

// Where memories are saved. Tests point ALLMYLIFE_DATA_DIR at a temp folder, and then
// AllMyLife's own settings (folder.json, window.json) go next to it, never into the real ones.
// The installed app never takes the folder from the environment (a restart inherits it).
const TEST_DIR = !app.isPackaged && process.env.ALLMYLIFE_DATA_DIR ? path.resolve(process.env.ALLMYLIFE_DATA_DIR) : null;
if (TEST_DIR) {
  process.env.ALLMYLIFE_TEST_DATA_DIR_SET = '1';
  app.setPath('userData', path.join(path.dirname(TEST_DIR), 'userdata'));
}
const USER_DATA = app.getPath('userData');
const folder = TEST_DIR && !process.env.ALLMYLIFE_TEST_USE_CONFIG ? { dataDir: TEST_DIR, custom: false } : storage.readConfig(USER_DATA);
// A chosen folder that has gone (a USB drive unplugged, a cloud folder renamed or not synced
// yet): never start an empty timeline there; show the "can't find your memories" screen.
const folderMissing = storage.isMissing(folder);
if (folder.custom && !folderMissing && !folder.hasTimeline && storage.timelineInfo(folder.dataDir)) {
  try {
    storage.writeConfig(USER_DATA, folder.dataDir); // remember it has a timeline now
  } catch {}
}
process.env.ALLMYLIFE_DATA_DIR = folder.dataDir;
// The movie and game search keys stay with this computer's AllMyLife, never in the memories folder.
process.env.ALLMYLIFE_KEYS_FILE = path.join(USER_DATA, 'search-keys.json');
const server = require('../server.js');
const { createLooks } = require('./looks.cjs');

let win = null;
let closeChecked = false; // the page confirmed its last change is saved
let closeRefusedAt = 0; // when the page last said it isn't ready to close
let readyToQuit = false;
let installUpdate = null; // set when the user chose "Restart now"
let appUrl = null;
let booted; // called once appUrl is known (or that there is none)
const isUp = new Promise((done) => (booted = done));
const opened = []; // links the page asked to open (recorded for tests)

// `AllMyLife.exe --backup-to <file.zip>`: saves the same backup as Settings → Back up now, from
// wherever the memories are kept, then quits without showing anything. The uninstaller uses it.
// Exit codes: 0 saved, 2 nothing saved yet, 3 the memories folder can't be found, 5 saved, but something isn't in it
// (photos or videos that are missing, or the library), 6 saved, but the timeline in it can't be read, 1 anything else.
// (Up to 2.0.0, 4 meant too big for one file; backups now use ZIP64 past 4 GB.)
const backupArg = process.argv.indexOf('--backup-to');
const backupTo = backupArg > 0 ? process.argv[backupArg + 1] : null;

if (backupTo) {
  app.whenReady().then(async () => {
    let code = 0;
    if (folderMissing) code = 3;
    else {
      try {
        await storage.settle(folder.dataDir);
        code = storage.backupCode(await server.saveBackup(path.resolve(backupTo)));
      } catch (err) {
        code = err.code === 'ENOENT' ? 2 : 1;
      }
    }
    app.exit(code);
  });
} else if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) quiet.focusWindow(win);
  });
  app.whenReady().then(boot);
}

// ---- text size (Settings, Appearance) ----
// The whole window is drawn larger, as a page's zoom does. It belongs to this computer's screen, not to a life: <userData>/look.json.
// The smallest window grows with it, so everything keeps the room it was made for.
const LOOK_FILE = path.join(app.getPath('userData'), 'look.json');
const TEXT_SIZES = { normal: 1, large: 1.15, larger: 1.3 };
let textSize = (() => {
  try {
    const v = JSON.parse(fs.readFileSync(LOOK_FILE, 'utf8')).textSize;
    return Object.hasOwn(TEXT_SIZES, v) ? v : 'normal';
  } catch {
    return 'normal';
  }
})();
const leastSize = () => {
  const { width, height } = screen.getDisplayMatching(win ? win.getBounds() : { x: 0, y: 0, ...loadBounds() }).workArea;
  const f = TEXT_SIZES[textSize];
  return [Math.max(640, Math.min(Math.round(640 * f), width)), Math.max(480, Math.min(Math.round(480 * f), height))];
};
function setUpTextSize() {
  const fromSender = (e) => win && e.sender === win.webContents;
  // (Again for every page that loads: Chromium remembers a zoom by address, and would bring back an earlier one.)
  win.webContents.on('dom-ready', () => win && win.webContents.setZoomFactor(TEXT_SIZES[textSize]));
  ipcMain.handle('text-size', (e) => (fromSender(e) ? textSize : null));
  // → the size it has now
  ipcMain.handle('text-size-set', (e, v) => {
    if (!fromSender(e) || !Object.hasOwn(TEXT_SIZES, v)) return textSize;
    fs.mkdirSync(USER_DATA, { recursive: true });
    fs.writeFileSync(`${LOOK_FILE}.tmp`, JSON.stringify({ textSize: v })); // (can't be kept: it stays as it was, and the page says so)
    fs.renameSync(`${LOOK_FILE}.tmp`, LOOK_FILE);
    textSize = v;
    win.webContents.setZoomFactor(TEXT_SIZES[v]);
    const [w, h] = leastSize();
    win.setMinimumSize(w, h);
    const b = win.getBounds();
    if (!win.isMaximized() && !win.isFullScreen() && (b.width < w || b.height < h)) win.setBounds({ ...b, width: Math.max(b.width, w), height: Math.max(b.height, h) });
    return textSize;
  });
}

// ---- window size and place, remembered between runs ----
const STATE_FILE = path.join(app.getPath('userData'), 'window.json');
function loadBounds() {
  try {
    const b = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    const area = screen.getDisplayMatching(b).workArea;
    const visible = b.x < area.x + area.width - 100 && b.x + b.width > area.x + 100 && b.y >= area.y - 10 && b.y < area.y + area.height - 100;
    return visible ? b : { width: b.width, height: b.height, maximized: b.maximized };
  } catch {
    return { width: 1400, height: 900 };
  }
}
function saveBounds() {
  if (!win || quiet.QUIET) return;
  try {
    fs.writeFileSync(STATE_FILE, JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized() }));
  } catch {}
}

// The server answers only who carries this (hasSecret in server.js): new at every start, and kept nowhere but in the memory
// of the app's own windows (a cookie no script can read, gone when AllMyLife closes).
const SECRET = crypto.randomBytes(32).toString('base64url');
const giveSecret = (ses, url) => ses.cookies.set({ url, name: server.SECRET_COOKIE, value: SECRET, path: '/', httpOnly: true, sameSite: 'strict' });

async function boot() {
  Menu.setApplicationMenu(null);

  let port = null;
  let why = 'Another program is using the ports AllMyLife needs (4767 to 4776). Close it, or restart your computer, then open AllMyLife again.'; // it couldn't start
  // Song search uses the Apple store of the computer's own region (Windows' "Country or region").
  try {
    server.setSongCountry(app.getLocaleCountryCode());
  } catch {}
  if (!folderMissing) {
    server.imports.setHost(importHost);
    try {
      // Stopped while files were being put in this folder: all of them are in, or out again, before anything in it is opened.
      await storage.settle(folder.dataDir).catch((err) => {
        why = `${err.message}. Close other programs, or restart your computer, then open AllMyLife again. Nothing is lost.`;
        throw err;
      });
      const at = await server.start(DESKTOP_PORT, 10, SECRET);
      await giveSecret(session.defaultSession, `http://127.0.0.1:${at}/`);
      port = at;
    } catch (err) {
      console.error(err);
    }
  }

  const b = loadBounds();
  const [minWidth, minHeight] = leastSize();
  win = new BrowserWindow(
    quiet.windowOptions({
      x: b.x,
      y: b.y,
      width: Math.max(b.width, minWidth),
      height: Math.max(b.height, minHeight),
      minWidth,
      minHeight,
      show: false,
      title: 'AllMyLife',
      icon: path.join(__dirname, '..', 'build', 'icon.png'),
      backgroundColor: '#f6f6f8',
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        spellcheck: true,
        zoomFactor: TEXT_SIZES[textSize],
      },
    }),
  );
  if (b.maximized && !quiet.QUIET) win.maximize();

  // Links (GitHub, a memory's links) open in the normal browser, never inside AllMyLife.
  win.webContents.setWindowOpenHandler(({ url }) => {
    openOutside(url);
    return { action: 'deny' };
  });
  appUrl = port ? `http://127.0.0.1:${port}/` : null;
  booted();
  const guard = (e, url) => {
    if (!appUrl || !url.startsWith(appUrl)) {
      e.preventDefault();
      openOutside(url);
    }
  };
  win.webContents.on('will-navigate', guard);
  win.webContents.on('will-redirect', guard);
  // The page's "leave site?" prompt: the app has already waited for the save (see 'close').
  win.webContents.on('will-prevent-unload', (e) => e.preventDefault());
  // The page never needs the camera, microphone, location or notifications; only copying a
  // snapshot to the clipboard and a video player's full-screen button are allowed.
  win.webContents.session.setPermissionRequestHandler((_wc, permission, done) => done(permission === 'clipboard-sanitized-write' || permission === 'fullscreen'));
  win.webContents.session.on('will-download', watchBackupDownload);
  win.webContents.session.on('will-download', watchSnapshotDownload);

  win.once('ready-to-show', () => quiet.showWindow(win));
  win.on('close', (e) => {
    saveBounds();
    if (closeChecked || !appUrl) return;
    e.preventDefault();
    // A second close soon after the page said it isn't ready quits anyway; a close much later asks again.
    const again = closeRefusedAt && Date.now() - closeRefusedAt < 60000;
    askPageToSave().then((ok) => {
      // Saved, or the user closed a second time after being told it isn't saved.
      if (ok || again) {
        closeChecked = true;
        if (win) win.close();
      } else closeRefusedAt = Date.now();
    });
  });
  win.on('closed', () => {
    win = null;
    looks.close(); // the hidden window never keeps AllMyLife open
  });

  setUpTextSize();
  setUpStorage();
  setUpBackups();
  setUpFromLifeLine();
  setUpSnapshots();
  setUpPhotoCopies();
  setUpImports();
  setUpHealth();
  if (folderMissing) {
    win.loadFile(path.join(__dirname, 'missing-folder.html'), { query: { path: folder.broken ? '' : folder.dataDir } });
  } else if (appUrl) {
    win.loadURL(appUrl);
  } else {
    win.loadURL(
      'data:text/html;charset=utf-8,' +
        encodeURIComponent(
          '<body style="font:15px system-ui;padding:40px;color:#222"><h2>AllMyLife couldn’t start</h2>' +
            `<p>${why.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p></body>`,
        ),
    );
  }

  setUpUpdates();
  if (TEST_REPORT) runSelfTest(port);
}

// Ask the page to save an open form and wait for the last change to reach the disk.
function askPageToSave() {
  // A page that has stopped can't save anything: closing must never wait for it. (A page that quit with
  // code 0 doesn't count as crashed, so 1.8.0 waited 8 s for it and then stayed open.)
  if (!win || win.webContents.isCrashed() || pageHung || pageGone) return Promise.resolve(true);
  const ask = win.webContents
    .executeJavaScript('window.__allmylifePrepareToClose ? window.__allmylifePrepareToClose() : true', true)
    .then((ok) => ok !== false)
    .catch(() => true);
  const timeout = new Promise((r) => setTimeout(() => r(false), 8000));
  return Promise.race([ask, timeout]);
}

// Web links, and a person's email address (2.3.0), which opens the mail app.
function openOutside(url) {
  if (!/^https?:\/\//i.test(url) && !/^mailto:[^\s/?#]+@[^\s/?#]+$/i.test(url)) return;
  opened.push(url);
  if (TEST_REPORT) return;
  shell.openExternal(url);
}

// ---- when something goes wrong: AllMyLife's own message, and a log for next time ----
// <userData>/allmylife-log.txt (electron/health.cjs) records the window not responding, the page or the
// graphics part stopping, and the app itself stalling (a worker thread watches it), each with the import's
// step and file number and the memory in use. Never post words, names or paths from a backup.
const hlog = health.createLog(USER_DATA);
let pageHung = false;
let pageGone = false; // the page's process has ended (until the page loads again)
let pageImport = null; // { phase, done, total } while the page imports
let importStarted = 0;
let trouble = null; // the open message window
const memoryLine = () => {
  try {
    return health.describeMemory(app.getAppMetrics(), process.memoryUsage().heapUsed);
  } catch {
    return 'memory: unknown';
  }
};
const stateLine = () => `${health.describeImport(pageImport)}; ${memoryLine()}`;
function logProblem(what) {
  hlog.write(`${what}. ${stateLine()}`);
}
// kind: 'hang' (Wait / Reopen) or 'gone' (Close AllMyLife / Reopen).
function showTrouble(kind) {
  if (!win || win.isDestroyed() || shuttingDown) return;
  if (trouble && !trouble.isDestroyed()) {
    if (trouble.kind === kind) return quiet.QUIET ? undefined : trouble.focus(); // test windows never take focus
    trouble.destroy();
  }
  const t = new BrowserWindow(quiet.windowOptions({
    parent: win,
    width: 460,
    height: 290,
    resizable: false,
    minimizable: false,
    maximizable: false,
    frame: false,
    show: false,
    title: 'AllMyLife',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1d1f27' : '#ffffff',
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: true },
  }));
  trouble = t;
  t.kind = kind;
  const b = win.getBounds();
  t.setPosition(Math.round(b.x + (b.width - 460) / 2), Math.round(b.y + Math.max(40, (b.height - 290) / 3)));
  t.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  t.webContents.on('will-navigate', (e) => e.preventDefault());
  t.webContents.on('did-navigate-in-page', (_e, url) => {
    const choice = new URL(url).hash.slice(1);
    if (choice === 'wait') {
      hlog.write('Chose Wait.');
      t.destroy();
      // Chromium says "unresponsive" once: ask again if it is still stuck a minute later.
      setTimeout(() => {
        if (pageHung && !trouble) showTrouble('hang');
      }, 60000).unref();
    } else if (choice === 'quit') {
      hlog.write('Chose Close AllMyLife.');
      t.destroy();
      if (win && !win.isDestroyed()) win.close(); // the page has gone, so nothing is waited for
    } else if (choice === 'reopen') {
      hlog.write('Chose Reopen.');
      t.destroy();
      reopenPage();
    }
  });
  t.on('closed', () => {
    if (trouble === t) trouble = null;
  });
  t.once('ready-to-show', () => (quiet.QUIET ? quiet.showWindow(t) : TEST_REPORT ? t.showInactive() : t.show()));
  t.loadFile(path.join(__dirname, 'trouble.html'), { query: { kind } });
}
function closeTrouble(kind) {
  if (trouble && !trouble.isDestroyed() && (!kind || trouble.kind === kind)) trouble.destroy();
}
// Reopen: a page that hangs is stopped first, then AllMyLife loads again. Everything saved stays.
function reopenPage() {
  if (!win || win.isDestroyed() || !appUrl) return;
  pageHung = false;
  pageImport = null; // the import in the old page has stopped
  importStarted = 0;
  win.webContents.setBackgroundThrottling(true);
  if (!win.webContents.isCrashed()) {
    try {
      win.webContents.forcefullyCrashRenderer();
    } catch {}
  }
  win.webContents.loadURL(appUrl);
}
function setUpHealth() {
  hlog.write(`AllMyLife ${require('../package.json').version} started (Electron ${process.versions.electron}, Windows ${process.getSystemVersion ? process.getSystemVersion() : ''}).`);
  health.watchMainThread(hlog.file, stateLine);
  let hungAt = 0;
  win.on('unresponsive', () => {
    if (pageHung) return;
    pageHung = true;
    hungAt = Date.now();
    logProblem('The window stopped responding');
    showTrouble('hang');
  });
  win.on('responsive', () => {
    if (!pageHung) return;
    pageHung = false;
    hlog.write(`The window responds again, after about ${Math.round((Date.now() - hungAt) / 1000)} s.`);
    closeTrouble('hang');
  });
  // Any reason, even "clean-exit": the page never ends on its own while the window is open (seen in a
  // large import: the page quit with code 0 and left the window white).
  win.webContents.on('render-process-gone', (_e, d) => {
    if (shuttingDown || closeChecked) return;
    logProblem(`The page stopped (${d.reason}, code ${d.exitCode})`); // with the import's step, before it is cleared
    pageHung = false;
    pageGone = true;
    pageImport = null;
    importStarted = 0;
    win.webContents.setBackgroundThrottling(true);
    showTrouble('gone');
  });
  win.webContents.on('did-start-loading', () => closeTrouble('gone'));
  win.webContents.on('did-finish-load', () => (pageGone = false));
  ipcMain.on('health-import', (e, s) => {
    if (!win || e.sender !== win.webContents) return;
    if (s && typeof s.end === 'string') {
      win.webContents.setBackgroundThrottling(true);
      if (importStarted) hlog.write(`Import ended (${String(s.end).replace(/[^a-z-]/g, '').slice(0, 20)}) after ${Math.round((Date.now() - importStarted) / 1000)} s. ${memoryLine()}`);
      pageImport = null;
      importStarted = 0;
      return;
    }
    const st = health.importState(s);
    if (!st) return;
    if (!importStarted) {
      importStarted = Date.now();
      // A covered or minimised window is slowed down by Chromium (its timers and the thumbnails it makes
      // wait up to a second each): a 10,000-photo import went from 45 photos a second to 3. While an
      // import runs, the page runs at full speed wherever the window is.
      win.webContents.setBackgroundThrottling(false);
      hlog.write(`Import started. ${stateLine().replace('no import running', health.describeImport(st))}`);
    }
    pageImport = st;
  });
}
app.on('child-process-gone', (_e, d) => {
  if (shuttingDown || d.reason === 'clean-exit') return;
  logProblem(`A part of AllMyLife stopped: ${d.type}${d.name ? ` (${String(d.name).slice(0, 40)})` : ''}, ${d.reason}, code ${d.exitCode}`);
});

// ---- the memories folder (Settings → Move to another folder…) ----
let storageBusy = false;
let moving = Promise.resolve(); // closing waits for it (it stops at the next file); the copy from LifeLine too
// Files are being put in a memories folder until what this gives back is called.
function movingNow() {
  let over;
  moving = new Promise((r) => (over = r));
  return over;
}
function setUpStorage() {
  const fromSender = (e) => win && e.sender === win.webContents;
  const appDirs = app.isPackaged ? [path.dirname(process.execPath), process.resourcesPath] : [];
  // Only a folder the user actually picked (or the standard one) can be applied, so nothing
  // running in the page can make AllMyLife copy the memories somewhere else.
  const offered = new Set();
  const describe = async (target) => {
    offered.add(path.resolve(target));
    const half = await storage.settle(target).then(() => null, (err) => `${err.message}. Close other programs, then choose this folder again.`); // (first: what it says goes by the files in it)
    const pv = folderMissing ? null : (await server.imports.folder()).dir;
    return {
      target,
      existing: storage.timelineInfo(target),
      lost: folderMissing && !storage.timelineInfo(target) && storage.hadTimeline(target), // only its timeline file is gone: it opens, and the page helps
      problem: half || storage.problemWith(target, { current: folderMissing ? null : folder.dataDir, appDirs }) || (pv && reallyOverlap(target, pv) ? 'That folder and your Photos and Videos folder are one inside the other. Pick a folder somewhere else.' : null),
    };
  };
  ipcMain.handle('storage-get', (e) =>
    fromSender(e) ? { dataDir: folder.dataDir, custom: folder.custom, defaultDir: storage.defaultDir(USER_DATA), missing: folderMissing } : null,
  );
  ipcMain.handle('storage-open', (e) => (fromSender(e) && !folderMissing ? shell.openPath(folder.dataDir) : null));
  // Pick a folder (the system's folder picker), then say what's in it.
  ipcMain.handle('storage-pick', async (e) => {
    if (!fromSender(e)) return null;
    let picked = !app.isPackaged && process.env.ALLMYLIFE_TEST_PICK; // tests: no picker window
    if (!picked) {
      const r = await dialog.showOpenDialog(win, { title: 'Choose where AllMyLife keeps your memories', properties: ['openDirectory', 'createDirectory'] });
      if (r.canceled || !r.filePaths[0]) return { canceled: true };
      picked = r.filePaths[0];
    }
    await storage.settle(picked).catch(() => {}); // (describe says it)
    return describe(folderMissing ? picked : storage.resolveTarget(picked));
  });
  ipcMain.handle('storage-describe-default', (e) => (fromSender(e) ? describe(storage.defaultDir(USER_DATA)) : null));
  // mode: 'move' | 'replace' | 'use'. Saves first, copies and checks, then restarts AllMyLife on the new folder.
  ipcMain.handle('storage-apply', async (e, { target, mode }) => {
    if (!fromSender(e) || storageBusy || typeof target !== 'string' || !['move', 'replace', 'use'].includes(mode)) return { error: 'Not now.' };
    if (!offered.has(path.resolve(target))) return { error: 'Choose the folder again.' };
    const d = await describe(target);
    if (d.problem) return { error: d.problem };
    if (folderMissing && mode !== 'use') return { error: 'Not now.' };
    storageBusy = true;
    const moved = movingNow();
    try {
      if (!folderMissing) {
        // Another AllMyLife with this folder open would go on saving there, and one with the other would lose its own.
        if (mode !== 'use' && (server.library.state === 'busy' || (await storage.openElsewhere([folder.dataDir, target])))) throw new Error('one of the two folders is open in another AllMyLife (its browser version, say). Close that one first');
        const saved = await askPageToSave();
        if (!saved) throw new Error('your last change isn’t saved yet');
        server.freeze(true); // no saves or photo uploads while moving
        await server.whenIdle(30000);
        if (!server.imports.idle()) throw new Error('an import is still stopping. Try again in a moment');
      }
      const result = await storage.switchTo({
        from: folder.dataDir,
        to: target,
        mode,
        allowEmpty: storage.samePath(target, storage.defaultDir(USER_DATA)),
        lost: folderMissing,
        onProgress: (pct) => win && !win.isDestroyed() && win.webContents.send('storage-progress', pct),
        commit: () => storage.writeConfig(USER_DATA, target),
        stopped: () => shuttingDown,
      });
      if (mode !== 'use') writeBackups(backupsMade.filter((x) => storage.samePath(x.dir, folder.dataDir) || !storage.samePath(x.dir, target)).map((x) => (storage.samePath(x.dir, folder.dataDir) ? { ...x, dir: target } : x))); // (the same life, somewhere else; the one that was there is gone)
      if (mode !== 'use') autoBackup.moved(folder.dataDir, target);
      if (TEST_REPORT) storageTestResult = { target, mode, ...result };
      else if (!shuttingDown) restart();
      return { ok: true, ...result };
    } catch (err) {
      server.freeze(false);
      return { error: `AllMyLife couldn’t use that folder: ${err.message}. ${err.after || 'Nothing was changed.'}` };
    } finally {
      storageBusy = false;
      moved();
    }
  });
  ipcMain.handle('storage-retry', (e) => {
    if (fromSender(e) && !TEST_REPORT) restart();
  });
}
let storageTestResult = null;

// ---- coming from LifeLine (the app's name up to 1.15.0) ----
// Updating LifeLine installs AllMyLife, and AllMyLife's installer removes the LifeLine app but never
// its memories folder (build/installer.nsh). On AllMyLife's first start, while it has no timeline
// of its own (an empty one counts as none), the page asks here to copy LifeLine's timeline, photos and videos across (storage.cjs,
// copyFromLifeLine); LifeLine's folder is left as it was, as the backup. <userData>/from-lifeline.json
// remembers the copy, so it happens once and the page says so once. An AllMyLife that had a timeline, and lost it, is never
// given LifeLine's older one instead: the page helps to get its own back (sayLost), and from-lifeline.json remembers that too.
// Only the installed app looks in the real %APPDATA%\LifeLine; a dev or test run only in the folder
// ALLMYLIFE_TEST_LIFELINE_DIR names, so a test never copies someone's real LifeLine timeline.
const LIFELINE_USER_DATA = app.isPackaged ? path.join(app.getPath('appData'), 'LifeLine') : process.env.ALLMYLIFE_TEST_LIFELINE_DIR || null;
const FROM_LIFELINE = path.join(USER_DATA, 'from-lifeline.json');
let lifelineBusy = false;
let lifelineDone = null; // what from-lifeline.json says; kept here too, for when it can't be written
function lifelineIs(record) {
  lifelineDone = record;
  try {
    fs.writeFileSync(FROM_LIFELINE, JSON.stringify(record, null, 2));
    return true;
  } catch (err) {
    hlog.write(`Couldn't write from-lifeline.json (${err.code || 'error'}).`);
    return false;
  }
}
// Did the folder in use have a timeline that is gone or damaged now? As the server sees it (handleLost); null: not known.
async function lostOwn() {
  try {
    const r = await fetch(`${appUrl}api/lost`, { headers: { Cookie: `${server.SECRET_COOKIE}=${SECRET}` } });
    return r.ok ? !!(await r.json()).why : null;
  } catch {
    return null;
  }
}
// { step: 'copy', dir, memories, photos, videos } | { step: 'missing', dir } | { step: 'welcome', memories, photos, videos } | null
async function lifelineState() {
  let done = lifelineDone;
  try {
    done = done || JSON.parse(fs.readFileSync(FROM_LIFELINE, 'utf8'));
  } catch {}
  if (done) return done.welcomed ? null : { step: 'welcome', memories: done.memories || 0, photos: done.photos || 0, videos: done.videos || 0 };
  if (folderMissing) return null;
  const mine = storage.timelineInfo(folder.dataDir);
  if (mine && (mine.memories > 0 || mine.people > 0)) return null; // AllMyLife has a timeline of its own (people count since 2.3.0)
  const src = LIFELINE_USER_DATA && storage.lifelineFolder(LIFELINE_USER_DATA);
  if (!src) return null;
  const lost = mine && !mine.readable ? true : await lostOwn();
  if (lost) lifelineIs({ ownTimeline: true, welcomed: true });
  if (lost !== false) return null;
  if (src.missing) return { step: 'missing', dir: src.dir };
  return { step: 'copy', dir: src.dir, memories: src.memories, photos: src.photos, videos: src.videos };
}
function setUpFromLifeLine() {
  const fromSender = (e) => win && e.sender === win.webContents;
  ipcMain.handle('lifeline-state', (e) => (fromSender(e) ? lifelineState() : null));
  ipcMain.handle('lifeline-copy', async (e) => {
    if (!fromSender(e) || lifelineBusy) return { error: 'Not now.' };
    lifelineBusy = true;
    const copied = movingNow();
    try {
      const st = await lifelineState();
      if (!st || st.step !== 'copy') return { error: 'There is nothing to copy.' };
      if (server.library.state === 'busy') return { error: 'AllMyLife’s folder is open in another AllMyLife (its browser version, say). Close that one first' };
      await storage.copyFromLifeLine(st.dir, folder.dataDir, {
        own: true,
        stopped: () => shuttingDown,
        onProgress: (pct) => win && !win.isDestroyed() && win.webContents.send('lifeline-progress', pct),
        ...(TEST_REPORT && process.env.ALLMYLIFE_TEST_LIFELINE_FREE ? { free: () => Number(process.env.ALLMYLIFE_TEST_LIFELINE_FREE) } : {}),
      });
      // The movie and game search keys come along too (they're kept with the app, not the memories).
      try {
        const keys = path.join(LIFELINE_USER_DATA, 'search-keys.json');
        const mine = path.join(USER_DATA, 'search-keys.json');
        if (fs.existsSync(keys) && !fs.existsSync(mine)) fs.copyFileSync(keys, mine);
      } catch {}
      lifelineIs({ copiedAt: new Date().toISOString(), from: st.dir, memories: st.memories, photos: st.photos, videos: st.videos, welcomed: false });
      hlog.write(`Copied the LifeLine timeline across (${st.memories} memories, ${st.photos} photos, ${st.videos} videos).`);
      return { ok: true };
    } catch (err) {
      hlog.write(`Couldn't copy the LifeLine timeline across (${err.code || 'error'}).`); // never a path or a name
      const why = err.code === 'SPACE' ? err.message : err.code ? 'a file in LifeLine’s folder couldn’t be copied' : err.message;
      return { error: err.after ? `${why}. ${err.after.replace(/\.$/, '')}` : why, space: err.code === 'SPACE' };
    } finally {
      lifelineBusy = false;
      copied();
    }
  });
  ipcMain.handle('lifeline-welcomed', (e) => {
    if (!fromSender(e)) return false;
    try {
      return lifelineIs({ ...(lifelineDone || JSON.parse(fs.readFileSync(FROM_LIFELINE, 'utf8'))), welcomed: true });
    } catch {
      return false;
    }
  });
}
function restart() {
  closeChecked = true; // the page has already saved
  for (const k of ['ALLMYLIFE_DATA_DIR', 'ALLMYLIFE_TEST_DATA_DIR_SET']) delete process.env[k]; // the restart reads folder.json
  app.relaunch();
  app.quit();
}

// ---- backups (Settings → Back up everything) ----
// A backup is a download of "AllMyLife backup <day>.zip". Windows' Save window asks where it goes,
// starting in the folder used last time. AllMyLife remembers when and where the last one was saved
// (<userData>/backup.json), and says when one couldn't be saved (this session only).
const BACKUP_FILE = path.join(USER_DATA, 'backup.json');
const CLOUD_DIR = /[\\/](OneDrive|Dropbox|Google Drive|My Drive|iCloud ?Drive)/i;
// The newest first, one per memories folder (dir): another folder's life isn't backed up by this one's. (One written before
// 3.0.0 has no dir: it is this folder's.)
let undated = false;
let backupsMade = (() => {
  try {
    const b = JSON.parse(fs.readFileSync(BACKUP_FILE, 'utf8'));
    const ok = (x) => x && typeof x.at === 'number' && typeof x.path === 'string';
    const list = [b, ...(b && Array.isArray(b.others) ? b.others : [])].filter(ok);
    undated = list.some((x) => typeof x.dir !== 'string');
    return list.map((x) => ({ at: x.at, path: x.path, dir: typeof x.dir === 'string' ? x.dir : folder.dataDir }));
  } catch {
    return [];
  }
})();
const backupOf = (dir) => backupsMade.find((x) => storage.samePath(x.dir, dir)) || null;
function writeBackups(list) {
  backupsMade = list.slice(0, 20);
  const [last, ...others] = backupsMade;
  try {
    fs.mkdirSync(USER_DATA, { recursive: true });
    fs.writeFileSync(`${BACKUP_FILE}.tmp`, JSON.stringify({ ...last, others }, null, 2));
    fs.renameSync(`${BACKUP_FILE}.tmp`, BACKUP_FILE);
  } catch {}
}
// (Written down at once whose an earlier version's is: this computer may use another folder by the next start.)
if (undated) writeBackups(backupsMade);
// How often a backup is made by itself, and the files that were (electron/autobackup.cjs, which also deletes the old ones).
const autoBackup = createAutoBackup({ file: path.join(USER_DATA, 'autobackup.json'), samePath: storage.samePath });
// { every, place: { dir, id, there, mirror } | null (none chosen) | undefined (not known now: the library can't be used) }
async function autoNow() {
  const mine = autoBackup.of(folder.dataDir);
  return { every: mine.every, place: folderMissing ? undefined : await server.imports.backupPlace(mine.to) };
}
// A backup folder as the files in it are remembered: its mark and the volume it is on (a copy of a drive has the same mark).
// '' when either can't be read: then nothing in it is deleted.
const folderId = (dir, mark) => {
  const vol = mark && volumeOf(dir);
  return vol ? `${mark} ${vol}` : '';
};
// What the file with that ?t= really holds, as the server made it: { life, lack, memories }, for what may be deleted after it.
async function heldBy(t) {
  try {
    const r = await fetch(`${appUrl}api/backup.zip?made=${encodeURIComponent(t)}&end=1`, { headers: { Cookie: `${server.SECRET_COOKIE}=${SECRET}` } });
    const m = r.ok ? await r.json() : null;
    if (m && m.whole && m.missing && !m.noTimeline) return { life: m.life || '', lack: m.noLibrary ? null : m.lack, memories: m.memories || 0 };
  } catch {}
  return { life: '', lack: null };
}
const backupPaths = new Set(); // files saved since AllMyLife opened, for "Show" on their messages
let backupFailed = null; // { at, folder }
const driveOf = (p) => path.parse(path.resolve(p)).root.toUpperCase();
function backupForPage() {
  const mine = backupOf(folder.dataDir);
  const last = mine && {
    at: mine.at,
    path: mine.path,
    folder: path.dirname(mine.path),
    gone: !fs.existsSync(mine.path) && fs.existsSync(path.parse(mine.path).root), // (with its drive away nobody knows)
    away: !fs.existsSync(path.parse(mine.path).root),
    // Same drive as the memories (and not a folder that syncs to the cloud): it isn't much of a backup.
    sameDrive: !folderMissing && driveOf(mine.path) === driveOf(folder.dataDir) && !CLOUD_DIR.test(mine.path),
  };
  return { last, failed: backupFailed };
}
// done: how the backup download that just ended went, so Start over can wait for its own:
//   { outcome: 'completed' | 'cancelled' | 'failed', folder, path, url (the download's address), photosOnly (see below) }
function sendBackupState(done) {
  if (win && !win.isDestroyed()) win.webContents.send('backup-state', { ...backupForPage(), done: done || null });
}
// A test run never opens a Save window (one opened on Ali's screen, and Save there left a test's backup on the
// desktop): without a folder of its own for them, files go beside its report.
const testFolder = (name) => (app.isPackaged ? '' : process.env[name] || (TEST_REPORT ? path.dirname(TEST_REPORT) : ''));
// "Back up everything" saves the file beside the copy of the photos, without a Save window: the page says for which
// backup (its ?t=), and where that is only the server's own record says (backup-beside).
const besides = new Map(); // ?t= -> { dir, mark: what its mark said (another drive can have its letter by the time the file is ready), auto: made by itself }
const markIn = (dir) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, '.allmylife', 'mirror.json'), 'utf8')).id || '';
  } catch {
    return '';
  }
};
const backupsGoing = new Map(); // ?t= -> its download, for Stop
const backupsStopped = new Set(); // ?t= of those stopped before their download began
const tOf = (url) => {
  try {
    return new URL(url).searchParams.get('t') || '';
  } catch {
    return '';
  }
};
// Never over a file that is there (two backups within a minute have the same name).
function freeName(dir, name) {
  const { name: base, ext } = path.parse(name);
  for (let i = 1; ; i++) {
    const at = path.join(dir, i === 1 ? name : `${base} (${i})${ext}`);
    if (!fs.existsSync(at)) return at;
  }
}
function watchBackupDownload(_e, item) {
  if (!/^AllMyLife (backup|photos only) .*\.(zip|json)$/i.test(item.getFilename())) return; // a snapshot picture, say
  const photosOnly = /^AllMyLife photos only /i.test(item.getFilename()); // made while the timeline is damaged (exportData, app.js): never your last backup
  const testTo = testFolder('ALLMYLIFE_TEST_BACKUP_TO');
  const testCancel = !app.isPackaged && process.env.ALLMYLIFE_TEST_BACKUP_CANCEL; // tests: as if the Save window were cancelled
  const t = tOf(item.getURL());
  const { dir: beside, mark, auto } = besides.get(t) || {};
  besides.delete(t);
  if (backupsStopped.delete(t)) {
    _e.preventDefault();
    return sendBackupState({ outcome: 'cancelled', folder: '', url: item.getURL() });
  }
  if (beside && (!mark || markIn(beside) !== mark)) {
    _e.preventDefault();
    backupFailed = { at: Date.now(), folder: beside };
    return sendBackupState({ outcome: 'failed', folder: beside, url: item.getURL() });
  }
  if (t) {
    backupsGoing.set(t, item);
    item.once('done', () => backupsGoing.delete(t));
  }
  const alone = auto && !photosOnly; // (one that is made while the timeline is damaged is no backup of it)
  if (beside) item.setSavePath(freeName(beside, alone ? autoName() : item.getFilename()));
  else if (testTo) item.setSavePath(path.join(testTo, item.getFilename()));
  else if (backupsMade[0] && fs.existsSync(path.dirname(backupsMade[0].path))) {
    item.setSaveDialogOptions({ title: 'Save a backup of AllMyLife', defaultPath: path.join(path.dirname(backupsMade[0].path), item.getFilename()) });
  } else item.setSaveDialogOptions({ title: 'Save a backup of AllMyLife' });
  if (alone) autoBackup.begin(folder.dataDir, { name: path.basename(item.getSavePath()), id: folderId(beside, mark) });
  const folderOf = (p) => (p ? path.dirname(p) : '');
  // A save that can't be written (an unplugged drive, a full disk) stops as "interrupted" and would
  // wait to be resumed: stop it, and say so.
  let failed = false;
  item.on('updated', (_ev, state) => {
    if (state !== 'interrupted' || failed) return;
    failed = true;
    backupFailed = { at: Date.now(), folder: folderOf(item.getSavePath()) };
    sendBackupState({ outcome: 'failed', folder: backupFailed.folder, url: item.getURL() });
    item.cancel();
  });
  item.once('done', async (_ev, state) => {
    const saved = item.getSavePath();
    if (alone && state === 'completed' && saved) {
      const id = folderId(beside, mark);
      const s = autoBackup.statOf(saved);
      if (autoBackup.made(folder.dataDir, { file: saved, id, s, ...(await heldBy(t)) })) autoBackup.prune(folder.dataDir, { dir: beside, id }, () => folderId(beside, markIn(beside)) === id);
    } else if (alone) autoBackup.ended(folder.dataDir);
    if (failed) return; // already said
    if (state === 'completed' && saved && photosOnly) sendBackupState({ outcome: 'completed', folder: folderOf(saved), url: item.getURL(), photosOnly });
    else if (state === 'completed' && saved) {
      writeBackups([{ at: Date.now(), path: saved, dir: folder.dataDir }, ...backupsMade.filter((x) => !storage.samePath(x.dir, folder.dataDir))]);
      backupPaths.add(saved);
      backupFailed = null;
      sendBackupState({ outcome: 'completed', folder: folderOf(saved), path: saved, url: item.getURL() });
    } else if (state === 'interrupted') {
      backupFailed = { at: Date.now(), folder: folderOf(saved) };
      sendBackupState({ outcome: 'failed', folder: backupFailed.folder, url: item.getURL() });
    } else sendBackupState({ outcome: 'cancelled', folder: '', url: item.getURL() }); // the Save window was cancelled: nothing else changed
  });
  if (testCancel) item.cancel();
}
function setUpBackups() {
  const fromSender = (e) => win && e.sender === win.webContents;
  ipcMain.handle('backup-get', (e) => (fromSender(e) ? backupForPage() : null));
  // auto: made by itself, bytes: how big it gets. → true, false (its drive isn't there) or 'full'
  ipcMain.handle('backup-beside', async (e, t, { auto = false, bytes = 0 } = {}) => {
    if (!fromSender(e) || !/^\d{1,20}$/.test(String(t))) return false;
    const { place } = auto ? await autoNow() : {};
    const to = auto ? place && place.there && place : await server.imports.mirrorDir();
    if (!to) return false;
    if (auto) {
      if (!backupsGoing.size) autoBackup.sweep(folder.dataDir, { dir: to.dir, id: folderId(to.dir, to.id) });
      const said = !app.isPackaged && process.env.ALLMYLIFE_TEST_BACKUP_FREE; // tests: a drive with this much room, while that file is there
      const free = said && fs.existsSync(said) ? Number(fs.readFileSync(said, 'utf8')) : storage.freeSpace(to.dir);
      if (free != null && free < Number(bytes) * 1.01 + 1e6) {
        backupFailed = { at: Date.now(), folder: to.dir, full: true };
        sendBackupState();
        return 'full';
      }
    }
    besides.clear();
    besides.set(String(t), { dir: to.dir, mark: to.id, auto: !!auto });
    return true;
  });
  // Backing up by itself: how often, and where. pick: a folder for it while there are no photos yet (lib/keep.cjs, makePlace);
  // here: a token for the folder it has, so the photos can join it.
  ipcMain.handle('backup-auto', (e) => (fromSender(e) ? autoNow() : null));
  ipcMain.handle('backup-auto-every', async (e, every) => {
    if (!fromSender(e) || !EVERY.includes(every)) return null;
    if (!autoBackup.put(folder.dataDir, { every })) throw new Error('AllMyLife couldn’t save that.');
    return autoNow();
  });
  ipcMain.handle('backup-auto-place', async (e, token) => {
    if (!fromSender(e)) return null;
    try {
      const to = await server.imports.makePlace({ folder: String(token) });
      if (!autoBackup.put(folder.dataDir, { to })) return { error: 'AllMyLife couldn’t save that.' };
      return autoNow();
    } catch (err) {
      if (!err.status) console.error(err);
      return { error: err.status ? err.message : 'AllMyLife can’t use that folder.' };
    }
  });
  ipcMain.handle('backup-auto-here', async (e) => {
    const { place } = fromSender(e) ? await autoNow() : {};
    return place && place.there && !place.mirror ? server.imports.offerFolder(place.dir) : null;
  });
  ipcMain.handle('backup-stop', (e, t) => {
    const item = fromSender(e) && backupsGoing.get(String(t));
    if (item) item.cancel();
    else if (fromSender(e) && /^\d{1,20}$/.test(String(t))) backupsStopped.add(String(t));
    return !!item;
  });
  // Show the last backup file in File Explorer (or its folder, if the file has gone).
  // at: the one a message is about, when that isn't the last one any more.
  ipcMain.handle('backup-show', (e, at) => {
    const last = backupOf(folder.dataDir);
    const file = backupPaths.has(at) ? at : last && last.path;
    if (!fromSender(e) || !file) return false;
    if (fs.existsSync(file)) shell.showItemInFolder(file);
    else if (fs.existsSync(path.dirname(file))) shell.openPath(path.dirname(file));
    else return false;
    return true;
  });
  // Restore from backup…: the Open window starts in the folder of the last backup (Documents if
  // that folder has gone). The page then reads the chosen file once from the local server
  // (GET /api/restore/<token>/timeline, then POST …/media), so a backup full of photos never has to be
  // copied through this message channel. Only the file picked in this window is offered.
  ipcMain.handle('backup-pick-restore', async (e) => {
    if (!fromSender(e)) return null;
    const lastDir = backupsMade[0] && path.dirname(backupsMade[0].path);
    const defaultPath = lastDir && fs.existsSync(lastDir) ? lastDir : app.getPath('documents');
    let picked;
    const testFrom = !app.isPackaged && process.env.ALLMYLIFE_TEST_RESTORE_FROM; // tests: no Open window
    if (testFrom) {
      restoreAskedIn = defaultPath;
      picked = testFrom === 'cancel' ? null : testFrom;
    } else {
      const r = await dialog.showOpenDialog(win, { title: 'Restore from a backup', defaultPath, properties: ['openFile'], filters: [{ name: 'AllMyLife backup', extensions: ['zip', 'json'] }] });
      picked = !r.canceled && r.filePaths[0];
    }
    if (!picked) return { canceled: true };
    let stat;
    try {
      stat = fs.statSync(picked);
    } catch {
      stat = null;
    }
    if (!stat || !stat.isFile()) return { error: 'AllMyLife can’t open that file. Is the drive plugged in?' };
    return { token: server.offerFile(picked), name: path.basename(picked), modified: stat.mtimeMs };
  });
}
let restoreAskedIn = null; // tests: the folder the Open window would have started in

// ---- snapshot pictures ----
// "Save picture…" in the snapshot dialog: a Save window that starts in Pictures, then the page says
// where it went ("Picture saved in … · Show"). Show opens only the last path saved here.
let snapshotLast = null;
function sendSnapshotState(state) {
  if (win && !win.isDestroyed()) win.webContents.send('snapshot-state', state);
}
function watchSnapshotDownload(_e, item) {
  if (!/^AllMyLife (snapshot|keepsake) .*\.png$/i.test(item.getFilename())) return; // a backup, say
  const testTo = testFolder('ALLMYLIFE_TEST_SNAPSHOT_TO');
  if (testTo) item.setSavePath(path.join(testTo, item.getFilename()));
  else {
    let pictures = '';
    try {
      pictures = app.getPath('pictures');
    } catch {}
    item.setSaveDialogOptions({ title: 'Save picture', ...(pictures ? { defaultPath: path.join(pictures, item.getFilename()) } : {}) });
  }
  // A save that can't be written stops as "interrupted": stop it, and say so once.
  let failed = false;
  item.on('updated', (_ev, state) => {
    if (state !== 'interrupted' || failed) return;
    failed = true;
    sendSnapshotState({ outcome: 'failed' });
    item.cancel();
  });
  item.once('done', (_ev, state) => {
    if (failed) return;
    const saved = item.getSavePath();
    if (state === 'completed' && saved) {
      snapshotLast = saved;
      sendSnapshotState({ outcome: 'completed', folder: path.dirname(saved) });
    } else if (state === 'interrupted') sendSnapshotState({ outcome: 'failed' });
    // cancelled: the person chose that, nothing to say
  });
}
function setUpSnapshots() {
  const isFolder = (p) => {
    try {
      return fs.statSync(p).isDirectory();
    } catch {
      return false;
    }
  };
  ipcMain.handle('snapshot-show', (e) => {
    if (!win || e.sender !== win.webContents || !snapshotLast) return false;
    if (fs.existsSync(snapshotLast)) shell.showItemInFolder(snapshotLast);
    else if (isFolder(path.dirname(snapshotLast))) shell.openPath(path.dirname(snapshotLast)); // a folder only, never a file
    else return false;
    return true;
  });
}

// "Save copies…" in the Personal Media Library: the picked photos and videos, copied from the memories folder into a
// folder you choose, under names the page made ("2023-10-14 Sintra with Chidinma.jpg"). Only files of
// the photos folder, by their own names, or of the Photos and Videos folder ("pv/…", lib/imports.cjs says
// what is really inside it), and only into the folder just chosen; nothing is overwritten.
const PHOTO_FILE = /^[a-z0-9]{6,40}(?:\.thumb)?\.(?:jpe?g|png|webp|gif|avif|bmp|mp4|m4v|webm|mov)$/;
const PV_FILE = /^pv\/(?!\.allmylife\/)(?:[^/]+\/)*[^/]+\.[a-z0-9]{2,5}$/i;
// The real file behind a name of the page's, or an error: never a link, which could point anywhere.
async function photoSource(file) {
  if (!file.startsWith('pv/')) {
    const at = path.join(folder.dataDir, 'photos', file);
    if (!(await fs.promises.lstat(at)).isFile()) throw new Error('not a file');
    return at;
  }
  const pv = await server.imports.folder();
  const at = pv.state === 'ok' ? pvWithin(pv.dir, file.slice(3)) : null;
  if (!at || (await pvLink(pv.dir, file.slice(3)))) throw new Error('not a file');
  const st = await fs.promises.lstat(at).catch(() => null);
  // Optimized since the page read the library: it has another name now.
  if (!st) return (await server.imports.pvFile(file.slice(3).split('/').map(encodeURIComponent).join('/'))).file;
  if (!st.isFile()) throw new Error('not a file');
  return at;
}
let photoCopiesLast = null; // the folder the last copies went to (Show folder opens only this one)
function setUpPhotoCopies() {
  const fromSender = (e) => win && e.sender === win.webContents;
  ipcMain.handle('photos-save-copies', async (e, files) => {
    if (!fromSender(e) || !Array.isArray(files) || !files.length) return { error: 'nothing to save' };
    const list = files.filter((f) => f && typeof f.file === 'string' && (PHOTO_FILE.test(f.file) || PV_FILE.test(f.file)) && typeof f.name === 'string');
    if (!list.length) return { error: 'nothing to save' };
    let dir = !app.isPackaged && process.env.ALLMYLIFE_TEST_PICK; // tests: no picker window
    if (!dir) {
      const r = await dialog.showOpenDialog(win, { title: `Save ${list.length === 1 ? 'a copy' : `${list.length} copies`} to…`, defaultPath: app.getPath('pictures'), buttonLabel: 'Save here', properties: ['openDirectory', 'createDirectory'] });
      if (r.canceled || !r.filePaths[0]) return { canceled: true };
      dir = r.filePaths[0];
    }
    let saved = 0;
    let failed = 0;
    for (const f of list) {
      // The page's name, made safe again here: no folders, no characters Windows refuses.
      let base = path.basename(String(f.name)).replace(/\.[^.]*$/, '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').trim().slice(0, 100).replace(/[. ]+$/, "") || "Photo";
      if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(base)) base = `${base} photo`;
      try {
        // (Asked for by the name it had before it was optimized: the file it is now.)
        const now = f.file.startsWith('pv/') ? await server.imports.nowOf(f.file).catch(() => null) : null;
        const from = await photoSource(now ? now.file : f.file);
        // An optimized photo is saved as a JPEG: not every program opens AVIF. (One of the person's own stays one.)
        const own = path.extname(from).toLowerCase();
        const convert = own === OPTIMIZED && !!now && now.ours;
        const ext = convert ? '.jpg' : own;
        let out = path.join(dir, `${base}${ext}`);
        for (let n = 2; fs.existsSync(out); n++) out = path.join(dir, `${base} (${n})${ext}`);
        if (convert) {
          const jpeg = await theOptimizer().toJpeg(await fs.promises.readFile(from));
          if (!jpeg) throw new Error('it could not be read');
          const st = await fs.promises.stat(from);
          const fh = await fs.promises.open(out, 'wx');
          try {
            await fh.writeFile(jpeg);
            await fh.utimes(st.atime, st.mtime);
          } catch (err) {
            await fh.close();
            await fs.promises.rm(out, { force: true }); // (a full drive: not half a photo)
            throw err;
          }
          await fh.close();
        } else await fs.promises.copyFile(from, out, fs.constants.COPYFILE_EXCL);
        saved++;
      } catch {
        failed++;
      }
    }
    photoCopiesLast = dir;
    return { saved, failed, folderName: path.basename(dir) || dir };
  });
  ipcMain.handle('photos-show-folder', (e) => {
    if (!fromSender(e) || !photoCopiesLast) return false;
    shell.openPath(photoCopiesLast);
    return true;
  });
}

// ---- importing photos and videos (lib/imports.cjs, public/libimport.js) ----
// The import runs in a process of its own (electron/library-worker.cjs), small pictures and the playback check in a
// hidden window (electron/looks.cjs). Folders and files are only the ones picked here or dropped on the window.
let stayAwake = null;
const looks = createLooks({ origin: () => (appUrl || '').replace(/\/$/, ''), imports: server.imports, giveSecret });
const importHost = {
  spawn(file, env) {
    const p = utilityProcess.fork(file, [], { env: Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined)), serviceName: 'AllMyLife import', stdio: 'inherit' });
    return { post: (m) => p.postMessage(m), onMessage: (fn) => p.on('message', fn), onExit: (fn) => p.on('exit', fn), kill: () => p.kill() };
  },
  // (The library is open before the page's address is known. No answer then would be taken for a file that can't be looked at.)
  look: (job) => isUp.then(() => (appUrl ? looks.look(job) : null)),
  looksDir: __dirname,
  // The computer doesn't go to sleep in the middle of an import (the screen still may).
  onBusy(on) {
    if (on && stayAwake === null) stayAwake = powerSaveBlocker.start('prevent-app-suspension');
    else if (!on && stayAwake !== null) {
      powerSaveBlocker.stop(stayAwake);
      stayAwake = null;
    }
  },
  // (A test run is never offered the real Pictures folder: one that brought photos back wrote its made-up ones there, 29 Dec 2026.)
  pictures: () => (TEST_DIR ? process.env.ALLMYLIFE_TEST_PICTURES || path.join(path.dirname(TEST_DIR), 'Pictures') : app.getPath('pictures')),
  appDirs: app.isPackaged ? [path.dirname(process.execPath), process.resourcesPath] : [],
};
function setUpImports() {
  const fromSender = (e) => win && e.sender === win.webContents;
  const offer = (paths) => ({ token: server.imports.offerSource(paths), names: paths.slice(0, 20).map((p) => path.basename(p) || p), count: paths.length });
  const PICTURES = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'bmp'];
  const DIALOGS = {
    // An import begun in Documents.
    docfolder: { title: 'Choose a folder of documents', buttonLabel: 'Choose', properties: ['openDirectory', 'multiSelections'], in: 'documents' },
    docfiles: { title: 'Choose documents', buttonLabel: 'Choose', properties: ['openFile', 'multiSelections'], in: 'documents', filters: [{ name: 'Documents and pictures', extensions: [...new Set([...Object.values(docs.ENDINGS).flat().map((e) => e.slice(1)), ...PICTURES])] }, { name: 'All files', extensions: ['*'] }] },
    folder: { title: 'Choose a folder of photos and videos', buttonLabel: 'Choose', properties: ['openDirectory', 'multiSelections'] },
    files: { title: 'Choose photos and videos', buttonLabel: 'Choose', properties: ['openFile', 'multiSelections'] },
    target: { title: 'Choose where AllMyLife keeps your photos, videos and documents', buttonLabel: 'Choose', properties: ['openDirectory', 'createDirectory'] },
    // Looking after Photos and Videos (lib/keep.cjs, public/keep.js).
    move: { title: 'Choose where to move your photos, videos and documents', buttonLabel: 'Choose', properties: ['openDirectory', 'createDirectory'] },
    mirror: { title: 'Choose a folder for your backup, best on another drive', buttonLabel: 'Choose', properties: ['openDirectory', 'createDirectory'] },
    backup: { title: 'Choose the folder with the backup of your photos, videos and documents', buttonLabel: 'Choose', properties: ['openDirectory'] },
    find: { title: 'Choose the folder your photos, videos and documents are in', buttonLabel: 'Choose', properties: ['openDirectory'] },
  };
  ipcMain.handle('import-pick', async (e, kind) => {
    if (!fromSender(e) || !Object.hasOwn(DIALOGS, kind)) return null;
    const source = ['folder', 'files', 'docfolder', 'docfiles'].includes(kind); // what to import; the others are a place of ours
    let paths;
    const test = !app.isPackaged && process.env[source ? 'ALLMYLIFE_TEST_IMPORT' : 'ALLMYLIFE_TEST_IMPORT_TO']; // tests: no Open window
    if (test) paths = [test];
    else {
      const { in: at = 'pictures', ...box } = DIALOGS[kind];
      const r = await dialog.showOpenDialog(win, { ...box, defaultPath: app.getPath(at) });
      if (r.canceled || !r.filePaths.length) return { canceled: true };
      paths = r.filePaths;
    }
    return source ? offer(paths) : { token: server.imports.offerFolder(paths[0]) };
  });
  // Settings: the Photos and Videos folder, in File Explorer. → false when it isn't there.
  ipcMain.handle('import-show-folder', async (e) => {
    if (!fromSender(e)) return false;
    const f = await server.imports.folder();
    if (!f || f.state !== 'ok') return false;
    if (!app.isPackaged && process.env.ALLMYLIFE_TEST_IMPORT_TO) return f.dir; // tests: no window of its own
    return !(await shell.openPath(f.dir));
  });
  // A document in its own program. Which file that is, and that it is a document or a picture, the server says (docToOpen,
  // lib/imports.cjs); the page only names the item. → { ok } or { error, why }
  ipcMain.handle('document-open', async (e, id) => {
    if (!fromSender(e) || typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) return { error: 'AllMyLife can’t open that.', why: 'missing' };
    try {
      const file = await server.imports.docToOpen(id);
      if (!app.isPackaged && process.env.ALLMYLIFE_TEST_IMPORT_TO) return { ok: true, file }; // tests: no other program starts
      const no = await shell.openPath(file);
      return no ? { error: 'Windows couldn’t open this file. There may be no program for it on this computer.', why: 'no-program' } : { ok: true };
    } catch (err) {
      if (!err.status) console.error(err);
      return { error: err.status ? err.message : 'AllMyLife can’t open that.', why: err.why || 'other' };
    }
  });
  // Did a file that is being added to a memory come from the internet? → the number of its mark, or null (lib/webmark.cjs).
  ipcMain.handle('document-zone', (e, file) => (fromSender(e) && typeof file === 'string' && path.isAbsolute(file) ? webmark.zoneOf(file) : null));
  ipcMain.handle('import-dropped', (e, paths) => {
    if (!fromSender(e) || !Array.isArray(paths) || !paths.length || !paths.every((p) => typeof p === 'string' && path.isAbsolute(p))) return { error: 'AllMyLife can’t open what was dropped. Use Import… to choose it.' };
    return offer(paths);
  });
}

// ---- updates from GitHub Releases ----
// The page shows this state in the top bar ("Update available"), About and Settings.
//   checking | latest | available (found, not downloaded) | downloading | ready | error | portable | dev
// "Download updates automatically" (on unless turned off) lives in <userData>/updates.json.
// When it's off, AllMyLife only checks, and downloads when the person picks Update now.
let update = { status: 'dev' };
let autoUpdater = null;
let downloadToken = null; // cancels the update download under way, so a stalled one can be started again
let updateChangedAt = 0;
let installWhenReady = false; // "Update now" was picked before the download finished
let checkedAt = 0; // when GitHub last answered a check (Settings: "Checked 5 minutes ago")
const PREFS_FILE = path.join(USER_DATA, 'updates.json');
function readUpdatePrefs() {
  try {
    const p = JSON.parse(fs.readFileSync(PREFS_FILE, 'utf8'));
    return { autoDownload: p.autoDownload !== false };
  } catch {
    return { autoDownload: true };
  }
}
let updatePrefs = readUpdatePrefs();
function writeUpdatePrefs() {
  try {
    fs.mkdirSync(USER_DATA, { recursive: true });
    fs.writeFileSync(`${PREFS_FILE}.tmp`, JSON.stringify(updatePrefs, null, 2));
    fs.renameSync(`${PREFS_FILE}.tmp`, PREFS_FILE);
  } catch {}
}
// What the page sees: the state plus the setting, the running version and whether it restarts when ready.
function updateForPage() {
  return { ...update, autoDownload: updatePrefs.autoDownload, current: app.getVersion(), installWhenReady, checkedAt };
}
function setUpdate(next) {
  update = { ...next };
  updateChangedAt = Date.now();
  if (win && !win.isDestroyed()) win.webContents.send('update-state', updateForPage());
}
function checkForUpdates() {
  if (!autoUpdater || update.status === 'ready') return;
  if (update.status === 'downloading') {
    // A download that has gone quiet for 30 minutes has stalled. Say so (About then offers
    // "Check for updates"), rather than show "Downloading" for ever.
    if (Date.now() - updateChangedAt > 30 * 60 * 1000) {
      // Cancel it, or Try again would only wait on the same stalled download.
      try { if (downloadToken) downloadToken.cancel(); } catch {}
      downloadToken = null;
      updateDownloadFailed();
    }
    return;
  }
  const keep = update.status === 'available' ? update : null; // the button stays while it checks again
  if (!keep) setUpdate({ status: 'checking' });
  autoUpdater
    .checkForUpdates()
    .then((r) => {
      if (r && r.downloadPromise) {
        downloadToken = r.cancellationToken || null;
        r.downloadPromise.catch(() => {});
      }
    })
    .catch(() => {});
}
function downloadUpdate() {
  if (!autoUpdater || update.status !== 'available') return;
  setUpdate({ ...update, status: 'downloading', percent: 0, downloadFailed: false });
  let token;
  try {
    token = new (require('builder-util-runtime').CancellationToken)();
  } catch {
    token = undefined;
  }
  downloadToken = token || null;
  autoUpdater.downloadUpdate(token).catch(() => {});
}
// A download that stopped (offline, say): the update is still there, so "Update available" stays
// and the page says the download didn't finish, rather than "Couldn't check for updates".
function updateDownloadFailed() {
  installWhenReady = false;
  setUpdate({ ...update, status: 'available', percent: 0, downloadFailed: true });
}
function restartToUpdate() {
  if (update.status !== 'ready' || !win) return;
  installUpdate = () => autoUpdater.quitAndInstall(true, true);
  win.close(); // saves first, then quits and installs (see before-quit)
}
function setUpUpdates() {
  const fromSender = (e) => win && e.sender === win.webContents;
  ipcMain.handle('update-get', (e) => (fromSender(e) ? updateForPage() : null));
  ipcMain.handle('update-check', (e) => {
    if (fromSender(e)) checkForUpdates();
    return updateForPage();
  });
  ipcMain.on('restart-to-update', (e) => {
    if (fromSender(e)) restartToUpdate();
  });
  // Update now: restart if it's downloaded, otherwise download it and restart when it's done.
  ipcMain.on('update-now', (e) => {
    if (!fromSender(e)) return;
    if (update.status === 'ready') return restartToUpdate();
    if (update.status !== 'available' && update.status !== 'downloading') return;
    installWhenReady = true;
    if (update.status === 'available') downloadUpdate();
    else setUpdate(update);
  });
  // Update later: a download already under way carries on, and installs when AllMyLife closes.
  ipcMain.on('update-later', (e) => {
    if (!fromSender(e) || !installWhenReady) return;
    installWhenReady = false;
    setUpdate(update);
  });
  ipcMain.handle('update-set-auto', (e, on) => {
    if (!fromSender(e)) return null;
    updatePrefs = { ...updatePrefs, autoDownload: !!on };
    writeUpdatePrefs();
    if (autoUpdater) autoUpdater.autoDownload = updatePrefs.autoDownload;
    if (updatePrefs.autoDownload && update.status === 'available') downloadUpdate();
    else setUpdate(update);
    return updateForPage();
  });

  if (!app.isPackaged) return; // dev runs and tests: { status: 'dev' }
  if (process.env.PORTABLE_EXECUTABLE_FILE) {
    update = { status: 'portable' };
    return;
  }
  try {
    ({ autoUpdater } = require('electron-updater'));
  } catch {
    return;
  }
  autoUpdater.autoDownload = updatePrefs.autoDownload;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.fullChangelog = true; // the notes of every version since this one, not only the newest
  autoUpdater.on('update-not-available', () => {
    checkedAt = Date.now();
    setUpdate({ status: 'latest' });
  });
  autoUpdater.on('update-available', (info) => {
    checkedAt = Date.now();
    const found = { version: info.version, changes: knownChanges(info) };
    readAllChanges(info.version);
    if (autoUpdater.autoDownload) setUpdate({ ...found, status: 'downloading', percent: 0 });
    else setUpdate({ ...found, status: 'available' });
  });
  autoUpdater.on('download-progress', (p) => setUpdate({ ...update, status: 'downloading', percent: Math.round(p.percent || 0) }));
  autoUpdater.on('update-downloaded', (info) => {
    const changes = knownChanges(info);
    setUpdate({ status: 'ready', version: info.version, changes: changes.length ? changes : update.changes || [] });
    if (installWhenReady) restartToUpdate();
  });
  autoUpdater.on('error', () => {
    if (update.status === 'downloading') return updateDownloadFailed();
    installWhenReady = false;
    if (update.status === 'available') return; // a failed re-check: what was found is still there
    if (update.status !== 'ready') setUpdate({ status: 'error' });
  });
  checkForUpdates();
  setInterval(checkForUpdates, 6 * 60 * 60 * 1000); // and every 6 hours while open
}

// Every version since this one, whatever was released or skipped in between: from the new version's own
// CHANGELOG.md on GitHub. The release notes alone miss versions that never had a release of their own,
// and GitHub's feed lists only the last 10 releases; they are what shows until it's read, or offline.
let allChanges = null; // { version, changes }, once read
const knownChanges = (info) => (allChanges && allChanges.version === info.version ? allChanges.changes : changesFromNotes(info.releaseNotes, info.version));
async function readAllChanges(version) {
  if (!/^\d+\.\d+\.\d+$/.test(version) || (allChanges && allChanges.version === version)) return;
  try {
    const r = await net.fetch(`https://raw.githubusercontent.com/alistotleLB/AllMyLife/v${version}/CHANGELOG.md`, { signal: AbortSignal.timeout(15000) });
    if (!r.ok) return;
    const changes = server.changesSince(await r.text(), app.getVersion(), version);
    if (!changes.length) return;
    allChanges = { version, changes };
    if (update.version === version) setUpdate({ ...update, changes });
  } catch {}
}

// The same from the release notes, newest first: [{ version, items }].
// With fullChangelog, electron-updater gives [{ version, note }]; otherwise one note for the newest.
function changesFromNotes(notes, version) {
  if (Array.isArray(notes)) return notes.map((n) => ({ version: String(n.version || ''), items: whatsNewFromNotes(n.note) })).filter((c) => c.version);
  return [{ version: String(version || ''), items: whatsNewFromNotes(notes) }];
}

// The GitHub release notes arrive as HTML. Keep the items of the list under "What's new",
// as plain text ("Name: what it does"), for the app's own What's new dialog.
function whatsNewFromNotes(notes) {
  let html = Array.isArray(notes) ? notes.map((n) => n.note || '').join('\n') : String(notes || '');
  const at = html.search(/what(?:'|&#39;|&#x27;|’|&rsquo;)s new/i);
  if (at >= 0) html = html.slice(at);
  const list = html.match(/<ul[^>]*>([\s\S]*?)<\/ul>/i);
  if (!list) return [];
  const decode = (t) =>
    t.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&#x27;|&rsquo;/g, '’').replace(/&nbsp;/g, ' ');
  return [...list[1].matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)]
    .map((m) => decode(m[1].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim().slice(0, 240))
    .filter(Boolean)
    .slice(0, 6);
}

// ---- quitting: let the last save reach the disk first ----
let shuttingDown = false;
app.on('window-all-closed', () => app.quit());
app.on('before-quit', (e) => {
  if (readyToQuit) return;
  e.preventDefault();
  if (shuttingDown) return; // one shutdown at a time
  shuttingDown = true;
  const finish = async () => {
    if (win && !closeChecked) {
      const ok = await askPageToSave();
      if (!ok && win) {
        shuttingDown = false; // the page says the last change isn't saved: stay open
        return;
      }
      closeChecked = true;
    }
    await moving; // the memories folder being moved: it ends whole, or as it was
    await new Promise((r) => setTimeout(r, 200)); // a last save sent while closing
    await server.imports.close().catch(() => {}); // an import pauses, and is offered again at the next start
    await server.whenIdle();
    await server.closeLibrary().catch(() => {}); // lets go of library.lock
    readyToQuit = true;
    if (installUpdate) installUpdate();
    else app.quit();
  };
  finish();
});

// The window stopping and the page quitting, faked, then AllMyLife's message, its buttons and the log.
async function healthSelfTest(js) {
  const out = {};
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 8000) => {
    for (const end = Date.now() + ms; Date.now() < end; await wait(100)) if (await fn()) return true;
    return false;
  };
  const open = () => !!trouble && !trouble.isDestroyed() && trouble.isVisible();
  const text = () => trouble.webContents.executeJavaScript('document.body.innerText', true);
  const click = (id) => trouble.webContents.executeJavaScript(`document.getElementById('${id}').click(); true`, true);
  const shot = async (name) => {
    if (!process.env.ALLMYLIFE_TEST_SHOTS) return;
    fs.mkdirSync(process.env.ALLMYLIFE_TEST_SHOTS, { recursive: true });
    fs.writeFileSync(path.join(process.env.ALLMYLIFE_TEST_SHOTS, `${name}.png`), (await trouble.webContents.capturePage()).toPNG());
  };
  out.throttledBefore = win.webContents.getBackgroundThrottling();
  await js(`allmylifeDesktop.health.report({ phase: 'photos', done: 1234, total: 10000, name: 'not logged' }); true`);
  await wait(300);
  out.throttledWhileImporting = win.webContents.getBackgroundThrottling();
  win.emit('unresponsive');
  out.hangShown = await until(() => open() && !trouble.webContents.isLoading());
  if (out.hangShown) {
    out.hangText = await text();
    await shot('trouble-hang');
    out.hangParent = trouble.getParentWindow() === win;
  }
  win.emit('responsive');
  out.hangClosedWhenBack = await until(() => !open(), 3000);
  win.emit('unresponsive');
  await until(() => open() && !trouble.webContents.isLoading());
  await click('wait');
  out.waitCloses = await until(() => !open(), 3000);
  win.emit('responsive');
  win.webContents.forcefullyCrashRenderer();
  out.goneShown = await until(() => open() && trouble.kind === 'gone' && !trouble.webContents.isLoading());
  if (out.goneShown) {
    out.goneText = await text();
    await shot('trouble-gone');
    await click('reopen');
  }
  out.reopened = await until(async () => !win.webContents.isCrashed() && !!(await js('!!document.querySelector("#lensBar")').catch(() => false)), 15000);
  out.messageGone = !open();
  await js(`allmylifeDesktop.health.report({ phase: 'videos', done: 3, total: 9 }); true`);
  await wait(300);
  out.throttledAfterReopen = win.webContents.getBackgroundThrottling();
  await js(`allmylifeDesktop.health.report({ end: 'done' }); true`);
  await wait(300);
  out.throttledAfter = win.webContents.getBackgroundThrottling();
  out.log = fs.readFileSync(hlog.file, 'utf8');
  return out;
}

// The first start after LifeLine, as the page shows it. ALLMYLIFE_TEST_LIFELINE_ACT: 'notnow' or
// 'welcome' says which button to press in the first dialog.
async function lifelineSelfTest(js, shot) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const dialog = () => js(`(() => { const m = document.querySelector('#modal'); const h = m && !m.hidden && m.querySelector('h2'); return h ? { title: h.textContent, text: m.innerText } : null; })()`);
  const out = {};
  let d = null;
  for (let i = 0; i < 150; i++) {
    d = await dialog();
    if ((d && !/^Bringing/.test(d.title)) || (!d && i >= 20)) break;
    await wait(100);
  }
  out.first = d;
  await shot(process.env.ALLMYLIFE_TEST_LIFELINE_SHOT || 'lifeline');
  const act = process.env.ALLMYLIFE_TEST_LIFELINE_ACT;
  if (act === 'notnow') await js(`(() => { const b = document.querySelector('#modal [data-no]'); if (b) b.click(); return !!b; })()`);
  if (act === 'welcome') await js(`(() => { const b = document.querySelector('#modal [data-close]'); if (b) b.click(); return !!b; })()`);
  await wait(1500);
  out.after = await dialog();
  out.events = await js(`fetch('api/data', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((d) => (d ? d.events.length : null)).catch(() => null)`);
  try {
    out.record = JSON.parse(fs.readFileSync(FROM_LIFELINE, 'utf8'));
  } catch {
    out.record = null;
  }
  out.keys = fs.existsSync(path.join(USER_DATA, 'search-keys.json'));
  return out;
}

// An import from the page's side: what window.LLLibImport answers, and that the app stays quick meanwhile.
async function importSelfTest(js) {
  const out = {};
  let last = Date.now();
  out.stall = 0;
  const beat = setInterval(() => {
    out.stall = Math.max(out.stall, Date.now() - last - 10);
    last = Date.now();
  }, 10);
  const until = (test) => js(`new Promise((resolve) => { const stop = LLLibImport.watch((s) => { if (${test}) { setTimeout(() => stop()); resolve(s); } }); })`);
  out.available = await js('LLLibImport.available()');
  out.picked = await js('LLLibImport.pickFolder().then((p) => { window.__picked = p; return { names: p.names, count: p.count }; })');
  // Dropped files: real ones have a path, one the page made up has none.
  out.madeUp = await js(`LLLibImport.dropped([new File(['x'], 'x.jpg')]).then(() => 'taken', (e) => e.message)`);
  win.webContents.debugger.attach('1.3');
  await js(`document.body.insertAdjacentHTML('beforeend', '<input type="file" id="testDrop" multiple hidden>')`);
  const { root } = await win.webContents.debugger.sendCommand('DOM.getDocument');
  const { nodeId } = await win.webContents.debugger.sendCommand('DOM.querySelector', { nodeId: root.nodeId, selector: '#testDrop' });
  await win.webContents.debugger.sendCommand('DOM.setFileInputFiles', { nodeId, files: [path.join(process.env.ALLMYLIFE_TEST_IMPORT, 'one.jpg')] });
  win.webContents.debugger.detach();
  out.dropped = await js(`LLLibImport.dropped(document.querySelector('#testDrop').files).then((p) => p && p.names, (e) => e.message)`);
  await js('LLLibImport.scan(__picked.token)');
  await until(`s.job && s.job.phase === 'planned'`);
  out.plan = await js('LLLibImport.plan().then((p) => ({ status: p.status, need: p.need }))');
  out.suggested = await js('LLLibImport.folder()');
  out.target = await js('LLLibImport.pickTarget().then((t) => { window.__target = t; return t; })');
  out.folder = await js('LLLibImport.useFolder(__target.token)');
  await js('LLLibImport.start({ timeline: true, optimize: true })');
  out.awake = stayAwake !== null && powerSaveBlocker.isStarted(stayAwake);
  out.done = await until(`s.job && s.job.phase === 'done'`);
  out.awakeAfter = stayAwake !== null;
  out.waiting = await js(`LLLibImport.files(${JSON.stringify(out.done.job.id)}, 'waiting')`);
  await until('s.looksLeft === 0');
  clearInterval(beat);
  // Every file, small picture and still loads in the page, a video plays there.
  await js('__allmylifeUndo.lib ? __allmylifeUndo.lib.load(false) : null').catch(() => {});
  out.shown = await js(`fetch('api/library').then((r) => r.json()).then(async (l) => {
    const rows = l.items.map((r) => Object.fromEntries(l.cols.map((c, i) => [c, r[i]]))).filter((i) => i.file.startsWith('pv/'));
    const size = (src) => new Promise((ok) => { const i = new Image(); i.onload = () => ok([i.naturalWidth, i.naturalHeight]); i.onerror = () => ok(null); i.src = src; });
    const video = (src) => new Promise((ok) => { const v = document.createElement('video'); v.onloadeddata = () => ok([v.videoWidth, v.videoHeight]); v.onerror = () => ok(null); v.src = src; });
    const out = [];
    for (const r of rows) out.push({ file: r.file, kind: r.kind, shows: r.shows, w: r.w, h: r.h, secs: r.secs, last_by: r.last_by, small: r.thumb || r.poster ? await size(LLLibImport.url(r.thumb || r.poster)) : null, full: r.kind === 'video' ? await video(LLLibImport.url(r.file)) : await size(LLLibImport.url(r.file)) });
    return out;
  })`);
  // Save copies of an optimized photo: a JPEG, for other programs.
  if (process.env.ALLMYLIFE_TEST_PICK) out.copies = await js(`allmylifeDesktop.photos.saveCopies([{ file: ${JSON.stringify((out.shown.find((x) => /river/.test(x.file)) || {}).file)}, name: 'River.avif' }, { file: 'pv/Camera/river.jpg', name: 'By its old name.jpg' }])`);
  // The hidden window can read nothing but the file it is given.
  const hidden = BrowserWindow.getAllWindows().find((w) => w !== win);
  out.hidden = hidden ? { visible: hidden.isVisible(), others: await hidden.webContents.executeJavaScript(`Promise.all(['/api/data', '/', '/photos/pa000001.jpg'].map((u) => fetch(u).then((r) => r.status, () => 'refused')))`) } : null;
  // An ended look's address is no good any more.
  const g = server.imports.grant(path.join(process.env.ALLMYLIFE_TEST_IMPORT, 'one.jpg'));
  const get = () => js(`fetch(${JSON.stringify(g.url)}, { headers: { Range: 'bytes=0-1' } }).then((r) => r.status)`);
  out.grant = [await get(), await get(), (g.end(), await get())];
  // Closed in the middle of the next one: it is paused, and said so at the next start (tests/library-import.cjs looks).
  if (process.env.ALLMYLIFE_TEST_IMPORT_AGAIN) {
    const t = server.imports.offerSource([process.env.ALLMYLIFE_TEST_IMPORT_AGAIN]);
    await js(`LLLibImport.scan(${JSON.stringify(t)})`);
    await until(`s.job && s.job.phase === 'planned'`);
    await js('LLLibImport.start({ optimize: true })');
    out.closing = await until(`s.job && s.job.phase === 'copying' && s.job.done > 3`);
  }
  return out;
}

// ---- self-test (dev runs only, used by tests/run.cjs) ----
function runSelfTest(port) {
  const report = { checks: {}, error: null };
  if (!process.env.ALLMYLIFE_TEST_DATA_DIR_SET) {
    report.error = 'Self-test needs its own ALLMYLIFE_DATA_DIR';
    fs.writeFileSync(TEST_REPORT, JSON.stringify(report));
    readyToQuit = true;
    return app.quit();
  }
  const done = () => {
    try {
      fs.writeFileSync(TEST_REPORT, JSON.stringify(report, null, 2));
    } catch {}
    if (win) win.close();
  };
  const timer = setTimeout(() => {
    report.error = 'Timed out after 50 s';
    done();
  }, 50000);
  win.webContents.once('did-finish-load', async () => {
    try {
      const js = (code) => win.webContents.executeJavaScript(code, true);
      await new Promise((r) => setTimeout(r, 1500));
      const shotEarly = async (name) => {
        if (!process.env.ALLMYLIFE_TEST_SHOTS) return;
        fs.mkdirSync(process.env.ALLMYLIFE_TEST_SHOTS, { recursive: true });
        fs.writeFileSync(path.join(process.env.ALLMYLIFE_TEST_SHOTS, `${name}.png`), (await win.webContents.capturePage()).toPNG());
      };
      if (folderMissing) {
        report.checks.missing = { text: await js('document.body.innerText'), serverStarted: !!port, folderCreated: fs.existsSync(folder.dataDir) };
        await shotEarly('missing-folder');
        clearTimeout(timer);
        return done();
      }
      // ALLMYLIFE_TEST_HEALTH: only the "stopped responding" handling (npm test -- --only health).
      if (process.env.ALLMYLIFE_TEST_HEALTH) {
        report.checks.health = await healthSelfTest(js);
        clearTimeout(timer);
        return done();
      }
      // ALLMYLIFE_TEST_IMPORT: only an import, driven through the page's own calls (npm test -- --only implooks).
      if (process.env.ALLMYLIFE_TEST_IMPORT) {
        report.checks.import = await importSelfTest(js);
        clearTimeout(timer);
        return done();
      }
      // ALLMYLIFE_TEST_LIFELINE_DIR: only the first start after LifeLine (npm test -- --only lifeline).
      if (process.env.ALLMYLIFE_TEST_LIFELINE_DIR) {
        report.checks.lifeline = await lifelineSelfTest(js, shotEarly);
        clearTimeout(timer);
        return done();
      }
      report.checks.serverPort = port;
      // Another program on this computer, which doesn't have the secret of this start.
      report.checks.withoutSecret = await new Promise((r) => require('http').get(`${appUrl}api/data`, (x) => (x.resume(), r(x.statusCode))).on('error', (err) => r(err.message)));
      const shot = async (name) => {
        if (!process.env.ALLMYLIFE_TEST_SHOTS) return;
        fs.mkdirSync(process.env.ALLMYLIFE_TEST_SHOTS, { recursive: true });
        fs.writeFileSync(path.join(process.env.ALLMYLIFE_TEST_SHOTS, `${name}.png`), (await win.webContents.capturePage()).toPNG());
      };
      await shot('whats-new-after-update');
      report.checks.whatsNewOnStart = await js(`(() => { const h = document.querySelector('#modal:not([hidden]) h2'); const t = h ? document.querySelector('#modal').innerText : ''; const c = document.querySelector('#modal [data-close]'); if (c) c.click(); return t; })()`);
      // The window turns opaque once it has been sent behind the others (a PowerShell step, ~1-2 s).
      for (let i = 0; i < 100 && quiet.QUIET && win.getOpacity() !== 1; i++) await new Promise((r) => setTimeout(r, 100));
      report.checks.quiet = { quietMode: quiet.QUIET, focusable: win.isFocusable(), opacity: win.getOpacity(), focused: win.isFocused() };
      report.checks.page = await js(`(async () => ({
        title: document.title,
        hasTimeline: !!document.querySelector('#lensBar'),
        storeMode: typeof fetch === 'function',
        desktopBridge: typeof window.allmylifeDesktop === 'object' && typeof window.allmylifeDesktop.onUpdateState === 'function' && typeof window.allmylifeDesktop.checkForUpdates === 'function',
        safeClose: typeof window.__allmylifePrepareToClose === 'function',
        updateState: await window.allmylifeDesktop.getUpdateState(),
        updateRowInAbout: (() => { document.querySelector('#menu [data-act="about"]').click(); const ok = !!document.querySelector('#modal [data-update-row]'); return ok; })(),
      }))()`);
      // Feed each update state through the real IPC path and read what About shows.
      // ALLMYLIFE_TEST_SHOTS=<folder> also saves a picture of each.
      const shots = process.env.ALLMYLIFE_TEST_SHOTS;
      report.checks.updateRows = {};
      for (const state of [{ status: 'checking' }, { status: 'latest' }, { status: 'available', version: '9.9.9' }, { status: 'downloading', version: '9.9.9', percent: 42 }, { status: 'ready', version: '9.9.9' }, { status: 'error' }, { status: 'portable' }]) {
        setUpdate(state);
        await new Promise((r) => setTimeout(r, 250));
        report.checks.updateRows[state.status] = await js(`document.querySelector('#modal [data-update-row]').innerText.trim()`);
        report.checks.updateButton = report.checks.updateButton || {};
        report.checks.updateButton[state.status] = await js(`!document.querySelector('#updateBtn').hidden`);
        if (shots) {
          const img = await win.webContents.capturePage();
          fs.mkdirSync(shots, { recursive: true });
          fs.writeFileSync(path.join(shots, `about-${state.status}.png`), img.toPNG());
        }
      }
      report.checks.whatsNewFromAbout = await js(`(async () => { document.querySelector('#modal [data-whatsnew]').click(); await new Promise(r => setTimeout(r, 500)); return document.querySelector('#modal').innerText; })()`);
      // "Update available" beside ⋯ opens every change since this version, newest first.
      const notes = [
        { version: '9.9.9', note: '<h2>What&#39;s new</h2><ul><li><strong>Test item:</strong> it works</li></ul><h2>Download</h2><ul><li>not this</li></ul>' },
        { version: '9.8.0', note: '<h2>What&#39;s new</h2><ul><li><strong>Older item:</strong> also listed</li></ul>' },
      ];
      setUpdate({ status: 'available', version: '9.9.9', changes: changesFromNotes(notes) });
      await new Promise((r) => setTimeout(r, 250));
      report.checks.updateDialog = await js(`(async () => { document.querySelector('#modal [data-close]') && document.querySelector('#modal [data-close]').click(); await new Promise(r => setTimeout(r, 100)); document.querySelector('#updateBtn').click(); await new Promise(r => setTimeout(r, 300)); return document.querySelector('#modal').innerText; })()`);
      await shot('update-dialog');
      setUpdate({ status: 'downloading', version: '9.9.9', percent: 60, changes: changesFromNotes(notes) });
      await new Promise((r) => setTimeout(r, 250));
      report.checks.updateDialogDownloading = await js(`document.querySelector('#modal').innerText`);
      setUpdate({ status: 'ready', version: '9.9.9', changes: changesFromNotes(notes) });
      await new Promise((r) => setTimeout(r, 250));
      report.checks.whatsNewBeforeUpdate = await js(`document.querySelector('#modal').innerText`);
      await js(`document.querySelector('#modal [data-close]').click(); 1`);
      await shot('update-button');
      // "Update now", then the download fails. While it downloads the button greys out, so keyboard
      // focus moves to "Update later"; then the dialog says what happened and "Update available" stays.
      setUpdate({ status: 'available', version: '9.9.9', changes: changesFromNotes(notes) });
      await new Promise((r) => setTimeout(r, 250));
      await js(`(async () => { document.querySelector('#updateBtn').click(); await new Promise(r => setTimeout(r, 300)); document.querySelector('#modal [data-update-act="now"]').focus(); })()`);
      installWhenReady = true;
      setUpdate({ ...update, status: 'downloading', percent: 70 });
      await new Promise((r) => setTimeout(r, 250));
      report.checks.updateFocus = await js(`(() => { const a = document.activeElement; return a && a.closest('#modal') ? a.textContent : a ? a.tagName : 'none'; })()`);
      updateDownloadFailed();
      await new Promise((r) => setTimeout(r, 250));
      await shot('update-download-failed');
      report.checks.updateFailed = await js(`(async () => {
        const out = { dialog: document.querySelector('#modal').innerText, button: !document.querySelector('#updateBtn').hidden };
        document.querySelector('#modal [data-close]').click();
        await new Promise(r => setTimeout(r, 100));
        document.querySelector('#menu [data-act="settings"]').click();
        await new Promise(r => setTimeout(r, 300));
        out.settings = document.querySelector('#modal [data-set-update]').innerText;
        document.querySelector('#modal [data-set-update] [data-update-act="now"]').focus();
        return out;
      })()`);
      setUpdate({ ...update, version: '9.9.10' }); // Settings redraws its updates
      await new Promise((r) => setTimeout(r, 250));
      report.checks.updateFailed.focusAfterRedraw = await js(`(() => { const a = document.activeElement; const m = document.querySelector('#modal'); const act = a && a.dataset.updateAct; m.querySelector('[type="submit"]').click(); return act || (a ? a.tagName : 'none'); })()`);
      setUpdate({ status: 'dev' });
      await new Promise((r) => setTimeout(r, 250));
      // Settings: "Download updates automatically" is remembered in updates.json.
      report.checks.autoDownload = await js(`(async () => {
        document.querySelector('#menu [data-act="settings"]').click();
        await new Promise(r => setTimeout(r, 200));
        const box = document.querySelector('#modal [data-update-auto]');
        if (!box) return { shown: false };
        const before = box.checked;
        box.click();
        await new Promise(r => setTimeout(r, 300));
        const s = await window.allmylifeDesktop.getUpdateState();
        return { shown: true, before, after: box.checked, stateAfter: s.autoDownload };
      })()`);
      await shot('settings-auto-download');
      report.checks.autoDownload.file = fs.existsSync(PREFS_FILE) ? JSON.parse(fs.readFileSync(PREFS_FILE, 'utf8')) : null;
      await js(`(async () => { document.querySelector('#modal [data-update-auto]').click(); await new Promise(r => setTimeout(r, 300)); document.querySelector('#modal [type="submit"]').click(); })()`);
      report.checks.autoDownload.fileBack = fs.existsSync(PREFS_FILE) ? JSON.parse(fs.readFileSync(PREFS_FILE, 'utf8')) : null;
      // Settings: rows with no ×, the update status with when it was checked, and Back up everything
      // (saved into ALLMYLIFE_TEST_BACKUP_TO instead of asking with the Save window).
      checkedAt = Date.now() - 5 * 60 * 1000;
      setUpdate({ status: 'latest' });
      await new Promise((r) => setTimeout(r, 250));
      report.checks.settings = await js(`(async () => {
        document.querySelector('#menu [data-act="settings"]').click();
        await new Promise(r => setTimeout(r, 300));
        const m = document.querySelector('#modal');
        const row = () => m.querySelector('[data-backup-row]').innerText;
        const out = { hasX: !!m.querySelector('.x'), heads: [...m.querySelectorAll('.set-tab > span:not(.set-flag)')].map(h => h.textContent), shown: m.querySelector('[role=tabpanel]:not([hidden]) h3').textContent, status: m.querySelector('[data-set-status]').textContent, update: m.querySelector('[data-set-update]').innerText, backupBefore: row() };
        m.querySelector('[data-backup]').click();
        m.querySelector('[data-backup-more]').open = true;
        for (let i = 0; i < 100 && !/Timeline\\s*today at/.test(row()); i++) await new Promise(r => setTimeout(r, 100));
        out.backupAfter = row();
        out.pillTitle = document.querySelector('#savePill').title;
        return out;
      })()`);
      await shot('settings');
      try {
        report.checks.settings.backupFile = JSON.parse(fs.readFileSync(BACKUP_FILE, 'utf8'));
      } catch {}
      // A backup that can't be written (an unplugged drive, say).
      const testTo = process.env.ALLMYLIFE_TEST_BACKUP_TO;
      if (testTo) {
        const blocker = path.join(testTo, 'not-a-folder'); // a file where the folder should be: the save fails
        fs.writeFileSync(blocker, 'x');
        process.env.ALLMYLIFE_TEST_BACKUP_TO = path.join(blocker, 'drive');
        report.checks.settings.failed = await js(`(async () => {
          const m = document.querySelector('#modal');
          m.querySelector('[data-backup]').click();
          for (let i = 0; i < 100 && !/wasn’t made/.test(m.querySelector('[data-backup-row]').innerText); i++) await new Promise(r => setTimeout(r, 100));
          return m.querySelector('[data-backup-row]').innerText;
        })()`);
        await shot('settings-backup-failed');
        process.env.ALLMYLIFE_TEST_BACKUP_TO = testTo;
      }
      setUpdate({ status: 'ready', version: '9.9.9' });
      await new Promise((r) => setTimeout(r, 250));
      report.checks.settings.ready = await js(`document.querySelector('#modal [data-set-update]').innerText`);
      await shot('settings-update-ready');
      await js(`document.querySelector('#modal [type="submit"]').click(); 1`);
      // Start over with "Save a backup file first": it erases only once the backup file is written.
      // A cancelled Save window and a failed save erase nothing and say so; a saved one ends with one
      // toast that says where the backup went, with Undo.
      if (testTo) {
        const eraseTry = () => js(`(async () => {
          const wait = (ms) => new Promise(r => setTimeout(r, ms));
          const m = document.querySelector('#modal');
          if (m.hidden || !m.querySelector('[data-yes]')) {
            document.querySelector('#menu [data-act="settings"]').click();
            await wait(300);
            m.querySelector('[data-erase]').click();
            await wait(200);
          }
          document.querySelector('#toast').hidden = true;
          const box = m.querySelector('[data-backup]');
          m.querySelector('[data-yes]').click();
          const msg = () => m.querySelector('[data-erase-msg]');
          for (let i = 0; i < 100 && !m.hidden && !(msg() && !msg().hidden); i++) await wait(100);
          await wait(800); // the page saves a moment after a change
          const t = document.querySelector('#toast');
          const data = await fetch('api/data', { cache: 'no-store' }).then(r => r.json());
          return {
            ticked: !!(box && box.checked),
            open: !m.hidden && !!m.querySelector('[data-yes]'),
            msg: msg() && !msg().hidden ? msg().textContent : '',
            yes: m.querySelector('[data-yes]') ? m.querySelector('[data-yes]').textContent : '',
            toast: t.hidden ? '' : t.innerText,
            kept: data.events.some(e => e.id === 'seed1'),
          };
        })()`);
        const so = {};
        process.env.ALLMYLIFE_TEST_BACKUP_CANCEL = '1';
        so.cancelled = await eraseTry();
        await shot('start-over-cancelled');
        delete process.env.ALLMYLIFE_TEST_BACKUP_CANCEL;
        process.env.ALLMYLIFE_TEST_BACKUP_TO = path.join(testTo, 'not-a-folder', 'drive');
        so.failed = await eraseTry();
        await shot('start-over-failed');
        const startOverDir = path.join(testTo, 'Start over');
        fs.mkdirSync(startOverDir, { recursive: true });
        process.env.ALLMYLIFE_TEST_BACKUP_TO = startOverDir;
        so.saved = await eraseTry();
        await shot('start-over-saved');
        process.env.ALLMYLIFE_TEST_BACKUP_TO = testTo;
        so.undo = await js(`(async () => {
          const b = document.querySelector('#toast:not([hidden]) button');
          if (!b) return { clicked: false };
          b.click();
          await new Promise(r => setTimeout(r, 1000));
          const data = await fetch('api/data', { cache: 'no-store' }).then(r => r.json());
          return { clicked: true, kept: data.events.some(e => e.id === 'seed1') };
        })()`);
        report.checks.startOver = so;
      }
      // Snapshot → Save picture… (saved into ALLMYLIFE_TEST_SNAPSHOT_TO instead of asking with the Save window).
      if (process.env.ALLMYLIFE_TEST_SNAPSHOT_TO) {
        report.checks.snapshot = await js(`(async () => {
          const wait = (ms) => new Promise(r => setTimeout(r, ms));
          const m = document.querySelector('#modal');
          if (!m.hidden && m.querySelector('[data-close]')) m.querySelector('[data-close]').click();
          await wait(200);
          document.querySelector('#toast').hidden = true;
          document.querySelector('#exploreBtn').click();
          document.querySelector('#ctxMenu [data-ctx="snap"]').click();
          let dl = null;
          for (let i = 0; i < 100 && !(dl && !dl.disabled); i++) { await wait(100); dl = m.querySelector('[data-dl]'); }
          const label = dl ? dl.textContent : '';
          if (dl) dl.click();
          const t = document.querySelector('#toast');
          for (let i = 0; i < 100 && (t.hidden || !/Picture saved/.test(t.innerText)); i++) await wait(100);
          const out = { label, toast: t.hidden ? '' : t.innerText };
          if (m.querySelector('[data-close]')) m.querySelector('[data-close]').click();
          return out;
        })()`);
        report.checks.snapshot.last = snapshotLast;
        await shot('snapshot-saved');
      }
      // Settings → Restore from backup…: the Open window starts in the last backup's folder
      // (ALLMYLIFE_TEST_RESTORE_FROM picks instead of the window; "cancel" closes it).
      if (testTo) {
        const zip = fs.readdirSync(testTo).find((f) => /^AllMyLife backup .*\.zip$/i.test(f));
        const restore = {};
        const clickRestore = `(async () => {
          document.querySelector('#toast').hidden = true;
          document.querySelector('#menu [data-act="settings"]').click();
          await new Promise(r => setTimeout(r, 300));
          document.querySelector('#modal [data-restore]').click();
        })()`;
        process.env.ALLMYLIFE_TEST_RESTORE_FROM = 'cancel';
        restoreAskedIn = null;
        await js(clickRestore);
        await new Promise((r) => setTimeout(r, 600));
        restore.cancelAskedIn = restoreAskedIn;
        restore.afterCancel = await js(`({ modalOpen: !document.querySelector('#modal').hidden && !!document.querySelector('#modal').innerText.trim(), toast: document.querySelector('#toast').hidden ? '' : document.querySelector('#toast').innerText })`);
        process.env.ALLMYLIFE_TEST_RESTORE_FROM = zip ? path.join(testTo, zip) : 'cancel';
        restoreAskedIn = null;
        await js(clickRestore);
        restore.confirm = await js(`(async () => {
          for (let i = 0; i < 50 && !/Replace your timeline/.test(document.querySelector('#modal').innerText); i++) await new Promise(r => setTimeout(r, 100));
          return document.querySelector('#modal').innerText;
        })()`);
        restore.askedIn = restoreAskedIn;
        await shot('restore-confirm');
        restore.done = await js(`(async () => {
          const yes = document.querySelector('#modal [data-yes]');
          if (!yes) return '';
          yes.click();
          for (let i = 0; i < 50 && !/Backup restored/.test(document.querySelector('#toast').innerText); i++) await new Promise(r => setTimeout(r, 100));
          return document.querySelector('#toast').innerText;
        })()`);
        delete process.env.ALLMYLIFE_TEST_RESTORE_FROM;
        restore.saved = await askPageToSave(); // the restored timeline reaches the disk before the checks below
        report.checks.restore = restore;
      }
      setUpdate({ status: 'dev' });
      report.checks.version = await js(`fetch('api/version').then(r => r.json())`);
      report.checks.save = await js(`(async () => {
        const body = { version: 1, updatedAt: 'selftest-' + Date.now(), events: [], layers: [] };
        const put = await fetch('api/data', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'x-allmylife-force': '1' }, body: JSON.stringify(body) });
        const after = await fetch('api/data', { cache: 'no-store' }).then(r => r.json());
        return { putStatus: put.status, savedBack: after.updatedAt === body.updatedAt };
      })()`);
      await js(`window.open('https://github.com/alistotleLB/AllMyLife'); 1`);
      report.checks.linksOpenOutside = opened.slice();
      report.checks.dataDir = server.DATA_DIR;
      // Personal Media Library → Save copies: only files of the photos folder, under the page's names made safe,
      // into the folder picked; nothing overwritten (a second copy gets " (2)").
      if (process.env.ALLMYLIFE_TEST_PICK) {
        const pdir = path.join(folder.dataDir, 'photos');
        fs.mkdirSync(pdir, { recursive: true });
        fs.writeFileSync(path.join(pdir, 'selftestcopy1.jpg'), 'copy-me');
        report.checks.photoCopies = await js(`(async () => {
          const d = window.allmylifeDesktop && window.allmylifeDesktop.photos;
          if (!d) return { error: 'no photos bridge' };
          const first = await d.saveCopies([{ file: 'selftestcopy1.jpg', name: '2020-01-02 Beach day?.jpg' }, { file: '../allmylife.json', name: 'Sneaky.jpg' }, { file: 'selftestcopy1.jpg', name: 'con' }]);
          const again = await d.saveCopies([{ file: 'selftestcopy1.jpg', name: '2020-01-02 Beach day?.jpg' }]);
          const none = await d.saveCopies([{ file: 'nothere99.jpg', name: 'Missing' }]);
          return { first, again, none };
        })()`);
        // And of the Photos and Videos folder ("pv/…"): only from inside it, never through a link or AllMyLife's own part.
        const box = path.join(path.dirname(folder.dataDir), 'Self test photos');
        fs.mkdirSync(box, { recursive: true });
        await js(`fetch('api/library/folder', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ folder: '${server.imports.offerFolder(box)}' }) }).then((r) => r.status)`);
        const pv = (await server.imports.folder(true)).dir;
        const outside = path.join(path.dirname(folder.dataDir), 'Self test outside');
        fs.mkdirSync(path.join(pv, 'Added to memories', '2021', '06'), { recursive: true });
        fs.mkdirSync(outside, { recursive: true });
        fs.writeFileSync(path.join(pv, 'Added to memories', '2021', '06', 'Été 1.jpg'), 'copy-me-too');
        fs.writeFileSync(path.join(outside, 'secret.jpg'), 'not-this');
        fs.symlinkSync(outside, path.join(pv, 'linked'), 'junction');
        report.checks.pvCopies = await js(`window.allmylifeDesktop.photos.saveCopies([
          { file: 'pv/Added to memories/2021/06/Été 1.jpg', name: '2021-06-05 Lisbon.jpg' }, { file: 'pv/linked/secret.jpg', name: 'Linked.jpg' },
          { file: 'pv/../Self test outside/secret.jpg', name: 'Up.jpg' }, { file: 'pv/.allmylife/folder.json', name: 'Own.json' }])`);
        report.checks.pvFolderSet = pv;
      }
      if (process.env.ALLMYLIFE_TEST_PICK) {
        const st = {};
        st.shown = await js(`(async () => {
          document.querySelector('#modal [data-close]') && document.querySelector('#modal [data-close]').click();
          document.querySelector('#menu [data-act="settings"]').click();
          for (let i = 0; i < 20 && document.querySelector('#modal [data-storage-path]')?.textContent === '…'; i++) await new Promise(r => setTimeout(r, 100));
          return { path: document.querySelector('#modal [data-storage-path]')?.textContent, buttons: [...document.querySelectorAll('#modal [data-storage-act]:not([hidden])')].map(b => b.textContent) };
        })()`);
        await shotEarly('settings-folder');
        st.confirm = await js(`(async () => {
          document.querySelector('#modal [data-storage-act="change"]').click();
          for (let i = 0; i < 30 && !document.querySelector('#modal [data-storage-go]'); i++) await new Promise(r => setTimeout(r, 100));
          return document.querySelector('#modal').innerText;
        })()`);
        await shotEarly('move-confirm');
        st.after = await js(`(async () => {
          document.querySelector('#modal [data-storage-go="move"]').click();
          for (let i = 0; i < 50 && !/Restarting/.test(document.querySelector('#modal').innerText); i++) await new Promise(r => setTimeout(r, 100));
          return document.querySelector('#modal').innerText;
        })()`);
        st.result = storageTestResult;
        st.config = storage.readConfig(USER_DATA);
        report.checks.storage = st;
      }
    } catch (err) {
      report.error = String((err && err.stack) || err);
    }
    clearTimeout(timer);
    done();
  });
}
