'use strict';
/*
 * AllMyLife desktop app.
 * Starts the same local server the browser version uses (server.js) inside the app,
 * then shows it in a window. Memories live in %APPDATA%\AllMyLife\data, or in the folder
 * the user chose in Settings (electron/storage.cjs).
 */
const { app, BrowserWindow, Menu, shell, ipcMain, screen, dialog, nativeTheme, net } = require('electron');
const path = require('path');
const fs = require('fs');
const quiet = require('./quiet.cjs');
const storage = require('./storage.cjs');
const health = require('./health.cjs');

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

let win = null;
let closeChecked = false; // the page confirmed its last change is saved
let closeRefusedAt = 0; // when the page last said it isn't ready to close
let readyToQuit = false;
let installUpdate = null; // set when the user chose "Restart now"
let appUrl = null;
const opened = []; // links the page asked to open (recorded for tests)

// `AllMyLife.exe --backup-to <file.zip>`: saves the same backup as Settings → Back up now, from
// wherever the memories are kept, then quits without showing anything. The uninstaller uses it.
// Exit codes: 0 saved, 2 nothing saved yet, 3 the memories folder can't be found, 1 anything else.
// (Up to 2.0.0, 4 meant too big for one file; backups now use ZIP64 past 4 GB.)
const backupArg = process.argv.indexOf('--backup-to');
const backupTo = backupArg > 0 ? process.argv[backupArg + 1] : null;

