'use strict';
/*
 * Test windows. With ALLMYLIFE_TEST_QUIET=1 in a dev (unpackaged) run, AllMyLife's windows open
 * at full size behind every other window, without taking keyboard focus, so tests can run while
 * Ali works (they keep drawing while covered). ALLMYLIFE_TEST_QUIET=hidden is the older mode:
 * see-through and unfocusable. The shipped app ignores the switch.
 */
const { app } = require('electron');
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const MODE = app.isPackaged ? null : { 1: 'behind', hidden: 'hidden' }[process.env.ALLMYLIFE_TEST_QUIET] || null;
const QUIET = !!MODE;
const SEND_TO_BACK = path.join(os.homedir(), '.claude', 'bin', 'send-to-back.ps1');
// The health check tests the app's own switching of background slow-down, so it keeps the defaults.
const KEEP_THROTTLING = process.env.ALLMYLIFE_TEST_HEALTH === '1';

if (QUIET) {
  // Windows stops drawing windows it thinks are covered, and Chromium slows pages it thinks are
  // in the background; keep test windows drawing and running at full speed.
  app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
  if (!KEEP_THROTTLING) app.commandLine.appendSwitch('disable-renderer-backgrounding');
}

function windowOptions(opts) {
  if (!QUIET) return opts;
  const webPreferences = { ...(opts.webPreferences || {}), ...(KEEP_THROTTLING ? {} : { backgroundThrottling: false }) };
  if (MODE === 'hidden') return { ...opts, webPreferences, focusable: false, opacity: 0, skipTaskbar: true, show: false };
  return { ...opts, webPreferences, show: false };
}

// Puts a window at the bottom of the stack without activating it (Ali's send-to-back.ps1). Without
// that script (another computer) or if it fails, the window still opens without focus, but in front.
function sendToBack(win, done) {
  let hwnd = null;
  try {
    const h = win.getNativeWindowHandle();
    hwnd = (h.length >= 8 ? h.readBigUInt64LE(0) : BigInt(h.readUInt32LE(0))).toString();
  } catch {}
  if (!hwnd || !fs.existsSync(SEND_TO_BACK)) return done();
  execFile('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', SEND_TO_BACK, '-Hwnd', hwnd], { windowsHide: true, timeout: 15000 }, () => done());
}

function showWindow(win) {
  if (!QUIET) {
    win.show();
    return;
  }
  if (MODE === 'hidden') {
    win.setIgnoreMouseEvents(true);
    win.showInactive();
    return;
  }
  win.setOpacity(0);
  win.showInactive();
  sendToBack(win, () => {
    if (!win.isDestroyed()) win.setOpacity(1);
  });
}

function focusWindow(win) {
  if (QUIET) return;
  if (win.isMinimized()) win.restore();
  win.focus();
}

module.exports = { QUIET, windowOptions, showWindow, focusWindow };
