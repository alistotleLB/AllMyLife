/*
 * The photo and video library (library.db beside allmylife.json), as the server sees it.
 * Every SQLite call runs in one worker thread (lib/library-worker.cjs), so the main process, which in
 * the desktop app also keeps the windows responsive, only passes messages. Node's built-in SQLite is
 * loaded there, guarded: without it (Node before 22.13) the library is simply off.
 *
 *   const lib = createLibrary({ dataDir, version });
 *   await lib.open(timeline)    timeline: { libraryId, libCommits, libRestore } from allmylife.json
 *   lib.state                   'off' | 'on' | 'busy' (another AllMyLife owns it: read-only; or info.restore: a restored
 *                               backup isn't all in place yet, and nothing is opened, saved or changed until it is) |
 *                               'missing' | 'foreign' (the timeline names another library) |
 *                               'newer' (a newer AllMyLife used it: read-only) |
 *                               'nocopy' (from before 3.1.0, and the copies made before it is upgraded couldn't
 *                               be: read-only and unchanged; info.why: 'full', no room for them, or 'error')
 *   lib.unsettled               why such a restore isn't in place: 'held', 'full' or 'damaged' (open() in the worker), or null
 *   lib.stopped                 its worker ended by itself: open(timeline, 'stopped') starts another
 *   lib.readable                on, or read-only with a library to look at
 *   lib.refusal                 why nothing in it can be changed now, in plain words
 *   await lib.call(op, args)    see OPS in library-worker.cjs
 *   await lib.close()
 *
 * Plain Node (no Electron), so the tests and the browser version use it as it is.
 */
'use strict';
const path = require('path');

// A restore that can't be done now, by its status: nothing has changed.
const NOT_RESTORED = {
  507: 'There isn’t enough room on the drive with your memories to restore the backup, so nothing was restored. Free some room, then try again.',
  422: 'The backup’s photo library was made with a newer AllMyLife, so nothing was restored. Update AllMyLife, then restore it.',
  503: 'Another program is using one of AllMyLife’s files, so nothing was restored. Close what may be using them (another AllMyLife, a backup or sync program), then try again.',
};
const notRestored = (status) => Object.assign(new Error(NOT_RESTORED[status] || NOT_RESTORED[503]), { status: status === 507 ? 507 : 503 });

function createLibrary({ dataDir, version = '' }) {
  let worker = null;
  let seq = 0;
  const waiting = new Map();
  let busy = 0; // calls not answered yet (whenIdle waits for these)
  const lib = {
    state: 'closed',
    info: null,
    stopped: false, // its worker ended by itself, and it is opened again with the next thing that is saved or read (settle, server.js)
    progress: null, // a very large change being worked out: { id, done, total }
    get on() {
      return this.state === 'on';
    },
    // A newer AllMyLife has used it, whoever has the folder and whichever timeline is there: nothing here takes its place.
    get newer() {
      return this.state === 'newer' || !!(this.info && this.info.newer);
    },
    // Can be looked at: also when another AllMyLife owns it, or a newer one used it (then nothing is written).
    get readable() {
      return this.on || (['busy', 'newer', 'nocopy'].includes(this.state) && !!(this.info && this.info.libraryId));
    },
    get unsettled() {
      return (this.state === 'busy' && this.info && this.info.restore) || null;
    },
    get refusal() {
      if (this.unsettled) {
        return this.unsettled === 'full'
          ? 'A restored backup isn’t all in place yet, because there isn’t enough room on the drive with your memories. Nothing can be saved or changed until it is. Free some room, and AllMyLife goes on by itself.'
          : 'A restored backup isn’t all in place yet, because another program is using one of AllMyLife’s files. Nothing can be saved or changed until it is. Close what may be using them (another AllMyLife, a backup or sync program), and AllMyLife goes on by itself.';
      }
      if (this.state === 'newer') return 'A newer AllMyLife has used your Personal Media Library. Update AllMyLife to change it.';
      if (this.state !== 'nocopy') return `The library is ${this.state}`;
      return this.info.why === 'full'
        ? 'There isn’t enough room on the drive with your memories to update your Personal Media Library, so it can only be looked at. Free some room, then start AllMyLife again.'
        : 'AllMyLife couldn’t make the copy it needs before it updates your Personal Media Library, so it can only be looked at. Start AllMyLife again to try once more.';
    },
    // Takes the folder, if no other AllMyLife has it. Before the timeline that open() goes by is read: read first, it could be
    // from before a restore the other one began and stopped in.
    async lock() {
      if (!worker) start();
      return call('lock');
    },
    async open(timeline = {}, again = false) {
      if (!worker) start();
      try {
        this.info = await call('open', { tl: timeline, again });
      } catch (err) {
        this.info = { state: 'off', why: err.message };
      }
      this.state = this.info.state;
      if (this.state !== 'off') this.stopped = false;
      return this.info;
    },
    call,
    idle: () => busy === 0,
    async close() {
      if (!worker) return;
      try { await call('close'); } catch {}
      const w = worker;
      worker = null;
      w.closed = true;
      lib.stopped = false;
      lib.state = 'closed';
      await w.terminate().catch(() => {});
    },
  };

  function start() {
    const { Worker } = require('worker_threads');
    worker = new Worker(path.join(__dirname, 'library-worker.cjs'), { workerData: { dataDir, version } });
    worker.unref();
    const w = worker;
    worker.on('message', (m) => {
      if (m.log) return console.error(`  Library: ${m.log}`);
      if (m.progress) return void (lib.progress = m.progress);
      const asked = waiting.get(m.id);
      lib.progress = null;
      if (!asked) return;
      waiting.delete(m.id);
      busy--;
      if (!waiting.size && worker) worker.unref();
      if (m.ok) asked.resolve(m.bytes ? Buffer.from(m.bytes) : m.value);
      else asked.reject(Object.assign(new Error(m.error), { status: m.status, conflict: m.conflict }));
    });
    const gone = (err) => {
      if (worker && worker !== w) return; // (another one runs since)
      for (const [, asked] of waiting) asked.reject(err);
      busy -= waiting.size;
      waiting.clear();
      if (!worker) return; // (closed, or said already)
      worker = null;
      lib.state = 'off'; // never written without its one owner
      lib.info = { state: 'off', why: err.message };
    };
    worker.on('error', gone);
    worker.on('exit', () => {
      gone(new Error('the library stopped'));
      if (!w.closed && !worker) lib.stopped = true; // (only now has it let go of library.lock)
    });
  }

  function call(op, args = {}) {
    if (!worker) return Promise.reject(Object.assign(new Error('the library is off'), { status: 503 }));
    return new Promise((resolve, reject) => {
      const id = ++seq;
      waiting.set(id, { resolve, reject });
      busy++;
      worker.ref();
      worker.postMessage({ id, op, args });
    });
  }

  return lib;
}

module.exports = { createLibrary, notRestored };
