'use strict';
/*
 * The hidden window that makes small pictures and tries videos (thumbs.html, thumbs.js). It is never shown,
 * has a session of its own with no storage and no permissions, runs none of Node, and can read only its own page
 * and the one file each look was given (server.imports.grant), as often as it needs until that look is over.
 * It also reads PDFs (pdf.js, from /looks/ too), and makes the small picture some Office files hold into one like the others.
 *   const looks = createLooks({ origin, imports, giveSecret }); await looks.look({ kind, file, audio }); looks.close();
 *     kind: 'photo' | 'video' | 'pdf', of a file; 'picture': { bytes, type } instead of a file
 * It opens at the first look and closes after a minute without one, or when the app's own window closes.
 */
const { BrowserWindow, session } = require('electron');

const TAKES = 45000; // longer than thumbs.js waits for anything: past it the window is stuck
const REST = 60000;

function createLooks({ origin, imports, giveSecret }) {
  let win = null;
  let ready = null;
  let rest = null;
  let busy = 0;
  let closed = false;

  function open() {
    if (win) return ready;
    const own = session.fromPartition('looks');
    own.setPermissionRequestHandler((_wc, _what, done) => done(false));
    own.webRequest.onBeforeRequest((d, done) => done({ cancel: !(d.url.startsWith(`${origin()}/looks/`) || d.url.startsWith('blob:')) }));
    const w = new BrowserWindow({ show: false, width: 320, height: 240, skipTaskbar: true, focusable: false, webPreferences: { session: own, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' } });
    win = w;
    const forget = () => {
      if (win !== w) return;
      win = null;
      ready = null;
    };
    w.on('closed', forget);
    w.webContents.on('render-process-gone', () => {
      forget();
      if (!w.isDestroyed()) w.destroy();
    });
    w.webContents.on('will-navigate', (e) => e.preventDefault());
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    ready = giveSecret(own, `${origin()}/`).then(() => w.loadURL(`${origin()}${imports.page()}`));
    return ready;
  }
  function drop() {
    const w = win;
    win = null;
    ready = null;
    if (w && !w.isDestroyed()) w.destroy();
  }
  async function look({ kind, file, audio, bytes, type }) {
    if (closed) return null;
    clearTimeout(rest);
    busy++;
    const g = file ? imports.grant(file) : { end() {} };
    try {
      await open();
      const w = win;
      if (!w) return null;
      let timer;
      let gone;
      const r = await Promise.race([
        w.webContents.executeJavaScript(`look(${JSON.stringify({ kind, url: g.url, audio, ...(bytes ? { type, data: Buffer.from(bytes).toString('base64') } : {}) })})`),
        new Promise((_, no) => {
          timer = setTimeout(() => no(new Error('slow')), TAKES);
          gone = () => no(new Error('gone'));
          w.once('closed', gone);
        }),
      ]).finally(() => {
        clearTimeout(timer);
        w.removeListener('closed', gone);
      });
      return r && r.jpeg ? { ...r, jpeg: Buffer.from(r.jpeg, 'base64') } : r;
    } catch {
      drop(); // stuck, or it stopped on this file: a new window for the next one
      return null;
    } finally {
      g.end();
      busy--;
      if (!busy && !closed) {
        rest = setTimeout(drop, REST);
        rest.unref();
      }
    }
  }
  return {
    look,
    close() {
      closed = true;
      clearTimeout(rest);
      drop();
    },
  };
}
module.exports = { createLooks };
