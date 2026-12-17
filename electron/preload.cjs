'use strict';
// The only bridge between the page and the desktop app: updates, backups, snapshot pictures and the memories folder.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('allmylifeDesktop', {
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
  // The last backup file: { last: { at, path, folder, sameDrive } | null, failed: { at, folder } | null,
  //   done: { outcome: 'completed' | 'cancelled' | 'failed', folder, url } | null (how the backup that just ended went) }
  backup: {
    get: () => ipcRenderer.invoke('backup-get'),
    show: () => ipcRenderer.invoke('backup-show'),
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
  // Your photos → Save copies…: files [{ file, name }] -> { saved, failed, folderName } | { canceled } | { error }
  photos: {
    saveCopies: (files) => ipcRenderer.invoke('photos-save-copies', files),
    showFolder: () => ipcRenderer.invoke('photos-show-folder'),
  },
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