if (backupTo) {
  app.whenReady().then(async () => {
    let code = 0;
    if (folderMissing) code = 3;
    else {
      try {
        await server.saveBackup(path.resolve(backupTo));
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

async function boot() {
  Menu.setApplicationMenu(null);

  let port = null;
  // Song search uses the Apple store of the computer's own region (Windows' "Country or region").
  try {
    server.setSongCountry(app.getLocaleCountryCode());
  } catch {}
  if (!folderMissing) {
    try {
      port = await server.start(DESKTOP_PORT);
    } catch (err) {
      console.error(err);
    }
  }

  const b = loadBounds();
  win = new BrowserWindow(
    quiet.windowOptions({
      x: b.x,
      y: b.y,
      width: b.width,
      height: b.height,
      minWidth: 640,
      minHeight: 480,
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
  win.on('closed', () => (win = null));

  setUpStorage();
  setUpBackups();
  setUpFromLifeLine();
  setUpSnapshots();
  setUpPhotoCopies();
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
            '<p>Another program is using the ports AllMyLife needs (4767 to 4776). Close it, or restart your computer, then open AllMyLife again.</p></body>',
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
function setUpStorage() {
  const fromSender = (e) => win && e.sender === win.webContents;
  const appDirs = app.isPackaged ? [path.dirname(process.execPath), process.resourcesPath] : [];
  // Only a folder the user actually picked (or the standard one) can be applied, so nothing
  // running in the page can make AllMyLife copy the memories somewhere else.
  const offered = new Set();
  const describe = (target) => {
    offered.add(path.resolve(target));
    return {
      target,
      existing: storage.timelineInfo(target),
      problem: storage.problemWith(target, { current: folderMissing ? null : folder.dataDir, appDirs }),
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
    return describe(folderMissing ? picked : storage.resolveTarget(picked));
  });
  ipcMain.handle('storage-describe-default', (e) => (fromSender(e) ? describe(storage.defaultDir(USER_DATA)) : null));
  // mode: 'move' | 'replace' | 'use'. Saves first, copies and checks, then restarts AllMyLife on the new folder.
  ipcMain.handle('storage-apply', async (e, { target, mode }) => {
    if (!fromSender(e) || storageBusy || typeof target !== 'string' || !['move', 'replace', 'use'].includes(mode)) return { error: 'Not now.' };
    if (!offered.has(path.resolve(target))) return { error: 'Choose the folder again.' };
    const d = describe(target);
    if (d.problem) return { error: d.problem };
    if (folderMissing && mode !== 'use') return { error: 'Not now.' };
    storageBusy = true;
    try {
      if (!folderMissing) {
        const saved = await askPageToSave();
        if (!saved) throw new Error('your last change isn’t saved yet');
        server.freeze(true); // no saves or photo uploads while moving
        await server.whenIdle(30000);
      }
      const result = await storage.switchTo({
        from: folder.dataDir,
        to: target,
        mode,
        allowEmpty: storage.samePath(target, storage.defaultDir(USER_DATA)),
        onProgress: (pct) => win && !win.isDestroyed() && win.webContents.send('storage-progress', pct),
      });
      storage.writeConfig(USER_DATA, target);
      if (TEST_REPORT) storageTestResult = { target, mode, ...result };
      else restart();
      return { ok: true, ...result };
    } catch (err) {
      server.freeze(false);
      return { error: `AllMyLife couldn’t use that folder: ${err.message}. Nothing was changed.` };
    } finally {
      storageBusy = false;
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
// remembers the copy, so it happens once and the page says so once.
// Only the installed app looks in the real %APPDATA%\LifeLine; a dev or test run only in the folder
// ALLMYLIFE_TEST_LIFELINE_DIR names, so a test never copies someone's real LifeLine timeline.
const LIFELINE_USER_DATA = app.isPackaged ? path.join(app.getPath('appData'), 'LifeLine') : process.env.ALLMYLIFE_TEST_LIFELINE_DIR || null;
const FROM_LIFELINE = path.join(USER_DATA, 'from-lifeline.json');
let lifelineBusy = false;
// { step: 'copy', dir, memories, photos, videos } | { step: 'missing', dir } | { step: 'welcome', memories, photos, videos } | null
function lifelineState() {
  let done = null;
  try {
    done = JSON.parse(fs.readFileSync(FROM_LIFELINE, 'utf8'));
  } catch {}
  if (done) return done.welcomed ? null : { step: 'welcome', memories: done.memories || 0, photos: done.photos || 0, videos: done.videos || 0 };
  if (folderMissing) return null;
  const mine = storage.timelineInfo(folder.dataDir);
  if (mine && (mine.memories > 0 || mine.people > 0 || !mine.readable)) return null; // AllMyLife has a timeline of its own (people count since 2.3.0)
  const src = LIFELINE_USER_DATA && storage.lifelineFolder(LIFELINE_USER_DATA);
  if (!src) return null;
  if (src.missing) return { step: 'missing', dir: src.dir };
  return { step: 'copy', dir: src.dir, memories: src.memories, photos: src.photos, videos: src.videos };
}
function setUpFromLifeLine() {
  const fromSender = (e) => win && e.sender === win.webContents;
  ipcMain.handle('lifeline-state', (e) => (fromSender(e) ? lifelineState() : null));
  ipcMain.handle('lifeline-copy', async (e) => {
    if (!fromSender(e) || lifelineBusy) return { error: 'Not now.' };
    const st = lifelineState();
    if (!st || st.step !== 'copy') return { error: 'There is nothing to copy.' };
    lifelineBusy = true;
    try {
      await storage.copyFromLifeLine(st.dir, folder.dataDir, {
        onProgress: (pct) => win && !win.isDestroyed() && win.webContents.send('lifeline-progress', pct),
        ...(TEST_REPORT && process.env.ALLMYLIFE_TEST_LIFELINE_FREE ? { free: () => Number(process.env.ALLMYLIFE_TEST_LIFELINE_FREE) } : {}),
      });
      // The movie and game search keys come along too (they're kept with the app, not the memories).
      try {
        const keys = path.join(LIFELINE_USER_DATA, 'search-keys.json');
        const mine = path.join(USER_DATA, 'search-keys.json');
        if (fs.existsSync(keys) && !fs.existsSync(mine)) fs.copyFileSync(keys, mine);
      } catch {}
      const record = { copiedAt: new Date().toISOString(), from: st.dir, memories: st.memories, photos: st.photos, videos: st.videos, welcomed: false };
      fs.writeFileSync(FROM_LIFELINE, JSON.stringify(record, null, 2));
      hlog.write(`Copied the LifeLine timeline across (${st.memories} memories, ${st.photos} photos, ${st.videos} videos).`);
      return { ok: true };
    } catch (err) {
      hlog.write(`Couldn't copy the LifeLine timeline across (${err.code || 'error'}).`); // never a path or a name
      const why = err.code === 'SPACE' ? err.message : err instanceof SyntaxError ? 'LifeLine’s timeline file can’t be read' : err.code ? 'a file in LifeLine’s folder couldn’t be copied' : err.message;
      return { error: why, space: err.code === 'SPACE' };
    } finally {
      lifelineBusy = false;
    }
  });
  ipcMain.handle('lifeline-welcomed', (e) => {
    if (!fromSender(e)) return false;
    try {
      const done = JSON.parse(fs.readFileSync(FROM_LIFELINE, 'utf8'));
      fs.writeFileSync(FROM_LIFELINE, JSON.stringify({ ...done, welcomed: true }, null, 2));
      return true;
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

// ---- backups (Settings → Back up now) ----
// A backup is a download of "AllMyLife backup <day>.zip". Windows' Save window asks where it goes,
// starting in the folder used last time. AllMyLife remembers when and where the last one was saved
// (<userData>/backup.json), and says when one couldn't be saved (this session only).
const BACKUP_FILE = path.join(USER_DATA, 'backup.json');
const CLOUD_DIR = /[\\/](OneDrive|Dropbox|Google Drive|My Drive|iCloud ?Drive)/i;
let backupLast = (() => {
  try {
    const b = JSON.parse(fs.readFileSync(BACKUP_FILE, 'utf8'));
    return b && typeof b.at === 'number' && typeof b.path === 'string' ? { at: b.at, path: b.path } : null;
  } catch {
    return null;
  }
})();
let backupFailed = null; // { at, folder }
const driveOf = (p) => path.parse(path.resolve(p)).root.toUpperCase();
function backupForPage() {
  const last = backupLast && {
    ...backupLast,
    folder: path.dirname(backupLast.path),
    // Same drive as the memories (and not a folder that syncs to the cloud): it isn't much of a backup.
    sameDrive: !folderMissing && driveOf(backupLast.path) === driveOf(folder.dataDir) && !CLOUD_DIR.test(backupLast.path),
  };
  return { last, failed: backupFailed };
}
// done: how the backup download that just ended went, so Start over can wait for its own:
//   { outcome: 'completed' | 'cancelled' | 'failed', folder, url (the download's address) }
function sendBackupState(done) {
  if (win && !win.isDestroyed()) win.webContents.send('backup-state', { ...backupForPage(), done: done || null });
}
function watchBackupDownload(_e, item) {
  if (!/^AllMyLife backup .*\.(zip|json)$/i.test(item.getFilename())) return; // a snapshot picture, say
  const testTo = !app.isPackaged && process.env.ALLMYLIFE_TEST_BACKUP_TO; // tests: no Save window
  const testCancel = !app.isPackaged && process.env.ALLMYLIFE_TEST_BACKUP_CANCEL; // tests: as if the Save window were cancelled
  if (testTo) item.setSavePath(path.join(testTo, item.getFilename()));
  else if (backupLast && fs.existsSync(path.dirname(backupLast.path))) {
    item.setSaveDialogOptions({ title: 'Save a backup of AllMyLife', defaultPath: path.join(path.dirname(backupLast.path), item.getFilename()) });
  } else item.setSaveDialogOptions({ title: 'Save a backup of AllMyLife' });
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
  item.once('done', (_ev, state) => {
    const saved = item.getSavePath();
    if (failed) return; // already said
    if (state === 'completed' && saved) {
      backupLast = { at: Date.now(), path: saved };
      backupFailed = null;
      try {
        fs.mkdirSync(USER_DATA, { recursive: true });
        fs.writeFileSync(`${BACKUP_FILE}.tmp`, JSON.stringify(backupLast, null, 2));
        fs.renameSync(`${BACKUP_FILE}.tmp`, BACKUP_FILE);
      } catch {}
      sendBackupState({ outcome: 'completed', folder: folderOf(saved), url: item.getURL() });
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
  // Show the last backup file in File Explorer (or its folder, if the file has gone).
  ipcMain.handle('backup-show', (e) => {
    if (!fromSender(e) || !backupLast) return false;
    if (fs.existsSync(backupLast.path)) shell.showItemInFolder(backupLast.path);
    else if (fs.existsSync(path.dirname(backupLast.path))) shell.openPath(path.dirname(backupLast.path));
    else return false;
    return true;
  });
  // Restore from backup…: the Open window starts in the folder of the last backup (Documents if
  // that folder has gone). The page then reads the chosen file once from the local server
  // (GET /api/restore/<token>/timeline, then POST …/media), so a backup full of photos never has to be
  // copied through this message channel. Only the file picked in this window is offered.
  ipcMain.handle('backup-pick-restore', async (e) => {
    if (!fromSender(e)) return null;
    const lastDir = backupLast && path.dirname(backupLast.path);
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
  if (!/^AllMyLife snapshot .*\.png$/i.test(item.getFilename())) return; // a backup, say
  const testTo = !app.isPackaged && process.env.ALLMYLIFE_TEST_SNAPSHOT_TO; // tests: no Save window
  if (testTo) item.setSavePath(path.join(testTo, item.getFilename()));
  else {
    let pictures = '';
    try {
      pictures = app.getPath('pictures');
    } catch {}
    item.setSaveDialogOptions(pictures ? { title: 'Save a picture of your timeline', defaultPath: path.join(pictures, item.getFilename()) } : { title: 'Save a picture of your timeline' });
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

// "Save copies…" in Your photos: the picked photos and videos, copied from the memories folder into a
// folder you choose, under names the page made ("2023-10-14 Sintra with Chidinma.jpg"). Only files of
// the photos folder, by their own names, and only into the folder just chosen; nothing is overwritten.
const PHOTO_FILE = /^[a-z0-9]{6,40}(?:\.thumb)?\.(?:jpe?g|png|webp|gif|avif|bmp|mp4|m4v|webm|mov)$/;
let photoCopiesLast = null; // the folder the last copies went to (Show folder opens only this one)
function setUpPhotoCopies() {
  const fromSender = (e) => win && e.sender === win.webContents;
  ipcMain.handle('photos-save-copies', async (e, files) => {
    if (!fromSender(e) || !Array.isArray(files) || !files.length || files.length > 20000) return { error: 'nothing to save' };
    const list = files.filter((f) => f && PHOTO_FILE.test(String(f.file)) && typeof f.name === 'string');
    if (!list.length) return { error: 'nothing to save' };
    let dir = !app.isPackaged && process.env.ALLMYLIFE_TEST_PICK; // tests: no picker window
    if (!dir) {
      const r = await dialog.showOpenDialog(win, { title: `Save ${list.length === 1 ? 'a copy' : `${list.length} copies`} to…`, defaultPath: app.getPath('pictures'), buttonLabel: 'Save here', properties: ['openDirectory', 'createDirectory'] });
      if (r.canceled || !r.filePaths[0]) return { canceled: true };
      dir = r.filePaths[0];
    }
    const src = path.join(folder.dataDir, 'photos');
    let saved = 0;
    let failed = 0;
    for (const f of list) {
      // The page's name, made safe again here: no folders, no characters Windows refuses.
      const ext = path.extname(f.file).toLowerCase();
      let base = path.basename(String(f.name)).replace(/\.[^.]*$/, '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').trim().slice(0, 100).replace(/[. ]+$/, "") || "Photo";
      if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(base)) base = `${base} photo`;
      let out = path.join(dir, `${base}${ext}`);
      for (let n = 2; fs.existsSync(out); n++) out = path.join(dir, `${base} (${n})${ext}`);
      try {
        // Only a real file of the photos folder: a link there could point anywhere.
        const st = await fs.promises.lstat(path.join(src, f.file));
        if (!st.isFile()) throw new Error('not a file');
        await fs.promises.copyFile(path.join(src, f.file), out, fs.constants.COPYFILE_EXCL);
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
    await new Promise((r) => setTimeout(r, 200)); // a last save sent while closing
    await server.whenIdle();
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
      // ALLMYLIFE_TEST_LIFELINE_DIR: only the first start after LifeLine (npm test -- --only lifeline).
      if (process.env.ALLMYLIFE_TEST_LIFELINE_DIR) {
        report.checks.lifeline = await lifelineSelfTest(js, shotEarly);
        clearTimeout(timer);
        return done();
      }
      report.checks.serverPort = port;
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
      // Settings: rows with no ×, the update status with when it was checked, and Back up now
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
        for (let i = 0; i < 100 && !/Last backup/.test(row()); i++) await new Promise(r => setTimeout(r, 100));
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
          document.querySelector('#snapBtn').click();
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
      // Your photos → Save copies: only files of the photos folder, under the page's names made safe,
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
      }
      if (process.env.ALLMYLIFE_TEST_PICK) {
        const st = {};
        st.shown = await js(`(async () => {
          document.querySelector('#modal [data-close]') && document.querySelector('#modal [data-close]').click();
          document.querySelector('#menu [data-act="settings"]').click();
          for (let i = 0; i < 20 && document.querySelector('#modal [data-storage-path]')?.textContent === '…'; i++) await new Promise(r => setTimeout(r, 100));
          return { path: document.querySelector('#modal [data-storage-path]')?.title, buttons: [...document.querySelectorAll('#modal [data-storage-act]:not([hidden])')].map(b => b.textContent) };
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
