'use strict';
// The only bridge between the page and the desktop app: updates, backups, snapshot pictures and the memories folder.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

// (Not to the example, public/example.js: nothing of this computer is reached from it.)
if (location.search !== '?example') contextBridge.exposeInMainWorld('allmylifeDesktop', {
  // { status: 'checking' | 'latest' | 'available' | 'downloading' | 'ready' | 'error' | 'portable' | 'dev',
  //   version, percent, changes: [{ version, items }], current, autoDownload, installWhenReady, checkedAt }
  getUpdateState: () => ipcRenderer.invoke('update-get'),
  checkForUpdates: () => ipcRenderer.invoke('update-check'),
  onUpdateState(cb) {
    ipcRenderer.on('update-state', (_e, state) => cb(state));
  },
  restartToUpdate() {
    ipcRenderer.send('restart-to-update');
  },
  // Restart now if downloaded; otherwise download, then restart.
  updateNow() {
    ipcRenderer.send('update-now');
  },
  updateLater() {
    ipcRenderer.send('update-later');
  },
  setAutoDownload: (on) => ipcRenderer.invoke('update-set-auto', !!on),
  // How large everything is drawn: 'normal' | 'large' | 'larger' → what it is now
  textSize: {
    get: () => ipcRenderer.invoke('text-size'),
    set: (v) => ipcRenderer.invoke('text-size-set', v),
  },
  // The last backup file: { last: { at, path, folder, sameDrive, gone } | null, failed: { at, folder } | null,
  //   done: { outcome: 'completed' | 'cancelled' | 'failed', folder, path, url } | null (how the backup that just ended went) }
  backup: {
    get: () => ipcRenderer.invoke('backup-get'),
    show: (at) => ipcRenderer.invoke('backup-show', at), // at: the path of one saved since AllMyLife opened; without it, the last one
    beside: (t, how) => ipcRenderer.invoke('backup-beside', t, how), // the backup with this ?t= goes beside the copy of the photos → false: there is none
    // Backing up by itself: { every: 'off' | 'day' | 'week' | 'month', place: { dir, there, mirror: the photos' own } | null }
    auto: {
      get: () => ipcRenderer.invoke('backup-auto'),
      every: (every) => ipcRenderer.invoke('backup-auto-every', every),
      place: (token) => ipcRenderer.invoke('backup-auto-place', token), // a picked folder (imports.pick('mirror')) → the same, or { error }
      here: () => ipcRenderer.invoke('backup-auto-here'), // a token for the folder it has
    },
    stop: (t) => ipcRenderer.invoke('backup-stop', t),
    // The Open window for Restore from backup…: { token, name, modified } | { canceled } | { error }
    pickRestore: () => ipcRenderer.invoke('backup-pick-restore'),
    onState(cb) {
      ipcRenderer.on('backup-state', (_e, state) => cb(state));
    },
  },
  // A snapshot picture saved from "Save picture…": { outcome: 'completed', folder } | { outcome: 'failed' }
  snapshot: {
    show: () => ipcRenderer.invoke('snapshot-show'),
    onState(cb) {
      ipcRenderer.on('snapshot-state', (_e, state) => cb(state));
    },
  },
  // What a Facebook import is doing ({ phase, done, total }, or { end } when it stops), kept by the app
  // for its problem log (electron/health.cjs). Only steps and numbers, never names or words.
  health: {
    report(state) {
      ipcRenderer.send('health-import', state);
    },
  },
  // Coming from LifeLine (the app's old name): its timeline is copied across once, on the first start.
  //   state() -> { step: 'copy' | 'missing' | 'welcome', dir, memories, photos, videos } | null
  lifeline: {
    state: () => ipcRenderer.invoke('lifeline-state'),
    copy: () => ipcRenderer.invoke('lifeline-copy'),
    welcomed: () => ipcRenderer.invoke('lifeline-welcomed'),
    onProgress(cb) {
      ipcRenderer.on('lifeline-progress', (_e, pct) => cb(pct));
    },
  },
  // Personal Media Library → Save copies…: files [{ file, name }] -> { saved, failed, folderName } | { canceled } | { error }
  photos: {
    saveCopies: (files) => ipcRenderer.invoke('photos-save-copies', files),
    showFolder: () => ipcRenderer.invoke('photos-show-folder'),
  },
  // Importing photos and videos (public/libimport.js): what is picked or dropped is offered to the server, and the
  // page gets a token for it: { token, names, count } | { canceled } | { error }.
  imports: {
    pick: (kind) => ipcRenderer.invoke('import-pick', kind), // 'folder' | 'files' | 'docfolder' | 'docfiles'; 'target' | 'move' | 'mirror' | 'backup' | 'find' (Photos and Videos)
    showFolder: () => ipcRenderer.invoke('import-show-folder'), // the Photos and Videos folder, in File Explorer
    // Only what was really dropped (or picked) has a path: a File the page made up has none.
    dropped: (files) => ipcRenderer.invoke('import-dropped', files.map((f) => webUtils.getPathForFile(f)).filter(Boolean)),
  },
  // Opens a document of the library in its own program: { ok } | { error, why: 'missing' | 'away' | 'busy' | 'not-a-document' | 'no-program' }.
  openDocument: (id) => ipcRenderer.invoke('document-open', id),
  // The mark a file picked or dropped for a memory has from the internet (a number), or null: sent along when it is added (?zone=).
  zoneOf: (file) => { const at = webUtils.getPathForFile(file); return at ? ipcRenderer.invoke('document-zone', at) : Promise.resolve(null); },
  // Where memories are saved: { dataDir, custom, defaultDir, missing }
  storage: {
    get: () => ipcRenderer.invoke('storage-get'),
    open: () => ipcRenderer.invoke('storage-open'),
    pick: () => ipcRenderer.invoke('storage-pick'),
    describeDefault: () => ipcRenderer.invoke('storage-describe-default'),
    apply: (target, mode) => ipcRenderer.invoke('storage-apply', { target, mode }),
    retry: () => ipcRenderer.invoke('storage-retry'),
    onProgress(cb) {
      ipcRenderer.on('storage-progress', (_e, pct) => cb(pct));
    },
  },
});
