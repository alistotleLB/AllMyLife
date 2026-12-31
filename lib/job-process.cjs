/*
 * A process of its own for long work on files (electron/library-worker.cjs), as the server sees it: starts it
 * when it is first needed, sends it work, and answers what it asks (the library database, the hidden window).
 *   createWork({ spawn, answer, onEvent, onGone })
 *     spawn()      starts the process: { post, onMessage, onExit, kill }
 *     answer(ask)  { kind, op, args } → the value, or throws
 *     onGone()     it stopped by itself or was stopped: whatever it was doing isn't done
 */
'use strict';

function createWork({ spawn, answer, onEvent, onGone = () => {} }) {
  let proc = null;
  let seq = 0;
  let restTimer = null;
  const calls = new Map(); // seq -> { resolve, reject }

  function start() {
    clearTimeout(restTimer);
    if (proc) return;
    const p = spawn();
    proc = p;
    p.onMessage(async (m) => {
      if (proc !== p) return; // stopped: whatever it still asks for is not done
      if (m.event) return onEvent(m.event);
      if (m.ask) {
        let out;
        try {
          out = { answer: m.ask, ok: true, value: await answer(m) };
        } catch (err) {
          out = { answer: m.ask, error: err.message, status: err.status || 500 };
        }
        if (proc === p) p.post(out);
        return;
      }
      const c = calls.get(m.id);
      calls.delete(m.id);
      if (c) m.ok ? c.resolve(m.value) : c.reject(Object.assign(new Error(m.error), { name: m.name || 'Error', status: m.status }));
    });
    p.onExit(() => {
      if (proc !== p) return;
      proc = null;
      drop();
    });
  }
  function drop() {
    const open = [...calls.values()];
    calls.clear();
    onGone();
    for (const c of open) c.reject(Object.assign(new Error('The work stopped by itself.'), { status: 500, ended: true }));
  }
  function stop() {
    const p = proc;
    proc = null;
    if (p) p.kill();
    drop();
  }
  return {
    get running() {
      return !!proc;
    },
    call(cmd, args = {}) {
      start();
      return new Promise((resolve, reject) => {
        calls.set(++seq, { resolve, reject });
        proc.post({ id: seq, cmd, args });
      });
    },
    stop,
    // Nothing to do, and nothing worth keeping in it (idle()): the process goes after a minute.
    rest(idle = () => true) {
      clearTimeout(restTimer);
      restTimer = setTimeout(() => {
        if (proc && !calls.size && idle()) stop();
      }, 60000);
      restTimer.unref();
    },
  };
}

module.exports = { createWork };
