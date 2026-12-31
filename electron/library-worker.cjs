/*
 * The import's own process, and the one that looks after the files (ALLMYLIFE_WORK=keep: moving the folder, its
 * backup, the full check). Electron starts it with utilityProcess (electron/main.cjs), the tests and the browser
 * version with child_process.fork. It holds nothing but the engine (lib/import-engine.cjs or lib/keep-engine.cjs);
 * the server (lib/imports.cjs, lib/keep.cjs) sends it work and answers its questions to the library database and
 * the hidden window.
 *   in:  { id, cmd, args }             out: { id, ok, value } or { id, error, status }
 *   out: { ask, kind: 'db' | 'look', op, args }   in:  { answer, ok, value } or { answer, error, status }
 *   out: { event }                     progress
 */
'use strict';
const KEEP = process.env.ALLMYLIFE_WORK === 'keep';

const port = process.parentPort; // Electron's; null under fork
const send = (m) => (port ? port.postMessage(m) : process.send(m));
let seq = 0;
const asked = new Map();
const ask = (kind, op, args) => new Promise((resolve, reject) => {
  asked.set(++seq, { resolve, reject });
  send({ ask: seq, kind, op, args });
});
const failure = (m) => Object.assign(new Error(m.error), { status: m.status });

// Tests only: stop everything dead at a step, as a power cut would ('import-linked:3', 'keep-placed:3': the third time).
const [step, nth] = (process.env.ALLMYLIFE_TEST_HOOKS === '1' && (process.env.ALLMYLIFE_TEST_CRASH || '').startsWith(KEEP ? 'keep-' : 'import-') ? process.env.ALLMYLIFE_TEST_CRASH.slice(KEEP ? 5 : 7) : '').split(':');
let times = 0;
// Tests only: a drive that fills up. While the file ALLMYLIFE_TEST_FULL names is there, writing fails as on a full
// drive, from the nth time on ('tmp:5': the fifth piece of a copy; 'meta:1': the details of the first group). 'slow:20' is a slow drive instead:
// 20 ms a piece.
const FULL = process.env.ALLMYLIFE_TEST_HOOKS === '1' ? process.env.ALLMYLIFE_TEST_FULL : null;
const written = {};
function full(at) {
  let said = '';
  try {
    said = require('fs').readFileSync(FULL, 'utf8');
  } catch {
    written[at] = 0; // room again
    return;
  }
  const [where, from] = said.split(':');
  if (where === 'slow') Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Number(from));
  written[at] = (written[at] || 0) + 1;
  if (where === at && written[at] >= Number(from)) throw Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' });
}
function crash(at) {
  if (FULL) full(at);
  if (at !== step || ++times < (Number(nth) || 1)) return;
  process.kill(process.ppid, 'SIGKILL');
  process.kill(process.pid, 'SIGKILL');
}

const { createOptimizer } = require('../lib/optimizer.cjs');
const TESTING = process.env.ALLMYLIFE_TEST_HOOKS === '1';
const shared = { db: (op, args) => ask('db', op, args), emit: (event) => send({ event }), crash, hardLinks: !(TESTING && process.env.ALLMYLIFE_TEST_NO_LINKS) };
const noTool = TESTING && process.env.ALLMYLIFE_TEST_NO_OPTIMIZER ? { optimizer: createOptimizer({ bin: __dirname }) } : {};
const engine = KEEP
  ? require('../lib/keep-engine.cjs').createKeeper({ ...shared, ...noTool })
  : require('../lib/import-engine.cjs').createEngine({ ...shared, ...noTool, look: process.env.ALLMYLIFE_IMPORT_LOOKS === '1' ? (args) => ask('look', 'look', args) : null, ...(TESTING && process.env.ALLMYLIFE_TEST_GROUP ? { group: Number(process.env.ALLMYLIFE_TEST_GROUP) } : {}) });
const COMMANDS = KEEP ? ['move', 'undoMove', 'clear', 'mirror', 'trim', 'compare', 'check', 'lacks', 'optimize', 'halt'] : ['plan', 'choose', 'start', 'resume', 'halt', 'cancel', 'forget', 'add'];

async function onMessage(m) {
  if (m.answer) {
    const a = asked.get(m.answer);
    asked.delete(m.answer);
    if (a) m.ok ? a.resolve(m.value) : a.reject(failure(m));
    return;
  }
  try {
    if (!COMMANDS.includes(m.cmd)) throw new Error(`unknown ${m.cmd}`);
    send({ id: m.id, ok: true, value: await engine[m.cmd](m.args) });
  } catch (err) {
    send({ id: m.id, error: err.message, name: err.name, status: err.status });
  }
}
if (port) port.on('message', (e) => onMessage(e.data));
else {
  process.on('message', onMessage);
  process.on('disconnect', () => process.exit(0)); // the server is gone
}
