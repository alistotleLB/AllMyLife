'use strict';
/*
 * AllMyLife's own small log of problems, <userData>/allmylife-log.txt, and a watch on the main process.
 *
 * The log never holds personal content: no post words, names, file names or paths from a backup.
 * Only what happened, when, the import's step and file number, and how much memory each part used.
 * It is kept small: past LOG_MAX it moves to allmylife-log.old.txt (one older file is kept).
 *
 * The watch is a worker thread. The main process sends it a heartbeat every second; when the
 * heartbeats stop for STALL_MS (the main process is stuck, so the window turns white and "Not
 * responding"), the worker writes that to the log itself, since the main process can't.
 * Plain Node apart from the memory figures, so `npm test -- --only health` can check it.
 */
const fs = require('fs');
const path = require('path');

const LOG_NAME = 'allmylife-log.txt';
const OLD_NAME = 'allmylife-log.old.txt';
const LOG_MAX = 256 * 1024;
const STALL_MS = 5000;

// One line, no line breaks or control characters, at most 600 characters.
const oneLine = (text) => String(text).replace(/[\u0000-\u001f\u007f]+/g, ' ').slice(0, 600);

function appendLine(file, text, max = LOG_MAX) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    try {
      if (fs.statSync(file).size > max) fs.renameSync(file, path.join(path.dirname(file), OLD_NAME));
    } catch {}
    fs.appendFileSync(file, `${new Date().toISOString()}  ${oneLine(text)}\n`);
    return true;
  } catch {
    return false; // a log that can't be written never stops AllMyLife
  }
}

function createLog(dir, { max = LOG_MAX } = {}) {
  const file = path.join(dir, LOG_NAME);
  return { file, write: (text) => appendLine(file, text, max) };
}

// What the page says the import is doing: only known steps and numbers ever reach the log.
const PHASES = { read: 'reading the backup', photos: 'copying photos', videos: 'copying videos', build: 'adding to the timeline', save: 'saving' };
function importState(s) {
  if (!s || typeof s !== 'object' || !PHASES[s.phase]) return null;
  const n = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Math.round(Number(v))) : 0);
  return { phase: s.phase, done: n(s.done), total: n(s.total) };
}
function describeImport(s) {
  const st = importState(s);
  if (!st) return 'no import running';
  const count = st.total ? `, file ${st.done.toLocaleString('en-GB')} of ${st.total.toLocaleString('en-GB')}` : '';
  return `import: ${PHASES[st.phase]}${count}`;
}

// "memory: app 160 MB, page 180 MB, graphics 630 MB" from Electron's app.getAppMetrics().
function describeMemory(metrics, mainHeap) {
  const names = { Browser: 'app', Tab: 'page', GPU: 'graphics' };
  const sums = {};
  for (const p of Array.isArray(metrics) ? metrics : []) {
    const k = names[p.type] || 'other';
    const kb = (p.memory && (p.memory.privateBytes || p.memory.workingSetSize)) || 0;
    sums[k] = (sums[k] || 0) + kb;
  }
  const parts = Object.entries(sums).map(([k, kb]) => `${k} ${Math.round(kb / 1024)} MB`);
  if (mainHeap) parts.push(`app heap ${Math.round(mainHeap / 1048576)} MB`);
  return `memory: ${parts.join(', ') || 'unknown'}`;
}

// The worker: counts the seconds since the last heartbeat and writes to the log once they pass stallMs.
const WATCH_CODE = `
const { parentPort, workerData } = require('worker_threads');
const fs = require('fs');
const path = require('path');
const { file, stallMs, max } = workerData;
let last = Date.now();
let state = '';
let stalledAt = 0;
const write = (text) => {
  try {
    try { if (fs.statSync(file).size > max) fs.renameSync(file, path.join(path.dirname(file), ${JSON.stringify(OLD_NAME)})); } catch {}
    fs.appendFileSync(file, new Date().toISOString() + '  ' + String(text).replace(/[\\u0000-\\u001f\\u007f]+/g, ' ').slice(0, 600) + '\\n');
  } catch {}
};
parentPort.on('message', (m) => {
  if (m && m.stop) return process.exit(0);
  if (stalledAt) write('The app answered again after ' + Math.round((Date.now() - stalledAt + stallMs) / 1000) + ' s.');
  stalledAt = 0;
  last = Date.now();
  if (m && typeof m.state === 'string') state = m.state;
});
let tick = Date.now();
setInterval(() => {
  const now = Date.now();
  // This thread didn't run either (the computer slept): not a stall of the app.
  if (now - tick > 2000) last = now;
  tick = now;
  if (!stalledAt && now - last > stallMs) {
    stalledAt = Date.now();
    write('The app stopped answering (no heartbeat for ' + Math.round(stallMs / 1000) + ' s). Last known: ' + state);
  }
}, 500);
`;

// Starts the watch. state() gives the line to log with a stall (import step, memory).
function watchMainThread(file, state, { stallMs = STALL_MS, max = LOG_MAX } = {}) {
  const { Worker } = require('worker_threads');
  let worker;
  try {
    worker = new Worker(WATCH_CODE, { eval: true, workerData: { file, stallMs, max } });
  } catch {
    return { stop() {} };
  }
  worker.on('error', () => {});
  worker.unref();
  const beat = setInterval(() => {
    let s = '';
    try {
      s = state();
    } catch {}
    worker.postMessage({ state: s });
  }, 1000);
  beat.unref();
  return {
    stop() {
      clearInterval(beat);
      worker.postMessage({ stop: true });
    },
  };
}

module.exports = { LOG_NAME, OLD_NAME, LOG_MAX, STALL_MS, oneLine, createLog, importState, describeImport, describeMemory, watchMainThread };
